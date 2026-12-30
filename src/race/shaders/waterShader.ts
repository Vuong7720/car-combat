import * as THREE from 'three';

/**
 * High-Performance Stylized Sunset Ocean Water Shader (60 FPS optimized):
 * - Multi-wave vertex motion
 * - Fast dual-layer ripple normals (2-octave FBM, ~3x faster)
 * - Turquoise shallow bay -> deep sapphire ocean + sunset Fresnel + golden sun sparkle
 */
export function createOceanWaterMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color('#042954') },
      uShallowColor: { value: new THREE.Color('#0d9ca8') },
      uSunsetGlow: { value: new THREE.Color('#ff8440') },
      uSunColor: { value: new THREE.Color('#fff2be') },
      uFogColor: { value: new THREE.Color('#e88a68') },
      uFogDensity: { value: 0.00042 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveHeight;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float w1 = sin(worldPos.x * 0.048 + uTime * 1.4 + worldPos.z * 0.025) * 0.44;
        float w2 = cos(worldPos.z * 0.058 - uTime * 1.1 + worldPos.x * 0.022) * 0.34;
        float h = w1 + w2;

        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSunsetGlow;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveHeight;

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
        vec2 uv1 = vWorldPos.xz * 0.055 + vec2(uTime * 0.19, uTime * 0.12);
        vec2 uv2 = vWorldPos.xz * 0.115 - vec2(uTime * 0.15, -uTime * 0.21);
        float n1 = noise(uv1) * 0.65 + noise(uv1 * 2.1) * 0.35;
        float n2 = noise(uv2) * 0.65 + noise(uv2 * 2.1) * 0.35;

        vec3 N = normalize(vec3(
          (n1 - 0.5) * 0.48 + (n2 - 0.5) * 0.34,
          1.0,
          (n2 - 0.5) * 0.48 - (n1 - 0.5) * 0.34
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

        float distFromBay = length(vWorldPos.xz) / 560.0;
        float shallowFactor = clamp(1.0 - distFromBay * 0.85, 0.0, 1.0);
        vec3 waterCol = mix(uDeepColor, uShallowColor, shallowFactor * 0.86 + 0.14 * n1);

        vec3 skyReflect = mix(uSunsetGlow, vec3(0.88, 0.42, 0.56), clamp(1.0 - fresnel, 0.0, 1.0));
        waterCol = mix(waterCol, skyReflect, fresnel * 0.76);

        vec3 H = normalize(uSunDir + V);
        float specBroad = pow(max(dot(N, H), 0.0), 32.0);
        float specSharp = pow(max(dot(N, H), 0.0), 180.0);
        waterCol += uSunsetGlow * specBroad * 0.82 + uSunColor * specSharp * 2.2;

        float crest = smoothstep(0.42, 0.84, vWaveHeight + n2 * 0.32);
        waterCol = mix(waterCol, vec3(0.96, 0.98, 1.0), crest * 0.36);

        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 1.6));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 0.86));

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
    transparent: false,
  });
}
