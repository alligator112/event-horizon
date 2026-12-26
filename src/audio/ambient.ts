/**
 * Процедурный космический эмбиент на Web Audio API.
 * Никаких аудиофайлов: только генераторы, шум и медленные LFO.
 * Звук включается только по явному клику пользователя.
 */
export class AmbientEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private shimmerGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private timers: number[] = [];
  private running = false;
  private started = false;
  private progress = 0;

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
    const depth = this.progress;
    const tension = Math.max(0, (depth - 0.78) / 0.22);
    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(0.16 + 0.08 * depth, now, 1.4);
    }
    if (this.padFilter) {
      this.padFilter.frequency.setTargetAtTime(360 + 420 * depth + 380 * tension, now, 1.6);
    }
    if (this.padGain) {
      this.padGain.gain.setTargetAtTime(0.05 + 0.035 * depth, now, 1.6);
    }
    if (this.shimmerGain) {
      this.shimmerGain.gain.setTargetAtTime(0.008 + 0.02 * tension, now, 2.0);
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(0.05 + 0.035 * depth, now, 1.8);
    }
    if (this.windFilter) {
      this.windFilter.frequency.setTargetAtTime(260 + 190 * depth, now, 2.2);
    }
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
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

    // ── Низкий дрон (два тона + квинта) ─────────────────────────────
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.2;
    const droneLP = ctx.createBiquadFilter();
    droneLP.type = 'lowpass';
    droneLP.frequency.value = 190;
    droneLP.Q.value = 0.6;
    droneGain.connect(droneLP);
    droneLP.connect(master);
    this.droneGain = droneGain;

    const droneSpecs: Array<[number, OscillatorType, number, number]> = [
      [43.65, 'sine', 0.55, -0.25], // F1
      [43.9, 'sine', 0.35, 0.25], // лёгкий бит
      [65.41, 'sine', 0.28, 0.0], // C2
      [87.31, 'triangle', 0.09, -0.4], // F2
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

    // Медленное дыхание дрона.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.055;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);
    lfo.start();

    // ── Тёплый пэд ──────────────────────────────────────────────────
    const padGain = ctx.createGain();
    padGain.gain.value = 0.06;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 460;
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
    padLfoGain.gain.value = 170;
    padLfo.connect(padLfoGain);
    padLfoGain.connect(padFilter.frequency);
    padLfo.start();

    // ── Высокий шиммер (появляется у горизонта) ─────────────────────
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.008;
    const shimmerBP = ctx.createBiquadFilter();
    shimmerBP.type = 'bandpass';
    shimmerBP.frequency.value = 1480;
    shimmerBP.Q.value = 2.5;
    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'sine';
    shimmerOsc.frequency.value = 523.25; // C5
    const shimmerOsc2 = ctx.createOscillator();
    shimmerOsc2.type = 'sine';
    shimmerOsc2.frequency.value = 784.0;
    const sg2 = ctx.createGain();
    sg2.gain.value = 0.35;
    shimmerOsc.connect(shimmerBP);
    shimmerOsc2.connect(sg2);
    sg2.connect(shimmerBP);
    shimmerBP.connect(shimmerGain);
    shimmerGain.connect(master);
    shimmerOsc.start();
    shimmerOsc2.start();
    this.shimmerGain = shimmerGain;

    // ── Космический ветер (коричневый шум) ──────────────────────────
    const len = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.4;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 280;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.055;
    noise.connect(windFilter);
    windFilter.connect(windGain);
    const windPan = ctx.createStereoPanner();
    windPan.pan.value = 0.15;
    windGain.connect(windPan);
    windPan.connect(master);
    noise.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.037;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.022;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windGain.gain);
    windLfo.start();

    this.started = true;
  }

  /** Редкие далёкие «сигналы» — короткие синусоидальные отзвуки. */
  private schedulePing(): void {
    if (!this.running || !this.ctx) return;
    const delay = 5200 + Math.random() * 6800;
    const id = window.setTimeout(() => {
      if (!this.running || !this.ctx || !this.master) return;
      this.playPing();
      this.schedulePing();
    }, delay);
    this.timers.push(id);
  }

  private playPing(): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const scale = [523.25, 622.25, 698.46, 783.99, 932.33, 1046.5];
    const freq = scale[Math.floor(Math.random() * scale.length)];
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = freq * 1.5;
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.028, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 6.5);
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.exponentialRampToValueAtTime(0.008, now + 0.12);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 5.0);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.4 - 0.7;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    osc.connect(g);
    osc2.connect(g2);
    g.connect(lp);
    g2.connect(lp);
    lp.connect(pan);
    pan.connect(this.master!);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 7);
    osc2.stop(now + 6);
    osc.onended = () => {
      try {
        g.disconnect();
        g2.disconnect();
        lp.disconnect();
        pan.disconnect();
      } catch {
        // ignore
      }
    };
  }
}

export const ambient = new AmbientEngine();
