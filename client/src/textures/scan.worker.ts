// The one module worker behind textures/scans.ts. It only fetches and decodes the pre-packed WebP maps (see
// tools/sculta/world/scans.py): kit files are 512 RGBA already flipped and packed, triplanar files are 384 RGB.
// Nothing is packed, flipped or scaled per pixel in JavaScript here: OffscreenCanvas does the decode and the
// bump of a generated layer (only `caution` has no scan). Finished buffers and ImageBitmaps are transferred.
// One request is handled at a time so a first map load never holds several kinds of pixels at once.

interface UrlSet { ka?: string; kd?: string; ta?: string; tn?: string; tr?: string }
type Req =
  | { id: number; kind: string; parts: ('kit' | 'tri')[]; urls: UrlSet }
  | { genId: number; albedo: ArrayBuffer; detail: ArrayBuffer; size: number };

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Req>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

async function bitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url); if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob());
}

function rgbaOf(bm: ImageBitmap): Uint8Array {
  const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(bm, 0, 0);
  const d = x.getImageData(0, 0, bm.width, bm.height).data;
  return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
}

async function handle(req: Req) {
  if ('genId' in req) {
    const s = req.size, t = 512, up = (buf: ArrayBuffer) => {
      const src = new OffscreenCanvas(s, s), sx = src.getContext('2d')!;
      sx.putImageData(new ImageData(new Uint8ClampedArray(buf), s, s), 0, 0);
      const dst = new OffscreenCanvas(t, t), dx = dst.getContext('2d', { willReadFrequently: true })!;
      dx.imageSmoothingQuality = 'high'; dx.drawImage(src, 0, 0, t, t);
      const d = dx.getImageData(0, 0, t, t).data;
      return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    };
    const a = up(req.albedo), d = up(req.detail);
    ctx.postMessage({ genId: req.genId, kitAlbedo: a.buffer, kitDetail: d.buffer }, [a.buffer, d.buffer]);
    return;
  }
  const kit = req.parts.includes('kit'), tri = req.parts.includes('tri');
  const out: Record<string, unknown> = { id: req.id };
  const transfer: Transferable[] = [];
  if (kit) {
    const [ab, db] = await Promise.all([bitmap(req.urls.ka!), bitmap(req.urls.kd!)]);
    const a = rgbaOf(ab), d = rgbaOf(db); ab.close(); db.close();
    out.kitAlbedo = a.buffer; out.kitDetail = d.buffer; transfer.push(a.buffer, d.buffer);
  }
  if (tri) {
    const [a, n, r] = await Promise.all([bitmap(req.urls.ta!), bitmap(req.urls.tn!), bitmap(req.urls.tr!)]);
    out.triAlbedo = a; out.triNormal = n; out.triRough = r; transfer.push(a, n, r);
  }
  ctx.postMessage(out, transfer);
}

let chain: Promise<void> = Promise.resolve();
ctx.onmessage = e => {
  const req = e.data;
  chain = chain.then(() => handle(req)).catch(err => {
    ctx.postMessage({ error: String(err?.message ?? err), id: 'id' in req ? req.id : undefined, genId: 'genId' in req ? req.genId : undefined });
  });
};
