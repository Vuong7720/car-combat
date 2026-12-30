import * as THREE from 'three';

/**
 * High-Performance Cyberpunk Night Sky Dome Shader (60 FPS):
 * - Deep indigo-violet night gradient with glowing magenta horizon
 * - Twinkling starfield & subtle purple-cyan nebula clouds
 * - Iconic Synthwave striped neon moon/sun disc on the horizon
 * - Distant futuristic mega-city skyline silhouette
 */
export function createCyberSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0.42, 0.22, -0.88).normalize() },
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
      uniform vec3 uMoonDir;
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

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Deep cyberpunk night gradient
        vec3 zenith = vec3(0.02, 0.03, 0.10);
        vec3 midSky = vec3(0.11, 0.05, 0.26);
        vec3 horizon = vec3(0.46, 0.10, 0.44);
        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, h));
        col = mix(col, zenith, smoothstep(0.22, 0.85, h));

        // Subtle drifting nebula glow
        if (dir.y > 0.05) {
          vec2 nebUv = dir.xz / (dir.y + 0.35) * 1.4;
          float neb = noise(nebUv + vec2(uTime * 0.008, 0.0)) * 0.65 + noise(nebUv * 2.3) * 0.35;
          float nebMask = smoothstep(0.45, 0.82, neb) * smoothstep(0.05, 0.35, dir.y);
          col += mix(vec3(0.0, 0.55, 0.75), vec3(0.75, 0.12, 0.65), neb) * nebMask * 0.26;

          // Crisp twinkling starfield
          vec2 starGrid = floor(dir.xz / (dir.y + 0.15) * 95.0);
          float starSeed = hash(starGrid);
          if (starSeed > 0.986) {
            float twinkle = 0.55 + 0.45 * sin(uTime * 3.5 + starSeed * 120.0);
            col += vec3(0.85, 0.95, 1.0) * twinkle * smoothstep(0.08, 0.35, dir.y);
          }
        }

        // Iconic Synthwave striped neon moon
        float moonDot = max(dot(dir, uMoonDir), 0.0);
        float moonHalo = pow(moonDot, 10.0) * 0.48 + pow(moonDot, 45.0) * 0.55;
        col += vec3(0.95, 0.22, 0.62) * moonHalo;

        if (moonDot > 0.992) {
          float disc = smoothstep(0.992, 0.9935, moonDot);
          float relY = clamp((dir.y - uMoonDir.y + 0.12) / 0.24, 0.0, 1.0);
          // Classic retro horizontal scanline cuts on lower half of moon
          float stripes = relY > 0.48 ? 1.0 : step(0.28, fract(relY * 14.0));
          vec3 moonCol = mix(vec3(1.0, 0.18, 0.58), vec3(1.0, 0.88, 0.38), relY);
          col = mix(col, moonCol * 1.25, disc * stripes);
        }

        // Futuristic distant mega-city skyline silhouette along horizon
        float azim = atan(dir.z, dir.x);
        float b1 = step(0.45, hash(vec2(floor(azim * 26.0), 1.0))) * 0.045;
        float b2 = step(0.55, hash(vec2(floor(azim * 52.0), 2.0))) * 0.028;
        float cityH = 0.012 + b1 + b2;
        if (dir.y > -0.02 && dir.y < cityH) {
          vec3 cityCol = vec3(0.05, 0.04, 0.12);
          // Tiny glowing skyline windows
          float win = step(0.84, hash(vec2(floor(azim * 180.0), floor(dir.y * 260.0))));
          cityCol += mix(vec3(0.0, 0.95, 0.85), vec3(1.0, 0.2, 0.65), hash(vec2(floor(azim * 50.0), 3.0))) * win * 0.7;
          col = mix(col, cityCol, smoothstep(cityH, cityH - 0.002, dir.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * High-Performance Cyberpunk Basalt Canyon Terrain Shader (60 FPS):
 * - Dark obsidian/violet canyon rock with crisp horizontal strata
 * - Subtle glowing cyan & magenta circuit/energy veins along cliff faces
 */
export function createCyberTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color('#1a0d36') },
      uFogDensity: { value: 0.00055 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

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

      void main() {
        vec3 N = normalize(vWorldNormal);
        float y = vWorldPos.y;
        float slope = 1.0 - clamp(N.y, 0.0, 1.0);

        float n1 = noise(vWorldPos.xz * 0.04);
        float n2 = noise(vWorldPos.xz * 0.22);

        // Dark basalt & indigo-purple canyon rock
        vec3 floorCol = vec3(0.07, 0.06, 0.14);
        vec3 cliffDark = vec3(0.11, 0.07, 0.20);
        vec3 cliffLit = vec3(0.24, 0.11, 0.34);

        float strata = 0.5 + 0.5 * sin(y * 1.35 + n1 * 4.5);
        vec3 rock = mix(cliffDark, cliffLit, strata * 0.65 + n2 * 0.35);
        vec3 albedo = mix(floorCol, rock, smoothstep(0.14, 0.42, slope) * 0.85 + smoothstep(8.0, 22.0, y) * 0.5);

        // Neon energy veins pulsing gently along canyon ridges
        float veinBand = smoothstep(0.94, 0.99, sin(y * 0.85 + n1 * 3.0)) * smoothstep(0.18, 0.5, slope);
        float pulse = 0.65 + 0.35 * sin(uTime * 2.2 + vWorldPos.x * 0.03);
        vec3 veinCol = mix(vec3(0.0, 0.95, 0.85), vec3(1.0, 0.16, 0.62), step(0.5, n1));
        albedo += veinCol * veinBand * pulse * 0.9;

        // Moonlight + magenta city bounce lighting
        vec3 moonDir = normalize(vec3(0.42, 0.45, -0.78));
        float ndl = max(dot(N, moonDir), 0.0);
        vec3 lit = albedo * (vec3(0.42, 0.32, 0.62) + vec3(0.65, 0.78, 1.0) * ndl * 0.95);
        lit += veinCol * veinBand * pulse * 0.45;

        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 1.55));
        lit = mix(lit, uFogColor, clamp(fogFactor, 0.0, 0.88));

        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

/**
 * Synthwave Plasma Lake Shader beneath the Cyber Canyon Bridge:
 * - Dark mirror-like water with glowing cyan/magenta retro grid & shimmering reflections
 */
export function createPlasmaLakeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color('#1a0d36') },
      uFogDensity: { value: 0.00055 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 0.05 + uTime * 1.4) * 0.28 + cos(wp.z * 0.06 - uTime * 1.2) * 0.22;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        // Glowing Synthwave perspective grid on plasma surface
        vec2 grid = abs(fract(p * 0.045 - 0.5) - 0.5) / 0.045;
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);
        float gridGlow = smoothstep(0.65, 1.0, line);

        float waveGlow = 0.5 + 0.5 * sin(p.x * 0.03 + p.y * 0.025 - uTime * 2.0);
        vec3 baseWater = mix(vec3(0.03, 0.04, 0.14), vec3(0.10, 0.04, 0.24), waveGlow);
        vec3 gridCol = mix(vec3(0.0, 0.95, 0.85), vec3(1.0, 0.16, 0.62), waveGlow);

        vec3 col = baseWater + gridCol * gridGlow * 0.55;

        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 1.55));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.9));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
