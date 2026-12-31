import { icon, IconName } from '../ui/icons';
import { touchSettings } from '../ui/touchSettings';
import { RACE_ITEMS } from './raceConstants';
import { RaceItemId } from './raceTypes';

export interface RaceTouchInput {
  steer: number; // -1..1
  drift: boolean;
  useItem: boolean;
  brake: number;
}

export interface RaceTouchController {
  getInput: () => RaceTouchInput;
  updateItemVisual: (item: RaceItemId | null, charges: number, driftTier: number) => void;
  destroy: () => void;
}

/**
 * Ergonomic landscape mobile controls for Grand Prix Racing:
 * - Auto-Accelerate enabled so thumbs focus on steering, drifting & item combat
 * - Left: slide the thumb sideways anywhere to steer (or two buttons, by choice in settings)
 * - Right: Large DRIFT button + ITEM button displaying current item icon
 */
export function createRaceTouchControls(
  container: HTMLElement,
  labels?: Record<'item' | 'drift', { icon: IconName; label: string }>
): RaceTouchController {
  const layer = document.createElement('div');
  layer.className = 'race-touch-layer';
  layer.innerHTML = `
    <div id="rt-slide" class="rt-slide pointer-auto" role="slider" aria-label="Vuốt để lái">
      <div class="rt-track idle">
        ${icon('left')}
        <div class="rt-thumb"></div>
        ${icon('right')}
      </div>
    </div>

    <div class="race-touch-left pointer-auto">
      <button id="rt-left" class="race-touch-steer" aria-label="Rẽ trái">${icon('left')}</button>
      <button id="rt-right" class="race-touch-steer" aria-label="Rẽ phải">${icon('right')}</button>
    </div>

    <div class="race-touch-right pointer-auto">
      <button id="rt-item" class="race-touch-action item-btn" aria-label="${labels?.item.label ?? 'Dùng đạo cụ'}">
        <span id="rt-item-icon" class="rt-icon">${icon(labels?.item.icon ?? 'crate')}</span>
        <span id="rt-item-sub" class="rt-sub">${labels?.item.label ?? 'Đạo cụ'}</span>
      </button>
      <button id="rt-drift" class="race-touch-action drift-btn" aria-label="${labels?.drift.label ?? 'Drift'}">
        <span class="rt-icon">${icon(labels?.drift.icon ?? 'drift')}</span>
        <span class="rt-sub">${labels?.drift.label ?? 'Drift'}</span>
      </button>
    </div>
  `;
  container.appendChild(layer);

  const btnLeft = layer.querySelector('#rt-left') as HTMLButtonElement;
  const btnRight = layer.querySelector('#rt-right') as HTMLButtonElement;
  const btnDrift = layer.querySelector('#rt-drift') as HTMLButtonElement;
  const btnItem = layer.querySelector('#rt-item') as HTMLButtonElement;
  const itemIconEl = layer.querySelector('#rt-item-icon') as HTMLElement;
  const itemSubEl = layer.querySelector('#rt-item-sub') as HTMLElement;

  // The bar appears under the thumb; its centre is dragged along once the thumb passes the end,
  // so steering back the other way responds immediately.
  const REACH = 64;
  const zone = layer.querySelector('#rt-slide') as HTMLElement;
  const track = zone.querySelector('.rt-track') as HTMLElement;
  const thumb = zone.querySelector('.rt-thumb') as HTMLElement;
  let slideId: number | null = null;
  let originX = 0;
  let slide = 0;

  const drawSlide = () => {
    thumb.style.transform = `translateX(${slide * REACH}px)`;
  };
  const placeTrack = (x: number, y?: number) => {
    const box = zone.getBoundingClientRect();
    track.style.left = `${x - box.left}px`;
    if (y !== undefined) track.style.top = `${y - box.top}px`;
  };
  const releaseSlide = () => {
    slideId = null;
    slide = 0;
    track.classList.add('idle');
    track.style.left = track.style.top = '';
    drawSlide();
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (slideId !== null) return;
    slideId = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    originX = e.clientX;
    track.classList.remove('idle');
    placeTrack(originX, e.clientY);
    drawSlide();
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== slideId) return;
    const dx = e.clientX - originX;
    if (Math.abs(dx) > REACH) {
      originX = e.clientX - Math.sign(dx) * REACH;
      placeTrack(originX);
    }
    slide = Math.max(-1, Math.min(1, dx / REACH));
    drawSlide();
  });
  const endSlide = (e: PointerEvent) => {
    if (e.pointerId === slideId) releaseSlide();
  };
  zone.addEventListener('pointerup', endSlide);
  zone.addEventListener('pointercancel', endSlide);

  const applyMode = () => {
    layer.dataset.steer = touchSettings.steer;
    leftHeld = rightHeld = false;
    releaseSlide();
  };

  let leftHeld = false;
  let rightHeld = false;
  let driftHeld = false;
  let itemTapped = false;

  const bindHold = (el: HTMLElement, onChange: (down: boolean) => void) => {
    const down = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('pressed');
      onChange(true);
    };
    const up = (e: PointerEvent) => {
      e.preventDefault();
      el.classList.remove('pressed');
      onChange(false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  };

  const unLeft = bindHold(btnLeft, (v) => (leftHeld = v));
  const unRight = bindHold(btnRight, (v) => (rightHeld = v));
  const unDrift = bindHold(btnDrift, (v) => (driftHeld = v));
  const unItem = bindHold(btnItem, (v) => {
    if (v) itemTapped = true;
  });

  applyMode();
  window.addEventListener('touchsettings', applyMode);

  const getInput = (): RaceTouchInput => {
    const useItem = itemTapped;
    itemTapped = false;
    // Fine near the centre, full lock at the end.
    const eased = Math.sign(slide) * Math.pow(Math.abs(slide), 1.35);
    const steer = touchSettings.steer === 'slide' ? eased : (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);
    return { steer, drift: driftHeld, useItem, brake: 0 };
  };

  const updateItemVisual = (item: RaceItemId | null, charges: number, driftTier: number) => {
    if (item) {
      const meta = RACE_ITEMS[item];
      itemIconEl.innerHTML = icon(meta.id);
      itemSubEl.textContent = charges > 1 ? `x${charges}` : meta.shortName;
      btnItem.style.borderColor = meta.color;
      btnItem.classList.add('ready');
    } else {
      itemIconEl.innerHTML = icon('crate');
      itemSubEl.textContent = 'Đạo cụ';
      btnItem.style.borderColor = '';
      btnItem.classList.remove('ready');
    }
    btnDrift.dataset.tier = String(driftTier);
  };

  const destroy = () => {
    window.removeEventListener('touchsettings', applyMode);
    unLeft();
    unRight();
    unDrift();
    unItem();
    layer.remove();
  };

  return {
    getInput,
    updateItemVisual,
    destroy,
  };
}
