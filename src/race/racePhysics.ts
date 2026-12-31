import * as THREE from 'three';
import { RACE_CONFIG } from './raceConstants';
import { RaceTrackSpline } from './trackSpline';
import { advanceMotion } from './raceNet';
import { RaceCarEntity, TrackSample } from './raceTypes';

export interface RacePhysicsCallbacks {
  onDriftSparks: (car: RaceCarEntity, tier: 1 | 2 | 3) => void;
  onMiniTurboRelease: (car: RaceCarEntity, tier: 1 | 2 | 3) => void;
  onBoostPad: (car: RaceCarEntity) => void;
  onJumpRamp: (car: RaceCarEntity) => void;
  onWallScrape: (car: RaceCarEntity, x: number, y: number, z: number, impact: number) => void;
  onCarBump: (a: RaceCarEntity, b: RaceCarEntity, x: number, y: number, z: number) => void;
  /** A star or shield car touched this one. */
  onRam: (victim: RaceCarEntity) => void;
  onLapComplete: (car: RaceCarEntity, newLap: number) => void;
  onFinishRace: (car: RaceCarEntity) => void;
}

function wrapAngle(a: number): number {
  let res = ((a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (res < -Math.PI) res += Math.PI * 2;
  return res;
}

/** Suspension lean, attitude over the road and wheels: everything the player sees of the car's motion. */
function poseCar(car: RaceCarEntity, sample: TrackSample, surfaceY: number, prevSpeed: number, dt: number, elapsed: number) {
  const longAccel = (car.speed - prevSpeed) / Math.max(0.008, dt);
  const targetSuspPitch = car.airborne ? 0 : THREE.MathUtils.clamp(-longAccel * 0.0024, -0.085, 0.085);
  const lateralG = car.yawVel * Math.min(car.speed, 65) * 0.0026;
  const targetSuspRoll = car.airborne ? 0 : THREE.MathUtils.clamp(-lateralG - car.lateralVel * 0.007, -0.18, 0.18);

  car.suspPitch = THREE.MathUtils.lerp(car.suspPitch, targetSuspPitch, dt * 8.5);
  car.suspRoll = THREE.MathUtils.lerp(car.suspRoll, targetSuspRoll, dt * 8.0);

  // Airborne pitch smoothly follows true parabolic flight trajectory atan2(vy, speed)!
  const roadPitch = car.airborne
    ? THREE.MathUtils.clamp(-Math.atan2(car.vy, Math.max(18, Math.abs(car.speed))) * 0.85, -0.32, 0.24)
    : -Math.asin(THREE.MathUtils.clamp(sample.tangent.y, -0.5, 0.5));
  const roadRoll = car.airborne ? 0 : sample.bankAngle * 0.85;

  car.pitch = THREE.MathUtils.lerp(car.pitch, roadPitch + car.suspPitch, dt * (car.airborne ? 5.5 : 10));
  car.roll = THREE.MathUtils.lerp(car.roll, roadRoll + car.suspRoll, dt * 9);

  const slipVisualYaw = THREE.MathUtils.clamp(-car.lateralVel * 0.014, -0.22, 0.22);
  car.rig.root.position.set(car.x, car.y + Math.max(-0.22, car.hopOffset), car.z);
  car.rig.bodyGroup.rotation.order = 'YXZ';
  car.rig.bodyGroup.rotation.set(car.pitch, car.yaw + slipVisualYaw + car.spinAngle, car.roll);
  car.rig.updateVisuals(
    dt,
    elapsed,
    Math.abs(car.speed),
    car.steerVisual,
    car.boostTimer > 0 || car.starTimer > 0,
    car.airborne ? Math.max(0, car.y - surfaceY) : Math.max(0, car.hopOffset)
  );
}

/** Carry a car owned by another machine along its last known motion and ease out the error. */
function stepRemoteCar(car: RaceCarEntity, track: RaceTrackSpline, dt: number, elapsed: number) {
  const net = car.net!;
  net.age += dt;
  // Without news for half a second, hold still rather than drive through the scenery.
  if (net.age < 0.5) {
    advanceMotion(net, dt);
    car.x += net.vx * dt;
    car.z += net.vz * dt;
  }
  const jump = Math.hypot(net.x - car.x, net.z - car.z) > 16;
  const ease = jump ? 1 : 1 - Math.exp(-9 * dt);
  car.x += (net.x - car.x) * ease;
  car.z += (net.z - car.z) * ease;
  car.yaw = wrapAngle(car.yaw + wrapAngle(net.yaw - car.yaw) * (jump ? 1 : 1 - Math.exp(-12 * dt)));
  car.vx = net.vx;
  car.vz = net.vz;

  const proj = track.project(car.x, car.z, jump ? undefined : car.splineIdx);
  car.splineIdx = proj.sample.index;
  car.splineT = proj.t;
  car.lateralOffset = proj.lateralOffset;
  const targetY = car.airborne ? net.y : proj.surfaceY;
  car.y = THREE.MathUtils.lerp(car.y, targetY, jump ? 1 : Math.min(1, dt * 14));

  car.steerVisual = THREE.MathUtils.lerp(car.steerVisual, -car.steerAngle, dt * 11);
  car.spinAngle = car.spinTimer > 0 ? car.spinAngle + dt * 12.5 : THREE.MathUtils.lerp(car.spinAngle, 0, dt * 10);
  poseCar(car, proj.sample, proj.surfaceY, car.speed, dt, elapsed);
}

/**
 * Realistic Sim-Arcade Vehicle Physics:
 * - Engine torque curve + quadratic aerodynamic drag + rolling resistance + slope gravity
 * - True longitudinal & lateral velocity decomposition with tire slip and weight transfer
 * - Manual-only Drift (Shift or Brake+Steer) — NO surprise auto-boosts when cornering normally!
 * - Realistic parabolic ramp jumps scaled by entry speed, with damped suspension landing
 */
export function stepRacePhysics(
  cars: RaceCarEntity[],
  track: RaceTrackSpline,
  dt: number,
  elapsed: number,
  raceStarted: boolean,
  cb: RacePhysicsCallbacks
) {
  for (const car of cars) {
    // Decrement timers
    if (car.boostTimer > 0) car.boostTimer = Math.max(0, car.boostTimer - dt);
    if (car.starTimer > 0) car.starTimer = Math.max(0, car.starTimer - dt);
    if (car.shieldTimer > 0) car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    if (car.spinTimer > 0) car.spinTimer = Math.max(0, car.spinTimer - dt);
    if (car.shrinkTimer > 0) car.shrinkTimer = Math.max(0, car.shrinkTimer - dt);
    if (car.hitFlashTimer > 0) {
      car.hitFlashTimer = Math.max(0, car.hitFlashTimer - dt);
      car.rig.setHitFlash(car.hitFlashTimer > 0);
    }
    if (car.invulnTimer > 0) car.invulnTimer = Math.max(0, car.invulnTimer - dt);
    if (car.lockedByWarning > 0) car.lockedByWarning = Math.max(0, car.lockedByWarning - dt);

    const targetScale = car.shrinkTimer > 0 ? 0.64 : 1.0;
    const nextScale = THREE.MathUtils.lerp(car.rig.root.scale.x, targetScale, dt * 8);
    car.rig.root.scale.setScalar(nextScale);

    // Before GO!, stay planted on starting grid
    if (!raceStarted) {
      const proj = track.project(car.x, car.z, car.splineIdx);
      car.splineIdx = proj.sample.index;
      car.rig.root.position.set(car.x, car.y, car.z);
      car.rig.bodyGroup.rotation.set(car.pitch, car.yaw, car.roll);
      car.rig.updateVisuals(dt, elapsed, car.input.throttle * 8, car.input.steer, false, 0);
      continue;
    }

    if (car.net) {
      stepRemoteCar(car, track, dt, elapsed);
      continue;
    }

    const isSpinning = car.spinTimer > 0;
    const spec = car.raceSpec;

    // 1. Continuous Spline Projection
    const prevT = car.splineT;
    const proj = track.project(car.x, car.z, car.splineIdx);
    const sample = proj.sample;
    car.splineIdx = sample.index;
    car.splineT = proj.t;
    car.lateralOffset = proj.lateralOffset;

    const surfaceY = proj.surfaceY;
    const maxLateral = sample.halfWidth + 0.45;
    car.offRoad = Math.abs(proj.lateralOffset) > sample.halfWidth - 0.15;

    // 2. Smooth Steering Wheel Inertia
    const targetSteer = isSpinning ? 0 : car.input.steer;
    const steerRateLimit = Math.abs(targetSteer) > Math.abs(car.steerAngle) ? 6.8 : 9.8;
    car.steerAngle = THREE.MathUtils.lerp(car.steerAngle, targetSteer, Math.min(1, dt * steerRateLimit));

    // 3. Manual Handbrake Drift (Shift key ONLY!) — S/Down is PURE BRAKE so releasing brake NEVER triggers surprise boost!
    const wantsDrift = car.input.drift;
    const canDrift =
      !isSpinning &&
      !car.airborne &&
      car.speed > 24 &&
      wantsDrift &&
      (car.driftDir !== 0 || Math.abs(car.steerAngle) > 0.2);

    if (canDrift) {
      if (car.driftDir === 0) {
        // The wheel lags behind the thumb, so read the direction being asked for, not the old one.
        const wanted = Math.abs(car.input.steer) > 0.2 ? car.input.steer : car.steerAngle;
        car.driftDir = wanted >= 0 ? 1 : -1;
        car.driftCharge = 0;
        car.driftTier = 0;
      }

      const sameDirBonus = Math.sign(car.steerAngle) === car.driftDir ? 1.25 : 0.65;
      car.driftCharge += dt * sameDirBonus;

      if (car.driftCharge >= RACE_CONFIG.DRIFT_TIER3_TIME) car.driftTier = 3;
      else if (car.driftCharge >= RACE_CONFIG.DRIFT_TIER2_TIME) car.driftTier = 2;
      else if (car.driftCharge >= RACE_CONFIG.DRIFT_TIER1_TIME) car.driftTier = 1;

      if (car.driftTier > 0 && Math.random() < 0.55) {
        cb.onDriftSparks(car, car.driftTier as 1 | 2 | 3);
      }
    } else if (car.driftDir !== 0) {
      // Only award Mini-Turbo when player intentionally drifted with Shift/Handbrake
      if (car.driftTier > 0 && !isSpinning) {
        const durations = [0, 0.7, 1.15, 1.65];
        const powers = [0, 0.20, 0.34, 0.46];
        const tier = car.driftTier as 1 | 2 | 3;
        car.boostTimer = Math.max(car.boostTimer, durations[tier] * spec.driftBoostMult);
        car.boostPower = Math.max(car.boostPower, powers[tier]);
        cb.onMiniTurboRelease(car, tier);
      }
      car.driftDir = 0;
      car.driftCharge = 0;
      car.driftTier = 0;
    }

    // 4. Realistic Angular Velocity & Speed-Sensitive Steering
    if (!isSpinning) {
      const absSpeed = Math.abs(car.speed);
      // Reduced steering authority while airborne (no magic mid-air turning)
      const airControl = car.airborne ? 0.14 : 1.0;
      const lowSpeedFactor = THREE.MathUtils.clamp(absSpeed / 12, 0, 1);
      const highSpeedDamp = THREE.MathUtils.lerp(1.0, 0.70, THREE.MathUtils.clamp((absSpeed - 24) / 48, 0, 1));
      const revSign = car.speed < -0.8 ? -1 : 1;

      let targetYawVel = 0;
      if (car.driftDir !== 0) {
        const adjust = car.steerAngle * 0.62;
        targetYawVel = -(car.driftDir * 0.48 + adjust) * spec.handling * 0.92 * highSpeedDamp;
      } else {
        targetYawVel = -car.steerAngle * spec.handling * 0.88 * lowSpeedFactor * highSpeedDamp * revSign;
      }

      const yawInertiaResp = ((car.driftDir !== 0 ? 5.8 : 7.8) / Math.sqrt(spec.weight)) * airControl;
      car.yawVel = THREE.MathUtils.lerp(car.yawVel, targetYawVel, Math.min(1, dt * yawInertiaResp));
      car.yaw = wrapAngle(car.yaw + car.yawVel * dt);
      car.steerVisual = THREE.MathUtils.lerp(car.steerVisual, -car.steerAngle, dt * 11);
    } else {
      car.yawVel = THREE.MathUtils.lerp(car.yawVel, 0, dt * 5);
      car.spinAngle += dt * 12.5;
      car.steerVisual = THREE.MathUtils.lerp(car.steerVisual, 0, dt * 8);
    }
    if (!isSpinning) {
      car.spinAngle = THREE.MathUtils.lerp(car.spinAngle, 0, dt * 10);
    }

    // 5. Force-Based Longitudinal & Lateral Tire Physics
    const prevSpeed = car.speed;
    const isBoosted = car.boostTimer > 0;
    const isStar = car.starTimer > 0;
    const kerbDrag = car.offRoad && !isBoosted && !isStar ? 0.92 : 1.0;
    const shrinkMult = car.shrinkTimer > 0 ? 0.68 : 1.0;
    const boostMult = isBoosted ? 1 + car.boostPower : 1.0;
    const starMult = isStar ? 1.32 : 1.0;

    const topSpeed = spec.topSpeed * kerbDrag * shrinkMult * Math.max(boostMult, starMult);

    const fwdX = Math.sin(car.yaw);
    const fwdZ = Math.cos(car.yaw);
    const rightX = Math.cos(car.yaw);
    const rightZ = -Math.sin(car.yaw);

    let forwardVel = car.vx * fwdX + car.vz * fwdZ;
    let lateralVel = car.vx * rightX + car.vz * rightZ;

    if (!car.airborne) {
      // Slope gravity: climbing hills pulls gently back, downhill gives natural momentum
      const slopeSin = THREE.MathUtils.clamp(sample.tangent.y, -0.35, 0.35);
      const slopeAccel = -RACE_CONFIG.GRAVITY * slopeSin * 0.42;

      // Quadratic aerodynamic drag + rolling resistance (smooth natural coasting!)
      const dragCoeff = spec.accel / (topSpeed * topSpeed);
      const aeroDrag = -Math.sign(forwardVel) * forwardVel * forwardVel * dragCoeff * 0.62;
      const rollingRes = -Math.sign(forwardVel) * (Math.abs(forwardVel) > 0.2 ? 2.4 : 0);

      let driveAccel = 0;
      if (isSpinning) {
        driveAccel = -Math.sign(forwardVel) * 26;
      } else {
        if (car.input.throttle > 0.05) {
          // Realistic torque curve: strong off-the-line pull, tapering smoothly near top speed
          const speedRatio = THREE.MathUtils.clamp(Math.max(0, forwardVel) / topSpeed, 0, 1.3);
          const torqueCurve = Math.max(0, 1.15 - speedRatio * 0.85);
          driveAccel += spec.accel * torqueCurve * car.input.throttle;
        }
        if (isBoosted || isStar) {
          // Smooth turbo thrust force (feels like real NOS/Turbo spooling, not teleporting!)
          const boostDeficit = Math.max(0, topSpeed - forwardVel);
          driveAccel += Math.min(48, boostDeficit * 2.4 + 14);
        }
        if (car.input.brake > 0.05) {
          if (forwardVel > 1.0) {
            driveAccel -= 54 * car.input.brake; // Firm progressive braking
          } else {
            driveAccel -= 22 * car.input.brake; // Reverse gear
          }
        }
        // Slight cornering tire scrub slows car naturally when sliding hard
        driveAccel -= Math.abs(lateralVel) * (car.driftDir !== 0 ? 0.35 : 0.22);
      }

      forwardVel += (driveAccel + slopeAccel + aeroDrag + rollingRes) * dt;
      forwardVel = THREE.MathUtils.clamp(forwardVel, -18, topSpeed * 1.08);
      if (car.input.throttle < 0.05 && car.input.brake < 0.05 && Math.abs(forwardVel) < 0.25) {
        forwardVel = 0;
      }
    } else {
      // Airborne: minimal air drag, preserves exact launch momentum!
      forwardVel *= Math.exp(-0.12 * dt);
    }

    // Lateral tire grip: real cornering slip & smooth oversteer during handbrake drift
    const lateralGrip = car.airborne ? 0.15 : car.driftDir !== 0 ? 2.15 : 5.4;
    lateralVel *= Math.exp(-lateralGrip * dt);
    lateralVel = THREE.MathUtils.clamp(lateralVel, -24, 24);

    car.speed = forwardVel;
    car.lateralVel = lateralVel;

    car.vx = fwdX * forwardVel + rightX * lateralVel;
    car.vz = fwdZ * forwardVel + rightZ * lateralVel;

    car.x += car.vx * dt;
    car.z += car.vz * dt;

    // 6. Realistic Vertical Physics & Spring-Damper Landing Suspension (NO free boost on landing!)
    if (car.hopOffset !== 0 || car.hopVel !== 0) {
      // Spring-damper suspension compression bounce
      const springK = 85;
      const dampC = 14;
      const springAcc = -springK * car.hopOffset - dampC * car.hopVel;
      car.hopVel += springAcc * dt;
      car.hopOffset += car.hopVel * dt;
      if (Math.abs(car.hopOffset) < 0.005 && Math.abs(car.hopVel) < 0.05) {
        car.hopOffset = 0;
        car.hopVel = 0;
      }
    }

    if (car.airborne) {
      car.vy -= RACE_CONFIG.GRAVITY * dt;
      car.y += car.vy * dt;
      if (car.y <= surfaceY) {
        const impactVy = Math.abs(car.vy);
        car.y = surfaceY;
        car.vy = 0;
        car.airborne = false;
        // Realistic suspension compression upon landing (no magic speed boost!)
        car.hopVel = -Math.min(5.2, impactVy * 0.28);
      }
    } else {
      // Follow road elevation smoothly
      car.y = THREE.MathUtils.lerp(car.y, surfaceY, Math.min(1, dt * 16));
      car.vy = 0;
    }

    // 7. Silky-Smooth Wall-Slide Constraint
    const reProj = track.project(car.x, car.z, car.splineIdx);
    const absLat = Math.abs(reProj.lateralOffset);
    if (absLat > maxLateral) {
      const sign = Math.sign(reProj.lateralOffset);
      const penetration = absLat - maxLateral;

      car.x -= reProj.rightX * sign * penetration;
      car.z -= reProj.rightZ * sign * penetration;

      const outDot = car.vx * (reProj.rightX * sign) + car.vz * (reProj.rightZ * sign);
      if (outDot > 0) {
        car.vx -= reProj.rightX * sign * outDot;
        car.vz -= reProj.rightZ * sign * outDot;

        const tangSpeed = car.vx * reProj.sample.tangent.x + car.vz * reProj.sample.tangent.z;
        car.speed = THREE.MathUtils.lerp(car.speed, Math.max(0, tangSpeed), Math.min(1, dt * 10));
        car.lateralVel = THREE.MathUtils.lerp(car.lateralVel, 0, Math.min(1, dt * 14));

        const trackYaw = Math.atan2(reProj.sample.tangent.x, reProj.sample.tangent.z);
        const noseIntoWall =
          Math.sin(car.yaw) * (reProj.rightX * sign) + Math.cos(car.yaw) * (reProj.rightZ * sign);
        if (noseIntoWall > 0) {
          const yawDiff = wrapAngle(trackYaw - car.yaw);
          car.yaw = wrapAngle(car.yaw + yawDiff * Math.min(1, dt * 7.5));
          car.yawVel *= Math.exp(-8 * dt);
        }

        if (outDot > 6.5) {
          cb.onWallScrape(
            car,
            car.x + reProj.rightX * sign * 1.4,
            car.y + 0.7,
            car.z + reProj.rightZ * sign * 1.4,
            outDot
          );
        }
      }
    }

    // 8. Boost Pads & Physical Parabolic Jump Ramps
    if (!car.airborne && elapsed - car.lastBoostPadTime > 0.75) {
      for (const pad of track.boostPads) {
        const dtSpline = Math.abs(reProj.t - pad.t);
        const wrappedDt = Math.min(dtSpline, 1 - dtSpline);
        if (wrappedDt < 0.0085) {
          const padLat = pad.lateralOffset * reProj.sample.halfWidth;
          if (Math.abs(reProj.lateralOffset - padLat) < pad.width * 0.68) {
            car.boostTimer = Math.max(car.boostTimer, 1.25);
            car.boostPower = Math.max(car.boostPower, 0.38);
            car.lastBoostPadTime = elapsed;
            cb.onBoostPad(car);
            break;
          }
        }
      }

      for (const ramp of track.jumpRamps) {
        const dtSpline = Math.abs(reProj.t - ramp.t);
        const wrappedDt = Math.min(dtSpline, 1 - dtSpline);
        if (wrappedDt < 0.0075 && car.speed > 18) {
          const rampLat = ramp.lateralOffset * reProj.sample.halfWidth;
          if (Math.abs(reProj.lateralOffset - rampLat) < ramp.width * 0.64) {
            // Launch vertical speed scales realistically with car's entry speed!
            const speedScale = THREE.MathUtils.clamp(car.speed / 54, 0.45, 1.22);
            car.airborne = true;
            car.vy = ramp.launchVy * speedScale;
            car.lastBoostPadTime = elapsed;
            cb.onJumpRamp(car);
            break;
          }
        }
      }
    }

    // 9. Checkpoints, Lap Counter & Wrong-Way Detection
    const alignment = fwdX * sample.tangent.x + fwdZ * sample.tangent.z;
    if (alignment < -0.35 && car.speed > 6) {
      car.wrongWayTimer += dt;
      car.wrongWay = car.wrongWayTimer > 0.65;
    } else {
      car.wrongWayTimer = 0;
      car.wrongWay = false;
    }

    if (car.splineT > 0.22 && car.splineT < 0.35) car.checkpointMask |= 1;
    if (car.splineT > 0.50 && car.splineT < 0.65) car.checkpointMask |= 2;
    if (car.splineT > 0.76 && car.splineT < 0.90) car.checkpointMask |= 4;

    if (prevT > 0.85 && car.splineT < 0.15 && car.checkpointMask === 7 && !car.finished) {
      car.checkpointMask = 0;
      if (car.lap >= RACE_CONFIG.TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = elapsed;
        car.lap = RACE_CONFIG.TOTAL_LAPS;
        cb.onFinishRace(car);
      } else {
        car.lap += 1;
        cb.onLapComplete(car, car.lap);
      }
    }

    if (car.finished) {
      car.totalProgress = RACE_CONFIG.TOTAL_LAPS + 10 - car.finishTime * 0.001;
    } else {
      const effectiveT = car.checkpointMask === 0 && car.splineT > 0.85 ? car.splineT - 1.0 : car.splineT;
      car.totalProgress = (car.lap - 1) + effectiveT;
    }

    // 10. Dynamic Suspension Pitch/Roll & Parabolic Airborne Attitude
    poseCar(car, sample, surfaceY, prevSpeed, dt, elapsed);
  }

  // 11. Car-to-Car Collisions
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (Math.abs(a.y - b.y) > 2.4) continue;

      const ra = a.spec.radius * (a.shrinkTimer > 0 ? 0.65 : 0.92);
      const rb = b.spec.radius * (b.shrinkTimer > 0 ? 0.65 : 0.92);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const minD = ra + rb;

      if (dist < minD && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minD - dist + 0.12;
        const wa = a.raceSpec.weight * (a.starTimer > 0 ? 2.5 : 1);
        const wb = b.raceSpec.weight * (b.starTimer > 0 ? 2.5 : 1);
        const totalW = wa + wb;

        // Each machine moves only the cars it simulates; the other half of the shove happens over there.
        if (!a.net) {
          a.x -= nx * overlap * (wb / totalW);
          a.z -= nz * overlap * (wb / totalW);
          a.vx -= nx * 10 * (wb / totalW);
          a.vz -= nz * 10 * (wb / totalW);
        }
        if (!b.net) {
          b.x += nx * overlap * (wa / totalW);
          b.z += nz * overlap * (wa / totalW);
          b.vx += nx * 10 * (wa / totalW);
          b.vz += nz * 10 * (wa / totalW);
        }

        const aCharged = a.starTimer > 0 || a.shieldTimer > 0;
        const bCharged = b.starTimer > 0 || b.shieldTimer > 0;
        if (aCharged && b.starTimer <= 0 && b.invulnTimer <= 0) cb.onRam(b);
        if (bCharged && a.starTimer <= 0 && a.invulnTimer <= 0) cb.onRam(a);

        cb.onCarBump(a, b, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 1.0, (a.z + b.z) * 0.5);
      }
    }
  }

  // 12. Live Ranking (1..8)
  const ranked = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
  ranked.forEach((c, idx) => {
    c.rank = idx + 1;
  });
}
