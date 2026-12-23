# CHECKSTONE 08: Blackwater Dam, monster terror, faulty light

**Status: DONE. All twelve gate parts pass on an RTX 3060, for CS07 and CS08 together.**

## Server
- `maps/site09.rs`, `story.rs`: worker town, morgue chapel, crest, security room, turbine hall, mine, lift, spillway.
- `throw.rs`: flares and grenades; a flare drives Lurkers off within 9 m, calls Shriekers from 32 m and lights drums. A grenade lies where it lands.
- `collapse.rs`: three supports, 1.2 s of cracking, then rock for good. Every tunnel has a second way out. `rails.rs`: trolley and lift; the cage stands still, the shaft moves. `locker.rs`: silent and dark you are passed by.
- `enemies/predator.rs`: beam-shy, packs, torch bait, door rattling, The Extra with a light of its own. `torch.rs`: charge, crank, smack, faults.
- Knockback is capped, so nobody is thrown over the cliff.

## Client
- `world/{Blackwater,Dam,Lift,Rockfall,Swing}`, `entities/{Locker,Trolley}`, `fx/{Cctv,Flare,Blast}`, `fps/{Torch,Throw,LockerView}`, `audio/{Dam,Gear,Throat}`, `ui/Keypad`. New bodies for all five monsters and a close-up face for each grab.
- Keys: T light, hold T crank, press T smack, Z flare, X grenade, Q/E roll, F use, G carry, H help.

## Wire
- `PlayerSnap` fields that are 0, false or `none` are left out. Every receiver puts them back with `shared/whole.ts`; add new fields there too.
- Traffic limit is 300 KB/s per player (owner, 2026-12-23; it was 230).

## Gate
- New part `maps`: both story maps, tour, Mule, lockers, collapse, trolley, lift, frame time, draw calls. A part that passed with the same inputs is not run again; `FORCE=1` runs everything.
- `client/qa/contact.mjs` puts many screenshots on one sheet.

## Measured
| What | Value |
|---|---|
| Four rooms of five, 34 monsters each | p50 2 ms, p99 6 ms, worst 7.9 ms; 35.4 MB |
| Traffic per player | 168 KB/s (242 before empty fields were left out) |
| Oakhaven, worst view with the full horde | 46 draw calls, 565k triangles, 60 fps |
| Blackwater, worst view with the full horde | 55 draw calls, 310k triangles, 60 fps |
| Lift, everybody inside | no snap, no correction |
| Turbine hall after the breaker | at least 25 dB quieter |

## Gaps
- Nobody has listened to it, and no human squad has played either map. How long a chapter takes is unknown.
- Feet slide on some monster gaits; the Crawler's close-up is the weakest of the five.
