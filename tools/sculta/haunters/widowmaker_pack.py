# Every part of a Sculta scene in one skin: a bone per group, one mesh, one draw call. python3 widowmaker_pack.py scene.glb out.glb
# Paint: rgb as square roots, a = roughness. Finish: metal, open sky (0 = deep in a fold), and what it is made of (KIND), four bytes each.
import json, os, struct, sys
import numpy as np
KIND = dict(cloth=0, apron=1, leather=2, rust=3, steel=4, skin=5, nail=6, void=7)
b = open(sys.argv[1], 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); B = b[28 + n:]
def acc(i):
    a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]; t = {5120: 'i1', 5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]; k = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)[a['type']]; w = np.dtype(t).itemsize * k; s = v.get('byteStride', w); o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    r = np.frombuffer(B, 'u1', a['count'] * s - (s - w), o); r = np.lib.stride_tricks.as_strided(r, (a['count'], w), (s, 1)); return np.frombuffer(r.tobytes(), t).reshape(a['count'], k)
def mat(d):
    if 'matrix' in d: return np.array(d['matrix'], float).reshape(4, 4).T
    m = np.eye(4); x, y, z, w = d.get('rotation', (0, 0, 0, 1)); m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(d.get('scale', (1, 1, 1))); m[:3, 3] = d.get('translation', (0, 0, 0)); return m
bones, P, Nn, paint, fin, joint, tris, base = [], [], [], [], [], [], [], 0
def walk(i, M, bone):
    global base
    d = J['nodes'][i]; M = M @ mat(d)
    if 'mesh' in d:
        for p in J['meshes'][d['mesh']]['primitives']:
            m = J['materials'][p['material']] if 'material' in p else {}; q = m.get('pbrMetallicRoughness', {}); c = np.array(q.get('baseColorFactor', (.5, .5, .5, 1))[:3]); v = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; o = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); o = o / np.maximum(np.linalg.norm(o, axis=1), 1e-9)[:, None]; k = next((KIND[w] for w in KIND if m.get('name', '').startswith(w)), 0)
            P.append(v); Nn.append(o); paint.append(np.tile(np.r_[np.sqrt(np.clip(c, 0, 1)), q.get('roughnessFactor', 1)], (len(v), 1))); fin.append(np.tile([q.get('metallicFactor', 1), 1, k / 255, 0], (len(v), 1))); joint.append(np.full(len(v), bone)); tris.append(acc(p['indices']).reshape(-1, 3).astype(int) + base); base += len(v)
    elif d.get('name') and d.get('children') and bone_like(d): bones.append((d['name'], bone, M[:3, 3].copy())); bone = len(bones) - 1
    for c in d.get('children', []): walk(c, M, bone)
def bone_like(d): return d['name'].split('_')[0] in ('hips', 'spine', 'head', 'upperArm', 'forearm', 'hand', 'thigh', 'shin', 'chain')
for r in J['scenes'][J.get('scene', 0)]['nodes']: walk(r, np.eye(4), -1)
P, Nn, paint, fin, joint, T = np.concatenate(P), np.concatenate(Nn), np.concatenate(paint), np.concatenate(fin), np.concatenate(joint), np.concatenate(tris)
# Bark coordinates: cylindrical around the trunk's upright, and around each limb's own axis, at the scan's 0.7 m tile.
BARK_TILE = 1.2; trunk_names = ('hips', 'spine', 'spine_r', 'spine_02', 'head', 'head_lid_l', 'head_lid_r', 'head_eye_l', 'head_eye_r')
child_of = {}
for j, (nm, par, at) in enumerate(bones):
    if par >= 0 and par not in child_of: child_of[par] = j
axis_of = {}
for j, (nm, par, at) in enumerate(bones):
    base = nm.split('_')[0]
    if base in ('upperArm', 'forearm', 'hand', 'thigh', 'shin'):
        k = child_of.get(j, j)
        if k == j: k = next((c for c in child_of.values() if bones[c][1] == par and bones[c][0].split('_')[0] != 'hand'), None)
        if k is not None:
            d = bones[k][2] - at
            if np.linalg.norm(d) > 1e-6: axis_of[j] = (at, d / np.linalg.norm(d))
UV = np.zeros((len(P), 2))
for j, (nm, par, at) in enumerate(bones):
    m = joint == j
    if not m.any(): continue
    q = P[m]
    if nm in trunk_names or nm not in [b[0] for b in bones if b[0] not in trunk_names]:
        ang = np.arctan2(q[:, 0], q[:, 2]); UV[m, 0] = ang / (2 * np.pi) + 0.5 * (j % 3); UV[m, 1] = q[:, 1] / BARK_TILE
    else:
        if j in axis_of: p0, a = axis_of[j]
        elif par in axis_of: p0, a = axis_of[par]
        else:
            ang = np.arctan2(q[:, 0], q[:, 2]); UV[m, 0] = ang / (2 * np.pi) + 0.5 * (j % 3); UV[m, 1] = q[:, 1] / BARK_TILE; continue
        helper = np.array([0.0, 1.0, 0.0]) if abs(a[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
        e1 = np.cross(a, helper); e1 /= np.linalg.norm(e1); e2 = np.cross(a, e1)
        rel = q - p0; t = rel @ a; rv = rel - t[:, None] * a
        UV[m, 0] = np.arctan2(rv @ e2, rv @ e1) / (2 * np.pi) + 0.31 * j; UV[m, 1] = t / BARK_TILE + 0.17 * j
# Corners that agree about everything become one.
key = np.c_[np.round(P * 4e3), np.round(Nn * 5), joint, np.round(paint * 255), np.round(fin * 255), np.round(UV * 512)].astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); P, Nn, paint, fin, joint, UV = P[first], Nn[first], paint[first], fin[first], joint[first], UV[first]; T = inv[T]; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
# Open sky: points thrown at every surface, each hiding a little of what looks at it.
rng = np.random.default_rng(3); a, bb, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; cr = np.cross(bb - a, c - a); area = np.linalg.norm(cr, axis=1) / 2; still = np.array([not bones[j][0].startswith('chain') for j in joint])[T[:, 0]]; area = area * still; pick = rng.choice(len(T), 14000, p=area / area.sum()); u, v = rng.random((2, 14000)); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]; S = a[pick] + (bb - a)[pick] * u[:, None] + (c - a)[pick] * v[:, None]; each = area.sum() / 14000; ao = np.ones(len(P))
for i in range(0, len(P), 512):
    d = S[None] - (P[i:i + 512] + Nn[i:i + 512] * .012)[:, None]; r2 = (d * d).sum(-1) + 4e-4; cs = np.clip((d * Nn[i:i + 512][:, None]).sum(-1) / np.sqrt(r2), 0, 1); ao[i:i + 512] = np.exp(-(cs * each / (np.pi * r2) * (r2 < .16)).sum(-1) * 1.15)
fin[:, 1] = ao
order = np.argsort(joint, kind='stable'); back = np.empty_like(order); back[order] = np.arange(len(order)); P, Nn, paint, fin, joint, UV, T = P[order], Nn[order], paint[order], fin[order], joint[order], UV[order], back[T]
# Near a joint the skin belongs a little to the parent as well, so nothing gapes when it bends.
W = np.zeros((len(P), 4)); JJ = np.zeros((len(P), 4), 'u1'); JJ[:, 0] = joint; W[:, 0] = 1
for j, (nm, par, at) in enumerate(bones):
    if par < 0 or nm.startswith('head'): continue
    m = joint == j; w = .5 * np.clip(1 - np.linalg.norm(P[m] - at, axis=1) / .09, 0, 1); W[m, 1] = w; W[m, 0] = 1 - w; JJ[m, 1] = par
W = np.round(W * 255).astype('u1'); W[:, 0] = 255 - W[:, 1]
size = float(np.abs(P).max()); q = np.pad(np.round(P / size * 32767).astype('<i2'), ((0, 0), (0, 1))); nb = np.pad(np.round(Nn * 127).astype('i1'), ((0, 0), (0, 1))); u8 = lambda x: np.round(np.clip(x, 0, 1) * 255).astype('u1')
ibm = [];
for nm, par, at in bones: m = np.eye(4); m[:3, :3] *= size; m[:3, 3] = -at; ibm.append(m.T)
views, data, accs = [], b'', []
def put(x, ct, ty, target=None, norm=False, extra=None):
    global data
    v = dict(buffer=0, byteOffset=len(data), byteLength=x.nbytes); v.update(dict(target=target) if target else {}); 
    if ty == 'VEC3' and target == 34962: v['byteStride'] = x.nbytes // len(x)
    views.append(v); data += x.tobytes() + b'\0' * (-x.nbytes % 4); a = dict(bufferView=len(views) - 1, componentType=ct, count=x.size if ty == 'SCALAR' else len(x), type=ty); a.update(dict(normalized=True) if norm else {}); a.update(extra or {}); accs.append(a); return len(accs) - 1
at = dict(POSITION=put(q, 5122, 'VEC3', 34962, True, dict(min=q[:, :3].min(0).tolist(), max=q[:, :3].max(0).tolist())), NORMAL=put(nb, 5120, 'VEC3', 34962, True), TEXCOORD_0=put(UV.astype('<f4'), 5126, 'VEC2', 34962), _PAINT=put(u8(paint), 5121, 'VEC4', 34962, True), _FINISH=put(u8(fin), 5121, 'VEC4', 34962, True), JOINTS_0=put(JJ, 5121, 'VEC4', 34962), WEIGHTS_0=put(W, 5121, 'VEC4', 34962, True))
idx = put(T.astype('<u2').reshape(-1), 5123, 'SCALAR', 34963); ib = put(np.array(ibm, '<f4').reshape(-1, 16), 5126, 'MAT4')
nodes = [dict(name=nm, translation=(p - (bones[par][2] if par >= 0 else 0)).tolist()) for nm, par, p in bones]
for i, (nm, par, p) in enumerate(bones):
    if par >= 0: nodes[par].setdefault('children', []).append(i)
nodes.append(dict(name='skin', mesh=0, skin=0)); nodes.append(dict(name='body', children=[i for i, x in enumerate(bones) if x[1] < 0] + [len(bones)]))
j = dict(asset=dict(version='2.0', generator='widowmaker_pack.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=[len(nodes) - 1])], nodes=nodes, meshes=[dict(name='skin', primitives=[dict(attributes=at, indices=idx)])], skins=[dict(joints=list(range(len(bones))), inverseBindMatrices=ib)], buffers=[dict(byteLength=len(data))], bufferViews=views, accessors=accs)
t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); assert len(P) < 65536
open(sys.argv[2], 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(data)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(data), b'BIN\0') + data); print(sys.argv[2], os.path.getsize(sys.argv[2]) // 1024, 'KB', len(T), 'triangles', len(P), 'corners', len(bones), 'bones', [x[0] for x in bones])
