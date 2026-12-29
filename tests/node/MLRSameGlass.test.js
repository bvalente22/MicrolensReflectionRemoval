// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRSameGlass.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.2
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Two patterns in one mono image (design 7.60): both are removed (D345), and
 * one that contradicts the pattern of a clearly brighter star is neither
 * taken nor offered (D346).
 *
 * The scene is twoSources with the second star's own pattern left out and one
 * of another glass put in its place: 1.25 times as far apart, discs 1.5 times
 * as large. The second star's halo is 0.45 or 0.35 of the first one's, which
 * is just over and just under half of its light. Without the blind search and
 * the second pass, which have no part in this.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const SCALE = 8;

function Image( level )
{
   const first = S.MLRSyntheticSceneSpec( "twoSources", { scale: SCALE } );
   const other = S.MLRSyntheticSceneSpec( "twoSources", { scale: SCALE } );
   const star = first.companions[0];
   star.amplitudeScale = 0;
   star.halo.level = level*first.star.halo.level;
   other.star.x = star.x;
   other.star.y = star.y;
   other.star.halo.level = star.halo.level;
   other.tilt = Object.assign( {}, star.tilt );
   other.companions = [];
   const glass = other.reflectors[0];
   glass.R0 *= 1.25;
   glass.hMm *= 1.25;
   glass.lattice.S *= 1.25;
   glass.lattice.discRadiusOverride *= 1.5;
   other.amplitudes.filter.lattice = other.amplitudes.filter.lattice.map( q => q.map( v => 1.5*v ) );
   const a = S.MLRSyntheticScene( first );
   const b = S.MLRSyntheticScene( other );
   return { width: a.width, height: a.height, data: Float32Array.from( a.composite[0], ( v, i ) => v + b.artifact[0][i] ) };
}

function Run( level, options )
{
   const image = Image( level );
   return P.MLRRunPipeline( [ image.data ], image.width, image.height, Object.assign( {
      factor: 1, lengthScale: SCALE, focalRatio: 6.8, s: 0.1745, sImgUm: 7.52*SCALE, pitchUm: 3.76, obstruction: 0.39,
      vanes: { anglesDeg: [ 40, 129.5 ] }, outputs: { corrected: false }, blindFits: 0, secondPass: "off" }, options || {} ) );
}

const Channels = s => Array.from( s.lattices[0].perChannel, p => p.accepted );

Test( "D345: two patterns in a mono image: both refitted together, the channel of both is removed, nothing is left to offer", () =>
{
   const r = Run( 0.45 );
   assert.equal( r.sources.length, 2 );
   for ( const s of r.sources )
   {
      assert.ok( s.method === "star" && s.joint === true, s.id + ": " + s.method );
      assert.deepEqual( Channels( s ), [ true ], s.id );
   }
   assert.equal( P.MLRPipelineOfferCandidate( r ), null );
}, { slow: true } );

Test( "D345 switched off (jointFollows false): the second pattern is found but its channel is not removed, as in 1.0.2", () =>
{
   const r = Run( 0.45, { jointFollows: false } );
   assert.equal( r.sources.length, 2 );
   assert.deepEqual( Channels( r.sources[1] ), [ false ] );
   assert.ok( P.MLRPipelineOfferCandidate( r ) !== null );
}, { slow: true } );

Test( "D346: a pattern of another size about a star with under half the light of the first is refused, and not offered", () =>
{
   const r = Run( 0.35 );
   assert.equal( r.sources.length, 1 );
   assert.deepEqual( Channels( r.sources[0] ), [ true ] );
   const refused = r.allLattices.filter( L => L.refused === "otherGlass" );
   assert.equal( refused.length, 1 );
   assert.equal( refused[0].otherGlass, r.sources[0].id );
   assert.ok( refused[0].accepted === false && refused[0].perChannel.every( p => p.accepted === false ) );
   assert.ok( refused[0].discRadius > 1.25*r.sources[0].lattices[0].discRadius );
   assert.equal( P.MLRPipelineOfferCandidate( r ), null );
}, { slow: true } );

Test( "D346 switched off (sameSurfaces false): the same pattern is taken as a second source", () =>
{
   const r = Run( 0.35, { sameSurfaces: false } );
   assert.equal( r.sources.length, 2 );
   assert.ok( !r.allLattices.some( L => L.refused === "otherGlass" ) );
}, { slow: true } );

Test( "D345, D346: every regression level runs without them", () =>
{
   for ( const level of [ "m9", "m10c", "d292" ] )
   {
      const o = P.MLRRegressionOptions( level );
      assert.ok( o.jointFollows === false && o.sameSurfaces === false, level );
   }
} );

// ----------------------------------------------------------------------------
// EOF MLRSameGlass.test.js - Released 2026-12-26
