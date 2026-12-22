# CHECKSTONE 01: tooling, contracts, gate, harness

**Status: DONE.** Commit: `0b7a2e6` (code), followed by the `handoff:` commit (documents). Base: v0.2 (`6e22282`).
Work now moves to a local Linux desktop with an RTX 3060. Start with "Local launch" below.

## Toolchain
node 22.24, rustc 1.97, TypeScript 7.1, Vite 8.4, three 0.170, @dimforge/rapier3d-compat 0.21, playwright 1.66, **sculta-3d 0.4.7** (client devDependency).
Cargo: axum 0.8.9, **rapier3d 0.36.1**, rusqlite 0.44.0 `bundled`, uuid 1 (`v4`), tokio, serde, tower-http 0.7, rand 0.10, tracing. rusqlite and uuid are compiled in but unused until CS12.

## Deviations from the brief, and why
1. **rapier3d stays at 0.36.1, not 0.33.0.** v0.1 is written against 0.36 (glam vectors, `PhysicsWorld`), and the client's 0.21 matches it. Downgrading would rewrite working physics.
2. **`mimic_broadcast` carries `victim_id` (public id), not `victim_auth_id`.** `auth_id` is the reconnect secret: anyone holding it can take over the slot.
3. `client/src/fx/**` was unowned; it belongs to worker-b.
4. Dev ragdoll moved from G to **J**, because G is fireman carry.

## Files
- New: `shared/{constants.ts,game_design.json}`, `server/src/{design,metrics}.rs`, `server/tests/protocol_sync.rs`, `scripts/**`, `STORY_BIBLE.md`, `CLAUDE.md`, `.claude/**`, `checkstones/**`.
- `client/src/main.ts` is now a 4-line entry; the game moved to `client/src/App.ts`. `protocol.ts` and `protocol.rs` were rewritten.

## Frozen contracts
- `shared/protocol.ts` mirrors `protocol.rs`. `protocol_sync` parses **both sources** and compares every struct field, message variant and string enum. Unbuilt systems already send neutral values, so the wire shape is final.
- Null rule: `structures`, `breakables`, `pickups`, `used` are full lists when present, `null` when unchanged, resent every second.
- `WorldInit` is sent on join, on match start and on return to the lobby, and fully replaces the world. Read `map_size` and `grid_res` from it, never the constants. `heightAt(world, x, z)` takes the world, not a height array.
- Server: `design::DESIGN` (typed, unknown keys fail tests), `protocol::{Mode, MapId, EnemyKind, EnemyState, BuildKind, BreakableKind, InteractKind, PickupKind, ClipReason}`, `metrics::{TICKS, rss_mb}`, `Room::{mode, modifiers, unlocked}`.
- `ClientMsg::{Build, Demolish, ClipCaptured}` parse and are ignored until CS06 and CS12. The input fields `carry`, `horn` and `throw_kind` are sent and not used yet.

## Gate: `scripts/verify_checkstone.sh CSXX`
Rust (zero warnings, tests, release build), TypeScript, assets (strict re-evaluation, stale GLB check, preview PNG), live browser, budget. Logs in `qa/logs/csXX/`, screenshots in `qa/csXX_*.png`, metrics in `qa/csXX_budget.json`. **Every checkstone must add checks for its own features to `scripts/verify/runtime.mjs` and drive its new load in `bot.mjs`.**

| Metric | CS01 | Limit |
|---|---|---|
| Rust tests | 41 of 41 | all |
| Live browser checks | 26 of 26, 0 console errors | all |
| RSS, 4 rooms, 20 players | 12.6 MB | 256 MB |
| Tick p50 / p99 / max | 0.75 / 1.5 / 5.9 ms | p99 16 ms |
| Snapshot rate, traffic | 30.0 Hz, 126 KB/s per player | |

**Docker:** built and run in the cloud from a copy of the repo, with base images from a Docker Hub mirror and the sandbox's certificate added. 137 MB image; under `--memory 256m --cpus 1` it served `/health` (4.7 MB RSS idle), the page and a passing healthcheck.

**GPU:** the browser tries ANGLE on Vulkan, then EGL, then GL, and keeps the first whose renderer is real hardware. `REQUIRE_GPU=1` is automatic when `nvidia-smi` finds a card; it then refuses SwiftShader and asserts 60 fps at full resolution. Proven here: the software fallback passes, and `REQUIRE_GPU=1` fails with the three renderers it was offered. **Not proven: the hardware path. No GPU was available.**

## Local launch (Linux, RTX 3060)
Needs the NVIDIA driver, Node 22.12 or newer, rustup (1.97 or newer), a C compiler (SQLite is compiled in), `jq` (the hooks use it) and `vulkan-tools`.
```bash
git clone https://github.com/16JoeTheCoder/horror.git && cd horror && git checkout claude/brave-faraday-eobhni
(cd client && npm ci && npx playwright install --with-deps chromium)
nvidia-smi && vulkaninfo --summary | grep deviceName
scripts/verify_checkstone.sh CS01
(cd client && node qa/play.mjs && node qa/smoke.mjs)
```
1. The gate header must read `REQUIRE_GPU=1` and the runtime log must name the RTX 3060. If Vulkan is refused, `HEADED=1` also opens a visible window.
2. `play.mjs` and `smoke.mjs` time real key presses and need about 60 fps. In the cloud `play.mjs` failed on distances at under 5 fps; `smoke.mjs` was not run. **Run both once before CS02**, so later failures are known to be new.
3. To play: `cd server && cargo run --release`, then open `http://localhost:2567`.

## Harness
Verified in fresh CLI sessions: the deny rule on `tools/rig/**` and `assets/characters/**`, the path guard, both model pins. `handoff-check.sh` (typecheck on SubagentStop) was only fed input by hand. The path guard covers file tools, not shell redirects. `LATEST.md` is printed after compaction and on resume.

## Known edges
All 16 audited seams, with files and the checkstone that fixes each, are in `MASTER_PLAN.md` section 1. The ones that surprise people first:
- A match never ends, and death costs only 4 seconds.
- A steady scream goes silent to monsters after one second.
- All modes still play on the v0.1 camp map. There are no monsters.
- Voice between two real networks is untested (STUN only, no TURN).

## Next: CS02, bodycam, PBR textures, ragdolls, match loop
Acceptance criteria: `MASTER_PLAN.md`, CS02.
**MAIN (server first, then wiring).** `end_match` (send `MatchEnd`, reset, lobby `WorldInit`) and one `Events` frame per tick in place of single `GameEvent` frames. `PlayerState` gains `fear`, `lens`, `carried_by`, `scrap`. New `server/src/fear.rs`: target fear from `DESIGN.fear`, rise and fall with `FEAR_RISE_PER_SEC` and `FEAR_FALL_PER_SEC`; hits at or above `LENS_CRACK_DMG` raise `lens` and push `LensCrack`; `lens` heals above half health; mag-check lasts `MAG_CHECK_SEC` and blocks fire. Then wire both workers' modules into `App.ts` and extend the gate: fear above 0 after damage, lens crack visible, bodycam toggle, 1280x720 screenshots.
**worker-a** writes `client/src/textures/`:
`pbr(kind: 'timber'|'corrugate'|'rock'|'concrete'|'caution'|'blood'|'metal'|'bark'|'ground'|'canvas', opts?: { repeat?: [number, number]; tint?: number }): THREE.MeshStandardMaterial` with cached 256 px albedo, normal and roughness canvases, seeded, tiling, `disposeTextures()`. Triplanar, because sculta GLBs carry no UVs. Then applies them to `Forest.ts` (terrain, trunks, rocks, tents, props), stops `build()` disposing shared materials, and tunes night light to the bible.
**worker-b** writes `client/src/fps/BodycamPass.ts`:
`new BodycamPass(renderer)`, `enabled`, `setSize(w, h)`, `render(draw: () => void, s: { fear: number; lens: number; flash: number; seconds: number; cam: number; hurt: number }, dt)`: one full-screen pass with barrel curve, grain, bloom, cracks and blood drops. It must do ACES and sRGB itself and use a HalfFloat target with `samples: 4`, because three.js skips tone mapping and MSAA off the canvas. Free aim is cosmetic: `input.yaw/pitch` stays the muzzle and the camera lags. Then free-aim deadzone, spring sway, fear quiver, `V` mag-check pose in `FpsController` and `Viewmodel`, heartbeat and breath in `Sfx`, knockable hats and floppier limbs in `RagdollSystem`, corpse-cam and head-cam spectate in `client/src/fps/Spectate.ts`.
Dispatch both workers in parallel with the whitelist sentence in their agent files.
