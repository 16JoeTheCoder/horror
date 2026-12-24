# horror: bodycam comedic-horror co-op FPS (2 to 5 players)

**Start here: `checkstones/LATEST.md`** (progress, active checkstone, next plan). Roadmap and known seams: `checkstones/MASTER_PLAN.md`. World and tone: `STORY_BIBLE.md`.

## Commands
```bash
scripts/verify_checkstone.sh CS03     # the gate: rust, typescript, assets, live browser, VPS budget
cd server && cargo test               # or: cargo run --release (serves client/dist on :2567)
cd client && npm run build            # or: npm run dev (:5173)
node scripts/verify/admin.mjs         # the tuning page: http://localhost:2567/admin (ADMIN_KEY on a public server)
node scripts/verify/runtime.mjs dev   # live browser gate only; REQUIRE_GPU=1 refuses software, HEADED=1 shows it
```

## Invariants
- The Rust server is authoritative. Clients predict only their own movement.
- `shared/protocol.ts` mirrors `server/src/protocol.rs`, `shared/constants.ts` mirrors `constants.rs`. Tests fail on drift. Add fields on both sides in one commit.
- `client/src/fps/Prediction.ts` mirrors `step_motion` in `server/src/sim.rs` line for line.
- `shared/game_design.json` is compiled into the server through `server/src/design.rs`.
- Every number worth tuning stands in `server/src/tune.rs` and is read through `tune::`; a new one goes there, not into a `const`. Values are shared by the whole process: tests that turn them live in `tests/tuning.rs`.
- `auth_id` is a login secret: never send it to another player. Use the public player id.
- Voice and highlight clips stay in client memory. Nothing recorded reaches the server.
- Ragdoll limbs never collide with each other, stay at or below 14 m/s and 12 rad/s, freeze after 6 s.
- Monsters never use the Rapier character controller (7 ms per tick at 35). Grid flow field only.
- At most 35 enemies per room, 256 MB RSS, 16 ms p99 tick.
- `tools/rig/**` and `client/public/assets/characters/**` are read-only. Weapons v2 are owned by Worker A under `tools/sculta/weapons/**` and `client/public/assets/weapons/**`; the rig keeps its grip and arm sockets.
- Zero compiler warnings, zero console errors. A checkstone is done only when the gate exits 0.

## Ownership (enforced by `.claude/hooks/owners.sh`)
MAIN: `server`, `shared`, `scripts`, `checkstones`, `client/src/{main,App}.ts`, `client/qa`, Docker. worker-a: assets, textures, world, entities.
worker-b: net, lobby, fps, physics, audio, build, replay, ui, fx. playtester: `qa/` only.

## Rules
- "Pause at next checkstone": finish the active one, pass the gate, write it up, commit, stop.
- After opening a pull request, stop. Do not wait for or watch the merge.
