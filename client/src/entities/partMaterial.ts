// The one material behind every character, weapon, monster and gib. Hardly anything here has UVs, so detail is
// procedural in the part's own space, in metres: it sticks to the limb and is the same size on every scale.
// The squad's models also bring pictures (SkinTiles.ts); there the noise steps back.
// `finish` = kind + roughness (0.01..0.99) picks the surface; the kind comes from the source material's name.
import * as THREE from 'three';
import { SQUAD_COLORS } from '../../../shared/characters';
import { roofedLights, roofedMaps } from '../textures/triplanar';
import { weather } from '../textures/weather';
import { TILE_FRAG_PARS, TILE_VERT, TILE_VERT_PARS, tiles } from './SkinTiles';

export const KINDS = ['plain', 'cloth', 'skin', 'leather', 'hair', 'metal', 'rust', 'glow', 'eye', 'flesh', 'wood', 'bone', 'gore', 'moss', 'stone', 'gunmetal', 'gunpaint', 'bodywork', 'void', 'gunwood'] as const;
/** A finish may carry a squad colour on top, 1 to 6 times this. */
export const RIM = 32;
export type PartKind = (typeof KINDS)[number];

/** Longest match first where names overlap. Works on `<skin>_shirt`, on tool parts and on pbr() kinds. */
const BY_NAME: [RegExp, PartKind][] = [
  [/^stone/, 'stone'], [/^void/, 'void'], [/^bodywork/, 'bodywork'], [/^gunmetal/, 'gunmetal'], [/^gunpaint/, 'gunpaint'], [/^gunwood/, 'gunwood'], [/eye_?glow|lamp|glow|ember/, 'glow'], [/eye|visor|wet|gum/, 'eye'], [/skin|hand$/, 'skin'], [/flesh|pale/, 'flesh'], [/hair|fur/, 'hair'], [/shoe|leather|k_brown|boot|belt/, 'leather'],
  [/rust|corrugate/, 'rust'], [/gun|steel|metal|mag$|gold|caution/, 'metal'], [/bark|timber|root|wood/, 'wood'], [/bone|teeth|claw|tooth/, 'bone'], [/stump|blood|gore|wound|maw/, 'gore'], [/moss|ground/, 'moss'],
  [/shirt|pants|canvas|jacket|tape|cloth|torso|limb|pelvis|k_/, 'cloth'],
];
export function kindOf(name: string): PartKind { for (const [r, k] of BY_NAME) if (r.test(name)) return k; return 'plain'; }

/** Packs a source material into (colour, finish). Emissive parts take their emissive colour. */
export function paintOf(m: THREE.Material, meshName: string, color: THREE.Color): number {
  const s = m as THREE.MeshStandardMaterial, lit = s.emissive && s.emissive.r + s.emissive.g + s.emissive.b > 0.05;
  // Eye whites, teeth and buttons share the names of hats and shirts: keep them clean, or faces turn to noise.
  let kind: PartKind = lit ? 'glow' : kindOf(m.name);
  if (/^k_/.test(m.name) && kind === 'cloth') kind = /_hat_|shirt|torso|spine|pants|hips/.test(meshName) ? 'cloth' : 'plain';
  color.copy(lit ? s.emissive : s.color ?? color.setScalar(0.6));
  const rough = THREE.MathUtils.clamp(s.roughness ?? 0.8, 0.02, 0.98);
  return KINDS.indexOf(kind) + rough;
}

/** 32 cubed, seamless: gradient in rgb, height in alpha, so one fetch gives tone and bump. */
function noise3(): THREE.Data3DTexture {
  const N = 32, M = N - 1, h = new Float32Array(N * N * N), at = (x: number, y: number, z: number) => ((z & M) * N + (y & M)) * N + (x & M);
  let seed = 11; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (const [cells, amp] of [[4, 0.5], [8, 0.32], [16, 0.18]]) {
    const g = new Float32Array(cells ** 3); for (let i = 0; i < g.length; i++) g[i] = rnd();
    const step = N / cells, pick = (x: number, y: number, z: number) => g[((z % cells) * cells + (y % cells)) * cells + (x % cells)], e = (t: number) => t * t * (3 - 2 * t);
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const ix = Math.floor(x / step), iy = Math.floor(y / step), iz = Math.floor(z / step), fx = e(x / step - ix), fy = e(y / step - iy), fz = e(z / step - iz);
      let v = 0; for (let k = 0; k < 8; k++) v += pick(ix + (k & 1), iy + (k >> 1 & 1), iz + (k >> 2)) * (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy) * (k & 4 ? fz : 1 - fz);
      h[at(x, y, z)] += v * amp;
    }
  }
  const d = new Uint8Array(N * N * N * 4), c = (v: number) => Math.max(0, Math.min(255, Math.round(127.5 + v * 127.5 * 4)));
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = at(x, y, z) * 4; d[o] = c(h[at(x + 1, y, z)] - h[at(x - 1, y, z)]); d[o + 1] = c(h[at(x, y + 1, z)] - h[at(x, y - 1, z)]); d[o + 2] = c(h[at(x, y, z + 1)] - h[at(x, y, z - 1)]);
    d[o + 3] = Math.max(0, Math.min(255, (h[at(x, y, z)] - 0.5) * 1.7 * 255 + 127.5));
  }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

const VERT_PARS = /* glsl */`
attribute vec4 aPaint;
varying vec3 vPartP; varying vec3 vPartN; flat varying float vFinish; flat varying mat3 vPartR; flat varying float vOpen; flat varying float vRim;
#ifndef PART_FIXTURE
${TILE_VERT_PARS}
#endif
`;
const VERT = /* glsl */`
{
  mat3 pm = mat3( batchingMatrix );
  vec3 ps = max( vec3( length( pm[0] ), length( pm[1] ), length( pm[2] ) ), vec3( 1e-6 ) );
  vPartP = position * ps; vPartN = normal / ps;
  #ifndef PART_FIXTURE
  ${TILE_VERT}
  #endif
  vPartR = mat3( viewMatrix ) * mat3( pm[0] / ps.x, pm[1] / ps.y, pm[2] / ps.z );
  int pi = int( getIndirectIndex( gl_DrawID ) ), pw = textureSize( batchingColorTexture, 0 ).x;
  float pf = texelFetch( batchingColorTexture, ivec2( pi % pw, pi / pw ), 0 ).a;
  vRim = pf > 0.0 ? floor( pf / 32.0 ) : 0.0; pf -= vRim * 32.0;
  vFinish = pf > 0.0 ? pf : aPaint.a; vColor.rgb *= aPaint.rgb;
  // Fixtures only: COVER says which face of a door or lamp is under a roof.
  vOpen = pf < -2.5 || ( pf < -1.5 && normal.z > -0.3 ) || ( pf < -0.5 && pf > -1.5 && normal.z < 0.3 ) ? 0.0 : 1.0;
}
`;
const FRAG_PARS = /* glsl */`
varying vec3 vPartP; varying vec3 vPartN; flat varying float vFinish; flat varying mat3 vPartR; flat varying float vOpen; flat varying float vRim; uniform vec3 partRim[ 7 ];
uniform highp sampler3D partNoise; uniform float partFlash;
#ifndef PART_FIXTURE
${TILE_FRAG_PARS}
#endif
struct Part { vec3 color; vec3 bump; float rough; float metal; float glow; };
/** Two noise octaves plus one pattern per surface. Fine patterns fade out before they can shimmer. */
Part partSurface( vec3 base, vec3 n ) {
  float kind = floor( vFinish ); Part s; s.color = base; s.bump = vec3( 0.0 ); s.rough = fract( vFinish ); s.metal = 0.0; s.glow = 0.0;
  int k = int( kind + 0.5 );
  if ( k == 7 ) { s.glow = 1.0; return s; }
  #ifndef PART_FIXTURE
    // Nobody is clean out here: white cloth is grey, and what is dark already stays as it is.
    if ( k != 8 ) { base /= 1.0 + 0.95 * max( base.r, max( base.g, base.b ) ); s.color = base; }
  #endif
  vec3 p = vPartP, sa = vec3( 5.0 ), sb = vec3( 22.0 );
  if ( k == 4 ) { sa = vec3( 9.0, 2.0, 9.0 ); sb = vec3( 46.0, 5.0, 46.0 ); }
  else if ( k == 5 || k == 6 ) { sa = vec3( 7.0 ); sb = vec3( 12.0, 60.0, 12.0 ); }
  else if ( k == 10 ) { sa = vec3( 6.0, 0.9, 6.0 ); sb = vec3( 26.0, 3.2, 26.0 ); }
  else if ( k == 15 ) { sa = vec3( 9.0 ); sb = vec3( 61.0, 61.0, 13.0 ); }
  else if ( k == 16 ) { sa = vec3( 8.0 ); sb = vec3( 37.0 ); }
  else if ( k == 19 ) { sa = vec3( 11.0, 11.0, 2.6 ); sb = vec3( 74.0, 74.0, 7.0 ); }
  else if ( k == 17 ) { sa = vec3( 1.7 ); sb = vec3( 9.0, 6.0, 9.0 ); }
  else if ( k == 9 || k == 12 ) { sa = vec3( 3.2 ); sb = vec3( 14.0, 9.0, 14.0 ); }
  #ifdef PART_FIXTURE
    // A door is ten times a limb: longer grain and wider stains, and every board from another tree.
    // Wood has no gloss of its own, so its fraction says how a board lies: below 0.15 along x, below 0.35 along z, else upright.
    int lie = k == 10 ? s.rough < 0.15 ? 1 : s.rough < 0.35 ? 2 : 0 : 0; if ( lie == 1 ) p = p.yxz; else if ( lie == 2 ) p = p.xzy;
    if ( k == 10 ) { sa = vec3( 8.0, 0.42, 8.0 ); sb = vec3( 19.0, 0.90, 19.0 ); p += floor( p.x * 4.545 + 0.5 ) * vec3( 0.0, 0.37, 0.213 ) + base.r * 3.0; }
    else if ( k == 14 ) { sa = vec3( 0.9, 1.6, 0.9 ); sb = vec3( 11.0 ); p += base.r * 2.0; }
    else if ( k == 5 || k == 6 || k == 0 ) { sa = vec3( 1.7 ); sb = vec3( 6.1, 7.3, 6.1 ); p += base.g * 2.0; }
  #endif
  vec4 a = texture( partNoise, p * sa ), b = texture( partNoise, p * sb );
  vec3 ga = ( a.rgb * 2.0 - 1.0 ), gb = ( b.rgb * 2.0 - 1.0 );
  #ifndef PART_FIXTURE
    // Folds, dirt and pores are in the picture already: keep the tone of each surface, and little of its noise.
    if ( vTile > 0.5 ) { a.a = mix( 0.55, a.a, 0.3 ); b.a = mix( 0.5, b.a, 0.35 ); ga *= 0.3; gb *= 0.5; }
  #endif
  float px = max( length( dFdx( p ) ), length( dFdy( p ) ) );
  vec3 an = abs( n ); vec2 uv = an.y > max( an.x, an.z ) ? p.xz : an.x > an.z ? p.zy : p.xy;
  if ( k == 1 ) {
    // Coarse weave, creases and damp patches.
    vec2 t = uv * 1050.0; float fade = 1.0 - smoothstep( 0.0012, 0.0040, px ), weave = sin( t.x ) * sin( t.y ) * fade;
    #ifndef PART_FIXTURE
      if ( vTile > 0.5 ) weave = 0.0; // the picture has its own threads
    #endif
    float damp = smoothstep( 0.52, 0.80, a.a );
    s.color *= ( 0.62 + 0.42 * a.a ) * ( 0.86 + 0.24 * b.a ) * ( 1.0 + 0.16 * weave ) * ( 1.0 - 0.22 * damp );
    s.bump = ga * 0.26 + gb * 0.20; s.rough = 0.93 - 0.25 * damp;
  } else if ( k == 2 ) {
    // Blood under the skin: warmer, darker and blotchy, so a torch at arm's length does not bleach a face.
    s.color = base * vec3( 0.56, 0.42, 0.35 ) * mix( vec3( 1.10, 0.86, 0.80 ), vec3( 1.0, 1.0, 0.98 ), smoothstep( 0.25, 0.7, a.a ) ) * ( 0.93 + 0.14 * b.a );
    s.bump = gb * 0.07; s.rough = 0.60 + 0.16 * b.a;
  } else if ( k == 3 ) {
    float scuff = smoothstep( 0.58, 0.82, b.a * 0.6 + a.a * 0.45 );
    s.color = base * ( 0.75 + 0.4 * a.a ) + vec3( 0.050, 0.043, 0.036 ) * scuff; s.bump = gb * 0.16; s.rough = 0.42 + 0.42 * scuff;
  } else if ( k == 4 ) {
    s.color *= 0.62 + 0.75 * b.a; s.bump = gb * vec3( 0.55, 0.1, 0.55 ); s.rough = 0.62;
  } else if ( k == 5 ) {
    // Bare edges and scratches are brighter and shinier than the finish; oily dirt sits in between.
    float wear = smoothstep( 0.60, 0.78, a.a * 0.55 + b.a * 0.5 ), dirt = smoothstep( 0.55, 0.25, a.a );
    s.color = mix( base * ( 0.85 + 0.35 * b.a ), base * 0.5 + vec3( 0.20, 0.21, 0.22 ), wear ); s.color = mix( s.color, vec3( 0.045, 0.036, 0.028 ), dirt * 0.55 );
    s.bump = gb * 0.08; s.rough = mix( fract( vFinish ) + 0.12 * a.a, 0.27, wear ) + 0.35 * dirt; s.metal = 0.38;
  } else if ( k == 6 ) {
    float flake = smoothstep( 0.42, 0.60, a.a );
    #ifdef PART_FIXTURE
      flake = 0.35 + 0.5 * smoothstep( 0.25, 0.80, a.a ); // a whole digger in two tones would be camouflage
    #endif
    s.color = mix( base * vec3( 0.52, 0.44, 0.42 ), base * vec3( 1.35, 1.12, 0.92 ), flake ) * ( 0.7 + 0.6 * b.a ); s.bump = ga * 0.5 + gb * 0.22; s.rough = 0.95 - 0.2 * ( 1.0 - flake ); s.metal = 0.12;
  } else if ( k == 8 ) { s.rough = 0.12;
  } else if ( k == 9 ) {
    // Drowned meat: bruises, and dark veins where the noise crosses its middle.
    float vein = 1.0 - smoothstep( 0.0, 0.07, abs( a.a - 0.5 ) ), bruise = smoothstep( 0.55, 0.85, b.a * 0.5 + a.a * 0.55 );
    s.color = base * ( 0.72 + 0.5 * b.a ); s.color = mix( s.color, base * vec3( 0.42, 0.22, 0.34 ), bruise * 0.65 ); s.color = mix( s.color, base * vec3( 0.30, 0.20, 0.26 ), vein * 0.55 );
    s.bump = ga * 0.22 + gb * 0.42 - ga * vein * 0.3; s.rough = 0.40 + 0.35 * b.a;
  } else if ( k == 10 ) {
    float crack = smoothstep( 0.46, 0.30, b.a );
    #ifdef PART_FIXTURE
      crack *= 0.4; b.a = mix( 0.5, b.a, 0.6 );
    #endif
    s.color = base * ( 0.55 + 0.9 * b.a ) * ( 0.75 + 0.5 * a.a ); s.color = mix( s.color, base * 0.16, crack * 0.8 ); s.bump = gb * vec3( 1.1, 0.35, 1.1 ) + ga * vec3( 0.4, 0.1, 0.4 ); s.rough = 0.92;
    #ifdef PART_FIXTURE
      if ( lie == 1 ) s.bump = s.bump.yxz; else if ( lie == 2 ) s.bump = s.bump.xzy;
    #endif
  } else if ( k == 11 ) {
    s.color = base * mix( vec3( 0.62, 0.46, 0.30 ), vec3( 1.0 ), smoothstep( 0.2, 0.65, a.a ) ); s.bump = gb * 0.12; s.rough = 0.42;
  } else if ( k == 12 ) {
    s.color = base * ( 0.45 + 1.0 * b.a ); s.bump = gb * 0.7; s.rough = 0.22 + 0.25 * a.a;
  } else if ( k == 13 ) {
    s.color = base * ( 0.45 + 1.1 * b.a ); s.bump = gb * 0.9; s.rough = 1.0;
  } else if ( k == 15 ) {
    // A gun in the hand is seen from 30 cm: brushed along the barrel, rubbed bright in places, grease in the rest and a few rust freckles.
    float rub = smoothstep( 0.52, 0.80, a.a * 0.6 + b.a * 0.45 ), grime = smoothstep( 0.52, 0.22, a.a ), spot = smoothstep( 0.66, 0.76, a.g * 0.35 + b.a * 0.65 );
    s.color = base * ( 0.80 + 0.36 * b.a ); s.color = mix( s.color, base * 1.35 + 0.022, rub * 0.55 ); s.color = mix( s.color, base * 0.42 + vec3( 0.006, 0.004, 0.002 ), grime * 0.6 ); s.color = mix( s.color, vec3( 0.070, 0.028, 0.012 ), spot * 0.5 );
    s.bump = gb * 0.07; s.rough = clamp( fract( vFinish ) + 0.16 * b.a - 0.12 * rub + 0.30 * grime + 0.4 * spot, 0.2, 1.0 ); s.metal = 0.42 * ( 1.0 - spot );
  } else if ( k == 16 ) {
    // Old paint on steel: chips with a bright rim, rust inside them, runs of it below.
    float h = a.a * 0.62 + b.a * 0.40, chip = smoothstep( 0.500, 0.525, h ), rim = chip * ( 1.0 - smoothstep( 0.525, 0.560, h ) );
    s.color = base * ( 0.78 + 0.34 * b.a ) * mix( vec3( 1.0 ), vec3( 0.86, 0.66, 0.50 ), smoothstep( 0.34, 0.50, h ) );
    s.color = mix( s.color, mix( vec3( 0.075, 0.030, 0.014 ), vec3( 0.235, 0.092, 0.032 ), smoothstep( 0.35, 0.75, b.a ) ), chip ); s.color = mix( s.color, vec3( 0.23, 0.215, 0.20 ), rim * 0.55 );
    s.bump = gb * mix( 0.10, 0.34, chip ) + ga * rim * 0.4; s.rough = mix( fract( vFinish ), 0.95, chip ) - 0.35 * rim; s.metal = 0.15 + 0.25 * rim;
  } else if ( k == 19 ) {
    // A stock: grain along the barrel, oil gone where hands were, black in the pores and in the dents.
    float pore = smoothstep( 0.40, 0.24, b.a ), rub = smoothstep( 0.56, 0.80, a.a * 0.7 + b.a * 0.3 ), wet = smoothstep( 0.40, 0.18, a.a );
    s.color = base * ( 0.62 + 0.72 * b.a ); s.color = mix( s.color, base * vec3( 1.35, 1.45, 1.60 ) + 0.018, rub * 0.55 ); s.color = mix( s.color, base * 0.16, max( pore * 0.75, wet * 0.6 ) );
    s.bump = gb * vec3( 0.26, 0.26, 0.06 ); s.rough = clamp( fract( vFinish ) - 0.10 + 0.35 * rub + 0.2 * pore, 0.3, 1.0 );
  } else if ( k == 17 ) {
    // The panels of a cart: whole sheets of sun-bleached paint, rust where the big noise peaks, mud that dried in the folds.
    float h = a.a * 0.72 + b.a * 0.30, chip = smoothstep( 0.690, 0.715, h ), stain = smoothstep( 0.54, 0.70, h ), mud = smoothstep( 0.42, 0.16, a.a ) * ( 0.5 + 0.5 * b.a );
    s.color = base * ( 0.80 + 0.30 * b.a ) * mix( vec3( 1.0 ), vec3( 0.72, 0.60, 0.50 ), stain * 0.7 );
    s.color = mix( s.color, mix( vec3( 0.080, 0.034, 0.016 ), vec3( 0.200, 0.085, 0.034 ), b.a ), chip ); s.color = mix( s.color, vec3( 0.105, 0.080, 0.052 ), mud * 0.65 );
    s.bump = gb * mix( 0.05, 0.28, chip ); s.rough = mix( fract( vFinish ) + 0.2 * mud, 0.95, chip ); s.metal = 0.10;
  } else if ( k == 18 ) {
    // A socket with nothing in it: metal of no colour sends nothing back, whatever shines into it.
    s.color = vec3( 0.0 ); s.rough = 1.0; s.metal = 1.0;
  #ifdef PART_FIXTURE
  } else if ( k == 14 ) {
    // Cut stone: damp clouds, grit, and a paler skin where the noise peaks.
    s.color = base * ( 0.50 + 0.65 * a.a ) * ( 0.70 + 0.6 * b.a ); s.bump = ga * 0.25 + gb * 0.55; s.rough = 0.96;
  #endif
  } else { s.color *= 0.90 + 0.16 * a.a; s.bump = gb * 0.03; }
  return s;
}
`;

/** Finish of a fixture whose paint is baked in: open sky, roof behind it (-Z), roof in front of it, roof all round. */
export const COVER = { none: 0, back: -1, front: -2, all: -3 } as const;

const shared: (THREE.MeshStandardMaterial | undefined)[] = []; let noise: THREE.Data3DTexture | null = null;
/** One instance and one program for every batch of bodies, so a second batch never compiles anything new. `fixture` = doors and lamps, which stay lit in a flash like the house around them. */
export function partMaterial(fixture = false): THREE.MeshStandardMaterial {
  const old = shared[+fixture]; if (old) return old;
  noise ??= noise3(); const uniforms = { partNoise: { value: noise }, partTiles: { value: tiles }, partFlash: weather.flash, partRim: { value: [new THREE.Color(0), ...SQUAD_COLORS.map(c => new THREE.Color(c))] } };
  // Double sided with the true normal on both faces: mirrored parts flip their winding and must not turn black.
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1, side: THREE.DoubleSide }); m.name = fixture ? 'fixtures' : 'parts'; if (fixture) m.defines = { ...m.defines, PART_FIXTURE: '' };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', `vec3 partN = normalize( vPartN ); Part part = partSurface( vColor.rgb${fixture ? '' : ' * partTile()'}, partN );`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = part.color;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( part.rough, 0.05, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = part.metal;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( normal - vPartR * ( part.bump - dot( part.bump, partN ) * partN ) );')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += part.color * part.glow * 1.6;
        // Friends have a thin edge in their colour, just enough to tell one in the dark.
        if ( vRim > 0.5 ) { float edge = 1.0 - abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ); totalEmissiveRadiance += partRim[ int( vRim + 0.5 ) ] * edge * edge * edge * 0.22; }
        #if defined( USE_FOG ) && ! defined( PART_FIXTURE )
        // Everybody else gives back a little of the haze at the edge: enough to see that something stands there, never what.
        else { float edge = 1.0 - abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ); edge *= edge; totalEmissiveRadiance += ( fogColor * 0.85 + vec3( 0.0016, 0.0024, 0.0030 ) ) * edge * edge; }
        #endif`);
    // Lightning lights the haze, not the thing standing in it: from 14 m on a body turns into a black cut-out.
    if (fixture) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', roofedLights('vOpen')).replace('#include <lights_fragment_maps>', roofedMaps('vOpen'));
    else s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
        float cutout = partFlash * smoothstep( 14.0, 28.0, vFogDepth );
        float fogFactor = 1.0 - exp( - fogLow() * fogLow() * vFogDepth * vFogDepth );
        gl_FragColor.rgb = mix( mix( gl_FragColor.rgb, vec3( dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.55 * fogFactor ) * ( 1.0 - 0.92 * cutout ), fogColor, fogFactor * ( 1.0 - 0.94 * cutout ) );
      #endif`);
  };
  m.customProgramCacheKey = () => m.name; return shared[+fixture] = m;
}
