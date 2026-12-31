// P2P voice mesh. Lobby: every voice at full, centred volume. Playing: at the speaker's head, and from 22 m on over the walkie on your chest
// (Walkie.ts); nobody is ever too far away to be heard. The dead hear everybody, everywhere. The living hear them as a thin voice in the ear,
// unless Dead Air has given that voice to a monster.
import * as THREE from 'three';
import type { ClientMsg, PlayerSnap } from '../../../shared/protocol';
import { VOICE_NOISE_MIN } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Breaths } from './Breaths';
import { Dial, Spot, Synth, shaper } from './Synth';
import { VoiceBank } from './VoiceBank';
import { Walkie, handset, share, squelch, thumb } from './Walkie';
import { friend } from './scares/hollow';
import { cross, earRadio, earStatic, warning } from '../voice/chain';
import { type Badge, type Strip, badge, capture, loadVoice, normalizer } from '../voice/normalizer';
import { Inbox, pack, pieces } from '../voice/tape';

type Signal = (m: ClientMsg) => void;
/** What of the settings this class reads. ui/Settings.ts has all of it. */
export interface VoiceWishes { voice: number; micId: string; outId: string; pushToTalk: boolean; keys: Record<string, string> }
/** bus carries the peer's voice, already evened out (voice/normalizer.ts), to every place it can come out of. It outlives every reconnect, so they do too. */
interface Peer { pc: RTCPeerConnection | null; sid: string; ice: RTCIceCandidateInit[]; strip: Strip; bus: GainNode; /** What the last match has done to their voice, between strip and bus. */ badge: AudioWorkletNode | null; worn: Badge; /** Straight to them, for tapes. Same life as pc. */ line: RTCDataChannel | null; inbox: Inbox; /** The same, as soft as a voice was before the chain: for what bends it (walkie, throat, PA). */ plain: GainNode; src: AudioNode | null; audio: THREE.PositionalAudio; /** Loudness at the mouth. */ body: Dial; walkie: Walkie; /** 0..1, how much of the voice has gone over to the walkie. */ away: number; direct: GainNode; centre: Dial; /** The ear radio of the dead, its static, and how long it stays open. */ ear: GainNode; earLevel: Dial; hiss: GainNode; hissLevel: Dial; hang: number; /** As of the last snapshot. */ dead: boolean; haunted: boolean; throat: Throat | null; el: HTMLAudioElement | null }
/** Dead Air: the voice leaves the body and comes out of a monster. Built when first needed, then kept. */
interface Throat { gain: GainNode; level: Dial; spot: Spot; at: THREE.Object3D | null; /** Seconds until a faded-out voice moves to `at`. */ hop: number; /** When it last fell silent, ms. */ left: number }
/** So loud and so near that it hurts, 0..255 and metres. */
const SCREAM = 215, IN_THE_EAR = 1.4;
const BODY = 1.0, HAUNT = 0.75, HOP = 0.07;
/** In the lobby and among the dead; the ear radio; the static under it. Against a voice beside you. */
const CENTRE = 0.62, EAR = 0.95, EAR_HISS = 0.010, TALKS = 12, HANG = 0.5;
/** The key that is held to talk, as the settings name it, and how long the microphone stays open after it: the last word has an end. */
const TALK_KEY = 'Backquote', TAIL_MS = 180;
export type MicState = 'off' | 'on' | 'muted' | 'denied' | 'missing';

const iceServers = (): RTCIceServer[] => {
  const v = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  try { if (v) return JSON.parse(v) as RTCIceServer[]; } catch { console.warn('VITE_ICE_SERVERS is not valid JSON'); }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
};

export class VoiceChat {
  mic: MicState = 'off';
  /** Smoothed local loudness 0..255. */
  level = 0;
  onMic?: (s: MicState) => void;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(1024);
  private peers = new Map<number, Peer>();
  private me = 0; private sendT = 0; private lastSent = -1; private spatial = false;
  /** What teammates said lately, and the local player under their own id. In memory only. */
  readonly bank: VoiceBank;
  private mine: AudioNode | null = null; private haunts = new Map<number, THREE.Object3D>(); private sentT = 0;
  /** For scripts/verify: the walkie on an OfflineAudioContext. */
  static readonly bench = { handset, share, squelch, thumb, Synth, normalizer, earRadio, cross, Walkie };
  /** Somebody screamed into your ear. App hands it to `Gear.deafen`. */
  onScream?: () => void;
  private readonly breaths: Breaths; private ear = 0;
  /** 0..1: how loud friends are, wherever their voices come out. What the woods remember of them is not touched. */
  set volume(v: number) { this.loud = Math.min(1, Math.max(0, v)); for (const id of this.peers.keys()) this.loudness(id); }
  /** One friend louder or softer, 0..2. Holds until they leave. */
  trim(id: number, k: number) { this.trims.set(id, Math.min(2, Math.max(0, k))); this.loudness(id); }
  trimOf(id: number) { return this.trims.get(id) ?? 1; }
  private loudness(id: number) { this.peers.get(id)?.strip.trim.gain.setTargetAtTime(this.loud * this.trimOf(id), this.sfx.ctx.currentTime, 0.02); }
  /** Something about a microphone or a loudspeaker did not work. For the settings panel, which says it. */
  onTrouble?: (say: string) => void;
  private trims = new Map<number, number>(); private gone = false; private micId = ''; private outId = ''; private ptt = false; private held = false; private wantMute = false; private keys: Record<string, string> = {}; private hiss: AudioNode | null = null; private tail = 0;
  private loud = 1; private band: AudioNode | null = null; private off = false;
  /** How loud each friend comes in (dBFS over a quarter of a second) and what is added to it, dB. For the settings panel. */
  levels(): { id: number; in: number; trim: number }[] { return [...this.peers].map(([id, p]) => ({ id, in: p.strip.meter.in, trim: p.strip.meter.trim })); }
  /** `PlayerSnap.badge`: this friend squeaks or drags for a match. For the ears only; what the woods remember of them is their own voice. Cheap to repeat. */
  badge(id: number, kind: Badge): void { if ((this.badges.get(id) ?? 'none') !== kind) { if (kind === 'none') this.badges.delete(id); else this.badges.set(id, kind); } const p = this.peers.get(id); if (p && p.worn !== kind) this.pin(p, kind); }
  private pin(p: Peer, kind: Badge) {
    p.worn = kind; const n = kind === 'none' ? null : badge(this.sfx.ctx, kind); p.strip.out.disconnect(); if (p.badge) { p.badge.port.postMessage(0); p.badge.disconnect(); } p.badge = n; if (n) p.strip.out.connect(n).connect(p.bus); else p.strip.out.connect(p.bus);
    if (kind !== 'none' && !n) void loadVoice(this.sfx.ctx).then(ok => { if (ok && p.worn === kind && !p.badge && [...this.peers.values()].includes(p)) this.pin(p, kind); }); // asked before the processors were there
  }
  private badges = new Map<number, Badge>(); private tapes = 0;
  /** A tape from a friend, 8 kHz (voice/tape.ts); no samples = they have no microphone. It came straight from them and is the taker's to wipe. */
  onTape?: (from: number, x: Float32Array) => void;
  /** Hands a tape to everybody we are connected to, at most 48 KB each and never by way of the server. Returns to how many. */
  handOut(x: Float32Array): number { const all = pieces(pack(x), ++this.tapes); let n = 0; for (const p of this.peers.values()) if (p.line?.readyState === 'open') { try { for (const m of all) p.line.send(m); n++; } catch { /* they hear the hiss */ } } for (const m of all) m.fill(0); return n; }
  /** Your own microphone for the recorder, whatever push to talk says. null = there is none, or you are muted and stay it. */
  tap(take: (x: Float32Array) => void): (() => void) | null {
    const t = this.track(); if (!t || this.mic !== 'on') return null; const own = t.clone(); own.enabled = true; const src = this.sfx.ctx.createMediaStreamSource(new MediaStream([own])), off = this.bank.tap(src, take); return () => { off(); src.disconnect(); own.stop(); };
  }

  constructor(private sfx: Sfx, private send: Signal) { this.bank = new VoiceBank(sfx.ctx); void loadVoice(sfx.ctx); this.breaths = new Breaths(sfx); addEventListener('pagehide', () => this.bank.wipe()); friend.clip = () => this.clip(Math.floor(Math.random() * 1e9));
    const talk = (on: boolean) => (e: KeyboardEvent) => { if ((this.keys[e.code] ?? e.code) !== TALK_KEY || e.repeat || (on && e.target instanceof HTMLInputElement && e.target.type === 'text')) return; this.hold(on); };
    addEventListener('keydown', talk(true), true); addEventListener('keyup', talk(false), true); addEventListener('blur', () => this.hold(false)); }

  /** After every change in the settings, and once at the start. */
  follow(v: VoiceWishes): void {
    this.volume = v.voice; this.keys = v.keys; if (this.ptt !== v.pushToTalk) { this.ptt = v.pushToTalk; this.gate(); }
    if (v.micId !== this.micId) { this.micId = v.micId; if (this.stream) void this.openMic(); } if (v.outId !== this.outId) { this.outId = v.outId; void this.route(); }
  }
  private async route() {
    const c = this.sfx.ctx as AudioContext & { setSinkId?(id: string): Promise<void> }; if (!c.setSinkId) { if (this.outId) this.onTrouble?.('This browser always plays through the output of the system.'); return; }
    try { await c.setSinkId(this.outId); } catch { this.onTrouble?.('That output is not available. The old one stays.'); }
  }
  private hold(on: boolean) { clearTimeout(this.tail); if (on) { this.held = true; this.gate(); } else if (this.held) this.tail = window.setTimeout(() => { this.held = false; this.gate(); }, TAIL_MS); }
  /** Nothing leaves this machine while muted, or while push to talk is on and the key is not held. */
  private gate() { const on = !this.wantMute && (!this.ptt || this.held); for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = on; }
  /** Your microphone is open this moment. */
  get talking() { return this.mic === 'on' && (!this.ptt || this.held); }
  /** Something a living teammate said in the last seconds, the loud half of it first. null = nobody has said anything. For ScareDriver.clip and the Hollow; the copy never leaves this page. */
  clip(seed: number): AudioBuffer | null { return this.bank.living(seed, this.me); }
  /** The event `dead_air`: monster 0 = it lets go of that voice. Only the one it takes is told. */
  deadAir(target: number, monster: number): void {
    const p = this.peers.get(target); if (p) { p.haunted = monster !== 0; this.mix(p); } if (target !== this.me || !this.sfx.running) return;
    const s = this.sfx.synth, o = s.gain(monster ? 0.8 : 0.25, this.sfx.mixIn); if (monster) warning(s, o); else squelch(s, o, true); setTimeout(() => o.disconnect(), 900);
  }


  /** Call from a click: unlocks audio and asks for the microphone. */
  async enableMic(): Promise<MicState> {
    this.sfx.unlock();
    if (this.stream) return this.mic;
    if (!navigator.mediaDevices?.getUserMedia) return this.set('missing');
    return this.openMic();
  }
  /** Opens the chosen microphone, or changes over to it while everybody is connected. A chosen one that is gone gives way to the usual one. */
  private async openMic(): Promise<MicState> {
    const wish = this.micId, old = this.stream; let got: MediaStream;
    try { got = await capture(wish); } catch (e) {
      const no = (e as DOMException).name === 'NotAllowedError'; if (no || !wish) { if (old) { this.onTrouble?.('That microphone did not open. The old one stays.'); return this.mic; } return this.set(no ? 'denied' : 'missing'); }
      this.onTrouble?.('That microphone is not there. The usual one is used.'); if (old) return this.mic; try { got = await capture(''); } catch (e2) { return this.set((e2 as DOMException).name === 'NotAllowedError' ? 'denied' : 'missing'); }
    }
    if (wish !== this.micId || (this.stream && this.stream !== old)) { for (const t of got.getTracks()) t.stop(); return this.stream ? this.mic : this.openMic(); } // changed again while the browser was asking
    if (old) { for (const t of old.getTracks()) { t.onended = null; t.stop(); } this.mine?.disconnect(); }
    const src = this.sfx.ctx.createMediaStreamSource(this.stream = got);
    this.analyser = this.sfx.ctx.createAnalyser(); this.analyser.fftSize = 1024; src.connect(this.analyser); this.mine = src; this.bankMine();
    for (const t of got.getAudioTracks()) t.onended = () => { if (this.stream !== got) return; this.stream = null; this.analyser = null; this.mine = null; if (this.me) this.bank.detach(this.me); this.attachAll(); this.set('missing'); };
    this.gate(); this.attachAll(); return this.set(this.wantMute ? 'muted' : 'on');
  }
  /** Turns the mic on without a prompt when the browser already remembers a grant. */
  async resumeMic() {
    try { if ((await navigator.permissions.query({ name: 'microphone' as PermissionName })).state === 'granted') await this.enableMic(); } catch { /* not supported */ }
  }
  toggleMute() {
    if (!this.stream) { void this.enableMic(); return; }
    this.wantMute = this.mic !== 'muted'; this.gate(); this.set(this.wantMute ? 'muted' : 'on');
  }
  private set(s: MicState) { this.mic = s; this.onMic?.(s); return s; }
  private track() { return this.stream?.getAudioTracks()[0] ?? null; }
  private attachAll() { for (const p of this.peers.values()) this.attach(p); }
  private attach(p: Peer) { for (const t of p.pc?.getTransceivers() ?? []) void t.sender.replaceTrack(this.track()).catch(() => undefined); }

  /** Keep the mesh equal to the connected players. The lower id always makes the offer. */
  sync(me: number, connected: number[]) {
    if (me !== this.me) { this.reset(); this.me = me; this.bankMine(); }
    for (const id of connected) if (id !== me && !this.peers.has(id)) { this.open(id); this.signal(id, 'hello', null); }
    for (const id of [...this.peers.keys()]) if (!connected.includes(id)) this.close(id);
  }
  private bankMine() { if (this.me && this.mine) this.bank.attach(this.me, this.mine); }
  anchor(id: number, obj: THREE.Object3D) { const p = this.peers.get(id); if (p && p.audio.parent !== obj) obj.add(p.audio); }
  setSpatial(on: boolean) { if (on !== this.spatial) { this.spatial = on; if (!on) this.bank.wipe(); this.gone = false; for (const p of this.peers.values()) { p.dead = p.haunted = false; p.away = 0; p.walkie.hush(); this.mix(p); } } }
  get connectedPeers() { return [...this.peers.values()].filter(p => p.pc?.connectionState === 'connected').length; }
  get receiving() { return [...this.peers.values()].filter(p => p.el).length; }

  /**
   * Dead Air: that player's live voice comes out of `at`, a monster's head, instead of their body; null puts it back.
   * Cheap to repeat every frame. Holds across a reconnect, and a new head is reached through a short fade, not a jump.
   */
  haunt(id: number, at: THREE.Object3D | null): void {
    if ((this.haunts.get(id) ?? null) === at) return; if (at) this.haunts.set(id, at); else this.haunts.delete(id);
    const p = this.peers.get(id); if (p) this.possess(p, at);
  }
  /** That teammate's live voice, before it is placed anywhere. Speakers.ts puts it through the PA. null = no connection. */
  source(id: number): AudioNode | null { return this.peers.get(id)?.plain ?? null; }
  /** Player ids whose voice currently comes out of a monster. */
  get haunting() { return [...this.haunts.keys()]; }
  private possess(p: Peer, at: THREE.Object3D | null) {
    if (at && !p.throat) p.throat = this.makeThroat(p.plain); const v = p.throat; if (!v) return;
    const now = performance.now(); if (!at) v.left = now; const heard = !!v.at || now - v.left < 150;
    v.hop = at && heard ? HOP : 0; if (at && !heard) this.carry(v, at, true); v.at = at; this.mix(p);
  }
  private carry(v: Throat, at: THREE.Object3D, jump: boolean) { at.updateWorldMatrix(true, false); const e = at.matrixWorld.elements; v.spot.move(e[12], e[13], e[14], jump); }
  /** Recognisable, but wrong: torn edges, a second voice a few milliseconds behind, and a flutter no lung makes. */
  private makeThroat(bus: AudioNode): Throat {
    const c = this.sfx.ctx, gain = c.createGain(), spot = new Spot(c, this.sfx.mixIn, 7, 1.05, 110), high = c.createBiquadFilter(), chest = c.createBiquadFilter(), rough = shaper(c, 0.3), flutter = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), late = c.createDelay(0.05), back = c.createGain(), drift = c.createOscillator(), wide = c.createGain();
    gain.gain.value = 0; high.type = 'highpass'; high.frequency.value = 130; chest.type = 'peaking'; chest.frequency.value = 330; chest.Q.value = 1.1; chest.gain.value = 7;
    flutter.gain.value = 0.8; lfo.frequency.value = 27; depth.gain.value = 0.2; lfo.connect(depth).connect(flutter.gain); late.delayTime.value = 0.017; back.gain.value = 0.55; drift.frequency.value = 0.7; wide.gain.value = 0.004; drift.connect(wide).connect(late.delayTime);
    const still = c.createBiquadFilter(); still.type = 'highpass'; still.frequency.value = 40; bus.connect(high).connect(chest).connect(rough).connect(still).connect(flutter).connect(gain); still.connect(late).connect(back).connect(gain); gain.connect(spot.panner); lfo.start(); drift.start();
    return { gain, level: new Dial(c, gain.gain, 0.03, 0.01), spot, at: null, hop: 0, left: -1e9 };
  }

  /**
   * Every frame of a match, before `update`. ears = the camera; storm 0..1. The living: a voice beside you, over the walkie from 22 m on (either
   * one may be switched off, then the voice stays where it is), out of the monster that has it, or in the ear if they are dead. The dead hear
   * everybody as if they sat together. What the living say is kept for the Mimics meanwhile.
   */
  radio(me: PlayerSnap, players: readonly PlayerSnap[], ears: { x: number; y: number; z: number }, storm: number, dt: number): void {
    const s = this.sfx.running ? this.sfx.synth : null; this.off = me.radio_off; this.gone = me.dead; let close = false;
    for (const q of players) {
      this.bank.alive(q.id, this.spatial && !q.dead); if (q.id === me.id) continue; close ||= !q.dead && !q.haunts && q.voice >= SCREAM && Math.hypot(q.p[0] - ears.x, q.p[2] - ears.z) < IN_THE_EAR; const p = this.peers.get(q.id); if (!p) continue;
      p.dead = q.dead; p.haunted = q.haunts !== 0; const d = Math.hypot(q.p[0] - ears.x, q.p[1] + 1.5 - ears.y, q.p[2] - ears.z), on = this.spatial && !me.dead && !q.dead && !me.radio_off && !q.radio_off && !p.haunted && !p.throat?.at;
      p.away = on ? cross(d) : 0; p.hang = q.voice > TALKS ? HANG : p.hang - dt; this.mix(p); p.walkie.update(p.away, d, q.holding ? 0 : q.voice, storm, dt, s);
    }
    this.breaths.update(me, players, ears, dt); this.ear = close && !me.dead ? this.ear + dt : Math.min(0, this.ear); if (this.ear > 0.3) { this.ear = -25; this.onScream?.(); } else if (this.ear < 0) this.ear = Math.min(0, this.ear + dt);
  }
  /** N. Turns your own walkie on or off, with the click of it. Returns true when it is on now. */
  toggleRadio(): boolean { this.off = !this.off; this.send({ type: 'Radio', on: !this.off }); if (this.sfx.running) thumb(this.sfx.synth, this.sfx.synth.gain(0.3), !this.off); return !this.off; }
  /** Of one teammate: 0..1 over the radio, and whether their channel is open right now. For the HUD and the tests. */
  channel(id: number) { const p = this.peers.get(id); return p ? { away: p.away, open: p.walkie.open } : null; }

  /** Cheap to repeat every frame. A voice is in one place only, except while it goes over to the walkie: then the power of both together stays the same. */
  private mix(p: Peer) {
    const v = p.throat, clear = !this.spatial || this.gone, out = !clear && !!v?.at, ear = !clear && p.dead && !p.haunted && !out;
    p.centre.to(clear ? CENTRE : 0); p.body.to(clear || out || ear || p.haunted ? 0 : BODY * Math.cos(p.away * Math.PI / 2));
    p.earLevel.to(ear ? EAR : 0); p.hissLevel.to(ear && p.hang > 0 ? EAR_HISS : 0); if (v) v.level.to(out && v.hop <= 0 ? HAUNT : 0, v.hop > 0 ? 0.012 : 0.03);
  }
  private open(id: number): Peer {
    const audio = new THREE.PositionalAudio(this.sfx.listener); audio.setRefDistance(4); audio.setRolloffFactor(0.65); audio.setMaxDistance(60); audio.panner.panningModel = 'HRTF'; audio.setDistanceModel('inverse'); audio.gain.disconnect(); audio.gain.connect(this.sfx.mixIn);
    const c = this.sfx.ctx, to = this.sfx.mixIn, direct = c.createGain(), chain = normalizer(c), bus = c.createGain(), plain = c.createGain(), ear = earRadio(c, bus, to), hiss = c.createGain(); chain.out.connect(bus); chain.trim.gain.value = this.loud * this.trimOf(id); hiss.gain.value = 0; plain.gain.value = 0.4; bus.connect(plain); (this.hiss ??= earStatic(c)).connect(hiss).connect(to); direct.connect(to); direct.gain.value = audio.gain.gain.value = 0; bus.connect(direct); audio.setNodeSource(bus as unknown as AudioBufferSourceNode); this.band ??= Walkie.bed(c);
    const p: Peer = { pc: null, sid: '', ice: [], strip: chain, bus, badge: null, worn: 'none', line: null, inbox: new Inbox(), plain, src: null, audio, body: new Dial(c, audio.gain.gain, 0.02, 0.01), walkie: new Walkie(c, plain, this.sfx.mixIn, this.band), away: 0, direct, centre: new Dial(c, direct.gain, 0.03, 0.01), ear, earLevel: new Dial(c, ear.gain, 0.04, 0.01), hiss, hissLevel: new Dial(c, hiss.gain, 0.05, 0.001), hang: 0, dead: false, haunted: false, throat: null, el: null }; this.peers.set(id, p); this.possess(p, this.haunts.get(id) ?? null); this.mix(p); this.badge(id, this.badges.get(id) ?? 'none'); return p;
  }
  private close(id: number) { const p = this.peers.get(id); if (!p) return; this.hangup(p); this.bank.forget(id); p.walkie.close(); p.strip.close(); if (p.badge) { p.badge.port.postMessage(0); p.badge.disconnect(); p.badge = null; } this.badges.delete(id); p.audio.removeFromParent(); p.bus.disconnect(); p.plain.disconnect(); p.audio.gain.disconnect(); p.audio.panner.disconnect(); p.direct.disconnect(); p.ear.disconnect(); this.hiss?.disconnect(p.hiss); p.hiss.disconnect(); this.trims.delete(id); p.throat?.gain.disconnect(); p.throat?.spot.panner.disconnect(); this.peers.delete(id); }
  private hangup(p: Peer) {
    if (p.line) { p.line.onmessage = null; p.line.close(); p.line = null; } p.inbox.wipe(); p.pc?.close(); p.pc = null; p.ice = [];
    p.src?.disconnect(); p.src = null;
    if (p.el) { p.el.srcObject = null; p.el.remove(); p.el = null; }
  }
  /** Leaves the room: every voice closed, every remembered phrase and haunting forgotten. */
  reset() { for (const id of [...this.peers.keys()]) this.close(id); this.badges.clear(); this.haunts.clear(); this.bank.clear(); this.me = 0; }
  private signal(to: number, kind: string, payload: unknown) { this.send({ type: 'RtcSignal', to_id: to, kind, payload }); }

  private connect(id: number, p: Peer, sid: string): RTCPeerConnection {
    this.hangup(p); p.sid = sid;
    const pc = p.pc = new RTCPeerConnection({ iceServers: iceServers() });
    // Agreed on beforehand, so both ends make it and it travels in the first offer.
    const line = p.line = pc.createDataChannel('tape', { negotiated: true, id: 1 }); line.binaryType = 'arraybuffer'; line.onmessage = e => { if (p.line !== line || !(e.data instanceof ArrayBuffer)) return; const x = p.inbox.take(new Uint8Array(e.data)); if (x) { if (this.onTape) this.onTape(id, x); else x.fill(0); } };
    pc.onicecandidate = e => { if (e.candidate && p.pc === pc) this.signal(id, 'ice', { sid, c: e.candidate.toJSON() }); };
    pc.ontrack = e => { if (p.pc === pc) this.hear(id, p, new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => { if (p.pc === pc && pc.connectionState === 'failed') this.signal(id, 'hello', null); };
    return pc;
  }
  private hear(id: number, p: Peer, s: MediaStream) {
    // Chromium only pulls remote WebRTC audio into WebAudio while a media element also plays the stream.
    const el = document.createElement('audio'); el.autoplay = true; el.muted = true; el.setAttribute('playsinline', ''); el.style.display = 'none'; el.srcObject = s;
    document.body.appendChild(el); void el.play().catch(() => undefined); p.el = el;
    p.src?.disconnect(); const src = p.src = this.sfx.ctx.createMediaStreamSource(s); src.connect(p.strip.into); this.bank.attach(id, src);
  }

  async onSignal(from: number, kind: string, d: any) {
    const p = this.peers.get(from) ?? this.open(from);
    try {
      if (kind === 'hello') {
        if (this.me > from) { this.hangup(p); this.signal(from, 'ready', null); return; }
        await this.offer(from, p);
      } else if (kind === 'ready') { if (this.me < from) await this.offer(from, p); }
      else if (kind === 'offer') {
        const pc = this.connect(from, p, d.sid); await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp }); if (p.pc !== pc) return;
        for (const t of pc.getTransceivers()) t.direction = 'sendrecv'; this.attach(p);
        const a = await pc.createAnswer(); if (p.pc !== pc) return; await pc.setLocalDescription(a); this.signal(from, 'answer', { sid: d.sid, sdp: a.sdp }); await this.flush(p);
      } else if (kind === 'answer') { if (p.pc && d.sid === p.sid && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); await this.flush(p); } }
      else if (kind === 'ice') { if (d.sid !== p.sid) return; if (p.pc?.remoteDescription) await p.pc.addIceCandidate(d.c); else p.ice.push(d.c); }
    } catch (e) { console.warn('voice signalling', kind, e); }
  }
  private async offer(id: number, p: Peer) {
    const sid = Math.random().toString(36).slice(2), pc = this.connect(id, p, sid);
    pc.addTransceiver('audio', { direction: 'sendrecv' }); this.attach(p);
    const o = await pc.createOffer(); if (p.pc !== pc) return; await pc.setLocalDescription(o); this.signal(id, 'offer', { sid, sdp: o.sdp });
  }
  private async flush(p: Peer) { for (const c of p.ice.splice(0)) await p.pc?.addIceCandidate(c); }

  /** Every frame, after the monsters are posed. RMS to 0..255, smoothed, sent at 10 Hz when it changes, and once a second while it stays loud. */
  update(dt: number, inRoom: boolean) {
    for (const p of this.peers.values()) { const v = p.throat; if (!v?.at) continue; if (v.hop > 0) { if ((v.hop -= dt) > 0) continue; this.carry(v, v.at, true); this.mix(p); } else this.carry(v, v.at, false); }
    let rms = 0;
    if (this.analyser && this.mic === 'on') { this.analyser.getFloatTimeDomainData(this.buf); for (const v of this.buf) rms += v * v; rms = Math.sqrt(rms / this.buf.length); }
    const target = Math.min(255, Math.max(0, (rms - 0.006) * 1500));
    this.level += (target - this.level) * (1 - Math.exp(-(target > this.level ? 22 : 7) * dt));
    this.sentT += dt; this.sendT += dt; if (this.sendT < 0.1) return; this.sendT = 0;
    const l = Math.round(this.level); if (inRoom && (l !== this.lastSent || (l >= VOICE_NOISE_MIN && this.sentT >= 1))) { this.lastSent = l; this.sentT = 0; this.send({ type: 'VoiceLevel', level: l }); }
  }
}
