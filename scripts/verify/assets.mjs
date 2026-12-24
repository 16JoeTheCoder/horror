// Gate 3. Every tools/sculta/<category>/<name>.sculta must evaluate under --strict and reproduce the
// committed client/public/assets/<category>/<name>.glb. Every GLB we ship must parse.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile), root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const walk = (d, ext) => !existsSync(d) ? [] : readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(d, e.name), ext) : e.name.endsWith(ext) ? [join(d, e.name)] : []);
const src = join(root, 'tools/sculta'), pub = join(root, 'client/public/assets'), cli = join(root, 'client/node_modules/sculta-3d/bin/sculta.mjs');
// The PR #1 master rig carries 21 clips and is exempt.
const MAX_GLB = 1.5e6, errors = [], tmp = mkdtempSync(join(tmpdir(), 'sculta-'));

/** Geometry summary of a GLB; throws when the container or accessors are broken. */
export function inspect(file) {
  const b = readFileSync(file); if (b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(8) !== b.length) throw new Error('not a valid GLB');
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  let tris = 0; const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of j.meshes ?? []) for (const p of m.primitives) {
    const a = j.accessors[p.attributes.POSITION]; tris += (p.indices === undefined ? a.count : j.accessors[p.indices].count) / 3;
    for (let i = 0; i < 3; i++) { if (!Number.isFinite(a.min[i]) || !Number.isFinite(a.max[i])) throw new Error('non-finite bounds'); min[i] = Math.min(min[i], a.min[i]); max[i] = Math.max(max[i], a.max[i]); }
  }
  if (!tris) throw new Error('no triangles');
  return { tris, size: max.map((v, i) => +(v - min[i]).toFixed(3)), nodes: (j.nodes ?? []).map(n => n.name) };
}

// parts of a face: their generators pack them into client/src/assets/monsters: tools/sculta/haunters is not shipped as such.
const scripts = walk(src, '.sculta').filter(f => !basename(f).startsWith('_') && !relative(src, f).startsWith('haunters')), queue = [...scripts.entries()];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = queue.shift());) {
    const [i, f] = job, rel = relative(src, f).replace(/\.sculta$/, ''), shipped = join(pub, `${rel}.glb`), png = join(src, `${rel}.png`), out = join(tmp, `${i}.glb`);
    try {
      await run(process.execPath, [cli, 'eval', '--strict', '--scene', '--out', out, f], { cwd: root });
      const fresh = inspect(out);
      if (!existsSync(shipped)) throw new Error(`no shipped ${relative(root, shipped)}`);
      const ship = inspect(shipped); if (ship.tris !== fresh.tris || `${ship.size}` !== `${fresh.size}`) throw new Error(`shipped GLB is stale (${ship.tris} tris, source gives ${fresh.tris})`);
      if (!existsSync(png) || statSync(png).size < 2000) throw new Error('no preview PNG next to the script');
      console.log(`ok    ${rel}  ${fresh.tris} tris  ${fresh.size.join(' x ')}`);
    } catch (e) { errors.push(`${rel}: ${(e.stderr || e.message).trim().split('\n').slice(-3).join(' ')}`); }
  }
}));
rmSync(tmp, { recursive: true, force: true });
const glbs = walk(pub, '.glb'); let bytes = 0;
for (const g of glbs) try { inspect(g); const n = statSync(g).size; bytes += n; if (n > MAX_GLB && !g.includes('master_rig')) throw new Error(`${(n / 1e6).toFixed(1)} MB is over the ${MAX_GLB / 1e6} MB cap`); } catch (e) { errors.push(`${relative(root, g)}: ${e.message}`); }
for (const e of errors) console.log(`FAIL  ${e}`);
console.log(`ASSETS ${scripts.length} sculta scripts, ${glbs.length} GLBs, ${(bytes / 1024).toFixed(0)} KB, ${errors.length} errors`);
process.exit(errors.length ? 1 : 0);
