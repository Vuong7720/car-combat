import * as THREE from 'three';

export function createGrassPitchTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // 1. Outer High-Speed Carbon-Asphalt Racing Ring (Rocket League / eSports Colosseum feel)
  ctx.fillStyle = '#1e2433';
  ctx.fillRect(0, 0, w, h);

  // Fine asphalt grain
  for (let i = 0; i < 32000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Glowing cyan/amber outer track racing lane dashes
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 6;
  ctx.setLineDash([42, 34]);
  ctx.strokeRect(110, 110, w - 220, h - 220);
  ctx.setLineDash([]);

  // 2. Inner Pro Stadium Emerald Turf Field
  const mx = 220;
  const my = 220;
  const fw = w - mx * 2;
  const fh = h - my * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mx, my, fw, fh, 140);
  ctx.clip();

  const stripeCount = 16;
  const stripeW = fw / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#185c2d' : '#1f7038';
    ctx.fillRect(mx + i * stripeW, my, stripeW + 1, fh);
  }

  // Subtle cross mowing bands
  ctx.fillStyle = 'rgba(0, 14, 5, 0.08)';
  const rowH = fh / 12;
  for (let j = 0; j < 12; j += 2) {
    ctx.fillRect(mx, my + j * rowH, fw, rowH);
  }

  // Micro grass blade texture
  for (let i = 0; i < 36000; i++) {
    const x = mx + Math.random() * fw;
    const y = my + Math.random() * fh;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(4,24,10,0.14)';
    ctx.fillRect(x, y, 2, 5);
  }
  ctx.restore();

  // Crisp metallic border separating asphalt ring & inner emerald pitch
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(mx, my, fw, fh, 140);
  ctx.stroke();

  // Crisp stadium field lines
  ctx.strokeStyle = 'rgba(226, 242, 234, 0.72)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(w / 2, my + 12);
  ctx.lineTo(w / 2, my + fh - 12);
  ctx.stroke();

  // Outer center circle
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 220, 0, Math.PI * 2);
  ctx.stroke();

  // Inner Powerup Gold Ring
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 110, 0, Math.PI * 2);
  ctx.stroke();

  // Penalty zones
  ctx.strokeStyle = 'rgba(226, 242, 234, 0.65)';
  ctx.lineWidth = 8;
  ctx.strokeRect(mx + 14, h / 2 - 340, 260, 680);
  ctx.strokeRect(mx + fw - 274, h / 2 - 340, 260, 680);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createCarDecalTexture(
  numberStr: string,
  baseColor: string,
  accentColor: string
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Twin racing stripes
  ctx.fillStyle = accentColor;
  ctx.fillRect(size * 0.37, 0, size * 0.1, size);
  ctx.fillRect(size * 0.53, 0, size * 0.1, size);

  // White circle badge
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 58, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#182038';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Bold number
  ctx.fillStyle = '#182038';
  ctx.font = '900 58px Fredoka, Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberStr, size / 2, size / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBumperStripeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Diagonal red/white racing barrier stripes (chunky & clean, 3-4x wider)
  ctx.fillStyle = '#e63946';
  const step = 128;
  for (let x = -h; x < w + h; x += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + step, 0);
    ctx.lineTo(x + step - h * 0.5, h);
    ctx.lineTo(x - h * 0.5, h);
    ctx.closePath();
    ctx.fill();
  }

  // Top & bottom trim
  ctx.fillStyle = '#1d2742';
  ctx.fillRect(0, 0, w, 18);
  ctx.fillRect(0, h - 18, w, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

export function createHazardStripeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#f59e0b';
  const step = 32;
  for (let x = -size; x < size * 2; x += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + step, 0);
    ctx.lineTo(x + step - size, size);
    ctx.lineTo(x - size, size);
    ctx.closePath();
    ctx.fill();
  }

  // Inner metallic grate
  ctx.fillStyle = '#283548';
  ctx.fillRect(28, 28, size - 56, size - 56);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  for (let i = 48; i < size - 40; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 32);
    ctx.lineTo(i, size - 32);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSweeperStripeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#ef4444';
  const step = 64;
  for (let x = -h; x < w + h; x += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + step, 0);
    ctx.lineTo(x + step - h * 0.6, h);
    ctx.lineTo(x - h * 0.6, h);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

export function createBlobShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(3, 8, 16, 0.88)');
  grad.addColorStop(0.45, 'rgba(4, 10, 20, 0.62)');
  grad.addColorStop(0.75, 'rgba(6, 14, 24, 0.24)');
  grad.addColorStop(1, 'rgba(6, 14, 24, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.7)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return new THREE.CanvasTexture(canvas);
}

export interface LEDBoardController {
  texture: THREE.CanvasTexture;
  update: (
    timeStr: string,
    leaderName: string,
    leaderScore: number,
    urgent: boolean,
    statusBanner?: string
  ) => void;
}

export function createLEDBoardTexture(): LEDBoardController {
  const w = 512;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastKey = '';

  const update = (
    timeStr: string,
    leaderName: string,
    leaderScore: number,
    urgent: boolean,
    statusBanner?: string
  ) => {
    const banner = statusBanner || (urgent ? 'SUDDEN DEATH — VÒNG BO THU HẸP!' : 'APEX BOUNTY CIRCUIT LIVE');
    const key = `${timeStr}|${leaderName}|${leaderScore}|${urgent}|${banner}`;
    if (key === lastKey) return;
    lastKey = key;

    // Dark LED screen background
    ctx.fillStyle = '#0c1224';
    ctx.fillRect(0, 0, w, h);

    // Subtle LED grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // Border glow
    ctx.strokeStyle = urgent ? '#ff3b5c' : '#00f5d4';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Top banner
    ctx.fillStyle = urgent ? '#ff3b5c' : '#ffe066';
    ctx.font = '800 20px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(banner, w / 2, 36);

    // Timer
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px Fredoka, Nunito, sans-serif';
    ctx.fillText(timeStr, 128, 112);

    // Leader
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8be9fd';
    ctx.font = '800 19px Nunito, sans-serif';
    ctx.fillText('DẪN ĐẦU:', 242, 82);

    ctx.fillStyle = '#ffe066';
    ctx.font = '900 26px Fredoka, Nunito, sans-serif';
    ctx.fillText(`${leaderName} (${leaderScore})`, 242, 118);

    texture.needsUpdate = true;
  };

  update('03:00', 'SẴN SÀNG', 0, false);

  return { texture, update };
}
