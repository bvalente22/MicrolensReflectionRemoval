// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSkyClean.test.js - Released 2026-12-25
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
 * Tests of the other filters' own reflections taken out of them
 * (src/core/MLRSkyClean.js; design section 7.51, D321): three images of one
 * nebula, each with a pattern of its own at the spacing of its colour.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSkyClean.js" ) ).context;

const W = 640;
const H = 420;
const STAR = { x: 225, y: 215 };
const DEPTH = 900;            // cells: the spacing over the sine
const FOCAL = 11;
const R = DEPTH/(2*FOCAL);    // of a reflection
const PITCH = 3.76;
const HOLE = 0.44;
const LIGHT = 1.2e-5;
const COLOURS = [ 656.28, 500.7, 535 ];
const OFF = [ -0.15*R, 0.05*R ];

function Uniform( seed )
{
   let s = seed;
   return () =>
   {
      s = (s*1103515245 + 12345)%2147483648;
      return s/2147483648;
   };
}

const s_kept = {};
const Kept = ( name, Make ) => (s_kept[name] === undefined) ? (s_kept[name] = Make()) : s_kept[name];

function Filaments( seed, size )
{
   const random = Uniform( seed );
   const out = new Float64Array( W*H );
   for ( const width of [ 7, 15, 31, 63, 127 ] )
   {
      const a = Float64Array.from( { length: W*H }, () => random() - 0.5 );
      S.MLRSkyBox( a, W, H, width, true );
      const s = Math.sqrt( a.reduce( ( t, v ) => t + v*v, 0 )/a.length );
      const k = size*Math.pow( width/63, 0.9 )/s;
      for ( let q = 0; q < out.length; ++q )
         out[q] += k*a[q];
   }
   const low = out.reduce( ( t, v ) => Math.min( t, v ), Infinity );
   return out.map( v => v - low );
}

/*
 * The pattern of a colour: donuts to the second order, the second fainter.
 */
function Pattern( lambda )
{
   const out = new Float32Array( W*H );
   const s = lambda/1000/PITCH;
   for ( let m = -2; m <= 2; ++m )
      for ( let n = -2; n <= 2; ++n )
      {
         if ( m === 0 && n === 0 )
            continue;
         const q = DEPTH*s/Math.sqrt( 1 - (m*m + n*n)*s*s );
         const x = STAR.x + OFF[0] + m*q;
         const y = STAR.y + OFF[1] + n*q;
         const light = LIGHT/((Math.max( Math.abs( m ), Math.abs( n ) ) === 2) ? 2 : 1);
         for ( let j = Math.max( 0, Math.ceil( y - 1.1*R ) ); j <= Math.min( H - 1, y + 1.1*R ); ++j )
            for ( let i = Math.max( 0, Math.ceil( x - 1.1*R ) ); i <= Math.min( W - 1, x + 1.1*R ); ++i )
            {
               const r = Math.hypot( i - x, j - y );
               out[j*W + i] += light/(1 + Math.exp( (r - R)/1.2 ))/(1 + Math.exp( (HOLE*R - r)/1.2 ));
            }
      }
   return out;
}

const Lines = () => Kept( "lines", () => [ Filaments( 11, 5e-5 ), Filaments( 23, 4e-5 ) ] );
const Patterns = () => Kept( "patterns", () => COLOURS.map( Pattern ) );

/*
 * The cells of the three images, with their patterns or (bare) without.
 */
function Images( bare )
{
   const mix = [ [ 0.5, 0.7 ], [ 1.0, 0.3 ], [ 0.4, 1.0 ] ];
   return mix.map( ( m, k ) =>
   {
      const random = Uniform( 100 + k );
      return Float32Array.from( { length: W*H }, ( _, q ) => 2e-4 + m[0]*Lines()[0][q] + m[1]*Lines()[1][q] + (bare ? 0 : Patterns()[k][q]) +
                                                             1.5e-6*(random() + random() + random() - 1.5) );
   } );
}

const Asked = ( cells, lambda ) => cells.map( ( a, k ) => ( { cells: a, lambda: lambda[k], from: [ 0, 1, 2 ].filter( i => i !== k ) } ) );
const OPTIONS = { width: W, height: H, star: STAR, pitch: PITCH, focalRatio: FOCAL, hole: null };

/*
 * How much of pattern p is in a map (1: all of it), by least squares on the
 * two smoothed alike and freed of what is broad, away from the star.
 */
function Share( map, p )
{
   const High = a =>
   {
      const fine = S.MLRSkyBox( new Float64Array( a ), W, H, 3, true );
      const low = S.MLRSkyBox( new Float64Array( a ), W, H, 31, true );
      return fine.map( ( v, q ) => v - low[q] );
   };
   const a = High( map );
   const b = High( p );
   let ab = 0;
   let bb = 0;
   for ( let q = 0; q < a.length; ++q )
      if ( Math.hypot( q%W - STAR.x, Math.floor( q/W ) - STAR.y ) > 1.3*R )
      {
         ab += a[q]*b[q];
         bb += b[q]*b[q];
      }
   return ab/bb;
}

// ----------------------------------------------------------------------------

Test( "the colours (D321): narrow filters by their line, the broad ones by their middle, a colour camera's three; none for an unknown filter or one that passes them all", () =>
{
   assert.deepEqual( Array.from( S.MLRSkyWavelengths( "Ha", 1 ) ), [ 656.28 ] );
   assert.deepEqual( Array.from( S.MLRSkyWavelengths( "Red", 1 ) ), [ 635 ] );
   assert.deepEqual( Array.from( S.MLRSkyWavelengths( "", 3 ) ), [ 635, 535, 450 ] );
   assert.deepEqual( Array.from( S.MLRSkyWavelengths( "Lum", 1 ) ), [ 0 ] );
   assert.deepEqual( Array.from( S.MLRSkyWavelengths( "", 1 ) ), [ 0 ] );
} );

Test( "the brightest star (D321): where the cells with the stars stand highest above those without", () =>
{
   const none = new Float32Array( 80*60 ).fill( 0.1 );
   const some = none.slice();
   const Star = ( x, y, light ) =>
   {
      for ( let j = 0; j < 60; ++j )
         for ( let i = 0; i < 80; ++i )
            some[j*80 + i] += light*Math.exp( -((i - x)*(i - x) + (j - y)*(j - y))/8 );
   };
   Star( 20.4, 31.7, 0.5 );
   Star( 60, 12, 0.2 );
   const s = S.MLRSkyBrightest( some, none, 80, 60 );
   assert.ok( Math.hypot( s.x - 20.4, s.y - 31.7 ) < 0.2, JSON.stringify( s ) );
} );

Test( "the other filters' reflections (D321): each image's pattern is found at the spacing of its colour, and hardly any of it comes into the target any more", () =>
{
   const cells = Images( false );
   const steps = [];
   const r = S.MLRSkyClean( Asked( cells, COLOURS ), Object.assign( { progress: ( done, total ) => steps.push( [ done, total ] ) }, OPTIONS ) );
   assert.ok( r.patterns.every( p => p !== null ), "found: " + r.patterns.map( p => p !== null ) );
   assert.ok( r.hole > 0.3, "the hole " + r.hole );
   assert.equal( steps[steps.length - 1].join(), "6,6", "the progress " + JSON.stringify( steps ) );
   r.ladders.forEach( ( l, k ) => assert.ok( Math.abs( 2*l.D/(DEPTH*COLOURS[k]/1000/PITCH) - 1 ) < 0.03, "image " + k + ": spacing " + 2*l.D ) );
   const Copies = list =>
   {
      const N = S.MLRSkyFromOthers( cells[0], list, W, H );
      return [ 1, 2 ].map( k => Share( N, Patterns()[k] ) );
   };
   const before = Copies( [ cells[1], cells[2] ] );
   const after = Copies( [ 1, 2 ].map( k => cells[k].map( ( v, q ) => v - r.patterns[k][q] ) ) );
   console.log( "      in the nebula, of a whole pattern: " + before.map( v => v.toFixed( 2 ) ).join( ", " ) + " before, " + after.map( v => v.toFixed( 2 ) ).join( ", " ) + " after" );
   before.forEach( ( v, k ) => assert.ok( Math.abs( v ) > 0.2 && Math.abs( after[k] ) < 0.35*Math.abs( v ), "pattern " + k ) );
}, { slow: true } );

Test( "nothing to take out (D321): images without reflections stay as they are; an unknown colour, focal ratio or pitch: not looked for", () =>
{
   const r = S.MLRSkyClean( Asked( Images( true ), COLOURS ), OPTIONS );
   assert.deepEqual( Array.from( r.patterns ), [ null, null, null ], JSON.stringify( r.ladders ) );
   const cells = Images( false );
   assert.ok( S.MLRSkyClean( Asked( cells, [ 0, 0, 0 ] ), OPTIONS ).patterns.every( p => p === null ) );
   for ( const o of [ { focalRatio: 0 }, { pitch: 0 } ] )
      assert.ok( S.MLRSkyClean( Asked( cells, COLOURS ), Object.assign( {}, OPTIONS, o ) ).patterns.every( p => p === null ) );
}, { slow: true } );

Test( "D389: what a reflection on each cell would show: the steps are those of its rings' cells, added one by one; the outer edge kept for another hole", () =>
{
   const w = 46;
   const h = 34;
   const size = 7.3;
   const pad = 4;
   const star = { x: 20.4, y: 15.7 };
   const random = Uniform( 7 );
   const m = { w, h, n: 2, value: Float64Array.from( { length: w*h }, () => random() - 0.5 ), weight: Float64Array.from( { length: w*h }, () => (random() < 0.1) ? 0 : random() ) };
   const outer = new Map();
   const b = S.MLRSkyBodies( m, size, pad, HOLE, star, outer );
   const Ring = ( X, Y, r0, r1 ) =>
   {
      let sum = 0;
      let count = 0;
      for ( let j = -Math.floor( r1 ); j <= Math.floor( r1 ); ++j )
         for ( let i = -Math.ceil( r1 ) - 1; i <= Math.ceil( r1 ) + 1; ++i )
         {
            const End = r => Math.round( r + 0.5 );
            const out = Math.sqrt( r1*r1 - j*j );
            const into = (r0*r0 - j*j > 0) ? Math.sqrt( r0*r0 - j*j ) : 0;
            const x = X + i;
            const y = Y + j;
            if ( !(i >= End( -out ) && i < End( out )) || (into > 0 && i >= End( -into ) && i < End( into )) )
               continue;
            if ( x < 0 || y < 0 || x >= w || y >= h || !(Math.hypot( x - star.x, y - star.y ) > S.MLR_SKYCLEAN.far*size) )
               continue;
            sum += m.value[y*w + x]*m.weight[y*w + x];
            count += m.weight[y*w + x];
         }
      return sum/count;
   };
   const rings = [ [ S.MLR_SKYCLEAN.body, S.MLR_SKYCLEAN.around ],
                   [ [ S.MLR_SKYCLEAN.ring[0]*HOLE, S.MLR_SKYCLEAN.ring[1]*HOLE ], [ 0, S.MLR_SKYCLEAN.ring[2]*HOLE ] ] ];
   for ( let e = 0; e < 2; ++e )
   {
      let scale = 0;
      let seen = 0;
      for ( let q = 0; q < b.w*b.h; ++q )
         if ( b.edges[e].ok[q] === 1 )
         {
            const [ light, dark ] = rings[e].map( r => Ring( q%b.w - pad, Math.floor( q/b.w ) - pad, r[0]*size, r[1]*size ) );
            scale = scale || b.edges[e].step[q]/(light - dark);
            assert.ok( Math.abs( b.edges[e].step[q] - scale*(light - dark) ) < 1e-5, "edge " + e + ", cell " + q );
            ++seen;
         }
      assert.ok( scale > 0 && seen > 300, "edge " + e + ": " + seen + " cells" );
   }
   const other = S.MLRSkyBodies( m, size, pad, 0.33, star, outer );
   assert.ok( other.edges[0] === b.edges[0] && outer.size === 1, "kept" );
   const none = S.MLRSkyBodies( m, size, pad, 0, star, null ).edges;
   assert.ok( none.length === 1, "without a hole" );
   assert.deepEqual( none[0], b.edges[0], "the same when nothing is kept" );
} );

// ----------------------------------------------------------------------------
// EOF MLRSkyClean.test.js - Released 2026-12-25
// ----------------------------------------------------------------------------
