import * as THREE from 'three';

/** One cross-section of a lofted shell, looking along the car (+z = front). */
export interface BodyStation {
  z: number;
  /** Half width at the widest point. */
  w: number;
  /** Bottom and top height. */
  y0: number;
  y1: number;
  /** Superellipse exponent: 2 = round, 4+ = boxier with soft corners. */
  n?: number;
  /** How much narrower the top is than the waist, 0..1. */
  tuck?: number;
}

const RING = 28;

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

function sampleStations(st: BodyStation[], steps: number): Required<BodyStation>[] {
  const out: Required<BodyStation>[] = [];
  const at = (i: number) => {
    const s = st[THREE.MathUtils.clamp(i, 0, st.length - 1)];
    return { n: 3, tuck: 0.2, ...s };
  };
  for (let i = 0; i < st.length - 1; i++) {
    const [p, q, r, s] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const last = i === st.length - 2;
    for (let k = 0; k < steps + (last ? 1 : 0); k++) {
      const t = k / steps;
      const mix = (key: keyof BodyStation) => catmull(p[key], q[key], r[key], s[key], t);
      out.push({
        z: THREE.MathUtils.lerp(q.z, r.z, t),
        w: Math.max(mix('w'), 0.01),
        y0: mix('y0'),
        y1: mix('y1'),
        n: mix('n'),
        tuck: mix('tuck'),
      });
    }
  }
  return out;
}

function ringPoint(s: Required<BodyStation>, a: number): [number, number] {
  const c = Math.cos(a);
  const v = Math.sin(a);
  const e = 2 / s.n;
  const sy = Math.sign(v) * Math.pow(Math.abs(v), e);
  const x = s.w * Math.sign(c) * Math.pow(Math.abs(c), e) * (1 - s.tuck * Math.max(sy, 0));
  return [x, (s.y0 + s.y1) / 2 + ((s.y1 - s.y0) / 2) * sy];
}

/** Smooth closed shell through the stations (ordered rear to front). */
export function loftBody(stations: BodyStation[], steps = 6): THREE.BufferGeometry {
  const rows = sampleStations(stations, steps);
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of rows) {
    for (let j = 0; j < RING; j++) {
      const [x, y] = ringPoint(s, (j / RING) * Math.PI * 2);
      pos.push(x, y, s.z);
    }
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j;
      const b = i * RING + ((j + 1) % RING);
      idx.push(a, b, a + RING, b, b + RING, a + RING);
    }
  }
  for (const [row, flip] of [[0, true], [rows.length - 1, false]] as const) {
    const s = rows[row];
    const base = pos.length / 3;
    // Caps get their own ring so the edge stays crisp instead of being smoothed over
    for (let j = 0; j < RING; j++) pos.push(...(pos.slice((row * RING + j) * 3, (row * RING + j) * 3 + 3)));
    pos.push(0, (s.y0 + s.y1) / 2, s.z);
    for (let j = 0; j < RING; j++) {
      const a = base + j;
      const b = base + ((j + 1) % RING);
      if (flip) idx.push(base + RING, b, a);
      else idx.push(base + RING, a, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
