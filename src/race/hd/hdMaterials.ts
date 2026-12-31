import * as THREE from 'three';
import { DUSK_COMMON } from '../shaders/duskShaders';
import { SKY_UNIFORMS } from '../shaders/mood';
import { HdTextures } from './hdTextures';

/** The engine's sun shadow map, so custom scenery materials can receive it too. */
const SHADOW_UNIFORMS = {
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
};

export function linkSunShadow(sun: THREE.DirectionalLight) {
  SHADOW_UNIFORMS.uShadowMap.value = sun.shadow.map?.texture ?? null;
  SHADOW_UNIFORMS.uShadowMat.value = sun.shadow.matrix;
  SHADOW_UNIFORMS.uShadowOn.value = sun.shadow.map ? 1 : 0;
}

const uniforms = (own: Record<string, THREE.IUniform>) => ({ ...SKY_UNIFORMS, ...SHADOW_UNIFORMS, uTime: { value: 0 }, ...own });

/**
 * Light is summed in linear space from the colours of the active mood and filmed at the end, unlike
 * the flat display-space light of the standard scenery.
 */
const HD_COMMON = /* glsl */ `
  #include <packing>
  ${DUSK_COMMON}
  uniform highp sampler2D uShadowMap;
  uniform mat4 uShadowMat;
  uniform float uShadowOn;

  vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

  float sunShadow(vec3 wp, vec3 N) {
    if (uShadowOn < 0.5) return 1.0;
    vec3 s = (uShadowMat * vec4(wp + N * 0.22, 1.0)).xyz;
    vec2 q = abs(s.xy - 0.5);
    float edge = max(q.x, q.y);
    if (edge > 0.499 || s.z > 1.0) return 1.0;
    float a = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 r = vec2(cos(a), sin(a)) * 0.00085;
    float z = s.z - 0.0009, lit = 0.0;
    lit += step(z, unpackRGBAToDepth(texture2D(uShadowMap, s.xy + r)));
    lit += step(z, unpackRGBAToDepth(texture2D(uShadowMap, s.xy - r)));
    lit += step(z, unpackRGBAToDepth(texture2D(uShadowMap, s.xy + vec2(r.y, -r.x) * 0.55)));
    lit += step(z, unpackRGBAToDepth(texture2D(uShadowMap, s.xy + vec2(-r.y, r.x) * 0.55)));
    return mix(lit * 0.25, 1.0, smoothstep(0.42, 0.499, edge));
  }

  vec3 hdSun() { return toLin(SUN_COL) * 1.5; }
  vec3 hdSky(vec3 N, float ao) {
    vec3 sky = toLin(uAmb);
    sky = mix(sky, vec3(dot(sky, vec3(0.25, 0.55, 0.2))), 0.35 * (1.0 - uNight)) * (1.35 + 0.55 * N.y);
    // Glow of the bright side of the horizon, and light bounced off the ground
    vec3 side = toLin(uHzB) * 0.20 * max(dot(N, normalize(vec3(SUN_DIR.x, 0.25, SUN_DIR.z))), 0.0);
    vec3 bounce = hdSun() * vec3(0.075, 0.06, 0.04) * (0.6 - 0.4 * N.y);
    return (sky + side + bounce) * ao;
  }
  vec3 film(vec3 x) {
    x *= 0.92;
    x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    return pow(x, vec3(1.0 / 2.2));
  }
  // Normal map on a surface whose texture axes are only known through the change of uv on screen
  vec3 bumped(vec3 N, vec3 wp, vec2 uv, vec3 t, float k) {
    vec3 p1 = dFdx(wp), p2 = dFdy(wp);
    vec2 u1 = dFdx(uv), u2 = dFdy(uv);
    vec3 a = cross(p2, N), b = cross(N, p1);
    vec3 T = a * u1.x + b * u2.x, B = a * u1.y + b * u2.y;
    float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
    t = t * 2.0 - 1.0;
    return normalize(N * t.z + (T * t.x + B * t.y) * s * k);
  }
`;

const WORLD_VERTEX = /* glsl */ `
  #ifdef USE_INSTANCING
    #define WORLD (modelMatrix * instanceMatrix)
  #else
    #define WORLD modelMatrix
  #endif
`;

/** Cliffs, turf, worn paths and beach. `bare` leaves out everything but rock, for loose boulders. */
export function createHdTerrain(tex: HdTextures, bare = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    defines: bare ? { BARE: '' } : {},
    uniforms: uniforms({
      uCliff: { value: tex.cliff }, uCliffN: { value: tex.cliff_n }, uGround: { value: tex.ground }, uGroundN: { value: tex.ground_n },
      uPath: { value: tex.path }, uPathN: { value: tex.path_n },
    }),
    vertexShader: /* glsl */ `
      ${WORLD_VERTEX}
      attribute float aRoad;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vRoad;
      void main() {
        vec4 wp = WORLD * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(WORLD) * normal);
        vRoad = aRoad;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uCliff, uCliffN, uGround, uGroundN, uPath, uPathN;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vRoad;
      ${HD_COMMON}

      void main() {
        vec3 G = normalize(vN);
        if (!gl_FrontFacing) G = -G;
        vec3 N = G;
        float dist = length(cameraPosition - vWp);
        float far = smoothstep(60.0, 260.0, dist);
        float big = fbmFast(vWp.xz * 0.035);
        float mid = noise2(vWp.xz * 0.32);

        // How much of the surface is wall and how much is floor, broken up by the scans themselves
        vec3 turf = texture2D(uGround, vWp.xz / 7.3).rgb;
        #ifdef BARE
          float flatness = 0.0;
        #else
          float flatness = smoothstep(0.66, 0.80, G.y + (mid - 0.5) * 0.14 + (turf.g - 0.4) * 0.16);
        #endif

        vec3 wall = vec3(0.0), wallN = G;
        if (flatness < 0.995) {
          vec2 w = pow(abs(G.xz) + 0.02, vec2(3.0));
          w /= w.x + w.y;
          #ifdef BARE
            const float S = 6.5;
          #else
            const float S = 15.0;
          #endif
          vec2 ux = vWp.zy / S, uz = vWp.xy / S + 0.37;
          vec3 cx = texture2D(uCliff, ux).rgb, cz = texture2D(uCliff, uz).rgb;
          vec3 nx = texture2D(uCliffN, ux).xyz * 2.0 - 1.0, nz = texture2D(uCliffN, uz).xyz * 2.0 - 1.0;
          wall = toLin(cx * w.x + cz * w.y);
          // A second, larger copy hides the repeat on tall faces
          vec3 macro = texture2D(uCliff, (w.x > 0.5 ? vWp.zy : vWp.xy) / (S * 4.3) + 0.21).rgb;
          wall *= mix(vec3(1.0), toLin(macro) / vec3(0.38, 0.28, 0.21), 0.55);
          wall = mix(wall, vec3(dot(wall, vec3(0.4, 0.45, 0.15))) * vec3(1.10, 1.0, 0.86), 0.45);
          // Rain streaks and lichen
          float streak = noise2(vec2((vWp.x + vWp.z) * 0.8, vWp.y * 0.07));
          wall *= 0.62 + 0.55 * streak;
          wall = mix(wall, vec3(0.085, 0.095, 0.04), smoothstep(0.55, 0.8, big + 0.25 * G.y) * 0.45);
          vec3 mn = texture2D(uCliffN, (w.x > 0.5 ? vWp.zy : vWp.xy) / (S * 4.3) + 0.21).xyz * 2.0 - 1.0;
          nx.xy += mn.xy * 1.1; nz.xy += mn.xy * 1.1;
          nx = vec3(nx.xy * 1.5 + G.zy, abs(nx.z) * G.x);
          nz = vec3(nz.xy * 1.5 + G.xy, abs(nz.z) * G.z);
          wallN = normalize(nx.zyx * w.x + nz * w.y);
        }

        vec3 floorC = vec3(0.0), floorN = G;
        #ifndef BARE
        if (flatness > 0.005) {
          vec2 up = vWp.xz / 3.4;
          vec3 path = texture2D(uPath, up).rgb;
          vec3 turfFar = texture2D(uGround, vWp.zx / 47.0).rgb;
          vec3 grass = toLin(turf) * mix(vec3(1.0), toLin(turfFar) / vec3(0.16, 0.13, 0.02), 0.4);
          // Dry coastal turf: less yellow-green than the scan
          float lum = dot(grass, vec3(0.35, 0.6, 0.05));
          grass = mix(lum * vec3(0.95, 1.05, 0.42), lum * vec3(1.55, 1.15, 0.52), smoothstep(0.34, 0.62, big + (mid - 0.5) * 0.3)) * 0.95;
          vec3 dirt = toLin(path) * vec3(1.12, 1.0, 0.82);
          vec3 sand = dot(toLin(path), vec3(0.33)) * vec3(2.3, 1.75, 1.15) + vec3(0.10, 0.075, 0.05);
          float beach = 1.0 - smoothstep(2.0, 3.6, vWp.y + (big - 0.5) * 2.6);
          float worn = (1.0 - smoothstep(1.0, 9.0, vRoad + mid * 4.0)) * 0.9;
          worn = max(worn, smoothstep(0.56, 0.72, noise2(vWp.xz * 0.11 + 9.0)) * 0.6);
          floorC = mix(mix(grass, dirt, worn), sand, beach);
          vec3 tn = mix(texture2D(uGroundN, vWp.xz / 7.3).xyz, texture2D(uPathN, up).xyz, max(worn, beach)) * 2.0 - 1.0;
          floorN = normalize(vec3(tn.xy * 1.3 * (1.0 - far * 0.7) + G.xz, abs(tn.z) * G.y).xzy);
        }
        #endif
        vec3 albedo = mix(wall, floorC, flatness);
        N = normalize(mix(wallN, floorN, flatness));

        float wet = 1.0 - smoothstep(0.25, 1.25, vWp.y);
        #ifndef BARE
          albedo *= 1.0 - wet * 0.55;
        #endif
        float ndl = max(dot(N, SUN_DIR), 0.0) * smoothstep(-0.05, 0.12, dot(G, SUN_DIR));
        float ao = 0.55 + 0.45 * smoothstep(0.10, 0.42, dot(albedo, vec3(0.6)) + 0.12);
        vec3 lin = albedo * (hdSun() * ndl * (ndl > 0.0 ? sunShadow(vWp, G) : 1.0) + hdSky(N, ao));
        vec3 col = film(lin);

        #ifndef BARE
          float swash = 0.34 + 0.30 * sin(uTime * 0.7 + noise2(vWp.xz * 0.05) * 9.0);
          float foam = smoothstep(0.20, 0.0, abs(vWp.y - swash)) * smoothstep(0.30, 0.62, noise2(vWp.xz * 0.9 + uTime * 0.2));
          col = mix(col, vec3(1.0, 0.90, 0.80) * uWhite, foam * 0.75);
          col += vec3(0.05, 0.55, 0.72) * foam * uNight;
        #endif
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Bark of the World Tree: `uv.x` metres along the limb, `uv.y` around it, `aGirth` tiles around. */
export function createHdBark(tex: HdTextures): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms({ uBark: { value: tex.bark }, uBarkN: { value: tex.bark_n } }),
    vertexShader: /* glsl */ `
      attribute float aGirth;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vUv = vec3(uv.y * aGirth, uv.x, uv.y);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uBark, uBarkN;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vUv;
      ${HD_COMMON}
      void main() {
        vec3 G = normalize(vN);
        vec2 uv = vec2(vUv.x, vUv.y / 9.0);
        vec2 uv2 = uv * vec2(1.0, 0.83) + vec2(0.47, 0.36);
        float swap = smoothstep(0.42, 0.58, noise2(vec2(vUv.x * 1.3, vUv.y * 0.11) + 4.0));
        vec3 t = mix(texture2D(uBark, uv).rgb, texture2D(uBark, uv2).rgb, swap);
        vec3 fine = texture2D(uBark, uv * vec2(3.0, 3.0) + 0.31).rgb;
        float dist = length(cameraPosition - vWp);
        float near = 1.0 - smoothstep(25.0, 90.0, dist);
        vec3 N = bumped(G, vWp, uv, mix(texture2D(uBarkN, uv).xyz, texture2D(uBarkN, uv2).xyz, swap), 1.8);
        N = bumped(N, vWp, uv * 3.0, texture2D(uBarkN, uv * 3.0 + 0.31).xyz, 0.7 * near);

        vec3 bark = toLin(t) * mix(1.0, dot(fine, vec3(0.9)) + 0.15, 0.6);
        bark = mix(bark, dot(bark, vec3(0.33)) * vec3(1.35, 0.98, 0.70), 0.55) * (0.75 + 0.8 * noise2(vec2(vUv.x * 0.9, vUv.y * 0.05)));
        float rough = fbmFast(vWp.xz * 0.09 + vWp.y * 0.03);
        float moss = smoothstep(0.25, 0.8, N.y + (rough - 0.5) * 1.4) * (1.0 - smoothstep(40.0, 120.0, vWp.y) * 0.7);
        bark = mix(bark, vec3(0.075, 0.105, 0.022) * (0.5 + 2.2 * dot(fine, vec3(0.33))), moss * 0.8);

        float deep = smoothstep(0.12, 0.42, dot(t, vec3(0.33)));
        float ndl = max(dot(N, SUN_DIR), 0.0) * smoothstep(-0.05, 0.12, dot(G, SUN_DIR));
        vec3 lin = bark * (hdSun() * ndl * (ndl > 0.0 ? sunShadow(vWp, G) : 1.0) + hdSky(N, 0.35 + 0.65 * deep));
        // Sap light deep in the furrows, stronger after dark
        float pulse = smoothstep(0.55, 0.80, noise2(vec2(vUv.z * 9.0, vUv.y * 0.03 - uTime * 0.10)));
        lin += vec3(1.0, 0.36, 0.05) * smoothstep(0.20, 0.09, dot(t, vec3(0.33))) * pulse * (1.0 - moss) * (0.30 + 2.2 * uNight);
        gl_FragColor = vec4(applyHaze(film(lin), vWp), 1.0);
      }
    `,
  });
}

/**
 * Trunks, fronds and cards of real leaves. Cards carry `aCard` = 1 and an atlas `uv`; everything else
 * is plain vertex colour. `tint` repaints the scan, keeping its light and dark;
 * `alt` is a second colour that some of the branches wear; `body` is how much leaves fill out far away.
 */
export function createHdFlora(map: THREE.Texture, o: { sway: number; trans: number; tint?: THREE.Color; tintUp?: THREE.Color; alt?: THREE.Color; glow?: number; body?: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    defines: o.tint ? { TINTED: '' } : {},
    uniforms: uniforms({
      uMap: { value: map }, uSway: { value: o.sway }, uTrans: { value: o.trans }, uGlow: { value: o.glow ?? 0 },
      uTint: { value: o.tint ?? new THREE.Color(1, 1, 1) }, uTintUp: { value: o.tintUp ?? o.tint ?? new THREE.Color(1, 1, 1) },
      uAlt: { value: o.alt ?? new THREE.Color() }, uAltOn: { value: o.alt ? 1 : 0 }, uBody: { value: o.body ?? 0.32 },
    }),
    vertexShader: /* glsl */ `
      ${WORLD_VERTEX}
      uniform float uTime;
      uniform float uSway;
      attribute vec3 color;
      attribute float aCard;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying vec3 vUv;
      varying float vAlt;
      void main() {
        vec4 origin = WORLD * vec4(0.0, 0.0, 0.0, 1.0);
        float seed = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vec4 wp = WORLD * vec4(position, 1.0);
        float s = uSway * max(position.y, 0.0);
        wp.x += (sin(uTime * 1.5 + origin.x * 0.09) + 0.5 * sin(uTime * 3.1 + position.x * 1.4)) * s;
        wp.z += cos(uTime * 1.2 + origin.z * 0.09) * s * 0.6;
        // Leaves flutter on their own
        wp.xyz += aCard * uSway * 1.6 * sin(uTime * 2.6 + wp.xyz * 0.9);
        vWp = wp.xyz;
        vN = normalize(mat3(WORLD) * normal);
        vCol = color * mix(vec3(0.72, 0.84, 0.80), vec3(1.25, 1.10, 0.90), seed);
        vUv = vec3(uv, aCard);
        // Whole boughs lean to one colour or the other, single branches vary around it
        vAlt = clamp(0.5 + 0.9 * sin(origin.x * 0.045 + origin.y * 0.05) * cos(origin.z * 0.05 - origin.y * 0.02) + (seed - 0.5) * 0.8, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTrans;
      uniform float uGlow;
      uniform vec3 uTint, uTintUp, uAlt;
      uniform float uAltOn, uBody;
      varying float vAlt;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying vec3 vUv;
      ${HD_COMMON}
      void main() {
        vec3 N = normalize(vN);
        vec3 albedo = toLin(vCol);
        float alpha = 1.0;
        if (vUv.z > 0.5) {
          vec4 t = texture2D(uMap, vUv.xy);
          // Leaves thin out in the smaller mipmaps; give them their body back
          vec2 px = fwidth(vUv.xy) * 1024.0;
          float a = t.a * (1.0 + uBody * max(0.0, log2(max(px.x, px.y))));
          alpha = clamp((a - 0.42) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0);
          if (alpha < 0.08) discard;
          vec3 leaf = toLin(t.rgb / max(t.a, 0.05));
          #ifdef TINTED
            float l = dot(leaf, vec3(0.3, 0.6, 0.1));
            leaf = mix(mix(uTint, uTintUp, clamp(N.y * 0.5 + 0.5, 0.0, 1.0)), uAlt, uAltOn * vAlt) * (0.25 + 5.5 * l);
          #endif
          albedo = leaf * vCol;
        } else {
          albedo *= 0.75 + 0.5 * noise3(vWp * vec3(6.0, 2.0, 6.0));
        }
        vec3 V = normalize(cameraPosition - vWp);
        float shade = sunShadow(vWp, N);
        float wrap = max((dot(N, SUN_DIR) + 0.25) / 1.25, 0.0);
        // Light passing through the leaf towards the eye
        float through = uTrans * vUv.z * (0.30 * max(dot(-N, SUN_DIR) + 0.35, 0.0) + 1.1 * pow(max(dot(-V, SUN_DIR), 0.0), 5.0));
        vec3 lin = albedo * (hdSun() * wrap * shade + hdSky(N, 0.45 + 0.55 * smoothstep(-0.9, 0.7, N.y)));
        lin += albedo * hdSun() * vec3(1.15, 1.1, 0.5) * through * mix(0.35, 1.0, shade);
        lin += albedo * uGlow * uNight * (0.7 + 0.8 * noise3(vWp * 0.05));
        gl_FragColor = vec4(applyHaze(film(lin), vWp), alpha);
      }
    `,
  });
}

/** Same houses as the standard village: photographed plaster and tiles, windows set into the wall. */
export function createHdHouse(tex: HdTextures): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms({ uTiles: { value: tex.tiles }, uTilesN: { value: tex.tiles_n }, uPlaster: { value: tex.plaster }, uPlasterN: { value: tex.plaster_n } }),
    vertexShader: /* glsl */ `
      attribute float aRoof;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vWall;
      varying vec2 vSlope;
      varying float vRoof;
      varying float vSeed;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        bool side = abs(normal.x) > abs(normal.z);
        vWall = vec2((side ? position.z : position.x) + 50.0, position.y);
        vSlope = side ? vec2(position.z, position.x * 1.15 * sign(normal.x)) : vec2(position.x, position.z * 1.15 * sign(normal.z));
        vRoof = aRoof;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTiles, uTilesN, uPlaster, uPlasterN;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vWall;
      varying vec2 vSlope;
      varying float vRoof;
      varying float vSeed;
      ${HD_COMMON}
      float band(float x, float lo, float hi, float aa) { return smoothstep(lo - aa, lo + aa, x) * smoothstep(hi + aa, hi - aa, x); }
      void main() {
        vec3 G = normalize(vN), N = G;
        vec3 V = normalize(cameraPosition - vWp);
        vec3 albedo, glow = vec3(0.0);
        float ao = 1.0;
        if (vRoof > 0.5) {
          vec2 uv = vec2(vSlope.x, -vSlope.y) / 4.2;
          albedo = toLin(texture2D(uTiles, uv).rgb) * (0.7 + 0.6 * noise3(vWp * 0.5));
          albedo = mix(albedo, vec3(dot(albedo, vec3(0.4))) * vec3(1.2, 0.95, 0.75), 0.35 + 0.25 * vSeed);
          N = bumped(G, vWp, uv, texture2D(uTilesN, uv).xyz, 1.4);
        } else {
          vec2 uv = vWall / 5.5 + vSeed * 7.0;
          vec3 p = texture2D(uPlaster, uv).rgb;
          vec3 paintC = vSeed < 0.35 ? vec3(0.86, 0.80, 0.70) : vSeed < 0.6 ? vec3(0.84, 0.66, 0.43) : vSeed < 0.8 ? vec3(0.80, 0.54, 0.42) : vec3(0.90, 0.76, 0.62);
          float kept = smoothstep(0.50, 0.72, p.g);
          albedo = toLin(p) * mix(vec3(0.95, 0.80, 0.62), toLin(paintC) * 1.15, kept);
          // Damp and dirt climbing from the ground, and drips under the eaves
          albedo *= 0.55 + 0.45 * smoothstep(-0.2, 2.6, vWall.y + noise2(vWall * 1.3) * 1.4);
          albedo *= 0.80 + 0.30 * noise2(vec2(vWall.x * 1.7, vWall.y * 0.16));
          N = bumped(G, vWp, uv, texture2D(uPlasterN, uv).xyz, 0.8);

          vec2 g = vWall / vec2(2.7, 3.1);
          vec2 id = floor(g), f = fract(g);
          vec2 aa = fwidth(g) * 0.7 + 0.006;
          float vis = 1.0 - smoothstep(0.25, 0.7, max(aa.x, aa.y));
          float has = step(0.22, hash21(id + vSeed * 37.0)) * step(0.0, id.y) * vis;
          float rows = band(f.y, 0.30, 0.76, aa.y) * has;
          float sill = band(f.y, 0.265, 0.30, aa.y) * band(f.x, 0.32, 0.68, aa.x) * has;
          float hole = band(f.x, 0.36, 0.64, aa.x) * rows;
          float shut = band(f.x, 0.21, 0.79, aa.x) * rows * (1.0 - hole);
          vec3 shutter = fract(vSeed * 9.0) < 0.5 ? vec3(0.035, 0.085, 0.070) : vec3(0.05, 0.085, 0.14);
          shutter *= 0.65 + 0.5 * step(0.35, fract(f.y * 26.0)) * smoothstep(0.03, 0.01, aa.y) + 0.25;
          albedo = mix(albedo, shutter, shut * 0.95);
          albedo = mix(albedo, vec3(0.55, 0.49, 0.40), sill);
          // Shade cast by the reveal and the open shutters
          ao *= 1.0 - 0.55 * has * band(f.y, 0.24, 0.79, 0.03) * band(f.x, 0.17, 0.83, 0.03) * (1.0 - hole) * 0.6;
          float bars = max(band(f.x, 0.492, 0.508, aa.x), band(f.y, 0.525, 0.540, aa.y));
          float glass = hole * (1.0 - bars);
          vec3 R = reflect(-V, G);
          vec3 mirror = toLin(horizonColor(R)) * (0.10 + 0.75 * pow(1.0 - max(dot(G, V), 0.0), 4.0));
          albedo = mix(albedo, vec3(0.30, 0.27, 0.22), hole * bars);
          albedo = mix(albedo, vec3(0.012), glass);
          ao *= 1.0 - 0.7 * hole * smoothstep(0.60, 0.76, f.y);
          float lamp = step(0.66 - 0.36 * uNight, hash21(id + vSeed * 71.0)) * uLamp;
          glow = glass * mix(mirror, vec3(1.0, 0.44, 0.10) * (0.55 + 0.45 * f.y), lamp * 0.9);
        }
        float ndl = max(dot(N, SUN_DIR), 0.0) * smoothstep(-0.05, 0.1, dot(G, SUN_DIR));
        vec3 lin = albedo * (hdSun() * ndl * (ndl > 0.0 ? sunShadow(vWp, G) : 1.0) + hdSky(N, ao)) + glow;
        gl_FragColor = vec4(applyHaze(film(lin), vWp), 1.0);
      }
    `,
  });
}

/** Photographed evening sky, turned so its sun stands over the sun of the scene. */
export function createHdSky(tex: HdTextures): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 }, uSky: { value: tex.sky } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uSky;
      varying vec3 vDir;
      ${DUSK_COMMON}
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        float turn = (atan(dir.z, dir.x) - atan(SUN_DIR.z, SUN_DIR.x)) / 6.28318;
        vec3 col = textureLod(uSky, vec2(fract(0.612 + turn), clamp(asin(h) / 1.5708, 0.002, 0.998)), 0.0).rgb;
        float sd = max(dot(dir, SUN_DIR), 0.0);
        vec3 hz = horizonColor(dir);
        // Warm the scan towards the evening colours that light the land
        col = mix(col, col * vec3(1.16, 1.0, 0.86), 0.45 + 0.55 * pow(sd, 2.0));
        col = mix(hz, col, smoothstep(0.0, 0.17, h) * 0.92 + 0.0);
        col += uHalo * (pow(sd, 10.0) * 0.16 + pow(sd, 70.0) * 0.30);
        col = mix(col, uDisc, smoothstep(0.99925, 0.99955, dot(dir, SUN_DIR)));
        float az = atan(dir.z, dir.x);
        vec2 ring = vec2(cos(az), sin(az));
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

/** The painted road, over a scan of real tarmac. */
export function createHdRoad(base: THREE.MeshStandardMaterial, tex: HdTextures): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTar = { value: tex.asphalt };
    shader.uniforms.uTarN = { value: tex.asphalt_n };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTar, uTarN;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        vec2 tarUv = vec2(vMapUv.x * 22.0, vMapUv.y / 0.042) / 3.6;
        vec3 tar = texture2D(uTar, tarUv).rgb;
        float tarL = dot(tar, vec3(0.333));
        float tarBig = dot(texture2D(uTar, tarUv.yx * 0.17 + 0.4).rgb, vec3(0.333));
        float tarK = (0.55 + 0.75 * pow(tarL / 0.36, 1.5)) * mix(1.0, pow(tarBig / 0.36, 2.0), 0.7);
        // Paint is worn through where the stones stand proud
        float painted = smoothstep(0.30, 0.55, dot(texture2D(map, vMapUv).rgb, vec3(0.333)));
        diffuseColor.rgb *= vec3(1.16, 1.0, 0.84) * mix(tarK, 0.45 + 0.55 * smoothstep(0.22, 0.42, tarL), painted);`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(0.95 - 0.30 * smoothstep(0.34, 0.50, tarBig) - 0.1 * painted, 0.35, 1.0);')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `{
          vec3 tn = texture2D(uTarN, tarUv).xyz * 2.0 - 1.0;
          vec3 q1 = dFdx(-vViewPosition), q2 = dFdy(-vViewPosition);
          vec2 s1 = dFdx(tarUv), s2 = dFdy(tarUv);
          vec3 a = cross(q2, normal), b = cross(normal, q1);
          vec3 T = a * s1.x + b * s2.x, B = a * s1.y + b * s2.y;
          float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
          normal = normalize(normal * tn.z + (T * tn.x + B * tn.y) * s * 0.5 * (1.0 - smoothstep(12.0, 60.0, length(vViewPosition))));
        }`
      );
  };
  m.envMapIntensity = 0.55;
  m.customProgramCacheKey = () => 'hd-road';
  return m;
}
