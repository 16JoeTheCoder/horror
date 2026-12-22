# Proposed additions

**Ideas 1 to 5 are approved** (2026-12-22) and specified in `MASTER_PLAN.md`, which wins where the two differ. 6 to 8 are still proposals. Nothing is built yet.
Each idea reuses a system that exists or is already planned. Ranked by fun per token.

| # | Idea | Checkstone | Work | Server cost | Status |
|---|---|---|---|---|---|
| 1 | Dead Air | CS04 | Low | None | Approved |
| 2 | Wrong Camera | CS04 | Low | None | Approved |
| 3 | The Extra | CS03 | Medium | 50 KB per room | Approved |
| 4 | Open Channel | CS10 | Low | None | Approved |
| 5 | Lightning Rod | CS04 | Low | None | Approved |
| 6 | Claim Denied | CS12 | Low | None | Proposed |
| 7 | Private Clauses | CS12 | Low | None | Proposed |
| 8 | Lost and Found | CS05 | Medium to high | Few extra pickups | Proposed |

## 1. Dead Air: the dead speak through the monsters
**Moment.** Marco dies. His live microphone now comes out of the nearest monster's mouth. He screams "do not come over here, it's me", and from the dark that is exactly what a Mimic would play. The squad argues about whether to trust it. He was telling the truth.
**Why it fits.** `VoiceChat.anchor(id, object)` already attaches a voice to any object. We attach it to a monster instead of a body. It fixes the worst part of co-op horror, sitting dead and bored, and makes the Mimic more frightening because sometimes it does answer.
**Cost.** Low. One wire field, `haunts: enemy id`, chosen by the server so everyone hears the same source.
**Risk.** A dead player can call out positions. That is the point, but the voice must stay in the world, never on the radio. **Cut:** letting the dead steer the monster. That needs prediction for monsters and will feel broken.

## 2. Wrong Camera: for two seconds, you see through someone else's
**Moment.** Your feed glitches. You are looking at a flashlight between the trees, from behind, from about eight metres. The person holding it stops walking. It is you.
**Why it fits.** Every monster's position is already on your machine. The bodycam pass renders static, the camera sits at the monster's head for two seconds, then it cuts back. The director already knows who is alone and stalked.
**Cost.** Low. One event, `feed_cut { target, source, seconds }`.
**Risk.** Losing control in a fight feels unfair, and cuts can cause nausea. Only while stalked and unhurt, at most once every 3 minutes, with an off switch. **Cut:** a permanent picture-in-picture, which doubles rendering cost.

## 3. The Extra: count your friends
**Moment.** Four of you walk to the generator. Someone says "wait, why are there five of us?" One of the Kyles is walking exactly the way Kyle walked a minute ago. Everyone aims at both Kyles.
**Why it fits.** It obeys the bible: the Echo repeats, it never invents. The server keeps 60 s of each player's positions, and a Mimic wearing that player's skin **replays the real path**. The path is walkable by definition, so it needs no navigation. The laminated camp rule already says "count your friends". Friendly fire at 25% makes the check expensive.
**Tells.** No name label, no torch, arrives late to every turn, footsteps out of time.
**Cost.** Medium. No new monster: `kind: mimic`, `state: stalk`, `target` = the player it wears. Five players x 60 s x 10 Hz is about 50 KB.
**Risk.** It must drop the disguise when its path crosses a wall or door that has since closed. **Cut:** copying live movement, which looks like lag instead of a monster.

## 4. Open Channel: your voice, their problem
**Moment.** Toby, safe in the tower, yells into the walkie to celebrate. The yell also comes out of Chad's walkie. Chad was hiding in a cupboard with a Shrieker outside.
**Why it fits.** `NoiseEventBus` already turns loudness into noise at the speaker. We add a smaller noise at every living listener beyond 18 m, at 40% radius. It turns the radio from a convenience into a weapon against your friends.
**Cost.** Low. About ten server lines, plus a key to switch your walkie off.
**Risk.** Players must understand why they died: the walkie glows and crackles when it makes noise. Cap it to one noise per listener per half second, or five talkers flood the bus.

## 5. Lightning Rod: do not hold the pipe in the storm
**Moment.** Marco stands on the picnic table, pipe in the air, taunting the Brute. White flash. Marco lands in the lake. The Brute, who was next to him, is dead.
**Why it fits.** The storm already picks strike points and `combat::damage` already launches people. The strike now prefers whoever holds the pipe in the open, with a one-second hum and rising hair as a warning. It stuns everything within 5 m, so brave squads will use a friend as artillery.
**Cost.** Low, server only.
**Risk.** Random death is not funny. It downs you, never kills, never fires without the hum, and never indoors.

## 6. Claim Denied: the invoice
**Moment.** The match ends and the adjuster reads out the bill. "Left leg, Kyle: 4,200. Second left leg, Kyle: fraud." One button saves it as an image for the group chat.
**Why it fits.** `PlayerTotals`, limb losses and friendly fire are already counted. It is the story's premise as a results screen, and the only shareable that works without video.
**Cost.** Low. Client text templates and one canvas image.
**Risk.** Jokes wear out: at least 60 line templates, picked by what really happened. Display names only, no ids or room codes in the image.

## 7. Private Clauses: everyone has a reason
**Moment.** Each player secretly gets one clause that pays out at the debrief: "Be the last to board." "Get Paul to lose an arm." "Never be the one holding the torch." Nobody knows why Chad refuses to get in the cart.
**Why it fits.** The server already counts everything needed, and `Profile` shows how to send something to one player only. It creates suspicion without a traitor mode.
**Cost.** Low. About 20 clauses in the design file, each a condition on existing counters.
**Risk.** Griefing. Clauses pay cosmetic badges only, never require a teammate's death, and the host can switch them off.

## 8. Lost and Found: that is my arm
**Moment.** Kyle's arm is gone. Toby finds it, uses it as a club, then sews it back on at the bench. It was Marco's arm. Kyle now has a chef's sleeve.
**Why it fits.** `limbMask`, severed meshes and per-character skins exist. The arm becomes a server pickup with pipe stats. Reattaching clears the limb bit and swaps that segment's skin.
**Cost.** Medium to high: skin parts per limb touch the avatar, the viewmodel and the ragdoll.
**Risk.** This is the one with a real netcode trap. Limbs fly on each client separately, so they land in different places. The server must choose the resting spot, and each client eases its limb there within a second. **Simplify first:** ship the club, add sewing later.

## Considered and rejected
- **Networked ragdolls, or ropes between players.** Constant desync at 30 Hz, and the source of most "physics exploded" clips we do not want.
- **Speech recognition ("say the password").** Browser speech APIs send audio to a third party and do not work in every browser.
- **Diggable terrain.** Breaks movement prediction and the navigation grid together.
- **Streaming clips between players.** Snapshot replay already gives everyone the same tape for free.
