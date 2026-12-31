import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { loftBody, loftPanel, sweepFender, tyreGeometry, BodyStation } from './carBody';
import { CarTypeId } from '../config/constants';
import { mergeStatic } from '../utils/mergeStatic';
import { createBlobShadowTexture, createCarDecalTexture } from './textures';

export interface ChibiCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  turretGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  flames: THREE.Mesh[];
  sawRing?: THREE.Group;
  spikeBumper: THREE.Group;
  shieldSphere: THREE.Mesh;
  blobShadow: THREE.Mesh;
  setHitFlash: (flashing: boolean) => void;
  setShield: (mode: 'none' | 'spawn' | 'reflect', elapsed: number) => void;
  setWeaponLevel: (level: number) => void;
  updateVisuals: (
    dt: number,
    elapsed: number,
    speed: number,
    steerInput: number,
    nitroActive: boolean,
    carHeight: number
  ) => void;
}

let sharedBlobTex: THREE.CanvasTexture | null = null;

function getBlobTex(): THREE.CanvasTexture {
  if (!sharedBlobTex) sharedBlobTex = createBlobShadowTexture();
  return sharedBlobTex;
}

/**
 * Procedural PBR vehicles require no external GLB downloads.
 * Kept async for API compatibility with main.ts startup flow.
 */
export async function preloadVehicleModels(): Promise<void> {
  getBlobTex();
}

interface SharedCarMaterials {
  bodyMat: THREE.MeshPhysicalMaterial;
  decalMat: THREE.MeshPhysicalMaterial;
  accentMat: THREE.MeshPhysicalMaterial;
  chassisMat: THREE.MeshStandardMaterial;
  fenderMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  gunmetalMat: THREE.MeshStandardMaterial;
  steelMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  weaponAccentMat: THREE.MeshStandardMaterial;
}

function createMaterials(color: string, accentColor: string, numberStr: string): SharedCarMaterials {
  const decalTex = createCarDecalTexture(numberStr, color, accentColor);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.36,
    metalness: 0.42,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.0,
  });

  const decalMat = new THREE.MeshPhysicalMaterial({
    map: decalTex,
    roughness: 0.34,
    metalness: 0.18,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.72,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    roughness: 0.38,
    metalness: 0.18,
    clearcoat: 0.48,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.68,
  });

  const chassisMat = new THREE.MeshStandardMaterial({
    color: '#111724',
    roughness: 0.78,
    metalness: 0.32,
    envMapIntensity: 0.5,
  });

  const fenderMat = new THREE.MeshStandardMaterial({
    color: '#1d2638',
    roughness: 0.62,
    metalness: 0.38,
    envMapIntensity: 0.6,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#141820',
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.35,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.28,
    metalness: 0.86,
    envMapIntensity: 0.85,
  });

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: '#2a3447',
    roughness: 0.44,
    metalness: 0.78,
    envMapIntensity: 0.75,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.32,
    metalness: 0.86,
    envMapIntensity: 0.82,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0c182c',
    roughness: 0.12,
    metalness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.95,
  });

  // Kept strictly below bloom threshold (1.05) so headlights/accents look crisp without haloing
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 0.68,
    roughness: 0.2,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ff3b5c',
    emissive: '#ff3b5c',
    emissiveIntensity: 0.62,
    roughness: 0.25,
  });

  const weaponAccentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.4,
  });

  return {
    bodyMat,
    decalMat,
    accentMat,
    chassisMat,
    fenderMat,
    tireMat,
    rimMat,
    gunmetalMat,
    steelMat,
    glassMat,
    headlightMat,
    taillightMat,
    weaponAccentMat,
  };
}

interface WheelOptions {
  radius: number;
  width: number;
  knobby?: boolean;
  rimRingMat?: THREE.Material;
  isFront?: boolean;
}

function createWheelAssembly(
  mats: SharedCarMaterials,
  opts: WheelOptions,
  wheelsOut: THREE.Object3D[],
  frontWheelsOut: THREE.Object3D[]
): THREE.Group {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);

  const { radius, width, knobby = false, rimRingMat } = opts;

  const tire = new THREE.Mesh(tyreGeometry(radius, width), mats.tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spin.add(tire);

  // Optional knobby off-road tread lugs
  if (knobby) {
    const lugGeo = new THREE.BoxGeometry(width * 0.88, 0.12, 0.18);
    const lugCount = 12;
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, mats.tireMat);
      lug.position.set(0, Math.cos(a) * (radius + 0.02), Math.sin(a) * (radius + 0.02));
      lug.rotation.x = a;
      spin.add(lug);
    }
  }

  // Dark dished barrel behind the spokes
  const drumGeo = new THREE.CylinderGeometry(radius * 0.63, radius * 0.63, width * 0.56, 22);
  drumGeo.rotateZ(Math.PI / 2);
  const drum = new THREE.Mesh(drumGeo, mats.chassisMat);
  spin.add(drum);

  const rimOuterR = radius * 0.62;
  const rimLipGeo = new THREE.TorusGeometry(rimOuterR, radius * 0.035, 8, 28);
  rimLipGeo.rotateY(Math.PI / 2);
  // Slim spokes, wide at the hub and tapering outwards
  const spokeGeo = new THREE.CylinderGeometry(radius * 0.035, radius * 0.075, rimOuterR, 6);
  spokeGeo.scale(0.7, 1, 1);
  spokeGeo.translate(0, rimOuterR * 0.5, 0);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.13, radius * 0.16, width * 0.86, 14);
  hubGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(rimLipGeo, rimRingMat ?? mats.rimMat);
    lip.position.x = side * (width * 0.41);
    spin.add(lip);

    for (let s = 0; s < 7; s++) {
      const spoke = new THREE.Mesh(spokeGeo, mats.rimMat);
      spoke.position.x = side * (width * 0.36);
      spoke.rotation.x = (s / 7) * Math.PI * 2;
      spin.add(spoke);
    }
  }

  const hub = new THREE.Mesh(hubGeo, mats.steelMat);
  spin.add(hub);

  wheelsOut.push(spin);
  if (opts.isFront) {
    frontWheelsOut.push(pivot);
  }
  return pivot;
}

const linerMats = new WeakMap<THREE.Material, THREE.Material>();

/**
 * Thick sculptural fender arch + dark inner wheel-well housing.
 */
function createFenderArch(
  mats: SharedCarMaterials,
  archRadius: number,
  tubeRadius: number,
  width: number,
  material: THREE.Material = mats.fenderMat
): THREE.Group {
  const g = new THREE.Group();

  const arch = new THREE.Mesh(sweepFender(archRadius - tubeRadius, width, tubeRadius * 2), material);
  arch.castShadow = true;
  arch.receiveShadow = true;
  g.add(arch);

  // Dark inner wheel well liner
  const linerGeo = new THREE.CylinderGeometry(
    archRadius - tubeRadius * 0.35,
    archRadius - tubeRadius * 0.35,
    width * 0.92,
    16,
    1,
    true,
    0,
    Math.PI
  );
  linerGeo.rotateZ(Math.PI / 2);
  linerGeo.rotateX(Math.PI / 2);
  let linerMat = linerMats.get(mats.chassisMat);
  if (!linerMat) {
    linerMat = mats.chassisMat.clone();
    linerMat.side = THREE.DoubleSide;
    linerMats.set(mats.chassisMat, linerMat);
  }
  const liner = new THREE.Mesh(linerGeo, linerMat);
  g.add(liner);

  return g;
}

/** Exhaust flame, shared by every car: blue-white at the pipe, orange along the tail. */
const flameGeo = new THREE.CylinderGeometry(0.03, 0.17, 2.3, 14, 8, true).translate(0, 1.15, 0).rotateX(-Math.PI / 2);
const flameMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 } },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    uniform float uTime;
    varying float vT;
    varying float vFace;
    void main() {
      vT = clamp(-position.z / 2.3, 0.0, 1.0);
      vec3 p = position;
      p.xy *= 1.0 + 0.9 * sin(vT * 3.14) * (0.8 + 0.2 * sin(uTime * 70.0 + vT * 16.0));
      p.x += sin(uTime * 46.0 + vT * 9.0) * 0.05 * vT;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vFace = abs(dot(normalize(normalMatrix * vec3(normal.xy, 0.0)), normalize(mv.xyz)));
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vT;
    varying float vFace;
    void main() {
      vec3 c = mix(vec3(0.62, 0.8, 1.0), vec3(1.0, 0.55, 0.16), smoothstep(0.05, 0.4, vT));
      c = mix(c, vec3(0.8, 0.16, 0.03), smoothstep(0.45, 1.0, vT));
      float a = (0.25 + 0.75 * vFace) * pow(1.0 - vT, 1.2);
      gl_FragColor = vec4(c * a, a);
    }
  `,
});

export function buildChibiCar(
  type: CarTypeId,
  color: string,
  accentColor: string,
  numberStr: string
): ChibiCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const turretGroup = new THREE.Group();
  root.add(bodyGroup);
  bodyGroup.add(turretGroup);

  const mats = createMaterials(color, accentColor, numberStr);
  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  const flames: THREE.Mesh[] = [];
  let sawRing: THREE.Group | undefined;
  let dualSawRing: THREE.Group | undefined;
  const teslaRings: THREE.Object3D[] = [];
  let rcGyroRing: THREE.Object3D | undefined;
  const lv2Parts: THREE.Object3D[] = [];
  const lv3Parts: THREE.Object3D[] = [];
  let currentWeaponLevel = 1;

  // VIP Upgrade Materials (brushed gold trim + glowing plasma/fire/violet energy conduits)
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#d97706',
    emissiveIntensity: 0.25,
    roughness: 0.22,
    metalness: 0.9,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: '#e0f2fe',
    emissive: '#00f5d4',
    emissiveIntensity: 1.45,
    roughness: 0.15,
    metalness: 0.2,
  });
  const fireGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffedd5',
    emissive: '#ff4d00',
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.2,
  });
  const violetGlowMat = new THREE.MeshStandardMaterial({
    color: '#f3e8ff',
    emissive: '#a855f7',
    emissiveIntensity: 1.45,
    roughness: 0.18,
    metalness: 0.2,
  });
  const pulseMats = [cyanGlowMat, fireGlowMat, violetGlowMat];

  let frontZ = 2.25;
  let shadowW = 4.2;
  let shadowL = 5.2;
  const wheelFootprints: [number, number, number, number][] = []; // [x, z, w, l]
  const exhaustPorts: [number, number, number][] = [];

  if (type === 'buggy') {
    // 1. APEX GT STRIKER — Low-slung Combat Rally GT
    frontZ = 2.38;
    shadowW = 4.1;
    shadowL = 5.3;

    // Dark armored chassis floor + front splitter + rear diffuser
    const floor = new THREE.Mesh(new RoundedBoxGeometry(2.15, 0.28, 4.45, 2, 0.06), mats.chassisMat);
    floor.position.set(0, 0.36, 0);
    floor.castShadow = true;
    floor.receiveShadow = true;
    bodyGroup.add(floor);

    const splitter = new THREE.Mesh(new RoundedBoxGeometry(2.38, 0.14, 0.65, 2, 0.04), mats.fenderMat);
    splitter.position.set(0, 0.28, 2.08);
    splitter.castShadow = true;
    bodyGroup.add(splitter);

    const diffuser = new THREE.Mesh(new RoundedBoxGeometry(2.1, 0.34, 0.45, 2, 0.05), mats.fenderMat);
    diffuser.position.set(0, 0.38, -2.14);
    bodyGroup.add(diffuser);

    // One continuous shell from tail to nose
    const shell: BodyStation[] = [
      { z: -2.2, w: 0.86, y0: 0.5, y1: 1.02, n: 3.4, tuck: 0.14 },
      { z: -1.95, w: 1.02, y0: 0.42, y1: 1.16, n: 3.4, tuck: 0.2 },
      { z: -1.2, w: 1.1, y0: 0.38, y1: 1.18, n: 3.2, tuck: 0.24 },
      { z: -0.2, w: 1.02, y0: 0.36, y1: 1.08, n: 3.2, tuck: 0.2 },
      { z: 0.8, w: 1.06, y0: 0.36, y1: 1.05, n: 3.1, tuck: 0.24 },
      { z: 1.6, w: 1.0, y0: 0.36, y1: 0.92, n: 2.9, tuck: 0.28 },
      { z: 2.1, w: 0.8, y0: 0.36, y1: 0.74, n: 2.6, tuck: 0.28 },
      { z: 2.32, w: 0.5, y0: 0.4, y1: 0.6, n: 2.3, tuck: 0.2 },
    ];
    const lowerBody = new THREE.Mesh(loftBody(shell), mats.bodyMat);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    bodyGroup.add(lowerBody);
    bodyGroup.add(new THREE.Mesh(loftPanel(shell, 0.56, 0.72, 1.86), mats.decalMat));

    // Side air-intake pods
    for (const sx of [-1.12, 1.12]) {
      const skirt = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.32, 1.9, 2, 0.05), mats.fenderMat);
      skirt.position.set(sx, 0.52, 0);
      skirt.castShadow = true;
      bodyGroup.add(skirt);

      const stripe = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.12, 1.7, 2, 0.02), mats.accentMat);
      stripe.position.set(sx + Math.sign(sx) * 0.11, 0.72, 0);
      bodyGroup.add(stripe);
    }

    // Teardrop glasshouse with a painted roof skin
    const glasshouse: BodyStation[] = [
      { z: -1.7, w: 0.42, y0: 0.9, y1: 1.12, n: 2.4, tuck: 0.3 },
      { z: -1.1, w: 0.74, y0: 0.9, y1: 1.44, n: 2.7, tuck: 0.34 },
      { z: -0.35, w: 0.84, y0: 0.9, y1: 1.64, n: 2.8, tuck: 0.36 },
      { z: 0.3, w: 0.8, y0: 0.88, y1: 1.5, n: 2.7, tuck: 0.36 },
      { z: 0.95, w: 0.6, y0: 0.86, y1: 1.02, n: 2.4, tuck: 0.3 },
    ];
    const cabin = new THREE.Mesh(loftBody(glasshouse), mats.glassMat);
    cabin.castShadow = true;
    cabin.receiveShadow = true;
    bodyGroup.add(cabin);
    bodyGroup.add(new THREE.Mesh(loftPanel(glasshouse, 0.45, -1.3, 0.12, 0.02), mats.bodyMat));

    // Rear GT Wing on twin gunmetal pylons
    for (const sx of [-0.62, 0.62]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 0.34), mats.gunmetalMat);
      pylon.position.set(sx, 1.32, -1.92);
      pylon.rotation.x = -0.2;
      bodyGroup.add(pylon);
    }
    const wingBlade = new THREE.Mesh(new RoundedBoxGeometry(2.38, 0.1, 0.52, 2, 0.03), mats.accentMat);
    wingBlade.position.set(0, 1.62, -2.02);
    wingBlade.rotation.x = 0.12;
    wingBlade.castShadow = true;
    bodyGroup.add(wingBlade);
    for (const sx of [-1.2, 1.2]) {
      const endplate = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.36, 0.62, 2, 0.02), mats.fenderMat);
      endplate.position.set(sx, 1.6, -2.02);
      bodyGroup.add(endplate);
    }

    // Headlights & taillights
    for (const sx of [-0.74, 0.74]) {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(0.17, 0.055, 0.2), mats.headlightMat);
      hl.position.set(sx * 0.82, 0.76, 1.93);
      hl.rotation.set(0.35, sx > 0 ? 0.45 : -0.45, 0);
      bodyGroup.add(hl);

      const tl = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.16, 0.1, 2, 0.03), mats.taillightMat);
      tl.position.set(sx * 0.72, 0.84, -2.19);
      bodyGroup.add(tl);

      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.42, 12), mats.steelMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx * 0.68, 0.44, -2.26);
      bodyGroup.add(pipe);
      exhaustPorts.push([sx * 0.68, 0.44, -2.44]);
    }

    // 4 Modular Wheels + Thick Flared Wheel Arches
    const wheelSpecs: [number, number, number, number, boolean][] = [
      [-1.24, 0.56, 1.38, 0.56, true],
      [1.24, 0.56, 1.38, 0.56, true],
      [-1.28, 0.62, -1.32, 0.62, false],
      [1.28, 0.62, -1.32, 0.62, false],
    ];
    for (const [wx, wy, wz, wr, isFront] of wheelSpecs) {
      const wWidth = isFront ? 0.44 : 0.54;
      const wheel = createWheelAssembly(
        mats,
        { radius: wr, width: wWidth, rimRingMat: mats.accentMat, isFront },
        wheels,
        frontWheels
      );
      wheel.position.set(wx, wy, wz);
      bodyGroup.add(wheel);
      wheelFootprints.push([wx, wz, wWidth * 1.9, wr * 2.5]);

      const arch = createFenderArch(mats, wr + 0.17, 0.08, wWidth + 0.2, mats.bodyMat);
      arch.position.set(wx * 0.94, wy + 0.04, wz);
      bodyGroup.add(arch);
    }

    // Rotating Turret: Twin Plasma Cannon with mechanical cradle & ammo drums
    turretGroup.position.set(0, 1.66, -0.22);
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.18, 18), mats.chassisMat);
    turretGroup.add(baseRing);

    const cradle = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.36, 0.92, 2, 0.06), mats.gunmetalMat);
    cradle.position.set(0, 0.24, -0.05);
    cradle.castShadow = true;
    turretGroup.add(cradle);

    const shroud = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.14, 0.72, 2, 0.03), mats.accentMat);
    shroud.position.set(0, 0.44, -0.08);
    turretGroup.add(shroud);

    // Side ammo drums
    for (const sx of [-0.52, 0.52]) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 12), mats.fenderMat);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(sx, 0.24, -0.18);
      turretGroup.add(drum);
    }

    // Twin barrels + cooling rings + muzzle brakes
    for (const sx of [-0.22, 0.22]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 1.48, 12), mats.steelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(sx, 0.24, 0.92);
      barrel.castShadow = true;
      turretGroup.add(barrel);

      for (const rz of [0.55, 0.85, 1.15]) {
        const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.08, 12), mats.gunmetalMat);
        fin.rotation.x = Math.PI / 2;
        fin.position.set(sx, 0.24, rz);
        turretGroup.add(fin);
      }

      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.105, 0.22, 12), mats.gunmetalMat);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.set(sx, 0.24, 1.68);
      turretGroup.add(muzzle);

      const coreTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10), mats.weaponAccentMat);
      coreTip.rotation.x = Math.PI / 2;
      coreTip.position.set(sx, 0.24, 1.77);
      turretGroup.add(coreTip);
    }

    // --- BUGGY LV2 VIP UPGRADE: Heavy Quad-Rail Twin ---
    const buggyLv2 = new THREE.Group();
    buggyLv2.visible = false;
    // Extended twin hyper-barrels + glowing cyan plasma rails + gold collars
    for (const sx of [-0.22, 0.22]) {
      const extBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.72, 12), mats.gunmetalMat);
      extBarrel.rotation.x = Math.PI / 2;
      extBarrel.position.set(sx, 0.24, 2.02);
      buggyLv2.add(extBarrel);

      const railStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 1.45), cyanGlowMat);
      railStrip.position.set(sx, 0.35, 1.45);
      buggyLv2.add(railStrip);

      const goldCollar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 8, 16), goldTrimMat);
      goldCollar.position.set(sx, 0.24, 1.92);
      buggyLv2.add(goldCollar);

      const cyanRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 8, 16), cyanGlowMat);
      cyanRing.position.set(sx, 0.24, 2.32);
      buggyLv2.add(cyanRing);
    }
    // Swept armored side stabilizer fins + dorsal energy manifold + optical targeter
    for (const sx of [-0.62, 0.62]) {
      const wing = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.08, 0.78, 2, 0.02), mats.gunmetalMat);
      wing.position.set(sx, 0.34, -0.02);
      wing.rotation.z = sx > 0 ? -0.25 : 0.25;
      buggyLv2.add(wing);

      const wingEdge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.72), cyanGlowMat);
      wingEdge.position.set(sx + Math.sign(sx) * 0.14, 0.31, -0.02);
      buggyLv2.add(wingEdge);
    }
    const manifold = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.14, 0.56, 2, 0.04), goldTrimMat);
    manifold.position.set(0, 0.54, -0.1);
    buggyLv2.add(manifold);
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.18, 12), cyanGlowMat);
    optic.rotation.x = Math.PI / 2;
    optic.position.set(0, 0.54, 0.22);
    buggyLv2.add(optic);
    turretGroup.add(buggyLv2);
    lv2Parts.push(buggyLv2);

    // --- BUGGY LV3 VIP UPGRADE: Apex Missile Battery ---
    const buggyLv3 = new THREE.Group();
    buggyLv3.visible = false;
    // Twin shoulder-mounted 4-tube micro-missile pods with visible glowing warheads
    for (const sx of [-0.82, 0.82]) {
      const podBox = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.44, 0.92, 2, 0.06), mats.gunmetalMat);
      podBox.position.set(sx, 0.46, -0.12);
      podBox.castShadow = true;
      buggyLv3.add(podBox);

      const podTrim = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.09, 0.86, 2, 0.02), goldTrimMat);
      podTrim.position.set(sx, 0.68, -0.12);
      buggyLv3.add(podTrim);

      // 4 visible glowing rocket warheads per shoulder pod
      for (const ox of [-0.11, 0.11]) {
        for (const oy of [-0.09, 0.09]) {
          const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 8), fireGlowMat);
          warhead.rotation.x = Math.PI / 2;
          warhead.position.set(sx + ox, 0.46 + oy, 0.38);
          buggyLv3.add(warhead);
        }
      }
    }
    // Golden VIP Dorsal Crest + Rear Plasma Reactor Core
    const crest = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.24, 0.96, 2, 0.04), goldTrimMat);
    crest.position.set(0, 0.68, -0.18);
    buggyLv3.add(crest);
    const reactor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), cyanGlowMat);
    reactor.position.set(0, 0.42, -0.58);
    buggyLv3.add(reactor);
    turretGroup.add(buggyLv3);
    lv3Parts.push(buggyLv3);
  } else if (type === 'tank') {
    // 2. TITAN SIEGE DOZER — Armored Tracked Siege Tank + Hydraulic Dozer Blade
    frontZ = 2.75;
    shadowW = 4.65;
    shadowL = 5.65;

    // Dark lower armored hull
    const lowerHull = new THREE.Mesh(new RoundedBoxGeometry(2.35, 0.62, 4.15, 2, 0.08), mats.chassisMat);
    lowerHull.position.set(0, 0.68, -0.08);
    lowerHull.castShadow = true;
    lowerHull.receiveShadow = true;
    bodyGroup.add(lowerHull);

    // Painted hull with a sloped glacis
    const hull: BodyStation[] = [
      { z: -2.06, w: 1.02, y0: 0.86, y1: 1.34, n: 4, tuck: 0.12 },
      { z: -1.7, w: 1.18, y0: 0.82, y1: 1.5, n: 4.2, tuck: 0.18 },
      { z: 0.3, w: 1.2, y0: 0.82, y1: 1.52, n: 4.2, tuck: 0.2 },
      { z: 1.2, w: 1.16, y0: 0.82, y1: 1.44, n: 4, tuck: 0.22 },
      { z: 2.0, w: 1.0, y0: 0.72, y1: 1.02, n: 3.4, tuck: 0.2 },
    ];
    const upperHull = new THREE.Mesh(loftBody(hull), mats.bodyMat);
    upperHull.castShadow = true;
    upperHull.receiveShadow = true;
    bodyGroup.add(upperHull);
    bodyGroup.add(new THREE.Mesh(loftPanel(hull, 0.72, 0.55, 1.62), mats.decalMat));

    // Driver armored visor
    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.22, 0.24, 2, 0.04), mats.glassMat);
    visor.position.set(0, 1.24, 1.82);
    bodyGroup.add(visor);

    // Twin Track Pods (separated rubber belt + 4 road wheels with rims + thick armored mudguards)
    for (const side of [-1, 1]) {
      const tx = side * 1.42;

      // Track belt outer frame
      const belt = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.96, 4.28, 3, 0.34), mats.tireMat);
      belt.position.set(tx, 0.52, -0.05);
      belt.castShadow = true;
      belt.receiveShadow = true;
      bodyGroup.add(belt);
      wheelFootprints.push([tx, -0.05, 1.05, 4.4]);

      // 4 visible road wheels along track side (spin as car moves)
      for (const rz of [-1.42, -0.48, 0.46, 1.38]) {
        const roadWheel = createWheelAssembly(
          mats,
          { radius: 0.38, width: 0.78, rimRingMat: mats.accentMat, isFront: false },
          wheels,
          frontWheels
        );
        roadWheel.position.set(tx, 0.42, rz);
        bodyGroup.add(roadWheel);
      }

      // Thick armored top fender skirt over tracks
      const fenderTop = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.22, 4.46, 2, 0.05), mats.fenderMat);
      fenderTop.position.set(tx, 1.08, -0.05);
      fenderTop.castShadow = true;
      bodyGroup.add(fenderTop);

      const sideSkirt = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.42, 4.18, 2, 0.04), mats.fenderMat);
      sideSkirt.position.set(tx + side * 0.42, 0.88, -0.05);
      bodyGroup.add(sideSkirt);

      const trimStripe = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.1, 3.6, 2, 0.02), mats.accentMat);
      trimStripe.position.set(tx + side * 0.49, 0.95, -0.05);
      bodyGroup.add(trimStripe);

      // Rear exhaust stacks
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.56, 10), mats.gunmetalMat);
      stack.rotation.x = Math.PI / 2;
      stack.position.set(side * 0.72, 1.02, -2.18);
      bodyGroup.add(stack);
      exhaustPorts.push([side * 0.72, 1.02, -2.44]);

      // Front headlights
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.18, 12), mats.headlightMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(side * 1.28, 1.24, 1.98);
      bodyGroup.add(hl);
    }

    // Heavy Hydraulic Dozer Blade in front
    for (const sx of [-0.92, 0.92]) {
      const arm = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.22, 1.05, 2, 0.04), mats.gunmetalMat);
      arm.position.set(sx, 0.54, 2.08);
      bodyGroup.add(arm);

      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 8), mats.steelMat);
      piston.rotation.x = Math.PI / 2 - 0.38;
      piston.position.set(sx, 0.82, 2.16);
      bodyGroup.add(piston);
    }
    const bladeMain = new THREE.Mesh(new RoundedBoxGeometry(3.45, 0.88, 0.24, 2, 0.06), mats.gunmetalMat);
    bladeMain.position.set(0, 0.56, 2.58);
    bladeMain.rotation.x = -0.24;
    bladeMain.castShadow = true;
    bodyGroup.add(bladeMain);

    const bladeEdge = new THREE.Mesh(new RoundedBoxGeometry(3.52, 0.18, 0.28, 2, 0.04), mats.accentMat);
    bladeEdge.position.set(0, 0.18, 2.7);
    bodyGroup.add(bladeEdge);

    for (let t = -3; t <= 3; t++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 4), mats.steelMat);
      tooth.rotation.x = Math.PI / 2;
      tooth.position.set(t * 0.48, 0.16, 2.86);
      bodyGroup.add(tooth);
    }

    // Rotating Turret: Heavy Siege Mortar with cupola & reactive side pods
    turretGroup.position.set(0, 1.54, -0.18);
    const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.04, 0.22, 20), mats.chassisMat);
    turretGroup.add(turretRing);

    const turretBody = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.72, 1.92, 3, 0.14), mats.bodyMat);
    turretBody.position.set(0, 0.42, -0.06);
    turretBody.castShadow = true;
    turretGroup.add(turretBody);

    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.22, 14), mats.fenderMat);
    cupola.position.set(-0.32, 0.84, -0.26);
    turretGroup.add(cupola);

    // Side reactive armor / rocket pods
    for (const sx of [-1.02, 1.02]) {
      const pod = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.5, 1.12, 2, 0.05), mats.fenderMat);
      pod.position.set(sx, 0.42, -0.08);
      pod.castShadow = true;
      turretGroup.add(pod);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.85), mats.accentMat);
      stripe.position.set(sx + Math.sign(sx) * 0.15, 0.48, -0.08);
      turretGroup.add(stripe);
    }

    // Heavy Siege Mortar barrel + recoil mantle + muzzle brake
    const mantle = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.52, 0.52, 2, 0.08), mats.gunmetalMat);
    mantle.position.set(0, 0.42, 0.94);
    turretGroup.add(mantle);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.48, 16), mats.gunmetalMat);
    barrel.rotation.x = Math.PI / 2 - 0.1;
    barrel.position.set(0, 0.48, 1.66);
    barrel.castShadow = true;
    turretGroup.add(barrel);

    const muzzleRing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.32, 16), mats.steelMat);
    muzzleRing.rotation.x = Math.PI / 2 - 0.1;
    muzzleRing.position.set(0, 0.55, 2.38);
    turretGroup.add(muzzleRing);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.1, 14), mats.chassisMat);
    bore.rotation.x = Math.PI / 2 - 0.1;
    bore.position.set(0, 0.56, 2.52);
    turretGroup.add(bore);

    // --- TANK LV2 VIP UPGRADE: Tri-Barrel Siege Pod ---
    const tankLv2 = new THREE.Group();
    tankLv2.visible = false;
    // Twin secondary flanking heavy barrels + gold muzzle shroud
    for (const sx of [-0.34, 0.34]) {
      const subBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 1.42, 12), mats.steelMat);
      subBarrel.rotation.x = Math.PI / 2 - 0.08;
      subBarrel.position.set(sx, 0.38, 1.56);
      tankLv2.add(subBarrel);

      const subMuzzle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 8, 14), goldTrimMat);
      subMuzzle.position.set(sx, 0.44, 2.24);
      tankLv2.add(subMuzzle);
    }
    // Enlarged side rocket bays with visible glowing warheads
    for (const sx of [-1.22, 1.22]) {
      const rack = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.58, 1.26, 2, 0.06), mats.gunmetalMat);
      rack.position.set(sx, 0.48, -0.06);
      rack.castShadow = true;
      tankLv2.add(rack);

      const rackCap = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.09, 1.2, 2, 0.02), goldTrimMat);
      rackCap.position.set(sx, 0.78, -0.06);
      tankLv2.add(rackCap);

      for (const oy of [-0.13, 0.13]) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 8), fireGlowMat);
        tip.rotation.x = Math.PI / 2;
        tip.position.set(sx, 0.48 + oy, 0.64);
        tankLv2.add(tip);
      }
    }
    turretGroup.add(tankLv2);
    lv2Parts.push(tankLv2);

    // Heavy reinforced golden dozer fangs on front hull at Lv2+
    const tankBladeLv2 = new THREE.Group();
    tankBladeLv2.visible = false;
    for (const sx of [-1.45, -0.85, 0, 0.85, 1.45]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.62, 4), goldTrimMat);
      fang.rotation.x = Math.PI / 2;
      fang.position.set(sx, 0.34, 2.98);
      tankBladeLv2.add(fang);
    }
    bodyGroup.add(tankBladeLv2);
    lv2Parts.push(tankBladeLv2);

    // --- TANK LV3 VIP UPGRADE: Inferno Dreadnought ---
    const tankLv3 = new THREE.Group();
    tankLv3.visible = false;
    // Twin dorsal angled Inferno Mortar tubes + glowing heat vents
    for (const sx of [-0.52, 0.52]) {
      const mortarTube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.15, 14), mats.gunmetalMat);
      mortarTube.position.set(sx, 1.05, -0.42);
      mortarTube.rotation.x = 0.42;
      mortarTube.castShadow = true;
      tankLv3.add(mortarTube);

      const tubeRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 16), goldTrimMat);
      tubeRim.position.set(sx, 1.54, -0.18);
      tubeRim.rotation.x = Math.PI / 2 + 0.42;
      tankLv3.add(tubeRim);

      const tubeGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 12), fireGlowMat);
      tubeGlow.position.set(sx, 1.52, -0.19);
      tubeGlow.rotation.x = 0.42;
      tankLv3.add(tubeGlow);
    }
    // Glowing reactive inferno armor strips + golden dreadnought crown + rear furnace core
    for (const sx of [-0.94, 0.94]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 1.65), fireGlowMat);
      strip.position.set(sx, 0.64, -0.06);
      tankLv3.add(strip);
    }
    const furnace = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.42, 0.42, 2, 0.08), fireGlowMat);
    furnace.position.set(0, 0.54, -1.08);
    tankLv3.add(furnace);
    const goldCrown = new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.16, 0.48, 2, 0.04), goldTrimMat);
    goldCrown.position.set(0, 0.86, 0.55);
    tankLv3.add(goldCrown);
    turretGroup.add(tankLv3);
    lv3Parts.push(tankLv3);
  } else if (type === 'monster') {
    // 3. GOLIATH 4x4 BRAWLER — Lifted Armored 4x4 Monster Truck + Chassis-Mounted Mechanical Saw Ring
    frontZ = 2.48;
    shadowW = 4.6;
    shadowL = 5.45;

    // High-clearance dark ladder chassis + solid axles + coil-over shocks
    const frame = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.34, 4.1, 2, 0.06), mats.chassisMat);
    frame.position.set(0, 0.92, 0);
    frame.castShadow = true;
    bodyGroup.add(frame);

    for (const az of [1.38, -1.36]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.75, 10), mats.gunmetalMat);
      axle.rotation.z = Math.PI / 2;
      axle.position.set(0, 0.84, az);
      bodyGroup.add(axle);

      const diff = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), mats.chassisMat);
      diff.position.set(0, 0.84, az);
      bodyGroup.add(diff);

      for (const sx of [-0.88, 0.88]) {
        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.52, 8), mats.accentMat);
        shock.position.set(sx, 1.08, az);
        shock.rotation.z = sx > 0 ? 0.18 : -0.18;
        bodyGroup.add(shock);
      }
    }

    // Pickup shell: broad bonnet, waisted doors, square tail
    const shell: BodyStation[] = [
      { z: -2.12, w: 1.0, y0: 1.12, y1: 1.72, n: 4, tuck: 0.08 },
      { z: -1.9, w: 1.12, y0: 1.08, y1: 1.8, n: 4.2, tuck: 0.1 },
      { z: -0.8, w: 1.12, y0: 1.08, y1: 1.8, n: 4, tuck: 0.12 },
      { z: 0.4, w: 1.1, y0: 1.08, y1: 1.84, n: 3.8, tuck: 0.16 },
      { z: 1.4, w: 1.12, y0: 1.08, y1: 1.82, n: 3.8, tuck: 0.18 },
      { z: 2.0, w: 1.04, y0: 1.12, y1: 1.68, n: 3.6, tuck: 0.16 },
      { z: 2.2, w: 0.92, y0: 1.2, y1: 1.52, n: 3.2, tuck: 0.12 },
    ];
    const bodyTub = new THREE.Mesh(loftBody(shell), mats.bodyMat);
    bodyTub.castShadow = true;
    bodyTub.receiveShadow = true;
    bodyGroup.add(bodyTub);
    bodyGroup.add(new THREE.Mesh(loftPanel(shell, 0.62, 0.86, 1.98), mats.decalMat));

    const cabShape: BodyStation[] = [
      { z: -0.92, w: 0.8, y0: 1.6, y1: 2.3, n: 3.6, tuck: 0.2 },
      { z: -0.7, w: 0.9, y0: 1.6, y1: 2.5, n: 3.6, tuck: 0.22 },
      { z: 0.05, w: 0.92, y0: 1.6, y1: 2.54, n: 3.4, tuck: 0.24 },
      { z: 0.5, w: 0.88, y0: 1.6, y1: 2.32, n: 3.2, tuck: 0.24 },
      { z: 1.0, w: 0.78, y0: 1.58, y1: 1.84, n: 3, tuck: 0.2 },
    ];
    const cab = new THREE.Mesh(loftBody(cabShape), mats.glassMat);
    cab.castShadow = true;
    cab.receiveShadow = true;
    bodyGroup.add(cab);
    bodyGroup.add(new THREE.Mesh(loftPanel(cabShape, 0.58, -0.8, 0.26, 0.025), mats.bodyMat));

    // Heavy Roll-cage in pickup bed
    for (const sx of [-0.78, 0.78]) {
      const barUp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.88, 8), mats.gunmetalMat);
      barUp.position.set(sx, 2.1, -0.96);
      bodyGroup.add(barUp);

      const barRear = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.1, 8), mats.gunmetalMat);
      barRear.position.set(sx, 2.02, -1.42);
      barRear.rotation.x = 0.65;
      bodyGroup.add(barRear);
    }
    const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.66, 8), mats.gunmetalMat);
    crossBar.rotation.z = Math.PI / 2;
    crossBar.position.set(0, 2.5, -0.96);
    bodyGroup.add(crossBar);

    // Heavy Front Bullbar + Grille + Headlights
    const bullBar = new THREE.Mesh(new RoundedBoxGeometry(2.38, 0.42, 0.34, 2, 0.08), mats.gunmetalMat);
    bullBar.position.set(0, 1.24, 2.26);
    bullBar.castShadow = true;
    bodyGroup.add(bullBar);

    for (const sx of [-0.78, 0.78]) {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(0.17, 0.12, 0.08), mats.headlightMat);
      hl.position.set(sx * 0.86, 1.5, 2.13);
      bodyGroup.add(hl);

      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.45, 10), mats.steelMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx * 0.75, 1.05, -2.18);
      bodyGroup.add(pipe);
      exhaustPorts.push([sx * 0.75, 1.05, -2.4]);
    }

    // 4 Oversized Knobby Monster Tires + Thick Wheel Arches
    const mWheels: [number, number, boolean][] = [
      [-1.48, 1.38, true],
      [1.48, 1.38, true],
      [-1.48, -1.36, false],
      [1.48, -1.36, false],
    ];
    for (const [wx, wz, isFront] of mWheels) {
      const wheel = createWheelAssembly(
        mats,
        { radius: 0.84, width: 0.72, knobby: true, rimRingMat: mats.accentMat, isFront },
        wheels,
        frontWheels
      );
      wheel.position.set(wx, 0.86, wz);
      bodyGroup.add(wheel);
      wheelFootprints.push([wx, wz, 1.25, 2.15]);

      const arch = createFenderArch(mats, 0.97, 0.06, 0.9, mats.bodyMat);
      arch.position.set(wx * 0.86, 0.98, wz);
      bodyGroup.add(arch);
    }

    // Mechanical Chassis-Mounted Saw Ring (connected to chassis via 4 sturdy steel outrigger arms!)
    const mountHub = new THREE.Group();
    mountHub.position.set(0, 0.92, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const strut = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.18, 2.85, 2, 0.04), mats.gunmetalMat);
      strut.position.set(Math.cos(a) * 1.55, 0, Math.sin(a) * 1.55);
      strut.rotation.y = Math.PI / 2 - a;
      strut.castShadow = true;
      mountHub.add(strut);

      const clamp = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.3, 0.36, 2, 0.05), mats.fenderMat);
      clamp.position.set(Math.cos(a) * 2.95, 0, Math.sin(a) * 2.95);
      clamp.rotation.y = -a;
      mountHub.add(clamp);
    }
    const stationaryBearing = new THREE.Mesh(new THREE.TorusGeometry(2.96, 0.13, 10, 40), mats.chassisMat);
    stationaryBearing.rotation.x = Math.PI / 2;
    mountHub.add(stationaryBearing);
    bodyGroup.add(mountHub);

    // Spinning Saw Blade Track mounted on the bearing ring
    sawRing = new THREE.Group();
    sawRing.position.set(0, 0.92, 0);

    const bladeTrack = new THREE.Mesh(new THREE.TorusGeometry(3.16, 0.1, 8, 40), mats.gunmetalMat);
    bladeTrack.rotation.x = Math.PI / 2;
    sawRing.add(bladeTrack);

    // Subtle non-blooming energy accent line
    const conductorRing = new THREE.Mesh(new THREE.TorusGeometry(3.08, 0.04, 6, 36), mats.weaponAccentMat);
    conductorRing.rotation.x = Math.PI / 2;
    sawRing.add(conductorRing);

    const toothGeo = new THREE.ConeGeometry(0.26, 0.66, 4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, mats.steelMat);
      tooth.position.set(Math.cos(a) * 3.4, 0, Math.sin(a) * 3.4);
      tooth.rotation.z = -Math.PI / 2;
      tooth.rotation.y = -a + 0.25;
      sawRing.add(tooth);
    }
    bodyGroup.add(sawRing);

    // --- MONSTER LV2 VIP UPGRADE: Overclocked Dual-Saw ---
    dualSawRing = new THREE.Group();
    dualSawRing.position.set(0, 1.18, 0);
    dualSawRing.visible = false;
    const innerGlowTrack = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.08, 8, 36), cyanGlowMat);
    innerGlowTrack.rotation.x = Math.PI / 2;
    dualSawRing.add(innerGlowTrack);
    const goldBearing = new THREE.Mesh(new THREE.TorusGeometry(2.68, 0.09, 8, 36), goldTrimMat);
    goldBearing.rotation.x = Math.PI / 2;
    dualSawRing.add(goldBearing);
    const subToothGeo = new THREE.ConeGeometry(0.2, 0.52, 4);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const t = new THREE.Mesh(subToothGeo, cyanGlowMat);
      t.position.set(Math.cos(a) * 3.12, 0, Math.sin(a) * 3.12);
      t.rotation.z = -Math.PI / 2;
      t.rotation.y = -a - 0.3;
      dualSawRing.add(t);
    }
    bodyGroup.add(dualSawRing);
    lv2Parts.push(dualSawRing);

    // 4 Glowing arc-discharge pylons on outriggers (Lv2+)
    const monsterPylonsLv2 = new THREE.Group();
    monsterPylonsLv2.visible = false;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const px = Math.cos(a) * 2.95;
      const pz = Math.sin(a) * 2.95;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.72, 8), goldTrimMat);
      spire.position.set(px, 1.32, pz);
      monsterPylonsLv2.add(spire);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), cyanGlowMat);
      orb.position.set(px, 1.72, pz);
      monsterPylonsLv2.add(orb);
    }
    bodyGroup.add(monsterPylonsLv2);
    lv2Parts.push(monsterPylonsLv2);

    // Roof sensor / magnetic pull emitter pod inside turretGroup
    turretGroup.position.set(0, 2.52, -0.02);
    const magBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.18, 16), mats.gunmetalMat);
    turretGroup.add(magBase);
    const magCore = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.28, 12), mats.steelMat);
    magCore.position.y = 0.2;
    turretGroup.add(magCore);
    const magRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 18), mats.weaponAccentMat);
    magRing.rotation.x = Math.PI / 2;
    magRing.position.y = 0.24;
    turretGroup.add(magRing);

    // --- MONSTER LV3 VIP UPGRADE: Vortex Gravity Tesla Coil ---
    const monsterLv3 = new THREE.Group();
    monsterLv3.visible = false;
    const coilMast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 1.05, 14), goldTrimMat);
    coilMast.position.y = 0.62;
    monsterLv3.add(coilMast);
    const plasmaSphere = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), cyanGlowMat);
    plasmaSphere.position.y = 1.24;
    monsterLv3.add(plasmaSphere);

    // 3 spinning gyroscopic gravity rings around the plasma core
    for (let r = 0; r < 3; r++) {
      const gRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.56 + r * 0.18, 0.055, 8, 24),
        r === 1 ? goldTrimMat : cyanGlowMat
      );
      gRing.position.y = 1.24;
      gRing.rotation.set(r * 0.8, r * 1.1, 0);
      monsterLv3.add(gRing);
      teslaRings.push(gRing);
    }
    turretGroup.add(monsterLv3);
    lv3Parts.push(monsterLv3);
  } else {
    // 4. HYPER-F1 CYBER — Open-Wheel Futuristic Formula Combat Racer
    frontZ = 2.58;
    shadowW = 4.15;
    shadowL = 5.45;

    // Ultra-low dark carbon floor tray
    const floor = new THREE.Mesh(new RoundedBoxGeometry(2.05, 0.18, 4.42, 2, 0.05), mats.chassisMat);
    floor.position.set(0, 0.24, -0.05);
    floor.castShadow = true;
    floor.receiveShadow = true;
    bodyGroup.add(floor);

    // Needle nose flowing into the cockpit and a tapering engine cover
    const tub: BodyStation[] = [
      { z: -2.15, w: 0.26, y0: 0.42, y1: 0.78, n: 2.6, tuck: 0.2 },
      { z: -1.4, w: 0.46, y0: 0.34, y1: 0.98, n: 2.7, tuck: 0.34 },
      { z: -0.5, w: 0.62, y0: 0.3, y1: 1.02, n: 2.9, tuck: 0.34 },
      { z: 0.5, w: 0.58, y0: 0.32, y1: 0.92, n: 2.9, tuck: 0.3 },
      { z: 1.3, w: 0.42, y0: 0.36, y1: 0.78, n: 2.7, tuck: 0.26 },
      { z: 2.1, w: 0.28, y0: 0.34, y1: 0.58, n: 2.5, tuck: 0.2 },
      { z: 2.62, w: 0.14, y0: 0.34, y1: 0.46, n: 2.2, tuck: 0.1 },
    ];
    const fuselage = new THREE.Mesh(loftBody(tub), mats.bodyMat);
    fuselage.castShadow = true;
    fuselage.receiveShadow = true;
    bodyGroup.add(fuselage);
    bodyGroup.add(new THREE.Mesh(loftPanel(tub, 0.27, 0.95, 1.65), mats.decalMat));

    // Multi-element front F1 aero wing
    const frontWing = new THREE.Mesh(new RoundedBoxGeometry(2.58, 0.12, 0.58, 2, 0.03), mats.fenderMat);
    frontWing.position.set(0, 0.26, 2.38);
    frontWing.castShadow = true;
    bodyGroup.add(frontWing);

    const frontFlap = new THREE.Mesh(new RoundedBoxGeometry(2.42, 0.08, 0.24, 2, 0.02), mats.accentMat);
    frontFlap.position.set(0, 0.36, 2.24);
    frontFlap.rotation.x = 0.24;
    bodyGroup.add(frontFlap);

    for (const sx of [-1.28, 1.28]) {
      const endp = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.32, 0.64, 2, 0.02), mats.bodyMat);
      endp.position.set(sx, 0.36, 2.36);
      bodyGroup.add(endp);
    }

    // Sculpted sidepods with cooling vents
    for (const sx of [-0.94, 0.94]) {
      const pod = new THREE.Mesh(
        loftBody([
          { z: -1.5, w: 0.12, y0: 0.32, y1: 0.5, n: 2.4 },
          { z: -0.9, w: 0.3, y0: 0.3, y1: 0.7, n: 2.8 },
          { z: 0, w: 0.4, y0: 0.3, y1: 0.84, n: 3 },
          { z: 0.7, w: 0.38, y0: 0.32, y1: 0.84, n: 3.2 },
          { z: 0.84, w: 0.34, y0: 0.36, y1: 0.8, n: 3.2 },
        ]),
        mats.bodyMat
      );
      pod.position.set(sx * 0.88, 0, 0);
      pod.castShadow = true;
      bodyGroup.add(pod);

      const intake = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.06, 2, 0.02), mats.chassisMat);
      intake.position.set(sx * 0.88, 0.58, 0.84);
      bodyGroup.add(intake);

      const accent = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.07, 1.2, 2, 0.02), mats.accentMat);
      accent.position.set(sx + Math.sign(sx) * 0.27, 0.5, 0.05);
      bodyGroup.add(accent);
    }

    // Canopy bubble and a shark-fin airbox behind it
    const cockpit = new THREE.Mesh(loftBody([
        { z: -0.45, w: 0.3, y0: 0.8, y1: 1.24, n: 2.4, tuck: 0.3 },
        { z: 0.05, w: 0.38, y0: 0.76, y1: 1.26, n: 2.4, tuck: 0.34 },
        { z: 0.5, w: 0.34, y0: 0.74, y1: 1.08, n: 2.3, tuck: 0.3 },
        { z: 0.95, w: 0.16, y0: 0.72, y1: 0.86, n: 2.2, tuck: 0.2 },
      ]), mats.glassMat);
    cockpit.castShadow = true;
    cockpit.receiveShadow = true;
    bodyGroup.add(cockpit);
    const airbox = new THREE.Mesh(loftBody([
        { z: -2.05, w: 0.05, y0: 0.66, y1: 0.86, n: 2.4 },
        { z: -1.3, w: 0.15, y0: 0.8, y1: 1.2, n: 2.5, tuck: 0.4 },
        { z: -0.7, w: 0.26, y0: 0.8, y1: 1.44, n: 2.6, tuck: 0.4 },
        { z: -0.4, w: 0.25, y0: 0.9, y1: 1.44, n: 2.8, tuck: 0.3 },
      ]), mats.bodyMat);
    airbox.castShadow = true;
    airbox.receiveShadow = true;
    bodyGroup.add(airbox);

    // Tall F1 Rear Aero Wing
    for (const sx of [-0.52, 0.52]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.68, 0.4), mats.gunmetalMat);
      strut.position.set(sx, 1.06, -2.02);
      strut.rotation.x = -0.18;
      bodyGroup.add(strut);
    }
    const rearWing = new THREE.Mesh(new RoundedBoxGeometry(2.34, 0.12, 0.56, 2, 0.03), mats.accentMat);
    rearWing.position.set(0, 1.44, -2.1);
    rearWing.rotation.x = 0.16;
    rearWing.castShadow = true;
    bodyGroup.add(rearWing);
    for (const sx of [-1.18, 1.18]) {
      const endp = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.56, 0.68, 2, 0.02), mats.fenderMat);
      endp.position.set(sx, 1.32, -2.1);
      bodyGroup.add(endp);
    }

    // Central twin cyber exhaust thruster
    for (const sx of [-0.34, 0.34]) {
      const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.4, 12), mats.steelMat);
      thruster.rotation.x = Math.PI / 2;
      thruster.position.set(sx, 0.52, -2.26);
      bodyGroup.add(thruster);
      exhaustPorts.push([sx, 0.52, -2.44]);
    }

    // Double-wishbone suspension arms + 4 Wide Open-Wheel Slicks + Aero Fender Blades
    const f1Wheels: [number, number, number, number, boolean][] = [
      [-1.34, 0.52, 1.44, 0.52, true],
      [1.34, 0.52, 1.44, 0.52, true],
      [-1.38, 0.6, -1.34, 0.6, false],
      [1.38, 0.6, -1.34, 0.6, false],
    ];
    for (const [wx, wy, wz, wr, isFront] of f1Wheels) {
      const wWidth = isFront ? 0.46 : 0.6;
      const wheel = createWheelAssembly(
        mats,
        { radius: wr, width: wWidth, rimRingMat: mats.accentMat, isFront },
        wheels,
        frontWheels
      );
      wheel.position.set(wx, wy, wz);
      bodyGroup.add(wheel);
      wheelFootprints.push([wx, wz, wWidth * 1.85, wr * 2.4]);

      // Wishbone suspension arms linking chassis to wheel hub
      const armLen = Math.abs(wx) - 0.5;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.08, 0.16), mats.gunmetalMat);
      arm.position.set(Math.sign(wx) * (0.5 + armLen * 0.5), wy, wz);
      bodyGroup.add(arm);

      // Sleek aero wheel fender blade
      const blade = createFenderArch(mats, wr + 0.12, 0.045, wWidth + 0.06);
      blade.position.set(wx * 0.97, wy + 0.02, wz);
      bodyGroup.add(blade);
    }

    // Rotating Turret: Dorsal Pulse Railgun with twin parallel accelerator rails & heat-sink fins
    turretGroup.position.set(0, 1.38, -0.58);
    const rBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.16, 16), mats.chassisMat);
    turretGroup.add(rBase);

    const breech = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.34, 0.96, 2, 0.06), mats.gunmetalMat);
    breech.position.set(0, 0.24, -0.04);
    breech.castShadow = true;
    turretGroup.add(breech);

    // Twin electromagnetic rails
    for (const sx of [-0.17, 0.17]) {
      const rail = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.16, 1.72, 2, 0.02), mats.steelMat);
      rail.position.set(sx, 0.24, 1.12);
      rail.castShadow = true;
      turretGroup.add(rail);
    }

    // Central non-blooming energy rail core + cooling fins
    const railCore = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 1.56), mats.weaponAccentMat);
    railCore.position.set(0, 0.24, 1.06);
    turretGroup.add(railCore);

    for (const fz of [0.68, 1.02, 1.36, 1.7]) {
      const collar = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.24, 0.08, 2, 0.02), mats.gunmetalMat);
      collar.position.set(0, 0.24, fz);
      turretGroup.add(collar);
    }

    // --- RC LV2 VIP UPGRADE: Twin-Coil Railgun + Rear Mine Dispenser ---
    const rcLv2 = new THREE.Group();
    rcLv2.visible = false;
    // Extended magnetic rails + 4 glowing violet-cyan accelerator coils
    for (const sx of [-0.19, 0.19]) {
      const extRail = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.14, 0.72, 2, 0.02), goldTrimMat);
      extRail.position.set(sx, 0.24, 2.25);
      rcLv2.add(extRail);
    }
    for (const cz of [0.76, 1.18, 1.6, 2.02]) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 8, 18), violetGlowMat);
      coil.position.set(0, 0.24, cz);
      rcLv2.add(coil);
    }
    const breechFin = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.14, 0.78, 2, 0.03), goldTrimMat);
    breechFin.position.set(0, 0.44, -0.06);
    rcLv2.add(breechFin);
    turretGroup.add(rcLv2);
    lv2Parts.push(rcLv2);

    // Rear mine dispenser pod with glowing red beacons
    const rcMinePod = new THREE.Group();
    rcMinePod.visible = false;
    const podBody = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.28, 0.44, 2, 0.05), mats.gunmetalMat);
    podBody.position.set(0, 0.84, -2.06);
    rcMinePod.add(podBody);
    for (const sx of [-0.28, 0, 0.28]) {
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), fireGlowMat);
      led.position.set(sx, 0.86, -2.3);
      rcMinePod.add(led);
    }
    bodyGroup.add(rcMinePod);
    lv2Parts.push(rcMinePod);

    // --- RC LV3 VIP UPGRADE: Hyper-Arc Accelerator ---
    const rcLv3 = new THREE.Group();
    rcLv3.visible = false;
    // Swept V-shaped glowing plasma accelerator wings flanking turret
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.09, 1.25, 2, 0.03), mats.gunmetalMat);
      wing.position.set(sx * 0.68, 0.36, 0.24);
      wing.rotation.z = sx * 0.38;
      wing.rotation.y = sx * -0.18;
      wing.castShadow = true;
      rcLv3.add(wing);

      const plasmaBlade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 1.22), cyanGlowMat);
      plasmaBlade.position.set(sx * 0.96, 0.46, 0.26);
      plasmaBlade.rotation.z = sx * 0.38;
      plasmaBlade.rotation.y = sx * -0.18;
      rcLv3.add(plasmaBlade);

      const goldTip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.96), goldTrimMat);
      goldTip.position.set(sx * 0.46, 0.28, 0.2);
      goldTip.rotation.z = sx * 0.38;
      rcLv3.add(goldTip);
    }
    // Rotating dorsal hyper-capacitor ring
    rcGyroRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 22), cyanGlowMat);
    rcGyroRing.position.set(0, 0.56, -0.12);
    rcLv3.add(rcGyroRing);
    const hyperCore = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), violetGlowMat);
    hyperCore.position.set(0, 0.56, -0.12);
    rcLv3.add(hyperCore);
    turretGroup.add(rcLv3);
    lv3Parts.push(rcLv3);
  }

  mergeStatic(bodyGroup, [
    turretGroup, sawRing, dualSawRing, rcGyroRing, ...wheels, ...frontWheels, ...teslaRings, ...lv2Parts, ...lv3Parts,
  ]);

  // Collect all painted/chassis meshes for clean white hit-flash
  const flashMeshes: THREE.Mesh[] = [];
  const origMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const flashMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  bodyGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      flashMeshes.push(m);
      origMaterials.set(m, m.material);
    }
  });

  // Nitro Flames anchored directly to each vehicle's exhaust ports (AdditiveBlending VFX)
  const addFlame = (x: number, y: number, z: number) => {
    const flameGroup = new THREE.Group();
    flameGroup.position.set(x, y, z);
    flameGroup.visible = false;

    flameGroup.add(new THREE.Mesh(flameGeo, flameMat));

    bodyGroup.add(flameGroup);
    flames.push(flameGroup as unknown as THREE.Mesh);
  };
  for (const [ex, ey, ez] of exhaustPorts) {
    addFlame(ex, ey, ez);
  }

  // Optional Upgrade: Ram Spikes Bumper (anchored to frontZ)
  const spikeBumper = new THREE.Group();
  spikeBumper.visible = false;
  const bar = new THREE.Mesh(new RoundedBoxGeometry(2.35, 0.26, 0.26, 2, 0.06), mats.gunmetalMat);
  bar.position.set(0, 0.56, frontZ + 0.12);
  spikeBumper.add(bar);
  for (const sx of [-0.88, -0.3, 0.3, 0.88]) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.64, 8), mats.steelMat);
    sp.rotation.x = Math.PI / 2;
    sp.position.set(sx, 0.56, frontZ + 0.46);
    spikeBumper.add(sp);
  }
  mergeStatic(spikeBumper);
  bodyGroup.add(spikeBumper);

  // Energy Shield Dome (AdditiveBlending shader VFX)
  const shieldUniforms = {
    uColor: { value: new THREE.Color('#38bdf8') },
    uTime: { value: 0 },
    uOpacity: { value: 0.85 },
  };
  const shieldSphere = new THREE.Mesh(
    new THREE.SphereGeometry(3.25, 32, 22),
    new THREE.ShaderMaterial({
      uniforms: shieldUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;

        float hexGrid(vec2 p) {
          p *= 4.2;
          vec2 r = vec2(1.0, 1.7320508);
          vec2 h = r * 0.5;
          vec2 a = mod(p, r) - h;
          vec2 b = mod(p - h, r) - h;
          vec2 gv = dot(a, a) < dot(b, b) ? a : b;
          float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
          return smoothstep(0.41, 0.49, d);
        }

        void main() {
          float fresnel = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 2.1);
          vec2 uv = vec2(atan(vLocalPos.x, vLocalPos.z) * 1.4, vLocalPos.y * 0.85);
          float hex = hexGrid(uv);
          float groundRim = smoothstep(-0.3, -1.15, vLocalPos.y) * 0.65;
          float shimmer = 0.85 + 0.15 * sin(vLocalPos.y * 7.0 - uTime * 6.0);
          float alpha = (fresnel * 0.78 + hex * (0.14 + fresnel * 0.35) + groundRim) * shimmer * uOpacity;
          gl_FragColor = vec4(uColor * (1.05 + fresnel * 0.55), clamp(alpha, 0.0, 0.92));
        }
      `,
    })
  );
  shieldSphere.position.y = 1.2;
  shieldSphere.visible = false;
  root.add(shieldSphere);

  // Grounded Multi-Layer Contact Shadow (wide ambient penumbra + dark underbody AO + tire footprints)
  const blobShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowW * 1.18, shadowL * 1.16),
    new THREE.MeshBasicMaterial({
      map: getBlobTex(),
      color: '#040810',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  blobShadow.rotation.x = -Math.PI / 2;
  blobShadow.position.y = 0.025;

  const coreShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowW * 0.78, shadowL * 0.82),
    new THREE.MeshBasicMaterial({
      map: getBlobTex(),
      color: '#000000',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    })
  );
  coreShadow.position.z = 0.004;
  blobShadow.add(coreShadow);

  const tMat = new THREE.MeshBasicMaterial({
    map: getBlobTex(),
    color: '#000000',
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const tireShadows = new THREE.Group();
  for (const [fx, fz, fw, fl] of wheelFootprints) {
    const tMesh = new THREE.Mesh(new THREE.PlaneGeometry(fw, fl), tMat);
    // In blobShadow local space (rotated -PI/2 around X): local +Y maps to world -Z
    tMesh.position.set(fx, -fz, 0.008);
    tireShadows.add(tMesh);
  }
  mergeStatic(tireShadows);
  blobShadow.add(tireShadows);
  root.add(blobShadow);

  const setHitFlash = (flashing: boolean) => {
    for (const m of flashMeshes) {
      m.material = flashing ? flashMat : origMaterials.get(m)!;
    }
  };

  const setShield = (mode: 'none' | 'spawn' | 'reflect', elapsed: number) => {
    if (mode === 'none') {
      shieldSphere.visible = false;
      return;
    }
    shieldSphere.visible = true;
    shieldUniforms.uTime.value = elapsed;
    if (mode === 'spawn') {
      shieldUniforms.uColor.value.set('#f59e0b');
      shieldUniforms.uOpacity.value = 0.48 + 0.25 * Math.sin(elapsed * 18);
    } else {
      shieldUniforms.uColor.value.set('#38bdf8');
      shieldUniforms.uOpacity.value = 0.78 + 0.14 * Math.sin(elapsed * 10);
    }
  };

  const setWeaponLevel = (level: number) => {
    currentWeaponLevel = Math.max(1, Math.min(3, level));
    for (const p of lv2Parts) p.visible = currentWeaponLevel >= 2;
    for (const p of lv3Parts) p.visible = currentWeaponLevel >= 3;
    if (sawRing) {
      const s = currentWeaponLevel >= 2 ? 1.26 : 1.0;
      sawRing.scale.set(s, 1, s);
    }
  };

  const updateVisuals = (
    dt: number,
    elapsed: number,
    speed: number,
    steerInput: number,
    nitroActive: boolean,
    carHeight: number
  ) => {
    const driveBounce = speed > 2 ? Math.sin(elapsed * 22) * 0.03 * Math.min(1, speed / 20) : 0;
    bodyGroup.position.y = carHeight + Math.max(0, driveBounce);

    const targetRoll = -steerInput * Math.min(1, speed / 22) * 0.11;
    const targetPitch = nitroActive ? -0.065 : 0;
    bodyGroup.rotation.z = THREE.MathUtils.lerp(bodyGroup.rotation.z, targetRoll, dt * 10);
    bodyGroup.rotation.x = THREE.MathUtils.lerp(bodyGroup.rotation.x, targetPitch, dt * 8);

    // Spin all wheels proportionally to speed & steer front wheels
    const wheelSpinDelta = speed * dt * 1.45;
    for (const w of wheels) {
      w.rotation.x += wheelSpinDelta;
    }
    const targetSteer = -steerInput * 0.42;
    for (const fw of frontWheels) {
      fw.rotation.y = THREE.MathUtils.lerp(fw.rotation.y, targetSteer, dt * 14);
    }

    for (const f of flames) {
      f.visible = nitroActive;
      if (nitroActive) {
        flameMat.uniforms.uTime.value = elapsed;
        f.scale.set(1, 1, 0.85 + Math.random() * 0.35);
      }
    }

    if (sawRing) {
      sawRing.rotation.y += dt * (currentWeaponLevel >= 2 ? 13.5 : 9.5);
    }
    if (dualSawRing && dualSawRing.visible) {
      dualSawRing.rotation.y -= dt * 15.0;
    }
    if (teslaRings.length > 0 && currentWeaponLevel >= 3) {
      teslaRings[0].rotation.x += dt * 4.2;
      teslaRings[0].rotation.y += dt * 2.5;
      teslaRings[1].rotation.y -= dt * 5.0;
      teslaRings[1].rotation.z += dt * 3.1;
      teslaRings[2].rotation.z -= dt * 4.5;
      teslaRings[2].rotation.x += dt * 2.8;
    }
    if (rcGyroRing && currentWeaponLevel >= 3) {
      rcGyroRing.rotation.y += dt * 5.5;
      rcGyroRing.rotation.x += dt * 2.4;
    }
    if (currentWeaponLevel >= 2) {
      const glowPulse = 1.25 + 0.35 * Math.sin(elapsed * 7.5);
      for (const pm of pulseMats) {
        pm.emissiveIntensity = glowPulse;
      }
    }

    // Keep contact shadow aligned with car heading and attenuate cleanly with jump height
    blobShadow.rotation.z = bodyGroup.rotation.y;
    blobShadow.position.y = 0.025;
    const heightScale = Math.max(0.45, 1 - carHeight * 0.065);
    blobShadow.scale.setScalar(heightScale);
    (blobShadow.material as THREE.MeshBasicMaterial).opacity = 0.78 * heightScale;
    (coreShadow.material as THREE.MeshBasicMaterial).opacity = 0.86 * heightScale;
    tMat.opacity = 0.78 * heightScale;
  };

  return {
    root,
    bodyGroup,
    turretGroup,
    wheels,
    frontWheels,
    flames,
    sawRing,
    spikeBumper,
    shieldSphere,
    blobShadow,
    setHitFlash,
    setShield,
    setWeaponLevel,
    updateVisuals,
  };
}
