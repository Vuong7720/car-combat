import * as THREE from 'three';
import { CarSpec, CarTypeId } from '../config/constants';
import { ChibiCarRig } from '../models/chibiCars';

import type { RemoteMotion } from './raceNet';

export type RaceTrackId = 'sunset_bay' | 'neon_canyon' | 'frost_peak';

export type RaceItemId =
  | 'turbo'
  | 'triple_turbo'
  | 'shield'
  | 'star'
  | 'rocket'
  | 'oil_mine'
  | 'emp'
  | 'apex_strike';

export type TrackZone = 'coastal' | 'hills' | 'bridge' | 'tunnel' | 'beach';

export interface RaceCarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  drift: boolean;
  useItem: boolean;
  rearView: boolean;
}

export interface RaceCarSpec {
  id: CarTypeId;
  topSpeed: number; // world units / sec
  accel: number;
  handling: number; // turn rate rad/s
  driftBoostMult: number;
  offRoadRetention: number; // 0.55..0.82
  weight: number;
  statBars: {
    speed: number;
    accel: number;
    drift: number;
    weight: number;
  };
}

export interface TrackSample {
  index: number;
  t: number; // 0..1
  distance: number; // cumulative arc length
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  halfWidth: number;
  bankAngle: number;
  curvature: number; // signed horizontal turn rate
  zone: TrackZone;
}

export interface BoostPadDef {
  t: number;
  lateralOffset: number; // -1..1 normalized to halfWidth
  length: number;
  width: number;
}

export interface JumpRampDef {
  t: number;
  lateralOffset: number;
  length: number;
  width: number;
  launchVy: number;
  boostSpeed: number;
}

export interface RaceCarEntity {
  id: string;
  name: string;
  isPlayer: boolean;
  /** Driven by a person, here or on another machine. */
  isHuman: boolean;
  /** Set while the car is simulated on another machine. */
  net: RemoteMotion | null;
  carType: CarTypeId;
  spec: CarSpec;
  raceSpec: RaceCarSpec;
  color: string;
  accentColor: string;
  numberStr: string;

  // 3D Kinematics
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number; // signed forward speed
  lateralVel: number; // sideways slip velocity in car local space
  yaw: number;
  yawVel: number; // angular velocity for steering inertia
  steerAngle: number; // smoothed steering wheel input (-1..1)
  pitch: number;
  roll: number;
  suspPitch: number; // dynamic squat/dive on accel/brake
  suspRoll: number; // dynamic body roll from cornering G-force
  steerVisual: number;
  airborne: boolean;
  hopOffset: number;
  hopVel: number;

  // Drift & Mini-Turbo
  driftDir: number; // -1 left, 0 none, +1 right
  driftCharge: number; // seconds held
  driftTier: 0 | 1 | 2 | 3;

  // Status & Buffs/Debuffs
  boostTimer: number;
  boostPower: number; // extra speed ratio
  starTimer: number;
  shieldTimer: number;
  spinTimer: number;
  spinAngle: number;
  shrinkTimer: number;
  hitFlashTimer: number;
  offRoad: boolean;
  invulnTimer: number;

  // Track Progress
  splineIdx: number;
  splineT: number;
  lateralOffset: number;
  lap: number; // 1..TOTAL_LAPS
  checkpointMask: number; // bitmask 0..7 for 3 checkpoints
  totalProgress: number; // lap + splineT
  rank: number; // 1..8
  finished: boolean;
  finishTime: number;
  wrongWay: boolean;
  wrongWayTimer: number;
  lastBoostPadTime: number;

  // Items
  heldItem: RaceItemId | null;
  heldCharges: number;
  rouletteTimer: number;
  rouletteDisplay: RaceItemId | null;
  itemUseQueued: boolean;
  lockedByWarning: number; // >0 when incoming rocket/apex strike targets this car

  // AI parameters
  aiLaneOffset: number;
  aiTargetLaneOffset: number;
  aiLaneTimer: number;
  aiAggression: number;
  aiItemDelay: number;
  aiSkill: number; // 0.90..1.05

  // Visual helpers
  input: RaceCarInput;
  rig: ChibiCarRig;
  shieldMesh?: THREE.Mesh;
  starHalo?: THREE.Group;
  trailMesh?: THREE.Mesh;
}
