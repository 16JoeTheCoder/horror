# Headless Blender build: master_rig.glb (+21 clips), 3 weapons, manifest.  Run: bvenv/bin/python gen/build.py OUTDIR
import sys, os, math, json, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector as V, Quaternion as Q, Matrix as M
import rigmath as RM
from rigmath import *
import clips as CL

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../client/public/assets/characters')
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 and sys.argv[2] else None
os.makedirs(OUT, exist_ok=True)
RX90 = M.Rotation(math.pi / 2, 4, 'X'); RXm90 = M.Rotation(-math.pi / 2, 4, 'X')

COL = {
    'torso': (0.40, 0.44, 0.50), 'pelvis': (0.28, 0.30, 0.35), 'limb': (0.63, 0.66, 0.71),
    'pad': (0.95, 0.52, 0.10), 'visor': (0.05, 0.09, 0.14), 'hand': (0.50, 0.53, 0.58),
    'foot': (0.20, 0.21, 0.24), 'stump': (0.52, 0.03, 0.05), 'bone': (0.93, 0.89, 0.78),
    'rust': (0.46, 0.20, 0.08), 'gun': (0.15, 0.16, 0.18), 'steel': (0.55, 0.57, 0.60),
    'tape': (0.10, 0.10, 0.11), 'lamp': (1.0, 0.95, 0.75), 'mag': (0.24, 0.22, 0.20),
}
MATS = {}
def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name); m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = (*COL[name], 1)
        bsdf.inputs['Roughness'].default_value = 0.35 if name in ('visor', 'gun', 'steel') else 0.75
        bsdf.inputs['Metallic'].default_value = 0.6 if name in ('gun', 'steel') else 0.0
        if name == 'lamp':
            bsdf.inputs['Emission Color'].default_value = (1, 0.95, 0.75, 1); bsdf.inputs['Emission Strength'].default_value = 2
        MATS[name] = m
    return MATS[name]

# ---------- primitive builders (glTF-local coords) ----------
class MB:
    def __init__(s): s.v, s.f, s.m = [], [], []
    def add_bm(s, bm, mname, xf):
        bm.verts.ensure_lookup_table(); base = len(s.v)
        for v in bm.verts: s.v.append(xf @ v.co)
        for f in bm.faces: s.f.append([base + v.index for v in f.verts]); s.m.append(mname)
        bm.free(); return s
    def box(s, c, size, mname, rot=Q(), bev=0.012):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bev > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bev, segments=1, affect='EDGES')
        return s.add_bm(bm, mname, M.Translation(V(c)) @ rot.to_matrix().to_4x4())
    def tube(s, a, b, ra, rb, mname, sides=8, flat=1.0):
        a, b = V(a), V(b); d = b - a
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=ra, radius2=rb, depth=d.length)
        for v in bm.verts: v.co.y *= flat
        rot = V((0, 0, 1)).rotation_difference(d.normalized())
        return s.add_bm(bm, mname, M.Translation((a + b) / 2) @ rot.to_matrix().to_4x4() @ M.Rotation(math.pi / sides, 4, 'Z'))
    def ell(s, c, r, mname, seg=8, ring=5):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=1.0)
        for v in bm.verts: v.co = V((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2]))
        return s.add_bm(bm, mname, M.Translation(V(c)))
    def tris(s): return sum(len(f) - 2 for f in s.f)

def seg_meshes():
    """per-bone rigid greybox segments, coords relative to bone joint."""
    S = {}
    def mb(b): S.setdefault(b, MB()); return S[b]
    J = lambda b, *p: V(p) - REST[b]
    mb('hips').box(J('hips', 0, 0.925, 0), (0.30, 0.15, 0.19), 'pelvis', bev=0.025)
    mb('spine_01').box(J('spine_01', 0, 1.15, 0.005), (0.265, 0.21, 0.17), 'torso', bev=0.03)
    mb('spine_02').box(J('spine_02', 0, 1.35, 0.01), (0.355, 0.24, 0.21), 'torso', bev=0.035)
    mb('spine_02').box(J('spine_02', 0, 1.355, 0.11), (0.20, 0.10, 0.02), 'pad', bev=0.006)   # chest plate (front marker)
    mb('neck').tube(J('neck', 0, 1.47, 0), J('neck', 0, 1.60, 0.005), 0.052, 0.046, 'limb', 8)
    mb('head').box(J('head', 0, 1.692, 0.012), (0.19, 0.216, 0.215), 'limb', bev=0.035)
    mb('head').box(J('head', 0, 1.705, 0.118), (0.168, 0.048, 0.022), 'visor', bev=0.008)   # visor strip
    mb('head').box(J('head', 0.0, 1.645, 0.112), (0.05, 0.03, 0.02), 'pelvis', bev=0.006)  # jaw marker
    for s in 'lr':
        sx = SIDE[s]
        mb(f'clavicle_{s}').ell(J(f'clavicle_{s}', 0.185 * sx, 1.445, 0), (0.07, 0.065, 0.075), 'torso', 8, 5)
        mb(f'upperArm_{s}').tube(J(f'upperArm_{s}', 0.20 * sx, 1.43, 0), J(f'upperArm_{s}', 0.20 * sx, 1.16, 0), 0.056, 0.046, 'limb', 8)
        mb(f'forearm_{s}').tube(J(f'forearm_{s}', 0.20 * sx, 1.15, 0), J(f'forearm_{s}', 0.20 * sx, 0.885, 0), 0.046, 0.034, 'limb', 8)
        mb(f'forearm_{s}').ell(J(f'forearm_{s}', 0.20 * sx, 1.14, -0.035), (0.04, 0.04, 0.025), 'pad', 6, 4)  # elbow pad (back)
        h = mb(f'hand_{s}')
        h.box(J(f'hand_{s}', 0.20 * sx, 0.79, 0.0), (0.034, 0.15, 0.084), 'hand', bev=0.01)
        h.box(J(f'hand_{s}', 0.20 * sx - sx * 0.014, 0.83, 0.05), (0.022, 0.06, 0.024), 'hand', rot=qx(-20), bev=0.006)  # thumb
        mb(f'thigh_{s}').tube(J(f'thigh_{s}', 0.095 * sx, 0.95, 0), J(f'thigh_{s}', 0.095 * sx, 0.53, 0), 0.082, 0.060, 'limb', 8)
        mb(f'shin_{s}').tube(J(f'shin_{s}', 0.095 * sx, 0.50, 0), J(f'shin_{s}', 0.095 * sx, 0.10, 0), 0.056, 0.040, 'limb', 8)
        mb(f'shin_{s}').box(J(f'shin_{s}', 0.095 * sx, 0.49, 0.052), (0.085, 0.10, 0.03), 'pad', bev=0.01)   # knee pad (front)
        mb(f'foot_{s}').box(J(f'foot_{s}', 0.095 * sx, 0.045, 0.05), (0.10, 0.09, 0.25), 'foot', bev=0.012)
    return S

STUMPS = ['neck', 'upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r']
STUMP_R = {'neck': 0.05, 'upperArm': 0.058, 'forearm': 0.048, 'thigh': 0.084, 'shin': 0.058}
def stump_mesh(j):
    """cap at joint j, lives on parent bone; local +Y of the cap points out of the wound (towards the lost part)."""
    r = STUMP_R[j.split('_')[0]]
    m = MB(); m.tube((0, -0.012, 0), (0, 0.018, 0), r * 1.05, r * 0.9, 'stump', 8)
    m.tube((0, 0.016, 0), (0, 0.03, 0), r * 0.32, r * 0.3, 'bone', 6)
    return m
def stump_frame(j):
    """position (relative to parent joint) and rotation for stump_j / bleedEmitter_j."""
    pos = OFF[j]
    out = (REST[next(c for c in BONES if PARENT[c] == j)] - REST[j]).normalized()
    return pos, V((0, 1, 0)).rotation_difference(out)

# ---------- Blender helpers ----------
def mesh_obj(name, mbld, verts_xf):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(verts_xf @ v) for v in mbld.v], [], mbld.f)
    names = []
    for mn in mbld.m:
        if mn not in names: names.append(mn)
    for mn in names: me.materials.append(mat(mn))
    for poly, mn in zip(me.polygons, mbld.m): poly.material_index = names.index(mn); poly.use_smooth = False
    me.validate(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def bone_child(obj, arm, bone, S=M()):
    """parent obj to bone so its exported node == S (glTF, relative to the joint)."""
    obj.parent = arm; obj.parent_type = 'BONE'; obj.parent_bone = bone
    obj.matrix_parent_inverse = M()
    obj.matrix_basis = M.Translation((0, -0.05, 0)) @ S @ RXm90

def empty(name, size=0.03):
    o = bpy.data.objects.new(name, None); o.empty_display_size = size; o.empty_display_type = 'ARROWS'
    bpy.context.scene.collection.objects.link(o); return o

def gl2bl(v): return V((v[0], -v[2], v[1]))

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear(); bpy.context.scene.render.fps = FPS

# ---------- rig ----------
def build_rig(segs):
    sc = bpy.context.scene
    ad_ = bpy.data.armatures.new('master_rig'); arm = bpy.data.objects.new('master_rig', ad_)
    sc.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for b in BONES:
        e = ad_.edit_bones.new(b); h = gl2bl(REST[b]); e.head = h; e.tail = h + V((0, 0, 0.05)); e.roll = 0
        e.use_deform = True; e.bbone_segments = 1
        if PARENT[b]: e.parent = eb[PARENT[b]]
        eb[b] = e
    bpy.ops.object.mode_set(mode='OBJECT')
    tris = {}
    for b, m in segs.items():
        o = mesh_obj(f'seg_{b}', m, RX90); bone_child(o, arm, b); tris[b] = m.tris()
    for j in STUMPS:
        p, q = stump_frame(j); par = PARENT[j]
        S = M.Translation(p) @ q.to_matrix().to_4x4()
        o = mesh_obj(f'stump_{j}', stump_mesh(j), RX90); bone_child(o, arm, par, S)
        e = empty(f'bleedEmitter_{j}'); bone_child(e, arm, par, M.Translation(p + q @ V((0, 0.02, 0))) @ q.to_matrix().to_4x4())
    e = empty('hatMount'); bone_child(e, arm, 'head', M.Translation(V((0, 1.80, 0)) - REST['head']))
    e = empty('weaponMount'); bone_child(e, arm, 'hand_r', M.Translation(HOLD['r']) @ WEAPON_MOUNT_Q.to_matrix().to_4x4())
    for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'
    return arm, tris

def key_clips(arm, report):
    ad = arm.animation_data_create()
    meta = []
    for name, fn, dur, loop, layer, speed in CL.CLIPS:
        if ONLY and name not in ONLY: continue
        t0 = time.time()
        act = bpy.data.actions.new(name); ad.action = act
        RM.REACH.clear(); n = int(round(dur * FPS)); stats = {'minY': 9, 'maxErr': 0}
        prev = {}
        for f in range(n + 1):
            t = f / FPS
            P = fn(min(t, dur) if not loop else (t % dur if f < n else 0.0))
            P.fk(); my = min_y(P); stats['minY'] = min(stats['minY'], my)
            for b in BONES:
                pb = arm.pose.bones[b]; q = P.r[b].normalized()
                if b in prev and prev[b].dot(q) < 0: q = -q   # keep quaternion hemisphere continuous
                prev[b] = q
                pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
                if b in ('root', 'hips'):
                    pb.location = V((0, P.hy, 0)) if b == 'hips' else V(); pb.keyframe_insert('location', frame=f)
        tr = ad.nla_tracks.new(); tr.name = name; tr.strips.new(name, 0, act); ad.action = None
        meta.append({'name': name, 'duration': dur, 'loop': loop, 'layer': layer, 'speed': speed, 'frames': n + 1})
        report[name] = {'minY': round(stats['minY'], 4), 'reachErr': {k: round(v, 3) for k, v in RM.REACH.items() if v > 0.002}, 'sec': round(time.time() - t0, 1)}
        print('clip', name, report[name], flush=True)
    return meta

# ---------- weapons ----------
def weapon_geo(w):
    m = MB(); extra = {}
    if w == 'ar_rust':
        m.box((0, -0.005, -0.008), (0.03, 0.10, 0.042), 'gun', rot=qx(16), bev=0.006)          # pistol grip
        m.box((0, 0.072, 0.03), (0.044, 0.055, 0.20), 'rust', bev=0.006)                       # lower receiver
        m.box((0, 0.112, 0.045), (0.042, 0.04, 0.27), 'rust', bev=0.006)                       # upper
        m.box((0, 0.145, 0.06), (0.03, 0.025, 0.10), 'gun', bev=0.004)                          # sight/rail
        m.box((0, 0.098, -0.17), (0.036, 0.05, 0.22), 'gun', bev=0.006)                         # stock tube
        m.box((0, 0.075, -0.255), (0.042, 0.12, 0.10), 'rust', bev=0.01)                        # stock butt
        m.tube((0, 0.105, 0.17), (0, 0.105, 0.43), 0.03, 0.028, 'tape', 8)                     # handguard
        m.tube((0, 0.11, 0.43), (0, 0.11, 0.62), 0.011, 0.011, 'steel', 6)                     # barrel
        m.tube((0, 0.11, 0.615), (0, 0.11, 0.665), 0.017, 0.017, 'gun', 6)                     # muzzle brake
        m.box((-0.026, 0.13, -0.075), (0.012, 0.012, 0.03), 'steel', bev=0.002)                 # charging handle
        mag = MB().box((0, -0.075, 0.015), (0.03, 0.15, 0.065), 'mag', rot=qx(-14), bev=0.006)
        lamp = MB().tube((0, 0, -0.03), (0, 0, 0.04), 0.016, 0.018, 'gun', 8).tube((0, 0, 0.04), (0, 0, 0.044), 0.014, 0.014, 'lamp', 8)
    elif w == 'pistol_silenced':
        m.box((0, -0.002, -0.004), (0.028, 0.11, 0.04), 'gun', rot=qx(14), bev=0.006)
        m.box((0, 0.045, 0.055), (0.028, 0.03, 0.16), 'gun', bev=0.005)                         # frame
        m.box((0, 0.072, 0.06), (0.03, 0.03, 0.19), 'steel', bev=0.005)                         # slide
        m.box((0, 0.02, 0.04), (0.01, 0.035, 0.05), 'gun', bev=0.003)                           # trigger guard
        m.tube((0, 0.068, 0.155), (0, 0.068, 0.34), 0.018, 0.018, 'tape', 8)                   # suppressor
        mag = MB().box((0, 0.04, 0.0), (0.022, 0.09, 0.03), 'mag', rot=qx(14), bev=0.004).box((0, -0.002, -0.008), (0.03, 0.012, 0.042), 'gun', bev=0.003)
        lamp = MB().box((0, -0.01, 0.0), (0.024, 0.024, 0.05), 'gun', bev=0.004).box((0, -0.01, 0.026), (0.018, 0.018, 0.004), 'lamp', bev=0.0)
    else:  # melee_pipe: shaft along +Y through the fist, T-fitting head
        m.tube((0, -0.17, 0), (0, 0.50, 0), 0.016, 0.016, 'steel', 8)
        m.tube((0, -0.17, 0), (0, 0.06, 0), 0.02, 0.02, 'tape', 8)                              # grip tape
        m.tube((0, 0.49, -0.05), (0, 0.49, 0.06), 0.026, 0.026, 'rust', 8)                      # T fitting
        m.tube((0, 0.47, 0), (0, 0.56, 0), 0.024, 0.024, 'rust', 8)
        mag = MB().box((0, -0.005, 0), (0.044, 0.012, 0.044), 'rust', bev=0.003)                  # end cap (detachable)
        lamp = MB().tube((0, 0, -0.02), (0, 0, 0.04), 0.012, 0.013, 'gun', 6).tube((0, 0, 0.04), (0, 0, 0.043), 0.011, 0.011, 'lamp', 6)
    return m, mag, lamp

def plain_child(o, parent, S=M()):
    o.parent = parent; o.matrix_parent_inverse = M()
    C = RXm90  # glTF->blender basis change is Rx(+90); exported node = C^-1 L C
    o.matrix_basis = RX90 @ S @ RXm90

def build_weapon(w):
    reset_scene()
    root = empty(w, 0.05)
    body, mag, lamp = weapon_geo(w)
    ob = mesh_obj(f'{w}_body', body, RX90); plain_child(ob, root)
    tris = body.tris() + mag.tris() + lamp.tris()
    for sname, (p, q) in WEAPONS[w].items():
        e = empty(sname); plain_child(e, root, M.Translation(V(p)) @ q.to_matrix().to_4x4())
        if sname == 'magSocket':
            om = mesh_obj(f'{w}_mag', mag, RX90); plain_child(om, e)
        if sname == 'flashlightMount':
            ol = mesh_obj(f'{w}_flashlight', lamp, RX90); plain_child(ol, e)
    path = os.path.join(OUT, 'weapons', f'{w}.glb'); os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_animations=False)
    return tris

def main():
    report = {}
    wt = {w: build_weapon(w) for w in WEAPONS}
    reset_scene()
    segs = seg_meshes()
    RM.BODY.clear()
    for b, m in segs.items(): RM.BODY[b] = [v.copy() for v in m.v]
    arm, tris = build_rig(segs)
    meta = key_clips(arm, report)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'master_rig.glb'), export_format='GLB', export_yup=True,
                              export_apply=False, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                              export_frame_step=1, export_optimize_animation_size=False, export_def_bones=False,
                              export_rest_position_armature=True)
    man = {
        'units': 'meters', 'up': '+Y', 'forward': '+Z', 'left': '+X', 'fps': FPS,
        'proportions': {'totalHeight': 1.80, 'hipsY': 0.94, 'spine1Y': 1.06, 'spine2Y': 1.26, 'neckY': 1.50, 'headTopY': 1.80,
                        'shoulderHalfWidth': 0.20, 'upperArm': 0.30, 'forearm': 0.27, 'thigh': 0.44, 'shin': 0.44},
        'bones': [{'name': b, 'parent': PARENT[b], 'restWorld': [round(x, 4) for x in REST[b]]} for b in BONES],
        'restRotations': 'identity for every joint (bone-local axes == world axes at rest)',
        'layers': {'LOWER_BONES': LOWER, 'UPPER_BONES': UPPER},
        'sockets': {'hatMount': {'bone': 'head', 'pos': [0, 1.80 - REST['head'].y, 0]},
                    'weaponMount': {'bone': 'hand_r', 'pos': list(HOLD['r']), 'quat_xyzw': [*WEAPON_MOUNT_Q[1:], WEAPON_MOUNT_Q[0]]}},
        'holdPoints': {'hand_l': list(HOLD['l']), 'hand_r': list(HOLD['r'])},
        'ikPoleLeft': list(POLE_L),
        'stumps': [{'joint': j, 'mesh': f'stump_{j}', 'emitter': f'bleedEmitter_{j}', 'onBone': PARENT[j]} for j in STUMPS],
        'segments': {b: f'seg_{b}' for b in segs}, 'segmentTris': tris, 'rigTris': sum(tris.values()),
        'weapons': {w: {'file': f'weapons/{w}.glb', 'tris': wt[w], 'sockets': {k: {'pos': list(p), 'quat_xyzw': [q[1], q[2], q[3], q[0]]} for k, (p, q) in WEAPONS[w].items()}} for w in WEAPONS},
        'clips': meta, 'reloadEvents': CL.RELOAD_EVENTS, 'authoringReport': report,
    }
    json.dump(man, open(os.path.join(OUT, 'rig_manifest.json'), 'w'), indent=1)
    print('DONE tris', man['rigTris'], wt)

if __name__ == "__main__" and not os.environ.get("SKINS"): main()

# ---------- Phase 5: cosmetic skins (shells + accessories parented to the exact rig bones) ----------
SKINDEF = {
    'mallcop': dict(shirt=(0.16, 0.22, 0.40), sleeve='shirt', pants=(0.10, 0.11, 0.13), shoes=(0.05, 0.05, 0.06), skin=(0.86, 0.66, 0.52), hair=(0.30, 0.20, 0.12), hands='skin'),
    'nightshift': dict(shirt=(0.82, 0.20, 0.12), sleeve='skin', pants=(0.58, 0.50, 0.36), shoes=(0.92, 0.92, 0.90), skin=(0.62, 0.45, 0.33), hair=(0.10, 0.08, 0.07), hands='skin'),
    'ranger': dict(shirt=(0.66, 0.58, 0.40), sleeve='shirt', pants=(0.33, 0.36, 0.24), shoes=(0.36, 0.22, 0.12), skin=(0.92, 0.74, 0.60), hair=(0.62, 0.40, 0.18), hands='skin'),
    'chef': dict(shirt=(0.95, 0.95, 0.93), sleeve='shirt', pants=(0.22, 0.22, 0.24), shoes=(0.12, 0.12, 0.13), skin=(0.80, 0.58, 0.44), hair=(0.15, 0.10, 0.08), hands='skin'),
    'exec': dict(shirt=(0.19, 0.20, 0.24), sleeve='shirt', pants=(0.19, 0.20, 0.24), shoes=(0.04, 0.03, 0.03), skin=(0.93, 0.76, 0.63), hair=(0.28, 0.17, 0.09), hands='skin'),
}
ZONE = {'hips': 'pants', 'spine_01': 'shirt', 'spine_02': 'shirt', 'neck': 'skin', 'head': 'skin', 'clavicle': 'shirt',
        'upperArm': 'shirt', 'forearm': 'sleeve', 'hand': 'hands', 'thigh': 'pants', 'shin': 'pants', 'foot': 'shoes'}

def build_skin(name, segs):
    reset_scene(); D = SKINDEF[name]
    for k in ('shirt', 'pants', 'shoes', 'skin', 'hair'): COL[f'{name}_{k}'] = D[k]
    COL.update({'k_black': (0.04, 0.04, 0.05), 'k_gold': (0.95, 0.75, 0.2), 'k_white': (0.96, 0.96, 0.94), 'k_red': (0.75, 0.08, 0.08),
                'k_green': (0.20, 0.42, 0.22), 'k_brown': (0.40, 0.25, 0.12), 'k_eye': (0.03, 0.03, 0.04), 'k_tan': (0.75, 0.62, 0.42)})
    root = empty(f'skin_{name}', 0.05); anchors = {}; tris = 0
    def anchor(b):
        if b not in anchors:
            a = empty(b); plain_child(a, root); anchors[b] = a
        return anchors[b]
    def put(b, mbld, tag):
        nonlocal tris
        o = mesh_obj(f'{name}_{tag}_{b}', mbld, RX90); plain_child(o, anchor(b)); tris += mbld.tris()
    J = lambda b, *p: V(p) - REST[b]
    for b, m in segs.items():
        z = ZONE[b.split('_')[0]] if b.split('_')[0] in ZONE else ZONE[b]
        if z == 'sleeve': z = D['sleeve']
        if z == 'hands': z = D['hands']
        sh = MB(); sh.v = []; sh.f = [list(f) for f in m.f]; sh.m = [f'{name}_{z}'] * len(m.f)
        c = sum(m.v, V()) / len(m.v); k = 1.10 if b in ('hand_l', 'hand_r', 'head') else 1.07
        sh.v = [c + (v - c) * k for v in m.v]
        if b == 'head':   # keep visor-strip faces as eyes band dark
            sh.m = [f'{name}_skin' for mm in m.m]
            sh.m = [f'{name}_skin' if mm == 'pelvis' else x for mm, x in zip(m.m, sh.m)]
        put(b, sh, 'shell')
    # face: eyes + nose + hair cap
    face = MB()
    for sx in (1, -1): face.box(J('head', 0.042 * sx, 1.715, 0.127), (0.03, 0.022, 0.01), 'k_white', bev=0.003).box(J('head', 0.042 * sx, 1.713, 0.131), (0.012, 0.014, 0.008), 'k_eye', bev=0.0)
    face.box(J('head', 0, 1.68, 0.132), (0.024, 0.04, 0.03), f'{name}_skin', bev=0.006)
    face.box(J('head', 0, 1.772, -0.005), (0.215, 0.05, 0.24), f'{name}_hair', bev=0.02)
    acc = MB(); hm = 'head'; top = J('head', 0, 1.80, 0)
    if name == 'mallcop':
        acc.box(top + V((0, 0.02, 0.0)), (0.22, 0.06, 0.24), f'{name}_shirt', bev=0.015).box(top + V((0, 0.0, 0.14)), (0.20, 0.014, 0.08), 'k_black', bev=0.004)
        acc.box(top + V((0, 0.03, 0.12)), (0.035, 0.03, 0.01), 'k_gold', bev=0.003)
        face.box(J('head', 0, 1.655, 0.132), (0.09, 0.018, 0.012), f'{name}_hair', bev=0.004)   # mustache
        put('spine_02', MB().box(J('spine_02', 0.08, 1.40, 0.125), (0.045, 0.05, 0.012), 'k_gold', bev=0.004), 'badge')
        belt = MB().box(J('hips', 0, 0.96, 0.0), (0.335, 0.05, 0.215), 'k_black', bev=0.01)
        for x in (-0.12, 0.12): belt.box(J('hips', x, 0.95, 0.11), (0.06, 0.07, 0.04), 'k_black', bev=0.008)
        belt.tube(J('hips', -0.17, 0.98, 0.02), J('hips', -0.17, 0.86, 0.02), 0.018, 0.018, 'k_black', 6)
        put('hips', belt, 'belt')
    elif name == 'nightshift':
        acc.box(top + V((0, -0.02, 0.0)), (0.22, 0.045, 0.235), 'k_red', bev=0.01).box(top + V((0, -0.035, 0.15)), (0.20, 0.012, 0.10), 'k_red', bev=0.004)
        put('spine_02', MB().box(J('spine_02', 0.07, 1.40, 0.125), (0.06, 0.03, 0.01), 'k_white', bev=0.003), 'nametag')
        put('spine_01', MB().box(J('spine_01', 0, 1.06, 0.105), (0.26, 0.30, 0.012), 'k_black', bev=0.004), 'apron')
        face.box(J('head', 0.05, 1.79, 0.02), (0.06, 0.05, 0.08), f'{name}_hair', rot=qz(25), bev=0.01)
    elif name == 'ranger':
        acc.tube(top + V((0, -0.015, 0)), top + V((0, -0.005, 0)), 0.20, 0.20, 'k_tan', 12).tube(top + V((0, -0.005, 0)), top + V((0, 0.10, 0)), 0.11, 0.07, 'k_tan', 8)
        acc.tube(top + V((0, 0.0, 0)), top + V((0, 0.02, 0)), 0.112, 0.112, 'k_brown', 8)
        put('spine_02', MB().box(J('spine_02', 0, 1.32, -0.17), (0.28, 0.34, 0.13), 'k_green', bev=0.03).box(J('spine_02', 0, 1.22, -0.245), (0.22, 0.10, 0.04), f'{name}_pants', bev=0.012), 'backpack')
        put('neck', MB().tube(J('neck', 0, 1.49, 0.0), J('neck', 0, 1.53, 0.0), 0.07, 0.065, 'k_green', 8), 'neckerchief')
    elif name == 'chef':
        acc.tube(top + V((0, -0.02, 0)), top + V((0, 0.03, 0)), 0.115, 0.12, 'k_white', 10).ell(top + V((0, 0.13, 0)), (0.14, 0.11, 0.14), 'k_white', 10, 6)
        face.box(J('head', 0, 1.655, 0.135), (0.13, 0.02, 0.014), f'{name}_hair', rot=qz(0), bev=0.006)
        b2 = MB()
        for y in (1.42, 1.36, 1.30):
            for x in (0.06, -0.02): b2.box(J('spine_02', x, y, 0.128), (0.018, 0.018, 0.008), 'k_black', bev=0.002)
        put('spine_02', b2, 'buttons')
        put('neck', MB().tube(J('neck', 0, 1.49, 0.0), J('neck', 0, 1.53, 0.0), 0.068, 0.064, 'k_red', 8), 'neckerchief')
    elif name == 'exec':
        face.box(J('head', 0, 1.722, 0.135), (0.16, 0.035, 0.012), 'k_eye', bev=0.004)   # shades
        face.box(J('head', 0, 1.80, 0.03), (0.20, 0.04, 0.20), f'{name}_hair', rot=qx(-8), bev=0.02)
        tie = MB().box(J('spine_02', 0, 1.40, 0.126), (0.085, 0.13, 0.008), 'k_white', bev=0.003)
        tie.box(J('spine_02', 0, 1.37, 0.132), (0.035, 0.17, 0.008), 'k_red', bev=0.003)
        put('spine_02', tie, 'tie'); hm = None
        for s in 'lr': put(f'foot_{s}', MB().box(J(f'foot_{s}', 0.095 * SIDE[s], 0.075, 0.115), (0.105, 0.03, 0.08), 'k_gold', bev=0.006), 'shine')
    put('head', face, 'face')
    if hm: put('hatMount', acc, 'hat') if False else put('head', acc, 'hat')
    path = os.path.join(OUT, 'skins', f'{name}.glb'); os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_animations=False)
    return tris

def skins_main():
    segs = seg_meshes(); out = {n: build_skin(n, segs) for n in SKINDEF}
    print('SKINS', out); json.dump(out, open(os.path.join(OUT, 'skins', 'skin_tris.json'), 'w'))
    mp = os.path.join(OUT, 'rig_manifest.json')
    if os.path.exists(mp):
        m = json.load(open(mp)); m['skins'] = {k: {'file': f'skins/{k}.glb', 'tris': v} for k, v in out.items()}
        json.dump(m, open(mp, 'w'), indent=1); os.remove(os.path.join(OUT, 'skins', 'skin_tris.json'))

if __name__ == '__main__' and os.environ.get('SKINS'): skins_main()
