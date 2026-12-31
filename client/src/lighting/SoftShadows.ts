// Shadows that let go: hard where a thing touches the wall, wider and paler the further the wall is behind it. For the torch, the only spot light with a
// shadow map. Six looks for what stands in the way and twelve for the shadow, about what the old fixed blur cost. In the chunk, before anything compiles.
import * as THREE from 'three';

/** Radius of the lamp in metres (larger than life: it has to read on a small picture), and the nearest and furthest blur in texels. */
const LAMP = 0.10, LEAST = 1.1, MOST = 15;
/** Near plane of the torch's shadow camera (Torches.ts), and the width of its picture one metre away. */
export const softShadows = (near: number, halfAngle: number) => {
  const c = THREE.ShaderChunk.shadowmap_pars_fragment, from = c.indexOf('vec2 texelSize = vec2( 1.0 ) / shadowMapSize;\n\t\t\tfloat dx = texelSize.x;'), to = c.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (from < 0 || to < from) throw new Error('three.js has moved its soft shadows');
  THREE.ShaderChunk.shadowmap_pars_fragment = c.slice(0, from) + /* glsl */`
			// A ring of points turned by a different angle in every pixel (interleaved gradient noise): the grain of the picture hides the rest.
			float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, block = 0.0, count = 0.0;
			vec2 texel = 1.0 / shadowMapSize;
			for ( int i = 0; i < 6; i ++ ) {
				float a = float( i ) * 2.3999632 + turn, r = sqrt( ( float( i ) + 0.5 ) / 6.0 ) * ${(MOST * 0.75).toFixed(2)};
				float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * texel ) );
				if ( d < shadowCoord.z ) { block += d; count += 1.0; }
			}
			float wide = ${LEAST.toFixed(2)};
			if ( count > 0.5 ) {
				float far = ${near.toFixed(3)} / max( 1.009 - shadowCoord.z, 1e-4 ), close = ${near.toFixed(3)} / max( 1.009 - block / count, 1e-4 );
				wide = clamp( ${(LAMP / (2 * Math.tan(halfAngle))).toFixed(5)} * ( far - close ) / ( close * far ) * shadowMapSize.x, ${LEAST.toFixed(2)}, ${MOST.toFixed(2)} );
			}
			shadow = 0.0;
			for ( int i = 0; i < 12; i ++ ) {
				float a = float( i ) * 2.3999632 + turn; vec2 o = vec2( cos( a ), sin( a ) ) * sqrt( ( float( i ) + 0.5 ) / 12.0 ) * wide * texel;
				shadow += texture2DCompare( shadowMap, shadowCoord.xy + o, shadowCoord.z );
			}
			shadow *= 1.0 / 12.0;

		` + c.slice(to);
};
