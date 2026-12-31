#!/usr/bin/env python3
"""Turns the three Blender passes of tools/sculta/world/ossuary_bake.py into the game's ossuary scan:
  python3 -I tools/sculta/world/ossuary_post.py <bake_dir> <out_dir>
Reads color.png, normal.png, height.png (1024, raw linear), builds wet dark bone albedo with black gaps, an OpenGL +Y
normal, height and roughness, and writes the same five pre-packed WebP maps as scans.py: 512 kit albedo/detail RGBA and
384 triplanar albedo/normal/roughness RGB.
"""
import os
import subprocess
import sys

import numpy as np

SIZE = 1024


def read_png(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={SIZE}:{SIZE}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(SIZE, SIZE, 3).astype(np.float32) / 255.0


def encode(arr, path, quality, channels=3):
    n = arr.shape[0]
    raw = (np.clip(arr, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8).tobytes()
    pix = 'rgba' if channels == 4 else 'rgb24'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', pix, '-s', f'{n}x{n}', '-i', '-',
                    '-c:v', 'libwebp', '-quality', str(quality), '-compression_level', '6', '-preset', 'picture', path], input=raw, check=True)


def resize(a, out):
    single = a.ndim == 2
    if single:
        a = a[..., None]
    h, w = a.shape[:2]
    ys = np.clip((np.arange(out, dtype=np.float32) + 0.5) * h / out - 0.5, 0, h - 1)
    xs = np.clip((np.arange(out, dtype=np.float32) + 0.5) * w / out - 0.5, 0, w - 1)
    y0 = np.floor(ys).astype(np.int32); x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, h - 1); x1 = np.minimum(x0 + 1, w - 1)
    fy = (ys - y0)[:, None, None]; fx = (xs - x0)[None, :, None]
    top = a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx
    bot = a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx
    out_a = top * (1 - fy) + bot * fy
    return out_a[..., 0] if single else out_a


def blur(a, radius):
    """Periodic blur so the tile stays seamless."""
    f = np.fft.rfft2(a)
    ky = np.fft.fftfreq(SIZE)[:, None]
    kx = np.fft.rfftfreq(SIZE)[None, :]
    g = np.exp(-2.0 * (np.pi * radius) ** 2 * (kx * kx + ky * ky))
    return np.fft.irfft2(f * g, s=a.shape).astype(np.float32)


def periodic_noise(seed, scale, octaves=3):
    rng = np.random.default_rng(seed)
    out = np.zeros((SIZE, SIZE), np.float32)
    for o in range(octaves):
        f = scale * (2 ** o)
        for _ in range(6):
            fx, fy = rng.integers(-f, f + 1, 2)
            if fx == 0 and fy == 0:
                fx = f
            ph = rng.uniform(0, 2 * np.pi)
            x = np.arange(SIZE, dtype=np.float32)[None, :] / SIZE
            y = np.arange(SIZE, dtype=np.float32)[:, None] / SIZE
            out += np.sin(2 * np.pi * (fx * x + fy * y) + ph).astype(np.float32) / (2 ** o)
    out -= out.min()
    out /= max(out.max(), 1e-5)
    return out


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    col = read_png(os.path.join(src, 'color.png'))
    nrm = read_png(os.path.join(src, 'normal.png'))
    hgt = read_png(os.path.join(src, 'height.png'))[..., 0]

    mask = (hgt > 0.02) | (col.max(-1) > 0.03)
    H = np.clip(hgt, 0.0, 1.0)

    # Cavity and ambient occlusion from the relief itself (three radii, periodic): sockets, gaps between teeth and bones go dark.
    b1, b2, b3 = blur(H, 2.5), blur(H, 8.0), blur(H, 24.0)
    occ = np.clip((b1 - H) * 7.0, 0, 1) * 0.55 + np.clip((b2 - H) * 5.0, 0, 1) * 0.35 + np.clip((b3 - H) * 3.0, 0, 1) * 0.28
    ao = np.clip(1.0 - occ, 0.04, 1.0)

    # Albedo: tone the flat bone colours to the wet night, stain them, and let the relief darken every hollow.
    luma = col @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mean = float(luma[mask].mean())
    target = 0.37
    nl = target + (luma - mean) * 0.95
    alb = nl[..., None] + (col - luma[..., None]) * 0.42
    alb = alb * np.array([0.90, 0.94, 0.98], np.float32)  # cold damp tint
    n_low, n_mid, n_fine = periodic_noise(11, 3, 2), periodic_noise(23, 9, 2), periodic_noise(31, 37, 2)
    stain = 0.72 + 0.46 * n_low * n_mid
    alb = alb * stain[..., None]
    # Mud and moss settle where the wall is recessed (low height) and in the deep cavities.
    damp = smooth(0.55, 0.10, H) * (0.45 + 0.55 * n_mid)
    moss = np.array([0.075, 0.095, 0.060], np.float32)
    alb = alb * (1 - 0.55 * damp[..., None]) + moss * (0.55 * damp[..., None])
    alb = alb * (0.16 + 0.84 * ao[..., None] ** 1.25)
    alb = alb * (0.82 + 0.36 * n_fine[..., None])
    gap = np.array([0.010, 0.011, 0.010], np.float32)
    alb = gap + (alb - gap) * mask[..., None]
    alb = np.clip(alb, 0.0, 1.0)

    # Normal: the render already holds the tangent-space OpenGL +Y normal of a wall facing the camera; renormalise, background flat.
    n = nrm * 2.0 - 1.0
    n[..., 0] *= 0.92
    n[..., 1] *= 0.92
    n[..., 2] = np.sqrt(np.clip(1.0 - n[..., 0] ** 2 - n[..., 1] ** 2, 0.02, 1.0))
    n[..., 2] = np.clip(n[..., 2], 0.15, 1.0)
    flat = np.array([0.0, 0.0, 1.0], np.float32)
    n = np.where(mask[..., None], n, flat)
    n = n / np.linalg.norm(n, axis=-1, keepdims=True)
    nrgb = n * 0.5 + 0.5

    # Height: gaps stay zero; raised bone gets a breath of grain; soft compression so the middle of the relief reads.
    hh = np.clip(H, 0.0, 1.0)
    hh = hh * (0.94 + 0.10 * n_fine) * mask
    # Roughness: wet bone on the ridges is the glossiest, cavities and mud nearly matte.
    rough = np.clip(0.60 + 0.34 * (1.0 - hh) + 0.30 * (1.0 - ao) + 0.08 * (n_fine - 0.5), 0.48, 0.97)
    rough = np.where(mask, rough, 0.90)
    hr = np.zeros_like(col)
    hr[..., 0] = np.clip(hh, 0.0, 1.0)
    hr[..., 1] = rough

    height = hr[..., 0]
    rough = hr[..., 1]
    # Same five final maps as scans.py: kit 512 RGBA (green flipped, rough in 32-level alpha), triplanar 384 RGB.
    a512 = np.clip(resize(alb, 512), 0, 1)
    ka = np.concatenate([a512, np.ones((512, 512, 1), np.float32)], axis=-1)
    n512 = np.clip(resize(nrgb, 512), 0, 1)
    h512 = np.clip(resize(height, 512), 0, 1)
    rq = np.round(np.clip(resize(rough, 512), 0, 1) * 31.0) / 31.0
    kd = np.stack([n512[..., 0], 1.0 - n512[..., 1], h512, rq], axis=-1)
    ta = np.clip(resize(alb, 384), 0, 1)
    n384 = np.clip(resize(nrgb, 384), 0, 1)
    tn = np.stack([n384[..., 0], 1.0 - n384[..., 1], n384[..., 2]], axis=-1)
    h384 = np.clip(resize(height, 384), 0, 1)
    r384 = np.clip(resize(rough, 384), 0, 1)
    tr = np.stack([h384, r384, np.zeros_like(h384)], axis=-1)
    for tag, arr, ch, q in (('ka', ka, 4, 86), ('kd', kd, 4, 86), ('ta', ta, 3, 84), ('tn', tn, 3, 86), ('tr', tr, 3, 86)):
        fn = f'ossuary_{tag}.webp'
        encode(arr, os.path.join(out, fn), q, ch)
        print(f'{fn}: {os.path.getsize(os.path.join(out, fn)) / 1024:.0f} KB')
    # Quick look sheets for QA (not shipped in public except this preview under tools).
    prev = np.concatenate([alb, nrgb, hr], axis=1)
    raw = (np.clip(prev, 0, 1) * 255).astype(np.uint8).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{3 * SIZE}x{SIZE}', '-i', '-', os.path.join(out, 'ossuary_preview.png')], input=raw, check=True)


if __name__ == '__main__':
    main()
