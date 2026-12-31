import * as THREE from 'three';

const SURFACES = ['cliff', 'cliff_n', 'ground', 'ground_n', 'path', 'path_n', 'bark', 'bark_n', 'asphalt', 'asphalt_n', 'tiles', 'tiles_n', 'plaster', 'plaster_n'] as const;
const CARDS = ['leaf_broad', 'leaf_fine', 'grass'] as const;

export type HdTextures = Record<(typeof SURFACES)[number] | (typeof CARDS)[number] | 'sky', THREE.Texture>;

let pending: Promise<HdTextures> | null = null;

/** Scanned surfaces and plants (Poly Haven, CC0). About 4 MB, fetched the first time they are wanted. */
export function loadHdTextures(): Promise<HdTextures> {
  pending ??= (async () => {
    const loader = new THREE.TextureLoader();
    const one = async (name: string, setup: (t: THREE.Texture) => void) => {
      const t = await loader.loadAsync(`/assets/hd/${name}.webp`);
      setup(t);
      return [name, t] as const;
    };
    const list = await Promise.all([
      ...SURFACES.map((n) => one(n, (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
      })),
      // Premultiplied, so mipmaps do not bleed the empty background into the leaves
      ...CARDS.map((n) => one(n, (t) => {
        t.premultiplyAlpha = true;
        t.anisotropy = 4;
      })),
      one('sky', (t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
      }),
    ]);
    return Object.fromEntries(list) as HdTextures;
  })();
  pending.catch(() => (pending = null));
  return pending;
}
