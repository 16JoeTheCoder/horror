// CS19: the drone over the squad is the map. The same scene in the same frame, from another lens (checkstones/CS19_ARCH.md, section 1).
// One camera swap, one 2D overlay, no second target, no new programs. What the overlay is told: beacons and players, nothing else.
import * as THREE from 'three';
import type { BeaconSnap, DroneSnap, PlayerSnap, Snapshot, WorldInit } from '../../../shared/protocol';
import type { Feature, Make } from '../horror/events/types';
import { heightAt } from '../world/terrain';

/** The overlay is given these two lists and nothing else: it cannot tag a monster because it never sees one. */
export interface OverlayInput { beacons: readonly BeaconSnap[]; players: readonly PlayerSnap[] }
export interface DroneState { open: boolean; zoom: number; at: [number, number]; marks: number; squad: number; torn: number }
export type DroneFeature = Feature & { readonly state: DroneState };

/** What only the player's eye needs, as in cctv/HillFeed.ts. Never a lamp: their number is compiled into every shader. */
const NEVER = /^(motes|dust|mist|tracers|thrown|rain|fog|screen|pipe arcs|casters|debris|embers|eyeshine|cam17|beacons)/;
/** Thin air from 62 m up: trees stand out and the ground can be read. */
const FOG = 0.014;
/** Vertical field of view at 1x; zoom is optical, only this number changes. */
const BASE_FOV = 58;
/** The lens stays within this many metres of the drone. */
const REACH = 90;
/** Metres a second on WASD at 1x, divided by the zoom. */
const PAN = 52;
const MIN_ZOOM = 1, MAX_ZOOM = 6;
const MARK_R = 30;
const FONT = "'Barlow Condensed', 'Arial Narrow', sans-serif";
const AMBER = '#ffb45e', BLUE = '#74d2ff', PALE = 'rgb(198 238 226 / .78)', FAINT = 'rgb(198 238 226 / .27)', INK = 'rgb(3 8 12 / .78)', HOT = '#ffd98a';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const fovOf = (z: number) => 2 * Math.atan(Math.tan(BASE_FOV * Math.PI / 360) / z) * 180 / Math.PI;

export const make: Make = stage => {
  let world: WorldInit | null = null, lastDrone: DroneSnap | null = null, beacons: readonly BeaconSnap[] = [], squadList: readonly PlayerSnap[] = [];
  let open = false, bent = false, justOpened = false, zoom = 1, wantZoom = 1, torn = 0, swatT = 0, marks = 0, squad = 0;
  const pos = new THREE.Vector3(0, 62, 0), off = { x: 0, z: 0 }, want = { x: 0, z: 0 }, target = new THREE.Vector3();
  const eye = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.06, 220);
  const _v = new THREE.Vector3(), _cv = new THREE.Vector3(), _ground = new THREE.Vector3();
  const labels = document.getElementById('labels');
  const cv = document.createElement('canvas'); cv.className = 'drone'; cv.dataset.qa = 'drone'; cv.hidden = true; cv.setAttribute('aria-hidden', 'true'); cv.style.pointerEvents = 'none'; stage.ui.append(cv);
  const ink = cv.getContext('2d')!;
  const keys = new Set<string>();
  const hits: { x: number; y: number; wx: number; wz: number }[] = [];
  let left: { x: number; y: number; cx: number; cy: number } | null = null, right: { x: number; y: number } | null = null;
  let prevView: typeof stage.input.view = null;
  // Saved for unbend(): the bodycam's camera and the scene around it, bit for bit.
  const saveP = new THREE.Vector3(), saveQ = new THREE.Quaternion(), saveUp = new THREE.Vector3(); let saveFov = 44, saveNear = 0.06, saveFar = 220, fogWas = 0, vmWas = true;
  let leaving: THREE.Object3D[] = [], hid: THREE.Object3D[] = [], viewers: { at: THREE.Vector3; was: THREE.Vector3 }[] = [], sortedUntil = 0;
  let beamMesh: THREE.InstancedMesh | null = null, beamWas: Float32Array | null = null, beamThick = 0;
  /** The torch cones are drawn in the scene: thin the air in front of them and lift them so they read from 62 m. */
  const beamsOn = () => {
    const b = stage.scene.getObjectByName('beams') as THREE.InstancedMesh | undefined; if (!b) return;
    const mat = b.material as THREE.ShaderMaterial, u = mat.uniforms?.uThick; beamMesh = b; if (u) { beamThick = u.value as number; u.value = FOG; }
    const col = b.instanceColor, n = Math.min(b.count, col ? col.count : 0); if (col && n > 0) { beamWas = new Float32Array(n * 3); const a = col.array as Float32Array; for (let i = 0; i < n * 3; i++) { beamWas[i] = a[i]; a[i] *= 3.2; } col.needsUpdate = true; } else beamWas = null;
  };
  const beamsOff = () => {
    const b = beamMesh; if (!b) return; const mat = b.material as THREE.ShaderMaterial, u = mat.uniforms?.uThick; if (u) u.value = beamThick;
    const col = b.instanceColor; if (beamWas && col) { const a = col.array as Float32Array; for (let i = 0; i < beamWas.length && i < a.length; i++) a[i] = beamWas[i]; col.needsUpdate = true; }
    beamWas = null; beamMesh = null;
  };
  const groundAt = (x: number, z: number) => world ? heightAt(world, x, z) : 0;
  const clampReach = (x: number, z: number): [number, number] => { const d = Math.hypot(x, z); return d > REACH ? [x * REACH / d, z * REACH / d] : [x, z]; };
  const dronePos = (out: THREE.Vector3) => {
    if (lastDrone && (lastDrone.p[0] || lastDrone.p[1] || lastDrone.p[2])) return out.fromArray(lastDrone.p);
    // Before the first tick of a story (the opening film) the server has not hung it yet: 62 m over the middle of the living squad.
    const up = squadList.filter(p => p.connected && !p.dead), n = up.length;
    if (n) { out.set(0, 0, 0); for (const p of up) { out.x += p.p[0] / n; out.y += p.p[1] / n; out.z += p.p[2] / n; } out.y += 62; }
    else if (stage.me) out.set(stage.me.p[0], stage.me.p[1] + 62, stage.me.p[2]);
    else out.set(0, 62, 0);
    return out;
  };

  const sortScene = () => {
    sortedUntil = performance.now() / 1000 + 2; leaving.length = 0; viewers.length = 0;
    const dark = (o: THREE.Object3D) => { let ok = true; o.traverse(c => { if ((c as THREE.Light).isLight) ok = false; }); return ok; };
    stage.scene.traverse(o => { if (NEVER.test(o.name) && dark(o)) leaving.push(o); const v = (o as unknown as { viewer?: THREE.Vector3 }).viewer; if (v?.isVector3) viewers.push({ at: v, was: new THREE.Vector3() }); });
  };

  const canOpen = () => stage.mode === 'playing' && !!world && !!lastDrone && lastDrone.down <= 0 && !stage.desk.open;
  const setUi = (on: boolean) => { cv.hidden = !on; cv.style.pointerEvents = on ? 'auto' : 'none'; stage.ui.classList.toggle('drone-open', on); if (labels) labels.style.visibility = on ? 'hidden' : ''; };
  const view = { key(code: string): boolean { if (code === 'KeyM' || code === 'Escape') { close(true); return true; } return true; }, button(_b: number) { /* window listeners carry drags and clicks */ }, cursor: true };

  function openDrone() {
    if (open || !canOpen()) return;
    prevView = stage.input.view; stage.input.view = view;
    open = true; justOpened = true; keys.clear(); left = right = null; hits.length = 0;
    dronePos(pos); off.x = off.z = want.x = want.z = 0; zoom = wantZoom = 1; torn = 0; swatT = 0;
    if (document.pointerLockElement) document.exitPointerLock?.();
    sortedUntil = 0; sortScene(); setUi(true);
    stage.send({ type: 'Drone', open: true });
  }
  function close(tell = true, swat = false) {
    if (!open) return;
    open = false; keys.clear(); left = right = null; hits.length = 0;
    if (stage.input.view === view) stage.input.view = prevView; prevView = null;
    stage.ui.classList.remove('drone-open'); if (labels) labels.style.visibility = '';
    torn = 0; stage.pass.droneTear = 0; stage.pass.drone = 0;
    if (tell) stage.send({ type: 'Drone', open: false });
    if (swat) { swatT = 0.8; cv.hidden = false; cv.style.pointerEvents = 'none'; }
    else { swatT = 0; cv.hidden = true; cv.style.pointerEvents = 'none'; }
  }

  // Input while the screen belongs to the drone: wheel zooms, left drag boxes a zoom, left click flies to a marker,
  // right drag pans, WASD pans, M or Escape leaves.
  addEventListener('keydown', e => { if (!open) return; keys.add(e.code); });
  addEventListener('keyup', e => { keys.delete(e.code); });
  addEventListener('blur', () => keys.clear());
  addEventListener('mousedown', e => { if (!open) return; if (e.button === 0) left = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY }; else if (e.button === 2) right = { x: e.clientX, y: e.clientY }; });
  addEventListener('mousemove', e => {
    if (!open) return;
    if (left) { left.cx = e.clientX; left.cy = e.clientY; }
    if (right) {
      const mpp = worldPerPixel(), dx = e.clientX - right.x, dy = e.clientY - right.y; right.x = e.clientX; right.y = e.clientY;
      const [x, z] = clampReach(want.x + dx * mpp, want.z + dy * mpp); want.x = x; want.z = z; off.x = x; off.z = z;
    }
  });
  addEventListener('mouseup', e => {
    if (!open) return;
    if (e.button === 0 && left) {
      const l = left; left = null; if (Math.hypot(l.cx - l.x, l.cy - l.y) >= 8) boxZoom(l.x, l.y, l.cx, l.cy); else clickAt(l.x, l.y);
    } else if (e.button === 2) right = null;
  });
  addEventListener('wheel', e => { if (!open || !e.deltaY) return; e.preventDefault(); wantZoom = clamp(wantZoom * Math.exp(-e.deltaY * 0.0012), MIN_ZOOM, MAX_ZOOM); }, { passive: false });

  function worldPerPixel() {
    const alt = Math.max(1, eye.position.y - _ground.y), fov = fovOf(zoom) * Math.PI / 180;
    return 2 * alt * Math.tan(fov / 2) / Math.max(1, innerHeight);
  }
  function boxZoom(x0: number, y0: number, x1: number, y1: number) {
    const W = innerWidth, H = innerHeight, bw = Math.max(12, Math.abs(x1 - x0)), bh = Math.max(12, Math.abs(y1 - y0)), mpp = worldPerPixel();
    const [x, z] = clampReach(want.x + ((x0 + x1) / 2 - W / 2) * mpp, want.z + ((y0 + y1) / 2 - H / 2) * mpp); want.x = x; want.z = z;
    wantZoom = clamp(Math.max(zoom, zoom * Math.min(W / bw, H / bh)), MIN_ZOOM, MAX_ZOOM);
  }
  function clickAt(x: number, y: number) {
    let best: { x: number; y: number; wx: number; wz: number } | null = null, bd = MARK_R * Math.max(0.7, Math.min(innerWidth / 1920, innerHeight / 1080));
    for (const h of hits) { const d = Math.hypot(h.x - x, h.y - y); if (d <= bd) { bd = d; best = h; } }
    if (!best) return;
    const [wx, wz] = clampReach(best.wx - pos.x, best.wz - pos.z); want.x = wx; want.z = wz;
  }

  function project(x: number, y: number, z: number, out: { x: number; y: number; clamped: boolean }, k: number) {
    _v.set(x, y, z); _cv.copy(_v).applyMatrix4(eye.matrixWorldInverse);
    let sx: number, sy: number;
    if (_cv.z < -0.2) { _v.project(eye); sx = (_v.x * 0.5 + 0.5) * innerWidth; sy = (0.5 - _v.y * 0.5) * innerHeight; }
    else { const len = Math.hypot(_cv.x, _cv.y) || 1; sx = innerWidth / 2 + (_cv.x / len) * innerWidth; sy = innerHeight / 2 - (_cv.y / len) * innerHeight; }
    const mx = 74 * k, top = 112 * k, bot = 68 * k;
    out.clamped = sx < mx || sx > innerWidth - mx || sy < top || sy > innerHeight - bot;
    out.x = clamp(sx, mx, innerWidth - mx); out.y = clamp(sy, top, innerHeight - bot);
  }
  const _where = { x: 0, y: 0, clamped: false };

  function drawOverlay(W: number, H: number, dpr: number, atx: number, atz: number, gy: number, time: number) {
    ink.setTransform(dpr, 0, 0, dpr, 0, 0); ink.clearRect(0, 0, W, H);
    const k = Math.max(0.6, Math.min(W / 1920, H / 1080)); ink.lineJoin = 'round'; ink.textBaseline = 'middle';
    const line = (w: number, style: string) => { ink.lineWidth = w * k; ink.strokeStyle = style; };
    // Frame: corners, a hairline box and edge ticks. The bodycam pass adds the scanlines.
    line(1.5, FAINT); ink.strokeRect(28 * k, 28 * k, W - 56 * k, H - 56 * k);
    line(3, PALE); const c = 28 * k, a = 26 * k;
    for (const [x, y, sx, sy] of [[c, c, 1, 1], [W - c, c, -1, 1], [c, H - c, 1, -1], [W - c, H - c, -1, -1]] as const) { ink.beginPath(); ink.moveTo(x + sx * a, y); ink.lineTo(x, y); ink.lineTo(x, y + sy * a); ink.stroke(); }
    line(1, FAINT); for (let i = 0; i <= 20; i++) { const y = 28 * k + (H - 56 * k) * i / 20, len = (i % 5 === 0 ? 12 : 6) * k; ink.beginPath(); ink.moveTo(28 * k, y); ink.lineTo(28 * k + len, y); ink.moveTo(W - 28 * k, y); ink.lineTo(W - 28 * k - len, y); ink.stroke(); }
    // Compass tape, north up (the map is drawn as from above, never mirrored).
    const cx = W / 2, cy = 74 * k, half = 150 * k, px = half / 90, heading = 0;
    line(1.2, PALE); ink.beginPath(); ink.moveTo(cx - half, cy); ink.lineTo(cx + half, cy); ink.stroke();
    const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    ink.textAlign = 'center'; ink.font = `700 ${15 * k}px ${FONT}`;
    for (let d = Math.floor((heading - 90) / 15) * 15; d <= heading + 90; d += 15) {
      const x = cx + (d - heading) * px; if (x < cx - half || x > cx + half) continue; const big = d % 45 === 0, deg = ((d % 360) + 360) % 360;
      line(big ? 2 : 1.2, big ? PALE : FAINT); ink.beginPath(); ink.moveTo(x, cy); ink.lineTo(x, cy - (big ? 12 : 7) * k); ink.stroke();
      if (names[deg]) { ink.fillStyle = HOT; ink.fillText(names[deg], x, cy - 28 * k); }
      else if (big) { ink.fillStyle = FAINT; ink.fillText(String(deg).padStart(3, '0'), x, cy - 24 * k); }
    }
    line(2, HOT); ink.beginPath(); ink.moveTo(cx, cy - 5 * k); ink.lineTo(cx - 6 * k, cy - 15 * k); ink.lineTo(cx + 6 * k, cy - 15 * k); ink.closePath(); ink.stroke();
    // Altitude and drone id, top left.
    ink.textAlign = 'left'; ink.fillStyle = PALE; ink.font = `700 ${16 * k}px ${FONT}`; ink.fillText('UAV-01', 52 * k, 72 * k);
    const alt = Math.max(0, pos.y - gy); ink.fillStyle = HOT; ink.font = `700 ${28 * k}px ${FONT}`; ink.fillText(`ALT ${String(Math.round(alt)).padStart(3, '0')} M`, 52 * k, 104 * k);
    ink.fillStyle = PALE; ink.font = `700 ${16 * k}px ${FONT}`; ink.fillText(`GROUND ${String(Math.round(atx)).padStart(4, ' ')} ${String(Math.round(atz)).padStart(4, ' ')}`, 52 * k, 130 * k);
    // Battery and link, top right.
    const bat = clamp(lastDrone?.battery ?? 1, 0, 1), bx = W - 52 * k, by = 96 * k;
    ink.textAlign = 'right'; ink.fillStyle = PALE; ink.font = `700 ${17 * k}px ${FONT}`; ink.fillText(`BAT ${Math.round(bat * 100)}%`, bx, by - 20 * k);
    line(1.6, PALE); ink.strokeRect(bx - 76 * k, by, 62 * k, 18 * k); ink.fillStyle = PALE; ink.fillRect(bx - 13 * k, by + 5 * k, 5 * k, 8 * k);
    ink.fillStyle = bat < 0.2 ? '#ff6b5e' : HOT; for (let i = 0; i < 5; i++) if (bat * 5 > i + 0.12) ink.fillRect(bx - 72 * k + i * 11.5 * k, by + 4 * k, 8 * k, 10 * k);
    ink.fillStyle = PALE; ink.font = `700 ${15 * k}px ${FONT}`; ink.fillText(`SIGNAL ${torn > 0.02 ? 'NOISE' : 'LOCK'}`, bx, by + 36 * k);
    // Zoom, bottom left: readout and a rail from 1x to 6x.
    const zx = 52 * k, zy = H - 66 * k; ink.textAlign = 'left'; ink.fillStyle = HOT; ink.font = `700 ${28 * k}px ${FONT}`; ink.fillText(`ZOOM ${zoom.toFixed(1)}X`, zx, zy - 18 * k);
    line(1.4, PALE); ink.beginPath(); ink.moveTo(zx, zy + 8 * k); ink.lineTo(zx + 170 * k, zy + 8 * k); ink.stroke();
    const zp = (Math.log(zoom) / Math.log(MAX_ZOOM)); ink.fillStyle = HOT; ink.fillRect(zx + zp * 170 * k - 2 * k, zy + 1 * k, 4 * k, 14 * k);
    line(1.2, FAINT); for (let i = 0; i <= 5; i++) { const x = zx + (i / 5) * 170 * k; ink.beginPath(); ink.moveTo(x, zy + 8 * k); ink.lineTo(x, zy + 14 * k); ink.stroke(); }
    // Centre reticle.
    line(1.5, FAINT); const rx = W / 2, ry = H / 2;
    ink.beginPath(); ink.moveTo(rx - 26 * k, ry); ink.lineTo(rx - 9 * k, ry); ink.moveTo(rx + 9 * k, ry); ink.lineTo(rx + 26 * k, ry); ink.moveTo(rx, ry - 26 * k); ink.lineTo(rx, ry - 9 * k); ink.moveTo(rx, ry + 9 * k); ink.lineTo(rx, ry + 26 * k); ink.stroke();
    ink.beginPath(); ink.arc(rx, ry, 3.5 * k, 0, 7); ink.stroke();
    // Zoom box while dragging.
    if (left && Math.hypot(left.cx - left.x, left.cy - left.y) > 4) {
      const x = Math.min(left.x, left.cx), y = Math.min(left.y, left.cy), w = Math.abs(left.cx - left.x), h = Math.abs(left.cy - left.y);
      line(2, HOT); ink.strokeRect(x, y, w, h); ink.fillStyle = 'rgb(255 217 138 / .08)'; ink.fillRect(x, y, w, h);
    }
    // Everything below is drawn from the overlay's own input: beacons and players, and nothing else.
    const input: OverlayInput = { beacons, players: squadList };
    hits.length = 0; marks = 0; squad = 0;
    ink.textAlign = 'left';
    for (const b of input.beacons) {
      project(b.p[0], b.p[1], b.p[2], _where, k); marks++;
      const x = _where.x, y = _where.y, r = 11 * k;
      line(2.4, AMBER); ink.beginPath(); ink.moveTo(x, y - r); ink.lineTo(x + r, y); ink.lineTo(x, y + r); ink.lineTo(x - r, y); ink.closePath(); ink.stroke();
      ink.fillStyle = 'rgb(255 180 94 / .22)'; ink.fill();
      if (_where.clamped) { line(1.6, AMBER); ink.beginPath(); ink.arc(x, y, r + 6 * k, 0, 7); ink.stroke(); }
      const label = b.label;
      ink.font = `700 ${20 * k}px ${FONT}`; const tw = ink.measureText(label).width, lx = clamp(x - tw / 2, 12 * k, W - tw - 12 * k), ly = y + (y > H - 110 * k ? -26 * k : 28 * k);
      ink.lineWidth = 4 * k; ink.strokeStyle = INK; ink.strokeText(label, lx, ly); ink.fillStyle = AMBER; ink.fillText(label, lx, ly);
      hits.push({ x, y, wx: b.p[0], wz: b.p[2] });
    }
    for (const p of input.players) {
      if (!p.connected) continue; squad++;
      const py = p.dead ? p.p[1] + 0.2 : p.p[1] + 1.0;
      project(p.p[0], py, p.p[2], _where, k);
      const x = _where.x, y = _where.y, mine = p.id === stage.id;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw); // screen: +X right, +Z down (north up)
      if (!p.dead && p.light) { // torch: a short warm cone down the heading
        const len = 30 * k, half = 0.42, nx = fz, nz = -fx;
        ink.fillStyle = 'rgb(255 220 150 / .20)'; ink.beginPath(); ink.moveTo(x, y);
        ink.lineTo(x + (fx * Math.cos(half) + nx * Math.sin(half)) * len, y + (fz * Math.cos(half) + nz * Math.sin(half)) * len);
        ink.lineTo(x + (fx * Math.cos(half) - nx * Math.sin(half)) * len, y + (fz * Math.cos(half) - nz * Math.sin(half)) * len);
        ink.closePath(); ink.fill();
        line(1.4, 'rgb(255 225 170 / .75)'); ink.beginPath(); ink.moveTo(x, y); ink.lineTo(x + fx * len * 0.6, y + fz * len * 0.6); ink.stroke();
      }
      if (p.dead) {
        line(3, 'rgb(120 170 200 / .8)'); ink.beginPath(); ink.moveTo(x - 8 * k, y - 8 * k); ink.lineTo(x + 8 * k, y + 8 * k); ink.moveTo(x + 8 * k, y - 8 * k); ink.lineTo(x - 8 * k, y + 8 * k); ink.stroke();
      } else {
        line(2.6, BLUE); ink.beginPath(); ink.arc(x, y, (mine ? 10 : 8.5) * k, 0, 7); ink.stroke();
        ink.fillStyle = 'rgb(116 210 255 / .20)'; ink.fill();
        line(2.8, BLUE); ink.beginPath(); ink.moveTo(x + fx * 11 * k, y + fz * 11 * k); ink.lineTo(x + fx * 21 * k, y + fz * 21 * k); ink.stroke();
        if (mine) { line(1.3, 'rgb(210 240 255 / .8)'); ink.beginPath(); ink.arc(x, y, 15 * k, 0, 7); ink.stroke(); }
        if (p.downed) { line(2, '#ff6b5e'); ink.beginPath(); ink.arc(x, y, 14 * k, 0, 7); ink.stroke(); }
        if (p.light) { ink.fillStyle = HOT; ink.beginPath(); ink.arc(x, y, 3 * k, 0, 7); ink.fill(); }
      }
      const name = p.name, fs = 19 * k; ink.font = `700 ${fs}px ${FONT}`; const tw = ink.measureText(name).width;
      const lx = clamp(x - tw / 2, 10 * k, W - tw - 10 * k), ly = clamp(y + (y > H - 100 * k ? -24 * k : 26 * k), 100 * k, H - 34 * k);
      ink.lineWidth = 4 * k; ink.strokeStyle = INK; ink.strokeText(name, lx, ly); ink.fillStyle = p.dead ? 'rgb(140 190 215 / .75)' : BLUE; ink.fillText(name, lx, ly);
      hits.push({ x, y, wx: p.p[0], wz: p.p[2] });
    }
    // Tearing: a thin bar that shakes with the noise the server sends; the picture itself is cut by the bodycam pass.
    if (torn > 0.03) {
      const bars = Math.round(2 + torn * 5), t = Math.floor(time * 20);
      for (let i = 0; i < bars; i++) {
        const r1 = Math.abs(Math.sin(t * 12.9898 + i * 78.233)) % 1, r2 = Math.abs(Math.sin(t * 4.1414 + i * 37.719)) % 1;
        const y = (0.1 + r2 * 0.8) * H, hgt = (2 + r1 * 10 * torn) * k; ink.fillStyle = `rgb(200 235 230 / ${0.06 + 0.16 * torn})`; ink.fillRect(((r1 * 0.6 - 0.3) * W * torn), y, W, hgt);
      }
    }
  }

  function drawSwat(dt: number) {
    const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ink.setTransform(dpr, 0, 0, dpr, 0, 0); ink.clearRect(0, 0, W, H);
    const p = clamp(1 - swatT / 0.8, 0, 1), a = Math.sin(Math.PI * p) ** 0.5;
    ink.save(); ink.translate(W * (0.12 + 0.76 * p), H * 0.5 + Math.sin(p * 3.2) * H * 0.05); ink.rotate(-0.42 + p * 0.5);
    ink.fillStyle = `rgb(2 5 7 / ${0.94 * a})`;
    ink.beginPath(); ink.ellipse(0, 0, W * 0.46, H * 0.085, 0, 0, 7); ink.fill(); // a blade across the lens
    ink.beginPath(); ink.ellipse(-W * 0.06, 0, W * 0.10, H * 0.16, 0, 0, 7); ink.fill(); // and the hub of it
    ink.fillStyle = `rgb(2 5 7 / ${0.7 * a})`; ink.beginPath(); ink.ellipse(W * 0.34, -H * 0.07, W * 0.16, H * 0.035, 0.3, 0, 7); ink.fill();
    ink.restore();
    if (dt > 0) { ink.fillStyle = `rgb(210 240 235 / ${0.10 * a})`; for (let i = 0; i < 10; i++) { const y = Math.abs(Math.sin(i * 91.7 + p * 30)) * H; ink.fillRect(0, y, W, 2); } }
  }

  function update(dt: number) {
    if (!open) {
      if (swatT > 0) { swatT -= dt; if (swatT <= 0) { swatT = 0; cv.hidden = true; cv.style.pointerEvents = 'none'; } else drawSwat(dt); }
      return;
    }
    if (!world || stage.mode !== 'playing' || !lastDrone || lastDrone.down > 0 || stage.desk.open) {
      if (lastDrone && lastDrone.down > 0) close(true, true); else close();
      return;
    }
    dronePos(target); if (justOpened) { pos.copy(target); justOpened = false; } else pos.lerp(target, 1 - Math.exp(-10 * dt));
    const tj = clamp(lastDrone.jam, 0, 1); torn += (tj - torn) * (1 - Math.exp(-8 * dt)); if (Math.abs(tj - torn) < 0.002) torn = tj;
    stage.pass.droneTear = torn;
    const kx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), kz = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    if (kx || kz) { const n = Math.hypot(kx, kz), sp = PAN / Math.max(0.5, zoom) * dt; const [x, z] = clampReach(want.x + kx / n * sp, want.z + kz / n * sp); want.x = x; want.z = z; }
    zoom += (wantZoom - zoom) * (1 - Math.exp(-12 * dt)); if (Math.abs(wantZoom - zoom) < 0.002) zoom = wantZoom;
    const ease = 1 - Math.exp(-13 * dt); off.x += (want.x - off.x) * ease; off.z += (want.z - off.z) * ease;
    const atx = pos.x + off.x, atz = pos.z + off.z, gy = groundAt(atx, atz); _ground.set(atx, gy, atz);
    const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    eye.position.set(pos.x, pos.y, pos.z); eye.up.set(0, 0, -1); eye.lookAt(_ground); eye.aspect = W / H; eye.fov = fovOf(zoom); eye.near = 0.06; eye.far = 220; eye.updateProjectionMatrix(); eye.updateMatrixWorld(true);
    drawOverlay(W, H, dpr, atx, atz, gy, performance.now() / 1000);
  }

  function bend(camera: THREE.PerspectiveCamera) {
    if (!open || !world) return;
    saveP.copy(camera.position); saveQ.copy(camera.quaternion); saveUp.copy(camera.up); saveFov = camera.fov; saveNear = camera.near; saveFar = camera.far;
    camera.position.copy(eye.position); camera.quaternion.copy(eye.quaternion); camera.up.copy(eye.up); camera.fov = eye.fov; camera.near = eye.near; camera.far = eye.far; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const fog = stage.scene.fog as THREE.FogExp2 | null; fogWas = fog?.density ?? 0; if (fog) fog.density = Math.min(fogWas, FOG);
    if (performance.now() / 1000 > sortedUntil) sortScene();
    hid.length = 0; for (const o of leaving) if (o.visible) { o.visible = false; hid.push(o); }
    for (const v of viewers) { v.was.copy(v.at); v.at.copy(_ground); }
    beamsOn();
    vmWas = stage.fps.vm.scene.visible; stage.fps.vm.scene.visible = false;
    stage.pass.drone = 1; stage.pass.droneTear = torn; bent = true;
  }
  function unbend(camera: THREE.PerspectiveCamera) {
    if (!bent) return; bent = false;
    camera.position.copy(saveP); camera.quaternion.copy(saveQ); camera.up.copy(saveUp); camera.fov = saveFov; camera.near = saveNear; camera.far = saveFar; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const fog = stage.scene.fog as THREE.FogExp2 | null; if (fog) fog.density = fogWas;
    beamsOff();
    for (const o of hid) o.visible = true; hid.length = 0;
    for (const v of viewers) v.at.copy(v.was);
    stage.fps.vm.scene.visible = vmWas;
    stage.pass.drone = 0; stage.pass.droneTear = 0;
  }

  const reset = () => {
    lastDrone = null; beacons = []; squadList = []; torn = 0; swatT = 0; marks = 0; squad = 0; hits.length = 0; keys.clear(); left = right = null; leaving.length = hid.length = viewers.length = 0; sortedUntil = 0; stage.pass.drone = 0; stage.pass.droneTear = 0;
  };
  const f: DroneFeature = {
    get state(): DroneState { return { open, zoom, at: [pos.x + off.x, pos.z + off.z], marks, squad, torn: open ? torn : 0 }; },
    build(w: WorldInit) { world = w; if (open) close(true); reset(); cv.hidden = true; cv.style.pointerEvents = 'none'; stage.ui.classList.remove('drone-open'); if (labels) labels.style.visibility = ''; },
    clear() {
      if (open) close(true); else { cv.hidden = true; cv.style.pointerEvents = 'none'; stage.ui.classList.remove('drone-open'); if (labels) labels.style.visibility = ''; }
      reset();
    },
    snapshot(s: Snapshot) {
      if (s.match.drone) lastDrone = s.match.drone;
      if (s.match.beacons) beacons = s.match.beacons;
      squadList = s.players.filter(p => p.connected);
      if (s.phase !== 'playing' && open) { close(); return; }
      if (open && lastDrone && lastDrone.down > 0) close(true, true);
    },
    key(code: string) {
      if (code === 'KeyM') { if (open) { close(); return true; } if (canOpen()) { openDrone(); return true; } return false; }
      if (code === 'Escape' && open) { close(); return true; }
      return false;
    },
    update(dt) { update(dt); },
    bend(camera) { bend(camera); },
    unbend(camera) { unbend(camera); },
    end() { if (open) close(true); },
  };
  return f;
};
