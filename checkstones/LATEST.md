# LATEST: CS14 built, all checkstones done

1. Read `CHECKSTONE_14.md` (rules, numbers, gaps). The gate that covers CS09 to CS14 is `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS14`.
2. Next work comes from `BACKLOG.md`: first spectating with a channel for the dead (S1 to S7), which the owner asked for. B22, B27, B28, B29 and B31 are built.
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

Additions 1 to 5 and owner amendments 2026-12-22/23 are approved and in the plan. CS14 is the last numbered checkstone; later ideas live in the section 5 backlog. The owner settled the death rule: no timer, see `CHECKSTONE_03.md`.
Gate: `scripts/verify_checkstone.sh CS14` must exit 0. Workers: `worker-a`, `worker-b`, `playtester`.
