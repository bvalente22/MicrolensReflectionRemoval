// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLREvidence.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.7
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D360 (design 7.72): the reflections of a mono lattice, measured one by
 * one over their own sky, have to add up before it is accepted. The null
 * check of the rule is MLRNoSourceNulls.test.js (400 pictures without a
 * pattern).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const { LEVELS } = require( "../../tools/check-regression.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const RF = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const RR = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRunRecord.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const ENTRY = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) )
                  .scenes.find( e => e.name === "obstructedVanes" );
const HALPHA_S = 0.65628/3.76;

// ----------------------------------------------------------------------------
// One reflection over its own sky
// ----------------------------------------------------------------------------

/*
 * A picture of 60 x 60 cells: noise of 1 from a fixed row of numbers, plus
 * what sky( u, v ) gives (u and v from -1 to 1), and discs of radius 6 as
 * the reflections: { x, y, part, light }.
 */
function Picture( sky, discs )
{
   const W = 60;
   let seed = 12345;
   const Next = () => (seed = (seed*1103515245 + 12345) % 2147483648)/2147483648;
   const y = new Float64Array( W*W );
   for ( let j = 0, q = 0; j < W; ++j )
      for ( let i = 0; i < W; ++i, ++q )
         y[q] = Next() + Next() + Next() + Next() + Next() + Next() + Next() + Next() + Next() + Next() + Next() + Next() - 6 +
                sky( i/30 - 1, j/30 - 1 );
   const out = [];
   for ( const d of discs )
   {
      const r = { x: d.x, y: d.y, part: d.part, index: [], value: [] };
      for ( let j = 0; j < W; ++j )
         for ( let i = 0; i < W; ++i )
            if ( Math.hypot( i - d.x, j - d.y ) <= 6 )
            {
               r.index.push( j*W + i );
               r.value.push( 1 );
               y[j*W + i] += d.light;
            }
      out.push( r );
   }
   const sys = { n: W*W, w: new Float64Array( W*W ).fill( 1 ),
                 level: { grid: { factor: 1, width: W, height: W, n: W*W }, radial: { ring: new Int32Array( W*W ) } } };
   return { sys, y, reflections: { radius: 6, discs: out } };
}

Test( "evidenceSignal: a reflection's light over its own sky, in units of its error; a slope and a round hill of sky give nothing; one mostly outside the frame, one without weight and one covered by others are not measured", () =>
{
   const Signals = ( sky, discs ) =>
   {
      const p = Picture( sky, discs );
      return P.MLRLatticeReflectionSignals( p.sys, p.y, p.reflections );
   };
   const flat = () => 0;
   const lit = Signals( flat, [ { x: 30, y: 30, part: 1, light: 2 } ] );
   assert.equal( lit.length, 1 );
   assert.ok( lit[0] > 8, "a disc of twice the noise: " + lit[0] );
   const hill = ( u, v ) => 40*u - 25*v + 30*(u*u + v*v);
   const same = Signals( hill, [ { x: 30, y: 30, part: 1, light: 2 } ] );
   Near( same[0], lit[0], 1e-6, "the sky's slope and hill are taken off" );
   const none = Signals( hill, [ { x: 30, y: 30, part: 1, light: 0 } ] );
   assert.ok( Math.abs( none[0] ) < 3, "nothing there: " + none[0] );
   assert.equal( Signals( flat, [ { x: 30, y: 30, part: 0.2, light: 2 } ] ).length, 0, "mostly outside the frame" );
   assert.equal( Signals( flat, [ { x: 30, y: 30, part: 1, light: 2 }, { x: 30, y: 30, part: 1, light: 2 } ] ).length, 0, "covered" );
   const p = Picture( flat, [ { x: 30, y: 30, part: 1, light: 2 } ] );
   p.sys.w.fill( 0 );
   assert.equal( P.MLRLatticeReflectionSignals( p.sys, p.y, p.reflections ).length, 0, "without weight" );
} );

// ----------------------------------------------------------------------------
// The words and the levels
// ----------------------------------------------------------------------------

Test( "evidenceNeed: what the list says of a pattern refused for its reflections, after the three tests and before the star", () =>
{
   const three = { z: true, nullRatio: true, sum: true };
   const Need = o => P.MLRPipelineCandidateNeed( Object.assign( { z: 7, score: 4, nullScore: 1, sumZ: 12, evidence: { value: 1.93, count: 9, unit: 3 } }, o ) );
   assert.equal( Need( { acceptance: Object.assign( { evidence: false }, three ) } ),
                 "too few of its reflections show by themselves (1.9; 5 is needed)" );
   assert.equal( Need( { acceptance: Object.assign( { evidence: false }, three ), refused: "noSource" } ),
                 "too few of its reflections show by themselves (1.9; 5 is needed)" );
   assert.equal( Need( { acceptance: Object.assign( { evidence: true }, three ), refused: "noSource" } ), "its star is too faint to cause it" );
   assert.equal( Need( { score: 2, acceptance: { z: true, nullRatio: false, sum: true, evidence: false } } ),
                 "its score is 2.0 times the turned pattern's; 3 is needed" );
} );

Test( "evidenceLevels: every earlier level leaves the rule out, below the caller's own options; the held fits of a refit too", () =>
{
   for ( const level of Object.keys( LEVELS ) )
      assert.equal( P.MLRRegressionOptions( level ).fitOptions.reflectionEvidence, false, level );
   assert.equal( P.MLRRegressionOptions( "d292", { fitOptions: { reflectionEvidence: true } } ).fitOptions.reflectionEvidence, true );
   // D478 (design 7.118): a hand mark's fit judged by its reflections
   for ( const level of Object.keys( LEVELS ) )
      assert.equal( P.MLRRegressionOptions( level ).markedEvidence, false, level );
   assert.equal( P.MLRRegressionOptions( "d292", { markedEvidence: true } ).markedEvidence, true );
   const held = RF.MLRRefitLatticeOptions( { K: 800, s: HALPHA_S, sFixed: true, star: { x: 1, y: 2 } }, {} );
   assert.equal( held.reflectionEvidence, false );
} );

// ----------------------------------------------------------------------------
// A pattern that is there
// ----------------------------------------------------------------------------

Test( "evidenceReal: obstructedVanes at scale 16 is accepted with twice the evidence asked, nothing else of the fit changed; a forced fit and one with a sky under each reflection are not judged by it", () =>
{
   const sc = S.MLRStandardScene( "obstructedVanes", { keepLayers: false, scale: 16 } );
   const maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 2 );
   const Fit = extra => P.MLRFitLattice( maps, Object.assign( {
      star: sc.truth.star, focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction,
      sImgUm: 7.52*sc.scale, pitchUm: 3.76, s: HALPHA_S, vanes: { anglesDeg: [ 40.0, 129.5 ] }, maxLattices: 1 }, extra ) ).lattices[0];
   const L = Fit( {} );
   assert.ok( L.accepted === true && L.acceptance.evidence === true, JSON.stringify( L.acceptance ) );
   assert.ok( L.evidence.value >= 10 && L.evidence.count >= 12, JSON.stringify( L.evidence ) );
   const off = Fit( { reflectionEvidence: false } );
   assert.ok( off.accepted === true && off.evidence === undefined && off.acceptance.evidence === undefined );
   for ( const k of [ "K", "z", "score", "nullScore", "sumZ", "discRadius", "epsilon" ] )
      assert.ok( Object.is( L[k], off[k] ), k );
   for ( const extra of [ { forced: true }, { discSky: true } ] )
      assert.equal( Fit( extra ).evidence, undefined, JSON.stringify( extra ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// A pattern that is not there
// ----------------------------------------------------------------------------

Test( "evidenceFalse: seed 3 without a pattern, the star at a tenth: the three tests accept a pattern at K 1009; its reflections refuse it, nothing is removed, its row stays in the list, the run log has the number, and Enable removes it all the same", () =>
{
   const scene = S.MLRStandardScene( "obstructedVanes", { seed: 3, scale: 8, faintSource: { star: 0.1, gain: 0 } } );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( ENTRY ), properties: [], history: [] };
   const po = Object.assign( T.MLRTestPlanOptions( ENTRY, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
   po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: 8, discSkyRetry: false } );
   const options = T.MLRPlanRun( input, po ).pipeline;
   const Run = o => P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
   const before = Run( Object.assign( {}, options, { fitOptions: Object.assign( {}, options.fitOptions || {}, { reflectionEvidence: false, fitTurn: false } ) } ) );
   const wrong = before.lattices.filter( L => L.accepted );
   assert.equal( wrong.length, 1, "accepted without the rule" );
   Near( wrong[0].K, 1009.5, 2, "its K" );
   const r = Run( options );
   assert.equal( r.lattices.filter( L => L.accepted ).length, 0, "nothing accepted" );
   P.MLRPipelineKeepBase( r );
   P.MLRPipelineNameCandidates( r );
   const rows = P.MLRPipelineListedSources( r );
   assert.ok( rows.length > 0 && rows.every( q => q.used === false ), "no row is used" );
   const row = rows.find( q => q.lattice !== null && q.lattice.acceptance.evidence === false );
   assert.ok( row !== undefined && row.kind === "candidate", "a row for the refused pattern" );
   assert.ok( row.lattice.evidence.value < 5 );
   assert.ok( /^too few of its reflections show by themselves/.test( P.MLRPipelineCandidateNeed( row.lattice ) ) );
   const rec = RR.MLRRunRecordFound( r, null ).lattices.find( q => q.evidence !== null );
   assert.ok( rec !== undefined && rec.accepted === false && rec.evidence < 5, "the run log" );
   const adjust = P.MLRNewAdjust( { forced: [ [ row.x, row.y ] ] } );
   P.MLRPipelineApplyMarked( scene.composite, scene.width, scene.height, r, adjust, options );
   const used = P.MLRPipelineListedSources( r ).filter( q => q.used );
   assert.ok( used.length === 1 && used[0].lattice.forced === true, "Enable" );
}, { slow: true } );

Test( "evidenceTurned (D372): seed 240 without a pattern: three patches of nebula that a turn of 1.4 degrees lines up (with it alone the pattern was accepted); no turn makes a pattern of them", () =>
{
   const scene = S.MLRStandardScene( "obstructedVanes", { seed: 240, scale: 8, faintSource: { star: 1, gain: 0 } } );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( ENTRY ), properties: [], history: [] };
   const po = Object.assign( T.MLRTestPlanOptions( ENTRY, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
   po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: 8, discSkyRetry: false, edgeSearch: false, brightScan: false } );
   const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height, T.MLRPlanRun( input, po ).pipeline );
   assert.equal( r.lattices.filter( L => L.accepted ).length, 0, "nothing accepted" );
   const q = r.lattices.concat( r.located.lattices || [] ).filter( L => L.turn && L.turn.F >= 25 );
   assert.ok( q.length > 0, "a turn was tempting" );
   for ( const L of q )
   {
      console.log( "      K " + L.K.toFixed( 1 ) + ", " + JSON.stringify( L.turn ) + ", " + JSON.stringify( L.evidence ) );
      assert.ok( L.evidence.value < 5 && L.acceptance.evidence === false );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLREvidence.test.js - Released 2026-12-27
