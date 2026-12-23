# walk.py <repo> : writes scripts/verify/zz_walk.mjs, a 22 s walk that prints how often prediction was corrected
import sys
r=sys.argv[1]; s=open(r+'/scripts/verify/world.mjs').read(); i=s.index("  // --- the door ---")
s=s[:i]+"""  await game(() => { const p = window.__game.fps.pred; window.__log = []; const r = p.reconcile.bind(p); p.reconcile = (s, c) => { const n = p.stats.corrections, o = { ...p.cur }; r(s, c); if (p.stats.corrections > n) window.__log.push(Math.hypot(p.cur.x - o.x, p.cur.y - o.y, p.cur.z - o.z)); }; });
  await k.down('KeyW'); for (let i = 0; i < 24; i++) { await game(i => { window.__game.input.yaw = i * 2.1; }, i); await sleep(900); } await k.up('KeyW');
  const l = await game(() => window.__log); console.log('LOG', JSON.stringify({ n: l.length, mm: l.map(v => +(v * 1000).toFixed(1)).sort((a, b) => b - a).slice(0, 12), snapshots: (await stats()).snapshots })); process.exit(0);
"""+s[i:]
open(r+'/scripts/verify/zz_walk.mjs','w').write(s)
