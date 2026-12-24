// A way out for the one-shots of this folder: a volume, a place if there is one, and a clock that pulls the plug when the sound is over.
import type { Vec3 } from '../../../../shared/protocol';
import type { Stage } from '../../horror/events/types';
import { Spot } from '../Synth';

export class Outlet {
  private live = new Map<GainNode, { end: AudioNode; timer: ReturnType<typeof setTimeout> }>();
  constructor(private stage: Stage) {}
  /** Only a match makes these sounds, and only once the browser lets anything sound. */
  get on(): boolean { return this.stage.mode === 'playing' && this.stage.sfx.running; }
  /** p null, or the origin (the server had no place to name) = in your head. sec = how long it needs, a little generous. */
  at(p: Vec3 | null, vol: number, sec: number, ref = 6, rolloff = 1.1, max = 120): GainNode {
    const c = this.stage.sfx.ctx, to = this.stage.sfx.listener.getInput(), g = c.createGain(); let end: AudioNode = g; g.gain.value = vol;
    if (p && (p[0] || p[1] || p[2])) { const s = new Spot(c, to, ref, rolloff, max); s.move(p[0], p[1], p[2]); g.connect(s.panner); end = s.panner; } else g.connect(to);
    this.live.set(g, { end, timer: setTimeout(() => this.pull(g), sec * 1000 + 250) }); return g;
  }
  /** Break it off, without a click. */
  cut(g: GainNode | null): void { const l = g && this.live.get(g); if (!g || !l) return; clearTimeout(l.timer); const t = this.stage.sfx.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.015); l.timer = setTimeout(() => this.pull(g), 120); }
  private pull(g: GainNode) { const l = this.live.get(g); if (!l) return; this.live.delete(g); g.disconnect(); if (l.end !== g) l.end.disconnect(); }
  clear(): void { for (const g of [...this.live.keys()]) this.cut(g); }
}
