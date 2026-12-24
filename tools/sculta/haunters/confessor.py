# The Confessor (CS15): 2.4 m of black wool with a porcelain face that has been broken and put back. Writes client/src/assets/monsters/confessor/.
from confessor_kit import *

# ---------- the face ----------
UP = [(.156, -.010, .004, -.02, .01), (.146, .036, .044, -.02, .055), (.118, .073, .064, -.02, .085), (.078, .090, .0725, -.02, .10), (.036, .093, .0735, -.018, .10), (.0, .088, .0725, -.015, .095), (-.036, .085, .069, -.012, .085), (-.066, .083, .062, -.01, .075)]
LOW = [(-.066, .083, .062, -.01, .075), (-.092, .080, .054, -.008, .066), (-.117, .080, .043, -.005, .058), (-.139, .070, .030, .0, .052), (-.148, .045, .030, .0, .05), (-.153, .020, .038, -.01, .045), (-.195, .014, .041, -.02, .045), (-.330, -.002, .050, -.04, .045)]
SIDES = (-1, 1)
def sculpt(o):
    A0, Y = o['A'], o['Y']; A = A0 + 0.0022 * noise(A0 * 22, Y * 22, 0, 3) + 0.0015; Y = Y + 0.0018 * noise(A0 * 18, Y * 18, 5, 4); f = o['front']; d = 0.0016 * fbm(A * 40, Y * 40, 0, 3, 8)
    for s in SIDES:
        q = 1.0 if s > 0 else 0.93; a = s * A
        d = d + 0.0085 * dab(a, Y, .029, .043 + .002 * s, .024, .0085, -.20); d = d - 0.030 * q * dab(a, Y, .0325, .012 - .002 * s, .0195, .0205, -.38, 3.0); d = d - 0.007 * dab(a, Y, .040, -.006, .018, .009, -.5)
        d = d + 0.0095 * dab(a, Y, .052, -.021, .019, .0085, .42); d = d - 0.0165 * dab(a, Y, .046, -.062, .016, .032, .12); d = d - 0.009 * dab(a, Y, .066, .046, .016, .026); d = d + 0.005 * dab(a, Y, .052, -.098, .010, .024, .5)
        d = d - 0.0042 * line(a, Y, [(.0125, -.030), (.023, -.044), (.0315, -.064), (.034, -.086)], .0036, .0052); d = d + 0.0030 * line(a, Y, [(.018, -.030), (.030, -.043), (.040, -.064)], .005)
        d = d + 0.0065 * dab(a, Y, .0105, -.0305, .0055, .0060); d = d - 0.0085 * dab(a, Y, .0060, -.0375, .0034, .0026, .4); d = d + 0.006 * line(a, Y, [(.018, -.160), (.012, -.250)], .006)
    nose = line(A, Y, [(0, .034), (.0006, .008), (0, -.026)], .0072, .0086); v = np.zeros(A.shape + (3,)); v[..., 2] = nose * mix(.0075, .0185, sm(.034, -.024, Y)) * f + .0055 * dab(A, Y, 0, -.0265, .0085, .0075) * f
    d = d + 0.0055 * dab(A, Y, 0, -.128, .017, .012) - 0.0045 * dab(A, Y, 0, -.099, .024, .0055) - 0.0022 * dab(A, Y, 0, -.050, .0035, .010) + 0.0032 * o['lip'] - 0.0030 * dab(A, Y, 0, .052, .0055, .010)
    d = d - 0.0014 * sum(line(A, Y, [(-.040, .066 + i * .012), (-.012, .061 + i * .013), (.010, .063 + i * .013), (.042, .070 + i * .012)], .0016) for i in range(3))
    # --- what the grid is too coarse for: it has been broken before ---
    wa, wy = A + 0.004 * noise(A * 90, Y * 90, 0, 12), Y + 0.004 * noise(A * 90, Y * 90, 0, 13); f1, f2, who = cells(wa * 52, wy * 46, 5); e1, e2, _ = cells(wa * 170, wy * 170, 6); hurt = sm(-.35, .45, noise(A * 26, Y * 26, 0, 21) + 0.9 * dab(A, Y, -.034, -.010, .040, .050) + 0.5 * dab(A, Y, .02, .09, .03, .03))
    big = sm(.060, .012, f2 - f1) * hurt; fine = sm(.055, .015, e2 - e1) * sm(.25, .75, hurt + 0.3 * noise(A * 60, Y * 60, 2, 9)) * 0.55
    rays = sum(line(wa, wy, p, .0011, .0004) for p in ([(-.030, .040), (-.026, .070), (-.036, .092), (-.030, .125)], [(-.050, .006), (-.070, .002), (-.088, .012)], [(-.036, -.012), (-.040, -.040), (-.030, -.062)], [(.030, .040), (.040, .066), (.034, .082)], [(.004, .060), (-.010, .085), (-.002, .115)], [(.034, -.012), (.044, -.030)], [(-.012, -.085), (-.020, -.110), (-.016, -.135)]))
    crack = np.clip(np.maximum(np.maximum(big, fine), np.clip(rays, 0, 1)), 0, 1); gone = (who > 0.80) * sm(.03, .09, f2 - f1) * sm(.62, .78, hurt); pores = fbm(A * 900, Y * 900, 0, 2, 30)
    socket = np.clip(sum(dab(s * A, Y, .0325, .012 - .002 * s, .0185, .0195, -.38, 3.4) for s in SIDES), 0, 1); inner = 1.0 if o['kind'] in (1, 2) else 0.0
    h = -0.0011 * crack - 0.0019 * gone + 0.00008 * pores + 0.00035 * (who - .5) * hurt * sm(.02, .06, f2 - f1)
    # Ivory, grey where it was handled, and what has run out of the eyes for a very long time.
    tone = 0.5 + 0.5 * fbm(A * 30, Y * 30, 0, 4, 41); c = mix(np.array([.80, .785, .735]), np.array([.60, .615, .60]), tone[..., None]); c = mix(c, np.array([.50, .43, .34]), (0.55 * sm(.15, .7, fbm(A * 55, Y * 40, 3, 3, 44)))[..., None])
    run = 0
    for s in SIDES:
        for i, (x, l, w) in enumerate([(.024, .085, .0030), (.031, .120, .0042), (.038, .060, .0026), (.0275, .045, .0020)]): wob = .0022 * noise(Y * 60, i + s * 3.0, 0, 50); run = np.maximum(run, np.exp(-((s * A - x - wob - .10 * np.maximum(0, -Y) * (x - .028)) / w) ** 2) * sm(.012, -.004, Y) * sm(-l, -l * .35, Y - 0.0) * (0.75 + 0.35 * noise(A * 300, Y * 25, i, 52)))
    c = mix(c, np.array([.045, .040, .042]), np.clip(run * 0.92, 0, 1)[..., None]); shade = np.clip(sum(dab(s * A, Y, .033, .008, .028, .030, -.3) for s in SIDES), 0, 1); c = c * (1 - 0.55 * shade)[..., None]; c = mix(c, np.array([.018, .017, .020]), sm(.30, .75, socket)[..., None])
    lips = np.clip(o['lip'] * 1.1, 0, 1) * (np.abs(o['th']) < .52); c = mix(c, np.array([.12, .085, .095]), (lips * (0.72 + 0.28 * noise(A * 500, Y * 60, 0, 60)))[..., None]); c = mix(c, np.array([.030, .022, .020]), (0.93 * crack)[..., None]); c = mix(c, np.array([.10, .028, .022]), gone[..., None])
    if inner: c = np.broadcast_to(np.array([.16, .030, .030]), c.shape) * (0.8 + 0.4 * noise(A * 260, Y * 260, 0, 61))[..., None]
    neck = sm(-.146, -.175, Y); c = mix(c, c * np.array([.55, .56, .60]), neck[..., None]); r = 0.85 - 0.12 * tone - 0.45 * np.clip(run, 0, 1); r = mix(r, 0.10, sm(.3, .8, socket)); r = mix(r, 0.22, gone); r = mix(r, 0.42, lips); r = np.where(inner > 0, 0.08, r)
    return dict(d=d, v=v, h=h, col=np.clip(c, 0, 1), rough=r, cav=1 - 0.5 * crack)
face = Face(UP, LOW, .50, lambda th: -.0035 * np.cos(th * 2.6) * (np.abs(th) < 1.2) + .0, (lambda th: .012 + .006 * noise(th * 9, 1.5, 0, 2), lambda th: .012 + .006 * noise(th * 8, 4.5, 0, 3)), sculpt).mesh()

# ---------- mouth, eyes ----------
rnd = np.random.RandomState(4)
def mouth(rig, o, full=True):
    o = np.array(o); BONE, OLD = lin([.70, .67, .58]), lin([.24, .17, .12]); GUM = lin([.36, .07, .07]); n = 13 if full else 9; P = []
    x, z, f = arch(n, .0275, .030, .044, 1.2); up = [(o + [x[i], -.055, z[i]], o + [x[i] * (.86 + .1 * rnd.rand()), -.055 - (.026 + .014 * rnd.rand()) * (1.25 if abs(i - n // 2) in (2, 3) else 1), z[i] - .004 + .003 * rnd.rand()], .0036 + .0009 * rnd.rand(), (0, 0, .0025), OLD, BONE * (.75 + .3 * rnd.rand())) for i in range(n)]
    x, z, f = arch(n, .0250, .027, .043, 1.2); lo = [(o + [x[i], -.084, z[i]], o + [x[i] * (.9 + .1 * rnd.rand()), -.084 + (.020 + .013 * rnd.rand()), z[i] - .002 + .003 * rnd.rand()], .0033 + .0008 * rnd.rand(), (0, 0, .002), OLD, BONE * (.7 + .3 * rnd.rand())) for i in range(n)]
    s, k = (6, 6) if full else (4, 3); P += [teeth(rig, 'head', up, s, k, blunt=.42), teeth(rig, 'jaw', lo, s, k, blunt=.40)]
    m = 25 if full else 9; x, z, f = arch(m, .0255, .0285, .042, 1.15); bump = .0014 * np.abs(np.sin(np.linspace(0, np.pi * 13, m))); P.append(strand(rig, 'head', o + np.stack([x, -.0525 + bump, z], 1), .0078 + bump, GUM, 8 if full else 5)); x, z, f = arch(m, .0240, .026, .041, 1.15); P.append(strand(rig, 'jaw', o + np.stack([x, -.0865 - bump, z], 1), .0074 + bump, GUM * .8, 8 if full else 5))
    b = maw(rig, .031, -.045, -.094, .060, -.030, rings=7 if full else 3, segs=18 if full else 10); b.pos += o; P.append(b)
    t = np.linspace(0, 1, 9 if full else 4); P.append(strand(rig, 'tongue' if full else 'jaw', o + np.stack([.003 * np.sin(t * 5), -.0835 + .010 * np.sin(t * 2.6), mix(-.012, .062, t)], 1), np.interp(t, [0, .5, .85, 1], [.015, .0165, .012, .004]), lin([.30, .10, .10]), 10 if full else 5, col1=lin([.24, .15, .16]), flat=.5, up=(0, 1, 0)))
    for s in SIDES: P.append(ball(rig, 'head', o + [s * .0335, .0125 - .002 * s, .0415], .0150, lambda d, s=s: np.where((np.hypot(d[:, 0] + .04 * s, d[:, 1] + .05) < .24)[:, None], lin([.93, .95, .90]), np.where((np.hypot(d[:, 0] + .04 * s, d[:, 1] + .05) < .36)[:, None], lin([.20, .22, .22]), lin([.045, .040, .045]))), 24 if full else 8, 18 if full else 6))
    return P

# ---------- cloth ----------
def hood(rig, o, grow, z0, back, down, col, seed, rows, cols, joint='head', stain=0.0):
    """Over the head from the edge of the face to the neck. It stops beside the jaw: nothing holds the jaw."""
    S = np.linspace(-1, 1, cols); R = np.linspace(0, 1, rows); s, r = np.meshgrid(S, R); arc = np.clip(np.abs(s) / .62, 0, 1); low = np.clip((np.abs(s) - .62) / .38, 0, 1); h = np.pi / 2 * arc * np.sign(s)
    a = mix(.0735, .102, sm(0, .45, r)) + grow; b = mix(.108, .150, sm(0, .45, r)) + grow; shut = np.sqrt(np.clip(1 - sm(.45, 1, r) ** 2 * .93, 0, 1)); y = .004 + b * np.cos(h) * shut - low * down * mix(1, .85, r); x = a * np.sin(h) * mix(1, shut, .75) * (1 + .10 * low * sm(.3, 1, r)); x = np.where(low > 0, np.sign(s) * a * mix(1, shut, .75) * mix(1, .86 + .30 * r, low), x)
    z = mix(z0 - .034 * np.sin(np.abs(h)) ** 2 - .020 * low, back, sm(0, 1, r)); f = .0035 * np.sin(s * 23 + 3 * noise(s * 4, r * 3, 0, seed)) * sm(0, .3, r) + .005 * fbm(s * 5, r * 5, 0, 3, seed + 2) * sm(0, .2, r); hem = .0030 * np.exp(-(r / .05) ** 2)
    P = np.stack([x * (1 + (f + hem) * 9), y + (f + hem) * np.cos(h), z + hem], -1) + np.array(o); L = np.stack([s * .28, r * .24], -1); k = 0.72 + 0.28 * fbm(s * 9, r * 9, 0, 3, seed + 4); c = lin(col) * k[..., None] ** 1.6; c = mix(c, lin([.10, .055, .040]), (stain * np.clip(sm(.05, .6, fbm(s * 5, r * 4, 1, 3, seed + 5)) + .8 * low * sm(.6, 0, r), 0, 1))[..., None]); c *= mix(.45, 1, sm(0, .09, r))[..., None]
    return sheet(rig, 'skin', joint, P, fold('cloth', L[..., 0].ravel() + 1, L[..., 1].ravel()).reshape(rows, cols, 2), c)
WOOL, LINEN = [.085, .085, .100], [.50, .48, .43]

# ---------- skeletons ----------
JAW = np.array([0, -.022, -.004])
close = [('neck', '', (0, -.22, -.03)), ('head', 'neck', (0, 0, 0)), ('jaw', 'head', JAW), ('tongue', 'jaw', (0, -.08, -.005))]
H = np.array([0, 2.150, .045]); body = [('hips', '', (0, 1.25, 0)), ('spine', 'hips', (0, 1.50, 0)), ('chest', 'spine', (0, 1.74, 0)), ('neck', 'chest', (0, 1.97, 0)), ('head', 'neck', H), ('jaw', 'head', H + JAW)]
for n, x, z in (('F', 0, .16), ('B', 0, -.16), ('L', .17, 0), ('R', -.17, 0)): body += [(f'hem{n}', 'hips', (x, .95, z)), (f'low{n}', f'hem{n}', (x * 1.5, .48, z * 1.5))]
body += [('veil', 'head', H + [0, .13, .02]), ('veil2', 'veil', H + [0, -.02, .12]), ('tail', 'head', H + [0, -.02, -.14]), ('tail2', 'tail', H + [0, -.42, -.20])]

F5 = [(.036, -.030, .006, (.048, .044, .036), .0070, .78, (.30, .35, .35)), (.0265, -.102, 0, (.060, .046, .036), .0062, .11, (.06, .20, .30)), (.0085, -.109, 0, (.068, .053, .040), .0064, .02, (.05, .18, .30)), (-.0100, -.105, 0, (.063, .049, .037), .0061, -.06, (.05, .20, .32)), (-.0270, -.095, 0, (.047, .035, .030), .0054, -.17, (.08, .24, .34))]
PALM = [((.010, .0, 0), (.030, -.040, .006), .0120, .0095), ((.010, -.005, 0), (.0265, -.100, 0), .0100, .0076), ((.003, -.005, 0), (.0085, -.107, 0), .0105, .0078), ((-.004, -.005, 0), (-.0100, -.103, 0), .0100, .0076), ((-.010, -.005, 0), (-.0270, -.093, 0), .0092, .0068), ((0, .012, 0), (0, -.012, 0), .0150, .0145)]
def pallor(w):
    def f(p):
        y = p[:, 1] - w[1]; k = sm(-.19, -.275, y)[:, None]; c = np.broadcast_to(np.array([.92, .92, .92]), (len(p), 3)); c = mix(c, np.array([.16, .14, .15]), k * .9); return c * (0.75 + 0.5 * (fbm(p[:, 0] * 40, p[:, 1] * 40, p[:, 2] * 40, 3, 7) * .5 + .5))[:, None]
    return f
rough = lambda p: 0.0011 * fbm(p[..., 0] * 95, p[..., 1] * 60, p[..., 2] * 95, 3, 5)
hw = np.array([.34, 0, 0]); hb, hp = hand('close', 'L', hw, F5, PALM, .030, 2600, '', .0021, .0055, rough, pallor(hw), forearm=[((0, .012, 0), (0, .22, -.004), .0125, .0170, 'handL'), ((-.010, .012, 0), (-.012, .22, 0), .0095, .011, 'handL')]); close += hb + [(b[0][:-1] + 'R', b[1][:-1] + 'R' if b[1] else '', np.array(b[2]) * [-1, 1, 1]) for b in hb]
arm = [('armL', 'chest', (.175, 1.865, -.005)), ('foreL', 'armL', (.215, 1.455, -.015))]; bw = np.array([.235, 1.060, 0]); hb, bp = hand('body', 'L', bw, F5, PALM, .032, 760, 'foreL', .0036, .0055, None, pallor(bw), forearm=[((0, .012, 0), (-.004, .10, -.003), .0135, .016, 'handL')]); arm += hb; body += arm + [(b[0][:-1] + 'R', b[1][:-1] + 'R' if b[1].endswith('L') else b[1], np.array(b[2]) * [-1, 1, 1]) for b in arm]

# ---------- the habit ----------
def habit(rows=30, cols=57):
    K = [(2.03, .070, .075, -.005), (1.965, .100, .092, -.008), (1.90, .185, .115, -.010), (1.78, .205, .140, 0), (1.55, .165, .130, .004), (1.30, .160, .130, .004), (.95, .215, .185, 0), (.45, .300, .275, -.01), (.03, .375, .350, -.03)]
    r, h = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 2 * np.pi, cols), indexing='ij'); q = spline(K, r ** .9); y, w, d, z0 = [q[..., i] for i in range(4)]; g = sm(1.75, .3, y); ph = h * 11 + 1.6 * np.sin(h * 2 + 1) + 1.2 * np.sin(h * 3 + r * 3)
    pl = (np.abs(np.sin(ph / 1)) ** .6 - .6) * .060 * g + .012 * np.sin(h * 5 + r * 6) * sm(1.95, 1.6, y) + .010 * noise(np.cos(h) * 4, r * 9, np.sin(h) * 4, 3); rag = sm(.90, 1, r) * (.16 * (noise(np.cos(h) * 5, 1, np.sin(h) * 5, 8) * .5 + .5) + .13 * (noise(np.cos(h) * 13, 2, np.sin(h) * 13, 9) > .1)); k = 1 + pl / np.maximum(w, .12)
    P = np.stack([w * np.sin(h) * k, y + rag, z0 + d * np.cos(h) * k], -1); c = lin(WOOL) * (.62 + .9 * (pl / .06 + .5) * .5)[..., None]; dust = sm(.75, .05, y + .22 * fbm(np.cos(h) * 3, y * 3, np.sin(h) * 3, 3, 14)); c = mix(c, lin([.235, .215, .185]), (dust * .75)[..., None]); wet = sm(.15, .6, fbm(np.sin(h) * 3, y * 1.6, np.cos(h) * 3, 3, 19)) * np.clip(np.cos(h), 0, 1) * sm(1.9, 1.5, y) * sm(.5, 1.1, y); c = mix(c, lin([.13, .030, .026]), (wet * .8)[..., None])
    bib = sm(.85, .70, np.abs((h + np.pi) % (2 * np.pi) - np.pi) + .12 * noise(r * 40, 1, 0, 72)) * sm(1.62, 1.70, y + .04 * np.cos(h * 3)); c = mix(c, lin([.42, .40, .355]) * (.8 + 4 * pl)[..., None], bib[..., None]); c = mix(c, lin([.12, .035, .028]), (bib * sm(0, .4, fbm(h * 6, y * 5, 0, 3, 73)) * .9)[..., None])
    P[:, -1] = P[:, 0]; J, Wt = [], []
    for i in range(rows):
        for j in range(cols):
            Y, a = y[i, j], h[i, j]; side = {'F': max(0, np.cos(a)), 'B': max(0, -np.cos(a)), 'L': max(0, np.sin(a)), 'R': max(0, -np.sin(a))}; w = {}
            up = [('chest', 1.74), ('spine', 1.50), ('hips', 1.25)]
            if Y > 1.74: w['chest'] = 1
            elif Y > 1.5: k = (Y - 1.5) / .24; w = {'chest': k, 'spine': 1 - k}
            elif Y > 1.15: k = (Y - 1.15) / .35; w = {'spine': k, 'hips': 1 - k}
            else:
                g1 = float(sm(1.15, .75, np.array(Y))); g2 = float(sm(.62, .25, np.array(Y))); t = side['F'] + side['B'] + side['L'] + side['R']; w = {'hips': 1 - g1}; two = sorted(side.items(), key=lambda e: -e[1])[:2]; t = two[0][1] + two[1][1]
                for n, s in two: w[f'{"low" if g2 > .5 else "hem"}{n}'] = g1 * s / t
            it = list(w.items())[:4]; J.append([e[0] for e in it] + [it[0][0]] * (4 - len(it))); Wt.append([e[1] for e in it] + [0] * (4 - len(it)))
    return sheet('body', 'skin', (J, np.array(Wt)), P, fold('cloth', (h * .22).ravel(), y.ravel() * .8).reshape(rows, cols, 2), c)
def sleeve(rows=12, cols=17):
    A, B, C = np.array([.150, 1.89, -.005]), np.array([.215, 1.455, -.015]), np.array([.235, 1.10, 0]); r, h = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 2 * np.pi, cols), indexing='ij'); p = np.where((r < .52)[..., None], mix(A, B, (r / .52)[..., None]), mix(B, C, ((r - .52) / .48)[..., None])); R = np.interp(r, [0, .12, .5, .8, 1], [.050, .074, .066, .088, .118]); f = 1 + .13 * np.sin(h * 5 + r * 7) * sm(.2, 1, r) + .10 * noise(np.cos(h) * 3, r * 5, np.sin(h) * 3, 31)
    P = p + np.stack([R * f * np.cos(h), -.10 * sm(.75, 1, r) * (.5 - .5 * np.sin(h)) - .05 * sm(.92, 1, r) * (noise(np.cos(h) * 5, 1, np.sin(h) * 5, 33) + .3), R * f * np.sin(h)], -1); P[:, -1] = P[:, 0]; w = sm(.40, .62, r).ravel(); c = lin(WOOL) * (.55 + .5 * f)[..., None] * mix(1, .6, sm(.9, 1, r))[..., None]; g = sheet('body', 'skin', ([['foreL', 'armL', 'armL', 'armL']] * (rows * cols), np.stack([w, 1 - w, 0 * w, 0 * w], 1)), P, fold('cloth', (h * .09).ravel(), (r * .8).ravel()).reshape(rows, cols, 2), c); g.mirror = True; return g
def tail(rows=14, cols=21):
    """The veil down its back, in black."""
    s, r = np.meshgrid(np.linspace(-1, 1, cols), np.linspace(0, 1, rows)); w = mix(.105, .30, sm(0, .8, r)); x = s * w; z = -.045 - .12 * (1 - s * s) * mix(1, 1.25, r) - .06 * r + .018 * np.sin(s * 14 + 2 * r) * r; y = -.02 - .86 * r - .10 * r * noise(s * 6, 1, 0, 40) - .10 * sm(.9, 1, r) * (noise(s * 17, 2, 0, 41) > 0); P = np.stack([x, y, z], -1) + H; k = sm(.1, .6, r).ravel(); return sheet('body', 'skin', ([['tail', 'tail2', 'tail', 'tail']] * (rows * cols), np.stack([1 - k, k, 0 * k, 0 * k], 1)), P, fold('cloth', x.ravel() + 1, -y.ravel()).reshape(rows, cols, 2), lin(WOOL) * (.7 + .5 * np.sin(s * 14 + 2 * r) ** 2)[..., None])

def collar(rows=13, cols=49):
    """Shoulders for the close-up: linen on the breast, wool over it, and all of it out of the light."""
    r, h = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 2 * np.pi, cols), indexing='ij'); q = spline([(-.150, .058, .050, -.035), (-.190, .072, .062, -.035), (-.235, .150, .095, -.045), (-.300, .215, .120, -.05), (-.420, .235, .140, -.05), (-.600, .240, .150, -.05)], r); y, w, d, z = [q[..., i] for i in range(4)]; f = .010 * np.sin(h * 17 + 3 * np.sin(h * 3)) * sm(0, .5, r) + .012 * noise(np.cos(h) * 4, r * 6, np.sin(h) * 4, 71); P = np.stack([(w + f) * np.sin(h), y + .006 * np.sin(h * 9), z + (d + f) * np.cos(h)], -1); P[:, -1] = P[:, 0]
    bib = sm(.62, .50, np.abs((h + np.pi) % (2 * np.pi) - np.pi) + .10 * noise(r * 9, 1, 0, 72)) * sm(1.0, .85, r); c = mix(lin(WOOL), lin(LINEN), bib[..., None]) * np.clip(.30 + 16 * (f + .006), .10, .55)[..., None]; run = sm(-.1, .5, fbm(h * 7, r * 2.2, 0, 3, 73)) * bib; c = mix(c, lin([.12, .035, .028]), (run * .9)[..., None]); return sheet('close', 'skin', 'neck', P, fold('cloth', (h * .16).ravel(), r.ravel() * .4).reshape(rows, cols, 2), c)
def cuff(rows=9, cols=17):
    r, h = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 2 * np.pi, cols), indexing='ij'); R = mix(.052, .070, r) * (1 + .16 * np.sin(h * 5 + r * 5) + .10 * noise(np.cos(h) * 3, r * 4, np.sin(h) * 3, 75)); P = np.stack([hw[0] + R * np.cos(h), .085 + .34 * r - .03 * sm(.25, 0, r) * noise(np.cos(h) * 4, 1, np.sin(h) * 4, 76), R * np.sin(h) * .8], -1); P[:, -1] = P[:, 0]; g = sheet('close', 'skin', 'handL', P, fold('cloth', (h * .07).ravel(), (r * .4).ravel()).reshape(rows, cols, 2), lin(WOOL) * (.4 + .8 * sm(0, .15, r))[..., None]); g.mirror = True; return g
parts = [collar(), cuff()] + mouth('close', (0, 0, 0)) + [hood('close', (0, 0, 0), 0, .094, -.085, .20, LINEN, 3, 14, 61, stain=.85), hood('close', (0, .006, -.030), .022, .064, -.12, .27, WOOL, 9, 13, 57)] + hp
parts += mouth('body', H, False) + [hood('body', H, 0, .094, -.085, .20, LINEN, 3, 7, 31, stain=.85), hood('body', H + [0, .006, -.030], .030, .060, -.155, .27, WOOL, 9, 8, 33), habit(), sleeve(), tail()] + bp

def skin(x, y):
    f1, f2, _ = cells(x * 26 + .3 * noise(x * 50, y * 50, 0, 7), y * 26 + .3 * noise(x * 50, y * 50, 4, 7), 2); c = sm(.030, .006, f2 - f1) * sm(.0, .5, noise(x * 17, y * 17, 0, 1)); t = fbm(x * 40, y * 40, 0, 4, 3) * .5 + .5; fold_ = fbm(x * 260 + 2 * noise(x * 40, y * 40, 0, 5), y * 45, 0, 3, 6); vein = sm(.05, .0, np.abs(noise(x * 24 + 3 * y, y * 38, 0, 17))) * sm(-.2, .4, noise(x * 14, y * 14, 1, 18))
    col = mix(np.array([.74, .73, .69]), np.array([.47, .48, .49]), t[..., None]); col = mix(col, np.array([.30, .31, .37]), (.45 * vein)[..., None]); col = mix(col, np.array([.10, .08, .08]), (.8 * c + .22 * sm(.2, .8, -fold_))[..., None]); return col, -.0005 * c + .00030 * fold_ + .00025 * vein + .00006 * fbm(x * 900, y * 900, 0, 2, 8), .80 - .1 * t
def cloth(x, y): w = np.sin(x * 2 * np.pi * 300) * .5 + .5; v = np.sin(y * 2 * np.pi * 300) * .5 + .5; k = np.where(np.sin(x * np.pi * 300) * np.sin(y * np.pi * 300) > 0, w, v); n = fbm(x * 30, y * 30, 0, 4, 11); return np.clip(np.stack([.80 + .12 * n + .10 * (k - .5)] * 3, -1), 0, 1), .00035 * k + .0009 * n, .96 - .03 * k
def wet(x, y): n = fbm(x * 160, y * 160, 0, 4, 15); return np.clip(np.stack([.90 + .10 * n] * 3, -1), 0, 1), .00055 * n, .065 + .03 * np.abs(n)
if __name__ == '__main__': maps('confessor', face.paint(), strips(skin, cloth, wet), (66, 82, 74)); glb('confessor', face, dict(close=close, body=body), parts)
