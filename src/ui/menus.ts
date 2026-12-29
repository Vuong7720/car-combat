import { CAR_SPECS, CarTypeId } from '../config/constants';
import { CarEntity } from '../game/types';
import { isTouchDevice } from '../utils/mobile';
import { isStandalonePWA, triggerPWAInstall } from '../utils/pwa';

function renderPips(val: number): string {
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="stat-pip ${i <= val ? 'filled' : ''}"></span>`;
  }
  return html;
}

export function renderStartMenu(
  root: HTMLElement,
  selectedCar: CarTypeId,
  onSelectCar: (id: CarTypeId) => void,
  onStartMatch: () => void,
  onExitGame: () => void
) {
  const carIds: CarTypeId[] = ['buggy', 'tank', 'monster', 'rc'];
  const spec = CAR_SPECS[selectedCar];
  const touch = isTouchDevice();
  const showInstallBtn = !isStandalonePWA();
  const controlsHint = touch
    ? `<b>Kéo nửa trái</b>: Lái 360° & Drift nạp Nitro &nbsp;•&nbsp; <b>Giữ nút phải</b>: Nitro Lao Đâm<br/>
       <span style="color:#00f5d4;">Ăn <b>Lõi (+12% DMG, -5% Tốc độ)</b> → Chạy về <b>Trạm Thu Hồi Tây/Đông</b> nộp điểm!</span>`
    : `<b>WASD</b>: Lái & Drift nạp Nitro &nbsp;•&nbsp; <b>Space</b>: Nitro Lao Đâm (tăng húc, khóa súng)<br/>
       <span style="color:#00f5d4;">Hạ địch/Ăn thùng nhận <b>Lõi (+12% DMG, -5% Tốc độ)</b> → Chạy về <b>Trạm Thu Hồi Tây/Đông</b> nộp chốt điểm!</span>`;

  root.innerHTML = `
    <div class="menu-overlay">
      <div class="menu-header">
        <div>
          <div class="game-title">APEX BOUNTY CIRCUIT</div>
          <div class="game-subtitle">Đấu Trường Săn Lõi Năng Lượng • Đường Nhựa Overdrive & Trạm Thu Hồi</div>
        </div>
        <div class="menu-header-right pointer-auto">
          <div class="menu-top-actions">
            ${
              showInstallBtn
                ? `<button id="btn-install-app" class="chibi-btn install-app-btn">📲 TẢI APP</button>`
                : ''
            }
            <button id="btn-menu-exit" class="chibi-btn exit-btn menu-exit-btn">✕ THOÁT</button>
          </div>
          <div class="chibi-panel menu-controls-hint" style="padding: 10px 16px; font-size: 0.8rem; color: #cbd5e1; max-width: 520px; line-height: 1.45;">
            ${controlsHint}
          </div>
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
              return `
                <div class="car-card ${id === selectedCar ? 'selected' : ''}" data-car="${id}">
                  <div class="car-card-title" style="color: ${c.defaultColor}">${c.name}</div>
                  <div class="car-card-sub">${c.subtitle}</div>
                  <div class="stat-row"><span>Máu</span><div class="stat-pips">${renderPips(c.statBars.hp)}</div></div>
                  <div class="stat-row"><span>Tốc độ</span><div class="stat-pips">${renderPips(c.statBars.speed)}</div></div>
                  <div class="stat-row"><span>Hỏa lực</span><div class="stat-pips">${renderPips(c.statBars.power)}</div></div>
                  <div class="stat-row"><span>Đầm nặng</span><div class="stat-pips">${renderPips(c.statBars.weight)}</div></div>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="play-cta-box pointer-auto">
          <div class="chibi-panel selected-weapon-info">
            <div style="font-family: Fredoka, sans-serif; font-size: 1rem; color: #ffe066;">
              Vũ khí: ${spec.weaponName}
            </div>
            <div style="font-size: 0.8rem; color: #cbd5e1; margin-top: 4px; line-height: 1.35;">
              ${spec.role}<br/>
              <span style="color: #8be9fd;">${spec.weaponDesc}</span>
            </div>
          </div>
          <button id="btn-play" class="chibi-btn play-btn">VÀO TRẬN</button>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll<HTMLElement>('.car-card').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.car as CarTypeId;
      onSelectCar(id);
    });
  });

  root.querySelector('#btn-play')?.addEventListener('click', onStartMatch);
  root.querySelector('#btn-menu-exit')?.addEventListener('click', onExitGame);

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
      installBody.innerHTML = `
        <p>1. Bấm biểu tượng <b>Chia sẻ (⬆️)</b> ở thanh dưới trình duyệt Safari.</p>
        <p>2. Cuộn xuống chọn <b>"Thêm vào MH chính" (Add to Home Screen)</b> → bấm <b>Thêm</b>.</p>
        <p style="color:#00f5d4;">Sau đó mở game trực tiếp từ màn hình chính toàn màn hình!</p>
      `;
      installModal.style.display = 'flex';
    } else if (result === 'manual_other' && installModal && installBody) {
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
