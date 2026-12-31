import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCypress, buildUmbrellaPine, limb, mergeParts, rgb } from './environment';
import { TrackSample } from './raceTypes';
import { paint, ridged, scatterAlongTrack, valueNoise } from './sceneryKit';
import { createDuskPropMaterial } from './shaders/duskShaders';
import { createGlowPointsMaterial } from './shaders/nightShaders';
import {
  createBoneMaterial,
  createCrystalMaterial,
  createGlowFloraMaterial,
  createPetalMaterial,
  createSkyWhaleMaterial,
  createWaterfallMaterial,
  createWorldTreeBarkMaterial,
} from './shaders/wonderShaders';
import { RaceTrackSpline } from './trackSpline';

/** The larger-than-life landmark of a track, with whatever it needs every frame. */
export interface Wonder {
  update: (elapsed: number) => void;
  materials: THREE.ShaderMaterial[];
}

interface Site {
  group: THREE.Group;
  track: RaceTrackSpline;
  rand: () => number;
  heightAt: (x: number, z: number) => number;
}

export interface GlowSpot {
  p: THREE.Vector3;
  c: THREE.Color;
  size: number;
  blink: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** How often a bark photograph repeats around a limb. */
function withGirth(geo: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const n = Math.max(1, Math.round((radius * 6.28) / 11));
  return geo.setAttribute('aGirth', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(n), 1));
}

/** Limb whose `uv.x` is in metres, for the bark shader. */
function barkLimb(points: THREE.Vector3[], r0: number, r1: number, sides: number, perPoint = 6): THREE.BufferGeometry {
  const geo = limb(points, r0, r1, sides, perPoint, 0);
  // Knots and swellings along the limb
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const k = (valueNoise(p.getX(i) * 0.12 + 50, p.getZ(i) * 0.12 + p.getY(i) * 0.1 + 50) - 0.5) * r0 * 0.5;
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  geo.computeVertexNormals();
  const length = new THREE.CatmullRomCurve3(points).getLength();
  const uv = geo.attributes.uv;
  const phase = points[0].x * 1.7 + points[0].z * 3.1;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * length + phase);
  return withGirth(geo, r0);
}

export function createGlowPoints(spots: GlowSpot[]): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap((g) => g.p.toArray()), 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(spots.flatMap((g) => g.c.toArray()), 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(spots.map((g) => g.size), 1));
  geo.setAttribute('aBlink', new THREE.Float32BufferAttribute(spots.map((g) => g.blink), 1));
  const material = createGlowPointsMaterial();
  const points = new THREE.Points(geo, material);
  points.onBeforeRender = (renderer) => {
    material.uniforms.uViewH.value = renderer.domElement.height;
  };
  return { points, material };
}

// ---------------------------------------------------------------------------------------------
// Sunset Bay: the World Tree and the islands in the sky
// ---------------------------------------------------------------------------------------------

/** Where the World Tree stands: on the island hill inside the lap. */
/** Bones of the World Tree, from which its high-detail version grows. */
export interface TreePlan {
  foot: THREE.Vector3;
  height: number;
  top: THREE.Vector2;
  boughs: { points: THREE.Vector3[]; radius: number; limbs: THREE.Vector3[][] }[];
  roots: THREE.Vector3[][];
  /** Places on the boughs where water may fall without crossing the road. */
  springs: { from: THREE.Vector3; dir: THREE.Vector3; ground: number }[];
}

export const WORLD_TREE = { x: 90, z: 48, clear: 38 };

/** One bough-end of foliage: a dark core wrapped in outward-facing leaves. */
function buildLeafCloud(rand: () => number): THREE.BufferGeometry {
  const core = new THREE.IcosahedronGeometry(0.52, 1);
  const cp = core.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const [a, b, c] = [cp.getX(i), cp.getY(i), cp.getZ(i)];
    const n = 0.72 + valueNoise(a * 2.6 + 20, c * 2.6 + b * 2 + 20) * 0.5;
    cp.setXYZ(i, a * n, b * n * 0.62, c * n);
  }
  core.computeVertexNormals();
  paint(core, rgb(0.40, 0.23, 0.17), rgb(0.72, 0.54, 0.28));

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const n = new THREE.Vector3();
  const [u, w] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < 430; i++) {
    n.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    // Ragged outline: most leaves near the surface, some straying well beyond it
    const r = (0.50 + rand() * 0.34 + Math.pow(rand(), 3) * 0.42) * (0.75 + 0.5 * valueNoise(n.x * 2.2 + 30, n.z * 2.2 + n.y * 2 + 30));
    const c = n.clone().multiplyScalar(r);
    c.y *= 0.62;
    u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(n).normalize();
    w.crossVectors(n, u).addScaledVector(n, 0.5 - rand());
    const s = 0.045 + rand() * 0.05;
    const [a, b, d] = [
      c.clone().addScaledVector(u, s), c.clone().addScaledVector(u, -s * 0.6).addScaledVector(w, s * 0.8), c.clone().addScaledVector(u, -s * 0.6).addScaledVector(w, -s * 0.8),
    ];
    for (const v of [a, b, d]) {
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
    }
    // Gold on top, rose underneath, with the odd pale blossom
    const up = n.y * 0.5 + 0.5;
    const pale = rand() < 0.16 ? 1.45 : 0.8 + rand() * 0.4;
    for (let k = 0; k < 3; k++) col.push((0.60 + 0.20 * up) * pale, (0.36 + 0.27 * up) * pale, (0.33 - 0.01 * up) * pale);
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return mergeParts([core, leaves]);
}

function buildTrunk(height: number, top: THREE.Vector2): THREE.BufferGeometry {
  const rings = 34;
  const sides = 48;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const flare = Math.exp(-t * 7);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const twist = a + t * 1.1;
      // Buttresses at the foot fade into a fluted column
      const lobes = Math.pow(0.5 + 0.5 * Math.cos(twist * 7), 1.6);
      const r = 11.5 - t * 3.2 + flare * (6 + 14 * lobes) + lobes * 1.6 + valueNoise(Math.cos(a) * 2 + 9, Math.sin(a) * 2 + t * 9) * 2.2;
      const bend = Math.sin(t * Math.PI * 0.5);
      pos.push(Math.cos(a) * r + top.x * bend * t, t * height - 9 * (1 - t), Math.sin(a) * r + top.y * bend * t);
      uv.push(t * height, j / sides);
      if (i < rings && j < sides) {
        const p = i * (sides + 1) + j;
        const q = p + sides + 1;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return withGirth(g, 11.5);
}

function buildFloatingIsland(radius: number, seed: number): { geo: THREE.BufferGeometry; topAt: (x: number, z: number) => number } {
  const sides = 44;
  const outline = (a: number) => 0.72 + 0.5 * valueNoise(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6 + seed);
  const topAt = (x: number, z: number) => {
    const r = Math.hypot(x, z) / (radius * outline(Math.atan2(z, x)));
    return (1 - r * r) * radius * 0.16 + (valueNoise(x * 0.07 + seed, z * 0.07) - 0.5) * radius * 0.14 * (1 - r);
  };
  const pos: number[] = [];
  const idx: number[] = [];
  const topRings = 7;
  const lowRings = 12;
  for (let i = 0; i <= topRings + lowRings; i++) {
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const rim = radius * outline(a);
      if (i <= topRings) {
        const r = (i / topRings) * rim;
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
        pos.push(x, topAt(x, z), z);
      } else {
        // Hanging root of rock: ragged spikes gathered towards the middle
        const t = (i - topRings) / lowRings;
        const spike = ridged(Math.cos(a) * 1.9 + seed + t * 1.6, Math.sin(a) * 1.9 + seed);
        const r = rim * Math.pow(1 - t, 0.8) * (1.02 - t * 0.15 + (spike - 0.5) * 0.75 * Math.sin(t * Math.PI));
        pos.push(Math.cos(a) * r, -(0.05 + Math.pow(t, 0.85) * (0.85 + spike * 0.55 * (1 - t * 0.5))) * radius * 1.05, Math.sin(a) * r);
      }
    }
  }
  for (let i = 0; i < topRings + lowRings; i++) {
    for (let j = 0; j < sides; j++) {
      const p = i * (sides + 1) + j;
      const q = p + sides + 1;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(999), 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, topAt };
}

export function addBayWonders({ group, track, rand, heightAt }: Site, terrainMat: THREE.Material, treeMat: THREE.Material): Wonder {
  const { x: cx, z: cz } = WORLD_TREE;
  const base = heightAt(cx, cz);
  const barkMat = createWorldTreeBarkMaterial();
  const leafMat = createDuskPropMaterial(0.02, 0.85);
  leafMat.uniforms.uGlow.value = 1;
  const wood: THREE.BufferGeometry[] = [];
  const height = 92;
  const top = new THREE.Vector2(-9, 7);
  const spots: GlowSpot[] = [];
  const clouds: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  wood.push(buildTrunk(height, top).translate(cx, base, cz));

  // Crown: great boughs forking twice, a cloud of leaves on every end
  const addCloud = (at: THREE.Vector3, size: number) => {
    // Three overlapping puffs of different sizes read as one irregular mass
    for (let i = 0; i < 3; i++) {
      const p = at.clone().add(V((rand() - 0.5) * size * 1.25, (rand() - 0.5) * size * 0.45, (rand() - 0.5) * size * 1.25));
      addPuff(p, size * (i === 0 ? 0.95 : 0.55 + rand() * 0.25));
    }
  };
  const addPuff = (p: THREE.Vector3, size: number) => {
    dummy.position.copy(p);
    dummy.rotation.set((rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5);
    dummy.scale.set(size, size * (0.85 + rand() * 0.3), size);
    dummy.updateMatrix();
    clouds.push(dummy.matrix.clone());
  };
  const plan: TreePlan = { foot: V(cx, base, cz), height, top, boughs: [], roots: [], springs: [] };
  const boughs = 11;
  for (let i = 0; i < boughs; i++) {
    const a = (i / boughs) * Math.PI * 2 + rand() * 0.3;
    const tier = i % 3;
    const reach = [104, 80, 50][tier] * (0.9 + rand() * 0.25);
    const from = V(cx + top.x * 0.8, base + height * (0.66 + tier * 0.14), cz + top.y * 0.8);
    const rise = [20, 34, 52][tier];
    const at = (t: number) => V(
      from.x + Math.cos(a + t * 0.25) * reach * t,
      from.y + rise * Math.sin(t * 2.1) + Math.sin(t * 9 + i) * 2.5,
      from.z + Math.sin(a + t * 0.25) * reach * t
    );
    const points = [at(0), at(0.25), at(0.5), at(0.75), at(1)];
    const limbs: THREE.Vector3[][] = [];
    wood.push(barkLimb(points, 6.2 - tier, 1.3, 10));
    plan.boughs.push({ points, radius: 6.2 - tier, limbs });
    if (tier < 2) {
      const from = at((plan.springs.length % 2 ? 62 : 27) / reach);
      const dir = V(Math.cos(a), 0, Math.sin(a));
      const { dist, sample } = track.distanceToTrack(from.x + dir.x * 8, from.z + dir.z * 8);
      if (dist > sample.halfWidth + 12) plan.springs.push({ from, dir, ground: heightAt(from.x + dir.x * 8, from.z + dir.z * 8) });
    }
    addCloud(at(1), 19 + rand() * 7);
    addCloud(at(0.72).add(V(0, 8, 0)), 20 + rand() * 6);
    for (const [t, turn] of [[0.45, 0.85], [0.55, -0.8], [0.8, 0.6], [0.78, -0.6]]) {
      const s = at(t);
      const len = 24 + rand() * 20;
      const dir = a + turn + (rand() - 0.5) * 0.3;
      const end = V(s.x + Math.cos(dir) * len, s.y + 10 + rand() * 12, s.z + Math.sin(dir) * len);
      const limbPoints = [s, s.clone().lerp(end, 0.5).add(V(0, 3.5, 0)), end];
      limbs.push(limbPoints);
      wood.push(barkLimb(limbPoints, 2.3, 0.6, 6));
      addCloud(end, 15 + rand() * 8);
      // Lantern fruit hanging on long threads
      for (let k = 0; k < 2; k++) {
        const p = s.clone().lerp(end, 0.4 + rand() * 0.6);
        p.y -= 9 + rand() * 20;
        spots.push({ p, c: rand() < 0.7 ? new THREE.Color(1, 0.72, 0.30) : new THREE.Color(1, 0.48, 0.42), size: 6 + rand() * 5, blink: 0 });
      }
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = rand() * 6.28;
    const r = Math.sqrt(rand()) * 46;
    addCloud(V(cx + top.x + Math.cos(a) * r, base + height + 36 + rand() * 22 - r * 0.4, cz + top.y + Math.sin(a) * r), 20 + rand() * 9);
  }
  const crown = new THREE.InstancedMesh(buildLeafCloud(rand), leafMat, clouds.length);
  clouds.forEach((m, i) => crown.setMatrixAt(i, m));
  crown.computeBoundingSphere();
  crown.userData.hd = 'crown';
  group.add(crown);

  // Roots snaking over the ground, stopping short of the road
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const pts: THREE.Vector3[] = [];
    for (let r = 14; r < 82; r += 9) {
      const w = a + Math.sin(r * 0.07 + i * 2) * 0.28;
      const [x, z] = [cx + Math.cos(w) * r, cz + Math.sin(w) * r];
      const { dist, sample } = track.distanceToTrack(x, z);
      if (dist < sample.halfWidth + 12) break;
      const hump = Math.max(0, Math.sin(r * 0.16 + i)) * 4 * (1 - r / 90);
      pts.push(V(x, heightAt(x, z) + hump + (r < 20 ? 7 : 0.4) - Math.max(0, r - 64) * 0.18, z));
    }
    if (pts.length > 3) {
      plan.roots.push(pts);
      wood.push(barkLimb(pts, 5.4, 0.9, 9));
    }
  }
  const bark = new THREE.Mesh(mergeGeometries(wood), barkMat);
  bark.userData.hd = 'bark';
  bark.userData.tree = plan;
  group.add(bark);

  // Two roots vault the road, so the lap passes under the tree's own gateway
  const vault = (t: number, clear: number, r0: number, from: THREE.Vector3) => {
    const s = track.getSampleAtT(t);
    const side = Math.sign((cx - s.pos.x) * s.right.x + (cz - s.pos.z) * s.right.z);
    const at = (lat: number, up: number, along: number) =>
      s.pos.clone().addScaledVector(s.right, lat * side).addScaledVector(s.tangent, along).setY(s.pos.y + up);
    const hw = s.halfWidth;
    const foot = at(-hw - 17, 0, 9);
    foot.y = heightAt(foot.x, foot.z) - 4;
    const landing = at(-hw - 10, clear * 0.5, 6);
    const rise = at(hw + 24, clear * 0.75, -5);
    return barkLimb([from, from.clone().lerp(rise, 0.5).setY(Math.max(from.y, rise.y) + 3), rise, at(hw * 0.3, clear + 5, -1), at(-hw * 0.65, clear + 1, 3), landing, foot], r0, r0 * 0.5, 22, 16);
  };
  const arches = new THREE.Mesh(
    mergeGeometries([
      vault(0.107, 21, 5.6, V(cx - 14, base + 14, cz - 12)),
      vault(0.118, 29, 4.2, V(cx - 11, base + 25, cz - 15)),
    ]),
    barkMat
  );
  arches.castShadow = true;
  arches.userData.hd = 'bark';
  group.add(arches);

  // Islands adrift above the sea, spilling water back into it
  const fallMat = createWaterfallMaterial();
  const falls: THREE.BufferGeometry[] = [];
  const pines: THREE.Matrix4[] = [];
  const cypresses: THREE.Matrix4[] = [];
  const rocks: THREE.BufferGeometry[] = [];
  const isles: [number, number, number, number][] = [
    [445, 92, 95, 58], [385, 128, 285, 40], [545, 150, 230, 70], [-430, 104, 95, 60], [-355, 74, -45, 30], [-520, 158, -120, 72], [150, 118, 445, 50], [-60, 168, -470, 76], [60, 88, 400, 24],
  ];
  isles.forEach(([x, y, z, r], k) => {
    const { geo, topAt } = buildFloatingIsland(r, k * 7.3 + 3);
    rocks.push(geo.translate(x, y, z));
    for (let i = 0; i < 26; i++) {
      const a = rand() * 6.28;
      const q = Math.sqrt(rand()) * r * 0.72;
      const [px, pz] = [Math.cos(a) * q, Math.sin(a) * q];
      dummy.position.set(x + px, y + topAt(px, pz) - 0.4, z + pz);
      dummy.rotation.set(0, rand() * 6.28, 0);
      dummy.scale.setScalar(1.1 + rand() * 1.1);
      dummy.updateMatrix();
      (rand() < 0.55 ? pines : cypresses).push(dummy.matrix.clone());
    }
    // The fall leaves on the side facing the lap
    const a = Math.atan2(-z, -x) + (rand() - 0.5) * 0.9;
    const wide = r * 0.2;
    const lip = r * (0.72 + 0.5 * valueNoise(Math.cos(a) * 1.6 + k * 7.3 + 3, Math.sin(a) * 1.6 + k * 7.3 + 3)) + 0.6;
    const fall = new THREE.PlaneGeometry(1, 1, 6, 18);
    const p = fall.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [u, t] = [p.getX(i), 0.5 - p.getY(i)];
      const out = lip + Math.sqrt(t) * r * 0.10 + (0.25 - u * u) * 1.5;
      const across = u * wide * (1 + t * 0.6);
      p.setXYZ(i, x + Math.cos(a) * out - Math.sin(a) * across, (y + 0.6) * (1 - t), z + Math.sin(a) * out + Math.cos(a) * across);
    }
    falls.push(fall);
    for (let i = 0; i < 5; i++) {
      const out = lip + r * 0.1 + rand() * 8;
      spots.push({
        p: V(x + Math.cos(a) * out + (rand() - 0.5) * wide * 1.6, 2 + rand() * 6, z + Math.sin(a) * out + (rand() - 0.5) * wide * 1.6),
        c: new THREE.Color(0.30, 0.28, 0.27), size: 30 + rand() * 22, blink: 0,
      });
    }
  });
  const islands = new THREE.Mesh(mergeGeometries(rocks), terrainMat);
  islands.userData.hd = 'terrain';
  group.add(islands);
  const water = new THREE.Mesh(mergeGeometries(falls), fallMat);
  water.renderOrder = 11; // over the sky, which is drawn after the solid scenery
  group.add(water);
  for (const [geo, list, role] of [[buildUmbrellaPine(), pines, 'pine'], [buildCypress(), cypresses, 'cypress']] as const) {
    const inst = new THREE.InstancedMesh(geo, treeMat, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.computeBoundingSphere();
    inst.userData.hd = role;
    group.add(inst);
  }

  const { points: lanterns, material: glowMat } = createGlowPoints(spots);
  lanterns.renderOrder = 12;
  group.add(lanterns);

  const petals = 700;
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(petals * 3).map(() => rand()), 3));
  petalGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(petals).map(() => rand()), 1));
  const petalMat = createPetalMaterial(V(cx, 0, cz), 210);
  const petalPoints = new THREE.Points(petalGeo, petalMat);
  petalPoints.frustumCulled = false;
  petalPoints.renderOrder = 13;
  petalPoints.onBeforeRender = (renderer) => {
    petalMat.uniforms.uViewH.value = renderer.domElement.height;
  };
  group.add(petalPoints);

  const materials = [barkMat, leafMat, fallMat, glowMat, petalMat];
  return {
    materials,
    update: (elapsed) => {
      for (const m of materials) m.uniforms.uTime.value = elapsed;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Neon Canyon: whales of light and the glowing forest
// ---------------------------------------------------------------------------------------------

/** Nose towards +z, 60 m from nose to flukes. */
function buildWhale(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, tail: (z: number) => number, flap: (x: number) => number) => {
    const p = g.attributes.position;
    g.setAttribute('aTail', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => tail(p.getZ(i))), 1));
    g.setAttribute('aFlap', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => flap(p.getX(i))), 1));
    parts.push(g);
  };
  const tailness = (z: number) => THREE.MathUtils.clamp((8 - z) / 40, 0, 1);

  // z, half width, height above and below the midline
  const body: [number, number, number, number][] = [
    [27, 0.3, 0.3, 0.4], [26, 2.0, 1.2, 1.9], [23, 3.5, 2.2, 3.4], [17, 4.7, 3.2, 4.8], [9, 5.2, 3.9, 5.2], [1, 4.8, 3.9, 4.4],
    [-7, 3.7, 3.3, 3.0], [-15, 2.3, 2.3, 1.8], [-22, 1.2, 1.4, 1.0], [-28, 0.6, 0.8, 0.5], [-31, 0.2, 0.25, 0.2],
  ];
  const curve = (k: 1 | 2 | 3) => new THREE.SplineCurve(body.map((b) => new THREE.Vector2(b[0], b[k])));
  const [cw, cu, cd] = [curve(1), curve(2), curve(3)];
  const [rings, sides] = [44, 24];
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const [w, u, d] = [cw.getPoint(t), cu.getPoint(t), cd.getPoint(t)];
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const s = Math.sin(a);
      pos.push(Math.cos(a) * w.y, s > 0 ? s * u.y : s * d.y, w.x);
      if (i < rings && j < sides) {
        const p = i * (sides + 1) + j;
        const q = p + sides + 1;
        idx.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.setIndex(idx);
  hull.computeVertexNormals();
  tag(hull, tailness, () => 0);

  // Fins: flat tapered blades swept back
  const blade = (root: THREE.Vector3, tip: THREE.Vector3, chord: number, sag: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 10, 4);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [t, c] = [p.getX(i) + 0.5, p.getY(i)];
      const w = chord * Math.sqrt(Math.max(1 - t * t, 0)) * (0.55 + 0.75 * Math.sin(Math.min(t * 2.2 + 0.4, Math.PI * 0.5)));
      p.setXYZ(
        i,
        THREE.MathUtils.lerp(root.x, tip.x, t),
        THREE.MathUtils.lerp(root.y, tip.y, t) + Math.sin(t * Math.PI) * sag + (0.25 - c * c) * 0.7,
        THREE.MathUtils.lerp(root.z, tip.z, Math.pow(t, 1.4)) + c * w
      );
    }
    const flat = g.toNonIndexed();
    flat.deleteAttribute('uv');
    flat.computeVertexNormals();
    return flat;
  };
  for (const side of [-1, 1]) {
    tag(blade(V(side * 4, -2.6, 13), V(side * 19, -6, 0), 6.4, 1.6), tailness, (x) => Math.max(0, Math.abs(x) - 4));
    tag(blade(V(side * 0.2, 0, -29), V(side * 9.5, 0.6, -35), 5.4, 0.5), () => 0.95, () => 0);
  }
  tag(blade(V(0, 2.6, -8), V(0, 5.4, -14), 4.2, 0), tailness, () => 0);
  const flat = parts.map((g) => {
    const f = g.index ? g.toNonIndexed() : g;
    f.deleteAttribute('uv');
    return f;
  });
  return mergeGeometries(flat);
}

function buildMushroom(): THREE.BufferGeometry {
  const lathe = (pts: [number, number][], low: THREE.Color, high: THREE.Color, glow: number) => {
    const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 18);
    const flat = paint(g.toNonIndexed(), low, high);
    flat.deleteAttribute('uv');
    flat.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Array(flat.attributes.position.count).fill(glow), 1));
    return flat;
  };
  const one = (x: number, z: number, s: number, lean: number) => [
    lathe([[0.34, -0.8], [0.26, 0.4], [0.17, 1.6], [0.15, 2.7], [0.22, 3.1]], rgb(0.22, 0.22, 0.30), rgb(0.50, 0.50, 0.62), 0.10),
    lathe([[1.62, 2.72], [1.55, 3.02], [1.2, 3.42], [0.62, 3.70], [0, 3.80]], rgb(0.34, 0.20, 0.42), rgb(0.12, 0.14, 0.30), 0.0),
    lathe([[0.2, 3.02], [0.9, 2.88], [1.62, 2.72]], rgb(0.4, 0.4, 0.5), rgb(0.4, 0.4, 0.5), 1),
  ].map((g) => g.rotateZ(lean).scale(s, s, s).translate(x, 0, z));
  return mergeGeometries([...one(0, 0, 1, 0.04), ...one(1.5, 0.7, 0.52, -0.16), ...one(-0.9, 1.3, 0.36, 0.2)]);
}

export function addCanyonWonders({ group, track, rand, heightAt }: Site, glow: GlowSpot[]): Wonder {
  const floraMat = createGlowFloraMaterial();
  const hues = [new THREE.Color(0.10, 0.55, 0.62), new THREE.Color(0.34, 0.24, 0.80), new THREE.Color(0.80, 0.28, 0.50)];
  const flora = scatterAlongTrack({
    track, rand, heightAt, geo: buildMushroom(), mat: floraMat, count: 170, reach: 52, sink: 0.1, tilt: 0.16,
    accept: (p) => {
      if (p.dist < p.hw + 14 || p.y < -0.5 || p.slope > 0.95) return false;
      return p.sample.zone === 'hills' || p.sample.zone === 'beach' || valueNoise(p.x * 0.02 + 70, p.z * 0.02) > 0.62;
    },
    scale: () => 1.1 + Math.pow(rand(), 2.5) * 4.2,
  });
  group.add(flora);
  // Halos match the hue the shader derives from each stalk's position
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  for (const patch of flora.children as THREE.InstancedMesh[]) {
    for (let i = 0; i < patch.count; i++) {
      patch.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      const s = Math.sin(Math.fround(at.x) * 12.9898 + Math.fround(at.z) * 78.233) * 43758.5453;
      const seed = s - Math.floor(s);
      glow.push({ p: V(at.x, at.y + size.y * 2.5, at.z), c: hues[seed < 0.45 ? 0 : seed < 0.8 ? 1 : 2], size: size.y * 5.5, blink: 0 });
    }
  }

  const whaleMat = createSkyWhaleMaterial();
  const whaleGeo = buildWhale();
  // The great whale swims the lap backwards, so it meets every driver head-on; the corridor above the road is clear of towers
  const n = track.samples.length;
  const lane = new THREE.CatmullRomCurve3(
    Array.from({ length: 22 }, (_, i) => {
      const s = track.samples[Math.floor((1 - i / 22) * n) % n];
      return s.pos.clone().setY(s.pos.y + (s.zone === 'tunnel' ? 84 : s.zone === 'bridge' ? 44 : 50));
    }),
    true
  );
  const lake = (cx: number, cz: number, rx: number, rz: number, y: number) =>
    new THREE.CatmullRomCurve3(
      Array.from({ length: 12 }, (_, i) => V(cx + Math.cos((i / 12) * 6.2832) * rx, y + Math.sin((i / 12) * 12.566) * 7, cz + Math.sin((i / 12) * 6.2832) * rz)),
      true
    );
  const pod = [
    { path: lane, scale: 1.15, speed: 15, start: 0.86 },
    { path: lake(-70, 385, 190, 60, 46), scale: 0.95, speed: 9, start: 0.1 },
    { path: lake(-70, 385, 176, 50, 38), scale: 0.42, speed: 9, start: 0.135 },
  ].map((w) => {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(whaleGeo, whaleMat);
    mesh.renderOrder = 11; // over the sky, which is drawn after the solid scenery
    g.add(mesh);
    g.scale.setScalar(w.scale);
    group.add(g);
    return { ...w, group: g, length: w.path.getLength() };
  });
  // Motes left in their wake
  const motes: GlowSpot[] = Array.from({ length: 90 }, () => {
    const back = rand();
    return {
      p: V((rand() - 0.5) * (8 + back * 16), (rand() - 0.5) * (6 + back * 12), 10 - back * 78),
      c: hues[rand() < 0.6 ? 0 : 1], size: 1.6 + rand() * 2.6, blink: 1,
    };
  });
  const wake = createGlowPoints(motes);
  wake.points.renderOrder = 12;
  for (const w of pod) {
    const trail = wake.points.clone();
    trail.onBeforeRender = wake.points.onBeforeRender;
    w.group.add(trail);
  }

  const ahead = new THREE.Vector3();
  const materials = [floraMat, whaleMat, wake.material];
  return {
    materials,
    update: (elapsed) => {
      for (const mat of materials) mat.uniforms.uTime.value = elapsed;
      for (const w of pod) {
        const u = (w.start + (elapsed * w.speed) / w.length) % 1;
        w.path.getPointAt(u, w.group.position);
        w.path.getPointAt((u + 26 / w.length) % 1, ahead);
        w.group.lookAt(ahead);
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Alpine Frost Pass: the old dragon and the crystals
// ---------------------------------------------------------------------------------------------

/** Metres along the lap occupied by the skeleton. Trees keep clear of it. */
export function dragonSpan(track: RaceTrackSpline): { from: number; to: number } {
  let from = 0;
  let best = Infinity;
  for (const s of track.samples) {
    const d = Math.hypot(s.pos.x - 118, s.pos.z + 236);
    if (d < best) [best, from] = [d, s.distance];
  }
  return { from, to: from + 185 };
}

function buildCrystal(rand: () => number, count: number, spread: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const h = main ? 1 : 0.32 + rand() * 0.48;
    const r = h * (0.10 + rand() * 0.05);
    const g = new THREE.CylinderGeometry(r * 0.92, r * 0.72, h, 6, 1).toNonIndexed();
    const p = g.attributes.position;
    // Pull the top cap's centre up into a point, off axis like a real quartz
    for (let k = 0; k < p.count; k++) {
      if (p.getY(k) > h * 0.49 && Math.hypot(p.getX(k), p.getZ(k)) < r * 0.1) p.setXYZ(k, r * 0.25, h * 0.5 + r * 1.9, r * 0.1);
    }
    g.computeVertexNormals();
    g.deleteAttribute('uv');
    g.setAttribute('aAlong', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, k) => THREE.MathUtils.clamp(p.getY(k) / h + 0.5, 0, 1)), 1));
    const a = i * 2.39996;
    const lean = main ? 0.06 : 0.25 + rand() * 0.5;
    g.translate(0, h * 0.42, 0).rotateZ(-lean).rotateY(-a);
    const d = main ? 0 : spread * (0.5 + rand() * 0.6);
    g.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export function addAlpineWonders({ group, track, rand, heightAt }: Site): Wonder {
  const bones: THREE.BufferGeometry[] = [];
  const bone = (pts: THREE.Vector3[], r0: number, r1: number, sides = 8) => {
    const g = limb(pts, r0, r1, sides, pts.length > 3 ? 5 : 3, 0.03).toNonIndexed();
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    bones.push(g);
  };
  const { from } = dragonSpan(track);
  const L = track.totalLength;
  const sampleAt = (d: number): TrackSample => track.getSampleAtT((from + d) / L);
  /** Point in the road's own frame: `lat` metres right of centre, `up` above it, `d` along the skeleton. */
  const at = (d: number, lat: number, up: number) => {
    const s = sampleAt(d);
    return V(s.pos.x + s.right.x * lat, s.pos.y + up, s.pos.z + s.right.z * lat);
  };
  const ground = (d: number, lat: number) => {
    const p = at(d, lat, 0);
    p.y = heightAt(p.x, p.z);
    return p;
  };

  // Skull: the road runs in between the jaws. Profiles from snout (0) to nape (1)
  const depth = 46;
  const rows = 40;
  const arc = 36;
  const lerpList = (list: number[], t: number) => new THREE.SplineCurve(list.map((v, i) => new THREE.Vector2(i, v))).getPoint(t).y;
  const wide = (t: number) => lerpList([15.5, 19.5, 21.5, 25.5, 27.5, 22.5], t);
  const tall = (t: number) => lerpList([4.5, 9, 10.5, 17, 19.5, 13], t);
  const rim = (t: number) => lerpList([15, 13, 12, 11.5, 10.5, 11], t);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= arc; j++) {
      const th = (j / arc) * Math.PI;
      const [c, s] = [Math.cos(th), Math.sin(th)];
      // Brow ridges over the eyes, a groove down the snout, hollows at the temples
      const brow = Math.exp(-Math.pow((t - 0.6) / 0.07, 2) - Math.pow((Math.abs(c) - 0.62) / 0.2, 2)) * 4.6;
      const socket = Math.exp(-Math.pow((t - 0.69) / 0.065, 2) - Math.pow((Math.abs(c) - 0.86) / 0.13, 2)) * 5.0;
      const groove = Math.exp(-Math.pow(c / 0.12, 2)) * 1.1 * (1 - t);
      const rough = (valueNoise(t * 9 + 3, th * 4 + 8) - 0.5) * 1.6;
      const k = brow - socket - groove + rough;
      const p = at(t * depth, Math.sign(c) * Math.pow(Math.abs(c), 0.75) * (wide(t) + k * 0.8), rim(t) + Math.pow(s, 0.85) * (tall(t) + k));
      pos.push(p.x, p.y, p.z);
      if (i < rows && j < arc) {
        const a = i * (arc + 1) + j;
        const b = a + arc + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shell.setIndex(idx);
  shell.computeVertexNormals();
  bones.push(shell.toNonIndexed());

  const eyes: GlowSpot[] = [];
  const tooth = (d: number, lat: number, up: number, len: number, r: number, inward: number) =>
    bone([at(d, lat, up), at(d + len * 0.06, lat - inward * 0.4, up - len * 0.5), at(d + len * 0.22, lat - inward, up - len)], r, 0.08, 7);
  for (const side of [-1, 1]) {
    const edge = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => at(t * depth, side * wide(t), rim(t)));
    bone(edge, 1.7, 1.5);
    for (let i = 0; i < 11; i++) {
      const t = 0.03 + i * 0.058;
      tooth(t * depth, side * wide(t), rim(t), i === 1 ? 8.6 : 3.6 + (i % 3) * 1.0, i === 1 ? 1.25 : 0.72, side * 0.7);
    }
    // Lower jaw lying in the snow on either side of the road
    const jaw = [-3, 8, 20, 32, 41].map((d, i) => {
      const p = ground(d, side * [19.5, 22.5, 24.5, 27.5, 28][i]);
      p.y += [1.6, 1.2, 1.5, 4, 10.5][i];
      return p;
    });
    bone(jaw, 1.7, 2.4, 9);
    for (let i = 0; i < 8; i++) {
      const d = -1 + i * 3.4;
      const lat = side * THREE.MathUtils.lerp(20, 25, i / 8);
      const p = ground(d, lat);
      const len = i === 1 ? 8 : 3.4 + (i % 3) * 0.9;
      bone([p.clone().add(V(0, 1.4, 0)), p.clone().add(V(0, 1.4 + len * 0.55, 0)), at(d + 1.4, lat - side * 0.8, 0).setY(p.y + 1.4 + len)], i === 1 ? 1.1 : 0.7, 0.08, 7);
    }
    // Horns sweeping back over the first ribs
    bone([at(38, side * 15, 28), at(47, side * 21, 37), at(60, side * 25, 41), at(75, side * 24, 50)], 3.0, 0.25, 9);
    bone([at(41, side * 23, 20), at(49, side * 30, 24), at(59, side * 33, 32)], 2.0, 0.2, 8);
    bone([at(0.62 * depth, side * 12, 29), at(0.62 * depth + 5, side * 14, 34), at(0.62 * depth + 12, side * 14, 37)], 1.2, 0.12, 7);
    eyes.push({ p: at(0.68 * depth, side * 23.6, 19), c: new THREE.Color(0.25, 0.75, 1.0), size: 13, blink: 0 });
  }
  bone([at(0, -15.5, 15), at(-1.6, -8, 17.5), at(-2, 0, 18.4), at(-1.6, 8, 17.5), at(0, 15.5, 15)], 1.7, 1.7);
  for (const lat of [-11, -7.4, -3.6, 0, 3.6, 7.4, 11]) tooth(-1.4, lat, 17.4 - Math.abs(lat) * 0.12, 2.6 + (Math.abs(lat) > 9 ? 1.4 : 0), 0.65, 0);

  // Spine and rib cage
  const spineUp = (d: number) => 27 + 6 * Math.sin(THREE.MathUtils.clamp((d - 46) / 120, 0, 1) * Math.PI) - THREE.MathUtils.smoothstep(d, 145, 215) * 27;
  const spineLat = (d: number) => THREE.MathUtils.smoothstep(d, 150, 205) * 30;
  const back: THREE.Vector3[] = [];
  for (let d = 42; d <= 212; d += 6.2) {
    const [lat, up] = [spineLat(d), spineUp(d)];
    back.push(at(d, lat, up));
    const s = THREE.MathUtils.lerp(1, 0.4, THREE.MathUtils.smoothstep(d, 130, 210));
    // Vertebra with a tall swept spine and stubby wings
    bone([at(d - 2.1, lat, up), at(d, lat, up + 0.5), at(d + 2.1, lat, up)], 2.7 * s, 2.5 * s, 8);
    bone([at(d, lat, up + 1), at(d + 2, lat, up + 5 * s), at(d + 5, lat, up + 9.5 * s)], 1.15 * s, 0.15, 6);
    if (d > 134) for (const side of [-1, 1]) bone([at(d, lat, up), at(d + 1, lat + side * 5 * s, up + 0.6)], 0.9 * s, 0.25, 6);
  }
  bone(back, 1.5, 0.6, 8);
  let broken = 0;
  for (let d = 56; d <= 134; d += 8.6) {
    const grow = 0.86 + 0.24 * Math.sin(((d - 50) / 92) * Math.PI);
    for (const side of [-1, 1]) {
      const hw = sampleAt(d).halfWidth;
      const foot = ground(d + 5, side * (hw + 11.5));
      foot.y -= 2.5;
      const up = spineUp(d);
      const pts = [at(d, side * 1.5, up), at(d + 0.5, side * 13 * grow, up + 1.5), at(d + 1.6, side * (hw + 11.5) * grow, up * 0.74), at(d + 3.4, side * (hw + 15.5) * grow, up * 0.36), foot];
      // A few ribs have snapped off
      if (++broken % 7 === 0) bone([pts[0], pts[1], pts[2]], 1.55, 0.5);
      else bone(pts, 1.6, 0.95);
    }
  }
  const boneMat = createBoneMaterial();
  const skeleton = new THREE.Mesh(mergeGeometries(bones), boneMat);
  skeleton.castShadow = true;
  group.add(skeleton);

  // Crystals: a palace of them rising through the lake ice, and seams breaking out beside the road
  const crystalMat = createCrystalMaterial();
  const dummy = new THREE.Object3D();
  const palace: THREE.Matrix4[] = [];
  for (const [x, z, s, ry] of [
    [186, 206, 128, 0.3], [150, 222, 78, 2.1], [214, 186, 70, 4.0], [176, 176, 52, 1.2], [205, 240, 60, 5.2], [128, 196, 44, 3.0], [235, 222, 38, 0.9],
  ]) {
    dummy.position.set(x, -8, z);
    dummy.rotation.set((rand() - 0.5) * 0.16, ry, (rand() - 0.5) * 0.16);
    dummy.scale.set(s * 0.9, s, s * 0.9);
    dummy.updateMatrix();
    palace.push(dummy.matrix.clone());
  }
  const cluster = new THREE.InstancedMesh(buildCrystal(rand, 11, 0.24), crystalMat, palace.length);
  palace.forEach((m, i) => cluster.setMatrixAt(i, m));
  cluster.computeBoundingSphere();
  group.add(cluster);
  const { from: a, to: b } = dragonSpan(track);
  group.add(
    scatterAlongTrack({
      track, rand, heightAt, geo: buildCrystal(rand, 6, 0.22), mat: crystalMat, count: 120, reach: 60, sink: 0.12, tilt: 0.25,
      accept: (p) =>
        p.dist > p.hw + 9 && p.y > 0 && p.slope < 1.3 && !(p.sample.distance > a - 12 && p.sample.distance < b + 30 && p.dist < p.hw + 24) &&
        (p.sample.zone === 'hills' || p.sample.zone === 'beach') && valueNoise(p.x * 0.035 + 11, p.z * 0.035) > 0.5,
      scale: () => 3.5 + Math.pow(rand(), 2.5) * 13,
    })
  );
  for (const m of palace) {
    const p = V(0, 0.16, 0).applyMatrix4(m);
    eyes.push({ p, c: new THREE.Color(0.10, 0.26, 0.36), size: 60, blink: 0 });
  }
  const { points, material: glowMat } = createGlowPoints(eyes);
  points.renderOrder = 12;
  group.add(points);

  const animated = [crystalMat, glowMat];
  return {
    materials: [...animated, boneMat],
    update: (elapsed) => {
      for (const m of animated) m.uniforms.uTime.value = elapsed;
    },
  };
}
