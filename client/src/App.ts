// Client composition root: owns the renderer, the frame loop and the wiring between net, world, FPS,
// physics, audio and UI. MAIN owns this file; features live in their own folders.
import { disposeRedlineClient, initRedlineClient, updateRedlineClient } from './zombies/entry';
import * as THREE from 'three';
import type { BuildKind, StructureSnap, BreakableSnap, GameEvent, PickupSnap, PlayerSnap, Snapshot, TrapSnap, Vec3, WatchSnap, WorldInit } from '../../shared/protocol';
import { ARRIVAL_SEC, CARRY_LIFT, MAX_PLAYERS, REVIVE_RANGE } from '../../shared/protocol';
import { perk } from '../../shared/characters';
import { BossSfx } from './audio/Boss';
import { DamSfx } from './audio/Dam';
import { Dread } from './audio/Dread';
import { Gear } from './audio/Gear';
import { EngineSfx } from './audio/Engine';
import { HillSfx } from './audio/Hill';
import { OakhavenSfx } from './audio/Oakhaven';
import { Speakers } from './audio/Speakers';
import { ZoneSfx } from './audio/Zones';
import { MimicVoice } from './audio/MimicVoice';
import { MonsterSfx } from './audio/MonsterSfx';
import { Score } from './audio/Score';
import { Sfx, shotSound } from './audio/Sfx';
import { StJudeSfx } from './audio/StJude';
import { LastCall } from './lobby/LastCall';
import { OneTooMany } from './entities/OneTooMany';
import { StormSfx } from './audio/Storm';
import { SurvivorVoice } from './audio/Survivors';
import { VoiceChat } from './audio/VoiceChat';
import { WorldSfx } from './audio/World';
import { Avatar } from './entities/Avatar';
import { Hoard } from './entities/Hoard';
import { Npcs } from './entities/Npcs';
import { CharacterAssets } from './entities/Characters';
import { Disguise } from './entities/Disguise';
import { MonsterView } from './entities/Monsters';
import { WATER_HIGH, WATER_LOW } from '../../shared/constants';
import { Finds } from './entities/Finds';
import { Grabs } from './entities/Grab';
import { Lockers } from './entities/Locker';
import { Mules } from './entities/Mule';
import { Trolleys } from './entities/Trolley';
import { Toys } from './entities/Toys';
import { Traps } from './entities/Traps';
import { PartBatch } from './entities/PartBatch';
import { BodycamPass } from './fps/BodycamPass';
import { CarryView } from './fps/CarryView';
import { reach } from './fps/Reach';
import { FpsController } from './fps/FpsController';
import { Spectate, type SpectateMate } from './fps/Spectate';
import { Input } from './fps/Input';
import { depthAt } from './fps/Prediction';
import { beamOf, tint, torchMood } from './fps/Torch';
import { Blast } from './fx/Blast';
import { Cctv } from './fx/Cctv';
import { Effects } from './fx/Effects';
import { FeedCut } from './fx/FeedCut';
import { Flares } from './fx/Flare';
import { Motes } from './fx/Motes';
import { Lightning } from './fx/Lightning';
import { LensWeather } from './fx/LensWeather';
import { PipeArcs } from './fx/PipeArcs';
import { Debrief } from './lobby/Debrief';
import { LobbyView } from './lobby/LobbyView';
import { Modifiers } from './lobby/Modifiers';
import { Director } from './replay/Director';
import { Shelf } from './replay/Export';
import { Lie } from './replay/Lie';
import { Tape } from './replay/Tape';
import { MODELS } from './assets/monsters/registry';
import { auditScareAudio } from './audio/scares/master';
import type { AoMode } from './fps/ContactShadows';
import { SecurityDesk } from './cctv/SecurityDesk';
import { Haunters } from './horror/Haunters';
import { ScareDriver } from './horror/scares/driver';
import type { ArchetypeModel } from './horror/types';
import { SpectatorBar } from './ui/Spectator';
import { SquadMap } from './ui/SquadMap';
import { Beacons } from './world/Beacons';
import { ARCHETYPE_IDS } from '../../shared/monsters';
import { LampPing } from './fx/LampPing';
import { SOUNDS } from './audio/events/registry';
import { SHIFT } from './cctv/events/registry';
import { EVENTS } from './horror/events/registry';
import type { Feature, Stage } from './horror/events/types';
import { make as tapeRecorder } from './tools/tape_recorder';
import { make as drone } from './drone/Drone';
import { make as forestTape } from './audio/tape';
import { SCREENS } from './ui/screens';
import { PROPS } from './world/props/registry';
import type { ArchetypeId, BeaconSnap } from '../../shared/protocol';
import { Profile } from './ui/Profile';
import { ColdOpen, LINES } from './world/ColdOpen';
import { LobbyCrt } from './world/LobbyCrt';
import { LobbyProps } from './world/LobbyProps';
import { Interp, type Pose } from './net/Interp';
import type { MonsterPose } from './net/MonsterPose';
import { Net, authId } from './net/Net';
import { tuned } from './net/tuned';
import { REDLINE } from '../../shared/redline';
import { auditNormalizer } from './voice/normalizer';
import { RagdollSystem, type Ragdoll } from './physics/RagdollSystem';
import { Debris } from './physics/Debris';
import { Physics, initPhysics } from './physics/World';
import { Caption } from './ui/Caption';
import { h, show } from './ui/dom';
import { Hud } from './ui/Hud';
import { Keypad } from './ui/Keypad';
import { Labels } from './ui/Labels';
import { Note } from './ui/Note';
import { Objective } from './ui/Objective';
import { Prompt } from './ui/Prompt';
import { Radio } from './ui/Radio';
import { QUALITY, settings } from './ui/Settings';
import { SurvivalHud } from './ui/Survival';
import { WatchHud } from './ui/Watch';
import { BuildMode } from './build/BuildMode';
import { Ghost } from './build/Ghost';
import { plan } from './build/Rules';
import { Blackwater } from './world/Blackwater';
import { Breakables } from './world/Breakables';
import { Drops } from './world/Drops';
import { Endless } from './world/Endless';
import { Forest } from './world/Forest';
import { Kit } from './world/Kit';
import { Landmarks } from './world/Landmarks';
import { Oakhaven } from './world/Oakhaven';
import { Perches } from './world/Perches';
import { Sky } from './world/Sky';
import { Batch } from './world/Batch';
import { setScans } from './textures/scans';
import { NightAir } from './lighting/NightAir';
import { setTriplanarFast } from './textures/triplanar';
import { Rockfall } from './world/Rockfall';
import { CALM, Storm } from './world/Storm';
import { Structures } from './world/Structures';
import { heightAt, menuWorld } from './world/terrain';
import { StJude } from './world/StJude';
import { Water, type Body } from './world/Water';
import { Zones } from './world/Zones';

const qa = new URLSearchParams(location.search).has('qa');
const canvas = document.getElementById('view') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const loading = h('div', { class: 'load', role: 'status' }, 'Lighting the campfire'); ui.append(loading);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, /* the bodycam pass smooths its own target */ powerPreference: 'high-performance' });
let maxRatio = Math.min(devicePixelRatio, 1.75); let ratio = maxRatio; renderer.setPixelRatio(ratio); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.25; renderer.autoClear = false;
renderer.info.autoReset = false; // counted over a whole frame: shadows, scene, viewmodel and post together
const pass = new BodycamPass(renderer);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(44, 1, 0.06, 220);
const forest = new Forest(scene); forest.build(menuWorld()); forest.setPostGraded(pass.enabled); pass.backdrop = scene; pass.contact.attach(scene);

const NOTHING: readonly PickupSnap[] = [], PUMP_SEC = 45;
const HOSTS = ['shrieker', 'lurker', 'mimic', 'crawler', 'brute'] as const;
const DEV_KEYS: [string, string][] = [['K / J', 'dev: ammo / ragdoll'], ['U / L', 'dev: take a hit / end the match'], ["/ / '", 'dev: next monster / horde'], ['O / I', 'dev: The Extra / wrong camera'], ['Y / ;', 'dev: die / stage clear'], [', / .', 'dev: lightning / blackout'], ['[ / ]', 'dev: lose a leg / other map'], ['8 / 9 / 0', 'dev: silence / something on a branch / behind a trunk']];

type Mode = 'menu' | 'lobby' | 'playing';
let mode: Mode = 'menu', world: WorldInit | null = null, phys: Physics | null = null, dolls: RagdollSystem | null = null, me = 0;
const interp = new Interp(), avatars = new Map<number, Avatar>(), active = new Map<number, { d: Ragdoll; until: number; steer: boolean }>();
const clock = () => performance.now() / 1000;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

async function boot() {
  const [assets, hosts, , auth, six] = await Promise.all([CharacterAssets.load(), MonsterView.load(), initPhysics(), authId(), Promise.all(ARCHETYPE_IDS.map(k => MODELS[k]()))]); const models = Object.fromEntries(ARCHETYPE_IDS.map((k, i) => [k, six[i]])) as Record<ArchetypeId, ArchetypeModel>; const toys = await Toys.load(assets.weapon(1));
  const sfx = new Sfx(); camera.add(sfx.listener); scene.add(camera);
  const fx = new Effects(scene), labels = new Labels(document.getElementById('labels')!), input = new Input(canvas, qa), spectate = new Spectate(), mates: SpectateMate[] = [], aimAt = new THREE.Vector2(); labels.warp = v => pass.warp(v);
  const parts = new PartBatch(scene), monsters = new MonsterView(scene, hosts), disguise = new Disguise(scene, assets, parts), growl = new MonsterSfx(sfx), mimic = new MimicVoice(sfx), cut = new FeedCut(), sky = new Sky(scene), storm = new Storm(scene, forest), drops = new Drops(scene), bolt = new Lightning(scene), stormSfx = new StormSfx(sfx), score = new Score(sfx);
  const mules = new Mules(scene, toys, parts), snares = new Traps(scene, toys, parts), finds = new Finds(scene, toys, parts), grabs = new Grabs(monsters), perches = new Perches(scene), landmarks = new Landmarks(scene), breakables = new Breakables(scene), worldSfx = new WorldSfx(sfx), prompt = new Prompt(), note = new Note();
  const npcs = new Npcs(scene, assets, parts), hoard = new Hoard(scene); monsters.lamps = forest.flashlights;
  const zones = new Zones(), kit = new Kit(scene), oakhaven = new Oakhaven(scene), water = new Water(scene), bodies: Body[] = [], walkers: Body[] = []; 
  const blackwater = new Blackwater(scene), lockers = new Lockers(scene), trolleys = new Trolleys(scene, toys, parts), rockfall = new Rockfall(scene, forest.flashlights); await Promise.all([lockers.ready, trolleys.ready]);
  const structures = new Structures(scene), endless = new Endless(scene), survivalHud = new SurvivalHud(), cold = new ColdOpen(scene, assets, parts, forest, endless), jude = new StJude(scene, renderer), surplus = new OneTooMany(scene, assets), shift = new WatchHud(input); let watch: WatchSnap | null = null;
  let found: readonly PickupSnap[] = [], used: readonly number[] = [], broken: readonly BreakableSnap[] = [], built: readonly StructureSnap[] = [], traps: readonly TrapSnap[] = [], debris: Debris | null = null;
  /** Corpses and limbs that MonsterView draws; everything else a ragdoll system shows belongs to `parts`. */
  const husks = new Set<THREE.Object3D>(), extras: { pose: MonsterPose; worn: PlayerSnap }[] = [], eye = { pos: new THREE.Vector3(), dir: new THREE.Vector3() }, own = new THREE.Vector3();
  // Camera faults are bursts of static, so reduced flashes rule them out as well.
  cold.onSting = seed => scares.play(ARCHETYPE_IDS[seed % ARCHETYPE_IDS.length], seed);
  const ping = new LampPing(scene); let features: Feature[] = [];
  const comfort = (v: typeof settings) => { nightAir.set(v.quality === 'medium' || v.quality === 'high'); haunters.gentle = scares.gentle = beacons.gentle = desk.gentle = v.softFlash; cut.enabled = v.feedCut && !v.softFlash; blackwater.gentle = storm.gentle = bolt.gentle = fx.gentle = pass.gentle = arcs.gentle = fps.gentle = glass.gentle = monsters.gentle = v.softFlash; jude.gentle = judeSfx.gentle = shift.gentle = gear.gentle = cctv.gentle = flares.gentle = blast.gentle = torchMood.gentle = director.gentle = lie.gentle = v.softFlash; input.keys = v.keys; pass.contact.set(v.ao); const q = QUALITY[v.quality]; maxRatio = Math.min(devicePixelRatio, q.ratio); sfx.volume = v.master; voice.follow(v); input.speed = v.sensitivity; input.invert = v.invertY; fps.hip = v.lens; ping.gentle = v.softFlash; ratio = maxRatio; renderer.setPixelRatio(ratio); forest.flashlights[0].castShadow = q.shadows; forest.setFireShadowInterval(q.fireShadowInterval); setTriplanarFast(q.fastTriplanar); setScans(true); pass.setQuality(q); farScale = q.farScale; };
  let farScale = 1;
  const haunters = new Haunters(scene, models, sfx), scares = new ScareDriver(models, sfx), map = new SquadMap(), beacons = new Beacons(scene), desk = new SecurityDesk(scene, renderer, input, jude, (on, cam) => { haunters.lens(on); for (const f of features) f.lens?.(on, cam); }), bar = new SpectatorBar(); let marks: readonly BeaconSnap[] = [];
  let hud = new Hud(false), nextHost = 0;
  const motes = new Motes(scene), flares = new Flares(scene, motes), blast = new Blast(fx, motes), cctv = new Cctv(renderer, scene), keypad = new Keypad();
  blackwater.screens.hall.material.map = cctv.texture('screen_hall'); blackwater.screens.mine.material.map = cctv.texture('screen_mine');

  const crt = new LobbyCrt(scene, parts), trophies = new LobbyProps(scene, parts), tape = new Tape(), director = new Director(renderer, assets, hosts), lie = new Lie(renderer, [blackwater.screens.hall, blackwater.screens.mine]), debrief = new Debrief(), record = new Profile(), mods = new Modifiers(mask => net.send({ type: 'LobbySetModifiers', mask })), shelf = new Shelf(renderer, director, m => net.send(m));
  director.onStamp = () => sfx.play('dirt', crt.screen.getWorldPosition(new THREE.Vector3()));
  const zoneSfx = new ZoneSfx(sfx), oak = new OakhavenSfx(sfx), dam = new DamSfx(sfx, zoneSfx), gear = new Gear(sfx, zoneSfx), judeSfx = new StJudeSfx(sfx, zoneSfx), engine = new EngineSfx(sfx), goal = new Objective(), radio = new Radio(), glass = new LensWeather(); const lastCall = new LastCall(sfx, debrief, radio);
  const net = new Net(auth, { world: onWorld, snapshot: onSnapshot, event: onEvent, cue: (id, b) => { if (mode !== 'playing') return; jude.cue(id, b); judeSfx.cue(id, b); shift.cue(id, b, nameOf); fps.cue(id, b, me); }, rtc: (f, k, p) => void voice.onSignal(f, k, p), error: onError, end: m => { surplus.leave(m.won, m.mode); for (const f of features) f.end?.(m); debrief.show(m, interp.latest?.players ?? [], me); }, profile: p => { record.set(p); trophies.set(p.badges); }, link: up => show(banner, !up) });
  const voice = new VoiceChat(sfx, m => net.send(m)), speakers = new Speakers(sfx, id => voice.source(id)); radio.onLine = () => sfx.play('signal'); judeSfx.bank = voice.bank; keypad.onKey = last => gear.key(last); flares.onThrow = (k, p) => gear.thrown(k, p); flares.onBounce = (k, p, v) => gear.bounce(k, p, v);
  const banner = h('div', { class: 'banner', role: 'alert', hidden: true }, 'Connection lost. Reconnecting');
  const crew = { volume: (id: number) => voice.trimOf(id), setVolume: (id: number, k: number) => voice.trim(id, k), mod: (id: number, block: boolean) => net.send({ type: 'HostMod', id, block }), level: (id: number) => voice.levels().find(l => l.id === id) ?? null };
  settings.squad.act = crew; voice.onTrouble = t => settings.trouble(t); scares.clip = () => voice.clip(Math.floor(Math.random() * 1e9));
  const lobby = new LobbyView({
    squad: crew,
    create: n => net.join(n), join: (n, c) => net.join(n, c), mic: () => void voice.enableMic(), mute: () => voice.toggleMute(), gesture: () => sfx.unlock(),
    pick: id => net.send({ type: 'LobbySelectChar', char_id: id }), start: () => net.send({ type: 'LobbyStartMatch' }), setMode: m => net.send({ type: 'LobbySetMode', mode: m }), bots: n => net.send({ type: 'LobbyBots', n }),
  });
  debrief.onRetry = () => { sfx.unlock(); net.send({ type: 'LobbyStartMatch' }); };
  voice.onScream = () => gear.deafen(0.6);
  voice.onMic = s => { lobby.setMic(s); sendMic(); };
  /** Muted players are easier prey, so the server needs to know; repeated after every join. */
  const sendMic = () => net.send({ type: 'MicState', on: voice.mic === 'on' });
  const fps = new FpsController(camera, assets, input, {
    send: f => net.send({ type: 'InputFrame', ...f }), step: () => { if (!oak.wade(fps.depth, null)) sfx.play('step'); else sfx.steps++; }, roll: () => sfx.play('roll'),
    sound: (k, at) => sfx.play(k, at ?? null),
    shot: slot => { const atts = fps.me?.atts ?? 0; cut.stop(); sfx.play(shotSound(slot, atts)); if (slot !== 3) { fps.vm.muzzle(camera, _a); fx.flash(_a, _b.set(0, 0, 1), atts & 1 ? 0.2 : slot === 4 ? 1.3 : slot === 1 ? 1 : 0.35, false); } },
  });
  const nightAir = new NightAir(renderer, [scene, fps.vm.scene]);
  const arcs = new PipeArcs(fps.vm), dread = new Dread(sfx, voice.bank), bossSfx = new BossSfx(sfx, zoneSfx, dread), hillSfx = new HillSfx(sfx, dread), survivors = new SurvivorVoice(sfx, dread), caption = new Caption(); bossSfx.onFoot = k => fps.jolt(k); survivors.onLine = (n, t, sec, how) => caption.say(n, t, sec, how); survivors.onCut = () => caption.cut(); ui.append(caption.root); comfort(settings); settings.onChange = comfort;
  // CS16: everything new hangs on one stage. What came last stays true until something newer comes.
  const last16: { scaling: Stage['scaling']; setup: Stage['setup']; shift: Stage['shift'] } = { scaling: null, setup: null, shift: null };
  const stage: Stage = {
    scene, camera, ui, lobby: lobby.extra, input, fps, sfx, voice, desk, assets, models, pass, forest, cut, dread, get mode() { return mode; }, get world() { return world; }, get snap() { return interp.latest ?? null; }, get phys() { return phys; }, get me() { return mode === 'playing' ? fps.me : null; }, get id() { return me; },
    get scaling() { return last16.scaling; }, get setup() { return last16.setup; }, get shift() { return last16.shift; }, get gentle() { return settings.softFlash; },
    where: id => id === me ? fps.feet : avatars.get(id)?.holder.position ?? null, name: id => nameOf(id), send: m => net.send(m),
  };
  const kinds: Record<string, Feature> = Object.fromEntries(Object.entries({ ...PROPS, ...EVENTS, ...SHIFT, ...SCREENS, tapeRecorder, drone, forestTape, ...Object.fromEntries(Object.entries(SOUNDS).map(([k, m]) => [`${k}Sound`, m])) }).map(([k, m]) => [k, m(stage)])); features = [...Object.values(kinds), { ...initRedlineClient(stage), update: updateRedlineClient, clear: disposeRedlineClient }];
  fps.hands.give(toys.core()); const carryView = new CarryView(fps.vm), build = new BuildMode(input, net, new Ghost(scene, structures));
  shift.onCams = desk.onCams = (a, b) => net.send({ type: 'Cctv', a, b }); desk.onFlood = cam => net.send({ type: 'Floodlight', cam }); desk.onOpen = () => map.close(); desk.onPing = () => { if (!sfx.running) return; const g = sfx.synth.gain(0.16); sfx.synth.tone(g, 'sine', 1180, 1170, 0.22, 1); setTimeout(() => g.disconnect(), 600); };
  map.onClose = () => net.send({ type: 'MapClosed' }); bar.onPing = target => net.send({ type: 'LampPing', target });
  fps.where = id => avatars.get(id)?.holder.position ?? null;
  input.onKey = c => {
    if (features.some(f => f.key?.(c))) return;
    if (mode === 'playing' && (shift.key(c) || (fps.me?.dead && bar.key(c)))) return;
    if (c === 'KeyM' && mode === 'playing' && !desk.open) map.toggle(); if (c === 'Backslash') voice.toggleMute(); if (c === 'KeyN') voice.toggleRadio(); if (c === 'KeyH' && !fps.me?.vehicle) hud.toggleHelp(); if (c === 'KeyP') { pass.enabled = !pass.enabled; forest.setPostGraded(pass.enabled); }
    if (c === 'KeyK') net.send({ type: 'DevAction', kind: 'ammo' }); if (c === 'KeyJ') net.send({ type: 'DevAction', kind: 'ragdoll' });
    if (c === 'KeyU') net.send({ type: 'DevAction', kind: 'hit' }); if (c === 'KeyL') net.send({ type: 'DevAction', kind: 'end' });
    if (c === 'Slash') net.send({ type: 'DevAction', kind: `spawn_${HOSTS[nextHost++ % HOSTS.length]}` }); if (c === 'Quote') net.send({ type: 'DevAction', kind: 'horde' });
    if (c === 'KeyO') net.send({ type: 'DevAction', kind: 'extra' }); if (c === 'KeyI') net.send({ type: 'DevAction', kind: 'feed_cut' });
    if (c === 'Comma') net.send({ type: 'DevAction', kind: 'strike' }); if (c === 'Period') net.send({ type: 'DevAction', kind: 'blackout' });
    if (c === 'KeyY') net.send({ type: 'DevAction', kind: 'die' }); if (c === 'Semicolon') net.send({ type: 'DevAction', kind: 'stage_clear' });
    if (c === 'Digit8') net.send({ type: 'DevAction', kind: 'hush' }); if (c === 'Digit9') net.send({ type: 'DevAction', kind: 'perch' }); if (c === 'Digit0') net.send({ type: 'DevAction', kind: 'peek' });
    if (c === 'BracketLeft') net.send({ type: 'DevAction', kind: 'legless' }); if (c === 'BracketRight') net.send({ type: 'DevAction', kind: world?.map_id === 'pinefall' ? 'map_camp' : 'map_pinefall' });
  };
  input.onButton = b => { if (!fps.me?.dead) return; if (b === 0) spectate.next(mates); else if (b === 2) spectate.back(mates); };
  ui.append(map.root, desk.root, bar.root, build.root, survivalHud.root, shift.root, goal.root, radio.root, prompt.root, keypad.root, note.root, lobby.root, debrief.root, banner); lobby.extra.append(shelf.root, debrief.again, mods.root, record.root); show(prompt.root, false); show(survivalHud.root, false); bindHud(hud); loading.remove();
  canvas.addEventListener('click', () => { if (mode === 'playing') input.lock(); });
  void voice.resumeMic();
  // Title screen: the whole squad waits by the fire.
  for (let i = 0; i < MAX_PLAYERS; i++) addAvatar(-1 - i, i);

  function bindHud(n: Hud) { hud.root.remove(); hud = n; ui.append(n.root); n.resume.onclick = () => { sfx.unlock(); input.lock(); }; }
  function addAvatar(id: number, char: number) { const a = new Avatar(assets, id, char); scene.add(a.holder); parts.adopt(a.holder); avatars.set(id, a); return a; }
  function dropAvatar(id: number) { endDoll(id); const a = avatars.get(id); if (a) { parts.release(a.holder); a.dispose(); avatars.delete(id); } }
  function clearMonsters() { for (const f of features) f.clear?.(); last16.shift = null; ping.clear(); haunters.clear(); scares.clear(); map.close(); desk.clear(); beacons.clear(); marks = []; cold.clear(); surplus.clear(); judeSfx.clear(); shift.clear(); watch = null; bodies.length = 0; dam.clear(); gear.clear(); flares.clear(); motes.clear(); keypad.clear(); grabs.clear(); monsters.face.clear(); oak.clear(); engine.clear(); speakers.clear(); zoneSfx.clear(); goal.clear(); radio.clear(); glass.clear(); cut.stop(); bolt.clear(); stormSfx.clear(); score.clear(); dread.clear(); arcs.clear(); forest.torchStrobe(0); monsters.clear(); npcs.clear(); hoard.clear(); bossSfx.clear(); hillSfx.clear(); survivors.clear(); caption.clear(); disguise.clear(); growl.clear(); mimic.clear(); for (const id of voice.haunting) voice.haunt(id, null); }
  /** Where a monster's voice comes from, whoever it looks like. */
  const mouth = (id: number) => monsters.anchor(id) ?? haunters.anchor(id) ?? disguise.anchor(id);
  function endDoll(id: number) { const r = active.get(id); if (r) { dolls?.remove(r.d); active.delete(id); } const a = avatars.get(id); if (a) a.hidden = false; }

  function onWorld(w: WorldInit) {
    tape.world(w);
    interp.reset(); fps.end(); spectate.reset(); me = w.player_id; lobby.setRoom(w.room_code);
    for (const id of [...avatars.keys()]) dropAvatar(id);
    if (!world || world.seed !== w.seed || world.map_id !== w.map_id || !phys) {
      settling = 6; dolls?.dispose(); dolls = null; debris?.dispose(); debris = null; phys?.dispose(); forest.build(w); perches.build(w); landmarks.build(w); breakables.build(w); endless.build(w); jude.build(w); zones.build(w); kit.build(w); water.build(w); oakhaven.build(w, kit.panes); blackwater.build(w); lockers.build(w); storm.roofs(w.indoors); phys = new Physics(w);
    }
    npcs.clear(); hoard.clear(); monsters.build(w); mules.build(w); trolleys.build(); rockfall.build(w); snares.build(w); finds.clear(); grabs.clear(); fps.pools = w.pools; fps.build(w); dam.build(w); gear.build(w); cctv.build(w); traps = []; debris?.dispose(); debris = new Debris(phys, scene); worldSfx.build(w); zoneSfx.build(w.zones); oak.build(w); bossSfx.build(w); hillSfx.build(w); speakers.build(w.landmarks); note.close(); used = []; broken = []; structures.sync(built = []);
    dolls?.dispose(); npcs.flesh = dolls = new RagdollSystem(phys, scene); // no blood or limbs carried over from the last match
    dolls.onAdd = o => { if (!husks.has(o)) parts.adopt(o); };
    dolls.onGone = o => { if (husks.delete(o)) monsters.release(o); else parts.release(o); };
    map.build(w); desk.build(w); bolt.ground = (x, z) => heightAt(w, x, z); cold.build(w); judeSfx.build(w); shift.build(w); surplus.match(w);
    for (const f of features) f.build?.(w);
    world = w; bindHud(new Hud(w.dev_actions, DEV_KEYS)); setMode('lobby'); sendMic();
  }
  function setMode(m: Mode) { if (m !== 'playing') show(bar.root, false);
    mode = m; clearMonsters(); lie.clear(); if (m === 'lobby') { director.load(tape.cuts); shelf.sync(tape.cuts); shelf.sit(director.playing); } else { director.clear(); shelf.sit(false); debrief.clear(); } lobby.mode(m === 'playing' ? 'none' : m); show(hud.root, m === 'playing'); show(prompt.root, m === 'playing'); show(survivalHud.root, m === 'playing' && interp.latest?.mode === 'survival'); note.close(); build.close(); voice.setSpatial(m === 'playing');
  }
  function onError(code: string, msg: string) {
    if (code === 'replaced' || (['kicked', 'blocked', 'room_not_found'].includes(code) && mode !== 'menu')) {
      fps.end(); document.exitPointerLock?.(); voice.reset(); interp.reset(); for (const id of [...avatars.keys()]) dropAvatar(id); for (let i = 0; i < MAX_PLAYERS; i++) addAvatar(-1 - i, i); show(banner, false); setMode('menu');
    }
    lobby.error(msg);
  }

  let chosen: Snapshot['mode'] | null = null;
  function onSnapshot(s: Snapshot) {
    tape.snapshot(s); settings.players(s.players, me, s.host_id === me);
    if (!world || !phys) return;
    { const at = clock(); interp.push(s, at); mules.push(s, at); trolleys.push(s, at); npcs.push(s, at); } fps.water = s.env.water; if (s.phase === 'playing') flares.sync(s.thrown, s.tick); if (s.breakables) dam.sync(s.breakables); if (s.traps) snares.sync(traps = s.traps); forest.setProps(s.props, false); phys.setProps(s.props); if (s.breakables) { phys.syncBreakables(broken = s.breakables); breakables.sync(broken); blackwater.sync(broken); } if (s.used) landmarks.sync(used = s.used); if (s.pickups) found = s.pickups; if (s.structures) { phys.syncStructures(built = s.structures); structures.sync(built); }
    const mine = s.players.find(p => p.id === me); if (!mine) return; if (qaFear !== null) mine.fear = qaFear;
    if (s.phase === 'playing') {
      if (mode !== 'playing') { setMode('playing'); fps.begin(phys, mine); input.lock(); if (s.match.opening > ARRIVAL_SEC) cold.start(s.match.film); }
      else fps.snapshot(mine, world.characters);
    } else { if (document.pointerLockElement) document.exitPointerLock(); if (s.mode !== chosen) { chosen = s.mode; void (chosen === 'story2' ? blackwater : chosen === 'survival' ? endless : oakhaven).ensureLoaded(); } /* the models of the map they are about to play */ lobby.update(s, me); mods.update(s); }
    if (s.hides) lockers.hides(s.hides); if (s.bashed) breakables.bashed(s.bashed);
    beacons.quiet = world?.map_id === 'pinefall'; if (s.match.beacons) beacons.set(marks = s.match.beacons); if (s.match.poles) desk.poles(s.match.poles);
    if (s.match.watch) { watch = s.match.watch; jude.sync(watch, broken); judeSfx.sync(watch, broken); }
    if (s.match.scaling) { last16.scaling = s.match.scaling; tuned.alone = s.match.scaling.players === 1; }
    { const r = s.match.redline, q = r?.squad.find(q => q.id === me), gun = r?.mgs.find(m => m.operator === me), S = tuned.sector; S.on = !!r; S.burst = !!q?.burst; S.pinned = !!q?.biter || !!gun; S.arc = gun ? REDLINE.zones[gun.zone].yaw : null; }
    if (s.match.setup) last16.setup = s.match.setup; if (s.match.shift) last16.shift = s.match.shift; for (const f of features) f.snapshot?.(s);
    voice.sync(me, s.players.filter(p => p.connected).map(p => p.id));
    const ids = new Set(s.players.map(p => p.id));
    for (const id of [...avatars.keys()]) if (!ids.has(id)) dropAvatar(id);
    for (const p of s.players) { const a = avatars.get(p.id) ?? addAvatar(p.id, p.char_id); if (a.charId !== p.char_id) a.setCharacter(p.char_id); }
  }

  /** The bitten friend my syringe would reach, by name (CS17). */
  function bitten(s: Snapshot): string {
    const r = s.match.redline; if (!r || tuned.sector.pinned || !fps.alive || !r.squad.find(q => q.id === me)?.syringe) return ''; let best = REVIVE_RANGE, who = 0;
    for (const q of r.squad) { if (q.id === me || q.infected <= 0) continue; const p = s.players.find(p => p.id === q.id); if (!p || p.dead) continue; const d = Math.hypot(p.p[0] - fps.feet.x, p.p[1] - fps.feet.y, p.p[2] - fps.feet.z); if (d <= best) { best = d; who = q.id; } }
    return who ? nameOf(who) : '';
  }
  /** For the checks: what the ghost of player `id` would say to this wish. */
  function wouldBuild(kind: BuildKind, p: Vec3, yaw: number, id: number) {
    const s = interp.latest!, m = s.players.find(p => p.id === id)!; return plan(kind, p, yaw, { world: world!, phys: phys!, me: m, feet: { x: m.p[0], y: m.p[1], z: m.p[2] }, scrap: m.scrap, structures: built, players: s.players, enemies: interp.enemies }).no;
  }
  const nameOf = (id: number) => interp.latest?.players.find(p => p.id === id)?.name ?? 'Someone';
  function startDoll(id: number, impulse: Vec3, sec: number, steer: boolean) {
    const a = avatars.get(id), s = interp.latest?.players.find(p => p.id === id); if (!a || !s || !dolls) return;
    endDoll(id); if (id === me) poseSelf(a, s, 0); a.letGo();
    const d = dolls.spawn(a.root, _a.fromArray(s.v), impulse, a.ctrl.severed); active.set(id, { d, until: clock() + sec, steer }); a.hidden = true; a.root.visible = false;
  }
  /** The local avatar is invisible in first person but must be posed before it becomes a ragdoll. */
  function poseSelf(a: Avatar, s: PlayerSnap, dt: number) { a.updatePlaying(dt, fps.feet.x, fps.feet.y + 0.02, fps.feet.z, input.yaw, input.pitch, s); }

  function onEvent(e: GameEvent) {
    tape.event(e); lie.event(e, me); for (const f of features) f.event?.(e);
    if (mode !== 'playing' || !world || !phys || !dolls) return; fps.event(e); haunters.event(e); desk.event(e); judeSfx.event(e); dam.event(e); bossSfx.event(e); hillSfx.event(e); survivors.event(e); prompt.event(e);
    { const id = e.kind === 'torch' ? e.target : e.kind === 'interact' ? e.by : 0; gear.event(e, id && id !== me ? avatars.get(id)?.holder.position ?? fps.feet : fps.feet, id === me); if (e.kind === 'interact') keypad.event(e, e.by === me); }
    if (e.kind === 'explosion') blast.at(e.p, e.radius);
    grabs.event(e); snares.event(e); rockfall.event(e); lockers.event(e); if (e.kind === 'decoy' || e.kind === 'boss') monsters.event(e, _a.fromArray(e.p)); else if (e.kind === 'npc') npcs.event(e); else if (e.kind === 'hoard') { endDoll(e.target); hoard.event(e); if (fps.alive) dread.drag(e.path); } else if (e.kind === 'rattle') { const d = world.breakables.find(b => b.id === e.door); monsters.event(e, d ? _a.set(d.p[0], d.p[1] + 1, d.p[2]) : null); }
    switch (e.kind) {
      case 'shot_fx': {
        const own = e.by === me, a = avatars.get(e.by), atts = interp.latest?.players.find(p => p.id === e.by)?.atts ?? 0, eye = _a.fromArray(e.p), dir = _b.fromArray(e.dir), at = eye.clone();
        if (!own || !fps.consumePredicted()) { sfx.play(shotSound(e.weapon, atts), own ? null : at); if (own) fps.vm.fire(e.weapon); }
        if (!own) a?.fire(e.weapon);
        if (e.weapon === 3) break;
        const end = eye.clone().addScaledVector(dir, phys.ray(eye, dir, 90)), from = own ? fps.vm.muzzle(camera, new THREE.Vector3()) : a ? a.muzzle(new THREE.Vector3()) : at;
        fx.tracer(from, end, world.weapons[e.weapon - 1].speed * 1.6); if (!own) fx.flash(from, dir, atts & 1 ? 0.2 : e.weapon === 4 ? 1.3 : e.weapon === 1 ? 1 : 0.35);
        break;
      }
      case 'impact': { const flesh = e.surface === 'player' || e.surface === 'enemy', hard = e.surface === 'prop';
        fx.impact(e.p, e.n, flesh ? 'player' : e.surface === 'world' ? 'world' : 'prop', THREE.MathUtils.clamp(camera.position.distanceTo(_a.fromArray(e.p)) / 3, 0.12, 1)); if (e.surface !== 'wood' && e.surface !== 'metal') sfx.play(hard ? 'clang' : e.surface === 'enemy' ? 'flesh' : flesh ? 'hit' : 'dirt', new THREE.Vector3().fromArray(e.p)); break; }
      case 'breakable_hit': {
        const b = world.breakables.find(b => b.id === e.id); worldSfx.event(e, _a.fromArray(e.p)); if (!b) break;
        if (e.broken) { phys.setBreakable(e.id, false); breakables.shatter(e.id); debris?.burst(b, e.impulse); } else breakables.hit(e.id, e.p); break;
      }
      case 'structure_built': worldSfx.event(e, _a.fromArray(e.p)); break;
      case 'structure_hit': {
        worldSfx.event(e, _a.fromArray(e.p)); const t = built.find(t => t.id === e.id);
        if (!e.destroyed) structures.hit(e.id);
        else if (t) { phys.dropStructure(e.id); structures.sync(built = built.filter(x => x !== t)); debris?.structure(t.kind, t.p, t.yaw, e.impulse); } break;
      }
      case 'wave': worldSfx.event(e, _a.copy(fps.feet)); survivalHud.wave(e.night, e.day); break;
      case 'carry': endDoll(e.target); worldSfx.event(e, e.by === me ? _a.copy(fps.feet) : _a.copy(avatars.get(e.by)?.holder.position ?? fps.feet)); if (e.on && e.target === me) hud.say(`${nameOf(e.by)} is carrying you`); break;
      case 'interact':
        if (e.what === 'seat') engine.event(e, avatars.get(e.by)?.holder.position ?? fps.feet); if (e.what === 'gate') oak.event(e, fps.feet); if (e.what === 'radio') radio.call(e.key, interp.latest?.match.stage ?? '');
        if (e.what === 'door' && e.key !== 'locked') phys.setBreakable(e.id, e.key === 'shut');
        worldSfx.event(e, e.by === me ? _a.copy(fps.feet) : _a.copy(avatars.get(e.by)?.holder.position ?? fps.feet));
        if (e.by === me && e.what === 'note') note.open(e.key); else if (e.what === 'fuse') hud.say(`${nameOf(e.by)} has the fuse`); break;
      case 'grab': if (e.drag) hud.say(e.target === me ? 'It has you. Shoot it until it lets go' : `${nameOf(e.target)} is being dragged off. Shoot it`); if (e.target === me) { const m = interp.enemies.find(m => m.id === e.by); if (m) fps.grab.start(e.by, m.kind, e.drag); } oak.event(e, avatars.get(e.target)?.holder.position ?? fps.feet); break;
      case 'bell': oakhaven.ring(); if (world.map_id === 'endless') { survivalHud.bell(); endless.ring(); } // falls through
      case 'trap': case 'core': case 'trip': { const id = e.kind === 'trip' ? e.target : e.by; oak.event(e, avatars.get(id)?.holder.position ?? fps.feet); break; }
      case 'vehicle_crash': engine.event(e, fps.feet); break;
      case 'radio': radio.say(e.speaker, e.text); break;
      case 'jam_click': sfx.play('jam', e.by === me ? null : avatars.get(e.by)?.holder.position.clone() ?? null); break;
      case 'hit_impulse':
        if (e.ragdoll) startDoll(e.target, e.impulse, 2.6, false);
        else { if (e.by === me) hud.hit(); if (e.target === me) { hud.damage(e.dmg); cut.stop(); } dolls.blood.burst(_a.fromArray(e.p), _b.fromArray(e.impulse).multiplyScalar(0.15), 6); if (e.weapon === 3) sfx.play('clang', new THREE.Vector3().fromArray(e.p)); }
        break;
      case 'limb_sever': {
        const a = avatars.get(e.target); if (!a || a.ctrl.severed.has(e.limb)) break;
        if (e.target === me) { const s = interp.latest?.players.find(p => p.id === me); if (s) poseSelf(a, { ...s, limbs: 0 }, 0); }
        const bone = a.ctrl.bones[e.limb]; dolls.sever(bone, a.ctrl.bones[`stump_${e.limb}`], e.impulse); a.ctrl.chop(e.limb);
        const doll = active.get(e.target)?.d.root; const db = doll?.getObjectByName(e.limb); if (db) db.visible = false; const ds = doll?.getObjectByName(`stump_${e.limb}`); if (ds) ds.visible = true;
        sfx.play('chop', a.holder.position.clone()); break;
      }
      case 'player_downed': if (e.target === me) cut.stop(); startDoll(e.target, e.impulse, 1.5, true); sfx.play('down', e.target === me ? null : avatars.get(e.target)?.holder.position.clone() ?? null); hud.say(e.by === e.target || !e.by ? `${nameOf(e.target)} went down` : `${nameOf(e.by)} dropped ${nameOf(e.target)}`); break;
      case 'player_revived': endDoll(e.target); sfx.play('revive', e.target === me ? null : avatars.get(e.target)?.holder.position.clone() ?? null); hud.say(`${nameOf(e.by)} revived ${nameOf(e.target)}`); break;
      // The one who gets up is the body: no second one stays on the floor. My own camera lies on mine.
      case 'turned': { hud.say(e.target === me ? 'You are one of them now' : `${nameOf(e.target)} is one of them now`); const r = active.get(e.target), v = avatars.get(e.target); if (r && e.target !== me) { dolls.remove(r.d); active.delete(e.target); if (v) { v.hidden = true; v.root.visible = false; } } break; }
      case 'player_died': startDoll(e.target, [0, 1.5, 0], Infinity, false); hud.say(`${nameOf(e.target)} ${tuned.sector.on ? 'is dead' : 'bled out'}`); break;
      case 'lens_crack': if (e.target === me) sfx.play('glass'); break;
      case 'player_respawned': if (e.target === me) spectate.reset(); endDoll(e.target); break;
      case 'stage': hud.stage(e.what); break;
      case 'shriek': monsters.cry(e.id); // falls through: it is heard as well
      case 'enemy_attack': growl.event(e, _a.fromArray(e.p)); break;
      case 'enemy_hit': growl.event(e, _a.fromArray(e.p)); dolls.blood.burst(_a, _b.fromArray(e.impulse).multiplyScalar(0.12), e.weak ? 12 : 5); if (e.by === me) hud.hit(e.weak); break;
      case 'enemy_sever': {
        const o = monsters.sever(e.id, e.limb); if (!o) break;
        growl.event(e, o.getWorldPosition(_a)); husks.add(o); dolls.gib(o, e.impulse); break;
      }
      case 'enemy_died': {
        growl.event(e, _a.fromArray(e.p)); const p = interp.monsters(clock()).find(p => p.id === e.id), o = monsters.detach(e.id);
        if (o) { husks.add(o); dolls.adopt(o, p ? new THREE.Vector3(Math.sin(p.yaw) * p.speed, 0, Math.cos(p.yaw) * p.speed) : new THREE.Vector3(), e.impulse); }
        break;
      }
      case 'mimic_broadcast': { // every client picks the same phrase, from its own memory of that voice
        const at = mouth(e.monster_id); if (at) mimic.say(voice.bank, e.victim_id, e.clip_seed, at, (x, y, z) => { const c = camera.position; return !!phys?.walled(c, x - c.x, y - c.y, z - c.z); }); break;
      }
      case 'dead_air': voice.deadAir(e.target, e.monster); break;
      case 'lamp_flicker': ping.start(e.p, e.seconds); sfx.play('signal', new THREE.Vector3(...e.p)); break;
      case 'scare_cue': break; // horror/events/ambush.ts
      case 'scare': if (e.target === me && fps.alive) dread.scare(e.what, e.side); break;
      case 'silence': if (e.target === me) dread.silence(e.seconds); break;
      case 'perch_drop': perches.drop(e.p); dread.bark(e.p); break;
      case 'lightning': storm.flash(e.p, e.power); if (!settings.softFlash) pass.silhouette(0.12); bolt.strike(e.p, e.power, e.delay === 0); stormSfx.thunder(e.power, e.delay); break;
      case 'rod_hum': if (e.target === me) { hud.hum(e.seconds); stormSfx.hum(e.seconds); arcs.set(1); } break;
      case 'blackout': hud.blackout(e.on); sfx.play(e.on ? 'blackout' : 'power'); break;
      case 'pickup': hud.pickup(e.item, e.by === me ? null : nameOf(e.by)); sfx.play('ammo', e.by === me ? null : avatars.get(e.by)?.holder.position.clone() ?? null); break;
      case 'feed_cut': if (e.target === me && fps.alive) { cut.start(e.source, e.seconds); if (cut.active) sfx.play('signal'); } break;
    }
  }

  const strides = new Map<number, number>(), seen = new Set<number>(), others: PlayerSnap[] = [];
  function frame(dt: number) {
    renderer.info.reset();
    const w = innerWidth, hh = innerHeight, now = clock();
    if (renderer.domElement.clientWidth !== lastW || hh !== lastH || camera.aspect !== w / hh) { lastW = renderer.domElement.clientWidth; lastH = hh; renderer.setSize(w, hh, false); camera.aspect = fps.vm.camera.aspect = w / hh; camera.updateProjectionMatrix(); pass.setSize(w, hh); }
    const s = interp.latest; seen.clear();
    forest.torches.begin();

    if (mode === 'menu') { let i = 0; for (const a of avatars.values()) { const g = (i - 2.5) * 0.46; a.updateLobby(dt, Math.sin(g) * 2.9, 0, -Math.cos(g) * 2.3, -g * 0.45); i++; } lobby.camera(camera, dt, voice.level, false); }
    else if (mode === 'lobby' && s) {
      for (const p of s.players) {
        const a = avatars.get(p.id); if (!a) continue; a.holder.visible = p.connected; if (!p.connected) continue;
        a.setVoice(p.id === me ? voice.level : p.voice); a.updateLobby(dt, p.p[0], p.p[1], p.p[2], p.yaw); voice.anchor(p.id, a.holder); seen.add(p.id);
      }
      lobby.camera(camera, dt, voice.level, true); shelf.camera(camera, dt, crt.screen); if (director.playing) director.update(dt, s.tick, camera, crt.screen);
      for (const id of seen) { const p = s.players.find(p => p.id === id)!; labels.set(id, _a.copy(avatars.get(id)!.holder.position).setY(2.12), camera, { name: p.name, tag: `${p.ready ? 'READY' : p.id === s.host_id ? 'Host' : ''}${p.no_mic ? `${p.ready || p.id === s.host_id ? ', ' : ''}no mic` : ''}`, tone: p.ready ? 'ready' : '', slot: p.slot, talking: p.voice > 12, revive: 0, fade: 1 }); }
    } else if (mode === 'playing' && s && world && phys && dolls) {
      const poses = interp.monsters(now); // once a frame: everybody below reads the same list
      phys.update(dt); debris?.update(dt); carryView.update(fps.me!, fps.me!.carrying ? s.players.find(p => p.id === fps.me!.carrying) ?? null : null, dt);
      const bearer = fps.me?.carried_by ? interp.sample(fps.me.carried_by, now) : null;
      if (bearer) fps.ride.set(bearer.x - Math.sin(bearer.yaw) * 0.3, bearer.y + CARRY_LIFT, bearer.z - Math.cos(bearer.yaw) * 0.3);
      mules.steer(fps.seat.wheel, fps.me!.vehicle && fps.me!.seat === 0 ? fps.me!.vehicle : 0); mules.update(now, dt); trolleys.update(now, dt); npcs.update(now, dt, camera.position); fps.cart = fps.me!.vehicle ? mules.cart(fps.me!.vehicle)?.root ?? null : null;
      fps.captor = fps.me!.grabbed_by ? poses.find(m => m.id === fps.me!.grabbed_by) ?? null : null; fps.jaw = fps.captor ? monsters.anchor(fps.captor.id) : null; fps.loud = voice.level / 255;
      fps.update(dt, world.characters, world.weapons, THREE.MathUtils.clamp(1 - fps.feet.distanceTo(forest.fireLight.position) / 15, 0, 1), fx.flashLight.intensity);
      build.update(dt, fps, world, phys, s, built); if (s.mode === 'survival') { survivalHud.update(s.match, fps.me!); endless.setTier(s.match.campfire); endless.night(s.match.night, s.match.stage === 'night'); }
      // Final camera first: labels below are projected with it.
      for (const [id, r] of active) { // a Map may lose the entry it stands on
        const sp = s.players.find(p => p.id === id);
        if (r.steer && r.until - now < 0.55 && sp) r.d.steer(_a.fromArray(sp.p), dt);
        if (now > r.until) endDoll(id);
      }
      dolls.update(dt);
      grabs.update(dt); hosted(s, poses, dt); snares.update(dt);
      mates.length = 0; for (const p of s.players) { if (p.id === me || !p.connected || p.dead) continue; const q = interp.sample(p.id, now); if (q) mates.push({ id: p.id, x: q.x, y: q.y, z: q.z, yaw: q.yaw, pitch: q.pitch, crouch: p.crouch, downed: p.downed }); }
      if (fps.me!.dead) spectate.update(dt, camera, phys, active.get(me)?.d.root ?? null, mates); else orbitSelf(dt);
      own.copy(camera.position); nape.position.set(0, 0, 0.6).applyQuaternion(camera.quaternion).add(own);
      const foreign = cut.apply(camera, cut.active && monsters.eye(cut.source, eye.pos, eye.dir, fps.feet) ? eye : null, dt) || cold.apart;
      let revive: PlayerSnap | null = null; const can = reach(world, used, broken, fps.me!, fps.hand(_a), fps.aimDir, phys, s.players, { vehicles: s.vehicles, traps, pickups: found, trolleys: s.trolleys, npcs: s.npcs }); prompt.cure = bitten(s); prompt.set(tuned.sector.pinned ? [] : can, nameOf, s.match, fps.me); note.near(fps.feet);
      for (const r of can) if (r.act === 'revive') revive = s.players.find(p => p.id === r.id) ?? null;
      for (const p of s.players) {
        const a = avatars.get(p.id); if (!a) continue;
        a.holder.visible = p.connected;
        if (p.id === me) { a.mount(grabs.mount(p) ?? mules.mount(p)); a.snare(snares.under(p)); const put = p.dead && p.propped > 0; a.hidden = (!foreign && !put) || active.has(me); if (put) a.updatePlaying(dt, p.p[0], p.p[1], p.p[2], p.yaw, 0, p); else if (foreign) poseSelf(a, p, dt); a.root.visible = !a.hidden; a.ring.visible = false; if (!put) a.holder.position.copy(fps.feet); if (p.limbs !== maskOf(a)) a.syncLimbs(p.limbs); if (p.light && fps.alive) { if (p.vehicle && p.seat === 0 && mules.headlight(p.vehicle, _c, _b)) torch(_c, _b, p, true); else torch(own, fps.aimDir, p); } else if (p.light) dropped(p); continue; }
        const q = interp.sample(p.id, now); if (!q || !p.connected) continue;
        a.mount(grabs.mount(q.s) ?? mules.mount(q.s)); a.snare(snares.under(q.s)); a.setVoice(p.voice); a.updatePlaying(dt, q.x, q.y, q.z, q.yaw, q.pitch, q.s); voice.anchor(p.id, a.holder); footsteps(p.id, q, dt);
        if (q.s.light && (q.s.downed || q.s.dead)) dropped(p); else if (q.s.light) { _b.set(Math.sin(q.yaw) * Math.cos(q.pitch), Math.sin(q.pitch), Math.cos(q.yaw) * Math.cos(q.pitch)); const cart = q.s.vehicle !== 0 && q.s.seat === 0 && !!mules.headlight(q.s.vehicle, _c, _b); if (!cart) a.muzzle(_c); torch(_c, _b, p, cart); }
        // Somebody on your own back would hang in front of the lens; CarryView shows them instead.
        const other = p.carrying || p.carried_by; a.carry(p.carrying ? 'carrier' : other ? 'rider' : null, other ? avatars.get(other) : undefined); if (!active.has(p.id)) a.root.visible = !(a.hidden = p.carried_by === me || p.locker > 0);
        const d = Math.hypot(q.x - fps.feet.x, q.z - fps.feet.z);
        if (fps.me?.dead && p.id === spectate.watching) continue;
        if (p.downed && d < REVIVE_RANGE && revive === p) continue; // the revive prompt already names them
        seen.add(p.id); const r = active.get(p.id); if (r) r.d.hips(_a).setY(_a.y + 0.6); else _a.set(q.x, q.y + (p.downed ? 0.95 : p.crouch ? 1.55 : 2.08), q.z);
        labels.set(p.id, _a, camera, { name: p.name, tag: p.downed ? `${Math.ceil(p.bleedout)} s` : '', tone: p.downed || p.dead ? 'down' : '', slot: p.slot, talking: p.voice > 12, revive: p.downed ? p.revive : 0, fade: p.downed ? 1 : THREE.MathUtils.clamp((30 - d) / 14, 0, 1) });
      }
      // The Extra walks with a light in its hand, like one of you.
      for (const e of extras) if (disguise.beam(e.pose.id, _c, _b)) torch(_c, _b, e.worn, true, `x${e.pose.id}`);
      forest.torches.end(dt, camera.position);
      const held = fps.captor && !fps.grab.drag && fps.alive ? fps.captor : null;
      if (held) { monsters.face.show(held.kind, fps.grab.k, camera); monsters.face.aim(forest.flashlights[0], camera); } else monsters.face.clear();
      sfx.pulse(fps.me!, Math.hypot(fps.me!.v[0], fps.me!.v[2]), dt);
      const weapon = world.weapons[fps.me!.weapon - 1];
      others.length = 0; for (const p of s.players) if (p.id !== me) others.push(p);
      hud.update(dt, fps.me!, others, { ads: fps.ads, spread: weapon.spread * (1 - fps.ads * 0.7), mic: voice.mic, level: voice.level, canRevive: fps.alive ? revive : null, mag: fps.me!.ammo[0], rollCd: fps.rollCd, rollMult: world.characters[fps.me!.char_id].roll_cooldown, aim: pass.warp(aimAt.copy(fps.aim)), cams: mates.length, watching: fps.me!.dead && spectate.watching ? nameOf(spectate.watching) : '', survival: s.mode === 'survival', bpm: sfx.bpm, beat: sfx.beat, monsters: poses, elapsed: s.match.elapsed, light: beamOf(fps.me!, now) });
      if (!hud.humming) { stormSfx.hum(0); arcs.set(0); } arcs.update(dt);
      dread.update(dt, camera, fps.feet, Math.hypot(fps.me!.v[0], fps.me!.v[2]) > 0.6);
      { const c = camera.position, open = !sfx.indoors(c.x, c.y, c.z) && zoneSfx.here?.kind !== 'crypt' && zoneSfx.here?.kind !== 'cave' && zoneSfx.here?.kind !== 'waterfall', m = poses;
        dam.update(s, c, dt); gear.update(fps.me!, beamOf(fps.me!, now), flares.burning, found, c, dt); keypad.update(dt); bossSfx.update(s, m, c, dt); hillSfx.update(s, c, dt); survivors.update(npcs, dt); caption.update(dt); radio.follow(s.match.stage);
        zoneSfx.update(c.x, c.y, c.z); oak.update(s, found, m, c, dt); engine.update(s.vehicles, c.x, c.y, c.z, dt); speakers.update(s.players, c.x, c.y, c.z); goal.update(s.match, dt, fps.alive, { x: fps.feet.x, z: fps.feet.z, yaw: input.yaw, beacons: marks }); radio.update(dt);
        glass.update(dt, { rain: s.env.rain, open, spray: zoneSfx.here?.kind === 'waterfall' && !jude.here ? 1 : 0, pitch: camera.rotation.x, air: fps.me!.dead ? 0 : Math.max(fps.me!.fear, (sfx.bpm - 90) / 80, fps.me!.locker ? 0.5 : 0) }); cine.rain = glass.rain; cine.fog = glass.fog; }
      map.update({ players: s.players, me, x: fps.feet.x, z: fps.feet.z, yaw: input.yaw, beacons: marks }); beacons.update(dt, camera.position); ping.update(dt); desk.update(dt, { me: fps.me!, feet: fps.feet, camera, watch, alive: fps.alive }); bar.update(fps.me!.dead, fps.me!, spectate.watching, s.players);
      if (watch) { shift.update(dt, s.match, watch, fps.me!); judeSfx.update(dt, { camera: camera.position, ear: shift.ear, monsters: poses, players: s.players, me: fps.me! }); }
      for (const f of features) f.update?.(dt);
      stormSfx.update(s.env, dt); score.update(s.env.tension, dt); bolt.update(dt);
      show(hud.resume, !input.locked && !desk.open && performance.now() > desk.hushUntil);
    }
    forest.lobbyKey.intensity = mode === 'playing' ? 0 : 1.1;
    // The film, and then the squad stands there. Nothing of the HUD belongs in it.
    if (cold.active) { const r = cold.update(dt, camera); if (r.cue) caption.say('', LINES[r.cue], 4.5); seen.clear(); } ui.classList.toggle('film', cold.active);
    lastCall.update(dt, mode === 'lobby', crt.screen); trophies.show(mode !== 'playing');
    if (qaCam) aimQaCamera(qaCam);
    surplus.update(dt, { camera, mode, players: s?.players ?? [], watch });
    labels.keep(seen); if (mode === 'playing' && s && fps.me) voice.radio(fps.me, s.players, camera.position, s.env.storm, dt); voice.update(dt, mode !== 'menu');
    const env = cold.dark ? { ...s!.env, blackout: true } : mode === 'playing' && s ? s.env : CALM; forest.setBlackout(env.blackout); oakhaven.setBlackout(env.blackout); machines(mode === 'playing' && s ? s : null); zones.update(dt, camera.position); water.update(dt, env.water, camera.position, bodies); oakhaven.update(dt, camera.position, bodies); endless.update(dt, camera.position, bodies); blackwater.update(dt, env, camera.position, bodies); lockers.update(dt, mode === 'playing' ? fps.me?.locker ?? 0 : 0); rockfall.update(dt); forest.update(dt, camera.position); perches.update(dt); landmarks.update(dt); breakables.update(dt, camera.position); structures.update(dt, camera.position); forest.setDay(!cold.night && mode === 'playing' && s?.mode === 'survival' && s.match.stage === 'day' ? 1 : 0); Batch.setFarScale(forest.bright ? 1 : farScale); sky.update(env, camera.position, dt); storm.update(env, camera.position, dt); { const list = mode === 'playing' ? found : NOTHING; drops.sync(list, dt); finds.sync(list, dt); } fx.update(dt); flares.update(dt, camera.position); motes.update(dt); if (mode === 'playing' && s) { cctv.update(dt, camera.position, s.match.elapsed); lie.update(dt); } crt.screen.material.map = director.playing ? director.texture : null; crt.update(dt, mode !== 'playing'); trophies.show(mode !== 'playing');
    const my = mode === 'playing' ? fps.me : null; cine.fear = my && !my.dead ? my.fear : 0; cine.lens = my?.lens ?? 0; cine.flash = Math.min(1, Math.max(fx.flashLight.intensity / 26, storm.light)); cine.seconds = hud.lies.clock(s?.match.elapsed ?? 0); cine.air = my && !my.dead ? 1 - my.breath : 1; cine.cam = my ? (spectate.watching || me) : 0; cine.hurt = my ? hud.blood : 0;
    // The recorder says whose picture this is, for anyone quick enough to read it.
    cine.cut = Math.max(cut.amount, cold.tear); if (cut.active) cine.cam = 10 + cut.source % 90;
    if (mode === 'playing' && s && jude.here) jude.update(dt, { camera, feet: fps.feet, blackout: env.blackout || !!watch && (watch.flags & 1) > 0, players: s.players, bodies });
    parts.update(); if (mode === 'playing' && jude.here) jude.feeds(dt, shift.cams);
    if (mode === 'playing') desk.feeds(dt); scares.update(dt, camera.aspect); if (mode === 'playing' && fps.me?.dead) haunters.lens(true);
    haunters.settle(renderer, camera); nightAir.power(forest.skylight); scares.bend(camera); for (const f of features) f.bend?.(camera);
    { _yawF.set(0, 0, -1).applyQuaternion(camera.quaternion); const y = Math.atan2(_yawF.x, -_yawF.z); if (dt > 0 && Number.isFinite(lastYaw)) { const raw = THREE.MathUtils.clamp(Math.atan2(Math.sin(y - lastYaw), Math.cos(y - lastYaw)) / dt, -3, 3); cine.turn += (raw - cine.turn) * (1 - Math.exp(-dt / 0.05)); } else cine.turn = 0; lastYaw = y; }
    pass.render(draw, cine, dt); for (const f of features) f.unbend?.(camera); scares.unbend(camera); if (mode === 'playing' && fps.me?.dead) haunters.lens(false);
  }
  /** Monsters, The Extra and the voices that come out of them. After the ragdolls, before the camera is final. */
  function hosted(s: Snapshot, poses: readonly MonsterPose[], dt: number) {
    extras.length = 0;
    for (const p of poses) if ((p.phase === 1 || p.phase === 6) && p.kind === 'mimic') { const worn = s.players.find(q => q.id === p.target); if (worn) { extras.push({ pose: p, worn }); stride(-p.id, p.x, p.y, p.z, p.speed * dt); } }
    for (const p of s.players) if (p.haunts) { const m = poses.find(m => m.id === p.haunts); if (m) m.voice = Math.max(m.voice, p.voice / 255); }
    bodies.length = 0; for (const m of poses) bodies.push(m);
    for (const p of s.players) if (p.connected && !p.dead) { const b = walkers[p.slot] ??= { x: 0, y: 0, z: 0, speed: 0 }; [b.x, b.y, b.z] = p.p; b.speed = Math.hypot(p.v[0], p.v[2]); bodies.push(b); }
    { const all = cold.cast(poses); monsters.sync(all, dt); haunters.sync(all, camera.position, dt); } disguise.sync(extras, dt, s.players);
    // Dead Air: out of the nearest monster, but straight behind the neck of the last one standing.
    const last = fps.alive && !s.players.some(p => p.id !== me && p.connected && !p.dead && !p.downed);
    for (const p of s.players) if (p.id !== me) voice.haunt(p.id, p.haunts ? last ? nape : mouth(p.haunts) : null);
    growl.update(poses, camera.position, dt); mimic.update(); torchFails(poses);
  }
  /** Pumps and sluice follow the chapter, so somebody who joins late sees them as they are. */
  function machines(s: Snapshot | null) {
    const m = s?.match, k = m ? ['pumps', 'escape'].indexOf(m.stage) : -1;
    oakhaven.pumps(k > 0 ? 1 : k === 0 ? 0.12 + 0.8 * (1 - m!.timer / PUMP_SEC) : 0); oakhaven.sluice(s ? (WATER_HIGH - s.env.water) / (WATER_HIGH - WATER_LOW) : 0);
  }
  /** 0.6 m behind the lens. Never drawn. */
  const nape = new THREE.Object3D(); scene.add(nape);
  /** The own torch gives out when something hunts within 10 m of a frightened player. What still hides (phase 1 to 4) never gives itself away like this. */
  function torchFails(poses: readonly MonsterPose[]) {
    let d = 10; if (fps.alive && fps.me!.light && fps.me!.fault === 'none') for (const m of poses) if (!(m.phase >= 1 && m.phase <= 4)) d = Math.min(d, Math.hypot(m.x - fps.feet.x, m.z - fps.feet.z));
    forest.torchStrobe(THREE.MathUtils.smoothstep(10 - d, 0, 5) * THREE.MathUtils.smoothstep(fps.me!.fear, 0.55, 0.85));
  }
  const cine = { fear: 0, lens: 0, flash: 0, seconds: 0, cam: 0, hurt: 0, cut: 0, rain: 0, fog: 0, air: 1, turn: 0 };
  const _yawF = new THREE.Vector3(); let lastYaw = NaN;
  const draw = () => {
    renderer.clear(); renderer.render(scene, camera);
    if (mode === 'playing' && fps.alive && !active.has(me) && !qaCam && !cut.active && !cold.active) { renderer.clearDepth(); fps.vm.camera.updateProjectionMatrix(); renderer.render(fps.vm.scene, fps.vm.camera); }
    scares.draw(renderer); for (const f of features) f.over?.(renderer);
  };
  let lastW = 0, lastH = 0;
  // QA only (?qa): a forced fear, and the current frame drawn again with other bodycam inputs, as RGBA pixels.
  let qaFear: number | null = null;
  function still(o: Partial<typeof cine>) {
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    pass.render(draw, { ...cine, ...o }, 0); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
  }
  // QA only (?qa): third-person camera locked to one player, used by qa/sheet.mjs.
  let qaCam: { id: number; az: number; dist: number; h: number; fixed?: boolean } | null = null;
  function aimQaCamera(q: NonNullable<typeof qaCam>) {
    const a = avatars.get(q.id); if (!a) return; const r = active.get(q.id), yaw = (q.fixed ? 0 : a.holder.rotation.y) + q.az;
    if (r) r.d.hips(_a); else _a.copy(a.holder.position).setY(a.holder.position.y + 0.95);
    camera.position.set(_a.x + Math.sin(yaw) * q.dist, _a.y + q.h, _a.z + Math.cos(yaw) * q.dist); camera.fov = 45; camera.updateProjectionMatrix(); camera.lookAt(_a); camera.updateMatrixWorld(true);
  }
  const maskOf = (a: Avatar) => a.ctrl.severed.size ? -1 : 0;
  /** The camera stops down for its own torch: a wall that fills the picture is no brighter than a tree across the clearing. */
  let stop = 1; const healthy = forest.flashlights[0].color.clone();
  const _tc = healthy.clone(), _at = new THREE.Vector3(), _low = new THREE.Vector3(), _way = new THREE.Vector3();
  /** One that burns this frame; forest.torches.end decides which of them are real lights. */
  function torch(at: THREE.Vector3, dir: THREE.Vector3, p: PlayerSnap, cart = false, id = `p${p.id}`) {
    const range = perk(assets.skinId(p.char_id), 'flashlightRange'), b = cart ? 1 : beamOf(p, clock()); let power = 95 * range * b; tint(_tc, healthy, b);
    if (p.id === me) { const near = THREE.MathUtils.smoothstep(phys!.ray(at, dir, 6), 0.4, 6); stop += (0.3 + 0.7 * near - stop) * 0.12; power *= stop; }
    _at.copy(at); if (p.id === me && !cart) _at.y -= 0.16; const mine = id[0] === 'p' && (fps.me!.dead ? p.id === spectate.watching : p.id === me); // whoever you watch lights your picture
    forest.torches.add(id, mine, _at, dir, power, 34 * range, _tc);
  }
  /** Out of a hand that lets go: it lies by the body and shines along the ground. */
  function dropped(p: PlayerSnap) {
    const r = active.get(p.id); if (r) r.d.hips(_low); else _low.fromArray(p.p); _low.y += r ? 0.12 : 0.22; _way.set(Math.sin(p.yaw), 0.04, Math.cos(p.yaw)).normalize(); torch(_low.addScaledVector(_way, 0.45), _way, p, false, `d${p.id}`);
  }
  function footsteps(id: number, q: Pose, dt: number) {
    if (q.s.grounded && !q.s.downed) stride(id, q.x, q.y, q.z, Math.hypot(q.s.v[0], q.s.v[2]) * dt);
  }
  function stride(id: number, x: number, y: number, z: number, walked: number) {
    const d = (strides.get(id) ?? 0) + walked; if (d > 2.1) { strides.set(id, 0); _c.set(x, y, z); if (!world || !oak.wade(depthAt(world.pools, fps.water, x, y, z), _c)) sfx.play('step', _c); } else strides.set(id, d);
  }
  /** Third-person view of your own ragdoll: you earned the replay. */
  const orbit = new THREE.Vector3(); let orbiting = false;
  function orbitSelf(dt: number) {
    const r = active.get(me); if (!r) { orbiting = false; return; }
    r.d.hips(_a); if (!orbiting) { orbit.copy(_a); orbiting = true; } orbit.lerp(_a, 1 - Math.exp(-10 * dt));
    _b.set(-Math.sin(input.yaw), 0.45, -Math.cos(input.yaw)).normalize(); const d = Math.max(0.8, phys!.ray(_c.copy(orbit).setY(orbit.y + 0.4), _b, 3.6) - 0.25);
    camera.position.copy(_c).addScaledVector(_b, d); camera.lookAt(orbit); camera.updateMatrixWorld(true);
  }

  /** Trades resolution for frame rate: drops in steps while frames miss 60 Hz, recovers slowly.
   *  One slow second is a hitch (a shader compiling, a page resizing), not load, so it takes two in a row. And while a page opens
   *  or a map is built, textures go to the card for seconds: that says nothing about how fast the card is. */
  let frames = 0, spent = 0, calm = 0, slow = 0, settling = 6;
  function adapt(dt: number) {
    if (settling > 0) { settling -= dt; frames = spent = slow = 0; return; }
    if (document.hidden || dt >= 0.1) return; frames++; spent += dt; if (spent < 1) return;
    const ms = spent / frames * 1000; frames = spent = 0; let r = ratio;
    slow = ms > 18.5 ? slow + 1 : 0;
    if (slow) { calm = 0; if (slow > 1) r = Math.max(0.6, ratio * 0.88); } else if (++calm >= 8 && ms < 17.2) { r = Math.min(maxRatio, ratio * 1.08); calm = 0; }
    if (r !== ratio) { ratio = r; renderer.setPixelRatio(r); }
  }
  let last = performance.now();
  renderer.setAnimationLoop(() => { const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000); last = t; adapt(dt); frame(dt); });
  // Warm the shaders while the title card is up, so START MATCH does not hitch.
  fps.vm.setCharacter(0); pass.warm(fps.vm.scene, fps.vm.camera); haunters.warm(renderer, () => pass.warm(scene, camera));

  if (qa) Object.assign(window, { __qaAoMode: (m: AoMode) => pass.contact.show(m), __qaAoStats: () => pass.contact.stats(), __qaTriggerScare: (id: ArchetypeId, pauseAtMs?: number) => scares.play(id, 7, pauseAtMs), __qaAuditScareAudio: auditScareAudio, __qaAuditNormalizer: auditNormalizer, __qaSetJammed: (on: boolean) => net.send({ type: 'DevAction', kind: on ? 'jam' : 'unjam' }), __game: { features: kinds, stage, haunters, scares, map, beacons, desk, bar, models, jude, surplus, judeSfx, shift, watch: () => watch, cold, tape, director, shelf, lie, debrief, record, mods, crt, trophies, bossSfx, hillSfx, survivors, caption,
    get mode() { return mode; }, get snap() { return interp.latest; }, get me() { return me; }, set cam(c: typeof qaCam) { qaCam = c; }, set qaFear(f: number | null) { qaFear = f; }, still, input, fps, voice, pass, sfx, spectate, assets, cine, draw, mates, avatars, active, monsters, npcs, hoard, disguise, storm, sky, drops, bolt, stormSfx, score, fx, hud: () => hud, settings, parts, cut, growl, mimic, interp, camera, forest, scene, renderer, get dolls() { return dolls; }, get phys() { return phys; }, get world() { return world; }, get used() { return used; }, get broken() { return broken; }, get debris() { return debris; }, get built() { return built; }, structures, endless, build, survivalHud, wouldBuild, landmarks, breakables, prompt, note, worldSfx, dread, perches, arcs, nape, carryView, net, zoneSfx, oak, engine, speakers, goal, radio, glass, mules, snares, finds, grabs, zones, water, oakhaven, dam, gear, flares, motes, blast, cctv, keypad, torchMood, blackwater, lockers, trolleys, rockfall, THREE,
  } });
}
export const start = () => boot().catch(e => { console.error(e); loading.textContent = 'Could not start. This game needs WebGL 2. Reload to try again.'; if (!loading.isConnected) ui.append(loading); });
