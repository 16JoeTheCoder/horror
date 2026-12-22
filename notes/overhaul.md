# Owner's Master World & Experiential Overhaul, verbatim (2026-12-22)
Owner's note with it: "You can take this further and improve the details".

Finish and commit CS06 cleanly first. Then update `checkstones/MASTER_PLAN.md` (and `STORY_BIBLE.md`) with this **Master World & Experiential Overhaul** across **CS07 (Story 1)**, **CS08 (Story 2)**, and **CS08.5 (Survival Map 3 Upgrade)**—STRICTLY ADDITIVE on top of CS01–CS06 (preserve existing rigs, Bodycam shaders, textures, and `WorldInit` flow; enforce hard caps: `drawCalls < 120`, `60 FPS` at 720p `REQUIRE_GPU=1`, Rust `p99 < 8.0 ms`, `< 256 MB` container RAM, `0` console/page errors).

### Architecture Guardrails (How We Hit Dense Detail Under Budget)
1. **4 Modular `sculta-3d` Kits + Static Merging (Worker A):** Build modular kits (`village_timber`, `stone_chapel_crypt`, `concrete_dam_mine`, `trench_cave_rock`) visually verified via `sculta-3d --render`, then batch static geometry by PBR material via `mergeGeometries` (`<= 25` static draw calls) and render `350–500` clutter/interior props (pews, bunks, hooks, headstones, barrels, candles, barbed wire) via `InstancedMesh`.
2. **Vertex-Shader World Motion & Light Shafts (Worker A + Worker B):** Animate swaying ropes, hooks, tarps, and flickering candle flames via vertex shaders (`uTime`, zero CPU overhead); add soft additive light shafts under streetlamps/stained glass, rain/breath-fog on Bodycam lens, and GPU-instanced bat/rat bursts when flashlights enter cave mouths.
3. **Coarse Rust Nav-Grid & Zone Audio (MAIN + Worker B):** Scale Rust nav-grid to `2 m` cells on `280×280 m` maps (`< 2.5 MB` RAM) with `<= 75 m` player-proximity AI activation (`p99 < 8.0 ms`). Export `ZoneBounds` in `WorldInit` (`forest`, `village`, `chapel`, `crypt`, `trench`, `cave`, `waterfall`, `dam`, `turbine`, `mine`) driving smooth `FogExp2` shifts, acoustic noise-masking (waterfalls/turbines), and procedural WebAudio reverb/ambience.
4. **Grounded Horror & Slapstick Rules (No Cheap Tricks):** Zero fake client-only shadow hallucinations and zero RNG mag-fumbles. Make every scare physical (doors rattled/breached, cascade light kills `0.4 s` apart, interruptible `0.9 s` live death-grab with hot mic + blind hip-fire) and clumsiness player-caused (sprint-reload mag drop; tripping only on real corpses/limbs/crates).

---

### Map 1 (`CS07`) — *Oakhaven: The Sunken Parish* (`280×280 m`)
Expand outward from the existing forest clearing into 5 interconnected zones linked by muddy roads and sightline ridges:
- **Drowned Village (6 Unique Enterable Cabins):** Butcher's Shed (swaying hooks), Clinic, Radio/PA Shack, Flooded Boathouse (knee-deep water splash `NoiseEvent`), Taxidermist Barn (loft), and Parson's House (cellar tunnel to Chapel).
- **Quarantine Mud Trenches:** Heightfield-carved zigzag firebays, timber shoring, splashing duckboards, tin dugouts, barbed wire, rattling metal sheets.
- **Hilltop Ruined Chapel & Ossuary Crypt:** Broken stained glass, toppled pews, **interactive Bell Rope** (valley-wide gong waking Shriekers + shattering glass), descending bone-lined Crypt (`3.5 m` corridors) with mandatory fuse & optional rare loot.
- **Whispering Karst Caves:** Recessed rock-ceiling cavern, stalactites, perched ambush nodes, `1.6 m` crouch-only squeeze shortcut, and a roaring **Underground Waterfall Chamber** (masks gunfire & monster footsteps).
- **Mid-Match Mutation:** Turning the rusty Sluice Wheel drains village floodwater over `20 s` to expose the escape route while collapsing the old wooden footbridge, funneling the **Camp Mule** finale across the foggy causeway.

### Map 2 (`CS08`) — *Blackwater Dam & The Hollow Mine* (`280×280 m`)
- **Ridge Worker Town & Morgue Chapel:** 4 derelict houses, equipment yard, morgue chapel with rattling lockers/plastic curtains.
- **Vertigo Dam-Crest Catwalks:** Grated walkways over lethal canyon drop, howling wind, shootable floodlights, ragdoll knock-off hazards.
- **Subterranean Turbine Hall & Live CCTV Security Room:** Deafening turbine hum masking footsteps until breaker flip triggers **dead silence + rotating red emergency strobes**. Add `256×144` `6 Hz` live `WebGLRenderTarget` CCTV monitors at the security desk (active only when player `< 12 m`) showing the dark turbine floor and mine portal.
- **The Hollow Mine:** Timber-framed tunnels, ceiling vent ambush drops, **pushable minecarts on rails** (ragdoll-ram enemies/friends), and **shootable timber support beams** (reusing CS05 destructibles to trigger permanent rockfall seals!).
- **Climax:** Slow `35 s` noisy rattling **Freight Elevator** (Crawlers drop onto roof grate) leading to the Spillway Blast-Door **Camp Mule** escape.

### Map 3 (`CS08.5`) — *Gallows Hill: The 3-Ring Siege* (`180×180 m` Survival Upgrade)
Upgrade `Camp Endless` into a tiered hilltop Alamo with progressive night decay:
- **3 Concentric Defense Rings:** Outer Mud Trenches & bridge chokes -> Middle Graveyard & 2 boardable two-story Farmhouses -> Inner Ruined Chapel Courtyard & upgradeable Campfire Bell-Tower.
- **Dawn-Only Scavenge Crypts:** 2 dark cave/crypt mouths at hill base with high-tier scrap/attachments; iron gates open at Dawn (`60 s`) and lock at Dusk (trapping greedy players underground).
- **Progressive Night Decay:** Night 3 floods outer trenches (mud slow); Night 5 raises graveyard fog & opens crypt ambush vents; Night 7 ignites outer treeline embers during storms.

### Shared Interactive World Toys (Fold Into `CS07`–`CS08.5` & `CS10`–`CS11`)
- **PA Intercom Desks:** Hold `F` to broadcast live WebRTC voice out of outdoor village/dam loudspeakers (`NoiseEvent` at speakers).
- **Re-Armable Bear Traps:** Snap shut (`CLANG` + `2.5 s` root + blood) on players or monsters; pick up & re-arm with `F`.
- **Hiding Lockers/Wardrobes:** Peek through wooden slats; loud mic or active flashlight lets monsters rip the door off.
- **Explosive Oil Drums, Throwable Red Flares, Noisy Hand-Crank Flashlight, & Two-Handed Volatile Fuel/Fuse Cores.**
- **CRT "Blame" Stamps (`CS11`):** Stamp exact server-verified wipe causes (`RANG CHAPEL BELL`, `STEPPED IN OWN BEAR TRAP`, `SEALED TEAMMATE IN MINE`, `92 dB SCREAM`) onto Lobby Found Footage replays.

### Verification Mandate
Every map Checkstone (`CS07`, `CS08`, `CS08.5`) must pass `REQUIRE_GPU=1 scripts/verify_checkstone.sh` (`drawCalls < 120`, `60 FPS`, `p99 < 8.0 ms`, `0` errors) plus automated Playwright landmark-tour screenshots verifying interiors, trenches, caves, CCTV screen, and lighting contrast.
