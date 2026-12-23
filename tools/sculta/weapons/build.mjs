// Builds the weapons: node tools/sculta/weapons/build.mjs [name...]. Sculta writes the geometry; this adds what it cannot
// express, without touching a triangle: every socket of the character rig with its exact turn (from rig_manifest.json, which the
// clips and arms were made for), the empty nodes of the `#:` lines (`name@group` hangs in a
// group and moves with it), and contact shade as COLOR_0. `#= ar_rust` borrows the rifle's sockets, `#= none` is a part that goes on a gun. It then measures the
// result and writes client/public/assets/weapons/manifest.json from the GLBs. Fails when a sight line is blocked.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../../..'), dist = join(root, 'client/public/assets/weapons');
const rig = JSON.parse(readFileSync(join(root, 'client/public/assets/characters/rig_manifest.json'))).weapons;
const all = readdirSync(here).filter(f => f.endsWith('.sculta') && !f.startsWith('_')).map(f => f.slice(0, -7)), names = process.argv.length > 2 ? process.argv.slice(2) : all;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mm = v => v.map(x => Math.round(x * 1e4) / 1e4 + 0);

function open(file) {
  const b = readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = Buffer.from(b.subarray(28 + n));
  return { j, bin };
}
function save(file, j, bin) {
  j.buffers[0].byteLength = bin.length; let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc(-t.length & 3, 32)]); bin = Buffer.concat([bin, Buffer.alloc(-bin.length & 3)]);
  const h = Buffer.alloc(20), c = Buffer.alloc(8); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + bin.length, 8); h.writeUInt32LE(t.length, 12); h.writeUInt32LE(0x4e4f534a, 16); c.writeUInt32LE(bin.length, 0); c.writeUInt32LE(0x004e4942, 4);
  writeFileSync(file, Buffer.concat([h, t, c, bin]));
}
const read = ({ j, bin }, i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType], w = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type]; if (v.byteStride && v.byteStride !== w * T.BYTES_PER_ELEMENT) throw new Error('interleaved GLB'); const o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return new T(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + a.count * w * T.BYTES_PER_ELEMENT)); };

/** Every primitive in the space of the weapon. Sculta's groups only ever move, they never turn. */
function prims(g) {
  const out = [], walk = (i, at) => { const n = g.j.nodes[i]; if (n.rotation || n.scale || n.matrix) throw new Error(`${n.name} is turned`); at = at.map((v, k) => v + (n.translation?.[k] ?? 0)); if (n.mesh !== undefined) for (const p of g.j.meshes[n.mesh].primitives) { const P = read(g, p.attributes.POSITION).map((v, k) => v + at[k % 3]); out.push({ p, name: n.name, P, N: read(g, p.attributes.NORMAL), I: p.indices === undefined ? Uint32Array.from({ length: P.length / 3 }, (_, k) => k) : read(g, p.indices) }); } for (const c of n.children ?? []) walk(c, at); };
  for (const r of g.j.scenes[0].nodes) walk(r, [0, 0, 0]); return out;
}
/** Distance along a ray to the first triangle, or `max`. Triangles sit in a uniform grid; both faces stop it. */
function tracer(list) {
  const tri = []; for (const { P, I, name } of list) for (let i = 0; i < I.length; i += 3) { const v = [0, 1, 2].map(k => [...P.subarray(I[i + k] * 3, I[i + k] * 3 + 3)]); tri.push({ a: v[0], e: sub(v[1], v[0]), f: sub(v[2], v[0]), lo: [0, 1, 2].map(k => Math.min(v[0][k], v[1][k], v[2][k])), hi: [0, 1, 2].map(k => Math.max(v[0][k], v[1][k], v[2][k])), name }); }
  const S = 0.012, cells = new Map(), key = (x, y, z) => (x + 200) * 160000 + (y + 200) * 400 + z + 200; for (const t of tri) { const a = t.lo.map(v => Math.floor(v / S)), b = t.hi.map(v => Math.floor(v / S)); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) { const k = key(x, y, z); (cells.get(k) ?? cells.set(k, []).get(k)).push(t); } }
  return (o, d, max) => {
    let best = max, who = null, last = -1; for (let s = 0; s <= max + S; s += S * 0.4) { const k = key(...o.map((v, i) => Math.floor((v + d[i] * Math.min(s, max)) / S))); if (k === last) continue; last = k; for (const t of cells.get(k) ?? []) { const p = cross(d, t.f), det = dot(t.e, p); if (Math.abs(det) < 1e-14) continue; const q = sub(o, t.a), u = dot(q, p) / det; if (u < 0 || u > 1) continue; const r = cross(q, t.e), v = dot(d, r) / det; if (v < 0 || u + v > 1) continue; const h = dot(t.f, r) / det; if (h > 1e-6 && h < best) { best = h; who = t.name; } } if (best < s - S) break; }
    return { d: best, who };
  };
}

/** Dirt and shade gather where a surface looks at another one within 3 cm. One grey byte per vertex, 255 = open. */
function shade(g) {
  const list = prims(g), hit = tracer(list), N = 40, REACH = 0.03, dirs = Array.from({ length: N }, (_, i) => { const y = 1 - (i + 0.5) / N * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; }), seen = new Map(); let bin = g.bin;
  for (const { p, P, N: nor } of list) {
    const n = P.length / 3, c = Buffer.alloc(n * 4, 255);
    for (let i = 0; i < n; i++) {
      const at = [...P.subarray(i * 3, i * 3 + 3)], m = [...nor.subarray(i * 3, i * 3 + 3)], id = [...at, ...m].map(v => v.toFixed(4)).join(); let v = seen.get(id);
      if (v === undefined) { const o = at.map((x, k) => x + m[k] * 4e-4); let sum = 0, all = 0; for (const d of dirs) { const w = dot(d, m); if (w <= 0.05) continue; all += w; sum += w * Math.min(1, hit(o, d, REACH).d / REACH) ** 0.7; } seen.set(id, v = Math.round(255 * sum / all)); }
      c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = v;
    }
    bin = Buffer.concat([bin, Buffer.alloc(-bin.length & 3)]); g.j.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: c.length }); g.j.accessors.push({ bufferView: g.j.bufferViews.length - 1, componentType: 5121, normalized: true, count: n, type: 'VEC4' }); p.attributes.COLOR_0 = g.j.accessors.length - 1; bin = Buffer.concat([bin, c]);
  }
  g.bin = bin;
}

function build(name) {
  const src = join(here, `${name}.sculta`), out = join(dist, `${name}.glb`), text = readFileSync(src, 'utf8');
  execFileSync(process.execPath, [join(root, 'client/node_modules/sculta-3d/bin/sculta.mjs'), 'eval', '--strict', '--scene', '--size', '1200', '--out', out, '--render', join(here, `${name}.png`), src], { stdio: ['ignore', 'ignore', 'inherit'] });
  const g = open(out), { j } = g, find = n => j.nodes.find(o => o.name === n), top = j.scenes[0].nodes; shade(g);
  const put = (key, p, q, into) => { const base = into ? find(into)?.translation ?? [0, 0, 0] : [0, 0, 0], at = sub(p, base); let o = find(key); if (!o) { j.nodes.push(o = { name: key }); if (into) (find(into).children ??= []).push(j.nodes.length - 1); else top.push(j.nodes.length - 1); } else if (o.translation?.some((v, k) => Math.abs(v - at[k]) > 1e-4) ?? at.some(v => Math.abs(v) > 1e-4)) throw new Error(`${name}: group ${key} hinges at ${o.translation}, the rig wants ${p}`); o.translation = at; if (q && Math.abs(q[3]) < 0.99999) { if (o.children) throw new Error(`${key} is turned and has parts`); o.rotation = q; } };
  const like = text.match(/^#= (\w+)/m)?.[1] ?? name, base = like === 'none' ? {} : rig[like].sockets, sockets = Object.keys(base), own = new Map([...text.matchAll(/^#: (\w+)(?:@(\w+))? (.+)$/gm)].map(m => [m[1], { p: m[3].trim().split(/\s+/).map(Number), into: m[2] }]));
  for (const k of sockets) put(k, own.get(k)?.p ?? base[k].pos, base[k].quat_xyzw, own.get(k)?.into);
  const extra = [...own.keys()].filter(k => !sockets.includes(k)); for (const k of extra) put(k, own.get(k).p, undefined, own.get(k).into);
  j.nodes.push({ name, children: [...top] }); j.scenes[0].nodes = [j.nodes.length - 1]; save(out, j, g.bin);
  return { sockets, extra };
}

/** What the manifest says comes from the file on disk. */
function measure(name, { sockets, extra }) {
  const g = open(join(dist, `${name}.glb`)), list = prims({ ...g, j: { ...g.j, nodes: g.j.nodes.map(n => n.mesh === undefined ? { ...n, rotation: undefined } : n) } }), node = k => g.j.nodes.find(n => n.name === k), where = n => { const i = g.j.nodes.indexOf(n), up = g.j.nodes.find(o => o.children?.includes(i)), at = n.translation ?? [0, 0, 0]; return up ? where(up).map((v, k) => v + at[k]) : at; }, lo = [9, 9, 9], hi = [-9, -9, -9]; let tris = 0;
  for (const { P, I } of list) { tris += I.length / 3; P.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); }
  const at = ks => Object.fromEntries(ks.map(k => { const n = node(k); return [k, { pos: mm(where(n)), quat_xyzw: n.rotation ?? [0, 0, 0, 1] }]; })), mounts = extra.filter(k => k.endsWith('Mount')), sights = extra.filter(k => k.startsWith('sight'));
  if (sockets.includes('flashlightMount')) mounts.push('flashlightMount');
  const row = { file: `weapons/${name}.glb`, tris, size: mm(sub(hi, lo)), top: mm([hi[1]])[0], sockets: at(sockets), mounts: at(mounts) };
  if (sights.length) {
    row.sights = at(sights); const a = node('sightRear').translation, b = node('sightFront').translation, d = sub(b, a), len = Math.hypot(...d); if (Math.abs(d[0]) > 1e-4 || Math.abs(d[1]) > 1e-4) throw new Error(`${name}: the sight line is not parallel to the barrel`);
    // From an eye 0.25 m behind the rear sight to the tip of the post, and past it: 1.2 mm to each side and above it stays open.
    const hit = tracer(list), eye = [a[0], a[1], a[2] - 0.25]; for (const [x, y] of [[0, 0.0004], [0.0012, 0.0012], [-0.0012, 0.0012], [0, 0.002]]) { const o = [eye[0] + x, eye[1] + y, eye[2]], r = hit(o, [0, 0, 1], 1.4); if (r.who) throw new Error(`${name}: ${r.who} blocks the sight line ${(r.d - 0.25).toFixed(3)} m ahead of the rear sight`); }
    const tip = hit([a[0], a[1] - 0.001, eye[2]], [0, 0, 1], 1.4); row.sightLine = { length: mm([len])[0], overBore: mm([a[1] - (node('muzzleMount').translation[1])])[0], firstSeen: tip.who };
  }
  return row;
}

const file = join(dist, 'manifest.json'), old = existsSync(file) ? JSON.parse(readFileSync(file)).weapons : {}, weapons = {};
for (const n of all) if (names.includes(n)) { weapons[n] = measure(n, build(n)); console.log(n, weapons[n].tris, 'tris', weapons[n].size.join(' x '), JSON.stringify(weapons[n].sightLine ?? '')); } else if (old[n]) weapons[n] = old[n];
writeFileSync(file, JSON.stringify({ units: 'metres', up: '+Y', forward: '+Z', weapons }, null, 1).replace(/\[[^\][{}]*\]/g, a => a.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']')).replace(/\{\s*("pos": .*),\s*("quat_xyzw": .*)\s*\}/g, '{ $1, $2 }') + '\n');
