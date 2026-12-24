// The cameras on the whole screen: the desk of St. Jude (16) and the console in the chapel of Gallows Hill (6 poles). E opens it, E and Q or the
// mouse buttons go round, Escape leaves. While it is open no key and no button reaches anything else.
import * as THREE from 'three';
import type { GameEvent, InteractInit, PlayerSnap, PoleSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { Input } from '../fps/Input';
import type { StJude } from '../world/StJude';
import { cls, h, show, text } from '../ui/dom';
import { settings } from '../ui/Settings';
import { CAMS, camLabel, jude as shift, lockedFor } from '../ui/Watch';
import { REDLINE } from '../../../shared/redline';
import { Poles } from '../world/Poles';
import { HillFeed } from './HillFeed';
import { Picture } from './Picture';

export interface DeskView { me: PlayerSnap; feet: THREE.Vector3; camera: THREE.PerspectiveCamera; watch: WatchSnap | null; alive: boolean }
/** Metres from the console to open it and to be sent away from it, how squarely one has to look at it (cosine), and how near its own glass shows a picture. */
const NEAR = 2.2, AWAY = 2.7, FACING = 0.5, LIVE = 7;
/** Milliseconds after Escape in which no pause menu comes up, whatever the browser does with the mouse. */
const HUSH = 250;
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class SecurityDesk {
  readonly root = h('div', { class: 'fulldesk', hidden: true }); gentle = false; open = false;
  /** No pause menu before this time (performance.now()): Esc has just left the desk. Infinity = until the mouse is back, for Esc took it. */
  hushUntil = 0;
  onCams: (a: number, b: number) => void = () => {}; onFlood: (cam: number) => void = () => {}; onOpen: () => void = () => {};
  /** Something moved in front of a camera, and whoever hears it is at the console. */
  onPing: () => void = () => {};
  /** What is on the screen, 1 to 16 or 1 to 6. */ cam = 1;
  readonly hill: Poles; readonly feed: HillFeed; private pic: Picture;
  private place: InteractInit | null = null; /** Every console of the map, and the cameras this one shows; null = all. */ private places: InteractInit[] = []; private only: readonly number[] | null = null; private count = 0; private at = false; private hp = 0; private t = 0; private snow = 1; private view: DeskView | null = null; private live = false; private left = 0; private feet = new THREE.Vector3();
  private name = h('b'); private num = h('span', { class: 'num' }); private motion = h('em', { hidden: true }, 'MOTION'); private fault = h('strong', { hidden: true }); private keys = h('div', { class: 'legend' }); private row = h('div', { class: 'cams' }); private dots: HTMLElement[] = []; private lamp = h('div', { class: 'lamp', hidden: true });

  /** lens: called with true before and false after a security picture is drawn (Haunters.lens). */
  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private input: Input, private jude: StJude, lens: (feed: boolean, cam: number) => void) {
    this.pic = new Picture(scene); this.hill = new Poles(scene, this.pic.glass); this.feed = new HillFeed(scene, renderer, lens); jude.cctv.lens = lens; this.pic.uniforms.tRaw.value = this.feed.out.texture;
    this.root.append(h('div', { class: 'title' }, this.num, this.name, this.motion), this.fault, this.row, this.lamp, this.keys);
    // E is asked for here before it is a roll. One press is one key down: held keys never arrive, so the E that opens is not also a step to the next.
    const was = input.desk; input.desk = c => (c === 'KeyE' && this.reached() ? (lockedFor() || this.enter(), true) : was?.(c) ?? false);
    // Most browsers keep Escape to themselves and only take the mouse away. Then this is how one hears of it.
    document.addEventListener('pointerlockchange', () => { if (input.locked) { if (this.hushUntil === Infinity) this.hushUntil = 0; } else if (this.open) this.leave(true); else if (performance.now() < this.hushUntil) this.hushUntil = Infinity; });
    addEventListener('keydown', e => { if (e.code === 'Escape' && !e.repeat && !this.open && this.hushUntil === Infinity && performance.now() - this.left > HUSH) this.hushUntil = 0; }); // a second Escape means the menu
    addEventListener('blur', () => { if (this.hushUntil === Infinity) this.hushUntil = 0; });
  }

  build(w: WorldInit): void {
    this.clear(); this.hill.clear(); this.hill.build(w); this.places = w.interacts.filter(t => t.kind === 'console'); this.place = this.places[0] ?? null; this.only = null; this.count = w.map_id === 'st_jude' ? CAMS.length - 1 : this.hill.list.length; this.cam = 1; this.snow = 1;
    this.dots = Array.from({ length: this.count }, (_, i) => h('i', {}, String(i + 1))); this.row.replaceChildren(...this.dots); this.compile();
  }
  /** Now, and not when somebody first presses E: both sides of the picture, in the target the game draws into. */
  private compile() { const q = this.pic.quad, was = this.renderer.getRenderTarget(); q.visible = true; this.renderer.setRenderTarget(this.feed.out); this.renderer.compile(q, new THREE.PerspectiveCamera(), this.scene); this.renderer.setRenderTarget(was); q.visible = false; }
  poles(list: readonly PoleSnap[]): void { this.hill.set(list); }
  event(e: GameEvent): void {
    if (e.kind !== 'pole') return; const p = this.hill.list.find(p => p.id === e.id); if (!p) return;
    if (e.what === 'motion') { p.snap.alert = Math.max(p.snap.alert, 1.5); if (this.open || this.at) this.onPing(); }
    if (e.what === 'smash') { p.snap.sabotaged = true; this.hill.burst(e.id); if (e.id === this.cam) this.snow = 1; } if (e.what === 'fixed') p.snap.sabotaged = false;
  }
  /** Every frame of a match. */
  update(dt: number, v: DeskView): void {
    this.view = v; this.t += dt; this.feet.copy(v.feet); this.hill.gentle = this.gentle; if (!this.open && this.places.length > 1) this.pick(v.feet); const t = this.place, d = t ? Math.hypot(v.feet.x - t.p[0], v.feet.z - t.p[2]) : Infinity, high = t ? Math.abs(v.feet.y + 1 - t.p[1]) < 2 : false; this.at = d < NEAR && high; this.live = !!t && d < LIVE && high && this.hill.list.length > 0;
    // What hurts you gets your eyes back.
    if (this.open && (!v.alive || d > AWAY || v.me.grabbed_by !== 0 || v.me.carried_by !== 0 || v.me.hp < this.hp - 0.5)) this.leave(false); this.hp = v.me.hp;
    const see = this.open || this.live ? this.cam : 0; this.hill.update(dt, v.camera.position, this.jude.here ? 0 : see); if (!see) return;
    const u = this.pic.uniforms, p = this.hill.list[this.cam - 1], soft = this.gentle; let snow = 0, live = 1, off = '';
    if (this.jude.here) { const c = this.jude.cctv.big; snow = c.snow; live = c.live; off = live < 0.5 ? 'NO POWER' : snow > 0.9 && c.dead ? 'NO SIGNAL' : ''; u.flood.value = 0; }
    else if (p) { const s = p.snap; if (s.sabotaged) off = 'SMASHED'; const want = s.sabotaged || this.feed.of !== p.id ? 1 : 0; this.snow += THREE.MathUtils.clamp(want - this.snow, -dt * (soft ? 1.6 : 6), dt * (soft ? 1.6 : 14)); snow = this.snow; u.flood.value = p.lit; }
    u.time.value = Math.floor(this.t * (soft ? 2 : 15)) % 977; u.calm.value = soft ? 1 : 0; u.snow.value = snow; u.live.value = live; u.alert.value = p && p.snap.alert > 0 && !off ? soft ? 0.7 : 0.5 + 0.5 * Math.sin(this.t * 9) : 0; u.aspect.value = v.camera.aspect;
    if (this.open) this.label(p?.snap ?? null, off, v.watch);
  }
  /** Renders at most one camera picture. Right before the frame is drawn. */
  feeds(dt: number): void { const p = this.hill.list[this.cam - 1]; if ((this.open || this.live) && p && !this.jude.here && !p.snap.sabotaged) this.feed.render(dt, p); }
  /** Whenever the game changes its mode, also right after `build`: what belongs to the world stays. */
  clear(): void { if (this.open) this.shut(); this.feed.clear(); this.view = null; this.live = this.at = false; this.hushUntil = 0; this.cam = 1; this.snow = 1; }

  /** The nearest of several consoles. Those of the outposts of Sector-9 show three cameras. */
  private pick(at: THREE.Vector3) {
    let best = Infinity; for (const t of this.places) { const d = (t.p[0] - at.x) ** 2 + (t.p[2] - at.z) ** 2; if (d < best) { best = d; this.place = t; } }
    const m = /^monitor_(\d)$/.exec(this.place!.key); this.only = m ? REDLINE.monitors[Number(m[1])] : null; if (this.only && !this.only.includes(this.cam)) this.cam = this.only[0];
  }
  /** Stands before the console and looks at it, roughly. */
  private reached(): boolean {
    const v = this.view, t = this.place; if (this.open || !v || !t || !this.count || !this.at || !v.alive || v.me.locker || v.me.vehicle || v.me.grabbed_by || v.me.carried_by || v.me.core) return false;
    _d.set(0, 0, -1).applyQuaternion(v.camera.quaternion).setY(0).normalize(); _v.set(t.p[0] - this.feet.x, 0, t.p[2] - this.feet.z); return _v.length() < 0.45 || _v.normalize().dot(_d) > FACING;
  }
  private enter() {
    this.open = true; this.hp = this.view!.me.hp; this.hushUntil = 0; this.input.release(); this.input.view = { key: c => this.key(c), button: b => this.step(b === 2 ? 1 : b === 0 ? -1 : 0) }; this.onOpen(); this.turn();
    this.pic.quad.visible = true; show(this.root, true); this.root.parentElement?.classList.toggle('atdesk', true); const hint = (k: string, s: string) => h('span', {}, h('kbd', {}, k), s);
    this.keys.replaceChildren(hint(`LMB/${settings.keyName('KeyQ')}`, 'Prev'), hint(`RMB/${settings.keyName('KeyE')}`, 'Next'), ...(this.jude.here ? [] : [hint(settings.keyName('Space').toUpperCase(), 'Light')]), hint('ESC', 'Exit'));
  }
  private key(c: string): boolean {
    if (/^Digit[123]$/.test(c)) return false; // a vote or an excuse, wherever you sit
    if (c === 'Escape') this.leave(true); else if (c === 'KeyE') this.step(1); else if (c === 'KeyQ') this.step(-1); else if (c === 'Backslash') return false; // the microphone is always yours
    else if (c === 'Space' && !this.jude.here) { const s = this.hill.list[this.cam - 1]?.snap; if (s && !s.sabotaged && s.flood <= 0 && s.flood_cd <= 0) this.onFlood(this.cam); } return true;
  }
  private step(by: number) { if (!by || lockedFor()) return; const l = this.only; this.cam = l ? l[(l.indexOf(this.cam) + by + l.length) % l.length] : (this.cam - 1 + by + this.count) % this.count + 1; this.turn(); }
  private turn() { this.snow = this.gentle ? this.snow : 1; this.onCams(this.cam, 0); if (this.jude.here) { this.jude.cctv.full = this.cam; this.pic.uniforms.tRaw.value = this.jude.cctv.big.picture; } else this.pic.uniforms.tRaw.value = this.feed.out.texture; }
  /** Straight back into the game. asked: with Escape, and that has taken the mouse or is about to: no menu until the player clicks. */
  private leave(asked: boolean) { this.shut(); this.left = performance.now(); this.onCams(shift.cams[0], shift.cams[1]); if (asked) this.hushUntil = this.input.locked ? performance.now() + HUSH : Infinity; }
  private shut() { this.open = false; this.input.view = null; this.input.release(); this.jude.cctv.full = 0; this.pic.uniforms.tRaw.value = this.feed.out.texture; this.pic.quad.visible = false; show(this.root, false); this.root.parentElement?.classList.toggle('atdesk', false); }

  private label(s: PoleSnap | null, off: string, w: WatchSnap | null) {
    text(this.num, `CAM ${String(this.cam).padStart(2, '0')}`); text(this.name, this.jude.here ? camLabel(this.cam) : this.hill.list[this.cam - 1]?.label ?? ''); const moves = !!s && s.alert > 0 && !off; show(this.motion, moves); cls(this.root, 'moves', moves); cls(this.root, 'calm', this.gentle);
    // The one thing only a screen can tell: in what order the three switches of wing B go, as they hang there.
    const order = this.jude.here && !off.startsWith('NO P') ? this.jude.cctv.order : ''; const shut = this.jude.here ? lockedFor() : 0; cls(this.root, 'shut', shut > 0); text(this.fault, shut ? `DESK LOCKED  ${shut}` : order ? `SWITCHES  ${order}` : off); show(this.fault, !!(shut || order || off));
    this.dots.forEach((e, i) => { show(e, !this.only || this.only.includes(i + 1)); const p = this.hill.list[i]?.snap, dead = this.jude.here ? !!w && (w.cams >> i & 1) === 1 || i >= 14 : !!p?.sabotaged; cls(e, 'on', i + 1 === this.cam); cls(e, 'dead', dead); cls(e, 'hot', !!p && p.alert > 0 && !dead); });
    const lit = s ? s.flood > 0 ? `LIGHT ${Math.ceil(s.flood)}` : s.flood_cd > 0 ? `LIGHT IN ${Math.ceil(s.flood_cd)}` : '' : ''; text(this.lamp, lit); show(this.lamp, !!lit && !off);
  }
}
