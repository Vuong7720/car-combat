import * as THREE from 'three';
import { addAlpineWonders, dragonSpan } from './wonders';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPineGeometry } from './cyberEnvironment';
import { addGrandstands, RaceEnvironmentVisuals } from './environment';
import { buildBoulderGeometry, buildTunnelHill, ridged, scatterAlongTrack, valueNoise } from './sceneryKit';
import {
  ALPINE_COMMON,
  ALPINE_SUN_DIR,
  createAlpineSkyMaterial,
  createAlpineTerrainMaterial,
  createChaletMaterial,
  createIceMaterial,
  createSnowfallMaterial,
} from './shaders/alpineShaders';
import { createDuskPropMaterial } from './shaders/duskShaders';
import { RaceTrackSpline } from './trackSpline';

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

function tagged(g: THREE.BufferGeometry, v: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  flat.setAttribute('aRoof', new THREE.Float32BufferAttribute(new Array(flat.attributes.position.count).fill(v), 1));
  return flat;
}

/** Wide-eaved chalet: stone base, timber floors, balcony and a thick slab of snow on the roof. */
function buildChalet(w: number, h: number, d: number): THREE.BufferGeometry {
  const parts = [
    tagged(new THREE.BoxGeometry(w + 0.3, 9, d + 0.3).translate(0, -2.9, 0), 0.5),
    tagged(new THREE.BoxGeometry(w, h, d).translate(0, 1.6 + h / 2, 0), 0),
    tagged(new THREE.BoxGeometry(w + 0.6, 0.2, 1.5).translate(0, 4.2, d / 2 + 0.7), 0),
    tagged(new THREE.BoxGeometry(w + 0.6, 0.85, 0.12).translate(0, 4.7, d / 2 + 1.4), 0),
    tagged(new THREE.BoxGeometry(0.9, 3.4, 0.9).translate(w * 0.24, h + 3.9, -d * 0.2), 0.5),
  ];
  const eave = 1.6 + h;
  const rise = w * 0.32;
  const ex = w / 2 + 1.5;
  const ez = d / 2 + 1.9;
  const gable = new THREE.Shape([new THREE.Vector2(-w / 2, eave), new THREE.Vector2(w / 2, eave), new THREE.Vector2(0, eave + rise)]);
  parts.push(tagged(new THREE.ExtrudeGeometry(gable, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), 0));
  const drop = (1.5 * rise) / (w / 2);
  const slab = (lift: number, thick: number, v: number) => {
    const s = new THREE.Shape([
      new THREE.Vector2(-ex, eave - drop + lift), new THREE.Vector2(0, eave + rise + lift), new THREE.Vector2(ex, eave - drop + lift),
      new THREE.Vector2(ex, eave - drop + lift + thick), new THREE.Vector2(0, eave + rise + lift + thick), new THREE.Vector2(-ex, eave - drop + lift + thick),
    ]);
    parts.push(tagged(new THREE.ExtrudeGeometry(s, { depth: ez * 2, bevelEnabled: false }).translate(0, 0, -ez), v));
  };
  slab(0, 0.22, 0);
  slab(0.22, 0.75, 1);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Alpine pass on a bright winter morning: snowfields and grey cliffs, a timber village,
 * a frozen lake under the high bridge and gondolas gliding over the road.
 */
export function createAlpineEnvironment(track: RaceTrackSpline): RaceEnvironmentVisuals {
  const group = new THREE.Group();
  let seed = 90127;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  // 1. Sky
  const skyMat = createAlpineSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), skyMat);
  sky.renderOrder = 10; // after the solid scenery, so only visible sky is shaded
  group.add(sky);

  // 2. Terrain
  const size = 1000;
  const segs = 200;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  // Wider than one grid diagonal, so no triangle can span from a slope onto the asphalt
  const safeMargin = (size / segs) * Math.SQRT2 + 2.5;

  const n = track.samples.length;
  const blurZone = (zones: string[], radius: number) =>
    track.samples.map((_, i) => {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) if (zones.includes(track.samples[(i + k + n) % n].zone)) sum++;
      return sum / (radius * 2 + 1);
    });
  const bridgeW = blurZone(['bridge'], 9);
  const peakW = blurZone(['hills', 'tunnel'], 18);

  const s0 = track.getSampleAtT(0.02);
  const standGap = (x: number, z: number) => {
    const [dx, dz] = [x - s0.pos.x, z - s0.pos.z];
    const along = Math.abs(dx * s0.tangent.x + dz * s0.tangent.z) - 31;
    const across = Math.abs(dx * s0.right.x + dz * s0.right.z) - (s0.halfWidth + 27);
    return Math.max(along, across, 0);
  };

  const heightAt = (x: number, z: number): number => {
    const { dist, sample } = track.distanceToTrack(x, z);
    if (sample.zone === 'bridge' && dist < 70) return -9 + valueNoise(x * 0.04, z * 0.04) * 3;
    const bed = sample.pos.y - 1.95 - Math.abs(Math.sin(sample.bankAngle)) * sample.halfWidth;
    const shoulder = dist - (sample.halfWidth + safeMargin);
    if (shoulder < 0) return bed;

    const rough = ridged(x * 0.0085, z * 0.0085);
    const fine = ridged(x * 0.026 + 7, z * 0.026);
    const roll = valueNoise(x * 0.014 + 3, z * 0.014) * 2 - 1;
    const falloff = Math.exp(-shoulder / 95);
    let h = (sample.pos.y - 0.8) * falloff + (1 - falloff) * 7 + roll * 5;
    // Peaks grow with distance from the road and stand closest along the climb
    const away = THREE.MathUtils.smoothstep(dist, THREE.MathUtils.lerp(75, 34, peakW[sample.index]), 210);
    h += away * (22 + 112 * rough * rough + 9 * fine);
    // The ground outside the lap closes the valley in
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (size / 2);
    h += THREE.MathUtils.smoothstep(edge, 0.62, 0.95) * (35 + 60 * rough);

    // Basin of the frozen lake
    h = THREE.MathUtils.lerp(h, -9, THREE.MathUtils.smoothstep(bridgeW[sample.index], 0, 0.5) * (1 - THREE.MathUtils.smoothstep(dist, 70, 150)));
    if (shoulder < 12) {
      h = THREE.MathUtils.lerp(bed, Math.min(h, sample.pos.y + 11), THREE.MathUtils.smoothstep(shoulder, 0, 12));
    }
    const pad = 1 - THREE.MathUtils.smoothstep(standGap(x, z), 0, 18);
    return pad > 0 ? THREE.MathUtils.lerp(h, s0.pos.y - 1.2, pad) : h;
  };

  const roadDist = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    pos.setY(i, heightAt(x, z));
    const { dist, sample } = track.distanceToTrack(x, z);
    roadDist[i] = dist - sample.halfWidth;
  }
  geo.setAttribute('aRoad', new THREE.BufferAttribute(roadDist, 1));
  geo.computeVertexNormals();
  const terrainMat = createAlpineTerrainMaterial();
  group.add(new THREE.Mesh(geo, terrainMat));
  const hill = buildTunnelHill(track);
  if (hill) group.add(new THREE.Mesh(hill, terrainMat));

  // 3. Frozen lake
  const iceMat = createIceMaterial();
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), iceMat);
  group.add(ice);

  // 4. Village
  const chaletMat = createChaletMaterial();
  const chaletGeos = [buildChalet(9, 5.6, 8), buildChalet(11, 8.2, 10), buildChalet(7, 5.2, 7.5)];
  const spots: { x: number; y: number; z: number; ry: number; s: number }[][] = chaletGeos.map(() => []);
  const taken: [number, number][] = [];
  for (let attempt = 0; attempt < 6000 && taken.length < 74; attempt++) {
    const x = (rand() - 0.5) * 680;
    const z = (rand() - 0.5) * 680;
    if (valueNoise(x * 0.011 + 21, z * 0.011 + 77) < 0.42) continue;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 20 || dist > 130 || sample.zone === 'bridge') continue;
    if (sample.zone === 'tunnel' && dist < sample.halfWidth + 44) continue;
    const y = heightAt(x, z);
    if (y < 3 || standGap(x, z) < 4) continue;
    const [gx, gz] = [heightAt(x + 4, z) - heightAt(x - 4, z), heightAt(x, z + 4) - heightAt(x, z - 4)];
    if (Math.hypot(gx, gz) / 8 > 0.55 || taken.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 330)) continue;
    taken.push([x, z]);
    spots[Math.floor(rand() * spots.length)].push({ x, y, z, ry: Math.atan2(-gx, -gz) + (rand() - 0.5) * 0.4, s: 0.9 + rand() * 0.25 });
  }
  spots.forEach((list, k) => {
    const inst = new THREE.InstancedMesh(chaletGeos[k], chaletMat, list.length);
    list.forEach((h, i) => {
      dummy.position.set(h.x, h.y, h.z);
      dummy.rotation.set(0, h.ry, 0);
      dummy.scale.setScalar(h.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.castShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });
  const dragon = dragonSpan(track);
  const byDragon = (x: number, z: number) => {
    const { dist, sample } = track.distanceToTrack(x, z);
    return sample.distance > dragon.from - 10 && sample.distance < dragon.to + 25 && dist < sample.halfWidth + 22;
  };
  const clear = (x: number, z: number, r: number) =>
    standGap(x, z) > 2 && !byDragon(x, z) && !taken.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < r * r);

  // 5. Forest and boulders
  const treeMat = createDuskPropMaterial(0.003, 0.05, ALPINE_COMMON);
  const stoneMat = createDuskPropMaterial(0, 0, ALPINE_COMMON);
  const on = { track, rand, heightAt };
  const snowy = (tint: number) => buildPineGeometry(rand, rgb(0.74, 0.82, 0.92), rgb(0.06 * tint, 0.13 * tint, 0.1 * tint));
  const near = scatterAlongTrack({
    ...on, castShadow: true, geo: snowy(1), mat: treeMat, count: 330, reach: 34, sink: 0.25, tilt: 0.07,
    accept: (p) => p.dist > p.hw + 9 && p.y > 1 && p.slope < 1.0 && clear(p.x, p.z, 9) && valueNoise(p.x * 0.03, p.z * 0.03) > 0.36,
    scale: () => 0.8 + rand() * 0.95,
  });
  group.add(
    near,
    scatterAlongTrack({
      ...on, geo: snowy(1.25), mat: treeMat, count: 620, reach: 170, sink: 0.25, tilt: 0.06,
      accept: (p) => p.dist > p.hw + 30 && p.y > 1 && p.y < 78 && p.slope < 1.05 && clear(p.x, p.z, 10) && valueNoise(p.x * 0.02 + 40, p.z * 0.02) > 0.4,
      scale: () => 1 + rand() * 1.1,
    }),
    scatterAlongTrack({
      ...on, geo: buildBoulderGeometry(rgb(0.27, 0.28, 0.32), rgb(0.95, 0.97, 1.0)), mat: stoneMat, count: 210, reach: 90, sink: 0.3, tilt: 0.4,
      accept: (p) => p.dist > p.hw + 7.5 && p.y > -1 && p.slope < 1.6 && standGap(p.x, p.z) > 2,
      scale: () => 0.6 + Math.pow(rand(), 3) * 3.8,
    })
  );

  const wonder = addAlpineWonders({ group, track, rand, heightAt });
  addGrandstands(group, s0, rand, '#d8dee6');

  // 6. Gondolas crossing above the lap
  const steel = new THREE.MeshStandardMaterial({ color: '#5b6370', roughness: 0.5, metalness: 0.6 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: '#b5382c', roughness: 0.35, metalness: 0.2 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1b2430', roughness: 0.1, metalness: 0.5 });
  const wireMat = new THREE.MeshBasicMaterial({ color: '#2b313b' });
  const cabins: { group: THREE.Group; line: THREE.Vector3[]; lengths: number[]; total: number; phase: number }[] = [];
  const cabinGeo = new THREE.SphereGeometry(1.5, 14, 10).scale(1, 0.95, 1.25);
  const windowGeo = new THREE.SphereGeometry(1.53, 14, 4, 0, Math.PI * 2, 1.15, 0.62).scale(1, 0.95, 1.25);
  const hangerGeo = new THREE.CylinderGeometry(0.07, 0.07, 3, 5).translate(0, 2.6, 0);
  for (const [ax, az, bx, bz] of [[-150, 40, 150, 130], [60, -150, 215, -10]]) {
    const towers = 4;
    const tops: THREE.Vector3[] = [];
    for (let i = 0; i < towers; i++) {
      let [x, z] = [THREE.MathUtils.lerp(ax, bx, i / (towers - 1)), THREE.MathUtils.lerp(az, bz, i / (towers - 1))];
      // Slide a pylon along the line until it stands clear of the road
      for (let tries = 0; tries < 12; tries++) {
        const { dist, sample } = track.distanceToTrack(x, z);
        if (dist > sample.halfWidth + 9 && clear(x, z, 8)) break;
        x += (bx - ax) * 0.03;
        z += (bz - az) * 0.03;
      }
      const y = heightAt(x, z);
      const tall = Math.max(22, 48 - y * 0.35);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, tall + 6, 8), steel);
      mast.position.set(x, y + (tall - 6) / 2, z);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(5, 0.6, 0.8), steel);
      arm.position.set(x, y + tall, z);
      arm.rotation.y = Math.atan2(bx - ax, bz - az);
      group.add(mast, arm);
      tops.push(new THREE.Vector3(x, y + tall, z));
    }
    const line: THREE.Vector3[] = [];
    for (let i = 0; i < towers - 1; i++) {
      for (let k = 0; k < 12; k++) {
        const p = tops[i].clone().lerp(tops[i + 1], k / 12);
        p.y -= Math.sin((k / 12) * Math.PI) * 4;
        line.push(p);
      }
    }
    line.push(tops[towers - 1]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 60, 0.07, 4), wireMat));
    const lengths = [0];
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + line[i].distanceTo(line[i - 1]));
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const cabin = new THREE.Group();
      cabin.add(new THREE.Mesh(cabinGeo, cabinMat), new THREE.Mesh(windowGeo, glassMat), new THREE.Mesh(hangerGeo, steel));
      cabin.position.y = -4.1;
      g.add(cabin);
      g.rotation.y = Math.atan2(bx - ax, bz - az);
      group.add(g);
      cabins.push({ group: g, line, lengths, total: lengths[lengths.length - 1], phase: i / 5 });
    }
  }

  // 7. Snowfall
  const flakes = 1100;
  const flakeGeo = new THREE.BufferGeometry();
  const flakePos = new Float32Array(flakes * 3).map(() => rand());
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePos, 3));
  flakeGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(flakes).map(() => rand()), 1));
  const flakeMat = createSnowfallMaterial();
  const snowfall = new THREE.Points(flakeGeo, flakeMat);
  snowfall.frustumCulled = false;
  snowfall.renderOrder = 9;
  group.add(snowfall);

  const timed = [skyMat, terrainMat, treeMat, flakeMat];
  const update = (_dt: number, elapsed: number, cameraPos: THREE.Vector3) => {
    for (const m of timed) m.uniforms.uTime.value = elapsed;
    flakeMat.uniforms.uViewH.value = window.innerHeight * Math.min(window.devicePixelRatio, 1.5);
    wonder.update(elapsed);
    sky.position.copy(cameraPos);
    for (const c of cabins) {
      // There and back again along the line
      const u = (elapsed * 0.012 + c.phase) % 1;
      const d = (u < 0.5 ? u * 2 : 2 - u * 2) * c.total;
      let i = 1;
      while (i < c.lengths.length - 1 && c.lengths[i] < d) i++;
      c.group.position.lerpVectors(c.line[i - 1], c.line[i], (d - c.lengths[i - 1]) / (c.lengths[i] - c.lengths[i - 1]));
      c.group.rotation.z = Math.sin(elapsed * 0.8 + c.phase * 20) * 0.04;
    }
  };
  const dispose = () => {
    // Geometries are released by disposeGroupResources() in RaceManager
    for (const m of [...timed, ...wonder.materials, iceMat, chaletMat, stoneMat]) m.dispose();
  };
  return { group, sunDirection: ALPINE_SUN_DIR.clone(), update, dispose };
}
