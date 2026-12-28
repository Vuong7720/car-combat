import * as THREE from 'three';
import { PHYSICS } from '../config/constants';
import { ElectricTrapInstance, SpringPadInstance } from '../models/props';
import { CarEntity } from './types';

export interface HazardCallbacks {
  onSpringLaunch: (car: CarEntity) => void;
  onTrapHit: (car: CarEntity) => void;
}

export class HazardSystem {
  private trapCooldowns = new Map<string, number>();

  constructor(_scene: THREE.Scene) {}

  update(
    dt: number,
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
    }
  }
}
