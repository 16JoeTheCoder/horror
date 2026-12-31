#!/usr/bin/env python3
"""Paints the 1024 atlas for the slung hands and torch: albedo, tangent normal (OpenGL +Y), ORM (R=AO, G=roughness,
B=metalness) and emissive, written as WebP next to the GLB. Runs with system python3 + numpy and encodes via ffmpeg.

  python3 tools/sculta/hands/build_textures.py client/src/fps/hands
"""
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from layout import REGIONS, SIZE

H = W = SIZE


def lattice(h, w, fx, fy, seed):
    rng = np.random.default_rng(seed)
    gw, gh = max(2, int(fx) + 1), max(2, int(fy) + 1)
    g = rng.random((gh + 2, gw + 2), dtype=np.float32)
    xs = np.linspace(0, gw, w, endpoint=False, dtype=np.float32)
    ys = np.linspace(0, gh, h, endpoint=False, dtype=np.float32)
    ix = np.floor(xs).astype(int); fxr = xs - ix; fxr = fxr * fxr * (3 - 2 * fxr)
    iy = np.floor(ys).astype(int); fyr = ys - iy; fyr = fyr * fyr * (3 - 2 * fyr)
    a = g[np.ix_(iy, ix)]; b = g[np.ix_(iy, ix + 1)]; c = g[np.ix_(iy + 1, ix)]; d = g[np.ix_(iy + 1, ix + 1)]
    top = a * (1 - fxr)[None, :] + b * fxr[None, :]
    bot = c * (1 - fxr)[None, :] + d * fxr[None, :]
    return top * (1 - fyr)[:, None] + bot * fyr[:, None]


def fbm(h, w, fx, fy, seed, octaves=4, persist=0.5):
    out = np.zeros((h, w), np.float32); amp = 1.0; norm = 0.0
    for i in range(octaves):
        out += amp * lattice(h, w, fx * (2 ** i), fy * (2 ** i), seed + i * 97)
        norm += amp; amp *= persist
    return out / norm


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def grid(region):
    u0, v0, w, h = REGIONS[region]
    x0, x1 = round(u0 * W), round((u0 + w) * W)
    y0, y1 = round(v0 * H), round((v0 + h) * H)
    ww, hh = x1 - x0, y1 - y0
    s = (np.arange(ww, dtype=np.float32) + 0.5) / ww
    t = (np.arange(hh, dtype=np.float32) + 0.5) / hh
    ss, tt = np.meshgrid(s, t)
    return (slice(y0, y1), slice(x0, x1)), ss, tt, ww, hh


def scratches(h, w, n, seed, length=(0.05, 0.35), bright=(0.25, 0.6), angle=None, width=0.6):
    """Returns additive scratch mask 0..1 drawn as short straight lines in local UV space."""
    rng = np.random.default_rng(seed)
    m = np.zeros((h, w), np.float32)
    for _ in range(n):
        x0, y0 = rng.random() * w, rng.random() * h
        a = (rng.random() - 0.5) * np.pi if angle is None else angle + (rng.random() - 0.5) * 0.5
        L = (length[0] + rng.random() * (length[1] - length[0])) * min(w, h) * 1.4
        x1, y1 = x0 + np.cos(a) * L, y0 + np.sin(a) * L
        b = rng.uniform(*bright); wd = max(0.55, width * rng.uniform(0.6, 1.4))
        xa, xb = max(0, int(min(x0, x1) - wd * 2)), min(w, int(max(x0, x1) + wd * 2) + 1)
        ya, yb = max(0, int(min(y0, y1) - wd * 2)), min(h, int(max(y0, y1) + wd * 2) + 1)
        if xb <= xa or yb <= ya:
            continue
        XX, YY = np.meshgrid(np.arange(xa, xb, dtype=np.float32), np.arange(ya, yb, dtype=np.float32))
        dx, dy = x1 - x0, y1 - y0
        ln = dx * dx + dy * dy + 1e-6
        u = np.clip(((XX - x0) * dx + (YY - y0) * dy) / ln, 0.0, 1.0)
        d = np.hypot(XX - (x0 + u * dx), YY - (y0 + u * dy))
        fade = np.clip(1.0 - u, 0.0, 1.0) ** 0.5
        m[ya:yb, xa:xb] = np.maximum(m[ya:yb, xa:xb], b * np.clip(1 - d / wd, 0, 1) * fade)
    return m


def encode(arr, path, quality):
    arr = np.clip(arr, 0.0, 1.0)
    raw = (arr * 255.0 + 0.5).astype(np.uint8).tobytes()
    h, w = arr.shape[:2]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-',
                    '-c:v', 'libwebp', '-quality', str(quality), '-compression_level', '6', '-preset', 'picture', path],
                   input=raw, check=True)


def normal_from_height(height, strength):
    gx = np.gradient(height, axis=1)
    gy = np.gradient(height, axis=0)
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(height)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / ln, ny / ln, nz / ln], -1)
    return n * 0.5 + 0.5


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else 'client/src/fps/hands'
    os.makedirs(out_dir, exist_ok=True)
    albedo = np.zeros((H, W, 3), np.float32)
    rough = np.ones((H, W), np.float32) * 0.8
    metal = np.zeros((H, W), np.float32)
    height = np.zeros((H, W), np.float32)
    emissive = np.zeros((H, W, 3), np.float32)
    # neutral fill around islands (never sampled)
    albedo[:] = (0.16, 0.13, 0.10)

    # ---------------- worn dark leather gloves (left and right regions) ----------------
    for name, seed in (('leather_l', 11), ('leather_r', 29)):
        sl, s, t, ww, hh = grid(name)
        big = fbm(hh, ww, 5, 5, seed, 4)
        mid = fbm(hh, ww, 18, 18, seed + 3, 4)
        fine = fbm(hh, ww, 75, 75, seed + 7, 3)
        pores = fbm(hh, ww, 190, 190, seed + 13, 2)
        crease = np.abs(fbm(hh, ww, 9, 34, seed + 17, 4) - 0.5)
        crease = smooth(0.035, 0.0, crease)
        # worn patches where the leather has been rubbed smooth: knuckles, edges
        worn = smooth(0.58, 0.82, big * 0.55 + mid * 0.45)
        damp = smooth(0.52, 0.78, fbm(hh, ww, 4, 11, seed + 23, 3))
        base = np.array([0.225, 0.172, 0.132], np.float32)
        dark = np.array([0.085, 0.064, 0.050], np.float32)
        pale = np.array([0.520, 0.410, 0.300], np.float32)
        c = base[None, None, :] * (0.78 + 0.50 * big[..., None]) * (0.88 + 0.28 * mid[..., None])
        c += (fine[..., None] - 0.5) * 0.070
        c = c * (1 - 0.42 * crease[..., None]) + dark[None, None, :] * 0.42 * crease[..., None]
        c = c + pale[None, None, :] * (worn * (0.45 + 0.35 * fine))[..., None] * 0.68
        c = c * (1 - 0.30 * damp[..., None])
        dust = smooth(0.55, 0.85, pores * 0.6 + mid * 0.4) * 0.18
        c = c + dust[..., None] * np.array([0.30, 0.26, 0.21], np.float32)
        if name == 'leather_l':
            c = c * 1.52  # the left glove wraps the torch and faces sideways: keep it as readable as the right one
        albedo[sl] = c
        rough[sl] = np.clip(0.82 + 0.12 * mid - 0.10 * worn - 0.08 * damp + 0.08 * fine, 0.55, 0.97)
        metal[sl] = 0.0
        height[sl] = (0.35 * fine + 0.25 * (pores - 0.5) - 0.55 * crease + 0.18 * worn + 0.22 * mid)
        # add a few scuffs as scratches
        sc = scratches(hh, ww, 30, seed + 101, length=(0.03, 0.16), bright=(0.15, 0.35), width=0.7)
        albedo[sl] += sc[..., None] * np.array([0.45, 0.38, 0.29], np.float32) * 0.7
        height[sl] -= sc * 0.35
        rough[sl] = np.clip(rough[sl] - sc * 0.2, 0.25, 1)

    # ---------------- seam ribbon (stitches along t, across s) ----------------
    sl, s, t, ww, hh = grid('seam')
    base = np.array([0.130, 0.098, 0.074], np.float32)
    c = np.broadcast_to(base, (hh, ww, 3)).copy() * (0.8 + 0.35 * fbm(hh, ww, 10, 20, 61, 3)[..., None])
    groove = smooth(0.11, 0.0, np.abs(s - 0.5))
    c *= (1 - 0.45 * groove[..., None])
    hgt = -0.6 * groove + 0.2 * fbm(hh, ww, 40, 40, 62, 2)
    # stitches: two columns of dashes running along the seam
    stitch = np.zeros((hh, ww), np.float32)
    for col in (0.38, 0.62):
        dash = np.abs(np.sin(np.pi * t * 26 + (0.0 if col < 0.5 else 0.7)))
        st = smooth(0.52, 0.72, dash) * smooth(0.07, 0.02, np.abs(s - col))
        stitch = np.maximum(stitch, st)
    thread = np.array([0.60, 0.49, 0.34], np.float32)
    c = c * (1 - stitch[..., None]) + thread[None, None, :] * stitch[..., None] * (0.75 + 0.3 * fbm(hh, ww, 80, 80, 63, 2)[..., None])
    hole = smooth(0.07, 0.0, np.abs(np.abs(t * 26 % 1.0) - 0.0))
    c *= (1 - 0.25 * hole[..., None] * groove[..., None])
    albedo[sl] = c
    rough[sl] = 0.70 + 0.15 * stitch
    metal[sl] = 0.0
    height[sl] = hgt + 0.9 * stitch
    em = np.zeros((hh, ww), np.float32)
    emissive[sl] = 0

    # ---------------- ribbed glove cuff / strap ----------------
    sl, s, t, ww, hh = grid('cuff')
    ribs = np.cos(2 * np.pi * 34 * s)
    fine = fbm(hh, ww, 40, 40, 71, 3)
    base = np.array([0.125, 0.098, 0.078], np.float32)
    c = base[None, None, :] * (0.78 + 0.28 * fine[..., None]) * (1 + 0.22 * ribs[..., None])
    edge = smooth(0.10, 0.0, t) + smooth(0.90, 1.0, t)
    c *= (1 - 0.35 * edge[..., None])
    # a stitched seam line along the centre of the band
    st = smooth(0.50, 0.66, np.abs(np.sin(np.pi * s * 26))) * smooth(0.03, 0.008, np.abs(t - 0.5))
    c = c * (1 - st[..., None]) + np.array([0.55, 0.45, 0.31], np.float32)[None, None, :] * st[..., None] * 0.9
    albedo[sl] = c
    rough[sl] = np.clip(0.62 + 0.17 * fine + 0.15 * edge, 0.3, 0.95)
    metal[sl] = 0.0
    height[sl] = 0.55 * ribs + 0.3 * fine + 0.6 * st - 0.3 * edge

    # ---------------- wet canvas sleeves ----------------
    for name, seed in (('canvas_l', 37), ('canvas_r', 53)):
        sl, s, t, ww, hh = grid(name)
        big = fbm(hh, ww, 4, 9, seed, 4)
        mid = fbm(hh, ww, 14, 26, seed + 5, 4)
        fine = fbm(hh, ww, 70, 70, seed + 9, 2)
        weave = np.sin(2 * np.pi * 110 * s) * np.sin(2 * np.pi * 86 * t)
        damp = smooth(0.42, 0.70, fbm(hh, ww, 5, 13, seed + 19, 4) * 0.75 + mid * 0.25)
        mud = smooth(0.55, 0.85, fbm(hh, ww, 7, 5, seed + 31, 3))
        dry = np.array([0.335, 0.320, 0.250], np.float32)
        wetc = np.array([0.100, 0.114, 0.106], np.float32)
        c = dry[None, None, :] * (0.68 + 0.52 * big[..., None]) * (0.88 + 0.22 * mid[..., None])
        c += weave[..., None] * 0.035 * (1 - damp[..., None])
        c = c * (1 - damp[..., None]) + wetc[None, None, :] * (0.72 + 0.5 * mid[..., None]) * damp[..., None]
        c = c * (1 - 0.25 * mud[..., None]) + np.array([0.12, 0.10, 0.075], np.float32)[None, None, :] * 0.25 * mud[..., None]
        albedo[sl] = c
        rough[sl] = np.clip(0.86 - 0.52 * damp + 0.10 * fine - 0.08 * mud, 0.24, 0.96)
        metal[sl] = 0.0
        wrinkle = np.abs(fbm(hh, ww, 12, 30, seed + 43, 4) - 0.5)
        wrinkle = smooth(0.08, 0.0, wrinkle)
        height[sl] = 0.28 * weave + 0.35 * fine + 0.45 * mid - 0.5 * wrinkle + 0.25 * (big - 0.5)

    # ---------------- knurled aluminium torch body ----------------
    sl, s, t, ww, hh = grid('torch_body')
    # bands along the barrel: smooth shoulders, knurled grip in the middle
    band = smooth(0.16, 0.22, t) * (1 - smooth(0.82, 0.88, t))
    groove = smooth(0.030, 0.0, np.abs(t - 0.19)) + smooth(0.030, 0.0, np.abs(t - 0.85))
    # diamond knurl: two families of diagonal grooves, integer counts so it closes around the barrel
    v1 = np.abs(np.sin(np.pi * (26 * s + 4.2 * t * 4)))
    v2 = np.abs(np.sin(np.pi * (26 * s - 4.2 * t * 4)))
    knurl = np.clip(np.minimum(v1, v2) * 1.8, 0.0, 1.0)
    knurl = knurl * band
    brushed = np.sin(2 * np.pi * (t * 220 + 0.4 * np.sin(2 * np.pi * s * 3)))
    fine = fbm(hh, ww, 60, 60, 83, 2)
    wear = smooth(0.52, 0.85, fbm(hh, ww, 8, 16, 89, 3))
    alu = np.array([0.200, 0.214, 0.228], np.float32)
    bright = np.array([0.50, 0.53, 0.56], np.float32)
    dark = np.array([0.045, 0.050, 0.058], np.float32)
    c = alu[None, None, :] * (0.72 + 0.45 * fine[..., None] + 0.10 * brushed[..., None])
    c = c * (1 - knurl[..., None] * 0.62) + bright[None, None, :] * knurl[..., None] * 0.62
    c = c + (wear * (0.35 + 0.35 * fine))[..., None] * 0.30 * np.array([0.5, 0.52, 0.54], np.float32)
    c = c * (1 - groove[..., None] * 0.75) + dark[None, None, :] * groove[..., None] * 0.75
    sc = scratches(hh, ww, 50, 97, length=(0.03, 0.22), bright=(0.15, 0.4), width=0.6)
    c += sc[..., None] * np.array([0.46, 0.49, 0.52], np.float32) * 0.5
    albedo[sl] = c
    rough[sl] = np.clip(0.40 - 0.16 * knurl + 0.22 * groove - 0.14 * wear - 0.10 * sc + 0.10 * fine, 0.18, 0.85)
    metal[sl] = np.clip(0.52 + 0.22 * knurl - 0.30 * groove - 0.16 * wear, 0.1, 0.9)
    height[sl] = 0.9 * knurl + 0.18 * brushed - 0.75 * groove + 0.25 * fine - 0.5 * sc

    # ---------------- scratched bezel / anodized metal ----------------
    sl, s, t, ww, hh = grid('torch_bezel')
    base = np.array([0.118, 0.130, 0.148], np.float32)
    bright = np.array([0.46, 0.49, 0.52], np.float32)
    fine = fbm(hh, ww, 50, 50, 103, 3)
    wear = smooth(0.50, 0.80, fbm(hh, ww, 7, 12, 107, 3))
    rings = np.sin(2 * np.pi * 90 * t)
    sc = scratches(hh, ww, 90, 109, length=(0.04, 0.40), bright=(0.2, 0.7), width=0.65)
    sc2 = scratches(hh, ww, 50, 113, length=(0.03, 0.20), bright=(0.15, 0.5), width=0.5, angle=0.0)
    c = base[None, None, :] * (0.72 + 0.45 * fine[..., None]) + rings[..., None] * 0.025
    c = c + wear[..., None] * 0.5 * bright[None, None, :] * 0.45
    c = c + (sc + sc2)[..., None] * bright[None, None, :] * 0.75
    albedo[sl] = c
    rough[sl] = np.clip(0.36 + 0.16 * fine - 0.16 * wear + 0.20 * (sc + sc2), 0.16, 0.92)
    metal[sl] = np.clip(0.50 + 0.28 * wear + 0.15 * (sc + sc2), 0.1, 0.92)
    height[sl] = 0.25 * rings + 0.30 * fine - 0.9 * sc - 0.6 * sc2 + 0.18 * wear

    # ---------------- dark rubber / polymer: switch, tail, lanyard ----------------
    sl, s, t, ww, hh = grid('torch_dark')
    fine = fbm(hh, ww, 70, 70, 127, 3)
    stipple = np.clip(np.sin(2 * np.pi * 46 * s + 0.7 * np.sin(2 * np.pi * 7 * t)) *
                                    np.sin(2 * np.pi * 38 * t) * 0.5 + 0.5, 0, 1)
    edge = smooth(0.06, 0.0, t) + smooth(0.94, 1.0, t)
    base = np.array([0.060, 0.062, 0.066], np.float32)
    c = base[None, None, :] * (0.75 + 0.4 * fine[..., None]) * (0.85 + 0.25 * stipple[..., None])
    # the switch overmould: a narrow band with a soft orange ring at its ends
    ring = smooth(0.028, 0.0, np.abs(t - 0.30)) + smooth(0.028, 0.0, np.abs(t - 0.62))
    c = c * (1 - ring[..., None] * 0.5) + np.array([0.32, 0.12, 0.04], np.float32)[None, None, :] * ring[..., None] * 0.5
    c *= (1 - 0.35 * edge[..., None])
    albedo[sl] = c
    rough[sl] = np.clip(0.74 + 0.15 * fine - 0.22 * stipple + 0.1 * edge, 0.35, 0.95)
    metal[sl] = 0.05
    height[sl] = 0.55 * stipple + 0.35 * fine - 0.25 * edge

    # ---------------- warm lens and rim glow ----------------
    sl, s, t, ww, hh = grid('lens')
    aspect = ww / hh
    dx = (s - 0.5) * aspect; dy = (t - 0.5)
    r = np.sqrt(dx * dx + dy * dy) / 0.5
    r = np.clip(r, 0.0, 1.4)
    glow = np.exp(-(r * 2.3) ** 2)
    rim = smooth(0.78, 0.95, r) * (1 - smooth(0.95, 1.15, r))
    rings = 0.5 + 0.5 * np.cos(r * 46.0)
    hot = np.array([1.0, 0.88, 0.58], np.float32)
    amber = np.array([1.0, 0.47, 0.12], np.float32)
    deep = np.array([0.16, 0.055, 0.015], np.float32)
    em = hot[None, None, :] * (glow * (0.85 + 0.15 * rings))[..., None] + amber[None, None, :] * ((1 - glow) * 0.55 + rim * 0.45)[..., None]
    em = np.clip(em * (1 - smooth(1.0, 1.25, r))[..., None], 0, 1)
    albedo[sl] = deep[None, None, :] * (0.7 + 0.5 * (1 - glow))[..., None] + amber[None, None, :] * (glow * 0.35)[..., None]
    emissive[sl] = em
    rough[sl] = 0.08 + 0.05 * rings
    metal[sl] = 0.0
    height[sl] = 0.25 * (1 - smooth(0.0, 0.9, r)) + 0.08 * rings

    norm = normal_from_height(height, 14.0)
    orm = np.stack([np.ones_like(rough), np.clip(rough, 0, 1), np.clip(metal, 0, 1)], -1)

    encode(albedo, os.path.join(out_dir, 'albedo.webp'), 90)
    encode(norm, os.path.join(out_dir, 'normal.webp'), 92)
    encode(orm, os.path.join(out_dir, 'orm.webp'), 90)
    encode(emissive, os.path.join(out_dir, 'emissive.webp'), 92)
    print('wrote textures to', out_dir, [os.path.getsize(os.path.join(out_dir, f)) for f in ('albedo.webp', 'normal.webp', 'orm.webp', 'emissive.webp')])


if __name__ == '__main__':
    main()
