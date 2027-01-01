# Rebuild the six squad skins (client/public/assets/characters/skins/*.glb) as realistic people.
#
# Why: the original skins were blocky primitive "wooden toy" shells. This script generates real human
# bodies with MakeHuman/MPFB, fits CC0/CC-BY clothes, poses them to the master rig rest pose, cuts them on
# every joint plane and writes rigid per-bone skin parts that ride the existing master_rig.glb animations,
# IK, weapon sockets, ragdoll and dismemberment unchanged.
#
# Requirements (offline tools/assets, not shipped):
#   - Blender 4.5+ with the MPFB 2.0.18 extension installed (extensions.blender.org/add-ons/mpfb/)
#   - MPFB user data populated from the MakeHuman system assets CC0 pack (makehuman_system_assets_cc0.zip)
#     plus the CC-BY shirt pack shirts02 for elvs_hooded_sweat_jacket1 (Elvaerwyn, see ASSET_LICENSES.md)
# Usage: blender -b --python tools/characters/build_people.py -- <outdir> [role ...]
# Then copy <outdir>/skins/*.glb into client/public/assets/characters/skins/.
# Build realistic squad skins from MPFB (MakeHuman) characters onto the game's master rig.
# Run inside Blender: blender -b --python build_people.py -- <outdir> [names...]
# Build realistic squad skins from MPFB (MakeHuman) characters onto the game's master rig.
# Run inside Blender: blender -b --python build_people.py -- <outdir> [names...]
# Build realistic squad skins from MPFB (MakeHuman) characters onto the game's master rig.
# Run inside Blender: blender -b --python build_people.py -- <outdir> [names...]
import bpy, bmesh, os, sys, math, json, time
from mathutils import Vector, Matrix, Quaternion
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

D = LocationService.get_user_data()
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = ARGS[0] if ARGS else '/tmp/opencode/mh/out'
ONLY = ARGS[1:] or None
os.makedirs(os.path.join(OUT, 'skins'), exist_ok=True)
RX90 = Matrix.Rotation(math.pi / 2, 4, 'X'); RXm90 = Matrix.Rotation(-math.pi / 2, 4, 'X')

# master rig rest positions (gltf: +Y up, +Z forward, +X left) from rig_manifest.json
MAN = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../client/public/assets/characters/rig_manifest.json')))
REST = {b['name']: Vector(b['restWorld']) for b in MAN['bones']}
MASTER = {
    'shoulder_y': 1.445, 'elbow_y': 1.145, 'wrist_y': 0.875,
    'hip_y': 0.95, 'knee_y': 0.51, 'ankle_y': 0.07,
    'arm_x': 0.2, 'leg_x': 0.095,
}

def to_gltf(p):
    return Vector((p.x, p.z, -p.y))

# ---------------- mesh builders (gltf local/world coords) ----------------
class Geo:
    def __init__(self): self.v = []; self.f = []  # faces as index lists
    def add(self, verts, faces):
        b = len(self.v); self.v += [Vector(p) for p in verts]
        self.f += [[b + i for i in f] for f in faces]
        return self
    def box(self, c, size, rot=None):
        cx, cy, cz = c; sx, sy, sz = [x * 0.5 for x in size]
        pts = [(-sx,-sy,-sz),(sx,-sy,-sz),(sx,sy,-sz),(-sx,sy,-sz),(-sx,-sy,sz),(sx,-sy,sz),(sx,sy,sz),(-sx,sy,sz)]
        if rot is not None:
            pts = [rot @ Vector(p) for p in pts]
        pts = [(cx + p[0], cy + p[1], cz + p[2]) for p in pts]
        return self.add(pts, [[0,3,2,1],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,4,7,3]])
    def cyl(self, p1, p2, r1, r2, seg=12, caps=True, scale=(1,1)):
        p1 = Vector(p1); p2 = Vector(p2); d = p2 - p1; L = d.length
        if L < 1e-6: return self
        # frame perpendicular to axis
        up = Vector((0,1,0)) if abs(d.normalized().y) < 0.9 else Vector((1,0,0))
        u = d.normalized().cross(up).normalized(); w = d.normalized().cross(u).normalized()
        vs = []
        for p, r in ((p1, r1), (p2, r2)):
            for i in range(seg):
                a = 2 * math.pi * i / seg
                vs.append(p + u * (math.cos(a) * r * scale[0]) + w * (math.sin(a) * r * scale[1]))
        fs = []
        for i in range(seg):
            j = (i + 1) % seg
            fs.append([i, j, seg + j, seg + i])
        if caps:
            fs.append(list(range(seg - 1, -1, -1)))
            fs.append(list(range(seg, 2 * seg)))
        return self.add(vs, fs)
    def ell(self, c, r, seg=16, rings=10, y0=0.0, y1=1.0):
        # ellipsoid; y0..y1 fraction of vertical (-1..1) to clip (0=equator,1=top, -1=bottom)
        cx, cy, cz = c; rx, ry, rz = r
        vs = []
        # rings from y0 to y1 using angle: y = sin(phi)
        phi0 = math.asin(max(-1, min(1, y0))); phi1 = math.asin(max(-1, min(1, y1)))
        rows = rings + 1
        for j in range(rows):
            phi = phi0 + (phi1 - phi0) * j / rings
            yy = math.sin(phi); rr = max(0.0001, math.cos(phi))
            for i in range(seg):
                a = 2 * math.pi * i / seg
                vs.append(Vector((cx + rx * rr * math.cos(a), cy + ry * yy, cz + rz * rr * math.sin(a))))
        fs = []
        for j in range(rings):
            for i in range(seg):
                a = j * seg + i; b = j * seg + (i + 1) % seg
                c2 = (j + 1) * seg + (i + 1) % seg; d2 = (j + 1) * seg + i
                fs.append([a, b, c2, d2])
        # caps if clipped
        if y0 > -0.999:
            fs.append([i for i in range(seg)][::-1])
        if y1 < 0.999:
            fs.append([rings * seg + i for i in range(seg)])
        return self.add(vs, fs)
    def panel(self, rows_y, rx, rz, a0, a1, seg=10, thick=0.012, cx=0.0, cz=0.0):
        # curved front panel wrapped around an ellipse, angles in radians measured from +Z
        vs = []
        for y, rr in rows_y:
            for layer in (0, 1):
                for i in range(seg + 1):
                    a = a0 + (a1 - a0) * i / seg
                    vs.append(Vector((cx + (rx * rr + layer * thick) * math.sin(a), y, cz + (rz * rr + layer * thick) * math.cos(a))))
        n = seg + 1; fs = []
        for r in range(len(rows_y) - 1):
            for i in range(seg):
                o0 = r * 2 * n + i; o1 = o0 + n
                i0 = (r + 1) * 2 * n + i; i1 = i0 + n
                fs.append([o0, o0 + 1, i0 + 1, i0])  # outer front
                fs.append([o1, i1, i1 + 1, o1 + 1])  # inner back (reverse)
            # side edges
            for e in (0, seg):
                o = r * 2 * n + e; i = (r + 1) * 2 * n + e
                fs.append([o, i, i + n, o + n] if e == 0 else [o, o + n, i + n, i])
        return self.add(vs, fs)

# ---------------- roles ----------------
ROLES = {
    'mallcop': dict(
        name='mallcop', gender=1.0, age=0.42, muscle=0.68, weight=0.56, height=0.60, proportions=0.58,
        race=dict(asian=0.05, caucasian=0.85, african=0.10),
        clothes=[('clothes/male_casualsuit01/male_casualsuit01.mhclo', 'outfit', dict(waist=1.035, whole='split'))],
        shoes='clothes/shoes01/shoes01.mhclo', hair='hair/short02/short02.mhclo', brows='eyebrows/eyebrow002/eyebrow002.mhclo',
        cols=dict(skin=(0.80, 0.60, 0.46), hair=(0.16, 0.10, 0.06), shirt=(0.22, 0.30, 0.42), pants=(0.055, 0.07, 0.11),
                  shoes=(0.035, 0.035, 0.04), hat=(0.065, 0.09, 0.15), brim=(0.025, 0.025, 0.03), belt=(0.03, 0.03, 0.035)),
        acc=['cap', 'badge'], waist=1.035),
    'nightshift': dict(
        name='nightshift', gender=1.0, age=0.34, muscle=0.42, weight=0.40, height=0.57, proportions=0.62,
        race=dict(asian=0.0, caucasian=0.15, african=0.85),
        clothes=[('clothes/elvs_hooded_sweat_jacket1/elvs_hooded_sweat_jacket1.mhclo', 'outfit', dict(top_only=True, waist=1.035, whole='top')),
                 ('clothes/male_casualsuit05/male_casualsuit05.mhclo', 'pants_only', dict(waist=1.035, whole='pants'))],
        shoes='clothes/shoes02/shoes02.mhclo', hair='hair/short03/short03.mhclo', brows='eyebrows/eyebrow007/eyebrow007.mhclo',
        cols=dict(skin=(0.33, 0.21, 0.15), hair=(0.04, 0.03, 0.025), shirt=(0.42, 0.075, 0.045), inner=(0.11, 0.11, 0.13),
                  pants=(0.06, 0.075, 0.11), shoes=(0.16, 0.15, 0.135), hat=(0.13, 0.035, 0.03), brim=(0.035, 0.03, 0.03)),
        acc=['cap', 'nametag'], waist=1.0),
    'ranger': dict(
        name='ranger', gender=1.0, age=0.54, muscle=0.52, weight=0.45, height=0.56, proportions=0.55,
        race=dict(asian=0.35, caucasian=0.65, african=0.0),
        clothes=[('clothes/male_casualsuit01/male_casualsuit01.mhclo', 'outfit', dict(waist=1.035, whole='split'))],
        shoes='clothes/shoes03/shoes03.mhclo', hair='hair/short04/short04.mhclo', brows='eyebrows/eyebrow005/eyebrow005.mhclo',
        cols=dict(skin=(0.72, 0.55, 0.42), hair=(0.12, 0.085, 0.05), shirt=(0.42, 0.36, 0.22), pants=(0.16, 0.20, 0.10),
                  shoes=(0.15, 0.10, 0.06), hat=(0.21, 0.19, 0.11), brim=(0.12, 0.10, 0.055)),
        acc=['ranger hat', 'backpack'], waist=1.035),
    'chef': dict(
        name='chef', gender=1.0, age=0.50, muscle=0.62, weight=0.74, height=0.57, proportions=0.52,
        race=dict(asian=0.10, caucasian=0.65, african=0.25),
        clothes=[('clothes/male_casualsuit01/male_casualsuit01.mhclo', 'outfit', dict(waist=1.035, whole='split'))],
        shoes='clothes/shoes01/shoes01.mhclo', hair='hair/short01/short01.mhclo', brows='eyebrows/eyebrow003/eyebrow003.mhclo',
        cols=dict(skin=(0.66, 0.46, 0.34), hair=(0.08, 0.055, 0.04), shirt=(0.74, 0.73, 0.69), pants=(0.06, 0.06, 0.07),
                  shoes=(0.04, 0.04, 0.045), hat=(0.76, 0.75, 0.71), necker=(0.38, 0.05, 0.05), apron=(0.075, 0.075, 0.085)),
        acc=['toque', 'apron', 'buttons', 'neckerchief'], waist=1.0),
    'exec': dict(
        name='exec', gender=1.0, age=0.40, muscle=0.45, weight=0.44, height=0.63, proportions=0.64,
        race=dict(asian=0.0, caucasian=0.92, african=0.08),
        clothes=[('clothes/male_elegantsuit01/male_elegantsuit01.mhclo', 'suit', dict(waist=1.035, whole='suit'))],
        shoes='clothes/shoes04/shoes04.mhclo', hair='hair/short02/short02.mhclo', brows='eyebrows/eyebrow001/eyebrow001.mhclo',
        cols=dict(skin=(0.82, 0.64, 0.52), hair=(0.16, 0.10, 0.06), shirt=(0.075, 0.085, 0.115), pants=(0.075, 0.085, 0.115),
                  shoes=(0.025, 0.022, 0.02), white=(0.72, 0.72, 0.69), tie=(0.30, 0.05, 0.05)),
        acc=['shades'], waist=1.02),
    'courier': dict(
        name='courier', gender=0.0, age=0.29, muscle=0.44, weight=0.46, height=0.53, proportions=0.62,
        race=dict(asian=0.15, caucasian=0.35, african=0.50),
        clothes=[('clothes/female_casualsuit01/female_casualsuit01.mhclo', 'outfit', dict(waist=1.035, whole='split'))],
        shoes='clothes/shoes02/shoes02.mhclo', hair='hair/ponytail01/ponytail01.mhclo', brows='eyebrows/eyebrow006/eyebrow006.mhclo',
        cols=dict(skin=(0.46, 0.31, 0.22), hair=(0.05, 0.035, 0.028), shirt=(0.075, 0.25, 0.28), pants=(0.075, 0.09, 0.12),
                  shoes=(0.55, 0.24, 0.075), hat=(0.07, 0.23, 0.26), brim=(0.55, 0.24, 0.075)),
        acc=['cap'], waist=1.035),
}

# ---------------- weight/bone mapping ----------------
GPART = {
    'pelvis': 'hips', 'spine_01': 'spine_01', 'spine_02': 'spine_01', 'spine_03': 'spine_02',
    'neck_01': 'neck', 'head': 'head',
}
def map_group(name):
    n = name.lower()
    if n.startswith('delete') or n.startswith('joint') or n.startswith('helper') or n in ('body', 'root'):
        return None
    if n in GPART: return GPART[n]
    side = '_l' if n.endswith('_l') else '_r' if n.endswith('_r') else ''
    if not side: return None
    base = n[:-2]
    if base.startswith('clavicle'): return 'clavicle' + side
    if base.startswith('upperarm'): return 'upperArm' + side
    if base.startswith('lowerarm'): return 'forearm' + side
    if base.startswith('hand') or base.split('_')[0] in ('thumb', 'index', 'middle', 'ring', 'pinky'): return 'hand' + side
    if base.startswith('thigh'): return 'thigh' + side
    if base.startswith('calf'): return 'shin' + side
    if base.startswith('foot') or base.startswith('ball'): return 'foot' + side
    return None

def fallback_bone(p):
    x, y, z = p
    side = '_l' if x >= 0 else '_r'
    if y > 1.58: return 'head'
    if y > 1.48: return 'neck'
    if y > 1.25: return 'spine_02'
    if y > 1.0: return 'spine_01' if abs(x) < 0.18 else ('upperArm' + side if abs(x) < 0.34 and y > 1.2 else 'forearm' + side)
    if abs(x) > 0.25 and y > 0.8: return 'hand' + side
    if y > 0.92: return 'hips'
    if y > 0.5: return 'thigh' + side
    if y > 0.15: return 'shin' + side
    return 'foot' + side

def vertex_bones(obj):
    idx2name = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        w = {}
        for ge in v.groups:
            mb = map_group(idx2name.get(ge.group, ''))
            if mb: w[mb] = w.get(mb, 0.0) + ge.weight
        out.append(w)
    return out

# ---------------- colour helpers ----------------
def make_color(name, rgb, rough=0.8, metal=0.0):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (rgb[0], rgb[1], rgb[2], 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.use_backface_culling = False
    return m

def gl2bl(v): return Vector((v[0], -v[2], v[1]))

def empty(name):
    o = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(o); return o

def plain_child(o, parent):
    o.parent = parent; o.matrix_parent_inverse = Matrix()
    o.matrix_basis = RX90 @ RXm90  # identity for S = I

def mesh_part(name, verts_gl, faces, mat, smooth=True):
    # verts_gl are glTF-local coords; convert to blender
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(RX90 @ v) for v in verts_gl], [], [list(f) for f in faces])
    me.validate()
    me.materials.append(mat)
    for p in me.polygons: p.use_smooth = smooth
    me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o

# ---------------- generate one character ----------------
def build_role(role):
    key = role['name']; cfg = role; cols = role['cols']
    print('=== BUILD', key, flush=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    macro = TargetService.get_default_macro_info_dict()
    macro.update({k: cfg[k] for k in ('gender', 'age', 'muscle', 'weight', 'height', 'proportions')})
    macro['race'] = cfg['race']
    base = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True,
                                     feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
    arm = HumanService.add_builtin_rig(base, 'game_engine', import_weights=True)

    def add_asset(rel, asset_type, tag=None, opts=None):
        o = HumanService.add_mhclo_asset(os.path.join(D, rel), base, asset_type=asset_type, subdiv_levels=0,
                                         material_type='NONE', set_up_rigging=True, interpolate_weights=True, import_weights=True)
        return o, tag or asset_type.lower(), opts or {}

    objs = [(base, 'body', {})]
    for rel, tag, opts in cfg['clothes']:
        objs.append(add_asset(rel, 'Clothes', tag, opts))
    if cfg.get('shoes'): objs.append(add_asset(cfg['shoes'], 'Clothes', 'shoes'))
    if cfg.get('hair'): objs.append(add_asset(cfg['hair'], 'Hair', 'hair'))
    if cfg.get('brows'): objs.append(add_asset(cfg['brows'], 'Eyebrows', 'brows'))
    objs.append(add_asset('eyes/low-poly/low-poly.mhclo', 'Eyes', 'eyes'))

    # ---- clean basemesh: remove helper faces, covered faces, mask modifiers ----
    group_idx = {g.name: g.index for g in base.vertex_groups}
    body_gi = group_idx.get('body'); del_gis = [g.index for g in base.vertex_groups if g.name.startswith('Delete.')]
    body_set = set(); del_w = {}
    for v in base.data.vertices:
        for ge in v.groups:
            if ge.group == body_gi: body_set.add(v.index)
            if ge.group in del_gis: del_w[v.index] = max(del_w.get(v.index, 0.0), ge.weight)
    bm = bmesh.new(); bm.from_mesh(base.data); bm.verts.ensure_lookup_table()
    kill = []
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        if body_gi is not None and any(i not in body_set for i in ids): kill.append(f); continue
        if del_gis:
            covw = sum(del_w.get(i, 0.0) for i in ids)
            if covw >= 1.2: kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
    bm.to_mesh(base.data); bm.free(); base.data.update()
    for m in list(base.modifiers):
        if m.type == 'MASK': base.modifiers.remove(m)
    print('body faces after clean', len(base.data.polygons), flush=True)

    # ---- decimate each mesh to budget (before pose so vertex groups stay with the result) ----
    def tri_count(o): return sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
    TARGET = {'body': 3600, 'shoes': 900, 'hair': 1000, 'brows': 450}
    for obj, tag, opts in objs:
        if obj.data.shape_keys:
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
        tc = tri_count(obj)
        tgt = TARGET.get(tag, 3800 if (key == 'nightshift' and tag == 'outfit') else 2400)
        if tc > tgt * 1.15:
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            md = obj.modifiers.new('Dec', 'DECIMATE'); md.ratio = max(0.06, tgt / float(tc)); md.use_collapse_triangulate = True
            obj.modifiers.move(len(obj.modifiers) - 1, 0)
            bpy.ops.object.modifier_apply(modifier=md.name)
            print('decim', tag, tc, '->', tri_count(obj), flush=True)

    # ---- pose arms/legs to master rest pose ----
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    def point_bone(name, target):
        bpy.context.view_layer.update()
        pb = arm.pose.bones[name]; head = pb.head.copy()
        v0 = (pb.tail - pb.head).normalized(); d = Vector(target).normalized()
        q = v0.rotation_difference(d)
        pb.matrix = Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ pb.matrix
        bpy.context.view_layer.update()
    for s in ('_l', '_r'):
        point_bone('upperarm' + s, (0, 0, -1))
        point_bone('lowerarm' + s, (0, 0, -1))
    for s in ('_l', '_r'):
        point_bone('thigh' + s, (0, 0, -1))
        point_bone('calf' + s, (0, 0, -1))
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    bpy.context.evaluated_depsgraph_get().update()

    # ---- bake the posed armature into the meshes (keeps vertex groups) ----
    for obj, tag, opts in objs:
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True); bpy.context.view_layer.objects.active = obj
        for md in list(obj.modifiers):
            if md.type == 'ARMATURE':
                bpy.ops.object.modifier_apply(modifier=md.name)
        for md in list(obj.modifiers):
            obj.modifiers.remove(md)

    # ---- cut the meshes on every joint plane so no rigid part carries a triangle across a joint ----
    CUT_Y = [1.035, 1.265, 1.575, 1.157, 0.887, 0.506, 0.115]
    zs_all = [(o.matrix_world @ v.co).z for o, _, _ in objs for v in o.data.vertices]
    minZ = min(zs_all); maxZ = max(zs_all); s0 = 1.80 / (maxZ - minZ)
    cut_z = [minZ + c / s0 for c in CUT_Y]
    for obj, tag, opts in objs:
        zmin = min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
        zmax = max((obj.matrix_world @ v.co).z for v in obj.data.vertices)
        xs_cut = [zc for zc in cut_z if zmin + 1e-4 < zc < zmax - 1e-4]
        if not xs_cut: continue
        bm = bmesh.new(); bm.from_mesh(obj.data)
        for zc in xs_cut:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(0, 0, zc), plane_no=(0, 0, 1), clear_inner=False, clear_outer=False)
            bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
        bm.to_mesh(obj.data); bm.free(); obj.data.update()

    # ---- gather meshes in posed rest pose ----
    evaluated = []
    for obj, tag, opts in objs:
        mw = obj.matrix_world
        verts = [to_gltf(mw @ v.co) for v in obj.data.vertices]
        faces = [list(p.vertices) for p in obj.data.polygons]
        w = vertex_bones(obj)
        if len(w) != len(verts):
            w = (w + [{}] * len(verts))[:len(verts)]
        evaluated.append({'obj': obj, 'tag': tag, 'opts': opts, 'verts': verts, 'faces': faces, 'weights': w, 'name': obj.name})

    # ---- global normalize: height 1.80, feet on 0, centre x/z ----
    all_y = [v.y for e in evaluated for v in e['verts']]
    minY, maxY = min(all_y), max(all_y)
    s = 1.80 / (maxY - minY)
    # pelvis centre shift
    pelvis = to_gltf(arm.matrix_world @ arm.pose.bones['pelvis'].head) * s
    for e in evaluated:
        for i, v in enumerate(e['verts']):
            e['verts'][i] = Vector((v.x * s, (v.y - minY) * s, (v.z * s) - pelvis.z))

    # ---- joint positions after normalize ----
    def joint(name):
        p = arm.matrix_world @ arm.pose.bones[name].head
        g = to_gltf(p) * s
        return Vector((g.x, g.y * 1.0 - minY * s, g.z - pelvis.z))
    J = {n: joint(n) for n in ('upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r',
                               'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'pelvis', 'head', 'neck_01')}
    print('joints', {k: tuple(round(x, 3) for x in v) for k, v in J.items()}, flush=True)

    # limb scale factors to match master limb lengths
    def side_scale(sd):
        sh, el, wr = J['upperarm' + sd], J['lowerarm' + sd], J['hand' + sd]
        up_cur = sh.y - el.y; up_tgt = MASTER['shoulder_y'] - MASTER['elbow_y']
        fo_cur = el.y - wr.y; fo_tgt = MASTER['elbow_y'] - MASTER['wrist_y']
        return (up_tgt / max(1e-4, up_cur), fo_tgt / max(1e-4, fo_cur), el.y)
    sc = {sd: side_scale(sd) for sd in ('_l', '_r')}
    leg = {}
    for sd in ('_l', '_r'):
        hp, kn, an = J['thigh' + sd], J['calf' + sd], J['foot' + sd]
        leg[sd] = dict(hipx=hp.x, hipy=hp.y, kneey=kn.y, ankley=an.y)
    print('arm scales', sc, 'legs', leg, flush=True)

    # attach weights: choose bone per vertex based on original weights; for eyes/brows/hair fallback
    def vert_dom(e):
        ws = e['weights']; out = []
        for i, v in enumerate(e['verts']):
            w = ws[i] if i < len(ws) else {}
            if w:
                b = max(w.items(), key=lambda kv: kv[1])[0]
            else:
                b = fallback_bone(vxd) if False else None
            out.append(w)
        return out

    # ---------------- geometry adjustment per bone + material classification ----------------
    parts = {}  # (bone, matname, rgb, rough, metal) -> Geo
    def part(bone, matname, rgb, rough=0.8, metal=0.0):
        k = (bone, matname)
        if k not in parts: parts[k] = dict(geo=Geo(), rgb=rgb, rough=rough, metal=metal, mat=matname)
        return parts[k]['geo']

    # colour lookup per role
    def col(n):
        if n == 'skin': return cols['skin']
        if n == 'hair': return cols['hair']
        if n == 'shirt': return cols['shirt']
        if n == 'inner': return cols.get('inner', cols['pants'])
        if n == 'pants': return cols['pants']
        if n == 'shoes': return cols['shoes']
        if n == 'hat': return cols['hat']
        if n == 'brim': return cols.get('brim', cols['shoes'])
        if n == 'belt': return cols.get('belt', (0.04, 0.04, 0.045))
        if n == 'apron': return cols.get('apron', cols['pants'])
        if n == 'necker': return cols.get('necker', cols['shirt'])
        if n == 'white': return cols.get('white', (0.80, 0.80, 0.78))
        if n == 'tie': return cols.get('tie', cols['shirt'])
        if n == 'eyewhite': return (0.80, 0.78, 0.74)
        return (0.5, 0.5, 0.5)

    def mat_spec(kind, ident):
        # returns (material name, rgb, rough, metal)
        if kind == 'skin': return (f'{ident}_skin', col('skin'), 0.68, 0.0)
        if kind == 'hair': return (f'{ident}_hair', col('hair'), 0.72, 0.0)
        if kind == 'shirt': return (f'{ident}_shirt', col('shirt'), 0.86, 0.0)
        if kind == 'inner': return (f'{ident}_inner_shirt', col('inner'), 0.86, 0.0)
        if kind == 'pants': return (f'{ident}_pants', col('pants'), 0.86, 0.0)
        if kind == 'shoes': return (f'{ident}_shoes', col('shoes'), 0.55, 0.0)
        if kind == 'hat': return (f'{ident}_hat_cloth', col('hat'), 0.86, 0.0)
        if kind == 'brim': return (f'{ident}_brim_leather', col('brim'), 0.6, 0.0)
        if kind == 'belt': return (f'{ident}_belt', col('belt'), 0.5, 0.0)
        if kind == 'apron': return (f'{ident}_cloth_apron', col('apron'), 0.86, 0.0)
        if kind == 'necker': return (f'{ident}_shirt_necker', col('necker'), 0.86, 0.0)
        if kind == 'white': return ('k_white', col('white'), 0.8, 0.0)
        if kind == 'tie': return (f'{ident}_shirt_tie', col('tie'), 0.7, 0.0)
        if kind == 'eye': return ('k_eye', (0.03, 0.03, 0.04), 0.15, 0.0)
        if kind == 'gold': return ('k_gold', (0.75, 0.58, 0.16), 0.35, 0.6)
        if kind == 'metal': return ('k_metal', (0.18, 0.18, 0.20), 0.35, 0.6)
        if kind == 'white2': return ('k_white', (0.80, 0.80, 0.78), 0.8, 0.0)
        if kind == 'red': return ('k_red', (0.45, 0.07, 0.07), 0.7, 0.0)
        return (f'{ident}_{kind}', col(kind), 0.8, 0.0)

    # connected components for a mesh
    def components(verts, faces):
        parent = list(range(len(verts)))
        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]; a = parent[a]
            return a
        def union(a, b):
            ra, rb = find(a), find(b)
            if ra != rb: parent[rb] = ra
        for f in faces:
            for i in range(1, len(f)): union(f[0], f[i])
        comps = {}
        for fi, f in enumerate(faces):
            comps.setdefault(find(f[0]), []).append(fi)
        return list(comps.values())

    # adjust vertex positions for limb lengths
    def adjust(bone, p):
        if bone.startswith('upperArm') or bone.startswith('forearm') or bone.startswith('hand'):
            sd = '_l' if bone.endswith('_l') else '_r'
            su, sf, el_old = sc[sd]
            sh_y = J['upperarm' + sd].y
            el_new = sh_y - (MASTER['shoulder_y'] - MASTER['elbow_y'])
            if bone.startswith('upperArm'):
                p = Vector((p.x, sh_y - (sh_y - p.y) * su, p.z))
            else:
                p = Vector((p.x, el_new - (el_new - p.y) * sf, p.z))
            # x align roughly to master shoulder line? keep anatomy; master pivot ±0.2
            return p
        if bone.startswith(('thigh', 'shin', 'foot')):
            sd = '_l' if bone.endswith('_l') else '_r'
            L = leg[sd]
            tx = MASTER['leg_x'] * (1 if sd == '_l' else -1)
            p = Vector((p.x + (tx - L['hipx']), p.y, p.z))
            if bone.startswith('thigh'):
                # knee to master knee height
                hy = L['hipy']; ky = L['kneey']
                f = (hy - MASTER['knee_y']) / max(1e-4, hy - ky)
                p = Vector((p.x, hy - (hy - p.y) * f, p.z))
            elif bone.startswith('shin'):
                ky = MASTER['knee_y']; ay = L['ankley']
                f = (ky - MASTER['ankle_y']) / max(1e-4, ky - ay)
                p = Vector((p.x, ky - (ky - p.y) * f, p.z))
            return p
        return p

    def clean_bone(bone, cen):
        x, y, z = cen
        side = '_l' if x >= 0 else '_r'
        ax = abs(x)
        if bone == 'head': return 'head'
        if bone == 'neck': return 'head' if y > 1.575 else 'neck'
        if bone in ('clavicle_l', 'clavicle_r'): return bone
        if bone in ('upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'):
            if y >= MASTER['elbow_y'] + 0.012: return 'upperArm' + side
            if y >= MASTER['wrist_y'] + 0.012: return 'forearm' + side
            return 'hand' + side
        if bone in ('thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'):
            if y >= MASTER['knee_y'] - 0.004: return 'thigh' + side
            if y >= 0.115: return 'shin' + side
            return 'foot' + side
        if bone in ('hips', 'spine_01', 'spine_02'):
            if y < 1.035: return 'hips'
            if y < 1.265: return 'spine_01'
            return 'spine_02'
        return bone

    def seam_extra(bone, cen):
        return []
        x, y, z = cen; ax = abs(x)
        side = '_l' if x >= 0 else '_r'
        out = []
        if bone.startswith('thigh'):
            if y > 0.885: out.append('hips')
            if y < 0.555: out.append('shin' + side)
        elif bone.startswith('shin'):
            if y > 0.465: out.append('thigh' + side)
            if y < 0.155: out.append('foot' + side)
        elif bone.startswith('foot'):
            pass
        elif bone.startswith('upperArm'):
            if y > 1.355: out.append('spine_02')
            if y < 1.195: out.append('forearm' + side)
        elif bone.startswith('forearm'):
            if y > 1.095: out.append('upperArm' + side)
            if y < 0.920: out.append('hand' + side)
        elif bone.startswith('hand'):
            if y > 0.835: out.append('forearm' + side)
        elif bone.startswith('clavicle'):
            out.append('spine_02')
            if y < 1.49: out.append('upperArm' + side)
        elif bone == 'hips':
            if y > 0.99: out.append('spine_01')
            if y < 1.0 and ax > 0.035: out.append('thigh' + side)
        elif bone == 'spine_01':
            if y < 1.075: out.append('hips')
            if y > 1.225: out.append('spine_02')
        elif bone == 'spine_02':
            if y < 1.305: out.append('spine_01')
            if y > 1.46 and ax < 0.13: out.append('neck')
            if ax > 0.145 and y > 1.33: out.append('upperArm' + side)
        elif bone == 'neck':
            if y > 1.545: out.append('head')
            if y < 1.525: out.append('spine_02')
        elif bone == 'head':
            if y < 1.615: out.append('neck')
        return [b for b in out if b != bone]

    # ---- classify & emit each source mesh ----
    for e in evaluated:
        verts = e['verts']; faces = e['faces']; ws = e['weights']; tag = e['tag']; opts = e['opts']
        ident = key
        if tag == 'eyes':
            # two dark eyeballs
            for f in faces:
                bone = 'head'
                g = part(bone, *mat_spec('eye', ident)[:1], **{}) if False else None
                mn, rgb, rough, metal = mat_spec('eye', ident)
                gg = part(bone, mn, rgb, rough, metal)
                base_i = len(gg.v); gg.v += [adjust(bone, verts[i]) for i in f]
                gg.f.append(list(range(base_i, base_i + len(f))))
            continue
        if tag == 'hair' or tag == 'brows':
            mn, rgb, rough, metal = mat_spec('hair', ident)
            for f in faces:
                # dominant bone from weights
                wsum = {}
                for i in f:
                    for b, w in (ws[i].items() if i < len(ws) else []):
                        wsum[b] = wsum.get(b, 0.0) + w
                bone = max(wsum.items(), key=lambda kv: kv[1])[0] if wsum else 'head'
                if tag == 'brows': bone = 'head'
                gg = part(bone, mn, rgb, rough, metal)
                bi = len(gg.v); gg.v += [adjust(bone, verts[i]) for i in f]; gg.f.append(list(range(bi, bi + len(f))))
            continue
        if tag == 'body':
            mn, rgb, rough, metal = mat_spec('skin', ident)
            short_sleeve = (key == 'courier')
            sleeve_bottom = 1.27
            for f in faces:
                wsum = {}
                for i in f:
                    for b, w in (ws[i].items() if i < len(ws) else []):
                        wsum[b] = wsum.get(b, 0.0) + w
                bone = max(wsum.items(), key=lambda kv: kv[1])[0] if wsum else fallback_bone(verts[f[0]])
                cen = sum((verts[i] for i in f), Vector()) / len(f)
                keep = False
                if cen.y > 1.46: keep = True
                elif abs(cen.x) > 0.12 and 0.56 < cen.y < 0.99: keep = True
                elif short_sleeve and abs(cen.x) > 0.14 and 0.80 < cen.y < sleeve_bottom: keep = True
                if not keep: continue
                bone = clean_bone(bone, cen)
                for bb in [bone] + seam_extra(bone, cen):
                    gg = part(bb, mn, rgb, rough, metal)
                    bi = len(gg.v); gg.v += [adjust(bb, verts[i]) for i in f]; gg.f.append(list(range(bi, bi + len(f))))
            continue
        if tag == 'shoes':
            mn, rgb, rough, metal = mat_spec('shoes', ident)
            for f in faces:
                wsum = {}
                for i in f:
                    for b, w in (ws[i].items() if i < len(ws) else []):
                        wsum[b] = wsum.get(b, 0.0) + w
                bone = max(wsum.items(), key=lambda kv: kv[1])[0] if wsum else fallback_bone(verts[f[0]])
                if not bone.startswith('foot'): bone = 'foot_l' if verts[f[0]].x >= 0 else 'foot_r'
                gg = part(bone, mn, rgb, rough, metal)
                bi = len(gg.v); gg.v += [adjust(bone, verts[i]) for i in f]; gg.f.append(list(range(bi, bi + len(f))))
            continue

        # clothes: component analysis
        comps = components(verts, faces)
        comp_info = []
        for ci in comps:
            ys = [verts[i].y for fi in ci for i in faces[fi]]
            xs = [verts[i].x for fi in ci for i in faces[fi]]
            comp_info.append([min(ys), max(ys), min(xs), max(xs), len(ci)])
        big = sorted(range(len(comps)), key=lambda k: -len(comps[k]))
        # determine role/kind per component
        for ck, ci in enumerate(comps):
            mnY, mxY, mnX, mxX, nf = comp_info[ck]
            # component semantic
            if tag == 'pants_only':
                if mnY > 0.32 and mxY > 1.25: continue  # drop jacket component
                if mxY < 0.32: continue                  # drop shoes-ish
                sem = 'pants'
            elif tag == 'outfit' and opts.get('top_only'):
                if mxY < 0.5: continue
                sem = 'top'
            elif tag == 'suit':
                sem = 'suit'
            elif mxY < 0.34:
                sem = 'shoes'
            elif mnY < 0.34 and mxY > 1.20:
                sem = opts.get('whole', 'split')  # whole connected garment
            elif mnY < 0.85 and mxY <= 1.10:
                sem = 'pants'
            elif mnY >= 0.75:
                sem = 'top'
                if nf < 450 and mxY < 1.45 and mnY > 1.15: sem = 'inner'
            else:
                sem = 'top'
            # faces in this comp
            for fi in ci:
                f = faces[fi]
                # bone per face
                wsum = {}
                for i in f:
                    for b, w in (ws[i].items() if i < len(ws) else []):
                        wsum[b] = wsum.get(b, 0.0) + w
                bone = max(wsum.items(), key=lambda kv: kv[1])[0] if wsum else fallback_bone(verts[f[0]])
                # face centre
                cen = sum((verts[i] for i in f), Vector()) / len(f)
                bone = clean_bone(bone, cen)
                if bone == 'neck': bone = 'spine_02'
                kind = 'shirt'
                if sem == 'pants':
                    kind = 'pants'
                elif sem == 'shoes':
                    kind = 'shoes'
                elif sem == 'top':
                    kind = 'shirt'
                    if tag == 'pants_only': kind = 'pants'
                elif sem == 'inner':
                    kind = 'inner'
                elif sem == 'top_only':
                    kind = 'shirt'
                elif sem == 'split':
                    # whole garment: split top/pants by height
                    waist = opts.get('waist', 1.0)
                    if bone.startswith(('thigh', 'shin', 'foot')) or cen.y < waist: kind = 'pants'
                    else: kind = 'shirt'
                elif sem == 'suit':
                    if cen.y < opts.get('waist', 1.02) and bone.startswith(('thigh', 'shin', 'foot', 'hips')): kind = 'pants'
                    else: kind = 'shirt'
                # special: worksuit not used now
                mn, rgb, rough, metal = mat_spec(kind, ident)
                for bb in [bone] + seam_extra(bone, cen):
                    gg = part(bb, mn, rgb, rough, metal)
                    bi = len(gg.v); gg.v += [adjust(bb, verts[i]) for i in f]; gg.f.append(list(range(bi, bi + len(f))))

    # ---------------- procedural role accessories ----------------
    allv = [v for e in evaluated for v in e['verts']]
    # body reference measurements
    body_e = next(e for e in evaluated if e['tag'] == 'body')
    def bounds(points):
        xs = [p.x for p in points]; ys = [p.y for p in points]; zs = [p.z for p in points]
        return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)
    # head measurements from hair/scalp (body verts above y=1.6)
    headpts = [v for v in body_e['verts'] if v.y > 1.58]
    hx0, hx1, hy0, hy1, hz0, hz1 = bounds(headpts)
    head_cx = (hx0 + hx1) / 2; head_cz = (hz0 + hz1) / 2
    top_y = max(hy1, max(v.y for v in allv))
    def add_geo(geo, bone, kind):
        mn, rgb, rough, metal = mat_spec(kind, key)
        gg = part(bone, mn, rgb, rough, metal)
        bi = len(gg.v); gg.v += [adjust(bone, v) for v in geo.v]; gg.f += [[bi + i for i in f] for f in geo.f]

    def face_front_z(y, x=0.0, tol=0.07):
        pts = [v for v in body_e['verts'] if abs(v.y - y) < tol]
        if not pts: return head_cz + 0.08
        return max(v.z for v in pts)
    def torso_width(y, tol=0.06):
        pts = [v for v in body_e['verts'] if abs(v.y - y) < tol and abs(v.x) < 0.35]
        if not pts: return 0.18, 0.11
        return max(abs(v.x) for v in pts), max(abs(v.z) for v in pts)

    # ---------- joint fillers: hide seams where rigid parts meet (measured from the clothed body) ----------
    def add_fill(bone, kind, center, radii):
        gg = Geo().ell(center, radii, seg=14, rings=8, y0=-1.0, y1=1.0)
        mn, rgb, rough, metal = mat_spec(kind, key)
        gg2 = part(bone, mn, rgb, rough, metal)
        bi = len(gg2.v); gg2.v += [Vector(v) for v in gg.v]; gg2.f += [[bi + i for i in f] for f in gg.f]

    def torso_ext(y, tol=0.05):
        pts = [v for v in body_e['verts'] if abs(v.y - y) < tol and abs(v.x) < 0.24]
        if not pts: return 0.17, 0.11
        return max(abs(v.x) for v in pts), max(abs(v.z) for v in pts)

    top_kind = 'pants' if key == 'exec' else 'shirt'
    bot_kind = 'pants'
    def cloth_ext(y, tol=0.06):
        return torso_ext(y, tol)
    tw, td = cloth_ext(1.035, 0.06)
    add_fill('hips', bot_kind, (0, 1.035, 0.0), (tw * 0.97, 0.048, td * 0.88))
    tw2, td2 = cloth_ext(1.265, 0.06)
    add_fill('spine_01', top_kind, (0, 1.265, 0.0), (tw2 * 0.97, 0.052, td2 * 0.88))
    add_fill('neck', 'skin', (0, 1.575, 0.015), (0.050, 0.040, 0.050))
    add_fill('hips', bot_kind, (0, 0.895, 0.0), (0.062, 0.062, 0.060))
    for sd, sg in (('_l', 1.0), ('_r', -1.0)):
        lx = MASTER['leg_x'] * sg
        add_fill('hips', bot_kind, (lx * 0.95, 0.945, 0.0), (0.050, 0.050, 0.050))
        add_fill('thigh' + sd, bot_kind, (lx, 0.506, 0.0), (0.046, 0.046, 0.046))
        add_fill('shin' + sd, 'shoes' if key in ('ranger',) else bot_kind, (lx, 0.12, 0.0), (0.030, 0.034, 0.032))

    # shirt + tie panel for the executive
    if key == 'exec':
        suit_vs = [v for e in evaluated if e['tag'] == 'suit' for v in e['verts']]
        def front_z(y, x=0.0, tol=0.05):
            ps = [v.z for v in suit_vs if abs(v.y - y) < tol and abs(v.x - x) < 0.12]
            return max(ps) if ps else 0.12
        z1 = front_z(1.43) + 0.010; z2 = front_z(1.33) + 0.012; z3 = front_z(1.24) + 0.012
        # white shirt V (two thin triangle layers)
        def tri3(p1, p2, p3, z):
            return [Vector((p1[0], p1[1], z)), Vector((p2[0], p2[1], z)), Vector((p3[0], p3[1], z))]
        for kind, zoff in (('white', 0.0),):
            gg = Geo()
            # two front-facing tris forming a V
            gg.add([Vector((0.055, 1.455, z1)), Vector((0.0, 1.44, z1)), Vector((0.0, 1.25, z3))], [[0, 1, 2]])
            gg.add([Vector((0.055, 1.455, z1)), Vector((0.0, 1.25, z3)), Vector((0.045, 1.38, z2))], [[0, 1, 2]])
            gg.add([Vector((-0.055, 1.455, z1)), Vector((-0.045, 1.38, z2)), Vector((0.0, 1.25, z3))], [[0, 1, 2]])
            gg.add([Vector((-0.055, 1.455, z1)), Vector((0.0, 1.25, z3)), Vector((0.0, 1.44, z1))], [[0, 1, 2]])
            add_geo(gg, 'spine_02', 'white')
        # tie: narrow red strip
        tie = Geo().box((0, 1.345, max(z1, z2, z3) + 0.006), (0.036, 0.175, 0.010))
        add_geo(tie, 'spine_02', 'tie')
        knot = Geo().box((0, 1.442, z1 + 0.007), (0.042, 0.045, 0.012))
        add_geo(knot, 'spine_02', 'tie')

    acc = set(cfg.get('acc', []))
    eyes_e = next(e for e in evaluated if e['tag'] == 'eyes')
    eye_y = sum(v.y for v in eyes_e['verts']) / max(1, len(eyes_e['verts']))
    def head_span(y, tol=0.035):
        pts = [v for v in body_e['verts'] if abs(v.y - y) < tol]
        if not pts: return head_cx - 0.085, head_cx + 0.085, head_cz - 0.09, head_cz + 0.09
        return min(v.x for v in pts), max(v.x for v in pts), min(v.z for v in pts), max(v.z for v in pts)

    if 'cap' in acc:
        by = eye_y + 0.058
        x0, x1, z0, z1 = head_span(by + 0.025)
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
        rx = (x1 - x0) / 2 * 1.09; rz = (z1 - z0) / 2 * 1.09
        ry_top = max(0.06, min(0.085, (top_y + 0.012) - by))
        band = Geo().cyl((cx, by - 0.015, cz), (cx, by + 0.020, cz), rx, rx * 0.99, seg=22, scale=(1.0, rz / rx))
        add_geo(band, 'head', 'hat')
        dome = Geo().ell((cx, by + 0.005, cz), (rx * 0.99, ry_top, rz * 0.99), seg=22, rings=8, y0=0.0, y1=1.0)
        add_geo(dome, 'head', 'hat')
        btn = Geo().cyl((cx, by + 0.005 + ry_top, cz), (cx, by + 0.012 + ry_top, cz), 0.011, 0.009, seg=10)
        add_geo(btn, 'head', 'hat')
        # curved visor, fan from the front of the crown
        vs = []; fs = []; segs = 18; ang = math.radians(84)
        for i in range(segs + 1):
            a = -ang + 2 * ang * i / segs
            sa = math.sin(a); ca = max(0.0, math.cos(a))
            ix = cx + rx * sa; iz = cz + rz * ca
            ox = cx + rx * 1.02 * sa; oz = cz + rz * ca + 0.105 * (ca ** 0.7)
            yt = by - 0.010; yb = yt - 0.013
            vs += [Vector((ix, yt, iz)), Vector((ox, yt - 0.016, oz)), Vector((ix, yb, iz)), Vector((ox, yb - 0.016, oz))]
        for i in range(segs):
            b = i * 4
            fs += [[b, b + 1, b + 5, b + 4], [b + 2, b + 6, b + 7, b + 3],
                   [b + 1, b + 3, b + 7, b + 5]]
        add_geo(Geo().add(vs, fs), 'head', 'brim')
    if 'ranger hat' in acc:
        cy = top_y - 0.105; rx = (hx1 - hx0) * 0.58; rz = (hz1 - hz0) * 0.58
        band = Geo().cyl((head_cx, cy - 0.045, head_cz), (head_cx, cy + 0.045, head_cz), rx * 0.98, rx * 0.98, seg=20)
        add_geo(band, 'head', 'hat')
        crown = Geo().cyl((head_cx, cy + 0.045, head_cz), (head_cx, cy + 0.11, head_cz), rx * 0.98, rx * 0.86, seg=20)
        add_geo(crown, 'head', 'hat')
        top = Geo().ell((head_cx, cy + 0.11, head_cz), (rx * 0.86, 0.045, rz * 0.86), seg=20, rings=5, y0=0.0, y1=1.0)
        add_geo(top, 'head', 'hat')
        brim = Geo().cyl((head_cx, cy - 0.045, head_cz), (head_cx, cy - 0.03, head_cz), 0.225, 0.235, seg=24, scale=(1.0, 1.08))
        add_geo(brim, 'head', 'brim')
        band2 = Geo().cyl((head_cx, cy - 0.005, head_cz), (head_cx, cy + 0.03, head_cz), rx * 1.005, rx * 1.005, seg=20)
        add_geo(band2, 'head', 'brim')
    if 'toque' in acc:
        by = eye_y + 0.075
        x0, x1, z0, z1 = head_span(by)
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
        rx = (x1 - x0) / 2 * 1.06; rz = (z1 - z0) / 2 * 1.06
        by = eye_y + 0.058
        band = Geo().cyl((cx, by - 0.015, cz), (cx, by + 0.098, cz), rx * 0.99, rx * 0.95, seg=22, scale=(1.0, rz / rx))
        add_geo(band, 'head', 'hat')
        puff = Geo().ell((cx, by + 0.118, cz), (rx * 1.20, 0.067, rz * 1.20), seg=24, rings=9, y0=-1.0, y1=1.0)
        add_geo(puff, 'head', 'hat')
        for dxp in (-0.045, 0.0, 0.045):
            add_geo(Geo().ell((cx + dxp, by + 0.145, cz), (rx * 0.55, 0.045, rz * 0.55), seg=16, rings=6, y0=0.0, y1=1.0), 'head', 'hat')
    if 'badge' in acc:
        bz = max(v.z for v in body_e['verts'] if abs(v.y - 1.38) < 0.05 and -0.02 < v.x < 0.14)
        b = Geo().box((0.075, 1.38, bz + 0.014), (0.050, 0.060, 0.010))
        add_geo(b, 'spine_02', 'gold')
        star = Geo().cyl((0.075, 1.38, bz + 0.018), (0.075, 1.38, bz + 0.026), 0.015, 0.008, seg=8)
        add_geo(star, 'spine_02', 'gold')
    if 'nametag' in acc:
        bz = max(v.z for v in body_e['verts'] if abs(v.y - 1.37) < 0.05 and 0.0 < v.x < 0.16)
        b = Geo().box((0.085, 1.37, bz + 0.014), (0.060, 0.026, 0.008))
        add_geo(b, 'spine_02', 'white2')
    if 'apron' in acc:
        w, d = torso_width(0.95, 0.08)
        rx = w + 0.02; rz = d + 0.025
        a = math.radians(46)
        rows = [(1.075, 0.95), (0.98, 0.99), (0.86, 1.03), (0.74, 1.06), (0.66, 1.07)]
        ap = Geo().panel(rows, rx, rz, -a, a, seg=12, thick=0.010)
        add_geo(ap, 'hips', 'apron')
        add_geo(Geo().cyl((0, 1.025, 0), (0, 1.050, 0), rx * 1.005, rx * 1.005, seg=24, scale=(1.0, rz / rx)), 'hips', 'apron')
        for yy in (1.40, 1.32, 1.24, 1.16):
            for xx in (0.045, -0.015):
                bz = max((v.z for v in body_e['verts'] if abs(v.y - yy) < 0.035 and abs(v.x - xx) < 0.05), default=0.10)
                add_geo(Geo().box((xx, yy, bz + 0.013), (0.018, 0.018, 0.008)), 'spine_02' if yy > 1.25 else 'spine_01', 'metal')
    if 'neckerchief' in acc:
        nk = [v for v in body_e['verts'] if 1.47 < v.y < 1.53 and abs(v.x) < 0.085]
        if nk:
            r = max(abs(v.x) for v in nk) + 0.004; zf = max(v.z for v in nk)
            add_geo(Geo().cyl((0, 1.492, 0), (0, 1.520, 0), r, r * 0.92, seg=16, scale=(1.0, 0.88)), 'neck', 'necker')
            add_geo(Geo().box((0, 1.478, zf * 0.92), (0.050, 0.042, 0.016)), 'neck', 'necker')
    if 'backpack' in acc:
        # pack on back (-Z)
        bz = min(v.z for v in body_e['verts'] if 1.15 < v.y < 1.45 and abs(v.x) < 0.2)
        pk = Geo().box((0, 1.31, bz - 0.065), (0.30, 0.35, 0.13))
        add_geo(pk, 'spine_02', 'hat')
        flap = Geo().box((0, 1.44, bz - 0.06), (0.31, 0.06, 0.145))
        add_geo(flap, 'spine_02', 'brim')
        for sx in (-0.115, 0.115):
            add_geo(Geo().box((sx, 1.10, bz - 0.055), (0.07, 0.10, 0.10)), 'spine_02', 'brim')
        # straps over shoulders
        for sx in (-0.11, 0.11):
            add_geo(Geo().box((sx, 1.34, bz - 0.005), (0.05, 0.24, 0.02)), 'spine_02', 'brim')
    if 'satchel' in acc:
        w, d = torso_width(0.98, 0.06)
        # bag at right hip (x negative? character right = -X)
        add_geo(Geo().box((-w - 0.055, 1.00, 0.02), (0.11, 0.24, 0.24)), 'hips', 'hat')
        add_geo(Geo().box((-w - 0.06, 1.12, 0.02), (0.115, 0.06, 0.25)), 'hips', 'brim')
        # diagonal strap across torso
        seg = 8; pts = []
        for i in range(seg + 1):
            t = i / seg
            xx = (1 - 2 * t) * (w * 0.5 + 0.01); yy = 1.12 + 0.30 * t
            # approximate z on torso front
            pts.append(Vector((xx, yy, 0.16)))
        for i in range(seg):
            a, b = pts[i], pts[i + 1]
            q = Geo().box(((a.x + b.x) / 2, (a.y + b.y) / 2, a.z), (0.045, 0.06, 0.02))
            add_geo(q, 'spine_02', 'brim')
    if 'shades' in acc:
        ez = max(v.z for v in body_e['verts'] if 1.64 < v.y < 1.72 and abs(v.x) < 0.12)
        ey = 1.688
        frame = Geo().box((0, ey, ez + 0.020), (0.158, 0.038, 0.012))
        add_geo(frame, 'head', 'eye')
        bridge = Geo().box((0, ey + 0.01, ez + 0.024), (0.04, 0.008, 0.008))
        add_geo(bridge, 'head', 'eye')
        for sx in (-1, 1):
            add_geo(Geo().box((sx * 0.080, ey + 0.004, ez + 0.014), (0.008, 0.014, 0.10)), 'head', 'eye')


    # belt for ranger/chef too? already apron has tie; skip
    # ---------------- export skin GLB ----------------
    root = empty(f'skin_{key}')
    anchors = {}
    tris = 0
    for (bone, mname), d in sorted(parts.items()):
        geo = d['geo']
        if not geo.v or not geo.f: continue
        if bone not in anchors:
            a = empty(bone); plain_child(a, root); anchors[bone] = a
            # Anchor at the bone's rest point so the GLB is a proper standing figure on its own
            # (game applySkin only clones the mesh children, so runtime behaviour is unchanged).
            r = REST[bone]; a.location = (r.x, -r.z, r.y)
        # weld equal vertices so smooth normals survive; then local coords relative to bone rest
        mp = {}; nv = []; nf = []
        for f in geo.f:
            nf2 = []
            for i in f:
                v = geo.v[i]; kk = (round(v.x, 5), round(v.y, 5), round(v.z, 5))
                j = mp.get(kk)
                if j is None:
                    j = len(nv); mp[kk] = j; nv.append(v)
                nf2.append(j)
            nf.append(nf2)
        rest = REST[bone]
        vl = [Vector((v.x - rest.x, v.y - rest.y, v.z - rest.z)) for v in nv]
        # material
        mat = make_color(mname, d['rgb'], d['rough'], d['metal'])
        # object name should not accidentally match k_ hat rules; use role_geo_bone
        safe = mname.replace(' ', '_')
        if bone == 'head' and ('hat_cloth' in safe or 'brim_leather' in safe):
            oname = f'{key}_shell_hat_head_{safe}'
        else:
            oname = f'{key}_shell_{bone}_{safe}'
        o = mesh_part(oname, vl, nf, mat, True)
        plain_child(o, anchors[bone])
        tris += sum(len(f) - 2 for f in nf)
    # keep only the skin hierarchy in the exported scene (MPFB objects would collide by name)
    keep = {root}
    stack = [root]
    while stack:
        o = stack.pop()
        for c in o.children: keep.add(c); stack.append(c)
    for o in list(bpy.data.objects):
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    path = os.path.join(OUT, 'skins', f'{key}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_animations=False)
    print('EXPORT', key, path, 'tris', tris, 'parts', len(parts), flush=True)
    return tris

if __name__ == '__main__':
    keys = ONLY or list(ROLES.keys())
    res = {}
    for k in keys:
        res[k] = build_role(ROLES[k])
    print('DONE', res, flush=True)
