import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CarTypeId } from '../config/constants';
import { createBlobShadowTexture } from './textures';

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

const MODEL_PATHS: Record<CarTypeId, string> = {
  buggy: '/assets/models/sedan-sports.glb',
  tank: '/assets/models/tractor-shovel.glb',
  monster: '/assets/models/suv-luxury.glb',
  rc: '/assets/models/race-future.glb',
};

const TARGET_LENGTHS: Record<CarTypeId, number> = {
  buggy: 4.8,
  tank: 5.5,
  monster: 5.2,
  rc: 5.0,
};

const loadedTemplates = new Map<CarTypeId, THREE.Group>();
let sharedBlobTex: THREE.CanvasTexture | null = null;

function getBlobTex(): THREE.CanvasTexture {
  if (!sharedBlobTex) sharedBlobTex = createBlobShadowTexture();
  return sharedBlobTex;
}

export async function preloadVehicleModels(): Promise<void> {
  const loader = new GLTFLoader();
  const entries = Object.entries(MODEL_PATHS) as [CarTypeId, string][];

  await Promise.all(
    entries.map(async ([type, url]) => {
      const gltf = await loader.loadAsync(url);
      const model = gltf.scene;

      // Normalize orientation (Kenney Car Kit faces -Z; rotate 180 deg so nose faces +Z)
      model.rotation.y = Math.PI;
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxHorizontal = Math.max(size.z, size.x, 0.01);
      const scale = TARGET_LENGTHS[type] / maxHorizontal;
      model.scale.setScalar(scale);
      model.updateMatrixWorld(true);

      // Re-center horizontally and ground cleanly at y = 0
      const box2 = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box2.getCenter(center);
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= box2.min.y;

      const wrapper = new THREE.Group();
      wrapper.add(model);
      loadedTemplates.set(type, wrapper);
    })
  );
}

export function buildChibiCar(
  type: CarTypeId,
  color: string,
  accentColor: string,
  _numberStr: string
): ChibiCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const turretGroup = new THREE.Group();
  root.add(bodyGroup);
  bodyGroup.add(turretGroup);

  const flashMeshes: THREE.Mesh[] = [];
  const origMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const flashMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  const flames: THREE.Mesh[] = [];
  let sawRing: THREE.Group | undefined;

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: '#182032',
    roughness: 0.35,
    metalness: 0.78,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.16,
    metalness: 0.92,
  });
  const neonCoreMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.8,
  });

  // Clone preloaded real .glb Blender vehicle
  const template = loadedTemplates.get(type);
  let roofY = 1.9;
  let rearZ = -2.3;
  let frontZ = 2.3;

  if (template) {
    const clone = template.clone(true);
    clone.traverse((obj) => {
      if (obj.name.toLowerCase().includes('wheel')) {
        wheels.push(obj);
        if (obj.name.toLowerCase().includes('front')) {
          frontWheels.push(obj);
        }
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const oldMat = mesh.material as THREE.MeshStandardMaterial;
        if (oldMat && oldMat.isMeshStandardMaterial) {
          // Preserve Kenney's high-craft colormap.png (tires, glass, grille, headlights, livery)
          // and upgrade to glossy automotive PBR clearcoat!
          const physMat = new THREE.MeshPhysicalMaterial({
            map: oldMat.map,
            color: oldMat.map ? new THREE.Color('#ffffff') : new THREE.Color(color),
            roughness: 0.28,
            metalness: 0.22,
            clearcoat: 0.92,
            clearcoatRoughness: 0.1,
          });
          mesh.material = physMat;

          flashMeshes.push(mesh);
          origMaterials.set(mesh, mesh.material);
        }
      }
    });

    bodyGroup.add(clone);
    const b = new THREE.Box3().setFromObject(clone);
    roofY = b.max.y;
    rearZ = b.min.z;
    frontZ = b.max.z;
  }

  // Dual Nitro Exhaust Flames at rear
  const addFlame = (x: number, y: number, z: number) => {
    const flameMat = new THREE.MeshBasicMaterial({
      color: '#00f5d4',
      transparent: true,
      opacity: 0.92,
    });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 10), flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(x, y, z - 1.0);
    flame.visible = false;
    bodyGroup.add(flame);
    flames.push(flame);
  };
  addFlame(-0.55, 0.65, rearZ);
  addFlame(0.55, 0.65, rearZ);

  // Subtle colored eSports Underglow Ring
  const underglow = new THREE.Mesh(
    new THREE.RingGeometry(1.7, 2.35, 28),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.04;
  bodyGroup.add(underglow);

  // Mount Tactical Weapon Turret cleanly on roof
  turretGroup.position.set(0, roofY - 0.1, -0.15);

  if (type === 'buggy') {
    const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.65, 0.34, 16), gunmetalMat);
    turretGroup.add(tBase);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), neonCoreMat);
    core.position.set(0, 0.22, -0.05);
    turretGroup.add(core);
    for (const bx of [-0.34, 0.34]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.45, 10), chromeMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, 0.16, 0.72);
      turretGroup.add(barrel);
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 6, 12), neonCoreMat);
      coil.position.set(bx, 0.16, 1.25);
      turretGroup.add(coil);
    }
  } else if (type === 'tank') {
    const tBox = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.65, 1.4, 3, 0.14), gunmetalMat);
    tBox.position.y = 0.28;
    turretGroup.add(tBox);
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 1.85, 14), chromeMat);
    cannon.rotation.x = Math.PI / 2 - 0.22;
    cannon.position.set(0, 0.45, 1.1);
    turretGroup.add(cannon);
    const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 16), neonCoreMat);
    muzzle.position.set(0, 0.65, 1.9);
    muzzle.rotation.x = -0.22;
    turretGroup.add(muzzle);
  } else if (type === 'monster') {
    sawRing = new THREE.Group();
    sawRing.position.set(0, 0.85, 0);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#00f5d4',
      emissiveIntensity: 1.6,
      metalness: 0.85,
      roughness: 0.15,
    });
    const guard = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.12, 8, 36), bladeMat);
    guard.rotation.x = Math.PI / 2;
    sawRing.add(guard);

    const toothGeo = new THREE.ConeGeometry(0.38, 0.9, 4);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, bladeMat);
      tooth.position.set(Math.cos(a) * 3.55, 0, Math.sin(a) * 3.55);
      tooth.rotation.z = -Math.PI / 2;
      tooth.rotation.y = -a;
      sawRing.add(tooth);
    }
    bodyGroup.add(sawRing);
  } else {
    const emitter = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.32, 1.45, 2, 0.08), gunmetalMat);
    emitter.position.set(0, 0.14, 0.35);
    turretGroup.add(emitter);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 1.65), neonCoreMat);
    rail.position.set(0, 0.18, 0.62);
    turretGroup.add(rail);
  }

  // Upgrade Spike Bumper
  const spikeBumper = new THREE.Group();
  spikeBumper.visible = false;
  const bar = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.32, 0.32, 2, 0.08), chromeMat);
  bar.position.set(0, 0.62, frontZ + 0.15);
  spikeBumper.add(bar);
  for (const sx of [-0.95, -0.32, 0.32, 0.95]) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.72, 8), neonCoreMat);
    sp.rotation.x = Math.PI / 2;
    sp.position.set(sx, 0.62, frontZ + 0.52);
    spikeBumper.add(sp);
  }
  bodyGroup.add(spikeBumper);

  // Energy Shield Bubble
  const shieldSphere = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 24, 16),
    new THREE.MeshBasicMaterial({
      color: '#00f5d4',
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    })
  );
  shieldSphere.position.y = 1.2;
  shieldSphere.visible = false;
  root.add(shieldSphere);

  // Ground Contact Shadow
  const blobShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 6.8),
    new THREE.MeshBasicMaterial({
      map: getBlobTex(),
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  blobShadow.rotation.x = -Math.PI / 2;
  blobShadow.position.y = 0.02;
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
    const mat = shieldSphere.material as THREE.MeshBasicMaterial;
    if (mode === 'spawn') {
      mat.color.set('#f59e0b');
      mat.opacity = 0.14 + 0.14 * Math.sin(elapsed * 22);
    } else {
      mat.color.set('#00f5d4');
      mat.opacity = 0.26 + 0.08 * Math.sin(elapsed * 12);
    }
  };

  const updateVisuals = (
    dt: number,
    _elapsed: number,
    speed: number,
    steerInput: number,
    nitroActive: boolean,
    carHeight: number
  ) => {
    bodyGroup.position.y = carHeight;

    const wheelSpin = speed * dt * 1.4;
    for (const w of wheels) {
      w.rotation.x += wheelSpin;
    }
    const targetSteer = steerInput * 0.35;
    for (const fw of frontWheels) {
      fw.rotation.y = THREE.MathUtils.lerp(fw.rotation.y, targetSteer, dt * 12);
    }

    for (const f of flames) {
      f.visible = nitroActive;
      if (nitroActive) {
        const flicker = 0.85 + Math.random() * 0.55;
        f.scale.set(1.15, flicker, 1.15);
      }
    }

    if (sawRing) {
      sawRing.rotation.y += dt * 8.5;
    }

    blobShadow.position.y = 0.02;
    const heightScale = Math.max(0.45, 1 - carHeight * 0.05);
    blobShadow.scale.setScalar(heightScale);
    (blobShadow.material as THREE.MeshBasicMaterial).opacity = 0.52 * heightScale;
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
