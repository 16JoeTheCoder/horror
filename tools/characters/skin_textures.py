# Bakes the small per-role texture atlases for build_people.py from the MPFB/MakeHuman source maps.
#
# The material's base colour stays the role's palette colour (the game's batched shader, the first-person
# arms and the Hollow read only that), and the atlas is a multiplier on top of it: texel = wanted albedo / palette.
# The left strip of every opaque atlas is plain cloth or skin, for hidden joint balls and anything without UVs.
import bpy, os, json, struct
import numpy as np

STRIP = 0.06
MUD = np.array([0.105, 0.075, 0.045])
_src = {}

def to_lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def to_srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def load(path):
    """Raw 0..1 RGBA, row 0 at v = 0."""
    if path not in _src:
        im = bpy.data.images.load(path); w, h = im.size
        a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); _src[path] = a.reshape(h, w, 4); bpy.data.images.remove(im)
    return _src[path]

def noise(size, cells, seed):
    """Seamless value noise, 0..1."""
    g = np.random.default_rng(seed).random((cells, cells)); t = np.arange(size) / size * cells
    i = t.astype(int); f = t - i; f = f * f * (3 - 2 * f); j = (i + 1) % cells
    fy, fx = f[:, None], f[None, :]
    return (g[i][:, i] * (1 - fx) + g[i][:, j] * fx) * (1 - fy) + (g[j][:, i] * (1 - fx) + g[j][:, j] * fx) * fy

def clouds(size, seed): return 0.5 * noise(size, 5, seed) + 0.3 * noise(size, 13, seed + 1) + 0.2 * noise(size, 41, seed + 2)

class Atlas:
    """rects: src name -> (x0, y0, x1, y1) in atlas UV. boxes: src name -> used UV box in the source."""
    def __init__(self, size, rects, faces):
        self.size = size; self.rects = rects; self.box = {}
        for s in rects:
            uv = np.array([p for f in faces if f[0] == s for p in f[1]] or [(0, 0), (1, 1)], float)
            self.box[s] = (*uv.min(0), *uv.max(0))
        self.faces = faces; self.raster()
    def map(self, s, uv):
        x0, y0, x1, y1 = self.rects[s]; a, b, c, d = self.box[s]
        return (x0 + (uv[0] - a) / max(c - a, 1e-6) * (x1 - x0), y0 + (uv[1] - b) / max(d - b, 1e-6) * (y1 - y0))
    def sample(self, s, img, k=4):
        """The source under this atlas, averaged k x k per texel, colour weighted by alpha; and where it applies."""
        n = self.size; h, w = img.shape[:2]; x0, y0, x1, y1 = self.rects[s]; a, b, c, d = self.box[s]
        t = (np.arange(n * k) + 0.5) / (n * k); u = a + (t - x0) / (x1 - x0) * (c - a); v = b + (t - y0) / (y1 - y0) * (d - b)
        px = img[np.clip((v * h).astype(int), 0, h - 1)][:, np.clip((u * w).astype(int), 0, w - 1)].astype(np.float64)
        al = px[..., 3:4]; rgb = px[..., :3]
        f = lambda z: z.reshape(n, k, n, k, -1).mean((1, 3))
        m = f(al); flat = f(rgb); out = np.where(m > 1e-3, f(rgb * al) / np.maximum(m, 1e-6), flat)
        t = (np.arange(n) + 0.5) / n; g = 5 / n
        on = ((t > y0 - g) & (t < y1 + g))[:, None] & ((t > x0 - g) & (t < x1 + g))[None]
        return out, m[..., 0], on
    def raster(self):
        """Per texel: label index and rest-pose position, grown a few texels past the seams."""
        n = self.size; self.labels = sorted({f[2] for f in self.faces}); self.lab = np.full((n, n), -1); self.pos = np.zeros((n, n, 3))
        for s, uvs, label, pts in self.faces:
            q = np.array([self.map(s, p) for p in uvs]) * n - 0.5; P = np.array(pts); li = self.labels.index(label)
            for i in range(1, len(q) - 1):
                A, B, C = q[0], q[i], q[i + 1]; den = (B[0]-A[0]) * (C[1]-A[1]) - (C[0]-A[0]) * (B[1]-A[1])
                if abs(den) < 1e-9: continue
                lo = np.maximum(np.floor(np.minimum(np.minimum(A, B), C)).astype(int), 0); hi = np.minimum(np.ceil(np.maximum(np.maximum(A, B), C)).astype(int), n - 1)
                if (hi < lo).any(): continue
                X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
                w1 = ((X-A[0]) * (C[1]-A[1]) - (C[0]-A[0]) * (Y-A[1])) / den; w2 = ((B[0]-A[0]) * (Y-A[1]) - (X-A[0]) * (B[1]-A[1])) / den
                e = 1e-6; ok = (w1 >= -e) & (w2 >= -e) & (w1 + w2 <= 1 + e); y, x = Y[ok], X[ok]; w1, w2 = w1[ok][:, None], w2[ok][:, None]
                self.lab[y, x] = li; self.pos[y, x] = P[0] * (1 - w1 - w2) + P[i] * w1 + P[i + 1] * w2
        self.core = self.lab >= 0
        for _ in range(6):
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                l = np.roll(self.lab, (dy, dx), (0, 1)); p = np.roll(self.pos, (dy, dx), (0, 1)); m = (self.lab < 0) & (l >= 0)
                self.lab[m] = l[m]; self.pos[m] = p[m]
    def is_(self, label): return self.lab == self.labels.index(label) if label in self.labels else np.zeros_like(self.core)

def save(name, rgb, outdir, alpha=None, q=86):
    h, w = rgb.shape[:2]; a = np.ones((h, w, 4), np.float32); a[..., :3] = np.clip(rgb, 0, 1)
    if alpha is not None: a[..., 3] = np.clip(alpha, 0, 1)
    im = bpy.data.images.new(name, w, h, alpha=alpha is not None); im.pixels.foreach_set(a.ravel())
    ext = 'jpg' if alpha is None else 'png'; path = os.path.join(outdir, f'{name}.{ext}'); im.file_format = 'JPEG' if alpha is None else 'PNG'
    im.save(filepath=path, quality=q); bpy.data.images.remove(im)
    return path

def grime(albedo, pos, seed, legs=True, stains=0.0):
    """Mud from the ground up, dark sleeve ends, and for the cook a few old splashes."""
    n = albedo.shape[0]; c = clouds(n, seed); y = pos[..., 1]
    if legs:
        m = step(0.46, 0.03, y) * step(0.30, 0.62, c + 0.30 * step(0.30, 0.0, y)); albedo = albedo * (1 - 0.78 * m[..., None]) + MUD * 0.78 * m[..., None]
    cuff = step(0.965, 0.90, y) * (np.abs(pos[..., 0]) > 0.14) * (y > 0.80); albedo = albedo * (1 - 0.34 * cuff * (0.5 + c))[..., None]
    if stains:
        s = step(0.60, 0.72, noise(n, 29, seed + 9) * 0.65 + noise(n, 71, seed + 10) * 0.35) * stains * (y < 1.42); albedo = albedo * (1 - s[..., None] * np.array([0.35, 0.60, 0.78]))
    return albedo

def finish(albedo, palette, strip):
    """albedo / palette, with the strip at the left as plain material."""
    t = albedo / np.maximum(palette, 1e-4); t[:, :max(2, int(t.shape[1] * (STRIP - 0.02)))] = strip; return to_srgb(np.clip(t, 0, 1))

def cloth(at, src, paths, tints, seed, contrast=1.0, stains=0.0, fade=1.0):
    """tints: label -> (palette, gain). Returns (diffuse, normal or None)."""
    raw, _, _ = at.sample(src, load(paths['diffuse'])); lum = to_lin(raw) @ np.array([0.2126, 0.7152, 0.0722])
    ao = at.sample(src, load(paths['ao']))[0][..., 0] if paths.get('ao') else 1.0
    n = at.size; out = np.ones((n, n, 3)); pal = np.ones((n, n, 3)); first = next(iter(tints.values()))[1]
    wear = (1 + 0.28 * fade * (clouds(n, seed + 3) - 0.5)) * (1 + 0.10 * (np.random.default_rng(seed).random((n, n)) - 0.5))
    for label, (rgb, gain) in tints.items():
        m = at.is_(label)
        if not m.any(): continue
        med = np.median(lum[m & at.core]); r = ((lum + 0.004) / (med + 0.004)) ** contrast
        r = np.where(r > 1, 1 + (r - 1) * 0.8, r).clip(0.12, 1.6) * np.asarray(ao) ** 0.9 * wear
        out[m] = (r[..., None] * gain * np.array(rgb))[m]; pal[m] = rgb
    tex = finish(grime(out, at.pos, seed, True, stains), pal, first); nor = None
    if paths.get('normal'):
        nor = at.sample(src, load(paths['normal']))[0]; nor[at.lab < 0] = (0.5, 0.5, 1); nor[:, :int(n * (STRIP - 0.02))] = (0.5, 0.5, 1)
    return tex, nor

def skin(at, path, palette, hair_rgb, hair_pts, seed):
    """Real skin, moved half-way to the role's own tone, with hair roots painted where the hair mesh sits."""
    img = load(path); n = at.size; raw = np.zeros((n, n, 3))
    for s in at.rects: c, _, on = at.sample(s, img); raw[on] = to_lin(c)[on]
    face = at.core & (at.pos[..., 1] > 1.58) & (at.pos[..., 1] < 1.66) & (at.pos[..., 2] > 0.05)
    med = np.median(raw[face if face.sum() > 50 else at.core], 0); pal = np.array(palette)
    want = np.minimum(np.sqrt(med * pal), pal * 0.92); tone = want / np.maximum(med, 1e-3)
    alb = raw * tone * (0.93 + 0.14 * clouds(n, seed))[..., None]
    if hair_pts:
        from mathutils.kdtree import KDTree
        kd = KDTree(len(hair_pts)); [kd.insert(p, i) for i, p in enumerate(hair_pts)]; kd.balance()
        ys, xs = np.nonzero((at.lab >= 0) & (at.pos[..., 1] > 1.56)); d = np.array([kd.find(at.pos[y, x])[2] for y, x in zip(ys, xs)])
        k = step(0.012, 0.004, d + 0.006 * (clouds(n, seed + 5)[ys, xs] - 0.5)) * 0.8
        alb[ys, xs] = alb[ys, xs] * (1 - k[:, None]) + np.array(hair_rgb) * 0.8 * k[:, None]
    return finish(grime(alb, at.pos, seed, False), pal, want / pal)

def hair(at, paths, palette):
    """Strand light and dark only, colour from the palette; alpha for the cut-out edge."""
    n = at.size; lum = np.full((n, n), np.nan); al = np.zeros((n, n))
    for s, p in paths.items():
        c, a, on = at.sample(s, load(p)); l = to_lin(c) @ np.array([0.2126, 0.7152, 0.0722]); ok = on & at.core & (a > 0.5)
        r = ((l + 0.003) / (np.median(l[ok]) + 0.003 if ok.any() else 1)) ** 0.8 * 0.62
        if s == 'brows': r = np.full_like(r, 0.5)
        r[a < 0.02] = 0.5; lum[on] = r[on]; al[on] = np.clip(a * 1.35, 0, 1)[on]
    lum = np.nan_to_num(lum, nan=0.5); t = to_srgb(np.clip(lum, 0.04, 1)); return np.repeat((np.round(t * 63) / 63)[..., None], 3, 2), al

def weave(size=256):
    """Seamless canvas for everything that is modelled by hand: hats, apron, straps, neckerchief, tie."""
    y, x = np.mgrid[:size, :size]; w = np.sin(x * np.pi / 2) * np.sin(y * np.pi / 2); c = clouds(size, 77)
    h = 0.5 + 0.05 * w + 0.5 * (c - 0.5); t = 0.80 * (0.80 + 0.40 * c) * (1 + 0.10 * w)
    gx = np.roll(h, -1, 1) - np.roll(h, 1, 1); gy = np.roll(h, -1, 0) - np.roll(h, 1, 0); v = np.stack([-gx * 1.6, -gy * 1.6, np.ones_like(h)], -1); v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return to_srgb(np.repeat(np.clip(t, 0, 1)[..., None], 3, 2)), v * 0.5 + 0.5

def dress(mat, tex, nor=None, tiled=False, strength=1.0, alpha=False):
    """Base colour = palette x texture, in the shape the glTF exporter understands."""
    nt = mat.node_tree; b = nt.nodes['Principled BSDF']; rgb = tuple(b.inputs['Base Color'].default_value)
    def image(path, data=False):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path, check_existing=True); t.extension = 'REPEAT' if tiled else 'EXTEND'
        if data: t.image.colorspace_settings.name = 'Non-Color'
        return t
    t = image(tex); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    nt.links.new(t.outputs['Color'], mx.inputs[6]); mx.inputs[7].default_value = rgb; nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    if alpha: nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if nor:
        m = nt.nodes.new('ShaderNodeNormalMap'); m.inputs['Strength'].default_value = strength; nt.links.new(image(nor, True).outputs['Color'], m.inputs['Color']); nt.links.new(m.outputs['Normal'], b.inputs['Normal'])

def cutout(path, cutoff=0.4):
    """Hair is cut out, never blended: the game's batch skips see-through materials."""
    d = open(path, 'rb').read(); n = struct.unpack_from('<I', d, 12)[0]; doc = json.loads(d[20:20 + n]); rest = d[20 + n:]
    for m in doc['materials']:
        m.pop('alphaMode', None); m.pop('alphaCutoff', None)
        if m['name'].endswith('_hair'): m['alphaMode'] = 'MASK'; m['alphaCutoff'] = cutoff
    j = json.dumps(doc, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(path, 'wb').write(struct.pack('<4sIII4s', b'glTF', 2, 20 + len(j) + len(rest), len(j), b'JSON') + j + rest)
