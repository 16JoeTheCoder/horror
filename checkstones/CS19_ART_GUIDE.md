# CS19 Art Direction — Analog Folk Horror

**One line:** wet late-90s American backwoods as recorded on an insurance bodycam, where the practical lights are warm and everything beyond them is a shape.

**Tone:** comedic-scary bodycam horror. The threat is sincere. The people are not. Monsters never tell jokes; ragdolls, panic, bad equipment, deadpan and corporate safety copy do.

## Palette
Keep the STORY_BIBLE palette: night `#0b1230`, moon `#8b98f0`, fire `#ff8a3a`, torch `#fff0d0`, rust `#8a4a2a`, moss `#4d5f3a`, blood `#8a0f14`, camp red `#c8402f`, hazard `#f2b632`, Site-09 teal `#3fb8ae` (Chapter 2 only).
- No neon. No clean sci-fi. No glossy plastic.
- Ambers and warm white are the only friendly colours in the dark.
- Moonlight is cold blue; lightning is moon-white and brief.
- Squad accents are readable: reflective strip, red beanie, amber tape, torch cone.

## Materials
- Matte and wet. Wood grain, rust bloom, soaked cloth, moss, mud, puddles, condensation.
- Wetness is global: lower roughness on ground/leaves, scrolling puddle ripples, faint moon/sky specular.
- No material screams "asset pack": every imported asset gets a palette/material pass, texture compression and consistent roughness. Mixed sources must read as one world.
- Silhouette first. Detail only inside the torch beam. If it does not read as a black shape in a lightning frame at 40 m, redo the shape.

## Chapter 1 (Oakhaven) look
- Closing in: huge wet trunks, fern/grass understorey, mud and leaf litter, gravel paths, flooded trenches, boathouse, chapel ossuary, pump house, boat landing, causeway rising from water.
- Sky: big crisp moon with halo, thin torn cloud, cold directional moonlight, protected stars. Lightning reveals the tree line.
- Practicals: campfire, hanging lanterns, hand torch, pump house floodlights, road flares. One shadow-casting torch; other lights pooled and unshadowed; distant lights use emissive sprites and floor glow.
- Fog: layered. Torch cone readable; 4–15 m shapes; 15–30 m silhouettes; beyond gone except lightning/flash. Fog limits players and bots; monsters may see beyond fog — their behavior and staging provide the fairness tells.
- Trees move a little. Something at the fog edge looks like a tree until it tilts or steps.

## Humans
- Grounded 90s outdoor gear, muted, slightly wrong fit. Five distinct silhouettes/accents.
- Animation weight and readable panic. Ragdolls kept: heavier mass, joint limits, gore stingers, comedic timing where safe.
- Real survivors look like people: tired, scared, imperfect. Mimics are almost-right: timing, posture, face, voice from the tape.

## Monsters
- Practical-effects body horror: asymmetry, too-long limbs, wrong joints, stretched wet skin, exposed teeth/bone, antler/timber growths, twitchy stop-motion motion.
- Nightmare silhouette, not zoo animal. Close-up is the scare.
- New host: grotesque, original, readable as a black shape; behavior-first (how it moves, listens, tests, retreats, copies) and never a health bar.
- Sound design carries half the monster: breath, wet click, branch creak, chain, a friend's voice through static.

## Camera / UI
- Bodycam: grain, soft vignette, edge fringing, condensation, roll, hard torch falloff, flash white.
- Military drone HUD: clean vector lines, compass/altitude/battery, amber objective markers, blue squad markers. Monsters never highlighted. Optical drag-zoom with lens breathing and compression noise; feed tears near hosts and in storms.
- Objectives and route are obvious at a glance. Few words. No cheap PNG jumpscares.

## Performance rules
- Look expensive, render cheap: splat-blended ground (one mesh/shader), GPU-instanced grass near camera with vertex wind and no collision, hero trees near the path and cards beyond, compressed textures, chunk culling by fog distance.
- Hold ≤120 draw calls, ≤600k triangles, 60 fps at 1080p on RTX 3060, no mid-match shader compiles, ≤256 MB RSS server.
- External assets: commercial-safe licence/credit preferred; any noncommercial asset needs owner approval. Every asset recorded in `ASSET_LICENSES.md`.

## Scare rhythm
1. Lull: wind, footsteps, friends chatting, a joke.
2. Tell: wind stops, branch, chain, silhouette wrong.
3. Stalk: movement at the fog edge, a tree that moves a little, drone feed tearing.
4. Chase: noise, scream, trap, wrong turn.
5. Escape or reveal: lightning, torch beam, face fills the lens, drone swat, Mimic answers in your own voice.
Comedy comes from the people. Horror gets the silence.
