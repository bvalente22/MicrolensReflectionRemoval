// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSky.test.js - Released 2026-12-25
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
 * Tests of the nebula worked out from other filters (src/core/MLRSky.js;
 * design 7.47, D313): the smoothing, the nebula found although its mix of
 * lines changes over the frame, a reflection of the target that stays and
 * how much of another filter's comes in, empty borders, and what is taken
 * out of the whole image.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSky.js" ) ).context;

const W = 420;
const H = 280;
const R = 48;                 // cells: a reflection's radius
const LIGHT = 1.2e-5;         // and its brightness

function Uniform( seed )
{
   let s = seed;
   return () =>
   {
      s = (s*1103515245 + 12345)%2147483648;
      return s/2147483648;
   };
}

/*
 * A field of filaments: noise smoothed at several scales, the coarse ones
 * stronger, never below 0.
 */
function Filaments( seed, size )
{
   const random = Uniform( seed );
   const out = new Float64Array( W*H );
   for ( const width of [ 5, 11, 23, 47, 95 ] )
   {
      const a = Float64Array.from( { length: W*H }, () => random() - 0.5 );
      S.MLRSkyBox( a, W, H, width, true );
      let s = 0;
      for ( const v of a )
         s += v*v;
      const k = size*Math.pow( width/47, 0.9 )/Math.sqrt( s/a.length );
      for ( let q = 0; q < out.length; ++q )
         out[q] += k*a[q];
   }
   let low = Infinity;
   for ( const v of out )
      low = Math.min( low, v );
   return out.map( v => v - low );
}

function Donut( x, y, light )
{
   return ( i, j ) =>
   {
      const r = Math.hypot( i - x, j - y );
      const Edge = d => 1/(1 + Math.exp( d/1.2 ));
      return light*Edge( r - R )*(1 - Edge( r - 0.44*R ));
   };
}

const LINES = [ Filaments( 11, 8e-5 ), Filaments( 23, 6e-5 ), Filaments( 37, 5e-5 ) ];
const PLACES = [ [ 90, 80 ], [ 300, 190 ] ];

/*
 * An image: a mix of the lines that changes over the frame, sky, grain, and
 * reflections.
 */
function Image( mix, tilt, seed, places, light )
{
   const random = Uniform( seed );
   const out = new Float32Array( W*H );
   const discs = places.map( p => Donut( p[0], p[1], light ) );
   for ( let j = 0, q = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i, ++q )
      {
         let v = 2e-4;
         for ( let k = 0; k < 3; ++k )
            v += mix[k]*(1 + tilt[k]*(i/W - 0.5))*LINES[k][q];
         for ( const D of discs )
            v += D( i, j );
         out[q] = v + 1e-6*(random() + random() + random() - 1.5);
      }
   return out;
}

const OTHERS = [ Image( [ 1.0, 0.2, 0.1 ], [ 0, 0, 0 ], 101, [ [ 200, 90 ] ], LIGHT ), Image( [ 0.2, 0.9, 0.3 ], [ 0.2, 0, 0 ], 102, [], 0 ),
                 Image( [ 0.4, 0.3, 1.0 ], [ 0, 0.2, 0 ], 103, [], 0 ) ];
const TARGET = Image( [ 0.5, 0.7, 0.4 ], [ 0.4, -0.3, 0.2 ], 104, PLACES, LIGHT );
const EMPTY = Image( [ 0.5, 0.7, 0.4 ], [ 0.4, -0.3, 0.2 ], 104, [], 0 );

/*
 * The brightness of a reflection at (x, y) in a map: least squares beside a
 * constant, within 1.4 radii.
 */
function Light( map, x, y )
{
   const D = Donut( x, y, 1 );
   let n = 0, sd = 0, sm = 0, sdd = 0, sdm = 0;
   for ( let j = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i )
         if ( Math.hypot( i - x, j - y ) < 1.4*R )
         {
            const d = D( i, j );
            const m = map[j*W + i];
            ++n;
            sd += d;
            sm += m;
            sdd += d*d;
            sdm += d*m;
         }
   return (sdm - sd*sm/n)/(sdd - sd*sd/n);
}

const Less = ( a, b ) => a.map( ( v, q ) => v - b[q] );
let s_Sky = null;
const Sky = () =>
{
   if ( s_Sky === null )
      s_Sky = S.MLRSkyFromOthers( TARGET, OTHERS, W, H );
   return s_Sky;
};

/*
 * The scatter of Light() over places without a reflection.
 */
function Scatter( map )
{
   let s = 0;
   let n = 0;
   for ( let y = 60; y < H - 50; y += 40 )
      for ( let x = 60; x < W - 50; x += 40 )
         if ( PLACES.every( p => Math.hypot( p[0] - x, p[1] - y ) > 2.4*R ) )
         {
            s += Math.pow( Light( map, x, y ), 2 );
            ++n;
         }
   return Math.sqrt( s/n );
}

Test( "the smoothing: three box passes with the ends repeated, or with nothing outside", () =>
{
   const a = new Float64Array( 9*4 ).fill( 2 );
   assert.ok( Array.from( S.MLRSkyBox( Float64Array.from( a ), 9, 4, 5, true ) ).every( v => Math.abs( v - 2 ) < 1e-12 ), "a constant" );
   const b = S.MLRSkyBox( Float64Array.from( a ), 9, 4, 3, false );
   assert.ok( b[0] < 1 && b[1*9 + 4] < 2 && b[1*9 + 4] > b[0], "nothing outside" );
   const one = new Float64Array( 21*21 );
   one[10*21 + 10] = 1;
   const c = S.MLRSkyBox( one, 21, 21, 3, true );
   assert.ok( Math.abs( c[10*21 + 10] - Math.pow( 7/27, 2 ) ) < 1e-12 && Math.abs( c.reduce( ( s, v ) => s + v, 0 ) - 1 ) < 1e-12, "one cell" );
} );

Test( "the cells: about 1200 across, never finer than a pixel", () =>
{
   assert.equal( S.MLRSkyFactor( 4683 ), 4 );
   assert.equal( S.MLRSkyFactor( 9576 ), 8 );
   assert.equal( S.MLRSkyFactor( 300 ), 1 );
} );

Test( "D328: the running median: that of the sorted window, at the frame's edge too", () =>
{
   const w = 40;
   const h = 30;
   const random = Uniform( 9 );
   const a = Float32Array.from( { length: w*h }, () => random() );
   const m = S.MLRSkyMedian( a, w, h, 7 );
   for ( const [ x, y ] of [ [ 0, 0 ], [ 20, 15 ], [ 39, 29 ], [ 1, 28 ], [ 37, 3 ] ] )
   {
      const list = [];
      for ( let j = Math.max( 0, y - 3 ); j <= Math.min( h - 1, y + 3 ); ++j )
         for ( let i = Math.max( 0, x - 3 ); i <= Math.min( w - 1, x + 3 ); ++i )
            list.push( a[j*w + i] );
      list.sort( ( p, q ) => p - q );
      assert.ok( Math.abs( m[y*w + x] - list[list.length >> 1] ) < 2e-3, "at " + x + ", " + y );
   }
} );

Test( "D328: a picture of another scale, turned, comes to the image's cells: its nebula where it is, its stars taken out; how much of the image it has", () =>
{
   const w = 200;
   const h = 150;
   const Sky = ( x, y ) => 0.1 + 0.03*Math.sin( x/22 )*Math.cos( y/17 ) + 0.0002*x;
   // cell (x, y) lies at ( 60 + s (x cos - y sin), 20 + s (x sin + y cos) ) of the picture
   for ( const s of [ 0.45, 2.3 ] )
   {
      const t = 0.3;
      const Px = ( x, y ) => 130*Math.max( 1, s ) + s*(x*Math.cos( t ) - y*Math.sin( t ));
      const Py = ( x, y ) => 20 + s*(x*Math.sin( t ) + y*Math.cos( t ));
      const W2 = Math.ceil( 130*Math.max( 1, s ) + s*220 );
      const H2 = Math.ceil( 30 + s*230 );
      const data = new Float32Array( W2*H2 );
      const stars = [ [ 50, 40 ], [ 120, 100 ], [ 160, 30 ] ];
      for ( let j = 0; j < H2; ++j )
         for ( let i = 0; i < W2; ++i )
         {
            const u = (i - 130*Math.max( 1, s ))/s;
            const v = (j - 20)/s;
            const x = u*Math.cos( t ) + v*Math.sin( t );
            const y = -u*Math.sin( t ) + v*Math.cos( t );
            data[j*W2 + i] = Sky( x, y ) + stars.reduce( ( q, p ) => q + 0.4*Math.exp( -(Math.pow( x - p[0], 2 ) + Math.pow( y - p[1], 2 ))/3 ), 0 );
         }
      const step = 16;
      const columns = Math.ceil( (w - 1)/step ) + 1;
      const rows = Math.ceil( (h - 1)/step ) + 1;
      const grid = { step, columns, rows, x: new Float64Array( columns*rows ), y: new Float64Array( columns*rows ) };
      for ( let j = 0; j < rows; ++j )
         for ( let i = 0; i < columns; ++i )
         {
            grid.x[j*columns + i] = Px( i*step, j*step );
            grid.y[j*columns + i] = Py( i*step, j*step );
         }
      const r = S.MLRSkyFromPicture( { data, width: W2, height: H2 }, grid, w, h );
      assert.ok( Math.abs( r.pixel*s - 1 ) < 0.01 && r.covered === 1, "scale " + s + ": " + r.pixel + ", " + r.covered );
      let worst = 0;
      for ( let y = 3; y < h - 3; ++y )
         for ( let x = 3; x < w - 3; ++x )
            worst = Math.max( worst, Math.abs( r.cells[y*w + x] - Sky( x, y ) ) );
      assert.ok( worst < 0.02, "scale " + s + ": off by " + worst );
      // moved half off it
      const half = S.MLRSkyFromPicture( { data, width: W2, height: H2 }, Object.assign( {}, grid, { x: grid.x.map( v => v + 0.5*W2 ) } ), w, h );
      assert.ok( half.covered < 0.95 && half.cells.every( v => isFinite( v ) ), "half: " + half.covered );
      assert.equal( S.MLRSkyFromPicture( { data, width: W2, height: H2 }, Object.assign( {}, grid, { x: grid.x.map( () => NaN ) } ), w, h ), null );
   }
} );

Test( "D313: the nebula is found from three other filters although the mix changes over the frame, and what is left of it looks like a reflection many times less", () =>
{
   const before = Scatter( EMPTY );
   const after = Scatter( Less( EMPTY, S.MLRSkyFromOthers( EMPTY, OTHERS, W, H ) ) );
   assert.ok( before > 0.8*LIGHT, "the scene is too easy: " + before );
   assert.ok( after < 0.1*before && after < 0.15*LIGHT, "left " + after + " of " + before );
}, { slow: true } );

Test( "D313: a reflection of the target stays; one of another filter comes in, turned dark, only with that filter's share of the mix", () =>
{
   const left = Less( TARGET, Sky() );
   for ( const [ x, y ] of PLACES )
   {
      const share = Light( left, x, y )/LIGHT;
      assert.ok( share > 0.8 && share < 1.25, "at " + x + ", " + y + ": " + share );
   }
   const other = Light( left, 200, 90 )/LIGHT;
   assert.ok( other > -0.45 && other < 0.05, "the other filter's: " + other );
} );

Test( "D313: the nebula is counted from its low end, so that nothing becomes darker than the sky", () =>
{
   const sorted = Array.from( Sky() ).sort( ( a, b ) => a - b );
   assert.ok( sorted[Math.floor( 0.002*sorted.length )] < 0 && sorted[Math.floor( 0.03*sorted.length )] > 0, "the low end" );
} );

Test( "D313: empty borders do not count and spoil nothing past their surroundings", () =>
{
   const Cut = a => a.map( ( v, q ) => (q%W < 24) ? 0 : v );
   const sky = S.MLRSkyFromOthers( Cut( TARGET ), OTHERS.map( Cut ), W, H );
   assert.ok( sky.every( v => isFinite( v ) ), "not finite" );
   const [ x, y ] = PLACES[1];
   const share = Light( Less( TARGET, sky ), x, y )/LIGHT;
   assert.ok( share > 0.8 && share < 1.15, "the reflection: " + share );
} );

Test( "D313: nothing to work with gives null", () =>
{
   assert.equal( S.MLRSkyFromOthers( TARGET, [], W, H ), null );
   assert.equal( S.MLRSkyFromOthers( TARGET, [ new Float32Array( 10 ) ], W, H ), null );
   assert.equal( S.MLRSkyFromOthers( TARGET, [ new Float32Array( W*H ) ], W, H ), null );
} );

Test( "D313: what is taken out of the whole image: bilinear between the cells, a saturated star's flat top kept", () =>
{
   const w = 6, h = 5, f = 4;
   const cells = Float32Array.from( { length: w*h }, ( v, q ) => 1e-3*(q%w) );
   const X = new Float32Array( w*f*h*f ).fill( 0.01 );
   X[10*w*f + 11] = X[10*w*f + 12] = 0.9;
   const out = S.MLRSkyTaken( X, w*f, h*f, cells, w, h, f );
   assert.equal( out[10*w*f + 11], X[10*w*f + 11] );
   assert.equal( out[10*w*f + 12], X[10*w*f + 12] );
   // at x = 13.5 px the third cell's centre
   assert.ok( Math.abs( 0.5*(out[13] + out[14]) - (0.01 - 3e-3) ) < 1e-8, String( out[13] ) );
   assert.equal( X[0], Math.fround( 0.01 ), "the channel itself" );
   // without stars the brightest samples are nebula: taken out like the rest
   const all = S.MLRSkyTaken( X, w*f, h*f, cells, w, h, f, true );
   assert.ok( X[10*w*f + 11] - all[10*w*f + 11] > 1e-3 && all[13] === out[13], "starless" );
} );

Test( "D314: filters too near each other to help: the same one, and Ha, NII and SII among each other", () =>
{
   for ( const [ a, b, close ] of [ [ "Ha", "SII", true ], [ "SII 3nm", "H-alpha", true ], [ "NII", "Ha", true ], [ "Red", "R", true ], [ "OIII", "OIII", true ],
                                    [ "Ha", "OIII", false ], [ "OIII", "Blue", false ], [ "Ha", "Red", false ], [ "Red", "Green", false ],
                                    [ "", "", false ], [ "Ha", "something", false ], [ "something", "something", false ] ] )
      assert.equal( S.MLRSkyTooClose( a, b ), close, a + " and " + b );
} );

Test( "D313: how much is left tells images of this sky from others", () =>
{
   assert.ok( S.MLRSkyLeft( EMPTY, S.MLRSkyFromOthers( EMPTY, OTHERS, W, H ), W, H ) < 0.2, "the same sky" );
   const other = OTHERS.map( a => Float32Array.from( a ).reverse() );
   assert.ok( S.MLRSkyLeft( EMPTY, S.MLRSkyFromOthers( EMPTY, other, W, H ), W, H ) > 0.8, "turned upside down" );
} );

Test( "D313: a star the other images do not have bends the nebula only beside it", () =>
{
   const at = [ 210, 140 ];
   const Star = ( v, q ) => v + 2e-3*Math.exp( -Math.hypot( q%W - at[0], Math.floor( q/W ) - at[1] )/5 );
   const plain = S.MLRSkyFromOthers( EMPTY, OTHERS, W, H );
   const Worst = options =>
   {
      const sky = S.MLRSkyFromOthers( EMPTY.map( Star ), OTHERS, W, H, options );
      const off = [];
      for ( let q = 0; q < sky.length; ++q )
         if ( Math.hypot( q%W - at[0], Math.floor( q/W ) - at[1] ) > 60 )
            off.push( sky[q] - plain[q] );
      off.sort( ( a, b ) => a - b );
      const middle = off[off.length >> 1];
      return Math.max( off[Math.floor( 0.99*off.length )] - middle, middle - off[Math.floor( 0.01*off.length )] )/LIGHT;
   };
   const once = Worst( { passes: 1 } );
   const twice = Worst( {} );
   assert.ok( twice < 0.5*once && twice < 1, "one pass " + once + ", two " + twice );
} );

Test( "D314: cells with stars are cut at the light of the brightest part of the image", () =>
{
   const a = EMPTY.map( ( v, q ) => (Math.hypot( q%W - 210, Math.floor( q/W ) - 140 ) < 4) ? 0.5 : v );
   const cut = S.MLRSkyCut( a, W, H );
   const top = cut.reduce( ( m, v ) => Math.max( m, v ), 0 );
   assert.ok( top < 0.1 && a[140*W + 210] === 0.5, "the core " + top );
   assert.ok( cut.every( ( v, q ) => v === a[q] || a[q] > top - 1e-12 ), "the rest" );
} );

Test( "D389: the bands of the other images kept for the next call: the same nebula, bit for bit, and a changed image is not taken for the old one", () =>
{
   const o = { widths: [ 3, 7, 15, 31, 63, 127 ], blocks: [ 4, 6, 12, 24, 0, 0, 0 ] };
   const plain = S.MLRSkyFromOthers( EMPTY, OTHERS, W, H, o );
   const kept = new Map();
   for ( let n = 0; n < 2; ++n )
      assert.deepEqual( S.MLRSkyFromOthers( EMPTY, OTHERS, W, H, Object.assign( { kept }, o ) ), plain, "call " + n );
   assert.ok( kept.size === OTHERS.length && OTHERS.every( a => kept.get( a ).length === 7 ), "kept: " + kept.size );
   const changed = [ OTHERS[0].map( v => 1.1*v ) ].concat( OTHERS.slice( 1 ) );
   assert.deepEqual( S.MLRSkyFromOthers( EMPTY, changed, W, H, Object.assign( { kept }, o ) ), S.MLRSkyFromOthers( EMPTY, changed, W, H, o ) );
} );

Test( "D469: a picture of the same nebula is like the image, whatever its brightness and its noise; another part of the sky is not", () =>
{
   const next = Uniform( 11 );
   const grain = () => 2e-5*(next() - 0.5);
   const same = OTHERS[0].map( v => 3*v + 0.01 + grain() );
   const like = S.MLRSkyLikeness( TARGET, same, W, H );
   const turned = S.MLRSkyLikeness( TARGET, Float32Array.from( same ).reverse(), W, H );
   assert.ok( like > 0.6 && turned < 0.1, like.toFixed( 2 ) + ", turned " + turned.toFixed( 2 ) );
   assert.ok( S.MLRSkyLikeness( TARGET, TARGET, W, H ) > 0.999 );
   assert.equal( S.MLRSkyLikeness( TARGET, new Float32Array( W*H ), W, H ), 0, "an empty picture" );
} );

Test( "D393: registered images show the same stars, whatever their colours and the nebula; one moved by some cells, or of another field, does not", () =>
{
   const Stars = ( map, seed, colour, dx ) =>
   {
      const next = Uniform( seed );
      const own = Uniform( colour );
      const a = Float32Array.from( map );
      for ( let k = 0; k < 160; ++k )
      {
         const x = Math.round( 10 + (W - 40)*next() ) + dx;
         const y = Math.round( 10 + (H - 20)*next() );
         const light = 2e-4*Math.pow( 10, 1.5*next() )*(0.5 + own());
         for ( let j = -3; j <= 3; ++j )
            for ( let i = -3; i <= 3; ++i )
               a[(y + j)*W + x + i] += light*Math.exp( -(i*i + j*j)/1.5 );
      }
      return a;
   };
   const mine = Stars( TARGET, 7, 1, 0 );
   const Same = b => S.MLRSkySameStars( mine, b, W, H );
   const right = Same( Stars( OTHERS[0], 7, 2, 0 ) );
   const moved = Same( Stars( OTHERS[0], 7, 2, 4 ) );
   const other = Same( Stars( OTHERS[0], 8, 2, 0 ) );
   assert.ok( right > 0.6 && moved < 0.3 && other < 0.3, [ right, moved, other ].map( v => v.toFixed( 2 ) ).join( ", " ) );
} );

Test( "D432: an image made from another has its grain (its continuum subtracted, a copy corrected before); two masters of the field have not, whatever the nebula and the stars; nor have two whose noise was taken out", () =>
{
   const w = 640;
   const h = 480;
   const next = Uniform( 3 );
   const Gauss = () => Math.sqrt( -2*Math.log( next() + 1e-12 ) )*Math.cos( 2*Math.PI*next() );
   const sky = new Float32Array( w*h );
   for ( let q = 0; q < sky.length; ++q )
      sky[q] = 0.01 + 0.004*Math.sin( (q % w)/37 )*Math.cos( Math.floor( q/w )/29 );
   for ( let k = 0; k < 400; ++k )
   {
      const x = 5 + Math.floor( (w - 10)*next() );
      const y = 5 + Math.floor( (h - 10)*next() );
      for ( let j = -4; j <= 4; ++j )
         for ( let i = -4; i <= 4; ++i )
            sky[(y + j)*w + x + i] += 0.05*Math.exp( -(i*i + j*j)/2 );
   }
   const Master = colour => sky.map( v => colour*v + 0.0005*Gauss() );
   const ha = Master( 1 );
   const red = Master( 2 );
   const Same = ( a, b ) => S.MLRSkySameGrain( a, b, w, h );
   assert.ok( Math.abs( Same( ha, red ) ) < 0.05, "two masters: " + Same( ha, red ) );
   assert.ok( Same( ha, ha.map( ( v, q ) => v - 0.3*red[q] ) ) > 0.8, "the continuum subtracted" );
   assert.ok( Same( ha, ha.map( ( v, q ) => v - 0.001*Math.sin( q/9000 ) ) ) > 0.99, "corrected before" );
   assert.equal( Same( ha, ha.map( () => 0.2 ) ), 0, "nothing in it" );
   assert.equal( Same( sky, sky.map( v => 2*v ) ), 0, "no noise: the same stars and nebula" );
   assert.ok( Math.abs( Same( sky.map( ( v, q ) => 0.97*v + 0.03*ha[q] ), sky.map( ( v, q ) => 0.97*2*v + 0.03*red[q] ) ) ) < 0.1, "a little noise left" );
   assert.equal( S.MLRSkySameGrain( ha.slice( 0, 10000 ), red.slice( 0, 10000 ), 100, 100 ), 0, "too small to tell" );
} );
