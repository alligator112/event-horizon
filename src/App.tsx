import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { SceneCanvas } from './experience/SceneCanvas';
import {
  CHAPTERS,
  EIN_GALAXY,
  GALAXY,
  OBS_DEFAULTS,
  journey,
  setObservatory,
  type ObservatoryState,
  type QualityMode,
} from './experience/journey';
import { Interface, type PanelKind } from './ui/Interface';
import { ambient } from './audio/ambient';
import { OrbitMark } from './ui/icons';
import { requestPhoto } from './experience/PostPipeline';

gsap.registerPlugin(ScrollTrigger);

export const FILM_SECONDS = 92;

interface DeepLink {
  progress?: number;
  chapterId?: string;
  obs?: Partial<ObservatoryState>;
}

function parseDeepLink(): DeepLink {
  const out: DeepLink = {};
  try {
    const q = new URLSearchParams(window.location.search);
    const hash = window.location.hash.replace(/^#/, '');
    const p = q.get('p');
    if (p !== null && p !== '') {
      const v = parseFloat(p);
      if (Number.isFinite(v)) out.progress = Math.min(1, Math.max(0, v));
    }
    if (hash && CHAPTERS.some((c) => c.id === hash)) out.chapterId = hash;

    const mode = q.get('mode');
    if (mode === 'obs' || mode === 'observatory' || hash === 'observatory') {
      const obs: Partial<ObservatoryState> = {};
      const num = (k: string): number | undefined => {
        const v = q.get(k);
        if (v === null || v === '') return undefined;
        const n = parseFloat(v.replace(',', '.'));
        return Number.isFinite(n) ? n : undefined;
      };
      const az = num('az');
      const el = num('el');
      const d = num('d');
      const disk = num('disk');
      const dop = num('dop');
      const jet = num('jet');
      const ts = num('ts');
      if (az !== undefined) obs.az = az;
      if (el !== undefined) obs.el = el;
      if (d !== undefined) obs.dist = d;
      if (disk !== undefined) obs.disk = disk;
      if (dop !== undefined) obs.doppler = dop;
      if (jet !== undefined) obs.jet = jet;
      if (ts !== undefined) obs.timeScale = ts;
      const bool = (k: string): boolean | undefined => {
        const v = q.get(k);
        if (v === null) return undefined;
        return v === '1' || v === 'true';
      };
      const grid = bool('grid');
      const flat = bool('flat');
      const rings = bool('rings');
      const orbit = bool('orbit');
      if (grid !== undefined) obs.grid = grid;
      if (flat !== undefined) obs.flat = flat;
      if (rings !== undefined) obs.rings = rings;
      if (orbit !== undefined) obs.orbit = orbit;
      if (num('az') !== undefined || num('el') !== undefined || num('d') !== undefined) {
        obs.orbit = obs.orbit ?? false;
      }
      out.obs = obs;
    }
  } catch {
    // некорректная ссылка — просто стартуем с начала
  }
  return out;
}

function buildObsQuery(o: ObservatoryState): string {
  const q = new URLSearchParams();
  q.set('mode', 'obs');
  q.set('az', (((o.az % 360) + 360) % 360).toFixed(1));
  q.set('el', o.el.toFixed(1));
  q.set('d', o.dist.toFixed(2));
  q.set('disk', o.disk.toFixed(2));
  q.set('dop', o.doppler.toFixed(2));
  q.set('jet', o.jet.toFixed(2));
  q.set('ts', o.timeScale.toFixed(2));
  if (o.grid) q.set('grid', '1');
  if (o.flat) q.set('flat', '1');
  if (o.rings) q.set('rings', '1');
  if (!o.orbit) q.set('orbit', '0');
  return q.toString();
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // переходим к запасному способу
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function detectWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return !!gl;
  } catch {
    return false;
  }
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

class CanvasBoundary extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export default function App() {
  const [webglOk] = useState(detectWebGL2);
  const [gpuReady, setGpuReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showLoader, setShowLoader] = useState(true);
  const [fatal, setFatal] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);
  const [started, setStarted] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [panel, setPanel] = useState<PanelKind>(null);
  const [hudOn, setHudOn] = useState(false);
  const [obsMode, setObsMode] = useState(false);
  const [film, setFilm] = useState(false);
  const [cleanView, setCleanView] = useState(false);
  const [help, setHelp] = useState(false);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const mountTimeRef = useRef(performance.now());
  const appRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const loadedRef = useRef(false);
  loadedRef.current = loaded;
  const obsModeRef = useRef(false);
  obsModeRef.current = obsMode;
  const filmRef = useRef(false);
  filmRef.current = film;
  const cleanRef = useRef(false);
  cleanRef.current = cleanView;
  const helpRef = useRef(false);
  helpRef.current = help;
  const panelRef = useRef<PanelKind>(null);
  panelRef.current = panel;
  const toastTimerRef = useRef(0);
  const initialLinkRef = useRef<DeepLink | null>(null);
  if (!initialLinkRef.current) initialLinkRef.current = parseDeepLink();

  const notify = useCallback((text: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  // ── Проверка WebGL2 ──────────────────────────────────────────────
  useEffect(() => {
    if (!webglOk) {
      setShowLoader(false);
      setLoaded(true);
      setFatal(true);
    }
  }, [webglOk]);

  // ── Шрифты ───────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        await Promise.all([
          document.fonts.load('300 96px "Cormorant Garamond"', 'Там, где свет перестаёт возвращаться'),
          document.fonts.load('italic 300 96px "Cormorant Garamond"', 'Там, где свет перестаёт возвращаться'),
          document.fonts.load('400 16px "Golos Text Variable"', 'Прокрути, чтобы начать путешествие'),
          document.fonts.load('500 12px "JetBrains Mono Variable"', 'EVENT HORIZON 0123456789'),
        ]);
        await document.fonts.ready;
      } catch {
        // даже если какой-то шрифт не загрузился, сайт продолжает работать
      }
      if (!cancelled) setFontsReady(true);
    };
    run();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Готовность шейдеров + минимальная длительность заставки ──────
  useEffect(() => {
    if (!gpuReady || !fontsReady || loaded) return;
    const elapsed = performance.now() - mountTimeRef.current;
    const delay = Math.max(0, 1400 - elapsed);
    const id = window.setTimeout(() => setLoaded(true), delay);
    return () => window.clearTimeout(id);
  }, [gpuReady, fontsReady, loaded]);

  // Страховка: если WebGL не смог инициализироваться за 18 секунд.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (!journey.live.firstFrame) setFatal(true);
    }, 18000);
    return () => window.clearTimeout(id);
  }, []);

  // ── Lenis + GSAP ScrollTrigger ───────────────────────────────────
  useEffect(() => {
    history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    document.documentElement.classList.add('is-loading');

    const lenis = new Lenis({
      autoRaf: false,
      lerp: 0.085,
      wheelMultiplier: 1.0,
      touchMultiplier: 1.35,
      smoothWheel: true,
      syncTouch: false,
      anchors: false,
    });
    lenis.stop();
    lenisRef.current = lenis;

    const onLenisScroll = () => ScrollTrigger.update();
    lenis.on('scroll', onLenisScroll);

    const raf = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const st = ScrollTrigger.create({
      trigger: '#journey-scroll',
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.55,
      invalidateOnRefresh: false,
      onUpdate: (self) => {
        if (journey.live.mode === 'observatory') return;
        journey.targetProgress = self.progress;
        journey.live.lastInteraction = performance.now();
        if (filmRef.current && self.progress > 0.997) {
          filmRef.current = false;
          setFilm(false);
        }
      },
    });

    const onResize = () => ScrollTrigger.refresh();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      st.kill();
      lenis.off('scroll', onLenisScroll);
      gsap.ticker.remove(raf);
      lenis.destroy();
      if (lenisRef.current === lenis) lenisRef.current = null;
    };
  }, []);

  // ── Панели и режимы останавливают прокрутку ──────────────────────
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (!loaded) {
      lenis.stop();
      return;
    }
    if (obsMode || panel) {
      lenis.stop();
    } else {
      lenis.start();
    }
  }, [panel, loaded, obsMode]);

  // ── Мгновенный переход к прогрессу (deep links) ──────────────────
  const jumpInstant = useCallback((p: number) => {
    const target = Math.min(1, Math.max(0, p));
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(target * max, { immediate: true, force: true, lock: false });
    } else {
      window.scrollTo(0, target * max);
    }
    ScrollTrigger.update();
    journey.targetProgress = target;
    journey.live.progress = target;
    journey.live.velocity = 0;
    journey.live.lastInteraction = performance.now();
  }, []);

  // ── Обсерватория ─────────────────────────────────────────────────
  const syncObsUrl = useCallback(() => {
    if (journey.live.mode !== 'observatory') return;
    try {
      history.replaceState(null, '', `${location.pathname}?${buildObsQuery(journey.live.obs)}`);
    } catch {
      // ignore
    }
  }, []);

  const closeObservatory = useCallback(() => {
    if (journey.live.mode !== 'observatory') return;
    const live = journey.live;
    live.mode = 'journey';
    live.highlight = 0;
    live.obsTouch = 0;
    setObsMode(false);
    try {
      history.replaceState(null, '', `${location.pathname}#horizon`);
    } catch {
      // ignore
    }
    // финальный кадр: прокрутка остаётся в конце
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    lenisRef.current?.scrollTo(max, { immediate: true, force: true, lock: false });
    ScrollTrigger.update();
    lenisRef.current?.start();
    journey.markInteraction();
  }, []);

  const openObservatory = useCallback(
    (initial?: Partial<ObservatoryState>) => {
      const live = journey.live;
      if (live.mode === 'observatory') return;
      stopFilmRef.current?.();
      setPanel(null);
      setHelp(false);
      // гарантируем финальную позицию прокрутки, чтобы возврат был к финалу
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      if (Math.abs(window.scrollY - max) > 4) {
        jumpInstant(1);
      }
      const cam = live.camera;
      const base: ObservatoryState = {
        ...OBS_DEFAULTS,
        az: cam.az,
        el: Math.max(-25, cam.el),
        dist: Math.min(22, Math.max(4.2, cam.D)),
        ...(initial || {}),
      };
      if (initial?.az !== undefined) base.az = initial.az;
      setObservatory(base, false);
      live.obsLive.az = base.az;
      live.obsLive.el = base.el;
      live.obsLive.dist = base.dist;
      live.mode = 'observatory';
      live.highlight = 0;
      live.obsTouch = performance.now();
      live.lastInteraction = performance.now();
      live.force30Until = 0;
      setObsMode(true);
      setCleanView(false);
      syncObsUrl();
    },
    [jumpInstant, syncObsUrl],
  );

  const setActiveStarted = useCallback((v: boolean) => setStarted(v), []);
  const stopFilmRef = useRef<(() => void) | null>(null);

  // ── «Фильм»: автопрокрутка ───────────────────────────────────────
  const stopFilm = useCallback(() => {
    if (!filmRef.current) return;
    filmRef.current = false;
    setFilm(false);
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(window.scrollY, { immediate: true, force: true, lock: false });
      ScrollTrigger.update();
      if (!panelRef.current && journey.live.mode !== 'observatory') lenis.start();
    }
  }, []);
  stopFilmRef.current = stopFilm;

  const startFilm = useCallback(() => {
    const lenis = lenisRef.current;
    if (!lenis || filmRef.current) return;
    if (journey.live.mode === 'observatory') closeObservatory();
    setPanel(null);
    setHelp(false);
    setCleanView(false);
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    let p0 = journey.targetProgress;
    if (p0 > 0.9) {
      jumpInstant(0);
      p0 = 0;
    }
    lenis.start();
    filmRef.current = true;
    setFilm(true);
    journey.markInteraction();
    lenis.scrollTo(max, {
      duration: Math.max(3, FILM_SECONDS * (1 - p0)),
      easing: (t: number) => t,
      force: true,
      lock: false,
      onComplete: () => {
        if (filmRef.current) {
          filmRef.current = false;
          setFilm(false);
        }
      },
    });
  }, [closeObservatory, jumpInstant]);

  // Отмена фильма любым вводом (кроме кнопок управления фильмом).
  useEffect(() => {
    if (!film) return;
    const keep = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return !!(t && typeof t.closest === 'function' && t.closest('[data-film-keep]'));
    };
    const onPointer = (e: PointerEvent) => {
      if (!keep(e)) stopFilm();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      stopFilm();
    };
    window.addEventListener('wheel', onWheelCancel, { passive: true });
    window.addEventListener('touchstart', onTouchCancel, { passive: true });
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    function onWheelCancel() {
      stopFilm();
    }
    function onTouchCancel() {
      stopFilm();
    }
    return () => {
      window.removeEventListener('wheel', onWheelCancel);
      window.removeEventListener('touchstart', onTouchCancel);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [film, stopFilm]);

  // ── Загрузка завершена: снимаем блокировку, deep link, интро ─────
  useEffect(() => {
    if (!loaded || !webglOk) return;
    document.documentElement.classList.remove('is-loading');
    lenisRef.current?.start();
    ScrollTrigger.refresh();
    journey.markInteraction();

    const dl = initialLinkRef.current;
    if (dl) {
      if (dl.obs) {
        openObservatory(dl.obs);
      } else {
        const target = dl.progress ?? (dl.chapterId ? CHAPTERS.find((c) => c.id === dl.chapterId)?.nav ?? 0 : 0);
        if (target > 0.001) jumpInstant(target);
      }
    }

    const rm = journey.live.reducedMotion;
    const k = rm ? 0.02 : 1;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      if (loaderRef.current) {
        tl.to(
          loaderRef.current,
          {
            autoAlpha: 0,
            duration: 0.95 * k,
            ease: 'power2.inOut',
            onComplete: () => setShowLoader(false),
          },
          0,
        );
      } else {
        setShowLoader(false);
      }
      tl.fromTo(
        '.scene--hero [data-hero-line]',
        { yPercent: 114 },
        { yPercent: 0, duration: 1.5 * k, stagger: 0.11 * k, ease: 'expo.out' },
        0.32 * k,
      );
      tl.fromTo(
        '.hero__kicker, .hero__subrow, .hero__lead, .hero__film',
        { y: 16, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: 1.05 * k, stagger: 0.1 * k, ease: 'power3.out' },
        0.64 * k,
      );
      tl.fromTo(
        '.hint',
        { autoAlpha: 0, y: 14 },
        { autoAlpha: 1, y: 0, duration: 0.9 * k, ease: 'power2.out' },
        1.0 * k,
      );
    }, appRef);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, webglOk]);

  // ── Навигация ────────────────────────────────────────────────────
  const jumpToProgress = useCallback((p: number, duration = 2.3) => {
    const progress = Math.min(1, Math.max(0, p));
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const lenis = lenisRef.current;
    if (!lenis) {
      window.scrollTo({ top: progress * max, behavior: 'smooth' });
      return;
    }
    lenis.start();
    lenis.scrollTo(progress * max, {
      duration,
      force: true,
      lock: false,
      easing: easeInOutCubic,
    });
    journey.markInteraction();
  }, []);

  const jumpToChapter = useCallback(
    (index: number) => {
      if (obsModeRef.current) return;
      const ch = CHAPTERS[Math.min(CHAPTERS.length - 1, Math.max(0, index))];
      if (!ch) return;
      setPanel(null);
      setHelp(false);
      jumpToProgress(ch.nav, ch.id === 'signal' ? 2.7 : 2.35);
    },
    [jumpToProgress],
  );

  const restart = useCallback(() => {
    setPanel(null);
    jumpToProgress(0, 2.9);
  }, [jumpToProgress]);

  // ── Звук ─────────────────────────────────────────────────────────
  const toggleSound = useCallback(async () => {
    if (ambient.enabled) {
      ambient.stop();
      setSoundOn(false);
    } else {
      await ambient.start();
      setSoundOn(ambient.enabled);
      ambient.setProgress(journey.live.progress);
    }
  }, []);

  // ── Поделиться и фото ────────────────────────────────────────────
  const shareView = useCallback(async () => {
    let url: string;
    if (journey.live.mode === 'observatory') {
      url = `${location.origin}${location.pathname}?${buildObsQuery(journey.live.obs)}`;
    } else if (journey.live.progress > 0.004) {
      url = `${location.origin}${location.pathname}?p=${journey.live.progress.toFixed(3)}`;
    } else {
      url = `${location.origin}${location.pathname}`;
    }
    const ok = await copyText(url);
    notify(ok ? 'Ссылка скопирована — откроет этот же кадр' : 'Не удалось скопировать ссылку');
  }, [notify]);

  const downloadPhoto = useCallback(async () => {
    notify('Рендерю кадр в 4K…');
    const url = await requestPhoto(3840);
    if (!url) {
      notify('Не удалось сохранить кадр');
      return;
    }
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = `event-horizon-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify('Кадр сохранён в загрузки');
    } catch {
      notify('Не удалось сохранить кадр');
    }
  }, [notify]);

  // ── Клавиатура ───────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        if (helpRef.current) {
          setHelp(false);
        } else if (panelRef.current) {
          setPanel(null);
        } else if (cleanRef.current) {
          setCleanView(false);
        }
        return;
      }
      if (key === 'm' || key === 'ь') {
        void toggleSound();
        return;
      }
      if (key === 'h' || key === 'р') {
        setHudOn((v) => !v);
        return;
      }
      if (key === 'u' || key === 'г') {
        setCleanView((v) => !v);
        setPanel(null);
        return;
      }
      if (key === '?') {
        setHelp((v) => !v);
        return;
      }
      if (key === 'p' || key === 'з') {
        void downloadPhoto();
        return;
      }
      if (key === 'f' || key === 'а') {
        if (filmRef.current) stopFilm();
        else startFilm();
        return;
      }
      if (key === 'o' || key === 'щ') {
        if (journey.live.mode === 'observatory') closeObservatory();
        else if (journey.targetProgress > 0.96) openObservatory();
        return;
      }
      if (helpRef.current || panelRef.current) {
        if (key === '/' && !helpRef.current) {
          setHelp(true);
        }
        return;
      }
      if (key === '/' && !e.shiftKey) {
        setHelp(true);
        return;
      }
      if (obsModeRef.current) return;
      if (key >= '1' && key <= '5') {
        jumpToChapter(Number(key) - 1);
        return;
      }
      if (key === 'home') jumpToProgress(0, 2.7);
      else if (key === 'end') jumpToProgress(1, 3.0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSound, jumpToChapter, jumpToProgress, startFilm, stopFilm, downloadPhoto, closeObservatory, openObservatory]);

  // ── Отладочный API для тестов и измерений ────────────────────────
  useEffect(() => {
    (window as unknown as { __EH_GALAXY__?: typeof GALAXY }).__EH_GALAXY__ = GALAXY;
    (window as unknown as { __EH_EIN__?: typeof EIN_GALAXY }).__EH_EIN__ = EIN_GALAXY;
    window.__EH__ = {
      snapshot: () => journey.snapshot(),
      goTo: (p: number) => journey.debugGoTo(p),
      markInteraction: () => journey.markInteraction(),
      frames: () => journey.live.renderCount,
      openObservatory: (init?: Partial<ObservatoryState>) => openObservatory(init),
      closeObservatory: () => closeObservatory(),
      setObs: (patch: Partial<ObservatoryState>) => setObservatory(patch),
      startFilm: () => startFilm(),
      stopFilm: () => stopFilm(),
    };
  }, [openObservatory, closeObservatory, startFilm, stopFilm]);

  // ── Колбэки для Interface ────────────────────────────────────────
  const handleActiveChapter = useCallback((i: number) => {
    setActiveChapter(i);
    // Синхронизация адреса с главой (удобно делиться ссылкой на главу).
    if (obsModeRef.current || filmRef.current) return;
    try {
      const ch = CHAPTERS[i];
      if (i === 0) history.replaceState(null, '', location.pathname);
      else if (ch && location.hash !== `#${ch.id}`) history.replaceState(null, '', `${location.pathname}#${ch.id}`);
    } catch {
      // ignore
    }
  }, []);

  const handleOpenObserve = useCallback(() => openObservatory(), [openObservatory]);
  const handleShare = useCallback(() => void shareView(), [shareView]);
  const handlePhoto = useCallback(() => void downloadPhoto(), [downloadPhoto]);
  const handleToggleSound = useCallback(() => void toggleSound(), [toggleSound]);

  const loaderWidth = loaded ? 100 : gpuReady ? 86 : fontsReady ? 44 : 22;

  return (
    <div className={`app ${loaded ? 'app--loaded' : ''}`} ref={appRef}>
      {webglOk && !fatal && (
        <CanvasBoundary onFail={() => setFatal(true)}>
          <SceneCanvas qualityMode={qualityMode} onReady={() => setGpuReady(true)} />
        </CanvasBoundary>
      )}

      {fatal ? (
        <div className="fallback" role="alert">
          <OrbitMark className="fallback__mark" />
          <p className="fallback__kicker">EVENT HORIZON · EH-07</p>
          <h1>Для этого путешествия нужен WebGL2</h1>
          <p>
            Похоже, браузер или видеокарта не смогли запустить аппаратный рендеринг. Откройте сайт в
            актуальной версии Chrome, Edge или Firefox с включённым аппаратным ускорением.
          </p>
        </div>
      ) : (
        <>
          <Interface
            loaded={loaded}
            activeChapter={activeChapter}
            onActiveChapter={handleActiveChapter}
            started={started}
            onStarted={setActiveStarted}
            soundOn={soundOn}
            onToggleSound={handleToggleSound}
            qualityMode={qualityMode}
            onQualityMode={setQualityMode}
            panel={panel}
            onPanel={setPanel}
            hudOn={hudOn}
            onToggleHud={() => setHudOn((v) => !v)}
            onJumpChapter={jumpToChapter}
            onJumpProgress={jumpToProgress}
            onRestart={restart}
            obsMode={obsMode}
            onOpenObservatory={handleOpenObserve}
            onCloseObservatory={closeObservatory}
            film={film}
            filmSeconds={FILM_SECONDS}
            onStartFilm={startFilm}
            onStopFilm={stopFilm}
            onShare={handleShare}
            onPhoto={handlePhoto}
            onSyncObsUrl={syncObsUrl}
            cleanView={cleanView}
            help={help}
            onHelp={setHelp}
            toast={toast}
          />
          <div id="journey-scroll" aria-hidden="true" />
        </>
      )}

      {showLoader && !fatal && (
        <div className="loader" ref={loaderRef} role="status" aria-live="polite">
          <div className="loader__inner">
            <div className="loader__brand">
              <OrbitMark className="loader__mark" />
              <span>Event Horizon</span>
            </div>
            <p className="loader__status">
              {gpuReady ? 'Калибровка оптики' : 'Инициализация WebGL'}
              <span className="loader__dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </p>
            <div className="loader__bar" aria-hidden="true">
              <i style={{ width: `${loaderWidth}%` }} />
            </div>
            <p className="loader__meta">
              EH-07 · {fontsReady ? 'шрифты готовы' : 'загрузка шрифтов'} ·{' '}
              {gpuReady ? 'геодезические рассчитаны' : 'компиляция шейдеров'}
            </p>
          </div>
          <span className="loader__corner loader__corner--tl" />
          <span className="loader__corner loader__corner--tr" />
          <span className="loader__corner loader__corner--bl" />
          <span className="loader__corner loader__corner--br" />
        </div>
      )}
    </div>
  );
}
