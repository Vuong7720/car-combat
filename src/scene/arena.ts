import * as THREE from 'three';
import { ARENA, BOUNTY, ELECTRIC_TRAPS, OVERDRIVE, PINBALL_BUMPERS, SPRING_PADS } from '../config/constants';
import { createLEDBoardTexture, LEDBoardController } from '../models/textures';
import { buildCypress, buildGrassClump, buildUmbrellaPine, mergeParts } from '../race/environment';
import { ridged, valueNoise } from '../race/sceneryKit';
import { createDuskPropMaterial, createDuskSkyMaterial, createDuskTerrainMaterial } from '../race/shaders/duskShaders';
import { createGlowPointsMaterial } from '../race/shaders/nightShaders';
import { isTouchDevice } from '../utils/mobile';
import { createArenaGround } from './arenaGround';

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

export interface ArenaVisuals {
  group: THREE.Group;
  ledBoard: LEDBoardController;
  centerRingMesh: THREE.Mesh;
  triggerCheer: (duration?: number) => void;
  update: (dt: number, elapsed: number, powerupCountdown: number, mostWantedColor?: string | null) => void;
}

const BLOCK_LENGTH = 46;
const ROWS = 12;
const ROW_DEPTH = 1.5;
const ROW_RISE = 0.86;
const FIRST_ROW_Y = 5.6;

/** Hoarding along the front of the stands. */
function createHoardingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const boards: [string, string, string][] = [
    ['APEX BOUNTY ARENA', '#17181c', '#ece7dc'],
    ['GRAND PRIX SERIES', '#c4812a', '#17181c'],
    ['APEX CIRCUIT', '#e6dfd2', '#23252b'],
    ['BOUNTY LEAGUE', '#7c2f24', '#ece7dc'],
  ];
  boards.forEach(([text, bg, fg], i) => {
    ctx.fillStyle = bg;
    ctx.fillRect(i * 512, 0, 510, 96);
    ctx.fillStyle = fg;
    ctx.font = 'italic 700 58px "Segoe UI", Arial, sans-serif';
    ctx.fillText(text, i * 512 + 256, 50, 470);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Points round the arena wall at offset `o`, evenly spaced. */
function perimeter(o: number, count: number): THREE.Vector2[] {
  const pts = createRoundedRectShape(ARENA.WIDTH + o * 2, ARENA.DEPTH + o * 2, ARENA.CORNER_RADIUS + o).getSpacedPoints(count);
  return pts.slice(0, count);
}

/** Demolition-derby stadium at golden hour, set in the same hills as Sunset Bay. */
export function createArena(scene: THREE.Scene): ArenaVisuals {
  const group = new THREE.Group();
  const lowPower = isTouchDevice();
  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();
  const instance = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.computeBoundingSphere();
    group.add(inst);
    return inst;
  };

  // 1. Sky and the hills around the stadium
  const skyMat = createDuskSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1100, 32, 20), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.onBeforeRender = (_r, _s, camera) => {
    sky.position.setFromMatrixPosition(camera.matrixWorld);
    sky.updateMatrixWorld();
  };
  group.add(sky);

  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 520).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#6f6458', roughness: 1 })
  );
  apron.position.y = -0.25;
  group.add(apron);

  const hillAt = (x: number, z: number) => {
    const out = Math.max(Math.hypot(Math.max(Math.abs(x) - 90, 0), Math.max(Math.abs(z) - 40, 0)) - 130, 0);
    const rise = THREE.MathUtils.smoothstep(out, 0, 230);
    return 4.5 + rise * (18 + 62 * ridged(x * 0.0052 + 3, z * 0.0052)) + valueNoise(x * 0.03, z * 0.03) * 3;
  };
  const hillGeo = new THREE.RingGeometry(1, 2, 144, 26);
  hillGeo.deleteAttribute('uv');
  const hp = hillGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const [px, py] = [hp.getX(i), hp.getY(i)];
    const len = Math.hypot(px, py);
    const [cx, cz] = [px / len, -py / len];
    const far = Math.pow(Math.max(len - 1, 0), 1.4) * 480;
    const [x, z] = [cx * (222 + far), cz * (178 + far)];
    hp.setXYZ(i, x, hillAt(x, z), z);
  }
  hillGeo.setAttribute('aRoad', new THREE.Float32BufferAttribute(new Array(hp.count).fill(999), 1));
  hillGeo.computeVertexNormals();
  const terrainMat = createDuskTerrainMaterial();
  group.add(new THREE.Mesh(hillGeo, terrainMat));

  const treeMat = createDuskPropMaterial(0.004, 0.18);
  const trees: THREE.Matrix4[][] = [[], []];
  for (let i = 0; i < 900 && trees[0].length + trees[1].length < (lowPower ? 130 : 260); i++) {
    const a = rand() * Math.PI * 2;
    const far = 12 + Math.pow(rand(), 1.5) * 260;
    const [x, z] = [Math.cos(a) * (222 + far), Math.sin(a) * (178 + far)];
    if (z > 150 || valueNoise(x * 0.02 + 7, z * 0.02) < 0.42) continue;
    dummy.position.set(x, hillAt(x, z) - 0.6, z);
    dummy.rotation.set(0, rand() * 6.28, 0);
    dummy.scale.setScalar(1.1 + rand() * 0.9);
    dummy.updateMatrix();
    trees[rand() < 0.55 ? 0 : 1].push(dummy.matrix.clone());
  }
  instance(buildUmbrellaPine(), treeMat, trees[0]);
  instance(buildCypress(), treeMat, trees[1]);

  // 2. Floor
  const ground = createArenaGround(createRoundedRectShape(ARENA.WIDTH, ARENA.DEPTH, ARENA.CORNER_RADIUS), rand);
  group.add(ground.mesh);

  const obstacles = [...PINBALL_BUMPERS, ...SPRING_PADS, ...ELECTRIC_TRAPS.map((t) => ({ x: t.x, z: t.z, radius: t.w * 0.75 }))];
  const tufts: THREE.Matrix4[] = [];
  const wanted = lowPower ? 1400 : 4200;
  for (let i = 0; i < wanted * 12 && tufts.length < wanted; i++) {
    const x = (rand() - 0.5) * 2 * (OVERDRIVE.INNER_HALF_W - 2);
    const z = (rand() - 0.5) * 2 * (OVERDRIVE.INNER_HALF_D - 2);
    if (Math.abs(x) > 104 && Math.abs(z) > 63) continue;
    if (rand() > ground.grassAt(x, z) * 0.95) continue;
    if (BOUNTY.EXTRACTION_ZONES.some((e) => Math.hypot(x - e.x, z - e.z) < BOUNTY.EXTRACTION_RADIUS + 1)) continue;
    if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1)) continue;
    dummy.position.set(x, -0.03, z);
    dummy.rotation.set((rand() - 0.5) * 0.3, rand() * 6.28, (rand() - 0.5) * 0.3);
    dummy.scale.setScalar(0.38 + rand() * 0.42);
    dummy.updateMatrix();
    tufts.push(dummy.matrix.clone());
  }
  const grassMat = createDuskPropMaterial(0.1, 0.5);
  instance(buildGrassClump(), grassMat, tufts);

  // Centre ring that lights up when the supply crate is due
  const centerRingMat = new THREE.MeshBasicMaterial({ color: '#ffb238', transparent: true, opacity: 0.3, depthWrite: false });
  const centerRingMesh = new THREE.Mesh(new THREE.RingGeometry(5.4, 5.8, 64).rotateX(-Math.PI / 2), centerRingMat);
  centerRingMesh.position.y = 0.05;
  group.add(centerRingMesh);

  // 3. Concrete wall with a painted base, a light strip and a catch fence on top
  const wallShape = createRoundedRectShape(
    ARENA.WIDTH + ARENA.WALL_THICKNESS * 2,
    ARENA.DEPTH + ARENA.WALL_THICKNESS * 2,
    ARENA.CORNER_RADIUS + ARENA.WALL_THICKNESS
  );
  wallShape.holes.push(createRoundedRectShape(ARENA.WIDTH, ARENA.DEPTH, ARENA.CORNER_RADIUS));
  const wallGeo = new THREE.ExtrudeGeometry(wallShape, { depth: ARENA.WALL_HEIGHT, bevelEnabled: false, curveSegments: 28 });
  wallGeo.rotateX(-Math.PI / 2);
  const wallMat = new THREE.MeshStandardMaterial({ color: '#a59c90', roughness: 0.92 });
  wallMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWp;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `float run = vWp.x + vWp.z;
        float streak = vn(vec2(run * 0.9, vWp.y * 0.16)) * 0.6 + vn(vec2(run * 3.1, vWp.y * 0.7)) * 0.4;
        diffuseColor.rgb *= 0.62 + 0.55 * streak;
        // Painted blocks along the bottom, then dirt thrown up over them
        float block = step(0.5, fract(run / 12.0));
        vec3 paintCol = mix(vec3(0.60, 0.56, 0.50), vec3(0.36, 0.075, 0.045), block);
        float paintMask = (1.0 - smoothstep(1.55, 1.6, vWp.y)) * smoothstep(0.22, 0.5, streak);
        diffuseColor.rgb = mix(diffuseColor.rgb, paintCol, paintMask * 0.85);
        float joint = smoothstep(0.035, 0.0, abs(fract(run / 6.0) - 0.5) * 6.0);
        diffuseColor.rgb *= 1.0 - joint * 0.6;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.17, 0.10), (1.0 - smoothstep(0.0, 1.5, vWp.y + streak - 0.5)) * 0.7);`
      );
  };
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  const stripShape = createRoundedRectShape(ARENA.WIDTH + 0.7, ARENA.DEPTH + 0.7, ARENA.CORNER_RADIUS + 0.35);
  stripShape.holes.push(createRoundedRectShape(ARENA.WIDTH + 0.1, ARENA.DEPTH + 0.1, ARENA.CORNER_RADIUS + 0.05));
  const stripMat = new THREE.MeshBasicMaterial({ color: '#ffc27a' });
  const strip = new THREE.Mesh(
    new THREE.ExtrudeGeometry(stripShape, { depth: 0.14, bevelEnabled: false, curveSegments: 28 }).rotateX(-Math.PI / 2),
    stripMat
  );
  strip.position.y = ARENA.WALL_HEIGHT;
  group.add(strip);

  const steel = new THREE.MeshStandardMaterial({ color: '#555b64', roughness: 0.5, metalness: 0.65 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.6, metalness: 0.5 });
  const FENCE_H = 4.2;
  const fencePts = perimeter(2.2, 130);
  instance(
    new THREE.CylinderGeometry(0.09, 0.11, FENCE_H + 0.3, 6).translate(0, FENCE_H / 2, 0),
    steel,
    fencePts.map((p) => new THREE.Matrix4().makeTranslation(p.x, ARENA.WALL_HEIGHT, -p.y))
  );
  const fp: number[] = [];
  const fuv: number[] = [];
  fencePts.forEach((a, i) => {
    const b = fencePts[(i + 1) % fencePts.length];
    const [y0, y1] = [ARENA.WALL_HEIGHT, ARENA.WALL_HEIGHT + FENCE_H];
    fp.push(a.x, y0, -a.y, b.x, y0, -b.y, b.x, y1, -b.y, a.x, y0, -a.y, b.x, y1, -b.y, a.x, y1, -a.y);
    const [u0, u1] = [i * 5, i * 5 + 5];
    fuv.push(u0, 0, u1, 0, u1, 3, u0, 0, u1, 3, u0, 3);
  });
  const fenceGeo = new THREE.BufferGeometry();
  fenceGeo.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  fenceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
  const wire = document.createElement('canvas');
  wire.width = wire.height = 64;
  const wctx = wire.getContext('2d')!;
  wctx.strokeStyle = 'rgba(214,206,196,0.85)';
  wctx.lineWidth = 3;
  wctx.strokeRect(0, 0, 64, 64);
  const wireTex = new THREE.CanvasTexture(wire);
  wireTex.wrapS = wireTex.wrapT = THREE.RepeatWrapping;
  wireTex.anisotropy = 4;
  group.add(
    new THREE.Mesh(fenceGeo, new THREE.MeshBasicMaterial({ map: wireTex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }))
  );

  // 4. Stands on three sides and across the north corners. Local +x points away from the arena.
  const blocks: THREE.Matrix4[] = [];
  const addBlock = (x: number, z: number, ry: number) => {
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    blocks.push(dummy.matrix.clone());
  };
  const gap = ARENA.WALL_THICKNESS + 3;
  for (let i = -2; i <= 2; i++) addBlock(i * (BLOCK_LENGTH + 3.5), -(ARENA.HALF_D + gap), Math.PI / 2);
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) addBlock(side * (ARENA.HALF_W + gap), 8 + i * (BLOCK_LENGTH + 3.5), side > 0 ? 0 : Math.PI);
    const inset = ARENA.CORNER_RADIUS * (1 - Math.SQRT1_2);
    const d = gap * Math.SQRT1_2 + 3;
    addBlock(side * (ARENA.HALF_W - inset + d), -(ARENA.HALF_D - inset + d), side > 0 ? Math.PI / 4 : (Math.PI * 3) / 4);
  }

  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(0, FIRST_ROW_Y + 0.9);
  profile.lineTo(0.3, FIRST_ROW_Y + 0.9);
  profile.lineTo(0.3, FIRST_ROW_Y);
  for (let r = 0; r < ROWS; r++) {
    const x = 1.2 + r * ROW_DEPTH;
    profile.lineTo(x, FIRST_ROW_Y + r * ROW_RISE);
    profile.lineTo(x, FIRST_ROW_Y + (r + 1) * ROW_RISE);
  }
  const backX = 1.2 + ROWS * ROW_DEPTH;
  const topY = FIRST_ROW_Y + ROWS * ROW_RISE;
  profile.lineTo(backX, topY);
  profile.lineTo(backX, 0);
  const concrete = new THREE.MeshStandardMaterial({ color: '#8f877c', roughness: 0.95 });
  instance(new THREE.ExtrudeGeometry(profile, { depth: BLOCK_LENGTH, bevelEnabled: false }).translate(0, 0, -BLOCK_LENGTH / 2), concrete, blocks);

  // Cantilevered roof: a bowed sheet on ribs, propped from behind
  const roofGeo = new THREE.PlaneGeometry(21, BLOCK_LENGTH + 2, 10, 1).rotateX(-Math.PI / 2);
  const rp = roofGeo.attributes.position;
  const roofY = (t: number) => topY + 9.5 + Math.sin(t * Math.PI * 0.62) * 3.4;
  for (let i = 0; i < rp.count; i++) rp.setY(i, roofY((10.5 - rp.getX(i)) / 21));
  roofGeo.translate(backX - 8.5, 0, 0);
  roofGeo.computeVertexNormals();
  instance(roofGeo, new THREE.MeshStandardMaterial({ color: '#cfc6b8', roughness: 0.7, side: THREE.DoubleSide }), blocks);
  const frame: THREE.BufferGeometry[] = [];
  const bar = (x0: number, y0: number, x1: number, y1: number, z: number, r: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    frame.push(
      new THREE.CylinderGeometry(r, r, len, 6).rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, z)
    );
  };
  for (let k = -2; k <= 2; k++) {
    const z = k * (BLOCK_LENGTH / 4.4);
    const front = backX - 19;
    bar(backX + 0.6, 0, backX + 0.6, topY + 9.3, z, 0.34);
    bar(backX + 0.6, topY + 5, front + 6, topY + 11.6, z, 0.2);
    bar(backX + 0.6, topY + 9.2, front + 6, topY + 12, z, 0.16);
    bar(front + 6, topY + 11.9, front, roofY(1) - 0.3, z, 0.16);
  }
  instance(mergeParts(frame), darkSteel, blocks);

  const hoarding = new THREE.Mesh(
    new THREE.PlaneGeometry(BLOCK_LENGTH, 2.2).rotateY(-Math.PI / 2).translate(-0.06, FIRST_ROW_Y - 0.2, 0),
    new THREE.MeshStandardMaterial({ map: createHoardingTexture(), roughness: 0.8 })
  );
  instance(hoarding.geometry, hoarding.material, blocks);

  // Spectators; they jump when someone is knocked out
  const clothes = ['#c8b8a0', '#8c3b32', '#31506b', '#d9d4c8', '#5c6b48', '#b98238', '#3c3f49', '#a9b7c2', '#6b4a3a'];
  const seats: THREE.Matrix4[] = [];
  const fill = lowPower ? 0.3 : 0.72;
  for (const b of blocks) {
    for (let r = 0; r < ROWS; r++) {
      for (let k = 0; k < 37; k++) {
        const z = -BLOCK_LENGTH / 2 + 1.2 + k * 1.2;
        // Stairways split each block into three
        if (k % 12 === 0 || rand() > fill) continue;
        dummy.position.set(1.2 + r * ROW_DEPTH + 0.75, FIRST_ROW_Y + (r + 1) * ROW_RISE + 0.45, z + (rand() - 0.5) * 0.3);
        dummy.rotation.set(0, rand() * 6.28, 0);
        dummy.scale.setScalar(0.95 + rand() * 0.3);
        dummy.updateMatrix();
        seats.push(b.clone().multiply(dummy.matrix));
      }
    }
  }
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const cheer = { value: 0 };
  const crowdTime = { value: 0 };
  crowdMat.onBeforeCompile = (s) => {
    s.uniforms.uCheer = cheer;
    s.uniforms.uTime = crowdTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uCheer;\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float seedP = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      transformed.y += abs(sin(uTime * (5.0 + seedP * 4.0) + seedP * 40.0)) * mix(0.03, 0.55, uCheer * step(0.25, seedP));`
    );
  };
  const people = instance(
    mergeParts([new THREE.CylinderGeometry(0.2, 0.3, 0.95, 5, 1, true), new THREE.IcosahedronGeometry(0.19, 0).translate(0, 0.66, 0)]),
    crowdMat,
    seats
  );
  const tint = new THREE.Color();
  seats.forEach((_, i) => people.setColorAt(i, tint.set(clothes[Math.floor(rand() * clothes.length)])));

  // 5. Floodlight masts
  const glow: { p: THREE.Vector3; c: number[]; s: number }[] = [];
  const mastFrame: THREE.BufferGeometry[] = [];
  const lampPos: THREE.Vector3[] = [];
  for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) {
    mastFrame.push(new THREE.CylinderGeometry(0.13, 0.2, 48, 5).translate(lx, 24, lz));
  }
  for (let y = 3; y < 47; y += 4) {
    for (let s = 0; s < 4; s++) {
      mastFrame.push(new THREE.CylinderGeometry(0.07, 0.07, 4.3, 4).rotateZ(s % 2 ? 0.38 : -0.38).translate(0, y, 0.8).rotateY((s * Math.PI) / 2));
    }
  }
  for (let row = 0; row < 3; row++) {
    mastFrame.push(new THREE.BoxGeometry(11, 0.22, 0.3).translate(0, 47 + row * 1.9, 1));
    for (let k = 0; k < 6; k++) lampPos.push(new THREE.Vector3(-4.6 + k * 1.84, 47 + row * 1.9, 1.45));
  }
  const mastMats: THREE.Matrix4[] = [];
  const lampMats: THREE.Matrix4[] = [];
  const back = gap + backX + 5;
  for (const [x, z] of [
    [-112, -ARENA.HALF_D - back], [112, -ARENA.HALF_D - back], [-ARENA.HALF_W - back, -46], [ARENA.HALF_W + back, -46],
    [-ARENA.HALF_W - back, 62], [ARENA.HALF_W + back, 62],
  ]) {
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, Math.atan2(-x, -z), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    const m = dummy.matrix.clone();
    mastMats.push(m);
    for (const l of lampPos) {
      lampMats.push(m.clone().multiply(new THREE.Matrix4().makeRotationX(0.42).setPosition(l)));
      glow.push({ p: l.clone().applyMatrix4(m), c: [0.75, 0.62, 0.42], s: 7 });
    }
  }
  instance(mergeParts(mastFrame), steel, mastMats);
  instance(new THREE.CylinderGeometry(0.72, 0.5, 0.5, 12).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff0cf' }), lampMats);

  // Lamps tucked under the front lip of each roof
  for (const b of blocks) {
    for (let k = -3; k <= 3; k++) {
      glow.push({ p: new THREE.Vector3(backX - 18.4, roofY(1) - 0.5, k * 6.8).applyMatrix4(b), c: [0.55, 0.38, 0.2], s: 4.5 });
    }
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glow.flatMap((g) => g.p.toArray()), 3));
  glowGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(glow.flatMap((g) => g.c), 3));
  glowGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(glow.map((g) => g.s), 1));
  glowGeo.setAttribute('aBlink', new THREE.Float32BufferAttribute(glow.map(() => 0), 1));
  const glowMat = createGlowPointsMaterial();
  const glowPoints = new THREE.Points(glowGeo, glowMat);
  glowPoints.onBeforeRender = (r) => {
    glowMat.uniforms.uViewH.value = r.domElement.height;
  };
  group.add(glowPoints);

  // 6. Scoreboard standing behind the north stand
  const ledBoard = createLEDBoardTexture();
  const board = new THREE.Group();
  board.position.set(0, 38, -(ARENA.HALF_D + gap + backX + 3));
  const legs: THREE.BufferGeometry[] = [];
  for (const x of [-17, 17]) legs.push(new THREE.BoxGeometry(1.6, 40, 1.6).translate(x, -19, -1.4));
  board.add(
    new THREE.Mesh(mergeParts(legs), darkSteel),
    new THREE.Mesh(new THREE.BoxGeometry(46, 15.2, 1.8), darkSteel)
  );
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(44.6, 13.9), new THREE.MeshBasicMaterial({ map: ledBoard.texture }));
  screen.position.z = 1;
  board.add(screen);
  group.add(board);

  scene.add(group);

  let flashTimer = 0;
  const triggerCheer = (duration = 2.0) => {
    flashTimer = Math.max(flashTimer, duration);
  };

  const idleStrip = new THREE.Color('#ffc27a');
  const targetStrip = new THREE.Color();
  const baseStrip = idleStrip.clone();
  const timed = [skyMat, terrainMat, treeMat, grassMat];

  const update = (dt: number, elapsed: number, powerupCountdown: number, mostWantedColor?: string | null) => {
    for (const m of timed) m.uniforms.uTime.value = elapsed;
    crowdTime.value = elapsed;

    // The wall light takes the Most Wanted car's colour
    if (mostWantedColor) targetStrip.set(mostWantedColor);
    else targetStrip.copy(idleStrip);
    baseStrip.lerp(targetStrip, Math.min(1, dt * 4));

    flashTimer = Math.max(0, flashTimer - dt);
    const excited = Math.min(1, flashTimer * 1.5);
    cheer.value += (excited - cheer.value) * Math.min(1, dt * 5);
    stripMat.color.copy(baseStrip).multiplyScalar(1 + cheer.value * 0.5 * Math.abs(Math.sin(elapsed * 9)));

    if (powerupCountdown > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 9);
      centerRingMat.opacity = 0.55 + pulse * 0.4;
      centerRingMesh.scale.setScalar(1 + pulse * 0.12);
    } else {
      centerRingMat.opacity = 0.22;
      centerRingMesh.scale.setScalar(1);
    }
  };

  return { group, ledBoard, centerRingMesh, triggerCheer, update };
}
