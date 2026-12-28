import * as THREE from 'three';
import { STAR_COUNT, STAR_DATA_BASE64 } from './starCatalog';

/**
 * Звёздное небо по реальному каталогу HYG v4.1 (CC BY-SA 4.0).
 * Каталог (6681 звезда ярче 6.25m) один раз растеризуется в эквидистантную
 * текстуру-карту неба: RA → u, Dec → v. Шейдер вселенной сэмплирует её по
 * итоговому (изогнутому гравитацией) направлению луча, поэтому созвездия
 * линзируются и растягиваются вокруг чёрной дыры, как настоящий фон.
 */

type Stop = [number, [number, number, number]];
const STOPS: Stop[] = [
  [-0.4, [0.56, 0.69, 1.0]],
  [0.0, [0.78, 0.86, 1.0]],
  [0.45, [1.0, 0.97, 0.92]],
  [0.95, [1.0, 0.87, 0.70]],
  [1.6, [1.0, 0.72, 0.52]],
  [2.6, [1.0, 0.55, 0.41]],
];

function starColor(ci: number): [number, number, number] {
  if (ci <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    if (ci <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1];
      const [b, cb] = STOPS[i];
      const t = (ci - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Строит RGBA-текстуру звёздного неба (2048×1024 на ПК, 1024×512 на мобильных). */
export function buildStarMap(lowRes: boolean): THREE.DataTexture {
  const W = lowRes ? 1024 : 2048;
  const H = W / 2;
  const acc = new Float32Array(W * H * 3);
  const raw = decodeBase64(STAR_DATA_BASE64);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const sigma = lowRes ? 0.74 : 0.62;
  const rad = Math.ceil(sigma * 3.4);
  const inv2s2 = 1 / (2 * sigma * sigma);
  const wrap = (x: number, m: number) => ((x % m) + m) % m;

  for (let i = 0; i < STAR_COUNT; i++) {
    const o = i * 6;
    const raH = (dv.getUint16(o, true) / 65535) * 24;
    const dec = (dv.getUint16(o + 2, true) / 65535) * 180 - 90;
    const mag = (dv.getUint8(o + 4) / 255) * 9 - 2;
    const ci = (dv.getUint8(o + 5) / 255) * 3.2 - 0.6;

    // Поток относительно Сириуса (m = −1.46); лёгкое сжатие динамики, чтобы
    // звёзды 5–6m оставались различимы рядом с яркими.
    const flux = Math.pow(Math.pow(10, -0.4 * (mag + 1.46)), 0.82);
    const [cr, cg, cb] = starColor(ci);

    const cx = (raH / 24) * W;
    const cy = ((dec + 90) / 180) * H;
    const ix = Math.round(cx);
    const iy = Math.round(cy);

    for (let dy = -rad; dy <= rad; dy++) {
      const y = iy + dy;
      if (y < 0 || y >= H) continue;
      const ddy = y + 0.5 - cy;
      for (let dx = -rad; dx <= rad; dx++) {
        const x = wrap(ix + dx, W);
        const ddx = x + 0.5 - cx;
        const w = Math.exp(-(ddx * ddx + ddy * ddy) * inv2s2) * flux;
        if (w < 0.0025) continue;
        const idx = (y * W + x) * 3;
        acc[idx] += cr * w;
        acc[idx + 1] += cg * w;
        acc[idx + 2] += cb * w;
      }
    }
  }

  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0, j = 0, k = 0; i < W * H; i++, j += 3, k += 4) {
    rgba[k] = Math.round(255 * Math.pow(Math.min(1, acc[j]), 1 / 2.2));
    rgba[k + 1] = Math.round(255 * Math.pow(Math.min(1, acc[j + 1]), 1 / 2.2));
    rgba[k + 2] = Math.round(255 * Math.pow(Math.min(1, acc[j + 2]), 1 / 2.2));
    rgba[k + 3] = 255;
  }

  const tex = new THREE.DataTexture(rgba, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
