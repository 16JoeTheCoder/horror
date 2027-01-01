// The pictures on the clothes, faces and hair of the squad, one layer each of a single texture array, so that the one draw
// call of a batch can use all of them. Layers instead of an atlas: canvas repeats by itself and nothing bleeds in mipmaps.
// Only what is registered here is ever drawn with a picture. A texel multiplies the colour of its material.
import * as THREE from 'three';

const SIZE = 512;
/** Below this much alpha there is no hair. */
export const CUT = 0.4;
const layers: Uint8ClampedArray[] = [], known = new Map<unknown, number>();

export const tiles = new THREE.DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1);
tiles.format = THREE.RGBAFormat; tiles.type = THREE.UnsignedByteType; tiles.colorSpace = THREE.SRGBColorSpace; tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
tiles.magFilter = THREE.LinearFilter; tiles.minFilter = THREE.LinearMipmapLinearFilter; tiles.generateMipmaps = true; tiles.anisotropy = 4; tiles.needsUpdate = true;

/** What lies between the strands has no colour of its own once it was on a canvas, and would draw a dark seam around each of them. */
function bleed(d: Uint8ClampedArray) {
  const sum = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { for (let k = 0; k < 3; k++) sum[k] += d[i + k]; n++; }
  if (n && n < d.length / 4) for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 24) for (let k = 0; k < 3; k++) d[i + k] = sum[k] / n;
}
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** Takes the base colour pictures of everything below these roots. Once, while loading: it uploads the whole array again. */
export function addTiles(roots: THREE.Object3D[]) {
  const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d', { willReadFrequently: true })!, before = layers.length;
  for (const root of roots) root.traverse(o => {
    const map = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map, img = map?.image as CanvasImageSource | undefined; if (!img || known.has(img)) return;
    // glTF puts v = 0 at the top row, and so does an array that is filled from the top.
    x.clearRect(0, 0, SIZE, SIZE); x.drawImage(img, 0, 0, SIZE, SIZE); const d = x.getImageData(0, 0, SIZE, SIZE).data; bleed(d);
    let at = layers.findIndex(l => same(l, d)); if (at < 0) at = layers.push(d) - 1; known.set(img, at + 1); // every model brings the same canvas
  });
  if (layers.length === before) return;
  const data = new Uint8Array(layers.length * SIZE * SIZE * 4); layers.forEach((l, i) => data.set(l, i * SIZE * SIZE * 4));
  tiles.dispose(); tiles.image = { data, width: SIZE, height: SIZE, depth: layers.length }; tiles.needsUpdate = true;
}
/** Layer + 1 of a material's picture, 0 = it has none or nobody registered it. */
export function tileOf(m: THREE.Material): number { const map = (m as THREE.MeshStandardMaterial).map; return map ? known.get(map.image) ?? 0 : 0; }

/** `aTile` = uv and layer + 1. */
export const TILE_VERT_PARS = 'attribute vec3 aTile; varying vec2 vTileUv; flat varying float vTile;';
export const TILE_VERT = 'vTileUv = aTile.xy; vTile = aTile.z;';
/** Hair far away is averaged with the gaps between it, so alpha is raised as the picture shrinks. */
export const TILE_FRAG_PARS = /* glsl */`
varying vec2 vTileUv; flat varying float vTile; uniform highp sampler2DArray partTiles;
vec3 partTile() {
  if ( vTile < 0.5 ) return vec3( 1.0 );
  vec4 t = texture( partTiles, vec3( vTileUv, vTile - 1.0 ) ); vec2 a = dFdx( vTileUv ), b = dFdy( vTileUv );
  float lod = max( 0.0, 0.5 * log2( max( dot( a, a ), dot( b, b ) ) * ${SIZE * SIZE}.0 + 1e-9 ) );
  if ( t.a * ( 1.0 + 0.25 * lod ) < ${CUT} ) discard;
  return t.rgb;
}`;
/** Shadows get the same holes. */
export function cutShadow<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = s => {
    s.uniforms.partTiles = { value: tiles };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${TILE_VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${TILE_VERT}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TILE_FRAG_PARS}`).replace('#include <map_fragment>', 'partTile();');
  };
  m.customProgramCacheKey = () => 'parts_shadow'; return m;
}
