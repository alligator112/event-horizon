import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import { execSync } from 'node:child_process';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.EH_URL || 'http://127.0.0.1:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
function smi() {
  try {
    const out = execSync('nvidia-smi --query-gpu=temperature.gpu,utilization.gpu,power.draw,clocks.current.graphics --format=csv,noheader,nounits', { encoding: 'utf8' }).trim();
    const [temp, util, power, clock] = out.split(',').map((x) => Number(x.trim()));
    return { temp, util, power, clock };
  } catch {
    return null;
  }
}

// EH_GPU=intel — запуск БЕЗ принудительного выбора дискретной карты: Chrome берёт
// ту видеокарту, которую выбрал бы пользователь по умолчанию (на целевом ноутбуке — Intel Iris Xe).
// EH_PERF_MODES — список режимов для блока «режимы качества» (по умолчанию все четыре).
const GPU_MODE = process.env.EH_GPU || 'discrete';
const PERF_MODES = (process.env.EH_PERF_MODES || 'cinematic,balanced,eco,auto').split(',');
const OUT_FILE = process.env.EH_PERF_OUT || 'reports/perf-benchmark.json';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: process.env.EH_HEADLESS === '1',
  args: [
    '--window-size=1920,1080',
    '--window-position=0,0',
    '--force-device-scale-factor=1',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    // На этом ноутбуке для chrome.exe задана «Высокая производительность» в параметрах графики
    // Windows. Для замера встроенной графики (EH_GPU=intel) её нужно временно переключить на
    // «Экономию энергии» (GpuPreference=1) и вернуть обратно после прогона — см. README.
    ...(GPU_MODE === 'intel' ? [] : ['--force_high_performance_gpu']),
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
});
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__EH__ && window.__EH__.snapshot().renderCount > 5, { timeout: 30000 });
await page.waitForSelector('.loader', { state: 'detached', timeout: 20000 });
await sleep(1800);

const gpuInfo = await page.evaluate(() => {
  const gl = document.querySelector('canvas')?.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
    viewport: [innerWidth, innerHeight],
    dpr: devicePixelRatio,
    visibility: document.visibilityState,
    focus: document.hasFocus(),
  };
});

async function sample(label, durationMs, stageInfo) {
  const start = Date.now();
  const samples = [];
  const gpuStats = [];
  let lastKeep = 0;
  let lastSmi = 0;
  while (Date.now() - start < durationMs) {
    await sleep(250);
    if (Date.now() - lastKeep > 650) {
      lastKeep = Date.now();
      await page.evaluate(() => window.__EH__.markInteraction());
    }
    if (Date.now() - lastSmi > 1100) {
      lastSmi = Date.now();
      const g = smi();
      if (g) gpuStats.push(g);
    }
    const s = await page.evaluate(() => window.__EH__.snapshot());
    samples.push(s);
  }
  // exclude warm-up first 1.2 s
  const tail = samples.slice(Math.min(4, samples.length - 1));
  const gpus = tail.map((s) => s.gpuMs).filter((v) => v > 0);
  const fpss = tail.map((s) => s.fps);
  const res = {
    label,
    stage: stageInfo,
    gpuMsMedian: +median(gpus).toFixed(2),
    gpuMsMin: +Math.min(...gpus).toFixed(2),
    gpuMsMax: +Math.max(...gpus).toFixed(2),
    fpsMedian: +median(fpss).toFixed(1),
    fpsMean: +mean(fpss).toFixed(1),
    fpsMin: +Math.min(...fpss).toFixed(1),
    fpsMax: +Math.max(...fpss).toFixed(1),
    scale: +tail[tail.length - 1].scale.toFixed(3),
    dpr: +tail[tail.length - 1].dpr.toFixed(3),
    buffer: `${tail[tail.length - 1].bufferW}x${tail[tail.length - 1].bufferH}`,
    tier: tail[tail.length - 1].effectiveTier,
    gpuName: tail[tail.length - 1].gpu,
    steps: tail[tail.length - 1].steps,
    dust: tail[tail.length - 1].dust,
    paused30: tail.some((s) => s.paused30),
    eco: tail.some((s) => s.eco),
    guard: tail.some((s) => s.guard),
    gpuTempMax: gpuStats.length ? Math.max(...gpuStats.map((g) => g.temp)) : null,
    gpuTempAvg: gpuStats.length ? +mean(gpuStats.map((g) => g.temp)).toFixed(1) : null,
    gpuUtilAvg: gpuStats.length ? +mean(gpuStats.map((g) => g.util)).toFixed(0) : null,
    gpuPowerAvg: gpuStats.length ? +mean(gpuStats.map((g) => g.power)).toFixed(1) : null,
    gpuClockAvg: gpuStats.length ? +mean(gpuStats.map((g) => g.clock)).toFixed(0) : null,
  };
  console.log(
    `${res.label.padEnd(26)} gpu=${String(res.gpuMsMedian).padStart(5)}ms fps=${String(res.fpsMedian).padStart(5)} (${res.fpsMin}-${res.fpsMax}) buf=${res.buffer} scale=${res.scale} ${res.tier}/${res.steps}st` +
      (res.gpuTempAvg != null ? ` | GPU ${res.gpuTempAvg}°C avg/${res.gpuTempMax}°C max, ${res.gpuUtilAvg}% util, ${res.gpuPowerAvg}W` : ''),
  );
  return res;
}

async function setMode(mode) {
  await page.locator('.ctl--quality').click();
  await page.waitForSelector('.popover', { timeout: 3000 });
  const label = mode === 'auto' ? 'Авто' : mode === 'cinematic' ? 'Кинематографичный' : mode === 'eco' ? 'Экономичный' : 'Сбалансированный';
  await page.getByRole('radio', { name: new RegExp('^' + label) }).click();
  await sleep(300);
  await page.keyboard.press('Escape');
  await sleep(450);
}

const results = { autoStages: [], modes: [] };
const stages = [0, 0.2, 0.43, 0.65, 0.85, 1.0];
for (const p of stages) {
  await page.evaluate((v) => { window.__EH__.markInteraction(); window.__EH__.goTo(v); window.__EH__.markInteraction(); }, p);
  await sleep(900);
  const s0 = await page.evaluate(() => window.__EH__.snapshot());
  results.autoStages.push(await sample(`auto · stage ${p.toFixed(2)}`, 6000, { progress: p, D: +s0.distance.toFixed(2) }));
}

// Режимы качества на самых тяжёлых сценах.
for (const p of [0.65, 1.0]) {
  for (const mode of PERF_MODES) {
    await setMode(mode);
    await page.evaluate((v) => { window.__EH__.markInteraction(); window.__EH__.goTo(v); window.__EH__.markInteraction(); }, p);
    await sleep(900);
    const s0 = await page.evaluate(() => window.__EH__.snapshot());
    results.modes.push(await sample(`${mode} · stage ${p.toFixed(2)}`, 5500, { progress: p, D: +s0.distance.toFixed(2) }));
  }
}
await setMode('auto');

await page.evaluate(() => window.__EH__.goTo(0));
results.system = {
  at: new Date().toISOString(),
  url: URL,
  gpu: gpuInfo,
  cpu: os.cpus()[0]?.model,
  cores: os.cpus().length,
  memoryGB: +(os.totalmem() / 1024 ** 3).toFixed(1),
  node: process.version,
};
results.errors = logs;
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify({ gpuMode: GPU_MODE, ...results }, null, 2));
console.log('Saved ' + OUT_FILE);
if (logs.length) console.log(logs.join('\n'));
await browser.close();
