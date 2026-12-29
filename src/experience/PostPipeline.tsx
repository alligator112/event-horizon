import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import finalFrag from './shaders/final.frag.glsl?raw';
import { journey } from './journey';

interface PostPipelineProps {
  onReady?: () => void;
}

/** Очередь запросов на «фото»: один кадр рендерится в повышенном разрешении и сохраняется в PNG. */
export const photoRequest: {
  current: null | { targetWidth: number; resolve: (dataUrl: string | null) => void };
} = { current: null };

/** Запросить снимок текущего кадра (targetWidth — желаемая ширина PNG в пикселях). */
export function requestPhoto(targetWidth = 3840, timeoutMs = 30000): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    photoRequest.current = { targetWidth, resolve: finish };
    window.setTimeout(() => {
      if (photoRequest.current && photoRequest.current.resolve === finish) photoRequest.current = null;
      finish(null);
    }, timeoutMs);
  });
}

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uTime: { value: 0 },
    uExposure: { value: 1.05 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.032 },
    uChroma: { value: 0.25 },
    uSpeed: { value: 0 },
    uSharpen: { value: 0.05 },
    uZoomBlur: { value: 0 },
    uAnamorph: { value: 0.5 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uContrast: { value: 1 },
    uSat: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: finalFrag,
};

/**
 * Ручной пост-процесс: HDR-сцена → UnrealBloom → финальный ACES-пасс
 * с цветокоррекцией, повышением резкости, смазом в полёте, анаморфными
 * бликами, виньеткой, зерном и sRGB. В эко-режиме рендер идёт с частотой
 * ~30 FPS, а в скрытой вкладке — стоит.
 */
export function PostPipeline({ onReady }: PostPipelineProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const sizeRef = useRef(size);
  sizeRef.current = size;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const appliedDpr = useRef(-1);
  const lastRenderAt = useRef(0);

  // GPU-таймер (EXT_disjoint_timer_query_webgl2): позволяет честно измерять
  // стоимость кадра в миллисекундах независимо от частоты обновления экрана.
  const timerRef = useRef({
    ctx: null as WebGL2RenderingContext | null,
    ext: null as {
      TIME_ELAPSED_EXT: number;
      GPU_DISJOINT_EXT: number;
    } | null,
    pending: null as WebGLQuery | null,
    pendingAt: 0,
    // Первые 2 с после первого кадра не учитываем в GPU-статистике: компиляция
    // шейдеров, загрузка звёздной карты и первый прогрев дают разовые всплески.
    smoothFrom: 0,
    smoothed: -1,
    lastFrame: -1000,
  });

  useEffect(() => {
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const ext = ctx.getExtension('EXT_disjoint_timer_query_webgl2');
    timerRef.current.ctx = ctx;
    timerRef.current.ext = ext ?? null;
    return () => {
      if (timerRef.current.pending && timerRef.current.ctx) {
        timerRef.current.ctx.deleteQuery(timerRef.current.pending);
      }
      timerRef.current.pending = null;
      timerRef.current.ext = null;
    };
  }, [gl]);

  const { composer, bloomPass, finalPass } = useMemo(() => {
    const comp = new EffectComposer(gl);
    comp.setPixelRatio(1);
    comp.setSize(Math.max(1, gl.domElement.width), Math.max(1, gl.domElement.height));

    const renderPass = new RenderPass(scene, camera);
    comp.addPass(renderPass);

    const bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.65, 0.62, 0.9);
    comp.addPass(bloom);

    const final = new ShaderPass(FinalShader);
    final.renderToScreen = true;
    comp.addPass(final);

    return { composer: comp, bloomPass: bloom, finalPass: final };
  }, [gl, scene, camera]);

  useEffect(() => {
    appliedDpr.current = -1;
    composer.setSize(Math.max(1, size.width), Math.max(1, size.height));
  }, [composer, size.width, size.height]);

  useEffect(
    () => () => {
      composer.dispose();
    },
    [composer],
  );

  /** Выставляет параметры bloom и финального пасса под текущий кадр. */
  const applyOutputs = (time: number) => {
    const live = journey.live;
    const s = live.channels;
    const q = live.quality.preset;
    const w = Math.max(1, gl.domElement.width);
    const h = Math.max(1, gl.domElement.height);

    // Bloom: управляемый, с порогом по HDR-яркости. Порог 1.55 отсекает
    // туманность и звёздную пыль, оставляя сияние только горячим источником.
    bloomPass.strength = s.bloom * 0.62 * (0.9 + 0.1 * q.bloomQuality);
    bloomPass.radius = s.bloomRadius * 0.96;
    bloomPass.threshold = 1.55;

    const fu = finalPass.uniforms;
    fu.uResolution.value.set(w, h);
    fu.uTexel.value.set(1 / w, 1 / h);
    fu.uTime.value = time;
    fu.uExposure.value = s.exposure;
    fu.uVignette.value = s.vignette;
    fu.uGrain.value = s.grain * (live.reducedMotion ? 0.5 : 1);
    fu.uChroma.value = s.chroma;
    fu.uSpeed.value = Math.min(1.3, Math.abs(live.velocity) * 9.0);
    // Резкость: тем сильнее, чем ниже внутреннее разрешение относительно CSS-пикселей.
    const eff = live.renderDpr;
    fu.uSharpen.value = Math.min(0.56, 0.045 + Math.max(0, 0.95 - eff) * 0.82);
    // Лёгкий радиальный смаз только на быстрой прокрутке: на обычной скорости
    // (|velocity| ≈ 0.1) это ~0.02, чтобы дыра и кольцо оставались чёткими.
    fu.uZoomBlur.value = live.reducedMotion ? 0 : Math.min(0.032, Math.abs(live.velocity) * 0.22);
    fu.uAnamorph.value = q.lowCost ? 0.34 : 0.52;
    fu.uTint.value.set(s.tintR, s.tintG, s.tintB);
    fu.uContrast.value = s.contrast;
    fu.uSat.value = s.sat;
  };

  useFrame((_, delta) => {
    const live = journey.live;
    const sz = sizeRef.current;
    const now = performance.now();
    const frametime = Math.min(0.05, delta);

    if (document.hidden) {
      // После возврата на вкладку не считаем «дыру» в кадрах за FPS.
      lastRenderAt.current = 0;
      return;
    }

    // Применяем новое динамическое разрешение (меняется редко).
    if (appliedDpr.current !== live.renderDpr) {
      appliedDpr.current = live.renderDpr;
      gl.setPixelRatio(live.renderDpr);
      composer.setPixelRatio(live.renderDpr);
      composer.setSize(Math.max(1, sz.width), Math.max(1, sz.height));
    }

    // ── «Фото»: один кадр в повышенном разрешении → PNG (работает и в эко-режиме).
    const req = photoRequest.current;
    if (req) {
      photoRequest.current = null;
      const cw = Math.max(1, sz.width);
      const ch = Math.max(1, sz.height);
      const prevDpr = live.renderDpr;
      try {
        // Ограничение — 4096 px по КАЖДОЙ стороне (и текстура, и renderbuffer):
        // в ландшафте 1920×1080 это даёт 3840×2160, в портрете — 4096 px по высоте,
        // чтобы кадр не превысил лимиты GPU на телефонах.
        const glCtx = gl.getContext() as WebGL2RenderingContext;
        const maxSide = Math.min(
          gl.capabilities.maxTextureSize || 4096,
          glCtx.getParameter(glCtx.MAX_RENDERBUFFER_SIZE) || 4096,
          4096,
        );
        const curW = Math.max(1, Math.round(cw * prevDpr));
        const curH = Math.max(1, Math.round(ch * prevDpr));
        let wantW = Math.min(req.targetWidth, maxSide);
        const wantH = (wantW * ch) / cw;
        if (wantH > maxSide) wantW = (maxSide * cw) / ch;
        const mult = Math.max(1, Math.min(wantW / curW, maxSide / curW, maxSide / curH, 6));
        const photoDpr = prevDpr * mult;
        gl.setPixelRatio(photoDpr);
        composer.setPixelRatio(photoDpr);
        composer.setSize(cw, ch);
        applyOutputs(live.time);
        composer.render(frametime);
        const url = gl.domElement.toDataURL('image/png');
        gl.setPixelRatio(prevDpr);
        composer.setPixelRatio(prevDpr);
        composer.setSize(cw, ch);
        appliedDpr.current = prevDpr;
        lastRenderAt.current = now;
        req.resolve(url);
      } catch {
        try {
          gl.setPixelRatio(prevDpr);
          composer.setPixelRatio(prevDpr);
          composer.setSize(cw, ch);
        } catch {
          // ignore
        }
        appliedDpr.current = -1;
        req.resolve(null);
      }
      return;
    }

    const paused30 = live.eco || now < live.force30Until;
    live.perf.paused30 = paused30;
    if (paused30) {
      // Эко-режим: целевые ~30 FPS — пропускаем каждый второй кадр rAF.
      if (now - lastRenderAt.current < 31) return;
    }

    // Фактическая частота ОТРИСОВАННЫХ кадров (а не цель эко-режима):
    // именно её видят HUD, панель качества и алгоритм адаптации.
    const prevRenderAt = lastRenderAt.current;
    lastRenderAt.current = now;
    if (prevRenderAt > 0) {
      const renderDt = now - prevRenderAt;
      if (renderDt > 1 && renderDt < 250) {
        const pf = live.perf;
        pf.frameMs = pf.frameMs > 0 ? pf.frameMs * 0.86 + renderDt * 0.14 : renderDt;
        pf.avgMs = pf.frameMs;
        pf.fps = 1000 / pf.frameMs;
      }
    }

    applyOutputs(live.time);

    // ── GPU-таймер: один замер раз в ~12 кадров, без блокировки пайплайна.
    const timer = timerRef.current;
    const ctx = timer.ctx;
    const ext = timer.ext;
    if (ctx && ext) {
      if (timer.pending) {
        const available = ctx.getQueryParameter(timer.pending, ctx.QUERY_RESULT_AVAILABLE);
        if (available) {
          const disjoint = ctx.getParameter(ext.GPU_DISJOINT_EXT);
          if (!disjoint) {
            const ns = ctx.getQueryParameter(timer.pending, ctx.QUERY_RESULT) as number;
            const ms = ns / 1e6;
            // Выбросы (компиляция шейдера, загрузка текстуры, возврат из фона) и
            // замеры прогрева не должны попадать в сглаженное GPU-время и пугать
            // алгоритм адаптации.
            if (ms > 0 && ms < 70 && timer.pendingAt >= timer.smoothFrom) {
              timer.smoothed = timer.smoothed > 0 ? timer.smoothed * 0.72 + ms * 0.28 : ms;
              live.perf.gpuMs = timer.smoothed;
            }
          }
          ctx.deleteQuery(timer.pending);
          timer.pending = null;
        }
      }
    }
    let queryStarted: WebGLQuery | null = null;
    if (ctx && ext && !timer.pending && live.renderCount - timer.lastFrame >= 12) {
      queryStarted = ctx.createQuery();
      if (queryStarted) {
        ctx.beginQuery(ext.TIME_ELAPSED_EXT, queryStarted);
        timer.lastFrame = live.renderCount;
        timer.pendingAt = now;
      }
    }

    composer.render(frametime);

    if (queryStarted && ctx && ext) {
      ctx.endQuery(ext.TIME_ELAPSED_EXT);
      timer.pending = queryStarted;
    }
    live.renderCount += 1;

    if (!live.firstFrame) {
      live.firstFrame = true;
      timerRef.current.smoothFrom = now + 2000;
      onReadyRef.current?.();
    }
  }, 100);

  return null;
}
