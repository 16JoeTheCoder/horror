// The insects know first. The crickets are four patches around you, one to each side of the compass; the patch in which something
// stands and waits goes quiet, the others sing on. Nobody is told. Whoever listens can point at it. (Brainstorm B3.)
import type { EnemyKind, EnemyState } from '../../../shared/protocol';
import { Dial, Spot } from './Synth';

/** How near it has to be, metres, how far away the patches sing, and what is left of a patch that holds its breath. */
const NEAR = 20, FIELD = 12, LEFT = 0.06;
/** What hides counts, whoever it is; what already hunts makes its own noise. */
const WAITS: Partial<Record<EnemyState, true>> = { idle: true, stalk: true };
interface Seen { kind: EnemyKind; x: number; z: number; state: EnemyState; phase: number }

export class Insects {
  private patches: { gain: GainNode; dial: Dial; spot: Spot }[] = []; private quiet = [0, 0, 0, 0];
  constructor(private ctx: BaseAudioContext, out: AudioNode) {
    for (let i = 0; i < 4; i++) { const spot = new Spot(ctx, out, FIELD), gain = ctx.createGain(); spot.panner.panningModel = 'HRTF'; gain.connect(spot.panner); this.patches.push({ gain, dial: new Dial(ctx, gain.gain, 0.35, 0.02), spot }); }
  }
  /** One recording, four times over, each somewhere else in it: they never chirp together. */
  start(b: AudioBuffer) { this.patches.forEach((p, i) => { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = [1, 0.97, 1.035, 0.945][i]; s.connect(p.gain); s.start(0, b.duration * (i + Math.random()) / 4); }); }
  /** How silent each side is, 0..1: north (+z), east (-x), south, west. For the checks. */
  get hushed(): readonly number[] { return this.quiet; }

  /** Every frame, after the camera is final. */
  update(monsters: readonly Seen[], x: number, y: number, z: number): void {
    const q = this.quiet; q[0] = q[1] = q[2] = q[3] = 0;
    for (const m of monsters) {
      if (!WAITS[m.state] && !(m.phase >= 2 && m.phase <= 4)) continue; const dx = m.x - x, dz = m.z - z, d = Math.hypot(dx, dz); if (d > NEAR || d < 0.5) continue;
      const near = Math.min(1, (NEAR - d) / 6); // shared by the two patches it stands between, and only by them
      for (let i = 0; i < 4; i++) { const c = (i === 0 ? dz : i === 1 ? -dx : i === 2 ? -dz : dx) / d; q[i] = Math.max(q[i], near * Math.min(1, Math.max(0, c) * 1.45)); }
    }
    for (let i = 0; i < 4; i++) { const p = this.patches[i], a = i * Math.PI / 2; p.spot.move(x - Math.sin(a) * FIELD, y, z + Math.cos(a) * FIELD); p.dial.to(1 - (1 - LEFT) * q[i], q[i] > 0 ? 0.35 : 1.6); }
  }
}
