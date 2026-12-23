# CS14 playtest: Night Watch at St. Jude, opening film, Camp Endless

Build: branch feat/cs14-night-watch, client/dist and release server as found. No source edited, no rebuild, nothing committed.
Browser: headless Chromium on the RTX 3060 (ANGLE gl-egl, hardware). Each run used one human (Paul, 1280x720) and bots (Ines, Tomas).
Scripts: qa/cs14/*.mjs. Logs: qa/cs14/nw_log.txt, rc_A_log.txt, rc_B_log.txt, co_log.txt, cc_log.txt.

Frame pace: desk with both screens on, median 16.7 ms, p95 16.8 ms (60 fps, hardware GPU), 52 draw calls, 235k triangles (qa/cs14/fps_desk.mjs). No ticket.

## Tickets

### T1 [P1] Opening film never plays with OPENING=1
- Steps: start the server with OPENING=1. Load the page. Create a room, Start match (Pinefall, then Camp Endless in a second run).
- Expected: the opening film plays before or at the start of the first match.
- Actual: 4 runs, none showed a film. Menu was the usual campfire menu at load (co_01_menu.png, co_02_film_t9.png, nine seconds of samples). After Start match, the bodycam HUD was on screen at +0.5 s (fp_start_1.png, co_05_camp_start.png). The DOM had no video element. Camp Endless at 0.3 s and 3 s showed gameplay only (ce_1_start_300ms.png, ce_2_start_3s.png).
- Caveat: I did not read the film trigger, so it may be tied to a different entry point or to a first-time flag. The reproduction is what I saw.
- Evidence: qa/cs14/co_01_menu.png, qa/cs14/co_05_camp_start.png, qa/cs14/ce_2_start_3s.png

### T2 [P1] Gate opened: "run east to the yard" does not decide the win
- Steps: Night Watch at St. Jude (dev map_watch, watch_open). One human stands still at the desk, does not move.
- Expected: the objective "Run east through wing B to the yard" decides the win, or the text is changed to say the timer is the win.
- Actual: twice, the 1:13 timer ran out with the player still at the desk, and the match ended as a win: "The sun came up. Won. St. Jude, Night Watch, 1:19 on tape." Nobody reached the yard.
- Caveat: I did not test reaching the yard, so I cannot say whether the yard is checked at all.
- Evidence: qa/cs14/rc_B1_b_t60.png (0:15 to go), qa/cs14/rc_B1_b_t80.png (debrief), qa/cs14/rc_B2_b_t80.png (second run)

### T3 [P2] "Your record" text clipped at the bottom of its card
- Steps: finish a match and reach the lobby.
- Expected: all four lines of the record card show.
- Actual: the last line ("revives, 0 jams") is cut by the card's bottom edge at 1280x720.
- Evidence: qa/cs14/rc_B1_b_t80.png

### T4 [P2] Settings panel: the Done button sits under the bottom edge at 1280x720
- Steps: lobby, click Settings at 1280x720.
- Expected: the footer button (Done) is fully visible, or the panel fits the screen.
- Actual: the panel scrolls (scroll height 739 px, client 686 px). Done is at y 688 to 732 in a 720 px viewport, so the bottom half is off screen until you scroll. The panel is clipped at the bottom edge.
- Evidence: qa/cs14/st_1_after_click.png (measured with qa/cs14/settings_fit.mjs)

### T5 [P2] Desk: the rifle hides part of CAM 09 and the PA panel
- Steps: Night Watch, dev tour_0 (desk), no movement.
- Expected: the held weapon stays clear of both monitors and the PA panel.
- Actual: the right side of the rifle covers the left third of CAM 09 and the top of the PA box, and it is the same in the first and the lockdown desk shots.
- Evidence: qa/cs14/nw_01_desk_both_screens.png, qa/cs14/nw_17_lockdown_20s.png

### T6 [P2] Blackout: the basement is nearly black and the generator is hard to find
- Steps: Night Watch, dev watch_dark, then tour_10 to the generator.
- Expected: the blackout is frightening but a player can find the generator.
- Actual: the blackout frame is near black except the torch spot. The generator is a small green box with a red reticle in red light. I could not see a crank prompt in the frames because the player was about 6 m away. Both the blackout and the generator shots are dim.
- Evidence: qa/cs14/nw_09_blackout.png, qa/cs14/nw_10_generator.png, qa/cs14/nw_11_downed.png

### T7 [P2] Match restarted once with no debrief (not reproduced)
- Steps: Night Watch session 1: watch_open, wait about 15 s, then the lockdown flow (watch_down, heal, watch_open).
- Expected: after the gate, the debrief appears (T2).
- Actual: once, the gate was at 0:53 and then the next frame showed "0 of 3 jobs done", the REC clock reset to 00:00:03, and no debrief. Two clean runs (T2) did show the debrief. I do not know which step caused the reset, and I did not reproduce it.
- Evidence: qa/cs14/nw_14_debrief.png (0:53), qa/cs14/nw_15_lobby_last_call.png (new match)

### T8 [P3] Teammate name tags show through walls
- Steps: Night Watch, dev tour_4 and a look at the wing B wall.
- Expected: name tags hide behind walls.
- Actual: "Ines" and "Tomas" float on a wall plate about 10 m away, with no line of sight to the teammates. I did not check where the bots stood.
- Evidence: qa/cs14/nw_04_crank_and_shut_door.png

## What I could not test
- Dying and being revived at St. Jude: no dev action to down the human there, and bots do not revive. The downed screen works at camp (qa/cs14/sg_2_fired.png: "You are down", 34 s to yell for help).
- Phone, register note in the morgue, job completion, and the generator crank: the phone prompt and caption showed (nw_05, nw_06), the register was not reached (I only turned to it), and the job and crank were not completed.
- The lockdown map beyond the first minute: the lockdown run started a new match and showed the desk (nw_16 to nw_18). CAM 09 shows "NO SIGNAL" in lockdown, which may be intended.
- The Matriarch: the figure by the WELCOME sign at camp (co_06, ce_3) is not confirmed as the Matriarch. The dev kind name was a guess.
- The shotgun: not in the camp loadout. Key 4 is listed as "Shotgun" in Settings, but pressing 4 kept the rifle. I did not find a pickup.
- Sound and voice: not judged, no audio capture.
- The runtime log first line was not checked: no runtime log was produced by my scripts.

## Answers
T1 fixed, with a test and a gate check. T2 text fixed: at dawn whoever is alive has won, running only ends it sooner. T3, T4, T5 fixed. T6 stays: the text says where the generator is, and the dark is the point. T7 no bug: the picture shows the lockdown the script had started. T8 stays: a squad finds each other by name up to 30 m.
