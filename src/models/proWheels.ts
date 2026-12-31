import * as THREE from 'three';

export interface WheelMats {
  tire: THREE.Material;
  rim: THREE.Material;
  dark: THREE.Material;
  disc: THREE.Material;
  caliper: THREE.Material;
}

export interface WheelSpec {
  radius: number;
  width: number;
  /** Rim radius relative to the tyre. */
  rim: number;
  style: 'split' | 'offroad' | 'aero';
  front: boolean;
  /** Which way the face points. */
  side: 1 | -1;
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = false) => {
  const o = new THREE.Mesh(g, m);
  o.castShadow = cast;
  return o;
};

/** Tapered bar from the hub out to the rim, standing proud at the hub or the rim. */
function spoke(r0: number, r1: number, w0: number, w1: number, x0: number, x1: number, depth: number, a0: number, a1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const at = (r: number, a: number, w: number, x: number) => [x, Math.cos(a) * r - Math.sin(a) * w, Math.sin(a) * r + Math.cos(a) * w];
  const rows = [0, 0.5, 1].map((t) => {
    const [r, a] = [THREE.MathUtils.lerp(r0, r1, t), THREE.MathUtils.lerp(a0, a1, t)];
    const w = THREE.MathUtils.lerp(w0, w1, t);
    const x = THREE.MathUtils.lerp(x0, x1, t * t);
    return [at(r, a, -w, x - depth), at(r, a, -w * 0.62, x), at(r, a, w * 0.62, x), at(r, a, w, x - depth)];
  });
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 3; j++) {
      const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]];
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Returns the steering pivot and the part that spins inside it. Built facing +x, then turned to its side. */
export function buildWheel(s: WheelSpec, m: WheelMats): { pivot: THREE.Group; spin: THREE.Group } {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);
  const face = new THREE.Group();
  face.rotation.y = s.side > 0 ? 0 : Math.PI;
  spin.add(face);
  const { radius: r, width: w } = s;
  const h = w / 2;
  const R = r * s.rim;

  const slick = [
    [R, -h * 0.86], [R * 1.05, -h * 0.97], [(R + r) / 2, -h], [r * 0.965, -h * 0.9], [r * 0.995, -h * 0.72], [r, -h * 0.5], [r, h * 0.5], [r * 0.995, h * 0.72], [r * 0.965, h * 0.9], [(R + r) / 2, h], [R * 1.05, h * 0.97], [R, h * 0.86],
  ];
  const lathe = (pts: number[][], seg = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, -y)).reverse(), seg).rotateZ(Math.PI / 2);
  face.add(mesh(lathe(slick), m.tire, true));
  if (s.style === 'offroad') {
    // Staggered lugs wrapping over the shoulders
    const lug = new THREE.BoxGeometry(w * 0.3, r * 0.075, r * 0.15);
    const wrap = new THREE.BoxGeometry(w * 0.05, r * 0.2, r * 0.13);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      for (const [x, da] of [[-0.31, 0], [0, 0.5], [0.31, 0]]) {
        const b = a + (da / 22) * Math.PI * 2;
        const l = mesh(lug, m.tire);
        l.position.set(x * w, Math.cos(b) * (r + r * 0.02), Math.sin(b) * (r + r * 0.02));
        l.rotation.x = b;
        face.add(l);
        if (x) {
          const e = mesh(wrap, m.tire);
          e.position.set(Math.sign(x) * h * 0.98, Math.cos(b) * r * 0.92, Math.sin(b) * r * 0.92);
          e.rotation.x = b;
          face.add(e);
        }
      }
    }
  } else {
    // Circumferential grooves
    for (const x of [-0.22, 0.22]) face.add(mesh(new THREE.TorusGeometry(r * 0.9985, r * 0.008, 4, 40).rotateY(Math.PI / 2).translate(x * w, 0, 0), m.dark));
  }

  // Barrel, polished lip and the dark well behind the spokes
  face.add(mesh(lathe([[R * 1.005, h * 0.88], [R * 0.95, h * 0.84], [R * 0.93, h * 0.6], [R * 0.9, h * 0.1], [R * 0.88, -h * 0.75]], 36), m.dark));
  face.add(mesh(lathe([[R * 1.03, h * 0.86], [R * 1.02, h * 0.93], [R * 0.985, h * 0.94], [R * 0.95, h * 0.84]], 40), m.rim));
  face.add(mesh(new THREE.CircleGeometry(R * 0.9, 24).rotateY(Math.PI / 2).translate(-h * 0.5, 0, 0), m.dark));

  const hub = h * (s.style === 'offroad' ? 0.74 : 0.5);
  if (s.style === 'aero') {
    face.add(mesh(lathe([[R * 0.96, h * 0.82], [R * 0.7, h * 0.72], [R * 0.3, h * 0.66], [0.001, h * 0.68]], 36), m.dark));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      face.add(mesh(spoke(R * 0.28, R * 0.92, R * 0.03, R * 0.055, h * 0.71, h * 0.85, R * 0.05, a, a + 0.32), m.rim));
    }
    face.add(mesh(new THREE.TorusGeometry(R * 0.62, R * 0.014, 5, 40).rotateY(Math.PI / 2).translate(h * 0.74, 0, 0), m.caliper));
  } else {
    const n = s.style === 'offroad' ? 6 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (s.style === 'split') {
        for (const d of [-1, 1]) face.add(mesh(spoke(R * 0.16, R * 0.97, R * 0.075, R * 0.042, hub, h * 0.86, R * 0.16, a + d * 0.1, a + d * 0.25), m.rim));
      } else {
        face.add(mesh(spoke(R * 0.2, R * 0.96, R * 0.17, R * 0.11, hub, h * 0.8, R * 0.2, a, a), m.rim));
      }
    }
    face.add(mesh(new THREE.CylinderGeometry(R * 0.44, R * 0.56, 0.03, 30).rotateZ(Math.PI / 2).scale(1, 1.3, 1.3).translate(h * 0.05, 0, 0), m.disc));
    if (s.style === 'offroad') {
      // Beadlock bolts
      const bolt = new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.03, 6).rotateZ(-Math.PI / 2);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        face.add(mesh(bolt.clone().translate(h * 0.95, Math.cos(a) * R * 0.99, Math.sin(a) * R * 0.99), m.disc));
      }
    }
  }
  face.add(mesh(new THREE.CylinderGeometry(R * 0.13, R * 0.2, h * 0.22, 14).rotateZ(-Math.PI / 2).translate(hub, 0, 0), m.rim));
  face.add(mesh(new THREE.CylinderGeometry(R * 0.075, R * 0.085, h * 0.12, 6).rotateZ(-Math.PI / 2).translate(hub + h * 0.15, 0, 0), m.caliper));

  if (s.style !== 'aero') {
    // The caliper grips the disc and does not turn with the wheel
    const cal = new THREE.TorusGeometry(R * 0.6, R * 0.13, 6, 10, 0.95).scale(1, 1, 0.8).rotateY(Math.PI / 2);
    pivot.add(mesh(cal.rotateX(s.front ? 2.7 : 0.4).translate(s.side * h * 0.1, 0, 0), m.caliper));
  }
  return { pivot, spin };
}
