import * as THREE from 'three';

/**
 * InstancedMesh-compatible Wind-Animated Foliage Shader.
 * Bends palm fronds, grass tufts, flowers and festival flags smoothly in coastal breeze.
 */
export function createWindFoliageMaterial(
  baseColorHex: string,
  tipColorHex: string,
  swayAmp = 0.35
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(baseColorHex) },
      uTipColor: { value: new THREE.Color(tipColorHex) },
      uSunDir: { value: new THREE.Vector3(-0.62, 0.24, -0.74).normalize() },
      uSwayAmp: { value: swayAmp },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSwayAmp;

      varying float vHeightRatio;
      varying vec3 vWorldNormal;
      varying vec3 vInstanceTint;

      void main() {
        #ifdef USE_INSTANCING
          mat4 instMat = instanceMatrix;
          vec4 instOrigin = modelMatrix * instMat * vec4(0.0, 0.0, 0.0, 1.0);
        #else
          mat4 instMat = mat4(1.0);
          vec4 instOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        #ifdef USE_INSTANCING_COLOR
          vInstanceTint = instanceColor;
        #else
          vInstanceTint = vec3(1.0);
        #endif

        vec3 pos = position;
        float bendFactor = clamp((pos.y + 0.2) * 0.55, 0.0, 1.4);
        vHeightRatio = clamp(pos.y * 0.5 + 0.35, 0.0, 1.0);

        float phase = instOrigin.x * 0.07 + instOrigin.z * 0.05;
        float gust = sin(uTime * 2.1 + phase) * 0.65 + sin(uTime * 3.7 + phase * 1.7) * 0.35;
        pos.x += gust * uSwayAmp * bendFactor;
        pos.z += cos(uTime * 1.8 + phase) * uSwayAmp * 0.5 * bendFactor;

        vec4 worldPos = modelMatrix * instMat * vec4(pos, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instMat) * normal);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      uniform vec3 uSunDir;

      varying float vHeightRatio;
      varying vec3 vWorldNormal;
      varying vec3 vInstanceTint;

      void main() {
        vec3 base = mix(uBaseColor, uTipColor, vHeightRatio) * vInstanceTint;
        float ndl = dot(normalize(vWorldNormal), uSunDir) * 0.5 + 0.5;
        // Warm golden sunset rim lighting on foliage
        vec3 sunWarmth = vec3(1.05, 0.84, 0.58);
        vec3 ambient = vec3(0.32, 0.42, 0.55);
        vec3 lit = base * (ambient + sunWarmth * (0.45 + 0.65 * ndl));
        gl_FragColor = vec4(lit, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Floating golden sunset dust/sun-motes particle shader for lush coastal atmosphere.
 */
export function createSunMotesMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aPhase;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.45 + aPhase) * 3.5;
        p.y += sin(uTime * 0.75 + aPhase * 1.7) * 1.8;
        p.z += cos(uTime * 0.38 + aPhase * 0.9) * 3.5;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(240.0 / max(10.0, -mvPos.z), 2.0, 9.0);
        vAlpha = 0.35 + 0.45 * sin(uTime * 1.8 + aPhase * 3.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(1.0, 0.88, 0.52, glow * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
