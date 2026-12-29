import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  journey,
  computeCamera,
  computeObservatoryCamera,
  sampleChannels,
  QUALITY_PRESETS,
  resolveTier,
  startScaleFor,
  type Channels,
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
  windowMs: number;
  /** Последовательные окна с подходящим запасом (для повышения разрешения). */
  goodWindows: number;
  /** Последовательные «плохие» окна по FPS и по GPU-времени. */
  badFps: number;
  badGpu: number;
  /** Последовательные окна перегрузки на минимальном масштабе. */
  lowAtMin: number;
  /** Счётчики кадров окна: нужны, чтобы отличить перегрузку от троттлинга браузера. */
  frameCount: number;
  longFrames: number;
  lastApply: number;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

/**
 * Режиссёр кадра: сглаживает прогресс прокрутки и мышь, вычисляет камеру,
 * следит за реальным FPS (его измеряет PostPipeline по фактически отрисованным кадрам),
 * управляет динамическим разрешением, уровнем качества и эко-режимом на простое.
 *
 * Важно: адаптация работает и в эко-режиме (когда рендер идёт на ~30 FPS), поэтому
 * на медленной встроенной графике сайт снижает нагрузку, даже если пользователь
 * просто смотрит на сцену и ничего не делает.
 */
export function Director({ qualityMode }: DirectorProps) {
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const rt = useRef<QualityRuntime | null>(null);
  if (!rt.current) {
    const gpu = journey.live.gpu;
    const mobile = journey.live.mobile;
    const tier = resolveTier(qualityMode, gpu, mobile);
    const preset = QUALITY_PRESETS[tier];
    rt.current = {
      mode: qualityMode,
      tier,
      preset,
      scale: startScaleFor(tier, qualityMode, gpu, mobile),
      accMs: 0,
      windowMs: 1100,
      goodWindows: 0,
      badFps: 0,
      badGpu: 0,
      lowAtMin: 0,
      frameCount: 0,
      longFrames: 0,
      // Первое окно оценки закрывается не раньше ~3.3 с после старта: компиляция
      // шейдеров, загрузка текстуры звёздного неба и первый прогрев GPU дают
      // разовые всплески, которые не должны снижать разрешение.
      lastApply: performance.now() + 2200,
    };
  }
  const lastTs = useRef(0);

  const syncQuality = () => {
    const q = rt.current!;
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
    const q = rt.current!;
    q.accMs = 0;
    q.goodWindows = 0;
    q.badFps = 0;
    q.badGpu = 0;
    q.lowAtMin = 0;
    q.frameCount = 0;
    q.longFrames = 0;
    q.lastApply = now;
  };

  const applyMode = (mode: QualityMode, now: number) => {
    const q = rt.current!;
    const live = journey.live;
    const tier = resolveTier(mode, live.gpu, live.mobile);
    const preset = QUALITY_PRESETS[tier];
    q.mode = mode;
    q.tier = tier;
    q.preset = preset;
    q.scale = startScaleFor(tier, mode, live.gpu, live.mobile);
    resetCounters(now);
    syncQuality();
  };

  /** Авто-режим: понижаем уровень, сохраняя (и слегка уменьшая) масштаб. */
  const dropTier = (now: number) => {
    const q = rt.current!;
    const next: EffectiveTier = q.tier === 'cinematic' ? 'balanced' : 'eco';
    const preset = QUALITY_PRESETS[next];
    q.tier = next;
    q.preset = preset;
    q.scale = Math.min(preset.maxScale, Math.max(preset.minScale, q.scale * 0.95));
    resetCounters(now);
    syncQuality();
  };

  /**
   * Оценка одного окна (~1.1 с). Главный сигнал — GPU-время кадра из таймера
   * (стабильно и не зависит от частоты экрана и джиттера rAF); FPS — второй сигнал.
   * Пока GPU-время ниже 90 % бюджета, провалы FPS игнорируются (это не нехватка
   * GPU); когда GPU-таймера нет, реакция на низкий FPS — после 2 подряд «плохих»
   * окон, с таймером — после 3. Случайный провал (GC, переключение вкладки) не
   * должен сбрасывать разрешение.
   */
  const evaluateQuality = (now: number, paused: boolean) => {
    const live = journey.live;
    const q = rt.current!;
    const fps = live.perf.fps;
    const gpuMs = live.perf.gpuMs;
    const gpuKnown = gpuMs > 0 && Number.isFinite(gpuMs);
    if (!Number.isFinite(fps) || fps <= 1) return;

    const canReduce = q.scale > q.preset.minScale + 0.004;
    const reduce = (factor: number) => {
      q.scale = Math.max(q.preset.minScale, q.scale * Math.min(0.92, Math.max(0.76, factor)));
      q.lastApply = now;
      q.goodWindows = 0;
      q.badFps = 0;
      q.badGpu = 0;
      q.lowAtMin = 0;
      syncQuality();
    };

    if (paused) {
      // Эко-режим / пауза: цель ~30 FPS (кадр раз в ~33 мс). Если не тянем и это — снижаем нагрузку.
      q.goodWindows = 0;
      if (fps < 24.5) q.badFps += 1;
      else q.badFps = 0;
      if (gpuKnown) {
        if (gpuMs > 30) q.badGpu += 1;
        else q.badGpu = 0;
      }
      if (q.badFps >= 2 || q.badGpu >= 2) {
        if (canReduce) {
          reduce(gpuKnown && gpuMs > 30 ? Math.sqrt(22 / gpuMs) : 0.85);
        } else {
          q.lowAtMin += 1;
          if (q.lowAtMin >= 2 && q.mode === 'auto' && q.tier !== 'eco') {
            dropTier(now);
          } else {
            q.lastApply = now;
            q.badFps = 0;
            q.badGpu = 0;
          }
        }
      }
      return;
    }

    // Активный режим: цель 60+ FPS, но резкость важнее «любой ценой 144 Гц».
    // Бюджеты GPU-времени: облегчённый профиль (встроенная графика) — до 12.8 мс,
    // полный (дискретные видеокарты) — до 13.2 мс: этого достаточно для 60 FPS с
    // запасом на композитинг, а разрешение снижается только при реальной перегрузке
    // (например, когда GPU параллельно занят другим приложением), а не от каждого
    // всплеска.
    const low = q.preset.lowCost;
    const gpuHigh = low ? 12.8 : 13.2;
    const gpuTarget = low ? 11.4 : 12.0;
    const gpuLow = low ? 9.8 : 10.4;

    // FPS — второй сигнал, но при работающем GPU-таймере он используется только
    // как подтверждение: если GPU-время с запасом (ниже 90 % бюджета), провалы
    // FPS вызваны не видеокартой (планировщик, окклюзия окна, фон), и снижать
    // разрешение из-за них нельзя — иначе картинка без причины становится мягкой.
    const gpuComfortable = gpuKnown && gpuMs < gpuHigh * 0.9;
    if (fps < 48 && !gpuComfortable) q.badFps += 1;
    else q.badFps = 0;
    if (gpuKnown) {
      if (gpuMs > gpuHigh) q.badGpu += 1;
      else q.badGpu = 0;
    }

    const fpsTrigger = q.badFps >= (gpuKnown ? 3 : 2);
    const gpuTrigger = gpuKnown && q.badGpu >= (gpuMs > gpuHigh * 1.3 ? 1 : 2);
    if (fpsTrigger || gpuTrigger) {
      if (canReduce) {
        reduce(gpuTrigger ? Math.sqrt(gpuTarget / gpuMs) : fps < 40 ? 0.82 : 0.9);
        return;
      }
      // Масштаб уже на минимуме.
      q.goodWindows = 0;
      q.lowAtMin += 1;
      if (q.lowAtMin >= 2) {
        if (q.mode === 'auto' && q.tier !== 'eco') {
          dropTier(now);
        } else {
          // Продолжительная перегрузка: принудительная пауза ~30 FPS на 18 с.
          live.force30Until = now + 18000;
          live.guardUntil = now + 18000;
          live.perf.guard = true;
          q.lastApply = now;
          q.lowAtMin = 0;
          q.badFps = 0;
          q.badGpu = 0;
        }
      }
      return;
    }

    q.lowAtMin = 0;
    // Повышаем разрешение небольшими шагами (3.5%) только при устойчивом запасе:
    // FPS выше 58.6 и GPU-время заметно ниже бюджета (или FPS > 59.2 без таймера).
    // Достаточно двух хороших окон подряд: порог повышения (10.4 мс) заметно ниже
    // порога снижения (13.2 мс), поэтому «качелей» нет.
    const gpuHeadroom = gpuKnown ? gpuMs < gpuLow : fps > 59.2;
    if (fps > 58.6 && gpuHeadroom) {
      q.goodWindows += 1;
      if (q.goodWindows >= 2) {
        q.goodWindows = 0;
        if (q.scale < q.preset.maxScale - 0.004) {
          q.scale = Math.min(q.preset.maxScale, q.scale * 1.035);
          q.lastApply = now;
          syncQuality();
        }
      }
    } else {
      q.goodWindows = 0;
    }
  };

  // Смена режима качества из интерфейса.
  useEffect(() => {
    applyMode(qualityMode, performance.now());
    journey.markInteraction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualityMode]);

  // Ввод, reduced-motion.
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

    // Гироскоп на мобильных: после первого касания (на iOS — с запросом
    // разрешения) лёгкий наклон устройства даёт параллакс камеры.
    let gyroAttached = false;
    let gyroBase: { beta: number; gamma: number } | null = null;
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      if (!gyroBase) {
        gyroBase = { beta: e.beta, gamma: e.gamma };
        return;
      }
      if (journey.live.mode === 'observatory') return;
      const tx = Math.max(-1, Math.min(1, (e.gamma - gyroBase.gamma) / 16));
      const ty = Math.max(-1, Math.min(1, -(e.beta - gyroBase.beta) / 16));
      live.mouseTX = live.mouseTX * 0.72 + tx * 0.28;
      live.mouseTY = live.mouseTY * 0.72 + ty * 0.28;
    };
    const attachGyro = () => {
      if (gyroAttached) return;
      gyroAttached = true;
      window.addEventListener('deviceorientation', onOrient);
    };
    let gyroArmed = false;
    const armGyro = () => {
      if (gyroArmed || !live.mobile) return;
      gyroArmed = true;
      const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } })
        .DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        DOE.requestPermission()
          .then((res) => {
            if (res === 'granted') attachGyro();
          })
          .catch(() => undefined);
      } else {
        attachGyro();
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('wheel', wake, { passive: true });
    window.addEventListener('touchstart', wake, { passive: true });
    window.addEventListener('touchmove', wake, { passive: true });
    window.addEventListener('touchend', armGyro, { passive: true });
    window.addEventListener('click', armGyro);
    window.addEventListener('keydown', wake);
    window.addEventListener('resize', wake);

    return () => {
      mq.removeEventListener?.('change', onMq);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('wheel', wake);
      window.removeEventListener('touchstart', wake);
      window.removeEventListener('touchmove', wake);
      window.removeEventListener('touchend', armGyro);
      window.removeEventListener('click', armGyro);
      window.removeEventListener('deviceorientation', onOrient);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('resize', wake);
    };
  }, []);

  useFrame(() => {
    const live = journey.live;
    const q = rt.current!;
    const now = performance.now();
    const rawMs = lastTs.current > 0 ? Math.min(250, now - lastTs.current) : 16.7;
    lastTs.current = now;
    const dt = Math.min(0.05, Math.max(0.0005, rawMs / 1000));
    const obsMode = live.mode === 'observatory';
    live.time += dt * (obsMode ? live.obs.timeScale : 1);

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
    // В обсерватории сцена всегда «живая» (пользователь её разглядывает) — эко выключен.
    const moving = Math.abs(target - live.progress) > 0.0004 || Math.abs(live.velocity) > 0.004;
    const forcing = now < live.force30Until;
    live.eco = !obsMode && !forcing && now - live.lastInteraction > 6000 && !moving;
    live.perf.paused30 = live.eco || forcing;
    live.perf.guard = now < live.guardUntil;

    // Камера.
    const bufH = gl.domElement.height || h;
    if (obsMode) {
      // Обсерватория: медленный автоповорот, если пользователь ничего не трогает.
      const o = live.obs;
      const ol = live.obsLive;
      if (o.orbit && now - live.obsTouch > 2400) o.az += 2.4 * dt;
      live.velocity = damp(live.velocity, 0, 6, dt);
      ol.az = damp(ol.az, o.az, 7.5, dt);
      ol.el = damp(ol.el, o.el, 7.5, dt);
      ol.dist = damp(ol.dist, o.dist, 5.5, dt);
      const oc = computeObservatoryCamera(ol, live.aspect, bufH, live.time, live.reducedMotion);
      live.camera = oc;
      const base = sampleChannels(1.0);
      const ch: Channels = {
        ...base,
        D: ol.dist,
        az: ol.az,
        el: ol.el,
        offX: 0,
        offY: 0,
        roll: 0,
        fov: oc.fov,
        par: 0,
        stars: 1.0,
        nebula: 0.6,
        galaxy: 0.72,
        dust: 0.6,
        streak: 0,
        dustSize: 1.0,
        disk: o.disk,
        doppler: o.doppler,
        haze: 1.08,
        ring: 1.0,
        jet: o.jet,
        signal: 0.35,
        exposure: 1.05,
        bloom: 0.74,
        bloomRadius: 0.67,
        vignette: 0.36,
        grain: 0.03,
        chroma: 0.22,
        shake: 0,
        tintR: 1.03,
        tintG: 1.0,
        tintB: 0.975,
        contrast: 1.05,
        sat: 1.03,
      };
      live.channels = ch;
    } else {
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
    }

    // ── Контроль производительности ────────────────────────────────
    // fps в live.perf — фактическая частота отрисованных кадров (из PostPipeline),
    // включая эко-режим: если на простое реально меньше ~25 FPS, снижаем нагрузку.
    q.accMs += rawMs;
    q.frameCount += 1;
    if (rawMs > 150) q.longFrames += 1;
    if (q.accMs >= q.windowMs) {
      q.accMs = 0;
      // Если больше половины кадров окна пришли с интервалом > 150 мс (свёрнутое
      // или перекрытое окно, троттлинг rAF браузером, а не нехватка GPU) — не
      // оцениваем окно и не сбрасываем качество.
      const throttled = q.longFrames * 2 > q.frameCount && q.frameCount > 0;
      q.frameCount = 0;
      q.longFrames = 0;
      if (throttled || document.hidden) {
        q.badFps = 0;
        q.badGpu = 0;
        q.goodWindows = 0;
      } else if (now - q.lastApply >= 900) {
        evaluateQuality(now, live.perf.paused30);
      }
    }

    // Итоговое динамическое разрешение.
    const maxDpr = q.preset.maxDpr;
    const targetDpr = Math.max(0.3, Math.min(deviceDpr, maxDpr) * q.scale);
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
