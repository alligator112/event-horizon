/**
 * EVENT HORIZON — центральная модель путешествия.
 *
 * Здесь живут:
 *  - главы и точка входа сцены;
 *  - ключевые кадры камеры и визуальных параметров;
 *  - вычисление виртуальной камеры (её используют шейдер вселенной и слой пыли);
 *  - единое изменяемое состояние, которое читают 3D-сцена и интерфейс.
 *
 * Все расстояния — в радиусах Шварцшильда (Rs = 1).
 */

export type QualityMode = 'auto' | 'cinematic' | 'balanced' | 'eco';
export type EffectiveTier = 'cinematic' | 'balanced' | 'eco';

export interface QualityPreset {
  tier: EffectiveTier;
  label: string;
  short: string;
  description: string;
  maxDpr: number;
  startScale: number;
  minScale: number;
  maxScale: number;
  steps: number;
  stepScale: number;
  dust: number;
  nebulaOct: number;
  bloomQuality: number;
  /** Облегчённые шейдеры неба и диска (для встроенной графики). */
  lowCost: boolean;
  /** Число слоёв процедурных звёзд (2 или 4). */
  starLayers: number;
}

export const QUALITY_PRESETS: Record<EffectiveTier, QualityPreset> = {
  cinematic: {
    tier: 'cinematic',
    label: 'Кинематографичный',
    short: 'CINE',
    description: 'Максимум деталей: 168 шагов луча, 2 800 частиц пыли, 4 октавы туманности, 4 слоя звёзд.',
    maxDpr: 1.5,
    startScale: 1.0,
    minScale: 0.58,
    maxScale: 1.0,
    steps: 168,
    stepScale: 0.96,
    dust: 2800,
    nebulaOct: 4,
    bloomQuality: 1.0,
    lowCost: false,
    starLayers: 4,
  },
  balanced: {
    tier: 'balanced',
    label: 'Сбалансированный',
    short: 'BAL',
    description: 'Оптимум для дискретных видеокарт: 140 шагов луча, 2 000 частиц, 3 октавы туманности.',
    maxDpr: 1.25,
    startScale: 0.92,
    minScale: 0.5,
    maxScale: 1.0,
    steps: 140,
    stepScale: 1.04,
    dust: 2000,
    nebulaOct: 3,
    bloomQuality: 0.85,
    lowCost: false,
    starLayers: 4,
  },
  eco: {
    tier: 'eco',
    label: 'Экономичный',
    short: 'ECO',
    description:
      'Для встроенной графики и мобильных устройств: 88 шагов, облегчённые шейдеры туманности и диска, 2 слоя звёзд, 1 050 частиц.',
    maxDpr: 1.5,
    startScale: 0.62,
    minScale: 0.32,
    maxScale: 0.95,
    steps: 88,
    stepScale: 1.24,
    dust: 1050,
    nebulaOct: 2,
    bloomQuality: 0.6,
    lowCost: true,
    starLayers: 2,
  },
};

export const QUALITY_MODE_LABELS: Record<QualityMode, string> = {
  auto: 'Авто',
  cinematic: 'Кинематографичный',
  balanced: 'Сбалансированный',
  eco: 'Экономичный',
};

export interface Chapter {
  id: 'signal' | 'flight' | 'revelation' | 'gravity' | 'horizon';
  num: string;
  ru: string;
  label: string;
  en: string;
  start: number;
  end: number;
  nav: number;
}

export const CHAPTERS: Chapter[] = [
  { id: 'signal', num: '01', ru: 'Сигнал', label: 'Сигнал из глубин', en: 'THE SIGNAL', start: 0.0, end: 0.14, nav: 0.0 },
  { id: 'flight', num: '02', ru: 'Полёт', label: 'Полёт', en: 'FLIGHT', start: 0.14, end: 0.34, nav: 0.215 },
  { id: 'revelation', num: '03', ru: 'Открытие', label: 'Открытие', en: 'REVELATION', start: 0.34, end: 0.56, nav: 0.435 },
  { id: 'gravity', num: '04', ru: 'Гравитация', label: 'Гравитация', en: 'GRAVITY', start: 0.56, end: 0.8, nav: 0.67 },
  { id: 'horizon', num: '05', ru: 'Горизонт', label: 'На границе', en: 'EVENT HORIZON', start: 0.8, end: 1.0, nav: 0.925 },
];

/** Окна видимости текстовых сцен (доли прокрутки). */
export interface SceneWindow {
  enter: [number, number];
  exit: [number, number] | null;
  active: [number, number];
}

export const SCENE_WINDOWS: Record<Chapter['id'], SceneWindow> = {
  signal: { enter: [0, 0], exit: [0.076, 0.128], active: [0, 0.1] },
  flight: { enter: [0.132, 0.184], exit: [0.3, 0.343], active: [0.156, 0.322] },
  revelation: { enter: [0.34, 0.393], exit: [0.516, 0.562], active: [0.365, 0.522] },
  gravity: { enter: [0.558, 0.612], exit: [0.748, 0.802], active: [0.588, 0.766] },
  horizon: { enter: [0.8, 0.866], exit: null, active: [0.862, 1.0001] },
};

export function chapterIndexFor(progress: number): number {
  const p = Math.min(0.999999, Math.max(0, progress));
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (p >= CHAPTERS[i].start) return i;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/*  Ключевые кадры                                                     */
/* ------------------------------------------------------------------ */

export type Channels = {
  D: number;
  az: number;
  el: number;
  offX: number;
  offY: number;
  roll: number;
  fov: number;
  par: number;
  stars: number;
  nebula: number;
  galaxy: number;
  dust: number;
  streak: number;
  dustSize: number;
  disk: number;
  doppler: number;
  haze: number;
  ring: number;
  exposure: number;
  bloom: number;
  bloomRadius: number;
  vignette: number;
  grain: number;
  chroma: number;
  /** Яркость релятивистских струй (0 — выключены). */
  jet: number;
  /** Сюжетный импульс EH-07, бегущий по диску (0..1). */
  signal: number;
  /** Микродрожание камеры (0..1). */
  shake: number;
  /** Цветокоррекция по главам: множители каналов, контраст и насыщенность. */
  tintR: number;
  tintG: number;
  tintB: number;
  contrast: number;
  sat: number;
};

const DEFAULTS: Omit<Channels, 'D' | 'az' | 'el' | 'offX' | 'offY'> = {
  roll: 0,
  fov: 46,
  par: 0.8,
  stars: 1.0,
  nebula: 0.8,
  galaxy: 1.0,
  dust: 0.8,
  streak: 0.0,
  dustSize: 1.0,
  disk: 1.0,
  doppler: 0.88,
  haze: 1.0,
  ring: 1.0,
  exposure: 1.05,
  bloom: 0.65,
  bloomRadius: 0.62,
  vignette: 0.38,
  grain: 0.032,
  chroma: 0.28,
  jet: 0.0,
  signal: 0.0,
  shake: 0.0,
  tintR: 1.0,
  tintG: 1.0,
  tintB: 1.0,
  contrast: 1.0,
  sat: 1.0,
};

interface RawKey {
  p: number;
  v: Partial<Channels> & Pick<Channels, 'D' | 'az' | 'el' | 'offX' | 'offY'>;
}

/**
 * Сценарий полёта. Камера движется по сферическим координатам вокруг
 * чёрной дыры; offX/offY — желаемое положение центра дыры на экране в NDC.
 */
const RAW_KEYS: RawKey[] = [
  // ── 01. Сигнал из глубин ──────────────────────────────────────────
  {
    p: 0.0,
    v: {
      D: 185, az: -18, el: 12.5, offX: 0.43, offY: 0.205, roll: -2, fov: 42, par: 0.85,
      stars: 0.92, nebula: 0.76, galaxy: 1.06, dust: 0.84, streak: 0, dustSize: 1.0,
      disk: 1.22, doppler: 0.86, haze: 1.0, ring: 0.95,
      exposure: 1.08, bloom: 0.6, bloomRadius: 0.6, vignette: 0.4, grain: 0.034, chroma: 0.2,
    },
  },
  {
    p: 0.058,
    v: {
      D: 118, az: -10, el: 13.2, offX: 0.4, offY: 0.175, roll: -2.6, fov: 43.5, par: 0.9,
      stars: 0.97, nebula: 0.83, galaxy: 1.0, dust: 0.92, streak: 0.02, dustSize: 1.0,
      disk: 1.16, doppler: 0.86, haze: 1.0, ring: 0.98,
      exposure: 1.08, bloom: 0.61, bloomRadius: 0.61, vignette: 0.4, grain: 0.034, chroma: 0.22,
    },
  },
  // ── 02. Полёт ─────────────────────────────────────────────────────
  {
    p: 0.112,
    v: {
      D: 66, az: -3, el: 14.2, offX: 0.3, offY: 0.09, roll: -3.2, fov: 49, par: 1.08,
      stars: 1.05, nebula: 0.94, galaxy: 0.92, dust: 1.0, streak: 0.22, dustSize: 1.02,
      disk: 1.1, doppler: 0.86, haze: 1.0, ring: 1.0,
      exposure: 1.065, bloom: 0.62, bloomRadius: 0.62, vignette: 0.39, grain: 0.034, chroma: 0.3,
    },
  },
  {
    p: 0.162,
    v: {
      D: 39, az: 5, el: 15.6, offX: 0.21, offY: 0.045, roll: 1.5, fov: 56, par: 1.22,
      stars: 1.11, nebula: 1.04, galaxy: 0.88, dust: 1.06, streak: 0.72, dustSize: 1.08,
      disk: 1.05, doppler: 0.86, haze: 1.0, ring: 1.0,
      exposure: 1.055, bloom: 0.62, bloomRadius: 0.63, vignette: 0.38, grain: 0.034, chroma: 0.5,
    },
  },
  {
    p: 0.214,
    v: {
      D: 27.5, az: 14, el: 17, offX: 0.175, offY: 0.028, roll: 3, fov: 55, par: 1.2,
      stars: 1.1, nebula: 1.03, galaxy: 0.8, dust: 1.04, streak: 0.62, dustSize: 1.06,
      disk: 1.03, doppler: 0.87, haze: 1.0, ring: 1.0,
      exposure: 1.055, bloom: 0.62, bloomRadius: 0.64, vignette: 0.38, grain: 0.033, chroma: 0.46,
    },
  },
  {
    p: 0.265,
    v: {
      D: 21.5, az: 24, el: 17.2, offX: 0.235, offY: 0.035, roll: 1.5, fov: 50, par: 1.02,
      stars: 1.04, nebula: 0.9, galaxy: 0.66, dust: 0.88, streak: 0.24, dustSize: 1.02,
      disk: 1.02, doppler: 0.88, haze: 1.02, ring: 1.0,
      exposure: 1.05, bloom: 0.63, bloomRadius: 0.64, vignette: 0.38, grain: 0.033, chroma: 0.32,
    },
  },
  {
    p: 0.312,
    v: {
      D: 17.6, az: 33, el: 16.8, offX: 0.315, offY: 0.05, roll: 2.4, fov: 46.5, par: 0.89,
      stars: 1.0, nebula: 0.8, galaxy: 0.56, dust: 0.72, streak: 0.06, dustSize: 1.0,
      disk: 1.0, doppler: 0.88, haze: 1.03, ring: 1.0,
      exposure: 1.05, bloom: 0.64, bloomRadius: 0.64, vignette: 0.38, grain: 0.032, chroma: 0.25,
    },
  },
  // ── 03. Открытие ──────────────────────────────────────────────────
  {
    p: 0.372,
    v: {
      D: 15.0, az: 43, el: 17, offX: 0.36, offY: 0.055, roll: 3, fov: 46, par: 0.82,
      stars: 0.97, nebula: 0.72, galaxy: 0.5, dust: 0.64, streak: 0.0, dustSize: 0.98,
      disk: 1.0, doppler: 0.9, haze: 1.05, ring: 1.02,
      exposure: 1.045, bloom: 0.65, bloomRadius: 0.65, vignette: 0.38, grain: 0.032, chroma: 0.24,
    },
  },
  {
    p: 0.452,
    v: {
      D: 13.1, az: 56, el: 19.5, offX: 0.35, offY: 0.055, roll: 3, fov: 46, par: 0.77,
      stars: 0.96, nebula: 0.64, galaxy: 0.44, dust: 0.62, streak: 0.0, dustSize: 0.98,
      disk: 1.03, doppler: 0.92, haze: 1.07, ring: 1.04,
      exposure: 1.045, bloom: 0.66, bloomRadius: 0.66, vignette: 0.38, grain: 0.032, chroma: 0.24,
    },
  },
  {
    p: 0.522,
    v: {
      D: 11.6, az: 70, el: 10, offX: 0.288, offY: 0.04, roll: -2.6, fov: 46, par: 0.69,
      stars: 0.98, nebula: 0.51, galaxy: 0.33, dust: 0.57, streak: 0.0, dustSize: 0.98,
      disk: 1.06, doppler: 0.93, haze: 1.1, ring: 1.06,
      exposure: 1.045, bloom: 0.67, bloomRadius: 0.66, vignette: 0.38, grain: 0.032, chroma: 0.26,
    },
  },
  // ── 04. Гравитация ────────────────────────────────────────────────
  {
    p: 0.578,
    v: {
      D: 10.45, az: 83, el: 8, offX: 0.25, offY: 0.04, roll: 0, fov: 47, par: 0.66,
      stars: 1.0, nebula: 0.45, galaxy: 0.27, dust: 0.55, streak: 0.0, dustSize: 0.98,
      disk: 1.08, doppler: 0.94, haze: 1.1, ring: 1.07,
      exposure: 1.045, bloom: 0.68, bloomRadius: 0.67, vignette: 0.38, grain: 0.032, chroma: 0.27,
    },
  },
  {
    p: 0.638,
    v: {
      D: 9.65, az: 97, el: 8.5, offX: 0.235, offY: 0.045, roll: 1.5, fov: 48, par: 0.63,
      stars: 1.0, nebula: 0.41, galaxy: 0.23, dust: 0.53, streak: 0.015, dustSize: 0.98,
      disk: 1.1, doppler: 0.95, haze: 1.12, ring: 1.08,
      exposure: 1.045, bloom: 0.69, bloomRadius: 0.67, vignette: 0.385, grain: 0.032, chroma: 0.28,
    },
  },
  {
    p: 0.698,
    v: {
      D: 9.05, az: 112, el: 10.2, offX: 0.205, offY: 0.06, roll: 2.5, fov: 49, par: 0.61,
      stars: 1.0, nebula: 0.37, galaxy: 0.21, dust: 0.51, streak: 0.025, dustSize: 0.98,
      disk: 1.12, doppler: 0.96, haze: 1.14, ring: 1.09,
      exposure: 1.045, bloom: 0.7, bloomRadius: 0.68, vignette: 0.39, grain: 0.032, chroma: 0.29,
    },
  },
  {
    p: 0.758,
    v: {
      D: 8.65, az: 129, el: 11, offX: 0.185, offY: 0.06, roll: 1, fov: 50, par: 0.57,
      stars: 1.0, nebula: 0.34, galaxy: 0.21, dust: 0.51, streak: 0.03, dustSize: 0.99,
      disk: 1.14, doppler: 0.96, haze: 1.14, ring: 1.1,
      exposure: 1.05, bloom: 0.7, bloomRadius: 0.68, vignette: 0.39, grain: 0.032, chroma: 0.29,
    },
  },
  // ── 05. На границе ────────────────────────────────────────────────
  {
    p: 0.805,
    v: {
      D: 8.3, az: 144, el: 8.2, offX: 0.125, offY: 0.09, roll: -2, fov: 51, par: 0.53,
      stars: 1.0, nebula: 0.31, galaxy: 0.22, dust: 0.53, streak: 0.04, dustSize: 1.0,
      disk: 1.15, doppler: 0.95, haze: 1.15, ring: 1.1,
      exposure: 1.05, bloom: 0.7, bloomRadius: 0.68, vignette: 0.39, grain: 0.032, chroma: 0.3,
    },
  },
  {
    p: 0.866,
    v: {
      D: 7.92, az: 163, el: 5.7, offX: 0.035, offY: 0.13, roll: -5, fov: 52.5, par: 0.46,
      stars: 1.0, nebula: 0.28, galaxy: 0.24, dust: 0.56, streak: 0.045, dustSize: 1.02,
      disk: 1.08, doppler: 0.94, haze: 1.08, ring: 1.03,
      exposure: 1.04, bloom: 0.7, bloomRadius: 0.67, vignette: 0.395, grain: 0.033, chroma: 0.34,
    },
  },
  {
    p: 0.926,
    v: {
      D: 7.66, az: 181, el: 5.2, offX: -0.015, offY: 0.18, roll: -3, fov: 52, par: 0.39,
      stars: 1.02, nebula: 0.26, galaxy: 0.24, dust: 0.58, streak: 0.035, dustSize: 1.03,
      disk: 1.09, doppler: 0.93, haze: 1.08, ring: 1.03,
      exposure: 1.04, bloom: 0.71, bloomRadius: 0.67, vignette: 0.4, grain: 0.034, chroma: 0.32,
    },
  },
  {
    p: 0.975,
    v: {
      D: 7.6, az: 193, el: 7.0, offX: 0.0, offY: 0.215, roll: 0, fov: 51, par: 0.34,
      stars: 1.03, nebula: 0.25, galaxy: 0.25, dust: 0.6, streak: 0.02, dustSize: 1.04,
      disk: 1.055, doppler: 0.92, haze: 1.04, ring: 1.0,
      exposure: 1.01, bloom: 0.72, bloomRadius: 0.67, vignette: 0.4, grain: 0.034, chroma: 0.3,
    },
  },
  {
    p: 1.0,
    v: {
      D: 7.55, az: 198, el: 8.0, offX: 0.0, offY: 0.235, roll: 0.6, fov: 50.4, par: 0.3,
      stars: 1.04, nebula: 0.24, galaxy: 0.25, dust: 0.6, streak: 0.012, dustSize: 1.04,
      disk: 1.065, doppler: 0.92, haze: 1.035, ring: 1.0,
      exposure: 1.012, bloom: 0.73, bloomRadius: 0.67, vignette: 0.4, grain: 0.034, chroma: 0.28,
    },
  },
];

/**
 * Дополнительные слои v2 (сюжетный импульс, струи, дрожание камеры, цветокоррекция
 * по главам). Патчи применяются к ключевым кадрам по значению p.
 */
const KEY_PATCHES: Record<string, Partial<Channels>> = {
  '0': { signal: 0.55, tintR: 0.98, tintG: 1.0, tintB: 1.045, contrast: 1.03 },
  '0.058': { signal: 0.45, tintR: 0.97, tintG: 1.0, tintB: 1.055, contrast: 1.035 },
  '0.112': { signal: 0.12, shake: 0.35, tintR: 0.95, tintG: 1.0, tintB: 1.075, contrast: 1.05, sat: 1.02 },
  '0.162': { signal: 0.0, shake: 0.6, tintR: 0.94, tintG: 1.0, tintB: 1.085, contrast: 1.055, sat: 1.02 },
  '0.214': { shake: 0.5, tintR: 0.95, tintG: 1.0, tintB: 1.075, contrast: 1.05 },
  '0.265': { shake: 0.22, tintR: 0.98, tintG: 1.0, tintB: 1.04 },
  '0.312': { shake: 0.08, jet: 0.12, tintR: 1.02, tintG: 1.0, tintB: 0.98, contrast: 1.04 },
  '0.372': { jet: 0.32, tintR: 1.035, tintG: 1.0, tintB: 0.965, sat: 1.03 },
  '0.452': { jet: 0.5, tintR: 1.045, tintG: 1.0, tintB: 0.955, sat: 1.03 },
  '0.522': { jet: 0.72, signal: 0.22, tintR: 1.035, tintG: 0.995, tintB: 0.98 },
  '0.578': { jet: 0.95, signal: 0.5, tintR: 1.04, tintG: 1.0, tintB: 0.975, contrast: 1.05 },
  '0.638': { jet: 1.05, signal: 0.62, contrast: 1.06 },
  '0.698': { jet: 1.1, signal: 0.78, contrast: 1.06 },
  '0.758': { jet: 1.1, signal: 0.86, contrast: 1.06 },
  '0.805': { jet: 1.05, signal: 0.92, tintR: 1.045, tintG: 1.0, tintB: 0.96, contrast: 1.065, sat: 1.03 },
  '0.866': { jet: 0.95, signal: 1.0, tintR: 1.05, tintG: 1.0, tintB: 0.955, contrast: 1.07, sat: 1.04 },
  '0.926': { jet: 0.85, signal: 1.0, tintR: 1.05, tintG: 1.0, tintB: 0.95, contrast: 1.075, sat: 1.04 },
  '0.975': { jet: 0.78, signal: 1.0, tintR: 1.05, tintG: 1.0, tintB: 0.95, contrast: 1.08, sat: 1.05 },
  '1': { jet: 0.72, signal: 1.0, tintR: 1.05, tintG: 1.0, tintB: 0.945, contrast: 1.08, sat: 1.05 },
};
for (const key of RAW_KEYS) {
  const patch = KEY_PATCHES[String(key.p)];
  if (patch) Object.assign(key.v, patch);
}

const CHANNEL_KEYS = Object.keys({ ...DEFAULTS, D: 0, az: 0, el: 0, offX: 0, offY: 0 }) as (keyof Channels)[];
const ANGLE_LIKE = new Set<keyof Channels>(['az', 'el', 'offX', 'offY', 'roll']);

interface PreparedKey {
  p: number;
  v: Channels;
  m: Channels;
  logD: number;
  logDm: number;
}

function prepareKeys(): PreparedKey[] {
  const keys = RAW_KEYS.map((raw) => {
    const v = { ...DEFAULTS, ...raw.v } as Channels;
    return { p: raw.p, v, logD: Math.log(Math.max(5, v.D)) } as PreparedKey & { logDm?: number };
  });
  const n = keys.length;
  for (let i = 0; i < n; i++) {
    const key = keys[i] as PreparedKey & { logDm?: number };
    const m = {} as Channels;
    for (const ch of CHANNEL_KEYS) m[ch] = 0;
    if (i === 0) {
      const dp = keys[1].p - keys[0].p;
      for (const ch of CHANNEL_KEYS) m[ch] = (keys[1].v[ch] - keys[0].v[ch]) / dp;
      key.logDm = (keys[1].logD - keys[0].logD) / dp;
    } else if (i === n - 1) {
      const dp = keys[n - 1].p - keys[n - 2].p;
      for (const ch of CHANNEL_KEYS) m[ch] = (keys[n - 1].v[ch] - keys[n - 2].v[ch]) / dp;
      key.logDm = (keys[n - 1].logD - keys[n - 2].logD) / dp;
    } else {
      const dp = keys[i + 1].p - keys[i - 1].p;
      for (const ch of CHANNEL_KEYS) {
        const slope = (keys[i + 1].v[ch] - keys[i - 1].v[ch]) / dp;
        m[ch] = slope;
      }
      key.logDm = (keys[i + 1].logD - keys[i - 1].logD) / dp;
    }
    key.m = m;
  }
  return keys;
}

const PREPARED = prepareKeys();

function hermite(v0: number, v1: number, m0: number, m1: number, dt: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * v0 +
    (t3 - 2 * t2 + t) * dt * m0 +
    (-2 * t3 + 3 * t2) * v1 +
    (t3 - t2) * dt * m1
  );
}

export function sampleChannels(progress: number): Channels {
  const p = Math.min(1, Math.max(0, progress));
  const n = PREPARED.length;
  let i = 0;
  while (i < n - 2 && p > PREPARED[i + 1].p) i++;
  const a = PREPARED[i] as PreparedKey & { logDm: number };
  const b = PREPARED[i + 1] as PreparedKey & { logDm: number };
  const dt = b.p - a.p;
  const t = Math.min(1, Math.max(0, (p - a.p) / dt));
  const out = {} as Channels;
  for (const ch of CHANNEL_KEYS) {
    if (ch === 'D') continue;
    let val = hermite(a.v[ch], b.v[ch], a.m[ch], b.m[ch], dt, t);
    if (!ANGLE_LIKE.has(ch)) {
      const lo = Math.min(a.v[ch], b.v[ch]);
      const hi = Math.max(a.v[ch], b.v[ch]);
      val = Math.min(hi, Math.max(lo, val));
    }
    out[ch] = val;
  }
  const logD = hermite(a.logD, b.logD, a.logDm, b.logDm, dt, t);
  out.D = Math.exp(logD);
  return out;
}

/* ------------------------------------------------------------------ */
/*  Камера                                                              */
/* ------------------------------------------------------------------ */

export type Vec3 = [number, number, number];

export interface CameraState {
  pos: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  fov: number;
  tanHalf: number;
  aspect: number;
  roll: number;
  /** Экранные координаты центра чёрной дыры (NDC, y вверх). */
  bhNdcX: number;
  bhNdcY: number;
  /** Радиус тени в единицах NDC по вертикали. */
  shadowR: number;
  /** Радиус тени в пикселях (заполняется после вычисления). */
  shadowPx: number;
  D: number;
  az: number;
  el: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export const DEG = Math.PI / 180;
export const BC_CRITICAL = 3 * Math.sqrt(3) / 2; // 2.598… Rs

function sphericalPosition(D: number, azDeg: number, elDeg: number): Vec3 {
  const az = azDeg * DEG;
  const el = elDeg * DEG;
  const ce = Math.cos(el);
  return [D * ce * Math.sin(az), D * Math.sin(el), D * ce * Math.cos(az)];
}

function frameFor(position: Vec3, rollDeg: number): { right: Vec3; up: Vec3; fwd: Vec3; toBH: Vec3 } {
  const toBH = normalize(mul(position, -1));
  const worldUp: Vec3 = [0, 1, 0];
  let r0 = cross(toBH, worldUp);
  if (dot(r0, r0) < 1e-6) r0 = [1, 0, 0];
  r0 = normalize(r0);
  const u0 = cross(r0, toBH);
  const roll = rollDeg * DEG;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return {
    toBH,
    right: normalize(add(mul(r0, c), mul(u0, s))),
    up: normalize(add(mul(r0, -s), mul(u0, c))),
    fwd: toBH,
  };
}

/**
 * Направление на галактику в мировой системе: берётся из стартового кадра.
 * Важно: камера в главе 1 смотрит немного мимо ЧД, поэтому луч для NDC
 * строится через реальную off-axis камеру, а не через направление на центр.
 */
function buildGalaxy(): { dir: Vec3; right: Vec3; up: Vec3 } {
  const hero = computeCamera({
    progress: 0,
    mouseX: 0,
    mouseY: 0,
    time: 0,
    aspect: 16 / 9,
    pixelHeight: 1080,
    reducedMotion: true,
  }).camera;
  const nx = 0.53;
  const ny = 0.44;
  const dir = normalize(
    add(hero.fwd, add(mul(hero.right, nx * hero.aspect * hero.tanHalf), mul(hero.up, ny * hero.tanHalf))),
  );
  // Ортонормированный касательный базис в точке galDir + поворот в плоскости
  // самой галактики (иначе гномоническая проекция в шейдере «уедет»).
  const gr0 = normalize(cross(dir, [0, 1, 0]));
  const gu0 = normalize(cross(gr0, dir));
  const tilt = 28 * DEG;
  const c = Math.cos(tilt);
  const sn = Math.sin(tilt);
  return {
    dir,
    right: normalize(add(mul(gr0, c), mul(gu0, sn))),
    up: normalize(add(mul(gr0, -sn), mul(gu0, c))),
  };
}

export const GALAXY = buildGalaxy();

/**
 * Вторая далёкая галактика, выстроенная точно за чёрной дырой в момент p = EIN_PROGRESS
 * (начало главы «Открытие»). Её свет линзируется в кольцо Эйнштейна и тангенциальные дуги.
 * При смещении камеры от этой точки кольцо распадается на дуги — как в реальной линзе.
 */
export const EIN_PROGRESS = 0.352;

function buildEinGalaxy(): { dir: Vec3; right: Vec3; up: Vec3; size: number } {
  const cam = computeCamera({
    progress: EIN_PROGRESS,
    mouseX: 0,
    mouseY: 0,
    time: 0,
    aspect: 16 / 9,
    pixelHeight: 1080,
    reducedMotion: true,
  }).camera;
  // Направление от дыры «за камеру»: источник строго на оптической оси наблюдателя.
  const dir = normalize(mul(cam.pos, -1));
  const gr0 = normalize(cross(dir, [0, 1, 0]));
  const gu0 = normalize(cross(gr0, dir));
  const tilt = 22 * DEG;
  const c = Math.cos(tilt);
  const sn = Math.sin(tilt);
  return {
    dir,
    right: normalize(add(mul(gr0, c), mul(gu0, sn))),
    up: normalize(add(mul(gr0, -sn), mul(gu0, c))),
    size: 0.05,
  };
}

export const EIN_GALAXY = buildEinGalaxy();

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export interface CameraInputs {
  progress: number;
  mouseX: number;
  mouseY: number;
  time: number;
  aspect: number;
  pixelHeight: number;
  reducedMotion: boolean;
}

export function computeCamera(inp: CameraInputs, channelsOverride?: Channels): { camera: CameraState; s: Channels } {
  const s = channelsOverride ?? sampleChannels(inp.progress);
  const aspect = inp.aspect;
  const isPortrait = aspect < 0.82;
  const isNarrow = aspect < 1.25;

  // Портретная компоновка: на узком экране отодвигаем камеру и поднимаем
  // дыру в верхнюю часть кадра, чтобы целиком помещалось «око» линзирования,
  // а текст оставался на тёмной нижней трети. В главе 01 — наоборот,
  // маленький источник уходит под заголовок.
  const heroMix = 1 - smoothstep(0.085, 0.158, inp.progress);
  let D = s.D;
  let offX = s.offX;
  let offY = s.offY;
  if (isPortrait) {
    D = s.D * (1.26 + 0.36 * (1 - heroMix));
    offX = s.offX * 0.18;
    offY = (s.offY + 0.18) * (1 - heroMix) + -0.3 * heroMix;
  } else if (isNarrow) {
    D = s.D * 1.1;
    offX = s.offX * 0.82;
    offY = s.offY + 0.055;
  }

  const basePos = sphericalPosition(D, s.az, s.el);
  const f0 = frameFor(basePos, 0);
  const r0 = normalize(cross(f0.toBH, [0, 1, 0]));
  const u0 = cross(r0, f0.toBH);

  const par = s.par;
  const mx = inp.mouseX;
  const my = inp.mouseY;
  const drift = inp.reducedMotion ? 0 : 1;

  // Лёгкий параллакс: камера чуть смещается и «смотрит» в сторону курсора.
  // Важно: это позиция, а не направление — радиус должен оставаться равным D.
  const pos = add(
    basePos,
    add(
      mul(r0, D * 0.0085 * mx * par),
      mul(u0, D * 0.0055 * my * par + D * 0.0008 * drift * Math.sin(inp.time * 0.21)),
    ),
  );
  const toBH = normalize(mul(pos, -1));
  const rBase = normalize(cross(toBH, [0, 1, 0]));
  const uBase = cross(rBase, toBH);

  // «Живая» камера: микродрожание и дыхание FOV в главах полёта и гравитации.
  const shake = s.shake * drift;
  const shYaw = shake * (Math.sin(inp.time * 1.7 + 0.3) * 0.0020 + Math.sin(inp.time * 3.1 + 1.9) * 0.0011 + Math.sin(inp.time * 5.3) * 0.0006);
  const shPitch = shake * (Math.sin(inp.time * 2.1 + 1.1) * 0.0017 + Math.sin(inp.time * 4.3 + 0.2) * 0.0009);
  const fovNow = s.fov + shake * Math.sin(inp.time * 0.9 + 0.4) * 0.4;
  const tanH = Math.tan((fovNow * DEG) / 2);
  const lookYaw =
    offX * aspect * tanH +
    mx * 0.032 * par +
    drift * (Math.sin(inp.time * 0.07 + 0.4) * 0.0032 + Math.sin(inp.time * 0.031) * 0.0014) * par +
    shYaw;
  const lookPitch =
    offY * tanH +
    my * 0.024 * par +
    drift * (Math.cos(inp.time * 0.06) * 0.0026 + Math.sin(inp.time * 0.027 + 1.2) * 0.0012) * par +
    shPitch;

  const fwd = normalize(add(toBH, add(mul(rBase, -lookYaw), mul(uBase, -lookPitch))));
  const rightBase = normalize(cross(fwd, uBase));
  const upBase = cross(rightBase, fwd);
  const rollDeg = s.roll + shake * Math.sin(inp.time * 1.3 + 0.5) * 0.4;
  const roll = rollDeg * DEG;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const right = normalize(add(mul(rightBase, cr), mul(upBase, sr)));
  const up = normalize(add(mul(rightBase, -sr), mul(upBase, cr)));

  // Куда реально проецируется центр ЧД (с учётом параллакса и наклона).
  const z = Math.max(0.02, dot(toBH, fwd));
  const bhNdcX = dot(toBH, right) / (z * tanH * aspect);
  const bhNdcY = dot(toBH, up) / (z * tanH);

  const sinAlpha = Math.min(0.985, (BC_CRITICAL * Math.sqrt(Math.max(0, 1 - 1 / D))) / D);
  const shadowR = Math.tan(Math.asin(sinAlpha)) / tanH;
  const shadowPx = shadowR * inp.pixelHeight * 0.5;

  const camera: CameraState = {
    pos,
    right,
    up,
    fwd,
    fov: fovNow,
    tanHalf: tanH,
    aspect,
    roll: rollDeg,
    bhNdcX,
    bhNdcY,
    shadowR,
    shadowPx,
    D,
    az: ((s.az % 360) + 360) % 360,
    el: s.el,
  };
  return { camera, s };
}

/* ------------------------------------------------------------------ */
/*  Обсерватория: свободный облёт дыры                                  */
/* ------------------------------------------------------------------ */

export interface ObservatoryState {
  az: number;
  el: number;
  dist: number;
  disk: number;
  doppler: number;
  jet: number;
  timeScale: number;
  grid: boolean;
  flat: boolean;
  rings: boolean;
  orbit: boolean;
}

export const OBS_LIMITS = {
  el: [-25, 82] as [number, number],
  dist: [4.2, 22] as [number, number],
  disk: [0.55, 1.65] as [number, number],
  doppler: [0, 1.3] as [number, number],
  jet: [0, 1.6] as [number, number],
  timeScale: [0, 2.5] as [number, number],
};

export const OBS_DEFAULTS: ObservatoryState = {
  az: 198,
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

export const OBS_PRESETS: Array<{ id: string; label: string; patch: Partial<ObservatoryState> }> = [
  { id: 'edge', label: 'Ребром', patch: { el: 4.5, dist: 9.6, grid: false, flat: false, rings: false } },
  { id: 'face', label: 'Сверху', patch: { el: 68, dist: 11.5, grid: false, flat: false, rings: false } },
  { id: 'lens', label: 'Линза', patch: { el: 11, dist: 14.5, grid: true, flat: false, rings: false } },
  { id: 'rings', label: 'Кольца', patch: { el: 9, dist: 15.5, grid: false, flat: false, rings: true } },
];

export type ObservatoryLive = Pick<ObservatoryState, 'az' | 'el' | 'dist'>;

/** Камера обсерватории: дыра смещена влево (панель управления справа) или вверх на мобильных. */
export function computeObservatoryCamera(
  obs: ObservatoryLive,
  aspect: number,
  pixelHeight: number,
  time: number,
  reducedMotion: boolean,
): CameraState {
  const portrait = aspect < 0.82;
  const narrow = aspect < 1.25;
  const dist = obs.dist * (portrait ? 1.22 : 1.0);
  const fov = portrait ? 56 : narrow ? 48 : 46;
  const offX = portrait ? 0.0 : narrow ? -0.12 : -0.165;
  const offY = portrait ? 0.2 : 0.0;

  const pos = sphericalPosition(dist, obs.az, obs.el);
  const toBH = normalize(mul(pos, -1));
  const rBase = normalize(cross(toBH, [0, 1, 0]));
  const uBase = cross(rBase, toBH);
  const tanH = Math.tan((fov * DEG) / 2);
  const drift = reducedMotion ? 0 : 1;
  const swayX = drift * Math.sin(time * 0.11) * 0.004;
  const swayY = drift * Math.cos(time * 0.09 + 0.8) * 0.003;
  const lookYaw = offX * aspect * tanH + swayX;
  const lookPitch = offY * tanH + swayY;
  const fwd = normalize(add(toBH, add(mul(rBase, -lookYaw), mul(uBase, -lookPitch))));
  const right = normalize(cross(fwd, uBase));
  const up = cross(right, fwd);
  const z = Math.max(0.02, dot(toBH, fwd));
  const sinAlpha = Math.min(0.985, (BC_CRITICAL * Math.sqrt(Math.max(0, 1 - 1 / dist))) / dist);
  const shadowR = Math.tan(Math.asin(sinAlpha)) / tanH;
  return {
    pos,
    right,
    up,
    fwd,
    fov,
    tanHalf: tanH,
    aspect,
    roll: 0,
    bhNdcX: dot(toBH, right) / (z * tanH * aspect),
    bhNdcY: dot(toBH, up) / (z * tanH),
    shadowR,
    shadowPx: shadowR * pixelHeight * 0.5,
    D: dist,
    az: ((obs.az % 360) + 360) % 360,
    el: obs.el,
  };
}

export function computeProjectionNdc(cam: CameraState, dir: Vec3): [number, number] {
  const z = Math.max(0.02, dot(dir, cam.fwd));
  return [dot(dir, cam.right) / (z * cam.tanHalf * cam.aspect), dot(dir, cam.up) / (z * cam.tanHalf)];
}

/* ------------------------------------------------------------------ */
/*  Живое состояние                                                     */
/* ------------------------------------------------------------------ */

export interface GpuInfo {
  /** Строка UNMASKED_RENDERER_WEBGL (или RENDERER). */
  renderer: string;
  /** Короткое человекочитаемое имя для интерфейса. */
  short: string;
  /** Встроенная графика (Intel и т.п.) — авто-режим стартует с облегчённого профиля. */
  integrated: boolean;
  /** Программный рендерер (SwiftShader и подобные). */
  software: boolean;
}

export interface PerfState {
  fps: number;
  frameMs: number;
  avgMs: number;
  gpuMs: number;
  scale: number;
  dpr: number;
  bufferW: number;
  bufferH: number;
  steps: number;
  dust: number;
  effectiveTier: EffectiveTier;
  guard: boolean;
  paused30: boolean;
}

export interface QualityState {
  mode: QualityMode;
  effective: EffectiveTier;
  preset: QualityPreset;
  scale: number;
}

export interface JourneyLive {
  time: number;
  progress: number;
  velocity: number;
  mouseX: number;
  mouseY: number;
  mouseTX: number;
  mouseTY: number;
  camera: CameraState;
  channels: Channels;
  reducedMotion: boolean;
  quality: QualityState;
  perf: PerfState;
  gpu: GpuInfo;
  /** Режим сцены: основное путешествие или свободная обсерватория после финала. */
  mode: 'journey' | 'observatory';
  /** Целевые параметры обсерватории (меняются ползунками и перетаскиванием). */
  obs: ObservatoryState;
  /** Сглаженные углы/дистанция камеры обсерватории. */
  obsLive: ObservatoryLive;
  /** Время последнего взаимодействия с обсерваторией (для автоповорота). */
  obsTouch: number;
  /** Подсветка выноски в главе 4: 0 — нет, 1 — кольцо, 2 — диск, 3 — тень. */
  highlight: number;
  /** Микродрожание/тряска не мешает измерению — просто поле для UI. */
  renderDpr: number;
  firstFrame: boolean;
  eco: boolean;
  force30Until: number;
  guardUntil: number;
  lastInteraction: number;
  viewportW: number;
  viewportH: number;
  aspect: number;
  deviceDpr: number;
  mobile: boolean;
  renderCount: number;
}

let gpuCache: GpuInfo | null = null;

function shortenGpuName(renderer: string): string {
  let s = renderer
    .replace(/^ANGLE \([^,]+,?\s*/, '')
    .replace(/\)\s*$/, '')
    .replace(/Direct3D\d+.*$/i, '')
    .replace(/\((R|TM)\)/gi, '')
    .replace(/\(0x[0-9a-f]+\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > 44) s = s.slice(0, 43).trimEnd() + '…';
  return s || renderer;
}

/** Один раз определяет видеокарту, на которой реально работает WebGL2 в этом браузере. */
export function getGpuInfo(): GpuInfo {
  if (gpuCache) return gpuCache;
  const fallback: GpuInfo = { renderer: 'unknown', short: 'не определена', integrated: false, software: false };
  if (typeof document === 'undefined') return fallback;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) {
      gpuCache = fallback;
      return gpuCache;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const vendor = String(dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
    const lower = `${renderer} ${vendor}`.toLowerCase();
    const software = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(lower);
    // Intel в ноутбуках — встроенная графика. NVIDIA/AMD считаем дискретными,
    // Apple Silicon и прочие — по умолчанию «сбалансированный» профиль.
    const integrated = software || /intel/.test(lower);
    gpuCache = {
      renderer,
      short: software ? 'программный рендерер' : shortenGpuName(renderer),
      integrated,
      software,
    };
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
  } catch {
    gpuCache = fallback;
  }
  return gpuCache;
}

function isMobileClient(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (coarse && Math.min(screen.width, screen.height) < 820);
}

/**
 * Какой профиль использовать. В авто-режиме встроенная графика (Intel) и мобильные
 * устройства сразу получают облегчённый «экономичный» профиль, дискретные GPU — «сбалансированный».
 */
export function resolveTier(mode: QualityMode, gpu: GpuInfo = getGpuInfo(), mobile: boolean = isMobileClient()): EffectiveTier {
  if (mode !== 'auto') return mode;
  if (mobile || gpu.integrated) return 'eco';
  return 'balanced';
}

/** Совместимость: стартовый профиль авто-режима. */
export function detectInitialTier(): EffectiveTier {
  return resolveTier('auto');
}

/** Стартовый масштаб внутреннего разрешения. */
export function startScaleFor(tier: EffectiveTier, mode: QualityMode, gpu: GpuInfo, mobile: boolean): number {
  const preset = QUALITY_PRESETS[tier];
  if (mode !== 'auto') return preset.startScale;
  if (tier === 'eco') {
    if (mobile) return 0.9;
    return gpu.software ? 0.45 : 0.6;
  }
  if (tier === 'balanced') return 0.94;
  return preset.startScale;
}

const initGpu = getGpuInfo();
const initMobile = isMobileClient();
const initTier = resolveTier('auto', initGpu, initMobile);
const initPreset = QUALITY_PRESETS[initTier];
const initScale = startScaleFor(initTier, 'auto', initGpu, initMobile);
const initChannels = sampleChannels(0);
const initCamera = computeCamera(
  {
    progress: 0,
    mouseX: 0,
    mouseY: 0,
    time: 0,
    aspect: 16 / 9,
    pixelHeight: 1080,
    reducedMotion: false,
  },
  initChannels,
).camera;

export const journey = {
  /** Целевой прогресс, который пишет ScrollTrigger. */
  targetProgress: 0,
  /** Отладочный/программный переход (используется в тестах и кнопке «Повторить»). */
  debugGoTo: (p: number) => {
    const clamped = Math.min(1, Math.max(0, p));
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, clamped * max);
    journey.targetProgress = clamped;
    journey.live.progress = clamped;
    journey.live.velocity = 0;
    journey.live.lastInteraction = performance.now();
    journey.live.eco = false;
    journey.live.force30Until = 0;
  },
  live: {
    time: 0,
    progress: 0,
    velocity: 0,
    mouseX: 0,
    mouseY: 0,
    mouseTX: 0,
    mouseTY: 0,
    camera: initCamera,
    channels: initChannels,
    reducedMotion: false,
    quality: { mode: 'auto', effective: initTier, preset: initPreset, scale: initScale },
    perf: {
      fps: 60,
      frameMs: 16.7,
      avgMs: 16.7,
      gpuMs: -1,
      scale: initScale,
      dpr: 1,
      bufferW: 1920,
      bufferH: 1080,
      steps: initPreset.steps,
      dust: initPreset.dust,
      effectiveTier: initTier,
      guard: false,
      paused30: false,
    },
    gpu: initGpu,
    mode: 'journey',
    obs: { ...OBS_DEFAULTS },
    obsLive: { az: OBS_DEFAULTS.az, el: OBS_DEFAULTS.el, dist: OBS_DEFAULTS.dist },
    obsTouch: 0,
    highlight: 0,
    renderDpr: 1,
    firstFrame: false,
    eco: false,
    force30Until: 0,
    guardUntil: 0,
    lastInteraction: typeof performance !== 'undefined' ? performance.now() : 0,
    viewportW: 1920,
    viewportH: 1080,
    aspect: 16 / 9,
    deviceDpr: 1,
    mobile: initMobile,
    renderCount: 0,
  } as JourneyLive,
  markInteraction() {
    const now = performance.now();
    journey.live.lastInteraction = now;
    journey.live.force30Until = 0;
    journey.live.guardUntil = 0;
  },
  snapshot() {
    const l = journey.live;
    const c = l.camera;
    return {
      progress: l.progress,
      target: journey.targetProgress,
      velocity: l.velocity,
      lastInteraction: l.lastInteraction,
      idleFor: typeof performance !== 'undefined' ? performance.now() - l.lastInteraction : 0,
      chapter: chapterIndexFor(l.progress),
      distance: c.D,
      azimuth: c.az,
      elevation: c.el,
      shadowR: c.shadowR,
      bhNdcX: c.bhNdcX,
      bhNdcY: c.bhNdcY,
      fps: l.perf.fps,
      avgMs: l.perf.avgMs,
      gpuMs: l.perf.gpuMs,
      scale: l.quality.scale,
      dpr: l.renderDpr,
      bufferW: l.perf.bufferW,
      bufferH: l.perf.bufferH,
      effectiveTier: l.quality.effective,
      mode: l.quality.mode,
      steps: l.perf.steps,
      dust: l.perf.dust,
      eco: l.eco,
      paused30: l.perf.paused30,
      guard: l.perf.guard,
      reducedMotion: l.reducedMotion,
      renderCount: l.renderCount,
      viewportW: l.viewportW,
      viewportH: l.viewportH,
      mobile: l.mobile,
      gpu: l.gpu.short,
      integrated: l.gpu.integrated,
      software: l.gpu.software,
      scene: l.mode,
      highlight: l.highlight,
      obs: {
        az: l.obs.az,
        el: l.obs.el,
        dist: l.obs.dist,
        disk: l.obs.disk,
        doppler: l.obs.doppler,
        jet: l.obs.jet,
        timeScale: l.obs.timeScale,
        grid: l.obs.grid,
        flat: l.obs.flat,
        rings: l.obs.rings,
        orbit: l.obs.orbit,
      },
    };
  },
};

/** Установить параметры обсерватории (с валидацией диапазонов). */
export function setObservatory(patch: Partial<ObservatoryState>, touch = true): void {
  const o = journey.live.obs;
  if (patch.az !== undefined) o.az = patch.az;
  if (patch.el !== undefined) o.el = Math.min(OBS_LIMITS.el[1], Math.max(OBS_LIMITS.el[0], patch.el));
  if (patch.dist !== undefined) o.dist = Math.min(OBS_LIMITS.dist[1], Math.max(OBS_LIMITS.dist[0], patch.dist));
  if (patch.disk !== undefined) o.disk = Math.min(OBS_LIMITS.disk[1], Math.max(OBS_LIMITS.disk[0], patch.disk));
  if (patch.doppler !== undefined) o.doppler = Math.min(OBS_LIMITS.doppler[1], Math.max(OBS_LIMITS.doppler[0], patch.doppler));
  if (patch.jet !== undefined) o.jet = Math.min(OBS_LIMITS.jet[1], Math.max(OBS_LIMITS.jet[0], patch.jet));
  if (patch.timeScale !== undefined) o.timeScale = Math.min(OBS_LIMITS.timeScale[1], Math.max(OBS_LIMITS.timeScale[0], patch.timeScale));
  if (patch.grid !== undefined) o.grid = patch.grid;
  if (patch.flat !== undefined) o.flat = patch.flat;
  if (patch.rings !== undefined) o.rings = patch.rings;
  if (patch.orbit !== undefined) o.orbit = patch.orbit;
  if (touch) journey.live.obsTouch = performance.now();
}

export function envelopeFor(win: SceneWindow, p: number): { alpha: number; enter: number; exit: number; y: number } {
  const enter = win.enter[0] === win.enter[1] ? (p >= win.enter[0] ? 1 : 0) : smoothstep(win.enter[0], win.enter[1], p);
  const exit = win.exit ? 1 - smoothstep(win.exit[0], win.exit[1], p) : 1;
  const outT = win.exit ? smoothstep(win.exit[0], win.exit[1], p) : 0;
  return { alpha: enter * exit, enter, exit, y: (1 - enter) * 34 - outT * 26 };
}

/** Публичный доступ к формулам для интерфейса и тестов. */
export const telemetry = {
  orbitalSpeed: (D: number) => Math.sqrt(0.5 / Math.max(1.0001, D)),
  timeRate: (D: number) => Math.sqrt(Math.max(0, 1 - 1 / Math.max(1.0001, D))),
};

declare global {
  interface Window {
    __EH__?: {
      snapshot: () => ReturnType<typeof journey.snapshot>;
      goTo: (p: number) => void;
      markInteraction: () => void;
      frames: () => number;
      openObservatory: (init?: Partial<ObservatoryState>) => void;
      closeObservatory: () => void;
      setObs: (patch: Partial<ObservatoryState>) => void;
      startFilm: () => void;
      stopFilm: () => void;
    };
  }
}
