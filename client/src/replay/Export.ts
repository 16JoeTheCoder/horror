// Saves a tape as a video file on the player's own machine: the picture on the glass is read back into a canvas and the browser's own
// recorder films that. Nothing is sent anywhere; the server only hears that somebody kept one. No sound: a file with voices in it would
// need a yes from everybody who speaks.
import * as THREE from 'three';
import type { ClientMsg, ClipReason } from '../../../shared/protocol';
import { h, show, text } from '../ui/dom';
import type { Director } from './Director';
import { nameOn, type Cut } from './Tape';
import { H, W } from './Vhs';

const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'], RATE = 30;
const REASON: Record<Cut['reason'], ClipReason> = { death: 'death', limb: 'limb', crash: 'crash', grab: 'fear', guest: 'fear', boss: 'fear', fear: 'fear' };
const TITLE: Record<Cut['reason'], string> = { death: 'goes down', limb: 'comes apart', crash: 'is thrown clear', grab: 'is picked up', guest: 'trusted somebody', boss: 'and the big one', fear: 'sees something' };
const recorder = () => typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function' ? '' : TYPES.find(t => MediaRecorder.isTypeSupported(t)) ?? '';

/** How far from the glass one sits, how far to its left (the set then stands right of the middle, clear of the debrief), and how far below it one looks (clear of the bar). */
const SEAT = 1.2, ASIDE = 0.085, UNDER = 0.10, WALK = 1.1;
const _seat = new THREE.Vector3(), _aim = new THREE.Vector3(), _was = new THREE.Quaternion(), _off = new THREE.Vector3();

/** The shelf in the lobby: one line per tape, with a Save button where the browser can film, and a seat in front of the set. */
export class Shelf {
  readonly root = h('section', { class: 'shelf', 'aria-label': 'Tapes of the last match', hidden: true });
  /** The file of the last tape that was saved, for tests. */
  last: Blob | null = null;
  /** Sitting in front of the set. On after every match that left something to watch. */
  watching = false; private near = 0; private chair = h('button', { type: 'button', 'data-qa': 'watch', 'aria-pressed': 'false', onclick: () => this.sit(!this.watching) }, 'Watch');
  private type = recorder(); private busy: Cut | null = null; private rows: { cut: Cut; btn: HTMLButtonElement }[] = [];
  private wide: CanvasRenderingContext2D | null = null; private film: CanvasRenderingContext2D | null = null; private bytes = new Uint8Array(W * H * 4); private data: ImageData | null = null; private reading = false;

  constructor(private renderer: THREE.WebGLRenderer, private director: Director, private send: (m: ClientMsg) => void) {}

  /** Whenever the tapes change. */
  sync(cuts: readonly (Cut | null)[]): void {
    const list = cuts.filter((c): c is Cut => !!c && c.snaps.length > 0); this.rows = list.map(cut => ({ cut, btn: h('button', { type: 'button', 'data-qa': `save${cut.slot}`, 'aria-label': `Save tape ${cut.slot + 1} as a video`, hidden: !this.type, onclick: () => this.save(cut) }, 'Save') }));
    if (!list.length) this.sit(false); this.root.replaceChildren(this.chair, ...this.rows.map(r => h('div', {}, h('b', {}, `Tape ${r.cut.slot + 1}`), h('span', {}, `${nameOn(r.cut, r.cut.subject) || 'Somebody'} ${TITLE[r.cut.reason]}`), r.btn))); show(this.root, list.length > 0);
  }

  sit(on: boolean): void { this.watching = on; this.root.classList.toggle('sitting', on); text(this.chair, on ? 'Back to the fire' : 'Watch the tapes'); this.chair.setAttribute('aria-pressed', String(on)); }
  /** Every frame of the lobby, straight after `LobbyView.camera`: from there to the chair and back. */
  camera(cam: THREE.PerspectiveCamera, dt: number, screen: THREE.Object3D): void {
    this.near = THREE.MathUtils.clamp(this.near + (this.watching ? dt : -dt) / WALK, 0, 1); if (this.near === 0) return; const k = THREE.MathUtils.smoothstep(this.near, 0, 1), far = SEAT * Math.max(1, 1.5 / cam.aspect);
    screen.updateWorldMatrix(true, false); _off.set(-ASIDE * Math.min(1, cam.aspect / 1.6), -UNDER, 0); _seat.copy(_off).setZ(far).applyMatrix4(screen.matrixWorld); _aim.copy(_off).applyMatrix4(screen.matrixWorld);
    _was.copy(cam.quaternion); cam.position.lerp(_seat, k); cam.up.set(0, 1, 0); cam.lookAt(_aim); cam.quaternion.slerp(_was, 1 - k); cam.updateMatrixWorld(true);
  }

  private save(cut: Cut) {
    if (this.busy || !this.type) return; const canvas = (g: CanvasRenderingContext2D | null) => { if (g) return g; const c = document.createElement('canvas'); c.width = W; c.height = H; return c.getContext('2d', { alpha: false, willReadFrequently: false }); };
    const wide = this.wide = canvas(this.wide), film = this.film = canvas(this.film); if (!wide || !film) return; this.data ??= wide.createImageData(W, H); film.setTransform(1, 0, 0, -1, 0, H);
    let rec: MediaRecorder; const parts: Blob[] = [], stream = film.canvas.captureStream(RATE); try { rec = new MediaRecorder(stream, { mimeType: this.type, videoBitsPerSecond: 3_500_000 }); } catch { this.type = ''; for (const r of this.rows) show(r.btn, false); return; }
    let whole = false; this.busy = cut; this.label(); rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { for (const t of stream.getTracks()) t.stop(); this.busy = null; this.label(); if (whole && parts.length) this.keep(cut, new Blob(parts, { type: this.type.split(';')[0] })); };
    rec.onerror = () => { whole = false; if (rec.state !== 'inactive') rec.stop(); };
    this.director.onPicture = () => this.grab(); this.director.alone(cut, ok => { this.director.onPicture = undefined; whole = ok; if (rec.state !== 'inactive') rec.stop(); }); rec.start(1000);
  }
  /** One picture from the graphics card, without waiting for it. Its first line is the lowest one. */
  private grab() {
    if (this.reading) return; this.reading = true;
    this.renderer.readRenderTargetPixelsAsync(this.director.target, 0, 0, W, H, this.bytes).then(() => { if (this.busy && this.data) { this.data.data.set(this.bytes); this.wide!.putImageData(this.data, 0, 0); this.film!.drawImage(this.wide!.canvas, 0, 0); } }, () => undefined).finally(() => { this.reading = false; });
  }
  private keep(cut: Cut, file: Blob) {
    this.last = file; const url = URL.createObjectURL(file), a = h('a', { href: url, download: `pinefall-tape-${cut.slot + 1}-${cut.from}.${file.type.includes('mp4') ? 'mp4' : 'webm'}` }); a.click(); setTimeout(() => URL.revokeObjectURL(url), 20_000);
    if (!cut.told) { cut.told = true; this.send({ type: 'ClipCaptured', reason: REASON[cut.reason] }); }
  }
  private label() { for (const r of this.rows) { r.btn.disabled = this.busy !== null; text(r.btn, this.busy === r.cut ? 'Recording' : 'Save'); } }
}
