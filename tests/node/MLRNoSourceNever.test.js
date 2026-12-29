// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNoSourceNever.test.js - Released 2026-12-03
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
 * noSourceNever (milestone M11k, design 9.1's revision 8.18 table): on
 * every scene of tools/check-regression.js, on tiltedCoreless, ghostDonut,
 * tiltWide, twoSources, offFrame, starless, starlessMaster and
 * starlessMasterStar, and on faintSource at star 0.05 and gain 8 (the flux
 * check passes), the rule "a pattern needs a source" is never evaluated
 * (noSourceTested 0) and the result is bit for bit as with needSource
 * false. Slow: two pipeline runs a scene (about ten minutes in all).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const Regression = require( "../../tools/check-regression.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;

const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
const HALPHA_S = 0.65628/3.76;

/*
 * The options of a scene of tools/check-regression.js: its plan, as that
 * tool makes it.
 */
function PlanOptions( entry, scene )
{
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const po = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
   if ( entry.focalRatio === null )
      delete po.focalRatio;
   const plan = T.MLRPlanRun( input, po );
   assert.ok( plan.ready, entry.name + ": the plan is ready" );
   return plan.pipeline;
}

/*
 * The options the other test files give a scene: MLRPipeline.test.js's
 * (tiltedCoreless, twoSources, offFrame, starless), MLRSourceEstimate's
 * (tiltWide, starlessMaster, starlessMasterStar), MLRGhostFit's
 * (ghostDonut).
 */
function TrainOptions( name, scene )
{
   const f = scene.scale;
   const mono = scene.channelCount === 1;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: scene.truth.instrument.focalRatio,
               obstruction: scene.truth.instrument.obstruction, sImgUm: (mono ? 7.52 : 3.76)*f,
               outputs: { corrected: false, mask: null } };
   if ( mono )
   {
      o.s = HALPHA_S;
      o.vanes = { anglesDeg: [ 40.0, 129.5 ] };
   }
   if ( name === "tiltedCoreless" )
      Object.assign( o, { sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                          fitOptions: { obstructionFromProfile: false } } );
   if ( name === "offFrame" )
   {
      const m = 400/f;
      o.sensorFrame = { x0: -m, y0: -m, x1: scene.width - 1 + m, y1: scene.height - 1 + m };
      o.sensorOrigin = { x: m, y: m };
   }
   if ( name === "tiltWide" || /^starlessMaster/.test( name ) )
   {
      const rcos = /^starlessMaster/.test( name );
      Object.assign( o, { s: HALPHA_S, sImgUm: (rcos ? 3.76 : 7.52)*f, fitDistortion: false,
                          vanes: { anglesDeg: rcos ? [ 40.8, 130.65 ] : [ 40.0, 129.5 ] } } );
      if ( name === "tiltWide" )
         o.fitGhost = false;
   }
   if ( name === "ghostDonut" )
      Object.assign( o, { sImgUm: 3.76*f, pitchUm: 3.76*f, fitDistortion: false, s: HALPHA_S, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                          fitOptions: { fitEdgeProfile: false, discObliquity: false, fitReflectorTilt: false, vaneMode: "m9",
                                        acceptRefinedPupil: false } } );
   return o;
}

/*
 * One run: the located result as text (every number in full), the report,
 * the corrected channels as check-regression.js makes them.
 */
function RunOnce( scene, options, needSource )
{
   const W = scene.width;
   const H = scene.height;
   const o = Object.assign( {}, options, { needSource, maps: P.MLRBuildMaps( scene.composite, W, H, options.factor ) } );
   const result = P.MLRRunPipeline( scene.composite, W, H, o );
   const plan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, scene.channelCount, o );
   const removed = P.MLRApplyRemoval( scene.composite, W, H, plan, { skyModels: result.located.skyModels } );
   const Lat = L => [ L.K, L.s, L.discRadius, L.epsilon, L.z, L.score, L.nullScore, L.sumZ, L.accepted,
                      (L.patternCentre !== undefined && L.patternCentre !== null) ? [ L.patternCentre.x, L.patternCentre.y ] : null ];
   const loc = result.located;
   const text = JSON.stringify( {
      sources: result.sources.map( s => [ s.id, s.method, s.x, s.y, s.note, s.lattices.map( Lat ) ] ),
      all: result.allLattices.map( Lat ),
      candidates: (loc.candidates || []).map( c => [ c.kind, c.x, c.y, c.accepted, c.rejected || null ] ),
      retry: (result.retry !== undefined && result.retry !== null) ? [ result.retry.accepted, result.retry.steps ] : null,
      report: result.report, warnings: result.warnings } );
   return { tested: loc.noSourceTested, refused: (result.noSource || []).length, text, channels: removed.channels, changed: removed.changed };
}

function Same( name, scene, options )
{
   const t0 = process.hrtime.bigint();
   const on = RunOnce( scene, options, true );
   const off = RunOnce( scene, options, false );
   assert.equal( on.tested, 0, name + ": the rule's test is not evaluated" );
   assert.equal( on.refused, 0, name + ": nothing refused" );
   assert.equal( on.text, off.text, name + ": the result as with needSource false" );
   for ( let c = 0; c < on.channels.length; ++c )
   {
      const a = on.channels[c];
      const b = off.channels[c];
      assert.equal( a.length, b.length );
      for ( let i = 0; i < a.length; ++i )
         if ( !Object.is( a[i], b[i] ) )
            assert.fail( name + ": corrected channel " + c + " differs at " + i );
   }
   return name + " " + on.changed + " px [" + (Number( process.hrtime.bigint() - t0 )/1e9).toFixed( 1 ) + " s]";
}

// ----------------------------------------------------------------------------

Test( "noSourceNever: the scenes of tools/check-regression.js (but faintSource, noSourceRefused's): the rule's test is not evaluated; bit for bit as with needSource false", () =>
{
   const notes = [];
   for ( const name of Regression.LEVELS.m11j.scenes.filter( n => n !== "faintSource" ) )
   {
      const entry = SPEC.scenes.find( e => e.name === name ) || Regression.EXTRA_SCENES.find( e => e.name === name );
      const scene = S.MLRStandardScene( entry.scene || entry.name, entry.options );
      notes.push( Same( name, scene, PlanOptions( entry, scene ) ) );
   }
   console.log( "      " + notes.join( "; " ) );
}, { slow: true } );

Test( "noSourceNever: tiltedCoreless, ghostDonut, tiltWide, twoSources, offFrame and starless (scale 16), starlessMaster, starlessMasterStar, with the options of their own test files: not evaluated; bit for bit", () =>
{
   const notes = [];
   for ( const [ name, options ] of [ [ "tiltedCoreless", {} ], [ "ghostDonut", {} ], [ "tiltWide", {} ], [ "twoSources", {} ],
                                      [ "offFrame", { scale: 16 } ], [ "starless", { scale: 16 } ], [ "starlessMaster", {} ],
                                      [ "starlessMasterStar", {} ] ] )
   {
      const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( name, options ) );
      notes.push( Same( name, scene, TrainOptions( name, scene ) ) );
   }
   console.log( "      " + notes.join( "; " ) );
}, { slow: true } );

Test( "noSourceNever: faintSource at star 0.05 and gain 8 (the flux check passes, at 1.3): not evaluated; bit for bit", () =>
{
   const entry = SPEC.scenes.find( e => e.name === "obstructedVanes" );
   const scene = S.MLRStandardScene( "obstructedVanes", { faintSource: { star: 0.05, gain: 8 } } );
   const options = PlanOptions( entry, scene );
   const W = scene.width;
   const H = scene.height;
   const r = P.MLRRunPipeline( scene.composite, W, H, Object.assign( {}, options, { maps: P.MLRBuildMaps( scene.composite, W, H, options.factor ) } ) );
   const src = r.sources.find( s => s.method === "star" );
   assert.ok( src !== undefined && src.fluxCheck !== undefined && src.fluxCheck.ratio < 2, "the star's flux check passes" );
   console.log( "      flux ratio " + src.fluxCheck.ratio.toFixed( 2 ) + "; " + Same( "faintSource 0.05/8", scene, options ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRNoSourceNever.test.js - Released 2026-12-03
