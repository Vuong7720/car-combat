import * as THREE from 'three';

/**
 * Frees the GPU buffers and textures of everything under `root`.
 * Materials are left alone on purpose: disposing them would drop compiled shader
 * programs and cause a recompile hitch at the start of the next race.
 */
export function disposeGroupResources(root: THREE.Object3D) {
  root.traverse((obj) => {
    const { geometry, material } = obj as Partial<THREE.Mesh>;
    geometry?.dispose();
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    if (!material) return;
    for (const mat of Array.isArray(material) ? material : [material]) {
      for (const value of Object.values(mat)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
    }
  });
}
