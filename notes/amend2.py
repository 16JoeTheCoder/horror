"""Usage: amend2.py <repo root>. Applies amendment 2 and the world overhaul to the plan and the bible."""
import re, sys
R=sys.argv[1]; S='/tmp/claude-1000/s/281504632527/scratchpad'
p=f'{R}/checkstones/MASTER_PLAN.md'; s=open(p).read()
def one(a,b):
    global s
    assert s.count(a)==1,(a[:90],s.count(a)); s=s.replace(a,b)
one("## 3. Checkstones\n", open(f'{S}/plan2.md').read()+"## 3. Checkstones\n")
a=s.index("### CS07 Camp Mule, Yoink and the death-grab"); b=s.index("### CS10 Arsenal, throwables, radio")
s=s[:a]+open(f'{S}/plan3.md').read()+s[b:]
one("Amendment 2 (CS07 to CS11) is folded in once CS06 is committed.","Amendment 2 (CS07 to CS11) is folded into section 2c.")
one("| Tree-line Yoink, base death-grab, Shrieker and Lurker signatures | CS07 |\n| Mimic, Extra and boss signatures, Pinefall perches, window and door peeks | CS08 |\n| Ceiling perches in Site-09 | CS09 |","| Tree-line Yoink, live grab, Shrieker and Lurker signatures | CS07 part 1 |\n| Perches in the woods and caves of Oakhaven | CS07 part 2 |\n| Perches in vents, pipes and on the lift | CS08 |\n| Mimic, Extra and boss signatures, eyes at doors and windows | CS09 |")
one("RSS under 256 MB, p99 under 16 ms, 60 fps at 1280 x 720.","RSS under 256 MB, p99 under 8 ms, 60 fps at 1280 x 720.")
one("350 draw calls, 600 k triangles, 800 calls on fire-shadow frames.","120 draw calls, 600 k triangles.")
one("1. **The Camp Mule moves before the chapters** (was CS09, now CS07). Both chapters end by escaping in it.","1. **The Camp Mule moves before the chapters** (was CS09, now CS07 part 1). Both chapters end by escaping in it.")
one("- Flares use a fixed pool of 3 lights.\n","- Flares and toss exist since CS08. Attachments also lie in the crypts of Gallows Hill.\n")
one("| MAIN | `highlights.rs` (new): scores moments, sends the best three at match end |","| MAIN | `highlights.rs`, `blame.rs` (new): scores moments, sends the best three at match end, names the cause of every wipe |")
one("- `highlight` event: `{ tick_from, tick_to, subject, reason }`. All clients play the same tape at the same time.\n","""- `highlight` event: `{ tick_from, tick_to, subject, reason }`. All clients play the same tape at the same time.
- **Blame stamps.** The server keeps the last 20 s of causes per player and stamps the one that began the chain onto the tape: RANG CHAPEL BELL, STEPPED IN OWN BEAR TRAP, SEALED TEAMMATE IN MINE, SCREAMED (with the measured loudness), SHOT A FRIEND, HELD THE PIPE IN A STORM, RELOADED AT A RUN. Only what it saw itself; with no clear cause it stamps ACT OF GOD.
- **Changed:** loudness is stamped as a share of full scale, not in dB. A microphone level says nothing about real decibels, and an exact false number is still false.
""")
one("- Two browsers show the same tape within one second of each other.\n","- Two browsers show the same tape within one second of each other.\n- Each stamp is provoked once by bots and names the right player; a wipe without a cause is never pinned on anybody.\n")
one("then the Mule and Chapter 1. Cut first: Chapter 2, attachments, export to file." if "then the Mule and Chapter 1" in s else "Then the Mule and Chapter 1. Cut first: Chapter 2, attachments, export to file.","Then CS07 (Mule and Oakhaven), then CS08.5. Cut first: attachments, export to file, lockers, CCTV.")
open(p,'w').write(s)
t=open(f'{S}/amendments.md').read(); open(f'{R}/checkstones/SCARIFY_AMENDMENT.md','w').write(t); open(f'{R}/checkstones/WORLD_OVERHAUL.md','w').write(open(f'{S}/overhaul.md').read())
p=f'{R}/STORY_BIBLE.md'; s=open(p).read()
a=s.index("## Chapter 1: Pinefall Quarantine"); b=s.index("## Look\n")
s=s[:a]+'''## The island
Long before the retreat there was a parish, **Oakhaven**. Its valley was dammed in 1961 for the **Blackwater** works, and the lower half of the village went under. The retreat bought what stayed dry and put tents on it. The works never closed. They only stopped being about water: deep in the dam sits **Site-09**, which played recordings into the ground for years to see what would come back.

So every place has a reason to be loud. Bells called the parish, sirens called the shift, a tannoy called the guests. The Echo learned from all three.

## Chapter 1: Oakhaven, The Sunken Parish (20 to 30 min)
1. **Arrive** (the clearing). Tents, laminated rules, dinner still on the table. Notes `rules`, `waiver`, `ranger1`. First crawler, no music.
2. **The village.** Six houses, water up to the knee. Find the parish radio. Dispatch answers from a script. Ranger Brandt's notes lead from house to house and beg you not to touch the pumps. First Lurker.
3. **Two cores.** One in the ossuary under the chapel hill, one in the boathouse. Both hands, no gun. The short way is through trenches the quarantine dug and left. First Mimic, in the caves, in a friend's voice.
4. **The pumps.** Seat the cores and hold for 90 seconds while the loudest machine in the parish warms up. The first real siege.
5. **The sluice.** Turn the wheel. The water goes, and what it covered is there: the old road, the old doors, still shut. The footbridge does not survive it.
6. **The causeway.** Fog, a tannoy chime, and Dot walks out to welcome her guests. Then the Camp Mule, everyone aboard. Boats on the lake; they are not the coast guard. They say SITE-09.

**The bell.** The parish rang it when the water came. It still calls everything that hunts by sound, and drives off everything that hates it. Both are true, and somebody has to decide.

## Chapter 2: Blackwater Dam and the Hollow Mine (20 to 30 min)
1. **Ridge town.** Company houses, company curtains. Nine names on the duty board, eight crossed out. Find a keycard.
2. **The morgue chapel.** The company could not decide which it needed more. Shift logs `shift_a`, `shift_b`, `shift_c`. The code is 9.
3. **The crest.** Grates, wind and a long way down. The lamps can be shot out. It is not only you who prefers the dark.
4. **The breaker.** One of you watches the screens, the others go down. The turbines hide every footstep. Then somebody throws the switch, and they stop.
5. **The mine.** Follow the rails with the fuel. The timbers have been holding for sixty years. They are not armour.
6. **The lift and the spillway.** 35 seconds in a cage that announces you. The array and its nine operators take roll call. The gate opens. Drive.

Ending card: "CLAIM DENIED. See clause 9."

## Gallows Hill (Camp Endless, up to an hour)
The insurer's own training loop: same hill, every night, tapes labelled by night number. Oakhaven buried its dead here and hanged the rest. Three rings: trenches, graves, chapel yard. You will lose them in that order. Dawn is warm and short, scrap is scarce, and the best of it lies in two crypts whose gates close at dusk whether you are out or not. Every third night brings something with a name, and every other night the hill itself gets worse.

'''+s[b:]
for a,b in [("won a free weekend at **Pinefall Adventure Retreat**.","won a free weekend at **Pinefall Adventure Retreat**, on what is left of the parish of Oakhaven."),
 ("If a scene is not frightening with the sound off or funny with the monsters off, it is not finished.","If a scene is not frightening with the sound off or funny with the monsters off, it is not finished.\n\n**Nothing cheats.** Whatever frightens you was really there, and whatever made you look foolish was your own doing. No figures only one screen shows, no dice for clumsiness. (Owner's rule, 2026-12-22.)")]:
    assert s.count(a)==1,(a,s.count(a)); s=s.replace(a,b)
open(p,'w').write(s)
