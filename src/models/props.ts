import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ELECTRIC_TRAPS,
  PINBALL_BUMPERS,
  SPRING_PADS,
  SWEEPER_BARS,
} from '../config/constants';
import {
  createBlobShadowTexture,
  createHazardStripeTexture,
  createSweeperStripeTexture,
} from './textures';

export interface BumperInstance {
  x: number;
  z: number;
  radius: number;
  group: THREE.Group;
  hitAnim: number;
}

export interface SpringPadInstance {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  radius: number;
  plate: THREE.Mesh;
  popAnim: number;
}

export interface ElectricTrapInstance {
  x: number;
  z: number;
  w: number;
  d: number;
  phaseOffset: number;
  state: 'idle' | 'warning' | 'active';
  warningMesh: THREE.Mesh;
  spikesGroup: THREE.Group;
}

export interface SweeperInstance {
  x: number;
  z: number;
  length: number;
  speed: number;
  angle: number;
  barGroup: THREE.Group;
}

export interface ArenaProps {
  group: THREE.Group;
  bumpers: BumperInstance[];
  springPads: SpringPadInstance[];
  electricTraps: ElectricTrapInstance[];
  sweepers: SweeperInstance[];
  update: (dt: number, elapsed: number) => void;
}

export function createArenaProps(scene: THREE.Scene): ArenaProps {
  const root = new THREE.Group();

  // 1. Bumpers: a ring of stacked tyres strapped round a steel post
  const bumpers: BumperInstance[] = [];
  const bumperBaseMat = new THREE.MeshStandardMaterial({ color: '#4a4e55', roughness: 0.5, metalness: 0.6 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: '#25262a', roughness: 0.88 });
  const paintedMat = new THREE.MeshStandardMaterial({ color: '#d8d0c2', roughness: 0.8 });
  const capMat = new THREE.MeshStandardMaterial({ color: '#8d3527', roughness: 0.6, metalness: 0.15 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffd08a' });
  const bumperShadowMat = new THREE.MeshBasicMaterial({
    map: createBlobShadowTexture(),
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const STACKS = 9;
  const tyreRow = (y: number) =>
    mergeGeometries(
      Array.from({ length: STACKS }, (_, k) => {
        const a = (k / STACKS) * Math.PI * 2 + y * 0.12;
        return new THREE.TorusGeometry(0.17, 0.075, 7, 14)
          .scale(1, 1, 1.15)
          .rotateX(Math.PI / 2)
          .translate(Math.cos(a) * 0.74, y, Math.sin(a) * 0.74);
      })
    );
  const rubberGeo = mergeGeometries([tyreRow(0.085), tyreRow(0.425)]);
  const paintedGeo = tyreRow(0.255);

  for (const b of PINBALL_BUMPERS) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(b.radius * 2.7, b.radius * 2.7), bumperShadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    const rubber = new THREE.Mesh(rubberGeo, rubberMat);
    const painted = new THREE.Mesh(paintedGeo, paintedMat);
    for (const m of [rubber, painted]) {
      m.scale.setScalar(b.radius);
      m.castShadow = true;
      m.receiveShadow = true;
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(b.radius * 0.52, b.radius * 0.52, 2.2, 24), bumperBaseMat);
    drum.position.y = 1.1;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.radius * 0.36, b.radius * 0.55, 0.45, 24), capMat);
    cap.position.y = 2.4;
    cap.castShadow = true;
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.5, 12), beaconMat);
    beacon.position.y = 2.85;
    g.add(shadow, rubber, painted, drum, cap, beacon);

    root.add(g);
    bumpers.push({ x: b.x, z: b.z, radius: b.radius, group: g, hitAnim: 0 });
  }

  // 2. Spring Launch Pads (4x)
  const springPads: SpringPadInstance[] = [];
  const padFrameMat = new THREE.MeshStandardMaterial({ color: '#8b837a', roughness: 0.9 });
  const padPlateMat = new THREE.MeshStandardMaterial({
    color: '#3b3e44',
    roughness: 0.45,
    metalness: 0.7,
  });

  // Three chevrons pointing the way the pad throws you (+z before the group is turned)
  const chevrons = [-1, 0, 1].map((k) => {
    const c = new THREE.Shape();
    c.moveTo(-1.5, -0.7);
    c.lineTo(0, 0.35);
    c.lineTo(1.5, -0.7);
    c.lineTo(1.5, -0.05);
    c.lineTo(0, 1);
    c.lineTo(-1.5, -0.05);
    c.closePath();
    return new THREE.ShapeGeometry(c).translate(0, k * 1.45 - 0.15, 0);
  });
  const chevronGeo = mergeGeometries(chevrons).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const chevronMat = new THREE.MeshBasicMaterial({ color: '#ffb958' });

  for (const s of SPRING_PADS) {
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = Math.atan2(s.dirX, s.dirZ);

    const frame = new THREE.Mesh(new THREE.CylinderGeometry(s.radius, s.radius * 1.1, 0.25, 24), padFrameMat);
    frame.position.y = 0.12;
    frame.receiveShadow = true;
    g.add(frame);

    const plate = new THREE.Mesh(new THREE.CylinderGeometry(s.radius * 0.84, s.radius * 0.84, 0.24, 24), padPlateMat);
    plate.position.y = 0.32;
    plate.castShadow = true;
    g.add(plate);

    const arrowMesh = new THREE.Mesh(chevronGeo, chevronMat);
    arrowMesh.scale.setScalar(s.radius / 4.2);
    arrowMesh.position.y = 0.15;
    plate.add(arrowMesh);

    root.add(g);
    springPads.push({
      x: s.x,
      z: s.z,
      dirX: s.dirX,
      dirZ: s.dirZ,
      radius: s.radius,
      plate,
      popAnim: 0,
    });
  }

  // 3. Electric / Spike Hazard Tiles (4x) — Steel raised frame + Yellow-Black hazard stripes
  const electricTraps: ElectricTrapInstance[] = [];
  const hazardTex = createHazardStripeTexture();
  const grateMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.55,
    metalness: 0.35,
  });
  const steelFrameMat = new THREE.MeshStandardMaterial({
    color: '#6a655e',
    roughness: 0.75,
    metalness: 0.2,
  });
  const spikeMat = new THREE.MeshStandardMaterial({
    color: '#c9d6e4',
    emissive: '#7fb8ff',
    emissiveIntensity: 0.7,
    roughness: 0.3,
    metalness: 0.6,
  });

  for (const t of ELECTRIC_TRAPS) {
    const g = new THREE.Group();
    g.position.set(t.x, 0, t.z);

    // Raised steel border frame
    const frame = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.45, 0.22, t.d + 0.45), steelFrameMat);
    frame.position.y = 0.08;
    frame.receiveShadow = true;
    frame.castShadow = true;
    g.add(frame);

    const base = new THREE.Mesh(new THREE.BoxGeometry(t.w, 0.24, t.d), grateMat);
    base.position.y = 0.11;
    base.receiveShadow = true;
    g.add(base);

    const warningMat = new THREE.MeshBasicMaterial({
      color: '#ff6250',
      transparent: true,
      opacity: 0.0,
    });
    const warningMesh = new THREE.Mesh(new THREE.PlaneGeometry(t.w + 0.1, t.d + 0.1), warningMat);
    warningMesh.rotation.x = -Math.PI / 2;
    warningMesh.position.y = 0.25;
    g.add(warningMesh);

    const spikesGroup = new THREE.Group();
    const spikeOffsets = [
      [-1.4, -1.4],
      [1.4, -1.4],
      [0, 0],
      [-1.4, 1.4],
      [1.4, 1.4],
    ];
    for (const [sx, sz] of spikeOffsets) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.36, 1.7, 8), spikeMat);
      cone.position.set(sx, 0.8, sz);
      spikesGroup.add(cone);
    }
    spikesGroup.position.y = -1.7;
    g.add(spikesGroup);

    root.add(g);
    electricTraps.push({
      x: t.x,
      z: t.z,
      w: t.w,
      d: t.d,
      phaseOffset: t.phaseOffset,
      state: 'idle',
      warningMesh,
      spikesGroup,
    });
  }

  // 4. Slow-Rotating Sweeper Bars (2x) — Thick red-white striped bar + cushioned end caps
  const sweepers: SweeperInstance[] = [];
  const sweeperTex = createSweeperStripeTexture();
  const barMat = new THREE.MeshStandardMaterial({
    map: sweeperTex,
    roughness: 0.45,
    metalness: 0.1,
  });
  const endCapMat = new THREE.MeshPhysicalMaterial({
    color: '#ff3b5c',
    roughness: 0.3,
    clearcoat: 0.8,
  });

  for (const sw of SWEEPER_BARS) {
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 1.7, 16), bumperBaseMat);
    pylon.position.set(sw.x, 0.85, sw.z);
    pylon.castShadow = true;
    root.add(pylon);

    const barGroup = new THREE.Group();
    barGroup.position.set(sw.x, 1.0, sw.z);
    barGroup.rotation.y = sw.phase;

    const beam = new THREE.Mesh(new THREE.CapsuleGeometry(0.56, sw.length * 2 - 1.2, 6, 14), barMat);
    beam.rotation.z = Math.PI / 2;
    beam.castShadow = true;
    barGroup.add(beam);

    // Cushioned rounded bumper caps at both ends
    for (const sx of [-sw.length, sw.length]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.95, 16), endCapMat);
      cap.position.set(sx, 0, 0);
      cap.castShadow = true;
      barGroup.add(cap);
    }

    root.add(barGroup);
    sweepers.push({
      x: sw.x,
      z: sw.z,
      length: sw.length,
      speed: sw.speed,
      angle: sw.phase,
      barGroup,
    });
  }

  scene.add(root);

  // Cycle: 4.5s idle -> 1.2s warning -> 1.5s active (total 7.2s)
  const CYCLE = 7.2;

  const update = (dt: number, elapsed: number) => {
    // Bumpers squash-back animation
    for (const b of bumpers) {
      if (b.hitAnim > 0) {
        b.hitAnim = Math.max(0, b.hitAnim - dt * 5);
        const s = 1 + Math.sin(b.hitAnim * Math.PI) * 0.28;
        b.group.scale.set(s, 1 / Math.sqrt(s), s);
      } else {
        b.group.scale.set(1, 1, 1);
      }
    }

    // Spring pads pop animation
    for (const sp of springPads) {
      if (sp.popAnim > 0) {
        sp.popAnim = Math.max(0, sp.popAnim - dt * 4);
        sp.plate.position.y = 0.32 + Math.sin(sp.popAnim * Math.PI) * 1.1;
      } else {
        sp.plate.position.y = 0.32 + Math.sin(elapsed * 4) * 0.04;
      }
    }

    // Electric traps state machine
    for (const tr of electricTraps) {
      const t = (elapsed + tr.phaseOffset) % CYCLE;
      const warnMat = tr.warningMesh.material as THREE.MeshBasicMaterial;
      if (t < 4.5) {
        tr.state = 'idle';
        warnMat.opacity = 0;
        tr.spikesGroup.position.y = THREE.MathUtils.lerp(tr.spikesGroup.position.y, -1.7, dt * 12);
      } else if (t < 5.7) {
        tr.state = 'warning';
        const flash = 0.5 + 0.5 * Math.sin(elapsed * 26);
        warnMat.color.set(flash > 0.5 ? '#ff5a3c' : '#ffb238');
        warnMat.opacity = 0.35 + flash * 0.5;
        tr.spikesGroup.position.y = THREE.MathUtils.lerp(tr.spikesGroup.position.y, -1.35, dt * 10);
      } else {
        tr.state = 'active';
        warnMat.color.set('#a9d4ff');
        warnMat.opacity = 0.42 + 0.22 * Math.sin(elapsed * 47) * Math.sin(elapsed * 31);
        tr.spikesGroup.position.y = THREE.MathUtils.lerp(tr.spikesGroup.position.y, 0.05, dt * 18);
      }
    }

    // Sweepers
    for (const sw of sweepers) {
      sw.angle += sw.speed * dt;
      sw.barGroup.rotation.y = sw.angle;
    }
  };

  return {
    group: root,
    bumpers,
    springPads,
    electricTraps,
    sweepers,
    update,
  };
}
