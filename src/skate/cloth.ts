import * as THREE from 'three';

export interface Capsule {
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
}

/**
 * A sheet of cloth hanging from its first row. It is simulated in the frame of the rider: the wind of
 * the ride pushes it back, while turns, jumps and landings reach it through the pinned row.
 */
export class Cloth {
  readonly geometry = new THREE.BufferGeometry();
  private readonly p: THREE.Vector3[] = [];
  private readonly q: THREE.Vector3[] = [];
  private readonly links: [number, number, number][] = [];
  private readonly rest: THREE.Vector3[] = [];
  private ready = false;
  private time = Math.random() * 10;

  /** `shape(u, v)` lays the sheet out in the space of `parent`; v = 0 is the pinned edge. */
  constructor(
    private readonly parent: THREE.Object3D,
    private readonly cols: number,
    private readonly rows: number,
    shape: (u: number, v: number) => THREE.Vector3,
    private readonly catchWind = 1
  ) {
    const uv: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const [u, v] = [i / (cols - 1), j / (rows - 1)];
        this.rest.push(shape(u, v));
        this.p.push(new THREE.Vector3());
        this.q.push(new THREE.Vector3());
        uv.push(u, 1 - v);
        const k = j * cols + i;
        if (i < cols - 1 && j < rows - 1) idx.push(k, k + cols, k + 1, k + 1, k + cols, k + cols + 1);
      }
    }
    const link = (a: number, b: number) => this.links.push([a, b, this.rest[a].distanceTo(this.rest[b])]);
    // Rows from the top down, so the pull of the pinned edge runs through the whole sheet in one pass
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        if (j > 0) link(k - cols, k);
        if (i > 0) link(k - 1, k);
        if (j > 0 && i > 0) link(k - cols - 1, k);
        if (j > 1) link(k - cols * 2, k);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p.length * 3), 3));
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geometry.setIndex(idx);
    this.geometry.computeVertexNormals();
  }

  /** `shift` is how far the rider moved since the last call. */
  update(dt: number, shift: THREE.Vector3, velocity: THREE.Vector3, scale: number, bodies: Capsule[]) {
    const { p, q, cols, rows } = this;
    this.time += dt;
    const m = this.parent.matrixWorld;
    if (!this.ready || shift.lengthSq() > 9) {
      this.rest.forEach((r, i) => q[i].copy(p[i].copy(r).applyMatrix4(m)));
      this.ready = true;
    } else {
      for (let i = 0; i < p.length; i++) {
        p[i].add(shift);
        q[i].add(shift);
      }
    }
    const speed = velocity.length();
    const h = Math.min(dt, 1 / 30) / 2;
    const side = new THREE.Vector3(velocity.z, 0, -velocity.x).normalize();
    if (speed < 1) side.set(1, 0, 0);
    const k = Math.min(speed, 26) * 1.35 * this.catchWind;
    const wind = velocity.clone().multiplyScalar(speed > 0.1 ? -k / speed : 0);
    const d = new THREE.Vector3();
    const ab = new THREE.Vector3();
    for (let step = 0; step < 2; step++) {
      for (let i = 0; i < cols; i++) p[i].copy(this.rest[i]).applyMatrix4(m);
      for (let n = cols; n < p.length; n++) {
        const row = Math.floor(n / cols) / (rows - 1);
        const col = n % cols;
        // Ripples running down the sheet
        const wave = Math.sin(this.time * (5 + speed * 0.32) - row * 7 + col * 0.55);
        const lift = Math.sin(this.time * (4 + speed * 0.21) - row * 5 + col * 0.9);
        const gust = (1.2 + speed * 0.75) * row;
        const x = p[n].x, y = p[n].y, z = p[n].z;
        p[n].x += (x - q[n].x) * 0.955 + (wind.x + side.x * wave * gust) * h * h;
        p[n].y += (y - q[n].y) * 0.955 + (wind.y * 0.6 - 10 + lift * gust * 0.55) * h * h;
        p[n].z += (z - q[n].z) * 0.955 + (wind.z + side.z * wave * gust) * h * h;
        q[n].set(x, y, z);
      }
      for (let pass = 0; pass < 3; pass++) {
        for (const [a, b, rest] of this.links) {
          d.subVectors(p[b], p[a]);
          const len = d.length() || 1e-6;
          const off = (len - rest * scale) / len;
          if (a < cols) {
            if (b >= cols) p[b].addScaledVector(d, -off);
          } else {
            p[a].addScaledVector(d, off * 0.5);
            p[b].addScaledVector(d, -off * 0.5);
          }
        }
        for (const c of bodies) {
          ab.subVectors(c.b, c.a);
          const l2 = ab.lengthSq() || 1e-6;
          const r = c.r * scale;
          for (let n = cols; n < p.length; n++) {
            d.subVectors(p[n], c.a);
            d.addScaledVector(ab, -THREE.MathUtils.clamp(d.dot(ab) / l2, 0, 1));
            const l = d.length();
            if (l < r && l > 1e-6) p[n].addScaledVector(d, (r - l) / l);
          }
        }
      }
    }
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    p.forEach((v, i) => pos.setXYZ(i, v.x, v.y, v.z));
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

/** Light torn off the tail of the board, fading behind it. */
export class EnergyTrail {
  readonly mesh: THREE.Mesh;
  private readonly points: THREE.Vector3[] = [];
  private readonly across: THREE.Vector3[] = [];
  private fresh = true;

  constructor(color: string, private readonly width: number, private readonly count = 30) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < count; i++) {
      this.points.push(new THREE.Vector3());
      this.across.push(new THREE.Vector3());
      uv.push(i / (count - 1), 0, i / (count - 1), 1);
      if (i < count - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color).convertLinearToSRGB() }, uPower: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform vec3 uColor;
          uniform float uPower;
          void main() {
            float c = 1.0 - abs(vUv.y * 2.0 - 1.0);
            float fade = pow(1.0 - vUv.x, 1.7) * uPower;
            gl_FragColor = vec4((uColor * c * c + vec3(1.0) * pow(c, 8.0) * 0.5) * fade, 1.0);
          }
        `,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
  }

  update(at: THREE.Vector3, across: THREE.Vector3, power: number) {
    if (this.fresh || at.distanceToSquared(this.points[0]) > 16) {
      for (const p of this.points) p.copy(at);
      for (const a of this.across) a.copy(across);
      this.fresh = false;
    }
    this.points.unshift(this.points.pop()!.copy(at));
    this.across.unshift(this.across.pop()!.copy(across));
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    this.points.forEach((p, i) => {
      const w = this.width * 0.5 * (1 + (i / this.count) * 1.6);
      const a = this.across[i];
      pos.setXYZ(i * 2, p.x + a.x * w, p.y + a.y * w, p.z + a.z * w);
      pos.setXYZ(i * 2 + 1, p.x - a.x * w, p.y - a.y * w, p.z - a.z * w);
    });
    pos.needsUpdate = true;
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uPower.value = power;
  }
}
