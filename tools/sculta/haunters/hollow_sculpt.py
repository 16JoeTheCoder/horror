# The clay the three faces of lane 2 are made of (hollow, frame_skip, warden): solids blended into each other as distance fields, seen
# from the middle of the head along a grid of rays. The grid is mesh and picture at once, so every wrinkle lands in the maps.
# Metres, Y up, the face looks along +Z, origin between the ears. Needs numpy and ffmpeg, nothing else.
import json, multiprocessing as mp, os, struct, subprocess, sys
import numpy as np
GDQ_FFMPEG = {**os.environ, 'GDQ_PROJECT': 'horror', 'GDQ_CLASS': 'cpu'}
F = np.float32
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../../../client/src/assets/monsters')
V = lambda *a: np.array(a, F)

# ---------- solids. p = (n, 3) ----------
def ball(p, c, r): return np.linalg.norm(p - V(*c), axis=1) - F(r)
def egg(p, c, r):
    q = p - V(*c); r = V(*r); k0 = np.linalg.norm(q / r, axis=1); k1 = np.linalg.norm(q / (r * r), axis=1); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def rod(p, a, b, ra, rb=None):
    a, b = V(*a), V(*b); ab = b - a; h = np.clip((p - a) @ ab / (ab @ ab), 0, 1); rb = ra if rb is None else rb; return np.linalg.norm(p - a - h[:, None] * ab, axis=1) - (ra + (rb - ra) * h).astype(F)
def chain(p, pts, r):
    """A bent rod through points; r one number or one per point."""
    r = [r] * len(pts) if np.isscalar(r) else r; d = rod(p, pts[0], pts[1], r[0], r[1])
    for i in range(1, len(pts) - 1): d = np.minimum(d, rod(p, pts[i], pts[i + 1], r[i], r[i + 1]))
    return d
def join(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / F(k); return np.minimum(a, b) - h * h * F(k) * F(.25)
def carve(a, b, k): return -join(-a, b, k)
def pair(p): q = p.copy(); q[:, 0] = np.abs(q[:, 0]); return q
def step(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return (t * t * (3 - 2 * t)).astype(F)

# ---------- noise ----------
def noise(p, f, seed=0):
    q = p * F(f) + F(seed * 17.31 + 100); i = np.floor(q).astype(np.int64); t = (q - i).astype(F); t = t * t * (3 - 2 * t); out = np.zeros(len(p), F)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                n = (i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791 ^ seed * 2654435; n = (n ^ (n >> 13)) * 1274126177 & 0x7fffffff; n = (n ^ (n >> 16)) & 0xffff
                out += (n / F(32767.5) - 1).astype(F) * np.abs(1 - dx - t[:, 0]) * np.abs(1 - dy - t[:, 1]) * np.abs(1 - dz - t[:, 2])
    return out
def fbm(p, f, n=4, seed=0): return sum(noise(p, f * 2.03 ** i, seed + i) * F(.5 ** i) for i in range(n))
def ridge(p, f, seed=0, thin=.06): return 1 - step(np.abs(noise(p, f, seed) + .45 * noise(p, f * 2.7, seed + 5)), 0, thin)

# ---------- the grid ----------
C = V(0, -.02, -.012)
def longitude(u): s = 2 * u - 1; return np.pi * (.52 * s + .48 * s ** 3) # more than half of the picture is the front
def rays(n, lat):
    """lat = [(v, degrees)...] from the bottom of the picture (v 0) to its top."""
    u = np.linspace(0, 1, n, dtype=F); v = np.linspace(0, 1, n, dtype=F); la = np.radians(np.interp(v, [k[0] for k in lat], [k[1] for k in lat])); lo = longitude(u); LO, LA = np.meshgrid(lo, la)
    return np.stack([np.sin(LO) * np.cos(LA), np.sin(LA), np.cos(LO) * np.cos(LA)], -1).reshape(-1, 3).astype(F)
def spread(f, *xs):
    """f on slices of xs, on every core. The solids are closures, so the children are forked and inherit them."""
    global JOB; n = len(xs[0]); k = 32768; JOB = lambda a: f(*[x[a:a + k] for x in xs])
    if n <= k: return JOB(0)
    with mp.get_context('fork').Pool() as p: return np.concatenate(p.map(run, range(0, n, k), 1))
def run(a): return JOB(a)
def trace(d, sdf, far=.34, steps=70):
    """From outside towards the middle, to the first thing that is there."""
    def go(e):
        r = np.full(len(e), far, F)
        for _ in range(steps): r = np.maximum(r - .72 * sdf(C + e * r[:, None]), .004)
        return r
    return spread(go, d)
def normals(P, n):
    G = P.reshape(n, n, 3); du = np.gradient(G, axis=1); dv = np.gradient(G, axis=0); N = np.cross(du, dv); N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-12); return N.reshape(-1, 3).astype(F)
def blur(img, n, r):
    G = img.reshape(n, n, -1).astype(np.float64)
    for ax in (0, 1):
        pad = [(0, 0)] * 3; pad[ax] = (r + 1, r); c = np.cumsum(np.pad(G, pad, 'edge'), axis=ax); hi = np.take(c, range(2 * r + 1, 2 * r + 1 + n), ax); lo = np.take(c, range(0, n), ax); G = (hi - lo) / (2 * r + 1)
    return G.reshape(len(img), -1).squeeze().astype(F)
def shade(P, N, sdf):
    """How open the sky is above each point, 0..1."""
    return spread(lambda q, m: sum(w * np.clip(sdf(q + m * h) / h, 0, 1) for h, w in ((.004, .30), (.010, .26), (.022, .24), (.045, .20))).astype(F), P, N)

# ---------- files ----------
def webp(name, img, n, size, q):
    raw = (np.clip(img, 0, 1).reshape(n, n, 3)[::-1] * 255 + .5).astype(np.uint8).tobytes(); os.makedirs(os.path.dirname(name), exist_ok=True)
    subprocess.run(['gdq', 'exec', 'cpu', '--', 'ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{n}x{n}', '-i', '-', '-vf', f'scale={size}:{size}:flags=area', '-c:v', 'libwebp', '-quality', str(q), '-compression_level', '6', name], input=raw, check=True, env=GDQ_FFMPEG); print(os.path.relpath(name, HERE), os.path.getsize(name) // 1024, 'KB')
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)
def lines(n, m):
    """Which of the n lines of the picture are lines of the mesh: close together round the mouth and the eyes, where the surface falls off."""
    t = np.linspace(0, 1, n); g = lambda w: np.round(np.interp(np.linspace(0, 1, m), (np.cumsum(w) - w[0]) / (w.sum() - w[0]), t) * (n - 1)).astype(int)
    return g(1 + 2.6 * step(-np.abs(t - .5), -.20, -.13)), g(1 + 4 * step(t, .34, .39) * (1 - step(t, .54, .58)) + 1.2 * step(t, .60, .64) * (1 - step(t, .76, .80)))
def cliff(P, n, c, ro):
    """One cell of the mesh spans every edge something deep lies behind. What is stretched over it must be the dark, not the tooth."""
    r = np.linalg.norm(P - C, axis=1).reshape(n, n); lo = r; k = max(1, n // 340)
    for ax in (0, 1): lo = np.minimum.reduce([np.roll(lo, i, ax) for i in range(-k, k + 1)])
    m = blur(((r - lo) > .012).astype(F).ravel(), n, 1)[:, None] * step(P[:, 2], .0, .03)[:, None]; return (c * (1 - .96 * m)).astype(F), (ro * (1 - m[:, 0]) + .9 * m[:, 0]).astype(F)
def grid(name, A, B, n, m):
    """A and B = the same m by m points at rest and with the mouth open. Whole numbers of 1/32767 of `size`."""
    U, W = lines(n, m); a = A.reshape(n, n, 3)[W][:, U].reshape(-1, 3); b = B.reshape(n, n, 3)[W][:, U].reshape(-1, 3); size = float(max(np.abs(a).max(), np.abs(b).max(), np.abs(b - a).max())); q = lambda x: np.pad(np.round(x / size * 32767).astype('<i2'), ((0, 0), (0, 1))).tobytes()
    data = q(a) + q(b - a); L = len(data) // 2; hi = lambda x: [int(v) for v in np.round(x / size * 32767).max(0)]; lo = lambda x: [int(v) for v in np.round(x / size * 32767).min(0)]
    j = dict(asset=dict(version='2.0', generator='hollow_sculpt.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0, name='face', scale=[size] * 3)],
        meshes=[dict(name='face', extras=dict(u=[round(float(x) / (n - 1), 4) for x in U], v=[round(float(x) / (n - 1), 4) for x in W]), primitives=[dict(attributes=dict(POSITION=0), targets=[dict(POSITION=1)])])], buffers=[dict(byteLength=len(data))], bufferViews=[dict(buffer=0, byteOffset=0, byteLength=L, byteStride=8, target=34962), dict(buffer=0, byteOffset=L, byteLength=L, byteStride=8, target=34962)],
        accessors=[dict(bufferView=i, componentType=5122, normalized=True, count=m * m, type='VEC3', min=lo(x), max=hi(x)) for i, x in enumerate((a, b - a))])
    t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); os.makedirs(os.path.dirname(name), exist_ok=True)
    open(name, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(data)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(data), b'BIN\0') + data); print(os.path.relpath(name, HERE), os.path.getsize(name) // 1024, 'KB')

def look(name, shots, size=520):
    """A proof sheet: points thrown at a picture, lit from under the chin. shots = [(P, N, albedo, rough, yaw)]."""
    row = []
    for P, N, A, R, yaw in shots:
        c, s = np.cos(yaw), np.sin(yaw); M = np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]], F); p, m = P @ M.T, N @ M.T; eye = V(0, -.03, .62); L = V(.05, -.2, .36); K = V(-.35, .35, .5); out = np.zeros((len(p), 3), F)
        for l, col, pw in ((L, V(1, .93, .82), .075), (K, V(.35, .5, .75), .07)):
            d = l - p; r2 = (d * d).sum(1); d /= np.sqrt(r2)[:, None]; v = eye - p; v /= np.linalg.norm(v, axis=1)[:, None]; h = d + v; h /= np.linalg.norm(h, axis=1)[:, None]; nl = np.clip((m * d).sum(1), 0, 1); a2 = np.maximum(R, .06) ** 4; nh = np.clip((m * h).sum(1), 0, 1); g = a2 / (np.pi * ((nh * nh * (a2 - 1) + 1) ** 2)) * .25 * .05
            out += (A / np.pi + np.minimum(g, 6)[:, None]) * (nl * pw / r2 * 3.2)[:, None] * col
        z = eye[2] - p[:, 2]; f = size * 1.95; x = (p[:, 0] / z * f + size / 2).astype(int); y = (size / 2 - (p[:, 1] + .03) / z * f).astype(int); ok = (x >= 0) & (x < size) & (y >= 0) & (y < size) & (z > .1) & ((m * (eye - p)).sum(1) > 0); o = np.argsort(-z[ok]); img = np.zeros((size, size, 3), F); xx, yy, cc = x[ok][o], y[ok][o], out[ok][o]
        for dx, dy in ((2, 2), (2, 0), (0, 2), (1, 1), (1, 0), (0, 1), (0, 0)): img[np.minimum(yy + dy, size - 1), np.minimum(xx + dx, size - 1)] = cc
        row.append(img)
    img = np.concatenate(row, 1); img = srgb(1 - np.exp(-img * 1.1)); raw = (np.clip(img, 0, 1) * 255).astype(np.uint8).tobytes(); subprocess.run(['gdq', 'exec', 'cpu', '--', 'ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{size * len(shots)}x{size}', '-i', '-', name], input=raw, check=True, env=GDQ_FFMPEG)
