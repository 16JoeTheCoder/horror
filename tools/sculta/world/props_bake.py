"""Bakes the CC0 landmark meshes from AssetHub into the compact form client/src/world/props/pinefall_meshes.ts carries.
Run inside Blender (through gdq, never directly):
  blender -b --factory-startup -P tools/sculta/world/props_bake.py -- <src_root> <out_dir>
Each downloaded GLB sits in its own folder under <src_root> (outside the repository). The script only reads them through
Blender's glTF importer, decimates every part proportionally to the prop's triangle budget, joins the parts, moves the
pivot to the middle of the footprint on the ground, and writes JSON with positions/normals/indices and a part id per
triangle so the client can paint every part with one of our own kit layers.
"""
import json
import os
import sys

import bpy

PROPS = [
    # name, folder/file, target triangles, part names for the painter (by material name, in order)
    ('boat', 'rowboat/rowboat-oars-light.glb', 5000, ['wood', 'oar', 'oar']),
    ('well', 'well/village-well.glb', 4200, ['body', 'wood', 'rope', 'iron', 'iron']),
    ('cart', 'cart/japanese-handcart.glb', 3600, ['body', 'wheel', 'wheel']),
    ('lantern', 'lantern/lantern-post.glb', 2200, ['body', 'glow']),
    ('bones', 'bonelog/bone-pile.glb', 1800, ['bones']),
    ('skull', 'skull/deer-skull-light.glb', 1400, ['skull']),
    ('barrel', 'barrel/metal-barrel.glb', 1200, ['body', 'lid']),
    ('log', 'log/fallen-log.glb', 1600, ['log']),
]


def bake(name, path, target, parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in bpy.context.scene.objects:
        o.select_set(o.type == 'MESH')
    bpy.context.view_layer.objects.active = meshes[0]
    # Bake the whole world transform (the glTF root carries the Y-up to Z-up turn) into the vertices, then let go of parents.
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        bpy.context.view_layer.update()
        o.data.transform(mw)
        o.matrix_world.identity()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    total = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    ratio = min(1.0, target / max(1, total))
    for o in meshes:
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('cut', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = ratio
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    me = o.data
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    z0 = min(zs)
    for v in me.vertices:
        v.co.x -= cx; v.co.y -= cy; v.co.z -= z0
    me.update()
    me.calc_loop_triangles()
    # Blender is Z-up after the glTF root's turn; three is Y-up. (x, y, z) -> (x, z, -y).
    verts = [(v.co.x, v.co.z, -v.co.y) for v in me.vertices]
    nrms = []
    for v in me.vertices:
        n = v.normal
        nrms.append((n.x, n.z, -n.y))
    tris = []
    parts_out = []
    mats = [m.name if m else '' for m in me.materials]
    for t in me.loop_triangles:
        a, b, c = t.vertices
        tris.append((a, b, c))
        parts_out.append(t.material_index)
    mn = [min(v[i] for v in verts) for i in range(3)]
    mx = [max(v[i] for v in verts) for i in range(3)]
    out = {
        'name': name, 'tris': len(tris), 'verts': len(verts), 'parts': parts,
        'materials': mats, 'bounds': [mn, mx],
        'pos': [[round(v[0], 4), round(v[1], 4), round(v[2], 4)] for v in verts],
        'nrm': [[round(n[0], 3), round(n[1], 3), round(n[2], 3)] for n in nrms],
        'idx': [i for t in tris for i in t], 'part': parts_out,
    }
    return out


def main():
    argv = sys.argv[sys.argv.index('--') + 1:]
    src, out_dir = argv[0], argv[1]
    os.makedirs(out_dir, exist_ok=True)
    for name, rel, target, parts in PROPS:
        d = bake(name, os.path.join(src, rel), target, parts)
        with open(os.path.join(out_dir, name + '.json'), 'w') as f:
            json.dump(d, f)
        b = d['bounds']
        print(f"{name:8s} {d['tris']:5d} tris {d['verts']:5d} verts  size {b[1][0]-b[0][0]:.2f} x {b[1][1]:.2f} x {b[1][2]-b[0][2]:.2f}  mats {d['materials']}")


if __name__ == '__main__':
    main()
