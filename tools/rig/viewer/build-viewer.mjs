// Bundles the QA viewer into one self-contained HTML (assets embedded as base64).
// usage (from tools/rig): node viewer/build-viewer.mjs  -> dist/viewer.html
import fs from 'fs'; import path from 'path'; import * as esbuild from 'esbuild'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const A = path.resolve(here, '../../../client/public/assets/characters');
const DIST = path.resolve(here, '../dist'); fs.mkdirSync(DIST, { recursive: true });
const files = { master_rig: 'master_rig.glb', ar_rust: 'weapons/ar_rust.glb', pistol_silenced: 'weapons/pistol_silenced.glb', melee_pipe: 'weapons/melee_pipe.glb' };
const skins = fs.readdirSync(`${A}/skins`).filter(f => f.endsWith('.glb'));
const b64 = f => fs.readFileSync(`${A}/${f}`).toString('base64');
let js = 'export const ASSETS = {\n' + Object.entries(files).map(([k, f]) => `${k}: "${b64(f)}"`).join(',\n') + '};\n';
js += 'export const SKIN_ASSETS = {\n' + skins.map(f => `"${f.replace('.glb', '')}": "${b64('skins/' + f)}"`).join(',\n') + '};\n';
fs.writeFileSync(path.join(here, 'assets.js'), js);
const r = await esbuild.build({ entryPoints: [path.join(here, 'viewer.js')], bundle: true, format: 'esm', minify: true, write: false, target: 'es2022', nodePaths: [path.resolve(here, '../node_modules')] });
const code = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const html = fs.readFileSync(path.join(here, 'viewer.template.html'), 'utf8').replace('/*BUNDLE*/', () => code);
fs.writeFileSync(path.join(DIST, 'viewer.html'), html);
console.log('dist/viewer.html', (html.length / 1024).toFixed(0), 'KB');
