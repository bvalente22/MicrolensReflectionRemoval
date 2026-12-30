// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// MLRAnimContrast.test.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Tests of the contrast of MLR Compare's frames (design section 15.5, D446;
 * MLRAnimContrast.js): what images of the same picture differ by, the size of the
 * reflections and the star found from it, and frames that differ by the correction
 * alone, whatever part of the image is shown.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRAnimContrast.js" ) ).context;

const W = 600, H = 420, SCALE = 4, X = 310, Y = 205, R = 40, GRAIN = 4e-6;

/*
 * A field in samples of 4 px: a bright star with its glow, a nebula, grain; with
 * light > 0 the donuts of a grid around the star; without: no star.
 */
function Scene( light, o )
{
   const a = new Float32Array( W*H );
   let s = 11;
   const Random = () => { s = (s*48271) % 2147483647; return s/2147483647 - 0.5; };
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - X, y - Y );
         let v = 1e-3 + 1e-4*Math.exp( -((x - 150)*(x - 150) + (y - 330)*(y - 330))/30000 ) + 1e-4*x/W + 3*GRAIN*(Random() + Random() + Random());
         if ( !(o && o.starless) )
            v += Math.min( 0.9, 2*Math.exp( -r*r/30 ) ) + 8e-4/(1 + r*r/400);
         if ( light > 0 )
            for ( let n = -1; n <= 1; ++n )
               for ( let m = -2; m <= 2; ++m )
               {
                  const d = Math.hypot( x - X - 110*m, y - Y - 110*n );
                  if ( (m !== 0 || n !== 0) && d < R && d > 0.4*R )
                     v += light;
               }
         a[y*W + x] = v;
      }
   return a;
}

const before = Scene( 2.5e-5 );
const after = Scene( 0 );
const noise = [ 4*GRAIN ];
const Field = ( images, o ) => F.MLRAnimContrastField( images, Object.assign( { width: W, height: H, scale: SCALE, noise, known: null, starless: null }, o ) );
const tile = { x0: 0, y0: 0, width: W, height: H, scale: SCALE };
const Show = ( plane, field, correction ) =>
   F.MLRAnimContrastPlanes( [ plane ], F.MLRContrastLevels( field, tile, false ), field, tile, 50, correction === true )[0];

function Mean( a, x, y, r )
{
   let s = 0;
   let n = 0;
   for ( let j = y - r; j <= y + r; ++j )
      for ( let i = x - r; i <= x + r; ++i, ++n )
         s += a[j*W + i];
   return s/n;
}

Test( "Compare's contrast: the image with the least light is the corrected one; the difference holds the reflections and no rounding", () =>
{
   for ( const images of [ [ [ before ], [ after ] ], [ [ after ], [ before ] ], [ [ before ], [ after ], [ before ] ] ] )
   {
      const d = F.MLRAnimDifference( images, noise );
      assert.equal( images[d.corrected][0], after );
      assert.ok( Math.abs( d.pattern[0][Y*W + X + 110 + 25] - 2.5e-5 ) < 1e-9 && d.pattern[0][Y*W + X] === 0 );
   }
   // kept in 16 bits
   const Whole = a => a.map( v => Math.round( 65535*v )/65535/16 );
   const d = F.MLRAnimDifference( [ [ Whole( after ) ], [ Whole( after ).map( ( v, q ) => v + ((q % 3 === 0) ? 1e-6 : 0) ) ] ], noise );
   assert.ok( d.pattern[0].every( v => v === 0 ), "rounding was taken for a difference" );
} );

Test( "Compare's contrast: the size of the reflections and the star are found in the images", () =>
{
   const d = F.MLRAnimDifference( [ [ before ], [ after ] ], noise );
   const r = F.MLRAnimSpotRadius( d.pattern, W, H );
   assert.ok( Math.abs( r/R - 1 ) < 0.12, "radius " + r );
   const at = F.MLRAnimBrightest( [ after ], W, H );
   assert.ok( Math.hypot( at.x - X, at.y - Y ) <= 1.5, JSON.stringify( at ) );
   // nothing in the image, nothing differs
   assert.equal( F.MLRAnimSpotRadius( [ new Float32Array( W*H ) ], W, H ), 0 );
   assert.equal( F.MLRAnimBrightest( [ Scene( 0, { starless: true } ) ], W, H ), null );
   // where all touch, no size is made up
   assert.equal( F.MLRAnimSpotRadius( [ new Float32Array( W*H ).fill( 1e-5 ) ], W, H ), 0 );
} );

Test( "Compare's contrast: before and after differ by the reflections alone, which stand out; the background is mid-grey", () =>
{
   const field = Field( [ [ before ], [ after ] ] );
   const a = Show( before, field );
   const b = Show( after, field );
   let away = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         let near = false;
         for ( let n = -1; n <= 1; ++n )
            for ( let m = -2; m <= 2; ++m )
               near = near || Math.hypot( x - X - 110*m, y - Y - 110*n ) < R + 6;
         if ( !near )
            away = Math.max( away, Math.abs( a[y*W + x] - b[y*W + x] ) );
      }
   assert.ok( away < 1e-6, "the frames differ elsewhere by " + away );
   const seen = [ Mean( a, X + 110 + 27, Y, 5 ), Mean( b, X + 110 + 27, Y, 5 ), Mean( b, 60, 60, 20 ), Mean( b, 150, 330, 20 ) ];
   assert.ok( seen[0] > seen[1] + 0.2 && Math.abs( seen[1] - 0.5 ) < 0.08 && Math.abs( seen[2] - 0.5 ) < 0.08 && Math.abs( seen[3] - 0.5 ) < 0.12, seen.join() );
   // whichever comes first
   assert.deepEqual( Show( after, Field( [ [ after ], [ before ] ] ) ), b );
} );

Test( "Compare's contrast: without stars the field comes from the corrected image, also where only the other one is without them", () =>
{
   const s = [ Scene( 2.5e-5, { starless: true } ), Scene( 0, { starless: true } ) ];
   const one = Show( s[0], Field( [ [ before ], [ after ] ], { starless: { of: 0, planes: [ s[0] ] } } ) );
   const two = Show( s[0], Field( [ [ before ], [ after ] ], { starless: { of: 1, planes: [ s[1] ] } } ) );
   let most = 0;
   for ( let q = 0; q < one.length; ++q )
      most = Math.max( most, Math.abs( one[q] - two[q] ) );
   assert.ok( most < 0.01, "they differ by " + most );
   assert.ok( Mean( one, X, Y, 6 ) < 0.6, "the star's place is bright: " + Mean( one, X, Y, 6 ) );
} );

Test( "Compare's contrast: a correction is mid-grey where nothing was changed, and as strong as the step between the frames", () =>
{
   const field = Field( [ [ before ], [ after ] ] );
   const c = Show( before.map( ( v, q ) => v - after[q] ), field, true );
   assert.ok( Math.abs( Mean( c, 25, 150, 8 ) - 0.5 ) < 1e-4, "elsewhere: " + Mean( c, 25, 150, 8 ) );
   const on = Mean( c, X + 110 + 27, Y, 5 );
   assert.ok( on > 0.7, "the reflection: " + on );
   const less = Show( before.map( ( v, q ) => after[q] - v ), field, true );
   assert.ok( Math.abs( Mean( less, X + 110 + 27, Y, 5 ) - (1 - on) ) < 1e-3, "light that was added" );
} );

Test( "Compare's contrast: a part of an image looks as in the whole, also when it begins between two samples", () =>
{
   const field = Field( [ [ before ], [ after ] ] );
   const whole = Show( after, field );
   const m = F.MLRContrastMargin( field, SCALE ) + 1;
   const part = { x0: 200, y0: 120, width: 220, height: 170, scale: SCALE };
   const Cut = a => { const out = new Float32Array( part.width*part.height ); for ( let y = 0; y < part.height; ++y ) out.set( a.subarray( (part.y0 + y)*W + part.x0, (part.y0 + y)*W + part.x0 + part.width ), y*part.width ); return out; };
   const Most = ( p, a ) =>
   {
      let most = 0;
      for ( let y = m; y < part.height - m; ++y )
         for ( let x = m; x < part.width - m; ++x )
            most = Math.max( most, Math.abs( a[y*part.width + x] - whole[(part.y0 + y)*W + part.x0 + x] ) );
      return most;
   };
   const at = t => F.MLRAnimContrastPlanes( [ Cut( after ) ], F.MLRContrastLevels( field, t, false ), field, t, 50, false )[0];
   assert.ok( Most( part, at( part ) ) < 1e-3, "a part differs by " + Most( part, at( part ) ) );
   // a fiftieth of a sample further: nearly the same, and nothing breaks
   const shifted = Object.assign( {}, part, { x0: part.x0 + 0.02, y0: part.y0 + 0.02 } );
   assert.ok( Most( part, at( shifted ) ) < 0.05, "between samples it differs by " + Most( part, at( shifted ) ) );
   assert.ok( at( shifted ).every( v => v >= 0 && v <= 1 ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRAnimContrast.test.js - Released 2026-12-30
// ----------------------------------------------------------------------------
