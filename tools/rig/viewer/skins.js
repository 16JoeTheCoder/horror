// Runtime skin swap: each skin GLB is a tree of anchors named exactly like rig bones; their meshes are
// re-parented onto the matching bone of a master_rig clone, so skins ride the same animation with zero changes.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SKIN_ASSETS } from './assets.js';
export const SKINS = Object.fromEntries(Object.keys(SKIN_ASSETS).map(k => [k, null]));
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const loader = new GLTFLoader();
export async function preloadSkins() {
  await Promise.all(Object.keys(SKINS).map(k => new Promise((res, rej) => loader.parse(b64(SKIN_ASSETS[k]), '', g => { SKINS[k] = g.scene; res(); }, rej))));
}
export function applySkin(rigRoot, name) {
  const old = []; rigRoot.traverse(o => { if (o.userData.skinPart) old.push(o); }); old.forEach(o => o.removeFromParent());
  rigRoot.traverse(o => { if (o.name.startsWith('seg_')) o.visible = !SKINS[name]; });
  const skin = SKINS[name]; if (!skin) return;
  const top = skin.getObjectByName(`skin_${name}`) || skin;
  for (const anchor of top.children) {
    const bone = rigRoot.getObjectByName(anchor.name); if (!bone) continue;
    for (const part of anchor.children) {
      const c = part.clone(true); c.userData.skinPart = true;
      c.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      bone.add(c);
    }
  }
}
