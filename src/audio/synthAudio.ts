import { MusicPlayer, MusicTheme } from './music';
import { audioPrefs, saveAudioPrefs } from './prefs';
import { ENGINE_HIGH_HZ, ENGINE_LOW_HZ, reverbImpulse, SampleName, SAMPLES } from './samples';

/** What the player's car is doing, for the continuous sounds. */
export interface DrivingState {
  speed: number;
  topSpeed: number;
  throttle: number;
  boost: boolean;
  /** 0..1, how hard the tyres are sliding. */
  slip: number;
  scraping: boolean;
  airborne: boolean;
}

export interface RivalSound {
  distance: number;
  /** -1 left .. 1 right */
  pan: number;
  speed: number;
}

interface EngineVoice {
  low: AudioBufferSourceNode;
  high: AudioBufferSourceNode;
  lowGain: GainNode;
  highGain: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode | null;
  out: GainNode;
}

const GEARS = [0, 0.17, 0.33, 0.52, 0.74, 1.12];

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private room!: GainNode;
  private musicBus!: GainNode;
  private music: MusicPlayer | null = null;
  private wantedTheme: MusicTheme | null = null;
  private buffers = new Map<SampleName, AudioBuffer>();
  private lastPlayed = new Map<string, number>();
  private engine!: EngineVoice;
  private rivals: EngineVoice[] = [];
  private loops = {} as Record<'screech' | 'wind' | 'scrape' | 'roll' | 'crowd', GainNode>;
  private screechSrc!: AudioBufferSourceNode;
  private rollSrc!: AudioBufferSourceNode;
  private gear = 1;
  private shiftDip = 0;

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.build(this.ctx);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.ctx?.suspend();
        else this.ctx?.resume();
      });
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  private build(ctx: AudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = audioPrefs.muted ? 0 : 0.9;
    this.master.connect(limiter);

    this.fx = ctx.createGain();
    this.fx.connect(this.master);
    const reverb = ctx.createConvolver();
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
    for (const ch of [0, 1]) impulse.getChannelData(ch).set(reverbImpulse(ctx.sampleRate));
    reverb.buffer = impulse;
    this.room = ctx.createGain();
    this.room.connect(reverb).connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = audioPrefs.music ? 0.5 : 0;
    this.musicBus.connect(this.master);
    this.music = new MusicPlayer(ctx, this.musicBus, (n) => this.buffer(n));

    this.engine = this.engineVoice(ctx);
    this.rivals = [this.engineVoice(ctx), this.engineVoice(ctx)];
    for (const name of ['screech', 'wind', 'scrape', 'roll', 'crowd'] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer(name);
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.fx);
      if (name === 'screech') {
        g.connect(this.room);
        this.screechSrc = src;
      }
      if (name === 'roll') this.rollSrc = src;
      src.start();
      this.loops[name] = g;
    }
    if (this.wantedTheme) this.playMusic(this.wantedTheme);

    // Compute the remaining sounds in small slices so the first explosion does not stutter.
    const todo = (Object.keys(SAMPLES) as SampleName[]).filter((n) => !this.buffers.has(n));
    const next = () => {
      const n = todo.pop();
      if (!n) return;
      this.buffer(n);
      window.setTimeout(next, 30);
    };
    window.setTimeout(next, 60);
  }

  private buffer(name: SampleName): AudioBuffer {
    let b = this.buffers.get(name);
    if (!b) {
      const ctx = this.ctx!;
      const data = SAMPLES[name](ctx.sampleRate);
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.getChannelData(0).set(data);
      this.buffers.set(name, b);
    }
    return b;
  }

  private engineVoice(ctx: AudioContext): EngineVoice {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const out = ctx.createGain();
    out.gain.value = 0;
    // Older Safari has no stereo panner; rivals are simply centred there.
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) filter.connect(out).connect(pan).connect(this.fx);
    else filter.connect(out).connect(this.fx);
    const layer = (name: SampleName) => {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer(name);
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(filter);
      src.start(0, Math.random());
      return [src, g] as const;
    };
    const [low, lowGain] = layer('engineLow');
    const [high, highGain] = layer('engineHigh');
    return { low, high, lowGain, highGain, filter, pan, out };
  }

  isMuted(): boolean {
    return audioPrefs.muted;
  }

  toggleMute(): boolean {
    audioPrefs.muted = !audioPrefs.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(audioPrefs.muted ? 0 : 0.9, this.ctx.currentTime, 0.04);
    saveAudioPrefs();
    return audioPrefs.muted;
  }

  toggleMusic(): boolean {
    audioPrefs.music = !audioPrefs.music;
    if (this.ctx) {
      this.musicBus.gain.setTargetAtTime(audioPrefs.music ? 0.5 : 0, this.ctx.currentTime, 0.08);
      if (audioPrefs.music && this.wantedTheme) this.music?.play(this.wantedTheme);
      else this.music?.stop();
    }
    saveAudioPrefs();
    return audioPrefs.music;
  }

  playMusic(theme: MusicTheme) {
    this.wantedTheme = theme;
    if (this.ctx && audioPrefs.music) this.music?.play(theme);
  }

  setMusicIntense(on: boolean) {
    this.music?.setIntense(on);
  }

  /** Lower the music behind the pause menu. */
  setPaused(paused: boolean) {
    if (this.ctx && audioPrefs.music) this.musicBus.gain.setTargetAtTime(paused ? 0.17 : 0.5, this.ctx.currentTime, 0.12);
  }

  // ---------- Continuous sounds ----------

  private driveEngine(v: EngineVoice, rpm: number, load: number, volume: number, smooth: number) {
    const now = this.ctx!.currentTime;
    const firing = 42 + rpm * 208;
    v.low.playbackRate.setTargetAtTime(firing / ENGINE_LOW_HZ, now, smooth);
    v.high.playbackRate.setTargetAtTime(firing / ENGINE_HIGH_HZ, now, smooth);
    const mix = Math.min(1, Math.max(0, (rpm - 0.25) / 0.5));
    v.lowGain.gain.setTargetAtTime(Math.cos((mix * Math.PI) / 2) * 0.95 + 0.12, now, 0.05);
    v.highGain.gain.setTargetAtTime(Math.sin((mix * Math.PI) / 2) * 0.8, now, 0.05);
    v.filter.frequency.setTargetAtTime(500 + rpm * 1900 + load * 2300, now, 0.06);
    v.out.gain.setTargetAtTime(volume, now, 0.06);
  }

  /** Call every frame while driving. */
  updateDriving(d: DrivingState, rivals: RivalSound[] = []) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const ratio = Math.min(1.1, Math.abs(d.speed) / d.topSpeed);

    // Automatic gearbox with a little hysteresis, so it does not hunt between two gears.
    if (ratio > GEARS[this.gear] && this.gear < 5) {
      this.gear++;
      this.shiftDip = now + 0.09;
      if (d.throttle > 0.3 && !d.airborne) this.play('gear', 0.35, 1, 0, 0);
    } else if (this.gear > 1 && ratio < GEARS[this.gear - 1] * 0.86) this.gear--;
    const lo = GEARS[this.gear - 1];
    const inGear = (ratio - lo) / (GEARS[this.gear] - lo);
    let rpm = this.gear === 1 ? 0.08 + inGear * 0.85 : 0.42 + inGear * 0.5;
    if (ratio < 0.02) rpm = 0.08 + d.throttle * 0.5; // revving on the grid
    if (d.airborne) rpm = Math.min(1.05, rpm + 0.2);
    if (d.boost) rpm += 0.1;
    const load = now < this.shiftDip ? 0 : Math.max(d.throttle, d.boost ? 1 : 0);
    this.driveEngine(this.engine, Math.max(0.05, rpm), load, 0.1 + load * 0.07 + rpm * 0.04, 0.045);

    const slip = d.airborne ? 0 : d.slip;
    this.loops.screech.gain.setTargetAtTime(slip * 0.17, now, slip > 0.05 ? 0.05 : 0.09);
    this.screechSrc.playbackRate.setTargetAtTime(0.82 + ratio * 0.3 + slip * 0.08, now, 0.1);
    this.loops.wind.gain.setTargetAtTime(Math.pow(ratio, 2.2) * 0.16 + (d.boost ? 0.07 : 0), now, 0.15);
    this.loops.scrape.gain.setTargetAtTime(d.scraping ? 0.2 : 0, now, 0.03);

    this.rivals.forEach((v, i) => {
      const r = rivals[i];
      if (!r || r.distance > 60) {
        v.out.gain.setTargetAtTime(0, now, 0.1);
        return;
      }
      const near = 1 / (1 + Math.pow(r.distance / 9, 2));
      const q = Math.min(1, r.speed / d.topSpeed);
      this.driveEngine(v, 0.3 + ((q * 4.3) % 1) * 0.45 + i * 0.05, 0.6, near * 0.15, 0.09);
      v.pan?.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, r.pan)), now, 0.06);
    });
  }

  /** Call every frame on the skateboard. All values 0..1. */
  updateSkating(s: { speed: number; rolling: boolean; grinding: number; sliding: number }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.min(1.2, s.speed);
    this.loops.roll.gain.setTargetAtTime(s.rolling ? 0.05 + v * 0.2 : 0, now, s.rolling ? 0.05 : 0.025);
    this.rollSrc.playbackRate.setTargetAtTime(0.65 + v * 0.65, now, 0.1);
    this.loops.wind.gain.setTargetAtTime(Math.pow(v, 2) * 0.17, now, 0.2);
    this.loops.scrape.gain.setTargetAtTime(s.grinding * 0.13, now, 0.03);
    this.loops.screech.gain.setTargetAtTime(s.sliding * 0.07, now, 0.06);
    this.screechSrc.playbackRate.setTargetAtTime(1.25, now, 0.1);
  }

  stopDriving() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const v of [this.engine, ...this.rivals]) v.out.gain.setTargetAtTime(0, now, 0.08);
    for (const name of ['screech', 'wind', 'scrape', 'roll'] as const) this.loops[name].gain.setTargetAtTime(0, now, 0.06);
    this.gear = 1;
  }

  setCrowd(level: number) {
    if (this.ctx) this.loops.crowd.gain.setTargetAtTime(level * 0.11, this.ctx.currentTime, 0.5);
  }

  // ---------- One-shots ----------

  private play(name: SampleName, volume: number, rate = 1, echo = 0, cooldownMs = 55) {
    if (audioPrefs.muted || !this.ctx || this.ctx.state !== 'running' || volume < 0.01) return;
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? -1e9) < cooldownMs) return;
    this.lastPlayed.set(name, now);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer(name);
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(this.fx);
    if (echo > 0) {
      const send = this.ctx.createGain();
      send.gain.value = echo;
      g.connect(send).connect(this.room);
    }
    src.start();
  }

  private vary(amount = 0.08) {
    return 1 + (Math.random() - 0.5) * 2 * amount;
  }

  playLaser(volume = 1) {
    this.play('laser', 0.26 * volume, this.vary(0.05), 0.2, 80);
  }
  playBullet() {
    this.play('bullet', 0.2, this.vary(0.1), 0.1, 65);
  }
  playMortar() {
    this.play('launch', 0.32, this.vary(), 0.2, 70);
  }
  playSaw() {
    this.play('saw', 0.13, this.vary(0.12), 0, 120);
  }
  playBoing() {
    this.play('spring', 0.38, this.vary(0.05), 0.1, 90);
  }
  playSkatePop(rate: number) {
    this.play('pop', 0.4, rate * this.vary(0.06), 0.06, 60);
  }
  /** Climbs a pentatonic scale while lights are picked up in a row. */
  playOrb(step: number) {
    const n = Math.min(step - 1, 14);
    this.play('pickup', 0.17, 0.75 * Math.pow(2, (Math.floor(n / 5) * 12 + [0, 2, 4, 7, 9][n % 5]) / 12), 0.2, 30);
  }
  playLanding(force: number) {
    this.play('land', 0.25 + 0.35 * Math.min(1, force), this.vary(), 0, 150);
  }
  playCrash(volume = 1) {
    this.play('crash', 0.42 * volume, this.vary(0.14), 0.15, 90);
  }
  playExplosion(volume = 1) {
    this.play('explosion', 0.62 * volume, this.vary(0.12), 0.35, 80);
  }
  playEmpThunder(volume = 1) {
    this.play('thunder', 0.6 * volume, this.vary(), 0.4, 200);
  }
  playBoost() {
    this.play('boost', 0.4, this.vary(0.05), 0.12, 150);
  }
  playCrowdCheer() {
    this.play('cheer', 0.3, this.vary(), 0.2, 900);
  }
  playLevelUp() {
    this.play('levelUp', 0.3, 1, 0.25, 200);
  }
  playUnlock() {
    this.play('unlock', 0.38, 1, 0.35, 500);
  }
  playExtractTick(progress: number) {
    this.play('tick', 0.3, 0.8 + progress * 0.8, 0, 260);
  }
  playBankSuccess() {
    this.play('bank', 0.32, 1, 0.25, 250);
  }
  playItemPickup() {
    this.play('pickup', 0.28, 1, 0.1, 120);
  }
  playItemLocked() {
    this.play('locked', 0.26, 1, 0.15, 150);
  }
  playCountdownBeep(isGo: boolean) {
    this.play(isGo ? 'go' : 'beep', 0.36, 1, 0.3, 200);
  }
  playLapFanfare(isFinal: boolean) {
    this.play(isFinal ? 'finalLap' : 'lap', 0.32, 1, 0.3, 400);
  }
  playVictoryFanfare() {
    this.play('unlock', 0.4, 0.94, 0.4, 500);
    this.play('cheer', 0.4, 1, 0.3, 900);
  }
}
