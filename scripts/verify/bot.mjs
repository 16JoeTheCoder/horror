// A protocol-level player without a browser: cheap teammates for the runtime gate and the load test.
import { unpackSnapshot, WireMemory } from '../../shared/whole.ts';
export class Bot {
  constructor(url, name) { this.url = url; this.name = name; this.snap = null; this.world = null; this.events = []; this.msgs = []; this.seq = 0; this.bytes = 0; this.snaps = 0; this.maxSnap = 0; this.bad = 0; this.cues = 0; this.drive = null; }
  /** Resolves with the room code. drive(t, bot) returns the InputFrame fields for this tick. */
  join(code) {
    return new Promise((res, rej) => {
      const ws = this.ws = new WebSocket(this.url); ws.onerror = () => rej(new Error('bot socket failed'));
      ws.onopen = () => this.send({ type: 'JoinRoom', room_code: code, auth_id: this.auth ??= `bot-${Math.random().toString(36).slice(2)}-xx`, name: this.name });
      ws.onmessage = e => {
        this.bytes += e.data.length ?? e.data.size ?? e.data.byteLength; if (typeof e.data !== 'string') { this.cues += 1; return; } const m = JSON.parse(e.data);
        if (m.type === 'WorldInit') { this.mem = new WireMemory(); this.world = m; this.id = m.player_id; res(m.room_code); }
        else if (m.type === 'Snapshot') { this.snaps++; this.maxSnap = Math.max(this.maxSnap, e.data.length); this.onSnap(m); }
        else if (m.type === 'Events') { this.events.push(...m.list); if (this.events.length > 4000) this.events.splice(0, 2000); }
        else if (m.type === 'Error') rej(new Error(m.message)); else this.msgs.push(m);
      };
    });
  }
  get me() { return this.snap?.players.find(p => p.id === this.id); }
  onSnap(s) {
    unpackSnapshot(s, this.mem);
    // Unchanged lists arrive as null; keep the last full one.
    for (const k of ['enemies', 'zombies', 'structures', 'breakables', 'pickups', 'used']) s[k] ??= this.snap?.[k] ?? [];
    this.snap = s;
    if (s.players.some(p => ![...p.p, ...p.v, p.yaw, p.hp].every(Number.isFinite)) || s.enemies.some(e => ![...e.p, e.yaw].every(Number.isFinite)) || s.vehicles.some(v => ![...v.p, ...v.q].every(Number.isFinite))) this.bad++;
    if (s.phase === 'playing') this.send({ type: 'InputFrame', seq: ++this.seq, weapon_slot: 1, yaw: 0, ...this.drive?.(this.seq / 30, this) });
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.ws?.close(); }
}
/** Runs, rolls, shoots, swings and yells: every code path that costs server time. */
export const chaos = i => (t, b) => {
  const n = b.seq; if (n % 6 === 0) b.send({ type: 'VoiceLevel', level: (n + i * 40) % 200 });
  return { move_z: 1, move_x: Math.sin(t), yaw: t * 0.6 + i, sprint: true, jump: n % 60 === 0, fire: true, reload: n % 40 < 27, roll_dir: n % 90 === 0 ? 1 : 0, flashlight: true, weapon_slot: n % 300 < 220 ? 1 : 3 };
};
