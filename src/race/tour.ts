import * as THREE from 'three';
import { audioPrefs } from '../audio/prefs';
import { SceneGraphics } from '../scene/lighting';
import { icon, IconName, musicButton } from '../ui/icons';
import { isTouchDevice } from '../utils/mobile';
import { RACE_CONFIG, RACE_TRACKS } from './raceConstants';
import { RaceManager } from './raceManager';
import { createRaceTouchControls, RaceTouchController } from './raceTouchControls';
import { RaceTrackId } from './raceTypes';
import { NATIVE_TIME, TimeOfDay } from './shaders/mood';
import { assistSteer } from './steerAssist';
import { TourCamera } from './tourCamera';
import { touchSettings } from '../ui/touchSettings';

type Drive = 'auto' | 'manual' | 'parked';

const HOURS: [TimeOfDay, string][] = [['dawn', 'Bình minh'], ['day', 'Ban ngày'], ['dusk', 'Hoàng hôn'], ['night', 'Đêm']];
const DRIVES: [Drive, string, IconName][] = [['auto', 'Tự lái', 'assist'], ['manual', 'Cầm lái', 'steer'], ['parked', 'Đỗ xe', 'park']];

/** Viewpoints: park at the road nearest to `from` and look towards `look`. */
interface Spot {
  name: string;
  from: [x: number, z: number];
  look: [x: number, y: number, z: number];
  /** Some sights only show at a certain hour. */
  hour?: TimeOfDay;
}
const SPOTS: Record<RaceTrackId, Spot[]> = {
  sunset_bay: [
    { name: 'Cây Thế Giới', from: [180, -40], look: [90, 60, 48] },
    { name: 'Đảo bay', from: [230, 60], look: [445, 92, 95] },
    { name: 'Hải đăng', from: [175, 255], look: [140, 20, 140] },
  ],
  neon_canyon: [
    { name: 'Cá voi trên hồ', from: [-70, 260], look: [-70, 46, 385] },
    { name: 'Hành tinh', from: [0, -150], look: [-254, 305, 918], hour: 'night' },
  ],
  frost_peak: [
    { name: 'Rồng cổ', from: [105, -262], look: [125, 24, -200] },
    { name: 'Cực quang', from: [-60, 60], look: [0, 220, -400], hour: 'night' },
    { name: 'Cung điện pha lê', from: [150, 120], look: [180, 40, 206] },
  ],
};

/** Cruising speed in units per second, about 90 km/h on the clock. */
const CRUISE = 90 / RACE_CONFIG.KMH_SCALE;

/** Sightseeing: one car, any hour of the day, a camera that goes anywhere, and no race. */
export class Tour {
  private readonly view = new TourCamera();
  private readonly layer = document.createElement('div');
  private readonly touch = isTouchDevice();
  private readonly move = new THREE.Vector3();
  private readonly stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private travelled = 0;
  private pinch = 0;
  private drive: Drive = 'auto';
  private time: TimeOfDay;
  private controls: RaceTouchController | null = null;
  private frames = 0;
  private lastFps = performance.now();

  constructor(
    root: HTMLElement,
    private readonly race: RaceManager,
    private readonly gfx: SceneGraphics,
    private readonly cb: { onHour: (time: TimeOfDay) => void; onToggleMute: () => boolean; onToggleFullscreen: () => void; onExit: () => void }
  ) {
    const track = race.currentTrackId;
    // On a phone the buttons cover the lower third
    if (this.touch) this.view.drop = -0.03;
    this.time = NATIVE_TIME[track];
    root.innerHTML = '';
    this.layer.className = 'tour';
    this.layer.innerHTML = `
      <div class="tour-drag pointer-auto"></div>
      <div class="tour-ui">
        <div class="tour-title">
          <b>${RACE_TRACKS[track].name}</b>
          <span class="tour-fps"></span>
        </div>
        <div class="race-top-right">
          <div class="race-btn-row pointer-auto">
            <button class="icon-btn" data-do="exit">${icon('menu')}Về menu</button>
            <button class="icon-btn" data-do="mute" aria-label="Âm thanh">${icon(audioPrefs.muted ? 'mute' : 'sound')}</button>
            ${musicButton('icon-btn tour-music')}
            <button class="icon-btn" data-do="fullscreen" aria-label="Toàn màn hình">${icon('fullscreen')}</button>
          </div>
        </div>
        <div class="tour-hint"></div>
        <div class="tour-bar">
          <div class="tour-row">
            <div class="tour-group pointer-auto" role="group" aria-label="Thời gian trong ngày">
              ${HOURS.map(([id, name], i) => `<button data-hour="${id}" title="${name} (phím ${i + 1})">${icon(id)}<span>${name}</span></button>`).join('')}
            </div>
            <div class="tour-group pointer-auto" role="group" aria-label="Lái xe">
              ${DRIVES.map(([id, name, ic]) => `<button data-drive="${id}">${icon(ic)}<span>${name}</span></button>`).join('')}
            </div>
          </div>
          <div class="tour-row">
            <div class="tour-group pointer-auto" role="group" aria-label="Đến kỳ quan">
              ${SPOTS[track].map((s, i) => `<button data-spot="${i}">${s.name}</button>`).join('')}
            </div>
            <div class="tour-group pointer-auto">
              <button data-do="free" title="Phím F">${icon('arrow')}<span>Bay tự do</span></button>
              <button data-do="photo" title="Phím P">${icon('camera')}<span>Chụp ảnh</span></button>
              <button data-do="hide" title="Phím H">${icon('eye')}<span>Ẩn nút</span></button>
            </div>
          </div>
        </div>
      </div>
      <div class="tour-flash"></div>
    `;
    root.appendChild(this.layer);
    this.layer.addEventListener('click', this.onClick);
    this.bindDrag(this.layer.querySelector('.tour-drag')!);
    this.setHour(this.time);
    this.setDrive('auto');
    this.view.update(0, gfx.camera, race.player, this.move, false, false);
  }

  private onClick = (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    // Keep Space and Enter from pressing the button again while driving
    b.blur();
    const { hour, drive, spot } = b.dataset;
    if (hour) this.setHour(hour as TimeOfDay);
    else if (drive) this.setDrive(drive as Drive);
    else if (spot) this.visit(SPOTS[this.race.currentTrackId][Number(spot)]);
    else if (b.dataset.do === 'free') this.setFree(!this.view.free);
    else if (b.dataset.do === 'photo') void this.photo();
    else if (b.dataset.do === 'hide') this.hide(true);
    else if (b.dataset.do === 'mute') b.innerHTML = icon(this.cb.onToggleMute() ? 'mute' : 'sound');
    else if (b.dataset.do === 'fullscreen') this.cb.onToggleFullscreen();
    else if (b.dataset.do === 'exit') this.cb.onExit();
  };

  onKey(code: string) {
    const hour = HOURS[Number(code.replace('Digit', '')) - 1];
    if (code.startsWith('Digit') && hour) this.setHour(hour[0]);
    else if (code === 'KeyF') this.setFree(!this.view.free);
    else if (code === 'KeyP') void this.photo();
    else if (code === 'KeyH') this.hide(!this.layer.classList.contains('bare'));
    else if (code === 'KeyT') this.setDrive(this.drive === 'auto' ? 'manual' : 'auto');
    else if (code === 'KeyR') this.race.resetPlayerToTrack();
    else if (!this.view.free && /^(Key[WASD]|Arrow)/.test(code) && this.drive !== 'manual') this.setDrive('manual');
  }

  private mark(attr: string, value: string) {
    this.layer.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));
  }

  private setHour(time: TimeOfDay) {
    this.time = time;
    this.cb.onHour(time);
    this.mark('hour', time);
  }

  private setDrive(drive: Drive) {
    this.drive = drive;
    this.mark('drive', drive);
    const hands = this.touch && drive === 'manual' && !this.view.free;
    if (hands && !this.controls) this.controls = createRaceTouchControls(this.layer);
    if (!hands) {
      this.controls?.destroy();
      this.controls = null;
    }
    this.showHint();
  }

  private setFree(free: boolean) {
    this.view.setFree(free, this.gfx.camera);
    this.layer.querySelector('[data-do="free"]')!.setAttribute('aria-pressed', String(free));
    if (!free) this.view.recentre();
    // Nobody is at the wheel while the camera is away
    this.setDrive(free && this.drive === 'manual' ? 'parked' : this.drive);
  }

  private visit(spot: Spot) {
    if (this.view.free) this.setFree(false);
    const { sample } = this.race.track.distanceToTrack(...spot.from);
    this.race.placePlayer(sample.index / this.race.track.samples.length);
    this.setDrive('parked');
    if (spot.hour) this.setHour(spot.hour);
    this.view.frame(this.race.player, new THREE.Vector3(...spot.look));
  }

  private showHint() {
    const free = this.view.free;
    const text = this.touch
      ? free ? 'Kéo nửa trái để bay, nửa phải để nhìn, chụm để phóng to' : 'Kéo để xoay quanh xe, chụm để phóng to'
      : free
        ? 'Kéo chuột để nhìn. <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> bay, <kbd>E</kbd> <kbd>Q</kbd> lên xuống, <kbd>Shift</kbd> bay nhanh'
        : 'Kéo chuột để xoay quanh xe, lăn chuột để phóng to';
    this.layer.querySelector('.tour-hint')!.innerHTML = `<span>${text}</span>`;
  }

  private hide(bare: boolean) {
    this.layer.classList.toggle('bare', bare);
  }

  private async photo() {
    const blob = await this.gfx.capture();
    if (!blob) return;
    const flash = this.layer.querySelector('.tour-flash')!;
    flash.classList.remove('on');
    void (flash as HTMLElement).offsetWidth;
    flash.classList.add('on');
    const file = new File([blob], `apex-${this.race.currentTrackId}-${this.time}-${Date.now()}.png`, { type: 'image/png' });
    if (this.touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (err) {
        // Closing the share sheet is not a failure
        if ((err as Error).name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  private bindDrag(zone: HTMLElement) {
    zone.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.zoomBy(Math.exp(THREE.MathUtils.clamp(e.deltaY, -120, 120) * 0.0011));
    }, { passive: false });
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      this.travelled = 0;
      if (this.view.free && e.pointerType === 'touch' && this.stick.id < 0 && e.clientX < window.innerWidth * 0.42) {
        Object.assign(this.stick, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
        return;
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.pinch = 0;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick.id) {
        this.stick.dx = THREE.MathUtils.clamp((e.clientX - this.stick.x) / 60, -1, 1);
        this.stick.dy = THREE.MathUtils.clamp((e.clientY - this.stick.y) / 60, -1, 1);
        return;
      }
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
      p.x = e.clientX;
      p.y = e.clientY;
      this.travelled += Math.abs(dx) + Math.abs(dy);
      if (this.pointers.size === 1) {
        this.view.drag(dx, dy);
        return;
      }
      const [a, b] = [...this.pointers.values()];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 0) this.view.zoomBy(this.pinch / Math.max(gap, 1));
      this.pinch = gap;
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) {
        Object.assign(this.stick, { id: -1, dx: 0, dy: 0 });
        return;
      }
      // A plain tap brings the buttons back
      if (this.pointers.delete(e.pointerId) && this.travelled < 8 && e.type === 'pointerup') this.hide(false);
      this.pinch = 0;
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
  }

  update(dt: number, keys: Set<string>) {
    const { race, gfx } = this;
    const car = race.player;
    const axis = (plus: string[], minus: string[]) => (plus.some((k) => keys.has(k)) ? 1 : 0) - (minus.some((k) => keys.has(k)) ? 1 : 0);
    const forward = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    const side = axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const input = car.input;
    input.throttle = input.brake = input.steer = 0;
    input.drift = false;

    if (this.view.free) this.move.set(side + this.stick.dx, axis(['KeyE', 'Space'], ['KeyQ']), forward - this.stick.dy);
    else this.move.set(0, 0, 0);

    if (this.drive === 'auto') {
      input.throttle = car.speed < CRUISE ? 0.7 : 0;
      input.brake = car.speed > CRUISE + 8 ? 0.4 : 0;
      input.steer = assistSteer(car, race.track, 0);
    } else if (this.drive === 'manual') {
      const t = this.controls?.getInput();
      input.throttle = t ? 1 : Math.max(0, forward);
      input.brake = Math.max(0, -forward);
      input.steer = t ? (touchSettings.assist ? assistSteer(car, race.track, t.steer) : t.steer) : side;
      input.drift = t ? t.drift : fast;
    } else if (car.speed > 0.6) {
      input.brake = 0.5;
    }
    if (this.drive === 'parked') car.boostTimer = 0;
    race.updateTour(dt);
    if (this.drive === 'parked' && car.speed < 0.6) car.speed = car.vx = car.vz = car.boostTimer = 0;

    this.view.update(dt, gfx.camera, car, this.move, fast, this.drive === 'manual' && car.speed > 8);
    race.updateScenery(dt, gfx.camera);
    if (this.time === 'night') {
      gfx.setHeadlight({ x: car.x + Math.sin(car.yaw) * 9, y: car.y + 2.4, z: car.z + Math.cos(car.yaw) * 9 });
    }
    const near = this.view.free ? gfx.camera.position : car;
    gfx.updateShadowTarget(near.x, near.z);

    this.frames++;
    const now = performance.now();
    if (now - this.lastFps > 500) {
      this.layer.querySelector('.tour-fps')!.textContent = `${Math.round((this.frames * 1000) / (now - this.lastFps))} FPS`;
      this.frames = 0;
      this.lastFps = now;
    }
  }

  destroy() {
    this.controls?.destroy();
    this.layer.remove();
    this.race.setHour(NATIVE_TIME[this.race.currentTrackId]);
  }
}
