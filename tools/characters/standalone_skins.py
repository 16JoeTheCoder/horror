#!/usr/bin/env python3
"""Make squad skin GLBs self-contained and build rigged Studio previews.

The game's skin GLBs (client/public/assets/characters/skins/*.glb) are rigid
per-bone parts in bone-local rest coordinates. The game re-parents the parts
onto master_rig bones at runtime, so the raw GLB is meant to be read alongside
master_rig rather than opened standalone (which piles every part near the
origin). Adding each anchor node's rest translation makes the skin GLB display
correctly on its own without changing what the game does with the mesh children.

Rigged previews are separate files for the Studio viewer: the same skin parts
skinned rigidly to master_rig's skeleton plus all 21 animation clips.

Usage:
  python3 tools/characters/standalone_skins.py fix
  python3 tools/characters/standalone_skins.py preview <outdir>
"""
import copy
import json
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "../../client/public/assets/characters")
SKINS = os.path.join(ASSETS, "skins")
RIG = os.path.join(ASSETS, "master_rig.glb")
MANIFEST = os.path.join(ASSETS, "rig_manifest.json")
KEYS = ["mallcop", "nightshift", "ranger", "chef", "exec", "courier"]


def read_glb(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"{path}: not a GLB v2")
    offset = 12
    doc = None
    blob = b""
    while offset < length:
        clen, ctype = struct.unpack_from("<I4s", data, offset)
        offset += 8
        chunk = data[offset:offset + clen]
        offset += clen
        if ctype == b"JSON":
            doc = json.loads(chunk.decode("utf-8"))
        elif ctype == b"BIN\x00":
            blob = chunk
    if doc is None:
        raise ValueError(f"{path}: no JSON chunk")
    return doc, blob


def write_glb(path, doc, blob):
    jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    bb = bytes(blob) + b"\x00" * ((4 - len(blob) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(jb), b"JSON"))
        f.write(jb)
        f.write(struct.pack("<I4s", len(bb), b"BIN\x00"))
        f.write(bb)


def load_rest():
    man = json.load(open(MANIFEST))
    return {b["name"]: [float(x) for x in b["restWorld"]] for b in man["bones"]}


def fix_skins():
    rest = load_rest()
    for key in KEYS:
        path = os.path.join(SKINS, f"{key}.glb")
        doc, blob = read_glb(path)
        roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
        if len(roots) != 1:
            raise ValueError(f"{key}: expected one scene root, got {roots}")
        root = doc["nodes"][roots[0]]
        anchors = root.get("children", [])
        seen = set()
        for cid in anchors:
            node = doc["nodes"][cid]
            name = node.get("name")
            if name not in rest:
                raise ValueError(f"{key}: anchor {name!r} is not a rig bone")
            node["translation"] = rest[name]
            node.pop("matrix", None)
            seen.add(name)
        missing = sorted(set(rest) - {"root"} - seen)
        if missing:
            raise ValueError(f"{key}: missing anchors {missing}")
        write_glb(path, doc, blob)
        print(f"fixed {key}.glb ({len(anchors)} anchors)")


# ---------- small 4x4 matrix helpers (row-major lists) ----------
def mat_identity():
    return [[1.0 if r == c else 0.0 for c in range(4)] for r in range(4)]


def mat_mul(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def mat_translation(t):
    m = mat_identity()
    m[0][3], m[1][3], m[2][3] = t
    return m


def node_local(n):
    if "matrix" in n:
        m = n["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = n.get("translation", [0.0, 0.0, 0.0])
    q = n.get("rotation", [0.0, 0.0, 0.0, 1.0])
    s = n.get("scale", [1.0, 1.0, 1.0])
    x, y, z, w = q
    r = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    return [
        [r[0][0] * s[0], r[0][1] * s[1], r[0][2] * s[2], t[0]],
        [r[1][0] * s[0], r[1][1] * s[1], r[1][2] * s[2], t[1]],
        [r[2][0] * s[0], r[2][1] * s[1], r[2][2] * s[2], t[2]],
        [0.0, 0.0, 0.0, 1.0],
    ]


def mat_inv(m):
    a = [row[:] + [1.0 if i == j else 0.0 for j in range(4)] for i, row in enumerate(m)]
    for col in range(4):
        pivot = max(range(col, 4), key=lambda r: abs(a[r][col]))
        if abs(a[pivot][col]) < 1e-12:
            raise ValueError("singular matrix")
        a[col], a[pivot] = a[pivot], a[col]
        inv = 1.0 / a[col][col]
        a[col] = [v * inv for v in a[col]]
        for r in range(4):
            if r != col:
                f = a[r][col]
                if f:
                    a[r] = [a[r][c] - f * a[col][c] for c in range(8)]
    return [row[4:] for row in a]


def col_major(m):
    return [m[r][c] for c in range(4) for r in range(4)]


def build_preview(key, rest):
    m, mbin = read_glb(RIG)
    s, sbin = read_glb(os.path.join(SKINS, f"{key}.glb"))
    m_nodes = m["nodes"]
    s_nodes = s["nodes"]

    # Master rig skeleton: keep only the 20 skin joints, remapping indices.
    old_joints = m["skins"][0]["joints"]
    joint_names = [m_nodes[i].get("name") for i in old_joints]
    joint_pos = {name: i for i, name in enumerate(joint_names)}
    old_parent = {}
    for i, n in enumerate(m_nodes):
        for c in n.get("children", []):
            old_parent[c] = i

    old_to_new = {old_i: new_i for new_i, old_i in enumerate(old_joints)}
    bone_nodes = []
    for old_i in old_joints:
        src = m_nodes[old_i]
        node = {"name": src.get("name")}
        for k in ("translation", "rotation", "scale", "matrix"):
            if k in src:
                node[k] = src[k]
        bone_nodes.append(node)
    bone_roots = []
    for new_i, old_i in enumerate(old_joints):
        p = old_parent.get(old_i)
        while p is not None and p not in old_to_new:
            p = old_parent.get(p)
        if p is None:
            bone_roots.append(new_i)
        else:
            pn = old_to_new[p]
            bone_nodes[pn].setdefault("children", []).append(new_i)
    if len(bone_nodes) != len(joint_names):
        raise ValueError(f"{key}: joint remap size mismatch")

    # Combined buffer + remapped views/accessors.
    mbin_pad = mbin + b"\x00" * ((4 - len(mbin) % 4) % 4)
    combined = bytearray(mbin_pad + sbin)
    views = []
    for bv in m.get("bufferViews", []):
        v = dict(bv)
        v["buffer"] = 0
        v.setdefault("byteOffset", 0)
        views.append(v)
    base_s_views = len(views)
    for bv in s.get("bufferViews", []):
        v = dict(bv)
        v["buffer"] = 0
        v["byteOffset"] = v.get("byteOffset", 0) + len(mbin_pad)
        views.append(v)

    accs = copy.deepcopy(m.get("accessors", []))
    base_s_accs = len(accs)
    for a in s.get("accessors", []):
        c = copy.deepcopy(a)
        if "bufferView" in c:
            c["bufferView"] += base_s_views
        if "sparse" in c:
            raise ValueError(f"{key}: sparse skin accessors are not supported")
        accs.append(c)

    def append_view(data, target=None):
        while len(combined) % 4:
            combined.append(0)
        off = len(combined)
        combined.extend(data)
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            v["target"] = target
        views.append(v)
        return len(views) - 1

    def add_accessor(view_i, ctype, count, typ, **extra):
        a = {"bufferView": view_i, "componentType": ctype, "count": count, "type": typ}
        a.update(extra)
        accs.append(a)
        return len(accs) - 1

    # Each skin mesh belongs to the anchor node that parents it.
    s_parent = {}
    for i, n in enumerate(s_nodes):
        for c in n.get("children", []):
            s_parent[c] = i
    mesh_anchor = {}
    part_nodes = []
    for i, n in enumerate(s_nodes):
        if "mesh" not in n:
            continue
        if any(k in n for k in ("translation", "rotation", "scale", "matrix")):
            raise ValueError(f"{key}: skin mesh node {n.get('name')} has a transform")
        p = s_parent.get(i)
        anchor = s_nodes[p].get("name") if p is not None else None
        if anchor not in joint_pos:
            raise ValueError(f"{key}: mesh {n.get('name')} has anchor {anchor!r}")
        mi = n["mesh"]
        if mi in mesh_anchor and mesh_anchor[mi] != anchor:
            raise ValueError(f"{key}: mesh {mi} used by multiple anchors")
        mesh_anchor[mi] = anchor
        part_nodes.append({"name": n.get("name"), "mesh": mi, "skin": 0})

    # Rebuild meshes: copy skin attribute accessors and add rigid joints/weights.
    out_meshes = []
    for mi, sm in enumerate(s.get("meshes", [])):
        if mi not in mesh_anchor:
            raise ValueError(f"{key}: mesh {mi} has no node")
        jidx = joint_pos[mesh_anchor[mi]]
        new_prims = []
        for prim in sm.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs or "NORMAL" not in attrs:
                raise ValueError(f"{key}: unexpected attributes {list(attrs)}")
            count = s["accessors"][attrs["POSITION"]]["count"]
            jdata = struct.pack("<" + "HHHH" * count, *([jidx, 0, 0, 0] * count))
            wdata = struct.pack("<" + "ffff" * count, *([1.0, 0.0, 0.0, 0.0] * count))
            jacc = add_accessor(append_view(jdata, 34962), 5123, count, "VEC4")
            wacc = add_accessor(append_view(wdata, 34962), 5126, count, "VEC4")
            new_attrs = {k: v + base_s_accs for k, v in attrs.items()}
            new_attrs["JOINTS_0"] = jacc
            new_attrs["WEIGHTS_0"] = wacc
            np = {"attributes": new_attrs}
            if "indices" in prim:
                np["indices"] = prim["indices"] + base_s_accs
            if "material" in prim:
                np["material"] = prim["material"]
            if "mode" in prim:
                np["mode"] = prim["mode"]
            new_prims.append(np)
        out_meshes.append({"name": sm.get("name", f"{key}_mesh_{mi}"), "primitives": new_prims})

    # Global rest transforms of the kept bones, to derive inverse bind matrices.
    parent_new = {}
    for i, n in enumerate(bone_nodes):
        for c in n.get("children", []):
            parent_new[c] = i

    def bone_world(i):
        local = node_local(bone_nodes[i])
        p = parent_new.get(i)
        return local if p is None else mat_mul(bone_world(p), local)

    ibm = []
    for i, name in enumerate(joint_names):
        g = bone_world(i)
        r = rest[name]
        if max(abs(g[row][3] - r[row]) for row in range(3)) > 1e-3:
            raise ValueError(f"{key}: rest mismatch for {name}: {g} vs {r}")
        m4 = mat_mul(mat_inv(g), mat_translation(r))
        ibm.extend(col_major(m4))
    ibm_view = append_view(struct.pack("<" + "f" * len(ibm), *ibm))
    ibm_acc = add_accessor(ibm_view, 5126, len(joint_names), "MAT4")
    skin = {
        "name": "master_rig",
        "joints": list(range(len(joint_names))),
        "skeleton": old_to_new[old_joints[0]],
        "inverseBindMatrices": ibm_acc,
    }

    # Copy animations; sampler accessors are unchanged master-rig accessors.
    animations = copy.deepcopy(m.get("animations", []))
    for anim in animations:
        for ch in anim.get("channels", []):
            target = ch.get("target", {})
            old_node = target.get("node")
            if old_node not in old_to_new:
                raise ValueError(f"{key}: animation targets non-joint node {old_node}")
            target["node"] = old_to_new[old_node]

    nodes = bone_nodes + part_nodes
    scene_nodes = list(bone_roots) + list(range(len(bone_nodes), len(nodes)))
    doc = {
        "asset": {"version": "2.0", "generator": "studio rigged preview builder"},
        "scene": 0,
        "scenes": [{"name": f"{key}_rigged", "nodes": scene_nodes}],
        "nodes": nodes,
        "meshes": out_meshes,
        "materials": copy.deepcopy(s.get("materials", [])),
        "textures": copy.deepcopy(s.get("textures", [])),
        "samplers": copy.deepcopy(s.get("samplers", [])),
        "images": [{**im, "bufferView": im["bufferView"] + base_s_views} for im in s.get("images", [])],
        "skins": [skin],
        "animations": animations,
        "accessors": accs,
        "bufferViews": views,
        "buffers": [{"byteLength": len(combined)}],
    }
    for k in ("textures", "samplers", "images"):
        if not doc[k]:
            del doc[k]
    return doc, combined, {
        "key": key,
        "tris": sum(s["accessors"][p["indices"]]["count"] // 3 for me in s.get("meshes", []) for p in me["primitives"] if "indices" in p),
        "parts": len(part_nodes),
        "joints": len(joint_names),
        "clips": len(animations),
        "verts": sum(s["accessors"][p["attributes"]["POSITION"]]["count"] for me in s.get("meshes", []) for p in me["primitives"]),
    }


def build_previews(outdir):
    rest = load_rest()
    for key in KEYS:
        doc, blob, info = build_preview(key, rest)
        path = os.path.join(outdir, f"{key}.glb")
        write_glb(path, doc, blob)
        print(f"preview {key}.glb: {info['parts']} parts, {info['verts']} verts, {info['tris']} tris, "
              f"{info['joints']} joints, {info['clips']} clips, {len(blob) / 1024:.0f} KB")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fix":
        fix_skins()
    elif cmd == "preview":
        if len(sys.argv) < 3:
            raise SystemExit("usage: standalone_skins.py preview <outdir>")
        build_previews(sys.argv[2])
    else:
        raise SystemExit(__doc__)
