// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLREdgeSearch.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The search for a pattern by the edges of its reflections (D339, design
 * 7.59; src/core/MLREdgeSearch.js): made-up overview maps with a nebula far
 * brighter than the reflections, with and without a pattern.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const E = PJSRNode.Load( path.join( ROOT, "src", "core", "MLREdgeSearch.js" ) ).context;

const W = 400;
const H = 300;
const FACTOR = 8;
const STAR = { x: 1290, y: 1130 };
const HOLE = 0.42;
const BASE = { star: STAR, epsilon: HOLE, focalRatio: 7.95, s: 0.1745, kRange: [ 2200, 7000 ] };

/*
 * The maps of a frame of 3200 x 2400 px: noise of 1, a nebula of blobs up to
 * depth, and (light > 0) rings of that light about star at the places of a
 * lattice of K and s (radius K/(2 x 7.95) x 0.94).
 */
function Maps( seed, depth, light, options )
{
   const o = Object.assign( { K: 5200, s: 0.1745, star: STAR, filled: false }, options || {} );
   let u = seed;
   const Next = () =>
   {
      u = (u*1103515245 + 12345)%2147483648;
      return u/2147483648;
   };
   for ( let k = 0; k < 5; ++k )
      Next();
   const a = new Float32Array( W*H );
   for ( let q = 0; q < a.length; ++q )
      a[q] = Math.sqrt( -2*Math.log( 1 - Next() ) )*Math.cos( 2*Math.PI*Next() );
   for ( let k = 0; k < 60; ++k )
   {
      const x = Next()*W;
      const y = Next()*H;
      const r = 12 + 45*Next();
      const h = depth*Next();
      for ( let j = 0, q = 0; j < H; ++j )
         for ( let i = 0; i < W; ++i, ++q )
            a[q] += h*Math.exp( -((i - x)*(i - x) + (j - y)*(j - y))/(2*r*r) );
   }
   const R = 0.94*o.K/(2*7.95);
   const centre = { x: o.star.x - 24, y: o.star.y + 16 };
   if ( light > 0 )
      for ( let m = -5; m <= 5; ++m )
         for ( let n = -5; n <= 5; ++n )
         {
            const sine = o.s*Math.hypot( m, n );
            if ( sine === 0 || sine > 0.6 )
               continue;
            const reach = o.K/Math.sqrt( 1 - sine*sine );
            const x = centre.x + reach*o.s*m;
            const y = centre.y + reach*o.s*n;
            for ( let j = 0, q = 0; j < H; ++j )
               for ( let i = 0; i < W; ++i, ++q )
               {
                  const r = Math.hypot( i*FACTOR + 3.5 - x, j*FACTOR + 3.5 - y );
                  if ( r < R && (o.filled || r > HOLE*R) )
                     a[q] += light/(1 + 0.3*(m*m + n*n - 1));
               }
         }
   return { maps: { suppressed: [ a ], channels: 1, width: W, height: H, factor: FACTOR, fullWidth: W*FACTOR, fullHeight: H*FACTOR }, R, centre };
}

const Told = r => "K " + r.K.toFixed( 0 ) + ", radius " + r.discRadius.toFixed( 0 ) + ", middle " + r.centre.x.toFixed( 0 ) + "," + r.centre.y.toFixed( 0 ) +
                  ", ratio " + r.ratio.toFixed( 2 ) + "/" + r.restRatio.toFixed( 2 );

function Is( r, scene, K )
{
   assert.ok( r !== null && r.found, "not found: " + ((r !== null) ? Told( r ) : r) );
   assert.ok( Math.abs( r.K*Math.max( r.s, 0.01 )/(K*0.1745) - 1 ) < 0.03, "the spacing: " + Told( r ) + ", s " + r.s );
   assert.ok( Math.abs( r.discRadius/scene.R - 1 ) < 0.06, "the size: " + Told( r ) );
   assert.ok( Math.hypot( r.centre.x - scene.centre.x, r.centre.y - scene.centre.y ) < 30, "the middle: " + Told( r ) );
}

Test( "D339: rings under a nebula forty times as bright are found by their edges: the spacing, the size and the middle", () =>
{
   const scene = Maps( 11, 80, 2 );
   const r = E.MLREdgeSearch( scene.maps, BASE );
   Is( r, scene, 5200 );
   console.log( "      " + Told( r ) );
} );

function Nothing( seeds )
{
   const all = seeds.map( seed => E.MLREdgeSearch( Maps( seed, 80, 0 ).maps, BASE ) );
   assert.ok( all.every( r => r === null || !r.found ), all.map( Told ).join( "; " ) );
   console.log( "      the largest ratio " + Math.max( ...all.map( r => r.ratio ) ).toFixed( 2 ) );
}

Test( "D339: the same without a pattern: nothing is found", () => Nothing( [ 101 ] ) );

Test( "D339: nothing is found without a pattern, whatever the nebula", () => Nothing( [ 102, 103, 104, 105, 106, 107, 108 ] ), { slow: true } );

Test( "D339: a filter that is not known, or a broad one: the colour is found with it", () =>
{
   assert.equal( E.MLREdgeSearchSines( "B", 3.76 ).map( v => v.toFixed( 3 ) ).join(), "0.101,0.138" );
   assert.equal( E.MLREdgeSearchSines( null, 3.76 ).map( v => v.toFixed( 3 ) ).join(), "0.101,0.189" );
   assert.equal( E.MLREdgeSearchSines( "R", undefined ).join(), "0.1,0.27" );
   const scene = Maps( 11, 80, 2 );
   const broad = Object.assign( {}, BASE, { kRange: [ 4600, 5900 ] } );
   delete broad.s;
   Is( E.MLREdgeSearch( scene.maps, Object.assign( { sRange: E.MLREdgeSearchSines( "R", 3.76 ) }, broad ) ), scene, 5200 );
   // (nothing given: the lattice fit's whole range)
   Is( E.MLREdgeSearch( scene.maps, Object.assign( {}, broad, { kRange: [ 5000, 5400 ] } ) ), scene, 5200 );
} );

Test( "D339: without a hole in the pupil the discs are found as discs", () =>
{
   const filled = Maps( 12, 80, 2, { filled: true } );
   const r = E.MLREdgeSearch( filled.maps, Object.assign( {}, BASE, { epsilon: [ HOLE, 0 ], kRange: [ 4400, 6200 ] } ) );
   Is( r, filled, 5200 );
   assert.equal( r.epsilon, 0 );
} );

Test( "D339: a pattern about another star, one place along, is not taken for this star's", () =>
{
   const step = 5200*Math.tan( Math.asin( 0.1745 ) );
   const r = E.MLREdgeSearch( Maps( 11, 80, 2, { star: { x: STAR.x + step, y: STAR.y } } ).maps, BASE );
   assert.ok( r === null || !r.found || r.neighbour > 1, Told( r ) + ", neighbour " + r.neighbour );
} );

Test( "D339: nothing to search with (no maps with the stars out, no range, no focal ratio) gives null", () =>
{
   const scene = Maps( 11, 80, 2 );
   assert.equal( E.MLREdgeSearch( Object.assign( {}, scene.maps, { suppressed: null } ), BASE ), null );
   assert.equal( E.MLREdgeSearch( scene.maps, Object.assign( {}, BASE, { kRange: [ 5000, 5000 ] } ) ), null );
   assert.equal( E.MLREdgeSearch( scene.maps, Object.assign( {}, BASE, { focalRatio: 0 } ) ), null );
} );

// ----------------------------------------------------------------------------
// Through the whole detection, on scenes that nothing else finds
// ----------------------------------------------------------------------------

/*
 * The pipeline at its defaults on a scene, with what a profile gives (the
 * focal ratio unless none is to be known): { scene, r, truth }.
 */
function Detect( scene, noRatio )
{
   const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const mono = scene.channelCount === 1;
   const o = { lengthScale: scene.scale, factor: 2, pitchUm: 3.76, sImgUm: (mono ? 7.52 : 3.76)*scene.scale,
               focalRatio: noRatio ? null : scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction };
   if ( mono )
      o.s = 0.65628/3.76;
   // (D371: the other sizes tried about the star find slowRatio first)
   if ( noRatio )
      o.sizeTries = false;
   return { scene, r: P.MLRRunPipeline( scene.composite, scene.width, scene.height, o ),
            truth: scene.truth.components.filter( c => c.part === "lattice" )[0] };
}

const Synthetic = () => PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

/*
 * What was found is the pattern that is there, and the corrected image is
 * nearer to the one without reflections than the image was.
 */
function Real( d )
{
   const L = d.r.lattices[0];
   assert.ok( L !== undefined && L.accepted && L.acceptedBy === "edges", "not found by the edges" );
   const K = L.K/d.truth.K - 1;
   const R = L.discRadius/d.truth.discRadius - 1;
   const centre = Math.hypot( L.patternCentre.x - d.truth.patternCentre.x, L.patternCentre.y - d.truth.patternCentre.y )/d.truth.discRadius;
   const told = "K " + (100*K).toFixed( 2 ) + " %, size " + (100*R).toFixed( 1 ) + " %, middle " + centre.toFixed( 3 ) + " R off";
   assert.ok( Math.abs( K ) < 0.03 && Math.abs( R ) < 0.06 && centre < 0.06, told );
   const Error = image => image.reduce( ( sum, v, c ) => sum + v.reduce( ( q, x, i ) => q + (x - d.scene.clean[c][i])*(x - d.scene.clean[c][i]), 0 ), 0 );
   const before = Error( d.scene.composite );
   const after = Error( d.r.corrected );
   assert.ok( after < before, "the image is not better: " + before + " to " + after );
   console.log( "      " + told + "; squared error " + (after/before).toFixed( 2 ) + " of what it was" );
}

for ( const seed of [ 1, 2, 3 ] )
   Test( "edgeTruth: the sub-threshold scene, seed " + seed + ": what is found is the pattern that is there, and the image is better for it", () =>
      Real( Detect( Synthetic().MLRSyntheticScene( Synthetic().MLRSyntheticSceneSpec( "subThreshold", { seed } ) ) ) ), { slow: true } );

for ( const [ name, noRatio ] of [ [ "nebula", false ], [ "nebulaSmooth", false ], [ "slowRatio", true ] ] )
   Test( "edgeTruth: " + name + ": what is found is the pattern that is there, and the image is better for it", () =>
      Real( Detect( Synthetic().MLRStandardScene( "obstructed", { [name]: true } ), noRatio ) ), { slow: true } );

for ( const degrees of [ 15, 30, 37.5 ] )
   Test( "edgeTurned: a lattice turned by " + degrees + " degrees, as no sensor makes one: nothing found, the image unchanged", () =>
   {
      const spec = Synthetic().MLRSyntheticSceneSpec( "obstructedVanes", {} );
      spec.reflectors[0].lattice.phi = degrees*Math.PI/180;
      const d = Detect( Synthetic().MLRSyntheticScene( spec ) );
      assert.ok( d.r.lattices.length === 0 && d.r.sources.length === 0 && d.r.removal.changed === 0, "something was found" );
   }, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLREdgeSearch.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
