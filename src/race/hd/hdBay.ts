import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { limb } from '../environment';
import { paint, valueNoise } from '../sceneryKit';
import { createHdBark, createHdFlora, createHdHouse, createHdRoad, createHdSky, createHdTerrain } from './hdMaterials';
import { HdTextures } from './hdTextures';
import { createWaterfallMaterial } from '../shaders/wonderShaders';
import { TreePlan } from '../wonders';
import { Card, growWorldTree, seeded } from './worldTree';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);


/** Quads showing one of the four clusters of a leaf atlas, turned at random around their outward side. */
function leafCards(cards: Card[], rand: () => number): THREE.BufferGeometry {
  const [pos, nor, uv, col, idx]: number[][] = [[], [], [], [], []];
  for (const { at, out, size, shade } of cards) {
    const face = out.clone().add(V(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.3)).normalize();
    const u = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(face).normalize().multiplyScalar(size / 2);
    const w = face.clone().cross(u);
    const [cx, cy] = [Math.floor(rand() * 2) * 0.5, Math.floor(rand() * 2) * 0.5];
    const k = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = at.clone().addScaledVector(u, a).addScaledVector(w, b);
      pos.push(p.x, p.y, p.z);
      // Rounded: the rim of a card already looks past its own plane
      const n = out.clone().multiplyScalar(size).addScaledVector(u, a * 0.7).addScaledVector(w, b * 0.7).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(cx + 0.25 + a * 0.245, cy + 0.25 + b * 0.245);
      col.push(shade.r, shade.g, shade.b);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(1), 1));
  g.setIndex(idx);
  return g;
}

function join(solids: THREE.BufferGeometry[], cards: THREE.BufferGeometry): THREE.BufferGeometry {
  const parts = solids.map((g) => {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(n * 2).fill(0), 2));
    g.setAttribute('aCard', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1));
    return g;
  });
  return mergeGeometries([...parts, cards]);
}

const grey = (v: number) => new THREE.Color(v, v, v);

/** Smooth lump that fills the inside of a crown, so the sky does not show through it. */
function core(rx: number, ry: number, rz: number, at: THREE.Vector3, c: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 10, 7).scale(rx, ry, rz).translate(at.x, at.y, at.z);
  return paint(g, c.clone().multiplyScalar(0.5), c);
}

function pine(): THREE.BufferGeometry {
  const rand = seeded(17);
  const bark = [new THREE.Color(0.20, 0.17, 0.15), new THREE.Color(0.29, 0.245, 0.215)] as const;
  const trunk = [
    paint(limb([V(0, -0.8, 0), V(0.3, 3, 0.1), V(0.1, 6.6, 0)], 0.36, 0.2, 9, 4, 0.03), ...bark),
    paint(limb([V(0.2, 4.4, 0), V(1.4, 6.2, 0.6), V(2.5, 7.3, 0.9)], 0.16, 0.06, 7, 4, 0.03), ...bark),
    paint(limb([V(0.2, 4.8, 0), V(-1.2, 6.3, -0.7), V(-2.2, 7.3, -1.2)], 0.16, 0.06, 7, 4, 0.03), ...bark),
    paint(limb([V(0.15, 5.1, 0), V(0.5, 6.4, -1.2), V(0.6, 7.3, -2)], 0.13, 0.05, 7, 4, 0.03), ...bark),
    core(2.5, 0.5, 2.3, V(0, 7.9, 0), new THREE.Color(0.10, 0.13, 0.05)),
  ];
  const cards: Card[] = [];
  for (const [x, y, z, rx, ry, rz, n] of [[0, 7.9, 0, 3.3, 1.2, 3.1, 40], [2.4, 7.6, 1, 2.0, 0.85, 1.9, 18], [-2.2, 7.6, -1.2, 2.1, 0.9, 1.9, 18], [0.5, 7.5, -2.1, 1.9, 0.8, 1.7, 14]]) {
    for (let i = 0; i < n; i++) {
      const o = V(rand() * 2 - 1, rand() * 1.7 - 0.6, rand() * 2 - 1).normalize();
      cards.push({ at: V(x + o.x * rx * 0.85, y + o.y * ry * 0.85, z + o.z * rz * 0.85), out: o.clone().add(V(0, 0.45, 0)).normalize(), size: 1.7 + rand() * 0.9, shade: grey(0.55 + 0.45 * (o.y * 0.5 + 0.5) + rand() * 0.25) });
    }
  }
  return join(trunk, leafCards(cards, rand));
}

function cypress(): THREE.BufferGeometry {
  const rand = seeded(43);
  const cards: Card[] = [];
  const girth = (t: number) => Math.pow(Math.sin(Math.PI * Math.min(0.12 + t * 0.88, 1)), 0.75);
  for (let i = 0; i < 84; i++) {
    const t = Math.pow(rand(), 0.9);
    const a = i * 2.39996;
    const r = girth(t) * 0.72;
    cards.push({ at: V(Math.cos(a) * r, 0.5 + t * 8.7, Math.sin(a) * r), out: V(Math.cos(a), 0.35, Math.sin(a)).normalize(), size: 1.0 + 0.7 * girth(t), shade: grey(0.55 + rand() * 0.4) });
  }
  const inside = new THREE.LatheGeometry(Array.from({ length: 9 }, (_, i) => new THREE.Vector2(girth(i / 8) * 0.62 + 0.001, 0.4 + (i / 8) * 8.4)), 9);
  return join([paint(inside, new THREE.Color(0.06, 0.08, 0.035), new THREE.Color(0.11, 0.14, 0.055)), paint(new THREE.CylinderGeometry(0.16, 0.22, 1.8, 7), new THREE.Color(0.27, 0.2, 0.15), new THREE.Color(0.33, 0.24, 0.18))], leafCards(cards, rand));
}

function bush(): THREE.BufferGeometry {
  const rand = seeded(7);
  const cards: Card[] = [];
  for (let i = 0; i < 24; i++) {
    const o = V(rand() * 2 - 1, rand() * 1.2, rand() * 2 - 1).normalize();
    cards.push({ at: V(o.x * 0.95, 0.25 + o.y * 0.85, o.z * 0.9), out: o, size: 1.1 + rand() * 0.6, shade: grey(0.7 + 0.35 * o.y + rand() * 0.3) });
  }
  return join([core(0.75, 0.7, 0.7, V(0, 0.35, 0), new THREE.Color(0.12, 0.15, 0.06))], leafCards(cards, rand));
}

/** A tuft a metre and a half wide made of photographed grass clumps. */
function grass(): THREE.BufferGeometry {
  const rand = seeded(29);
  const [pos, nor, uv, col, idx]: number[][] = [[], [], [], [], []];
  for (let i = 0; i < 11; i++) {
    const a = rand() * Math.PI;
    const r = Math.sqrt(rand()) * 0.95;
    const b = rand() * 6.28;
    const [cx, cz] = [Math.cos(b) * r, Math.sin(b) * r];
    const wide = 0.62 + rand() * 0.45;
    const tall = wide * (0.95 + rand() * 0.5);
    const cell = Math.floor(rand() * 4) / 4;
    const k = pos.length / 3;
    const straw = rand();
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(cx + Math.cos(a) * (u - 0.5) * wide * 2, v * tall - 0.05, cz + Math.sin(a) * (u - 0.5) * wide * 2);
      nor.push(Math.cos(b) * 0.25, 0.95, Math.sin(b) * 0.25);
      uv.push(cell + 0.002 + u * 0.246, v * 0.5);
      const lit = 0.75 + v * 0.75;
      col.push((1.25 + straw * 1.1) * lit, (1.15 + straw * 0.35) * lit, 0.8 * lit);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(1), 1));
  g.setIndex(idx);
  return g;
}

/** Boulder with real corners: a smooth-shaded lump cut by a few flat planes. */
function boulder(detail: number): THREE.BufferGeometry {
  const src = new THREE.IcosahedronGeometry(1, detail);
  src.deleteAttribute('uv');
  src.deleteAttribute('normal');
  const g = mergeVertices(src);
  const rand = seeded(5);
  const cuts = Array.from({ length: 13 }, () => ({ n: V(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize(), d: 0.62 + rand() * 0.25 }));
  const p = g.attributes.position;
  const v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let r = 1.05;
    for (const c of cuts) {
      const k = v.dot(c.n);
      if (k > 0) r = Math.min(r, c.d / k);
    }
    r *= 0.94 + valueNoise(v.x * 4 + 9, v.z * 4 + v.y * 5 + 9) * 0.16;
    p.setXYZ(i, v.x * r * 1.2, v.y * r * 0.85, v.z * r * 1.05);
  }
  g.computeVertexNormals();
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(new Array(p.count).fill(999), 1));
  return g;
}

/** Marks scenery that has a high-detail stand-in. */
export type HdRole = 'terrain' | 'rock' | 'isle' | 'crown' | 'bark' | 'pine' | 'cypress' | 'palm' | 'bush' | 'grass' | 'house' | 'road';

export interface HdDress {
  sky: THREE.ShaderMaterial;
  update: (elapsed: number) => void;
  undress: () => void;
}

/** Swaps the tagged parts of Sunset Bay for their photographed versions; `undress` puts the originals back. */
export function dressBay(roots: THREE.Object3D[], tex: HdTextures): HdDress {
  const terrain = createHdTerrain(tex);
  const stone = createHdTerrain(tex, true);
  const leaf = { sway: 0.004, trans: 0.5 };
  const mats = {
    terrain, isle: terrain, rock: stone,
    crown: createHdFlora(tex.leaf_broad, { sway: 0.02, trans: 1.1, glow: 0.9, body: 0.07, tint: new THREE.Color(0.40, 0.17, 0.03), tintUp: new THREE.Color(0.62, 0.36, 0.055), alt: new THREE.Color(0.13, 0.19, 0.03) }),
    ivy: createHdFlora(tex.leaf_broad, { sway: 0, trans: 0.5, tint: new THREE.Color(0.045, 0.085, 0.018), tintUp: new THREE.Color(0.10, 0.16, 0.035) }),
    bark: createHdBark(tex),
    pine: createHdFlora(tex.leaf_fine, { ...leaf, tint: new THREE.Color(0.055, 0.085, 0.022), tintUp: new THREE.Color(0.115, 0.15, 0.036) }),
    cypress: createHdFlora(tex.leaf_fine, { ...leaf, tint: new THREE.Color(0.035, 0.06, 0.018), tintUp: new THREE.Color(0.085, 0.115, 0.03) }),
    palm: createHdFlora(tex.leaf_fine, { sway: 0.014, trans: 0.6 }),
    bush: createHdFlora(tex.leaf_broad, { ...leaf, trans: 0.7, tint: new THREE.Color(0.075, 0.10, 0.03), tintUp: new THREE.Color(0.17, 0.19, 0.06) }),
    grass: createHdFlora(tex.grass, { sway: 0.06, trans: 0.7 }),
    house: createHdHouse(tex),
  };
  const geos: Partial<Record<HdRole, THREE.BufferGeometry>> = {
    pine: pine(), cypress: cypress(), bush: bush(), grass: grass(), rock: boulder(3), isle: boulder(5),
  };
  const cutout = (map: THREE.Texture) => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4, side: THREE.DoubleSide });
  const [depth, depthBroad] = [cutout(tex.leaf_fine), cutout(tex.leaf_broad)];
  // Trunks have no picture of their own, so only the cards are cut out
  depth.onBeforeCompile = depthBroad.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCard;\nvarying float vCard;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCard = aCard;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCard;').replace('#include <map_fragment>', '#include <map_fragment>\nif (vCard < 0.5) diffuseColor.a = 1.0;');
  };

  const undo: (() => void)[] = [];
  const extra: THREE.Material[] = [];
  const trees: [THREE.Mesh, TreePlan][] = [];
  const grown: THREE.BufferGeometry[] = [];
  const fallMat = createWaterfallMaterial(0.75);
  for (const root of roots) {
    root.traverse((o) => {
      const role = o.userData.hd as HdRole | undefined;
      if (!role || !(o instanceof THREE.Mesh)) return;
      const { geometry, material, castShadow, customDepthMaterial, visible } = o;
      undo.push(() => {
        Object.assign(o, { geometry, material, castShadow, customDepthMaterial, visible });
      });
      if (role === 'road') {
        o.material = createHdRoad(material as THREE.MeshStandardMaterial, tex);
        extra.push(o.material);
        return;
      }
      if (role === 'crown') {
        o.visible = false;
        return;
      }
      o.material = mats[role];
      const plan = o.userData.tree as TreePlan | undefined;
      if (plan) trees.push([o, plan]);
      const geo = geos[role];
      if (geo) o.geometry = geo;
      if (role === 'pine' || role === 'cypress' || role === 'bush') {
        o.castShadow = true;
        o.customDepthMaterial = role === 'bush' ? depthBroad : depth;
      } else if (role === 'bark' || role === 'house' || role === 'rock') o.castShadow = true;
    });
  }
  for (const [bark, plan] of trees) {
    const tree = growWorldTree(plan, leafCards);
    bark.geometry = tree.wood;
    const own = new THREE.Group();
    for (const { geo, at } of tree.sprays) {
      const inst = new THREE.InstancedMesh(geo, mats.crown, at.length);
      at.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.computeBoundingSphere();
      inst.castShadow = true;
      inst.customDepthMaterial = depthBroad;
      own.add(inst);
    }
    own.add(new THREE.Mesh(tree.ivy, mats.ivy));
    const falls = new THREE.Mesh(tree.falls, fallMat);
    falls.renderOrder = 11;
    own.add(falls);
    bark.parent?.add(own);
    undo.push(() => {
      own.removeFromParent();
      for (const o of own.children) if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    grown.push(tree.wood, tree.ivy, tree.falls, ...tree.sprays.map((s) => s.geo));
  }
  const sky = createHdSky(tex);
  const all = [...new Set(Object.values(mats)), sky, fallMat];
  return {
    sky,
    update: (elapsed) => {
      for (const m of all) m.uniforms.uTime.value = elapsed;
    },
    undress: () => {
      for (const f of undo) f();
      for (const m of [...all, ...extra, depth, depthBroad]) m.dispose();
      for (const g of [...Object.values(geos), ...grown]) g.dispose();
      for (const t of Object.values(tex)) t.dispose();
    },
  };
}
