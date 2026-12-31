import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KEPT = ['position', 'normal', 'uv'];

function bake(mesh: THREE.Mesh, toAnchor: THREE.Matrix4): THREE.BufferGeometry {
  const src = mesh.geometry;
  const geo = new THREE.BufferGeometry();
  for (const name of KEPT) {
    const attr = src.attributes[name];
    if (attr) geo.setAttribute(name, attr.clone());
    else geo.setAttribute(name, new THREE.Float32BufferAttribute(src.attributes.position.count * (name === 'uv' ? 2 : 3), name === 'uv' ? 2 : 3));
  }
  const count = src.attributes.position.count;
  const index = src.index ? Array.from(src.index.array) : Array.from({ length: count }, (_, i) => i);
  // A mirrored part would otherwise end up inside out
  if (toAnchor.determinant() < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  }
  geo.setIndex(index);
  return geo.applyMatrix4(toAnchor);
}

/**
 * Joins meshes that never move relative to each other into one mesh per material, so a model made of
 * many small parts costs a handful of draw calls. Every node in `moving` keeps its own transform and
 * visibility: parts are only joined with others below the same moving node.
 */
export function mergeStatic(root: THREE.Object3D, moving: Iterable<THREE.Object3D | undefined> = []) {
  const anchors = new Set<THREE.Object3D>([root]);
  for (const m of moving) if (m) anchors.add(m);
  root.updateMatrixWorld(true);

  const groups = new Map<THREE.Object3D, Map<string, THREE.Mesh[]>>();
  const visit = (node: THREE.Object3D, anchor: THREE.Object3D) => {
    const own = anchors.has(node) ? node : anchor;
    if (node instanceof THREE.Mesh && !(node instanceof THREE.InstancedMesh) && !anchors.has(node) && !Array.isArray(node.material)) {
      const key = `${node.material.uuid}|${node.receiveShadow}|${node.renderOrder}`;
      if (!groups.has(own)) groups.set(own, new Map());
      const byKey = groups.get(own)!;
      byKey.set(key, [...(byKey.get(key) ?? []), node]);
    }
    for (const child of node.children) visit(child, own);
  };
  visit(root, root);

  const inverse = new THREE.Matrix4();
  for (const [anchor, byKey] of groups) {
    inverse.copy(anchor.matrixWorld).invert();
    for (const meshes of byKey.values()) {
      if (meshes.length < 2) continue;
      const parts = meshes.map((m) => bake(m, new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld)));
      const joined = new THREE.Mesh(mergeGeometries(parts), meshes[0].material);
      joined.castShadow = meshes.some((m) => m.castShadow);
      joined.receiveShadow = meshes[0].receiveShadow;
      joined.renderOrder = meshes[0].renderOrder;
      for (const m of meshes) {
        // Anything still hanging below a joined part moves up to the anchor in place
        for (const child of [...m.children]) anchor.attach(child);
        m.removeFromParent();
      }
      anchor.add(joined);
    }
  }
  // Drop groups that no longer hold anything
  const prune = (node: THREE.Object3D) => {
    for (const child of [...node.children]) prune(child);
    if (node.type === 'Group' && node.children.length === 0 && !anchors.has(node)) node.removeFromParent();
  };
  prune(root);
}
