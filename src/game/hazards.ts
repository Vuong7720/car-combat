import * as THREE from 'three';
import { MATCH, PHYSICS } from '../config/constants';
import { ElectricTrapInstance, SpringPadInstance } from '../models/props';
import { CarEntity } from './types';

export interface HazardCallbacks {
  onSpringLaunch: (car: CarEntity) => void;
  onTrapHit: (car: CarEntity) => void;
  onRingDamage: (car: CarEntity, dmg: number) => void;
}

export class HazardSystem {
  private ringMesh: THREE.Mesh;
  private ringRadius = 56;
  private trapCooldowns = new Map<string, number>();

  constructor(scene: THREE.Scene) {
    const ringGeo = new THREE.CylinderGeometry(1, 1, 5.5, 48, 1, true);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ff2a55',
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.position.y = 2.75;
    this.ringMesh.visible = false;
    scene.add(this.ringMesh);
  }

  getRingRadius(timeRemaining: number): number {
    if (timeRemaining > MATCH.SUDDEN_DEATH_TIME) {
      return 190;
    }
    const t = 1 - Math.max(0, timeRemaining) / MATCH.SUDDEN_DEATH_TIME;
    return THREE.MathUtils.lerp(178, MATCH.MIN_RING_RADIUS, t);
  }

  update(
    dt: number,
    timeRemaining: number,
    cars: CarEntity[],
    springPads: SpringPadInstance[],
    electricTraps: ElectricTrapInstance[],
    cb: HazardCallbacks
  ) {
    // Decay trap hit cooldowns
    for (const [key, val] of this.trapCooldowns.entries()) {
      if (val - dt <= 0) this.trapCooldowns.delete(key);
      else this.trapCooldowns.set(key, val - dt);
    }

    // Sudden Death Ring
    const suddenDeath = timeRemaining <= MATCH.SUDDEN_DEATH_TIME;
    this.ringMesh.visible = suddenDeath;
    if (suddenDeath) {
      this.ringRadius = this.getRingRadius(timeRemaining);
      this.ringMesh.scale.set(this.ringRadius, 1, this.ringRadius);
      (this.ringMesh.material as THREE.MeshBasicMaterial).opacity =
        0.26 + 0.1 * Math.sin(performance.now() * 0.008);
    }

    for (const car of cars) {
      if (!car.alive) continue;

      // Spring Pads (only when near ground)
      if (car.y < 0.5 && car.vy <= 0.5) {
        for (const sp of springPads) {
          const d = Math.hypot(car.x - sp.x, car.z - sp.z);
          if (d < sp.radius + 0.6) {
            car.vy = 19.5;
            car.vx = sp.dirX * 30;
            car.vz = sp.dirZ * 30;
            sp.popAnim = 1.0;
            cb.onSpringLaunch(car);
            break;
          }
        }
      }

      // Electric Traps (ignored if jumping above clearance)
      if (car.y < PHYSICS.AIR_CLEARANCE_Y) {
        for (let idx = 0; idx < electricTraps.length; idx++) {
          const tr = electricTraps[idx];
          if (tr.state !== 'active') continue;
          if (
            Math.abs(car.x - tr.x) < tr.w * 0.5 + 0.6 &&
            Math.abs(car.z - tr.z) < tr.d * 0.5 + 0.6
          ) {
            const cdKey = `${car.id}_${idx}`;
            if (!this.trapCooldowns.has(cdKey)) {
              this.trapCooldowns.set(cdKey, 1.0);
              car.stunTimer = Math.max(car.stunTimer, 0.8);
              cb.onTrapHit(car);
            }
          }
        }
      }

      // Sudden Death Ring continuous damage
      if (suddenDeath) {
        const distFromCenter = Math.hypot(car.x, car.z);
        if (distFromCenter > this.ringRadius) {
          cb.onRingDamage(car, 20 * dt);
        }
      }
    }
  }
}
