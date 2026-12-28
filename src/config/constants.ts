export type CarTypeId = 'buggy' | 'tank' | 'monster' | 'rc';

export type PowerUpType = 'giant' | 'bomb_rain' | 'reflect_shield' | 'emp';

export type UpgradeId = 'weapon_up' | 'max_hp' | 'ram_spikes' | 'nitro_speed';

export interface CarSpec {
  id: CarTypeId;
  name: string;
  subtitle: string;
  role: string;
  maxHp: number;
  speed: number;
  nitroSpeedMult: number;
  mass: number;
  radius: number;
  turnSpeed: number;
  weaponName: string;
  weaponDesc: string;
  tierNames: [string, string, string];
  tierDescs: [string, string, string];
  weaponCooldown: number;
  weaponRange: number;
  weaponDamage: number;
  defaultColor: string;
  accentColor: string;
  statBars: {
    hp: number; // 1..5
    speed: number;
    power: number;
    weight: number;
  };
}

export const ARENA = {
  WIDTH: 320,
  DEPTH: 216,
  HALF_W: 160,
  HALF_D: 108,
  CORNER_RADIUS: 44,
  WALL_HEIGHT: 4.5,
  WALL_THICKNESS: 3.5,
} as const;

export const MATCH = {
  DURATION: 180, // 3 minutes
  FINAL_OVERDRIVE_TIME: 30,
  RESPAWN_DELAY: 2.5,
  SPAWN_SHIELD: 2.0,
  BOT_COUNT: 7, // 1 player + 7 bots = 8 cars in grand arena
  ASSIST_WINDOW: 5.0,
  KILL_SCORE: 25,
  ASSIST_SCORE: 15,
  POWERUP_INTERVAL: 20,
  POWERUP_COUNTDOWN: 3.0,
} as const;

export const OVERDRIVE = {
  INNER_HALF_W: 125,
  INNER_HALF_D: 84,
  SPEED_MULT: 1.3,
  NITRO_REGEN_MULT: 2.0,
  DRIFT_NITRO_GAIN: 25,
  NITRO_TURN_MULT: 0.5,
  NITRO_RAM_MULT: 1.8,
} as const;

export const BOUNTY = {
  MAX_CORES: 5,
  CORE_DMG_BONUS: 0.12,
  CORE_SPEED_PENALTY: 0.05,
  CORE_SCORE_PER_SEC: 15,
  CORE_BANK_VALUE: 100,
  CORE_COMBO_THRESHOLD: 3,
  CORE_COMBO_BONUS: 50,
  CORE_DROP_RATIO: 0.7,
  KILL_CORES: 2,
  CRATE_CORES: 2,
  MOST_WANTED_MIN_CORES: 3,
  EXTRACTION_FIRST_DELAY: 18,
  EXTRACTION_INTERVAL: 25,
  EXTRACTION_DURATION: 14,
  EXTRACTION_HOLD_TIME: 2.5,
  EXTRACTION_RADIUS: 16,
  EXTRACTION_HEAL_RATIO: 0.4,
  EXTRACTION_ZONES: [
    { x: -115, z: 0, label: 'ĐẦU TÂY' },
    { x: 115, z: 0, label: 'ĐẦU ĐÔNG' },
  ],
} as const;

export const PHYSICS = {
  GRAVITY: 38,
  GROUND_FRICTION: 0.90,
  DRIFT_GRIP: 6.5,
  NORMAL_GRIP: 12.0,
  AIR_CLEARANCE_Y: 1.15, // Above this height, ignore ground hazards/walls/low projectiles
  NITRO_DRAIN: 36, // per sec
  NITRO_REGEN: 14, // per sec
  MAX_NITRO: 100,
  RAM_BASE_DAMAGE: 10,
} as const;

export const CAR_SPECS: Record<CarTypeId, CarSpec> = {
  buggy: {
    id: 'buggy',
    name: 'Apex GT Striker',
    subtitle: 'Cân Bằng • Đa Năng',
    role: 'Xe thể thao gắn súng Plasma đôi & tên lửa tự tìm',
    maxHp: 125,
    speed: 26.0,
    nitroSpeedMult: 1.48,
    mass: 1.15,
    radius: 2.1,
    turnSpeed: 7.2,
    weaponName: 'Twin Plasma Cannon',
    weaponDesc: 'Cấp 2: Nòng Rail xanh nảy tường • Cấp 3: Đạn đôi song song + 2 Tên lửa tự tìm',
    tierNames: ['Twin Plasma Cannon', 'Heavy Quad-Rail Twin', 'Apex Missile Battery'],
    tierDescs: [
      '2 nòng Plasma bắn luân phiên',
      'Nòng Rail dài + đạn xanh-vàng nảy tường tốc độ cao',
      'Bắn chùm đôi cùng lúc + bệ vai phóng 2 tên lửa tự tìm',
    ],
    weaponCooldown: 0.34,
    weaponRange: 36,
    weaponDamage: 16,
    defaultColor: '#e61c3d',
    accentColor: '#ffbe0b',
    statBars: { hp: 3, speed: 4, power: 4, weight: 3 },
  },
  tank: {
    id: 'tank',
    name: 'Titan Siege Dozer',
    subtitle: 'Giáp Nặng • Tên Lửa Nổ Lan',
    role: 'Xe ủi giáp nặng bắn loạt tên lửa nổ lan AoE cực đã',
    maxHp: 195,
    speed: 21.0,
    nitroSpeedMult: 1.52,
    mass: 2.3,
    radius: 2.45,
    turnSpeed: 5.4,
    weaponName: 'Salvo Rocket Pod',
    weaponDesc: 'Cấp 2: Pháo 3 nòng & lưỡi ủi gai • Cấp 3: Kèm pháo cối lửa cầu vồng + Sóng Nitro',
    tierNames: ['Salvo Rocket Pod', 'Tri-Barrel Siege Pod', 'Inferno Dreadnought'],
    tierDescs: [
      'Loạt 2 tên lửa nổ lan AoE',
      'Pháo 3 nòng bắn loạt 3 tên lửa rộng + lưỡi ủi gai +45% húc',
      'Tháp pháo giáp lửa bắn kèm đạn cối cầu vồng + Sóng xung kích Nitro',
    ],
    weaponCooldown: 1.15,
    weaponRange: 38,
    weaponDamage: 22,
    defaultColor: '#f59e0b',
    accentColor: '#fb5607',
    statBars: { hp: 5, speed: 2, power: 5, weight: 5 },
  },
  monster: {
    id: 'monster',
    name: 'Goliath 4x4 Brawler',
    subtitle: 'Đầm Chắc • Cận Chiến',
    role: 'SUV bọc thép với vòng lưỡi cưa năng lượng & từ trường',
    maxHp: 165,
    speed: 24.0,
    nitroSpeedMult: 1.5,
    mass: 1.8,
    radius: 2.3,
    turnSpeed: 6.4,
    weaponName: 'Plasma Saw Ring',
    weaponDesc: 'Cấp 2: Vòng cưa kép làm chậm địch • Cấp 3: Cuộn Tesla hút địch + Xung điện nổ',
    tierNames: ['Plasma Saw Ring', 'Overclocked Dual-Saw', 'Vortex Gravity Saw'],
    tierDescs: [
      'Vòng 16 răng cưa xoay cận chiến',
      'Vòng cưa kép phóng to 1.28x + chém làm chậm địch 25%',
      'Cuộn Tesla 3 vòng hút xe địch + phóng vòng xung điện mỗi 3s',
    ],
    weaponCooldown: 0.28,
    weaponRange: 6.8,
    weaponDamage: 15,
    defaultColor: '#00a896',
    accentColor: '#00f5d4',
    statBars: { hp: 4, speed: 3, power: 4, weight: 4 },
  },
  rc: {
    id: 'rc',
    name: 'Hyper-F1 Cyber',
    subtitle: 'Siêu Tốc • Cơ Động',
    role: 'Siêu xe F1 tương lai nạp tia Railgun & rải mìn drift',
    maxHp: 100,
    speed: 29.5,
    nitroSpeedMult: 1.44,
    mass: 0.9,
    radius: 1.95,
    turnSpeed: 8.6,
    weaponName: 'Pulse Railgun',
    weaponDesc: 'Cấp 2: Cuộn điện từ tia dày + rải mìn drift • Cấp 3: Tia kép Hyper-Arc + Dash điện',
    tierNames: ['Pulse Railgun', 'Twin-Coil Railgun', 'Hyper-Arc Accelerator'],
    tierDescs: [
      'Tia laser điện từ chính xác cao',
      '4 cuộn điện từ tia xuyên dày hơn + rải mìn khi drift',
      'Cánh năng lượng bắn tia Railgun kép song song + Dash điện Nitro',
    ],
    weaponCooldown: 0.9,
    weaponRange: 37,
    weaponDamage: 28,
    defaultColor: '#3a86ff',
    accentColor: '#00f5d4',
    statBars: { hp: 2, speed: 5, power: 4, weight: 2 },
  },
};

export const BOT_PROFILES = [
  { name: 'Vortex-02', color: '#ff4d6d', accent: '#ffbe0b', number: '02' },
  { name: 'Cobalt-03', color: '#2563eb', accent: '#38bdf8', number: '03' },
  { name: 'Solaris-04', color: '#f59e0b', accent: '#ffffff', number: '04' },
  { name: 'Venom-05', color: '#10b981', accent: '#a7f3d0', number: '05' },
  { name: 'Valkyrie-06', color: '#ec4899', accent: '#fde047', number: '06' },
  { name: 'Apex-07', color: '#06b6d4', accent: '#f97316', number: '07' },
  { name: 'Blaze-08', color: '#ea580c', accent: '#fef08a', number: '08' },
];

export const PINBALL_BUMPERS = [
  { x: -48, z: -32, radius: 3.6 },
  { x: 48, z: -32, radius: 3.6 },
  { x: -48, z: 32, radius: 3.6 },
  { x: 48, z: 32, radius: 3.6 },
  { x: -102, z: -38, radius: 3.4 },
  { x: 102, z: -38, radius: 3.4 },
  { x: -102, z: 38, radius: 3.4 },
  { x: 102, z: 38, radius: 3.4 },
];

export const SPRING_PADS = [
  { x: -125, z: 0, dirX: 1, dirZ: 0, radius: 4.2 },
  { x: 125, z: 0, dirX: -1, dirZ: 0, radius: 4.2 },
  { x: 0, z: -78, dirX: 0, dirZ: 1, radius: 4.2 },
  { x: 0, z: 78, dirX: 0, dirZ: -1, radius: 4.2 },
  { x: -72, z: -64, dirX: 0.7, dirZ: 0.7, radius: 3.8 },
  { x: 72, z: 64, dirX: -0.7, dirZ: -0.7, radius: 3.8 },
];

export const ELECTRIC_TRAPS = [
  { x: -75, z: 0, w: 9.5, d: 9.5, phaseOffset: 0 },
  { x: 75, z: 0, w: 9.5, d: 9.5, phaseOffset: 3.5 },
  { x: 0, z: -44, w: 9.5, d: 9.5, phaseOffset: 1.8 },
  { x: 0, z: 44, w: 9.5, d: 9.5, phaseOffset: 5.2 },
  { x: -65, z: 54, w: 8.5, d: 8.5, phaseOffset: 2.4 },
  { x: 65, z: -54, w: 8.5, d: 8.5, phaseOffset: 4.6 },
];

export const SWEEPER_BARS = [
  { x: -28, z: 0, length: 13.5, speed: 0.75, phase: 0 },
  { x: 28, z: 0, length: 13.5, speed: -0.75, phase: Math.PI * 0.5 },
  { x: -95, z: 0, length: 11.5, speed: 0.65, phase: 1.1 },
  { x: 95, z: 0, length: 11.5, speed: -0.65, phase: 2.2 },
];

export interface UpgradeOption {
  id: UpgradeId;
  title: string;
  desc: string;
  badge: string;
  color: string;
}

export const UPGRADE_OPTIONS: UpgradeOption[] = [
  {
    id: 'weapon_up',
    title: 'Nâng Cấp Vũ Khí',
    desc: 'Mở khóa cấp tiến hóa vũ khí đặc trưng & +18% sát thương',
    badge: 'VŨ KHÍ',
    color: '#ff4d6d',
  },
  {
    id: 'max_hp',
    title: 'Khung Hợp Kim Titan',
    desc: '+22% Máu tối đa & hồi ngay 45% lượng máu đã mất',
    badge: 'SINH TỒN',
    color: '#2ec4b6',
  },
  {
    id: 'ram_spikes',
    title: 'Cản Gai Húc Địch',
    desc: '+45% sát thương húc va chạm & tăng lực đẩy knockback',
    badge: 'VA CHẠM',
    color: '#ff9f1c',
  },
  {
    id: 'nitro_speed',
    title: 'Động Cơ Turbo',
    desc: '+12% Tốc độ chạy & +35% tốc độ hồi năng lượng Nitro',
    badge: 'TỐC ĐỘ',
    color: '#4cc9f0',
  },
];

export const POWERUP_INFO: Record<PowerUpType, { label: string; color: string; duration: number }> = {
  giant: { label: 'KHỔNG LỒ HÓA!', color: '#ff9f1c', duration: 9 },
  bomb_rain: { label: 'MƯA BOM OANH TẠC!', color: '#ff3b5c', duration: 7 },
  reflect_shield: { label: 'KHIÊN PHẢN ĐẠN!', color: '#00f5d4', duration: 9 },
  emp: { label: 'SÓNG XUNG KÍCH EMP!', color: '#7209b7', duration: 2.5 },
};
