import * as THREE from 'three';
import { Capsule, Cloth, EnergyTrail } from './cloth';
import { BoardId, buildBoard, buildMask, horn, Outfit, rimmed, robeTexture } from './riderStyle';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const { clamp } = THREE.MathUtils;

/** Closed stack of rounded slices: [y, half width x, half depth z, centre z]. Bottom slice first. */
function loft(rings: [number, number, number, number?][], sides = 20, square = 2.3): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const all: [number, number, number, number?][] = [[rings[0][0], 0.001, 0.001, rings[0][3]], ...rings, [rings[rings.length - 1][0], 0.001, 0.001, rings[rings.length - 1][3]]];
  const round = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 2 / square);
  all.forEach(([y, hx, hz, cz = 0], i) => {
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      pos.push(round(Math.cos(a)) * hx, y, round(Math.sin(a)) * hz + cz);
      if (i < all.length - 1) {
        const p = i * sides + j;
        const q = i * sides + ((j + 1) % sides);
        idx.push(p, p + sides, q, q, p + sides, q + sides);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const lathe = (pts: [number, number][], sides = 16) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), sides);

/** Limb segment hanging from its joint at the origin down to y = -len, rounded at both ends. */
function segment(len: number, r0: number, r1: number, belly = 1.05): THREE.BufferGeometry {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * Math.PI * 0.5;
    pts.push([Math.sin(a) * r1, -len - Math.cos(a) * r1]);
  }
  pts.push([THREE.MathUtils.lerp(r1, r0, 0.6) * belly, -len * 0.4]);
  for (let i = 5; i >= 0; i--) {
    const a = (i / 5) * Math.PI * 0.5;
    pts.push([Math.sin(a) * r0, Math.cos(a) * r0]);
  }
  return lathe(pts, 14);
}

/** Second-order follower: it has weight, so it lags, and swings a little past its goal. */
export class Spring {
  v = 0;
  constructor(public x = 0) {}
  step(goal: number, stiffness: number, damping: number, dt: number): number {
    const n = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((goal - this.x) * stiffness - this.v * damping) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  reset(x = 0) {
    this.x = x;
    this.v = 0;
  }
}

/** Everything a stance needs, in metres from the middle of the deck. The rider faces -x and rides towards +z. */
interface Pose {
  hip: number[];
  /** Bend at the waist, turn of the chest towards the nose of the board. */
  bend: number[];
  handF: number[];
  handB: number[];
  footF: number[];
  footB: number[];
}
const FEET = { footF: [0, 0.09, 0.3], footB: [0, 0.09, -0.27] };
const POSES = {
  // One hand behind the back, as a master rides
  ride: { hip: [0.03, 0.81, -0.02], bend: [0.1, 0.55], handF: [-0.24, 0.84, 0.4], handB: [0.23, 0.98, -0.14], ...FEET },
  glide: { hip: [0.02, 0.85, -0.01], bend: [0.0, 0.7], handF: [-0.24, 1.18, 0.56], handB: [0.24, 1.0, -0.12], ...FEET },
  tuck: { hip: [0.1, 0.52, -0.08], bend: [0.85, 1.05], handF: [-0.18, 0.66, 0.62], handB: [0.24, 0.98, -0.5], ...FEET },
  air: { hip: [0.05, 0.56, 0], bend: [0.42, 0.35], handF: [-0.2, 1.16, 0.62], handB: [0.0, 1.14, -0.6], ...FEET },
  grab: { hip: [0.06, 0.4, -0.02], bend: [0.95, 0.1], handF: [-0.1, 1.24, 0.5], handB: [-0.15, 0.05, -0.06], ...FEET },
  grind: { hip: [0.05, 0.62, -0.02], bend: [0.32, 0.4], handF: [-0.16, 1.05, 0.58], handB: [0.12, 1.05, -0.58], ...FEET },
  slide: { hip: [0.22, 0.48, -0.04], bend: [0.7, 0.35], handF: [-0.34, 0.86, 0.5], handB: [0.4, 0.16, -0.42], ...FEET },
  cheer: { hip: [0.03, 0.84, 0], bend: [-0.05, 0.4], handF: [-0.14, 1.76, 0.36], handB: [0.24, 0.98, -0.14], ...FEET },
} satisfies Record<string, Pose>;
export type Stance = keyof typeof POSES;

const [THIGH, SHIN, UPPER, FORE] = [0.46, 0.46, 0.3, 0.28];
/** Clearance of the board above the road, and pressed onto a rail. */
const [HOVER, PRESSED] = [0.27, 0.07];

export interface SkaterFrame {
  stance: Stance;
  /** Tilt that balances the turn, radians, positive to the right of travel. */
  lean: number;
  /** Extra weight in a bend, 0 when rolling straight. */
  load: number;
  /** Speeding up (positive) or slowing down, m/s². */
  thrust: number;
  /** Turn of rider and board against the direction of travel. */
  spin: number;
  /** Turn of the board alone about its long axis. */
  flip: number;
  boardPitch: number;
  wobble: number;
  onRail: boolean;
  velocity: THREE.Vector3;
  /** 0..1 with the length of the combo: brighter trail. */
  streak: number;
}

let haloTexture: THREE.Texture | null = null;
function halo(): THREE.Texture {
  if (haloTexture) return haloTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.4, 'rgba(255,255,255,0.22)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return (haloTexture = new THREE.CanvasTexture(c));
}

export class SkaterModel {
  /** Place and turn this towards the direction of travel. */
  readonly root = new THREE.Group();
  /** Robes, hair and light trail. They live in world space: add this next to the root. */
  readonly loose = new THREE.Group();
  private readonly leanGroup = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly board = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: { thigh: THREE.Mesh; shin: THREE.Mesh; shoe: THREE.Mesh }[] = [];
  private readonly arms: { upper: THREE.Mesh; fore: THREE.Mesh; hand: THREE.Mesh }[] = [];
  private readonly cloths: Cloth[] = [];
  private readonly trail: EnergyTrail;
  private readonly tail: number;
  private readonly underGlow: THREE.Mesh;
  private pose: Record<keyof Pose, number[]> = structuredClone(POSES.ride);
  private readonly crouch = new Spring();
  private readonly surge = new Spring();
  private readonly torso = new Spring();
  private readonly nod = new Spring();
  private hover = HOVER;
  private readonly last = new THREE.Vector3();
  private moved = false;
  private time = 0;

  constructor(outfit: Outfit, boardId: BoardId) {
    const o = outfit;
    const cloth = (color: string, roughness = 0.88) => rimmed({ color, roughness }, '#9fb0cc', 0.32);
    const robe = cloth(o.robe);
    const lining = cloth(o.lining);
    const under = cloth(o.under);
    const leather = cloth('#1b181a', 0.55);
    const metal = rimmed({ color: o.metal, metalness: 0.88, roughness: 0.34, side: THREE.DoubleSide }, o.glow, 0.3);
    const hair = rimmed({ color: o.hair, roughness: 0.5, side: THREE.DoubleSide }, '#aebddb', 0.3);
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.glow).lerp(new THREE.Color('#ffffff'), 0.3) });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D) => {
      const x = new THREE.Mesh(g, m);
      x.castShadow = m !== glow;
      parent.add(x);
      return x;
    };
    this.root.add(this.leanGroup);
    this.leanGroup.add(this.body);
    this.body.add(this.board, this.pelvis, this.chest, this.head);

    const b = buildBoard(boardId, o);
    this.board.add(b.group);
    this.tail = b.tail;
    this.trail = new EnergyTrail(o.glow, b.width);
    this.loose.add(this.trail.mesh);
    this.underGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 3.1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: halo(), color: o.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    this.underGlow.renderOrder = 12;
    this.underGlow.position.set(0, 0.04, 0.05);
    this.root.add(this.underGlow);

    this.buildLimbs(mesh, { robe, under, lining, leather, metal, glow });
    this.buildTorso(mesh, { robe, lining, leather, metal, glow });
    this.buildHead(mesh, o, { robe, lining, metal, hair, glow });

    // Cloak: dark outside, lining inside
    const sheet = (c: Cloth, seed: number) => {
      const map = robeTexture(o, seed);
      const outer = rimmed({ map, alphaTest: 0.5, roughness: 0.88, side: THREE.BackSide }, '#9fb0cc', 0.3);
      const inner = rimmed({ color: o.lining, alphaMap: null, map, alphaTest: 0.5, roughness: 0.75, side: THREE.FrontSide, emissive: o.lining, emissiveIntensity: 0.16 }, '#ffffff', 0.12);
      for (const m of [outer, inner]) this.hang(c, m);
    };
    sheet(
      new Cloth(this.chest, 9, 12, (u, v) => {
        const a = (u - 0.5) * 2;
        const w = 0.2 + v * 0.3;
        return V(a * w, 0.5 - v * 1.12 - a * a * 0.05, -0.1 - (1 - a * a) * 0.05 - v * 0.16);
      }),
      1
    );
    // Skirts of the robe: four tails, open over the legs
    for (const [k, mid] of [0.62, -0.62, Math.PI - 0.72, Math.PI + 0.72].entries()) {
      sheet(
        new Cloth(this.pelvis, 5, 7, (u, v) => {
          const a = mid + (u - 0.5) * 1.35;
          const r = 1 + v * 0.55;
          return V(-Math.sin(a) * 0.172 * r, 0.07 - v * (k < 2 ? 0.6 : 0.7), Math.cos(a) * 0.135 * r);
        }, 0.75),
        k + 2
      );
    }
    // Ends of the sash
    for (const s of [-1, 1]) {
      this.hang(new Cloth(this.pelvis, 2, 9, (u, v) => V(s * 0.05 + (u - 0.5) * 0.055, 0.06 - v * 0.72, 0.15 + v * 0.03), 1.1), rimmed({ color: o.lining, roughness: 0.7, side: THREE.DoubleSide, emissive: o.lining, emissiveIntensity: 0.25 }, '#ffffff', 0.1));
    }
    if (o.head !== 'hood') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 7 - 0.5) * 2.5;
        const len = 0.6 + 0.22 * Math.cos(a) + (i % 3) * 0.05;
        this.hang(new Cloth(this.head, 2, 9, (u, v) => {
          const w = 0.062 * (1 - v * 0.82);
          const x = Math.sin(a) * (0.088 + v * 0.05);
          const z = -Math.cos(a) * (0.1 + v * 0.06) - 0.012;
          return V(x + Math.cos(a) * (u - 0.5) * w, 0.235 - v * len, z + Math.sin(a) * (u - 0.5) * w);
        }, 0.95), hair);
      }
    }
  }

  private hang(c: Cloth, m: THREE.Material) {
    if (!this.cloths.includes(c)) this.cloths.push(c);
    const x = new THREE.Mesh(c.geometry, m);
    x.castShadow = m.side !== THREE.FrontSide;
    x.frustumCulled = false;
    this.loose.add(x);
  }

  private buildLimbs(mesh: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => THREE.Mesh, m: Record<'robe' | 'under' | 'lining' | 'leather' | 'metal' | 'glow', THREE.Material>) {
    mesh(loft([[-0.13, 0.11, 0.09], [-0.07, 0.15, 0.115], [0.03, 0.158, 0.12], [0.1, 0.15, 0.11]]), m.under, this.pelvis);
    const boot = loft([[-0.09, 0.046, 0.142], [-0.072, 0.05, 0.146], [-0.05, 0.047, 0.138], [-0.02, 0.046, 0.108, -0.024], [0.03, 0.046, 0.066, -0.064], [0.06, 0.05, 0.058, -0.068]], 18, 2.4).translate(0, 0, 0.068);
    for (let i = 0; i < 2; i++) {
      const thigh = mesh(segment(THIGH, 0.09, 0.07), m.under, this.body);
      const shin = mesh(segment(SHIN - 0.03, 0.066, 0.045), m.leather, this.body);
      // Greave with a pointed knee
      mesh(lathe([[0.056, -0.37], [0.067, -0.22], [0.074, -0.05], [0.066, 0.02]], 18), m.metal, shin).scale.set(1.02, 1, 1.02);
      mesh(horn([[0, 0.0, 0.0], [-0.075, 0.035, 0], [-0.1, 0.1, 0]], 0.036), m.metal, shin);
      for (const y of [-0.12, -0.3]) mesh(new THREE.TorusGeometry(y < -0.2 ? 0.063 : 0.073, 0.008, 6, 18).rotateX(Math.PI / 2).translate(0, y, 0), m.leather, shin);
      const shoe = mesh(boot, m.leather, this.body);
      mesh(horn([[0, -0.07, 0.17], [0, -0.055, 0.23], [0, -0.01, 0.265]], 0.03), m.metal, shoe);
      this.legs.push({ thigh, shin, shoe });

      const upper = mesh(segment(UPPER, 0.062, 0.05), m.robe, this.body);
      const fore = mesh(segment(FORE - 0.03, 0.05, 0.036), m.leather, this.body);
      // Wide sleeve hanging open at the wrist, with the lining showing inside
      mesh(lathe([[0.108, -0.225], [0.09, -0.12], [0.062, 0.0], [0.05, 0.05]], 20), m.robe, fore);
      mesh(lathe([[0.05, 0.03], [0.086, -0.12], [0.105, -0.222]], 20), m.lining, fore);
      mesh(new THREE.TorusGeometry(0.107, 0.007, 6, 24).rotateX(Math.PI / 2).translate(0, -0.225, 0), m.lining, fore);
      const hand = mesh(loft([[-0.05, 0.03, 0.02], [0, 0.034, 0.025], [0.035, 0.028, 0.024]], 12), m.leather, this.body);
      for (let k = 0; k < 4; k++) mesh(horn([[(k - 1.5) * 0.015, -0.045, 0], [(k - 1.5) * 0.019, -0.085, 0.006], [(k - 1.5) * 0.02, -0.12, 0.022]], 0.009), m.metal, hand);
      this.arms.push({ upper, fore, hand });
    }
  }

  private buildTorso(mesh: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => THREE.Mesh, m: Record<'robe' | 'lining' | 'leather' | 'metal' | 'glow', THREE.Material>) {
    const { chest } = this;
    mesh(loft([[-0.12, 0.15, 0.112], [0.02, 0.146, 0.11], [0.14, 0.158, 0.118], [0.3, 0.192, 0.13], [0.4, 0.206, 0.122], [0.46, 0.17, 0.105], [0.5, 0.1, 0.085], [0.55, 0.066, 0.07]], 28), m.robe, chest);
    // Crossed collar
    const lapel = (pts: [number, number, number][]) => {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 26, 0.021, 8);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * 0.96);
      return mesh(g, m.lining, chest);
    };
    lapel([[-0.075, 0.55, -0.045], [-0.088, 0.5, 0.045], [-0.045, 0.4, 0.107], [0.03, 0.25, 0.124], [0.1, 0.1, 0.092]]);
    lapel([[0.075, 0.55, -0.045], [0.088, 0.5, 0.045], [0.045, 0.4, 0.104], [-0.02, 0.27, 0.119], [-0.06, 0.18, 0.112]]);
    mesh(lathe([[0.088, 0.62], [0.09, 0.56], [0.082, 0.5]], 22).scale(1, 1, 0.95), m.lining, chest);
    // Sash and clasp
    mesh(loft([[-0.09, 0.158, 0.122], [-0.07, 0.17, 0.132], [0.05, 0.166, 0.13], [0.07, 0.155, 0.12]], 26), m.lining, chest);
    for (const y of [-0.075, 0.055]) mesh(new THREE.TorusGeometry(0.15, 0.009, 6, 34).rotateX(Math.PI / 2).scale(1.12, 1, 0.88).translate(0, y, 0), m.metal, chest);
    mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.024, 8).rotateX(Math.PI / 2).translate(0, -0.01, 0.138), m.metal, chest);
    mesh(new THREE.OctahedronGeometry(0.03).scale(1, 1.3, 0.6).translate(0, -0.01, 0.153), m.glow, chest);
    // Chain of skull beads across the chest
    const beads = new THREE.CatmullRomCurve3([V(-0.13, 0.47, 0.06), V(-0.07, 0.3, 0.135), V(0, 0.24, 0.147), V(0.07, 0.3, 0.135), V(0.13, 0.47, 0.06)]);
    for (let i = 0; i <= 12; i++) {
      const p = beads.getPoint(i / 12);
      mesh(new THREE.SphereGeometry(i === 6 ? 0.026 : 0.0135, 10, 8).translate(p.x, p.y, p.z), i === 6 ? m.glow : m.metal, chest);
    }
    // Shoulder armour: three overlapping plates and a pair of thorns
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const r = 0.122 - k * 0.012;
        const plate = mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, 1.15).scale(1.12, 0.62, 1), k === 1 ? m.leather : m.metal, chest);
        plate.position.set(s * (0.215 + k * 0.032), 0.448 - k * 0.042, 0);
        plate.rotation.z = -s * (0.5 + k * 0.28);
      }
      mesh(horn([[s * 0.21, 0.5, 0.02], [s * 0.29, 0.58, 0.02], [s * 0.33, 0.68, 0.0], [s * 0.31, 0.76, -0.03]], 0.03), m.metal, chest);
      mesh(horn([[s * 0.25, 0.47, -0.04], [s * 0.34, 0.51, -0.06], [s * 0.4, 0.58, -0.09]], 0.023), m.metal, chest);
    }
  }

  private buildHead(mesh: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => THREE.Mesh, o: Outfit, m: Record<'robe' | 'lining' | 'metal' | 'hair' | 'glow', THREE.Material>) {
    const { head } = this;
    mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.14, 12).translate(0, 0, -0.01), m.robe, head);
    mesh(loft([[0.04, 0.06, 0.05, -0.02], [0.1, 0.086, 0.09, -0.015], [0.2, 0.093, 0.108, -0.012], [0.26, 0.078, 0.09, -0.014], [0.295, 0.04, 0.05, -0.016]], 22), m.hair, head);
    const mask = rimmed({ vertexColors: true, roughness: 0.42, metalness: o.head === 'horns' || o.head === 'crown' ? 0.05 : 0.5 }, o.glow, 0.45);
    mesh(buildMask(new THREE.Color(o.mask), new THREE.Color(o.lining)), mask, head);
    for (const s of [-1, 1]) {
      mesh(new THREE.OctahedronGeometry(0.0165).scale(1.5, 0.55, 0.5).rotateZ(s * 0.42).rotateY(s * 0.36).translate(s * 0.0375, 0.169, 0.093), m.glow, head);
      mesh(horn([[s * 0.026, 0.088, 0.1], [s * 0.029, 0.067, 0.107], [s * 0.024, 0.05, 0.104]], 0.0068), m.metal, head);
    }
    const parts: [number, number, number][][] = [];
    if (o.head === 'horns') {
      for (const s of [-1, 1]) {
        parts.push([[s * 0.05, 0.235, 0.06], [s * 0.11, 0.3, 0.075], [s * 0.15, 0.39, 0.03], [s * 0.125, 0.48, -0.05]]);
        parts.push([[s * 0.075, 0.2, 0.05], [s * 0.125, 0.225, 0.06], [s * 0.155, 0.27, 0.05]]);
      }
      parts.forEach((p, i) => mesh(horn(p, i % 2 ? 0.014 : 0.027), m.metal, head));
    } else if (o.head === 'crown') {
      mesh(new THREE.TorusGeometry(0.095, 0.011, 8, 30).rotateX(Math.PI / 2 + 0.12).scale(1, 1, 1.12).translate(0, 0.238, -0.006), m.metal, head);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const h = i === 0 ? 0.17 : 0.075 + (i % 2) * 0.035;
        const [x, z] = [Math.sin(a) * 0.096, Math.cos(a) * 0.107 - 0.006];
        mesh(horn([[x, 0.232, z], [x * 1.16, 0.232 + h * 0.6, z * 1.16], [x * 1.1, 0.232 + h, z * 1.05]], 0.0135), m.metal, head);
      }
      mesh(new THREE.OctahedronGeometry(0.017).scale(0.8, 1.4, 0.6).translate(0, 0.25, 0.115), m.glow, head);
      mesh(new THREE.SphereGeometry(0.045, 14, 10).translate(0, 0.325, -0.035), m.hair, head);
      mesh(new THREE.CylinderGeometry(0.006, 0.003, 0.24, 6).rotateZ(Math.PI / 2 - 0.15).translate(0, 0.325, -0.035), m.metal, head);
    } else if (o.head === 'hat') {
      // Wide bamboo hat of a wanderer, tipped over the eyes
      const hat = new THREE.Group();
      hat.position.set(0, 0.225, -0.005);
      hat.rotation.x = 0.13;
      head.add(hat);
      const straw = rimmed({ color: '#2b2a30', roughness: 0.8, side: THREE.DoubleSide, flatShading: true }, '#a9bad6', 0.4);
      mesh(lathe([[0.335, -0.035], [0.25, 0.018], [0.13, 0.092], [0.045, 0.15], [0.0, 0.165]], 26), straw, hat);
      for (const [r, y] of [[0.335, -0.035], [0.215, 0.041], [0.1, 0.112]]) mesh(new THREE.TorusGeometry(r, 0.006, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0), m.metal, hat);
      mesh(horn([[0, 0.15, 0], [0, 0.2, 0], [0, 0.245, -0.01]], 0.017), m.metal, hat);
      for (const s of [-1, 1]) {
        this.hang(new Cloth(hat, 2, 7, (u, v) => V(s * 0.31 + (u - 0.5) * 0.03, -0.03 - v * 0.42, 0.02 + (u - 0.5) * 0.02), 1.1), m.lining instanceof THREE.MeshStandardMaterial ? rimmed({ color: o.lining, side: THREE.DoubleSide, emissive: o.glow, emissiveIntensity: 0.2 }, o.glow, 0.3) : m.lining);
      }
    } else {
      // Deep hood, open at the front
      const g = new THREE.SphereGeometry(1, 30, 22, Math.PI * 0.5 + 0.92, Math.PI * 2 - 1.84, 0, 2.35);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        const peak = Math.max(0, y) * Math.max(0, z + 0.6) * 0.055;
        p.setXYZ(i, x * (0.125 + Math.max(0, -y) * 0.05), y * 0.165 + 0.165 + peak * 0.4, z * 0.145 - 0.004 + peak);
      }
      g.computeVertexNormals();
      mesh(g, rimmed({ color: o.robe, roughness: 0.9, side: THREE.DoubleSide }, '#c9b58d', 0.4), head);
      for (const s of [-1, 1]) mesh(horn([[s * 0.05, 0.255, -0.02], [s * 0.115, 0.35, -0.01], [s * 0.13, 0.45, -0.06], [s * 0.1, 0.52, -0.14]], 0.022), m.metal, head);
    }
    head.scale.setScalar(1.14);
  }

  private static readonly DOWN = V(0, -1, 0);

  private bone(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    mesh.position.copy(a);
    mesh.quaternion.setFromUnitVectors(SkaterModel.DOWN, b.clone().sub(a).normalize());
  }

  /** Middle joint of a two-bone limb; pulls `end` in when it is out of reach. */
  private joint(a: THREE.Vector3, end: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
    const d = end.clone().sub(a);
    let len = d.length();
    const reach = (l1 + l2) * 0.995;
    if (len > reach) {
      end.copy(a).addScaledVector(d, reach / len);
      len = reach;
    }
    d.normalize();
    const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return a.clone().addScaledVector(d, along).addScaledVector(side, out);
  }

  /** The knees take a landing: `force` is the speed of the fall. */
  land(force: number) {
    this.crouch.v += clamp(force, 0, 18) * 0.24;
    this.nod.v += clamp(force, 0, 18) * 0.35;
  }

  update(dt: number, f: SkaterFrame) {
    this.time += dt;
    const want: Pose = POSES[f.stance];
    const rate = 1 - Math.exp(-10 * dt);
    for (const k of Object.keys(want) as (keyof Pose)[]) {
      this.pose[k].forEach((v, i, list) => (list[i] = v + (want[k][i] - v) * rate));
    }
    const o = this.pose;

    // Weight: bends and landings press the knees, speeding up leaves the body behind the board
    const press = clamp(this.crouch.step(f.load * 0.26, 95, 12, dt), -0.14, 0.42);
    const surge = clamp(this.surge.step(clamp(f.thrust, -14, 14) * 0.011, 60, 9, dt), -0.24, 0.24);
    // The chest arrives in the turn a moment after the hips
    const late = this.torso.step(f.lean, 46, 8.5, dt);
    const nod = this.nod.step(0, 70, 10, dt);

    this.leanGroup.rotation.z = f.lean;
    this.hover += ((f.onRail ? PRESSED : HOVER) - this.hover) * (1 - Math.exp(-12 * dt));
    const bob = Math.sin(this.time * 2.3) * 0.016;
    this.body.position.y = this.hover + (f.onRail ? 0 : bob);
    this.body.rotation.y = f.spin;
    // Set on its edge a little further than the rider
    this.board.rotation.set(-f.boardPitch + (f.onRail ? 0 : Math.sin(this.time * 1.7) * 0.012), 0, f.flip + f.lean * 0.14 * Math.cos(f.spin));
    const flipping = Math.abs(Math.sin(f.flip * 0.5));
    this.board.position.y = -0.16 * flipping;

    // Which way the turn lies for the rider: 1 towards the chest, -1 towards the back
    const facing = Math.cos(f.spin);
    const c = clamp(f.lean / 0.7, -1.2, 1.2) * facing;
    const deep = Math.min(1, Math.abs(c));
    const toe = Math.max(0, c);
    const heel = Math.max(0, -c);
    const lag = (f.lean - late) * facing;
    const sway = Math.sin(this.time * 7.3) * f.wobble;
    const ground = f.stance === 'ride' || f.stance === 'tuck' || f.stance === 'glide' ? 1 : 0.35;

    const hip = V(
      o.hip[0] + (heel * 0.13 - toe * 0.02) * ground,
      Math.max(0.34, o.hip[1] - deep * 0.15 * ground - press) + Math.sin(this.time * 2.1) * 0.006,
      o.hip[2] - surge
    );
    // Folding at the waist keeps the head nearer to upright than the legs
    const pitch = o.bend[0] - toe * 0.18 * ground + heel * 0.62 * ground + press * 0.9 + nod - lag * 0.9;
    const twist = o.bend[1] + c * 0.22 * ground + surge * 0.6;
    const tilt = -surge * 0.8;
    this.pelvis.position.copy(hip);
    this.pelvis.rotation.set(pitch * 0.3, -Math.PI / 2 + twist * 0.45, 0, 'YXZ');
    this.chest.position.copy(hip).y += 0.08;
    this.chest.rotation.set(pitch, -Math.PI / 2 + twist, sway * 0.5 + tilt, 'YXZ');
    this.chest.updateMatrix();
    this.pelvis.updateMatrix();

    const bodies: [THREE.Vector3, THREE.Vector3, number][] = [[hip.clone(), V(0, 0.4, 0).applyMatrix4(this.chest.matrix), 0.15]];
    const reachDown = (hand: number[], front: boolean): THREE.Vector3 => {
      const p = V(hand[0], hand[1] - press * 0.7, hand[2] - surge * 0.6);
      // The hand on the inside feels for the ground, the other one is thrown out for balance
      const k = deep * deep * ground;
      if (toe > heel) p.lerp(front ? V(-0.1, 1.12, 0.62) : V(-0.52, 0.42, -0.34), k * 0.85);
      else p.lerp(front ? V(-0.44, 0.86, 0.5) : V(0.6, 0.52, -0.36), k * 0.85);
      return p;
    };
    for (let i = 0; i < 2; i++) {
      const front = i === 0;
      const side = front ? 1 : -1;
      const foot = front ? o.footF : o.footB;
      const ankle = V(foot[0], foot[1] + 0.08 * flipping + foot[2] * Math.sin(f.boardPitch), foot[2]);
      const top = V(side * 0.09, -0.035, 0).applyMatrix4(this.pelvis.matrix);
      const knee = this.joint(top, ankle, THIGH, SHIN, V(-1, 0, front ? 0.5 : -0.4));
      const leg = this.legs[i];
      this.bone(leg.thigh, top, knee);
      this.bone(leg.shin, knee, ankle);
      bodies.push([top, knee, 0.105], [knee, ankle, 0.09]);
      leg.shoe.position.copy(ankle);
      leg.shoe.rotation.set(0, -Math.PI / 2 + (front ? 0.45 : -0.1), 0);

      const wrist = reachDown(front ? o.handF : o.handB, front);
      wrist.y += sway * side;
      const shoulder = V(side * 0.2, 0.41, 0).applyMatrix4(this.chest.matrix);
      const elbow = this.joint(shoulder, wrist, UPPER, FORE, V(0.6, -0.6, side * 0.5));
      const arm = this.arms[i];
      this.bone(arm.upper, shoulder, elbow);
      this.bone(arm.fore, elbow, wrist);
      arm.hand.position.copy(wrist).addScaledVector(wrist.clone().sub(elbow).normalize(), 0.02);
      arm.hand.quaternion.copy(arm.fore.quaternion);
    }

    // Eyes on the road whichever way the rider is turned, and level with the horizon
    this.head.position.copy(V(0, 0.52, 0.014).applyMatrix4(this.chest.matrix));
    const chestYaw = -Math.PI / 2 + twist;
    const off = Math.atan2(Math.sin(-f.spin - chestYaw), Math.cos(-f.spin - chestYaw));
    this.head.rotation.set(clamp(pitch, -0.3, 0.9) * 0.16, chestYaw + clamp(off, -1.25, 1.25), clamp(-f.lean * 0.55, -0.4, 0.4), 'YXZ');

    this.root.updateMatrixWorld(true);
    const shift = this.moved ? this.root.position.clone().sub(this.last) : V(100, 0, 0);
    this.moved = true;
    this.last.copy(this.root.position);
    const m = this.body.matrixWorld;
    const world = bodies.map(([a, b, r]): Capsule => ({ a: a.clone().applyMatrix4(m), b: b.clone().applyMatrix4(m), r }));
    const scale = this.root.scale.x;
    if (dt > 0) for (const c2 of this.cloths) c2.update(dt, shift, f.velocity, scale, world);

    const bm = this.board.matrixWorld;
    const speed = f.velocity.length();
    this.trail.update(V(0, -0.02, this.tail).applyMatrix4(bm), V(1, 0, 0).transformDirection(bm), clamp(speed / 24, 0, 1) * (0.6 + 0.6 * f.streak));
    this.underGlow.position.y = 0.04;
    (this.underGlow.material as THREE.MeshBasicMaterial).opacity = f.onRail ? 0.35 : 0.55 + 0.25 * f.streak + Math.sin(this.time * 5) * 0.06;
    this.underGlow.rotation.y = f.spin;
  }
}
