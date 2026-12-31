import * as THREE from 'three';

export type Key = [z: number, value: number];
type Fn = (z: number) => number;
type P2 = [number, number];

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Monotone cubic through the keys (any order): smooth, and never overshoots into a bulge. */
export function curve(keys: Key[]): Fn {
  const k = [...keys].sort((a, b) => a[0] - b[0]);
  const n = k.length;
  if (n === 1) return () => k[0][1];
  const d = k.slice(1).map((q, i) => (q[1] - k[i][1]) / (q[0] - k[i][0]));
  const m = k.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (z) => {
    if (z <= k[0][0]) return k[0][1];
    if (z >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (z > k[i + 1][0]) i++;
    const h = k[i + 1][0] - k[i][0];
    const t = (z - k[i][0]) / h;
    const [t2, t3] = [t * t, t * t * t];
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * k[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

export interface Arch {
  z: number;
  y: number;
  r: number;
  flare: number;
}

export interface ShellSpec {
  front: number;
  rear: number;
  /** Length over which the plan view rounds off towards the nose and the tail. */
  frontRound: number;
  rearRound: number;
  /** Plan-view squareness of each end: 2 = elliptical, 6+ = blunt. */
  frontBlunt: number;
  rearBlunt: number;
  /** All curves run along the car, +z = front. */
  halfWidth: Key[];
  sill: Key[];
  shoulder: Key[];
  /** Height of the centre line above (or below) the shoulder. */
  crown: Key[];
  /** Fore-aft lean of the ends by relative height 0..1, metres. */
  noseLean: Key[];
  tailLean: Key[];
  arches: Arch[];
  tuck: number;
  tumble: number;
  /** Height (relative) and depth of the character line. */
  crease: [at: number, depth: number];
  scoop?: { z: number; length: number; at: number; depth: number };
}

function finish(pos: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const m = g.clone().scale(-1, 1, 1);
  const n = m.attributes.position.count;
  const src = m.index ? Array.from(m.index.array) : Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < src.length; i += 3) [src[i], src[i + 1]] = [src[i + 1], src[i]];
  m.setIndex(src);
  return m;
}

type Surface = (p: number, q: number) => THREE.Vector3;

function surfaceNormal(map: Surface, p: number, q: number, out: THREE.Vector3): THREE.Vector3 {
  const e = 0.012;
  const a = map(p + e, q).sub(map(p - e, q));
  const b = map(p, q + e).sub(map(p, q - e));
  const n = a.cross(b);
  if (n.lengthSq() < 1e-14) return out.clone();
  n.normalize();
  return n.dot(out) < 0 ? n.negate() : n;
}

/**
 * Trim panel lying on a surface: fills the area between two edges given in surface coordinates.
 * `lift` raises it off the bodywork, `dish` sinks its middle.
 */
export function patch(
  map: Surface, a: (s: number) => P2, b: (s: number) => P2, out: THREE.Vector3, lift = 0.008, ns = 14, nt = 5
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let facing = 0;
  const grid: THREE.Vector3[] = [];
  for (let i = 0; i <= ns; i++) {
    const [pa, pb] = [a(i / ns), b(i / ns)];
    for (let j = 0; j <= nt; j++) {
      const [p, q] = [lerp(pa[0], pb[0], j / nt), lerp(pa[1], pb[1], j / nt)];
      const v = map(p, q).addScaledVector(surfaceNormal(map, p, q, out), lift);
      grid.push(v);
      pos.push(v.x, v.y, v.z);
      uv.push(i / ns, j / nt);
    }
  }
  const w = nt + 1;
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nt; j++) {
      const k = i * w + j;
      facing += grid[k + w].clone().sub(grid[k]).cross(grid[k + 1].clone().sub(grid[k])).dot(out);
    }
  }
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nt; j++) {
      const k = i * w + j;
      if (facing > 0) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
      else idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  }
  const g = finish(pos, idx);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Quadrilateral trim panel from its four corners, in order around the outline. */
export function quad(map: Surface, c: [P2, P2, P2, P2], out: THREE.Vector3, lift = 0.008, ns = 12, nt = 5): THREE.BufferGeometry {
  const on = (u: P2, v: P2) => (s: number): P2 => [lerp(u[0], v[0], s), lerp(u[1], v[1], s)];
  return patch(map, on(c[0], c[1]), on(c[3], c[2]), out, lift, ns, nt);
}

/** Thin strip following a path on a surface: shut lines, light signatures, pinstripes. */
export function strip(map: Surface, path: P2[], width: number, out: THREE.Vector3, lift = 0.006, per = 6): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const nor: THREE.Vector3[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < per + (i === path.length - 2 ? 1 : 0); k++) {
      const [p, q] = [lerp(path[i][0], path[i + 1][0], k / per), lerp(path[i][1], path[i + 1][1], k / per)];
      const n = surfaceNormal(map, p, q, out);
      nor.push(n);
      pts.push(map(p, q).addScaledVector(n, lift));
    }
  }
  const pos: number[] = [];
  const idx: number[] = [];
  pts.forEach((p, i) => {
    const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    const side = t.cross(nor[i]).normalize().multiplyScalar(width / 2);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  return finish(pos, idx);
}

/**
 * One continuous car skin: flanks, shoulders, bonnet and tail in a single surface, with the wheel
 * arches cut out of it and flared. Everything fixed to the body is placed through the same functions.
 */
export class CarShell {
  readonly halfWidth: Fn;
  readonly sill: Fn;
  readonly shoulder: Fn;
  readonly crown: Fn;
  private noseLean: Fn;
  private tailLean: Fn;

  constructor(readonly spec: ShellSpec) {
    this.halfWidth = curve(spec.halfWidth);
    this.sill = curve(spec.sill);
    this.shoulder = curve(spec.shoulder);
    this.crown = curve(spec.crown);
    this.noseLean = curve(spec.noseLean);
    this.tailLean = curve(spec.tailLean);
  }

  private plan(z: number): number {
    const s = this.spec;
    const round = (t: number, blunt: number) => Math.pow(Math.max(1 - Math.pow(clamp(t, 0, 1), blunt), 0), 1 / blunt);
    return round((z - (s.front - s.frontRound)) / s.frontRound, s.frontBlunt) * round((s.rear + s.rearRound - z) / s.rearRound, s.rearBlunt);
  }

  private lean(z: number, yn: number): number {
    const s = this.spec;
    return (
      this.noseLean(yn) * smoothstep(z, s.front - s.frontRound, s.front) + this.tailLean(yn) * (1 - smoothstep(z, s.rear, s.rear + s.rearRound))
    );
  }

  private relative(z: number, y: number): number {
    const low = this.sill(z);
    return clamp((y - low) / (this.shoulder(z) - low), 0, 1);
  }

  private flankX(z: number, y: number): number {
    const s = this.spec;
    const yn = this.relative(z, y);
    let f = 1 - s.tuck * Math.pow(Math.max(0, (0.42 - yn) / 0.42), 2) - s.tumble * Math.pow(Math.max(0, (yn - 0.5) / 0.5), 1.7);
    f -= 0.06 * (1 - Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (yn - 0.84) / 0.16), 2))));
    const [at, depth] = s.crease;
    f += depth * Math.max(0, 1 - Math.abs(yn - at) / (yn > at ? 0.07 : 0.24));
    if (s.scoop) {
      const c = s.scoop;
      f -= c.depth * Math.exp(-Math.pow((z - c.z) / c.length, 2)) * Math.exp(-Math.pow((yn - c.at) / 0.2, 2));
    }
    let x = this.halfWidth(z) * f;
    for (const a of s.arches) {
      const d = Math.hypot(z - a.z, y - a.y);
      const over = smoothstep(y, a.y - a.r * 0.5, a.y + a.r * 0.4);
      x += a.flare * Math.exp(-Math.pow((d - a.r) / 0.17, 2)) * (0.25 + 0.75 * over);
    }
    return x * this.plan(z);
  }

  /** Point on the flank; the flank wraps round both ends, so this also covers bumpers. */
  flank = (z: number, y: number): THREE.Vector3 => new THREE.Vector3(this.flankX(z, y), y, z + this.lean(z, this.relative(z, y)));

  /** Point on the bonnet, deck or tail: `t` runs from the centre line (0) to the shoulder (1). */
  top = (z: number, t: number): THREE.Vector3 => {
    const y = this.shoulder(z);
    const a = Math.abs(t);
    return new THREE.Vector3(this.flankX(z, y) * t, y + this.crown(z) * (1 - Math.pow(a, 2.6)), z + this.lean(z, 1));
  };

  /** Bonnet point by distance from the centre line. */
  topAt = (x: number, z: number): THREE.Vector3 => this.top(z, clamp(x / Math.max(this.flankX(z, this.shoulder(z)), 0.05), -1, 1));

  private end(x: number, y: number, dir: 1 | -1): THREE.Vector3 {
    const s = this.spec;
    let lo = dir > 0 ? s.front - s.frontRound : s.rear + s.rearRound;
    let hi = dir > 0 ? s.front : s.rear;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (this.flankX(mid, y) > Math.abs(x)) lo = mid;
      else hi = mid;
    }
    const p = this.flank(lo, y);
    p.x = x;
    return p;
  }

  nose = (x: number, y: number): THREE.Vector3 => this.end(x, y, 1);
  tail = (x: number, y: number): THREE.Vector3 => this.end(x, y, -1);

  /** Lower edge of the skin at `z`: the sill, or the wheel arch. */
  private edgeAt(z: number, arch?: Arch): number {
    return arch ? Math.max(this.sill(z), arch.y + Math.sqrt(Math.max(arch.r * arch.r - (z - arch.z) ** 2, 0))) : this.sill(z);
  }

  private columns(): { z: number; arch?: Arch }[] {
    const s = this.spec;
    const cols: { z: number; arch?: Arch }[] = [];
    const inArch = (z: number) => s.arches.some((a) => Math.abs(z - a.z) < a.r + 1e-4);
    const zf = s.front - s.frontRound;
    const zr = s.rear + s.rearRound;
    for (let i = 1; i <= 14; i++) {
      const c = Math.sin((i / 14) * Math.PI * 0.5);
      if (!inArch(zf + s.frontRound * c)) cols.push({ z: zf + s.frontRound * c });
      if (!inArch(zr - s.rearRound * c)) cols.push({ z: zr - s.rearRound * c });
    }
    for (let i = 0; i <= 34; i++) {
      const z = lerp(zr, zf, i / 34);
      if (!inArch(z)) cols.push({ z });
    }
    for (const a of s.arches) {
      cols.push({ z: a.z - a.r - 1e-4 }, { z: a.z + a.r + 1e-4 });
      for (let i = 0; i <= 18; i++) cols.push({ z: a.z - Math.cos((i / 18) * Math.PI) * a.r, arch: a });
    }
    return cols.sort((p, q) => p.z - q.z);
  }

  skin(): THREE.BufferGeometry {
    const cols = this.columns();
    const flankRows = [0, 0.06, 0.14, 0.24, 0.34, 0.42, 0.5, 0.56, 0.62, 0.66, 0.7, 0.74, 0.79, 0.84, 0.88, 0.92, 0.95, 0.975, 0.992, 1];
    const topRows = [0.97, 0.92, 0.85, 0.76, 0.66, 0.54, 0.42, 0.3, 0.18, 0.08, 0];
    const half = flankRows.length + topRows.length;
    const rows = half * 2 - 1;
    const pos: number[] = [];
    const idx: number[] = [];
    for (const { z, arch } of cols) {
      const [low, high] = [this.sill(z), this.shoulder(z)];
      const cut = this.edgeAt(z, arch);
      const pts = [
        ...flankRows.map((v) => this.flank(z, Math.max(lerp(low, high, v), cut))),
        ...topRows.map((t) => this.top(z, t)),
      ];
      for (let j = 0; j < rows; j++) {
        const p = pts[j < half ? j : rows - 1 - j];
        pos.push(j < half ? p.x : -p.x, p.y, p.z);
      }
    }
    for (let i = 0; i < cols.length - 1; i++) {
      for (let j = 0; j < rows - 1; j++) {
        const a = i * rows + j;
        const b = a + rows;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = finish(pos, idx);
    // Both halves meet on the centre line at the very ends; keep the shading continuous across it
    const n = g.attributes.normal;
    for (const i of [0, cols.length - 1]) {
      for (let j = 0; j < rows; j++) {
        const v = new THREE.Vector3(0, n.getY(i * rows + j), n.getZ(i * rows + j) || (i ? 1 : -1)).normalize();
        n.setXYZ(i * rows + j, v.x, v.y, v.z);
      }
    }
    return g;
  }

  /** Dark inner arches and floor that close the shell from below. */
  underside(tread: number): THREE.BufferGeometry {
    const pos: number[] = [];
    const idx: number[] = [];
    const cols = this.columns();
    cols.forEach(({ z, arch }, i) => {
      const y = this.edgeAt(z, arch);
      const x = Math.max(this.flankX(z, y) - 0.012, 0);
      const zz = z + this.lean(z, this.relative(z, y));
      const inner = Math.min(x, tread);
      const floor = this.sill(z) + 0.02;
      for (const s of [-1, 1]) pos.push(s * x, y, zz, s * inner, y, zz, s * inner, floor, zz, 0, floor, zz);
      if (i === 0) return;
      for (const o of [0, 4]) {
        for (let k = 0; k < 3; k++) {
          const a = (i - 1) * 8 + o + k;
          idx.push(a, a + 8, a + 1, a + 1, a + 8, a + 9);
        }
      }
    });
    return finish(pos, idx);
  }

  /** Raised moulding around a wheel arch. */
  archTrim(a: Arch, width: number, lift: number): THREE.BufferGeometry {
    const from = Math.asin(clamp((this.sill(a.z) - a.y) / a.r, -1, 0.9));
    const at = (r: number) => (s: number): P2 => {
      const th = lerp(from, Math.PI - from, s);
      return [a.z + Math.cos(th) * r, Math.max(a.y + Math.sin(th) * r, this.sill(a.z))];
    };
    return patch(this.flank, at(a.r), at(a.r + width), new THREE.Vector3(1, 0, 0), lift, 26, 3);
  }

  /** Flat blade following the plan outline: splitters, skirts and diffuser trays. */
  blade(z0: number, z1: number, out: number, y0: number, y1: number): THREE.BufferGeometry {
    const n = 26;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // Bunch the steps up towards a rounded end
      const z = z1 >= this.spec.front ? lerp(z0, z1, Math.sin(t * Math.PI * 0.5)) : z0 <= this.spec.rear ? lerp(z1, z0, Math.sin((1 - t) * Math.PI * 0.5)) : lerp(z0, z1, t);
      const y = this.sill(z) + 0.02;
      const x = this.flankX(z, y);
      const reach = x + out;
      const push = z >= this.spec.front - 1e-3 ? out : z <= this.spec.rear + 1e-3 ? -out : 0;
      const zz = z + this.lean(z, 0) + push;
      pos.push(-reach, y1, zz, reach, y1, zz, -reach, y0, zz, reach, y0, zz);
      if (i === 0) {
        idx.push(0, 1, 2, 1, 3, 2);
        continue;
      }
      const a = (i - 1) * 4;
      const b = i * 4;
      idx.push(a, b, a + 1, a + 1, b, b + 1, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2, a, a + 2, b, a + 2, b + 2, b, a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
      if (i === n) idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const g = finish(pos, idx).toNonIndexed();
    g.computeVertexNormals();
    return g;
  }
}

export interface GreenhouseSpec {
  halfWidth: Key[];
  base: Key[];
  roof: Key[];
  /** 2 = bubble canopy, 5+ = upright cabin with a flat roof. */
  square: number;
  /** How far the side glass leans in, 0..1. */
  lean: number;
}

/** Cabin surface: `a` runs over the car from the right belt line (0) to the left one (1). */
export class Greenhouse {
  readonly halfWidth: Fn;
  readonly base: Fn;
  readonly roof: Fn;
  readonly z0: number;
  readonly z1: number;

  constructor(private spec: GreenhouseSpec) {
    this.halfWidth = curve(spec.halfWidth);
    this.base = curve(spec.base);
    this.roof = curve(spec.roof);
    const zs = spec.roof.map((k) => k[0]);
    this.z0 = Math.min(...zs);
    this.z1 = Math.max(...zs);
  }

  at = (z: number, a: number): THREE.Vector3 => {
    const th = a * Math.PI;
    const e = 2 / this.spec.square;
    const up = Math.pow(Math.max(Math.sin(th), 0), e);
    const across = Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), e);
    const b = this.base(z);
    return new THREE.Vector3(this.halfWidth(z) * across * (1 - this.spec.lean * up), b + (this.roof(z) - b) * up, z);
  };

  glass(): THREE.BufferGeometry {
    return patch(this.at, (s) => [lerp(this.z0, this.z1, s), 0], (s) => [lerp(this.z0, this.z1, s), 1], new THREE.Vector3(0, 1, 0), 0, 40, 32);
  }
}

/** Wing section swept along x. `shape` gives chord, height and setback at -1..1 across the span. */
export function airfoil(
  span: number, chord: number, angle: number, shape: (u: number) => { chord?: number; y?: number; z?: number; angle?: number } = () => ({}), thick = 0.11
): THREE.BufferGeometry {
  const [ns, ring] = [18, 14];
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= ns; i++) {
    const u = (i / ns) * 2 - 1;
    const m = { chord: 1, y: 0, z: 0, angle: 0, ...shape(u) };
    const [c, s] = [Math.cos(angle + m.angle), Math.sin(angle + m.angle)];
    for (let j = 0; j < ring; j++) {
      const th = (j / ring) * Math.PI * 2;
      // Leading edge at +z, camber hollow on the upper side for downforce
      const x = Math.cos(th) * 0.5;
      const t = Math.sin(th) * thick * 0.5 * Math.sqrt(x + 0.5 + 0.08) - 0.10 * (0.25 - x * x);
      const L = chord * m.chord;
      pos.push((u * span) / 2, m.y + (t * c - x * s) * L, m.z + (x * c + t * s) * L);
    }
  }
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j;
      const b = i * ring + ((j + 1) % ring);
      idx.push(a, a + ring, b, b, a + ring, b + ring);
    }
  }
  return finish(pos, idx);
}

/** Flat plate cut from an outline in the car's side view (z, y), standing at `x`. */
export function sidePlate(outline: P2[], x: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).translate(0, 0, -thickness / 2).rotateY(Math.PI / 2).translate(x, 0, 0);
}

/** Flat plate cut from an outline seen from above (x, z). */
export function floorPlate(outline: P2[], y: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y + thickness, 0);
}

export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, flat = 1): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 8).scale(1, 1, flat);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** Angular armour: straight lofts between matching half sections, shaded facet by facet. */
export function armour(sections: { z: number; pts: P2[] }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  const n = sections[0].pts.length;
  const at = (s: { z: number; pts: P2[] }, j: number, m: number) => [s.pts[j][0] * m, s.pts[j][1], s.z];
  for (const m of [1, -1]) {
    const face = (a: number[], b: number[], c: number[]) => (m > 0 ? tri(a, b, c) : tri(b, a, c));
    for (let i = 0; i < sections.length - 1; i++) {
      const [p, q] = [sections[i], sections[i + 1]];
      for (let j = 0; j < n - 1; j++) {
        face(at(p, j, m), at(p, j + 1, m), at(q, j, m));
        face(at(p, j + 1, m), at(q, j + 1, m), at(q, j, m));
      }
    }
    for (const [s, end] of [[sections[0], false], [sections[sections.length - 1], true]] as const) {
      for (let j = 1; j < n - 1; j++) {
        if (end) face(at(s, 0, m), at(s, j, m), at(s, j + 1, m));
        else face(at(s, 0, m), at(s, j + 1, m), at(s, j, m));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
