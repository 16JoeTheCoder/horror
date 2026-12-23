# LATEST: CS07 and CS08 done, CS09 under way (bosses, survivors, Gallows Hill)

1. Run `scripts/verify_checkstone.sh CS08` once if anything changed since.
2. MAIN reads `CHECKSTONE_07.md` and `CHECKSTONE_08.md` (gaps, measurements), then the consolidated CS06–CS13 plan in `MASTER_PLAN.md` (2c World Overhaul, 2d owner playtest feedback, 2e Horror Overhaul Amendment; CS13 is the final numbered checkstone). Backlog and post-CS13 ideas are in section 5; keep the continuous loop going.
3. Start Claude **inside the repo**, so the worker agents and the path guard load.
4. Say: **"Continue from checkstones/LATEST.md with CS09."** Say "pause at next checkstone" at any time.

- [x] CS01 Tooling, story bible, contracts, gate, harness
- [x] CS02 Bodycam, materials, ragdolls, match loop
- [x] CS03 Monsters, the Echo Mimic, The Extra, Dead Air, Wrong Camera
- [x] CS04 Horror Director, storm, stakes, Lightning Rod
- [x] CS05 Carry, interact, destroy, load maps
- [x] CS06 Building, Camp Endless and Scarify I
- [x] CS07 Big-Map Engine, Camp Mule, Grabs, Traps, Oakhaven and Environment Variation
- [x] CS08 Blackwater Dam, Monster Terror and Light Reliance
- [ ] CS09 Story Finale, Bosses, Ambiguous NPCs, Corpse Horror and Gallows Hill
- [ ] CS10 Voice Paranoia, Arsenal, Radio and Dishonest HUD
- [ ] CS11 Adaptive Dread and Found-Footage Payoff
- [ ] CS12 Hardening, Saving, Modifiers and Pacing Gate
- [ ] CS13 Modular In-Engine Cold Opens and Release (final)

Additions 1 to 5 and owner amendments 2026-12-22/23 are approved and in the plan. CS13 is the last numbered checkstone; post-CS13 ideas live in the section 5 backlog. The owner settled the death rule: no timer, see `CHECKSTONE_03.md`.
Gate: `scripts/verify_checkstone.sh CS08` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
