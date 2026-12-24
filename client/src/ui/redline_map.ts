// The M map of Sector-9: the plan from shared/redline, north up, over the running game. You keep walking.
import { SQUAD_COLORS } from '../../../shared/characters';
import { cave, OUTPOSTS, REDLINE, trench } from '../../../shared/redline';
import type { PlayerSnap, RedlineSnap, WorldInit } from '../../../shared/protocol';
import { h, show } from './dom';

const SIZE = 900, K = SIZE / 188, FONT = "'Barlow Condensed', 'Arial Narrow', sans-serif";
const X = (x: number) => SIZE / 2 + x * K, Y = (z: number) => SIZE / 2 + z * K;
export interface RedlineMapView { players: readonly PlayerSnap[]; me: number; x: number; z: number; yaw: number; red: RedlineSnap | null }

export class RedlineMap {
  private ground = h('canvas', { width: SIZE, height: SIZE }); private live = h('canvas', { width: SIZE, height: SIZE });
  private root = h('div', { class: 'squadmap', hidden: true, 'data-qa': 'redline-map' }, this.ground, this.live); open = false; private next = 0;
  constructor(ui: HTMLElement) { ui.append(this.root); this.paint([]); }
  build(w: WorldInit) { this.paint(w.solids); }
  set(on: boolean) { this.open = on; show(this.root, on); this.next = 0; }
  private paint(solids: WorldInit['solids']) {
    const c = this.ground.getContext('2d')!; c.clearRect(0, 0, SIZE, SIZE); c.lineJoin = c.lineCap = 'round';
    const line = (pts: readonly (readonly number[])[], wide: number, tone: string, dash: number[] = []) => { c.beginPath(); for (const p of pts) c.lineTo(X(p[0]), Y(p[2])); c.lineWidth = wide; c.strokeStyle = tone; c.setLineDash(dash); c.stroke(); c.setLineDash([]); };
    for (const z of OUTPOSTS) { line(cave(z), REDLINE.cave.half * 2 * K, 'rgb(96 110 180 / .5)', [9, 9]); line(trench(z), REDLINE.trench.half * 2 * K, 'rgb(190 170 120 / .6)'); }
    c.fillStyle = 'rgb(226 233 255 / .8)'; for (const s of solids) { if (s.shape !== 'box' || Math.max(s.half[0], s.half[2]) < 0.45 || s.half[1] < 0.4) continue; c.save(); c.translate(X(s.p[0]), Y(s.p[2])); c.rotate(-2 * Math.atan2(s.q[1], s.q[3])); c.fillRect(-s.half[0] * K, -s.half[2] * K, s.half[0] * 2 * K, s.half[2] * 2 * K); c.restore(); }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 22px ${FONT}`;
    for (let i = 0; i < REDLINE.zones.length; i++) { const z = REDLINE.zones[i]; c.beginPath(); c.arc(X(z.p[0]), Y(z.p[1]), REDLINE.radius * K * 0.62, 0, 7); c.lineWidth = 1.5; c.strokeStyle = 'rgb(226 233 255 / .35)'; c.stroke(); c.lineWidth = 6; c.strokeStyle = 'rgb(4 6 18 / .9)'; const ly = Y(z.p[1]) + (i === 3 ? -1 : 1) * (REDLINE.radius * K * 0.62 + 14), lx = Math.min(SIZE - 90, Math.max(90, X(z.p[0]))); c.strokeText(z.label, lx, ly); c.fillStyle = '#dfe6ff'; c.fillText(z.label, lx, ly); }
  }
  update(v: RedlineMapView) {
    if (!this.open) return; const now = performance.now() / 1000; if (now < this.next) return; this.next = now + 1 / 30;
    const c = this.live.getContext('2d')!, beat = 0.5 + 0.5 * Math.sin(now * 3.4); c.clearRect(0, 0, SIZE, SIZE); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 20px ${FONT}`;
    const say = (msg: string, x: number, y: number, tone: string) => { c.lineWidth = 5; c.strokeStyle = 'rgb(4 6 18 / .92)'; c.strokeText(msg, x, y); c.fillStyle = tone; c.fillText(msg, x, y); };
    v.red?.zones.forEach((z, i) => { const def = REDLINE.zones[i]; if (!def || z.pressure < 1) return; const x = X(def.p[0]), y = Y(def.p[1]), r = REDLINE.radius * K * 0.62 + 5; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * z.pressure / 100); c.lineWidth = 5; c.strokeStyle = z.overrun ? '#ff3b22' : z.tremor ? '#ffb02e' : 'rgb(200 210 230 / .6)'; c.stroke(); if (z.overrun) say('OVERRUN', x, y - 18, '#ff7a66'); });
    if (v.red?.enraged) { const [x, , z] = v.red.hottest; c.beginPath(); c.arc(X(x), Y(z), 9 + 12 * beat, 0, 7); c.lineWidth = 3; c.strokeStyle = '#ff3b22'; c.stroke(); say('NOISE', X(x), Y(z) - 28, '#ff7a66'); }
    for (const p of v.players) {
      if (!p.connected) continue; const mine = p.id === v.me, x = X(mine && !p.dead ? v.x : p.p[0]), y = Y(mine && !p.dead ? v.z : p.p[2]), tone = `#${SQUAD_COLORS[p.slot % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`, sick = (v.red?.squad.find(s => s.id === p.id)?.infected ?? 0) > 0;
      if (p.dead) { c.strokeStyle = tone; c.lineWidth = 4; c.beginPath(); c.moveTo(x - 8, y - 8); c.lineTo(x + 8, y + 8); c.moveTo(x + 8, y - 8); c.lineTo(x - 8, y + 8); c.stroke(); continue; }
      if (mine) { c.save(); c.translate(x, y); c.rotate(Math.atan2(Math.cos(v.yaw), Math.sin(v.yaw))); c.beginPath(); c.moveTo(17, 0); c.lineTo(-9, 10); c.lineTo(-4, 0); c.lineTo(-9, -10); c.closePath(); c.fillStyle = tone; c.lineWidth = 4; c.strokeStyle = 'rgb(4 6 18 / .95)'; c.stroke(); c.fill(); c.restore(); }
      else { c.beginPath(); c.arc(x, y, 8, 0, 7); c.fillStyle = tone; c.lineWidth = 5; c.strokeStyle = 'rgb(4 6 18 / .95)'; c.stroke(); c.fill(); say(p.name, x, y - 20, tone); }
      if (sick) { c.beginPath(); c.arc(x, y, 15 + 3 * beat, 0, 7); c.lineWidth = 3; c.strokeStyle = '#e8321c'; c.stroke(); }
    }
  }
  dispose() { this.root.remove(); }
}
