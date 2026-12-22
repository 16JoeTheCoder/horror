# Pure-math rig definition, pose solver and clip authoring (glTF space: +Y up, facing +Z, character left = +X).
import math
from mathutils import Vector as V, Quaternion as Q, Matrix as M

D2R = math.pi / 180
FPS = 100

def qx(a): return Q((1, 0, 0), a * D2R)
def qy(a): return Q((0, 1, 0), a * D2R)
def qz(a): return Q((0, 0, 1), a * D2R)
def eul(x=0, y=0, z=0): return qy(y) @ qx(x) @ qz(z)  # yaw * pitch * roll
def clamp(x, a, b): return a if x < a else b if x > b else x
def lerp(a, b, t): return a + (b - a) * t
def sstep(t): t = clamp(t, 0, 1); return t * t * (3 - 2 * t)
def ramp(t, a, b): return sstep((t - a) / (b - a)) if b > a else float(t >= a)
def smin(a, b, k=0.02):
    h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1)
    return lerp(b, a, h) - k * h * (1 - h)
def frame(x, y):
    Y = y.normalized(); X = (x - Y * x.dot(Y)).normalized(); Z = X.cross(Y)
    return M((X, Y, Z)).transposed().to_quaternion()
def hermite(p0, p1, m0, m1, t):
    t2, t3 = t * t, t * t * t
    return (2*t3 - 3*t2 + 1) * p0 + (t3 - 2*t2 + t) * m0 + (-2*t3 + 3*t2) * p1 + (t3 - t2) * m1

# ---------------- skeleton ----------------
SK = [  # name, parent, rest world position
    ('root', None, (0, 0, 0)),
    ('hips', 'root', (0, 0.94, 0)),
    ('spine_01', 'hips', (0, 1.06, 0)),
    ('spine_02', 'spine_01', (0, 1.26, 0)),
    ('neck', 'spine_02', (0, 1.50, 0)),
    ('head', 'neck', (0, 1.585, 0)),
]
for s, sx in (('l', 1), ('r', -1)):
    SK += [
        (f'clavicle_{s}', 'spine_02', (0.035 * sx, 1.445, 0)),
        (f'upperArm_{s}', f'clavicle_{s}', (0.20 * sx, 1.445, 0)),
        (f'forearm_{s}', f'upperArm_{s}', (0.20 * sx, 1.145, 0)),
        (f'hand_{s}', f'forearm_{s}', (0.20 * sx, 0.875, 0)),
    ]
for s, sx in (('l', 1), ('r', -1)):
    SK += [
        (f'thigh_{s}', 'hips', (0.095 * sx, 0.95, 0)),
        (f'shin_{s}', f'thigh_{s}', (0.095 * sx, 0.51, 0)),
        (f'foot_{s}', f'shin_{s}', (0.095 * sx, 0.07, 0)),
    ]
BONES = [b[0] for b in SK]
PARENT = {b[0]: b[1] for b in SK}
REST = {b[0]: V(b[2]) for b in SK}
OFF = {b: (REST[b] - REST[PARENT[b]]) if PARENT[b] else REST[b].copy() for b in BONES}
LOWER = ['root', 'hips'] + [f'{p}_{s}' for p in ('thigh', 'shin', 'foot') for s in 'lr']
UPPER = [b for b in BONES if b not in LOWER]

ANKLE_H = 0.07
HEEL = V((0, -ANKLE_H, -0.075))   # sole heel edge relative to ankle
TOE = V((0, -ANKLE_H, 0.175))
SIDE = {'l': 1, 'r': -1}
# point in hand-local space where a held object's axis passes (palm faces +X on right hand, -X on left)
HOLD = {'l': V((-0.032, -0.085, 0)), 'r': V((0.032, -0.085, 0))}
WEAPON_MOUNT_Q = qx(90)  # weapon frame relative to hand_r: weapon +Y = thumb (hand +Z), weapon +Z = along fingers (hand -Y)

def hand_frame(side, thumb, palm):
    """hand world/parent-space rotation from thumb direction (hand +Z) and palm normal."""
    X = palm if side == 'r' else -palm
    Z = V(thumb).normalized(); X = (V(X) - Z * V(X).dot(Z)).normalized(); Y = Z.cross(X)
    return M((X, Y, Z)).transposed().to_quaternion()

# ---------------- weapons (weapon frame: origin = right-hand hold point, +Z barrel, +Y top, +X left) ----------------
WEAPONS = {
    'ar_rust': {
        'muzzleSocket': ((0, 0.11, 0.665), Q()),
        'leftHandGrip': ((0, 0.105, 0.27), hand_frame('l', V((0, 0, 1)), V((0, 1, 0)))),
        'flashlightMount': ((0, 0.072, 0.37), Q()),
        'magSocket': ((0, 0.045, 0.085), Q()),
        'chargingHandle': ((0, 0.142, -0.075), hand_frame('l', V((0, 0, 1)), V((0, -1, 0)))),
        'ejectionPort': ((-0.03, 0.115, 0.03), Q()),
    },
    'pistol_silenced': {
        'muzzleSocket': ((0, 0.06, 0.345), Q()),
        'leftHandGrip': ((0.024, -0.008, 0.006), hand_frame('l', V((0, 0.25, 1)), V((-1, 0, 0)))),
        'flashlightMount': ((0, 0.03, 0.11), Q()),
        'magSocket': ((0, -0.058, -0.004), Q()),
        'chargingHandle': ((0, 0.07, -0.02), hand_frame('l', V((0, 0, 1)), V((0, -1, 0)))),
        'ejectionPort': ((-0.016, 0.075, 0.05), Q()),
    },
    'melee_pipe': {
        'muzzleSocket': ((0, 0.56, 0), Q()),
        'leftHandGrip': ((0, -0.11, 0), hand_frame('l', V((0, 1, 0)), V((-1, 0, 0)))),
        'flashlightMount': ((0, 0.20, 0.02), Q()),
        'magSocket': ((0, -0.16, 0), Q()),
    },
}
def wsock(w, name):
    p, q = WEAPONS[w][name]; return V(p), q

# ---------------- pose / FK / IK ----------------
class Pose:
    def __init__(s):
        s.r = {b: Q() for b in BONES}; s.hy = 0.0; s.W = None
    def copy(s):
        p = Pose(); p.r = {b: q.copy() for b, q in s.r.items()}; p.hy = s.hy; return p
    def fk(s):
        W = {}
        for b in BONES:
            p = PARENT[b]
            off = OFF[b] + (V((0, s.hy, 0)) if b == 'hips' else V())
            L = M.Translation(off) @ s.r[b].to_matrix().to_4x4()
            W[b] = (W[p] @ L) if p else L
        s.W = W; return W
    def pos(s, b): return s.W[b].translation.copy()
    def rot(s, b): return s.W[b].to_quaternion()
    def set_world_rot(s, b, qw):
        s.r[b] = s.rot(PARENT[b]).inverted() @ qw

def blend(a, b, w):
    p = Pose()
    for k in BONES:
        qa, qb = a.r[k], b.r[k]
        p.r[k] = qa.slerp(qb, w)
    p.hy = lerp(a.hy, b.hy, w); return p

REACH = {}
LIMB = {'arm': ('upperArm', 'forearm', 'hand'), 'leg': ('thigh', 'shin', 'foot')}

def solve_limb(P, kind, side, target, end_rot, pole, twist=1.0):
    """2-bone analytic IK. target = wrist/ankle world pos, end_rot = hand/foot world rot. Returns reach error."""
    u, f, e = (f'{n}_{side}' for n in LIMB[kind])
    A = P.pos(u); L1 = OFF[f].length; L2 = OFF[e].length
    d = target - A; dist = max(d.length, 1e-6); dv = d / dist
    dc = clamp(dist, abs(L1 - L2) + 1e-3, L1 + L2 - 1e-4)
    perp = pole - dv * pole.dot(dv)
    if perp.length < 1e-6: perp = V((0, 0, 1)) - dv * dv.z
    perp.normalize()
    ca = clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1); a = math.acos(ca)
    knee = A + dv * (ca * L1) + perp * (math.sin(a) * L1)
    endp = A + dv * dc
    h = perp.cross(dv).normalized()
    sx = -1 if kind == 'arm' else 1
    Ru = frame(h * sx, -(knee - A)); Rf = frame(h * sx, -(endp - knee))
    loc = Rf.inverted() @ end_rot
    tw = Q((loc.w, 0, loc.y, 0))
    if tw.magnitude > 1e-6:
        tw.normalize(); tw = Q().slerp(tw, twist)
        Rf = Rf @ tw; loc = tw.inverted() @ loc
    P.r[u] = P.rot(PARENT[u]).inverted() @ Ru
    P.r[f] = Ru.inverted() @ Rf
    P.r[e] = loc
    err = (endp - target).length
    REACH[f'{kind}_{side}'] = max(REACH.get(f'{kind}_{side}', 0), err)
    return err

def foot_target(pivot_xz, pivot_y, pitch, yaw, side):
    """pitch>0 toe up (rolls about heel), pitch<0 toe down (rolls about toe). pivot = sole edge point."""
    R = qy(yaw) @ qx(-pitch)
    piv_rel = HEEL if pitch >= 0 else TOE
    pivot = V((pivot_xz[0], pivot_y, pivot_xz[1]))
    ankle = pivot - R @ piv_rel
    return ankle, R

def ankle_flat(x, z, y=0.0, pitch=0.0, yaw=0.0):
    """foot whose flat-foot ankle would sit at (x, ANKLE_H+y, z); returns ankle, rot with roll about heel/toe."""
    piv = HEEL if pitch >= 0 else TOE
    return foot_target((x + piv.x, z + piv.z), y, pitch, yaw, None)

def hip_limit(P, ank, side, lmax=0.872):
    """max hy such that ankle reachable (hips rotation fixed)."""
    hy0 = P.hy; P.hy = 0; P.fk(); tp = P.pos(f'thigh_{side}'); P.hy = hy0
    dxz2 = (ank.x - tp.x) ** 2 + (ank.z - tp.z) ** 2
    if dxz2 >= lmax * lmax: return -1.0
    return ank.y + math.sqrt(lmax * lmax - dxz2) - tp.y

def legs(P, feet, pole_out=0.15):
    P.fk()
    for side, (ank, R) in feet.items():
        fwd = R @ V((0, 0, 1)); pole = V((fwd.x, 0, fwd.z)).normalized() + V((pole_out * SIDE[side], 0, 0))
        solve_limb(P, 'leg', side, ank, R, pole)

def level_head(P, yaw=0, pitch=0, roll=0, mix=1.0):
    P.fk()
    tgt = eul(pitch, yaw, roll)
    cur = P.rot('head')
    P.set_world_rot('head', cur.slerp(tgt, mix))

def arm_ik(P, side, wrist, hrot, pole):
    P.fk(); return solve_limb(P, 'arm', side, wrist, hrot, pole)

def grab(P, side, hold_pos, hrot, pole):
    """put hand so its HOLD point sits at hold_pos with world rotation hrot."""
    return arm_ik(P, side, hold_pos - hrot @ HOLD[side], hrot, pole)

def weapon_from_hand(P):
    P.fk(); hr = P.rot('hand_r'); hp = P.pos('hand_r')
    return hp + hr @ HOLD['r'], hr @ WEAPON_MOUNT_Q

def hold_weapon(P, wname, wpos, wrot, pole_r, pole_l, left=True):
    hr = wrot @ WEAPON_MOUNT_Q.inverted()
    err_r = grab(P, 'r', wpos, hr, pole_r)
    err_l = 0.0
    if left:
        gp, gq = wsock(wname, 'leftHandGrip')
        err_l = grab(P, 'l', wpos + wrot @ gp, wrot @ gq, pole_l)
    return err_r, err_l

POLE_L = V((0.75, -0.65, -0.1))   # left elbow: outward + down (runtime IK uses the same)
POLE_R_TUCK = V((-0.45, -0.85, -0.1))

# ---------------- body geometry hooks (filled by build.py) ----------------
BODY = {}   # bone -> [V local verts]
def min_y(P, bones=None):
    P.fk(); m = 9.0
    for b, vs in BODY.items():
        if bones and b not in bones: continue
        W = P.W[b]
        for v in vs:
            y = (W @ v).y
            if y < m: m = y
    return m
def ground(P, target=0.0, bones=None):
    P.hy += target - min_y(P, bones)
