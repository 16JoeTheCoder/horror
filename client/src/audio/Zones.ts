// How a place sounds: what its walls give back, what they keep, and how much of the night gets in. Everything the game plays runs
// through here on its way to the master bus, voices too, so in the waterfall chamber nobody hears anybody, for real.
import type { ZoneInit, ZoneKind } from '../../../shared/protocol';
import { type Bus, Dial, filter, impulse } from './Synth';
import type { Sfx } from './Sfx';

/** hall, cave, tight: how much of each echo; open: how much of what sounds arrives at all; cut: Hz above which the air swallows it;
 *  beds: how much wind, rain and insects get in. */
type Place = ZoneKind | 'still';
interface Room { hall: number; cave: number; tight: number; open: number; cut: number; beds: number }
const AIR = 20000, ROOMS: Record<Place, Room> = {
  forest: { hall: 0, cave: 0, tight: 0, open: 1, cut: AIR, beds: 1 }, village: { hall: 0, cave: 0, tight: 0.05, open: 1, cut: AIR, beds: 0.92 },
  chapel: { hall: 0.27, cave: 0, tight: 0, open: 1, cut: 15000, beds: 0.30 }, crypt: { hall: 0.07, cave: 0.08, tight: 0.22, open: 1, cut: 9000, beds: 0.05 },
  trench: { hall: 0, cave: 0, tight: 0.20, open: 1, cut: 12000, beds: 0.55 }, cave: { hall: 0.04, cave: 0.29, tight: 0.05, open: 1, cut: 13000, beds: 0.06 },
  waterfall: { hall: 0, cave: 0.05, tight: 0, open: 0.09, cut: 850, beds: 0 }, dam: { hall: 0.18, cave: 0.05, tight: 0, open: 1, cut: 16000, beds: 1 },
  turbine: { hall: 0.10, cave: 0, tight: 0.03, open: 0.15, cut: 1700, beds: 0 },
  /** The turbine hall once nothing runs in it any more: every step comes back from the far wall. */
  still: { hall: 0.42, cave: 0, tight: 0.06, open: 1, cut: 15000, beds: 0 },
  mine: { hall: 0, cave: 0.30, tight: 0.22, open: 1, cut: 9000, beds: 0.03 },
};
/** St. Jude, by the key of the zone: its rooms are of kinds that sound right on other maps. No crickets in a morgue. */
const room = (hall: number, tight: number, cut = 15000, beds = 0.04, cave = 0): Room => ({ hall, cave, tight, open: 1, cut, beds });
const WARDS: Record<string, Room> = {
  hub: room(0.13, 0.05), autopsy: room(0.30, 0.05), cold: room(0.14, 0.16, 13000), crematorium: room(0.12, 0.10, 11000), isolation: room(0.25, 0.10), junction: room(0.16, 0.12), ward: room(0.20, 0.04), baths: room(0.44, 0, 16000), boilers: room(0.26, 0.05, 10000), vault: room(0.05, 0.26, 9000, 0, 0.05),
}, PASSAGE = room(0.14, 0.12, 13000);
/** Time constant of walking from one into the next: about half a second until it is there. */
const BLEND = 0.17;
const ZERO = () => 0, NAMES = ['hall', 'cave', 'tight'] as const;

/** Three echoes and an ear between `from` and `bus`. Runs on any context, so its sound can be measured offline. */
export class ZoneMix {
  private wet: Record<'hall' | 'cave' | 'tight', Dial>; private cut: Dial; private open: Dial; private loud: Dial; private beds: Dial | null;
  room: Room = ROOMS.forest;
  constructor(ctx: BaseAudioContext, from: AudioNode, bus: Bus, outside: GainNode | null = null) {
    const air = filter(ctx, 'lowpass', AIR, 0.4), open = ctx.createGain(), gain = (to: AudioNode, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    from.connect(air).connect(open).connect(bus.mix); this.cut = new Dial(ctx, air.frequency, BLEND, 20); this.open = new Dial(ctx, open.gain, BLEND, 0.004);
    const ir = {
      hall: impulse(ctx, 2.9, (t, s) => t < 0.012 + s * 0.005 ? 0 : Math.exp(-t * 2.3), t => 700 + 3600 * Math.exp(-t * 1.7), ZERO), // stone, high, a floor that is still tiled
      cave: impulse(ctx, 2.0, (t, s) => t < 0.02 ? 0 : Math.exp(-t * 3.4) * (1 + 1.6 * Math.exp(-(((t - 0.09 - s * 0.03) / 0.012) ** 2)) + 1.1 * Math.exp(-(((t - 0.21 + s * 0.04) / 0.02) ** 2))), t => 420 + 2300 * Math.exp(-t * 3), t => 0.012 * Math.exp(-t * 4) * Math.sin(t * 6.2832 * 74)), // rock at uneven distances
      tight: impulse(ctx, 0.55, t => t < 0.002 ? 0 : Math.exp(-t * 12), t => 380 + 2400 * Math.exp(-t * 14), t => 0.028 * Math.exp(-t * 9) * (Math.sin(t * 6.2832 * 118) + Math.sin(t * 6.2832 * 171))), // earth and boards within arm's reach
    };
    this.wet = {} as ZoneMix['wet']; for (const n of NAMES) { const v = ctx.createConvolver(), g = gain(bus.mix); v.normalize = false; v.buffer = ir[n]; open.connect(v).connect(g); this.wet[n] = new Dial(ctx, g.gain, BLEND, 0.004); }
    this.loud = new Dial(ctx, (bus.loud as GainNode).gain, BLEND, 0.01); this.beds = outside ? new Dial(ctx, outside.gain, BLEND, 0.01) : null;
  }
  /** Free to repeat every frame. dull 0..1 = cotton in the ears: a blast, or a steel door before them. mute = nothing arrives at all. */
  set(kind: Place | Room, dull = 0, mute = false) {
    const r = this.room = typeof kind === 'string' ? ROOMS[kind] : kind, cut = dull > 0.01 ? Math.min(r.cut, AIR * 0.028 ** dull) : r.cut, open = mute ? 0 : r.open * (1 - 0.45 * dull), fast = mute ? 0.012 : dull > this.was + 0.05 ? 0.02 : undefined; this.was = dull;
    for (const n of NAMES) this.wet[n].to(mute ? 0 : r[n], fast); this.cut.to(cut, fast); this.open.to(open, fast); this.loud.to(mute ? 0 : (0.35 + 0.65 * r.open) * (1 - 0.6 * dull), fast); this.beds?.to(r.beds);
  }
  private was = 0;
}

/** The smallest zone around a point, as `zones::at` on the server picks it. null = the woods. */
export function zoneAt(zones: readonly ZoneInit[], x: number, y: number, z: number): ZoneInit | null {
  let best: ZoneInit | null = null, size = Infinity;
  for (const o of zones) {
    const v = o.half[0] * o.half[1] * o.half[2]; if (v >= size) continue; const dx = x - o.p[0], dz = z - o.p[2], s = Math.sin(o.yaw), c = Math.cos(o.yaw);
    if (Math.abs(dx * c - dz * s) <= o.half[0] && Math.abs(dx * s + dz * c) <= o.half[2] && Math.abs(y - o.p[1]) <= o.half[1]) { best = o; size = v; }
  }
  return best;
}

export class ZoneSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { ZoneMix, zoneAt };
  readonly mix: ZoneMix; private zones: readonly ZoneInit[] = [];
  /** Where the ear is now, null = in the open. */
  here: ZoneInit | null = null;
  /** Dam.ts: the turbines stand still; and for three seconds after the breaker there is nothing at all. Gear.ts: how much cotton is in the ears, 0..1. Boss.ts: how low the air pressure is, which feels the same. */
  still = false; mute = false; dull = 0; press = 0;
  /** StJude.ts: the moment before a blow, in the booth. */
  hold = false; private jude = false;
  constructor(private sfx: Sfx) { sfx.listener.gain.disconnect(); this.mix = new ZoneMix(sfx.ctx, sfx.listener.gain, sfx.bus, sfx.outside); }
  build(zones: readonly ZoneInit[]) { this.zones = zones; this.here = null; this.jude = zones.some(z => z.key === 'autopsy'); }
  /** Every frame of a match, with the ear. */
  update(x: number, y: number, z: number): void { this.here = zoneAt(this.zones, x, y, z); const k = this.here?.kind ?? 'forest', ward = !this.jude ? undefined : this.here ? WARDS[this.here.key] : this.sfx.indoors(x, y, z) ? PASSAGE : undefined; this.mix.set(ward ?? (k === 'turbine' && this.still ? 'still' : k), Math.max(this.dull, this.press), this.mute || this.hold); }
  /** Back in the lobby. */
  clear() { this.here = null; this.still = this.mute = this.hold = false; this.dull = this.press = 0; this.mix.set('forest'); }
}
