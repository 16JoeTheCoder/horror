# Horror Overhaul Amendment — CS08 to CS13 (2026-12-23, owner)

Merged into `MASTER_PLAN.md` and the consolidated CS06–CS13 checkstones. Schedule strictly CS08–CS13; CS13 is the final numbered checkstone.

**Engine guardrails (non-negotiable across all additions):**
- `REQUIRE_GPU=1`, `720p / 60 FPS`, `drawCalls < 120`, Rust tick `p99 < 8.0 ms`, server RAM `< 256 MB`, `0` console/page errors.
- Keep `90%+` of audio, visual glitches, rig distortions, and cutscene playback client-side triggered by compact Rust byte cues.
- Do NOT reopen `CS01–CS07`. Schedule strictly across `CS08–CS13`.

## Priority-ranked feature list and CS assignment
1. **Scarified Monster Archetypes & Close-Up Jumpscare Rigs (`CS08`).** Rebuild/augment each monster silhouette in `sculta-3d` with distinct grotesque anatomy (elongated hyper-jointed necks, asymmetric gangly limbs, matted hair cards, unique split/hollowed faces) paired with an interruptible `0.9 s` live grab-jumpscare that yanks the Bodycam straight into the monster's jaw under strobing light (`HorrorDirector` cooldown `90–150 s`, zero 2D PNG spam).
2. **Predator Monster AI & Uncanny Habits (`CS08`).** Add low-cost Rust FSM states (`< 0.2 ms` tick): beam-shy freezing/darting outside flashlight cones, coordinated decoy-flank packs (noisy door-banger + silent rear stalker), dropped lit-flashlight ambush bait, slow door-handle rattling without breaching, and fake bobbing beams carried by *The Extra*.
3. **Faulty Hand-Crank Flashlights & Squad Light Reliance (`CS08`).** Replace infinite steady flashlights with a crank-charged, mechanically unreliable beam that `HorrorDirector` asynchronously dims, flickers, or kills on 1–2 squadmates (`10–25 s`) during dread spikes; cranking or smacking the torch coaxes light back while emitting loud metallic `NoiseEvent` spikes.
4. **Ambiguous Story NPCs & Monster Bloodbath Setpieces (`CS09`).** Add Story-map survivor NPCs (reusing existing human rigs/clothing to avoid asset bloat) with opaque allegiance that dynamically branches per run: either sabotaging the squad (locking doors, ringing bells/klaxons, turning hostile) or getting ambushed and graphically torn apart/eaten by an OP monster in a live ragdoll bloodbath.
5. **Corpse Hoarding, Eyeshine & Uncanny Rig Distortions (`CS09`).** When a dead player leaves living LOS for `> 20 s`, relocate the corpse toward the nearest cave/crypt (or prop it upright behind windows/trenches) with a pooled `InstancedMesh` blood-drag trail; add angle-gated `25–50 m` flashlight eyeshine dots and `spine.scale.y` / `180°` head-snap distortions when lit.
6. **Unskippable 30s Modular In-Engine Cold Opens & Live-Mic Arrival Intros (`CS13`).** Build 2–3 system-lite `~30 s` unskippable intro variations per map inside Three.js using `CatmullRomCurve3` camera splines, existing `WorldInit` chunks, and existing rigs (zero `.mp4` bloat). Seamlessly flow into a `10–15 s` live-mic squad arrival beat displaying **caption-only scripted dialogue (no voiceover audio)** so players improvise/talk over real proximity mics until the opening scare snaps into live control.
7. **Mic-Required Queue Gate & Explicit "No Mic" Opt-Out (`CS10`).** Require an active WebRTC mic stream to ready/queue in the lobby by default; provide an explicit `"No Mic"` toggle per player that visibly flags them in the lobby and binds fallback breath-hold/emote controls.
8. **Volatile Living-Voice Mimicry, Hold-Breath Hiding & Tinnitus (`CS10`).** Keep a volatile in-RAM `10 s` client PCM ring buffer of living squadmates' short (`1.5–2.5 s`) utterances for Echo Mimics to replay warped from behind doors (wiped on disconnect). Link live mic dB inside hiding lockers to `NoiseEventBus` with a `Hold Breath` key, and add `3.5 s` WebAudio tinnitus after point-blank screams or blasts.
9. **Dishonest Minimal Bodycam HUD (`CS10`).** Keep the HUD ultra-minimal (`REC ●`, timestamp, squad count, subtle mic/battery pips) while injecting rare dread gaslighting (`SQUAD: 4/4` ticking to `5/4` when *The Extra* is `< 20 m`, frozen/reversing clock, phantom mic spikes on a dead teammate, fake `BATT 0%`).
10. **Adaptive Per-Match Monster Memory & Rare Safe-Rule Sabotage (`CS11`).** Track lightweight Rust match counters (`loudest_player`, `locker_hides`, `flare_throws`) so later waves stalk the loudest mic, check lockers first, and stomp lit flares. Cap safe-rule breaks (tripping freshly fixed breakers, CCTV/Dead-Cam asymmetric sightings) to `<= 2/match`, and stamp exact causes onto Lobby CRT replays.

## Checkstone rollout schedule (post-CS07)
| CS | Focus | Key additions |
| :--- | :--- | :--- |
| **CS08** | Monster Terror & Light Reliance | Scarified monster rigs/faces, `0.9 s` live grab-jumpscare, Predator AI FSM, faulty hand-crank flashlight. |
| **CS09** | Story NPCs & Corpse Horror | Ambiguous Story NPCs (betrayal vs. OP monster bloodbath), corpse drag/propping, eyeshine, bone-stretch. |
| **CS10** | Voice Paranoia & Dishonest HUD | Lobby mic-required gate (`No Mic` opt-out), living-voice PCM mimicry, Hold-Breath mic hiding, tinnitus, dishonest minimal HUD. |
| **CS11** | Adaptive AI & Replay Payoff | Per-match monster memory counters, rare safe-rule sabotage (`<= 2/match`), CRT Blame stamps. |
| **CS12** | Hardening & Pacing Gate | Scare-budget tuning, 3-map audio/balance pass, full `REQUIRE_GPU=1` performance lock. |
| **CS13** | Modular In-Engine Cold Opens | Unskippable `30 s` multi-variant intros per map + live-mic squad arrival with caption-only scripted dialogue. |

CS13 is the last one.
