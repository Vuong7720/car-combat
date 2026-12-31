import * as THREE from 'three';

const SIZE = 256;
// Offset between lattice slices of noise3; G holds R shifted by this much, so one fetch reads two slices.
const [SX, SY] = [37, 17];

function buildLattice(): THREE.DataTexture {
  const base = new Uint8Array(SIZE * SIZE);
  let seed = 1337;
  for (let i = 0; i < base.length; i++) {
    seed = (seed * 16807) % 2147483647;
    base[i] = (seed >> 8) & 255;
  }
  const data = new Uint8Array(SIZE * SIZE * 2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      data[(y * SIZE + x) * 2] = base[y * SIZE + x];
      data[(y * SIZE + x) * 2 + 1] = base[((y + SY) % SIZE) * SIZE + ((x + SX) % SIZE)];
    }
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const FBM_SIZE = 512;
/** fbm2 period in input units. */
const FBM_PERIOD = 32;

/** Four octaves summed ahead of time, tiling every FBM_PERIOD units. */
function buildFbm(): THREE.DataTexture {
  const src = lattice.image.data as Uint8Array;
  const data = new Uint8Array(FBM_SIZE * FBM_SIZE);
  const step = FBM_PERIOD / FBM_SIZE;
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < FBM_SIZE; y++) {
    for (let x = 0; x < FBM_SIZE; x++) {
      let sum = 0;
      for (let o = 0, k = 1, amp = 0.5; o < 4; o++, k *= 2, amp *= 0.5) {
        const [px, py, period] = [x * step * k, y * step * k, FBM_PERIOD * k];
        const [i, j] = [Math.floor(px), Math.floor(py)];
        const [u, v] = [ease(px - i), ease(py - j)];
        const at = (a: number, b: number) => src[((((b % period) + o * 61) % SIZE) * SIZE + (((a % period) + o * 97) % SIZE)) * 2];
        sum += amp * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
      }
      data[y * FBM_SIZE + x] = sum;
    }
  }
  const tex = new THREE.DataTexture(data, FBM_SIZE, FBM_SIZE, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const lattice = buildLattice();

/** Spread into the uniforms of every material that includes NOISE_GLSL. */
export const NOISE_UNIFORMS = { uNoise: { value: lattice }, uFbm: { value: buildFbm() } };

/**
 * GLSL value noise shared by the scenery shaders. Lattice values come from a texture and the
 * sampler does the blending, so each octave costs one fetch instead of four to eight hashes.
 */
export const NOISE_GLSL = /* glsl */ `
  uniform sampler2D uNoise;
  uniform sampler2D uFbm;
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    return textureLod(uNoise, (i + f + 0.5) / ${SIZE}.0, 0.0).r;
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    vec2 s = textureLod(uNoise, (i.xy + vec2(${SX}.0, ${SY}.0) * i.z + f.xy + 0.5) / ${SIZE}.0, 0.0).rg;
    return mix(s.x, s.y, f.z);
  }
  float fbm2(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * noise2(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
  // fbm2 in a single fetch, a little softer when magnified: for surfaces and for warping other noise
  float fbmFast(vec2 p) { return textureLod(uFbm, p / ${FBM_PERIOD}.0, 0.0).r; }
`;
