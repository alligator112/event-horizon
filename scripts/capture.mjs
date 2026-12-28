import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Финальная съёмка проекта: 1920×1080 (desktop) + 390×844 @2x (mobile) + обсерватория.
 * Запуск: node scripts/capture.mjs  (или EH_URL=http://127.0.0.1:4173/ node scripts/capture.mjs)
 */
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_URL || 'http://127.0.0.1:5173/';
const OUT = path.resolve('screenshots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOGS = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--force-device-scale-factor=1',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--force_high_performance_gpu',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
});

async function openPage(context) {
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') LOGS.push(`[error] ${m.text()}`);
  });
  page.on('pageerror', (e) => LOGS.push(`[pageerror] ${e.message}`));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
  await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
  await sleep(2400);
  return page;
}

async function wake(page) {
  await page.evaluate(() => window.__EH__.markInteraction());
}

async function waitFullRes(page) {
  for (let i = 0; i < 60; i++) {
    await wake(page);
    await sleep(400);
    const s = await page.evaluate(() => window.__EH__.snapshot());
    if (s.scale >= 0.995 && s.bufferW >= s.viewportW) return s;
  }
  return page.evaluate(() => window.__EH__.snapshot());
}

async function gotoStage(page, p, settle = 1900) {
  await wake(page);
  await page.evaluate((v) => window.__EH__.goTo(v), p);
  await wake(page);
  await sleep(settle);
  await wake(page);
  await sleep(140);
}

// ── Desktop 1920×1080 ────────────────────────────────────────────────
const desktopCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
{
  const p = await desktopCtx.newPage();
  await p.goto(URL, { waitUntil: 'load' });
  await sleep(260);
  await p.screenshot({ path: path.join(OUT, '00-loader.png') });
  await p.close();
}

const page = await openPage(desktopCtx);
const ready = await waitFullRes(page);
console.log('desktop full-res:', JSON.stringify({ scale: ready.scale, buffer: `${ready.bufferW}x${ready.bufferH}`, fps: Math.round(ready.fps), gpuMs: +ready.gpuMs.toFixed(2) }));

// Кольцо Эйнштейна (глава 03, без текста главы, чтобы не мешал заголовку кадра)
{
  const tag = await page.addStyleTag({ content: '.scene{display:none!important}' });
  await gotoStage(page, 0.352, 1700);
  await page.screenshot({ path: path.join(OUT, '13-einstein-ring.png') });
  await tag.evaluate((el) => el.remove());
}

const desktopShots = [
  ['01-signal.png', 0.0],
  ['02-flight.png', 0.215],
  ['03-revelation.png', 0.46],
  ['04-gravity.png', 0.675],
  ['05-event-horizon.png', 1.0],
];
for (const [name, p] of desktopShots) {
  await gotoStage(page, p, name === '05-event-horizon.png' ? 2150 : 1900);
  await page.screenshot({ path: path.join(OUT, name) });
  const s = await page.evaluate(() => window.__EH__.snapshot());
  console.log('shot', name, `p=${s.progress.toFixed(3)} D=${s.distance.toFixed(2)} buffer=${s.bufferW}x${s.bufferH} fps=${Math.round(s.fps)} gpu=${s.gpuMs.toFixed(1)}ms scale=${s.scale.toFixed(2)}`);
}

// Обсерватория: сетка + кольца (ракурс «Линза» с добавленными кольцами)
await page.locator('.btn-observe').click();
await sleep(1600);
await wake(page);
await page.locator('.obs-chip', { hasText: 'Линза' }).click();
await sleep(1500);
await page.locator('.obs-toggle', { hasText: 'Кольца' }).click();
await sleep(900);
await wake(page);
await page.screenshot({ path: path.join(OUT, '15-observatory-grid.png') });
// Плоское пространство для сравнения
await page.locator('.obs-toggle', { hasText: 'Кольца' }).click();
await page.locator('.obs-toggle', { hasText: 'Плоское пространство' }).click();
await sleep(800);
await wake(page);
await page.screenshot({ path: path.join(OUT, '16-observatory-flat.png') });
// Ракурс «Ребром» с кольцами
await page.locator('.obs-toggle', { hasText: 'Плоское пространство' }).click();
await page.locator('.obs-chip', { hasText: 'Ребром' }).click();
await sleep(1400);
await page.locator('.obs-toggle', { hasText: 'Кольца' }).click();
await sleep(800);
await wake(page);
await page.screenshot({ path: path.join(OUT, '17-observatory-rings.png') });
await page.locator('.obs-panel .panel__close').click();
await sleep(800);

// Выноска «Фотонное кольцо» в главе 04
await gotoStage(page, 0.67, 1800);
await page.locator('.anchor--callouts .callout__label').nth(1).click({ force: true });
await sleep(700);
await page.screenshot({ path: path.join(OUT, '18-callout-card.png') });
await page.keyboard.press('Escape');
await sleep(300);

// Досье поверх главы 03
await gotoStage(page, 0.46, 1500);
await page.locator('.ctl--info').click();
await page.waitForSelector('.drawer');
await sleep(900);
await page.screenshot({ path: path.join(OUT, '06-dossier.png') });
await page.keyboard.press('Escape');
await sleep(500);

// Панель качества поверх главы 02
await gotoStage(page, 0.215, 1600);
await page.locator('.ctl--quality').click();
await page.waitForSelector('.popover');
await sleep(1800);
await page.screenshot({ path: path.join(OUT, '07-quality.png') });
await page.keyboard.press('Escape');
await sleep(500);

// HUD производительности поверх главы 04
await gotoStage(page, 0.675, 1700);
await page.keyboard.press('h');
await sleep(1100);
await page.screenshot({ path: path.join(OUT, '08-hud.png') });
await page.keyboard.press('h');

// Полоса «фильма»
await wake(page);
await page.evaluate(() => window.__EH__.goTo(0));
await sleep(600);
await wake(page);
await page.locator('.hero__film').click();
await sleep(9500);
await wake(page);
await page.screenshot({ path: path.join(OUT, '19-film-mode.png') });
await page.mouse.wheel(0, 5);
await sleep(700);

await page.close();
await desktopCtx.close();

// ── Mobile 390×844 @2x ───────────────────────────────────────────────
const mobileCtx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
const m = await openPage(mobileCtx);
const mReady = await waitFullRes(m);
console.log('mobile full-res:', JSON.stringify({ scale: mReady.scale, buffer: `${mReady.bufferW}x${mReady.bufferH}`, tier: mReady.effectiveTier }));
const mobileShots = [
  ['09-mobile-signal.png', 0.0],
  ['10-mobile-flight.png', 0.215],
  ['11-mobile-revelation.png', 0.46],
  ['12-mobile-horizon.png', 1.0],
];
for (const [name, p] of mobileShots) {
  await gotoStage(m, p, name === '12-mobile-horizon.png' ? 2150 : 1900);
  await m.screenshot({ path: path.join(OUT, name) });
  const s = await m.evaluate(() => window.__EH__.snapshot());
  console.log('shot', name, `p=${s.progress.toFixed(3)} D=${s.distance.toFixed(2)} buffer=${s.bufferW}x${s.bufferH} fps=${Math.round(s.fps)} tier=${s.effectiveTier}`);
}
// Мобильная обсерватория
await m.locator('.btn-observe').tap();
await sleep(1700);
await m.evaluate(() => window.__EH__.markInteraction());
await m.screenshot({ path: path.join(OUT, '20-mobile-observatory.png') });
await m.locator('.obs-panel .panel__close').tap();
await sleep(500);
await m.close();
await mobileCtx.close();
await browser.close();

if (LOGS.length) {
  console.log('CONSOLE:\n' + LOGS.join('\n'));
  process.exitCode = 1;
} else {
  console.log('OK: screenshots saved to', OUT);
}
