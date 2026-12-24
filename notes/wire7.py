# wires CS06 part 2 into App.ts; run once the workers' modules exist
p='client/src/App.ts'; s=open(p).read()
def one(a,b):
    global s
    assert s.count(a)==1,(a[:100],s.count(a)); s=s.replace(a,b)
one("import { MimicVoice } from './audio/MimicVoice';","import { Dread } from './audio/Dread';\nimport { MimicVoice } from './audio/MimicVoice';")
one("import { Lightning } from './fx/Lightning';","import { Lightning } from './fx/Lightning';\nimport { PipeArcs } from './fx/PipeArcs';")
one("import { Sky } from './world/Sky';","import { Perches } from './world/Perches';\nimport { Sky } from './world/Sky';")
one("  const structures = new Structures(scene),","  const perches = new Perches(scene), structures = new Structures(scene),")
one("  const carryView = new CarryView(fps.vm),","  const arcs = new PipeArcs(fps.vm), dread = new Dread(sfx, voice.bank), carryView = new CarryView(fps.vm),")
one("endless.build(w); storm.roofs","endless.build(w); perches.build(w); storm.roofs")
one("cut.stop(); bolt.clear();","cut.stop(); dread.silence(0); arcs.set(0); bolt.clear();")
one("      case 'lightning': storm.flash(e.p, e.power);","""      case 'scare': if (e.target === me && fps.alive) dread.scare(e.what, e.side); break;
      case 'silence': if (e.target === me) dread.silence(fps.alive ? e.seconds : 0); break;
      case 'perch_drop': _a.fromArray(e.p); dread.bark(_a); perches.drop(e.p); break;
      case 'lightning': if (!settings.softFlash && e.power > 0.35) pass.silhouette(0.12); storm.flash(e.p, e.power);""")
one("hud.hum(e.seconds); stormSfx.hum(e.seconds);","hud.hum(e.seconds); arcs.set(1); stormSfx.hum(e.seconds);")
one("      if (!hud.humming) stormSfx.hum(0);\n","""      if (!hud.humming) { stormSfx.hum(0); arcs.set(0); }
      arcs.update(dt); dread.update(dt, camera, fps.feet, Math.hypot(fps.me!.v[0], fps.me!.v[2]) > 0.6 && fps.alive);
      forest.torchStrobe(fps.alive ? strobe(fps.me!.fear) : 0);
""")
one("landmarks.update(dt); breakables.update(","perches.update(dt); landmarks.update(dt); breakables.update(")
one("  const cine = { fear: 0,","""  /** The torch fails when something hunting comes within 10 m of a frightened player. What sits on a branch or wears a
   *  friend's face stays unannounced. */
  let hunter = 99;
  const strobe = (fear: number) => THREE.MathUtils.clamp((10 - hunter) / 5, 0, 1) * THREE.MathUtils.smoothstep(fear, 0.55, 0.8);
  const cine = { fear: 0,""")
one("still, input, fps,","still, dread, arcs, perches, strobe, input, fps,")
one("    monsters.sync(poses, dt); disguise.sync(extras, dt);","    hunter = 99; for (const p of poses) if (p.phase !== 1 && p.phase !== 4) hunter = Math.min(hunter, Math.hypot(p.x - fps.feet.x, p.z - fps.feet.z));\n    monsters.sync(poses, dt); disguise.sync(extras, dt);")
open(p,'w').write(s)
