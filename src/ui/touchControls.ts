export interface TouchInputState {
  moveX: number;
  moveZ: number;
  nitro: boolean;
  joystickActive: boolean;
}

export interface TouchControlsController {
  getInput: () => TouchInputState;
  updateNitroVisual: (nitroPct: number, active: boolean, onOverdrive: boolean) => void;
  destroy: () => void;
}

const MAX_JOY_RADIUS = 54;
const DEADZONE = 0.08;
const RING_CIRCUMFERENCE = 2 * Math.PI * 38; // r = 38 in 88x88 viewBox

export function createTouchControls(container: HTMLElement): TouchControlsController {
  const layer = document.createElement('div');
  layer.className = 'touch-controls-layer';
  layer.innerHTML = `
    <div id="touch-zone-left" class="touch-zone-left pointer-auto">
      <div id="joy-base" class="joy-base idle">
        <div id="joy-knob" class="joy-knob"></div>
      </div>
    </div>

    <div id="touch-nitro-btn" class="touch-nitro-btn pointer-auto" role="button" aria-label="Nitro">
      <svg class="nitro-ring-svg" viewBox="0 0 88 88">
        <circle class="nitro-ring-bg" cx="44" cy="44" r="38" />
        <circle
          id="nitro-ring-fg"
          class="nitro-ring-fg"
          cx="44"
          cy="44"
          r="38"
          stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(1)}"
          stroke-dashoffset="0"
        />
      </svg>
      <div class="nitro-btn-inner">
        <div class="nitro-btn-title">NITRO</div>
        <div id="nitro-btn-pct" class="nitro-btn-pct">100%</div>
      </div>
    </div>
  `;

  container.appendChild(layer);

  const leftZone = layer.querySelector('#touch-zone-left') as HTMLElement;
  const joyBase = layer.querySelector('#joy-base') as HTMLElement;
  const joyKnob = layer.querySelector('#joy-knob') as HTMLElement;
  const nitroBtn = layer.querySelector('#touch-nitro-btn') as HTMLElement;
  const nitroRingFg = layer.querySelector('#nitro-ring-fg') as SVGCircleElement;
  const nitroPctEl = layer.querySelector('#nitro-btn-pct') as HTMLElement;

  let joyPointerId: number | null = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let moveX = 0;
  let moveZ = 0;

  let nitroPointerId: number | null = null;
  let nitroPressed = false;

  const resetJoystick = () => {
    joyPointerId = null;
    moveX = 0;
    moveZ = 0;
    joyBase.classList.add('idle');
    joyBase.style.left = '';
    joyBase.style.top = '';
    joyKnob.style.transform = 'translate(-50%, -50%)';
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const dx = clientX - joyOriginX;
    const dy = clientY - joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, MAX_JOY_RADIUS);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clampedDist;
    const ky = Math.sin(angle) * clampedDist;

    joyKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    const norm = clampedDist / MAX_JOY_RADIUS;
    if (norm < DEADZONE) {
      moveX = 0;
      moveZ = 0;
    } else {
      const scaled = (norm - DEADZONE) / (1 - DEADZONE);
      moveX = Math.cos(angle) * scaled;
      moveZ = Math.sin(angle) * scaled;
    }
  };

  const onLeftDown = (e: PointerEvent) => {
    if (joyPointerId !== null) return;
    e.preventDefault();
    joyPointerId = e.pointerId;
    leftZone.setPointerCapture(e.pointerId);

    const rect = leftZone.getBoundingClientRect();
    const localX = Math.max(66, Math.min(rect.width - 66, e.clientX - rect.left));
    const localY = Math.max(66, Math.min(rect.height - 66, e.clientY - rect.top));
    joyOriginX = rect.left + localX;
    joyOriginY = rect.top + localY;

    joyBase.classList.remove('idle');
    joyBase.style.left = `${localX}px`;
    joyBase.style.top = `${localY}px`;
    updateJoystick(e.clientX, e.clientY);
  };

  const onLeftMove = (e: PointerEvent) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoystick(e.clientX, e.clientY);
  };

  const onLeftUp = (e: PointerEvent) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    resetJoystick();
  };

  const onNitroDown = (e: PointerEvent) => {
    if (nitroPointerId !== null) return;
    e.preventDefault();
    nitroPointerId = e.pointerId;
    nitroBtn.setPointerCapture(e.pointerId);
    nitroPressed = true;
    nitroBtn.classList.add('pressed');
  };

  const onNitroUp = (e: PointerEvent) => {
    if (e.pointerId !== nitroPointerId) return;
    e.preventDefault();
    nitroPointerId = null;
    nitroPressed = false;
    nitroBtn.classList.remove('pressed');
  };

  leftZone.addEventListener('pointerdown', onLeftDown);
  leftZone.addEventListener('pointermove', onLeftMove);
  leftZone.addEventListener('pointerup', onLeftUp);
  leftZone.addEventListener('pointercancel', onLeftUp);

  nitroBtn.addEventListener('pointerdown', onNitroDown);
  nitroBtn.addEventListener('pointerup', onNitroUp);
  nitroBtn.addEventListener('pointercancel', onNitroUp);

  const updateNitroVisual = (nitroPct: number, active: boolean, onOverdrive: boolean) => {
    const clamped = Math.max(0, Math.min(100, nitroPct));
    const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
    nitroRingFg.style.strokeDashoffset = offset.toFixed(1);
    nitroPctEl.textContent = `${Math.round(clamped)}%`;
    nitroBtn.classList.toggle('active', active);
    nitroBtn.classList.toggle('overdrive', onOverdrive);
    nitroBtn.classList.toggle('depleted', clamped < 5);
  };

  const destroy = () => {
    leftZone.removeEventListener('pointerdown', onLeftDown);
    leftZone.removeEventListener('pointermove', onLeftMove);
    leftZone.removeEventListener('pointerup', onLeftUp);
    leftZone.removeEventListener('pointercancel', onLeftUp);
    nitroBtn.removeEventListener('pointerdown', onNitroDown);
    nitroBtn.removeEventListener('pointerup', onNitroUp);
    nitroBtn.removeEventListener('pointercancel', onNitroUp);
    layer.remove();
  };

  return {
    getInput: () => ({
      moveX,
      moveZ,
      nitro: nitroPressed,
      joystickActive: joyPointerId !== null,
    }),
    updateNitroVisual,
    destroy,
  };
}
