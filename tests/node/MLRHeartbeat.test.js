// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRHeartbeat.test.js - Released 2026-11-30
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
 * The core's heartbeat (M10; MLRNumerics.js): the hook the dialog installs
 * to stay responsive during detection and to cancel it.
 *
 * - The hook never changes a result: a pipeline run with a hook installed
 *   is bit-identical to one without.
 * - The hook is called all through a run, with the stage labels the dialog
 *   shows.
 * - A cancel thrown by the hook leaves MLRRunPipeline() as that cancel,
 *   wherever it is thrown: no catch block in the core swallows it. The hook
 *   here throws once only, so a swallowed cancel would let the run finish.
 * - MLRSetHeartbeat() returns the hook it replaced.
 *
 * Scenes at scale 16 (obstructedVanes, windowGhost) keep the runs short.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const HALPHA_S = 0.65628/3.76;
const s_scenes = {};

function Scene( name )
{
   if ( s_scenes[name] === undefined )
      s_scenes[name] = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( name, { scale: 16 } ) );
   return s_scenes[name];
}

/*
 * The train of a scene as a profile gives it (as in MLRPipeline.test.js).
 */
function Options( scene )
{
   const f = scene.scale;
   const mono = scene.channelCount === 1;
   const o = {
      lengthScale: f, factor: 2, pitchUm: 3.76,
      focalRatio: scene.truth.instrument.focalRatio,
      obstruction: scene.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*f,
      outputs: { corrected: true, mask: null, grid: false }
   };
   if ( mono )
   {
      o.s = HALPHA_S;
      o.vanes = { anglesDeg: [ 40.0, 129.5 ] };
   }
   return o;
}

function Run( scene )
{
   return P.MLRRunPipeline( scene.composite, scene.width, scene.height, Options( scene ) );
}

/*
 * A run with a hook that counts its calls and labels, and the stage
 * reports.
 */
function CountedRun( scene )
{
   const calls = { total: 0, labels: {}, stages: [] };
   const previous = P.MLRSetHeartbeat( label =>
   {
      ++calls.total;
      if ( typeof label === "string" )
         calls.labels[label] = (calls.labels[label] || 0) + 1;
   } );
   try
   {
      const o = Options( scene );
      o.progress = ( stage, done, total ) => calls.stages.push( stage );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
      return { result, calls };
   }
   finally
   {
      P.MLRSetHeartbeat( previous );
   }
}

const s_counted = {};

function Counted( name )
{
   if ( s_counted[name] === undefined )
      s_counted[name] = CountedRun( Scene( name ) );
   return s_counted[name];
}

// ----------------------------------------------------------------------------

Test( "MLRSetHeartbeat() installs a hook and returns the one it replaced; no hook is a no-op", () =>
{
   const seen = [];
   P.MLRHeartbeat( "nothing installed" );
   const a = l => seen.push( "a:" + l );
   const b = l => seen.push( "b:" + l );
   assert.equal( P.MLRSetHeartbeat( a ), null );
   P.MLRHeartbeat( "x" );
   assert.equal( P.MLRSetHeartbeat( b ), a );
   P.MLRHeartbeat( "y" );
   P.MLRHeartbeat();
   assert.equal( P.MLRSetHeartbeat( null ), b );
   P.MLRHeartbeat( "z" );
   assert.deepEqual( seen, [ "a:x", "b:y", "b:undefined" ] );
   assert.equal( P.MLRSetHeartbeat( "not a function" ), null );
   P.MLRHeartbeat( "w" );
   assert.equal( seen.length, 3 );
   P.MLRSetHeartbeat( null );
} );

Test( "MLRCancelError() is recognised by MLRIsCancel() and re-thrown by MLRRethrowCancel(); other errors are not", () =>
{
   const c = P.MLRCancelError( "stop" );
   assert.ok( P.MLRIsCancel( c ) );
   assert.equal( c.message, "stop" );
   assert.ok( !P.MLRIsCancel( new Error( "other" ) ) );
   assert.ok( !P.MLRIsCancel( null ) );
   assert.throws( () => P.MLRRethrowCancel( c ), e => e === c );
   P.MLRRethrowCancel( new Error( "other" ) );
} );

for ( const name of [ "obstructedVanes", "windowGhost" ] )
{
   Test( name + ": a run with a hook installed is bit-identical to one without", () =>
   {
      const scene = Scene( name );
      const plain = Run( scene );
      const counted = Counted( name ).result;
      assert.ok( plain.corrected !== null && plain.lattices.length > 0, "the scene has an accepted lattice" );
      for ( let c = 0; c < plain.corrected.length; ++c )
         ArrayIdentical( counted.corrected[c], plain.corrected[c], "corrected channel " + c );
      assert.equal( JSON.stringify( counted.report ), JSON.stringify( plain.report ), "the report" );
   }, { slow: true } );

   Test( name + ": the hook is called through the whole run, with the stage labels", () =>
   {
      const r = Counted( name );
      assert.ok( r.calls.total > 200, "calls " + r.calls.total );
      for ( const label of [ "scan", "refine", "finish" ] )
         assert.ok( r.calls.labels[label] > 0, "label " + label + " (" + JSON.stringify( r.calls.labels ) + ")" );
      for ( const stage of [ "check", "detect", "star", "ghost", "estimate" ] )
         assert.ok( r.calls.stages.indexOf( stage ) >= 0, "stage " + stage + " (" + r.calls.stages.join( " " ) + ")" );
      if ( name === "windowGhost" )
         assert.ok( r.calls.labels.ghost > 0, "the ghost fit is labelled" );
   }, { slow: true } );
}

Test( "a cancel thrown once by the hook, anywhere in a run, ends MLRRunPipeline() as that cancel", () =>
{
   const scene = Scene( "windowGhost" );
   const total = Counted( "windowGhost" ).calls.total;
   const points = [ 1, 0.1, 0.3, 0.5, 0.75, 0.95 ].map( f => Math.max( 1, Math.round( f*total ) ) );
   const outcomes = [];
   for ( const at of points )
   {
      let n = 0;
      let label = "";
      const previous = P.MLRSetHeartbeat( l =>
      {
         if ( typeof l === "string" )
            label = l;
         if ( ++n === at )
            throw P.MLRCancelError( "MLR: test cancel at " + at );
      } );
      let error = null;
      try
      {
         Run( scene );
      }
      catch ( x )
      {
         error = x;
      }
      finally
      {
         P.MLRSetHeartbeat( previous );
      }
      outcomes.push( at + " (" + label + ")" );
      assert.ok( error !== null, "the run finished after a cancel at call " + at + " (" + label + "): it was swallowed" );
      assert.ok( P.MLRIsCancel( error ), "call " + at + ": not the cancel but " + error );
      assert.equal( error.message, "MLR: test cancel at " + at );
   }
   return outcomes.join( ", " );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRHeartbeat.test.js - Released 2026-11-30
