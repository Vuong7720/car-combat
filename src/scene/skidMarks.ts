import * as THREE from 'three';

interface Tip {
  x: number;
  y: number;
  z: number;
  lx: number;
  lz: number;
  time: number;
}

/** Tyre marks laid down as a ribbon of quads in one mesh; the oldest quads are overwritten first. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private info: THREE.BufferAttribute;
  private next = 0;
  private time = 0;
  private tips = new Map<string, Tip>();
  private uniforms = { uTime: { value: 0 }, uLife: { value: 9 } };

  constructor(private max: number) {
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    // x: side -1..1, y: strength, z: birth time
    this.info = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    const idx = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aInfo', this.info);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      vertexShader: /* glsl */ `
        attribute vec3 aInfo;
        varying vec3 vInfo;
        void main() {
          vInfo = aInfo;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uLife;
        varying vec3 vInfo;
        void main() {
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vInfo.x));
          float tread = 0.82 + 0.18 * cos(vInfo.x * 14.0);
          float a = vInfo.y * edge * tread * (1.0 - smoothstep(uLife * 0.5, uLife, uTime - vInfo.z));
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.025, 0.022, 0.025, a);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Extend the mark called `key` (one per wheel) to this point. */
  add(key: string, x: number, y: number, z: number, width: number, strength: number) {
    const t = this.tips.get(key);
    if (!t || this.time - t.time > 0.15) {
      this.tips.set(key, { x, y, z, lx: 0, lz: 0, time: this.time });
      return;
    }
    const dx = x - t.x;
    const dz = z - t.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) {
      t.time = this.time;
      return;
    }
    if (d < 4) {
      const lx = (-dz / d) * width * 0.5;
      const lz = (dx / d) * width * 0.5;
      const px = t.lx || t.lz ? t.lx : lx;
      const pz = t.lx || t.lz ? t.lz : lz;
      const i = this.next * 4;
      this.next = (this.next + 1) % this.max;
      this.pos.setXYZ(i, t.x - px, t.y, t.z - pz);
      this.pos.setXYZ(i + 1, t.x + px, t.y, t.z + pz);
      this.pos.setXYZ(i + 2, x - lx, y, z - lz);
      this.pos.setXYZ(i + 3, x + lx, y, z + lz);
      for (let k = 0; k < 4; k++) this.info.setXYZ(i + k, k % 2 ? 1 : -1, strength, this.time);
      this.pos.addUpdateRange(i * 3, 12);
      this.info.addUpdateRange(i * 3, 12);
      this.pos.needsUpdate = this.info.needsUpdate = true;
      t.lx = lx;
      t.lz = lz;
    } else {
      t.lx = t.lz = 0;
    }
    t.x = x;
    t.y = y;
    t.z = z;
    t.time = this.time;
  }

  update(dt: number) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
  }

  clear() {
    (this.info.array as Float32Array).fill(0);
    this.info.clearUpdateRanges();
    this.info.needsUpdate = true;
    this.tips.clear();
  }
}
