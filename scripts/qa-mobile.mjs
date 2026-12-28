import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_URL || 'http://127.0.0.1:5173/';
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
  args: ['--window-size=430,900', '--force-device-scale-factor=1', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const cdp = await ctx.newCDPSession(page);
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
await sleep(2600);

const init = await page.evaluate(() => ({
  snap: window.__EH__.snapshot(),
  overflow: document.documentElement.scrollWidth - innerWidth,
  heroTitle: (() => { const r = document.querySelector('.hero__title').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; })(),
  railHidden: getComputedStyle(document.querySelector('.rail')).display,
  telHidden: getComputedStyle(document.querySelector('.telemetry')).display,
}));
check('mobile auto-selects eco tier (88 steps / 1050 dust, low-cost shaders)', init.snap.mobile && init.snap.effectiveTier === 'eco' && init.snap.steps === 88 && init.snap.dust === 1050, `${init.snap.effectiveTier}/${init.snap.steps}/${init.snap.dust}, buf=${init.snap.bufferW}x${init.snap.bufferH}`);
check('no horizontal overflow on 390px viewport', init.overflow <= 1, `overflow=${init.overflow}px`);
check('hero title fits mobile width', init.heroTitle.right <= 391 && init.heroTitle.left >= 0, `left=${init.heroTitle.left.toFixed(0)}, right=${init.heroTitle.right.toFixed(1)}`);
check('desktop rail & telemetry hidden on mobile', init.railHidden === 'none' && init.telHidden === 'none');

async function swipe(fromY, toY, steps = 10) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: fromY, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    const y = fromY + ((toY - fromY) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y, id: 1 }] });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(450);
}

// Свайпы вверх = движение вперёд.
const y0 = await page.evaluate(() => window.scrollY);
for (let i = 0; i < 4; i++) await swipe(700, 230, 8);
await sleep(1100);
const afterSwipes = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
check('touch swipes move journey forward', afterSwipes.y > y0 + 900 && afterSwipes.progress > 0.06, `y=${Math.round(afterSwipes.y)}, p=${afterSwipes.progress.toFixed(3)}, D=${afterSwipes.distance.toFixed(1)}`);

// Свайпы вниз = назад.
for (let i = 0; i < 4; i++) await swipe(240, 710, 8);
await sleep(1100);
const back = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
check('touch swipes reverse journey', back.y < afterSwipes.y - 500 && back.progress < afterSwipes.progress - 0.04, `y ${Math.round(afterSwipes.y)} → ${Math.round(back.y)}, p ${afterSwipes.progress.toFixed(3)} → ${back.progress.toFixed(3)}`);

// Финальный экран + кнопка.
await page.evaluate(() => { window.__EH__.markInteraction(); window.__EH__.goTo(1); window.__EH__.markInteraction(); });
await sleep(1900);
await page.evaluate(() => window.__EH__.markInteraction());
await sleep(150);
const fin = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="horizon"]');
  const btn = document.querySelector('.btn-restart').getBoundingClientRect();
  const title = document.querySelector('.final__title').getBoundingClientRect();
  return {
    op: parseFloat(getComputedStyle(el).opacity),
    btn: { l: btn.left, r: btn.right, t: btn.top, b: btn.bottom },
    title: { l: title.left, r: title.right, t: title.top, b: title.bottom },
    overflow: document.documentElement.scrollWidth - innerWidth,
    snap: window.__EH__.snapshot(),
  };
});
check('mobile final screen visible & fits', fin.op > 0.95 && fin.btn.l >= 0 && fin.btn.r <= 390 && fin.btn.b <= 800 && fin.title.r <= 391 && fin.overflow <= 1, `btn=[${fin.btn.l.toFixed(0)}..${fin.btn.r.toFixed(0)}], title=[${fin.title.l.toFixed(0)}..${fin.title.r.toFixed(0)}], D=${fin.snap.distance.toFixed(1)}`);
check('mobile portrait composition pulls camera back', fin.snap.distance > 11.5 && fin.snap.shadowR < 0.5, `D=${fin.snap.distance.toFixed(2)}, shadowR=${fin.snap.shadowR.toFixed(3)}`);
fs.mkdirSync('reports', { recursive: true });
await page.screenshot({ path: 'reports/mobile-final.png' });

// Тап по кнопке «Повторить путешествие».
await page.locator('.btn-restart').tap();
await sleep(5200);
const afterTap = await page.evaluate(() => ({ y: window.scrollY, p: window.__EH__.snapshot().progress, rail: document.querySelector('.progress__chapter').textContent }));
check('tap on «Повторить путешествие» returns to start', afterTap.p < 0.02 && afterTap.y < 80 && /Глава 01/.test(afterTap.rail), `p=${afterTap.p.toFixed(3)}, y=${Math.round(afterTap.y)}`);

// Фильм на мобильном: кнопка в hero, остановка кнопкой в полосе.
await page.locator('.hero__film').tap();
await sleep(1800);
const mFilm = await page.evaluate(() => ({ bar: !!document.querySelector('.filmbar'), p: window.__EH__.snapshot().progress }));
check('mobile film starts from hero and shows film bar', mFilm.bar && mFilm.p > 0.008, `p=${mFilm.p.toFixed(3)}`);
await page.locator('.filmbar__stop').tap();
await sleep(700);
check('mobile film stops by its button', (await page.locator('.filmbar').count()) === 0);
await page.keyboard.press('Home');
await sleep(3400);

// Мобильные панели.
await page.locator('.ctl--quality').tap();
await page.waitForSelector('.popover', { timeout: 3000 });
await sleep(500);
const pop = await page.locator('.popover').evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight, scrollH: el.scrollHeight, clientH: el.clientHeight }; });
check('quality popover fits mobile viewport', pop.l >= 0 && pop.r <= pop.w && pop.t >= 0 && pop.b <= pop.h, `rect=[${pop.l.toFixed(0)},${pop.t.toFixed(0)}..${pop.r.toFixed(0)},${pop.b.toFixed(0)}] h=${pop.clientH}/${pop.scrollH}`);
await page.getByRole('radio', { name: /^Сбалансированный/ }).tap();
await sleep(800);
const q = await page.evaluate(() => window.__EH__.snapshot());
check('mobile quality switch works', q.effectiveTier === 'balanced' && q.steps === 140, `${q.effectiveTier}/${q.steps}`);
await page.getByRole('radio', { name: /^Авто/ }).tap();
await sleep(500);
await page.keyboard.press('Escape');
await sleep(600);
await page.locator('.ctl--icon').tap();
await page.waitForSelector('.drawer', { timeout: 3000 });
await sleep(500);
const drawer = await page.locator('.drawer').evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, text: el.innerText.length }; });
check('dossier drawer usable on mobile', drawer.l >= 0 && drawer.r <= drawer.w + 1 && drawer.text > 900, `rect=[${drawer.l.toFixed(0)}..${drawer.r.toFixed(0)}]`);
await page.keyboard.press('Escape');
await sleep(600);

// Обсерватория на мобильном: нижняя шторка, свайп-облёт, закрытие.
await page.evaluate(() => { window.__EH__.markInteraction(); window.__EH__.goTo(1); window.__EH__.markInteraction(); });
await sleep(1900);
await page.evaluate(() => window.__EH__.markInteraction());
await page.locator('.btn-observe').tap();
await sleep(1700);
await page.evaluate(() => window.__EH__.markInteraction());
const mObs = await page.evaluate(() => {
  const s = window.__EH__.snapshot();
  const p = document.querySelector('.obs-panel')?.getBoundingClientRect();
  return { scene: s.scene, az: s.obs.az, panel: p ? { l: p.left, r: p.right, t: p.top, b: p.bottom } : null, w: innerWidth, h: innerHeight };
});
check('mobile observatory opens as bottom sheet', mObs.scene === 'observatory' && mObs.panel && mObs.panel.l >= 0 && mObs.panel.r <= mObs.w + 1 && mObs.panel.b <= mObs.h + 1 && mObs.panel.t > mObs.h * 0.35, `panel=[${mObs.panel?.l.toFixed(0)},${mObs.panel?.t.toFixed(0)}..${mObs.panel?.r.toFixed(0)},${mObs.panel?.b.toFixed(0)}]`);
// Свайп по сцене (верхняя часть экрана, вне панели).
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 250, y: 260, id: 1 }] });
for (let i = 1; i <= 8; i++) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250 - i * 14, y: 260 + i * 2, id: 1 }] });
  await sleep(16);
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(700);
await page.evaluate(() => window.__EH__.markInteraction());
const mObs2 = await page.evaluate(() => window.__EH__.snapshot());
check('touch drag orbits the black hole on mobile', Math.abs(mObs2.obs.az - mObs.az) > 15, `az ${mObs.az.toFixed(1)} → ${mObs2.obs.az.toFixed(1)}`);
await page.screenshot({ path: 'reports/mobile-observatory.png' }).catch(() => {});
await page.locator('.obs-panel .panel__close').tap();
await sleep(900);
const mClosed = await page.evaluate(() => ({ scene: window.__EH__.snapshot().scene, cls: document.querySelector('.interface').classList.contains('is-observatory') }));
check('mobile observatory closes back to finale', mClosed.scene === 'journey' && !mClosed.cls, mClosed.scene);

const errs = logs.filter((l) => l.includes('[error]') || l.includes('[pageerror]'));
check('no errors on mobile', errs.length === 0, errs.slice(0, 3).join(' | '));
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/qa-mobile.json', JSON.stringify({ at: new Date().toISOString(), failed, results, logs, init }, null, 2));
console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (${results.length} checks)`);
if (logs.length) console.log('CONSOLE:\n' + logs.join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
