# Clip authoring: each clip is f(t) -> Pose. All in-place (root/hips only move in Y).
import math
from mathutils import Vector as V, Quaternion as Q
from rigmath import *

TAU = 2 * math.pi

def foot(side, x, z, lift=0.0, pitch=0.0, yaw=None):
    """flat-foot ankle at (x, ANKLE_H, z); pitch>0 toe-up about heel, <0 toe-down about toe; lift raises pivot."""
    if yaw is None: yaw = 5 * SIDE[side]
    Ry = qy(yaw); R = Ry @ qx(-pitch)
    piv_rel = HEEL if pitch >= 0 else TOE
    flat_ank = V((x, ANKLE_H, z))
    pivot = flat_ank + Ry @ piv_rel + V((0, lift, 0))
    return pivot - R @ piv_rel, R

def stand_arms(P, abd=7, fwd=0.0, flex=12, breathe=0.0):
    for s in 'lr':
        sx = SIDE[s]
        P.r[f'clavicle_{s}'] = qz(sx * breathe * 1.5)
        P.r[f'upperArm_{s}'] = qx(-fwd) @ qz(sx * abd)
        P.r[f'forearm_{s}'] = qx(-flex) @ qy(-sx * 10)
        P.r[f'hand_{s}'] = qz(-sx * 4)

def fit_hips(P, feet, want, lmax=0.872):
    lim = min(hip_limit(P, feet[s][0], s, lmax) for s in feet)
    P.hy = smin(want, lim, 0.03)

# ---------- standing / crouched base ----------
def idle_pose(t, T=2.2, crouch=False):
    P = Pose(); w = TAU * t / T
    if crouch:
        P.hy = -0.42 + 0.006 * math.sin(w)
        P.r['hips'] = eul(32 + 1.0 * math.sin(w))
        P.r['spine_01'] = eul(6 + 0.8 * math.sin(w + 0.4))
        P.r['spine_02'] = eul(5 + 1.2 * math.sin(w + 0.8))
        feet = {'l': foot('l', 0.17, 0.10, yaw=14), 'r': foot('r', -0.17, -0.06, yaw=-14)}
        stand_arms(P, abd=14, fwd=25, flex=45, breathe=math.sin(w))
    else:
        shift = math.sin(w * 0.5)       # slow weight shift left/right
        P.hy = -0.018 + 0.004 * math.sin(w)
        P.r['hips'] = eul(2, 1.5 * shift, -1.6 * shift)
        P.r['spine_01'] = eul(1.0 * math.sin(w + 0.5), -0.8 * shift, 0.9 * shift)
        P.r['spine_02'] = eul(-1.6 + 1.3 * math.sin(w + 1.0), -0.6 * shift, 0.6 * shift)
        P.r['neck'] = eul(-1.0 * math.sin(w + 1.3))
        feet = {'l': foot('l', 0.13, 0.04, yaw=9), 'r': foot('r', -0.13, -0.03, yaw=-9)}
        stand_arms(P, abd=7, fwd=2, flex=14, breathe=math.sin(w + 1.0))
    legs(P, feet, pole_out=0.35 if crouch else 0.15)
    level_head(P, 0, 10 if crouch else 0, 0, mix=0.8)
    return P

# ---------- gait ----------
def gait(t, T, speed, stance, lift, hip_base, bob, yaw_a, roll_a, lean, arm_a, arm_flex, crouch=False,
         toe_off=18, heel=14, swing_pts=None, foot_x=0.11, spine_twist=0.8):
    P = Pose()
    phl = (t / T) % 1.0
    R_len = speed * T * stance
    c = math.cos(TAU * phl)
    hip_yaw = -yaw_a * c
    hip_roll = roll_a * math.cos(TAU * (phl - stance / 2))
    P.r['hips'] = eul(lean, hip_yaw, hip_roll)
    feet = {}
    for s, off in (('l', 0.0), ('r', 0.5)):
        ph = (phl + off) % 1.0
        x = foot_x * SIDE[s]
        if ph < stance:
            u = ph / stance
            z = R_len * (0.5 - u)
            pitch = heel * (1 - u / 0.18) ** 2 if u < 0.18 else (-toe_off * ((u - 0.62) / 0.38) ** 2 if u > 0.62 else 0.0)
            feet[s] = foot(s, x, z, 0.0, pitch)
        else:
            u = (ph - stance) / (1 - stance)
            Tsw = (1 - stance) * T
            m = -speed * Tsw
            if swing_pts:   # keyed swing path (u, z, y, pitch), Catmull-Rom
                K = [(0.0, -R_len / 2, 0.0, -toe_off)] + list(swing_pts) + [(1.0, R_len / 2, 0.0, heel)]
                i = max(j for j in range(len(K) - 1) if K[j][0] <= u)
                i = min(i, len(K) - 2); k = (u - K[i][0]) / (K[i + 1][0] - K[i][0])
                def cr(a, b2, c2, d2, t):
                    return 0.5 * ((2 * b2) + (-a + c2) * t + (2 * a - 5 * b2 + 4 * c2 - d2) * t * t + (-a + 3 * b2 - 3 * c2 + d2) * t ** 3)
                pk = lambda j: K[max(0, min(len(K) - 1, j))]
                z, y, pitch = (cr(pk(i - 1)[n], pk(i)[n], pk(i + 1)[n], pk(i + 2)[n], k) for n in (1, 2, 3))
            else:
                z = hermite(-R_len / 2, R_len / 2, m, m, u)
                y = lift * math.sin(math.pi * min(1, u * 1.08)) ** 1.3
                pitch = lerp(-toe_off, heel, sstep(u * 1.1)) if u < 0.92 else heel
            feet[s] = foot(s, x, z, max(0.0, y), pitch)
    # pelvis bob: highest mid-stance (2x per cycle) then clamp to reach
    want = hip_base + bob * math.cos(2 * TAU * (phl - stance / 2))
    fit_hips(P, feet, want)
    # spine counter-rotation
    P.r['spine_01'] = eul(lean * (0.4 if not crouch else 0.12), -hip_yaw * spine_twist * 0.5, -hip_roll * 0.6)
    P.r['spine_02'] = eul(-lean * 0.2 if not crouch else 5, -hip_yaw * spine_twist * 0.9, -hip_roll * 0.4)
    # arms opposite to legs
    for s, off in (('l', 0.0), ('r', 0.5)):
        sx = SIDE[s]; ph = (phl + off) % 1.0
        a = arm_a * math.cos(TAU * ph)
        P.r[f'clavicle_{s}'] = qy(sx * a * 0.12)
        P.r[f'upperArm_{s}'] = qx(a) @ qz(sx * (8 if not crouch else 14))
        P.r[f'forearm_{s}'] = qx(-(arm_flex + max(0, -a) * 0.6)) @ qy(-sx * 12)
        P.r[f'hand_{s}'] = qz(-sx * 6)
    legs(P, feet)
    level_head(P, 0, 10 if crouch else 0, 0, mix=0.85)
    return P

def walk_pose(t):
    return gait(t, 0.90, 1.30, 0.60, 0.085, -0.035, 0.016, 6, 3.5, 3, 16, 14)
def run_pose(t):
    return gait(t, 0.58, 3.60, 0.36, 0.22, -0.07, 0.025, 10, 4, 8, 42, 80, toe_off=28, heel=10,
                swing_pts=((0.22, -0.40, 0.30, -45), (0.48, -0.08, 0.40, -20), (0.74, 0.28, 0.20, 0), (0.9, 0.38, 0.06, 8)), foot_x=0.10)
def crouch_walk_pose(t):
    return gait(t, 0.82, 0.95, 0.62, 0.07, -0.42, 0.006, 5, 2.5, 32, 10, 40, crouch=True, foot_x=0.16,
                toe_off=12, heel=8)

# ---------- jumps ----------
STAND_FEET = lambda: {'l': foot('l', 0.12, 0.03, yaw=8), 'r': foot('r', -0.12, -0.02, yaw=-8)}

def jump_start_pose(t):
    u = t / 0.16
    dip = math.sin(math.pi * clamp(u / 0.75, 0, 1))   # 0 -> 1 -> 0 at 0.75
    ext = ramp(u, 0.6, 1.0)
    P = Pose()
    P.r['hips'] = eul(10 * dip - 4 * ext)
    P.r['spine_01'] = eul(8 * dip - 3 * ext); P.r['spine_02'] = eul(4 * dip - 4 * ext)
    heel_up = -22 * ext
    feet = {'l': foot('l', 0.12, 0.03, 0, heel_up, 8), 'r': foot('r', -0.12, -0.02, 0, heel_up, -8)}
    fit_hips(P, feet, -0.02 - 0.17 * dip + 0.05 * ext)
    for s in 'lr':
        sx = SIDE[s]; sw = lerp(35 * dip, -70 * ext, ext)   # arms back then drive up
        P.r[f'upperArm_{s}'] = qx(sw) @ qz(sx * 10); P.r[f'forearm_{s}'] = qx(-25 - 30 * ext)
    legs(P, feet); level_head(P, 0, 4 * dip, 0, 0.7)
    return P

def jump_air_pose(t):
    w = TAU * t / 0.60; s1 = math.sin(w)
    P = Pose(); P.hy = 0.0
    P.r['hips'] = eul(6 + 2 * s1, 3 * s1, 2 * math.cos(w))
    P.r['spine_01'] = eul(4); P.r['spine_02'] = eul(2 - 2 * s1)
    feet = {'l': foot('l', 0.12, 0.10 + 0.03 * s1, 0.32 + 0.03 * s1, 0, 10),
            'r': foot('r', -0.12, -0.12 - 0.03 * s1, 0.20 - 0.03 * s1, -15, -10)}
    for s in 'lr':
        sx = SIDE[s]
        P.r[f'clavicle_{s}'] = qz(sx * 6)
        P.r[f'upperArm_{s}'] = qx(-25 + 8 * s1 * sx) @ qz(sx * (40 + 6 * math.cos(w)))
        P.r[f'forearm_{s}'] = qx(-40)
    legs(P, feet, pole_out=0.3); level_head(P, 0, 0, 0, 0.8)
    return P

def jump_land_pose(t):
    u = t / 0.24
    imp = math.sin(math.pi * clamp(u / 0.85, 0, 1)) * (1 - 0.25 * u)   # compress then recover
    first = 1 - ramp(u, 0.0, 0.2)                                      # toes touch first
    P = Pose()
    P.r['hips'] = eul(14 * imp); P.r['spine_01'] = eul(8 * imp); P.r['spine_02'] = eul(5 * imp)
    pitch = -12 * first
    feet = {'l': foot('l', 0.13, 0.05, 0, pitch, 9), 'r': foot('r', -0.13, -0.04, 0, pitch, -9)}
    fit_hips(P, feet, -0.018 - 0.24 * imp)
    for s in 'lr':
        sx = SIDE[s]
        P.r[f'upperArm_{s}'] = qx(-30 * imp) @ qz(sx * (18 + 10 * imp)); P.r[f'forearm_{s}'] = qx(-20 - 30 * imp)
    legs(P, feet, 0.25); level_head(P, 0, 6 * imp, 0, 0.8)
    return P

# ---------- rolls (full body) ----------
def tuck_pose(k, side_sign, reach=0.0):
    """tucked ball, k in 0..1; asymmetric: lead side (roll direction) shoulder rolls under, reach = lead arm to floor"""
    P = Pose(); ss = side_sign
    P.r['spine_01'] = eul(26 * k, 0, 8 * k * ss); P.r['spine_02'] = eul(30 * k, -6 * k * ss, 6 * k * ss)
    P.r['neck'] = eul(28 * k, 0, -14 * k * ss); P.r['head'] = eul(22 * k, 8 * k * ss, 0)   # chin to trailing shoulder
    for s in 'lr':
        sx = SIDE[s]; lead = sx == ss
        th = 108 if lead else 126
        P.r[f'thigh_{s}'] = qx(-th * k) @ qz(sx * (14 if lead else 6) * k)
        P.r[f'shin_{s}'] = qx((128 if lead else 145) * k)
        P.r[f'foot_{s}'] = qx(-30 * k)
        if lead:   # reach to the floor first, then fold the arm under the rolling shoulder
            P.r[f'clavicle_{s}'] = qy(-sx * 18 * k) @ qz(-sx * 8 * k)
            P.r[f'upperArm_{s}'] = (qx(-25) @ qz(sx * 60)).slerp(qx(-60) @ qz(sx * 10), 1 - reach) if k > 0 else Q()
            P.r[f'upperArm_{s}'] = Q().slerp(P.r[f'upperArm_{s}'], min(1, k + reach))
            P.r[f'forearm_{s}'] = qx(-lerp(110, 15, reach) * k)
        else:
            P.r[f'clavicle_{s}'] = qy(-sx * 10 * k)
            P.r[f'upperArm_{s}'] = qx(-75 * k) @ qz(sx * 15 * k)
            P.r[f'forearm_{s}'] = qx(-125 * k) @ qy(-sx * 25 * k)
    return P

def roll_pose(t, side_sign):   # side_sign +1 = left (towards +X)
    """combat shoulder roll: drop + lead hand reaches (0-0.08), tucked roll with eased speed about a
    side-and-forward axis (0.08-0.42), land on the trailing knee and rise to a ready crouch (0.42-0.55)."""
    u = clamp(t / 0.50, 0, 1)
    ang = 360 * (u - math.sin(TAU * u) / TAU)            # zero speed at start/end, fastest mid-roll
    k = ramp(t, 0.0, 0.10) * (1 - ramp(t, 0.38, 0.52))
    reach = ramp(t, 0.015, 0.06) * (1 - ramp(t, 0.08, 0.16))
    P = tuck_pose(k, side_sign, reach)
    axis = V((0.34, 0, -side_sign)).normalized()          # mostly sideways, some forward tuck
    P.r['hips'] = Q(axis, ang * D2R) @ eul(16 * k)
    ground(P, 0.0)                                         # always in contact: no hover, no clipping
    end = ramp(t, 0.40, 0.55)
    if end > 0:
        ready = Pose(); ss = side_sign
        rise = ramp(t, 0.47, 0.55)
        ready.r['hips'] = eul(lerp(24, 12, rise), 0, -ss * 4 * (1 - rise))
        ready.r['spine_01'] = eul(6); ready.r['spine_02'] = eul(lerp(8, 2, rise))
        lead = 'l' if ss > 0 else 'r'; trail = 'r' if ss > 0 else 'l'
        feet = {lead: foot(lead, 0.19 * ss, 0.07, yaw=14 * ss),
                trail: foot(trail, -0.08 * ss, lerp(-0.22, -0.08, rise), 0, lerp(-35, 0, rise), -10 * ss)}
        fit_hips(ready, feet, lerp(-0.34, -0.21, rise))
        stand_arms(ready, abd=16, fwd=lerp(35, 20, rise), flex=lerp(55, 40, rise))
        legs(ready, feet, 0.3); level_head(ready, 0, 0, 0, 0.8)
        P = blend(P, ready, end)
        m = min_y(P)
        if m < 0: P.hy -= m
    return P, end

def roll_left_pose(t): return roll_pose(t, 1)
def roll_right_pose(t): return roll_pose(t, -1)

# ---------- revive / downed / limp ----------
def revive_pose(t):
    T = 1.2; w = TAU * t / T; pump = 0.5 - 0.5 * math.cos(2 * w)  # 2 compressions per loop
    P = Pose()
    P.r['hips'] = eul(20, -8)
    P.r['spine_01'] = eul(26 + 5 * pump); P.r['spine_02'] = eul(22 + 4 * pump)
    P.r['neck'] = eul(4)
    P.r['thigh_r'] = qx(-6) @ qz(-5)
    # right knee on the floor, shin back, toes tucked under: lower the shin until the toes just touch
    for shin_a in range(92, 140, 2):
        P.r['shin_r'] = qx(shin_a); P.hy = -0.42
        for _ in range(4):
            P.fk(); P.hy += 0.073 - P.pos('shin_r').y
        P.fk(); P.set_world_rot('foot_r', qy(-8) @ qx(62))
        if min_y(P, ['foot_r']) >= 0.0: break
    legs(P, {'l': foot('l', 0.17, 0.30, yaw=10)}, 0.25)
    P.fk()
    for s in 'lr':
        sx = SIDE[s]
        hp = V((0.05 * sx, 0.27 + 0.05 * (1 - pump), 0.47))
        grab(P, s, hp, hand_frame(s, V((0, 0, 1)), V((0, -1, 0))), V((sx * 0.9, -0.1, -0.4)))
    level_head(P, -5, 40, 0, 0.9)
    return P

def crawl_pose(t):
    T = 1.1; ph = t / T
    P = Pose()
    sway = math.sin(TAU * ph)
    P.r['hips'] = eul(86, 4 * sway, 3 * sway)
    P.r['spine_01'] = eul(-10, -3 * sway); P.r['spine_02'] = eul(-12, -4 * sway)
    P.r['neck'] = eul(-25); P.r['head'] = eul(-25)
    for s in 'lr':
        sx = SIDE[s]; ss = sway * sx
        P.r[f'thigh_{s}'] = qx(-6 - 8 * max(0, ss)) @ qz(sx * (8 + 6 * max(0, ss)))
        P.r[f'shin_{s}'] = qx(10 + 25 * max(0, ss))
        P.r[f'foot_{s}'] = qx(55)
    P.hy = 0.0
    ground(P, 0.004, ['hips', 'spine_01', 'spine_02', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'])
    P.fk()
    # forearm drags: each hand reaches forward then pulls back along floor
    for s, off in (('l', 0.0), ('r', 0.5)):
        sx = SIDE[s]; u = (ph + off) % 1.0
        if u < 0.55:   # drag (on floor) from front to back
            k = sstep(u / 0.55); z = lerp(0.62, 0.30, k); y = 0.035
        else:          # lift & reach forward
            k = sstep((u - 0.55) / 0.45); z = lerp(0.30, 0.62, k); y = 0.035 + 0.12 * math.sin(math.pi * k)
        hr = hand_frame(s, V((-sx * 0.3, 0, 1)), V((0, -1, 0)))
        P.fk()
        grab(P, s, V((0.20 * sx, y, z)) + hr @ V((0, 0, 0)), hr, V((sx * 0.7, -0.7, -0.2)))
    return P

def limp_pose(t, cut):   # cut = 'l' severed -> hop on 'r'
    T = 0.65; ph = t / T; keep = 'r' if cut == 'l' else 'l'; ks = SIDE[keep]
    P = Pose()
    contact = 0.46
    speed = 1.1
    R_len = speed * T * contact
    if ph < contact:
        u = ph / contact; z = R_len * (0.5 - u); lift = 0.0
        pitch = 10 * (1 - u / 0.2) ** 2 if u < 0.2 else (-25 * ((u - 0.6) / 0.4) ** 2 if u > 0.6 else 0)
        comp = math.sin(math.pi * u)
    else:
        u = (ph - contact) / (1 - contact); z = hermite(-R_len / 2, R_len / 2, -speed * T * (1 - contact), -speed * T * (1 - contact), u)
        lift = 0.10 * math.sin(math.pi * u); pitch = lerp(-25, 10, sstep(u)); comp = 0
    feet = {keep: foot(keep, 0.03 * ks, z, lift, pitch)}
    air = 0.0 if ph < contact else 0.10 * math.sin(math.pi * (ph - contact) / (1 - contact))
    P.r['hips'] = eul(8 + 6 * comp, 0, ks * 8)  # lean over standing leg
    P.r['spine_01'] = eul(4, 0, -ks * 4); P.r['spine_02'] = eul(2 * comp, 0, -ks * 3)
    P.r[f'thigh_{cut}'] = qx(-65 - 10 * comp) @ qz(SIDE[cut] * 12); P.r[f'shin_{cut}'] = qx(105)
    fit_hips(P, feet, -0.05 - 0.10 * comp + air)
    # frantic flailing arms
    for s in 'lr':
        sx = SIDE[s]; wv = TAU * ph * 2 + (0 if s == 'l' else 1.7)
        P.r[f'clavicle_{s}'] = qz(sx * (8 + 6 * math.sin(wv)))
        P.r[f'upperArm_{s}'] = qx(-30 * math.sin(wv)) @ qz(sx * (55 + 25 * math.cos(wv)))
        P.r[f'forearm_{s}'] = qx(-35 - 30 * math.sin(wv + 1))
    legs(P, feet, 0.1)
    level_head(P, 10 * math.sin(TAU * ph * 2), 0, -ks * 4, 0.7)
    return P

def limp_l_pose(t): return limp_pose(t, 'l')
def limp_r_pose(t): return limp_pose(t, 'r')

# ---------- upper body weapon layer ----------
RIFLE_CHEST_YAW = -24
def rifle_base(t, sway=1.0):
    """weapon world transform for shouldered rifle + body pose with idle legs."""
    w = TAU * t / 1.8
    P = Pose()
    P.r['hips'] = Q()   # upper clips keep hips rot identity (runtime chest stabilisation relies on it)
    P.r['spine_01'] = eul(2, RIFLE_CHEST_YAW * 0.45)
    P.r['spine_02'] = eul(-1 + 0.8 * math.sin(w) * sway, RIFLE_CHEST_YAW * 0.55)
    P.r['neck'] = eul(4, 10); P.r['head'] = eul(6, 12, -6)
    P.r['clavicle_r'] = eul(0, 8, 0); P.r['clavicle_l'] = eul(0, -6, 0)
    wpos = V((-0.12, 1.355 + 0.004 * math.sin(w + 0.6) * sway, 0.32))
    wrot = eul(0.4 * math.sin(w) * sway, 0.3 * math.sin(w * 0.5) * sway, 0)
    return P, wpos, wrot

def hold_rifle_pose(t):
    P, wp, wr = rifle_base(t); legs_idle(P, t)
    hold_weapon(P, 'ar_rust', wp, wr, POLE_R_TUCK, POLE_L)
    return P

def legs_idle(P, t):
    """re-solve idle legs under identity hips (upper clips)."""
    I = idle_pose((t / 1.8) * 2.2)
    feet = {'l': foot('l', 0.13, 0.04, yaw=9), 'r': foot('r', -0.13, -0.03, yaw=-9)}
    P.hy = I.hy
    legs(P, feet)

def hold_pistol_pose(t):
    w = TAU * t / 1.8
    P = Pose()
    P.r['spine_01'] = eul(3); P.r['spine_02'] = eul(1 + 0.8 * math.sin(w))
    P.r['neck'] = eul(5); P.r['head'] = eul(4)
    P.r['clavicle_r'] = eul(0, 12, 0); P.r['clavicle_l'] = eul(0, -12, 0)
    legs_idle(P, t)
    wp = V((-0.035, 1.44 + 0.004 * math.sin(w + 0.5), 0.50))
    wr = eul(0.5 * math.sin(w), 0.4 * math.sin(w * 0.5), 0)
    hold_weapon(P, 'pistol_silenced', wp, wr, V((-0.6, -0.8, -0.1)), V((0.6, -0.8, -0.1)))
    return P

def melee_ready(t):
    w = TAU * t / 1.8
    return (V((-0.10, 1.05 + 0.006 * math.sin(w), 0.30)),
            frame_yz(V((0.35, 0.75, 0.55)), V((0, 0, 1))) @ qy(0))

def frame_yz(yax, zhint):
    Y = yax.normalized(); X = Y.cross(zhint).normalized(); Z = X.cross(Y)
    from mathutils import Matrix
    return Matrix((X, Y, Z)).transposed().to_quaternion()

def hold_melee_pose(t):
    w = TAU * t / 1.8
    P = Pose()
    P.r['spine_01'] = eul(4, -6); P.r['spine_02'] = eul(2 + 0.8 * math.sin(w), -6)
    P.r['neck'] = eul(4, 6); P.r['head'] = eul(2, 6)
    legs_idle(P, t)
    wp, wr = melee_ready(t)
    hold_weapon(P, 'melee_pipe', wp, wr, V((-0.5, -0.8, -0.2)), V((0.6, -0.8, -0.1)))
    return P

def fire_recoil_pose(t):
    u = t / 0.16
    kick = (math.exp(-u * 5) * math.sin(math.pi * min(1, u * 4.5))) if u > 0 else 0
    settle = -0.15 * math.sin(math.pi * clamp((u - 0.45) / 0.55, 0, 1))
    k = kick + settle * (u > 0.45)
    P, wp, wr = rifle_base(0, sway=0); legs_idle(P, 0)
    P.r['spine_02'] = P.r['spine_02'] @ eul(-2.5 * k)
    P.r['clavicle_r'] = P.r['clavicle_r'] @ eul(0, 4 * k, 0)
    P.r['head'] = P.r['head'] @ eul(-1.5 * k)
    P.fk()
    wp = wp + V((0, 0.012 * k, -0.045 * k)); wr = eul(-6 * k, 0, 1.5 * k) @ wr
    hold_weapon(P, 'ar_rust', wp, wr, POLE_R_TUCK, POLE_L)
    return P

RELOAD_EVENTS = {'magDrop': 0.22, 'magGrab': 0.50, 'magSeat': 0.85}

def _wpts(points, t):
    """piecewise smooth interpolation of (time, pos, rot) keys."""
    for i in range(len(points) - 1):
        t0, p0, q0 = points[i]; t1, p1, q1 = points[i + 1]
        if t <= t1:
            k = sstep((t - t0) / (t1 - t0)) if t1 > t0 else 1
            return p0.lerp(p1, k), q0.slerp(q1, k)
    return points[-1][1], points[-1][2]

def reload_pose(t):
    P, wp0, wr0 = rifle_base(0, sway=0); legs_idle(P, 0)
    tilt = ramp(t, 0.02, 0.16) * (1 - ramp(t, 1.08, 1.30))
    wp = wp0 + V((0.05, -0.06, -0.05)) * tilt
    wr = eul(-10 * tilt, 6 * tilt, -28 * tilt) @ wr0
    rack = ramp(t, 0.98, 1.06) * (1 - ramp(t, 1.06, 1.14))
    wr = eul(-4 * rack, 0, 0) @ wr
    P.r['head'] = P.r['head'] @ eul(16 * tilt, -6 * tilt, 4 * tilt)
    P.r['spine_02'] = P.r['spine_02'] @ eul(4 * tilt)
    P.fk()
    hold_weapon(P, 'ar_rust', wp, wr, POLE_R_TUCK, POLE_L, left=False)
    W = lambda name, d=V(): (wp + wr @ (wsock('ar_rust', name)[0] + d), wr @ wsock('ar_rust', name)[1])
    grip_p, grip_q = W('leftHandGrip')
    mag_q = wr @ hand_frame('l', V((0, 1, 0)), V((0, 0, -1)))
    magc = wp + wr @ (wsock('ar_rust', 'magSocket')[0] + V((0, -0.07, 0.03)))
    pouch_p = V((0.19, 0.93, 0.07)); pouch_q = hand_frame('l', V((0, 0, 1)), V((-1, 0, 0)))
    ch_p, ch_q = W('chargingHandle')
    keys = [
        (0.00, grip_p, grip_q), (0.13, magc, mag_q), (0.20, magc, mag_q),
        (0.25, magc + V((0, -0.08, 0)), mag_q),
        (0.42, pouch_p + V((0, 0.03, 0.02)), pouch_q), (0.53, pouch_p, pouch_q),
        (0.70, magc + V((0, -0.10, 0.02)), mag_q), (0.80, magc + V((0, -0.02, 0)), mag_q),
        (0.86, magc + V((0, 0.012, 0)), mag_q), (0.96, ch_p, ch_q),
        (1.06, ch_p + wr @ V((0, 0, -0.07)), ch_q), (1.12, ch_p + wr @ V((0, 0.03, -0.07)), ch_q),
        (1.30, grip_p, grip_q), (1.35, grip_p, grip_q)]
    # weapon-relative keys must follow the moving weapon; recompute grip-relative ones each frame (done above)
    hp, hq = _wpts(keys, t)
    P.fk(); grab(P, 'l', hp, hq, POLE_L)
    return P

def jam_pose(t):
    T = 0.75; ph = t / T
    P, wp0, wr0 = rifle_base(0, sway=0); legs_idle(P, 0)
    shake = math.sin(TAU * ph * 3)
    wp = wp0 + V((0.06, -0.10, -0.08))
    wr = eul(-14, 10, -62 + 4 * math.sin(TAU * ph * 2)) @ wr0
    P.r['head'] = P.r['head'] @ eul(22, 14 * shake, 0)
    P.r['spine_02'] = P.r['spine_02'] @ eul(6, 0, 2 * shake)
    P.fk()
    hold_weapon(P, 'ar_rust', wp, wr, POLE_R_TUCK, POLE_L, left=False)
    port, _ = wsock('ar_rust', 'ejectionPort'); ch, chq = wsock('ar_rust', 'chargingHandle')
    slap = abs(math.sin(math.pi * ph * 3)) ** 0.5       # 3 slaps per loop, snappy
    hit = wp + wr @ (port + V((-0.015, 0.0, -0.06)))
    away = hit + wr @ V((-0.10, 0.04, -0.06))
    hq = wr @ hand_frame('l', V((0, 0, 1)), V((1, 0, 0)))
    P.fk(); grab(P, 'l', away.lerp(hit, 1 - slap), hq, POLE_L)
    return P

def melee_swing_pose(t):
    wp0, wr0 = melee_ready(0)
    keys = [
        (0.00, wp0, wr0, -6),
        (0.15, V((-0.30, 1.42, -0.02)), frame_yz(V((0.25, 0.55, -0.80)), V((-1, 0, 0))), -42),
        (0.24, V((-0.05, 1.22, 0.42)), frame_yz(V((0.85, 0.15, 0.50)), V((0, -0.3, 1))), 15),
        (0.33, V((0.22, 0.98, 0.30)), frame_yz(V((0.75, -0.55, -0.35)), V((0, -1, 0.3))), 40),
        (0.45, wp0.lerp(V((0.22, 0.98, 0.30)), 0.35), wr0.slerp(frame_yz(V((0.75, -0.55, -0.35)), V((0, -1, 0.3))), 0.35), 10),
    ]
    for i in range(len(keys) - 1):
        t0, p0, q0, y0 = keys[i]; t1, p1, q1, y1 = keys[i + 1]
        if t <= t1 + 1e-9:
            k = (t - t0) / (t1 - t0)
            k = k * k * (3 - 2 * k) if i != 1 else k ** 1.6 * (3 - 2 * k) / (3 - 2 * k)   # snap on the strike
            k = clamp(k, 0, 1)
            wp = p0.lerp(p1, k); wr = q0.slerp(q1, k); yaw = lerp(y0, y1, k); break
    P = Pose()
    P.r['spine_01'] = eul(4, yaw * 0.45, 0); P.r['spine_02'] = eul(2, yaw * 0.55, -yaw * 0.05)
    P.r['neck'] = eul(4, -yaw * 0.4); P.r['head'] = eul(2, -yaw * 0.4)
    legs_idle(P, 0)
    hold_weapon(P, 'melee_pipe', wp, wr, V((-0.5, -0.8, -0.2)), V((0.6, -0.8, -0.1)))
    return P

# ---------------- registry ----------------
CLIPS = [  # name, fn, duration, loop, layer, speed(m/s for in-place locomotion)
    ('idle', lambda t: idle_pose(t), 2.20, True, 'lower', 0),
    ('walk', walk_pose, 0.90, True, 'lower', 1.30),
    ('run', run_pose, 0.58, True, 'lower', 3.60),
    ('crouch_idle', lambda t: idle_pose(t, 1.8, True), 1.80, True, 'lower', 0),
    ('crouch_walk', crouch_walk_pose, 0.82, True, 'lower', 0.95),
    ('jump_start', jump_start_pose, 0.16, False, 'lower', 0),
    ('jump_air', jump_air_pose, 0.60, True, 'lower', 0),
    ('jump_land', jump_land_pose, 0.24, False, 'lower', 0),
    ('roll_left', lambda t: roll_left_pose(t)[0], 0.55, False, 'full', 0),
    ('roll_right', lambda t: roll_right_pose(t)[0], 0.55, False, 'full', 0),
    ('revive_kneel', revive_pose, 1.20, True, 'full', 0),
    ('downed_crawl', crawl_pose, 1.10, True, 'full', 0.45),
    ('limp_hop_l', limp_l_pose, 0.65, True, 'lower', 1.10),
    ('limp_hop_r', limp_r_pose, 0.65, True, 'lower', 1.10),
    ('hold_rifle', hold_rifle_pose, 1.80, True, 'upper', 0),
    ('hold_pistol', hold_pistol_pose, 1.80, True, 'upper', 0),
    ('hold_melee', hold_melee_pose, 1.80, True, 'upper', 0),
    ('fire_recoil', fire_recoil_pose, 0.16, False, 'additive', 0),
    ('reload', reload_pose, 1.35, False, 'upper', 0),
    ('jam_panic', jam_pose, 0.75, True, 'upper', 0),
    ('melee_swing', melee_swing_pose, 0.45, False, 'upper', 0),
]
