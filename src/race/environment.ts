import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loftBody } from '../models/carBody';
import { TrackSample } from './raceTypes';
import { RaceTrackSpline } from './trackSpline';
import { addBayWonders, WORLD_TREE } from './wonders';
import { buildBoulderGeometry, buildTunnelHill, paint, ridged, scatterAlongTrack, valueNoise } from './sceneryKit';
import {
  createDuskHouseMaterial,
  createDuskPropMaterial,
  createDuskSeaMaterial,
  createDuskSkyMaterial,
  createDuskTerrainMaterial,
} from './shaders/duskShaders';

export interface RaceEnvironmentVisuals {
  group: THREE.Group;
  /** Dome that follows the camera; its material can be swapped for another hour. */
  sky: THREE.Mesh;
  /** Things that belong to daylight or to the dark only. */
  dayOnly: THREE.Object3D[];
  nightOnly: THREE.Object3D[];
  update: (dt: number, elapsed: number, cameraPos: THREE.Vector3) => void;
  dispose: () => void;
}

export const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(flat);
  parts.forEach((p) => p.dispose());
  flat.forEach((p) => p.dispose());
  return merged;
}

/** Tapered tube through a list of points. */
export function limb(points: THREE.Vector3[], r0: number, r1: number, sides: number, perPoint = 3, ripple = 0.07): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = points.length * perPoint;
  const geo = new THREE.TubeGeometry(curve, segs, 1, sides, false);
  const p = geo.attributes.position;
  const c = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = THREE.MathUtils.lerp(r0, r1, i / segs) * (1 + (i % 2) * ripple);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  return geo;
}

/** Palm with individual leaflets hanging from each arched frond. */
function buildPalm(): THREE.BufferGeometry {
  const trunk = paint(
    limb([new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0.25, 3.5, 0), new THREE.Vector3(0.95, 7, 0), new THREE.Vector3(2, 10, 0)], 0.42, 0.2, 6),
    rgb(0.27, 0.225, 0.185),
    rgb(0.38, 0.32, 0.255)
  );
  const pos: number[] = [];
  const col: number[] = [];
  const fronds = 15;
  const steps = 11;
  for (let f = 0; f < fronds; f++) {
    const yaw = f * 2.39996;
    const tier = f / fronds;
    const len = 4.3 + (f % 3) * 0.45;
    const rise = 2.0 - tier * 2.3;
    const droop = 2.6 + tier * 1.6;
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const spine = (t: number): [number, number, number] => {
      const r = t * len * (1 - 0.1 * tier);
      return [2 + cy * r, 10 + rise * t - droop * t * t * t - 0.25 * t, sy * r];
    };
    const push = (v: [number, number, number], shade: number) => {
      pos.push(...v);
      col.push(0.19 * shade + 0.06 * tier, 0.31 * shade, 0.095 * shade);
    };
    for (let i = 0; i < steps; i++) {
      const [a, b] = [spine(i / steps), spine((i + 0.62) / steps)];
      const t = (i + 0.5) / steps;
      const reach = 1.25 * Math.pow(Math.sin(Math.PI * (0.1 + 0.86 * t)), 0.6);
      for (const side of [-1, 1]) {
        push(a, 0.75);
        push(b, 0.8);
        push([b[0] - sy * reach * side + cy * 0.42, b[1] - reach * 0.52, b[2] + cy * reach * side + sy * 0.42], 1.3);
      }
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  leaves.computeVertexNormals();
  return mergeParts([trunk, leaves]);
}

/** Leafy mass: a lumpy ellipsoid with darker undersides. */
function foliageBlob(
  x: number, y: number, z: number, rx: number, ry: number, rz: number, detail: number, under: THREE.Color, over: THREE.Color
): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = 0.74 + valueNoise(a * 2.3 + x * 3 + 20, c * 2.3 + b * 2.7 + 20) * 0.42 + valueNoise(a * 6 + 40, c * 6 + b * 5 + 40) * 0.16;
    p.setXYZ(i, a * n * rx, b * n * ry, c * n * rz);
  }
  g.computeVertexNormals();
  g.translate(x, y, z);
  return paint(g, under, over);
}

/** Mediterranean umbrella pine. */
export function buildUmbrellaPine(): THREE.BufferGeometry {
  const bark = [rgb(0.25, 0.185, 0.145), rgb(0.35, 0.265, 0.205)] as const;
  const under = rgb(0.075, 0.12, 0.055);
  const over = rgb(0.225, 0.315, 0.12);
  return mergeParts([
    paint(limb([new THREE.Vector3(0, -0.8, 0), new THREE.Vector3(0.3, 3, 0.1), new THREE.Vector3(0.1, 6.6, 0)], 0.42, 0.24, 6), ...bark),
    paint(limb([new THREE.Vector3(0.2, 4.6, 0), new THREE.Vector3(1.4, 6.2, 0.6), new THREE.Vector3(2.3, 7.2, 0.8)], 0.17, 0.09, 5), ...bark),
    paint(limb([new THREE.Vector3(0.2, 4.9, 0), new THREE.Vector3(-1.2, 6.3, -0.7), new THREE.Vector3(-2, 7.2, -1.1)], 0.17, 0.09, 5), ...bark),
    foliageBlob(0, 7.9, 0, 3.3, 1.35, 3.1, 2, under, over),
    foliageBlob(2.3, 7.5, 0.9, 2.1, 0.95, 2.0, 1, under, over),
    foliageBlob(-2.1, 7.5, -1.1, 2.2, 1.0, 2.0, 1, under, over),
  ]);
}

export function buildCypress(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 11, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const flame = Math.pow(Math.sin(Math.PI * Math.min(0.12 + t * 0.88, 1)), 0.75);
    const r = Math.hypot(p.getX(i), p.getZ(i)) * flame * (0.8 + 0.38 * valueNoise(Math.cos(a) * 2 + 9, Math.sin(a) * 2 + t * 11));
    p.setXYZ(i, Math.cos(a) * r, 0.3 + t * 9, Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return mergeParts([
    paint(new THREE.CylinderGeometry(0.16, 0.22, 1.8, 5).translate(0, 0, 0), rgb(0.27, 0.2, 0.15), rgb(0.33, 0.24, 0.18)),
    paint(g, rgb(0.07, 0.115, 0.055), rgb(0.17, 0.235, 0.1)),
  ]);
}

export function buildGrassClump(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (let b = 0; b < 13; b++) {
    const a = b * 2.4;
    const h = 0.55 + ((b * 7) % 5) * 0.17;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r = 0.1 + (b % 4) * 0.09;
    pos.push(c * r - s * 0.05, 0, s * r + c * 0.05, c * r + s * 0.05, 0, s * r - c * 0.05, c * (r + h * 0.42), h, s * (r + h * 0.42));
    col.push(0.24, 0.25, 0.1, 0.24, 0.25, 0.1, 0.7, 0.58, 0.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Walls run 7 m below ground so houses can step down a slope without floating. */
function houseVolume(w: number, h: number, d: number, x: number, z: number, roof: 'gable' | 'hip' | 'flat'): THREE.BufferGeometry[] {
  const tag = (g: THREE.BufferGeometry, v: number) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    flat.setAttribute('aRoof', new THREE.Float32BufferAttribute(new Array(flat.attributes.position.count).fill(v), 1));
    return flat;
  };
  const out = [tag(new THREE.BoxGeometry(w, h + 7, d).translate(x, (h - 7) / 2, z), 0)];
  const [ex, ez] = [w / 2 + 0.45, d / 2 + 0.45];
  if (roof === 'flat') {
    out.push(tag(new THREE.BoxGeometry(w + 0.5, 0.5, d + 0.5).translate(x, h + 0.2, z), 0));
    return out;
  }
  const rise = Math.min(w, d) * 0.27;
  const ridge = roof === 'gable' ? ez : Math.max(ez - ex * 0.9, 0.2);
  const [y0, y1] = [h - 0.05, h + rise];
  const [A, B, C, D] = [[-ex, y0, -ez], [ex, y0, -ez], [ex, y0, ez], [-ex, y0, ez]];
  const [P, Q] = [[0, y1, -ridge], [0, y1, ridge]];
  const tri = [B, P, C, C, P, Q, D, Q, A, A, Q, P, A, P, B, C, Q, D].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
  g.computeVertexNormals();
  g.translate(x, 0, z);
  out.push(tag(g, 1));
  return out;
}

function buildHouses(): THREE.BufferGeometry[] {
  return [
    houseVolume(9, 6.4, 8, 0, 0, 'hip'),
    [...houseVolume(8, 9.4, 9, 0, 0, 'gable'), ...houseVolume(6, 3.3, 7, 6.6, 0.6, 'flat')],
    [...houseVolume(10, 6.3, 7, 0, 0, 'gable'), ...houseVolume(5, 9.6, 5, -5.6, 0.8, 'hip')],
    [...houseVolume(7, 12.6, 7.5, 0, 0, 'hip'), ...houseVolume(5.5, 6.3, 6.5, 5.6, -0.3, 'gable')],
  ].map((parts) => {
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
}

/** Two stands with a crowd, one on each side of the straight at `s0`. Returns the shared steel material. */
export function addGrandstands(group: THREE.Group, s0: TrackSample, rand: () => number, canopy: string): THREE.MeshStandardMaterial {
  const dummy = new THREE.Object3D();
  const concrete = new THREE.MeshStandardMaterial({ color: '#b9b2a8', roughness: 0.9 });
  const canvasMat = new THREE.MeshStandardMaterial({ color: canopy, roughness: 0.8, side: THREE.DoubleSide });
  const steel = new THREE.MeshStandardMaterial({ color: '#59606b', roughness: 0.5, metalness: 0.6 });
  const crowd: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const clothes = ['#c8b8a0', '#8c3b32', '#31506b', '#d9d4c8', '#5c6b48', '#b98238', '#3c3f49', '#a9b7c2'];
  for (const side of [-1, 1]) {
    const stand = new THREE.Group();
    const lat = side * (s0.halfWidth + 13);
    stand.position.set(s0.pos.x + s0.right.x * lat, s0.pos.y - 0.4, s0.pos.z + s0.right.z * lat);
    // Local +x points away from the road on both sides
    stand.rotation.y = Math.atan2(-s0.right.z * side, s0.right.x * side);
    stand.updateMatrix();
    for (let t = 0; t < 6; t++) {
      const h = 1.4 + t * 0.95;
      const tier = new THREE.Mesh(new THREE.BoxGeometry(1.7, h + 5, 54), concrete);
      tier.position.set(t * 1.7, (h - 5) / 2, 0);
      tier.receiveShadow = true;
      stand.add(tier);
      for (let k = 0; k < 46; k++) {
        if (rand() < 0.24) continue;
        dummy.position.set(t * 1.7 + 0.1 + rand() * 0.3, h + 0.5, -26 + k * 1.15 + rand() * 0.4);
        dummy.rotation.set(0, rand() * 0.8, 0);
        dummy.scale.setScalar(0.85 + rand() * 0.3);
        dummy.updateMatrix();
        crowd.push({ m: stand.matrix.clone().multiply(dummy.matrix), c: new THREE.Color(clothes[Math.floor(rand() * clothes.length)]) });
      }
    }
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 56, 12, 1, true, -0.42, 0.84).rotateX(-Math.PI / 2), canvasMat);
    roof.rotation.z = -0.12;
    roof.position.set(4.6, -4.4, 0);
    roof.castShadow = true;
    stand.add(roof);
    for (let k = -2; k <= 2; k++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 13, 8), steel);
      post.position.set(9.6, 4.6, k * 13);
      stand.add(post);
    }
    group.add(stand);
  }
  const people = new THREE.InstancedMesh(
    mergeParts([new THREE.CapsuleGeometry(0.24, 0.5, 2, 6), new THREE.SphereGeometry(0.17, 6, 5).translate(0, 0.66, 0)]),
    new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    crowd.length
  );
  crowd.forEach((p, i) => {
    people.setMatrixAt(i, p.m);
    people.setColorAt(i, p.c);
  });
  people.computeBoundingSphere();
  group.add(people);
  return steel;
}

interface Sailer {
  group: THREE.Group;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
}

/**
 * Mediterranean bay at golden hour: limestone cliffs, terracotta villages on the slopes,
 * palms, cypress and umbrella pines, and a sea that clears to turquoise in the shallows.
 */
export function createSunsetBayEnvironment(track: RaceTrackSpline): RaceEnvironmentVisuals {
  const group = new THREE.Group();
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  // 1. Sky
  const skyMat = createDuskSkyMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), skyMat);
  skyDome.renderOrder = 10; // after the solid scenery, so only visible sky is shaded
  group.add(skyDome);

  // 2. Terrain
  const terrainSize = 900;
  const segs = 192;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;

  // Must exceed one grid-cell diagonal, otherwise a triangle can span from a raised
  // hillside vertex to the roadbed and poke up through the asphalt.
  const safeMargin = (terrainSize / segs) * Math.SQRT2 + 2.5;

  // Zone weights blurred along the lap, so cliffs and shoreline ease in instead of stepping
  const n = track.samples.length;
  const blurZone = (zones: string[], radius: number) =>
    track.samples.map((_, i) => {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) if (zones.includes(track.samples[(i + k + n) % n].zone)) sum++;
      return sum / (radius * 2 + 1);
    });
  const bridgeW = blurZone(['bridge'], 9);
  const cliffW = blurZone(['hills', 'tunnel'], 16);
  const beachW = blurZone(['beach'], 14);

  // Distance outside the footprint of the two grandstands (0 = inside), for levelling ground and keeping props off
  const s0 = track.getSampleAtT(0.02);
  const standGap = (x: number, z: number) => {
    const [dx, dz] = [x - s0.pos.x, z - s0.pos.z];
    const along = Math.abs(dx * s0.tangent.x + dz * s0.tangent.z) - 31;
    const across = Math.abs(dx * s0.right.x + dz * s0.right.z) - (s0.halfWidth + 27);
    return Math.max(along, across, 0);
  };
  const byGrandstand = (x: number, z: number) => standGap(x, z) < 2;
  const byWorldTree = (x: number, z: number) => Math.hypot(x - WORLD_TREE.x, z - WORLD_TREE.z) < WORLD_TREE.clear;

  const heightAt = (x: number, z: number): number => {
    const { dist, sample } = track.distanceToTrack(x, z);
    if (sample.zone === 'bridge') return -9.5 + valueNoise(x * 0.04, z * 0.04) * 3;

    // Banked corners drop one road edge below the centreline, so sink the bed by that much too
    const safeRoadY = sample.pos.y - 1.95 - Math.abs(Math.sin(sample.bankAngle)) * sample.halfWidth;
    const shoulder = dist - (sample.halfWidth + safeMargin);
    if (shoulder < 0) return safeRoadY;

    const cliff = cliffW[sample.index];
    const beach = beachW[sample.index];
    const rough = ridged(x * 0.011, z * 0.011);
    const n1 = Math.sin(x * 0.015) * Math.cos(z * 0.014) * 6.5;
    const falloff = Math.exp(-shoulder / THREE.MathUtils.lerp(84, 34, beach));

    let h = (sample.pos.y - 0.9) * falloff - (1 - falloff) * 9.5 + n1 * falloff * 0.7 + (rough - 0.4) * (3 + 7 * cliff) * (1 - beach * 0.8);
    // Hills framing the bay and an island inside the lap
    const shape = 0.55 + 0.95 * rough;
    const hillNE = Math.exp(-((x - 165) ** 2 + (z + 275) ** 2) / 15500) * 60;
    const hillNW = Math.exp(-((x + 150) ** 2 + (z + 205) ** 2) / 13500) * 50;
    const isle = Math.exp(-((x - 55) ** 2 + (z - 45) ** 2) / 8600) * 27;
    h = Math.max(h, -8 + (hillNE + hillNW + isle) * shape + n1 * 0.4);
    // Cliff band set back from the road through the hills and around the tunnel
    const gap = THREE.MathUtils.smoothstep(valueNoise(x * 0.009 + 12, z * 0.009 + 31), 0.3, 0.6);
    h += Math.exp(-Math.pow((dist - 60) / 38, 2)) * (6 + 40 * rough) * cliff * gap;

    const step = 7.5;
    const lvl = (h + n1 * 0.5) / step;
    const terraced = (Math.floor(lvl) + THREE.MathUtils.smoothstep(lvl - Math.floor(lvl), 0.42, 0.92)) * step - n1 * 0.5;
    h = THREE.MathUtils.lerp(h, terraced, 0.5 * THREE.MathUtils.smoothstep(h, 5, 15));

    h = THREE.MathUtils.lerp(h, -9, THREE.MathUtils.smoothstep(bridgeW[sample.index], 0, 0.5));
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (terrainSize / 2);
    h = THREE.MathUtils.lerp(h, -9, THREE.MathUtils.smoothstep(edge, 0.82, 0.98));

    if (shoulder < 11) {
      h = THREE.MathUtils.lerp(safeRoadY, Math.min(h, sample.pos.y + 13), THREE.MathUtils.smoothstep(shoulder, 0, 11));
    }
    const pad = 1 - THREE.MathUtils.smoothstep(standGap(x, z), 0, 16);
    if (pad > 0) h = THREE.MathUtils.lerp(h, s0.pos.y - 1.2, pad);
    return h;
  };

  const roadDist = new Float32Array(posAttr.count);
  const seabed = new Uint16Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = heightAt(x, z);
    posAttr.setY(i, y);
    seabed[i] = THREE.DataUtils.toHalfFloat(y);
    const { dist, sample } = track.distanceToTrack(x, z);
    roadDist[i] = dist - sample.halfWidth;
  }
  terrainGeo.setAttribute('aRoad', new THREE.BufferAttribute(roadDist, 1));
  terrainGeo.computeVertexNormals();
  const terrainMat = createDuskTerrainMaterial();
  const land = (geo: THREE.BufferGeometry, role = 'terrain') => {
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.userData.hd = role;
    return mesh;
  };
  group.add(land(terrainGeo));
  const hillGeo = buildTunnelHill(track);
  if (hillGeo) group.add(land(hillGeo));

  // 3. Sea, tinted by the terrain height grid it covers
  const depthTex = new THREE.DataTexture(seabed, segs + 1, segs + 1, THREE.RedFormat, THREE.HalfFloatType);
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;
  const seaMat = createDuskSeaMaterial(depthTex, terrainSize);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), seaMat);
  group.add(sea);

  // 4. Offshore islands
  const isleGeo = buildBoulderGeometry(rgb(1, 1, 1), rgb(1, 1, 1));
  isleGeo.setAttribute('aRoad', new THREE.Float32BufferAttribute(new Array(isleGeo.attributes.position.count).fill(999), 1));
  for (const [x, z, sx, sy, sz, ry] of [
    [-560, -420, 95, 62, 60, 0.4], [-650, 120, 70, 88, 50, 1.2], [520, 380, 85, 70, 55, 0.2], [210, 620, 120, 58, 60, 0.1], [610, -120, 60, 76, 80, 0.8],
  ]) {
    const isle = land(isleGeo, 'isle');
    isle.position.set(x, -6, z);
    isle.scale.set(sx, sy, sz);
    isle.rotation.y = ry;
    group.add(isle);
  }

  // 5. Villages: clustered on the slopes, every house facing roughly downhill
  const houseMat = createDuskHouseMaterial();
  const houseGeos = buildHouses();
  const houses: { x: number; y: number; z: number; ry: number; s: number }[][] = houseGeos.map(() => []);
  const taken: [number, number][] = [];
  for (let attempt = 0; attempt < 5200 && taken.length < 130; attempt++) {
    const x = (rand() - 0.5) * 700;
    const z = (rand() - 0.5) * 700;
    if (valueNoise(x * 0.012 + 61, z * 0.012 + 17) < 0.44) continue;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (sample.zone === 'bridge' || dist < sample.halfWidth + 21 || dist > 190) continue;
    if (sample.zone === 'tunnel' && dist < sample.halfWidth + 42) continue;
    const y = heightAt(x, z);
    if (y < 4 || y > 46 || byGrandstand(x, z) || byWorldTree(x, z)) continue;
    const [gx, gz] = [heightAt(x + 4, z) - heightAt(x - 4, z), heightAt(x, z + 4) - heightAt(x, z - 4)];
    if (Math.hypot(gx, gz) / 8 > 0.85) continue;
    if (taken.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 170)) continue;
    taken.push([x, z]);
    houses[Math.floor(rand() * houses.length)].push({
      x, y, z, ry: Math.atan2(-gx, -gz) + (rand() - 0.5) * 0.5, s: 0.85 + rand() * 0.3,
    });
  }
  houses.forEach((list, k) => {
    const inst = new THREE.InstancedMesh(houseGeos[k], houseMat, list.length);
    list.forEach((h, i) => {
      dummy.position.set(h.x, h.y, h.z);
      dummy.rotation.set(0, h.ry, 0);
      dummy.scale.setScalar(h.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.computeBoundingSphere();
    inst.userData.hd = 'house';
    group.add(inst);
  });
  const clearOfBuildings = (x: number, z: number, r: number) =>
    !byGrandstand(x, z) && !byWorldTree(x, z) && !taken.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < r * r);

  // 6. Vegetation
  const palmMat = createDuskPropMaterial(0.014, 0.55);
  const treeMat = createDuskPropMaterial(0.004, 0.18);
  const grassMat = createDuskPropMaterial(0.1, 0.6);
  const stoneMat = createDuskPropMaterial(0, 0);
  const on = { track, rand, heightAt };
  const palms = scatterAlongTrack({
    ...on, hd: 'palm', castShadow: true, geo: buildPalm(), mat: palmMat, count: 170, reach: 60, sink: 0.1, tilt: 0.12,
    accept: (p) => p.dist > p.hw + 8.5 && p.y > 1.1 && p.y < 12 && p.slope < 0.7 && p.sample.zone !== 'hills' && clearOfBuildings(p.x, p.z, 8),
    scale: () => 0.85 + rand() * 0.45,
  });
  const pines = scatterAlongTrack({
    ...on, hd: 'pine', castShadow: true, geo: buildUmbrellaPine(), mat: treeMat, count: 130, reach: 115, sink: 0.1, tilt: 0.08,
    accept: (p) => p.dist > p.hw + 11 && p.y > 4 && p.slope < 0.9 && p.sample.zone !== 'beach' && clearOfBuildings(p.x, p.z, 9) && valueNoise(p.x * 0.025, p.z * 0.025) > 0.4,
    scale: () => 0.9 + rand() * 0.7,
  });
  const cypresses = scatterAlongTrack({
    ...on, hd: 'cypress', castShadow: true, geo: buildCypress(), mat: treeMat, count: 210, reach: 130, sink: 0.05, tilt: 0.05,
    accept: (p) => p.dist > p.hw + 9 && p.y > 4 && p.slope < 1.0 && p.sample.zone !== 'beach' && clearOfBuildings(p.x, p.z, 7) && valueNoise(p.x * 0.03 + 50, p.z * 0.03) > 0.45,
    scale: () => 0.75 + rand() * 0.75,
  });
  // Long evening shadows across the asphalt come from the trees nearest the road
  group.add(
    palms, pines, cypresses,
    scatterAlongTrack({
      ...on, hd: 'bush', geo: foliageBlob(0, 0.5, 0, 1.3, 1.0, 1.2, 1, rgb(0.1, 0.13, 0.055), rgb(0.33, 0.37, 0.155)), mat: treeMat,
      count: 420, reach: 85, sink: 0.15, tilt: 0.3,
      accept: (p) => p.dist > p.hw + 5.5 && p.y > 3 && p.slope < 1.1 && clearOfBuildings(p.x, p.z, 7),
      scale: () => 0.55 + rand() * 1.1,
    }),
    scatterAlongTrack({
      ...on, hd: 'grass', far: 130, geo: buildGrassClump(), mat: grassMat, count: 1500, reach: 38, sink: 0.05, tilt: 0.2,
      accept: (p) => p.dist > p.hw + 4.2 && p.y > 2.2 && p.slope < 0.9 && !byGrandstand(p.x, p.z),
      scale: () => 0.8 + rand() * 0.9,
    }),
    scatterAlongTrack({
      ...on, hd: 'rock', geo: buildBoulderGeometry(rgb(0.34, 0.285, 0.24), rgb(0.7, 0.62, 0.52)), mat: stoneMat, count: 230, reach: 95, sink: 0.3, tilt: 0.9,
      accept: (p) => p.dist > p.hw + 7.5 && p.y > -1.2 && p.slope < 1.7 && !byGrandstand(p.x, p.z),
      scale: () => 0.6 + Math.pow(rand(), 3) * 3.6,
    })
  );

  const wonder = addBayWonders({ group, track, rand, heightAt }, terrainMat, treeMat);

  // 7. Grandstands on the start straight
  const steel = addGrandstands(group, s0, rand, '#efe6d8');

  // 8. Lighthouse on its own rock
  const lighthouse = new THREE.Group();
  lighthouse.position.set(140, 0, 140);
  const rock = land(isleGeo, 'isle');
  rock.scale.set(21, 13, 18);
  rock.position.y = -2;
  const tower = new THREE.Mesh(
    new THREE.LatheGeometry(
      [[3.3, 0], [2.9, 4], [2.35, 14], [2.05, 24], [2.5, 24.7], [2.9, 25], [2.9, 25.4], [0, 25.4]].map(([x, y]) => new THREE.Vector2(x, y)),
      24
    ),
    new THREE.MeshStandardMaterial({ color: '#ece4d6', roughness: 0.8 })
  );
  const bandMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.32, 2.56, 5, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#a4392c', roughness: 0.75 }));
  bandMesh.position.y = 13;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 2.6, 12), new THREE.MeshBasicMaterial({ color: '#ffe6b0' }));
  lantern.position.y = 26.7;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1.7, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), steel);
  cap.position.y = 28;
  const building = new THREE.Group();
  building.position.y = 6;
  building.add(tower, bandMesh, lantern, cap);
  lighthouse.add(rock, building);
  group.add(lighthouse);

  // 9. Sailing boats
  const hullGeo = loftBody([
    { z: -5, w: 1.1, y0: -0.3, y1: 1.2, n: 2.6, tuck: -0.15 },
    { z: -1, w: 1.6, y0: -0.6, y1: 1.15, n: 2.5, tuck: -0.15 },
    { z: 3, w: 1.15, y0: -0.5, y1: 1.35, n: 2.3, tuck: -0.2 },
    { z: 6, w: 0.08, y0: 0.6, y1: 1.7, n: 2, tuck: -0.2 },
  ]);
  const hullMat = new THREE.MeshStandardMaterial({ color: '#f2ede2', roughness: 0.4 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#fff3df', roughness: 0.85, side: THREE.DoubleSide, emissive: '#6b4a2c', emissiveIntensity: 0.35 });
  const makeSail = (foot: number, luff: number, z: number, y: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 8, 10).translate(0.5, 0.5, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [u, v] = [p.getX(i), p.getY(i)];
      const run = u * (1 - v);
      p.setXYZ(i, Math.sin(Math.min(u, 1) * Math.PI) * (1 - v) * foot * 0.16, y + v * luff, z + run * foot);
    }
    g.computeVertexNormals();
    return new THREE.Mesh(g, sailMat);
  };
  const mastGeo = new THREE.CylinderGeometry(0.06, 0.1, 15, 6).translate(0, 8.2, 0.6);
  const mainSail = makeSail(-5, 13, 0.4, 2.2);
  const jib = makeSail(4.6, 10.5, 0.9, 1.9);
  const sailers: Sailer[] = [
    [185, 195, 48, 36, 0.05], [390, 260, 60, 45, -0.04], [-330, 12, 34, 62, 0.045], [65, 365, 68, 30, 0.035], [-380, -190, 50, 70, -0.03], [300, 420, 80, 40, 0.03],
  ].map(([cx, cz, rx, rz, speed], i) => {
    const boat = new THREE.Group();
    boat.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(mastGeo, steel), mainSail.clone(), jib.clone());
    boat.scale.setScalar(1.15 + (i % 3) * 0.2);
    group.add(boat);
    return { group: boat, cx, cz, rx, rz, speed, phase: i * 1.7 };
  });

  // 10. Gulls
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.3, 0, 0, 0.35, 1.0, 0.28, 0.1, 1.0, 0.28, 0.1, 0, 0, -0.3, 2.0, 0.1, -0.45], 3));
  const gullMat = new THREE.MeshBasicMaterial({ color: '#f3e7dc', side: THREE.DoubleSide });
  const gulls = Array.from({ length: 14 }, () => {
    const g = new THREE.Group();
    const right = new THREE.Mesh(wingGeo, gullMat);
    const left = new THREE.Mesh(wingGeo, gullMat);
    left.scale.x = -1;
    g.add(left, right);
    group.add(g);
    return {
      group: g, left, right, cx: (rand() - 0.5) * 340, cy: 30 + rand() * 24, cz: (rand() - 0.5) * 340,
      radius: 26 + rand() * 34, speed: 0.25 + rand() * 0.15, phase: rand() * Math.PI * 2,
    };
  });

  const timed = [skyMat, seaMat, terrainMat, palmMat, treeMat, grassMat];
  const update = (_dt: number, elapsed: number, cameraPos: THREE.Vector3) => {
    for (const m of timed) m.uniforms.uTime.value = elapsed;
    wonder.update(elapsed);
    skyDome.position.copy(cameraPos);
    for (const b of sailers) {
      const a = elapsed * b.speed + b.phase;
      b.group.position.set(b.cx + Math.cos(a) * b.rx, 0.1 + Math.sin(elapsed * 1.1 + b.phase) * 0.18, b.cz + Math.sin(a) * b.rz);
      b.group.rotation.set(0, Math.atan2(-Math.sin(a) * b.rx * b.speed, Math.cos(a) * b.rz * b.speed), 0.1 + Math.sin(elapsed * 0.9 + b.phase) * 0.04);
    }
    for (const g of gulls) {
      const a = elapsed * g.speed + g.phase;
      g.group.position.set(g.cx + Math.cos(a) * g.radius, g.cy + Math.sin(elapsed * 0.7 + g.phase) * 2.5, g.cz + Math.sin(a) * g.radius);
      g.group.rotation.y = -a;
      // Mostly gliding, with short bursts of flapping
      const flap = Math.sin(elapsed * 7 + g.phase * 4) * 0.45 * THREE.MathUtils.smoothstep(Math.sin(elapsed * 0.6 + g.phase), 0, 0.6);
      g.right.rotation.z = flap;
      g.left.rotation.z = -flap;
    }
  };

  const dispose = () => {
    // Geometries and mapped textures are released by disposeGroupResources() in RaceManager
    for (const m of [...timed, ...wonder.materials, houseMat, stoneMat]) m.dispose();
    depthTex.dispose();
  };

  return { group, sky: skyDome, dayOnly: gulls.map((g) => g.group), nightOnly: [], update, dispose };
}
