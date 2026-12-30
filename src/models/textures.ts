import * as THREE from 'three';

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
  ctx.font = '700 65px "Barlow Condensed", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberStr, size / 2, size / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHazardStripeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b1c1f';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#c58a2c';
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
  ctx.fillStyle = '#4a4c51';
  ctx.fillRect(28, 28, size - 56, size - 56);
  ctx.strokeStyle = '#131416';
  ctx.lineWidth = 7;
  for (let i = 40; i < size - 32; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 32);
    ctx.lineTo(i, size - 32);
    ctx.stroke();
  }

  // Scuffs and dirt
  for (let k = 0; k < 900; k++) {
    ctx.fillStyle = Math.random() > 0.4 ? 'rgba(58,40,26,0.22)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 9, 1 + Math.random() * 3);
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
  const w = 1024;
  const h = 320;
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
    const banner = statusBanner || (urgent ? 'Sắp hết giờ!' : 'Apex Bounty Arena');
    const key = `${timeStr}|${leaderName}|${leaderScore}|${urgent}|${banner}`;
    if (key === lastKey) return;
    lastKey = key;

    const face = '"Barlow Condensed", "Segoe UI", sans-serif';
    ctx.fillStyle = '#0b0c0f';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = urgent ? '#b93527' : '#ffb238';
    ctx.fillRect(0, 0, w, 74);
    ctx.fillStyle = urgent ? '#ffffff' : '#1d1404';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `italic 700 46px ${face}`;
    ctx.fillText(banner, 34, 40, w - 68);

    ctx.fillStyle = '#f4f1ea';
    ctx.font = `italic 700 190px ${face}`;
    ctx.fillText(timeStr, 34, 204);

    ctx.fillStyle = '#a9acb4';
    ctx.font = `600 40px ${face}`;
    ctx.fillText('Dẫn đầu', 510, 138);
    ctx.fillStyle = '#f4f1ea';
    ctx.font = `700 66px ${face}`;
    ctx.fillText(leaderName, 510, 194, 480);
    ctx.fillStyle = '#ffb238';
    ctx.fillText(`${leaderScore} điểm`, 510, 264);

    // LED pixel grid
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);

    texture.needsUpdate = true;
  };

  update('03:00', 'Chưa có', 0, false);

  return { texture, update };
}
