import { audioPrefs } from '../audio/prefs';
import { SkateResult } from '../game/progress';
import { RACE_TRACKS } from '../race/raceConstants';
import { RaceTrackId } from '../race/raceTypes';
import { TimeOfDay } from '../race/shaders/mood';
import { medalTag } from '../ui/garage';
import { hourButtons, icon, musicButton } from '../ui/icons';
import { isTouchDevice } from '../utils/mobile';

const points = (n: number) => Math.round(n).toLocaleString('vi-VN');

interface Actions {
  onPause: () => void;
  onRestart: () => void;
  onHour: (time: TimeOfDay) => void;
  onPhoto: () => void;
  onToggleMute: () => boolean;
  onToggleFullscreen: () => void;
  onExit: () => void;
}

export class SkateHUD {
  readonly layer = document.createElement('div');
  private readonly el: (sel: string) => HTMLElement;
  private shown = '';
  private toast = 0;

  constructor(root: HTMLElement, track: RaceTrackId, endless: boolean, on: Actions) {
    const touch = isTouchDevice();
    root.innerHTML = '';
    this.layer.className = 'skate';
    this.layer.innerHTML = `
      <div class="skate-ui">
        ${endless ? '' : '<div class="skate-progress"><i></i></div>'}
        <div class="skate-top">
          <div class="skate-score">0</div>
          <div class="skate-orbs"></div>
          <div class="tour-fps skate-fps"></div>
        </div>
        <div class="race-top-right"><div class="race-btn-row pointer-auto">
          <button class="icon-btn" data-do="pause" aria-label="Tạm dừng">${icon('pause')}</button>
          <button class="icon-btn" data-do="photo" aria-label="Chụp ảnh">${icon('camera')}</button>
          <button class="icon-btn" data-do="mute" aria-label="Âm thanh">${icon(audioPrefs.muted ? 'mute' : 'sound')}</button>
          <button class="icon-btn" data-do="fullscreen" aria-label="Toàn màn hình">${icon('fullscreen')}</button>
        </div></div>
        <div class="skate-place"></div>
        <div class="skate-combo">
          <div class="skate-names"></div>
          <div class="skate-sum"><b></b><em></em></div>
          <div class="skate-rest"><i></i></div>
        </div>
        <div class="skate-keys"><span>${
          touch
            ? '<b>Vuốt trái</b> để lái và xoay, <b>Nhảy</b> rồi bấm lần nữa để lật ván, giữ <b>Lướt</b> để trượt ngang hoặc bắt ván'
            : '<kbd>A</kbd> <kbd>D</kbd> lái, xoay trên không &nbsp; <kbd>Space</kbd> nhảy, bấm lần nữa để lật ván &nbsp; <kbd>Shift</kbd> trượt ngang, bắt ván &nbsp; <kbd>W</kbd> cúi tăng tốc'
        }</span></div>
      </div>
      <div class="pause-overlay pointer-auto skate-panel" style="display:none"><div class="panel pause-card"></div></div>
    `;
    root.appendChild(this.layer);
    this.el = (sel) => this.layer.querySelector(sel) as HTMLElement;
    this.pauseHtml = `
      <div class="pause-title">Tạm dừng</div>
      <div class="pause-sub">${RACE_TRACKS[track].name}</div>
      <div class="menu-guide-box">
        <div><b>Vòng sáng</b> đưa bạn lên đường ray trên trời, nhảy trên đó thoải mái, không rơi.</div>
        <div><b>Combo</b> nhân theo số trick. Lướt bình thường một lúc thì điểm được cộng, ngã thì mất.</div>
        <div><b>Tiếp đất</b> khi ván đã thẳng. Thả tay lái, ván tự xoay về hướng gần nhất.</div>
      </div>
      <div class="tour-group skate-hours">${hourButtons()}</div>
      <div class="settings-grid">
        ${musicButton('btn setting-pill')}
        <button class="btn setting-pill" data-do="restart">${icon('restart')}Chạy lại</button>
      </div>
      <div class="skate-actions"><button class="btn play-btn pause-btn" data-do="resume">Tiếp tục</button>
      <button class="btn exit-btn pause-btn" data-do="exit">Về menu</button></div>`;
    this.layer.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button');
      if (!b) return;
      b.blur();
      const act = b.dataset.do;
      if (b.dataset.hour) on.onHour(b.dataset.hour as TimeOfDay);
      else if (act === 'pause' || act === 'resume') on.onPause();
      else if (act === 'photo') on.onPhoto();
      else if (act === 'mute') b.innerHTML = icon(on.onToggleMute() ? 'mute' : 'sound');
      else if (act === 'fullscreen') on.onToggleFullscreen();
      else if (act === 'restart') on.onRestart();
      else if (act === 'exit') on.onExit();
    });
  }
  private pauseHtml = '';
  private hour: TimeOfDay = 'dusk';

  markHour(time: TimeOfDay) {
    this.hour = time;
    this.layer.querySelectorAll<HTMLElement>('[data-hour]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hour === time)));
  }

  private panel(html: string | null) {
    this.el('.skate-panel').style.display = html ? 'flex' : 'none';
    this.el('.skate-panel .panel').innerHTML = html ?? '';
    this.layer.classList.toggle('covered', html !== null);
    this.markHour(this.hour);
  }

  setPaused(paused: boolean) {
    this.panel(paused ? this.pauseHtml : null);
  }

  reset() {
    window.clearTimeout(this.toast);
    this.panel(null);
    this.el('.skate-names').innerHTML = '';
    this.el('.skate-place').className = 'skate-place';
  }

  trick(name: string, value: number) {
    const list = this.el('.skate-names');
    const s = document.createElement('span');
    s.textContent = name;
    s.title = String(value);
    list.appendChild(s);
    while (list.children.length > 5) list.firstElementChild!.remove();
  }

  private flash(text: string, cls: string) {
    const p = this.el('.skate-place');
    p.textContent = text;
    p.className = 'skate-place';
    void p.offsetWidth;
    p.classList.add('on', cls);
  }

  place(name: string) {
    this.flash(name, 'big');
  }

  banked(total: number) {
    this.el('.skate-names').innerHTML = '';
    if (total >= 300) this.flash(`+${points(total)}`, 'gain');
  }

  bailed() {
    this.el('.skate-names').innerHTML = '';
    this.flash('Ngã rồi!', 'lost');
  }

  fps(n: number) {
    this.el('.skate-fps').textContent = `${n} FPS`;
  }

  update(s: { score: number; orbs: number; orbTotal: number; progress: number; points: number; mult: number; rest: number }) {
    const key = `${s.score}|${s.orbs}|${s.points}|${s.mult}`;
    if (key !== this.shown) {
      this.shown = key;
      this.el('.skate-score').textContent = points(s.score);
      this.el('.skate-orbs').innerHTML = `${icon('orb')}${s.orbs}/${s.orbTotal}`;
      this.el('.skate-combo').classList.toggle('on', s.mult > 0);
      if (s.mult > 0) {
        this.el('.skate-sum b').textContent = points(s.points);
        this.el('.skate-sum em').textContent = `×${s.mult}`;
      }
    }
    this.el('.skate-rest i').style.transform = `scaleX(${Math.max(0, s.rest).toFixed(3)})`;
    const bar = this.layer.querySelector<HTMLElement>('.skate-progress i');
    if (bar) bar.style.transform = `scaleX(${s.progress.toFixed(4)})`;
  }

  showResult(r: SkateResult) {
    this.panel(`
      <div class="pause-title">Hết vòng</div>
      <div class="skate-final">${points(r.score)}${medalTag(r.medal)}</div>
      <div class="pause-sub">${r.best ? 'Kỷ lục mới của bạn!' : `Kỷ lục: ${points(r.record)}`}${r.next ? `, ${r.next.name}: từ ${points(r.next.score)}` : ''}</div>
      <div class="skate-stats">
        <div><b>${points(r.bestCombo)}</b>Combo cao nhất</div>
        <div><b>${r.orbs}/${r.orbTotal}</b>Đốm sáng</div>
      </div>
      <div class="tour-group skate-hours">${hourButtons()}</div>
      <div class="skate-actions"><button class="btn play-btn pause-btn" data-do="restart">Chạy lại</button>
      <button class="btn exit-btn pause-btn" data-do="exit">Về menu</button></div>`);
  }

  destroy() {
    window.clearTimeout(this.toast);
    this.layer.remove();
  }
}
