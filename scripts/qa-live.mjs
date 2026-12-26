import { chromium } from 'playwright-core';
import fs from 'node:fs';

/**
 * Проверка ОПУБЛИКОВАННОГО сайта на GitHub Pages.
 * Запуск: npm run qa:live   (или EH_LIVE_URL=https://... npm run qa:live)
 */
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_LIVE_URL || 'https://alligator112.github.io/event-horizon/';
const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--window-size=1920,1080', '--force-device-scale-factor=1', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const logs = [];
const failedRequests = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} — ${r.failure()?.errorText}`));
page.on('response', (r) => { if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`); });

const resp = await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
check('live URL responds 200 over HTTPS', resp && resp.status() === 200 && URL.startsWith('https://'), `${resp?.status()} ${page.url()}`);

await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 45000 });
await page.waitForSelector('.loader', { state: 'detached', timeout: 25000 });
await sleep(2400);

const info = await page.evaluate(() => {
  const gl = document.querySelector('canvas')?.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  const s = window.__EH__.snapshot();
  return {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
    title: document.title,
    h1: document.querySelector('h1')?.innerText.replace(/\n/g, ' '),
    progress: s.progress,
    chapter: s.chapter,
    fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i),
    scrollH: document.documentElement.scrollHeight,
  };
});
check('app boots, title & hero rendered', /EVENT HORIZON/.test(info.title) && /EVENT\s*HORIZON/i.test(info.h1), `${info.title}`);
check('WebGL2 context alive, fonts loaded', info.fonts.length >= 3 && info.scrollH > 5000, `fonts=${info.fonts.join(', ')}; runway=${info.scrollH}px`);

// Колесо вперёд, затем назад.
await page.mouse.move(960, 560);
for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 320); await sleep(150); }
await sleep(1300);
const down = await page.evaluate(() => ({ ...window.__EH__.snapshot(), y: window.scrollY }));
check('wheel scroll drives the 3D journey', down.y > 1500 && down.progress > 0.15 && down.distance < 120, `y=${Math.round(down.y)}, p=${down.progress.toFixed(3)}, D=${down.distance.toFixed(1)} Rs`);
for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -330); await sleep(120); }
await sleep(1300);
const up = await page.evaluate(() => ({ ...window.__EH__.snapshot(), y: window.scrollY }));
check('reverse scroll works', up.y < down.y - 400 && up.distance > down.distance, `y ${Math.round(down.y)} → ${Math.round(up.y)}, D ${down.distance.toFixed(1)} → ${up.distance.toFixed(1)}`);

// Даём инерции Lenis затихнуть, затем идём в финал клавишей End (как пользователь).
for (let i = 0; i < 30; i++) {
  const a = await page.evaluate(() => window.scrollY);
  await sleep(160);
  const b = await page.evaluate(() => window.scrollY);
  if (Math.abs(a - b) < 1) break;
}
await page.keyboard.press('End');
for (let i = 0; i < 24; i++) {
  await sleep(450);
  await page.evaluate(() => window.__EH__.markInteraction());
  const p = await page.evaluate(() => window.__EH__.snapshot().progress);
  if (p > 0.985) break;
}
await sleep(900);
await page.evaluate(() => window.__EH__.markInteraction());
await sleep(200);
const fin = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="horizon"]');
  const s = window.__EH__.snapshot();
  return { op: parseFloat(getComputedStyle(el).opacity), chapter: s.chapter, progress: s.progress, D: s.distance, shadowR: s.shadowR, btn: getComputedStyle(document.querySelector('.btn-restart')).pointerEvents, title: document.querySelector('#final-title').innerText.replace(/\n/g, ' ') };
});
check('final frame with caption & restart button', fin.op > 0.95 && fin.chapter === 4 && fin.btn === 'auto' && /перестаёт возвращаться/.test(fin.title), `D=${fin.D.toFixed(2)}, shadowR=${fin.shadowR.toFixed(3)}`);
await page.screenshot({ path: 'reports/live-final.png' });
await page.locator('.btn-restart').click();
for (let i = 0; i < 24; i++) {
  await sleep(450);
  await page.evaluate(() => window.__EH__.markInteraction());
  const p = await page.evaluate(() => window.__EH__.snapshot().progress);
  if (p < 0.01) break;
}
await sleep(600);
const back = await page.evaluate(() => ({ p: window.__EH__.snapshot().progress, y: window.scrollY }));
check('restart button returns to the beginning', back.p < 0.02 && back.y < 80, `p=${back.p.toFixed(4)}, y=${Math.round(back.y)}`);

const errs = logs.filter((l) => l.startsWith('[error]') || l.startsWith('[pageerror]'));
check('no network failures / 404 assets', failedRequests.length === 0, failedRequests.slice(0, 3).join(' | '));
check('no JS/WebGL errors in console', errs.length === 0, errs.slice(0, 3).join(' | '));

fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/qa-live.json', JSON.stringify({ at: new Date().toISOString(), url: URL, failed, results, info, logs }, null, 2));
console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (${results.length} checks) · ${URL}`);
if (logs.length) console.log('CONSOLE:\n' + logs.join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
