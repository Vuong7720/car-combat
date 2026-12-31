import { CarTypeId } from '../config/constants';
import { ALL_RACE_ITEM_IDS } from './raceConstants';
import { RaceCarEntity, RaceItemId, RaceTrackId } from './raceTypes';

/**
 * Online races: everyone simulates their own car and streams it, so steering never waits for the network.
 * The host also drives the bots and decides everything about items; other cars are dead-reckoned.
 */
export interface RaceGridEntry {
  id: string;
  name: string;
  carType: CarTypeId;
  isHuman: boolean;
  color: string;
  accent: string;
  numberStr: string;
}

export type RaceHitKind = RaceItemId | 'ram';

/** One-off moments decided by the host. `v` is the index of the car on the grid. */
export type RaceEvent =
  | { e: 'boom'; x: number; y: number; z: number; color: string; scale: number }
  | { e: 'bolt'; v: number }
  | { e: 'banner'; text: string; color: string }
  | { e: 'used'; v: number; item: RaceItemId }
  | { e: 'hit'; v: number; item: RaceHitKind; blocked: boolean };

export interface RaceWorldState {
  /** Indices of item boxes that are currently taken. */
  boxes: number[];
  /** [id, x, y, z] */
  mines: number[][];
  /** [id, isApex, splineT, lateral] */
  shots: number[][];
}

export type RaceMessage =
  | { type: 'race_start'; track: RaceTrackId; grid: RaceGridEntry[] }
  | { type: 'race_ready' }
  | { type: 'race_go' }
  | { type: 'race_state'; t: number; car: number[] }
  | { type: 'race_snap'; t: number; cars: number[][]; status: number[][]; world: RaceWorldState }
  | { type: 'race_use' }
  | { type: 'race_box'; i: number }
  | { type: 'race_event'; ev: RaceEvent };

export interface RaceLink {
  role: 'host' | 'client';
  /** Smoothed one-way delay in seconds. */
  delay: () => number;
  /** Client: to the host. Host: to everyone. */
  send: (msg: RaceMessage) => void;
}

/** Latest known motion of a car simulated on another machine. */
export interface RemoteMotion {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawVel: number;
  age: number;
}

const F_RIGHT = 1;
const F_LEFT = 2;
const F_AIR = 4;
const F_BOOST = 8;
const F_SPIN = 16;
const F_DONE = 32;
const F_BRAKE = 64;

const round = (v: number) => Math.round(v * 1000) / 1000;
const CAR_FIELDS = 15;

export function encodeCar(c: RaceCarEntity): number[] {
  const flags =
    (c.driftDir > 0 ? F_RIGHT : c.driftDir < 0 ? F_LEFT : 0) |
    (c.airborne ? F_AIR : 0) |
    (c.boostTimer > 0 ? F_BOOST : 0) |
    (c.spinTimer > 0 ? F_SPIN : 0) |
    (c.finished ? F_DONE : 0) |
    (c.input.brake > 0.5 ? F_BRAKE : 0);
  const out = [
    c.x, c.y, c.z, c.yaw, c.vx, c.vz, c.yawVel, c.lateralVel, c.speed, c.steerAngle,
    flags, c.driftTier, c.lap, 0, c.finishTime,
  ].map(round);
  // Finishing order hangs on the far decimals of this one.
  out[13] = c.totalProgress;
  return out;
}

export function advanceMotion(m: RemoteMotion, dt: number) {
  const a = m.yawVel * dt;
  const [sin, cos] = [Math.sin(a), Math.cos(a)];
  [m.vx, m.vz] = [m.vx * cos + m.vz * sin, m.vz * cos - m.vx * sin];
  m.yaw += a;
  m.x += m.vx * dt;
  m.z += m.vz * dt;
}

/** Take over the state sent by the owner of the car, brought forward by the time it spent travelling. */
export function decodeCar(c: RaceCarEntity, s: number[], late: number) {
  if (!Array.isArray(s) || s.length !== CAR_FIELDS || !s.every(Number.isFinite)) return;
  const [x, y, z, yaw, vx, vz, yawVel, lateralVel, speed, steer, flags, tier, lap, progress, finishTime] = s;
  c.net = { x, y, z, yaw, vx, vz, yawVel, age: 0 };
  advanceMotion(c.net, Math.max(0, Math.min(0.35, late)));
  c.yawVel = yawVel;
  c.lateralVel = lateralVel;
  c.speed = speed;
  c.steerAngle = steer;
  c.driftDir = flags & F_RIGHT ? 1 : flags & F_LEFT ? -1 : 0;
  c.driftTier = Math.max(0, Math.min(3, Math.round(tier))) as 0 | 1 | 2 | 3;
  c.airborne = (flags & F_AIR) !== 0;
  c.boostTimer = flags & F_BOOST ? 0.3 : 0;
  c.spinTimer = flags & F_SPIN ? 0.3 : 0;
  c.input.brake = flags & F_BRAKE ? 1 : 0;
  c.input.throttle = 1;
  c.finished = (flags & F_DONE) !== 0;
  c.lap = lap;
  c.totalProgress = progress;
  c.finishTime = finishTime;
}

export const encodeStatus = (c: RaceCarEntity): number[] =>
  [
    c.heldItem ? ALL_RACE_ITEM_IDS.indexOf(c.heldItem) + 1 : 0,
    c.heldCharges, c.rouletteTimer, c.shieldTimer, c.starTimer, c.shrinkTimer, c.lockedByWarning,
  ].map(round);

export function decodeStatus(c: RaceCarEntity, s: number[]) {
  c.heldItem = ALL_RACE_ITEM_IDS[s[0] - 1] ?? null;
  [, c.heldCharges, c.rouletteTimer, c.shieldTimer, c.starTimer, c.shrinkTimer, c.lockedByWarning] = s;
}

/** What a hit does to the car that takes it. */
export function applyHitEffect(victim: RaceCarEntity, item: RaceHitKind) {
  victim.hitFlashTimer = 0.3;
  victim.invulnTimer = 1.25;
  if (item === 'ram') {
    victim.spinTimer = 1.15;
    victim.invulnTimer = 1.5;
  } else if (item === 'emp') {
    victim.shrinkTimer = 3.8;
    victim.spinTimer = 0.65;
    victim.speed *= 0.62;
  } else if (item === 'apex_strike') {
    victim.spinTimer = 1.65;
    victim.speed *= 0.42;
    victim.airborne = true;
    victim.vy = 11.5;
  } else {
    victim.spinTimer = 1.25;
    victim.speed *= 0.55;
  }
}
