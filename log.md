# log.md
- 2026-12-22: character foundation added: master_rig.glb (20 bones, 1,112 tris, 21 clips), 3 weapons with sockets, 5 skins, CharacterAnimController.ts (layering, aim pitch, left-hand IK, floor clamp, dismemberment), CharacterSkins.ts, shared/characters.ts, rig generator + QA viewer in tools/rig.
- QA: scripted 30-step combo on 5 characters (move/fire/reload/jam/crouch/jump/roll/revive/crawl/aim ±65/chops/clones): min body Y 0, NaN 0, left-hand IK error 0, hips X/Z drift 0. Contact sheets reviewed for every clip.
- Rolls reworked to a shoulder roll (hand reach, eased spin, trailing-knee landing).
- Open: crouch head ~1.25 m vs the spec's 1.15 m crouch capsule (recommend 1.30 m). Pistol reuses the rifle reload.
- Next: game client (Vite + three) that loads these assets, Rapier capsule, Colyseus state for perks.
