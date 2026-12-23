// What St. Jude itself saw of it: which of its cameras covers a place, and what the operator had on the two screens just then. The line is
// only ever written on the tape of whoever sat there. Everybody else gets the picture and no line, because nobody told them.
import * as THREE from 'three';
import type { WorldInit } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';
import { atDesk } from '../ui/Watch';
import type { Stage } from './Stage';
import type { Cut } from './Tape';

/** How far away the middle of each picture is and how high above the floor, as in world/jude/Cctv.ts. The last two of the sixteen never had a proper line. */
const REACH = [15.6, 13.9, 9.4, 11.2, 31.8, 22.2, 13.0, 10.1, 18.9, 15.7, 5.0, 19.4, 10.0, 23.6], AIM = 0.9, CATWALK = 14;
/** Seconds round the moment that the camera has the picture, and the moments in them at which the subject should be seen. */
export const BEFORE = 1.3, AFTER = 1.4;
const LOOKS = [0, -1.1, -0.55, 0.6, 1.2], ENOUGH = 3, FAR = 30, EDGE = 0.92;
export const LENS = 58;

export interface Fixed { n: number; at: THREE.Vector3; to: THREE.Vector3; line: string }
const name = (n: number) => `CAM ${String(n).padStart(2, '0')}`, _p = new THREE.Vector3();

export function hung(w: WorldInit, n: number): { at: THREE.Vector3; to: THREE.Vector3 } | null {
  const m = w.landmarks.find(l => l.key === `cam_${String(n).padStart(2, '0')}`); if (!m) return null; const f = new THREE.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw)), at = new THREE.Vector3().fromArray(m.p), to = at.clone().addScaledVector(f, REACH[n - 1]);
  to.y = (n === CATWALK ? 4 : 0) + AIM; return { at: at.addScaledVector(f, 0.34), to };
}
/** The camera that has the subject in its picture, a dead one or one without power never. Null: the tape stays as it always was. */
export function covering(cut: Cut, stage: Stage, moment: number): Fixed | null {
  const w = cut.world; if (w?.map_id !== 'st_jude' || !cut.snaps.length) return null; let now = cut.snaps[0], watch = null; for (const s of cut.snaps) { if (s.tick > moment && watch) break; if (s.tick <= moment) now = s; watch = s.match.watch ?? watch; }
  if (!watch || (watch.flags & 1) !== 0) return null; const mine = cut.desk, own = !!mine && (mine[0] > 0 || mine[1] > 0);
  const path = LOOKS.map(t => { let k = cut.snaps[0]; for (const s of cut.snaps) if (s.tick <= moment + t * TICK_HZ) k = s; const p = k.players.find(p => p.id === cut.subject); return p ? new THREE.Vector3(p.p[0], p.p[1] + (p.downed || p.dead ? 0.45 : 1.3), p.p[2]) : null; }); if (!path[0]) return null;
  const eye = new THREE.PerspectiveCamera(LENS, 16 / 9, 0.12, FAR); let best: Fixed | null = null, top = 0;
  for (let n = 1; n <= REACH.length; n++) {
    if (watch.cams >> (n - 1) & 1) continue; const v = hung(w, n); if (!v) continue; eye.position.copy(v.at); eye.lookAt(v.to); eye.updateMatrixWorld(true); const far = v.at.distanceTo(path[0]); if (far > FAR) continue;
    let seen = 0; for (const p of path) { if (p) { _p.copy(p).project(eye); if (Math.abs(_p.x) < EDGE && Math.abs(_p.y) < EDGE && _p.z < 1 && stage.sees(v.at, p)) { seen++; continue; } } if (p === path[0]) break; }
    // One that was up on the desk is worth more than a better one that was not.
    const k = seen < ENOUGH ? 0 : seen + (own && mine.includes(n) ? 10 : 0) + 1 / (1 + far); if (k > top) { top = k; best = { n, ...v, line: '' }; }
  }
  if (best && own) {
    if (mine.includes(best.n)) best.line = `ON SCREEN: ${mine.filter(n => n > 0).map(name).join(', ')}`;
    // Two can stand at the desk, and each only knows what they had up themselves.
    else if (now.players.filter(p => p.connected && atDesk(p)).length < 2) best.line = `NOBODY WAS WATCHING ${name(best.n)}`;
  }
  return best;
}
