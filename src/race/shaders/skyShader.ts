import * as THREE from 'three';

/**
 * High-Performance Dynamic Sunset Sky Dome Shader (60 FPS optimized):
 * - Multi-stop golden hour atmospheric gradient
 * - Glowing sunset sun disc + warm Mie halo
 * - Sculpted drifting sunset clouds (3-octave FBM, ~4x faster than V2 with crisp contrast)
 * - Distant coastal mountain island silhouettes along the horizon
 */
export function createSunsetSkyMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uZenithColor: { value: new THREE.Color('#0f1b4c') },
      uMidSkyColor: { value: new THREE.Color('#8c3568') },
      uHorizonColor: { value: new THREE.Color('#ff7b3b') },
      uSunGlowColor: { value: new THREE.Color('#ffe082') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;

      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        v += 0.55 * noise(p);
        p = p * 2.05 + vec2(11.3, 17.7);
        v += 0.30 * noise(p);
        p = p * 2.10 + vec2(5.1, 9.4);
        v += 0.15 * noise(p);
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float sunDot = max(dot(dir, uSunDir), 0.0);

        // Rich multi-stop sunset gradient
        vec3 lowHorizon = mix(vec3(1.0, 0.62, 0.34), vec3(1.0, 0.84, 0.48), sunDot * sunDot);
        vec3 col = mix(lowHorizon, uHorizonColor, smoothstep(0.0, 0.14, h));
        col = mix(col, uMidSkyColor, smoothstep(0.10, 0.42, h));
        col = mix(col, uZenithColor, smoothstep(0.34, 0.88, h));

        // Sun disc & warm Mie halo
        float haloWide = pow(sunDot, 4.0) * 0.42;
        float haloMid = pow(sunDot, 24.0) * 0.72;
        float sunDisc = smoothstep(0.9952, 0.9982, sunDot);
        col += uHorizonColor * haloWide + uSunGlowColor * haloMid + vec3(1.55, 1.4, 1.08) * sunDisc;

        // Lightweight sculpted sunset clouds (only 2 fbm3 calls total!)
        if (dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.20) * 0.95;
          vec2 drift = vec2(uTime * 0.012, uTime * 0.006);
          float baseNoise = fbm3(cloudUv * 1.25 + drift);
          float litNoise = fbm3((cloudUv + uSunDir.xz * 0.10) * 1.25 + drift);

          float density = smoothstep(0.46, 0.76, baseNoise);
          density *= smoothstep(0.03, 0.17, dir.y) * smoothstep(0.86, 0.28, dir.y);

          float shadow = clamp((baseNoise - litNoise) * 3.0 + 0.48, 0.0, 1.0);
          vec3 cloudDark = vec3(0.28, 0.17, 0.36);
          vec3 cloudMid = vec3(0.92, 0.46, 0.44);
          vec3 cloudGold = vec3(1.0, 0.88, 0.58);

          vec3 cloudCol = mix(cloudDark, cloudMid, shadow);
          cloudCol = mix(cloudCol, cloudGold, clamp(shadow * sunDot * 0.9, 0.0, 1.0));
          col = mix(col, cloudCol, density * 0.85);
        }

        // Distant coastal island silhouettes at horizon
        float azim = atan(dir.z, dir.x);
        float mtn =
          (sin(azim * 5.0 + 0.7) * 0.5 + 0.5) * 0.022 +
          (sin(azim * 13.0 - 1.4) * 0.5 + 0.5) * 0.010;
        if (dir.y > -0.01 && dir.y < mtn) {
          vec3 mtnCol = mix(vec3(0.32, 0.20, 0.38), vec3(0.65, 0.34, 0.42), sunDot * sunDot);
          float edgeSoft = smoothstep(mtn, mtn - 0.003, dir.y);
          col = mix(col, mtnCol, edgeSoft * 0.85);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
