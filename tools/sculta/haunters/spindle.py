# The Spindle (CS15): three metres of somebody who was pulled. Lidless, a neck that has been broken sideways, and a grin from ear to ear full of needles.
# Writes client/src/assets/monsters/spindle/.
from confessor_kit import *
SIDES = (-1, 1); C = 1.28
UP = [(.150, -.020, .004, -.03, .01), (.141, .030, .046, -.03, .060), (.112, .070, .068, -.03, .090), (.074, .086, .0725, -.03, .100), (.040, .088, .0715, -.028, .098), (.008, .083, .071, -.025, .090), (-.022, .083, .069, -.02, .080), (-.050, .086, .066, -.015, .072)]
LOW = [(-.050, .086, .066, -.015, .072), (-.074, .083, .060, -.012, .066), (-.098, .080, .048, -.008, .058), (-.119, .070, .033, -.002, .052), (-.128, .044, .030, 0, .046), (-.134, .012, .030, -.012, .038), (-.146, -.004, .025, -.022, .030), (-.170, -.016, .015, -.026, .012)]
curve = lambda th: .052 * np.minimum(np.abs(th) / C, 1.25) ** 1.9 + .002 * np.sin(th * 5)
def sculpt(o):
    A0, Y = o['A'], o['Y']; A = A0 + .0026 * noise(A0 * 20, Y * 20, 0, 103) - .001; Y = Y + .0022 * noise(A0 * 17, Y * 17, 5, 104); d = .0018 * fbm(A * 36, Y * 36, 0, 3, 108); f = o['front']; lipd = np.where(o['low'], o['q'], 1 - o['q']); near = np.abs(o['th']) < C * 1.25
    for s in SIDES:
        a = s * A; e = .0345 if s > 0 else .0325; ey = .027 if s > 0 else .031
        d = d + .0095 * dab(a, Y, .032, .057, .027, .0085, -.16) - .0230 * dab(a, Y, e, ey, .0205, .0190, 0, 3.0) + .0036 * (dab(a, Y, e, ey, .0250, .0240, 0, 4) - dab(a, Y, e, ey, .0195, .0185, 0, 4)); d = d - .011 * dab(a, Y, .064, .055, .016, .030) + .0085 * dab(a, Y, .058, .002, .018, .009, .7) - .010 * dab(a, Y, .068, -.040, .018, .024)
        d = d - .0060 * dab(a, Y, .0055, -.012, .0030, .0065, -.25) + .0035 * dab(a, Y, .0115, -.012, .0042, .0085, -.3)
        # The cheeks have been pushed up into folds, one behind the other.
        for i in range(4): k = i * .0085; d = d - (.0030 - .0005 * i) * line(a, Y, [(.016 + k * .4, -.020 + k * .5), (.034 + k * .5, -.024 + k * 1.0), (.056 + k * .6, -.010 + k * 1.1), (.078 + k * .7, .016 + k * 1.0)], .0036, .0046) + .0020 * line(a, Y, [(.018 + k * .4, -.0245 + k * .5), (.036 + k * .5, -.0285 + k), (.059 + k * .6, -.0145 + k * 1.1), (.082 + k * .7, .012 + k)], .0044)
        for i in range(3): d = d - .0026 * line(a, Y, [(.030 + i * .012, -.078 - i * .010), (.058 + i * .009, -.060 - i * .007), (.080 + i * .006, -.030 - i * .004)], .0024)
        for i in range(5): t = i / 4; d = d - .0022 * line(a, Y, [(.0965, .004 + .004 * i), (.112, -.012 + .013 * i), (.128, -.026 + .020 * i)], .0016, .0008)
        d = d + .0055 * line(a, Y, [(.022, -.135), (.012, -.180), (.010, -.235)], .0055)
    v = np.zeros(A.shape + (3,)); v[..., 2] = (.0050 * line(A, Y, [(0, .040), (0, .004)], .0075) + .0030 * dab(A, Y, 0, -.004, .006, .006)) * f; d = d + .0055 * dab(A, Y, 0, -.112, .016, .010) - .0030 * dab(A, Y, 0, -.093, .026, .004) + .0030 * np.exp(-((lipd - .02) / .022) ** 2) * near * o['m'] ** .5
    # --- fine: skin that is too short for its head ---
    wa, wy = A + .003 * noise(A * 80, Y * 80, 0, 112), Y + .003 * noise(A * 80, Y * 80, 0, 113); fine = fbm(wa * 330 + Y * 60, wy * 330, 0, 3, 120); vein = sm(.055, 0, np.abs(noise(wa * 26 + 2, wy * 20, 0, 121) + .25 * noise(wa * 70, wy * 70, 0, 122))) * sm(-.15, .35, noise(A * 13, Y * 13, 0, 123) + .5 * sm(.03, .10, Y)); f1, f2, _ = cells(wa * 210, wy * 210, 9); craze = sm(.09, .01, f2 - f1)
    split = np.zeros(A.shape)
    for s in SIDES:
        for i, (a0, y0, a1, y1) in enumerate([(.094, .004, .112, .020), (.094, .002, .118, .004), (.058, -.052, .066, -.070), (.020, -.047, .024, -.066), (.040, -.036, .046, -.018)]): split = np.maximum(split, line(s * wa, wy, [(a0, y0), ((a0 + a1) / 2 + .002, (y0 + y1) / 2 - .001), (a1, y1)], .0019, .0003))
    h = .00016 * fine + .00045 * vein - .00020 * craze - .0018 * split; lids = np.zeros(A.shape); under = np.zeros(A.shape)
    for s in SIDES: e, ey = (.0345, .027) if s > 0 else (.0325, .031); r = np.hypot((s * A - e) / .0195, (Y - ey) / .0185); lids = np.maximum(lids, sm(1.28, 1.02, r)); under = np.maximum(under, np.exp(-((r - 1.2) / .55) ** 2)); h = h + .0005 * np.sin(np.arctan2(Y - ey, s * A - e) * 23) * np.exp(-((r - 1.3) / .22) ** 2)
    tone = fbm(A * 28, Y * 28, 0, 4, 141) * .5 + .5; c = mix(np.array([.70, .655, .585]), np.array([.52, .515, .47]), tone[..., None]); c = mix(c, np.array([.53, .375, .33]), (.55 * sm(.2, .8, fbm(A * 45, Y * 45, 2, 3, 142)) + .35 * under)[..., None]); c = mix(c, np.array([.30, .29, .37]), (.60 * vein)[..., None]); c = c * (1 - .16 * craze)[..., None]
    c = c * (1 - .62 * np.clip(under, 0, 1) ** 1.5)[..., None]; c = mix(c, np.array([.16, .045, .042]), lids[..., None]); rim = np.exp(-(lipd / .035) ** 2) * near * np.clip(o['m'] * 3, 0, 1); c = mix(c, np.array([.215, .095, .10]) * (.8 + .35 * noise(A * 420, Y * 40, 0, 152))[..., None], (.92 * rim)[..., None]); c = mix(c, np.array([.22, .025, .02]), (split)[..., None])
    grime = sm(.0, .6, fbm(A * 20, Y * 9, 0, 4, 150) + .9 * sm(.085, .13, Y)); c = mix(c, np.array([.15, .125, .105]), (.55 * grime)[..., None]); drool = sum(np.exp(-((A - x - .002 * noise(Y * 50, x * 90, 0, 151)) / .0022) ** 2) * sm(-.050, -.060, Y) * sm(-l, -.06, Y) for x, l in ((-.052, .125), (-.018, .110), (.027, .130), (.048, .115))); c = c * (1 - .35 * np.clip(drool, 0, 1))[..., None]
    scalp = sm(.070, .112, Y + .010 * fbm(A * 60, Y * 60, 0, 3, 171) - .10 * np.abs(A) * 0) ; scalp = np.clip(scalp + sm(1.45, 1.8, np.abs(o['th'])) * sm(-.02, .03, Y), 0, 1); c = mix(c, np.array([.060, .050, .045]) * (.7 + .6 * (np.sin(A * 2600 + 9 * noise(A * 50, Y * 50, 0, 172)) > .2))[..., None], (.86 * scalp)[..., None])
    if o['kind'] in (1, 2): c = np.broadcast_to(np.array([.20, .050, .055]), c.shape) * (.8 + .3 * noise(A * 240, Y * 240, 0, 161))[..., None]
    r = .62 - .10 * tone + .1 * grime; r = mix(r, .10, lids); r = mix(r, .16, np.clip(rim, 0, 1)); r = mix(r, .12, np.clip(split + drool, 0, 1)); r = np.where(o['kind'] in (1, 2), .07, r); return dict(d=d, v=v, h=h, col=np.clip(c, 0, 1), rough=r, cav=1 - .25 * craze)
face = Face(UP, LOW, C, curve, (lambda th: .085 + .012 * noise(th * 8, 1.5, 0, 2), lambda th: .115 + .014 * noise(th * 8, 4.5, 0, 3)), sculpt, wc=.30, cols=88, rows=(44, 3, 3, 34), chin=(.80, 1.0)).mesh()

rnd = np.random.RandomState(12)
def lipline(th, low, inset, dy=0.0):
    """A line inside the mouth that keeps its distance to the lips."""
    th = np.asarray(th, float); P = face.base(th, np.full(th.shape, 0.0 if low else 1.0), low)[0]; P[:, 1] = -.050 + curve(th) + dy; n = np.stack([np.sin(th), 0 * th, np.cos(th)], 1); return P - n * inset, n
def mouth(rig, o, full=True):
    o = np.array(o, float); GUM = lin([.27, .085, .085]); P = []; N = 33 if full else 15
    for low in (False, True):
        at = []; q = 1 if low else -1
        for row in range(2 if full else 1):
            th = np.linspace(-1.12, 1.12, N - row * 6) + (.03 if low else 0) + rnd.uniform(-.012, .012, N - row * 6); R, n = lipline(th, low, .011 + .0065 * row, -q * .013)
            for i in range(len(th)): L = (.030 + .013 * rnd.rand()) * (1 - .45 * abs(th[i]) / 1.12) * (.8 if row else 1); tip = R[i] + [rnd.uniform(-.0035, .0035), q * L, 0] + n[i] * rnd.uniform(-.003, .004); t = rnd.rand(); at.append((o + R[i], o + tip, (.0021 + .0007 * rnd.rand()) * (1 if full else 1.7), n[i] * .0028, lin([.34, .20, .12]), lin(mix(np.array([.80, .74, .58]), np.array([.60, .52, .36]), t))))
        j = 'jaw' if low else 'head'; P.append(teeth(rig, j, at, 5 if full else 3, 5 if full else 3)); m = 57 if full else 11; th = np.linspace(-1.27, 1.27, m); R, n = lipline(th, low, .0135, -q * .0145); bump = .0013 * np.abs(np.sin(th * 17)); P.append(strand(rig, j, o + R + [0, 0, 0] - q * np.stack([0 * bump, bump, 0 * bump], 1), np.interp(np.abs(th), [0, 1.0, 1.27], [.0085, .0075, .003]) + bump, GUM * (.8 if low else 1), 8 if full else 4))
    b = maw(rig, .054, -.012, -.088, .046, -.045, (.05, .007, .007), 7 if full else 3, 20 if full else 10, narrow=.35); b.pos += o; P.append(b); t = np.linspace(0, 1, 10 if full else 4); P.append(strand(rig, 'tongue' if full else 'jaw', o + np.stack([.004 * np.sin(t * 6), -.074 + .010 * np.sin(t * 3), mix(-.02, .058, t)], 1), np.interp(t, [0, .5, .85, 1], [.016, .014, .008, .002]), lin([.16, .05, .055]), 10 if full else 5, col1=lin([.17, .06, .07]), flat=.45, up=(0, 1, 0)))
    for s in SIDES:
        c, r, look = ((.0325, .028, .0480), .0178, (-.10, -.06)) if s > 0 else ((-.0305, .0318, .0490), .0168, (.16, .05))
        def iris(d, look=look, s=s): q = np.hypot(d[:, 0] - look[0], d[:, 1] - look[1]); a = np.arctan2(d[:, 1] - look[1], d[:, 0] - look[0]); blood = sm(.35, .95, q) * (.35 + .65 * sm(.55, .95, np.sin(a * 17 + 7 * noise(q * 6, a * 2, 0, 170)))); k = mix(lin([.66, .62, .48]), lin([.34, .09, .06]), blood[:, None]); k = np.where((q < .30)[:, None], lin([.40, .43, .38]) * (.7 + .5 * (np.sin(a * 21) > 0))[:, None], k); return np.where((q < .070)[:, None], 0.0, np.where(((q > .275) & (q < .31))[:, None], lin([.14, .14, .13]), k))
        P.append(ball(rig, 'head', o + c, r, iris, 30 if full else 8, 24 if full else 6))
    return P

skinc = lambda dark=1.0: (lambda p: np.broadcast_to(np.array([.86, .82, .76]) * dark, (len(p), 3)) * (.62 + .55 * (fbm(p[:, 0] * 14, p[:, 1] * 9, p[:, 2] * 14, 4, 77) * .5 + .5))[:, None])
JAW = np.array([0, -.012, -.018])
close = [('neck', '', (0, -.62, -.06)), ('neck2', 'neck', (0, -.34, -.05)), ('head', 'neck2', (0, 0, 0)), ('jaw', 'head', JAW), ('tongue', 'jaw', (0, -.075, -.02))]
def neck(rig, o, bones, tris, h):
    """bones: (joint, from, to). Tendons at the front, a row of knuckles down the back."""
    c = []; pts = [(j, np.array(a, float), np.array(b, float)) for j, a, b in bones]
    for j, a, b in pts:
        c += [(a, b, .0290, .0270, j)]; n = 4
        for i in range(n): k = (i + .5) / n; p = mix(a, b, k); c.append((p + [0, 0, -.020], p + [0, .006, -.036], .0125, .0080, j)); c.append((p + [-.026, 0, -.006], p + [.026, 0, -.006], .0095, .0095, j))
        for s in SIDES: c.append((a + [s * .020, 0, .018], b + [s * .016, 0, .016], .0080, .0070, j))
        c.append((a + [0, 0, .022], b + [0, 0, .021], .0125, .0115, j))
    F = Field(c, .006, lambda p: .0012 * fbm(p[..., 0] * 70, p[..., 1] * 90, p[..., 2] * 70, 2, 9)); v, f = F.mesh(h, tris); up = {bones[i][0]: bones[i + 1][0] for i in range(len(bones) - 1)}; up[bones[0][0]] = None; return Part(rig, 'skin', v, f, F.wrap(v, 'skin'), skinc(.85)(v), F.weights(v, up, 1.6))
F5 = [(.034, -.030, .006, (.070, .066, .052), .0068, .85, (.25, .25, .25)), (.0235, -.112, 0, (.105, .090, .070), .0062, .13, (.04, .12, .18)), (.0075, -.120, 0, (.115, .098, .076), .0064, .03, (.04, .12, .18)), (-.0095, -.116, 0, (.108, .092, .070), .0061, -.07, (.04, .12, .20)), (-.0245, -.104, 0, (.084, .070, .056), .0055, -.20, (.06, .14, .22))]
PALM = [((.008, 0, 0), (.028, -.040, .006), .0115, .0090), ((.008, -.005, 0), (.0235, -.110, 0), .0095, .0074), ((.003, -.005, 0), (.0075, -.118, 0), .0098, .0076), ((-.004, -.005, 0), (-.0095, -.114, 0), .0095, .0074), ((-.009, -.005, 0), (-.0245, -.102, 0), .0088, .0066), ((0, .014, 0), (0, -.012, 0), .0145, .0140)]
def tips(w, base=skinc(1.3)): return lambda p: mix(base(p), np.array([.10, .075, .065]), (.88 * sm(-.27, -.42, p[:, 1] - w[1]))[:, None])
rough = lambda p: .0010 * fbm(p[..., 0] * 110, p[..., 1] * 50, p[..., 2] * 110, 3, 5)
two = lambda l: l + [(b[0][:-1] + 'R', b[1][:-1] + 'R' if b[1].endswith('L') else b[1], np.array(b[2]) * [-1, 1, 1]) for b in l]
hw = np.array([.36, 0, 0]); hb, hp = hand('close', 'L', hw, F5, PALM, .034, 2500, '', .0021, .0048, rough, tips(hw), forearm=[((0, .012, 0), (0, .42, -.006), .0115, .0150, 'handL'), ((-.011, .012, 0), (-.013, .42, 0), .0085, .0095, 'handL')], ncol=(.05, .035, .022)); close += two(hb)

# ---------- all of it ----------
H = np.array([0, 2.560, .150]); body = [('hips', '', (0, 1.36, 0)), ('spine', 'hips', (0, 1.56, -.01)), ('chest', 'spine', (0, 1.80, -.02)), ('neck', 'chest', (0, 2.06, .02)), ('neck2', 'neck', (0, 2.30, .085)), ('head', 'neck2', H), ('jaw', 'head', H + JAW), ('hair', 'head', H + [0, .10, -.05]), ('rag', 'hips', (0, 1.36, .05)), ('ragB', 'hips', (0, 1.36, -.07))]
aw = np.array([.300, .640, .02]); arm = [('armL', 'chest', (.165, 1.990, -.02)), ('foreL', 'armL', (.235, 1.500, -.03)), ('wristL', 'foreL', (.275, 1.060, -.01))]; hb, bp = hand('body', 'L', aw, F5, PALM, .040, 640, 'wristL', .0036, .0050, None, tips(aw), ncol=(.05, .035, .022), nr=1.2); leg = [('legL', 'hips', (.095, 1.330, 0)), ('shinL', 'legL', (.125, .700, .02)), ('footL', 'shinL', (.135, .075, -.03))]; body += two(arm + hb + leg); up = {b[0]: b[1] for b in body}
def torso():
    c = [((0, 1.36, 0), (0, 1.58, -.015), .046, .036, 'hips'), ((0, 1.56, -.015), (0, 1.80, -.03), .034, .040, 'spine'), ((0, 1.80, -.035), (0, 2.05, .0), .044, .036, 'chest'), ((-.080, 1.40, -.01), (.080, 1.40, -.01), .044, .044, 'hips'), ((-.085, 1.34, .0), (.085, 1.34, .0), .040, .040, 'hips'), ((-.155, 1.995, -.02), (.155, 1.995, -.02), .026, .026, 'chest')]
    for s in SIDES: c += [((s * .02, 2.005, .055), (s * .155, 2.015, .0), .0105, .012, 'chest'), ((s * .055, 1.93, -.085), (s * .135, 1.99, -.050), .020, .018, 'chest'), ((s * .055, 1.93, -.085), (s * .060, 1.82, -.085), .018, .012, 'chest'), ((s * .055, 1.42, .045), (s * .095, 1.47, .0), .015, .018, 'hips')]
    for i in range(8):
        y = 1.965 - i * .040; w = [.070, .092, .106, .112, .112, .106, .096, .080][i]; j = 'chest' if y > 1.79 else 'spine'; dr = .030 + .004 * i
        for s in SIDES:
            p = [np.array([s * w * np.sin(a), y - dr * (a / 2.6) ** 1.5, -.020 + (w * .90) * -np.cos(a)]) for a in np.linspace(.15, 2.75 - .10 * max(0, i - 4), 6)]
            for q in range(5): c.append((p[q], p[q + 1], .0088, .0082, j))
    c.append(((0, 1.97, .066), (0, 1.78, .080), .012, .010, 'chest'))
    for i in range(16): y = 1.40 + i * .041; z = np.interp(y, [1.36, 1.58, 1.8, 2.05], [-.045, -.052, -.080, -.040]); c.append(((0, y, z), (0, y - .006, z - .020), .0125, .0070, 'hips' if y < 1.56 else 'spine' if y < 1.8 else 'chest'))
    F = Field(c, .009, lambda p: .0018 * fbm(p[..., 0] * 40, p[..., 1] * 40, p[..., 2] * 40, 2, 19)); v, f = F.mesh(.0085, 2350); col = skinc(.95)(v); deep = blurless(v); return Part('body', 'skin', v, f, F.wrap(v, 'skin'), col * deep[:, None], F.weights(v, up, 1.0))
def blurless(v):
    """Dark between the ribs and under them: what lies nearer to the spine gets less light."""
    r = np.hypot(v[:, 0], v[:, 2] + .02); w = np.interp(v[:, 1], [1.36, 1.55, 1.66, 1.85, 1.98, 2.05], [.10, .055, .085, .118, .085, .05]); return mix(.30, 1.0, sm(.72, 1.02, r / w))
def limb(parts, tris, dark=1.0): F = Field(parts, .008, lambda p: .0016 * fbm(p[..., 0] * 60, p[..., 1] * 24, p[..., 2] * 60, 2, 29)); v, f = F.mesh(.0065, tris); return Part('body', 'skin', v, f, F.wrap(v, 'skin'), skinc(dark)(v), F.weights(v, up, 1.4), True)
A = {b[0]: np.array(b[2], float) for b in body}
armp = limb([(A['armL'], A['foreL'], .0270, .0175, 'armL'), (A['armL'] + [0, .005, 0], A['armL'] + [.004, -.02, 0], .0340, .0300, 'armL'), (A['armL'] + [0, -.10, .014], A['armL'] + [.03, -.30, .010], .017, .013, 'armL'), (A['foreL'] + [0, .012, -.008], A['foreL'] + [0, -.012, -.006], .0265, .0255, 'foreL'), (A['foreL'], A['wristL'], .0185, .0140, 'foreL'), (A['foreL'] + [.010, -.02, .008], A['wristL'] + [.010, .05, 0], .0140, .0090, 'foreL'), (A['wristL'] + [0, .010, -.006], A['wristL'] + [0, -.010, -.004], .0230, .0220, 'wristL'), (A['wristL'], aw, .0145, .0125, 'wristL'), (A['wristL'] + [-.010, -.02, .006], aw + [-.009, .02, 0], .0105, .0085, 'wristL')], 660)
legp = limb([(A['legL'], A['shinL'], .0430, .0235, 'legL'), (A['legL'] + [.012, -.06, .020], A['shinL'] + [0, .16, .018], .026, .015, 'legL'), (A['shinL'] + [0, .012, .010], A['shinL'] + [0, -.018, .010], .0330, .0300, 'shinL'), (A['shinL'], A['footL'], .0240, .0150, 'shinL'), (A['shinL'] + [0, -.06, -.024], A['shinL'] + [0, -.30, -.022], .0230, .0110, 'shinL'), (A['footL'] + [0, -.02, -.035], A['footL'] + [.004, -.048, .110], .0190, .0140, 'footL')] + [(A['footL'] + [.004 + x * .5, -.045, .10], A['footL'] + [x * 1.5, -.060, .10 + l], .0095, .0050, 'footL') for x, l in ((-.022, .13), (-.008, .16), (.008, .15), (.024, .12))], 600, .9)
RAG = [.20, .175, .145]
def rag(front, rows=10, cols=15):
    s, r = np.meshgrid(np.linspace(-1, 1, cols), np.linspace(0, 1, rows)); a = s * 1.62 + (0 if front else np.pi); w = .118 + .05 * r; d = .078 + .045 * r; f = 1 + .10 * np.sin(s * 11 + 2 * r) * r; L = .48 if front else .56; y = 1.465 - L * r - .16 * sm(.75, 1, r) * (noise(s * 6, 1 + front, 0, 60) + .5 * (noise(s * 15, 2, 0, 61) > 0)); P = np.stack([w * np.sin(a) * f, y, d * np.cos(a) * f - .008], -1); k = sm(.12, .6, r).ravel(); n = 'rag' if front else 'ragB'; c = lin(RAG) * (.55 + .6 * (fbm(s * 5, r * 5, front, 3, 62) * .5 + .5))[..., None]; c = mix(c, lin([.10, .035, .025]), (.8 * sm(.0, .5, fbm(s * 3, r * 3, front + 4, 3, 63)))[..., None]); return sheet('body', 'skin', ([[n, 'hips', 'hips', 'hips']] * (rows * cols), np.stack([k, 1 - k, 0 * k, 0 * k], 1)), P, fold('cloth', (s * .2 + 1).ravel(), (r * .5).ravel()).reshape(rows, cols, 2), c)
parts = mouth('close', (0, 0, 0)) + [neck('close', 0, [('neck', (0, -.66, -.060), (0, -.33, -.050)), ('neck2', (0, -.33, -.050), (0, -.140, -.046))], 2200, .0042)] + hp + mouth('body', H, False) + [neck('body', 0, [('neck', (0, 2.03, .01), (0, 2.30, .085)), ('neck2', (0, 2.30, .085), (0, 2.440, .116))], 480, .0065), torso(), armp, legp, rag(True), rag(False)] + bp
def skin(x, y): t = fbm(x * 36, y * 36, 0, 4, 3) * .5 + .5; fo = fbm(x * 210 + 2 * noise(x * 40, y * 40, 0, 5), y * 60, 0, 3, 6); v = sm(.06, 0, np.abs(noise(x * 17 + 3 * y, y * 34, 0, 17))) * sm(-.1, .4, noise(x * 11, y * 11, 1, 18)); f1, f2, _ = cells(x * 190, y * 190, 9); cr = sm(.10, .01, f2 - f1); c = mix(np.array([.70, .655, .585]), np.array([.47, .46, .42]), t[..., None]); c = mix(c, np.array([.30, .28, .35]), (.5 * v)[..., None]); c = mix(c, np.array([.16, .12, .10]), (.18 * sm(.1, .8, -fo) + .12 * cr)[..., None]); return c, .00035 * fo + .0004 * v - .00016 * cr, .60 - .08 * t
def cloth(x, y): k = np.maximum(np.sin(x * 2 * np.pi * 210), np.sin(y * 2 * np.pi * 210)) * .5 + .5; n = fbm(x * 30, y * 30, 0, 4, 11); return np.clip(np.stack([.78 + .14 * n + .14 * (k - .5)] * 3, -1), 0, 1), .0005 * k + .001 * n, .96 - .03 * k
def wet(x, y): n = fbm(x * 180, y * 180, 0, 4, 15); return np.clip(np.stack([.92 + .08 * n] * 3, -1), 0, 1), .00045 * n, .055 + .03 * np.abs(n)
if __name__ == '__main__': maps('spindle', face.paint(), strips(skin, cloth, wet)); glb('spindle', face, dict(close=close, body=body), parts)
