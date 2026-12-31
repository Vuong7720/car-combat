import type { GraphicsQuality } from '../scene/lighting';
import { RACE_CONFIG, RACE_ITEMS, RACE_TRACKS } from './raceConstants';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceTrackId } from './raceTypes';
import { escapeHtml, icon, musicButton, qualityLabel } from '../ui/icons';
import { audioPrefs } from '../audio/prefs';
import { MEDAL_NAMES, medalFor, nextMedal, trackRecord } from '../game/progress';
import { medalTag, unlockedHtml } from '../ui/garage';
import { bindTouchSettings, touchSettingButtons } from '../ui/touchSettings';

/** null when playing alone. */
export type RoomSeat = 'host' | 'client' | null;

export interface RaceHUDController {
  update: (
    player: RaceCarEntity,
    allCars: RaceCarEntity[],
    elapsed: number,
    countdownText: string
  ) => void;
  showBanner: (text: string, color?: string, duration?: number) => void;
  setPaused: (paused: boolean) => void;
  showBest: () => void;
  destroy: () => void;
}

export function formatRaceTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

/** Same order as the drift sparks: charging, blue, orange, purple. */
const DRIFT_COLORS = ['#d5d3ce', '#8cc4ff', '#ffb238', '#cda6ff'];
const driftNotch = (seconds: number) => `${((seconds / RACE_CONFIG.DRIFT_TIER3_TIME) * 100).toFixed(1)}%`;

export function createRaceHUD(
  root: HTMLElement,
  track: RaceTrackSpline,
  callbacks: {
    onToggleMute: () => boolean;
    onToggleFullscreen: () => void;
    onTogglePause: () => void;
    onRestart: () => void;
    onBackToMenu: () => void;
    onExitGame: () => void;
    onToggleQuality: () => GraphicsQuality;
    initialQuality: GraphicsQuality;
    isTouch: boolean;
    room: RoomSeat;
  }
): RaceHUDController {
  root.innerHTML = `
    <div id="race-speedlines" class="race-speedlines"></div>

    <div class="race-hud">
      <div class="race-top-left">
        <div id="race-rank-card" class="race-rank-card">
          <div id="race-rank-val" class="race-rank-val">1</div>
          <div class="race-rank-total">/${RACE_CONFIG.RACER_COUNT}</div>
        </div>
        <div class="race-lap-card">
          <div id="race-lap-val" class="race-lap-val">Vòng 1/${RACE_CONFIG.TOTAL_LAPS}</div>
          <div id="race-timer-val" class="race-timer-val">00:00.00</div>
          <div id="race-best-val" class="race-best"></div>
          <div id="race-fps-val" class="race-fps">60 FPS</div>
        </div>
      </div>

      <div class="race-top-right">
        <div class="race-btn-row pointer-auto">
          <button id="race-btn-pause" class="icon-btn" aria-label="Tạm dừng" title="Tạm dừng">${icon('pause')}</button>
          <button id="race-btn-mute" class="icon-btn" aria-label="Âm thanh" title="Âm thanh">${icon(audioPrefs.muted ? 'mute' : 'sound')}</button>
          <button id="race-btn-fs" class="icon-btn" aria-label="Toàn màn hình" title="Toàn màn hình">${icon('fullscreen')}</button>
        </div>
        <div class="race-minimap-wrap">
          <canvas id="race-minimap-canvas" width="288" height="288" style="width:144px;height:144px"></canvas>
        </div>
      </div>

      <div id="race-countdown" class="race-countdown" style="display:none;"></div>
      <div id="race-banner" class="race-banner" style="display:none;"></div>
      <div id="race-wrongway" class="race-wrongway" style="display:none;">${icon('warning')}Ngược chiều!</div>
      <div id="race-lockwarn" class="race-lockwarn" style="display:none;">${icon('warning')}Tên lửa đang đuổi theo bạn!</div>

      <div class="race-bottom-left">
        <div id="race-item-slot" class="panel race-item-slot empty">
          <div id="race-item-icon" class="race-item-icon">${icon('crate')}</div>
          <div>
            <div id="race-item-name" class="race-item-name">Chưa có đạo cụ</div>
            <div id="race-item-hint" class="race-item-hint"></div>
          </div>
          <div id="race-item-charges" class="race-item-charges" style="display:none;"></div>
        </div>
      </div>

      ${
        callbacks.isTouch
          ? ''
          : '<div class="race-keys"><span><kbd>Shift</kbd> Drift</span><span><kbd>S</kbd> Phanh</span><span><kbd>Space</kbd> Đạo cụ</span><span><kbd>C</kbd> Nhìn sau</span><span><kbd>R</kbd> Về đường</span></div>'
      }

      <div class="race-bottom-right">
        <div><span id="race-speed-val" class="race-speed-val">0</span><span class="race-speed-unit">km/h</span></div>
        <div class="race-drift-bar-bg" style="--t1:${driftNotch(RACE_CONFIG.DRIFT_TIER1_TIME)};--t2:${driftNotch(RACE_CONFIG.DRIFT_TIER2_TIME)}">
          <div id="race-drift-bar-fill" class="race-drift-bar-fill"></div>
        </div>
      </div>
    </div>

    <!-- Pause Overlay -->
    <div id="race-pause-overlay" class="pause-overlay pointer-auto" style="display:none;">
      <div class="panel pause-card">
        <div class="pause-title">${callbacks.room ? 'Cuộc đua vẫn đang chạy' : 'Tạm dừng'}</div>
        <div class="pause-sub">${RACE_TRACKS[track.trackId].name}</div>
        <div class="pause-actions">
          <button id="race-btn-resume" class="btn play-btn pause-btn">Tiếp tục</button>
          ${
            callbacks.room === 'client'
              ? ''
              : `<button id="race-btn-restart" class="btn secondary-btn pause-btn">${icon('restart')}${callbacks.room ? 'Cả phòng đua lại' : 'Đua lại từ đầu'}</button>`
          }
          ${musicButton('btn pause-btn')}
          <button id="race-btn-quality" class="btn pause-btn">
            ${qualityLabel(callbacks.initialQuality)}
          </button>
          ${callbacks.isTouch ? touchSettingButtons('btn pause-btn') : ''}
          <button id="race-btn-menu" class="btn secondary-btn pause-btn">${icon('menu')}${callbacks.room ? 'Rời phòng' : 'Về menu chính'}</button>
          <button id="race-btn-exit" class="btn exit-btn pause-btn">${icon('exit')}Thoát game</button>
        </div>
      </div>
    </div>
  `;

  const speedlinesEl = root.querySelector('#race-speedlines') as HTMLElement;
  const rankCardEl = root.querySelector('#race-rank-card') as HTMLElement;
  const itemHintEl = root.querySelector('#race-item-hint') as HTMLElement;
  const rankValEl = root.querySelector('#race-rank-val') as HTMLElement;
  const lapValEl = root.querySelector('#race-lap-val') as HTMLElement;
  const timerValEl = root.querySelector('#race-timer-val') as HTMLElement;
  const fpsValEl = root.querySelector('#race-fps-val') as HTMLElement;
  const itemSlotEl = root.querySelector('#race-item-slot') as HTMLElement;
  const itemIconEl = root.querySelector('#race-item-icon') as HTMLElement;
  const itemNameEl = root.querySelector('#race-item-name') as HTMLElement;
  const itemChargesEl = root.querySelector('#race-item-charges') as HTMLElement;
  const countdownEl = root.querySelector('#race-countdown') as HTMLElement;
  const bannerEl = root.querySelector('#race-banner') as HTMLElement;
  const wrongWayEl = root.querySelector('#race-wrongway') as HTMLElement;
  const lockWarnEl = root.querySelector('#race-lockwarn') as HTMLElement;
  const speedValEl = root.querySelector('#race-speed-val') as HTMLElement;
  const driftFillEl = root.querySelector('#race-drift-bar-fill') as HTMLElement;
  const pauseOverlay = root.querySelector('#race-pause-overlay') as HTMLElement;
  const minimapCanvas = root.querySelector('#race-minimap-canvas') as HTMLCanvasElement;
  const minimapCtx = minimapCanvas.getContext('2d')!;

  // Wire buttons
  const btnMute = root.querySelector('#race-btn-mute') as HTMLButtonElement;
  btnMute.addEventListener('click', () => {
    const muted = callbacks.onToggleMute();
    btnMute.innerHTML = icon(muted ? 'mute' : 'sound');
  });
  root.querySelector('#race-btn-fs')?.addEventListener('click', callbacks.onToggleFullscreen);
  root.querySelector('#race-btn-pause')?.addEventListener('click', callbacks.onTogglePause);
  root.querySelector('#race-btn-resume')?.addEventListener('click', callbacks.onTogglePause);
  root.querySelector('#race-btn-restart')?.addEventListener('click', callbacks.onRestart);
  root.querySelector('#race-btn-menu')?.addEventListener('click', callbacks.onBackToMenu);
  root.querySelector('#race-btn-exit')?.addEventListener('click', callbacks.onExitGame);

  bindTouchSettings(root);

  const btnQuality = root.querySelector('#race-btn-quality') as HTMLButtonElement;
  btnQuality.addEventListener('click', () => {
    const q = callbacks.onToggleQuality();
    btnQuality.innerHTML = qualityLabel(q);
  });

  // Precompute minimap projection bounds
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const pad = 26;
  const spanX = Math.max(1, maxX - minX + pad * 2);
  const spanZ = Math.max(1, maxZ - minZ + pad * 2);
  const mapScale = Math.min(124 / spanX, 124 / spanZ);
  const mapOffX = (144 - (maxX - minX) * mapScale) * 0.5 - minX * mapScale;
  const mapOffZ = (144 - (maxZ - minZ) * mapScale) * 0.5 - minZ * mapScale;

  // Pre-render static track outline ONCE onto an offscreen canvas (avoids 140-segment stroke every frame!)
  const trackBgCanvas = document.createElement('canvas');
  trackBgCanvas.width = 288;
  trackBgCanvas.height = 288;
  const bgCtx = trackBgCanvas.getContext('2d')!;
  bgCtx.scale(2, 2);
  minimapCtx.scale(2, 2);
  bgCtx.lineJoin = 'round';
  bgCtx.beginPath();
  for (let i = 0; i < track.samples.length; i += 4) {
    const p = track.samples[i].pos;
    const mx = p.x * mapScale + mapOffX;
    const mz = p.z * mapScale + mapOffZ;
    if (i === 0) bgCtx.moveTo(mx, mz);
    else bgCtx.lineTo(mx, mz);
  }
  bgCtx.closePath();
  bgCtx.strokeStyle = 'rgba(13, 14, 18, 0.75)';
  bgCtx.lineWidth = 8;
  bgCtx.stroke();
  bgCtx.strokeStyle = '#f4f1ea';
  bgCtx.lineWidth = 3;
  bgCtx.stroke();
  const s0 = track.samples[0].pos;
  bgCtx.fillStyle = '#ffb238';
  bgCtx.fillRect(s0.x * mapScale + mapOffX - 3, s0.z * mapScale + mapOffZ - 3, 6, 6);

  let bannerTimeout = 0;
  let lastRank = -1;
  let lastLap = -1;
  let lastKmh = -1;
  let lastShownItem: string | null = '__init__';
  let lastCharges = -1;
  let lastSpinning = false;
  let lastCountdown = '__init__';
  let lastWrongWay = false;
  let lastLockWarn = false;
  let lastBoosting = false;
  let fpsFrames = 0;
  let fpsLastCheck = performance.now();

  const showBanner = (text: string, color = '#f4f1ea', duration = 2.2) => {
    bannerEl.textContent = text;
    bannerEl.style.color = color;
    bannerEl.style.display = 'block';
    window.clearTimeout(bannerTimeout);
    bannerTimeout = window.setTimeout(() => {
      bannerEl.style.display = 'none';
    }, duration * 1000);
  };

  const drawMinimap = (allCars: RaceCarEntity[]) => {
    minimapCtx.clearRect(0, 0, 144, 144);
    minimapCtx.drawImage(trackBgCanvas, 0, 0, 144, 144);

    // Racers dots (bots first, player on top)
    for (const car of allCars) {
      if (car.isPlayer) continue;
      const cx = car.x * mapScale + mapOffX;
      const cz = car.z * mapScale + mapOffZ;
      minimapCtx.beginPath();
      minimapCtx.arc(cx, cz, 3.2, 0, Math.PI * 2);
      minimapCtx.fillStyle = car.color;
      minimapCtx.fill();
    }
    const player = allCars.find((c) => c.isPlayer);
    if (player) {
      const px = player.x * mapScale + mapOffX;
      const pz = player.z * mapScale + mapOffZ;
      minimapCtx.beginPath();
      minimapCtx.arc(px, pz, 5.2, 0, Math.PI * 2);
      minimapCtx.fillStyle = '#ffffff';
      minimapCtx.fill();
      minimapCtx.beginPath();
      minimapCtx.arc(px, pz, 3.4, 0, Math.PI * 2);
      minimapCtx.fillStyle = '#e2392b';
      minimapCtx.fill();
    }
  };

  const update = (
    player: RaceCarEntity,
    allCars: RaceCarEntity[],
    elapsed: number,
    countdownText: string
  ) => {
    // Live FPS readout (updated every 500ms)
    fpsFrames++;
    const nowMs = performance.now();
    if (nowMs - fpsLastCheck >= 500) {
      const fps = Math.round((fpsFrames * 1000) / (nowMs - fpsLastCheck));
      fpsValEl.textContent = `${fps} FPS`;
      fpsValEl.style.color = fps >= 50 ? '' : fps >= 30 ? '#ffb238' : '#ff8a78';
      fpsFrames = 0;
      fpsLastCheck = nowMs;
    }

    // Only touch DOM when values actually change (zero layout thrash!)
    if (player.rank !== lastRank) {
      lastRank = player.rank;
      rankValEl.textContent = String(player.rank);
      rankCardEl.classList.toggle('leading', player.rank === 1);
    }

    const curLap = Math.min(player.lap, RACE_CONFIG.TOTAL_LAPS);
    if (curLap !== lastLap) {
      lastLap = curLap;
      lapValEl.textContent = `Vòng ${curLap}/${RACE_CONFIG.TOTAL_LAPS}`;
    }
    timerValEl.textContent = formatRaceTime(elapsed);

    const kmh = Math.round(Math.abs(player.speed) * RACE_CONFIG.KMH_SCALE);
    if (kmh !== lastKmh) {
      lastKmh = kmh;
      speedValEl.textContent = String(kmh);
    }

    // Drift Mini-Turbo Charge Bar
    const driftPct = Math.min(100, (player.driftCharge / RACE_CONFIG.DRIFT_TIER3_TIME) * 100);
    driftFillEl.style.width = `${driftPct.toFixed(1)}%`;
    driftFillEl.style.background = DRIFT_COLORS[player.driftTier];

    // Item Roulette Slot (diffed)
    const shownId = player.rouletteTimer > 0 ? player.rouletteDisplay : player.heldItem;
    const isSpinning = player.rouletteTimer > 0;
    if (shownId !== lastShownItem || player.heldCharges !== lastCharges || isSpinning !== lastSpinning) {
      lastShownItem = shownId;
      lastCharges = player.heldCharges;
      lastSpinning = isSpinning;
      if (shownId) {
        const meta = RACE_ITEMS[shownId];
        itemSlotEl.classList.remove('empty');
        itemSlotEl.classList.toggle('spinning', isSpinning);
        itemSlotEl.style.setProperty('--item', meta.color);
        itemIconEl.innerHTML = icon(meta.id);
        itemNameEl.textContent = meta.name;
        itemHintEl.innerHTML = isSpinning ? '&nbsp;' : '<kbd>Space</kbd> để dùng';
        if (player.heldCharges > 1 && !isSpinning) {
          itemChargesEl.style.display = 'block';
          itemChargesEl.textContent = `×${player.heldCharges}`;
        } else {
          itemChargesEl.style.display = 'none';
        }
      } else {
        itemSlotEl.classList.add('empty');
        itemSlotEl.classList.remove('spinning');
        itemSlotEl.style.removeProperty('--item');
        itemIconEl.innerHTML = icon('crate');
        itemNameEl.textContent = 'Chưa có đạo cụ';
        itemHintEl.textContent = 'Chạy qua hộp trên đường';
        itemChargesEl.style.display = 'none';
      }
    }

    if (countdownText !== lastCountdown) {
      lastCountdown = countdownText;
      if (countdownText) {
        countdownEl.style.display = 'block';
        countdownEl.textContent = countdownText;
        countdownEl.classList.toggle('go', countdownText === 'GO!');
      } else {
        countdownEl.style.display = 'none';
      }
    }

    if (player.wrongWay !== lastWrongWay) {
      lastWrongWay = player.wrongWay;
      wrongWayEl.style.display = player.wrongWay ? 'flex' : 'none';
    }
    const showLock = player.lockedByWarning > 0;
    if (showLock !== lastLockWarn) {
      lastLockWarn = showLock;
      lockWarnEl.style.display = showLock ? 'flex' : 'none';
    }
    const isBoosting = player.boostTimer > 0 || player.starTimer > 0;
    if (isBoosting !== lastBoosting) {
      lastBoosting = isBoosting;
      speedlinesEl.classList.toggle('active', isBoosting);
    }

    drawMinimap(allCars);
  };

  const setPaused = (paused: boolean) => {
    pauseOverlay.style.display = paused ? 'flex' : 'none';
  };

  const bestEl = root.querySelector('#race-best-val') as HTMLElement;
  const showBest = () => {
    const lap = trackRecord(track.trackId).lap;
    bestEl.textContent = lap === null ? '' : `Kỷ lục ${formatRaceTime(lap)}`;
  };
  showBest();

  const destroy = () => {
    window.clearTimeout(bannerTimeout);
    root.innerHTML = '';
  };

  return {
    update,
    showBanner,
    setPaused,
    showBest,
    destroy,
  };
}

export interface RaceResult {
  bestLap: number | null;
  lapRecord: boolean;
  unlocked: string[];
}

function resultHtml(trackId: RaceTrackId, result: RaceResult): string {
  if (result.bestLap === null) return '';
  const next = nextMedal(trackId);
  return `
    <div class="end-result">
      <span>Vòng nhanh nhất <b>${formatRaceTime(result.bestLap)}</b></span>
      ${medalTag(medalFor(trackId, result.bestLap))}
      ${result.lapRecord ? '<span class="end-record">Kỷ lục mới</span>' : ''}
      ${next ? `<span class="dim">Huy chương ${MEDAL_NAMES[next.medal]}: dưới ${formatRaceTime(next.lap)}</span>` : ''}
    </div>`;
}

export function renderRaceEndScreen(
  root: HTMLElement,
  cars: RaceCarEntity[],
  trackId: RaceTrackId,
  result: RaceResult,
  room: RoomSeat,
  onPlayAgain: () => void,
  onBackToMenu: () => void
): { refresh: () => void } {
  const trackMeta = RACE_TRACKS[trackId];
  const player = cars.find((c) => c.isPlayer)!;
  const headline = !player.finished
    ? 'Cuộc đua đã dừng'
    : player.rank === 1 ? 'Vô địch!' : player.rank <= 3 ? `Lên bục, hạng ${player.rank}` : `Về đích hạng ${player.rank}`;
  const rowsHtml = () => {
    const sorted = [...cars].sort((a, b) => a.rank - b.rank);
    const winnerTime = sorted[0].finishTime;
    return sorted
      .map((c) => {
        const timeStr = !c.finished
          ? room && c.isHuman ? 'Đang đua' : 'Đang về đích'
          : c.rank === 1
          ? formatRaceTime(c.finishTime)
          : `+${(c.finishTime - winnerTime).toFixed(2)}`;
        return `
          <tr class="${c.isPlayer ? 'leaderboard-row-player' : ''}">
            <td class="rank-cell">${c.rank}</td>
            <td class="name-cell"><span class="car-swatch" style="background:${c.color}"></span>${escapeHtml(c.name)}${c.isPlayer ? ' (bạn)' : ''}</td>
            <td class="dim">${c.spec.name}</td>
            <td class="num">${timeStr}</td>
          </tr>
        `;
      })
      .join('');
  };

  root.innerHTML = `
    <div class="end-overlay pointer-auto">
      <div class="panel end-card">
        <div class="game-title end-headline">${headline}</div>
        <div class="pause-sub">${trackMeta.name}, ${RACE_CONFIG.TOTAL_LAPS} vòng</div>
        ${resultHtml(trackId, result)}
        ${unlockedHtml(result.unlocked)}

        <table class="leaderboard-table">
          <thead>
            <tr><th>Hạng</th><th>Tay đua</th><th>Xe</th><th class="num">Thời gian</th></tr>
          </thead>
          <tbody id="race-end-rows">${rowsHtml()}</tbody>
        </table>

        <div class="end-actions">
          ${
            room === 'client'
              ? `<span class="lobby-wait-pill">${icon('clock')}Chờ chủ phòng bắt đầu ván mới</span>`
              : `<button id="btn-race-replay" class="btn play-btn">${room ? 'Cả phòng đua lại' : 'Đua lại'}</button>`
          }
          <button id="btn-race-menu" class="btn secondary-btn">${room ? 'Về phòng chờ' : 'Về menu chính'}</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#btn-race-replay')?.addEventListener('click', onPlayAgain);
  root.querySelector('#btn-race-menu')?.addEventListener('click', onBackToMenu);

  // In a room the others may still be racing while this screen is up.
  const rowsEl = root.querySelector('#race-end-rows') as HTMLElement;
  let shown = '';
  return {
    refresh: () => {
      const key = cars.map((c) => `${c.rank}${c.finished}`).join();
      if (key === shown) return;
      shown = key;
      rowsEl.innerHTML = rowsHtml();
    },
  };
}
