# CHECKSTONE 14: Night Watch, St. Jude

**Status: DONE.** Gate 12 of 12 on an RTX 3060, 2026-12-23. Spec: `CS14_NIGHT_WATCH_SPEC.md`. One gate covers CS09 to CS14.

## Server
- `watch.rs`: one battery, four doors, four floodlights, 16 cameras, four jobs for two people, bodies that rise, breaches of the booth, the blackout, the end. `cue.rs`: what is over in a moment goes out as a few bytes. `maps/st_jude.rs`: the plan. `blame.rs`: five new stamps.
- Nothing locks anybody in for good: every door has a crank, the vault a second handle, the dark a generator, and one may do the work of two, slower and louder.
- Revives take the match's own time (`Sim::revive_sec`, 4 s here).

## Added while building
| What | Rule |
|---|---|
| Telephone | Rings 16 s, heard 24 m. "Day shift" is true. "Night shift", or a friend's name on this line, is not |
| Register (`jude_tags`) | Tables without a name get up. One line is wrong. The dead of your squad are added by hand |
| Borrowed crank | Something turns the crank of a shut door. A look at that wing's cameras, or somebody standing there, stops it |
| Three o'clock | 9 s of silence, then all four halls die towards the booth, the blow on the glass, a call |
| Flares | Burn twice as fast within 12 m of anything that hunts, on every map |
| Camera seventeen | Not in the directory. The booth from behind, and somebody behind you |
| The moved camera | One of 14 is turned while nobody looks |
| One too many | At the gate, and at the fire after a win, there is one more than there should be. Looked at, it is gone |
| The shift on tape | The replay cuts to the camera that covered the moment and says who was watching it, or that nobody was |
| Own voice, relief, last call | The desk speaker, the stairs behind you, the lobby after a win. Voice stays in client memory |

## Client
- `world/StJude.ts` wires `world/jude/`: `plan` (rooms, lamps, circuits), `Shell`, `Props`, `Lights`, `Cctv`. `ui/Watch.ts`, `audio/StJude.ts`, `fps/Tap.ts` (active reload), `lobby/LastCall.ts`.
- `kit.ts` `judeMaterial`: baked lamp light per corner, each lamp on a circuit, so a hall dies tube by tube without a real light.
- CCTV: two pictures at 6 a second, never two in one frame, off from 14 m. Static above 16.8 ms, not 15.5: at 15.5 every 60 Hz screen would show static for ever.

## Gate
- `scripts/verify/rust_tests.sh` compiles once and runs four test programs side by side; `bigmap` reads the clock and runs alone.
- `audio.mjs` measures St. Jude; `maps.mjs` plays it; `client/qa/cs14.mjs` takes the six pictures and the budget at the desk.
- `collision.rs`: every note on every map has something on it.

## Measured
| What | Value |
|---|---|
| Server tests | 201 passed, 0 failed |
| Four rooms of five, 34 monsters each, two CPUs | tick p50 0.75 ms, p99 3.4 ms, worst 5.9 ms; 38.9 MB; 168 KB/s per player |
| St. Jude, worst of 12 views with 35 monsters and the storm | 80 draw calls, 432k triangles, 60 fps (median 16.7 ms, 95% 16.8 ms) at 1280x720 |
| At the desk, both screens live | 385k triangles, 60 fps; a CCTV pass costs up to 29 draw calls |
| Pinefall, Blackwater, Gallows Hill, same test | at most 68 draw calls and 430k triangles, 60 fps |
| Player's own view, standing still in five rooms | 2,095 frames, no wall missing in any |
| Memory between matches, `tests/soak.rs`: 120 matches in five modes, 36 minutes of play in 12 seconds | level to within 6 KB; 8 KB lost per match on purpose fails it |
| Real sockets and clocks, 10 rooms for an hour on one CPU (23 monsters each) | 79.5 MB early, 79.6 MB at the end; tick p99 5.9 ms |

Pictures: `client/qa/out/cs14_{control_core_dual_cctv,morgue_gurneys_drawers,isolation_cascade_flicker,paired_task_props,blast_door_closed,secret_basement_contrast}.png` (local, `client/qa/cs14.mjs` makes them).

## Playtest
Eight tickets, `qa/cs14/REPORT.md`. Fixed: the opening films of CS13 had never played for anybody (the first snapshot of a match went out before the film was chosen), the text at the open gate, the record card, the Done button, the rifle across the screens. Not bugs: the restart (the script's own lockdown), the dark of the blackout, names through walls (on purpose, up to 30 m). Found on the way: the lobby screen was white for four commits.

## Gaps
- Nobody has listened to anything, and no human squad has played it.
- Walls were missing in three off-camera test captures. Never in the player's view; cause unknown.
- Lockers and cranks do not catch the floodlight; wheelchairs have no colliders.
- The Docker image was not built: this machine has no Docker.
