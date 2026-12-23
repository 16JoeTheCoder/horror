# Shared brief for CS06 part 2 workers
Repo (your only working tree): /tmp/claude-1000/s/281504632527/scratchpad/cs06b (branch feat/cs06-scarify). Do not touch any other checkout.
Read first, in this order: CLAUDE.md, checkstones/CHECKSTONE_06B.md (your contract), then only the source files you change or call. The server rules live in server/src/{dread,enemies,director}.rs.
The game: co-op bodycam horror in a low-poly night forest, three.js 0.170 WebGL2, Rust server. The server decides everything; the client draws it.

Rules
- Write ONLY your own paths (listed in your task). MAIN owns App.ts, main.ts, server, shared, scripts, checkstones, client/qa. Never commit, never switch branches, never stash. Never run `npm run build` (it rewrites client/dist); use `npx vite build --outDir <your scratch>/dist --emptyOutDir` from client/. Never `npm install`: node_modules is a shared link.
- Everything up to CS06 part 1 is wired in App.ts; it does not call your new modules yet; MAIN wires them. Do not edit App.ts to test. Drive your module from a test page script through `window.__game` (?qa hooks: scene, renderer, camera, forest, sfx, pass, net, THREE, fps, world state) or a small own entry in your scratch folder.
- No light, material, texture or shader may be created, removed or toggled by `visible` during play: that recompiles and stutters. Create and warm everything at load; change intensities, uniforms, matrices and instance counts only. An InstancedMesh with count 0 costs no draw call.
- Budget: at most 12 extra draw calls in the worst frame for all of part 2, 60 fps at 1280x720 with 35 monsters, 80 structures and the storm; the full-screen pass may cost at most 1.2 ms of GPU time more than today. No per-frame allocations in update paths.
- Style: compact, typed, comments explain why. No external assets; textures and sounds are generated.
- Test on the GPU with REQUIRE_GPU=1, STATIC_DIR=<your scratch>/dist, SERVER_BIN=/tmp/claude-1000/s/281504632527/scratchpad/horror-server-cs06b. Harness: client/qa/lib.mjs (boot, create, look, me), scripts/verify/bot.mjs. Dev actions over the wire: `hush` (6 s of silence ending in a scare), `scare_twig`, `scare_breath`, `scare_knock`, `scare_whisper`, `scare_steps`, `perch` (a Lurker on the nearest branch), `peek` (a Lurker 14 m ahead that will hide behind a trunk), `fort`, `horde`, `heal`, `calm`, `storm`, `strike`, `blackout`, `skip`.
- Keep each script under about a minute, and run independent ones side by side unless they measure frame time. The other worker shares this machine: a slow frame may be contention, so say so instead of guessing.
- LOOK at every screenshot you take and judge it like an art director or player. Stop only processes you started, by id.
Report in under 350 words: files, anything beyond the contract, measured numbers, what MAIN must wire and in which order, known gaps. Say plainly what you did not test.
