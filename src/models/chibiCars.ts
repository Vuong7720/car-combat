import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { armour } from './carShell';
import { buildProBody } from './proCars';
import { CarTypeId } from '../config/constants';
import { mergeStatic } from '../utils/mergeStatic';
import { createBlobShadowTexture, createRaceNumberTexture } from './textures';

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
  /** Shows or hides everything that belongs to battle mode only. */
  setArmed: (armed: boolean) => void;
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
  carbonMat: THREE.MeshPhysicalMaterial;
  voidMat: THREE.MeshStandardMaterial;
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

type ShaderPatch = THREE.Material['onBeforeCompile'];

/** Feeds the car-space position to the fragment stage and tilts the base layer's normal; the clear coat stays smooth. */
const surfacePatch = (normalCode: string): ShaderPatch => (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vCarPos;
      vec3 cellHash(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }`)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + normalCode);
};

/** Metallic flakes, fading out before they get smaller than a pixel. */
const addFlakes = surfacePatch(`{
  vec3 cell = vCarPos * 130.0;
  float px = length(fwidth(cell));
  vec3 flake = cellHash(floor(cell) + 200.0) - 0.5;
  normal = normalize(normal + flake * 0.22 * (1.0 - smoothstep(0.5, 1.6, px)));
}`);

/** Twill weave of carbon fibre. */
const addWeave = surfacePatch(`{
  vec2 w = vec2(vCarPos.x + vCarPos.y * 0.7, vCarPos.z + vCarPos.y * 0.7) * 42.0;
  float px = length(fwidth(w));
  float over = step(0.5, fract((floor(w.x) + floor(w.y)) * 0.25));
  float fade = 1.0 - smoothstep(0.35, 1.1, px);
  diffuseColor.rgb *= mix(1.0, mix(0.55, 1.7, over), fade);
  normal = normalize(normal + (over - 0.5) * vec3(0.16, 0.1, 0.0) * fade);
}`);

function createMaterials(color: string, accentColor: string, numberStr: string): SharedCarMaterials {
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.3, metalness: 0.68, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.2,
  });
  bodyMat.onBeforeCompile = addFlakes;

  const decalMat = new THREE.MeshPhysicalMaterial({
    map: createRaceNumberTexture(numberStr), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor, roughness: 0.36, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: '#1b1e24', roughness: 0.68, metalness: 0.1, specularIntensity: 0.45, envMapIntensity: 0.9,
  });
  carbonMat.onBeforeCompile = addWeave;

  /** Openings and wheel wells: nearly black, whatever the light. */
  const voidMat = new THREE.MeshStandardMaterial({ color: '#07090c', roughness: 0.85, envMapIntensity: 0.25, side: THREE.DoubleSide });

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
    color: '#a9b1bd',
    roughness: 0.24,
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
    color: '#05080d',
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.35,
  });

  // Lamps sit just above the bloom threshold: thin LED lines need the halo to read as light
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#5a0610',
    emissive: '#ff1f38',
    emissiveIntensity: 1.1,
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
    carbonMat,
    voidMat,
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

  const parts = buildProBody(type, bodyGroup, {
    paint: mats.bodyMat, accent: mats.accentMat, carbon: mats.carbonMat, dark: mats.voidMat, glass: mats.glassMat,
    metal: mats.gunmetalMat, steel: mats.steelMat, tire: mats.tireMat, rim: mats.rimMat, head: mats.headlightMat,
    tail: mats.taillightMat, decal: mats.decalMat,
  });
  const { wheels, frontWheels, frontZ } = parts;
  const [shadowW, shadowL] = parts.shadow;
  /** Weapon hardware that stays home for a race. */
  const battleGear: THREE.Object3D[] = [turretGroup];

  if (type === 'buggy') {
    // Rotating Turret: Twin Plasma Cannon with mechanical cradle & ammo drums
    turretGroup.position.set(0, 1.56, -0.42);
    turretGroup.scale.setScalar(0.84);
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
    // Rotating Turret: Heavy Siege Mortar with cupola & reactive side pods
    turretGroup.position.set(0, 1.64, -0.6);
    turretGroup.scale.setScalar(0.84);
    const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.04, 0.22, 20), mats.chassisMat);
    turretGroup.add(turretRing);

    const turretBody = new THREE.Mesh(
      armour([
        { z: -1.1, pts: [[0, 0.14], [0.55, 0.14], [0.72, 0.4], [0.5, 0.62], [0, 0.64]] },
        { z: -0.5, pts: [[0, 0.08], [0.72, 0.08], [0.94, 0.38], [0.62, 0.74], [0, 0.78]] },
        { z: 0.35, pts: [[0, 0.08], [0.72, 0.08], [0.94, 0.36], [0.6, 0.72], [0, 0.76]] },
        { z: 1.0, pts: [[0, 0.16], [0.36, 0.16], [0.5, 0.36], [0.36, 0.56], [0, 0.58]] },
      ]),
      mats.bodyMat
    );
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
      fang.position.set(sx, 0.34, 3.12 - Math.abs(sx) * 0.4);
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
    battleGear.push(mountHub, sawRing);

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
    turretGroup.position.set(0, 2.7, -0.6);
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
    // Rotating Turret: Dorsal Pulse Railgun with twin parallel accelerator rails & heat-sink fins
    turretGroup.position.set(0, 1.56, -0.66);
    turretGroup.scale.setScalar(0.8);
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
    ...battleGear, dualSawRing, rcGyroRing, ...wheels, ...frontWheels, ...teslaRings, ...lv2Parts, ...lv3Parts,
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
  for (const [ex, ey, ez] of parts.exhausts) {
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
  for (const [fx, fz, fw, fl] of parts.footprints) {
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

  const setArmed = (armed: boolean) => {
    for (const g of battleGear) g.visible = armed;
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

  let lastSpeed = 0;
  let brakeGlow = 0;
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

    // Tail lamps flare up under braking
    const slowing = dt > 0 && (lastSpeed - speed) / dt > 7;
    lastSpeed = speed;
    brakeGlow += ((slowing ? 1 : 0) - brakeGlow) * Math.min(1, dt * (slowing ? 18 : 6));
    mats.taillightMat.emissiveIntensity = 1.1 + brakeGlow * 2.4;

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
    setArmed,
    setWeaponLevel,
    updateVisuals,
  };
}
