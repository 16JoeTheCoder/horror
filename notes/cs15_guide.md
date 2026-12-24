# CS15: Pure Horror, 6-Archetype Polish, Comms, Combat & Full-Screen CCTV Overhaul

## 0. Execution Architecture & Non-Negotiable Guardrails

**Reuse-First Mandate:**
- Extend existing tested `CS01–CS14` architectures (`WorldInit`, `HorrorDirector`, `NoiseEventBus`, `WebGLRenderTarget` CCTV pipeline, Bodycam post-FX, `LingerGuard`, Dead Air, and existing humanoid/crawler skeletons). Do **not** build duplicate parallel systems.
- **`MAX_PLAYERS = 6`** globally across Story, *Gallows Hill* Survival, and *St. Jude* Night Watch.

**Zero-Contention 4-Lane Execution (Phase 0 -> 4 Tall Lanes -> Final QA):**
1. **Phase 0 (MAIN Only, Sequential First):** Freeze all `shared/` contracts, enums, and network packet payloads; pre-create empty client module stubs and wire their imports once into shared registries (`client/src/horror/scares/registry.ts`, `client/src/assets/monsters/registry.ts`, `client/src/audio/scares/registry.ts`). Run `tsc --noEmit` + `cargo test`, update `PLAN.md`, and commit cleanly before spawning subagents.
2. **Parallel Tall Lanes (MAIN + 3 Concurrent Subagents):**
   - **Lane 0 (MAIN):** Owns **100% of `server/`** and is the **only** lane permitted to invoke `cargo test` / `cargo check` (prevents `target/` lockfile contention and mid-flight build breaks).
   - **Lane 1 (Subagent A), Lane 2 (Subagent B), Lane 3 (Subagent C):** Strictly disjoint `client/` directories. Subagents **never** edit `server/`, **never** edit shared barrel/registry files, and **never** run Playwright screenshot loops (keeps subagent context sharp and eliminates multimodal cache-read bloat).
3. **Final Integration & Visual QA (MAIN Only):** MAIN runs `tsc --noEmit`, `cargo test`, `REQUIRE_GPU=1 scripts/verify_checkstone.sh`, and all Playwright visual/audio audits. If a single archetype fails its headshot/contact-sheet/audio gate, spawn one short targeted fix-up subagent solely for that archetype and re-verify.

**Asset & Material Pipeline:**
- Generate/upgrade hero monster heads, jaws, masks, and silhouette attachments using **Forma 3D Rust** if present in PATH/workspace; if unavailable, fall back cleanly to the repo's existing procedural/`sculta-3d` generator without stalling.
- Attach every hero head/limb/cloth prop onto existing humanoid/crawler skeletons to protect rigging and draw-call budgets.
- Texture budget: WebP-compressed `1024×1024` face albedo + `512×512` packed normal/roughness (ORM) maps per archetype. Total new compressed texture payload across all 6 archetypes must stay **`<= 4.0 MB`**.

**Hard Engine Budgets (Checked on Final Gate):**
- `REQUIRE_GPU=1`, `720p / 60 FPS`, `renderer.info.render.calls < 120`.
- Rust tick `p99 < 8.0 ms` (hard ceiling `< 16.0 ms`), server container RAM `< 256 MB`, `<= 35` active monsters, network bandwidth `<= 300 KB/s` per player.
- Lighting/Physics caps: `<= 4` nearest real `THREE.SpotLight`s (remaining 2 teammates use wide additive volumetric beam-cone meshes), `<= 6` active client physics ragdolls, `0` console/page errors, Reduced Flashes respected globally.

**Backlog Scope:**
- **Included in CS15:** `S1`, `S2`, `S4`, `S6`, `M9`, `M10`, `M14`, `M21`.
- **Explicitly Deferred to CS16+:** `S3`, `S5`, `S7`, `M1–M8`, `M11–M13`, `M15–M20`.

---

## 1. Phase 0 — Frozen Contracts & Pre-Wired Stubs (MAIN Only)

Lock these exact contracts in `shared/` and pre-wire empty client exports before spawning Lanes 1–3:

1. **`ArchetypeId` Enum (`shared/monsters.ts` & `server/src/protocol.rs`):**
   - `Confessor | Spindle | Seamstress | FrameSkip | Hollow | Warden`.
   - Each archetype metadata struct defines: `height_m`, `stagger_threshold`, `body_dmg_mult`, `head_dmg_mult`, `banish_sec_min`, `banish_sec_max`, `tell_radius_m` (`15.0`), and `cctv_only_past_m` (`Some(12.0)` for `FrameSkip`, `None` otherwise).
2. **`ScareCue` Packet:**
   - `{ archetype_id: ArchetypeId, target_player_id: PlayerId, non_lethal: bool, window_type: ScareWindowType, seed: u32 }`.
   - `ScareWindowType`: `QuietDrift | CctvExit | MapClose | QuietDoorOpen | MidReloadOrJam | CabinetPeek | DarkTurnaround | ColdOpenSting`.
3. **Weapon & Jam State (`WeaponState`):**
   - `Rifle`: `fire_mode: SemiAutoOnly`, `cycle_s: 0.65`, `jam_proof: true`, `reserve_mult: 0.55` (`-45%`), `recoil_pitch: High`, `stagger_power: 1.0`.
   - `Pistol`: `reserve_mult: 3.0` (relative to rifle), `headshot_flinch_chance: 0.30`, `flinch_duration_s: 0.65`, `jam_chance_steady: 0.05`, `jam_chance_rapid: 0.15`, `jammed: bool`, `jam_progress: f32` (`0.0..=1.0`).
   - Client-to-server input event `JamClearTap` (distinct from `ReloadStart`).
4. **Dead Channel & Host Moderation (`DeadChannelMsg`, `HostModMsg`):**
   - `DeadAirState { hijacked_player_id: Option<PlayerId>, host_monster_id: Option<EntityId> }`.
   - `LampFlickerPing { source_dead_id: PlayerId, target_living_id: PlayerId }` (server-enforced `20.0 s` cooldown per dead player).
   - `HostModAction { Kick(PlayerId) | Block(PlayerId) }` (`M14`).
5. **Perimeter Security & CCTV Schemas (`PerimeterCameraState`):**
   - `cam_id: u8`, `zone_label: &'static str` (`2–3` words max), `active: bool`, `sabotaged: bool`, `floodlight_until_ms: u64`, `floodlight_cd_until_ms: u64`, `motion_alert_until_ms: u64`.
   - Covers **6 spaced poles** on *Gallows Hill* and **16 feeds** on *St. Jude*.
6. **Clarity, Hiding & Squad Colors:**
   - `ObjectiveBeacon { id, world_pos: [f32; 3], label: String /* strictly 2–4 words */, active: bool }`.
   - `HideableState { id, door_open_ratio: f32 /* 0.0 closed, 0.15 peek, 1.0 open */, occupant_id: Option<PlayerId>, forced_open: bool }`.
   - `ShutDoorState { id, closed: bool, bash_progress: f32 /* 0..1 over 3.5 s */ }`.
   - Fixed 6-player palette (`SQUAD_COLORS[0..6]`): Cyan, Amber, Emerald, Coral, Violet, Ice-White — shared 1:1 between `M`-map dots, spectator bar, and teammate rim-highlights.
7. **Pre-Wired Stubs:** Create placeholder files and wire all imports once in `client/src/horror/scares/registry.ts`, `client/src/assets/monsters/registry.ts`, and `client/src/audio/scares/registry.ts`. Commit Phase 0.

---

## 2. Lane 0 (MAIN) — Complete Rust `server/` & Simulation Overhaul

*Exclusive owner of `server/`. Only lane running `cargo test`.*

### 2.1 Insect Nerf, Near-Invincible Banish Economy & Early Squad Hunt
- **Insect Nerf:** Set all small insect/crawler attack damage to **`0.0`** and reduce their spawn density/cap by **`75%`** (pure creepy atmosphere; zero chip-damage annoyance).
- **Active Archetype Pool:** On match start, `HorrorDirector` selects **`2–3` distinct archetypes** from the 6-archetype roster (`FrameSkip` hard-capped at **`<= 1` active instance** per match so its `4 FPS` stutter always reads as supernatural horror rather than client lag).
- **Early Convergence & Pressure Curve:**
  - Within **`25–45 s`** of match start, steer active haunters toward the squad's centroid so players immediately encounter real horror instead of wandering empty maps.
  - Apply **`0.5×` opening damage** from `0–60 s`, ramping linearly to **`1.0×`** by `180 s`, so early contact terrifies without cheap instant wipes.
  - **Isolation Predator Bias:** Compute nearest-teammate distance per player every `1.0 s`; any player `> 18 m` from all living teammates receives a `2.2×` targeting weight so haunters actively pick off stragglers one by one.
- **Stagger-and-Vanish Economy (Near-Invincible Haunters):**
  - Replace trivial HP kills on core haunters with a hidden `stagger_meter` (`threshold = 3.5` units: `1` rifle body shot = `1.0`, `1` rifle headshot = `1.8`, `1` pistol body shot = `0.25`, `1` pistol headshot = `0.55`).
  - *Warden* applies `0.25×` multiplier to body shots (demanding scarce rifle headshots or barrel/explosive blasts).
  - When `stagger_meter >= threshold`: enter `StaggerRecoil` (`1.3 s`, loud pained shriek broadcast across wings, cannot deal damage) -> emit `VanishSmokeBurst` -> despawn/reposition into deep shadow with a **`20–30 s` banish lock** before re-entering the hunt from a fresh flank.

### 2.2 Per-Archetype Server AI Behaviors (`server/src/ai/archetypes/`)
- **Confessor (Pale Nun):** Smooth glide movement (`no` vertical step bounce); highest sensitivity (`1.8×`) to `NoiseEventBus` gunfire and loud mic spikes; converges aggressively through open doorways; staggers/banishes into black smoke (`25 s`).
- **Spindle (Long-Limb Creeper):** Perches on corridor corners, trees, and rafters. Performs dot-product check against living players' active flashlight cones (`cos(half_angle)`); freezes dead still while directly lit (`speed = 0`), then bursts into high-speed crab-sprint (`1.45×` base) the instant the beam pans away (`> 0.35 s` unlit). Can pry closed hiding-cabinet doors open (`2.5 s` rattle warning first).
- **Seamstress (Blind Acoustic Hunter):** Zero visual LOS detection (`vision_range = 0`); completely ignores flashlights and stationary crouched players. Locks instantaneously onto sprinting footsteps, `R`-spam pistol jam clatter, reloads, door slams, and open mic spikes (`> threshold dB`), lunging directly at the last acoustic coordinate.
- **Frame-Skip (`4 FPS` CCTV Nightmare):** Rare `1/match` spawn; moves in quantized server-synced micro-lurches toward camera blind spots and lone players. Marked `cctv_crisp = true` (barely visible past `12 m` to living eyes, crystal-clear on CCTV/Perimeter Cams and Dead-Cam). Any `2` rifle hits phase it out immediately (`20 s` banish).
- **Hollow (Living-Voice Mimic):** Copies a living teammate's patrol speed, flashlight toggle rhythm, and silhouette offset (`> 14 m` behind/flanking the squad). Tracks gaze duration from players within `15 m`; if stared at continuously for `> 1.5 s` (or shot), snaps out of disguise into an immediate sprint lunge.
- **Warden (Heavy Corridor Sweeper & `LingerGuard`):** Heavy relentless walk (`0.85×` sprint) with continuous `15 m` metallic chain-drag sound radius. Bashes shut doors down over `3.5 s` (`bash_progress: 0 -> 1`) unless baited away; prioritizes `LingerGuard` prowling (`8–14 m`) around downed/dead teammates to force coordinated revives.

### 2.3 Weapons, Panic `R`-Spam Jam Clear & Friendly Fire
- **Friendly Fire:** Enable **`0.4×`** damage between teammates globally across rifle, pistol, and explosive blasts (logs `FRIENDLY FIRE` on CRT Blame stamps).
- **Rifle:** Strictly **semi-automatic** (server rejects held-trigger auto-fire; enforces `0.65 s` minimum shot interval), jam-proof, `-45%` starting reserve and world ammo pickups.
- **Pistol:** `3×` rifle ammo pool; headshots roll `30%` micro-flinch (`0.65 s` monster stun/pause, `4.0 s` per-monster flinch ICD so players can't stun-lock infinitely).
- **Panic `R`-Spam Jam State Machine (Server-Authoritative, Zero Fixed Timer):**
  - On each pistol shot, roll jam probability: `0.05` if `time_since_last_shot >= 0.45 s`, scaling linearly up to `0.15` when rapid-firing (`<= 0.18 s`).
  - When jammed (`weapon.jammed = true`), firing returns dry-click only; standard `ReloadStart` is blocked until unjammed.
  - Each valid `JamClearTap` (enforcing `>= 40 ms` server debounce to block macro/repeat abuse) adds **`+0.075`** to `jam_progress` (`~14–16` frantic taps ≈ `2.5–3.0 s`) AND emits a `10 m` `NoiseEvent` metallic rattle so nearby *Seamstresses* / *Confessors* immediately converge on the panicked player.
  - Continuous decay: if `> 0.22 s` passes without a tap, decay `jam_progress` at **`-0.14 / s`** (stopping mid-clear loses ground). Reaching `>= 1.0` clears `jammed = false` with a crisp slide-rack audio cue.

### 2.4 Unexpected Live-Weapon Jumpscare Director
- Enforce **`35–60 s`** per-player cooldown on non-lethal `ScareCue`s (never fires during active combat spam).
- Eligible low-guard trigger windows (server tracks per-player timers):
  1. `QuietDrift`: `>= 12 s` since any gunfire, damage, or active monster chase within `10 m`.
  2. `CctvExit`: within `0.8 s` of exiting full-screen CCTV (`25%` roll when cooldown ready).
  3. `MapClose`: within `0.6 s` of closing `M` map (`20%` roll).
  4. `QuietDoorOpen` / `CabinetPeek`: opening a quiet door or cracking a cabinet (`30%` roll).
  5. `MidReloadOrJam`: during an active pistol `R`-spam jam or rifle reload (`35%` roll — peak panic).
  6. `DarkTurnaround`: player yaw rotates `> 135°` within `0.5 s` inside a dark zone (`25%` roll).
- Select `archetype_id` from the match's active pool (preferring the archetype whose theme matches the window: e.g., `Confessor` on doors, `Spindle` on cabinets/turns, `FrameSkip` on CCTV exit, `Seamstress` on `R`-spam jam).

### 2.5 Dead Channel (`S1/S2/S6`), Perimeter Security & Host Controls (`M14`)
- **Dead Voice Rules (`S1`/`S2`):** Keep `voices::speak` returning early for dead players so dead voice NEVER emits a `NoiseEvent` to monsters. **Write an explicit Rust unit test** verifying dead speech produces `0` `NoiseEvent`s.
- **Dead Air Feedback Guard:** When `HorrorDirector` assigns `DeadAirHijack(dead_id, monster_id)`, broadcast the hijack flag so the dead player hears a warning tone and their voice routes spatially out of the monster—**explicitly exclude hijacked Dead Air audio from `NoiseEventBus`** so monsters never aggro on their own hijacked voice.
- **Ping From Beyond (`S6`):** Validate `LampFlickerPing` on server with a strict `20.0 s` cooldown per dead player; broadcast a `2.5 s` flicker cue for the nearest light fixture within `10 m` of the targeted living teammate.
- **Gallows Hill 6-Pole Perimeter Security:** Simulate 6 pole positions (`2` Outer Trench bridges, `2` Graveyard/Farmhouse approaches, `2` Base-of-Hill Crypt mouths). Run `0.25 s` proximity checks (`14 m` cone) to trigger red sector `motion_alert_until_ms`; handle remote `6.0 s` pole floodlight bursts (`20.0 s` cooldown per pole); allow Brutes/Stalkers/Warden to smash poles into `sabotaged = true` (static + sparks); allow players to repair via `3.0 s` continuous `F` hold.
- **Host Kick & Block (`M14`):** Track room host ID + in-memory `blocked_session_ids` set; kicking disconnects the target immediately with a clean reason code, blocking prevents rejoin for the room lifetime.

---

## 3. Lane 1 (Tall Subagent A) — Jumpscare Core, Archetypes 1–3 & Cold-Open Opener

*Owns ONLY: `client/src/horror/scares/{driver.ts,confessor.ts,spindle.ts,seamstress.ts}`, `client/src/assets/monsters/{confessor,spindle,seamstress}/`, `client/src/audio/scares/{master.ts,confessor.ts,spindle.ts,seamstress.ts}`, `client/src/cutscenes/`.*

### 3.1 Shared 3-Phase Jumpscare Driver & Optics (`driver.ts`)
- **Strict 3-Beat Bone Timeline (Zero Static Shaking Faces):**
  - **Phase 1 (`0–120 ms`) — Breach/Snap:** Explosive entry (hands clamping bezels, head snapping into lens, or veil parting).
  - **Phase 2 (`120–570 ms`) — Peak Jaw Strike:** Unique signature rig pose, articulated jaw/neck distortion, FOV punch (`75° → 98°` ease-out cubic), high-frequency micro-camera trauma (`Reduced Flashes` caps trauma amplitude at `30%` and disables strobe flashes).
  - **Phase 3 (`570–820 ms`) — Recoil/Vanish:** Violent smear backward into darkness, black smoke burst, or ragdoll handoff.
- **Live-Weapon Anti-Clip Architecture:**
  - Non-lethal jumpscares **never** lock player mouse look, movement, weapon firing, or `R`-spam jam clearing.
  - Render the active jumpscare rig inside a dedicated foreground `THREE.Scene` overlay pass (`renderer.autoClear = false; renderer.clearDepth(); renderer.render(scareScene, scareCam)`) so the raised rifle/pistol viewmodel NEVER z-clips through the monster's face while staying live underneath.
  - Scope `scareCam.near = 0.05` strictly to the overlay camera (world camera keeps standard `near` plane—zero distant terrain z-fighting!).
  - Attach a zero-shadow horror chin-uplight (`THREE.PointLight`, warm-sickly or cold-cyan per archetype) positioned `>= 0.34 m` in front of `scareCam` illuminating underside jaw/cheekbones and glossy eye cavities without blowing out highlights.
- **Deterministic QA Hook:** Expose `window.__qaTriggerScare(archetypeId: ArchetypeId, pauseAtMs?: number)` (dev/test builds) to freeze or step any jumpscare at exact timestamps (`0, 120, 280, 480, 700 ms`) for Playwright contact sheets.

### 3.2 Shared 3-Layer Jumpscare Audio Mastering (`master.ts`)
- Synthesize/mix every jumpscare sting through 3 dedicated WebAudio buses summed into a `DynamicsCompressorNode` + soft-clip safety limiter targeting **`-1.5` to `-1.0 dBFS` peak (zero hard clipping)**:
  1. **Sub-Bass Chest Thump (`45–70 Hz`):** Pitch-dropping sine/triangle punch giving visceral physical impact.
  2. **Organic Mid-Range Terror (`800 Hz–3 kHz`):** Formant-filtered shriek, wet jaw-crack, or distorted choir/voice splice.
  3. **High Transient Snap (`6 kHz+`):** Metallic scrape, tape-splice pop, or bone-shear burst cutting cleanly through headphones.
- Expose an offline/live WebAudio analyzer helper `window.__qaAuditScareAudio(archetypeId)` returning `{ peakDbfs, rmsDbfs, subBassEnergy, silenceTroughMs }` for MAIN's automated audit.

### 3.3 Archetype 1 — **The Confessor** (`confessor` — Pale Nun)
- **Forma 3D Rust Sculpt & Rig:** `2.4 m` tall draped nun habit with layered translucent tattered veil cards (vertex-shader sway); cracked porcelain face (`roughness: 0.85`, pale grey-ivory albedo with hairline fissures), deeply hollowed eye sockets and elongated jaw teeth (`roughness: 0.05` wet specular), articulated `jaw` bone (`>= 50°` vertical drop) + bilateral claw-finger hands. `1024` face WebP + `512` normal/roughness.
- **Dry `15 m` Audio Tell:** Hollow, dry, pitch-drifting inverted prayer/whisper hum with zero musical reverb wash.
- **Bespoke Jumpscare Timeline:**
  - `0–120 ms`: Glides dead-center into lens (`0.42 m`) shrouded in veil.
  - `120–280 ms`: Twin pale clawed hands violently rip the veil apart left/right, exposing cracked porcelain face under cold cyan chin-uplight.
  - `280–570 ms`: Jaw unhinges vertically `>= 48°` with glossy black cavity + choir-static 3-layer shriek.
  - `570–820 ms`: Snaps backward into dark ink-smoke particles.
- **Pass/Fail Gate:** `0.45 m` headshot legible; frame 3 (`280 ms`) proves clear veil separation + `>= 45°` jaw drop; audio within `-1.5..-1.0 dBFS`.

### 3.4 Archetype 2 — **The Spindle** (`spindle` — Long-Limb / Long-Neck Creeper)
- **Forma 3D Rust Sculpt & Rig:** `3.0 m` stretched skeletal frame, hyper-elongated double-jointed forearms and `25 cm` spider fingers, neck snapped `90°` sideways with an unnatural vertical ear-to-ear rictus grin lined with glossy needle teeth (`roughness: 0.05`), wispy matted black hair cards (`alphaTest`). `1024` face WebP + `512` ORM.
- **Dry `15 m` Audio Tell:** Rapid, dry knuckle-popping and bone-joint clicking echoing from corners/ceilings.
- **Bespoke Jumpscare Timeline:**
  - `0–120 ms`: Twin elongated spider-hands slam onto the left and right edges of the viewport bezel.
  - `120–280 ms`: Head drops *completely upside-down* (`180°` roll) from the top edge of the screen with an audible dry neck-snap.
  - `280–570 ms`: Needle-tooth jaw flares wide, trembling at `22 Hz` under harsh pale green-white uplight.
  - `570–820 ms`: Hands release and head yanks violently upward out of frame.
- **Pass/Fail Gate:** Frame 3 (`280 ms`) proves bilateral hand framing on left/right edges + upside-down inverted head from top edge; headshot crisp.

### 3.5 Archetype 3 — **The Seamstress** (`seamstress` — Blind Acoustic Hunter)
- **Forma 3D Rust Sculpt & Rig:** Gaunt hunched torso with exposed jagged wet ribs, blood-stained stitched linen eye bandages wrapped tight across upper face (dark suture threads visible in normal map), torn lip tissue revealing glistening exposed lower jaw & gums (`roughness: 0.08`), dangling thread cards. `1024` face WebP + `512` ORM.
- **Dry `15 m` Audio Tell:** Wet, rhythmic double-clicking of teeth/jaws (`click-click ... click-click`) accelerating when it hears player noise.
- **Bespoke Jumpscare Timeline:**
  - `0–300 ms`: Leans straight to `0.35 m` into the lens holding **`~300 ms` of terrifying dead-silent tension**—only a faint damp inhale puff and subtle nostril/bandage twitch while head tilts listening.
  - `300–570 ms`: Explodes without warning—jaws snap wide straight across the mic with a violent bone-shear + sub-bass peak spike.
  - `570–820 ms`: Twitches sideways and recoils into darkness.
- **Pass/Fail Gate:** WebAudio audit MUST confirm `>= 260 ms` near-silence trough before peak spike (`-1.5..-1.0 dBFS`); contact sheet shows crisp stitched eye bandages + wide jaw snap.

### 3.6 Cold-Open Cutscene Opener Sting (`client/src/cutscenes/`)
- Front-load **every map's unskippable `CS13` cold-open cutscene** with an immediate **`0–3 s` jumpscare sting**: start `0.0–0.9 s` on deceptive quiet static/darkness, fire a brief `0.85 s` signature scare from one of that map's active archetypes at `~1.0 s` (respecting Reduced Flashes), then hard-cut to the bodycam spline / live-mic arrival beat.

---

## 4. Lane 2 (Tall Subagent B) — Archetypes 4–6, Voice Comms, Dead Channel & Settings

*Owns ONLY: `client/src/horror/scares/{frame_skip.ts,hollow.ts,warden.ts}`, `client/src/assets/monsters/{frame_skip,hollow,warden}/`, `client/src/audio/{scares/{frame_skip,hollow,warden}.ts,mix*}`, `client/src/voice/`, `client/src/ui/settings*`, `client/src/ui/spectator*`.*

### 4.1 Archetype 4 — **The Frame-Skip** (`frame_skip` — `4 FPS` Jitter Entity)
- **Forma 3D Rust Sculpt & Rig:** Emaciated jagged dark-cloth silhouette with a stark, high-contrast smudged pale mask, hairline crack normal map, and asymmetric glossy pinprick pupils staring unevenly (`1024` face WebP + `512` ORM).
- **Client `4 FPS` Kinematics & CCTV Visibility:**
  - Accumulate `animAccum += dt`; update bone matrices and world visual proxy transform **strictly every `250 ms` (`4 FPS`)** while the rest of the game renders smoothly at `60 FPS`.
  - Apply an opacity/fog-blend shader curve: faint ghostly blur past `12 m` on living players' main camera, **100% razor-sharp high-contrast** on CCTV/Perimeter Cams and Dead-Cam spectating.
- **Bespoke Jumpscare Timeline:**
  - `0 ms`: Frozen pose 1 at `2.5 m` (stark silhouette).
  - `250 ms`: Hard teleport snap to pose 2 at `1.1 m` with sharp analog tape-splice pop (zero interpolation).
  - `500 ms`: Hard teleport snap to pose 3 at `0.36 m` staring dead-center with asymmetric pupils + clipped static shriek.
  - `750 ms`: Instant single-frame blink-out vanish.
- **Pass/Fail Gate:** Automated QA confirms animation pose updates strictly in `~250 ms` quantized steps while client FPS stays `>= 55–60`; mask sharp on headshot & CCTV feed.

### 4.2 Archetype 5 — **The Hollow** (`hollow` — Living-Voice Mimic)
- **Forma 3D Rust Sculpt & Rig:** Reuses living teammate uniform + bobbing wide-beam flashlight with uncanny wrong proportions (`+15%` vertical height scale, `35°` static head tilt, zero footstep audio) plus a blendable horror face overlay (`1024` WebP + `512` ORM) where human skin/eyes morph into pitch-black bleeding sockets and a split unhinged jaw.
- **Volatile Living-Voice PCM Ring Buffer:**
  - Maintain a strictly in-RAM `10.0 s` circular PCM buffer per living remote peer capturing their loudest `1.5–2.5 s` speech bursts (never touches disk or server; wiped immediately on match end/disconnect).
  - Play back slightly band-passed / `-1.5` semitone warped clips spatially from *The Hollow*'s position behind closed doors or dark alleys.
- **Bespoke Jumpscare Timeline:**
  - `0–120 ms`: Steps into frame at `0.55 m` looking disturbingly close to a real teammate.
  - `120–280 ms`: Eyes bleed pitch-black (`morphWeight 0 -> 1`) and cheekbones/jaw stretch downward unnaturally.
  - `280–570 ms`: Lunges to `0.36 m` blasting a pitch-crushed clip from the live teammate ring buffer layered under sub-bass boom.
  - `570–820 ms`: Snaps sideways out of light.
- **Pass/Fail Gate:** Contact sheet shows unmistakable facial/eye/jaw distortion delta between Frame 1 (`0 ms`) and Frame 4 (`480 ms`).

### 4.3 Archetype 6 — **The Warden** (`warden` — Heavy Corridor Sweeper & `LingerGuard`)
- **Forma 3D Rust Sculpt & Rig:** Hulking `2.6 m` surgical-aproned brute wearing a heavy welded rusted iron-grate mask with wet glistening teeth and bloodshot staring eyes clearly visible behind the bars, dragging an iron chain/bone-saw emitting subtle floor sparks (`1024` face/grate WebP + `512` metallic/roughness ORM).
- **Dry `15 m` Audio Tell:** Heavy grinding iron chain scrape + intermittent metallic clanks audible through walls.
- **Bespoke Jumpscare Timeline:**
  - `0–120 ms`: Massive gauntleted hands lunge at collar height gripping both sides of the bodycam harness.
  - `120–280 ms`: Violently yanks and rolls `scareCam` **`35°` sideways** (`z`-roll) while bringing iron-grate eyes to `0.36 m`.
  - `280–570 ms`: Welding/chain sparks burst across the lower frame + heavy `40–80 Hz` industrial sub-bass slam and guttural roar.
  - `570–820 ms`: Shoves camera downward toward the floor and releases.
- **Pass/Fail Gate:** Contact sheet proves `~35°` camera roll + visible spark particles + specular eye gleam behind iron bars; audio log verifies dominant `40–80 Hz` sub-bass peak.

### 4.4 Maxed Player Voice Comms, Auto-Walkie & Audio Mix
- **Player Voice Gain Chain:** Route every remote WebRTC peer stream through `GainNode (+14 to +16 dB linear equivalent)` -> `DynamicsCompressorNode (threshold -18 dB, ratio 6:1, attack 3 ms, release 80 ms)` -> per-player user volume trim (`0–200%`) -> brickwall safety limiter (`-1 dBFS`) so friends are always loud, crisp, and never clip.
- **Zero-Cutoff Auto-Walkie Crossfade:** Remove all distance mute cutoffs. Within `0–25 m`: clean 3D proximity spatialization (`HRTF`). Past `25 m`: smoothly crossfade (`22–28 m` ramp) into a mono walkie-talkie chain (`BiquadFilter` bandpass `420–2900 Hz`, subtle wave-shaper grit, gentle squelch tail on speech end) so squads NEVER lose intercommunication anywhere on `280 m` maps.
- **Global Mix Rebalance:** Cut ambient wind/rain/weird background noise buses by **`-70%`** (`~-10.5 dB`), keeping footsteps, dry `15 m` monster tells, and jumpscare stings at commanding foreground levels.

### 4.5 Dead Channel (`S1`, `S2`, `S4`, `S6`) & Quick Settings (`M9`, `M10`, `M14`)
- **Dead Channel (`S1`, `S2`):**
  - Remove the `!me.dead` radio cutoff so dead spectators hear the entire living squad clearly everywhere plus other dead players (`S1`).
  - Living players hear dead teammates via a distinct thin ear-radio filter (`600–2600 Hz`, low subtle static) with zero world noise (`S2`).
  - **Dead Air Hijack Arbitration:** When server sends `DeadAirHijack(dead_id, monster_id)`: play a sharp `400 ms` dissonant radio-tone warning in the dead player's ear, mute their clean ear-radio feed to living players, and route their live voice stream exclusively out of `PositionalAudio` attached to `monster_id`—turning being dead into a live psychological game (shut up or bait the monster).
- **Minimal Spectator Bar (`S4`) & Lamp Flicker (`S6`):**
  - Compact edge-anchored spectator strip: active cam player name (in their `SQUAD_COLORS` tint), HP pips, torch status, live talking icon, cycle hint (`LMB/RMB`), compact teammate list at screen edge, and `F — Flicker Lamp` (`20 s` cooldown bar) triggering `LampFlickerPing` (`S6`).
- **Quick Settings Panel (`M9`, `M10`, `M14`):**
  - One-click **Mic Input** (`navigator.mediaDevices.enumerateDevices()` `audioinput` -> live `replaceTrack`) and **Headphone/Speaker Output** (`audiooutput` -> `HTMLMediaElement.setSinkId` / `AudioContext.setSinkId` with graceful fallback notice if unsupported).
  - Per-player volume sliders (`0–200%`), **Push-to-Talk (`PTT`)** toggle + keybind (`V` default or custom), mouse sensitivity slider, FOV (`65°–100°`), invert Y-axis (`M9`, `M10`).
  - Host-only **Kick** and **Block** buttons beside each player row in Lobby & Pause overlay (`M14`).

---

## 5. Lane 3 (Tall Subagent C) — Full-Screen CCTV, Perimeter Security, Flashlights, Hiding, `M` Map & Clarity

*Owns ONLY: `client/src/world/`, `client/src/cctv/`, `client/src/lighting/`, `client/src/ui/{hud*,map*,objectives*}`, `client/src/weapons/`.*

### 5.1 Full-Screen CCTV Controls & Browser Pointer-Lock Hardening (`client/src/cctv/`)
- **Exact Control Scheme:**
  - Press **`E`** when looking at any CCTV console (*St. Jude* or *Gallows Hill*): auto-closes `M` map if open, enters **Full-Screen CCTV Mode**, and latches an `ignoreOpeningE` flag on that keydown so `CAM 01` does **not** immediately skip to `CAM 02`.
  - Inside Full-Screen CCTV:
    - **`Right-Click` (`button === 2`) OR `E`** -> Next camera (`(idx + 1) % count`).
    - **`Left-Click` (`button === 0`) OR `Q`** -> Previous camera (`(idx - 1 + count) % count`).
    - **`Esc`** -> Exit Full-Screen CCTV straight back to live gameplay.
    - **`Space`** (on *Gallows Hill*): trigger remote `6 s` pole floodlight burst on the active camera.
- **Critical Browser Edge-Case Guards:**
  - Suppress weapon fire, ADS, reload, and `contextmenu` (`e.preventDefault()`) whenever `cctvOpen === true`.
  - **Pointer-Lock `Esc` Trap Fix:** Browsers often intercept `Esc` to exit Pointer Lock via `pointerlockchange` without firing `keydown('Escape')`. Listen to **both** `keydown('Escape')` AND `document.onpointerlockchange` (`!document.pointerLockElement && cctvOpen`): immediately set `cctvOpen = false`, set `suppressPauseMenuUntilMs = performance.now() + 250` so the Pause menu **never** pops up when exiting CCTV, and re-acquire Pointer Lock seamlessly on the player's next click.
  - Display a razor-minimal corner control legend (`LMB/Q Prev · RMB/E Next · ESC Exit`) + bold `2–3` word camera label + red `MOTION` alert badge when triggered.

### 5.2 Spaced Perimeter Security (*Gallows Hill*) & *St. Jude* 16-Cam Upgrades
- **Gallows Hill 6-Pole Perimeter Security:**
  - Mount 6 widely spaced steel camera poles around the 3-ring perimeter:
    - `CAM 01` North Bridge (Outer Trench)
    - `CAM 02` South Bridge (Outer Trench)
    - `CAM 03` West Graveyard (Farmhouse Lane)
    - `CAM 04` East Farmhouse (Middle Ring)
    - `CAM 05` North Crypt Mouth (Hill Base)
    - `CAM 06` South Crypt Mouth (Hill Base)
  - Wire to a weather-beaten console inside the Ring 3 Chapel Alamo using **1 active `256×144` `8 FPS` `WebGLRenderTarget`** (when viewing desk or full-screen).
  - Visual states: crisp monochrome-green night-vision contrast, pulsing red border + audio ping on `motion_alert_until_ms`, bright volumetric beam + illuminated terrain during `6 s` remote floodlight burst, static snow + live spark particles when `sabotaged === true`, and `3 s` `F` repair prompt on the physical pole.
- **St. Jude 16-Cam Upgrades:**
  - Push camera mounts further back and widen camera FOV (`72° → 86°`) for readable full-hallway sightlines; brighten night-vision gain/contrast so monsters pop crisply against dark tile; trim labels to `2–3` words (`MORGUE ENTRY`, `ISOLATION N`, etc.).

### 5.3 Extra-Wide Soft Flashlights (Living + Dead) (`client/src/lighting/`)
- Increase `SpotLight` cone angle and penumbra by **`+60%`** (`angle` widened, soft `penumbra: 0.72`) while lowering peak hotspot intensity (`-25%`) and clamping flashlight bloom threshold so rooms read clearly without eye-strain glare.
- Apply this exact wide-soft profile uniformly to **living players, dead/dropped ground flashlights, AND spectated teammate flashlights**.
- Strictly enforce `<= 4` nearest real `THREE.SpotLight`s (local player + 3 closest); render remaining 2 teammates' beams using matching `+60%` wide soft additive beam-cone meshes (`0` extra shadow/light cost).

### 5.4 Hiding Cabinets, Shuttable Doors, Hiding Rooms & `M21` Fixes (`client/src/world/`)
- Populate Story (*Oakhaven*, *Blackwater Dam*), *Gallows Hill* Survival, and *St. Jude* Night Watch routes with:
  - **Enterable Hiding Cabinets / Lockers:** Press `F` to slip inside; hold `RMB` (or lean key) to crack door `15°` for hallway peeking; integrates directly with existing Hold-Breath & live-mic detection.
  - **Shuttable Doors:** Press `F` to slam open/shut behind the squad; pursuers must bash through (`3–4 s` loud wood/metal impacts shaking the door mesh).
  - **Compact Hiding Rooms:** Side alcoves, closets, and patient/cell rooms positioned along major transit lanes so squads can duck out of sight when haunters converge.
- **`M21` Bug Fixes:** Add proper `rapier3d` / bounding colliders to all asylum wheelchairs so players/monsters cannot clip through them; update locker and emergency crank materials so dynamic floodlights illuminate them properly.

### 5.5 Simplified Story, Glowing Objective Boxes, `M` Live Squad Map & Teammate Rims (`client/src/ui/`)
- **Ultra-Minimal UI & Simplified Story Flow:**
  - Strip all paragraphs and verbose instructions down to crisp **`2–4` word prompts** (`REACH CHAPEL`, `RESTORE FUSE`, `HOLD UNTIL DAWN`, `MASH R`).
  - Streamline Story mode pacing into intuitive linear **Point A → Point B survive-together pushes**—less puzzle friction, more tense squad movement while near-invincible haunters stalk the group.
- **Glowing Objective Boxes:** Place pulsing, translucent emissive wireframe/beacon boxes (color-coded amber/cyan, subtly visible through fog at range) directly around active Story targets and *St. Jude* paired task switches/valves so squads instantly see where to go.
- **`M` Live Squad Map:**
  - Press **`M`** to toggle a clean, translucent tactical floorplan overlay (movement/look stay live; automatically closes if `E` CCTV opens).
  - Displays: map architecture/wings/roads, **live colored teammate dots** matching `SQUAD_COLORS[0..5]`, local player directional view cone, dead teammate X markers, and **pulsing glowing objective markers**.
- **Teammate Rim-Highlights:** Add a subtle fresnel rim-light pass (in each player's `SQUAD_COLORS` tint) onto living teammates' character shaders so squads can identify friends instantly in dark hallways/forests without floating UI clutter.

### 5.6 Panic `R`-Spam Jammed Pistol Viewmodel & HUD (`client/src/weapons/`)
- Wire rifle to strictly semi-automatic (`1` trigger pull = `1` shot, `0.65 s` cycle, heavy kick) and pistol to rapid-fire capable with jam state.
- When `weapon.jammed === true`:
  - Visually lock the pistol slide halfway back, render an angled stovepiped brass casing sticking out of the ejection port, and shake the viewmodel with every `R` press.
  - Render a stark minimal centered bar (`MASH R` + progress fill `0..100%`) ONLY while jammed—strictly **reject `event.repeat === true`** on keydown so holding `R` does nothing, mirroring server `+0.075/tap` and `-0.14/s` decay.
- Expose `window.__qaSetJammed(true)` in dev/test builds for deterministic Playwright screenshots.

---

## 6. Final Integration & Automated QA Gate (MAIN Only)

After Lanes 0–3 complete, MAIN executes this complete verification checklist before committing `CS15`:

1. **Typecheck & Unit Tests:**
   - Run `tsc --noEmit` (`0` errors).
   - Run `cargo test` verifying:
     - `S2`: dead player speech emits `0` `NoiseEvent`s.
     - Dead Air hijack emits `0` `NoiseEvent`s (no monster self-aggro loop).
     - `R`-spam jam state machine: `event.repeat` / `< 40 ms` debounce rejected, `+0.075/tap` clears in `14` taps, `-0.14/s` decay drains when idle, standard reload blocked while jammed.
     - `stagger_threshold` banish timers (`20–30 s`), `Warden` `0.25×` body-shot mult, `0.4×` friendly fire, small insect `0` damage, `S6` `20 s` lamp-flicker cooldown, `MAX_PLAYERS = 6`.
2. **Performance & Bundle Gate:**
   - Run `REQUIRE_GPU=1 scripts/verify_checkstone.sh` and assert: `720p / 60 FPS`, `drawCalls < 120`, Rust `p99 < 8.0 ms`, server RAM `< 256 MB`, `<= 300 KB/s` per player, total new compressed texture payload `<= 4.0 MB`, `0` console/page errors.
3. **Playwright 6-Archetype Visual & Audio Audit:**
   - Capture **`6` `0.45 m` flashlight headshot renders** + **`6` `5-frame` jumpscare contact sheets** (`0, 120, 280, 480, 700 ms` via `window.__qaTriggerScare`) and inspect every gate:
     - *Confessor*: veil parted + `>= 45°` jaw drop by `280 ms`.
     - *Spindle*: twin spider-hands on left/right bezels + upside-down head from top at `280 ms`.
     - *Seamstress*: legible stitched eye bandages + open jaw + WebAudio `>= 260 ms` silence trough before peak spike.
     - *Frame-Skip*: `~250 ms` (`4 FPS`) animation delta confirmed while client holds `60 FPS`; razor-sharp mask on headshot & CCTV.
     - *Hollow*: clear black-eye + split-jaw distortion delta from frame 1 (`0 ms`) to frame 4 (`480 ms`).
     - *Warden*: `~35°` camera roll + visible spark particles + wet eye gleam behind iron bars + dominant `40–80 Hz` audio peak.
     - Verify **zero gun-barrel clipping** across all 6 contact sheets while weapons remain live.
   - Log `window.__qaAuditScareAudio` for all 6 archetypes (`-1.5` to `-1.0 dBFS`, zero clipping).
4. **Playwright Feature Tour Screenshots:**
   - `M` live map showing colored teammate dots + local facing cone + glowing objective markers.
   - Full-screen CCTV (`E` open -> `Right-Click`/`E` next -> `Left-Click`/`Q` prev -> `Esc` clean exit with **zero** Pause menu popup) on both *St. Jude* (16 cams) and *Gallows Hill* (6 spaced perimeter poles + floodlight burst).
   - Extra-wide soft flashlight lighting (living player AND dropped/spectated dead flashlight).
   - Panic `MASH R` jammed pistol viewmodel (angled brass casing + half-locked slide + minimal bar).
   - Hiding cabinet `15°` peek view, glowing objective box in dark fog, and colored teammate rim-highlights.
5. **Failure Isolation & Ship:**
   - If any single archetype fails its visual/audio gate, spawn one targeted short subagent to repair only that archetype and re-run its audit.
   - Write `checkstones/CHECKSTONE_15.md` with full metrics and contact-sheet paths, update `checkstones/LATEST.md`, commit cleanly, and push.
