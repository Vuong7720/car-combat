const KEY = 'apex_audio';

/** Sound preferences, remembered between visits. */
export const audioPrefs = { muted: false, music: true };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  audioPrefs.muted = saved.muted === true;
  audioPrefs.music = saved.music !== false;
} catch {
  // Unreadable settings: keep the defaults.
}

export function saveAudioPrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify(audioPrefs));
  } catch {
    // Private browsing: settings last for this visit only.
  }
}
