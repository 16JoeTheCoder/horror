# CS07 + CS08 playtest: Oakhaven (story1) and Blackwater Dam (story2)

Worktree: CS08 (qa/cs08 only; no source edits).
Scripts, logs and screenshots stayed on the test machine.

## Renderer and frame rate
- First line of the run log (oak_log.txt, bw_log.txt): `renderer ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL ES 3.2) hardware`
- Steady state on the hardware GPU: 60.0 to 60.3 fps, worst frame 17 ms in nearly every 3 s window. Monster spawn and mule: one 33 ms frame, 59.7 fps.
- Draw calls 28 to 40 and 120k to 340k triangles per view, 63 shader programs, no shader compiled late.
- Startup: in 4 of 6 early 3 s windows I saw 44 to 55 fps (worst frame 33 to 67 ms). A clean sample every 0.5 s from match start (startfps_run.txt) gave 58 to 62 fps. Not filed; watch it.
- Console errors: 0 in every run (q.errors empty).

## Verdict: Oakhaven (story1, pinefall)
- Frightened: the Brute's grab close-up (teeth, cracked-glass overlay, red tint; oakmon2_21_grab_moment.png). The night village with the lit cabin window. The red "You are down" screen with the bleed-out count (oak_05_parson_house_door.png). A Brute at 12 m on the lawn is clearly a monster (oakmon2_10_brute_12m.png).
- Did not frighten: the Shrieker, Lurker and Mimic at 12 m read as small posed figures (oakmon2_10_*). The Crawler is a faint blob (see ticket 2). The dispatch lines are wry ("It was not quiet for your benefit"), and they land as jokes right after tension beats.
- Objectives read correctly ("Find out where everybody went...", "Find the parish radio in the PA shack"). Mule prompts correct ("Get off", "Take the wheel"). Rifle and pistol hands and iron sights look right (oak_12, oak_13, oak_10_*_sights).

## Verdict: Blackwater Dam (story2, site09)
- Frightened: the locker interior, slatted with blood stains, with "Hide in the locker" and "Step out" prompts (locker_10_after.png). The security room screens with the "Hold to speak over the PA" prompt (bwrun_07_screens.png). The lift count, "Everybody into the cage. Then the switch" and "Send the cage up" (bw4_02, bwrun_11_switch.png).
- Did not frighten: the turbine hall and mine are very dark; the readable parts are the prompts. Dispatch lines are jokes ("The dam is rated for vehicles, not for running"; "Somebody else already is"). No monster was seen on this map: the Lurker I spawned in town was not visible in the dark.
- Objective chain works: keycard, morgue code (shift logs readable), crest terminal, PA, breaker, core into the lift slot with F (stage moves to "lift"), 35 s timer. Stage order confirmed with real keys in core2_log.txt and bwrun_log.txt.

## Tickets
[P2] Grab gives no instruction and a solo wipe ends the stage / Steps: solo, spawn_brute, walk into it and let it take you (oakmon2_log.txt). / Expected: on-screen text on how to break free (grab.rs: 60 damage from anyone, 0.9 s), and a clear reason why a solo player wipes. / Actual: the grab close-up has no text (oakmon2_21_grab_moment.png); after 8 key and click inputs "Paul went down" and "Nobody was left standing. The stage starts again." (oakmon2_22_struggle.png). / Evidence: qa/cs08/oakmon2_21_grab_moment.png, oakmon2_22_struggle.png. Confirm the solo restart is intended.
[P2] Crawler at 12 m is unreadable at night / Steps: Oakhaven, tour_1 (village street), default light on, spawn_crawler. / Expected: a Crawler 12 m away is visible enough to be a threat. / Actual: a faint blob; Brute and Mimic are readable (oakmon2_10_crawler_12m.png vs oakmon2_10_brute_12m.png). / Evidence: qa/cs08/oakmon2_10_crawler_12m.png.
[P2] Grenade dust hides the timber tunnel for 8 s+, rock not seen / Steps: Blackwater tour_8, stand at (66,-48.5), aim at (66,-4,-56) as client gate does (yaw pi, pitch -0.36), throw X. / Expected: a visible rockfall, dust that clears. / Actual: flash, then grey haze that still fills the view after 8 s; the rock is not visible in any frame. The earlier aim (pitch from the floor) threw short and showed no dust. / Evidence: qa/cs08/collapse_11_after.png, collapse_14_after.png, collapse_01_throw_b.png. Needs a human look.

## Checked and fine
- Doors: a cabin door and the butcher shed door open and close from outside and from inside (trap_log.txt; trap_b_closed_inside.png, trap_c_reopened_inside.png). Not a trap.
- Locker: one F enters, one F leaves (locker_log.txt).
- Mule: F boards, the Mule drives, F gets off (oak_log_run2 "ok" lines).
- Trolley: pushed 7.4 m by walking into it (bw2_log.txt).
- Lift: in stage order, the cage held everybody still, 0.00 m movement over 32 s (bw4_log.txt).
- Torch: T toggles the light; the light is ON at start (torch_log.txt). My first monster pass turned it off by mistake (oakmon_log.txt, redone as oakmon2).

## Could not test or only partly
- Multiplayer: solo only, no second player, no voice, no squad grab.
- Oakhaven: only 2 houses entered (cabin, butcher shed). The waiver house and parson house were not entered: walks into the walls stopped, and a "You are down" screen appeared at the parson door (cause not found). The PA shack radio, the cores, the sluice, the causeway and the bell were not reached. Water: walked from the quay for 5 s, feet stayed at y 0; could not confirm entering water.
- Mule crash into a solid: drove 3.5 s, no clear crash seen.
- Blackwater: no monster seen; the spillway, the blast door and the road out were not reached; flare vs Lurker, locker with a monster near, collapse by rock check were not confirmed.
- Frame rate on the full horde was not measured here (maps.mjs owns that gate).
- Playing time: about 5 minutes of real input per map, plus dev jumps. The dev jumps used: tour_N to cross long distances, map_site09 to start story2 (the lobby only offers Story, which starts at Oakhaven), stage_clear once in the lift test, spawn_*, mule, heal, clear_enemies.

## Harness notes (not game bugs)
- The mouse cannot leave the 1280x720 viewport, so turns past about 2.7 rad are set on input.yaw after a recentre. Disclosed in play8.mjs.
- Straight-line steering walks into house walls; stuck walks were retried and then abandoned, which is why many walks failed. Those are not game findings.
- The `.prompt` DOM text read is often empty while the prompt is visible in the frame; prompts above are judged from screenshots.

## Answers (MAIN)
- Grab: a drag now says what to do, to the victim and to the others. The solo wipe restarting the stage is intended.
- Grenade dust: thins about twice as fast and is gone after 6 s instead of 10 s. Checked by reading the curve, not by eye.
- Crawler at 12 m: left as it is. Darkness is meant to hide it, and CS09 gives every monster eyes that shine back in a torch.
- Found on the way: the lobby never offered chapter two. It does now, and winning Pinefall selects it.
