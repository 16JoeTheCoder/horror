# CS17: Redline Sector-9 — Endless Fast-Ragdoll Zombies, 60s Infection & Navy SEAL Recon Mode

**Autonomous Execution Rules (Zero Open-Ended Questions — Every Decision Is Locked Below):**
- **2 Lanes Only (MAIN + 1 Fresh Subagent):**
  1. **Phase 0 (MAIN Only, Sequential First):** Add `shared/` contracts, wire the lobby mode option + 1 single client entry hook in `App.ts` (`client/src/zombies/entry.ts` stub), run `tsc --noEmit` + `cargo test`, update `PLAN.md`, and commit cleanly.
  2. **Lane 0 (MAIN):** Exclusively owns `server/` (only lane allowed to run `cargo test` / `cargo check`).
  3. **Lane 1 (1 Fresh Subagent):** Exclusively owns `client/src/zombies/`, `client/src/world/redline/`, `client/src/gore/`, `client/src/weapons/redline*`, and `client/src/ui/redline*`. Subagent NEVER edits `server/`, NEVER edits `App.ts` or shared registries, NEVER runs `cargo test`, and NEVER runs Playwright screenshot loops.
  4. **Final QA (MAIN Only):** Single compact pass (`tsc --noEmit`, `cargo test`, `REQUIRE_GPU=1 scripts/verify_checkstone.sh`, and strictly `6` targeted Playwright captures).
- **Reuse-First:** Extend tested `CS01–CS16` systems (`WorldInit`, `NoiseEventBus`, `WebGLRenderTarget` full-screen CCTV + pointer-lock `Esc` guard, `M` live map, `68°` FOV + murky `FogExp2`, walk-first stamina, auto-leveled WebRTC mic + `DeadChannel` + `S6` lamp flicker, `L3` post-match bill, `ScalingProfile` `1–6P`, foreground anti-clip jumpscare overlay pass, existing humanoid/crawler skeletons).
- **Asset Fallback Rule:** Use **Forma 3D Rust** if available in PATH/workspace; otherwise fall back immediately to the repo's procedural/`sculta-3d` pipeline—never pause or stall. Keep total new compressed WebP textures `<= 2.5 MB`.
- **Hard Budgets (Non-Negotiable):** `MAX_PLAYERS = 6` (`1–6P` supported), `REQUIRE_GPU=1`, `720p / 60 FPS`, `drawCalls < 120`, Rust tick `p99 < 8.0 ms` (ceiling `< 16 ms`), server RAM `< 256 MB`, `<= 35` active zombies, `<= 6` live physics ragdolls, `<= 4` nearest real `SpotLight`s (additive wide cones for remaining 2), `<= 300 KB/s` per player, `0` console/page errors, Reduced Flashes respected.

---

## 1. Phase 0 — Frozen Contracts, Exact Math & Keybind Map (MAIN Only)

Lock all constants in `shared/` and commit Phase 0 before spawning the 1 fresh subagent:

### 1.1 Lobby, End-Screen & `1–6P` Scaling Table
- **Lobby Entry:** Add `"Redline Zombies"` (`GameMode::ZombiesRedline`) to the existing Lobby mode selector; selecting it auto-locks map `redline_sector_9` and displays `1–6 Players`.
- **End-of-Match (Squad Wipe):** Endless survival runs until all players are dead/turned. Display a minimal tactical debrief + `L3` Company Bill showing: `TIME SURVIVED`, `ZOMBIES KILLED`, `OUTPOSTS ROTATED`, `INFECTIONS CURED`, `SQUADMATES TURNED`, plus instant `RETRY` and `LOBBY` buttons.
- **Exact Scaling Profile (`player_count: 1..=6`):**
  | Players | Zombie Cap Mult | Bite Shove Taps (`F`) | Med-Station Cure | Non-Infected Revive | Solo Auto-Injector |
  | :--- | :---: | :---: | :---: | :---: | :---: |
  | **1P (Solo)** | `0.55×` (cap `19`) | `3` taps | `1.5 s` | N/A | `1` charge / `5:00` survived |
  | **2P (Duo)** | `0.75×` (cap `26`) | `4` taps | `2.0 s` | `2.5 s` (`25 s` bleedout) | None |
  | **3–6P (Squad)** | `1.00×` (cap `35`) | `4` taps | `2.5 s` | `3.0 s` (`25 s` bleedout) | None |

### 1.2 Weapon, Damage & Hit-Zone Matrix (Zero Contradictions)
- **Zombie Base HP:** `90 HP` (`TurnedTeammate` = `225 HP`).
- **Rifle (Mode Override — Full-Auto + Burst):**
  - Default `FullAuto`: `0.095 s` cycle (`~631 RPM`), `30`-rd mag, `180` reserve, `2.1 s` reload, **jam-proof**.
  - Press **`B`** to toggle `3-Round Burst` (`0.095 s` intra-burst, `0.28 s` burst cooldown) for disciplined low-noise sectors.
  - Damage: **`28` Torso** (`4` shots kill; 3rd hit triggers `0.6 s` knockback tumble), **`90` Head** (guaranteed 1-tap head-pop), **`24` Leg** (`2` leg hits = `48` >= `45%` HP (`40.5`) -> instant leg shear into `LeglessCrawl` with remaining `42 HP`).
- **Pistol (Backup):** `15`-rd mag, `120` reserve, retains CS15 panic `R`-spam jam clear (`+0.075/tap`, `-0.14/s` decay, `e.repeat` rejected). Damage: `16` Torso, `45` Head (`2`-tap head-pop; 1st hit rolls `30%` `0.65 s` flinch), `14` Leg (`3` hits shear).
- **Mounted Outpost MG (4 Total, Overheat + Noise Only):**
  - Infinite linked belt, `0.07 s` cycle (`~857 RPM`), pierces up to **`2` zombies** along raycast.
  - Arc limits: `±60°` yaw from outpost outward normal (`120°` total), `-25°` to `+35°` pitch.
  - Heat: `+3.2 / round` firing, `-18.0 / s` cooling when trigger released; hitting `100.0` triggers a **`4.5 s`** hissing steam overheat lock.
  - Damage: `45` Torso (`2`-shot shred), `100` Head (instant pop).
- **Outpost Trip-Claymore:** `180` dmg in `6.5 m` forward `90°` cone (instant gore burst on up to `8` zombies).
- **Friendly Fire:** `0.4×` globally (including Mounted MG and Claymore blast).
- **Ammo Crates & Field Syringes:** Hub + all 4 Outposts hold an Ammo Crate (`F` hold `2.0 s` refills rifle/pistol + `3` red flares; **`45 s` per-player crate cooldown**). Every living player spawns with **`1` Field Syringe** (hold `F` `3.0 s` on an infected teammate to cure on the move; refills to `1` whenever the squad earns an Outpost Rotation).

### 1.3 Locked Keybind Map (Zero Conflicts With CS15–CS16)
| Key | Action in `ZombiesRedline` | Notes |
| :--- | :--- | :--- |
| `LMB` / `RMB` | Fire / ADS (or Prev / Next Cam in CCTV) | Suppressed for weapons while CCTV open |
| `R` | Reload / Panic Mash-Clear Jammed Pistol | Rejects `e.repeat` when jammed |
| `B` | Toggle Rifle `FULL-AUTO` / `3-RD BURST` | Brief 2-word HUD flash |
| `L` | Toggle Personal Tactical Rifle Laser | Default `ON` in `ZombiesRedline` |
| `F` | Interact (MG, Med, Ammo, Switches, Doors) / Mash-Shove Bite | Rejects `e.repeat` during bite shove |
| `E` / `Q` | Open Full-Screen CCTV + Next / Prev Cam | `ignoreOpeningE` latch prevents frame-1 skip |
| `Esc` | Exit Full-Screen CCTV (no Pause bleed) / Pause | Uses CS15 `pointerlockchange` + `250 ms` guard |
| `M` | Toggle Live Recon Map (live movement) | Mutually exclusive with CCTV |
| `C` / `G` / `T` | Chalk / Tin-Can Tripwire / Wipe Lens | Preserved verbatim from CS16 |

### 1.4 Shared Packets & Deterministic QA Contract
- `ZombieVariant`: `TrenchCorpse | CaveSpelunker | BarbedStrangler | GasMaskSoldier | TurnedTeammate`.
- `ZombieState`: `Prowling | SoundConverging | EnragedSprint | LungeBite | LeglessCrawl | RagdollDead`.
- `GoreEvent { entity_id, hit_zone: Head | Torso | Leg, pos: [f32; 3], dir: [f32; 3], dismembered: bool }`.
- `InfectionState { infected_until_ms: Option<u64>, biting_entity_id: Option<EntityId>, shove_progress: f32 }`.
- `NoiseHeatState { heat: f32 /* 0..100 */, hottest_pos: [f32; 3], enraged: bool }`.
- `ZoneStagnation { zone_id: u8 /* 0..4 */, pressure: f32 /* 0..100 */, tremor: bool, overrun: bool }`.
- `MountedMgState { id: u8, zone_id: u8, operator_id: Option<PlayerId>, yaw: f32, pitch: f32, heat: f32, overheated: bool, firing: bool }`.
- `OutpostHardware { zone_id: u8, floodlight_until_ms: u64, floodlight_cd_until_ms: u64, claymore_armed: bool, claymore_cd_until_ms: u64, med_cd_until_ms: u64 }`.
- **Pre-Wired Stubs:** Wire `client/src/zombies/entry.ts` once inside `App.ts` (exports `initRedlineClient`, `updateRedlineClient`, `disposeRedlineClient`) and declare `window.__qaRedline(action: "spawn_variants" | "trigger_bite" | "trigger_gore_demo" | "set_infected" | "mount_mg" | "trigger_overrun", arg?: number)` so MAIN's QA script matches Lane 1 verbatim. Commit Phase 0.

---

## 2. Lane 0 (MAIN) — Complete Rust `server/` Simulation (`server/` Only)

*Exclusive owner of `server/`. Only lane running `cargo test`.*

### 2.1 Map Zones, Nav-Grid & Exact Coordinates (`redline_sector_9`)
- Bounds: `220 × 220 m` (`-110..+110` X/Z), `2 m` nav-grid (`110 × 110` cells).
- **5 Named Zones (Cylinder radius `18.0 m` each):**
  - `Zone 0` — Central Secure Bunker: `(0, 0, 0)` (4 steel blast doors N/E/S/W, `6.0 s` zombie bash-down; 2 ceiling vent overrun spawners).
  - `Zone 1` — North Mortar Pit: `(0, 0, -72)` (MG faces North `-Z`).
  - `Zone 2` — East Timber Cave: `(+72, 0, 0)` (MG faces East `+X`).
  - `Zone 3` — South Sunken Trench: `(0, 0, +72)` (MG faces South `+Z`).
  - `Zone 4` — West Radio Pillbox: `(-72, 0, 0)` (MG faces West `-X`).
- **Interconnection Corridors (Zero Stagnation While Moving):**
  - `4` zigzag radial trenches (`4.0 m` wide) connecting `Zone 0` <-> `Zones 1–4`.
  - `4` outer subterranean cave arcs (`4.2 m` wide, radius `~80 m`) connecting `1<->2`, `2<->3`, `3<->4`, `4<->1`.

### 2.2 Unified Fast-Ragdoll Zombie FSM & Escalation Curve (`< 0.5 ms` Tick)
- **Active Target Count:** `clamp(round((10.0 + floor(elapsed_sec / 60.0) * 1.5) * cap_mult), 6, 35)`.
- **Spawn Rules:** Spawn `28–42 m` outside player LOS in trenches/outer mud/caves; during `overrun`, breach spawners emit enraged runners at `14–18 m` at `2.2×` cadence.
- **Movement:** `4.3 m/s` relentless sprint with `±0.6 m` sine lateral weave; jumps to **`5.4 m/s`** when `NoiseHeat.enraged == true`; `LeglessCrawl` = `2.4 m/s` low ankle-biter.
- **Bite-Grab & `60.0 s` Infection Countdown:**
  - At `< 1.45 m` (`3.5 s` zombie attack CD): only `1` zombie can grapple-bite a player at once (additional adjacent zombies deal `12` swipe dmg / `1.2 s` to prevent overlapping grapple locks).
  - Grapple deals `30 HP`, auto-dismounts player if on Mounted MG, fires `ScareCue(BiteLunge, variant)`, and waits up to `2.2 s` for shove-off (`F` taps with `40 ms` debounce, `e.repeat` rejected, OR teammate dealing `>= 35` dmg to attacker). Timeout deals `25 HP` and releases.
  - Sets `infected_until_ms = now + 60_000`. If already infected, subtracts `20_000 ms` (clamped `>= 3_000 ms`).
  - **Cure:** `F` hold at Hub/Outpost Med-Station (`30 s` cooldown *per station*) OR teammate Field Syringe (`3.0 s` hold) clears `infected_until_ms = None` and heals `+20 HP`.
  - **Turn at `0:00`:** Player dies immediately (unrevivable for this run), transitions into `DeadChannel` spectating (`S1/S2/S4/S6` active so dead teammates still call out flanks and flicker lamps), and spawns a **`TurnedTeammate`** (`225 HP`, `5.6 m/s`, wearing victim's exact gear/rim/flashlight, immune to leg-shear slow below `3.8 m/s`) that sprints straight at the nearest living teammate.

### 2.3 Acoustic Rage (`NoiseHeat`) & Anti-Camp Overrun (`ZoneStagnation`)
- **`NoiseHeat` Math:**
  - Inputs: Walk `+0.2/s` (capped at `15.0` from walking), Sprint `+2.5/s`, Pistol `+3.5`, Rifle `+2.2/rd`, Mounted MG `+3.8/rd`, Claymore `+40.0`, Red Flare `+8.0`.
  - Decay: `-4.5 / s` when silent `> 1.0 s`; `-1.5 / s` while firing (`0..100` clamp).
  - **Hysteresis:** `enraged = true` at `>= 65.0`; stays `true` until `<= 45.0`. Updates `hottest_pos` toward any event `>= +2.0` heat; enraged zombies converge on `hottest_pos` unless a living player enters `< 14 m` direct LOS.
- **`ZoneStagnation` Math:**
  - Occupied (`>= 1` living player within `18 m` of zone center): `Zone 0` `+1.6 / s` (tremor `~41 s`, overrun `~59 s`); `Zones 1–4` `+1.25 / s` (tremor `~52 s`, overrun `~76 s`).
  - Vacated (`0` living players): `-1.8 / s`.
  - **Hysteresis:** `tremor = pressure >= 65.0`; `overrun` flips `true` at `>= 95.0` and stays `true` until `pressure <= 35.0` (prevents boundary toe-tapping).
  - **Outpost Rotation Tracking:** Entering an Outpost (`1..4`) different from `last_outpost_id` and holding `>= 10 s` increments `outposts_rotated` and refills every living teammate's `1` Field Syringe.

### 2.4 Outpost Tactical Hardware & Rust Tests (`cargo test`)
- Pre-placed per Outpost (`Zones 1–4`, zero scrap needed): `MountedMg` (overheat only), `MedStation` (`30 s` station CD), `AmmoCrate` (`45 s` player CD), `FloodlightSwitch` (`45 s` lit, `60 s` CD), `ClaymoreSwitch` (arms mine at primary entry, `45 s` CD after blast).
- **Mandatory `cargo test` Suite:**
  1. `E12` First-Snapshot Rule for `ZombiesRedline` (`phase == Playing` includes zones, MGs, hardware, cameras, scaling).
  2. Damage/dismemberment math (`90 HP` 1-tap rifle head-pop, 2-tap rifle leg shear -> `LeglessCrawl`, MG 2-target pierce).
  3. `60 s` infection countdown, `-20 s` repeat bite penalty, Med-Station & Field Syringe cure, and `0:00` `TurnedTeammate` spawn + `DeadChannel` transition.
  4. `NoiseHeat` hysteresis (`65` on / `45` off) & decay; `ZoneStagnation` overrun (`95` on / `35` clear) & rotation syringe refill.
  5. MG overheat (`+3.2/rd`, `4.5 s` lock at `100`) & `ScalingProfile` (`1P / 2P / 6P`).

---

## 3. Lane 1 (1 Fresh Subagent) — Complete `client/` Redline Zombies, Gore, Map & SEAL Recon Polish

*Owns ONLY: `client/src/zombies/`, `client/src/world/redline/`, `client/src/gore/`, `client/src/weapons/redline*`, `client/src/ui/redline*`. NEVER edits `App.ts` or `server/`.*

### 3.1 Four Disturbing Zombie Variants + `TurnedTeammate` (`client/src/zombies/`)
Reuse existing humanoid skeleton; attach Forma 3D Rust (or procedural/`sculta-3d` fallback) head/trauma meshes using WebP `1024` face albedo + `512` ORM (`roughness: 0.78` wet mud/pale flesh vs `0.06` glossy blood/teeth/eyes; total new textures `<= 2.5 MB`):
1. **`TrenchCorpse`:** Mud-caked soldier with cracked steel helmet, half-torn cheek exposing wet yellow teeth, exposed sternum ribs through tattered coat.
2. **`CaveSpelunker`:** Hairless blue-white subterranean humanoid, wildly asymmetric dilated pupils, bloodied clawed fingers, hunched sprint posture.
3. **`BarbedStrangler`:** Coiled rusted barbed wire embedded diagonally across jaw and torso glinting sharply in flashlights.
4. **`GasMaskSoldier`:** Bloated mud-soaked overcoat, shattered gas mask with 1 cracked lens showing a wide bloodshot eye, dangling hose thrashing during sprints.
5. **`TurnedTeammate`:** Clones the fallen player's exact uniform, `SQUAD_COLORS` rim, and wide soft flashlight with a violently twitching `35°` tilted head and bloody unhinged jaw overlay.

### 3.2 Visceral Gore, `1`-Draw-Call Corpse Baking & Bite Jumpscares (`client/src/gore/`)
- **Strict 6-Ragdoll Cap -> Infinite Carnage Feel:**
  - Run `<= 6` live physics ragdolls simultaneously (violent backward bullet impulse on death).
  - Once settled (`4.0 s` or speed `< 0.15 m/s`) or when a 7th zombie dies, bake its pose into a `60`-slot ring-buffered static corpse `InstancedMesh` (**`1` merged corpse mesh with per-instance color/grime tint = `1` draw call**).
- **Hit-Zone Dismemberment & Decals (`<= 4` Total Draw Calls):**
  - `Head`: scale head bone to `0.001`, show bloody neck stump cap, burst `12` pooled arterial mist puffs + `4` bouncing gore chunks (`2` pooled `InstancedMesh` draw calls).
  - `Leg`: hide lower calf/foot, show bloody shin stump, drop root height into frantic two-arm mud-dragging `LeglessCrawl` leaving crimson drag smears.
  - Persistent Blood Decals: `256`-slot ring-buffered `InstancedMesh` (`polygonOffset` enabled, `1` draw call).
  - **Disturbing Environmental Carnage:** Reusable instanced props placed across trenches/caves/outposts—mass trench body pits, ceiling-hung cave corpses swaying via vertex shader, dead perimeter guards slumped over sandbags (rare subtle finger/leg twitch), blood-handprint bunker blast doors.
- **Variant-Specific Bite Jumpscare (`client/src/zombies/bite_scare.ts`):**
  - Renders attacking variant's face in CS15's dedicated foreground anti-clip overlay pass (`renderer.clearDepth()`, `scareCam.near = 0.05`, crimson/amber chin-uplight at `>= 0.34 m`, `vFOV → vFOV + 22°` snap; live gun never z-clips).
  - Timeline: `0–120 ms` lunging hands grab screen edges -> `120–500 ms` violent gnashing jaw + crimson wet splatter edges -> `500–750 ms` shove-off recoil.
  - 3-Layer Audio (`-1.5..-1.0 dBFS`, zero clipping): `50 Hz` tackle thump + guttural wet snarl/bone-crunch (`900 Hz–2.8 kHz`) + sharp flesh/cloth rip (`6 kHz+`). Add distant echoing cave screech swells whenever `NoiseHeat.enraged` flips true, plus subterranean rumble during `tremor`.

### 3.3 *Redline Sector-9* Interconnected Bunker, Trenches, Caves & 12-Cam CCTV (`client/src/world/redline/`)
- Build the exact `220×220 m` double-ring layout matching Lane 0 coordinates (`<= 28` merged static draw calls + `450+` instanced sandbags, timber beams, barbed-wire rims, carnage props) in murky `FogExp2` (`20–24 m` wide-flashlight visibility):
  - **Zone 0 (Central Secure Bunker `(0,0,0)`):** `16×16 m` concrete hub, 4 toggleable blast doors, 2 ceiling vent breach grates (pop open with smoke & spinning red lights on `overrun`), central **12-Cam CCTV Console**, Med-Station (`(-5,0,2)`), Ammo Crate (`(+5,0,2)`).
  - **Zones 1–4 (Outposts at `±72 m`):** Each features its sandbag/timber parapet, Mounted MG facing outward, Med-Station (glowing green cross), Ammo Crate, Flip-Switch Halogen Floodlight (emissive beam cone + lit ground, zero extra shadow light), Trip-Claymore laser-wire indicator, and a **3-Cam Adjacent Field Monitor** (Outpost cam + 2 adjacent trench/cave cams).
  - **12-Cam Full-Screen Network:** Reuses CS15 single-target `256×144` `8 FPS` `WebGLRenderTarget` + hardened `E`/LMB/RMB/`Esc` controls: `CAM 01–04` Outposts N/E/S/W, `CAM 05–08` Radial Trenches (`±36 m`), `CAM 09–12` Cave Mid-Arcs NE/SE/SW/NW (high-static subterranean night-vision showing glowing enraged eyes).
  - `tremor` shakes overhead lights + drops ceiling dust particles; `overrun` opens breach grates with red strobes (Reduced Flashes caps strobe pulse).

### 3.4 Navy SEAL Recon Feel, Weapons & Minimal Tactical HUD (`client/src/weapons/redline*`, `client/src/ui/redline*`)
- **Squad Tactical Rifle Lasers (`2` Draw Calls Total):**
  - `1` pooled `THREE.LineSegments` (`6` beams, `12` vertices) + `1` pooled `InstancedMesh` (`6` tiny hit-dot sprites). Raycast each living teammate's rifle muzzle up to `28 m` into the murky fog in their subtle `SQUAD_COLORS[i]` tint (`opacity: 0.28`). Press `L` to toggle your own beam (default `ON`).
- **Full-Auto Rifle & Mounted MG Viewmodels:**
  - Full-Auto `631 RPM` + `B` 3-round burst toggle: crisp vertical kick, brief dynamic muzzle-flash cave illumination, pooled brass ejection, punchy low-end mechanical shot audio.
  - Mounted MG (`F` mount/dismount): tripod heavy receiver, bright tracer streaks every 3rd round, emissive barrel heat glow (`0 → 100%` dark iron → cherry red), hissing steam burst on `4.5 s` overheat lock.
- **Minimal Recon HUD & `M` Tactical Map:**
  - Top-right survival clock (`12:34`), subtle fire-mode pip (`AUTO` / `BURST`), compact `NOISE HEAT` waveform (`CALM` → amber → crimson `ENRAGED`), `OVERRUN — ROTATE` alert pill (hidden until `pressure >= 60`), urgent crimson **`INFECTED: 0:59 — FIND MED`** bar + pulsing blood vignette when bitten, and `MASH F — SHOVE` during bite-grabs.
  - **`M` Live Recon Map:** Military contour floorplan showing Hub, 4 Outposts, radial trenches (solid lines), cave arcs (dashed lines), live colored teammate dots + view cones, green Med-Station crosses, pulsing red `OVERRUN` zones, and amber `NOISE` spikes.
- **QA Entry & Hooks (`client/src/zombies/entry.ts`):** Wire `initRedlineClient`, `updateRedlineClient`, `disposeRedlineClient`, and implement `window.__qaRedline` actions deterministically for MAIN's 6 captures.

---

## 4. Final Compact Verification Gate (MAIN Only)

1. **Typecheck & Rust Tests:** Run `tsc --noEmit` (`0` errors) and `cargo test` confirming all 5 test suites in Section 2.4.
2. **Performance & Budget Gate:** Run `REQUIRE_GPU=1 scripts/verify_checkstone.sh` with **`35` active zombies** asserting `720p / 60 FPS`, `drawCalls < 120`, Rust `p99 < 8.0 ms`, RAM `< 256 MB`, `<= 6` live ragdolls (with static corpse baking verified), `<= 2.5 MB` new compressed textures, `<= 300 KB/s` per player, `0` console/page errors.
3. **Strictly 6 Targeted Playwright Captures (Low Token Footprint):**
   1. Lineup of all `4` zombie variants + `TurnedTeammate` under flashlight (`0.45 m` face legibility).
   2. Bite jumpscare mid-strike (`280 ms` frame) confirming zero gun-barrel clipping + WebAudio `-1.5..-1.0 dBFS` log.
   3. Gore & dismemberment: head-pop mist/stump, `LeglessCrawl` ankle-biter, baked trench corpses, persistent blood decals.
   4. Central Bunker `12-Cam` full-screen CCTV (`E`/LMB/RMB/`Esc` clean exit, zero Pause bleed).
   5. Outpost Mounted MG firing tracers + glowing hot barrel + teammates' tactical laser beams cutting murky fog.
   6. `M` recon map with pulsing `OVERRUN` zone + `INFECTED: 0:59` crimson HUD + `NOISE HEAT` enraged bar.
4. **Ship:** Write `checkstones/CHECKSTONE_17.md`, update `checkstones/LATEST.md`, commit cleanly, and push.
