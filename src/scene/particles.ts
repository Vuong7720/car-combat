import * as THREE from 'three';
import { isTouchDevice } from '../utils/mobile';
import { SkidMarks } from './skidMarks';

const enum Kind {
  Smoke,
  Fire,
  Streak,
  Glow,
  Ring,
  Scorch,
  Shard,
}

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Negative age means the particle is waiting to appear. */
  age: number;
  life: number;
  size0: number;
  size1: number;
  /** 1/s velocity damping. */
  drag: number;
  gravity: number;
  rot: number;
  spin: number;
  seed: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  /** Height the particle bounces off and fades against. */
  floor: number;
  /** Streaks: metres of tail per m/s. Zero keeps the velocity as a fixed beam. */
  stretch: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const spread = (a: number) => (Math.random() - 0.5) * 2 * a;

const colorCache = new Map<string, THREE.Color>();
/** Shader output is not tone-mapped, so colours are used exactly as written in hex. */
function displayColor(hex: string): THREE.Color {
  let c = colorCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex).convertLinearToSRGB();
    colorCache.set(hex, c);
  }
  return c;
}

function buildNoiseTexture(): THREE.DataTexture {
  const n = 128;
  const h = (i: number, j: number, p: number) => {
    const s = Math.sin((((i % p) + p) % p) * 127.1 + (((j % p) + p) % p) * 311.7 + p * 7.3) * 43758.5453;
    return s - Math.floor(s);
  };
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 0;
      let amp = 0.5;
      for (let p = 4; p <= 32; p *= 2) {
        const [fx, fy] = [(x / n) * p, (y / n) * p];
        const [i, j] = [Math.floor(fx), Math.floor(fy)];
        const [a, b] = [fx - i, fy - j];
        const [u, w] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
        v += amp * ((h(i, j, p) * (1 - u) + h(i + 1, j, p) * u) * (1 - w) + (h(i, j + 1, p) * (1 - u) + h(i + 1, j + 1, p) * u) * w);
        amp *= 0.5;
      }
      const k = (y * n + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.min(255, (v / 0.94) * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aAxis;
  attribute vec4 aColor;
  attribute vec4 aShape; // kind, size, rotation, seed
  attribute vec2 aLife;  // progress 0..1, floor height
  varying vec2 vQ;
  varying vec4 vColor;
  varying vec3 vInfo; // kind, seed, progress
  varying float vFade;
  void main() {
    float kind = aShape.x, size = aShape.y;
    vec2 q = position.xy; // -0.5..0.5
    vQ = q * 2.0;
    vColor = aColor;
    vInfo = vec3(kind, aShape.w, aLife.x);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp;
    if (kind > 1.5 && kind < 2.5) {
      vec3 side = normalize(cross(aAxis, cameraPosition - aPos) + vec3(1e-5));
      wp = aPos + aAxis * (q.y - 0.5) + side * q.x * size;
    } else if (kind > 3.5 && kind < 5.5) {
      wp = aPos + vec3(q.x, 0.0, q.y) * size;
    } else {
      float c = cos(aShape.z), s = sin(aShape.z);
      if (kind > 5.5) q.x *= 0.25 + 0.75 * abs(cos(aShape.z * 1.7 + aShape.w * 6.3));
      q = mat2(c, s, -s, c) * q;
      wp = aPos + (right * q.x + up * q.y) * size;
    }
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    // Puffs melt into the ground and never slap the camera in the face.
    vFade = 1.0;
    if (kind < 1.5) vFade = smoothstep(-0.05, 0.12 + size * 0.22, wp.y - aLife.y);
    if (kind < 3.5) vFade *= smoothstep(1.5, 4.5 + size * 0.5, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uLight, uShade;
  varying vec2 vQ;
  varying vec4 vColor;
  varying vec3 vInfo;
  varying float vFade;
  // Blending is premultiplied: alpha 0 adds light, alpha 1 covers what is behind.
  void main() {
    float kind = vInfo.x, seed = vInfo.y, t = vInfo.z;
    float r = length(vQ);
    vec4 o = vec4(0.0);
    if (kind < 1.5) {
      if (r > 1.0) discard;
      float n = texture2D(uNoise, vQ * 0.24 + vec2(seed, seed * 7.3) + t * 0.05).r;
      float n2 = texture2D(uNoise, vQ * 0.6 + vec2(seed * 3.1, seed) - t * 0.08).r;
      float cloud = n * 0.65 + n2 * 0.35;
      if (kind < 0.5) {
        float d = smoothstep(1.0, 0.25, r + (0.5 - cloud) * 1.1) * smoothstep(1.0, 0.8, r);
        float lit = clamp(0.5 + vQ.y * 0.42 + (cloud - 0.5) * 1.6, 0.0, 1.0);
        float a = vColor.a * d * vFade;
        o = vec4(vColor.rgb * mix(uShade, uLight, lit) * a, a);
      } else {
        float heat = (1.0 - t) * 1.5 + (cloud - 0.5) * 1.6 - r * 0.7;
        float a = smoothstep(0.0, 0.28, heat) * smoothstep(1.0, 0.75, r) * vFade * vColor.a;
        vec3 c = mix(vec3(0.16, 0.05, 0.03), vec3(0.93, 0.27, 0.05), smoothstep(0.05, 0.42, heat));
        c = mix(c, vec3(1.0, 0.68, 0.24), smoothstep(0.4, 0.75, heat));
        c = mix(c, vec3(1.0, 0.95, 0.78), smoothstep(0.75, 1.1, heat));
        o = vec4(c * a, a * mix(0.85, 0.35, smoothstep(0.2, 0.9, heat)));
      }
    } else if (kind < 2.5) {
      float across = 1.0 - abs(vQ.x);
      float along = smoothstep(-1.0, 0.7, vQ.y) * smoothstep(1.0, 0.85, vQ.y);
      float a = across * along * vColor.a * vFade;
      o = vec4(mix(vColor.rgb, vec3(1.0, 0.97, 0.9), across * across * 0.75) * a * 1.5, 0.0);
    } else if (kind < 3.5) {
      float g = max(0.0, 1.0 - r);
      o = vec4(vColor.rgb * (g * g + pow(g, 6.0)) * vColor.a * vFade, 0.0);
    } else if (kind < 4.5) {
      float ring = smoothstep(0.62, 0.95, r) * smoothstep(1.0, 0.95, r);
      o = vec4(vColor.rgb * ring * vColor.a, 0.0);
    } else if (kind < 5.5) {
      float n = texture2D(uNoise, vQ * 0.4 + seed).r;
      float a = smoothstep(1.0, 0.15, r + (0.5 - n) * 0.9) * smoothstep(1.0, 0.8, r) * vColor.a;
      o = vec4(vec3(0.03, 0.025, 0.025) * a, a);
    } else {
      o = vec4(vColor.rgb * mix(uShade, uLight, 0.5 + vQ.y * 0.3) * vColor.a, vColor.a);
    }
    if (o.a + o.r + o.g + o.b < 0.004) discard;
    gl_FragColor = o;
  }
`;

/**
 * Every effect in the game: tyre smoke, sparks, fire, debris, shockwaves and skid marks.
 * All particles are quads in a single instanced draw call.
 */
export class ParticleSystem {
  readonly group = new THREE.Group();
  private alive: Particle[] = [];
  private pool: Particle[] = [];
  private readonly max: number;
  /** Share of the full particle count this device gets. */
  private readonly density: number;
  private geo = new THREE.InstancedBufferGeometry();
  private aPos: THREE.InstancedBufferAttribute;
  private aAxis: THREE.InstancedBufferAttribute;
  private aColor: THREE.InstancedBufferAttribute;
  private aShape: THREE.InstancedBufferAttribute;
  private aLife: THREE.InstancedBufferAttribute;
  private uniforms = {
    uNoise: { value: buildNoiseTexture() },
    uLight: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
  };
  private skids: SkidMarks;
  private dustColor = '#cbb9a2';

  constructor(scene: THREE.Scene) {
    const touch = isTouchDevice();
    this.max = touch ? 300 : 800;
    this.density = touch ? 0.55 : 1;

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setIndex(quad.getIndex());
    const attr = (name: string, n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    };
    this.aPos = attr('aPos', 3);
    this.aAxis = attr('aAxis', 3);
    this.aColor = attr('aColor', 4);
    this.aShape = attr('aShape', 4);
    this.aLife = attr('aLife', 2);
    this.geo.instanceCount = 0;

    const mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;

    this.skids = new SkidMarks(touch ? 500 : 1400);
    this.group.add(this.skids.mesh, mesh);
    scene.add(this.group);
    this.setMood('dusk');
  }

  /** Match the light that smoke picks up to the scene around it. */
  setMood(mood: 'dusk' | 'night' | 'snow') {
    const [light, shade] = { dusk: ['#fff0dc', '#8d8291'], night: ['#b4c2dc', '#39415c'], snow: ['#ffffff', '#9fb2cc'] }[mood];
    this.uniforms.uLight.value.copy(displayColor(light));
    this.uniforms.uShade.value.copy(displayColor(shade));
    this.dustColor = mood === 'snow' ? '#f6faff' : '#cbb9a2';
  }

  clear() {
    this.pool.push(...this.alive);
    this.alive.length = 0;
    this.geo.instanceCount = 0;
    this.skids.clear();
  }

  private spawn(kind: Kind, x: number, y: number, z: number, life: number, size0: number, size1: number, color: string, alpha: number): Particle | null {
    if (this.alive.length >= this.max) return null;
    const p = this.pool.pop() ?? ({} as Particle);
    const c = displayColor(color);
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = p.vy = p.vz = 0;
    p.age = 0;
    p.life = life;
    p.size0 = size0;
    p.size1 = size1;
    p.drag = 0;
    p.gravity = 0;
    p.rot = Math.random() * 6.28;
    p.spin = 0;
    p.seed = Math.random();
    p.r = c.r;
    p.g = c.g;
    p.b = c.b;
    p.alpha = alpha;
    p.floor = -1000;
    p.stretch = 0;
    this.alive.push(p);
    return p;
  }

  private count(n: number): number {
    const v = n * this.density;
    return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0);
  }

  // ---------- Building blocks ----------

  private glow(x: number, y: number, z: number, size: number, life: number, color: string, alpha = 1) {
    return this.spawn(Kind.Glow, x, y, z, life, size, size * 0.6, color, alpha);
  }

  private smokePuff(x: number, y: number, z: number, life: number, size0: number, size1: number, color: string, alpha: number) {
    const p = this.spawn(Kind.Smoke, x, y, z, life, size0, size1, color, alpha);
    if (p) {
      p.spin = spread(0.7);
      p.drag = 1.8;
    }
    return p;
  }

  private shards(x: number, y: number, z: number, count: number, color: string, speed: number, size: number, floor: number, vx = 0, vz = 0) {
    for (let i = this.count(count); i > 0; i--) {
      const a = Math.random() * 6.28;
      const s = speed * rand(0.35, 1);
      const p = this.spawn(Kind.Shard, x, y, z, rand(0.9, 1.7), size * rand(0.5, 1.2), size * 0.5, color, 1);
      if (!p) return;
      p.vx = Math.cos(a) * s + vx;
      p.vz = Math.sin(a) * s + vz;
      p.vy = speed * rand(0.5, 1.1);
      p.gravity = 24;
      p.drag = 0.5;
      p.spin = spread(14);
      p.floor = floor;
    }
  }

  // ---------- Effects ----------

  /** Smoke torn off one tyre. `amount` 0..1 follows how hard it slides; vx/vz is the car's velocity. */
  emitTyreSmoke(x: number, y: number, z: number, vx: number, vz: number, amount: number) {
    const p = this.smokePuff(x + spread(0.2), y + 0.25, z + spread(0.2), rand(0.8, 1.4), 1.1, rand(3.6, 5.4), '#f2f0ee', 0.7 * amount);
    if (!p) return;
    // Dragged along by the car's wake, otherwise the chase camera would outrun it at once.
    p.vx = vx * 0.86 + spread(1.6);
    p.vz = vz * 0.86 + spread(1.6);
    p.drag = 0.9;
    p.vy = rand(0.7, 1.9);
    p.floor = y - 0.05;
  }

  /** Lay rubber for one wheel; call every frame while it slides. */
  emitSkid(key: string, x: number, y: number, z: number, width = 0.42, strength = 0.55) {
    this.skids.add(key, x, y + 0.04, z, width, strength);
  }

  /** Dust thrown up where a car lands or runs wide. */
  emitDust(x: number, y: number, z: number, count: number, vx = 0, vz = 0) {
    for (let i = this.count(count); i > 0; i--) {
      const a = Math.random() * 6.28;
      const p = this.smokePuff(x + Math.cos(a), y + 0.2, z + Math.sin(a), rand(0.6, 1.1), 0.8, rand(2.2, 3.4), this.dustColor, 0.4);
      if (!p) return;
      p.vx = vx * 0.4 + Math.cos(a) * 4;
      p.vz = vz * 0.4 + Math.sin(a) * 4;
      p.vy = rand(0.5, 1.5);
      p.floor = y - 0.05;
    }
  }

  /** Hot metal sparks. vx/vz carries the motion of whatever is being scraped. */
  emitSparks(x: number, y: number, z: number, count = 8, color = '#ffb84d', vx = 0, vz = 0, power = 1) {
    for (let i = this.count(count); i > 0; i--) {
      const a = Math.random() * 6.28;
      const s = rand(3, 13) * power;
      const p = this.spawn(Kind.Streak, x, y, z, rand(0.22, 0.6), rand(0.07, 0.13), 0.04, color, 1);
      if (!p) return;
      p.vx = vx + Math.cos(a) * s;
      p.vz = vz + Math.sin(a) * s;
      p.vy = rand(1.5, 9) * power;
      p.gravity = 22;
      p.drag = 1.2;
      p.stretch = 0.045;
      p.floor = Math.min(y - 0.1, y > 2.5 ? -1000 : y - 0.1);
    }
    if (count >= 4) this.glow(x, y, z, 1.5 * power, 0.1, color, 0.6);
  }

  emitMuzzleFlash(x: number, y: number, z: number, yaw: number, color: string, scale = 1) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this.glow(x + fx * 0.3, y, z + fz * 0.3, 2.3 * scale, 0.08, color, 0.9);
    for (let i = this.count(4); i > 0; i--) {
      const p = this.spawn(Kind.Streak, x, y, z, rand(0.06, 0.12), 0.24 * scale, 0.08, color, 1);
      if (!p) return;
      const s = rand(12, 26) * scale;
      p.vx = fx * s + spread(4);
      p.vz = fz * s + spread(4);
      p.vy = spread(3);
      p.stretch = 0.06;
    }
  }

  /** Exhaust left behind by projectiles: `additive` is flame, otherwise smoke. */
  emitTrailPuff(x: number, y: number, z: number, color: string, scale = 0.45, life = 0.22, additive = true) {
    if (additive) {
      this.glow(x + spread(0.08), y + spread(0.08), z + spread(0.08), scale * 3, life, color, 0.75);
    } else if (Math.random() < this.density) {
      const p = this.smokePuff(x, y, z, life * 2.6, scale * 1.3, scale * 4, color, 0.3);
      if (p) p.vy = rand(0.2, 0.9);
    }
  }

  emitShockwaveRing(x: number, y: number, z: number, color: string, endScale = 12) {
    this.spawn(Kind.Ring, x, y + 0.14, z, 0.42, endScale * 0.3, endScale * 1.35, color, 0.55);
    this.glow(x, y + 0.5, z, endScale * 0.7, 0.16, color, 0.6);
  }

  /** Warm colours burn, cold ones discharge as energy. `radius` is in metres. */
  emitBlast(x: number, y: number, z: number, color: string, radius: number, vx = 0, vz = 0) {
    const c = displayColor(color);
    if (c.r >= c.b) this.emitExplosion(x, y, z, radius, vx, vz);
    else this.emitEnergyBurst(x, y, z, color, radius, vx, vz);
  }

  emitEnergyBurst(x: number, y: number, z: number, color: string, radius: number, vx = 0, vz = 0) {
    const flash = this.glow(x, y + 0.4, z, radius * 2, 0.2, color, 1);
    if (flash) [flash.vx, flash.vz] = [vx, vz];
    this.emitShockwaveRing(x, y - 0.4, z, color, radius);
    this.emitSparks(x, y + 0.3, z, 14, color, vx, vz, 1.2);
  }

  emitExplosion(x: number, y: number, z: number, radius: number, vx = 0, vz = 0) {
    const r = radius;
    const floor = Math.min(y - 0.3, y > 4 ? y - 100 : y - 0.3);
    const flash = this.glow(x, y + r * 0.1, z, r * 3.2, 0.16, '#ffd9a0', 1);
    if (flash) [flash.vx, flash.vz] = [vx, vz];
    const halo = this.glow(x, y + r * 0.15, z, r * 2.4, 0.5, '#ff7a2e', 0.6);
    if (halo) [halo.vx, halo.vz, halo.drag] = [vx, vz, 2];
    const ring = this.spawn(Kind.Ring, x, Math.max(floor, y - 0.5) + 0.2, z, 0.34, r * 0.4, r * 2.1, '#ffd2a0', 0.32);
    if (ring) [ring.vx, ring.vz] = [vx, vz];

    // Dark smoke is emitted first so the flames draw over it.
    for (let i = this.count(9); i > 0; i--) {
      const a = Math.random() * 6.28;
      const p = this.smokePuff(x + Math.cos(a) * r * 0.2, y + rand(0, r * 0.25), z + Math.sin(a) * r * 0.2, rand(1.3, 2.3), r * 0.5, r * rand(1.1, 1.7), '#5d5652', 0.72);
      if (!p) break;
      p.age = -rand(0.08, 0.26);
      p.vx = vx + Math.cos(a) * r * rand(0.3, 0.9);
      p.vz = vz + Math.sin(a) * r * rand(0.3, 0.9);
      p.vy = r * rand(0.45, 1.1);
      p.floor = floor;
    }
    for (let i = this.count(20); i > 0; i--) {
      const a = Math.random() * 6.28;
      const s = r * rand(0.2, 1.9);
      const p = this.spawn(Kind.Fire, x, y + rand(0, r * 0.15), z, rand(0.4, 0.95), r * 0.45, r * rand(0.85, 1.35), '#ffffff', 1);
      if (!p) break;
      p.vx = vx + Math.cos(a) * s;
      p.vz = vz + Math.sin(a) * s;
      p.vy = r * rand(0.3, 1.9);
      p.drag = 3.2;
      p.spin = spread(1.8);
      p.floor = floor;
    }
    this.emitSparks(x, y + 0.3, z, 20, '#ff9a3c', vx, vz, 0.8 + r * 0.13);
    this.shards(x, y + 0.3, z, 7, '#4a4544', 4 + r * 1.2, 0.34, floor, vx, vz);
    if (y < 2.5 && !vx && !vz) this.spawn(Kind.Scorch, x, floor + 0.24, z, 5, r * 1.1, r * 1.15, '#000000', 0.55);
  }

  /** A wrecked car: fireball plus body panels in its own paint. */
  emitToyExplosion(x: number, y: number, z: number, carColor: string) {
    this.emitExplosion(x, y + 0.6, z, 6.5);
    this.shards(x, y + 0.8, z, 14, carColor, 12, 0.62, y + 0.1);
    this.shards(x, y + 0.8, z, 6, '#c9d2da', 14, 0.4, y + 0.1);
  }

  /** Jagged bolt from the sky down to a point. */
  emitLightning(x: number, y: number, z: number, color: string) {
    let [px, py, pz] = [x + spread(5), y + 46, z + spread(5)];
    const steps = 9;
    for (let i = 1; i <= steps; i++) {
      const k = 1 - i / steps;
      const [nx, ny, nz] = [x + spread(4.5 * k), y + 46 * k, z + spread(4.5 * k)];
      for (const [w, a, col] of [[0.55, 1, '#eef6ff'], [2.6, 0.5, color]] as const) {
        const p = this.spawn(Kind.Streak, nx, ny, nz, rand(0.28, 0.4), w, w * 0.4, col, a);
        if (!p) return;
        // The streak shader fades one end, so segments overlap a little.
        [p.vx, p.vy, p.vz] = [(nx - px) * 1.35, (ny - py) * 1.35, (nz - pz) * 1.35];
      }
      [px, py, pz] = [nx, ny, nz];
    }
    this.emitEnergyBurst(x, y + 0.6, z, color, 6);
  }

  emitConfetti(x: number, y: number, z: number, count = 24) {
    const cols = ['#ffb238', '#f4f1ea', '#ffd489', '#7ed3b2'];
    for (const c of cols) this.shards(x, y + 0.5, z, count / cols.length, c, 9, 0.24, y - 0.4);
  }

  emitFirework(x: number, y: number, z: number, color: string) {
    this.glow(x, y, z, 12, 0.3, color, 0.8);
    for (let i = this.count(38); i > 0; i--) {
      const u = spread(1);
      const a = Math.random() * 6.28;
      const h = Math.sqrt(1 - u * u);
      const s = rand(13, 17);
      const p = this.spawn(Kind.Streak, x, y, z, rand(0.9, 1.4), 0.2, 0.08, color, 1);
      if (!p) return;
      [p.vx, p.vy, p.vz] = [Math.cos(a) * h * s, u * s + 2, Math.sin(a) * h * s];
      p.gravity = 5;
      p.drag = 1.5;
      p.stretch = 0.11;
    }
  }

  update(dt: number) {
    this.skids.update(dt);
    const { alive, aPos, aAxis, aColor, aShape, aLife } = this;
    let kept = 0;
    let n = 0;
    for (const p of alive) {
      p.age += dt;
      if (p.age >= p.life) {
        this.pool.push(p);
        continue;
      }
      alive[kept++] = p;
      if (p.age < 0) {
        // Keep up with whatever the effect is attached to while waiting.
        p.x += p.vx * dt * 0.5;
        p.z += p.vz * dt * 0.5;
        continue;
      }

      const beam = p.kind === Kind.Streak && p.stretch === 0;
      if (!beam) {
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vz *= damp;
        p.vy = p.vy * damp - p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.spin * dt;
        if (p.gravity > 0 && p.y < p.floor) {
          p.y = p.floor;
          p.vy = Math.abs(p.vy) * 0.36;
          p.vx *= 0.65;
          p.vz *= 0.65;
          p.spin *= 0.6;
        }
      }

      const t = p.age / p.life;
      const grow = p.kind === Kind.Streak ? t : 1 - (1 - t) * (1 - t);
      let a = p.alpha;
      if (p.kind === Kind.Smoke) a *= Math.min(1, t * 14) * Math.pow(1 - t, 1.4);
      else if (p.kind === Kind.Glow || p.kind === Kind.Ring) a *= (1 - t) * (1 - t);
      else if (p.kind !== Kind.Fire) a *= Math.min(1, (1 - t) * 2.5);

      const k = beam ? 1 : p.stretch;
      aPos.setXYZ(n, p.x, p.y, p.z);
      aAxis.setXYZ(n, p.vx * k, p.vy * k, p.vz * k);
      aColor.setXYZW(n, p.r, p.g, p.b, a);
      aShape.setXYZW(n, p.kind, p.size0 + (p.size1 - p.size0) * grow, p.rot, p.seed);
      aLife.setXY(n, t, p.floor);
      n++;
    }
    alive.length = kept;
    this.geo.instanceCount = n;
    if (n > 0) {
      for (const a of [aPos, aAxis, aColor, aShape, aLife]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
}
