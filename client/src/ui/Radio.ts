// Dispatch, as subtitles. A man with a script and a quota. He answers every call, never the question, and he reads the next
// line whatever you said. Written before anything happened here, which is why it does not help. Tone: STORY_BIBLE.md.
import { h, show, text } from './dom';

const WHO = 'Dispatch';
/** By story stage: what the parish set says when somebody calls in it. Later calls in the same stage go on down the list, then stay on the last. */
const SCRIPT: Record<string, readonly (readonly string[])[]> = {
  arrive: [['Pinefall guest line. Your call is recorded for quality.', 'Check-in is at three. You are early. Or you are very late.']],
  radio: [
    ['Dispatch. Go ahead, Oakhaven.', 'I have Oakhaven down as unoccupied. Since 1961.', 'If you are standing in water, please do not stand in water.', 'Page two. The pump house takes two fuse cores. The last crew signed for them. The last crew did not sign out.', 'One is kept under the chapel. One went to the boathouse for repair. Lift with your knees.'],
  ],
  cores: [
    ['Dispatch. Is this about the invoice?', 'Two cores. Chapel. Boathouse. It says here you were told.', 'It says here you said thank you.'],
    ['Dispatch. The other caller already asked that.', 'He had your voice. I assumed it was you.'],
    ['Please hold.'],
  ],
  pumps: [
    ['Dispatch. I am getting a noise complaint from your address.', 'The complainant did not leave a name. It left the noise.', 'The pumps need ninety seconds. Do not leave the pumps unattended. That is underlined.'],
    ['Dispatch. If you can hear me over that, so can everybody.'],
  ],
  sluice: [['Dispatch. Pumps are green on my side.', 'Turn the sluice wheel. The water goes down. What is under the water is not covered.'], ['Not covered by the policy, I mean. It is covered in mud.']],
  cross: [
    ['Dispatch. There is a boat at the landing. It is on the schedule.', 'Cross together, please. They count you at the other end.', 'The bell is for emergencies and Sundays.'],
    ['Dispatch. I have five guests on the form. I have more than five on the line.', 'Whoever is speaking, please stop repeating me.'],
  ],
};
/** Blackwater has no set to call from. The recorder on your chest has a receiver, and he has your number. Once per stage, unasked. */
const BRIEF: Record<string, readonly string[]> = {
  town: ['Dispatch. Welcome to Blackwater. Company housing, no vacancies.', 'The keycard is at the foreman\'s. He will not mind. He has been told not to.'],
  code: ['Dispatch. The morgue is shared with the chapel. Please keep the noise down for both.', 'The last shift left a log. They left it quickly.'],
  crest: ['Dispatch. The dam is rated for vehicles, not for running.', 'If you fall, you are off company property. We checked.'],
  breaker: ['Dispatch. The turbines are over the legal noise limit. We are contesting that.', 'Throw the breaker. Somebody please watch the cameras. Somebody else already is.'],
  mine: ['Dispatch. It says here the hall is quiet now. It was not quiet for your benefit.', 'The timbers were inspected in 1961. Use the trolley, not your back.'],
  lift: ['Dispatch. The cage takes thirty-five seconds and holds five. I have six on the scale.', 'Please do not lean on the doors.'],
  blast: ['Dispatch. Night shift, roll call. Nine present. Do not answer to a number.', 'The blast door opens from the shed. Sign the waiver there.'],
  drive: ['Dispatch. The gate is open. Your deposit is not refundable.', 'Drive. Do not stop for colleagues.'],
};
const COLD = [['Dispatch. This channel is for guests.', 'You are not on the guest list. Neither is anybody else.']] as const;
/** The set in the camp's cabin only ever picks up the camp. */
const CABIN = [['This is Dot, your camp director! If you can hear this, dinner is at six!', 'If you cannot hear this, dinner is still at six!']] as const;
/** Seconds of squelch between two lines, and how long a line stands: what it takes to read it, and a breath. */
const GAP = 0.45, BEAT = 0.9, PER_CHAR = 0.052, FIRST = 0.7;

export class Radio {
  private who = h('b'); private line = h('span'); readonly root = h('div', { class: 'radio', role: 'log', 'aria-live': 'polite', hidden: true }, this.who, this.line);
  private queue: [who: string, msg: string][] = []; private left = 0; private gap = 0; private calls = new Map<string, number>();
  /** Called as each line begins: give it a burst of static. */
  onLine: (() => void) | null = null;
  get busy() { return this.queue.length > 0 || this.left > 0; }

  /** Somebody used a radio (`interact` with what `radio`). key = its key, stage = `MatchSnap.stage` before the use counted. While he talks, he does not take another call. */
  call(key: string, stage: string): void {
    if (this.busy) return; if (key !== 'cabin' && stage === 'cores' && !this.calls.size) stage = 'radio'; // the news of the next stage can overtake the call that brought it about
    const cabin = key === 'cabin', script = cabin ? CABIN : SCRIPT[stage] ?? COLD, id = cabin ? key : stage, n = this.calls.get(id) ?? 0; this.calls.set(id, n + 1);
    this.start(cabin ? 'Dot Halloran, recorded' : WHO, script[Math.min(n, script.length - 1)]);
  }
  /** Every frame, with `MatchSnap.stage`: he comments on a new one by himself, where there is no set to call him on. */
  follow(stage: string): void {
    if (stage === this.stage) return; const b = BRIEF[stage]; if (!b) { this.stage = stage; return; } if (this.left > 0) return; // a line that stands is read to its end, what was to follow is old news
    this.stage = stage; this.queue.length = 0; this.start(WHO, b);
  }
  private stage = '';
  /** The server's own `radio` event. */
  say(speaker: string, msg: string): void { if (this.busy) this.queue.push([speaker, msg]); else this.start(speaker, [msg]); }
  private start(who: string, lines: readonly string[]) { this.queue.push(...lines.map((l): [string, string] => [who, l])); this.left = 0; this.gap = FIRST; }

  /** Every frame. */
  update(dt: number): void {
    if (this.left > 0) { this.left -= dt; if (this.left <= 0) { show(this.root, false); this.gap = GAP; } return; }
    if (!this.queue.length) return; if ((this.gap -= dt) > 0) return;
    const [who, msg] = this.queue.shift()!; text(this.who, who); text(this.line, msg); show(this.root, true); this.left = BEAT + msg.length * PER_CHAR; this.onLine?.();
  }
  /** A new match: he has forgotten you. */
  clear() { this.queue.length = 0; this.left = 0; this.stage = ''; this.calls.clear(); show(this.root, false); }
}
