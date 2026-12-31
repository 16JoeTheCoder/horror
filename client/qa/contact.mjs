// Contact sheet of screenshots, for one look instead of twenty. Usage: node client/qa/contact.mjs <out.jpg> <columns> <png>...
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
if (process.env.GDQ_CLASS !== 'webgl') {
  const r = spawnSync(process.execPath, [resolve(root, 'scripts/gdq-render.mjs'), fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const [out, cols, ...files] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chromium' }); // gdq: runs inside scripts/gdq-render.mjs job
const w = 480 * +cols, p = await b.newPage({ viewport: { width: w, height: 270 * Math.ceil(files.length / +cols) } });
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},480px);background:#000">${files.map(f => `<div style="position:relative;height:270px"><img style="width:480px;height:270px" src="data:image/png;base64,${readFileSync(f).toString('base64')}"><b style="position:absolute;left:6px;top:4px;color:#ff0;font:14px sans-serif">${basename(f, '.png')}</b></div>`).join('')}`);
await p.waitForFunction(() => [...document.images].every(i => i.complete)); await p.screenshot({ path: out, type: 'jpeg', quality: 85 }); await b.close();
