// Frozen by MAIN in CS03: what Interp hands to MonsterView, MonsterSfx and Disguise every frame.
import type { EnemyKind, EnemyState } from '../../../shared/protocol';

/** One monster as it should be drawn now. Objects are pooled: read them in the same frame, never keep them. */
export interface MonsterPose {
  id: number; kind: EnemyKind;
  /** Feet. */
  x: number; y: number; z: number; yaw: number;
  /** Horizontal speed in m/s, smoothed. Drives the gait. */
  speed: number;
  state: EnemyState; state_t: number;
  /** 0..1 */
  hp: number;
  /** Bit per severed part, in the order of game_design.json enemies[kind].limbs. */
  limbs: number;
  target: number;
  /** 1 on a mimic: The Extra. MonsterView skips it, Disguise draws it. */
  phase: number;
  /** 0..1 loudness of the dead teammate speaking through it (Dead Air); opens the jaw. App fills it in. */
  voice: number;
}
