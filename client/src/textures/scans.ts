// Scanned CC0 materials for the slots of generate.ts. All decoding, unpacking and flipping lives in scan.worker.ts and
// the pixel work is done offline (tools/sculta/world/scans.py): the main thread only creates textures and uploads them,
// at most one layer or one texture per animation frame. Changing `setScans(on)` swaps samplers between the scan and the
// generated fallback and never compiles a shader. Off (Very low / Low) starts no request at all and keeps nothing on
// the CPU; nothing raw stays in memory after an upload either.
import type * as THREE from 'three';
import type { PbrKind } from './generate';

/** Slots that have a scan. `caution` and `blood` stay generated. */
export const SCANNED: readonly PbrKind[] = ['bark', 'brick', 'canvas', 'concrete', 'corrugate', 'ground', 'masonry', 'metal', 'ossuary', 'plaster', 'rock', 'slate', 'tile', 'timber'];
const HAS = new Set<PbrKind>(SCANNED), BASE = '/assets/world/scans/';

export interface TriMaps { albedo: ImageBitmap; normal: ImageBitmap; rough: ImageBitmap }
export interface KitMaps { albedo: Uint8Array; detail: Uint8Array }

const toggles = new Set<(on: boolean) => void>(), jobs: (() => void)[] = [];
let enabled = false, worker: Worker | null = null, renderer: THREE.WebGLRenderer | null = null, pumping = false;
let seq = 0, startScheduled = false; const starts: (() => void)[] = [];
interface Pending { resolve: (v: unknown) => void; reject: (e: Error) => void }
const pending = new Map<number, Pending>(), inflight = new Map<string, Promise<unknown>>();

export const scansEnabled = (): boolean => enabled;

/** Captured from onBeforeCompile of the kit and triplanar materials: the one renderer that uploads our textures. */
export function bindRenderer(r: THREE.WebGLRenderer): void { renderer = r; }

/** The quality setting switches this. Never compiles a shader: it only moves samplers and frees or loads textures. */
export function setScans(on: boolean): void {
  if (enabled === on) return;
  enabled = on;
  if (!on) { jobs.length = 0; inflight.clear(); starts.length = 0; for (const p of pending.values()) p.resolve(null); pending.clear(); }
  for (const cb of toggles) cb(on);
}

/** Register once (kit, triplanar): called whenever setScans flips, after the flag is set. */
export function onScansChanged(cb: (on: boolean) => void): void { toggles.add(cb); }

/** One upload step per animation frame (a kit layer or one triplanar texture). */
export function enqueueUpload(job: () => void): void {
  jobs.push(job);
  if (!pumping) { pumping = true; requestAnimationFrame(pump); }
}
function pump(): void {
  pumping = false;
  if (!jobs.length) return;
  if (!renderer) { pumping = true; requestAnimationFrame(pump); return; }
  const job = jobs.shift()!;
  try { job(); } finally { if (jobs.length) { pumping = true; requestAnimationFrame(pump); } }
}
/** Uploads one texture/layer now (called from inside an enqueued step). */
export function initTexture(tex: THREE.Texture): void { renderer?.initTexture(tex); }
/** Builds the mip chain of an array texture once, after all its layers are uploaded (no full re-upload). */
export function finishMipmaps(tex: THREE.Texture): void {
  if (!renderer) return;
  const gl = renderer.getContext() as WebGL2RenderingContext, props = renderer.properties.get(tex) as { __webglTexture?: WebGLTexture }, wt = props.__webglTexture;
  if (!wt) return;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, wt); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  renderer.resetState();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent) => {
    const d = ev.data as { id?: number; genId?: number; error?: string; [k: string]: unknown };
    const id = d.genId !== undefined ? -1000000 - d.genId : d.id;
    if (id === undefined) return;
    const p = pending.get(id); if (!p) { // cancelled or late: close bitmaps / drop buffers
      for (const k of ['triAlbedo', 'triNormal', 'triRough']) (d[k] as ImageBitmap | undefined)?.close?.();
      return;
    }
    pending.delete(id);
    if (d.error) p.reject(new Error(d.error)); else p.resolve(d);
  };
  worker.onerror = e => { for (const p of pending.values()) p.reject(new Error(e.message || 'scan worker failed')); pending.clear(); };
  return worker;
}

/** Messages start one turn later, so a quality level that wants no scans (comfort runs setScans(false) right after the
 *  menu world is built) starts no request at all. */
function scheduleStart(fn: () => void) {
  starts.push(fn);
  if (startScheduled) return; startScheduled = true;
  setTimeout(() => {
    startScheduled = false; const list = starts.splice(0);
    if (!enabled) return;
    for (const f of list) f();
  }, 0);
}
function ask<T>(key: string, msg: Record<string, unknown>, onResult: (d: Record<string, unknown>) => T): Promise<T | null> {
  if (!enabled) return Promise.resolve(null);
  const had = inflight.get(key); if (had) return had as Promise<T | null>;
  const id = ++seq;
  const p = new Promise<T | null>((resolve) => {
    pending.set(id, { resolve: d => resolve(d === null ? null : onResult(d as Record<string, unknown>)), reject: () => resolve(null) });
    scheduleStart(() => { if (!enabled || !pending.has(id)) return; ensureWorker().postMessage({ id, ...msg }); });
  }).finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}
const urls = (kind: PbrKind) => ({ ka: `${BASE}${kind}_ka.webp`, kd: `${BASE}${kind}_kd.webp`, ta: `${BASE}${kind}_ta.webp`, tn: `${BASE}${kind}_tn.webp`, tr: `${BASE}${kind}_tr.webp` });

/** The three 512 px triplanar bitmaps of a kind (worker-decoded; handed over once). */
export function requestTri(kind: PbrKind): Promise<TriMaps | null> {
  if (!enabled || !HAS.has(kind)) return Promise.resolve(null);
  return ask(`tri:${kind}`, { kind, parts: ['tri'], urls: urls(kind) }, d => ({ albedo: d.triAlbedo as ImageBitmap, normal: d.triNormal as ImageBitmap, rough: d.triRough as ImageBitmap }));
}
/** The two 768 px kit layers of a kind (worker-decoded RGBA; the caller copies them into its arrays and drops them). */
export function requestKit(kind: PbrKind): Promise<KitMaps | null> {
  if (!enabled || !HAS.has(kind)) return Promise.resolve(null);
  return ask(`kit:${kind}`, { kind, parts: ['kit'], urls: urls(kind) }, d => ({ albedo: new Uint8Array(d.kitAlbedo as ArrayBuffer), detail: new Uint8Array(d.kitDetail as ArrayBuffer) }));
}

let genSeq = 0;
/** Upscales one generated 256 px layer pair to the 768 kit size in the worker (native OffscreenCanvas, no main-thread loop). */
export function upscaleGenerated(albedo: Uint8Array, detail: Uint8Array, size: number): Promise<KitMaps | null> {
  if (!enabled) return Promise.resolve(null);
  const genId = ++genSeq, id = -1000000 - genId;
  return new Promise<KitMaps | null>(resolve => {
    pending.set(id, { resolve: d => { if (!d) { resolve(null); return; } const r = d as Record<string, unknown>; resolve({ albedo: new Uint8Array(r.kitAlbedo as ArrayBuffer), detail: new Uint8Array(r.kitDetail as ArrayBuffer) }); }, reject: () => resolve(null) });
    ensureWorker().postMessage({ genId, albedo: albedo.buffer, detail: detail.buffer, size }, [albedo.buffer, detail.buffer]);
  });
}

export const scansLoaded = (): number => 0;
