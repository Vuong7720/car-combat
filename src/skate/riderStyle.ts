import * as THREE from 'three';
import { limb } from '../race/environment';

export type HeadStyle = 'horns' | 'hat' | 'crown' | 'hood';

export interface Outfit {
  id: string;
  name: string;
  robe: string;
  /** Trousers under the robe. */
  under: string;
  lining: string;
  metal: string;
  mask: string;
  hair: string;
  /** Eyes, runes and the light of the board. */
  glow: string;
  head: HeadStyle;
}

export const OUTFITS: Outfit[] = [
  { id: 'blood', name: 'Huyết Ma', robe: '#1d1a20', under: '#141217', lining: '#9a1722', metal: '#8a6a44', mask: '#d9ccb6', hair: '#131116', glow: '#ff4630', head: 'horns' },
  { id: 'nether', name: 'U Minh Khách', robe: '#1a2136', under: '#121725', lining: '#1f6d78', metal: '#87929c', mask: '#22262f', hair: '#15161d', glow: '#4fe3d6', head: 'hat' },
  { id: 'bone', name: 'Bạch Cốt', robe: '#b9b0a0', under: '#26222e', lining: '#2a2140', metal: '#57515f', mask: '#e6dfd0', hair: '#dcd8d3', glow: '#a97bff', head: 'crown' },
  { id: 'dragon', name: 'Hắc Long', robe: '#211c17', under: '#17130f', lining: '#a57622', metal: '#c49a4a', mask: '#2a2320', hair: '#16130f', glow: '#ffae34', head: 'hood' },
];

export type BoardId = 'sword' | 'crescent' | 'dragon';
export const BOARDS: { id: BoardId; name: string }[] = [
  { id: 'sword', name: 'Phi kiếm' },
  { id: 'crescent', name: 'Nguyệt nha' },
  { id: 'dragon', name: 'Long cốt' },
];

/** Dark clothes would vanish at night, so every surface of the rider catches a thin edge of light. */
export function rimmed(o: THREE.MeshStandardMaterialParameters, rim: string, strength = 0.5): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(o);
  const color = new THREE.Color(rim).multiplyScalar(strength);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = { value: color };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace('#include <opaque_fragment>', 'outgoingLight += uRim * pow(1.0 - saturate(abs(dot(normalize(vViewPosition), normal))), 3.0);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'rider-rim';
  return m;
}

/** Robe cloth: woven border, a band of flame motifs above it and a torn hem. */
export function robeTexture(o: Outfit, seed: number): THREE.CanvasTexture {
  const [w, h] = [256, 512];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  let s = seed * 7919 + 17;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = o.robe;
  g.fillRect(0, 0, w, h);
  // Folds and wear
  for (let i = 0; i < 70; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.07)';
    g.fillRect(rand() * w, rand() * h, 2 + rand() * 12, 60 + rand() * 200);
  }
  g.strokeStyle = o.lining;
  g.lineWidth = 9;
  g.strokeRect(9, -20, w - 18, h - 34);
  g.strokeStyle = o.metal;
  g.lineWidth = 2;
  g.strokeRect(18, -20, w - 36, h - 44);
  // Flames licking up from the border
  g.fillStyle = o.lining;
  for (let i = 0; i < 9; i++) {
    const x = 28 + (i / 8) * (w - 56);
    const t = 44 + rand() * 74;
    g.beginPath();
    g.moveTo(x - 13, h - 40);
    g.bezierCurveTo(x - 16, h - 40 - t * 0.4, x + 11, h - 40 - t * 0.5, x - 3, h - 40 - t);
    g.bezierCurveTo(x + 20, h - 40 - t * 0.6, x + 7, h - 40 - t * 0.35, x + 13, h - 40);
    g.fill();
  }
  // Torn hem
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 9) g.lineTo(x, h - (rand() < 0.22 ? 24 + rand() * 40 : rand() * 13));
  g.lineTo(w, h);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Tapered, slightly ridged horn along a curve. */
export const horn = (points: [number, number, number][], r: number) =>
  limb(points.map((p) => new THREE.Vector3(...p)), r, r * 0.05, 9, 5, 0.1);

const gauss = (x: number, w: number) => Math.exp(-(x * x) / (w * w));

/** Demon mask, modelled as relief on the front of the head. Looks towards +z. */
export function buildMask(base: THREE.Color, stain: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 56, 44, 0, Math.PI, 0.32, 2.62);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const ax = Math.abs(x);
    const eyeY = y - 0.16 - (ax - 0.4) * 0.45;
    const socket = gauss(ax - 0.4, 0.25) * gauss(eyeY, 0.12);
    const brow = gauss(ax - 0.42, 0.4) * gauss(y - 0.38 - (ax - 0.4) * 0.6, 0.12);
    const nose = gauss(x, 0.13) * gauss(y + 0.08, 0.24);
    const cheek = gauss(ax - 0.52, 0.2) * gauss(y + 0.2, 0.18);
    const grin = gauss(y + 0.5 - ax * ax * 0.55, 0.05) * (ax < 0.62 ? 1 : 0);
    const chin = gauss(x, 0.3) * gauss(y + 0.85, 0.2);
    const out = brow * 0.17 + nose * 0.2 + cheek * 0.1 + chin * 0.14 - socket * 0.2 - grin * 0.09;
    const narrow = 1 - Math.max(0, -y) * 0.3;
    p.setXYZ(i, x * 0.093 * narrow, y * 0.128 + 0.15, (z + out * Math.max(z, 0)) * 0.108);
    c.copy(base).lerp(stain, Math.min(1, gauss(ax - 0.4, 0.09) * (y < 0.1 && y > -0.75 ? 0.9 : 0) + gauss(x, 0.07) * (y > 0.25 ? 0.9 : 0)));
    c.multiplyScalar(1 - 0.85 * Math.min(1, socket * 1.2 + grin * 1.1));
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Bevelled blade from an outline in the plane of the board: [across, along]. */
function blade(outline: [number, number][], thickness: number, bevel: number): THREE.BufferGeometry {
  const s = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: true, bevelThickness: thickness * 0.9, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 8 });
  return g.translate(0, 0, -thickness / 2).rotateX(Math.PI / 2);
}

const mirrored = (right: [number, number][]): [number, number][] => [...right, ...right.slice().reverse().map(([x, z]): [number, number] => [-x, z])];

/** The things a master of the dark arts rides instead of a skateboard. Nose towards +z, feet on y = 0. */
export function buildBoard(id: BoardId, o: Outfit): { group: THREE.Group; tail: number; width: number } {
  const group = new THREE.Group();
  const steel = rimmed({ color: '#59606c', metalness: 0.95, roughness: 0.26, flatShading: true }, o.glow, 0.14);
  const dark = rimmed({ color: '#17161b', metalness: 0.65, roughness: 0.42, flatShading: true }, o.glow, 0.14);
  const trim = rimmed({ color: o.metal, metalness: 0.9, roughness: 0.34 }, o.glow, 0.3);
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.glow).lerp(new THREE.Color('#ffffff'), 0.25) });
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = m !== glow;
    group.add(mesh);
    return mesh;
  };
  const rune = (x: number, z: number, w: number, l: number, turn = 0) =>
    add(new THREE.BoxGeometry(w, 0.006, l).rotateY(turn).translate(x, 0.02, z), glow);

  if (id === 'sword') {
    add(blade(mirrored([[0.03, -0.62], [0.115, -0.58], [0.128, -0.3], [0.108, 0.1], [0.125, 0.62], [0.1, 0.95], [0.0, 1.38]]), 0.02, 0.045).translate(0, -0.024, 0), steel);
    add(blade(mirrored([[0.03, -0.6], [0.05, -0.3], [0.04, 0.4], [0.0, 0.98]]), 0.03, 0.01).translate(0, -0.024, 0), dark);
    for (let i = 0; i < 9; i++) {
      const z = -0.48 + i * 0.145;
      rune(0, z, 0.012, 0.085);
      if (i % 2) rune(0.014, z + 0.02, 0.034, 0.011, 0.6);
      else rune(-0.014, z - 0.02, 0.034, 0.011, -0.6);
    }
    // Winged guard, bound grip, ring pommel
    for (const s of [-1, 1]) {
      add(horn([[0, -0.025, -0.63], [s * 0.13, -0.02, -0.65], [s * 0.25, 0.0, -0.57], [s * 0.3, 0.02, -0.42]], 0.036), trim);
      add(horn([[0, -0.025, -0.66], [s * 0.1, -0.02, -0.72], [s * 0.17, 0, -0.8]], 0.024), trim);
    }
    add(new THREE.IcosahedronGeometry(0.036, 0).translate(0, 0, -0.64), glow);
    add(new THREE.CylinderGeometry(0.024, 0.028, 0.34, 10).rotateX(Math.PI / 2).translate(0, -0.025, -0.82), dark);
    for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(0.029, 0.005, 6, 12).translate(0, -0.025, -0.7 - i * 0.05), trim);
    add(new THREE.TorusGeometry(0.052, 0.013, 8, 20).rotateX(Math.PI / 2).translate(0, -0.025, -1.04), trim);
    return { group, tail: -1.05, width: 0.24 };
  }

  if (id === 'crescent') {
    // A crescent at the nose, a smaller one at the tail, a waisted deck in between
    add(blade(mirrored([[0.0, -0.78], [0.1, -0.86], [0.2, -1.04], [0.17, -0.78], [0.1, -0.6], [0.125, -0.3], [0.09, 0.02], [0.125, 0.36], [0.13, 0.52], [0.27, 0.68], [0.33, 0.94], [0.28, 1.2], [0.24, 0.98], [0.13, 0.82], [0.0, 0.77]]), 0.022, 0.022).translate(0, -0.026, 0), steel);
    add(blade(mirrored([[0.0, -0.5], [0.07, -0.44], [0.05, 0.02], [0.075, 0.4], [0.0, 0.5]]), 0.032, 0.012).translate(0, -0.026, 0), dark);
    for (const s of [-1, 1]) {
      rune(s * 0.215, 0.79, 0.012, 0.2, s * 0.45);
      rune(s * 0.1, -0.2, 0.009, 0.3);
      rune(s * 0.1, 0.26, 0.009, 0.2);
    }
    add(new THREE.TorusGeometry(0.052, 0.009, 8, 24).rotateX(Math.PI / 2).translate(0, 0.006, 0.0), trim);
    add(new THREE.OctahedronGeometry(0.032).translate(0, 0.004, 0), glow);
    return { group, tail: -0.95, width: 0.36 };
  }

  // Dragon bone: a spine of plates behind a horned skull
  const bone = rimmed({ color: '#b9ab90', roughness: 0.72, metalness: 0.05, flatShading: true }, o.glow, 0.14);
  for (let i = 0; i < 10; i++) {
    const z = 0.5 - i * 0.142;
    const w = 0.125 * (1 - Math.max(0, i - 5) * 0.14);
    add(blade(mirrored([[0.0, z - 0.1], [w * 0.7, z - 0.095], [w, z - 0.01], [w * 0.55, z + 0.065], [0.0, z + 0.05]]), 0.026, 0.02).translate(0, -0.03, 0), i % 2 ? dark : bone);
    if (i < 9) rune(0, z - 0.078, w * 1.1, 0.012);
    for (const s of [-1, 1]) {
      const l = 0.12 + Math.sin((i / 9) * Math.PI) * 0.1;
      add(horn([[s * w * 0.8, -0.035, z], [s * (w + l * 0.6), -0.055, z - 0.05], [s * (w + l), -0.02, z - 0.15]], 0.017), bone);
    }
  }
  add(blade(mirrored([[0.0, 0.5], [0.15, 0.52], [0.17, 0.68], [0.1, 0.82], [0.085, 1.0], [0.045, 1.12], [0.0, 1.14]]), 0.05, 0.028).translate(0, -0.035, 0), bone);
  for (const s of [-1, 1]) {
    add(new THREE.OctahedronGeometry(0.03).scale(0.8, 0.5, 1.5).rotateY(s * 0.35).translate(s * 0.09, 0.005, 0.76), glow);
    add(horn([[s * 0.13, -0.01, 0.6], [s * 0.25, 0.03, 0.54], [s * 0.31, 0.09, 0.36], [s * 0.29, 0.17, 0.2]], 0.032), bone);
    add(horn([[s * 0.07, -0.05, 1.03], [s * 0.075, -0.1, 1.06], [s * 0.06, -0.15, 1.04]], 0.014), bone);
  }
  return { group, tail: -0.92, width: 0.2 };
}
