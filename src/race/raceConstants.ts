import { CarTypeId } from '../config/constants';
import { RaceCarSpec, RaceItemId, RaceTrackId } from './raceTypes';

export interface RaceTrackCatalogEntry {
  id: RaceTrackId;
  name: string;
  shortName: string;
  bannerTitle: string;
  subtitle: string;
  lengthLabel: string;
  accentColor: string;
  /** Lap times in seconds for gold, silver and bronze. */
  medalLaps: [number, number, number];
}

export const RACE_TRACKS: Record<RaceTrackId, RaceTrackCatalogEntry> = {
  sunset_bay: {
    id: 'sunset_bay',
    name: 'Vịnh Hoàng Hôn',
    shortName: 'VỊNH HOÀNG HÔN',
    bannerTitle: 'SUNSET COASTAL BAY GP',
    subtitle: '2,0 km, bờ biển',
    lengthLabel: '2,0 km',
    accentColor: '#ffbe0b',
    medalLaps: [39, 42, 46],
  },
  neon_canyon: {
    id: 'neon_canyon',
    name: 'Hẻm Núi Neon',
    shortName: 'HẺM NÚI NEON',
    bannerTitle: 'NEON CYBER CANYON GP',
    subtitle: '2,2 km, thành phố đêm',
    lengthLabel: '2,2 km',
    accentColor: '#00f5d4',
    medalLaps: [40, 44, 50],
  },
  frost_peak: {
    id: 'frost_peak',
    name: 'Đèo Tuyết Alpine',
    shortName: 'ĐÈO TUYẾT',
    bannerTitle: 'ALPINE FROST PASS GP',
    subtitle: '2,5 km, đèo tuyết',
    lengthLabel: '2,5 km',
    accentColor: '#8fd0f0',
    medalLaps: [46, 50, 56],
  },
};

export const RACE_CONFIG = {
  TOTAL_LAPS: 3,
  RACER_COUNT: 8,
  COUNTDOWN_SECONDS: 3.4,
  GRAVITY: 21.5, // Realistic airborne arc gravity (smooth hang-time, natural landing)
  WALL_BUFFER: 1.8,
  OFFROAD_EXTRA_WIDTH: 4.5,
  DRIFT_TIER1_TIME: 0.85,
  DRIFT_TIER2_TIME: 1.8,
  DRIFT_TIER3_TIME: 2.9,
  KMH_SCALE: 4.15, // Display speed multiplier (60 u/s -> ~249 km/h)
} as const;

export const RACE_CAR_SPECS: Record<CarTypeId, RaceCarSpec> = {
  buggy: {
    id: 'buggy',
    topSpeed: 58.5,
    accel: 42.0,
    handling: 2.55,
    driftBoostMult: 1.05,
    offRoadRetention: 0.68,
    weight: 1.15,
    statBars: { speed: 4, accel: 4, drift: 4, weight: 3 },
  },
  rc: {
    id: 'rc',
    topSpeed: 61.5,
    accel: 39.5,
    handling: 2.85,
    driftBoostMult: 1.14,
    offRoadRetention: 0.56,
    weight: 0.9,
    statBars: { speed: 5, accel: 3, drift: 5, weight: 2 },
  },
  monster: {
    id: 'monster',
    topSpeed: 56.5,
    accel: 44.0,
    handling: 2.35,
    driftBoostMult: 1.0,
    offRoadRetention: 0.84,
    weight: 1.65,
    statBars: { speed: 3, accel: 4, drift: 3, weight: 4 },
  },
  tank: {
    id: 'tank',
    topSpeed: 55.5,
    accel: 40.0,
    handling: 2.15,
    driftBoostMult: 0.98,
    offRoadRetention: 0.76,
    weight: 2.2,
    statBars: { speed: 3, accel: 3, drift: 2, weight: 5 },
  },
};

export interface RaceItemMeta {
  id: RaceItemId;
  name: string;
  shortName: string;
  color: string;
  kind: 'buff' | 'attack';
  desc: string;
  charges: number;
}

export const RACE_ITEMS: Record<RaceItemId, RaceItemMeta> = {
  turbo: {
    id: 'turbo',
    name: 'Turbo Boost',
    shortName: 'TURBO',
    color: '#ffa23a',
    kind: 'buff',
    desc: 'Bùng nổ +55% tốc độ & xuyên off-road',
    charges: 1,
  },
  triple_turbo: {
    id: 'triple_turbo',
    name: 'Triple Turbo',
    shortName: '3x TURBO',
    color: '#ffc95c',
    kind: 'buff',
    desc: '3 lần kích hoạt tăng tốc liên tiếp',
    charges: 3,
  },
  shield: {
    id: 'shield',
    name: 'Khiên Aegis',
    shortName: 'KHIÊN',
    color: '#7ed3b2',
    kind: 'buff',
    desc: 'Chặn 1 đòn đánh & húc văng đối thủ',
    charges: 1,
  },
  star: {
    id: 'star',
    name: 'Siêu Sao Vô Địch',
    shortName: 'SIÊU SAO',
    color: '#ffe39a',
    kind: 'buff',
    desc: 'Bất tử +35% tốc độ, đâm văng mọi xe',
    charges: 1,
  },
  rocket: {
    id: 'rocket',
    name: 'Tên Lửa Đuổi',
    shortName: 'TÊN LỬA',
    color: '#ff6f5c',
    kind: 'attack',
    desc: 'Khóa mục tiêu xe ngay phía trước',
    charges: 1,
  },
  oil_mine: {
    id: 'oil_mine',
    name: 'Bẫy Dầu Plasma',
    shortName: 'BẪY DẦU',
    color: '#b592f0',
    kind: 'attack',
    desc: 'Thả bẫy sau lưng làm xe địch xoay vòng',
    charges: 1,
  },
  emp: {
    id: 'emp',
    name: 'Bão Sét EMP',
    shortName: 'SÉT EMP',
    color: '#8cc4ff',
    kind: 'attack',
    desc: 'Giáng sét thu nhỏ & làm chậm mọi xe xếp trên',
    charges: 1,
  },
  apex_strike: {
    id: 'apex_strike',
    name: 'Apex Strike',
    shortName: 'SĂN TOP 1',
    color: '#6aa8ff',
    kind: 'attack',
    desc: 'Bay thẳng tới nổ tung xe dẫn đầu hạng 1!',
    charges: 1,
  },
};

export const ALL_RACE_ITEM_IDS: RaceItemId[] = Object.keys(RACE_ITEMS) as RaceItemId[];

/**
 * Smart rank-based item roulette weights (Mario Kart style balance).
 */
export function pickWeightedItemForRank(rank: number): RaceItemId {
  let table: [RaceItemId, number][];
  if (rank <= 2) {
    table = [
      ['oil_mine', 34],
      ['shield', 32],
      ['turbo', 24],
      ['rocket', 10],
    ];
  } else if (rank <= 5) {
    table = [
      ['rocket', 26],
      ['turbo', 20],
      ['triple_turbo', 18],
      ['shield', 14],
      ['oil_mine', 12],
      ['apex_strike', 6],
      ['star', 4],
    ];
  } else {
    table = [
      ['star', 24],
      ['triple_turbo', 24],
      ['emp', 20],
      ['apex_strike', 18],
      ['rocket', 14],
    ];
  }

  let total = 0;
  for (const [, w] of table) total += w;
  let r = Math.random() * total;
  for (const [id, w] of table) {
    r -= w;
    if (r <= 0) return id;
  }
  return table[0][0];
}
