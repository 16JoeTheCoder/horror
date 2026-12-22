// usage: node shot.mjs script.json  -> runs steps [{js:"...", shot:"name", w,h}]
import chromium from '@sparticuz/chromium'; import puppeteer from 'puppeteer-core'; import fs from 'fs';
const steps = JSON.parse(fs.readFileSync(process.argv[2]));
const out = process.argv[3] || 'shots'; fs.mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], headless: true });
const p = await b.newPage(); const errs = [];
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
await p.setViewport({ width: 1280, height: 800 });
await p.goto('file://' + (process.env.VIEWER || new URL('../dist/viewer.html', import.meta.url).pathname)); await p.waitForFunction('window.QA_ready', { timeout: 60000 });
for (const s of steps) {
  if (s.w) await p.setViewport({ width: s.w, height: s.h });
  if (s.js) { const r = await p.evaluate(s.js); if (r !== undefined) console.log(s.shot || '', JSON.stringify(r)); }
  if (s.shot) await p.screenshot({ path: `${out}/${s.shot}.png`, clip: s.clip });
}
console.log('errors:', errs.slice(0, 10));
await b.close();
