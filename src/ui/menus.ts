import type { GraphicsQuality } from '../scene/lighting';
import { CAR_SPECS, CarTypeId } from '../config/constants';
import { CarEntity } from '../game/types';
import { LobbyPlayer, NetRole, RoomGame } from '../net/multiplayer';
import { RACE_CAR_SPECS, RACE_CONFIG, RACE_TRACKS } from '../race/raceConstants';
import { RaceTrackId } from '../race/raceTypes';
import { escapeHtml, icon, musicButton, muteLabel, qualityLabel } from './icons';
import { bindTouchSettings, touchSettingButtons, touchSettings } from './touchSettings';
import { carColors, carLock } from '../game/progress';
import { BoardId, BOARDS, OUTFITS } from '../skate/riderStyle';
import { TimeOfDay } from '../race/shaders/mood';
import { hourButtons } from './icons';
import { bindPaintRow, paintRowHtml, skateRecordHtml, trackRecordHtml, unlockedHtml } from './garage';
import { trackMapSvg } from './trackMap';
import { isTouchDevice } from '../utils/mobile';
import { isStandalonePWA, triggerPWAInstall } from '../utils/pwa';

export type PlayModeType = 'battle' | 'race' | 'skate';

export interface StartMenuState {
  playMode: PlayModeType;
  selectedTrack: RaceTrackId;
  selectedCar: CarTypeId;
  skateTime: TimeOfDay;
  outfit: string;
  board: BoardId;
  playerName: string;
  mpModalOpen: boolean;
  roomCode: string;
  joinCodePrefill: string;
  role: NetRole;
  myId: string;
  lobbyPlayers: LobbyPlayer[];
  roomPlaying: boolean;
  lobbyStatus: string;
  lobbyError: string;
}

export interface StartMenuCallbacks {
  onSelectPlayMode: (mode: PlayModeType) => void;
  onSelectTrack: (id: RaceTrackId) => void;
  onSelectCar: (id: CarTypeId) => void;
  onSelectPaint: (id: string) => void;
  onChangeName: (name: string) => void;
  onStartSolo: () => void;
  onStartRace: () => void;
  onStartTour: () => void;
  onSelectSkateTime: (time: TimeOfDay) => void;
  onSelectOutfit: (id: string) => void;
  onSelectBoard: (id: BoardId) => void;
  onStartSkate: (endless: boolean) => void;
  onOpenMultiplayer: () => void;
  onCloseMultiplayer: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onCopyInviteLink: () => Promise<boolean>;
  onHostStartMatch: () => void;
  onSetRoomGame: (game: RoomGame) => void;
  onToggleMute: () => boolean;
  isMuted: () => boolean;
  onToggleQuality: () => GraphicsQuality;
  getQuality: () => GraphicsQuality;
  onToggleFullscreen: () => void;
  onExitGame: () => void;
}

const TRACK_IDS = Object.keys(RACE_TRACKS) as RaceTrackId[];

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
  const { playMode, selectedTrack, selectedCar, playerName, mpModalOpen, roomCode, joinCodePrefill, role, myId, lobbyPlayers, roomPlaying, lobbyStatus, lobbyError } = state;
  const isRace = playMode === 'race';
  const isSkate = playMode === 'skate';
  const carIds: CarTypeId[] = ['buggy', 'tank', 'monster', 'rc'];
  const spec = CAR_SPECS[selectedCar];
  const selectedLock = isRace ? carLock(selectedCar) : null;
  const touch = isTouchDevice();
  const showInstallBtn = !isStandalonePWA();
  const muted = cb.isMuted();
  const quality = cb.getQuality();
  const inRoom = roomCode.length > 0 && (role === 'host' || role === 'client');

  const row = (keys: string, what: string) => `<div>${keys} ${what}</div>`;
  const skateHint = touch
    ? row('<b>Vuốt nửa trái</b>', 'để lái, trên không thì xoay người.') + row('<b>Nhảy</b>', 'bấm lần nữa khi đang bay để lật ván.') + row('<b>Giữ Lướt</b>', 'để trượt ngang, trên không thì bắt ván.')
    : row('<kbd>A</kbd> <kbd>D</kbd>', 'lái, trên không thì xoay người') + row('<kbd>Space</kbd>', 'nhảy, bấm lần nữa khi đang bay để lật ván') +
      row('<kbd>Shift</kbd>', 'trượt ngang, trên không thì bắt ván') + row('<kbd>W</kbd> <kbd>S</kbd>', 'cúi tăng tốc, phanh') + row('<kbd>P</kbd>', 'chụp ảnh');
  const controlsHint = isSkate
    ? skateHint + row('Đi qua <b>vòng sáng</b>', 'để lên đường ray trên trời.')
    : isRace
    ? touch
      ? row('Xe tự tăng ga.', '') +
        (touchSettings.steer === 'slide'
          ? row('<b>Vuốt trái phải</b>', 'ở nửa trái màn hình để lái, vuốt xa thì cua gắt.')
          : row('<b>Hai nút bên trái</b>', 'để lái.')) +
        row('<b>Giữ Drift</b>', 'rồi thả để bật turbo, giữ càng lâu càng mạnh.') +
        row('<b>Đạo cụ</b>', 'nhặt từ hộp trên đường, bấm nút để dùng.')
      : row('<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>', 'hoặc phím mũi tên để lái') +
        row('<kbd>Shift</kbd>', 'giữ để drift, thả để bật turbo') +
        row('<kbd>Space</kbd>', 'dùng đạo cụ nhặt từ hộp trên đường') +
        row('<kbd>C</kbd>', 'nhìn phía sau') +
        row('<kbd>R</kbd>', 'đưa xe về đường')
    : (touch
        ? row('<b>Kéo nửa trái</b>', 'màn hình để lái.') + row('<b>Giữ nút phải</b>', 'để lao đâm bằng nitro (tạm khóa súng).')
        : row('<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>', 'hoặc phím mũi tên để lái, drift để nạp nitro') +
          row('<kbd>Space</kbd>', 'lao đâm bằng nitro (tạm khóa súng)') +
          row('<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>', 'chọn nâng cấp')) +
      row('Nhặt <b>lõi</b> rồi chạy về', 'trạm Tây hoặc Đông để ghi điểm. Mỗi lõi: +12% sát thương, -5% tốc độ.');

  const roomGameHtml =
    role === 'host'
      ? `
        <div class="room-game">
          <button class="lobby-car-chip ${isRace ? 'selected' : ''}" data-room-mode="race">Đua Grand Prix</button>
          <button class="lobby-car-chip ${isRace ? '' : 'selected'}" data-room-mode="battle">Đấu trường</button>
        </div>
        ${
          isRace
            ? `<div class="room-game room-tracks">${TRACK_IDS.map(
                (id) => `<button class="lobby-car-chip ${id === selectedTrack ? 'selected' : ''}" data-room-track="${id}">${RACE_TRACKS[id].name}</button>`
              ).join('')}</div>`
            : ''
        }`
      : `<div class="room-game-info">${isRace ? `${icon('flag')}Đua: <span><b>${RACE_TRACKS[selectedTrack].name}</b>, ${RACE_CONFIG.TOTAL_LAPS} vòng</span>` : `${icon('target')}<b>Đấu trường</b>`}</div>`;

  const lobbyBodyHtml = inRoom
    ? `
      <div class="room-code-banner">
        <div>
          <div class="room-code-label">Mã phòng, ${lobbyPlayers.length}/8 người</div>
          <div class="room-code-value">${roomCode}</div>
        </div>
        <button id="btn-copy-invite" class="btn setting-pill">
          ${icon('copy')}Copy link mời
        </button>
      </div>

      <div class="lobby-columns">
      <div class="lobby-player-list">
        ${lobbyPlayers
          .map((p) => {
            const pSpec = CAR_SPECS[p.carType];
            const isMe = p.id === myId;
            return `
              <div class="lobby-player-row ${isMe ? 'is-me' : ''}">
                <span class="lobby-player-name">
                  ${p.isHost ? icon('crown') : ''}${escapeHtml(p.name)}${isMe ? ' (bạn)' : ''}
                </span>
                <span class="lobby-player-car">${pSpec.name}</span>
              </div>
            `;
          })
          .join('')}
      </div>

      <div>
      ${roomGameHtml}

      <div class="lobby-note">Chỗ trống sẽ do máy lái cho đủ 8 xe. Trong phòng, xe nào cũng chọn được.</div>

      <div class="lobby-car-picker">
        ${carIds
          .map((id) => {
            const c = CAR_SPECS[id];
            return `<button class="lobby-car-chip ${id === selectedCar ? 'selected' : ''}" data-lobby-car="${id}">${c.name.split(' ')[0]}</button>`;
          })
          .join('')}
      </div>

      <div class="lobby-footer-actions">
        ${
          role === 'host'
            ? `<button id="btn-host-start" class="btn play-btn pause-btn">${isRace ? 'Bắt đầu đua' : 'Bắt đầu trận'}</button>`
            : `<div class="lobby-wait-pill">${icon('clock')}${roomPlaying ? 'Phòng đang có trận, bạn sẽ vào ván sau' : 'Đang chờ chủ phòng bắt đầu'}</div>`
        }
        <button id="btn-leave-room" class="btn exit-btn pause-btn-sm">Rời phòng</button>
      </div>
      </div>
      </div>
    `
    : `
      <div class="mp-name-row">
        <label for="mp-name-input" class="mp-label">Tên tay đua</label>
        <input id="mp-name-input" class="mp-input" maxlength="14" value="${escapeHtml(playerName)}" placeholder="Nhập tên..." />
      </div>

      <div class="mp-modes-grid">
        <div class="mp-mode-box">
          <div class="mp-box-title">Tạo phòng mới</div>
          <div class="mp-box-desc">Lấy mã phòng và gửi link mời. Tối đa 8 người, khác mạng vẫn vào được.</div>
          <button id="btn-create-room" class="btn play-btn pause-btn-sm">Tạo phòng</button>
        </div>

        <div class="mp-mode-box">
          <div class="mp-box-title">Vào phòng của bạn bè</div>
          <input id="mp-join-code" class="mp-input mp-code-input" maxlength="6" value="${escapeHtml(joinCodePrefill)}" placeholder="Mã 4 ký tự" />
          <button id="btn-join-room" class="btn pause-btn-sm">Vào phòng</button>
        </div>
      </div>

      ${lobbyStatus ? `<div class="lobby-status-msg">${lobbyStatus}</div>` : ''}
      ${lobbyError ? `<div class="lobby-error-msg">${lobbyError}</div>` : ''}
    `;

  root.innerHTML = `
    <div class="menu-overlay">
      <div class="menu-header">
        <div class="brand-block">
          <div class="game-title">${isRace ? 'Apex Grand Prix' : isSkate ? 'Apex Sky Skate' : 'Apex Bounty Arena'}</div>
          <div class="mode-switcher pointer-auto">
            <button id="btn-mode-race" class="mode-tab ${isRace ? 'active' : ''}">Đua Grand Prix</button>
            <button id="btn-mode-battle" class="mode-tab ${playMode === 'battle' ? 'active' : ''}">Đấu trường</button>
            <button id="btn-mode-skate" class="mode-tab ${isSkate ? 'active' : ''}">Trượt ván</button>
          </div>
        </div>
        <div class="header-right-bar pointer-auto">
          <div class="player-name-chip">
            ${icon('user')}
            <input id="header-name-input" class="header-name-input" maxlength="14" value="${escapeHtml(playerName)}" aria-label="Tên tay đua" />
          </div>
          <button id="btn-open-start-menu" class="btn menu-drawer-trigger">${icon('menu')}Cài đặt</button>
        </div>
      </div>

      <div id="mp-lobby-modal" class="pause-overlay pointer-auto" style="display: ${mpModalOpen ? 'flex' : 'none'};">
        <div class="panel pause-card mp-modal-card">
          <div class="pause-header-row">
            <div>
              <div class="pause-title">Chơi cùng bạn bè</div>
              <div class="pause-sub">Phòng trực tuyến 2–8 người</div>
            </div>
            <button id="btn-close-mp-modal" class="icon-btn modal-close-btn" aria-label="Đóng">${icon('close')}</button>
          </div>
          ${lobbyBodyHtml}
        </div>
      </div>

      <div id="start-menu-modal" class="pause-overlay pointer-auto" style="display: none;">
        <div class="panel pause-card menu-modal-card">
          <div class="pause-header-row">
            <div>
              <div class="pause-title">Cài đặt</div>
            </div>
            <button id="btn-close-start-menu" class="icon-btn modal-close-btn" aria-label="Đóng">${icon('close')}</button>
          </div>

          <div class="menu-guide-box">${controlsHint}</div>

          <div class="settings-grid">
            <button id="btn-menu-mute" class="btn setting-pill">
              ${muteLabel(muted)}
            </button>
            ${musicButton('btn setting-pill')}
            <button id="btn-menu-quality" class="btn setting-pill">
              ${qualityLabel(quality)}
            </button>
            ${touch && isRace ? touchSettingButtons('btn setting-pill') : ''}
            <button id="btn-menu-fullscreen" class="btn setting-pill">
              ${icon('fullscreen')}Toàn màn hình
            </button>
            ${
              showInstallBtn
                ? `<button id="btn-install-app" class="btn setting-pill">${icon('download')}Tải app về máy</button>`
                : ''
            }
          </div>

          <button id="btn-menu-exit" class="btn exit-btn pause-btn">
            ${icon('exit')}Thoát game
          </button>
        </div>
      </div>

      <div id="install-guide-modal" class="pause-overlay pointer-auto" style="display: none;">
        <div class="panel pause-card">
          <div class="pause-title">Cài Apex 3D về máy</div>
          <div id="install-guide-body" class="install-guide-body"></div>
          <button id="btn-close-install-guide" class="btn play-btn pause-btn">Đã hiểu</button>
        </div>
      </div>

      <div class="menu-bottom">
        <div class="garage">
        ${
          isSkate
            ? `<div class="outfits pointer-auto">${OUTFITS.map(
                (o) => `<button class="outfit ${o.id === state.outfit ? 'selected' : ''}" data-outfit="${o.id}" aria-pressed="${o.id === state.outfit}">
                  <span class="outfit-dots">${[o.robe, o.lining, o.metal, o.glow].map((c) => `<i style="background:${c}"></i>`).join('')}</span>${o.name}</button>`
              ).join('')}</div>
              <div class="outfits boards pointer-auto">${BOARDS.map((b) => `<button class="outfit ${b.id === state.board ? 'selected' : ''}" data-board="${b.id}" aria-pressed="${b.id === state.board}">${b.name}</button>`).join('')}</div>`
            : paintRowHtml(selectedCar)
        }
        <div class="car-cards pointer-auto" ${isSkate ? 'hidden' : ''}>
          ${carIds
            .map((id) => {
              const c = CAR_SPECS[id];
              const rc = RACE_CAR_SPECS[id];
              const lock = isRace ? carLock(id) : null;
              return `
                <div class="car-card ${id === selectedCar ? 'selected' : ''} ${lock ? 'locked' : ''}" data-car="${id}" style="--car:${carColors(id).color}">
                  <div class="car-card-title">${lock ? icon('lock') : ''}${c.name}</div>
                  <div class="car-card-sub">${lock ? lock : c.subtitle.replace(' • ', ', ').toLowerCase().replace(/^./, (m) => m.toUpperCase())}</div>
                  ${
                    isRace
                      ? `
                        <div class="stat-row"><span>Tốc độ</span><div class="stat-pips">${renderPips(rc.statBars.speed)}</div></div>
                        <div class="stat-row"><span>Gia tốc</span><div class="stat-pips">${renderPips(rc.statBars.accel)}</div></div>
                        <div class="stat-row"><span>Drift</span><div class="stat-pips">${renderPips(rc.statBars.drift)}</div></div>
                        <div class="stat-row"><span>Độ đầm</span><div class="stat-pips">${renderPips(rc.statBars.weight)}</div></div>
                      `
                      : `
                        <div class="stat-row"><span>Máu</span><div class="stat-pips">${renderPips(c.statBars.hp)}</div></div>
                        <div class="stat-row"><span>Tốc độ</span><div class="stat-pips">${renderPips(c.statBars.speed)}</div></div>
                        <div class="stat-row"><span>Hỏa lực</span><div class="stat-pips">${renderPips(c.statBars.power)}</div></div>
                        <div class="stat-row"><span>Độ đầm</span><div class="stat-pips">${renderPips(c.statBars.weight)}</div></div>
                      `
                  }
                </div>
              `;
            })
            .join('')}
        </div>
        </div>

        <div class="play-cta-box pointer-auto">
          ${
            isRace || isSkate
              ? `
                <div class="track-cards-row">
                  ${TRACK_IDS.map(
                    (id) => `
                      <button class="track-mini-card ${selectedTrack === id ? 'active' : ''}" data-track="${id}" aria-pressed="${selectedTrack === id}">
                        ${trackMapSvg(id)}
                        <div class="track-mini-title">${RACE_TRACKS[id].name}</div>
                        <div class="track-mini-meta">${RACE_TRACKS[id].subtitle}</div>
                        <div class="track-mini-record">${isSkate ? skateRecordHtml(id) : trackRecordHtml(id)}</div>
                      </button>
                    `
                  ).join('')}
                </div>
                ${
                  isSkate ? `<div class="tour-group skate-hours">${hourButtons(state.skateTime)}</div>` : `<div class="track-note-row"><div class="track-note">${RACE_CONFIG.TOTAL_LAPS} vòng, ${RACE_CONFIG.RACER_COUNT} tay đua.</div><button id="btn-play-tour" class="btn tour-btn">${icon('eye')}Ngắm cảnh</button></div>`
                }
              `
              : `
                <div class="panel weapon-info">
                  <div class="weapon-name">${spec.weaponName}</div>
                  <div class="weapon-desc">${spec.role}<br/>${spec.weaponDesc}</div>
                </div>
              `
          }
          <div class="mode-cta-row">
            ${
              isSkate
                ? `<button id="btn-play-skate" class="btn play-btn">Tính điểm</button>
                   <button id="btn-skate-free" class="btn mp-btn">${icon('eye')}Thong dong</button>`
                : isRace
                ? selectedLock
                  ? `<button class="btn play-btn" disabled>${icon('lock')}${selectedLock}</button>`
                  : `<button id="btn-play-race" class="btn play-btn">Bắt đầu đua</button>
                     <button id="btn-open-mp" class="btn mp-btn">${icon('users')}Đua cùng bạn</button>`
                : `
                  <button id="btn-play-solo" class="btn play-btn">Chơi đơn</button>
                  <button id="btn-open-mp" class="btn mp-btn">${icon('users')}Chơi cùng bạn</button>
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

  bindPaintRow(root, cb.onSelectPaint);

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
  root.querySelector('#btn-mode-skate')?.addEventListener('click', () => cb.onSelectPlayMode('skate'));
  root.querySelector('#btn-play-skate')?.addEventListener('click', () => cb.onStartSkate(false));
  root.querySelector('#btn-skate-free')?.addEventListener('click', () => cb.onStartSkate(true));
  root.querySelectorAll<HTMLElement>('[data-outfit]').forEach((el) => el.addEventListener('click', () => cb.onSelectOutfit(el.dataset.outfit!)));
  root.querySelectorAll<HTMLElement>('[data-board]').forEach((el) => el.addEventListener('click', () => cb.onSelectBoard(el.dataset.board as BoardId)));
  root.querySelectorAll<HTMLElement>('[data-hour]').forEach((el) => el.addEventListener('click', () => cb.onSelectSkateTime(el.dataset.hour as TimeOfDay)));
  root.querySelector('#btn-play-tour')?.addEventListener('click', cb.onStartTour);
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
    btnCopyInvite.textContent = ok ? 'Đã copy link' : `Mã: ${roomCode}`;
    window.setTimeout(() => {
      if (btnCopyInvite) btnCopyInvite.innerHTML = `${icon('copy')}Copy link mời`;
    }, 2000);
  });

  root.querySelectorAll<HTMLElement>('[data-room-mode]').forEach((el) =>
    el.addEventListener('click', () => cb.onSetRoomGame({ mode: el.dataset.roomMode as RoomGame['mode'], track: selectedTrack }))
  );
  root.querySelectorAll<HTMLElement>('[data-room-track]').forEach((el) =>
    el.addEventListener('click', () => cb.onSetRoomGame({ mode: 'race', track: el.dataset.roomTrack as RaceTrackId }))
  );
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
    btnMute.innerHTML = muteLabel(nextMuted);
  });

  bindTouchSettings(root);

  const btnQuality = root.querySelector('#btn-menu-quality') as HTMLButtonElement | null;
  btnQuality?.addEventListener('click', () => {
    const nextQ = cb.onToggleQuality();
    btnQuality.innerHTML = qualityLabel(nextQ);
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
        <p>1. Bấm biểu tượng <b>Chia sẻ</b> ở thanh dưới trình duyệt Safari.</p>
        <p>2. Cuộn xuống chọn <b>"Thêm vào MH chính" (Add to Home Screen)</b> → bấm <b>Thêm</b>.</p>
        <p>Sau đó mở game trực tiếp từ màn hình chính!</p>
      `;
      installModal.style.display = 'flex';
    } else if (result === 'manual_other' && installModal && installBody) {
      if (startMenuModal) startMenuModal.style.display = 'none';
      installBody.innerHTML = `
        <p>1. Bấm nút menu <b>(⋮)</b> ở góc trên trình duyệt Chrome / Edge.</p>
        <p>2. Chọn <b>"Cài đặt ứng dụng"</b> hoặc <b>"Thêm vào màn hình chính"</b>.</p>
        <p>Mở icon ngoài màn hình chính để chơi ngay không cần mở link!</p>
      `;
      installModal.style.display = 'flex';
    }
  });
}

export function renderEndScreen(
  root: HTMLElement,
  cars: CarEntity[],
  unlocked: string[],
  room: 'host' | 'client' | null,
  onPlayAgain: () => void,
  onBackToMenu: () => void
) {
  const sorted = [...cars].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const winner = sorted[0];

  root.innerHTML = `
    <div class="end-overlay pointer-auto">
      <div class="panel end-card">
        <div class="game-title end-headline">${winner.isPlayer ? 'Chiến thắng!' : `${escapeHtml(winner.name)} vô địch`}</div>
        <div class="pause-sub">Kết thúc trận đấu</div>
        ${unlockedHtml(unlocked)}

        <table class="leaderboard-table">
          <thead>
            <tr><th>Hạng</th><th>Tay đua</th><th>Xe</th><th class="num">Lõi nộp</th><th class="num">Hạ gục</th><th class="num">Điểm</th></tr>
          </thead>
          <tbody>
            ${sorted
              .map(
                (c, i) => `
              <tr class="${c.isPlayer ? 'leaderboard-row-player' : ''}">
                <td class="rank-cell">${i + 1}</td>
                <td class="name-cell"><span class="car-swatch" style="background:${c.color}"></span>${escapeHtml(c.name)}${c.isPlayer ? ' (bạn)' : ''}</td>
                <td class="dim">${c.spec.name}</td>
                <td class="num">${c.bankedCores}</td>
                <td class="num">${c.kills}</td>
                <td class="num">${c.score}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        <div class="end-actions">
          ${
            room === 'client'
              ? `<span class="lobby-wait-pill">${icon('clock')}Chờ chủ phòng bắt đầu ván mới</span>`
              : `<button id="btn-replay" class="btn play-btn">${room ? 'Cả phòng chơi lại' : 'Chơi lại'}</button>`
          }
          <button id="btn-end-menu" class="btn secondary-btn">${room ? 'Về phòng chờ' : 'Chọn xe khác'}</button>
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
      <div class="panel pause-card">
        <div class="pause-title">Đã thoát game</div>
        <div class="dialog-text">
          Đã thoát chế độ toàn màn hình.<br/>
          Bạn có thể vuốt về màn hình chính điện thoại hoặc đóng tab trình duyệt.
        </div>
        <button id="btn-reopen-game" class="btn play-btn pause-btn">Mở lại game</button>
      </div>
    </div>
  `;
  root.querySelector('#btn-reopen-game')?.addEventListener('click', onReopen);
}
