// Branch cards and undergrowth of the woods, painted once into one 2048 x 1024 px atlas. No file to load and no scan to wait for:
// every conifer crown, dead limb, horizontal bough and fern frond is drawn here from the same seed, so all players and
// every map see the same forest. Alpha-tested, so it takes no blending and writes depth like a solid.
import * as THREE from 'three';

export type CardName = 'firDense' | 'firRagged' | 'pineFull' | 'pineSparse' | 'highDense' | 'deadFull' | 'deadSparse' | 'fan' | 'fanSparse' | 'fernA' | 'fernB' | 'sapling' | 'twig' | 'firSpire' | 'pineWide' | 'halfDead' | 'silFir' | 'silPine' | 'silGiant' | 'silDead' | 'silYoung' | 'hanging' | 'youngTop' | 'giantRoof';
/** Column and row (from the top) in the 4 by 4 atlas. */
export const CELL: Record<CardName, readonly [number, number]> = {
  firDense: [0, 0], firRagged: [1, 0], pineFull: [2, 0], pineSparse: [3, 0],
  highDense: [4, 0], deadFull: [5, 0], deadSparse: [6, 0], fan: [7, 0],
  fanSparse: [0, 1], fernA: [1, 1], fernB: [2, 1], sapling: [3, 1],
  twig: [4, 1], firSpire: [5, 1], pineWide: [6, 1], halfDead: [7, 1],
  silFir: [0, 2], silPine: [1, 2], silGiant: [2, 2], silDead: [3, 2],
  silYoung: [4, 2], hanging: [5, 2], youngTop: [6, 2], giantRoof: [7, 2],
};
const COLS = 8, ROWS = 4, PX = 256;
/** u0, v0, u1, v1 of a cell, pulled in a hair so mip levels never bleed in from its neighbour. */
export function cellUv(name: CardName): [number, number, number, number] {
  const [cx, cy] = CELL[name], e = 0.0012;
  return [cx / COLS + e, 1 - (cy + 1) / ROWS + e, (cx + 1) / COLS - e, 1 - cy / ROWS - e];
}

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type Palette = { base: string; mid: string; light: string; wood: string };
const FIR: Palette = { base: 'rgb(22,33,30)', mid: 'rgb(31,45,39)', light: 'rgb(46,62,53)', wood: 'rgb(30,25,21)' };
const PINE: Palette = { base: 'rgb(26,34,29)', mid: 'rgb(39,49,40)', light: 'rgb(56,67,54)', wood: 'rgb(38,29,24)' };
const FERN: Palette = { base: 'rgb(30,47,30)', mid: 'rgb(44,65,39)', light: 'rgb(66,88,52)', wood: 'rgb(42,46,28)' };
const DEAD: Palette = { base: 'rgb(54,48,43)', mid: 'rgb(72,64,56)', light: 'rgb(92,84,74)', wood: 'rgb(58,50,44)' };
const SIL: Palette = { base: 'rgb(21,29,26)', mid: 'rgb(25,34,31)', light: 'rgb(30,40,36)', wood: 'rgb(26,22,20)' };

/** One feathery bough from (x0, y0) to (x1, y1), a ragged needle silhouette around a thin stem. */
function bough(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, hw: number, bend: number, r: () => number, pal: Palette) {
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5 + bend;
  const at = (t: number): [number, number] => { const u = 1 - t; return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]; };
  const N = 11, up: [number, number][] = [], dn: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N, [px, py] = at(s), [qx, qy] = at(Math.min(1, s + 0.03)), [rx, ry] = at(Math.max(0, s - 0.03));
    const tx = qx - rx, ty = qy - ry, l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l;
    const shape = (0.22 + 0.78 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.08 + 0.06)), 0.7)) * (1 - 0.62 * s);
    const w = hw * shape * (0.72 + 0.56 * r());
    up.push([px + nx * w, py + ny * w]); dn.push([px - nx * w, py - ny * w]);
  }
  ctx.beginPath(); ctx.moveTo(up[0][0], up[0][1]); for (let i = 1; i <= N; i++) ctx.lineTo(up[i][0], up[i][1]); for (let i = N; i >= 0; i--) ctx.lineTo(dn[i][0], dn[i][1]); ctx.closePath(); ctx.fillStyle = pal.base; ctx.fill();
  // Needle sprays: short strokes off both edges and across the middle, a little lighter, so the edge is not a smooth cut.
  ctx.lineCap = 'round';
  for (let i = 1; i < N; i++) {
    const s = i / N, [px, py] = at(s), [qx, qy] = at(Math.min(1, s + 0.03)), tx = qx - px, ty = qy - py, l = Math.hypot(tx, ty) || 1, tx0 = tx / l, ty0 = ty / l, nx = -ty0, ny = tx0;
    for (const side of [1, -1]) {
      const w = hw * (0.3 + 0.7 * (1 - s)) * (0.6 + 0.6 * r());
      for (let k = 0; k < 2; k++) {
        const ox = px + side * nx * w * 0.55, oy = py + side * ny * w * 0.55, a = (0.35 + 0.5 * r()) * side, dx = nx * side * Math.cos(a) + tx0 * Math.sin(a) * (0.5 + r()), dy = ny * side * Math.cos(a) + ty0 * Math.sin(a) * (0.5 + r()), len = 6 + 12 * r() * (1 - 0.4 * s);
        ctx.strokeStyle = r() < 0.4 ? pal.light : pal.mid; ctx.lineWidth = 1.4 + 1.6 * r();
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + dx * len, oy + dy * len); ctx.stroke();
      }
    }
  }
  ctx.strokeStyle = pal.wood; ctx.lineWidth = Math.max(1.2, hw * 0.11); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke();
}

/** A whole conifer crown seen from the side: a tapering stem and tiers of drooping boughs, with gaps where they tore. */
function conifer(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, o: { maxL: number; tiers: number; droop: number; taper: number; ragged: number; gap: number; hw: number; topY?: number; bottomY?: number; pal: Palette; lean: number; up?: number; bias?: number }) {
  const r = rng(seed), topY = o.topY ?? 12, bottom = o.bottomY ?? 222;
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy);
  const sx = (t: number) => 128 + o.lean * (1 - t) * 0.5;
  // Tapered stem.
  const w0 = 5.5, w1 = 1.2;
  ctx.beginPath(); ctx.moveTo(sx(0) - w0 * 0.5, bottom); ctx.lineTo(sx(0) + w0 * 0.5, bottom); ctx.lineTo(sx(1) + w1 * 0.5, topY); ctx.lineTo(sx(1) - w1 * 0.5, topY); ctx.closePath(); ctx.fillStyle = o.pal.wood; ctx.fill();
  const tiers = o.tiers;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = bottom - 6 - t * (bottom - topY - 14), x = sx(1 - t);
    // The lowest tiers are much shorter: the crown hangs down in a few long ragged boughs instead of ending on a flat shelf.
    const bt = Math.min(1, Math.max(0, t / 0.26)), env = o.maxL * Math.pow(1 - t, o.taper) * (0.86 + 0.26 * r()) * (0.34 + 0.66 * bt * bt * (3 - 2 * bt));
    for (const side of [-1, 1]) {
      if (o.bias && side !== o.bias) {
        // The dead side: only a crooked bare arm or two, grey against the needles.
        if (r() < 0.34 && t > 0.1) { const L = env * (0.4 + 0.35 * r()); ctx.strokeStyle = o.pal.wood; ctx.lineWidth = 2.2 + 1.6 * (1 - t); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * L * 0.55, y - L * 0.12); ctx.lineTo(x + side * L, y + L * 0.06 + (r() - 0.5) * 10); ctx.stroke(); }
        continue;
      }
      if (t > 0.08 && r() < o.gap * (0.6 + 0.8 * o.ragged)) continue;
      const L = env * (0.74 + 0.36 * r()) * (side < 0 ? 0.94 : 1) * (1 - o.ragged * 0.35 * r());
      if (L < 6) continue;
      const y0 = y + (r() - 0.5) * 7, y1 = y0 + o.droop * (L / o.maxL) * (0.55 + 0.7 * r()) - (o.up ?? 0) * L * r();
      bough(ctx, x + side * 1.5, y0, x + side * L, y1, o.hw * L + 4, side * o.droop * 0.22 * (L / o.maxL) + (r() - 0.5) * 6, r, o.pal);
    }
    // A shorter spray between the main boughs fills the middle without closing the silhouette.
    if (i < tiers - 1 && r() < 0.85) {
      const t2 = t + 0.5 / (tiers - 1), y2 = bottom - 6 - t2 * (bottom - topY - 14), x2 = sx(1 - t2), env2 = o.maxL * Math.pow(1 - t2, o.taper);
      const side = r() < 0.5 ? -1 : 1, L = env2 * (0.4 + 0.4 * r());
      if (L > 8) bough(ctx, x2, y2, x2 + side * L, y2 + o.droop * 0.5 * (L / o.maxL), o.hw * L * 0.9 + 3, 0, r, o.pal);
    }
  }
  // The spire: a few upright needle strokes at the tip.
  ctx.strokeStyle = o.pal.mid; ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) { const a = (r() - 0.5) * 1.6, len = 10 + r() * 12; ctx.lineWidth = 1.6 + r() * 1.5; ctx.beginPath(); ctx.moveTo(sx(1), topY + 10); ctx.lineTo(sx(1) + Math.sin(a) * len, topY + 10 - Math.cos(a) * len); ctx.stroke(); }
  ctx.restore();
}

/** A whorl of boughs seen from above or below: the horizontal skirt that gives the crown volume. */
function fan(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, count: number, pal: Palette, maxL = 100) {
  const r = rng(seed);
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy);
  for (let ring = 0; ring < 2; ring++) {
    const n = ring ? count : Math.ceil(count * 0.6), a0 = r() * 6.283, len = ring ? maxL : maxL * 0.56;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * 6.283 + (r() - 0.5) * 0.35, L = len * (0.78 + 0.34 * r());
      bough(ctx, 128 + Math.cos(a) * 4, 128 + Math.sin(a) * 4, 128 + Math.cos(a) * L, 128 + Math.sin(a) * L, 15 + 6 * r(), (r() - 0.5) * 14, r, pal);
    }
  }
  ctx.restore();
}

/** A bare tree top: crooked limbs and forks, no needles, for dead snags. */
function deadBranches(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, o: { limbs: number; reach: number; topY?: number; pal: Palette; lean: number }) {
  const r = rng(seed), topY = o.topY ?? 14;
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.lineCap = 'round';
  const tipX = 128 + o.lean;
  ctx.strokeStyle = o.pal.wood; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(128, 254); ctx.quadraticCurveTo(128 + o.lean * 0.2, 120, tipX, topY + 22); ctx.stroke();
  const limb = (x: number, y: number, ang: number, len: number, wdt: number, depth: number) => {
    const x1 = x + Math.cos(ang) * len, y1 = y - Math.sin(ang) * len, cx = x + Math.cos(ang + 0.25) * len * 0.55, cy = y - Math.sin(ang + 0.25) * len * 0.55;
    ctx.strokeStyle = depth > 1 ? o.pal.wood : o.pal.base; ctx.lineWidth = wdt; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke();
    if (depth < 2 && len > 20) { const n = 1 + Math.floor(r() * 2); for (let k = 0; k < n; k++) limb(x1 - Math.cos(ang) * len * (0.15 + 0.35 * r()), y1 + Math.sin(ang) * len * (0.15 + 0.35 * r()), ang + (r() - 0.5) * 1.5 + (r() < 0.5 ? 0.5 : -0.5), len * (0.42 + 0.25 * r()), Math.max(1, wdt * 0.55), depth + 1); }
  };
  for (let i = 0; i < o.limbs; i++) {
    const t = (i + 0.5 + (r() - 0.5) * 0.5) / o.limbs, y = 244 - t * (244 - topY - 30), side = i % 2 ? 1 : -1, len = (o.reach * (1 - 0.45 * t) + 12) * (0.7 + 0.45 * r());
    limb(128 + (tipX - 128) * (1 - t) * 0.4, y, Math.PI / 2 - side * (0.55 + 0.55 * r()), len, 4.2 - 1.8 * t, 0);
  }
  ctx.restore();
}

/** One fern frond filling a cell: a bowed rachis with pairs of narrow pinnae, longest below the middle. */
function fernFrond(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, pal: Palette, bow: number, width: number) {
  const r = rng(seed);
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.lineCap = 'round';
  const at = (t: number): [number, number] => [128 + bow * Math.sin(t * 2.4) * t, 254 - t * 242];
  ctx.strokeStyle = pal.wood; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(128, 254); for (let i = 1; i <= 12; i++) { const [x, y] = at(i / 12); ctx.lineTo(x, y); } ctx.stroke();
  const pairs = 23;
  for (let i = 0; i < pairs; i++) {
    const s = 0.06 + (i / (pairs - 1)) * 0.92, [px, py] = at(s), [qx, qy] = at(Math.min(1, s + 0.02)), tx = qx - px, ty = qy - py, l = Math.hypot(tx, ty) || 1, ux = tx / l, uy = ty / l, nx = -uy, ny = ux;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, s * 0.94 + 0.03)), 0.62) * (1 - 0.22 * s), len = width * env * (0.86 + 0.26 * r());
    if (len < 3) continue;
    for (const side of [1, -1]) {
      const sweep = 0.52, dx = nx * side * 0.86 + ux * sweep, dy = ny * side * 0.86 + uy * sweep - 0.18, dl = Math.hypot(dx, dy) || 1, ax = dx / dl, ay = dy / dl, ex = px + ax * len, ey = py + ay * len, hwid = Math.max(1.6, len * 0.115), mx = px + ax * len * 0.42, my = py + ay * len * 0.42;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(mx - ay * hwid, my + ax * hwid, ex, ey); ctx.quadraticCurveTo(mx + ay * hwid * 0.8, my - ax * hwid * 0.8, px, py); ctx.closePath();
      ctx.fillStyle = i % 3 === 0 ? pal.mid : pal.base; ctx.fill();
      ctx.strokeStyle = pal.light; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + (ex - px) * 0.82, py + (ey - py) * 0.82); ctx.stroke();
    }
  }
  ctx.restore();
}

/** Dry twigs of a winter bush. */
function twigs(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, pal: Palette) {
  const r = rng(seed);
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.lineCap = 'round';
  const stem = (x: number, y: number, ang: number, len: number, wdt: number, depth: number) => {
    const x1 = x + Math.cos(ang) * len, y1 = y - Math.sin(ang) * len; ctx.strokeStyle = depth ? pal.mid : pal.base; ctx.lineWidth = wdt; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(ang + 0.3) * len * 0.5, y - Math.sin(ang + 0.3) * len * 0.5, x1, y1); ctx.stroke();
    if (depth < 2) for (let k = 0; k < 2; k++) stem(x + (x1 - x) * (0.35 + 0.4 * k), y + (y1 - y) * (0.35 + 0.4 * k), ang + (k ? -1 : 1) * (0.35 + 0.45 * r()), len * (0.45 + 0.25 * r()), Math.max(1, wdt * 0.6), depth + 1);
  };
  for (let i = 0; i < 9; i++) stem(128 + (r() - 0.5) * 26, 254, Math.PI / 2 + (i - 4) * 0.24 + (r() - 0.5) * 0.2, 95 + r() * 82, 2.4 + r() * 1.4, 0);
  ctx.restore();
}

/** What fills a silhouette card so that the far tree is one dark shape and not a net of thin strokes: tiers of drooping boughs inside the outline, never its smooth edge. */
function body(ctx: CanvasRenderingContext2D, ox: number, oy: number, pts: [number, number][], fill: string, r: () => number) {
  const span = (y: number): [number, number] => {
    let lo = 999, hi = -999;
    for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; if ((y0 <= y) === (y1 <= y)) continue; const x = x0 + (x1 - x0) * (y - y0) / (y1 - y0); lo = Math.min(lo, x); hi = Math.max(hi, x); }
    return [lo, hi];
  };
  const top = Math.min(...pts.map(p => p[1])), bottom = Math.max(...pts.map(p => p[1]));
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.fillStyle = fill;
  for (let y = top + 3; y < bottom - 6; y += 5 + r() * 3) {
    const [lo, hi] = span(y); if (hi <= lo) continue; const mid = (lo + hi) / 2, half = (hi - lo) / 2;
    for (const side of [-1, 1]) {
      // One bough in five is missing, some reach well past the rest: gaps of sky are what makes it a tree.
      if (r() < 0.2 && half > 14) continue;
      const len = half * (0.5 + r() * 0.95), drop = 3 + len * (0.18 + r() * 0.22), x = mid + side * len;
      ctx.beginPath(); ctx.moveTo(mid - side * 3, y - 6 - r() * 5); ctx.quadraticCurveTo(mid + side * len * 0.6, y - 1, x, y + drop);
      for (let k = 1; k <= 4; k++) { const t = 1 - k / 5; ctx.lineTo(mid + side * len * (t + 0.05), y + drop * t + 5 + r() * 5); ctx.lineTo(mid + side * len * t, y + drop * t + 1 + r() * 2); }
      ctx.lineTo(mid - side * 3, y + 7); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
/** Far silhouette of a tree: trunk and crown as one dark shape in the fog. kind: 0 fir, 1 pine, 2 giant, 3 dead, 4 young. */
function silhouette(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number, kind: 0 | 1 | 2 | 3 | 4) {
  const r = rng(seed), r2 = rng(seed ^ 0x55), lean = kind === 2 ? 10 : (r() - 0.5) * 34, top = kind === 4 ? 74 : 8, cx = 128, tip = cx + lean, trunkW = kind === 2 ? 11 : kind === 1 ? 6.5 : kind === 3 ? 6 : kind === 4 ? 3 : 5;
  const shape: [number, number][] = [];
  if (kind === 0) shape.push([tip, top], [tip + 26, top + 52], [cx + lean * 0.5 + 86, 150], [cx + 96, 214], [cx + 30, 246], [cx - 34, 248], [cx - 96, 214], [cx + lean * 0.5 - 86, 150], [tip - 28, top + 52]);
  else if (kind === 1) shape.push([tip, top + 6], [tip + 30, top + 44], [cx + 30 + lean * 0.6, 104], [cx + 62, 124], [cx + 40, 152], [cx + 98, 182], [cx + 34, 214], [cx + 22 + lean * 0.2, 252], [cx - 24 + lean * 0.2, 252], [cx - 38, 212], [cx - 96, 190], [cx - 42, 158], [cx - 58, 128], [cx - 28 + lean * 0.6, 104], [tip - 32, top + 44]);
  else if (kind === 2) shape.push([tip, top + 4], [tip + 44, top + 48], [cx + lean * 0.6 + 108, 108], [cx + 120, 150], [cx + 86, 186], [cx + 30, 204], [cx + 24, 254], [cx - 26, 254], [cx - 32, 204], [cx - 92, 188], [cx - 122, 150], [cx - 108, 106], [cx + lean * 0.6 - 44, top + 48]);
  for (const p of shape) p[0] = 128 + (p[0] - 128) * 0.8;
  if (kind <= 2) body(ctx, ox, oy, shape, 'rgb(19,27,24)', r2);
  const pal = kind === 3 ? DEAD : SIL;
  if (kind === 3) deadBranches(ctx, ox, oy, seed, { limbs: 9, reach: 96, pal: DEAD, lean: Math.round(lean) });
  else if (kind === 4) { conifer(ctx, ox, oy, seed, { maxL: 66, tiers: 6, droop: 6, taper: 0.8, ragged: 0.6, gap: 0.3, hw: 0.15, pal: SIL, lean: Math.round(lean), bottomY: 248 }); }
  else {
    // thickness strokes over the body: ragged needle edges either side of the dark core
    conifer(ctx, ox, oy, seed, { maxL: 100, tiers: kind === 0 ? 18 : kind === 2 ? 12 : 10, droop: kind === 0 ? 18 : 9, taper: kind === 0 ? 0.84 : 0.74, ragged: 0.35, gap: 0.08, hw: kind === 2 ? 0.17 : 0.15, pal: SIL, lean: Math.round(lean * 0.8), up: kind === 1 ? 0.1 : 0, topY: top + 2 });
    if (kind === 2) { ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.fillStyle = pal.wood; ctx.beginPath(); ctx.moveTo(cx - trunkW, 256); ctx.lineTo(cx + trunkW, 256); ctx.lineTo(tip + 3, top + 10); ctx.lineTo(tip - 3, top + 10); ctx.closePath(); ctx.fill(); ctx.restore(); }
  }
}
/** Hanging moss: tattered grey-green ribbons that drift in the wind. */
function hanging(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number) {
  const r = rng(seed);
  ctx.save(); ctx.beginPath(); ctx.rect(ox + 1, oy + 1, PX - 2, PX - 2); ctx.clip(); ctx.translate(ox, oy); ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x0 = 18 + i * 27 + (r() - 0.5) * 12, len = 110 + r() * 128, w = 2.2 + r() * 4.5, sway = (r() - 0.5) * 26, tone = 0.8 + r() * 0.4;
    ctx.strokeStyle = `rgba(${Math.round(86 * tone)},${Math.round(102 * tone)},${Math.round(84 * tone)},0.94)`;
    let x = x0, y = 2;
    for (let k = 0; k < 6; k++) { const ny = y + len / 6, nx = x + sway / 6 + (r() - 0.5) * 9; ctx.lineWidth = w * (1 - k * 0.11); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke(); if (r() < 0.5) { ctx.lineWidth = w * 0.45; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 18, y + len * 0.12); ctx.stroke(); } x = nx; y = ny; }
  }
  ctx.restore();
}

let cached: THREE.CanvasTexture | null = null;
/** The one atlas. Built on first ask and kept for the life of the page, like the generated pbr() textures. */
export function canopyAtlas(): THREE.CanvasTexture {
  if (cached) return cached;
  // Painted at half scale into 512 px cells (4096 x 2048): a giant's crown card is 12 m across, so near leaves must not read as blocks.
  const c = document.createElement('canvas'); c.width = PX * COLS * 2; c.height = PX * ROWS * 2; const ctx = c.getContext('2d')!; ctx.scale(2, 2); const at = (n: CardName): [number, number] => { const [cx, cy] = CELL[n]; return [cx * PX, cy * PX]; };
  conifer(ctx, ...at('firDense'), 101, { maxL: 100, tiers: 17, droop: 22, taper: 0.86, ragged: 0.15, gap: 0.06, hw: 0.115, pal: FIR, lean: 8 });
  conifer(ctx, ...at('firRagged'), 102, { maxL: 102, tiers: 13, droop: 16, taper: 0.8, ragged: 0.9, gap: 0.34, hw: 0.12, pal: FIR, lean: -10 });
  conifer(ctx, ...at('pineFull'), 103, { maxL: 100, tiers: 11, droop: 6, taper: 0.78, ragged: 0.3, gap: 0.2, hw: 0.135, pal: PINE, lean: 14, up: 0.10 });
  conifer(ctx, ...at('pineSparse'), 104, { maxL: 102, tiers: 8, droop: 4, taper: 0.72, ragged: 0.55, gap: 0.38, hw: 0.14, pal: PINE, lean: -12, up: 0.12 });
  conifer(ctx, ...at('highDense'), 105, { maxL: 100, tiers: 11, droop: 18, taper: 0.82, ragged: 0.2, gap: 0.08, hw: 0.12, pal: FIR, lean: 6 });
  deadBranches(ctx, ...at('deadFull'), 106, { limbs: 11, reach: 96, pal: DEAD, lean: 16 });
  deadBranches(ctx, ...at('deadSparse'), 107, { limbs: 7, reach: 98, pal: DEAD, lean: -14 });
  fan(ctx, ...at('fan'), 108, 9, FIR);
  fan(ctx, ...at('fanSparse'), 109, 6, PINE, 98);
  fernFrond(ctx, ...at('fernA'), 110, FERN, 18, 98);
  fernFrond(ctx, ...at('fernB'), 111, FERN, -14, 94);
  conifer(ctx, ...at('sapling'), 112, { maxL: 90, tiers: 9, droop: 12, taper: 0.84, ragged: 0.25, gap: 0.1, hw: 0.14, pal: FIR, lean: 6, topY: 14, bottomY: 248 });
  twigs(ctx, ...at('twig'), 113, DEAD);
  conifer(ctx, ...at('firSpire'), 114, { maxL: 96, tiers: 15, droop: 14, taper: 0.62, ragged: 0.18, gap: 0.07, hw: 0.105, pal: FIR, lean: -6 });
  conifer(ctx, ...at('pineWide'), 115, { maxL: 102, tiers: 10, droop: 4, taper: 0.7, ragged: 0.4, gap: 0.24, hw: 0.15, pal: PINE, lean: 10, up: 0.08 });
  conifer(ctx, ...at('halfDead'), 116, { maxL: 100, tiers: 14, droop: 15, taper: 0.8, ragged: 0.55, gap: 0.22, hw: 0.115, pal: FIR, lean: 8, bias: 1 });
  conifer(ctx, ...at('giantRoof'), 117, { maxL: 100, tiers: 8, droop: 10, taper: 0.68, ragged: 0.75, gap: 0.42, hw: 0.16, pal: FIR, lean: 6, bottomY: 212 });
  conifer(ctx, ...at('youngTop'), 118, { maxL: 84, tiers: 6, droop: 6, taper: 0.82, ragged: 0.5, gap: 0.26, hw: 0.13, pal: PINE, lean: -6 });
  hanging(ctx, ...at('hanging'), 119);
  silhouette(ctx, ...at('silFir'), 121, 0); silhouette(ctx, ...at('silPine'), 122, 1); silhouette(ctx, ...at('silGiant'), 123, 2); silhouette(ctx, ...at('silDead'), 124, 3); silhouette(ctx, ...at('silYoung'), 125, 4);
  // Bite every cell border with a continuous irregular wave of chips plus a few deep bites: no card ever ends on a straight cut.
  const er = rng(9971); ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    const ox = cx * PX, oy = cy * PX;
    for (let side = 0; side < 4; side++) {
      const ph = er() * 6.28;
      for (let t = 0; t <= PX; t += 2) {
        const rad = side === 2 ? 9 + 8 * (0.5 + 0.5 * Math.sin(t * 0.092 + ph)) + er() * 6 : 5.5 + 7 * (0.5 + 0.5 * Math.sin(t * 0.085 + ph)) + er() * 5;
        const xx = side === 0 ? ox + t : side === 1 ? ox + PX : side === 2 ? ox + t : ox, yy = side === 0 ? oy : side === 1 ? oy + t : side === 2 ? oy + PX : oy + t;
        ctx.beginPath(); ctx.arc(xx, yy, rad, 0, 7); ctx.fill();
      }
      for (let i = 0; i < 4; i++) { const t = er() * PX, rad = side === 2 ? 12 + er() * 12 : 9 + er() * 13, xx = side === 0 ? ox + t : side === 1 ? ox + PX : side === 2 ? ox + t : ox, yy = side === 0 ? oy : side === 1 ? oy + t : side === 2 ? oy + PX : oy + t; ctx.beginPath(); ctx.arc(xx, yy, rad, 0, 7); ctx.fill(); }
    }
  }
  ctx.restore();
  const t = cached = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
