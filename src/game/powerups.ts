import * as THREE from 'three';
import { MATCH, POWERUP_INFO, PowerUpType } from '../config/constants';
import { CarEntity } from './types';

interface XPOrb {
  x: number;
  z: number;
  value: number;
  life: number;
  mesh: THREE.Mesh;
}

export interface PowerupCallbacks {
  onXPPickup: (car: CarEntity, amount: number) => void;
  onPowerupPickup: (car: CarEntity, type: PowerUpType) => void;
  onPowerupSpawnSoon: () => void;
  onPowerupSpawned: () => void;
  onSpawnBomb: (ownerId: string, x: number, z: number) => void;
  onEMPBlast: (owner: CarEntity) => void;
}

export class PowerupSystem {
  private orbs: XPOrb[] = [];
  private group = new THREE.Group();
  private orbGeo = new THREE.TorusGeometry(0.45, 0.16, 6, 12);
  private orbMat = new THREE.MeshStandardMaterial({
    color: '#ffe066',
    emissive: '#ff9f1c',
    emissiveIntensity: 1.3,
    metalness: 0.5,
    roughness: 0.25,
  });

  // Center Crate state
  private crateMesh: THREE.Group;
  private crateActive = false;
  private crateY = 0;
  private nextCrateTimer = 14;
  private announcedSoon = false;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    // Parachute Gift Crate
    this.crateMesh = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.2, 2.2),
      new THREE.MeshStandardMaterial({
        color: '#ff3b5c',
        emissive: '#ff3b5c',
        emissiveIntensity: 0.45,
        roughness: 0.3,
      })
    );
    const ribbon1 = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 2.3, 0.45),
      new THREE.MeshStandardMaterial({ color: '#ffe066', emissive: '#ffe066', emissiveIntensity: 0.5 })
    );
    const ribbon2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 2.3, 2.3),
      new THREE.MeshStandardMaterial({ color: '#ffe066', emissive: '#ffe066', emissiveIntensity: 0.5 })
    );
    this.crateMesh.add(box, ribbon1, ribbon2);
    this.crateMesh.visible = false;
    scene.add(this.crateMesh);
  }

  reset() {
    for (const o of this.orbs) {
      this.group.remove(o.mesh);
    }
    this.orbs = [];
    this.crateActive = false;
    this.crateMesh.visible = false;
    this.nextCrateTimer = 14;
    this.announcedSoon = false;
  }

  isCrateAvailable(): boolean {
    return this.crateActive && this.crateY <= 1.6;
  }

  getCountdown(): number {
    return !this.crateActive && this.nextCrateTimer <= MATCH.POWERUP_COUNTDOWN
      ? this.nextCrateTimer
      : 0;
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

  update(dt: number, elapsed: number, cars: CarEntity[], cb: PowerupCallbacks) {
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
