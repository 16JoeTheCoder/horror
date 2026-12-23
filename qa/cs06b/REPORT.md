# CS06 playtest (P1, 2026-12-23)

Haiku playtester, 22 scripted scenarios on the frozen build, RTX 3060, 1280x720. No crash, no blocked path, no console error. Screenshots stay on the machine that took them.
Storm and horde for 10 s: median 16.7 ms, p99 16.8 ms, worst 16.8 ms.

| | Ticket | Outcome |
|---|---|---|
| P1 | Torch blows out to a white disc on rock close by | Fixed: the camera stops down for its own torch from 6 m inwards |
| P2 | R tapped as a jam clears does nothing | Fixed: a press is remembered for 0.3 s; test added |
| P2 | Alone and down: "Yell for help" | Fixed: "Nobody is coming" |
| P2 | Dawn subtitle hard to read over pale wood | Fixed: brighter, with a dark edge |
| P2 | No body or hands while carrying; pistol sights hidden by hands; sleeves like slabs; pipe end glows | CS07, which replaces these weapons and arms |
| P2 | Dawn line twice | Not a bug: the script sent both `skip` and `dawn` |
| P2 | Vitals numbers grow at low health | By design |
| P2 | "dle" in the key list | Not a bug: it says "die", misread in the condensed face |
| P2 | Worst 1% at 59.5 fps | Capped at 60 Hz without a drop; no action |

Scariest: the horde two seconds in, pale open mouths right in front of the lens. Most confusing: no goal in the first six seconds of a story match. The stages of CS07 answer that.

Not covered: sound (nobody has listened), nights 2 to 12, two people far apart in Dead Air, the torch flicker under Reduced flashes.
