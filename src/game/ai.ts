import { ARENA, BOUNTY } from '../config/constants';
import { ElectricTrapInstance } from '../models/props';
import { ActiveExtractionZone } from './powerups';
import { CarEntity } from './types';

export function updateBotAI(
  bot: CarEntity,
  allCars: CarEntity[],
  traps: ElectricTrapInstance[],
  xpOrbs: { x: number; z: number }[],
  coreOrbs: { x: number; z: number }[],
  crateAvailable: boolean,
  extractionZones: ActiveExtractionZone[],
  mostWantedId: string | null,
  dt: number
) {
  if (!bot.alive) return;

  // Periodic strafe direction flip
  bot.aiStrafeTimer -= dt;
  if (bot.aiStrafeTimer <= 0) {
    bot.aiStrafeTimer = 1.8 + Math.random() * 1.8;
    bot.aiStrafeSign = Math.random() > 0.5 ? 1 : -1;
  }

  // Anti-stuck detection
  const curSpeed = Math.hypot(bot.vx, bot.vz);
  if (bot.aiReverseTimer > 0) {
    bot.aiReverseTimer -= dt;
    bot.input.moveX = Math.sin(bot.yaw + bot.aiReverseDir) * -1;
    bot.input.moveZ = Math.cos(bot.yaw + bot.aiReverseDir) * -1;
    bot.input.nitro = false;
    bot.input.fire = true;
    return;
  }

  if (curSpeed < 2.2 && bot.stunTimer <= 0) {
    bot.aiStuckTimer += dt;
    if (bot.aiStuckTimer > 0.85) {
      bot.aiStuckTimer = 0;
      bot.aiReverseTimer = 0.65;
      bot.aiReverseDir = (Math.random() > 0.5 ? 1 : -1) * 0.9;
      return;
    }
  } else {
    bot.aiStuckTimer = Math.max(0, bot.aiStuckTimer - dt * 2);
  }

  let steerX = 0;
  let steerZ = 0;
  let wantsNitro = false;
  let wantsFire = false;

  // 1. AVOID_HAZARD (Highest Priority)
  // Avoid walls
  if (Math.abs(bot.x) > ARENA.HALF_W - 6) steerX += -Math.sign(bot.x) * 2.2;
  if (Math.abs(bot.z) > ARENA.HALF_D - 6) steerZ += -Math.sign(bot.z) * 2.2;

  // Avoid warning / active electric traps
  for (const tr of traps) {
    if (tr.state === 'idle') continue;
    const dx = bot.x - tr.x;
    const dz = bot.z - tr.z;
    const d = Math.hypot(dx, dz);
    if (d < 6.5 && d > 0.01) {
      steerX += (dx / d) * 3.2;
      steerZ += (dz / d) * 3.2;
    }
  }

  // 2. EXTRACT_CORES (Pick nearest open Extraction Zone if carrying >= 2 cores)
  let nearestZone: ActiveExtractionZone | null = null;
  let nearestZoneD = Infinity;
  for (const z of extractionZones) {
    const d = Math.hypot(z.x - bot.x, z.z - bot.z);
    if (d < nearestZoneD) {
      nearestZoneD = d;
      nearestZone = z;
    }
  }

  if (nearestZone && bot.cores >= 2) {
    const dx = nearestZone.x - bot.x;
    const dz = nearestZone.z - bot.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > nearestZone.radius * 0.65) {
      steerX += (dx / d) * 2.8;
      steerZ += (dz / d) * 2.8;
      wantsNitro = d > 30 && bot.nitro > 35;
    } else {
      // Orbit gently inside Extraction Zone to hold position
      const perpX = -dz / d;
      const perpZ = dx / d;
      steerX += perpX * 0.7 + (dx / d) * 0.4;
      steerZ += perpZ * 0.7 + (dz / d) * 0.4;
      wantsNitro = false;
    }
    wantsFire = true;
  } else {
    // 3. PICKUP_DROPPED_CORES (High priority if not full)
    let nearCore: { x: number; z: number } | null = null;
    let nearCoreD = 48;
    if (bot.cores < BOUNTY.MAX_CORES) {
      for (const c of coreOrbs) {
        const d = Math.hypot(c.x - bot.x, c.z - bot.z);
        if (d < nearCoreD) {
          nearCoreD = d;
          nearCore = c;
        }
      }
    }

    if (nearCore) {
      const dx = nearCore.x - bot.x;
      const dz = nearCore.z - bot.z;
      const d = Math.hypot(dx, dz) || 1;
      steerX += (dx / d) * 2.4;
      steerZ += (dz / d) * 2.4;
      wantsNitro = d > 18 && bot.nitro > 45;
      wantsFire = true;
    } else if (crateAvailable && Math.hypot(bot.x, bot.z) < 140) {
      // 4. CHASE_POWERUP (Expanded to 140 units for grand 320x216 arena)
      const d = Math.hypot(bot.x, bot.z) || 1;
      steerX += (-bot.x / d) * 2.4;
      steerZ += (-bot.z / d) * 2.4;
      wantsNitro = d > 28 && bot.nitro > 35;
      wantsFire = true;
    } else {
      // 5. COMBAT: prioritize Most Wanted target & low HP enemies
      let bestTarget: CarEntity | null = null;
      let bestScore = Infinity;
      for (const other of allCars) {
        if (other.id === bot.id || !other.alive) continue;
        const d = Math.hypot(other.x - bot.x, other.z - bot.z);
        const hpFactor = other.hp / other.maxHp;
        const bountyDiscount =
          other.id === mostWantedId ? -65 : other.cores > 0 ? -other.cores * 12 : 0;
        const score = d + hpFactor * 12 + bountyDiscount;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = other;
        }
      }

      if (bestTarget) {
        const dx = bestTarget.x - bot.x;
        const dz = bestTarget.z - bot.z;
        const dist = Math.hypot(dx, dz) || 1;
        const nx = dx / dist;
        const nz = dz / dist;

        wantsFire = dist < bot.spec.weaponRange + 2;

        const isBrawler =
          bot.spec.id === 'tank' || bot.spec.id === 'monster' || bot.giantTimer > 0;

        if (isBrawler) {
          // Charge & Ram
          steerX += nx * 1.4;
          steerZ += nz * 1.4;
          if (dist < 18 && bot.nitro > 40) wantsNitro = true;
        } else {
          // Strafe at medium range
          const idealDist = bot.spec.weaponRange * 0.62;
          const radial = dist > idealDist ? 0.9 : dist < idealDist * 0.6 ? -0.9 : 0;
          const perpX = -nz * bot.aiStrafeSign;
          const perpZ = nx * bot.aiStrafeSign;
          steerX += nx * radial + perpX * 1.05;
          steerZ += nz * radial + perpZ * 1.05;
          if (dist > 45 && bot.nitro > 55) wantsNitro = true;
        }
      }

      // 6. COLLECT_XP (if nearby orb)
      let nearOrb: { x: number; z: number } | null = null;
      let nearOrbD = 14;
      for (const orb of xpOrbs) {
        const d = Math.hypot(orb.x - bot.x, orb.z - bot.z);
        if (d < nearOrbD) {
          nearOrbD = d;
          nearOrb = orb;
        }
      }
      if (nearOrb) {
        const dx = nearOrb.x - bot.x;
        const dz = nearOrb.z - bot.z;
        const d = Math.hypot(dx, dz) || 1;
        steerX += (dx / d) * 0.9;
        steerZ += (dz / d) * 0.9;
      }
    }
  }

  const mag = Math.hypot(steerX, steerZ);
  if (mag > 0.01) {
    bot.input.moveX = steerX / mag;
    bot.input.moveZ = steerZ / mag;
  } else {
    bot.input.moveX = 0;
    bot.input.moveZ = 0;
  }
  bot.input.nitro = wantsNitro;
  bot.input.fire = wantsFire;
}
