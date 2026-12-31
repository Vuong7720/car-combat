import type { SampleName } from './samples';

export type MusicTheme = 'menu' | 'arena' | 'sunset_bay' | 'neon_canyon' | 'frost_peak';

interface Theme {
  bpm: number;
  /** One chord per bar: root as a MIDI note, then intervals. */
  chords: [number, number[]][];
  kick: string;
  snare: string;
  hat: string;
  snareSound: SampleName;
  /** 16 steps: '.' rest, digits are semitones above the root, 'o' an octave up. */
  bass: string;
  bassTone: { type: OscillatorType; cutoff: number; drive: number };
  /** 16 steps of chord-tone indexes. */
  arp: string;
  arpType: OscillatorType;
  /** [step in a 4-bar phrase, MIDI note, length in steps] */
  lead: [number, number, number][];
  leadType: OscillatorType;
  padCutoff: number;
  swing: number;
}

const m7 = [0, 3, 7, 10];
const M7 = [0, 4, 7, 11];
const min = [0, 3, 7, 12];
const maj = [0, 4, 7, 12];

const THEMES: Record<MusicTheme, Theme> = {
  // Laid back, for choosing a car
  menu: {
    bpm: 98,
    chords: [[45, m7], [41, M7], [48, M7], [43, maj]],
    kick: 'x.....x.x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    snareSound: 'clap',
    bass: '0.....0.0..0..7.',
    bassTone: { type: 'triangle', cutoff: 520, drive: 1 },
    arp: '0.2.1.3.2.1.3.2.',
    arpType: 'triangle',
    lead: [[0, 76, 6], [8, 74, 4], [12, 72, 4], [16, 72, 10], [32, 79, 6], [40, 76, 4], [44, 74, 4], [48, 74, 12]],
    leadType: 'triangle',
    padCutoff: 900,
    swing: 0.12,
  },
  // Sunny coastal funk
  sunset_bay: {
    bpm: 118,
    chords: [[45, m7], [50, [0, 4, 7, 10]], [43, M7], [40, m7]],
    kick: 'x...x...x...x..x',
    snare: '....x.......x...',
    hat: 'x.xxx.xxx.xxx.xx',
    snareSound: 'clap',
    bass: '0..0..o.0.7.o..7',
    bassTone: { type: 'sawtooth', cutoff: 750, drive: 1.4 },
    arp: '0.12.3.2.1.23.1.',
    arpType: 'square',
    lead: [[0, 76, 3], [3, 79, 3], [6, 81, 6], [14, 79, 2], [16, 78, 6], [22, 74, 6], [32, 74, 3], [35, 76, 3], [38, 79, 6], [46, 76, 2], [48, 76, 3], [51, 74, 3], [54, 71, 8]],
    leadType: 'sawtooth',
    padCutoff: 1500,
    swing: 0.08,
  },
  // Night synthwave
  neon_canyon: {
    bpm: 126,
    chords: [[41, min], [37, maj], [44, maj], [39, maj]],
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...xx',
    snareSound: 'snare',
    bass: '00o000o000o000o0',
    bassTone: { type: 'sawtooth', cutoff: 620, drive: 1.8 },
    arp: '0123212301232123',
    arpType: 'sawtooth',
    lead: [[0, 72, 6], [6, 75, 2], [8, 77, 8], [16, 80, 6], [22, 77, 2], [24, 75, 8], [32, 72, 6], [38, 75, 2], [40, 79, 8], [48, 77, 6], [54, 75, 2], [56, 70, 8]],
    leadType: 'sawtooth',
    padCutoff: 1250,
    swing: 0,
  },
  // Cold, wide and fast
  frost_peak: {
    bpm: 132,
    chords: [[38, min], [46, maj], [41, maj], [48, maj]],
    kick: 'x..x..x.x..x..x.',
    snare: '....x.......x..x',
    hat: 'x.x.x.x.x.x.x.x.',
    snareSound: 'snare',
    bass: '0..0..0.0..0..7.',
    bassTone: { type: 'square', cutoff: 480, drive: 1.3 },
    arp: '0.3.2.3.1.3.2.3.',
    arpType: 'triangle',
    lead: [[0, 81, 4], [4, 77, 4], [8, 74, 8], [16, 77, 4], [20, 74, 4], [24, 70, 8], [32, 81, 4], [36, 84, 4], [40, 81, 8], [48, 79, 6], [54, 76, 10]],
    leadType: 'triangle',
    padCutoff: 1700,
    swing: 0,
  },
  // Demolition derby
  arena: {
    bpm: 138,
    chords: [[40, [0, 7, 12]], [40, [0, 7, 12]], [43, [0, 7, 12]], [45, [0, 7, 12]]],
    kick: 'x.x...x.x.x...x.',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    snareSound: 'snare',
    bass: '00.00.300.00.530',
    bassTone: { type: 'sawtooth', cutoff: 1000, drive: 3.2 },
    arp: '................',
    arpType: 'square',
    lead: [[0, 64, 2], [3, 67, 2], [6, 69, 4], [12, 67, 4], [32, 67, 2], [35, 70, 2], [38, 71, 4], [44, 74, 4], [48, 71, 8]],
    leadType: 'square',
    padCutoff: 800,
    swing: 0,
  },
};

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Plays a theme from patterns, a fraction of a second ahead of the clock. */
export class MusicPlayer {
  private theme: Theme | null = null;
  private name: MusicTheme | null = null;
  private step = 0;
  private nextTime = 0;
  private timer = 0;
  private intense = false;
  readonly out: GainNode;
  private echo: DelayNode;

  constructor(
    private ctx: BaseAudioContext,
    dest: AudioNode,
    private sample: (name: SampleName) => AudioBuffer
  ) {
    this.out = ctx.createGain();
    this.out.connect(dest);
    this.echo = ctx.createDelay(1);
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2600;
    this.echo.connect(damp).connect(feedback).connect(this.echo);
    damp.connect(this.out);
  }

  play(name: MusicTheme) {
    this.intense = false;
    if (this.name === name && this.timer) return;
    this.stop();
    this.name = name;
    this.theme = THEMES[name];
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.echo.delayTime.value = (60 / this.theme.bpm) * 0.75;
    this.timer = window.setInterval(() => this.schedule(this.ctx.currentTime + 0.3), 80);
  }

  stop() {
    window.clearInterval(this.timer);
    this.timer = 0;
    this.name = null;
  }

  /** Final lap: a little faster with every layer playing. */
  setIntense(on: boolean) {
    this.intense = on;
  }

  schedule(until: number) {
    if (!this.theme) return;
    // After the tab slept, carry on from now instead of catching up.
    if (this.nextTime < this.ctx.currentTime - 0.2) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.nextTime < until) {
      this.playStep(this.theme, this.step, this.nextTime);
      this.nextTime += 15 / (this.theme.bpm * (this.intense ? 1.07 : 1));
      this.step++;
    }
  }

  private playStep(th: Theme, step: number, at: number) {
    const s = step % 16;
    const bar = Math.floor(step / 16);
    // 28-bar song: groove, add arp, add lead, break
    const pos = bar % 28;
    const breakdown = !this.intense && pos >= 24;
    const withArp = this.intense || pos >= 4;
    const withLead = this.intense || (pos >= 12 && pos < 24);
    const t = at + (s % 2 ? (th.swing * 15) / th.bpm : 0);
    const sixteenth = 15 / th.bpm;
    const [root, tones] = th.chords[bar % th.chords.length];

    if (s === 0 && (pos === 0 || pos === 12) && bar > 0) this.hit('crashCym', t, 0.3);
    if (!breakdown && th.kick[s] === 'x') this.hit('kick', t, 0.95);
    if (th.snare[s] === 'x' && (!breakdown || pos === 27)) this.hit(th.snareSound, t, 0.5);
    if (th.hat[s] === 'x') this.hit(s % 8 === 6 ? 'openHat' : 'hat', t, s % 4 === 2 ? 0.34 : 0.2);
    if (pos % 8 === 7 && s >= 12) this.hit('tom', t, 0.4 + (s - 12) * 0.08);

    const b = th.bass[s];
    if (b !== '.' && !(breakdown && s % 4)) {
      const semis = b === 'o' ? 12 : Number(b);
      this.bass(th, hz(root - 12 + semis + (root < 40 ? 12 : 0)), t, sixteenth * 1.1);
    }
    if (s === 0) this.pad(th, tones.map((i) => hz(root + 12 + i)), t, sixteenth * 16);
    const a = th.arp[s];
    if (withArp && a !== '.') {
      this.note(th.arpType, hz(root + 24 + tones[Number(a) % tones.length]), t, sixteenth * 0.9, 0.05, 2600, true);
    }
    if (withLead) {
      const phrase = step % 64;
      for (const [at16, midi, len] of th.lead) {
        if (at16 === phrase) this.note(th.leadType, hz(midi), t, sixteenth * len, 0.085, 2300, true, true);
      }
    }
  }

  private hit(name: SampleName, t: number, vol: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.sample(name);
    const g = this.ctx.createGain();
    g.gain.value = vol * 0.5;
    src.connect(g).connect(this.out);
    src.start(t);
  }

  private bass(th: Theme, f: number, t: number, len: number) {
    const o = this.ctx.createOscillator();
    o.type = th.bassTone.type;
    o.frequency.value = f;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(th.bassTone.cutoff * 1.8, t);
    lp.frequency.exponentialRampToValueAtTime(th.bassTone.cutoff * 0.5, t + len);
    const g = this.ctx.createGain();
    const v = 0.16 + th.bassTone.drive * 0.012;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.006);
    g.gain.setValueAtTime(v, t + len * 0.6);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(lp).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  private pad(th: Theme, freqs: number[], t: number, len: number) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(th.padCutoff * 0.6, t);
    lp.frequency.linearRampToValueAtTime(th.padCutoff, t + len * 0.5);
    lp.frequency.linearRampToValueAtTime(th.padCutoff * 0.6, t + len);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.03, t + 0.12);
    g.gain.setValueAtTime(0.03, t + len * 0.9);
    g.gain.linearRampToValueAtTime(0, t + len + 0.1);
    lp.connect(g).connect(this.out);
    freqs.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = i % 2 ? 7 : -7;
      o.connect(lp);
      o.start(t);
      o.stop(t + len + 0.12);
    });
  }

  private note(type: OscillatorType, f: number, t: number, len: number, vol: number, cutoff: number, echo: boolean, vibrato = false) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    if (vibrato && len > 0.5) {
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = this.ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.008, t + len * 0.7);
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + len);
    }
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    const g = this.ctx.createGain();
    const v = type === 'triangle' ? vol * 1.8 : vol;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(v * 0.35, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);
    o.connect(lp).connect(g).connect(this.out);
    if (echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + len + 0.06);
  }
}
