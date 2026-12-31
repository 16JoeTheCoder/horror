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

<!-- gdq:begin -->
## Heavy jobs: use gdq

- Every heavy job in every project goes through the machine-wide `gdq` queue: `gdq --path <project> <godot args>` for Godot, `gdq exec gpu|cpu -- <command>` for Blender, ffmpeg, Chromium/Playwright and Node/Python/Rust builds and tests. Never launch `godot`, `blender`, `ffmpeg` or Chromium/Playwright directly from a script.
- Wrappers export `GDQ_PROJECT`; set `GDQ_CLASS` (`gpu-light` | `gpu-heavy` | `webgl` | `cpu`) and `GDQ_PAUSABLE=1` only for frame-stepped batch stills. Set `GDQ_TEAM` and `GDQ_ROLE=lead|worker|batch` when known.
- Start independent jobs together and let gdq admit by real room: the 95 % GPU target is handled by the daemon, with no fixed job/worker caps and no project slot locks or private lock files. Imports are serialised per project.
- `--pausable` only for frame-stepped batch stills (never reels, Chromium/Playwright, Cycles/OptiX, imports, tests or timing runs).
- `VIP=1` only for a timing run that must be alone. Cache and warm workers stay off unless enabled for this project. Interactive runs (`npm run game`, `sandbox`, editors) stay direct; `gdq status` shows the queue.

### Engine rules
- Godot 4.8: renders, captures and reels use `gdq --path <project> ...` (GPU, `GDQ_CLASS=gpu-light`); headless tests and `--headless --import` use `GDQ_CLASS=cpu`; imports are serialised per project.
- Three.js/WebGL: Playwright/Chromium runs go through the project's `gdq-render.mjs` (`GDQ_CLASS=webgl`, non-pausable) with `--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist`; abort on SwiftShader/llvmpipe via `WEBGL_debug_renderer_info`.
- Blender: scene/GLB assembly uses `gdq exec cpu -- blender -b ...`; Cycles/OptiX renders use `gdq exec gpu --class gpu-heavy --vram-estimate-mb <N> -- blender -b ...` (declared VRAM, never frozen or pausable).
- CPU: Node/Python/Rust builds, tests and asset scripts go through `gdq exec cpu -- <cmd>` (`GDQ_CLASS=cpu`).
<!-- gdq:end -->
