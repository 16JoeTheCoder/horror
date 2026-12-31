# The Widowmaker's face, version 2. Somebody who went into the tree and is still in it: waxy grey-yellow skin, wet at the
# rim where the wood grows in, one eye behind swollen lids, one lid peeled back too far. The mesh is cut along the lip
# line and at both eyes: the upper and lower lip are separate loops that share no quad, so the mouth opens by moving the
# jaw rows and the lower lip down, and a mouth of its own (throat, gums, tongue, dark maroon; teeth of their own) shows
# behind it. The same mesh goes in the world and in the scare.
#   python3 widowmaker_face.py [draft]     -> client/src/assets/monsters/widowmaker/{face.glb,a_col,a_nor,a_orm.webp}
# The mouth-sac/teeth island of the atlas is the 256 px block at u, v in [0.75, 1]; the face is the 640 px equirect block
# at u in [0, 0.625], v in [0, 0.625].
import math
from hollow_sculpt import *
fast = 'draft' in sys.argv; NT = 320 if fast else 640; C_M, R_M = (57, 57) if fast else (73, 73)
# Face-local metres, Y up, looks along +Z, origin between the ears. Shared with widowmaker_body.py (eyes!).
EX, EY, EYE_Z = .0315, .0070, .0635
EL = V(EX, EY, EYE_Z); ERAD_L = .0172
ER_ = V(-EX, EY - .0015, EYE_Z - .0030); ERAD_R = .0172
S_FACE = 1.55
# ray tables: u -> longitude (dense in front), v -> latitude from the throat (0) to the crown (1)
A_LAT = [(0, -90), (.10, -64), (.24, -48), (.39, -32.0), (.54, -22.0), (.61, -14.5), (.80, 24), (1, 90)]
def lon_of_u(u): s = 2 * u - 1; return np.pi * (.52 * s + .48 * s ** 3)
def lat_of_v(v): return np.radians(np.interp(v, [a[0] for a in A_LAT], [a[1] for a in A_LAT]))
def u_of_lon(lon):
    lo, hi = 0.0, 1.0
    for _ in range(40):
        m = 0.5 * (lo + hi)
        if lon_of_u(m) < lon: lo = m
        else: hi = m
    return 0.5 * (lo + hi)
def dirs_of(U, Vv):
    lon, lat = lon_of_u(U), lat_of_v(Vv)
    return np.stack([np.sin(lon) * np.cos(lat), np.sin(lat), np.cos(lon) * np.cos(lat)], -1).astype(F).reshape(-1, 3)
def grad(P, sdf, e=.0008):
    out = np.zeros_like(P)
    for i in range(3):
        d = np.zeros(3, F); d[i] = e
        out[:, i] = (spread(sdf, P + d) - spread(sdf, P - d)) / (2 * e)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
def L(p): a = p.copy(); a[:, 0] = np.abs(a[:, 0]); return a
def R(p): a = p.copy(); a[:, 0] = -np.abs(a[:, 0]); return a
def line(A, Y, pts, w, w1=None, soft=2.0):
    o = np.zeros(np.shape(A), F); n = len(pts) - 1
    for i in range(n):
        (a, b), (c, d) = pts[i], pts[i + 1]; dx, dy = c - a, d - b; t = np.clip(((A - a) * dx + (Y - b) * dy) / (dx * dx + dy * dy + 1e-12), 0, 1); r = np.hypot(A - a - t * dx, Y - b - t * dy); ww = w + ((w if w1 is None else w1) - w) * (i + t) / n; o = np.maximum(o, np.exp(-(r / ww) ** soft))
    return o

# ---------- the sculpt (closed, o = 0) ----------
def mouth_line(lon): return -.4625 - .055 * (lon / .46) ** 2 - .020 * (lon / .46) ** 4
def lid_angle(eye):
    rel = eye - C; return math.atan2(rel[0], rel[2]), math.asin(rel[1] / np.linalg.norm(rel))
LON_L, LAT_L = lid_angle(EL); LON_R, LAT_R = lid_angle(ER_)
EYE_L_AP = (.128, .098)   # the left eye's lid is pulled back: an opening wider than the ball
EYE_R_AP = (.120, .094)   # the right one is swollen to a slit

def meat(p):
    q = p.copy(); q[:, 0] += .0026 * np.sin(q[:, 1] * 24 + .8); s = L(q); r = R(q)
    d = egg(q, (0, .034, -.016), (.080, .093, .097))                                  # skull
    d = join(d, egg(q, (0, -.024, .012), (.056, .074, .066)), .030)                   # the face, narrow and long
    d = join(d, egg(s, (.045, -.009, .053), (.021, .018, .021)), .022)                # cheek bones
    d = join(d, egg(q, (0, -.076, .026), (.044, .041, .052)), .022)                   # jaw
    d = join(d, egg(s, (.053, -.060, .024), (.019, .030, .030)), .024)                # the left jowl still hangs
    d = join(d, egg(r, (-.050, -.056, .030), (.017, .028, .028)), .022)               # the right one is drawn back
    d = join(d, egg(q, (0, -.104, .063), (.026, .017, .021)), .020)                   # chin
    d = join(d, rod(q, (0, -.09, -.022), (0, -.21, -.034), .062), .030)               # neck the grid runs into
    # Nose: broken off the middle to the right, tip flattened.
    d = join(d, chain(q, [(.002, .015, .081), (.003, -.006, .0865), (-.011, -.026, .0945)], [.0080, .0100, .0130]), .012)
    d = join(d, ball(r, (-.015, -.0310, .0885), .0108), .008); d = join(d, ball(s, (.0105, -.0325, .0850), .0064), .008); d = join(d, ball(r, (-.0030, -.0360, .0845), .0050), .006)
    # Ears: the left one came away with the head; of the right one there is the root of the helix.
    d = join(d, egg(s - V(.084, -.004, -.012), (0, 0, 0), (.0085, .028, .017)), .010)
    d = join(d, egg(r - V(-.081, -.006, -.012), (0, 0, 0), (.0050, .022, .012)), .012)
    # Brow: left hauled up, right sunk.
    d = join(d, chain(s, [(-.002, .0265, .080), (.024, .0325, .079), (.050, .0255, .060)], [.0080, .0082, .0066]), .018)
    d = join(d, chain(r, [(0, .0225, .079), (-.024, .0205, .080), (-.050, .0145, .060)], [.0074, .0076, .0060]), .018)
    # Cheeks fallen in, temples hollow.
    d = carve(d, chain(s, [(.026, -.018, .085), (.041, -.040, .069), (.037, -.066, .053)], .0026), .012)
    d = carve(d, egg(s, (.066, .030, .046), (.013, .021, .017)), .014)
    d = carve(d, egg(r, (-.064, .032, .048), (.010, .018, .015)), .012)
    # --- eyes: sockets, lids; no eyeballs in the mask, they are separate and turn ---
    # left: carved deep and the lid rims pulled back into a welt all round the aperture
    d = carve(d, egg(s, (EX, EY + .001, .089), (.0195, .0190, .0215)), .007)
    ang = np.linspace(0, 2 * np.pi, 16); pts = [(EX + .0178 * np.cos(a), EY + .001 + .0170 * np.sin(a), .0865 - .0065 * max(0.0, -np.sin(a)) - .003 * max(0.0, np.sin(a))) for a in ang]
    d = join(d, chain(s, pts, .0034), .009)
    d = join(d, egg(s, (.048, -.052, .056), (.0130, .014, .017)), .014)               # bruised cheek under it
    # right: lids swollen over the eye, a slit carved between them, a raised scar of a fold above
    d = join(d, egg(r, (-EX, EY + .0012, .0755), (.0215, .0148, .0176)), .012)
    d = join(d, egg(r, (-EX, EY - .0050, .0745), (.0200, .0105, .0160)), .010)
    d = join(d, chain(r, [(-EX - .018, EY + .0020, .0780), (-EX - .004, EY + .0038, .0860), (-EX + .012, EY + .0024, .0820)], .0036), .010)
    d = carve(d, chain(r, [(-EX - .013, EY - .0016, .0855), (-EX - .002, EY - .0002, .0905), (-EX + .008, EY + .0004, .0895), (-EX + .014, EY - .0012, .0830)], .0018), .004)
    # --- mouth: lips thin and drawn back; the mask is closed here and cut along this very line later ---
    d = join(d, chain(s, [(0, -.0465, .0925), (.015, -.0445, .0880), (.033, -.0505, .0735)], [.0038, .0044, .0034]), .008)
    d = join(d, chain(s, [(0, -.0805, .0905), (.015, -.0805, .0862), (.033, -.0690, .0715)], [.0050, .0050, .0034]), .008)
    d = carve(d, egg(q, (0, -.0625, .084), (.0325, .0065, .0235)), .003)
    # crevices: the shut eye's scar, a tear down the right cheek, creases
    d = carve(d, chain(s, [(.018, -.010, .086), (.032, -.0165, .082), (.045, -.013, .070)], .0015), .007)
    d = carve(d, chain(s, [(.0200, -.027, .0895), (.034, -.045, .0800), (.045, -.066, .0640)], .0030), .009)
    d = carve(d, chain(s, [(.008, .010, .091), (.016, .021, .090), (.012, .038, .088)], .0016), .007)
    d = carve(d, chain(r, [(-.008, .006, .090), (-.022, .008, .089), (-.036, .012, .082)], .0018), .007)
    tear = [(-.048, -.018, .078), (-.057, -.036, .064), (-.059, -.052, .054), (-.048, -.070, .046)]
    d = carve(d, chain(r, tear, [.0012, .0052, .0046, .0010]), .006)
    d = join(d, chain(r, [(-.042, -.016, .080), (-.052, -.034, .067), (-.054, -.052, .058), (-.042, -.072, .050)], .0030), .012)
    for i in range(3): d = carve(d, chain(q, [(-.046, .050 + .011 * i, .070 - .008 * i), (0, .044 + .011 * i, .094 - .005 * i), (.046, .051 + .011 * i, .070 - .008 * i)], .0009), .007)
    d = d + .0014 * scar(p)
    return d + .0014 * noise(p, 42, 3) * step(-np.abs(p[:, 1] - .004), -.05, -.022) + .0008 * noise(p, 110, 6)
SCAR = (((-.056, .050, .056), (-.036, .026, .080), (-.044, -.024, .076), (-.056, -.058, .050)), ((.014, .082, .076), (.034, .056, .079), (.054, .040, .062)))
def scar(p): return np.maximum(*[step(-chain(p + V(1, 0, 0) * (.002 * noise(p, 120, 2))[:, None], s, .0001), -.0028, -.0002) for s in SCAR])

# ---------- the paint: waxy grey-yellow, wet and green at the rim ----------
def paint(P, N, ao):
    s = L(P); r = R(P); x, y, z = P.T; w = fbm(P, 60, 4); f = noise(P, 800, 3)
    # Waxy corpse-hide: tallow yellow-grey, not white, not pink.
    c = V(.205, .182, .132) * (1 + .32 * w + .08 * f)[:, None]
    blotch = step(fbm(P, 25, 3, 8), -.05, .6); c = c * (1 + blotch[:, None] * V(.02, -.13, -.10))
    waxy = step(fbm(P * V(1, .7, 1), 13, 3, 31), .10, .8); c = c * (1 - .30 * waxy)[:, None] + V(.236, .218, .160) * (.30 * waxy)[:, None]
    vein = ridge(P, 40, 21, .05) * step(fbm(P, 20, 2, 5), .0, .5); c = c * (1 - vein[:, None] * V(.34, .36, .22))
    # Mould and wet dark bark-grime where the tree holds it: all round the rim, and up the creases.
    rr = np.sqrt((x / .086) ** 2 + ((y + .006) / .120) ** 2)
    rim = np.clip(step(rr, .64, .98) + step(-y, -.045, -.090) * .5, 0, 1)
    c = c * (1 - .86 * rim)[:, None] + (V(.042, .046, .030) * (1 + .5 * noise(P * V(1, .3, 1), 300, 3))[:, None]) * (.86 * rim)[:, None]
    mould = step(fbm(P * V(1, 1.3, 1), 30, 3, 17), .10, .78) * (.35 + .65 * rim)
    c = c * (1 - .55 * mould)[:, None] + V(.070, .088, .050) * (.55 * mould)[:, None]
    dirt = step(fbm(P * V(1, 1.1, 1), 21, 4, 61), .10, .70) * (.45 + .25 * step(z, .05, .08))
    c = c * (1 - .42 * dirt)[:, None] + V(.105, .095, .068) * (.42 * dirt)[:, None]
    sc = scar(P); c = c * (1 - .62 * sc)[:, None] + V(.25, .140, .112) * (.62 * sc)[:, None]
    # Left eye: the rim of the welt raw, wet, a little blood dried under it.
    rimL = step(-np.linalg.norm((s - V(EX, EY, .082)) * V(1, 1.1, .7), axis=1), -.033, -.016) * (x > 0)
    c = c * (1 - rimL[:, None] * V(.34, .52, .56)); ro = .64 + .10 * w + .06 * f
    rawL = step(-np.linalg.norm((s - V(EX, EY, .070)) * V(.95, 1.1, .8), axis=1), -.0235, -.0185) * (x > 0) * step(z, .058, .076)
    c = c * (1 - rawL)[:, None] + V(.19, .060, .052) * (.85 * rawL)[:, None]; ro = ro * (1 - rawL) + .14 * rawL
    # Right eye: bruised purple-grey, the fold scarred pale, the slit dark.
    br = step(-np.linalg.norm((r - V(-EX - .002, EY - .006, .074)) * V(.95, 1.25, .75), axis=1), -.034, -.008) * (x < 0)
    c = c * (1 - br)[:, None] + V(.155, .135, .175) * (.72 * br)[:, None]
    raws = step(-np.linalg.norm((r - V(-EX, EY - .0015, .078)) * V(1.1, 2.4, .8), axis=1), -.0165, -.0095) * (x < 0)
    c = c * (1 - raws)[:, None] + V(.15, .065, .062) * (.8 * raws)[:, None]; ro = ro * (1 - raws) + .16 * raws
    seam = chain(r, [(-EX - .013, EY - .0016, .0855), (-EX - .002, EY - .0002, .0905), (-EX + .008, EY + .0004, .0895), (-EX + .014, EY - .0012, .0830)], .0015)
    c = c * (1 - .85 * seam)[:, None] + V(.045, .022, .024) * (.85 * seam)[:, None]
    # A raw tear down the right cheek, dried brown at its edges.
    tw = .0044 + .0018 * noise(P * V(1, .4, 1), 180, 4)
    tl = chain(r, [(-.048, -.018, .078), (-.057, -.036, .064), (-.059, -.052, .054), (-.048, -.070, .046)], .0001)
    tear = step(-tl, -tw * 1.7, -tw * .45) * step(z, .030, .050)
    c = c * (1 - tear)[:, None] + (V(.115, .024, .020) * (1 + .5 * noise(P, 420, 5))[:, None]) * tear[:, None]
    edge = step(-chain(r, [(-.048, -.018, .076), (-.057, -.036, .062), (-.059, -.052, .052), (-.048, -.070, .044)], .0001), -tw * 4.4, -tw * 1.8) * step(z, .026, .052) - tear
    c = c * (1 - .6 * np.clip(edge, 0, 1))[:, None] + V(.34, .20, .17) * (.6 * np.clip(edge, 0, 1))[:, None]
    # Blood dried from the broken nose across the lip; stained, thin.
    run = np.zeros(len(P), F)
    for oo, t, l in ((-.008, .0026, -.085), (-.004, .0032, -.110), (.002, .0016, -.060)): dx = np.abs(x - oo - .003 * noise(np.stack([y * 0 + oo, y, np.sign(x)], 1).astype(F), 60, 4)); wd = (.55 + .9 * step(noise(np.stack([y * 0 + oo * 90, y, np.sign(x) * 3], 1).astype(F), 85, 6), -.6, .7)); run = np.maximum(run, step(-dx, -t * 1.25 * wd, -t * .5 * wd) * step(y, l, l + .012) * step(-y, -.010, .002) * step(z, .025, .040))
    c = c * (1 - .82 * run)[:, None] + V(.125, .022, .018) * (.82 * run)[:, None]
    ro = ro * (1 - .5 * (mould + tear + run + rim)) + .10 * (tear + run) + .45 * rim + .62 * mould
    # Grime sitting in the creases: nasolabial, under both eyes, across the brow, the temples.
    crease = np.maximum.reduce([
        line(s[:, 0], P[:, 1], [(.020, -.027), (.034, -.045), (.045, -.066)], .0036, .0024),
        line(s[:, 0], P[:, 1], [(.017, -.008), (.031, -.014), (.046, -.011)], .0024, .0016),
        line(r[:, 0], P[:, 1], [(.017, -.010), (.030, -.016), (.046, -.010)], .0026, .0016),
        line(x, y, [(-.044, .052), (-.014, .046), (.016, .048), (.046, .054)], .0022, .0018) * step(z, .055, .075),
    ]) * step(z, .04, .08)
    c *= (1 - .5 * np.clip(crease, 0, 1))[:, None]
    # Lips: grey-mauve, dry, cracked, dark at the seam.
    lip = np.maximum(step(-np.linalg.norm((P - V(0, -.0625, .0805)) * V(.86, 1.55, .5), axis=1), -.0365, -.0295), 0) * step(z, .044, .060) * step(z, .081, .090)
    lipc = V(.120, .102, .090) * (1 + .30 * noise(P * V(1, .2, 1), 700, 5) + .25 * w)[:, None] * V(1, .92, .88)
    c = c * (1 - .88 * lip[:, None]) + lipc * (.88 * lip[:, None]); ro = ro * (1 - lip) + .26 * lip
    crack = step(noise(P * V(1.2, .25, 1), 520, 6), .30, .70) * lip; c = c * (1 - .6 * crack)[:, None]
    edge2 = lip * step(-np.abs(y + .0625) - .0045, -.003, .004); c = c * (1 - .5 * edge2)[:, None]
    # Hair: wet, matted, short; a lock plastered over the shut eye.
    hairline = .052 - .034 * step(-z, -.045, .020) - .010 * step(x, -.02, .03)
    scalp = step(y + .009 * w, hairline - .006, hairline + .008) * (1 - step(-np.linalg.norm(s - V(.084, -.004, -.012), axis=1), -.036, -.028))
    strand = step(noise(P * V(1.1, .30, 1) + V(0, .008, 0) * noise(P, 60, 8)[:, None], 900, 7), -.40, .16)
    lock = np.maximum(line(x, y, [(-.020, .062), (-.028, .044), (-.038, .030)], .0040, .0018), line(x, y, [(-.036, .056), (-.048, .040), (-.052, .026)], .0032, .0012)) * step(z, .060, .072)
    lock = np.clip(lock * (.55 + .7 * step(noise(P * V(1.6, .18, 1), 1500, 3), -.4, .5)), 0, 1)
    hm = np.clip(scalp * (.40 + .60 * strand) + lock, 0, 1)
    c = c * (1 - .86 * hm)[:, None] + V(.030, .024, .018) * (.86 * hm)[:, None]; ro = ro * (1 - hm) + .58 * hm
    stub = step(-y, .055, .085) * step(noise(P, 1300, 4), -.1, .6) * step(z, .0, .04); c *= (1 - .45 * stub)[:, None]
    c *= (.24 + .76 * ao)[:, None] ** V(.85, 1.2, 1.25)
    # Deep inside the eye sockets and the mouth seam: dark.
    holeL = step(-np.linalg.norm((s - V(EX, EY, .072)) * V(1, 1.05, .7), axis=1), -.022, -.012) * (x > 0) * step(z, .046, .072)
    holeR = step(-np.linalg.norm((r - V(-EX, EY - .0015, .078)) * V(1.0, 2.6, .8), axis=1), -.0190, -.0095) * (x < 0)
    c = c * (1 - .92 * holeL)[:, None] + V(.030, .012, .012) * (.92 * holeL)[:, None]; ro = ro * (1 - holeL) + .12 * holeL
    c = c * (1 - .92 * holeR)[:, None] + V(.025, .010, .011) * (.92 * holeR)[:, None]; ro = ro * (1 - holeR) + .12 * holeR
    return np.clip(c, 0, 1).astype(F), np.clip(ro, .04, 1).astype(F)

# ---------- 1. texture pass: a regular (u, v) grid of rays ----------
v = np.linspace(0, 1, NT, dtype=F); U, Vv = np.meshgrid(v, v)
d_tex = dirs_of(U, Vv)
r_tex = trace(d_tex, meat, far=.30, steps=80)
P_tex = C + d_tex * r_tex[:, None].astype(F)
N_tex = grad(P_tex, meat)
Q_tex = P_tex - N_tex * (np.where(0, 0, .0004 * ridge(P_tex, 190, 8, .22) + .0003 * noise(P_tex, 650, 2) + .0007 * scar(P_tex))).astype(F)[:, None]
N_tex = grad(Q_tex, meat)
ao_tex = shade(P_tex, N_tex, meat)
col_tex, ro_tex = paint(P_tex, N_tex, ao_tex)
# cliff: cells that span a deep drop (rim, sockets, lips) are dark whatever face the jaw makes of them
Rg = r_tex.reshape(NT, NT); lo = Rg; k = max(1, NT // 340)
for ax in (0, 1): lo = np.minimum.reduce([np.roll(lo, i, ax) for i in range(-k, k + 1)])
mcl = blur(((Rg - lo) > .011).astype(F).ravel(), NT, 1)[:, None] * step(P_tex[:, 2], .0, .03)[:, None]
col_tex = (col_tex * (1 - .94 * mcl)).astype(F); ro_tex = (ro_tex * (1 - mcl[:, 0]) + .9 * mcl[:, 0]).astype(F)
if 'LOOK' in os.environ:
    # proof sheet of the closed face, front and three-quarter, straight from the trace
    look(os.environ['LOOK'], [(P_tex, N_tex, col_tex, ro_tex, .2), (P_tex, N_tex, col_tex, ro_tex, -.8), (P_tex, N_tex, col_tex, ro_tex, -1.45), (P_tex, N_tex, col_tex, ro_tex, 2.2)])

# ---------- 2. atlas: face block (640 px, bottom-left) + mouth island (256 px, top-right) ----------
ATL = 1024; FB = 640; ISL = 256
def resize(img, n0, n1):
    """Bilinear resize of an (n0, n0, k) image to (n1, n1, k)."""
    x = np.linspace(0, n0 - 1, n1); i0 = np.floor(x).astype(int); i1 = np.minimum(i0 + 1, n0 - 1); f = (x - i0)[:, None]
    a = img[i0]; b = img[i1]; tmp = a * (1 - f[:, None, :]) + b * f[:, None, :]  # rows
    a = tmp[:, i0]; b = tmp[:, i1]; return (a * (1 - f[None, :, :]) + b * f[None, :, :]).astype(F)
# the mouth island: painted in the 256 block of the atlas, u in [.75, 1], v in [.75, 1] (image rows 0..255, cols 768..1023)
iu = np.meshgrid(np.arange(ISL), np.arange(ISL))[0] / (ISL - 1); iv = np.meshgrid(np.arange(ISL), np.arange(ISL))[1] / (ISL - 1)   # iv: 0 = top (v = 1), 1 = bottom (v = .75)
Uisl = iu; Visl = 1 - iv                          # 0..1 in the island, u right, v up
THROAT = (0.0, 0.0, 0.58, 1.0); GUMS = (0.60, 0.0, 0.86, 0.30); TEETH = (0.60, 0.34, 0.86, 0.66); TONGUE = (0.60, 0.70, 0.86, 1.0); BONE = (0.88, 0.0, 1.0, 0.30)
def inrect(rect, pad=0.0): return (Uisl >= rect[0] - pad) & (Uisl <= rect[2] + pad) & (Visl >= rect[1] - pad) & (Visl <= rect[3] + pad)
def sub(rect): return np.clip((Uisl - rect[0]) / (rect[2] - rect[0]), 0, 1), np.clip((Visl - rect[1]) / (rect[3] - rect[1]), 0, 1)
def n3(x, y, z, f, seed): return noise(np.stack([np.broadcast_to(x, (ISL, ISL)), np.broadcast_to(y, (ISL, ISL)), np.broadcast_to(z, (ISL, ISL))], -1).astype(F).reshape(-1, 3), f, seed).reshape(ISL, ISL)
isl_c = np.zeros((ISL, ISL, 3), F); isl_n = np.zeros((ISL, ISL, 3), F) + V(.5, .5, 1.0); isl_o = np.zeros((ISL, ISL, 3), F) + V(.4, .5, 0)
# throat: deep maroon going to black at the back
a, b = sub(THROAT); grad_t = 1 - .8 * b
isl_c[:] = (V(.075, .016, .015) * grad_t[..., None] * (.7 + .5 * n3(a * 5, b * 7, a * 0, 1, 4))[..., None])
isl_c *= np.clip(1.05 - .9 * np.hypot(a - .5, b - .55) ** 1.5, 0.08, 1)[..., None]
isl_o[..., 0] = .25 + .35 * (1 - b); isl_o[..., 1] = .35 + .25 * b
# gums: dark red with root ridges
g = inrect(GUMS); a, b = sub(GUMS); gumc = V(.135, .030, .030) * (.72 + .20 * np.sin(a * 34 + b * 4) + .22 * n3(a * 20, b * 9, a, 1, 6))[..., None]; isl_c[g] = gumc[g]
isl_o[g, 0] = .45; isl_o[g, 1] = .16
# teeth: ivory going to brown at the roots, crazed
t_ = inrect(TEETH); a, b = sub(TEETH); tooth = V(.55, .46, .255) * (1 - .50 * b * b)[..., None]
craz = step(np.abs(n3(a * 90, b * 5, a, 1, 5)), -.03, .03) * .25
isl_c[t_] = (tooth * (1 - craz[..., None]) * (.85 + .25 * n3(a * 60, b * 20, a * 0, 1, 8)[..., None]))[t_]
isl_o[t_, 0] = .85; isl_o[t_, 1] = .09
# tongue: dim wet red-brown
g = inrect(TONGUE); a, b = sub(TONGUE); isl_c[g] = (V(.155, .045, .045) * (.65 + .5 * n3(a * 26, b * 30, a * 2, 1, 9)[..., None]) * (1 - .5 * step(np.hypot(a - .5, b - .5), .22, .48))[..., None])[g]
isl_o[g, 0] = .55; isl_o[g, 1] = .18
# between the islands: the dark of a shut throat
isl_c += (inrect((0, 0, 1, 1)) & ~inrect(THROAT) & ~inrect(GUMS) & ~inrect(TEETH) & ~inrect(TONGUE))[..., None] * V(.05, .012, .012)
def atlas_of(face_img, fill, isl, isl_n=False):
    out = np.empty((ATL, ATL, 3), F); out[:] = fill
    face_rgb = resize(face_img, face_img.shape[0], FB)           # (FB, FB, 3), row 0 = v=0
    out[ATL - FB:ATL, 0:FB] = face_rgb[::-1]                     # image row 0 = v=1
    out[0:ISL, ATL - ISL:ATL] = isl                              # island: row 0 = v=1
    return out
colA = atlas_of(srgb(col_tex.reshape(NT, NT, 3)), V(.045, .012, .012), isl_c)
norA = atlas_of(N_tex.reshape(NT, NT, 3) * .5 + .5, V(.5, .5, 1.0), isl_n)
ormA = atlas_of(np.stack([ao_tex, ro_tex, ro_tex * 0], -1).reshape(NT, NT, 3), V(.4, .5, 0.0), isl_o)
if not fast:
    o = os.path.join(OUT, 'widowmaker/'); os.makedirs(o, exist_ok=True)
    webp(o + 'a_col.webp', colA, ATL, 1024, 86); webp(o + 'a_nor.webp', norA, ATL, 1024, 84); webp(o + 'a_orm.webp', ormA, ATL, 512, 74)

# ---------- 3. the mesh: cut along the lip line and at both eyes, with the mouth sac and teeth of its own ----------
# columns u = j/(C-1) (same non-uniform longitude as the texture); rows k = 0..R-1 with v from a density that favours
# the mouth and the eyes, and the two rows on the lip line collapsed together inside the mouth.
uu = np.linspace(0, 1, C_M); lons = lon_of_u(uu)
wrow = 1 + 2.2 * np.exp(-((np.linspace(0, 1, 4000) - .465) / .080) ** 2) + 2.8 * np.exp(-((np.linspace(0, 1, 4000) - .772) / .058) ** 2) + .8 * np.exp(-((np.linspace(0, 1, 4000) - .64) / .10) ** 2)
cum = np.cumsum(wrow); cum = (cum - cum[0]) / (cum[-1] - cum[0]); vs = np.interp(np.linspace(0, 1, R_M), cum, np.linspace(0, 1, 4000))
lats_row = lat_of_v(vs)
L0 = mouth_line(0.0)
r0 = int(np.argmin(np.abs(lats_row - L0))); r0 = min(max(r0, 6), R_M - 8)
if lats_row[r0] > L0: r0 -= 1
# rows r0 (lower lip loop) and r0+1 (upper lip loop) sit just either side of the lip line outside the mouth
vs[r0] = np.interp(L0 - .022, lats_row, vs); vs[r0 + 1] = np.interp(L0 + .022, lats_row, vs)
lats_row = lat_of_v(vs); lats_row[r0] = L0 - .022; lats_row[r0 + 1] = L0 + .022
LM = .46
# per-vertex lat: inside the mouth columns both lip rows lie exactly on the lip line
LON, LAT, VMAT = np.meshgrid(lons, lats_row, [0], indexing='ij'); LON = LON[:, :, 0].copy(); LAT = LAT[:, :, 0].copy()
inside_mouth_col = np.abs(LON[0]) < LM
for j in range(C_M):
    if abs(lons[j]) < LM:
        cl = mouth_line(lons[j]); LAT[j, r0] = cl; LAT[j, r0 + 1] = cl
def ray_of(lon, lat): return np.stack([np.sin(lon) * np.cos(lat), np.sin(lat), np.cos(lon) * np.cos(lat)], -1).astype(F)
d_m = ray_of(LON, LAT).reshape(-1, 3); r_m = trace(d_m, meat, far=.30, steps=80)
P_m = (C + d_m * r_m[:, None].astype(F)).reshape(C_M, R_M, 3)
N_m = grad(P_m.reshape(-1, 3), meat).reshape(C_M, R_M, 3)
# quads kept: skip the mouth slit (between rows r0 and r0+1 inside the mouth) and both eye apertures
def in_eye(clon, clat):
    dl = (clon - LON_L + np.pi) % (2 * np.pi) - np.pi
    dr = (clon - LON_R + np.pi) % (2 * np.pi) - np.pi
    return (dl / EYE_L_AP[0]) ** 2 + ((clat - LAT_L) / EYE_L_AP[1]) ** 2 < 1 or (dr / EYE_R_AP[0]) ** 2 + ((clat - LAT_R) / EYE_R_AP[1]) ** 2 < 1
quads = []
for j in range(C_M - 1):
    for k in range(R_M - 1):
        if k == r0 and abs(lons[j]) < LM and abs(lons[j + 1]) < LM: continue
        clon = .25 * (LON[j, k] + LON[j + 1, k] + LON[j, k + 1] + LON[j + 1, k + 1]); clat = .25 * (LAT[j, k] + LAT[j + 1, k] + LAT[j, k + 1] + LAT[j + 1, k + 1])
        if in_eye(clon, clat): continue
        quads.append((j, k))
# jaw drop for every vertex: rows at or below the lower lip loop, full inside the mouth, fading out across the cheeks
JD = V(0, -.052, -.012)
jw = np.array([1.0 if abs(l) <= LM - .10 else (1 - .75 * step(abs(l), LM - .10, LM + .05)) if abs(l) <= LM else .25 * (1 - step(abs(l), LM + .05, LM + .52)) for l in lons], F)   # per column: corners tear back
def quad_tris(qs, base):
    out = []
    for (j, k) in qs:
        a = base + j * R_M + k; b = base + (j + 1) * R_M + k; c = base + (j + 1) * R_M + k + 1; d = base + j * R_M + k + 1
        out += [a, b, c, a, c, d]
    return out
pos, nrm, uvs, morph, tris = [], [], [], [], []
def add(pts, ns, uv, mp):
    base = len(pos)
    pos.extend(np.asarray(pts, F).reshape(-1, 3)); nrm.extend(np.asarray(ns, F).reshape(-1, 3)); uvs.extend(np.asarray(uv, F).reshape(-1, 2)); morph.extend(np.asarray(mp, F).reshape(-1, 3))
    return base
# mask vertices (every grid vertex; unused ones are harmless)
U_OF_LON = np.array([u_of_lon(l) for l in np.linspace(-np.pi, np.pi, 721)]); LONT = np.linspace(-np.pi, np.pi, 721)
LATT = np.radians([a[1] for a in A_LAT]); VT = np.array([a[0] for a in A_LAT])
mask_uv = np.stack([np.interp(LON, LONT, U_OF_LON), np.interp(LAT, LATT, VT)], -1) * (FB / ATL)
mp = np.zeros((C_M, R_M, 3), F)
for j in range(C_M):
    for k in range(R_M):
        if k <= r0: mp[j, k] = JD * jw[j]
base_mask = add(P_m.reshape(-1, 3), N_m.reshape(-1, 3), mask_uv.reshape(-1, 2), mp.reshape(-1, 3))
tris += quad_tris(quads, base_mask)
# --- the mouth sac and teeth: own UV island; lower parts move with the jaw ---
def isl_uv(Ui, Vi, rect): return np.stack([.75 + (rect[0] + Ui * (rect[2] - rect[0])) * .25, .75 + (rect[1] + Vi * (rect[3] - rect[1])) * .25], -1)
def add_grid(P3, UVr, rect, morph3=None, flip=False):
    """A (a, b, 3) grid of points, uv (a, b, 2) in 0..1, rect in the island."""
    a, b, _ = P3.shape; ns = np.gradient(P3.reshape(a, b, 3), axis=0); n2 = np.gradient(P3, axis=1); Nn = np.cross(n2, ns).reshape(-1, 3); Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
    if flip: Nn = -Nn
    uv = isl_uv(UVr[..., 0], UVr[..., 1], rect); mp3 = morph3 if morph3 is not None else np.zeros_like(P3)
    bs = add(P3, Nn, uv, mp3)
    idx = []
    for i in range(a - 1):
        for j in range(b - 1):
            q = bs + i * b + j; idx += ([q, q + b, q + b + 1, q, q + b + 1, q + 1] if not flip else [q, q + b + 1, q + b, q, q + 1, q + b + 1])
    return idx
# throat bag: a cup opening towards +Z, dark
nT, nA = 7, 14; ring = []
for i in range(nT):
    t = i / (nT - 1); zz = .064 - .086 * t; rx = .045 * (1 - .72 * t ** 1.4); ry = .040 * (1 - .66 * t ** 1.3); cy = -.066 - .016 * t
    ring.append([(rx * np.sin(a), cy + ry * np.cos(a + np.pi), zz) for a in np.linspace(-1.25, 1.25, nA)])
ring = np.array(ring); tr = add_grid(ring, np.stack(np.meshgrid(np.linspace(0, 1, nT), np.linspace(0, 1, nA), indexing='ij'), -1), THROAT)
tris += tr
# gums: upper and lower arcs
def gum_arc(y0, r0g, front_bulge):
    P3, UV = [], []
    for i in range(9):
        a = -1.08 + 2.16 * i / 8; x = r0g * np.sin(a); zz = .050 + .028 * np.cos(a); y = y0 + front_bulge * np.cos(a)
        P3.append([(x + .0052 * np.cos(t) * np.cos(a), y + .0052 * np.sin(t), zz - .0052 * np.cos(t) * np.sin(a)) for t in np.linspace(0, 2 * np.pi, 6)])
        UV.append([(i / 8, j / 5) for j in range(6)])
    return np.array(P3), np.array(UV)
gL, gUV = gum_arc(-.0505, .0335, .002); gLp = add_grid(gL, gUV, GUMS)
tris += gLp
gU, gUV = gum_arc(-.0810, .0295, .001); gUp = add_grid(gU, gUV, GUMS[::-1], morph3=np.broadcast_to(JD, gU.shape).copy()); tris += gUp
# tongue: a flat wet lump on the floor of the mouth, moves with the jaw
P3, UV = [], []
for i in range(6):
    t = i / 5; zz = -.006 + .058 * t; rx = .019 * (1 - .55 * (t - .45) ** 2 * 3.2); ry = .008 * (1 - .5 * (t - .45) ** 2 * 3)
    P3.append([(0.003 + rx * np.sin(a), -.0855 + .004 * t + ry * np.cos(a), zz) for a in np.linspace(-1.5, 1.5, 8)])
P3 = np.array(P3); tng = add_grid(P3, np.stack(np.meshgrid(np.linspace(0, 1, 6), np.linspace(0, 1, 8), indexing='ij'), -1), TONGUE, morph3=(np.broadcast_to(JD * .8, P3.shape)).copy(), flip=True)
tris += tng
# teeth: chisel prisms of their own
def tooth(P3, UV, rect, morph3=None):
    P3 = np.asarray(P3, F); mp3 = np.broadcast_to(morph3, P3.shape).copy() if morph3 is not None else np.zeros_like(P3)
    bs = add(P3, np.tile(V(0, 0, 1.0), (len(P3), 1)), UV, mp3)
    idx = []
    # 4 side quads around ring 0 (top) -> ring 1 (tip), and the tip face
    for f in range(4): a0, a1 = bs + f, bs + (f + 1) % 4; b0, b1 = bs + 4 + f, bs + 4 + (f + 1) % 4; idx += [a0, b0, b1, a0, b1, a1]
    idx += [bs + 4, bs + 7, bs + 6, bs + 4, bs + 6, bs + 5]
    return idx
def mk_tooth(cx, y_top, cz, w, d, L, ang, down=True, morph=None, skew=0.0):
    c, s = np.cos(ang), np.sin(ang); P3 = []; UV = []
    for (r, yy, ww, dd) in ((0, y_top, w, d), (1, y_top + (-L if down else L), w * .62, d * .70)):
        for (sx, sz) in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
            lx = sx * ww * .5; lz = sz * dd * .5 + skew * r; P3.append((cx + lx * c - lz * s, yy, cz + lx * s + lz * c)); UV.append((.5 + sx * .12, .5 + (1 - r) * .4))
    return tooth(P3, isl_uv(np.asarray(UV)[:, 0], np.asarray(UV)[:, 1], TEETH), TEETH, morph)
teeth_u = [(-.88, .0150, .0090), (-.22, .0135, .0105), (.18, .0160, .0100), (.55, .0125, .0092), (.90, .0115, .0080)]
for i, (a, Lg, w) in enumerate(teeth_u):
    tris += mk_tooth(.0320 * np.sin(a) + .0012 * np.sin(i * 5), -.0480, .053 + .0305 * np.cos(a), w, .0058, Lg, a * .95, True, None, skew=.001)
teeth_l = [(-.86, .0110, .0080), (-.44, .0125, .0092), (-.04, .0100, .0096), (.36, .0140, .0090), (.74, .0112, .0082), (1.02, .0085, .0070)]
for i, (a, Lg, w) in enumerate(teeth_l):
    tris += mk_tooth(.0290 * np.sin(a) + .0014 * np.cos(i * 4), -.0850, .051 + .0280 * np.cos(a), w, .0054, Lg, a * .95, False, JD, skew=.001)
# ---------- 4. GLB (float positions, one morph target: the jaw) ----------
pos = np.array(pos, F); nrm = np.array(nrm, F); uvs = np.array(uvs, F); morph = np.array(morph, F); tris = np.array(tris, dtype=np.uint32)
nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
# weld? no: vertices are shared through the index buffer already
data = b''; views = []; accs = []
def put(arr, ct, ty, target=None, minmax=False):
    global data
    raw = arr.tobytes(); views.append(dict(buffer=0, byteOffset=len(data), byteLength=len(raw), **({'target': target} if target else {}))); data += raw + b'\0' * (-len(raw) % 4)
    a = dict(bufferView=len(views) - 1, componentType=ct, count=len(arr) if arr.ndim > 1 else arr.size, type=ty)
    if minmax: a.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
    accs.append(a); return len(accs) - 1
ap = put(pos, 5126, 'VEC3', 34962, True); an = put(nrm, 5126, 'VEC3', 34962); au = put(uvs, 5126, 'VEC2', 34962); am = put(morph, 5126, 'VEC3', 34962, True); ai = put(tris.astype('<u2').reshape(-1), 5123, 'SCALAR', 34963)
j = dict(asset=dict(version='2.0', generator='widowmaker_face.py'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name='face', mesh=0)],
         meshes=[dict(name='face', weights=[0.0], primitives=[dict(attributes=dict(POSITION=ap, NORMAL=an, TEXCOORD_0=au), indices=ai, targets=[dict(POSITION=am)], material=0)])],
         materials=[dict(name='face_one')], buffers=[dict(byteLength=len(data))], bufferViews=views, accessors=accs)
t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
o = os.path.join(OUT, 'widowmaker/'); os.makedirs(o, exist_ok=True)
open(o + 'face.glb', 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(data)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(data), b'BIN\0') + data)
print(os.path.relpath(o + 'face.glb', HERE), os.path.getsize(o + 'face.glb') // 1024, 'KB', len(tris) // 3, 'triangles', len(pos), 'corners; rows', C_M, R_M, 'mouth rows', r0, r0 + 1)
