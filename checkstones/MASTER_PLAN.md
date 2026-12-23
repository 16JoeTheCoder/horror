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
| 14 | `DEV_ACTIONS` defaults to 1 in Compose, `/ws` checks no Origin, and one script could hold all 10 rooms | `docker-compose.yml`, `net.rs` | CS13 |
| 15 | The container has no volume, so a database would vanish on every deploy | `docker-compose.yml` | CS12 |
| 16 | Sculta GLBs carry no UVs | assets | CS02, triplanar |

**Physics quirks to respect.** Players use gravity 18, server props 9.81, client ragdolls 14: deliberate, do not unify. The terrain diagonal must match Parry's. `SNAG_LIFT` exists because the character controller catches on triangle edges. Knockback is velocity plus `stagger`, never a synced ragdoll.

### Two corrections to the original roadmap
1. **The Camp Mule moves before the chapters** (was CS09, now CS07). Both chapters end by escaping in it.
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
| Darkness, torch, chest-cam grade, diegetic HUD, arcs on the pipe, left arm pose | CS06 |
| Scare tokens, silence pockets, whispers, phantom steps, Dead Air behind the neck | CS06 |
| Stalkers peek and freeze, The Extra's locked head, canopy perches in camp and Camp Endless | CS06 |
| Tree-line Yoink, live grab, Shrieker and Lurker signatures | CS07 |
| Perches in the woods and caves of Oakhaven | CS07 |
| Perches in vents, pipes and on the lift | CS08 |
| Mimic, Extra and boss signatures, eyes at doors and windows | CS09 |

## 2c. World overhaul and grounded horror (owner, 2026-12-22)
Full texts: `WORLD_OVERHAUL.md` and amendment 2 in `SCARIFY_AMENDMENT.md`. The owner invited improvements; every place where this plan goes further or does it differently is marked **Changed** with the reason. Strictly additive: rigs, bodycam, textures and the `WorldInit` flow stay.

**The new order.** The maps moved forward, so the systems they need come first, as their own part and pull request.

| Checkstone | What |
|---|---|
| CS07 | Big-map engine (zones, two-level paths, waking), Camp Mule, live grab, Yoink, traps, PA, hand crank base, weapon detail/iron sights, lightweight tree/rock variation engine; Map 1, Oakhaven: The Sunken Parish |
| CS08 | Map 2, Blackwater Dam and the Hollow Mine; minecarts, collapses, lift, CCTV, lockers, flares, drums, toss; scarified monster rigs/grab-jumpscares, Predator AI FSM, faulty crank flashlights |
| CS09 | Map 3, Gallows Hill in three rings; the two bosses and both chapters complete; ambiguous story NPCs/bloodbath, corpse hoarding/eyeshine/rig distortions |
| CS10 | Voice paranoia (mic gate, living-voice mimicry, hold-breath hiding, tinnitus), arsenal, throwables, radio/Open Channel, dishonest minimal HUD, playtest gate 2 |
| CS11 | Adaptive per-match monster memory, rare safe-rule sabotage, found footage replay and CRT blame stamps |
| CS12 | Hardening and pacing: scare-budget tuning, 3-map audio/balance, performance lock, saving/modifiers/debrief, playtest gauntlet |
| CS13 | Modular in-engine cold opens and the final release to horror.josefyang.com |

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
| Hand crank | CS08 | Faulty crank-charged torch (replaces infinite steady beam): drains, dims/flickers/kills on dread spikes, cranking for 3 s refills a quarter loudly (heard 12 m away). Never empty in the beam of a friend |
| Two-handed cores | CS07 | Fuse and fuel cores need both hands: no gun, 70% speed. A hit makes you drop it. Fuel burns where it breaks |
| Lockers | CS08 | You look through slats. A loud microphone or a torch inside gets the door torn off |
| Red flares, toss | CS08 | Tap throws flare, magazine or medkit to a friend. A flare burns 40 s, blinds Lurkers, draws Shriekers |
| Oil drums | CS08 | Shot twice or burnt once: a blast that throws people, monsters and carts |

### Gate, for each of the three maps
`REQUIRE_GPU=1 scripts/verify_checkstone.sh` passes, with two additions:
- **`scripts/verify/tour.mjs`:** visits every landmark in the map's `tour` list in the live game. Per stop: a picture, draw calls under 120, brightness inside and outside the beam within limits, at least 15% of the picture different from every other stop. MAIN looks at every picture.
- **Reachability on 20 seeds:** every goal, item and exit can be reached from spawn, before and after every change to the map, in any order players can cause.

## 2d. Owner playtest feedback: weapons, viewmodel, vitals, tone (2026-12-22)

Reworded from the owner's notes after playing the demo. A, C and D land in CS06 (active part 2); B lands in CS07 so the weapons are right before the maps grow; new attachments stay in CS10.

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

## 2e. Horror Overhaul Amendment — CS08 to CS13 (owner, 2026-12-23)
Full text: `HORROR_OVERHAUL_AMENDMENT_2026-12-23.md`. Folded into the consolidated CS08–CS13 sections below: scarified monster rigs/Predator AI/faulty torches (CS08); ambiguous NPCs/bloodbath, corpse hoarding/eyeshine/rig distortion (CS09); mic-required gate, volatile living-voice mimicry, Hold Breath, tinnitus, dishonest minimal HUD (CS10); per-match monster memory, rare safe-rule sabotage and CRT blame stamps (CS11); scare-budget tuning, 3-map audio/balance pass and full performance lock (CS12); modular in-engine cold opens and release (CS13). **CS13 is the final numbered checkstone.**

Also folded in from the owner's 2026-12-23 note: lightweight seeded environment variation in CS07 (varied tree heights/silhouettes and rock shapes so forests never look bland; see `world/Variation.ts`).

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
- 35 monsters in each of 4 rooms: p99 under 8 ms, under 300 KB/s per player.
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

### CS06 Building, Camp Endless and Scarify I
One checkstone, two internal parts. Part 1 is done; part 2 is active.

#### CS06 part 1 (done): Building, Camp Endless, playtest gate 1, first deploy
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

#### CS06 part 2 (active): Scarify I, darkness and quiet dread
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

### CS07 Big-Map Engine, Camp Mule, Grabs, Traps, Oakhaven and Environment Variation
Consolidates the old CS07 part 1 and part 2 plus the lightweight environment variation engine.

#### Part 1: Engine, systems and environment variation
| Owner | Scope and files |
|---|---|
| MAIN | `nav.rs` (two levels), `zones.rs`, `grab.rs`, `vehicle.rs`, `toys.rs`, `trip.rs` (all new); `enemies.rs`: waking, trying doors, cascade |
| Worker A | `tools/sculta/kits/{village_timber,stone_chapel_crypt,trench_cave_rock}`, `world/{Kit,Zones,Motion,Variation}.ts` (new): merging by zone, instanced clutter, swaying things in the vertex shader, seeded scatter/material variation. `tools/sculta/vehicles/mule`, `entities/{Mule,Grab}.ts`. `tools/sculta/weapons/{ar_rust,pistol_silenced,melee_pipe}` + `client/public/assets/weapons/**` (new): detailed weapon models, iron sights and attachment sockets |
| Worker B | `fps/{GrabView,VehicleView,Hands}.ts` (new), `audio/{Zones,Speakers,Engine}.ts` (new), mag drop, stumble. `fps/Viewmodel.ts`: iron-sight ADS alignment and sight picture |

**Freeze**
- **Camp Mule:** `DynamicRayCastVehicleController`, server only, interpolated for everyone, the driver included. The driver sees the wheel turn at once; the body follows about 100 ms later. Seat 0 drives, the others may fire.
- **Live grab, 0.9 s.** A hit that would down you lifts you instead. You hang from the monster's socket with an open microphone and can fire from the hip, aimed only roughly. If friends or you deal 60 damage in that time it drops you as a ragdoll with 15 health. If not, you go down as before. **Changed:** it replaces the 1.4 s grab of amendment 1, because a grab nobody can stop is a cutscene. At most one per player per 60 s; other hits down you the old way.
- **Signatures:** Shrieker spins your head into the jaw. Lurker lays a pale hand over the lens and opens it.
- **Yoink:** a Lurker or Brute takes a player who is 22 m from everybody and runs for the trees at 12 m/s, voice fading. Six seconds to shoot it. It always ends in the open, inside the cliff.
- `trip`: running backwards at sprint speed onto a corpse, limb or crate: 1.1 s on the ground. The server knows every crate; corpses and limbs count where the server last saw them fall.
- Mag drop: starting a reload while sprinting throws the half-full magazine to the ground. It lies there for 30 s and can be picked up.
- **Weapons v2:** the rifle, pistol and pipe are rebuilt with detail; ADS aligns real front and rear iron sights with a narrowed FOV, never a flat rectangle. Sockets exist for optic, muzzle, magazine and flashlight; attachment gameplay stays in CS10.
- **Environment variation engine (new):** a lightweight seeded random/scatter pass (`world/Variation.ts`, no new dependency, load-time only, no per-frame allocation) drives tree and rock variety across every map:
  - **Trees:** at least four silhouette families (pine, birch, dead snag, sapling/understory), per-zone palettes, height range roughly 0.6x to 1.4x base, lean, branch density, canopy shape and bark tint. No copy-pasted row of identical trees; grid-jittered placement avoids a visible lattice.
  - **Rocks:** at least four shape families (boulder, slab, outcrop, pebble cluster) with varied scale, skew, rotation, embedded depth, moss coverage and material tint. Gameplay-bearing rocks remain deterministic and match their colliders; purely visual scatter never lies about collision.
  - Seed comes from the room map seed, so every client sees the same forest. Keep it cheap: one pass at load, pooled instance buffers, zero extra draw calls beyond existing batches and no extra triangles over the budget.

**Accept**
- Whoever is grabbed ends as exactly one of saved, downed or dead, also when either side disconnects, dies or the stage ends in the middle.
- 1,000 random grabs: never through a wall, never outside the map.
- Five bots drive for 60 s: never NaN, never under the ground, upright or recovered within 5 s. A head-on crash ejects at 14 m/s or less.
- With 100 ms of added latency a person finishes a slalom.
- A flat 280 m test map with 35 monsters and five players in five corners: p99 under 8.0 ms.
- Close-up pictures show the weapon detail; the ADS frame shows the front post through the rear sight with no flat rectangle; socket manifest lists optic, muzzle, magazine and flashlight; draw-call and triangle budgets hold.
- Across three seeds each map shows visibly different forest layouts; per-map tree height coefficient of variation is at least 0.15, four tree families and four rock families appear, no two neighbouring instances share the same transform; variation adds no measurable frame cost and still fits 120 draw calls / 600 k triangles.

#### Part 2: Oakhaven, The Sunken Parish
280 x 280 m. The clearing with the campfire is where it begins; roads of mud lead out of it, and from every ridge you can see the next place. Uses the CS07 Part 1 variation engine for varied trees and rocks.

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

### CS08 Blackwater Dam, Monster Terror and Light Reliance
Consolidates old CS08 part 1 (dam systems), old CS08 part 2 (map), and Amendment 3 items 1-3 (scarified monsters, predator AI, faulty hand-crank torches).

| Owner | Scope and files |
|---|---|
| MAIN | `rails.rs`, `collapse.rs`, `lift.rs`, `throw.rs` (new), `toys.rs`: lockers, drums, flares; `maps/site09.rs` (new), `story.rs`: breaker, lockers, mine, lift, spillway; `enemies.rs`: compact predator FSM (beam-shy, decoy packs, torch bait, door rattling, Extra fake beams); `director.rs`/`dread.rs`/`sim.rs`: squad torch fault scheduling and crank/battery state |
| Worker A | `tools/sculta/kits/concrete_dam_mine`, `world/{Rails,Lift,Rockfall,Blackwater}.ts`, `entities/Locker.ts` (new); scarified monster rigs in `tools/sculta/monsters/*` and `entities/{Monsters,MonsterAnim,Disguise}.ts`: grotesque anatomy, per-archetype close-up grab rigs |
| Worker B | `fx/{Cctv,Flare,Blast}.ts` (new), `audio/Dam.ts` (new), `fps/Throw.ts` (new), `fps/Hands.ts` torch-crank/smack pose, slat view; `fps/GrabView.ts`: scarified grab-jumpscare camera; `audio/{Dread,Sfx}.ts`: torch dim/flicker/kill cues, crank/smack noise; `ui/Keypad.ts` (new), turbine, dead silence, alarms, wind on the crest |

**Freeze**
- **Scarified monster archetypes and close-up grab rigs:** rebuild/augment every monster silhouette in `sculta-3d` with distinct grotesque anatomy (elongated hyper-jointed necks, asymmetric gangly limbs, matted hair cards, unique split/hollowed faces). Pair each with an interruptible 0.9 s live grab-jumpscare that yanks the Bodycam straight into the monster's jaw under strobing light. `HorrorDirector` cooldown 90-150 s, zero 2D PNG spam. The CS07 grab end states (saved/downed/dead) still apply.
- **Predator AI FSM:** low-cost server states under 0.2 ms per tick: beam-shy freezing/darting outside flashlight cones, coordinated decoy-flank packs (noisy door-banger plus silent rear stalker), dropped lit-flashlight ambush bait, slow door-handle rattling without breaching, and fake bobbing beams carried by The Extra. Fake beams are a compact real cue, not a client-only hallucination.
- **Faulty hand-crank flashlights:** replace infinite steady flashlights with crank-charged, mechanically unreliable beams. `HorrorDirector` asynchronously dims, flickers or kills beams on 1-2 squadmates for 10-25 s during dread spikes. Cranking or smacking the torch coaxes light back while emitting loud metallic `NoiseEvent` spikes. Reduced flashes swaps flicker for a steady dim. The torch stays the only safe place to read; it is never empty while in the beam of a friend.
- **Minecart:** one number on a rail and its speed. Pushing adds to it, slopes too. Above 4 m/s it knocks down whoever stands in the way, friends included.
- **Collapse:** three timber supports hold a tunnel. The last one brings it down for good: 1.2 s of dust and cracking, then rock. Every tunnel that can be sealed has a second way out, so a sealed friend has a long walk and not a dead game.
- **Lift: the cage stands still and the shaft moves past it.** Moving floors and prediction do not mix, and nobody inside can tell. 35 s, loud, with perches on the roof grate.
- **CCTV:** two targets of 256 x 144, one redrawn per turn, 6 times a second each, only with somebody within 12 m. They show the turbine floor and the mine mouth as they are now.
- **Flares** use the fixed pool of 3 lights.

**Map: Blackwater Dam and the Hollow Mine (280 x 280 m, teal belongs to this chapter only)**
- **Places:** Ridge Worker Town (four houses, yard), Morgue Chapel (lockers that knock, plastic curtains), Dam Crest (grates over the canyon, lamps you can shoot out, knock-back that kills), Security Room (screens and PA desk), Turbine Hall, Hollow Mine, Spillway.
- **The breaker:** the turbines are so loud that nobody hears a step, theirs or yours. Throwing the breaker opens the mine and stops them: 3 s of nothing at all, then turning red lights. Whatever was walking behind you is now audible. Reduced flashes makes red lights glow instead of turn.
- **Stages:** find a keycard, read the code in the morgue, cross the crest, throw the breaker while somebody watches the screens, go through the mine with a fuel core, ride the lift, open the blast door, drive.

**Accept**
- Each monster reads as a distinct grotesque silhouette at 40 m and in close-up; its grab ends saved/downed/dead within 0.9 s, obeys the 90-150 s director cooldown and uses zero 2D PNG jumpscares.
- Predator FSM costs under 0.2 ms per monster per tick: packs flank (door-banger + rear stalker), beam-shy monsters freeze/dart outside the cone, a dropped lit flashlight baits an ambush, door-handle rattling never breaches before the three breach beats, and The Extra carries fake bobbing beams.
- During dread spikes 1-2 squadmates' torches dim/flicker/kill for 10-25 s; cranking/smacking restores light and emits `NoiseEvent`; Reduced flashes uses one steady dim; no torch softlock.
- Every order of sealing tunnels, on 20 seeds: all goals reachable, nobody enclosed.
- A cart never leaves its rail and never pushes a player into rock.
- The lift with 100 ms of latency: no snap, no correction.
- Screens on: at most 14 more draw calls and 1 ms more GPU time. Out of range: none.
- A silent player in a locker is passed by; a loud one or a lit one is not.
- As Oakhaven, plus: falling from the crest is one death and never a stuck body; no monster walks on a grate; after the breaker the hall is at least 20 dB quieter in an offline render. Tour: 12 stops, one of them the live screen.
- 3-map reachability gate holds for Blackwater; 60 FPS, under 120 draw calls and p99 under 8.0 ms with storm, horde and all map systems.

### CS09 Story Finale, Bosses, Ambiguous NPCs, Corpse Horror and Gallows Hill
Consolidates old CS08.5 (Gallows Hill), old CS09 (both bosses), and Amendment 3 items 4-5 (ambiguous NPCs/bloodbath, corpse hoarding/eyeshine/rig distortion).

| Owner | Scope and files |
|---|---|
| MAIN | `npc.rs` or `story.rs`: ambiguous survivor NPCs and per-run allegiance branches; `boss.rs` (new), `story.rs`: Matriarch on the causeway, Abomination in the spillway hall, checkpoints, endings; corpse hoarding rule in `sim.rs`/`room.rs`; `maps/endless.rs`, `survival.rs`: rings, gates, decay by night |
| Worker A | `tools/sculta/monsters/{matriarch,abomination}`, boss poses in `entities/`; reused human rigs/clothes for story NPCs; `world/{Endless,Gallows}.ts`: trenches, graveyard, farmhouses, chapel yard, bell tower that grows with the fire; pooled corpse drag trail and window/trench props via instanced batches; `entities/{MonsterAnim,Avatar}.ts`: eyeshine, spine stretch and 180-degree head snap |
| Worker B | Boss audio and music, tannoy, indoor voice filter, grab views; NPC barks/sabotage audio; `ui/Survival.ts`, `audio/Gallows.ts` (new); corpse-drag, eyeshine and rig-distortion cues |

**Freeze**
- **Ambiguous story NPCs:** survivor NPCs reuse existing human rigs/clothing (no asset bloat). Their allegiance is opaque and dynamically branches per run: either they sabotage the squad (locking doors, ringing bells/klaxons, turning hostile) or they are ambushed and graphically torn apart/eaten by an OP monster in a live ragdoll bloodbath. The server decides branches from run state/seed; the outcome is never a dead-end.
- **Corpse hoarding, eyeshine and rig distortions:** when a dead player leaves living LOS for more than 20 s, relocate the corpse toward the nearest cave/crypt (or prop it upright behind a window/trench) with a pooled `InstancedMesh` blood-drag trail. Add angle-gated 25-50 m flashlight eyeshine dots, and `spine.scale.y` / 180-degree head-snap distortions when the monster is lit.
- **Bosses:** phases change at 0.66 and 0.33. Each limb has its own health; the Matriarch's throat opens only with both arms gone, the Abomination's core only while it vents.
- **Grabs:** Mimic and Extra show a friend's face, wrong, with a glitched clip of their voice. Both bosses slam you into the mud. All obey the 0.9 s rule and can be broken.
- Eyes at a door crack or window only when a monster really stands behind it.
- Boss nights of Gallows Hill get the real bosses.
- **Gallows Hill, the three rings (180 x 180 m):** Camp Endless moves up a hill; building, waves, scrap and fire from CS06 stay.
  - **Outer ring:** trenches and two bridges. **Middle:** graveyard, two farmhouses with an upper floor and windows to board. **Inner:** chapel yard, fire, bell tower.
  - **Crypts:** two gates at the foot of the hill, open from dawn to dusk, with the best scrap and attachments. A bell rings 10 s before they shut. Whoever is locked in can be let out from outside by holding F for 6 s, loudly; if all others are dead, the gate gives way from inside.
  - **Decay:** from night 3 the outer trenches are flooded and slow everyone. From night 5 fog stands in the graveyard and the crypts open inside the ring. From night 7 the far tree line glows in storms.
  - The upper floors are for players. Below them the stairs can be boarded, and a Brute brings the porch down.

**Accept**
- Across seeds/runs both NPC branches appear: the sabotage branch really locks doors, rings alarms and turns hostile; the ambush branch plays a live ragdoll bloodbath. No NPC branch leaves the squad with no exit or blocks stage progression.
- A corpse is never moved while a living player can see it or before 20 s out of LOS; it ends in a reachable cave/crypt/window prop with the pooled drag trail within draw-call budget. Eyeshine appears only at 25-50 m and the gated angle; spine stretch / 180-degree head snap appears only under the lit condition; no NaNs.
- Bots win both story chapters from menu to `MatchEnd { won: true }` for squads of 2 and 5. Each boss dies in 2 to 6 minutes, and no place in either arena is safe. "Everyone" always means connected and alive.
- Bot squads of 2 and 5 reach night 3 of Gallows Hill; no ring can be made safe for a whole night with 80 structures; nobody is ever locked in without a way out by hand from outside or from inside if all others are dead.
- 60 FPS with 80 structures, 35 monsters, storm and night 7 embers; Gallows tour 8 stops. All three maps pass reachability/tour gates.

### CS10 Voice Paranoia, Arsenal, Radio and Dishonest HUD
Consolidates old CS10 (arsenal, throwables, radio, playtest gate 2) and Amendment 3 items 7-9 (mic gate, living-voice mimicry/hold-breath/tinnitus, dishonest minimal HUD).

| Owner | Scope and files |
|---|---|
| MAIN | `combat.rs`, `pickups.rs` (new), `sim.rs`: four slots (seam 7), pellets, attachments, flares, frags, **Open Channel**; `room.rs`/`protocol.rs`: mic-ready and No Mic queue gate flags; `noise.rs`/`sim.rs`: locker mic dB and Hold Breath noise rule |
| Worker A | `tools/sculta/weapons/{shotgun_pump,suppressor,extmag,reddot,torch,flare,frag}`, `entities/{Characters,Avatar}.ts` |
| Worker B | `fps/Viewmodel.ts`, `audio/{Radio,MimicVoice,VoiceBank,VoiceChat,Sfx}.ts`, `fx/{Flare,Explosion}.ts` (new), `lobby/LobbyView.ts`, `ui/Hud.ts`, tinnitus/breath audio |
| P1 to P3 | P1 weapons and attachments, P2 voice near and far, P3 a full Chapter 1 |

**Freeze**
- Weapon arrays become length 4 everywhere. `STANCES[3]` is the rifle stance, since the rig is read-only.
- Attachments mount on the sockets shipped with the CS07 weapons; removing an optic returns the usable iron sights.
- Voice is spatial under 18 m, blends to radio by 45 m. Radio is band-passed with clicks and static.
- Flares and toss exist since CS08. Attachments also lie in the crypts of Gallows Hill (CS09).
- **Open Channel:** a voice reaching a living listener beyond 18 m also makes a noise at that listener, at 40% of its radius and at most once per half second. N switches your own walkie off (`ClientMsg::Radio { on }`, `PlayerSnap.radio`): then you hear nobody by radio and give nothing away. The dead are never on the radio.
- **Mic-required queue gate:** by default an active WebRTC mic stream is required to ready/queue in the lobby. Provide an explicit "No Mic" toggle per player that visibly flags them in the lobby and binds fallback breath-hold/emote controls.
- **Volatile living-voice mimicry:** keep a volatile in-RAM 10 s client PCM ring buffer of living squadmates' short (1.5-2.5 s) utterances for Echo Mimics to replay warped from behind doors; wipe it on disconnect. Nothing recorded may leave the browser or reach the server.
- **Hold-breath hiding & tinnitus:** live mic dB inside hiding lockers links to `NoiseEventBus`; a Hold Breath key lowers/suppresses that noise while held. Add 3.5 s WebAudio tinnitus after point-blank screams or blasts.
- **Dishonest minimal HUD:** keep HUD ultra-minimal (`REC ●`, timestamp, squad count, subtle mic/battery pips) while injecting rare dread gaslighting: `SQUAD: 4/4` ticking to `5/4` when The Extra is under 20 m, a frozen/reversing clock, phantom mic spikes on a dead teammate, and fake `BATT 0%`. These are display-only lies; server truth and gameplay are unchanged.

**Accept**
- A shotgun sends 8 pellets in one `Events` frame; at 2 m it severs, at 20 m it does not kill a Shrieker.
- A suppressed rifle at 30 m does not wake a Shrieker; an unsuppressed one does.
- A frag pushes props, structures, monsters, players and the cart within its limits and never through a wall.
- An offline render of radio voice has at least 20 dB less energy under 300 Hz than the direct path.
- A Shrieker 5 m from a silent bot turns on it when a teammate 40 m away shouts. With that bot's walkie off, it does not. Five constant talkers add at most 2 noises a second per listener.
- Lobby queue is blocked without a live mic unless No Mic is selected; No Mic is visibly flagged and fallback breath-hold/emote controls work.
- The living-voice ring buffer never exceeds 10 s, is wiped on disconnect, produces 1.5-2.5 s warped Echo Mimic replays from behind doors, and zero network requests carry media.
- Locker mic dB reaches `NoiseEventBus`; Hold Breath suppresses it; a silent player is passed by while loud or lit is not; point-blank scream/blast causes 3.5 s tinnitus that then recovers.
- HUD stays ultra-minimal; the Extra under 20 m triggers `5/4` display lie, dead-teammate mic spikes, frozen/reversing clock and fake `BATT 0%` only as rare dread cues with no server/state change.
- Zero open P0 or P1 tickets; Playtest gate 2 (P1-P3) passes.

### CS11 Adaptive Dread and Found-Footage Payoff
Consolidates old CS11 (found footage replay) and Amendment 3 item 10 (per-match monster memory, rare safe-rule sabotage, CRT Blame stamps).

| Owner | Scope and files |
|---|---|
| MAIN | `highlights.rs`, `blame.rs` (new): scores moments, sends the best three at match end, names the cause of every wipe; `memory.rs` (new) or `enemies.rs`/`sim.rs`: per-match counters (`loudest_player`, `locker_hides`, `flare_throws`) and capped rare safe-rule sabotage |
| Worker A | `world/LobbyCrt.ts`, `tools/sculta/world/crt`; adaptive monster tells on the CRT/visual side |
| Worker B | `replay/{Tape,Director,Export}.ts` (new); CRT playback and stamp UI/audio |

**Freeze**
- `highlight` event: `{ tick_from, tick_to, subject, reason }`. All clients play the same tape at the same time.
- **Blame stamps.** The server keeps the last 20 s of causes per player and stamps the one that began the chain onto the tape: RANG CHAPEL BELL, STEPPED IN OWN BEAR TRAP, SEALED TEAMMATE IN MINE, SCREAMED (with the measured loudness), SHOT A FRIEND, HELD THE PIPE IN A STORM, RELOADED AT A RUN. Only what it saw itself; with no clear cause it stamps ACT OF GOD. Loudness is stamped as a share of full scale, not in dB.
- `Tape` keeps the last 12 s of snapshots and events, and on a highlight copies them aside. At most 3 tapes, 20 MB.
- Replay runs a second `Interp` and its own avatars into a 512 x 288 target, only in the lobby. Voice comes from `VoiceBank`, in memory, and only if every speaker left clip audio on.
- Export uses `MediaRecorder` when the player clicks save. If it is missing, the button is hidden.
- **Adaptive per-match monster memory:** track lightweight Rust match counters (`loudest_player`, `locker_hides`, `flare_throws`) and reset them every match. Later waves stalk the loudest mic, check lockers first, and stomp lit flares.
- **Rare safe-rule sabotage:** cap safe-rule breaks at `<= 2/match` (tripping freshly fixed breakers, CCTV/Dead-Cam asymmetric sightings, etc.), and stamp exact causes onto Lobby CRT replays. Each use must be recoverable and never make a stage unwinnable.

**Accept**
- A replayed subject stays within 0.1 m of its live position at 20 sampled ticks; two browsers show the same tape within one second of each other; ten matches in a row keep JS heap growth under 10 MB; an exported file plays back above 3 s with non-black frames; no request leaves the browser carrying media.
- Each stamp is provoked once by bots and names the right player; a wipe without a cause is never pinned on anybody.
- After bots diverge on loudness, locker use and flare use, later waves demonstrably target the loudest mic, check lockers first and stomp lit flares; counters reset at match start.
- No match has more than 2 safe-rule sabotage events; each event has an exact blame stamp and leaves a recoverable route.

### CS12 Hardening, Saving, Modifiers and Pacing Gate
Consolidates old CS12 (saving, modifiers, debrief), old CS13 (playtest gauntlet 3, balance, laptops) and Amendment 3 item CS12 (scare-budget tuning, 3-map audio/balance pass, full performance lock).

| Owner | Scope and files |
|---|---|
| MAIN | `store.rs` (new), `room.rs`, `docker-compose.yml`: profiles, unlocks, awards, volume (seam 15), modifiers; `server/**` fixes, tuning in `game_design.json`, one-hour soak in `scripts/verify/` |
| Worker A | `world/LobbyProps.ts`: badges and trophies at the campfire; triangle and draw-call diet, visual tickets |
| Worker B | `lobby/{LobbyView,Modifiers,Debrief}.ts`, `ui/Profile.ts`; low/medium/high presets, remapping, subtitles, feel tickets |
| P1 to P3 | P1 both chapters, P2 survival to night 6, P3 hostile client: bad frames, spam, reconnect loops |

**Freeze**
- Add `rusqlite` (`bundled`) here. It was removed in CS02 because newer cargo warns about unused crates.
- One writer thread, WAL mode, writes only at match end. The tick loop never touches the database.
- Keyed by a hash of `auth_id`; the raw secret is never written.
- `Profile` goes only to its owner. The server masks modifiers by the host's unlocks.
- Scare-budget tuning across all three maps, 3-map audio/balance pass, and a full `REQUIRE_GPU=1` performance lock are part of this checkstone.

**Accept**
- Kill the process one second after `MatchEnd`: the stats are there after a restart. Recreate the container: still there.
- A corrupt or read-only database logs one error and the game still plays.
- A client that requests a locked modifier does not get it. Each of the four modifiers changes a measured number.
- 1000 profile writes during play leave p99 under 16 ms.
- One-hour soak, 10 rooms of 5 with monsters: RSS growth under 10 MB, p99 under 16 ms **inside a 1 CPU container**. If it fails, `MAX_ROOMS` drops to what passes.
- The low preset holds 30 fps at 1280 x 720 on an integrated GPU. 10,000 malformed messages: no panic, no other player disturbed.
- Each chapter won and lost once by people; no open P0, P1 or P2 tickets.
- Full `REQUIRE_GPU=1` lock passes: scare budgets across all maps, 3-map audio/balance pass, draw calls under 120, RSS under 256 MB, p99 under 8.0 ms, 60 fps at 1280 x 720.

### CS13 Modular In-Engine Cold Opens and Release to horror.josefyang.com
Consolidates Amendment 3 item 6 (unskippable in-engine cold opens and live-mic arrival) and old CS14 (release). **This is the final numbered checkstone.**

| Owner | Scope and files |
|---|---|
| MAIN | `story.rs`/`maps/*`: tiny opening cue state; seam 14, Compose for the shared VPS, `/health` monitoring, rollback notes, `README.md` |
| Worker A | `world/ColdOpen.ts` (new): `CatmullRomCurve3` camera splines over existing `WorldInit` chunks/rigs, 2-3 variants per map; on call for release blockers only |
| Worker B | `ui/Captions.ts`/`ui/ColdOpen.ts` (new): caption-only scripted dialogue and live-mic arrival beat; no voiceover audio; on call for release blockers only |

**Freeze**
- **Cold opens:** 2-3 system-lite `~30 s` unskippable intro variations per map inside Three.js using `CatmullRomCurve3` camera splines, existing `WorldInit` chunks and existing rigs -- zero `.mp4` bloat and no new streaming assets. They flow into a `10-15 s` live-mic squad arrival beat with caption-only scripted dialogue (no voiceover audio) so players improvise/talk over real proximity mics until the opening scare snaps into live control.
- Cold opens are client-side (tiny Rust cue), preload all needed scene resources, never toggle lights/materials in a way that recompiles shaders mid-flight, and are unskippable for participating players; a late/reconnecting client lands safely in live play.
- **Release:** `DEV_ACTIONS=0`; foreign Origin refused; per-address room limit; shared-VPS Compose; rollback and health notes. Deployment itself is done by the owner's deployment agent.

**Accept**
- Every map has 2-3 cold-open variants around 30 s, unskippable, with zero `.mp4`/new asset fetch; camera spline never clips through world; transition to live control at the opening scare loses no input; captions show scripted dialogue with no voiceover audio; live mic remains open in the 10-15 s arrival beat; reconnect/late join is safe; 60 fps and draw-call budget hold during cold opens.
- `DEV_ACTIONS=0`: J and K do nothing. A foreign Origin is refused. A per-address limit stops one client holding more than 2 rooms.
- HTTPS and WSS work from two outside networks with voice both ways.
- The container stays under 256 MB and 1 CPU for 24 h next to the other services.
- Rolling back to the previous image takes under 2 minutes and keeps the database.
- A cold load on 20 Mbit/s reaches the menu within 8 s.
- **Deployment itself is done by the owner's deployment agent.** MAIN hands over the image, the variables and the checklist.

### CS14 Night Watch: St. Jude Morgue & Panopticon Asylum (owner, 2026-12-23)
The owner added it after CS13; it is now the last numbered checkstone. The whole specification, in the owner's words, is `CS14_NIGHT_WATCH_SPEC.md`. What was decided on the way:
- **Strictly five** is read as designed and scaled for five; fewer may start, so that nobody is kept out of a match by a missing friend.
- **One height of ground** in every place, as on the other maps (2c). The glass room stands on a mound with two ramps, the basement is dug beside the wings and not under them, and monsters never walk the catwalk or the shafts: a breach takes one off the floor and lets it out in the booth 3.5 s later.
- **Navigation stays at 1 m cells**, not 2 m: a grid of 2 m does not see a door.
- Bytes for what is over in a moment, the snapshot for what lasts. Somebody who joins late sees the same place.
- The company's cameras stay in the story: `STORY_BIBLE.md` names the exception.

## 4. Pause points
Safe to stop after any checkstone. If time runs short, the smallest complete game is CS02 to CS06 plus CS13: one map, five monsters, storm, building, voice mimic. Then CS07 (Mule and Oakhaven), then CS08-CS09 (Blackwater, Gallows Hill, bosses and NPCs), then CS13 cold opens and release. Cut first: attachments, export to file, lockers, CCTV.

## 5. Continuous loop, backlog and post-CS13 ideas

**Loop rule.** After any completed checkstone has passed its gate, been written up, committed and had `decision.md`, `log.md` and `LATEST.md` updated, run one short brainstorm pass:
1. Add new game and engineering ideas to the backlog below, and reprice existing ones.
2. Pick the highest-value item that fits the next checkstone, or promote it into a new checkstone only if the owner reorders the plan.
3. Never skip a gate or break the budgets to start speculative scope.

The owner may reorder or cut at any time. Keep the backlog alive rather than treating the plan as closed. **CS14 is the final numbered checkstone in this plan** (the owner added it on 2026-12-23); anything after it lives in the backlog until the owner reorders.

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
| World detail | More biome variation, weather/seasonal reskins, extra ambient wildlife, smarter cluttered props using the CS07 `Variation.ts` scatter pass |

### Brainstorm log
One pass after every checkstone. Value and work: L, M, H. "Fits" is where it would be cheapest, not a promise: only the owner reorders checkstones. Every idea must obey the scare rules of 2c (physical, shootable, nameable cause) and Reduced flashes.

#### After CS06 (2026-12-23): it hides, it listens, it was already there
| # | Idea | Builds on | Value | Work | Fits |
|---|---|---|---|---|---|
| B1 | **Head count.** Hold a key at the fire and everybody present calls a number in their own voice. The Extra answers too, late, with a borrowed one. A tool players invent for themselves today, made official and then unreliable | The Extra, `VoiceBank` | H | M | CS10 |
| B2 | **Bark does not lie, but it does not hurry.** Fresh claw marks and bark litter lie under a perch that was used in the last two minutes. A careful player reads the ground before looking up | `Perches`, pooled bark bits | H | L | CS07 |
| B3 | **The insects know first.** Crickets stop in the direction of a stalker within 20 m, not everywhere. Players who listen can point at it; `silence` pockets keep the global version | `Sfx.beds`, `Dread.hush` | H | L | CS07 |
| B4 | **Night eyes.** Torch off for 20 s and the grade slowly opens up a little; one second of torch or muzzle flash ruins it for everyone who saw it. Darkness becomes a choice instead of a missing battery | `BodycamPass` exposure | H | M | CS08, with the crank torch |
| B5 | **Your pulse gives you away.** Above 150 BPM inside a locker or behind a trunk, monsters within 4 m hear the heart. The monitor is already on the screen, so the rule needs no text | `Sfx.pulse` (server needs its own simple copy), lockers | H | M | CS08 |
| B6 | **Buddy check.** Look at a teammate within 2 m and hold F: you wipe their lens or read their monitor out loud. Two people busy, two backs turned | lens damage, revive hold | M | L | CS10 |
| B7 | **Wet footprints.** In rain, everything that walks leaves prints for 40 s, monsters on indoor floors too. The one set that has no shoes leads to the wardrobe | storm, decal pool | H | M | CS07, Oakhaven |
| B8 | **Yoink rescue trail.** The dragged player's torch falls and stays lit, pointing the way they went; drag marks do the rest. Without it a rescue is guesswork | `grab.rs` drag, torch pool | H | L | CS07 |
| B9 | **Camera left running.** A dead player's bodycam stays on the corpse. The living can pick it up and watch its last ten seconds on the spot, once | tape of CS11, Dead Air | H | H | CS11 |
| B10 | **Dead man's knock.** A dead player may knock once a minute on any wood near their body. Useful warning, or the reason somebody opens the door | Dead Air, `knock` cue | M | L | CS08, morgue |
| B11 | **False dawn.** Once in a survival run the sky brightens two minutes early, the birds start, and stop. The clock on the camera still tells the truth | `setDay`, camera clock | H | L | CS09 |
| B12 | **Loudness you can see.** The mic pip fills towards the distance your voice carries right now, thunder and turbines included. Players learn the noise rule without a tutorial | `noise.rs`, HUD mic pip | M | L | CS10 |

| # | Engineering idea | Why | Work | Fits |
|---|---|---|---|---|
| E1 | **Picture regression sheets.** Fixed seeds and poses, compared with the last accepted sheet by mean and edge difference per tile | Two workers' poses broke unseen for a day; a sheet would have shown it | M | CS07 |
| E2 | **The gate owns the machine.** Warn when another browser or build is running, and mark frame times as contended instead of failed | Workers share one GPU with the gate | L | CS07 |
| E3 | **First-room equals later-room test** for every map: whatever `maps::build` adds must be in the first `WorldInit` too | The first camp of a room had no perches, and nothing noticed | L | Done for camp; extend with each map |
| E4 | **Listening list.** One page that plays every synthesised sound with a thumbs up or down for the owner | Sound is judged by numbers only; nobody has listened | L | CS07 |
| E5 | **Scare telemetry in the soak bot:** time between scares, share real vs quiet, per map | CS12 has to tune a budget it cannot see yet | M | CS09, before CS12 |

**Promoted straight away because they are small and serve planned work:** B8 and E2 go into CS07. B3 is the best follow-up to "where is it?" and is proposed for CS07 as well.

#### After CS07 and CS08 (2026-12-23): the light is yours, the dark is theirs
| # | Idea | Builds on | Value | Work | Fits |
|---|---|---|---|---|---|
| B13 | **It cranks too.** Now and then the sound of a torch being cranked comes from where nobody of yours is. Players have learned that sound means a friend | torch, `VoiceBank` | H | L | CS10 |
| B14 | **Wrong picture.** Once per match a screen shows the room you stand in, with one person more than there are | `Cctv`, The Extra | H | M | CS10 |
| B15 | **The locker next door.** You hide; after a while something breathes in the locker beside yours, and it is not looking for you. It is hiding | lockers, `Dread` | H | L | CS11 |
| B16 (building in CS14) | **Flares go out early.** Near the thing that hunts you a flare burns down in half the time. The light tells how close it is before you see it | `throw.rs` | M | L | CS11 |
| B17 | **Somebody at the wheel.** Leave the Mule running and come back to it standing twenty metres further, headlights on you | `vehicle.rs` | H | M | CS11 |
| B18 | **Sealed in.** Whoever is behind a collapse hears knocking in the rock answer their own | `collapse.rs`, `knock` | M | L | CS10 |

| # | Engineering idea | Why | Work | Fits |
|---|---|---|---|---|
| E6 | Enemy snapshots as deltas or arrays | They are now the largest part of each snapshot | M | CS12 |
| E7 | Hole test on every new map by default | It found 70 traps in Blackwater and 20 false ones on Gallows Hill in seconds | L | done |

#### After CS09 to CS14 (2026-12-23): who is at the desk?
| # | Idea | Builds on | Value | Work | Fits |
|---|---|---|---|---|---|
| B19 (building in CS14) | **The operator is alone.** Once a shift the desk speaker plays the operator's own voice from a minute ago, out of a wing where nobody is. They will send somebody to look | `VoiceBank`, desk speaker | H | L | next |
| B20 (building in CS14) | **Camera seventeen.** Stepping past the last camera sometimes shows one that is not in the directory: the booth, from behind | CCTV, The Extra | H | L | next |
| B21 (building in CS14) | **Sign the register.** Bodies have numbers, the register on the desk has names. Reading both out over the radio tells which bags are safe; the register is wrong once | `MorgueBodyState`, notes | H | M | next |
| B22 | **Your shift is on tape.** The replay cuts to what the cameras saw of the moment, and who was looking at another screen | replay, `Cctv` message | H | M | built |
| B23 | **Radio check.** Dispatch calls every wing by name every two minutes. Whoever does not answer is written off out loud | radio, No Mic flag | M | L | later |
| B24 (building in CS14) | **Borrowed crank.** The door crank is turned from the other side while nobody is out there | `DOOR_EVENT`, wing noise | H | L | later |

| # | Engineering idea | Why | Work | Fits |
|---|---|---|---|---|
| E8 | Floor plan printed by a test for every map | It showed a staircase in front of a door and a locker in a doorway in one look | L | next map |
| E9 | One table of byte cues shared by both sides, checked like the protocol | `CUE_LEN` is mirrored by hand | L | next cue |

#### During CS14 (2026-12-23): the desk is not on your side
| # | Idea | Builds on | Value | Work | Fits |
|---|---|---|---|---|---|
| B25 (building in CS14) | **The telephone.** It rings and is heard outside until somebody picks it up. "Day shift" tells the truth; "Night shift" does not, because that is you | noise, `radio` event | H | L | CS14 |
| B26 (building in CS14) | **Three o'clock.** Half way through the shift nine seconds of nothing, then all four halls die towards the booth at once | `HALL_CASCADE`, silence | H | L | CS14 |
| B27 | **One too many at the gate.** At dawn the count at the exit says one more than there are players. Leaving without counting takes it along into the lobby: somebody sits at the campfire and never gets ready | The Extra, lobby | H | M | built |
| B28 | **Relief.** A player who has sat at the desk for two minutes hears the next one come up the steps to take over. Nobody comes | own steps, `Dread` | H | L | built |
| B29 | **Toe tag.** A dead player's own number and name are added to the register, and a table that was empty has a bag on it | register, `Props` | H | M | built |
| B30 | **The camera was moved.** Between two looks a camera points a few degrees further than before, towards where you are going to be | CCTV | M | L | next |
| B31 | **Last call.** After the shift is won the phone rings once in the lobby. It is the day shift, asking why nobody relieved them | telephone, lobby | M | L | built |

### Post-CS13 expansion epics (backlog only; no numbered CS until the owner reorders)
| Theme | Scope |
|---|---|
| Combat feel and attachment bench | Weapon inspect, attachment UI and balance, recoil/ADS/hit-feedback tuning, melee polish |
| Onboarding, accessibility and settings | Playable tutorial, full remapping and controller support, captions, FOV/sensitivity, colorblind and reduced-motion presets |
| Replay theatre, photo mode and sharing | Highlight editor, clip export and share codes, lobby CRT tapes, photo mode |
| Progression, daily runs and challenges | Daily seeds, challenges, badges, cosmetic unlocks, friend leaderboards |
| Live ops, dedicated rooms and community | Join links, dedicated/community rooms, matchmaking, moderation, opt-in telemetry/crash reporting, admin tools |
| Expansion pack 1 | New chapter/map, new monster family or boss variant, new weapon family; build from the modular kits within the same budgets |
