// How bright the night is, measured the same way for any build: from fixed spots in a pinned world, torch off and on.
// Used by dread.mjs; alone it prints the numbers: STATIC_DIR=<build> node scripts/verify/light.mjs [picture prefix]
import { pathToFileURL } from 'node:url';
import { boot, create, sleep } from '../../client/qa/lib.mjs';

/** Mean luminance 0..255 of the current picture, with and without the bodycam pass; `box` is a share of the picture. */
export const lum = (p, box = [0, 0, 1, 1]) => p.evaluate(([x0, y0, x1, y1]) => {
  const g = window.__game, was = g.pass.enabled, c = g.renderer.getContext(), w = c.drawingBufferWidth, h = c.drawingBufferHeight, out = {};
  for (const [k, on] of [['raw', false], ['seen', true]]) {
    g.pass.enabled = on; g.forest.setPostGraded(on); const px = g.still({ flash: 0, hurt: 0, cut: 0, fear: 0 }); let s = 0, n = 0;
    for (let y = Math.floor(y0 * h); y < y1 * h; y += 2) for (let x = Math.floor(x0 * w); x < x1 * w; x += 2) { const i = ((h - 1 - y) * w + x) * 4; s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; n++; }
    out[k] = Math.round(s / n * 100) / 100;
  }
  g.pass.enabled = was; g.forest.setPostGraded(was); return out;
}, box);

/** Walks out of the firelight and measures the woods in four directions, torch off and on: `woods` and `beam` most of the picture, `shade` and `spot` its middle, where the torch points. */
export async function survey(p, shot) {
  const game = (f, x) => p.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), k = p.keyboard;
  const lit = on => game(on => window.__game.fps.me.light === on, on), torch = async on => { if (!await lit(on)) { await k.press('KeyT', { delay: 60 }); await sleep(250); } };
  await dev('calm'); await game(() => { window.__game.input.yaw = 0.6; window.__game.input.pitch = 0; }); await k.down('KeyW'); await sleep(6500); await k.up('KeyW'); await sleep(400);
  const out = { at: await game(() => { const f = window.__game.fps.feet; return [f.x, f.z].map(v => Math.round(v * 10) / 10); }), woods: [], beam: [], shade: [], spot: [] }, view = [0.6, 1.9, -0.7, 0.1];
  for (const on of [false, true]) { await torch(on); for (const [i, y] of view.entries()) { await game(y => { window.__game.input.yaw = y; }, y); await sleep(220); out[on ? 'beam' : 'woods'].push(await lum(p, [0.15, 0.1, 0.85, 0.65])); out[on ? 'spot' : 'shade'].push(await lum(p, [0.35, 0.4, 0.65, 0.7])); if (shot && i < 2) await p.screenshot({ path: shot(`${on ? 'torch' : 'dark'}${i}`) }); } }
  const mean = (l, k) => Math.round(l.reduce((s, v) => s + v[k], 0) / l.length * 100) / 100;
  return { at: out.at, woods: { raw: mean(out.woods, 'raw'), seen: mean(out.woods, 'seen') }, beam: { raw: mean(out.beam, 'raw'), seen: mean(out.beam, 'seen') }, shade: { raw: mean(out.shade, 'raw'), seen: mean(out.shade, 'seen') }, spot: { raw: mean(out.spot, 'raw'), seen: mean(out.spot, 'seen') } };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const q = await boot({ seed: 7 }), p = await q.page('Light', { w: 1280, h: 720 }); await create(p); await p.click('[data-qa=start]'); await p.waitForFunction(() => window.__game.mode === 'playing'); await sleep(1500);
  console.log(JSON.stringify(await survey(p, process.argv[2] && (n => `${process.argv[2]}_${n}.png`)))); console.log(q.errors.slice(0, 3).join('\n')); await q.close(); process.exit(0);
}
