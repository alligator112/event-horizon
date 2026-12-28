/**
 * Процедурный космический эмбиент на Web Audio API (v2).
 * Никаких аудиофайлов: только генераторы, шум и медленные LFO.
 * Звук включается только по явному клику пользователя.
 *
 * Драматургия по главам (progress 0..1):
 *   полёт     — «путевой» шумовой поток (travel);
 *   открытие  — стеклянный аккорд (glass);
 *   гравитация— инфранизкий саб-гул (sub);
 *   горизонт  — всё вместе + «пинги» сигнала EH-07 складываются в аккорд
 *               с квинтой и октавой, чаще и с более долгим хвостом.
 * Пинги панорамируются в сторону источника на экране (setSourcePan).
 */

function sstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export class AmbientEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private shimmerGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private travelFilter: BiquadFilterNode | null = null;
  private travelGain: GainNode | null = null;
  private glassGain: GainNode | null = null;
  private subGain: GainNode | null = null;
  private swellGain: GainNode | null = null;
  private timers: number[] = [];
  private running = false;
  private progress = 0;
  private sourcePan = 0;

  get enabled(): boolean {
    return this.running;
  }

  async start(): Promise<void> {
    if (this.running) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.buildGraph(this.ctx);
      }
      const ctx = this.ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      this.running = true;
      const now = ctx.currentTime;
      const master = this.master!;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.exponentialRampToValueAtTime(0.55, now + 2.6);
      this.applyProgress();
      this.schedulePing();
    } catch {
      this.running = false;
    }
  }

  stop(): void {
    if (!this.ctx || !this.master) {
      this.running = false;
      return;
    }
    this.running = false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
    this.master.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    this.clearTimers();
    window.setTimeout(() => {
      if (!this.running && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => undefined);
      }
    }, 700);
  }

  setProgress(p: number): void {
    this.progress = Math.min(1, Math.max(0, p));
    if (this.running) this.applyProgress();
  }

  /** Панорама «источника сигнала»: −1 (слева) … +1 (справа). */
  setSourcePan(x: number): void {
    this.sourcePan = Math.min(1, Math.max(-1, x));
  }

  dispose(): void {
    this.clearTimers();
    this.running = false;
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }

  private applyProgress(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const p = this.progress;
    const tension = sstep(0.78, 0.97, p);
    const flightEnv = sstep(0.08, 0.17, p) * (1 - sstep(0.31, 0.45, p));
    const glassEnv = sstep(0.34, 0.46, p) * (1 - 0.5 * sstep(0.68, 0.84, p));
    const subEnv = sstep(0.53, 0.65, p);
    const horizonEnv = sstep(0.8, 0.96, p);

    if (this.droneGain) this.droneGain.gain.setTargetAtTime(0.15 + 0.07 * p, now, 1.4);
    if (this.padFilter) this.padFilter.frequency.setTargetAtTime(340 + 380 * p + 420 * tension, now, 1.6);
    if (this.padGain) this.padGain.gain.setTargetAtTime(0.048 + 0.03 * p, now, 1.6);
    if (this.shimmerGain) this.shimmerGain.gain.setTargetAtTime(0.004 + 0.012 * glassEnv + 0.02 * horizonEnv, now, 2.0);
    if (this.windGain) this.windGain.gain.setTargetAtTime(0.045 + 0.03 * p, now, 1.8);
    if (this.windFilter) this.windFilter.frequency.setTargetAtTime(250 + 180 * p, now, 2.2);

    if (this.travelGain) this.travelGain.gain.setTargetAtTime(0.055 * flightEnv + 0.03 * subEnv, now, 1.2);
    if (this.travelFilter) this.travelFilter.frequency.setTargetAtTime(170 + 380 * flightEnv + 160 * subEnv, now, 1.6);
    if (this.glassGain) this.glassGain.gain.setTargetAtTime(0.016 * glassEnv + 0.02 * horizonEnv, now, 2.2);
    if (this.subGain) this.subGain.gain.setTargetAtTime(0.12 * subEnv, now, 1.8);
    if (this.swellGain) this.swellGain.gain.setTargetAtTime(0.085 * horizonEnv, now, 2.4);
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
  }

  private makeNoise(ctx: AudioContext, seconds: number, brown: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + brown * white) / (1 + brown);
      data[i] = last * (1 + brown * 40);
    }
    return buffer;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 3;
    comp.attack.value = 0.08;
    comp.release.value = 0.6;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;

    // ── Низкий дрон (F1 + квинта C2 + F2) ────────────────────────────
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.18;
    const droneLP = ctx.createBiquadFilter();
    droneLP.type = 'lowpass';
    droneLP.frequency.value = 190;
    droneLP.Q.value = 0.6;
    droneGain.connect(droneLP);
    droneLP.connect(master);
    this.droneGain = droneGain;

    const droneSpecs: Array<[number, OscillatorType, number, number]> = [
      [43.65, 'sine', 0.55, -0.25],
      [43.9, 'sine', 0.35, 0.25],
      [65.41, 'sine', 0.28, 0.0],
      [87.31, 'triangle', 0.09, -0.4],
    ];
    for (const [freq, type, level, pan] of droneSpecs) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      osc.connect(g);
      g.connect(p);
      p.connect(droneGain);
      osc.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.05;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);
    lfo.start();

    // ── Тёплый пэд ──────────────────────────────────────────────────
    const padGain = ctx.createGain();
    padGain.gain.value = 0.05;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;
    padFilter.Q.value = 1.1;
    padFilter.connect(padGain);
    padGain.connect(master);
    this.padGain = padGain;
    this.padFilter = padFilter;

    const padSpecs: Array<[number, OscillatorType, number, number]> = [
      [130.81, 'triangle', 0.32, -0.5],
      [131.35, 'triangle', 0.26, 0.5],
      [196.0, 'sawtooth', 0.075, 0.2],
      [261.63, 'sine', 0.12, -0.15],
    ];
    for (const [freq, type, level, pan] of padSpecs) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      osc.connect(g);
      g.connect(p);
      p.connect(padFilter);
      osc.start();
    }
    const padLfo = ctx.createOscillator();
    padLfo.frequency.value = 0.063;
    const padLfoGain = ctx.createGain();
    padLfoGain.gain.value = 160;
    padLfo.connect(padLfoGain);
    padLfoGain.connect(padFilter.frequency);
    padLfo.start();

    // ── Высокий шиммер (открытие / горизонт) ────────────────────────
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.004;
    const shimmerBP = ctx.createBiquadFilter();
    shimmerBP.type = 'bandpass';
    shimmerBP.frequency.value = 1480;
    shimmerBP.Q.value = 2.2;
    const sh1 = ctx.createOscillator();
    sh1.type = 'sine';
    sh1.frequency.value = 523.25;
    const sh2 = ctx.createOscillator();
    sh2.type = 'sine';
    sh2.frequency.value = 784.0;
    const sh2g = ctx.createGain();
    sh2g.gain.value = 0.35;
    sh1.connect(shimmerBP);
    sh2.connect(sh2g);
    sh2g.connect(shimmerBP);
    shimmerBP.connect(shimmerGain);
    shimmerGain.connect(master);
    sh1.start();
    sh2.start();
    this.shimmerGain = shimmerGain;

    // ── Космический ветер (коричневый шум) ──────────────────────────
    const wind = ctx.createBufferSource();
    wind.buffer = this.makeNoise(ctx, 4, 0.02);
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 260;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.05;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    const windPan = ctx.createStereoPanner();
    windPan.pan.value = 0.15;
    windGain.connect(windPan);
    windPan.connect(master);
    wind.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.037;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.02;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windGain.gain);
    windLfo.start();

    // ── «Путевой поток» (полёт и гравитация) ────────────────────────
    const travel = ctx.createBufferSource();
    travel.buffer = this.makeNoise(ctx, 5, 0.035);
    travel.loop = true;
    const travelFilter = ctx.createBiquadFilter();
    travelFilter.type = 'bandpass';
    travelFilter.frequency.value = 220;
    travelFilter.Q.value = 0.9;
    const travelGain = ctx.createGain();
    travelGain.gain.value = 0.0001;
    travel.connect(travelFilter);
    travelFilter.connect(travelGain);
    const travelPan = ctx.createStereoPanner();
    travelPan.pan.value = -0.1;
    travelGain.connect(travelPan);
    travelPan.connect(master);
    travel.start();
    this.travelFilter = travelFilter;
    this.travelGain = travelGain;

    const travelLfo = ctx.createOscillator();
    travelLfo.frequency.value = 0.13;
    const travelLfoGain = ctx.createGain();
    travelLfoGain.gain.value = 55;
    travelLfo.connect(travelLfoGain);
    travelLfoGain.connect(travelFilter.frequency);
    travelLfo.start();

    // ── Стеклянный аккорд (открытие / горизонт): F4 · C5 · A5 ───────
    const glassGain = ctx.createGain();
    glassGain.gain.value = 0.0001;
    const glassHP = ctx.createBiquadFilter();
    glassHP.type = 'highpass';
    glassHP.frequency.value = 300;
    glassHP.connect(glassGain);
    glassGain.connect(master);
    this.glassGain = glassGain;
    const glassNotes: Array<[number, number, number]> = [
      [349.23, 0.5, -0.35],
      [523.25, 0.42, 0.3],
      [880.0, 0.22, 0.05],
      [1046.5, 0.1, -0.1],
    ];
    for (const [freq, level, pan] of glassNotes) {
      for (const det of [-0.35, 0.35]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq + det;
        const g = ctx.createGain();
        g.gain.value = level * 0.5;
        const p = ctx.createStereoPanner();
        p.pan.value = pan + det * 0.3;
        osc.connect(g);
        g.connect(p);
        p.connect(glassHP);
        osc.start();
      }
    }

    // ── Саб-гул гравитации ──────────────────────────────────────────
    const subGain = ctx.createGain();
    subGain.gain.value = 0.0001;
    subGain.connect(master);
    this.subGain = subGain;
    for (const [freq, level] of [
      [32.7, 0.6],
      [49.0, 0.3],
      [65.4, 0.25],
    ] as Array<[number, number]>) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(subGain);
      osc.start();
    }

    // ── Нарастание у горизонта (F2 + C3 + F3, мягкая квинта) ────────
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.0001;
    const swellLP = ctx.createBiquadFilter();
    swellLP.type = 'lowpass';
    swellLP.frequency.value = 520;
    swellLP.Q.value = 0.8;
    swellLP.connect(swellGain);
    swellGain.connect(master);
    this.swellGain = swellGain;
    for (const [freq, type, level, pan] of [
      [87.31, 'triangle', 0.4, -0.2],
      [130.81, 'triangle', 0.34, 0.2],
      [174.61, 'sine', 0.22, 0.0],
      [261.63, 'sine', 0.12, 0.1],
    ] as Array<[number, OscillatorType, number, number]>) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      osc.connect(g);
      g.connect(p);
      p.connect(swellLP);
      osc.start();
    }
  }

  /** Далёкие «сигналы» EH-07: реже в начале, чаще и гармоничнее у горизонта. */
  private schedulePing(): void {
    if (!this.running || !this.ctx) return;
    const near = sstep(0.42, 0.96, this.progress);
    const delay = (1 - near) * (5200 + Math.random() * 6500) + near * (2600 + Math.random() * 1500) + 900;
    const id = window.setTimeout(() => {
      if (!this.running || !this.ctx || !this.master) return;
      this.playPing();
      this.schedulePing();
    }, delay);
    this.timers.push(id);
  }

  private playPing(): void {
    const ctx = this.ctx!;
    const master = this.master;
    if (!master) return;
    const now = ctx.currentTime;
    const near = sstep(0.42, 0.96, this.progress);
    const scale = [349.23, 440.0, 523.25, 587.33, 698.46, 783.99, 1046.5];
    const freq = scale[Math.floor(Math.random() * scale.length)];
    const panValue = Math.max(-1, Math.min(1, 0.55 * this.sourcePan + (Math.random() - 0.5) * 0.8));

    const voices: Array<{ osc: OscillatorNode; gain: GainNode; level: number; tail: number; ratio: number }> = [];
    const make = (ratio: number, level: number, tail: number) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, now + tail);
      osc.connect(g);
      voices.push({ osc, gain: g, level, tail, ratio });
      osc.start(now);
      osc.stop(now + tail + 0.3);
    };

    // Основной тон; у горизонта добавляются квинта и октава — сигнал «разрешается».
    make(1, 0.026, 6.2 + 2.0 * near);
    if (near > 0.25) make(1.5, 0.012 * near + 0.004, 6.8 + 2.4 * near);
    if (near > 0.6) make(2.0, 0.009 * (near - 0.5), 7.5 + 2.0 * near);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2100 + 900 * near;
    const pan = ctx.createStereoPanner();
    pan.pan.value = panValue;
    for (const v of voices) v.gain.connect(lp);
    lp.connect(pan);
    pan.connect(master);

    const main = voices[0].osc;
    main.onended = () => {
      try {
        for (const v of voices) v.gain.disconnect();
        lp.disconnect();
        pan.disconnect();
      } catch {
        // ignore
      }
    };
  }
}

export const ambient = new AmbientEngine();
