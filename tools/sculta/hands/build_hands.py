"""Builds the slung hands + torch for CS19 in Blender from code, and exports one GLB + UV atlas regions.

  blender -b --factory-startup -P tools/sculta/hands/build_hands.py -- client/src/fps/hands
  python3 tools/sculta/hands/build_textures.py client/src/fps/hands

View space here is glTF/three camera space: +X right, +Y up, +Z toward the camera (forward is -Z), metres.
All geometry is authored in that space; Blender receives (x, -z, y) and its glTF exporter turns it back.
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from layout import uv as reg_uv

TAU = math.pi * 2


def unit(v):
    v = np.asarray(v, dtype=np.float64)
    n = np.linalg.norm(v)
    return v / (n if n > 1e-12 else 1.0)


def rot(v, axis, ang):
    axis = unit(axis)
    v = np.asarray(v, dtype=np.float64)
    c, s = math.cos(ang), math.sin(ang)
    return v * c + np.cross(axis, v) * s + axis * np.dot(axis, v) * (1 - c)


def catmull(ctrl, n=8):
    pts = np.asarray(ctrl, dtype=np.float64)
    if len(pts) < 2:
        return pts.copy()
    P = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        for k in range(n):
            t = k / n; t2 = t * t; t3 = t2 * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(pts[-1])
    return np.array(out)


def frame_M(x, y, z, o):
    x, y, z, o = unit(x), unit(y), unit(z), np.asarray(o, float)
    M = np.eye(4)
    M[:3, 0] = x; M[:3, 1] = y; M[:3, 2] = z; M[:3, 3] = o
    return M


def xf(M, p):
    p = np.asarray(p, float)
    return p @ M[:3, :3].T + M[:3, 3]


def xd(M, d):
    return np.asarray(d, float) @ M[:3, :3].T


class Soup:
    def __init__(self):
        self.v = []
        self.faces = []
        self.uvs = []

    def add(self, p):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.v) - 1

    def face(self, idx, uv):
        if len(set(idx)) < 3:
            return
        self.faces.append(tuple(int(i) for i in idx))
        self.uvs.append([(float(u), float(v)) for u, v in uv])


def frames(points, up_hint=(0, 1, 0)):
    P = np.asarray(points, dtype=np.float64)
    if len(P) < 2:
        P = np.vstack([P, P + [0, 1e-4, 0]])
    T = np.gradient(P, axis=0)
    T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12)
    N = np.zeros_like(P)
    hint = np.asarray(up_hint, dtype=np.float64)
    n = hint - T[0] * np.dot(hint, T[0])
    if np.linalg.norm(n) < 1e-6:
        hint = np.array([0, 0, 1.0]); n = hint - T[0] * np.dot(hint, T[0])
    n = unit(n); N[0] = n
    for i in range(1, len(P)):
        n = N[i - 1] - T[i] * np.dot(N[i - 1], T[i])
        if np.linalg.norm(n) < 1e-7:
            hint = np.array([0, 1.0, 0]); n = hint - T[i] * np.dot(hint, T[i])
        N[i] = unit(n)
    B = np.cross(T, N)
    return P, T, N, B


def add_cap(soup, ring, center, sign, region, radius=0.34):
    c = soup.add(center)
    sides = len(ring) - 1
    for j in range(sides):
        a = j / sides * TAU; b = (j + 1) / sides * TAU
        uvc = reg_uv(region, 0.5, 0.5)
        uva = reg_uv(region, 0.5 + radius * math.cos(a), 0.5 + radius * math.sin(a))
        uvb = reg_uv(region, 0.5 + radius * math.cos(b), 0.5 + radius * math.sin(b))
        if sign > 0:
            soup.face([c, ring[j], ring[j + 1]], [uvc, uva, uvb])
        else:
            soup.face([c, ring[j + 1], ring[j]], [uvc, uvb, uva])


def loft(soup, points, sec, sides, region, up_hint=(0, 1, 0), u0=0.0, u1=1.0, v0=0.0, v1=1.0, v_list=None,
         cap0=True, cap1=True, uv_s=None):
    """sec(i, a, j) -> (offset along N, offset along B). Points are ring centres."""
    P, T, N, B = frames(points, up_hint)
    R = len(P)
    vv = v_list if v_list is not None else [v0 + (v1 - v0) * (i / max(1, R - 1)) for i in range(R)]
    rings = []
    for i in range(R):
        ring = []
        for j in range(sides + 1):
            a = (j / sides) * TAU
            n, b = sec(i, a, j)
            ring.append(soup.add(P[i] + n * N[i] + b * B[i]))
        rings.append(ring)
    for i in range(R - 1):
        for j in range(sides):
            us = (u0 + (u1 - u0) * j / sides, u0 + (u1 - u0) * (j + 1) / sides)
            if uv_s is not None:
                us = (uv_s(i, j, 0, us[0]), uv_s(i, j, 1, us[1]))
            ua = reg_uv(region, us[0], vv[i]); ub = reg_uv(region, us[1], vv[i])
            uc = reg_uv(region, us[1], vv[i + 1]); ud = reg_uv(region, us[0], vv[i + 1])
            soup.face([rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]], [ua, ub, uc, ud])
    if cap0:
        add_cap(soup, rings[0], P[0], -1, region)
    if cap1:
        add_cap(soup, rings[-1], P[-1], 1, region)
    return rings


def ellipsoid(soup, center, rx, ry, rz, region, sides=10, rings=6):
    """View-space axis-aligned ellipsoid, for knuckle pads."""
    center = np.asarray(center, float)
    pts = np.linspace(-math.pi / 2 + 0.08, math.pi / 2 - 0.08, rings)
    lines = [center + [0, 0, 0]]
    # build as loft around Y? Simpler lat-long sphere with custom vertices
    vid = []
    top = soup.add(center + [0, ry, 0])
    bot = soup.add(center - [0, ry, 0])
    for r in range(1, rings):
        lat = -math.pi / 2 + math.pi * r / rings
        row = []
        for j in range(sides):
            lon = TAU * j / sides
            p = center + [rx * math.cos(lat) * math.cos(lon), ry * math.sin(lat), rz * math.cos(lat) * math.sin(lon)]
            row.append(soup.add(p))
        vid.append(row)
    for j in range(sides):
        j2 = (j + 1) % sides
        a = TAU * j / sides; b = TAU * j2 / sides
        soup.face([top, vid[0][j], vid[0][j2]], [reg_uv(region, 0.5, 0.05), reg_uv(region, 0.5 + 0.3 * math.cos(a), 0.25), reg_uv(region, 0.5 + 0.3 * math.cos(b), 0.25)])
        soup.face([bot, vid[-1][j2], vid[-1][j]], [reg_uv(region, 0.5, 0.95), reg_uv(region, 0.5 + 0.3 * math.cos(b), 0.75), reg_uv(region, 0.5 + 0.3 * math.cos(a), 0.75)])
    for r in range(len(vid) - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            ua = reg_uv(region, 0.15 + 0.7 * j / sides, 0.15 + 0.7 * r / (len(vid) - 1))
            ub = reg_uv(region, 0.15 + 0.7 * (j + 1) / sides, 0.15 + 0.7 * r / (len(vid) - 1))
            uc = reg_uv(region, 0.15 + 0.7 * (j + 1) / sides, 0.15 + 0.7 * (r + 1) / (len(vid) - 1))
            ud = reg_uv(region, 0.15 + 0.7 * j / sides, 0.15 + 0.7 * (r + 1) / (len(vid) - 1))
            soup.face([vid[r][j], vid[r][j2], vid[r + 1][j2], vid[r + 1][j]], [ua, ub, uc, ud])


def ribbon(soup, pts, normals, width, region, lift=0.0012, closed=False, v_range=(0.06, 0.94)):
    """A thin raised seam strip along pts. u runs along the strip (texture height), v across it."""
    P = np.asarray(pts, float); Nn = np.asarray(normals, float)
    T = np.gradient(P, axis=0); T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12)
    S = np.cross(T, Nn); S /= np.maximum(np.linalg.norm(S, axis=1, keepdims=True), 1e-12)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); L /= max(1e-9, L[-1])
    left = []; right = []
    for i in range(len(P)):
        c = P[i] + Nn[i] * lift
        left.append(soup.add(c - S[i] * width * 0.5)); right.append(soup.add(c + S[i] * width * 0.5))
    for i in range(len(P) - 1):
        v0 = v_range[0] + (v_range[1] - v_range[0]) * L[i]; v1 = v_range[0] + (v_range[1] - v_range[0]) * L[i + 1]
        ua = reg_uv(region, 0.10, v0); ub = reg_uv(region, 0.90, v0); uc = reg_uv(region, 0.90, v1); ud = reg_uv(region, 0.10, v1)
        soup.face([left[i], right[i], right[i + 1], left[i + 1]], [ua, ub, uc, ud])


def box(soup, center, ax, ay, az, hx, hy, hz, region, M=None, u0=0.05, v0=0.05, u1=0.95, v1=0.95):
    """Small bevelled-ish box in local axes (or M transform)."""
    c = np.asarray(center, float)
    ax, ay, az = unit(ax), unit(ay), unit(az)
    corners = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                p = c + ax * sx * hx + ay * sy * hy + az * sz * hz
                if M is not None:
                    p = xf(M, p)
                corners.append(soup.add(p))
    # index bits: sx=bit2, sy=bit1, sz=bit0
    idx = lambda sx, sy, sz: (sx * 4 + sy * 2 + sz)
    def uvface(axis, a, b, c2, d2):
        # planar uv across face
        return [reg_uv(region, u0 + (u1 - u0) * a, v0 + (v1 - v0) * b), reg_uv(region, u0 + (u1 - u0) * a, v0 + (v1 - v0) * c2),
                reg_uv(region, u0 + (u1 - u0) * d2, v0 + (v1 - v0) * c2), reg_uv(region, u0 + (u1 - u0) * d2, v0 + (v1 - v0) * b)]
    faces = [
        ([0, 1, 3, 2], (0, 0, 1, 1)), ([4, 6, 7, 5], (0, 0, 1, 1)),
        ([0, 4, 5, 1], (0, 0, 1, 1)), ([2, 3, 7, 6], (0, 0, 1, 1)),
        ([0, 2, 6, 4], (0, 0, 1, 1)), ([1, 5, 7, 3], (0, 0, 1, 1)),
    ]
    for ids, (a, b, cc, d) in faces:
        soup.face([corners[k] for k in ids], uvface(0, a, b, cc, d))


def superellipse(w, t, n=2.6, a=0.0):
    c, s = math.cos(a), math.sin(a)
    return (w * (1 if c >= 0 else -1) * abs(c) ** (2.0 / n), t * (1 if s >= 0 else -1) * abs(s) ** (2.0 / n))


def smooth_profile(vals, t):
    return float(np.interp(t, np.linspace(0, 1, len(vals)), vals))


# --------------------------------------------------------------------------- right hand
def build_right(soup):
    # Local hand frame: wrist at origin, +Y fingers, +Z back of hand, right hand thumb -X.
    y_ax = unit([-0.62, 0.42, -0.66])
    z_ax = unit([-0.20, 0.55, 0.81])
    z_ax = unit(z_ax - y_ax * np.dot(z_ax, y_ax))
    x_ax = np.cross(y_ax, z_ax)
    origin = np.array([0.352, -0.208, -0.486])
    M = frame_M(x_ax, y_ax, z_ax, origin)
    region = 'leather_r'

    # palm / back body
    ys = [-0.050, -0.030, -0.005, 0.020, 0.048, 0.072, 0.088, 0.098]
    wx = [0.029, 0.031, 0.034, 0.038, 0.0415, 0.041, 0.038, 0.031]
    tz = [0.023, 0.024, 0.0235, 0.0225, 0.021, 0.019, 0.017, 0.013]
    pts = xf(M, np.array([[0, y, 0] for y in ys]))
    def body_sec(i, a, j):
        return superellipse(wx[i], tz[i], 2.7, a)
    vv = [(ys[i] + 0.05) / 0.148 for i in range(len(ys))]
    loft(soup, pts, body_sec, 26, region, up_hint=xd(M, [1, 0, 0]), v_list=vv, cap0=True, cap1=True)

    # knuckle pads on the back
    for kx in (-0.029, -0.010, 0.010, 0.029):
        c = xf(M, [kx, 0.085, 0.0145])
        ellipsoid(soup, c, 0.0105, 0.0105, 0.0062, region, sides=10, rings=5)

    # four fingers
    def finger(side_x, splay, lengths, bends, radii, y0=0.086, z0=-0.0045):
        p = np.array([side_x, y0, z0], float)
        d = unit([splay, 1.0, -0.06])
        path = [p.copy()]
        fracs = [0.0]
        total = sum(lengths)
        for L, b in zip(lengths, bends):
            steps = 4
            for _ in range(steps):
                d = unit(rot(d, [-1, 0, 0], b / steps))
                p = p + d * (L / steps)
                path.append(p.copy()); fracs.append(fracs[-1] + L / steps / total)
        # rounded tip
        for k, shrink in enumerate([0.86, 0.62, 0.34]):
            p = p + d * (0.0032 if k == 0 else 0.0022)
            path.append(p.copy()); fracs.append(min(1.0, fracs[-1] + 0.04))
        r = []
        joints = [0.36, 0.68]
        for f in fracs:
            base = radii[0] + (radii[1] - radii[0]) * f
            bulge = 1.0 + 0.055 * sum(math.exp(-((f - j) / 0.055) ** 2) for j in joints)
            r.append(base * bulge)
        for k in range(1, 4):
            r[-k] = r[-k] * [0.95, 0.74, 0.45][k - 1]
        base_pts = xf(M, np.array(path))
        def sec(i, a, j, rr=r):
            return (rr[i] * 1.02 * math.cos(a), rr[i] * 0.92 * math.sin(a))
        loft(soup, base_pts, sec, 10, region, up_hint=xd(M, [1, 0, 0]), cap0=True, cap1=True)

    finger(-0.0295, -0.075, [0.031, 0.024, 0.018], [0.30, 0.52, 0.33], [0.0108, 0.0086])
    finger(-0.0100, -0.015, [0.034, 0.027, 0.019], [0.34, 0.58, 0.35], [0.0110, 0.0088])
    finger(0.0105, 0.040, [0.032, 0.025, 0.018], [0.38, 0.60, 0.37], [0.0107, 0.0085])
    finger(0.0300, 0.105, [0.025, 0.020, 0.015], [0.43, 0.64, 0.39], [0.0098, 0.0079])

    # thumb: curve from the heel, lying relaxed along the index side
    ctrl = np.array([[-0.028, 0.022, -0.006], [-0.043, 0.032, -0.012], [-0.053, 0.047, -0.021], [-0.059, 0.064, -0.029], [-0.061, 0.082, -0.036], [-0.060, 0.094, -0.041]])
    path = catmull(ctrl, n=4)
    rr = np.linspace(0.0132, 0.0088, len(path))
    rr[-3:] *= np.array([0.98, 0.82, 0.52])
    # embed base deeper into the palm
    pts = xf(M, path)
    def thumb_sec(i, a, j, rr=rr):
        return (rr[i] * 1.03 * math.cos(a), rr[i] * 0.90 * math.sin(a))
    loft(soup, pts, thumb_sec, 10, region, up_hint=xd(M, [0, 0, 1]), cap0=True, cap1=True)

    # cuff band and strap
    cys = [-0.056, -0.046, -0.030, -0.012, -0.004]
    cpt = xf(M, np.array([[0, y, 0] for y in cys]))
    cwx = [0.032, 0.037, 0.038, 0.036, 0.034]
    ctz = [0.025, 0.029, 0.030, 0.028, 0.026]
    def cuff_sec(i, a, j):
        return superellipse(cwx[i], ctz[i], 2.5, a)
    loft(soup, cpt, cuff_sec, 24, 'cuff', up_hint=xd(M, [1, 0, 0]), v_list=[0.05 + 0.9 * i / (len(cys) - 1) for i in range(len(cys))], cap0=True, cap1=True)

    # closure strap across the back of the cuff with a small metal buckle
    sy = -0.029
    st_pts = []
    for t in np.linspace(0, 1, 7):
        x = -0.030 + 0.060 * t
        z = ctz[2] * (1 - (abs(x) / cwx[2]) ** 2.5) ** (1 / 2.5) + 0.0035
        st_pts.append(xf(M, [x, sy, z]))
    nrm = xd(M, [0, 0, 1])
    ribbon(soup, st_pts, np.tile(nrm, (len(st_pts), 1)), 0.016, 'cuff', lift=0.002, v_range=(0.06, 0.94))
    # buckle: four bars
    bc = xf(M, [0.012, sy, ctz[2] * 0.97 + 0.0045])
    bx = xd(M, [1, 0, 0]); by = xd(M, [0, 1, 0]); bz = xd(M, [0, 0, 1])
    for ox, oy, hx, hy in ((0, 0.0095, 0.011, 0.0016), (0, -0.0095, 0.011, 0.0016), (-0.011, 0, 0.0016, 0.010), (0.011, 0, 0.0016, 0.010)):
        box(soup, bc + bx * ox + by * oy, bx, by, bz, hx, hy, 0.0016, 'torch_bezel')

    # seams along the back of the hand
    for xs in (-0.023, 0.023):
        sp = []
        for y in np.linspace(0.004, 0.080, 8):
            w = smooth_profile(wx, (y + 0.05) / 0.148); t = smooth_profile(tz, (y + 0.05) / 0.148)
            z = t * (1 - min(0.98, abs(xs) / w) ** 2.7) ** (1 / 2.7) + 0.0012
            sp.append(xf(M, [xs, y, z]))
        ribbon(soup, sp, np.tile(nrm, (len(sp), 1)), 0.0042, 'seam', lift=0.0006)

    # sleeve: wet canvas running from the cuff out of the bottom-right corner
    wrist = xf(M, [0, -0.040, 0])
    back_dir = unit(xd(M, [0, -1, 0]) + np.array([0.18, -0.16, 0.06]))
    elbow = wrist + back_dir * 0.42 + np.array([0.02, -0.05, -0.01])
    ctrl = np.array([wrist + back_dir * (-0.005), wrist + back_dir * 0.08, wrist + back_dir * 0.20 + [0.012, -0.025, 0], wrist + back_dir * 0.32 + [0.03, -0.05, 0], elbow])
    path = catmull(ctrl, n=5)
    n = len(path)
    def sleeve_sec(i, a, j):
        t = i / (n - 1)
        w = 0.040 + 0.020 * t; th = 0.035 + 0.017 * t
        fold = 1.0 + 0.065 * math.sin(t * 26 + 2.1 * math.sin(a * 2 + 0.4) + a) * (0.35 + 0.65 * (1 - t) ** 2) + 0.045 * math.sin(t * 15 + a * 3 + 1.1) * (1 - t)
        r = [w * math.cos(a) * fold, th * math.sin(a) * fold]
        # gravity flattening of the lower side slightly
        return (r[0], r[1])
    loft(soup, path, sleeve_sec, 16, 'canvas_r', up_hint=xd(M, [1, 0, 0]), cap0=True, cap1=True)


# --------------------------------------------------------------------------- torch + left hand
def build_torch_and_left(soup):
    T0 = np.array([-0.300, -0.215, -0.440])
    T1 = np.array([-0.200, -0.150, -0.620])
    D = unit(T1 - T0); L = float(np.linalg.norm(T1 - T0))
    R = unit(np.cross(D, [0, 1, 0])); U = unit(np.cross(R, D))
    TS = 0.88  # barrel radii: a believable 38 mm torch, not a log
    def at(d): return T0 + D * d

    # ---- torch: tail cap
    ds = np.array([0.000, 0.003, 0.015, 0.018]); rr = np.array([0.012, 0.0185, 0.0205, 0.0208]) * TS
    pts = np.array([at(d) for d in ds])
    def cap_sec(i, a, j): return (rr[i] * math.cos(a), rr[i] * math.sin(a))
    loft(soup, pts, cap_sec, 22, 'torch_dark', up_hint=U, cap0=True, cap1=False, v_list=[0.05, 0.12, 0.75, 0.9])

    # ---- torch: knurled aluminium barrel (texture bands do smooth shoulders / knurled grip)
    ds = np.array([0.018, 0.035, 0.058, 0.075, 0.100, 0.122, 0.145, 0.160, 0.176])
    rr = np.array([0.0208, 0.0212, 0.0212, 0.0220, 0.0221, 0.0222, 0.0221, 0.0220, 0.0222]) * TS
    pts = np.array([at(d) for d in ds])
    def barrel_sec(i, a, j): return (rr[i] * math.cos(a), rr[i] * math.sin(a))
    loft(soup, pts, barrel_sec, 28, 'torch_body', up_hint=U, cap0=False, cap1=False, v_list=[(d - 0.018) / 0.158 for d in ds])

    # ---- switch on the camera-facing side
    sdir = unit(0.62 * R + 0.36 * U)
    tdir = unit(np.cross(D, sdir))
    sw_c = at(0.096) + sdir * 0.0228 * TS
    sw_pts = [sw_c + D * (-0.016 + 0.032 * k / 5) for k in range(6)]
    prof = [0.55, 0.9, 1.0, 1.0, 0.9, 0.55]
    def sw_sec(i, a, j):
        r = prof[i]
        return (0.0105 * r * math.cos(a), 0.0052 * r * math.sin(a))
    loft(soup, np.array(sw_pts), sw_sec, 12, 'torch_dark', up_hint=tdir, cap0=True, cap1=True, v_list=[0.16 + 0.55 * k / 5 for k in range(6)])

    # ---- bezel: flared, slightly fluted at the front
    ds = np.array([0.176, 0.184, 0.194, 0.206, 0.218, 0.228, 0.236, 0.239])
    rr = np.array([0.0222, 0.0238, 0.0262, 0.0292, 0.0318, 0.0338, 0.0342, 0.0326]) * TS
    pts = np.array([at(d) for d in ds])
    def bezel_sec(i, a, j):
        flute = 1.0 + 0.035 * math.cos(8 * a) if i >= 4 else 1.0
        return (rr[i] * flute * math.cos(a), rr[i] * flute * math.sin(a))
    loft(soup, pts, bezel_sec, 32, 'torch_bezel', up_hint=U, cap0=False, cap1=False, v_list=[(d - 0.176) / 0.063 for d in ds])

    # ---- lens: shallow convex dome, hot in the middle
    lrings = [(0.0245 * TS, 0.2265), (0.0225 * TS, 0.2290), (0.0185 * TS, 0.2320), (0.0125 * TS, 0.2345), (0.0060 * TS, 0.2360)]
    sides = 28
    cidx = soup.add(at(0.2365))
    rings = []
    for r, d in lrings:
        row = []
        for j in range(sides):
            a = TAU * j / sides
            row.append(soup.add(at(d) + (math.cos(a) * R + math.sin(a) * U) * r))
        rings.append(row)
    def lens_uv(r, a):
        return reg_uv('lens', 0.5 + 0.46 * (r / (0.0245 * TS)) * math.cos(a), 0.5 + 0.46 * (r / (0.0245 * TS)) * math.sin(a))
    uvc = reg_uv('lens', 0.5, 0.5)
    for j in range(sides):
        j2 = (j + 1) % sides
        soup.face([cidx, rings[0][j], rings[0][j2]], [uvc, lens_uv(0.0060 * TS, TAU * j / sides), lens_uv(0.0060 * TS, TAU * j2 / sides)])
    for i in range(len(rings) - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            soup.face([rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]],
                      [lens_uv(lrings[i][0], TAU * j / sides), lens_uv(lrings[i + 1][0], TAU * j / sides),
                       lens_uv(lrings[i + 1][0], TAU * j2 / sides), lens_uv(lrings[i][0], TAU * j2 / sides)])

    # ---- glowing rim ring just inside the bezel lip: visible from behind as a warm edge when the torch is on
    gr_a, gr_b = 0.0300, 0.0314
    gd0, gd1 = 0.2290, 0.2365
    ring_a = [soup.add(at(gd0) + (math.cos(TAU * j / sides) * R + math.sin(TAU * j / sides) * U) * gr_a) for j in range(sides)]
    ring_b = [soup.add(at(gd0) + (math.cos(TAU * j / sides) * R + math.sin(TAU * j / sides) * U) * gr_b) for j in range(sides)]
    ring_c = [soup.add(at(gd1) + (math.cos(TAU * j / sides) * R + math.sin(TAU * j / sides) * U) * gr_b) for j in range(sides)]
    ring_d = [soup.add(at(gd1) + (math.cos(TAU * j / sides) * R + math.sin(TAU * j / sides) * U) * gr_a) for j in range(sides)]
    def glow_uv(j, k):
        a = TAU * j / sides
        return reg_uv('lens', 0.5 + 0.27 * math.cos(a) + 0.03 * (k - 0.5), 0.5 + 0.27 * math.sin(a) + 0.03 * (k - 0.5))
    for j in range(sides):
        j2 = (j + 1) % sides
        soup.face([ring_a[j], ring_a[j2], ring_b[j2], ring_b[j]], [glow_uv(j, 0), glow_uv(j2, 0), glow_uv(j2, 1), glow_uv(j, 1)])
        soup.face([ring_b[j], ring_b[j2], ring_c[j2], ring_c[j]], [glow_uv(j, 0), glow_uv(j2, 0), glow_uv(j2, 1), glow_uv(j, 1)])
        soup.face([ring_c[j], ring_c[j2], ring_d[j2], ring_d[j]], [glow_uv(j, 0), glow_uv(j2, 0), glow_uv(j2, 1), glow_uv(j, 1)])
        soup.face([ring_d[j], ring_d[j2], ring_a[j2], ring_a[j]], [glow_uv(j, 0), glow_uv(j2, 0), glow_uv(j2, 1), glow_uv(j, 1)])

    # ---- tail lanyard loop
    # small torus hanging from the tail cap on the U side
    lc = at(0.006) - U * 0.024
    tor_pts = []
    for k in range(10):
        a = TAU * k / 10
        tor_pts.append(lc + U * (math.sin(a) * 0.010) + D * (math.cos(a) * 0.003))
    tor_path = np.array(tor_pts + [tor_pts[0]])
    def lany_sec(i, a, j): return (0.0022 * math.cos(a), 0.0022 * math.sin(a))
    loft(soup, tor_path, lany_sec, 8, 'torch_dark', up_hint=R, cap0=False, cap1=False)

    # ---- left hand wrapped round the torch
    grip_d = 0.094
    C = at(grip_d)
    palm_dir = unit(-0.64 * R - 0.54 * U)
    wrap_dir = unit(np.cross(palm_dir, D))
    # radial direction at angle theta around the barrel, 0 = palm side, + = toward camera-facing side
    def rad(theta):
        return unit(math.cos(theta) * palm_dir + math.sin(theta) * wrap_dir)

    # palm pad shell following the barrel from theta -100 deg to +72 deg, axial +-0.048
    th_a, th_b = math.radians(-100), math.radians(72)
    n_th, n_d = 11, 9
    d0, d1 = grip_d - 0.050, grip_d + 0.050
    def r_out(th, u_d):
        # thicker in the middle of the palm, rounded at the edges
        edge = (u_d * (1 - u_d)) ** 0.35
        mid = 1.0 - ((th - (th_a + th_b) * 0.5) / ((th_b - th_a) * 0.62)) ** 2
        mid = max(0.0, mid) ** 0.45
        return (0.0225 + 0.006 + 0.014 * edge * mid) * TS
    outer = []; inner = []
    for id_ in range(n_d):
        u_d = id_ / (n_d - 1); d = d0 + (d1 - d0) * u_d; row_o = []; row_i = []
        for it in range(n_th + 1):
            th = th_a + (th_b - th_a) * it / n_th
            row_o.append(soup.add(at(d) + rad(th) * r_out(th, u_d)))
            row_i.append(soup.add(at(d) + rad(th) * 0.0228 * TS))
        outer.append(row_o); inner.append(row_i)
    for id_ in range(n_d - 1):
        for it in range(n_th):
            u0 = it / n_th; u1 = (it + 1) / n_th; v0 = id_ / (n_d - 1); v1 = (id_ + 1) / (n_d - 1)
            # outer surface (leather_l)
            soup.face([outer[id_][it], outer[id_][it + 1], outer[id_ + 1][it + 1], outer[id_ + 1][it]],
                      [reg_uv('leather_l', u0, v0), reg_uv('leather_l', u1, v0), reg_uv('leather_l', u1, v1), reg_uv('leather_l', u0, v1)])
            # inner surface (leather too, hidden against the torch)
            soup.face([inner[id_][it + 1], inner[id_][it], inner[id_ + 1][it], inner[id_ + 1][it + 1]],
                      [reg_uv('leather_l', u1, v0), reg_uv('leather_l', u0, v0), reg_uv('leather_l', u0, v1), reg_uv('leather_l', u1, v1)])
    # edge rims (axially at d0/d1 and angularly at th_a/th_b)
    for id_, flip in ((0, False), (n_d - 1, True)):
        for it in range(n_th):
            ids = [outer[id_][it], outer[id_][it + 1], inner[id_][it + 1], inner[id_][it]]
            us = [reg_uv('leather_l', it / n_th, 0.04), reg_uv('leather_l', (it + 1) / n_th, 0.04), reg_uv('leather_l', (it + 1) / n_th, 0.01), reg_uv('leather_l', it / n_th, 0.01)]
            if flip:
                ids.reverse(); us.reverse()
            soup.face(ids, us)
    for it, flip in ((0, False), (n_th, True)):
        for id_ in range(n_d - 1):
            ids = [outer[id_][it], outer[id_ + 1][it], inner[id_ + 1][it], inner[id_][it]]
            us = [reg_uv('leather_l', 0.04, id_ / (n_d - 1)), reg_uv('leather_l', 0.04, (id_ + 1) / (n_d - 1)), reg_uv('leather_l', 0.01, (id_ + 1) / (n_d - 1)), reg_uv('leather_l', 0.01, id_ / (n_d - 1))]
            if flip:
                ids.reverse(); us.reverse()
            soup.face(ids, us)

    # four fingers wrapping from the knuckle edge of the pad (theta ~ 52 deg) round the camera side
    def grip_finger(dd, th0, th1, r_base, r_tip, rad_scale=1.0):
        n = 17
        ths = np.linspace(math.radians(th0), math.radians(th1), n)
        pts = []
        for k, th in enumerate(ths):
            u = k / (n - 1)
            # leave the palm at its outer surface and settle just onto the barrel
            if u < 0.22:
                rr = 0.036 * TS + (0.0290 * TS - 0.036 * TS) * (u / 0.22)
            else:
                rr = 0.0290 * TS - 0.0010 * math.sin((u - 0.22) / 0.78 * math.pi)
            if u > 0.86:
                rr -= 0.0015 * ((u - 0.86) / 0.14) ** 2
            d = grip_d + dd + 0.0035 * u
            pts.append(at(d) + rad(th) * rr * rad_scale)
        # rounded tip
        last_dir = unit(pts[-1] - pts[-2])
        for k, sc in enumerate((0.90, 0.70, 0.42)):
            pts.append(pts[-1] + last_dir * 0.0022)
        pts = np.array(pts)
        rr = []
        joints = [0.25, 0.62]
        for k in range(len(pts)):
            u = min(1.0, k / (n - 1))
            r = r_base + (r_tip - r_base) * u
            bulge = 1.0 + 0.05 * sum(math.exp(-((u - j) / 0.05) ** 2) for j in joints)
            rr.append(r * bulge)
        rr[-3:] = [rr[-3] * 0.88, rr[-4] * 0.68, rr[-5] * 0.42]
        def sec(i, a, j, rr=rr):
            return (rr[i] * 0.94 * math.cos(a), rr[i] * 1.02 * math.sin(a))
        loft(soup, pts, sec, 10, 'leather_l', up_hint=D, cap0=True, cap1=True)

    grip_finger(0.034, 46, 172, 0.0102, 0.0082)
    grip_finger(0.0115, 48, 179, 0.0104, 0.0084)
    grip_finger(-0.0115, 48, 173, 0.0101, 0.0081)
    grip_finger(-0.034, 46, 158, 0.0092, 0.0075)

    # thumb wraps the other way round the left/top side, near the index
    ths = np.linspace(math.radians(-66), math.radians(-146), 12)
    tpts = []
    for k, th in enumerate(ths):
        u = k / (len(ths) - 1)
        rr = (0.0345 + 0.0018 * math.sin(u * math.pi) - 0.002 * u * u) * TS
        tpts.append(at(grip_d + 0.034 - 0.004 * u) + rad(th) * rr)
    tdir = unit(tpts[-1] - tpts[-2])
    for sc in (0.90, 0.70, 0.42):
        tpts.append(tpts[-1] + tdir * 0.0025)
    tpts = np.array(tpts)
    tr = np.linspace(0.0128, 0.0092, len(tpts))
    tr[-3:] = [tr[-3] * 0.92, tr[-4] * 0.74, tr[-5] * 0.46]
    def tsec(i, a, j):
        return (tr[i] * 0.98 * math.cos(a), tr[i] * 0.94 * math.sin(a))
    loft(soup, tpts, tsec, 10, 'leather_l', up_hint=D, cap0=True, cap1=True)

    # wrist / back of the left hand: from the heel of the palm pad down-left to the cuff
    heel = at(grip_d - 0.008) + rad(math.radians(-48)) * (0.036 * TS + 0.010)
    wrist = np.array([-0.305, -0.188, -0.440])
    fdir = unit(wrist - heel)
    elbow = wrist + fdir * 0.34 + np.array([-0.03, -0.07, 0.005])
    ctrl = np.array([heel, heel + fdir * 0.035, wrist - fdir * 0.035, wrist, wrist + fdir * 0.06])
    path = catmull(ctrl[:4], n=5)
    n = len(path)
    def body_sec(i, a, j):
        t = i / (n - 1)
        w = 0.045 - 0.010 * t; th = 0.024 + 0.007 * t
        return superellipse(w, th, 2.4, a)
    loft(soup, path, body_sec, 22, 'leather_l', up_hint=D, cap0=True, cap1=True,
         v_list=[0.05 + 0.9 * i / (n - 1) for i in range(n)])

    # cuff band around the wrist and the canvas sleeve
    cuff0 = wrist - fdir * 0.020
    cuff1 = wrist + fdir * 0.052
    cpts = np.array([cuff0 + (cuff1 - cuff0) * k / 4 for k in range(5)])
    cw = [0.040, 0.044, 0.045, 0.044, 0.041]
    ct = [0.032, 0.034, 0.034, 0.033, 0.031]
    def lcuff_sec(i, a, j): return superellipse(cw[i], ct[i], 2.5, a)
    loft(soup, cpts, lcuff_sec, 24, 'cuff', up_hint=D, cap0=True, cap1=True, v_list=[0.05 + 0.9 * k / 4 for k in range(5)])

    # strap + buckle on the visible back of the left cuff
    back_out = palm_dir
    side_t = unit(np.cross(fdir, back_out))
    # ensure side across the wrist
    st_c = wrist + fdir * 0.018 + back_out * 0.034
    st_pts = [st_c + side_t * (-0.030 + 0.060 * k / 6) for k in range(7)]
    ribbon(soup, np.array(st_pts), np.tile(back_out, (len(st_pts), 1)), 0.016, 'cuff', lift=0.002, v_range=(0.06, 0.94))
    bc = st_c + side_t * 0.008 + back_out * 0.0015
    bx = side_t; by = unit(np.cross(back_out, side_t)); bz = back_out
    for ox, oy, hx, hy in ((0, 0.0095, 0.011, 0.0016), (0, -0.0095, 0.011, 0.0016), (-0.011, 0, 0.0016, 0.010), (0.011, 0, 0.0016, 0.010)):
        box(soup, bc + bx * ox + by * oy, bx, by, bz, hx, hy, 0.0016, 'torch_bezel')

    # seam along the back of the left hand
    sp = []
    for k in range(1, 9):
        t = k / 9
        pos = heel + (wrist - heel) * t + back_out * (0.021 + 0.003 * t)
        sp.append(pos)
    ribbon(soup, np.array(sp), np.tile(back_out, (len(sp), 1)), 0.0044, 'seam', lift=0.001)

    # sleeve
    s0 = wrist + fdir * 0.040
    ctrl = np.array([s0, s0 + fdir * 0.075, s0 + fdir * 0.17 + np.array([-0.018, -0.036, 0]), s0 + fdir * 0.26 + np.array([-0.036, -0.065, 0]), elbow])
    path = catmull(ctrl, n=5)
    n = len(path)
    def lsleeve_sec(i, a, j):
        t = i / (n - 1)
        w = 0.045 + 0.024 * t; th = 0.038 + 0.020 * t
        fold = 1.0 + 0.075 * math.sin(t * 25 + 2.0 * math.sin(a * 2 + 0.5) + a) * (0.35 + 0.65 * (1 - t) ** 2) + 0.05 * math.sin(t * 14 + a * 3 + 0.4) * (1 - t)
        return (w * math.cos(a) * fold, th * math.sin(a) * fold)
    loft(soup, path, lsleeve_sec, 16, 'canvas_l', up_hint=D, cap0=True, cap1=True)


def build(out_path):
    soup = Soup()
    build_right(soup)
    build_torch_and_left(soup)
    tris = sum(len(f) - 2 for f in soup.faces)
    xs = [v[0] for v in soup.v]; ys = [v[1] for v in soup.v]; zs = [v[2] for v in soup.v]
    print(f'hands: {len(soup.v)} vertices, {len(soup.faces)} faces, {tris} triangles, bounds x {min(xs):.2f}..{max(xs):.2f} y {min(ys):.2f}..{max(ys):.2f} z {min(zs):.2f}..{max(zs):.2f}')
    if tris > 12000:
        raise SystemExit(f'too many triangles: {tris} > 12000')

    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('gloves')
    bl_verts = [(x, -z, y) for (x, y, z) in soup.v]
    me.from_pydata(bl_verts, [], soup.faces)
    me.update()
    uv_layer = me.uv_layers.new(name='UVMap')
    for pi, poly in enumerate(me.polygons):
        uvs = soup.uvs[pi]
        for k, li in enumerate(poly.loop_indices):
            if k < len(uvs):
                u, v = uvs[k]
                uv_layer.data[li].uv = (u, 1.0 - v)
                poly.use_smooth = True
    mat = bpy.data.materials.new('hands')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (0.12, 0.10, 0.08, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.7
    me.materials.append(mat)
    obj = bpy.data.objects.new('hands', me)
    bpy.context.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_normals=True, export_texcoords=True, export_materials='EXPORT',
                              export_cameras=False, export_lights=False, export_extras=False)
    print('wrote', out_path, os.path.getsize(out_path) // 1024, 'KB')


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out_dir = args[0] if args else 'client/src/fps/hands'
    build(os.path.join(out_dir, 'gloves.glb'))
