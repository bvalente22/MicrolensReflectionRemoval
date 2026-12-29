// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPlaneRetry.test.js - Released 2026-12-03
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
 * The retry's third step: a sky under each reflection (milestone M11i,
 * design 7.29, D149; the revision 8.16 table of 9.1), through the built
 * pipeline on the obstructed scene's option nebulaSmooth (twelve broad
 * blobs over the frame, none near the star; peak 2e-4):
 *
 *    planeAsk      the default (D150's fallback, discSkyRetry "harder"):
 *                  the step is not run and the line says [Search harder]
 *                  runs it; with [Search harder] it runs, and what it finds
 *                  is the candidate, never accepted; [Remove anyway] takes it
 *
 * and with the step by itself (discSkyRetry true, as built at 67e5638):
 *
 *    planeRetry    the first attempt and steps 1 and 2 accept nothing; step
 *                  3 accepts at a ratio of 8 or more (hard: off, nothing)
 *    planeNever    a scene found before the step never reaches it
 *    planeOne      M11g's nebula: found by the step, one lattice
 *    planeBand     between the rules of 3 and 8: the candidate, its line,
 *                  its outline, and [Remove anyway] takes it with discSky
 *    planeCost     over its time the step is skipped and said so; the call
 *                  behind [Search harder] runs it
 *    planeRefused  M11k's faintSource scene: the step runs after the
 *                  refusal (nothing was accepted), its fit about the star
 *                  is refused too; one entry, no pixel changed, no line of
 *                  its own
 *
 * planeNulls (400 null scenes) is tools/calibrate-second-pass.js planeNulls,
 * run by hand: it takes an hour or more. At 67e5638 it accepted one null
 * through the step (10.58 times), hence the default "harder".
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
// (MLRRefit.js includes the pipeline)
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const D = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLadder.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
const VANES = SPEC.scenes.find( e => e.name === "obstructedVanes" );

// the step by itself, accepted at 8 (67e5638; D150's fallback is the default)
const AUTO = { discSkyRetry: true };

const KEYWORDS = [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ];

// the obstructed scene's options as MLRNebula.test.js runs them
const ENTRIES = [
   { name: "nebulaSmooth", scene: "obstructed", options: { nebulaSmooth: true }, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "nebula", scene: "obstructed", options: { nebula: true }, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "tiltedCoreless", options: {}, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                    fitOptions: { obstructionFromProfile: false } } } },
   // M11k's noSourceRefused scene (MLRNoSource.test.js)
   { name: "faintSource", scene: "obstructedVanes", options: { faintSource: { star: 0.03, gain: 15 } }, keywords: VANES.keywords,
     plan: VANES.plan }
];

const s_scenes = {};
const s_runs = {};

function Entry( name )
{
   return ENTRIES.find( e => e.name === name ) || SPEC.scenes.find( e => e.name === name );
}

function Scene( name )
{
   if ( s_scenes[name] === undefined )
   {
      const entry = Entry( name );
      s_scenes[name] = S.MLRStandardScene( entry.scene || entry.name, entry.options );
   }
   return s_scenes[name];
}

function Plan( name )
{
   const entry = Entry( name );
   const scene = Scene( name );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const o = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: true, mask: null, grid: false } } );
   return T.MLRPlanRun( input, o );
}

/*
 * The pipeline on a scene with extra options (cached by key): { scene, plan,
 * options, result, seconds, skyFits (the fits with discSky it made) }.
 */
function Run( name, extra )
{
   const key = name + "|" + JSON.stringify( extra || {} );
   if ( s_runs[key] === undefined )
   {
      const scene = Scene( name );
      const plan = Plan( name );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      // (the clock times the retry's steps only)
      // (D339: what the retry's step does by itself, without the search by
      // edges, which finds these scenes' patterns first)
      const options = Object.assign( {}, plan.pipeline, { edgeSearch: false }, extra || {}, { maps, clock: () => Date.now() } );
      const fits0 = P.MLRDiscSkyCounters().fits;
      const t0 = Date.now();
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      const seconds = (Date.now() - t0)/1000;
      P.MLRPipelineKeepBase( result );
      s_runs[key] = { scene, plan, options, result, seconds, skyFits: P.MLRDiscSkyCounters().fits - fits0 };
   }
   return s_runs[key];
}

function Truth( scene )
{
   return scene.truth.components.filter( c => c.part === "lattice" )[0];
}

function Accepted( r )
{
   return r.result.lattices.filter( L => L.accepted && L.forced !== true );
}

function Ratio( L )
{
   return L.score/Math.max( L.nullScore, 1e-30 );
}

function Close( L, t, tolK, tolC )
{
   assert.ok( Math.abs( L.K/t.K - 1 ) < tolK, "K " + L.K + " against " + t.K );
   const d = Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y );
   assert.ok( d < tolC, "centre " + d.toFixed( 2 ) + " px off" );
}

function SameRun( a, b, name )
{
   assert.equal( a.result.lattices.length, b.result.lattices.length, name );
   for ( let k = 0; k < a.result.lattices.length; ++k )
      for ( const key of [ "K", "s", "discRadius", "epsilon", "z", "score", "sumZ" ] )
         assert.ok( Object.is( a.result.lattices[k][key], b.result.lattices[k][key] ), name + " " + key );
   for ( let c = 0; c < a.scene.channelCount; ++c )
      assert.ok( Buffer.compare( Buffer.from( new Float32Array( a.result.corrected[c] ).buffer ),
                                 Buffer.from( new Float32Array( b.result.corrected[c] ).buffer ) ) === 0, name + " channel " + c );
}

// ----------------------------------------------------------------------------

Test( "planeAsk: the default (D150's fallback, discSkyRetry \"harder\"): on nebulaSmooth the step is not run and its line says [Search harder] runs it; [Search harder] runs it, and its find is the candidate (never accepted), with its line; [Remove anyway] takes it and removes it", () =>
{
   const r = Run( "nebulaSmooth" );
   const W = r.scene.width;
   const H = r.scene.height;
   const retry = r.result.retry;
   assert.equal( Accepted( r ).length, 0, "nothing accepted" );
   assert.equal( r.skyFits, 0, "no fit with discSky" );
   assert.ok( retry.discSky.ran === false && retry.discSky.ask === true && retry.discSky.estimate > 0, JSON.stringify( retry.discSky ) );
   // M11s (D249): the sum over the stars, the estimate the largest star's
   assert.ok( retry.skipped !== undefined && retry.skipped.ask === true && retry.skipped.seconds >= retry.discSky.estimate - 1e-9 &&
              retry.skipped.seconds <= retry.discSky.estimate*retry.stars.length + 1e-9, JSON.stringify( retry.skipped ) );
   assert.ok( retry.steps.every( s => s.step !== 3 ) );
   assert.ok( /^\[Search harder\] searches again with a finer pass and, when that finds nothing, a longer search with a sky fitted under each reflection \(about \d+ (s|min) in all, longer if a finer pass finds something to refine\); what the longer search finds is shown, not removed\.$/
                 .test( P.MLRDiscSkyStatusLine( r.result.located ) ), P.MLRDiscSkyStatusLine( r.result.located ) );
   // D245: the line quotes [Search harder]'s whole time: the search again
   // (the caller's measure), every star fit's finer pass and the step; M11s
   // (D250): a pass the search ran, or one [Search harder] does not run (a
   // fit factor of 2 cannot be halved), is not added
   const e = P.MLRSearchHarderEstimate( r.result.located, r.seconds );
   const finer = r.result.located.candidates.filter( c => c.secondPass && c.secondPass.tried !== true && c.secondPass.forceable !== false )
                                            .reduce( ( a, c ) => a + c.secondPass.T2, 0 );
   assert.ok( e.model === "work" && Math.abs( e.finer - finer ) < 1e-9 && e.step === retry.skipped.seconds && e.search === r.seconds &&
              Math.abs( e.seconds - (r.seconds + finer + retry.skipped.seconds) ) < 1e-9, JSON.stringify( e ) );
   const longer = " in all, longer if a finer pass finds something to refine)";
   assert.ok( P.MLRDiscSkyStatusLine( r.result.located, r.seconds ).indexOf( "(about " + P.MLRDurationText( e.seconds ) + longer ) > 0,
              P.MLRDiscSkyStatusLine( r.result.located, r.seconds ) );
   assert.ok( P.MLRDiscSkyStatusLine( r.result.located ).indexOf( "(about " + P.MLRDurationText( e.seconds - r.seconds ) + longer ) > 0,
              "without the search's time: " + P.MLRDiscSkyStatusLine( r.result.located ) );
   assert.ok( /^longer search \(a sky under each reflection, only from \[Search harder\], its finds a candidate\): not run, estimated \d+ (s|min) per star$/
                 .test( P.MLRDiscSkyReportLine( r.result.located ) ), P.MLRDiscSkyReportLine( r.result.located ) );
   // [Search harder]
   const h = Run( "nebulaSmooth", { secondPass: "force" } );
   const d = h.result.retry.discSky;
   assert.equal( Accepted( h ).length, 0, "nothing accepted through [Search harder]" );
   assert.equal( h.result.sources.length, 0 );
   assert.ok( d.ran === true && d.ask === true && d.accepted === false && d.band !== null && h.result.retry.skipped === undefined,
              JSON.stringify( d ) );
   const step = h.result.retry.steps.find( s => s.step === 3 );
   assert.ok( step !== undefined && step.accepted === false && step.ratio >= 8, "the fit would pass the rule of 8: " + JSON.stringify( step ) );
   const offer = P.MLRPipelineOfferCandidate( h.result );
   assert.ok( offer !== null && offer.discSkyAsk === true && offer.discSkyBand === true && offer.accepted === false &&
              offer.perChannel.every( pc => !pc.accepted ) && offer.retryStep === 3 && offer.discSky === true, "the candidate" );
   Close( offer, Truth( h.scene ), 0.01, 6 );
   assert.equal( P.MLRDiscSkyStatusLine( h.result.located ), "" );
   assert.ok( /^A longer search found a possible pattern \(score [0-9.]+ times a turned pattern's\)\. What it finds is never removed unasked: the outline shows it\. Enable it in the list of sources if it sits on the reflections\.$/
                 .test( P.MLRDiscSkyCandidateLine( offer ) ), P.MLRDiscSkyCandidateLine( offer ) );
   assert.equal( P.MLRPipelineCandidateNeed( offer ), "what the longer search finds is removed only at your request" );
   assert.ok( /a candidate K [0-9.]+ px, centre \([0-9.]+, [0-9.]+\), not removed unasked$/.test( P.MLRDiscSkyReportLine( h.result.located ) ),
              P.MLRDiscSkyReportLine( h.result.located ) );
   // [Remove anyway]
   const wanted = P.MLRPipelineApplyForced( h.result, P.MLRNewAdjust( { forced: [ [ offer.star.x, offer.star.y ] ] } ), W, H );
   assert.ok( wanted.length === 1 && wanted[0] === offer, "the candidate is forced" );
   const plan = P.MLRPipelineRemovalPlan( h.result.sources, h.result.lattices, W, H, 1, h.options );
   const data = h.scene.composite.map( c => Float32Array.from( c ) );
   const removed = P.MLRApplyRemoval( data, W, H, plan, { skyModels: h.result.located.skyModels } );
   assert.ok( removed.changed > 0, "the pattern removed" );
   console.log( "      [Search harder] estimated " + e.seconds.toFixed( 1 ) + " s in all (search " + e.search.toFixed( 1 ) + ", finer " +
                e.finer.toFixed( 1 ) + ", step " + e.step.toFixed( 1 ) + "), took " + h.seconds.toFixed( 1 ) + " s" );
   console.log( "      not run: estimated " + retry.discSky.estimate.toFixed( 1 ) + " s; [Search harder]: the candidate K " + offer.K.toFixed( 2 ) +
                ", z " + offer.z.toFixed( 2 ) + ", ratio " + Ratio( offer ).toFixed( 2 ) + ", run " + h.seconds.toFixed( 1 ) + " s; forced: " +
                removed.changed + " px" );
}, { slow: true } );

Test( "planeRetry (hard): nebulaSmooth with the step by itself (discSkyRetry true), the first attempt and steps 1 and 2 accept nothing; step 3 accepts at a ratio of 8 or more, K within 1 %, the centre within 6 px, lattice.discSky; with discSkyRetry false nothing", () =>
{
   const r = Run( "nebulaSmooth", AUTO );
   const t = Truth( r.scene );
   const retry = r.result.retry;
   assert.ok( retry !== undefined && retry !== null, "the retry ran" );
   const stars = r.result.located.candidates.filter( c => c.kind === "star" );
   assert.ok( stars.length > 0 && stars.every( c => !c.accepted ), "the first attempt accepts nothing" );
   assert.ok( retry.steps.filter( s => s.step !== 3 ).every( s => !s.accepted ), "steps 1 and 2 accept nothing" );
   const d = retry.discSky;
   assert.ok( d !== undefined && d.ran === true && d.accepted === true, JSON.stringify( d ) );
   assert.ok( d.estimate > 0 && d.estimate <= d.max && d.max === 60 && d.nullRatio === 8, "by itself under its time" );
   assert.equal( retry.skipped, undefined );
   const step = retry.steps.find( s => s.step === 3 && s.accepted );
   assert.ok( step !== undefined && step.discSky === true && step.ratio >= 8, JSON.stringify( retry.steps ) );
   assert.equal( retry.accepted, true );
   const acc = Accepted( r );
   assert.equal( acc.length, 1, "one lattice: " + acc.map( L => L.K ).join( ", " ) );
   const L = acc[0];
   assert.ok( L.discSky === true && L.retryStep === 3 && L.nullRatioRule === 8, "lattice.discSky" );
   assert.ok( Ratio( L ) >= 8, "ratio " + Ratio( L ) );
   Close( L, t, 0.01, 6 );
   assert.ok( r.result.sources.length === 1 && r.result.sources[0].lattices[0] === L );
   assert.ok( r.skyFits >= 1, "fits with discSky: " + r.skyFits );
   assert.equal( P.MLRDiscSkyStatusLine( r.result.located ),
                 "Found by a longer search, with a sky fitted under each reflection. Check the outline against the reflections." );
   assert.ok( /^longer search \(a sky under each reflection, score\/null >= 8\): 1 fit \(z [0-9.]+, ratio [0-9.]+\), accepted$/
                 .test( P.MLRDiscSkyReportLine( r.result.located ) ), P.MLRDiscSkyReportLine( r.result.located ) );
   // the retry's own line says nothing more (the cells only suggested)
   assert.equal( P.MLRRetryStatusLine( r.result.located ), "" );
   // the image corrected
   let changed = 0;
   for ( let q = 0; q < r.scene.composite[0].length; ++q )
      if ( r.result.corrected[0][q] !== r.scene.composite[0][q] )
         ++changed;
   assert.ok( changed > 0, "the pattern removed" );
   // off (M11k's path): nothing, no step 3
   const off = Run( "nebulaSmooth", { discSkyRetry: false } );
   assert.equal( Accepted( off ).length, 0, "off: nothing accepted" );
   assert.ok( off.result.retry === undefined || off.result.retry.discSky === undefined, "off: no step 3" );
   assert.equal( off.skyFits, 0 );
   console.log( "      K " + L.K.toFixed( 2 ) + " (" + t.K.toFixed( 2 ) + "), centre " +
                Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y ).toFixed( 2 ) +
                " px, z " + L.z.toFixed( 2 ) + ", ratio " + Ratio( L ).toFixed( 2 ) + "; the step estimated " +
                d.estimate.toFixed( 1 ) + " s, took " + step.seconds.toFixed( 1 ) + " s; the run " + r.seconds.toFixed( 1 ) +
                " s (off " + off.seconds.toFixed( 1 ) + " s)" );
}, { slow: true } );

Test( "planeNever: scenes found at the first attempt (obstructedVanes, tiltedCoreless) and nebula found at step 2 (nebulaRetryAuto) never reach step 3 (no fit with discSky) and equal the run with discSkyRetry false bit for bit", () =>
{
   for ( const [ name, extra ] of [ [ "obstructedVanes", {} ], [ "tiltedCoreless", {} ], [ "nebula", { nebulaRetryAuto: true } ] ] )
   {
      const a = Run( name, extra );
      const b = Run( name, Object.assign( {}, extra, { discSkyRetry: false } ) );
      assert.ok( Accepted( a ).length > 0, name + ": accepted" );
      assert.equal( a.skyFits, 0, name + ": a fit with discSky" );
      assert.ok( a.result.retry === undefined || (a.result.retry.discSky === undefined && a.result.retry.skipped === undefined),
                 name + ": step 3 considered" );
      assert.ok( a.result.lattices.every( L => L.discSky !== true && L.retryStep !== 3 ), name );
      SameRun( a, b, name );
      assert.equal( P.MLRDiscSkyStatusLine( a.result.located ), "", name );
      assert.equal( P.MLRDiscSkyReportLine( a.result.located ), "", name );
   }
   assert.ok( Run( "nebula", { nebulaRetryAuto: true } ).result.retry.steps.some( s => s.step === 2 && s.accepted ) );
}, { slow: true } );

Test( "planeOne: nebula with the step by itself (M11g's cells only suggested): the step finds the pattern, K within 1 %, the centre within 6 px, and one lattice only (its fit's second, 37 px off at 8.37 times, is not sought)", () =>
{
   const r = Run( "nebula", AUTO );
   const acc = Accepted( r );
   assert.equal( acc.length, 1, "lattices: " + acc.map( L => L.K.toFixed( 2 ) + " (" + Ratio( L ).toFixed( 2 ) + ")" ).join( ", " ) );
   assert.ok( acc[0].retryStep === 3 && acc[0].discSky === true && Ratio( acc[0] ) >= 8 );
   Close( acc[0], Truth( r.scene ), 0.01, 6 );
   console.log( "      K " + acc[0].K.toFixed( 2 ) + ", z " + acc[0].z.toFixed( 2 ) + ", ratio " + Ratio( acc[0] ).toFixed( 2 ) + "; " +
                r.seconds.toFixed( 1 ) + " s" );
}, { slow: true } );

Test( "planeBand: nebulaSmooth with the step by itself and discSkyNullRatio 12: nothing accepted; the step's lattice is the candidate, with its line and its outline; [Remove anyway]'s path takes it with discSky and removes it", () =>
{
   const r = Run( "nebulaSmooth", { discSkyRetry: true, discSkyNullRatio: 12 } );
   const t = Truth( r.scene );
   const W = r.scene.width;
   const H = r.scene.height;
   assert.equal( Accepted( r ).length, 0, "nothing accepted" );
   assert.equal( r.result.sources.length, 0 );
   const d = r.result.retry.discSky;
   assert.ok( d.ran === true && d.accepted === false && d.nullRatio === 12 && d.band !== null, JSON.stringify( d ) );
   const offer = P.MLRPipelineOfferCandidate( r.result );
   assert.ok( offer !== null && offer.discSkyBand === true && offer.retryStep === 3 && offer.discSky === true,
              "the step's lattice is the candidate" );
   assert.ok( Ratio( offer ) >= 3 && Ratio( offer ) < 12, "ratio " + Ratio( offer ) );
   assert.ok( Math.abs( d.band.K - offer.K ) < 1e-9 && Math.abs( d.band.z - offer.z ) < 1e-9, "retry.discSky.band" );
   Close( offer, t, 0.01, 6 );
   // the lines: the step's own says nothing (the candidate's line does)
   assert.equal( P.MLRDiscSkyStatusLine( r.result.located ), "" );
   assert.ok( /^A longer search found a possible pattern \(score [0-9.]+ times a turned pattern's; 12 is needed to remove it unasked\)\. The outline shows it\. Enable it in the list of sources if it sits on the reflections\.$/
                 .test( P.MLRDiscSkyCandidateLine( offer ) ), P.MLRDiscSkyCandidateLine( offer ) );
   assert.ok( /; 12 is needed$/.test( P.MLRPipelineCandidateNeed( offer ) ), P.MLRPipelineCandidateNeed( offer ) );
   assert.ok( /a candidate K [0-9.]+ px, centre \([0-9.]+, [0-9.]+\), not removed unasked$/.test( P.MLRDiscSkyReportLine( r.result.located ) ),
              P.MLRDiscSkyReportLine( r.result.located ) );
   // the outline the preview draws: each first-order disc where the
   // truth's is (within a tenth of its radius)
   const outline = D.MLRLatticeOutline( offer, W, H );
   const first = outline.rims.filter( q => q.copy === 0 && Math.abs( q.m ) + Math.abs( q.n ) === 1 );
   assert.ok( first.length >= 2, first.length + " first-order rims" );
   const g = D.MLRLatticeGeometry( t );
   const star = r.scene.truth.star;
   const st = D.MLRStarForPatternCentre( star.x, star.y, t.patternCentre.x, t.patternCentre.y, t.K );
   for ( const rim of first )
   {
      let x = 0;
      let y = 0;
      const n = rim.points.length/2 - 1;
      for ( let k = 0; k < n; ++k )
      {
         x += rim.points[2*k]/n;
         y += rim.points[2*k + 1]/n;
      }
      const p = D.MLROrderPosition( rim.m, rim.n, g, st.a0, st.b0 );
      const e = Math.hypot( x - (star.x + p.x), y - (star.y + p.y) );
      assert.ok( e < 0.1*t.discRadius, "(" + rim.m + "," + rim.n + ") " + e.toFixed( 2 ) + " px from the truth's" );
   }
   // [Remove anyway] at the candidate's star
   const wanted = P.MLRPipelineApplyForced( r.result, P.MLRNewAdjust( { forced: [ [ offer.star.x, offer.star.y ] ] } ), W, H );
   assert.ok( wanted.length === 1 && wanted[0] === offer, "the candidate is forced" );
   assert.ok( r.result.sources.length === 1 && r.result.sources[0].lattices[0].discSky === true );
   const plan = P.MLRPipelineRemovalPlan( r.result.sources, r.result.lattices, W, H, 1, r.options );
   const data = r.scene.composite.map( c => Float32Array.from( c ) );
   const removed = P.MLRApplyRemoval( data, W, H, plan, { skyModels: r.result.located.skyModels } );
   assert.ok( removed.changed > 0, "the pattern removed" );
   assert.equal( P.MLRPipelineOfferCandidate( r.result ) === offer, false, "no longer offered once forced" );
   P.MLRPipelineApplyForced( r.result, P.MLRNewAdjust( {} ), W, H );
   assert.equal( r.result.sources.length, 0, "Do not remove: back to the candidate" );
   assert.equal( P.MLRPipelineOfferCandidate( r.result ), offer );
   console.log( "      the candidate: K " + offer.K.toFixed( 2 ) + ", z " + offer.z.toFixed( 2 ) + ", ratio " + Ratio( offer ).toFixed( 2 ) +
                "; " + first.length + " first-order rims; forced: " + removed.changed + " px" );
}, { slow: true } );

Test( "planeCost: nebulaSmooth with the step by itself and discSkyMaxSeconds 0: the step is skipped, retry.skipped holds the estimate and the status line says so; secondPass \"force\" ([Search harder]) runs it and accepts", () =>
{
   const r = Run( "nebulaSmooth", { discSkyRetry: true, discSkyMaxSeconds: 0 } );
   const retry = r.result.retry;
   assert.equal( Accepted( r ).length, 0, "nothing accepted" );
   assert.equal( r.skyFits, 0, "no fit with discSky" );
   assert.ok( retry.discSky.ran === false && retry.discSky.estimate > 0, JSON.stringify( retry.discSky ) );
   // M11s (D249): the sum over the stars, the estimate the largest star's
   assert.ok( retry.skipped !== undefined && retry.skipped.max === 0 && retry.skipped.seconds >= retry.discSky.estimate - 1e-9 &&
              retry.skipped.seconds <= retry.discSky.estimate*retry.stars.length + 1e-9, JSON.stringify( retry.skipped ) );
   assert.ok( retry.steps.every( s => s.step !== 3 ) );
   assert.ok( /^A longer search with a sky fitted under each reflection was not run \(about \d+ (s|min)\)\. \[Search harder\] runs it\.$/
                 .test( P.MLRDiscSkyStatusLine( r.result.located ) ), P.MLRDiscSkyStatusLine( r.result.located ) );
   assert.ok( /^longer search \(a sky under each reflection, score\/null >= 8\): not run, estimated \d+ (s|min) per star \(0 s at most\)$/
                 .test( P.MLRDiscSkyReportLine( r.result.located ) ), P.MLRDiscSkyReportLine( r.result.located ) );
   assert.equal( P.MLRDurationText( 42.4 ), "42 s" );
   assert.equal( P.MLRDurationText( 240 ), "4 min" );
   // [Search harder]: the finer pass forced, and the step whatever its time
   const h = Run( "nebulaSmooth", { discSkyRetry: true, discSkyMaxSeconds: 0, secondPass: "force" } );
   const L = Accepted( h ).find( q => q.retryStep === 3 );
   assert.ok( L !== undefined && L.discSky === true, "accepted by step 3: " + JSON.stringify( h.result.retry ) );
   assert.ok( h.result.retry.discSky.ran === true && h.result.retry.skipped === undefined );
   Close( L, Truth( h.scene ), 0.01, 6 );
   console.log( "      skipped: estimated " + retry.discSky.estimate.toFixed( 1 ) + " s; forced: K " + L.K.toFixed( 2 ) + ", ratio " +
                Ratio( L ).toFixed( 2 ) + ", run " + h.seconds.toFixed( 1 ) + " s" );
}, { slow: true } );

Test( "planeRefused: faintSource with no blind search (M11k's refused pattern), the step by itself: the step runs, its fit about the star is refused too; nothing accepted, one entry, no pixel changed; the step has no status line of its own and its report line says so", () =>
{
   const r = Run( "faintSource", { blindFits: 0, discSkyRetry: true } );
   const res = r.result;
   const retry = res.retry;
   assert.ok( retry !== undefined && retry.discSky !== undefined && retry.discSky.ran === true, "the step ran" );
   const steps = retry.steps.filter( e => e.step === 3 );
   assert.ok( steps.length >= 1 && steps.every( e => e.accepted === false ), JSON.stringify( retry.steps ) );
   assert.ok( steps.some( e => e.refused === "noSource" ), "the step's fit refused: " + JSON.stringify( steps ) );
   assert.equal( retry.discSky.accepted, false );
   assert.equal( res.lattices.length, 0, "nothing accepted" );
   assert.equal( res.sources.length, 0 );
   assert.equal( res.removal.changed, 0, "no pixel changed" );
   assert.equal( res.noSource.length, 1, "one entry for the star" );
   assert.ok( res.located.noSourceTested >= 2, "the first fit and the step's" );
   assert.equal( P.MLRDiscSkyStatusLine( res.located ), "", "no line of its own" );
   const offer = P.MLRPipelineOfferCandidate( res );
   assert.equal( P.MLRNoSourceStatusLines( res, offer ).length, 1, "the refusal's line" );
   assert.ok( /the pattern refused: its star is too faint to cause it$/.test( P.MLRDiscSkyReportLine( res.located ) ),
              P.MLRDiscSkyReportLine( res.located ) );
   console.log( "      steps " + JSON.stringify( retry.steps.map( e => [ e.step, +e.z.toFixed( 2 ), (e.ratio !== undefined) ? +e.ratio.toFixed( 2 ) : null,
                                                                      e.accepted, e.refused || null ] ) ) +
                "; entry z " + res.noSource[0].z.toFixed( 2 ) + "; " + r.seconds.toFixed( 1 ) + " s" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRPlaneRetry.test.js - Released 2026-12-03
