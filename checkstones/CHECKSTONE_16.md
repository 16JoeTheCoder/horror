# CS16: twenty-minute nights, solo and duo, stamina, St. Jude's hours, comedy, field tools

Spec: `CS16_PLAN.md`. Decisions that win over it: `CS16_CONTRACTS.md`. Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS16`, exit 0, 13 parts, 239 server tests.

## What is in
- **One, two or three and more** play by different rules (`shared/pacing.ts` = `server/src/pacing.rs`): drain, keys, latch, revive, stagger. Alone there is one injector, a pocket pager, and nobody has to be relieved at the desk.
- **Stamina** (`sim.rs`, mirrored in `Prediction.ts`): five seconds of running, then a breath. Steps are heard: crouch 0, walk 4.5 m, out of breath 9 m, running 22 m (`steps.rs`).
- **St. Jude** (`server/src/watch/shift.rs`, `client/src/cctv/events/`): 20 minutes or 10. Handover, a guard on the cameras, beds that call, two labels that change places at three, a lift nobody called, a friend at the gate who sits beside you, fire drill, a vote at six with overtime, and a night to order (0 to 20 for each of the six).
- **Scares everywhere** (`server/src/uncanny.rs`, `client/src/horror/events/`): one step too many, a held door, shots nobody fired, breath on the lens (V wipes), a radio that keeps them away, somebody carried past.
- **Comedy** (`server/src/comedy.rs`): PA, bill, badge, excuses, ducks, cushions, a fish, a red button that is real once.
- **Tools** (`server/src/tools.rs`): chalk (5), cans across a door (G), a recorder of ten seconds to throw (6). What it records goes from player to player, never to the server.
- **Voice**: everybody is levelled to -18 dBFS before the walkie and the badge. The reading stands on the friend's row in Settings (hover).
- **Gallows Hill** has six nights and goes on for whoever stays.
- View 68 degrees (60 to 88), thicker fog.
- `/admin`: 144 numbers.

## Numbers
| | |
|---|---|
| Load, 4 rooms of 6, 34 monsters | p99 5 ms, 41 MB, 182 KB/s per player |
| Draw calls | 98 worst (fort, horde and storm), 87 on the tour |
| Leveller, -36 and -6 dBFS in | -18.4 and -18.3 out, a silent room gets 0 dB |

One run of the gate had 2 of 200 building wishes differ between browser and server; four later runs had none. The check waited 90 ms for an answer and now waits 600 when it expects one.

## Checks besides the gate
`server/tests/night.rs` (14 tests: first snapshot, solo, duo, stamina, every hour, bill, tools) and `client/qa/cs16.mjs` (all of it in a live browser with pictures, the leveller, and a server without cheats whose cold open plays).

## Not checked
- Nobody has listened. No real microphones; the recorder's sound between two real players was not heard. Firefox and Safari.
- How long a story chapter takes people. Nothing was tuned for the 20 to 25 minutes in the spec.
- The guard, the lift's guest and the held door were not looked at in the browser one by one; the server tests cover their rules.
