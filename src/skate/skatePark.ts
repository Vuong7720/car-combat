import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RaceTrackId } from '../race/raceTypes';
import { RaceTrackSpline } from '../race/trackSpline';
import { createGlowPoints, GlowSpot } from '../race/wonders';

/** A place on the road: metres along the lap, metres right of the middle. */
export interface RoadFrame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  halfWidth: number;
}

export function roadFrame(track: RaceTrackSpline, d: number): RoadFrame {
  const n = track.samples.length;
  const f = ((((d / track.totalLength) % 1) + 1) % 1) * n;
  const a = track.samples[Math.floor(f) % n];
  const b = track.samples[(Math.floor(f) + 1) % n];
  const k = f - Math.floor(f);
  return {
    pos: a.pos.clone().lerp(b.pos, k),
    tangent: a.tangent.clone().lerp(b.tangent, k).normalize(),
    right: a.right.clone().lerp(b.right, k).normalize(),
    halfWidth: THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, k),
  };
}

export interface Rail {
  name: string;
  /** Rails of light carry the rider through the sky; the others are steel on the road. */
  sky: boolean;
  points: THREE.Vector3[];
  /** Metres between two points. */
  step: number;
  length: number;
}

export interface Kicker {
  d: number;
  lat: number;
  length: number;
  width: number;
  height: number;
  /** Upward speed at the lip. */
  pop: number;
}

/** Waypoint of a rail of light: on the road (`t`, `lat`, `up`) or anywhere in the world. */
type Way = { t: number; lat: number; up: number } | [x: number, y: number, z: number];
interface Route {
  name: string;
  ways: Way[];
}

const helix = (cx: number, cz: number, r: number, from: number, to: number, y0: number, y1: number, n: number): Way[] =>
  Array.from({ length: n }, (_, i) => {
    const k = i / (n - 1);
    const a = from + (to - from) * k;
    return [cx + Math.cos(a) * r, y0 + (y1 - y0) * k, cz + Math.sin(a) * r];
  });

const ROUTES: Record<RaceTrackId, Route[]> = {
  sunset_bay: [
    {
      name: 'Vòng quanh Cây Thế Giới',
      ways: [
        { t: 0.012, lat: 4, up: 0.5 }, { t: 0.02, lat: 4, up: 1.8 }, { t: 0.034, lat: 5, up: 9 },
        [10, 25, -8], [28, 37, -24], [54, 46, -14],
        ...helix(90, 48, 44, 4.35, 4.35 + 6.283 + 0.55, 50, 62, 13),
        [170, 52, 4], [206, 32, -14], { t: 0.262, lat: 0, up: 5 }, { t: 0.272, lat: 0, up: 1.2 }, { t: 0.278, lat: 0, up: 0.6 },
      ],
    },
    {
      name: 'Đảo bay trên biển',
      ways: [
        { t: 0.3, lat: -3, up: 0.5 }, { t: 0.306, lat: -4, up: 2 },
        [325, 40, 52], [366, 56, 84], [380, 62, 130], [366, 66, 190], [330, 62, 240], [272, 52, 276], [205, 42, 288], [140, 32, 282],
        { t: 0.545, lat: 0, up: 5 }, { t: 0.556, lat: 0, up: 0.8 },
      ],
    },
  ],
  neon_canyon: [
    {
      name: 'Trên rừng nấm',
      ways: [
        { t: 0.115, lat: 3, up: 0.5 }, { t: 0.122, lat: 3, up: 1.8 }, { t: 0.14, lat: 0, up: 10 }, { t: 0.165, lat: -7, up: 17 }, { t: 0.19, lat: 5, up: 19 },
        { t: 0.215, lat: -6, up: 21 }, { t: 0.24, lat: 6, up: 20 }, { t: 0.262, lat: -4, up: 14 }, { t: 0.28, lat: 0, up: 5 }, { t: 0.29, lat: 0, up: 0.7 },
      ],
    },
    {
      name: 'Giữa đàn cá voi',
      ways: [
        { t: 0.345, lat: 3, up: 0.5 }, { t: 0.352, lat: 4, up: 2 },
        [-262, 36, 118], [-272, 50, 190], [-246, 56, 268], [-190, 56, 335], [-120, 52, 372], [-50, 50, 378], [-5, 46, 362], [24, 36, 330],
        { t: 0.562, lat: 0, up: 9 }, { t: 0.575, lat: 0, up: 0.8 },
      ],
    },
  ],
  frost_peak: [
    {
      name: 'Trong lồng ngực rồng',
      ways: [
        { t: 0.128, lat: 2, up: 0.5 }, { t: 0.134, lat: 2, up: 1.6 }, { t: 0.15, lat: 0, up: 6 }, { t: 0.175, lat: -3, up: 9 }, { t: 0.2, lat: 3, up: 9 },
        { t: 0.222, lat: 0, up: 14 }, { t: 0.24, lat: 0, up: 16 }, { t: 0.262, lat: 0, up: 5 }, { t: 0.272, lat: 0, up: 0.7 },
      ],
    },
    {
      name: 'Cung điện pha lê',
      ways: [
        { t: 0.375, lat: -3, up: 0.5 }, { t: 0.381, lat: -3, up: 2 },
        [142, 56, 118], [110, 60, 152], [98, 57, 205], [116, 48, 262],
        { t: 0.548, lat: 0, up: 7 }, { t: 0.558, lat: 0, up: 0.8 },
      ],
    },
  ],
};

const GLOW: Record<RaceTrackId, [string, string]> = {
  sunset_bay: ['#ffc46a', '#ff8d5c'],
  neon_canyon: ['#5fe0e8', '#8f7bff'],
  frost_peak: ['#9be8ff', '#7fb4ff'],
};

const RAIL_VERT = /* glsl */ `
  varying float vAlong;
  varying float vRim;
  uniform float uLength;
  void main() {
    vAlong = uv.x * uLength;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vRim = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }
`;
const RAIL_FRAG = /* glsl */ `
  varying float vAlong;
  varying float vRim;
  uniform float uTime;
  uniform float uHalo;
  uniform vec3 uA;
  uniform vec3 uB;
  void main() {
    float flow = pow(0.5 + 0.5 * sin(vAlong * 0.16 - uTime * 5.0), 6.0);
    vec3 col = mix(uA, uB, 0.5 + 0.5 * sin(vAlong * 0.03 + 1.0));
    if (uHalo > 0.5) gl_FragColor = vec4(col * vRim * vRim * (0.22 + 0.4 * flow), 1.0);
    else gl_FragColor = vec4(mix(col, vec3(1.0), 0.45 + 0.4 * flow), 1.0);
  }
`;

export interface Orb {
  p: THREE.Vector3;
  taken: boolean;
}

/** Everything the skateboard mode adds to a track: rails, kickers and lights to collect. */
export class SkatePark {
  readonly group = new THREE.Group();
  readonly rails: Rail[] = [];
  readonly kickers: Kicker[] = [];
  readonly orbs: Orb[] = [];
  private readonly lights: THREE.ShaderMaterial[] = [];
  private orbMesh!: THREE.InstancedMesh;
  private orbGlow!: { points: THREE.Points; material: THREE.ShaderMaterial };
  private orbSize = 2.6;

  constructor(private readonly track: RaceTrackSpline, id: RaceTrackId) {
    const [a, b] = GLOW[id];
    const L = track.totalLength;
    for (const r of ROUTES[id]) this.addSkyRail(r, a, b);
    // The big jumps built for the cars work for a board too
    for (const r of track.jumpRamps) {
      const hw = roadFrame(track, r.t * L).halfWidth;
      this.kickers.push({ d: r.t * L - r.length / 2, lat: r.lateralOffset * hw, length: r.length, width: r.width, height: 2.6, pop: 11.5 });
    }
    this.addStreet(id);
    this.buildOrbs(a);
  }

  private wayPoint(w: Way): THREE.Vector3 {
    if (Array.isArray(w)) return new THREE.Vector3(...w);
    const f = roadFrame(this.track, w.t * this.track.totalLength);
    const p = f.pos.addScaledVector(f.right, w.lat);
    p.y += w.up;
    return p;
  }

  private addSkyRail(route: Route, colorA: string, colorB: string) {
    const curve = new THREE.CatmullRomCurve3(route.ways.map((w) => this.wayPoint(w)), false, 'centripetal');
    curve.arcLengthDivisions = 600;
    const length = curve.getLength();
    const n = Math.ceil(length);
    const points = curve.getSpacedPoints(n);
    this.rails.push({ name: route.name, sky: true, points, step: length / n, length });
    const uniforms = (halo: number) => ({
      uTime: { value: 0 }, uLength: { value: length }, uHalo: { value: halo },
      uA: { value: new THREE.Color(colorA).convertLinearToSRGB() }, uB: { value: new THREE.Color(colorB).convertLinearToSRGB() },
    });
    const segs = Math.ceil(length / 2);
    const core = new THREE.ShaderMaterial({ vertexShader: RAIL_VERT, fragmentShader: RAIL_FRAG, uniforms: uniforms(0) });
    const halo = new THREE.ShaderMaterial({
      vertexShader: RAIL_VERT, fragmentShader: RAIL_FRAG, uniforms: uniforms(1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.lights.push(core, halo);
    this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.085, 6), core));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.55, 10), halo);
    glow.renderOrder = 12;
    this.group.add(glow);

    // Ring of light that marks where to get on
    const at = points[3];
    for (const [tube, mat] of [[0.1, core], [0.5, halo]] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, tube, 10, 56), mat);
      ring.position.copy(at).y += 2.6;
      ring.lookAt(ring.position.clone().add(points[6]).sub(at));
      if (mat === halo) ring.renderOrder = 12;
      this.group.add(ring);
    }
    for (let d = 26; d < length - 12; d += 15) {
      const p = points[Math.round((d / length) * n)].clone();
      p.y += 1.25;
      this.orbs.push({ p, taken: false });
    }
  }

  /** Steel rails, kickers and lines of light, spread over whatever stretch of road is still empty. */
  private addStreet(id: RaceTrackId) {
    const { track } = this;
    const L = track.totalLength;
    const gates = ROUTES[id].flatMap((r) => [r.ways[0], r.ways[r.ways.length - 1]]).map((w) => (w as { t: number }).t * L);
    const busy = [...gates, ...track.jumpRamps.map((r) => r.t * L), 0];
    const free = (d: number, reach: number) => busy.every((b) => Math.abs(((((d - b) % L) + L * 1.5) % L) - L / 2) > reach);
    const steel: THREE.BufferGeometry[] = [];
    const ramps: THREE.BufferGeometry[] = [];
    const count = Math.round(L / 95);
    for (let i = 0; i < count; i++) {
      const d = ((i + 0.6) / count) * L;
      const lat = [-5, 3.5, 0, 6, -2.5][i % 5];
      if (free(d + 14, 44) && i % 3 !== 2) {
        // Kicker leading onto a rail
        this.addKicker(d, lat, ramps);
        this.addSteelRail(d + 15, lat, 26 + (i % 4) * 6, steel);
      } else if (free(d, 30)) this.addKicker(d, -lat, ramps);
      for (let k = 0; k < 7; k++) {
        const f = roadFrame(track, d - 46 + k * 5.5);
        const p = f.pos.addScaledVector(f.right, lat * 0.6 + Math.sin(k * 0.75 + i) * 4);
        p.y += 1;
        this.orbs.push({ p, taken: false });
      }
    }
    const steelMat = new THREE.MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.28, metalness: 0.9 });
    const rampMat = new THREE.MeshStandardMaterial({ color: '#a77b50', roughness: 0.8, vertexColors: true });
    for (const [list, mat] of [[steel, steelMat], [ramps, rampMat]] as const) {
      if (!list.length) continue;
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      for (const g of list) g.dispose();
    }
  }

  private addKicker(d: number, lat: number, out: THREE.BufferGeometry[]) {
    const k: Kicker = { d, lat, length: 5, width: 4.4, height: 1.15, pop: 9.6 };
    this.kickers.push(k);
    const f = roadFrame(this.track, d);
    const up = new THREE.Vector3().crossVectors(f.right, f.tangent).normalize();
    const at = (along: number, side: number, h: number) =>
      f.pos.clone().addScaledVector(f.right, lat + side * k.width * 0.5).addScaledVector(f.tangent, along).addScaledVector(up, h);
    const pos: number[] = [];
    const col: number[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, e: THREE.Vector3, s: number) => {
      for (const p of [a, b, c, a, c, e]) {
        pos.push(p.x, p.y, p.z);
        col.push(s, s, s);
      }
    };
    const rows = 10;
    for (let i = 0; i < rows; i++) {
      const [x0, x1] = [(i / rows) * k.length, ((i + 1) / rows) * k.length];
      const [h0, h1] = [rampHeight(k, x0), rampHeight(k, x1)];
      quad(at(x0, -1, h0 + 0.02), at(x0, 1, h0 + 0.02), at(x1, 1, h1 + 0.02), at(x1, -1, h1 + 0.02), i % 2 ? 1 : 0.9);
      quad(at(x0, 1, -0.4), at(x1, 1, -0.4), at(x1, 1, h1), at(x0, 1, h0), 0.45);
      quad(at(x1, -1, -0.4), at(x0, -1, -0.4), at(x0, -1, h0), at(x1, -1, h1), 0.45);
    }
    quad(at(k.length, 1, -0.4), at(k.length, -1, -0.4), at(k.length, -1, k.height), at(k.length, 1, k.height), 0.4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    out.push(g);
    for (const x of [0, 5, 10]) {
      const r = roadFrame(this.track, d + k.length + x);
      const p = r.pos.addScaledVector(r.right, lat);
      p.y += 3.1 + Math.sin((x / 10) * Math.PI) * 1.1;
      this.orbs.push({ p, taken: false });
    }
  }

  private addSteelRail(d: number, lat: number, length: number, out: THREE.BufferGeometry[]) {
    const n = Math.ceil(length);
    const points = Array.from({ length: n + 1 }, (_, i) => {
      const f = roadFrame(this.track, d + (i / n) * length);
      const p = f.pos.addScaledVector(f.right, lat);
      p.y += 0.62;
      return p;
    });
    const curve = new THREE.CatmullRomCurve3(points);
    this.rails.push({ name: 'Ray thép', sky: false, points, step: length / n, length });
    out.push(new THREE.TubeGeometry(curve, n, 0.075, 8));
    for (let i = 0; i <= n; i += 5) {
      const p = points[i];
      out.push(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8).translate(p.x, p.y - 0.45, p.z));
    }
  }

  private buildOrbs(color: string) {
    const n = this.orbs.length;
    this.orbMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.65) }), n);
    this.orbMesh.frustumCulled = false;
    const c = new THREE.Color(color).convertLinearToSRGB().multiplyScalar(0.75);
    this.orbGlow = createGlowPoints(this.orbs.map((o): GlowSpot => ({ p: o.p, c, size: this.orbSize, blink: 0 })));
    this.orbGlow.points.renderOrder = 12;
    this.orbGlow.points.frustumCulled = false;
    this.group.add(this.orbMesh, this.orbGlow.points);
    this.resetOrbs();
  }

  private readonly m = new THREE.Matrix4();

  private showOrb(i: number, on: boolean) {
    const { p } = this.orbs[i];
    this.orbs[i].taken = !on;
    this.m.makeScale(+on, +on, +on).setPosition(p);
    this.orbMesh.setMatrixAt(i, this.m);
    this.orbMesh.instanceMatrix.needsUpdate = true;
    const size = this.orbGlow.points.geometry.attributes.aSize as THREE.BufferAttribute;
    size.setX(i, on ? this.orbSize : 0);
    size.needsUpdate = true;
  }

  takeOrb(i: number) {
    this.showOrb(i, false);
  }

  resetOrbs() {
    this.orbs.forEach((_, i) => this.showOrb(i, true));
  }

  /** Height of whatever ramp covers this spot, and the ramp itself. */
  rampAt(d: number, lat: number): { height: number; kicker: Kicker } | null {
    const L = this.track.totalLength;
    for (const k of this.kickers) {
      const x = ((((d - k.d) % L) + L) % L);
      if (x < k.length && Math.abs(lat - k.lat) < k.width * 0.5 + 0.2) return { height: rampHeight(k, x), kicker: k };
    }
    return null;
  }

  update(now: number) {
    for (const m of this.lights) m.uniforms.uTime.value = now;
    this.orbGlow.material.uniforms.uTime.value = now;
  }
}

export function rampHeight(k: Kicker, x: number): number {
  return k.height * Math.pow(THREE.MathUtils.clamp(x / k.length, 0, 1), k.length > 8 ? 1 : 1.5);
}
