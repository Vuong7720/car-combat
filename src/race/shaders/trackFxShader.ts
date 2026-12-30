import * as THREE from 'three';

/**
 * Animated neon chevron boost pad shader (triggers Bloom on PC High).
 */
export function createBoostPadMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color('#00f5d4') },
      uColorB: { value: new THREE.Color('#ffbe0b') },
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
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        // Chevron arrow pattern scrolling forward along vUv.y
        float cx = abs(vUv.x - 0.5) * 2.0;
        float scroll = fract(vUv.y * 3.5 - uTime * 2.4 + cx * 0.65);
        float arrow = smoothstep(0.18, 0.30, scroll) * (1.0 - smoothstep(0.55, 0.72, scroll));

        // Glowing border frame
        float borderX = smoothstep(0.84, 0.96, cx);
        float borderY = smoothstep(0.90, 0.98, abs(vUv.y - 0.5) * 2.0);
        float border = max(borderX, borderY);

        vec3 baseBg = vec3(0.04, 0.10, 0.20);
        vec3 chevronCol = mix(uColorA, uColorB, 0.5 + 0.5 * sin(uTime * 5.0 - vUv.y * 8.0));
        vec3 col = baseBg + chevronCol * arrow * 1.55 + uColorA * border * 1.25;

        gl_FragColor = vec4(col, 0.96);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Flowing neon energy strip for tunnel arches and bridge accent rails.
 */
export function createNeonStripMaterial(colorA = '#38bdf8', colorB = '#ff7b00'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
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
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      void main() {
        float pulse = 0.5 + 0.5 * sin(vUv.x * 16.0 - uTime * 5.5);
        vec3 col = mix(uColorA, uColorB, pulse) * (1.0 + 0.45 * pulse);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Iridescent crystal Item Box shader with Fresnel rim and shifting rainbow sheen.
 */
export function createItemBoxMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;

      vec3 rainbow(float t) {
        return 0.55 + 0.45 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
      }

      void main() {
        float fresnel = pow(1.0 - max(dot(vNormal, vViewDir), 0.0), 2.2);
        vec2 edge = abs(vUv - 0.5) * 2.0;
        float frame = smoothstep(0.76, 0.94, max(edge.x, edge.y));
        float diag = smoothstep(0.92, 0.98, abs(sin((vUv.x + vUv.y) * 9.0 - uTime * 3.0)));

        vec3 irid = rainbow(uTime * 0.32 + fresnel * 0.75 + vUv.y * 0.35);
        vec3 col = irid * (0.65 + fresnel * 1.15) + vec3(1.0, 0.95, 0.8) * (frame * 0.85 + diag * 0.25);
        float alpha = clamp(0.52 + fresnel * 0.42 + frame * 0.35, 0.0, 0.96);

        gl_FragColor = vec4(col, alpha);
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
      uColor: { value: new THREE.Color('#00f5d4') },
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
        vec3 col = uColor * (0.9 + fresnel * 1.4 + hexLine);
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
 * Swirling plasma oil mine shader for ground hazard traps.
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

        vec3 darkOil = vec3(0.10, 0.03, 0.18);
        vec3 neonPurple = vec3(0.76, 0.22, 1.0);
        vec3 neonGold = vec3(1.0, 0.78, 0.15);

        vec3 col = mix(darkOil, neonPurple, (0.5 + 0.5 * swirl) * core * 0.85);
        col += neonGold * rim * 1.4;
        float alpha = smoothstep(1.0, 0.78, r) * 0.92;

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}
