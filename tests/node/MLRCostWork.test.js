// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRCostWork.test.js - Released 2026-12-05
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
 * The two time estimates from the work the first fit counted (milestone
 * M11s; design 7.36, D246 to D253; 9.1's revision 8.25 table): the counts
 * of MLRFitLattice() (fitWork, fitWorkSame), the finer pass's T2
 * (secondPassCostWork, secondPassCheapWork), the retry's third step
 * (stepCostWork), [Search harder]'s estimate and line (searchHarderOnce,
 * searchHarderLine) and the level m11r (regressionM11r; the check itself is
 * tools/check-regression.js m11r).
 *
 * The fits of the quick tests are obstructedVanes at scale 32 (182 x 137,
 * mono narrowband) on maps of factor 2, a few tenths of a second each:
 * MLRLatticeFit.test.js's quick fit (the rotated null at scale 8) takes
 * 1.4 s, too much to run twice more in the quick set.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const { LEVELS } = require( "../../tools/check-regression.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const HALPHA_S = 0.65628/3.76;

// ----------------------------------------------------------------------------
// The counts
// ----------------------------------------------------------------------------

const s_cache = {};

function SmallScene()
{
   if ( s_cache.scene === undefined )
   {
      s_cache.scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false, scale: 32 } ) );
      s_cache.maps = P.MLRBuildMaps( s_cache.scene.composite, s_cache.scene.width, s_cache.scene.height, 2 );
   }
   return s_cache.scene;
}

function FitOptions( extra )
{
   const sc = SmallScene();
   return Object.assign( { star: sc.truth.star, focalRatio: sc.truth.instrument.focalRatio,
                           obstruction: sc.truth.instrument.obstruction, sImgUm: 7.52*sc.scale, pitchUm: 3.76, s: HALPHA_S,
                           vanes: { anglesDeg: [ 40.0, 129.5 ] }, maxLattices: 1 }, extra || {} );
}

/*
 * A fit of the small scene (cached by key): the scan path (its lattice at
 * z 3.3, not refined); "narrow", a K range of 2 % (too few trials for the
 * scan to judge a peak, so the fit stops at its scan with no lattice);
 * "initial", the scan path's lattice held without a scan.
 */
function SmallFit( key, extra )
{
   if ( s_cache[key] === undefined )
   {
      SmallScene();
      s_cache[key] = P.MLRFitLattice( s_cache.maps, FitOptions( extra ) );
   }
   return s_cache[key];
}

function TruthK()
{
   return SmallScene().truth.components.find( c => c.part === "lattice" ).K;
}

function InitialOptions()
{
   const L = SmallFit( "scan" ).lattices[0];
   return { initial: { K: L.K, s: L.s, patternCentre: { x: L.patternCentre.x, y: L.patternCentre.y } }, aliasTest: false,
            maxEvaluations: 0 };
}

const COUNTS = [ "basis", "solve", "system" ];

Test( "fitWork: a fit counts its basis entries, solve entries and system cells, the same on a repeat; the scan's part at most the whole's, all of it for a fit that stops at its scan and none without a scan; MLRFitWorkSeconds() as its formula", () =>
{
   const a = SmallFit( "scan" );
   const b = SmallFit( "repeat" );
   assert.ok( a.work !== null && a.work !== undefined && a.work.scan !== undefined, "the fit returns work" );
   // z 3.3: not refined (the scan's z under 4.5), the finish after the scan
   assert.ok( a.lattices[0].refinement.evaluations === 0 && a.lattices[0].z < 4.5, "the scan path, not refined" );
   for ( const k of COUNTS )
   {
      assert.ok( a.work[k] > 0 && Number.isInteger( a.work[k] ), k + " " + a.work[k] );
      assert.equal( a.work[k], b.work[k], "the repeat: " + k );
      assert.equal( a.work.scan[k], b.work.scan[k], "the repeat: scan " + k );
      assert.ok( a.work.scan[k] >= 0 && a.work.scan[k] <= a.work[k], "scan " + k + " " + a.work.scan[k] + " of " + a.work[k] );
   }
   // R43's hooks count the finish of an unrefined lattice (its sky, its
   // channels, its null) outside the scan, so a fit whose lattice is not
   // refined still has work outside it (design 7.36 says equal; the hooks
   // decide)
   assert.ok( a.work.scan.basis > 0 && a.work.scan.basis < a.work.basis, "the scan is a part of the fit" );
   assert.equal( a.work.inScan, undefined, "the flag is not returned" );
   // a fit that stops at its scan, with no lattice: every count in the scan
   const kTruth = TruthK();
   const n = SmallFit( "narrow", { kRange: [ kTruth, 1.02*kTruth ] } );
   assert.equal( n.lattices.length, 0, "no lattice: the scan stopped" );
   assert.ok( n.work.basis > 0 && n.work.system > 0 );
   for ( const k of COUNTS )
      assert.equal( n.work.scan[k], n.work[k], "stopped at its scan: " + k );
   // without a scan (initial): none in the scan
   const i = SmallFit( "initial", InitialOptions() );
   assert.ok( i.work.basis > 0 && i.work.system > 0 );
   for ( const k of COUNTS )
      assert.equal( i.work.scan[k], 0, "no scan: " + k );
   // the seconds: D246's weights
   for ( const w of [ a.work, a.work.scan, n.work, i.work ] )
      Near( P.MLRFitWorkSeconds( w ), 0.081e-6*w.basis + 0.0021e-6*w.solve + 0.16e-6*w.system, 1e-12, "MLRFitWorkSeconds" );
   assert.ok( Number.isNaN( P.MLRFitWorkSeconds( null ) ), "NaN without work" );
   console.log( "      work: scan path " + JSON.stringify( a.work ) + " (" + P.MLRFitWorkSeconds( a.work ).toFixed( 3 ) + " s, scan " +
                P.MLRFitWorkSeconds( a.work.scan ).toFixed( 3 ) + " s); stopped " + P.MLRFitWorkSeconds( n.work ).toFixed( 4 ) +
                " s; initial " + P.MLRFitWorkSeconds( i.work ).toFixed( 3 ) + " s" );
} );

/*
 * Every value of two results the same to the last bit (Object.is on
 * numbers, typed arrays element by element), functions and the keys in
 * skip left out; returns the first difference's path, or null.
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
         const d = FirstDifference( a[i], b[i], where + "[" + i + "]", seen, null );
         if ( d !== null )
            return d;
      }
      return null;
   }
   const keys = Object.keys( a ).filter( k => skip === null || skip.indexOf( k ) < 0 );
   const other = Object.keys( b ).filter( k => skip === null || skip.indexOf( k ) < 0 );
   if ( keys.join( "," ) !== other.join( "," ) )
      return where + ": keys " + keys.join( "," ) + " vs " + other.join( "," );
   for ( const k of keys )
   {
      const d = FirstDifference( a[k], b[k], where + "." + k, seen, null );
      if ( d !== null )
         return d;
   }
   return null;
}

Test( "fitWorkSame: the small scene's fits (the scan path and the initial path) with and without counting are the same to the last bit; without counting work is null", () =>
{
   const cases = [ [ "scan", {} ], [ "initial", InitialOptions() ] ];
   for ( const [ key, extra ] of cases )
   {
      const counted = SmallFit( key, extra );
      const plain = SmallFit( key + "Off", Object.assign( {}, extra, { countWork: false } ) );
      assert.equal( plain.work, null, key + ": no work without counting" );
      const d = FirstDifference( counted, plain, key, new Map(), [ "work" ] );
      assert.equal( d, null, key + ": " + d );
   }
} );

// ----------------------------------------------------------------------------
// T2
// ----------------------------------------------------------------------------

// design 7.6's three frames at factor 8, with D247's first-pass work (s)
const FRAMES = [
   { name: "IC2220", W: 5832, H: 4375, c: 1, mode: 1, w: 18.4, T2: 75, frame: 33 },
   { name: "61 MP mono", W: 9576, H: 6388, c: 1, mode: 1, w: 16.1, T2: 69, frame: 79 },
   { name: "Sirius", W: 9544, H: 6361, c: 3, mode: 9, w: 121.6, T2: 500, frame: 690 }
];

// a hand-made count of w seconds (system cells alone)
function WorkOf( seconds )
{
   return { basis: 0, solve: 0, system: Math.round( seconds/0.16e-6 ), scan: { basis: 0, solve: 0, system: 0 } };
}

/*
 * MLRLocateSecondPass()'s report for a first pass L1 on a frame, without a
 * fit: mock maps of factor 8 (a pass past the trigger would build maps and
 * fail, so the cheap trigger is off where the figure would run it).
 */
function MockPass( width, height, L1, work, options )
{
   const maps = { factor: 8, channels: 1 };
   const fit = { lattices: [ L1 ], work };
   return P.MLRLocateSecondPass( [], width, height, maps, fit, {}, [], [], -1, { s: HALPHA_S }, options || {} ).report;
}

Test( "secondPassCostWork (hard): the three frames' T2 from the first pass's work, refined: 75, 69 and 500 s (D247); not refined as D248's formula; without work, and with costModel \"frame\", 33, 79 and 690 s; MLRLocateSecondPass() hands the fit's work over", () =>
{
   for ( const f of FRAMES )
   {
      const work = WorkOf( f.w );
      Near( P.MLRFitWorkSeconds( work ), f.w, 1e-6, f.name + ": the hand-made work" );
      const r = P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode, { work, refined: true } );
      assert.equal( r.model, "work", f.name );
      Near( r.seconds, f.T2, 1, f.name + ": D247" );
      assert.ok( r.G === 4 && r.b2 === 4 && r.refined === true, JSON.stringify( r ) );
      Near( r.seconds, 7.6e-8*f.W*f.H*f.c + 1.0*4*P.MLRFitWorkSeconds( work ), 1e-9, f.name + ": the formula" );
      // D248: a first pass that stopped at its scan (only [Search harder])
      const q = P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode, { work, refined: false } );
      const kFirst = (f.c > 1) ? 3 : 0.6;
      Near( q.seconds, 7.6e-8*f.W*f.H*f.c + (kFirst + 2.0*4)*P.MLRFitWorkSeconds( work ), 1e-9, f.name + ": D248" );
      assert.ok( q.model === "work" && q.refined === false );
      // the frame: without work, and with "frame"
      const old = P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode );
      const asked = P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode, { work, refined: true, costModel: "frame" } );
      assert.ok( old.model === "frame" && asked.model === "frame" );
      assert.ok( Object.is( old.seconds, 4.0e-8*f.W*f.H*f.c + 2.0e-5*(f.W*f.H/16)*f.mode ), f.name + ": M9b's formula bit for bit" );
      assert.ok( Object.is( asked.seconds, old.seconds ), f.name + ": \"frame\" is M9b's" );
      assert.equal( Math.round( old.seconds ), f.frame, f.name );
      assert.equal( P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode, null ).model, "frame" );
   }
   // the hand-over: a refined first pass (evaluations) not in the band's
   // near-miss rule, the cheap trigger off
   const L1 = { z: 5.5, score: 0.015, nullScore: 0.01, sumZ: 6, refinement: { evaluations: 40 } };
   const f = FRAMES[0];
   const work = WorkOf( f.w );
   let r = MockPass( f.W, f.H, L1, work, { secondPassCheap: false } );
   assert.equal( r.costModel, "work" );
   Near( r.T2, P.MLRSecondPassCost( f.W, f.H, 1, 8, 1, { work, refined: true } ).seconds, 1e-9, "the report's T2" );
   assert.ok( r.forceable === true && r.tried === false, JSON.stringify( r ) );
   r = MockPass( f.W, f.H, Object.assign( {}, L1, { refinement: { evaluations: 0 } } ), work, { secondPassCheap: false } );
   Near( r.T2, P.MLRSecondPassCost( f.W, f.H, 1, 8, 1, { work, refined: false } ).seconds, 1e-9, "not refined" );
   r = MockPass( f.W, f.H, L1, work, { secondPassCheap: false, costModel: "frame" } );
   assert.ok( r.costModel === "frame" && Math.round( r.T2 ) === 33, JSON.stringify( r ) );
   r = MockPass( f.W, f.H, L1, null, { secondPassCheap: false } );
   assert.ok( r.costModel === "frame" && Math.round( r.T2 ) === 33, "a fit without work: " + JSON.stringify( r ) );
   // the cheap trigger reads the new figure: 75 s is over 60 s
   r = MockPass( f.W, f.H, L1, work, {} );
   assert.ok( r.cheap === false && r.trigger === undefined && /not a near miss and not cheap/.test( r.reason ), JSON.stringify( r ) );
   // a first pass at acceptZ or over: [Search harder] does not run it
   assert.equal( MockPass( f.W, f.H, Object.assign( {}, L1, { z: 6.8 } ), work, {} ).forceable, false );
} );

const s_runs = {};

/*
 * MLRSecondPass.test.js's near-miss scene (obstructedVanes at scale 8, no
 * nebula or field stars, four times the noise, the lattice at 0.1; fitted at
 * factor 4), with secondPassNull 20 so that it is not a near miss.
 */
function CheapRun( key, extra )
{
   if ( s_runs[key] === undefined )
   {
      if ( s_runs.scene === undefined )
      {
         const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
         spec.nebula.amplitude = [ 0 ];
         spec.fieldStars.density = 0;
         spec.noise.sigma = spec.noise.sigma.map( v => 4*v );
         spec.amplitudes.filter.lattice = [ spec.amplitudes.filter.lattice[0].map( v => 0.1*v ) ];
         s_runs.scene = S.MLRSyntheticScene( spec );
         s_runs.maps = P.MLRBuildMaps( s_runs.scene.composite, s_runs.scene.width, s_runs.scene.height, 4 );
      }
      const sc = s_runs.scene;
      const o = Object.assign( {
         focalRatio: 6.8, obstruction: 0.39, sImgUm: 7.52*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale, factor: 4,
         s: 0.6563/3.76, maxSources: 1, blindFits: 1, vanes: { anglesDeg: [ 40, 129.5 ] }, maps: s_runs.maps, secondPassNull: 20,
         fitOptions: { acceptRefinedPupil: false } }, extra || {} );
      const r = P.MLRLocateSources( sc.composite, sc.width, sc.height, o );
      s_runs[key] = { r, sp: r.candidates.filter( c => c.kind === "star" )[0].secondPass };
   }
   return s_runs[key];
}

Test( "secondPassCheapWork (hard): the near-miss scene, not a near miss: the cheap limit at 0.8 times the new T2 does not run the pass, at 1.25 times it runs (cheap); the report's T2 and costModel; \"frame\"'s T2 is M9b's", () =>
{
   // the figure, the cheap trigger off
   const probe = CheapRun( "probe", { secondPassCheap: false } ).sp;
   const T2 = probe.T2;
   assert.ok( probe.costModel === "work" && probe.nearMiss === false && probe.firstZ >= 4.5 && probe.firstZ < 6, JSON.stringify( probe ) );
   const sc = s_runs.scene;
   const frame = P.MLRSecondPassCost( sc.width, sc.height, 1, 4, 1 ).seconds;
   assert.ok( T2 > 0 && Math.abs( T2 - frame ) > 0.1, "the new T2 " + T2 + " against the frame's " + frame );
   // under: not run
   const under = CheapRun( "under", { secondPassCheapSeconds: 0.8*T2 } );
   assert.ok( under.sp.cheap === false && under.sp.trigger === undefined && under.sp.tried === false && under.r.sources.length === 0,
              JSON.stringify( under.sp ) );
   assert.ok( Object.is( under.sp.T2, T2 ) && under.sp.costModel === "work" );
   // over: run by the cheap trigger and accepted
   const over = CheapRun( "over", { secondPassCheapSeconds: 1.25*T2 } );
   assert.ok( over.sp.cheap === true && over.sp.trigger === "cheap" && over.sp.tried === true, JSON.stringify( over.sp ) );
   assert.ok( Object.is( over.sp.T2, T2 ) && over.sp.costModel === "work" );
   assert.ok( over.r.sources.length === 1 && over.r.sources[0].lattices[0].secondPassTrigger === "cheap" );
   assert.ok( Object.is( over.r.sources[0].lattices[0].secondPassCost, T2 ), "the lattice's secondPassCost" );
   // "frame": M9b's figure, over 0.8 times the new one
   const old = CheapRun( "frameUnder", { secondPassCheapSeconds: 0.8*T2, costModel: "frame" } ).sp;
   assert.ok( old.costModel === "frame" && Object.is( old.T2, frame ) && old.trigger === undefined, JSON.stringify( old ) );
   console.log( "      the near-miss scene, first z " + probe.firstZ.toFixed( 2 ) + ": T2 " + T2.toFixed( 2 ) + " s (frame " + frame.toFixed( 2 ) +
                " s); limits " + (0.8*T2).toFixed( 2 ) + " s (not run) and " + (1.25*T2).toFixed( 2 ) + " s (run, z " +
                over.sp.z.toFixed( 2 ) + ")" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The step
// ----------------------------------------------------------------------------

Test( "stepCostWork (hard), the figure: 9 times the scan work of the star's first fit per fit, twice with the second disc size; \"frame\" or no scan work: the per-block figure", () =>
{
   const scan = { basis: 1.0e6, solve: 2.0e8, system: 1.0e5 };
   const w = P.MLRFitWorkSeconds( scan );
   Near( w, 0.081 + 0.42 + 0.016, 1e-12 );
   const one = P.MLRDiscSkyStepCost( 4000, 3000, 4, 1, 2.5e-4, scan );
   assert.equal( one.model, "work" );
   Near( one.seconds, 9*w, 1e-12, "9 times" );
   Near( P.MLRDiscSkyStepCost( 4000, 3000, 4, 2, 2.5e-4, scan, "work" ).seconds, 18*w, 1e-12, "the second disc size" );
   for ( const q of [ P.MLRDiscSkyStepCost( 4000, 3000, 4, 2, 2.5e-4, scan, "frame" ), P.MLRDiscSkyStepCost( 4000, 3000, 4, 2, 2.5e-4 ),
                      P.MLRDiscSkyStepCost( 4000, 3000, 4, 2, 2.5e-4, null, "work" ) ] )
   {
      assert.equal( q.model, "frame" );
      assert.ok( Object.is( q.seconds, 2.5e-4*(4000*3000/16)*2 ), "M11i's figure bit for bit: " + q.seconds );
   }
   assert.equal( one.blocks, 4000*3000/16 );
} );

Test( "stepCostWork (hard), the null scene at the test scale, the step not forced: retry.skipped.seconds is the sum over the stars of 9 times each first fit's scan work; with \"frame\" the per-block figure times the stars", () =>
{
   const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
   const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   const entry = SPEC.scenes.find( e => e.name === "window" );
   const ns = S.MLRStandardScene( "null", Object.assign( {}, entry.options ) );
   const input = { width: ns.width, height: ns.height, channelCount: ns.channelCount, keywords: T.MLRTestKeywords( entry ),
                   properties: [], history: [] };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, ns ), { outputs: { corrected: false, mask: null, grid: false } } ) );
   const maps = P.MLRBuildMaps( ns.composite, ns.width, ns.height, plan.pipeline.factor );
   // every fit's star and work, in call order (this file's own context)
   const fits = [];
   const original = P.MLRFitLattice;
   P.MLRFitLattice = function( m, o )
   {
      const r = original.apply( this, arguments );
      fits.push( { star: (o && o.star) ? o.star : null, discSky: o !== undefined && o !== null && o.discSky === true, work: r.work } );
      return r;
   };
   try
   {
      const results = {};
      for ( const model of [ "work", "frame" ] )
      {
         fits.length = 0;
         const r = P.MLRRunPipeline( ns.composite, ns.width, ns.height, Object.assign( {}, plan.pipeline, { maps, costModel: model } ) );
         results[model] = { retry: r.located.retry, fits: fits.slice(), located: r.located };
      }
      const retry = results.work.retry;
      assert.ok( retry !== undefined && retry.discSky !== undefined && retry.discSky.ran === false && retry.skipped !== undefined,
                 "the step not run: " + JSON.stringify( retry ) );
      assert.ok( retry.stars.length >= 1 );
      const perStar = plan.pipeline.focalRatio > 0 ? 1 : 2;
      let sum = 0;
      let largest = 0;
      for ( const st of retry.stars )
      {
         const first = results.work.fits.find( f => f.star !== null && !f.discSky && Math.hypot( f.star.x - st.x, f.star.y - st.y ) < 1e-9 );
         assert.ok( first !== undefined && first.work !== null, "the star's first fit" );
         const s = 9*P.MLRFitWorkSeconds( first.work.scan )*perStar;
         sum += s;
         largest = Math.max( largest, s );
      }
      Near( retry.skipped.seconds, sum, 1e-9*sum, "the sum over the stars" );
      Near( retry.discSky.estimate, largest, 1e-9*largest, "the estimate, the largest star's" );
      const old = results.frame.retry;
      const blocks = P.MLRDiscSkyStepCost( ns.width, ns.height, plan.pipeline.factor, perStar, 2.5e-4 ).seconds;
      assert.ok( Object.is( old.discSky.estimate, blocks ) && Object.is( old.skipped.seconds, blocks*old.stars.length ),
                 "frame: " + JSON.stringify( old.skipped ) );
      assert.ok( Math.abs( sum - old.skipped.seconds ) > 1, "the two figures differ" );
      assert.equal( results.work.located.costModel, "work" );
      assert.equal( results.frame.located.costModel, "frame" );
      console.log( "      null scene " + ns.width + " x " + ns.height + " x " + ns.channelCount + ", " + retry.stars.length + " star(s): step " +
                   sum.toFixed( 1 ) + " s (frame " + old.skipped.seconds.toFixed( 1 ) + " s)" );
   }
   finally
   {
      P.MLRFitLattice = original;
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// [Search harder]'s estimate and line
// ----------------------------------------------------------------------------

/*
 * A located record: a pass the search ran (30 s), a pass it did not run
 * (70 s), a candidate without a report, a pass [Search harder] does not run
 * (a first z over acceptZ, 40 s), and a step not run (20 s, ask: D150's
 * fallback; ask false: the step by itself, over its time).
 */
function Located( model, ask )
{
   const o = {
      candidates: [
         { kind: "star", secondPass: { tried: true, T2: 30, forceable: true } },
         { kind: "star", secondPass: { tried: false, T2: 70, forceable: true } },
         { kind: "blind" },
         { kind: "star", secondPass: { tried: false, T2: 40, forceable: false } }
      ],
      retry: { steps: [], skipped: { seconds: 20, max: 60, ask }, discSky: { ran: false, estimate: 20, max: 60, ask } }
   };
   if ( model !== null )
      o.costModel = model;
   return o;
}

Test( "searchHarderOnce (hard): each pass once: the finer pass the search did not run only; with \"frame\" every record's T2 (D245's sum); seconds = search + finer + step", () =>
{
   for ( const model of [ "work", null ] )
   {
      const e = P.MLRSearchHarderEstimate( Located( model, true ), 250 );
      assert.ok( e.model === "work" && e.finer === 70 && e.step === 20 && e.search === 250 && e.seconds === 340, JSON.stringify( e ) );
   }
   const f = P.MLRSearchHarderEstimate( Located( "frame", true ), 250 );
   assert.ok( f.model === "frame" && f.finer === 140 && f.seconds === 410, JSON.stringify( f ) );
   const n = P.MLRSearchHarderEstimate( Located( "work", true ) );
   assert.ok( n.search === 0 && n.seconds === 90, "no search time given: " + JSON.stringify( n ) );
   const none = P.MLRSearchHarderEstimate( null, 12 );
   assert.ok( none.seconds === 12 && none.finer === 0 && none.step === 0 );
} );

Test( "searchHarderLine: 370 s in all reads \"(about 6 min in all, longer if a finer pass finds something to refine)\"; \"frame\" keeps D245's words; the step by itself (discSkyRetry true) keeps its line", () =>
{
   const line = P.MLRDiscSkyStatusLine( Located( "work", true ), 280 );
   assert.equal( line, "[Search harder] searches again with a finer pass and, when that finds nothing, a longer search with a sky fitted " +
                       "under each reflection (about 6 min in all, longer if a finer pass finds something to refine); what the longer " +
                       "search finds is shown, not removed." );
   assert.equal( P.MLRDiscSkyStatusLine( Located( "frame", true ), 210 ),
                 "[Search harder] searches again with a finer pass and, when that finds nothing, a longer search with a sky fitted " +
                 "under each reflection (about 6 min in all); what the longer search finds is shown, not removed." );
   for ( const model of [ "work", "frame" ] )
      assert.equal( P.MLRDiscSkyStatusLine( Located( model, false ), 280 ),
                    "A longer search with a sky fitted under each reflection was not run (about 20 s). [Search harder] runs it." );
} );

// ----------------------------------------------------------------------------
// The level
// ----------------------------------------------------------------------------

Test( "regressionM11r: MLRRegressionOptions( \"m11r\" ) (commit 428ef7b) sets costModel \"frame\" and nothing else of M11s, as every older level does, below the caller's own; check-regression's m11r level has m11p's scenes", () =>
{
   // (M11t, D257: and fitOptions' two switches, last)
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11r" ) ),
                 JSON.stringify( { costModel: "frame", fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: false, needChannel: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   assert.equal( P.MLRRegressionOptions( "m11r", { costModel: "work" } ).costModel, "work" );
   const o = { factor: 2 };
   const r = P.MLRRegressionOptions( "m11r", o );
   assert.ok( r !== o && o.costModel === undefined && r.factor === 2, "a copy" );
   for ( const level of [ "m9", "m10c", "m10e1", "m11b", "m11d", "m11g", "m11i", "m11k", "m11l", "m11n", "m11o", "m11p" ] )
      assert.equal( P.MLRRegressionOptions( level ).costModel, "frame", level );
   assert.equal( P.MLRRegressionOptions( "m11p" ).manualSizes, false, "m11p keeps M11r's switches" );
   assert.equal( LEVELS.m11r.rev, "428ef7b" );
   const { rev: r1, ...a } = LEVELS.m11r;
   const { rev: r2, ...b } = LEVELS.m11p;
   assert.equal( JSON.stringify( a ), JSON.stringify( b ), "m11p's scenes and runs" );
} );

// ----------------------------------------------------------------------------
// EOF MLRCostWork.test.js - Released 2026-12-05
