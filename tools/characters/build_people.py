# Rebuild the six squad skins (client/public/assets/characters/skins/*.glb) as realistic people.
#
# Why: the original skins were blocky primitive "wooden toy" shells. This script generates real human
# bodies with MakeHuman/MPFB, fits CC0/CC-BY clothes, poses them to the master rig rest pose, warps
# proportions continuously onto the master rig joints, cuts them on clean joint planes and writes rigid
# per-bone skin parts with shared smooth normals that ride the existing master_rig.glb animations, IK,
# weapon sockets, ragdoll and dismemberment unchanged.
#
# Requirements (offline tools/assets, not shipped):
#   - Blender 4.5+ with the MPFB 2.0.18 extension installed (extensions.blender.org/add-ons/mpfb/)
#   - MPFB user data populated from the MakeHuman system assets CC0 pack (makehuman_system_assets_cc0.zip)
#     plus the CC-BY shirt pack shirts02 for elvs_hooded_sweat_jacket1 (Elvaerwyn, see ASSET_LICENSES.md)
# Usage: blender -b --python tools/characters/build_people.py -- <outdir> [role ...]
# Then copy <outdir>/skins/*.glb into client/public/assets/characters/skins/.
import bpy, bmesh, os, sys, math, json, time
from mathutils import Vector, Matrix, Quaternion
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skin_textures as tx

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
ANCHOR_BONES = [b['name'] for b in MAN['bones'] if b['name'] != 'root']

def to_gltf(p):
    return Vector((p.x, p.z, -p.y))

def smoothstep(a, b, x):
    if a == b: return 1.0 if x >= b else 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

# ---------------- mesh builders (gltf local/world coords) ----------------
def face_normal(vs, f):
    n = Vector((0.0, 0.0, 0.0))
    for i in range(len(f)):
        a = vs[f[i]]; b = vs[f[(i + 1) % len(f)]]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    if n.length < 1e-12:
        return Vector((0.0, 1.0, 0.0))
    return n.normalized()

def smooth_normals(vs, faces):
    acc = [Vector((0.0, 0.0, 0.0)) for _ in vs]
    for f in faces:
        fn = face_normal(vs, f)
        for i, vi in enumerate(f):
            p = vs[vi]; a = vs[f[i - 1]]; b = vs[f[(i + 1) % len(f)]]
            e1 = a - p; e2 = b - p
            if e1.length > 1e-9 and e2.length > 1e-9:
                ang = e1.angle(e2)
            else:
                ang = 0.0
            acc[vi] += fn * ang
    out = []
    for n in acc:
        if n.length < 1e-12:
            out.append(Vector((0.0, 1.0, 0.0)))
        else:
            out.append(n.normalized())
    return out

class Geo:
    """Small gltf-space mesh builder with explicit smooth/flat normals per surface."""
    def __init__(self): self.v = []; self.n = []; self.f = []
    def add(self, verts, faces, normals=None, flat=False):
        vs = [Vector(p) for p in verts]
        if flat:
            for f in faces:
                fn = face_normal(vs, f)
                base = len(self.v)
                for i in f:
                    self.v.append(vs[i].copy()); self.n.append(fn.copy())
                self.f.append([base + j for j in range(len(f))])
            return self
        if normals is None:
            ns = smooth_normals(vs, faces)
        else:
            ns = [Vector(n).normalized() for n in normals]
        b = len(self.v)
        self.v += [v.copy() for v in vs]; self.n += ns
        self.f += [[b + i for i in f] for f in faces]
        return self
    def box(self, c, size, rot=None):
        cx, cy, cz = c; sx, sy, sz = [x * 0.5 for x in size]
        pts = [(-sx,-sy,-sz),(sx,-sy,-sz),(sx,sy,-sz),(-sx,sy,-sz),(-sx,-sy,sz),(sx,-sy,sz),(sx,sy,sz),(-sx,sy,sz)]
        if rot is not None:
            pts = [rot @ Vector(p) for p in pts]
        pts = [Vector((cx + p[0], cy + p[1], cz + p[2])) for p in pts]
        return self.add(pts, [[0,3,2,1],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,4,7,3]], flat=True)
    def cyl(self, p1, p2, r1, r2, seg=12, caps=True, scale=(1,1)):
        p1 = Vector(p1); p2 = Vector(p2); d = p2 - p1; L = d.length
        if L < 1e-6: return self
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
        self.add(vs, fs)
        if caps:
            cap_f = []
            cap_f.append(list(range(seg - 1, -1, -1)))
            cap_f.append(list(range(seg, 2 * seg)))
            self.add(vs, cap_f, flat=True)
        return self
    def ell(self, c, r, seg=16, rings=8, y0=-1.0, y1=1.0):
        cx, cy, cz = c; rx, ry, rz = r
        phi0 = math.asin(max(-1.0, min(1.0, y0))); phi1 = math.asin(max(-1.0, min(1.0, y1)))
        profile = []
        for j in range(rings + 1):
            phi = phi0 + (phi1 - phi0) * j / rings
            profile.append((max(0.0, math.cos(phi)), cy + ry * math.sin(phi)))
        self.revolve(cx, cz, rx, rz, profile, seg=seg)
        if y0 > -0.999:
            phi = phi0; rr = math.cos(phi); yy = cy + ry * math.sin(phi)
            vs = [Vector((cx + rx * rr * math.sin(2 * math.pi * i / seg), yy, cz + rz * rr * math.cos(2 * math.pi * i / seg))) for i in range(seg)]
            self.add(vs, [list(range(seg - 1, -1, -1))], flat=True)
        if y1 < 0.999:
            phi = phi1; rr = math.cos(phi); yy = cy + ry * math.sin(phi)
            vs = [Vector((cx + rx * rr * math.sin(2 * math.pi * i / seg), yy, cz + rz * rr * math.cos(2 * math.pi * i / seg))) for i in range(seg)]
            self.add(vs, [list(range(seg))], flat=True)
        return self
    def revolve(self, cx, cz, rx, rz, profile, seg=28, radial_fn=None):
        # profile: list of (r_frac, y) bottom to top. angle 0 at +Z (front), +X at +90 deg.
        verts = []; rows = []
        for rf, y in profile:
            if rf < 1e-5:
                idx = len(verts); verts.append(Vector((cx, y, cz))); rows.append([idx] * seg)
            else:
                row = []
                for i in range(seg):
                    a = 2 * math.pi * i / seg
                    m = radial_fn(a, rf, y) if radial_fn else 1.0
                    row.append(len(verts))
                    verts.append(Vector((cx + rx * rf * m * math.sin(a), y, cz + rz * rf * m * math.cos(a))))
                rows.append(row)
        faces = []
        for r in range(len(rows) - 1):
            lo = rows[r]; up = rows[r + 1]
            for i in range(seg):
                j = (i + 1) % seg
                ids = [lo[i], lo[j], up[j], up[i]]
                ids2 = []
                for k in ids:
                    if not ids2 or ids2[-1] != k: ids2.append(k)
                if len(ids2) > 1 and ids2[0] == ids2[-1]: ids2.pop()
                if len(ids2) >= 3: faces.append(ids2)
        return self.add(verts, faces)
    def superell(self, c, r, e1=0.45, e2=0.45, seg=24, rings=10):
        # rounded box / soft pack, e -> 1 sphere, e -> 0 box. axis Y vertical.
        cx, cy, cz = c; rx, ry, rz = r
        def sc(x, e): return math.copysign(abs(x) ** e, x)
        rows = []
        for j in range(rings + 1):
            lat = -math.pi / 2 + math.pi * j / rings
            cyy = sc(math.sin(lat), e2); cr = abs(math.cos(lat)) ** e2
            if cr < 1e-5:
                rows.append(None)
            else:
                rows.append((cr, cyy))
        verts = []; row_idx = []
        for j, row in enumerate(rows):
            if row is None:
                yy = cy + ry * (-1.0 if j == 0 else 1.0)
                idx = len(verts); verts.append(Vector((cx, yy, cz))); row_idx.append([idx] * seg)
            else:
                cr, cyy = row
                ridx = []
                for i in range(seg):
                    ang = 2 * math.pi * i / seg
                    x = cx + rx * cr * sc(math.sin(ang), e1)
                    z = cz + rz * cr * sc(math.cos(ang), e1)
                    ridx.append(len(verts)); verts.append(Vector((x, cy + ry * cyy, z)))
                row_idx.append(ridx)
        faces = []
        for r in range(len(row_idx) - 1):
            lo = row_idx[r]; up = row_idx[r + 1]
            for i in range(seg):
                j = (i + 1) % seg
                ids = [lo[i], lo[j], up[j], up[i]]
                ids2 = []
                for k in ids:
                    if not ids2 or ids2[-1] != k: ids2.append(k)
                if len(ids2) > 1 and ids2[0] == ids2[-1]: ids2.pop()
                if len(ids2) >= 3: faces.append(ids2)
        return self.add(verts, faces)

def add_shell(geo, fn, nu, nv, thick, closed_u=False, closed_v=False):
    """Thick curved panel/brim: fn(u,v) -> point, with u/v in 0..1. Normal follows du x dv."""
    us = [i / nu for i in range(nu if closed_u else nu + 1)]
    vs = [j / nv for j in range(nv if closed_v else nv + 1)]
    NU = len(us); NV = len(vs)
    P = [Vector(fn(us[i], vs[j])) for j in range(NV) for i in range(NU)]
    def idx(i, j): return j * NU + i
    F = []
    seg_u = nu if closed_u else nu
    seg_v = nv if closed_v else nv
    for j in range(seg_v):
        j1 = (j + 1) % NV if closed_v else j + 1
        for i in range(seg_u):
            i1 = (i + 1) % NU if closed_u else i + 1
            F.append([idx(i, j), idx(i1, j), idx(i1, j1), idx(i, j1)])
    N = smooth_normals(P, F)
    I = [P[k] - N[k] * thick for k in range(len(P))]
    geo.add(P, F, normals=N)
    geo.add(I, [list(reversed(f)) for f in F], normals=[-n for n in N])
    # boundary rim: directed edges without reverse
    edge_set = set()
    for f in F:
        for k in range(len(f)):
            edge_set.add((f[k], f[(k + 1) % len(f)]))
    bnd = [(a, b) for (a, b) in edge_set if (b, a) not in edge_set]
    if bnd and thick > 1e-6:
        bverts = []; bmap = {}; bfaces = []
        def bv(idx_o, outer=True):
            key = (idx_o, outer)
            if key not in bmap:
                bmap[key] = len(bverts)
                bverts.append(P[idx_o] if outer else I[idx_o])
            return bmap[key]
        for a, b in bnd:
            bfaces.append([bv(a, True), bv(a, False), bv(b, False), bv(b, True)])
        geo.add(bverts, bfaces)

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
        clothes=[('clothes/male_elegantsuit01/male_elegantsuit01.mhclo', 'suit', dict(waist=1.02, whole='suit'))],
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

# ---------------- source maps (MakeHuman system assets, CC0; hoodie: Elvaerwyn, CC-BY) ----------------
SKIN_TEX = {
    'mallcop': 'middleage_caucasian_male/middleage_lightskinned_male_diffuse.png', 'nightshift': 'young_african_male/young_darkskinned_male_diffuse.png',
    'ranger': 'middleage_asian_male/middleage_lightskinned_male_diffuse2.png', 'chef': 'middleage_caucasian_male/middleage_lightskinned_male_diffuse.png',
    'exec': 'young_caucasian_male/young_lightskinned_male_diffuse.png', 'courier': 'young_african_female/young_darkskinned_female_diffuse.png',
}
def source_maps(rel):
    """diffuse/normal/ao next to an .mhclo, as far as they exist."""
    d = os.path.dirname(os.path.join(D, rel)); out = {}
    for f in sorted(os.listdir(d)):
        if not f.endswith('.png'): continue
        kind = 'ao' if f.endswith('_ao.png') else 'normal' if 'normal' in f else 'diffuse'
        out[kind] = os.path.join(d, f)
    return out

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

ARM_BONES = {'upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'}
LEG_BONES = {'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'}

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

def dom_bone(w):
    if not w: return None
    return max(w.items(), key=lambda kv: kv[1])[0]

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
    o.matrix_basis = RX90 @ RXm90

def mesh_part(name, verts_gl, normals_gl, faces, mat, smooth=True, uvs=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(RX90 @ v) for v in verts_gl], [], [list(f) for f in faces])
    me.validate(clean_customdata=False)
    me.materials.append(mat)
    if uvs:
        lay = me.uv_layers.new(name='UVMap')
        for l in me.loops: lay.data[l.index].uv = uvs[l.vertex_index]
    for p in me.polygons: p.use_smooth = smooth
    me.update()
    if len(me.vertices) == len(normals_gl) and len(normals_gl) > 0:
        me.normals_split_custom_set_from_vertices([tuple(RX90 @ n) for n in normals_gl])
    me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o

# ---------------- textures ----------------
def hair_roots(e, path):
    """Points all over the hair mesh, only where its texture really has hair."""
    img = tx.load(path); h, w = img.shape[:2]; out = []
    for f in e['faces']:
        uv = e['uv_of'][id(f)]; P = [e['verts'][i] for i in f]
        for k in range(1, len(f) - 1):
            n = max(2, int(max((P[k] - P[0]).length, (P[k + 1] - P[0]).length, (P[k + 1] - P[k]).length) / 0.004))
            for i in range(n + 1):
                for j in range(n + 1 - i):
                    a, b = i / n, j / n; c = 1 - a - b; u, v = (uv[0][q] * c + uv[k][q] * a + uv[k + 1][q] * b for q in (0, 1))
                    if img[min(h - 1, int(v % 1 * h)), min(w - 1, int(u % 1 * w)), 3] > 0.5: out.append(P[0] * c + P[k] * a + P[k + 1] * b)
    return out

def bake_textures(key, cfg, parts, hair_e):
    """One atlas per source, UVs of the parts moved into it. Returns material name -> arguments for tx.dress."""
    outdir = os.path.join(OUT, 'textures', key); os.makedirs(outdir, exist_ok=True); seed = 100 * (1 + list(ROLES).index(key)); cols = cfg['cols']
    by_src = {}                                  # source -> [(source, uvs, material, points)]
    for (bone, mname), d in parts.items():
        for f in d.f:
            s = d.src[f[0]]
            if s != 'tile': by_src.setdefault(s, []).append((s, [d.uv[i] for i in f], mname, [d.v[i] for i in f]))
    L = tx.STRIP; atlases = []; out = {}         # atlas, files
    def faces(*names): return [f for n in names for f in by_src.get(n, [])]
    pal = {d.matname: d.rgb for d in parts.values()}
    sk = tx.Atlas(512, {'head': (L, 0.01, 0.60, 0.99), 'arms': (0.63, 0.36, 0.99, 0.99), 'hands': (0.63, 0.01, 0.99, 0.33)}, faces('head', 'arms', 'hands'))
    img = tx.skin(sk, os.path.join(D, 'skins', SKIN_TEX[key]), cols['skin'], cols['hair'], hair_roots(hair_e, source_maps(cfg['hair'])['diffuse']) if hair_e else [], seed)
    atlases.append((sk, dict(tex=tx.save(f'{key}_skin', img, outdir, q=90))))
    ha = tx.Atlas(384, {'hair': (0.01, 0.24, 0.99, 0.99), 'brows': (0.01, 0.01, 0.99, 0.20)}, faces('hair', 'brows'))
    img, al = tx.hair(ha, {'hair': source_maps(cfg['hair'])['diffuse'], 'brows': source_maps(cfg['brows'])['diffuse']}, cols['hair'])
    atlases.append((ha, dict(tex=tx.save(f'{key}_hair', img, outdir, alpha=al), alpha=True)))
    for s, rel, size in [(f'cloth{i}', c[0], 512) for i, c in enumerate(cfg['clothes'])] + [('shoes', cfg['shoes'], 256)]:
        fs = faces(s); at = tx.Atlas(size, {s: (L, 0.01, 0.99, 0.99)}, fs)
        gain = {'pants': 0.66, 'shoes': 0.72}
        tints = {m: (pal[m], gain.get(m.split('_')[-1], 0.82)) for m in at.labels}
        img, nor = tx.cloth(at, s, source_maps(rel), tints, seed + len(atlases), stains=0.28 if key == 'chef' and s == 'cloth0' else 0.0, fade=2.2 if 'hooded' in rel else 1.0)
        atlases.append((at, dict(tex=tx.save(f'{key}_{s}', img, outdir), nor=tx.save(f'{key}_{s}_n', nor, outdir) if nor is not None else None)))
    home = {}                                    # material -> the atlas most of its faces use
    for at, files in atlases:
        for s in at.rects:
            for f in by_src.get(s, []): home.setdefault(f[2], {}).setdefault(id(at), [0, at, files])[0] += 1
    wt, wn = tx.weave(); canvas = dict(tex=tx.save('canvas', wt, outdir), nor=tx.save('canvas_n', wn, outdir), tiled=True, strength=0.6)
    for (bone, mname), d in parts.items():
        if mname in home:
            _, at, files = max(home[mname].values(), key=lambda h: h[0]); out[mname] = files
            # Anything from elsewhere (joint balls) goes to the plain strip.
            d.uv = [at.map(s, t) if s in at.rects else (0.005 + (t[0] % 1.0) * 0.02, 0.5 + (t[1] % 1.0) * 0.1) for s, t in zip(d.src, d.uv)]
        elif not mname.startswith(('k_eye', 'k_metal', 'k_gold')): out[mname] = canvas
    for at, _ in atlases: print('atlas', key, at.size, {s: [round(x, 2) for x in b] for s, b in at.box.items()}, at.labels, flush=True)
    return out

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
    # More triangles on visible clothes/skin, fewer on tiny hidden bits.
    def target_for(tag, opts, o):
        if tag == 'body':
            return {'nightshift': 2700, 'chef': 2700, 'exec': 2700, 'courier': 2650}.get(key, 2800)
        if tag == 'shoes': return 900
        if tag == 'hair':
            return {'mallcop': 1100, 'nightshift': 1100, 'ranger': 1000, 'chef': 1000, 'exec': 1000, 'courier': 950}[key]
        if tag == 'brows': return 320
        if tag == 'outfit':
            if opts.get('top_only'): return 2400
            return {'mallcop': 3400, 'ranger': 3050, 'chef': 3150, 'courier': 3250}.get(key, 3600)
        if tag == 'pants_only':
            return 2200
        if tag == 'suit': return 2900
        return 2400
    for obj, tag, opts in objs:
        if obj.data.shape_keys:
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
        tc = tri_count(obj)
        tgt = target_for(tag, opts, obj)
        if tc > tgt:
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            md = obj.modifiers.new('Dec', 'DECIMATE'); md.ratio = max(0.05, tgt / float(tc)); md.use_collapse_triangulate = True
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

    # ---- global normalize (height 1.80, feet on 0, pelvis centred) & joints ----
    raw = {}
    all_y = []
    for obj, tag, opts in objs:
        mw = obj.matrix_world
        vs = [to_gltf(mw @ v.co) for v in obj.data.vertices]
        raw[obj.name] = vs
        all_y += [v.y for v in vs]
    minY = min(all_y); maxY = max(all_y); s = 1.80 / (maxY - minY)
    pelvis = to_gltf(arm.matrix_world @ arm.pose.bones['pelvis'].head) * s
    def norm_pt(g):
        return Vector((g.x * s, (g.y - minY) * s, g.z * s - pelvis.z))
    def joint(name):
        p = arm.matrix_world @ arm.pose.bones[name].head
        return norm_pt(to_gltf(p))
    J = {n: joint(n) for n in ('upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r',
                               'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'pelvis', 'head', 'neck_01')}
    print('joints', {k: tuple(round(x, 3) for x in v) for k, v in J.items()}, flush=True)

    # ---- continuous proportions warp onto the master rig joints ----
    # Applied per vertex from its skin weights so adjacent faces never crack at part boundaries.
    arm_side = {}
    for sd in ('_l', '_r'):
        sh_old = J['upperarm' + sd].y; el_old = J['lowerarm' + sd].y; wr_old = J['hand' + sd].y
        sh_m = REST['upperArm' + sd].y; el_m = REST['forearm' + sd].y; wr_m = REST['hand' + sd].y
        su = (sh_m - el_m) / ((sh_old - el_old) or 1e-4)
        sf = (wr_m - el_m) / ((wr_old - el_old) or 1e-4)
        arm_side[sd] = dict(sh_old=sh_old, el_old=el_old, wr_old=wr_old, el_m=el_m, wr_m=wr_m, su=su, sf=sf,
                            dx=REST['upperArm' + sd].x - J['upperarm' + sd].x,
                            dz=0.0 - J['upperarm' + sd].z)
    leg_side = {}
    for sd in ('_l', '_r'):
        hip_old = J['thigh' + sd].y; kn_old = J['calf' + sd].y; an_old = J['foot' + sd].y
        hip_m = REST['thigh' + sd].y; kn_m = REST['shin' + sd].y; an_m = REST['foot' + sd].y
        sl_hip = (kn_m - hip_m) / ((kn_old - hip_old) or 1e-4)
        sl_shin = (an_m - kn_m) / ((an_old - kn_old) or 1e-4)
        sl_foot = an_m / (an_old or 1e-4)
        leg_side[sd] = dict(hip_old=hip_old, kn_old=kn_old, an_old=an_old, hip_m=hip_m, kn_m=kn_m, an_m=an_m,
                            sl_hip=sl_hip, sl_shin=sl_shin, sl_foot=sl_foot,
                            dx=REST['thigh' + sd].x - J['thigh' + sd].x,
                            dz=0.0 - J['thigh' + sd].z)
    def warp_point(p, w):
        x, y, z = p; dx = dy = dz = 0.0
        for sd in ('_l', '_r'):
            wa = w.get('upperArm' + sd, 0.0) + w.get('forearm' + sd, 0.0) + w.get('hand' + sd, 0.0)
            if wa > 1e-5:
                A = arm_side[sd]
                if y >= A['el_old']:
                    ya = A['el_m'] + (y - A['el_old']) * A['su']
                else:
                    ya = A['el_m'] + (y - A['el_old']) * A['sf']
                wa = min(1.0, wa)
                dy += wa * (ya - y)
            wl = w.get('thigh' + sd, 0.0) + w.get('shin' + sd, 0.0) + w.get('foot' + sd, 0.0)
            if wl > 1e-5:
                L = leg_side[sd]
                if y <= L['an_old']:
                    yl = y * L['sl_foot']
                elif y <= L['kn_old']:
                    yl = L['an_m'] + (y - L['an_old']) * L['sl_shin']
                else:
                    yl = L['hip_m'] + (y - L['hip_old']) * L['sl_hip']
                wl = min(1.0, wl)
                dy += wl * (yl - y)
        return Vector((x + dx, y + dy, z + dz))
    for obj, tag, opts in objs:
        mw = obj.matrix_world; mwi = mw.inverted()
        ws = vertex_bones(obj)
        n = len(obj.data.vertices)
        if len(ws) < n: ws = ws + [{}] * (n - len(ws))
        for vi, v in enumerate(obj.data.vertices):
            g = norm_pt(raw[obj.name][vi])
            wp = warp_point(g, ws[vi])
            v.co = mwi @ (RX90 @ wp)
        obj.data.update()

    # ---- estimates needed before clipping: eye line, head top, hat line ----
    def obj_norm_verts(e):
        mw = e['obj'].matrix_world
        return [to_gltf(mw @ v.co) for v in e['obj'].data.vertices]
    eyes_obj = next(o for o, t, _ in objs if t == 'eyes')
    body_obj = next(o for o, t, _ in objs if t == 'body')
    eyes_vs = obj_norm_verts({'obj': eyes_obj})
    body_vs0 = obj_norm_verts({'obj': body_obj})
    eye_y = sum(v.y for v in eyes_vs) / max(1, len(eyes_vs))
    head_vs0 = [v for v in body_vs0 if v.y > 1.50 and abs(v.x) < 0.20]
    top_y = max((v.y for v in head_vs0), default=1.80)
    acc_set = set(cfg.get('acc', []))
    has_hat = bool(acc_set & {'cap', 'ranger hat', 'toque'})
    band_bottom = eye_y + 0.043
    hair_cut = band_bottom + 0.012 if has_hat else None
    print('head metrics eye_y', round(eye_y, 3), 'top_y', round(top_y, 3), 'band_bottom', round(band_bottom, 3), flush=True)

    # ---- clean cuts: hair clip above hat line, horizontal joint planes, crotch centre ----
    CUT_Y = [1.575, 1.50, 1.265, 1.035, 0.945, 1.157, 0.887, 0.506, 0.115]
    for obj, tag, opts in objs:
        # hair above hat line (clean hidden cut under the hat)
        if tag == 'hair' and hair_cut is not None:
            bm = bmesh.new(); bm.from_mesh(obj.data)
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(0, 0, hair_cut), plane_no=(0, 0, 1),
                                   clear_inner=False, clear_outer=True)
            bm.to_mesh(obj.data); bm.free(); obj.data.update()
        cuts = list(CUT_Y)
        if tag == 'body':
            cuts.append(1.30)
        if tag in ('outfit', 'pants_only', 'suit'):
            cuts.append(0.895)
        for zc in cuts:
            bm = bmesh.new(); bm.from_mesh(obj.data)
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(0, 0, zc), plane_no=(0, 0, 1),
                                   clear_inner=False, clear_outer=False)
            bm.to_mesh(obj.data); bm.free(); obj.data.update()

    # clean edges of the centre crotch strip below the hip line
    for obj, tag, opts in objs:
        if tag not in ('outfit', 'suit', 'pants_only'): continue
        for xc in (-0.014, 0.014):
            bm = bmesh.new(); bm.from_mesh(obj.data)
            faces = [f for f in bm.faces if min(v.co.z for v in f.verts) > 0.8945 and max(v.co.z for v in f.verts) < 0.9455]
            if faces:
                geom = set()
                for f in faces:
                    geom.add(f); geom.update(f.edges); geom.update(f.verts)
                bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-5, plane_co=(xc, 0, 0), plane_no=(1, 0, 0),
                                       clear_inner=False, clear_outer=False)
            bm.to_mesh(obj.data); bm.free(); obj.data.update()

    # ---- gather meshes in normalized posed rest pose with robust smooth source normals ----
    evaluated = []
    for obj, tag, opts in objs:
        mesh = obj.data; mesh.update()
        mw = obj.matrix_world
        verts = [to_gltf(mw @ v.co) for v in mesh.vertices]
        faces = [list(p.vertices) for p in mesh.polygons]
        uvl = mesh.uv_layers.active
        uv_of = {id(f): [tuple(uvl.data[li].uv) for li in p.loop_indices] for f, p in zip(faces, mesh.polygons)} if uvl else {}
        # Area-weighted smooth normals from face winding (robust to sliver faces in MPFB clothes)
        fnorm = []; farea = []
        for f in faces:
            n = Vector((0.0, 0.0, 0.0))
            for k in range(len(f)):
                a = verts[f[k]]; b = verts[f[(k + 1) % len(f)]]
                n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y)
            ar = n.length * 0.5
            if ar > 1e-12:
                fnorm.append(n.normalized())
            else:
                fnorm.append(Vector((0.0, 1.0, 0.0)))
            farea.append(ar)
        vn = [Vector((0.0, 0.0, 0.0)) for _ in verts]
        for fi, f in enumerate(faces):
            if farea[fi] <= 1e-12: continue
            for i in f:
                vn[i] += fnorm[fi] * farea[fi]
        normals = []
        for n in vn:
            if n.length < 1e-12: normals.append(Vector((0.0, 1.0, 0.0)))
            else: normals.append(n.normalized())
        w = vertex_bones(obj)
        if len(w) != len(verts):
            w = (w + [{}] * len(verts))[:len(verts)]
        evaluated.append({'obj': obj, 'tag': tag, 'opts': opts, 'verts': verts, 'normals': normals,
                          'faces': faces, 'weights': w, 'name': obj.name, 'uv_of': uv_of,
                          'src': tag if tag not in ('outfit', 'pants_only', 'suit') else f'cloth{sum(x["src"].startswith("cloth") for x in evaluated)}'})
    body_e = next(e for e in evaluated if e['tag'] == 'body')
    eyes_e = next(e for e in evaluated if e['tag'] == 'eyes')
    hair_e = next((e for e in evaluated if e['tag'] == 'hair'), None)
    eye_y = sum(v.y for v in eyes_e['verts']) / max(1, len(eyes_e['verts']))
    headpts = [v for v in body_e['verts'] if v.y > 1.55 and abs(v.x) < 0.20]
    hx0, hx1, hz0, hz1 = min(v.x for v in headpts), max(v.x for v in headpts), min(v.z for v in headpts), max(v.z for v in headpts)
    top_y = max(v.y for v in headpts)
    head_cx = (hx0 + hx1) / 2; head_cz = (hz0 + hz1) / 2

    # local limb axis centres for smooth radial insets of overlap copies
    def limb_center(y, tol, bases, side):
        pts = []
        for e in evaluated:
            if e['tag'] not in ('outfit', 'pants_only', 'suit'): continue
            for i, v in enumerate(e['verts']):
                if abs(v.y - y) > tol: continue
                dom = dom_bone(e['weights'][i]) or ''
                if any(dom == b + side for b in bases): pts.append(v)
        if len(pts) < 4: return (0.19 if side == '_l' else -0.19, 0.02)
        xs = [v.x for v in pts]; zs = [v.z for v in pts]
        return (0.5 * (min(xs) + max(xs)), 0.5 * (min(zs) + max(zs)))
    COPY_C = {}
    for sd in ('_l', '_r'):
        COPY_C['shoulder' + sd] = limb_center(1.42, 0.075, ['clavicle', 'upperArm'], sd)
        COPY_C['elbow' + sd] = limb_center(1.145, 0.055, ['upperArm', 'forearm', 'hand'], sd)
        COPY_C['wrist' + sd] = limb_center(0.90, 0.045, ['forearm', 'hand'], sd)

    # ---------------- cut constants & bone classification ----------------
    NECK_CUT = 1.50; HEAD_CUT = 1.575; SPINE2_CUT = 1.265; WAIST_CUT = 1.035; HIP_CUT = 0.945
    ELBOW_CUT = 1.157; WRIST_CUT = 0.887; KNEE_CUT = 0.506; ANKLE_CUT = 0.115
    NECK_PLUG = 0.050; CROTCH_HALF = 0.014; CROTCH_TOP = 0.895

    def side_of(x): return '_l' if x >= 0 else '_r'
    def arm_bone_y(y, side):
        if y >= ELBOW_CUT: return 'upperArm' + side
        if y >= WRIST_CUT: return 'forearm' + side
        return 'hand' + side
    def leg_bone_y(y, side):
        if y >= KNEE_CUT: return 'thigh' + side
        if y >= ANKLE_CUT: return 'shin' + side
        return 'foot' + side
    def torso_cloth_bone(c):
        x, y, z = c
        if y >= SPINE2_CUT: return 'spine_02'
        if y >= WAIST_CUT: return 'spine_01'
        return 'hips'

    def face_dom(e, f):
        wsum = {}
        ws = e['weights']
        for i in f:
            for b, w in (ws[i].items() if i < len(ws) else ()):
                wsum[b] = wsum.get(b, 0.0) + w
        return max(wsum.items(), key=lambda kv: kv[1])[0] if wsum else None

    def cloth_bone(c, dom):
        x, y, z = c; side = side_of(x)
        if dom is None: dom = fallback_bone(c)
        if dom in ARM_BONES:
            return arm_bone_y(y, dom[-2:])
        if y >= SPINE2_CUT: return 'spine_02'
        if y >= WAIST_CUT: return 'spine_01'
        if y >= HIP_CUT: return 'hips'
        if y > CROTCH_TOP and abs(x) < CROTCH_HALF: return 'hips'
        if y <= CROTCH_TOP and dom in LEG_BONES:
            return leg_bone_y(y, dom[-2:])
        return leg_bone_y(y, side)

    def head_measure(y0, y1, extra=()):
        pts = [v for v in body_e['verts'] if y0 <= v.y <= y1 and abs(v.x) < 0.20 and v.z > -0.20]
        for e in extra:
            if e: pts += [v for v in e['verts'] if y0 <= v.y <= y1 and abs(v.x) < 0.20]
        if not pts: return head_cx - 0.09, head_cx + 0.09, head_cz - 0.10, head_cz + 0.10
        return min(v.x for v in pts), max(v.x for v in pts), min(v.z for v in pts), max(v.z for v in pts)

    # ---------------- geometry adjustment + material classification ----------------
    class Part:
        def __init__(self, matname, rgb, rough, metal):
            self.matname = matname; self.rgb = rgb; self.rough = rough; self.metal = metal
            self.v = []; self.n = []; self.f = []; self.uv = []; self.src = []; self.lookup = {}
        def add_face(self, pts, nors, uvs, src):
            ids = []
            for p, n, t in zip(pts, nors, uvs):
                key = (round(p.x, 5), round(p.y, 5), round(p.z, 5), round(n.x, 4), round(n.y, 4), round(n.z, 4), round(t[0], 4), round(t[1], 4), src)
                j = self.lookup.get(key)
                if j is None:
                    j = len(self.v); self.lookup[key] = j
                    self.v.append(p.copy()); self.n.append(n.copy()); self.uv.append(t); self.src.append(src)
                ids.append(j)
            if len(set(ids)) >= 3:
                self.f.append(ids)
    parts = {}
    def part(bone, spec):
        mn, rgb, rough, metal = spec
        k = (bone, mn)
        if k not in parts:
            parts[k] = Part(mn, rgb, rough, metal)
        return parts[k]

    def col(name):
        if name == 'white2': name = 'white'
        if name == 'white': return cols.get('white', (0.80, 0.80, 0.78))
        if name == 'belt': return cols.get('belt', (0.04, 0.04, 0.045))
        if name == 'apron': return cols.get('apron', cols['pants'])
        if name == 'necker': return cols.get('necker', cols['shirt'])
        if name == 'tie': return cols.get('tie', cols['shirt'])
        if name == 'brim': return cols.get('brim', cols['shoes'])
        if name == 'inner': return cols.get('inner', cols['pants'])
        if name in cols: return cols[name]
        return (0.5, 0.5, 0.5)
    def mat_spec(kind, ident):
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
        if kind == 'red': return ('k_red', (0.45, 0.07, 0.07), 0.7, 0.0)
        return (f'{ident}_{kind}', col(kind), 0.8, 0.0)

    def emit_entries(e, entries):
        # entries: list of (face, spec, bone, overlap_tag)
        vadj = {}
        for f, spec, bone, ov in entries:
            for i in f:
                vadj.setdefault(i, set()).add(bone)
        for f, spec, bone, overlap_tag in entries:
            corners = [(i, e['verts'][i], e['normals'][i], t) for i, t in zip(f, e['uv_of'].get(id(f)) or [(0.0, 0.0)] * len(f))]
            pts = [c[1] for c in corners]; nors = [c[2] for c in corners]
            gn = Vector((0.0, 0.0, 0.0))
            for k in range(len(pts)):
                a = pts[k]; b = pts[(k + 1) % len(pts)]
                gn.x += (a.y - b.y) * (a.z + b.z); gn.y += (a.z - b.z) * (a.x + b.x); gn.z += (a.x - b.x) * (a.y + b.y)
            if gn.length < 2e-7:
                continue
            if gn.dot(sum(nors, Vector())) < 0.0:
                corners = list(reversed(corners))
                pts = [c[1] for c in corners]; nors = [c[2] for c in corners]
            cen0 = sum(pts, Vector()) / len(pts)
            if overlap_tag == 'clothes' and bone in ('spine_02', 'upperArm_l', 'upperArm_r') and 1.25 < cen0.y < 1.44 and 0.07 < abs(cen0.x) < 0.21 and abs(cen0.z) < 0.10:
                rr = math.hypot(cen0.x, cen0.z) or 1.0
                if (gn.x * cen0.x + gn.z * cen0.z) / rr < 0.0:
                    continue  # inward-facing armpit socket wall; the shoulder ball fills behind it
            src = e['src']
            if src == 'body':                    # by island of the MakeHuman skin layout: face at the right, hands along the bottom
                u = sum(c[3][0] for c in corners) / len(corners); v = sum(c[3][1] for c in corners) / len(corners)
                src = 'hands' if v < 0.155 else 'head' if u > 0.64 and v < 0.84 else 'arms'
            part(bone, spec).add_face(pts, nors, [c[3] for c in corners], src)
            if overlap_tag is None:
                continue
            cen = sum(pts, Vector()) / len(pts)
            copies = []
            if bone == 'spine_01' and cen.y < 1.085:
                copies.append(('hips', 0.003, False, 1.085, (0.0, 0.0)))
            if bone == 'spine_02' and cen.y < 1.315:
                copies.append(('spine_01', 0.003, False, 1.315, (0.0, 0.0)))
            if bone == 'neck' and cen.y < 1.538:
                copies.append(('spine_02', 0.003, False, 1.538, (head_cx, head_cz)))
            if bone == 'head' and overlap_tag == 'body' and cen.y < 1.623:
                copies.append(('neck', 0.003, False, 1.623, (head_cx, head_cz)))
            if bone in ('upperArm_l', 'upperArm_r') and cen.y > 1.25 and overlap_tag in ('clothes', 'body'):
                copies.append(('spine_02', 0.0035, True, 1.25, COPY_C['shoulder' + bone[-2:]]))
            if key == 'courier' and bone in ('forearm_l', 'forearm_r') and cen.y > 1.06:
                copies.append(('upperArm' + bone[-2:], 0.002, True, 1.06, COPY_C['elbow' + bone[-2:]]))
            if key == 'courier' and bone in ('hand_l', 'hand_r') and cen.y > 0.82:
                copies.append(('forearm' + bone[-2:], 0.002, True, 0.82, COPY_C['wrist' + bone[-2:]]))
            def clip_corners(cs, keep_ge, lim):
                out = []
                m = len(cs)
                for k in range(m):
                    a = cs[k]; b = cs[(k + 1) % m]
                    ay = a[1].y; by = b[1].y
                    ain = (ay >= lim - 1e-6) if keep_ge else (ay <= lim + 1e-6)
                    bin_ = (by >= lim - 1e-6) if keep_ge else (by <= lim + 1e-6)
                    if ain: out.append(a)
                    if ain != bin_:
                        den = by - ay
                        t = 0.5 if abs(den) < 1e-9 else (lim - ay) / den
                        t = max(0.0, min(1.0, t))
                        p = a[1].lerp(b[1], t)
                        nn = (a[2].lerp(b[2], t))
                        if nn.length < 1e-9: nn = a[2]
                        else: nn = nn.normalized()
                        out.append((-1, p, nn, tuple(a[3][k_] + (b[3][k_] - a[3][k_]) * t for k_ in (0, 1))))
                return out
            for pb, delta, keep_ge, lim, ctr in copies:
                cs = clip_corners(corners, keep_ge, lim)
                if len(cs) < 3: continue
                cp = []
                for i, p, n, _ in cs:
                    d = 0.0 if (i >= 0 and pb in vadj.get(i, ())) else delta
                    if d > 0.0:
                        dx_ = p.x - ctr[0]; dz_ = p.z - ctr[1]
                        rr = math.hypot(dx_, dz_)
                        if rr > 1e-4:
                            k = max(0.0, 1.0 - d / rr)
                            p = Vector((ctr[0] + dx_ * k, p.y, ctr[1] + dz_ * k))
                    if bone == 'head':
                        # Inside the head it is only a plug as wide as the neck: a second mouth came out when the head turned.
                        rr = math.hypot(p.x - ctr[0], p.z - ctr[1])
                        if rr > NECK_PLUG and (p.y > HEAD_CUT + 0.004 or p.z > head_cz + 0.035): k = NECK_PLUG / rr; p = Vector((ctr[0] + (p.x - ctr[0]) * k, p.y, ctr[1] + (p.z - ctr[1]) * k))
                    cp.append(p)
                ncs = [c[2] for c in cs]
                part(pb, spec).add_face(cp, ncs, [c[3] for c in cs], src)

    def emit_geo(geo, default_bone, kind, bone_fn=None):
        spec = mat_spec(kind, key)
        for f in geo.f:
            pts = [geo.v[i] for i in f]; nors = [geo.n[i] for i in f]
            if bone_fn is None:
                bone = default_bone
            else:
                cen = sum(pts, Vector()) / len(pts)
                bone = bone_fn(cen)
            # Flat projection along the main axis, four repeats of the canvas per metre.
            fn = sum(nors, Vector()); ax = max(range(3), key=lambda k: abs(fn[k])); a, b = ((2, 1), (0, 2), (0, 1))[ax]
            part(bone, spec).add_face(pts, nors, [(p[a] * 4.0, p[b] * 4.0) for p in pts], 'tile')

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

    # ---- classify & emit each source mesh ----
    for e in evaluated:
        verts = e['verts']; normals = e['normals']; faces = e['faces']; tag = e['tag']; opts = e['opts']
        entries = []
        if tag == 'eyes':
            # Dark iris as before, and the white around it as a part of its own (the game reads one colour per part).
            spec = mat_spec('eye', key); white = ('k_eye_white', (0.42, 0.385, 0.35), 0.3, 0.0)
            for f in faces:
                t = e['uv_of'][id(f)]; u = sum(x[0] for x in t) / len(t); v = sum(x[1] for x in t) / len(t)
                iris = min(math.hypot(u - 0.70, v - 0.71), math.hypot(u - 0.29, v - 0.30)) < 0.125
                entries.append((f, spec if iris else white, 'head', None))
            emit_entries(e, entries)
            continue
        if tag in ('hair', 'brows'):
            spec = mat_spec('hair', key)
            for f in faces:
                if tag == 'hair' and has_hat:
                    cen = sum((verts[i] for i in f), Vector()) / len(f)
                    if cen.z > 0.012 and (cen.y > band_bottom - 0.018 or cen.y > eye_y - 0.022):
                        continue
                entries.append((f, spec, 'head', None))
            emit_entries(e, entries)
            continue
        if tag == 'body':
            spec = mat_spec('skin', key)
            short_sleeve = (key == 'courier')
            for f in faces:
                cen = sum((verts[i] for i in f), Vector()) / len(f)
                x, y, z = cen
                torso_skin = (y >= NECK_CUT and (abs(x) < 0.10 or y > 1.55)) or (y >= 1.30 and abs(x) < 0.095 and z > 0.0)
                arm_skin = abs(x) > 0.105 and y > 0.30 and (y < 1.30 if short_sleeve else y < WAIST_CUT)
                if not (torso_skin or arm_skin):
                    continue
                if y >= HEAD_CUT or (y > 1.535 and z > head_cz + 0.035): bone = 'head'   # the chin hangs below the cut
                elif y >= NECK_CUT: bone = 'neck'
                elif arm_skin and abs(x) > 0.105 and y < (1.30 if short_sleeve else WAIST_CUT):
                    bone = arm_bone_y(y, side_of(x))
                elif y >= SPINE2_CUT: bone = 'spine_02'
                elif y >= WAIST_CUT: bone = 'spine_01'
                else: bone = 'hips'
                entries.append((f, spec, bone, 'body'))
            emit_entries(e, entries)
            continue
        if tag == 'shoes':
            spec = mat_spec('shoes', key)
            for f in faces:
                cen = sum((verts[i] for i in f), Vector()) / len(f)
                if cen.y > ANKLE_CUT: continue
                sd = side_of(cen.x)
                entries.append((f, spec, 'foot' + sd, 'clothes'))
            emit_entries(e, entries)
            continue

        # clothes: component analysis
        comps = components(verts, faces)
        comp_info = []
        for ci in comps:
            ys = [verts[i].y for fi in ci for i in faces[fi]]
            xs = [verts[i].x for fi in ci for i in faces[fi]]
            comp_info.append([min(ys), max(ys), min(xs), max(xs), len(ci)])
        for ck, ci in enumerate(comps):
            mnY, mxY, mnX, mxX, nf = comp_info[ck]
            if tag == 'pants_only':
                if mnY > 0.32 and mxY > 1.25: continue
                if mxY < 0.32: continue
                sem = 'pants'
            elif tag == 'outfit' and opts.get('top_only'):
                if mxY < 0.5: continue
                sem = 'top'
            elif tag == 'suit':
                sem = 'suit'
            elif mxY < 0.34:
                sem = 'shoes'
            elif mnY < 0.34 and mxY > 1.20:
                sem = opts.get('whole', 'split')
            elif mnY < 0.85 and mxY <= 1.10:
                sem = 'pants'
            elif mnY >= 0.75:
                sem = 'top'
                if nf < 450 and mxY < 1.45 and mnY > 1.15: sem = 'inner'
            else:
                sem = 'top'
            for fi in ci:
                f = faces[fi]
                cen = sum((verts[i] for i in f), Vector()) / len(f)
                dom = face_dom(e, f)
                bone = cloth_bone(cen, dom)
                kind = 'shirt'
                if sem == 'pants':
                    kind = 'pants'
                elif sem == 'shoes':
                    kind = 'shoes'
                elif sem == 'inner':
                    kind = 'inner'
                elif sem in ('split', 'suit'):
                    if bone.startswith(('hips', 'thigh', 'shin', 'foot')):
                        kind = 'pants'
                    else:
                        kind = 'shirt'
                elif sem in ('top', 'top_only'):
                    kind = 'shirt'
                else:
                    kind = 'shirt'
                spec = mat_spec(kind, key)
                entries.append((f, spec, bone, 'clothes'))
        emit_entries(e, entries)

    # ---------------- procedural role accessories ----------------
    outfit_verts = []
    for e in evaluated:
        if e['tag'] in ('outfit', 'suit', 'pants_only', 'shoes'):
            if e['tag'] != 'shoes':
                outfit_verts += e['verts']
    def front_z(x, y, dx=0.035, dy=0.03, default=0.12, verts=None):
        vs = verts if verts is not None else outfit_verts
        best = None
        for v in vs:
            if abs(v.y - y) <= dy and abs(v.x - x) <= dx:
                if best is None or v.z > best: best = v.z
        if best is None:
            best2 = None
            for v in vs:
                if abs(v.y - y) <= dy * 2.2 and abs(v.x - x) <= dx * 1.8:
                    if best2 is None or v.z > best2: best2 = v.z
            best = best2
        return best if best is not None else default

    def head_ellipse(y0, y1, extra=()):
        x0, x1, z0, z1 = head_measure(y0, y1, extra)
        return (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2

    def torso_ellipse(y, tol=0.035):
        pts = [v for v in outfit_verts if abs(v.y - y) < tol and abs(v.x) < 0.26]
        if not pts: return 0.0, 0.0, 0.17, 0.11
        xs = [v.x for v in pts]; zs = [v.z for v in pts]
        cx = (min(xs) + max(xs)) / 2; cz = (min(zs) + max(zs)) / 2
        return cx, cz, (max(xs) - min(xs)) / 2, (max(zs) - min(zs)) / 2

    # ---------- joint balls: hidden inside the clothes at rest, fill gaps when limbs bend ----------
    cloth_pv = []
    skin_pv = []
    for e in evaluated:
        if e['tag'] in ('outfit', 'pants_only', 'suit', 'shoes'):
            for i, v in enumerate(e['verts']):
                cloth_pv.append((v, dom_bone(e['weights'][i]) or ''))
        elif e['tag'] == 'body':
            for i, v in enumerate(e['verts']):
                skin_pv.append((v, dom_bone(e['weights'][i]) or ''))
    def limb_verts(pv, bases, side, xside=False):
        sg = 1.0 if side == '_l' else -1.0
        out = []
        for v, dom in pv:
            ok = False
            for b in bases:
                if dom == b or dom == b + side:
                    ok = True; break
            if not ok: continue
            if xside and (v.x * sg < -0.005): continue
            out.append(v)
        return out
    def fit_ball(pivot, base_r, kind, bone, verts, margin=1.14, seg=14, rings=8):
        slice_pts = [v for v in verts if abs(v.y - pivot.y) < base_r[1] * 0.6 and abs(v.x - pivot.x) < base_r[0] * 1.7 + 0.03 and abs(v.z - pivot.z) < base_r[2] * 1.7 + 0.03]
        if len(slice_pts) >= 8:
            xs = [v.x for v in slice_pts]; zs = [v.z for v in slice_pts]
            cx = 0.5 * (min(xs) + max(xs)); cz = 0.5 * (min(zs) + max(zs))
            hx = 0.5 * (max(xs) - min(xs)); hz = 0.5 * (max(zs) - min(zs))
            rx = min(base_r[0], hx); rz = min(base_r[2], hz)
        else:
            cx, cz, rx, rz = pivot.x, pivot.z, base_r[0], base_r[2]
        ctr = Vector((cx, pivot.y, cz))
        rbase = (rx, base_r[1], rz)
        near = []
        for v in verts:
            dx = v.x - ctr.x; dy = v.y - ctr.y; dz = v.z - ctr.z
            if abs(dx) < rbase[0] * 1.4 + 0.015 and abs(dy) < rbase[1] * 1.7 + 0.02 and abs(dz) < rbase[2] * 1.4 + 0.015:
                n2 = (dx / rbase[0]) ** 2 + (dy / rbase[1]) ** 2 + (dz / rbase[2]) ** 2
                near.append(n2)
        scale = 0.90
        r = (rbase[0] * scale, rbase[1] * (0.95 if slice_pts else 1.0), rbase[2] * scale)
        g = Geo().ell((ctr.x, ctr.y, ctr.z), r, seg=seg, rings=rings)
        emit_geo(g, bone, kind)
        return r
    for sd in ('_l', '_r'):
        hp = REST['thigh' + sd]
        fit_ball(hp, (0.078, 0.070, 0.095), 'pants', 'hips', limb_verts(cloth_pv, ['hips', 'thigh', 'shin', 'foot'], sd, True))
        kp = REST['shin' + sd]
        fit_ball(kp, (0.066, 0.050, 0.072), 'pants', 'thigh' + sd, limb_verts(cloth_pv, ['thigh', 'shin', 'foot'], sd, True))
        if key != 'courier':
            ep = REST['forearm' + sd]
            fit_ball(ep, (0.054, 0.046, 0.058), 'shirt', 'upperArm' + sd, limb_verts(cloth_pv, ['upperArm', 'forearm', 'hand'], sd))
        sp = Vector((REST['upperArm' + sd].x, REST['upperArm' + sd].y - 0.060, REST['upperArm' + sd].z))
        fit_ball(sp, (0.060, 0.105, 0.080), 'shirt', 'clavicle' + sd, limb_verts(cloth_pv, ['clavicle', 'upperArm'], sd))
        ap = REST['foot' + sd]
        fit_ball(ap, (0.048, 0.044, 0.050), 'pants', 'shin' + sd, limb_verts(cloth_pv, ['thigh', 'shin', 'foot'], sd, True))

    acc = set(cfg.get('acc', []))

    # ---------- hats (shared builder) ----------
    hat_fit_pts = [hair_e] if hair_e else []
    def build_cap(style='cap'):
        bb = band_bottom
        x0, x1, z0, z1 = head_measure(bb - 0.015, bb + 0.030, hat_fit_pts)
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
        rx = (x1 - x0) / 2 + 0.006; rz = (z1 - z0) / 2 + 0.006
        # fitted band / sweatband ring
        g_band = Geo()
        g_band.revolve(cx, cz, rx * 1.02, rz * 1.02,
                       [(1.0, bb), (1.035, bb + 0.006), (1.03, bb + 0.018), (1.0, bb + 0.022)], seg=24)
        emit_geo(g_band, 'head', 'hat')
        # curved crown: fuller front, rounded top, slightly flattened
        H = max(0.058, top_y + 0.010 - bb)
        prof = [(1.0, bb + 0.020), (1.015, bb + 0.020 + H * 0.18), (0.99, bb + 0.020 + H * 0.36),
                (0.92, bb + 0.020 + H * 0.56), (0.80, bb + 0.020 + H * 0.74), (0.60, bb + 0.020 + H * 0.88),
                (0.34, bb + 0.020 + H * 0.97), (0.0, bb + 0.020 + H * 1.01)]
        g_crown = Geo()
        g_crown.revolve(cx, cz, rx, rz, prof, seg=24,
                        radial_fn=lambda a, rf, y: 1.0 + 0.018 * math.cos(a) * smoothstep(bb + 0.02, bb + 0.02 + H * 0.5, y))
        emit_geo(g_crown, 'head', 'hat')
        # top button
        g_btn = Geo().cyl((cx, bb + 0.020 + H * 1.005, cz), (cx, bb + 0.020 + H * 1.005 + 0.010, cz), 0.011, 0.009, seg=10)
        emit_geo(g_btn, 'head', 'hat')
        # curved visor
        A = math.radians(72.0)
        def visor_fn(u, v):
            a = -A + 2 * A * v
            sa = math.sin(a); ca = math.cos(a)
            # elliptical outward normal in xz
            nx = sa / max(rx, 1e-4); nz = ca / max(rz, 1e-4)
            nl = math.hypot(nx, nz) or 1.0
            nx /= nl; nz /= nl
            L = 0.082 * max(0.0, math.cos(a * (math.pi / 2) / A)) ** 0.75
            bx = cx + rx * 1.01 * sa; bz = cz + rz * 1.01 * ca
            t = u
            px = bx + nx * L * t; pz = bz + nz * L * t
            py = bb + 0.010 - 0.007 * t - 0.007 * t * t
            return (px, py, pz)
        g_visor = Geo()
        add_shell(g_visor, visor_fn, 3, 14, 0.007)
        emit_geo(g_visor, 'head', 'brim')

    def build_ranger_hat():
        bb = band_bottom
        x0, x1, z0, z1 = head_measure(bb - 0.015, bb + 0.035, hat_fit_pts)
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
        rx = (x1 - x0) / 2 + 0.008; rz = (z1 - z0) / 2 + 0.008
        # wide curved brim (slight droop front/back, upturned sides)
        def brim_fn(u, v):
            a = 2 * math.pi * v
            drx = 0.105; drz = 0.112
            rxx = rx + drx * u; rzz = rz + drz * u
            y = bb + 0.008 + u * u * (0.002 - 0.013 * math.cos(2 * a)) + 0.002 * u
            return (cx + rxx * math.sin(a), y, cz + rzz * math.cos(a))
        g_brim = Geo()
        add_shell(g_brim, brim_fn, 3, 24, 0.006, closed_v=True)
        emit_geo(g_brim, 'head', 'brim')
        # hat band
        g_band = Geo()
        g_band.revolve(cx, cz, rx * 1.025, rz * 1.025,
                       [(1.0, bb + 0.006), (1.0, bb + 0.032), (0.99, bb + 0.036)], seg=24)
        emit_geo(g_band, 'head', 'brim')
        # crown with campaign pinch and a slight top crease
        H = 0.105
        prof = [(1.0, bb + 0.004), (0.995, bb + 0.004 + H * 0.18), (0.965, bb + 0.004 + H * 0.40),
                (0.91, bb + 0.004 + H * 0.60), (0.80, bb + 0.004 + H * 0.77), (0.62, bb + 0.004 + H * 0.89),
                (0.38, bb + 0.004 + H * 0.965), (0.16, bb + 0.004 + H * 0.995), (0.0, bb + 0.004 + H * 0.975)]
        def crown_fn(a, rf, y):
            t = smoothstep(bb + 0.004, bb + 0.004 + H, y)
            return 1.0 - 0.075 * t * t * (0.5 + 0.5 * math.cos(4 * a))
        g_crown = Geo()
        g_crown.revolve(cx, cz, rx, rz, prof, seg=24, radial_fn=crown_fn)
        emit_geo(g_crown, 'head', 'hat')

    def build_toque():
        bb = band_bottom
        x0, x1, z0, z1 = head_measure(bb - 0.015, bb + 0.035, hat_fit_pts)
        cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
        rx = (x1 - x0) / 2 + 0.007; rz = (z1 - z0) / 2 + 0.007
        band_h = 0.044
        g_band = Geo()
        g_band.revolve(cx, cz, rx, rz, [(1.0, bb), (1.015, bb + band_h * 0.5), (1.0, bb + band_h)], seg=24)
        emit_geo(g_band, 'head', 'hat')
        base = bb + band_h - 0.004
        # puffy pleated crown
        prof = [(1.01, base), (1.08, base + 0.020), (1.15, base + 0.050), (1.175, base + 0.085),
                (1.14, base + 0.115), (1.02, base + 0.140), (0.82, base + 0.158), (0.52, base + 0.168),
                (0.0, base + 0.172)]
        def puff_fn(a, rf, y):
            t = max(0.0, min(1.0, (y - base) / 0.172))
            win = smoothstep(0.0, 0.18, t) * (1.0 - 0.35 * t * t)
            return 1.0 + 0.045 * win * math.cos(11 * a + 0.4) + 0.018 * win * math.sin(5 * a + y * 40.0)
        g_puff = Geo()
        g_puff.revolve(cx, cz, rx, rz, prof, seg=30, radial_fn=puff_fn)
        emit_geo(g_puff, 'head', 'hat')

    if 'cap' in acc:
        build_cap()
    if 'ranger hat' in acc:
        build_ranger_hat()
    if 'toque' in acc:
        build_toque()

    # ---------- shirt + tie panel for the executive ----------
    if key == 'exec':
        suit_vs = [v for e in evaluated if e['tag'] == 'suit' for v in e['verts']]
        def suit_front(x, y):
            return front_z(x, y, dx=0.04, dy=0.025, default=0.12, verts=suit_vs)
        # white shirt V conforming to the chest
        def shirt_fn(u, v):
            y = 1.245 + (1.475 - 1.245) * v
            half = 0.012 + 0.060 * ((y - 1.245) / 0.23) ** 0.85
            x = -half + 2 * half * u
            return (x, y, suit_front(x, y) + 0.006)
        g_shirt = Geo(); add_shell(g_shirt, shirt_fn, 6, 8, 0.003)
        emit_geo(g_shirt, 'spine_02', 'white')
        # tie ribbon
        def tie_fn(u, v):
            y = 1.268 + (1.442 - 1.268) * v
            half = 0.021 - 0.006 * v
            x = -half + 2 * half * u
            return (x, y, suit_front(x, y) + 0.012)
        g_tie = Geo(); add_shell(g_tie, tie_fn, 3, 8, 0.004)
        emit_geo(g_tie, 'spine_02', 'tie')
        # knot
        def knot_fn(u, v):
            y = 1.438 + 0.040 * v
            half = 0.022 - 0.006 * v
            x = -half + 2 * half * u
            return (x, y, suit_front(x, y) + 0.014)
        g_knot = Geo(); add_shell(g_knot, knot_fn, 3, 3, 0.006)
        emit_geo(g_knot, 'spine_02', 'tie')

    # ---------- cap/hat accessories: badge, nametag, shades ----------
    if 'badge' in acc:
        bx0, by0 = 0.072, 1.385
        shirt_e = next((e for e in evaluated if e['tag'] == 'outfit'), None)
        vs = shirt_e['verts'] if shirt_e else outfit_verts
        def badge_fn(u, v):
            x = bx0 + (u - 0.5) * 0.048; y = by0 + (v - 0.5) * 0.062
            return (x, y, front_z(x, y, dx=0.03, dy=0.025, verts=vs) + 0.007)
        g_b = Geo(); add_shell(g_b, badge_fn, 5, 6, 0.004)
        emit_geo(g_b, 'spine_02', 'gold')
        czb = front_z(bx0, by0, dx=0.03, dy=0.025, verts=vs) + 0.010
        g_boss = Geo().cyl((bx0, by0, czb - 0.002), (bx0, by0, czb + 0.005), 0.012, 0.010, seg=12)
        emit_geo(g_boss, 'spine_02', 'gold')
    if 'nametag' in acc:
        nx0, ny0 = 0.078, 1.382
        top_e = next((e for e in evaluated if e['tag'] == 'outfit' and e['opts'].get('top_only')), None)
        vs = top_e['verts'] if top_e else outfit_verts
        zs = [front_z(nx0 + dx_, ny0 + dy_, dx=0.018, dy=0.014, verts=vs)
              for dx_ in (-0.024, 0.0, 0.024) for dy_ in (-0.008, 0.008)]
        zt = max(zs) + 0.006
        def tag_fn(u, v):
            x = nx0 + (u - 0.5) * 0.058; y = ny0 + (v - 0.5) * 0.018
            return (x, y, zt - 0.30 * (x - nx0) ** 2 * 10.0)
        g_n = Geo(); add_shell(g_n, tag_fn, 5, 2, 0.003)
        emit_geo(g_n, 'spine_02', 'white')
    if 'shades' in acc:
        def face_z_at(x, y):
            pts = [v for v in body_e['verts'] if abs(v.y - y) < 0.03 and abs(v.x - x) < 0.035 and v.y > 1.55]
            return max((v.z for v in pts), default=head_cz + 0.08)
        for sx in (-1, 1):
            def lens_fn(u, v, sx=sx):
                x = sx * (0.014 + 0.050 * u)
                y = (eye_y - 0.015) + 0.029 * v
                return (x, y, face_z_at(x, y) + 0.013)
            g_l = Geo(); add_shell(g_l, lens_fn, 5, 3, 0.0035)
            emit_geo(g_l, 'head', 'eye')
            # thin top frame bar
            def bar_fn(u, v, sx=sx):
                x = sx * (0.012 + 0.054 * u)
                y = eye_y + 0.014 + 0.0035 * v
                return (x, y, face_z_at(x, y) + 0.015)
            g_bar = Geo(); add_shell(g_bar, bar_fn, 5, 1, 0.003)
            emit_geo(g_bar, 'head', 'metal')
            # temple arm
            xs = sx * 0.068
            def temple_fn(u, v, sx=sx, xs=xs):
                z0 = face_z_at(xs, eye_y) + 0.010
                z1 = -0.012
                z = z0 + (z1 - z0) * u
                x = xs + sx * 0.014 * u
                y = eye_y + 0.015 + 0.003 * v
                return (x, y, z)
            g_t = Geo(); add_shell(g_t, temple_fn, 3, 1, 0.003)
            emit_geo(g_t, 'head', 'metal')
        # nose bridge
        g_br = Geo()
        def bridge_fn(u, v):
            x = -0.014 + 0.028 * u
            y = eye_y + 0.013 + 0.006 * v
            return (x, y, face_z_at(x, y) + 0.015)
        add_shell(g_br, bridge_fn, 3, 1, 0.003)
        emit_geo(g_br, 'head', 'metal')

    # ---------- chef apron, buttons, neckerchief ----------
    if 'apron' in acc:
        out_e = next((e for e in evaluated if e['tag'] == 'outfit'), None)
        fits = []
        if out_e:
            armv = []
            for i, v in enumerate(out_e['verts']):
                w = out_e['weights'][i]
                aw = sum(val for b, val in w.items() if b in ARM_BONES or b.startswith('clavicle'))
                armv.append(aw > 0.5)
        rows_y = [0.63, 0.70, 0.78, 0.86, 0.94, 1.00, 1.035, 1.10, 1.18, 1.265, 1.34, 1.42]
        fit = []
        for yy in rows_y:
            if out_e:
                pts = [v for i, v in enumerate(out_e['verts']) if not armv[i] and abs(v.y - yy) < 0.04 and abs(v.x) < 0.25 and v.z > -0.22]
            else:
                pts = []
            if len(pts) >= 6:
                xs = [v.x for v in pts]; zs = [v.z for v in pts]
                cx_ = (min(xs) + max(xs)) / 2; cz_ = (min(zs) + max(zs)) / 2
                rx_ = (max(xs) - min(xs)) / 2 + 0.016; rz_ = (max(zs) - min(zs)) / 2 + 0.016
            else:
                tw, td = 0.17, 0.115
                cx_, cz_, rx_, rz_ = 0.0, 0.0, tw + 0.016, td + 0.016
            fit.append((yy, cx_, cz_, rx_, rz_))
        def fit_at(y):
            if y <= fit[0][0]: return fit[0][1:]
            if y >= fit[-1][0]: return fit[-1][1:]
            for k in range(len(fit) - 1):
                if fit[k][0] <= y <= fit[k + 1][0]:
                    t = (y - fit[k][0]) / max(1e-5, fit[k + 1][0] - fit[k][0])
                    return tuple(fit[k][j] * (1 - t) + fit[k + 1][j] * t for j in range(1, 5))
            return fit[-1][1:]
        def apron_fn(u, v):
            y = 0.63 + (1.42 - 0.63) * v
            cx_, cz_, rx_, rz_ = fit_at(y)
            # wrap angle: narrower bib above the waist, wide skirt below
            Aw = math.radians(26.0 + 10.0 * (1.0 - smoothstep(1.28, 1.40, y)) + 38.0 * (1.0 - smoothstep(1.04, 1.20, y)))
            a = -Aw + 2 * Aw * u
            return (cx_ + rx_ * math.sin(a), y, cz_ + rz_ * math.cos(a))
        ycuts = [(0.63, 1.035, 'hips'), (1.035, 1.265, 'spine_01'), (1.265, 1.42, 'spine_02')]
        def make_grid(y0, y1, nu, nv):
            us = [i / nu for i in range(nu + 1)]
            # y critical rows included
            inner = [y for y in rows_y if y0 + 1e-4 < y < y1 - 1e-4]
            ys = [y0] + inner + [y1]
            return us, ys
        for (y0, y1, bone) in ycuts:
            v0 = (y0 - 0.63) / 0.79; v1 = (y1 - 0.63) / 0.79
            def sub_fn(u, v, v0=v0, v1=v1):
                return apron_fn(u, v0 + (v1 - v0) * v)
            g_ap = Geo()
            nv = 5 if y1 - y0 > 0.2 else 3
            add_shell(g_ap, sub_fn, 9, nv, 0.009)
            emit_geo(g_ap, bone, 'apron')
        # waist tie band around the waist (hides apron/waist boundary)
        _, czw, rxw, rzw = fit_at(1.03)
        rxw += 0.012; rzw += 0.012
        def tieband_fn(u, v):
            a = 2 * math.pi * u
            y = 1.012 + 0.038 * v
            return (rxw * math.sin(a), y, czw + rzw * math.cos(a))
        g_tb = Geo(); add_shell(g_tb, tieband_fn, 18, 2, 0.007, closed_u=True)
        emit_geo(g_tb, 'hips', 'apron')
        # buttons on the chef jacket
        if 'buttons' in acc and out_e:
            vs = out_e['verts']
            for yy in (1.385, 1.315, 1.245):
                for xx in (0.128, -0.128):
                    zf = front_z(xx, yy, dx=0.025, dy=0.025, verts=vs)
                    g_bt = Geo().ell((xx, yy, zf + 0.008), (0.008, 0.008, 0.0035), seg=8, rings=3, y0=-1, y1=1)
                    emit_geo(g_bt, 'spine_02', 'metal')
    if 'neckerchief' in acc:
        neck_pts = [v for v in body_e['verts'] if 1.50 < v.y < 1.56 and abs(v.x) < 0.09]
        if neck_pts:
            xs = [v.x for v in neck_pts]; zs = [v.z for v in neck_pts]
            cx_ = (min(xs) + max(xs)) / 2; cz_ = (min(zs) + max(zs)) / 2
            rx_ = (max(xs) - min(xs)) / 2 + 0.010; rz_ = (max(zs) - min(zs)) / 2 + 0.010
            # neck band seated on the collar
            g_nb = Geo()
            prof = [(0.97, 1.482), (1.0, 1.492), (1.02, 1.505), (1.00, 1.518), (0.94, 1.528)]
            g_nb.revolve(cx_, cz_, rx_, rz_, prof, seg=16)
            emit_geo(g_nb, 'spine_02', 'necker')
            # front knot and triangle drape
            kz = front_z(0.0, 1.49, dx=0.04, dy=0.03, default=cz_ + rz_) + 0.012
            g_k = Geo().ell((0.0, 1.488, kz), (0.026, 0.020, 0.016), seg=10, rings=5)
            emit_geo(g_k, 'spine_02', 'necker')
            y_top = 1.482; y_bot = 1.385
            def drape_fn(u, v):
                y = y_bot + (y_top - y_bot) * v
                half = 0.010 + 0.050 * v
                x = -half + 2 * half * u
                return (x, y, front_z(x, y, dx=0.04, dy=0.03, default=kz) + 0.011)
            g_d = Geo(); add_shell(g_d, drape_fn, 4, 4, 0.006)
            emit_geo(g_d, 'spine_02', 'necker')

    # ---------- ranger backpack ----------
    if 'backpack' in acc:
        ranger_vs = [v for v in outfit_verts if 1.10 < v.y < 1.50 and abs(v.x) < 0.19]
        zback = min((v.z for v in ranger_vs), default=-0.12)
        # main canvas pack
        py = 1.30; pz = zback - 0.062; pdz = 0.075
        g_pk = Geo().superell((0.0, py, pz), (0.142, 0.175, pdz), e1=0.42, e2=0.42, seg=18, rings=7)
        emit_geo(g_pk, 'spine_02', 'hat')
        # top flap
        g_fl = Geo().superell((0.0, 1.465, pz - 0.006), (0.146, 0.052, pdz + 0.006), e1=0.42, e2=0.5, seg=14, rings=5)
        emit_geo(g_fl, 'spine_02', 'brim')
        # front pocket (outer side of pack, away from body)
        g_po = Geo().superell((0.0, 1.225, pz - pdz * 0.86), (0.092, 0.078, 0.030), e1=0.5, e2=0.45, seg=12, rings=5)
        emit_geo(g_po, 'spine_02', 'brim')
        # side pockets
        for sx in (-1, 1):
            g_sp = Geo().superell((sx * 0.135, 1.20, pz), (0.032, 0.072, 0.050), e1=0.5, e2=0.55, seg=10, rings=4)
            emit_geo(g_sp, 'spine_02', 'brim')
        # rolled bedroll on top
        g_roll = Geo().cyl((-0.155, 1.535, pz), (0.155, 1.535, pz), 0.032, 0.032, seg=10)
        emit_geo(g_roll, 'spine_02', 'brim')
        for sx in (-0.11, 0.11):
            g_strapb = Geo().cyl((sx - 0.005, 1.503, pz), (sx + 0.005, 1.567, pz), 0.0355, 0.0355, seg=14, caps=False)
            emit_geo(g_strapb, 'spine_02', 'hat')
        # shoulder straps: front chest strap and over-shoulder bridge back to the pack
        shoulder_ridge_cache = {}
        for sx in (-1, 1):
            xmid = sx * 0.095
            def front_strap_fn(u, v, xmid=xmid, sx=sx):
                y = 1.07 + (1.535 - 1.07) * v
                x = xmid + (u - 0.5) * 0.038 + sx * 0.020 * smoothstep(1.30, 1.07, y)
                return (x, y, front_z(x, y, dx=0.035, dy=0.03, verts=ranger_vs, default=0.12) + 0.008)
            g_fs = Geo(); add_shell(g_fs, front_strap_fn, 3, 10, 0.005)
            emit_geo(g_fs, 'spine_02', 'brim')

    textures = bake_textures(key, cfg, parts, hair_e)

    # ---------------- export skin GLB ----------------
    root = empty(f'skin_{key}')
    anchors = {}
    for bn in ANCHOR_BONES:
        a = empty(bn); plain_child(a, root)
        r = REST[bn]; a.location = (r.x, -r.z, r.y)
        anchors[bn] = a
    tris = 0
    for (bone, mname), d in sorted(parts.items()):
        if not d.v or not d.f: continue
        rest = REST[bone]
        vl = [Vector((v.x - rest.x, v.y - rest.y, v.z - rest.z)) for v in d.v]
        fresh = mname not in bpy.data.materials
        mat = make_color(mname, d.rgb, d.rough, d.metal)
        if fresh and mname in textures: tx.dress(mat, **textures[mname])
        safe = mname.replace(' ', '_')
        if bone == 'head' and ('hat_cloth' in safe or 'brim_leather' in safe):
            oname = f'{key}_shell_hat_head_{safe}'
        else:
            oname = f'{key}_shell_{bone}_{safe}'
        o = mesh_part(oname, vl, d.n, d.f, mat, True, d.uv if mname in textures else None)
        plain_child(o, anchors[bone])
        tris += sum(len(f) - 2 for f in d.f)
    keep = {root}
    stack = [root]
    while stack:
        o = stack.pop()
        for c in o.children: keep.add(c); stack.append(c)
    for o in list(bpy.data.objects):
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    path = os.path.join(OUT, 'skins', f'{key}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_animations=False, export_image_format='AUTO')
    tx.cutout(path)
    print('EXPORT', key, path, 'tris', tris, 'parts', len(parts), flush=True)
    return tris

if __name__ == '__main__':
    keys = ONLY or list(ROLES.keys())
    res = {}
    for k in keys:
        res[k] = build_role(ROLES[k])
    print('DONE', res, flush=True)
