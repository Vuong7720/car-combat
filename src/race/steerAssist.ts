import * as THREE from 'three';
import { RaceCarEntity } from './raceTypes';
import { RaceTrackSpline } from './trackSpline';

const target = new THREE.Vector3();

/**
 * Steering help for touch players: the car follows the bend by itself in whatever lane it is in,
 * and the thumb takes over as it moves further from the centre.
 */
export function assistSteer(car: RaceCarEntity, track: RaceTrackSpline, thumb: number): number {
  if (car.airborne || car.spinTimer > 0) return thumb;
  const t = (car.splineT + (12 + Math.abs(car.speed) * 0.5) / track.totalLength) % 1;
  const lane = track.getSampleAtT(t).halfWidth - 3;
  track.getWorldPoint(t, THREE.MathUtils.clamp(car.lateralOffset, -lane, lane), target);
  const err = Math.atan2(target.x - car.x, target.z - car.z) - car.yaw;
  const angle = Math.atan2(Math.sin(err), Math.cos(err));
  // Facing the wrong way: turning round is the player's call.
  if (Math.abs(angle) > 1.6) return thumb;
  const follow = THREE.MathUtils.clamp(-angle * 2.4, -1, 1);
  return THREE.MathUtils.clamp(thumb + follow * 0.85 * (1 - Math.abs(thumb) * 0.8), -1, 1);
}
