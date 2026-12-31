import { icon } from './icons';

export type SteerMode = 'slide' | 'buttons';

const KEY = 'apex_touch_settings';

/** Phone steering preferences, remembered between visits. */
export const touchSettings: { steer: SteerMode; assist: boolean } = { steer: 'slide', assist: true };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  if (saved.steer === 'buttons') touchSettings.steer = 'buttons';
  if (saved.assist === false) touchSettings.assist = false;
} catch {
  // Unreadable settings: keep the defaults.
}

const steerLabel = () => `${icon('steer')}Lái: ${touchSettings.steer === 'slide' ? 'Vuốt' : '2 nút'}`;
const assistLabel = () => `${icon('assist')}Hỗ trợ lái: ${touchSettings.assist ? 'Bật' : 'Tắt'}`;

export const touchSettingButtons = (className: string) => `
  <button type="button" data-touch-setting="steer" class="${className}">${steerLabel()}</button>
  <button type="button" data-touch-setting="assist" class="${className}">${assistLabel()}</button>
`;

export function bindTouchSettings(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>('[data-touch-setting]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isSteer = btn.dataset.touchSetting === 'steer';
      if (isSteer) touchSettings.steer = touchSettings.steer === 'slide' ? 'buttons' : 'slide';
      else touchSettings.assist = !touchSettings.assist;
      btn.innerHTML = isSteer ? steerLabel() : assistLabel();
      try {
        localStorage.setItem(KEY, JSON.stringify(touchSettings));
      } catch {
        // Private browsing: the choice lasts for this visit only.
      }
      window.dispatchEvent(new Event('touchsettings'));
    });
  });
}
