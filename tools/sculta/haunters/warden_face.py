# The Warden's face, as it grew behind the grate: no lids left, a nose that was broken flat, lips that do not close over the teeth.
# python3 warden_face.py [draft]
from hollow_sculpt import *
fast = 'draft' in sys.argv; n = 320 if fast else 1024; M = 97
A = [(0, -90), (.10, -64), (.24, -48), (.38, -33.0), (.53, -21.0), (.60, -14), (.80, 24), (1, 90)]
B = [(0, -90), (.10, -78), (.24, -64), (.38, -51.0), (.53, -17.5), (.60, -12), (.80, 25), (1, 90)]
EX, EY, EZ, ER = .0325, .0060, .0700, .0148
def drop(p, o): return p - V(0, -.030 * o, -.006 * o)
def meat(p, o):
    q = p.copy(); q[:, 0] += .003 * np.sin(q[:, 1] * 24 + 1); s = pair(q); j = drop(q, o); js = pair(j)
    d = egg(q, (0, .028, -.014), (.084, .086, .096)); d = join(d, egg(q, (0, -.030, .012), (.074, .070, .074)), .03)
    d = join(d, egg(j, (0, -.080, .022), (.066, .040, .062)), .026); d = join(d, egg(j, (0, -.104, .064), (.026, .015, .017)), .020); d = join(d, egg(s, (.056, -.066, .022), (.022, .034, .034)), .024) # jowls
    d = join(d, rod(q, (0, -.09, -.022), (0, -.20, -.034), .078), .03); d = join(d, chain(j, [(-.050, -.122, .018), (0, -.130, .040), (.050, -.122, .018)], .015), .018) # a second chin
    d = join(d, egg(s, (.046, -.024, .056), (.022, .014, .020)), .022); d = join(d, chain(s, [(.004, .0215, .087), (.030, .034, .085), (.060, .030, .058)], [.0100, .0100, .0080]), .012)
    d = carve(d, egg(s, (EX, EY, .092), (.0205, .0160, .0190)), .008); lid = np.maximum(ball(s, (EX, EY, EZ), ER + .0022), -np.maximum(np.abs(s[:, 1] - EY) - (.0092 + .004 * np.sign(s[:, 1] - EY) * (s[:, 0] - EX) / .0158) * np.sqrt(np.clip(1 - ((s[:, 0] - EX) / .0158) ** 2, 0, 1)), .068 - s[:, 2])); d = join(d, lid, .003)
    d = join(d, chain(q, [(.002, .014, .084), (.0055, -.010, .0905), (-.001, -.026, .0975)], [.0085, .0100, .0110]), .010); d = join(d, ball(s, (.0150, -.0315, .0870), .0088), .008); d = carve(d, egg(s, (.0078, -.0390, .0950), (.0050, .0062, .0080)), .003)
    d = join(d, chain(s, [(0, -.0455, .0935), (.016, -.0445, .0885), (.034, -.0530, .0730)], [.0042, .0052, .0040]), .008); d = join(d, chain(js, [(0, -.0815, .0900), (.016, -.0815, .0860), (.034, -.0700, .0715)], [.0058, .0060, .0040]), .008)
    mid = -.0625 - .014 * o; d = carve(d, egg(q, (0, mid, .083), (.0320, .0130 + .022 * o, .0230 + .012 * o)), .004); d = carve(d, egg(q, (0, mid - .006, .040), (.034, .015 + .020 * o, .034)), .005)
    d = carve(d, chain(s, [(.0200, -.026, .0900), (.034, -.044, .0800), (.044, -.066, .0640)], .0030), .009); d = carve(d, chain(s, [(.007, .010, .092), (.012, .022, .092), (.009, .038, .090)], .0016), .007)
    for i in range(3): d = carve(d, chain(q, [(-.046, .050 + .011 * i, .070 - .008 * i), (0, .046 + .011 * i, .094 - .005 * i), (.046, .051 + .011 * i, .070 - .008 * i)], .0009), .007)
    d = np.where(True, d + .0016 * scar(p), d); d = join(d, egg(pair(q) - V(.086, -.004, -.012), (0, 0, 0), (.0100, .026, .018)), .012) # ears: what the grate left of them
    return d + .0014 * noise(p, 42, 3) * step(-np.abs(p[:, 1] - .004), -.05, -.022) + .0008 * noise(p, 110, 6)
SCAR = (((-.050, .066, .060), (-.030, .030, .085), (-.040, -.030, .076), (-.052, -.060, .050)), ((.010, .080, .078), (.030, .052, .080), (.052, .044, .062)))
def scar(p): return np.maximum(*[step(-chain(p + V(1, 0, 0) * (.003 * noise(p, 120, 2))[:, None], s, .0001), -.0042, -.0004) for s in SCAR])
def eyes(p): return ball(pair(p), (EX, EY, EZ), ER)
def teeth(p, o):
    s = pair(p); j = pair(drop(p, o * 1.15)); d = np.full(len(p), 1, F)
    for i in range(6):
        a = (i + .48) * .30; x, z = .0320 * np.sin(a), .053 + .0330 * np.cos(a); L = (.0155, .0140, .0180, .0125, .0115, .010)[i]; t = .0011 * np.sin(i * 5 + 2)
        d = np.minimum(d, egg(s, (x + t, -.0490 - L * .42, z), (.0050, L * .72, .0042))); d = np.minimum(d, egg(j, (x * .97 - t, -.0775 + L * .36, z - .0045), (.0047, L * .62, .0040)))
    return d
def gums(p, o): s = pair(p); j = pair(drop(p, o * 1.15)); up = chain(s, [(0, -.0475, .0840), (.018, -.0475, .0775), (.032, -.0480, .0580)], .0062); return np.minimum(up, chain(j, [(0, -.0800, .0790), (.018, -.0800, .0725), (.031, -.0790, .0530)], .0062))
def tongue(p, o): return chain(drop(p, o), [(0, -.078, .024), (.001, -.071, .050), (.003, -.075, .071)], [.017, .016, .011])
def paint(P, N, ao, o):
    s = pair(P); x, y, z = P.T; w = fbm(P, 60, 4); f = noise(P, 800, 3); me, te, gu, to, ey = meat(P, o), teeth(P, o), gums(P, o), tongue(P, o), eyes(P)
    c = V(.375, .245, .190) * (1 + .22 * w + .07 * f)[:, None]; blotch = step(fbm(P, 24, 3, 8), -.05, .6); c = c * (1 + blotch[:, None] * V(.05, -.38, -.38)); vein = ridge(P, 40, 21, .05) * step(fbm(P, 20, 2, 5), .0, .5); c = c * (1 - vein[:, None] * V(.35, .42, .22))
    sc = scar(P); c = c * (1 - .7 * sc)[:, None] + V(.40, .20, .17) * (.7 * sc)[:, None]; rim = step(-np.linalg.norm((s - V(EX, EY, .082)) * V(1, 1.1, .7), axis=1), -.030, -.013); c = c * (1 - rim[:, None] * V(.42, .72, .74)); ro = .42 + .12 * w + .08 * f
    # Rust has run off the grate for years, and the skin has drawn a line where every bar sits.
    for bx, bw in ((0, .0045), (-.0587, .005), (.0607, .005)): l = step(-np.abs(x - bx - .003 * noise(P, 50, 3)), -bw * 1.7, -bw * .5) * step(z, .03, .055) * (.45 + .55 * step(noise(P * V(1, .12, 1), 130, 4), -.5, .5)); c = c * (1 - .62 * l)[:, None] + V(.115, .036, .012) * (.62 * l)[:, None]; ro = ro + .15 * l
    lip = np.maximum(step(-np.linalg.norm((P - V(0, -.0625 - .014 * o, .080)) * V(.86, 1.50 - .62 * o, .5), axis=1), -.0385, -.0310), 0) * step(z, .045, .060); c = c * (1 - lip[:, None] * V(.45, .78, .74)); ro = ro * (1 - lip) + .16 * lip
    stub = step(-y, .055, .085) * step(noise(P, 1300, 4), -.1, .6) * step(z, .0, .04); c *= (1 - .45 * stub)[:, None]; c *= (.35 + .65 * ao)[:, None] ** V(.8, 1.2, 1.25)
    deep = step(-z, -.066, -.045) * lip; c *= (1 - .85 * deep)[:, None]
    def put(m, col, r): nonlocal c, ro; c = np.where(m[:, None], col * (.32 + .68 * ao)[:, None], c); ro = np.where(m, r, ro)
    put((gu < me + .0002) & (gu < te), V(.24, .040, .036) * (1 + .4 * w)[:, None], .10); put((to < me) & (to < te) & (to < gu), V(.20, .048, .045) * (1 + .5 * noise(P, 420))[:, None], .12)
    root = step(np.abs(y + .0625 + .016 * o), .005 + .016 * o, .015 + .020 * o); put((te < me + .0003) & (te < gu), V(.56, .44, .235) * (1 - .62 * root - .22 * step(noise(P * V(1, .3, 1), 260, 2), .1, .6))[:, None], .06)
    e = s - V(EX, EY, EZ); e /= np.maximum(np.linalg.norm(e, axis=1), 1e-6)[:, None]; e = e * np.stack([np.sign(x), x * 0 + 1, x * 0 + 1], 1).astype(F); r = np.arccos(np.clip(e[:, 2] * .9995 + e[:, 1] * .03, -1, 1)) * ER; white = V(.70, .60, .50) * V(1, .50, .44) ** (step(r, .0050, .0150) * 1.25)[:, None]; web = np.maximum(ridge(e, 3.6, 3, .085), ridge(e, 8, 9, .10) * .8) * step(r, .0046, .0085); white = white * (1 - web[:, None] * V(.42, .93, .93))
    iris = V(.30, .34, .33) * (.7 + .5 * noise(np.stack([np.arctan2(e[:, 1], e[:, 0]) * 4, r * 200, r * 0], 1).astype(F), 3, 4))[:, None] * (1 - .85 * step(r, .0040, .0050))[:, None]; put(ey < me + .0002, np.where((r < .0016)[:, None], V(.002, .002, .002), np.where((r < .0050)[:, None], iris, white)), .05)
    return np.clip(c, 0, 1).astype(F), np.clip(ro, .04, 1).astype(F)
full = {}
for name, lat, o in (('a', A, 0), ('b', B, 1)):
    solid = lambda p: np.minimum.reduce([meat(p, o), eyes(p), teeth(p, o), gums(p, o), tongue(p, o)]); d = rays(n, lat); r = trace(d, solid); P = C + d * r[:, None]; N = normals(P, n); ao = shade(P, N, solid); c, ro = paint(P, N, ao, o); c, ro = cliff(P, n, c, ro); Q = P - N * (np.where(ro < .14, 0, .00035 * ridge(P, 190, 8, .22) + .0002 * noise(P, 900, 2)) + .0008 * scar(P)).astype(F)[:, None]; full[name] = (P, normals(blur(Q, n, 1) if not fast else Q, n), c, ro, ao)
if 'LOOK' in os.environ: look(os.environ['LOOK'], [(*full['a'][:4], .2), (*full['a'][:4], -.8), (*full['b'][:4], .2), (*full['b'][:4], -.8)])
if not fast:
    # Every scare is the roar: the pictures are the open mouth's; the shut one borrows them, squeezed.
    o = os.path.join(OUT, 'warden/'); P, N, c, ro, ao = full['b']; grid(o + 'face.glb', full['a'][0], full['b'][0], n, M); webp(o + 'a_col.webp', srgb(c), n, 1024, 86); webp(o + 'a_nor.webp', N * .5 + .5, n, 512, 84); webp(o + 'a_orm.webp', np.stack([ao, ro, ro * 0], 1), n, 512, 72)
