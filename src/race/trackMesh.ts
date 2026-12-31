import * as THREE from 'three';
import { mergeStatic } from '../utils/mergeStatic';
import { RACE_TRACKS } from './raceConstants';
import { RaceTrackSpline } from './trackSpline';
import { createBoostPadMaterial } from './shaders/trackFxShader';

export interface RaceTrackVisuals {
  group: THREE.Group;
  boostMat: THREE.ShaderMaterial;
  setStartLights: (litCount: number, isGo: boolean) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Deep realistic dark tarmac
  ctx.fillStyle = '#1f2532';
  ctx.fillRect(0, 0, 1024, 1024);

  // Fine mineral asphalt speckle
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const v = 22 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 9})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle racing groove tire wear strips
  const drawGroove = (cx: number) => {
    const g = ctx.createLinearGradient(cx - 95, 0, cx + 95, 0);
    g.addColorStop(0, 'rgba(8, 10, 15, 0)');
    g.addColorStop(0.5, 'rgba(8, 10, 15, 0.34)');
    g.addColorStop(1, 'rgba(8, 10, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 95, 0, 190, 1024);
  };
  drawGroove(300);
  drawGroove(724);

  // Crisp bright white edge lines
  ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.fillRect(28, 0, 22, 1024);
  ctx.fillRect(974, 0, 22, 1024);

  // Secondary subtle lane dividers
  ctx.fillStyle = 'rgba(248, 250, 252, 0.28)';
  for (let y = 32; y < 1024; y += 256) {
    ctx.fillRect(340, y, 10, 110);
    ctx.fillRect(674, y, 10, 110);
  }

  // Bold warm amber dashed centerline
  ctx.fillStyle = 'rgba(255, 209, 102, 0.88)';
  for (let y = 24; y < 1024; y += 192) {
    ctx.fillRect(500, y, 24, 96);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Roughness (green) for wet asphalt: broad damp patches, darker = shinier. Tiles in both directions. */
function createWetRoughnessTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(150,150,150)';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 26 + Math.random() * 74;
    const wet = Math.random() < 0.6;
    // Repeat across the borders so the texture tiles without seams
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, wet ? 'rgba(52,52,52,0.62)' : 'rgba(205,205,205,0.5)');
        g.addColorStop(1, wet ? 'rgba(52,52,52,0)' : 'rgba(205,205,205,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  for (let i = 0; i < 9000; i++) {
    const v = 90 + Math.floor(Math.random() * 120);
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Tunnel lining: concrete panels with a continuous light strip on each side. */
function createTunnelTextures(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const make = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    draw(canvas.getContext('2d')!);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };
  const strips = [0.2, 0.8];
  return {
    map: make((ctx) => {
      ctx.fillStyle = '#6c7078';
      ctx.fillRect(0, 0, 1024, 256);
      for (let i = 0; i < 5000; i++) {
        ctx.fillStyle = Math.random() < 0.5 ? 'rgba(30,32,38,0.14)' : 'rgba(190,190,190,0.08)';
        ctx.fillRect(Math.random() * 1024, Math.random() * 256, 4, 3);
      }
      ctx.fillStyle = 'rgba(18,20,26,0.85)';
      for (let x = 0; x < 1024; x += 128) ctx.fillRect(x, 0, 4, 256);
      ctx.fillRect(0, 0, 1024, 5);
    }),
    glow: make((ctx) => {
      ctx.fillStyle = '#17120e';
      ctx.fillRect(0, 0, 1024, 256);
      for (const u of strips) {
        const g = ctx.createLinearGradient(1024 * u - 170, 0, 1024 * u + 170, 0);
        g.addColorStop(0, 'rgba(255,160,80,0)');
        g.addColorStop(0.5, 'rgba(255,170,95,0.42)');
        g.addColorStop(1, 'rgba(255,160,80,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 1024, 256);
        ctx.fillStyle = '#ffe2b8';
        ctx.fillRect(1024 * u - 7, 18, 14, 220);
      }
    }),
  };
}

/** Ragged snow edge: solid at u = 0, broken up towards u = 1. Tiles along v. */
function createSnowEdgeTexture(): THREE.CanvasTexture {
  const [w, h] = [128, 512];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const wave = (y: number) =>
    0.44 + 0.13 * Math.sin((y / h) * Math.PI * 4) + 0.09 * Math.sin((y / h) * Math.PI * 10 + 1) + 0.06 * Math.sin((y / h) * Math.PI * 26 + 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = (wave(y) - x / w) * 5 + (Math.random() - 0.5) * 0.9;
      const i = (y * w + x) * 4;
      const v = 232 + Math.random() * 18;
      img.data[i] = v - 6;
      img.data[i + 1] = v - 2;
      img.data[i + 2] = v + 5;
      img.data[i + 3] = Math.max(0, Math.min(1, edge)) * 240;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createKerbTexture(isCyber: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = 4;
  const h = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = isCyber
      ? i % 2 === 0 ? '#a3282c' : '#c9ccd2'
      : i % 2 === 0 ? '#b5352c' : '#ddd8ce';
    ctx.fillRect(0, i * h, 64, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBarrierTexture(isCyber: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isCyber ? '#4a515e' : '#b9b5ad';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = isCyber ? '#272c36' : '#77736c';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 56, 256, 16);
  ctx.fillRect(0, 114, 256, 14);

  for (let x = 0; x < 256; x += 64) {
    ctx.fillStyle = isCyber
      ? (x / 64) % 2 === 0 ? '#565e6c' : '#4f5764'
      : (x / 64) % 2 === 0 ? '#c9c5bc' : '#c1bdb4';
    ctx.fillRect(x, 22, 64, 28);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = 256 / cols;
  const ch = 64 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0f172a';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#17181c';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#ece7dc';
  ctx.lineWidth = 24;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(40, 22);
  ctx.lineTo(88, 64);
  ctx.lineTo(40, 106);
  ctx.stroke();

  ctx.strokeStyle = '#8f8b83';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerTexture(title: string, isCyber: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, isCyber ? '#09071a' : '#16324a');
  grad.addColorStop(0.5, isCyber ? '#1b2233' : '#21506b');
  grad.addColorStop(1, isCyber ? '#09071a' : '#16324a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 160);

  ctx.fillStyle = '#ffb46a';
  ctx.fillRect(0, 0, 1024, 5);

  ctx.font = '700 66px "Segoe UI", Roboto, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f1ea';
  // Letters only, no emoji
  ctx.fillText(title.replace(/[^\w ]/g, '').trim(), 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a closed upward-facing ribbon along the track spline.
 * Winding order: (a, b, c) and (b, d, c) -> (right x tangent) = +up (verified right-handed).
 */
function buildRibbonGeometry(
  track: RaceTrackSpline,
  leftOffsetFn: (hw: number) => number,
  rightOffsetFn: (hw: number) => number,
  yOffsetLeft: number,
  yOffsetRight: number,
  uvRepeatPerMeter: number
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;
    const vCoord = dist * uvRepeatPerMeter;

    const lOff = leftOffsetFn(s.halfWidth);
    const rOff = rightOffsetFn(s.halfWidth);

    const lx = s.pos.x + s.right.x * lOff + s.up.x * yOffsetLeft;
    const ly = s.pos.y + s.right.y * lOff + s.up.y * yOffsetLeft;
    const lz = s.pos.z + s.right.z * lOff + s.up.z * yOffsetLeft;

    const rx = s.pos.x + s.right.x * rOff + s.up.x * yOffsetRight;
    const ry = s.pos.y + s.right.y * rOff + s.up.y * yOffsetRight;
    const rz = s.pos.z + s.right.z * rOff + s.up.z * yOffsetRight;

    positions.push(lx, ly, lz, rx, ry, rz);
    normals.push(s.up.x, s.up.y, s.up.z, s.up.x, s.up.y, s.up.z);
    uvs.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // Correct upward-facing CCW winding
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a solid 3D guardrail barrier wall (inner face, top cap, outer face) along one side of the track.
 */
function build3DBarrierWall(
  track: RaceTrackSpline,
  side: -1 | 1,
  wallHeight: number,
  wallThickness: number
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushStrip = (
    p0Fn: (s: typeof samples[0]) => THREE.Vector3,
    p1Fn: (s: typeof samples[0]) => THREE.Vector3,
    flipWinding: boolean,
    uScale: number
  ) => {
    const base = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const dist = i === n ? track.totalLength : s.distance;
      const p0 = p0Fn(s);
      const p1 = p1Fn(s);
      positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      uvs.push(dist * uScale, 0, dist * uScale, 1);
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (flipWinding) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  };

  const innerOffset = (hw: number) => side * (hw + 1.55);
  const outerOffset = (hw: number) => side * (hw + 1.55 + wallThickness);

  const pt = (s: typeof samples[0], lat: number, yOff: number) =>
    new THREE.Vector3(
      s.pos.x + s.right.x * lat + s.up.x * yOff,
      s.pos.y + s.right.y * lat + s.up.y * yOff,
      s.pos.z + s.right.z * lat + s.up.z * yOff
    );

  // Inner face (facing racers!)
  pushStrip(
    (s) => pt(s, innerOffset(s.halfWidth), 0.1),
    (s) => pt(s, innerOffset(s.halfWidth), wallHeight),
    side === 1,
    0.12
  );
  // Outer face
  pushStrip(
    (s) => pt(s, outerOffset(s.halfWidth), 0.1),
    (s) => pt(s, outerOffset(s.halfWidth), wallHeight),
    side === -1,
    0.12
  );
  // Top cap
  pushStrip(
    (s) => pt(s, innerOffset(s.halfWidth), wallHeight),
    (s) => pt(s, outerOffset(s.halfWidth), wallHeight),
    side === -1,
    0.12
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a solid concrete roadbed deck skirt under the track.
 */
function buildTrackSkirt(track: RaceTrackSpline): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];
  const depth = 3.2;

  for (const side of [-1, 1]) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const edge = side * (s.halfWidth + 2.05);
      const tx = s.pos.x + s.right.x * edge;
      const ty = s.pos.y + s.right.y * edge;
      const tz = s.pos.z + s.right.z * edge;

      positions.push(tx, ty + 0.18, tz);
      positions.push(tx, ty - depth, tz);
    }
    for (let i = 0; i < n; i++) {
      const a = baseVertex + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (side === -1) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a continuous arched limestone tunnel vault enclosing the tunnel zone.
 */
function buildContinuousTunnelVault(track: RaceTrackSpline): THREE.BufferGeometry | null {
  const tunnelSamples = track.samples.filter((s) => s.zone === 'tunnel');
  if (tunnelSamples.length < 4) return null;

  const arcSegs = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < tunnelSamples.length; i++) {
    const s = tunnelSamples[i];
    const radius = s.halfWidth + 3.2;
    for (let a = 0; a <= arcSegs; a++) {
      const theta = (a / arcSegs) * Math.PI; // 0 (right) -> PI (left)
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const px = s.pos.x + s.right.x * (cosT * radius) + s.up.x * (sinT * radius * 0.85 - 0.5);
      const py = s.pos.y + s.right.y * (cosT * radius) + s.up.y * (sinT * radius * 0.85 - 0.5);
      const pz = s.pos.z + s.right.z * (cosT * radius) + s.up.z * (sinT * radius * 0.85 - 0.5);
      positions.push(px, py, pz);
      uvs.push(a / arcSegs, i * 0.25);
    }
  }

  const stride = arcSegs + 1;
  for (let i = 0; i < tunnelSamples.length - 1; i++) {
    for (let a = 0; a < arcSegs; a++) {
      const p0 = i * stride + a;
      const p1 = p0 + 1;
      const p2 = p0 + stride;
      const p3 = p2 + 1;
      indices.push(p0, p2, p1, p1, p2, p3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createRaceTrackVisuals(track: RaceTrackSpline): RaceTrackVisuals {
  const group = new THREE.Group();
  const isCyber = track.trackId === 'neon_canyon';
  const isSnow = track.trackId === 'frost_peak';
  const trackMeta = RACE_TRACKS[track.trackId];
  const boostMat = createBoostPadMaterial();

  // 1. Main Asphalt Road Surface (Verified upward-facing normals!)
  const asphaltTex = createAsphaltTexture();
  const roadGeo = buildRibbonGeometry(
    track,
    (hw) => -hw,
    (hw) => hw,
    0.02,
    0.02,
    0.042
  );
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    // Sun-bleached by day, near black and damp at night
    color: isCyber ? '#ffffff' : isSnow ? new THREE.Color(2.75, 2.45, 2.05) : new THREE.Color(3.5, 2.9, 2.35),
    roughnessMap: isCyber ? createWetRoughnessTexture() : null,
    roughness: isCyber ? 0.9 : 0.74,
    metalness: 0,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  if (isSnow) {
    // Windblown snow creeping in from both edges
    const snowTex = createSnowEdgeTexture();
    const snowMat = new THREE.MeshStandardMaterial({
      map: snowTex, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2,
    });
    for (const side of [-1, 1]) {
      const wide = 4.2;
      const strip = buildRibbonGeometry(
        track,
        (hw) => (side < 0 ? -hw : hw - wide),
        (hw) => (side < 0 ? -hw + wide : hw),
        0.035,
        0.035,
        0.03
      );
      if (side > 0) {
        const uv = strip.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      }
      const mesh = new THREE.Mesh(strip, snowMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // 2. Bold 3D Kerbs on both sides
  const kerbTex = createKerbTexture(isCyber);
  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    roughness: 0.52,
    metalness: 0.08,
  });
  const leftKerbGeo = buildRibbonGeometry(
    track,
    (hw) => -(hw + 1.55),
    (hw) => -hw,
    0.18,
    0.03,
    0.11
  );
  const rightKerbGeo = buildRibbonGeometry(
    track,
    (hw) => hw,
    (hw) => hw + 1.55,
    0.03,
    0.18,
    0.11
  );
  const leftKerb = new THREE.Mesh(leftKerbGeo, kerbMat);
  const rightKerb = new THREE.Mesh(rightKerbGeo, kerbMat);
  leftKerb.receiveShadow = true;
  rightKerb.receiveShadow = true;
  group.add(leftKerb, rightKerb);

  // 3. Solid 3D Guardrail Barrier Walls along 100% of track perimeter!
  const barrierTex = createBarrierTexture(isCyber);
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierTex,
    roughness: 0.44,
    metalness: 0.48,
  });
  const leftBarrier = new THREE.Mesh(build3DBarrierWall(track, -1, 1.32, 0.48), barrierMat);
  const rightBarrier = new THREE.Mesh(build3DBarrierWall(track, 1, 1.32, 0.48), barrierMat);
  leftBarrier.receiveShadow = true;
  rightBarrier.receiveShadow = true;
  group.add(leftBarrier, rightBarrier);
  if (isCyber) {
    // One slim light line along each barrier reads as a guide rail at speed
    const railMat = new THREE.MeshBasicMaterial({ color: '#ffb46a', side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const rail = buildRibbonGeometry(track, (hw) => side * (hw + 1.5), (hw) => side * (hw + 1.5), 1.08, 1.17, 1);
      group.add(new THREE.Mesh(rail, railMat));
    }
  }

  // 4. Concrete Roadbed Skirt under the track
  const skirtMat = new THREE.MeshStandardMaterial({
    color: isCyber ? '#64748b' : '#a89b88',
    roughness: 0.84,
    metalness: 0.12,
  });
  const skirtMesh = new THREE.Mesh(buildTrackSkirt(track), skirtMat);
  skirtMesh.receiveShadow = true;
  group.add(skirtMesh);

  // 5. Coastal Streetlamps (InstancedMesh for crisp high-speed depth perception!)
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.35,
    metalness: 0.72,
  });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: isCyber ? '#ffe3bd' : '#ffe599' });
  const lampPoleGeo = new THREE.CylinderGeometry(0.16, 0.24, 7.6, 6);
  lampPoleGeo.translate(0, 3.8, 0);
  const lampHeadGeo = new THREE.BoxGeometry(1.5, 0.32, 0.65);

  const lampCoords: { x: number; y: number; z: number; yaw: number; side: number }[] = [];
  for (let i = 0; i < track.samples.length; i += 10) {
    const s = track.samples[i];
    if (s.zone === 'tunnel') continue;
    for (const side of [-1, 1]) {
      const lat = side * (s.halfWidth + 2.35);
      lampCoords.push({
        x: s.pos.x + s.right.x * lat,
        y: s.pos.y + s.right.y * lat,
        z: s.pos.z + s.right.z * lat,
        yaw: Math.atan2(s.tangent.x, s.tangent.z),
        side,
      });
    }
  }

  const poleInst = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCoords.length);
  const bulbInst = new THREE.InstancedMesh(lampHeadGeo, lampGlowMat, lampCoords.length);
  const dummy = new THREE.Object3D();
  lampCoords.forEach((l, idx) => {
    dummy.position.set(l.x, l.y, l.z);
    dummy.rotation.set(0, l.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    // Lamp arm extends inward over track edge
    const inwardX = Math.cos(l.yaw) * l.side * 1.0;
    const inwardZ = -Math.sin(l.yaw) * l.side * 1.0;
    dummy.position.set(l.x + inwardX, l.y + 7.5, l.z + inwardZ);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(idx, dummy.matrix);
  });
  group.add(poleInst, bulbInst);

  // 6. Bridge Piers & Iconic Sunset Suspension Pylons
  const pillarMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.65,
    metalness: 0.22,
  });
  const bridgeAccentMat = new THREE.MeshStandardMaterial({
    color: isCyber ? '#aeb8c8' : '#b4492f',
    emissive: isCyber ? '#1c6f7c' : '#000000',
    emissiveIntensity: isCyber ? 0.4 : 0,
    roughness: 0.38,
    metalness: 0.55,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.3,
    metalness: 0.7,
  });

  const pierGeo = new THREE.CylinderGeometry(1.6, 2.3, 28, 10);
  const pylonLegGeo = new THREE.BoxGeometry(2.0, 36, 2.4);
  const pylonBeamGeo = new THREE.BoxGeometry(31, 2.4, 2.4);

  for (let i = 0; i < track.samples.length; i += 14) {
    const s = track.samples[i];
    if (s.zone === 'bridge' || s.pos.y > 10.5) {
      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(pierGeo, pillarMat);
        pier.position.set(
          s.pos.x + s.right.x * side * (s.halfWidth * 0.68),
          s.pos.y - 15.0,
          s.pos.z + s.right.z * side * (s.halfWidth * 0.68)
        );
        group.add(pier);
      }
    }
  }

  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffbe0b' });
  for (const tPylon of [0.39, 0.49]) {
    const s = track.getSampleAtT(tPylon);
    const pylon = new THREE.Group();
    pylon.position.copy(s.pos);
    pylon.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(pylonLegGeo, bridgeAccentMat);
      leg.position.set(side * (s.halfWidth + 2.4), 15, 0);
      leg.castShadow = true;
      pylon.add(leg);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(1.0, 10, 10),
        beaconMat
      );
      beacon.position.set(side * (s.halfWidth + 2.4), 33.8, 0);
      pylon.add(beacon);

      for (const dir of [-1, 1]) {
        for (let k = 1; k <= 4; k++) {
          const spanZ = dir * k * 14;
          const cableLen = Math.hypot(spanZ, 27);
          const cable = new THREE.Mesh(
            new THREE.CylinderGeometry(0.15, 0.15, cableLen, 5),
            cableMat
          );
          cable.position.set(side * (s.halfWidth + 2.1), 15.2, spanZ * 0.5);
          cable.rotation.x = Math.atan2(spanZ, 27);
          pylon.add(cable);
        }
      }
    }

    const topBeam = new THREE.Mesh(pylonBeamGeo, bridgeAccentMat);
    topBeam.position.set(0, 27.5, 0);
    pylon.add(topBeam);

    const midBeam = new THREE.Mesh(pylonBeamGeo, bridgeAccentMat);
    midBeam.position.set(0, 18.0, 0);
    pylon.add(midBeam);

    group.add(pylon);
  }

  // 7. Continuous Limestone Tunnel Vault + Glowing Neon Guide Arches
  const tunnelVaultGeo = buildContinuousTunnelVault(track);
  if (tunnelVaultGeo) {
    const lining = createTunnelTextures();
    const tunnelVaultMat = new THREE.MeshStandardMaterial({
      color: isCyber ? '#8a8d94' : '#c9bca8',
      map: lining.map,
      emissive: '#ffffff',
      emissiveMap: lining.glow,
      roughness: 0.92,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const tunnelVaultMesh = new THREE.Mesh(tunnelVaultGeo, tunnelVaultMat);
    tunnelVaultMesh.receiveShadow = true;
    group.add(tunnelVaultMesh);
  }

  // 8. Start / Finish Checkered Line & Grand Gantry with 5 Countdown Lights
  const startSample = track.getSampleAtT(0.0);
  const startGroup = new THREE.Group();
  startGroup.position.copy(startSample.pos);
  startGroup.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const checkerMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(startSample.halfWidth * 2, 5.4),
    new THREE.MeshStandardMaterial({ map: createCheckerTexture(), roughness: 0.5 })
  );
  checkerMesh.rotation.x = -Math.PI / 2;
  checkerMesh.position.y = 0.08;
  startGroup.add(checkerMesh);

  const gantryMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.35,
    metalness: 0.78,
  });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(2.1, 15.5, 2.5), gantryMat);
    post.position.set(side * (startSample.halfWidth + 2.4), 7.75, 0);
    post.castShadow = true;
    startGroup.add(post);
  }
  const crossbar = new THREE.Mesh(
    new THREE.BoxGeometry(startSample.halfWidth * 2 + 6.8, 3.2, 2.6),
    gantryMat
  );
  crossbar.position.set(0, 14.5, 0);
  crossbar.castShadow = true;
  startGroup.add(crossbar);

  const bannerTex = createBannerTexture(trackMeta.bannerTitle, isCyber);
  const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(28.5, 3.0), bannerMat);
  bannerFront.position.set(0, 14.5, -1.36);
  bannerFront.rotation.y = Math.PI;
  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(28.5, 3.0), bannerMat);
  bannerBack.position.set(0, 14.5, 1.36);
  startGroup.add(bannerFront, bannerBack);

  const startLightMats: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      emissive: '#000000',
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    startLightMats.push(mat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 12), mat);
    bulb.position.set((i - 2) * 2.6, 11.9, 0);
    startGroup.add(bulb);
  }
  group.add(startGroup);

  // 9. Boost Pads (Animated Chevron Shader)
  for (const pad of track.boostPads) {
    const s = track.getSampleAtT(pad.t);
    const padMesh = new THREE.Mesh(new THREE.PlaneGeometry(pad.width, pad.length), boostMat);
    const pos = track.getWorldPoint(pad.t, pad.lateralOffset * s.halfWidth);
    padMesh.position.copy(pos).addScaledVector(s.up, 0.14);

    const basis = new THREE.Matrix4().makeBasis(s.right, s.up, s.tangent.clone().negate());
    padMesh.quaternion.setFromRotationMatrix(basis);
    padMesh.rotateX(-Math.PI / 2);
    group.add(padMesh);
  }

  // 10. Jump Ramps (3D Wedges with Neon Edge Strips)
  const rampBodyMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.42,
    metalness: 0.6,
  });
  for (const ramp of track.jumpRamps) {
    const s = track.getSampleAtT(ramp.t);
    const rampGroup = new THREE.Group();
    const pos = track.getWorldPoint(ramp.t, ramp.lateralOffset * s.halfWidth);
    rampGroup.position.copy(pos);
    rampGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(ramp.width, 0.45, ramp.length), rampBodyMat);
    deck.position.set(0, 1.15, 0);
    deck.rotation.x = -0.20;
    deck.receiveShadow = true;
    rampGroup.add(deck);

    const glowTop = new THREE.Mesh(
      new THREE.PlaneGeometry(ramp.width * 0.86, ramp.length * 0.9),
      boostMat
    );
    glowTop.position.set(0, 1.42, 0);
    glowTop.rotation.x = -Math.PI / 2 - 0.20;
    rampGroup.add(glowTop);

    group.add(rampGroup);
  }

  // 11. Turn Warning Chevron Signs on Sharp Curves
  const chevronTex = createChevronTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissive: '#ffd9a6',
    emissiveMap: chevronTex,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const signGeo = new THREE.BoxGeometry(3.4, 2.9, 0.28);
  const signPoleGeo = new THREE.CylinderGeometry(0.18, 0.22, 4.4, 6);

  for (let i = 0; i < track.samples.length; i += 8) {
    const s = track.samples[i];
    if (s.zone === 'tunnel' || Math.abs(s.curvature) < 0.16) continue;
    const outerSide = s.curvature > 0 ? -1 : 1;
    const signGroup = new THREE.Group();
    const lateral = outerSide * (s.halfWidth + 2.8);
    signGroup.position.set(
      s.pos.x + s.right.x * lateral,
      s.pos.y + s.right.y * lateral,
      s.pos.z + s.right.z * lateral
    );
    signGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    const pole = new THREE.Mesh(signPoleGeo, lampPoleMat);
    pole.position.y = 2.2;
    const board = new THREE.Mesh(signGeo, chevronMat);
    board.position.y = 3.9;
    if (s.curvature < 0) board.scale.x = -1;
    signGroup.add(pole, board);
    group.add(signGroup);
  }

  mergeStatic(group);
  roadMesh.userData.hd = 'road';

  const setStartLights = (litCount: number, isGo: boolean) => {
    for (let i = 0; i < startLightMats.length; i++) {
      const m = startLightMats[i];
      if (isGo) {
        m.color.set('#00f5d4');
        m.emissive.set('#00f5d4');
        m.emissiveIntensity = 1.85;
      } else if (i < litCount) {
        m.color.set('#ff3b5c');
        m.emissive.set('#ff3b5c');
        m.emissiveIntensity = 1.65;
      } else {
        m.color.set('#1e293b');
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }
  };

  const update = (elapsed: number) => {
    boostMat.uniforms.uTime.value = elapsed;
  };

  const dispose = () => {
    asphaltTex.dispose();
    kerbTex.dispose();
    barrierTex.dispose();
    chevronTex.dispose();
    bannerTex.dispose();
    boostMat.dispose();
  };

  return {
    group,
    boostMat,
    setStartLights,
    update,
    dispose,
  };
}
