// Runtime skin swap: each skin GLB is a tree of anchors named exactly like rig bones; their meshes are
// re-parented onto the matching bone of a master_rig clone, so skins ride the same animation with zero changes.
import type { Object3D, Mesh } from 'three';

/** skinScenes: id -> gltf.scene of skins/<id>.glb (load once, share between characters). */
export function applySkin(rigRoot: Object3D, skinScenes: Record<string, Object3D>, id: string | null) {
  const old: Object3D[] = [];
  rigRoot.traverse(o => { if (o.userData.skinPart) old.push(o); });
  old.forEach(o => o.removeFromParent());
  const skin = id ? skinScenes[id] : undefined;
  rigRoot.traverse(o => { if (o.name.startsWith('seg_')) o.visible = !skin; });   // shells replace the greybox
  if (!skin) return;
  const top = skin.getObjectByName(`skin_${id}`) ?? skin;
  for (const anchor of top.children) {
    const bone = rigRoot.getObjectByName(anchor.name); if (!bone) continue;
    for (const part of anchor.children) {
      const c = part.clone(true); c.userData.skinPart = true;
      c.traverse(m => { if ((m as Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      bone.add(c);
    }
  }
}
