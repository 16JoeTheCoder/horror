# CS18: Slow, quiet, clear — the forest as a horror showcase

Owner brief (2026-12-30): the game had no suspense. Players did not know what to do, guns made them overpowered, and the forest chapters were a shooting gallery. Slow everything down. Running is still possible, but slow and very loud. Guns are much weaker and the player feels helpless: pray they do not see you. Keep the entire map. Make every mission very easy to understand, rework what it takes to win, and keep a clear win condition.

## Rules

- **The way out is the win.** Bosses are weather, not health bars: they wake on the final leg as a reason to run. Nobody has to kill the Matriarch or the Abomination.
- **The amber light.** Every stage has a beacon; the objective line stays on screen (never fades out) with a rotating arrow, metres to the nearest beacon and the map key. The opening film no longer burns the four-second banner.
- **Walking is the pace; running is a slow, loud panic.** Sprint goes from 5.75 to 3.9 m/s, walk 3.6 to 2.5, crouch 2.0 to 1.45. Running is heard 42 m (was 22 m), panting 14 m (was 9 m), walking 3 m. Stamina drains in under four seconds and returns slowly. Rolls are short, slow and loud (heard 12 m).
- **Guns are weak, scarce, slow and loud.** Rifle 62 → 22 damage, 8 / 16 rounds, 1.05 s between shots, 70 m report. Pistol 11 → 7, 6 / 12 rounds, 0.34 s, 28 m. Pipe 18 → 14. Shotgun 6 × 8 pellets, 2 / 4 shells, 80 m report. Reload 1.35 → 2.2 s. Head multipliers lowered so no ordinary host dies to one headshot. Monsters are faster than a run (and far faster than a walk), see less in the dark, hit harder, and the director buys fewer of them.
- **Maps are untouched.** Every building, interactable, note, bell, crypt and side room stays.

## Stages

### Oakhaven (`story1`) — 4 stages
| key | objective | done when |
|---|---|---|
| `arrive` | Read the ranger's log in the cabin | ranger1 read, or anyone reaches the village |
| `cores` | Carry both fuse cores to the pump house | both `core_a`/`core_b` seated (counted from `used`, so early seating cannot softlock) |
| `pumps` | Stay in the pump house until the pumps finish | 45 s held inside (a locker/back does not count) |
| `escape` | Get everyone to the boat landing | water drains 20 s (sluice wheel optional instant drain); Matriarch wakes near the landing as a hazard; every connected living player within landing + 4 m → Won |

Radio, village, bell and sluice are optional lore/tools. `cross`/`matriarch`/`sluice`/`radio` stages are cut.

### Blackwater (`story2`) — 6 stages
| key | objective | done when |
|---|---|---|
| `town` | Take the keycard from the foreman's house | keycard taken |
| `crest` | Cross the dam | gatehouse shutter opens on stage entry; anyone reaches the yard zone |
| `breaker` | Throw the breaker in the turbine hall | breaker thrown (turbines stop, mine opens) |
| `mine` | Carry the fuel core to the mine lift | `core_lift` seated |
| `lift` | Get everyone into the lift, then start it | all living in the cage, switch pressed, 35 s ride; prompt shows `(2/4)` until all are inside |
| `escape` | Get everyone to the way out | exit shutter opens on stage entry; Abomination wakes in the spillway as a hazard; every connected living player in the exit box → Won |

`code`, `array` and `blast` stages are cut. Morgue log/terminal, blast wheel and fuel trolley stay as optional lore/tools. A passage only opens when its stage begins, so nobody hunts for a keypad.

### Gallows Hill (`survival`)
Surviving night 6 now ends the match with `MatchEnd { won: true }` at dawn instead of requiring a later wipe. The survival HUD names the goal (`SURVIVE 6 NIGHTS`) and the night count.

## Files

- `shared/constants.ts` ↔ `server/src/constants.rs` (drift test): movement, roll, reload, stamina, pant threshold.
- `server/src/combat.rs`: weapon table, jam windows, jam noise.
- `shared/game_design.json`: enemy speeds/senses/damage/head multipliers, director budgets, survival budgets, attachments, stages/objectives.
- `server/src/story.rs`, `beacons.rs`, `room.rs`: 4- and 6-stage machines, gathering counts (`progress`/`goal`), survival win at dawn.
- `server/src/tune.rs`: noise defaults and help text.
- `client/src/ui/Objective.ts`, `Prompt.ts`, `Radio.ts`, `Hud.ts`, `Survival.ts`, `styles.css`, `world/Beacons.ts`, `lobby/LobbyView.ts`, `fps/FpsController.ts`, `App.ts`: persistent arrow/metres objective, opening-film objective fix, lift count prompt, auto-briefs, bigger beacons, gait.
- `server/tests/*`, `scripts/verify/{runtime,storm,monsters}.mjs`: green with the new baseline; new tests for boss-optional escapes, early-core softlock, survival win.

## Acceptance

- `cargo test` green, zero warnings; `npx tsc --noEmit` clean.
- `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS18` passes every gate.
- Story1/Story2 bots win with weak guns, never killing a boss; a squad that ignores the radio/log/code/keypad still wins.
- Objective is visible with arrow + distance when control is granted after the opening film; a new stage is never empty of beacons.
- Sprint is slow and heard across the wood; guns cannot one-shot any ordinary host.
