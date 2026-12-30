import * as THREE from 'three';
import { RaceTrackSpline } from './trackSpline';
import { createOceanWaterMaterial } from './shaders/waterShader';
import { createSunsetSkyMaterial } from './shaders/skyShader';
import { createProceduralTerrainMaterial } from './shaders/terrainShader';
import { createSunMotesMaterial, createWindFoliageMaterial } from './shaders/foliageShader';

export interface RaceEnvironmentVisuals {
  group: THREE.Group;
  sunDirection: THREE.Vector3;
  update: (dt: number, elapsed: number, cameraPos: THREE.Vector3) => void;
  dispose: () => void;
}

interface BalloonObj {
  group: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  orbitRadius: number;
}

interface YachtObj {
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
}

interface SeagullObj {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
}

/**
 * Merges an array of non-indexed BufferGeometries (positions + normals) into one geometry for InstancedMesh.
 */
function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const converted = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of converted) totalVerts += g.attributes.position.count;

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (const g of converted) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos[(offset + i) * 3] = p.getX(i);
      pos[(offset + i) * 3 + 1] = p.getY(i);
      pos[(offset + i) * 3 + 2] = p.getZ(i);
      norm[(offset + i) * 3] = n.getX(i);
      norm[(offset + i) * 3 + 1] = n.getY(i);
      norm[(offset + i) * 3 + 2] = n.getZ(i);
    }
    offset += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  return out;
}

/**
 * Builds an organic curved tropical palm trunk with segmented rings (NO straight cylinder stick!).
 */
function buildCurvedPalmTrunkGeo(): THREE.BufferGeometry {
  const segs = 10;
  const radial = 7;
  const height = 10.2;
  const curveX = 2.1; // Graceful coastal lean
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const cx = Math.pow(t, 1.75) * curveX;
    // Slight ring bulge on alternating segments for natural bark texture
    const bulge = i % 2 === 0 ? 1.08 : 0.94;
    const r = THREE.MathUtils.lerp(0.62, 0.25, t) * bulge;

    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      positions.push(cx + Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }

  const stride = radial + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const p0 = i * stride + j;
      const p1 = p0 + 1;
      const p2 = p0 + stride;
      const p3 = p2 + 1;
      indices.push(p0, p2, p1, p1, p2, p3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an organic 9-frond arched tropical palm canopy (real curved V-folded palm leaves, NO cones!).
 */
function buildOrganicPalmCanopyGeo(): THREE.BufferGeometry {
  const frondGeos: THREE.BufferGeometry[] = [];
  const frondCount = 9;

  for (let f = 0; f < frondCount; f++) {
    const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.14;
    const len = 4.6 + (f % 3) * 0.55;
    const archPeak = 1.15 + (f % 2) * 0.45;
    const droop = 1.7 + (f % 2) * 0.5;
    const segs = 6;

    const positions: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const r = t * len;
      // Parabolic arch up then graceful droop down
      const y = Math.sin(t * Math.PI * 0.85) * archPeak - t * t * droop;
      // Leaf width widens in middle then tapers to a sharp tip
      const halfW = Math.sin(t * Math.PI) * 0.92 * (1 - t * 0.25);

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const perpX = -sinY;
      const perpZ = cosY;

      // 3 verts across leaf width: Left edge (drooped slightly), Center spine, Right edge
      const cx = cosY * r;
      const cz = sinY * r;
      positions.push(
        cx + perpX * halfW, y - halfW * 0.32, cz + perpZ * halfW,
        cx, y + 0.06, cz,
        cx - perpX * halfW, y - halfW * 0.32, cz - perpZ * halfW
      );
    }

    for (let i = 0; i < segs; i++) {
      const base = i * 3;
      const next = (i + 1) * 3;
      // Left half & Right half
      indices.push(base, base + 1, next, base + 1, next + 1, next);
      indices.push(base + 1, base + 2, next + 1, base + 2, next + 2, next + 1);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    frondGeos.push(g);
  }

  return mergeSimpleGeos(frondGeos);
}

/**
 * Builds a multi-blade organic grass tuft (5 slender curved blades radiating outward, NO cones!).
 */
function buildGrassTuftGeo(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + b * 0.3;
    const h = 1.15 + (b % 3) * 0.38;
    const lean = 0.55 + (b % 2) * 0.3;
    const w = 0.22;

    const c = Math.cos(a);
    const s = Math.sin(a);
    const px = -s * w;
    const pz = c * w;

    const pos = new Float32Array([
      // Lower quad (2 tris)
      -px, 0, -pz,
      px, 0, pz,
      c * lean * 0.45 - px * 0.6, h * 0.55, s * lean * 0.45 - pz * 0.6,

      px, 0, pz,
      c * lean * 0.45 + px * 0.6, h * 0.55, s * lean * 0.45 + pz * 0.6,
      c * lean * 0.45 - px * 0.6, h * 0.55, s * lean * 0.45 - pz * 0.6,

      // Upper pointed tip
      c * lean * 0.45 - px * 0.6, h * 0.55, s * lean * 0.45 - pz * 0.6,
      c * lean * 0.45 + px * 0.6, h * 0.55, s * lean * 0.45 + pz * 0.6,
      c * lean, h, s * lean,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    blades.push(g);
  }
  return mergeSimpleGeos(blades);
}

/**
 * Builds a multi-lobe stylized Mediterranean / coastal broadleaf tree canopy.
 */
function buildBroadleafCanopyGeo(): THREE.BufferGeometry {
  const puffs: THREE.BufferGeometry[] = [];
  const specs: [number, number, number, number][] = [
    [0, 1.3, 0, 2.3],
    [-1.4, 0.7, 0.8, 1.65],
    [1.45, 0.8, -0.6, 1.75],
    [0.3, 0.6, 1.5, 1.55],
    [-0.5, 0.7, -1.4, 1.6],
  ];
  for (const [x, y, z, r] of specs) {
    const s = new THREE.IcosahedronGeometry(r, 1);
    s.translate(x, y, z);
    puffs.push(s);
  }
  return mergeSimpleGeos(puffs);
}

/**
 * Builds the Sunset Coastal Bay Living World V2:
 * - Custom World-Space Procedural Terrain Shader (sand ripples, shoreline foam, meadow grass, cliff strata)
 * - Sculpted terrain safely depressed beneath road corridor (NEVER clips through asphalt!)
 * - Organic curved Palm Trees (real arched fronds + coconuts), Broadleaf Coastal Trees, Grass Tufts & Coastal Boulders
 * - Mediterranean Sunset Resort Villas, Grandstands, Lighthouse, Balloons, Yachts, Seagulls & Sun Motes
 */
export function createSunsetBayEnvironment(track: RaceTrackSpline): RaceEnvironmentVisuals {
  const group = new THREE.Group();
  const sunDirection = new THREE.Vector3(-0.56, 0.20, -0.80).normalize();

  // 1. Dynamic Sunset Sky Dome V2
  const skyMat = createSunsetSkyMaterial(sunDirection);
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1600, 36, 24), skyMat);
  group.add(skyDome);

  // 2. Custom GLSL Ocean Surface V2 (optimized 64x64 mesh)
  const waterMat = createOceanWaterMaterial(sunDirection);
  const waterGeo = new THREE.PlaneGeometry(2600, 2600, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = 0;
  group.add(waterMesh);

  // 3. Sculpted Island Terrain with Procedural World-Space Shader (optimized 96x96 mesh)
  const terrainSize = 860;
  const segs = 96;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;

  // Must exceed one grid-cell diagonal, otherwise a triangle can span from a raised
  // hillside vertex to the roadbed and poke up through the asphalt.
  const safeMargin = (terrainSize / segs) * Math.SQRT2 + 2.5;

  const evalTerrainHeight = (x: number, z: number): number => {
    const { dist, sample } = track.distanceToTrack(x, z);
    const n1 = Math.sin(x * 0.015) * Math.cos(z * 0.014) * 6.5;
    const n2 = Math.sin((x + z) * 0.032) * 2.8;

    if (sample.zone === 'bridge') {
      return -9.5 + n2 * 0.4;
    }

    // Keep terrain cleanly below the roadbed across the entire road corridor + barrier margin!
    // Banked corners drop one road edge below the centreline, so sink the bed by that much too
    const safeRoadY = sample.pos.y - 1.95 - Math.abs(Math.sin(sample.bankAngle)) * sample.halfWidth;
    if (dist < sample.halfWidth + safeMargin) {
      return safeRoadY;
    }

    if (sample.zone === 'tunnel') {
      const ridge = Math.exp(-Math.pow((dist - 24) / 44, 2)) * 38;
      return Math.max(-7, sample.pos.y - 1.6 + ridge + n1);
    }

    const shoulder = dist - (sample.halfWidth + safeMargin);
    const falloff = Math.exp(-shoulder / 76);

    let landH = (sample.pos.y - 0.8) * falloff - (1 - falloff) * 9.5 + n1 * falloff + n2 * 0.55;

    // Scenic backdrop coastal hills & central bay island
    const hillNE = Math.exp(-((x - 165) ** 2 + (z + 255) ** 2) / 14500) * 46;
    const hillNW = Math.exp(-((x + 150) ** 2 + (z + 185) ** 2) / 13000) * 34;
    const centerIsle = Math.exp(-((x - 45) ** 2 + (z - 45) ** 2) / 9000) * 21;
    landH = Math.max(landH, -8 + hillNE + hillNW + centerIsle + n1 * 0.5);

    // Smooth blend from safe roadbed edge outward so triangles NEVER poke through asphalt
    if (shoulder < 10.2) {
      const blend = THREE.MathUtils.clamp(shoulder / 10.2, 0, 1);
      const smoothB = blend * blend * (3 - 2 * blend);
      landH = THREE.MathUtils.lerp(safeRoadY, Math.min(landH, sample.pos.y + 9), smoothB);
    }
    return landH;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, evalTerrainHeight(x, z));
  }
  terrainGeo.computeVertexNormals();

  const terrainMat = createProceduralTerrainMaterial(sunDirection);
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  group.add(terrainMesh);

  // Deterministic RNG
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // 4. Organic Curved Tropical Palm Trees (160 instances, real arched fronds + coconuts!)
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#7c4f33', roughness: 0.9 });
  const palmLeafMat = createWindFoliageMaterial('#197a42', '#70cf52', 0.48);
  const coconutMat = new THREE.MeshStandardMaterial({ color: '#4a2c18', roughness: 0.85 });

  const trunkGeo = buildCurvedPalmTrunkGeo();
  const canopyGeo = buildOrganicPalmCanopyGeo();
  const cocoGeo = new THREE.DodecahedronGeometry(0.45, 0);

  const palmPositions: { x: number; y: number; z: number; scale: number; rotY: number }[] = [];
  for (let attempt = 0; attempt < 1200 && palmPositions.length < 160; attempt++) {
    const x = (rand() - 0.5) * 720;
    const z = (rand() - 0.5) * 720;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 8.5 || dist > 165) continue;
    if (sample.zone === 'bridge') continue;
    const y = evalTerrainHeight(x, z);
    if (y < 1.2 || y > 21) continue;
    palmPositions.push({
      x,
      y: y - 0.4,
      z,
      scale: 0.85 + rand() * 0.6,
      rotY: rand() * Math.PI * 2,
    });
  }

  const trunkInst = new THREE.InstancedMesh(trunkGeo, palmTrunkMat, palmPositions.length);
  const canopyInst = new THREE.InstancedMesh(canopyGeo, palmLeafMat, palmPositions.length);
  const cocoInst = new THREE.InstancedMesh(cocoGeo, coconutMat, palmPositions.length);

  palmPositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // Top of curved trunk is at local (2.1, 10.2, 0) rotated by rotY
    const topLocalX = 2.1 * p.scale;
    const topX = p.x + Math.cos(p.rotY) * topLocalX;
    const topY = p.y + 10.1 * p.scale;
    const topZ = p.z - Math.sin(p.rotY) * topLocalX;

    dummy.position.set(topX, topY, topZ);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    canopyInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(topX, topY - 0.55 * p.scale, topZ);
    dummy.scale.set(p.scale * 1.1, p.scale * 0.9, p.scale * 1.1);
    dummy.updateMatrix();
    cocoInst.setMatrixAt(i, dummy.matrix);

    tint.setHSL(0.30 + (rand() - 0.5) * 0.06, 0.68, 0.48 + (rand() - 0.5) * 0.12);
    canopyInst.setColorAt(i, tint);
  });
  trunkInst.castShadow = false;
  group.add(trunkInst, canopyInst, cocoInst);

  // 5. Stylized Broadleaf Coastal Trees on the Emerald Hills (65 instances)
  const treeTrunkGeo = new THREE.CylinderGeometry(0.35, 0.65, 4.5, 6);
  treeTrunkGeo.translate(0, 2.25, 0);
  const broadleafGeo = buildBroadleafCanopyGeo();
  const broadleafMat = createWindFoliageMaterial('#1d6f42', '#84cc16', 0.22);

  const hillTrees: { x: number; y: number; z: number; s: number; ry: number }[] = [];
  for (let attempt = 0; attempt < 600 && hillTrees.length < 65; attempt++) {
    const x = (rand() - 0.5) * 660;
    const z = (rand() - 0.5) * 660;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 11 || dist > 150) continue;
    if (sample.zone === 'bridge' || sample.zone === 'beach') continue;
    const y = evalTerrainHeight(x, z);
    if (y < 4.5 || y > 24) continue;
    hillTrees.push({ x, y: y - 0.3, z, s: 0.9 + rand() * 0.85, ry: rand() * Math.PI * 2 });
  }

  const hillTrunkInst = new THREE.InstancedMesh(treeTrunkGeo, palmTrunkMat, hillTrees.length);
  const hillCrownInst = new THREE.InstancedMesh(broadleafGeo, broadleafMat, hillTrees.length);
  hillTrees.forEach((t, i) => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.ry, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    hillTrunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, t.y + 4.1 * t.s, t.z);
    dummy.updateMatrix();
    hillCrownInst.setMatrixAt(i, dummy.matrix);

    // Rich sunset-kissed Mediterranean palette (emerald, olive, warm bougainvillea pink/gold accents)
    const isBlossom = i % 7 === 0;
    if (isBlossom) {
      tint.set(i % 14 === 0 ? '#f43f5e' : '#f59e0b');
    } else {
      tint.setHSL(0.28 + (rand() - 0.5) * 0.08, 0.58, 0.45 + (rand() - 0.5) * 0.12);
    }
    hillCrownInst.setColorAt(i, tint);
  });
  group.add(hillTrunkInst, hillCrownInst);

  // 6. Multi-Blade Organic Grass Tufts & Coastal Boulders (NO cones!)
  const grassBladeMat = createWindFoliageMaterial('#228c4e', '#a3e635', 0.25);
  const grassTuftGeo = buildGrassTuftGeo();
  const boulderGeo = new THREE.DodecahedronGeometry(2.6, 1);
  const boulderMat = new THREE.MeshStandardMaterial({ color: '#786860', roughness: 0.92, flatShading: true });

  const grassCoords: { x: number; y: number; z: number; s: number }[] = [];
  const boulderCoords: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];

  for (let attempt = 0; attempt < 1200 && grassCoords.length < 240; attempt++) {
    const x = (rand() - 0.5) * 640;
    const z = (rand() - 0.5) * 640;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 4.8 || dist > 65) continue;
    if (sample.zone === 'bridge' || sample.zone === 'tunnel') continue;
    const y = evalTerrainHeight(x, z);
    if (y < 2.4 || y > 18) continue;
    grassCoords.push({ x, y: y - 0.08, z, s: 0.75 + rand() * 0.8 });
  }

  for (let attempt = 0; attempt < 500 && boulderCoords.length < 55; attempt++) {
    const x = (rand() - 0.5) * 680;
    const z = (rand() - 0.5) * 680;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 9.5 || dist > 150) continue;
    const y = evalTerrainHeight(x, z);
    if (y < -0.5 || y > 18) continue;
    boulderCoords.push({
      x,
      y: y - 0.6,
      z,
      sx: 0.9 + rand() * 1.6,
      sy: 0.6 + rand() * 1.1,
      sz: 0.9 + rand() * 1.5,
      ry: rand() * Math.PI * 2,
    });
  }

  const grassInst = new THREE.InstancedMesh(grassTuftGeo, grassBladeMat, grassCoords.length);
  grassCoords.forEach((g, i) => {
    dummy.position.set(g.x, g.y, g.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(g.s);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(grassInst);

  const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCoords.length);
  boulderCoords.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(rand() * 0.4, b.ry, rand() * 0.4);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(boulderInst);

  // 7. Mediterranean Sunset Coastal Villas perched on the hills (adds scale & life!)
  const villaWallMat = new THREE.MeshStandardMaterial({ color: '#fff7ed', roughness: 0.72 });
  const villaRoofMat = new THREE.MeshStandardMaterial({ color: '#d9532f', roughness: 0.65 });
  const villaWindowMat = new THREE.MeshBasicMaterial({ color: '#ffe599' });

  const villaSpots = [
    { x: 118, z: -245, ry: 0.4 },
    { x: 145, z: -238, ry: -0.2 },
    { x: 175, z: -248, ry: 0.6 },
    { x: -135, z: -165, ry: 1.2 },
    { x: -162, z: -145, ry: 0.8 },
    { x: 42, z: 32, ry: -0.9 },
  ];

  for (const v of villaSpots) {
    const vy = evalTerrainHeight(v.x, v.z);
    if (vy < 3) continue;
    const vg = new THREE.Group();
    vg.position.set(v.x, vy - 0.5, v.z);
    vg.rotation.y = v.ry;

    // Stone foundation plinth extending deep into hillside so villas never overhang steep slopes
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 8.5, 9.6),
      new THREE.MeshStandardMaterial({ color: '#645c58', roughness: 0.92 })
    );
    plinth.position.y = -4.25;
    vg.add(plinth);

    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(11, 7.5, 9), villaWallMat);
    mainBody.position.y = 3.75;
    mainBody.castShadow = true;
    vg.add(mainBody);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 3.6, 4), villaRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 9.3;
    vg.add(roof);

    // Warm lit sunset windows
    for (const wx of [-3, 0, 3]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.0), villaWindowMat);
      win.position.set(wx, 4.4, 4.55);
      vg.add(win);
    }
    group.add(vg);
  }

  // 8. Seaside Festival Grandstands along Start/Finish Boulevard
  const standMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5, metalness: 0.2 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.42, metalness: 0.3 });
  const seatColors = ['#ef4444', '#f59e0b', '#06b6d4', '#10b981'];

  for (const side of [-1, 1]) {
    const stand = new THREE.Group();
    const s = track.getSampleAtT(0.02);
    const lat = side * (s.halfWidth + 14.5);
    stand.position.set(s.pos.x + s.right.x * lat, s.pos.y - 0.2, s.pos.z + s.right.z * lat);
    stand.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + (side > 0 ? Math.PI : 0);

    for (let t = 0; t < 4; t++) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 1.6 + t * 1.4, 58),
        t % 2 === 0 ? standMat : new THREE.MeshStandardMaterial({ color: seatColors[t], roughness: 0.65 })
      );
      tier.position.set(side * (t * 2.8), (1.6 + t * 1.4) * 0.5, 0);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);
    }

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.7, 60), roofMat);
    canopy.position.set(side * 4.5, 11.2, 0);
    canopy.rotation.z = side * -0.14;
    canopy.castShadow = true;
    stand.add(canopy);
    group.add(stand);
  }

  // 9. Classic Red-White Striped Lighthouse with Rotating Volumetric Beam
  const lighthouse = new THREE.Group();
  lighthouse.position.set(140, 2.5, 130);

  const rockBase = new THREE.Mesh(
    new THREE.DodecahedronGeometry(18, 1),
    new THREE.MeshStandardMaterial({ color: '#645c58', roughness: 0.92, flatShading: true })
  );
  rockBase.scale.set(1.3, 0.55, 1.2);
  rockBase.position.y = -3;
  lighthouse.add(rockBase);

  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(3.1 - i * 0.25, 3.35 - i * 0.25, 5.2, 14),
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? '#f8fafc' : '#e63946',
        roughness: 0.55,
      })
    );
    seg.position.y = 2.6 + i * 5.2;
    seg.castShadow = true;
    lighthouse.add(seg);
  }

  const lanternRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(2.0, 2.0, 3.4, 12),
    new THREE.MeshBasicMaterial({ color: '#fff3b0' })
  );
  lanternRoom.position.y = 35.2;
  lighthouse.add(lanternRoom);

  const domeRoof = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 3.0, 12),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4 })
  );
  domeRoof.position.y = 38.4;
  lighthouse.add(domeRoof);

  const beamPivot = new THREE.Group();
  beamPivot.position.y = 35.2;
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffe680',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  for (const dir of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(9, 72, 14, 1, true), beamMat);
    cone.rotation.z = dir * (Math.PI / 2);
    cone.position.x = dir * 36;
    beamPivot.add(cone);
  }
  lighthouse.add(beamPivot);
  group.add(lighthouse);

  // 10. Hot Air Balloons floating across the sunset sky
  const balloons: BalloonObj[] = [];
  const balloonColors = [
    ['#ff3b5c', '#ffe066'],
    ['#00f5d4', '#38bdf8'],
    ['#ff9f1c', '#f8fafc'],
    ['#a855f7', '#f472b6'],
    ['#10b981', '#fde047'],
    ['#fb5607', '#ffbe0b'],
  ];
  const balloonSpots = [
    [-180, 95, -240],
    [160, 115, -290],
    [350, 88, 130],
    [120, 102, 340],
    [-260, 92, 220],
    [-320, 110, -80],
  ];

  balloonSpots.forEach(([bx, by, bz], idx) => {
    const bg = new THREE.Group();
    const [c1, c2] = balloonColors[idx % balloonColors.length];
    const env = new THREE.Mesh(
      new THREE.SphereGeometry(11, 14, 12),
      new THREE.MeshStandardMaterial({ color: c1, roughness: 0.65 })
    );
    env.scale.set(1, 1.22, 1);
    env.position.y = 11;
    bg.add(env);

    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(10.9, 1.4, 8, 18),
      new THREE.MeshStandardMaterial({ color: c2, roughness: 0.55 })
    );
    stripe.rotation.x = Math.PI / 2;
    stripe.position.y = 11;
    bg.add(stripe);

    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.6, 3.2),
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 })
    );
    basket.position.y = -3.8;
    bg.add(basket);

    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ffbe0b' })
    );
    flame.position.y = -0.8;
    bg.add(flame);

    bg.position.set(bx, by, bz);
    group.add(bg);
    balloons.push({
      group: bg,
      baseX: bx,
      baseY: by,
      baseZ: bz,
      phase: idx * 1.15,
      orbitRadius: 14 + idx * 3,
    });
  });

  // 11. Cruising Sailboats / Yachts in the Bay
  const yachts: YachtObj[] = [];
  const hullMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35, metalness: 0.2 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#fff7ed', roughness: 0.7, side: THREE.DoubleSide });
  const yachtRoutes = [
    { cx: 185, cz: 195, rx: 48, rz: 36, speed: 0.14 },
    { cx: 340, cz: 260, rx: 60, rz: 45, speed: -0.11 },
    { cx: -320, cz: 12, rx: 44, rz: 62, speed: 0.12 },
    { cx: 65, cz: 355, rx: 68, rz: 38, speed: 0.10 },
  ];

  yachtRoutes.forEach((yr, idx) => {
    const yg = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.5, 11.5), hullMat);
    hull.position.y = 0.6;
    yg.add(hull);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 12, 6), hullMat);
    mast.position.y = 6.8;
    yg.add(mast);

    const sail = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 9.5), sailMat);
    sail.position.set(0, 7.2, 1.2);
    sail.rotation.y = Math.PI / 2;
    yg.add(sail);

    group.add(yg);
    yachts.push({
      group: yg,
      centerX: yr.cx,
      centerZ: yr.cz,
      radiusX: yr.rx,
      radiusZ: yr.rz,
      speed: yr.speed,
      phase: idx * 1.7,
    });
  });

  // 12. Flocking Coastal Seagulls
  const seagulls: SeagullObj[] = [];
  const birdMat = new THREE.MeshBasicMaterial({ color: '#fffbeb', side: THREE.DoubleSide });
  const wingGeo = new THREE.PlaneGeometry(2.1, 0.55);

  for (let i = 0; i < 12; i++) {
    const sg = new THREE.Group();
    const leftWing = new THREE.Mesh(wingGeo, birdMat);
    leftWing.position.x = -1.0;
    const rightWing = new THREE.Mesh(wingGeo, birdMat);
    rightWing.position.x = 1.0;
    sg.add(leftWing, rightWing);
    group.add(sg);

    seagulls.push({
      group: sg,
      leftWing,
      rightWing,
      centerX: (rand() - 0.5) * 320,
      centerY: 28 + rand() * 24,
      centerZ: (rand() - 0.5) * 320,
      radius: 26 + rand() * 32,
      speed: 0.35 + rand() * 0.25,
      phase: rand() * Math.PI * 2,
    });
  }

  // 13. Golden Sunset Dust / Sun Motes Particle Field
  const moteCount = 420;
  const motePos = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const s = track.samples[Math.floor(rand() * track.samples.length)];
    motePos[i * 3] = s.pos.x + (rand() - 0.5) * 85;
    motePos[i * 3 + 1] = s.pos.y + 1.5 + rand() * 18;
    motePos[i * 3 + 2] = s.pos.z + (rand() - 0.5) * 85;
    motePhase[i] = rand() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
  const moteMat = createSunMotesMaterial();
  group.add(new THREE.Points(moteGeo, moteMat));

  const update = (dt: number, elapsed: number, cameraPos: THREE.Vector3) => {
    void dt;
    skyMat.uniforms.uTime.value = elapsed;
    waterMat.uniforms.uTime.value = elapsed;
    terrainMat.uniforms.uTime.value = elapsed;
    palmLeafMat.uniforms.uTime.value = elapsed;
    broadleafMat.uniforms.uTime.value = elapsed;
    grassBladeMat.uniforms.uTime.value = elapsed;
    moteMat.uniforms.uTime.value = elapsed;

    skyDome.position.copy(cameraPos);
    beamPivot.rotation.y = elapsed * 0.65;

    for (const b of balloons) {
      const a = elapsed * 0.08 + b.phase;
      b.group.position.x = b.baseX + Math.cos(a) * b.orbitRadius;
      b.group.position.z = b.baseZ + Math.sin(a) * b.orbitRadius;
      b.group.position.y = b.baseY + Math.sin(elapsed * 0.55 + b.phase) * 4.2;
      b.group.rotation.y = elapsed * 0.12 + b.phase;
    }

    for (const y of yachts) {
      const a = elapsed * y.speed + y.phase;
      const nx = y.centerX + Math.cos(a) * y.radiusX;
      const nz = y.centerZ + Math.sin(a) * y.radiusZ;
      const dx = -Math.sin(a) * y.radiusX * y.speed;
      const dz = Math.cos(a) * y.radiusZ * y.speed;
      y.group.position.set(nx, 0.35 + Math.sin(elapsed * 1.8 + y.phase) * 0.25, nz);
      y.group.rotation.y = Math.atan2(dx, dz);
      y.group.rotation.z = Math.sin(elapsed * 1.6 + y.phase) * 0.06;
    }

    for (const g of seagulls) {
      const a = elapsed * g.speed + g.phase;
      const nx = g.centerX + Math.cos(a) * g.radius;
      const nz = g.centerZ + Math.sin(a) * g.radius;
      const dx = -Math.sin(a) * g.radius * g.speed;
      const dz = Math.cos(a) * g.radius * g.speed;
      g.group.position.set(nx, g.centerY + Math.sin(elapsed * 1.2 + g.phase) * 2.5, nz);
      g.group.rotation.y = Math.atan2(dx, dz);
      const flap = Math.sin(elapsed * 7.5 + g.phase * 4.0) * 0.52;
      g.leftWing.rotation.z = flap;
      g.rightWing.rotation.z = -flap;
    }
  };

  const dispose = () => {
    skyMat.dispose();
    waterMat.dispose();
    terrainMat.dispose();
    palmLeafMat.dispose();
    broadleafMat.dispose();
    grassBladeMat.dispose();
    moteMat.dispose();
    terrainGeo.dispose();
    waterGeo.dispose();
  };

  return {
    group,
    sunDirection,
    update,
    dispose,
  };
}
