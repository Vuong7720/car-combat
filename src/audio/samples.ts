/**
 * Every sound in the game is computed here as raw samples, so there is nothing to download.
 * Pure functions of the sample rate: no Web Audio in this file.
 */
const TAU = Math.PI * 2;

export type Render = (sr: number) => Float32Array;

const noise = () => Math.random() * 2 - 1;
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
const decay = (t: number, tau: number) => Math.exp(-t / tau);

/** Two-pole state-variable filter; `f` may change every sample. */
function svf(sr: number) {
  let low = 0;
  let band = 0;
  return (x: number, f: number, res = 0.7) => {
    const k = 2 * Math.sin((Math.PI * Math.min(f, sr / 6)) / sr);
    low += k * band;
    const high = x - low - res * band;
    band += k * high;
    return { low, band, high };
  };
}

function make(seconds: number, level: number, fn: (sr: number) => (t: number) => number): Render {
  return (sr) => {
    const n = Math.floor(sr * seconds);
    const out = new Float32Array(n);
    const f = fn(sr);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      out[i] = f(i / sr);
      peak = Math.max(peak, Math.abs(out[i]));
    }
    const fade = Math.min(n, Math.floor(sr * 0.008));
    for (let i = 0; i < n; i++) out[i] *= (level / (peak || 1)) * Math.min(1, (n - 1 - i) / fade);
    return out;
  };
}

/** Crossfade the tail into the head so the buffer can loop without a click. */
function loop(seconds: number, level: number, fn: (sr: number) => (t: number) => number): Render {
  const overlap = 0.15;
  return (sr) => {
    const raw = make(seconds + overlap + 0.01, level, fn)(sr);
    const n = Math.floor(sr * seconds);
    const m = Math.floor(sr * overlap);
    const out = raw.slice(0, n);
    for (let i = 0; i < m; i++) {
      const k = i / m;
      out[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k);
    }
    return out;
  };
}

/** Sine whose pitch glides; keeps phase continuous. */
function glide(sr: number) {
  let ph = 0;
  return (f: number) => {
    ph += (f / sr) * TAU;
    return Math.sin(ph);
  };
}

const tone = (f: number, t: number, bright = 0.3) =>
  Math.sin(TAU * f * t) + bright * Math.sin(TAU * f * 2 * t) + bright * 0.5 * Math.sin(TAU * f * 3 * t);

/** A run of notes, each a soft mallet with a little sparkle. */
const chime = (notes: number[], gap: number, ring: number, level: number): Render =>
  make(notes.length * gap + ring * 3, level, () => (t) => {
    let v = 0;
    notes.forEach((f, i) => {
      const u = t - i * gap;
      if (u >= 0) v += tone(f, u, 0.35) * decay(u, ring) * Math.min(1, u * 300) + 0.18 * Math.sin(TAU * f * 5.4 * u) * decay(u, 0.03);
    });
    return v;
  });

/**
 * One loop of a running engine: every firing rings the exhaust, and each cylinder is slightly
 * different, which is what separates an engine from a buzzer.
 */
function engine(firingHz: number, body: [number, number, number][], grit: number): Render {
  return (sr) => {
    const n = Math.floor(sr * 1.2);
    const out = new Float32Array(n);
    const firings = Math.round(firingHz * 1.2);
    const cyl = [1, 0.78, 0.93, 0.7, 0.98, 0.82, 0.88, 0.74];
    for (let k = 0; k < firings; k++) {
      const start = Math.floor(((k + (k % 2 ? 0.045 : 0)) / firings) * n);
      const amp = cyl[k % 8] * (0.94 + Math.random() * 0.12);
      const len = Math.floor(sr * 0.05);
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        let v = noise() * grit * decay(t, 0.004);
        for (const [f, a, tau] of body) v += a * Math.sin(TAU * f * t) * decay(t, tau);
        out[(start + i) % n] += v * amp * Math.min(1, t * 2500);
      }
    }
    const raw = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      out[i] = Math.tanh((out[i] / raw) * 2.2);
      peak = Math.max(peak, Math.abs(out[i]));
    }
    for (let i = 0; i < n; i++) out[i] *= 0.8 / peak;
    return out;
  };
}

/** Firing rates the two engine loops were recorded at. */
export const ENGINE_LOW_HZ = 70;
export const ENGINE_HIGH_HZ = 170;

export const SAMPLES = {
  engineLow: engine(ENGINE_LOW_HZ, [[78, 1, 0.022], [165, 0.7, 0.014], [420, 0.28, 0.007]], 0.35),
  engineHigh: engine(ENGINE_HIGH_HZ, [[180, 0.8, 0.012], [520, 0.75, 0.007], [1350, 0.32, 0.0035]], 0.5),

  /** Rubber on asphalt: a wavering squeal over a bed of scrub noise. */
  screech: loop(1.6, 0.7, (sr) => {
    const [a, b] = [svf(sr), svf(sr)];
    const [s1, s2] = [glide(sr), glide(sr)];
    let drift = 0;
    return (t) => {
      drift += (noise() * 60 - drift) * 0.0025;
      const f = 860 + drift * 60 + 40 * Math.sin(TAU * 5 * t);
      const squeal = s1(f) + 0.7 * s2(f * 1.52) + 0.3 * Math.sin(TAU * 27 * t) * s1(f);
      return Math.tanh(squeal * 0.55) * 0.4 + a(noise(), 1150, 0.25).band * 0.7 + b(noise(), 420, 0.8).band * 0.35;
    };
  }),
  wind: loop(2.4, 0.7, (sr) => {
    const f = svf(sr);
    return (t) => f(noise(), 430 + 150 * Math.sin((TAU * t) / 2.4), 0.6).low;
  }),
  /** Enchanted board in flight: a beating low chord under a breath of air. Whole cycles fit the loop. */
  roll: loop(1.7, 0.8, (sr) => {
    const [a, b] = [svf(sr), svf(sr)];
    const tone = (cycles: number, t: number) => Math.sin((TAU * cycles * t) / 1.7);
    return (t) => {
      const chord = tone(187, t) * 0.5 + tone(192, t) * 0.4 + tone(281, t) * 0.25 + tone(374, t) * 0.16 + tone(752, t) * 0.05;
      return chord * (0.8 + 0.2 * tone(9, t)) + a(noise(), 240, 0.7).low * 0.5 + b(noise(), 1500, 0.35).band * 0.14;
    };
  }),
  /** Tail of the board smacking the ground. */
  pop: make(0.16, 0.9, (sr) => {
    const [s, f] = [glide(sr), svf(sr)];
    return (t) => s(190 + 260 * decay(t, 0.008)) * decay(t, 0.022) + f(noise(), 1900, 0.4).band * decay(t, 0.012) * 1.2;
  }),
  scrape: loop(0.9, 0.7, (sr) => {
    const [a, b] = [svf(sr), svf(sr)];
    return (t) => {
      const chatter = 0.55 + 0.45 * Math.sign(Math.sin(TAU * 31 * t) + 0.4 * noise());
      return (a(noise(), 2300, 0.18).band + b(noise(), 3700, 0.15).band * 0.6) * chatter;
    };
  }),
  crowd: loop(4, 0.7, (sr) => {
    const [fs, soft] = [[svf(sr), svf(sr), svf(sr)], svf(sr)];
    return (t) => {
      const swell = 0.7 + 0.3 * Math.sin((TAU * t) / 4) * Math.sin((TAU * t) / 2);
      const x = soft(noise(), 1700, 0.9).low;
      return (fs[0](x, 520, 0.45).band + 0.8 * fs[1](x, 980, 0.4).band + 0.35 * fs[2](x, 2300, 0.5).band) * swell;
    };
  }),

  explosion: make(2.2, 1, (sr) => {
    const [boom, body, air] = [glide(sr), svf(sr), svf(sr)];
    let crackle = 0;
    return (t) => {
      if (Math.random() < 26 / sr) crackle = 0.5 + Math.random() * 0.5;
      crackle *= 0.9965;
      const sub = boom(30 + 75 * decay(t, 0.09)) * decay(t, 0.4) * 1.3;
      const roar = body(noise(), 110 + 2600 * decay(t, 0.13), 0.9).low * decay(t, 0.42) * 2;
      const debris = air(noise() * crackle, 1700, 0.5).band * decay(t, 0.7) * 0.7;
      return Math.tanh((sub + roar + debris) * 1.5);
    };
  }),
  crash: make(0.55, 0.9, (sr) => {
    const [f, g, thud] = [svf(sr), svf(sr), glide(sr)];
    const partials = [412, 733, 1187, 1930, 2741];
    return (t) => {
      let metal = 0;
      partials.forEach((p, i) => (metal += Math.sin(TAU * p * t + i) * decay(t, 0.09 / (1 + i * 0.35))));
      const crunch = f(noise(), 300 + 2600 * decay(t, 0.05), 0.6).low * decay(t, 0.1);
      const glass = t > 0.05 ? g(noise(), 5200, 0.3).band * decay(t - 0.05, 0.09) * 0.25 : 0;
      return Math.tanh(thud(48 + 90 * decay(t, 0.03)) * decay(t, 0.1) * 1.1 + crunch * 1.6 + metal * 0.2 + glass);
    };
  }),
  thunder: make(2.6, 1, (sr) => {
    const [a, b] = [svf(sr), svf(sr)];
    return (t) => {
      const crack = b(noise(), 3800 * decay(t, 0.12) + 500, 0.5).band * decay(t, 0.09) * 1.7;
      const roll = a(noise(), 90 + 700 * decay(t, 0.25), 0.8).low * decay(t, 0.75) * (0.7 + 0.5 * Math.sin(t * 17) * Math.sin(t * 7.3)) * 2.4;
      const buzz = Math.sign(Math.sin(TAU * 118 * t)) * noise() * decay(t, 0.14) * 0.5;
      return Math.tanh(crack + roll + buzz);
    };
  }),
  bullet: make(0.16, 0.8, (sr) => {
    const [f, s] = [svf(sr), glide(sr)];
    return (t) => f(noise(), 700 + 5000 * decay(t, 0.012), 0.6).low * decay(t, 0.026) * 1.4 + s(90 + 260 * decay(t, 0.02)) * decay(t, 0.035);
  }),
  laser: make(0.5, 0.8, (sr) => {
    const [a, b, f] = [glide(sr), glide(sr), svf(sr)];
    return (t) => {
      const p = 170 + 1900 * decay(t, 0.055);
      return (a(p + 240 * b(p * 0.5)) * decay(t, 0.12) + f(noise(), 2400, 0.3).band * decay(t, 0.05) * 0.4) * Math.min(1, t * 700);
    };
  }),
  launch: make(0.9, 0.9, (sr) => {
    const [f, s] = [svf(sr), glide(sr)];
    return (t) => {
      const env = Math.min(1, t * 60) * decay(t, 0.28);
      return s(60 + 100 * decay(t, 0.05)) * decay(t, 0.12) + f(noise(), 500 + 2200 * Math.min(1, t * 5) * decay(t, 0.5), 0.5).band * env * 1.5;
    };
  }),
  saw: make(0.16, 0.7, (sr) => {
    const f = svf(sr);
    return (t) => f(noise() * (0.6 + 0.4 * Math.sin(TAU * 95 * t)) + 0.5 * Math.sin(TAU * 1650 * t), 2700, 0.2).band * Math.sin((Math.PI * t) / 0.16);
  }),
  spring: make(0.45, 0.8, (sr) => {
    const [s, f] = [glide(sr), svf(sr)];
    return (t) => s(85 + 130 * t * 3) * decay(t, 0.11) + f(noise(), 1200 + 2000 * t, 0.5).band * decay(t, 0.12) * 0.7 + Math.sin(TAU * 610 * t) * decay(t, 0.05) * 0.25;
  }),
  boost: make(1.1, 0.9, (sr) => {
    const [f, g, s] = [svf(sr), svf(sr), glide(sr)];
    return (t) => {
      const env = Math.min(1, t * 22) * decay(t, 0.36);
      const hiss = f(noise(), 600 + 1700 * Math.min(1, t * 4), 0.4).band * env;
      return hiss * 1.1 + g(noise(), 160, 0.6).low * env * 1.6 + s(60 + 260 * Math.min(1, t * 3)) * env * 0.35;
    };
  }),
  gear: make(0.13, 0.7, (sr) => {
    const f = svf(sr);
    return (t) => f(noise(), 420 + 1500 * decay(t, 0.015), 0.5).low * decay(t, 0.03);
  }),
  land: make(0.35, 0.9, (sr) => {
    const [s, f] = [glide(sr), svf(sr)];
    return (t) => s(42 + 70 * decay(t, 0.03)) * decay(t, 0.09) + f(noise(), 900, 0.7).low * decay(t, 0.05) * 0.8;
  }),
  cheer: make(2.4, 0.8, (sr) => {
    const [a, b, c, soft] = [svf(sr), svf(sr), svf(sr), svf(sr)];
    return (t) => {
      const env = Math.min(1, t * 5) * decay(Math.max(0, t - 0.5), 0.65);
      const x = soft(noise(), 2100, 0.9).low;
      return (a(x, 620 + 260 * Math.min(1, t * 2), 0.3).band + b(x, 1250, 0.3).band * 0.8 + c(x, 2700, 0.5).band * 0.35) * env;
    };
  }),
  beep: make(0.32, 0.6, () => (t) => tone(440, t, 0.4) * decay(t, 0.09) * Math.min(1, t * 400)),
  go: make(0.9, 0.7, () => (t) => (tone(880, t, 0.4) + 0.6 * tone(1318.5, t, 0.3)) * decay(t, 0.26) * Math.min(1, t * 400)),
  tick: make(0.12, 0.5, () => (t) => tone(620, t, 0.3) * decay(t, 0.025) * Math.min(1, t * 900)),
  pickup: chime([659.25, 987.77], 0.06, 0.09, 0.6),
  locked: chime([783.99, 1174.66, 1567.98], 0.05, 0.12, 0.6),
  levelUp: chime([523.25, 659.25, 783.99, 1046.5], 0.07, 0.17, 0.6),
  bank: chime([587.33, 739.99, 880, 1174.66], 0.06, 0.2, 0.6),
  lap: chime([659.25, 783.99, 1046.5], 0.09, 0.2, 0.6),
  finalLap: chime([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.08, 0.22, 0.6),
  unlock: chime([392, 523.25, 659.25, 783.99, 1046.5, 1567.98], 0.09, 0.34, 0.65),

  // Drum kit
  kick: make(0.34, 1, (sr) => {
    const s = glide(sr);
    return (t) => Math.tanh(1.6 * s(46 + 150 * decay(t, 0.022)) * decay(t, 0.12)) + noise() * decay(t, 0.002) * 0.3;
  }),
  snare: make(0.26, 0.9, (sr) => {
    const [f, s] = [svf(sr), glide(sr)];
    return (t) => f(noise(), 2600, 0.7).band * decay(t, 0.065) + s(180 + 70 * decay(t, 0.015)) * decay(t, 0.05) * 0.6;
  }),
  clap: make(0.3, 0.8, (sr) => {
    const f = svf(sr);
    return (t) => {
      const hits = [0, 0.011, 0.023].reduce((v, o) => v + (t >= o ? decay(t - o, 0.006) : 0), 0) + (t > 0.03 ? decay(t - 0.03, 0.06) * 0.8 : 0);
      return f(noise(), 1500, 0.35).band * hits;
    };
  }),
  hat: make(0.07, 0.5, (sr) => {
    const f = svf(sr);
    return (t) => f(noise(), 7400, 0.6).high * decay(t, 0.012);
  }),
  openHat: make(0.3, 0.5, (sr) => {
    const f = svf(sr);
    return (t) => f(noise(), 6800, 0.6).high * decay(t, 0.075);
  }),
  tom: make(0.4, 0.9, (sr) => {
    const s = glide(sr);
    return (t) => s(95 + 90 * decay(t, 0.04)) * decay(t, 0.12);
  }),
  crashCym: make(1.8, 0.6, (sr) => {
    const f = svf(sr);
    return (t) => f(noise(), 5200, 0.8).high * decay(t, 0.42);
  }),
} satisfies Record<string, Render>;

export type SampleName = keyof typeof SAMPLES;

/** Short outdoor echo used as the reverb impulse, one channel at a time. */
export function reverbImpulse(sr: number, seconds = 1.5): Float32Array {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    lp += (noise() - lp) * lerp(0.7, 0.12, t / seconds);
    out[i] = lp * decay(t, seconds * 0.24) * Math.min(1, t * 120);
  }
  return out;
}
