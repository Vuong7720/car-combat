import type { GraphicsQuality } from '../scene/lighting';
import type { TimeOfDay } from '../race/shaders/mood';
import { audioPrefs } from '../audio/prefs';

/** Line icons drawn on a 24×24 grid. They inherit the text colour and size of their parent. */
const PATHS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 010 6M18 6.5a7.8 7.8 0 010 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  note: '<path d="M9 17.500V5l10-2v12.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>',
  fullscreen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  restart: '<path d="M5 12a7 7 0 107-7H7"/><path d="M10 1.8L6.8 5 10 8.2"/>',
  flag: '<path d="M5 21V4M5 4h14l-3 4.5L19 13H5"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.4-3.4 2.7-5.2 6-5.2s5.600 1.800 6 5.200M16 5.600a3.200 3.200 0 010 5.800M17.500 14.200c2 .7 3.200 2.300 3.500 4.800"/>',
  user: '<circle cx="12" cy="8" r="3.600"/><path d="M5 20c.5-4 3.200-6 7-6s6.500 2 7 6"/>',
  copy: '<path d="M9 8h11v12H9z"/><path d="M15 8V4H4v12h5"/>',
  download: '<path d="M12 4v11M7.500 10.800L12 15.300l4.500-4.500M4.500 20h15"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  target: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  mouse: '<path d="M12 3a5 5 0 015 5v8a5 5 0 01-10 0V8a5 5 0 015-5zM12 7v3.500"/>',
  car: '<path d="M3.500 16v-3.500l2-1L8 7.500h7l3.500 4 2 1V16z"/><circle cx="7.500" cy="16.500" r="1.900"/><circle cx="16.500" cy="16.500" r="1.900"/>',
  exit: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9.500"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>',
  lock: '<path d="M5.5 11h13v9.500h-13zM8 11V8a4 4 0 018 0v3"/>',
  crown: '<path d="M4 18h16M4.500 15L3.500 7l5 3.500L12 5l3.500 5.500 5-3.500-1 8z"/>',
  warning: '<path d="M12 4l9 16H3zM12 10v4.500M12 17.300v.2"/>',
  arrow: '<path d="M4 5l16 7-16 7 4-7z" fill="currentColor" stroke="none"/>',
  steer: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="2.200"/><path d="M3.700 11h6M14.300 11h6M12 14.200v6"/>',
  assist: '<path d="M7 21C7 14 17 13 17 3M12 21v-2M12 15.500v-2M12 10v-2M12 4.500v-1.500"/>',
  left: '<path d="M15 5l-7 7 7 7" stroke-width="2.800"/>',
  right: '<path d="M9 5l7 7-7 7" stroke-width="2.800"/>',
  dawn: '<path d="M3 18.500h18M6.500 18.500a5.500 5.500 0 0111 0M12 3.500V9M9 6l3-2.800L15 6M4 11.500l1.800 1.300M20 11.500l-1.800 1.300"/>',
  day: '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.500V5M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300L7 7M17 17l1.700 1.700M18.700 5.300L17 7M7 17l-1.700 1.700"/>',
  dusk: '<path d="M3 18.500h18M6.500 18.500a5.500 5.500 0 0111 0M12 3.200V9M9 6.200L12 9l3-2.800M4 11.500l1.800 1.300M20 11.500l-1.800 1.300"/>',
  night: '<path d="M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10z"/>',
  camera: '<path d="M3.500 7.500H8l1.500-2.500h5L16 7.500h4.500v11.500h-17z"/><circle cx="12" cy="13" r="3.400"/>',
  eye: '<path d="M2.500 12C5 7.500 8.200 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.700 6.500-9.500 6.500S5 16.500 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>',
  park: '<path d="M8.500 20V4.500h4.800a4.300 4.300 0 010 8.600H8.500" stroke-width="2.600"/>',
  board: '<path d="M2.500 9.500c1.500 2.500 3 3 5 3h9c2 0 3.500-.5 5-3"/><circle cx="7.500" cy="16" r="1.900"/><circle cx="16.500" cy="16" r="1.900"/>',
  jump: '<path d="M5 19.500h14M12 15.500v-11M7 9.500l5-5 5 5"/>',
  orb: '<circle cx="12" cy="12" r="3.600" fill="currentColor"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21"/>',
  drift: '<path d="M4 20c0-6 3-9 8-9h7M15 6.500l4.500 4.500L15 15.500M9 20c0-3 1-4.500 3.500-4.500"/>',
  phone: '<path d="M7 2.500h10v19H7zM10.500 18.500h3"/>',
  crate: '<path d="M4 7.500L12 3l8 4.500v9L12 21l-8-4.500zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
  turbo: '<path d="M4 5l7 7-7 7M12 5l7 7-7 7" stroke-width="2.800"/>',
  triple_turbo: '<path d="M2.500 6l5.500 6-5.500 6M9 6l5.500 6L9 18M15.500 6l5.500 6-5.500 6" stroke-width="2.600"/>',
  shield: '<path d="M12 3l7.500 2.800v5.700c0 4.700-3 8-7.500 9.700-4.500-1.700-7.500-5-7.500-9.700V5.800z"/><path d="M8.500 11.800l2.500 2.500 4.500-4.800"/>',
  star: '<path d="M12 3l2.700 5.900 6.300.8-4.600 4.400 1.200 6.400L12 17.300l-5.600 3.200 1.200-6.400L3 9.700l6.300-.8z"/>',
  rocket: '<path d="M20.500 3.500c-6-.5-10.500 2.500-13 8.500l4.500 4.500c6-2.500 9-7 8.500-13z"/><circle cx="14.700" cy="9.300" r="1.700"/><path d="M8.500 10.500L4.500 11 3 14.500l4-.5M13.500 15.500l-.5 4L9.500 21l.5-4M5.500 16l-2.500 5 5-2.500"/>',
  oil_mine: '<path d="M12 3c3.800 5 6 8 6 11.200A6 6 0 0112 20.500a6 6 0 01-6-6.300C6 11 8.200 8 12 3z"/><path d="M9.200 14.500c.2 1.600 1.200 2.600 2.800 2.800"/>',
  emp: '<path d="M13.500 2.500L5 13.500h6l-1 8 8.500-11.500h-6z"/>',
  apex_strike: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500"/><path d="M12 1.500v5M12 17.500v5M1.500 12h5M17.500 12h5"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): string {
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${PATHS[name]}</svg>`;
}

export const musicButton = (className: string) =>
  `<button type="button" data-music-toggle class="${className}">${musicLabel()}</button>`;
export const musicLabel = () => `${icon('note')}Nhạc: ${audioPrefs.music ? 'Bật' : 'Tắt'}`;
export const muteLabel = (muted: boolean) => `${icon(muted ? 'mute' : 'sound')}Âm thanh: ${muted ? 'Tắt' : 'Bật'}`;
export const qualityLabel = (quality: GraphicsQuality) => `${icon('sliders')}Đồ họa: ${{ ultra: 'Điện ảnh', high: 'Cao', smooth: 'Mượt' }[quality]}`;

/** Player names come from other people over the network, so never trust them as markup. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export const HOURS: [TimeOfDay, string][] = [['dawn', 'Bình minh'], ['day', 'Ban ngày'], ['dusk', 'Hoàng hôn'], ['night', 'Đêm']];

export const hourButtons = (selected?: TimeOfDay) =>
  HOURS.map(([id, name]) => `<button data-hour="${id}" aria-pressed="${id === selected}" title="${name}">${icon(id)}<span>${name}</span></button>`).join('');
