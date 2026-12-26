import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  journey,
  computeCamera,
  QUALITY_PRESETS,
  detectInitialTier,
  type EffectiveTier,
  type QualityMode,
  type QualityPreset,
} from './journey';

interface DirectorProps {
  qualityMode: QualityMode;
}

interface QualityRuntime {
  mode: QualityMode;
  tier: EffectiveTier;
  preset: QualityPreset;
  scale: number;
  accMs: number;
  accFrames: number;
  windowMs: number;
  goodWindows: number;
  lowAtMin: number;
  lastApply: number;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

function startScaleFor(preset: QualityPreset, mode: QualityMode, mobile: boolean): number {
  if (mobile) return Math.min(preset.maxScale, Math.max(preset.startScale, 0.86));
  if (mode === 'auto' && preset.tier === 'balanced') return Math.max(preset.startScale, 0.94);
  return preset.startScale;
}

/**
 * Режиссёр кадра: сглаживает прогресс прокрутки и мышь, вычисляет камеру,
 * следит за FPS, динамическим разрешением и «эко-режимом» на простое.
 */
export function Director({ qualityMode }: DirectorProps) {
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const initialTier = useRef<EffectiveTier>(detectInitialTier());
  const initialPreset = QUALITY_PRESETS[initialTier.current];
  const initialScale = startScaleFor(initialPreset, qualityMode, journey.live.mobile);

  const rt = useRef<QualityRuntime>({
    mode: qualityMode,
    tier: initialTier.current,
    preset: initialPreset,
    scale: initialScale,
    accMs: 0,
    accFrames: 0,
    windowMs: 1250,
    goodWindows: 0,
    lowAtMin: 0,
    lastApply: 0,
  });
  const lastTs = useRef(0);
  const wasPaused = useRef(false);

  const syncQuality = () => {
    const q = rt.current;
    const live = journey.live;
    live.quality.mode = q.mode;
    live.quality.effective = q.tier;
    live.quality.preset = q.preset;
    live.quality.scale = q.scale;
    live.perf.effectiveTier = q.tier;
    live.perf.scale = q.scale;
    live.perf.steps = q.preset.steps;
    live.perf.dust = q.preset.dust;
  };

  const resetCounters = (now: number) => {
    const q = rt.current;
    q.accMs = 0;
    q.accFrames = 0;
    q.goodWindows = 0;
    q.lowAtMin = 0;
    q.lastApply = now;
  };

  const applyMode = (mode: QualityMode, now: number) => {
    const q = rt.current;
    const tier: EffectiveTier = mode === 'auto' ? detectInitialTier() : mode;
    const preset = QUALITY_PRESETS[tier];
    q.mode = mode;
    q.tier = tier;
    q.preset = preset;
    q.scale = startScaleFor(preset, mode, journey.live.mobile);
    resetCounters(now);
    syncQuality();
  };

  const dropTier = (now: number) => {
    const q = rt.current;
    const next: EffectiveTier = q.tier === 'cinematic' ? 'balanced' : 'eco';
    const preset = QUALITY_PRESETS[next];
    q.tier = next;
    q.preset = preset;
    q.scale = startScaleFor(preset, q.mode, journey.live.mobile);
    q.accMs = 0;
    q.accFrames = 0;
    q.goodWindows = 0;
    q.lowAtMin = 0;
    q.lastApply = now + 500;
  };

  // Смена режима качества из интерфейса.
  useEffect(() => {
    applyMode(qualityMode, performance.now());
    journey.markInteraction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualityMode]);

  // Ввод, reduced-motion, видимость вкладки.
  useEffect(() => {
    const live = journey.live;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => {
      live.reducedMotion = mq.matches;
    };
    onMq();
    mq.addEventListener?.('change', onMq);

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      live.mouseTX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      live.mouseTY = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      journey.markInteraction();
    };
    const onPointerLeave = () => {
      live.mouseTX = 0;
      live.mouseTY = 0;
    };
    const wake = () => journey.markInteraction();

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('wheel', wake, { passive: true });
    window.addEventListener('touchstart', wake, { passive: true });
    window.addEventListener('touchmove', wake, { passive: true });
    window.addEventListener('keydown', wake);
    window.addEventListener('resize', wake);

    return () => {
      mq.removeEventListener?.('change', onMq);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('wheel', wake);
      window.removeEventListener('touchstart', wake);
      window.removeEventListener('touchmove', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('resize', wake);
    };
  }, []);

  useFrame(() => {
    const live = journey.live;
    const q = rt.current;
    const now = performance.now();
    const rawMs = lastTs.current > 0 ? Math.min(250, now - lastTs.current) : 16.7;
    lastTs.current = now;
    const dt = Math.min(0.05, Math.max(0.0005, rawMs / 1000));
    live.time += dt;

    // Плавные мышь и прогресс (дополнительно к Lenis и ScrollTrigger).
    const mouseLambda = live.reducedMotion ? 14 : 3.2;
    live.mouseX = damp(live.mouseX, live.reducedMotion ? 0 : live.mouseTX, mouseLambda, dt);
    live.mouseY = damp(live.mouseY, live.reducedMotion ? 0 : live.mouseTY, mouseLambda, dt);

    const target = journey.targetProgress;
    const prevProgress = live.progress;
    live.progress = damp(live.progress, target, 11, dt);
    if (Math.abs(live.progress - target) < 0.00004) live.progress = target;
    const instVelocity = dt > 0 ? (live.progress - prevProgress) / dt : 0;
    live.velocity = damp(live.velocity, instVelocity, 4.5, dt);

    const sz = sizeRef.current;
    const w = sz.width;
    const h = Math.max(1, sz.height);
    const deviceDpr = window.devicePixelRatio || 1;
    live.viewportW = w;
    live.viewportH = h;
    live.aspect = w / h;
    live.deviceDpr = deviceDpr;

    // Эко-режим: после 6 секунд без ввода и движения не тратим GPU на 60 FPS.
    const moving = Math.abs(target - live.progress) > 0.0004 || Math.abs(live.velocity) > 0.004;
    const forcing = now < live.force30Until;
    live.eco = !forcing && now - live.lastInteraction > 6000 && !moving;
    live.perf.paused30 = live.eco || forcing;
    live.perf.guard = now < live.guardUntil;

    // Камера.
    const bufH = gl.domElement.height || h;
    const camResult = computeCamera({
      progress: live.progress,
      mouseX: live.mouseX,
      mouseY: live.mouseY,
      time: live.time,
      aspect: live.aspect,
      pixelHeight: bufH,
      reducedMotion: live.reducedMotion,
    });
    live.camera = camResult.camera;
    live.channels = camResult.s;

    // ── Контроль производительности ────────────────────────────────
    const paused = live.perf.paused30;
    if (paused) {
      live.perf.fps = 30;
      q.accMs = 0;
      q.accFrames = 0;
      wasPaused.current = true;
    } else {
      const warmedUp = now - q.lastApply > 700;
      if (!wasPaused.current && warmedUp && rawMs > 2) {
        q.accMs += rawMs;
        q.accFrames += 1;
      }
      wasPaused.current = false;

      if (q.accMs >= q.windowMs && q.accFrames > 8) {
        const fps = q.accFrames / (q.accMs / 1000);
        live.perf.fps = fps;
        live.perf.avgMs = q.accMs / q.accFrames;
        q.accMs = 0;
        q.accFrames = 0;

        const gpuMs = live.perf.gpuMs;
        const tooSlow = fps < 51.5 || (gpuMs > 0 && gpuMs > 14.2 && fps < 57.0);
        if (tooSlow) {
          q.goodWindows = 0;
          if (q.scale > q.preset.minScale + 0.004) {
            q.scale = Math.max(q.preset.minScale, q.scale * 0.9);
            q.lowAtMin = 0;
            q.lastApply = now; // короткая пауза после смены разрешения
          } else {
            q.lowAtMin += 1;
            if (q.lowAtMin >= 3) {
              if (q.mode === 'auto' && q.tier !== 'eco') {
                dropTier(now);
              } else {
                // Продолжительная перегрузка: принудительная пауза-охлаждение 30 FPS.
                live.force30Until = now + 18000;
                live.guardUntil = now + 18000;
                q.lastApply = now;
                q.lowAtMin = 0;
              }
            }
          }
        } else {
          q.lowAtMin = Math.max(0, q.lowAtMin - 1);
          // Повышаем разрешение только при устойчивом запасе и по GPU-таймеру:
          // это исключает «качели» масштаба на дисплеях 144 Гц.
          const highFps = fps > 58.6;
          const gpuHeadroom = gpuMs > 0 ? gpuMs < 9.6 : fps > 59.2;
          if (highFps && gpuHeadroom) {
            q.goodWindows += 1;
            if (q.goodWindows >= 3) {
              q.goodWindows = 0;
              if (q.scale < q.preset.maxScale - 0.004) {
                q.scale = Math.min(q.preset.maxScale, q.scale * 1.035);
                q.lastApply = now;
              }
            }
          } else {
            q.goodWindows = 0;
          }
        }
        syncQuality();
      }
    }

    // Итоговое динамическое разрешение.
    const maxDpr = q.preset.maxDpr;
    const targetDpr = Math.max(0.35, Math.min(deviceDpr, maxDpr) * q.scale);
    live.renderDpr = Math.round(targetDpr * 1000) / 1000;
    live.quality.mode = q.mode;
    live.quality.effective = q.tier;
    live.quality.preset = q.preset;
    live.quality.scale = q.scale;
    live.perf.scale = q.scale;
    live.perf.dpr = live.renderDpr;
    live.perf.bufferW = Math.round(w * live.renderDpr);
    live.perf.bufferH = Math.round(h * live.renderDpr);
    live.perf.steps = q.preset.steps;
    live.perf.dust = q.preset.dust;
    live.perf.effectiveTier = q.tier;
    live.perf.guard = now < live.guardUntil;
  }, -100);

  return null;
}
