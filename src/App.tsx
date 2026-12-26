import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { SceneCanvas } from './experience/SceneCanvas';
import { CHAPTERS, GALAXY, journey, type QualityMode } from './experience/journey';
import { Interface, type PanelKind } from './ui/Interface';
import { ambient } from './audio/ambient';
import { OrbitMark } from './ui/icons';

gsap.registerPlugin(ScrollTrigger);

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

  const mountTimeRef = useRef(performance.now());
  const appRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const scrollTriggerRef = useRef<ScrollTrigger | null>(null);
  const loadedRef = useRef(false);
  loadedRef.current = loaded;
  const actionsRef = useRef({ jumpToChapter: (_i: number) => {}, jumpToProgress: (_p: number, _d?: number) => {} });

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
        journey.targetProgress = self.progress;
        journey.live.lastInteraction = performance.now();
      },
    });
    scrollTriggerRef.current = st;
    ScrollTrigger.refresh();

    const onResize = () => ScrollTrigger.refresh();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      st.kill();
      lenis.off('scroll', onLenisScroll);
      gsap.ticker.remove(raf);
      lenis.destroy();
      if (lenisRef.current === lenis) lenisRef.current = null;
      scrollTriggerRef.current = null;
    };
  }, []);

  // ── Панели останавливают прокрутку ───────────────────────────────
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (!loaded) {
      lenis.stop();
      return;
    }
    if (panel) lenis.stop();
    else lenis.start();
  }, [panel, loaded]);

  // ── Финал загрузки: снимаем блокировку, запускаем интро ──────────
  useEffect(() => {
    if (!loaded || !webglOk) return;
    document.documentElement.classList.remove('is-loading');
    lenisRef.current?.start();
    ScrollTrigger.refresh();
    journey.markInteraction();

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
        '.hero__kicker, .hero__subrow, .hero__lead',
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
      const ch = CHAPTERS[Math.min(CHAPTERS.length - 1, Math.max(0, index))];
      if (!ch) return;
      setPanel(null);
      jumpToProgress(ch.nav, ch.id === 'signal' ? 2.7 : 2.35);
    },
    [jumpToProgress],
  );

  const restart = useCallback(() => {
    setPanel(null);
    jumpToProgress(0, 2.9);
  }, [jumpToProgress]);

  actionsRef.current = { jumpToChapter, jumpToProgress };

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
        if (panel) setPanel(null);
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
      if (panel) return;
      if (key >= '1' && key <= '5') {
        jumpToChapter(Number(key) - 1);
        return;
      }
      if (key === 'home') {
        jumpToProgress(0, 2.7);
      } else if (key === 'end') {
        jumpToProgress(1, 3.0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel, jumpToChapter, jumpToProgress, toggleSound]);

  // ── Отладочный API для тестов и измерений ────────────────────────
  useEffect(() => {
    (window as unknown as { __EH_GALAXY__?: typeof GALAXY }).__EH_GALAXY__ = GALAXY;
    window.__EH__ = {
      snapshot: () => journey.snapshot(),
      goTo: (p: number) => journey.debugGoTo(p),
      markInteraction: () => journey.markInteraction(),
      frames: () => journey.live.renderCount,
    };
  }, []);

  // ── Колбэки для Interface ────────────────────────────────────────
  const handleActiveChapter = useCallback((i: number) => setActiveChapter(i), []);
  const handleStarted = useCallback((v: boolean) => setStarted(v), []);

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
            onStarted={handleStarted}
            soundOn={soundOn}
            onToggleSound={() => void toggleSound()}
            qualityMode={qualityMode}
            onQualityMode={setQualityMode}
            panel={panel}
            onPanel={setPanel}
            hudOn={hudOn}
            onToggleHud={() => setHudOn((v) => !v)}
            onJumpChapter={jumpToChapter}
            onRestart={restart}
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
