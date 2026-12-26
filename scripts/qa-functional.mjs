import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_URL || 'http://127.0.0.1:5173/';
const results = [];
const errors = [];
let failed = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: false,
  args: [
    '--window-size=1920,1080',
    '--window-position=0,0',
    '--force-device-scale-factor=1',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--force_high_performance_gpu',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => {
  errors.push(String(e.message));
  logs.push(`[pageerror] ${e.message}`);
});

await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
await sleep(2200);

const glInfo = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const gl = c?.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
    title: document.title,
    h1: document.querySelector('h1')?.innerText.replace(/\n/g, ' '),
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    canvas: c ? [c.width, c.height] : null,
    snap: window.__EH__.snapshot(),
  };
});
check('WebGL2 + NVIDIA renderer', /NVIDIA|RTX/.test(glInfo.renderer), glInfo.renderer);
check('title & hero heading', glInfo.title.includes('EVENT HORIZON') && /EVENT\s*HORIZON/i.test(glInfo.h1), `${glInfo.title} | ${glInfo.h1}`);
check('scroll runway > 7 screens', glInfo.scrollHeight / glInfo.innerHeight > 7, `${glInfo.scrollHeight}px / ${glInfo.innerHeight}px`);
check('initial progress = 0, chapter 01', glInfo.snap.progress === 0 && glInfo.snap.chapter === 0);

// ── Колесо мыши: вперёд и назад, плавность ──────────────────────────
await page.mouse.move(960, 560);
const samples = [];
let wheels = 0;
for (let i = 0; i < 14; i++) {
  await page.mouse.wheel(0, 320);
  await sleep(160);
  const s = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
  samples.push(s);
  wheels++;
  if (s.progress > 0.45) break;
}
await sleep(1200);
const afterDown = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
const progSamples = samples.map((s) => s.progress);
let mono = true;
for (let i = 1; i < progSamples.length; i++) if (progSamples[i] < progSamples[i - 1] - 1e-4) mono = false;
let maxJump = 0;
for (let i = 1; i < progSamples.length; i++) maxJump = Math.max(maxJump, progSamples[i] - progSamples[i - 1]);
check('wheel down moves journey forward smoothly', afterDown.y > 1500 && afterDown.progress > 0.15 && mono, `scrollY=${Math.round(afterDown.y)}, progress=${afterDown.progress.toFixed(3)}, maxStep=${maxJump.toFixed(3)}`);
check('camera distance decreases while approaching', afterDown.distance < 120 && afterDown.distance > 5, `D=${afterDown.distance.toFixed(1)} Rs`);
check('hint hidden after start', (await page.locator('.hint').evaluate((el) => getComputedStyle(el).visibility)) === 'hidden');

// Назад
const beforeUp = await page.evaluate(() => ({ y: window.scrollY, p: window.__EH__.snapshot().progress }));
for (let i = 0; i < 8; i++) {
  await page.mouse.wheel(0, -330);
  await sleep(120);
}
await sleep(1400);
const afterUp = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
check('wheel up reverses along the same path', afterUp.y < beforeUp.y - 500 && afterUp.progress < beforeUp.p - 0.03, `scrollY ${beforeUp.y.toFixed(0)} → ${afterUp.y.toFixed(0)}, p ${beforeUp.p.toFixed(3)} → ${afterUp.progress.toFixed(3)}`);
check('camera moves back outward', afterUp.distance > afterDown.distance, `D=${afterDown.distance.toFixed(1)} → ${afterUp.distance.toFixed(1)}`);

// ── Навигация по главам с клавиатуры и клика ───────────────────────
await page.keyboard.press('Home');
await sleep(3600);
let snap = await page.evaluate(() => window.__EH__.snapshot());
const homeY = await page.evaluate(() => window.scrollY);
check('Home key returns to start', snap.progress < 0.015 && Math.abs(homeY) < 40, `p=${snap.progress.toFixed(4)}, y=${homeY}`);

await page.keyboard.press('3');
await sleep(4600);
snap = await page.evaluate(() => window.__EH__.snapshot());
const railActive3 = await page.locator('.rail__item.is-active .rail__num').innerText();
check('key 3 jumps to chapter 03', Math.abs(snap.progress - 0.435) < 0.04 && railActive3 === '03', `p=${snap.progress.toFixed(3)}, rail=${railActive3}`);
const revState = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="revelation"]');
  return { op: parseFloat(getComputedStyle(el).opacity), active: el.classList.contains('is-active'), title: document.querySelector('#revelation-title').innerText.replace(/\n/g, ' ') };
});
check('chapter 03 text fully revealed', revState.op > 0.9 && revState.active && /бездной/.test(revState.title), `opacity=${revState.op.toFixed(2)}`);

await page.locator('.rail__item').nth(3).click();
await sleep(4800);
snap = await page.evaluate(() => window.__EH__.snapshot());
const railActive4 = await page.locator('.rail__item.is-active .rail__num').innerText();
const callouts = await page.locator('.anchor--callouts').evaluate((el) => ({ op: parseFloat(getComputedStyle(el).opacity), vis: getComputedStyle(el).visibility }));
check('rail click → chapter 04 + callouts', railActive4 === '04' && Math.abs(snap.progress - 0.67) < 0.045 && callouts.op > 0.5 && callouts.vis === 'visible', `p=${snap.progress.toFixed(3)}, callouts=${callouts.op.toFixed(2)}`);

// ── End + финал + кнопка «Повторить путешествие» ───────────────────
await page.keyboard.press('End');
await sleep(4700);
snap = await page.evaluate(() => window.__EH__.snapshot());
const finalState = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="horizon"]');
  const btn = document.querySelector('.btn-restart');
  const r = btn.getBoundingClientRect();
  return {
    op: parseFloat(getComputedStyle(el).opacity),
    active: el.classList.contains('is-active'),
    title: document.querySelector('#final-title').innerText.replace(/\n/g, ' '),
    btnPE: getComputedStyle(btn).pointerEvents,
    btnVisible: r.width > 50 && r.height > 20 && r.bottom < innerHeight && r.top > 0,
  };
});
check('End reaches final chapter', snap.chapter === 4 && snap.progress > 0.985, `p=${snap.progress.toFixed(4)}, D=${snap.distance.toFixed(2)} Rs`);
check('final frame complete & button visible', finalState.op > 0.95 && finalState.active && finalState.btnPE === 'auto' && finalState.btnVisible && /перестаёт возвращаться/.test(finalState.title), `opacity=${finalState.op.toFixed(2)}`);
check('final camera is near horizon (D ≈ 7.55 Rs, black shadow)', snap.distance < 7.8 && snap.shadowR > 0.68, `D=${snap.distance.toFixed(2)}, shadowR=${snap.shadowR.toFixed(3)}`);

// Проверка «на границе»: наведение мыши меняет камеру
const beforeMouse = await page.evaluate(() => ({ x: window.__EH__.snapshot().bhNdcX, y: window.__EH__.snapshot().bhNdcY }));
await page.mouse.move(300, 300);
await sleep(900);
const afterMouse = await page.evaluate(() => ({ x: window.__EH__.snapshot().bhNdcX, y: window.__EH__.snapshot().bhNdcY }));
check('mouse parallax shifts projected BH', Math.abs(afterMouse.x - beforeMouse.x) > 0.002 || Math.abs(afterMouse.y - beforeMouse.y) > 0.002, `Δx=${(afterMouse.x - beforeMouse.x).toFixed(4)}, Δy=${(afterMouse.y - beforeMouse.y).toFixed(4)}`);

await page.locator('.btn-restart').click();
await sleep(5600);
snap = await page.evaluate(() => window.__EH__.snapshot());
const postRestart = await page.evaluate(() => ({
  y: window.scrollY,
  hint: getComputedStyle(document.querySelector('.hint')).visibility,
  hero: parseFloat(getComputedStyle(document.querySelector('[data-scene="signal"]')).opacity),
  rail: document.querySelector('.rail__item.is-active .rail__num')?.textContent,
}));
check('«Повторить путешествие» returns to start', snap.progress < 0.02 && postRestart.y < 80 && postRestart.rail === '01' && postRestart.hero > 0.8, `p=${snap.progress.toFixed(4)}, y=${Math.round(postRestart.y)}`);

// ── Панель качества ────────────────────────────────────────────────
await page.locator('.topbar__actions .ctl').nth(1).click();
await page.waitForSelector('.popover', { timeout: 3000 });
await sleep(2800);
const popText = await page.locator('.popover').innerText();
const popFps = await page.locator('.popover .stats dd').first().innerText();
check('quality popover opens with live stats', /Качество изображения/.test(popText) && /FPS/.test(popText) && Number(popFps) > 20, `FPS=${popFps}`);
const yBeforeWheel = await page.evaluate(() => window.scrollY);
await page.mouse.wheel(0, 600);
await sleep(500);
const yAfterWheel = await page.evaluate(() => window.scrollY);
check('scroll locked while popover open', Math.abs(yAfterWheel - yBeforeWheel) < 2, `${yBeforeWheel.toFixed(0)} → ${yAfterWheel.toFixed(0)}`);

await page.getByRole('radio', { name: /^Экономичный/ }).click();
await sleep(2200);
let qSnap = await page.evaluate(() => ({ ...window.__EH__.snapshot(), chip: document.querySelector('.ctl__chip')?.textContent }));
check('eco mode applies 88 ray steps & 1050 dust', qSnap.effectiveTier === 'eco' && qSnap.steps === 88 && qSnap.dust === 1050 && qSnap.chip === 'Eco', `${qSnap.effectiveTier}/${qSnap.steps}/${qSnap.dust}/chip=${qSnap.chip}`);
await page.getByRole('radio', { name: /^Кинематографичный/ }).click();
await sleep(2600);
qSnap = await page.evaluate(() => ({ ...window.__EH__.snapshot(), chip: document.querySelector('.ctl__chip')?.textContent }));
check('cinematic mode applies 168 ray steps & 2800 dust', qSnap.effectiveTier === 'cinematic' && qSnap.steps === 168 && qSnap.dust === 2800 && qSnap.chip === 'Cine', `${qSnap.effectiveTier}/${qSnap.steps}/${qSnap.dust}/chip=${qSnap.chip}`);
await page.getByRole('radio', { name: /^Авто/ }).click();
await sleep(2200);
qSnap = await page.evaluate(() => window.__EH__.snapshot());
check('auto mode restored', qSnap.mode === 'auto' && qSnap.effectiveTier !== 'cinematic', `${qSnap.effectiveTier}`);
await page.keyboard.press('Escape');
await sleep(600);
check('Escape closes popover', (await page.locator('.popover').count()) === 0);
await sleep(500);
const yBefore2 = await page.evaluate(() => window.scrollY);
await page.mouse.wheel(0, 300);
await sleep(900);
const yAfter2 = await page.evaluate(() => window.scrollY);
check('scroll resumes after closing popover', yAfter2 > yBefore2 + 40, `${yBefore2.toFixed(0)} → ${yAfter2.toFixed(0)}`);

// ── Досье ──────────────────────────────────────────────────────────
await page.locator('.ctl--icon').click();
await page.waitForSelector('.drawer', { timeout: 3000 });
await sleep(500);
const drawerText = (await page.locator('.drawer').innerText()).replace(/\s+/g, ' ');
check('info drawer contains dossier & disclaimers', /Что вы сейчас видите/.test(drawerText) && /художественная визуализация/i.test(drawerText) && /Шварцшильда/.test(drawerText) && /УПРАВЛЕНИЕ/i.test(drawerText), `${drawerText.length} chars`);
const yBefore3 = await page.evaluate(() => window.scrollY);
await page.mouse.wheel(0, 700);
await sleep(450);
const yAfter3 = await page.evaluate(() => window.scrollY);
check('scroll locked while info drawer open', Math.abs(yAfter3 - yBefore3) < 2, `${yBefore3.toFixed(0)} → ${yAfter3.toFixed(0)}`);
await page.keyboard.press('Escape');
await sleep(700);
check('Escape closes drawer', (await page.locator('.drawer').count()) === 0);

// ── Звук ───────────────────────────────────────────────────────────
const soundBtn = page.locator('.ctl--sound');
await soundBtn.click();
await sleep(900);
const sOn = await soundBtn.evaluate((el) => ({ pressed: el.getAttribute('aria-pressed'), on: el.classList.contains('is-on'), text: el.innerText.trim() }));
check('sound toggle turns procedural ambient on', sOn.pressed === 'true' && sOn.on, JSON.stringify(sOn));
await soundBtn.click();
await sleep(500);
const sOff = await soundBtn.evaluate((el) => ({ pressed: el.getAttribute('aria-pressed'), on: el.classList.contains('is-on') }));
check('sound toggle turns ambient off', sOff.pressed === 'false' && !sOff.on);

// ── HUD ────────────────────────────────────────────────────────────
await page.keyboard.press('h');
await sleep(700);
const hud = await page.locator('.hud').evaluate((el) => ({ vis: el.classList.contains('is-visible'), op: getComputedStyle(el).opacity, text: el.innerText.replace(/\s+/g, ' ') }));
check('H toggles performance HUD', hud.vis && Number(hud.op) > 0.8 && /FPS/.test(hud.text), hud.text.slice(0, 100));
await page.keyboard.press('h');
await sleep(700);

// ── Эко-режим на простое ───────────────────────────────────────────
await page.evaluate(() => window.__EH__.markInteraction());
await sleep(3200);
const activeSnap = await page.evaluate(() => window.__EH__.snapshot());
await sleep(4200);
const ecoSnap = await page.evaluate(() => window.__EH__.snapshot());
check('IDLE eco mode drops to ~30 FPS after ~6s (measured, not forced)', ecoSnap.eco === true && ecoSnap.paused30 === true && ecoSnap.fps >= 25 && ecoSnap.fps <= 36, `active fps=${activeSnap.fps.toFixed(1)} → eco=${ecoSnap.eco}, measured fps=${ecoSnap.fps.toFixed(1)}, avgFrame=${ecoSnap.avgMs.toFixed(1)}ms, idleFor=${Math.round(ecoSnap.idleFor)}ms`);
const framesBeforeWake = await page.evaluate(() => window.__EH__.frames());
await page.mouse.move(700, 420);
await page.mouse.move(710, 430);
await sleep(1700);
const wokeSnap = await page.evaluate(() => window.__EH__.snapshot());
const framesAfterWake = await page.evaluate(() => window.__EH__.frames());
check('pointer movement wakes full frame rate', wokeSnap.eco === false && wokeSnap.paused30 === false && framesAfterWake - framesBeforeWake > 20, `eco=${wokeSnap.eco}, rendered=${framesAfterWake - framesBeforeWake}, fps=${wokeSnap.fps.toFixed(1)}`);

// ── Чистота консоли и данных ───────────────────────────────────────
const finalSnap = await page.evaluate(() => window.__EH__.snapshot());
const numericKeys = ['progress', 'distance', 'azimuth', 'elevation', 'shadowR', 'bhNdcX', 'bhNdcY', 'fps', 'scale', 'dpr'];
check('no NaN/Infinity in simulation state', numericKeys.every((k) => Number.isFinite(finalSnap[k])));
const realErrors = logs.filter((l) => l.includes('[error]') || l.includes('[pageerror]'));
check('no JavaScript / WebGL errors in console', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));
check('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/qa-functional.json', JSON.stringify({ at: new Date().toISOString(), url: URL, failed, results, console: logs, glInfo, finalSnap }, null, 2));
console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (${results.length} checks)`);
if (logs.length) console.log('CONSOLE:\n' + logs.join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
