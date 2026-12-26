import { useEffect, useRef } from 'react';
import {
  CHAPTERS,
  SCENE_WINDOWS,
  chapterIndexFor,
  envelopeFor,
  journey,
  telemetry,
  type Chapter,
  type QualityMode,
} from '../experience/journey';
import { ambient } from '../audio/ambient';
import { Scenes } from './Scenes';
import { ArrowDownIcon, CloseIcon, InfoIcon, OrbitMark, SlidersIcon } from './icons';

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
  onRestart: () => void;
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

const CALLOUT_SPECS = [
  { point: [-0.26, 0.1], label: [0.86, -0.8], align: 'left' as const, title: 'Тень', sub: 'Горизонт событий' },
  { point: [-0.74, -0.67], label: [-1.28, -1.05], align: 'right' as const, title: 'Фотонное кольцо', sub: 'Свет, обогнувший дыру' },
  { point: [1.35, 0.72], label: [0.27, 1.16], align: 'left' as const, title: 'Аккреционный диск', sub: 'Плазма · доплеровский сдвиг' },
];

function smooth(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function setText(el: HTMLElement | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}

/**
 * Весь DOM-интерфейс поверх 3D-холста: шапка, главы, телеметрия, сцены,
 * выноски, прогресс, панели. Один rAF-цикл читает journey.live и обновляет
 * только текст/классы — без ре-рендеров React на каждый кадр.
 */
export function Interface(props: InterfaceProps) {
  const propsRef = useRef(props);
  propsRef.current = props;

  const scenesRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLSpanElement>(null);
  const progressKnobRef = useRef<HTMLSpanElement>(null);
  const progressElRef = useRef<HTMLDivElement>(null);
  const percentRef = useRef<HTMLSpanElement>(null);
  const progressChapterRef = useRef<HTMLSpanElement>(null);

  const distRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const headingRef = useRef<HTMLSpanElement>(null);
  const elevRef = useRef<HTMLSpanElement>(null);

  const sourceLayerRef = useRef<HTMLDivElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const calloutsLayerRef = useRef<HTMLDivElement>(null);
  const calloutLineRefs = useRef<Array<SVGLineElement | null>>([]);
  const calloutDotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const calloutLabelRefs = useRef<Array<HTMLDivElement | null>>([]);

  const hudRef = useRef<HTMLDivElement>(null);
  const hudFpsRef = useRef<HTMLSpanElement>(null);
  const hudOptRef = useRef<HTMLSpanElement>(null);
  const hudMsRef = useRef<HTMLSpanElement>(null);
  const hudGpuRef = useRef<HTMLSpanElement>(null);
  const hudBufRef = useRef<HTMLSpanElement>(null);
  const panelGpuRef = useRef<HTMLElement>(null);
  const panelGpuNoteRef = useRef<HTMLParagraphElement>(null);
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

  const lastChapterRef = useRef(-1);
  const startedFlagRef = useRef(false);
  const lastAudioPRef = useRef(-1);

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
      setText(
        elevRef.current,
        `${c.el >= 0 ? '+' : '−'}${Math.abs(c.el).toFixed(1)}°`,
      );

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

      // ── Звук ───────────────────────────────────────────────────
      if (ambient.enabled && Math.abs(p - lastAudioPRef.current) > 0.008) {
        lastAudioPRef.current = p;
        ambient.setProgress(p);
      }

      // ── HUD и статистика в панели качества ─────────────────────
      // fps — фактическая частота отрисованных кадров (в эко-режиме около 30).
      const perf = live.perf;
      const paused = perf.paused30;
      const fpsShown = Math.max(0, Math.round(perf.fps));
      const fpsText = String(fpsShown);
      const msText = perf.avgMs.toFixed(1);
      const bufText = `${live.perf.bufferW} × ${live.perf.bufferH}`;
      const tierLabel = live.quality.preset.label;
      const tierShort = live.quality.preset.short;

      if (hudRef.current) hudRef.current.classList.toggle('is-visible', cb.hudOn);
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
        setText(
          panelScaleRef.current,
          `${live.quality.scale.toFixed(2)}× · DPR ${live.renderDpr.toFixed(2)}`,
        );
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
    onRestart,
  } = props;

  return (
    <div className={`interface ${loaded ? 'is-loaded' : ''}`}>
      {/* Верхняя панель */}
      <header className="topbar">
        <button
          className="brand"
          type="button"
          onClick={() => onJumpChapter(0)}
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
            className={`ctl ${panel === 'quality' ? 'is-open' : ''}`}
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
            className={`ctl ctl--icon ${panel === 'info' ? 'is-open' : ''}`}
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
      <main ref={scenesRef}>
        <Scenes onRestart={onRestart} />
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

      {/* Выноски (глава 04) */}
      <div className="anchor anchor--callouts" ref={calloutsLayerRef} aria-hidden="true">
        <svg className="callouts__svg">
          {CALLOUT_SPECS.map((spec, i) => (
            <g key={spec.title}>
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
          <div
            key={spec.title}
            className={`callout__label callout__label--${spec.align}`}
            ref={(el) => {
              calloutLabelRefs.current[i] = el;
            }}
          >
            <span className="callout__title">{spec.title}</span>
            <span className="callout__sub">{spec.sub}</span>
          </div>
        ))}
      </div>

      {/* Подсказка о прокрутке */}
      <div className={`hint ${props.started ? 'is-hidden' : ''}`} aria-hidden={props.started}>
        <span className="hint__text">Прокрути, чтобы начать путешествие</span>
        <span className="hint__line" aria-hidden="true" />
        <ArrowDownIcon className="hint__arrow" aria-hidden="true" />
      </div>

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
          aria-label="Пройденный путь"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={0}
          ref={progressElRef}
        >
          <span className="progress__fill" ref={progressFillRef} />
          {CHAPTERS.slice(1).map((ch) => (
            <i
              key={ch.id}
              className="progress__tick"
              style={{ left: `${ch.start * 100}%` }}
              aria-hidden="true"
            />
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
          режим <b ref={hudTierRef}>BAL</b> · <b ref={hudStepsRef}>152</b>
        </span>
      </aside>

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
                траектории: прогресс прокрутки управляет всем.
              </p>

              <section className="drawer__section">
                <h3>Как устроен кадр</h3>
                <dl className="glossary">
                  <div>
                    <dt>Тень</dt>
                    <dd>
                      Область, из которой ни один луч не возвращается к наблюдателю. Её край —
                      критическая кривая, а не поверхность чёрной дыры.
                    </dd>
                  </div>
                  <div>
                    <dt>Фотонное кольцо</dt>
                    <dd>
                      Свет, обогнувший фотонную сферу на радиусе 1,5&nbsp;Rs. В рендере это тонкое
                      свечение вырвавшихся лучей и многократно линзированные изображения диска.
                    </dd>
                  </div>
                  <div>
                    <dt>Аккреционный диск</dt>
                    <dd>
                      Тонкая кеплеровская модель: слои процедурной плазмы, тёмные промежутки, горячая
                      внутренняя кромка. Дальняя сторона диска видна как дуги над и под тенью.
                    </dd>
                  </div>
                  <div>
                    <dt>Доплеровский сдвиг</dt>
                    <dd>
                      Сторона, летящая навстречу наблюдателю, ярче и голубее; уходящая — тусклее и
                      краснее. В рендере эффект усилен ради драматизма.
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="drawer__section">
                <h3>Насколько это точно</h3>
                <p>
                  Это художественная визуализация. Лучи интегрируются по геодезическим в приближении
                  метрики Шварцшильда (без вращения дыры); диск тонкий, без самопоглощения и
                  радиационного переноса; яркости, скорости и доплеровское усиление подобраны для
                  выразительности. Не используйте кадр как научный результат.
                </p>
              </section>

              <section className="drawer__section">
                <h3>Управление</h3>
                <ul className="keys">
                  <li><kbd>Прокрутка</kbd><span>колесо, трекпад или свайп — вперёд и обратно по маршруту</span></li>
                  <li><kbd>Мышь</kbd><span>лёгкий параллакс камеры</span></li>
                  <li><kbd>1 — 5</kbd><span>переход к выбранной главе</span></li>
                  <li><kbd>M</kbd><span>процедурный космический эмбиент</span></li>
                  <li><kbd>H</kbd><span>телеметрия производительности</span></li>
                  <li><kbd>Esc</kbd><span>закрыть панель</span></li>
                </ul>
              </section>

              <section className="drawer__section drawer__section--tech">
                <h3>Сделано на</h3>
                <p>
                  Three.js · React Three Fiber · собственные GLSL-шейдеры · GSAP ScrollTrigger · Lenis ·
                  Web Audio. Без видео, картинок-подложек и готовых 3D-сцен.
                </p>
                <p className="drawer__sign">EVENT HORIZON — интерактивный фильм в пяти главах</p>
              </section>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}


