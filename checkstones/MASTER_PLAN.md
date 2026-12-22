# MASTER PLAN: CS02 to release

Read by MAIN only. Workers read the "Next" section that MAIN copies into the latest `CHECKSTONE_XX.md`.
World and tone are in `STORY_BIBLE.md`, numbers in `shared/game_design.json`, optional extras in `BRAINSTORM_ADDITIONS.md`.
Ideas 1 to 5 there are **approved** and built into CS03, CS04 and CS10 below.

## 1. Ground truth (audited 2026-12-22)

### Works today, proven by the gate
Rooms, lobby, reconnect into the same slot, host-only mode choice. Predicted movement (worst error 0.02 m, no snaps), crouch, side roll, RMB aim. Rifle with jams, pistol, pipe. Friendly fire, limb loss, downed, revive, bleedout, respawn. Client ragdolls inside their speed limits. WebRTC voice mesh with reconnect. Loudness reaches the server. Typed design file, drift-tested protocol, tick and memory metrics, a Docker image that runs under the 256 MB cap.

Since CS02: return to the lobby, fear, lens damage, textures, the bodycam pass, spectating.

**Does not exist yet:** any monster, a win or loss rule, a second map, interactables, building, vehicles, storms, saving. Their wire fields exist and carry neutral values.

### Measured baselines
| What | Now | Consequence |
|---|---|---|
| Tick, 5 bots, 4 rooms | p50 0.6, p99 2.0 ms | Healthy |
| Docker image, idle memory | 137 MB, 4.7 MB RSS | Memory is not our limit. CPU and bandwidth are |
| **35 monsters on the player's Rapier character controller** | **7.2 ms per tick** (cloud core, release build) | 10 rooms would need over 2 cores; the cap is 1. **Monsters must not use it** |
| Flow field, 140 x 140 cells, one BFS | 0.23 ms | One field per player at 2 Hz is nearly free |
| 35 line-of-sight rays | 0.07 ms | Free |
| Snapshot traffic | 126 KB/s per player | 35 monsters at 30 Hz add 148 KB/s (143 bytes each). Send them at 15 Hz |
| Draw calls, one player | 72, and 241 on fire-shadow frames | 35 monsters of 12 loose parts would add 420 per pass. **Instance them** |

### Fragile seams and debt
| # | Finding | Where | Fixed in |
|---|---|---|---|
| 1 | **A match never ends.** Nothing returns a room to the lobby or sends `MatchEnd` | `room.rs start_match` | CS02 |
| 2 | **A steady scream goes silent after one second.** The client sends loudness only when it changes, the server makes noise only when a message arrives, and a clipped level stays at 255 | `VoiceChat.update`, `room.rs VoiceLevel` | CS03 |
| 3 | Every event is its own WebSocket frame. Shotguns and hordes will flood the 256-slot outbox, and a full outbox drops the player | `room.rs tick` | CS02 |
| 4 | `GRID_RES`, `MAP_SIZE`, the camp cylinder and `spawn_slot` at (0, 0) are hard-coded in world code | `world.rs`, `room.rs join`, `World.ts` | CS05 |
| 5 | The client rebuilds the world only when the seed changes, not the map | `App.ts onWorld` | CS05 |
| 6 | Client physics ignores `WorldInit.solids`, so prediction would walk through them | `World.ts` | CS05 |
| 7 | Three weapon slots are baked into arrays and loops in five files | `sim.rs`, `combat.rs`, `Viewmodel.ts`, `Avatar.ts`, `Characters.ts` | CS10 |
| 8 | `Forest.build` disposes every material it finds, which would throw away shared textures | `Forest.ts` | CS02 |
| 9 | Three.js applies tone mapping and MSAA only to the canvas. A bodycam pass drawn through a render target loses both unless it does them itself (HalfFloat target, `samples: 4`, ACES and sRGB in the shader) | `App.ts frame` | CS02 |
| 10 | Adding or removing a light recompiles every material. Lightning, flares and floodlights must reuse a fixed pool | `Forest.ts`, `Effects.ts` | CS04 |
| 11 | A disconnected player stands in the world for up to 10 minutes. Monsters, "everyone aboard" and wipe checks must skip them | `room.rs` | CS03 |
| 12 | Death costs 4 seconds. Nothing is at stake | `RESPAWN_SEC` | CS04 |
| 13 | STUN only. Voice will fail between some home networks, and voice is the game | `VITE_ICE_SERVERS` | CS06 |
| 14 | `DEV_ACTIONS` defaults to 1 in Compose, `/ws` checks no Origin, and one script could hold all 10 rooms | `docker-compose.yml`, `net.rs` | CS14 |
| 15 | The container has no volume, so a database would vanish on every deploy | `docker-compose.yml` | CS12 |
| 16 | Sculta GLBs carry no UVs | assets | CS02, triplanar |

**Physics quirks to respect.** Players use gravity 18, server props 9.81, client ragdolls 14: deliberate, do not unify. The terrain diagonal must match Parry's. `SNAG_LIFT` exists because the character controller catches on triangle edges. Knockback is velocity plus `stagger`, never a synced ragdoll.

### Two corrections to the original roadmap
1. **The Camp Mule moves before the chapters** (was CS09, now CS07). Both chapters end by escaping in it.
2. **Found footage replays snapshots, it does not record video.** Every client already receives the same 30 Hz snapshots, so twelve seconds of them re-render from any angle on the lobby CRT, in sync for everyone, with no upload. `MediaRecorder` is only used when a player saves a clip.

## 2. Rules for every checkstone

**Ownership.** Folders never change hands. MAIN: `server/**`, `shared/**`, `scripts/**`, `checkstones/**`, `client/src/{main,App}.ts`, `client/qa/**`, Docker, bible. Worker A: `tools/sculta/**`, `client/public/assets/{world,monsters,weapons,buildables,vehicles}/**`, `client/src/{textures,world,entities}/**`. Worker B: `client/src/{net,lobby,fps,physics,audio,build,replay,ui,fx}/**`. Playtesters: `qa/**`. A hook enforces this for the workers.

**Order.** (1) MAIN writes the server side and the frozen interfaces and commits. (2) Both workers run in parallel. (3) MAIN wires `App.ts`, extends the gate, looks at every screenshot. (4) Checkstone file, `LATEST.md`, commit.

**Gate.** `scripts/verify_checkstone.sh CSXX` on the RTX machine, where `REQUIRE_GPU=1` is automatic. Always asserted: zero warnings, zero console errors, no NaN, RSS under 256 MB, p99 under 16 ms, 60 fps at 1280 x 720. The criteria below are added on top.
- **Red first.** For each new check, switch the feature off once and record that the check fails. A check that cannot fail is deleted.
- **Drive real input, assert server state.** Then open the PNG and describe it in the checkstone.
- **Client budget with 5 players and 35 monsters:** 350 draw calls, 600 k triangles, 800 calls on fire-shadow frames. An RTX 3060 proves nothing about a friend's laptop, so from CS03 also hold 30 fps under a 4x CPU throttle.

**Changing the wire.** Both files in one commit, drift test green, noted in the checkstone, never while workers run.

---

## 2b. Scarify amendment (owner, 2026-12-22)
Full text: `SCARIFY_AMENDMENT.md`. The owner moved all of it to CS06 and later; CS05 stays as it was. Amendment 2 (CS07 to CS11) is folded in once CS06 is committed.

**Guardrails for every Scarify item.** 90% of it runs on the client and starts from a tiny server cue. p99 under 8.0 ms, under 256 MB, under 120 draw calls, 60 FPS at 720p with `REQUIRE_GPU=1`, no console errors. These limits replace looser ones below. No 2D jumpscare pictures. Lights and shaders exist from load.
**Photosensitivity.** The torch strobe (3 to 6 Hz), the grab strobe and lens static obey the Reduced flashes setting: one slow dim instead.
**Not built:** the 180 ms peripheral shadow darts and the random 10 to 15% panic fails. Amendment 2 replaces both with physical events, so building them first would be thrown away.

| Item | Checkstone |
|---|---|
| Darkness, torch, chest-cam grade, diegetic HUD, arcs on the pipe, left arm pose | CS06 part 2 |
| Scare tokens, silence pockets, whispers, phantom steps, Dead Air behind the neck | CS06 part 2 |
| Stalkers peek and freeze, The Extra's locked head, canopy perches in camp and Camp Endless | CS06 part 2 |
| Tree-line Yoink, base death-grab, Shrieker and Lurker signatures | CS07 |
| Mimic, Extra and boss signatures, Pinefall perches, window and door peeks | CS08 |
| Ceiling perches in Site-09 | CS09 |

## 3. Checkstones

### CS02 Bodycam, materials, ragdolls, match loop
| Owner | Scope and files |
|---|---|
| MAIN | `fear.rs` (new), `sim.rs`, `room.rs`: fear, lens damage, mag-check lock; `end_match` and return to lobby; one `Events` frame per tick |
| Worker A | `textures/pbr.ts` (new), `world/Forest.ts`: triplanar materials on terrain, bark, rock, tents, props; shared materials survive a rebuild |
| Worker B | `fps/{BodycamPass,Spectate}.ts` (new), `fps/{FpsController,Viewmodel}.ts`, `physics/RagdollSystem.ts`, `audio/Sfx.ts`, `net/Net.ts` |

**Freeze**
- `{ type: 'Events'; list: GameEvent[] }` replaces single `GameEvent` frames.
- `pbr(kind, { repeat?, tint? }): MeshStandardMaterial`, cached, triplanar, seeded. `kind` equals the sculta material name.
- `BodycamPass.render(draw, { fear, lens, flash, seconds, cam, hurt }, dt)` owns tone mapping and sRGB.
- **Free aim is cosmetic.** `InputFrame.yaw/pitch` is the muzzle; the camera lags behind it. The server never learns about sway.

**Accept**
- A hit of 14 or more raises `lens` on the server and changes at least 3% of pixels against the same frame with `lens = 0`.
- Fear rises after damage and falls again; weapon sway at fear 1 is at least twice that at fear 0.
- With the camera still, a 3 degree mouse move turns the weapon before the camera.
- While `mag_check` is true, holding fire spends no ammo.
- 20 ragdolls thrown at a rock: every limb finite, at most 14 m/s, limb spread under 1.5 m, frozen by 6 s.
- `end_match` puts every client in the lobby, and a second match starts in the same room.
- Look: bark, rock and dirt are told apart in a torch cone; faces stay readable.

### CS03 Monsters and the Echo Mimic
| Owner | Scope and files |
|---|---|
| MAIN | `enemies.rs`, `nav.rs` (new), `noise.rs`, `combat.rs`, `protocol.rs`: movement, senses, attacks, limb health, spawning by budget, seams 2 and 11; **The Extra** (60 s path history per player) |
| Worker A | `tools/sculta/monsters/{shrieker,lurker,mimic,crawler,brute}`, `entities/{Monsters,MonsterAnim}.ts` (new), a disguised Mimic drawn as an `Avatar` |
| Worker B | `audio/{VoiceBank,MimicVoice}.ts` (new), `net/Interp.ts` (monsters), `physics/RagdollSystem.ts` (monster parts), `ui/Hud.ts` (hit marks) |

**Freeze**
- **Movement:** `Nav` is a 1 m grid built once per map from the static colliders. Each living player gets a flow field, refreshed at 2 Hz. Monsters are circles sliding on the grid at `height_at`, pushing each other apart. No Rapier controller. One walkable layer per map.
- **Hits:** each monster keeps one kinematic capsule for bullets; hit height and side pick the limb.
- **Wire:** `enemies: EnemySnap[] | null`, null on odd ticks (15 Hz), the same rule as the other lists.
- `MonsterView.sync(poses, dt)`: one `InstancedMesh` per (kind, part). `detach(id): Object3D` returns a loose hierarchy with the rig's joint names for the ragdoll.
- `VoiceBank.pick(playerId, seed): AudioBuffer | null` holds the last 40 s of speech per teammate, cut on silence, in memory only. `MimicVoice.play(buffer, node, { pitch, static })`. Fallback when null: a synthetic whisper.
- **The Extra:** a Mimic with `state: 'stalk'`, `target` = the player it wears and `phase: 1`. The server replays that player's own path from 60 s ago (10 Hz, about 50 KB per room). `phase: 0` means unmasked: it then hunts as a normal Mimic. Never worn: a squad of 2 or fewer, or a disconnected player. Never copies live movement.

**Accept**
- 35 monsters in each of 4 rooms: p99 under 8 ms, under 230 KB/s per player.
- A rifle shot at 30 m turns a Shrieker; the same shot during a forced thunder mask does not. A shout repels the Lurker within 2 s.
- A bot holding `VoiceLevel 255` stays audible for 5 s (the seam 2 regression).
- Every monster released behind a rock reaches the player within 20 s, on 20 seeds, without entering a solid.
- With a fake microphone the bank fills, `mimic_broadcast` plays a buffer cut from that player's own audio, and no network request carries audio.
- The Extra stays within 0.3 m of the path recorded 60 s earlier. Any hit, or a blocked path, unmasks it within 0.5 s. It has no name label and no torch.
- Look: a black-silhouette sheet of all five at 40 m, each identifiable. The Extra beside its original: same skin, told apart only by the missing label and torch.

### CS04 Horror Director, storm, stakes
| Owner | Scope and files |
|---|---|
| MAIN | `director.rs`, `storm.rs` (new), `room.rs`: tension curve, spawn budget, isolation, blackouts, mercy ammo, death rules, **Dead Air**, **Wrong Camera**, **Lightning Rod** |
| Worker A | `world/{Sky,Storm}.ts` (new): clouds, rain, wind in trees and grass, lightning from the existing moon light |
| Worker B | `audio/{Storm,Score}.ts` (new), `fx/{Lightning,FeedCut}.ts` (new), `audio/VoiceChat.ts` (dead voices), `ui/{Hud,Settings}.ts` (blackout, feed-cut switch) |

**Freeze**
- `EnvSnap` drives all weather. Clients never invent lightning; `lightning.delay` times the thunder.
- `Director::tick(&mut Sim, &mut EnemySystem, intensity)` is the only spawner outside survival waves.
- **Death (default, change it by saying so):** in story you return when the squad finishes the stage or after 60 s, whichever is first; everyone down restarts the stage. In survival you return at dawn; everyone down ends the run.
- **Dead Air:** `PlayerSnap.haunts` is a monster id, 0 = none. The server gives a dead player the monster nearest a living one, and picks again when it dies. Every client moves that voice onto the monster. With no monster, it stays at the body. The dead never steer the monster, and their loudness never becomes noise.
- **Wrong Camera:** event `feed_cut { target, source, seconds }`, sent to everyone, acted on by the target. Two seconds at most, once per 3 minutes per player, only while stalked, unhurt and not firing. Input keeps working. A settings switch turns it off.
- **Lightning Rod:** a strike prefers a living player holding the pipe outdoors. Event `rod_hum { target, seconds: 1 }` comes first, and putting the pipe away in that second cancels it. A strike downs, never kills, and stuns monsters within 5 m.

**Accept**
- One simulated hour, 50 seeds, headless: tension visits calm, build, peak and relax; no peak over 45 s; no spawn under 24 m or in view.
- A player 25 m from the squad is targeted at least twice as often as a grouped one.
- Rifle noise under thunder reaches less than 20% of its normal radius.
- Shader program count is the same before and after ten flashes (seam 10).
- With one dead bot, its voice node sits on the haunted monster in two browsers and moves to another within 0.5 s when that monster dies. Loudness 255 from the dead bot adds nothing to the noise bus.
- During a feed cut the camera is within 0.5 m of the source monster's head and returns after 2 s. Damage ends it at once. Two cuts never come within 3 minutes.
- Over 200 forced strikes: holding the pipe outdoors is hit, indoors never, and putting it away during the hum always escapes. No strike sets `dead`.
- Look: silhouettes at 40 m in a flash frame, and a blackout where a teammate's torch still reads.

### CS05 Carry, interact, destroy, load maps
| Owner | Scope and files |
|---|---|
| MAIN | `carry.rs`, `interact.rs`, `breakables.rs`, `maps/mod.rs` (new), `world.rs`, `sim.rs` together with `fps/Prediction.ts`: seams 4, 5 and 6 |
| Worker A | `world/{Landmarks,Breakables}.ts` (new), `tools/sculta/world/{door,window,fusebox,floodlight}`, fractured parts |
| Worker B | `physics/{World,Debris}.ts`, `fps/CarryView.ts`, `ui/{Prompt,Note}.ts` (new) |

`Prediction.ts` is Worker B's file. MAIN edits it here before dispatch, together with `step_motion`, and says so in the handoff.

**Freeze**
- `MapDef { size, grid, heights, solids, landmarks, breakables, interacts, indoors, spawns, zones }`. A map is data plus a builder function. `GRID_RES` and `MAP_SIZE` describe only `camp`.
- `MoveCtx` gains `speed_mult` and `held`. A carried player sends input but does not move or predict.
- Interact priority on F: revive, interactable, vehicle.
- Debris is client-only, at most 60 bodies, gone after 8 s.

**Accept**
- A carrier covers 10 m at 0.75 speed and drops the passenger on walkable ground; the passenger's prediction never snaps.
- A door stops a player and a bullet, breaks after its hit points, then lets both through on server and client. At most one correction over 0.3 m.
- A test map with its own size, solids and spawn loads after `camp` in the same room; a player cannot walk through a solid.
- Two players grabbing one pickup in the same tick: exactly one gets it.

### CS06 part 1: Building, Camp Endless, playtest gate 1, first deploy
| Owner | Scope and files |
|---|---|
| MAIN | `build.rs`, `survival.rs`, `maps/endless.rs` (new), `nav.rs` (structures cost instead of block) |
| Worker A | `tools/sculta/buildables/*`, `world/{Structures,Endless}.ts` (new), campfire tiers |
| Worker B | `build/{BuildMode,Ghost}.ts`, `ui/Survival.ts` (new), hammer and splinter sounds |
| P1 to P3 | P1 breaks placement, P2 plays nights 1 to 5, P3 disconnects at the worst moments |

**Freeze**
- The client proposes, the server validates range, slope, overlap, scrap and `MAX_STRUCTURES`, then answers with `structure_built`. The ghost uses the same rules, turning red with a reason.
- A structure is a solid with hit points. Monsters path through it at a cost and attack it when it is the cheapest way.
- Wave budget is `budget_base + night * budget_per_night`, scaled by squad size, never over 35 alive.

**Accept**
- Scripted bots build, survive night 1 and reach day 2 with no human help, for squads of 2 and of 5.
- A fully walled camp is breached, never ignored: some structure loses health within 60 s of nightfall.
- 80 structures and 35 monsters: p99 under 8 ms, client budget holds.
- A simulated run to night 12 lasts 45 to 65 minutes.
- **Deploy a staging build** and make a real voice call between two homes. If either pairing fails, add TURN before CS08 (seam 13). This needs people.
- Zero open P0 or P1 tickets.

### CS06 part 2: Scarify I, darkness and quiet dread
| Owner | Scope and files |
|---|---|
| MAIN | `dread.rs` (new, owned by the director): scare tokens, silence pockets, cues. `extra.rs`, `enemies.rs`: peeking stalkers, perches. `maps/*`: `perches`. App wiring |
| Worker A | `world/{Forest,Sky,Storm}.ts`: darkness, fog, torch hotspot. `world/Perches.ts` (new): bark dust. `entities/{Monsters,MonsterAnim,Disguise}.ts`: peek and perch poses, locked head |
| Worker B | `fps/{BodycamPass,Viewmodel}.ts`: grade, grain, bloom, left elbow. `fx/PipeArcs.ts`, `audio/Dread.ts` (new). `ui/{Hud,styles}`: keys behind H, quiet metadata |

**Freeze**
- Cues are events: `scare { target, what: 'twig' | 'breath' | 'knock' | 'whisper' | 'steps', side }`, `silence { target, seconds }`, `perch_drop { id, p }`. The server decides when and for whom; the client decides how it sounds.
- A micro-scare needs 18 s of quiet and fear above 0.45, then locks that player for 90 to 150 s. A silence pocket lasts 15 to 25 s and ends in exactly one cue.
- `WorldInit.perches: Vec3[]` is static. The server flips Perched to Dropping; there is no 3D pathfinding.
- A whisper sits 0.4 m behind one ear and stops at once when the player turns more than 90 degrees towards it. Borrowed voice stays in memory and respects the clip audio switch.
- The Extra looks at the nearest player whatever way it walks.
- Darkness never hides what the torch points at: faces, weapons and monsters read inside the beam.

**Accept**
- 200 simulated hours: no scare inside its cooldown, none below fear 0.45, every pocket ends in one cue, and a dropper always gives its tell first.
- Before and after pictures from the same spots: mean brightness of the outer woods down by at least 60%, a monster at 12 m in the beam at least as bright as before.
- The keys are off by default and H shows them. Health and ammo cover under 2% of the picture. No DOM border on the rod warning.
- Lightning gives a 120 ms backlit silhouette. Reduced flashes removes strobe, silhouette and static.
- An offline render of a whisper measures at least 6 dB between the ears and ends within 30 ms of the turn.
- 60 FPS, under 120 draw calls and p99 under 8.0 ms with storm, horde and 80 structures.

### CS07 Camp Mule, Yoink and the death-grab
**Scarify, added to the cart below.** MAIN: `grab.rs` (new) on `carry.rs`. Worker A: `entities/Grab.ts` (new), grab sockets and poses. Worker B: `fps/GrabView.ts` (new), grab audio, doppler on the voice.
- **Yoink:** a Stalker or Brute takes an isolated player and runs backward into the woods at 12 to 14 m/s while their voice fades. Teammates have 6 s to shoot it and force the drop. It never ends inside a solid or beyond the cliff.
- **Death-grab:** a lethal hit locks the bodycam to the monster's socket, then ragdoll, corpse camera, Dead Air. Shrieker: the head is spun into the jaw. Lurker: a pale hand over the lens, opening on the jaw.
- **Accept:** the victim always ends in exactly one of saved, downed or dead; a disconnect during a grab leaves nobody stuck; both grabs hold 60 FPS.

| Owner | Scope and files |
|---|---|
| MAIN | `vehicle.rs` (new) on Rapier's `DynamicRayCastVehicleController`: seats, crash, eject, horn, repair |
| Worker A | `tools/sculta/vehicles/mule`, `entities/Mule.ts` (new): wheels, wobble, seated poses |
| Worker B | `fps/VehicleView.ts` (new), engine, horn and rattle in `audio/`, seat prompts |

**Freeze**
- The cart is server-only physics and interpolated for everyone, the driver included. **Not predicted.** The driver sees steering at once on the wheel model; the body follows about 100 ms later.
- Seated players are `held` at `seats[i]`. They may look and fire; seat 0 drives.
- `eject` is one velocity plus a short client ragdoll.

**Accept**
- Five bots drive the camp loop for 60 s: never NaN, never under the terrain, upright or recovered within 5 s.
- A head-on crash above `CART_EJECT_DV` ejects every passenger at 14 m/s or less; a slow bump ejects nobody.
- Honking pulls every monster within 60 m.
- With 100 ms added latency the driver finishes a slalom. Playtested; if it feels bad, cut speed before adding prediction.

### CS08 Chapter 1: Pinefall Quarantine
**Scarify, added:** Mimic and Extra grab (a teammate's warped face and a glitched clip), boss slam-lift into the mud, perches in the pines, eyes at a door crack or window once in twelve chances (MAIN decides, Worker A draws, Worker B sounds).

| Owner | Scope and files |
|---|---|
| MAIN | `story.rs`, `maps/pinefall.rs` (new): stage machine, fuses, holds, Matriarch phases, checkpoints |
| Worker A | `world/Pinefall.ts` (new), `tools/sculta/world/{ranger_tower,generator_shed,radio_bunker,pier}`, `monsters/matriarch` |
| Worker B | `ui/{Objective,Radio}.ts` (new), generator, tannoy and boss audio, indoor reverb |

**Freeze**
- `Story::tick` reads stages only from `game_design.json`. A stage has a goal, a timer, an intensity for the director and a checkpoint.
- "Everyone" always means connected and alive.
- Boss phases change behaviour at 0.66 and 0.33. Each limb has its own health; the throat opens only with both arms gone.

**Accept**
- Bots complete all six stages from menu to `MatchEnd { won: true }`, for squads of 2 and 5.
- Killing the whole squad in every stage restarts that stage and keeps the notes already found.
- The last holder of a fuse disconnects: the fuse drops and the run can still be finished.
- A flood fill from spawn reaches every interactable on every seed.
- A human squad finishes in 20 to 30 minutes. This needs people.
- Look: one screenshot per zone, each recognisable without its label.

### CS09 Chapter 2: Site-09 Blackwater Compound
**Scarify, added:** ceiling perches in pipes and vents, plaster dust and wet breathing overhead before every drop.

| Owner | Scope and files |
|---|---|
| MAIN | `maps/site09.rs` (new), `story.rs`: keycard, code, lockdown cycle, flood, Abomination |
| Worker A | `world/Site09.ts` (new), modular walls, server racks, terminals, speaker towers, `monsters/abomination` |
| Worker B | `ui/Keypad.ts` (new), alarms, hums, flood audio, indoor voice filter |

**Freeze**
- Modular 3 m wall pieces feed one instanced mesh and merged colliders: at most 250 solids.
- Catwalks stay monster-free, because the grid has a single layer. Site-09 uses that as its breathing space.
- Flood height is one value derived from the stage timer, not simulated water.

**Accept:** everything in CS08, plus: the lockdown never traps a living player with no exit; indoor rain volume is zero; indoor frames meet the client budget; no monster crosses a closed door.

### CS10 Arsenal, throwables, radio, playtest gate 2
| Owner | Scope and files |
|---|---|
| MAIN | `combat.rs`, `pickups.rs` (new), `sim.rs`: four slots (seam 7), pellets, attachments, flares, frags, **Open Channel** |
| Worker A | `tools/sculta/weapons/{shotgun_pump,suppressor,extmag,reddot,torch,flare,frag}`, `entities/{Characters,Avatar}.ts` |
| Worker B | `fps/Viewmodel.ts`, `audio/Radio.ts` (new), `fx/{Flare,Explosion}.ts` (new) |
| P1 to P3 | P1 weapons and attachments, P2 voice near and far, P3 a full Chapter 1 |

**Freeze**
- Weapon arrays become length 4 everywhere. `STANCES[3]` is the rifle stance, since the rig is read-only.
- Voice is spatial under 18 m, blends to radio by 45 m. Radio is band-passed with clicks and static.
- Flares use a fixed pool of 3 lights.
- **Open Channel:** a voice reaching a living listener beyond 18 m also makes a noise at that listener, at 40% of its radius and at most once per half second. N switches your own walkie off (`ClientMsg::Radio { on }`, `PlayerSnap.radio`): then you hear nobody by radio and give nothing away. The dead are never on the radio.

**Accept**
- A shotgun sends 8 pellets in one `Events` frame; at 2 m it severs, at 20 m it does not kill a Shrieker.
- A suppressed rifle at 30 m does not wake a Shrieker; an unsuppressed one does.
- A frag pushes props, structures, monsters, players and the cart within its limits and never through a wall.
- An offline render of radio voice has at least 20 dB less energy under 300 Hz than the direct path.
- A Shrieker 5 m from a silent bot turns on it when a teammate 40 m away shouts. With that bot's walkie off, it does not. Five constant talkers add at most 2 noises a second per listener.
- Zero open P0 or P1 tickets.

### CS11 Found footage
| Owner | Scope and files |
|---|---|
| MAIN | `highlights.rs` (new): scores moments, sends the best three at match end |
| Worker A | `world/LobbyCrt.ts`, `tools/sculta/world/crt` |
| Worker B | `replay/{Tape,Director,Export}.ts` (new) |

**Freeze**
- `highlight` event: `{ tick_from, tick_to, subject, reason }`. All clients play the same tape at the same time.
- `Tape` keeps the last 12 s of snapshots and events, and on a highlight copies them aside. At most 3 tapes, 20 MB.
- Replay runs a second `Interp` and its own avatars into a 512 x 288 target, only in the lobby. Voice comes from `VoiceBank`, in memory, and only if every speaker left clip audio on.
- Export uses `MediaRecorder` when the player clicks save. If it is missing, the button is hidden.

**Accept**
- A replayed subject stays within 0.1 m of its live position at 20 sampled ticks.
- Two browsers show the same tape within one second of each other.
- Ten matches in a row: JS heap grows under 10 MB.
- An exported file plays back with length above 3 s and non-black frames.
- No request leaves the browser carrying media.

### CS12 Saving, cursed modifiers, debrief
| Owner | Scope and files |
|---|---|
| MAIN | `store.rs` (new), `room.rs`, `docker-compose.yml`: profiles, unlocks, awards, volume (seam 15), modifiers |
| Worker A | `world/LobbyProps.ts`: badges and trophies at the campfire |
| Worker B | `lobby/{LobbyView,Modifiers,Debrief}.ts`, `ui/Profile.ts` |

**Freeze**
- Add `rusqlite` (`bundled`) here. It was removed in CS02 because newer cargo warns about unused crates.
- One writer thread, WAL mode, writes only at match end. The tick loop never touches the database.
- Keyed by a hash of `auth_id`; the raw secret is never written.
- `Profile` goes only to its owner. The server masks modifiers by the host's unlocks.

**Accept**
- Kill the process one second after `MatchEnd`: the stats are there after a restart. Recreate the container: still there.
- A corrupt or read-only database logs one error and the game still plays.
- A client that requests a locked modifier does not get it. Each of the four modifiers changes a measured number.
- 1000 profile writes during play leave p99 under 16 ms.

### CS13 Playtest gauntlet 3, balance, laptops
| Owner | Scope and files |
|---|---|
| MAIN | Fixes in `server/**`, tuning in `game_design.json`, a one-hour soak in `scripts/verify/` |
| Worker A | Triangle and draw-call diet, visual tickets |
| Worker B | Low, medium and high presets, remapping, subtitles, feel tickets |
| P1 to P3 | P1 both chapters, P2 survival to night 6, P3 hostile client: bad frames, spam, reconnect loops |

**Accept**
- One-hour soak, 10 rooms of 5 with monsters: RSS growth under 10 MB, p99 under 16 ms **inside a 1 CPU container**. If it fails, `MAX_ROOMS` drops to what passes.
- The low preset holds 30 fps at 1280 x 720 on an integrated GPU. This needs a real laptop.
- 10,000 malformed messages: no panic, no other player disturbed.
- Each chapter won and lost once by people. No open P0, P1 or P2 tickets.

### CS14 Release to horror.josefyang.com
| Owner | Scope and files |
|---|---|
| MAIN | Seam 14, Compose for the shared VPS, `/health` monitoring, rollback notes, `README.md` |
| Worker A, Worker B | On call for release blockers only |

**Accept**
- `DEV_ACTIONS=0`: J and K do nothing. A foreign Origin is refused. A per-address limit stops one client holding more than 2 rooms.
- HTTPS and WSS work from two outside networks with voice both ways.
- The container stays under 256 MB and 1 CPU for 24 h next to the other services.
- Rolling back to the previous image takes under 2 minutes and keeps the database.
- A cold load on 20 Mbit/s reaches the menu within 8 s.
- **Deployment itself is done by the owner's deployment agent.** MAIN hands over the image, the variables and the checklist.

## 4. Pause points
Safe to stop after any checkstone. If time runs short, the smallest complete game is CS02 to CS06 plus CS14: one map, five monsters, storm, building, voice mimic. Then the Mule and Chapter 1. Cut first: Chapter 2, attachments, export to file.
