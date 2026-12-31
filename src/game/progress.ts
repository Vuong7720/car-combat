import { CAR_SPECS, CarTypeId } from '../config/constants';
import { RACE_TRACKS } from '../race/raceConstants';
import { RaceTrackId } from '../race/raceTypes';

const KEY = 'apex_progress';
const TRACK_IDS = Object.keys(RACE_TRACKS) as RaceTrackId[];

export type Medal = 'gold' | 'silver' | 'bronze';
export const MEDAL_NAMES: Record<Medal, string> = { gold: 'Vàng', silver: 'Bạc', bronze: 'Đồng' };

interface TrackRecord {
  lap: number | null;
  race: number | null;
  wins: number;
}

interface Progress {
  races: number;
  podiums: number;
  battleWins: number;
  kills: number;
  tracks: Partial<Record<RaceTrackId, TrackRecord>>;
  paint: Partial<Record<CarTypeId, string>>;
  /** Best skateboard score of each track. */
  skate: Partial<Record<RaceTrackId, number>>;
}

const progress: Progress = { races: 0, podiums: 0, battleWins: 0, kills: 0, tracks: {}, paint: {}, skate: {} };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  for (const k of ['races', 'podiums', 'battleWins', 'kills'] as const) {
    if (Number.isFinite(saved[k])) progress[k] = saved[k];
  }
  Object.assign(progress.paint, saved.paint);
  for (const id of TRACK_IDS) if (Number(saved.skate?.[id]) > 0) progress.skate[id] = Number(saved.skate[id]);
  for (const id of TRACK_IDS) {
    const r = saved.tracks?.[id];
    if (r) progress.tracks[id] = { lap: Number(r.lap) || null, race: Number(r.race) || null, wins: Number(r.wins) || 0 };
  }
} catch {
  // Unreadable save: start fresh.
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Private browsing: progress lasts for this visit only.
  }
}

export function trackRecord(id: RaceTrackId): TrackRecord {
  return (progress.tracks[id] ??= { lap: null, race: null, wins: 0 });
}

export function medalFor(id: RaceTrackId, lap: number | null): Medal | null {
  if (lap === null) return null;
  const [gold, silver, bronze] = RACE_TRACKS[id].medalLaps;
  return lap <= gold ? 'gold' : lap <= silver ? 'silver' : lap <= bronze ? 'bronze' : null;
}

/** The next medal to aim for and the lap time it takes. */
export function nextMedal(id: RaceTrackId): { medal: Medal; lap: number } | null {
  const have = medalFor(id, trackRecord(id).lap);
  const [gold, silver, bronze] = RACE_TRACKS[id].medalLaps;
  if (have === 'gold') return null;
  if (have === 'silver') return { medal: 'gold', lap: gold };
  return have === 'bronze' ? { medal: 'silver', lap: silver } : { medal: 'bronze', lap: bronze };
}

const hasGold = (id: RaceTrackId) => medalFor(id, trackRecord(id).lap) === 'gold';

interface Goal {
  how: string;
  done: () => boolean;
}

/** Cars that must be earned before racing them. The arena keeps every car open. */
const CAR_GOALS: Partial<Record<CarTypeId, Goal>> = {
  tank: { how: 'Về đích 1 cuộc đua để mở', done: () => progress.races >= 1 },
  rc: { how: 'Về đích trong top 3 để mở', done: () => progress.podiums >= 1 },
};

export interface Paint extends Goal {
  id: string;
  name: string;
  /** null keeps the car's own colours. */
  color: string | null;
  accent: string | null;
}

const win = (id: RaceTrackId): Goal => ({ how: `Về nhất ở ${RACE_TRACKS[id].name}`, done: () => trackRecord(id).wins > 0 });

export const PAINTS: Paint[] = [
  { id: 'stock', name: 'Nguyên bản', color: null, accent: null, how: '', done: () => true },
  { id: 'pearl', name: 'Trắng ngọc', color: '#e9e6df', accent: '#c23b2a', how: 'Về đích 1 cuộc đua', done: () => progress.races >= 1 },
  { id: 'graphite', name: 'Đen than', color: '#23262c', accent: '#ffb238', how: 'Về đích 3 cuộc đua', done: () => progress.races >= 3 },
  { id: 'coast', name: 'Xanh biển', color: '#146b8c', accent: '#f4f1ea', ...win('sunset_bay') },
  { id: 'neon', name: 'Tím đêm', color: '#5a2f96', accent: '#8fe0ea', ...win('neon_canyon') },
  { id: 'ice', name: 'Xanh băng', color: '#8fc4d8', accent: '#1f3d5c', ...win('frost_peak') },
  { id: 'moss', name: 'Xanh rêu', color: '#4b5a34', accent: '#d9c08a', how: 'Thắng 1 trận Đấu trường', done: () => progress.battleWins >= 1 },
  { id: 'copper', name: 'Đồng đỏ', color: '#a4532b', accent: '#f1d3a8', how: 'Hạ 25 xe ở Đấu trường', done: () => progress.kills >= 25 },
  { id: 'gold', name: 'Vàng kim', color: '#c9992e', accent: '#2b2620', how: 'Đạt 1 huy chương vàng', done: () => TRACK_IDS.some(hasGold) },
  { id: 'wine', name: 'Đỏ rượu', color: '#6d1028', accent: '#e8c56a', how: 'Đạt huy chương vàng mọi đường đua', done: () => TRACK_IDS.every(hasGold) },
];

export const carLock = (id: CarTypeId): string | null => {
  const goal = CAR_GOALS[id];
  return goal && !goal.done() ? goal.how : null;
};

export function selectedPaint(car: CarTypeId): Paint {
  const p = PAINTS.find((x) => x.id === progress.paint[car]);
  return p?.done() ? p : PAINTS[0];
}

export function selectPaint(car: CarTypeId, id: string) {
  progress.paint[car] = id;
  save();
}

export function carColors(car: CarTypeId, paintId = selectedPaint(car).id): { color: string; accent: string } {
  const p = PAINTS.find((x) => x.id === paintId) ?? PAINTS[0];
  const spec = CAR_SPECS[car];
  return { color: p.color ?? spec.defaultColor, accent: p.accent ?? spec.accentColor };
}

/** Tells friends apart when several bring a car in its original colours. */
const HUMAN_PALETTE: [string, string][] = [
  ['#c8203a', '#ffb238'],
  ['#1b9a8c', '#c9e4ea'],
  ['#d08a16', '#f4f1ea'],
  ['#7d46b8', '#e6b3cf'],
  ['#1f8a5f', '#ffe066'],
  ['#2f62c4', '#a9d3ee'],
  ['#d3596c', '#f6e8a6'],
  ['#d06a28', '#f4f1ea'],
];

/** Colours of the index-th person in a room. */
export function playerColors(p: { carType: CarTypeId; paint: string }, index: number): { color: string; accent: string } {
  const paint = PAINTS.find((x) => x.id === p.paint);
  if (index === 0 || paint?.color) return carColors(p.carType, p.paint);
  const [color, accent] = HUMAN_PALETTE[index % HUMAN_PALETTE.length];
  return { color, accent };
}

/** Run an update and report, in words, everything it unlocked. */
function unlocksFrom(change: () => void): string[] {
  const goals = [
    ...(Object.keys(CAR_GOALS) as CarTypeId[]).map((id) => ({ label: `Xe ${CAR_SPECS[id].name}`, goal: CAR_GOALS[id]! })),
    ...PAINTS.map((p) => ({ label: `Màu sơn ${p.name}`, goal: p as Goal })),
  ];
  const before = goals.map((g) => g.goal.done());
  change();
  save();
  return goals.filter((g, i) => !before[i] && g.goal.done()).map((g) => g.label);
}

/** Returns true when the lap beats the stored record. */
export function recordLap(id: RaceTrackId, lap: number): { best: boolean; unlocked: string[] } {
  const r = trackRecord(id);
  const best = r.lap === null || lap < r.lap;
  return { best, unlocked: best ? unlocksFrom(() => (r.lap = lap)) : [] };
}

export function recordRace(id: RaceTrackId, rank: number, time: number): { best: boolean; unlocked: string[] } {
  const r = trackRecord(id);
  const best = r.race === null || time < r.race;
  const unlocked = unlocksFrom(() => {
    progress.races++;
    if (rank <= 3) progress.podiums++;
    if (rank === 1) r.wins++;
    if (best) r.race = time;
  });
  return { best, unlocked };
}

export function recordBattle(won: boolean, kills: number): string[] {
  return unlocksFrom(() => {
    if (won) progress.battleWins++;
    progress.kills += kills;
  });
}

/** Skateboard scores for gold, silver and bronze. */
const SKATE_GOALS: Record<RaceTrackId, [number, number, number]> = {
  sunset_bay: [200000, 90000, 35000],
  neon_canyon: [170000, 80000, 28000],
  frost_peak: [130000, 60000, 25000],
};

export interface SkateResult {
  score: number;
  bestCombo: number;
  orbs: number;
  orbTotal: number;
  time: number;
  medal: Medal | null;
  best: boolean;
  record: number;
  next: { name: string; score: number } | null;
}

export const skateRecord = (id: RaceTrackId): number | null => progress.skate[id] ?? null;

export function skateMedal(id: RaceTrackId, score: number): Medal | null {
  const [gold, silver, bronze] = SKATE_GOALS[id];
  return score >= gold ? 'gold' : score >= silver ? 'silver' : score >= bronze ? 'bronze' : null;
}

export function nextSkateMedal(id: RaceTrackId, score: number): { name: string; score: number } | null {
  const [gold, silver, bronze] = SKATE_GOALS[id];
  if (score >= gold) return null;
  return score >= silver ? { name: MEDAL_NAMES.gold, score: gold } : score >= bronze ? { name: MEDAL_NAMES.silver, score: silver } : { name: MEDAL_NAMES.bronze, score: bronze };
}

export function recordSkate(id: RaceTrackId, score: number): Pick<SkateResult, 'best' | 'record' | 'next'> {
  const best = score > (progress.skate[id] ?? 0);
  if (best) {
    progress.skate[id] = score;
    save();
  }
  return { best, record: progress.skate[id] ?? score, next: nextSkateMedal(id, score) };
}
