import * as THREE from 'three';
import { RaceTrackSpline } from './trackSpline';
import { GlowSpot } from './wonders';

const AMBER = new THREE.Color(1.0, 0.62, 0.28);
const TEAL = new THREE.Color(0.1, 0.72, 0.78);

/** Halos around the street lamps built in trackMesh, and the pools of light they throw on the road. */
export function createStreetLights(track: RaceTrackSpline) {
  const glow: GlowSpot[] = [];
  const poolMats: THREE.Matrix4[] = [];
  const basis = new THREE.Matrix4();
  for (let i = 0; i < track.samples.length; i += 10) {
    const s = track.samples[i];
    if (s.zone === 'tunnel') continue;
    const c = s.zone === 'bridge' ? TEAL : AMBER;
    for (const side of [-1, 1]) {
      const lat = side * (s.halfWidth + 1.35);
      const p = s.pos.clone().addScaledVector(s.right, lat);
      p.y += 7.35;
      glow.push({ p, c, size: 7.5, blink: 0 });
      basis.makeBasis(s.right, s.tangent.clone().negate(), s.up);
      const at = s.pos.clone().addScaledVector(s.right, side * (s.halfWidth - 3.4)).addScaledVector(s.up, 0.07);
      poolMats.push(basis.clone().scale(new THREE.Vector3(12, 21, 1)).setPosition(at));
    }
  }
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vFade = exp(mv.z * 0.004);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float a = max(1.0 - length(vUv), 0.0);
        gl_FragColor = vec4(vec3(1.0, 0.66, 0.34) * a * a * 0.40 * vFade, 1.0);
      }
    `,
  });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, poolMats.length);
  poolMats.forEach((m, i) => pools.setMatrixAt(i, m));
  pools.computeBoundingSphere();
  return { pools, glow };
}
