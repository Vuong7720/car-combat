import { CAR_SPECS, CarTypeId } from '../config/constants';
import { CarEntity } from '../game/types';
import { LobbyPlayer, NetRole } from '../net/multiplayer';
import { RACE_CAR_SPECS, RACE_TRACKS } from '../race/raceConstants';
import { RaceTrackId } from '../race/raceTypes';
import { isTouchDevice } from '../utils/mobile';
import { isStandalonePWA, triggerPWAInstall } from '../utils/pwa';

export type PlayModeType = 'battle' | 'race';

export interface StartMenuState {
  playMode: PlayModeType;
  selectedTrack: RaceTrackId;
  selectedCar: CarTypeId;
  playerName: string;
  mpModalOpen: boolean;
  roomCode: string;
  joinCodePrefill: string;
  role: NetRole;
  myId: string;
  lobbyPlayers: LobbyPlayer[];
  lobbyStatus: string;
  lobbyError: string;
}

export interface StartMenuCallbacks {
  onSelectPlayMode: (mode: PlayModeType) => void;
  onSelectTrack: (id: RaceTrackId) => void;
  onSelectCar: (id: CarTypeId) => void;
  onChangeName: (name: string) => void;
  onStartSolo: () => void;
  onStartRace: () => void;
  onOpenMultiplayer: () => void;
  onCloseMultiplayer: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onCopyInviteLink: () => Promise<boolean>;
  onHostStartMatch: () => void;
  onToggleMute: () => boolean;
  isMuted: () => boolean;
  onToggleQuality: () => 'high' | 'smooth';
  getQuality: () => 'high' | 'smooth';
  onToggleFullscreen: () => void;
  onExitGame: () => void;
}

function renderPips(val: number): string {
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="stat-pip ${i <= val ? 'filled' : ''}"></span>`;
  }
  return html;
}

export function renderStartMenu(
  root: HTMLElement,
  state: StartMenuState,
  cb: StartMenuCallbacks
) {
  const { playMode, selectedTrack, selectedCar, playerName, mpModalOpen, roomCode, joinCodePrefill, role, myId, lobbyPlayers, lobbyStatus, lobbyError } = state;
  const isRace = playMode === 'race';
  const trackMeta = RACE_TRACKS[selectedTrack];
  const carIds: CarTypeId[] = ['buggy', 'tank', 'monster', 'rc'];
  const spec = CAR_SPECS[selectedCar];
  const touch = isTouchDevice();
  const showInstallBtn = !isStandalonePWA();
  const muted = cb.isMuted();
  const quality = cb.getQuality();
  const inRoom = roomCode.length > 0 && (role === 'host' || role === 'client');

  const controlsHint = isRace
    ? touch
      ? `<b>Tự động tăng ga!</b> Nút Trái/Phải để lái<br/><b>Giữ DRIFT:</b> Tích 3 tầng Mini-Turbo (Xanh → Cam → Tím)<br/><span style="color:#ffbe0b;">Ăn <b>Hộp Đạo Cụ</b> trên đường để dùng 8 kỹ năng buff & phá đối thủ!</span>`
      : `<b>WASD / Mũi tên:</b> Ga & Lái • <b>Shift:</b> Drift tích 3 tầng Mini-Turbo<br/><b>Space:</b> Dùng Đạo Cụ • <b>C:</b> Nhìn phía sau<br/><span style="color:#ffbe0b;">Ăn <b>Hộp Đạo Cụ</b> trên đường đua Vịnh Hoàng Hôn để lật kèo!</span>`
    : touch
    ? `<b>Kéo nửa trái:</b> Lái 360° & Drift nạp Nitro<br/><b>Giữ nút phải:</b> Nitro Lao Đâm (tăng húc, khóa súng)<br/><span style="color:#00f5d4;">Ăn <b>Lõi (+12% DMG, -5% Tốc độ)</b> → Chạy về <b>Trạm Tây/Đông</b> nộp điểm!</span>`
    : `<b>WASD / Mũi tên:</b> Lái & Drift nạp Nitro<br/><b>Space:</b> Nitro Lao Đâm (tăng húc, khóa súng) • <b>1/2/3:</b> Chọn nâng cấp<br/><span style="color:#00f5d4;">Ăn <b>Lõi (+12% DMG, -5% Tốc độ)</b> → Chạy về <b>Trạm Tây/Đông</b> nộp điểm!</span>`;

  const lobbyBodyHtml = inRoom
    ? `
      <div class="room-code-banner">
        <div>
          <div class="room-code-label">MÃ PHÒNG (${lobbyPlayers.length} / 8 NGƯỜI)</div>
          <div class="room-code-value">${roomCode}</div>
        </div>
        <button id="btn-copy-invite" class="chibi-btn setting-pill setting-pill-accent" style="padding: 9px 14px;">
          📋 COPY LINK MỜI
        </button>
      </div>

      <div class="lobby-player-list">
        ${lobbyPlayers
          .map((p) => {
            const pSpec = CAR_SPECS[p.carType];
            const isMe = p.id === myId;
            return `
              <div class="lobby-player-row ${isMe ? 'is-me' : ''}">
                <span class="lobby-player-name">
                  ${p.isHost ? '👑 ' : ''}${p.name}${isMe ? ' (Bạn)' : ''}
                </span>
                <span class="lobby-player-car" style="color: ${pSpec.defaultColor};">${pSpec.name}</span>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="lobby-note">Các vị trí còn trống sẽ tự động lấp đầy bằng Bot AI đủ 8 xe.</div>

      <div class="lobby-car-picker">
        ${carIds
          .map((id) => {
            const c = CAR_SPECS[id];
            return `<button class="lobby-car-chip ${id === selectedCar ? 'selected' : ''}" data-lobby-car="${id}" style="border-color:${id === selectedCar ? c.defaultColor : ''};">${c.name.split(' ')[0]}</button>`;
          })
          .join('')}
      </div>

      <div class="lobby-footer-actions">
        ${
          role === 'host'
            ? `<button id="btn-host-start" class="chibi-btn play-btn pause-btn">🚀 BẮT ĐẦU TRẬN ĐẤU</button>`
            : `<div class="lobby-wait-pill">⏳ Đang chờ Chủ Phòng bắt đầu...</div>`
        }
        <button id="btn-leave-room" class="chibi-btn exit-btn pause-btn-sm" style="min-width: 112px;">RỜI PHÒNG</button>
      </div>
    `
    : `
      <div class="mp-name-row">
        <label for="mp-name-input" class="mp-label">TÊN TAY ĐUA</label>
        <input id="mp-name-input" class="mp-input" maxlength="14" value="${playerName.replace(/"/g, '&quot;')}" placeholder="Nhập tên..." />
      </div>

      <div class="mp-modes-grid">
        <div class="mp-mode-box">
          <div class="mp-box-title">TẠO PHÒNG MỚI</div>
          <div class="mp-box-desc">Tạo mã phòng & gửi link mời tối đa 8 bạn bè (khác mạng vẫn vào được).</div>
          <button id="btn-create-room" class="chibi-btn play-btn pause-btn-sm" style="width:100%;">⚡ TẠO PHÒNG</button>
        </div>

        <div class="mp-mode-box">
          <div class="mp-box-title">VÀO PHÒNG BẠN BÈ</div>
          <input id="mp-join-code" class="mp-input mp-code-input" maxlength="6" value="${joinCodePrefill}" placeholder="MÃ 4 KÝ TỰ" />
          <button id="btn-join-room" class="chibi-btn mp-btn pause-btn-sm" style="width:100%; margin-top: 8px;">🚪 VÀO PHÒNG</button>
        </div>
      </div>

      ${lobbyStatus ? `<div class="lobby-status-msg">${lobbyStatus}</div>` : ''}
      ${lobbyError ? `<div class="lobby-error-msg">${lobbyError}</div>` : ''}
    `;

  root.innerHTML = `
    <div class="menu-overlay">
      <div class="menu-header">
        <div class="brand-block">
          <div class="brand-pill">${isRace ? 'CHẾ ĐỘ CHÍNH • GRAND PRIX 3D' : 'CHẾ ĐỘ PHỤ • ONLINE & SOLO'}</div>
          <div class="game-title">${isRace ? 'APEX GRAND PRIX' : 'APEX BOUNTY ARENA'}</div>
          <div class="game-subtitle">${isRace ? 'Đua Xe Quán Tính Thực • Drift Mini-Turbo • 8 Đạo Cụ Chiến Thuật' : 'Đấu Trường Săn Lõi Năng Lượng • Tiến Hóa Vũ Khí 3 Cấp'}</div>
          <div class="mode-switcher pointer-auto">
            <button id="btn-mode-race" class="mode-tab race-tab ${isRace ? 'active' : ''}">🏁 GRAND PRIX (CHÍNH)</button>
            <button id="btn-mode-battle" class="mode-tab ${!isRace ? 'active' : ''}">⚔️ BATTLE ARENA</button>
          </div>
        </div>
        <div class="header-right-bar pointer-auto">
          <div class="player-name-chip">
            <span class="name-chip-icon">🏁</span>
            <input id="header-name-input" class="header-name-input" maxlength="14" value="${playerName.replace(/"/g, '&quot;')}" aria-label="Tên tay đua" />
          </div>
          <button id="btn-open-start-menu" class="chibi-btn menu-drawer-trigger">☰ MENU</button>
        </div>
      </div>

      <div id="mp-lobby-modal" class="pause-overlay pointer-auto" style="display: ${mpModalOpen ? 'flex' : 'none'};">
        <div class="chibi-panel pause-card mp-modal-card">
          <div class="pause-header-row">
            <div>
              <div class="pause-title" style="font-size: 1.4rem;">👥 CHƠI CÙNG BẠN BÈ</div>
              <div class="pause-sub" style="margin-bottom: 0;">PHÒNG TRỰC TUYẾN 2–8 NGƯỜI (WEBRTC)</div>
            </div>
            <button id="btn-close-mp-modal" class="icon-btn modal-close-btn" aria-label="Đóng">✕</button>
          </div>
          ${lobbyBodyHtml}
        </div>
      </div>

      <div id="start-menu-modal" class="pause-overlay pointer-auto" style="display: none;">
        <div class="chibi-panel pause-card menu-modal-card">
          <div class="pause-header-row">
            <div>
              <div class="pause-title" style="font-size: 1.45rem;">MENU & CÀI ĐẶT</div>
              <div class="pause-sub" style="margin-bottom: 0;">APEX BOUNTY CIRCUIT</div>
            </div>
            <button id="btn-close-start-menu" class="icon-btn modal-close-btn" aria-label="Đóng">✕</button>
          </div>

          <div class="menu-guide-box">${controlsHint}</div>

          <div class="settings-grid">
            <button id="btn-menu-mute" class="chibi-btn setting-pill">
              ${muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT'}
            </button>
            <button id="btn-menu-quality" class="chibi-btn setting-pill">
              ✨ Đồ họa: ${quality === 'high' ? 'CAO' : 'MƯỢT'}
            </button>
            <button id="btn-menu-fullscreen" class="chibi-btn setting-pill">
              ⛶ Toàn màn hình
            </button>
            ${
              showInstallBtn
                ? `<button id="btn-install-app" class="chibi-btn setting-pill setting-pill-accent">📲 Tải App về máy</button>`
                : ''
            }
          </div>

          <button id="btn-menu-exit" class="chibi-btn exit-btn pause-btn" style="margin-top: 10px;">
            ✕ THOÁT GAME
          </button>
        </div>
      </div>

      <div id="install-guide-modal" class="pause-overlay pointer-auto" style="display: none;">
        <div class="chibi-panel pause-card" style="max-width: 390px;">
          <div class="pause-title" style="font-size: 1.35rem;">CÀI ĐẶT APEX 3D VỀ MÁY</div>
          <div id="install-guide-body" class="install-guide-body"></div>
          <button id="btn-close-install-guide" class="chibi-btn play-btn pause-btn" style="margin-top: 14px;">ĐÃ HIỂU</button>
        </div>
      </div>

      <div class="menu-bottom">
        <div class="car-cards pointer-auto">
          ${carIds
            .map((id) => {
              const c = CAR_SPECS[id];
              const rc = RACE_CAR_SPECS[id];
              return `
                <div class="car-card ${id === selectedCar ? 'selected' : ''}" data-car="${id}">
                  <div class="car-card-title" style="color: ${c.defaultColor}">${c.name}</div>
                  <div class="car-card-sub">${c.subtitle}</div>
                  ${
                    isRace
                      ? `
                        <div class="stat-row"><span>Tốc độ</span><div class="stat-pips">${renderPips(rc.statBars.speed)}</div></div>
                        <div class="stat-row"><span>Gia tốc</span><div class="stat-pips">${renderPips(rc.statBars.accel)}</div></div>
                        <div class="stat-row"><span>Drift</span><div class="stat-pips">${renderPips(rc.statBars.drift)}</div></div>
                        <div class="stat-row"><span>Đầm nặng</span><div class="stat-pips">${renderPips(rc.statBars.weight)}</div></div>
                      `
                      : `
                        <div class="stat-row"><span>Máu</span><div class="stat-pips">${renderPips(c.statBars.hp)}</div></div>
                        <div class="stat-row"><span>Tốc độ</span><div class="stat-pips">${renderPips(c.statBars.speed)}</div></div>
                        <div class="stat-row"><span>Hỏa lực</span><div class="stat-pips">${renderPips(c.statBars.power)}</div></div>
                        <div class="stat-row"><span>Đầm nặng</span><div class="stat-pips">${renderPips(c.statBars.weight)}</div></div>
                      `
                  }
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="play-cta-box pointer-auto">
          <div class="chibi-panel selected-weapon-info">
            ${
              isRace
                ? `
                  <div class="track-selector-header">
                    <span style="font-family: Fredoka, sans-serif; font-size: 0.92rem; color: #ffbe0b;">🗺️ CHỌN ĐƯỜNG ĐUA</span>
                    <span style="font-size: 0.72rem; color: #00f5d4; font-weight: 800;">3 VÒNG • 8 TAY ĐUA</span>
                  </div>
                  <div class="track-cards-row">
                    <div class="track-mini-card ${selectedTrack === 'sunset_bay' ? 'active' : ''}" data-track="sunset_bay" style="cursor:pointer;">
                      <div class="track-mini-title">☀ Vịnh Hoàng Hôn</div>
                      <div class="track-mini-meta">2.0 km • Biển & Cầu Vượt</div>
                    </div>
                    <div class="track-mini-card ${selectedTrack === 'neon_canyon' ? 'active' : ''}" data-track="neon_canyon" style="cursor:pointer;">
                      <div class="track-mini-title">🌃 Hẻm Núi Neon</div>
                      <div class="track-mini-meta">2.2 km • Đêm Cyberpunk</div>
                    </div>
                    <div class="track-mini-card locked" title="Đang phát triển">
                      <div class="track-mini-title">🏔️ Đèo Tuyết Alpine</div>
                      <div class="track-mini-meta">🔒 Sắp ra mắt</div>
                    </div>
                  </div>
                `
                : `
                  <div style="font-family: Fredoka, sans-serif; font-size: 0.98rem; color: #ffe066;">
                    Vũ khí: ${spec.weaponName}
                  </div>
                  <div style="font-size: 0.78rem; color: #cbd5e1; margin-top: 3px; line-height: 1.35;">
                    ${spec.role}<br/>
                    <span style="color: #8be9fd;">${spec.weaponDesc}</span>
                  </div>
                `
            }
          </div>
          <div class="mode-cta-row">
            ${
              isRace
                ? `<button id="btn-play-race" class="chibi-btn play-btn race-play-btn" style="flex:1;">🏁 BẮT ĐẦU ĐUA — ${trackMeta.shortName}</button>`
                : `
                  <button id="btn-play-solo" class="chibi-btn play-btn">▶ CHƠI ĐƠN</button>
                  <button id="btn-open-mp" class="chibi-btn mp-btn">👥 CHƠI CÙNG BẠN</button>
                `
            }
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll<HTMLElement>('[data-track]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.track as RaceTrackId;
      cb.onSelectTrack(id);
    });
  });

  root.querySelectorAll<HTMLElement>('.car-card').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.car as CarTypeId;
      cb.onSelectCar(id);
    });
  });

  root.querySelectorAll<HTMLElement>('[data-lobby-car]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.lobbyCar as CarTypeId;
      cb.onSelectCar(id);
    });
  });

  const headerNameInput = root.querySelector('#header-name-input') as HTMLInputElement | null;
  const mpNameInput = root.querySelector('#mp-name-input') as HTMLInputElement | null;
  headerNameInput?.addEventListener('input', () => {
    cb.onChangeName(headerNameInput.value);
    if (mpNameInput) mpNameInput.value = headerNameInput.value;
  });
  mpNameInput?.addEventListener('input', () => {
    cb.onChangeName(mpNameInput.value);
    if (headerNameInput) headerNameInput.value = mpNameInput.value;
  });

  root.querySelector('#btn-mode-battle')?.addEventListener('click', () => cb.onSelectPlayMode('battle'));
  root.querySelector('#btn-mode-race')?.addEventListener('click', () => cb.onSelectPlayMode('race'));
  root.querySelector('#btn-play-race')?.addEventListener('click', cb.onStartRace);
  root.querySelector('#btn-play-solo')?.addEventListener('click', cb.onStartSolo);
  root.querySelector('#btn-open-mp')?.addEventListener('click', cb.onOpenMultiplayer);
  root.querySelector('#btn-close-mp-modal')?.addEventListener('click', cb.onCloseMultiplayer);
  root.querySelector('#btn-create-room')?.addEventListener('click', cb.onCreateRoom);

  const joinCodeInput = root.querySelector('#mp-join-code') as HTMLInputElement | null;
  root.querySelector('#btn-join-room')?.addEventListener('click', () => {
    cb.onJoinRoom(joinCodeInput?.value ?? '');
  });
  joinCodeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') cb.onJoinRoom(joinCodeInput.value);
  });

  const btnCopyInvite = root.querySelector('#btn-copy-invite') as HTMLButtonElement | null;
  btnCopyInvite?.addEventListener('click', async () => {
    const ok = await cb.onCopyInviteLink();
    btnCopyInvite.textContent = ok ? '✓ ĐÃ COPY LINK!' : `MÃ: ${roomCode}`;
    window.setTimeout(() => {
      if (btnCopyInvite) btnCopyInvite.textContent = '📋 COPY LINK MỜI';
    }, 2000);
  });

  root.querySelector('#btn-host-start')?.addEventListener('click', cb.onHostStartMatch);
  root.querySelector('#btn-leave-room')?.addEventListener('click', cb.onLeaveRoom);

  const startMenuModal = root.querySelector('#start-menu-modal') as HTMLElement | null;
  root.querySelector('#btn-open-start-menu')?.addEventListener('click', () => {
    if (startMenuModal) startMenuModal.style.display = 'flex';
  });
  root.querySelector('#btn-close-start-menu')?.addEventListener('click', () => {
    if (startMenuModal) startMenuModal.style.display = 'none';
  });
  startMenuModal?.addEventListener('click', (e) => {
    if (e.target === startMenuModal) startMenuModal.style.display = 'none';
  });

  const btnMute = root.querySelector('#btn-menu-mute') as HTMLButtonElement | null;
  btnMute?.addEventListener('click', () => {
    const nextMuted = cb.onToggleMute();
    btnMute.textContent = nextMuted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';
  });

  const btnQuality = root.querySelector('#btn-menu-quality') as HTMLButtonElement | null;
  btnQuality?.addEventListener('click', () => {
    const nextQ = cb.onToggleQuality();
    btnQuality.textContent = `✨ Đồ họa: ${nextQ === 'high' ? 'CAO' : 'MƯỢT'}`;
  });

  root.querySelector('#btn-menu-fullscreen')?.addEventListener('click', () => {
    cb.onToggleFullscreen();
  });

  root.querySelector('#btn-menu-exit')?.addEventListener('click', cb.onExitGame);

  const installModal = root.querySelector('#install-guide-modal') as HTMLElement | null;
  const installBody = root.querySelector('#install-guide-body') as HTMLElement | null;
  root.querySelector('#btn-close-install-guide')?.addEventListener('click', () => {
    if (installModal) installModal.style.display = 'none';
  });

  root.querySelector('#btn-install-app')?.addEventListener('click', async () => {
    const result = await triggerPWAInstall();
    if (result === 'installed') {
      const btn = root.querySelector('#btn-install-app') as HTMLElement | null;
      if (btn) btn.style.display = 'none';
      return;
    }
    if (result === 'manual_ios' && installModal && installBody) {
      if (startMenuModal) startMenuModal.style.display = 'none';
      installBody.innerHTML = `
        <p>1. Bấm biểu tượng <b>Chia sẻ (⬆️)</b> ở thanh dưới trình duyệt Safari.</p>
        <p>2. Cuộn xuống chọn <b>"Thêm vào MH chính" (Add to Home Screen)</b> → bấm <b>Thêm</b>.</p>
        <p style="color:#00f5d4;">Sau đó mở game trực tiếp từ màn hình chính!</p>
      `;
      installModal.style.display = 'flex';
    } else if (result === 'manual_other' && installModal && installBody) {
      if (startMenuModal) startMenuModal.style.display = 'none';
      installBody.innerHTML = `
        <p>1. Bấm nút menu <b>(⋮)</b> ở góc trên trình duyệt Chrome / Edge.</p>
        <p>2. Chọn <b>"Cài đặt ứng dụng"</b> hoặc <b>"Thêm vào màn hình chính"</b>.</p>
        <p style="color:#00f5d4;">Mở icon ngoài màn hình chính để chơi ngay không cần mở link!</p>
      `;
      installModal.style.display = 'flex';
    }
  });
}

export function renderEndScreen(
  root: HTMLElement,
  cars: CarEntity[],
  onPlayAgain: () => void,
  onBackToMenu: () => void
) {
  const sorted = [...cars].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const winner = sorted[0];

  root.innerHTML = `
    <div class="end-overlay pointer-auto">
      <div class="chibi-panel end-card">
        <div style="text-align: center;">
          <div style="font-size: 0.85rem; font-weight: 800; color: #8be9fd; letter-spacing: 1.5px;">KẾT THÚC TRẬN ĐẤU</div>
          <div class="game-title" style="font-size: 2.3rem; margin-top: 4px;">
            ${winner.isPlayer ? 'CHIẾN THẮNG RỰC RỠ!' : `${winner.name} VÔ ĐỊCH!`}
          </div>
        </div>

        <table class="leaderboard-table">
          <thead>
            <tr>
              <th>Hạng</th>
              <th>Tay Đua</th>
              <th>Dòng Xe</th>
              <th>Lõi Nộp</th>
              <th>Kills</th>
              <th>Điểm</th>
            </tr>
          </thead>
          <tbody>
            ${sorted
              .map(
                (c, i) => `
              <tr class="${c.isPlayer ? 'leaderboard-row-player' : ''}">
                <td>#${i + 1}</td>
                <td style="color: ${c.color}; font-weight: 800;">${c.name}${c.isPlayer ? ' (Bạn)' : ''}</td>
                <td style="font-size: 0.82rem; color: #cbd5e1;">${c.spec.name}</td>
                <td style="color: #00f5d4; font-weight: 800;">${c.bankedCores}</td>
                <td>${c.kills}</td>
                <td style="color: #ffe066; font-weight: 800;">${c.score}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        <div class="end-actions">
          <button id="btn-replay" class="chibi-btn play-btn" style="padding: 13px 32px; font-size: 1.15rem;">
            CHƠI LẠI
          </button>
          <button id="btn-end-menu" class="chibi-btn secondary-btn" style="padding: 13px 26px; font-size: 1.05rem;">
            CHỌN XE KHÁC
          </button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#btn-replay')?.addEventListener('click', onPlayAgain);
  root.querySelector('#btn-end-menu')?.addEventListener('click', onBackToMenu);
}

export function renderExitedScreen(root: HTMLElement, onReopen: () => void) {
  root.innerHTML = `
    <div class="end-overlay pointer-auto">
      <div class="chibi-panel pause-card" style="max-width: 380px;">
        <div class="pause-title" style="font-size: 1.55rem;">ĐÃ THOÁT GAME</div>
        <div style="font-size: 0.88rem; color: #cbd5e1; margin: 12px 0 18px; line-height: 1.5;">
          Đã thoát chế độ toàn màn hình.<br/>
          Bạn có thể vuốt về màn hình chính điện thoại hoặc đóng tab trình duyệt.
        </div>
        <button id="btn-reopen-game" class="chibi-btn play-btn pause-btn">MỞ LẠI GAME</button>
      </div>
    </div>
  `;
  root.querySelector('#btn-reopen-game')?.addEventListener('click', onReopen);
}
