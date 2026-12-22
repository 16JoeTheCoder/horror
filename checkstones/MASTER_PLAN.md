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
1. **The Camp Mule moves before the chapters** (was CS09, now CS07 part 1). Both chapters end by escaping in it.
2. **Found footage replays snapshots, it does not record video.** Every client already receives the same 30 Hz snapshots, so twelve seconds of them re-render from any angle on the lobby CRT, in sync for everyone, with no upload. `MediaRecorder` is only used when a player saves a clip.

## 2. Rules for every checkstone

**Ownership.** Folders never change hands. MAIN: `server/**`, `shared/**`, `scripts/**`, `checkstones/**`, `client/src/{main,App}.ts`, `client/qa/**`, Docker, bible. Worker A: `tools/sculta/**`, `client/public/assets/{world,monsters,weapons,buildables,vehicles}/**`, `client/src/{textures,world,entities}/**`. Worker B: `client/src/{net,lobby,fps,physics,audio,build,replay,ui,fx}/**`. Playtesters: `qa/**`. A hook enforces this for the workers.

**Order.** (1) MAIN writes the server side and the frozen interfaces and commits. (2) Both workers run in parallel. (3) MAIN wires `App.ts`, extends the gate, looks at every screenshot. (4) Checkstone file, `LATEST.md`, commit.

**Gate.** `scripts/verify_checkstone.sh CSXX` on the RTX machine, where `REQUIRE_GPU=1` is automatic. Always asserted: zero warnings, zero console errors, no NaN, RSS under 256 MB, p99 under 8 ms, 60 fps at 1280 x 720. The criteria below are added on top.
- **Red first.** For each new check, switch the feature off once and record that the check fails. A check that cannot fail is deleted.
- **Drive real input, assert server state.** Then open the PNG and describe it in the checkstone.
- **Client budget with 5 players and 35 monsters:** 120 draw calls, 600 k triangles. An RTX 3060 proves nothing about a friend's laptop, so from CS03 also hold 30 fps under a 4x CPU throttle.

**Changing the wire.** Both files in one commit, drift test green, noted in the checkstone, never while workers run.

---

## 2b. Scarify amendment (owner, 2026-12-22)
Full text: `SCARIFY_AMENDMENT.md`. The owner moved all of it to CS06 and later; CS05 stays as it was. Amendment 2 (CS07 to CS11) is folded into section 2c.

**Guardrails for every Scarify item.** 90% of it runs on the client and starts from a tiny server cue. p99 under 8.0 ms, under 256 MB, under 120 draw calls, 60 FPS at 720p with `REQUIRE_GPU=1`, no console errors. These limits replace looser ones below. No 2D jumpscare pictures. Lights and shaders exist from load.
**Photosensitivity.** The torch strobe (3 to 6 Hz), the grab strobe and lens static obey the Reduced flashes setting: one slow dim instead.
**Not built:** the 180 ms peripheral shadow darts and the random 10 to 15% panic fails. Amendment 2 replaces both with physical events, so building them first would be thrown away.

| Item | Checkstone |
|---|---|
| Darkness, torch, chest-cam grade, diegetic HUD, arcs on the pipe, left arm pose | CS06 part 2 |
| Scare tokens, silence pockets, whispers, phantom steps, Dead Air behind the neck | CS06 part 2 |
| Stalkers peek and freeze, The Extra's locked head, canopy perches in camp and Camp Endless | CS06 part 2 |
| Tree-line Yoink, live grab, Shrieker and Lurker signatures | CS07 part 1 |
| Perches in the woods and caves of Oakhaven | CS07 part 2 |
| Perches in vents, pipes and on the lift | CS08 |
| Mimic, Extra and boss signatures, eyes at doors and windows | CS09 |

## 2c. World overhaul and grounded horror (owner, 2026-12-22)
Full texts: `WORLD_OVERHAUL.md` and amendment 2 in `SCARIFY_AMENDMENT.md`. The owner invited improvements; every place where this plan goes further or does it differently is marked **Changed** with the reason. Strictly additive: rigs, bodycam, textures and the `WorldInit` flow stay.

**The new order.** The maps moved forward, so the systems they need come first, as their own part and pull request.

| Checkstone | What |
|---|---|
| CS07 part 1 | Big-map engine (zones, two-level paths, waking), Camp Mule, live grab, Yoink, traps, PA, hand crank |
| CS07 part 2 | Map 1, Oakhaven: The Sunken Parish |
| CS08 part 1 | Minecarts, collapses, lift, CCTV, lockers, flares, drums, toss |
| CS08 part 2 | Map 2, Blackwater Dam and the Hollow Mine |
| CS08.5 | Map 3, Gallows Hill: Camp Endless in three rings |
| CS09 | The two bosses, their grabs, both chapters from menu to credits |
| CS10, CS11 | As before, with toss, attachments in crypts, and blame stamps |

`MapId` values stay `pinefall`, `site09` and `endless`, so nothing on the wire or in a save changes meaning. Only names, size and contents do. The cabin and shed of CS05 become the first two houses of Oakhaven.

### Rules for every scare and every joke
- **Physical or not at all.** Something in the world did it, everyone nearby could have seen it, and it can be shot, shut out or outrun. No client-only figures. The quiet cues of CS06 part 2 are sounds and stay.
- **Clumsiness has a cause the player can name.** Reloading while sprinting drops the magazine. Running backwards trips on corpses, limbs and crates, never on nothing. No dice.
- **A breach has three beats:** the handle is tried, the door is rattled, then it is broken. Lights die one after another, 0.4 s apart, towards you, before something big arrives.
- **Every loud toy is a decision.** Bell, PA, crank, cart and lift each buy something and tell everything where you are.

### Budgets, and how a map five times larger keeps them
| | Worst frame | Rule |
|---|---|---|
| Static world | 25 calls | Merged by material and by zone, so whole zones are culled |
| Its shadows | 12 | Only the zone you stand in casts |
| Clutter, 350 to 500 props | 14 | One instanced draw per kind |
| Shafts, water, motion, bats | 6 | One material each |
| Players, monsters, weapon, effects | 45 | Measured in CS05: 42 |
| CCTV | 14 | One screen per frame, static world and monsters only, no shadows |
| **Total** | **116** | The gate is 120 |

- **Triangles** under 600 k in view. **Download:** the four kits together under 2.5 MB.
- **Server:** p99 under 8.0 ms with five players spread over five zones and 35 monsters, under 256 MB for all rooms.
- **`WorldInit`** under 250 KB. Heights go out on a 2 m grid.
- **Lights:** the pool of 2 stays. A lamp beyond it is an emissive bulb with a shaft. Candles glow through vertex colour.

### Changed: paths on two levels, not one grid of 2 m
Doors are 1.1 m wide, crypt corridors 3.5 m and the squeeze 0.8 m. A grid of 2 m cannot hold any of them: monsters would walk through frames or never find the door. So:
- **Coarse, 2 m, 140 x 140,** for anything farther than 28 m from its prey.
- **Fine, 1 m, a 64 x 64 window around each player,** for the last stretch, doors, traps and forts. One flood of it costs a third of a camp flood.
- A coarse cell is open only if its fine cells connect. Both together stay under 2.5 MB per room.
- **Waking:** a monster farther than 75 m from everybody thinks once a second and does not move, unless a noise reaches it.
- **Accept:** from 500 random places per seed a monster reaches its prey, through every door, trench, crypt and cave.

### Changed: nothing is stacked for monsters
The ground is one height field and a cell has one floor. Crypt, caves, turbine hall and mine are therefore **carved into the ground beside the building above them**, reached by ramps, and roofed with solid slabs. Lofts and catwalks are for players only. They are not a safe camping spot: wind and knock-back on the catwalk, a perch above every loft, and a Brute that shakes the posts.

### Zones
`WorldInit.zones: { key, kind, p, half, yaw, mask, wet }[]`, up to 24. `kind` is one of forest, village, chapel, crypt, trench, cave, waterfall, dam, turbine, mine.
- **Client:** fog, grade, echo and ambience blend over 1.5 s between zones.
- **Server:** `mask` swallows a share of every noise made there, as thunder already does. The waterfall hides gunfire; the turbine hides footsteps, theirs as well.

### Shared toys
| Toy | Checkstone | Rule |
|---|---|---|
| Bear trap | CS07 | 2.5 s root and 20 damage for anybody, monsters too. F re-arms and picks up. Shooting it springs it |
| PA desk | CS07 | Hold F: your live voice leaves the outdoor speakers, and each speaker is a noise. A decoy that also feeds the Mimic |
| Hand crank | CS07 | The torch drains in 4 minutes. Cranking for 3 s fills a quarter and is heard 12 m away. Never empty in the beam of a friend |
| Two-handed cores | CS07 | Fuse and fuel cores need both hands: no gun, 70% speed. A hit makes you drop it. Fuel burns where it breaks |
| Lockers | CS08 | You look through slats. A loud microphone or a torch inside gets the door torn off |
| Red flares, toss | CS08 | Tap throws flare, magazine or medkit to a friend. A flare burns 40 s, blinds Lurkers, draws Shriekers |
| Oil drums | CS08 | Shot twice or burnt once: a blast that throws people, monsters and carts |

### Gate, for each of the three maps
`REQUIRE_GPU=1 scripts/verify_checkstone.sh` passes, with two additions:
- **`scripts/verify/tour.mjs`:** visits every landmark in the map's `tour` list in the live game. Per stop: a picture, draw calls under 120, brightness inside and outside the beam within limits, at least 15% of the picture different from every other stop. MAIN looks at every picture.
- **Reachability on 20 seeds:** every goal, item and exit can be reached from spawn, before and after every change to the map, in any order players can cause.

## 2d. Owner playtest feedback: weapons, viewmodel, vitals, tone (2026-12-22)

Reworded from the owner's notes after playing the demo. A, C and D land in CS06 part 2; B lands in CS07 part 1 so the weapons are right before the maps grow; new attachments stay in CS10.

### A. Viewmodel and hand placement
- **Problem:** Hand and arm placement reads wrong in motion and melee. Strafing left tucks the left shoulder forward; the melee swing sends the right hand forward.
- **Fix:** Correct the player arm and shoulder holds for every stance and transition. The support hand stays on the handguard or pipe, the lead shoulder must not roll forward while strafing, and melee leads with the correct arm and a natural arc. Match the chest-cam viewmodel to the body.
- **Accept:** Screenshot sweep over idle, walk, strafe left/right, aim, fire, reload and melee: no shoulder collapse or crossed-hand pose; both hands stay attached to the weapon; melee swing reads correctly.

### B. Weapon detail, iron sights and attachment-ready mounts
- **Problem:** Weapons are very low-poly and featureless. Aiming down sights is a flat rectangle instead of a usable sight picture.
- **Fix:** Rebuild the rifle, pistol and pipe with real detail: receiver, barrel, stock, grip, magazine, trigger guard, charging handle, fasteners, seams, wear and material breakup.
- **Iron sights:** Model real front and rear sights. ADS aligns the eye through the rear aperture or notch and front post, with the correct narrowed FOV and sight picture, not an overlay rectangle.
- **Attachments later:** Export mount sockets on the base weapons for optic, muzzle, magazine and flashlight so CS10 attachments attach without another remodel.
- **Ownership seam:** Weapons move to Worker A's `tools/sculta/weapons/**` and `client/public/assets/weapons/**`; the read-only character rig keeps its arm and grip sockets.
- **Accept:** Close-up screenshots show detailed weapons; an ADS frame shows the front sight aligned through the rear sight with no flat rectangle; socket manifest exists; draw-call and triangle budgets still hold.

### C. Gunshot audio
- **Problem:** Gunshots sound thin and unrealistic.
- **Fix:** Rebuild the gunshot mix: louder, sharper transient crack, low-end body, mechanical action, and an environment tail that differs indoors and outdoors. Keep voice and nearby monster tells audible.
- **Accept:** An offline render measures at least 6 dB more peak than the old gunshot with a stronger low-end tail; voice and nearby tells still pass through in the gameplay mix.

### D. Heartbeat and merged vitals monitor
- **Problem:** The heartbeat is too loud, there is no real heartbeat monitor, and vitals are split.
- **Fix:** Reduce and rework the heartbeat audio so it sits under the mix and follows real fear, exertion and damage. Add a live BPM/pulse readout and merge it with health into one compact bodycam-style vitals display.
- **Rule:** No stamina bar anywhere.
- **Accept:** One merged heartbeat and health readout; BPM reacts to fear, exertion and damage; heartbeat audio no longer dominates; no stamina UI exists.

### E. Horror direction: where is it?
- **Intent:** The game is genuinely scary. Lean into the eerie uncertainty of not knowing where the monster is: sound, darkness, stalking, occlusion and environmental tells should keep the player asking where it is. Every scare must be something physically present in the world, never a cheap scripted trick.
- **Rule:** Uncertainty is the horror. The player should be scanning the treeline, not waiting for a pop-up.

---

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
| Worker A | `world/{Forest,Sky,Storm}.ts`: darkness, fog, torch hotspot. `world/Perches.ts` (new): bark dust. `entities/{Monsters,MonsterAnim,Disguise}.ts`: peek and perch poses, locked head. `entities/{Avatar,CharacterAnimController}.ts`: strafe shoulder hold and melee lead-hand fixes |
| Worker B | `fps/{BodycamPass,Viewmodel}.ts`: grade, grain, bloom, left elbow, chest-cam arm match, ADS hand alignment. `fx/PipeArcs.ts` (new), `audio/Dread.ts` (new): heartbeat mix, `audio/Sfx.ts`: gunshot rebuild. `ui/{Hud,styles}`: keys behind H, quiet metadata, merged heartbeat-health vitals |

**Freeze**
- Cues are events: `scare { target, what: 'twig' | 'breath' | 'knock' | 'whisper' | 'steps', side }`, `silence { target, seconds }`, `perch_drop { id, p }`. The server decides when and for whom; the client decides how it sounds.
- A micro-scare needs 18 s of quiet and fear above 0.45, then locks that player for 90 to 150 s. A silence pocket lasts 15 to 25 s and ends in exactly one cue.
- `WorldInit.perches: Vec3[]` is static. The server flips Perched to Dropping; there is no 3D pathfinding.
- A whisper sits 0.4 m behind one ear and stops at once when the player turns more than 90 degrees towards it. Borrowed voice stays in memory and respects the clip audio switch.
- The Extra looks at the nearest player whatever way it walks.
- Darkness never hides what the torch points at: faces, weapons and monsters read inside the beam.
- **Viewmodel:** strafing left or right never tucks the lead shoulder forward; the support hand stays on the handguard or pipe; melee leads with the correct arm.
- **Vitals:** heartbeat and health are one compact monitor with live BPM. There is no stamina bar. The heartbeat sits under the mix.

**Accept**
- 200 simulated hours: no scare inside its cooldown, none below fear 0.45, every pocket ends in one cue, and a dropper always gives its tell first.
- Before and after pictures from the same spots: mean brightness of the outer woods down by at least 60%, a monster at 12 m in the beam at least as bright as before.
- The keys are off by default and H shows them. Health and ammo cover under 2% of the picture. No DOM border on the rod warning.
- Lightning gives a 120 ms backlit silhouette. Reduced flashes removes strobe, silhouette and static.
- An offline render of a whisper measures at least 6 dB between the ears and ends within 30 ms of the turn.
- 60 FPS, under 120 draw calls and p99 under 8.0 ms with storm, horde and 80 structures.
- Screenshot sweep over idle, walk, strafe left/right, aim, fire, reload and melee shows no shoulder collapse or crossed-hand pose; both hands stay on the weapon; melee leads correctly.
- The merged heartbeat-health readout reacts to fear, exertion and damage; no stamina UI exists. Heartbeat audio is at least 6 dB below the gunshot and does not mask voice or nearby tells.
- The gunshot measures at least 6 dB louder at peak than the old clip and has a stronger low-end tail; indoors and outdoors tails differ.

### CS07 part 1: Big-map engine, Camp Mule, grabs, traps
| Owner | Scope and files |
|---|---|
| MAIN | `nav.rs` (two levels), `zones.rs`, `grab.rs`, `vehicle.rs`, `toys.rs`, `trip.rs` (all new); `enemies.rs`: waking, trying doors, cascade |
| Worker A | `tools/sculta/kits/{village_timber,stone_chapel_crypt,trench_cave_rock}`, `world/{Kit,Zones,Motion}.ts` (new): merging by zone, instanced clutter, swaying things in the vertex shader. `tools/sculta/vehicles/mule`, `entities/{Mule,Grab}.ts`. `tools/sculta/weapons/{ar_rust,pistol_silenced,melee_pipe}` + `client/public/assets/weapons/**` (new): detailed weapon models, iron sights and attachment sockets |
| Worker B | `fps/{GrabView,VehicleView,Hands}.ts` (new), `audio/{Zones,Speakers,Engine}.ts` (new), torch battery and crank, mag drop, stumble. `fps/Viewmodel.ts`: iron-sight ADS alignment and sight picture |

**Freeze**
- **Camp Mule:** `DynamicRayCastVehicleController`, server only, interpolated for everyone, the driver included. The driver sees the wheel turn at once; the body follows about 100 ms later. Seat 0 drives, the others may fire.
- **Live grab, 0.9 s.** A hit that would down you lifts you instead. You hang from the monster's socket with an open microphone and can fire from the hip, aimed only roughly. If friends or you deal 60 damage in that time it drops you as a ragdoll with 15 health. If not, you go down as before. **Changed:** it replaces the 1.4 s grab of amendment 1, because a grab nobody can stop is a cutscene. At most one per player per 60 s; other hits down you the old way.
- **Signatures:** Shrieker spins your head into the jaw. Lurker lays a pale hand over the lens and opens it.
- **Yoink:** a Lurker or Brute takes a player who is 22 m from everybody and runs for the trees at 12 m/s, voice fading. Six seconds to shoot it. It always ends in the open, inside the cliff.
- `trip`: running backwards at sprint speed onto a corpse, limb or crate: 1.1 s on the ground. The server knows every crate; corpses and limbs count where the server last saw them fall.
- Mag drop: starting a reload while sprinting throws the half-full magazine to the ground. It lies there for 30 s and can be picked up.
- **Weapons v2:** the rifle, pistol and pipe are rebuilt with detail; ADS aligns real front and rear iron sights with a narrowed FOV, never a flat rectangle. Sockets exist for optic, muzzle, magazine and flashlight; attachment gameplay stays in CS10.

**Accept**
- Whoever is grabbed ends as exactly one of saved, downed or dead, also when either side disconnects, dies or the stage ends in the middle.
- 1,000 random grabs: never through a wall, never outside the map.
- Five bots drive for 60 s: never NaN, never under the ground, upright or recovered within 5 s. A head-on crash ejects at 14 m/s or less.
- With 100 ms of added latency a person finishes a slalom.
- A flat 280 m test map with 35 monsters and five players in five corners: p99 under 8.0 ms.
- Close-up pictures show the weapon detail; the ADS frame shows the front post through the rear sight with no flat rectangle; socket manifest lists optic, muzzle, magazine and flashlight; draw-call and triangle budgets hold.

### CS07 part 2: Oakhaven, The Sunken Parish
280 x 280 m. The clearing with the campfire is where it begins; roads of mud lead out of it, and from every ridge you can see the next place.

| Owner | Scope and files |
|---|---|
| MAIN | `story.rs` (new), `maps/pinefall.rs`: stages, sluice, bell, tunnels, `tour`. Notes and the bible |
| Worker A | `world/{Oakhaven,Water,Shafts,Bats}.ts` (new): the five zones from the kits, stained glass, the falls |
| Worker B | `ui/{Objective,Radio}.ts`, `audio/Oakhaven.ts` (new): bell, falls, trench rattle, echo per zone; rain and breath on the lens |

**Places**
- **Drowned Village,** six houses, each with one thing only it has: Butcher's Shed (hooks that swing when something passed), Clinic (medkits), PA Shack (desk and speakers), Boathouse (knee-deep water, every step heard), Taxidermist's Barn (loft; one of the animals is not stuffed: it is a perch), Parson's House (cellar tunnel to the chapel).
- **Quarantine Trenches:** zigzag with timber walls, duckboards that splash, tin dugouts, wire that slows, sheets of metal that rattle when anything touches them. **They warn you as well as them.**
- **Chapel and Ossuary:** pews, broken glass, the bell, the ramp down to bone-lined corridors. A fuse core at the end, better loot behind it.
- **Karst Caves:** perches between stalactites, a squeeze only crouched players pass, the waterfall chamber where nobody hears anything.
- **Causeway:** the way out, under water until the sluice is turned.

**The bell.** Everything on the map hears it. Shriekers come. **Changed:** it also drives Lurkers off for 20 s and deafens Mimics, because in this story the Echo fears what is louder than itself. So ringing is sometimes right. The glass falls once.

**Stages:** arrive, find the parish radio, carry two fuse cores (crypt and boathouse) to the pump house, hold while the pumps start, turn the sluice, cross. The water falls over 20 s, the causeway rises out of it, the footbridge breaks behind you. The Matriarch waits on the causeway from CS09 on; until then three Brutes do.

**Accept**
- Bots finish all stages for squads of 2 and 5. Wiping in every stage restarts it. A carrier who leaves drops the core where it can be reached.
- Water height is one number from the server; wading speed and splash follow it. Nobody is ever left on a side without an exit.
- The bell wakes every Shrieker, and turns every Lurker within 60 m.
- Tour: 12 stops. A human squad needs 20 to 30 minutes. That needs people.

### CS08 part 1: Carts, collapses, lift, screens
| Owner | Scope and files |
|---|---|
| MAIN | `rails.rs`, `collapse.rs`, `lift.rs`, `throw.rs` (all new), `toys.rs`: lockers, drums, flares |
| Worker A | `tools/sculta/kits/concrete_dam_mine`, `world/{Rails,Lift,Rockfall}.ts`, `entities/Locker.ts` (new) |
| Worker B | `fx/{Cctv,Flare,Blast}.ts` (new), `audio/Dam.ts` (new), `fps/Throw.ts` (new), slat view |

**Freeze**
- **Minecart:** one number on a rail and its speed. Pushing adds to it, slopes too. Above 4 m/s it knocks down whoever stands in the way, friends included.
- **Collapse:** three timber supports hold a tunnel. The last one brings it down for good: 1.2 s of dust and cracking, then rock. **Changed:** every tunnel that can be sealed has a second way out, so a sealed friend has a long walk and not a dead game.
- **Lift: the cage stands still and the shaft moves past it.** Moving floors and prediction do not mix, and nobody inside can tell. 35 s, loud, with perches on the roof grate.
- **CCTV:** two targets of 256 x 144, one redrawn per turn, 6 times a second each, only with somebody within 12 m. They show the turbine floor and the mine mouth as they are now.
- **Flares** use the fixed pool of 3 lights planned in CS10.

**Accept**
- Every order of sealing tunnels, on 20 seeds: all goals reachable, nobody enclosed.
- A cart never leaves its rail and never pushes a player into rock.
- The lift with 100 ms of latency: no snap, no correction.
- Screens on: at most 14 more draw calls and 1 ms more GPU time. Out of range: none.
- A silent player in a locker is passed by; a loud one or a lit one is not.

### CS08 part 2: Blackwater Dam and the Hollow Mine
280 x 280 m. Teal belongs to this chapter only.

| Owner | Scope and files |
|---|---|
| MAIN | `maps/site09.rs` (new), `story.rs`: breaker, lockers, mine, lift, spillway |
| Worker A | `world/Blackwater.ts` (new) from the concrete kit, canyon, grates, emergency lights |
| Worker B | `ui/Keypad.ts` (new), turbine, dead silence, alarms, wind on the crest |

**Places:** Ridge Worker Town (four houses, yard), Morgue Chapel (lockers that knock, plastic curtains), Dam Crest (grates over the canyon, lamps you can shoot out, knock-back that kills), Security Room (screens and PA desk), Turbine Hall, Hollow Mine, Spillway.

**The breaker.** The turbines are so loud that nobody hears a step, theirs or yours. Throwing the breaker opens the mine and stops them: 3 s of nothing at all, then turning red lights. Whatever was walking behind you is now audible. Reduced flashes makes the red lights glow instead of turn.

**Stages:** find a keycard, read the code in the morgue, cross the crest, throw the breaker while somebody watches the screens, go through the mine with a fuel core, ride the lift, open the blast door, drive.

**Accept:** as Oakhaven, and: falling from the crest is one death and never a stuck body; no monster walks on a grate; after the breaker the hall is at least 20 dB quieter in an offline render. Tour: 12 stops, one of them the live screen.

### CS08.5 Gallows Hill, the three rings
180 x 180 m. Camp Endless moves up a hill. Building, waves, scrap and fire from CS06 stay.

| Owner | Scope and files |
|---|---|
| MAIN | `maps/endless.rs`, `survival.rs`: rings, gates, decay by night |
| Worker A | `world/{Endless,Gallows}.ts`: trenches, graveyard, two farmhouses, chapel yard, bell tower that grows with the fire |
| Worker B | `ui/Survival.ts`, `audio/Gallows.ts` (new) |

**Freeze**
- **Outer ring:** trenches and two bridges. **Middle:** graveyard, two farmhouses with an upper floor and windows to board. **Inner:** chapel yard, fire, bell tower.
- **Crypts:** two gates at the foot of the hill, open from dawn to dusk, with the best scrap and, from CS10, attachments. A bell rings 10 s before they shut. **Changed:** whoever is locked in can be let out from outside by holding F for 6 s, loudly. Greed should cost the squad a decision, not one player the night.
- **Decay:** from night 3 the outer trenches are flooded and slow everyone. From night 5 fog stands in the graveyard and the crypts open inside the ring. From night 7 the far tree line glows in storms.
- The upper floors are for players. Below them the stairs can be boarded, and a Brute brings the porch down.

**Accept**
- Bot squads of 2 and 5 reach night 3; no ring can be made safe for a whole night with 80 structures.
- Nobody is ever locked in without a way out by hand from outside. If all others are dead, the gate gives way from inside.
- 60 FPS with 80 structures, 35 monsters, storm and night 7 embers. Tour: 8 stops.

### CS09 The two bosses, both chapters complete
| Owner | Scope and files |
|---|---|
| MAIN | `boss.rs` (new), `story.rs`: Matriarch on the causeway, Abomination in the spillway hall, checkpoints, endings |
| Worker A | `tools/sculta/monsters/{matriarch,abomination}`, boss poses in `entities/` |
| Worker B | Boss audio and music, tannoy, indoor voice filter, grab views |

**Freeze**
- Boss phases change behaviour at 0.66 and 0.33. Each limb has its own health; the Matriarch's throat opens only with both arms gone, the Abomination's core only while it vents.
- **Grabs:** Mimic and Extra show a friend's face, wrong, with a glitched clip of their voice. Both bosses slam you into the mud. All obey the 0.9 s rule and can be broken.
- Eyes at a door crack or window: only when a monster really stands behind it.
- Boss nights of Gallows Hill get the real bosses.

**Accept**
- Bots win both chapters from the menu to `MatchEnd { won: true }` for squads of 2 and 5.
- Each boss dies in 2 to 6 minutes for squads of 2 and 5, and no place in either arena is safe.
- "Everyone" always means connected and alive.

### CS10 Arsenal, throwables, radio, playtest gate 2
| Owner | Scope and files |
|---|---|
| MAIN | `combat.rs`, `pickups.rs` (new), `sim.rs`: four slots (seam 7), pellets, attachments, flares, frags, **Open Channel** |
| Worker A | `tools/sculta/weapons/{shotgun_pump,suppressor,extmag,reddot,torch,flare,frag}`, `entities/{Characters,Avatar}.ts` |
| Worker B | `fps/Viewmodel.ts`, `audio/Radio.ts` (new), `fx/{Flare,Explosion}.ts` (new) |
| P1 to P3 | P1 weapons and attachments, P2 voice near and far, P3 a full Chapter 1 |

**Freeze**
- Weapon arrays become length 4 everywhere. `STANCES[3]` is the rifle stance, since the rig is read-only.
- Attachments mount on the sockets shipped with the CS07 part 1 weapons; removing an optic returns the usable iron sights.
- Voice is spatial under 18 m, blends to radio by 45 m. Radio is band-passed with clicks and static.
- Flares and toss exist since CS08. Attachments also lie in the crypts of Gallows Hill.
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
| MAIN | `highlights.rs`, `blame.rs` (new): scores moments, sends the best three at match end, names the cause of every wipe |
| Worker A | `world/LobbyCrt.ts`, `tools/sculta/world/crt` |
| Worker B | `replay/{Tape,Director,Export}.ts` (new) |

**Freeze**
- `highlight` event: `{ tick_from, tick_to, subject, reason }`. All clients play the same tape at the same time.
- **Blame stamps.** The server keeps the last 20 s of causes per player and stamps the one that began the chain onto the tape: RANG CHAPEL BELL, STEPPED IN OWN BEAR TRAP, SEALED TEAMMATE IN MINE, SCREAMED (with the measured loudness), SHOT A FRIEND, HELD THE PIPE IN A STORM, RELOADED AT A RUN. Only what it saw itself; with no clear cause it stamps ACT OF GOD.
- **Changed:** loudness is stamped as a share of full scale, not in dB. A microphone level says nothing about real decibels, and an exact false number is still false.
- `Tape` keeps the last 12 s of snapshots and events, and on a highlight copies them aside. At most 3 tapes, 20 MB.
- Replay runs a second `Interp` and its own avatars into a 512 x 288 target, only in the lobby. Voice comes from `VoiceBank`, in memory, and only if every speaker left clip audio on.
- Export uses `MediaRecorder` when the player clicks save. If it is missing, the button is hidden.

**Accept**
- A replayed subject stays within 0.1 m of its live position at 20 sampled ticks.
- Two browsers show the same tape within one second of each other.
- Each stamp is provoked once by bots and names the right player; a wipe without a cause is never pinned on anybody.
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
Safe to stop after any checkstone. If time runs short, the smallest complete game is CS02 to CS06 plus CS14: one map, five monsters, storm, building, voice mimic. Then CS07 (Mule and Oakhaven), then CS08.5. Cut first: attachments, export to file, lockers, CCTV.

## 5. Continuous loop and backlog

**Loop rule.** After any completed checkstone has passed its gate, been written up, committed and had `decision.md`, `log.md` and `LATEST.md` updated, run one short brainstorm pass:
1. Add new game and engineering ideas to the backlog below, and repricing existing ones.
2. Pick the highest-value item that fits the next checkstone, or promote it into a new checkstone after the current planned ones.
3. Never skip a gate or break the budgets to start speculative scope.

The owner may reorder or cut at any time. Keep the backlog alive rather than treating the plan as closed.

### Backlog (unscheduled; promote when it beats planned work)
| Area | Idea |
|---|---|
| Onboarding | Short playable first night that teaches noise, doors, carry, voice and mag-check through play, not a wall of text |
| Accessibility | Remappable keys and controller support, FOV/sensitivity options, captions for monster tells, colorblind palette, reduced flashes/motion, photosensitivity warning |
| Social / QoL | Join-by-link invites, push-to-talk option, per-player mute/volume, reconnect grace, spectator controls, latency/ping readout |
| Weapons / combat | Weapon inspection, attachment bench, per-weapon tuning and mastery, ADS/recoil polish, alternate melee, throw arc preview |
| Monsters / AI | New variants, pack stalking, boss phase variations, improvised distractions, richer perch/ambush tells |
| Maps / objectives | Optional side rooms and loot, branching routes, weather variants, more zones/biomes |
| Traps / tools | More buildables and trap variants, craftable or scavenged distractions, deployable cover |
| Replay / sharing | Highlight selection and editing, save/export clips, photo mode, lobby CRT playlists, share codes |
| Progression | Daily seeded runs, weekly challenges, cosmetic unlocks, badges, friend leaderboards, profile showcase |
| Live ops | Dedicated/community rooms, matchmaking, moderation and report tools, admin room controls, opt-in telemetry and crash reports |
| Tools / pipeline | Map data tooling, custom lobby/modifier editor, faster asset pipeline, automated visual regression sheets |

### Post-release checkstones (after CS14)
Every one of these still passes its gate and keeps all invariants and budgets. Details are frozen when the checkstone is opened.

| CS | Theme | Scope |
|---|---|---|
| CS15 | Combat feel and attachment bench | Weapon inspect, attachment UI and balance, recoil/ADS/hit-feedback tuning, melee polish |
| CS16 | Onboarding, accessibility and settings | Playable tutorial, full remapping and controller support, captions, FOV/sensitivity, colorblind and reduced-motion presets |
| CS17 | Replay theatre, photo mode and sharing | Highlight editor, clip export and share codes, lobby CRT tapes, photo mode |
| CS18 | Progression, daily runs and challenges | Daily seeds, challenges, badges, cosmetic unlocks, friend leaderboards |
| CS19 | Live ops, dedicated rooms and community | Join links, dedicated/community rooms, matchmaking, moderation, opt-in telemetry/crash reporting, admin tools |
| CS20 | Expansion pack 1 | New chapter/map, new monster family or boss variant, new weapon family; build from the modular kits within the same budgets |
