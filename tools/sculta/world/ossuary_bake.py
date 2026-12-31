"""Builds the tileable ossuary relief in Blender from CC0 Mint.gg skull / femur / humerus meshes and renders three 1024 px
orthographic passes (colour, OpenGL +Y normal, height) of the 1 m x 1 m tile. Run through gdq, never directly:
  blender -b --factory-startup -P tools/sculta/world/ossuary_bake.py -- <src_root> <out_dir>
<src_root>/{skull,femur,humerus}/ holds the raw AssetHub downloads outside the repository. ossuary_post.py turns the passes
into the final albedo / normal / height+roughness WebP files.
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

TILE = 1.0
DEPTH_BACK, DEPTH_FRONT = 0.02, -0.16  # world y range mapped to height 0..1


def load_mesh(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    objs = [o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH']
    for o in objs:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        bpy.context.view_layer.update()
        o.data.transform(mw)
        o.matrix_world.identity()
    bpy.context.view_layer.update()
    if len(objs) > 1:
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
    obj = objs[0]
    me = obj.data
    # Unlink the imported object; the mesh datablock stays for instancing.
    for o in list(bpy.context.scene.objects):
        if o not in before:
            bpy.data.objects.remove(o, do_unlink=True)
    return me


def strip_stand(me):
    """The Mint skull ships on a flat museum bar under the jaw: drop the wide, paper-thin loose component."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    seen, kill = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, comp = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop()
            comp.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen:
                    seen.add(y.index)
                    stack.append(y)
        xs = [p.co.x for p in comp]
        ys = [p.co.y for p in comp]
        zs = [p.co.z for p in comp]
        xw, yw, zw = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
        if (zw < 0.025 and yw > 0.8) or (min(xs) > 0.18 and max(xs) < 0.60 and max(zs) < -0.80 and (xw > 0.2 or yw > 0.9)):
            kill.extend(comp)
    if kill:
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()


def normalise(me, pca):
    n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(n, 3)
    if pca:
        mean = co.mean(axis=0)
        cov = np.cov((co - mean).T)
        _, vecs = np.linalg.eigh(cov)
        long_a, wide_a, thin_a = vecs[:, 2], vecs[:, 1], vecs[:, 0]
        if np.linalg.det(np.stack([wide_a, thin_a, long_a])) < 0:
            wide_a = -wide_a
        R = np.stack([wide_a, thin_a, long_a])  # rows: new x, y, z in old coordinates
        co = (co - mean) @ R.T
    mn, mx = co.min(axis=0), co.max(axis=0)
    half = (mx - mn) / 2.0
    co -= (mn + mx) / 2.0
    co /= (2.0 * half[2])  # long axis / height = 1
    me.vertices.foreach_set('co', co.reshape(-1))
    me.update()
    for p in me.polygons:
        p.use_smooth = True


def add_instance(coll, mesh, x, y, z, scale, rot_y, tilt_x=0.0, tilt_z=0.0):
    o = bpy.data.objects.new('part', mesh)
    o.location = (x, y, z)
    o.rotation_euler = (tilt_x, rot_y, tilt_z)
    o.scale = (scale, scale, scale)
    coll.objects.link(o)
    return o


def layout(meshes):
    rnd = random.Random(19)
    objs = []

    def put(kind, x, z, scale, rot=0.0, tilt_x=0.0, tilt_z=0.0, y=DEPTH_BACK):
        mesh = meshes[kind]
        # Wrap copies so the relief tiles in x and z.
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                px, pz = x + dx, z + dz
                if -0.36 < px < 1.36 and -0.36 < pz < 1.36:
                    objs.append((kind, px, y, pz, scale, rot, tilt_x, tilt_z))

    # Band 0 (z 0..0.25): skulls, four across, uneven sizes and tilt.
    for k in range(5):
        x = 0.06 + k * 0.20 + rnd.uniform(-0.016, 0.016)
        s = rnd.uniform(0.222, 0.246)
        put('skull', x, rnd.uniform(0.120, 0.132), s, rot=rnd.uniform(-0.17, 0.17),
            tilt_x=rnd.uniform(-0.16, 0.10), tilt_z=rnd.uniform(-0.12, 0.12), y=DEPTH_BACK - 0.050 - rnd.uniform(0, 0.012))

    # Band 1 (z 0.25..0.47): two courses of long bones laid end to end, staggered.
    rows1 = [(0.308, [(0.15, 0.40, 'humerus', 0.05), (0.52, 0.42, 'femur', -0.04), (0.86, 0.36, 'humerus', 0.08)]),
             (0.402, [(0.00, 0.36, 'femur', -0.03), (0.35, 0.44, 'humerus', 0.04), (0.71, 0.38, 'femur', -0.07)])]
    for z, items in rows1:
        for x, s, kind, r in items:
            put(kind, x + rnd.uniform(-0.02, 0.02), z + rnd.uniform(-0.008, 0.008), s, rot=math.pi / 2 + r + rnd.uniform(-0.04, 0.04),
                tilt_x=rnd.uniform(-0.12, 0.12), tilt_z=rnd.uniform(-0.10, 0.10), y=DEPTH_BACK - 0.022 - rnd.uniform(0, 0.012))

    # Band 2 (z 0.47..0.71): a staggered row of skulls, one smaller and more tilted.
    for k in range(5):
        x = -0.04 + k * 0.205 + rnd.uniform(-0.018, 0.018)
        s = rnd.uniform(0.20, 0.238) if k != 2 else 0.18
        put('skull', x, rnd.uniform(0.575, 0.60), s, rot=rnd.uniform(-0.28, 0.28) + (0.18 if k == 2 else 0),
            tilt_x=rnd.uniform(-0.18, 0.14), tilt_z=rnd.uniform(-0.16, 0.16), y=DEPTH_BACK - 0.048 - rnd.uniform(0, 0.014))

    # Band 3 (z 0.71..1.0): three thinner courses, different lengths and leans; top course wraps over the tile edge.
    rows3 = [(0.752, [(0.10, 0.34, 'humerus', -0.06), (0.46, 0.36, 'humerus', 0.07), (0.81, 0.38, 'femur', -0.04)]),
             (0.838, [(0.25, 0.30, 'femur', 0.09), (0.62, 0.32, 'humerus', -0.08), (0.95, 0.30, 'femur', 0.03)]),
             (0.925, [(0.08, 0.40, 'femur', -0.05), (0.55, 0.42, 'humerus', 0.06)]),
             (0.985, [(0.30, 0.30, 'humerus', 0.04), (0.80, 0.34, 'femur', -0.06)])]
    for z, items in rows3:
        for x, s, kind, r in items:
            put(kind, x + rnd.uniform(-0.02, 0.02), z + rnd.uniform(-0.006, 0.006), s, rot=math.pi / 2 + r + rnd.uniform(-0.05, 0.05),
                tilt_x=rnd.uniform(-0.14, 0.14), tilt_z=rnd.uniform(-0.12, 0.12), y=DEPTH_BACK - 0.020 - rnd.uniform(0, 0.012))
    return objs


def make_materials():
    def new(name):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
        return m, nt, em

    # Colour pass: Object Info Random drives a bone tone ramp so no two pieces are the same colour.
    col, nt, em = new('bone_color')
    info = nt.nodes.new('ShaderNodeObjectInfo')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    stops = [(0.0, (0.32, 0.26, 0.19, 1)), (0.3, (0.47, 0.41, 0.31, 1)), (0.62, (0.58, 0.52, 0.42, 1)), (0.85, (0.44, 0.40, 0.33, 1)), (1.0, (0.62, 0.56, 0.44, 1))]
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = stops[0]
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = stops[-1]
    for pos, c in stops[1:-1]:
        e = ramp.color_ramp.elements.new(pos)
        e.color = c
    nt.links.new(info.outputs['Random'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], em.inputs['Color'])
    em.inputs['Strength'].default_value = 1.0

    # Normal pass: tangent-space OpenGL +Y for a plane facing -Y (camera): R=nx, G=nz(up), B=-ny.
    nrm, nt, em = new('normal')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(geo.outputs['Normal'], sep.inputs['Vector'])
    for src, dst, sgn in (('X', 'X', 1), ('Z', 'Y', 1), ('Y', 'Z', -1)):
        m = nt.nodes.new('ShaderNodeMath')
        m.operation = 'MULTIPLY_ADD'
        m.inputs[1].default_value = 0.5 * sgn
        m.inputs[2].default_value = 0.5
        nt.links.new(sep.outputs[src], m.inputs[0])
        nt.links.new(m.outputs[0], comb.inputs[dst])
    nt.links.new(comb.outputs['Vector'], em.inputs['Color'])

    # Height pass: world y mapped so the wall face (DEPTH_BACK) is 0 and the farthest protrusion (DEPTH_FRONT) is 1.
    hgt, nt, em = new('height')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.clamp = True
    mr.inputs['From Min'].default_value = DEPTH_BACK
    mr.inputs['From Max'].default_value = DEPTH_FRONT
    mr.inputs['To Min'].default_value = 0.0
    mr.inputs['To Max'].default_value = 1.0
    nt.links.new(geo.outputs['Position'], sep.inputs['Vector'])
    nt.links.new(sep.outputs['Y'], mr.inputs['Value'])
    nt.links.new(mr.outputs['Result'], em.inputs['Color'])
    return col, nrm, hgt


def main():
    argv = sys.argv[sys.argv.index('--') + 1:]
    src, out = argv[0], argv[1]
    os.makedirs(out, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    templates = {}
    for kind, rel, pca, strip in (('skull', 'skull/anatomical-human-skull.glb', False, True),
                                  ('femur', 'femur/human-femur-bone.glb', True, False),
                                  ('humerus', 'humerus/human-humerus-bone.glb', True, False)):
        me = load_mesh(os.path.join(src, rel))
        if strip:
            strip_stand(me)
        normalise(me, pca)
        templates[kind] = me
        print('TEMPLATE', kind, len(me.vertices), 'verts')

    sc = bpy.context.scene
    coll = sc.collection
    col_mat, nrm_mat, hgt_mat = make_materials()
    objs = layout(templates)
    print('INSTANCES', len(objs))

    # Camera: orthographic, straight at the wall from -Y, right = +X, up = +Z, framing exactly 0..1.
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = TILE
    cam.clip_start = 0.1
    cam.clip_end = 20.0
    co = bpy.data.objects.new('cam', cam)
    coll.objects.link(co)
    sc.camera = co
    co.location = (0.5, -4.0, 0.5)
    co.rotation_euler = Vector((0, 1, 0)).to_track_quat('-Z', 'Y').to_euler()

    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 12
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.render.resolution_x = sc.render.resolution_y = 1024
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.color_depth = '8'
    sc.view_settings.view_transform = 'Raw'
    sc.view_settings.look = 'None'
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']
    bg.inputs['Strength'].default_value = 1.0

    for kind, x, y, z, s, ry, tx, tz in objs:
        add_instance(coll, templates[kind], x, y, z, s, ry, tx, tz)

    passes = [('color', col_mat, (0, 0, 0, 1)), ('normal', nrm_mat, (0.5, 0.5, 1.0, 1)), ('height', hgt_mat, (0, 0, 0, 1))]
    for name, mat, world in passes:
        for o in coll.objects:
            if o.type == 'MESH':
                o.hide_render = False
        sc.view_layers[0].material_override = mat
        bg.inputs['Color'].default_value = world
        sc.render.filepath = os.path.join(out, name + '.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', name)


if __name__ == '__main__':
    main()
