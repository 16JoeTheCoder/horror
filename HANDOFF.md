# HANDOFF: v0.1 to v0.2

## Run
```bash
cd client && npm ci && npm run build && cd ..
cargo run --release --manifest-path server/Cargo.toml   # :2567
```
Client HMR: also run `npm run dev` in `client/` (:5173).
Env: `PORT`, `STATIC_DIR`, `DATA_DIR`, `MAX_ROOMS` (10), `DEV_ACTIONS=0` (public mode: no dev keys, microphone gate, films, foreign pages refused). Client build: `VITE_WS_URL`, `VITE_ICE_SERVERS`.

## Check
`cargo test` in `server/`. In `client/`: `npm run typecheck`, `smoke`, `check:play`, `preview` (contact sheets in `qa/out/`).

## Deploy
`DEPLOYMENT.md` is the whole job as a prompt for an agent on Tencent Lighthouse: instance, build, HTTPS, proof, backup, roll back.
```bash
docker compose up -d --build && curl localhost:2567/health
```
- Listens on loopback only. Proxy `horror.josefyang.com` to `127.0.0.1:2567` over HTTPS with WebSocket upgrade; browsers block the microphone without HTTPS.
- The proxy must pass `Host` (or `X-Forwarded-Host`) and append the caller to `X-Forwarded-For`. With `DEV_ACTIONS=0`, the default of Compose, the server refuses sockets opened by foreign pages, and one address may open two rooms.
- Voice uses STUN only. Two players behind strict NATs hear each other only through a TURN server: build with `VITE_ICE_SERVERS`.
- Variables: `BIND`, `DEV_ACTIONS`, `MAX_ROOMS` (10), `RUST_LOG`, `DATA_DIR` (`data`), `OPENING` (1 or 0 overrides the films).

**Watch:** `/health` gives `rooms`, `players`, `rss_mb`, `tick_p99_ms`. Alarm above 220 MB or 16 ms. Docker marks the container unhealthy after three failed probes but does not restart it for that; it restarts only when the process ends.

**Keep:** profiles are in the volume `horror-data` (`/app/data/horror.db`, WAL). Back up with
```bash
docker run --rm -v horror_horror-data:/d -v "$PWD":/b debian:bookworm-slim tar czf /b/horror-data.tgz -C /d .
```
The file holds hashes of player ids and numbers, no names and no secrets. If it is missing or broken the game still runs and logs one line.

**Roll back:** tag the running image before every deploy, then go back to it. The database is not touched.
```bash
docker tag horror-server:0.1 horror-server:previous
```
```bash
docker tag horror-server:previous horror-server:0.1 && docker compose up -d --no-build
```

## Server (`server/src`)
- `constants`, `protocol`: mirrored in `shared/constants.ts` and `shared/protocol.ts`, checked by `tests/{constants,protocol}_sync.rs`
- `design`: typed `shared/game_design.json`, compiled in
- `metrics`: tick percentiles and RSS, served by `/health`
- `store`, `tally`: profiles in SQLite on a thread of their own, written when a match ends; tallies, awards, unlocks
- `memory`, `blame`, `highlights`: what monsters learn, whose fault it was, which moments the lobby replays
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
