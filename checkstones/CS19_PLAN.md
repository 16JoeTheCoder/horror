# CS19: One Showcase — The Forest Keeps a Tape

**Owner brief (2026-12-31):** One combined super pass. Audit and optimize CS18. Build the best horror game we can on **one map — Chapter 1, Oakhaven** — at an AAA-feel quality bar. Solo mode with ambiguity between good survivors and Mimics. Maximum fog with lingering silhouettes. Keep ragdolls. Identity: **comedic-scary bodycam horror**. A military overwatch drone is the map: it highlights objectives and squad positions, drag/click zooms, never tags monsters. High-quality ground, grass, moon and practical light. Not a gun-forward posture. Monsters are grotesque, nightmare silhouettes whose behavior is the focus. Add more monster types later; make the host pipeline ready and ship one new host now. Log all other mode ideas in `BACKLOG.md`, do not build them.

**Technical lead:** Opus 5.6 owns architecture decisions, audit, integration judgment and final review. DeepSeek V4.1 Flash 1214 High workers implement assigned lanes and self-verify. Do not spend Opus on routine coding, screenshot loops or broad test fixing.

## 1. Non-negotiables (from CLAUDE.md / STORY_BIBLE.md)

- Server authoritative. Clients predict only their movement. `shared/protocol.ts` ↔ `server/src/protocol.rs`, `shared/constants.ts` ↔ `server/src/constants.rs`, `Prediction.ts` ↔ `step_motion`: drift tests stay green.
- `shared/game_design.json` is compiled into the server; every tuned number lives in `server/src/tune.rs` and is read through `tune::`.
- `auth_id` is a login secret; voice and highlight clips stay in client memory. Nothing recorded reaches the server.
- Ragdoll limbs never collide with each other, stay ≤14 m/s and ≤12 rad/s, freeze after 6 s. Keep ragdolls, improve weight and readability.
- Monsters never use the Rapier character controller; grid flow field only.
- Budgets: ≤35 enemies/room, ≤256 MB RSS, ≤16 ms p99 tick, client ≤120 draw calls and ≤600k triangles with five players and 35 monsters, 60 fps (target 60 fps at 1080p on RTX 3060; never below the existing 720p gate), no mid-match shader recompiles, zero warnings, zero console errors.
- `tools/rig/**` and `client/public/assets/characters/**` are read-only. Do not overwrite the master rig. New human/monster assets are edited and rigged into the existing rig/socket conventions.
- Fire/ownership rules from `.claude/hooks/owners.sh`: coordinate file ownership through the lead. Do not race edits in the same file.
- No 2D PNG jumpscares. Reduced flashes stays compatible. Threat is sincere; comedy comes from people, physics and bad equipment.

## 2. Identity (locked)

**"The forest keeps a tape."** A co-op bodycam comedy-horror where the woods record every gunshot, scream and stupid joke — then play them back through monsters and people wearing faces.

- Your bodycam records the woods; the woods record you.
- Guns are loud, weak, scarce, slow and slung by default. You shoot to redirect a predator, test a Mimic, break a grip or spring a trap — not to clear the map. Empty hands/torch/tools are the default posture.
- Win = not getting caught. Every living guest reaches the marked way out; bosses are weather, not health bars.
- Hosts differ in what loudness means. Shrieker comes, Lurker retreats, Mimic answers later in a voice from the tape.
- Trap screams are automatic and recorded in client memory; they draw monsters and return later through Echo/Mimic.
- Solo meets people on the map: some real, some Mimics. Test them with behavior and risk (a gunshot can expose a Mimic and call monsters).
- Tone: the threat is sincere; people are funny. Banter, deadpan, bad decisions, ragdolls; then silence.

## 3. Scope

### Must ship in CS19

1. **CS18 audit baseline** — Opus audits the uncommitted CS18 diff and current tree; blockers fixed before feature work lands. Commit a green baseline.
2. **Optimization and rendering foundation** — profile and fix current bottlenecks; establish material/shader/style kit for Chapter 1; hold budgets with headroom for new monsters and drone feed.
3. **Chapter 1 (Oakhaven) showcase rebuild** — keep mission/layout identity and the 4-stage flow (`arrive`, `cores`, `pumps`, `escape`); lift the look to AAA feel: coherent analog folk-horror art direction, real ground and grass quality, moon sky, moonlight, practical lights (campfire, lanterns, hand torch, floodlights, flares), fog/silhouette staging, weather, authored set pieces, strong audio mix. Use AssetHub/online assets where they raise the bar; licence/credit manifest required.
4. **Drone overwatch map** — one shared military-style drone follows the squad. Opens its POV as the map. Clean HUD (compass, altitude, battery/frame lines). Highlights/glows objectives (amber) and squad (blue). Monsters are never tagged, outlined or highlighted; they are only what the lens sees: a wrong-shaped tree, a slight movement, a silhouette between trunks. Drag box to optical zoom, click/drag to pan, marker click to snap. Feed degrades/tears near hosts, in storms and when swatted; watching the drone leaves your body exposed. Budgeted rendering path.
5. **Solo mode for every existing mode** — explicit lobby Solo, no ready/mic gate, existing solo scaling/injector/revive rules; 0–2 optional companion bots added by host.
6. **Human-like companion bots** — server-side teammates in real player slots issuing sanitized `InputFrame`s; same fog, darkness, LOS, torch/crouch, hearing and memory decay as a player; reaction latency, uncertainty, mistakes, fear, panic; can be fooled by Mimic/Extra/dead voices; no wallhack, no hidden objective knowledge beyond ordinary visible markers; perform co-op actions (follow, wait, doors, cores, switches, revive/carry, lift, escape); sparse human callouts, never GPS coordinates or constant chatter.
7. **Real vs Mimic solo encounters** — 1–3 authored/wandering survivors per Chapter 1 run; some real helpers, some Mimics; behavioral tells and risky tests; bot voices/screams can be captured and replayed per existing client-memory rule.
8. **Tape/Echo behavior layer** — automatic bear-trap scream (health cost, noise event, client-side capture); gun-host specific reactions; Mimic/Echo replay of screams/voices/gunshots; solo NPC mimicry; no raw player audio sent to server.
9. **One new grotesque nightmare host** — behavior-first, silhouette-first, practical-effects body horror; data-driven enough to add more hosts cheaply; appears on Chapter 1; never required to be killed to win. Rest of new host ideas stay in backlog.
10. **Tests, gate, commit** — targeted tests for every new rule, red-first where practical; full `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS19` must exit 0; write `CHECKSTONE_19.md`, update `LATEST.md`, commit and push.

### Should / stretch
- Second new host if the first is cheap and gate is green.
- Adaptive tape memory (squad voices/shot patterns returning) beyond the must-have replay.
- More authored survivor set pieces.

### Explicitly out of scope (log in `BACKLOG.md`)
- Building new game modes, rebuilding Blackwater/Gallows Hill/Sector-9/Night Watch/Lockdown content. They must keep working and passing tests; no content polish budget.
- Deploying to `horror.josefyang.com` (owner's deployment agent, `DEPLOYMENT.md`).

## 4. Open architectural decisions — Opus 5.6 decides

The owner explicitly leaves these open to Opus. Choose the best design for quality, performance and maintainability; write decisions in `checkstones/CS19_ARCH.md` before workers edit dependent files.

1. **Drone/map architecture:** how to render a top-down/overhead POV without doubling scene cost or disturbing the main bodycam pass (render on demand, cached target, interval refresh, reduced-res, camera swap, snapshot/diorama, fog/occlusion and highlight layers); input model for drag-zoom/pan; how it stays a map while monsters remain unlit and untagged; how feed failure/swat is synced.
2. **Unified human-senses perception model:** shared fog/LOS/hearing/memory/uncertainty model for companion bots and real/mimic survivors; server-side authority; bot slot vs AI-agent representation; pathing/objective knowledge limits; how Mimics/Extra/dead voices can fool them; budget and determinism; wire impact.
3. **Tape/replay architecture:** what the tape stores, where (client memory vs server events), event vs clip replay, bot voice synthesis/capture, trap scream capture, gunshot replay/phantom shots, synchronization, privacy constraints, how it drives behavior instead of becoming a gimmick.
4. **Host behavior + gun reaction framework:** data-driven vs code, per-host noise/gun response, fog-edge stalk/feint, new-host integration without touching every match type, silhouette/anim/rig pipeline, how to make the new host genuinely grotesque and readable.
5. **Rendering/material/asset pipeline:** Chapter 1 ground splat layering, GPU-instanced grass and wind, wetness and puddle reflection without extra passes, moon sky/HDRI, fixed light pool/shadow strategy, bodycam post/FX, KTX2/compressed textures, LOD/culling, collision generation for props, Sculta/master-rig vs external GLB conversion and licence manifest, how to hit AAA feel while holding draw-call, triangle, shader-count and memory budgets. Also whether to prioritize procedural material upgrades vs imported assets.
6. **Chapter 1 rebuild strategy:** preserve layout/mission while replacing cheap look; what to keep vs rebuild; authored lighting/fog beats and set pieces; how to add new host and survivor encounters without breaking the 4-stage flow; audio direction.
7. **Solo/team flow and lobby:** solo entry for every mode, companion bot add/remove/save, ready/mic rules, how the host UI explains it.
8. **Performance method:** profiling/targets/tooling for client + server; what to measure before/after; how to prevent headless/browser gate flake; priority of server vs client optimization.
9. **Tone and scare direction:** how to make it genuinely frightening while comedic; silence/tell/stalk/chase rhythm; where comedy lives; scare tokens/physical scares; how the drone and tape support fear rather than remove it.

## 5. Acceptance

- `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS19` exits 0 (zero warnings, zero console errors, budgets held). `cargo test` and `tsc` green.
- Existing modes/maps unaffected functionally; old tests pass.
- Solo launches every existing mode without a second player or mic gate; Chapter 1 solo is completable with 0, 1 and 2 companion bots, and bots never use information unavailable to a human player under the same fog/LOS/hearing conditions.
- A real survivor and a Mimic can both be encountered on Chapter 1; a gunshot reveals a tell; a Mimic can fool a companion bot.
- Automatic trap scream draws a host, is captured client-side, and is replayed later in a verifiable test; no raw player audio reaches server.
- Drone opens, highlights objectives/squad only, zooms via drag box, shows no monster tag, degrades near host, and stays within frame budget.
- Chapter 1 art/audio pass is visibly and audibly coherent; screenshots/recording inspected; all external assets have licence/attribution entries.
- At least one new grotesque host appears, is silhouette-readable, behavior-driven and optional; host framework ready for more.
- Ragdoll invariants/tests green. New host/monster count stays under budget.
- `CS19_ARCH.md`, `CHECKSTONE_19.md`, `LATEST.md`, `BACKLOG.md`, `ASSET_LICENSES.md` updated; commit and push.

## 6. Team workflow

1. Opus 5.6: CS18 audit + architecture decisions (`CS19_ARCH.md`) + baseline verdict. May make small blocker fixes or route them to workers.
2. Workers (DeepSeek V4.1 Flash 1214 High, two lanes, disjoint files at any moment): build, self-verify with targeted tests/builds/screenshots, report evidence and blockers. They do not run broad gates concurrently with each other.
3. Owner/lead integrates, runs the full gate with Opus available for architectural escalation, commits.
4. Opus 5.6: final diff review and sign-off against the bar. DeepSeek workers fix; Opus reviews again.
