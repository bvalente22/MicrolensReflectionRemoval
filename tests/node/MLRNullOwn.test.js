// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNullOwn.test.js - Released 2026-12-06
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
 * The acceptance in colour images (milestone M11t; design 7.37, D254 to
 * D258; 9.1's revision 8.26 table): in the decorrelated mode a lattice that
 * passes the three tests and is not forced is judged against the turned
 * lattices each solved on weights of its own (nullSeed35, planeSeed43,
 * colourPositive) and needs a channel that passes its own test
 * (planeSeed84); mono, forced lattices and the split halves are untouched
 * (monoUntouched, forcedUntouched, halvesWithoutOwn); the candidate lines
 * and the run log (needLines, offerRefused); the level m11s
 * (regressionM11s; the check itself is tools/check-regression.js m11s).
 * "Hard" tests fail under MLRRegressionOptions( "m11s" ) (both options
 * false).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const { LEVELS } = require( "../../tools/check-regression.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const RR = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRunRecord.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

// the two options off: the acceptance of M11s
const OFF = { nullOwnWeights: false, needChannel: false };
// (D292, D293: and two more, first, in every level)
const OFF_LEVEL = Object.assign( { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false }, OFF );
const HALPHA_S = 0.65628/3.76;

/*
 * Every value of two results the same to the last bit (Object.is on
 * numbers, typed arrays element by element), functions and the keys in
 * skip (at any depth) left out; returns the first difference's path, or
 * null.
 */
function FirstDifference( a, b, where, seen, skip )
{
   if ( typeof a === "function" && typeof b === "function" )
      return null;
   if ( typeof a !== "object" || a === null || typeof b !== "object" || b === null )
      return Object.is( a, b ) ? null : where + ": " + String( a ) + " vs " + String( b );
   if ( seen.has( a ) )
      return (seen.get( a ) === b) ? null : where + ": shared differently";
   seen.set( a, b );
   if ( ArrayBuffer.isView( a ) || Array.isArray( a ) )
   {
      if ( a.length !== b.length )
         return where + ": length " + a.length + " vs " + b.length;
      for ( let i = 0; i < a.length; ++i )
      {
         const d = FirstDifference( a[i], b[i], where + "[" + i + "]", seen, skip );
         if ( d !== null )
            return d;
      }
      return null;
   }
   const keys = Object.keys( a ).filter( k => skip.indexOf( k ) < 0 );
   const other = Object.keys( b ).filter( k => skip.indexOf( k ) < 0 );
   if ( keys.join( "," ) !== other.join( "," ) )
      return where + ": keys " + keys.join( "," ) + " vs " + other.join( "," );
   for ( const k of keys )
   {
      const d = FirstDifference( a[k], b[k], where + "." + k, seen, skip );
      if ( d !== null )
         return d;
   }
   return null;
}

/*
 * A channel's margin to its own test (R44): the smallest of templateZ / 5,
 * template score / (3 x its turned templates' score) and template amplitude
 * / (5 x their rms); the channel passes at 1.
 */
function Margin( pc )
{
   return Math.min( pc.templateZ/5, (pc.nullScore > 0) ? pc.templateScore/(3*pc.nullScore) : Infinity,
                    (pc.templateNullRms > 0) ? pc.templateScale/(5*pc.templateNullRms) : Infinity );
}

// the score over the larger of the two nulls (rule (1))
const OwnRatio = L => L.score/Math.max( L.nullScore, L.nullScoreOwn );

const s_cache = {};

// ----------------------------------------------------------------------------
// The null scene of seed 35 without its star
// ----------------------------------------------------------------------------

function Seed35Scene()
{
   if ( s_cache.scene35 === undefined )
   {
      const spec = S.MLRSyntheticSceneSpec( "null", { seed: 35, keepLayers: false } );
      spec.star.halo = Object.assign( {}, spec.star.halo, { level: 0 } );
      spec.star.streaks = [];
      const sc = S.MLRSyntheticScene( spec );
      s_cache.scene35 = sc;
      s_cache.maps35 = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 4 );
   }
   return s_cache.scene35;
}

/*
 * The options of tools/calibrate-second-pass.js's default run for a colour
 * scene without its star (the image flagged starless).
 */
function NullCheckOptions( sc )
{
   return { focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction,
            sImgUm: 3.76*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale, factor: 4, maxSources: 1, blindFits: 1,
            secondPass: "auto", discSkyRetry: false, secondPassCheapSeconds: 1e9, secondPassCheap: true };
}

/*
 * Seed 35's scene through the pipeline with the default run's options
 * (key "rules": at the defaults; "level": under MLRRegressionOptions(
 * "m11s" )), then [Remove anyway] on its offer: { result, options, offer,
 * lattice (the blind lattice of K 1940 px) }.
 */
function Seed35( key )
{
   if ( s_cache[key] === undefined )
   {
      const sc = Seed35Scene();
      let o = Object.assign( NullCheckOptions( sc ), { imageFlagsGiven: { starless: true },
                                                       outputs: { corrected: false, mask: null, grid: false } } );
      if ( key === "level" )
         o = P.MLRRegressionOptions( "m11s", o );
      const options = Object.assign( {}, o, { maps: s_cache.maps35 } );
      const result = P.MLRRunPipeline( sc.composite, sc.width, sc.height, options );
      P.MLRPipelineKeepBase( result );
      const lattice = result.allLattices.find( L => Math.abs( L.K - 1940 ) <= 1 ) || null;
      const offer = P.MLRPipelineOfferCandidate( result );
      const need = (offer !== null) ? P.MLRPipelineCandidateNeed( offer ) : null;
      const found = RR.MLRRunRecordFound( result, null );
      const before = { accepted: result.lattices.filter( L => L.accepted && L.forced !== true ).length,
                       located: result.located.sources.length };
      // [Remove anyway] (adjust.forced, as the session's rebuild runs it)
      const adjust = P.MLRNewAdjust( { forced: [ [ offer.star.x, offer.star.y ] ] } );
      P.MLRPipelineApplyMarked( sc.composite, sc.width, sc.height, result, adjust, options );
      s_cache[key] = { result, options, offer, need, found, before, lattice, adjust };
   }
   return s_cache[key];
}

Test( "nullSeed35 (hard): seed 35's null scene without its star, the default run's options: nothing accepted; the blind lattice (K 1940, z 6.67) passes the three tests, nullOwn false at 2.53 times the larger null, channel false, nullScore as today (3.47 times); under the level it is accepted", () =>
{
   const a = Seed35( "rules" );
   const b = Seed35( "level" );
   assert.ok( a.before.accepted === 0 && a.before.located === 0, "nothing accepted: " + JSON.stringify( a.before ) );
   const L = a.lattice;
   assert.ok( L !== null, "the blind lattice" );
   Near( L.z, 6.67, 0.01, "z" );
   assert.ok( L.acceptance.z === true && L.acceptance.nullRatio === true && L.acceptance.sum === true, JSON.stringify( L.acceptance ) );
   assert.ok( L.acceptance.nullOwn === false && L.acceptance.channel === false && L.accepted === false, JSON.stringify( L.acceptance ) );
   assert.ok( L.nullScoreOwn > L.nullScore, "the null on own weights is the larger" );
   Near( OwnRatio( L ), 2.53, 0.02, "score over the larger null" );
   Near( L.score/L.nullScore, 3.47, 0.01, "score over today's null" );
   assert.ok( L.perChannel.every( pc => pc.accepted === false ) );
   assert.ok( Math.max( ...L.perChannel.map( Margin ) ) < 0.01, "no channel near its test" );
   // under the level: accepted, found but not removed (no channel), as at 23741e0
   const M = b.lattice;
   assert.ok( M !== null && M.accepted === true && b.before.located === 1, "accepted under the level" );
   assert.ok( M.nullScoreOwn === undefined && M.acceptance.nullOwn === undefined && M.acceptance.channel === undefined );
   for ( const k of [ "K", "z", "score", "nullScore", "sumZ" ] )
      assert.ok( Object.is( L[k], M[k] ), k + ": the same fit" );
   console.log( "      seed 35: K " + L.K.toFixed( 1 ) + ", z " + L.z.toFixed( 2 ) + ", " + (L.score/L.nullScore).toFixed( 2 ) +
                " times today's null, " + OwnRatio( L ).toFixed( 3 ) + " on own weights; best channel " +
                Math.max( ...L.perChannel.map( Margin ) ).toFixed( 2 ) );
}, { slow: true } );

Test( "offerRefused: seed 35's refused lattice is the offer, its line says the own-weights null; the run log's record holds nullScoreOwn (null under the level)", () =>
{
   const a = Seed35( "rules" );
   assert.ok( a.offer === a.lattice, "the refused lattice is offered" );
   assert.equal( a.need, "its score is 2.5 times the turned pattern's when each is weighed by itself; 3 is needed" );
   const rec = a.found.lattices.find( q => q.id === a.lattice.id && Math.abs( q.K - 1940 ) <= 1 );
   assert.ok( rec !== undefined && rec.accepted === false );
   assert.ok( Object.is( rec.nullScoreOwn, a.lattice.nullScoreOwn ) && Object.is( rec.nullScore, a.lattice.nullScore ) );
   const keys = Object.keys( rec );
   assert.equal( keys.indexOf( "nullScoreOwn" ), keys.indexOf( "nullScore" ) + 1, "beside nullScore" );
   const b = Seed35( "level" );
   assert.ok( b.found.lattices.every( q => q.nullScoreOwn === null ), "null where the rule did not run" );
   assert.equal( b.need, "it failed the tests after these", "today's line under the level" );
}, { slow: true } );

Test( "forcedUntouched: [Remove anyway] on seed 35's refused lattice removes it as under the level (the same lattice and removal to the last bit); a forced fit runs neither rule; not forced, its seven solves are counted as the fit's work (M11s)", () =>
{
   const a = Seed35( "rules" );
   const b = Seed35( "level" );
   const La = a.result.lattices.find( L => L.forced === true );
   const Lb = b.result.lattices.find( L => L.forced === true );
   // (MLRPipelineApplyMarked() rebuilds the result from copies of the detection)
   assert.ok( La !== undefined && Lb !== undefined && Object.is( La.K, a.lattice.K ) && Object.is( Lb.K, b.lattice.K ),
              "the forced lattice" );
   assert.ok( a.result.lattices.length === 1 && b.result.lattices.length === 1, "one lattice removed" );
   for ( const k of [ "K", "s", "discRadius", "epsilon", "band", "kappa", "edgeWidth", "score", "sumZ" ] )
      assert.ok( Object.is( La[k], Lb[k] ), k );
   const d = FirstDifference( La.perChannel, Lb.perChannel, "perChannel", new Map(), [ "accepted" ] );
   assert.equal( d, null, d );
   assert.equal( FirstDifference( La.amplitudes, Lb.amplitudes, "amplitudes", new Map(), [] ), null );
   // the lattice's removal, the same pixels
   const sc = Seed35Scene();
   const Remove = ( L, result ) => P.MLRApplyRemoval( sc.composite, sc.width, sc.height,
      P.MLRRemovalPlan( [ L ], sc.width, sc.height, sc.channelCount, {} ), { skyModels: result.located.skyModels } ).channels;
   const ca = Remove( La, a.result );
   const cb = Remove( Lb, b.result );
   for ( let c = 0; c < sc.channelCount; ++c )
      assert.equal( FirstDifference( ca[c], cb[c], "channel " + c, new Map(), [] ), null, "channel " + c );
   assert.ok( ca[0].some( ( v, q ) => v !== sc.composite[0][q] ), "the removal changes pixels" );
   // a forced fit (problem.forced) about the same star: neither rule, the same
   // fit to the last bit with the options off (a null ratio of 0.5, so that it
   // passes the three tests and the same fit not forced runs the rules)
   const base = { focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction, sImgUm: 3.76*sc.scale,
                  pitchUm: 3.76*sc.scale, lengthScale: sc.scale, imageFlags: { starless: true }, star: La.star, initial: La,
                  maxEvaluations: 0, maxLattices: 1, seeds: [], aliasTest: false, nullRatio: 0.5, forced: true };
   const on = P.MLRFitLattice( s_cache.maps35, base );
   const off = P.MLRFitLattice( s_cache.maps35, Object.assign( {}, base, OFF ) );
   const F = on.lattices[0];
   assert.ok( F.forced === true && F.nullScoreOwn === undefined && F.acceptance.nullOwn === undefined &&
              F.acceptance.channel === undefined, JSON.stringify( F.acceptance ) );
   assert.ok( F.acceptance.z && F.acceptance.nullRatio && F.acceptance.sum, "it passes the three tests: " + JSON.stringify( F.acceptance ) );
   const e = FirstDifference( on, off, "fit", new Map(), [] );
   assert.equal( e, null, e );
   const freeFit = P.MLRFitLattice( s_cache.maps35, Object.assign( {}, base, { forced: false } ) );
   const free = freeFit.lattices[0];
   assert.ok( typeof free.nullScoreOwn === "number" && free.acceptance.nullOwn !== undefined && free.acceptance.channel !== undefined,
              "not forced, the same fit runs the rules: " + JSON.stringify( free.acceptance ) );
   // M11s's counts (D246): the seven solves are the fit's own work, systems
   // and solves only (the turned bases are the finish's), outside its scan
   const w1 = freeFit.work;
   const w0 = P.MLRFitLattice( s_cache.maps35, Object.assign( {}, base, { forced: false }, OFF ) ).work;
   assert.ok( w1.system > w0.system && w1.solve > w0.solve && w1.basis === w0.basis, JSON.stringify( [ w1, w0 ] ) );
   assert.equal( JSON.stringify( w1.scan ), JSON.stringify( w0.scan ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The null scenes at scale 16 (planeNulls)
// ----------------------------------------------------------------------------

/*
 * The null scene at scale 16 (plain) of a seed through the pipeline as
 * tools/calibrate-second-pass.js planeNulls runs it (the focal ratio on odd
 * seeds; the retry's third step by itself, whatever its estimate), with
 * fitOptions extra over the plan's: { result, lattices (every lattice the
 * fits returned) }.
 */
function PlaneNull( seed, extra, key )
{
   if ( s_cache[key] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === "window" );
      const scene = S.MLRStandardScene( "null", Object.assign( {}, entry.options, { seed, nebula: false, scale: 16 } ) );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords: T.MLRTestKeywords( entry ),
                      properties: [], history: [] };
      const po = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
      po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: 16, discSkyRetry: true, discSkyMaxSeconds: Infinity } );
      if ( seed % 2 !== 1 )
         delete po.focalRatio;
      const plan = T.MLRPlanRun( input, po );
      const options = Object.assign( {}, plan.pipeline, { fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {}, extra || {} ) } );
      const lattices = [];
      const original = P.MLRFitLattice;
      P.MLRFitLattice = function( m, o )
      {
         const r = original.apply( this, arguments );
         for ( const L of r.lattices )
            lattices.push( L );
         return r;
      };
      let result;
      try
      {
         result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      }
      finally
      {
         P.MLRFitLattice = original;
      }
      s_cache[key] = { result, lattices };
   }
   return s_cache[key];
}

const Accepted = r => r.lattices.filter( L => L.accepted && L.forced !== true );

Test( "planeSeed43 (hard): scale 16, plain seed 43 with the focal ratio: nothing accepted at the first attempt nor through the retry; the patch lattice (K 296) has three channels that pass and nullOwn false at 2.94; with nullOwnWeights false it is accepted (the channel rule alone does not refuse it)", () =>
{
   const a = PlaneNull( 43, {}, "plane43" );
   assert.equal( Accepted( a.result ).length, 0, "nothing accepted" );
   assert.ok( a.result.allLattices.every( L => L.accepted !== true || L.forced === true ) );
   const L = a.lattices.find( q => Math.abs( q.K - 296 ) <= 1 && q.acceptance.nullOwn !== undefined );
   assert.ok( L !== undefined, "the patch lattice" );
   assert.ok( L.acceptance.z && L.acceptance.nullRatio && L.acceptance.sum, JSON.stringify( L.acceptance ) );
   assert.ok( L.acceptance.nullOwn === false && L.acceptance.channel === true && L.accepted === false, JSON.stringify( L.acceptance ) );
   Near( OwnRatio( L ), 2.94, 0.02, "score over the larger null" );
   assert.ok( L.perChannel.length === 3 && L.perChannel.every( pc => Margin( pc ) >= 1 ), "three channels pass: " +
              L.perChannel.map( pc => Margin( pc ).toFixed( 2 ) ).join( ", " ) );
   const b = PlaneNull( 43, { nullOwnWeights: false }, "plane43NoOwn" );
   const acc = Accepted( b.result );
   assert.ok( acc.length >= 1 && acc.some( q => Math.abs( q.K - 296 ) <= 1 ), "accepted without the own-weights null" );
   const M = acc.find( q => Math.abs( q.K - 296 ) <= 1 );
   assert.ok( M.acceptance.channel === true && M.acceptance.nullOwn === undefined && M.nullScoreOwn === undefined, JSON.stringify( M.acceptance ) );
   console.log( "      seed 43: " + OwnRatio( L ).toFixed( 3 ) + " on own weights (" + (L.score/L.nullScore).toFixed( 2 ) + " today); channels " +
                L.perChannel.map( pc => Margin( pc ).toFixed( 2 ) ).join( ", " ) );
}, { slow: true } );

Test( "planeSeed84 (hard): scale 16, plain seed 84 without the focal ratio: nothing accepted; the lattice about the star passes the own-weights null (3.27) and has channel false; with needChannel false it is accepted", () =>
{
   const a = PlaneNull( 84, {}, "plane84" );
   assert.equal( Accepted( a.result ).length, 0, "nothing accepted" );
   const L = a.lattices.find( q => q.acceptance.channel === false && q.acceptance.nullOwn === true && q.sourceFitted !== true );
   assert.ok( L !== undefined, "the lattice about the star: " + JSON.stringify( a.lattices.map( q => [ q.K, q.z, q.acceptance ] ) ) );
   Near( OwnRatio( L ), 3.27, 0.02, "score over the larger null" );
   assert.ok( L.accepted === false && L.perChannel.every( pc => pc.accepted === false ) );
   const b = PlaneNull( 84, { needChannel: false }, "plane84NoChannel" );
   const acc = Accepted( b.result );
   assert.ok( acc.some( q => Object.is( q.K, L.K ) ), "accepted without the channel rule: " + JSON.stringify( acc.map( q => q.K ) ) );
   const M = acc.find( q => Object.is( q.K, L.K ) );
   assert.ok( M.acceptance.nullOwn === true && M.acceptance.channel === undefined && M.perChannel.every( pc => pc.accepted === false ),
              "found but not removed, as before M11t" );
   console.log( "      seed 84: K " + L.K.toFixed( 1 ) + ", " + OwnRatio( L ).toFixed( 3 ) + " on own weights; best channel " +
                Math.max( ...L.perChannel.map( Margin ) ).toFixed( 2 ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// True colour lattices
// ----------------------------------------------------------------------------

/*
 * window as tools/check-regression.js runs it (its plan; key "rules" or
 * "level"): { result, maps, plan }.
 */
function Window( key )
{
   const k = "window" + key;
   if ( s_cache[k] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === "window" );
      if ( s_cache.windowScene === undefined )
         s_cache.windowScene = S.MLRStandardScene( "window", Object.assign( {}, entry.options ) );
      const scene = s_cache.windowScene;
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords: T.MLRTestKeywords( entry ),
                      properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } ) );
      let options = plan.pipeline;
      if ( key === "level" )
         // (the two rules alone, as for the starless scene: the level m11s now
         // also leaves out what came after it, D326's and D353's ghosts, which
         // move the edges' feet in the seventh digit)
         options = Object.assign( {}, plan.pipeline, { fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {}, OFF ) } );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, options, { maps } ) );
      s_cache[k] = { result, maps, plan, scene };
   }
   return s_cache[k];
}

/*
 * The starless scene (a lattice, no star) with the default run's options
 * (the image flagged starless): the located result.
 */
function Starless( key )
{
   const k = "starless" + key;
   if ( s_cache[k] === undefined )
   {
      const sc = S.MLRStandardScene( "starless", { keepLayers: false } );
      let o = Object.assign( NullCheckOptions( sc ), { imageFlags: { starless: true } } );
      if ( key === "level" )
         o.fitOptions = Object.assign( {}, OFF );
      o.maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, o.factor );
      s_cache[k] = P.MLRLocateSources( sc.composite, sc.width, sc.height, o );
   }
   return s_cache[k];
}

Test( "colourPositive: window (the regression check's) and starless (the default run's options) are accepted as under the level: the same geometry, amplitudes and channels to the last bit; nullOwn and channel true; at least 7 times the larger null", () =>
{
   const cases = [ [ "window", Window( "rules" ).result.lattices, Window( "level" ).result.lattices ],
                   [ "starless", Starless( "rules" ).sources.map( s => s.lattices[0] ), Starless( "level" ).sources.map( s => s.lattices[0] ) ] ];
   for ( const [ name, la, lb ] of cases )
   {
      assert.ok( la.length >= 1 && la.length === lb.length, name + ": accepted " + la.length + " and " + lb.length );
      for ( let k = 0; k < la.length; ++k )
      {
         const L = la[k];
         assert.ok( L.accepted === true && L.acceptance.nullOwn === true && L.acceptance.channel === true, name + ": " + JSON.stringify( L.acceptance ) );
         assert.ok( OwnRatio( L ) >= 7, name + ": " + OwnRatio( L ) );
         assert.ok( lb[k].nullScoreOwn === undefined && lb[k].acceptance.nullOwn === undefined && lb[k].acceptance.channel === undefined );
         const d = FirstDifference( L, lb[k], name, new Map(), [ "nullScoreOwn", "acceptance" ] );
         assert.equal( d, null, d );
         for ( const t of [ "z", "nullRatio", "sum" ] )
            assert.equal( L.acceptance[t], lb[k].acceptance[t], name + " " + t );
         console.log( "      " + name + ": K " + L.K.toFixed( 1 ) + ", " + (L.score/L.nullScore).toFixed( 2 ) + " times today's null, " +
                      OwnRatio( L ).toFixed( 2 ) + " on own weights; channels " + L.perChannel.filter( pc => pc.accepted ).length +
                      ", best " + Math.max( ...L.perChannel.map( Margin ) ).toFixed( 2 ) );
      }
   }
}, { slow: true } );

Test( "halvesWithoutOwn: MLRSplitHalves() on window's lattice runs its two fits with both options off (no nullScoreOwn, the sums as with the caller's options off); a half fit with the rules on would run them", () =>
{
   const w = Window( "rules" );
   const L = w.result.lattices[0];
   const p = w.plan.pipeline;
   const fo = { star: { x: L.star.x, y: L.star.y, rCore: L.star.rCore }, focalRatio: p.focalRatio, obstruction: p.obstruction,
                sImgUm: p.sImgUm, pitchUm: p.pitchUm, lengthScale: p.lengthScale, fitDistortion: false,
                referenceChannel: P.MLRPipelineReferenceChannel( w.result.sources ) };
   const calls = [];
   const original = P.MLRFitLattice;
   P.MLRFitLattice = function( m, o )
   {
      const r = original.apply( this, arguments );
      calls.push( { o, L: r.lattices[0] } );
      return r;
   };
   let a;
   let b;
   try
   {
      a = P.MLRSplitHalves( w.maps, L, fo, 3, 2.5 );
      b = P.MLRSplitHalves( w.maps, L, Object.assign( {}, fo, OFF ), 3, 2.5 );
   }
   finally
   {
      P.MLRFitLattice = original;
   }
   assert.equal( calls.length, 4 );
   for ( const c of calls )
   {
      assert.ok( c.o.nullOwnWeights === false && c.o.needChannel === false, "both off in the half fits" );
      assert.ok( c.L.nullScoreOwn === undefined && c.L.acceptance.nullOwn === undefined && c.L.acceptance.channel === undefined );
   }
   assert.ok( a.passed === b.passed && Object.is( a.ratio, b.ratio ) );
   for ( let k = 0; k < 2; ++k )
      assert.ok( Object.is( a.halves[k].sum, b.halves[k].sum ) && Object.is( a.halves[k].sumZ, b.halves[k].sumZ ), "half " + k );
   // the first half's fit with the rules on: they run where it passes the
   // three tests (so the switch is what keeps them out)
   const h = original( w.maps, Object.assign( {}, calls[0].o, { nullOwnWeights: true, needChannel: true } ) ).lattices[0];
   const three = h.acceptance.z && h.acceptance.nullRatio && h.acceptance.sum;
   assert.equal( h.nullScoreOwn !== undefined, three, "the rule runs on a half that passes the three tests" );
   console.log( "      halves " + (a.passed ? "passed" : "failed") + ", ratio " + a.ratio.toFixed( 3 ) + "; a half with the rules on " +
                (three ? "runs them (" + OwnRatio( h ).toFixed( 2 ) + ")" : "fails the three tests") );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Mono
// ----------------------------------------------------------------------------

function SmallMono( key, extra )
{
   if ( s_cache[key] === undefined )
   {
      if ( s_cache.small === undefined )
      {
         const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false, scale: 32 } ) );
         s_cache.small = { sc, maps: P.MLRBuildMaps( sc.composite, sc.width, sc.height, 2 ) };
      }
      const sc = s_cache.small.sc;
      s_cache[key] = P.MLRFitLattice( s_cache.small.maps, Object.assign( {
         star: sc.truth.star, focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction,
         sImgUm: 7.52*sc.scale, pitchUm: 3.76, s: HALPHA_S, vanes: { anglesDeg: [ 40.0, 129.5 ] }, maxLattices: 1 }, extra || {} ) );
   }
   return s_cache[key];
}

Test( "monoUntouched: the small obstructedVanes fit (scale 32, mono) with the options on and off, at the defaults and with acceptZ 3 (the three tests passed): the same to the last bit; no nullScoreOwn, nullOwn or channel", () =>
{
   for ( const [ key, extra ] of [ [ "plain", {} ], [ "z3", { acceptZ: 3 } ] ] )
   {
      const on = SmallMono( key, extra );
      const off = SmallMono( key + "Off", Object.assign( {}, extra, OFF ) );
      const L = on.lattices[0];
      assert.equal( on.mode, "mono" );
      assert.ok( L.nullScoreOwn === undefined && L.acceptance.nullOwn === undefined && L.acceptance.channel === undefined, key );
      const d = FirstDifference( on, off, key, new Map(), [] );
      assert.equal( d, null, key + ": " + d );
   }
   const z3 = SmallMono( "z3" ).lattices[0];
   // (D360: too faint at this scale for its reflections to show one by one)
   assert.ok( z3.acceptance.z && z3.acceptance.nullRatio && z3.acceptance.sum, "passes the three tests" );
   assert.equal( z3.accepted, z3.acceptance.evidence );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The lines
// ----------------------------------------------------------------------------

Test( "needLines: the candidate line of a lattice refused by the own-weights null (its ratio to the larger null, the rule's number), by the channel rule; a lattice that fails z, today's null or the sum keeps its line", () =>
{
   const Need = o => P.MLRPipelineCandidateNeed( Object.assign( { z: 7, score: 2.53, nullScore: 0.8, nullScoreOwn: 1, sumZ: 12 }, o ) );
   const three = { z: true, nullRatio: true, sum: true };
   assert.equal( Need( { acceptance: Object.assign( { nullOwn: false, channel: false }, three ) } ),
                 "its score is 2.5 times the turned pattern's when each is weighed by itself; 3 is needed" );
   assert.equal( Need( { acceptance: Object.assign( { nullOwn: false, channel: true }, three ), nullRatioRule: 8 } ),
                 "its score is 2.5 times the turned pattern's when each is weighed by itself; 8 is needed" );
   // the larger of the two nulls: today's when it is larger
   assert.equal( Need( { acceptance: Object.assign( { nullOwn: false }, three ), nullScore: 1.1, nullScoreOwn: 0.5 } ),
                 "its score is 2.3 times the turned pattern's when each is weighed by itself; 3 is needed" );
   assert.equal( Need( { acceptance: Object.assign( { nullOwn: true, channel: false }, three ) } ), "no colour channel shows it by itself" );
   assert.equal( Need( { acceptance: Object.assign( { channel: false }, three ) } ), "no colour channel shows it by itself" );
   // the three tests first
   assert.equal( Need( { z: 5, acceptance: { z: false, nullRatio: true, sum: true } } ), "6 or more is needed to accept it" );
   assert.equal( Need( { score: 2, nullScore: 1, acceptance: { z: true, nullRatio: false, sum: true } } ),
                 "its score is 2.0 times the turned pattern's; 3 is needed" );
   assert.equal( Need( { sumZ: 4.2, acceptance: { z: true, nullRatio: true, sum: false } } ),
                 "its reflections add up to 4.2 sigma; 5 is needed" );
   // both rules passed: as before
   assert.equal( Need( { acceptance: Object.assign( { nullOwn: true, channel: true }, three ), refused: "noSource" } ),
                 "its star is too faint to cause it" );
   assert.equal( Need( { acceptance: three } ), "it failed the tests after these" );
} );

// ----------------------------------------------------------------------------
// The level
// ----------------------------------------------------------------------------

Test( "regressionM11s: MLRRegressionOptions( \"m11s\" ) (commit 23741e0) sets fitOptions' nullOwnWeights and needChannel false and nothing else, as every older level does, below the caller's own fitOptions; check-regression's m11s level has m11r's scenes", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11s" ) ), JSON.stringify( { fitOptions: OFF_LEVEL, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   const fit = { exclusion: null, nullOwnWeights: true };
   const o = { factor: 2, fitOptions: fit };
   const r = P.MLRRegressionOptions( "m11s", o );
   assert.ok( r !== o && r.fitOptions !== fit && fit.needChannel === undefined, "a copy" );
   assert.equal( JSON.stringify( r ), JSON.stringify( { factor: 2, fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: true, needChannel: false, exclusion: null }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   assert.equal( P.MLRRegressionOptions( "m11s" ).costModel, undefined, "the time estimates of M11s" );
   for ( const level of [ "m8", "m9", "m10c", "m10e1", "m11b", "m11c", "m11d", "m11g", "m11i", "m11k", "m11l", "m11n", "m11o", "m11p", "m11r" ] )
   {
      const q = P.MLRRegressionOptions( level );
      assert.ok( q.fitOptions.nullOwnWeights === false && q.fitOptions.needChannel === false, level );
   }
   // the levels of M9 keep their fit options
   assert.equal( P.MLRRegressionOptions( "m9" ).fitOptions.kappaRule, "m9" );
   assert.equal( P.MLRRegressionOptions( "m11r" ).costModel, "frame" );
   assert.equal( LEVELS.m11s.rev, "23741e0" );
   const { rev: r1, ...a } = LEVELS.m11s;
   const { rev: r2, ...b } = LEVELS.m11r;
   assert.equal( JSON.stringify( a ), JSON.stringify( b ), "m11r's scenes and runs" );
} );

// ----------------------------------------------------------------------------
// EOF MLRNullOwn.test.js - Released 2026-12-06
