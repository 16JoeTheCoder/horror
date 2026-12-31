# CS19 briefs

Read `CLAUDE.md`, `checkstones/CS19_ARCH.md` (it decides), `checkstones/CS19_ART_GUIDE.md`, `STORY_BIBLE.md`, then your lane here. The contracts are already in the code: wire types, knobs, design entries and stubs that compile. Fill in the stubs.

## For everybody
- Work in `/home/main/Documents/horror`, on the files of your lane and no others. Others work beside you in the same tree right now. Never `git commit`, `stash`, `checkout`, `reset` or `clean`. What you need changed elsewhere (a hook, a field, a knob) goes into your hand-back as an exact patch; until then build round it.
- The tree must compile whenever you save: write a file whole. If somebody else's file does not compile, wait a minute and try again; do not fix it.
- Read-only for everybody: `tools/rig/**`, `client/public/assets/characters/**`, `shared/**`, `server/src/{protocol,sim,room,tune,design,combat,constants}.rs`, `client/src/App.ts`, `client/src/horror/events/types.ts`.
- Every heavy job through `gdq`, see `CLAUDE.md`. Keep commands short: run independent parts side by side, and aim for about a minute each.
- Rust: `CARGO_TARGET_DIR=/home/main/Documents/horror/server/target/lane_<yours>`, e.g. `cd server && CARGO_TARGET_DIR=$PWD/target/lane_1a GDQ_PROJECT=horror GDQ_CLASS=cpu gdq exec cpu -- cargo test --test companion`. Zero warnings.
- Client: `cd client && npx tsc --noEmit`; build to your own folder: `npx vite build --outDir ../qa/logs/dist_<lane> --emptyOutDir` (both through gdq cpu). Browser: `REQUIRE_GPU=1 SERVER_BIN=/home/main/Documents/horror/qa/logs/bin/horror-server STATIC_DIR=/home/main/Documents/horror/qa/logs/dist_<lane> GDQ_PROJECT=horror GDQ_CLASS=webgl node scripts/gdq-render.mjs <your script>`. Copy how `scripts/verify/maps.mjs` and `client/qa/lib.mjs` boot, join, use dev actions (`map_pinefall`, `tour_N`, `spawn_<kind>`, `cue_<id>`, `calm`, `strike`) and take pictures at 1920x1080. Your scripts and pictures go to `qa/logs/<lane>/`, which git ignores.
- Style: this code base is dense and commented in plain sentences that say why. Match the file you are in. No new npm or cargo dependency. No TODOs.
- Look at every picture you take yourself, and say what is wrong with it before you say what is right. "It compiles" is not evidence.
- Zero console errors, zero warnings, no shader compiled during a match.
- Hand back: what is done, what is not, patches you need, measured numbers, paths of the pictures you looked at, tests with their result lines.

## 1a Companions (`server/src/{senses,companion}.rs`, `server/tests/companion.rs`)
Section 2. `senses::scan` makes percepts; `Companions::tick` pushes one `InputFrame` (increasing `seq`, `.sanitize()`) a tick into `sim.players[i].queue`. `Room` calls both already (`accompany`). In a story they keep the gun slung (`weapon_slot: 5`) until something is wrong.
- They follow at 3 to 6 m, not in your face and not in a doorway, look where you look and sometimes behind, crouch when you crouch, put the torch out when you do, open doors by F like anybody, pick up and carry a fuse core if nobody does, press F at what the goal wants, hold the pump, revive, drag a downed friend out of danger, hide in lockers when hunted and near one, throw a flare to get a friend free, run and then lose their nerve. A bot stuck for 2 s tries something else; one left more than 45 m behind walks back by itself.
- They never win for you: a goal starts to interest them only 20 s after the squad has stopped going for it.
- They are wrong in human ways: late, loud, looking at the wrong tree, trusting a Mimic.
- Callouts (`GameEvent::Callout { by, key }`), keys: `see` `heard` `behind` `friend_wrong` `help` `reload` `down` `coming` `safe` `lost` `core` `here` `scared` `joke`. At most one in `tune::get(T::BotTalk)` for all of them together.
- Tests: they reach the first note of Pinefall behind a player who walks there; revive somebody; do nothing about a monster behind a wall; are fooled by a disguised one; a source test that `companion.rs` contains neither `enemies` nor `.list`; one person and two companions still measure as one person; the wipe rule; the lift leaves without a companion; people take a companion's place in a full room; at most six rays a tick each.

## 1b Hosts and tape (`server/src/{tape,drone,toys}.rs`, `server/src/enemies.rs`, `server/src/enemies/**`, `server/tests/{tape,widow,company,haunters,monsters,toys}.rs`)
Sections 1 (server part), 3, 4 and the survivors of 6.
- `tape.rs`: takes come from `sim.noise` (a shot, a loud voice, a scream) and are never pushed by other files. `scream` is called by the traps already. Every echo is also a `NoiseEvent` with source 0. Note that `sense` ignores noises without a living source today: hosts that come to noise must come to an echo too, to its place, without learning who anybody is. A Mimic or the Hollow plays a take from where it waits.
- `drone.rs`: jam, battery (falls while watched, 90 s, comes back twice as slow), swat. It never says what or where.
- `react.rs`: `e.def.gun`. Reactions run on state the enemy keeps (add a field to `Enemy`), not on timers elsewhere.
- `widow.rs`: section 4 exactly. It joins the pool only on maps with trees and only when `DESIGN.archetypes[..].woods`, one per match, spawned between trunks 24 to 40 m from the squad, never in view. `pick_off`, `den`, `haunters_return`, `lie_in_wait` and the closets have to leave it alone. Its state on the wire: `Stalk` = it is a tree, `Chase` = it takes a step (0.35 s), `Windup`, `Grab`, `Recoil`. Grab through `grab.rs`. The existing pool sizes and chances of the six stay as they are.
- Survivors (`npc.rs`): one to three by seed on Pinefall (keep Wade; give the others names and places of their own: chapel crypt, boathouse end of the causeway, village house), each really a person or a Mimic. All the tells of section 6. `NpcState::Cower` is the duck. No field and no event says which.
- Tests for every rule above, and: 35 hosts with a Widowmaker still tick under 2 ms.

## 2a Woods (`client/src/world/**` except `world/props/**`)
Section 5, points 1, 2, 3, 5 and the five beats. The most important lane: the first picture of Chapter 1 has to look like a film.
- Order: fog and moon, sky, trees, ground and grass, then light the five beats: the fire at arrival, the trench mouth, the ossuary, the pump house in floodlight, the causeway in moonlight.
- Fog: `Forest.ts` (`haze`, `THICK`, `NIGHT`). Cold blue-grey, lighter than a trunk, brighter towards the moon and near the ground. Black shapes at 10 to 30 m. Dark is still dark: the ground in front of you without a torch is readable only as shapes.
- Trees keep the server's place, radius and height. Tall pines and firs with bare lower trunks, broken branches, crowns of alpha-tested cards (paint the branch texture on a canvas or take a CC0 scan from the scans lane), some dead ones. No cones. Undergrowth of ferns and saplings, only looks.
- Grass: clumps of tapered bent blades, wind in the vertex shader, dense near paths' edges, none on paths, nothing past 26 m. Never big triangles.
- Budget on the tour at 1080p with everything: 110 draw calls, 520k triangles, 60 fps. The same number of lights as today. The other maps (camp, site09, endless, st_jude, redline_sector9) must look as good as before or better: take their tour pictures before and after.

## 2b Drone, hands, lobby, the sound of the tape (`client/src/{drone,ui,lobby,fps}/**`, `client/src/audio/tape/**`)
Sections 1, 3 (sound) and 7.
- `drone/Drone.ts` is a `Feature` (`key` gets `KeyM` before the paper map does; return false when there is no drone or it is down, and the paper map opens as before). `stage.pass`, `stage.forest`, `stage.cut` are there for you. `client/src/cctv/HillFeed.ts` shows what to hide and what to restore. Tell the server with `ClientMsg Drone { open }`.
- Overlay type: beacons and players only. Drag a box or use the wheel to zoom, click a marker to fly there. It has to look like military thermal-lowlight footage and work at once without a word of help.
- Slung hands: `Input.weapon` may be 5 (`HandSlot`). The key of the gun in the hand puts it away; the trigger or a number draws it. A story begins with 5. In `Viewmodel`: torch held low at the left edge, right hand free and mostly out of the picture; nothing in the middle. Other players: gun across the back (`me.slung` in the avatar needs a patch in `client/src/entities`: hand it back).
- Lobby: `Company 0 1 2` beside the modes (`LobbyBots`), grey in Sector-9; companions marked in the squad list only. Almost no words.
- `audio/tape`: `scream` and `echo`. One tape chain: wow, flutter, band-pass, hiss, a click at the end. Voices from the voice bank as `mimic_broadcast` does it, else the whisper; a scream from a synth by seed, the same for `scream` and its echo; shots from the weapon's own sound. `callout` events: a short caption with the name and one of three lines for each key of lane 1a (`help` and the like), at most eight words. Never a caption over another one.

## 2c The Widowmaker (`client/src/assets/monsters/widowmaker/**`, `client/src/horror/scares/widowmaker.ts`, `client/src/audio/scares/widowmaker.ts`, `tools/sculta/haunters/widowmaker*`)
Section 4. Placeholders re-export the Warden: replace all three. `tools/sculta/haunters/README*`, `hollow_sculpt.py`, `warden*` and `client/src/assets/monsters/{hollow/kit.ts,warden,spindle}` show the whole way from sculpt to model, face, puppet and scare.
- 3.4 m. Standing with its arms up it reads as a dead tree at 15 m in fog: forked, thin, still, bark. Then you see the wet hide stretched over split timber, too many elbows, and a human face sideways in the hollow of the trunk, low down. No comedy in the body.
- State `stalk` = perfectly still (one branch creaks now and then), `chase` = one step in 0.35 s that looks as if frames are missing, `windup` and `grab` = it folds over you like a cage, `recoil` = it burns and splits.
- At most 3 draw calls and 25k triangles, textures 1024 WebP. Scare 820 ms in the way of the others, with `gentle`. Voice: `sting`, `tell` (a creaking bough, no wind), `pain`.
- Pictures: at 6, 15 and 28 m in Pinefall's fog, the face from 1 m, the scare at 0, 120, 280, 480 and 700 ms.

## 2d Scans and props (`client/src/textures/**`, `client/src/world/props/**`, `client/public/assets/world/**`, `tools/sculta/world/**`, `ASSET_LICENSES.md`)
Section 5, point 4, and the landmark props.
- AssetHub (MCP tools, project `horror`): forest floor, mud, gravel, wet pine bark, dead bark, mossy rock, old masonry, weathered planks, corrugated or rusted metal, damp plaster. CC0 only (Poly Haven, ambientCG). Unpack each download into its own new folder outside the repository and run Python on them only with `-I`.
- Convert to 1024 WebP: albedo, normal (OpenGL Y), and height with roughness, in exactly the packing that `generate.ts` fills. They replace the pixels of the existing slots when they arrive; the same shader, the same program key, no recompile, the generated ones stay as the fallback. At most 9 MB on the wire together, loaded for the map that needs them. Tame the contrast and hue so that all of them belong to one wet night.
- Props for Pinefall: a rowing boat, an old well, a hand cart, oil lanterns on posts, a heap of bones and antlers, a fallen log, a rusted barrel, a wayside cross. Each at most 6k triangles, on our materials, merged into the batches that exist. You place nothing that blocks the way without a collider: hand back a table of place, yaw and box for `maps/pinefall.rs`.
- `ASSET_LICENSES.md` names every file: source, author, link, licence, what was changed.
