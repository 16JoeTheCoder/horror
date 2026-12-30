import { tuned } from './tuned';
import { CUE_LEN, type ClientMsg, type GameEvent, type ServerMsg, type Snapshot, type WorldInit } from '../../../shared/protocol';
import { unpackSnapshot, WireMemory } from '../../../shared/whole';

export function wsUrl(): string {
  const env = import.meta.env.VITE_WS_URL as string | undefined;
  if (env) return env;
  if (location.protocol === 'https:') return `wss://${location.host}/ws`;
  // Vite dev server on 5173, Rust on 2567. When Rust serves the page itself, use its own port.
  return `ws://${location.hostname}:${import.meta.env.DEV ? 2567 : location.port || 80}/ws`;
}

const KEY = 'horror.auth';
const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

/** Persistent per browser. A second live tab gets its own id, so it joins as a second player. */
export async function authId(): Promise<string> {
  let id = localStorage.getItem(KEY);
  if (!id) localStorage.setItem(KEY, id = newId());
  if (!navigator.locks) return id;
  const free = await new Promise<boolean>(res => {
    void navigator.locks.request(`${KEY}.${id}`, { ifAvailable: true }, lock => {
      res(!!lock);
      return lock ? new Promise<void>(() => { /* held until the tab closes */ }) : undefined;
    });
  });
  if (free) return id;
  const tab = sessionStorage.getItem(KEY) ?? newId();
  sessionStorage.setItem(KEY, tab);
  return tab;
}

export interface NetHandlers {
  world(w: WorldInit): void;
  snapshot(s: Snapshot): void;
  event(e: GameEvent): void;
  /** One byte cue (`CUE`), without its id. */
  cue(id: number, body: Uint8Array): void;
  rtc(from: number, kind: string, payload: any): void;
  error(code: string, message: string): void;
  end(m: Extract<ServerMsg, { type: 'MatchEnd' }>): void;
  profile(p: Extract<ServerMsg, { type: 'Profile' }>): void;
  /** Socket lost while in a room; the client keeps retrying. */
  link(up: boolean): void;
}

export class Net {
  private ws: WebSocket | null = null;
  private room: string | null = null;
  private name = '';
  private retry = 0;
  private stopped = false;
  /** What the packed snapshots leave out since the last world. */
  private mem = new WireMemory();
  constructor(private auth: string, private h: NetHandlers) {}

  join(name: string, code?: string) {
    this.name = name; this.stopped = false;
    const msg: ClientMsg = { type: 'JoinRoom', room_code: code || undefined, auth_id: this.auth, name };
    if (this.ws?.readyState === WebSocket.OPEN) { this.send(msg); return; }
    this.ws?.close();
    const ws = this.ws = new WebSocket(wsUrl());
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify(msg)); };
    ws.onmessage = e => { if (ws !== this.ws) return; if (typeof e.data === 'string') this.dispatch(JSON.parse(e.data) as ServerMsg); else this.cues(new Uint8Array(e.data as ArrayBuffer)); }; ws.binaryType = 'arraybuffer';
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  /** A frame holds every cue of a tick. One we do not know ends it: how long it is, nobody can say. */
  private cues(b: Uint8Array) { for (let i = 0; i < b.length;) { const id = b[i], n = CUE_LEN[id]; if (!n || i + 1 + n > b.length) return; this.h.cue(id, b.subarray(i + 1, i + 1 + n)); i += 1 + n; } }
  private dispatch(m: ServerMsg) {
    switch (m.type) {
      case 'WorldInit': this.mem = new WireMemory(); this.room = m.room_code; this.h.link(true); this.h.world(m); break;
      case 'Snapshot': this.h.snapshot(unpackSnapshot(m, this.mem)); break;
      case 'Events': for (const e of m.list) this.h.event(e); break;
      case 'MatchEnd': this.h.end(m); break;
      case 'Profile': this.h.profile(m); break;
      case 'Tuning': tuned.speed = m.speed; tuned.stamina = m.stamina; tuned.bleedout = m.bleedout; tuned.intervals = m.intervals; tuned.sector.rest = m.burst_rest; tuned.sector.reload = m.reload; break;
      case 'RtcSignal': this.h.rtc(m.from_id, m.kind, m.payload); break;
      case 'Error':
        if (m.code === 'replaced' || m.code === 'kicked' || (m.code === 'blocked' && this.room) || (m.code === 'room_not_found' && this.room)) { this.stopped = true; this.room = null; }
        this.h.error(m.code, m.message);
    }
  }
  private lost() {
    this.ws = null;
    if (this.stopped) return;
    if (!this.room) { this.h.error('offline', 'Cannot reach the server. Try again.'); return; }
    this.h.link(false);
    setTimeout(() => { if (this.room && !this.ws) this.join(this.name, this.room); }, Math.min(5000, 400 * 2 ** this.retry++));
  }
}
