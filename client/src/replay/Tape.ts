// The last twelve seconds as they came off the wire, and up to three pieces of them that the server found worth keeping. Nothing is
// copied: a tape is a list of references to snapshots that were parsed anyway. It never leaves this page unless the player saves it.
import type { BlameStamp, BreakableSnap, GameEvent, Snapshot, StructureSnap, WorldInit } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';
import { jude } from '../ui/Watch';

const KEEP = 12 * TICK_HZ;
/** The moment itself, before the end of a tape (AFTER in highlights.rs). */
export const MOMENT = 2.5 * TICK_HZ;
export const TAPES = 3, MOST_BYTES = 20e6;
export type Highlight = Extract<GameEvent, { kind: 'highlight' }>;
/** The last lists of these that were sent. */
export interface Lists { breakables: readonly BreakableSnap[]; structures: readonly StructureSnap[] }
const take = (l: Lists, s: Snapshot) => { if (s.breakables) l.breakables = s.breakables; if (s.structures) l.structures = s.structures; }, NONE: Readonly<Lists> = { breakables: [], structures: [] };
export interface Said { tick: number; e: GameEvent }

export interface Cut {
  readonly slot: number; readonly from: number; readonly to: number; readonly subject: number; readonly reason: Highlight['reason'];
  readonly stamp: BlameStamp; readonly by: number; readonly level: number;
  /** The map it happened on: the lobby has loaded another one since. */
  readonly world: WorldInit | null;
  /** In order. Empty when this client was not there: then the programme shows snow for as long as the others watch the tape. */
  snaps: Snapshot[]; readonly events: Said[];
  /** What was broken and what was built when it began: a snapshot says so only when it changes. */
  readonly before: Lists;
  /** What this player had on the two screens of St. Jude at that moment; null = was not at the desk. */
  readonly desk: readonly [number, number] | null;
  /** Rough size in memory. */
  bytes: number;
  /** The server has been told that somebody saved it. */
  told: boolean;
}
/** Who somebody was, as the tape remembers them. */
export function nameOn(c: Cut, id: number): string { for (let i = c.snaps.length - 1; i >= 0; i--) { const p = c.snaps[i].players.find(p => p.id === id); if (p) return p.name; } return ''; }
/** Five snapshots, weighed as text; an object in memory is about as heavy as its JSON. */
function weigh(s: readonly Snapshot[]): number { let n = 0, k = 0; for (let i = 0; i < s.length; i += Math.max(1, Math.floor(s.length / 5))) { n += JSON.stringify(s[i]).length; k++; } return k ? n / k * s.length : 0; }

export class Tape {
  readonly cuts: (Cut | null)[] = [null, null, null];
  /** After a tape was put aside, or all of them were thrown out. */
  onChange?: () => void;
  private ring: Snapshot[] = []; private said: Said[] = []; private due: Highlight[] = []; private desk: { tick: number; a: number; b: number }[] = [];
  private w: WorldInit | null = null; private playing = false; private tick = 0;
  /** As it stood just before the ring begins. */
  private before: Lists = { ...NONE };

  /** Every WorldInit, before anything else sees it. */
  world(w: WorldInit): void { this.settle(); if (this.w && (this.w.map_id !== w.map_id || this.w.seed !== w.seed)) this.ring.length = this.said.length = 0; this.w = w; }

  /** Every snapshot, lobby or not. */
  snapshot(s: Snapshot): void {
    if (s.phase !== 'playing') { if (this.playing) { this.playing = false; this.settle(); this.ring.length = this.said.length = 0; } this.tick = s.tick; return; }
    if (!this.playing) { this.playing = true; this.before = { ...NONE }; this.ring.length = this.said.length = this.due.length = this.desk.length = 0; this.cuts.fill(null); this.onChange?.(); }
    if (s.tick < this.tick) { this.ring.length = this.said.length = 0; this.before = { ...NONE }; } // another room
    this.tick = s.tick; this.ring.push(s); while (this.ring[0].tick < s.tick - KEEP) take(this.before, this.ring.shift()!); while (this.said.length && this.said[0].tick < s.tick - KEEP) this.said.shift();
    const d = this.desk, [a, b] = jude.cams, last = d[d.length - 1]; if (!last || last.a !== a || last.b !== b || last.tick > s.tick) { if (last && last.tick > s.tick) d.length = 0; d.push({ tick: s.tick, a, b }); } while (d.length > 1 && d[1].tick < s.tick - KEEP) d.shift();
    if (this.due.length && this.due[0].tick_to <= s.tick) this.settle();
  }
  /** Every event, whatever mode the App is in. They come just before the snapshot of the same tick. */
  event(e: GameEvent): void {
    if (e.kind === 'highlight') { if (e.slot >= 0 && e.slot < TAPES) this.due.push(e); } else if (this.playing) this.said.push({ tick: this.tick + 1, e });
  }

  private settle() {
    for (const h of this.due) {
      const inside = (t: { tick: number }) => t.tick >= h.tick_from && t.tick <= h.tick_to, snaps = this.ring.filter(inside);
      // Somebody who joined in the middle of it has seen too little to call it a tape.
      if (snaps.length < 3 * TICK_HZ) snaps.length = 0;
      const before = { ...this.before }; for (const s of this.ring) { if (s.tick >= h.tick_from) break; take(before, s); }
      let desk: Cut['desk'] = null; for (const d of this.desk) if (d.tick <= h.tick_to - MOMENT) desk = d.a || d.b ? [d.a, d.b] : null;
      this.cuts[h.slot] = { slot: h.slot, from: h.tick_from, to: h.tick_to, subject: h.subject, reason: h.reason, stamp: h.stamp, by: h.by, level: h.level, world: this.w, desk, before, snaps, events: snaps.length ? this.said.filter(inside) : [], bytes: weigh(snaps), told: false };
    }
    if (!this.due.length) return; this.due.length = 0;
    // Half the pictures of the heaviest one, until they fit. Interp fills the gaps.
    for (let guard = 0; guard < 6 && this.bytes > MOST_BYTES; guard++) { const c = this.cuts.reduce((a, b) => (b?.bytes ?? 0) > (a?.bytes ?? 0) ? b : a)!; const odd = c.snaps[0]?.enemies ? 0 : 1; c.snaps = c.snaps.filter((_, i, a) => i % 2 === odd || i === a.length - 1); c.bytes = weigh(c.snaps); }
    this.onChange?.();
  }
  get bytes(): number { let n = 0; for (const c of this.cuts) n += c?.bytes ?? 0; return n; }
  clear(): void { this.cuts.fill(null); this.ring.length = this.said.length = this.due.length = this.desk.length = 0; this.playing = false; this.onChange?.(); }
}
