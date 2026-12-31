# CS19: the forest keeps a tape

Spec: `CS19_PLAN.md`. Decisions that win over it: `CS19_ARCH.md`. Look: `CS19_ART_GUIDE.md`. Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS19`, exit 0 on 2026-12-31 on commit 2b9dc17 (the server tests and the budget were carried over from the run an hour before, their sources had not changed).

One place done properly: **Chapter 1, Pinefall**. The other maps gain the scanned surfaces and the light, and nothing of their content has changed.

## What is in
- **The night** (`client/src/lighting/`, `fps/`, `textures/`): a moon with torn cloud, haze that is lighter than a trunk so that everything alive is a black shape, a torch with a real reflector in it, shadows that are sharp at the foot and soft at the end, a colour table after the tone curve, bloom only from what really shines.
- **The wood** (`world/Forest.ts`, `world/Canopy.ts`): about 1700 trees between bush and thirty metres, several kinds, many dead. Collision is still the server's.
- **Scanned surfaces** on every map and at every quality level: 14 materials, 3.5 MB, all CC0 (`ASSET_LICENSES.md`).
- **Company** (`server/src/companion.rs`, `senses.rs`): 0 to 2 companions, chosen in the lobby. They know only what somebody standing there would see or hear, six temperaments, and they can be fooled. They do not count as people anywhere.
- **The drone** (`drone/Drone.ts`, `server/src/drone.rs`): M. Objectives and squad, never a monster. The picture tears when something is near and does not say where. Whoever looks too long can lose it; then there is the paper map.
- **The tape** (`server/src/tape.rs`, `audio/tape/`): a trap makes you scream, the wood keeps the scream, the shot and the voice, and plays them back from where something waits. The server keeps what happened and never a sound.
- **Guns have an answer**: each host reacts to a shot in its own way (`gun` in `game_design.json`).
- **Survivors**: one to three, each real or a Mimic, and nobody is told. Ask them the one question, stop them at gunpoint, take them along. The list at the boat says who got off.
- **The Widowmaker**: a tree with its arms up that comes one step nearer whenever you are loud.
- **Hands**: the gun is slung in the story, 1 draws it.
- **Three that were not in the plan**: two flashes of the torch say "here", companions answer, and later something else does too (`signal.rs`). Once a match your own bodycam is a little late, and what breathes on it was behind you (`audio/tape/late_tape.ts`). A seat on the boat for the survivors.
- **Shorter sight** (`world/Forest.ts`): near the ground half of a trunk is gone by 8 m and nearly all of it by 17 m; higher up it stays a little longer. Banks of haze drift through the wood, open gaps and close them; the air swells by itself and closes in with the tension of the match. Everything is numbers in uniforms: no texture, no draw call, nothing compiled again. The indoor maps keep roughly their old air.
- **Scares have a run-up** (`horror/events/ambush.ts`), except where the moment is the scare: leaving a screen, closing the map, a peek, a reload, a sudden turn. The haze stops where it is, the woods fall silent, the torch falters. Then it strikes, or steps out of the haze and runs at you, or stands there when the torch comes back, or nothing happens until you breathe out. After a run-up the face starts at its height and stays longer. One in six comes a second time. A wound, a grip or going down breaks it off.
- **Between the scares**: a figure at the edge of the haze that withdraws when it is looked at, and eyes that answer the torch and close when you come nearer (`eyes.ts`). Only on your own screen.
- **No pillar of light** over the objective on Pinefall any more. There is the arrow and the drone.

## Numbers
| | |
|---|---|
| Server tests | 329 passed, 0 failed |
| Browser checks of the gate | all 13 parts pass; CS19 itself 28 and the run-ups 20 |
| Pinefall, 1080p, RTX 3060 | 40 to 68 draw calls, 149k to 378k triangles, 16.7 ms median, 16.8 ms at 95% |
| Worst map with a horde and a storm | 88 draw calls, 60 fps |
| Night on the screen (mean, 0 to 255) | 30.3 before CS19, 25.5 before the last change, 18.5 now |
| Server, 4 rooms of 6 with 34.5 monsters | 42.7 MB, tick 1.25 ms at 99%, 1.54 ms at most, 66 KB/s per player |

## Found on the way
- Every browser part of the gate needed a script that was not in git.
- CS18 had deleted the only proof that a boss can die. It is back.
- Companions followed 18% of the time: paths led through gaps narrower than shoulders, and they walked exactly as fast as the person in front.
- The late tape would have played the voices of others as well. It now taps sounds only.
- Eight props stood inside rocks.
- Mounds of earth were drawn over all 21 props, because the wood did not know their colliders.
- The first time any of the monsters of CS15 appeared, its programs were compiled in the middle of the match and the picture stood still for 0.4 to 0.9 s. They are now made while the title card is up; measured afterwards, no frame of nine run-ups was longer than 34 ms.
- The adaptive resolution counted the loading of a map as a slow computer and stayed low. It now waits six seconds.
- On Camp Endless and `site09` the far trees were stuck in the cliff. They stand on top of it.
- `dread.mjs` asked for a nearly black picture, which CS19 deliberately is not. It now asks that the scene is 60% darker than the old night, the screen darker than it too, and that the torch opens what it points at.
- The gate's queue can hold a browser job for minutes on an idle card, when it has learned that the job needs more than its limit admits.

## Nobody has checked
- **People.** Bots and pictures only: whether the run-ups frighten, and how often is too often, is for a playtest (`scare.min` 28 s, `scare.max` 75 s, `scare.chance` in `/admin`).
- The voices of the survivors and the new timing of the stings have been measured and not listened to.
- Firefox, Safari and any card weaker than an RTX 3060.
- How long a first visit takes to load on a slow line.
