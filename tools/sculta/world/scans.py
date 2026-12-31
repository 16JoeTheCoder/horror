#!/usr/bin/env python3
"""Turns downloaded CC0 texture sets (Poly Haven and ambientCG, 1k JPG) into the final, pre-packed WebP maps the game reads:
  <kind>_ka.webp  512 RGBA kit albedo (sRGB colour + 255)
  <kind>_kd.webp  512 RGBA kit detail = (normal.x, 255 - normal.y, height, roughness) -- green already flipped for our flipY=false sampling
  <kind>_ta.webp  384 RGB triplanar albedo (sRGB)
  <kind>_tn.webp  384 RGB triplanar normal = (normal.x, 255 - normal.y, normal.z)
  <kind>_tr.webp  384 RGB triplanar height/roughness = (height, roughness, 0)
The worker only fetches and decodes these; the main thread only uploads them.

Run with -I on folders outside the repository, each holding the raw download of one material:
  python3 -I tools/sculta/world/scans.py <src_root> <out_dir>
<src_root>/<kind>/ must contain <name>_{diff|Color}, {nor_gl|NormalGL}, {rough|Roughness}, {disp|Displacement}
1k JPGs. Only the built-in ffmpeg decodes and encodes the images; numpy only touches the raw pixels. Nothing downloaded is executed.
The ossuary relief is built separately (ossuary_bake.py, ossuary_post.py); its final files are added to the manifest here.
"""
import glob
import json
import os
import subprocess
import sys

import numpy as np

SIZE = 1024
# Albedo grade per slot: the wet night is one palette. luma = target mean brightness (sRGB 0..1),
# sat = how much of the scan's colour survives, contrast = spread around the mean, tint = linear channel gain.
GRADE = {
    'bark':      dict(luma=0.31, sat=0.50, contrast=0.92, tint=(0.96, 0.97, 1.00), normal=0.92),
    'brick':     dict(luma=0.27, sat=0.46, contrast=0.84, tint=(0.92, 0.95, 1.00), normal=0.86),
    'canvas':    dict(luma=0.34, sat=0.34, contrast=0.92, tint=(0.93, 0.96, 0.95), normal=0.92),
    'concrete':  dict(luma=0.38, sat=0.52, contrast=0.82, tint=(0.92, 0.97, 0.99), normal=0.86),
    'corrugate': dict(luma=0.22, sat=0.42, contrast=0.94, tint=(0.97, 0.98, 1.00), normal=0.95),
    'ground':    dict(luma=0.34, sat=0.38, contrast=0.78, tint=(0.94, 0.97, 1.01), normal=0.90),
    'masonry':   dict(luma=0.38, sat=0.52, contrast=0.86, tint=(0.93, 0.97, 1.00), normal=0.90),
    'metal':     dict(luma=0.28, sat=0.48, contrast=0.88, tint=(0.93, 0.97, 1.01), normal=0.90),
    'plaster':   dict(luma=0.44, sat=0.45, contrast=0.82, tint=(0.93, 0.98, 0.97), normal=0.90),
    'rock':      dict(luma=0.36, sat=0.66, contrast=0.86, tint=(0.93, 0.98, 1.00), normal=0.92),
    'slate':     dict(luma=0.24, sat=0.48, contrast=0.86, tint=(0.89, 0.94, 1.00), normal=0.88),
    'tile':      dict(luma=0.46, sat=0.24, contrast=0.70, tint=(0.90, 0.96, 0.95), normal=0.80),
    'timber':    dict(luma=0.29, sat=0.58, contrast=0.96, tint=(0.93, 0.97, 1.01), normal=0.92),
}
SOURCES = {
    'bark': ('polyhaven:pine_bark', 'Pine Bark', 'Dimitrios Savva', 'https://polyhaven.com/a/pine_bark'),
    'brick': ('polyhaven:red_bricks_02', 'Red Bricks 02', 'Rob Tuytel', 'https://polyhaven.com/a/red_bricks_02'),
    'canvas': ('polyhaven:hessian_230', 'Hessian 230', 'colormass, Rico Cilliers', 'https://polyhaven.com/a/hessian_230'),
    'concrete': ('polyhaven:concrete_wall_008', 'Concrete Wall 008', 'Dario Barresi, Charlotte Baglioni', 'https://polyhaven.com/a/concrete_wall_008'),
    'corrugate': ('polyhaven:rusty_corrugated_iron', 'Rusty Corrugated Iron', 'Charlotte Baglioni', 'https://polyhaven.com/a/rusty_corrugated_iron'),
    'ground': ('polyhaven:forest_floor', 'Forest Floor', 'eye-candy.xyz', 'https://polyhaven.com/a/forest_floor'),
    'masonry': ('polyhaven:old_stone_wall', 'Old Stone Wall', 'Charlotte Baglioni', 'https://polyhaven.com/a/old_stone_wall'),
    'metal': ('polyhaven:rusty_metal_04', 'Rusty Metal 04', 'Amal Kumar', 'https://polyhaven.com/a/rusty_metal_04'),
    'plaster': ('polyhaven:grey_plaster', 'Grey Plaster', 'Rob Tuytel', 'https://polyhaven.com/a/grey_plaster'),
    'rock': ('polyhaven:mossy_rock', 'Mossy Rock', 'Rob Tuytel', 'https://polyhaven.com/a/mossy_rock'),
    'slate': ('polyhaven:roof_slates_03', 'Roof Slates 03', 'Rob Tuytel', 'https://polyhaven.com/a/roof_slates_03'),
    'tile': ('ambientcg:Tiles010', 'Tiles 010', 'ambientCG', 'https://ambientcg.com/a/Tiles010'),
    'timber': ('polyhaven:weathered_planks', 'Weathered Planks', 'Dario Barresi, Dimitrios Savva', 'https://polyhaven.com/a/weathered_planks'),
}
OSSUARY = {
    'asset': 'mint:anatomical-human-skull + mint:human-femur-bone + mint:human-humerus-bone', 'title': 'Ossuary relief (stacked skulls and long bones)',
    'author': 'Mint.gg', 'url': 'https://mint.gg/free-3d-models/anatomical-human-skull', 'licence': 'CC0',
    'source_files': ['anatomical-human-skull.glb', 'human-femur-bone.glb', 'human-humerus-bone.glb'],
    'changed': 'Blender relief bake (tileable 1 m x 1 m, wrapped copies) -> colour/normal/height passes -> graded dark wet bone, black gaps, packed to WebP',
    'grade': {'luma': 0.37, 'sat': 0.42, 'contrast': 0.95}, 'tools': 'tools/sculta/world/ossuary_bake.py, ossuary_post.py',
}
# Wire budget is tight (14 kinds, 5 files each under 9 MB): quality is per file type, chosen by measuring the result.
QUALITY = {'ka': 86, 'kd': 86, 'ta': 84, 'tn': 86, 'tr': 86}


def find(folder, patterns):
    for p in patterns:
        g = sorted(glob.glob(os.path.join(folder, p)))
        g = [x for x in g if 'rough_ao' not in x]
        if g:
            return g[0]
    return None


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={SIZE}:{SIZE}:flags=lanczos',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    if len(raw) != SIZE * SIZE * 3:
        raise SystemExit(f'{path}: expected {SIZE}x{SIZE}, got {len(raw)} bytes')
    return np.frombuffer(raw, np.uint8).reshape(SIZE, SIZE, 3).astype(np.float32) / 255.0


def encode(arr, path, quality, channels=3):
    # arr: HxWxC float 0..1. Colour comes from the raw pixels, never from a shell string built from a filename.
    n = arr.shape[0]
    raw = (np.clip(arr, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8).tobytes()
    pix = 'rgba' if channels == 4 else 'rgb24'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', pix, '-s', f'{n}x{n}', '-i', '-',
                    '-c:v', 'libwebp', '-quality', str(quality), '-compression_level', '6', '-preset', 'picture', path],
                   input=raw, check=True)


def grade_albedo(a, g):
    luma = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mean = float(luma.mean())
    nl = g['luma'] + (luma - mean) * g['contrast']
    out = nl[..., None] + (a - luma[..., None]) * g['sat']
    out = out * np.array(g['tint'], np.float32)
    return out


def pack_normal(n, strength):
    xy = (n[..., :2] - 0.5) * 2.0 * strength
    z2 = np.clip(1.0 - (xy * xy).sum(-1), 0.0, 1.0)
    z = np.sqrt(z2)
    out = np.empty_like(n)
    out[..., :2] = xy * 0.5 + 0.5
    out[..., 2] = z * 0.5 + 0.5
    return out


def resize(a, out):
    """Bilinear resample of HxWxC float (or HxW) to out x out, seamless edges by plain clamping."""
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


def final_maps(diff, normal, height, rough, out_dir, kind):
    """Writes the five final-size maps from the 1024 px float arrays (albedo sRGB, normal OpenGL RGB 0..1, height, roughness)."""
    files = {}
    # Sizes chosen for VRAM on High: kit 512 RGBA (15 layers x 2 arrays = 40 MiB on the card), triplanar 384 RGB (0.75 MiB a map).
    # Kit detail has green flipped for flipY=false and roughness in 32-level alpha so WebP's lossless alpha stays small.
    a512 = np.clip(resize(diff, 512), 0, 1)
    ka = np.concatenate([a512, np.ones((512, 512, 1), np.float32)], axis=-1)
    n512 = np.clip(resize(normal, 512), 0, 1)
    h512 = np.clip(resize(height, 512), 0, 1)
    rq = np.round(np.clip(resize(rough, 512), 0, 1) * 31.0) / 31.0
    kd = np.stack([n512[..., 0], 1.0 - n512[..., 1], h512, rq], axis=-1)
    ta = np.clip(resize(diff, 384), 0, 1)
    n384 = np.clip(resize(normal, 384), 0, 1)
    tn = np.stack([n384[..., 0], 1.0 - n384[..., 1], n384[..., 2]], axis=-1)
    h384 = np.clip(resize(height, 384), 0, 1)
    r384 = np.clip(resize(rough, 384), 0, 1)
    tr = np.stack([h384, r384, np.zeros_like(h384)], axis=-1)
    for tag, arr, ch, q in (('ka', ka, 4, QUALITY['ka']), ('kd', kd, 4, QUALITY['kd']), ('ta', ta, 3, QUALITY['ta']), ('tn', tn, 3, QUALITY['tn']), ('tr', tr, 3, QUALITY['tr'])):
        fn = f'{kind}_{tag}.webp'
        encode(arr, os.path.join(out_dir, fn), q, ch)
        files[tag] = os.path.getsize(os.path.join(out_dir, fn))
    return files


def stretch(v, lo=2.0, hi=98.0):
    a, b = np.percentile(v, [lo, hi])
    return np.clip((v - a) / max(b - a, 1e-4), 0.0, 1.0)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src_root, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    manifest = {'size': SIZE, 'kinds': {}}
    total = 0
    for kind in sorted(GRADE):
        folder = os.path.join(src_root, kind)
        paths = {
            'diff': find(folder, ['*_diff_1k.jpg', '*_Color.jpg', '*_color.jpg']),
            'nor_gl': find(folder, ['*_nor_gl_1k.jpg', '*_NormalGL.jpg']),
            'rough': find(folder, ['*_rough_1k.jpg', '*_Roughness.jpg']),
            'disp': find(folder, ['*_disp_1k.jpg', '*_Displacement.jpg']),
        }
        missing = [t for t, p in paths.items() if not p]
        if missing:
            raise SystemExit(f'{kind}: missing {missing} in {folder}')
        g = GRADE[kind]
        diff = grade_albedo(decode(paths['diff']), g)
        normal = pack_normal(decode(paths['nor_gl']), g['normal'])
        rough = decode(paths['rough'])[..., 0]
        disp = decode(paths['disp'])[..., 0]
        # Height spans the full range so the terrain shader's moss and puddle thresholds mean the same on every scan.
        height = stretch(disp)
        # A wet night: pull gloss down a little everywhere, keep the scan's own variation.
        rough = np.clip(rough * 0.92, 0.24, 0.97)
        files = final_maps(diff, normal, height, rough, out_dir, kind)
        total += sum(files.values())
        asset, title, author, url = SOURCES[kind]
        manifest['kinds'][kind] = {
            'asset': asset, 'title': title, 'author': author, 'url': url, 'licence': 'CC0',
            'source_files': {t: os.path.basename(p) for t, p in paths.items()},
            'changed': '1k JPG graded for wet night (albedo hue/contrast, normal strength, height stretched, roughness -8%), then packed offline: 512 kit albedo/detail RGBA (normal green flipped for flipY=false, roughness in 32-level alpha) and 384 triplanar albedo/normal/roughness RGB, WebP',
            'grade': g, 'files': files, 'sizes': {'kit': 512, 'triplanar': 384},
        }
        print(f'{kind:10s} kit {files["ka"] / 1024:.0f}+{files["kd"] / 1024:.0f} KB  tri {files["ta"] / 1024:.0f}+{files["tn"] / 1024:.0f}+{files["tr"] / 1024:.0f} KB')
    ofiles = {}
    for tag in ('ka', 'kd', 'ta', 'tn', 'tr'):
        p = os.path.join(out_dir, f'ossuary_{tag}.webp')
        if os.path.exists(p):
            ofiles[tag] = os.path.getsize(p)
            total += ofiles[tag]
    if ofiles:
        e = dict(OSSUARY)
        e['files'] = ofiles
        e['sizes'] = {'kit': 512, 'triplanar': 384}
        manifest['kinds']['ossuary'] = e
        print(f'ossuary    kit {ofiles.get("ka", 0) / 1024:.0f}+{ofiles.get("kd", 0) / 1024:.0f} KB  tri {ofiles.get("ta", 0) / 1024:.0f}+{ofiles.get("tn", 0) / 1024:.0f}+{ofiles.get("tr", 0) / 1024:.0f} KB')
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f'total {total / 1e6:.2f} MB (budget 9 MB)')


if __name__ == '__main__':
    main()
