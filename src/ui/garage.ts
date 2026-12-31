import { CarTypeId } from '../config/constants';
import { Medal, MEDAL_NAMES, medalFor, nextMedal, PAINTS, carColors, selectedPaint, skateMedal, nextSkateMedal, skateRecord, trackRecord } from '../game/progress';
import { RaceTrackId } from '../race/raceTypes';
import { icon } from './icons';

const seconds = (s: number) => s.toFixed(2).replace('.', ',');

export const medalTag = (medal: Medal | null) =>
  medal ? `<span class="medal medal-${medal}">${MEDAL_NAMES[medal]}</span>` : '';

export const unlockedHtml = (names: string[]) =>
  names.length ? `<div class="end-unlocked">${names.map((n) => `<span>${icon('star')}Đã mở: <b>${n}</b></span>`).join('')}</div>` : '';

/** Best lap and medal on a track card, or what to aim for first. */
export function trackRecordHtml(id: RaceTrackId): string {
  const { lap } = trackRecord(id);
  if (lap === null) return `Đồng: dưới ${nextMedal(id)!.lap}s`;
  return `<b>${seconds(lap)}s</b>${medalTag(medalFor(id, lap))}`;
}

export function skateRecordHtml(id: RaceTrackId): string {
  const best = skateRecord(id);
  const n = (v: number) => v.toLocaleString('vi-VN');
  if (best === null) return `Đồng: ${n(nextSkateMedal(id, 0)!.score)} điểm`;
  return `<b>${n(best)}</b>${medalTag(skateMedal(id, best))}`;
}

export function paintRowHtml(car: CarTypeId): string {
  const current = selectedPaint(car);
  return `
    <div class="paint-row pointer-auto">
      <span id="paint-label" class="paint-label">Màu sơn: <b>${current.name}</b></span>
      <div class="paint-swatches">
        ${PAINTS.map((p) => {
          const { color, accent } = carColors(car, p.id);
          const open = p.done();
          return `<button class="paint-swatch ${p.id === current.id ? 'selected' : ''} ${open ? '' : 'locked'}" data-paint="${p.id}"
            aria-label="${p.name}${open ? '' : `, khóa: ${p.how}`}" title="${p.name}${open ? '' : `: ${p.how}`}"
            style="--c:${color};--a:${accent}">${open ? '' : icon('lock')}</button>`;
        }).join('')}
      </div>
    </div>`;
}

export function bindPaintRow(root: HTMLElement, onPick: (id: string) => void) {
  const label = root.querySelector('#paint-label') as HTMLElement | null;
  root.querySelectorAll<HTMLElement>('[data-paint]').forEach((el) => {
    el.addEventListener('click', () => {
      const paint = PAINTS.find((p) => p.id === el.dataset.paint)!;
      if (paint.done()) onPick(paint.id);
      else if (label) label.innerHTML = `${paint.name}: <b>${paint.how}</b>`;
    });
  });
}
