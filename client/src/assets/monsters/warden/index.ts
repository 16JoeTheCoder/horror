import * as THREE from 'three';
import type { ArchetypeModel } from '../../../horror/types';

/** Stub of phase 0: its lane replaces it. */
export async function load(): Promise<ArchetypeModel> {
  const g = new THREE.CapsuleGeometry(0.3, 1.4), m = new THREE.MeshStandardMaterial({ color: 0x777777 });
  return {
    body() { const root = new THREE.Group(), mesh = new THREE.Mesh(g, m), mouth = new THREE.Object3D(); mesh.position.y = 1; mouth.position.y = 1.7; root.add(mesh, mouth); return { root, mouth, update() {}, dispose() {} }; },
    close() { return new THREE.Mesh(g, m); },
  };
}
