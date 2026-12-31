# What the first three haunters are carved with (CS15): a face as a grid that is pushed and scratched like clay, bodies and hands as blended
# distance fields that Sculta thins out, and the painting of both into one atlas. Used by confessor.py, spindle.py and seamstress.py:
#   python3 tools/sculta/haunters/confessor.py
# Metres, Y up, the face looks along +Z: the way three.js wants it. Atlas 1024: the face above, three strips below (skin, cloth, wet).
import json, os, struct, subprocess, tempfile
import numpy as np
GDQ_FFMPEG = {**os.environ, 'GDQ_PROJECT': 'horror', 'GDQ_CLASS': 'cpu'}

HERE = os.path.dirname(os.path.abspath(__file__)); ASSETS = os.path.join(HERE, '../../../client/src/assets/monsters')
W = 1024; FACE_H = 800
# x0, y0, x1, y1 in pixels of the atlas, with room around them for the smaller mip levels.
STRIP = {'skin': (12, 820, 500, 1012), 'cloth': (524, 820, 788, 1012), 'wet': (812, 820, 1012, 1012)}
PER_M = {'skin': 1900.0, 'cloth': 700.0, 'wet': 2200.0}

# ---------- numbers ----------
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, k): return a * (1 - k) + b * k
def lin(c): c = np.asarray(c, float); return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def rgb(h): return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0
def _hash(x, y, z, s):
    h = (x.astype(np.uint32) * np.uint32(374761393)) ^ (y.astype(np.uint32) * np.uint32(668265263)) ^ (z.astype(np.uint32) * np.uint32(2147483647)) ^ np.uint32(s * 69069 + 1)
    h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177); h = (h ^ (h >> np.uint32(16))) * np.uint32(2246822519); return ((h ^ (h >> np.uint32(13))) & np.uint32(0xffffff)).astype(np.float32) / 16777215.0
def noise(x, y, z=0.0, s=0):
    """Value noise, -1..1."""
    x, y, z = np.broadcast_arrays(np.asarray(x, np.float32), np.asarray(y, np.float32), np.asarray(z, np.float32)); o = 0; i = [np.floor(v).astype(np.int64) for v in (x, y, z)]; f = [v - np.floor(v) for v in (x, y, z)]; f = [v * v * (3 - 2 * v) for v in f]
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1): o = o + _hash(i[0] + a, i[1] + b, i[2] + c, s) * (f[0] if a else 1 - f[0]) * (f[1] if b else 1 - f[1]) * (f[2] if c else 1 - f[2])
    return o * 2 - 1
def fbm(x, y, z=0.0, n=4, s=0): return sum(noise(np.asarray(x) * 2 ** k + 7.3 * k, np.asarray(y) * 2 ** k, np.asarray(z) * 2 ** k, s + k) * 0.5 ** k for k in range(n)) / 1.6
def cells(x, y, s=0):
    """Distance to the nearest and the second nearest seed of a cell pattern: where they are equal, it cracks. And the luck of the cell, 0..1."""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64); f1 = np.full(np.shape(x), 9.0, np.float32); f2 = f1.copy(); zero = np.zeros_like(ix); who = f1 * 0
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            d = np.hypot(ix + a + _hash(ix + a, iy + b, zero, s) - x, iy + b + _hash(ix + a, iy + b, zero, s + 9) - y); who = np.where(d < f1, _hash(ix + a, iy + b, zero, s + 31), who); f2 = np.where(d < f1, f1, np.minimum(f2, d)); f1 = np.minimum(f1, d)
    return f1, f2, who
def blur(a, r):
    r = int(max(1, r))
    for _ in range(2):
        for ax in (0, 1): p = np.concatenate([np.repeat(np.take(a, [0], ax), r + 1, ax), a, np.repeat(np.take(a, [-1], ax), r, ax)], ax); c = np.cumsum(p, ax); n = a.shape[ax]; a = (np.take(c, np.arange(n) + 2 * r + 1, ax) - np.take(c, np.arange(n), ax)) / (2 * r + 1)
    return a
def spline(keys, t):
    """Catmull-Rom through evenly spaced keys (n, k), t 0..1."""
    k = np.asarray(keys, float); n = len(k) - 1; u = np.clip(t, 0, 1) * n; i = np.minimum(u.astype(int), n - 1); f = (u - i)[..., None]; g = lambda j: k[np.clip(j, 0, n)]; a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3)
unit = lambda v: v / np.maximum(1e-12, np.linalg.norm(v, axis=-1, keepdims=True))

# ---------- brushes: A = metres along the skin to the side, Y = height ----------
def dab(A, Y, a, y, sa, sy, rot=0.0, p=2.0):
    """A soft thumb. p > 2 has a flat middle and a steeper edge."""
    c, s = np.cos(rot), np.sin(rot); u = ((A - a) * c + (Y - y) * s) / sa; v = (-(A - a) * s + (Y - y) * c) / sy; return np.exp(-(u * u + v * v) ** (p / 2))
def line(A, Y, pts, w, w1=None, soft=2.0):
    """A stroke along points; its width goes from w to w1."""
    o = np.zeros(np.shape(A), np.float32); n = len(pts) - 1
    for i in range(n):
        (a, b), (c, d) = pts[i], pts[i + 1]; dx, dy = c - a, d - b; t = np.clip(((A - a) * dx + (Y - b) * dy) / (dx * dx + dy * dy + 1e-12), 0, 1); r = np.hypot(A - a - t * dx, Y - b - t * dy); ww = mix(w, w if w1 is None else w1, (i + t) / n); o = np.maximum(o, np.exp(-(r / ww) ** soft))
    return o

# ---------- the face ----------
class Face:
    """up: rows (y, front z, half width, centre z, back depth) from the crown to the lips; low: from the lips to the end of the neck.
    corner = angle of the corners of the mouth. curve(th) lifts the line of the mouth. gap = (above, below): how much of the skin beside the lips is missing, 0..1. chin: between these rows of `low` the jaw lets go of the skin."""
    SPLIT = (0.0, 0.52, 0.55, 0.58, 1.0)
    def __init__(s, up, low, corner, curve, gap, sculpt, wc=0.35, cols=96, rows=(46, 3, 3, 40), arc=0.075, chin=(0.50, 0.80)):
        s.up, s.low, s.corner, s.curve, s.gap, s.sculpt, s.wc, s.cols, s.rows, s.arc, s.chin = up, low, corner, curve, gap, sculpt, wc, cols, rows, arc, chin
    @staticmethod
    def angle(u): q = 2 * np.asarray(u) - 1; return np.pi * (0.52 * q + 0.48 * q ** 3)
    def mouth(s, th): return np.sqrt(np.clip(1 - (th / s.corner) ** 2, 0, 1))
    def base(s, th, t, low):
        k = spline(s.low if low else s.up, t); y, zf, w, zs, zb = [k[..., i] for i in range(5)]; c, n = np.cos(th), np.sin(th); d = np.where(c > 0, zf - zs, zb); near = np.exp(-((t if low else 1 - t) / 0.24) ** 2)
        return np.stack([w * np.sign(n) * np.abs(n) ** 0.92, y + s.curve(th) * near, zs + d * np.sign(c) * np.abs(c) ** 0.92], -1), y
    def piece(s, k, th, t):
        """One of upper skin, inside of the upper lip, inside of the lower lip, lower skin on a grid of th (columns) and t (rows, 0..1)."""
        T, H = np.meshgrid(t, th, indexing='ij'); m = s.mouth(H); low = k > 1
        if k in (0, 3): q = T * (1 - s.gap[0](H) * m) if k == 0 else s.gap[1](H) * m + T * (1 - s.gap[1](H) * m)
        else: q = np.full(T.shape, 0.0); q = 1 - s.gap[0](H) * m if k == 1 else s.gap[1](H) * m
        # The lips are pushed with the skin around them, so the derivative is taken on a small patch of its own.
        def raw(h, v): return s.base(h, v, low)[0]
        e = 2e-3; P, y0 = s.base(H, q, low); N = unit(np.cross(raw(H + e, q) - raw(H - e, q), raw(H, np.clip(q - e, 0, 1)) - raw(H, np.clip(q + e, 0, 1)))); N = np.where(np.isfinite(N), N, 0)
        A = H * s.arc; out = s.sculpt(dict(A=A, Y=P[..., 1], y=y0, th=H, q=q, low=low, m=m, x=P[..., 0], front=sm(-0.1, 0.35, np.cos(H)), lip=np.exp(-((q if low else 1 - q) / 0.05) ** 2) * (np.abs(H) < s.corner * 1.1), kind=k))
        P = P + N * out['d'][..., None] + out.get('v', 0)
        if k in (1, 2):
            e = T if k == 1 else 1 - T; back = unit(np.stack([-P[..., 0], 0 * H, -np.maximum(P[..., 2], 0.01)], -1)); P = P + back * (0.016 * e * np.minimum(1, m * 2.5))[..., None]; P[..., 1] += (1 if k == 1 else -1) * 0.005 * np.sin(e * np.pi * 0.6) * m; out['h'] = out['h'] * (1 - e)
        # Skin of the lower jaw goes with it; in the corners it tears between the two.
        inside = np.abs(H) < s.corner; rim = np.where(inside, 0.0, s.wc * np.exp(-((np.abs(H) - s.corner) / 0.42) ** 2)); edge = np.clip(np.abs(H) / s.corner, 0, 1)
        if low: J = 1 - sm(1.15, 1.95, np.abs(H)); J = J * (1 - sm(*s.chin, q)); seam = np.where(inside, mix(s.wc, 1.0, np.sqrt(1 - edge ** 2)), rim); w = mix(seam, J, sm(0, 0.30, q))
        else: w = np.where(inside, s.wc * edge ** 5, rim) * (1 - sm(0, 0.42, 1 - q))
        return P, np.clip(w, 0, 1), dict(out, H=H, T=T, Y=P[..., 1], A=A, N=N, m=m)
    def mesh(s):
        th = s.angle(np.linspace(0, 1, s.cols + 1)); Ps, ws, vs = [], [], []
        for k in range(4): t = np.linspace(0, 1, s.rows[k] + 1); P, w, _ = s.piece(k, th, t); Ps.append(P); ws.append(w); vs.append(mix(s.SPLIT[k], s.SPLIT[k + 1], t))
        s.P = np.concatenate(Ps); s.w = np.concatenate(ws); s.v = np.concatenate(vs); s.u = np.linspace(0, 1, s.cols + 1); s.P[:, -1] = s.P[:, 0]; s.w[:, -1] = s.w[:, 0]; s.N = normals_grid(s); return s
    def paint(s):
        """Everything the grid is too coarse for, at the size of the atlas."""
        th = s.angle((np.arange(W) + 0.5) / W); v = (np.arange(FACE_H) + 0.5) / FACE_H; got = []
        for k in range(4):
            r = v[(v >= s.SPLIT[k]) & (v < s.SPLIT[k + 1])]; t = (r - s.SPLIT[k]) / (s.SPLIT[k + 1] - s.SPLIT[k]); P, _, o = s.piece(k, th, t); P = P + o['N'] * o['h'][..., None]; n = unit(np.cross(np.gradient(P, axis=1), -np.gradient(P, axis=0))); got.append((n, o['col'], o['rough'], o['d'] + o['h'], o.get('cav', np.ones(P.shape[:2]))))
        n, col, rough, H, cav = [np.concatenate([g[i] for g in got]) for i in range(5)]
        # The same frame the shader builds from the picture: along u, along v, and the smooth normal of the grid between them.
        ui, vi = (np.arange(W) + 0.5) / W * s.cols, np.interp(v, s.v, np.arange(len(s.v))); low = bil(s.N, ui, vi); du = bil(np.gradient(s.P, axis=1), ui, vi); dv = bil(np.gradient(s.P, axis=0), ui, vi)
        low = unit(low); T = unit(du - low * (du * low).sum(-1, keepdims=True)); B = np.cross(low, T); B *= np.sign((B * dv).sum(-1, keepdims=True) + 1e-12); t3 = np.stack([(n * T).sum(-1), (n * B).sum(-1), np.maximum(0.12, (n * low).sum(-1))], -1)
        ao = np.clip(1 - 26 * np.maximum(0, blur(H, 26) - H) - 60 * np.maximum(0, blur(H, 8) - H), 0.12, 1) * cav; return col * mix(0.42, 1, ao)[..., None], unit(t3), np.clip(rough, 0.03, 1), ao
def bil(a, x, y):
    i, j = np.clip(np.floor(y).astype(int), 0, a.shape[0] - 2), np.clip(np.floor(x).astype(int), 0, a.shape[1] - 2); fy, fx = (y - i)[:, None, None], (x - j)[None, :, None]
    return (a[i][:, j] * (1 - fx) + a[i][:, j + 1] * fx) * (1 - fy) + (a[i + 1][:, j] * (1 - fx) + a[i + 1][:, j + 1] * fx) * fy
def grid_tris(rows, cols):
    i, j = np.meshgrid(np.arange(rows - 1), np.arange(cols - 1), indexing='ij'); a = (i * cols + j).ravel(); return np.concatenate([np.stack([a, a + cols, a + cols + 1], 1), np.stack([a, a + cols + 1, a + 1], 1)])
def normals_grid(s):
    """As kit.ts does it: by area, and equal wherever two points are the same point. The two insides of the lips do not meet."""
    R, C = s.P.shape[:2]; p = s.P.reshape(-1, 3); f = grid_tris(R, C); cut = s.rows[0] + s.rows[1] + 1; f = f[(f[:, 0] // C != cut) & (f[:, 0] // C + 0 != cut)]; n = np.zeros_like(p); a = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    for k in range(3): np.add.at(n, f[:, k], a)
    _, inv = np.unique(np.round(p * 2e4).astype(int), axis=0, return_inverse=True); inv = inv.ravel(); g = np.zeros((inv.max() + 1, 3)); np.add.at(g, inv, n); return unit(g[inv]).reshape(R, C, 3)

# ---------- bodies: distance fields ----------
class Field:
    """Round bones with flesh between them. parts: (a, b, radius a, radius b, joint)."""
    def __init__(s, parts, k=0.008, rough=None): s.parts = [(np.array(a, float), np.array(b, float), ra, rb, j) for a, b, ra, rb, j in parts]; s.k = k; s.rough = rough
    def one(s, p, c): a, b, ra, rb, _ = c; d = b - a; t = np.clip(((p - a) @ d) / (d @ d + 1e-12), 0, 1); return np.linalg.norm(p - a - t[..., None] * d, axis=-1) - mix(ra, rb, t), t
    def at(s, p):
        o = np.zeros(p.shape[:-1]); lo = np.full(p.shape[:-1], 9.0)
        ds = [s.one(p, c)[0] for c in s.parts]
        for d in ds: lo = np.minimum(lo, d)
        for d in ds: o += np.exp(-np.minimum(60, (d - lo) / s.k))
        o = lo - s.k * np.log(o); return o + s.rough(p) if s.rough else o
    def mesh(s, h, tris):
        lo = np.min([np.minimum(c[0], c[1]) - max(c[2], c[3]) for c in s.parts], 0) - 3 * h; hi = np.max([np.maximum(c[0], c[1]) + max(c[2], c[3]) for c in s.parts], 0) + 3 * h; n = np.ceil((hi - lo) / h).astype(int) + 1; ax = [lo[i] + h * np.arange(n[i]) for i in range(3)]
        F = np.stack([s.at(np.stack(np.broadcast_arrays(x, ax[1][:, None], ax[2][None, :]), -1)) for x in ax[0]]); v, f = nets(F, lo, h)
        for _ in range(3): g, d = s.grad(v); v = v - g * d[:, None] * 0.8
        v, f = largest(v, f); v, f = thin(v, f, min(1.0, tris / len(f))); return v, f
    def grad(s, p, e=5e-4): d = s.at(p); return unit(np.stack([s.at(p + e * np.eye(3)[i]) - d for i in range(3)], -1)), d
    def weights(s, v, parent, reach=1.0):
        """The nearest bone, and around the joints also the next one: [n, 4] names and weights."""
        D, T = zip(*[s.one(v, c) for c in s.parts]); D, T = np.array(D), np.array(T); i = D.argmin(0); J = []; Wt = []
        for n in range(len(v)):
            a, b, ra, rb, j = s.parts[i[n]]; L = np.linalg.norm(b - a) + 1e-9; w = {j: 1.0}
            for q, c in enumerate(s.parts):
                if c[4] == j or not (parent.get(j) == c[4] or parent.get(c[4]) == j): continue
                at = a if parent.get(j) == c[4] else c[0]; r = (ra + rb) * reach; k = np.exp(-(np.linalg.norm(v[n] - at) / (r * 1.1 + 1e-9)) ** 2) * 0.9
                if D[q, n] < r * 1.5: w[c[4]] = max(w.get(c[4], 0), k)
            it = sorted(w.items(), key=lambda e: -e[1])[:4]; t = sum(e[1] for e in it); J.append([e[0] for e in it] + [it[0][0]] * (4 - len(it))); Wt.append([e[1] / t for e in it] + [0.0] * (4 - len(it)))
        return J, np.array(Wt)
    def wrap(s, v, name):
        """Along the bone and halfway round it and back: a strip of the atlas without a seam."""
        D, T = zip(*[s.one(v, c) for c in s.parts]); i = np.array(D).argmin(0); T = np.array(T); a = np.array([c[0] for c in s.parts])[i]; b = np.array([c[1] for c in s.parts])[i]; r = np.array([(c[2] + c[3]) / 2 for c in s.parts])[i]; t = T[i, np.arange(len(v))]; o = v - a - t[:, None] * (b - a); ang = np.abs(np.arctan2(o[:, 0], o[:, 2])); return fold(name, (v[:, 1] * 1.0 + v[:, 0] * 0.35), ang * np.maximum(r, 0.006))
def nets(F, lo, h):
    n = np.array(F.shape); s = F < 0; c = [s[a:n[0] - 1 + a, b:n[1] - 1 + b, d:n[2] - 1 + d] for a in (0, 1) for b in (0, 1) for d in (0, 1)]; tot = sum(x.astype(np.int8) for x in c); act = (tot > 0) & (tot < 8); idx = np.full(act.shape, -1, int); ii = np.argwhere(act); idx[act] = np.arange(len(ii)); acc = np.zeros((len(ii), 3)); cnt = np.zeros(len(ii))
    for ax in range(3):
        o = [i for i in range(3) if i != ax]
        for a in (0, 1):
            for b in (0, 1): p = ii.copy(); p[:, o[0]] += a; p[:, o[1]] += b; q = p.copy(); q[:, ax] += 1; f0, f1 = F[tuple(p.T)], F[tuple(q.T)]; x = (f0 < 0) != (f1 < 0); t = np.where(x, f0 / np.where(x, f0 - f1, 1), 0); pt = p.astype(float); pt[:, ax] += t; acc[x] += pt[x]; cnt[x] += 1
    v = lo + h * acc / cnt[:, None]; fs = []
    for ax in range(3):
        o = [(ax + 1) % 3, (ax + 2) % 3]; sl0 = [slice(1, -1)] * 3; sl0[ax] = slice(0, -1); sl1 = list(sl0); sl1[ax] = slice(1, None); a, b = s[tuple(sl0)], s[tuple(sl1)]; e = np.argwhere(a != b); inn = a[tuple(e.T)]; e = e + 1; e[:, ax] -= 1; g = lambda i, j: idx[tuple((e - np.eye(3, dtype=int)[o[0]] * i - np.eye(3, dtype=int)[o[1]] * j).T)]
        q = np.stack([g(1, 1), g(0, 1), g(0, 0), g(1, 0)], 1); q[~inn] = q[~inn][:, ::-1]; fs += [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    return v, np.concatenate(fs)
def largest(v, f):
    p = np.arange(len(v))
    while True:
        m = p[f].min(1); q = p.copy()
        for k in range(3): np.minimum.at(q, f[:, k], m)
        q = q[q]
        if (q == p).all(): break
        p = q
    keep = p == np.bincount(p).argmax(); at = np.cumsum(keep) - 1; f = f[keep[f].all(1)]; return v[keep], at[f]
def thin(v, f, ratio):
    """Sculta's own decimation: it keeps the mesh closed and the flat parts poor."""
    if ratio > 0.98: return v, f
    with tempfile.TemporaryDirectory() as d:
        with open(f'{d}/a.obj', 'w') as o: o.write(''.join('v %.6f %.6f %.6f\n' % tuple(p * 10) for p in v) + ''.join('f %d %d %d\n' % tuple(t + 1) for t in f))
        with open(f'{d}/a.sculta', 'w') as o: o.write(f'm = load("a.obj") | decimate(ratio={ratio:.4f})\n')
        r = subprocess.run(['sculta', 'eval', '--no-strict', '--allow-import-dir', d, '--scene', '--out', f'{d}/b.obj', f'{d}/a.sculta'], capture_output=True, text=True, cwd=d); assert os.path.exists(f'{d}/b.obj'), r.stdout + r.stderr
        V, F = [], []
        for l in open(f'{d}/b.obj'):
            if l.startswith('v '): V.append([float(x) / 10 for x in l.split()[1:4]])
            elif l.startswith('f '): F.append([int(x.split('/')[0]) - 1 for x in l.split()[1:4]])
        return np.array(V), np.array(F)

# ---------- pieces ----------
def fold(name, a, b):
    """Metres into a strip of the atlas, there and back again."""
    x0, y0, x1, y1 = STRIP[name]; tri = lambda p, n: np.abs((p / n) % 2 - 1) * n; return np.stack([(x0 + tri(np.asarray(a) * PER_M[name], x1 - x0)) / W, (y0 + tri(np.asarray(b) * PER_M[name], y1 - y0)) / W], -1)
class Part:
    """rig: which skeleton. mat: skin (the atlas) or a name kit.ts knows. joints: one name for all of it or (names, weights). mirror: made a second time for the other side."""
    def __init__(s, rig, mat, pos, tri, uv, col, joints, mirror=False): s.rig, s.mat, s.pos, s.tri, s.uv, s.joints, s.mirror = rig, mat, np.asarray(pos, float), np.asarray(tri, int), np.asarray(uv, float), joints, mirror; s.col = np.broadcast_to(np.asarray(col, float), (len(s.pos), 3)).copy()
def join(parts):
    a = parts[0]; n = 0; T = []
    for p in parts: T.append(p.tri + n); n += len(p.pos)
    J = a.joints if all(isinstance(p.joints, str) and p.joints == a.joints for p in parts) else (sum([[[p.joints] * 4] * len(p.pos) if isinstance(p.joints, str) else list(p.joints[0]) for p in parts], []), np.concatenate([np.tile([1.0, 0, 0, 0], (len(p.pos), 1)) if isinstance(p.joints, str) else p.joints[1] for p in parts]))
    return Part(a.rig, a.mat, np.concatenate([p.pos for p in parts]), np.concatenate(T), np.concatenate([p.uv for p in parts]), np.concatenate([p.col for p in parts]), J, a.mirror)
def tube(pts, rad, sides=6, flat=1.0, up=(0, 0, 1), tip=True, jitter=0.0, seed=0):
    """A sweep: rad per point, `flat` squeezes it along the normal. Returns positions, triangles and (length, angle) of every point."""
    p = np.asarray(pts, float); n = len(p); r = np.broadcast_to(np.asarray(rad, float), (n,)); t = unit(np.gradient(p, axis=0)); u = np.asarray(up, float); V = []; S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); L = []; rnd = np.random.RandomState(seed)
    x = unit(np.cross(t[0], u) if np.linalg.norm(np.cross(t[0], u)) > 1e-3 else np.cross(t[0], [1, 0, 0.1]))
    for i in range(n):
        x = unit(x - t[i] * (x @ t[i])); y = np.cross(t[i], x)
        for j in range(sides): a = 2 * np.pi * j / sides; q = 1 + jitter * (rnd.rand() - 0.5); V.append(p[i] + r[i] * q * (np.cos(a) * x + np.sin(a) * y * flat)); L.append((S[i], a))
    F = []
    for i in range(n - 1):
        for j in range(sides): a, b = i * sides + j, i * sides + (j + 1) % sides; F += [(a, b, b + sides), (a, b + sides, a + sides)]
    for i, o in ((0, -1), (n - 1, 1)) if tip else ():
        c = len(V); V.append(p[i] + t[i] * o * r[i] * 0.4); L.append((S[i], 0.0)); k = i * sides; F += [(c, k + (j + 1) % sides, k + j) if o < 0 else (c, k + j, k + (j + 1) % sides) for j in range(sides)]
    return np.array(V), np.array(F), np.array(L)
def strand(rig, joints, pts, rad, col, sides=6, strip='wet', mirror=False, col1=None, **k):
    """A tube as a finished part. col1 = its colour at the far end."""
    V, F, L = tube(pts, rad, sides, **k); f = (L[:, 0] / max(1e-9, L[:, 0].max()))[:, None]; c = np.asarray(col)[None] if col1 is None else mix(np.asarray(col)[None], np.asarray(col1)[None], f); return Part(rig, 'skin', V, F, fold(strip, L[:, 0] + abs(V[0][0]) * 3, np.abs(np.where(L[:, 1] > np.pi, 2 * np.pi - L[:, 1], L[:, 1])) * np.mean(rad)), c, joints, mirror)
def sheet(rig, mat, joints, P, uv, col):
    """A grid of points (rows, columns, 3) as cloth."""
    R, C = P.shape[:2]; c = np.broadcast_to(np.asarray(col, float), (R, C, 3)); return Part(rig, mat, P.reshape(-1, 3), grid_tris(R, C), uv.reshape(-1, 2), c.reshape(-1, 3), joints)
def hand(rig, side, wrist, fingers, palm, nail, tris, parent, h=0.0022, k=0.006, rough=None, col=lambda p: np.ones((len(p), 3)), forearm=None, ncol=(0.02, 0.016, 0.012), nr=0.9):
    """A left hand hanging down, the palm to the front. fingers: (root x, root y, (three lengths), radius, splay, bend towards the palm). Returns bones and parts."""
    w = np.asarray(wrist, float); bones = [(f'hand{side}', parent, w)]; up = {f'hand{side}': parent}; caps = []; nails = []
    for q in palm: caps.append((w + q[0], w + q[1], q[2], q[3], f'hand{side}'))
    if forearm is not None: caps += [(w + a, w + b, ra, rb, j) for a, b, ra, rb, j in forearm]
    for i, (x, y, z, ls, r, sp, be) in enumerate(fingers):
        at = w + [x, y, z]; d = np.array([np.sin(sp), -np.cos(sp), 0]); prev = f'hand{side}'
        for j, L in enumerate(ls):
            a = be[j]; q = unit(d * np.cos(a) + np.array([0, 0, 1]) * np.sin(a)); b = at + q * L; name = f'f{i}{"abc"[j]}{side}'; bones.append((name, prev, at)); up[name] = prev; r0 = r * (1 - 0.13 * j); caps += [(at, b, r0, r0 * 0.80, name), (at - q * r0 * 0.1, at + q * r0 * 0.1, r0 * 1.22, r0 * 1.22, name)]; at = b; prev = name
        n = [at - q * r * 0.5 + [0, 0, -r * 0.25], at + q * nail * 0.45 + [0, 0, -r * 0.2], at + q * nail * 0.85 + [0, 0, r * 0.25], at + q * nail + [0, 0, r * 0.6]]; nails.append(strand(rig, prev, n, [r * nr * 0.62, r * nr * 0.55, r * nr * 0.30, r * 0.04], ncol, 6, 'wet', True, flat=0.7))
    F = Field(caps, k, rough); v, f = F.mesh(h, tris); J = F.weights(v, up); return bones, [Part(rig, 'skin', v, f, F.wrap(v, 'skin'), col(v), J, True), join(nails)]
def teeth(rig, joint, at, sides=6, rings=5, strip='wet', blunt=0.05):
    """at: (root, tip, radius, bend vector, colour at the root, at the tip). blunt: what is left of the width at the tip."""
    out = []
    for i, (a, b, r, bend, c0, c1) in enumerate(at): a, b = np.asarray(a, float), np.asarray(b, float); t = np.linspace(0, 1, rings)[:, None]; p = mix(a, b, t) + np.asarray(bend) * (4 * t * (1 - t)); rad = r * np.interp(t[:, 0], [0, 0.25, 0.7, 1], [0.85, 1.0, max(0.66, blunt * 1.15), blunt]); out.append(strand(rig, joint, p, rad, c0, sides, strip, col1=c1, flat=0.75, seed=i, jitter=0.18))
    return join(out)

def ball(rig, joint, c, r, col, segs=16, rings=12, strip='wet', squash=(1, 1, 1)):
    """An eye: col(d) gives the colour for unit directions."""
    a, b = np.meshgrid(np.linspace(0, 2 * np.pi, segs + 1), np.linspace(0, np.pi, rings + 1)); d = np.stack([np.sin(b) * np.cos(a), np.sin(b) * np.sin(a), np.cos(b)], -1); p = np.asarray(c) + d * r * np.asarray(squash); t = grid_tris(rings + 1, segs + 1)
    return Part(rig, 'skin', p.reshape(-1, 3), t, fold(strip, d[..., 0].ravel() * r, d[..., 1].ravel() * r + 0.02), col(d.reshape(-1, 3)), joint)
def maw(rig, w, top, bot, z0, z1, col0=(0.10, 0.012, 0.010), rings=7, segs=16, drop=0.0, narrow=0.45):
    """The inside of a mouth: a bag that hangs between head and jaw and goes black before it ends."""
    R = []; J = []; Wt = []; C = []; at = (top + bot) / 2
    for i in range(rings + 1):
        k = i / rings; z = mix(z0, z1, k); a = w * mix(1, narrow, k ** 0.8); b = (top - bot) / 2 * mix(1, 0.75, k)
        for j in range(segs + 1): h = 2 * np.pi * j / segs; n = 1 + 0.10 * np.sin(5 * h + i * 2) * k; R.append((a * np.cos(h) * n, at - drop * k + b * np.sin(h) * n, z)); lo = float(sm(0.35, -0.35, np.array(np.sin(h)))) * (1 - 0.55 * k); J.append(['jaw', 'head', 'head', 'head']); Wt.append([lo, 1 - lo, 0, 0]); C.append(np.array(col0) * (1 - k) ** 2.2)
    n = len(R); R.append((0, at - drop, z1 - 0.004)); J.append(['head'] * 4); Wt.append([1, 0, 0, 0]); C.append(np.zeros(3)); T = grid_tris(rings + 1, segs + 1)[:, ::-1]; cap = np.array([(n, rings * (segs + 1) + j, rings * (segs + 1) + j + 1) for j in range(segs)]); P = np.array(R); return Part(rig, 'skin', P, np.concatenate([T, cap]), fold('wet', P[:, 0] + 0.05, P[:, 2] + P[:, 1]), np.array(C), (J, np.array(Wt)))
def arch(n, w, d, zc, spread=1.15): f = np.linspace(-spread, spread, n); return np.sin(f) * w / np.sin(min(spread, np.pi / 2)), zc + d * np.cos(f), f

# ---------- painting ----------
def strips(skin, cloth, wet):
    """The three strips below the face. Each function gets metres and returns colour, height and roughness."""
    H = W - FACE_H; col = np.zeros((H, W, 3)); n = np.zeros((H, W, 3)); n[..., 2] = 1; rough = np.full((H, W), 0.8)
    for name, fn, lo, hi in (('skin', skin, 0, 512), ('cloth', cloth, 512, 800), ('wet', wet, 800, W)):
        x, y = np.meshgrid(np.arange(lo, hi) / PER_M[name], np.arange(FACE_H, W) / PER_M[name]); c, h, r = fn(x, y); gy, gx = np.gradient(h, 1 / PER_M[name]); col[:, lo:hi] = c; n[:, lo:hi] = unit(np.stack([-gx, -gy, np.ones_like(gx)], -1)); rough[:, lo:hi] = r
    return col, n, rough, np.ones((H, W))
def webp(path, a, q):
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8); h, w = a.shape[:2]; subprocess.run(['gdq', 'exec', 'cpu', '--', 'ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-', '-c:v', 'libwebp', '-quality', str(q), '-compression_level', '6', path], input=a.tobytes(), check=True, env=GDQ_FFMPEG)
half = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
def maps(id, face, below, q=(80, 88, 78)):
    col, n, r, ao = [np.concatenate([a, b]) for a, b in zip(face, below)]; d = os.path.join(ASSETS, id); os.makedirs(d, exist_ok=True)
    webp(f'{d}/albedo.webp', col, q[0]); webp(f'{d}/normal.webp', unit(half(n)) * 0.5 + 0.5, q[1]); webp(f'{d}/orm.webp', half(np.stack([ao, r, np.zeros_like(r)], -1)), q[2])

# ---------- GLB ----------
def glb(id, face, rigs, parts, extra=None):
    """No normals (kit.ts works them out as this file does), positions in 16 bits, one mesh per part. The bones travel in the extras of the scene."""
    blob = bytearray(); views, acc, meshes, nodes = [], [], [], []
    def put(a, ctype, typ, norm=False, stride=0, target=34962, box=None):
        while len(blob) % 4: blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, **(dict(byteStride=stride) if stride else {}), **(dict(target=target) if target else {}))); blob.extend(a.tobytes()); acc.append(dict(bufferView=len(views) - 1, componentType=ctype, count=len(a), type=typ, **(dict(normalized=True) if norm else {}), **(box or {}))); return len(acc) - 1
    def place(p):
        lo, hi = p.min(0), p.max(0); c, s = (lo + hi) / 2, float((hi - lo).max() / 2); q = np.zeros((len(p), 4), np.int16); q[:, :3] = np.round((p - c) / s * 32767); return put(q, 5122, 'VEC3', True, 8, box=dict(min=[int(x) for x in q[:, :3].min(0)], max=[int(x) for x in q[:, :3].max(0)])), dict(translation=[float(x) for x in c], scale=[s, s, s])
    if face is not None: a, tr = place(face.P.reshape(-1, 3)); w = put(np.round(face.w.reshape(-1) * 255).astype(np.uint8), 5121, 'SCALAR', True, 0); meshes.append(dict(name='face', primitives=[dict(attributes=dict(POSITION=a, _JAW=w))])); nodes.append(dict(mesh=0, name='face', extras=dict(cols=face.cols + 1, cut=face.rows[0] + face.rows[1] + 1, v=[round(float(x) * FACE_H / W, 5) for x in face.v]), **tr))
    for i, p in enumerate(parts):
        a, tr = place(p.pos); names = [b[0] for b in rigs[p.rig]]; at = dict(POSITION=a, TEXCOORD_0=put(np.round(np.clip(p.uv, 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', True)); c = np.zeros((len(p.pos), 4), np.uint8); c[:, :3] = np.round(np.sqrt(np.clip(p.col, 0, 1)) * 255); at['_TINT'] = put(c, 5121, 'VEC4', True); e = dict(rig=p.rig, mat=p.mat, mirror=p.mirror)
        if isinstance(p.joints, str): e['joint'] = names.index(p.joints)
        else: at['JOINTS_0'] = put(np.array([[names.index(x) for x in r] for r in p.joints[0]], np.uint8), 5121, 'VEC4'); w = np.round(p.joints[1] * 255).astype(int); w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1); at['WEIGHTS_0'] = put(w.astype(np.uint8), 5121, 'VEC4', True)
        meshes.append(dict(name=f'p{i}', primitives=[dict(attributes=at, indices=put(p.tri.astype(np.uint16).reshape(-1), 5123, 'SCALAR', target=34963))])); nodes.append(dict(mesh=len(meshes) - 1, name=f'p{i}', extras=e, **tr))
    bones = {r: [[b[0], b[1] or '', *[round(float(x), 5) for x in b[2]]] for b in l] for r, l in rigs.items()}
    doc = dict(asset=dict(version='2.0', generator='horror haunters'), scene=0, scenes=[dict(nodes=list(range(len(nodes))), extras=dict(rigs=bones, **(extra or {})))], nodes=nodes, meshes=meshes, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(blob))], extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])
    j = json.dumps(doc, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); blob += b'\0' * (-len(blob) % 4); out = os.path.join(ASSETS, id, f'{id}.glb')
    with open(out, 'wb') as o: o.write(struct.pack('<III', 0x46546c67, 2, 28 + len(j) + len(blob)) + struct.pack('<II', len(j), 0x4e4f534a) + j + struct.pack('<II', len(blob), 0x004e4942) + bytes(blob))
    n = {}
    for p in parts: n[f'{p.rig}/{p.mat}'] = n.get(f'{p.rig}/{p.mat}', 0) + len(p.tri) * (2 if p.mirror else 1)
    print(id, 'face', 0 if face is None else 2 * (face.P.shape[0] - 1) * face.cols, n, {f: round(os.path.getsize(os.path.join(ASSETS, id, f)) / 1024) for f in sorted(os.listdir(os.path.join(ASSETS, id))) if not f.endswith('.ts')})
