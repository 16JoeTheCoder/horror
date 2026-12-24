# The Hollow: a man you know, tired, a little sweaty; and what he is. python3 hollow_face.py [draft]
from hollow_sculpt import *
fast = 'draft' in sys.argv; n = 320 if fast else 1024; M = 97
#            throat     under chin  chin        lower lip     upper lip    nose        brow
A = [(0, -90), (.12, -62), (.27, -45), (.42, -26.0), (.53, -24.6), (.59, -17), (.80, 24), (1, 90)]
B = [(0, -90), (.12, -78), (.27, -65), (.42, -52.0), (.53, -19.5), (.59, -14), (.80, 25), (1, 90)]
EY, EX, EZ, ER = .003, .0315, .0690, .0132

def nose(q, d, k):
    d = join(d, chain(q, [(0, .017, .079), (0, -.008, .094), (0, -.029, .1055)], [.0062, .0066, .0082]), .012 * k); d = join(d, ball(q, (.0015, -.0335, .1045), .0098), .008); d = join(d, ball(pair(q), (.0125, -.0375, .0915), .0068), .008); return carve(d, egg(pair(q), (.0062, -.0445, .0985), (.0040, .0050, .0062)), .003)
def ears(q, d):
    e = pair(q) - V(.079, -.004, -.012); r = egg(e, (0, 0, 0), (.0085, .032, .019)); r = carve(r, egg(e, (.008, .002, .003), (.007, .020, .010)), .006); return join(d, r, .010)
def man(p):
    q = p.copy(); q[:, 0] += .0016 * np.sin(q[:, 1] * 30); s = pair(q)
    d = egg(q, (0, .034, -.016), (.0755, .087, .095)); d = join(d, egg(q, (0, -.028, .016), (.061, .083, .067)), .03)
    d = join(d, egg(q, (0, -.076, .030), (.050, .038, .053)), .02); d = join(d, egg(q, (0, -.102, .066), (.019, .013, .016)), .018); d = join(d, rod(s, (.056, -.060, -.004), (.030, -.096, .050), .012), .022)
    d = join(d, egg(s, (.042, -.020, .054), (.020, .013, .019)), .030); d = join(d, chain(s, [(.010, .021, .083), (.030, .027, .080), (.052, .019, .058)], .0076), .022)
    d = join(d, rod(q, (0, -.09, -.022), (0, -.175, -.034), .050), .03); d = join(d, rod(s, (.052, -.06, -.02), (.014, -.19, .012), .011), .02)
    d = carve(d, egg(s, (EX, .001, .0925), (.0185, .0135, .0165)), .014)
    lid = np.maximum(ball(s, (EX, EY, EZ), ER + .0019), -np.maximum(np.abs(s[:, 1] - EY - .0004) - .0052 * np.sqrt(np.clip(1 - ((s[:, 0] - EX) / .0142) ** 2, 0, 1)), .066 - s[:, 2])); d = join(d, lid, .0035)
    d = nose(q, d, 1); d = ears(q, d)
    d = join(d, chain(s, [(0, -.0605, .0912), (.010, -.0608, .0898), (.024, -.0655, .0800)], [.0050, .0050, .0028]), .013); d = join(d, chain(s, [(0, -.0705, .0905), (.011, -.0700, .0880), (.023, -.0665, .0800)], [.0055, .0052, .0026]), .011)
    d = carve(d, chain(s, [(0, -.0658, .0975), (.012, -.0653, .0945), (.027, -.0655, .0830)], .0012), .003) # it nearly smiles
    d = carve(d, chain(s, [(.0165, -.034, .0925), (.027, -.050, .0850), (.031, -.066, .0770)], .0022), .010); d = carve(d, rod(q, (0, -.049, .1000), (0, -.056, .0985), .0022), .008)
    d = carve(d, chain(s, [(.016, -.011, .0860), (.030, -.0165, .0830), (.044, -.010, .0720)], .0014), .007) # bags
    return d
def man_eye(p): return ball(pair(p), (EX, EY, EZ), ER)

# The same bones after the jaw has come off its hinges: 45 mm lower, crooked, the cheeks torn back to the ears.
def jaw(p):
    q = p - V(.007, -.050, -.004); a = .10; c, s = np.cos(a), np.sin(a); return np.stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c, q[:, 2]], 1).astype(F)
def thing(p):
    q = p.copy(); s = pair(q); j = jaw(p); js = pair(j)
    d = egg(q, (0, .034, -.016), (.0735, .089, .094)); d = join(d, egg(q, (0, -.020, .012), (.055, .066, .066)), .024)
    d = join(d, egg(s, (.044, -.016, .055), (.018, .009, .018)), .018); d = join(d, chain(s, [(.009, .022, .086), (.031, .031, .083), (.055, .019, .058)], .0074), .018)
    low = egg(j, (0, -.076, .030), (.046, .030, .051)); low = join(low, egg(j, (0, -.103, .067), (.017, .016, .015)), .016); low = join(low, rod(js, (.055, -.040, -.004), (.030, -.092, .050), .011), .018); low = join(low, chain(js, [(0, -.0695, .0915), (.013, -.0690, .0880), (.027, -.0650, .0760)], [.0048, .0046, .003]), .008)
    d = join(d, low, .012)
    for z, zz, x, w in ((.056, .044, .040, .0016), (.041, .046, .043, .0030), (.030, .020, .047, .0020), (.012, .014, .053, .0046)): # what is left of the cheeks: strings
        d = join(d, chain(q * V(1, 1, 1) if w == .0016 else s, [(x + .004, -.038, z), (x, -.070, (z + zz) / 2 + .003), (x + .001, -.112, zz)], [.0062, w, .0060]), .009)
    d = join(d, rod(q, (0, -.09, -.022), (0, -.20, -.034), .047), .03); d = join(d, rod(s, (.050, -.08, -.02), (.014, -.21, .012), .012), .014)
    for y, z in ((-.047, .003), (-.060, .0)): d = carve(d, chain(s, [(.031, y, .080 + z), (.045, y - .010, .062 + z), (.056, y - .012, .040 + z)], .0030), .005)
    d = carve(d, egg(s, (.032, .000, .089), (.0205, .0185, .030)), .009); d = carve(d, egg(s, (.032, -.001, .064), (.0165, .0150, .022)), .004) # sockets, and nothing in them
    d = nose(q, d, .7); d = ears(q, d)
    d = join(d, chain(s, [(0, -.0545, .0970), (.013, -.0545, .0940), (.029, -.0500, .0790)], [.0036, .0036, .0024]), .006)
    d = carve(d, chain(s, [(.015, -.026, .094), (.030, -.038, .083), (.040, -.050, .066)], .0030), .010)
    hole = join(egg(q, (.003, -.086, .076), (.0285, .031, .046)), egg(q, (0, -.090, .040), (.036, .034, .038)), .012); return carve(d, hole, .005)
def teeth(p):
    s = pair(p); j = pair(jaw(p)); d = np.full(len(p), 1, F)
    for i in range(7):
        a = (i + .5) * .235; x, z = .0265 * np.sin(a), .058 + .0305 * np.cos(a); L = [.0125, .0115, .0150, .0100, .0095, .009, .008][i]
        d = np.minimum(d, egg(s, (x, -.0575 - L * .45, z), (.0040, L * .72, .0030))); d = np.minimum(d, egg(j, (x * .96, -.0640 + L * .25, z - .004), (.0037, L * .60, .0030)))
    return d
def tongue(p): j = jaw(p); return chain(j, [(0, -.076, .030), (.002, -.064, .058), (.006, -.070, .080)], [.014, .0125, .008])

def paint_man(P, N, ao):
    p, s = P, pair(P); x, y, z = p.T; eye = man_eye(p) < man(p) + .0002; w = fbm(p, 90, 4); f = noise(p, 900, 3)
    c = V(.40, .235, .165) * (1 + .10 * w + .05 * f)[:, None]; red = step(-np.linalg.norm(s - V(.045, -.025, .06), axis=1), -.034, -.006) * .5 + step(-np.linalg.norm(p - V(0, -.034, .105), axis=1), -.022, -.004) * .7 + step(np.abs(x), .074, .082) * .6 + .25 * fbm(p, 45, 2, 9); c = c * (1 + red[:, None] * V(.10, -.20, -.22))
    beard = step(-y, .040, .062) * step(z, .0, .05) * step(-y, -.20, -.145) * (1 - step(-np.linalg.norm((p - V(0, -.066, .092)) * V(1, 2.6, 1), axis=1), -.036, -.024)) + step(-np.linalg.norm((s - V(.012, -.053, .096)) * V(.8, 2, 1), axis=1), -.016, -.007) * .35; stub = np.clip(beard, 0, 1) * (.35 + .5 * step(noise(p, 1500, 4), .0, .5)); c = c * (1 - .62 * stub)[:, None] + V(.02, .018, .02) * (stub * .5)[:, None]
    lip = step(-np.abs(y + .0655 - .0 * s[:, 0]) - s[:, 0] * .10, -.0105, -.0065) * step(z, .078, .084) * step(-s[:, 0], -.0265, -.021); c = c * (1 - lip)[:, None] + (V(.30, .125, .105) * (1 + .18 * noise(p * V(1, .15, 1), 1100, 6) + .2 * w)[:, None]) * lip[:, None]
    brow = step(-np.abs(y - .0245 - .10 * (s[:, 0] - .02) + 5.5 * (np.clip(s[:, 0] - .035, 0, 1)) ** 2 * 3), -.0062, -.0030) * step(s[:, 0], .008, .014) * step(-s[:, 0], -.053, -.044) * step(z, .04, .06); hair = step(noise(p * V(.8, .5, 1) + V(.0, .004, 0) * noise(p, 60, 8)[:, None], 1300, 7), -.45, .25); c = c * (1 - .88 * brow * (.45 + .55 * hair))[:, None]
    line = step(y + .030 * step(-z, -.06, .02) * 0 - .006 * w, .078 - .055 * step(-z, -.055, -.005), .088 - .055 * step(-z, -.055, -.005)) * (1 - step(-np.linalg.norm(s - V(.079, -.004, -.012), axis=1), -.040, -.034)); scalp = np.clip(line, 0, 1); c = c * (1 - scalp)[:, None] + V(.035, .023, .016) * (.6 + .9 * step(noise(p * V(1, 1, .25), 700, 2), -.5, .8))[:, None] * scalp[:, None]
    bag = step(-np.linalg.norm((s - V(.030, -.009, .084)) * V(.7, 1.3, 1), axis=1), -.017, -.006); c *= (1 - bag[:, None] * V(.22, .34, .22)); c *= (.45 + .55 * ao)[:, None] ** V(.8, 1.1, 1.15)
    ro = .52 + .10 * noise(p, 500, 5) - .10 * step(-np.linalg.norm(p - V(0, -.02, .1), axis=1), -.05, -.02) - .10 * step(y, .03, .06); ro = ro * (1 - lip) + .33 * lip; ro = ro * (1 - scalp) + .7 * scalp
    e = s - V(EX, EY, EZ); e /= np.maximum(np.linalg.norm(e, axis=1), 1e-6)[:, None]; r = np.hypot(e[:, 0], e[:, 1]) * ER; white = V(.62, .56, .50) * (1 - .35 * ridge(e, 5, 3, .05) * step(r, .006, .011))[:, None] * V(1, .82, .78) ** step(r, .006, .012)[:, None]; iris = V(.10, .115, .075) * (.6 + .8 * step(noise(np.stack([np.arctan2(e[:, 1], e[:, 0]) * 3, r * 200, r * 0], 1).astype(F), 3, 4), -.6, .6))[:, None]; iris = iris * (1 - .8 * step(r, .0044, .0056))[:, None]
    k = (r < .0056)[:, None]; look = np.where(r[:, None] < .0022, V(.002, .002, .002), np.where(k, iris, white)) * (.45 + .55 * ao)[:, None]; c = np.where(eye[:, None], look, c); ro = np.where(eye, .06, ro); return c, ro
def paint_thing(P, N, ao):
    s = pair(P); x, y, z = P.T; sk, te, to = thing(P), teeth(P), tongue(P); w = fbm(P, 80, 4); c = V(.34, .285, .245) * (1 + .20 * w + .06 * noise(P, 800, 3))[:, None]; ro = .50 + .08 * noise(P, 400, 5)
    vein = ridge(P, 48, 11, .055) * step(fbm(P, 26, 2, 3), -.15, .5); c = c * (1 - vein[:, None] * V(.50, .46, .28)); c *= 1 - (.5 * step(-fbm(P, 30, 3, 21), .05, .7))[:, None] * V(.4, .7, .5)
    black = step(-np.linalg.norm((s - V(.032, .000, .070)) * V(.95, 1.05, .42), axis=1), -.0245, -.0190)
    run = np.zeros(len(P), F) # it ran down his face, and is still running
    for o, t, l in ((-.010, .0030, -.10), (.001, .0042, -.155), (.009, .0026, -.085), (.015, .0018, -.055)): dx = np.abs(s[:, 0] - .032 - o - .004 * noise(np.stack([y * 0 + o, y, np.sign(x)], 1).astype(F), 60, 4)); wd = (.55 + .9 * step(noise(np.stack([y * 0 + o * 90, y, np.sign(x) * 3], 1).astype(F), 85, 6), -.6, .7)); run = np.maximum(run, step(-dx, -t * 1.25 * wd, -t * .5 * wd) * step(y, l * (1 + .25 * np.sign(x)), l * .85) * step(-y, -.0, .008) * step(z, .02, .035))
    ink = np.maximum(black, run); c = c * (1 - ink)[:, None] + V(.006, .003, .004) * ink[:, None]; ro = ro * (1 - ink) + .10 * ink
    raw = step(-np.linalg.norm((P - V(.002, -.088, .074)) * V(1, .82, .7), axis=1), -.046, -.031) + step(.6 - ao, .0, .35) * step(-y, .035, .05) * step(z, .01, .03) * step(-y, -.15, -.125); raw = np.clip(raw, 0, 1); c = c * (1 - raw)[:, None] + V(.17, .016, .014) * ((1 + .5 * w) * raw)[:, None]; ro = ro * (1 - raw) + .16 * raw
    inside = step(-z, -.076, -.055) * step(-np.linalg.norm((P - V(.003, -.088, .055)) * V(1, .9, .5), axis=1), -.040, -.030); c *= (1 - .93 * inside)[:, None]
    scalp = step(y - .006 * w, .078 - .055 * step(-z, -.055, -.005), .088 - .055 * step(-z, -.055, -.005)) * (1 - step(-np.linalg.norm(s - V(.079, -.004, -.012), axis=1), -.040, -.034)); c = c * (1 - .85 * scalp)[:, None]
    t = (te < sk + .0003) & (te < to); c = np.where(t[:, None], V(.46, .36, .20) * (1 + .3 * w - .65 * step(np.abs(y + .092), .012, .040) * .9)[:, None], c); ro = np.where(t, .09, ro); g = (to < sk) & (to < te); c = np.where(g[:, None], V(.115, .022, .028) * (1 + .4 * noise(P, 500))[:, None], c); ro = np.where(g, .12, ro); return c * (.30 + .70 * ao)[:, None], ro

full = {}
for name, lat, solid, paint in (('a', A, lambda p: np.minimum(man(p), man_eye(p)), paint_man), ('b', B, lambda p: np.minimum(np.minimum(thing(p), teeth(p)), tongue(p)), paint_thing)):
    d = rays(n, lat); r = trace(d, solid); P = C + d * r[:, None]; N = normals(P, n); ao = shade(P, N, solid); c, ro = paint(P, N, ao); c, ro = cliff(P, n, c, ro); wet = ro < .2
    dent = np.where(wet, 0, .00030 * ridge(P, 230, 8, .20) + .00018 * noise(P, 1100, 2) + .0006 * ridge(P * V(.35, 1.5, 1), 62, 14, .10) * step(P[:, 1], .030, .045)); Q = P - N * dent.astype(F)[:, None]; Nd = normals(blur(Q, n, 1) if not fast else Q, n); full[name] = (P, Nd, c.astype(F), ro.astype(F), ao)
if fast or '-p' in sys.argv: look(os.environ['LOOK'], [(*full['a'][:4], .25), (*full['a'][:4], -.9), (*full['b'][:4], .25), (*full['b'][:4], -.9)])
if not fast:
    o = os.path.join(OUT, 'hollow/')
    grid(o + 'face.glb', full['a'][0], full['b'][0], n, M)
    for k in 'ab':
        P, N, c, ro, ao = full[k]; webp(o + f'{k}_col.webp', srgb(c), n, 1024, 86); webp(o + f'{k}_nor.webp', N * .5 + .5, n, 512, 82); webp(o + f'{k}_orm.webp', np.stack([ao, ro, ro * 0], 1), n, 512, 70)
