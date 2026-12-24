# Performance audit, 2026-12-24

Measured with `client/qa/opt.mjs` on the build of `58d12f4` (CS17.5), RTX 3060, seed 7. After numbers: `checkstones/CHECKSTONE_OPT_AUDIT.md`.

## Baseline

| | Story, Pinefall | Story, Blackwater | Gallows Hill | St. Jude | Sector-9 |
|---|---|---|---|---|---|
| KB/s per player, 6 players and a full horde | 164 | | 199 | 157 | 197 |
| of it monsters / players / Sector-9 state | 69 / 54 / - | | 67 / 57 / - | 68 / 55 / - | 60 / 54 / 49 |
| Largest snapshot, KB | 10.7 | | 18.8 | 9.7 | 10.2 |
| GPU ms per frame at 1080p, High | 3.7 to 4.3 | 5.8 | 4.6 to 5.4 | 5.3 to 6.0 | 4.5 to 5.8 |
| GPU ms, Low (1440x810) | 2.2 to 2.8 | 3.0 to 3.5 | 2.7 to 3.2 | 3.1 to 3.6 | 2.7 to 3.6 |
| Draw calls / triangles, High | 45 / 194k | 46 / 117k | 55 / 405k | 56 / 218k | 53 / 361k |

GPU times are two runs: the card changes its clock, so before and after are only compared back to back.
Start-up: 9.03 MB and 96 requests until the title stands, 3.5 s from localhost. Script time in Sector-9 4.5 to 5.2 ms per frame.
From the CS17.5 gate: worst draw calls 110 (siege with fort and storm), 60 fps everywhere, 4 rooms x 6 at p99 3.6 ms and 42 MB.

## Where the specification was wrong

| It says | The code says | Done instead |
|---|---|---|
| `ZOMBIE_STATES` = idle, chase, attack ... | prowling, sound_converging, enraged_sprint, lunge_bite, legless_crawl, ragdoll_dead | the real enum, held together by a test |
| Tables go into `shared/protocol.ts` | Node cannot run that file, and `bot.mjs` needs them | they stand in `shared/whole.ts` |
| Fire shadows are drawn every frame, High = 1 | every third frame, and only near the fire | High and Medium = 3, as today |
| `immutable` on all of `/assets/*` | world, weapons, monsters, characters have no hash in their name: a new model would never arrive | `immutable` only with a hash, the rest is asked for again |
| `RedlineSnap` ten times a second, nothing else | prediction reads burst, bite and gun from it 30 times a second | ten times a second, at once when one of them changes, and the client keeps the last one |
| The two `floodlight.glb` are the same | two different files | both stay |
| `switches()` allocates every tick | collecting nothing into a `Vec` allocates nothing | left alone |
