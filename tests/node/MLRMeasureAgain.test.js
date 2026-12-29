// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMeasureAgain.test.js - Released 2026-12-28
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
 * D392 (design 7.84): MLRMeasureAgain(), a detected pattern measured again on
 * the image less another nebula. The nebula that took a share of the
 * reflections with it is made here by hand: that share of the pattern itself.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;

let s_scene = null;

function Scene()
{
   if ( s_scene === null )
      s_scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: true } );
   return s_scene;
}

/*
 * The scene with a share of its pattern taken off, and the pipeline on it.
 */
function Found( share )
{
   const scene = Scene();
   const f = scene.scale;
   const options = { lengthScale: f, factor: 2, pitchUm: 3.76*f, focalRatio: scene.truth.instrument.focalRatio,
                     obstruction: scene.truth.instrument.obstruction, s: 0.6563/3.76, sImgUm: 7.52*f, vanes: { anglesDeg: [ 40, 129.5 ] } };
   const channels = scene.composite.map( ( X, c ) => X.map( ( v, q ) => v - share*scene.latticeArtifact[c][q] ) );
   const maps = R.MLRBuildMaps( channels, scene.width, scene.height, 2 );
   const run = R.MLRRunPipeline( channels, scene.width, scene.height, Object.assign( {}, options, { maps } ) );
   return { scene, options, channels, maps, run };
}

const Text = ( key, v ) => (ArrayBuffer.isView( v ) ? Array.from( v ) : ((v instanceof Map) ? Array.from( v ) : v));

/*
 * What a detection holds of its patterns, all of it, as text.
 */
function Held( run )
{
   return JSON.stringify( run.sources, Text );
}

function Light( L )
{
   return L.amplitudes.reduce( ( s, v ) => s + v, 0 );
}

Test( "on the same image nothing changes: not the light, not a place, not the brightness inside the reflections", () =>
{
   const d = Found( 0 );
   const L = d.run.sources[0].lattices[0];
   const before = JSON.parse( Held( d.run ) )[0];
   const r = R.MLRMeasureAgain( d.channels, d.scene.width, d.scene.height, d.run, d.maps, d.options );
   assert.equal( r.ok, true );
   assert.deepEqual( Array.from( r.light ), [ 1 ] );
   assert.equal( d.run.sources[0].lattices[0], L, "changed in place" );
   const after = JSON.parse( Held( d.run ) )[0];
   for ( const key of Object.keys( before.lattices[0] ) )
      if ( ![ "perChannel" ].includes( key ) )
         assert.deepEqual( after.lattices[0][key], before.lattices[0][key], key );
   ArrayIdentical( after.lattices[0].perChannel[0].amplitudes, before.lattices[0].perChannel[0].amplitudes, "amplitudes" );
}, { slow: true } );

Test( "a pattern of which the nebula took a quarter comes back to its light, every class of it, with its place held", () =>
{
   const d = Found( 0.25 );
   const L = d.run.sources[0].lattices[0];
   assert.ok( L !== undefined && L.accepted, "found" );
   const place = JSON.stringify( [ L.patternCentre, L.K, L.discRadius, L.epsilon, L.theta ] );
   const dim = Light( L );
   const whole = Light( Found( 0 ).run.sources[0].lattices[0] );
   const maps = R.MLRBuildMaps( d.scene.composite, d.scene.width, d.scene.height, 2 );
   const r = R.MLRMeasureAgain( d.scene.composite, d.scene.width, d.scene.height, d.run, maps, d.options );
   console.log( "      light " + (dim/whole).toFixed( 3 ) + " of the whole, measured again " + (Light( L )/whole).toFixed( 3 ) );
   assert.equal( r.ok, true );
   assert.ok( dim/whole < 0.8, "the first measurement is too faint" );
   assert.ok( Math.abs( Light( L )/whole - 1 ) < 0.02, "measured again: " + Light( L )/whole );
   assert.ok( Math.abs( r.light[0]*dim/Light( L ) - 1 ) < 1e-9 );
   assert.equal( JSON.stringify( [ L.patternCentre, L.K, L.discRadius, L.epsilon, L.theta ] ), place );
   assert.equal( d.run.located.maps, maps, "the maps go with it" );
   assert.equal( d.run.report.length, d.run.sources.length );
}, { slow: true } );

Test( "an image that does not belong to the pattern changes nothing", () =>
{
   const d = Found( 0 );
   const before = Held( d.run );
   const located = Object.assign( {}, d.run.located );
   const other = d.scene.composite.map( ( X, c ) => X.map( ( v, q ) => v - 0.8*d.scene.latticeArtifact[c][q] ) );
   const r = R.MLRMeasureAgain( other, d.scene.width, d.scene.height, d.run, R.MLRBuildMaps( other, d.scene.width, d.scene.height, 2 ), d.options );
   assert.equal( r.ok, false );
   assert.ok( r.light[0] < 0.5, "light " + r.light[0] );
   assert.equal( Held( d.run ), before );
   for ( const key of Object.keys( located ) )
      assert.equal( d.run.located[key], located[key], key );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRMeasureAgain.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
