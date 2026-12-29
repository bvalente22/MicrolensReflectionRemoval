// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRContrast.test.js - Released 2026-12-08
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0-rc.3
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Tests of the preview's contrast (src/core/MLRContrast.js; design 7.44,
 * D304, D305): the grain measured, the background that follows a star's glow
 * and a gradient but not a reflection, light left over lighter and light
 * taken in excess darker than mid-grey, and the steadiness: a change shows
 * only where it is (and the smoothing's few samples around it), and a tile
 * shows the same wherever it is cut.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const C = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRContrast.js" ) ).context;

const W = 640;
const H = 480;
const RADIUS = 60;
const STAR = { x: 200, y: 230 };
const DISC = { x: 430, y: 240 };
const NOISE = 4e-6;

/*
 * Gaussian noise from a fixed generator.
 */
function Noise( n, seed )
{
   let s = seed;
   const U = () => (s = (s*48271)%2147483647)/2147483647;
   const out = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
      out[q] = Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   return out;
}

let s_scene = null;

/*
 * A sky with a gradient, a star's glow, grain, and one reflection (a disc).
 */
function Scene()
{
   if ( s_scene !== null )
      return s_scene;
   const noise = Noise( W*H, 7 );
   const sky = new Float32Array( W*H );
   const disc = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - STAR.x, y - STAR.y );
         sky[y*W + x] = 5e-4 + 4e-8*x + 3e-3/(1 + Math.pow( r/12, 2 )) + NOISE*noise[y*W + x];
         disc[y*W + x] = 3e-6*Math.max( 0, Math.min( 1, (RADIUS - Math.hypot( x - DISC.x, y - DISC.y ))/3 ) );
      }
   s_scene = { sky, disc, before: sky.map( ( v, q ) => v + disc[q] ) };
   return s_scene;
}

const TILE = { x0: 0, y0: 0, width: W, height: H, scale: 1 };

function Field( reference, pattern )
{
   return C.MLRContrastField( [ reference ], [ pattern ], { width: W, height: H, scale: 1, radius: RADIUS, centres: [ STAR ],
                                                            noise: [ C.MLRContrastNoise( Scene().before, W, H ) ] } );
}

function Show( plane, field, tile )
{
   const t = tile || TILE;
   return C.MLRContrastPlane( plane, C.MLRContrastLevels( field, t, false )[0], field, t, 50 );
}

function Mean( d, x, y, r )
{
   let s = 0;
   let n = 0;
   for ( let j = y - r; j <= y + r; ++j )
      for ( let i = x - r; i <= x + r; ++i )
      {
         s += d[j*W + i];
         ++n;
      }
   return s/n;
}

Test( "MLRContrast: the slider, the grain, and the smoothing's width", () =>
{
   assert.equal( C.MLRContrastGain( 0 ), 8 );
   assert.equal( C.MLRContrastGain( 50 ), 2 );
   assert.equal( C.MLRContrastGain( 100 ), 0.5 );
   const n4 = C.MLRContrastNoise( Scene().sky, W, H );
   assert.ok( Math.abs( n4/(NOISE/4) - 1 ) < 0.15, "4 px blocks of white grain: " + n4/(NOISE/4) );
   for ( const sigma of [ 1, 2, 3.5, 6 ] )
   {
      const v = C.MLRContrastRadii( sigma, 1 ).reduce( ( s, r ) => s + r*(r + 1)/3, 0 );
      assert.ok( Math.abs( Math.sqrt( v ) - sigma ) < 0.35, "a smoothing by " + sigma + " px: " + Math.sqrt( v ) );
   }
   // the samples' own size counts: nothing left to smooth on a coarse grid
   assert.equal( C.MLRContrastRadii( 3, 16 ).join(), "0,0,0" );
} );

Test( "MLRContrast: the background follows the glow and the gradient, not the reflection; what is left is lighter, what is taken in excess darker", () =>
{
   const S = Scene();
   const field = Field( S.sky, S.disc );
   const after = Show( S.sky, field );
   for ( const [ x, y ] of [ [ 60, 60 ], [ 560, 420 ], [ STAR.x + 90, STAR.y ], [ DISC.x, DISC.y ] ] )
      assert.ok( Math.abs( Mean( after, x, y, 12 ) - 0.5 ) < 0.08, "the sky at " + [ x, y ] + " is mid-grey: " + Mean( after, x, y, 12 ) );
   const before = Mean( Show( S.before, field ), DISC.x, DISC.y, 20 );
   const twice = Mean( Show( S.sky.map( ( v, q ) => v - S.disc[q] ), field ), DISC.x, DISC.y, 20 );
   assert.ok( before > 0.65, "the reflection is lighter: " + before );
   assert.ok( twice < 0.35, "taken twice it is darker: " + twice );
   // half of it left in the correction the background is made from: it is
   // not mistaken for background
   const half = S.sky.map( ( v, q ) => v + S.disc[q]/2 );
   const left = Mean( Show( half, Field( half, S.disc.map( v => v/2 ) ) ), DISC.x, DISC.y, 20 );
   assert.ok( left > 0.5 + 0.35*(before - 0.5), "half of a reflection left still shows: " + left );
} );

Test( "MLRContrast (D320): the glow of a star is mid-grey close to it, also where a star removal tool left a dip; a reflection's edge over it stays plain", () =>
{
   const S = Scene();
   const none = new Float32Array( W*H );
   const ring = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - STAR.x, y - STAR.y );
         // a glow, wide and bright, with a dip in its middle; and a donut's hole, beside the star
         ring[y*W + x] = S.sky[y*W + x] - 3e-3/(1 + Math.pow( r/12, 2 )) + 3e-4*Math.exp( -r/20 ) - 1.2e-4*Math.exp( -r*r/200 );
      }
   const field = Field( ring, none );
   assert.equal( field.channels[0].glows.length, 1, "the glow was measured" );
   const d = Show( ring, field );
   for ( const [ x, y ] of [ [ 12, 0 ], [ 0, 22 ], [ -30, 10 ], [ 25, -25 ], [ -8, -8 ] ] )
      assert.ok( Math.abs( Mean( d, STAR.x + x, STAR.y + y, 3 ) - 0.5 ) < 0.12, "mid-grey at " + [ x, y ] + ": " + Mean( d, STAR.x + x, STAR.y + y, 3 ) );
   const left = ring.map( ( v, q ) => v + ((Math.hypot( q % W - STAR.x + 12, Math.floor( q/W ) - STAR.y ) < 24) ? -3e-6 : 0) );
   const e = Show( left, Field( left, none ) );
   const all = Show( left, field );
   // above, below and left of the hole's middle
   const Step = p => [ [ 0, 1 ], [ 0, -1 ], [ -1, 0 ] ].reduce( ( s, [ x, y ] ) => s +
      (Mean( p, STAR.x - 12 + 30*x, STAR.y + 30*y, 2 ) - Mean( p, STAR.x - 12 + 18*x, STAR.y + 18*y, 2 ))/3, 0 );
   const kept = (Step( e ) - Step( d ))/(Step( all ) - Step( d ));
   assert.ok( kept > 0.6, "a hole left dark shows: " + kept + " of the step" );
} );

Test( "MLRContrast (D305): a change shows only where it is, and a tile shows the same wherever it is cut, to the last digit", () =>
{
   const S = Scene();
   const field = Field( S.sky, S.disc );
   const margin = C.MLRContrastMargin( field, 1 );
   assert.ok( margin >= 1, "the scene is smoothed" );
   const a = Show( S.sky, field );
   const changed = S.sky.slice();
   for ( let y = 300; y < 340; ++y )
      for ( let x = 300; x < 360; ++x )
         changed[y*W + x] += 1e-3;
   const b = Show( changed, field );
   let moved = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         if ( a[y*W + x] !== b[y*W + x] )
         {
            ++moved;
            if ( x < 300 - margin || x >= 360 + margin || y < 300 - margin || y >= 340 + margin )
               throw new assert.AssertionError( { message: "the picture changed at " + [ x, y ] } );
         }
   assert.ok( moved >= 60*40, "and it changed where the image did: " + moved );
   const t = { x0: 237, y0: 151, width: 200, height: 120, scale: 1 };
   const cut = new Float32Array( t.width*t.height );
   for ( let j = 0; j < t.height; ++j )
      cut.set( S.sky.subarray( (t.y0 + j)*W + t.x0, (t.y0 + j)*W + t.x0 + t.width ), j*t.width );
   const d = Show( cut, field, t );
   for ( let j = margin; j < t.height - margin; ++j )
      for ( let i = margin; i < t.width - margin; ++i )
         if ( d[j*t.width + i] !== a[(t.y0 + j)*W + t.x0 + i] )
            throw new assert.AssertionError( { message: "the tile differs at " + [ i, j ] } );
} );

Test( "MLRContrast: a border of zeros, an image without a pattern and one without grain give a picture", () =>
{
   const S = Scene();
   const black = S.sky.slice();
   for ( let y = 0; y < H; ++y )
      black.fill( 0, y*W, y*W + 50 );
   const none = new Float32Array( W*H );
   for ( const [ what, plane ] of [ [ "border", black ], [ "flat", new Float32Array( W*H ).fill( 0.01 ) ], [ "empty", none ] ] )
   {
      const field = C.MLRContrastField( [ plane ], [ none ], { width: W, height: H, scale: 1, radius: RADIUS, centres: [],
                                                                noise: [ C.MLRContrastNoise( plane, W, H ) ] } );
      const d = Show( plane, field );
      assert.ok( d.every( v => v >= 0 && v <= 1 ), what + ": every value is a brightness" );
      if ( what === "border" )
         assert.ok( Math.abs( Mean( d, 400, 60, 12 ) - 0.5 ) < 0.08, "the sky beside a border is mid-grey: " + Mean( d, 400, 60, 12 ) );
   }
} );

// ----------------------------------------------------------------------------
// EOF MLRContrast.test.js - Released 2026-12-08
// ----------------------------------------------------------------------------
