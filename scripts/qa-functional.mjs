import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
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
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  permissions: ['clipboard-read', 'clipboard-write'],
  acceptDownloads: true,
});
const page = await context.newPage();
const logs = [];
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text().slice(0, 600)}`);
});
page.on('pageerror', (e) => {
  errors.push(String(e.message));
  logs.push(`[pageerror] ${e.message}`);
});
const snap = () => page.evaluate(() => window.__EH__.snapshot());
const wake = () => page.evaluate(() => window.__EH__.markInteraction()).catch(() => {});
async function waitReady() {
  await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
  await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
  await sleep(2100);
}

await page.goto(URL, { waitUntil: 'load' });
await waitReady();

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
    snap: window.__EH__.snapshot(),
    manifest: !!document.querySelector('link[rel="manifest"]'),
    ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
  };
});
check('WebGL2 + NVIDIA renderer', /NVIDIA|RTX/.test(glInfo.renderer), glInfo.renderer);
check('title & hero heading', glInfo.title.includes('EVENT HORIZON') && /EVENT\s*HORIZON/i.test(glInfo.h1), `${glInfo.title} | ${glInfo.h1}`);
check('scroll runway > 7 screens', glInfo.scrollHeight / glInfo.innerHeight > 7, `${glInfo.scrollHeight}px / ${glInfo.innerHeight}px`);
check('initial progress = 0, chapter 01', glInfo.snap.progress === 0 && glInfo.snap.chapter === 0);
check('PWA manifest & OG image meta present', glInfo.manifest && /og-image\.jpg$/.test(glInfo.ogImage), glInfo.ogImage);

// ── Колесо мыши: вперёд и назад, плавность ──────────────────────────
await page.mouse.move(960, 560);
const samples = [];
for (let i = 0; i < 14; i++) {
  await page.mouse.wheel(0, 320);
  await sleep(160);
  const s = await page.evaluate(() => ({ y: window.scrollY, ...window.__EH__.snapshot() }));
  samples.push(s);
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
let s = await snap();
const homeY = await page.evaluate(() => window.scrollY);
check('Home key returns to start', s.progress < 0.015 && Math.abs(homeY) < 40, `p=${s.progress.toFixed(4)}, y=${homeY}`);

await page.keyboard.press('3');
await sleep(4600);
s = await snap();
const railActive3 = await page.locator('.rail__item.is-active .rail__num').innerText();
check('key 3 jumps to chapter 03', Math.abs(s.progress - 0.435) < 0.04 && railActive3 === '03', `p=${s.progress.toFixed(3)}, rail=${railActive3}`);
check('URL hash follows the chapter', (await page.evaluate(() => location.hash)) === '#revelation', await page.evaluate(() => location.hash));
const revState = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="revelation"]');
  return { op: parseFloat(getComputedStyle(el).opacity), active: el.classList.contains('is-active'), title: document.querySelector('#revelation-title').innerText.replace(/\n/g, ' ') };
});
check('chapter 03 text fully revealed', revState.op > 0.9 && revState.active && /бездной/.test(revState.title), `opacity=${revState.op.toFixed(2)}`);

// ── Кольцо Эйнштейна (глава 03) ────────────────────────────────────
await page.evaluate(() => { window.__EH__.markInteraction(); window.__EH__.goTo(0.36); window.__EH__.markInteraction(); });
await sleep(1900);
await wake();
await sleep(200);
const einState = await page.locator('.anchor--einstein').evaluate((el) => ({ op: parseFloat(getComputedStyle(el).opacity), vis: getComputedStyle(el).visibility, text: el.innerText.replace(/\s+/g, ' ').trim() }));
check('Einstein-ring caption appears in chapter 03', einState.op > 0.5 && einState.vis === 'visible' && /Кольцо Эйнштейна/i.test(einState.text), `opacity=${einState.op.toFixed(2)} · ${einState.text}`);

await page.locator('.rail__item').nth(3).click();
await sleep(4800);
s = await snap();
const railActive4 = await page.locator('.rail__item.is-active .rail__num').innerText();
const callouts = await page.locator('.anchor--callouts').evaluate((el) => ({ op: parseFloat(getComputedStyle(el).opacity), vis: getComputedStyle(el).visibility }));
check('rail click → chapter 04 + callouts', railActive4 === '04' && Math.abs(s.progress - 0.67) < 0.045 && callouts.op > 0.5 && callouts.vis === 'visible', `p=${s.progress.toFixed(3)}, callouts=${callouts.op.toFixed(2)}`);

// ── Кликабельные выноски главы 04 ──────────────────────────────────
await wake();
await sleep(150);
const cLabels = page.locator('.anchor--callouts .callout__label');
await cLabels.nth(1).click({ force: true });
await sleep(700);
s = await snap();
const card1 = await page.locator('.callout-card').innerText();
check('callout click highlights photon ring & opens card', s.highlight === 1 && /Фотонн/.test(card1) && /1\.5/.test(card1), `highlight=${s.highlight}, card=${card1.replace(/\s+/g, ' ').slice(0, 60)}…`);
await wake();
await sleep(120);
await cLabels.nth(0).click({ force: true });
await sleep(700);
s = await snap();
const ringOp = await page.locator('.shadow-ring').evaluate((el) => parseFloat(getComputedStyle(el).opacity));
check('shadow callout shows critical-curve ring', s.highlight === 3 && ringOp > 0.5, `highlight=${s.highlight}, ring opacity=${ringOp.toFixed(2)}`);
await page.keyboard.press('Escape');
await sleep(400);
s = await snap();
check('Escape closes callout card & clears highlight', (await page.locator('.callout-card').count()) === 0 && s.highlight === 0, `highlight=${s.highlight}`);

// ── Финал ──────────────────────────────────────────────────────────
await page.keyboard.press('End');
await sleep(4700);
await wake();
await sleep(200);
s = await snap();
const finalState = await page.evaluate(() => {
  const el = document.querySelector('[data-scene="horizon"]');
  const btn = document.querySelector('.btn-restart');
  const obs = document.querySelector('.btn-observe');
  const r = btn.getBoundingClientRect();
  const ro = obs.getBoundingClientRect();
  return {
    op: parseFloat(getComputedStyle(el).opacity),
    active: el.classList.contains('is-active'),
    title: document.querySelector('#final-title').innerText.replace(/\n/g, ' '),
    btnPE: getComputedStyle(btn).pointerEvents,
    btnVisible: r.width > 50 && r.height > 20 && r.bottom < innerHeight && r.top > 0,
    obsPE: getComputedStyle(obs).pointerEvents,
    obsVisible: ro.width > 50 && ro.height > 20 && ro.bottom < innerHeight && ro.top > 0,
  };
});
check('End reaches final chapter', s.chapter === 4 && s.progress > 0.985, `p=${s.progress.toFixed(4)}, D=${s.distance.toFixed(2)} Rs`);
check('final frame complete: restart + observatory buttons', finalState.op > 0.95 && finalState.active && finalState.btnPE === 'auto' && finalState.btnVisible && finalState.obsPE === 'auto' && finalState.obsVisible && /перестаёт возвращаться/.test(finalState.title), `opacity=${finalState.op.toFixed(2)}`);
check('final camera is near horizon (D ≈ 7.55 Rs, black shadow)', s.distance < 7.8 && s.shadowR > 0.68, `D=${s.distance.toFixed(2)}, shadowR=${s.shadowR.toFixed(3)}`);

// ── Фото 4K (P) ────────────────────────────────────────────────────
let photoOk = false;
let photoInfo = '';
try {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.keyboard.press('p')]);
  const pth = await download.path();
  const size = pth ? fs.statSync(pth).size : 0;
  photoOk = /\.png$/.test(download.suggestedFilename()) && size > 80000;
  photoInfo = `${download.suggestedFilename()} · ${(size / 1024).toFixed(0)} КБ`;
} catch (e) {
  photoInfo = String(e).slice(0, 120);
}
check('P saves a high-resolution PNG frame', photoOk, photoInfo);
await sleep(400);

// ── Чистый кадр (U) и шпаргалка (?) ────────────────────────────────
await page.keyboard.press('u');
await sleep(350);
const cleanOn = await page.locator('.interface').evaluate((el) => el.classList.contains('is-clean'));
const topHidden = await page.locator('.topbar').evaluate((el) => getComputedStyle(el).display === 'none');
await page.keyboard.press('u');
await sleep(350);
const cleanOff = await page.locator('.interface').evaluate((el) => !el.classList.contains('is-clean'));
check('U toggles clean frame mode (UI hidden)', cleanOn && topHidden && cleanOff, `on=${cleanOn}, topbarHidden=${topHidden}, off=${cleanOff}`);

await page.keyboard.press('?');
await sleep(450);
const helpVisible = (await page.locator('.help-card').count()) === 1 && /Клавиши и жесты/.test(await page.locator('.help-card').innerText());
await page.keyboard.press('Escape');
await sleep(450);
check('? opens shortcut cheat-sheet, Esc closes it', helpVisible && (await page.locator('.help-card').count()) === 0);

// ── Обсерватория ───────────────────────────────────────────────────
await page.locator('.btn-observe').click();
await sleep(1700);
await wake();
await sleep(250);
s = await snap();
check('observatory opens from finale', s.scene === 'observatory' && (await page.locator('.obs-panel').count()) === 1 && s.obs.az > 150 && s.obs.dist > 4, `scene=${s.scene}, obs az=${s.obs.az.toFixed(1)}, d=${s.obs.dist.toFixed(2)}`);

const obsToggle = (name) => page.locator('.obs-toggle', { hasText: name });
await obsToggle('Сетка линзирования').click();
await obsToggle('Плоское пространство').click();
await obsToggle('Кольца').click();
await sleep(650);
await wake();
await sleep(180);
s = await snap();
check('observatory layers: grid + flat + rings', s.obs.grid && s.obs.flat && s.obs.rings, JSON.stringify({ grid: s.obs.grid, flat: s.obs.flat, rings: s.obs.rings }));
await page.screenshot({ path: 'reports/qa-observatory.png' }).catch(() => {});
await obsToggle('Плоское пространство').click();
await obsToggle('Сетка линзирования').click();
await obsToggle('Кольца').click();
await sleep(400);

const obsBefore = (await snap()).obs;
await page.mouse.move(560, 470);
await page.mouse.down();
await page.mouse.move(760, 410, { steps: 10 });
await page.mouse.up();
await sleep(700);
await wake();
const obsAfter = (await snap()).obs;
check('dragging the scene orbits the black hole', Math.abs(obsAfter.az - obsBefore.az) > 20 && Math.abs(obsAfter.el - obsBefore.el) > 2, `az ${obsBefore.az.toFixed(1)} → ${obsAfter.az.toFixed(1)}, el ${obsBefore.el.toFixed(1)} → ${obsAfter.el.toFixed(1)}`);

await page.locator('.obs-chip', { hasText: 'Линза' }).click();
await page.locator('.obs-slider input').nth(2).evaluate((el) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, '1.35');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(900);
s = await snap();
check('observatory preset & sliders update state', s.obs.grid === true && Math.abs(s.obs.el - 11) < 1.5 && Math.abs(s.obs.disk - 1.35) < 0.02, `el=${s.obs.el.toFixed(1)}, grid=${s.obs.grid}, disk=${s.obs.disk.toFixed(2)}`);

await sleep(650);
await page.locator('.obs-actions .obs-btn', { hasText: 'Поделиться видом' }).click();
await sleep(600);
let clip = '';
try {
  clip = await page.evaluate(() => navigator.clipboard.readText());
} catch {
  clip = '';
}
const toastText = await page.locator('.toast').innerText();
check('«Поделиться видом» copies observatory deep link', /mode=obs/.test(clip) && /grid=1/.test(clip) && /Ссылка скопирована/i.test(toastText), `${clip.slice(0, 80)}… · toast: ${toastText}`);

await page.locator('.obs-panel .panel__close').click();
await sleep(900);
s = await snap();
const obsClosed = await page.evaluate(() => ({ cls: document.querySelector('.interface').classList.contains('is-observatory'), hash: location.hash }));
check('closing observatory returns to the finale', s.scene === 'journey' && s.progress > 0.98 && !obsClosed.cls && obsClosed.hash === '#horizon', `scene=${s.scene}, p=${s.progress.toFixed(3)}, hash=${obsClosed.hash}`);
const hintAfterObs = await page.locator('.hint').evaluate((el) => ({ cls: el.className, vis: getComputedStyle(el).visibility }));
check('scroll hint stays hidden after leaving observatory', hintAfterObs.vis === 'hidden' && /is-hidden/.test(hintAfterObs.cls), `${hintAfterObs.cls.trim()} · ${hintAfterObs.vis}`);

// ── Фильм ──────────────────────────────────────────────────────────
await page.keyboard.press('Home');
await sleep(3700);
await wake();
await sleep(200);
await page.locator('.hero__film').click();
await sleep(700);
const filmBar = await page.locator('.filmbar').count();
await sleep(2300);
const filmMid = await snap();
const filmTime = await page.locator('.filmbar__time').innerText().catch(() => '');
check('«Смотреть как фильм» auto-scrolls with timecode', filmBar === 1 && filmMid.progress > 0.015 && filmMid.progress < 0.2, `p=${filmMid.progress.toFixed(3)}, time=${filmTime.replace(/\s+/g, ' ')}`);
await page.mouse.wheel(0, 14);
await sleep(700);
const filmP1 = (await snap()).progress;
await sleep(800);
const filmP2 = (await snap()).progress;
check('any wheel input stops the film', (await page.locator('.filmbar').count()) === 0 && Math.abs(filmP2 - filmP1) < 0.004, `p ${filmP1.toFixed(4)} → ${filmP2.toFixed(4)}`);

// ── Панель качества ────────────────────────────────────────────────
await page.locator('.ctl--quality').click();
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
qSnap = await snap();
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
await page.locator('.ctl--info').click();
await page.waitForSelector('.drawer', { timeout: 3000 });
await sleep(500);
const drawerText = (await page.locator('.drawer').innerText()).replace(/\s+/g, ' ');
check('info drawer contains dossier & disclaimers', /Что вы сейчас видите/.test(drawerText) && /художественная визуализация/i.test(drawerText) && /Шварцшильда/.test(drawerText) && /УПРАВЛЕНИЕ/i.test(drawerText) && /Кольцо Эйнштейна/.test(drawerText) && /HYG/.test(drawerText), `${drawerText.length} chars`);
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
await wake();
await sleep(3200);
const activeSnap = await snap();
await sleep(4200);
const ecoSnap = await snap();
check('IDLE eco mode drops to ~30 FPS after ~6s (measured, not forced)', ecoSnap.eco === true && ecoSnap.paused30 === true && ecoSnap.fps >= 25 && ecoSnap.fps <= 36, `active fps=${activeSnap.fps.toFixed(1)} → eco=${ecoSnap.eco}, measured fps=${ecoSnap.fps.toFixed(1)}, avgFrame=${ecoSnap.avgMs.toFixed(1)}ms, idleFor=${Math.round(ecoSnap.idleFor)}ms`);
const framesBeforeWake = await page.evaluate(() => window.__EH__.frames());
await page.mouse.move(700, 420);
await page.mouse.move(710, 430);
await sleep(1700);
const wokeSnap = await snap();
const framesAfterWake = await page.evaluate(() => window.__EH__.frames());
check('pointer movement wakes full frame rate', wokeSnap.eco === false && wokeSnap.paused30 === false && framesAfterWake - framesBeforeWake > 20, `eco=${wokeSnap.eco}, rendered=${framesAfterWake - framesBeforeWake}, fps=${wokeSnap.fps.toFixed(1)}`);

// ── Deep links & service worker ────────────────────────────────────
await page.goto(`${URL}?p=0.5`, { waitUntil: 'load' });
await waitReady();
s = await snap();
check('deep link ?p=0.5 opens the journey at 50%', Math.abs(s.progress - 0.5) < 0.02 && s.chapter === 2, `p=${s.progress.toFixed(3)}, chapter=${s.chapter}`);
check('deep link ?p=0.5 has chapter 03 text ready', (await page.locator('[data-scene="revelation"]').evaluate((el) => el.classList.contains('is-active'))) === true);

await page.goto(`${URL}?mode=obs&az=240&el=30&d=12&grid=1&rings=1`, { waitUntil: 'load' });
await waitReady();
s = await snap();
check('deep link opens observatory with saved view', s.scene === 'observatory' && Math.abs(s.obs.az - 240) < 1 && Math.abs(s.obs.el - 30) < 1 && Math.abs(s.obs.dist - 12) < 0.1 && s.obs.grid && s.obs.rings, `az=${s.obs.az.toFixed(1)}, el=${s.obs.el.toFixed(1)}, d=${s.obs.dist.toFixed(2)}, grid=${s.obs.grid}, rings=${s.obs.rings}`);

await page.goto(URL, { waitUntil: 'load' });
await waitReady();
const swInfo = await page.evaluate(async () => {
  if (!('serviceWorker' in navigator)) return { supported: false, regs: 0, prod: false };
  const regs = await navigator.serviceWorker.getRegistrations();
  return { supported: true, regs: regs.length, prod: !location.port || location.port === '4173' };
});
if (swInfo.prod) {
  check('service worker registered in production build', swInfo.supported && swInfo.regs > 0, `registrations=${swInfo.regs}`);
  // Офлайн-режим: после перезагрузки под управлением SW отключаем сеть и проверяем запуск.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await new Promise((r) => setTimeout(r, 900));
  });
  await page.reload({ waitUntil: 'load' });
  await waitReady();
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  let offlineOk = false;
  let offlineTitle = '';
  try {
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load', timeout: 20000 });
    await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 25000 });
    await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
    offlineTitle = await page.evaluate(() => document.title);
    offlineOk = /EVENT HORIZON/.test(offlineTitle);
  } catch (e) {
    offlineTitle = String(e).slice(0, 140);
  } finally {
    await context.setOffline(false);
  }
  check('offline reload works through service worker', controlled && offlineOk, `controller=${controlled}, title=${offlineTitle}`);
} else {
  console.log(`SKIP  service worker check (dev server, порт ${new URL(URL).port})`);
}

// ── Чистота консоли и данных ───────────────────────────────────────
const finalSnap = await snap();
const numericKeys = ['progress', 'distance', 'azimuth', 'elevation', 'shadowR', 'bhNdcX', 'bhNdcY', 'fps', 'scale', 'dpr'];
check('no NaN/Infinity in simulation state', numericKeys.every((k) => Number.isFinite(finalSnap[k])));
const realErrors = logs.filter((l) => l.includes('[error]') || l.includes('[pageerror]'));
check('no JavaScript / WebGL errors in console', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));
check('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/qa-functional.json', JSON.stringify({ at: new Date().toISOString(), url: URL, failed, results, console: [...new Set(logs)], glInfo, finalSnap }, null, 2));
console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (${results.length} checks)`);
if (logs.length) console.log('CONSOLE:\n' + [...new Set(logs)].join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
