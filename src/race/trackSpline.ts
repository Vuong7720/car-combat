import * as THREE from 'three';
import { BoostPadDef, JumpRampDef, TrackSample, TrackZone } from './raceTypes';

interface ControlWaypoint {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  bankAngle: number;
  zone: TrackZone;
}

/**
 * Sunset Coastal Bay — Scenic 3D closed-loop Grand Prix circuit (~1,600m)
 * Zones:
 *  1. Coastal Start Boulevard (wide, grandstands, palm trees, golden bay view)
 *  2. Emerald Hills S-Curves (elevated sweeping curves with banked turns)
 *  3. Ocean Suspension Bridge (high over shimmering sunset sea, boost pads)
 *  4. Crystal Limestone Tunnel (glowing neon arches, fast sweeping bend)
 *  5. Sunset Beach & Jump Bay (right along the foaming shoreline + jump ramp)
 */
const SUNSET_BAY_WAYPOINTS: ControlWaypoint[] = [
  // 0: Start / Finish straight (heading -Z)
  { x: 0, y: 4.5, z: 90, halfWidth: 14.5, bankAngle: 0, zone: 'coastal' },
  { x: 0, y: 4.5, z: -15, halfWidth: 14.5, bankAngle: 0, zone: 'coastal' },
  { x: 14, y: 6.0, z: -115, halfWidth: 14.0, bankAngle: 0.08, zone: 'coastal' },

  // Emerald Hills S-Curves (climb up and sweep East)
  { x: 82, y: 12.0, z: -195, halfWidth: 13.5, bankAngle: 0.14, zone: 'hills' },
  { x: 185, y: 16.5, z: -185, halfWidth: 13.5, bankAngle: -0.10, zone: 'hills' },
  { x: 255, y: 13.5, z: -110, halfWidth: 14.0, bankAngle: 0.14, zone: 'hills' },
  { x: 225, y: 11.0, z: -18, halfWidth: 13.5, bankAngle: -0.12, zone: 'hills' },

  // Sweeping entry onto Ocean Suspension Bridge
  { x: 295, y: 15.0, z: 72, halfWidth: 13.0, bankAngle: 0.06, zone: 'bridge' },
  { x: 270, y: 18.5, z: 185, halfWidth: 12.8, bankAngle: 0.04, zone: 'bridge' },
  { x: 175, y: 17.5, z: 255, halfWidth: 12.8, bankAngle: 0.08, zone: 'bridge' },
  { x: 70, y: 14.0, z: 275, halfWidth: 13.2, bankAngle: 0.06, zone: 'bridge' },

  // Crystal Limestone Tunnel (descend and curve West)
  { x: -42, y: 9.0, z: 268, halfWidth: 13.5, bankAngle: 0.14, zone: 'tunnel' },
  { x: -145, y: 7.5, z: 228, halfWidth: 13.5, bankAngle: 0.16, zone: 'tunnel' },
  { x: -215, y: 6.5, z: 148, halfWidth: 14.0, bankAngle: 0.10, zone: 'tunnel' },

  // Sunset Beach & Jump Ramp
  { x: -235, y: 3.8, z: 38, halfWidth: 15.0, bankAngle: 0.04, zone: 'beach' },
  { x: -200, y: 3.6, z: -65, halfWidth: 15.0, bankAngle: 0.10, zone: 'beach' },
  { x: -125, y: 4.2, z: -12, halfWidth: 14.2, bankAngle: -0.10, zone: 'beach' },

  // Final Sweeping Turn back onto Start/Finish Straight
  { x: -102, y: 4.5, z: 118, halfWidth: 14.5, bankAngle: 0.13, zone: 'coastal' },
  { x: -35, y: 4.5, z: 162, halfWidth: 14.5, bankAngle: 0.06, zone: 'coastal' },
];

export const SUNSET_BOOST_PADS: BoostPadDef[] = [
  { t: 0.06, lateralOffset: 0.0, length: 12, width: 5.8 },
  { t: 0.22, lateralOffset: -0.25, length: 13, width: 5.8 },
  { t: 0.41, lateralOffset: 0.0, length: 15, width: 6.2 },
  { t: 0.48, lateralOffset: 0.22, length: 15, width: 6.2 },
  { t: 0.63, lateralOffset: -0.15, length: 14, width: 6.0 },
  { t: 0.80, lateralOffset: 0.0, length: 13, width: 6.2 },
  { t: 0.93, lateralOffset: 0.15, length: 12, width: 5.8 },
];

export const SUNSET_JUMP_RAMPS: JumpRampDef[] = [
  { t: 0.45, lateralOffset: -0.32, length: 14, width: 6.5, launchVy: 11.2, boostSpeed: 4 },
  { t: 0.77, lateralOffset: 0.0, length: 16, width: 9.0, launchVy: 13.0, boostSpeed: 5 },
];

export const ITEM_BOX_ROWS_T = [0.09, 0.26, 0.44, 0.61, 0.74, 0.88];

export class RaceTrackSpline {
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[] = [];
  readonly totalLength: number;
  readonly boostPads: BoostPadDef[] = SUNSET_BOOST_PADS;
  readonly jumpRamps: JumpRampDef[] = SUNSET_JUMP_RAMPS;
  readonly itemBoxRowsT: number[] = ITEM_BOX_ROWS_T;
  readonly bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

  constructor(sampleCount = 560) {
    const pts = SUNSET_BAY_WAYPOINTS.map((w) => new THREE.Vector3(w.x, w.y, w.z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();

    const worldUp = new THREE.Vector3(0, 1, 0);
    const wpCount = SUNSET_BAY_WAYPOINTS.length;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    // First pass: position, tangent, interpolated width/bank/zone
    for (let i = 0; i < sampleCount; i++) {
      const t = i / sampleCount;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();

      // Interpolate metadata from waypoints
      const wpFloat = t * wpCount;
      const wpIdx0 = Math.floor(wpFloat) % wpCount;
      const wpIdx1 = (wpIdx0 + 1) % wpCount;
      const frac = wpFloat - Math.floor(wpFloat);
      const smoothFrac = frac * frac * (3 - 2 * frac);

      const w0 = SUNSET_BAY_WAYPOINTS[wpIdx0];
      const w1 = SUNSET_BAY_WAYPOINTS[wpIdx1];
      const halfWidth = THREE.MathUtils.lerp(w0.halfWidth, w1.halfWidth, smoothFrac);
      const bankAngle = THREE.MathUtils.lerp(w0.bankAngle, w1.bankAngle, smoothFrac);
      const zone = frac < 0.5 ? w0.zone : w1.zone;

      const flatRight = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const baseUp = new THREE.Vector3().crossVectors(flatRight, tangent).normalize();

      // Apply banking rotation around tangent axis
      const qBank = new THREE.Quaternion().setFromAxisAngle(tangent, bankAngle);
      const right = flatRight.clone().applyQuaternion(qBank).normalize();
      const up = baseUp.clone().applyQuaternion(qBank).normalize();

      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x);
      minZ = Math.min(minZ, pos.z);
      maxZ = Math.max(maxZ, pos.z);

      this.samples.push({
        index: i,
        t,
        distance: t * this.totalLength,
        pos,
        tangent,
        right,
        up,
        halfWidth,
        bankAngle,
        curvature: 0,
        zone,
      });
    }

    // Second pass: signed horizontal curvature for AI braking/drifting and chevron signs
    for (let i = 0; i < sampleCount; i++) {
      const prev = this.samples[(i - 3 + sampleCount) % sampleCount];
      const next = this.samples[(i + 3) % sampleCount];
      const yawPrev = Math.atan2(prev.tangent.x, prev.tangent.z);
      const yawNext = Math.atan2(next.tangent.x, next.tangent.z);
      let dYaw = ((yawNext - yawPrev + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.samples[i].curvature = dYaw;
    }

    this.bounds = { minX, maxX, minZ, maxZ };
  }

  getSampleAtT(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * this.samples.length) % this.samples.length;
    return this.samples[idx];
  }

  /**
   * Returns world point on the track surface at (t, lateralOffset in meters).
   */
  getWorldPoint(t: number, lateralMeters: number, out = new THREE.Vector3()): THREE.Vector3 {
    const wrapped = ((t % 1) + 1) % 1;
    const f = wrapped * this.samples.length;
    const i0 = Math.floor(f) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const alpha = f - Math.floor(f);

    const s0 = this.samples[i0];
    const s1 = this.samples[i1];
    out.lerpVectors(s0.pos, s1.pos, alpha);
    const rx = THREE.MathUtils.lerp(s0.right.x, s1.right.x, alpha);
    const ry = THREE.MathUtils.lerp(s0.right.y, s1.right.y, alpha);
    const rz = THREE.MathUtils.lerp(s0.right.z, s1.right.z, alpha);
    out.x += rx * lateralMeters;
    out.y += ry * lateralMeters;
    out.z += rz * lateralMeters;
    return out;
  }

  /**
   * Fast projection of (x, z) onto the nearest spline sample using hintIdx.
   */
  project(
    x: number,
    z: number,
    hintIdx?: number
  ): {
    sample: TrackSample;
    lateralOffset: number;
    surfaceY: number;
    rightX: number;
    rightZ: number;
    t: number;
    distSq: number;
  } {
    const n = this.samples.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIdx !== undefined && hintIdx >= 0 && hintIdx < n) {
      const window = 26;
      for (let offset = -window; offset <= window; offset++) {
        const idx = (hintIdx + offset + n) % n;
        const p = this.samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // Fallback to full scan if car jumped far away
      if (bestDistSq > 1600) {
        for (let i = 0; i < n; i++) {
          const p = this.samples[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const p = this.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const s = this.samples[bestIdx];
    const nextS = this.samples[(bestIdx + 1) % n];
    const prevS = this.samples[(bestIdx - 1 + n) % n];

    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const segLen = this.totalLength / n;
    const along = THREE.MathUtils.clamp(dx * s.tangent.x + dz * s.tangent.z, -segLen, segLen);

    // Continuously interpolated centerline point & frame so wall constraints NEVER snap to discrete samples!
    let interpRightX = s.right.x;
    let interpRightY = s.right.y;
    let interpRightZ = s.right.z;
    let interpPosX = s.pos.x + s.tangent.x * along;
    let interpPosY = s.pos.y + s.tangent.y * along;
    let interpPosZ = s.pos.z + s.tangent.z * along;

    if (along > 0) {
      const a = THREE.MathUtils.clamp(along / segLen, 0, 1);
      interpPosX = THREE.MathUtils.lerp(s.pos.x, nextS.pos.x, a);
      interpPosY = THREE.MathUtils.lerp(s.pos.y, nextS.pos.y, a);
      interpPosZ = THREE.MathUtils.lerp(s.pos.z, nextS.pos.z, a);
      interpRightX = THREE.MathUtils.lerp(s.right.x, nextS.right.x, a);
      interpRightY = THREE.MathUtils.lerp(s.right.y, nextS.right.y, a);
      interpRightZ = THREE.MathUtils.lerp(s.right.z, nextS.right.z, a);
    } else if (along < 0) {
      const a = THREE.MathUtils.clamp(-along / segLen, 0, 1);
      interpPosX = THREE.MathUtils.lerp(s.pos.x, prevS.pos.x, a);
      interpPosY = THREE.MathUtils.lerp(s.pos.y, prevS.pos.y, a);
      interpPosZ = THREE.MathUtils.lerp(s.pos.z, prevS.pos.z, a);
      interpRightX = THREE.MathUtils.lerp(s.right.x, prevS.right.x, a);
      interpRightY = THREE.MathUtils.lerp(s.right.y, prevS.right.y, a);
      interpRightZ = THREE.MathUtils.lerp(s.right.z, prevS.right.z, a);
    }

    const rLen3D = Math.hypot(interpRightX, interpRightY, interpRightZ) || 1;
    const nyRatio = interpRightY / rLen3D;
    // Normalize horizontal right vector strictly in XZ plane so wall clamping has zero banking drift!
    const rLen2D = Math.hypot(interpRightX, interpRightZ) || 1;
    interpRightX /= rLen2D;
    interpRightZ /= rLen2D;

    const lateralOffset = (x - interpPosX) * interpRightX + (z - interpPosZ) * interpRightZ;
    const surfaceY = interpPosY + nyRatio * lateralOffset;
    const t = (((s.t + along / Math.max(0.1, this.totalLength)) % 1) + 1) % 1;

    return {
      sample: s,
      lateralOffset,
      surfaceY,
      rightX: interpRightX,
      rightZ: interpRightZ,
      t,
      distSq: bestDistSq,
    };
  }

  /**
   * Minimum horizontal distance from (x, z) to the track centerline (for placing environment props safely off-road).
   */
  distanceToTrack(x: number, z: number): { dist: number; sample: TrackSample } {
    let bestD2 = Infinity;
    let bestSample = this.samples[0];
    // Step by 2 for fast environment placement
    for (let i = 0; i < this.samples.length; i += 2) {
      const s = this.samples[i];
      const dx = x - s.pos.x;
      const dz = z - s.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSample = s;
      }
    }
    return { dist: Math.sqrt(bestD2), sample: bestSample };
  }
}
