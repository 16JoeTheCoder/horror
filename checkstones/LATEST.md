# LATEST: CS06 part 1 done, next is CS06 part 2 (Scarify I)

1. Run `scripts/verify_checkstone.sh CS06` once if anything changed since.
2. MAIN reads `CHECKSTONE_06.md` (gaps, engine changes), then CS06 part 2 in `MASTER_PLAN.md` (including the 2d owner playtest feedback and the World Overhaul in 2c). Backlog and post-release CS15-CS20 are in section 5; keep the continuous loop going.
3. Start Claude **inside the repo**, so the worker agents and the path guard load.
4. Say: **"Continue from checkstones/LATEST.md with CS06 part 2."** Say "pause at next checkstone" at any time.

- [x] CS01 Tooling, story bible, contracts, gate, harness
- [x] CS02 Bodycam, materials, ragdolls, match loop
- [x] CS03 Monsters, the Echo Mimic, The Extra, Dead Air, Wrong Camera
- [x] CS04 Horror Director, storm, stakes, Lightning Rod
- [x] CS05 Carry, interact, destroy, load maps
- [x] CS06 part 1: Building, Camp Endless
- [ ] CS06 part 2: Scarify I. Then playtest gate 1 and the staging deploy, which need people
- [ ] CS07 Camp Mule (moved ahead of the chapters, which end in it)
- [ ] CS08 Chapter 1, Pinefall Quarantine
- [ ] CS09 Chapter 2, Site-09
- [ ] CS10 Arsenal, throwables, radio, Open Channel, playtest gate 2
- [ ] CS11 Found footage (snapshot replay, not video)
- [ ] CS12 Saving, cursed modifiers, debrief
- [ ] CS13 Playtest gauntlet 3, balance, laptops
- [ ] CS14 Release

Post-release track (section 5 of `MASTER_PLAN.md`):
- [ ] CS15 Combat feel and attachment bench
- [ ] CS16 Onboarding, accessibility and settings
- [ ] CS17 Replay theatre, photo mode and sharing
- [ ] CS18 Progression, daily runs and challenges
- [ ] CS19 Live ops, dedicated rooms and community
- [ ] CS20 Expansion pack 1

Additions 1 to 5 are approved and in the plan. The owner settled the death rule: no timer, see `CHECKSTONE_03.md`.
Gate: `scripts/verify_checkstone.sh CS06` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
