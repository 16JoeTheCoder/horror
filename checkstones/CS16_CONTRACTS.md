# CS16 contracts (phase 0, frozen by MAIN)

Spec: `CS16_PLAN.md`. Where this file differs from the spec, this file counts. Types: `shared/protocol.ts` (search "CS16"), `shared/pacing.ts`, `shared/constants.ts`.

## How a client feature hangs in the game
Every feature is a file with `export const make: Make = (stage) => ({ ... })`, types in `client/src/horror/events/types.ts`. The stubs exist, the registries import them and `App.ts` calls them. Nobody edits registries, `App.ts`, `shared/` or `server/`. Need something else on `Stage`: say so in the final report, with the exact line.
Order at the end of a match: `end(MatchEnd)`, then `clear()` and `build(lobby world)` within the same second. What has to stay on the screen in the lobby (the bill) keeps itself through that.
`clear()` also runs right before a match begins. `event`, `snapshot` and `key` run in the lobby too: look at `stage.mode`.
`stage.snap.marks`, `wires` = null means unchanged: take them in `snapshot(s)`. `match.scaling`, `setup`, `shift` come now and then: read `stage.scaling`, `stage.setup`, `stage.shift`.

## Decisions
- Keys. Chalk: 5 stamps, 6 is the recorder (hold to record, let go to throw), V wipes a frosted lens (only while `me.frost > 0.05`; else V checks the magazine as before), G in a doorway with nobody to carry strings the cans, 1/2/3 pick an excuse while the card is open. Holding 5 for 0.25 s turns to the next glyph (arrow, cross, safe). C, F and T keep what they do.
- The recorder's sound NEVER reaches the server: `RtcDataChannel` or a one-off track between the players. The server only knows ms, place and time (`TapeSnap`). Not connected to somebody: they hear hiss and a mumble made by Web Audio.
- Stamina: `me.tired` 0..100 (100 = spent), `me.rest_t`. Panting is `100 - tired < PANT_BELOW`. The server and `Prediction.ts` already do the motion.
- Alone: `stage.scaling.players === 1`, `me.injector` = injectors left, F held while down, `me.revive` 0..1 = the needle.
- Voice badge: `PlayerSnap.badge`, only a matter of the ears.
- `door_hold`: need 2 = two people push (hold F) together, 1 = alone: a shot or a flare breaks it. need 0 = open.

## Where things stand
- `InteractInit` kinds (stage.world.interacts): `duck` and `cushion` lie on the floor (p = floor), `fish` and `red_button` hang on a wall (p = centre of the thing on the wall's face, yaw = the way it looks), all with key `toy_<n>` / `red_button`. `bed` (key `bed_1` to `bed_12`, p = chest height over the bed): prompts only. `lift_button` hangs beside the hub lift.
- St. Jude landmark `hub_lift`: p = floor in the middle of the door opening, yaw = the way it looks (into the hall). Cage 2.4 m wide, 2.4 m high, 1.6 m deep behind it. The server has a solid across the opening, always.
- `ShiftSnap.guard_p`, `guard_yaw`: the guard stands in the world but only pictures of `guard_cam` show him (`lens(feed, cam)`), never an eye.
- The doubles of N7 and everything the lift lets out are ordinary monsters (`disguised` ones are drawn by `Disguise`): no client work.
- `RadioSnap`: one per map, stands on the floor or on whatever is under it. `TapeSnap.p` moves while it flies.
- `MarkSnap.by === 0`: something else wrote it (glyphs behind, empty, back). `n` = normal of the wall.
- Events for one player carry `target`: show or play them only if `target === stage.id`. `corporate_pa`, `comic_prop`, `red_button`, `wire`, `tape`, `excuse`, `shift` are for everybody.
