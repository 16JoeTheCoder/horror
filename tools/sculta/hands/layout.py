"""Atlas layout shared by the Blender builder and the texture painter.

Coordinates are in glTF/three UV convention: u right, v down, top-left origin.
Each region is (u0, v0, width, height) in 0..1.
"""

SIZE = 1024

REGIONS = {
    'leather_l': (0.0, 0.0, 0.42, 0.52),
    'leather_r': (0.42, 0.0, 0.42, 0.52),
    'seam': (0.84, 0.0, 0.16, 0.26),
    'cuff': (0.84, 0.26, 0.16, 0.26),
    'canvas_l': (0.0, 0.52, 0.50, 0.24),
    'canvas_r': (0.50, 0.52, 0.50, 0.24),
    'torch_body': (0.0, 0.76, 0.42, 0.24),
    'torch_bezel': (0.42, 0.76, 0.20, 0.24),
    'torch_dark': (0.62, 0.76, 0.20, 0.24),
    'lens': (0.82, 0.76, 0.18, 0.24),
}


def uv(region, s, t, inset=0.004):
    u0, v0, w, h = REGIONS[region]
    s = min(1.0, max(0.0, s)); t = min(1.0, max(0.0, t))
    return (u0 + inset + s * (w - 2 * inset), v0 + inset + t * (h - 2 * inset))
