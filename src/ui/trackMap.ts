import { RaceTrackSpline } from '../race/trackSpline';
import { RaceTrackId } from '../race/raceTypes';

const cache = new Map<RaceTrackId, string>();

/** Outline of the lap as a small SVG, for the track picker. */
export function trackMapSvg(id: RaceTrackId): string {
  let svg = cache.get(id);
  if (!svg) {
    const track = new RaceTrackSpline(id);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const k = Math.min(108 / (maxX - minX), 56 / (maxZ - minZ));
    const px = (x: number) => (60 + (x - (minX + maxX) / 2) * k).toFixed(1);
    const pz = (z: number) => (32 + (z - (minZ + maxZ) / 2) * k).toFixed(1);
    const pts = track.samples.filter((_, i) => i % 5 === 0).map((s) => `${px(s.pos.x)} ${pz(s.pos.z)}`);
    const s0 = track.samples[0].pos;
    svg = `<svg class="track-map" viewBox="0 0 120 64" fill="none" aria-hidden="true"><path d="M${pts.join('L')}Z" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><circle cx="${px(s0.x)}" cy="${pz(s0.z)}" r="3.2" class="track-map-start"/></svg>`;
    cache.set(id, svg);
  }
  return svg;
}
