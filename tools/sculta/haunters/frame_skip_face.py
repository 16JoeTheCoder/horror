# The Frame-Skip's mask: somebody pressed a face out of plaster, dropped it, and wiped it with sooty thumbs. What looks out of it is alive.
# python3 frame_skip_face.py [draft]
from hollow_sculpt import *
fast = 'draft' in sys.argv; n = 320 if fast else 1024; M = 97
A = [(0, -90), (.10, -64), (.24, -48), (.40, -27.5), (.52, -25.5), (.59, -17), (.80, 24), (1, 90)]
B = [(0, -90), (.10, -76), (.24, -61), (.40, -47.0), (.52, -21.0), (.59, -14), (.80, 25), (1, 90)]
#  its right eye (x < 0) is the larger one and sits lower
EYES = ((-.0325, .0015, .0590, .0152), (.0300, .0080, .0610, .0116))
def shell(p, open_):
    q = p.copy(); q[:, 0] += .004 * np.sin(q[:, 1] * 16 + .6); s = pair(q)
    d = egg(q, (0, .022, -.012), (.075, .098, .092)); d = join(d, egg(q, (0, -.052 - .030 * open_, .012), (.050, .064 + .020 * open_, .070)), .045)
    d = join(d, chain(s, [(.004, .030, .083), (.030, .036, .080), (.056, .020, .054)], .0036), .034) # hardly a brow
    d = join(d, chain(q, [(0, .018, .080), (0, -.012, .0935), (0, -.031, .1015)], [.0046, .0050, .0058]), .010); d = join(d, ball(s, (.0080, -.0335, .0915), .0040), .016)
    d = join(d, egg(s, (.040, -.026, .058), (.017, .010, .018)), .030); d = carve(d, egg(s, (.042, -.062, .062), (.012, .024, .016)), .024) # hollow cheeks
    for (x, y, z, r) in EYES: d = carve(d, egg(q, (x, y, z + .0235), (r * 1.62, r * 1.34, .0290)), .0075); d = carve(d, egg(q, (x, y, z), (r * 1.12, r * 1.02, r * 1.4)), .003)
    d = carve(d, chain(q, [(-.034, -.0610, .080), (-.012, -.0690, .0975), (.012, -.0680, .0980), (.040, -.0540, .078)], .0016 + .0008 * (1 - open_)), .003)
    if open_: # the plaster breaks along the mouth, unevenly, and there is a throat behind it
        w = noise(q * V(1, .2, 1), 170, 4) * .005; d = carve(d, egg(q + np.stack([w * 0, w, w * 0], 1), (.001, -.078, .080), (.0265, .0330, .050)), .0015); d = carve(d, egg(q, (0, -.085, .030), (.028, .036, .040)), .004)
        for a, b in (((-.026, -.070, .09), (-.052, -.040, .07)), ((.024, -.094, .085), (.040, -.128, .06)), ((.004, -.108, .09), (-.004, -.140, .07))): d = carve(d, rod(q, a, b, .0026, .0004), .001)
    c = crack(p); return np.where(c > .02, d + .0011 * c, d) + .0009 * noise(p, 60, 5) * step(p[:, 2], .0, .04)
def crack(p): return ridge(p * V(1, .8, .5), 19, 31, .030) * step(noise(p, 14, 12), -.35, .05) * step(p[:, 2], .015, .05)
def eyes(p): return np.minimum(*[ball(p, e[:3], e[3]) for e in EYES])
def teeth(p):
    d = np.full(len(p), 1, F); s = pair(p)
    for i in range(6): a = (i + .5) * .25; x, z = .0230 * np.sin(a), .040 + .026 * np.cos(a); L = (.0115, .0100, .0130, .0095, .009, .008)[i]; d = np.minimum(d, egg(s, (x, -.0560 - L * .3, z), (.0036, L * .75, .0028))); d = np.minimum(d, egg(s, (x * .95, -.1040 + L * .3, z - .003), (.0034, L * .66, .0028)))
    return d
def paint(P, N, ao, open_):
    q = P; s = pair(P); x, y, z = P.T; w = fbm(P, 38, 5); f = noise(P, 700, 3); sk = shell(P, open_); ey = eyes(P); te = teeth(P) if open_ else sk + 1
    c = V(.66, .635, .575) * (1 + .05 * w + .03 * f)[:, None]; ro = .52 + .10 * w
    # Thumbs: soot dragged down and to one side.
    soot = np.zeros(len(P), F)
    for (ex, eyy, ez, r) in EYES: soot = np.maximum(soot, step(-np.linalg.norm((P - V(ex, eyy - .001, ez + .015)) * V(1, 1.05, .45), axis=1), -r * 2.35, -r * 1.45) * (1.1 + .3 * w)); t = np.clip((eyy - y) / (.095 if ex < 0 else .060), 0, 1); soot = np.maximum(soot, (1 - t) ** 1.2 * step(-np.abs(x - ex - .012 * t * np.sign(ex) - .003 * noise(np.stack([y * 0 + ex, y, y * 0], 1).astype(F), 60, 3)), -.0115, -.003) * step(eyy - y, 0, .006) * (1.0 + .7 * noise(P * V(1, .07, 1), 420, 6)) * step(z, .02, .05))
    m = np.linalg.norm((P - V(.004, -.066, .09)) * V(.50, 1.9 , .45), axis=1); soot = np.maximum(soot, step(-m, -.032, -.010) * (.75 + .60 * noise(P * V(.09, 1, 1), 380, 8)))
    soot = np.maximum(soot, .42 * step(noise(P * V(1, .22, 1) + V(0, 0, 0), 46, 15) + .3 * w, .25, .9)); slit = step(-chain(P, [(-.036, -.0605, .080), (-.012, -.0690, .0975), (.012, -.0680, .0980), (.043, -.0530, .078)], .0001), -.0042, -.0014); soot = np.maximum(np.clip(soot * 1.9 - .12, 0, 1), slit); c = c * (1 - .955 * soot)[:, None] + V(.010, .009, .009) * soot[:, None]
    k = crack(P); c *= (1 - .93 * k)[:, None]; ro = ro + .25 * k + .15 * soot; edge = step(np.abs(noise(P, 21, 9)), 0, .5) * step(-z, -.03, .01); c *= (1 - .6 * edge)[:, None] * (.25 + .75 * ao)[:, None]
    for i, (ex, eyy, ez, r) in enumerate(EYES): # wet, unlidded; the pupils are pinpricks and do not agree on where you are
        e = (P - V(ex, eyy, ez)) / r; look = V(.10, .02, 1) if i == 0 else V(-.24, -.10, 1); look = look / np.linalg.norm(look); a = np.arccos(np.clip(e @ look / np.maximum(np.linalg.norm(e, axis=1), 1e-6), -1, 1)) * r; white = V(.58, .56, .50) * (1 - .55 * ridge(e, 4.2, 3 + i, .045) * step(a, .0035, .0105))[:, None] * V(1, .74, .68) ** step(a, .007, .016)[:, None]
        pin = (.0017, .0030)[i]; ring = pin * 1.9; col = np.where((a < pin)[:, None], V(.001, .001, .001), np.where((a < ring)[:, None], V(.20, .19, .16), white)); h = (ball(P, (ex, eyy, ez), r) < sk + .0003); c = np.where(h[:, None], col * (.35 + .65 * ao)[:, None], c); ro = np.where(h, .05, ro)
    if open_:
        hole = step(-sk * 0 - np.linalg.norm((P - V(.001, -.080, .072)) * V(1, .82, .62), axis=1), -.031, -.026) * step(.80 - ao, 0, .25) * (1 - step(z, .083, .092)); c = c * (1 - hole)[:, None] + V(.022, .004, .004) * hole[:, None]; ro = ro * (1 - hole) + .12 * hole
        t = te < sk + .0003; c = np.where(t[:, None], V(.44, .36, .22) * (1 - .55 * step(np.abs(y + .080), .010, .030))[:, None] * (.35 + .65 * ao)[:, None], c); ro = np.where(t, .08, ro)
    return np.clip(c, 0, 1).astype(F), np.clip(ro, .04, 1).astype(F)
full = {}
for name, lat, o in (('a', A, 0), ('b', B, 1)):
    solid = lambda p: np.minimum(np.minimum(shell(p, o), eyes(p)), teeth(p) if o else 1); r = trace(rays(n, lat), solid); P = C + rays(n, lat) * r[:, None]; N = normals(P, n); ao = shade(P, N, solid); c, ro = paint(P, N, ao, o); c, ro = cliff(P, n, c, ro); Q = P - N * (.0016 * crack(P) * (ro > .1) + .00012 * noise(P, 900, 2)).astype(F)[:, None]; full[name] = (P, normals(blur(Q, n, 1) if not fast else Q, n), c, ro, ao)
if 'LOOK' in os.environ: look(os.environ['LOOK'], [(*full['a'][:4], .2), (*full['a'][:4], -.8), (*full['b'][:4], .2), (*full['b'][:4], -.8)])
if not fast:
    # The band between the lips has no size while the mouth is shut, so one set of pictures does for both: the open one there, the shut one elsewhere.
    v = np.repeat(np.linspace(0, 1, n), n); k = step(v, .385, .405) * (1 - step(v, .515, .535)); mix = lambda i: full['a'][i] * (1 - (k if full['a'][i].ndim == 1 else k[:, None])) + full['b'][i] * (k if full['a'][i].ndim == 1 else k[:, None])
    o = os.path.join(OUT, 'frame_skip/'); grid(o + 'face.glb', full['a'][0], full['b'][0], n, M); webp(o + 'a_col.webp', srgb(mix(2)), n, 1024, 86); webp(o + 'a_nor.webp', mix(1) * .5 + .5, n, 512, 84); webp(o + 'a_orm.webp', np.stack([mix(4), mix(3), mix(3) * 0], 1), n, 512, 72)
