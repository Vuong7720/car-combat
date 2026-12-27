import { ARENA, POWERUP_INFO, UpgradeOption } from '../config/constants';
import { CarEntity, KillFeedItem } from '../game/types';

export interface HUDController {
  update: (
    player: CarEntity,
    allCars: CarEntity[],
    timeRemaining: number,
    killFeed: KillFeedItem[],
    crateAvailable: boolean,
    ringRadius: number,
    autoAim: boolean,
    muted: boolean
  ) => void;
  showAnnouncement: (text: string, duration?: number) => void;
  showUpgradeChoices: (options: UpgradeOption[], onPick: (opt: UpgradeOption) => void) => void;
  hideUpgradeChoices: () => void;
}

export function createHUD(
  root: HTMLElement,
  onToggleMute: () => void,
  onToggleAutoAim: () => void
): HUDController {
  root.innerHTML = `
    <div class="chibi-panel hud-top-center">
      <div class="hud-metric">
        <div class="hud-metric-label">Hạng</div>
        <div id="hud-rank" class="hud-metric-val">#1 / 7</div>
      </div>
      <div class="hud-divider"></div>
      <div id="hud-timer" class="hud-timer">03:00</div>
      <div class="hud-divider"></div>
      <div class="hud-metric">
        <div class="hud-metric-label">Hạ gục</div>
        <div id="hud-kills" class="hud-metric-val">0</div>
      </div>
    </div>

    <div class="hud-top-right">
      <div class="hud-controls-row pointer-auto">
        <button id="btn-autoaim" class="icon-btn active">Auto-Aim: BẬT</button>
        <button id="btn-mute" class="icon-btn">Âm thanh: BẬT</button>
      </div>
      <div id="hud-killfeed" class="kill-feed"></div>
    </div>

    <div id="hud-banner" class="center-banner" style="display: none;"></div>

    <div id="hud-respawn" class="chibi-panel respawn-banner" style="display: none;">
      <div style="font-size: 0.9rem; color: #ff4d6d; font-weight: 800;">XE ĐÃ NỔ TUNG!</div>
      <div id="hud-respawn-time" style="font-family: Fredoka, sans-serif; font-size: 2rem; color: #ffe066;">2.5s</div>
    </div>

    <div id="hud-upgrades" class="upgrade-bar pointer-auto" style="display: none;"></div>

    <div class="chibi-panel hud-bottom-left">
      <canvas id="hud-minimap" width="186" height="124" style="display: block; border-radius: 18px;"></canvas>
    </div>

    <div class="chibi-panel hud-bottom-right">
      <div id="hud-powerup-badge" style="display: none; font-size: 0.78rem; font-weight: 900; color: #ffe066; text-align: center; background: rgba(255,59,92,0.35); border-radius: 8px; padding: 3px 8px;"></div>
      <div class="bar-wrap">
        <div class="bar-header"><span>MÁU (HP)</span><span id="hud-hp-text">100 / 100</span></div>
        <div class="bar-track"><div id="hud-hp-fill" class="bar-fill hp-fill" style="width: 100%"></div></div>
      </div>
      <div class="bar-wrap">
        <div class="bar-header"><span>NITRO (Space)</span><span id="hud-nitro-text">100%</span></div>
        <div class="bar-track"><div id="hud-nitro-fill" class="bar-fill nitro-fill" style="width: 100%"></div></div>
      </div>
      <div class="bar-wrap">
        <div class="bar-header"><span id="hud-lvl-text">CẤP 1</span><span id="hud-xp-text">0 / 60 XP</span></div>
        <div class="bar-track"><div id="hud-xp-fill" class="bar-fill xp-fill" style="width: 0%"></div></div>
      </div>
    </div>
  `;

  const rankEl = root.querySelector('#hud-rank')!;
  const timerEl = root.querySelector('#hud-timer')!;
  const killsEl = root.querySelector('#hud-kills')!;
  const feedEl = root.querySelector('#hud-killfeed')!;
  const bannerEl = root.querySelector('#hud-banner') as HTMLElement;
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
  const btnAutoAim = root.querySelector('#btn-autoaim') as HTMLButtonElement;
  btnMute.addEventListener('click', onToggleMute);
  btnAutoAim.addEventListener('click', onToggleAutoAim);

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
        <div class="upgrade-card" data-idx="${i}">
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

    const pick = (opt: UpgradeOption) => {
      hideUpgradeChoices();
      onPick(opt);
    };

    upgradesEl.querySelectorAll<HTMLElement>('.upgrade-card').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.idx);
        pick(options[idx]);
      });
    });

    if (upgradeAutoTimer) window.clearTimeout(upgradeAutoTimer);
    upgradeAutoTimer = window.setTimeout(() => {
      if (upgradesEl.style.display !== 'none') {
        pick(options[0]);
      }
    }, 10000);
  };

  const update = (
    player: CarEntity,
    allCars: CarEntity[],
    timeRemaining: number,
    killFeed: KillFeedItem[],
    crateAvailable: boolean,
    ringRadius: number,
    autoAim: boolean,
    muted: boolean
  ) => {
    // Rank
    const sorted = [...allCars].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const rank = sorted.findIndex((c) => c.id === player.id) + 1;
    rankEl.textContent = `#${rank} / ${allCars.length}`;
    killsEl.textContent = String(player.kills);

    // Timer
    const sec = Math.max(0, Math.ceil(timeRemaining));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    timerEl.textContent = `${mm}:${ss}`;
    timerEl.classList.toggle('urgent', sec <= 30);

    // Buttons
    btnAutoAim.textContent = autoAim ? 'Auto-Aim: BẬT' : 'Ngắm Chuột';
    btnAutoAim.classList.toggle('active', autoAim);
    btnMute.textContent = muted ? 'Âm thanh: TẮT' : 'Âm thanh: BẬT';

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

    // Kill feed
    feedEl.innerHTML = killFeed
      .slice(0, 4)
      .map((item) => `<div class="kill-item" style="border-left: 3px solid ${item.color}">${item.text}</div>`)
      .join('');

    // Minimap (rounded stadium shape matching arena)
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

    // Sudden Death ring on minimap
    if (timeRemaining <= 30) {
      const rx = (ringRadius / ARENA.WIDTH) * mw;
      const ry = (ringRadius / ARENA.DEPTH) * mh;
      mctx.strokeStyle = '#ff3b5c';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.ellipse(mw / 2, mh / 2, rx, ry, 0, 0, Math.PI * 2);
      mctx.stroke();
    }

    const toMapX = (wx: number) => ((wx + ARENA.HALF_W) / ARENA.WIDTH) * mw;
    const toMapY = (wz: number) => ((wz + ARENA.HALF_D) / ARENA.DEPTH) * mh;

    if (crateAvailable) {
      mctx.fillStyle = '#00f5d4';
      mctx.fillRect(mw / 2 - 4, mh / 2 - 4, 8, 8);
    }

    for (const c of allCars) {
      if (!c.alive) continue;
      const mx = toMapX(c.x);
      const my = toMapY(c.z);
      mctx.beginPath();
      mctx.arc(mx, my, c.isPlayer ? 4.8 : 3.4, 0, Math.PI * 2);
      mctx.fillStyle = c.isPlayer ? '#ffe066' : c.color;
      mctx.fill();
      if (c.isPlayer) {
        mctx.strokeStyle = '#ffffff';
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
  };
}
