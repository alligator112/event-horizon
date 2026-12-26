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

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uTime: { value: 0 },
    uExposure: { value: 1.05 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.032 },
    uChroma: { value: 0.25 },
    uSpeed: { value: 0 },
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
 * с виньеткой, зерном, лёгкой хроматической аберрацией и sRGB.
 * В эко-режиме рендер идёт с частотой ~30 FPS, а в скрытой вкладке — стоит.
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

  useFrame((_, delta) => {
    const live = journey.live;
    const sz = sizeRef.current;
    const now = performance.now();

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

    const s = live.channels;
    const q = live.quality.preset;

    // Bloom: управляемый, с порогом по HDR-яркости. Порог 1.55 отсекает
    // туманность и звёздную пыль, оставляя сияние только горячим источником.
    bloomPass.strength = s.bloom * 0.62 * (0.9 + 0.1 * q.bloomQuality);
    bloomPass.radius = s.bloomRadius * 0.96;
    bloomPass.threshold = 1.55;

    const fu = finalPass.uniforms;
    fu.uResolution.value.set(gl.domElement.width, gl.domElement.height);
    fu.uTime.value = live.time;
    fu.uExposure.value = s.exposure;
    fu.uVignette.value = s.vignette;
    fu.uGrain.value = s.grain * (live.reducedMotion ? 0.5 : 1);
    fu.uChroma.value = s.chroma;
    fu.uSpeed.value = Math.min(1.3, Math.abs(live.velocity) * 9.0);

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
            timer.smoothed = timer.smoothed > 0 ? timer.smoothed * 0.72 + ms * 0.28 : ms;
            live.perf.gpuMs = timer.smoothed;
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
      }
    }

    composer.render(Math.min(0.05, delta));

    if (queryStarted && ctx && ext) {
      ctx.endQuery(ext.TIME_ELAPSED_EXT);
      timer.pending = queryStarted;
    }
    live.renderCount += 1;

    if (!live.firstFrame) {
      live.firstFrame = true;
      onReadyRef.current?.();
    }
  }, 100);

  return null;
}
