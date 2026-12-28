// Генерация PWA-иконок из фирменного знака (орбита + горизонт).
// Запуск: node scripts/make-icons.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const outDir = path.resolve('public/icons');
fs.mkdirSync(outDir, { recursive: true });

const MARK = `
<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="16" cy="16" r="5.2" stroke="#f6e2ca" stroke-width="1.05"/>
  <ellipse cx="16" cy="16" rx="13.2" ry="4.6" transform="rotate(-24 16 16)" stroke="#f0b67d" stroke-width="1.05"/>
  <circle cx="16" cy="16" r="1.9" fill="#f6e2ca"/>
  <circle cx="27.2" cy="10.2" r="1.25" fill="#f0b67d"/>
</svg>`;

function html(size, padding, radius, maskable) {
  const inner = Math.round(size * (1 - padding * 2));
  const bg = maskable
    ? `radial-gradient(circle at 50% 60%, #1a2136 0%, #080b13 46%, #030408 100%)`
    : `radial-gradient(circle at 50% 62%, #1d2440 0%, #0a0d16 46%, #04050a 100%)`;
  return `<!doctype html><html><body style="margin:0;background:#030408">
  <div style="width:${size}px;height:${size}px;border-radius:${radius}px;overflow:hidden;position:relative;background:${bg};display:grid;place-items:center">
    <div style="position:absolute;inset:0;background:radial-gradient(ellipse 60% 28% at 50% 64%, rgba(240,150,80,.30), rgba(0,0,0,0) 70%)"></div>
    <div style="position:absolute;left:12%;right:12%;top:56%;height:1px;background:linear-gradient(90deg,rgba(240,182,125,0),rgba(246,212,174,.8),rgba(240,182,125,0))"></div>
    <div style="width:${inner}px;height:${inner}px;filter:drop-shadow(0 0 ${Math.round(size * 0.03)}px rgba(240,182,125,.35))">${MARK.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div>
  </div></body></html>`;
}

const targets = [
  { file: 'icon-192.png', size: 192, padding: 0.2, radius: 0.2, maskable: false, transparent: false },
  { file: 'icon-512.png', size: 512, padding: 0.2, radius: 0.2, maskable: false, transparent: false },
  { file: 'icon-512-maskable.png', size: 512, padding: 0.27, radius: 0, maskable: true, transparent: false },
  { file: 'apple-touch-icon.png', size: 180, padding: 0.2, radius: 0, maskable: true, transparent: false },
];

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
for (const t of targets) {
  const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
  await page.setContent(html(t.size, t.padding, Math.round(t.radius * t.size), t.maskable));
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(outDir, t.file), omitBackground: false, type: 'png' });
  await page.close();
  console.log('icon:', t.file);
}
await browser.close();
