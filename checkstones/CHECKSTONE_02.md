# CHECKSTONE 02: bodycam, materials, ragdolls, match loop

**Status: DONE.** Branch `feat/cs02-run`. First checkstone run on real hardware (RTX 3060, driver 595, Chromium on ANGLE Vulkan).

## CS01, verified on hardware first
`play.mjs`, `smoke.mjs` and every stage of the gate pass on the RTX 3060. Three things had to be fixed:
1. **Resolution scaler** (`App.ts adapt`): one stuttering second cost at least 8 s of blur. It now needs two slow seconds in a row. The gate check was not loosened.
2. **`rusqlite` and `uuid` removed.** cargo 1.100 warns about unused crates and warnings fail the gate. CS12 adds `rusqlite` back.
3. **`play.mjs` runs in a pinned world** (`ROOM_SEED=7`, read by the server, set through `boot({ seed })`). A random crate beside the spawn shortened the rolls it measures. The gate still uses random worlds.

Not installed: `vulkan-tools` and Playwright's `--with-deps`, which need sudo. Neither was needed.

## What was built
| Owner | Files |
|---|---|
| MAIN | `server/src/fear.rs` (new), `sim.rs`, `combat.rs`, `room.rs`, `protocol.rs`, `App.ts`, `scripts/verify/{runtime,bot}.mjs` |
| Worker A | `client/src/textures/{pbr,triplanar,generate}.ts` (new), `world/Forest.ts` |
| Worker B | `fps/{BodycamPass,Spectate}.ts` (new), `fps/{FpsController,Input,Viewmodel}.ts`, `physics/RagdollSystem.ts`, `audio/Sfx.ts`, `ui/{Hud,Labels}.ts`, `ui/styles.css` |

MAIN also made two one-line edits in Worker B's folders: `Net.ts` unpacks `Events`, and `Blood.dispose` frees its GPU buffers.

## Contracts added or changed
- **Wire:** `Events { list: GameEvent[] }`, at most one per tick and never empty, replaces `GameEvent` frames. `DevKind` gains `hit` (U) and `end` (L).
- `WorldInit` is now really sent on match start and on return to the lobby. Order at the end: `MatchEnd`, `WorldInit`, `Snapshot`.
- `Room::end_match(won)` is the only way out of a match. `Sim::reset()` rebuilds the world and keeps people. `MatchEnd.awards` is empty and `totals` hold zeros until CS12.
- `match.elapsed` is live. The other `MatchSnap` fields are still neutral.
- `fear::step` runs at the end of `Sim::step`; `fear::on_damage` is called from `combat::damage`. New design keys `fear.hurt_add` and `fear.hurt_sec`.
- Mag-check: one press of V is 1.2 s, blocks the trigger, ends early on a roll, a weapon change or going down. The pipe has none.
- `pbr(kind, opts)` materials are shared: **never clone or dispose one**, clones lose the triplanar shader. Skinned meshes are not supported.
- **Fog and sky:** `forest.setPostGraded(on)` must follow `pass.enabled`, or the night turns black. `BodycamPass.backdrop` solves the same problem for the sky only and stays unset; using both corrects the sky twice.
- `BodycamPass.render(draw, state, 0)` repeats the same frame exactly. The gate uses it through `__game.still(overrides)`.
- Muzzle direction is `fps.aimDir`, not the camera direction. DOM overlays go through `pass.warp()`.

## Gate
`scripts/verify_checkstone.sh CS02` exits 0 with `REQUIRE_GPU=1`. `play.mjs` 26 of 26, `smoke.mjs` all.

| Metric | CS01 (cloud) | CS02 (RTX 3060 desktop) | Limit |
|---|---|---|---|
| Rust tests | 41 | 46 of 46 | all |
| Live browser checks | 26 | 44 of 44, 0 console errors | all |
| Frame rate, 1280x720, full resolution | not measured | 60 fps, p95 16.8 ms | 55 fps, p95 25 ms |
| RSS, 4 rooms, 20 players | 12.6 MB | 13.5 MB | 256 MB |
| Tick p50 / p99 / max | 0.75 / 1.5 / 5.9 ms | 1.9 / 3.6 to 7.4 / 10.4 ms, two runs | p99 16 ms |
| Traffic per player | 126 KB/s | 126 KB/s | |

The frame-rate check failed in 1 of 2 runs of the first finished build: it sat after the picture comparison, whose read-backs stall the page and make the scaler drop. It now runs right after ordinary play, with the same limits, and passed 4 of 4. **Keep it ahead of anything that reads pixels.** It therefore measures an undamaged lens.

The slower p50 is the machine, not CS02: unchanged CS01 code measured 1.9 / 3.75 / 5.3 ms here. The p99 moved between two runs of nearly the same build (3.6, then 7.4 ms), cause not looked into. **Watch it in CS03**, whose limit is 8 ms.
GPU memory over eight matches in one room: 181 geometries and 23 textures, flat.

**Red first.** Run once against builds with the feature broken, and failed as they should: the five new Rust tests, and nine browser checks (free aim, sway, mag-check, lens picture, P toggle, fear falling, ragdoll limits, ragdoll freeze, return to the lobby).
**Not proven red in the browser:** "unhurt: clean lens", "a 25 damage hit cracks the lens and scares", "a second match starts", "the player can move in it", and the extra blank-frame checks. The Rust tests cover the same server rules.

## Seen in the screenshots
- `cs02_play`: campfire clearing, dirt, bark and crates clearly textured, teammate readable, clock running.
- `cs02_lens`: cracks from one 25 damage hit, blood drops at the edges, the aim point still clear.
- `cs02_lobby_again`: back at the fire after a match, both faces readable.
- Worker A's torch shots: bark, rock, moss and dirt are told apart in the cone.

## Known gaps
- **No rule ends a match yet**, only the dev key L. Winning and losing arrive with CS04 and CS06, and depend on the owner's death rule.
- 20 ragdolls at once cost about 3 ms per physics step (worst 19 ms) and drop the resolution. A squad has 5. **CS03 adds up to 35 monsters: cap the ragdolls that are alive at once.**
- Characters, arms and weapons are still flat colours. Pine undersides go near-black from below. Skin is pale in close torchlight.
- Nobody has listened to the heartbeat, breath and glass sounds; only their levels were measured.
- A corpse wedged against a rock filled the view once. A wall check was added but that spot was not tested again. The pistol mag-check pose was not looked at.
- Chad's rig has no hat to knock off.
- The named agent types load only when Claude starts inside the repo. This run used general agents with the same rules in the brief, so the path guard did not cover them. Their changed paths were checked by hand.

## Next: CS03, monsters, the Echo Mimic, The Extra
Freeze and acceptance: `MASTER_PLAN.md`, CS03.
**MAIN (first, then commit).** `nav.rs`: 1 m grid from the static colliders, one flow field per living player at 2 Hz. `enemies.rs`: circles on the grid at `height_at`, senses from `noise.rs`, attacks through `combat::damage(by = 0)`, limb health, one kinematic capsule each for bullets, at most `MAX_ENEMIES`. `EnemySnap` list becomes nullable and is sent on even ticks. Seam 2 (a steady scream must stay audible) and seam 11 (skip disconnected players). The Extra: 10 Hz path history per player, replayed 60 s late. Fear gains `enemy_near`, `los_bonus` and `scare`. Dev spawn action for the gate.
**worker-a.** `tools/sculta/monsters/{shrieker,lurker,mimic,crawler,brute}` and their GLBs, using the rig's joint names. `entities/Monsters.ts`: `MonsterView.sync(poses, dt)` with one `InstancedMesh` per (kind, part), and `detach(id): Object3D`. `entities/MonsterAnim.ts`: procedural poses from `state`, `state_t` and speed. The Extra is drawn as an `Avatar` with no label and no torch. Deliver the black-silhouette sheet at 40 m.
**worker-b.** `audio/VoiceBank.ts`: `pick(playerId, seed): AudioBuffer | null`, last 40 s of speech per teammate, cut on silence, memory only. `audio/MimicVoice.ts`: `play(buffer, node, { pitch, static })`, with a synthetic whisper when the bank is empty. `net/Interp.ts` interpolates monsters at 15 Hz. `RagdollSystem` accepts a monster from `detach()` and caps live ragdolls. `ui/Hud.ts` hit marks.
