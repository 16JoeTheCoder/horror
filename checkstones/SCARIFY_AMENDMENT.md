# Owner's amendments, verbatim (2026-12-22)
Owner's order: "DO NOT interrupt CS04, finish and commit CS04 cleanly first." / "postpone all tasks to cs06+ above cs06" / "finish cs05 then add these". Never pause unless the owner says "pause at next checkstone".

## Amendment 1: Scarify (was written for CS05-CS08; everything moves to CS06 and later)
**Hard Engine Guardrails (Apply to ALL Additions):**
- Keep `90%+` of shaders, whispers, peripheral glimpses, and death-grab choreography **client-side**, triggered only by tiny Rust `HorrorDirector` byte cues (`ScareCue`, `SilenceWindow`, `PerchDrop`, `DeathGrab`, `Yoink`).
- Strictly preserve `p99 < 8.0 ms`, `< 256 MB` RAM, `drawCalls < 120`, `60 FPS` at 720p (`REQUIRE_GPU=1`), `0` console/page errors, and zero-overlap Worker A/B file ownership.

### 1. Bodycam Lens, Lighting & Diegetic HUD Overhaul (Worker A + Worker B)
- **Pitch-Black Outer Contrast:** Cut ambient/hemisphere fill ~70%, darken sky/fog to near-black, pull `FogExp2` tighter, and boost narrow flashlight hotspot + harsh specular so outer woods read as terrifying silhouettes while faces/monsters pop violently inside the beam. Strobe player flashlight (`3-6 Hz`) when a monster closes `< 10 m` during high dread.
- **Chest-Cam Post-FX Pass:** Add crushed blacks, cold desaturated AXON-style grade, mild wide-angle barrel curve, subtle edge chromatic aberration, dynamic sensor grain (heavier in dark shadows), highlight bloom on muzzle/sparks/lightning, and `120 ms` stark white-blue backlight silhouettes on lightning strikes.
- **Diegetic HUD Cleanup:** Hide the right-side keybind wall behind an `H` toggle (off by default); shrink/mute HP & ammo into subtle low-opacity Bodycam metadata (relying on `V` mag-check); replace the cartoon jagged blue lightning screen border with live 3D electrical arcs/sparks directly on the iron pipe mesh + subtle lens static glitch + buzzing audio.
- **Viewmodel Pose:** Bend the stiff straight left-arm mesh at the elbow to properly support the rifle handguard/pipe and refine chest-cam weapon framing.
### 2. Quiet Dread Audio, Whispers & Earned Jumpscare Budget (MAIN + Worker B)
- **Director Scare-Token Budget (Rust `HorrorDirector`):** strict anti-spam pacing: non-lethal micro-scares require `>= 18 s` of quiet dread + `fearLevel > 0.45` and lock a `90-150 s` per-player cooldown. **Zero 2D PNG jumpscare spam.**
- **Dead-Silence Pockets:** Director schedules `15-25 s` pockets ramping ambient wind, rain, and crickets down to `0 dB`, leaving only ragged player breathing and footsteps before firing a hyper-close spatial cue (snapping twig, wet breath, metallic knock, or sudden blackout).
- **Omnidirectional Binaural Whispers (Client `THREE.PositionalAudio` HRTF):** whispers/breathing `0.4 m` behind the player's left or right ear (procedural breathy synthesis blended with rare quiet warped clips from the Echo Mimic peer voice buffer). Audio **cuts off instantaneously** if the player whips the camera `> 90 deg` toward it.
- **Phantom Trailing Footsteps:** When an isolated player stops moving in quiet dread, play `1-2` extra damp footsteps `0.4-0.6 s` after they halt.
- **Dead Air Amplification:** Keep Dead Air routing dead spectators' live mics through the nearest monster so spectator warnings ("BEHIND YOU!") erupt directly behind the last survivor's neck.
### 3. Physicalized 3D Jumpscare Death-Grabs (base + CS07/CS08 signatures, MAIN + Worker A + Worker B)
- **1.4s Lethal Chest-Cam Grab:** On lethal monster hit, lock the victim's Bodycam to the monster's 3D grab socket, physically yanking the lens into its jaw under strobing flashlight glare, overdriven audio clip, and glass-crack/blood splatter, before releasing the camera straight onto the falling ragdoll -> Corpse-Cam -> Dead Air.
- **Per-Monster Signatures (CS07/CS08):** Shrieker: violent head-yank spin into screeching jaw. Whisper-Lurker: silent pale hand clamping over the lens, slipping open for a close-range jaw flash. Echo Mimic / The Extra: smiling warped teammate face distorting mid-grab while playing a glitched voice clip. Story Bosses: heavy slam-lift crushing the lens into mud.
### 4. Peripheral Scares, Predator Stalking & Vertical Threats (MAIN + Worker A + Worker B)
- **Peripheral Lens-Edge Darts:** `180 ms` dark silhouettes strictly in the outer `15%` of the Bodycam FOV behind tree trunks/doorframes that vanish instantly when aimed within `15 deg`, plus rare (`1-in-12`) door-crack/window eye peeks in CS07/CS08. [Dropped by amendment 2, item 1]
- **Uncanny Predator Rig States:** Stalkers peek halfway behind trees and freeze when aimed at before erupting into a sprint; **The Extra** keeps its head locked `180 deg` staring dead into the nearest player's bodycam even while replaying a path away from them.
- **The "Tree-Line Yoink" (Reuse Carry Physics):** Allow Stalkers/Brutes to grab an isolated player and sprint backward into pitch-black woods (`12-14 m/s`) while their live proximity mic Doppler-fades; give teammates a `6 s` window to shoot the monster and force a comedic ragdoll drop.
- **Static Canopy & Ceiling Ambush Nodes (CS06-CS08):** Pre-bake static vertical perch coordinates (pine branches in Camp/Story 1; ceiling pipes/vents in Story 2) inside `WorldInit`. Server only flips `Perched -> Dropping` (zero 3D pathfinding cost); client emits falling bark/plaster dust + wet overhead breathing tells right before the drop attack.
### 5. The Comedy Snap: High-Fear Panic Sabotage (MAIN + Worker B)
- Above `fearLevel > 0.75`, trigger rare (`~10-15%`) physical panic fails: [RNG dropped by amendment 2, item 1]
  - **Reload Mag-Fumble:** drops the magazine into the mud with a loud metallic clatter + panicked gasp + `1.2 s` scramble.
  - **Backward-Sprint Faceplant:** sprinting backward over corpses/roots triggers a `1.1 s` bodycam ragdoll stumble right in front of teammates.
### Execution
Update MASTER_PLAN.md (and the CS briefs) with explicit Worker A / Worker B / MAIN path ownership and verification checks (`drawCalls < 120`, `p99 < 8.0 ms`, screenshot diffs proving dark-forest dread contrast + HUD cleanup). STORY_BIBLE.md where needed. Commit the plan update cleanly on its own.

## Amendment 2: after CS06 commits cleanly, CS07-CS11 only, without re-opening CS05/CS06
Replace cheap/scripted horror tricks with grounded experiential systems (keep `p99 < 8.0 ms`, `< 256 MB` RAM, `drawCalls < 120`, `60 FPS` at 720p):
1. **No Fake Hallucinations or RNG Fails:** Remove/skip fake client-only shadow darts and RNG mag-fumbles. Make scares physically real (monsters test locked doors, slam shutters, and cascade-kill lights `0.4 s` apart before breaching) and make clumsiness player-caused (reloading mid-sprint drops the mag; backward sprinting only trips on real corpses/limbs/crates).
2. **Interruptible Live Death-Grab (CS07/CS08):** `0.9 s` live physical lift with hot mic + blind hip-fire panic shots; teammates shooting the monster during that window force a ragdoll drop save.
3. **Diegetic Light & Two-Handed Objectives (CS07/CS08):** noisy hand-crank flashlight recharge (emits `NoiseEvent`), throwable hissing red flares, and two-handed heavy objective items (fuel/fuse cores drop on flinch/damage, forcing escort play).
4. **Physical Item Toss (CS08/CS10):** lightweight toss action for flares, spare mags, and medkits using pooled physics projectiles.
5. **CRT "Blame" Stamps (CS11):** burn exact server-verified wipe triggers (scream dB, friendly fire, lightning pipe, sprint-drop mag) onto the Lobby CRT Found Footage overlay.
