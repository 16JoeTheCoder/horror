// Camp Endless in two quiet lines at the bottom of the picture, and a few words at dusk and dawn.
import type { MatchSnap, PlayerSnap } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';
import { cls, h, show, text } from './dom';

const NIGHTS = design.survival.max_nights, BOSS = design.survival.boss_every, TIERS = design.survival.campfire_cost.length, KEY = 'horror.night';
/** Seconds: how long an announcement stands, how long new scrap is pointed out, and when the clock starts to matter. */
const STAND = 5.5, FRESH = 2.2, HURRY = 10;
let best = -1;
/** The last night this browser has lived to see begin. 0 = never played. */
export function bestNight(): number {
  if (best < 0) { try { best = Math.max(0, Math.floor(Number(localStorage.getItem(KEY))) || 0); } catch { best = 0; } }
  return best;
}
function reached(night: number) { if (night <= bestNight()) return; best = night; try { localStorage.setItem(KEY, String(night)); } catch { /* storage blocked: it holds until the page closes */ } }
/** What stands under the number of a night that brings one of them: every second one. */
const THEM = ['IT WALKS THROUGH WALLS', 'DOT IS BACK', 'NINE PEOPLE, ONE BODY', 'BOTH OF THEM'];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export class SurvivalHud {
  private when = h('b'); private left = h('span'); private scrap = h('span'); private more = h('em'); private fire = h('span');
  private lines = h('div', { class: 'lines' }, h('div', {}, this.when, this.left), h('div', {}, this.scrap, this.more, this.fire));
  private title = h('b'); private body = h('span'); private call = h('div', { class: 'turn', role: 'status', hidden: true }, this.title, this.body);
  readonly root = h('div', { class: 'survival' }, this.call, this.lines);
  /** What the lines say now, as numbers: the strings are only written when one of them changes. */
  private a = NaN; private b = NaN; private had = -1; private gain = 0; private gainTill = 0; private callTill = 0; private shuts = -1;

  /** Every frame of a survival match. */
  update(m: MatchSnap, me: PlayerSnap): void {
    const now = performance.now() / 1000, dark = m.stage === 'night', sec = Math.ceil(m.timer), a = (sec * 64 + m.enemies_left) * 64 + m.night * 2 + (dark ? 1 : 0);
    if (a !== this.a) {
      this.a = a; if (dark) reached(m.night); cls(this.when, 'soon', !dark && sec <= HURRY);
      text(this.when, dark ? `NIGHT ${m.night}  DAWN ${clock(sec)}` : `NIGHT ${m.night} IN ${clock(sec)}`);
      text(this.left, !dark ? '' : m.enemies_left === 0 ? 'none here' : `${m.enemies_left} left`);
    }
    if (me.scrap !== this.had) { if (this.had >= 0 && me.scrap > this.had) { this.gain = (now < this.gainTill ? this.gain : 0) + me.scrap - this.had; this.gainTill = now + FRESH; text(this.more, `+${this.gain}`); } this.had = me.scrap; }
    show(this.more, now < this.gainTill);
    const need = m.goal - m.progress, b = (me.scrap * 256 + need) * 8 + m.campfire;
    if (b !== this.b) { this.b = b; text(this.scrap, `${me.scrap} scrap`); text(this.fire, m.goal <= 0 ? 'fire full' : `fire ${m.campfire}/${TIERS}, needs ${need}`); }
    if (this.shuts >= 0) { if (dark) this.shuts = -1; else if (sec !== this.shuts) { this.shuts = sec; text(this.body, `CRYPTS SHUT IN ${sec}`); } }
    if (this.callTill && now > this.callTill) { this.callTill = 0; show(this.call, false); }
  }

  /** The `wave` event. By day `night` is the one that is coming. */
  wave(night: number, day: boolean): void {
    text(this.title, day ? 'DAWN' : night > NIGHTS ? `NIGHT ${night}. YOU COULD HAVE LEFT` : `NIGHT ${night} OF ${NIGHTS}`);
    text(this.body, day ? 'REPAIR AND FIND SCRAP' : night % BOSS === 0 ? THEM[Math.min(THEM.length, night / BOSS) - 1] : 'HOLD UNTIL DAWN');
    this.shuts = -1; this.stand(STAND);
  }
  /** The `bell` event of Camp Endless: ten seconds, and it counts them. */
  bell(): void { text(this.title, 'THE BELL'); text(this.body, 'CRYPTS SHUT SOON'); this.shuts = 0; this.stand(STAND); }
  private stand(sec: number) { show(this.call, false); void this.call.offsetWidth; show(this.call, true); this.callTill = performance.now() / 1000 + sec; }
}
