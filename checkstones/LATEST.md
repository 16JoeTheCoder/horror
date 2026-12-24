# LATEST: CS15 built, CS16 is next

1. Read `CHECKSTONE_15.md` (rules, numbers, gaps). Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS15`.
2. Active: CS16, spec in `CS16_PLAN.md`, approved, no questions. Phase 0 (contracts) first, then the server and three client lanes.
3. Work in `~/Documents/horror` itself, never in a worktree under /tmp. Save with a commit and a push at every milestone.
4. Going live is done by the owner's deployment agent, with `DEPLOYMENT.md` as its prompt.

- [x] CS01 Tooling, story bible, contracts, gate, harness
- [x] CS02 Bodycam, materials, ragdolls, match loop
- [x] CS03 Monsters, the Echo Mimic, The Extra, Dead Air, Wrong Camera
- [x] CS04 Horror Director, storm, stakes, Lightning Rod
- [x] CS05 Carry, interact, destroy, load maps
- [x] CS06 Building, Camp Endless and Scarify I
- [x] CS07 Big-Map Engine, Camp Mule, Grabs, Traps, Oakhaven and Environment Variation
- [x] CS08 Blackwater Dam, Monster Terror and Light Reliance
- [x] CS09 Story Finale, Bosses, Ambiguous NPCs, Corpse Horror and Gallows Hill
- [x] CS10 Voice Paranoia, Arsenal, Radio and Dishonest HUD
- [x] CS11 Adaptive Dread and Found-Footage Payoff
- [x] CS12 Hardening, Saving, Modifiers and Pacing Gate
- [x] CS13 Modular In-Engine Cold Opens and Release
- [x] CS14 Night Watch: St. Jude Morgue and Panopticon Asylum
- [x] CS15 Six haunters, comms, combat, the full-screen desk, `/admin`
- [ ] CS16 Pacing, solo and duo, stamina, St. Jude events, comedy, field tools

Additions 1 to 5 and owner amendments 2026-12-22/23 are approved and in the plan. Later ideas live in the section 5 backlog. The owner settled the death rule: no timer, see `CHECKSTONE_03.md`.
Gate: `scripts/verify_checkstone.sh CS15` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
