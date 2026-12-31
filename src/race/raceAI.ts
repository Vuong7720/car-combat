import * as THREE from 'three';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity } from './raceTypes';

function shortestAngle(from: number, to: number): number {
  let d = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const tmpTarget = new THREE.Vector3();

/**
 * Smart Racing AI:
 * - Follows spline racing line with dynamic lane weaving & mine avoidance
 * - Drifts through high-curvature corners to trigger Mini-Turbos
 * - Uses items tactically (rocket when rival ahead, oil mine when tailgated, shield when locked)
 * - Gentle, fair rubber-banding so races stay exciting to the final lap
 */
export function updateRaceAI(
  aiCars: RaceCarEntity[],
  allCars: RaceCarEntity[],
  /** Bots ease off or push to stay near this car. */
  pace: RaceCarEntity,
  track: RaceTrackSpline,
  mines: { x: number; z: number }[],
  dt: number
) {
  for (const car of aiCars) {
    if (car.isHuman) continue;

    car.input.throttle = 1;
    car.input.brake = 0;
    car.input.useItem = false;
    car.input.rearView = false;

    // Periodically shift preferred racing lane or aim toward nearby boost pads
    car.aiLaneTimer -= dt;
    if (car.aiLaneTimer <= 0) {
      car.aiLaneTimer = 2.0 + Math.random() * 2.5;
      car.aiTargetLaneOffset = (Math.random() - 0.5) * 14.0;
    }

    // Check if a boost pad is coming up shortly
    for (const pad of track.boostPads) {
      const ahead = ((pad.t - car.splineT + 1) % 1);
      if (ahead > 0.005 && ahead < 0.045) {
        const sPad = track.getSampleAtT(pad.t);
        car.aiTargetLaneOffset = pad.lateralOffset * sPad.halfWidth;
        break;
      }
    }

    // Avoid oil mines ahead
    for (const m of mines) {
      const dx = m.x - car.x;
      const dz = m.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 26) {
        const s = track.getSampleAtT(car.splineT);
        const mineLat = (m.x - s.pos.x) * s.right.x + (m.z - s.pos.z) * s.right.z;
        if (Math.abs(mineLat - car.lateralOffset) < 4.5) {
          car.aiTargetLaneOffset = mineLat > 0 ? -7.5 : 7.5;
        }
      }
    }

    car.aiLaneOffset = THREE.MathUtils.lerp(car.aiLaneOffset, car.aiTargetLaneOffset, dt * 2.4);

    // Look ahead along the track spline
    const lookAheadT = (car.splineT + 0.022) % 1;
    const lookSample = track.getSampleAtT(lookAheadT);
    const clampedLane = THREE.MathUtils.clamp(
      car.aiLaneOffset,
      -(lookSample.halfWidth - 2.6),
      lookSample.halfWidth - 2.6
    );
    track.getWorldPoint(lookAheadT, clampedLane, tmpTarget);

    const desiredYaw = Math.atan2(tmpTarget.x - car.x, tmpTarget.z - car.z);
    const angleErr = shortestAngle(car.yaw, desiredYaw);

    // Negative steer turns left (+yaw), positive steer turns right (-yaw)
    car.input.steer = THREE.MathUtils.clamp(-angleErr * 2.2, -1, 1);

    // Drift on sharp corners when moving fast
    const sharpTurn = Math.abs(lookSample.curvature) > 0.16 || Math.abs(angleErr) > 0.42;
    car.input.drift = sharpTurn && car.speed > 34 && Math.abs(car.input.steer) > 0.45;

    // Gentle rubber-banding relative to player so pack stays competitive without feeling unfair
    const progressGap = car.totalProgress - pace.totalProgress;
    if (progressGap > 0.16) {
      car.input.throttle = Math.max(0.84, car.aiSkill - 0.11);
    } else if (progressGap < -0.18) {
      car.input.throttle = Math.min(1.06, car.aiSkill + 0.08);
    } else {
      car.input.throttle = car.aiSkill;
    }

    // Tactical Item Usage
    if (car.heldItem && car.rouletteTimer <= 0) {
      car.aiItemDelay -= dt;
      if (car.aiItemDelay <= 0) {
        let shouldUse = false;
        switch (car.heldItem) {
          case 'turbo':
          case 'triple_turbo':
          case 'star':
          case 'emp':
          case 'apex_strike':
            shouldUse = Math.abs(angleErr) < 0.35;
            break;
          case 'shield':
            shouldUse = car.lockedByWarning > 0 || Math.random() < 0.08;
            break;
          case 'rocket': {
            const hasTargetAhead = allCars.some(
              (o) => o.id !== car.id && o.totalProgress > car.totalProgress && o.totalProgress - car.totalProgress < 0.12
            );
            shouldUse = hasTargetAhead;
            break;
          }
          case 'oil_mine': {
            const tailgated = allCars.some(
              (o) => o.id !== car.id && Math.hypot(o.x - car.x, o.z - car.z) < 22
            );
            shouldUse = tailgated || Math.random() < 0.05;
            break;
          }
        }
        if (shouldUse) {
          car.input.useItem = true;
          car.aiItemDelay = 1.2 + Math.random() * 1.6;
        }
      }
    } else {
      car.aiItemDelay = 0.7 + Math.random() * 1.2;
    }
  }
}
