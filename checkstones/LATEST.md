# LATEST: CS02 done, next is CS03 on the local RTX 3060

1. The machine is set up. Run `scripts/verify_checkstone.sh CS02` once if anything changed since.
2. MAIN reads `CHECKSTONE_02.md` (contracts, gaps, next), then CS03 in `MASTER_PLAN.md` and `STORY_BIBLE.md`.
3. Start Claude **inside the repo**, so the worker agents and the path guard load.
4. Say: **"Continue from checkstones/LATEST.md with CS03."** Say "pause at next checkstone" at any time.

- [x] CS01 Tooling, story bible, contracts, gate, harness
- [x] CS02 Bodycam, materials, ragdolls, match loop
- [ ] CS03 Monsters, the Echo Mimic, The Extra
- [ ] CS04 Horror Director, storm, stakes, Dead Air, Wrong Camera, Lightning Rod
- [ ] CS05 Carry, interact, destroy, load maps
- [ ] CS06 Building, Camp Endless, playtest gate 1, staging deploy
- [ ] CS07 Camp Mule (moved ahead of the chapters, which end in it)
- [ ] CS08 Chapter 1, Pinefall Quarantine
- [ ] CS09 Chapter 2, Site-09
- [ ] CS10 Arsenal, throwables, radio, Open Channel, playtest gate 2
- [ ] CS11 Found footage (snapshot replay, not video)
- [ ] CS12 Saving, cursed modifiers, debrief
- [ ] CS13 Playtest gauntlet 3, balance, laptops
- [ ] CS14 Release

Additions 1 to 5 are approved and in the plan. Waiting for the owner: the death rule in MASTER_PLAN CS04 (Dead Air depends on it).
Gate: `scripts/verify_checkstone.sh CS03` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
