import * as THREE from 'three';
import { NOISE_GLSL, NOISE_UNIFORMS } from './noise';

/** Direction towards the low evening sun. */
export const DUSK_SUN_DIR = new THREE.Vector3(-0.56, 0.17, -0.8).normalize();

export const DUSK_COMMON = /* glsl */ `
  const vec3 SUN_DIR = vec3(${DUSK_SUN_DIR.x.toFixed(4)}, ${DUSK_SUN_DIR.y.toFixed(4)}, ${DUSK_SUN_DIR.z.toFixed(4)});
  const vec3 SUN_COL = vec3(1.62, 1.06, 0.62);
  ${NOISE_GLSL}

  vec3 horizonColor(vec3 dir) {
    float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-4), normalize(vec3(SUN_DIR.x, 0.0, SUN_DIR.z))), 0.0);
    vec3 col = mix(vec3(0.66, 0.60, 0.68), vec3(0.93, 0.70, 0.56), smoothstep(0.0, 0.75, toSun));
    return mix(col, vec3(1.0, 0.77, 0.48), pow(toSun, 9.0));
  }
  vec3 applyHaze(vec3 col, vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    float low = exp(-max(wp.y, 0.0) * 0.014);
    float f = (1.0 - exp(-d * 0.00165)) * (0.45 + 0.55 * low);
    return mix(col, horizonColor(v / d), clamp(f, 0.0, 0.93));
  }
  // Direct sun with a soft terminator plus cool light from the open sky
  vec3 duskLight(vec3 N, float occl) {
    float ndl = smoothstep(-0.12, 0.95, dot(N, SUN_DIR));
    return SUN_COL * ndl * 1.12 + vec3(0.44, 0.50, 0.68) * (0.62 + 0.34 * N.y) * occl + vec3(0.20, 0.13, 0.09) * max(-N.y + 0.4, 0.0);
  }
`;

export function createDuskSkyMaterial(): THREE.ShaderMaterial {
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
      ${DUSK_COMMON}

      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        float sd = max(dot(dir, SUN_DIR), 0.0);

        vec3 mid = mix(vec3(0.46, 0.55, 0.72), vec3(0.78, 0.66, 0.64), pow(sd, 2.0));
        vec3 col = mix(horizonColor(dir), mid, smoothstep(0.0, 0.26, h));
        col = mix(col, vec3(0.17, 0.30, 0.53), smoothstep(0.18, 0.92, h));
        col += vec3(1.0, 0.60, 0.26) * (pow(sd, 9.0) * 0.20 + pow(sd, 60.0) * 0.32);

        if (dir.y > 0.0) {
          // High cirrus, combed by the wind
          vec2 q = dir.xz / (h + 0.22);
          float ci = fbm2(q * vec2(0.9, 3.4) + vec2(uTime * 0.003, fbmFast(q * 1.3) * 1.6));
          float cirrus = smoothstep(0.46, 0.80, ci) * smoothstep(0.12, 0.42, h);
          col = mix(col, mix(vec3(0.86, 0.74, 0.76), vec3(1.0, 0.83, 0.66), sd), cirrus * 0.55);

          // Cumulus banks: compare density towards the sun for bright rims and shaded bellies
          vec2 cp = dir.xz / (h + 0.16) * 1.15 + vec2(uTime * 0.005, 3.0);
          float warp = fbmFast(cp * 2.1) * 0.35;
          float base = fbm2(cp + warp);
          float cov = smoothstep(0.50, 0.68, base) * smoothstep(0.02, 0.09, h) * (1.0 - smoothstep(0.34, 0.66, h));
          float toward = fbm2(cp + normalize(SUN_DIR.xz) * 0.16 + warp);
          float lit = clamp((base - toward) * 4.5 + 0.42, 0.0, 1.0);
          vec3 shade = mix(vec3(0.50, 0.48, 0.60), vec3(0.78, 0.55, 0.50), pow(sd, 2.0));
          vec3 bright = mix(vec3(0.96, 0.82, 0.76), vec3(1.0, 0.86, 0.62), sd);
          col = mix(col, mix(shade, bright, lit), cov * 0.90);
        }

        // Sun: brighter than white so reflections and glints pick it up
        float disc = smoothstep(0.99925, 0.99955, dot(dir, SUN_DIR));
        col = mix(col, vec3(5.0, 4.1, 2.6), disc);

        // Far headlands stacked in the haze
        float az = atan(dir.z, dir.x);
        vec2 ring = vec2(cos(az), sin(az));
        vec3 hz = horizonColor(dir);
        float r1 = (fbm2(ring * 4.0 + 31.0) - 0.36) * 0.21;
        float r2 = (fbm2(ring * 6.5 + 12.0) - 0.42) * 0.17;
        col = mix(col, mix(hz, vec3(0.50, 0.52, 0.66), 0.38), smoothstep(r1 + 0.002, r1 - 0.002, dir.y));
        col = mix(col, mix(hz, vec3(0.38, 0.42, 0.56), 0.58), smoothstep(r2 + 0.002, r2 - 0.002, dir.y));
        col = mix(col, hz, smoothstep(0.012, -0.012, dir.y));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/** Limestone cliffs, dry coastal grass, sand and an animated swash line. Needs `aRoad` like the night rock. */
export function createDuskTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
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
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vRoad;
      ${DUSK_COMMON}

      float rockHeight(vec3 p) {
        return noise3(p * vec3(0.14, 0.42, 0.14)) + noise3(p * vec3(0.5, 1.1, 0.5)) * 0.45 + noise3(p * vec3(1.8, 2.4, 1.8)) * 0.17;
      }

      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        vec3 G = N;
        float dist = length(cameraPosition - vWp);
        float detail = 1.0 - smoothstep(100.0, 280.0, dist);
        float h0 = rockHeight(vWp);
        if (detail > 0.01) {
          float e = 0.14 + dist * 0.004;
          vec3 g = vec3(rockHeight(vWp + vec3(e, 0, 0)), rockHeight(vWp + vec3(0, e, 0)), rockHeight(vWp + vec3(0, 0, e))) - h0;
          float amt = mix(0.60, 0.16, smoothstep(0.70, 0.90, G.y));
          N = normalize(N - (g / e - N * dot(g / e, N)) * amt * detail);
        }

        float big = fbmFast(vWp.xz * 0.035);
        float mid = noise2(vWp.xz * 0.32);
        float fine = noise2(vWp.xz * 2.3);

        float bend = noise2(vWp.xz * 0.02) * 7.0;
        float bed = noise2(vec2((vWp.y + bend) * 0.36, 2.0)) * 0.6 + noise2(vec2((vWp.y + bend) * 1.5, 8.0)) * 0.4;
        vec3 rock = mix(vec3(0.40, 0.335, 0.285), vec3(0.735, 0.655, 0.545), smoothstep(0.22, 0.75, bed));
        rock = mix(rock, vec3(0.56, 0.36, 0.24), smoothstep(0.55, 0.75, big) * 0.35);
        rock *= 0.58 + 0.52 * smoothstep(0.35, 1.3, h0);

        vec3 grass = mix(vec3(0.225, 0.285, 0.115), vec3(0.50, 0.44, 0.215), smoothstep(0.34, 0.64, big + (mid - 0.5) * 0.25));
        grass *= 0.74 + 0.30 * mid + 0.24 * fine;
        vec3 sand = mix(vec3(0.72, 0.60, 0.44), vec3(0.83, 0.72, 0.555), mid) * (0.93 + 0.12 * fine);

        float beach = 1.0 - smoothstep(2.0, 3.6, vWp.y + (big - 0.5) * 2.6);
        vec3 ground = mix(grass, sand, beach);
        // Worn gravel shoulder beside the barrier
        ground = mix(ground, vec3(0.50, 0.45, 0.385) * (0.8 + 0.35 * fine), (1.0 - smoothstep(1.0, 7.0, vRoad + mid * 3.0)) * 0.7);
        vec3 albedo = mix(rock, ground, smoothstep(0.62, 0.84, G.y + (mid - 0.5) * 0.12));

        float wet = 1.0 - smoothstep(0.25, 1.25, vWp.y);
        albedo *= 1.0 - wet * 0.42;
        vec3 col = albedo * duskLight(N, 0.68 + 0.32 * smoothstep(0.3, 1.1, h0));

        float swash = 0.34 + 0.30 * sin(uTime * 0.7 + noise2(vWp.xz * 0.05) * 9.0);
        float foam = smoothstep(0.20, 0.0, abs(vWp.y - swash)) * smoothstep(0.30, 0.62, noise2(vWp.xz * 0.9 + uTime * 0.2));
        col = mix(col, vec3(1.0, 0.90, 0.80), foam * 0.75);

        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Sea surface. `depthMap` holds terrain height over a centred square of side `extent`, for the shallows. */
export function createDuskSeaMaterial(depthMap: THREE.Texture, extent: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 }, uDepth: { value: depthMap }, uExtent: { value: extent } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uDepth;
      uniform float uExtent;
      varying vec3 vWp;
      ${DUSK_COMMON}

      float waves(vec2 p) {
        return noise2(p * 0.085 + uTime * vec2(0.24, 0.16)) * 1.1 + 0.55 * noise2(p * vec2(0.30, 0.22) - uTime * vec2(0.30, 0.38))
             + 0.24 * noise2(p * 0.85 + uTime * 0.7);
      }

      void main() {
        vec3 V = cameraPosition - vWp;
        float dist = length(V);
        V /= dist;
        float e = 0.32 + dist * 0.0035;
        float w = waves(vWp.xz);
        float amp = 1.25 / (1.0 + dist * 0.0075);
        vec3 N = normalize(vec3((w - waves(vWp.xz + vec2(e, 0))) / e * amp, 1.0, (w - waves(vWp.xz + vec2(0, e))) / e * amp));
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);

        vec2 uv = vWp.xz / uExtent + 0.5;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float depth = mix(9.0, max(-texture2D(uDepth, uv).r, 0.0), inside);

        vec3 body = mix(vec3(0.20, 0.52, 0.50), vec3(0.035, 0.19, 0.27), smoothstep(0.0, 6.0, depth));
        body = mix(vec3(0.62, 0.60, 0.47), body, smoothstep(0.0, 1.5, depth));
        vec3 sky = mix(horizonColor(R), vec3(0.34, 0.45, 0.63), smoothstep(0.0, 0.5, R.y));
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.5);
        vec3 col = mix(body, sky, clamp(fres, 0.0, 0.92));

        float g = max(dot(R, SUN_DIR), 0.0);
        col += vec3(1.0, 0.72, 0.40) * (pow(g, 420.0) * 3.0 + pow(g, 48.0) * 0.40);

        // Breakers rolling in, plus scattered whitecaps offshore
        float roll = sin(depth * 2.3 + uTime * 0.9 + noise2(vWp.xz * 0.06) * 5.0);
        float foam = smoothstep(0.55, 1.0, roll) * (1.0 - smoothstep(0.4, 3.2, depth)) * smoothstep(0.32, 0.66, noise2(vWp.xz * 0.7 - uTime * 0.25));
        foam += (1.0 - smoothstep(0.0, 0.5, depth)) * 0.40 * noise2(vWp.xz * 1.6 + uTime * 0.4);
        foam += smoothstep(1.42, 1.62, w) * 0.35 * smoothstep(0.45, 0.7, noise2(vWp.xz * 1.2)) * exp(-dist * 0.004);
        col = mix(col, vec3(1.0, 0.91, 0.82), clamp(foam, 0.0, 0.85));

        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Vertex-coloured instanced props. `translucency` lets low sun glow through leaves. */
export function createDuskPropMaterial(sway: number, translucency: number, lightModel = DUSK_COMMON): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...NOISE_UNIFORMS, uTime: { value: 0 }, uSway: { value: sway }, uTrans: { value: translucency } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSway;
      attribute vec3 color;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      void main() {
        vec4 origin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float seed = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float s = uSway * max(position.y, 0.0);
        wp.x += (sin(uTime * 1.5 + origin.x * 0.09) + 0.5 * sin(uTime * 3.1 + position.x * 1.4)) * s;
        wp.z += cos(uTime * 1.2 + origin.z * 0.09) * s * 0.6;
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vCol = color * mix(vec3(0.80, 0.86, 0.84), vec3(1.20, 1.10, 0.92), seed);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTrans;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      ${lightModel}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        if (dot(N, V) < 0.0) N = -N;
        vec3 light = duskLight(N, 0.85);
        light += SUN_COL * uTrans * pow(max(dot(-V, SUN_DIR), 0.0), 3.0) * vec3(0.9, 1.0, 0.45);
        light += SUN_COL * uTrans * 0.35 * smoothstep(0.0, 0.8, dot(-N, SUN_DIR));
        vec3 col = vCol * (0.78 + 0.44 * noise3(vWp * 1.9)) * light;
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Village houses: plaster walls with shuttered windows laid out in metres. Attribute `aRoof`: 1 on tiles. */
export function createDuskHouseMaterial(): THREE.ShaderMaterial {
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
        vWall = vec2((abs(normal.x) > abs(normal.z) ? position.z : position.x) + 50.0, position.y);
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
      ${DUSK_COMMON}
      float band(float x, float lo, float hi, float aa) { return smoothstep(lo - aa, lo + aa, x) * smoothstep(hi + aa, hi - aa, x); }
      void main() {
        vec3 N = normalize(vN);
        vec3 plaster = vSeed < 0.35 ? vec3(0.86, 0.80, 0.70) : vSeed < 0.6 ? vec3(0.82, 0.66, 0.45) : vSeed < 0.8 ? vec3(0.80, 0.55, 0.43) : vec3(0.88, 0.75, 0.61);
        plaster *= 0.88 + 0.18 * noise3(vWp * 0.7);
        plaster *= 0.80 + 0.20 * smoothstep(0.0, 2.2, vWall.y);

        vec2 g = vWall / vec2(2.7, 3.1);
        vec2 id = floor(g), f = fract(g);
        vec2 aa = fwidth(g) * 0.7 + 0.008;
        float vis = 1.0 - smoothstep(0.25, 0.7, max(aa.x, aa.y));
        float has = step(0.22, hash21(id + vSeed * 37.0)) * step(0.0, id.y);
        float rows = band(f.y, 0.30, 0.76, aa.y) * has * vis;
        float pane = band(f.x, 0.36, 0.64, aa.x) * rows;
        float shut = band(f.x, 0.21, 0.79, aa.x) * rows * (1.0 - pane);
        vec3 shutter = fract(vSeed * 9.0) < 0.5 ? vec3(0.19, 0.33, 0.30) : vec3(0.24, 0.32, 0.42);
        vec3 wall = mix(plaster, shutter, shut * 0.92);
        wall = mix(wall, vec3(0.09, 0.10, 0.13), pane);

        float tile = 0.80 + 0.28 * abs(sin((vWp.x + vWp.z) * 5.0)) * (1.0 - smoothstep(60.0, 160.0, length(cameraPosition - vWp)));
        vec3 roof = mix(vec3(0.60, 0.27, 0.165), vec3(0.70, 0.39, 0.25), noise3(vWp * 1.1)) * tile;
        vec3 col = mix(wall, roof, vRoof) * duskLight(N, 0.85);

        float lamp = pane * step(0.66, hash21(id + vSeed * 71.0));
        col += vec3(1.0, 0.68, 0.32) * lamp * 0.95 * (1.0 - vRoof);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}
