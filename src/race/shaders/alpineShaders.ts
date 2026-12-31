import * as THREE from 'three';
import { NOISE_GLSL, NOISE_UNIFORMS } from './noise';

/** Direction towards the winter morning sun. */
export const ALPINE_SUN_DIR = new THREE.Vector3(-0.62, 0.42, -0.66).normalize();

/** Same functions as the dusk light model, so the shared prop material can use either. */
export const ALPINE_COMMON = /* glsl */ `
  const vec3 SUN_DIR = vec3(${ALPINE_SUN_DIR.x.toFixed(4)}, ${ALPINE_SUN_DIR.y.toFixed(4)}, ${ALPINE_SUN_DIR.z.toFixed(4)});
  const vec3 SUN_COL = vec3(1.18, 1.07, 0.90);
  ${NOISE_GLSL}

  vec3 horizonColor(vec3 dir) {
    float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-4), normalize(vec3(SUN_DIR.x, 0.0, SUN_DIR.z))), 0.0);
    return mix(vec3(0.69, 0.79, 0.90), vec3(0.93, 0.92, 0.90), pow(toSun, 3.0));
  }
  vec3 applyHaze(vec3 col, vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    float f = 1.0 - exp(-d * 0.00125);
    return mix(col, horizonColor(v / d), clamp(f, 0.0, 0.9));
  }
  vec3 duskLight(vec3 N, float occl) {
    float ndl = smoothstep(-0.1, 0.9, dot(N, SUN_DIR));
    return SUN_COL * ndl * 0.86 + vec3(0.27, 0.36, 0.53) * (0.72 + 0.28 * N.y) * occl + vec3(0.10, 0.11, 0.14) * max(-N.y + 0.4, 0.0);
  }
  // Packed snow: white in the sun, clearly blue in shade
  vec3 snowColor(vec3 N, vec3 wp, float occl, float dist) {
    vec3 c = vec3(0.90, 0.92, 0.955) * duskLight(N, occl);
    vec2 cell = floor(wp.xz * 9.0);
    float spark = step(0.985, hash21(cell)) * step(0.72, fract(hash21(cell + 7.0) + dot(normalize(cameraPosition - wp), vec3(5.0, 3.0, 4.0))));
    return c + spark * 0.5 * (1.0 - smoothstep(20.0, 60.0, dist));
  }
`;

const WORLD_VERT = /* glsl */ `
  attribute float aRoad;
  varying vec3 vWp;
  varying vec3 vN;
  varying float vRoad;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vRoad = aRoad;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export function createAlpineSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDir;
      ${ALPINE_COMMON}

      // A snow-covered range seen from far away: ridge line, lit and shaded faces, rock showing through
      vec3 range(vec3 col, vec3 dir, float scale, float seed, float height, float haze) {
        float az = atan(dir.z, dir.x);
        vec2 ring = vec2(cos(az), sin(az)) * scale + seed;
        float crest = fbm2(ring);
        crest = pow(1.0 - abs(crest * 2.0 - 0.94), 2.0) * height + fbmFast(ring * 5.0) * height * 0.22;
        float mask = smoothstep(crest + 0.0015, crest - 0.0015, dir.y);
        if (mask <= 0.0) return col;
        float depth = (crest - dir.y) / height;
        // Gullies running down from the crest give the faces their shape
        float g = fbmFast(vec2(az * scale * 9.0 + depth * 2.5, dir.y * 26.0 + seed));
        float g2 = fbmFast(vec2(az * scale * 9.0 + depth * 2.5 + 0.12, dir.y * 26.0 + seed));
        float lit = clamp((g2 - g) * 7.0 + 0.55, 0.0, 1.0);
        vec3 snow = mix(vec3(0.47, 0.58, 0.77), vec3(0.99, 0.97, 0.93), lit);
        vec3 rock = mix(vec3(0.24, 0.28, 0.37), vec3(0.46, 0.45, 0.47), lit);
        float bare = smoothstep(0.50, 0.66, fbmFast(vec2(az * scale * 15.0, dir.y * 42.0)) + depth * 0.10);
        vec3 face = mix(snow, rock, bare * 0.8);
        return mix(col, mix(face, horizonColor(dir), haze + 0.35 * smoothstep(0.05, 0.0, dir.y)), mask);
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        float sd = max(dot(dir, SUN_DIR), 0.0);
        vec3 col = mix(horizonColor(dir), vec3(0.36, 0.58, 0.85), smoothstep(0.0, 0.32, h));
        col = mix(col, vec3(0.12, 0.31, 0.63), smoothstep(0.25, 0.95, h));
        col += vec3(1.0, 0.92, 0.78) * (pow(sd, 14.0) * 0.18 + pow(sd, 120.0) * 0.45);

        vec2 q = dir.xz / (h + 0.2);
        float ci = fbm2(q * vec2(1.0, 3.0) + vec2(uTime * 0.004, fbmFast(q * 1.2) * 1.8));
        col = mix(col, vec3(0.97, 0.98, 1.0), smoothstep(0.48, 0.82, ci) * smoothstep(0.08, 0.35, h) * 0.6);
        vec2 cp = dir.xz / (h + 0.18) * 1.3 + vec2(uTime * 0.006, 9.0);
        float warp = fbmFast(cp * 2.0) * 0.4;
        float base = fbm2(cp + warp);
        float cov = smoothstep(0.56, 0.72, base) * smoothstep(0.05, 0.14, h) * (1.0 - smoothstep(0.4, 0.7, h));
        float lift = clamp((base - fbm2(cp + normalize(SUN_DIR.xz) * 0.15 + warp)) * 4.0 + 0.6, 0.0, 1.0);
        col = mix(col, mix(vec3(0.66, 0.73, 0.84), vec3(1.0, 0.99, 0.96), lift), cov * 0.9);

        col = mix(col, vec3(6.0, 5.6, 4.8), smoothstep(0.9993, 0.9996, dot(dir, SUN_DIR)));
        col = range(col, dir, 2.6, 21.0, 0.30, 0.34);
        col = range(col, dir, 4.4, 47.0, 0.19, 0.12);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/** Snowfields over layered grey rock, with ploughed banks beside the road. */
export function createAlpineTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 } },
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      varying float vRoad;
      ${ALPINE_COMMON}

      float rockHeight(vec3 p) {
        return noise3(p * vec3(0.12, 0.17, 0.12)) + noise3(p * vec3(0.42, 0.5, 0.42)) * 0.5 + noise3(p * vec3(1.6, 2.1, 1.6)) * 0.18;
      }
      float drift(vec2 p) {
        return fbmFast(p * 0.09 + fbmFast(p * 0.05) * 2.0) + noise2(p * vec2(0.9, 0.35)) * 0.12;
      }

      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        vec3 G = N;
        float dist = length(cameraPosition - vWp);
        float detail = 1.0 - smoothstep(110.0, 320.0, dist);
        float big = fbmFast(vWp.xz * 0.04);
        float h0 = rockHeight(vWp);
        // Snow holds on all but the steepest faces, and in streaks along the ledges
        float ledge = noise2(vec2(vWp.y * 0.55 + big * 8.0, dot(vWp.xz, vec2(0.03, 0.04)))) - 0.5;
        float cover = smoothstep(0.44, 0.64, G.y + (big - 0.5) * 0.30 + (h0 - 0.8) * 0.14 + ledge * 0.26);

        if (detail > 0.01) {
          float e = 0.16 + dist * 0.004;
          // Work out only the surface that shows: bare rock or full snow covers most of the screen.
          vec3 bump = vec3(0.0);
          if (cover < 0.98) {
            vec3 g = vec3(rockHeight(vWp + vec3(e, 0, 0)), rockHeight(vWp + vec3(0, e, 0)), rockHeight(vWp + vec3(0, 0, e))) - h0;
            bump += (g / e - N * dot(g / e, N)) * 0.62 * (1.0 - cover);
          }
          if (cover > 0.02) {
            float d0 = drift(vWp.xz);
            float es = 0.7 + dist * 0.006;
            bump += vec3(drift(vWp.xz + vec2(es, 0)) - d0, 0.0, drift(vWp.xz + vec2(0, es)) - d0) * (2.4 / es) * cover;
          }
          N = normalize(N - bump * detail);
        }

        float bed = noise2(vec2((vWp.y + big * 14.0) * 0.20, 3.0)) * 0.65 + noise2(vec2((vWp.y + big * 14.0) * 0.8, 9.0)) * 0.35;
        vec3 rock = mix(vec3(0.21, 0.22, 0.26), vec3(0.47, 0.45, 0.45), smoothstep(0.2, 0.8, bed));
        rock *= 0.6 + 0.5 * smoothstep(0.35, 1.3, h0);
        float occl = 0.7 + 0.3 * smoothstep(0.3, 1.1, h0);
        vec3 col = rock * duskLight(N, occl);
        if (cover > 0.02) {
          vec3 snow = snowColor(N, vWp, 1.0, dist);
          // Grit thrown up on the ploughed edge
          float dirt = (1.0 - smoothstep(0.5, 5.0, vRoad + noise2(vWp.xz * 0.7) * 2.5)) * (0.35 + 0.4 * noise2(vWp.xz * 1.7));
          snow = mix(snow, snow * vec3(0.66, 0.63, 0.60), dirt);
          col = mix(col, snow, cover);
        }
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Frozen lake: dark clear ice with cracks, trapped bubbles and wind-blown snow. */
export function createIceMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...NOISE_UNIFORMS },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWp;
      ${ALPINE_COMMON}
      float crack(vec2 p, float w) {
        p += vec2(noise2(p * 0.7), noise2(p * 0.7 + 9.0)) * 1.6;
        float n = abs(noise2(p) - 0.5);
        return smoothstep(w, 0.0, n);
      }
      void main() {
        vec3 V = cameraPosition - vWp;
        float dist = length(V);
        V /= dist;
        vec2 p = vWp.xz;
        float fade = 1.0 - smoothstep(120.0, 420.0, dist);
        vec3 N = normalize(vec3((noise2(p * 0.3) - 0.5) * 0.05, 1.0, (noise2(p * 0.3 + 5.0) - 0.5) * 0.05));
        vec3 R = reflect(-V, N);
        vec3 ice = mix(vec3(0.10, 0.27, 0.36), vec3(0.32, 0.55, 0.64), fbmFast(p * 0.05));
        ice += vec3(0.45, 0.55, 0.60) * (crack(p * 0.055, 0.012) + crack(p * 0.13 + 7.0, 0.018) * 0.6) * fade;
        vec3 sky = mix(horizonColor(R), vec3(0.30, 0.50, 0.78), smoothstep(0.0, 0.5, abs(R.y)));
        float fres = 0.06 + 0.94 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
        vec3 col = mix(ice, sky, clamp(fres, 0.0, 0.85));
        col += SUN_COL * pow(max(dot(R, SUN_DIR), 0.0), 260.0) * 2.2;
        float powder = smoothstep(0.50, 0.68, fbmFast(p * vec2(0.035, 0.09) + 3.0) + noise2(p * 0.6) * 0.08);
        col = mix(col, snowColor(vec3(0.0, 1.0, 0.0), vWp, 1.0, dist), powder * 0.92);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Timber chalets. `aRoof`: 1 on snow, 0.5 on the stone base, 0 on wooden walls. */
export function createChaletMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...NOISE_UNIFORMS },
    vertexShader: /* glsl */ `
      attribute float aRoof;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vWall;
      varying float vRoof;
      varying float vSeed;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vWall = vec2((abs(normal.x) > abs(normal.z) ? position.z : position.x) + 40.0, position.y);
        vRoof = aRoof;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vWall;
      varying float vRoof;
      varying float vSeed;
      ${ALPINE_COMMON}
      float band(float x, float lo, float hi, float aa) { return smoothstep(lo - aa, lo + aa, x) * smoothstep(hi + aa, hi - aa, x); }
      void main() {
        vec3 N = normalize(vN);
        float dist = length(cameraPosition - vWp);
        if (vRoof > 0.75) {
          gl_FragColor = vec4(applyHaze(snowColor(N, vWp, 1.0, dist), vWp), 1.0);
          return;
        }
        float near = 1.0 - smoothstep(50.0, 150.0, dist);
        vec3 wood = mix(vec3(0.30, 0.17, 0.10), vec3(0.50, 0.31, 0.18), fract(vSeed * 5.0));
        float plank = vWall.y / 0.32;
        wood *= 0.82 + 0.25 * hash21(vec2(floor(plank), vSeed)) - 0.35 * band(fract(plank), 0.0, 0.12, 0.05) * near;
        vec2 st = vWall / vec2(0.9, 0.5) + vec2(floor(vWall.y / 0.5) * 0.5, 0.0);
        vec3 stone = vec3(0.44, 0.43, 0.43) * (0.7 + 0.5 * hash21(floor(st)));
        vec3 wall = mix(wood, stone, step(0.25, vRoof));

        vec2 g = vec2(vWall.x / 2.4, (vWall.y - 0.4) / 2.9);
        vec2 id = floor(g), f = fract(g), aa = fwidth(g) * 0.7 + 0.008;
        float vis = (1.0 - smoothstep(0.25, 0.7, max(aa.x, aa.y))) * step(vRoof, 0.25) * step(0.0, id.y);
        float has = step(0.25, hash21(id + vSeed * 31.0));
        float frame = band(f.x, 0.24, 0.76, aa.x) * band(f.y, 0.28, 0.76, aa.y) * has * vis;
        float pane = band(f.x, 0.30, 0.70, aa.x) * band(f.y, 0.33, 0.71, aa.y) * (1.0 - band(f.x, 0.485, 0.515, aa.x)) * has * vis;
        wall = mix(wall, vec3(0.80, 0.77, 0.70), frame);
        vec3 col = mix(wall, vec3(0.12, 0.15, 0.20), pane) * duskLight(N, 0.85);
        col += vec3(1.0, 0.66, 0.30) * pane * step(0.45, hash21(id + vSeed * 53.0)) * 0.85;
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Light snowfall that wraps around the camera; all motion is computed on the GPU. */
export function createSnowfallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 }, uViewH: { value: 720 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uViewH;
      attribute float aSeed;
      varying float vA;
      void main() {
        vec3 box = vec3(56.0, 30.0, 56.0);
        vec3 p = position * box;
        p.y -= uTime * (1.6 + aSeed * 1.4);
        p.x += sin(uTime * 0.7 + aSeed * 40.0) * 1.2 + uTime * 0.9;
        p.z += cos(uTime * 0.5 + aSeed * 60.0) * 1.2;
        p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = smoothstep(1.0, 4.0, -mv.z) * (1.0 - smoothstep(16.0, 27.0, -mv.z));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.035 + aSeed * 0.035) * uViewH / -mv.z, 1.0, 9.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(1.0, 1.0, 1.0, vA * smoothstep(0.5, 0.15, d) * 0.85);
      }
    `,
  });
}
