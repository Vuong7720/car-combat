import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CarTypeId } from '../config/constants';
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
    roughness: 0.34,
    metalness: 0.22,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.72,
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

  // Main rubber tire carcass
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spin.add(tire);

  // Sidewall bevel shoulders (outer & inner)
  const shoulderGeo = new THREE.TorusGeometry(radius * 0.82, Math.min(width * 0.16, radius * 0.18), 8, 22);
  shoulderGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, mats.tireMat);
    sh.position.x = side * (width * 0.42);
    spin.add(sh);
  }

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

  // Recessed dark brake drum inside rim
  const drumGeo = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width + 0.02, 16);
  drumGeo.rotateZ(Math.PI / 2);
  const drum = new THREE.Mesh(drumGeo, mats.chassisMat);
  spin.add(drum);

  // Outer alloy rim lip & 5-spoke star
  const rimOuterR = radius * 0.58;
  const rimLipGeo = new THREE.TorusGeometry(rimOuterR, radius * 0.075, 8, 20);
  rimLipGeo.rotateY(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(0.06, rimOuterR * 1.85, radius * 0.14);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.09, 10);
  hubGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(rimLipGeo, rimRingMat ?? mats.rimMat);
    lip.position.x = side * (width * 0.46);
    spin.add(lip);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, mats.rimMat);
      spoke.position.x = side * (width * 0.43);
      spoke.rotation.x = (s / 5) * Math.PI;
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

/**
 * Thick sculptural fender arch + dark inner wheel-well housing.
 */
function createFenderArch(
  mats: SharedCarMaterials,
  archRadius: number,
  tubeRadius: number,
  width: number
): THREE.Group {
  const g = new THREE.Group();

  // Outer flared arch lip
  const archGeo = new THREE.TorusGeometry(archRadius, tubeRadius, 8, 18, Math.PI * 1.06);
  archGeo.rotateY(Math.PI / 2);
  const arch = new THREE.Mesh(archGeo, mats.fenderMat);
  arch.rotation.x = -0.03 * Math.PI;
  arch.scale.set(width / (tubeRadius * 2), 1, 1);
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
  const linerMat = mats.chassisMat.clone();
  linerMat.side = THREE.DoubleSide;
  const liner = new THREE.Mesh(linerGeo, linerMat);
  g.add(liner);

  return g;
}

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

    // Sculpted lower body tub
    const lowerBody = new THREE.Mesh(new RoundedBoxGeometry(2.18, 0.62, 4.18, 3, 0.14), mats.bodyMat);
    lowerBody.position.set(0, 0.76, 0.02);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    bodyGroup.add(lowerBody);

    // Sloped hood with racing decal & number badge
    const hood = new THREE.Mesh(new RoundedBoxGeometry(1.68, 0.22, 1.52, 2, 0.07), mats.decalMat);
    hood.position.set(0, 1.06, 1.18);
    hood.rotation.x = 0.1;
    hood.castShadow = true;
    bodyGroup.add(hood);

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

    // Compact armored cockpit canopy + tinted windshield
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.74, 0.62, 1.85, 3, 0.18), mats.bodyMat);
    cabin.position.set(0, 1.32, -0.22);
    cabin.castShadow = true;
    bodyGroup.add(cabin);

    const windshield = new THREE.Mesh(new RoundedBoxGeometry(1.62, 0.44, 1.56, 2, 0.12), mats.glassMat);
    windshield.position.set(0, 1.34, -0.16);
    bodyGroup.add(windshield);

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
      const hl = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.16, 0.12, 2, 0.03), mats.headlightMat);
      hl.position.set(sx, 0.82, 2.1);
      bodyGroup.add(hl);

      const tl = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.16, 0.1, 2, 0.03), mats.taillightMat);
      tl.position.set(sx, 0.86, -2.08);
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

      const arch = createFenderArch(mats, wr + 0.16, 0.13, wWidth + 0.18);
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

    // Painted sloped upper glacis & deck
    const upperHull = new THREE.Mesh(new RoundedBoxGeometry(2.42, 0.66, 3.85, 3, 0.12), mats.bodyMat);
    upperHull.position.set(0, 1.16, -0.1);
    upperHull.castShadow = true;
    upperHull.receiveShadow = true;
    bodyGroup.add(upperHull);

    const deckPlate = new THREE.Mesh(new RoundedBoxGeometry(1.72, 0.16, 1.48, 2, 0.04), mats.decalMat);
    deckPlate.position.set(0, 1.46, 0.95);
    deckPlate.rotation.x = 0.14;
    bodyGroup.add(deckPlate);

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

    // Rugged 4x4 Pickup Body & Bed
    const bodyTub = new THREE.Mesh(new RoundedBoxGeometry(2.26, 0.72, 4.18, 3, 0.14), mats.bodyMat);
    bodyTub.position.set(0, 1.42, 0.02);
    bodyTub.castShadow = true;
    bodyTub.receiveShadow = true;
    bodyGroup.add(bodyTub);

    const hood = new THREE.Mesh(new RoundedBoxGeometry(1.82, 0.18, 1.38, 2, 0.05), mats.decalMat);
    hood.position.set(0, 1.78, 1.24);
    bodyGroup.add(hood);

    const scoop = new THREE.Mesh(new RoundedBoxGeometry(0.76, 0.24, 0.84, 2, 0.06), mats.fenderMat);
    scoop.position.set(0, 1.92, 1.18);
    scoop.castShadow = true;
    bodyGroup.add(scoop);

    // Armored Pickup Cab
    const cab = new THREE.Mesh(new RoundedBoxGeometry(1.96, 0.76, 1.54, 3, 0.14), mats.bodyMat);
    cab.position.set(0, 2.12, -0.02);
    cab.castShadow = true;
    bodyGroup.add(cab);

    const cabGlass = new THREE.Mesh(new RoundedBoxGeometry(1.86, 0.52, 1.32, 2, 0.08), mats.glassMat);
    cabGlass.position.set(0, 2.14, 0.04);
    bodyGroup.add(cabGlass);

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
      const hl = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.22, 0.12, 2, 0.03), mats.headlightMat);
      hl.position.set(sx, 1.54, 2.1);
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

      const arch = createFenderArch(mats, 1.02, 0.16, 0.82);
      arch.position.set(wx * 0.84, 1.12, wz);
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

    // Narrow aerodynamic monocoque nose & fuselage
    const fuselage = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.52, 4.35, 3, 0.16), mats.bodyMat);
    fuselage.position.set(0, 0.62, 0.08);
    fuselage.castShadow = true;
    fuselage.receiveShadow = true;
    bodyGroup.add(fuselage);

    const noseCone = new THREE.Mesh(new RoundedBoxGeometry(0.76, 0.34, 1.35, 2, 0.1), mats.decalMat);
    noseCone.position.set(0, 0.52, 1.98);
    noseCone.rotation.x = 0.12;
    noseCone.castShadow = true;
    bodyGroup.add(noseCone);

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
      const pod = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.46, 2.12, 3, 0.12), mats.bodyMat);
      pod.position.set(sx, 0.58, -0.18);
      pod.castShadow = true;
      bodyGroup.add(pod);

      const intake = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.32, 0.2, 2, 0.04), mats.chassisMat);
      intake.position.set(sx, 0.6, 0.84);
      bodyGroup.add(intake);

      const accent = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.1, 1.8, 2, 0.02), mats.accentMat);
      accent.position.set(sx + Math.sign(sx) * 0.36, 0.66, -0.18);
      bodyGroup.add(accent);
    }

    // Tinted cyber cockpit canopy + halo intake roll hoop
    const cockpit = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.44, 1.56, 3, 0.16), mats.glassMat);
    cockpit.position.set(0, 0.96, 0.08);
    bodyGroup.add(cockpit);

    const airbox = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.56, 1.38, 2, 0.1), mats.bodyMat);
    airbox.position.set(0, 1.06, -0.82);
    airbox.castShadow = true;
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
      const blade = createFenderArch(mats, wr + 0.11, 0.09, wWidth + 0.1);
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
  }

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

    const outerMat = new THREE.MeshBasicMaterial({
      color: '#00f5d4',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 2.1, 12), outerMat);
    outerCone.rotation.x = -Math.PI / 2;
    outerCone.position.z = -1.05;
    flameGroup.add(outerCone);

    const coreMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.3, 10), coreMat);
    innerCone.rotation.x = -Math.PI / 2;
    innerCone.position.z = -0.65;
    flameGroup.add(innerCone);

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

  const tireShadowMats: THREE.MeshBasicMaterial[] = [];
  for (const [fx, fz, fw, fl] of wheelFootprints) {
    const tMat = new THREE.MeshBasicMaterial({
      map: getBlobTex(),
      color: '#000000',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const tMesh = new THREE.Mesh(new THREE.PlaneGeometry(fw, fl), tMat);
    // In blobShadow local space (rotated -PI/2 around X): local +Y maps to world -Z
    tMesh.position.set(fx, -fz, 0.008);
    blobShadow.add(tMesh);
    tireShadowMats.push(tMat);
  }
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
        const flicker = 0.85 + Math.random() * 0.55;
        f.scale.set(1.05, 1.05, flicker);
      }
    }

    if (sawRing) {
      sawRing.rotation.y += dt * 9.5;
    }

    // Keep contact shadow aligned with car heading and attenuate cleanly with jump height
    blobShadow.rotation.z = bodyGroup.rotation.y;
    blobShadow.position.y = 0.025;
    const heightScale = Math.max(0.45, 1 - carHeight * 0.065);
    blobShadow.scale.setScalar(heightScale);
    (blobShadow.material as THREE.MeshBasicMaterial).opacity = 0.78 * heightScale;
    (coreShadow.material as THREE.MeshBasicMaterial).opacity = 0.86 * heightScale;
    for (const tMat of tireShadowMats) {
      tMat.opacity = 0.78 * heightScale;
    }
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
    updateVisuals,
  };
}
