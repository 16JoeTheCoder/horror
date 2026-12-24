# CS17: Redline Sector-9, zombies without a morning

Spec: `CS17_PLAN.md`. Decisions that win over it: `CS17_CONTRACTS.md`. Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS17`, exit 0 on 2026-12-24 (249 Rust tests, every browser part on an RTX 3060).

## What is in
- **The place** (`shared/redline.json` is the one ground plan, read by `server/src/maps/redline.rs` and `shared/redline.ts`): a bunker, four outposts 72 m out, a zigzag trench to each, caves between them, twelve cameras.
- **The horde** (`server/src/redline.rs`): four kinds, up to 35. They run, weave, crawl on without legs, and go where it is loud. 65 noise enrages them, 45 calms them.
- **The bite**: one at a time. Hammer F or have a friend shoot it. Then a minute to live, 20 seconds less for each further bite. A med station or a friend's syringe cures it. Who runs out stands up as one of them.
- **No camping**: ground that is held too long shakes at 65 and gives way at 95. Another outpost held for ten seconds refills every syringe.
- **Outposts**: mounted gun (F, F again to let go), med station, ammunition, floodlight, claymore, a desk with three cameras. The desk in the bunker has all twelve.
- **Rifle** in Sector-9: full auto, B bursts of three, L laser, M map.
- **Client**: `client/src/zombies/`, `gore/`, `world/redline/`, `weapons/redline_guns.ts`, `ui/redline_*.ts`. One door, `zombies/entry.ts`. `net/tuned.ts` carries what the controller has to know (`sector`).
- **The end**: time, kills, rotations, cures, turned, the longest run on this machine, Retry for everybody.
- **Fewer words, fewer rules** (owner, 2026-12-24): the menu is a name, Play and a code. Everybody in a room picks the mode, the modifiers and the start; nothing is locked, nobody has to be ready or have a microphone. Only kicking and blocking stay with the host. In the match names and tools stand for four seconds after they change, the task until it is read, prompts are a key and a verb. This wins over the texts, the unlocks and the microphone rule of earlier checkstones. The blue PA line is gone, the voice stays.
- `/admin`: 205 numbers, 61 of them in the group "Sector-9". They sit under "Fine tuning"; the page opens with fourteen dials and five nights.
- **The picture**: AgX for highlights and the old curve below 0.30, contrast-adaptive sharpening, dithering after the tone curve, ground mist.

## Numbers
| what | measured | limit |
|---|---|---|
| Sector-9 with 35 zombies, 1280x720 | 16.7 ms median, 16.7 ms p95 | 16.7 ms median |
| draw calls there | 53 | 120 |
| triangles there | 510k | 600k |
| worst of all maps | 103 draw calls (siege) | 120 |
| four rooms, 24 players, 34.5 monsters each | tick p50 0.63, p99 3.6, max 4.8 ms | 16 ms p99 |
| memory of the server | 42 MB | 256 MB |
| a snapshot, a player | at most 18.5 KB, 182 KB/s | |

## Checks besides the gate's older parts
`server/tests/redline.rs` (10 tests) and `client/qa/cs17.mjs` (six pictures, the real bite, full auto, bursts, gun, desk, map, end, retry), which the gate runs in its part "maps". One of the four rooms in the load test and one match in the soak test are Sector-9.

## Found on the way
- Sandbags, crates and switches were drawn a second time as earth mounds by `Kit.ts`, right in front of the guns: `fitted` in `terrain.ts`.
- The desk had no cameras outside Gallows Hill: `Poles.ts` now builds them for Sector-9 as well, on thin rods.
- Wire and sandbags of all four outposts were drawn wherever one looked, 930k triangles in the bunker. Now by quarters of the map, and wire (100k to 11k) and hung corpses (88k to 12k) stop where the fog has swallowed them: 510k with the full horde.
- Blast doors were narrower than the grid the horde walks on, so nothing ever came in. They are 2 m wide.

## Not checked
- Nobody has listened: the bite was measured, not heard.
- The difficulty was not played by people. All numbers are the ones in the spec.
- The wire does not say which leg is gone; the client picks one by the zombie's id. A turned friend has the right body, gear and colour, but flat colours in place of the textures.
- Firefox, Safari, graphics cards weaker than an RTX 3060.
