import * as THREE from 'three';
import { RaceEnvironmentVisuals } from './environment';
import { RaceTrackSpline } from './trackSpline';
import {
  createCyberSkyMaterial,
  createCyberTerrainMaterial,
  createPlasmaLakeMaterial,
} from './shaders/cyberShaders';
import { createSunMotesMaterial } from './shaders/foliageShader';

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

function createCyberBuildingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0d1022';
  ctx.fillRect(0, 0, 256, 512);

  // Glowing futuristic skyscraper window grid
  const palette = ['#00f5d4', '#ff2a85', '#38bdf8', '#fde047', '#c084fc'];
  for (let y = 16; y < 496; y += 18) {
    const floorLit = Math.random() < 0.72;
    if (!floorLit) continue;
    const rowColor = palette[Math.floor(Math.random() * palette.length)];
    for (let x = 14; x < 242; x += 22) {
      if (Math.random() < 0.58) {
        ctx.fillStyle = rowColor;
        ctx.fillRect(x, y, 13, 9);
      }
    }
  }

  // Vertical neon accent edge strip
  ctx.fillStyle = '#00f5d4';
  ctx.fillRect(0, 0, 6, 512);
  ctx.fillStyle = '#ff2a85';
  ctx.fillRect(250, 0, 6, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHoloSignTexture(title: string, sub: string, colorA: string, colorB: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 12, 28, 0.88)';
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = colorA;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.font = '900 58px Fredoka, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colorA;
  ctx.fillText(title, 256, 78);

  ctx.font = '800 30px Nunito, sans-serif';
  ctx.fillStyle = colorB;
  ctx.fillText(sub, 256, 140);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Neon Cyber Canyon Living World (60 FPS optimized):
 * - Synthwave Night Sky Dome (Nebula, Stars, Striped Neon Moon, Distant Mega-City)
 * - Plasma Energy Lake with glowing Synthwave grid beneath the Laser Bridge
 * - Sculpted Basalt Canyon Terrain with pulsing cyan/magenta rock veins
 * - 88 Instanced Cyberpunk Skyscrapers with glowing windows & rooftop beacons
 * - Floating Holographic Billboards, Skyward Laser Beacons, 18 Flying Hover Drones & Neon Embers
 */
export function createNeonCanyonEnvironment(track: RaceTrackSpline): RaceEnvironmentVisuals {
  const group = new THREE.Group();
  const sunDirection = new THREE.Vector3(0.42, 0.35, -0.84).normalize();

  // 1. Cyber Night Sky Dome
  const skyMat = createCyberSkyMaterial();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), skyMat);
  group.add(skyDome);

  // 2. Plasma Energy Lake beneath the Canyon Bridge
  const lakeMat = createPlasmaLakeMaterial();
  const lakeGeo = new THREE.PlaneGeometry(2400, 2400, 48, 48);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.y = -2.0;
  group.add(lakeMesh);

  // 3. Sculpted Basalt Canyon Terrain (96x96 optimized grid, safely depressed under roadbed)
  const terrainSize = 900;
  const segs = 96;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;

  // Must exceed one grid-cell diagonal, otherwise a triangle can span from a raised
  // canyon-wall vertex to the roadbed and poke up through the asphalt.
  const safeMargin = (terrainSize / segs) * Math.SQRT2 + 2.5;

  const evalTerrainHeight = (x: number, z: number): number => {
    const { dist, sample } = track.distanceToTrack(x, z);
    const n1 = Math.sin(x * 0.017) * Math.cos(z * 0.015) * 9.0;
    const n2 = Math.sin((x - z) * 0.036) * 4.0;

    if (sample.zone === 'bridge') {
      return -11.0 + n2 * 0.4;
    }

    // Banked corners drop one road edge below the centreline, so sink the bed by that much too
    const safeRoadY = sample.pos.y - 2.05 - Math.abs(Math.sin(sample.bankAngle)) * sample.halfWidth;
    if (dist < sample.halfWidth + safeMargin) {
      return safeRoadY;
    }

    if (sample.zone === 'tunnel') {
      const ridge = Math.exp(-Math.pow((dist - 24) / 46, 2)) * 44;
      return Math.max(-7, sample.pos.y - 1.6 + ridge + n1);
    }

    // Dramatic steep canyon walls rising on the outside of hills/coastal corridors
    const wallRise = Math.exp(-Math.pow((dist - 58) / 52, 2)) * 42;
    const shoulder = dist - (sample.halfWidth + safeMargin);
    const falloff = Math.exp(-shoulder / 95);
    let h = (sample.pos.y - 1.2) * falloff - (1 - falloff) * 9.0 + wallRise + n1 * 0.7 + n2 * 0.5;

    if (shoulder < 10.2) {
      const blend = THREE.MathUtils.clamp(shoulder / 10.2, 0, 1);
      const smoothB = blend * blend * (3 - 2 * blend);
      h = THREE.MathUtils.lerp(safeRoadY, Math.min(h, sample.pos.y + 14), smoothB);
    }
    return h;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, evalTerrainHeight(x, z));
  }
  terrainGeo.computeVertexNormals();

  const terrainMat = createCyberTerrainMaterial();
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  group.add(terrainMesh);

  // Deterministic RNG
  let seed = 8842;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  // 4. 88 Instanced Cyberpunk Skyscrapers with Glowing Windows & Rooftop Beacons
  const bldgTex = createCyberBuildingTexture();
  const bldgMat = new THREE.MeshStandardMaterial({
    map: bldgTex,
    emissive: '#ffffff',
    emissiveMap: bldgTex,
    emissiveIntensity: 0.75,
    roughness: 0.45,
    metalness: 0.5,
  });
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  bldgGeo.translate(0, 0.5, 0);

  const bldgList: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  for (let attempt = 0; attempt < 950 && bldgList.length < 88; attempt++) {
    const x = (rand() - 0.5) * 760;
    const z = (rand() - 0.5) * 760;
    const { dist, sample } = track.distanceToTrack(x, z);
    if (dist < sample.halfWidth + 14 || dist > 195) continue;
    if (sample.zone === 'bridge') continue;
    const y = evalTerrainHeight(x, z);
    const h = 28 + rand() * 78;
    const w = 10 + rand() * 14;
    bldgList.push({
      x,
      y: Math.max(-4, y - 4),
      z,
      sx: w,
      sy: h,
      sz: w * (0.75 + rand() * 0.5),
      ry: Math.floor(rand() * 4) * (Math.PI / 2),
    });
  }

  const bldgInst = new THREE.InstancedMesh(bldgGeo, bldgMat, bldgList.length);
  const beaconGeo = new THREE.SphereGeometry(0.9, 8, 8);
  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ff2a85' });
  const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, bldgList.length);

  bldgList.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.ry, 0);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    bldgInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, b.y + b.sy + 1.1, b.z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    beaconInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(bldgInst, beaconInst);

  // 5. Floating Holographic Billboards along the Circuit
  const holoDefs = [
    { t: 0.04, side: -1, title: 'APEX TURBO', sub: 'CYBER GRAND PRIX', c1: '#00f5d4', c2: '#fde047' },
    { t: 0.14, side: 1, title: 'NEON DRIFT', sub: 'MAX VELOCITY', c1: '#ff2a85', c2: '#38bdf8' },
    { t: 0.44, side: -1, title: 'LASER BRIDGE', sub: 'BOOST ZONE ⚡', c1: '#38bdf8', c2: '#00f5d4' },
    { t: 0.80, side: 1, title: 'HYPER DROP', sub: 'CAUTION JUMP', c1: '#ffbe0b', c2: '#ff2a85' },
  ];
  const holoTextures: THREE.CanvasTexture[] = [];
  const holoMeshes: THREE.Mesh[] = [];

  for (const h of holoDefs) {
    const s = track.getSampleAtT(h.t);
    const tex = createHoloSignTexture(h.title, h.sub, h.c1, h.c2);
    holoTextures.push(tex);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 6.8),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      })
    );
    const lat = h.side * (s.halfWidth + 6.5);
    mesh.position.set(
      s.pos.x + s.right.x * lat,
      s.pos.y + 13.5,
      s.pos.z + s.right.z * lat
    );
    // Face directly toward approaching racers (-tangent) so text reads left-to-right!
    mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI + (h.side > 0 ? 0.25 : -0.25);
    group.add(mesh);
    holoMeshes.push(mesh);
  }

  // 6. Skyward Laser Pillars shooting into the Night Sky
  const laserMatCyan = new THREE.MeshBasicMaterial({
    color: '#00f5d4',
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const laserMatPink = new THREE.MeshBasicMaterial({
    color: '#ff2a85',
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamGeo = new THREE.CylinderGeometry(1.1, 2.2, 220, 8, 1, true);
  const laserSpots = [
    [-160, -200],
    [180, -160],
    [-250, 180],
    [220, 190],
    [0, 320],
    [0, -260],
  ];
  laserSpots.forEach(([lx, lz], idx) => {
    const beam = new THREE.Mesh(beamGeo, idx % 2 === 0 ? laserMatCyan : laserMatPink);
    beam.position.set(lx, 100, lz);
    group.add(beam);
  });

  // 7. 18 Flying Cyberpunk Hover Drones / Sky Traffic
  const drones: HoverDrone[] = [];
  const droneBodyMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.8, roughness: 0.25 });
  const droneLightA = new THREE.MeshBasicMaterial({ color: '#00f5d4' });
  const droneLightB = new THREE.MeshBasicMaterial({ color: '#ff2a85' });

  for (let i = 0; i < 18; i++) {
    const dg = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 5.2), droneBodyMat);
    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.35, 0.6),
      i % 2 === 0 ? droneLightA : droneLightB
    );
    tail.position.z = -2.6;
    dg.add(hull, tail);
    group.add(dg);

    drones.push({
      group: dg,
      centerX: (rand() - 0.5) * 320,
      centerY: 36 + rand() * 44,
      centerZ: (rand() - 0.5) * 320,
      radiusX: 70 + rand() * 90,
      radiusZ: 70 + rand() * 90,
      speed: (rand() < 0.5 ? 1 : -1) * (0.28 + rand() * 0.26),
      phase: rand() * Math.PI * 2,
    });
  }

  // 8. Floating Neon Embers Particle Field
  const moteCount = 360;
  const motePos = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const s = track.samples[Math.floor(rand() * track.samples.length)];
    motePos[i * 3] = s.pos.x + (rand() - 0.5) * 85;
    motePos[i * 3 + 1] = s.pos.y + 1.5 + rand() * 20;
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
    lakeMat.uniforms.uTime.value = elapsed;
    terrainMat.uniforms.uTime.value = elapsed;
    moteMat.uniforms.uTime.value = elapsed;

    skyDome.position.copy(cameraPos);

    // Subtle holographic float on billboards
    holoMeshes.forEach((m, idx) => {
      m.position.y += Math.sin(elapsed * 2.2 + idx) * 0.012;
    });

    // Fly hover traffic around the neon skyline
    for (const d of drones) {
      const a = elapsed * d.speed + d.phase;
      const nx = d.centerX + Math.cos(a) * d.radiusX;
      const nz = d.centerZ + Math.sin(a) * d.radiusZ;
      const dx = -Math.sin(a) * d.radiusX * d.speed;
      const dz = Math.cos(a) * d.radiusZ * d.speed;
      d.group.position.set(nx, d.centerY + Math.sin(elapsed * 1.5 + d.phase) * 2.2, nz);
      d.group.rotation.y = Math.atan2(dx, dz);
    }
  };

  const dispose = () => {
    skyMat.dispose();
    lakeMat.dispose();
    terrainMat.dispose();
    moteMat.dispose();
    bldgTex.dispose();
    holoTextures.forEach((t) => t.dispose());
    terrainGeo.dispose();
    lakeGeo.dispose();
  };

  return {
    group,
    sunDirection,
    update,
    dispose,
  };
}
