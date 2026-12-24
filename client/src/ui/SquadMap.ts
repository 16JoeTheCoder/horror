// The M map: a floor plan over the running game. The ground, the walls and the names are painted once per world; only the people
// and the places to go move. It is drawn the way you would see it from above, never mirrored.
import type { BeaconSnap, PlayerSnap, WorldInit } from '../../../shared/protocol';
import { SQUAD_COLORS } from '../../../shared/characters';
import { isWork } from '../world/Beacons';
import { drowned, dug, heightAt, landAt, roadDist } from '../world/terrain';
import { h, show, text } from './dom';
import { CAMS, camLabel, jude } from './Watch';

export interface MapView { players: readonly PlayerSnap[]; me: number; x: number; z: number; yaw: number; beacons: readonly BeaconSnap[] }
/** Pixels of the picture, metres of air around what is on it, redraws a second, and how low somebody is who is on the floor below. */
const SIZE = 1024, AIR = 7, EVERY = 1 / 30, BELOW = -1.6;
/** Half the angle of the cone you see and its length in pixels. */
const VIEW = 0.62, REACH = 96;
/** Shapes of the ground, in cells. */
const GRID = 220;
/** World directions that lie right and up on the paper, x and z. On the hill north is +X, in St. Jude it is +Z. */
const WAYS: Record<string, readonly [number, number, number, number]> = { endless: [0, 1, 1, 0], st_jude: [-1, 0, 0, 1] }, USUAL = [1, 0, 0, -1] as const;
/** What a place is called on paper, by key of its zone or landmark. */
const NAMES: Record<string, string> = { nave: 'CHAPEL', pump: 'PUMP HOUSE', belltower: 'BELL', crypt: 'CRYPT', morgue: 'MORGUE', crest: 'DAM', hall: 'TURBINE HALL', lift: 'MINE LIFT', blast: 'BLAST DOOR' };
/** In St. Jude some keys mean other rooms. */
const WARD: Record<string, string> = { hub: 'DESK', autopsy: 'WING A', cold: 'COLD ROOM', crematorium: 'FURNACE', isolation: 'WING B', ward: 'WING C', baths: 'BATHS', boilers: 'WING D', vault: 'VAULT' };
const FONT = "'Barlow Condensed', 'Arial Narrow', sans-serif", AMBER = '#ffb45e', CYAN = '#5fdcff';
const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** Turn about the vertical of a solid, NaN = it lies on its side. */
const yawOf = (q: readonly number[]) => Math.abs(q[0]) + Math.abs(q[2]) > 0.02 ? NaN : 2 * Math.atan2(q[1], q[3]);

export class SquadMap {
  private ground = h('canvas', { width: SIZE, height: SIZE }); private live = h('canvas', { width: SIZE, height: SIZE });
  /** St. Jude: which number is which camera, beside the paper. The numbers themselves are on it. */
  private names = CAMS.slice(1).map(() => h('span')); private legend = h('ol', { class: 'camlist', hidden: true, 'aria-label': 'Cameras' }, ...this.names.map(e => h('li', {}, e)));
  readonly root = h('div', { class: 'squadmap', hidden: true, 'data-qa': 'map' }, this.ground, this.live, this.legend); open = false;
  /** Folded away by hand: App.ts tells the server. */
  onClose: () => void = () => {};
  private w: WorldInit | null = null; private drawn = false; private way: readonly [number, number, number, number] = USUAL; private mid = [0, 0]; private k = 1; private next = 0;

  build(w: WorldInit): void { this.w = w; this.drawn = false; show(this.legend, w.map_id === 'st_jude'); this.next = 0; this.live.getContext('2d')!.clearRect(0, 0, SIZE, SIZE); if (this.open) this.paint(); }
  toggle(): void { this.open = !this.open; show(this.root, this.open); if (this.open) { this.next = 0; this.paint(); } else this.onClose(); }
  /** Taken away by something else (the desk, death, the end): nobody is told. */
  close(): void { this.open = false; show(this.root, false); }

  private sx(x: number, z: number) { return SIZE / 2 + ((x - this.mid[0]) * this.way[0] + (z - this.mid[1]) * this.way[1]) * this.k; }
  private sy(x: number, z: number) { return SIZE / 2 - ((x - this.mid[0]) * this.way[2] + (z - this.mid[1]) * this.way[3]) * this.k; }
  /** A box on the ground, turned about the vertical. */
  private box(c: CanvasRenderingContext2D, x: number, z: number, hx: number, hz: number, yaw: number) {
    const s = Math.sin(yaw), o = Math.cos(yaw); c.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = x + a * hx * o + b * hz * s, pz = z - a * hx * s + b * hz * o; c.lineTo(this.sx(px, pz), this.sy(px, pz)); } c.closePath();
  }

  /** Once per world, the first time somebody looks. */
  private paint() {
    const w = this.w; if (!w || this.drawn) return; this.drawn = true; this.way = WAYS[w.map_id] ?? USUAL; const c = this.ground.getContext('2d')!, inside = w.map_id === 'st_jude'; c.clearRect(0, 0, SIZE, SIZE);
    // As much of the world as there is something in.
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], take = (x: number, z: number, r: number) => { lo[0] = Math.min(lo[0], x - r); lo[1] = Math.min(lo[1], z - r); hi[0] = Math.max(hi[0], x + r); hi[1] = Math.max(hi[1], z + r); };
    for (const i of w.indoors) take(i.p[0], i.p[2], Math.hypot(i.half[0], i.half[2]) * (inside ? 0.8 : 1)); for (const t of w.interacts) take(t.p[0], t.p[2], 2); for (const o of w.cameras) take(o.p[0], o.p[2], 6); if (!inside) for (const o of w.zones) take(o.p[0], o.p[2], Math.max(o.half[0], o.half[2])); if (lo[0] > hi[0]) take(0, 0, w.map_size / 2);
    const half = w.map_size / 2, a = [Math.max(-half, lo[0] - AIR), Math.max(-half, lo[1] - AIR)], b = [Math.min(half, hi[0] + AIR), Math.min(half, hi[1] + AIR)]; this.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; this.k = SIZE / Math.max(b[0] - a[0], b[1] - a[1]);
    if (!inside) this.land(c, w, half);
    if (!inside) { c.fillStyle = 'rgb(150 178 140 / .20)'; for (const t of w.trees) { const x = this.sx(t.p[0], t.p[2]), y = this.sy(t.p[0], t.p[2]); if (x < 0 || y < 0 || x > SIZE || y > SIZE) continue; c.beginPath(); c.arc(x, y, Math.max(1.2, this.k * 0.7), 0, 7); c.fill(); } }
    // What lies below the ground first and in broken lines, then the rooms one walks into from it.
    c.lineJoin = 'round'; const deep = (i: { p: readonly number[]; half: readonly number[] }) => i.p[1] + i.half[1] < heightAt(w, i.p[0], i.p[2]) + 0.8;
    for (const low of [true, false]) for (const i of w.indoors) { if (deep(i) !== low) continue; this.box(c, i.p[0], i.p[2], i.half[0], i.half[2], i.yaw); c.fillStyle = low ? 'rgb(120 140 210 / .14)' : 'rgb(178 196 255 / .24)'; c.fill(); c.lineWidth = 2; c.strokeStyle = low ? 'rgb(170 188 255 / .45)' : 'rgb(190 206 255 / .34)'; c.setLineDash(low ? [7, 6] : []); c.stroke(); } c.setLineDash([]);
    c.fillStyle = 'rgb(226 233 255 / .86)'; c.strokeStyle = 'rgb(226 233 255 / .86)'; c.lineWidth = 1.5;
    for (const s of w.solids) { // whatever stands as high as a man: walls, not floors, roofs, tables or poles
      const yaw = yawOf(s.q), y = heightAt(w, s.p[0], s.p[2]); if (!(yaw === yaw) || s.half[1] < 0.55 || s.p[1] + s.half[1] < y + 1.1 || s.p[1] - s.half[1] > y + 1.6 || (s.shape === 'cylinder' ? s.half[0] < 0.25 : Math.max(s.half[0], s.half[2]) < 0.45)) continue;
      if (s.shape === 'cylinder') { c.beginPath(); c.arc(this.sx(s.p[0], s.p[2]), this.sy(s.p[0], s.p[2]), Math.max(2, s.half[0] * this.k), 0, 7); } else this.box(c, s.p[0], s.p[2], s.half[0], s.half[2], yaw); c.fill(); c.stroke();
    }
    c.fillStyle = 'rgb(255 180 94 / .9)'; for (const o of w.breakables) if (o.kind === 'door' || o.kind === 'shutter') { this.box(c, o.p[0], o.p[2], o.half[0], Math.max(o.half[2], 1.6 / this.k), o.yaw); c.fill(); }
    // Names. One that would lie on another is left out.
    const said: [number, number, number][] = [], name = (msg: string, x: number, z: number, px: number, tone: string) => { c.font = `700 ${px}px ${FONT}`; const half = c.measureText(msg).width / 2, X = Math.min(SIZE - half - 8, Math.max(half + 8, this.sx(x, z))), Y = Math.min(SIZE - px, Math.max(px, this.sy(x, z))); if (said.some(o => Math.abs(o[0] - X) < o[2] + half + 6 && Math.abs(o[1] - Y) < px)) return; said.push([X, Y, half]); c.lineWidth = 6; c.strokeStyle = 'rgb(4 6 18 / .9)'; c.strokeText(msg, X, Y); c.fillStyle = tone; c.fillText(msg, X, Y); };
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const o of w.cameras) { c.fillStyle = '#8fe39a'; c.beginPath(); c.arc(this.sx(o.p[0], o.p[2]), this.sy(o.p[0], o.p[2]), 6, 0, 7); c.fill(); const r = Math.hypot(o.p[0], o.p[2]) || 1, off = 22 / this.k; name(`${o.id} ${o.label}`, o.p[0] + o.p[0] / r * off, o.p[2] + o.p[2] / r * off, 22, '#b9f0c0'); }
    if (inside) { c.font = `700 20px ${FONT}`; for (const o of w.landmarks) { const n = /^cam_(\d\d)$/.exec(o.key); if (!n) continue; const x = this.sx(o.p[0], o.p[2]), y = this.sy(o.p[0], o.p[2]); c.fillStyle = '#0a1c10'; c.strokeStyle = '#8fe39a'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 13, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#b9f0c0'; c.fillText(String(+n[1]), x, y + 1); said.push([x, y, 13]); } }
    const names = inside ? WARD : NAMES; for (const o of w.zones) if (names[o.key]) name(names[o.key], o.p[0], o.p[2], 26, '#dfe6ff'); if (!inside) for (const o of w.landmarks) if (NAMES[o.key]) name(NAMES[o.key], o.p[0], o.p[2], 24, '#dfe6ff');
  }
  /** Height as light, roads, ditches and water. */
  private land(c: CanvasRenderingContext2D, w: WorldInit, half: number) {
    const o = document.createElement('canvas'); o.width = o.height = GRID; const g = o.getContext('2d')!, img = g.createImageData(GRID, GRID), [rx, rz, ux, uz] = this.way, px = SIZE / GRID / this.k;
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const u = (i + 0.5 - GRID / 2) * px, v = (GRID / 2 - j - 0.5) * px, x = this.mid[0] + u * rx + v * ux, z = this.mid[1] + u * rz + v * uz, at = (j * GRID + i) * 4; if (Math.abs(x) > half || Math.abs(z) > half) continue;
      const y = heightAt(w, x, z), slope = (heightAt(w, x + rx - ux, z + rz - uz) - y) * 26; let r = 34 - slope + y, l = 42 - slope + y, b = 58 - slope + y, alpha = 190;
      if (drowned(w, x, z, y)) { r = 22; l = 62; b = 104; alpha = 215; } else if (dug(w, x, z, y) > 0.4 || y < landAt(w, x, z) - 1.2) { r *= 0.5; l *= 0.5; b *= 0.6; alpha = 215; } else if (roadDist(w, x, z) < 1.9) { r = 112; l = 98; b = 80; alpha = 215; }
      img.data[at] = r; img.data[at + 1] = l; img.data[at + 2] = b; img.data[at + 3] = alpha;
    }
    g.putImageData(img, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(o, 0, 0, SIZE, SIZE);
  }

  /** Every frame. Nothing happens while it is folded away. */
  update(v: MapView): void {
    if (!this.open || !this.w) return; const now = performance.now() / 1000; if (now < this.next) return; this.next = now + EVERY;
    const c = this.live.getContext('2d')!, edge = (n: number, by: number) => Math.min(SIZE - by, Math.max(by, n)); c.clearRect(0, 0, SIZE, SIZE); c.textBaseline = 'middle'; c.lineJoin = 'round';
    const say = (msg: string, x: number, y: number, px: number, tone: string) => { c.font = `700 ${px}px ${FONT}`; c.textAlign = 'center'; const half = c.measureText(msg).width / 2 + 6; x = edge(x, half); y = edge(y, px); c.lineWidth = 6; c.strokeStyle = 'rgb(4 6 18 / .92)'; c.strokeText(msg, x, y); c.fillStyle = tone; c.fillText(msg, x, y); };
    const beat = 0.5 + 0.5 * Math.sin(now * 3.1);
    for (const b of v.beacons) {
      const x = edge(this.sx(b.p[0], b.p[2]), 16), y = edge(this.sy(b.p[0], b.p[2]), 16), tone = isWork(b.label) ? CYAN : AMBER, r = 11 + 4 * beat; c.strokeStyle = tone; c.shadowColor = tone; c.shadowBlur = 10 + 12 * beat; c.lineWidth = 4; c.strokeRect(x - r, y - r, r * 2, r * 2); c.shadowBlur = 0; c.globalAlpha = 0.28; c.fillStyle = tone; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
      say(b.label, x, y + (y > SIZE - 60 ? -30 : 30), 24, tone);
    }
    if (jude.here) this.names.forEach((e, i) => text(e, camLabel(i + 1)));
    const bed = jude.shift?.bed ?? 0, calls = bed > 0 ? this.w.interacts.find(t => t.key === `bed_${bed}`) : undefined; // somebody lies there, or something
    if (calls) { const x = edge(this.sx(calls.p[0], calls.p[2]), 16), y = edge(this.sy(calls.p[0], calls.p[2]), 16); c.strokeStyle = '#ff6b5e'; c.lineWidth = 4; c.beginPath(); c.arc(x, y, 10 + 10 * beat, 0, 7); c.stroke(); c.fillStyle = '#ff6b5e'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); say(`BED ${bed}`, x, y + (y > SIZE - 60 ? -34 : 34), 24, '#ff9a90'); }
    // You last, so that nobody stands on your dot.
    const order = [...v.players].sort((a, b) => +(a.id === v.me) - +(b.id === v.me));
    for (const p of order) {
      const mine = p.id === v.me; if (!p.connected) continue; const wx = mine && !p.dead ? v.x : p.p[0], wz = mine && !p.dead ? v.z : p.p[2], x = edge(this.sx(wx, wz), 12), y = edge(this.sy(wx, wz), 12), tone = css(SQUAD_COLORS[p.slot % SQUAD_COLORS.length]);
      if (p.dead) { for (const [ink, wide] of [['rgb(4 6 18 / .95)', 9], [tone, 4]] as const) { c.strokeStyle = ink; c.lineWidth = wide; c.beginPath(); c.moveTo(x - 9, y - 9); c.lineTo(x + 9, y + 9); c.moveTo(x + 9, y - 9); c.lineTo(x - 9, y + 9); c.stroke(); } if (!mine) say(p.name, x, y - 24, 20, tone); continue; }
      if (mine) { // what you see, as the world lies on the paper
        const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), a = Math.atan2(-(fx * this.way[2] + fz * this.way[3]), fx * this.way[0] + fz * this.way[1]), g = c.createRadialGradient(x, y, 6, x, y, REACH); g.addColorStop(0, `${tone}b0`); g.addColorStop(1, `${tone}00`); c.fillStyle = g; c.beginPath(); c.moveTo(x, y); c.arc(x, y, REACH, a - VIEW, a + VIEW); c.closePath(); c.fill();
      }
      const low = p.p[1] < heightAt(this.w, wx, wz) + BELOW; c.beginPath(); c.arc(x, y, mine ? 10 : 9, 0, 7); c.lineWidth = low ? 9 : 5; c.strokeStyle = 'rgb(4 6 18 / .95)'; c.stroke(); if (low) { c.lineWidth = 4; c.strokeStyle = tone; c.stroke(); } else { c.fillStyle = tone; c.fill(); }
      if (p.downed) { c.lineWidth = 3; c.strokeStyle = '#ff6b5e'; c.beginPath(); c.arc(x, y, 15 + 3 * beat, 0, 7); c.stroke(); } if (!mine) say(p.name, x, y - 25, 20, tone);
    }
  }
}
