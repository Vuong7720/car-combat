import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CarTypeId } from '../config/constants';
import { loftBody } from './carBody';
import { airfoil, armour, CarShell, floorPlate, Greenhouse, mirrorX, patch, quad, rod, sidePlate, strip } from './carShell';
import { buildWheel, WheelSpec } from './proWheels';

export interface ProCarMats {
  paint: THREE.Material;
  accent: THREE.Material;
  /** Structural carbon fibre. */
  carbon: THREE.Material;
  /** Matt black used inside openings; double sided. */
  dark: THREE.Material;
  glass: THREE.Material;
  metal: THREE.Material;
  steel: THREE.Material;
  tire: THREE.Material;
  rim: THREE.Material;
  head: THREE.Material;
  tail: THREE.Material;
  decal: THREE.Material;
}

export interface ProCarParts {
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  /** x, z, width and length of the contact shadow under each wheel. */
  footprints: [number, number, number, number][];
  exhausts: [number, number, number][];
  frontZ: number;
  shadow: [width: number, length: number];
}

type P2 = [number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const [OUT, UP, AHEAD, BACK] = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1), V(0, 0, -1)];

class Builder {
  readonly parts: ProCarParts = { wheels: [], frontWheels: [], footprints: [], exhausts: [], frontZ: 2.4, shadow: [3.6, 5.6] };

  constructor(readonly group: THREE.Group, readonly m: ProCarMats) {}

  add(g: THREE.BufferGeometry, mat: THREE.Material, cast = false) {
    const o = new THREE.Mesh(g, mat);
    o.castShadow = cast;
    this.group.add(o);
  }

  /** The part and its mirror image on the other side. */
  pair(g: THREE.BufferGeometry, mat: THREE.Material, cast = false) {
    this.add(g, mat, cast);
    this.add(mirrorX(g), mat, cast);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, r = 0.03, rx = 0, rz = 0) {
    return [new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).rotateX(rx).rotateZ(rz).translate(x, y, z), mat] as const;
  }

  /** `plain` wheels use two materials instead of five, for vehicles with many of them. */
  wheel(x: number, y: number, z: number, s: Omit<WheelSpec, 'side'>, plain = false) {
    const { tire, rim, dark, steel, accent } = this.m;
    const mats = plain ? { tire: dark, rim, dark, disc: rim, caliper: rim } : { tire, rim, dark, disc: steel, caliper: accent };
    for (const side of [1, -1] as const) {
      const w = buildWheel({ ...s, side }, mats);
      w.pivot.position.set(side * x, y, z);
      this.group.add(w.pivot);
      this.parts.wheels.push(w.spin);
      if (s.front) this.parts.frontWheels.push(w.pivot);
      this.parts.footprints.push([side * x, z, s.width * 1.9, s.radius * 2.3]);
    }
  }

  pipe(x: number, y: number, z: number, r: number) {
    for (const s of [-1, 1]) {
      this.add(new THREE.CylinderGeometry(r, r * 0.95, 0.3, 18, 1, true).rotateX(Math.PI / 2).translate(s * x, y, z), this.m.steel);
      this.add(new THREE.TorusGeometry(r, r * 0.12, 6, 18).translate(s * x, y, z - 0.15), this.m.steel);
      this.add(new THREE.CircleGeometry(r * 0.95, 16).rotateY(Math.PI).translate(s * x, y, z - 0.06), this.m.dark);
      this.parts.exhausts.push([s * x, y, z - 0.17]);
    }
  }

  /** Race number on both flanks, reading the right way round on each. */
  numbers(shell: CarShell, z0: number, z1: number, y0: number, y1: number) {
    const left = (z: number, y: number) => shell.flank(z, y).multiply(V(-1, 1, 1));
    this.add(patch(shell.flank, (s) => [z1 + (z0 - z1) * s, y0], (s) => [z1 + (z0 - z1) * s, y1], OUT, 0.007, 14, 8), this.m.decal);
    this.add(patch(left, (s) => [z0 + (z1 - z0) * s, y0], (s) => [z0 + (z1 - z0) * s, y1], V(-1, 0, 0), 0.007, 14, 8), this.m.decal);
  }
}

/** Mid-engined hypercar. */
function hypercar(b: Builder) {
  const { m } = b;
  const shell = new CarShell({
    front: 2.74, rear: -2.52, frontRound: 1.3, rearRound: 0.75, frontBlunt: 2.35, rearBlunt: 3.4,
    halfWidth: [[-2.52, 1.14], [-1.5, 1.2], [-0.35, 1.07], [0.6, 1.09], [1.62, 1.17], [2.74, 1.14]],
    sill: [[-2.52, 0.44], [-2.05, 0.22], [2.0, 0.2], [2.74, 0.2]],
    shoulder: [[-2.52, 1.0], [-2.1, 1.12], [-1.5, 1.2], [-0.5, 1.02], [0.55, 0.94], [1.15, 1.02], [1.62, 1.1], [2.15, 0.93], [2.74, 0.6]],
    crown: [[-2.52, 0.0], [-1.5, -0.05], [0, 0.02], [1.1, -0.04], [1.65, -0.17], [2.2, -0.1], [2.74, 0.02]],
    noseLean: [[0, 0.08], [0.3, 0.02], [0.6, -0.06], [1, -0.34]],
    tailLean: [[0, 0.34], [0.35, 0.1], [0.75, -0.02], [1, -0.1]],
    arches: [{ z: 1.62, y: 0.47, r: 0.53, flare: 0.07 }, { z: -1.5, y: 0.5, r: 0.57, flare: 0.09 }],
    tuck: 0.1, tumble: 0.11, crease: [0.62, 0.03],
    scoop: { z: -0.45, length: 0.55, at: 0.42, depth: 0.17 },
  });
  b.add(shell.skin(), m.paint, true);
  b.add(shell.underside(0.78), m.dark);

  const cabin = new Greenhouse({
    halfWidth: [[-2.1, 0.3], [-1.3, 0.68], [-0.3, 0.86], [0.55, 0.84], [1.1, 0.7], [1.45, 0.42]],
    base: [[-2.1, 1.04], [-0.4, 0.95], [1.45, 0.86]],
    roof: [[-2.1, 1.1], [-1.3, 1.37], [-0.4, 1.51], [0.1, 1.49], [0.6, 1.34], [1.45, 0.88]],
    square: 2.7, lean: 0.3,
  });
  b.add(cabin.glass(), m.glass, true);
  b.add(patch(cabin.at, (s) => [0.2 - s * 1.35, 0.25], (s) => [0.2 - s * 1.35, 0.75], UP, 0.014, 16, 14), m.paint);
  b.pair(patch(cabin.at, (s) => [-0.62 - s * 1.45, 0.02], (s) => [-0.95 - s * 1.12, 0.29], OUT, 0.016, 16, 8), m.paint);
  b.pair(strip(cabin.at, [[0.24, 0.25], [0.75, 0.15], [1.3, 0.05]], 0.075, OUT, 0.016), m.paint);
  // Louvres over the engine
  for (let i = 0; i < 5; i++) b.add(strip(cabin.at, [[-1.25 - i * 0.15, 0.32], [-1.25 - i * 0.15, 0.5], [-1.25 - i * 0.15, 0.68]], 0.085, UP, 0.03), m.carbon);

  // Nose: three openings, blade splitter and arrow-shaped lights
  b.add(quad(shell.nose, [[-0.4, 0.26], [0.4, 0.26], [0.5, 0.42], [-0.5, 0.42]], AHEAD, 0.006, 20), m.dark);
  b.pair(quad(shell.nose, [[0.6, 0.25], [1.06, 0.27], [1.1, 0.56], [0.68, 0.45]], AHEAD, 0.006), m.dark);
  b.pair(strip(shell.nose, [[0.62, 0.47], [0.86, 0.36], [1.08, 0.33]], 0.035, AHEAD, 0.03), m.accent);
  b.pair(quad(shell.nose, [[0.56, 0.555], [1.08, 0.66], [1.13, 0.82], [0.72, 0.665]], AHEAD, 0.008), m.dark);
  b.pair(strip(shell.nose, [[0.6, 0.575], [0.84, 0.64], [1.08, 0.70]], 0.03, AHEAD, 0.02), m.head);
  b.pair(strip(shell.nose, [[1.08, 0.70], [1.11, 0.80]], 0.028, AHEAD, 0.02), m.head);
  b.pair(quad(shell.nose, [[0.78, 0.66], [0.9, 0.69], [0.93, 0.74], [0.82, 0.71]], AHEAD, 0.02), m.head);
  b.add(shell.blade(1.95, 2.74, 0.07, 0.13, 0.17), m.carbon);
  b.pair(quad(shell.topAt, [[0.22, 1.72], [0.56, 1.62], [0.5, 1.92], [0.26, 2.06]], UP, 0.008), m.dark);
  for (let i = 0; i < 3; i++) b.pair(strip(shell.topAt, [[0.25, 1.8 + i * 0.09], [0.52, 1.7 + i * 0.09]], 0.03, UP, 0.02), m.carbon);

  // Flanks
  b.pair(strip(shell.flank, [[0.72, 0.9], [0.78, 0.6], [0.55, 0.3], [-0.25, 0.3], [-0.42, 0.62], [-0.3, 0.97]], 0.014, OUT), m.dark);
  b.pair(quad(shell.flank, [[-0.36, 0.42], [-0.86, 0.36], [-0.9, 0.88], [-0.66, 0.95]], OUT, 0.006), m.dark);
  b.pair(strip(shell.flank, [[1.02, 0.3], [0.3, 0.35], [-0.4, 0.52], [-0.62, 0.86]], 0.05, OUT, 0.03), m.carbon);
  b.pair(quad(shell.flank, [[1.0, 0.62], [0.88, 0.5], [0.86, 0.78], [0.98, 0.88]], OUT, 0.006), m.dark);
  b.add(shell.blade(-0.92, 1.06, 0.06, 0.13, 0.17), m.carbon);
  b.numbers(shell, -0.22, 0.42, 0.42, 0.88);
  b.pair(rod(V(0.8, 1.05, 0.78), V(1.12, 1.17, 0.74), 0.022), m.carbon);
  b.pair(new THREE.SphereGeometry(1, 14, 10).scale(0.13, 0.065, 0.1).translate(1.17, 1.19, 0.72), m.paint);

  // Stripes from nose to roof
  for (const x of [-0.13, 0.13]) b.add(quad(shell.topAt, [[x - 0.05, 2.62], [x + 0.05, 2.62], [x + 0.07, 1.42], [x - 0.07, 1.42]], UP, 0.006, 4, 14), m.accent);
  for (const a of [0.446, 0.554]) b.add(strip(cabin.at, [[0.18, a], [-0.5, a], [-1.12, a]], 0.13, UP, 0.02), m.accent);

  // Tail: full-width light, mesh panel, diffuser and swan-neck wing
  b.add(quad(shell.tail, [[-0.86, 0.5], [0.86, 0.5], [0.98, 0.9], [-0.98, 0.9]], BACK, 0.014, 40, 8), m.dark);
  for (const y of [0.58, 0.66, 0.74]) b.add(strip(shell.tail, [[-0.86, y], [0, y], [0.86, y]], 0.016, BACK, 0.024, 14), m.metal);
  // Ducktail lip and slats over the engine bay
  b.add(strip(shell.top, [[-2.42, -0.9], [-2.42, 0], [-2.42, 0.9]], 0.07, UP, 0.03, 12), m.carbon);
  for (let i = 0; i < 4; i++) b.pair(strip(shell.topAt, [[0.36, -1.98 - i * 0.1], [0.78, -1.9 - i * 0.1]], 0.05, UP, 0.012), m.dark);
  b.add(strip(shell.tail, [[-1.08, 0.88], [-0.6, 0.84], [0, 0.83], [0.6, 0.84], [1.08, 0.88]], 0.045, BACK, 0.03), m.tail);
  b.pair(strip(shell.tail, [[1.06, 0.88], [0.98, 0.72], [0.7, 0.7]], 0.03, BACK, 0.03), m.tail);
  b.add(shell.blade(-2.52, -2.1, 0.03, 0.36, 0.4), m.carbon);
  for (const x of [-0.66, -0.33, 0, 0.33, 0.66]) b.add(sidePlate([[-2.42, 0.17], [-1.95, 0.14], [-1.95, 0.4], [-2.5, 0.42]], x, 0.03), m.carbon);
  b.pipe(0.15, 0.64, -2.5, 0.085);
  b.add(airfoil(2.24, 0.46, 0.13, (u) => ({ y: 1.62 - 0.05 * u * u, z: -2.3 + 0.06 * u * u })), m.carbon, true);
  b.pair(sidePlate([[-2.62, 1.44], [-2.02, 1.5], [-2.02, 1.68], [-2.62, 1.74]], 1.12, 0.03), m.accent);
  b.pair(sidePlate([[-2.0, 1.05], [-1.82, 1.08], [-2.05, 1.68], [-2.32, 1.72], [-2.32, 1.65], [-2.14, 1.6]], 0.48, 0.035), m.carbon);

  b.wheel(1.03, 0.47, 1.62, { radius: 0.47, width: 0.36, rim: 0.76, style: 'split', front: true });
  b.wheel(1.03, 0.5, -1.5, { radius: 0.5, width: 0.44, rim: 0.76, style: 'split', front: false });
  Object.assign(b.parts, { frontZ: 2.72, shadow: [3.5, 6.2] });
}

/** Trophy-truck style 4x4. */
function offroader(b: Builder) {
  const { m } = b;
  const arches = [{ z: 1.52, y: 0.78, r: 0.88, flare: 0.16 }, { z: -1.5, y: 0.78, r: 0.88, flare: 0.16 }];
  const shell = new CarShell({
    front: 2.42, rear: -2.55, frontRound: 0.62, rearRound: 0.4, frontBlunt: 4.2, rearBlunt: 5.5,
    halfWidth: [[-2.55, 1.24], [0, 1.27], [2.42, 1.22]],
    sill: [[-2.55, 1.0], [-2.1, 0.84], [2.0, 0.84], [2.42, 1.0]],
    shoulder: [[-2.55, 1.76], [-1.5, 1.85], [0.4, 1.83], [1.5, 1.82], [2.42, 1.66]],
    crown: [[-2.55, 0.02], [0.8, 0.1], [1.6, 0.13], [2.42, 0.03]],
    noseLean: [[0, -0.06], [0.45, 0.05], [1, -0.08]],
    tailLean: [[0, 0.14], [0.5, 0], [1, 0.02]],
    arches, tuck: 0.06, tumble: 0.07, crease: [0.7, 0.03],
    scoop: { z: 0, length: 0.55, at: 0.35, depth: 0.06 },
  });
  b.add(shell.skin(), m.paint, true);
  b.add(shell.underside(0.7), m.dark);
  for (const a of arches) b.pair(shell.archTrim(a, 0.13, 0.045), m.carbon);

  const cabin = new Greenhouse({
    halfWidth: [[-2.4, 1.06], [-1.2, 1.12], [0.4, 1.12], [1.12, 1.04]],
    base: [[-2.4, 1.7], [1.12, 1.76]],
    roof: [[-2.4, 1.76], [-2.3, 2.1], [-2.14, 2.4], [-1.95, 2.5], [-0.6, 2.55], [0.1, 2.52], [0.42, 2.38], [1.12, 1.8]],
    square: 7, lean: 0.13,
  });
  b.add(cabin.glass(), m.glass, true);
  b.add(patch(cabin.at, (s) => [0.26 - s * 2.3, 0.2], (s) => [0.26 - s * 2.3, 0.8], UP, 0.018, 16, 18), m.paint);
  b.pair(strip(cabin.at, [[0.26, 0.21], [0.6, 0.17], [1.06, 0.03]], 0.12, OUT, 0.018), m.paint);
  for (const z of [-0.5, -1.45]) b.pair(strip(cabin.at, [[z, 0.02], [z, 0.12], [z, 0.23]], 0.13, OUT, 0.014), m.carbon);
  b.pair(patch(cabin.at, (s) => [-1.75 - s * 0.6, 0.01], (s) => [-1.68 - s * 0.42, 0.24], OUT, 0.018, 12, 8), m.paint);

  // Face: slatted grille between square lamps
  b.add(quad(shell.nose, [[-0.72, 1.16], [0.72, 1.16], [0.76, 1.56], [-0.76, 1.56]], AHEAD, 0.008, 20), m.dark);
  for (const y of [1.24, 1.36, 1.48]) b.add(strip(shell.nose, [[-0.7, y], [0, y], [0.7, y]], 0.045, AHEAD, 0.035), m.metal);
  b.add(strip(shell.nose, [[-0.76, 1.6], [0, 1.6], [0.76, 1.6]], 0.03, AHEAD, 0.02), m.accent);
  b.pair(quad(shell.nose, [[0.8, 1.2], [1.08, 1.2], [1.1, 1.56], [0.82, 1.56]], AHEAD, 0.01), m.dark);
  b.pair(strip(shell.nose, [[1.06, 1.24], [0.84, 1.24], [0.85, 1.52], [1.07, 1.52]], 0.035, AHEAD, 0.024), m.head);
  b.pair(quad(shell.nose, [[0.89, 1.31], [1.02, 1.31], [1.02, 1.45], [0.89, 1.45]], AHEAD, 0.024), m.head);

  // Bumper, skid plate and recovery bar
  b.add(...b.box(2.36, 0.28, 0.34, 0, 0.98, 2.5, m.carbon, 0.06), true);
  b.add(...b.box(1.3, 0.05, 0.62, 0, 0.74, 2.34, m.steel, 0.02, 0.62));
  b.pair(...b.box(0.1, 0.16, 0.1, 0.46, 0.98, 2.7, m.accent, 0.03));
  const hoop = [V(-0.68, 1.06, 2.6), V(-0.6, 1.34, 2.66), V(0, 1.4, 2.7), V(0.6, 1.34, 2.66), V(0.68, 1.06, 2.6)];
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hoop), 24, 0.045, 8), m.metal);

  // Bonnet scoop, shut lines, steps
  b.add(quad(shell.topAt, [[-0.36, 1.28], [0.36, 1.28], [0.3, 1.9], [-0.3, 1.9]], UP, 0.05), m.carbon);
  b.pair(quad(shell.topAt, [[0.08, 1.42], [0.28, 1.42], [0.24, 1.78], [0.08, 1.78]], UP, 0.056), m.dark);
  b.pair(strip(shell.flank, [[0.55, 1.8], [0.55, 1.15], [0.42, 0.95], [-0.4, 0.95], [-0.52, 1.2], [-0.52, 1.8]], 0.016, OUT), m.dark);
  b.pair(...b.box(0.05, 0.05, 0.2, 1.31, 1.56, -0.32, m.carbon, 0.02));
  b.pair(rod(V(1.34, 0.72, -0.62), V(1.34, 0.72, 0.62), 0.06), m.metal);
  for (const z of [-0.42, 0.42]) b.pair(rod(V(1.34, 0.72, z), V(0.95, 0.9, z), 0.035), m.metal);
  b.numbers(shell, -0.38, 0.4, 1.08, 1.64);
  b.pair(strip(shell.flank, [[2.0, 1.76], [0.6, 1.76], [-2.3, 1.72]], 0.05, OUT, 0.01, 10), m.accent);
  b.pair(rod(V(1.04, 1.86, 0.72), V(1.36, 1.95, 0.7), 0.028), m.carbon);
  b.pair(...b.box(0.16, 0.24, 0.12, 1.42, 1.98, 0.7, m.carbon, 0.05));

  // Roof rack with a light bar
  b.pair(rod(V(0.72, 2.62, -1.4), V(0.72, 2.6, 0.12), 0.03), m.metal);
  for (const z of [-1.3, -0.85, -0.4, 0.05]) b.add(rod(V(-0.76, 2.6, z), V(0.76, 2.6, z), 0.025), m.metal);
  b.add(...b.box(1.5, 0.13, 0.12, 0, 2.62, 0.24, m.carbon, 0.04));
  for (let i = 0; i < 7; i++) b.add(...b.box(0.17, 0.08, 0.03, -0.6 + i * 0.2, 2.62, 0.31, m.head, 0.012));

  // Tail: vertical lamps, spare wheel, bumper
  b.pair(quad(shell.tail, [[0.86, 1.18], [1.06, 1.18], [1.06, 1.68], [0.86, 1.68]], BACK, 0.01), m.dark);
  b.pair(strip(shell.tail, [[0.96, 1.22], [0.96, 1.64]], 0.07, BACK, 0.02), m.tail);
  b.add(...b.box(2.36, 0.24, 0.28, 0, 1.0, -2.58, m.carbon, 0.06));
  const spare = buildWheel({ radius: 0.52, width: 0.32, rim: 0.6, style: 'offroad', front: false, side: 1 }, { tire: m.tire, rim: m.rim, dark: m.dark, disc: m.steel, caliper: m.accent }).pivot;
  spare.position.set(0, 1.5, -2.78);
  spare.rotation.y = Math.PI / 2;
  b.group.add(spare);
  b.pipe(0.72, 0.84, -2.44, 0.09);

  // Long-travel suspension
  for (const z of [1.52, -1.5]) {
    b.add(rod(V(-1.1, 0.78, z), V(1.1, 0.78, z), 0.1), m.metal);
    b.add(new THREE.SphereGeometry(0.22, 14, 10).translate(0.15, 0.82, z), m.metal);
    b.pair(rod(V(0.74, 0.85, z - 0.2), V(0.6, 1.4, z - 0.12), 0.07), m.accent);
  }
  b.wheel(1.2, 0.78, 1.52, { radius: 0.76, width: 0.5, rim: 0.6, style: 'offroad', front: true });
  b.wheel(1.2, 0.78, -1.5, { radius: 0.76, width: 0.5, rim: 0.6, style: 'offroad', front: false });
  Object.assign(b.parts, { frontZ: 2.7, shadow: [4.0, 6.0] });
}

/** Faceted stealth crawler with a ram prow. */
function crawler(b: Builder) {
  const { m } = b;
  b.add(
    armour([
      { z: -2.35, pts: [[0, 0.62], [0.78, 0.62], [0.92, 0.95], [0.86, 1.2], [0.6, 1.3], [0, 1.3]] },
      { z: -1.9, pts: [[0, 0.42], [0.92, 0.42], [1.08, 0.95], [1.02, 1.32], [0.72, 1.5], [0, 1.52]] },
      { z: 0.35, pts: [[0, 0.38], [0.95, 0.38], [1.1, 0.95], [1.04, 1.34], [0.74, 1.56], [0, 1.6]] },
      { z: 1.05, pts: [[0, 0.38], [0.95, 0.38], [1.1, 0.92], [1.03, 1.26], [0.78, 1.36], [0, 1.4]] },
      { z: 2.1, pts: [[0, 0.42], [0.86, 0.42], [1.02, 0.78], [0.94, 0.94], [0.7, 1.02], [0, 1.06]] },
      { z: 2.55, pts: [[0, 0.52], [0.6, 0.52], [0.78, 0.7], [0.72, 0.76], [0.54, 0.8], [0, 0.82]] },
    ]),
    m.paint, true
  );
  /** Flat panel standing just off a facet. */
  const facet = (pts: THREE.Vector3[], mat: THREE.Material, lift = 0.012) => {
    const n = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
    if (n.dot(V(1, 1, 0.5)) < 0) n.negate();
    const q = pts.map((p) => p.clone().addScaledVector(n, lift));
    const g = new THREE.BufferGeometry().setFromPoints(q);
    const right = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).dot(n) > 0;
    g.setIndex(right ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    g.computeVertexNormals();
    b.pair(g, mat);
  };
  // Windscreen slot and side glazing, split by a centre spine
  facet([V(0.05, 1.56, 0.47), V(0.66, 1.52, 0.47), V(0.7, 1.41, 0.95), V(0.05, 1.43, 0.95)], m.glass);
  facet([V(1.03, 1.35, 0.32), V(0.8, 1.51, 0.3), V(0.8, 1.49, -0.7), V(1.02, 1.34, -0.55)], m.glass);
  // Glacis lights: two blades each side
  facet([V(0.3, 1.0, 2.2), V(0.74, 0.96, 2.18), V(0.72, 0.93, 2.27), V(0.3, 0.97, 2.28)], m.head, 0.02);
  facet([V(0.94, 0.94, 2.1), V(1.0, 0.8, 2.1), V(0.93, 0.78, 2.26), V(0.87, 0.89, 2.26)], m.head, 0.02);
  facet([V(0.12, 1.38, 1.12), V(0.2, 1.378, 1.12), V(0.17, 1.08, 2.04), V(0.1, 1.085, 2.04)], m.accent, 0.012);
  facet([V(0.42, 1.36, 1.2), V(0.7, 1.33, 1.2), V(0.68, 1.2, 1.55), V(0.42, 1.24, 1.55)], m.dark, 0.014);
  // Engine deck: grilles between ribs
  for (let i = 0; i < 6; i++) b.add(...b.box(1.2, 0.05, 0.1, 0, 1.57, -0.75 - i * 0.18, m.carbon, 0.015, 0.35));
  b.add(...b.box(1.34, 0.02, 1.16, 0, 1.54, -1.2, m.dark, 0.008));
  b.add(strip((x, y) => V(x, y, -2.36), [[-0.8, 1.16], [0, 1.16], [0.8, 1.16]], 0.05, BACK, 0.02), m.tail);
  b.pair(strip((x, y) => V(x, y, -2.36), [[0.8, 1.16], [0.86, 0.98]], 0.05, BACK, 0.02), m.tail);
  b.add(...b.box(1.4, 0.3, 0.08, 0, 0.86, -2.36, m.dark, 0.02));

  // Track units
  const loop = new THREE.CatmullRomCurve3(
    ([[1.15, 0.05], [1.72, 0.22], [2.04, 0.56], [1.86, 0.92], [1.4, 1.02], [0, 0.99], [-1.4, 1.02], [-1.86, 0.92], [-2.04, 0.56], [-1.72, 0.22], [-1.15, 0.05], [0, 0.04]] as P2[]).map(([z, y]) => V(0, y, z)),
    true, 'centripetal'
  );
  const x0 = 1.4;
  const links = 58;
  const pad = new THREE.BoxGeometry(0.6, 0.055, 0.115);
  const cleat = new THREE.BoxGeometry(0.56, 0.05, 0.04);
  const band: number[] = [];
  const bandIdx: number[] = [];
  for (let i = 0; i <= links; i++) {
    const p = loop.getPointAt((i % links) / links);
    const t = loop.getTangentAt((i % links) / links);
    const a = Math.atan2(-t.y, t.z);
    band.push(x0 - 0.24, p.y, p.z, x0 + 0.24, p.y, p.z);
    if (i === links) break;
    bandIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const n = V(0, t.z, -t.y);
    // Points outwards: the loop runs front to back along the top
    if (n.y * (p.y - 0.53) + n.z * p.z * 0.3 < 0) n.negate();
    b.pair(pad.clone().rotateX(a).translate(x0, p.y, p.z), m.tire, true);
    b.pair(cleat.clone().rotateX(a).translate(x0 + n.x * 0.04, p.y + n.y * 0.045, p.z + n.z * 0.045), m.metal);
  }
  const belt = new THREE.BufferGeometry();
  belt.setAttribute('position', new THREE.Float32BufferAttribute(band, 3));
  belt.setIndex(bandIdx);
  belt.computeVertexNormals();
  b.pair(belt, m.dark);
  for (const [z, y, r] of [[1.62, 0.6, 0.34], [0.95, 0.38, 0.3], [0.32, 0.38, 0.3], [-0.32, 0.38, 0.3], [-0.95, 0.38, 0.3], [-1.62, 0.6, 0.34]]) {
    b.wheel(x0, y, z, { radius: r, width: 0.5, rim: 0.82, style: 'aero', front: false }, true);
  }
  b.parts.footprints = [[x0, 0, 1.0, 4.4], [-x0, 0, 1.0, 4.4]];

  // Bevelled side armour over the tracks, in three plates
  const plate = (outline: P2[], mat: THREE.Material, x: number, deep: number) => {
    const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 });
    b.pair(g.rotateY(Math.PI / 2).translate(x, 0, 0), mat, true);
  };
  plate([[2.0, 1.02], [1.86, 1.2], [0.78, 1.26], [0.78, 0.78], [1.3, 0.72], [1.72, 0.84]], m.paint, 1.62, 0.1);
  plate([[0.66, 1.26], [-0.66, 1.26], [-0.66, 0.74], [0.66, 0.74]], m.paint, 1.62, 0.1);
  plate([[-0.78, 1.26], [-1.9, 1.2], [-2.05, 1.02], [-1.75, 0.84], [-1.3, 0.72], [-0.78, 0.78]], m.paint, 1.62, 0.1);
  plate([[1.95, 1.12], [-1.95, 1.12], [-1.95, 1.2], [1.95, 1.2]], m.carbon, 1.06, 0.62);
  b.pair(...b.box(0.02, 0.05, 1.1, 1.785, 1.0, 0, m.accent, 0.008));

  // Ram prow
  const prow: P2[] = [[0, 3.02], [1.62, 2.36], [1.7, 2.2], [1.6, 2.16], [0, 2.78]];
  b.pair(floorPlate(prow, 0.2, 0.42), m.metal, true);
  b.pair(floorPlate([[0, 3.09], [1.7, 2.39], [1.76, 2.2], [1.6, 2.14], [0, 2.8]], 0.13, 0.1), m.accent);
  b.pair(floorPlate([[0, 3.05], [1.64, 2.38], [1.72, 2.2], [1.6, 2.14], [0, 2.8]], 0.6, 0.05), m.carbon);
  b.pair(rod(V(0.7, 0.6, 1.9), V(0.7, 0.5, 2.6), 0.09), m.metal);
  b.pipe(0.6, 0.86, -2.36, 0.11);
  Object.assign(b.parts, { frontZ: 2.98, shadow: [4.4, 6.2] });
}

/** Current-generation single-seater with halo and ground-effect floor. */
function formula(b: Builder) {
  const { m } = b;
  b.add(
    loftBody([
      { z: -2.35, w: 0.12, y0: 0.42, y1: 0.66, n: 2.6 },
      { z: -1.7, w: 0.22, y0: 0.32, y1: 0.86, n: 2.6, tuck: 0.3 },
      { z: -0.9, w: 0.34, y0: 0.26, y1: 1.02, n: 2.8, tuck: 0.3 },
      { z: -0.3, w: 0.42, y0: 0.24, y1: 0.98, n: 3, tuck: 0.22 },
      { z: 0.5, w: 0.42, y0: 0.26, y1: 0.92, n: 3.2, tuck: 0.2 },
      { z: 1.2, w: 0.33, y0: 0.34, y1: 0.84, n: 3.2, tuck: 0.2 },
      { z: 2.1, w: 0.22, y0: 0.36, y1: 0.66, n: 3, tuck: 0.16 },
      { z: 2.75, w: 0.15, y0: 0.32, y1: 0.48, n: 2.6, tuck: 0.1 },
      { z: 3.02, w: 0.08, y0: 0.32, y1: 0.4, n: 2.2 },
    ], 8),
    m.paint, true
  );
  // Airbox and engine cover running into a fin
  b.add(
    loftBody([
      { z: -2.1, w: 0.05, y0: 0.6, y1: 0.8, n: 2.4 },
      { z: -1.4, w: 0.12, y0: 0.8, y1: 1.12, n: 2.4, tuck: 0.4 },
      { z: -0.8, w: 0.2, y0: 0.85, y1: 1.36, n: 2.4, tuck: 0.4 },
      { z: -0.46, w: 0.2, y0: 0.9, y1: 1.48, n: 2.5, tuck: 0.25 },
      { z: -0.36, w: 0.17, y0: 1.08, y1: 1.46, n: 2.6, tuck: 0.2 },
    ], 8),
    m.paint, true
  );
  b.add(new THREE.CircleGeometry(0.13, 18).scale(1, 1.05, 1).translate(0, 1.28, -0.352), m.dark);
  b.add(sidePlate([[-0.7, 1.3], [-2.1, 0.78], [-2.2, 1.14], [-1.5, 1.32], [-0.9, 1.42]], 0, 0.02), m.accent);
  // Sidepods: high inlet, deep undercut, sweeping down to the tail
  const pod = loftBody([
    { z: -1.75, w: 0.1, y0: 0.3, y1: 0.42, n: 2.6 },
    { z: -1.1, w: 0.26, y0: 0.3, y1: 0.58, n: 2.8 },
    { z: -0.4, w: 0.36, y0: 0.36, y1: 0.78, n: 3, tuck: 0.12 },
    { z: 0.25, w: 0.37, y0: 0.46, y1: 0.86, n: 3.4, tuck: 0.08 },
    { z: 0.52, w: 0.35, y0: 0.52, y1: 0.86, n: 3.8, tuck: 0.05 },
  ], 8);
  b.pair(pod.translate(0.62, 0, 0), m.paint, true);
  b.pair(...b.box(0.6, 0.24, 0.03, 0.64, 0.69, 0.515, m.dark, 0.1));
  b.pair(...b.box(0.66, 0.035, 0.18, 0.64, 0.87, 0.5, m.accent, 0.015));
  for (let i = 0; i < 5; i++) b.pair(...b.box(0.3, 0.018, 0.06, 0.62, 0.8 - i * 0.045, -0.3 - i * 0.15, m.dark, 0.006, 0.4));

  // Floor with an edge wing
  const floor: P2[] = [[0, 0.95], [0.5, 0.95], [0.95, 0.55], [1.02, 0.1], [1.02, -0.9], [0.8, -1.15], [0.72, -2.1], [0, -2.1]];
  b.pair(floorPlate(floor, 0.15, 0.045), m.carbon, true);
  b.pair(sidePlate([[0.5, 0.18], [0.35, 0.34], [-0.75, 0.3], [-0.85, 0.18]], 1.02, 0.02), m.carbon);
  for (const x of [0.52, 0.64, 0.76]) b.pair(sidePlate([[0.95, 0.18], [0.9, 0.42], [0.5, 0.36], [0.45, 0.18]], x, 0.015), m.carbon);
  b.pair(sidePlate([[-2.6, 0.42], [-2.0, 0.16], [-1.7, 0.16], [-1.9, 0.42]], 0.62, 0.025), m.carbon);
  b.add(...b.box(1.24, 0.03, 0.75, 0, 0.3, -2.2, m.carbon, 0.01, 0.38));

  // Front wing: four curved elements hanging from the nose
  for (let i = 0; i < 4; i++) {
    b.add(
      airfoil(2.3, 0.3 - i * 0.03, 0.1 + i * 0.16, (u) => {
        const a = Math.abs(u);
        return { y: 0.17 + i * 0.065 + 0.06 * a * a, z: 2.98 - i * 0.2 - 0.34 * a * a, chord: 1 - 0.12 * a, angle: -0.08 * a };
      }, 0.09),
      i === 0 ? m.carbon : i === 3 ? m.accent : m.paint, i === 0
    );
  }
  b.pair(sidePlate([[2.86, 0.12], [2.78, 0.36], [2.1, 0.5], [1.98, 0.3], [2.02, 0.12]], 1.15, 0.025), m.accent);

  // Cockpit: driver, halo, mirrors
  b.add(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 24).scale(1, 1, 1.75).translate(0, 0.965, 0.22), m.dark);
  b.add(new THREE.SphereGeometry(0.17, 20, 16).scale(1, 1.05, 1.15).translate(0, 1.1, 0.06), m.accent);
  b.add(new THREE.SphereGeometry(0.176, 18, 6, 0, Math.PI, 1.15, 0.5).scale(1, 1.05, 1.15).translate(0, 1.1, 0.065), m.glass);
  const ring = [V(-0.3, 1.06, -0.32), V(-0.34, 1.18, 0.05), V(-0.28, 1.25, 0.45), V(0, 1.27, 0.68), V(0.28, 1.25, 0.45), V(0.34, 1.18, 0.05), V(0.3, 1.06, -0.32)];
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring), 36, 0.042, 8), m.carbon, true);
  b.add(rod(V(0, 1.26, 0.68), V(0, 0.9, 0.92), 0.032, 1.6), m.carbon);
  b.pair(rod(V(0.36, 0.94, 0.62), V(0.66, 1.06, 0.64), 0.014), m.carbon);
  b.pair(...b.box(0.2, 0.09, 0.07, 0.72, 1.08, 0.63, m.paint, 0.03));
  b.add(...b.box(0.1, 0.07, 0.16, 0, 1.52, -0.42, m.accent, 0.02));

  // Rear wing, beam wing, rain light
  b.add(airfoil(1.72, 0.46, 0.2, (u) => ({ y: 1.2 - 0.06 * u * u * u * u, z: -2.42 })), m.paint, true);
  b.add(airfoil(1.72, 0.24, 0.62, () => ({ y: 1.36, z: -2.66 })), m.accent);
  b.add(airfoil(1.1, 0.22, 0.3, () => ({ y: 0.62, z: -2.4 })), m.carbon);
  b.pair(sidePlate([[-2.12, 0.62], [-2.1, 1.3], [-2.24, 1.46], [-2.84, 1.48], [-2.82, 1.0], [-2.6, 0.7]], 0.87, 0.025), m.paint);
  b.pair(sidePlate([[-2.05, 0.7], [-1.95, 0.7], [-2.3, 1.2], [-2.42, 1.2]], 0.09, 0.03), m.carbon);
  b.add(...b.box(0.12, 0.2, 0.05, 0, 0.52, -2.42, m.tail, 0.02));
  b.pair(...b.box(0.03, 0.26, 0.03, 0.87, 1.14, -2.84, m.tail, 0.01));
  b.pair(...b.box(0.03, 0.06, 0.05, 0.4, 0.42, 2.72, m.head, 0.012));
  b.pair(strip((x, z) => V(x, 0.55 + 0.13 * (2.4 - z), z), [[0.13, 2.45], [0.2, 1.95]], 0.025, UP, 0.03), m.head);
  b.pipe(0.1, 0.74, -2.2, 0.065);

  // Suspension: wishbones, push rods, drive shafts
  const [fz, rz] = [1.72, -1.68];
  for (const [y0, y1] of [[0.66, 0.68], [0.36, 0.32]]) {
    b.pair(rod(V(0.2, y0, fz + 0.3), V(1.02, y1, fz), 0.026, 2.2), m.carbon);
    b.pair(rod(V(0.26, y0, fz - 0.32), V(1.02, y1, fz), 0.026, 2.2), m.carbon);
    b.pair(rod(V(0.16, y0, rz + 0.36), V(0.98, y1, rz), 0.028, 2.2), m.carbon);
    b.pair(rod(V(0.14, y0, rz - 0.28), V(0.98, y1, rz), 0.028, 2.2), m.carbon);
  }
  b.pair(rod(V(0.24, 0.7, fz - 0.02), V(1.0, 0.36, fz), 0.022), m.metal);
  b.pair(rod(V(0.1, 0.5, rz), V(1.0, 0.5, rz), 0.045), m.steel);
  b.add(...b.box(0.05, 0.05, 1.2, 0, 0.9, 1.7, m.accent, 0.02, 0.19));

  b.wheel(1.2, 0.5, fz, { radius: 0.5, width: 0.42, rim: 0.66, style: 'aero', front: true });
  b.wheel(1.18, 0.52, rz, { radius: 0.52, width: 0.54, rim: 0.64, style: 'aero', front: false });
  Object.assign(b.parts, { frontZ: 3.0, shadow: [3.5, 6.6] });
}

export function buildProBody(type: CarTypeId, group: THREE.Group, mats: ProCarMats): ProCarParts {
  const b = new Builder(group, mats);
  ({ buggy: hypercar, monster: offroader, tank: crawler, rc: formula })[type](b);
  return b.parts;
}
