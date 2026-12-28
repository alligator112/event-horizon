// Генерация OG-превью 1200×630 из финального кадра сайта (нужен запущенный preview/dev).
// Запуск: npm run build && npm run preview  →  node scripts/make-og.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_URL || 'http://127.0.0.1:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--force-device-scale-factor=1', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-backgrounding-occluded-windows'],
});
const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
await page.waitForTimeout(1200);
// Финальный кадр + прогрев качества.
await page.evaluate(() => { window.__EH__.markInteraction(); window.__EH__.goTo(1); window.__EH__.markInteraction(); });
for (let i = 0; i < 12; i++) {
  await sleep(380);
  await page.evaluate(() => window.__EH__.markInteraction());
}
await sleep(700);
await page.evaluate(() => window.__EH__.markInteraction());
// Убираем интерфейс и добавляем плашку OG.
await page.addStyleTag({ content: '.interface{display:none!important}' });
await page.evaluate(() => {
  const el = document.createElement('div');
  el.id = 'og-overlay';
  el.innerHTML = `
    <style>
      #og-overlay{position:fixed;inset:0;z-index:9999;pointer-events:none;color:#f2ede4;
        font-family:'Golos Text Variable',system-ui,sans-serif;
        background:
          linear-gradient(to top, rgba(2,3,7,.93) 0%, rgba(2,3,7,.74) 18%, rgba(2,3,7,.32) 40%, rgba(2,3,7,0) 58%),
          linear-gradient(to bottom, rgba(2,3,7,.66) 0%, rgba(2,3,7,.18) 14%, rgba(2,3,7,0) 26%),
          linear-gradient(to right, rgba(2,3,7,.55) 0%, rgba(2,3,7,0) 34%);}
      #og-overlay .top{position:absolute;left:46px;top:36px;display:flex;align-items:center;gap:12px;
        font-family:'JetBrains Mono Variable',monospace;font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:rgba(242,237,228,.82)}
      #og-overlay .top svg{width:28px;height:28px}
      #og-overlay .top b{color:#f6d4ae;font-weight:500}
      #og-overlay .bottom{position:absolute;left:46px;right:46px;bottom:42px}
      #og-overlay .kicker{font-family:'JetBrains Mono Variable',monospace;font-size:10.5px;letter-spacing:.26em;
        text-transform:uppercase;color:#f0b67d;margin-bottom:14px}
      #og-overlay .title{font-family:'Cormorant Garamond',Georgia,serif;font-weight:300;font-size:62px;line-height:.96;
        letter-spacing:.008em;color:#f6f0e6;text-shadow:0 3px 30px rgba(0,0,0,.55);max-width:980px}
      #og-overlay .title em{font-style:italic;color:#f6e2ca}
      #og-overlay .sub{margin-top:16px;font-size:14.5px;letter-spacing:.02em;color:rgba(242,237,228,.66)}
      #og-overlay .url{position:absolute;right:46px;bottom:24px;font-family:'JetBrains Mono Variable',monospace;
        font-size:9.5px;letter-spacing:.14em;color:rgba(242,237,228,.42)}
    </style>
    <div class="top">
      <svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="5.2" stroke="#f6e2ca" stroke-width="1.05"/><ellipse cx="16" cy="16" rx="13.2" ry="4.6" transform="rotate(-24 16 16)" stroke="#f0b67d" stroke-width="1.05"/><circle cx="16" cy="16" r="1.9" fill="#f6e2ca"/><circle cx="27.2" cy="10.2" r="1.25" fill="#f0b67d"/></svg>
      <span><b>Event Horizon</b> · интерактивный фильм</span>
    </div>
    <div class="bottom">
      <div class="kicker">05 · Горизонт событий</div>
      <div class="title">Там, где свет <em>перестаёт возвращаться</em></div>
      <div class="sub">Пять глав · гравитационное линзирование · WebGL2 в реальном времени · обсерватория</div>
    </div>
    <div class="url">alligator112.github.io/event-horizon</div>`;
  document.body.appendChild(el);
});
await sleep(600);
fs.mkdirSync('public', { recursive: true });
await page.screenshot({ path: 'public/og-image.jpg', type: 'jpeg', quality: 88 });
await page.screenshot({ path: 'screenshots/14-og-image.png', type: 'png' });
await browser.close();
console.log('OG image saved: public/og-image.jpg (1200×630)');
