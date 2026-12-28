import * as THREE from 'three';
import { ARENA, BOUNTY, OVERDRIVE, PHYSICS } from '../config/constants';
import { BumperInstance, SweeperInstance } from '../models/props';
import { CarEntity } from './types';

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export interface PhysicsCallbacks {
  onBumperHit: (car: CarEntity, x: number, z: number) => void;
  onCarCollide: (a: CarEntity, b: CarEntity, impactSpeed: number, x: number, z: number) => void;
  onWallBounce: (car: CarEntity, impactSpeed: number) => void;
  onDriftSmoke: (car: CarEntity) => void;
  onNitroAbility: (car: CarEntity) => void;
}

/**
 * Constrain position inside the rounded-rectangle arena walls.
 */
export function resolveRoundedArenaWall(car: CarEntity, radius: number): number {
  const hw = ARENA.HALF_W - radius;
  const hd = ARENA.HALF_D - radius;
  const r = Math.max(1, ARENA.CORNER_RADIUS - radius);
  const ix = hw - r;
  const iz = hd - r;

  let hitSpeed = 0;

  // Check if in corner quadrant
  if (Math.abs(car.x) > ix && Math.abs(car.z) > iz) {
    const cx = Math.sign(car.x) * ix;
    const cz = Math.sign(car.z) * iz;
    const dx = car.x - cx;
    const dz = car.z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist > r && dist > 0.0001) {
      const nx = dx / dist;
      const nz = dz / dist;
      car.x = cx + nx * r;
      car.z = cz + nz * r;
      const vn = car.vx * nx + car.vz * nz;
      if (vn > 0) {
        hitSpeed = vn;
        car.vx -= 1.55 * vn * nx;
        car.vz -= 1.55 * vn * nz;
      }
    }
  } else {
    if (car.x > hw) {
      car.x = hw;
      if (car.vx > 0) {
        hitSpeed = car.vx;
        car.vx = -car.vx * 0.55;
      }
    } else if (car.x < -hw) {
      car.x = -hw;
      if (car.vx < 0) {
        hitSpeed = -car.vx;
        car.vx = -car.vx * 0.55;
      }
    }

    if (car.z > hd) {
      car.z = hd;
      if (car.vz > 0) {
        hitSpeed = Math.max(hitSpeed, car.vz);
        car.vz = -car.vz * 0.55;
      }
    } else if (car.z < -hd) {
      car.z = -hd;
      if (car.vz < 0) {
        hitSpeed = Math.max(hitSpeed, -car.vz);
        car.vz = -car.vz * 0.55;
      }
    }
  }

  return hitSpeed;
}

export function stepPhysics(
  cars: CarEntity[],
  bumpers: BumperInstance[],
  sweepers: SweeperInstance[],
  dt: number,
  elapsed: number,
  cb: PhysicsCallbacks
) {
  for (const car of cars) {
    if (!car.alive) continue;

    // Timers
    if (car.hitFlashTimer > 0) {
      car.hitFlashTimer = Math.max(0, car.hitFlashTimer - dt);
      car.rig.setHitFlash(car.hitFlashTimer > 0);
    }
    if (car.spawnShieldTimer > 0) car.spawnShieldTimer = Math.max(0, car.spawnShieldTimer - dt);
    if (car.stunTimer > 0) car.stunTimer = Math.max(0, car.stunTimer - dt);
    if (car.slowTimer > 0) car.slowTimer = Math.max(0, car.slowTimer - dt);
    if (car.giantTimer > 0) car.giantTimer = Math.max(0, car.giantTimer - dt);
    if (car.reflectTimer > 0) car.reflectTimer = Math.max(0, car.reflectTimer - dt);
    if (car.squashTimer > 0) car.squashTimer = Math.max(0, car.squashTimer - dt);

    // Shield visual
    if (car.reflectTimer > 0) {
      car.rig.setShield('reflect', elapsed);
    } else if (car.spawnShieldTimer > 0) {
      car.rig.setShield('spawn', elapsed);
    } else {
      car.rig.setShield('none', elapsed);
    }

    // Clean solid rigid-body scale (NO childish squash/bloat on collision!)
    const targetScale = car.giantTimer > 0 ? 1.5 : 1.0;
    const curScale = car.rig.root.scale.x;
    const nextScale = THREE.MathUtils.lerp(curScale, targetScale, dt * 8);
    car.rig.root.scale.setScalar(nextScale);

    const effectiveRadius = car.spec.radius * (car.giantTimer > 0 ? 1.5 : 1.0);
    const isStunned = car.stunTimer > 0;

    // Surface check: Outer Asphalt Overdrive Lane vs Inner Emerald Turf
    car.onOverdriveLane =
      Math.abs(car.x) > OVERDRIVE.INNER_HALF_W || Math.abs(car.z) > OVERDRIVE.INNER_HALF_D;

    // Movement & Nitro
    const moveMag = Math.hypot(car.input.moveX, car.input.moveZ);
    const wantsNitro = car.input.nitro && !isStunned && car.nitro > 4 && moveMag > 0.1;
    car.isUsingNitro = wantsNitro;

    if (wantsNitro) {
      car.nitro = Math.max(0, car.nitro - PHYSICS.NITRO_DRAIN * dt);
      if (car.dashCooldown <= 0 && car.weaponLevel >= 3) {
        if (car.spec.id === 'tank' || car.spec.id === 'rc') {
          cb.onNitroAbility(car);
        }
      }
    } else {
      const laneRegen = car.onOverdriveLane ? OVERDRIVE.NITRO_REGEN_MULT : 1.0;
      car.nitro = Math.min(
        PHYSICS.MAX_NITRO,
        car.nitro + PHYSICS.NITRO_REGEN * car.nitroRegenMult * laneRegen * dt
      );
    }

    const coreSpeedMult = Math.max(0.65, 1 - car.cores * BOUNTY.CORE_SPEED_PENALTY);
    const laneSpeedMult = car.onOverdriveLane ? OVERDRIVE.SPEED_MULT : 1.0;
    const slowMult = car.slowTimer > 0 ? 0.75 : 1.0;
    const maxSpeed =
      car.spec.speed *
      car.speedMult *
      coreSpeedMult *
      laneSpeedMult *
      slowMult *
      (wantsNitro ? car.spec.nitroSpeedMult : 1.0) *
      (car.giantTimer > 0 ? 1.12 : 1.0);

    if (!isStunned && moveMag > 0.05) {
      const dirX = car.input.moveX / moveMag;
      const dirZ = car.input.moveZ / moveMag;
      const desiredYaw = Math.atan2(dirX, dirZ);
      const angleDiff = shortestAngleDiff(car.yaw, desiredYaw);
      // Nitro trade-off: reduced steering agility during high-speed ram charge
      const effectiveTurn = car.spec.turnSpeed * (wantsNitro ? OVERDRIVE.NITRO_TURN_MULT : 1.0);
      const turnStep = Math.sign(angleDiff) * Math.min(Math.abs(angleDiff), effectiveTurn * dt);
      car.yaw += turnStep;
      car.steerVisual = THREE.MathUtils.clamp(angleDiff * 1.4, -1, 1);

      const curSpeedNow = Math.hypot(car.vx, car.vz);
      const isDrifting =
        car.y < 0.25 && !wantsNitro && Math.abs(angleDiff) > 0.65 && curSpeedNow > 8;

      // Apply real DRIFT_GRIP vs NORMAL_GRIP lateral velocity alignment
      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);
      const grip = isDrifting ? PHYSICS.DRIFT_GRIP : PHYSICS.NORMAL_GRIP;
      const alignAlpha = Math.min(1, grip * dt);
      const targetVx = fwdX * Math.max(curSpeedNow, maxSpeed * 0.45);
      const targetVz = fwdZ * Math.max(curSpeedNow, maxSpeed * 0.45);
      car.vx = THREE.MathUtils.lerp(car.vx, targetVx, alignAlpha * 0.45);
      car.vz = THREE.MathUtils.lerp(car.vz, targetVz, alignAlpha * 0.45);

      const accel = maxSpeed * 6.5;
      car.vx += fwdX * accel * dt;
      car.vz += fwdZ * accel * dt;

      // Drift reward: sharp drifting recharges Nitro!
      if (isDrifting) {
        car.nitro = Math.min(PHYSICS.MAX_NITRO, car.nitro + OVERDRIVE.DRIFT_NITRO_GAIN * dt);
      }

      // Drift smoke when turning sharply or using nitro
      if (car.y < 0.25 && (Math.abs(angleDiff) > 0.45 || wantsNitro)) {
        if (Math.random() < (wantsNitro ? 0.65 : 0.4)) {
          cb.onDriftSmoke(car);
        }
      }
    } else {
      car.steerVisual = THREE.MathUtils.lerp(car.steerVisual, 0, dt * 10);
    }

    // Clamp horizontal velocity to maxSpeed (unless knocked back faster, then decay smoothly)
    const curSpd = Math.hypot(car.vx, car.vz);
    if (curSpd > maxSpeed) {
      const damp = Math.max(maxSpeed, THREE.MathUtils.lerp(curSpd, maxSpeed, dt * 5.5));
      car.vx = (car.vx / curSpd) * damp;
      car.vz = (car.vz / curSpd) * damp;
    }

    // Ground friction
    const friction = moveMag > 0.05 && !isStunned ? 0.96 : 0.89;
    car.vx *= Math.pow(friction, dt * 60);
    car.vz *= Math.pow(friction, dt * 60);

    // 2.5D Vertical Physics (Spring Pads)
    if (car.y > 0 || car.vy !== 0) {
      car.vy -= PHYSICS.GRAVITY * dt;
      car.y += car.vy * dt;
      if (car.y <= 0) {
        car.y = 0;
        car.vy = 0;
        car.squashTimer = 0.14;
      }
    }

    // Integrate position
    car.x += car.vx * dt;
    car.z += car.vz * dt;

    // Wall collision
    const wallHit = resolveRoundedArenaWall(car, effectiveRadius);
    if (wallHit > 7) {
      car.squashTimer = 0.14;
      cb.onWallBounce(car, wallHit);
    }

    // Pinball Bumpers (ignored if flying high above them)
    if (car.y < PHYSICS.AIR_CLEARANCE_Y) {
      for (const b of bumpers) {
        const dx = car.x - b.x;
        const dz = car.z - b.z;
        const minDist = effectiveRadius + b.radius;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          car.x = b.x + nx * (minDist + 0.08);
          car.z = b.z + nz * (minDist + 0.08);
          const bounceSpeed = Math.max(26, Math.hypot(car.vx, car.vz) * 1.35);
          car.vx = nx * bounceSpeed;
          car.vz = nz * bounceSpeed;
          car.squashTimer = 0.16;
          b.hitAnim = 1.0;
          cb.onBumperHit(car, b.x + nx * b.radius, b.z + nz * b.radius);
        }
      }

      // Rotating Sweeper Bars
      for (const sw of sweepers) {
        const cos = Math.cos(-sw.angle);
        const sin = Math.sin(-sw.angle);
        const relX = car.x - sw.x;
        const relZ = car.z - sw.z;
        // Local space of bar (bar lies along local X axis [-length..length])
        const lx = relX * cos - relZ * sin;
        const lz = relX * sin + relZ * cos;
        const clampedX = THREE.MathUtils.clamp(lx, -sw.length, sw.length);
        const nearX = lx - clampedX;
        const nearZ = lz;
        const dist = Math.hypot(nearX, nearZ);
        const minD = effectiveRadius + 0.42;
        if (dist < minD && dist > 0.001) {
          const lnx = nearX / dist;
          const lnz = nearZ / dist;
          // Rotate normal back to world
          const wnx = lnx * cos + lnz * sin;
          const wnz = -lnx * sin + lnz * cos;
          car.x += wnx * (minD - dist + 0.05);
          car.z += wnz * (minD - dist + 0.05);
          car.vx += wnx * 18;
          car.vz += wnz * 18;
          car.squashTimer = 0.14;
        }
      }
    }

    // Update Three.js transform
    car.rig.root.position.set(car.x, 0, car.z);
    car.rig.bodyGroup.rotation.y = car.yaw;
    // Slight body roll when steering
    car.rig.bodyGroup.rotation.z = THREE.MathUtils.lerp(
      car.rig.bodyGroup.rotation.z,
      -car.steerVisual * 0.12,
      dt * 12
    );
    // Aim turret relative to body
    const relAim = shortestAngleDiff(car.yaw, car.aimYaw);
    car.rig.turretGroup.rotation.y = relAim;

    car.rig.updateVisuals(dt, elapsed, Math.hypot(car.vx, car.vz), car.steerVisual, wantsNitro, car.y);
  }

  // Car-to-Car Collisions
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (!a.alive) continue;
    const ra = a.spec.radius * (a.giantTimer > 0 ? 1.5 : 1.0);
    const ma = a.spec.mass * (a.giantTimer > 0 ? 2.4 : 1.0);

    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (!b.alive) continue;
      if (Math.abs(a.y - b.y) > 2.0) continue;

      const rb = b.spec.radius * (b.giantTimer > 0 ? 1.5 : 1.0);
      const mb = b.spec.mass * (b.giantTimer > 0 ? 2.4 : 1.0);

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const minD = ra + rb;

      if (dist < minD && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        // Clean separation with extra buffer so cars NEVER stick together
        const overlap = minD - dist + 0.14;

        const totalMass = ma + mb;
        a.x -= nx * overlap * (mb / totalMass);
        a.z -= nz * overlap * (mb / totalMass);
        b.x += nx * overlap * (ma / totalMass);
        b.z += nz * overlap * (ma / totalMass);

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        // Guarantee clean bounce-off separation even on low-speed grinding contact
        const effectiveApproach = Math.min(velAlongNormal, -9.0);
        const restitution = 0.72;
        const jImpulse = (-(1 + restitution) * effectiveApproach) / (1 / ma + 1 / mb);
        const ix = jImpulse * nx;
        const iz = jImpulse * nz;

        a.vx -= ix / ma;
        a.vz -= iz / ma;
        b.vx += ix / mb;
        b.vz += iz / mb;

        // Subtle tangential slide impulse to prevent nose-to-nose lockup
        const tx = -nz;
        const tz = nx;
        const slideDir = rvx * tx + rvz * tz >= 0 ? 1 : -1;
        a.vx -= tx * slideDir * 2.5;
        a.vz -= tz * slideDir * 2.5;
        b.vx += tx * slideDir * 2.5;
        b.vz += tz * slideDir * 2.5;

        const impactSpeed = -velAlongNormal;
        if (impactSpeed > 6.5) {
          cb.onCarCollide(a, b, impactSpeed, (a.x + b.x) * 0.5, (a.z + b.z) * 0.5);
        }
      }
    }
  }
}
