const STEPS = [1, 0.9, 0.8, 0.7, 0.62];
/** Frames slower than this on average mean the 60 FPS target is being missed. */
const SLOW_MS = 18.6;
const FAST_MS = 17.4;
const WINDOW = 45;

/**
 * Trades sharpness for smoothness: when frames keep arriving late the picture is drawn at a slightly
 * lower resolution, and it climbs back once there is headroom. A step up that fails is retried
 * less and less often, so the resolution settles instead of pumping up and down.
 */
export function createResolutionGovernor() {
  let step = 0;
  let last = 0;
  let sum = 0;
  let count = 0;
  let holdUntil = 0;
  let goodSince = 0;
  let retryAfter = 6000;
  let raisedAt = -Infinity;
  // Frame time at full sharpness, to notice when resolution was never the bottleneck
  let fullMs = 0;
  let idle = false;

  const settle = (now: number) => {
    holdUntil = now + 500;
    goodSince = 0;
    sum = count = 0;
  };

  return {
    get scale() {
      return STEPS[step];
    },
    reset() {
      fullMs = 0;
      idle = false;
      retryAfter = 6000;
      // Shader compilation and loading make the first moments of a scene unrepresentative
      settle(performance.now() + 1200);
    },
    /** Call once per drawn frame; true when the scale has changed. */
    frame(now: number): boolean {
      const ms = now - last;
      last = now;
      if (idle || now < holdUntil || ms > 150) return false;
      sum += ms;
      if (++count < WINDOW) return false;
      const mean = sum / count;
      sum = count = 0;

      if (mean > SLOW_MS) {
        goodSince = 0;
        if (step === STEPS.length - 1) {
          if (mean < fullMs * 0.93) return false;
          // Far fewer pixels and no faster (a 30 Hz power saver, a busy CPU): take the sharpness back
          idle = true;
          step = 0;
          return true;
        }
        if (step === 0) fullMs = mean;
        if (now - raisedAt < 5000) retryAfter = Math.min(retryAfter * 2, 120000);
        step++;
        settle(now);
        return true;
      }
      if (mean > FAST_MS || step === 0) {
        goodSince = 0;
        return false;
      }
      goodSince ||= now;
      if (now - goodSince < retryAfter) return false;
      step--;
      raisedAt = now;
      settle(now);
      return true;
    },
  };
}
