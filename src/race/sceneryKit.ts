import * as THREE from 'three';
import { RaceTrackSpline } from './trackSpline';
import { TrackSample } from './raceTypes';

/** Smooth value noise in [0,1] for terrain sculpting on the CPU. */
export function valueNoise(x: number, z: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const a = x - i;
  const b = z - j;
  const u = a * a * (3 - 2 * a);
  const v = b * b * (3 - 2 * b);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

export function ridged(x: number, z: number): number {
  let sum = 0;
  let amp = 0.55;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(valueNoise(x, z) * 2 - 1);
    sum += n * n * amp;
    amp *= 0.5;
    x = x * 2.07 + 11.3;
    z = z * 2.07 + 5.7;
  }
  return sum;
}

export function paint(geo: THREE.BufferGeometry, bottom: THREE.Color, top: THREE.Color): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.lerpColors(bottom, top, (pos.getY(i) - min.y) / Math.max(max.y - min.y, 1e-3));
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function buildBoulderGeometry(bottom: THREE.Color, top: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = valueNoise(v.x * 1.7 + 9, v.z * 1.7 + v.y * 2.1) * 0.55 + valueNoise(v.x * 4 + 3, v.y * 4 + v.z * 3) * 0.2;
    v.multiplyScalar(0.68 + n);
    p.setXYZ(i, v.x * 1.15, v.y * 0.72, v.z);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return paint(g, bottom, top);
}

/** Rock mass over the tunnel tube with a portal face at each end, so the tunnel is cut into a real hill. */
export function buildTunnelHill(track: RaceTrackSpline): THREE.BufferGeometry | null {
  const run = track.samples.filter((s) => s.zone === 'tunnel');
  if (run.length < 4) return null;
  const arc = 20;
  const pos: number[] = [];
  const road: number[] = [];
  const idx: number[] = [];

  const put = (s: TrackSample, lat: number, up: number) => {
    pos.push(s.pos.x + s.right.x * lat, s.pos.y + up, s.pos.z + s.right.z * lat);
    road.push(Math.hypot(Math.abs(lat) - s.halfWidth, up * 0.6));
  };
  const outer = (s: TrackSample, th: number): [number, number] => {
    const n = ridged(s.pos.x * 0.02 + Math.cos(th) * 1.4, s.pos.z * 0.02 + th);
    const bump = 0.9 + n * 0.36;
    return [Math.cos(th) * (s.halfWidth + 25) * bump, Math.pow(Math.sin(th), 0.8) * 31 * bump - 5];
  };
  // Matches the vault in trackMesh, nudged outwards so the two never z-fight
  const inner = (s: TrackSample, th: number): [number, number] => {
    const r = s.halfWidth + 3.25;
    return [Math.cos(th) * r, Math.sin(th) * r * 0.86 - 0.5 + s.right.y * Math.cos(th) * r];
  };

  run.forEach((s, i) => {
    for (let a = 0; a <= arc; a++) put(s, ...outer(s, (a / arc) * Math.PI));
    if (i === 0) return;
    for (let a = 0; a < arc; a++) {
      const p = (i - 1) * (arc + 1) + a;
      const q = p + arc + 1;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  });
  for (const s of [run[0], run[run.length - 1]]) {
    const base = pos.length / 3;
    const rings = 4;
    for (let r = 0; r <= rings; r++) {
      for (let a = 0; a <= arc; a++) {
        const th = (a / arc) * Math.PI;
        const [ix, iy] = inner(s, th);
        const [ox, oy] = outer(s, th);
        put(s, THREE.MathUtils.lerp(ix, ox, r / rings), THREE.MathUtils.lerp(iy, oy, r / rings));
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let a = 0; a < arc; a++) {
        const p = base + r * (arc + 1) + a;
        const q = p + arc + 1;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export interface ScatterOptions {
  track: RaceTrackSpline;
  rand: () => number;
  heightAt: (x: number, z: number) => number;
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  count: number;
  /** Furthest distance from the verge, metres. */
  reach: number;
  accept: (p: { dist: number; hw: number; slope: number; x: number; y: number; z: number; sample: TrackSample }) => boolean;
  scale: () => number;
  /** How deep the base is buried, relative to scale. */
  sink: number;
  tilt: number;
  castShadow?: boolean;
  /** Name of the high-detail stand-in, see hdBay. */
  hd?: string;
  /** Beyond this many metres from the camera a patch is not drawn at all. */
  far?: number;
}

const PATCH = 150;

/** Hides scattered patches further than their `far` distance. Call once per frame. */
export function cullPatches(patches: THREE.Object3D[], camera: THREE.Vector3) {
  for (const p of patches) {
    const s = (p as THREE.InstancedMesh).boundingSphere!;
    p.visible = s.center.distanceTo(camera) - s.radius < p.userData.far;
  }
}

/**
 * Scatters instances on the terrain beside the track, denser near the road. They are split into
 * patches by position, so the view and the shadow map only process the ones they can see.
 */
export function scatterAlongTrack(o: ScatterOptions): THREE.Group {
  const { track, rand, heightAt } = o;
  const dummy = new THREE.Object3D();
  const patches = new Map<string, { mats: THREE.Matrix4[]; roads: number[] }>();
  let placed = 0;
  for (let attempt = 0; attempt < o.count * 14 && placed < o.count; attempt++) {
    const s = track.samples[Math.floor(rand() * track.samples.length)];
    if (s.zone === 'bridge') continue;
    const lat = (rand() < 0.5 ? -1 : 1) * (s.halfWidth + 5 + Math.pow(rand(), 1.6) * o.reach);
    const x = s.pos.x + s.right.x * lat;
    const z = s.pos.z + s.right.z * lat;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (sample.zone === 'bridge') continue;
    if (sample.zone === 'tunnel' && dist < sample.halfWidth + 32) continue;
    const y = heightAt(x, z);
    const slope = Math.hypot(heightAt(x + 2, z) - y, heightAt(x, z + 2) - y) / 2;
    if (!o.accept({ dist, hw: sample.halfWidth, slope, x, y, z, sample })) continue;
    const k = o.scale();
    dummy.position.set(x, y - o.sink * k, z);
    dummy.rotation.set((rand() - 0.5) * o.tilt, rand() * Math.PI * 2, (rand() - 0.5) * o.tilt);
    dummy.scale.set(k * (0.85 + rand() * 0.3), k, k * (0.85 + rand() * 0.3));
    dummy.updateMatrix();
    const key = `${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`;
    if (!patches.has(key)) patches.set(key, { mats: [], roads: [] });
    const patch = patches.get(key)!;
    patch.mats.push(dummy.matrix.clone());
    patch.roads.push(dist - sample.halfWidth);
    placed++;
  }
  const group = new THREE.Group();
  for (const { mats, roads } of patches.values()) {
    // Same vertex buffers for every patch; only the per-instance road distance differs
    const geo = new THREE.BufferGeometry();
    geo.setIndex(o.geo.index);
    for (const [name, attr] of Object.entries(o.geo.attributes)) geo.setAttribute(name, attr);
    geo.setAttribute('aRoad', new THREE.InstancedBufferAttribute(new Float32Array(roads), 1));
    const inst = new THREE.InstancedMesh(geo, o.mat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.computeBoundingSphere();
    inst.castShadow = o.castShadow ?? false;
    inst.userData.far = o.far ?? Infinity;
    inst.userData.hd = o.hd;
    group.add(inst);
  }
  return group;
}
