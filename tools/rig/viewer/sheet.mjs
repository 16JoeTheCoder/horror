// node sheet.mjs out.png "view" clip:t1,t2,... [clip:...]   (solo clip poses, overlays on)
import chromium from '@sparticuz/chromium'; import puppeteer from 'puppeteer-core'; import fs from 'fs'; import { execSync, spawnSync } from 'node:child_process';
const [outPng, view, ...specs] = process.argv.slice(2);
const tmp = '/tmp/sheet'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp);
if (process.env.GDQ_CLASS !== 'webgl') {
  const r = spawnSync(process.execPath, [new URL('../../../scripts/gdq-render.mjs', import.meta.url).pathname, new URL(import.meta.url).pathname, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--disable-software-rasterizer'], headless: true }); // gdq: runs inside scripts/gdq-render.mjs job
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.setViewport({ width: 700, height: 760 });
await p.goto('file://' + (process.env.VIEWER || new URL('../dist/viewer.html', import.meta.url).pathname)); await p.waitForFunction('window.QA_ready', { timeout: 60000 });
await p.addStyleTag({ content: '#ui,#info{display:none!important}' });
const ov = process.env.OV ? JSON.parse(process.env.OV) : { skeleton: true, capsule: false };
await p.evaluate((v, o) => { QA.overlays(o); QA.view(v); }, view, ov);
let i = 0; const files = [];
for (const s of specs) {
  const [clip, ts] = s.split(':');
  for (const t of ts.split(',')) {
    if (clip.startsWith('js=')) await p.evaluate(decodeURIComponent(clip.slice(3)).replace('$T', t));
    else await p.evaluate((c, t) => { QA.solo(c, +t); QA.advance(0); }, clip, t);
    const f = `${tmp}/${String(i++).padStart(3, '0')}.png`;
    await p.screenshot({ path: f }); files.push([f, `${clip.slice(0, 18)} ${t}`]);
  }
}
const cols = Math.min(files.length, +(process.env.COLS || 4));
execSync(`montage ${files.map(([f, l]) => `-label "${l}" ${f}`).join(' ')} -tile ${cols}x -geometry 280x304+2+2 -pointsize 14 -background '#111' -fill '#ddd' ${outPng}`);
console.log('ok', files.length, errs);
await b.close();
