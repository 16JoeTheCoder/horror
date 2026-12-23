// P2P voice mesh. Lobby: every voice at full, centred volume. Playing: attached to the speaker's head.
import * as THREE from 'three';
import type { ClientMsg } from '../../../shared/protocol';
import { VOICE_NOISE_MIN } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Spot, shaper } from './Synth';
import { VoiceBank } from './VoiceBank';

type Signal = (m: ClientMsg) => void;
/** bus carries the peer's voice to all three places it can come out of. It outlives every reconnect, so they do too. */
interface Peer { pc: RTCPeerConnection | null; sid: string; ice: RTCIceCandidateInit[]; bus: GainNode; src: AudioNode | null; audio: THREE.PositionalAudio; direct: GainNode; throat: Throat | null; el: HTMLAudioElement | null }
/** Dead Air: the voice leaves the body and comes out of a monster. Built when first needed, then kept. */
interface Throat { gain: GainNode; spot: Spot; at: THREE.Object3D | null; /** Seconds until a faded-out voice moves to `at`. */ hop: number; /** When it last fell silent, ms. */ left: number }
const BODY = 1.6, HAUNT = 1.9, HOP = 0.07;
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
  constructor(private sfx: Sfx, private send: Signal) { this.bank = new VoiceBank(sfx.ctx); }

  /** Call from a click: unlocks audio and asks for the microphone. */
  async enableMic(): Promise<MicState> {
    this.sfx.unlock();
    if (this.stream) return this.mic;
    if (!navigator.mediaDevices?.getUserMedia) return this.set('missing');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) { return this.set((e as DOMException).name === 'NotAllowedError' ? 'denied' : 'missing'); }
    const src = this.sfx.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.sfx.ctx.createAnalyser(); this.analyser.fftSize = 1024; src.connect(this.analyser); this.mine = src; this.bankMine();
    for (const t of this.stream.getAudioTracks()) t.onended = () => { this.stream = null; this.analyser = null; this.mine = null; if (this.me) this.bank.detach(this.me); this.attachAll(); this.set('missing'); };
    this.attachAll(); return this.set('on');
  }
  /** Turns the mic on without a prompt when the browser already remembers a grant. */
  async resumeMic() {
    try { if ((await navigator.permissions.query({ name: 'microphone' as PermissionName })).state === 'granted') await this.enableMic(); } catch { /* not supported */ }
  }
  toggleMute() {
    if (!this.stream) { void this.enableMic(); return; }
    const on = this.mic === 'muted'; for (const t of this.stream.getAudioTracks()) t.enabled = on; this.set(on ? 'on' : 'muted');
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
  setSpatial(on: boolean) { if (on !== this.spatial) { this.spatial = on; for (const p of this.peers.values()) this.mix(p); } }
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
  source(id: number): AudioNode | null { return this.peers.get(id)?.bus ?? null; }
  /** Player ids whose voice currently comes out of a monster. */
  get haunting() { return [...this.haunts.keys()]; }
  private possess(p: Peer, at: THREE.Object3D | null) {
    if (at && !p.throat) p.throat = this.makeThroat(p.bus); const v = p.throat; if (!v) return;
    const now = performance.now(); if (!at) v.left = now; const heard = !!v.at || now - v.left < 150;
    v.hop = at && heard ? HOP : 0; if (at && !heard) this.follow(v, at, true); v.at = at; this.mix(p);
  }
  private follow(v: Throat, at: THREE.Object3D, jump: boolean) { at.updateWorldMatrix(true, false); const e = at.matrixWorld.elements; v.spot.move(e[12], e[13], e[14], jump); }
  /** Recognisable, but wrong: torn edges, a second voice a few milliseconds behind, and a flutter no lung makes. */
  private makeThroat(bus: AudioNode): Throat {
    const c = this.sfx.ctx, gain = c.createGain(), spot = new Spot(c, this.sfx.listener.getInput(), 7, 1.05, 110), high = c.createBiquadFilter(), chest = c.createBiquadFilter(), rough = shaper(c, 0.3), flutter = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), late = c.createDelay(0.05), back = c.createGain(), drift = c.createOscillator(), wide = c.createGain();
    gain.gain.value = 0; high.type = 'highpass'; high.frequency.value = 130; chest.type = 'peaking'; chest.frequency.value = 330; chest.Q.value = 1.1; chest.gain.value = 7;
    flutter.gain.value = 0.8; lfo.frequency.value = 27; depth.gain.value = 0.2; lfo.connect(depth).connect(flutter.gain); late.delayTime.value = 0.017; back.gain.value = 0.55; drift.frequency.value = 0.7; wide.gain.value = 0.004; drift.connect(wide).connect(late.delayTime);
    bus.connect(high).connect(chest).connect(rough).connect(flutter).connect(gain); rough.connect(late).connect(back).connect(gain); gain.connect(spot.panner); lfo.start(); drift.start();
    return { gain, spot, at: null, hop: 0, left: -1e9 };
  }

  private mix(p: Peer) {
    const t = this.sfx.ctx.currentTime, v = p.throat, out = this.spatial && !!v?.at, to = (g: AudioParam, x: number, tau: number) => { g.cancelScheduledValues(t); g.setTargetAtTime(x, t, tau); };
    to(p.audio.gain.gain, this.spatial && !out ? BODY : 0, 0.02); to(p.direct.gain, this.spatial ? 0 : 1, 0.02); if (v) to(v.gain.gain, out && v.hop <= 0 ? HAUNT : 0, v.hop > 0 ? 0.012 : 0.03);
  }
  private open(id: number): Peer {
    const audio = new THREE.PositionalAudio(this.sfx.listener); audio.setRefDistance(2.5); audio.setRolloffFactor(1.4); audio.setMaxDistance(60); audio.setDistanceModel('inverse');
    const c = this.sfx.ctx, direct = c.createGain(), bus = c.createGain(); direct.connect(this.sfx.listener.getInput()); direct.gain.value = audio.gain.gain.value = 0; bus.connect(direct); audio.setNodeSource(bus as unknown as AudioBufferSourceNode);
    const p: Peer = { pc: null, sid: '', ice: [], bus, src: null, audio, direct, throat: null, el: null }; this.peers.set(id, p); this.possess(p, this.haunts.get(id) ?? null); this.mix(p); return p;
  }
  private close(id: number) { const p = this.peers.get(id); if (!p) return; this.hangup(p); this.bank.detach(id); p.audio.removeFromParent(); p.bus.disconnect(); p.audio.gain.disconnect(); p.audio.panner.disconnect(); p.direct.disconnect(); p.throat?.gain.disconnect(); p.throat?.spot.panner.disconnect(); this.peers.delete(id); }
  private hangup(p: Peer) {
    p.pc?.close(); p.pc = null; p.ice = [];
    p.src?.disconnect(); p.src = null;
    if (p.el) { p.el.srcObject = null; p.el.remove(); p.el = null; }
  }
  /** Leaves the room: every voice closed, every remembered phrase and haunting forgotten. */
  reset() { for (const id of [...this.peers.keys()]) this.close(id); this.haunts.clear(); this.bank.clear(); this.me = 0; }
  private signal(to: number, kind: string, payload: unknown) { this.send({ type: 'RtcSignal', to_id: to, kind, payload }); }

  private connect(id: number, p: Peer, sid: string): RTCPeerConnection {
    this.hangup(p); p.sid = sid;
    const pc = p.pc = new RTCPeerConnection({ iceServers: iceServers() });
    pc.onicecandidate = e => { if (e.candidate && p.pc === pc) this.signal(id, 'ice', { sid, c: e.candidate.toJSON() }); };
    pc.ontrack = e => { if (p.pc === pc) this.hear(id, p, new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => { if (p.pc === pc && pc.connectionState === 'failed') this.signal(id, 'hello', null); };
    return pc;
  }
  private hear(id: number, p: Peer, s: MediaStream) {
    // Chromium only pulls remote WebRTC audio into WebAudio while a media element also plays the stream.
    const el = document.createElement('audio'); el.autoplay = true; el.muted = true; el.setAttribute('playsinline', ''); el.style.display = 'none'; el.srcObject = s;
    document.body.appendChild(el); void el.play().catch(() => undefined); p.el = el;
    p.src?.disconnect(); const src = p.src = this.sfx.ctx.createMediaStreamSource(s); src.connect(p.bus); this.bank.attach(id, src);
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
    for (const p of this.peers.values()) { const v = p.throat; if (!v?.at) continue; if (v.hop > 0) { if ((v.hop -= dt) > 0) continue; this.follow(v, v.at, true); this.mix(p); } else this.follow(v, v.at, false); }
    let rms = 0;
    if (this.analyser && this.mic === 'on') { this.analyser.getFloatTimeDomainData(this.buf); for (const v of this.buf) rms += v * v; rms = Math.sqrt(rms / this.buf.length); }
    const target = Math.min(255, Math.max(0, (rms - 0.006) * 1500));
    this.level += (target - this.level) * (1 - Math.exp(-(target > this.level ? 22 : 7) * dt));
    this.sentT += dt; this.sendT += dt; if (this.sendT < 0.1) return; this.sendT = 0;
    const l = Math.round(this.level); if (inRoom && (l !== this.lastSent || (l >= VOICE_NOISE_MIN && this.sentT >= 1))) { this.lastSent = l; this.sentT = 0; this.send({ type: 'VoiceLevel', level: l }); }
  }
}
