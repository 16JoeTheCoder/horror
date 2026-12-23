# CHECKSTONE 09: Finale, bosses, survivors, Gallows Hill

**Status: DONE. Checked together with CS10 to CS14 by one gate (see `CHECKSTONE_14.md`).**

## Server
- `enemies/boss.rs`: Matriarch and Abomination. Each blow is announced (0.35 s and more), limbs have their own health, the throat and the core open only when earned, phases at 0.66 and 0.33.
- `enemies/npc.rs`: survivors whose side nobody is told; per match they sabotage or are taken. `enemies/hoard.rs`: a body nobody has looked at for 20 s is dragged to a hole or stood behind a window.
- `maps/endless.rs`, `survival.rs`: Gallows Hill with three rings, two crypts, flood from night 3, fog from 5, embers from 7. Who is locked in can be let out by hand from outside, and from inside if nobody is left.

## Client
- `entities/{Matriarch,Abomination,Npcs,Hoard}`, `world/{Endless,Gallows}`, `audio/{Bosses,Hill,Survivors}`, `ui/Caption`.

## Measured
Gallows Hill at worst 70 draw calls and 486k triangles; the boss blows 21 of 21 in the sound check.

## Gaps
- Bots lose against the bosses. The owner decided that they stay as they are: they are tuned for people.
