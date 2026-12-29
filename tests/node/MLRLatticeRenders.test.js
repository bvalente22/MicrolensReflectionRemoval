// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRLatticeRenders.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.20
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The basis images a lattice fit keeps (D412; MLRLatticeFit.js): asked for
 * again they are the same bit for bit, a fit gives the same result with and
 * without them, and they stay under their limit.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLatticeFit.js" ) ).context;

const Key = v =>
{
   const parts = [];
   return F.MLRLatticeRenderKey( v, parts ) ? parts.join( " " ) : null;
};

/*
 * A level of 160 x 120 blocks and a small lattice on it.
 */
function Level( limit )
{
   const problem = { fullWidth: 1280, fullHeight: 960, star: { x: 640, y: 480 }, renders: F.MLRNewLatticeRenders( limit ) };
   return F.MLRLatticeLevel( problem, 8 );
}

function Geometry( K )
{
   return F.MLRLatticeGeometry( { K, s: 0.17, discRadius: 90, epsilon: 0.4, maxOrder: 2 } );
}

function SameImages( a, b, what )
{
   assert.equal( a.length, b.length, what );
   for ( let k = 0; k < a.length; ++k )
   {
      ArrayIdentical( a[k].index, b[k].index, what + ": index " + k );
      ArrayIdentical( a[k].value, b[k].value, what + ": value " + k );
   }
}

Test( "rendersKey (D412): two inputs that differ in a bit have two keys; a function has none", () =>
{
   const list = [ 0, -0, 1, 1 + Number.EPSILON, NaN, Infinity, -Infinity, "1", "", null, undefined, true, [ 1, 2 ], [ 12 ], [ [ 1 ], 2 ], { a: 1 }, { a: 1, b: 2 }, { b: 1 },
                  { a: -0 }, { a: 0 }, { a: undefined }, {}, [], new Float64Array( [ 0.1 ] ), new Float64Array( [ 0.1 + 1e-17, 0.3 ] ) ];
   const keys = list.map( Key );
   assert.equal( new Set( keys ).size, list.length, JSON.stringify( keys ) );
   assert.equal( Key( { a: 1, b: { c: () => 1 } } ), null );
   assert.equal( Key( { a: 0.1 + 0.2 } ), Key( { a: 0.30000000000000004 } ) );
} );

Test( "rendersKept (D412): asked for again, the images are those of a new drawing, whatever the caller did to its list", () =>
{
   const level = Level();
   const star = { x: 640, y: 480, a0: 0.01, b0: -0.02 };
   const options = { edgeWidth: 12, reflections: null };
   const plain = F.MLRRenderLatticeBasisSparse( level.grid.tile, star, Geometry( 1500 ), options );
   const first = F.MLRLatticeRender( level, star, Geometry( 1500 ), options );
   SameImages( first.images, plain.images, "drawn" );
   first.images[0] = { index: new Int32Array( 0 ), value: new Float32Array( 0 ) };
   first.images.discSky = {};
   const again = F.MLRLatticeRender( level, star, Geometry( 1500 ), options );
   assert.equal( level.renders.hits, 1 );
   assert.equal( again.images.discSky, undefined );
   SameImages( again.images, plain.images, "kept" );
   assert.deepEqual( JSON.stringify( again.classes ), JSON.stringify( plain.classes ) );
   // another star, geometry, edge or grid is another image
   F.MLRLatticeRender( level, Object.assign( {}, star, { a0: 0.0100001 } ), Geometry( 1500 ), options );
   F.MLRLatticeRender( level, star, Geometry( 1500.0001 ), options );
   F.MLRLatticeRender( level, star, Geometry( 1500 ), { edgeWidth: 13, reflections: null } );
   const coarse = F.MLRLatticeLevel( { fullWidth: 1280, fullHeight: 960, star: { x: 640, y: 480 }, renders: level.renders }, 16 );
   F.MLRLatticeRender( coarse, star, Geometry( 1500 ), options );
   assert.equal( level.renders.hits, 1 );
   assert.equal( level.renders.map.size, 5 );
} );

Test( "rendersLimit (D412): the bytes kept stay under the limit; the image used longest ago goes first", () =>
{
   const star = { x: 640, y: 480, a0: 0, b0: 0 };
   const options = { edgeWidth: 12 };
   const probe = Level();
   F.MLRLatticeRender( probe, star, Geometry( 1500 ), options );
   const one = probe.renders.bytes;
   assert.ok( one > 0 );
   const level = Level( 2.5*one );
   const Ask = K => F.MLRLatticeRender( level, star, Geometry( K ), options );
   Ask( 1500 );
   Ask( 1501 );
   Ask( 1500 );      // now 1501 is the one used longest ago
   Ask( 1502 );
   assert.equal( level.renders.hits, 1 );
   assert.ok( level.renders.bytes <= level.renders.limit );
   assert.equal( level.renders.map.size, 2 );
   Ask( 1500 );
   assert.equal( level.renders.hits, 2 );
   Ask( 1501 );
   assert.equal( level.renders.hits, 2 );
   // one that is larger than the limit is not kept
   const small = Level( 100 );
   F.MLRLatticeRender( small, star, Geometry( 1500 ), options );
   assert.equal( small.renders.map.size, 0 );
   assert.equal( small.renders.bytes, 0 );
} );

Test( "rendersFit (D412): a whole fit gives the same numbers with the images kept and without", () =>
{
   const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { scale: 24 } ) );
   const maps = F.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 );
   const options = { star: scene.truth.star, focalRatio: scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction,
                     sImgUm: 7.52*scene.scale, pitchUm: 3.76, ghostEdges: [], s: 0.65628/3.76, maxLattices: 1, maxEvaluations: 60 };
   const stores = [];
   const make = F.MLRNewLatticeRenders;
   F.MLRNewLatticeRenders = limit => { const r = make( limit ); stores.push( r ); return r; };
   let kept, drawn;
   try
   {
      kept = F.MLRFitLattice( maps, options );
      drawn = F.MLRFitLattice( maps, Object.assign( { keepRenders: false }, options ) );
   }
   finally
   {
      F.MLRNewLatticeRenders = make;
   }
   assert.equal( stores.length, 1 );
   assert.ok( stores[0].hits > 20, "hits " + stores[0].hits );
   const Text = r => JSON.stringify( r.lattices, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : (Object.is( v, -0 ) ? "-0" : v) );
   assert.ok( kept.lattices.length > 0 );
   assert.equal( Text( kept ), Text( drawn ) );
   assert.equal( kept.evaluations, drawn.evaluations );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRLatticeRenders.test.js - Released 2026-12-29
