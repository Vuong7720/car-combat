import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RaceEnvironmentVisuals } from './environment';
import { RaceTrackSpline } from './trackSpline';
import { buildBoulderGeometry, buildTunnelHill, paint, ridged, scatterAlongTrack, valueNoise } from './sceneryKit';
import {
  createGlowPointsMaterial,
  createNightPropMaterial,
  createNightRockMaterial,
  createNightSkyMaterial,
  createNightTowerMaterial,
  createNightWaterMaterial,
  NIGHT_MOON_DIR,
} from './shaders/nightShaders';

interface HoverDrone {
  group: THREE.Group;
  centerX: number;
  centerY: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
}

const AMBER = new THREE.Color(1.0, 0.62, 0.28);
const TEAL = new THREE.Color(0.1, 0.72, 0.78);
const RED = new THREE.Color(1.0, 0.16, 0.12);

function createSignTexture(title: string, sub: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 1024, 384);
  bg.addColorStop(0, '#0a0f1c');
  bg.addColorStop(1, '#161d30');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 384);
  ctx.fillStyle = color;
  ctx.fillRect(64, 92, 10, 200);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f1ea';
  ctx.font = '700 128px "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillText(title, 110, 162, 860);
  ctx.fillStyle = color;
  ctx.font = '600 50px "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillText(sub, 114, 262, 850);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z).toNonIndexed();
}

/** Four unit-sized (1x1x1, base at y=0) tower silhouettes. */
function buildTowerGeometries(): THREE.BufferGeometry[] {
  const stepped = [
    box(1, 0.5, 1, 0, 0, 0),
    box(0.8, 0.27, 0.8, 0, 0.5, 0),
    box(0.56, 0.16, 0.56, 0, 0.77, 0),
    box(0.3, 0.03, 0.3, 0, 0.93, 0),
    box(0.03, 0.14, 0.03, 0, 0.93, 0),
  ];
  const slabs = [
    box(0.46, 1, 0.92, -0.25, 0, 0),
    box(0.46, 0.84, 1, 0.25, 0, 0.02),
    box(0.2, 0.92, 0.5, 0, 0, 0),
    box(0.22, 0.025, 0.4, -0.25, 1, 0),
  ];
  const tapered = new THREE.CylinderGeometry(0.36, 0.56, 0.94, 8, 1).translate(0, 0.47, 0).toNonIndexed();
  tapered.computeVertexNormals();
  const taper = [tapered, box(0.34, 0.05, 0.34, 0, 0.94, 0), box(0.025, 0.2, 0.025, 0, 0.96, 0)];
  const podium = [
    box(1.3, 0.1, 1.3, 0, 0, 0),
    box(0.74, 0.9, 0.74, 0, 0.1, 0),
    box(0.86, 0.02, 0.86, 0, 0.42, 0),
    box(0.86, 0.02, 0.86, 0, 0.72, 0),
    box(0.4, 0.04, 0.24, 0.1, 1, 0.1),
  ];
  return [stepped, slabs, taper, podium].map((parts) => {
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
}

/** Conifer with drooping, irregular branch tiers. */
export function buildPineGeometry(
  rand: () => number,
  tips = new THREE.Color(0.105, 0.185, 0.135),
  core = new THREE.Color(0.05, 0.1, 0.085)
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    paint(
      new THREE.CylinderGeometry(0.1, 0.24, 3, 5).translate(0, 1.5, 0).toNonIndexed(),
      new THREE.Color(0.12, 0.08, 0.07),
      new THREE.Color(0.16, 0.11, 0.09)
    )
  );
  const tiers = 7;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const r = 2.15 * Math.pow(1 - k, 0.85) + 0.28;
    const h = 1.75 - k * 0.45;
    const cone = new THREE.ConeGeometry(r, h, 11, 1, true);
    const p = cone.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) continue;
      // Alternate long and short branch tips; first and last ring vertices must match to stay closed
      const ringIdx = Math.round(((Math.atan2(p.getX(i), p.getZ(i)) + Math.PI * 2) / (Math.PI * 2)) * 11) % 11;
      const s = (ringIdx % 2 ? 0.68 : 1.06) + Math.sin(ringIdx * 5.1 + t * 2.3) * 0.12;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) - (s > 0.9 ? 0.32 : 0), p.getZ(i) * s);
    }
    cone.rotateY(rand() * 6.28);
    cone.translate(0, 1.7 + t * 1.02, 0);
    const flat = cone.toNonIndexed();
    flat.computeVertexNormals();
    parts.push(paint(flat, tips, core));
    cone.dispose();
  }
  parts.forEach((p) => p.deleteAttribute('uv'));
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Night canyon beside a city: layered rock walls lit by street lamps and the moon,
 * pine-covered slopes, a dark reflective lake and towers fading into haze.
 */
export function createNeonCanyonEnvironment(track: RaceTrackSpline): RaceEnvironmentVisuals {
  const group = new THREE.Group();
  let seed = 8842;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  // 1. Sky
  const skyMat = createNightSkyMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), skyMat);
  skyDome.renderOrder = 10; // after the solid scenery, so only visible sky is shaded
  group.add(skyDome);

  // 2. Lake
  const lakeMat = createNightWaterMaterial();
  const lakeGeo = new THREE.PlaneGeometry(3000, 3000);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.y = -2.0;
  group.add(lakeMesh);

  // 3. Canyon terrain
  const terrainSize = 900;
  const segs = 192;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;

  // Must exceed one grid-cell diagonal, otherwise a triangle can span from a raised
  // canyon-wall vertex to the roadbed and poke up through the asphalt.
  const safeMargin = (terrainSize / segs) * Math.SQRT2 + 2.5;

  const evalTerrainHeight = (x: number, z: number): number => {
    const { dist, sample } = track.distanceToTrack(x, z);
    const n1 = Math.sin(x * 0.017) * Math.cos(z * 0.015) * 9.0;
    if (sample.zone === 'bridge') return -11.0 + valueNoise(x * 0.04, z * 0.04) * 3;

    // Banked corners drop one road edge below the centreline, so sink the bed by that much too
    const safeRoadY = sample.pos.y - 2.05 - Math.abs(Math.sin(sample.bankAngle)) * sample.halfWidth;
    const shoulder = dist - (sample.halfWidth + safeMargin);
    if (shoulder < 0) return safeRoadY;

    const rough = ridged(x * 0.012, z * 0.012);
    // Openings in the wall let the city and lake show through between cliffs
    const gap = THREE.MathUtils.smoothstep(valueNoise(x * 0.0085 + 40, z * 0.0085 + 7), 0.3, 0.62);
    const wall = Math.exp(-Math.pow((dist - 62) / 46, 2)) * (10 + 58 * rough) * (0.18 + 0.82 * gap);
    const falloff = Math.exp(-shoulder / 95);
    let h = (sample.pos.y - 1.2) * falloff - (1 - falloff) * 8.0 + wall + n1 * 0.6 + (rough - 0.4) * 9;

    // Terraces: mesa-like shelves with steep risers
    const step = 8.5;
    const lvl = (h + n1 * 0.4) / step;
    const frac = lvl - Math.floor(lvl);
    const terraced = (Math.floor(lvl) + THREE.MathUtils.smoothstep(frac, 0.5, 0.95)) * step - n1 * 0.4;
    h = THREE.MathUtils.lerp(h, terraced, 0.72 * THREE.MathUtils.smoothstep(h, 3, 14));

    // Fade out before the square edge of the terrain so it ends as shoreline
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (terrainSize / 2);
    h = THREE.MathUtils.lerp(h, -9, THREE.MathUtils.smoothstep(edge, 0.8, 0.98));

    if (shoulder < 12) {
      h = THREE.MathUtils.lerp(safeRoadY, Math.min(h, sample.pos.y + 16), THREE.MathUtils.smoothstep(shoulder, 0, 12));
    }
    return h;
  };

  const roadDist = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, evalTerrainHeight(x, z));
    const { dist, sample } = track.distanceToTrack(x, z);
    roadDist[i] = dist - sample.halfWidth;
  }
  terrainGeo.setAttribute('aRoad', new THREE.BufferAttribute(roadDist, 1));
  terrainGeo.computeVertexNormals();
  const rockMat = createNightRockMaterial();
  group.add(new THREE.Mesh(terrainGeo, rockMat));

  const hillGeo = buildTunnelHill(track);
  if (hillGeo) group.add(new THREE.Mesh(hillGeo, rockMat));

  // Glow sprites are collected from every light source, then drawn in one call
  const glow: { p: THREE.Vector3; c: THREE.Color; size: number; blink: number }[] = [];

  // 4. City: a near district on the canyon rim plus a distant skyline across the water
  const towerMat = createNightTowerMaterial();
  const towerGeos = buildTowerGeometries();
  const towers: { x: number; y: number; z: number; w: number; h: number; d: number; ry: number }[][] = towerGeos.map(() => []);
  let placed = 0;
  for (let attempt = 0; attempt < 1600 && placed < 105; attempt++) {
    const x = (rand() - 0.5) * 780;
    const z = (rand() - 0.5) * 780;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 34 || dist > 210 || sample.zone === 'bridge') continue;
    // Cluster into districts instead of an even sprinkle
    if (valueNoise(x * 0.011 + 3, z * 0.011 + 90) < 0.42) continue;
    const y = evalTerrainHeight(x, z);
    const w = 13 + rand() * 13;
    towers[Math.floor(rand() * towers.length)].push({
      x, y: Math.max(y, -4) - 6, z, w, h: 42 + Math.pow(rand(), 1.8) * 105, d: w * (0.75 + rand() * 0.45),
      ry: Math.floor(rand() * 4) * (Math.PI / 2) + 0.2,
    });
    placed++;
  }
  for (let i = 0; i < 190; i++) {
    const a = rand() * Math.PI * 2;
    const density = valueNoise(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + 10);
    if (density < 0.36) continue;
    const r = 560 + rand() * 330;
    const w = 20 + rand() * 24;
    towers[Math.floor(rand() * towers.length)].push({
      x: Math.cos(a) * r, y: -6, z: Math.sin(a) * r, w, h: 40 + density * density * 260 * (0.4 + rand()), d: w,
      ry: rand() * Math.PI,
    });
  }
  towers.forEach((list, k) => {
    const inst = new THREE.InstancedMesh(towerGeos[k], towerMat, list.length);
    list.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.ry, 0);
      dummy.scale.set(t.w, t.h, t.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (t.h > 78) glow.push({ p: new THREE.Vector3(t.x, t.y + t.h * 1.12, t.z), c: RED, size: 9, blink: 1 });
    });
    inst.computeBoundingSphere();
    group.add(inst);
  });

  // 5. Pines and boulders on the slopes
  const pineMat = createNightPropMaterial(0.012);
  const boulderMat = createNightPropMaterial(0);
  const slopes = { track, rand, heightAt: evalTerrainHeight, reach: 114 };
  group.add(
    scatterAlongTrack({
      ...slopes, geo: buildPineGeometry(rand), mat: pineMat, count: 620, sink: 0.25, tilt: 0.08,
      accept: (p) => p.y > -0.5 && p.dist > p.hw + 9 && p.slope < 1.0 && valueNoise(p.x * 0.03, p.z * 0.03) > 0.36,
      scale: () => 0.85 + rand() * 1.05,
    }),
    scatterAlongTrack({
      ...slopes, geo: buildBoulderGeometry(new THREE.Color(0.13, 0.1, 0.1), new THREE.Color(0.33, 0.24, 0.215)),
      mat: boulderMat, count: 260, sink: 0.3, tilt: 0.9,
      accept: (p) => p.y > -0.5 && p.dist > p.hw + 7.5 && p.slope < 1.6,
      scale: () => 0.8 + Math.pow(rand(), 3) * 4.2,
    })
  );

  // 6. Street-lamp halos and light pools (positions mirror the lamps built in trackMesh)
  const poolMats: THREE.Matrix4[] = [];
  const basis = new THREE.Matrix4();
  for (let i = 0; i < track.samples.length; i += 10) {
    const s = track.samples[i];
    if (s.zone === 'tunnel') continue;
    const c = s.zone === 'bridge' ? TEAL : AMBER;
    for (const side of [-1, 1]) {
      const lat = side * (s.halfWidth + 1.35);
      const p = s.pos.clone().addScaledVector(s.right, lat);
      p.y += 7.35;
      glow.push({ p, c, size: 7.5, blink: 0 });
      basis.makeBasis(s.right, s.tangent.clone().negate(), s.up);
      const at = s.pos.clone().addScaledVector(s.right, side * (s.halfWidth - 3.4)).addScaledVector(s.up, 0.07);
      poolMats.push(basis.clone().scale(new THREE.Vector3(12, 21, 1)).setPosition(at));
    }
  }
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vFade = exp(mv.z * 0.004);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float a = max(1.0 - length(vUv), 0.0);
        gl_FragColor = vec4(vec3(1.0, 0.66, 0.34) * a * a * 0.40 * vFade, 1.0);
      }
    `,
  });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, poolMats.length);
  poolMats.forEach((m, i) => pools.setMatrixAt(i, m));
  pools.computeBoundingSphere();
  group.add(pools);

  // 7. Trackside signs on steel posts
  const postMat = new THREE.MeshStandardMaterial({ color: '#2b313d', roughness: 0.5, metalness: 0.7 });
  const postGeo = new THREE.CylinderGeometry(0.22, 0.28, 16, 8);
  for (const d of [
    { t: 0.04, side: -1, title: 'APEX CIRCUIT', sub: 'Night Grand Prix', c: '#ffb35c' },
    { t: 0.14, side: 1, title: 'CANYON PASS', sub: 'Climb ahead', c: '#57c7d1' },
    { t: 0.44, side: -1, title: 'LAKE BRIDGE', sub: 'Full throttle', c: '#57c7d1' },
    { t: 0.8, side: 1, title: 'THE DROP', sub: 'Jump ahead', c: '#ff7a59' },
  ]) {
    const s = track.getSampleAtT(d.t);
    const sign = new THREE.Group();
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 6),
      new THREE.MeshBasicMaterial({ map: createSignTexture(d.title, d.sub, d.c), color: '#d8d8d8' })
    );
    face.position.set(0, 13, 0.32);
    const back = new THREE.Mesh(new THREE.BoxGeometry(16.5, 6.5, 0.5), postMat);
    back.position.y = 13;
    sign.add(face, back);
    for (const px of [-5, 5]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 5, -0.1);
      sign.add(post);
    }
    sign.position.copy(s.pos).addScaledVector(s.right, d.side * (s.halfWidth + 11.5));
    sign.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI + d.side * 0.25;
    group.add(sign);
  }

  // 8. Air traffic
  const drones: HoverDrone[] = [];
  const hullMat = new THREE.MeshStandardMaterial({ color: '#1e2430', metalness: 0.8, roughness: 0.3 });
  const headMat = new THREE.MeshBasicMaterial({ color: '#fff1d6' });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff4a30' });
  const hullGeo = new THREE.SphereGeometry(1, 12, 8).scale(1.3, 0.55, 3);
  const lightGeo = new THREE.SphereGeometry(0.28, 6, 6);
  for (let i = 0; i < 12; i++) {
    const g = new THREE.Group();
    const head = new THREE.Mesh(lightGeo, headMat);
    head.position.z = 2.9;
    const tail = new THREE.Mesh(lightGeo, tailMat);
    tail.position.z = -2.9;
    g.add(new THREE.Mesh(hullGeo, hullMat), head, tail);
    group.add(g);
    drones.push({
      group: g,
      centerX: (rand() - 0.5) * 320,
      centerY: 66 + rand() * 50,
      centerZ: (rand() - 0.5) * 320,
      radiusX: 110 + rand() * 120,
      radiusZ: 110 + rand() * 120,
      speed: (rand() < 0.5 ? 1 : -1) * (0.1 + rand() * 0.1),
      phase: rand() * Math.PI * 2,
    });
  }

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glow.flatMap((g) => g.p.toArray()), 3));
  glowGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(glow.flatMap((g) => g.c.toArray()), 3));
  glowGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(glow.map((g) => g.size), 1));
  glowGeo.setAttribute('aBlink', new THREE.Float32BufferAttribute(glow.map((g) => g.blink), 1));
  const glowMat = createGlowPointsMaterial();
  const glowPoints = new THREE.Points(glowGeo, glowMat);
  glowPoints.onBeforeRender = (renderer) => {
    glowMat.uniforms.uViewH.value = renderer.domElement.height;
  };
  group.add(glowPoints);

  const timed = [skyMat, lakeMat, towerMat, pineMat, glowMat];
  const update = (_dt: number, elapsed: number, cameraPos: THREE.Vector3) => {
    for (const m of timed) m.uniforms.uTime.value = elapsed;
    skyDome.position.copy(cameraPos);
    for (const d of drones) {
      const a = elapsed * d.speed + d.phase;
      d.group.position.set(d.centerX + Math.cos(a) * d.radiusX, d.centerY, d.centerZ + Math.sin(a) * d.radiusZ);
      d.group.rotation.y = Math.atan2(-Math.sin(a) * d.radiusX * d.speed, Math.cos(a) * d.radiusZ * d.speed);
    }
  };

  const dispose = () => {
    // Geometries and textures are released by disposeGroupResources() in RaceManager
    for (const m of [...timed, rockMat, boulderMat, poolMat]) m.dispose();
  };

  return { group, sunDirection: NIGHT_MOON_DIR.clone(), update, dispose };
}
