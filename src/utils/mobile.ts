export function isTouchDevice(): boolean {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

export function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

export function syncMobileBodyClasses(): { isTouch: boolean; portrait: boolean } {
  const isTouch = isTouchDevice();
  const portrait = isPortrait();
  document.body.classList.toggle('is-touch', isTouch);
  document.body.classList.toggle('is-portrait', isTouch && portrait);
  return { isTouch, portrait };
}

export function lockLandscapeOnly(): void {
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  if (orientation && typeof orientation.lock === 'function') {
    orientation.lock('landscape').catch(() => {});
  }
}

export function requestFullscreenAndLandscape(): void {
  const docEl = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  if (!document.fullscreenElement) {
    if (docEl.requestFullscreen) {
      docEl.requestFullscreen().catch(() => {});
    } else if (docEl.webkitRequestFullscreen) {
      try {
        docEl.webkitRequestFullscreen();
      } catch {
        // Ignore Safari fullscreen restriction
      }
    }
  }

  lockLandscapeOnly();
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else {
    requestFullscreenAndLandscape();
  }
}

export function exitFullscreenAndUnlock(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }
  const orientation = screen.orientation as ScreenOrientation & {
    unlock?: () => void;
  };
  if (orientation && typeof orientation.unlock === 'function') {
    try {
      orientation.unlock();
    } catch {
      // Ignore unsupported browsers
    }
  }
}

export function vibrate(pattern: number | number[]): void {
  if (!isTouchDevice()) return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported browsers
  }
}
