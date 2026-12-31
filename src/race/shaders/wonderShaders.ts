import * as THREE from 'three';
import { ALPINE_COMMON } from './alpineShaders';
import { DUSK_COMMON } from './duskShaders';
import { NIGHT_COMMON } from './nightShaders';
import { SKY_UNIFORMS } from './mood';

/** Bark of the World Tree. `uv.x` is metres along the limb, `uv.y` 0..1 around it. */
export function createWorldTreeBarkMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec2 vUv;
      ${DUSK_COMMON}
      void main() {
        float a = vUv.y * 6.28318;
        vec3 q = vec3(cos(a) * 5.0, sin(a) * 5.0, vUv.x * 0.07);
        q.xy += (noise2(vec2(vUv.x * 0.05, a)) - 0.5) * 1.8;
        float ridge = abs(noise3(q) * 2.0 - 1.0);
        float fine = noise3(q * vec3(4.0, 4.0, 9.0));
        float h = ridge * 1.5 + fine * 0.5;

        vec3 N = normalize(vN);
        // Bump from screen-space slope of the ridge pattern
        vec3 dpx = dFdx(vWp), dpy = dFdy(vWp);
        vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
        float det = dot(dpx, r1);
        float dist = length(cameraPosition - vWp);
        vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
        N = normalize(abs(det) * N - g * 0.55 * (1.0 - smoothstep(60.0, 220.0, dist)));

        vec3 bark = mix(vec3(0.145, 0.105, 0.085), vec3(0.50, 0.385, 0.29), smoothstep(0.05, 0.75, ridge));
        bark *= 0.78 + 0.44 * fine;
        float moss = smoothstep(0.15, 0.75, N.y + (fbmFast(vWp.xz * 0.09) - 0.5) * 1.3) * (1.0 - smoothstep(40.0, 120.0, vWp.y) * 0.6);
        bark = mix(bark, mix(vec3(0.15, 0.21, 0.07), vec3(0.34, 0.39, 0.13), fine), moss * 0.85);
        float occl = 0.45 + 0.55 * smoothstep(0.0, 0.5, ridge);
        vec3 col = bark * duskLight(N, occl);
        // Sap light breathing up through the deepest furrows
        float vein = smoothstep(0.07, 0.0, ridge) * (1.0 - smoothstep(90.0, 260.0, dist) * 0.7) * smoothstep(0.52, 0.78, noise2(vec2(a * 1.5, vUv.x * 0.03 - uTime * 0.10)));
        col += vec3(1.0, 0.66, 0.24) * vein * (0.85 + 1.2 * uNight);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Petals drifting under the World Tree; wraps around the camera and fades away from \`center\`. */
export function createPetalMaterial(center: THREE.Vector3, reach: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 }, uViewH: { value: 720 }, uCenter: { value: center }, uReach: { value: reach } },
    vertexShader: /* glsl */ `
      uniform float uTime, uViewH, uReach;
      uniform vec3 uCenter;
      attribute float aSeed;
      varying float vA;
      varying float vSpin;
      varying float vTint;
      void main() {
        vec3 box = vec3(90.0, 44.0, 90.0);
        vec3 p = position * box;
        p.y -= uTime * (1.2 + aSeed * 1.1);
        p.x += sin(uTime * 0.8 + aSeed * 40.0) * 2.2 + uTime * 1.6;
        p.z += cos(uTime * 0.6 + aSeed * 60.0) * 2.2;
        p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = smoothstep(1.5, 5.0, -mv.z) * (1.0 - smoothstep(26.0, 44.0, -mv.z)) * (1.0 - smoothstep(uReach * 0.6, uReach, distance(p.xz, uCenter.xz)));
        vSpin = uTime * (1.0 + aSeed * 2.0) + aSeed * 30.0;
        vTint = aSeed;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vA <= 0.0 ? 0.0 : clamp((0.16 + aSeed * 0.12) * uViewH / -mv.z, 1.0, 26.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying float vSpin;
      varying float vTint;
      uniform float uWhite;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float c = cos(vSpin), s = sin(vSpin);
        p = vec2(c * p.x - s * p.y, (s * p.x + c * p.y) * (1.6 + sin(vSpin * 1.7)));
        float a = smoothstep(0.46, 0.38, length(p) + p.x * 0.25);
        if (a * vA < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.60, 0.62), vTint) * (0.85 + 0.3 * p.x) * sqrt(uWhite), a * vA * 0.95);
      }
    `,
  });
}

/** Falling water on a ribbon: \`uv.y\` runs from 1 at the lip to 0 at the foot. */
/** `mist` 0..1: how far the water has turned to spray by the time it lands. */
export function createWaterfallMaterial(mist = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 }, uMist: { value: mist } },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vWp = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uMist;
      varying vec3 vWp;
      varying vec2 vUv;
      ${DUSK_COMMON}
      void main() {
        float fall = 1.0 - vUv.y;
        float speed = sqrt(fall + 0.02) * 9.0 - uTime * 1.3;
        float n = noise2(vec2(vUv.x * 11.0, speed)) * 0.6 + noise2(vec2(vUv.x * 27.0, speed * 1.8)) * 0.4;
        float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float a = edge * smoothstep(0.18 + fall * 0.22, 0.75, n + 0.18) * (1.0 - fall * 0.35);
        vec3 col = mix(vec3(0.70, 0.76, 0.84), vec3(1.05, 0.94, 0.82), n) * uWhite + vec3(0.02, 0.10, 0.16) * n * uNight;
        a = mix(a, edge * (0.25 + 0.5 * n), uMist * smoothstep(0.05, 0.7, fall)) * (1.0 - uMist * smoothstep(0.1, 1.0, fall));
        gl_FragColor = vec4(applyHaze(col, vWp), a * 0.92);
      }
    `,
  });
}

/** Night flora that makes its own light. \`aGlow\` 0..1 marks the luminous parts. */
export function createGlowFloraMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGlow;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying vec3 vLocal;
      varying float vGlow;
      varying float vSeed;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vCol = color;
        vLocal = position;
        vGlow = aGlow;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vCol;
      varying vec3 vLocal;
      varying float vGlow;
      varying float vSeed;
      ${NIGHT_COMMON}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        if (dot(N, V) < 0.0) N = -N;
        vec3 hue = vSeed < 0.45 ? vec3(0.16, 0.78, 0.86) : vSeed < 0.8 ? vec3(0.50, 0.36, 1.0) : vec3(1.0, 0.38, 0.66);
        vec3 light = uAmb * 0.96 * (0.55 + 0.40 * N.y) + SUN_COL * max(dot(N, MOON_DIR), 0.0);
        float breathe = 0.78 + 0.22 * sin(uTime * 0.9 + vSeed * 40.0);
        float spots = smoothstep(0.66, 0.74, noise3(vLocal * 4.6 + vSeed * 9.0));
        float rim = pow(1.0 - abs(dot(N, V)), 2.5);
        vec3 col = vCol * light * 0.8;
        col += hue * breathe * (vGlow * 1.05 + spots * (1.0 - vGlow) * 0.9 + rim * 0.35);
        // Light from the gills falling on the stalk and the ground side
        col += hue * 0.35 * smoothstep(1.4, -0.2, vLocal.y) * breathe;
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Whales of light. \`aTail\` 0..1 grows towards the flukes, \`aFlap\` is signed reach along a fin. */
export function createSkyWhaleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aTail;
      attribute float aFlap;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vLocal;
      void main() {
        vec3 p = position;
        float beat = uTime * 0.95 + modelMatrix[3].x * 0.004;
        p.y += sin(beat - aTail * 2.0) * aTail * aTail * 8.5 + sin(beat) * 0.6;
        p.y += sin(beat + 0.9) * aFlap * 0.42;
        vLocal = position;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec3 vLocal;
      ${NIGHT_COMMON}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        float rim = pow(1.0 - abs(dot(N, V)), 1.7);
        vec3 deep = mix(vec3(0.05, 0.13, 0.40), vec3(0.16, 0.10, 0.46), smoothstep(-20.0, 24.0, vLocal.z));
        vec3 edge = mix(vec3(0.30, 0.92, 1.0), vec3(0.74, 0.56, 1.0), smoothstep(-24.0, 26.0, vLocal.z));
        // Throat pleats
        float pleat = smoothstep(0.55, 0.95, sin(vLocal.x * 3.4) * 0.5 + 0.5) * smoothstep(-1.0, -3.5, vLocal.y) * smoothstep(-2.0, 10.0, vLocal.z);
        // Constellations on the back, twinkling
        vec2 cell = vLocal.zx * vec2(0.85, 0.85);
        vec2 id = floor(cell), f = fract(cell) - 0.5;
        float r = hash21(id + 3.0);
        float star = step(0.60, r) * smoothstep(0.26, 0.0, length(f - (vec2(hash21(id + 9.0), hash21(id + 17.0)) - 0.5) * 0.5));
        star *= (0.55 + 0.45 * sin(uTime * 2.0 + r * 60.0)) * smoothstep(-2.5, 0.5, vLocal.y);
        float flow = fbmFast(vec2(vLocal.z * 0.08 + uTime * 0.05, vLocal.y * 0.16 + vLocal.x * 0.05));
        vec3 col = deep * (0.7 + flow) + edge * (rim * 1.05 + pleat * 0.45 + smoothstep(0.52, 0.72, flow) * 0.30) + vec3(0.92, 0.97, 1.0) * star * 1.5;
        float alpha = clamp(0.42 + rim * 0.55 + star + pleat * 0.3, 0.0, 0.96);
        float d = length(cameraPosition - vWp);
        gl_FragColor = vec4(mix(col, horizonColor(-V), 0.45 * (1.0 - exp(-d * 0.0016))), alpha);
      }
    `,
  });
}

/** Weathered bone with snow lying on every upward face. */
export function createBoneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...SKY_UNIFORMS },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWp;
      varying vec3 vN;
      ${ALPINE_COMMON}
      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        float dist = length(cameraPosition - vWp);
        float grain = noise3(vWp * vec3(0.9, 0.5, 0.9)) * 0.6 + noise3(vWp * vec3(3.4, 1.4, 3.4)) * 0.4;
        float crack = smoothstep(0.045, 0.0, abs(noise3(vWp * vec3(1.3, 0.35, 1.3) + 7.0) - 0.5));
        vec3 bone = mix(vec3(0.50, 0.44, 0.35), vec3(0.88, 0.83, 0.72), smoothstep(0.2, 0.75, grain));
        bone *= 1.0 - crack * 0.16;
        vec3 col = bone * duskLight(N, 0.62 + 0.38 * smoothstep(-0.6, 0.4, N.y));
        float cover = smoothstep(0.52, 0.74, N.y + (grain - 0.5) * 0.45);
        col = mix(col, snowColor(N, vWp, 1.0, dist), cover);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}

/** Glacial crystal: bright facets, blue depth and light gathered in the heart of each prism. */
export function createCrystalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aAlong;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vAlong;
      varying float vSeed;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vAlong = aAlong;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vAlong;
      varying float vSeed;
      ${ALPINE_COMMON}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWp);
        float facing = abs(dot(N, V));
        vec3 R = reflect(-V, N);
        // Refracted view into the prism: clouds and fractures shift as the camera moves
        vec3 inside = vWp - V * 3.0 / (0.35 + facing);
        float cloud = noise3(inside * vec3(0.10, 0.03, 0.10)) * 0.65 + noise3(inside * vec3(0.5, 0.12, 0.5)) * 0.35;
        float frac = smoothstep(0.018, 0.0, abs(noise3(inside * 0.24 + 5.0) - 0.5));
        vec3 body = mix(vec3(0.06, 0.26, 0.50), vec3(0.42, 0.80, 0.94), smoothstep(0.25, 0.75, cloud));
        body = mix(body, vec3(0.58, 0.48, 0.92), smoothstep(0.55, 0.9, noise2(vec2(vSeed * 30.0, vAlong * 3.0))) * 0.45);
        body += vec3(0.45, 0.75, 0.95) * frac * 0.12;
        body += vec3(0.25, 0.70, 0.95) * pow(1.0 - vAlong, 2.0) * (0.45 + 0.12 * sin(uTime * 0.8 + vSeed * 20.0));
        vec3 sky = mix(horizonColor(R), uSkyUp * vec3(1.2, 1.16, 1.128), smoothstep(-0.1, 0.6, R.y));
        vec3 col = mix(body * (0.72 + 0.5 * smoothstep(-0.2, 0.9, dot(N, SUN_DIR))), sky, 0.10 + 0.72 * pow(1.0 - facing, 3.0));
        col += SUN_COL * pow(max(dot(R, SUN_DIR), 0.0), 40.0) * 1.3;
        // Sun shining through towards the viewer
        col += vec3(0.50, 0.78, 0.90) * pow(max(dot(-V, SUN_DIR), 0.0), 4.0) * 0.45 * uWhite;
        col = mix(col, vec3(0.93, 0.96, 1.0) * duskLight(N, 1.0), smoothstep(0.80, 0.95, N.y) * 0.8);
        gl_FragColor = vec4(applyHaze(col, vWp), 1.0);
      }
    `,
  });
}
