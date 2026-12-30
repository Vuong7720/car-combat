import * as THREE from 'three';

/** Boost pad: chevrons set into the asphalt, with a warm light running through them towards the exit. */
export function createBoostPadMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float cx = abs(vUv.x - 0.5) * 2.0;
        float v = vUv.y + cx * 0.16;
        float band = fract(v * 4.0);
        float w = fwidth(v * 4.0);
        float chevron = smoothstep(0.30 - w, 0.30 + w, band) * (1.0 - smoothstep(0.72 - w, 0.72 + w, band));
        // One soft pulse travels the length of the pad
        float run = fract(v * 0.8 - uTime * 0.85);
        float pulse = smoothstep(0.0, 0.75, run) * (1.0 - smoothstep(0.75, 1.0, run));
        float edge = (1.0 - smoothstep(0.90, 0.96, cx)) * smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));

        vec3 col = mix(vec3(0.74, 0.44, 0.15), vec3(1.0, 0.83, 0.52), pulse);
        vec3 bed = vec3(0.09, 0.085, 0.09);
        gl_FragColor = vec4(mix(bed, col, chevron), edge * mix(0.45, 0.72 + 0.28 * pulse, chevron));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/** Item box: smoked glass held in a thin warm-lit frame. */
export function createItemBoxMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vWn;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vWn = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vWn;
      varying vec2 vUv;

      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.5);
        vec2 e = abs(vUv - 0.5) * 2.0;
        float m = max(e.x, e.y);
        float w = fwidth(m) * 1.2;
        float frame = smoothstep(0.90 - w, 0.90 + w, m);
        float halo = smoothstep(0.35, 0.90, m) * (1.0 - frame);
        // Slow highlight sliding across the glass
        float sheen = smoothstep(0.06, 0.0, abs(fract((vUv.x + vUv.y) * 0.5 - uTime * 0.18) - 0.5)) * 0.22;

        vec3 glass = mix(vec3(0.10, 0.12, 0.15), vec3(0.62, 0.70, 0.78), fresnel * 0.7 + sheen);
        glass += vec3(1.0, 0.62, 0.26) * halo * halo * 0.30;
        vec3 rail = vec3(1.0, 0.80, 0.50) * (0.80 + 0.20 * vWn.y);
        float alpha = mix(0.17 + fresnel * 0.45 + sheen + halo * 0.22, 1.0, frame);
        gl_FragColor = vec4(mix(glass, rail, frame), alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

/**
 * Hexagonal energy shield shader for Aegis Shield power-up.
 */
export function createHexShieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#8fd8e8') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 2.0);
        float rings = 0.5 + 0.5 * sin(vLocalPos.y * 14.0 - uTime * 7.0);
        float grid = abs(sin(vLocalPos.x * 12.0)) * abs(sin(vLocalPos.z * 12.0));
        float hexLine = smoothstep(0.65, 0.95, grid) * 0.45 + rings * 0.25;
        vec3 col = uColor * (0.55 + fresnel * 0.9 + hexLine * 0.6);
        float alpha = clamp(0.18 + fresnel * 0.65 + hexLine * 0.25, 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Oil puddle with a faint sheen, dropped as a trap.
 */
export function createOilSlickMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float swirl = sin(angle * 4.0 + r * 8.0 - uTime * 5.0);
        float core = smoothstep(0.95, 0.25, r);
        float rim = smoothstep(0.72, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));

        vec3 darkOil = vec3(0.035, 0.03, 0.045);
        vec3 neonPurple = vec3(0.34, 0.24, 0.52);
        vec3 neonGold = vec3(0.80, 0.56, 0.26);

        vec3 col = mix(darkOil, neonPurple, (0.5 + 0.5 * swirl) * core * 0.85);
        col += neonGold * rim * 0.7;
        float alpha = smoothstep(1.0, 0.78, r) * 0.92;

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}
