import * as THREE from 'three';
import { ARENA, BOUNTY, POWERUP_INFO, UpgradeOption } from '../config/constants';
import { ActiveExtractionZone } from '../game/powerups';
import { CarEntity, KillFeedItem } from '../game/types';
import { isStandalonePWA, triggerPWAInstall } from '../utils/pwa';

export interface HUDController {
  update: (
    player: CarEntity,
    allCars: CarEntity[],
    timeRemaining: number,
    killFeed: KillFeedItem[],
    crateAvailable: boolean,
    extractionZones: ActiveExtractionZone[],
    mostWanted: CarEntity | null,
    camera: THREE.PerspectiveCamera,
    autoAim: boolean,
    muted: boolean
  ) => void;
  showAnnouncement: (text: string, duration?: number) => void;
  showUpgradeChoices: (options: UpgradeOption[], onPick: (opt: UpgradeOption) => void) => void;
  hideUpgradeChoices: () => void;
  setPaused: (paused: boolean) => void;
}

export function createHUD(
  root: HTMLElement,
  onToggleMute: () => void,
  onToggleAutoAim: () => void,
  onToggleFullscreen: () => void,
  onTogglePause: () => void,
  onRestart: () => void,
  onBackToMenu: () => void,
  onExitGame: () => void,
  onToggleQuality: () => 'high' | 'smooth',
  initialQuality: 'high' | 'smooth',
  isTouch = false
): HUDController {
  const showInstallBtn = !isStandalonePWA();

  root.innerHTML = `
    <div id="hud-indicators" class="offscreen-indicators"></div>

    <div class="chibi-panel hud-top-center">
      <div class="hud-metric">
        <div class="hud-metric-label">Hạng</div>
        <div id="hud-rank" class="hud-metric-val">#1 / 8</div>
      </div>
      <div class="hud-divider"></div>
      <div id="hud-timer" class="hud-timer">03:00</div>
      <div class="hud-divider"></div>
      <div class="hud-metric">
        <div class="hud-metric-label">Điểm</div>
        <div id="hud-score" class="hud-metric-val">0</div>
      </div>
      <div class="hud-divider"></div>
      <div class="hud-metric">
        <div class="hud-metric-label">Lõi Đang Ôm</div>
        <div id="hud-cores" class="hud-metric-val" style="color: #00f5d4;">0 / 5</div>
      </div>
    </div>

    <div class="hud-top-right">
      <div class="hud-controls-row pointer-auto">
        <button id="btn-pause" class="icon-btn pause-trigger-btn" aria-label="Menu & Tạm dừng">⏸ MENU</button>
      </div>
      <div id="hud-killfeed" class="kill-feed"></div>
    </div>

    <div id="hud-pause-overlay" class="pause-overlay pointer-auto" style="display: none;">
      <div class="chibi-panel pause-card menu-modal-card">
        <div class="pause-title">TẠM DỪNG</div>
        <div class="pause-sub">APEX BOUNTY CIRCUIT</div>

        <button id="btn-pause-resume" class="chibi-btn play-btn pause-btn">▶ TIẾP TỤC</button>

        <div class="settings-grid" style="margin: 10px 0;">
          <button id="btn-mute" class="chibi-btn setting-pill">🔊 Âm thanh: BẬT</button>
          <button id="btn-pause-quality" class="chibi-btn setting-pill">
            ✨ Đồ họa: ${initialQuality === 'high' ? 'CAO' : 'MƯỢT'}
          </button>
          ${
            isTouch
              ? '<button id="btn-fullscreen" class="chibi-btn setting-pill">⛶ Toàn màn hình</button>'
              : '<button id="btn-autoaim" class="chibi-btn setting-pill">🎯 Auto-Aim: BẬT</button>'
          }
          ${
            showInstallBtn
              ? '<button id="btn-pause-install" class="chibi-btn setting-pill setting-pill-accent">📲 Tải App</button>'
              : isTouch
              ? ''
              : '<button id="btn-fullscreen" class="chibi-btn setting-pill">⛶ Toàn màn hình</button>'
          }
        </div>

        <div class="pause-nav-row">
          <button id="btn-pause-restart" class="chibi-btn secondary-btn pause-btn-sm">↻ CHƠI LẠI</button>
          <button id="btn-pause-menu" class="chibi-btn secondary-btn pause-btn-sm">🚗 CHỌN XE</button>
        </div>

        <button id="btn-pause-exit" class="chibi-btn exit-btn pause-btn" style="margin-top: 8px;">
          ✕ THOÁT GAME
        </button>
      </div>
    </div>

    <div id="hud-banner" class="center-banner" style="display: none;"></div>

    <div id="hud-extract-bar" class="chibi-panel extract-progress-panel" style="display: none;">
      <div id="hud-extract-label" class="extract-label">ĐANG CHUYỂN LÕI... GIỮ VỊ TRÍ!</div>
      <div class="bar-track" style="height: 12px;">
        <div id="hud-extract-fill" class="bar-fill extract-fill" style="width: 0%"></div>
      </div>
    </div>

    <div id="hud-respawn" class="chibi-panel respawn-banner" style="display: none;">
      <div style="font-size: 0.9rem; color: #ff4d6d; font-weight: 800;">XE ĐÃ NỔ TUNG!</div>
      <div id="hud-respawn-time" style="font-family: Fredoka, sans-serif; font-size: 2rem; color: #ffe066;">2.5s</div>
    </div>

    <div id="hud-upgrades" class="upgrade-bar pointer-auto" style="display: none;"></div>

    <div class="chibi-panel hud-bottom-left">
      <canvas id="hud-minimap" width="186" height="124" style="display: block; border-radius: 18px;"></canvas>
    </div>

    <div class="chibi-panel hud-bottom-right">
      <div id="hud-overdrive-badge" class="overdrive-badge" style="display: none;">OVERDRIVE LANE +30% TỐC ĐỘ • 2x NITRO</div>
      <div id="hud-powerup-badge" style="display: none; font-size: 0.78rem; font-weight: 900; color: #ffe066; text-align: center; background: rgba(255,59,92,0.35); border-radius: 8px; padding: 3px 8px;"></div>
      <div class="bar-wrap">
        <div class="bar-header"><span>MÁU (HP)</span><span id="hud-hp-text">100 / 100</span></div>
        <div class="bar-track"><div id="hud-hp-fill" class="bar-fill hp-fill" style="width: 100%"></div></div>
      </div>
      <div class="bar-wrap bar-wrap-nitro">
        <div class="bar-header"><span>NITRO (Space: Lao Đâm)</span><span id="hud-nitro-text">100%</span></div>
        <div class="bar-track"><div id="hud-nitro-fill" class="bar-fill nitro-fill" style="width: 100%"></div></div>
      </div>
      <div class="bar-wrap">
        <div class="bar-header"><span id="hud-lvl-text">CẤP 1</span><span id="hud-xp-text">0 / 60 XP</span></div>
        <div class="bar-track"><div id="hud-xp-fill" class="bar-fill xp-fill" style="width: 0%"></div></div>
      </div>
    </div>
  `;

  const indicatorsEl = root.querySelector('#hud-indicators') as HTMLElement;
  const rankEl = root.querySelector('#hud-rank')!;
  const timerEl = root.querySelector('#hud-timer')!;
  const scoreEl = root.querySelector('#hud-score')!;
  const coresEl = root.querySelector('#hud-cores') as HTMLElement;
  const feedEl = root.querySelector('#hud-killfeed')!;
  const bannerEl = root.querySelector('#hud-banner') as HTMLElement;
  const extractPanelEl = root.querySelector('#hud-extract-bar') as HTMLElement;
  const extractLabelEl = root.querySelector('#hud-extract-label')!;
  const extractFillEl = root.querySelector('#hud-extract-fill') as HTMLElement;
  const overdriveBadgeEl = root.querySelector('#hud-overdrive-badge') as HTMLElement;
  const respawnEl = root.querySelector('#hud-respawn') as HTMLElement;
  const respawnTimeEl = root.querySelector('#hud-respawn-time')!;
  const upgradesEl = root.querySelector('#hud-upgrades') as HTMLElement;
  const powerupBadgeEl = root.querySelector('#hud-powerup-badge') as HTMLElement;

  const hpText = root.querySelector('#hud-hp-text')!;
  const hpFill = root.querySelector('#hud-hp-fill') as HTMLElement;
  const nitroText = root.querySelector('#hud-nitro-text')!;
  const nitroFill = root.querySelector('#hud-nitro-fill') as HTMLElement;
  const lvlText = root.querySelector('#hud-lvl-text')!;
  const xpText = root.querySelector('#hud-xp-text')!;
  const xpFill = root.querySelector('#hud-xp-fill') as HTMLElement;

  const btnMute = root.querySelector('#btn-mute') as HTMLButtonElement;
  const btnAutoAim = root.querySelector('#btn-autoaim') as HTMLButtonElement | null;
  const btnFullscreen = root.querySelector('#btn-fullscreen') as HTMLButtonElement | null;
  const btnPause = root.querySelector('#btn-pause') as HTMLButtonElement;
  const pauseOverlay = root.querySelector('#hud-pause-overlay') as HTMLElement;
  const btnPauseResume = root.querySelector('#btn-pause-resume') as HTMLButtonElement;
  const btnPauseQuality = root.querySelector('#btn-pause-quality') as HTMLButtonElement;
  const btnPauseInstall = root.querySelector('#btn-pause-install') as HTMLButtonElement | null;
  const btnPauseRestart = root.querySelector('#btn-pause-restart') as HTMLButtonElement;
  const btnPauseMenu = root.querySelector('#btn-pause-menu') as HTMLButtonElement;
  const btnPauseExit = root.querySelector('#btn-pause-exit') as HTMLButtonElement;

  btnMute.addEventListener('click', onToggleMute);
  btnAutoAim?.addEventListener('click', onToggleAutoAim);
  btnFullscreen?.addEventListener('click', onToggleFullscreen);
  btnPause.addEventListener('click', onTogglePause);
  btnPauseResume.addEventListener('click', onTogglePause);
  btnPauseQuality.addEventListener('click', () => {
    const next = onToggleQuality();
    btnPauseQuality.textContent = `✨ Đồ họa: ${next === 'high' ? 'CAO' : 'MƯỢT'}`;
  });
  btnPauseInstall?.addEventListener('click', async () => {
    const res = await triggerPWAInstall();
    if (res === 'installed') {
      btnPauseInstall.style.display = 'none';
    } else if (res === 'manual_ios') {
      showAnnouncement('Safari: Bấm Chia sẻ (⬆️) → Thêm vào MH chính!', 3.8);
    } else if (res === 'manual_other') {
      showAnnouncement('Chrome: Bấm Menu (⋮) → Cài đặt ứng dụng!', 3.8);
    }
  });
  btnPauseRestart.addEventListener('click', onRestart);
  btnPauseMenu.addEventListener('click', onBackToMenu);
  btnPauseExit.addEventListener('click', onExitGame);

  const setPaused = (paused: boolean) => {
    pauseOverlay.style.display = paused ? 'flex' : 'none';
    btnPause.textContent = paused ? '▶' : '⏸ MENU';
  };

  const minimap = root.querySelector('#hud-minimap') as HTMLCanvasElement;
  const mctx = minimap.getContext('2d')!;

  let bannerTimer: number | null = null;
  let upgradeAutoTimer: number | null = null;

  const showAnnouncement = (text: string, duration = 2.6) => {
    bannerEl.textContent = text;
    bannerEl.style.display = 'block';
    if (bannerTimer) window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      bannerEl.style.display = 'none';
    }, duration * 1000);
  };

  const hideUpgradeChoices = () => {
    upgradesEl.style.display = 'none';
    upgradesEl.innerHTML = '';
    if (upgradeAutoTimer) {
      window.clearTimeout(upgradeAutoTimer);
      upgradeAutoTimer = null;
    }
  };

  const showUpgradeChoices = (options: UpgradeOption[], onPick: (opt: UpgradeOption) => void) => {
    upgradesEl.style.display = 'flex';
    upgradesEl.innerHTML = options
      .map(
        (opt, i) => `
        <div class="upgrade-card ${opt.id === 'weapon_up' ? 'upgrade-card-vip' : ''}" data-idx="${i}">
          <div style="display: flex; align-items: center; margin-bottom: 5px;">
            <span class="upgrade-key">${i + 1}</span>
            <span style="font-size: 0.7rem; font-weight: 900; color: ${opt.color};">${opt.badge}</span>
          </div>
          <div style="font-family: Fredoka, sans-serif; font-size: 0.95rem; color: #fff;">${opt.title}</div>
          <div style="font-size: 0.74rem; color: #cbd5e1; margin-top: 3px; line-height: 1.3;">${opt.desc}</div>
        </div>
      `
      )
      .join('');

    let picked = false;
    const pick = (opt: UpgradeOption) => {
      if (picked) return;
      picked = true;
      hideUpgradeChoices();
      onPick(opt);
    };

    upgradesEl.querySelectorAll<HTMLElement>('.upgrade-card').forEach((el) => {
      const handleSelect = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        const idx = Number(el.dataset.idx);
        pick(options[idx]);
      };
      // pointerdown works immediately during multi-touch (while other thumb holds joystick!)
      el.addEventListener('pointerdown', handleSelect);
      el.addEventListener('click', handleSelect);
    });

    if (upgradeAutoTimer) window.clearTimeout(upgradeAutoTimer);
    upgradeAutoTimer = window.setTimeout(() => {
      if (upgradesEl.style.display !== 'none') {
        pick(options[0]);
      }
    }, 10000);
  };

  const projVec = new THREE.Vector3();
  let lastIndicatorsHtml = '';
  let lastKillFeedHtml = '';
  let hudFrameCount = 0;

  const renderOffscreenArrows = (
    camera: THREE.PerspectiveCamera,
    targets: { x: number; z: number; label: string; color: string }[]
  ) => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const padX = isTouch ? 56 : 76;
    const padY = isTouch ? 54 : 86;
    let html = '';

    for (const t of targets) {
      projVec.set(t.x, 1.5, t.z).project(camera);
      const isBehind = projVec.z > 1;
      let sx = (projVec.x * 0.5 + 0.5) * w;
      let sy = (-projVec.y * 0.5 + 0.5) * h;

      if (!isBehind && sx > 40 && sx < w - 40 && sy > 40 && sy < h - 40) {
        continue; // Already visible on screen
      }

      if (isBehind) {
        sx = w - sx;
        sy = h - sy;
      }

      const cx = w * 0.5;
      const cy = h * 0.5;
      const dx = sx - cx;
      const dy = sy - cy;
      const angle = Math.atan2(dy, dx);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const maxX = cx - padX;
      const maxY = cy - padY;
      const scale = Math.min(
        Math.abs(cos) > 0.001 ? maxX / Math.abs(cos) : Infinity,
        Math.abs(sin) > 0.001 ? maxY / Math.abs(sin) : Infinity
      );
      // Quantize to 4px / 5deg steps so DOM only updates on meaningful movement
      const ix = Math.round((cx + cos * scale) / 4) * 4;
      const iy = Math.round((cy + sin * scale) / 4) * 4;
      const deg = Math.round(((angle * 180) / Math.PI) / 5) * 5;

      html += `
        <div class="offscreen-tag" style="left:${ix}px;top:${iy}px;border-color:${t.color};color:${t.color};">
          <span class="offscreen-arrow" style="transform:rotate(${deg}deg);">➤</span>
          <span>${t.label}</span>
        </div>
      `;
    }
    if (html !== lastIndicatorsHtml) {
      lastIndicatorsHtml = html;
      indicatorsEl.innerHTML = html;
    }
  };

  const update = (
    player: CarEntity,
    allCars: CarEntity[],
    timeRemaining: number,
    killFeed: KillFeedItem[],
    crateAvailable: boolean,
    extractionZones: ActiveExtractionZone[],
    mostWanted: CarEntity | null,
    camera: THREE.PerspectiveCamera,
    autoAim: boolean,
    muted: boolean
  ) => {
    // Rank, Score, Cores
    const sorted = [...allCars].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const rank = sorted.findIndex((c) => c.id === player.id) + 1;
    rankEl.textContent = `#${rank} / ${allCars.length}`;
    scoreEl.textContent = String(player.score);
    coresEl.textContent = `${player.cores} / ${BOUNTY.MAX_CORES}`;
    coresEl.style.color =
      player.cores >= BOUNTY.MOST_WANTED_MIN_CORES
        ? '#ff4d6d'
        : player.cores > 0
        ? '#ffe066'
        : '#00f5d4';

    // Overdrive Lane indicator
    overdriveBadgeEl.style.display = player.alive && player.onOverdriveLane ? 'block' : 'none';

    // Extraction Progress Bar
    if (player.alive && player.extractProgress > 0.05) {
      const pct = Math.min(100, (player.extractProgress / BOUNTY.EXTRACTION_HOLD_TIME) * 100);
      const rem = Math.max(0, BOUNTY.EXTRACTION_HOLD_TIME - player.extractProgress);
      extractPanelEl.style.display = 'block';
      extractLabelEl.textContent = `ĐANG CHUYỂN ${player.cores} LÕI... ${rem.toFixed(1)}s — GIỮ VỊ TRÍ!`;
      extractFillEl.style.width = `${pct}%`;
    } else {
      extractPanelEl.style.display = 'none';
    }

    // Off-screen directional arrows for Grand Arena 320x216
    const arrowTargets: { x: number; z: number; label: string; color: string }[] = [];
    for (const z of extractionZones) {
      arrowTargets.push({
        x: z.x,
        z: z.z,
        label: `TRẠM ${z.label} (${Math.ceil(z.timeLeft)}s)`,
        color: timeRemaining <= 30 ? '#ff9f1c' : '#00f5d4',
      });
    }
    if (crateAvailable) {
      arrowTargets.push({
        x: 0,
        z: 0,
        label: 'THÙNG LÕI',
        color: '#ffe066',
      });
    }
    if (mostWanted && !mostWanted.isPlayer && mostWanted.alive) {
      arrowTargets.push({
        x: mostWanted.x,
        z: mostWanted.z,
        label: `TRUY NÃ (${mostWanted.cores} LÕI)`,
        color: '#ff4d6d',
      });
    }
    renderOffscreenArrows(camera, arrowTargets);

    // Timer
    const sec = Math.max(0, Math.ceil(timeRemaining));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    timerEl.textContent = `${mm}:${ss}`;
    timerEl.classList.toggle('urgent', sec <= 30);

    // Buttons inside Pause Menu
    if (btnAutoAim) {
      btnAutoAim.textContent = autoAim ? '🎯 Auto-Aim: BẬT' : '🖱️ Ngắm Chuột';
    }
    btnMute.textContent = muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';

    // Bars (hide fill completely when <= 0 so no residual pill sliver remains)
    const hpPct = player.hp <= 0 ? 0 : Math.max(0, (player.hp / player.maxHp) * 100);
    hpText.textContent = `${Math.max(0, Math.ceil(player.hp))} / ${Math.round(player.maxHp)}`;
    hpFill.style.width = `${hpPct}%`;
    hpFill.style.opacity = hpPct <= 0 ? '0' : '1';

    nitroText.textContent = `${Math.round(player.nitro)}%`;
    nitroFill.style.width = `${player.nitro}%`;
    nitroFill.style.opacity = player.nitro <= 0 ? '0' : '1';

    const xpPct = Math.min(100, (player.xp / player.nextLevelXp) * 100);
    lvlText.textContent = `CẤP ${player.level} (VK ${player.weaponLevel})`;
    xpText.textContent = `${Math.floor(player.xp)} / ${player.nextLevelXp} XP`;
    xpFill.style.width = `${xpPct}%`;
    xpFill.style.opacity = xpPct <= 0 ? '0' : '1';

    // Active Powerup Badge
    if (player.giantTimer > 0) {
      powerupBadgeEl.style.display = 'block';
      powerupBadgeEl.textContent = `${POWERUP_INFO.giant.label} (${player.giantTimer.toFixed(1)}s)`;
    } else if (player.reflectTimer > 0) {
      powerupBadgeEl.style.display = 'block';
      powerupBadgeEl.textContent = `${POWERUP_INFO.reflect_shield.label} (${player.reflectTimer.toFixed(1)}s)`;
    } else if (player.bombRainTimer > 0) {
      powerupBadgeEl.style.display = 'block';
      powerupBadgeEl.textContent = `${POWERUP_INFO.bomb_rain.label} (${player.bombRainTimer.toFixed(1)}s)`;
    } else {
      powerupBadgeEl.style.display = 'none';
    }

    // Respawn overlay
    if (!player.alive) {
      respawnEl.style.display = 'block';
      respawnTimeEl.textContent = `${Math.max(0, player.respawnTimer).toFixed(1)}s`;
    } else {
      respawnEl.style.display = 'none';
    }

    // Kill feed (only mutate DOM when feed actually changes; cap to 2 compact lines on mobile)
    const maxFeed = isTouch ? 2 : 4;
    const killFeedHtml = killFeed
      .slice(0, maxFeed)
      .map((item) => `<div class="kill-item" style="border-left: 3px solid ${item.color}">${item.text}</div>`)
      .join('');
    if (killFeedHtml !== lastKillFeedHtml) {
      lastKillFeedHtml = killFeedHtml;
      feedEl.innerHTML = killFeedHtml;
    }

    // Minimap (throttle to ~20 FPS on mobile to save CPU/canvas overhead)
    hudFrameCount++;
    if (isTouch && hudFrameCount % 3 !== 0) return;
    const mw = minimap.width;
    const mh = minimap.height;
    mctx.clearRect(0, 0, mw, mh);
    mctx.save();
    mctx.beginPath();
    mctx.roundRect(2, 2, mw - 4, mh - 4, 24);
    mctx.clip();

    mctx.fillStyle = '#2d9344';
    mctx.fillRect(0, 0, mw, mh);

    // Center line & circle
    mctx.strokeStyle = 'rgba(255,255,255,0.3)';
    mctx.lineWidth = 1.5;
    mctx.beginPath();
    mctx.moveTo(mw / 2, 2);
    mctx.lineTo(mw / 2, mh - 2);
    mctx.stroke();
    mctx.beginPath();
    mctx.arc(mw / 2, mh / 2, 14, 0, Math.PI * 2);
    mctx.stroke();

    const toMapX = (wx: number) => ((wx + ARENA.HALF_W) / ARENA.WIDTH) * mw;
    const toMapY = (wz: number) => ((wz + ARENA.HALF_D) / ARENA.DEPTH) * mh;

    for (const z of extractionZones) {
      const ex = toMapX(z.x);
      const ey = toMapY(z.z);
      mctx.fillStyle = timeRemaining <= 30 ? 'rgba(255, 159, 28, 0.35)' : 'rgba(0, 245, 212, 0.35)';
      mctx.strokeStyle = timeRemaining <= 30 ? '#ff9f1c' : '#00f5d4';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(ex, ey, 9.5, 0, Math.PI * 2);
      mctx.fill();
      mctx.stroke();
    }

    if (crateAvailable) {
      mctx.fillStyle = '#ffe066';
      mctx.fillRect(mw / 2 - 4, mh / 2 - 4, 8, 8);
    }

    for (const c of allCars) {
      if (!c.alive) continue;
      const mx = toMapX(c.x);
      const my = toMapY(c.z);
      const isMW = mostWanted?.id === c.id;
      mctx.beginPath();
      mctx.arc(mx, my, c.isPlayer ? 4.8 : isMW ? 4.6 : 3.4, 0, Math.PI * 2);
      mctx.fillStyle = c.isPlayer ? '#ffe066' : isMW ? '#ff4d6d' : c.color;
      mctx.fill();
      if (c.isPlayer || isMW) {
        mctx.strokeStyle = isMW ? '#ffe066' : '#ffffff';
        mctx.lineWidth = 1.8;
        mctx.stroke();
      }
    }

    mctx.restore();
    mctx.strokeStyle = 'rgba(255,255,255,0.65)';
    mctx.lineWidth = 2;
    mctx.beginPath();
    mctx.roundRect(2, 2, mw - 4, mh - 4, 24);
    mctx.stroke();
  };

  return {
    update,
    showAnnouncement,
    showUpgradeChoices,
    hideUpgradeChoices,
    setPaused,
  };
}
