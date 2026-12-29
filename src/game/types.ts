import { CarSpec } from '../config/constants';
import { ChibiCarRig } from '../models/chibiCars';

export interface CarInput {
  moveX: number; // -1..1 world X
  moveZ: number; // -1..1 world Z
  nitro: boolean;
  fire: boolean;
  aimWorldX?: number;
  aimWorldZ?: number;
}

export interface CarEntity {
  id: string;
  name: string;
  isPlayer: boolean;
  isHuman: boolean;
  spec: CarSpec;
  color: string;
  accentColor: string;
  numberStr: string;

  // Physics
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  vy: number;
  yaw: number;
  aimYaw: number;
  steerVisual: number;
  squashTimer: number;

  // Combat & Stats
  hp: number;
  maxHp: number;
  nitro: number;
  xp: number;
  level: number;
  nextLevelXp: number;
  weaponLevel: number;
  ramBonus: number;
  speedMult: number;
  nitroRegenMult: number;

  alive: boolean;
  respawnTimer: number;
  spawnShieldTimer: number;
  hitFlashTimer: number;
  stunTimer: number;
  slowTimer: number;
  fireCooldown: number;
  mineCooldown: number;
  sawTickCooldown: number;
  arcPulseCooldown: number;
  dashCooldown: number;

  // Powerups
  giantTimer: number;
  reflectTimer: number;
  bombRainTimer: number;
  bombTickTimer: number;

  // Scoreboard & Bounty Core
  kills: number;
  deaths: number;
  score: number;
  cores: number;
  bankedCores: number;
  onOverdriveLane: boolean;
  isUsingNitro: boolean;
  extractProgress: number;
  coreScoreAccum: number;
  lastDamagedBy: Map<string, number>; // attackerId -> matchElapsed when hit

  // AI state
  aiStuckTimer: number;
  aiReverseTimer: number;
  aiReverseDir: number;
  aiStrafeSign: number;
  aiStrafeTimer: number;

  input: CarInput;
  rig: ChibiCarRig;
}

export interface KillFeedItem {
  text: string;
  color: string;
  timeLeft: number;
}
