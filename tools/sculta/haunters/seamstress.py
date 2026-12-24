# The Seamstress (CS15): sewn shut above, torn open below. Needles where the fingers end. Writes client/src/assets/monsters/seamstress/.
from confessor_kit import *
SIDES = (-1, 1); C = .66; SEAM = -.054
UP = [(.146, -.015, .004, -.025, .01), (.137, .032, .046, -.025, .056), (.108, .070, .066, -.025, .084), (.070, .086, .0700, -.025, .094), (.034, .088, .0705, -.022, .094), (.002, .082, .0700, -.02, .088), (-.028, .080, .066, -.016, .078), (SEAM, .081, .060, -.012, .070)]
LOW = [(SEAM, .081, .060, -.012, .070), (-.077, .079, .055, -.010, .064), (-.100, .078, .045, -.006, .056), (-.121, .069, .031, 0, .050), (-.130, .044, .030, 0, .046), (-.136, .014, .035, -.012, .042), (-.172, .008, .039, -.022, .042), (-.235, -.002, .044, -.034, .044)]
curve = lambda th: (-.0030 * np.cos(th * 2.3) + .004 * th) * np.exp(-(th / 1.1) ** 2)
def sculpt(o):
    A0, Y = o['A'], o['Y']; A = A0 + .0024 * noise(A0 * 21, Y * 21, 0, 203) + .001; Y = Y + .0020 * noise(A0 * 18, Y * 18, 5, 204); f = o['front']; d = .0018 * fbm(A * 40, Y * 40, 0, 3, 208); lipd = np.where(o['low'], o['q'], 1 - o['q'])
    for s in SIDES:
        a = s * A; d = d + .0070 * dab(a, Y, .030, .044, .025, .009, -.15) - .0100 * dab(a, Y, .0325, .017, .0195, .0165, -.1, 2.6) + .0095 * dab(a, Y, .052, -.014, .019, .009, .4) - .0150 * dab(a, Y, .047, -.054, .015, .028, .15) - .009 * dab(a, Y, .064, .046, .016, .026)
        d = d - .0045 * line(a, Y, [(.0135, -.026), (.024, -.040), (.034, -.060), (.037, -.084)], .0036, .0050) + .0032 * line(a, Y, [(.0195, -.027), (.031, -.040), (.042, -.060)], .005) + .0070 * dab(a, Y, .0110, -.0255, .0058, .0062) - .0075 * dab(a, Y, .0062, -.0320, .0036, .0028, .4)
        d = d + .0060 * line(a, Y, [(.024, -.135), (.012, -.185), (.008, -.235)], .006) + .0045 * dab(a, Y, .054, -.094, .010, .022, .5)
    v = np.zeros(A.shape + (3,)); v[..., 2] = (line(A, Y, [(0, .034), (.0012, .008), (-.0006, -.022)], .0078, .0088) * mix(.0075, .0165, sm(.034, -.020, Y)) + .0050 * dab(A, Y, 0, -.0215, .0088, .0078)) * f
    d = d + .0050 * dab(A, Y, 0, -.114, .016, .011) - .0020 * dab(A, Y, 0, -.043, .0035, .008); torn = np.exp(-(lipd / .040) ** 2) * np.clip(o['m'] * 3, 0, 1); d = d + .0034 * torn * (.5 + .7 * noise(A * 130, Y * 30, o['low'] * 3.0, 209))
    # --- fine: raw round the mouth, sewn where it has been open before ---
    wa, wy = A + .003 * noise(A * 80, Y * 80, 0, 212), Y + .003 * noise(A * 80, Y * 80, 0, 213); grain = fbm(wa * 420, wy * 420, 0, 3, 220); f1, f2, _ = cells(wa * 200, wy * 200, 9); craze = sm(.09, .01, f2 - f1); raw = np.clip(torn * 1.25 + .55 * sm(.1, .7, fbm(A * 60, Y * 60, 0, 3, 221)) * np.exp(-(lipd / .11) ** 2) * (np.abs(o['th']) < C * 1.3), 0, 1)
    cut = np.zeros(A.shape); sew = np.zeros(A.shape); holes = np.zeros(A.shape); swell = np.zeros(A.shape)
    for path, n in (([(.046, -.050), (.064, -.040), (.082, -.018), (.094, .010)], 9), ([(-.047, -.052), (-.062, -.049), (-.080, -.036), (-.098, -.016)], 9), ([(-.018, -.092), (-.030, -.104), (-.040, -.122)], 5), ([(.030, .084), (.012, .100), (-.014, .104), (-.044, .092)], 9), ([(.012, -.150), (.004, -.180), (.010, -.215)], 6)):
        p = np.array(path); cut = np.maximum(cut, line(A, Y, path, .0010)); swell = np.maximum(swell, line(A, Y, path, .0046)); t = np.linspace(.04, .96, n); q = spline(p, t); g = unit(spline(p, np.minimum(1, t + .03)) - spline(p, np.maximum(0, t - .03))); w = np.stack([-g[:, 1], g[:, 0]], 1)
        for i in range(n): k = q[i] + g[i] * .0012; e = .0052 + .0012 * np.sin(i * 7.0); u, l = k + w[i] * e, k - w[i] * e + g[i] * .0018; sew = np.maximum(sew, line(A, Y, [tuple(u), tuple(l)], .00072)); holes = np.maximum(holes, np.maximum(dab(A, Y, *u, .0012, .0012), dab(A, Y, *l, .0012, .0012)))
    h = .00016 * grain - .00018 * craze + .0011 * swell - .0016 * cut + .00125 * np.clip(sew * 1.3, 0, 1) - .0010 * holes * (1 - sew) + .0007 * raw * fbm(A * 330, Y * 130, 0, 3, 222); vein = sm(.05, 0, np.abs(noise(wa * 30 + 2, wy * 22, 0, 223))) * sm(0, .4, noise(A * 14, Y * 14, 0, 224))
    tone = fbm(A * 30, Y * 30, 0, 4, 241) * .5 + .5; c = mix(np.array([.70, .625, .555]), np.array([.545, .50, .455]), tone[..., None]); c = mix(c, np.array([.50, .33, .30]), (.5 * sm(.1, .7, fbm(A * 48, Y * 48, 2, 3, 242)))[..., None]); c = mix(c, np.array([.33, .30, .37]), (.45 * vein)[..., None]); c = c * (1 - .14 * craze)[..., None]
    c = mix(c, np.array([.48, .20, .18]), (.75 * swell + .5 * holes).clip(0, 1)[..., None]); c = mix(c, np.array([.30, .040, .036]) * (.75 + .5 * noise(A * 300, Y * 110, 0, 243))[..., None], raw[..., None]); c = mix(c, np.array([.10, .012, .012]), np.clip(cut + .8 * holes, 0, 1)[..., None]); c = mix(c, np.array([.030, .026, .028]), np.clip(sew * 1.4, 0, 1)[..., None])
    run = 0
    for i, (x, y0, l, w) in enumerate([(.034, .01, .100, .0034), (.024, .0, .060, .0024), (.043, .0, .075, .0024), (-.031, .01, .115, .0038), (-.040, .0, .070, .0022), (-.022, .0, .050, .0020), (-.010, -.085, .150, .0030), (.014, -.090, .170, .0034), (.026, -.090, .140, .0022)]): run = np.maximum(run, np.exp(-((A - x - .0022 * noise(Y * 60, i * 1.7, 0, 250)) / w) ** 2) * sm(y0 + .008, y0 - .004, Y) * sm(-l, -l * .6 + y0 * .4, Y) * (.75 + .4 * noise(A * 260, Y * 30, i, 252)))
    scalp = np.clip(sm(.092, .118, Y + .010 * fbm(A * 60, Y * 60, 0, 3, 271)) + sm(1.35, 1.75, np.abs(o['th'])) * sm(-.05, .0, Y), 0, 1); c = mix(c, np.array([.075, .058, .052]) * (.7 + .6 * (np.sin(A * 2400 + 9 * noise(A * 50, Y * 50, 0, 272)) > .2))[..., None], (.88 * scalp)[..., None])
    run = np.clip(run, 0, 1); c = mix(c, np.array([.16, .016, .014]), (.88 * run)[..., None]); inner = o['kind'] in (1, 2)
    if inner: c = np.broadcast_to(np.array([.32, .055, .055]), c.shape) * (.8 + .3 * noise(A * 240, Y * 240, 0, 261))[..., None]
    r = .66 - .08 * tone; r = mix(r, .13, raw); r = mix(r, .24, run); r = mix(r, .5, np.clip(sew, 0, 1)); r = np.where(inner, .07, r); return dict(d=d, v=v, h=h, col=np.clip(c, 0, 1), rough=r, cav=1 - .4 * cut)
face = Face(UP, LOW, C, curve, (lambda th: .045 + .030 * noise(th * 7, 1.5, 0, 5), lambda th: .185 + .060 * noise(th * 6, 4.5, 0, 6) + .03 * np.cos(th * 3)), sculpt, wc=.34, cols=88, rows=(42, 3, 3, 36)).mesh()

# ---------- mouth ----------
rnd = np.random.RandomState(31)
def along(th, y, inset):
    """A place behind the lips at height y, following the skin over it."""
    th = np.asarray(th, float); y = np.broadcast_to(y, th.shape); t = np.linspace(0, 1, 90); K = spline(LOW, t * .55); Z = np.interp(-y, -K[:, 0], K[:, 1]); w = np.interp(-y, -K[:, 0], K[:, 2]); z0 = np.interp(-y, -K[:, 0], K[:, 3]); return np.stack([w * np.sin(th) * 1.0, y, z0 + (Z - z0) * np.cos(th)], -1) - np.stack([np.sin(th), 0 * th, np.cos(th)], -1) * np.broadcast_to(inset, th.shape)[..., None]
def gums(rig, o, joint, y0, y1, n, full, lower):
    """Gum with the roots of the teeth showing through it, pulled back further than anybody should see."""
    R, K = (9, 89) if full else (3, 17); a, t = np.meshgrid(np.linspace(-.98, .98, K), np.linspace(0, 1, R)); root = np.abs(np.sin((a / .98 + 1) / 2 * np.pi * n)) ** .8; y = mix(y0 + (.0022 if lower else -.0022) * (1 - root), y1, t); P = along(a, y, .0125 - .0040 * root * (1 - .5 * t) - .0030 * np.sin(t * np.pi) + .010 * sm(.8, 1, t)); c = mix(lin([.46, .15, .14]), lin([.21, .030, .030]), t[..., None]) * (.75 + .35 * noise(a * 22, t * 4, 0, 270))[..., None]; c = mix(c, lin([.12, .015, .015]), (.6 * (1 - root) ** 2)[..., None]); return sheet(rig, 'skin', joint, P + o, fold('wet', (a * .08 + .1).ravel(), (t * .05).ravel()).reshape(R, K, 2), c)
def mouth(rig, o, full=True):
    o = np.array(o, float); P = []; n = 14; W1 = np.linspace(-.90, .90, n)
    for low in (False, True):
        q = 1 if low else -1; yb = -.0735 if low else -.0475; at = []
        for i in range(n):
            if (low and i in (4, 11)) or (not low and i == 8): continue
            a = W1[i] + rnd.uniform(-.018, .018); L = (.0185 if abs(a) < .55 else .0150) * (1 + .35 * rnd.rand()); b = along([a], yb, .0085)[0]; e = along([a + rnd.uniform(-.05, .05)], yb + q * L, .0075 + .002 * rnd.rand())[0]; stain = rnd.rand(); at.append((o + b, o + e, (.0046 if abs(a) < .5 else .0052) * (.85 + .2 * rnd.rand()), (0, 0, .0012), lin([.33, .19, .11]), lin(mix(np.array([.74, .69, .55]), np.array([.52, .42, .27]), stain))))
        P.append(teeth(rig, 'jaw' if low else 'head', at, 7 if full else 4, 6 if full else 3, blunt=.72)); P.append(gums(rig, o, 'jaw' if low else 'head', yb + q * .0015, yb - q * (.040 if low else .020), n, full, low))
    b = maw(rig, .036, -.034, -.092, .054, -.035, (.10, .012, .012), 7 if full else 3, 18 if full else 10); b.pos += o; P.append(b); t = np.linspace(0, 1, 10 if full else 4); P.append(strand(rig, 'tongue' if full else 'jaw', o + np.stack([.005 * np.sin(t * 6), -.082 + .012 * np.sin(t * 2.8), mix(-.015, .060, t)], 1), np.interp(t, [0, .5, .85, 1], [.016, .016, .011, .003]), lin([.22, .05, .05]), 10 if full else 5, col1=lin([.34, .12, .12]), flat=.5, up=(0, 1, 0)))
    if full: # spit that has never been wiped away
        for x, l in ((-.022, .030), (.006, .038), (.019, .026)): u = np.linspace(0, 1, 5); P.append(strand(rig, 'head', o + np.stack([x + .002 * np.sin(u * 5), -.060 - l * u, .073 + .003 * np.sin(u * 3)], 1), .0007 + .0007 * np.sin(u * np.pi), lin([.45, .36, .32]), 4))
    return P

# ---------- the bandage ----------
def wrap(rig, o, wraps, cols, rows, joint='head'):
    out = []; th = np.linspace(-np.pi, np.pi, cols); t = np.linspace(0, 1, 160); base, _, info = face.piece(0, th, t); _, y0 = None, None; B, yy = face.base(np.broadcast_to(th, (160, cols)), np.broadcast_to(t[:, None], (160, cols)), False); off = ((base - B) * info['N']).sum(-1); off = np.maximum(blur(off, 4), np.minimum(off, blur(off, 2) + .0015))
    for n, (yc, tilt, ph, wide, lay) in enumerate(wraps):
        v = np.linspace(-1, 1, rows); V, H = np.meshgrid(v, th, indexing='ij'); y = yc + tilt * np.sin(H + ph) + .0020 * noise(H * 2.2, n * 3.0, 0, 280) + V * wide / 2 * (1 + .16 * noise(H * 3, n, 0, 281)) + .0011 * np.sign(V) * (np.abs(V) > .9) * noise(H * 26, V * 2 + n, 0, 282); P = np.zeros((rows, cols, 3)); sag = np.zeros((rows, cols))
        for j in range(cols):
            Yc = B[:, j, 1]; k = np.interp(-y[:, j], -Yc, np.arange(160)); i = np.clip(k.astype(int), 0, 158); g = (k - i)[:, None]; b = B[i, j] * (1 - g) + B[i + 1, j] * g; N = info['N'][i, j]; d = off[i, j]; sag[:, j] = d; P[:, j] = b + N * (.0030 + .0019 * lay + np.maximum(d, -.0075) + .0013 * (1 - V[:, j] ** 2) + .0008 * noise(H[:, j] * 9, V[:, j] * 2 + n, 0, 283))[:, None]
        P[:, -1] = P[:, 0]; A = H * .075; stain = np.clip(sum(1.2 * dab(A, y, s * .0325, .010, .015, .016, 0, 3) + .6 * dab(A, y, s * .033, -.002, .008, .020) for s in SIDES) * (1.25 + .5 * noise(A * 80, y * 80, n, 284)), 0, 1); old = sm(-.1, .6, fbm(A * 25, y * 25, n, 3, 285)); c = lin([.80, .755, .655]) * (.82 + .30 * noise(H * 5, V + n, 0, 286))[..., None]; c = mix(c, lin([.50, .39, .26]), (.55 * old)[..., None]); c = mix(c, lin([.24, .022, .018]), (.95 * stain)[..., None]); c *= mix(.34, 1, sm(1.02, .62, np.abs(V)))[..., None]; out.append(sheet(rig, 'skin', joint, P + o, fold('cloth', (A + 1).ravel(), (V * wide / 2 + .1 + n * .03).ravel()).reshape(rows, cols, 2), c))
    return out
def sutures(rig, o, wraps, n=15):
    """Black thread that holds the bandage to the face, and the eyes shut under it."""
    P = []; th = np.linspace(-1.35, 1.35, n); t = np.linspace(0, 1, 160); G, _, _ = face.piece(0, th, t)
    def on(j, y, up): i = int(np.argmin(np.abs(G[:, j, 1] - y))); p = G[i, j]; return p + unit(np.array([p[0], 0, p[2] + .02])) * up
    for j in range(n): lean = .0035 * np.sin(j * 5.0); yb = -.0080 + .006 * np.sin(th[j] * 2 + 1); a, b = on(j, yb - .0065, -.0005), on(j, yb + .0085, .0070); m = on(j, yb, .0085); P.append(strand(rig, 'head', np.array([a, mix(a, m, .55) + [lean * .3, 0, .001], m, b + [lean, 0, .0005]]) + o, .00095, lin([.055, .045, .05]), 5))
    for s in SIDES:
        for i in range(6): x = s * (.0205 + .0050 * i); y = .0165 + .0012 * np.sin(i * 2.1); z = .0800 - .0050 * abs(i - 2.0) - .0022 * i; P.append(strand(rig, 'head', np.array([(x, y - .0095, z - .0035), (x + s * .001, y - .003, z + .0032), (x - s * .001, y + .004, z + .0032), (x + s * .0012, y + .0100, z - .002)]) + o, .0010, lin([.05, .04, .045]), 5))
    return P
WR = [(.088, .010, .4, .030, 0), (.064, -.012, 1.2, .031, 1), (.020, .009, 2.6, .027, 0), (.042, .013, -.5, .032, 2), (.0120, -.006, .2, .036, 1.4), (.110, -.006, 2.0, .026, 0)]

# ---------- skeletons, hands ----------
JAW = np.array([0, -.016, -.006]); two = lambda l: l + [(b[0][:-1] + 'R', b[1][:-1] + 'R' if b[1].endswith('L') else b[1], np.array(b[2]) * [-1, 1, 1]) for b in l]
flesh = lambda dark=1.0: (lambda p: np.broadcast_to(np.array([.88, .80, .74]) * dark, (len(p), 3)) * (.60 + .6 * (fbm(p[:, 0] * 16, p[:, 1] * 12, p[:, 2] * 16, 4, 77) * .5 + .5))[:, None])
def bloody(w): return lambda p: mix(flesh()(p), lin([.23, .022, .018]), (.92 * np.clip(sm(-.09, -.19, p[:, 1] - w[1]) * (.75 + .6 * fbm(p[:, 0] * 60, p[:, 1] * 30, p[:, 2] * 60, 3, 78)), 0, 1))[:, None])
F5 = [(.034, -.028, .006, (.042, .036, .028), .0074, .80, (.30, .35, .35)), (.0245, -.092, 0, (.046, .032, .024), .0066, .13, (.10, .25, .30)), (.0080, -.098, 0, (.052, .037, .026), .0068, .03, (.10, .25, .30)), (-.0095, -.094, 0, (.047, .034, .025), .0065, -.07, (.10, .26, .32)), (-.0255, -.085, 0, (.036, .025, .021), .0057, -.19, (.12, .28, .34))]
PALM = [((.009, 0, 0), (.028, -.036, .006), .0120, .0098), ((.009, -.005, 0), (.0245, -.090, 0), .0105, .0082), ((.003, -.005, 0), (.0080, -.096, 0), .0108, .0084), ((-.004, -.005, 0), (-.0095, -.092, 0), .0105, .0082), ((-.009, -.005, 0), (-.0255, -.083, 0), .0096, .0072), ((0, .012, 0), (0, -.012, 0), .0155, .0150)]
rough = lambda p: .0012 * fbm(p[..., 0] * 105, p[..., 1] * 60, p[..., 2] * 105, 3, 5); STEEL = (.40, .41, .43)
close = [('neck', '', (0, -.22, -.04)), ('head', 'neck', (0, 0, 0)), ('jaw', 'head', JAW), ('tongue', 'jaw', (0, -.075, -.01)), ('wrap', 'head', (0, .02, 0)), ('thread', 'head', (0, .02, 0))]
hw = np.array([.34, 0, 0]); hb, hp = hand('close', 'L', hw, F5, PALM, .105, 2400, '', .0021, .0052, rough, bloody(hw), forearm=[((0, .012, 0), (0, .30, -.005), .0135, .0185, 'handL'), ((-.012, .012, 0), (-.014, .30, 0), .0098, .012, 'handL')], ncol=STEEL, nr=.36); close += two(hb)
H = np.array([0, 1.695, .040]); body = [('hips', '', (0, 1.00, 0)), ('spine', 'hips', (0, 1.13, -.01)), ('chest', 'spine', (0, 1.33, -.02)), ('neck', 'chest', (0, 1.535, 0)), ('head', 'neck', H), ('jaw', 'head', H + JAW), ('thread', 'head', H + [0, .02, 0]), ('skirtF', 'hips', (0, 1.02, .08)), ('skirtB', 'hips', (0, 1.02, -.08))]
aw = np.array([.240, .925, 0]); arm = [('armL', 'chest', (.160, 1.485, -.02)), ('foreL', 'armL', (.210, 1.205, -.025))]; hb, bp = hand('body', 'L', aw, F5, PALM, .110, 640, 'foreL', .0036, .0052, None, bloody(aw), ncol=STEEL, nr=.7); leg = [('legL', 'hips', (.085, .975, 0)), ('shinL', 'legL', (.100, .520, .01)), ('footL', 'shinL', (.108, .075, -.03))]; body += two(arm + hb + leg); up = {b[0]: b[1] for b in body}; A = {b[0]: np.array(b[2], float) for b in body}

# ---------- what is left of her ----------
def ribs(cx, y0, zc, n, w, joint, open_=True):
    c = []
    for i in range(n):
        y = y0 - i * .031; ww = w * [.66, .84, .95, 1.0, 1.0, .95, .86, .74][i]; dr = .026 + .003 * i
        for s in SIDES:
            top = (2.45 - .17 * ((i * 5 + (s > 0) * 3) % 4)) if open_ else 2.9; a = np.linspace(.12, top, 6); p = [np.array([cx + s * ww * np.sin(q), y - dr * (q / 2.6) ** 1.5, zc - ww * .92 * np.cos(q)]) for q in a]
            for k in range(5): c.append((p[k], p[k + 1], .0082, .0078 if k < 4 else .0030, joint))
    return c
def torso(rig, chest, spine, hips, dy, tris, h, low=True):
    """The front of the ribs is gone or bent outwards; what they used to keep in is mostly still there."""
    o = np.array([0, dy, 0]); c = ribs(0, 1.445, -.020, 8, .104, chest); c += [((0, 1.33, -.075), (0, 1.55, -.020), .024, .024, chest), ((-.15, 1.488, -.02), (.15, 1.488, -.02), .024, .024, chest)]
    for s in SIDES: c += [((s * .018, 1.492, .052), (s * .150, 1.502, .0), .0098, .0115, chest), ((s * .05, 1.43, -.085), (s * .125, 1.48, -.045), .020, .020, chest), ((s * .05, 1.43, -.085), (s * .055, 1.32, -.080), .018, .012, chest), ((s * .034, 1.40, -.01), (s * .040, 1.29, .0), .030, .034, chest)]
    c += [((-.006, 1.36, .02), (.012, 1.31, .03), .026, .020, chest), ((0, 1.27, -.01), (0, 1.17, .0), .034, .038, spine), ((-.03, 1.22, .02), (.035, 1.19, .025), .020, .022, spine), ((.03, 1.17, .02), (-.03, 1.14, .025), .020, .018, spine)] if low else []
    if low: c += [((0, 1.00, 0), (0, 1.15, -.02), .055, .036, hips), ((0, 1.13, -.045), (0, 1.33, -.065), .022, .024, spine), ((-.075, .985, 0), (.075, .985, 0), .058, .058, hips)]
    for i in range(14 if low else 6): y = (1.10 if low else 1.37) + i * .031; z = np.interp(y, [1.0, 1.15, 1.33, 1.55], [-.050, -.058, -.092, -.040]); c.append(((0, y, z), (0, y - .005, z - .020), .0115, .0065, spine if y < 1.31 and low else chest))
    F = Field([(np.array(a) + o, np.array(b) + o, r0, r1, j) for a, b, r0, r1, j in c], .0065, lambda p: .0018 * fbm(p[..., 0] * 48, p[..., 1] * 48, p[..., 2] * 48, 2, 19)); v, f = F.mesh(h, tris); D = np.array([F.one(v, q)[0] for q in F.parts]).argmin(0); isrib = D < 80; y = v[:, 1] - dy
    front = sm(-.045, .0, v[:, 2]) * sm(1.478, 1.452, y) * sm(1.09, 1.13, y); n1 = fbm(v[:, 0] * 45, v[:, 1] * 45, v[:, 2] * 45, 3, 90); bone = lin([.44, .31, .22]); meat = lin([.25, .030, .028]); c0 = flesh(.95)(v); wetc = np.where(isrib[:, None], mix(meat, bone, sm(-.25, .35, n1)[:, None]), meat * (.7 + .8 * (n1 * .5 + .5))[:, None]); c0 = mix(c0, wetc, front[:, None]); r = np.hypot(v[:, 0], v[:, 2] + .02); c0 = c0 * mix(.34, 1, sm(.45, .92, r / .104))[:, None]
    uv = F.wrap(v, 'skin'); uv = np.where((front > .5)[:, None], F.wrap(v, 'wet'), uv); W0 = F.weights(v, up if low else {}, 1.0); tri = f; m = (front > .5)[f]; mixd = m.any(1) & ~m.all(1); extra = []; idx = {}
    # A triangle with a foot in each strip of the atlas would smear across it: its points are doubled.
    V, U, CC, J, WW = list(v), list(uv), list(c0), list(W0[0]), list(W0[1]); tri = f.copy()
    for t in np.where(mixd)[0]:
        for k in range(3):
            i = f[t, k]
            if front[i] <= .5:
                if i not in idx: idx[i] = len(V); V.append(v[i]); U.append(F.wrap(v[i:i + 1], 'wet')[0]); CC.append(c0[i]); J.append(W0[0][i]); WW.append(W0[1][i])
                tri[t, k] = idx[i]
    return Part(rig, 'skin', np.array(V), tri, np.array(U), np.array(CC), (J, np.array(WW)))
def limb(parts, tris, dark=1.0): F = Field(parts, .008, lambda p: .0018 * fbm(p[..., 0] * 60, p[..., 1] * 28, p[..., 2] * 60, 2, 29)); v, f = F.mesh(.0062, tris); return Part('body', 'skin', v, f, F.wrap(v, 'skin'), flesh(dark)(v), F.weights(v, up, 1.4), True)
armp = limb([(A['armL'], A['foreL'], .0300, .0210, 'armL'), (A['armL'], A['armL'] + [.004, -.02, 0], .0380, .0340, 'armL'), (A['foreL'] + [0, .010, -.006], A['foreL'] + [0, -.010, -.006], .0270, .0260, 'foreL'), (A['foreL'], aw, .0215, .0145, 'foreL'), (A['foreL'] + [.010, -.02, .008], aw + [.008, .05, 0], .0160, .0095, 'foreL')], 460)
legp = limb([(A['legL'], A['shinL'], .0520, .0300, 'legL'), (A['shinL'] + [0, .012, .010], A['shinL'] + [0, -.016, .010], .0360, .0330, 'shinL'), (A['shinL'], A['footL'], .0270, .0175, 'shinL'), (A['shinL'] + [0, -.06, -.022], A['shinL'] + [0, -.25, -.018], .0260, .0130, 'shinL'), (A['footL'] + [0, -.025, -.030], A['footL'] + [.004, -.048, .115], .0220, .0170, 'footL'), (A['footL'] + [.004, -.050, .11], A['footL'] + [.008, -.056, .165], .0165, .0100, 'footL')], 480, .85)
def neckp(rig, o, joints, tris, h):
    c = [((0, -.20, -.045), (0, -.12, -.030), .0300, .0290, joints), ((0, -.20, -.022), (0, -.12, -.008), .0125, .0125, joints)] + [((s * .020, -.21, .0), (s * .026, -.11, -.012), .0080, .0080, joints) for s in SIDES]; F = Field([(np.array(a) + o, np.array(b) + o, r0, r1, j) for a, b, r0, r1, j in c], .006); v, f = F.mesh(h, tris); return Part(rig, 'skin', v, f, F.wrap(v, 'skin'), flesh(.9)(v), joints)
DRESS = [.150, .140, .150]
def blood(c, a, y, s, k=.9): return mix(c, lin([.115, .016, .014]), (k * np.clip(s * (1 + .5 * fbm(a * 9, y * 9, 0, 3, 64)), 0, 1))[..., None])
def skirt(rows=16, cols=41):
    r, h = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 2 * np.pi, cols), indexing='ij'); q = spline([(1.155, .074, .062, -.018), (1.10, .098, .082, -.012), (1.00, .150, .118, -.004), (.80, .190, .160, 0), (.58, .220, .200, 0), (.36, .245, .230, -.01)], r); y, w, d, z = [q[..., i] for i in range(4)]; f = (np.abs(np.sin(h * 8 + 1.4 * np.sin(h * 2) + r)) ** .7 - .5) * .040 * sm(.05, .8, r); rag = sm(.72, 1, r) * (.22 * (noise(np.cos(h) * 4, 1, np.sin(h) * 4, 65) * .5 + .5) + .12 * (noise(np.cos(h) * 12, 1, np.sin(h) * 12, 66) > 0)); P = np.stack([(w + f) * np.sin(h), y + rag, z + (d + f) * np.cos(h)], -1); P[:, -1] = P[:, 0]; c = lin(DRESS) * (.55 + 16 * (f + .02))[..., None]; front = np.clip(np.cos(h), 0, 1); c = blood(c, np.sin(h) * 2, y * 2, front * sm(.40, 1.05, y) * 1.15); J, W_ = [], []
    for i in range(rows):
        for j in range(cols): g = float(sm(.10, .55, np.array(r[i, j]))); F_, B_ = max(0, np.cos(h[i, j])), max(0, -np.cos(h[i, j])); L_, R_ = max(0, np.sin(h[i, j])), max(0, -np.sin(h[i, j])); e = [('hips', 1 - g), ('skirtF' if F_ > B_ else 'skirtB', g * .55 * max(F_, B_)), ('legL' if L_ > R_ else 'legR', g * (.45 + .55 * (1 - max(F_, B_)))), ('hips', 0)]; t = sum(x[1] for x in e); J.append([x[0] for x in e]); W_.append([x[1] / t for x in e])
    return sheet('body', 'skin', (J, np.array(W_)), P, fold('cloth', (h * .12).ravel(), (r * .8).ravel()).reshape(rows, cols, 2), c)
def straps(rig, dy, chest, cols=29):
    """Linen wound over the shoulders and under the arms, across the top of the breast."""
    out = []
    for n, (yc, w, tl, off) in enumerate([(1.462, .046, .010, 0), (1.440, .040, -.016, .004)]):
        v, h = np.meshgrid(np.linspace(-1, 1, 4), np.linspace(0, 2 * np.pi, cols), indexing='ij'); y = yc + v * w / 2 + tl * np.sin(h + n) + .004 * noise(np.cos(h) * 5, v, np.sin(h) * 5 + n, 67); k = 1 + .05 * noise(np.cos(h) * 6, v * 2, np.sin(h) * 6, 68); rx = np.interp(y, [1.40, 1.45, 1.50], [.124, .128, .120]) + off; P = np.stack([rx * np.sin(h) * k, y + dy, -.022 + (rx - .014) * np.cos(h) * k], -1); P[:, -1] = P[:, 0]; c = lin([.52, .46, .36]) * mix(.45, 1, sm(1.02, .6, np.abs(v)))[..., None]; c = blood(c, np.sin(h) * 2, y * 6, np.clip(np.cos(h), 0, 1) * .75 + .1); out.append(sheet(rig, 'skin', chest, P, fold('cloth', (h * .11).ravel(), (v * w / 2 + .1).ravel()).reshape(4, cols, 2), c))
    for s in SIDES: t, v = np.meshgrid(np.linspace(0, np.pi, 11), np.linspace(-1, 1, 3), indexing='ij'); P = np.stack([s * (.088 + v * .020), 1.440 + .092 * np.sin(t) + dy, -.022 + .098 * np.cos(t)], -1); c = lin([.50, .44, .35]) * mix(.5, 1, 1 - np.abs(v))[..., None]; c = blood(c, t, v, .3 + .3 * np.cos(t)); out.append(sheet(rig, 'skin', chest, P, fold('cloth', (t * .1).ravel(), (v * .02 + .05).ravel()).reshape(11, 3, 2), c))
    return out
O = np.zeros(3); parts = mouth('close', O) + wrap('close', O, WR, 81, 5, 'wrap') + sutures('close', O, WR) + [neckp('close', O, 'neck', 420, .0045), torso('close', 'neck', 'neck', 'neck', -1.700, 2300, .0055, False)] + straps('close', -1.700, 'neck') + hp
parts += mouth('body', H, False) + wrap('body', H, WR[2:], 25, 3) + [neckp('body', H, 'neck', 130, .007), torso('body', 'chest', 'spine', 'hips', 0, 2500, .0072), armp, legp, skirt()] + straps('body', 0, 'chest', 21) + bp
def skin(x, y): t = fbm(x * 36, y * 36, 0, 4, 3) * .5 + .5; fo = fbm(x * 230 + 2 * noise(x * 40, y * 40, 0, 5), y * 60, 0, 3, 6); v = sm(.05, 0, np.abs(noise(x * 20 + 3 * y, y * 36, 0, 17))) * sm(-.1, .4, noise(x * 12, y * 12, 1, 18)); sc = sm(.03, .0, np.abs(noise(x * 13 + 4, y * 30, 0, 19))) * sm(.1, .4, noise(x * 9, y * 9, 3, 20)); c = mix(np.array([.70, .625, .555]), np.array([.50, .455, .415]), t[..., None]); c = mix(c, np.array([.32, .28, .35]), (.4 * v)[..., None]); c = mix(c, np.array([.40, .15, .13]), (.7 * sc)[..., None]); c = mix(c, np.array([.18, .12, .10]), (.16 * sm(.1, .8, -fo))[..., None]); return c, .00035 * fo + .0004 * v + .0006 * sc, .64 - .08 * t
def cloth(x, y): k = np.maximum(np.sin(x * 2 * np.pi * 170), np.sin(y * 2 * np.pi * 170)) * .5 + .5; n = fbm(x * 30, y * 30, 0, 4, 11); hole = np.sin(x * 2 * np.pi * 170) * np.sin(y * 2 * np.pi * 170); return np.clip(np.stack([.84 + .12 * n + .12 * (k - .6)] * 3, -1), 0, 1), .0005 * k + .0010 * n, .95 - .03 * k + 0 * hole
def wet(x, y): n = fbm(x * 150, y * 150, 0, 4, 15); return np.clip(np.stack([.90 + .10 * n] * 3, -1), 0, 1), .00055 * n, .065 + .03 * np.abs(n)
if __name__ == '__main__': maps('seamstress', face.paint(), strips(skin, cloth, wet)); glb('seamstress', face, dict(close=close, body=body), parts)
