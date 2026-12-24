// Runtime skin swap: each skin GLB is a tree of anchors named exactly like rig bones; their meshes are
// re-parented onto the matching bone of a master_rig clone, so skins ride the same animation with zero changes.
import type { Object3D, Mesh, MeshStandardMaterial } from 'three';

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

/** Clothes of whoever has no model of their own, by the last word of the material's name. Dee: a teal parcel jacket, dark trousers, orange shoes, red-brown hair. */
const DYES: Record<string, Record<string, number>> = { courier: { shirt: 0x1f6f78, pants: 0x2b3140, shoes: 0xd9641e, hair: 0x5a2413, skin: 0x8a5a3c, red: 0xf2b233 } };
/** The same model in other colours, under the name of the one who wears it. Geometry stays shared. */
export function dyed(scene: Object3D, id: string): Object3D {
  const out = scene.clone(true), dye = DYES[id] ?? {}, done = new Map<unknown, MeshStandardMaterial>(); for (const c of out.children) if (c.name.startsWith('skin_')) c.name = `skin_${id}`; if (out.name.startsWith('skin_')) out.name = `skin_${id}`;
  out.traverse(o => {
    const m = o as Mesh; if (!m.isMesh) return; const was = m.material as MeshStandardMaterial, hex = dye[was.name?.split('_').pop() ?? '']; if (hex === undefined) return;
    let mat = done.get(was); if (!mat) { mat = was.clone(); mat.color.setHex(hex); done.set(was, mat); } m.material = mat;
  });
  return out;
}
