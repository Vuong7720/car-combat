import * as THREE from 'three';
import { MOOD_GLSL, SKY_UNIFORMS } from './mood';

/** Noise + a single haze model, so every surface dissolves into the same sky colour. */
export const NIGHT_COMMON = /* glsl */ `
  ${MOOD_GLSL}
  #define MOON_DIR uSunDir
  vec3 applyHaze(vec3 col, vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    float low = exp(-max(wp.y, 0.0) * 0.016);
    float f = (1.0 - exp(-d * 0.0021)) * (0.42 + 0.58 * low);
    return mix(col, horizonColor(v / d), clamp(f, 0.0, 0.94));
  }
`;

export function createNightSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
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
      ${NIGHT_COMMON}

      float starLayer(vec2 uv, float density) {
        vec2 id = floor(uv), f = fract(uv) - 0.5;
        float h = hash21(id);
        if (h < density) return 0.0;
        vec2 off = (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5) * 0.6;
        float mag = (h - density) / (1.0 - density);
        float tw = 0.75 + 0.25 * sin(uTime * (1.0 + mag * 2.0) + h * 400.0);
        return smoothstep(0.16, 0.0, length(f - off)) * (0.25 + mag * mag) * tw;
      }

      // Curtains of light: thin bright folds with rays rising out of them
      vec3 aurora(vec3 dir) {
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 9; i++) {
          float k = float(i) / 8.0;
          vec2 p = dir.xz / (dir.y + 0.12) * (0.9 + k * 0.55);
          p += vec2(uTime * 0.010, k * 0.15);
          float fold = noise2(p * 0.9 + fbmFast(p * 1.4 + uTime * 0.02) * 2.2);
          float curtain = pow(max(1.0 - abs(fold - 0.5) * 7.0, 0.0), 2.0);
          curtain *= 0.45 + 0.55 * noise2(p * 9.0 + uTime * 0.15);
          sum += mix(vec3(0.10, 0.95, 0.50), vec3(0.50, 0.22, 0.95), k * k) * curtain * (1.0 - k * 0.55);
        }
        return sum * 0.21 * smoothstep(0.05, 0.28, dir.y) * smoothstep(1.0, 0.6, dir.y);
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        vec3 col = mix(horizonColor(dir), vec3(0.055, 0.075, 0.19), smoothstep(0.0, 0.34, h));
        col = mix(col, vec3(0.012, 0.02, 0.062), smoothstep(0.25, 0.95, h));

        vec2 dome = dir.xz / (h + 0.32);
        // Milky band and stars, hidden towards the hazy horizon
        float band = exp(-pow(dot(dir, normalize(vec3(0.7, 0.35, 0.6))) * 3.2, 2.0));
        float dust = fbm2(dome * 2.6 + 4.0);
        col += vec3(0.16, 0.17, 0.30) * band * smoothstep(0.32, 0.75, dust) * smoothstep(0.12, 0.5, h);
        float stars = starLayer(dome * 70.0, 0.965) + starLayer(dome * 130.0 + 9.0, 0.95 - band * 0.05) * 0.55;
        col += vec3(0.86, 0.92, 1.0) * stars * smoothstep(0.10, 0.36, h);

        if (uAurora > 0.0 && dir.y > 0.05) col += aurora(dir) * uAurora;

        // Moon: shaded disc with maria, tight corona and wide glow
        float md = dot(dir, MOON_DIR);
        const float R = 0.074;
        vec3 mx = normalize(cross(MOON_DIR, vec3(0, 1, 0)));
        vec2 mp = vec2(dot(dir, mx), dot(dir, cross(mx, MOON_DIR))) / R;
        float mr = length(mp);
        col += vec3(1.0, 0.72, 0.62) * (pow(max(md, 0.0), 14.0) * 0.16 + pow(max(md, 0.0), 160.0) * 0.30);
        if (md > 0.0 && mr < 1.03) {
          float maria = fbm2(mp * 2.1 + 8.0);
          vec3 moon = mix(vec3(1.0, 0.90, 0.80), vec3(0.66, 0.60, 0.62), smoothstep(0.38, 0.66, maria));
          moon *= 0.80 + 0.20 * sqrt(max(1.0 - mr * mr, 0.0));
          moon += (fbm2(mp * 9.0) - 0.45) * 0.12;
          col = mix(col, moon, smoothstep(1.02, 0.985, mr));
        }

        // Ringed planet, low on the side of the sky away from the moon
        const vec3 P = vec3(-0.2540, 0.3048, 0.9179);
        if (dot(dir, P) > 0.92) {
          vec3 px = normalize(cross(P, vec3(0, 1, 0)));
          vec2 q = vec2(dot(dir, px), dot(dir, cross(px, P))) / 0.125;
          float r = length(q);
          vec2 e = vec2(0.92 * q.x + 0.39 * q.y, (0.92 * q.y - 0.39 * q.x) * 3.9);
          float rr = length(e);
          float ring = smoothstep(1.34, 1.40, rr) * smoothstep(2.30, 2.18, rr) * (0.35 + 0.65 * noise2(vec2(rr * 17.0, 2.0))) * (1.0 - 0.85 * smoothstep(0.05, 0.0, abs(rr - 1.86)));
          if (r < 1.02) {
            vec3 n = vec3(q, sqrt(max(1.0 - r * r, 0.0)));
            float day = smoothstep(-0.15, 0.9, dot(n, normalize(vec3(-0.62, 0.42, 0.55))));
            float lat = 0.92 * q.y - 0.39 * q.x;
            float bands = fbmFast(vec2(lat * 3.4 + 5.0, q.x * 0.5 + uTime * 0.004));
            vec3 surf = mix(vec3(0.30, 0.42, 0.72), vec3(0.94, 0.70, 0.74), smoothstep(0.30, 0.62, bands));
            col = mix(col, surf * day * 0.92 + horizonColor(dir) * 0.25, smoothstep(1.02, 0.985, r));
          }
          float front = r < 1.0 ? step(e.y, 0.0) : 1.0;
          col = mix(col, vec3(0.74, 0.70, 0.88), ring * front * 0.62);
        }

        // Drifting stratus, lit from the moon side
        if (dir.y > 0.0) {
          vec2 cp = dir.xz / (h + 0.13) * vec2(0.62, 0.95) + vec2(uTime * 0.006, 0.0);
          float c = fbm2(cp + fbmFast(cp * 1.7) * 0.55);
          float dens = smoothstep(0.44, 0.76, c) * smoothstep(0.015, 0.10, h) * (1.0 - smoothstep(0.42, 0.85, h));
          float lit = pow(max(md, 0.0), 5.0);
          vec3 cloud = mix(vec3(0.075, 0.085, 0.17), vec3(0.80, 0.50, 0.52), lit * (1.05 - dens * 0.55));
          col = mix(col, cloud, dens * 0.78);
        }

        // Two far mountain ranges fading into the haze
        float az = atan(dir.z, dir.x);
        vec2 ring = vec2(cos(az), sin(az));
        float far1 = 0.030 + fbm2(ring * 5.0 + 3.0) * 0.105;
        float far2 = 0.004 + fbm2(ring * 9.0 + 20.0) * 0.075;
        vec3 hz = horizonColor(dir);
        col = mix(col, hz * 0.72, smoothstep(far1 + 0.0025, far1 - 0.0025, dir.y));
        col = mix(col, hz * 0.50, smoothstep(far2 + 0.002, far2 - 0.002, dir.y));
        col = mix(col, hz * 0.80, smoothstep(0.022, -0.02, dir.y));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/** Layered canyon rock. Expects a per-vertex `aRoad` attribute: metres from the track edge. */
export function createNightRockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...SKY_UNIFORMS },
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
      varying vec3 vWp;
      varying vec3 vN;
      varying float vRoad;
      ${NIGHT_COMMON}

      float rockHeight(vec3 p) {
        // Stretched sideways so detail reads as bedding planes rather than blobs
        return noise3(p * vec3(0.16, 0.62, 0.16)) * 1.0
             + noise3(p * vec3(0.55, 1.5, 0.55)) * 0.42
             + noise3(p * vec3(1.9, 3.2, 1.9)) * 0.16;
      }

      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        float dist = length(cameraPosition - vWp);
        float detail = 1.0 - smoothstep(90.0, 260.0, dist);
        float h0 = rockHeight(vWp);
        if (detail > 0.01) {
          float e = 0.14 + dist * 0.004;
          vec3 g = vec3(rockHeight(vWp + vec3(e, 0, 0)), rockHeight(vWp + vec3(0, e, 0)), rockHeight(vWp + vec3(0, 0, e))) - h0;
          N = normalize(N - (g / e - N * dot(g / e, N)) * 0.62 * detail);
        }
        float flatness = smoothstep(0.58, 0.86, N.y);

        float bend = noise2(vWp.xz * 0.018) * 9.0;
        float bed = noise2(vec2((vWp.y + bend) * 0.42, 3.0)) * 0.65 + noise2(vec2((vWp.y + bend) * 1.7, 9.0)) * 0.35;
        vec3 rock = mix(vec3(0.115, 0.085, 0.105), vec3(0.37, 0.262, 0.215), smoothstep(0.22, 0.78, bed));
        rock *= 0.55 + 0.62 * smoothstep(0.35, 1.25, h0);
        float patchN = fbmFast(vWp.xz * 0.07);
        vec3 ground = mix(vec3(0.075, 0.095, 0.085), vec3(0.155, 0.135, 0.125), smoothstep(0.35, 0.62, patchN));
        ground *= 0.75 + 0.5 * noise2(vWp.xz * 1.3);
        vec3 albedo = mix(rock, ground, flatness);

        float ndl = dot(N, MOON_DIR);
        vec3 light = uAmb * (0.52 + 0.38 * N.y);
        light += SUN_COL * max(ndl, 0.0) * 1.25;
        // Sodium street light spilling off the track onto nearby rock
        float spill = exp(-max(vRoad, 0.0) / 17.0) * (0.55 + 0.45 * noise2(vWp.xz * 0.05));
        light += uLamp * vec3(1.75, 0.98, 0.46) * spill * (0.75 - 0.25 * N.y);
        // City glow bouncing off the upper cliffs
        light += uLamp * vec3(0.10, 0.36, 0.42) * smoothstep(12.0, 48.0, vWp.y) * (1.0 - flatness * 0.5);

        gl_FragColor = vec4(applyHaze(albedo * light, vWp), 1.0);
      }
    `,
  });
}

export function createNightWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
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
      varying vec3 vWp;
      ${NIGHT_COMMON}

      float waves(vec2 p) {
        return noise2(p * 0.11 + uTime * vec2(0.20, 0.12)) + 0.5 * noise2(p * vec2(0.34, 0.27) - uTime * vec2(0.24, 0.31))
             + 0.22 * noise2(p * 0.95 + uTime * 0.55);
      }

      void main() {
        vec3 V = cameraPosition - vWp;
        float dist = length(V);
        V /= dist;
        float e = 0.35 + dist * 0.004;
        float w = waves(vWp.xz);
        float amp = 1.05 / (1.0 + dist * 0.010);
        vec3 N = normalize(vec3((w - waves(vWp.xz + vec2(e, 0))) / e * amp, 1.0, (w - waves(vWp.xz + vec2(0, e))) / e * amp));
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);

        vec3 sky = mix(horizonColor(R), uSkyUp, smoothstep(0.0, 0.4, R.y));
        // City lights smeared into vertical streaks towards the viewer
        float az = atan(R.z, R.x);
        float col1 = pow(noise2(vec2(az * 38.0, 1.0)), 5.0);
        vec3 tint = mix(vec3(1.0, 0.62, 0.30), vec3(0.20, 0.80, 0.90), step(0.55, hash21(vec2(floor(az * 38.0), 4.0))));
        sky += tint * col1 * smoothstep(0.42, 0.02, R.y) * 1.15 * uLamp;

        float fres = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
        vec3 col = mix(vec3(0.012, 0.030, 0.055) * uLift, sky, fres);
        float glint = max(dot(R, MOON_DIR), 0.0);
        col += vec3(1.0, 0.80, 0.70) * (pow(glint, 260.0) * 1.6 + pow(glint, 28.0) * 0.20);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Tower facades: windows are laid out in metres, so they never stretch with the building. */
export function createNightTowerMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vFacade; // u (m), v (m), 1 = roof
      varying float vSeed;
      varying float vTop;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec3 scale = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz));
        vec4 wp = m * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(m) * (normal / (scale * scale)));
        vec3 meters = position * scale;
        float u = abs(normal.x) > abs(normal.z) ? meters.z : meters.x;
        vFacade = vec3(u + 200.0, meters.y, step(0.6, abs(normal.y)));
        vSeed = fract(sin(dot(m[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        vTop = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vFacade;
      varying float vSeed;
      varying float vTop;
      ${NIGHT_COMMON}

      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        vec2 cell = vec2(mix(1.35, 2.1, vSeed), 2.9);
        vec2 g = vFacade.xy / cell;
        vec2 id = floor(g), f = fract(g);
        vec2 fw = fwidth(g);
        float blur = clamp(max(fw.x, fw.y) * 1.4, 0.0, 1.0);

        vec2 pad = vec2(0.10, 0.20);
        vec2 aa = fw * 0.75 + 0.01;
        float pane = smoothstep(pad.x - aa.x, pad.x + aa.x, f.x) * smoothstep(pad.x - aa.x, pad.x + aa.x, 1.0 - f.x)
                   * smoothstep(pad.y - aa.y, pad.y + aa.y, f.y) * smoothstep(0.08 - aa.y, 0.08 + aa.y, 1.0 - f.y);

        float r = hash21(id + vSeed * 91.0);
        float floorOn = hash21(vec2(id.y, vSeed * 57.0));
        float occupancy = 0.10 + 0.24 * vSeed + step(0.90, floorOn) * 0.40;
        float on = step(1.0 - occupancy, r);
        vec3 warm = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.64), hash21(id + 5.0));
        vec3 lamp = mix(warm, vec3(0.62, 0.84, 1.0), step(0.80, hash21(id + vSeed * 13.0)));
        float level = 0.35 + 0.75 * hash21(id + 21.0);
        vec3 windows = mix(lamp * on * level * pane, vec3(0.95, 0.72, 0.50) * occupancy * 0.36, blur);

        vec3 R = reflect(-V, N);
        vec3 skyR = mix(horizonColor(R), uSkyUp * 0.88, smoothstep(0.0, 0.45, R.y));
        float fres = 0.10 + 0.75 * pow(1.0 - max(dot(N, V), 0.0), 3.5);
        vec3 wall = mix(vec3(0.050, 0.060, 0.090), vec3(0.090, 0.080, 0.085), vSeed);
        vec3 lit = wall * uLift * (0.75 + 1.6 * max(dot(N, MOON_DIR), 0.0));
        vec3 col = mix(lit, skyR, fres * mix(0.35, 1.0, pane * (1.0 - blur)));
        col += windows * 0.95 * uLamp;
        // A few towers carry slim architectural light at the crown
        float accent = step(0.62, fract(vSeed * 7.3));
        vec3 accentCol = mix(vec3(0.10, 0.80, 0.82), vec3(1.0, 0.42, 0.30), step(0.5, fract(vSeed * 19.0)));
        col += accentCol * accent * smoothstep(0.80, 0.98, vTop) * 0.34 * uLamp;

        vec3 roof = uLift * vec3(0.045, 0.052, 0.080) * (0.8 + 1.3 * max(dot(N, MOON_DIR), 0.0));
        col = mix(col, roof, vFacade.z);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Vertex-coloured instanced props (trees, boulders). Instance attribute `aRoad` as in the rock shader. */
export function createNightPropMaterial(sway: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 }, uSway: { value: sway } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSway;
      attribute vec3 color;
      attribute float aRoad;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying float vRoad;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float s = uSway * max(position.y, 0.0);
        wp.x += sin(uTime * 1.3 + wp.z * 0.15 + position.y) * s;
        wp.z += cos(uTime * 1.1 + wp.x * 0.15) * s * 0.6;
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vCol = color;
        vRoad = aRoad;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying float vRoad;
      ${NIGHT_COMMON}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        vec3 light = uAmb * 0.96 * (0.55 + 0.40 * N.y);
        light += SUN_COL * max(dot(N, MOON_DIR), 0.0) * 1.1;
        light += uLamp * vec3(1.75, 0.98, 0.46) * exp(-max(vRoad, 0.0) / 17.0) * 0.65;
        float rim = pow(1.0 - abs(dot(N, V)), 3.0) * max(dot(-V, MOON_DIR), 0.0);
        vec3 col = vCol * (0.75 + 0.5 * noise3(vWp * 1.7)) * light + vec3(0.55, 0.40, 0.44) * rim * 0.30;
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Soft additive halos drawn as one Points object. Attributes: aColor (vec3), aSize (metres), aBlink (0..1). */
export function createGlowPointsMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 }, uViewH: { value: 720 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uViewH;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBlink;
      varying vec3 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float blink = mix(1.0, smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(uTime * 2.4 + position.x)), aBlink);
        vCol = aColor * blink * exp(mv.z * 0.0016) * smoothstep(1.0, 9.0, -mv.z);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(aSize * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 1.0), 260.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = max(1.0 - r, 0.0);
        gl_FragColor = vec4(vCol * (a * a * 0.42 + pow(a, 9.0) * 1.3), 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
