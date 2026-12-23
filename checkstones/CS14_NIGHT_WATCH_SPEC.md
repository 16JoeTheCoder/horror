# CS14 spec, in the owner's words (2026-12-23)

Append and execute **CS14: Night Watch — St. Jude Morgue & Panopticon Asylum** as a new **5-player co-op FNAF-with-guns defend/survive gamemode + map**.

**Scope Lock:** Strictly **5 players**. Defer all new playable characters and new enemy species to a future Checkstone—reuse and reskin existing scarified monster rigs, human rigs, `stone_chapel_crypt` + `concrete_dam_mine` architectural kits, Bodycam shaders, and `CS08–CS10` systems (plus `CS11` CRT blame stamps).

---

### 0. Non-Negotiable Engine Guardrails, Budgets & Ownership Split

#### Hard Performance Gates
- **Verification mode:** `REQUIRE_GPU=1`
- **Frame target:** `720p` (`1280×720`) at `60 FPS` (`<= 16.67 ms` frame time)
- **Draw calls:** `< 120` total per rendered frame (budgeted as `<= 25` merged static architecture calls + `<= 20` shared-material `InstancedMesh` batches covering `450+` props + `<= 15` dynamic rigs/doors/FX + `~20` decals/HUD = `~80` main-pass calls, leaving `<= 35` calls for 1 CCTV pass).
- **Server budgets:** Rust tick `p99 < 8.0 ms`, server RAM `< 256 MB`, `0` console/page errors.
- **Client-side FX split:** Keep `90%+` of audio, flickering hallway cascades, water ripples, steam plumes, zipper/twitch FX, and glass-crack shaders client-side, triggered solely by compact Rust binary byte cues.

#### Dual-Screen CCTV GPU Cap (Strict Timing & Cull Rule)
- Render **2 live `256×144` `WebGLRenderTarget` feeds** (`Screen A` + `Screen B`) using **per-screen `166.7 ms` accumulators (`6 FPS` per screen)** staggered by `83.3 ms` (`12` CCTV passes/sec total), enforced by a **hard `max 1 CCTV pass per rendered frame` mutex** (never render both screens on the same frame).
- **Culling & Fallback:** Skip both CCTV passes whenever the local camera is `>= 14 m` from the Control Core desk. CCTV passes disable shadow maps, apply a `35 m` linear fog clip, use a reduced CCTV visibility layer mask (skip micro-clutter/non-essential particles), and apply an automatic static-noise fallback if frame time exceeds `15.5 ms` for `10` consecutive frames.

#### Explicitly Do NOT (Via Negativa)
- Do **NOT** create new enemy species rigs, new playable character rigs, or new skeletal animation pipelines.
- Do **NOT** simulate audio propagation, particle loops, fluorescent flicker timers, or corpse-twitch keyframes on the Rust server.
- Do **NOT** allow any single door, bulkhead gate, or blackout sequence to produce an unrecoverable team softlock.
- Do **NOT** refactor existing `CS08–CS10` modules outside strictly scoped hooks for `st_jude_asylum`, `CS11` blame stamps, and byte-cue emissions.

#### Parallel Worker Ownership Split
- **MAIN (Rust Server + Integration):** `WorldInit` (`st_jude_asylum`), `2 m` nav-grid (`100×100` cells covering `200×200 m` + vertical stair/ramp/dumbwaiter/vent portals), `FacilityPower`, `SectorDoor`, `HorrorDirector`, `PairedTask`, `MorgueBodyState`, `LingerGuard` AI, `BoothBreach` state, `CS11` blame-stamp dispatch, binary byte-cue encoder, and integration/verification commit.
- **Worker A (Client 3D World & CCTV):** Merged modular asylum/morgue/basement geometry (`<= 25` draw calls), `InstancedMesh` clutter (`450+` props across `<= 20` batches), Dual-Screen 16-Cam `WebGLRenderTarget` renderer + monitor shaders, cascade-flicker light controllers, vertex-shader motion (surgical lamps, plastic strip curtains, hooks), `15°` hiding-room peek doors, blast doors, bulkhead gate, and cracked-glass overlay shader.
- **Worker B (Client Audio, UX & Mechanics):** Thin band-pass CCTV speaker WebAudio pipeline (contrasted against dry proximity audio), `ZoneBounds` reverb/ambience profiles, `Active Reload (R -> Space)` HUD/timing controller, PA intercom WebRTC voice routing, `Dead Air` voice-through-monster routing, Corpse-Twitch/Zipper/Drag-Smear FX, `Booth Glass Slam` scare sequence, CRT Blame Stamp overlay, and `Hold Breath` real-mic input gating.

---

### 1. Map Topology: *St. Jude Morgue & Panopticon Asylum* (`200×200 m` Hub-and-Spoke + Catwalk + Secret Basement)

Vertical elevation layers linked via explicit nav-grid portals:
- **Secret Basement (`-4.0 m`)** — connected to Wing A Freezer Stairwell, Wing D Boiler Service Hatch, and Control Core rear Dumbwaiter shaft.
- **Ground Wings A–D (`0.0 m`)** — main radial playspace.
- **Central Panopticon Control Core (`+2.4 m`)** — elevated rotunda overlooking all 4 wing thresholds.
- **Wing D Overhead Catwalk (`+4.0 m`)** — spans the Boiler Pit and feeds the Control Core Ceiling Vent shaft.

#### Zone Breakdown
- **Central Panopticon Control Core (Hub — `+2.4 m`):** Octagonal reinforced-glass rotunda overlooking all 4 radial wing entrances.
  - **Dual-Screen 16-Cam Console:** `Screen A` (`Q`/`E` or left station) cycles `CAM 01–08`; `Screen B` (`Z`/`C` or right station) cycles `CAM 09–16`. Supports **1 solo operator** controlling both screens OR **2 players standing side-by-side** splitting Wing A/B and Wing C/D/Basement. Focusing/clicking either screen routes that camera's **thin band-pass WebAudio speaker feed** through the desk speaker (signature cue: hear a wet scrape tinny over `CAM 04`, then hear it dry right outside the rotunda glass).
  - **4 Remote Sector Blast-Door Switches (Wings A–D):** Toggleable steel shutters sealing each wing. Drains shared power fast and **can trap or sacrifice teammates outside**. Each door has an external manual emergency crank (`6.0 s` noisy hold emitting `NoiseEvent` at the door); completing a crank forces the door open and locks out remote booth re-closure for `4.0 s` so locked-out players can escape without getting perma-trapped or softlocked.
  - **Remote Wing Floodlight Breakers & PA Intercom Mic:** Toggle blinding corridor floodlights per wing (drains power; briefly slows/dazzles approaching monsters). Hold `F` at the desk mic to broadcast live WebRTC voice out of hallway horn speakers (`NoiseEvent` emitted at speaker positions—use to pull `LingerGuard` aggro, bait patrols, or roast trapped friends).
  - **Booth Breaches (Anti-Camping Vulnerabilities):** A rusty **Morgue Dumbwaiter Hatch** (rear wall, linked to Secret Basement) and an **Overhead Ceiling Vent Grate** (linked to Wing D Catwalk `+4.0 m`). If unmonitored, Crawlers/Stalkers traverse these portals after a `3.5 s` metallic telegraph cue (rattle/scrape audio + screen flicker) to ambush the operator from behind.
- **Wing A — Cold-Storage Morgue & Crematorium (`CAM 01–04`):** Wet white-tile autopsy hall featuring `20+` numbered steel gurneys (`#1–#20`), zipped body bags, sliding cold-storage wall drawers, swaying overhead surgical lamps (vertex-shader motion), blood-drained floor grates, glass specimen cabinets & jars, and a roaring crematorium furnace room (orange backlight silhouettes; masks quiet footsteps).
- **Wing B — Isolation Hallway & Padded Hiding Rooms (`CAM 05–08`):** Classic claustrophobic long corridor with chained fluorescent tubes (`0.4 s` sequential cascade-kill moving down the hall when a monster enters), plus `8+` enterable hiding rooms (padded cells, linen closets, steel morgue lockers) featuring `15°` crack-open peek doors and real-mic **Hold Breath** hiding.
- **Wing C — Patient Ward & Flooded Hydrotherapy (`CAM 09–11`):** Overturned iron bedframes, wheelchair bottlenecks, ankle-deep splashing water (`NoiseEvent` + `0.85×` sprint penalty + visible surface ripples), dripping copper pipes, tiled bath stalls, and the dead-end **Ward Breaker Closet** (`Dual-Key Switch #1`).
- **Wing D — Boiler Pit, Transformer Vault & Overhead Catwalk (`CAM 12–14`):** Deafening steam hiss (masks footsteps until pressure drops via fuel valves), grated upper catwalk (`+4.0 m`) overlooking the pit, fuel valves, main power relays, **Transformer Vault** (spring-loaded bulkhead lever, fuse cage, `Dual-Key Switch #2`), and the locked/heavy service hatch down to the Secret Basement.
- **Secret Haunted Basement — *The Old Sub-Morgue & Ossuary Drain* (`CAM 15–16` Static/Flicker Only):** Accessed via the heavy freezer door in Wing A or the Boiler service hatch in Wing D. Pitch-black flooded brick tunnels, rusted autopsy drains, unmapped blind corners, hanging plastic strip curtains (vertex-shader sway), bone-lined drain alcoves, a silent **stone altar/incinerator room**, hidden high-tier flare/ammo caches, and the **Auxiliary Blackout Generator**.

#### Exact 16-Camera Directory
| Screen | Cam | Zone | Notable Blind Spot / Horror Hook |
| :--- | :--- | :--- | :--- |
| **A** | `01` | Morgue Entry | Covers gurneys `1–6` (incl. `Table #3`); blind spot behind glass divider |
| **A** | `02` | Cold-Storage Drawers | Shows wall drawers sliding open; blind spot under `Table #12` |
| **A** | `03` | Crematorium Furnace | Orange backlight silhouettes; loud furnace masks audio |
| **A** | `04` | Wing A Blast Door | Shows trapped teammates banging on the shutter; wet-scrape audio contrast |
| **A** | `05` | Isolation North | Long hallway; shows `0.4 s` cascade light failures |
| **A** | `06` | Padded Cell Row | Covers 4 hiding-room doors; shows monsters testing handles |
| **A** | `07` | Linen Closet Junction | T-intersection ambush corner; flickering bulb |
| **A** | `08` | Wing B Blast Door | Direct sightline to Control Core reinforced glass |
| **B** | `09` | Patient Ward Aisle | Bedframe maze; mimics hide behind upright wheelchairs |
| **B** | `10` | Hydrotherapy Pool | Ankle-deep water ripples visible even before monster appears |
| **B** | `11` | Ward Breaker Closet | Narrow dead-end; `Dual-Key Switch #1` |
| **B** | `12` | Boiler Pit Floor | Heavy steam haze; hides Crawlers until close |
| **B** | `13` | Transformer Vault | Bulkhead lever + fuse cage; `Dual-Key Switch #2` |
| **B** | `14` | Overhead Catwalk | Tracks monsters heading toward the Booth Ceiling Vent |
| **B** | `15` | Freezer Stairwell | Heavy static; clears cleanly for `0.5 s` when motion crosses frame |
| **B** | `16` | Sub-Morgue Drain | Unstable/static-only; rare silhouette of *The Extra* or Dumbwaiter ascent |

---

### 2. Core FNAF-With-Guns Loop, Power Grid & Paired Tasks (`2 + 2 + 1`)

#### Gamemode Variants
- **`Night Watch` (Default):** Survive a `6:00` (`360 s`) shift until morning extraction unlocks.
- **`Lockdown Escape` (Optional Toggle):** Complete **3 `PairedTask` cycles** to unseal the Main Asylum Gate, then sprint out of the compound under escalated monster pressure.

#### Shared Facility Power (`FacilityPower`, Starts `100%`)
| Consumer / Event | Drain / Effect | Resulting Full-to-Zero Benchmark |
| :--- | :--- | :--- |
| Passive baseline | `-0.15% / s` | Alone: `666.7 s` (`11:07`) |
| CCTV Console active (either screen) | `-0.05% / s` | Baseline + CCTV: `500.0 s` (`8:20`, clears `6:00` shift) |
| Each closed Sector Blast Door (0–4) | `-0.65% / s` | 1 door + CCTV: `117.6 s` (`1:58`) |
| Each active Wing Floodlight (0–4) | `-0.35% / s` | 4 doors + 4 lights + CCTV: `23.8 s` |
| **Blackout (`0%`)** | All blast doors slam open, lights cut, emergency red strobes spin | Must crank **Auxiliary Generator** (`8.0 s` loud hold) to restore **`65%` power** (`20.0 s` capacitor cooldown before repeatable re-crank) |

#### Forced Split-Squad Sabotage & Mandatory Paired-Up Tasks
Monsters physically sabotage the grid (tripping individual `CAM` breakers to static, jamming Wing D cooling valves to raise steam haze, cutting ward relays), forcing `2–3` players out of the booth into dark wings while `1–2` guide them over walkie-talkie and run doors/lights. Every `65–85 s`, `HorrorDirector` spawns **1 of 4 mandatory paired-up tasks** (if a paired partner is downed or disconnects, allow an automatic solo fallback interaction taking `2.5×` duration at maximum `NoiseEvent` output so matches never softlock):
1. **Synchronized Dual-Key Breakers:** Two wall switches `15 m` apart across a dark wing (`CAM 11` / `CAM 13` or mapped alternates) must both be flipped within `3.0 s` to restore offline cameras or tripped wing power.
2. **Spring-Loaded Bulkhead Fuse Runs:** Player 1 holds a loud mechanical lever to keep a vault/freezer gate raised while Player 2 sprints inside to pull a fuse; releasing early slams the gate shut and traps Player 2 inside (logs `DROPPED BULKHEAD ON PARTNER` if Player 2 dies inside).
3. **Two-Handed Coolant / Fuel Escorts:** Carrying a heavy coolant drum from Boiler Pit -> Transformer Vault disables the carrier's weapon and reduces speed to `0.72×`, forcing their partner to clear corridors with gun, flashlight, and flares.
4. **Booth-to-Field Code Relays:** A locked breaker panel displays 3 unlabeled switches; **`Screen B`** flashes the live 3-position target sequence exclusively inside the Control Core, demanding crisp walkie-talkie callouts under pressure.

#### Active Reload (`R -> Space`)
- Optional skill-check fast reload during standard `R` reload: sweet-spot window defaults to `18%` of the reload bar and narrows down to `8%` at max fear.
- **Success:** Snaps magazine in immediately (`0.55×` total reload time) with crisp metallic lock cue.
- **Mistime:** Triggers a loud metallic jam/clatter (`NoiseEvent` audible to nearby monsters) and adds `+0.9 s` clearance animation instead of introducing random RNG blanks.

---

### 3. Signature Horror, Sacrifice & AI Mechanics

- **Morgue Corpse Wake-Ups & Body-Bag Roulette (`MorgueBodyState`):**
  - On `WorldInit`, Rust secretly flags **`4–5` bodies** as **Dormant Risers** (burst out of body bags or sit bolt-upright when a player approaches `< 4.5 m`, shines a flashlight beam on them for `> 2.0 s`, or fires a weapon within `12 m`). Swaps cleanly into a pooled existing monster rig with a `2.0 m` collision-safe offset / stagger beat so players aren't instagibbed by overlap. Cap **`<= 2` active risers** simultaneously.
  - Flags **`3–4` others** as **Psychological Fakes**: subtle toe-tag/limb twitches, slow zipper audio triggered when the player's back is turned, or **Off-Camera Disappearances** (e.g., corpse vanishes from `Table #3` between two player visits or CCTV checks, leaving a wet drag smear toward the nearest hiding room).
- **Corpse-Camping (`LingerGuard` Rust AI State) & Tactical Revives:**
  - Revives are enabled via **`4.0 s` defib/med-interact hold** on the fallen teammate (plus shift/checkpoint fallback rules).
  - When a player dies, nearby monsters enter a **`25–45 s` `LingerGuard` state**: prowling within `8–14 m` of the corpse, rattling adjacent hiding-room doors, or dragging the body into a dark morgue alcove (clamped to valid nav-grid cells outside locked doors).
  - Squads must actively break aggro (PA horn distraction, thrown red flare, decoy sprint, or booth floodlight strobe) before rushing the revive.
  - **Dead Air:** While a monster camps a corpse in `LingerGuard`, route the dead teammate's live WebRTC mic through the camping monster's spatialized audio emitter.
- **Hallway & Hiding-Room Tropes:**
  - Monsters slowly test closed hiding-room door handles, peer through `15°` door slits, and violently rip doors off if the occupant's real mic spikes above the `Hold Breath` threshold or their flashlight stays on.
- **Booth Glass Slam Scare (Non-Lethal):**
  - Rare event (max `1` per shift / per operator phase): dry overhead claw scrape -> violent impact on the Control Core reinforced glass that applies a persistent radial crack shader decal (`0` unavoidable damage, crack does not obscure CCTV UI).
- **CRT "Blame" Stamps (`CS11` Integration):**
  - Server-verified death/wipe cause logger emitting exact stamps:
    - `LOCKED OUT BY BOOTH OPERATOR`
    - `DROPPED BULKHEAD ON PARTNER`
    - `IGNORED TWITCHING BODY BAG`
    - `AMBUSHED IN SECRET BASEMENT`
    - `CAMPED ON OWN CORPSE`

---

### 4. Compact Rust -> Client Byte-Cue Contract

Encode transient horror/audio events as minimal binary frames (`u8 cue_id` + packed IDs/quantized coords) so `90%+` of FX execute purely client-side:

| `cue_id` | Name | Payload | Client-Side Execution (`Worker A` / `Worker B`) |
| :--- | :--- | :--- | :--- |
| `0x01` | `HALL_CASCADE` | `wing: u8, start_idx: u8, dir: i8` | Trigger `0.4 s` sequential fluorescent tube kill + buzz crackle |
| `0x02` | `BODY_TWITCH` | `body_id: u8, kind: u8` (`0=toe,1=zip,2=vanish`) | Play limb twitch, zipper behind-back sting, or swap drag-smear decal |
| `0x03` | `RISER_BURST` | `body_id: u8, rig_slot: u8` | Body-bag burst FX + pooled monster rig wake transition |
| `0x04` | `DOOR_EVENT` | `door_id: u8, state: u8` (`0=open,1=close,2=slam,3=crank,4=rip`) | Shutter/latch anim + servo, hydraulic slam, crank ratchet, or hinge tear audio |
| `0x05` | `CAM_TRIP` | `cam_id: u8, status: u8` (`0=live,1=static,2=flicker_05s`) | Switch `WebGLRenderTarget` shader state + speaker static pop |
| `0x06` | `BOOTH_BREACH_TELEGRAPH` | `portal_id: u8` (`0=dumbwaiter,1=vent`) | `3.5 s` rattle/metallic scrape spatial audio + ceiling dust VFX |
| `0x07` | `BOOTH_GLASS_SLAM` | `pane_id: u8` | Overhead scrape -> slam impulse, camera shake, radial crack decal |
| `0x08` | `RELOAD_FEEDBACK` | `player_id: u8, res: u8` (`0=perfect,1=jam`) | Active reload lock click or loud clatter jam sound |
| `0x09` | `POWER_STATE` | `pct: u8, flags: u8` (`blackout/strobe`) | Sync desk voltmeter, floodlight bloom, and emergency red strobe spin |
| `0x0A` | `BLAME_STAMP` | `player_id: u8, stamp_code: u8` | Trigger `CS11` CRT death/wipe overlay with server-verified string |

---

### 5. Verification Gate & Checkstone Deliverables
1. **Automated Suite:** Run `REQUIRE_GPU=1 scripts/verify_checkstone.sh` and assert **all** gates pass:
   - `1280×720 / 60 FPS` sustained (with active Dual-Screen CCTV desk rendered `< 14 m`)
   - `drawCalls < 120` (confirming merged static `<= 25` + `InstancedMesh` batches `<= 20` / `450+` props + max `1` CCTV pass/frame)
   - Rust tick `p99 < 8.0 ms`, server RAM `< 256 MB`
   - `0` console errors, `0` page errors
2. **Playwright Automated Screenshots (Verify Visually & Archive):**
   - `cs14_control_core_dual_cctv.png` — Panopticon desk showing **`Screen A` + `Screen B` both live** overlooking Wing corridors + PA/door switches
   - `cs14_morgue_gurneys_drawers.png` — Wing A gurneys, wall drawers, swaying lamps, specimen jars, crematorium glow
   - `cs14_isolation_cascade_flicker.png` — Wing B hallway mid-cascade failure + `15°` hiding-room peek door view
   - `cs14_paired_task_props.png` — Dual-Key switches, Bulkhead lever/fuse cage, or Coolant drum props visible in-world
   - `cs14_blast_door_closed.png` — Closed Wing Sector Blast Door + external `6.0 s` manual emergency crank
   - `cs14_secret_basement_contrast.png` — *Old Sub-Morgue & Ossuary Drain* lighting contrast (strip curtains, flooded brick, Auxiliary Generator, stone altar glow)
3. **Documentation & Repo Hygiene:** Write `checkstones/CHECKSTONE_14.md` (recording exact measured FPS, draw calls, `p99`, RAM, screenshot paths, and known residual risks), update `checkstones/LATEST.md`, commit cleanly, and push.
