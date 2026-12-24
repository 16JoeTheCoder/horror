# CS16: 20-Minute Horror Pacing, Solo/Duo Scaling, Auto-Leveling Mic, St. Jude Events, Universal Scares & Slapstick Comedy

**Queue Instruction:** Execute immediately after `CS15` passes and commits cleanly. Do NOT ask open-ended clarifying questions—every rule, timing constant, fallback, and keybind is locked below.

## 0. Execution Architecture & Hard Guardrails

- **Reuse-First Mandate:** Extend existing `CS01–CS15` pipelines (`HorrorDirector`, `NoiseEventBus`, `ArchetypeId` 6-monster roster, `St. Jude` 16-cam full-screen CCTV, `Gallows Hill` 6-pole perimeter security, `DeadChannel`, `Bodycam` post-FX, `LingerGuard`). Zero duplicate engines.
- **Zero-Contention 4-Lane Execution (Phase 0 -> 4 Concurrent Tall Lanes -> Final QA):**
  1. **Phase 0 (MAIN Only, Sequential First):** Freeze all `shared/` structs/packets and pre-create empty client module stubs + registry wiring so Lanes 1–3 have zero merge overlap. Run `tsc --noEmit` + `cargo test`, update `PLAN.md`, and commit Phase 0.
  2. **Parallel Execution (MAIN + 3 Concurrent Tall Subagents):**
     - **Lane 0 (MAIN):** Exclusive owner of `server/` (only lane allowed to run `cargo test` / `cargo check`).
     - **Lane 1 (Subagent A), Lane 2 (Subagent B), Lane 3 (Subagent C):** Strictly disjoint `client/` directories. Subagents NEVER touch `server/`, NEVER edit shared barrel/registry files, and NEVER run Playwright screenshot loops.
  3. **Final QA (MAIN Only):** MAIN runs `tsc --noEmit`, `cargo test`, `E11` public-mode check, `E12` first-snapshot check, `REQUIRE_GPU=1 scripts/verify_checkstone.sh`, and Playwright screenshots.
- **Hard Budgets (Non-Negotiable):** `REQUIRE_GPU=1`, `720p / 60 FPS`, `drawCalls < 120`, Rust tick `p99 < 8.0 ms` (ceiling `< 16 ms`), server RAM `< 256 MB`, `<= 35` active monsters, `<= 300 KB/s` per player, `0` console/page errors, Reduced Flashes respected.

---

## 1. Phase 0 — Frozen Contracts & Pre-Wired Stubs (MAIN Only)

Lock these exact contracts in `shared/` and pre-wire empty exports for Lanes 1–3 before spawning subagents:

1. **Solo/Duo/Squad Scaling Profile (`ScalingProfile` computed from `player_count: 1..=6`):**
   - `player_count == 1` (Solo): `stagger_mult = 0.60`, `power_drain_mult = 0.55`, `dual_key_window_s = 14.0`, `bulkhead_latch_s = 12.0`, `revive_time_s = 0.0` (1× Adrenaline Auto-Injector per stage/night), `handover_enabled = false`, `isolation_bias = 1.0`, `allow_one_hand_coolant_pistol = true`, `door_hold_solo_breakable = true`.
   - `player_count == 2` (Duo): `stagger_mult = 0.75`, `power_drain_mult = 0.65`, `dual_key_window_s = 4.5`, `bulkhead_latch_s = 0.0` (paired hold), `revive_time_s = 2.5`, `linger_radius = (12.0, 18.0)`, `handover_interval_s = 180.0`, `isolation_dist_m = 14.0`, `manual_crank_s = 4.0`.
   - `player_count >= 3` (Squad `3–6`): `stagger_mult = 1.0`, `power_drain_mult = 1.0`, `dual_key_window_s = 3.0`, `bulkhead_latch_s = 0.0`, `revive_time_s = 4.0`, `linger_radius = (8.0, 14.0)`, `handover_interval_s = 150.0`, `isolation_dist_m = 18.0`, `manual_crank_s = 6.0`.
2. **Match Duration & Stamina Constants (`shared/pacing.ts` & `server/src/pacing.rs`):**
   - **Night Watch (*St. Jude*):** Default shift = **`1200 s` (`20:00`)** mapping `12:00 AM → 6:00 AM` (`200 s` per hour). Optional lobby toggle: `Quick Shift (10:00)` vs `Standard Shift (20:00)` (default **`20:00`**). `N11` Overtime adds **`+180 s`** for `2×` score/reward multiplier.
   - **Gallows Hill Survival:** `6` escalating nights (`195 s` night + `50 s` dawn scavenge = **`24:30`** full clear, endless mode continues seamlessly after Night 6).
   - **Story Chapters:** Multi-stage Point A → B → C → Extraction pacing tuned for **`20–25 min`** natural completion at walk-first tempo.
   - **Movement & Stamina:** `walk_speed = 3.6 m/s` (brisk, comfortable), `crouch_speed = 2.0 m/s`, `sprint_speed = 5.75 m/s` (`1.6×` walk), `stamina_max = 100.0`, `sprint_drain = 20.0 / s` (`5.0 s` max sprint burst), `regen_delay_s = 1.8`, `regen_rate = 10.5 / s` (`~9.5 s` full recovery), `pant_threshold = 25.0`. Noise radii: crouch `0 m`, walk `4.5 m`, panting `< 25%` `9.0 m`, sprint **`22.0 m`**.
   - **Optics:** Default `vFOV = 68°` (Settings slider `60°–88°`; jumpscare FOV punch `vFOV → vFOV + 20°`).
3. **Night Watch Events (`NightWatchEventMsg`):**
   - `HandoverRequired { deadline_ms, locked_until_ms }` (`N1`), `NightGuardCam { cam_id, looking_at_lens, en_route_to_booth }` (`N2`), `PatientIntercomCall { bed_id, wing_id, is_trap, real_occupied }` (`N4`), `SwappedCamLabels { cam_a, cam_b }` (`N5`), `HubLiftArrival { arrival_num /* 1..=3 */, payload }` (`N6`), `VisitingHoursEvent { doppel_player_id }` (`N7`), `FireDrill { announce_ms, doors_forced_open_until_ms }` (`N8`), `OvertimeOffer { vote_counts, accepted }` (`N11`), `CustomNightConfig { ai_levels: [u8; 6] /* 0..=20 per ArchetypeId */ }` (`N12`).
4. **Universal Scare, Comedy & Tool Packets:**
   - `WorldScareEvent`: `RouteAmbush` (`F1`), `QuietTargetSelected` (`F2`), `ExtraFootstep` (`F3`), `DoorHold { door_id, pushers_required }` (`F4`), `PhantomGunshots { world_pos, exact_mag_count }` (`F8`), `LensBreathFog { target_id }` (`F9`), `SafeRadioState { pos, active, pitch_ratio /* 1.0 -> 0.45 */ }` (`F13`), `WindowCorpseCarry { dead_id, window_id }` (`F14`).
   - `ComedyEvent`: `CorporatePaLine(u8)` (`L2`), `ShiftBill { items: Vec<(String, i32)>, total_owed: i32 }` (`L3`), `VoiceBadgeAssign { player_id, mode: Helium | TapeSlow }` (`L4`), `NoisyPropTriggered { prop_id, kind: Duck | Cushion | SingingFish, pos }` (`L5`), `EmergencyButtonPressed { pos, real_effect: bool }` (`L6`), `TeamKillExcusePrompt { killer_id, victim_id, choices: [u8; 3] }` & `TeamKillExcuseBroadcast` (`L9`).
   - `FieldToolEvent`: `ChalkMark { pos, normal, glyph_id, is_monster_fake: bool }` (`T1`), `TinCanTripwire { id, pos_a, pos_b, triggered: bool }` (`T2`), `TapeRecorderToss { id, owner_id, pos, playing_until_ms }` (`T3`).
5. **Pre-Wired Stubs:** Create placeholder client modules for Lanes 1–3 and wire imports once in `client/src/horror/events/registry.ts`, `client/src/cctv/events/registry.ts`, and `client/src/world/props/registry.ts`. Commit Phase 0.

---

## 2. Lane 0 (MAIN) — Complete Rust `server/` Simulation (`server/` Only)

*Exclusive owner of `server/`. Only lane running `cargo test`.*

### 2.1 Solo/Duo (`1–6P`) Scaling, 20-Min Timers & Stamina Simulation
- Apply `ScalingProfile` cleanly on match start and whenever a player disconnects mid-match (`1..=6` players).
- **Solo Auto-Injector (`1P`):** Grant `1` charge per stage/night. On lethal hit in Solo, enter `DownedSelfRevive` (`12 s` bleedout), force nearby monsters to recoil `12 m` away for `6.0 s`, and let the player hold `F` (`2.8 s`) to inject and stand up at `55%` HP.
- **Solo Paired-Task Adaptation (*St. Jude*):**
  - Dual-Key Breakers allow `14.0 s` between Switch A and Switch B.
  - Spring-Loaded Bulkhead Lever ratchets open for `12.0 s` after `1.5 s` hold (emits loud ticking ratchet noise) so a solo player can sprint inside, grab the fuse, and dive back out.
  - Booth-to-Field Code Relay mirrors the 3-position sequence onto the player's pocket pager (`10 s` display) after inspecting `Screen B`.
  - Carrying Coolant in Solo permits switching to / hip-firing the pistol one-handed (`-15%` move speed).
- **Server-Authoritative Stamina & Walk-First Noise:** Simulate stamina (`100` max, `-20/s` sprint, `1.8 s` delay, `+10.5/s` regen) on server movement ticks. Emit `NoiseEvent`s: crouch `0 m`, walk `4.5 m`, low-stamina panting (`< 25%`) `9.0 m`, sprint **`22.0 m`** (strongly attracts *Seamstress* and *Confessor*).
- **20-Min Night Watch & 24-Min Survival Pacing:** Set *St. Jude* default duration to `1200 s` (`10:00` quick toggle available) and *Gallows Hill* to `6` escalating nights (`195 s` night + `50 s` dawn). Tune facility power passive drain (`0.08%/s` in 20-min shift so power tension spans the full 20 minutes without unfair early blackouts) and schedule `HorrorDirector` paired tasks every `110–145 s`.

### 2.2 St. Jude Night Watch 20-Minute Event Engine (`N1`, `N2`, `N4`, `N5`, `N6`, `N7`, `N8`, `N11`, `N12`)
- **`N1` Handover:** Every `150 s` (`180 s` in Duo; disabled in Solo), mark current Control Core operator as `shift_expired`. They have `15 s` to swap with another living teammate (`different player_id` interacts with console) or the entire CCTV/door desk locks out for **`10.0 s`** with a loud buzzer.
- **`N2` The Night Guard's Rounds:** Spawn a slow patrolling spectral watchman entity that moves strictly between cameras **not currently viewed** on Screen A or Screen B. Every `~90 s`, if left unspotted, he steps up and stares straight into an unviewed camera lens—if the operator catches him staring (`> 1.2 s` or misses him for `8 s`), his next waypoint locks straight onto the Control Core door/dumbwaiter.
- **`N4` Patient Intercom:** Every `120–160 s`, trigger a flashing bed-number call on the Control Core intercom board (`BED 04`, `BED 11`, etc.). `2/3` are empty ambush traps (entering the room triggers a *Confessor*/*Spindle* `ScareCue` or door-lock); `1/3` holds a real ammo/fuse/power cell reward.
- **`N5` Wrong Floor Plan:** Once the shift clock passes **`3:00 AM` (`600 s`)**, silently swap two camera feed labels on the CCTV UI (`CAM 03` ↔ `CAM 09`) while keeping actual camera locations unchanged—creating hilarious wrong-wing callouts.
- **`N6` The Hub Lift:** Automatically summon the freight/hub lift to the Control Core landing **`3` times** per 20-min shift (`1:30 AM`, `3:30 AM`, `5:00 AM`) with a loud brass ding and slow sliding doors. Arrival 1: empty + flickering bulb; Arrival 2: rolling loot crate or twitching body bag; Arrival 3: an active *Warden* or *Confessor* waits inside unless someone inspects and hits the emergency send-down button within `8 s`.
- **`N7` Visiting Hours (`2:30 AM` / `500 s`):** Trigger loud knocking at the Main Gate (`CAM 04`/`08`). Spawn a *Hollow* doppelgänger copying a living teammate currently standing inside the Control Core (or closest wing) so the camera shows your buddy knocking outside while they're standing right beside you.
- **`N8` Fire Drill:** Twice per 20-min shift (`2:00 AM` and `4:30 AM`), play a cheerful `60 s` countdown PA announcement (`"Scheduled fire drill in sixty seconds."`), then force **all 4 wing blast doors wide open for `20.0 s`** with flashing amber strobes—giving squads 1 full minute of dread to prepare.
- **`N11` Overtime (Greed Mode):** On surviving `6:00 AM` (`1200 s`), pause monster damage for `15 s` and present a squad majority vote: **Extract Now (1×)** vs **Stay for Overtime (+3:00, 2× reward, all 6 archetypes active at `+4` AI level)**.
- **`N12` Custom Night (`0–20` AI Sliders):** Add a host-configurable lobby preset for *St. Jude* letting the host set each of the 6 `ArchetypeId`s from **`0` (disabled) to `20` (relentless)**—scaling aggro speed, convergence timer, stagger threshold (`0.7×` to `1.4×`), and scare frequency.

### 2.3 Universal Scares (`F1–F4`, `F8`, `F9`, `F13`, `F14`), Slapstick (`L2–L6`, `L9`) & Tools (`T1–T3`)
- **`F1` Route Learning:** Track per-door traversal counts; on the **`3rd`** pass through the same door within `4 min`, prime an active haunter to wait silently `2.5 m` behind it.
- **`F2` The Quiet Player:** Track per-player voice activity timestamps; whoever stays quietest for `>= 180 s` becomes *The Hollow*'s next mimic template.
- **`F3` Extra Footstep & `F8` Phantom Gunshots:** On calm-dread ticks (`<= 1` per `90 s`), emit `F3` (`1` damp trailing step `0.5 s` after a lone player stops) or `F8` (spatial teammate gunshot audio from an empty room firing the **exact number of rounds currently left in the target player's magazine**).
- **`F4` Door Hold:** Rarely (`<= 2/match`), an unseen entity holds a closed door from the far side—trying to open it solo cracks it `15%` then slams shut. Requires **2 teammates pushing `F` simultaneously** to force open (in Solo, shooting the door once or tossing a flare breaks the hold).
- **`F9` Breath on the Lens & `F14` Window Corpse Carry:** Trigger `F9` (`LensBreathFog`) when a haunter stalks within `6 m` outside; trigger `F14` when a dead teammate's corpse is relocated past a glass/window spline (`LingerGuard` hook).
- **`F13` Slowing Safe Radio:** Spawn an old battery radio in 1 room per map that randomly turns on for `45–60 s`. Monsters cannot enter its `8 m` radius while it plays—its pitch/tempo continuously slows from `1.0× → 0.45×` until the tape dies in dead silence and monsters surge in.
- **Slapstick Comedy Engine:**
  - `L2` Corporate PA: Fire cheerfully corporate voice/caption announcements (`"Your safety is important to us. Please hold."`, `"Reminder: screaming violates quiet hours."`) during peak `fearLevel > 0.75` moments.
  - `L3` Itemized End-of-Shift Company Bill: Track server counters per match (`bullets_fired × $12`, `doors_broken × $450`, `teammates_dropped × $1,200`, `friendly_fire_hits × $350`, `emergency_ambulance × $8,500`, `props_squeaked × $15`) and transmit `ShiftBill` on match end.
  - `L4` Voice Filter Badge: Identify the player with the most deaths at match end and assign them a next-match `Helium` or `TapeSlow` voice badge (cosmetic voice pitch shift; **identical `NoiseEvent` loudness** so monsters still hear them normally).
  - `L5` Noisy Props & `L6` Emergency Button: Spawn `4–6` physics-touchable/interactable comedy props per map (squeaking rubber duck, whoopee cushion, wall singing fish—all emitting loud `18 m` `NoiseEvent`s when stepped on or poked) plus 1 big red Emergency Button that plays a bright cheerful jingle (`15 m` noise), and on **1 secret press per match** actually trips emergency floodlights + refills `+25%` power.
  - `L9` Team-Kill Excuse Picker: Whenever `0.4×` friendly fire deals the killing blow to a teammate, send the killer a `10 s` forced 3-button excuse picker (`"I thought he was the Hollow"`, `"My pistol unjammed itself"`, `"He stepped into my flashlight"`, `"Spider on his shoulder"`, `"Corporate budget cut"`) and broadcast their excuse in bold on everyone's screen.
- **Field Tools (`T1`, `T2`, `T3`):**
  - `T1` Chalk (`C` near wall, `12` uses/player): Place glowing chalk arrows/X marks on walls (`InstancedMesh` decals); `HorrorDirector` secretly spawns `2–3` **monster chalk marks** (`"BEHIND"`, fake arrows into dead ends) behind the squad.
  - `T2` Tin-Can Tripwire (`G` at doorway, `2` per player): String a wire across a doorway; any player OR monster crossing snaps it with a deafening `24 m` metallic clatter (`NoiseEvent`).
  - `T3` Throwable 10s Tape Recorder (`1` per squad pickup): Hold `F` to record up to `10 s` of your live mic, then throw (`LMB`) down a corridor—it loops your recorded voice spatially for `20 s`, emitting a `22 m` `NoiseEvent` that lures *Seamstress*, *Confessor*, and *LingerGuard* away from bodies.

### 2.4 Stability Tests (`E11`, `E12`)
- **`E12` First-Snapshot Rule:** Add Rust integration tests across **Story**, **Gallows Hill Survival**, and **St. Jude Night Watch** asserting that the very first server snapshot carrying `phase == Playing` already includes complete starting state (`ScalingProfile`, `ObjectiveBeacon`, `PerimeterCamera`s, `Stamina`, `WeaponState`, `CustomNightConfig` if applicable—zero undefined client defaults).

---

## 3. Lane 1 (Tall Subagent A) — Auto-Leveling Mic Stabilizer, Voice Badges & Scare/Comedy Audio

*Owns ONLY: `client/src/voice/`, `client/src/audio/`, `client/src/tools/tape_recorder.ts`.*

### 3.1 Dual-Stage Auto-Detect & Mic Loudness Stabilizer (`client/src/voice/normalizer.ts`)
- **Stage 1 — Sender Capture (`Tx`):** Request `getUserMedia({ audio: { autoGainControl: true, noiseSuppression: true, echoCancellation: true, channelCount: 1 } })` with graceful fallback if a device rejects constraints.
- **Stage 2 — Per-Peer Real-Time Loudness Stabilizer (`Rx`):**
  - Insert a lightweight per-peer `AudioWorkletNode` (or `AnalyserNode` `50 ms` RMS loop fallback if Worklet unavailable) ahead of the spatializer/walkie chain for every remote player (`up to 5` remote peers).
  - Compute rolling RMS power over a `250 ms` window:
    - **Noise Gate:** If peer RMS `< -48 dBFS`, freeze auto-gain (NEVER crank up silent room fans or keyboard hum).
    - **Auto-Level Target:** When peer RMS `>= -48 dBFS`, compute error against target **`-18 dBFS` RMS**, clamp gain trim to **`[-12 dB, +18 dB]`**, and ramp `GainNode.gain` smoothly using `setTargetAtTime(..., 0.4)` (`400 ms` smoothing) so normal speech levels out identically across quiet and loud mics while sudden screams keep their punch.
  - Follow with `DynamicsCompressorNode (threshold: -16 dB, knee: 6 dB, ratio: 6:1, attack: 0.004 s, release: 0.09 s)` -> per-player user trim slider (`0–200%`) -> brickwall limiter (`-1.5 dBFS`).
  - Expose live mic-level meters and auto-trim readout (`dB`) in Settings so players can verify stabilization visually.
- **Keep Existing CS15 Comms Intact:** Preserve `> 25 m` auto-walkie crossfade, Dead Channel (`S1`/`S2`), and Dead Air hijack warning-tone arbitration cleanly downstream of the normalizer.

### 3.2 Voice Filter Badge (`L4`) & Throwable 10s Tape Recorder (`T3`)
- **`L4` Helium / Tape-Slow Badge:** When `VoiceBadgeAssign` marks a peer for the match, insert a lightweight real-time pitch/playback shift (`+7 semitones` Helium or `-4 semitones` Tape-Slow via ring-buffer granular pitch shifter `AudioWorklet`) purely on the audio output—displaying a subtle badge icon beside their name on HUD/Lobby without altering `NoiseEvent` loudness.
- **`T3` Throwable 10s Tape Recorder (`client/src/tools/tape_recorder.ts`):** Capture up to `10.0 s` of local `MediaStream` into a volatile in-RAM `Float32Array` buffer, send compact compressed Opus/PCM chunk (capped `<= 48 KB` total, well inside `300 KB/s`) or trigger peer WebRTC loopback buffer, and play it back spatially (`THREE.PositionalAudio`, band-passed cassette tone + mechanical click) from the thrown physical cassette mesh for `20 s`.

### 3.3 New Scare, Night Watch & Comedy Audio Synthesis (`client/src/audio/`)
- **`F3` Extra Footstep:** Synthesize wet/boot single trailing step `0.48 s` after player stops moving in quiet zones.
- **`F8` Phantom Gunshots:** Play spatialized muffled teammate rifle/pistol shots from the server-supplied empty coordinate, firing the exact `exact_mag_count` cadence.
- **`F13` Slowing Safe Radio:** Synthesize an eerie crackling 1950s lo-fi melody loop whose WebAudio `playbackRate` tracks server `pitch_ratio` (`1.0 → 0.45`) before snapping into dead tape-stop click.
- **`L2` Corporate PA, `L5` Noisy Props & `L6` Emergency Button:** Synthesize bright cheerful elevator-chime + band-passed robotic corporate jingles (`L2`, `L6`), sharp rubber-duck squeak, wet whoopee-cushion fart, and tinny animated wall-fish jingle (`L5`).
- **`N1`–`N8` St. Jude Cues:** Brass hub-lift ding (`N6`), heavy hollow knocks on main gate (`N7`), fire-drill warning klaxon (`N8`), intercom buzz (`N4`), and handover lock buzzer (`N1`).
- **Low-Stamina Panting:** Smoothly crossfade close-mic ragged panting audio when local stamina `< 25%`.

---

## 4. Lane 2 (Tall Subagent B) — Walk-First Stamina, Tighter FOV, Fog, Universal Scares & Holdable World Props

*Owns ONLY: `client/src/player/`, `client/src/lighting/fog*`, `client/src/horror/events/`, `client/src/world/props/`.*

### 4.1 Tighter FOV, Layered Murky Fog & Walk-First Movement (`client/src/player/`, `client/src/lighting/fog*`)
- **FOV Overhaul:** Set default vertical FOV to **`68°`** (Settings range `60°–88°`). Update jumpscare FOV punch to relative `baseFov → baseFov + 20°` so custom FOV settings never break framing.
- **Murky Horror Fog (`fog*`):** Tune `THREE.FogExp2` per map/zone (`density` calibrated so wide soft flashlights read cleanly to `~20–24 m` while corridors/treelines melt into murky volumetric-feeling gloom by `~28 m`). Pair with a subtle distance-desaturation tint in the Bodycam post-FX shader.
- **Walk-First Feel & Stamina Feedback (`client/src/player/`):** Mirror server movement (`3.6 m/s` brisk walk, `5.75 m/s` sprint, `5.0 s` sprint cap, `1.8 s` delay, `10.5/s` regen). Add subtle natural walking head-bob, heavy sprint sway, and slight peripheral vignette pulse when stamina `< 25%`.

### 4.2 Universal Scares (`client/src/horror/events/`)
- **`F9` Breath on the Lens (Shader + Wipe Mechanic):** When `LensBreathFog` triggers, ramp a procedural frosted condensation mask across the outer-to-center Bodycam glass (`opacity 0 → 0.78` over `2.0 s`), subtly silhouetting a close-up shape outside. Pressing **`T`** (or `V` wipe tap) plays a wet squeegee hand-wipe swipe across the lens clearing the frost—with a `30%` chance a face flashes at `0.6 m` right as it clears.
- **`F4` Door Hold Visuals:** When a door has `DoorHold`, pressing `F` solo pushes the door mesh `15°` open with shuddering creaks before slamming violently back shut (`"NEED 2 TO PUSH"` 4-word hint; in Solo: `"SHOOT OR FLARE"`). Two simultaneous `F` pushes burst it open.
- **`F14` Window Corpse Carry:** On server cue, glide a dark silhouetted haunter rig slowly past the designated window spline gently cradling the dead teammate's ragdoll over its arms before vanishing behind the wall.
- **`F13` Safe Radio Prop:** Render a glowing green-dial vintage table radio emitting soft warm amber spill light that dims and flickers as `pitch_ratio` drops from `1.0 → 0.45`, snapping pitch-black on tape death.
- **Solo Auto-Injector Viewmodel:** Render a crisp first-person adrenaline syringe stab animation during Solo self-revive (`F` hold).

### 4.3 Interactive Comedy Props & Holdable Tools (`client/src/world/props/`)
- **`L5` Noisy Comedy Props (`InstancedMesh` + pooled physics):** Place bright yellow rubber ducks, red whoopee cushions, and mounted wall singing fish in cabins, asylum breakrooms, and offices—stepping on or pressing `F` squishes/flaps them with instant comic animation and sends trigger to server (`18 m` noise).
- **`L6` Red Emergency Button:** Mount a glossy illuminated red button near security/hallway hubs that clicks with a party jingle (and fires blinding room floodlights on its secret 1-per-match real charge).
- **`T1` Wall Chalk (`C` key):** Raycast against static world walls (`<= 3.0 m`) and stamp high-contrast white/pale-yellow `InstancedMesh` chalk marks (cycle arrow / `X` / `SAFE`); also render server-spawned eerie monster chalk markings (`"BEHIND"`, `"EMPTY"`, backwards arrows) in jagged crimson/white strokes.
- **`T2` Tin-Can Tripwire (`G` key):** String a thin wire + 3 dangling tin cans (vertex-shader sway) across any doorway (`<= 3.2 m` span); when tripped, burst cans outward with physics bounce and loud rattle.

---

## 5. Lane 3 (Tall Subagent C) — 20-Min St. Jude Events, Custom Night, Bills, Excuses & Stamina UI

*Owns ONLY: `client/src/cctv/events/`, `client/src/ui/custom_night*`, `client/src/ui/post_match_bill*`, `client/src/ui/excuse_modal*`, `client/src/ui/overtime*`, `client/src/ui/stamina*`, `client/src/ui/pager*`.*

### 5.1 St. Jude 20-Minute Night Watch Console & Events (`client/src/cctv/events/`)
- **20-Min Shift Clock (`12:00 AM → 6:00 AM`):** Minimal crisp diegetic LED clock on CCTV & corner HUD plus lobby `20:00 Standard / 10:00 Quick` selector.
- **`N1` Handover Lock UI:** Display subtle operator timer (`SWAP IN 15s`) in the CCTV bezel; on timeout, drop a static `DESK LOCKED (10s)` shutter across both monitors and disable door/cam inputs until timer expires.
- **`N2` Night Guard Cam Presence:** Render the spectral Night Guard entity smoothly on his active `cam_id`, turning slowly to stare dead into the lens with faint eye-glint when `looking_at_lens === true`.
- **`N4` Patient Intercom Board:** Add a small LED call strip beside the Control Core desk (`BED 04 CALLING`) with clickable acknowledge/ignore toggle and glowing `M`-map ping on the calling bed.
- **`N5` Wrong Floor Plan Swap:** After `3:00 AM`, silently swap the two text labels specified by `SwappedCamLabels` in the CCTV feed header & `M`-map camera legend (no warning popup—let players discover the gaslight themselves).
- **`N6` Hub Lift & `N7` Visiting Hours:** Animate the hub lift indicator floor lights (`B1 -> G -> HUB`) + brass ding + sliding cage doors on all 3 arrivals; on `N7`, ensure the Main Gate camera cleanly frames the knocking doppelgänger wearing a live Control Core teammate's exact model/rim color.
- **`N8` Fire Drill Overlay:** Display a pulsing `60 s` amber countdown strip (`FIRE DRILL: 0:59`), then flash rotating amber ceiling strobes and force all 4 wing blast-door meshes wide open for `20 s`.
- **`N11` Overtime Vote Banner (`client/src/ui/overtime*`):** At `6:00 AM`, show a crisp 2-button squad vote bar (`EXTRACT (1×)` vs `OVERTIME +3:00 (2×)`) with live teammate vote dots.

### 5.2 Custom Night (`N12`), Comedy Screens (`L2`, `L3`, `L9`), Stamina & Solo Pager (`client/src/ui/`)
- **`N12` Custom Night Lobby Panel (`custom_night*`):** Clean FNAF-homage host screen for *St. Jude* featuring 6 compact portrait cards (*Confessor, Spindle, Seamstress, Frame-Skip, Hollow, Warden*) with `0–20` steppers plus 3 quick presets (`Classic 5/5`, `All-20 Nightmare`, `Stealth Only`).
- **`L3` End-of-Shift Company Bill (`post_match_bill*`):** On every match end (win or wipe), display a crisp thermal-receipt corporate invoice listing exact server-logged charges (`AMMO EXPENDED`, `BROKEN DOORS`, `DROPPED COLLEAGUE`, `FRIENDLY FIRE INCIDENTS`, `RUBBER DUCK DISTURBANCE`, `AMBULANCE DISPATCH`), total debt deducted from payroll, and next-match **`L4` Voice Badge** winner callout.
- **`L9` Team-Kill Excuse Modal (`excuse_modal*`):** When a player kills a teammate via `0.4×` FF, pop a fast non-blocking `10 s` 3-choice card at bottom-center (`1` / `2` / `3` keys or click); selecting an excuse stamps a bold corporate-style caption banner across all 6 screens (`"[Name] REPORTS: 'I THOUGHT HE WAS THE HOLLOW'"`).
- **`L2` Corporate PA Subtitles:** Clean 1-line cheerful blue corporate subtitle banner when PA announcements fire mid-chaos.
- **Minimal Stamina & Solo Pager UI (`stamina*`, `pager*`):** Hairline `2 px` bottom-center stamina bar that stays **completely hidden at `100%`** and fades in only while draining/recovering (pulses dull red `< 25%`). In Solo (`1P`), show a compact `10 s` pocket-pager strip when a Booth-to-Field switch code is copied, plus an `AUTO-INJECTOR [1]` pip.

---

## 6. Final Integration & Automated QA Gate (MAIN Only)

1. **Typecheck & Unit Tests:**
   - Run `tsc --noEmit` (`0` errors).
   - Run `cargo test` verifying:
     - `E12` First-Snapshot Rule across Story, Gallows Hill, and St. Jude (`phase == Playing` contains complete initial state).
     - Solo (`1P`) & Duo (`2P`) scaling rules (14 s Dual-Key, 12 s Bulkhead latch, Solo Auto-Injector, disabled `N1` Handover in Solo, `0.6×` stagger threshold).
     - Stamina drain (`5.0 s` burst), regen delay (`1.8 s`), and `22 m` sprint `NoiseEvent` vs `4.5 m` walk.
     - `N1` Handover lock, `N5` `3:00 AM` label swap, `N8` Fire Drill `20 s` door force-open, `N12` `0–20` Custom Night scaling, `L3` Bill math, `L9` FF excuse trigger, `T2` tripwire noise.
2. **`E11` Public-Mode Verification & Performance Gate:**
   - Run `REQUIRE_GPU=1 scripts/verify_checkstone.sh` **including a public-mode (no cheat keys) run** asserting cold-open cutscene plays, `720p / 60 FPS`, `drawCalls < 120`, Rust `p99 < 8.0 ms`, server RAM `< 256 MB`, `<= 300 KB/s` per player, `0` console/page errors.
3. **Playwright Visual & Audio Audits:**
   - **Auto-Leveling Mic Test:** Feed synthetic `-36 dBFS` quiet sine/speech and `-6 dBFS` loud speech into two remote peer pipelines and assert stabilized output RMS converges within **`±2.5 dB`** of `-18 dBFS` while `-55 dBFS` noise floor stays gated (not boosted).
   - **Feature Screenshots:** `68°` FOV + murky `FogExp2` readability; hairline stamina bar draining; `F9` frosted Breath-on-Lens before & after `T` wipe; `N12` Custom Night `0–20` UI; `N4` Patient Intercom & `N8` Fire Drill open doors; `T1` wall chalk + `T2` doorway tin-can tripwire + `L5` rubber duck; `L9` Team-Kill Excuse banner; `L3` End-of-Shift Company Bill receipt; Solo (`1P`) Auto-Injector & pocket pager.
4. **Ship:** Write `checkstones/CHECKSTONE_16.md`, update `checkstones/LATEST.md`, commit cleanly, and push.
