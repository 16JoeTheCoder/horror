# LATEST: CS03 done, CS04 in progress

1. Run `scripts/verify_checkstone.sh CS03` once if anything changed since.
2. CS04: the server half is done on `feat/cs04-director` (director, storm, Lightning Rod, blackouts, mercy ammo). Its client contract is in `CHECKSTONE_04.md` on that branch.
3. Start Claude **inside the repo**, so the worker agents and the path guard load.
4. Say: **"Continue from checkstones/LATEST.md with CS04."** Say "pause at next checkstone" at any time.

- [x] CS01 Tooling, story bible, contracts, gate, harness
- [x] CS02 Bodycam, materials, ragdolls, match loop
- [x] CS03 Monsters, the Echo Mimic, The Extra, Dead Air, Wrong Camera
- [ ] CS04 Horror Director, storm, stakes, Lightning Rod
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

Additions 1 to 5 are approved and in the plan. The owner settled the death rule: no timer, see `CHECKSTONE_03.md`.
Gate: `scripts/verify_checkstone.sh CS04` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
