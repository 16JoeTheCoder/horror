# BACKLOG

Everything that is not built yet, best first in each part. Written on 2026-12-23, after CS14. Older ideas (B1 to B31, E1 to E9) keep their numbers and their detail in `checkstones/MASTER_PLAN.md` section 5.

Value and work: **L**, **M**, **H**. Every scare obeys the rules of the plan: it has a cause one can name afterwards, it works with Reduced flashes, and it never takes the controls away without a reason. Budgets stay: 35 monsters, 256 MB, 16 ms a tick, 300 KB/s per player.

## 1. Next: spectating (asked for by the owner)

**The wish:** you are dead, your team can still talk to you, you hear them, monsters do not hear it, and you can still talk.

**What is there already:** a click goes from your own body camera to each living teammate. You hear whoever is near the camera you look through. Your own voice makes no noise for monsters. It comes out of your body, or out of a monster that has taken it (Dead Air).

| # | What to build | Value | Work |
|---|---|---|---|
| S1 | **The dead channel.** A dead player hears the whole living squad clearly, wherever they are, and the other dead too. Today the radio is cut for the dead (`VoiceChat.radio`, `!me.dead`) | H | L |
| S2 | **Talking back.** The living hear the dead as a thin radio voice in the ear. `voices::speak` already returns early for the dead, so no monster hears it. Add a test that says so | H | L |
| S3 | **Talking to the dead only.** Hold a key and your words go to the dead and to nobody else, with no noise in the world. Without the key the living are as loud as ever, or the game loses its best rule | H | M |
| S4 | **Spectator bar.** Whose camera this is, their health, their torch, who is talking, which key goes on. Names of the others at the edge of the picture | H | L |
| S5 | **More to look through.** In Night Watch the dead may turn the CCTV cameras for themselves, elsewhere a slow free camera that stays within 15 m of a living player | M | M |
| S6 | **Ping from beyond.** Once every 20 s a dead player may make a lamp near a living one flicker. Help, or a joke at the wrong moment | H | L |
| S7 | **Late joiners** spectate until the next stage or night, instead of standing in the lobby | M | M |

**One decision for the owner before S2:** Dead Air lets a monster speak with a dead friend's voice, live. If the dead also have a clean channel, nobody will fall for it any more. Suggestion: the dead channel is clean, but while a monster holds your voice you hear a warning tone, and what you say comes out of the monster and not in the ear. Then being dead is a job: keep quiet, or be the bait.

## 2. What we missed

Gaps, not ideas. Most of them are cheap.

| # | Gap | Value | Work |
|---|---|---|---|
| M1 | **Nobody has listened to the game.** All sound is judged by numbers. One page that plays every sound with a thumb up or down (E4) | H | L |
| M2 | **No human squad has played it.** One evening with five people, recorded, and a list of every "what do I do now?" | H | L |
| M3 | **No checks on GitHub.** The gate runs only on this computer. Run the type check, the Rust tests and a Docker build for every pull request | H | L |
| M4 | **The Docker image has never been built.** M3 would have shown it | H | L |
| M5 | **Voice between strict routers** needs a TURN server with passwords that expire. Today the client can only carry a fixed one, readable by everybody | H | M |
| M6 | **Bandwidth.** 168 KB/s per player at worst means one room fills 7 Mbit/s. Binary or delta snapshots for enemies and props could halve it (E6) | H | M |
| M7 | **Loading.** 27 MB, and no progress shown by map. Files with a hash in the name should be cached for a year, the rest checked each time | M | L |
| M8 | **Controller support.** None at all | M | M |
| M9 | **Mouse speed, field of view, inverted look** in the settings | H | L |
| M10 | **Push to talk** for people with a loud keyboard, and a volume for each player | H | L |
| M11 | **A first minute that teaches.** Noise, torch, magazine, doors: through things to do, not text | H | M |
| M12 | **Colour is sometimes the only sign** (red and green states on doors and wings). Add a shape or a word | M | L |
| M13 | **Lockdown** was tested by script but never played from start to end | M | L |
| M14 | **The server has no kick and no block.** One bad guest ruins a room. The host needs both | H | L |
| M15 | **Restart of the server ends every match without a word.** Tell the rooms a minute before, and finish the stage | M | M |
| M16 | **Crash reports.** When a browser throws, nobody hears of it. An opt-in line with version, map and message, without names | M | L |
| M17 | **Graphics card lost** (sleep, driver update): the picture stays black. Catch it and offer a reload that brings you back into the room | M | L |
| M18 | **Weak computers.** We measured an RTX 3060 only. A laptop chip needs its own numbers, and a very low setting | H | M |
| M19 | **Firefox and Safari** have never been opened in a check | M | L |
| M20 | **Walls that vanished** in three test pictures. Cause unknown, never seen by a player | L | M |
| M21 | **Wheelchairs have no colliders,** lockers and cranks ignore the floodlight | L | L |
| M22 | **Languages.** All text lives in the code. One table, then German and Indonesian or whatever the first players speak | M | M |

## 3. Night Watch and St. Jude

| # | Idea | Value | Work |
|---|---|---|---|
| N1 | **Handover.** Every two minutes the operator has to change, or the desk locks for ten seconds. Nobody hides behind the glass all night | H | L |
| N2 | **The night guard's rounds.** An old guard walks his round on the cameras. He is always on the screen you are not looking at. When he looks into the lens, his next stop is the booth | H | M |
| N3 | **Rewind.** The operator may wind one camera back 30 seconds, and is blind on it meanwhile. That is how you find out which bag moved | H | M |
| N4 | **Patient intercom.** Buttons beside the beds call the desk. The board shows a bed number. Some beds are empty, and one of those is right | H | L |
| N5 | **Wrong floor plan.** After three o'clock two labels on the camera list are swapped. The rooms are not | M | L |
| N6 | **The lift.** It arrives at the hub by itself, three times a night. The third time somebody should have looked who is in it | H | M |
| N7 | **Visiting hours.** Knocking at the main gate at half past two. The camera shows a teammate. They are standing next to you | H | M |
| N8 | **Fire drill.** All doors open for twenty seconds. Announced a minute before, so that everybody has time to be afraid | H | L |
| N9 | **Body count.** At dawn the register asks how many bodies are left. Right: a badge. Wrong: the next night begins with one more | M | L |
| N10 | **Two booths.** A second desk in wing D for five players: two operators with different cameras, who have to tell each other what they see | H | H |
| N11 | **Overtime.** After a win the squad may stay for another two minutes, for double. Greed is the best monster | H | L |
| N12 | **Custom night.** The host sets how awake each thing is, from 0 to 20, as the old genre did | H | M |

## 4. Scares for every map

| # | Idea | Value | Work |
|---|---|---|---|
| F1 | **It learns your route.** The third time the squad uses the same door, something waits behind it | H | M |
| F2 | **The quiet player.** Whoever has not said a word for three minutes is the one the Mimic becomes next | H | L |
| F3 | **Your own footsteps, one too many.** Stop walking, and there is one more step. Rarely | H | L |
| F4 | **It holds the door.** You push, it gives way a little, and closes again. Two people can open it. One cannot | H | M |
| F5 | **The photo.** A picture on a wall shows the squad from behind, taken in this match | H | M |
| F6 | **Lost torch.** A torch rolls out from under a bed, still warm: fully charged. The next one that rolls out is not alone | M | M |
| F7 | **Sleepwalker.** A downed player who waits too long gets up and walks off, slowly, away from the light. Take them by the hand | H | M |
| F8 | **Wrong number of shots.** You hear a friend's gun from where no friend is. It fires as many times as you have rounds left | M | L |
| F9 | **Breath on the lens.** The glass mists over from outside. Wipe it, and do not look too closely | H | L |
| F10 | **The map in your hand is newer than you.** Somebody has marked a cross on it since you last looked. Sometimes it is loot | M | M |
| F11 | **Children's game.** Something only moves while nobody looks at it. With five people, somebody has to walk backwards. Then a lamp fails | H | M |
| F12 | **It is under the Mule.** The car is a little slower than usual, until somebody bends down to look | H | M |
| F13 | **Radio song.** An old radio starts to play. As long as it plays you are safe. It is getting slower | H | L |
| F14 | **Something carries your dead friend** past a window, gently | H | M |

## 5. Laughs

The game is as funny as it is frightening, and that side got less than it deserves.

| # | Idea | Value | Work |
|---|---|---|---|
| L1 | **Trust fall.** Shove a friend, hold them by the belt over a ledge, or do not | H | M |
| L2 | **Company voice.** A cheerful announcement at the worst moment: "Your safety is important to us. Please hold." | H | L |
| L3 | **Bill at the end.** Doors, bullets, one ambulance, and the friend you dropped: everything has a price, and the squad owes the company | H | L |
| L4 | **Voice filter badge.** Helium or tape speed for one match, for whoever died most. Monsters hear it at the same loudness | H | L |
| L5 | **Props with opinions.** A whoopee cushion, a squeaking duck, a singing fish. All of them make real noise | H | L |
| L6 | **Emergency button** that only plays a jingle. Once a match it does something | M | L |
| L7 | **Employee of the month.** A frame in the lobby with last match's most embarrassing picture | H | M |
| L8 | **Stretcher.** Two people carry a third. Both have to walk in step, or the patient learns about it | H | H |
| L9 | **Excuses.** After a team kill the killer must choose one of three written excuses, and everybody sees it | H | L |
| L10 | **Hat physics.** Hats fall off, roll away, and people die for them | M | M |

## 6. Monsters

| # | Idea | Value | Work |
|---|---|---|---|
| X1 | **The Listener.** Blind, huge, harmless in silence. It bends down to whoever breathes loudest | H | H |
| X2 | **The Collector.** Takes objects, not people: your magazine, the fuse, the key. Follow the trail of small things | H | M |
| X3 | **The Understudy.** Stands in the lobby line-up of the map as a statue in your clothes. One of the statues blinks | H | M |
| X4 | **Pack rules for Crawlers.** One shows itself, two come from behind. Kill the one that shows itself and the others hesitate | H | M |
| X5 | **The Lamplighter.** Goes from lamp to lamp and puts them out, in a fixed order. You can be faster, if you know the order | H | M |
| X6 | **Scars.** A monster that got away comes back in a later stage with the wounds you gave it, and with a grudge | H | M |
| X7 | **Fear of its own.** Every kind has one thing it avoids: a bell, salt, running water, its own voice. Found out by trying, written into the profile | H | M |

## 7. Maps and stories

| # | Idea | Value | Work |
|---|---|---|---|
| P1 | **The ferry.** One long ship, listing slowly to one side. Doors that opened to the left now open upwards | H | H |
| P2 | **Motel Pinefall.** Twelve identical rooms. One of them is different each time you count | H | H |
| P3 | **The company's own office.** Fluorescent light, a meeting that never ended, a printer that prints your names | H | H |
| P4 | **Snow.** You cannot hide where you have been. Neither can they | H | M |
| P5 | **Secret ending.** It needs one thing from each chapter, and one player who stays behind | H | M |
| P6 | **Rooms that swap** in St. Jude's wings between matches, so that knowing the map helps but never saves you | H | M |
| P7 | **Tapes to find.** Ten short recordings of the squad before yours. The last one was recorded today | M | L |

## 8. Things to hold and build

| # | Idea | Value | Work |
|---|---|---|---|
| T1 | **Chalk.** Mark walls for each other. Something else has chalk as well | H | L |
| T2 | **Tin cans on a string.** An alarm you hang yourself, and forget about | H | L |
| T3 | **Tape recorder.** Record ten seconds, throw it, and it talks for you. Stays in the memory of the players, like every voice | H | M |
| T4 | **One mirror.** Look round corners. Do not look at what stands behind you | H | M |
| T5 | **Rope.** Tie two people together. Nobody gets lost, and nobody falls alone | H | H |
| T6 | **Bait.** Raw meat, a ticking clock, a phone with a friend's ringtone | M | L |
| T7 | **Weapon bench at the fire:** one tape, one lamp, one bad idea for each gun | M | M |

## 9. Reasons to come back

| # | Idea | Value | Work |
|---|---|---|---|
| R1 | **Night of the day.** One seed and one twist for everybody, one attempt, one list | H | M |
| R2 | **Dares.** Three small ones a match, secret, one for each player: "Be the last at the door." "Do not use the word 'behind'." | H | L |
| R3 | **Clip of the night.** The replay picks the best ten seconds, upright format, ready to send. The best advertising the game can have | H | M |
| R4 | **Career file.** The company's record of you, in its own cold words, longer after every death | M | L |
| R5 | **Difficulty by stars.** After three wins the same night gets a fourth thing that is awake | H | M |
| R6 | **Traitor mode.** One of five works for the company and may only be clumsy, never obvious | H | H |
| R7 | **Streamer mode.** Room code hidden, music without rights trouble, viewers vote for which lamp dies | M | M |

## 10. Under the bonnet

| # | Idea | Value | Work |
|---|---|---|---|
| E10 | **A gate that takes three minutes.** Run only what a change touches, the browser parts two at a time where nobody measures frame pace, everything once a night. Today 13 parts run one after another | H | M |
| E11 | **Check public mode, too.** All checks ran with the cheat keys on, and so nobody saw that the films never played. One check now runs like the real server; more should | H | L |
| E12 | **First snapshot rule.** A test for every mode: whatever the client decides at the start has to be in the first snapshot that says "playing" | H | L |
| E13 | **Picture regression** (E1). It would have caught the white lobby screen at once | H | M |
| E14 | **Bots that play to win,** not only to make noise: one that knows the way, one that panics. Then balance has numbers | H | H |
| E15 | **Record and play again.** Inputs and seed of a match in a small file. Every bug report becomes a test | H | M |
| E16 | **Split `App.ts`.** Every change passes through a few very long lines, and that is where two workers collide | M | M |
| E17 | **Old build folders.** About 7 GB from CS07 to CS13 lie in `/tmp`. Ask the owner, then delete | L | L |

## If only five things get built next
1. **S1, S2 and S4:** spectating with a channel for the dead. Small, and everybody who dies early stays in the game.
2. **M1 and M2:** listen to it, and one evening with real people. Everything else here is a guess until then.
3. **M3 and M4:** checks and a Docker build on GitHub, before the first deployment needs them.
4. **M9, M10 and M14:** mouse speed, push to talk, kick. Strangers will miss these in the first five minutes.
5. **R3:** the clip of the night. The game is funnier to watch than to describe.
