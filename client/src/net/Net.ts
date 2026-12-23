import type { ClientMsg, GameEvent, ServerMsg, Snapshot, WorldInit } from '../../../shared/protocol';
import { whole } from '../../../shared/whole';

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
  constructor(private auth: string, private h: NetHandlers) {}

  join(name: string, code?: string) {
    this.name = name; this.stopped = false;
    const msg: ClientMsg = { type: 'JoinRoom', room_code: code || undefined, auth_id: this.auth, name };
    if (this.ws?.readyState === WebSocket.OPEN) { this.send(msg); return; }
    this.ws?.close();
    const ws = this.ws = new WebSocket(wsUrl());
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify(msg)); };
    ws.onmessage = e => { if (ws === this.ws) this.dispatch(JSON.parse(e.data as string) as ServerMsg); };
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  private dispatch(m: ServerMsg) {
    switch (m.type) {
      case 'WorldInit': this.room = m.room_code; this.h.link(true); this.h.world(m); break;
      case 'Snapshot': m.players = m.players.map(whole); this.h.snapshot(m); break;
      case 'Events': for (const e of m.list) this.h.event(e); break;
      case 'MatchEnd': this.h.end(m); break;
      case 'Profile': this.h.profile(m); break;
      case 'RtcSignal': this.h.rtc(m.from_id, m.kind, m.payload); break;
      case 'Error':
        if (m.code === 'replaced' || (m.code === 'room_not_found' && this.room)) { this.stopped = true; this.room = null; }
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
