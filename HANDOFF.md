# HANDOFF: v0.1 to v0.2

## Run
```bash
cd client && npm ci && npm run build && cd ..
cargo run --release --manifest-path server/Cargo.toml   # :2567
```
Client HMR: also run `npm run dev` in `client/` (:5173).
Env: `PORT`, `STATIC_DIR`, `MAX_ROOMS` (10), `DEV_ACTIONS=0` (disables K/J). Client build: `VITE_WS_URL`, `VITE_ICE_SERVERS`.

## Check
`cargo test` in `server/`. In `client/`: `npm run typecheck`, `smoke`, `check:play`, `preview` (contact sheets in `qa/out/`).

## Deploy
```bash
docker compose up -d --build && curl localhost:2567/health
```
Listens on loopback. Proxy `horror.josefyang.com` to `127.0.0.1:2567` over HTTPS with WebSocket upgrade; browsers block the mic without HTTPS. Voice uses STUN only: add TURN via `VITE_ICE_SERVERS` for strict NATs.

## Server (`server/src`)
- `constants`, `protocol`: mirrored in `shared/constants.ts` and `shared/protocol.ts`, checked by `tests/{constants,protocol}_sync.rs`
- `design`: typed `shared/game_design.json`, compiled in
- `metrics`: tick percentiles and RSS, served by `/health`
- `auth`: `AuthAdapter::verify`; return the Google JWT `sub` as `auth_id`
- `world`: seeded terrain and colliders
- `sim`: `Sim`, `step_motion`. Mirror every change in `client/src/fps/Prediction.ts`
- `combat`: weapons, projectiles, `damage`, revive
- `room`: lobby, reconnect, 30 Hz task
- `net`: `/ws`, `/health`, static files

## v0.2 hooks
- `EnemySystem::tick(&mut Sim, dt)` in `enemies.rs` runs every playing tick, after physics.
- `sim.noise` (`NoiseEventBus`): `recent()`, `loudest_at(pos)`. Rifle 45 m, pistol 8, pipe 6, voice over 40 up to 30.
- Hurt players with `combat::damage(sim, i, 0, ..)`; `by = 0` skips the friendly-fire scale.
- Add `enemies[]` to `Snapshot` and interpolate like `net/Interp.ts`.
