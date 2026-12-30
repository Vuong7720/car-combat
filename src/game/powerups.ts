import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOUNTY, MATCH, POWERUP_INFO, PowerUpType } from '../config/constants';
import { CarEntity } from './types';

interface XPOrb {
  x: number;
  z: number;
  value: number;
  life: number;
  mesh: THREE.Mesh;
}

interface CoreOrb {
  x: number;
  z: number;
  life: number;
  mesh: THREE.Mesh;
}

export interface ActiveExtractionZone {
  x: number;
  z: number;
  label: string;
  timeLeft: number;
  radius: number;
}

export interface PowerupCallbacks {
  onXPPickup: (car: CarEntity, amount: number) => void;
  onCorePickup: (car: CarEntity) => void;
  onExtractionOpen: (label: string, duration: number) => void;
  onExtractTick: (car: CarEntity, ratio: number) => void;
  onExtractComplete: (car: CarEntity) => void;
  onPowerupPickup: (car: CarEntity, type: PowerUpType) => void;
  onPowerupSpawnSoon: () => void;
  onPowerupSpawned: () => void;
  onSpawnBomb: (ownerId: string, x: number, z: number) => void;
  onEMPBlast: (owner: CarEntity) => void;
}

interface ExtractionZoneVisual {
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  fillMesh: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  beaconMat: THREE.MeshBasicMaterial;
}

export class PowerupSystem {
  private orbs: XPOrb[] = [];
  private coreOrbs: CoreOrb[] = [];
  private carriedCoreMeshes = new Map<string, THREE.Mesh[]>();
  private group = new THREE.Group();
  private orbGeo = new THREE.TorusGeometry(0.42, 0.18, 4, 6);
  private orbMat = new THREE.MeshStandardMaterial({
    color: '#ffc765',
    emissive: '#c97a1c',
    emissiveIntensity: 0.7,
    metalness: 0.6,
    roughness: 0.35,
    flatShading: true,
  });

  private coreGeo = new THREE.OctahedronGeometry(0.75, 0).scale(0.8, 1.35, 0.8);
  private coreMat = new THREE.MeshStandardMaterial({
    color: '#bdeef5',
    emissive: '#4fb6cc',
    emissiveIntensity: 1.0,
    metalness: 0.4,
    roughness: 0.15,
  });
  private carriedCoreGeo = new THREE.OctahedronGeometry(0.42, 0).scale(0.8, 1.35, 0.8);
  private carriedCoreMat = new THREE.MeshStandardMaterial({
    color: '#bdeef5',
    emissive: '#4fb6cc',
    emissiveIntensity: 1.1,
    metalness: 0.35,
    roughness: 0.15,
  });

  // Extraction Zones visuals (0 = West, 1 = East; both open during Final Overdrive!)
  private extractVisuals: ExtractionZoneVisual[] = [];
  private extractActive = false;
  private extractZoneIdx = 0;
  private nextExtractTimer: number = BOUNTY.EXTRACTION_FIRST_DELAY;
  private extractTimeLeft = 0;
  private finalOverdriveActive = false;

  // Center Crate state
  private crateMesh: THREE.Group;
  private crateActive = false;
  private crateY = 0;
  private nextCrateTimer = 14;
  private announcedSoon = false;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    const r = BOUNTY.EXTRACTION_RADIUS;
    const outerGeo = new THREE.RingGeometry(r - 0.9, r, 48);
    outerGeo.rotateX(-Math.PI / 2);
    const fillGeo = new THREE.CircleGeometry(r - 0.9, 48);
    fillGeo.rotateX(-Math.PI / 2);
    const beaconGeo = new THREE.CylinderGeometry(r, r, 11, 48, 1, true);
    const fade = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 1, 2);
    fade.magFilter = THREE.LinearFilter;
    fade.needsUpdate = true;

    for (const zCfg of BOUNTY.EXTRACTION_ZONES) {
      const g = new THREE.Group();
      g.position.set(zCfg.x, 0, zCfg.z);

      const ringMat = new THREE.MeshBasicMaterial({
        color: '#8fe0ea',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outerRing = new THREE.Mesh(outerGeo, ringMat);
      outerRing.position.y = 0.08;
      g.add(outerRing);

      const fillMat = new THREE.MeshBasicMaterial({
        color: '#8fe0ea',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.position.y = 0.06;
      fillMesh.scale.setScalar(0.15);
      g.add(fillMesh);

      const beaconMat = new THREE.MeshBasicMaterial({
        alphaMap: fade,
        color: '#8fe0ea',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.y = 5.5;
      g.add(beacon);

      g.visible = false;
      scene.add(g);
      this.extractVisuals.push({ group: g, ringMat, fillMesh, fillMat, beaconMat });
    }

    // Steel supply crate with corner posts and a lit latch band
    this.crateMesh = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 2.1, 2.3),
      new THREE.MeshStandardMaterial({ color: '#59634f', roughness: 0.7, metalness: 0.25 })
    );
    const posts: THREE.BufferGeometry[] = [];
    for (const a of [-1.15, 1.15]) {
      for (const b of [-1.15, 1.15]) {
        posts.push(
          new THREE.BoxGeometry(0.3, 2.5, 0.3).translate(a, 0, b),
          new THREE.BoxGeometry(2.5, 0.26, 0.3).translate(0, a, b),
          new THREE.BoxGeometry(0.3, 0.26, 2.5).translate(b, a, 0)
        );
      }
    }
    const frame = new THREE.Mesh(
      mergeGeometries(posts),
      new THREE.MeshStandardMaterial({ color: '#33363b', roughness: 0.5, metalness: 0.6 })
    );
    const band = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.34, 2.38), new THREE.MeshBasicMaterial({ color: '#ffb958' }));
    shell.castShadow = true;
    frame.castShadow = true;
    this.crateMesh.add(shell, frame, band);
    this.crateMesh.visible = false;
    scene.add(this.crateMesh);
  }

  reset() {
    for (const o of this.orbs) {
      this.group.remove(o.mesh);
    }
    this.orbs = [];
    for (const c of this.coreOrbs) {
      this.group.remove(c.mesh);
    }
    this.coreOrbs = [];
    for (const meshes of this.carriedCoreMeshes.values()) {
      for (const m of meshes) this.group.remove(m);
    }
    this.carriedCoreMeshes.clear();

    this.extractActive = false;
    this.finalOverdriveActive = false;
    for (const v of this.extractVisuals) v.group.visible = false;
    this.extractZoneIdx = 0;
    this.nextExtractTimer = BOUNTY.EXTRACTION_FIRST_DELAY;
    this.extractTimeLeft = 0;

    this.crateActive = false;
    this.crateMesh.visible = false;
    this.nextCrateTimer = 14;
    this.announcedSoon = false;
  }

  spawnCores(x: number, z: number, count: number) {
    for (let i = 0; i < count; i++) {
      if (this.coreOrbs.length > 36) {
        const old = this.coreOrbs.shift()!;
        this.group.remove(old.mesh);
      }
      const a = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.6;
      const r = 2.2 + Math.random() * 3.8;
      const ox = x + Math.cos(a) * r;
      const oz = z + Math.sin(a) * r;
      const mesh = new THREE.Mesh(this.coreGeo, this.coreMat);
      mesh.position.set(ox, 1.1, oz);
      this.group.add(mesh);
      this.coreOrbs.push({ x: ox, z: oz, life: 25, mesh });
    }
  }

  getCorePositions(): { x: number; z: number }[] {
    return this.coreOrbs;
  }

  getActiveExtractionZones(): ActiveExtractionZone[] {
    if (this.finalOverdriveActive) {
      return BOUNTY.EXTRACTION_ZONES.map((zCfg) => ({
        x: zCfg.x,
        z: zCfg.z,
        label: zCfg.label,
        timeLeft: this.extractTimeLeft,
        radius: BOUNTY.EXTRACTION_RADIUS,
      }));
    }
    if (!this.extractActive) return [];
    const zCfg = BOUNTY.EXTRACTION_ZONES[this.extractZoneIdx];
    return [
      {
        x: zCfg.x,
        z: zCfg.z,
        label: zCfg.label,
        timeLeft: this.extractTimeLeft,
        radius: BOUNTY.EXTRACTION_RADIUS,
      },
    ];
  }

  isCrateAvailable(): boolean {
    return this.crateActive && this.crateY <= 1.6;
  }

  getCountdown(): number {
    return !this.crateActive && this.nextCrateTimer <= MATCH.POWERUP_COUNTDOWN
      ? this.nextCrateTimer
      : 0;
  }

  getCrateVisualState(): { active: boolean; y: number; countdown: number } {
    return {
      active: this.crateActive,
      y: this.crateY,
      countdown: this.getCountdown(),
    };
  }

  syncClientVisuals(
    dt: number,
    elapsed: number,
    timeRemaining: number,
    cars: CarEntity[],
    crateActive: boolean,
    crateY: number,
    xpPositions: [number, number][],
    corePositions: [number, number][],
    activeZones: ActiveExtractionZone[]
  ) {
    // 1. Sync XP orb meshes
    while (this.orbs.length > xpPositions.length) {
      const old = this.orbs.pop()!;
      this.group.remove(old.mesh);
    }
    while (this.orbs.length < xpPositions.length) {
      const mesh = new THREE.Mesh(this.orbGeo, this.orbMat);
      this.group.add(mesh);
      this.orbs.push({ x: 0, z: 0, value: 0, life: 10, mesh });
    }
    for (let i = 0; i < xpPositions.length; i++) {
      const [x, z] = xpPositions[i];
      const o = this.orbs[i];
      o.x = x;
      o.z = z;
      o.mesh.position.set(x, 0.65 + Math.sin(elapsed * 4 + i) * 0.15, z);
      o.mesh.rotation.y += dt * 3.5;
    }

    // 2. Sync Dropped Core orb meshes
    while (this.coreOrbs.length > corePositions.length) {
      const old = this.coreOrbs.pop()!;
      this.group.remove(old.mesh);
    }
    while (this.coreOrbs.length < corePositions.length) {
      const mesh = new THREE.Mesh(this.coreGeo, this.coreMat);
      this.group.add(mesh);
      this.coreOrbs.push({ x: 0, z: 0, life: 10, mesh });
    }
    for (let i = 0; i < corePositions.length; i++) {
      const [x, z] = corePositions[i];
      const c = this.coreOrbs[i];
      c.x = x;
      c.z = z;
      c.mesh.position.set(x, 1.15 + Math.sin(elapsed * 4.5 + i) * 0.25, z);
      c.mesh.rotation.y += dt * 3.2;
      c.mesh.rotation.x += dt * 1.4;
    }

    // 3. Sync Carried Core crystals behind each car
    for (const car of cars) {
      let pool = this.carriedCoreMeshes.get(car.id);
      if (!pool) {
        pool = [];
        for (let k = 0; k < BOUNTY.MAX_CORES; k++) {
          const m = new THREE.Mesh(this.carriedCoreGeo, this.carriedCoreMat);
          m.visible = false;
          this.group.add(m);
          pool.push(m);
        }
        this.carriedCoreMeshes.set(car.id, pool);
      }
      const backX = -Math.sin(car.yaw);
      const backZ = -Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      const giantScale = car.giantTimer > 0 ? 1.5 : 1.0;

      for (let k = 0; k < BOUNTY.MAX_CORES; k++) {
        const m = pool[k];
        if (!car.alive || k >= car.cores) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        const spread = (k - (car.cores - 1) * 0.5) * 0.95;
        const distBack = (2.7 + Math.floor(k / 3) * 0.85) * giantScale;
        const bob = Math.sin(elapsed * 6 + k * 1.1) * 0.18;
        m.position.set(
          car.x + backX * distBack + rightX * spread,
          car.y + 1.55 * giantScale + bob,
          car.z + backZ * distBack + rightZ * spread
        );
        m.rotation.y = elapsed * 4 + k;
        m.rotation.x = elapsed * 2.2;
      }
    }

    // 4. Sync Center Crate
    this.crateActive = crateActive;
    this.crateY = crateY;
    this.crateMesh.visible = crateActive;
    if (crateActive) {
      this.crateMesh.position.set(0, crateY + Math.sin(elapsed * 3) * 0.2, 0);
      this.crateMesh.rotation.y += dt * 1.8;
    }

    // 5. Sync Extraction Zones
    const isFinalOverdrive = timeRemaining <= MATCH.FINAL_OVERDRIVE_TIME;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7);
    for (let idx = 0; idx < this.extractVisuals.length; idx++) {
      const zCfg = BOUNTY.EXTRACTION_ZONES[idx];
      const activeZ = activeZones.find((z) => z.label === zCfg.label);
      const vis = this.extractVisuals[idx];
      vis.group.visible = Boolean(activeZ);
      if (!activeZ) continue;
      let maxRatio = 0;
      for (const car of cars) {
        if (car.alive && car.extractProgress > 0) {
          if (Math.hypot(car.x - zCfg.x, car.z - zCfg.z) <= BOUNTY.EXTRACTION_RADIUS + 2) {
            maxRatio = Math.max(maxRatio, Math.min(1, car.extractProgress / BOUNTY.EXTRACTION_HOLD_TIME));
          }
        }
      }
      const zoneColor = maxRatio > 0 ? '#ffe0a3' : isFinalOverdrive ? '#ffb238' : '#8fe0ea';
      vis.ringMat.color.set(zoneColor);
      vis.fillMat.color.set(zoneColor);
      vis.beaconMat.color.set(zoneColor);
      vis.beaconMat.opacity = 0.3 + pulse * 0.15 + maxRatio * 0.14;
      vis.fillMesh.scale.setScalar(Math.max(0.12, maxRatio));
    }
  }

  spawnXP(x: number, z: number, count: number, valueEach = 18) {
    for (let i = 0; i < count; i++) {
      if (this.orbs.length > 65) {
        const old = this.orbs.shift()!;
        this.group.remove(old.mesh);
      }
      const a = Math.random() * Math.PI * 2;
      const r = 0.8 + Math.random() * 2.4;
      const ox = x + Math.cos(a) * r;
      const oz = z + Math.sin(a) * r;
      const mesh = new THREE.Mesh(this.orbGeo, this.orbMat);
      mesh.position.set(ox, 0.65, oz);
      this.group.add(mesh);
      this.orbs.push({ x: ox, z: oz, value: valueEach, life: 20, mesh });
    }
  }

  getOrbPositions(): { x: number; z: number }[] {
    return this.orbs;
  }

  update(
    dt: number,
    elapsed: number,
    timeRemaining: number,
    cars: CarEntity[],
    cb: PowerupCallbacks
  ) {
    // 1. Update XP Orbs & magnetize to nearby cars
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.life -= dt;
      o.mesh.rotation.y += dt * 3.5;
      o.mesh.position.y = 0.65 + Math.sin(elapsed * 4 + i) * 0.15;

      let picked = o.life <= 0;
      if (!picked) {
        for (const car of cars) {
          if (!car.alive) continue;
          const dx = car.x - o.x;
          const dz = car.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d < 5.5) {
            o.x += (dx / Math.max(0.1, d)) * 18 * dt;
            o.z += (dz / Math.max(0.1, d)) * 18 * dt;
            o.mesh.position.x = o.x;
            o.mesh.position.z = o.z;
          }
          if (d < car.spec.radius + 0.8) {
            cb.onXPPickup(car, o.value);
            picked = true;
            break;
          }
        }
      }

      if (picked) {
        this.group.remove(o.mesh);
        this.orbs.splice(i, 1);
      }
    }

    // 1b. Update Dropped Bounty Core Orbs
    for (let i = this.coreOrbs.length - 1; i >= 0; i--) {
      const c = this.coreOrbs[i];
      c.life -= dt;
      c.mesh.rotation.y += dt * 3.2;
      c.mesh.rotation.x += dt * 1.4;
      c.mesh.position.y = 1.15 + Math.sin(elapsed * 4.5 + i) * 0.25;

      let picked = c.life <= 0;
      if (!picked) {
        for (const car of cars) {
          if (!car.alive || car.cores >= BOUNTY.MAX_CORES) continue;
          const dx = car.x - c.x;
          const dz = car.z - c.z;
          const d = Math.hypot(dx, dz);
          if (d < 8.0) {
            c.x += (dx / Math.max(0.1, d)) * 22 * dt;
            c.z += (dz / Math.max(0.1, d)) * 22 * dt;
            c.mesh.position.x = c.x;
            c.mesh.position.z = c.z;
          }
          if (d < car.spec.radius + 1.25) {
            cb.onCorePickup(car);
            picked = true;
            break;
          }
        }
      }

      if (picked) {
        this.group.remove(c.mesh);
        this.coreOrbs.splice(i, 1);
      }
    }

    // 1c. Update Carried Core Visuals trailing behind each car
    for (const car of cars) {
      let pool = this.carriedCoreMeshes.get(car.id);
      if (!pool) {
        pool = [];
        for (let k = 0; k < BOUNTY.MAX_CORES; k++) {
          const m = new THREE.Mesh(this.carriedCoreGeo, this.carriedCoreMat);
          m.visible = false;
          this.group.add(m);
          pool.push(m);
        }
        this.carriedCoreMeshes.set(car.id, pool);
      }

      const backX = -Math.sin(car.yaw);
      const backZ = -Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      const giantScale = car.giantTimer > 0 ? 1.5 : 1.0;

      for (let k = 0; k < BOUNTY.MAX_CORES; k++) {
        const m = pool[k];
        if (!car.alive || k >= car.cores) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        const spread = (k - (car.cores - 1) * 0.5) * 0.95;
        const distBack = (2.7 + Math.floor(k / 3) * 0.85) * giantScale;
        const bob = Math.sin(elapsed * 6 + k * 1.1) * 0.18;
        m.position.set(
          car.x + backX * distBack + rightX * spread,
          car.y + 1.55 * giantScale + bob,
          car.z + backZ * distBack + rightZ * spread
        );
        m.rotation.y = elapsed * 4 + k;
        m.rotation.x = elapsed * 2.2;
      }
    }

    // 1d. Alternating West / East Extraction Zones (BOTH open simultaneously in Final Overdrive!)
    const isFinalOverdrive = timeRemaining <= MATCH.FINAL_OVERDRIVE_TIME;
    this.finalOverdriveActive = isFinalOverdrive;

    if (isFinalOverdrive) {
      this.extractActive = true;
      this.extractTimeLeft = timeRemaining;
    } else if (!this.extractActive) {
      this.nextExtractTimer -= dt;
      if (this.nextExtractTimer <= 0) {
        this.extractActive = true;
        this.extractTimeLeft = BOUNTY.EXTRACTION_DURATION;
        const zCfg = BOUNTY.EXTRACTION_ZONES[this.extractZoneIdx];
        cb.onExtractionOpen(zCfg.label, BOUNTY.EXTRACTION_DURATION);
      }
    } else {
      this.extractTimeLeft -= dt;
      if (this.extractTimeLeft <= 0) {
        this.extractActive = false;
        this.extractZoneIdx = (this.extractZoneIdx + 1) % BOUNTY.EXTRACTION_ZONES.length;
        this.nextExtractTimer = BOUNTY.EXTRACTION_INTERVAL;
        for (const car of cars) car.extractProgress = 0;
      }
    }

    const activeIndices = isFinalOverdrive
      ? [0, 1]
      : this.extractActive
      ? [this.extractZoneIdx]
      : [];

    const zoneMaxRatios = [0, 0];
    if (activeIndices.length > 0) {
      for (const car of cars) {
        if (!car.alive || car.cores <= 0) {
          car.extractProgress = 0;
          continue;
        }
        let inZoneIdx = -1;
        for (const idx of activeIndices) {
          const zCfg = BOUNTY.EXTRACTION_ZONES[idx];
          if (Math.hypot(car.x - zCfg.x, car.z - zCfg.z) <= BOUNTY.EXTRACTION_RADIUS) {
            inZoneIdx = idx;
            break;
          }
        }
        if (inZoneIdx >= 0) {
          car.extractProgress += dt;
          const ratio = Math.min(1, car.extractProgress / BOUNTY.EXTRACTION_HOLD_TIME);
          zoneMaxRatios[inZoneIdx] = Math.max(zoneMaxRatios[inZoneIdx], ratio);
          cb.onExtractTick(car, ratio);
          if (car.extractProgress >= BOUNTY.EXTRACTION_HOLD_TIME) {
            car.extractProgress = 0;
            cb.onExtractComplete(car);
          }
        } else {
          car.extractProgress = Math.max(0, car.extractProgress - dt * 1.5);
        }
      }
    }

    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 7);
    for (let idx = 0; idx < this.extractVisuals.length; idx++) {
      const vis = this.extractVisuals[idx];
      const isOpen = activeIndices.includes(idx);
      vis.group.visible = isOpen;
      if (!isOpen) continue;
      const ratio = zoneMaxRatios[idx];
      const urgent = !isFinalOverdrive && this.extractTimeLeft <= 3.5;
      const zoneColor = ratio > 0 ? '#ffe0a3' : isFinalOverdrive ? '#ffb238' : urgent ? '#ffb238' : '#8fe0ea';
      vis.ringMat.color.set(zoneColor);
      vis.fillMat.color.set(zoneColor);
      vis.beaconMat.color.set(zoneColor);
      vis.beaconMat.opacity = 0.3 + pulse * 0.15 + ratio * 0.14;
      vis.fillMesh.scale.setScalar(Math.max(0.12, ratio));
    }

    // 2. Center Gift Crate Timer & Drop
    if (!this.crateActive) {
      this.nextCrateTimer -= dt;
      if (!this.announcedSoon && this.nextCrateTimer <= MATCH.POWERUP_COUNTDOWN) {
        this.announcedSoon = true;
        cb.onPowerupSpawnSoon();
      }
      if (this.nextCrateTimer <= 0) {
        this.crateActive = true;
        this.crateY = 24;
        this.crateMesh.visible = true;
        this.crateMesh.position.set(0, this.crateY, 0);
        cb.onPowerupSpawned();
      }
    } else {
      if (this.crateY > 1.3) {
        this.crateY = Math.max(1.3, this.crateY - 12 * dt);
      }
      this.crateMesh.position.set(0, this.crateY + Math.sin(elapsed * 3) * 0.2, 0);
      this.crateMesh.rotation.y += dt * 1.8;

      if (this.crateY <= 1.8) {
        for (const car of cars) {
          if (!car.alive) continue;
          if (Math.hypot(car.x, car.z) < car.spec.radius + 2.0) {
            const types: PowerUpType[] = ['giant', 'bomb_rain', 'reflect_shield', 'emp'];
            const chosen = types[Math.floor(Math.random() * types.length)];
            const info = POWERUP_INFO[chosen];

            if (chosen === 'giant') {
              car.giantTimer = info.duration;
            } else if (chosen === 'reflect_shield') {
              car.reflectTimer = info.duration;
            } else if (chosen === 'bomb_rain') {
              car.bombRainTimer = info.duration;
              car.bombTickTimer = 0.1;
            } else if (chosen === 'emp') {
              cb.onEMPBlast(car);
            }

            cb.onPowerupPickup(car, chosen);
            this.crateActive = false;
            this.crateMesh.visible = false;
            this.nextCrateTimer = MATCH.POWERUP_INTERVAL;
            this.announcedSoon = false;
            break;
          }
        }
      }
    }

    // 3. Active Bomb Rain Powerup
    for (const car of cars) {
      if (!car.alive || car.bombRainTimer <= 0) continue;
      car.bombRainTimer = Math.max(0, car.bombRainTimer - dt);
      car.bombTickTimer -= dt;
      if (car.bombTickTimer <= 0) {
        car.bombTickTimer = 0.85;
        const enemies = cars.filter((c) => c.alive && c.id !== car.id);
        if (enemies.length > 0) {
          const target = enemies[Math.floor(Math.random() * enemies.length)];
          cb.onSpawnBomb(
            car.id,
            target.x + (Math.random() - 0.5) * 3.5,
            target.z + (Math.random() - 0.5) * 3.5
          );
        }
      }
    }
  }
}
