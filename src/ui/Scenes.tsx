import type { CSSProperties } from 'react';
import { CompassIcon, PlayIcon, RestartIcon } from './icons';

const idx = (i: number) => ({ '--i': i }) as CSSProperties;

interface ScenesProps {
  onRestart: () => void;
  onObserve: () => void;
  onFilm: () => void;
}

/**
 * Пять текстовых сцен. Они лежат в DOM постоянно (semantic + SEO),
 * а видимостью и построчным появлением управляет прогресс прокрутки.
 */
export function Scenes({ onRestart, onObserve, onFilm }: ScenesProps) {
  return (
    <div className="scenes" aria-live="off">
      {/* ── 01. Сигнал из глубин ─────────────────────────────────── */}
      <section className="scene scene--hero" data-scene="signal" aria-labelledby="hero-title">
        <div className="scene__inner">
          <p className="hero__kicker">
            <span className="hero__dot" aria-hidden="true" />
            <span>Сектор 07</span>
            <span className="hero__kicker-sep" aria-hidden="true" />
            <span>Глубокий космос</span>
            <span className="hero__kicker-sep" aria-hidden="true" />
            <span>26 000 св. лет</span>
          </p>

          <h1 className="hero__title" id="hero-title">
            <span className="line">
              <span className="line__inner" data-hero-line>EVENT</span>
            </span>
            <span className="line hero__line2">
              <span className="line__inner" data-hero-line>HORIZON</span>
            </span>
          </h1>

          <div className="hero__subrow">
            <span className="hero__rule" aria-hidden="true" />
            <p className="hero__sub">До горизонта событий</p>
          </div>

          <p className="hero__lead">
            Сигнал, которого не должно быть.
            <br />
            Мы идём к нему сквозь тишину.
          </p>

          <button className="hero__film" type="button" onClick={onFilm} aria-label="Смотреть путешествие как фильм">
            <PlayIcon aria-hidden="true" />
            <span>Смотреть как фильм</span>
            <em>1:32</em>
          </button>
        </div>
      </section>

      {/* ── 02. Полёт ────────────────────────────────────────────── */}
      <section className="scene scene--editorial scene--flight" data-scene="flight" aria-labelledby="flight-title">
        <div className="scene__inner">
          <p className="scene__eyebrow">
            <span className="scene__num">02</span>
            <span className="scene__rule" aria-hidden="true" />
            <span>Полёт</span>
            <span className="scene__en">Flight</span>
          </p>
          <h2 className="scene__title" id="flight-title">
            <span className="line"><span className="line__inner" style={idx(0)}>Тишина здесь</span></span>
            <span className="line"><span className="line__inner" style={idx(1)}>имеет скорость</span></span>
            <span className="line"><span className="line__inner is-italic" style={idx(2)}>света.</span></span>
          </h2>
          <p className="scene__lead">
            Мы уходим от Земли быстрее, чем успеваем обернуться.
            Впереди — свет, который ведёт себя неправильно.
          </p>
        </div>
      </section>

      {/* ── 03. Открытие ─────────────────────────────────────────── */}
      <section className="scene scene--editorial scene--revelation" data-scene="revelation" aria-labelledby="revelation-title">
        <div className="scene__inner">
          <p className="scene__eyebrow">
            <span className="scene__num">03</span>
            <span className="scene__rule" aria-hidden="true" />
            <span>Открытие</span>
            <span className="scene__en">Revelation</span>
          </p>
          <h2 className="scene__title" id="revelation-title">
            <span className="line"><span className="line__inner" style={idx(0)}>То, что казалось</span></span>
            <span className="line"><span className="line__inner is-italic" style={idx(1)}>точкой,</span></span>
            <span className="line"><span className="line__inner" style={idx(2)}>оказалось бездной.</span></span>
          </h2>
          <p className="scene__lead">
            Аккреционный диск вращается быстрее, чем успевает остыть.
            Его плазма ярче там, где летит навстречу наблюдателю.
          </p>
        </div>
      </section>

      {/* ── 04. Гравитация ───────────────────────────────────────── */}
      <section className="scene scene--editorial scene--gravity" data-scene="gravity" aria-labelledby="gravity-title">
        <div className="scene__inner">
          <p className="scene__eyebrow">
            <span className="scene__num">04</span>
            <span className="scene__rule" aria-hidden="true" />
            <span>Гравитация</span>
            <span className="scene__en">Gravity</span>
          </p>
          <h2 className="scene__title" id="gravity-title">
            <span className="line"><span className="line__inner" style={idx(0)}>Свет здесь</span></span>
            <span className="line"><span className="line__inner is-italic" style={idx(1)}>забывает,</span></span>
            <span className="line"><span className="line__inner" style={idx(2)}>что такое прямая.</span></span>
          </h2>
          <p className="scene__lead">
            Лучи огибают горизонт событий. Всё, что мы видим, —
            тень и свет, нашедший обходной путь.
          </p>
        </div>
      </section>

      {/* ── 05. На границе ───────────────────────────────────────── */}
      <section className="scene scene--final" data-scene="horizon" aria-labelledby="final-title">
        <div className="scene__inner">
          <p className="final__eyebrow">
            <span>05</span>
            <span className="scene__rule" aria-hidden="true" />
            <span>Горизонт событий</span>
          </p>
          <h2 className="final__title" id="final-title">
            <span className="line"><span className="line__inner" style={idx(0)}>Там, где свет</span></span>
            <span className="line"><span className="line__inner is-italic" style={idx(1)}>перестаёт возвращаться</span></span>
          </h2>
          <div className="final__row">
            <div className="final__actions">
              <button
                className="btn-observe"
                type="button"
                onClick={onObserve}
                aria-label="Осмотреть чёрную дыру в свободном режиме обсерватории"
              >
                <CompassIcon aria-hidden="true" />
                <span>Осмотреть дыру</span>
              </button>
              <button
                className="btn-restart"
                type="button"
                onClick={onRestart}
                aria-label="Повторить путешествие с самого начала"
              >
                <RestartIcon aria-hidden="true" />
                <span>Повторить путешествие</span>
              </button>
            </div>
            <p className="final__note">
              Художественная визуализация
              <br />
              метрика Шварцшильда · приближение
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
