# CS14 Worker B (client UX + audio): hand-over, not finished. Nothing committed. Worktree: this one, branch feat/cs14-night-watch.

## Done (type-checks; `cd client && npx tsc --noEmit -p .` clean except world/StJude.ts, the other builder's)
- ui/Watch.ts WatchHud: desk detection (2.2 m of [0,3.2], y>2), Q/E screen A 1..8, Z/C screen B 9..16, cams 0,0 on leaving, onCams on change only,
  desk strip (voltmeter+drain+time left, doors/lights by wing, camera names, no-picture list, what climbs), field lines (job sentence + where,
  countdown, power <25 % / out, generator cooldown, holds with names, "do it alone" on flags bit 3, gate open, lockdown progress), never the code.
  Blame stamp DOM on cue 10 (3.2 s, name). Shared `jude` object {here, shut, watch} for Hud/Prompt/StJudeSfx.
- fps/Input.ts: `desk` hook asked before grab (desk keys never roll/throw/crouch); `reloading` (Space never jumps), `armed` (Space = one `tap`).
- fps/Tap.ts: active reload state, frames counted from the R frame as combat.rs step_weapon (progress before frame k = (k-1)*DT/RELOAD_SEC),
  window TAP_AT +- (TAP_CALM..TAP_FEAR by fear)/2, grace 14 frames for refusals, +TAP_JAM_SEC on jam. Server treats shotgun like any mag: bar for all but melee.
- fps/FpsController.ts: reloadFrame(), cue 8 (own: tap.answer + vm.snap/fumble + sound; others via `where`), cue 7 jolt after SLAM_AFTER only in the booth.
- fps/Viewmodel.ts snap()/fumble(); audio/Sfx.ts sound kinds 'lock' and 'clatter' (recipes written, not listened to).
- build/BuildMode.ts: B not build mode while in a locker (holds breath).

## Not done
- ui/Hud.ts: draw `tap` (fps/Tap.ts) on the Reloading bar (window lo..hi, cursor tap.at(), "Locked in"/"Fumbled", decrement tap.after); revive bar
  in St. Jude on 4 s (p = min(1,(revive*2.5 + local overflow)/4), see server bug); dead text "a friend must fetch you with the paddles" when jude.here;
  rod kbd '1'/'2' -> settings.keyName. ui/Note.ts: close on settings.keys mapping of F and show keyName('KeyF').
- ui/Prompt.ts: NAMED texts for door_N, light_N, valve_N, key_P_N, code_N, crank_N, lever, release, generator (state from jude.watch/jude.shut),
  ring from watch.holds by interact id, fuse/drum pick-up and put-down texts (core ids 91/90).
- audio/StJude.ts: everything (stub + SLAM_AFTER). Plan: sync() fills jude.shut from shutters at DOORS/VAULT/GATE; desk speaker chain
  (HP 450, BP 1800, LP 3200, shaper) at the desk carrying monster steps/scrape near cam_NN of `ear`, dry scrape outside the glass; wing beds; cues 1-7, 9.
- ui/styles.css rules for .watch/.desk/.field/.stamp (none written: the HUD is unstyled). lobby/LobbyView.ts + Debrief.ts modes watch/lockdown.
  replay/Vhs.ts five stamp texts (shared BlameStamp lacks the keys: needs MAIN). scripts/verify/audio.mjs measurements. No live run done.

## App.ts lines MAIN must add
- `sound: (k, at) => sfx.play(k, at ?? null)` in the FpsController hooks (line 164), and `fps.where = id => avatars.get(id)?.holder.position ?? null;`

## Server / shared problems found
- sim.rs:254 sends `revive / REVIVE_HOLD_SEC` clamped to 1: with DEFIB 4 s the ring is full at 2.5 s. Send `revive / sim.revive_sec`.
- shared/protocol.ts BlameStamp lacks locked_out, dropped_bulkhead, ignored_bag, secret_basement, camped_corpse (blame.rs has them).

## Commands
- type check: `cd client && npx tsc --noEmit -p .`; build: `npx vite build --outDir /tmp/claude-1000/s/197260179669/scratchpad/dist-b14 --emptyOutDir`
- live: client/qa/lib.mjs with STATIC_DIR, SERVER_BIN=/tmp/claude-1000/s/197260179669/scratchpad/horror-cs14, DATA_DIR, DEV_ACTIONS=1.
Next step: Hud tap bar + revive, then Prompt, then StJudeSfx, CSS, lobby; then one live run.
