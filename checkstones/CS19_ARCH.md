# CS19 architecture: The Forest Keeps a Tape

Decisions for `CS19_PLAN.md` section 4. Written after the CS18 audit, before any worker starts. Where this file and a brief differ, this file wins. A worker who finds a decision impossible says so in the hand-back; they do not quietly build something else.

## 0. What the audit found

| Finding | Verdict |
|---|---|
| `scripts/gdq-render.mjs` was untracked, and the whole browser gate needs it | blocker, committed |
| CS18 deleted the only proof that a boss can die | new test `both_bosses_can_still_be_killed` |
| Roll noise was a number in `steps.rs` | knob `noise.roll` |
| Shotgun test no longer matched its name | renamed; the weaker gun is the owner's design |
| `survival`, `dread`, `maps`, `audio`, `admin`, `budget` never ran on CS18 | run on the CS18 tree before the contracts: survival 20, maps 43, dread 24, audio 43, cs17 20, cs175 11 checks passed, none failed; admin and budget green (p99 1.4 ms, 42 MB) |

**What Chapter 1 looks like today** (twelve tour pictures): beyond ten metres there is nothing. The fog has the colour of the night, so nothing stands out against it, and an owner who asks for silhouettes gets black. Trees are paper cones, grass is large green triangles, and the rifle fills a third of the picture. The lighting code, the tone curve, the bodycam pass and the batching are good and stay.

## 1. Drone (the map)

**Camera swap, not a second picture.** While the drone is open, the same `pass.render` draws the same scene from the drone's lens instead of the bodycam's. One scene per frame, no second target, no new programs, 60 fps while panning. The desk's low-rate target (`HillFeed`) stays what it is.

- Client: `client/src/drone/Drone.ts`, a `Feature`. `bend()` moves camera and lens, thins the fog, hides what only a player's eye needs (list as in `HillFeed`) and points every `viewer` at the ground under the lens; `unbend()` puts all of it back. Shadow maps are not redrawn.
- The picture is graded in the bodycam pass by one uniform, `drone` 0..1 (cold, thin, a little gain, scan noise). Tearing is the existing `cut` uniform. Uniforms compile nothing.
- Overlay: one 2D canvas. Amber objectives, blue squad (name, heading, torch), compass, altitude, battery, zoom. **The overlay's input type has beacons and players and nothing else.** It cannot tag a monster because it is never given one; a test holds that type. Labels are clamped to the edge of the picture.
- Input: wheel or a dragged box zooms (1x to 6x, optical: only `fov` changes), drag with the right button or WASD pans, a click on a marker flies there, M or Escape closes. The player's own body gets no input meanwhile: they stand there.
- Reach: the lens stays within 90 m of the drone; the drone hangs 62 m over the middle of the living squad.
- Server (`server/src/drone.rs`) owns `DroneSnap { p, jam, down, battery }` in `match.drone`, 5 Hz, for everybody alike. `jam` rises with storm and with a host near the squad or under the drone. That is a tell, and it is honest: the picture tears because something is there, never where.
- Swat: somebody watching (`ClientMsg::Drone { open }`) longer than `drone.patience` while a host stands within `drone.reach` of the squad may lose it: a shape across the lens, `down` 30 s. Then M shows the old paper map (`SquadMap`), which also stays the map of St. Jude and of everything under a roof. Nobody is ever without a map.

## 2. Human senses (bots and survivors)

One module, `server/src/senses.rs`, for companions and survivors. It takes a body and answers what a person there would know.

- `sight(sim, eye, yaw, pitch, target) -> 0..1`: distance against the fog, 100° of view, one ray. Clear to `senses.dark` 7 m, `senses.torch` 20 m in a beam (theirs or their own), `senses.lit` 32 m for somebody carrying a light; crouching and standing still halve it. Lightning lifts all of it for its half second.
- `hear(sim, at, since)`: the noise bus, with the radius people hear at. It gives a **kind and a rough place** (error grows with distance), never an id.
- `Belief { what, at, sure, tick }`: last known things, decaying over 12 s. A mind acts on beliefs only. **No function in `companion.rs` may read `enemies.list`, or `sim.players` other than through `senses`.** A test greps for it; a second one puts a monster behind a wall and checks that a bot does nothing.
- What they get wrong is the point: something that looks like a teammate (Mimic in disguise, Hollow, The Extra) is believed to be that teammate until `sight` at under 5 m, or a shot, says otherwise. A replayed voice is a voice.

**Companions are players.** `PlayerState.bot = true`, a real slot, `connected = true`, no `Conn`. Every tick `companion.rs` pushes one sanitised `InputFrame` into the same queue a socket fills. No second movement, damage, carry, revive or door code. They path with `Nav::steer` on size 0 and know what a player's screen shows: the beacons.
- Reaction 0.35 to 0.8 s, aim error that grows with fear, one thing at a time. States: Follow, Wait, Fetch, Use, Revive, Hide, Panic, Search.
- **They are not counted as people.** `solo::measure`, host choice, the empty-room check, profiles and awards see only humans. The night is measured for one, the injector stays, and a bot is help on top. A wipe is: no human standing, no needle left, and no companion on its feet that could still reach somebody who is only down. The lift and the way out wait for living humans; a bot left behind is a line in the debrief, never a softlock.
- 0 to 2, set in the lobby by anybody (`LobbyBots { n }`), kept with the room. They leave when people need the slot. Names come from a list; `PlayerSnap.bot` marks them in the squad list, nowhere in the world.
- Callouts: at most one line per 14 s, chosen from what they believe. No coordinates, no numbers.

## 3. The tape

**The server keeps what happened, the clients keep what it sounded like.**

- `server/src/tape.rs`: a ring of 32 `Take { kind: Shot | Scream | Voice, by, weapon, char_id, at, tick }`. No sound, no text.
- `GameEvent::Echo { id, kind, by, char_id, weapon, p, seed }` = play that again, from there. Each client answers from its own memory: a voice from `VoiceBank` (as `mimic_broadcast` does), a scream from the same synth and the same seed, a shot from the weapon's own sound, all through one tape chain (wow, flutter, band, hiss, a click at the end). Whoever has nothing in the bank hears the whisper.
- **It drives behaviour, or it is not played.** Every echo is also a `NoiseEvent` with source 0: companions believe it, and hosts that come to noise come to it. A Mimic plays a take from where it *waits*, not from where it is.
- Who may play: Mimic and Hollow (a voice or a scream of somebody out of sight), the parish radio, the new host. At most one echo in `tape.quiet` 25 s, none in the first minute, and nobody hears themselves within 20 s of saying it.
- **Trap scream**: jaws on a player push `NoiseKind::Voice` with that player as source, `tape.scream` 34 m, `GameEvent::Scream { by, seed }`, and a take. It is automatic, needs no microphone, and costs the health it costs today.
- Raw sound never leaves a client. The gate already checks that no audio is sent; the new events have only numbers in them, and a test says so.

## 4. Hosts, guns, and the new one

**Data where it is a number, code where it is a behaviour.** `game_design.json` gets `"gun"` per enemy, read in one place (`enemies/react.rs`) when a `Gunshot` is heard:

| `gun` | Who | What happens |
|---|---|---|
| `charge` | Shrieker, Brute | comes, faster, straight at the sound |
| `circle` | Lurker | leaves, and comes back 8 to 14 s later from behind |
| `answer` | Mimic, Hollow | does not move; 20 to 50 s later the shot, or a voice, comes back out of the woods |
| `freeze` | Crawler | flat on the ground 3 s, then low and fast |
| `ignore` | the rest | as today |
| `step` | Widowmaker | see below |

**The Widowmaker.** A logger's word: a dead limb hanging in a tree, waiting. 3.4 m tall. It stands at the edge of the fog between the trunks with its arms up, and it is a tree. Wet hide drawn over split timber, too many elbows, the face low down in the trunk where a hollow would be, sideways. Its rule, which people can find out and then dread:

- **It only moves when you are loud.** A shot is three steps, a scream two, a run or a shout one. Never while the lens is on it from near, and never more than one step at a time in view: the silhouette is a little nearer than it was. Quiet people walk past it.
- Within 5 m the next loud thing is a grab: it folds over you. Teammates get it off with fire, a flare, or enough blows; it lets go and is a tree again somewhere else.
- It hates fire. Nearer than 7 m to the camp fire or a burning flare it goes.
- Tell: the creak of one branch, and no wind.
- It is never needed, never counted, never has a bar. Only on maps with woods (`"woods": true` in its archetype), so not in St. Jude.

**Adding a host** is five files after this: an entry in `game_design.json`, one arm in `haunt.rs` (or its own file beside it), `assets/monsters/<id>/`, `horror/scares/<id>.ts`, `audio/scares/<id>.ts`. The compiler names each one that is missing. The archetype count is `ARCHETYPES`, no longer a 6 in five places.

## 5. Chapter 1: how it gets to look expensive

In order of what the eye gets for the money. Each step is measured before the next.

1. **Fog that glows.** Haze takes the moon's light: a cold blue-grey that is *lighter* than a trunk, brighter towards the moon, thicker near the ground. Trees and monsters become black shapes at 10 to 30 m. Same `FogExp2` chunk, new uniforms.
2. **A forest.** Tall dead-branched pines and firs, trunks to 60 cm, crowns from alpha-tested branch cards, undergrowth of fern. Positions, radii and heights stay the server's: collision does not change. Same `BatchedMesh`, two draw calls.
3. **Ground and grass.** Scanned ground (forest floor, mud, gravel) in the existing triplanar terrain shader; grass in clumps of bent, tapered blades by the same moss mask, one instanced call per chunk, wind in the vertex, nothing beyond 26 m.
4. **Scanned materials** for bark, ground, rock, timber, masonry, metal, plaster (Poly Haven and ambientCG, CC0). They load into the texture slots that `generate.ts` fills today: albedo, normal, and height with roughness. Same shader, same program key, so nothing recompiles, and the generated ones stay as what is shown until the files are here. **WebP at 1024, not KTX2**: eight sets are about 130 MB of video memory, and there is no transcoder to ship. All maps share the kit, so all maps gain.
5. **Sky.** A large sharp moon with a halo, torn cloud across it, moonlight from where the moon is.
6. **Hands.** The gun is slung in the story: torch in the left hand, the right one free, nothing in the middle of the picture.

*Props* come from AssetHub only where they are a landmark (lantern, boat, well, cart, bones). Each is cut to 6k triangles or fewer, repainted with our materials, merged into the existing batches, and gets a box collider in `maps/pinefall.rs`. Every file from outside is in `ASSET_LICENSES.md` before it is committed. CC0 or CC-BY only.

*Lights*: the count never changes. One shadow from a torch, one from the fire. Everything else is a sprite and a painted glow.

**Budget for a frame of Chapter 1**, five players and 35 monsters: 110 draw calls, 520k triangles, 60 fps at 1920x1080 on the RTX 3060. The rest is reserve.

## 6. Chapter 1: what stays

Layout, stages (`arrive`, `cores`, `pumps`, `escape`), collision, core places, the interiors' plans, the bell, the Matriarch. What changes on the server: one to three survivors by seed instead of one, the Widowmaker among the hosts, and lanterns along the way. Five beats are lit by hand: the fire at arrival, the trench mouth, the ossuary, the pump house in floodlight, the causeway in moonlight.

**Survivors.** Real, or a Mimic wearing somebody. Neither the snapshot nor any event says which. What differs, for anybody who looks:
- A shot within 16 m: a real one ducks at once. A Mimic ducks 0.9 s later. It is copying the others.
- A real one breathes, looks around and drifts from you when afraid. A Mimic is always turned exactly towards the nearest person.
- A real one will not go near a trap. A Mimic steps where you stepped.
- A Mimic knows words you have said (an echo). A real one has only their own.
- Real ones help: they call out once when they see a host, and hold a door. They can die, and nothing punishes that but the sound.
- Wounding a Mimic unmasks it. Shooting a real one is on the bill.

## 7. Solo and the lobby

Play makes a room and nothing asks for a second person or a microphone; that is already so, and stays. New: `Company 0 1 2` beside the modes, for anybody to set. Every mode starts alone. In Night Watch a companion walks the rounds; in Sector-9 they stay out (no zombies are measured for them), and the control is greyed there.

## 8. Measuring

- Client: `client/qa/cs19.mjs` at 1920x1080, on the tour of Pinefall, the drone open, and a horde: draw calls, triangles, programs before and after, median and p95 frame, texture memory. Before and after are both in `CHECKSTONE_19.md`.
- Server: the existing budget run, plus two companions in one room. A companion costs at most six rays a tick; senses are staggered at 6 Hz.
- Flake: a check that waits polls for the state, never sleeps for it. Frame times are only read when nothing else is on the card.
- Order: client first. The server uses a tenth of its tick.

## 9. Fear, and where the jokes are

Lull, tell, stalk, chase, silence. One system may speak at a time: `sim.kit`-style tokens already gate small scares, and echo, swat, Widowmaker step and survivor twist take the same token (`scare.rs`), at least 20 s apart. After each, four seconds in which nothing at all makes a sound.

The threat never jokes. The people do, and the equipment: a companion's timing, Dispatch, the bill for the drone, a scream that is played back to the person who screamed it. The drone does not make it safer: it shows that something is there, and while you look, you are not looking.

## 10. Who builds what

**Slung hands**: `weapon_slot` 5 slings, 1 to 4 or the trigger draws (0.25 s). The client asks for 5 when a story begins; the server never does it by itself. The key of the gun in the hand puts it away.

Contracts first (lead): wire, constants, design entries, stubs that compile. Then disjoint files, all in `~/Documents/horror`. Nobody edits a file of another lane; what is missing is asked for in the hand-back.

| Lane | Files | Builds |
|---|---|---|
| **1a companions** | `server/src/{senses,companion}.rs`, `server/tests/companion.rs` | section 2 |
| **1b hosts and tape** | `server/src/{tape,drone,toys}.rs`, `server/src/enemies.rs`, `server/src/enemies/**`, `server/tests/{tape,widow}.rs`, `server/tests/company.rs` | sections 3, 4, survivors, drone authority |
| **2a woods** | `client/src/{world,textures}/**`, `client/public/assets/world/**`, `tools/sculta/world/**` | section 5 |
| **2b drone and hands** | `client/src/{drone,ui,lobby,fps}/**`, `client/src/audio/tape/**` | sections 1, 3 (sound), 7, slung hands |
| **2c the Widowmaker** | `client/src/assets/monsters/widowmaker/**`, `client/src/horror/scares/widowmaker.ts`, `client/src/audio/scares/widowmaker.ts`, `tools/sculta/haunters/widowmaker*` | the body, its scare and its sound |
| **lead** | the rest: `room.rs`, `protocol.*`, `sim.rs`, `combat.rs`, `tune.rs`, `App.ts`, gate scripts, checkstones | seams, review, gate |

Integration order: contracts, 1b, 1a, 2b, 2a, 2c, then the look of the five beats together, then the gate.
