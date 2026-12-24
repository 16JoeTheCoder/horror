// Something breathes on the lens. The frost creeps in from the edge, whatever does it stands behind it, and V wipes the glass clean. Sometimes it is still there.
import * as THREE from 'three';
import type { ArchetypeId } from '../../../../shared/protocol';
import { glass } from '../../fps/Glass';
import { ScareDriver } from '../scares/driver';
import type { Make } from './types';

/** Frost under which V means the magazine; seconds of the stroke, of the water it leaves, and of the face. The server hears of the wipe at once; for HUSH seconds what it still says about frost is old. */
const LEAST = 0.05, STROKE = 0.52, DRY = 1.6, BLINK = 0.17, HUSH = 0.9;
const FACES: readonly ArchetypeId[] = ['seamstress', 'confessor', 'hollow'];
export const make: Make = stage => {
  let hush = 0, face = false, seed = 1; const off = () => { glass.frost = glass.shape = glass.wet = hush = 0; glass.wipe = -1; face = false; };
  /** The ears have it from the same event, see audio/events/phantoms.ts. */
  const stroke = () => { if (glass.wipe < 0) { glass.wipe = 0; hush = STROKE + HUSH; } };
  return {
    clear: off,
    event(e) { if (e.kind !== 'lens_breath' || e.target !== stage.id || !stage.fps.alive) return; if (e.wiped && glass.frost > LEAST) stroke(); if (e.face) { face = true; seed++; } },
    key(code) {
      const me = stage.me; if (code !== 'KeyV' || !me || stage.mode !== 'playing' || !stage.fps.alive || (me.frost <= LEAST || hush > 0) && glass.wipe < 0) return false;
      stage.input.take('KeyV'); if (glass.wipe < 0) { glass.frost = Math.max(glass.frost, me.frost); stage.send({ type: 'LensWipe' }); stroke(); } return true;
    },
    update(dt) {
      const me = stage.me; if (!me || !stage.fps.alive) { if (glass.frost || glass.wipe >= 0 || glass.wet) off(); return; }
      hush = Math.max(0, hush - dt); glass.wet = glass.wet < 0.01 ? 0 : glass.wet * Math.exp(-dt * 3.2 / DRY);
      if (glass.wipe >= 0) {
        glass.wipe += dt / STROKE; if (face && glass.wipe > 0.62) { face = false; ScareDriver.one?.glimpse(FACES[seed % FACES.length], seed * 7 + stage.id, BLINK); }
        if (glass.wipe >= 1) { glass.wipe = -1; glass.frost = glass.shape = 0; glass.wet = 1; } return;
      }
      const want = hush > 0 ? 0 : me.frost; glass.frost += (want - glass.frost) * (1 - Math.exp(-(want > glass.frost ? 7 : 3) * dt)); if (glass.frost < 0.004 && !want) glass.frost = 0;
      // It is only there once the glass is white enough to show it, and it leans in.
      glass.shape = THREE.MathUtils.smoothstep(glass.frost, 0.35, 0.95); if (face && hush <= 0) face = false;
    },
  };
};
