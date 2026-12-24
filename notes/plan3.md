### CS07 part 1: Big-map engine, Camp Mule, grabs, traps
| Owner | Scope and files |
|---|---|
| MAIN | `nav.rs` (two levels), `zones.rs`, `grab.rs`, `vehicle.rs`, `toys.rs`, `trip.rs` (all new); `enemies.rs`: waking, trying doors, cascade |
| Worker A | `tools/sculta/kits/{village_timber,stone_chapel_crypt,trench_cave_rock}`, `world/{Kit,Zones,Motion}.ts` (new): merging by zone, instanced clutter, swaying things in the vertex shader. `tools/sculta/vehicles/mule`, `entities/{Mule,Grab}.ts` |
| Worker B | `fps/{GrabView,VehicleView,Hands}.ts` (new), `audio/{Zones,Speakers,Engine}.ts` (new), torch battery and crank, mag drop, stumble |

**Freeze**
- **Camp Mule:** `DynamicRayCastVehicleController`, server only, interpolated for everyone, the driver included. The driver sees the wheel turn at once; the body follows about 100 ms later. Seat 0 drives, the others may fire.
- **Live grab, 0.9 s.** A hit that would down you lifts you instead. You hang from the monster's socket with an open microphone and can fire from the hip, aimed only roughly. If friends or you deal 60 damage in that time it drops you as a ragdoll with 15 health. If not, you go down as before. **Changed:** it replaces the 1.4 s grab of amendment 1, because a grab nobody can stop is a cutscene. At most one per player per 60 s; other hits down you the old way.
- **Signatures:** Shrieker spins your head into the jaw. Lurker lays a pale hand over the lens and opens it.
- **Yoink:** a Lurker or Brute takes a player who is 22 m from everybody and runs for the trees at 12 m/s, voice fading. Six seconds to shoot it. It always ends in the open, inside the cliff.
- `trip`: running backwards at sprint speed onto a corpse, limb or crate: 1.1 s on the ground. The server knows every crate; corpses and limbs count where the server last saw them fall.
- Mag drop: starting a reload while sprinting throws the half-full magazine to the ground. It lies there for 30 s and can be picked up.

**Accept**
- Whoever is grabbed ends as exactly one of saved, downed or dead, also when either side disconnects, dies or the stage ends in the middle.
- 1,000 random grabs: never through a wall, never outside the map.
- Five bots drive for 60 s: never NaN, never under the ground, upright or recovered within 5 s. A head-on crash ejects at 14 m/s or less.
- With 100 ms of added latency a person finishes a slalom.
- A flat 280 m test map with 35 monsters and five players in five corners: p99 under 8.0 ms.

### CS07 part 2: Oakhaven, The Sunken Parish
280 x 280 m. The clearing with the campfire is where it begins; roads of mud lead out of it, and from every ridge you can see the next place.

| Owner | Scope and files |
|---|---|
| MAIN | `story.rs` (new), `maps/pinefall.rs`: stages, sluice, bell, tunnels, `tour`. Notes and the bible |
| Worker A | `world/{Oakhaven,Water,Shafts,Bats}.ts` (new): the five zones from the kits, stained glass, the falls |
| Worker B | `ui/{Objective,Radio}.ts`, `audio/Oakhaven.ts` (new): bell, falls, trench rattle, echo per zone; rain and breath on the lens |

**Places**
- **Drowned Village,** six houses, each with one thing only it has: Butcher's Shed (hooks that swing when something passed), Clinic (medkits), PA Shack (desk and speakers), Boathouse (knee-deep water, every step heard), Taxidermist's Barn (loft; one of the animals is not stuffed: it is a perch), Parson's House (cellar tunnel to the chapel).
- **Quarantine Trenches:** zigzag with timber walls, duckboards that splash, tin dugouts, wire that slows, sheets of metal that rattle when anything touches them. **They warn you as well as them.**
- **Chapel and Ossuary:** pews, broken glass, the bell, the ramp down to bone-lined corridors. A fuse core at the end, better loot behind it.
- **Karst Caves:** perches between stalactites, a squeeze only crouched players pass, the waterfall chamber where nobody hears anything.
- **Causeway:** the way out, under water until the sluice is turned.

**The bell.** Everything on the map hears it. Shriekers come. **Changed:** it also drives Lurkers off for 20 s and deafens Mimics, because in this story the Echo fears what is louder than itself. So ringing is sometimes right. The glass falls once.

**Stages:** arrive, find the parish radio, carry two fuse cores (crypt and boathouse) to the pump house, hold while the pumps start, turn the sluice, cross. The water falls over 20 s, the causeway rises out of it, the footbridge breaks behind you. The Matriarch waits on the causeway from CS09 on; until then three Brutes do.

**Accept**
- Bots finish all stages for squads of 2 and 5. Wiping in every stage restarts it. A carrier who leaves drops the core where it can be reached.
- Water height is one number from the server; wading speed and splash follow it. Nobody is ever left on a side without an exit.
- The bell wakes every Shrieker, and turns every Lurker within 60 m.
- Tour: 12 stops. A human squad needs 20 to 30 minutes. That needs people.

### CS08 part 1: Carts, collapses, lift, screens
| Owner | Scope and files |
|---|---|
| MAIN | `rails.rs`, `collapse.rs`, `lift.rs`, `throw.rs` (all new), `toys.rs`: lockers, drums, flares |
| Worker A | `tools/sculta/kits/concrete_dam_mine`, `world/{Rails,Lift,Rockfall}.ts`, `entities/Locker.ts` (new) |
| Worker B | `fx/{Cctv,Flare,Blast}.ts` (new), `audio/Dam.ts` (new), `fps/Throw.ts` (new), slat view |

**Freeze**
- **Minecart:** one number on a rail and its speed. Pushing adds to it, slopes too. Above 4 m/s it knocks down whoever stands in the way, friends included.
- **Collapse:** three timber supports hold a tunnel. The last one brings it down for good: 1.2 s of dust and cracking, then rock. **Changed:** every tunnel that can be sealed has a second way out, so a sealed friend has a long walk and not a dead game.
- **Lift: the cage stands still and the shaft moves past it.** Moving floors and prediction do not mix, and nobody inside can tell. 35 s, loud, with perches on the roof grate.
- **CCTV:** two targets of 256 x 144, one redrawn per turn, 6 times a second each, only with somebody within 12 m. They show the turbine floor and the mine mouth as they are now.
- **Flares** use the fixed pool of 3 lights planned in CS10.

**Accept**
- Every order of sealing tunnels, on 20 seeds: all goals reachable, nobody enclosed.
- A cart never leaves its rail and never pushes a player into rock.
- The lift with 100 ms of latency: no snap, no correction.
- Screens on: at most 14 more draw calls and 1 ms more GPU time. Out of range: none.
- A silent player in a locker is passed by; a loud one or a lit one is not.

### CS08 part 2: Blackwater Dam and the Hollow Mine
280 x 280 m. Teal belongs to this chapter only.

| Owner | Scope and files |
|---|---|
| MAIN | `maps/site09.rs` (new), `story.rs`: breaker, lockers, mine, lift, spillway |
| Worker A | `world/Blackwater.ts` (new) from the concrete kit, canyon, grates, emergency lights |
| Worker B | `ui/Keypad.ts` (new), turbine, dead silence, alarms, wind on the crest |

**Places:** Ridge Worker Town (four houses, yard), Morgue Chapel (lockers that knock, plastic curtains), Dam Crest (grates over the canyon, lamps you can shoot out, knock-back that kills), Security Room (screens and PA desk), Turbine Hall, Hollow Mine, Spillway.

**The breaker.** The turbines are so loud that nobody hears a step, theirs or yours. Throwing the breaker opens the mine and stops them: 3 s of nothing at all, then turning red lights. Whatever was walking behind you is now audible. Reduced flashes makes the red lights glow instead of turn.

**Stages:** find a keycard, read the code in the morgue, cross the crest, throw the breaker while somebody watches the screens, go through the mine with a fuel core, ride the lift, open the blast door, drive.

**Accept:** as Oakhaven, and: falling from the crest is one death and never a stuck body; no monster walks on a grate; after the breaker the hall is at least 20 dB quieter in an offline render. Tour: 12 stops, one of them the live screen.

### CS08.5 Gallows Hill, the three rings
180 x 180 m. Camp Endless moves up a hill. Building, waves, scrap and fire from CS06 stay.

| Owner | Scope and files |
|---|---|
| MAIN | `maps/endless.rs`, `survival.rs`: rings, gates, decay by night |
| Worker A | `world/{Endless,Gallows}.ts`: trenches, graveyard, two farmhouses, chapel yard, bell tower that grows with the fire |
| Worker B | `ui/Survival.ts`, `audio/Gallows.ts` (new) |

**Freeze**
- **Outer ring:** trenches and two bridges. **Middle:** graveyard, two farmhouses with an upper floor and windows to board. **Inner:** chapel yard, fire, bell tower.
- **Crypts:** two gates at the foot of the hill, open from dawn to dusk, with the best scrap and, from CS10, attachments. A bell rings 10 s before they shut. **Changed:** whoever is locked in can be let out from outside by holding F for 6 s, loudly. Greed should cost the squad a decision, not one player the night.
- **Decay:** from night 3 the outer trenches are flooded and slow everyone. From night 5 fog stands in the graveyard and the crypts open inside the ring. From night 7 the far tree line glows in storms.
- The upper floors are for players. Below them the stairs can be boarded, and a Brute brings the porch down.

**Accept**
- Bot squads of 2 and 5 reach night 3; no ring can be made safe for a whole night with 80 structures.
- Nobody is ever locked in without a way out by hand from outside. If all others are dead, the gate gives way from inside.
- 60 FPS with 80 structures, 35 monsters, storm and night 7 embers. Tour: 8 stops.

### CS09 The two bosses, both chapters complete
| Owner | Scope and files |
|---|---|
| MAIN | `boss.rs` (new), `story.rs`: Matriarch on the causeway, Abomination in the spillway hall, checkpoints, endings |
| Worker A | `tools/sculta/monsters/{matriarch,abomination}`, boss poses in `entities/` |
| Worker B | Boss audio and music, tannoy, indoor voice filter, grab views |

**Freeze**
- Boss phases change behaviour at 0.66 and 0.33. Each limb has its own health; the Matriarch's throat opens only with both arms gone, the Abomination's core only while it vents.
- **Grabs:** Mimic and Extra show a friend's face, wrong, with a glitched clip of their voice. Both bosses slam you into the mud. All obey the 0.9 s rule and can be broken.
- Eyes at a door crack or window: only when a monster really stands behind it.
- Boss nights of Gallows Hill get the real bosses.

**Accept**
- Bots win both chapters from the menu to `MatchEnd { won: true }` for squads of 2 and 5.
- Each boss dies in 2 to 6 minutes for squads of 2 and 5, and no place in either arena is safe.
- "Everyone" always means connected and alive.

