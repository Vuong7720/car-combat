import { RACE_CONFIG, RACE_ITEMS, RACE_TRACKS } from './raceConstants';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceTrackId } from './raceTypes';

export interface RaceHUDController {
  update: (
    player: RaceCarEntity,
    allCars: RaceCarEntity[],
    elapsed: number,
    countdownText: string
  ) => void;
  showBanner: (text: string, color?: string, duration?: number) => void;
  setPaused: (paused: boolean) => void;
  destroy: () => void;
}

function formatRaceTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

function ordinalSuffix(rank: number): string {
  if (rank === 1) return 'ST';
  if (rank === 2) return 'ND';
  if (rank === 3) return 'RD';
  return 'TH';
}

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
    onToggleQuality: () => 'high' | 'smooth';
    initialQuality: 'high' | 'smooth';
    isTouch: boolean;
  }
): RaceHUDController {
  root.innerHTML = `
    <div id="race-speedlines" class="race-speedlines"></div>

    <div class="race-hud">
      <!-- Top Left: Rank, Lap & Timer -->
      <div class="race-top-left">
        <div class="chibi-panel race-rank-card">
          <div id="race-rank-val" class="race-rank-val">1<span class="race-rank-suf">ST</span></div>
          <div class="race-rank-total">/ ${RACE_CONFIG.RACER_COUNT}</div>
        </div>
        <div class="chibi-panel race-lap-card">
          <div class="race-lap-label">VÒNG ĐUA <span id="race-fps-val" style="color:#00f5d4;margin-left:6px;">60 FPS</span></div>
          <div id="race-lap-val" class="race-lap-val">1 / ${RACE_CONFIG.TOTAL_LAPS}</div>
          <div id="race-timer-val" class="race-timer-val">00:00.00</div>
        </div>
      </div>

      <!-- Top Center: Item Roulette Slot -->
      <div class="race-top-center">
        <div id="race-item-slot" class="chibi-panel race-item-slot empty">
          <div id="race-item-icon" class="race-item-icon">?</div>
          <div id="race-item-name" class="race-item-name">TRỐNG</div>
          <div id="race-item-charges" class="race-item-charges" style="display:none;">x3</div>
          ${!callbacks.isTouch ? `<div class="race-item-key">SPACE</div>` : ''}
        </div>
      </div>

      <!-- Top Right: Controls & Minimap -->
      <div class="race-top-right">
        <div class="race-btn-row pointer-auto">
          <button id="race-btn-pause" class="icon-btn" title="Tạm dừng">⏸</button>
          <button id="race-btn-mute" class="icon-btn" title="Âm thanh">🔊</button>
          <button id="race-btn-fs" class="icon-btn" title="Toàn màn hình">⛶</button>
        </div>
        <div class="chibi-panel race-minimap-wrap">
          <canvas id="race-minimap-canvas" width="144" height="144"></canvas>
        </div>
      </div>

      <!-- Center Countdown & Event Banner -->
      <div id="race-countdown" class="race-countdown" style="display:none;"></div>
      <div id="race-banner" class="race-banner" style="display:none;"></div>
      <div id="race-wrongway" class="race-wrongway" style="display:none;">⚠️ NGƯỢC CHIỀU!</div>
      <div id="race-lockwarn" class="race-lockwarn" style="display:none;">⚠️ CẢNH BÁO: TÊN LỬA ĐANG ĐUỔI!</div>

      <!-- Bottom Right: Speedometer & Drift Mini-Turbo Meter -->
      <div class="race-bottom-right ${callbacks.isTouch ? 'mobile-offset' : ''}">
        <div class="chibi-panel race-speed-card">
          <div class="race-speed-row">
            <span id="race-speed-val" class="race-speed-val">0</span>
            <span class="race-speed-unit">KM/H</span>
          </div>
          <div class="race-drift-bar-bg">
            <div id="race-drift-bar-fill" class="race-drift-bar-fill"></div>
          </div>
          <div id="race-drift-label" class="race-drift-label">
            ${callbacks.isTouch ? 'GIỮ DRIFT TÍCH TURBO' : 'SHIFT: Drift • S: Phanh • SPACE: Đạo cụ • R: Về đường'}
          </div>
        </div>
      </div>
    </div>

    <!-- Pause Overlay -->
    <div id="race-pause-overlay" class="pause-overlay pointer-auto" style="display:none;">
      <div class="chibi-panel pause-card">
        <div class="pause-title">TẠM DỪNG CUỘC ĐUA</div>
        <div class="pause-sub">${RACE_TRACKS[track.trackId].bannerTitle}</div>
        <div class="pause-actions">
          <button id="race-btn-resume" class="chibi-btn play-btn pause-btn">▶ TIẾP TỤC ĐUA</button>
          <button id="race-btn-restart" class="chibi-btn secondary-btn pause-btn">↻ ĐUA LẠI TỪ ĐẦU</button>
          <button id="race-btn-quality" class="chibi-btn setting-pill" style="width:100%;padding:10px;">
            ✨ Đồ họa: ${callbacks.initialQuality === 'high' ? 'CAO' : 'MƯỢT'}
          </button>
          <button id="race-btn-menu" class="chibi-btn secondary-btn pause-btn">🏁 VỀ MENU CHÍNH</button>
          <button id="race-btn-exit" class="chibi-btn exit-btn pause-btn">✕ THOÁT GAME</button>
        </div>
      </div>
    </div>
  `;

  const speedlinesEl = root.querySelector('#race-speedlines') as HTMLElement;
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
    btnMute.textContent = muted ? '🔇' : '🔊';
  });
  root.querySelector('#race-btn-fs')?.addEventListener('click', callbacks.onToggleFullscreen);
  root.querySelector('#race-btn-pause')?.addEventListener('click', callbacks.onTogglePause);
  root.querySelector('#race-btn-resume')?.addEventListener('click', callbacks.onTogglePause);
  root.querySelector('#race-btn-restart')?.addEventListener('click', callbacks.onRestart);
  root.querySelector('#race-btn-menu')?.addEventListener('click', callbacks.onBackToMenu);
  root.querySelector('#race-btn-exit')?.addEventListener('click', callbacks.onExitGame);

  const btnQuality = root.querySelector('#race-btn-quality') as HTMLButtonElement;
  btnQuality.addEventListener('click', () => {
    const q = callbacks.onToggleQuality();
    btnQuality.textContent = `✨ Đồ họa: ${q === 'high' ? 'CAO' : 'MƯỢT'}`;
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
  trackBgCanvas.width = 144;
  trackBgCanvas.height = 144;
  const bgCtx = trackBgCanvas.getContext('2d')!;
  bgCtx.beginPath();
  for (let i = 0; i < track.samples.length; i += 4) {
    const p = track.samples[i].pos;
    const mx = p.x * mapScale + mapOffX;
    const mz = p.z * mapScale + mapOffZ;
    if (i === 0) bgCtx.moveTo(mx, mz);
    else bgCtx.lineTo(mx, mz);
  }
  bgCtx.closePath();
  bgCtx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  bgCtx.lineWidth = 7;
  bgCtx.stroke();
  bgCtx.strokeStyle = '#38bdf8';
  bgCtx.lineWidth = 2.5;
  bgCtx.stroke();
  const s0 = track.samples[0].pos;
  bgCtx.fillStyle = '#ffe066';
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

  const showBanner = (text: string, color = '#ffe066', duration = 2.2) => {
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
    minimapCtx.drawImage(trackBgCanvas, 0, 0);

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
      minimapCtx.fillStyle = '#ffbe0b';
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
      fpsValEl.style.color = fps >= 50 ? '#00f5d4' : fps >= 30 ? '#ffbe0b' : '#ff3b5c';
      fpsFrames = 0;
      fpsLastCheck = nowMs;
    }

    // Only touch DOM when values actually change (zero layout thrash!)
    if (player.rank !== lastRank) {
      lastRank = player.rank;
      const rankColor =
        player.rank === 1 ? '#fde047' : player.rank === 2 ? '#e2e8f0' : player.rank === 3 ? '#fb923c' : '#38bdf8';
      rankValEl.style.color = rankColor;
      rankValEl.innerHTML = `${player.rank}<span class="race-rank-suf">${ordinalSuffix(player.rank)}</span>`;
    }

    const curLap = Math.min(player.lap, RACE_CONFIG.TOTAL_LAPS);
    if (curLap !== lastLap) {
      lastLap = curLap;
      lapValEl.textContent = `${curLap} / ${RACE_CONFIG.TOTAL_LAPS}`;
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
    if (player.driftTier === 3) {
      driftFillEl.style.background = 'linear-gradient(90deg, #a855f7, #f472b6)';
    } else if (player.driftTier === 2) {
      driftFillEl.style.background = 'linear-gradient(90deg, #ff9f1c, #ff3b5c)';
    } else if (player.driftTier === 1) {
      driftFillEl.style.background = 'linear-gradient(90deg, #38bdf8, #00f5d4)';
    } else if (player.driftDir !== 0) {
      driftFillEl.style.background = 'linear-gradient(90deg, #94a3b8, #38bdf8)';
    } else {
      driftFillEl.style.background = 'rgba(148, 163, 184, 0.55)';
    }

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
        itemSlotEl.style.borderColor = meta.color;
        itemIconEl.textContent = meta.icon;
        itemNameEl.textContent = meta.shortName;
        itemNameEl.style.color = meta.color;
        if (player.heldCharges > 1 && !isSpinning) {
          itemChargesEl.style.display = 'block';
          itemChargesEl.textContent = `x${player.heldCharges}`;
        } else {
          itemChargesEl.style.display = 'none';
        }
      } else {
        itemSlotEl.classList.add('empty');
        itemSlotEl.classList.remove('spinning');
        itemSlotEl.style.borderColor = 'rgba(56, 189, 248, 0.45)';
        itemIconEl.textContent = '✦';
        itemNameEl.textContent = 'ĐẠO CỤ';
        itemNameEl.style.color = '#94a3b8';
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
      wrongWayEl.style.display = player.wrongWay ? 'block' : 'none';
    }
    const showLock = player.lockedByWarning > 0;
    if (showLock !== lastLockWarn) {
      lastLockWarn = showLock;
      lockWarnEl.style.display = showLock ? 'block' : 'none';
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

  const destroy = () => {
    window.clearTimeout(bannerTimeout);
    root.innerHTML = '';
  };

  return {
    update,
    showBanner,
    setPaused,
    destroy,
  };
}

export function renderRaceEndScreen(
  root: HTMLElement,
  cars: RaceCarEntity[],
  trackId: RaceTrackId,
  onPlayAgain: () => void,
  onBackToMenu: () => void
) {
  const trackMeta = RACE_TRACKS[trackId];
  const sorted = [...cars].sort((a, b) => a.rank - b.rank);
  const player = sorted.find((c) => c.isPlayer)!;
  const medal = player.rank === 1 ? '🏆' : player.rank === 2 ? '🥈' : player.rank === 3 ? '🥉' : '🏁';
  const headline =
    player.rank === 1
      ? `VÔ ĐỊCH ${trackMeta.shortName}!`
      : player.rank <= 3
      ? `LÊN BỤC VINH QUANG HẠNG #${player.rank}!`
      : `HOÀN THÀNH CHẶNG ĐUA (#${player.rank})`;

  root.innerHTML = `
    <div class="end-overlay pointer-auto">
      <div class="chibi-panel end-card">
        <div style="text-align: center;">
          <div style="font-size: 0.85rem; font-weight: 800; color: ${trackMeta.accentColor}; letter-spacing: 1.5px;">
            ${trackMeta.bannerTitle}
          </div>
          <div class="game-title" style="font-size: 2.1rem; margin-top: 4px;">
            ${medal} ${headline}
          </div>
        </div>

        <table class="leaderboard-table">
          <thead>
            <tr>
              <th>Hạng</th>
              <th>Tay Đua</th>
              <th>Dòng Xe</th>
              <th>Thành Tích</th>
            </tr>
          </thead>
          <tbody>
            ${sorted
              .map((c) => {
                const timeStr = c.finished ? formatRaceTime(c.finishTime) : 'ĐANG VỀ ĐÍCH';
                return `
                  <tr class="${c.isPlayer ? 'leaderboard-row-player' : ''}">
                    <td style="font-weight:900;color:${c.rank === 1 ? '#fde047' : c.rank === 2 ? '#e2e8f0' : c.rank === 3 ? '#fb923c' : '#94a3b8'};">
                      #${c.rank}
                    </td>
                    <td style="color: ${c.color}; font-weight: 800;">${c.name}${c.isPlayer ? ' (Bạn)' : ''}</td>
                    <td style="font-size: 0.82rem; color: #cbd5e1;">${c.spec.name}</td>
                    <td style="color: #00f5d4; font-weight: 800; font-family: monospace;">${timeStr}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>

        <div class="end-actions">
          <button id="btn-race-replay" class="chibi-btn play-btn" style="padding: 13px 32px; font-size: 1.15rem;">
            🏁 ĐUA LẠI
          </button>
          <button id="btn-race-menu" class="chibi-btn secondary-btn" style="padding: 13px 26px; font-size: 1.05rem;">
            VỀ MENU CHÍNH
          </button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#btn-race-replay')?.addEventListener('click', onPlayAgain);
  root.querySelector('#btn-race-menu')?.addEventListener('click', onBackToMenu);
}
