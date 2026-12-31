import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { valueNoise } from '../sceneryKit';
import { TreePlan } from '../wonders';

/** A card of photographed leaves. */
export interface Card {
  at: THREE.Vector3;
  /** Direction the leaves face, used for lighting. */
  out: THREE.Vector3;
  size: number;
  shade: THREE.Color;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

export function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

interface TubeShape {
  r0: number;
  r1: number;
  sides: number;
  segs: number;
  /** Extra radius where the limb leaves its parent. */
  collar?: number;
  /** How far the limb wanders off its smooth path, in metres. */
  wander?: number;
}

/** A crooked, tapering limb. `uv.x` is in metres and `uv.y` goes once around, as the bark shader expects. */
function gnarled(points: THREE.Vector3[], o: TubeShape): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const length = curve.getLength();
  const seed = points[0].x * 0.37 + points[0].z * 0.71 + points[points.length - 1].y;
  const path: THREE.Vector3[] = [];
  for (let i = 0; i <= o.segs; i++) {
    const s = i / o.segs;
    const p = curve.getPointAt(s);
    const k = (o.wander ?? 0) * 2 * Math.min(1, s * 4) * Math.min(1, (1 - s) * 5);
    const m = s * length * 0.09 + seed;
    path.push(p.add(V(valueNoise(m, 3) - 0.5, (valueNoise(m, 41) - 0.5) * 0.8, valueNoise(m, 87) - 0.5).multiplyScalar(k)));
  }
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const along = V(0, 0, 0);
  const u = V(0.31, 0.2, 0.9);
  const w = V(0, 0, 0);
  for (let i = 0; i <= o.segs; i++) {
    const s = i / o.segs;
    along.subVectors(path[Math.min(i + 1, o.segs)], path[Math.max(i - 1, 0)]).normalize();
    u.addScaledVector(along, -u.dot(along)).normalize();
    w.crossVectors(along, u);
    const r = o.r1 + (o.r0 - o.r1) * Math.pow(1 - s, 1.25) + (o.collar ?? 0) * Math.exp(-s * 11);
    for (let j = 0; j <= o.sides; j++) {
      const a = (j / o.sides) * TAU;
      const knot = 0.86 + 0.34 * valueNoise(Math.cos(a) * 1.3 + s * length * 0.13 + seed, Math.sin(a) * 1.3 + 20);
      const p = path[i].clone().addScaledVector(u, Math.cos(a) * r * knot).addScaledVector(w, Math.sin(a) * r * knot);
      pos.push(p.x, p.y, p.z);
      uv.push(s * length + seed, j / o.sides);
      if (i < o.segs && j < o.sides) {
        const p0 = i * (o.sides + 1) + j;
        const q = p0 + o.sides + 1;
        idx.push(p0, p0 + 1, q, p0 + 1, q + 1, q);
      }
    }
  }
  return solid(pos, uv, idx, Math.max(1, Math.round((o.r0 * TAU) / 11)), o.sides);
}

function solid(pos: number[], uv: number[], idx: number[], girth: number, sides: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The first and last vertex of a ring share a place: share the normal too, or a seam shows
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i += sides + 1) {
    const m = V(n.getX(i) + n.getX(i + sides), n.getY(i) + n.getY(i + sides), n.getZ(i) + n.getZ(i + sides)).normalize();
    n.setXYZ(i, m.x, m.y, m.z);
    n.setXYZ(i + sides, m.x, m.y, m.z);
  }
  return g.setAttribute('aGirth', new THREE.Float32BufferAttribute(new Array(n.count).fill(girth), 1));
}

/** Point on the skin of the trunk: buttresses at the foot, twisted folds above, closed at the top. */
function trunkSkin(plan: TreePlan, t: number, a: number, lift = 0): THREE.Vector3 {
  const flare = Math.exp(-t * 6.5);
  const twist = a + t * 1.5;
  const lobes = Math.pow(0.5 + 0.5 * Math.cos(twist * 7), 1.6);
  const warp = valueNoise(Math.cos(a) * 2 + 9, Math.sin(a) * 2 + t * 7);
  const fold = Math.pow(1 - Math.abs(Math.sin(twist * 8.5 + warp * 5)), 2);
  const vein = Math.pow(1 - Math.abs(Math.sin(twist * 19 - warp * 7 + t * 5)), 2);
  let r = 11.8 - t * 3.4 + flare * (6 + 14 * lobes) + lobes * 1.8 + warp * 2.4 - fold * (1.5 + flare * 1.8) - vein * 0.55;
  r *= 1 - THREE.MathUtils.smoothstep(t, 0.74, 1.08);
  const lean = Math.sin(Math.min(t, 1) * Math.PI * 0.5) * t;
  return V(plan.foot.x + Math.cos(a) * (r + lift) + plan.top.x * lean, plan.foot.y + t * plan.height - 9 * (1 - t), plan.foot.z + Math.sin(a) * (r + lift) + plan.top.y * lean);
}

function trunk(plan: TreePlan): THREE.BufferGeometry {
  const [rings, sides] = [64, 128];
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = (i / rings) * 1.08;
    for (let j = 0; j <= sides; j++) {
      const p = trunkSkin(plan, t, ((j % sides) / sides) * TAU);
      pos.push(p.x, p.y, p.z);
      uv.push(t * plan.height, j / sides);
      if (i < rings && j < sides) {
        const p0 = i * (sides + 1) + j;
        const q = p0 + sides + 1;
        idx.push(p0, q, p0 + 1, p0 + 1, q, q + 1);
      }
    }
  }
  return solid(pos, uv, idx, 7, sides);
}

/** End of a branch: a fan of twigs with leaves gathered at their tips, one unit long, growing along +z. */
function spray(seed: number, cardsOf: (cards: Card[], rand: () => number) => THREE.BufferGeometry): THREE.BufferGeometry {
  const rand = seeded(seed);
  const cards: Card[] = [];
  const wood: THREE.BufferGeometry[] = [];
  const twigs = 7;
  for (let i = 0; i < twigs; i++) {
    const side = ((i + 0.5) / twigs - 0.5) * 2.3 + (rand() - 0.5) * 0.35;
    const len = (0.62 + rand() * 0.42) * (1 - Math.abs(side) * 0.16);
    const tip = V(Math.sin(side) * len, 0.05 + (rand() - 0.35) * 0.42, Math.cos(side) * len);
    const mid = tip.clone().multiplyScalar(0.5).add(V(0, 0.07, 0));
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0, -0.03), mid, tip]), 4, 0.011, 3, false);
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < c.length; k += 3) c.set([0.36, 0.28, 0.21], k);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('aCard', new THREE.BufferAttribute(new Float32Array(c.length / 3), 1));
    wood.push(g);
    for (const [s, n] of [[1, 3], [0.62, 2]]) {
      for (let k = 0; k < n; k++) {
        const at = (s === 1 ? tip : mid.clone().lerp(tip, 0.3)).clone().add(V(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).multiplyScalar(0.36));
        const out = at.clone().sub(V(0, -0.1, 0.4)).normalize().add(V(0, 0.55, 0)).normalize();
        cards.push({ at, out, size: 0.29 + rand() * 0.15, shade: new THREE.Color().setScalar(0.7 + 0.35 * s * rand() + 0.6 * Math.max(0, at.y)) });
      }
    }
  }
  return mergeGeometries([...wood, cardsOf(cards, rand)]);
}

export interface HdTree {
  wood: THREE.BufferGeometry;
  /** Branch ends, each with the places it grows. */
  sprays: { geo: THREE.BufferGeometry; at: THREE.Matrix4[] }[];
  ivy: THREE.BufferGeometry;
  falls: THREE.BufferGeometry;
}

/**
 * The World Tree with an open crown. Great boughs follow the standard tree, so everything that was laid
 * out around it still fits; each forks three more times and only the last twigs carry leaves.
 */
export function growWorldTree(plan: TreePlan, cardsOf: (cards: Card[], rand: () => number) => THREE.BufferGeometry): HdTree {
  const rand = seeded(2024);
  const wood: THREE.BufferGeometry[] = [trunk(plan)];
  const sprays = [11, 23, 57].map((s) => ({ geo: spray(s, cardsOf), at: [] as THREE.Matrix4[] }));
  const dummy = new THREE.Object3D();

  const leafy = (at: THREE.Vector3, dir: THREE.Vector3, size: number) => {
    dummy.position.copy(at);
    dummy.rotation.set((rand() - 0.5) * 0.5 - Math.asin(THREE.MathUtils.clamp(dir.y, -0.5, 0.7)) * 0.6, Math.atan2(dir.x, dir.z), (rand() - 0.5) * 0.7, 'YXZ');
    dummy.scale.set(size * (rand() < 0.5 ? -1 : 1), size, size);
    dummy.updateMatrix();
    sprays[Math.floor(rand() * 3)].at.push(dummy.matrix.clone());
  };
  /** Branch leaving `from` along `dir`, bending up towards the light. */
  const reachOut = (from: THREE.Vector3, dir: THREE.Vector3, len: number) => {
    const end = from.clone().addScaledVector(dir, len);
    const mid = from.clone().lerp(end, 0.5).add(V((rand() - 0.5) * len * 0.22, -len * 0.05, (rand() - 0.5) * len * 0.22));
    return [from, mid, end];
  };
  const turned = (d: THREE.Vector3, yaw: number, lift: number) => {
    const a = Math.atan2(d.z, d.x) + yaw;
    return V(Math.cos(a), lift, Math.sin(a)).normalize();
  };
  const tangentOf = (c: THREE.CatmullRomCurve3, s: number) => c.getTangentAt(s);

  /** A limb with its forks and leaves. */
  const branch = (pts: THREE.Vector3[], r0: number) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const len = curve.getLength();
    wood.push(gnarled(pts, { r0, r1: 0.3, sides: 8, segs: 10, collar: r0 * 0.35, wander: 1.6 }));
    const forks = Math.max(3, Math.round(len / 10.5));
    for (let i = 0; i < forks; i++) {
      const s = 0.34 + (0.64 * (i + rand() * 0.6)) / forks;
      const dir = turned(tangentOf(curve, s), (i % 2 ? 1 : -1) * (0.55 + rand() * 0.6), 0.05 + rand() * 0.65);
      const twig = reachOut(curve.getPointAt(s), dir, 8 + rand() * 7);
      wood.push(gnarled(twig, { r0: 0.62, r1: 0.12, sides: 5, segs: 5, wander: 0.6 }));
      leafy(twig[2], dir, 9.5 + rand() * 4.5);
      if (rand() < 0.2) leafy(twig[1], turned(dir, rand() < 0.5 ? 1 : -1, 0.2), 6.5 + rand() * 2.5);
    }
    leafy(curve.getPointAt(1), tangentOf(curve, 1), 11 + rand() * 4);
  };

  for (const { points, radius, limbs } of plan.boughs) {
    wood.push(gnarled(points, { r0: radius, r1: 0.7, sides: 18, segs: 30, collar: 3.4, wander: 3.4 }));
    for (const l of limbs) branch(l, 1.9);
    const curve = new THREE.CatmullRomCurve3(points);
    for (const [s, yaw] of [[0.36, -1.0], [0.66, 0.8], [0.68, -0.75], [0.9, 0.5], [0.92, -0.5]]) {
      const dir = turned(tangentOf(curve, s), yaw + (rand() - 0.5) * 0.4, 0.15 + rand() * 0.6);
      branch(reachOut(curve.getPointAt(s), dir, 20 + rand() * 12), 1.5);
    }
    leafy(curve.getPointAt(1), tangentOf(curve, 1), 14);
  }
  // Leaders: the trunk divides at the top and carries on upwards
  const crownFoot = trunkSkin(plan, 0.78, 0, -9.5);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rand() * 0.5;
    const spread = 16 + rand() * 26;
    const tall = 84 - spread * 0.55 + rand() * 8;
    const at = (s: number) => crownFoot.clone().add(V(Math.cos(a + s * 0.5) * (2 + spread * s * s), tall * Math.pow(s, 0.85), Math.sin(a + s * 0.5) * (2 + spread * s * s)));
    const pts = [at(0), at(0.33), at(0.66), at(1)];
    wood.push(gnarled(pts, { r0: 5.4, r1: 0.6, sides: 16, segs: 24, collar: 1.5, wander: 2.6 }));
    const curve = new THREE.CatmullRomCurve3(pts);
    for (const s of [0.5, 0.68, 0.88]) {
      const out = turned(V(Math.cos(a), 0, Math.sin(a)), (rand() - 0.5) * 3.4, 0.25 + rand() * 0.6);
      branch(reachOut(curve.getPointAt(s), out, 17 + rand() * 12), 1.4);
    }
    leafy(pts[3], V(Math.cos(a), 0.6, Math.sin(a)), 14);
  }
  for (const r of plan.roots) wood.push(gnarled(r, { r0: 5.6, r1: 0.7, sides: 14, segs: 36, wander: 1.4 }));

  // Ivy climbing the trunk in ragged ribbons
  const leaves: Card[] = [];
  for (let k = 0; k < 9; k++) {
    let a = (k / 9) * TAU + rand();
    const upTo = 0.35 + rand() * 0.5;
    for (let t = 0.05; t < upTo; t += 0.0085) {
      a += (rand() - 0.5) * 0.1;
      const wide = 0.24 * (1 - t / upTo) + 0.05;
      const [q, h] = [a + (rand() - 0.5) * wide, t + rand() * 0.01];
      const at = trunkSkin(plan, h, q, 0.35);
      leaves.push({ at, out: V(Math.cos(q), 0.35, Math.sin(q)).normalize(), size: 2.3 + rand() * 1.7, shade: new THREE.Color().setScalar(0.65 + rand() * 0.6) });
    }
  }

  // Two sheets at right angles, so that a fall never shows its bare edge
  const falls = plan.springs.flatMap((s) => [0, 1].map((turn) => ({ ...s, turn }))).map(({ from, dir, ground, turn }) => {
    const g = new THREE.PlaneGeometry(1, 1, 5, 24);
    const p = g.attributes.position;
    const drop = from.y - ground;
    for (let i = 0; i < p.count; i++) {
      const [u, t] = [p.getX(i), 0.5 - p.getY(i)];
      const out = 1.5 + Math.sqrt(t) * 7 + (0.25 - u * u) * 1.2;
      const across = u * (4.5 + t * 15) * (turn ? 0.6 : 1);
      const [ax, az] = turn ? [dir.x, dir.z] : [-dir.z, dir.x];
      p.setXYZ(i, from.x + dir.x * out + ax * across, from.y + 1.2 - t * drop, from.z + dir.z * out + az * across);
    }
    return g;
  });
  const merged = mergeGeometries(wood);
  wood.forEach((g) => g.dispose());
  return { wood: merged, sprays, ivy: cardsOf(leaves, rand), falls: mergeGeometries(falls) };
}
