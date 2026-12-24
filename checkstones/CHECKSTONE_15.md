# CS15: six haunters, comms, combat, the full-screen desk, and /admin

Guide: `notes/cs15_guide.md`. Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS15`, exit 0, 13 parts, 224 server tests.

## What is in
- **Six haunters** that cannot be killed, only driven off in smoke: Confessor, Spindle, Seamstress, Frame-Skip, Hollow, Warden. Two or three per match (`server/src/enemies/haunt.rs`). Each has a body, a close-up and a sting of its own.
- **Scares** (`server/src/scare.rs`, `client/src/horror/scares/driver.ts`): 35 to 60 s of peace per player between two. The keys stay alive throughout. The first film of a match opens with one.
- **Dead Air**, spectating with a bar of its own, and the word of the dead: F makes a lamp over the watched friend flicker.
- **Voice**: every friend is evened out, goes over to the walkie between 22 and 28 m, and never cuts off. Volume per player, choice of microphone and output, push to talk.
- **Kick and block** for the host, in the lobby and in the settings.
- **The desk over the whole view** (E) on Gallows Hill and in St. Jude; six poles with floodlights that can be smashed and repaired; beacons.
- Semi-automatic rifle, a jam that is hammered free with R, six players, lockers that can be pried open.
- **`/admin`** (owner's request): 128 numbers on sliders, live, kept in `DATA_DIR/tuning.json`, behind `ADMIN_KEY`. Registry: `server/src/tune.rs`. Check: `scripts/verify/admin.mjs`.

## Numbers
| | |
|---|---|
| Load, 4 rooms of 6, 34 monsters | p99 4.4 ms, 41 MB, 173 KB/s per player |
| Draw calls, horde | 78 worst |
| Desk | 61 to 80 draw calls, 60 fps |
| Longest frame during a scare | 17 ms |
| New textures and models | 3.6 MB |

## Decisions
- Bosses take 1.8 times the rifle's damage, because one shot in 0.65 s made the dam boss outlast 15 minutes. It is a slider now.
- The walkie opens at 420 Hz (guide) instead of 500, so its test looks below 200 Hz instead of 300.
- The night cameras are graded much darker than built, so that the floodlight is worth its cooldown.
- The Dam's turbine keeps its volume: it hides footsteps. The other beds are down 70 %.

## Checks besides the gate
`client/qa/cs15.mjs` (scares and bodies as sheets), `cs15_desk.mjs` (the desk, floodlight, smashed pole, locker), `cs15_squad.mjs` (two players: lobby, kick, block, lamp).

## Not checked
- Nobody has listened: levels are measured, not heard. No real microphones, no echo cancellation with speakers.
- Firefox and Safari. Without `setSinkId` the choice of output is off and says why.
- The St. Jude cameras at the wider view were not looked at one by one; repairing a pole by hand was not driven in a browser.
- The Warden's body has 14k triangles, 2k over its target.
