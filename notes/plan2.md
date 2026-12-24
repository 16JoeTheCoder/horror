## 2c. World overhaul and grounded horror (owner, 2026-12-22)
Full texts: `WORLD_OVERHAUL.md` and amendment 2 in `SCARIFY_AMENDMENT.md`. The owner invited improvements; every place where this plan goes further or does it differently is marked **Changed** with the reason. Strictly additive: rigs, bodycam, textures and the `WorldInit` flow stay.

**The new order.** The maps moved forward, so the systems they need come first, as their own part and pull request.

| Checkstone | What |
|---|---|
| CS07 part 1 | Big-map engine (zones, two-level paths, waking), Camp Mule, live grab, Yoink, traps, PA, hand crank |
| CS07 part 2 | Map 1, Oakhaven: The Sunken Parish |
| CS08 part 1 | Minecarts, collapses, lift, CCTV, lockers, flares, drums, toss |
| CS08 part 2 | Map 2, Blackwater Dam and the Hollow Mine |
| CS08.5 | Map 3, Gallows Hill: Camp Endless in three rings |
| CS09 | The two bosses, their grabs, both chapters from menu to credits |
| CS10, CS11 | As before, with toss, attachments in crypts, and blame stamps |

`MapId` values stay `pinefall`, `site09` and `endless`, so nothing on the wire or in a save changes meaning. Only names, size and contents do. The cabin and shed of CS05 become the first two houses of Oakhaven.

### Rules for every scare and every joke
- **Physical or not at all.** Something in the world did it, everyone nearby could have seen it, and it can be shot, shut out or outrun. No client-only figures. The quiet cues of CS06 part 2 are sounds and stay.
- **Clumsiness has a cause the player can name.** Reloading while sprinting drops the magazine. Running backwards trips on corpses, limbs and crates, never on nothing. No dice.
- **A breach has three beats:** the handle is tried, the door is rattled, then it is broken. Lights die one after another, 0.4 s apart, towards you, before something big arrives.
- **Every loud toy is a decision.** Bell, PA, crank, cart and lift each buy something and tell everything where you are.

### Budgets, and how a map five times larger keeps them
| | Worst frame | Rule |
|---|---|---|
| Static world | 25 calls | Merged by material and by zone, so whole zones are culled |
| Its shadows | 12 | Only the zone you stand in casts |
| Clutter, 350 to 500 props | 14 | One instanced draw per kind |
| Shafts, water, motion, bats | 6 | One material each |
| Players, monsters, weapon, effects | 45 | Measured in CS05: 42 |
| CCTV | 14 | One screen per frame, static world and monsters only, no shadows |
| **Total** | **116** | The gate is 120 |

- **Triangles** under 600 k in view. **Download:** the four kits together under 2.5 MB.
- **Server:** p99 under 8.0 ms with five players spread over five zones and 35 monsters, under 256 MB for all rooms.
- **`WorldInit`** under 250 KB. Heights go out on a 2 m grid.
- **Lights:** the pool of 2 stays. A lamp beyond it is an emissive bulb with a shaft. Candles glow through vertex colour.

### Changed: paths on two levels, not one grid of 2 m
Doors are 1.1 m wide, crypt corridors 3.5 m and the squeeze 0.8 m. A grid of 2 m cannot hold any of them: monsters would walk through frames or never find the door. So:
- **Coarse, 2 m, 140 x 140,** for anything farther than 28 m from its prey.
- **Fine, 1 m, a 64 x 64 window around each player,** for the last stretch, doors, traps and forts. One flood of it costs a third of a camp flood.
- A coarse cell is open only if its fine cells connect. Both together stay under 2.5 MB per room.
- **Waking:** a monster farther than 75 m from everybody thinks once a second and does not move, unless a noise reaches it.
- **Accept:** from 500 random places per seed a monster reaches its prey, through every door, trench, crypt and cave.

### Changed: nothing is stacked for monsters
The ground is one height field and a cell has one floor. Crypt, caves, turbine hall and mine are therefore **carved into the ground beside the building above them**, reached by ramps, and roofed with solid slabs. Lofts and catwalks are for players only. They are not a safe camping spot: wind and knock-back on the catwalk, a perch above every loft, and a Brute that shakes the posts.

### Zones
`WorldInit.zones: { key, kind, p, half, yaw, mask, wet }[]`, up to 24. `kind` is one of forest, village, chapel, crypt, trench, cave, waterfall, dam, turbine, mine.
- **Client:** fog, grade, echo and ambience blend over 1.5 s between zones.
- **Server:** `mask` swallows a share of every noise made there, as thunder already does. The waterfall hides gunfire; the turbine hides footsteps, theirs as well.

### Shared toys
| Toy | Checkstone | Rule |
|---|---|---|
| Bear trap | CS07 | 2.5 s root and 20 damage for anybody, monsters too. F re-arms and picks up. Shooting it springs it |
| PA desk | CS07 | Hold F: your live voice leaves the outdoor speakers, and each speaker is a noise. A decoy that also feeds the Mimic |
| Hand crank | CS07 | The torch drains in 4 minutes. Cranking for 3 s fills a quarter and is heard 12 m away. Never empty in the beam of a friend |
| Two-handed cores | CS07 | Fuse and fuel cores need both hands: no gun, 70% speed. A hit makes you drop it. Fuel burns where it breaks |
| Lockers | CS08 | You look through slats. A loud microphone or a torch inside gets the door torn off |
| Red flares, toss | CS08 | Tap throws flare, magazine or medkit to a friend. A flare burns 40 s, blinds Lurkers, draws Shriekers |
| Oil drums | CS08 | Shot twice or burnt once: a blast that throws people, monsters and carts |

### Gate, for each of the three maps
`REQUIRE_GPU=1 scripts/verify_checkstone.sh` passes, with two additions:
- **`scripts/verify/tour.mjs`:** visits every landmark in the map's `tour` list in the live game. Per stop: a picture, draw calls under 120, brightness inside and outside the beam within limits, at least 15% of the picture different from every other stop. MAIN looks at every picture.
- **Reachability on 20 seeds:** every goal, item and exit can be reached from spawn, before and after every change to the map, in any order players can cause.

---

