// Chalk on the walls. Key 5 writes, held it turns to the next sign. What none of you has written is crimson, and nobody asks.
import * as THREE from 'three';
import { CHALK_RANGE } from '../../../../shared/constants';
import type { ChalkGlyph, MarkSnap } from '../../../../shared/protocol';
import type { Make, Stage } from '../../horror/events/types';
import { RAPIER } from '../../physics/World';
import { Hint, handsFree, sound } from './gear';

const ALL: readonly ChalkGlyph[] = ['arrow', 'cross', 'safe', 'behind', 'empty', 'back'], OURS: readonly ChalkGlyph[] = ['arrow', 'cross', 'safe'], NAME: Partial<Record<ChalkGlyph, string>> = { arrow: 'ARROW', cross: 'CROSS', safe: 'SAFE' };
/** Marks that can be seen at once, size of one in metres, how far it stands off the wall, and seconds of holding until the next sign, then until each one after it. */
const MAX = 128, WIDE = 0.64, HIGH = 0.32, OFF = 0.006, HOLD = 0.25, NEXT = 0.6;
/** Pixels of one cell. Left column a hand with time, right column something else. */
const W = 384, H = 192;
const WHITE = new THREE.Color(0.86, 0.82, 0.62), BLOOD = new THREE.Color(0.42, 0.012, 0.010);
/** What a wall is to a hand: the world and shut doors. Never crates, panes or people. */
const WALLS = ((4 << 16) | 1) >>> 0;
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
/** Distance and normal of the first wall, null = none within `max`. For a key press, not for a frame. */
export function wall(s: Stage, o: { x: number; y: number; z: number }, dx: number, dy: number, dz: number, max: number) {
  ray.origin.x = o.x; ray.origin.y = o.y; ray.origin.z = o.z; ray.dir.x = dx; ray.dir.y = dy; ray.dir.z = dz; const h = s.phys?.world.castRayAndGetNormal(ray, max, true, undefined, WALLS); return h ? { d: h.timeOfImpact, n: h.normal } : null;
}

function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = W * 2; c.height = H * ALL.length; const g = c.getContext('2d')!; let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
  // Several passes that never quite meet; `wild` breaks the line and throws it about.
  const line = (pts: readonly (readonly [number, number])[], wild: boolean) => {
    for (let p = 0; p < (wild ? 4 : 5); p++) { const j = wild ? 9 : 3; g.globalAlpha = wild ? 0.75 : 0.42; g.lineWidth = wild ? 2 + rnd() * 7 : 9 - p; g.beginPath();
      for (let i = 0; i + 1 < pts.length; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = wild ? 7 : 5; for (let k = i ? 1 : 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t + (rnd() - 0.5) * j, y = ay + (by - ay) * t + (rnd() - 0.5) * j; if ((i || k) && !(wild && rnd() < 0.10)) g.lineTo(x, y); else g.moveTo(x, y); } } g.stroke(); }
  };
  const word = (t: string, wild: boolean) => {
    g.font = `700 ${t.length > 5 ? 96 : 112}px 'Barlow Condensed', 'Arial Narrow', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = (W - 60) / t.length;
    for (let i = 0; i < t.length; i++) for (let p = 0; p < (wild ? 4 : 2); p++) { g.save(); g.translate(30 + w * (i + 0.5) + (rnd() - 0.5) * (wild ? 14 : 3), H / 2 + (rnd() - 0.5) * (wild ? 34 : 5)); g.rotate((rnd() - 0.5) * (wild ? 0.34 : 0.05)); if (wild) g.scale(1, 1.15 + rnd() * 0.35); g.globalAlpha = wild ? 0.65 : 0.6; g.lineWidth = wild ? 2 + rnd() * 3 : 4; g.strokeText(t[i], 0, 0); g.restore(); }
  };
  ALL.forEach((k, row) => [false, true].forEach((wild, col) => {
    g.save(); g.beginPath(); g.rect(col * W + 3, row * H + 3, W - 6, H - 6); g.clip(); g.translate(col * W, row * H); const m = W / 2, y = H / 2;
    if (k === 'arrow') { line([[m - 125, y], [m + 120, y]], wild); line([[m + 55, y - 60], [m + 125, y], [m + 55, y + 60]], wild); }
    else if (k === 'back') { line([[m + 125, y], [m - 120, y]], wild); line([[m - 55, y - 60], [m - 125, y], [m - 55, y + 60]], wild); }
    else if (k === 'cross') { line([[m - 70, y - 70], [m + 70, y + 70]], wild); line([[m + 70, y - 70], [m - 70, y + 70]], wild); } else word(k.toUpperCase(), wild);
    if (wild) for (let i = 0; i < 6; i++) { const x = 40 + rnd() * (W - 80), a = y + rnd() * 30; line([[x, a], [x + (rnd() - 0.5) * 6, a + 20 + rnd() * 45]], true); } // it has run
    // The wall is rough: the chalk only sits on what stands out of it.
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { const r = 0.6 + rnd() * 1.7; g.globalAlpha = 0.35 + 0.6 * rnd(); g.fillRect(rnd() * W, rnd() * H, r * (1 + rnd() * 2), r); }
    g.restore();
  }));
  // White on a pale wall is nothing: every stroke has rubbed the dirt around it dark.
  const d = document.createElement('canvas'), o = d.getContext('2d')!; d.width = c.width; d.height = c.height; o.shadowColor = 'rgba(14,12,10,.9)'; o.shadowBlur = 9; o.drawImage(c, 0, 0); o.drawImage(c, 0, 0); o.shadowBlur = 0; o.shadowColor = 'transparent'; o.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(d); t.anisotropy = 4; return t;
}

export const make: Make = stage => {
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2), quad = new THREE.PlaneGeometry(WIDE, HIGH); quad.setAttribute('aCell', cell);
  const mat = new THREE.MeshLambertMaterial({ map: atlas(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); mat.name = 'chalk';
  mat.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;').replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = ( vMapUv + aCell ) * vec2( 0.5, ${(1 / ALL.length).toFixed(6)} );`); }; mat.customProgramCacheKey = () => 'chalk';
  const mesh = new THREE.InstancedMesh(quad, mat, MAX); mesh.name = 'chalk'; mesh.setColorAt(0, WHITE); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; stage.scene.add(mesh);
  const hint = new Hint(stage.ui, 'chalk-hint'), eye = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), m = new THREE.Matrix4(); let glyph = 0, held = -1, turned = false, wait = 0;
  const draw = (list: readonly MarkSnap[]) => {
    const from = Math.max(0, list.length - MAX), n = list.length - from; for (let i = 0; i < n; i++) {
      const k = list[from + i], wild = k.by === 0; z.fromArray(k.n).normalize(); y.set(0, 1, 0).addScaledVector(z, -z.y); if (y.lengthSq() < 1e-4) y.set(0, 0, 1); y.normalize(); x.crossVectors(y, z);
      // Never two at the same angle, never two in the same plane.
      const a = (((k.id * 0.618) % 1) - 0.5) * (wild ? 0.34 : 0.10), s = wild ? 1.35 : 1, c = Math.cos(a) * s, q = Math.sin(a) * s, ux = x.x, uy = x.y, uz = x.z; x.multiplyScalar(c).addScaledVector(y, q); y.multiplyScalar(c); y.x -= ux * q; y.y -= uy * q; y.z -= uz * q;
      m.makeBasis(x, y, z).setPosition(k.p[0] + z.x * (OFF + i * 2e-5), k.p[1] + z.y * OFF, k.p[2] + z.z * (OFF + i * 2e-5)); mesh.setMatrixAt(i, m); mesh.setColorAt(i, wild ? BLOOD : WHITE); cell.setXY(i, wild ? 1 : 0, ALL.length - 1 - Math.max(0, ALL.indexOf(k.glyph)));
    }
    mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = cell.needsUpdate = true;
  };
  const stamp = () => {
    const me = stage.me; if (!me || !stage.world) return; if (me.chalk <= 0) { hint.say('NO CHALK LEFT', 1.4); return; } const d = stage.fps.aimDir, h = wall(stage, stage.fps.hand(eye), d.x, d.y, d.z, CHALK_RANGE);
    if (!h || Math.abs(h.n.y) > 0.5) { hint.say('NO WALL IN REACH', 1.2); return; } const px = eye.x + d.x * h.d, py = eye.y + d.y * h.d, pz = eye.z + d.z * h.d;
    // A door takes the sign with it when it opens, so it takes none.
    for (const b of stage.world.breakables) if ((b.kind === 'door' || b.kind === 'shutter') && Math.hypot(px - b.p[0], pz - b.p[2]) < b.half[0] + 0.1 && py > b.p[1] - 0.1 && py < b.p[1] + 2 * b.half[1] + 0.1) { const s = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = px - b.p[0], dz = pz - b.p[2]; if (Math.abs(dx * c - dz * s) < b.half[0] + 0.02 && Math.abs(dx * s + dz * c) < b.half[2] + 0.06) { hint.say('NOT ON A DOOR', 1.2); return; } }
    stage.send({ type: 'Chalk', p: [px, py, pz], n: [h.n.x, h.n.y, h.n.z], glyph: OURS[glyph] }); sound(stage, null, 0.5, 0.16, (s, to) => { for (let i = 0; i < 3; i++) s.burst(to, 'bandpass', 3400 + i * 500, 2400, 0.09, 0.8, 2.2, { delay: i * 0.12, attack: 0.02 }); });
  };
  return {
    clear() { mesh.count = 0; mesh.visible = false; held = -1; hint.hide(); },
    snapshot(s) { if (s.marks && s.phase === 'playing') draw(s.marks); },
    key(code) { if (code !== 'Digit5' || !handsFree(stage)) return false; held = 0; turned = false; wait = HOLD; return true; },
    update(dt) {
      hint.update(dt); if (held < 0) return; if (!handsFree(stage)) { held = -1; return; }
      if (!stage.input.held('Digit5')) { held = -1; if (!turned) stamp(); return; }
      if ((held += dt) >= wait) { turned = true; wait += NEXT; glyph = (glyph + 1) % OURS.length; } if (turned) hint.say(`CHALK: ${NAME[OURS[glyph]]}`, 0.9);
    },
  };
};
