import * as THREE from 'three';
import { SQUAD_COLORS } from '../../../shared/characters';
import { cls, h, show, text } from './dom';

const _v = new THREE.Vector3(), _w = new THREE.Vector2();
interface L { el: HTMLElement; name: HTMLElement; tag: HTMLElement; bar: HTMLElement }

/** Name tags projected over heads. DOM, so they stay sharp at any distance. */
export class Labels {
  private items = new Map<number, L>();
  /** Maps scene NDC to screen NDC when a lens curve is active. */
  warp?: (v: THREE.Vector2) => THREE.Vector2;
  constructor(private host: HTMLElement) {}
  set(id: number, at: THREE.Vector3, cam: THREE.Camera, o: { name: string; tag: string; tone: '' | 'ready' | 'down'; talking: boolean; revive: number; fade: number; /** PlayerSnap.slot: the name is written in that colour. */ slot?: number }) {
    let l = this.items.get(id);
    if (!l) { const name = h('b'), tag = h('span'), bar = h('i'); l = { el: h('div', { class: 'label' }, name, tag, bar), name, tag, bar }; this.items.set(id, l); this.host.append(l.el); }
    _v.copy(at).project(cam); const on = _v.z < 1 && o.fade > 0.02; show(l.el, on); if (!on) return;
    _w.set(_v.x, _v.y); this.warp?.(_w);
    l.el.style.transform = `translate(${((_w.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - _w.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
    l.el.style.opacity = o.fade.toFixed(2);
    l.el.style.setProperty('--who', o.slot === undefined ? '' : `#${SQUAD_COLORS[o.slot % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`); text(l.name, o.name); text(l.tag, o.tag); show(l.tag, !!o.tag); cls(l.el, 'ready', o.tone === 'ready'); cls(l.el, 'down', o.tone === 'down'); cls(l.el, 'talking', o.talking);
    show(l.bar, o.revive > 0); l.bar.style.setProperty('--p', String(o.revive));
  }
  keep(ids: Set<number>) { for (const [id, l] of this.items) if (!ids.has(id)) { l.el.remove(); this.items.delete(id); } }
}
