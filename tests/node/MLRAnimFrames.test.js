// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// MLRAnimFrames.test.js - Released 2026-12-29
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
 * Tests of MLR Compare's frames (design section 15; MLRAnimFrames.js): the
 * canvas of images that differ in size, the region, the size of the output,
 * the reduction by areas, linear or not, and how each frame is brightened.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRAnimFrames.js" ) ).context;
const Plain = x => JSON.parse( JSON.stringify( x ) );

function Stats( med, sigma, nc )
{
   const c = [];
   for ( let k = 0; k < (nc || 1); ++k )
      c.push( { med, sigma, count: 1000 } );
   return { channels: c, median: med };
}

/*
 * An image reduced whole, its rows given in portions of so many.
 */
function Reduce( image, w, h, canvas, region, out, rows )
{
   const size = { width: w, height: h };
   const r = new F.MLRAnimReducer( size, F.MLRAnimPlace( canvas, size ), region, out );
   for ( let y = r.y0; y < r.y1; y += rows )
   {
      const n = Math.min( rows, r.y1 - y );
      const a = new Float32Array( n*(r.x1 - r.x0) );
      for ( let j = 0, q = 0; j < n; ++j )
         for ( let x = r.x0; x < r.x1; ++x, ++q )
            a[q] = image[(y + j)*w + x];
      r.addRows( a, y, n );
   }
   return r.result();
}

Test( "Compare: the canvas takes the largest width and the largest height; a smaller image lies in its middle", () =>
{
   const canvas = F.MLRAnimCanvas( [ { width: 100, height: 40 }, { width: 60, height: 80 }, { width: 61, height: 41 } ] );
   assert.deepEqual( Plain( canvas ), { width: 100, height: 80 } );
   assert.deepEqual( Plain( F.MLRAnimPlace( canvas, { width: 60, height: 80 } ) ), { x: 20, y: 0 } );
   assert.deepEqual( Plain( F.MLRAnimPlace( canvas, { width: 61, height: 41 } ) ), { x: 19, y: 19 } );
} );

Test( "Compare: a region is kept inside the canvas; none, or a click, is the whole", () =>
{
   const canvas = { width: 100, height: 80 };
   const whole = { x: 0, y: 0, width: 100, height: 80 };
   assert.deepEqual( Plain( F.MLRAnimRegion( canvas, null ) ), whole );
   assert.deepEqual( Plain( F.MLRAnimRegion( canvas, { x: 10, y: 10, width: 3, height: 50 } ) ), whole );
   assert.deepEqual( Plain( F.MLRAnimRegion( canvas, { x: -5.2, y: 30.4, width: 45.2, height: 100 } ) ), { x: 0, y: 30, width: 40, height: 50 } );
} );

Test( "Compare: the output is reduced to its longest side and never enlarged", () =>
{
   assert.deepEqual( Plain( F.MLRAnimOutputSize( { width: 9576, height: 6388 }, 1200 ) ), { width: 1200, height: 801 } );
   assert.deepEqual( Plain( F.MLRAnimOutputSize( { width: 300, height: 700 }, 1200 ) ), { width: 300, height: 700 } );
   assert.deepEqual( Plain( F.MLRAnimOutputSize( { width: 5000, height: 2 }, 100 ) ), { width: 100, height: 1 } );
} );

Test( "Compare: the reduction gives the means over the areas, in any portions of rows, and keeps the light", () =>
{
   const w = 23;
   const h = 17;
   const image = new Float32Array( w*h ).map( ( v, q ) => ((q*7919) % 101)/101 );
   const whole = { x: 0, y: 0, width: w, height: h };
   const same = Reduce( image, w, h, { width: w, height: h }, whole, { width: w, height: h }, 5 );
   assert.ok( same.every( ( v, q ) => Math.abs( v - image[q] ) < 1e-6 ), "at its own size: the image itself" );
   const out = { width: 9, height: 7 };
   const a = Reduce( image, w, h, { width: w, height: h }, whole, out, 1 );
   const b = Reduce( image, w, h, { width: w, height: h }, whole, out, 100 );
   assert.ok( a.every( ( v, q ) => Math.abs( v - b[q] ) < 1e-6 ), "the portions make no difference" );
   const mean = c => c.reduce( ( s, v ) => s + v, 0 )/c.length;
   Near( mean( a ), mean( image ), 1e-6 );
   const flat = Reduce( new Float32Array( w*h ).fill( 0.3 ), w, h, { width: w, height: h }, whole, out, 4 );
   assert.ok( flat.every( v => Math.abs( v - 0.3 ) < 1e-6 ), "an even image stays even" );
   // by hand: 4 pixels in a row to 3
   const four = Reduce( Float32Array.from( [ 1, 2, 3, 4 ] ), 4, 1, { width: 4, height: 1 }, { x: 0, y: 0, width: 4, height: 1 }, { width: 3, height: 1 }, 1 );
   [ (1 + 2/3)/(4/3), (4/3 + 2)/(4/3), (1 + 4)/(4/3) ].forEach( ( v, k ) => Near( four[k], v, 1e-6 ) );
} );

Test( "Compare: around a smaller image is black, and a region cuts the same place out of every image", () =>
{
   const canvas = { width: 8, height: 6 };
   const small = new Float32Array( 4*2 ).fill( 1 );
   const out = Reduce( small, 4, 2, canvas, { x: 0, y: 0, width: 8, height: 6 }, { width: 8, height: 6 }, 2 );
   for ( let y = 0; y < 6; ++y )
      for ( let x = 0; x < 8; ++x )
         assert.equal( out[8*y + x], (x >= 2 && x < 6 && y >= 2 && y < 4) ? 1 : 0, x + ", " + y );
   const large = new Float32Array( 48 ).map( ( v, q ) => q );
   const part = Reduce( large, 8, 6, canvas, { x: 3, y: 2, width: 4, height: 3 }, { width: 4, height: 3 }, 2 );
   assert.deepEqual( Array.from( part ), [ 19, 20, 21, 22, 27, 28, 29, 30, 35, 36, 37, 38 ] );
   const partSmall = Reduce( small, 4, 2, canvas, { x: 5, y: 3, width: 3, height: 3 }, { width: 3, height: 3 }, 2 );
   assert.deepEqual( Array.from( partSmall ), [ 1, 0, 0, 0, 0, 0, 0, 0, 0 ] );
   // a region beside the small image altogether
   const none = Reduce( small, 4, 2, canvas, { x: 0, y: 0, width: 2, height: 2 }, { width: 2, height: 2 }, 2 );
   assert.ok( none.every( v => v === 0 ) );
} );

Test( "Compare: samples that are no numbers count as nothing", () =>
{
   const out = Reduce( Float32Array.from( [ NaN, 1, Infinity, 1 ] ), 4, 1, { width: 4, height: 1 }, { x: 0, y: 0, width: 4, height: 1 }, { width: 2, height: 1 }, 1 );
   assert.deepEqual( Array.from( out ), [ 0.5, 0.5 ] );
} );

Test( "Compare: linear or not, by the background and by the history", () =>
{
   assert.equal( F.MLRAnimIsLinear( Stats( 0.01, 0.001 ), [ "ImageIntegration", "BlurXTerminator" ] ), true );
   assert.equal( F.MLRAnimIsLinear( Stats( 0.21, 0.01 ), [] ), false );
   assert.equal( F.MLRAnimIsLinear( Stats( 0.05, 0.001 ), [ "HistogramTransformation" ] ), false );
   // so dark an image would be black: linear, whatever was done to it (D427)
   assert.equal( F.MLRAnimIsLinear( Stats( 0.0005, 0.00001 ), [ "HistogramTransformation" ] ), true );
   const s = F.MLRAnimStatistics( [ Float32Array.from( [ 0, 0.2, 0.3, 0.4, 1 ] ) ] );
   Near( s.median, 0.3, 1e-6 );
   assert.equal( s.channels[0].count, 3 );
} );

const BASIC = F.MLR_ANIM_BASIC;
const BOOSTED = F.MLR_ANIM_STRETCHES[2].amount;

Test( "Compare: basic is PixInsight's screen stretch, boosted is brighter, and a stretched image stays as it is", () =>
{
   const frame = ( linear, stretch ) => ( { stretch, linear, stats: Stats( 0.01, 0.0005 ), correction: false, light: null } );
   const show = ( s, v ) => F.MLRDisplayMapValue( v, 0, s.mapping[0] );
   const o = { stretch: BASIC, linked: false, alike: false };
   const [ basic, done, asked ] = F.MLRAnimStretches( [ frame( true, null ), frame( false, null ), frame( false, BOOSTED ) ], o );
   Near( show( basic, 0.01 ), 0.25, 0.005 );
   assert.equal( done.amount, 0 );
   Near( show( done, 0.4 ), 0.4, 1e-9 );
   Near( show( asked, 0.01 ), 0.75, 0.005 );
   assert.equal( F.MLRAnimStretches( [ frame( true, null ) ], { stretch: 0, linked: false, alike: true } )[0].amount, 0 );
   // an image of few levels can have a noise of 0: as in PixInsight, black stays at 0 then (D427)
   for ( const alike of [ false, true ] )
   {
      const even = F.MLRAnimStretches( [ { stretch: null, linear: true, stats: Stats( 0.01, 0 ), correction: false, light: null } ], { stretch: BASIC, linked: false, alike } )[0];
      assert.equal( even.amount, BASIC );
      Near( show( even, 0.01 ), 0.25, 0.005 );
      Near( show( even, 0.005 ), 0.144, 0.01 );
   }
   // an image without any light stays as it is, and so does an empty channel beside others
   assert.equal( F.MLRAnimStretches( [ { stretch: null, linear: true, stats: Stats( 0, 0 ), correction: false, light: null } ], o )[0].amount, 0 );
   const one = F.MLRAnimStretches( [ { stretch: null, linear: true, stats: { channels: [ { med: 0.01, sigma: 0.0005 }, { med: 0, sigma: 0 }, { med: 0, sigma: 0 } ], median: 0.0033 }, correction: false, light: null } ], o )[0];
   Near( show( one, 0.01 ), 0.25, 0.005 );
   assert.deepEqual( Plain( one.mapping.slice( 1 ).map( m => [ m.c0, m.m ] ) ), [ [ 0, 0.5 ], [ 0, 0.5 ] ] );
} );

Test( "Compare (D423): every amount from none to the strongest: the presets are the main window's, between them nothing jumps, and more is never darker where light is", () =>
{
   const D = F.MLR_DISPLAY_PRESETS;
   assert.deepEqual( Plain( F.MLR_ANIM_STRETCHES.map( s => [ s.text, s.amount ] ) ), [ [ "None", 0 ], [ "Basic STF", D[1].slider ], [ "Boosted STF", D[2].slider ] ] );
   assert.deepEqual( [ BASIC, BOOSTED ], [ 25, 50 ] );
   const stats = Stats( 0.01, 0.0005 );
   const At = ( amount, v ) =>
   {
      const s = F.MLRAnimStretches( [ { stretch: null, linear: true, stats, correction: false, light: null } ], { stretch: amount, linked: false, alike: true } )[0];
      assert.equal( s.amount, amount );
      return F.MLRDisplayMapValue( v, 0, s.mapping[0] );
   };
   for ( const [ p, amount ] of [ [ D[1], 25 ], [ D[2], 50 ] ] )
   {
      const m = F.MLRDisplaySTF( 0.01, 0.0005, p.c, p.B );
      for ( const v of [ 0.009, 0.01, 0.011, 0.2 ] )
         Near( At( amount, v ), F.MLRDisplayMapValue( v, 0, { c0: m.c0, m: m.m, w: 0, sBar: 0 } ), 1e-6 );
   }
   // the sky, and a reflection on it
   let last = [ At( 0, 0.01 ), At( 0, 0.0115 ) ];
   Near( last[0], 0.01, 1e-9 );
   for ( let a = 1; a <= 100; ++a )
   {
      const now = [ At( a, 0.01 ), At( a, 0.0115 ) ];
      assert.ok( now[1] >= last[1] - 1e-9 && now[1] - last[1] < 0.04 && (a > 50 || now[0] > last[0] + 0.005) && Math.abs( now[0] - last[0] ) < 0.025, a + ": " + now + " after " + last );
      if ( a < 25 )
         Near( now[0], 0.01 + a/25*0.24, 0.005 );
      last = now;
   }
   // beyond Boosted the difference between the two grows still
   assert.ok( At( 100, 0.0115 ) - At( 100, 0.0100 ) > At( 50, 0.0115 ) - At( 50, 0.0100 ) + 0.02 );
   // the three colours of an image together: they keep their balance below Basic too
   const three = { channels: [ { med: 0.02, sigma: 0.001 }, { med: 0.01, sigma: 0.001 }, { med: 0.01, sigma: 0.001 } ], median: 0.0133 };
   const Three = ( linked, amount ) => F.MLRAnimStretches( [ { stretch: null, linear: true, stats: three, correction: false, light: null } ], { stretch: amount, linked, alike: true } )[0].mapping.
      map( ( m, c ) => F.MLRDisplayMapValue( three.channels[c].med, 0, m ) );
   Near( Three( false, 12 )[0], Three( false, 12 )[1], 0.01 );
   assert.ok( Three( true, 12 )[0] > Three( true, 12 )[1] + 0.05 );
   // a correction: at least basic when all images are left as they are, and the same without a jump
   const light = { white: 0.2, typical: 0.01, sign: 1 };
   const Light = ( own, all ) => F.MLRDisplayMapValue( 0.01, 0, F.MLRAnimStretches( [ { stretch: own, linear: true, stats, correction: true, light } ], { stretch: all, linked: false, alike: true } )[0].mapping[0] );
   assert.deepEqual( [ Light( null, 0 ), Light( null, 10 ), Light( null, 25 ) ].map( v => v.toFixed( 4 ) ), [ "0.3500", "0.3500", "0.3500" ] );
   assert.deepEqual( [ Light( null, 40 ), Light( 100, 0 ), Light( 0, 50 ), Light( 10, 50 ) ].map( v => v.toFixed( 4 ) ), [ "0.5300", "0.8000", "0.0100", "0.1400" ] );
   assert.deepEqual( [ 0, 25, 50, 37, 100 ].map( F.MLRAnimAmountText ), [ "None", "Basic STF", "Boosted STF", "STF 37", "STF 100" ] );
   assert.deepEqual( [ 12.4, -3, 500, "x", undefined ].map( F.MLRAnimAmount ), [ 12, 0, 100, 25, 25 ] );
} );

Test( "Compare: images with the same background share one stretch, so what was corrected shows", () =>
{
   const f = ( med, sigma, nc ) => ( { stretch: null, linear: true, stats: Stats( med, sigma, nc ), correction: false, light: null } );
   const frames = [ f( 0.0100, 0.0005 ), f( 0.0099, 0.0005 ), f( 0.0300, 0.0005 ), f( 0.0100, 0.0005, 3 ), f( 0.0100, 0.0500 ) ];
   const o = { stretch: BASIC, linked: false, alike: true };
   const alike = F.MLRAnimStretches( frames, o );
   assert.deepEqual( Plain( alike.map( s => s.as ) ), [ 0, 0, 2, 3, 4 ] );
   assert.equal( alike[1].mapping, alike[0].mapping );
   assert.deepEqual( Plain( F.MLRAnimStretches( frames, Object.assign( {}, o, { alike: false } ) ).map( s => s.as ) ), [ 0, 1, 2, 3, 4 ] );
   // a frame shown twice changes nothing
   const twice = F.MLRAnimStretches( [ frames[0], frames[1], frames[1] ], o );
   assert.deepEqual( Plain( twice[0].mapping ), Plain( F.MLRAnimStretches( [ frames[0], frames[1] ], o )[0].mapping ) );
} );

Test( "Compare (D427): a map of rejected pixels, or another filter's master, does not share its stretch with a master; before and after do, also when the noise was smoothed", () =>
{
   let seed = 11;
   const Noise = () => (seed = (seed*48271) % 2147483647)/2147483647 - 0.5;
   const Make = ( med, sigma ) => new Float32Array( 60000 ).map( () => Math.max( 1e-7, med + 2*sigma*(Noise() + Noise() + Noise()) ) );
   const As = ( ...all ) => Plain( F.MLRAnimStretches( all.map( a => ( { stretch: null, linear: true, stats: F.MLRAnimStatistics( [ a ] ), correction: false, light: null } ) ),
                                                       { stretch: BASIC, linked: false, alike: true } ).map( s => s.as ) );
   // the numbers of a real narrowband master and its map
   const master = Make( 4.93e-4, 1.15e-5 );
   assert.deepEqual( As( master, Make( 1.1e-2, 8.3e-3 ), Make( 2.2e-2, 1.66e-2 ) ), [ 0, 1, 2 ] );
   // two filters of a nebula: the wide spread of the one is the nebula's light
   assert.deepEqual( As( Make( 2e-3, 1e-3 ), Make( 5e-4, 1.5e-4 ) ), [ 0, 1 ] );
   assert.deepEqual( As( master, master.map( ( v, q ) => (q % 200 < 80) ? v - 2e-5 : v ), master.map( ( v, q ) => (q < 2) ? v : (v + master[q - 1] + master[q - 2])/3 ) ), [ 0, 0, 0 ] );
} );

Test( "Compare (D427, D429): the stretch on PixInsight's screen, exactly as it is there, each channel with its own white", () =>
{
   const none = [ 0.5, 0, 1, 0, 1 ];
   assert.equal( F.MLRAnimScreen( [ none, none, none, none ], 1 ), null );
   assert.equal( F.MLRAnimScreen( [ [ 0.1, 0.5, 0.5, 0, 1 ], none, none, none ], 1 ), null );
   const rows = [ [ 0.1, 0.002, 0.5, 0, 1 ], [ 0.2, 0.004, 1, 0, 1 ], [ 0.5, 0, 0.25, 0, 1 ] ];
   const mapping = F.MLRAnimScreen( rows.concat( [ none ] ), 3 );
   const out = new Uint32Array( 2 );
   const x = [ 0.05, 0.3 ];
   F.MLRAnimPixels( rows.map( () => Float32Array.from( x ) ), { mapping, white: 1 }, 2, 1, out );
   x.forEach( ( v, q ) => rows.forEach( ( r, c ) =>
   {
      const want = Math.round( 255*F.MLRDisplayMTF( r[0], Math.max( 0, Math.min( 1, (v - r[1])/(r[2] - r[1]) ) ) ) );
      assert.ok( Math.abs( ((out[q] >> (16 - 8*c)) & 255) - want ) <= 1, "channel " + c + " at " + v + ": " + ((out[q] >> (16 - 8*c)) & 255) + " for " + want );
   } ) );
} );

Test( "Compare (D429): PI Stretch gives every image its own of PixInsight's screen; images alike the first one's; without one, and for a correction, the basic one", () =>
{
   const PI = F.MLR_ANIM_PI;
   const Screen = m => F.MLRAnimScreen( [ [ m, 0.001, 1, 0, 1 ] ], 1 );
   const f = ( med, screen, more ) => Object.assign( { stretch: null, linear: true, stats: Stats( med, 0.0005 ), screen, correction: false, light: null }, more );
   const Of = ( frames, o ) => F.MLRAnimStretches( frames, Object.assign( { stretch: PI, linked: false, alike: true }, o ) );
   const Tell = all => Plain( all.map( s => [ s.amount, s.as, s.missing ] ) );
   const [ a, b ] = [ Screen( 0.01 ), Screen( 0.02 ) ];
   // two pictures, each its own; the third is alike to the first; the fourth has none
   const four = [ f( 0.01, a ), f( 0.05, b ), f( 0.01, b ), f( 0.09, null ) ];
   let s = Of( four );
   assert.deepEqual( Tell( s ), [ [ PI, 0, false ], [ PI, 1, false ], [ PI, 0, false ], [ BASIC, 3, true ] ] );
   assert.ok( s[0].mapping === a && s[1].mapping === b && s[2].mapping === a );
   assert.ok( Of( four, { alike: false } )[2].mapping === b );
   // the one that has it need not be the first
   assert.deepEqual( Tell( Of( [ f( 0.01, null ), f( 0.01, b ) ] ) ), [ [ PI, 1, false ], [ PI, 1, false ] ] );
   // without one: exactly the script's own basic one, never a mixture
   assert.deepEqual( Plain( s[3].mapping ), Plain( Of( [ f( 0.09, null ) ], { stretch: BASIC } )[0].mapping ) );
   // a stretched image: as on the screen too, and without a stretch there as it is
   assert.deepEqual( Tell( Of( [ f( 0.3, a, { linear: false } ), f( 0.4, null, { linear: false } ) ] ) ), [ [ PI, 0, false ], [ 0, 1, false ] ] );
   // a correction is on no screen
   const light = { white: 0.1, typical: 0.001, sign: 1 };
   s = Of( [ f( 0.01, a, { correction: true, light } ), f( 0.01, a, { correction: true, light, stretch: PI } ) ] );
   assert.deepEqual( Tell( s ), [ [ BASIC, 0, false ], [ BASIC, 1, false ] ] );
   // for one frame alone; the others keep the script's
   assert.deepEqual( Tell( Of( [ f( 0.01, a ), f( 0.01, b, { stretch: PI } ), f( 0.05, b, { stretch: BOOSTED } ) ], { stretch: BASIC } ) ), [ [ BASIC, 0, false ], [ PI, 1, false ], [ BOOSTED, 2, false ] ] );
   assert.deepEqual( [ F.MLRAnimAmount( PI ), F.MLRAnimAmountText( PI ), F.MLRAnimAmount( "x" ) ], [ PI, "PI Stretch", BASIC ] );
} );

Test( "Compare: reflections over nearly half of an image do not part before and after: one stretch, the same sky equally bright, nothing cut off", () =>
{
   let seed = 7;
   const Noise = () => (seed = (seed*48271) % 2147483647)/2147483647 - 0.5;
   const after = new Float32Array( 60000 ).map( () => 0.0012 + 5e-5*(Noise() + Noise() + Noise()) );
   const before = after.map( ( v, q ) => (q % 100 < 45) ? v + 2.4e-4 : v );
   const frames = [ before, after ].map( a => ( { stretch: null, linear: true, stats: F.MLRAnimStatistics( [ a ] ), correction: false, light: null } ) );
   for ( const stretch of [ BASIC, BOOSTED ] )
      for ( const order of [ frames, frames.slice().reverse() ] )
      {
         const [ a, b ] = F.MLRAnimStretches( order, { stretch, linked: false, alike: true } );
         assert.ok( b.as === 0 && a.mapping === b.mapping, "at " + stretch );
         const show = v => F.MLRDisplayMapValue( v, 0, a.mapping[0] );
         assert.ok( show( 0.0012 ) > 0.1 && show( 0.0012 + 2.4e-4 ) > show( 0.0012 ) + 0.1 && show( 0.0012 + 2.4e-4 ) < 0.97, stretch + " " + show( 0.0012 ) + " " + show( 0.00144 ) );
         assert.ok( show( 0.0012 - 4e-5 ) > 0, "the shadows" );
      }
} );

Test( "Compare: linked, the three colours keep their balance; not linked, the background turns grey", () =>
{
   const stats = { channels: [ { med: 0.02, sigma: 0.001 }, { med: 0.01, sigma: 0.001 }, { med: 0.01, sigma: 0.001 } ], median: 0.0133 };
   const frame = [ { stretch: null, linear: true, stats, correction: false, light: null } ];
   const value = linked => F.MLRAnimStretches( frame, { stretch: BASIC, linked, alike: false } )[0].mapping.map( ( m, c ) => F.MLRDisplayMapValue( stats.channels[c].med, 0, m ) );
   const each = value( false );
   Near( each[0], each[1], 0.005 );
   const one = value( true );
   assert.ok( one[0] > one[1] + 0.1 );
} );

Test( "Compare: a correction is shown up to its brightest light, its typical light well visible, also when the images came the other way round", () =>
{
   // a ghost a hundred times brighter than the reflections, on nothing
   const d = new Float32Array( 10000 );
   d.fill( 0.2, 0, 50 );
   d.fill( 0.002, 50, 3000 );
   const plus = F.MLRAnimLight( [ d ] );
   assert.equal( plus.sign, 1 );
   Near( plus.white, 0.2, 1e-7 );
   Near( plus.typical, 0.01, 1e-7 );
   const minus = F.MLRAnimLight( [ d.map( v => -v ) ] );
   assert.equal( minus.sign, -1 );
   Near( minus.white, 0.2, 1e-7 );
   Near( minus.typical, 0.01, 1e-7 );
   const f = ( stretch, light, correction ) => ( { stretch, linear: true, stats: Stats( 0.01, 0.001 ), correction: correction !== false, light } );
   const show = ( frame, stretch, v ) =>
   {
      const s = F.MLRAnimStretches( [ frame ], { stretch, linked: false, alike: true } )[0];
      return F.MLRDisplayMapValue( v/s.white, 0, s.mapping[0] );
   };
   Near( show( f( null, plus ), BASIC, 0.002 ), 0.35, 1e-6 );
   Near( show( f( null, plus ), 0, 0.002 ), 0.35, 1e-6 );
   Near( show( f( null, plus ), BOOSTED, 0.002 ), 0.65, 1e-6 );
   Near( show( f( 0, plus ), BASIC, 0.002 ), 0.01, 1e-6 );
   for ( const s of [ 0, BASIC, BOOSTED ] )
   {
      Near( show( f( s, plus ), BASIC, 0.2 ), 1, 1e-6 );
      assert.equal( show( f( s, plus ), BASIC, 0 ), 0 );
   }
   Near( show( f( null, { white: 0.2, typical: 0.6, sign: 1 } ), BASIC, 0.12 ), 0.6, 1e-6 );
   assert.equal( show( f( null, F.MLRAnimLight( [ new Float32Array( 10 ) ] ) ), BOOSTED, 1e-6 ), 1e-6, "nothing removed: black, not noise" );
} );

Test( "Compare: a mask of what was removed, black for a good part, is shown as a correction is; a sky with a border is not", () =>
{
   const mask = new Float32Array( 1000 );
   mask.fill( 0.001, 0, 400 );
   const stats = F.MLRAnimStatistics( [ mask ] );
   Near( stats.light.white, 0.001, 1e-9 );
   assert.equal( F.MLRAnimIsLinear( stats, [] ), true );
   const frame = stretch => [ { stretch, linear: true, stats, correction: false, light: stats.light } ];
   const o = { stretch: BASIC, linked: false, alike: true };
   Near( F.MLRAnimStretches( frame( null ), o )[0].white, 0.001, 1e-9 );
   assert.equal( F.MLRAnimStretches( frame( 0 ), o )[0].white, 1, "None leaves an image as it is" );
   assert.equal( F.MLRAnimStatistics( [ mask.map( ( v, q ) => (q < 200) ? 0 : 0.001 ) ] ).light, null );
} );

Test( "Compare: pixels of grey and of colour frames, and what is outside an image is black under any stretch", () =>
{
   const s = F.MLRAnimStretches( [ { stretch: null, linear: true, stats: Stats( 0.01, 0.0005 ), correction: false, light: null } ], { stretch: BOOSTED, linked: false, alike: false } )[0];
   const out = new Uint32Array( 3 );
   F.MLRAnimPixels( [ Float32Array.from( [ 0, 0.01, 1 ] ) ], s, 3, 1, out );
   assert.deepEqual( Array.from( out ), [ 0xff000000, 0xffc0c0c0, 0xffffffff ] );
   const none = { mapping: F.MLRAnimIdentity( 3 ), white: 1 };
   F.MLRAnimPixels( [ Float32Array.from( [ 1 ] ), Float32Array.from( [ 0.2 ] ), Float32Array.from( [ 0 ] ) ], none, 1, 1, out );
   assert.equal( out[0], 0xffff3300 );
} );

Test( "Compare: images are added in the order they were picked", () =>
{
   assert.deepEqual( Plain( F.MLRAnimPicked( [], [ 2 ] ) ), [ 2 ] );
   assert.deepEqual( Plain( F.MLRAnimPicked( [ 2 ], [ 0, 2 ] ) ), [ 2, 0 ] );
   assert.deepEqual( Plain( F.MLRAnimPicked( [ 2, 0 ], [ 0, 1, 2, 3 ] ) ), [ 2, 0, 1, 3 ] );
   assert.deepEqual( Plain( F.MLRAnimPicked( [ 2, 0, 1 ], [ 1, 2 ] ) ), [ 2, 1 ] );
} );

Test( "Compare: frames move, are doubled and removed, one or several at once", () =>
{
   const list = "abcde".split( "" ).map( c => ( { source: [ c ], seconds: null, stretch: null, caption: c } ) );
   const Text = r => r.frames.map( f => f.source[0] ).join( "" ) + " " + r.selected.join( "," );
   assert.equal( Text( F.MLRAnimMove( list, [ 2 ], -1 ) ), "acbde 1" );
   assert.equal( Text( F.MLRAnimMove( list, [ 2 ], 1 ) ), "abdce 3" );
   assert.equal( Text( F.MLRAnimMove( list, [ 0, 1 ], -1 ) ), "abcde 0,1" );
   assert.equal( Text( F.MLRAnimMove( list, [ 1, 2 ], 1 ) ), "adbce 2,3" );
   assert.equal( Text( F.MLRAnimMove( list, [ 0, 2, 4 ], 1 ) ), "badce 1,3,4" );
   assert.equal( Text( F.MLRAnimDuplicate( list, [ 1, 0 ] ) ), "ababcde 2,3" );
   assert.equal( Text( F.MLRAnimDuplicate( list, [ 0, 4 ] ) ), "abcdeae 5,6" );
   const twice = F.MLRAnimDuplicate( list, [ 0 ] ).frames;
   twice[1].caption = "other";
   assert.equal( list[0].caption, "a", "a copy is a frame of its own" );
   assert.equal( Text( F.MLRAnimRemove( list, [ 1, 3 ] ) ), "ace 1" );
   assert.equal( Text( F.MLRAnimRemove( list, [ 4 ] ) ), "abcd 3" );
   assert.equal( Text( F.MLRAnimRemove( list, [ 0, 1, 2, 3, 4 ] ) ), " " );
} );

Test( "Compare (D425): Starless puts ' starless' after a frame's name, once, and takes only its own away", () =>
{
   const Frame = ( caption, source ) => ( { source: source || [ "a" ], starless: false, named: false, caption } );
   const f = Frame( "M42" );
   const Set = ( q, on ) => { const r = F.MLRAnimSetStarless( q, on ); return [ r, q.starless, q.caption ].join(); };
   assert.equal( Set( f, true ), "true,true,M42 starless" );
   assert.equal( Set( f, true ), "false,true,M42 starless" );
   const copy = F.MLRAnimDuplicate( [ f ], [ 0 ] ).frames[1];
   assert.equal( Set( f, false ), "true,false,M42" );
   assert.equal( Set( f, false ), "false,false,M42" );
   assert.equal( Set( copy, false ), "true,false,M42" );
   // typed over meanwhile
   Set( f, true );
   f.caption = "Before starless";
   assert.equal( Set( f, false ), "true,false,Before" );
   Set( f, true );
   f.caption = "Without stars";
   assert.equal( Set( f, false ), "true,false,Without stars" );
   // a name that ends so by itself, none, a space at its end, a correction
   const own = Frame( "M42 Starless" );
   assert.equal( Set( own, true ), "true,true,M42 Starless" );
   assert.equal( Set( own, false ), "true,false,M42 Starless" );
   assert.equal( Set( Frame( "" ), true ), "true,true," );
   assert.equal( Set( Frame( "Before " ), true ), "true,true,Before starless" );
   assert.equal( Set( Frame( "Correction", [ "a", "b" ] ), true ), "false,false,Correction" );
} );

Test( "Compare: a file's name holds nothing a file system refuses", () =>
{
   assert.equal( F.MLRAnimFileName( "M42: a/b?.WEBP" ), "M42_ a_b_" );
   assert.equal( F.MLRAnimFileName( "x.gif" ), "x" );
   assert.equal( F.MLRAnimFileName( "x.webm" ), "x" );
   assert.equal( F.MLRAnimFileName( " \\ .. " ), "_" );
   assert.equal( F.MLRAnimFileName( "" ), "compare" );
} );

Test( "Compare (D421): a name's box at each of the six places, and inside the picture when it is too large", () =>
{
   const Box = ( place, w ) => { const b = F.MLRAnimNameBox( place, { width: 400, height: 300 }, w, 20, 8 ); return [ b.x0, b.y0, b.x1, b.y1 ].join(); };
   assert.deepEqual( Array.from( F.MLR_ANIM_PLACES, p => p.text ), [ "Top left", "Top centre", "Top right", "Bottom left", "Bottom centre", "Bottom right" ] );
   assert.deepEqual( Array.from( F.MLR_ANIM_PLACES, p => Box( p.key, 100 ) ),
                     [ "8,8,108,28", "150,8,250,28", "292,8,392,28", "8,272,108,292", "150,272,250,292", "292,272,392,292" ] );
   assert.equal( Box( "topRight", 500 ), "0,8,400,28" );
   assert.equal( Box( "gone", 100 ), "8,272,108,292" );
} );

Test( "Compare: times and sizes in words", () =>
{
   assert.equal( F.MLRAnimSeconds( 1.2345 ), 1.23 );
   assert.equal( F.MLRAnimSeconds( 0 ), 0.05 );
   assert.equal( F.MLRAnimSeconds( "x" ), 0.05 );
   assert.equal( F.MLRAnimSeconds( 1000 ), 60 );
   assert.equal( F.MLRAnimBytesText( 2345678 ), "2.3 MB" );
   assert.equal( F.MLRAnimBytesText( 45678 ), "46 KB" );
} );

// ----------------------------------------------------------------------------
// EOF MLRAnimFrames.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
