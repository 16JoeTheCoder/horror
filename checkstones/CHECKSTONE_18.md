# CS18: Slow, quiet, clear

Plan: `CS18_PLAN.md`. Owner brief (2026-12-30): no suspense, players did not know what to do, guns were overpowered. Slow everything down, make running slow and very loud, weaken the guns, make the player helpless, keep the whole map, make every mission very easy to understand, and rework what it takes to win around a clear way out.

## What is in

- **A slow, loud night.** Walk 2.5 m/s (was 3.6), run 3.9 (was 5.75), crouch 1.45, ADS ×0.55, roll 4.6 × 0.5 s with a 1.6 s cooldown and heard 12 m. Running drains breath in under four seconds (26/s), returns slowly (2.4 s delay, 8/s), and is heard 42 m; panting 14 m; walking 3 m. The gait follows.
- **Weak, scarce, loud guns.** Rifle 62 → 22 damage, 8 / 16 rounds, 1.05 s between shots, 70 m report; pistol 11 → 7, 6 / 12 rounds, 0.34 s, 28 m; pipe 18 → 14, 10 m; shotgun 6 × 8 pellets, 2 / 4 shells, 80 m. Reload 2.2 s. Head multipliers lowered (Shrieker 2.2→1.7, Lurker 2.5→1.6, Mimic 2.0→1.5, Crawler 2.0→1.5, Brute 1.6→1.3) so no ordinary host dies to one headshot. Suppressor ×0.2 noise, ×0.85 damage. Jam windows scale with the slower pistol; jam noise 16 m.
- **Helpless monsters.** Every chaser is faster than a run and far faster than a walk: Shrieker 4.6, Mimic 4.0, Crawler 4.6, Brute 2.9, Matriarch 3.2, Abomination 3.4, Lurker 3.7. Sight lowered (Shrieker 15, Mimic 14, Crawler 11, Brute 16, bosses 34; Lurker 20 so it can still peek from the trunks). Sightings are torch- and crouch-sensitive as before. Strikes hit harder (22→28 … 38→44; bosses 40/44→42/46), slower wind-ups. Director budgets 3/9/26 → 2/6/14; survival budgets 14+13/night → 10+9/night.
- **Missions are short and marked.**
  - Oakhaven (`story1`) is 4 stages: `arrive` (read the ranger's log) → `cores` (both fuse cores to the pump house) → `pumps` (stay inside 45 s) → `escape` (water drains, everyone reaches the boat landing). Radio, sluice wheel, bell, village and side rooms remain optional lore/tools. The Matriarch wakes near the landing as weather to run from, never a health bar.
  - Blackwater (`story2`) is 6 stages: `town` (keycard) → `crest` (cross the dam; gatehouse opens by itself) → `breaker` → `mine` (fuel core to the lift) → `lift` (all inside, 35 s) → `escape` (blast door open, Abomination optional, everyone reaches the way out).
  - A core seated early can no longer softlock the pump stage: progress is derived from seated sockets. The lift prompt names how many are still outside. The pump hold ignores bodies in lockers or on backs.
  - Gallows Hill ends with `MatchEnd { won: true }` at dawn after night 6; the HUD says `SURVIVE 6 NIGHTS`.
- **No more guessing where to go.** The objective never fades out: it rests at the top with a rotating arrow, metres to the nearest beacon, the progress count/timer, and the `M map` key. It is not consumed by the opening film (it appears large the moment control is granted). Beacons are taller and brighter and `beacons.rs` marks every stage (escape points at the landing/exit, not a gatehouse). Dispatch auto-briefs both chapters with the same words as the HUD; the lobby tooltip says the goal.
- **Audio follows the new stages.** Pump music lasts 45 s and stays on through `escape`; boss pre-omen recognises `escape` on both maps and the water drain delay on Oakhaven.

## Found and fixed on the way

- Main still had the optimization pass unmerged; merged `feat/opt-audit` into `main` and pushed.
- Objective was invisible after 4 s (`.goal.rest { opacity: 0 }`) and its 4 s banner was eaten by the 42 s opening film.
- Locked interactables were silently dead; stage changes now open gates automatically and the radio/sluice/log/blast are optional.
- `story2` shutter table opened gates by raw stage index; updated for the 6-stage chain.
- Survival had a `won()` predicate but no victory end: a squad that lived six nights had to wipe to see it.
- The storm check read `snap.pickups`, which the packed snapshots omit when unchanged; the browser now checks the drawn ammo can.

## Tests

- Rust: `cargo test` green (all binaries including the new `the_boss_never_gates_the_way_out`, `a_core_seated_early_cannot_softlock_the_pumps`, survival win at dawn, and updated movement/weapon/noise assertions). `cargo check --all-targets` zero warnings.
- TypeScript: `npx tsc --noEmit` clean.
- Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS18` — result recorded in the commit/LATEST.

## Not done

- Deploying to horror.josefyang.com is still the owner's deployment agent's job (`DEPLOYMENT.md`); `main` is pushed with the build.
- No player playtest yet; the numbers are a deliberate first pass and all key ones are on `/admin` (`player.speed`, `player.stamina`, `noise.*`, per-gun and per-monster cards, pacing).
- Sector-9, Night Watch and Lockdown keep their own tuning; the global movement constants affect all modes, and their tests pass on the new baseline.
