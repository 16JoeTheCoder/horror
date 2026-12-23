# CHECKSTONE 14: Night Watch, St. Jude

**Status: BUILT, gate pending.** Spec: `CS14_NIGHT_WATCH_SPEC.md`. One gate covers CS09 to CS14.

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
PENDING

## Gaps
- Nobody has listened to anything, and no human squad has played it.
- The Docker image was not built: this machine has no Docker.
