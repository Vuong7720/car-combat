import * as THREE from 'three';
import { BoostPadDef, JumpRampDef, RaceTrackId, TrackSample, TrackZone } from './raceTypes';

interface ControlWaypoint {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  bankAngle: number;
  zone: TrackZone;
}

interface TrackLayoutConfig {
  waypoints: ControlWaypoint[];
  boostPads: BoostPadDef[];
  jumpRamps: JumpRampDef[];
  itemBoxRowsT: number[];
}

/**
 * Track 1: Sunset Coastal Bay (~1,600m)
 */
const SUNSET_BAY_CONFIG: TrackLayoutConfig = {
  waypoints: [
    { x: 0, y: 4.5, z: 90, halfWidth: 14.5, bankAngle: 0, zone: 'coastal' },
    { x: 0, y: 4.5, z: -15, halfWidth: 14.5, bankAngle: 0, zone: 'coastal' },
    { x: 14, y: 6.0, z: -115, halfWidth: 14.0, bankAngle: 0.08, zone: 'coastal' },

    { x: 82, y: 12.0, z: -195, halfWidth: 13.5, bankAngle: 0.14, zone: 'hills' },
    { x: 185, y: 16.5, z: -185, halfWidth: 13.5, bankAngle: -0.10, zone: 'hills' },
    { x: 255, y: 13.5, z: -110, halfWidth: 14.0, bankAngle: 0.14, zone: 'hills' },
    { x: 225, y: 11.0, z: -18, halfWidth: 13.5, bankAngle: -0.12, zone: 'hills' },

    { x: 295, y: 15.0, z: 72, halfWidth: 13.0, bankAngle: 0.06, zone: 'bridge' },
    { x: 270, y: 18.5, z: 185, halfWidth: 12.8, bankAngle: 0.04, zone: 'bridge' },
    { x: 175, y: 17.5, z: 255, halfWidth: 12.8, bankAngle: 0.08, zone: 'bridge' },
    { x: 70, y: 14.0, z: 275, halfWidth: 13.2, bankAngle: 0.06, zone: 'bridge' },

    { x: -42, y: 9.0, z: 268, halfWidth: 13.5, bankAngle: 0.14, zone: 'tunnel' },
    { x: -145, y: 7.5, z: 228, halfWidth: 13.5, bankAngle: 0.16, zone: 'tunnel' },
    { x: -215, y: 6.5, z: 148, halfWidth: 14.0, bankAngle: 0.10, zone: 'tunnel' },

    { x: -235, y: 3.8, z: 38, halfWidth: 15.0, bankAngle: 0.04, zone: 'beach' },
    { x: -200, y: 3.6, z: -65, halfWidth: 15.0, bankAngle: 0.10, zone: 'beach' },
    { x: -125, y: 4.2, z: -12, halfWidth: 14.2, bankAngle: -0.10, zone: 'beach' },

    { x: -102, y: 4.5, z: 118, halfWidth: 14.5, bankAngle: 0.13, zone: 'coastal' },
    { x: -35, y: 4.5, z: 162, halfWidth: 14.5, bankAngle: 0.06, zone: 'coastal' },
  ],
  boostPads: [
    { t: 0.06, lateralOffset: 0.0, length: 12, width: 5.8 },
    { t: 0.22, lateralOffset: -0.25, length: 13, width: 5.8 },
    { t: 0.41, lateralOffset: 0.0, length: 15, width: 6.2 },
    { t: 0.48, lateralOffset: 0.22, length: 15, width: 6.2 },
    { t: 0.63, lateralOffset: -0.15, length: 14, width: 6.0 },
    { t: 0.80, lateralOffset: 0.0, length: 13, width: 6.2 },
    { t: 0.93, lateralOffset: 0.15, length: 12, width: 5.8 },
  ],
  jumpRamps: [
    { t: 0.45, lateralOffset: -0.32, length: 14, width: 6.5, launchVy: 11.2, boostSpeed: 4 },
    { t: 0.77, lateralOffset: 0.0, length: 16, width: 9.0, launchVy: 13.0, boostSpeed: 5 },
  ],
  itemBoxRowsT: [0.09, 0.26, 0.44, 0.61, 0.74, 0.88],
};

/**
 * Track 2: Neon Cyber Canyon (~2,230m)
 * Fast flowing high-speed cyberpunk circuit with dramatic canyon elevation drops,
 * high-altitude laser bridge over plasma gorge, quantum tunnel & sweeping hairpin!
 */
const NEON_CANYON_CONFIG: TrackLayoutConfig = {
  waypoints: [
    // Cyber City Start Straight (heading -Z)
    { x: 0, y: 6.0, z: 105, halfWidth: 15.0, bankAngle: 0, zone: 'coastal' },
    { x: 0, y: 6.0, z: -25, halfWidth: 15.0, bankAngle: 0, zone: 'coastal' },
    { x: -18, y: 9.5, z: -145, halfWidth: 14.2, bankAngle: -0.10, zone: 'coastal' },

    // High-speed Neon Canyon Climb & Banked Sweeper
    { x: -115, y: 17.0, z: -235, halfWidth: 13.8, bankAngle: -0.16, zone: 'hills' },
    { x: -230, y: 23.0, z: -200, halfWidth: 13.8, bankAngle: -0.14, zone: 'hills' },
    { x: -280, y: 18.5, z: -85, halfWidth: 14.0, bankAngle: 0.12, zone: 'hills' },
    { x: -205, y: 16.0, z: 12, halfWidth: 13.5, bankAngle: -0.14, zone: 'hills' },

    // Sky-High Laser Suspension Bridge over Plasma Lake
    { x: -235, y: 21.5, z: 130, halfWidth: 13.2, bankAngle: 0.06, zone: 'bridge' },
    { x: -165, y: 24.0, z: 245, halfWidth: 13.0, bankAngle: 0.08, zone: 'bridge' },
    { x: -35, y: 22.0, z: 295, halfWidth: 13.2, bankAngle: 0.06, zone: 'bridge' },
    { x: 95, y: 16.5, z: 270, halfWidth: 13.5, bankAngle: 0.10, zone: 'bridge' },

    // Quantum Light Tunnel curving North-East
    { x: 195, y: 12.0, z: 205, halfWidth: 13.8, bankAngle: 0.16, zone: 'tunnel' },
    { x: 255, y: 10.0, z: 95, halfWidth: 13.8, bankAngle: 0.15, zone: 'tunnel' },
    { x: 235, y: 8.5, z: -25, halfWidth: 14.2, bankAngle: 0.08, zone: 'tunnel' },

    // Fast Downhill Canyon Chute + Jump Ramp + Final Chicane
    { x: 175, y: 12.5, z: -135, halfWidth: 14.5, bankAngle: -0.12, zone: 'beach' },
    { x: 105, y: 7.0, z: -70, halfWidth: 14.5, bankAngle: 0.12, zone: 'beach' },
    { x: 120, y: 6.0, z: 65, halfWidth: 14.5, bankAngle: 0.14, zone: 'coastal' },
    { x: 58, y: 6.0, z: 155, halfWidth: 14.8, bankAngle: 0.08, zone: 'coastal' },
  ],
  boostPads: [
    { t: 0.07, lateralOffset: 0.0, length: 14, width: 6.2 },
    { t: 0.21, lateralOffset: 0.22, length: 14, width: 6.0 },
    { t: 0.42, lateralOffset: 0.0, length: 16, width: 6.4 },
    { t: 0.50, lateralOffset: -0.20, length: 16, width: 6.4 },
    { t: 0.64, lateralOffset: 0.0, length: 15, width: 6.2 },
    { t: 0.81, lateralOffset: 0.0, length: 14, width: 6.2 },
    { t: 0.94, lateralOffset: -0.18, length: 13, width: 6.0 },
  ],
  jumpRamps: [
    { t: 0.46, lateralOffset: 0.25, length: 15, width: 7.0, launchVy: 11.8, boostSpeed: 4 },
    { t: 0.84, lateralOffset: 0.0, length: 16, width: 8.5, launchVy: 13.2, boostSpeed: 5 },
  ],
  itemBoxRowsT: [0.09, 0.25, 0.43, 0.59, 0.75, 0.90],
};

/**
 * Track 3: Alpine Frost Pass
 * Climbs switchbacks to the pass, crosses a frozen lake on a high bridge and drops back to the village.
 */
const FROST_PEAK_CONFIG: TrackLayoutConfig = {
  waypoints: [
    // Village straight
    { x: 0, y: 8.0, z: 110, halfWidth: 14.8, bankAngle: 0, zone: 'coastal' },
    { x: 0, y: 8.0, z: -20, halfWidth: 14.8, bankAngle: 0, zone: 'coastal' },
    { x: 14, y: 10.5, z: -130, halfWidth: 14.2, bankAngle: 0.08, zone: 'coastal' },

    // Climb and switchbacks
    { x: 78, y: 16.0, z: -218, halfWidth: 13.8, bankAngle: 0.14, zone: 'hills' },
    { x: 175, y: 23.5, z: -240, halfWidth: 13.8, bankAngle: 0.12, zone: 'hills' },
    { x: 262, y: 30.5, z: -188, halfWidth: 14.2, bankAngle: 0.16, zone: 'hills' },
    { x: 258, y: 35.0, z: -100, halfWidth: 14.2, bankAngle: 0.14, zone: 'hills' },
    { x: 172, y: 38.5, z: -62, halfWidth: 14.0, bankAngle: -0.06, zone: 'hills' },
    { x: 122, y: 41.0, z: 14, halfWidth: 14.2, bankAngle: -0.14, zone: 'hills' },
    { x: 172, y: 41.5, z: 92, halfWidth: 14.0, bankAngle: -0.12, zone: 'hills' },

    // High bridge over the frozen lake
    { x: 262, y: 37.0, z: 138, halfWidth: 13.4, bankAngle: 0.08, zone: 'bridge' },
    { x: 288, y: 31.5, z: 228, halfWidth: 13.4, bankAngle: 0.12, zone: 'bridge' },
    { x: 222, y: 26.0, z: 306, halfWidth: 13.4, bankAngle: 0.10, zone: 'bridge' },
    { x: 112, y: 21.0, z: 326, halfWidth: 13.4, bankAngle: 0.05, zone: 'bridge' },

    // Tunnel through the ridge
    { x: 0, y: 17.0, z: 312, halfWidth: 13.8, bankAngle: 0.05, zone: 'tunnel' },
    { x: -110, y: 14.0, z: 288, halfWidth: 13.8, bankAngle: 0.12, zone: 'tunnel' },
    { x: -205, y: 11.5, z: 222, halfWidth: 14.0, bankAngle: 0.12, zone: 'tunnel' },

    // Fast valley floor, ski jump and the run home
    { x: -248, y: 10.0, z: 112, halfWidth: 15.0, bankAngle: 0.06, zone: 'beach' },
    { x: -238, y: 10.0, z: 0, halfWidth: 15.0, bankAngle: 0.06, zone: 'beach' },
    { x: -190, y: 13.0, z: -92, halfWidth: 14.6, bankAngle: 0.14, zone: 'beach' },
    { x: -112, y: 14.0, z: -78, halfWidth: 14.4, bankAngle: 0.15, zone: 'beach' },
    { x: -108, y: 11.0, z: 26, halfWidth: 14.4, bankAngle: -0.05, zone: 'coastal' },
    { x: -104, y: 8.5, z: 132, halfWidth: 14.4, bankAngle: -0.10, zone: 'coastal' },
    { x: -50, y: 8.0, z: 200, halfWidth: 14.6, bankAngle: 0.10, zone: 'coastal' },
  ],
  boostPads: [
    { t: 0.05, lateralOffset: 0.0, length: 14, width: 6.2 },
    { t: 0.19, lateralOffset: -0.2, length: 14, width: 6.0 },
    { t: 0.31, lateralOffset: 0.15, length: 14, width: 6.0 },
    { t: 0.45, lateralOffset: 0.0, length: 16, width: 6.4 },
    { t: 0.62, lateralOffset: 0.0, length: 15, width: 6.2 },
    { t: 0.74, lateralOffset: 0.0, length: 14, width: 6.4 },
    { t: 0.92, lateralOffset: -0.15, length: 13, width: 6.0 },
  ],
  jumpRamps: [
    { t: 0.51, lateralOffset: 0.28, length: 15, width: 7.0, launchVy: 11.5, boostSpeed: 4 },
    { t: 0.775, lateralOffset: 0.0, length: 16, width: 9.0, launchVy: 13.4, boostSpeed: 5 },
  ],
  itemBoxRowsT: [0.08, 0.24, 0.40, 0.57, 0.71, 0.87],
};

export const TRACK_LAYOUTS: Record<RaceTrackId, TrackLayoutConfig> = {
  sunset_bay: SUNSET_BAY_CONFIG,
  neon_canyon: NEON_CANYON_CONFIG,
  frost_peak: FROST_PEAK_CONFIG,
};

export class RaceTrackSpline {
  readonly trackId: RaceTrackId;
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[] = [];
  readonly totalLength: number;
  readonly boostPads: BoostPadDef[];
  readonly jumpRamps: JumpRampDef[];
  readonly itemBoxRowsT: number[];
  readonly bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

  constructor(trackId: RaceTrackId = 'sunset_bay', sampleCount = 560) {
    this.trackId = trackId;
    const cfg = TRACK_LAYOUTS[trackId];
    this.boostPads = cfg.boostPads;
    this.jumpRamps = cfg.jumpRamps;
    this.itemBoxRowsT = cfg.itemBoxRowsT;

    const pts = cfg.waypoints.map((w) => new THREE.Vector3(w.x, w.y, w.z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();

    const worldUp = new THREE.Vector3(0, 1, 0);
    const wpCount = cfg.waypoints.length;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < sampleCount; i++) {
      const t = i / sampleCount;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();

      const wpFloat = t * wpCount;
      const wpIdx0 = Math.floor(wpFloat) % wpCount;
      const wpIdx1 = (wpIdx0 + 1) % wpCount;
      const frac = wpFloat - Math.floor(wpFloat);
      const smoothFrac = frac * frac * (3 - 2 * frac);

      const w0 = cfg.waypoints[wpIdx0];
      const w1 = cfg.waypoints[wpIdx1];
      const halfWidth = THREE.MathUtils.lerp(w0.halfWidth, w1.halfWidth, smoothFrac);
      const bankAngle = THREE.MathUtils.lerp(w0.bankAngle, w1.bankAngle, smoothFrac);
      const zone = frac < 0.5 ? w0.zone : w1.zone;

      const flatRight = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const baseUp = new THREE.Vector3().crossVectors(flatRight, tangent).normalize();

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

  distanceToTrack(x: number, z: number): { dist: number; sample: TrackSample } {
    let bestD2 = Infinity;
    let bestSample = this.samples[0];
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
