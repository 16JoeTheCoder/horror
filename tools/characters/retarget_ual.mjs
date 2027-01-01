#!/usr/bin/env node
// Retarget Quaternius Universal Animation Library 1 & 2 (CC0, 65-joint rig, T-pose rest)
// onto horror's 20-joint master rig (arms-down rest). Rebuilds the mapped clips in
// master_rig.glb and leaves geometry, skin, sockets, materials and the retained weapon /
// limp clips untouched. Idempotent: run it again on its own output and it produces the
// same file.
//
//   node tools/characters/retarget_ual.mjs [--out client/public/assets/characters/master_rig.glb]
//        [--ual1 tools/characters/anim_src/ual1/UAL1_Standard.glb]
//        [--ual2 tools/characters/anim_src/ual2/UAL2_Standard.glb] [--report]
//
// Pure Node, no dependencies. Source data: UAL1/UAL2 Standard (in-place) GLBs, CC0 1.0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(argOf('--out', path.join(ROOT, 'client/public/assets/characters/master_rig.glb')));
const UAL1 = path.resolve(argOf('--ual1', path.join(HERE, 'anim_src/ual1/UAL1_Standard.glb')));
const UAL2 = path.resolve(argOf('--ual2', path.join(HERE, 'anim_src/ual2/UAL2_Standard.glb')));
const REPORT = args.includes('--report') || true;
const FPS = 30;

// ---------- clip plan ----------
// Source ground speeds (m/s) come from the _RM variants' root translation (Straight walk 1.30/1.333=0.975,
// Jog 5.00/0.933=5.357, Sprint 5.50/0.667=8.25, Crouch 1.50/2.0=0.75). We retime the three cyclic gaits
// so their in-place stride equals the gameplay constants WALK_CLIP 1.3, RUN_CLIP 3.6, CROUCH_CLIP 0.95 m/s
// (see Avatar.ts), then scale by the leg-length ratio master_leg / UAL_leg.
const UAL_WALK = 1.30 / 1.3333333333, UAL_JOG = 5.00 / 0.9333333333, UAL_CROUCH = 1.50 / 2.0;
const SPECS = [
  { name: 'idle',        src: 'ual1', clip: 'Idle_Loop',            t0: 0,      t1: 2.5,        intervals: 75, loop: true,  mode: 'contact' },
  { name: 'walk',        src: 'ual1', clip: 'Walk_Loop',            t0: 0,      t1: 1.3333333,  gait: { move: UAL_WALK,   target: 1.3 }, loop: true,  mode: 'contact' },
  { name: 'run',         src: 'ual1', clip: 'Jog_Fwd_Loop',         t0: 0,      t1: 0.9333333,  gait: { move: UAL_JOG,    target: 3.6 }, loop: true,  mode: 'contact' },
  { name: 'crouch_idle', src: 'ual1', clip: 'Crouch_Idle_Loop',     t0: 0,      t1: 2.9333333,  intervals: 88, loop: true,  mode: 'contact' },
  { name: 'crouch_walk', src: 'ual1', clip: 'Crouch_Fwd_Loop',      t0: 0,      t1: 2.0,        gait: { move: UAL_CROUCH, target: 0.95 }, loop: true,  mode: 'contact' },
  { name: 'jump_start',  src: 'ual1', clip: 'Jump_Start',           t0: 2 / 30, t1: 8 / 30,      intervals: 6,  loop: false, mode: 'contact' },
  { name: 'jump_air',    src: 'ual1', clip: 'Jump_Loop',            t0: 0,      t1: 2.5,        intervals: 75, loop: true,  mode: 'contact' },
  { name: 'jump_land',   src: 'ual1', clip: 'Jump_Land',            t0: 0,      t1: 0.8,        intervals: 12, loop: false, mode: 'contact' },
  { name: 'roll_left',   src: 'ual1', clip: 'Roll',                 t0: 0,      t1: 1.4666667,  intervals: 17, loop: false, mode: 'ground' },
  { name: 'roll_right',  mirrorOf: 'roll_left' },
  { name: 'revive_kneel', src: 'ual1', clip: 'Fixing_Kneeling',     t0: 29 / 30, t1: 119 / 30,  intervals: 90, loop: true,  mode: 'contact' },
  // UAL has no prone crawl; Swim_Fwd_Loop is a horizontal stroke/kick loop. Ground-locked with floorClamp it
  // reads as a downed crawl, unlike Zombie_Walk_Fwd_Loop (upright shamble) and LayToIdle (one-shot stand-up).
  { name: 'downed_crawl', src: 'ual1', clip: 'Swim_Fwd_Loop',      t0: 0,      t1: 1.3333333,  intervals: 40, loop: true,  mode: 'ground' },
];
// Clips kept byte-identical from the existing master_rig.glb (weapon holds, recoil, reload, jam, melee, limp).
const RETAINED = ['limp_hop_l', 'limp_hop_r', 'hold_rifle', 'hold_pistol', 'hold_melee', 'fire_recoil', 'reload', 'jam_panic', 'melee_swing'];
const REPLACED = ['idle', 'walk', 'run', 'crouch_idle', 'crouch_walk', 'jump_start', 'jump_air', 'jump_land', 'roll_left', 'roll_right', 'revive_kneel', 'downed_crawl'];
const BONE_ORDER = ['root', 'hips', 'spine_01', 'spine_02', 'clavicle_l', 'upperArm_l', 'forearm_l', 'hand_l',
  'clavicle_r', 'upperArm_r', 'forearm_r', 'hand_r', 'neck', 'head', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r'];
const BONES = new Set(BONE_ORDER.slice(1));
const SKEL_PARENT = { root: null, hips: 'root', spine_01: 'hips', spine_02: 'spine_01', neck: 'spine_02', head: 'neck',
  clavicle_l: 'spine_02', upperArm_l: 'clavicle_l', forearm_l: 'upperArm_l', hand_l: 'forearm_l',
  clavicle_r: 'spine_02', upperArm_r: 'clavicle_r', forearm_r: 'upperArm_r', hand_r: 'forearm_r',
  thigh_l: 'hips', shin_l: 'thigh_l', foot_l: 'shin_l', thigh_r: 'hips', shin_r: 'thigh_r', foot_r: 'shin_r' };

// ---------- quaternion / vector / matrix helpers ----------
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = q => [-q[0], -q[1], -q[2], q[3]];
const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qrot = (q, v) => {
  const [x, y, z, w] = q, vx = v[0], vy = v[1], vz = v[2];
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = a => Math.hypot(a[0], a[1], a[2]);
const vnorm = a => vmul(a, 1 / (vlen(a) || 1));
const qslerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
  if (d > 0.9995) return qnorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
};
const qFromBasis = (x, y, z) => {   // columns x, y, z (right-handed orthonormal)
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
  const tr = m00 + m11 + m22; let s;
  if (tr > 0) { s = Math.sqrt(tr + 1) * 2; return qnorm([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]); }
  if (m00 > m11 && m00 > m22) { s = Math.sqrt(1 + m00 - m11 - m22) * 2; return qnorm([0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]); }
  if (m11 > m22) { s = Math.sqrt(1 + m11 - m00 - m22) * 2; return qnorm([(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]); }
  s = Math.sqrt(1 + m22 - m00 - m11) * 2; return qnorm([(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]);
};
const frameFromDir = dir => {        // anatomical frame: Y along the bone at rest, Z forward (+Z) projected, X = Y x Z
  const Y = vnorm(dir), f = [0, 0, 1], d = vdot(Y, f);
  let Z = vsub(f, vmul(Y, d));
  if (vlen(Z) < 1e-4) { Z = vsub([0, 1, 0], vmul(Y, Y[1])); }
  Z = vnorm(Z); const X = vcross(Y, Z);
  return qFromBasis(X, Y, Z);
};
const R2D = 180 / Math.PI;
const qangle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * R2D;

// mat4 column-major helpers for the skinned-mesh lowest point and segment boxes
const m4Identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const m4Compose = (p, q, s) => {
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  return [(1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0, p[0], p[1], p[2], 1];
};
const m4Mul = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const m4MulVec = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];

// ---------- GLB I/O ----------
function readGlb(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB: ' + file);
  let o = 12, json = null, bin = null;
  while (o < b.length) {
    const len = b.readUInt32LE(o), type = b.readUInt32LE(o + 4), data = b.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString().trim());
    else if (type === 0x004e4942) bin = data;
    o += 8 + len;
  }
  if (!json || !bin) throw new Error('GLB missing JSON or BIN: ' + file);
  return { json, bin };
}
function writeGlb(file, json, bin) {
  const binPad = Buffer.alloc((4 - (bin.length % 4)) % 4); const binBuf = Buffer.concat([bin, binPad]);
  json.buffers[0].byteLength = binBuf.length;
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  const jsPad = Buffer.alloc((4 - (js.length % 4)) % 4, 0x20); js = Buffer.concat([js, jsPad]);
  const total = 12 + 8 + js.length + 8 + binBuf.length;
  const out = Buffer.alloc(total); let o = 0;
  out.writeUInt32LE(0x46546c67, o); o += 4; out.writeUInt32LE(2, o); o += 4; out.writeUInt32LE(total, o); o += 4;
  out.writeUInt32LE(js.length, o); o += 4; out.writeUInt32LE(0x4e4f534a, o); o += 4; js.copy(out, o); o += js.length;
  out.writeUInt32LE(binBuf.length, o); o += 4; out.writeUInt32LE(0x004e4942, o); o += 4; binBuf.copy(out, o);
  fs.writeFileSync(file, out);
}
const compsOf = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const typedOf = ct => ct === 5126 ? Float32Array : ct === 5123 ? Uint16Array : ct === 5125 ? Uint32Array : ct === 5121 ? Uint8Array : ct === 5122 ? Int16Array : null;
function accessorData(g, ai, forceFloat = false) {
  const a = g.json.accessors[ai], bv = g.json.bufferViews[a.bufferView], comps = compsOf[a.type], ctn = a.componentType;
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const TA = forceFloat ? Float32Array : typedOf(ctn);
  const stride = bv.byteStride ? bv.byteStride / TA.BYTES_PER_ELEMENT : comps;
  if (!bv.byteStride) return new TA(g.bin.buffer, g.bin.byteOffset + off, a.count * comps);
  const out = new TA(a.count * comps);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < comps; c++) out[i * comps + c] = new TA(g.bin.buffer, g.bin.byteOffset + off + i * bv.byteStride + c * TA.BYTES_PER_ELEMENT, 1)[0];
  return out;
}

// ---------- skeleton / animation sampling ----------
function parseNodes(json) {
  const parent = new Array(json.nodes.length).fill(-1);
  json.nodes.forEach((n, i) => (n.children || []).forEach(c => parent[c] = i));
  return json.nodes.map((n, i) => ({
    i, name: n.name ?? `node${i}`, parent: parent[i],
    t: n.translation ? [...n.translation] : [0, 0, 0],
    r: n.rotation ? [...n.rotation] : [0, 0, 0, 1],
    s: n.scale ? [...n.scale] : [1, 1, 1],
  }));
}
function topoOrder(nodes) {
  const kids = nodes.map(() => []); const roots = [];
  nodes.forEach(n => n.parent >= 0 ? kids[n.parent].push(n.i) : roots.push(n.i));
  const order = []; const visit = i => { order.push(i); for (const k of kids[i]) visit(k); };
  roots.forEach(visit); return order;
}
function restWorld(nodes) {
  const w = new Array(nodes.length);
  for (const i of topoOrder(nodes)) {
    const n = nodes[i], p = n.parent >= 0 ? w[n.parent] : { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] };
    const sc = [n.t[0] * p.s[0], n.t[1] * p.s[1], n.t[2] * p.s[2]];
    w[i] = { p: vadd(p.p, qrot(p.q, sc)), q: qnorm(qmul(p.q, n.r)), s: [p.s[0] * n.s[0], p.s[1] * n.s[1], p.s[2] * n.s[2]] };
  }
  return w;
}

function loadSource(file) {
  const g = readGlb(file); const json = g.json;
  const nodes = parseNodes(json); const byName = {}; nodes.forEach(n => byName[n.name] = n.i);
  const order = topoOrder(nodes); const rest = restWorld(nodes);
  const clips = {};
  for (const a of json.animations || []) {
    const ch = new Map(); let dur = 0;
    for (const c of a.channels) {
      const s = a.samplers[c.sampler];
      const inp = accessorData(g, s.input, true), out = accessorData(g, s.output, true);
      const n = nodes[c.target.node], rec = ch.get(n.i) || {};
      rec[c.target.path === 'translation' ? 't' : c.target.path === 'rotation' ? 'r' : 's'] = { times: inp, v: out, comps: compsOf[json.accessors[s.output].type] };
      ch.set(n.i, rec); dur = Math.max(dur, inp[inp.length - 1]);
    }
    clips[a.name] = { name: a.name, dur, ch };
  }
  // skinned mesh contact data (Mannequin, 65 joints)
  const meshInfo = [];
  for (const ni of nodes) {
    const nd = json.nodes[ni.i]; if (nd.mesh === undefined || nd.skin === undefined) continue;
    const skin = json.skins[nd.skin]; const ibm = accessorData(g, skin.inverseBindMatrices, true);
    meshInfo.push({ node: ni.i, joints: skin.joints.map(j => nodes[j].i), ibm });
    for (const p of json.meshes[nd.mesh].primitives) {
      meshInfo[meshInfo.length - 1].prims = meshInfo[meshInfo.length - 1].prims || [];
      const pos = accessorData(g, p.attributes.POSITION, true);
      const jt = accessorData(g, p.attributes.JOINTS_0, false), wt = accessorData(g, p.attributes.WEIGHTS_0, true);
      meshInfo[meshInfo.length - 1].prims.push({ pos, jt, wt, count: pos.length / 3 });
    }
  }
  return { g, json, nodes, byName, order, rest, clips, meshInfo };
}
function sampleSource(skel, clip, t) {
  const locT = new Array(skel.nodes.length), locR = new Array(skel.nodes.length), locS = new Array(skel.nodes.length);
  for (let i = 0; i < skel.nodes.length; i++) {
    const n = skel.nodes[i], c = clip.ch.get(i);
    let tr = n.t, ro = n.r, sc = n.s;
    if (c) {
      const sample = (rec, isQ) => {
        if (!rec) return null;
        const T = rec.times, v = rec.v, k = rec.comps, m = T.length;
        let idx = 0; while (idx < m - 1 && T[idx + 1] < t) idx++;
        if (t <= T[0]) return Array.from(v.slice(0, k));
        if (t >= T[m - 1]) return Array.from(v.slice((m - 1) * k, m * k));
        const f = (t - T[idx]) / (T[idx + 1] - T[idx]);
        if (isQ) {
          const a = Array.from(v.slice(idx * 4, idx * 4 + 4)), b = Array.from(v.slice((idx + 1) * 4, (idx + 1) * 4 + 4));
          return qslerp(a, b, f);
        }
        const a = idx * k, b = (idx + 1) * k;
        return [v[a] + (v[b] - v[a]) * f, v[a + 1] + (v[b + 1] - v[a + 1]) * f, v[a + 2] + (v[b + 2] - v[a + 2]) * f];
      };
      tr = sample(c.t, false) ?? tr; ro = sample(c.r, true) ?? ro; sc = sample(c.s, false) ?? sc;
    }
    locT[i] = tr; locR[i] = ro; locS[i] = sc;
  }
  const wp = new Array(skel.nodes.length), wq = new Array(skel.nodes.length), ws = new Array(skel.nodes.length);
  for (const i of skel.order) {
    const n = skel.nodes[i];
    if (n.parent < 0) { wp[i] = locT[i]; wq[i] = qnorm(locR[i]); ws[i] = locS[i]; }
    else {
      const sc = [locT[i][0] * ws[n.parent][0], locT[i][1] * ws[n.parent][1], locT[i][2] * ws[n.parent][2]];
      wp[i] = vadd(wp[n.parent], qrot(wq[n.parent], sc)); wq[i] = qnorm(qmul(wq[n.parent], locR[i]));
      ws[i] = [ws[n.parent][0] * locS[i][0], ws[n.parent][1] * locS[i][1], ws[n.parent][2] * locS[i][2]];
    }
  }
  return { locT, locR, locS, wp, wq, ws };
}
function sourceLowestY(skel, pose) {
  // full world matrices for joints used by the skinned mannequin
  const wm = new Array(skel.nodes.length); const worldMat = i => {
    if (wm[i]) return wm[i];
    const n = skel.nodes[i];
    const local = m4Compose(pose.locT[i], qnorm(pose.locR[i]), pose.locS[i]);
    return (wm[i] = n.parent >= 0 ? m4Mul(worldMat(n.parent), local) : local);
  };
  let minY = Infinity;
  for (const mi of skel.meshInfo) {
    const rows = mi.joints.map((nodeIdx, j) => {
      const m = m4Mul(worldMat(nodeIdx), mi.ibm.subarray(j * 16, j * 16 + 16));
      return [m[1], m[5], m[9], m[13]];
    });
    for (const p of mi.prims) {
      const { pos, jt, wt, count } = p;
      for (let v = 0; v < count; v++) {
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; let yy = 0;
        for (let k = 0; k < 4; k++) {
          const w = wt[v * 4 + k]; if (w === 0) continue;
          const row = rows[jt[v * 4 + k]];
          yy += w * (row[0] * x + row[1] * y + row[2] * z + row[3]);
        }
        if (yy < minY) minY = yy;
      }
    }
  }
  return minY;
}

// ---------- master rig ----------
function loadMaster(file) {
  const g = readGlb(file); const json = g.json;
  const nodes = parseNodes(json); const byName = {}, nodeOf = {};
  nodes.forEach(n => { byName[n.name] = n.i; });
  const rest = restWorld(nodes);
  for (const b of BONE_ORDER) { if (byName[b] === undefined) throw new Error('master missing bone ' + b); nodeOf[b] = byName[b]; }
  // seg mesh AABB corners for floor-contact estimation (same boxes CharacterAnimController.floorClamp uses)
  const segs = [];
  for (const b of BONE_ORDER) {
    if (!BONES.has(b)) continue;
    const segNode = nodes.find(n => n.parent === nodeOf[b] && n.name === `seg_${b}`);
    if (!segNode) continue;
    const nd = json.nodes[segNode.i]; if (nd.mesh === undefined) continue;
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const p of json.meshes[nd.mesh].primitives) {
      const a = json.accessors[p.attributes.POSITION];
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a.min[k]); mx[k] = Math.max(mx[k], a.max[k]); }
    }
    const corners = [];
    for (let i = 0; i < 8; i++) corners.push([i & 1 ? mx[0] : mn[0], i & 2 ? mx[1] : mn[1], i & 4 ? mx[2] : mn[2]]);
    const segLocal = m4Compose(segNode.t, segNode.r, segNode.s);
    segs.push({ bone: b, corners, segLocal });
  }
  return { g, json, bin: g.bin, nodes, byName, nodeOf, rest, segs, restWorld: rest };
}
function targetFK(master, localRot, hipsLocalT) {
  const order = topoOrder(master.nodes);
  const wp = new Array(master.nodes.length), wq = new Array(master.nodes.length), wm = new Array(master.nodes.length);
  // rest local TRS, except animated bone rotations and hips translation; only bones matter
  for (const i of order) {
    const n = master.nodes[i];
    let t = n.t, r = n.r, s = [1, 1, 1];
    if (n.name && BONES.has(n.name)) {
      r = localRot[n.name];
      if (n.name === 'hips') t = hipsLocalT;
    }
    const p = n.parent >= 0 ? { p: wp[n.parent], q: wq[n.parent], m: wm[n.parent] } : { p: [0, 0, 0], q: [0, 0, 0, 1], m: m4Identity() };
    const local = m4Compose(t, qnorm(r), s);
    wp[i] = vadd(p.p, qrot(p.q, t)); wq[i] = qnorm(qmul(p.q, r)); wm[i] = m4Mul(p.m, local);
  }
  return { wp, wq, wm };
}
function targetLowestY(master, fk) {
  let minY = Infinity;
  for (const s of master.segs) {
    const bm = fk.wm[master.nodeOf[s.bone]];
    const m = m4Mul(bm, s.segLocal);
    for (const c of s.corners) {
      const y = m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13];
      if (y < minY) minY = y;
    }
  }
  return minY;
}
// target foot contact point world positions (for natural ground-speed verification)
const CORNER_NAMES = ['x0y0z0', 'x1y0z0', 'x0y1z0', 'x1y1z0', 'x0y0z1', 'x1y0z1', 'x0y1z1', 'x1y1z1'];

// ---------- retargeting math ----------
function buildRetargetContext(master, src) {
  const n = k => src.byName[k], m = k => master.nodeOf[k];
  const srest = src.rest, mrest = master.rest;
  // source leg length, master leg length -> translation scale for hips motion
  const sourceLeg = vlen(vsub(srest[n('calf_l')].p, srest[n('thigh_l')].p)) + vlen(vsub(srest[n('foot_l')].p, srest[n('calf_l')].p));
  const masterLeg = vlen(vsub(mrest[m('shin_l')].p, mrest[m('thigh_l')].p)) + vlen(vsub(mrest[m('foot_l')].p, mrest[m('shin_l')].p));
  const s = masterLeg / sourceLeg;
  // arm anatomical conform (T-pose source rest -> arms-down master rest)
  const armConform = {};
  const ARM_SRC = { upperArm_l: 'upperarm_l', upperArm_r: 'upperarm_r', forearm_l: 'lowerarm_l', forearm_r: 'lowerarm_r', hand_l: 'hand_l', hand_r: 'hand_r' };
  const armDirS = {
    upperArm_l: vsub(srest[n('lowerarm_l')].p, srest[n('upperarm_l')].p),
    upperArm_r: vsub(srest[n('lowerarm_r')].p, srest[n('upperarm_r')].p),
    forearm_l: vsub(srest[n('hand_l')].p, srest[n('lowerarm_l')].p),
    forearm_r: vsub(srest[n('hand_r')].p, srest[n('lowerarm_r')].p),
    hand_l: vsub(srest[n('middle_01_l')].p, srest[n('hand_l')].p),
    hand_r: vsub(srest[n('middle_01_r')].p, srest[n('hand_r')].p),
  };
  const armDirM = {
    upperArm_l: vsub(mrest[m('forearm_l')].p, mrest[m('upperArm_l')].p),
    upperArm_r: vsub(mrest[m('forearm_r')].p, mrest[m('upperArm_r')].p),
    forearm_l: vsub(mrest[m('hand_l')].p, mrest[m('forearm_l')].p),
    forearm_r: vsub(mrest[m('hand_r')].p, mrest[m('forearm_r')].p),
    hand_l: vsub(mrest[m('hand_l')].p, mrest[m('forearm_l')].p),
    hand_r: vsub(mrest[m('hand_r')].p, mrest[m('forearm_r')].p),
  };
  for (const b of Object.keys(armDirS)) {
    const sb = ARM_SRC[b];
    const As = frameFromDir(armDirS[b]), Am = frameFromDir(armDirM[b]);
    const Bs = qmul(qinv(srest[n(sb)].q), As), Bm = qmul(qinv(mrest[m(b)].q), Am);
    armConform[b] = qmul(Bs, qinv(Bm));
  }
  const PELVIS_REST = srest[n('pelvis')].p.slice();
  const HIPS_REST = mrest[m('hips')].p.slice();
  const targetRestQ = {}; for (const b of BONE_ORDER) targetRestQ[b] = mrest[m(b)].q;
  return { s, sourceLeg, masterLeg, armConform, ARM_SRC, PELVIS_REST, HIPS_REST, targetRestQ, n, m, srest, mrest };
}
function retargetPose(master, src, skelPose, ctx, timeU, totalU, horizDriftXZ) {
  // world bone quats for the 20 master bones (root static)
  const wq = { root: ctx.targetRestQ.root };
  const deltaOf = (sname) => qmul(skelPose.wq[src.byName[sname]], qinv(src.rest[src.byName[sname]].q));
  const map = {
    hips: 'pelvis', spine_01: 'spine_01', spine_02: 'spine_03', neck: 'neck_01', head: 'Head',
    clavicle_l: 'clavicle_l', clavicle_r: 'clavicle_r',
    thigh_l: 'thigh_l', thigh_r: 'thigh_r', shin_l: 'calf_l', shin_r: 'calf_r', foot_l: 'foot_l', foot_r: 'foot_r',
  };
  for (const [tb, sb] of Object.entries(map)) wq[tb] = qnorm(qmul(deltaOf(sb), ctx.targetRestQ[tb]));
  for (const b of Object.keys(ctx.ARM_SRC)) {
    // anatomical pose copy from the source T-pose frame to the arms-down target frame
    wq[b] = qnorm(qmul(qmul(skelPose.wq[src.byName[ctx.ARM_SRC[b]]], ctx.armConform[b]), ctx.targetRestQ[b]));
  }
  // hips position: source pelvis delta scaled by leg ratio, horizontal linear drift removed, anchored at master hips rest
  const ps = skelPose.wp[src.byName.pelvis];
  const d = [ps[0] - ctx.PELVIS_REST[0], ps[1] - ctx.PELVIS_REST[1], ps[2] - ctx.PELVIS_REST[2]];
  const dx = d[0] - timeU * horizDriftXZ[0], dz = d[2] - timeU * horizDriftXZ[1], dy = d[1];
  const hipsW = [
    ctx.HIPS_REST[0] + ctx.s * dx,
    ctx.HIPS_REST[1] + ctx.s * dy,
    ctx.HIPS_REST[2] + ctx.s * dz,
  ];
  // local rotations = parentWorld^-1 * world, with root at rest identity; hips local translation = world pos (root at origin)
  const localRot = { root: ctx.targetRestQ.root };
  for (const b of BONE_ORDER) {
    if (b === 'root') continue;
    const par = SKEL_PARENT[b];
    const parWQ = par === 'root' ? ctx.targetRestQ.root : wq[par];
    localRot[b] = qnorm(qmul(qinv(parWQ), wq[b]));
  }
  // target hips local translation (root node at origin, root rest translation 0)
  const hipsLocalT = [hipsW[0] - 0, hipsW[1], hipsW[2]];
  return { localRot, hipsLocalT, worldQ: wq, worldHips: hipsW };
}

// bake one clip from UAL source
function measureNaturalSpeed(master, poses, N) {
  // average backward z velocity of the foot-box corners that are in ground contact (lowest ~0)
  const footSegs = master.segs.filter(s => s.bone === 'foot_l' || s.bone === 'foot_r');
  const tracks = footSegs.map(() => Array.from({ length: 8 }, () => []));
  for (let i = 0; i < N; i++) {
    const fk = targetFK(master, poses[i].localRot, poses[i].hipsLocalT);
    footSegs.forEach((sg, si) => {
      const m = m4Mul(fk.wm[master.nodeOf[sg.bone]], sg.segLocal);
      for (let c = 0; c < 8; c++) {
        const v = sg.corners[c];
        tracks[si][c].push([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]);
      }
    });
  }
  const speeds = [];
  footSegs.forEach((sg, si) => {
    for (let c = 0; c < 8; c++) for (let i = 1; i < N; i++) {
      const a = tracks[si][c][i - 1], b = tracks[si][c][i];
      if (a[1] < 0.008 && b[1] < 0.008) { const v = -(b[2] - a[2]) * FPS; if (v > 0.1 && v < 12) speeds.push(v); }
    }
  });
  speeds.sort((a, b) => a - b);
  return speeds.length ? speeds[Math.floor(speeds.length / 2)] : 0;
}
function computeClipPoses(master, src, spec, ctx, intervals) {
  const clip = src.clips[spec.clip]; if (!clip) throw new Error('missing source clip ' + spec.clip);
  const t0 = spec.t0 ?? 0, t1 = spec.t1 ?? clip.dur;
  const N = intervals + 1;
  const frames = [];
  for (let i = 0; i < N; i++) {
    const u = i / intervals;
    const ts = t0 + (t1 - t0) * u;
    const sp = sampleSource(src, clip, ts);
    frames.push({ u, ts, sp });
  }
  // horizontal net drift across the window (source pelvis delta start->end) removed linearly
  const pStart = frames[0].sp.wp[src.byName.pelvis], pEnd = frames[N - 1].sp.wp[src.byName.pelvis];
  const driftXZ = [pEnd[0] - pStart[0], pEnd[2] - pStart[2]];
  const poses = frames.map(f => retargetPose(master, src, f.sp, ctx, f.u, N, driftXZ));
  // vertical placement: target lowest segment box y vs source mesh lowest y * leg scale
  const srcLow = frames.map(f => sourceLowestY(src, f.sp));
  const initLow = poses.map(p => targetLowestY(master, targetFK(master, p.localRot, p.hipsLocalT)));
  let adjust;
  if (spec.mode === 'ground') {
    adjust = initLow.map((y, i) => (spec.lockZero === false ? ctx.s * srcLow[i] : 0) - y);
  } else {
    const contact = [];
    for (let i = 0; i < N; i++) if (srcLow[i] < 0.02) contact.push(ctx.s * srcLow[i] - initLow[i]);
    let off;
    if (contact.length >= 2) { contact.sort((a, b) => a - b); off = contact[contact.length >> 1]; }
    else if (srcLow.length) { const all = srcLow.map((y, i) => ctx.s * y - initLow[i]).sort((a, b) => a - b); off = all[all.length >> 1]; }
    else off = 0;
    adjust = initLow.map(() => off);
  }
  poses.forEach((p, i) => { p.hipsLocalT[1] += adjust[i]; });
  // bake the game's floorClamp into the clip: lift hips for any frame whose lowest segment box is below 0
  const low1 = poses.map(p => targetLowestY(master, targetFK(master, p.localRot, p.hipsLocalT)));
  poses.forEach((p, i) => { if (low1[i] < 0) p.hipsLocalT[1] += -low1[i]; });
  return { poses, srcLow, N, clip };
}
function bakeClip(master, src, spec, ctx) {
  let intervals;
  if (spec.gait) {
    // first guess from the measured source ground speed; then calibrate once against the baked foot contact speed
    const t0 = spec.t0 ?? 0, t1 = spec.t1 ?? src.clips[spec.clip].dur;
    intervals = Math.max(2, Math.round((t1 - t0) * spec.gait.move * ctx.s / spec.gait.target * FPS));
    const p0 = computeClipPoses(master, src, spec, ctx, intervals);
    const v = measureNaturalSpeed(master, p0.poses, p0.N);
    if (v > 0.1) intervals = Math.max(2, Math.round(intervals * v / spec.gait.target));
  } else intervals = spec.intervals;
  let { poses, srcLow, N, clip } = computeClipPoses(master, src, spec, ctx, intervals);
  let naturalSpeed = spec.gait ? measureNaturalSpeed(master, poses, N) : 0;
  // keep quaternion sign continuity per bone across frames
  const keyRot = {}; for (const b of BONE_ORDER) keyRot[b] = [];
  for (let i = 0; i < N; i++) {
    for (const b of BONE_ORDER) {
      let q = poses[i].localRot[b];
      const prev = keyRot[b][i - 1];
      if (prev && q[0] * prev[0] + q[1] * prev[1] + q[2] * prev[2] + q[3] * prev[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      keyRot[b].push(q);
    }
  }
  // seamless loops: first and last frames identical
  if (spec.loop) {
    for (const b of BONE_ORDER) keyRot[b][N - 1] = keyRot[b][0].slice();
    poses[N - 1].hipsLocalT = poses[0].hipsLocalT.slice();
  }
  const duration = intervals / FPS;
  const finalLow = poses.map((p) => targetLowestY(master, targetFK(master, p.localRot, p.hipsLocalT)));
  return { name: spec.name, duration, intervals, loop: !!spec.loop, keyRot, hipsTrans: poses.map(p => p.hipsLocalT),
    stats: { srcLowMin: Math.min(...srcLow), srcLowMax: Math.max(...srcLow), lowMin: Math.min(...finalLow), lowMax: Math.max(...finalLow),
      hipsYMin: Math.min(...poses.map(p => p.hipsLocalT[1])), hipsYMax: Math.max(...poses.map(p => p.hipsLocalT[1])),
      naturalSpeed, samples: 0 } };
}

function mirrorClip(clip, master) {
  const mx = q => [q[0], -q[1], -q[2], q[3]];
  const swap = n => n.endsWith('_l') ? n.slice(0, -2) + '_r' : n.endsWith('_r') ? n.slice(0, -2) + '_l' : n;
  const out = { ...clip, keyRot: {}, hipsTrans: clip.hipsTrans.map(t => [-t[0], t[1], t[2]]) };
  for (const b of BONE_ORDER) {
    if (b === 'root') { out.keyRot[b] = clip.keyRot[b].map(q => q.slice()); continue; }
    out.keyRot[b] = clip.keyRot[swap(b)].map(mx);
  }
  return out;
}

// ---------- build GLB ----------
function buildGlb(outFile, master, bakedClips, reportLines) {
  const srcJson = master.json, srcBin = master.bin;
  const keptAnims = (srcJson.animations || []).filter(a => !REPLACED.includes(a.name));
  const keptNames = keptAnims.map(a => a.name);
  for (const r of RETAINED) if (!keptNames.includes(r)) throw new Error('retained clip missing from master: ' + r);
  // accessors kept: geometry/skin references + kept animation samplers
  const nonAnimAcc = new Set();
  const addAcc = ref => { if (ref !== undefined) nonAnimAcc.add(ref); };
  const addAttrs = obj => { if (obj) for (const v of Object.values(obj)) addAcc(v); };
  for (const m of srcJson.meshes || []) for (const p of m.primitives || []) { addAttrs(p.attributes); addAcc(p.indices); for (const t of p.targets || []) addAttrs(t); }
  for (const s of srcJson.skins || []) addAcc(s.inverseBindMatrices);
  const keptAcc = new Set(nonAnimAcc);
  for (const a of keptAnims) for (const s of a.samplers) { keptAcc.add(s.input); keptAcc.add(s.output); }
  // copy kept bufferViews and build accessor/bufferView remaps
  const accMap = new Map(), bvMap = new Map();
  const newBinParts = []; let binLen = 0;
  const align4 = () => { const pad = (4 - (binLen % 4)) % 4; if (pad) { newBinParts.push(Buffer.alloc(pad)); binLen += pad; } };
  const newBufferViews = [], newAccessors = [];
  const usedOldBVs = new Set();
  for (const ai of keptAcc) { const a = srcJson.accessors[ai]; if (a.bufferView !== undefined) usedOldBVs.add(a.bufferView); }
  for (const bvi of [...usedOldBVs].sort((a, b) => a - b)) {
    const bv = srcJson.bufferViews[bvi]; align4();
    const bytes = srcBin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const nb = { ...bv, byteOffset: binLen }; delete nb.extensions; // keep byteStride/target/name if present
    newBufferViews.push(nb); bvMap.set(bvi, newBufferViews.length - 1);
    newBinParts.push(bytes); binLen += bytes.length;
  }
  for (const ai of [...keptAcc].sort((a, b) => a - b)) {
    const a = srcJson.accessors[ai], na = { ...a };
    if (a.bufferView !== undefined) na.bufferView = bvMap.get(a.bufferView);
    newAccessors.push(na); accMap.set(ai, newAccessors.length - 1);
  }
  // remap references in meshes, skins and kept animations
  const remapAttrs = obj => { if (!obj) return obj; const o = {}; for (const [k, v] of Object.entries(obj)) o[k] = accMap.get(v); return o; };
  const newJson = JSON.parse(JSON.stringify(srcJson));
  for (const m of newJson.meshes || []) for (const p of m.primitives || []) {
    p.attributes = remapAttrs(p.attributes); if (p.indices !== undefined) p.indices = accMap.get(p.indices);
    if (p.targets) p.targets = p.targets.map(remapAttrs);
  }
  for (const s of newJson.skins || []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = accMap.get(s.inverseBindMatrices);
  const remapAnim = a => ({
    name: a.name,
    channels: a.channels.map(c => ({ sampler: c.sampler, target: { ...c.target } })),
    samplers: a.samplers.map(s => { const o = { ...s }; o.input = accMap.get(s.input); o.output = accMap.get(s.output); return o; }),
  });
  const keptAnimOut = Object.fromEntries(keptAnims.map(a => [a.name, remapAnim(a)]));

  // helpers to append new buffer data / accessors
  const appendView = (bytes, target) => {
    align4(); const bv = { buffer: 0, byteOffset: binLen, byteLength: bytes.length };
    if (target) bv.target = target;
    newBufferViews.push(bv); newBinParts.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)); binLen += bytes.length;
    return newBufferViews.length - 1;
  };
  const appendAcc = (arr, type, comps, withMinMax) => {
    const bytes = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const bvIndex = appendView(bytes);
    const acc = { bufferView: bvIndex, byteOffset: 0, componentType: 5126, count: arr.length / comps, type };
    if (withMinMax) {
      const mn = new Array(comps).fill(Infinity), mx = new Array(comps).fill(-Infinity);
      for (let i = 0; i < arr.length; i += comps) for (let c = 0; c < comps; c++) { mn[c] = Math.min(mn[c], arr[i + c]); mx[c] = Math.max(mx[c], arr[i + c]); }
      acc.min = mn; acc.max = mx;
    }
    newAccessors.push(acc); return newAccessors.length - 1;
  };
  // constant-output dedup cache (full-length arrays: glTF LINEAR requires output count == input count)
  const constCache = new Map();
  const constAcc = (vals, type, comps, count) => {
    const key = count + ':' + type + ':' + vals.map(v => v.toFixed(7)).join(',');
    if (constCache.has(key)) return constCache.get(key);
    const arr = new Float32Array(count * comps);
    for (let i = 0; i < count; i++) for (let c = 0; c < comps; c++) arr[i * comps + c] = vals[c];
    const idx = appendAcc(arr, type, comps, false); constCache.set(key, idx); return idx;
  };
  const makeAnim = clip => {
    const N = clip.intervals + 1;
    const times = new Float32Array(N); for (let i = 0; i < N; i++) times[i] = i / FPS;
    const inputAcc = appendAcc(times, 'SCALAR', 1, true);
    const channels = [], samplers = [];
    const addChannel = (bone, path, arr, comps, type) => {
      // dedup constants
      let outAcc;
      let constant = true; for (let i = comps; i < arr.length && constant; i++) if (Math.abs(arr[i] - arr[i % comps]) > 1e-7) constant = false;
      if (constant) outAcc = constAcc(Array.from(arr.slice(0, comps)), type, comps, N);
      else {
        if (type === 'VEC4') {
          const q = new Float32Array(arr.length);
          for (let i = 0; i < N; i++) { const x = arr[i * 4], y = arr[i * 4 + 1], z = arr[i * 4 + 2], w = arr[i * 4 + 3], l = Math.hypot(x, y, z, w) || 1; q[i * 4] = x / l; q[i * 4 + 1] = y / l; q[i * 4 + 2] = z / l; q[i * 4 + 3] = w / l; }
          outAcc = appendAcc(q, 'VEC4', 4, false);
        } else outAcc = appendAcc(arr, type, comps, false);
      }
      const sampler = samplers.length; samplers.push({ input: inputAcc, interpolation: 'LINEAR', output: outAcc });
      channels.push({ sampler, target: { node: master.nodeOf[bone], path } });
    };
    for (const b of BONE_ORDER) {
      const node = master.nodes[master.nodeOf[b]];
      // translation
      if (b === 'hips') {
        const tr = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const t = clip.hipsTrans[i]; tr[i * 3] = t[0]; tr[i * 3 + 1] = t[1]; tr[i * 3 + 2] = t[2]; }
        addChannel(b, 'translation', tr, 3, 'VEC3');
      } else addChannel(b, 'translation', new Float32Array(node.t), 3, 'VEC3');
      // rotation
      const rot = new Float32Array(N * 4); for (let i = 0; i < N; i++) { const q = clip.keyRot[b][i]; rot[i * 4] = q[0]; rot[i * 4 + 1] = q[1]; rot[i * 4 + 2] = q[2]; rot[i * 4 + 3] = q[3]; }
      addChannel(b, 'rotation', rot, 4, 'VEC4');
      // scale
      addChannel(b, 'scale', new Float32Array([1, 1, 1]), 3, 'VEC3');
    }
    return { name: clip.name, channels, samplers };
  };
  const newAnims = {};
  for (const clip of bakedClips) newAnims[clip.name] = makeAnim(clip);
  // assemble animations in original master order
  const animOut = [];
  const origOrder = (srcJson.animations || []).map(a => a.name);
  for (const name of origOrder) {
    if (REPLACED.includes(name)) animOut.push(newAnims[name]);
    else animOut.push(keptAnimOut[name]);
  }
  if (animOut.some(a => !a)) throw new Error('animation order mismatch');
  newJson.animations = animOut;
  newJson.bufferViews = newBufferViews; newJson.accessors = newAccessors;
  const bin = Buffer.concat(newBinParts);
  writeGlb(outFile, newJson, bin);
  return { json: newJson, bin };
}

// ---------- main ----------
function main() {
  const master = loadMaster(OUT);
  const src1 = loadSource(UAL1), src2 = loadSource(UAL2); const srcs = { ual1: src1, ual2: src2 };
  const ctxs = { ual1: buildRetargetContext(master, src1), ual2: buildRetargetContext(master, src2) };
  if (REPORT) console.log(`leg scale ${ctxs.ual1.s.toFixed(4)} (source leg ${ctxs.ual1.sourceLeg.toFixed(3)} -> master ${ctxs.ual1.masterLeg.toFixed(3)})`);
  const baked = new Map();
  for (const spec of SPECS) {
    if (spec.mirrorOf) {
      const base = baked.get(spec.mirrorOf); const clip = mirrorClip(base, master);
      clip.name = spec.name; baked.set(spec.name, clip);
      if (REPORT) console.log(`${spec.name.padEnd(13)} mirror of ${spec.mirrorOf}  dur ${clip.duration.toFixed(3)}s`);
      continue;
    }
    const src = srcs[spec.src], ctx = ctxs[spec.src];
    const clip = bakeClip(master, src, spec, ctx);
    baked.set(spec.name, clip);
    if (REPORT) {
      const st = clip.stats;
      console.log(`${spec.name.padEnd(13)} <- ${spec.clip.padEnd(18)} dur ${clip.duration.toFixed(3)}s f=${clip.intervals + 1} loop=${clip.loop ? 'Y' : 'N'}  srcLow ${st.srcLowMin.toFixed(3)}..${st.srcLowMax.toFixed(3)}  targetLow ${st.lowMin.toFixed(3)}..${st.lowMax.toFixed(3)}  hipsY ${st.hipsYMin.toFixed(2)}..${st.hipsYMax.toFixed(2)}  v~${st.naturalSpeed.toFixed(2)} (${st.samples})`);
    }
  }
  const out = buildGlb(OUT, master, REPLACED.map(n => baked.get(n)), []);
  const st = fs.statSync(OUT);
  if (REPORT) console.log(`wrote ${path.relative(ROOT, OUT)}  ${(st.size / 1024).toFixed(0)} KB  animations=${out.json.animations.length} accessors=${out.json.accessors.length}`);
}
main();
