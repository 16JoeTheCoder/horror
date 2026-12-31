// The ones who were here before you, talking. They are tired, and a little wrong, and most of what they say is true.
// Which of them will be eaten, which will turn and which only wants to sit down is decided on the server and never told: the same lines,
// the same voice and the same pauses for all three. Which line it is follows from the event alone, so everybody in the squad hears the same.
import type { GameEvent, NpcSnap } from '../../../shared/protocol';
import type { Dread } from './Dread';
import type { Sfx } from './Sfx';
import { mouth, speak, type Speaker } from './Speech';
import { Spot, type Synth } from './Synth';

type Key = 'hello' | 'walk' | 'close' | 'odd' | 'thanks' | 'stay' | 'fact0' | 'fact1' | 'fact2' | 'fact3';
interface Person { voice: Speaker; lines: Record<Key, readonly string[]> }
/** By char_id. Written for STORY_BIBLE.md: dry, ordinary, never explaining. */
export const PEOPLE: Record<number, Person> = {
  3: { voice: { hz: 92, size: 0.94, breath: 0.38, rough: 0.5, rate: 0.82, flat: 0.35 }, lines: { // Hollis, under the chapel. Kept the bones in order
    hello: ['Mind your feet. They are in order down here.', 'I heard boots and thought, that is too many for one person. Good.', 'Hollis. I do the bones. Somebody has to put the names back.', 'You can lower that. There is nobody behind me. I checked twice.'],
    walk: ['There was one more skull this morning. I count them every morning.', 'The chapel bell has no rope. You will want to know that later.', 'I used to talk to them. Lately I let them finish.', 'It is louder up here. I had forgotten wind.', 'Same path out as in. That is not true of every night.'],
    close: ['Quiet now. Let it think we are furniture.', 'I put my hand on the wall and the wall was warm.', 'That was not one of ours.', 'Walk as if you were carrying something heavy. It helps.'],
    odd: ['Ah. So that is where the other one belongs.', 'I have miscounted. Give me a moment.', 'You go on. I will just put this right.', 'I never asked how many you were when you came.'],
    thanks: ['I had already chosen a shelf.', 'That is the second time today. Thank you for this one.', 'I will remember which of you that was.', 'My hands are steady. Look. They should not be.'],
    stay: ['All right. I am good at standing still.', 'I will keep the place for you.'],
    // The one question, and four answers to it. A person keeps to one of them.
    fact0: ['Forty-one of them. I count every morning.', 'Forty-one. Same as when you asked.'], fact1: ['Thirty-eight. It was thirty-eight this morning.', 'Thirty-eight skulls. I would know.'], fact2: ['Forty-four, with the small ones.', 'Forty-four. The small ones count.'], fact3: ['I never counted them.', 'Counted what? No. I never did that.'] } },
  4: { voice: { hz: 201, size: 1.12, breath: 0.26, rough: 0.16, rate: 1.08, flat: 0.15 }, lines: { // Prudence, at the landing. Waits for a boat
    hello: ['Are you the boat? No. You do not look like the boat.', 'Prudence. I have a ticket. I have shown it to everyone who came by.', 'Do not stand so near the water. It is not the depth.', 'Oh, a light. I had one. I lent it to someone who looked like me.'],
    walk: ['They said one hour. I have been very good about it.', 'The water went down on Tuesday and there were steps.', 'My sister is on the other side. She waves whenever I do.', 'I packed for a weekend. I have four left shoes.', 'Keep talking, please. It does not matter what about.'],
    close: ['Something stopped when we stopped.', 'Do not wave at it. It learned that from me.', 'Is that rain? Please say it is rain.', 'Nobody run. I ran last time.'],
    odd: ['That is my boat. You cannot see it from there.', 'She has stopped waving.', 'Hold my ticket. I shall not need it on the way.', 'I have been trying to tell you something for a while now.'],
    thanks: ['I screamed, did I not? I am so sorry.', 'You came back. Nobody comes back.', 'I still have the ticket. Look. Not even wet.', 'I would like to stand in the middle from now on.'],
    stay: ['Here? If you say so. You will come back?', 'I have waited before. I can do it again.'],
    // The one question, and four answers to it. A person keeps to one of them.
    fact0: ['My sister Agnes. She has the other ticket.', 'Agnes. I told you. My sister.'], fact1: ['My husband. He went ahead to hold the seats.', 'My husband has the other ticket.'], fact2: ['Nobody. I bought one ticket.', 'I came alone. One ticket.'], fact3: ['My brother. He is meeting me there.', 'My brother has it. He is waiting.'] } },
  5: { voice: { hz: 128, size: 1.04, breath: 0.2, rough: 0.28, rate: 1.0, flat: 0.3 }, lines: { // Bram, at the clinic. The night porter
    hello: ['Clinic is closed. That was a joke. Please come in.', 'Bram, night porter. Nobody relieved me, so it is still night.', 'If you are bleeding, use the left door. If it is not yours, the right.', 'Three beds, no patients. I still hear one of them turn over.'],
    walk: ['I locked up. I have the keys. I heard it open behind us anyway.', 'They sent a doctor. Then the doctor sent for a doctor.', 'I have not slept. I have been told that I have.', 'There is coffee in the back. I would not.', 'My name is on the list twice. Different handwriting.'],
    close: ['That is not how a person breathes. I would know.', 'Lights low. It comes to the ward that is lit.', 'Give it a minute. Most things pass in a minute.', 'I have wheeled that one out before.'],
    odd: ['Somebody is ringing for me.', 'That is my signature. I never signed that.', 'You should all lie down. You look tired.', 'Visiting hours are over, I am afraid.'],
    thanks: ['I shall need to write that down.', 'I have done that for others. It is worse from underneath.', 'No, no, I can walk. I always say that.', 'I owe you a coffee. Not that coffee.'],
    stay: ['I have stood outside worse doors.', 'Right here. I shall not move.'],
    // The one question, and four answers to it. A person keeps to one of them.
    fact0: ['Bed three. She talks in her sleep.', 'Bed three, as I said. Still talking.'], fact1: ['Bed one. By the window.', 'Bed one. She likes the window.'], fact2: ['All three were empty when I left.', 'Empty. All three. I made them myself.'], fact3: ['There are only two beds.', 'Two beds. There were always two.'] } },
  2: { voice: { hz: 104, size: 0.98, breath: 0.32, rough: 0.35, rate: 0.90, flat: 0.25 }, lines: { // Wade, Pinefall. He did the boats
    hello: ['Oh, good. People. I had stopped listening for people.', 'Don\'t shine that at me. Thank you. How many of you are there? No, don\'t count out loud.', 'You\'re late. That\'s all right. I didn\'t tell anybody when.', 'I\'m Wade. I do the boats. There\'s one boat. There was one boat.', 'Is it still Thursday? Don\'t worry about it.'],
    walk: ['I keep counting our footsteps. I get a different number.', 'My shoes are dry. I only noticed now.', 'There was a radio in there. It knew my name. I left it on, so it has company.', 'You walk like you know where you\'re going. I\'ll walk like that too.', 'I had a dog. Somebody out here still calls him.'],
    close: ['Do you hear that? No. Good. Neither do I.', 'Somebody should hold the door, when there\'s a door.', 'I remember this part. I don\'t know why I said that.', 'Stay near me a minute. It\'s nothing. Stay near me.'],
    odd: ['Oh. There it is.', 'Wait. Don\'t turn round yet.', 'I forgot something. Give me a second. I\'m just going to stand here.', 'You\'ve been very kind. I wanted to say it before.'],
    thanks: ['That was coming for me.', 'You didn\'t have to do that. People usually don\'t.', 'I\'d like to sit down. I won\'t. But I\'d like to.', 'Don\'t tell anybody I made that noise.'],
    stay: ['Okay. I\'ll stand here. Don\'t be long.', 'That\'s fine. Don\'t point it at me.'],
    // The one question, and four answers to it. A person keeps to one of them.
    fact0: ['Four boats went out. One came back.', 'One. Four went out, one came back.'], fact1: ['Two boats. Both came back, nobody in them.', 'Two went out. Both came back empty.'], fact2: ['No boats went out that night.', 'None. The lake was too high.'], fact3: ['Five went out. I helped push.', 'Five boats. My hands still hurt.'] } },
  1: { voice: { hz: 188, size: 1.16, breath: 0.22, rough: 0.12, rate: 1.0, flat: 0.45 }, lines: { // Odile, Site 09. The canteen
    hello: ['You\'re not the day shift.', 'Odile. Canteen. I was told to wait for the siren. It\'s been a while.', 'Close the door behind you. There isn\'t one. Close it anyway.', 'Good evening. Do you have a pass? I\'m joking. I don\'t have one either.', 'I heard you an hour ago. You only just got here. Never mind.'],
    walk: ['They crossed eight names off the board. I brought the chalk back.', 'The coffee\'s still warm. I\'ve stopped asking.', 'You get used to the hum. Then it stops, and you miss it.', 'I know the number of steps down here. It\'s one more today.', 'I ironed this collar on Sunday. I don\'t know which.', 'Nobody told me it was over. Is it over?'],
    close: ['We should be quicker. I can\'t say why.', 'Does my voice sound right to you? It\'s dry down here.', 'If somebody reads out a number, don\'t answer to it.', 'That light was on before. That one was off.'],
    odd: ['That\'s my number.', 'Stand still. Everybody stand still, please.', 'Oh, I see. It\'s now.', 'One moment. I\'ve got something in my ear.'],
    thanks: ['Thank you. I\'d put it in the log, but I burned the log.', 'You stayed. That isn\'t in the procedure.', 'That\'s twice today. Nobody wrote down the first one.', 'I\'ll be all right. I\'ve always said that.'],
    stay: ['All right. I\'ll wait for the siren.', 'I\'m used to waiting. Go on.'],
    // The one question, and four answers to it. A person keeps to one of them.
    fact0: ['Thirty-one for lunch. Eight didn\'t finish.', 'Thirty-one plates. I washed them all.'], fact1: ['Twelve. It was a quiet day.', 'Twelve for lunch, like I said.'], fact2: ['Nobody came. I cooked anyway.', 'Nobody. The soup is still there.'], fact3: ['Sixty. Two sittings.', 'Sixty, in two sittings.'] } },
};
/** Seconds between the event and the first word: whoever has just been saved needs a moment. */
const PAUSE: Record<Key, number> = { hello: 0.35, walk: 0.1, close: 0.1, odd: 0.25, thanks: 1.5, stay: 0.2, fact0: 0.5, fact1: 0.5, fact2: 0.5, fact3: 0.5 };
/** How long small talk waits for the woods to come back before it is dropped, how far a caption carries, and when the mouth that stopped goes on. */
const WAIT = 6, READ = 20, AFTER = 2.6, REST = 0.62;
/** clean, after = nobody is left who could be saying it, wrong = several are. */
export type How = 'clean' | 'after' | 'wrong';

/** A throat that has stopped choosing words. sec = how long it can go on for; it is meant to be cut off long before. */
export function scream(s: Synth, dst: AudioNode, v: Speaker, sec: number) {
  const o = s.gain(1, dst), r = Math.random; let at = 0; for (let i = 0; at < sec; i++) { const len = i ? 0.75 + r() * 0.4 : 1.05, up = i ? 1.9 + r() * 0.5 : 2.5, m = mouth(s, o, i ? 'e' : 'a', 'a', at, len, v.size * 1.08, 0.25);
    s.tone(m, 'sawtooth', v.hz * up * 0.78, v.hz * up, len, 0.75, { delay: at, attack: 0.05, hold: len * 0.6 }); s.tone(m, 'sawtooth', v.hz * up * 0.80, v.hz * up * 1.03, len, 0.40, { delay: at + 0.02, attack: 0.06, hold: len * 0.5 }); s.burst(m, 'bandpass', 1700, 2500, len, 0.55, 0.7, { delay: at, attack: 0.04, hold: len * 0.6 });
    at += len; s.burst(o, 'bandpass', 900, 1900, 0.15, 0.30, 1.4, { delay: at, attack: 0.1 }); at += 0.13; }
}
/** What ends it. */
export function torn(s: Synth, dst: AudioNode) {
  const o = s.gain(1, dst); s.burst(o, 'lowpass', 1500, 110, 0.17, 1.4, 0.8, { hold: 0.012 }); s.tone(o, 'sine', 112, 36, 0.25, 1.1); s.ticks(o, 11, 0.16, 700, 2700, 1, 6); s.burst(o, 'bandpass', 420, 1700, 0.24, 0.8, 5, { delay: 0.05, attack: 0.05 }); s.ticks(o, 6, 0.8, 340, 900, 0.5, 7, 0.3); s.tone(o, 'sine', 92, 44, 0.2, 0.9, { delay: 0.55 }); s.burst(o, 'lowpass', 520, 110, 0.22, 0.8, 0.8, { delay: 0.55 });
}
/** Breath that catches: it was close. */
export function sob(s: Synth, dst: AudioNode, v: Speaker) { const o = s.gain(1, dst); for (let i = 0; i < 4; i++) { const at = 0.08 + i * 0.3; s.burst(o, 'bandpass', 760, 1700, 0.11, 0.35, 1.5, { delay: at, attack: 0.08 }); const m = mouth(s, s.gain(2, o), 'x', 'u', at + 0.13, 0.15, v.size); s.tone(m, 'sawtooth', v.hz * 1.35, v.hz * 1.1, 0.15, 0.35 - i * 0.06, { delay: at + 0.13, attack: 0.03 }); } }
/** Their first words to you, by more of them than there were. Returns seconds. */
export function chorus(s: Synth, dst: AudioNode, text: string, v: Speaker): number {
  const one = { ...v, flat: 1, rough: 0.8 }, sec = speak(s, s.gain(0.8, dst), text, one); speak(s, s.gain(0.6, dst), text, { ...one, hz: v.hz * 1.06, size: v.size * 1.12 }, 0.035); speak(s, s.gain(0.7, dst), text, { ...one, hz: v.hz * 0.51, size: v.size * 0.78, breath: 0.6 }, 0.09);
  s.burst(dst, 'highpass', 2200, 3400, sec, 0.05, 0.7, { attack: 0.3, hold: sec * 0.6 }); s.ticks(dst, Math.round(sec * 5), sec, 1700, 5200, 0.3, 6); // and then it calls the others
  for (const [k, d] of [[1, 0], [1.41, 0.05], [0.5, 0.02]]) { const m = mouth(s, dst, 'u', 'a', sec + d, 1.7, v.size, 0.3); s.tone(m, 'sawtooth', v.hz * 1.2 * k, v.hz * 3.1 * k, 1.7, 0.7, { delay: sec + d, attack: 0.9, hold: 0.5 }); } return sec + 1.75;
}

interface Voice { g: GainNode; spot: Spot; till: number }
interface Mind { id: number; who: number; name: string; state: NpcSnap['state']; x: number; y: number; z: number; seen: number; used: Record<string, number>; hello: string; /** Which line is waiting to be said, -1 = none. */ line: number; key: Key; wait: number; patience: number; voice: Voice | null; after: number; stop: number }

export class SurvivorVoice {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { PEOPLE, speak, scream, torn, sob, chorus };
  /** A line begins that is near enough to be read, and stands for `sec` seconds; and one that is broken off. For ui/Caption. */
  onLine: ((name: string, text: string, sec: number, how: How) => void) | null = null; onCut: (() => void) | null = null;
  private minds: Mind[] = []; private frame = 0; /** Whose line stands under the picture. */ private shown = 0;
  constructor(private sfx: Sfx, private dread: Dread) {}

  /** `npc`; everything else is ignored. */
  event(e: GameEvent): void {
    if (e.kind !== 'npc') return; let m = this.of(e.id); if (!m) this.minds.push(m = { id: e.id, who: 0, name: '', state: 'wait', x: e.p[0], y: e.p[1], z: e.p[2], seen: this.frame, used: {}, hello: '', line: -1, key: 'hello', wait: 0, patience: 0, voice: null, after: 0, stop: 0 });
    m.x = e.p[0]; m.y = e.p[1]; m.z = e.p[2];
    if (e.what === 'found' || e.what === 'says') { const key = e.key as Key; if (!(key in PAUSE)) return; m.key = key; m.line = Math.abs(Math.round(e.p[0] * 53 + e.p[2] * 97) + e.id * 31); m.wait = PAUSE[key]; m.patience = WAIT; }
    else if (e.what === 'turns') { this.cut(m, 0.02); m.line = -1; this.voice(m, m.hello || this.pick(m, 'hello', 0), 'wrong'); }
    else if (e.what === 'torn') { // whatever it was saying, or screaming, ends here
      const live = m.voice !== null; this.cut(m, 0.012); m.line = -1; m.state = 'dead'; if (e.key === 'shot') { this.voice(m, 'Oh.', 'clean'); return; }
      if (this.sfx.running) { const now = this.sfx.ctx.currentTime; this.sfx.lead(now, 1.4); const v = this.open(m, 0.9, 7, now + 1.4); torn(this.sfx.synth, v.g); setTimeout(() => this.free(v), 2000); } m.after = live || m.hello ? AFTER : 0;
    }
  }

  /** Every frame of a match, after `npcs.update`. They speak from where they are drawn. */
  update(npcs: { each(f: (n: NpcSnap, at: { x: number; y: number; z: number }) => void): void }, dt: number): void {
    this.frame++; npcs.each(this.see); const now = this.sfx.ctx.currentTime;
    for (let i = this.minds.length - 1; i >= 0; i--) {
      const m = this.minds[i], gone = m.seen < this.frame - 1; if (m.voice) { m.voice.spot.move(m.x, m.y + (gone ? 0.35 : 1.6), m.z); if (now > m.voice.till) { this.free(m.voice); m.voice = null; } }
      if (m.after > 0) { if ((m.after -= dt) <= 0) this.voice(m, m.hello || this.pick(m, 'hello', 0), 'after'); continue; }
      if (m.stop > 0 && (m.stop -= dt) <= 0) this.cut(m, 0.02); // in the middle of a word
      if (gone && m.state !== 'dead') { if (m.seen < this.frame - 600) this.minds.splice(i, 1); continue; }
      if (m.line >= 0 && m.who) { if ((m.wait -= dt) > 0) continue; const small = m.key === 'walk' || m.key === 'close'; if (small && (this.dread.hush > 0.3 || m.voice)) { if ((m.patience -= dt) <= 0) m.line = -1; continue; } const text = this.pick(m, m.key, m.line); m.line = -1; if (m.key === 'hello') m.hello = text; this.cut(m, 0.05); this.voice(m, text, 'clean'); }
    }
  }
  private see = (n: NpcSnap, at: { x: number; y: number; z: number }) => {
    let m = this.of(n.id); if (!m) this.minds.push(m = { id: n.id, who: 0, name: n.name, state: n.state, x: 0, y: 0, z: 0, seen: 0, used: {}, hello: '', line: -1, key: 'hello', wait: 0, patience: 0, voice: null, after: 0, stop: 0 });
    m.who = PEOPLE[n.char_id] ? n.char_id : 2; m.name = n.name; m.seen = this.frame; m.x = at.x; m.y = at.y; m.z = at.z; if (n.state === m.state || m.state === 'dead') return; const was = m.state; m.state = n.state;
    if (n.state === 'held') { this.cut(m, 0.01); if (this.sfx.running) { const now = this.sfx.ctx.currentTime; this.sfx.lead(now, 1.9); m.voice = this.open(m, 0.5, 9, now + 5); scream(this.sfx.synth, m.voice.g, this.person(m).voice, 4.5); } }
    else if (was === 'held' && n.state === 'follow') { this.cut(m, 0.15); if (this.sfx.running) { m.voice = this.open(m, 1.6, 3, this.sfx.ctx.currentTime + 1.4); sob(this.sfx.synth, m.voice.g, this.person(m).voice); } }
  };

  private person(m: Mind): Person { return PEOPLE[m.who] ?? PEOPLE[2]; }
  /** The line this event stands for, or the next one nobody has heard yet. */
  private pick(m: Mind, key: Key, n: number): string { const all = this.person(m).lines[key], full = (1 << all.length) - 1; let used = m.used[key] ?? 0, i = n % all.length; if (used === full) used = 0; while (used & (1 << i)) i = (i + 1) % all.length; m.used[key] = used | (1 << i); return all[i]; }
  private voice(m: Mind, text: string, how: How) {
    const s = this.sfx.synth, p = this.person(m).voice, now = this.sfx.ctx.currentTime; let sec = 0.6 + text.length * 0.068 / p.rate;
    if (this.sfx.running) { const v = this.open(m, how === 'after' ? 0.55 : how === 'wrong' ? 0.45 : p.hz < 140 ? 1 : 0.75, how === 'wrong' ? 7 : 3.2, now + 20); m.voice = v; sec = how === 'wrong' ? chorus(s, v.g, text, p) : speak(s, v.g, text, how === 'after' ? { ...p, flat: 0.95, breath: 0.45, rate: p.rate * 0.88 } : p); v.till = now + sec + 0.1; if (how === 'wrong') this.sfx.lead(now, sec); }
    m.stop = how === 'after' ? sec * REST : 0; const e = this.sfx.listener.matrixWorld.elements; if (Math.hypot(m.x - e[12], m.y - e[13], m.z - e[14]) > READ) return; this.shown = m.id; this.onLine?.(m.name || 'Somebody', text, sec, how);
  }
  private open(m: Mind, vol: number, ref: number, till: number): Voice { const spot = new Spot(this.sfx.ctx, this.sfx.listener.getInput(), ref, 1.25, 120), g = this.sfx.synth.gain(vol, spot.panner); spot.move(m.x, m.y + (m.state === 'dead' ? 0.35 : 1.6), m.z); return { g, spot, till }; }
  private cut(m: Mind, sec: number) {
    if (this.shown === m.id) { this.shown = 0; this.onCut?.(); } m.stop = 0; const v = m.voice; if (!v) return; m.voice = null;
    const t = this.sfx.ctx.currentTime, g = v.g.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec); setTimeout(() => this.free(v), sec * 1000 + 60);
  }
  private free(v: Voice) { v.g.disconnect(); v.spot.panner.disconnect(); }
  private of(id: number): Mind | undefined { for (let i = 0; i < this.minds.length; i++) if (this.minds[i].id === id) return this.minds[i]; return undefined; }
  /** Leaving the match, or a new one. */
  clear(): void { for (const m of this.minds) this.cut(m, 0.02); this.minds.length = 0; this.shown = 0; }
}
