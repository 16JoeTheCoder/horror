// What only Sector-9 says on the screen: how long you have lasted, how loud you are, what is in your blood, and what your hands are doing.
import type { RedlineSnap, SoldierSnap } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';

const CSS = `
.rl { position: absolute; inset: 0; font: 700 18px/1.1 'Barlow Condensed', 'Arial Narrow', sans-serif; letter-spacing: .08em; color: #e8e4d8; text-shadow: 0 1px 4px #000; font-variant-numeric: tabular-nums; }
.rl > * { position: absolute; }
.rl .clock { left: 50%; top: 14px; transform: translateX(-50%); font-size: 30px; }
.rl .heat { left: 50%; top: 50px; transform: translateX(-50%); width: 190px; height: 5px; background: rgb(0 0 0 / .55); }
.rl .heat i, .rl .infected i, .rl .hold i, .rl .mash i { display: block; height: 100%; width: 100%; transform-origin: left; }
.rl .heat i { background: #c9b27a; } .rl .heat.hot i { background: #e8321c; }
.rl .pill { left: 50%; top: 84px; transform: translateX(-50%); padding: 3px 12px 4px; background: #a3170c; color: #fff; }
.rl .pill.warn { background: rgb(120 82 10 / .9); }
.rl .pips { right: 24px; bottom: 132px; display: flex; gap: 8px; transition: opacity .4s; }
.rl .pips span { padding: 2px 8px 3px; background: rgb(6 8 6 / .7); } .rl .pips span.off { opacity: .35; }
.rl .flash { left: 50%; top: 60%; transform: translateX(-50%); font-size: 22px; }
.rl .veil { inset: 0; background: radial-gradient(ellipse at center, transparent 42%, rgb(60 0 8 / .78) 100%); }
.rl .infected { left: 50%; bottom: 150px; transform: translateX(-50%); width: 320px; text-align: center; color: #ffb0a0; }
.rl .infected div { height: 8px; margin-top: 5px; background: rgb(0 0 0 / .6); } .rl .infected i { background: #c21a10; }
.rl .mash { left: 50%; top: 56%; transform: translateX(-50%); width: 260px; text-align: center; font-size: 34px; }
.rl .mash div { height: 10px; margin-top: 8px; background: rgb(0 0 0 / .65); } .rl .mash i { background: #f0e6c8; }
.rl .hold { left: 50%; top: 66%; transform: translateX(-50%); width: 160px; height: 6px; background: rgb(0 0 0 / .6); } .rl .hold i { background: #9fe0a8; }
`;
export interface HudView { elapsed: number; red: RedlineSnap | null; me: SoldierSnap | null; zone: number; gentle: boolean; dead: boolean }
const bar = (e: HTMLElement, k: number) => { const v = `scaleX(${Math.max(0, Math.min(1, k)).toFixed(3)})`; if (e.style.transform !== v) e.style.transform = v; };

export class RedlineHud {
  private style = h('style', {}, CSS);
  private clock = h('div', { class: 'clock' }); private heatFill = h('i'); private heat = h('div', { class: 'heat' }, this.heatFill);
  private pill = h('div', { class: 'pill', hidden: true }); private rate = h('span'); private laser = h('span', {}, 'LASER'); private syringe = h('span', {}, 'SYRINGE'); private flashEl = h('div', { class: 'flash', hidden: true });
  private veil = h('div', { class: 'veil', hidden: true }); private infText = h('span'); private infFill = h('i'); private infected = h('div', { class: 'infected', hidden: true }, this.infText, h('div', {}, this.infFill));
  private mashFill = h('i'); private mash = h('div', { class: 'mash', hidden: true }, 'F', h('div', {}, this.mashFill)); private holdFill = h('i'); private hold = h('div', { class: 'hold', hidden: true }, this.holdFill);
  private pips = h('div', { class: 'pips' }, this.rate, this.laser, this.syringe); private pipT = 0; private pipKey = '';
  private root = h('div', { class: 'rl', 'data-qa': 'redline-hud' }, this.veil, this.clock, this.heat, this.pill, this.pips, this.flashEl, this.infected, this.mash, this.hold);
  private left = 0; private most = 60; private t = 0;
  constructor(ui: HTMLElement) { ui.append(this.style, this.root); }
  flash(msg: string) { text(this.flashEl, msg); this.left = 1.2; }
  update(dt: number, v: HudView) {
    this.t += dt; const r = v.red, me = v.me, s = Math.max(0, Math.floor(v.elapsed));
    text(this.clock, `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    bar(this.heatFill, (r?.heat ?? 0) / 100); cls(this.heat, 'hot', !!r?.enraged); 
    const z = v.zone >= 0 ? r?.zones[v.zone] : undefined; show(this.pill, !!z && (z.overrun || z.tremor)); if (z) { text(this.pill, z.overrun ? 'MOVE' : 'SHAKING'); cls(this.pill, 'warn', !z.overrun); }
    text(this.rate, me?.burst ? 'BURST' : 'AUTO'); cls(this.laser, 'off', !me?.laser); cls(this.syringe, 'off', !me?.syringe);
    { const k = `${me?.burst}${me?.laser}${me?.syringe}`; if (k !== this.pipKey) { this.pipKey = k; this.pipT = 4; } this.pips.style.opacity = (this.pipT -= dt) > 0 ? '1' : '0'; }
    show(this.flashEl, (this.left -= dt) > 0);
    const inf = v.dead ? 0 : me?.infected ?? 0; show(this.infected, inf > 0); show(this.veil, inf > 0);
    if (inf > 0) {
      if (inf > this.most) this.most = inf; text(this.infText, `INFECTED: ${Math.floor(Math.ceil(inf) / 60)}:${String(Math.ceil(inf) % 60).padStart(2, '0')}`); bar(this.infFill, inf / this.most);
      // It closes in as the minute runs out, with the heart once it is late.
      const beat = v.gentle ? 0 : 0.14 * Math.max(0, Math.sin(this.t * (inf < 20 ? 7.5 : 4))) ** 6; const o = ((v.gentle ? 0.3 : 0.45) + 0.45 * (1 - inf / this.most) + beat).toFixed(2); if (this.veil.style.opacity !== o) this.veil.style.opacity = o;
    }
    const biting = !v.dead && !!me?.biter; show(this.mash, biting); if (biting) bar(this.mashFill, me!.shove);
    const held = me?.hold ?? 0; show(this.hold, held > 0 && !biting); if (held > 0) bar(this.holdFill, held);
  }
  dispose() { this.style.remove(); this.root.remove(); }
}
