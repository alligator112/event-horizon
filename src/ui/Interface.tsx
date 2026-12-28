import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CHAPTERS,
  SCENE_WINDOWS,
  chapterIndexFor,
  envelopeFor,
  journey,
  telemetry,
  setObservatory,
  OBS_PRESETS,
  OBS_LIMITS,
  type Chapter,
  type ObservatoryState,
  type QualityMode,
} from '../experience/journey';
import { ambient } from '../audio/ambient';
import { Scenes } from './Scenes';
import {
  ArrowDownIcon,
  CameraIcon,
  CloseIcon,
  CompassIcon,
  InfoIcon,
  LinkIcon,
  OrbitMark,
  PlayIcon,
  ShareIcon,
  SlidersIcon,
  StopIcon,
} from './icons';

export type PanelKind = 'info' | 'quality' | null;

export interface InterfaceProps {
  loaded: boolean;
  activeChapter: number;
  onActiveChapter: (index: number) => void;
  started: boolean;
  onStarted: (started: boolean) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  qualityMode: QualityMode;
  onQualityMode: (mode: QualityMode) => void;
  panel: PanelKind;
  onPanel: (panel: PanelKind) => void;
  hudOn: boolean;
  onToggleHud: () => void;
  onJumpChapter: (index: number) => void;
  onJumpProgress: (p: number, duration?: number) => void;
  onRestart: () => void;
  /* v2 */
  obsMode: boolean;
  onOpenObservatory: () => void;
  onCloseObservatory: () => void;
  film: boolean;
  filmSeconds: number;
  onStartFilm: () => void;
  onStopFilm: () => void;
  onShare: () => void;
  onPhoto: () => void;
  onSyncObsUrl: () => void;
  cleanView: boolean;
  help: boolean;
  onHelp: (open: boolean) => void;
  toast: { id: number; text: string } | null;
}

const MODE_CHIP: Record<QualityMode, string> = {
  auto: 'Авто',
  cinematic: 'Cine',
  balanced: 'Bal',
  eco: 'Eco',
};

const QUALITY_OPTIONS: Array<{ mode: QualityMode; label: string; hint: string }> = [
  {
    mode: 'auto',
    label: 'Авто',
    hint: 'Подбирает профиль под видеокарту (встроенная графика → экономичный) и сам масштабирует разрешение.',
  },
  {
    mode: 'cinematic',
    label: 'Кинематографичный',
    hint: '168 шагов луча · 2 800 частиц · 4 октавы туманности · 4 слоя звёзд. Для дискретных видеокарт.',
  },
  {
    mode: 'balanced',
    label: 'Сбалансированный',
    hint: '140 шагов луча · 2 000 частиц · 3 октавы. Для дискретных видеокарт и старых ноутбуков.',
  },
  {
    mode: 'eco',
    label: 'Экономичный',
    hint: '88 шагов · облегчённые шейдеры неба и диска · 2 слоя звёзд · 1 050 частиц. Для встроенной графики и мобильных.',
  },
];

interface CalloutSpec {
  point: [number, number];
  label: [number, number];
  align: 'left' | 'right';
  hi: number;
  color: string;
  title: string;
  sub: string;
  text: string;
}

const CALLOUT_SPECS: CalloutSpec[] = [
  {
    point: [-0.26, 0.1],
    label: [0.86, -0.8],
    align: 'left',
    hi: 3,
    color: '#f2ede4',
    title: 'Тень',
    sub: 'Горизонт событий',
    text: 'Критическая кривая: лучи, подошедшие ближе ~2.6 Rs, уже не возвращаются к наблюдателю. Тень почти в 2.6 раза больше самой поверхности горизонта (1 Rs) — её рисует гравитация, а не вещество.',
  },
  {
    point: [-0.74, -0.67],
    label: [-1.28, -1.05],
    align: 'right',
    hi: 1,
    color: '#6fb4ff',
    title: 'Фотонное кольцо',
    sub: 'Свет, обогнувший дыру',
    text: 'Свет, на мгновение задержавшийся на фотонной сфере (1.5 Rs) и ушедший к нам. Тонкое кольцо у края тени — это многократно линзированные изображения всего диска.',
  },
  {
    point: [1.35, 0.72],
    label: [0.27, 1.16],
    align: 'left',
    hi: 2,
    color: '#ffb057',
    title: 'Аккреционный диск',
    sub: 'Плазма · доплеровский сдвиг',
    text: 'Плазма на 3–7 Rs (внутренний край — ISCO). Сторона, летящая навстречу, ярче и голубее; над плоскостью клубится корона, а вдоль полюсов уходят слабые струи.',
  },
];

function smooth(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function setText(el: HTMLElement | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Весь DOM-интерфейс поверх 3D-холста: шапка, главы, телеметрия, сцены,
 * выноски, прогресс, панели, обсерватория, «фильм», подсказки. Один rAF-цикл
 * читает journey.live и обновляет только текст/классы — без ре-рендеров React
 * на каждый кадр.
 */
export function Interface(props: InterfaceProps) {
  const propsRef = useRef(props);
  propsRef.current = props;

  const progressFillRef = useRef<HTMLSpanElement>(null);
  const progressKnobRef = useRef<HTMLSpanElement>(null);
  const progressElRef = useRef<HTMLDivElement>(null);
  const progressChapterRef = useRef<HTMLSpanElement>(null);
  const percentRef = useRef<HTMLSpanElement>(null);

  const distRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const headingRef = useRef<HTMLSpanElement>(null);
  const elevRef = useRef<HTMLSpanElement>(null);

  const sourceLayerRef = useRef<HTMLDivElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const einLayerRef = useRef<HTMLDivElement>(null);
  const einTagRef = useRef<HTMLDivElement>(null);
  const calloutsLayerRef = useRef<HTMLDivElement>(null);
  const calloutLineRefs = useRef<Array<SVGLineElement | null>>([]);
  const calloutDotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const calloutLabelRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const shadowRingRef = useRef<HTMLDivElement>(null);

  const hudRef = useRef<HTMLDivElement>(null);
  const hudFpsRef = useRef<HTMLSpanElement>(null);
  const hudOptRef = useRef<HTMLSpanElement>(null);
  const hudMsRef = useRef<HTMLSpanElement>(null);
  const hudGpuRef = useRef<HTMLSpanElement>(null);
  const hudBufRef = useRef<HTMLSpanElement>(null);
  const hudResRef = useRef<HTMLSpanElement>(null);
  const hudTierRef = useRef<HTMLSpanElement>(null);
  const hudStepsRef = useRef<HTMLSpanElement>(null);

  const panelFpsRef = useRef<HTMLSpanElement>(null);
  const panelMsRef = useRef<HTMLSpanElement>(null);
  const panelBufRef = useRef<HTMLSpanElement>(null);
  const panelScaleRef = useRef<HTMLSpanElement>(null);
  const panelStepsRef = useRef<HTMLSpanElement>(null);
  const panelDustRef = useRef<HTMLSpanElement>(null);
  const panelStatusRef = useRef<HTMLParagraphElement>(null);
  const panelActiveRef = useRef<HTMLParagraphElement>(null);
  const panelGpuRef = useRef<HTMLElement>(null);
  const panelGpuNoteRef = useRef<HTMLParagraphElement>(null);

  const filmTimeRef = useRef<HTMLSpanElement>(null);
  const filmFillRef = useRef<HTMLElement>(null);
  const filmPctRef = useRef<HTMLSpanElement>(null);

  const obsAzRef = useRef<HTMLSpanElement>(null);
  const obsElRef = useRef<HTMLSpanElement>(null);
  const obsDistRef = useRef<HTMLSpanElement>(null);

  const lastChapterRef = useRef(-1);
  const startedFlagRef = useRef(false);
  const lastAudioPRef = useRef(-1);

  // ── Локальное состояние UI: выноски, обсерватория, «чистый кадр» ──────
  const [activeCallout, setActiveCallout] = useState<number | null>(null);
  const activeCalloutRef = useRef<number | null>(null);
  activeCalloutRef.current = activeCallout;
  const [obsUi, setObsUi] = useState<ObservatoryState>({ ...journey.live.obs });
  const obsUiRef = useRef(obsUi);
  obsUiRef.current = obsUi;
  const syncTimerRef = useRef(0);

  // Подсветка выносок в шейдере.
  useEffect(() => {
    journey.live.highlight = activeCallout === null ? 0 : CALLOUT_SPECS[activeCallout].hi;
  }, [activeCallout]);

  // При входе в обсерваторию подтягиваем актуальные значения в контролы.
  useEffect(() => {
    if (props.obsMode) setObsUi({ ...journey.live.obs });
    else setActiveCallout(null);
  }, [props.obsMode]);

  // Esc закрывает карточку выноски.
  useEffect(() => {
    if (activeCallout === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveCallout(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeCallout]);

  // Колесо в обсерватории — приближение/удаление (страница при этом не скроллится).
  const changeObsRef = useRef<(patch: Partial<ObservatoryState>) => void>(() => {});
  const changeObs = (patch: Partial<ObservatoryState>) => {
    setObservatory(patch);
    setObsUi((prev) => ({ ...prev, ...patch }));
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      if (journey.live.mode === 'observatory') propsRef.current.onSyncObsUrl();
    }, 450);
  };
  changeObsRef.current = changeObs;

  useEffect(() => {
    if (!props.obsMode) return;
    const onWheel = (e: WheelEvent) => {
      if (journey.live.mode !== 'observatory') return;
      e.preventDefault();
      const o = journey.live.obs;
      changeObsRef.current({ dist: o.dist * Math.exp(e.deltaY * 0.0011) });
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [props.obsMode]);

  // Перетаскивание сцены в обсерватории.
  const dragRef = useRef<{ id: number; x: number; y: number; az: number; el: number } | null>(null);
  const onObsPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const o = journey.live.obs;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, az: o.az, el: o.el };
    journey.live.obsTouch = performance.now();
  };
  const onObsPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const k = e.pointerType === 'touch' ? 0.42 : 0.26;
    changeObsRef.current({
      az: d.az - (e.clientX - d.x) * k,
      el: d.el + (e.clientY - d.y) * k * 0.8,
    });
  };
  const onObsPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.id === e.pointerId) {
      dragRef.current = null;
      propsRef.current.onSyncObsUrl();
    }
  };

  // ── Единый rAF-цикл интерфейса ────────────────────────────────────────
  useEffect(() => {
    let raf = 0;
    const sceneEls = Array.from(document.querySelectorAll<HTMLElement>('[data-scene]'));

    const tick = () => {
      const live = journey.live;
      const p = live.progress;
      const c = live.camera;
      const W = live.viewportW || window.innerWidth;
      const H = live.viewportH || window.innerHeight;
      const cb = propsRef.current;

      // ── Текстовые сцены ────────────────────────────────────────
      for (const el of sceneEls) {
        const id = el.dataset.scene as Chapter['id'];
        const win = SCENE_WINDOWS[id];
        if (!win) continue;
        const env = envelopeFor(win, p);
        el.style.opacity = env.alpha.toFixed(3);
        el.style.visibility = env.alpha < 0.004 ? 'hidden' : 'visible';
        el.style.setProperty('--scene-y', `${env.y.toFixed(2)}px`);
        el.classList.toggle('is-active', p >= win.active[0] && p <= win.active[1]);
      }

      // ── Активная глава / старт ─────────────────────────────────
      const ci = chapterIndexFor(p);
      if (ci !== lastChapterRef.current) {
        lastChapterRef.current = ci;
        cb.onActiveChapter(ci);
      }
      if (!startedFlagRef.current && journey.targetProgress > 0.012) {
        startedFlagRef.current = true;
        cb.onStarted(true);
      } else if (startedFlagRef.current && journey.targetProgress < 0.004 && p < 0.004) {
        startedFlagRef.current = false;
        cb.onStarted(false);
      }

      // ── Прогресс ───────────────────────────────────────────────
      const pct = Math.min(100, Math.max(0, p * 100));
      if (progressFillRef.current) progressFillRef.current.style.width = `${pct.toFixed(2)}%`;
      if (progressKnobRef.current) progressKnobRef.current.style.left = `${pct.toFixed(2)}%`;
      if (progressElRef.current) progressElRef.current.setAttribute('aria-valuenow', String(Math.round(pct)));
      setText(percentRef.current, `${String(Math.round(pct)).padStart(2, '0')}%`);
      setText(progressChapterRef.current, `Глава ${CHAPTERS[ci].num} / 05 · ${CHAPTERS[ci].ru}`);

      // ── Телеметрия (художественные величины) ───────────────────
      setText(distRef.current, c.D >= 100 ? c.D.toFixed(1) : c.D.toFixed(2));
      setText(speedRef.current, telemetry.orbitalSpeed(c.D).toFixed(3));
      setText(timeRef.current, `× ${telemetry.timeRate(c.D).toFixed(3)}`);
      setText(headingRef.current, `${String(Math.round(c.az) % 360).padStart(3, '0')}°`);
      setText(elevRef.current, `${c.el >= 0 ? '+' : '−'}${Math.abs(c.el).toFixed(1)}°`);

      // ── Ретранслятор источника в главе 01 ──────────────────────
      const sourceAlpha = p <= 0.006 ? 1 : 1 - smooth(0.006, 0.07, p);
      const sourceLayer = sourceLayerRef.current;
      if (sourceLayer) {
        sourceLayer.style.opacity = sourceAlpha.toFixed(3);
        sourceLayer.style.visibility = sourceAlpha < 0.004 ? 'hidden' : 'visible';
      }
      const ret = reticleRef.current;
      if (ret && sourceAlpha > 0.004) {
        const cx = (c.bhNdcX * 0.5 + 0.5) * W;
        const cy = (0.5 - c.bhNdcY * 0.5) * H;
        const diskAng = Math.atan(6.8 / Math.max(6.9, c.D));
        const diskR = Math.min(W, H * 1.15) * (Math.tan(diskAng) / c.tanHalf) * 0.5;
        const half = Math.max(36, Math.min(230, diskR * 1.22 + 8));
        ret.style.width = `${(half * 2).toFixed(1)}px`;
        ret.style.height = `${(half * 2).toFixed(1)}px`;
        ret.style.transform = `translate3d(${(cx - half).toFixed(1)}px, ${(cy - half).toFixed(1)}px, 0)`;
      }

      // ── Ярлык «Кольцо Эйнштейна» (глава 03) ────────────────────
      const einLayer = einLayerRef.current;
      if (einLayer) {
        const ea = smooth(0.337, 0.355, p) * (1 - smooth(0.39, 0.423, p));
        einLayer.style.opacity = ea.toFixed(3);
        einLayer.style.visibility = ea < 0.004 ? 'hidden' : 'visible';
        if (ea > 0.004 && einTagRef.current) {
          const cx = (c.bhNdcX * 0.5 + 0.5) * W;
          const cy = (0.5 - c.bhNdcY * 0.5) * H;
          const thetaE = Math.min(1.15, Math.sqrt(1.9 / Math.max(4, c.D)));
          const rPx = (Math.tan(thetaE) / c.tanHalf) * H * 0.5;
          const ang = (-50 * Math.PI) / 180;
          const tx = cx + Math.cos(ang) * rPx;
          const ty = cy + Math.sin(ang) * rPx;
          einTagRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
        }
      }

      // ── Выноски главы 04 ───────────────────────────────────────
      const callAlpha = smooth(0.602, 0.652, p) * (1 - smooth(0.756, 0.798, p));
      const callLayer = calloutsLayerRef.current;
      if (callLayer) {
        callLayer.style.opacity = callAlpha.toFixed(3);
        callLayer.style.visibility = callAlpha < 0.004 ? 'hidden' : 'visible';
        if (callAlpha > 0.004) {
          const cx = (c.bhNdcX * 0.5 + 0.5) * W;
          const cy = (0.5 - c.bhNdcY * 0.5) * H;
          const r = c.shadowR * H * 0.5;
          CALLOUT_SPECS.forEach((spec, i) => {
            const px = cx + spec.point[0] * r;
            const py = cy + spec.point[1] * r;
            const lx = Math.min(W - 16, Math.max(16, cx + spec.label[0] * r));
            const ly = Math.min(H - 78, Math.max(72, cy + spec.label[1] * r));
            const line = calloutLineRefs.current[i];
            const dot = calloutDotRefs.current[i];
            const label = calloutLabelRefs.current[i];
            if (line) {
              line.setAttribute('x1', px.toFixed(1));
              line.setAttribute('y1', py.toFixed(1));
              const endX = spec.align === 'right' ? lx + 6 : lx - 6;
              line.setAttribute('x2', endX.toFixed(1));
              line.setAttribute('y2', (ly + 2).toFixed(1));
            }
            if (dot) {
              dot.setAttribute('cx', px.toFixed(1));
              dot.setAttribute('cy', py.toFixed(1));
            }
            if (label) {
              label.style.transform =
                spec.align === 'right'
                  ? `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-100%, -50%)`
                  : `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(0, -50%)`;
            }
          });
        }
      }
      const ring = shadowRingRef.current;
      if (ring) {
        const show = activeCalloutRef.current === 0 && callAlpha > 0.02;
        ring.style.opacity = show ? String(callAlpha) : '0';
        if (show) {
          const cx = (c.bhNdcX * 0.5 + 0.5) * W;
          const cy = (0.5 - c.bhNdcY * 0.5) * H;
          const R = c.shadowR * H * 0.5;
          ring.style.width = `${(R * 2).toFixed(1)}px`;
          ring.style.height = `${(R * 2).toFixed(1)}px`;
          ring.style.transform = `translate3d(${(cx - R).toFixed(1)}px, ${(cy - R).toFixed(1)}px, 0)`;
        }
      }
      if (callAlpha < 0.01 && activeCalloutRef.current !== null) setActiveCallout(null);

      // ── «Фильм»: тайм-код ──────────────────────────────────────
      if (cb.film) {
        const t = p * cb.filmSeconds;
        setText(filmTimeRef.current, fmtTime(t));
        setText(filmPctRef.current, `${fmtTime(cb.filmSeconds)}`);
        if (filmFillRef.current) filmFillRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, p)).toFixed(3)})`;
      }

      // ── Обсерватория: числовые показания ───────────────────────
      if (cb.obsMode) {
        const o = live.obs;
        setText(obsAzRef.current, `${String(Math.round(((o.az % 360) + 360) % 360)).padStart(3, '0')}°`);
        setText(obsElRef.current, `${o.el >= 0 ? '+' : '−'}${Math.abs(o.el).toFixed(1)}°`);
        setText(obsDistRef.current, `${o.dist.toFixed(2)} Rs`);
      }

      // ── Звук ───────────────────────────────────────────────────
      if (ambient.enabled) {
        if (Math.abs(p - lastAudioPRef.current) > 0.006) {
          lastAudioPRef.current = p;
          ambient.setProgress(p);
        }
        ambient.setSourcePan(Math.max(-1, Math.min(1, c.bhNdcX)) * (cb.obsMode ? 0 : 1));
      }

      // ── HUD и статистика в панели качества ─────────────────────
      const perf = live.perf;
      const paused = perf.paused30;
      const fpsShown = Math.max(0, Math.round(perf.fps));
      const fpsText = String(fpsShown);
      const msText = perf.avgMs.toFixed(1);
      const bufText = `${live.perf.bufferW} × ${live.perf.bufferH}`;
      const tierLabel = live.quality.preset.label;
      const tierShort = live.quality.preset.short;

      if (hudRef.current) hudRef.current.classList.toggle('is-visible', cb.hudOn && !cb.cleanView);
      if (cb.hudOn) {
        setText(hudFpsRef.current, fpsText);
        if (hudOptRef.current) {
          setText(hudOptRef.current, perf.guard ? 'пауза ~30' : 'эко ~30');
          hudOptRef.current.style.display = paused ? '' : 'none';
        }
        setText(hudMsRef.current, msText);
        setText(hudGpuRef.current, perf.gpuMs > 0 ? perf.gpuMs.toFixed(1) : '—');
        setText(hudBufRef.current, bufText);
        setText(hudResRef.current, `${live.renderDpr.toFixed(2)}×`);
        setText(hudTierRef.current, tierShort);
        setText(hudStepsRef.current, `${perf.steps}`);
      }

      if (cb.panel === 'quality') {
        setText(panelFpsRef.current, fpsText);
        setText(panelMsRef.current, msText);
        setText(panelBufRef.current, bufText);
        setText(panelScaleRef.current, `${live.quality.scale.toFixed(2)}× · DPR ${live.renderDpr.toFixed(2)}`);
        setText(panelStepsRef.current, `${perf.steps}`);
        setText(panelDustRef.current, `${perf.dust}`);
        setText(panelActiveRef.current, `Активно: ${tierLabel} · ${perf.steps} шагов луча · ${perf.dust} частиц`);
        setText(panelGpuRef.current, `${live.gpu.short}${live.gpu.integrated ? ' · встроенная графика' : ''}`);
        if (panelGpuNoteRef.current) panelGpuNoteRef.current.style.display = live.gpu.integrated ? '' : 'none';
        setText(
          panelStatusRef.current,
          perf.guard
            ? `Стабилизация: принудительные ~30 FPS из-за продолжительной нагрузки (сейчас ${fpsShown})`
            : paused
              ? `Эко-режим: цель ~30 FPS на простое, фактически ${fpsShown} · ввод возобновит полную частоту`
              : 'Активный рендер · цель 60 FPS · разрешение и профиль подстраиваются автоматически',
        );
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const {
    loaded,
    activeChapter,
    soundOn,
    onToggleSound,
    qualityMode,
    onQualityMode,
    panel,
    onPanel,
    onJumpChapter,
    onJumpProgress,
    onRestart,
    obsMode,
    onOpenObservatory,
    onCloseObservatory,
    film,
    onStartFilm,
    onStopFilm,
    onShare,
    onPhoto,
    cleanView,
    help,
    onHelp,
    toast,
  } = props;

  const setObsInput = (key: 'el' | 'dist' | 'disk' | 'doppler' | 'jet' | 'timeScale', value: number) => {
    const map: Record<string, Partial<ObservatoryState>> = {
      el: { el: value },
      dist: { dist: value },
      disk: { disk: value },
      doppler: { doppler: value },
      jet: { jet: value },
      timeScale: { timeScale: value },
    };
    changeObs(map[key]);
  };

  const onProgressPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onJumpProgress(p, 1.2);
  };

  return (
    <div
      className={`interface ${loaded ? 'is-loaded' : ''} ${obsMode ? 'is-observatory' : ''} ${film ? 'is-film' : ''} ${
        cleanView ? 'is-clean' : ''
      }`}
    >
      {/* Верхняя панель */}
      <header className="topbar">
        <button
          className="brand"
          type="button"
          onClick={() => (obsMode ? onCloseObservatory() : onJumpChapter(0))}
          aria-label="EVENT HORIZON — вернуться к началу путешествия"
        >
          <OrbitMark className="brand__mark" />
          <span className="brand__name">Event Horizon</span>
        </button>

        <p className="topbar__mission">
          <span>EH-07</span>
          <i aria-hidden="true" />
          <span>Наблюдательная миссия</span>
        </p>

        <div className="topbar__actions">
          <button
            className={`ctl ctl--film ${film ? 'is-on' : ''}`}
            type="button"
            data-film-keep="true"
            onClick={() => (film ? onStopFilm() : onStartFilm())}
            aria-pressed={film}
            title={film ? 'Остановить фильм (Esc)' : 'Смотреть как фильм (F)'}
          >
            {film ? <StopIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
            <span className="ctl__label">{film ? 'Стоп' : 'Фильм'}</span>
          </button>

          <button
            className="ctl ctl--share"
            type="button"
            onClick={onShare}
            title="Скопировать ссылку на текущий кадр"
          >
            <ShareIcon aria-hidden="true" />
            <span className="ctl__label">Поделиться</span>
          </button>

          <button
            className="ctl ctl--camera"
            type="button"
            onClick={onPhoto}
            title="Сохранить кадр в 4K (P)"
          >
            <CameraIcon aria-hidden="true" />
            <span className="ctl__label">Кадр</span>
          </button>

          <button
            className={`ctl ctl--sound ${soundOn ? 'is-on' : ''}`}
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundOn}
            title="Процедурный эмбиент (клавиша M)"
          >
            <span className="soundbars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="ctl__label">{soundOn ? 'Звук вкл' : 'Звук выкл'}</span>
          </button>

          <button
            className={`ctl ctl--quality ${panel === 'quality' ? 'is-open' : ''}`}
            type="button"
            onClick={() => onPanel(panel === 'quality' ? null : 'quality')}
            aria-expanded={panel === 'quality'}
            aria-haspopup="dialog"
            title="Качество графики"
          >
            <SlidersIcon aria-hidden="true" />
            <span className="ctl__label">Качество</span>
            <span className="ctl__chip">{MODE_CHIP[qualityMode]}</span>
          </button>

          <button
            className={`ctl ctl--icon ctl--info ${panel === 'info' ? 'is-open' : ''}`}
            type="button"
            onClick={() => onPanel(panel === 'info' ? null : 'info')}
            aria-label="О проекте и управлении"
            aria-expanded={panel === 'info'}
            title="О проекте"
          >
            <InfoIcon aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Вертикальная навигация по главам */}
      <nav className="rail" aria-label="Главы путешествия">
        <ol>
          {CHAPTERS.map((ch, i) => (
            <li key={ch.id}>
              <button
                className={`rail__item ${i === activeChapter ? 'is-active' : ''} ${i < activeChapter ? 'is-past' : ''}`}
                type="button"
                onClick={() => onJumpChapter(i)}
                aria-current={i === activeChapter ? 'step' : undefined}
                aria-label={`Глава ${ch.num} — ${ch.label}`}
              >
                <span className="rail__num">{ch.num}</span>
                <span className="rail__line" aria-hidden="true">
                  <i />
                </span>
                <span className="rail__name">{ch.ru}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {/* Правая телеметрия */}
      <aside className="telemetry" aria-label="Телеметрия полёта (художественная)">
        <p className="telemetry__live">
          <i aria-hidden="true" />
          <span>Телеметрия</span>
        </p>
        <dl>
          <div className="telemetry__row">
            <dt>Дистанция</dt>
            <dd>
              <span ref={distRef}>185.0</span>
              <small>Rs</small>
            </dd>
          </div>
          <div className="telemetry__row">
            <dt>Скорость орбиты</dt>
            <dd>
              <span ref={speedRef}>0.052</span>
              <small>c</small>
            </dd>
          </div>
          <div className="telemetry__row">
            <dt>Ход времени</dt>
            <dd>
              <span ref={timeRef}>× 0.997</span>
            </dd>
          </div>
          <div className="telemetry__row">
            <dt>Курс</dt>
            <dd>
              <span ref={headingRef}>342°</span>
              <small ref={elevRef}>+12.5°</small>
            </dd>
          </div>
        </dl>
        <p className="telemetry__note">Rs = 1 · приближение Шварцшильда</p>
      </aside>

      {/* Сцены */}
      <main>
        <Scenes onRestart={onRestart} onObserve={onOpenObservatory} onFilm={onStartFilm} />
      </main>

      {/* Ретранслятор источника (глава 01) */}
      <div className="anchor anchor--source" ref={sourceLayerRef} aria-hidden="true">
        <div className="reticle" ref={reticleRef}>
          <i className="reticle__corner reticle__corner--tl" />
          <i className="reticle__corner reticle__corner--tr" />
          <i className="reticle__corner reticle__corner--bl" />
          <i className="reticle__corner reticle__corner--br" />
          <span className="reticle__pulse" />
          <div className="reticle__label">
            <span className="reticle__kicker">Источник сигнала</span>
            <span className="reticle__title">EH-07</span>
            <span className="reticle__meta">1420.4 МГц · аномалия</span>
          </div>
        </div>
      </div>

      {/* Ярлык кольца Эйнштейна (глава 03) */}
      <div className="anchor anchor--einstein" ref={einLayerRef} aria-hidden="true">
        <div className="ein-tag" ref={einTagRef}>
          <span className="ein-tag__dot" />
          <span className="ein-tag__kicker">Кольцо Эйнштейна</span>
          <span className="ein-tag__sub">свет галактики за дырой</span>
        </div>
      </div>

      {/* Выноски (глава 04) */}
      <div className="anchor anchor--callouts" ref={calloutsLayerRef} aria-hidden="true">
        <div className="shadow-ring" ref={shadowRingRef} />
        <svg className="callouts__svg">
          {CALLOUT_SPECS.map((spec, i) => (
            <g key={spec.title} className={activeCallout === i ? 'is-active' : ''}>
              <line
                ref={(el) => {
                  calloutLineRefs.current[i] = el;
                }}
              />
              <circle
                r="2.4"
                ref={(el) => {
                  calloutDotRefs.current[i] = el;
                }}
              />
            </g>
          ))}
        </svg>
        {CALLOUT_SPECS.map((spec, i) => (
          <button
            key={spec.title}
            type="button"
            className={`callout__label callout__label--${spec.align} ${activeCallout === i ? 'is-active' : ''}`}
            onClick={() => setActiveCallout(activeCallout === i ? null : i)}
            aria-expanded={activeCallout === i}
            ref={(el) => {
              calloutLabelRefs.current[i] = el;
            }}
          >
            <span className="callout__title">{spec.title}</span>
            <span className="callout__sub">{spec.sub}</span>
          </button>
        ))}
      </div>

      {/* Карточка выноски */}
      {activeCallout !== null && !obsMode && (
        <aside className="callout-card" style={{ borderLeftColor: CALLOUT_SPECS[activeCallout].color }}>
          <button
            className="callout-card__close"
            type="button"
            onClick={() => setActiveCallout(null)}
            aria-label="Закрыть пояснение"
          >
            <CloseIcon aria-hidden="true" />
          </button>
          <p className="callout-card__kicker">Глава 04 · что мы видим</p>
          <h3 className="callout-card__title">{CALLOUT_SPECS[activeCallout].title}</h3>
          <p className="callout-card__text">{CALLOUT_SPECS[activeCallout].text}</p>
        </aside>
      )}

      {/* Подсказка о прокрутке */}
      <div className={`hint ${props.started ? 'is-hidden' : ''}`} aria-hidden={props.started}>
        <span className="hint__text">Прокрути, чтобы начать путешествие</span>
        <span className="hint__line" aria-hidden="true" />
        <ArrowDownIcon className="hint__arrow" aria-hidden="true" />
      </div>

      {/* Полоса «фильма» */}
      {film && (
        <div className="filmbar" role="status" aria-live="off">
          <span className="filmbar__dot" aria-hidden="true" />
          <span className="filmbar__label">Фильм</span>
          <span className="filmbar__time">
            <b ref={filmTimeRef}>0:00</b> / <span ref={filmPctRef}>1:32</span>
          </span>
          <span className="filmbar__track">
            <i ref={filmFillRef} />
          </span>
          <button className="filmbar__stop" type="button" data-film-keep="true" onClick={onStopFilm}>
            Остановить
          </button>
        </div>
      )}

      {/* Нижняя шкала прогресса */}
      <footer className="progress">
        <div className="progress__meta">
          <span className="progress__label">Траектория</span>
          <span className="progress__chapter" ref={progressChapterRef}>
            Глава 01 / 05 · Сигнал
          </span>
          <span className="progress__pct" ref={percentRef}>
            00%
          </span>
        </div>
        <div
          className="progress__track"
          role="progressbar"
          aria-label="Пройденный путь (нажмите, чтобы перейти)"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={0}
          ref={progressElRef}
          onPointerDown={onProgressPointer}
          title="Нажмите, чтобы перейти к выбранному месту"
        >
          <span className="progress__fill" ref={progressFillRef} />
          {CHAPTERS.slice(1).map((ch) => (
            <i key={ch.id} className="progress__tick" style={{ left: `${ch.start * 100}%` }} aria-hidden="true" />
          ))}
          <span className="progress__knob" ref={progressKnobRef} aria-hidden="true" />
        </div>
      </footer>

      {/* HUD производительности (клавиша H) */}
      <aside className="hud" ref={hudRef} aria-hidden={!props.hudOn}>
        <span className="hud__title">HUD</span>
        <span>
          FPS <b ref={hudFpsRef}>60</b>
        </span>
        <span className="hud__opt" ref={hudOptRef} style={{ display: 'none' }}>
          эко ~30
        </span>
        <span>
          кадр <b ref={hudMsRef}>16.7</b> мс
        </span>
        <span>
          GPU <b ref={hudGpuRef}>—</b> мс
        </span>
        <span>
          буфер <b ref={hudBufRef}>1920 × 1080</b>
        </span>
        <span>
          масштаб <b ref={hudResRef}>1.00×</b>
        </span>
        <span>
          режим <b ref={hudTierRef}>BAL</b> · <b ref={hudStepsRef}>140</b>
        </span>
      </aside>

      {/* ── Обсерватория: зона перетаскивания и панель управления ── */}
      {obsMode && !cleanView && (
        <>
          <div
            className="obs-drag"
            onPointerDown={onObsPointerDown}
            onPointerMove={onObsPointerMove}
            onPointerUp={onObsPointerUp}
            onPointerCancel={onObsPointerUp}
            aria-hidden="true"
          />
          <section className="obs-panel" role="dialog" aria-label="Обсерватория: свободный обзор чёрной дыры">
            <header className="obs-panel__head">
              <div>
                <p className="panel__kicker">Режим наблюдателя</p>
                <h2 className="obs-panel__title">Обсерватория</h2>
              </div>
              <button className="panel__close" type="button" onClick={onCloseObservatory} aria-label="Вернуться к финалу">
                <CloseIcon aria-hidden="true" />
              </button>
            </header>

            <p className="obs-panel__hint">
              Тяните сцену, чтобы облететь дыру. Колесо мыши или трекпада — приблизить или отдалить.
            </p>

            <div className="obs-readout">
              <span>
                Азимут <b ref={obsAzRef}>198°</b>
              </span>
              <span>
                Наклон <b ref={obsElRef}>+16.0°</b>
              </span>
              <span>
                Дистанция <b ref={obsDistRef}>9.40 Rs</b>
              </span>
            </div>

            <div className="obs-presets" role="group" aria-label="Ракурсы">
              {OBS_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="obs-chip"
                  onClick={() => changeObs(preset.patch)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="obs-sliders">
              <label className="obs-slider">
                <span>
                  Наклон <em>{obsUi.el.toFixed(0)}°</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.el[0]}
                  max={OBS_LIMITS.el[1]}
                  step={0.5}
                  value={obsUi.el}
                  onChange={(e) => setObsInput('el', Number(e.target.value))}
                />
              </label>
              <label className="obs-slider">
                <span>
                  Расстояние <em>{obsUi.dist.toFixed(1)} Rs</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.dist[0]}
                  max={OBS_LIMITS.dist[1]}
                  step={0.1}
                  value={obsUi.dist}
                  onChange={(e) => setObsInput('dist', Number(e.target.value))}
                />
              </label>
              <label className="obs-slider">
                <span>
                  Яркость диска <em>{Math.round(obsUi.disk * 100)}%</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.disk[0]}
                  max={OBS_LIMITS.disk[1]}
                  step={0.01}
                  value={obsUi.disk}
                  onChange={(e) => setObsInput('disk', Number(e.target.value))}
                />
              </label>
              <label className="obs-slider">
                <span>
                  Доплеровский сдвиг <em>{Math.round(obsUi.doppler * 100)}%</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.doppler[0]}
                  max={OBS_LIMITS.doppler[1]}
                  step={0.01}
                  value={obsUi.doppler}
                  onChange={(e) => setObsInput('doppler', Number(e.target.value))}
                />
              </label>
              <label className="obs-slider">
                <span>
                  Струи <em>{Math.round(obsUi.jet * 100)}%</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.jet[0]}
                  max={OBS_LIMITS.jet[1]}
                  step={0.01}
                  value={obsUi.jet}
                  onChange={(e) => setObsInput('jet', Number(e.target.value))}
                />
              </label>
              <label className="obs-slider">
                <span>
                  Скорость времени <em>× {obsUi.timeScale.toFixed(2)}</em>
                </span>
                <input
                  type="range"
                  min={OBS_LIMITS.timeScale[0]}
                  max={OBS_LIMITS.timeScale[1]}
                  step={0.05}
                  value={obsUi.timeScale}
                  onChange={(e) => setObsInput('timeScale', Number(e.target.value))}
                />
              </label>
            </div>

            <div className="obs-toggles" role="group" aria-label="Слои и режимы">
              <button
                type="button"
                className={`obs-toggle ${obsUi.grid ? 'is-on' : ''}`}
                aria-pressed={obsUi.grid}
                onClick={() => changeObs({ grid: !obsUi.grid })}
              >
                <i aria-hidden="true" />
                Сетка линзирования
              </button>
              <button
                type="button"
                className={`obs-toggle ${obsUi.flat ? 'is-on' : ''}`}
                aria-pressed={obsUi.flat}
                onClick={() => changeObs({ flat: !obsUi.flat })}
              >
                <i aria-hidden="true" />
                Плоское пространство
              </button>
              <button
                type="button"
                className={`obs-toggle ${obsUi.rings ? 'is-on' : ''}`}
                aria-pressed={obsUi.rings}
                onClick={() => changeObs({ rings: !obsUi.rings })}
              >
                <i aria-hidden="true" />
                Кольца 1 · 1.5 · 3 · 6.8 Rs
              </button>
              <button
                type="button"
                className={`obs-toggle ${obsUi.orbit ? 'is-on' : ''}`}
                aria-pressed={obsUi.orbit}
                onClick={() => changeObs({ orbit: !obsUi.orbit })}
              >
                <i aria-hidden="true" />
                Медленный автоповорот
              </button>
            </div>

            {obsUi.rings && (
              <ul className="obs-legend">
                <li><i style={{ background: '#e0f0ff' }} />1 Rs — горизонт (проекция в плоскости диска)</li>
                <li><i style={{ background: '#52b3ff' }} />1.5 Rs — фотонная сфера</li>
                <li><i style={{ background: '#ffa342' }} />3 Rs — ISCO, внутренний край диска</li>
                <li><i style={{ background: '#cccccc' }} />6.8 Rs — внешний край диска</li>
              </ul>
            )}

            {obsUi.flat && (
              <p className="obs-panel__note">
                Режим «плоское пространство»: лучи идут по прямым, линзирования нет. Чёрная сфера — горизонт
                в евклидовой геометрии (угловой радиус 1/D вместо 2.6/D). Включите сетку, чтобы сравнить с
                искривлённым пространством.
              </p>
            )}

            <div className="obs-actions">
              <button className="obs-btn obs-btn--ghost" type="button" onClick={onShare}>
                <LinkIcon aria-hidden="true" />
                <span>Поделиться видом</span>
              </button>
              <button className="obs-btn obs-btn--ghost" type="button" onClick={onPhoto}>
                <CameraIcon aria-hidden="true" />
                <span>Кадр 4K</span>
              </button>
              <button
                className="obs-btn obs-btn--ghost"
                type="button"
                onClick={() => changeObs({ ...OBS_DEFAULTS_FOR_RESET, az: journey.live.obs.az })}
              >
                Сбросить
              </button>
            </div>

            <p className="obs-panel__foot">
              Метрика Шварцшильда (без вращения), Rs = 1. Сетка, кольца и «плоский» режим — учебные оверлеи.
            </p>
          </section>
        </>
      )}

      {/* Тост */}
      <div className={`toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">
        {toast?.text || ''}
      </div>

      {/* ── Панели ─────────────────────────────────────────────── */}
      {panel === 'quality' && (
        <>
          <div className="popover-scrim" onClick={() => onPanel(null)} aria-hidden="true" />
          <section className="popover" role="dialog" aria-label="Качество графики">
            <header className="popover__head">
              <div>
                <p className="panel__kicker">Рендер · живая настройка</p>
                <h2 className="popover__title">Качество изображения</h2>
              </div>
              <button className="panel__close" type="button" onClick={() => onPanel(null)} aria-label="Закрыть настройки качества">
                <CloseIcon aria-hidden="true" />
              </button>
            </header>

            <div className="options" role="radiogroup" aria-label="Режим качества">
              {QUALITY_OPTIONS.map((opt) => {
                const active = qualityMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`option ${active ? 'is-selected' : ''}`}
                    onClick={() => onQualityMode(opt.mode)}
                  >
                    <span className="option__dot" aria-hidden="true" />
                    <span className="option__body">
                      <span className="option__label">{opt.label}</span>
                      <span className="option__hint">{opt.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="popover__active" ref={panelActiveRef}>
              Активно: Сбалансированный · 140 шагов луча · 2000 частиц
            </p>

            <p className="popover__gpu">
              <span>Видеокарта</span>
              <b ref={panelGpuRef}>определяется…</b>
            </p>
            <p className="popover__gpu-note" ref={panelGpuNoteRef} style={{ display: 'none' }}>
              Это встроенная графика: авто-режим сразу включает облегчённый профиль и подбирает разрешение под 60 FPS.
              Для максимальной детализации назначьте Chrome дискретную видеокарту: Параметры Windows → Система → Дисплей →
              Графика → Google Chrome → «Высокая производительность», затем перезапустите браузер.
            </p>

            <dl className="stats">
              <div>
                <dt>FPS</dt>
                <dd><span ref={panelFpsRef}>60</span></dd>
              </div>
              <div>
                <dt>Средний кадр</dt>
                <dd><span ref={panelMsRef}>16.7</span><small>мс</small></dd>
              </div>
              <div>
                <dt>Внутренний буфер</dt>
                <dd><span ref={panelBufRef}>1920 × 1080</span></dd>
              </div>
              <div>
                <dt>Масштаб</dt>
                <dd><span ref={panelScaleRef}>1.00× · DPR 1.00</span></dd>
              </div>
              <div>
                <dt>Шагов луча</dt>
                <dd><span ref={panelStepsRef}>140</span></dd>
              </div>
              <div>
                <dt>Частиц пыли</dt>
                <dd><span ref={panelDustRef}>2000</span></dd>
              </div>
            </dl>

            <p className="popover__status" ref={panelStatusRef}>
              Активный рендер · цель 60 FPS
            </p>
            <p className="popover__note">
              Разрешение меняется автоматически, чтобы удерживать плавность. После 6 секунд без ввода
              включается эко-режим ~30 FPS; любое движение возвращает полную частоту. FPS в статистике —
              фактическая частота отрисованных кадров.
            </p>
          </section>
        </>
      )}

      {panel === 'info' && (
        <>
          <div className="drawer-scrim" onClick={() => onPanel(null)} aria-hidden="true" />
          <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="info-title">
            <header className="drawer__head">
              <p className="panel__kicker">Досье миссии · EH-07</p>
              <button
                className="panel__close"
                type="button"
                onClick={() => onPanel(null)}
                aria-label="Закрыть досье"
                autoFocus
              >
                <CloseIcon aria-hidden="true" />
              </button>
            </header>

            <div className="drawer__scroll">
              <h2 className="drawer__title" id="info-title">
                Что вы сейчас видите
              </h2>
              <p className="drawer__lead">
                Пять глав, один непрерывный кадр. Камера, свет, плазма и текст движутся по одной
                траектории: прогресс прокрутки управляет всем. После финала можно перейти в «Обсерваторию»
                и облететь чёрную дыру вручную.
              </p>

              <section className="drawer__section">
                <h3>Как устроен кадр</h3>
                <dl className="glossary">
                  <div>
                    <dt>Тень</dt>
                    <dd>
                      Область, из которой ни один луч не возвращается к наблюдателю. Её край — критическая
                      кривая, а не поверхность чёрной дыры.
                    </dd>
                  </div>
                  <div>
                    <dt>Фотонное кольцо</dt>
                    <dd>
                      Свет, обогнувший фотонную сферу на радиусе 1,5&nbsp;Rs. В рендере это тонкое свечение
                      вырвавшихся лучей и многократно линзированные изображения диска.
                    </dd>
                  </div>
                  <div>
                    <dt>Аккреционный диск</dt>
                    <dd>
                      Тонкая кеплеровская модель: слои процедурной плазмы, тёмные промежутки, горячая
                      внутренняя кромка; над плоскостью клубится шумовая корона, вдоль полюсов уходят слабые
                      релятивистские струи. Дальняя сторона диска видна как дуги над и под тенью.
                    </dd>
                  </div>
                  <div>
                    <dt>Доплеровский сдвиг</dt>
                    <dd>
                      Сторона, летящая навстречу наблюдателю, ярче и голубее; уходящая — тусклее и краснее.
                      В рендере эффект усилен ради драматизма.
                    </dd>
                  </div>
                  <div>
                    <dt>Кольцо Эйнштейна</dt>
                    <dd>
                      В начале главы 03 далёкая галактика оказывается точно за дырой: её свет оборачивается
                      вокруг тени тонким кольцом и тангенциальными дугами. Это не текстура — то же
                      интегрирование геодезических, что и везде.
                    </dd>
                  </div>
                  <div>
                    <dt>Звёздное небо</dt>
                    <dd>
                      Созвездия — реальные: 6&nbsp;681 звезда ярче 6,25ᵐ из каталога HYG v4.1 (CC BY-SA 4.0).
                      Они сэмплируются по итоговому направлению луча, поэтому линзируются вместе с туманностью.
                    </dd>
                  </div>
                  <div>
                    <dt>Сюжетный импульс</dt>
                    <dd>
                      Сигнал EH-07 из главы 01 — волна яркости, которая бежит по диску и достигает пика у
                      горизонта. В финале звуковые «пинги» складываются в аккорд.
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="drawer__section">
                <h3>Насколько это точно</h3>
                <p>
                  Это художественная визуализация. Лучи интегрируются по геодезическим в приближении
                  метрики Шварцшильда (без вращения дыры); диск тонкий, с эвристической короной, без
                  радиационного переноса; яркости, скорости, струи и доплеровское усиление подобраны для
                  выразительности. Сетка, кольца и «плоский» режим в обсерватории — учебные оверлеи.
                  Не используйте кадр как научный результат.
                </p>
              </section>

              <section className="drawer__section">
                <h3>Управление</h3>
                <ul className="keys">
                  <li><kbd>Прокрутка</kbd><span>колесо, трекпад или свайп — вперёд и обратно; клик по шкале внизу — переход</span></li>
                  <li><kbd>Мышь</kbd><span>лёгкий параллакс камеры; клик по выноскам в главе 04 — пояснения</span></li>
                  <li><kbd>F</kbd><span>смотреть как фильм (1:32), любой ввод останавливает</span></li>
                  <li><kbd>O</kbd><span>обсерватория после финала: облёт, ползунки, сетка, плоский режим</span></li>
                  <li><kbd>1 — 5</kbd><span>переход к выбранной главе</span></li>
                  <li><kbd>M</kbd><span>процедурный космический эмбиент</span></li>
                  <li><kbd>H</kbd><span>телеметрия производительности</span></li>
                  <li><kbd>U</kbd><span>«чистый кадр» — скрыть весь интерфейс</span></li>
                  <li><kbd>P</kbd><span>сохранить текущий кадр в PNG (до 4K)</span></li>
                  <li><kbd>?</kbd><span>эта шпаргалка</span></li>
                  <li><kbd>Esc</kbd><span>закрыть панель, карточку или «чистый кадр»</span></li>
                </ul>
              </section>

              <section className="drawer__section drawer__section--tech">
                <h3>Сделано на</h3>
                <p>
                  Three.js · React Three Fiber · собственные GLSL-шейдеры · GSAP ScrollTrigger · Lenis ·
                  Web Audio · Service Worker. Без видео, картинок-подложек и готовых 3D-сцен. Звёздный
                  каталог — HYG Database v4.1 (CC BY-SA 4.0).
                </p>
                <div className="drawer__links">
                  <a href="https://github.com/alligator112/event-horizon" target="_blank" rel="noreferrer noopener">
                    Исходный код на GitHub
                  </a>
                  <a
                    href="https://github.com/alligator112/event-horizon/blob/main/REPORT.md"
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Отчёт о реализации
                  </a>
                </div>
                <p className="drawer__sign">EVENT HORIZON — интерактивный фильм в пяти главах</p>
              </section>
            </div>
          </aside>
        </>
      )}

      {/* ── Шпаргалка по клавишам (?) ─────────────────────────── */}
      {help && (
        <>
          <div className="help-scrim" onClick={() => onHelp(false)} aria-hidden="true" />
          <section className="help-card" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <header className="help-card__head">
              <div>
                <p className="panel__kicker">Шпаргалка</p>
                <h2 className="help-card__title" id="help-title">Клавиши и жесты</h2>
              </div>
              <button className="panel__close" type="button" onClick={() => onHelp(false)} aria-label="Закрыть шпаргалку">
                <CloseIcon aria-hidden="true" />
              </button>
            </header>
            <div className="help-grid">
              <span><kbd>Колесо / свайп</kbd>движение по траектории</span>
              <span><kbd>Клик по шкале</kbd>переход к выбранному месту</span>
              <span><kbd>1 — 5</kbd>главы</span>
              <span><kbd>Home / End</kbd>начало / финал</span>
              <span><kbd>F</kbd>фильм (1:32)</span>
              <span><kbd>O</kbd>обсерватория (с финала)</span>
              <span><kbd>M</kbd>звук</span>
              <span><kbd>H</kbd>HUD производительности</span>
              <span><kbd>U</kbd>скрыть интерфейс</span>
              <span><kbd>P</kbd>сохранить кадр PNG (до 4K)</span>
              <span><kbd>Esc</kbd>закрыть / выйти</span>
            </div>
            <p className="help-card__foot">
              В обсерватории: тяните сцену мышью или пальцем, колесо — масштаб. Ссылка «Поделиться» сохраняет
              текущий кадр или ракурс.
            </p>
          </section>
        </>
      )}

      {/* Индикатор «чистого кадра» */}
      {cleanView && (
        <div className="clean-hint">
          Чистый кадр · <kbd>U</kbd> вернуть интерфейс · <kbd>P</kbd> сохранить PNG
        </div>
      )}
    </div>
  );
}

/** Значения кнопки «Сбросить» в обсерватории (угол азимута сохраняется). */
const OBS_DEFAULTS_FOR_RESET: Partial<ObservatoryState> = {
  el: 16,
  dist: 9.4,
  disk: 1.08,
  doppler: 0.94,
  jet: 0.85,
  timeScale: 1,
  grid: false,
  flat: false,
  rings: false,
  orbit: true,
};

// CompassIcon импортирован для возможного использования в разметке — отметим, чтобы линтер не ругался.
void CompassIcon;
