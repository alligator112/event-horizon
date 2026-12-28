// Сборка компактного каталога ярких звёзд из HYG Database v4.1 (CC BY-SA 4.0).
// Запуск: node scripts/build-stars.mjs            (CSV скачается во временную папку)
//         HYG_CSV=path/to/hygdata_v41.csv node scripts/build-stars.mjs
// Результат: src/experience/starCatalog.ts — base64 из 6 байт на звезду:
//   RA (uint16 LE, 0..24 ч), Dec (uint16 LE, −90..+90°), mag (uint8, −2..+7), B−V (uint8, −0.6..+2.6).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SRC_URL = 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv';
const MAG_LIMIT = 6.25;
const csvPath = process.env.HYG_CSV || path.join(os.tmpdir(), 'hygdata_v41.csv');
const outPath = path.resolve('src/experience/starCatalog.ts');

if (!fs.existsSync(csvPath)) {
  console.log('Скачиваю HYG v4.1 CSV…');
  const res = await fetch(SRC_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status} при загрузке ${SRC_URL}`);
  fs.writeFileSync(csvPath, Buffer.from(await res.arrayBuffer()));
}
console.log('CSV:', csvPath, (fs.statSync(csvPath).size / 1e6).toFixed(1) + ' МБ');

// Простой CSV-парсер с поддержкой кавычек.
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const text = fs.readFileSync(csvPath, 'utf8');
const lines = text.split(/\r?\n/);
const header = parseCsvLine(lines[0]);
const col = (name) => header.indexOf(name);
const I = {
  id: col('id'),
  ra: col('ra'),
  dec: col('dec'),
  mag: col('mag'),
  ci: col('ci'),
  proper: col('proper'),
};
if (I.ra < 0 || I.dec < 0 || I.mag < 0) throw new Error('Не найдены колонки ra/dec/mag');

const rows = [];
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line) continue;
  const f = parseCsvLine(line);
  if (f[I.id] === '0') continue; // Солнце
  const ra = parseFloat(f[I.ra]);
  const dec = parseFloat(f[I.dec]);
  const mag = parseFloat(f[I.mag]);
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(mag)) continue;
  if (mag > MAG_LIMIT || mag < -2.5) continue;
  let ci = parseFloat(f[I.ci]);
  if (!Number.isFinite(ci)) ci = 0.55;
  rows.push({ ra, dec, mag, ci, name: f[I.proper] || '' });
}
rows.sort((a, b) => a.mag - b.mag);
console.log('Звёзд ярче', MAG_LIMIT, 'm:', rows.length, '| ярчайшие:', rows.slice(0, 6).map((r) => `${r.name || '—'} ${r.mag.toFixed(2)}`).join(', '));

const buf = Buffer.alloc(rows.length * 6);
for (let i = 0; i < rows.length; i++) {
  const s = rows[i];
  const raQ = Math.round((s.ra / 24) * 65535);
  const decQ = Math.round(((s.dec + 90) / 180) * 65535);
  const magQ = Math.round(((Math.min(7, Math.max(-2, s.mag)) + 2) / 9) * 255);
  const ciQ = Math.round(((Math.min(2.6, Math.max(-0.6, s.ci)) + 0.6) / 3.2) * 255);
  buf.writeUInt16LE(raQ, i * 6);
  buf.writeUInt16LE(decQ, i * 6 + 2);
  buf.writeUInt8(magQ, i * 6 + 4);
  buf.writeUInt8(ciQ, i * 6 + 5);
}

const b64 = buf.toString('base64');
const ts = `// ВНИМАНИЕ: файл сгенерирован scripts/build-stars.mjs — не редактируйте вручную.
//
// Данные: HYG Database v4.1 © David Nash / astronexus (https://github.com/astronexus/HYG-Database),
// лицензия CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).
// Производная компактная выборка ярких звёзд (mag ≤ ${MAG_LIMIT}) распространяется под той же лицензией CC BY-SA 4.0.
// Формат: 6 байт на звезду — RA uint16 (часы/24), Dec uint16 ((deg+90)/180), mag uint8 ((mag+2)/9), B−V uint8 ((ci+0.6)/3.2).

export const STAR_COUNT = ${rows.length};
export const STAR_MAG_LIMIT = ${MAG_LIMIT};
export const STAR_DATA_BASE64 =
  '${b64}';
`;
fs.writeFileSync(outPath, ts);
console.log('Записано:', outPath, (ts.length / 1024).toFixed(1) + ' КБ. Условия лицензии — licenses/HYG-DATA.md');
