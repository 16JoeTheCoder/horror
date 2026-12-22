// P2P voice mesh. Lobby: every voice at full, centred volume. Playing: attached to the speaker's head.
import * as THREE from 'three';
import type { ClientMsg } from '../../../shared/protocol';
import type { Sfx } from './Sfx';

type Signal = (m: ClientMsg) => void;
interface Peer { pc: RTCPeerConnection | null; sid: string; ice: RTCIceCandidateInit[]; audio: THREE.PositionalAudio; direct: GainNode; el: HTMLAudioElement | null }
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
  constructor(private sfx: Sfx, private send: Signal) {}

  /** Call from a click: unlocks audio and asks for the microphone. */
  async enableMic(): Promise<MicState> {
    this.sfx.unlock();
    if (this.stream) return this.mic;
    if (!navigator.mediaDevices?.getUserMedia) return this.set('missing');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) { return this.set((e as DOMException).name === 'NotAllowedError' ? 'denied' : 'missing'); }
    const src = this.sfx.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.sfx.ctx.createAnalyser(); this.analyser.fftSize = 1024; src.connect(this.analyser);
    for (const t of this.stream.getAudioTracks()) t.onended = () => { this.stream = null; this.analyser = null; this.attachAll(); this.set('missing'); };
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
    if (me !== this.me) { this.reset(); this.me = me; }
    for (const id of connected) if (id !== me && !this.peers.has(id)) { this.open(id); this.signal(id, 'hello', null); }
    for (const id of [...this.peers.keys()]) if (!connected.includes(id)) this.close(id);
  }
  anchor(id: number, obj: THREE.Object3D) { const p = this.peers.get(id); if (p && p.audio.parent !== obj) obj.add(p.audio); }
  setSpatial(on: boolean) { if (on !== this.spatial) { this.spatial = on; for (const p of this.peers.values()) this.mix(p); } }
  get connectedPeers() { return [...this.peers.values()].filter(p => p.pc?.connectionState === 'connected').length; }
  get receiving() { return [...this.peers.values()].filter(p => p.el).length; }

  private mix(p: Peer) { p.audio.setVolume(this.spatial ? 1.6 : 0); p.direct.gain.value = this.spatial ? 0 : 1; }
  private open(id: number): Peer {
    const audio = new THREE.PositionalAudio(this.sfx.listener); audio.setRefDistance(2.5); audio.setRolloffFactor(1.4); audio.setMaxDistance(60); audio.setDistanceModel('inverse');
    const direct = this.sfx.ctx.createGain(); direct.connect(this.sfx.listener.getInput());
    const p: Peer = { pc: null, sid: '', ice: [], audio, direct, el: null }; this.mix(p); this.peers.set(id, p); return p;
  }
  private close(id: number) { const p = this.peers.get(id); if (!p) return; this.hangup(p); p.audio.removeFromParent(); p.direct.disconnect(); this.peers.delete(id); }
  private hangup(p: Peer) {
    p.pc?.close(); p.pc = null; p.ice = [];
    if (p.audio.source) { try { p.audio.disconnect(); (p.audio.source as unknown as AudioNode).disconnect(); } catch { /* already gone */ } }
    if (p.el) { p.el.srcObject = null; p.el.remove(); p.el = null; }
  }
  reset() { for (const id of [...this.peers.keys()]) this.close(id); }
  private signal(to: number, kind: string, payload: unknown) { this.send({ type: 'RtcSignal', to_id: to, kind, payload }); }

  private connect(id: number, p: Peer, sid: string): RTCPeerConnection {
    this.hangup(p); p.sid = sid;
    const pc = p.pc = new RTCPeerConnection({ iceServers: iceServers() });
    pc.onicecandidate = e => { if (e.candidate && p.pc === pc) this.signal(id, 'ice', { sid, c: e.candidate.toJSON() }); };
    pc.ontrack = e => { if (p.pc === pc) this.hear(p, new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => { if (p.pc === pc && pc.connectionState === 'failed') this.signal(id, 'hello', null); };
    return pc;
  }
  private hear(p: Peer, s: MediaStream) {
    // Chromium only pulls remote WebRTC audio into WebAudio while a media element also plays the stream.
    const el = document.createElement('audio'); el.autoplay = true; el.muted = true; el.setAttribute('playsinline', ''); el.style.display = 'none'; el.srcObject = s;
    document.body.appendChild(el); void el.play().catch(() => undefined); p.el = el;
    p.audio.setMediaStreamSource(s); (p.audio.source as unknown as AudioNode).connect(p.direct); this.mix(p);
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

  /** RMS to 0..255, smoothed, sent at 10 Hz and only when it changes. */
  update(dt: number, inRoom: boolean) {
    let rms = 0;
    if (this.analyser && this.mic === 'on') { this.analyser.getFloatTimeDomainData(this.buf); for (const v of this.buf) rms += v * v; rms = Math.sqrt(rms / this.buf.length); }
    const target = Math.min(255, Math.max(0, (rms - 0.006) * 1500));
    this.level += (target - this.level) * (1 - Math.exp(-(target > this.level ? 22 : 7) * dt));
    this.sendT += dt; if (this.sendT < 0.1) return; this.sendT = 0;
    const l = Math.round(this.level); if (inRoom && (l !== this.lastSent)) { this.lastSent = l; this.send({ type: 'VoiceLevel', level: l }); }
  }
}
