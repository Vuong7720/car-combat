import * as THREE from 'three';
import { ARENA, BOUNTY, OVERDRIVE } from '../config/constants';

const N = 512;

/** Value noise that repeats every `period` cells, so the texture tiles without a seam. */
function tileNoise(x: number, y: number, period: number, salt: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin((((i % period) + period) % period) * 127.1 + (((j % period) + period) % period) * 311.7 + salt * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [a, b] = [x - i, y - j];
  const [u, v] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

/** R: cloudy fbm, G: fine grain, BA: slope of a pebbly surface. */
function buildNoise(): Uint8Array {
  const height = new Float32Array(N * N);
  const out = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [u, v] = [x / N, y / N];
      let f = 0;
      let amp = 0.5;
      for (let o = 0, p = 6; o < 5; o++, p *= 2) {
        f += tileNoise(u * p, v * p, p, o) * amp;
        amp *= 0.5;
      }
      const pebble = tileNoise(u * 48, v * 48, 48, 9);
      const grit = tileNoise(u * 128, v * 128, 128, 11);
      height[y * N + x] = f * 1.4 + Math.pow(pebble, 3) * 0.55 + grit * 0.22;
      out[(y * N + x) * 4] = f * 255;
      out[(y * N + x) * 4 + 1] = (grit * 0.6 + pebble * 0.4) * 255;
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = (i: number, j: number) => height[((j + N) % N) * N + ((i + N) % N)];
      const k = (y * N + x) * 4;
      out[k + 2] = THREE.MathUtils.clamp(128 + (at(x + 1, y) - at(x - 1, y)) * 420, 0, 255);
      out[k + 3] = THREE.MathUtils.clamp(128 + (at(x, y + 1) - at(x, y - 1)) * 420, 0, 255);
    }
  }
  return out;
}

/** Tyre marks: looping doubles across the dirt, laps of rubber round the asphalt lane. */
function buildTrackMarks(rand: () => number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 1040;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const k = canvas.width / ARENA.WIDTH;
  ctx.setTransform(k, 0, 0, canvas.height / ARENA.DEPTH, canvas.width / 2, canvas.height / 2);
  ctx.lineCap = 'round';
  const pair = (draw: (offset: number) => void, alpha: number) => {
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = 0.55;
    for (const off of [-0.85, 0.85]) {
      ctx.beginPath();
      draw(off);
      ctx.stroke();
    }
  };
  for (let i = 0; i < 95; i++) {
    const [cx, cy] = [(rand() - 0.5) * 230, (rand() - 0.5) * 150];
    const r = 5 + rand() * 42;
    const a0 = rand() * 6.28;
    pair((o) => ctx.arc(cx, cy, r + o, a0, a0 + 0.7 + rand() * 2.2), 0.2 + rand() * 0.45);
  }
  for (let i = 0; i < 26; i++) {
    const [w, h] = [128 + rand() * 27, 87 + rand() * 16];
    pair((o) => ctx.roundRect(-w - o, -h - o, (w + o) * 2, (h + o) * 2, 32 + rand() * 6), 0.1 + rand() * 0.14);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

export interface ArenaGround {
  mesh: THREE.Mesh;
  /** 0 = bare dirt, 1 = full grass; matches what the shader draws. */
  grassAt: (x: number, z: number) => number;
}

/** Packed-earth arena floor with dry grass patches and a worn asphalt Overdrive lane round the outside. */
export function createArenaGround(shape: THREE.Shape, rand: () => number): ArenaGround {
  const data = buildNoise();
  const noise = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 8;
  noise.needsUpdate = true;
  const marks = buildTrackMarks(rand);

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNoise = { value: noise };
    s.uniforms.uMarks = { value: marks };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec2 vGround;
        uniform sampler2D uNoise;
        uniform sampler2D uMarks;
        float gRough;
        vec2 gSlope;
        float laneEdge(vec2 p) {
          vec2 q = abs(p) - vec2(${OVERDRIVE.INNER_HALF_W.toFixed(1)}, ${OVERDRIVE.INNER_HALF_D.toFixed(1)}) + 24.0;
          return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 24.0;
        }
        float line(float d, float halfWidth) {
          float w = max(fwidth(d), 0.02);
          return 1.0 - smoothstep(halfWidth - w, halfWidth + w, abs(d));
        }`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 p = vGround;
        vec4 nA = texture2D(uNoise, p / 9.0);
        vec4 nB = texture2D(uNoise, p.yx / 47.0);
        vec4 nC = texture2D(uNoise, p / 190.0 + 0.31);
        float marks = texture2D(uMarks, vec2(p.x / ${ARENA.WIDTH.toFixed(1)} + 0.5, 0.5 - p.y / ${ARENA.DEPTH.toFixed(1)})).r;
        float edge = laneEdge(p);
        float r = length(p);

        // Dirt: pale and dusty on top, darker and redder where it is damp or churned up
        vec3 dirt = mix(vec3(0.215, 0.125, 0.072), vec3(0.400, 0.262, 0.158), smoothstep(0.24, 0.70, nB.r * 0.6 + nA.r * 0.4));
        dirt = mix(dirt, vec3(0.500, 0.350, 0.215), smoothstep(0.50, 0.66, nC.r) * 0.5);
        dirt *= 0.74 + 0.5 * nA.g;
        dirt *= 1.0 - 0.45 * marks;

        float grass = smoothstep(0.50, 0.60, nC.r + (nB.r - 0.48) * 0.55 + smoothstep(40.0, 120.0, r) * 0.05 - (1.0 - smoothstep(14.0, 40.0, r)) * 0.3);
        grass *= 1.0 - 0.7 * marks;
        float blades = texture2D(uNoise, p / vec2(2.3, 3.1)).g;
        vec3 turf = mix(vec3(0.070, 0.085, 0.022), vec3(0.265, 0.225, 0.075), smoothstep(0.3, 0.7, nB.r + (nA.r - 0.5) * 0.6)) * (0.5 + blades);
        vec3 col = mix(dirt, turf, grass * smoothstep(0.2, 0.55, blades + grass * 0.5));

        // Asphalt lane, dusty where dirt has been dragged across it
        float lane = smoothstep(-0.12, 0.12, edge + (nA.r - 0.48) * 1.4);
        vec3 asphalt = vec3(0.066, 0.064, 0.066) * (0.6 + 0.9 * nA.g) * (0.78 + 0.5 * nB.r);
        asphalt = mix(asphalt, vec3(0.30, 0.205, 0.13), smoothstep(0.50, 0.70, nB.r + (1.0 - smoothstep(0.0, 9.0, edge)) * 0.16) * 0.55);
        asphalt *= 1.0 - 0.6 * marks;
        col = mix(col, asphalt, lane);

        // Painted markings, scuffed by the same noise as the ground
        float worn = smoothstep(0.30, 0.56, nA.r * 0.65 + nA.g * 0.35 + 0.05) * (1.0 - 0.6 * marks);
        float along = abs(p.x) > ${OVERDRIVE.INNER_HALF_W.toFixed(1)} ? p.y : p.x;
        float dash = step(0.45, fract(along / 9.0));
        float white = line(edge - 1.0, 0.28) + line(edge - 15.5, 0.17) * dash;
        white += line(r - 34.0, 0.32) * 0.75;
        float amber = line(r - 17.0, 0.42);
        // Extraction stations stay marked on the ground even while they are closed
        for (int i = 0; i < 2; i++) {
          vec2 q = p - vec2(i == 0 ? ${BOUNTY.EXTRACTION_ZONES[0].x.toFixed(1)} : ${BOUNTY.EXTRACTION_ZONES[1].x.toFixed(1)}, 0.0);
          float ring = length(q);
          float hatch = smoothstep(0.42, 0.5, abs(fract(atan(q.y, q.x) * 6.3662) - 0.5));
          white += line(ring - ${BOUNTY.EXTRACTION_RADIUS.toFixed(1)}, 0.3) + line(ring - ${(BOUNTY.EXTRACTION_RADIUS - 1.6).toFixed(1)}, 0.8) * hatch * 0.6;
        }
        col = mix(col, vec3(0.62, 0.58, 0.51), clamp(white, 0.0, 1.0) * worn * 0.86);
        col = mix(col, vec3(0.70, 0.36, 0.07), clamp(amber, 0.0, 1.0) * worn * 0.86);

        gRough = mix(mix(0.97, 1.0, grass), 0.74 + 0.2 * nB.r, lane);
        gSlope = ((nA.ba - 0.5) * 1.5 + (nB.ba - 0.5) * 0.9) * mix(1.0, 0.45, lane);
        diffuseColor.rgb = col;`
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(normalize(vec3(-gSlope.x, 1.0, -gSlope.y)), 0.0)).xyz);'
      );
  };

  const geo = new THREE.ShapeGeometry(shape, 28);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;

  const red = (u: number, v: number) => {
    const wrap = (t: number) => Math.floor((t - Math.floor(t)) * N) % N;
    return data[(wrap(v) * N + wrap(u)) * 4] / 255;
  };
  const grassAt = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const s = THREE.MathUtils.smoothstep;
    return s(red(x / 190 + 0.31, z / 190 + 0.31) + (red(z / 47, x / 47) - 0.48) * 0.55 + s(r, 40, 120) * 0.05 - (1 - s(r, 14, 40)) * 0.3, 0.5, 0.6);
  };
  return { mesh, grassAt };
}
