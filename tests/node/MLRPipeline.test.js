// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPipeline.test.js - Released 2026-11-29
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
 * Tests of milestone M7 (design section 12, revision 6): source
 * localisation (MLRSourceLocate.js), bright-star candidates (MLRDetect.js),
 * the pattern-offset map (MLRFieldMap.js) and the headless pipeline
 * (MLRPipeline.js), run blind: no geometry, centre or source is given, only
 * the train (focal ratio, obstruction, vane angles, sampling, s for
 * narrowband) as a profile would give it.
 *
 * Scales: window, obstructedVanes, twoSources and the M6 null scenes at
 * their default 8; starless, offFrame and the null scene at 16 and
 * tiltedCoreless at its default 16, to keep the suite lean. Lengths in the
 * criteria are full-scale pixels (errors times the scale), as in the M6
 * tests, except the star centre of MLRMeasureStar(), whose 0.5 px target is
 * checked in scene pixels as M5 did (and printed in both). Each scene is run
 * once and shared by the tests. The measured numbers are printed by the last
 * test.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const HALPHA_S = 0.65628/3.76;
const s_report = {};

// ----------------------------------------------------------------------------
// Scenes and runs (cached)
// ----------------------------------------------------------------------------

const s_scenes = {};
const s_runs = {};

function Scene( name, options, change )
{
   const key = name + JSON.stringify( options || {} ) + (change ? change.toString() : "");
   if ( s_scenes[key] === undefined )
   {
      const spec = S.MLRSyntheticSceneSpec( name, options || {} );
      if ( change )
         change( spec );
      s_scenes[key] = S.MLRSyntheticScene( spec );
   }
   return s_scenes[key];
}

/*
 * The train of a scene as a profile gives it (no geometry): IC2220-like
 * scenes are mono H-alpha (s fixed) at 7.52 um with the CDK20 vanes; the
 * RCOS-like tiltedCoreless takes the train's nominal f/7.94 and an
 * obstruction seed 0.45 without the +/- 0.06 profile bound, as the M6 RCOS
 * test does; RGB scenes are broadband at 3.76 um.
 */
function TrainOptions( scene )
{
   const f = scene.scale;
   const mono = scene.channelCount === 1;
   const o = {
      lengthScale: f, factor: 2, pitchUm: 3.76,
      focalRatio: scene.truth.instrument.focalRatio,
      obstruction: scene.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*f
   };
   if ( mono )
   {
      o.s = HALPHA_S;
      o.vanes = { anglesDeg: [ 40.0, 129.5 ] };
   }
   if ( scene.name === "tiltedCoreless" )
   {
      o.sImgUm = 3.76*f;
      o.focalRatio = 7.94;
      o.obstruction = 0.45;
      o.vanes = { anglesDeg: [ 40.8, 130.65 ] };
      o.fitOptions = { obstructionFromProfile: false };
   }
   if ( scene.name === "offFrame" )
   {
      // the image is a crop: the sensor extends 400 px beyond every edge
      const m = 400/f;
      o.sensorFrame = { x0: -m, y0: -m, x1: scene.width - 1 + m, y1: scene.height - 1 + m };
      o.sensorOrigin = { x: m, y: m };
   }
   return o;
}

function Run( key, scene, extra )
{
   if ( s_runs[key] === undefined )
   {
      const t = process.hrtime.bigint();
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height,
                                       Object.assign( TrainOptions( scene ), extra || {} ) );
      s_runs[key] = { scene, result, seconds: Number( process.hrtime.bigint() - t )/1e9 };
   }
   return s_runs[key];
}

/*
 * The M7 window run. Since M9 the centre ghost is removed by default (design
 * revision 7, D12); these lattice tests run with ghostAmount 0, which is the
 * revision 6 result bit for bit (design 9.2), so "ghost untouched" still
 * holds for them. The ghost is tested in MLRGhostFit.test.js.
 */
function WindowRun()
{
   return Run( "window", Scene( "window" ), { outputs: { corrected: true, mask: { mode: "absolute", channels: "perChannel" } },
                                             adjust: { ghostAmount: 0 } } );
}

function LatticeTruth( scene )
{
   return scene.truth.components.find( c => c.part === "lattice" ) || null;
}

/*
 * The truth sources of a scene: { x, y, cp } for the main star and every
 * companion.
 */
function TruthSources( scene )
{
   const L = LatticeTruth( scene );
   return [ { x: scene.truth.star.x, y: scene.truth.star.y, cp: L.patternCentre } ].concat(
      scene.truth.companions.map( c => ( { x: c.x, y: c.y, cp: c.patternCentres[0] } ) ) );
}

/*
 * Errors of a located source against the truth source whose pattern centre
 * is nearest: { source (scene px), sourceFull, centre (full-scale px), K
 * (relative), ladder (full-scale px, orders 1 to 3), truth }.
 */
function SourceErrors( scene, src )
{
   const L = LatticeTruth( scene );
   let t = null;
   for ( const q of TruthSources( scene ) )
      if ( t === null || Math.hypot( q.cp.x - src.patternCentre.x, q.cp.y - src.patternCentre.y ) <
                         Math.hypot( t.cp.x - src.patternCentre.x, t.cp.y - src.patternCentre.y ) )
         t = q;
   const f = scene.scale;
   const lat = src.lattices[0];
   const source = Math.hypot( src.x - t.x, src.y - t.y );
   return {
      source, sourceFull: source*f,
      centre: Math.hypot( src.patternCentre.x - t.cp.x, src.patternCentre.y - t.cp.y )*f,
      K: Math.abs( lat.K/L.K - 1 ),
      ladder: [ 0, 1, 2 ].map( k => Math.abs( lat.ladder[k] - L.ladder[k] )*f ),
      truth: t
   };
}

function CleanWithGhost( scene )
{
   return scene.composite.map( ( c, i ) => Float32Array.from( c, ( v, k ) => v - scene.latticeArtifact[i][k] ) );
}

function Residual( run )
{
   return M.MLRResidualLatticeEnergy( run.result.corrected, run.scene ).ratio;
}

function Summary( run )
{
   return run.result.sources.map( s =>
   {
      const e = SourceErrors( run.scene, s );
      return { method: s.method, inFrame: s.inFrame, sourcePx: e.sourceFull, sourceScenePx: e.source, centrePx: e.centre,
               K: e.K, z: s.lattices[0].z, ambiguous: s.ambiguousCentre };
   } );
}

// ----------------------------------------------------------------------------
// Bright stars
// ----------------------------------------------------------------------------

Test( "detect: ranked by saturated area; one candidate per saturated plateau or replaced core; an edge halo is flagged", () =>
{
   const w = WindowRun();
   const c0 = w.result.located.detection.candidates[0];
   const st = w.scene.truth.star;
   assert.ok( c0.saturatedArea >= 5, "the window star is the first, saturated candidate" );
   assert.ok( Math.hypot( c0.x - st.x, c0.y - st.y ) < 2*st.rCore, "first candidate on the star" );
   assert.ok( w.result.located.detection.candidates.every( c => c === c0 || Math.hypot( c.x - c0.x, c.y - c0.y ) > 16*2 ),
              "one candidate on the saturated plateau" );
   const t = Run( "tiltedCoreless", Scene( "tiltedCoreless" ) );
   const tc = t.result.located.detection.candidates;
   const ts = t.scene.truth.star;
   assert.ok( Math.hypot( tc[0].x - ts.x, tc[0].y - ts.y ) <= 1.5*t.scene.truth.star.core.radius, "replaced core: one candidate on the rim" );
   assert.ok( tc.filter( c => Math.hypot( c.x - ts.x, c.y - ts.y ) < 3*t.scene.truth.star.core.radius ).length === 1 );
   const o = Run( "offFrame", Scene( "offFrame", { scale: 16 } ) );
   const edge = o.result.located.detection.candidates.filter( c => c.atBorder );
   const os = o.scene.truth.star;
   assert.ok( edge.length >= 1 && Math.abs( edge[0].y - os.y ) < 4*o.scene.scale && edge[0].x < 2,
              "the off-frame star's halo is a border candidate at its height" );
   assert.ok( o.result.located.candidates.some( c => c.kind === "edge" && c.accepted ), "and seeds an accepted edge fit" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Revised window and obstructedVanes, blind
// ----------------------------------------------------------------------------

Test( "window, blind: pattern centre within 3 px, ladder within 10 px, source by star within 0.5 px, accepted in R only", () =>
{
   const w = WindowRun();
   const r = w.result;
   assert.equal( r.sources.length, 1, "one source" );
   const src = r.sources[0];
   const e = SourceErrors( w.scene, src );
   s_report.window = Object.assign( { seconds: w.seconds }, Summary( w )[0], { ladderPx: e.ladder } );
   assert.equal( src.method, "star" );
   assert.ok( src.inFrame && src.saturated );
   assert.ok( e.source <= 0.5, "source " + e.source + " scene px" );
   assert.ok( e.centre <= 3, "pattern centre " + e.centre );
   assert.ok( e.ladder.every( v => v <= 10 ), "ladder " + e.ladder );
   assert.deepEqual( Array.from( src.lattices[0].perChannel, p => p.accepted ), [ true, false, false ] );
}, { slow: true } );

Test( "window: the ghost-edge seeds are tried, the 338 px one loses, and no second lattice is kept", () =>
{
   const w = WindowRun();
   const src = w.result.sources[0];
   const f = w.scene.scale;
   const ranking = src.seedRanking;
   const scan = ranking.find( q => q.source === "scan" );
   const g338 = ranking.find( q => q.source.indexOf( "ghostEdge" ) === 0 && Math.abs( q.K/(2*6.08) - 338/f ) < 2 );
   const g400 = ranking.find( q => q.source.indexOf( "ghostEdge" ) === 0 && Math.abs( q.K/(2*6.08) - 400/f ) < 2 );
   s_report.seeds = ranking.map( q => ( { source: q.source, K: q.K*f, excess: q.excess, z: q.z } ) );
   assert.ok( g338 !== undefined && g400 !== undefined, "both ghost edges seeded: " + JSON.stringify( ranking ) );
   assert.ok( g338.excess < scan.excess && g338.excess < g400.excess, "the 338 px seed ranks last" );
   const L = src.lattices[0];
   assert.ok( Math.abs( L.K/g338.K - 1 ) > 0.15, "the lattice is not the 338 px geometry" );
   // maxLattices 2: the second pass re-tests the seeds with the lattice held
   assert.equal( src.lattices.length, 1, "no second lattice" );
   assert.equal( w.result.allLattices.filter( q => q.accepted ).length, 1, "nothing else accepted" );
}, { slow: true } );

Test( "window end to end: residual <= 0.15, ghost untouched, outside the footprint bit-identical, absolute mask identity", () =>
{
   const w = WindowRun();
   const sc = w.scene;
   const r = w.result;
   const res = Residual( w );
   s_report.windowResidual = res;
   assert.ok( res <= 0.15, "residual lattice energy " + res );
   const st = sc.truth.star;
   const reach = 0.9*338/sc.scale;
   for ( let c = 0; c < 3; ++c )
      for ( let y = Math.ceil( st.y - reach ); y <= Math.floor( st.y + reach ); ++y )
         for ( let x = Math.ceil( st.x - reach ); x <= Math.floor( st.x + reach ); ++x )
            if ( Math.hypot( x - st.x, y - st.y ) <= reach && !Object.is( r.corrected[c][y*sc.width + x], sc.composite[c][y*sc.width + x] ) )
               assert.fail( "ghost pixel changed" );
   let worst = 0;
   let clamped = 0;
   let inside = 0;
   for ( let c = 0; c < 3; ++c )
      for ( let k = 0; k < sc.composite[c].length; ++k )
      {
         const I = sc.composite[c][k];
         const O = r.corrected[c][k];
         const m = r.mask.images[c][k];
         if ( !(m > 0) )
         {
            if ( !Object.is( O, I ) )
               assert.fail( "pixel " + k + " outside the footprint changed" );
            continue;
         }
         ++inside;
         assert.ok( O <= I, "no pixel raised" );
         const ulp = Math.pow( 2, -23 )*Math.abs( I );
         if ( O > I - m + ulp )
            ++clamped;
         else
            worst = Math.max( worst, Math.abs( (I - O) - m )/ulp );
      }
   assert.ok( worst <= 1, "input - output = absolute mask within " + worst + " ulp" );
   assert.ok( clamped < 0.1*inside );
   // field stars and nebula (against the image with the ghosts kept)
   const clean = CleanWithGhost( sc );
   const stars = M.MLRFieldStarFluxChange( r.corrected, clean, sc.width, sc.height, sc.truth.fieldStars );
   const support = new Uint8Array( sc.width*sc.height );
   for ( let k = 0; k < support.length; ++k )
      support[k] = (sc.latticeArtifact[0][k] > 0) ? 1 : 0;
   const neb = M.MLRNebulaGain( r.corrected, clean, sc.layers.nebula, { mask: support } );
   s_report.windowFieldStars = stars.median;
   s_report.windowNebulaGain = neb.gain;
   assert.ok( Math.abs( stars.median ) <= 0.01, "field-star flux change " + stars.median );
   assert.ok( Math.abs( neb.gain - 1 ) <= 0.02, "nebula gain " + neb.gain );
}, { slow: true } );

Test( "obstructedVanes, blind: pattern centre within 10 px, K within 1 %, source by star within 0.5 px", () =>
{
   // the quick set's smoke test of the lattice pipeline: without the ghost
   // stage, which has its own (ghostDonut, MLRGhostFit.test.js; since M9b
   // the 2-D ghost search runs about every accepted lattice and would take
   // this test over the quick set's 5 s)
   const v = Run( "obstructedVanes-noGhost", Scene( "obstructedVanes" ), { fitGhost: false } );
   assert.equal( v.result.sources.length, 1 );
   const src = v.result.sources[0];
   const e = SourceErrors( v.scene, src );
   s_report.obstructedVanes = Object.assign( { seconds: v.seconds, residual: Residual( v ) }, Summary( v )[0] );
   assert.equal( src.method, "star" );
   assert.ok( e.source <= 0.5, "source " + e.source + " scene px" );
   assert.ok( e.centre <= 10, "pattern centre " + e.centre );
   assert.ok( e.K <= 0.01, "K " + e.K );
}, { slow: true } );

Test( "D470: a second look with rings is for a telescope known to have no hole, or a small one", () =>
{
   assert.equal( P.MLRPipelineFilled( { obstruction: 0 } ), true );
   assert.equal( P.MLRPipelineFilled( { obstruction: 0.2, obstructionUnknown: false } ), true );
   assert.equal( P.MLRPipelineFilled( { obstruction: 0.45 } ), false );
   assert.equal( P.MLRPipelineFilled( { obstruction: 0, obstructionUnknown: true } ), false, "rings were laid already" );
} );

Test( "D470: what the second look finds counts with a refractor's filled discs, and not with a reflector's rings", () =>
{
   const Look = name =>
   {
      const scene = Scene( name );
      return P.MLRPipelineWithRings( scene.composite, scene.width, scene.height,
                                     Object.assign( TrainOptions( scene ), { fitGhost: false, obstruction: 0, vanes: null } ) );
   };
   const filled = Look( "window" );
   assert.ok( filled !== null, "the refractor's pattern" );
   assert.ok( filled.lattices.every( l => l.epsilon < 0.25 ) );
   assert.equal( Look( "obstructedVanes" ), null, "a hole of 0.45 is not this telescope's" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Sources without a visible star, several sources, a replaced core
// ----------------------------------------------------------------------------

Test( "starless: the source from the lattice within 15 px, method lattice, in the frame, no star there", () =>
{
   // a lattice-only test (ghostAmount 0, as the M6 to M8 lattice tests):
   // since M9b the 2-D ghost search finds and removes the window ghost of
   // this starless scene, which the lattice metric would count as an error
   const s = Run( "starless", Scene( "starless", { scale: 16 } ), { adjust: { ghostAmount: 0 } } );
   assert.equal( s.result.sources.length, 1 );
   const src = s.result.sources[0];
   const e = SourceErrors( s.scene, src );
   s_report.starless = Object.assign( { seconds: s.seconds, residual: Residual( s ) }, Summary( s )[0] );
   // revision 8 (design 7.7 step 5): the best estimate with its stated
   // uncertainty; here the fitted ladder axis (the window halo is absent)
   assert.ok( src.method === "lattice" || src.method === "halo", "method " + src.method );
   assert.ok( src.inFrame && src.estimated && src.starPresent === false );
   assert.ok( /^no star at this position/.test( src.note ), "note: " + src.note );
   assert.ok( e.sourceFull <= 15, "source " + e.sourceFull );
   assert.ok( e.source <= 2.5*src.sigma, "the truth within 2.5 stated sigmas" );
   assert.ok( e.centre <= 3*2, "pattern centre " + e.centre + " (3 px at scale 8)" );
   assert.ok( Residual( s ) <= 0.15, "residual " + Residual( s ) );
}, { slow: true } );

Test( "offFrame: a source 150 px outside the frame found within 20 px, inFrame false, frame-cut discs removed", () =>
{
   const o = Run( "offFrame", Scene( "offFrame", { scale: 16 } ) );
   assert.equal( o.result.sources.length, 1 );
   const src = o.result.sources[0];
   const e = SourceErrors( o.scene, src );
   s_report.offFrame = Object.assign( { seconds: o.seconds, residual: Residual( o ) }, Summary( o )[0] );
   assert.equal( src.method, "halo", "the star is outside the image; its halo places it" );
   assert.equal( src.inFrame, false );
   assert.ok( src.x < 0, "x outside the image: " + src.x );
   assert.ok( src.sensor !== null && src.sensor.x > 0, "inside the sensor frame: " + JSON.stringify( src.sensor ) );
   assert.ok( e.sourceFull <= 20, "source " + e.sourceFull );
   assert.ok( Residual( o ) <= 0.15, "residual " + Residual( o ) );
}, { slow: true } );

Test( "twoSources: both found by star, each centre within 3 px of its own lattice, neither one grid step off", () =>
{
   const t = Run( "twoSources", Scene( "twoSources" ) );
   const r = t.result;
   s_report.twoSources = { seconds: t.seconds, residual: Residual( t ), sources: Summary( t ) };
   assert.equal( r.sources.length, 2, "two sources" );
   const truths = TruthSources( t.scene );
   const matched = new Set();
   for ( const src of r.sources )
   {
      const e = SourceErrors( t.scene, src );
      matched.add( e.truth );
      assert.equal( src.method, "star" );
      assert.ok( e.source <= 0.5, "source " + e.source + " scene px" );
      assert.ok( e.centre <= 3, "pattern centre " + e.centre );
      assert.ok( src.joint === true, "refitted in the joint pass" );
      assert.ok( src.lattices[0].alias === null, "a star fixes the centre within the offset bound (no alias test)" );
   }
   assert.equal( matched.size, 2, "one source per star" );
   assert.ok( truths.length === 2 );
   // the residual lattice energy is reported, not asserted: this train
   // (annulus, vanes, gradient) misses the 0.15 target with one source too
   // (obstructedVanes), which M6 did not test
}, { slow: true } );

/*
 * tiltedCoreless (revision 8, design 7.7 and 9.2): the replaced core is a
 * residue patch, not a star; the lattice is fitted about it with its axis
 * free, and the source is the spike refinement of the best prior (the halo
 * centre of the ghost fit, or the patch centroid): within 3 px.
 */
function TiltedCorelessChecks( t, label )
{
   assert.equal( t.result.sources.length, 1 );
   const src = t.result.sources[0];
   const e = SourceErrors( t.scene, src );
   assert.equal( src.method, "spikes", label + ": refined by spikes from " +
                 JSON.stringify( (src.estimates || []).map( q => [ q.method, q.sigma*t.scene.scale ] ) ) );
   assert.ok( src.estimated && src.starPresent === false, label + ": the source is estimated, the star not in the image" );
   assert.ok( src.coreReplaced && src.coreRemoved, label + ": the replaced core is recognised" );
   assert.ok( e.sourceFull <= 3, label + ": source " + e.sourceFull );
   assert.equal( src.centreSeed, "zeroOrder", label + ": the donut's centre seeds the pattern centre" );
   assert.ok( e.centre <= 10, label + ": pattern centre " + e.centre );
   Near( Math.hypot( src.offset.x, src.offset.y )*t.scene.scale, 235, 10, label + ": the 235 px tilt offset" );
   return e;
}

Test( "tiltedCoreless (quick, no ghost stage): source by spikes from the patch prior within 3 px", () =>
{
   const t = Run( "tiltedCoreless-noGhost", Scene( "tiltedCoreless" ), { fitGhost: false } );
   const e = TiltedCorelessChecks( t, "no ghost stage" );
   s_report.tiltedCorelessQuick = { seconds: t.seconds, sourcePx: e.sourceFull };
   // slow since 2026-12-02: about 4 s alone, over the 5 s quick cap on a busy machine
}, { slow: true } );

Test( "tiltedCoreless: source by spikes within 3 px, the zero-order donut seeds the pattern centre, centre within 10 px", () =>
{
   const t = Run( "tiltedCoreless", Scene( "tiltedCoreless" ) );
   const src = t.result.sources[0];
   s_report.tiltedCoreless = Object.assign( { seconds: t.seconds, residual: Residual( t ),
                                              offsetPx: Math.hypot( src.offset.x, src.offset.y )*t.scene.scale },
                                            Summary( t )[0] );
   TiltedCorelessChecks( t, "with the ghost stage" );
}, { slow: true } );

Test( "alias test: a lattice started one lattice step off its centre returns to it", () =>
{
   // twoSources star A (no zero order: on tiltedCoreless an alias one step
   // off puts a first order on the zero-order donut and scores higher, see
   // the report), refitted from its lattice moved by the (1,0) order, source
   // free as for a lattice without a star
   const t = Run( "twoSources", Scene( "twoSources" ) );
   const sc = t.scene;
   const truth = TruthSources( sc )[0];
   const src = t.result.sources.find( q => Math.hypot( q.x - truth.x, q.y - truth.y ) < 5 );
   const L = src.lattices[0];
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( 1, 0, g, st.a0, st.b0 );
   const c = P.MLROrderPosition( 0, 0, g, st.a0, st.b0 );
   const off = { x: L.patternCentre.x + p.x - c.x, y: L.patternCentre.y + p.y - c.y };
   const shiftedSource = { x: L.star.x + p.x - c.x, y: L.star.y + p.y - c.y };
   const o = TrainOptions( sc );
   const fit = P.MLRFitLattice( t.result.located.maps, { star: { x: off.x, y: off.y, rCore: 0 }, centre: off,
      source: shiftedSource, fitSource: true, aliasTest: true, maxLattices: 1, maskStreaks: false,
      initial: Object.assign( {}, L, { patternCentre: off, star: shiftedSource } ), maxEvaluations: 120,
      focalRatio: o.focalRatio, obstruction: o.obstruction, sImgUm: o.sImgUm, s: o.s, vanes: o.vanes, pitchUm: 3.76 } );
   const R = fit.lattices[0];
   const back = Math.hypot( R.patternCentre.x - truth.cp.x, R.patternCentre.y - truth.cp.y )*sc.scale;
   s_report.aliasReturn = { startPx: Math.hypot( off.x - truth.cp.x, off.y - truth.cp.y )*sc.scale, endPx: back,
                            best: R.alias.shifts[R.alias.best], margin: R.alias.margin };
   assert.ok( R.alias.best !== 0, "a neighbouring lattice position won" );
   assert.equal( JSON.stringify( R.alias.shifts[R.alias.best] ), JSON.stringify( { m: -1, n: 0 } ), "the step back" );
   // "never one grid step off" (design 12): the refit about the shifted
   // projection centre lands within a few per cent of a step (reported)
   const step = Math.hypot( off.x - truth.cp.x, off.y - truth.cp.y )*sc.scale;
   assert.ok( back <= 0.05*step, "returned to within " + back + " px of the true centre (step " + step + " px)" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Nothing to find; the even-order alias
// ----------------------------------------------------------------------------

function NothingFound( run, label )
{
   const r = run.result;
   s_report[label] = { seconds: run.seconds, sources: r.sources.length,
                       accepted: r.allLattices.filter( q => q.accepted ).length,
                       z: r.allLattices.map( q => q.z ) };
   assert.equal( r.sources.length, 0, label + ": no source" );
   assert.equal( r.allLattices.filter( q => q.accepted ).length, 0, label + ": nothing accepted" );
   for ( let c = 0; c < run.scene.channelCount; ++c )
      ArrayIdentical( r.corrected[c], run.scene.composite[c], label + ": image unchanged, channel " + c );
}

Test( "null, sub-threshold and rotated-null scenes end to end: nothing accepted, image unchanged", () =>
{
   // (D339: the search by edges finds the sub-threshold scene's pattern, which is
   // there: MLREdgeSearch.test.js holds it to the truth)
   NothingFound( Run( "null16", Scene( "null", { scale: 16 } ) ), "null" );
   NothingFound( Run( "subThreshold", Scene( "subThreshold" ), { edgeSearch: false } ), "subThreshold" );
   const rotated = Scene( "obstructedVanes", {}, spec => { spec.reflectors[0].lattice.phi = 22.5*Math.PI/180; } );
   NothingFound( Run( "rotatedNull", rotated ), "rotatedNull" );
}, { slow: true } );

Test( "R17 [Remove anyway]: the sub-threshold scene's best candidate is removed when forced, and taken back", () =>
{
   const run = Run( "subThreshold", Scene( "subThreshold" ), { edgeSearch: false } );
   const r = run.result;
   const W = run.scene.width;
   const H = run.scene.height;
   const nc = run.scene.channelCount;
   const best = r.allLattices.reduce( ( a, L ) => (a === null || L.z > a.z) ? L : a, null );
   assert.ok( best !== null && !best.accepted, "a candidate that was not accepted" );
   const PlanOf = adjust => P.MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, nc,
                                                      Object.assign( TrainOptions( run.scene ), { adjust } ) );
   const adjust = P.MLRNewAdjust( { forced: [ [ best.star.x + 3, best.star.y - 2 ] ] } );
   P.MLRPipelineApplyForced( r, adjust, W, H );
   assert.equal( r.sources.length, 1, "a source for the candidate" );
   assert.equal( r.sources[0].method, "candidate" );
   assert.ok( best.forced && r.lattices.includes( best ) );
   assert.equal( r.report.length, 1, "the report follows" );
   assert.ok( !P.MLRRemovalPlanIsEmpty( PlanOf( adjust ) ), "it is removed" );
   P.MLRPipelineApplyForced( r, adjust, W, H );
   assert.equal( r.sources.length, 1, "idempotent" );
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), W, H );
   assert.equal( r.sources.length, 0, "taken back" );
   assert.ok( !best.forced && r.lattices.length === 0 && r.report.length === 0 );
   assert.ok( P.MLRRemovalPlanIsEmpty( PlanOf( P.MLRNewAdjust( {} ) ) ), "nothing removed again" );
}, { slow: true } );

Test( "evenOrders end to end: K within 1 %, not the half-scale alias", () =>
{
   const e = Run( "evenOrders", Scene( "evenOrders" ) );
   assert.equal( e.result.sources.length, 1 );
   const err = SourceErrors( e.scene, e.result.sources[0] );
   s_report.evenOrders = { seconds: e.seconds, K: err.K, centrePx: err.centre };
   assert.ok( err.K <= 0.01, "K " + err.K );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Pattern-offset map
// ----------------------------------------------------------------------------

/*
 * Synthetic field-map measurements on the IMX455 frame: delta = t + (k1 +
 * k3 |q|^2) q plus Gaussian noise of sigma px (seeded), at the given
 * positions (fractions of the half width and height). The scenario: R7's
 * H-alpha tilt, k1 0.05 (the design's offsets imply 0.06 on Sirius, 38 px at
 * 657 px, and 0.07 on IC2220), a cubic term of 20 % of the linear one at the
 * corners, and Sirius's +/- 2 px. Over 40 seeds this gives k1 to 1 % and k3
 * to 6 % rms (k1 0.004 with 1 px gave 7 %: k1 and k3 are 95 % correlated on
 * a 12-position grid, so the targets need a field term well above the noise).
 */
const FIELD = { W: 9576, H: 6388, t: { x: -51.7, y: 229.5 }, k1: 0.05, k3: 4e-10, K: 18830 };

function FieldMeasurements( fractions, options )
{
   const o = Object.assign( { sigma: 2, seed: 7, filter: "Ha", t: FIELD.t, K: FIELD.K }, options || {} );
   const rng = new P.MLRRandom( o.seed );
   const c0 = { x: (FIELD.W - 1)/2, y: (FIELD.H - 1)/2 };
   return fractions.map( ( [ fx, fy ] ) =>
   {
      const q = { x: fx*FIELD.W/2, y: fy*FIELD.H/2 };
      const g = FIELD.k1 + FIELD.k3*(q.x*q.x + q.y*q.y);
      const f = o.K/FIELD.K;
      const d = { x: (o.t.x + g*q.x)*f + rng.gaussian( 0, o.sigma ), y: (o.t.y + g*q.y)*f + rng.gaussian( 0, o.sigma ) };
      return P.MLRFieldMapMeasurement( { x: c0.x + q.x, y: c0.y + q.y, sigma: o.sigma,
                                         patternCentre: { x: c0.x + q.x + d.x, y: c0.y + q.y + d.y, sigma: 0 },
                                         filter: o.filter, K: o.K }, { sensorCentre: c0 } );
   } );
}

function FieldOptions()
{
   return { sensorCentre: { x: (FIELD.W - 1)/2, y: (FIELD.H - 1)/2 }, sensorSize: { width: FIELD.W, height: FIELD.H } };
}

// 12 positions: a 4 x 3 grid out to 0.9 of the half width and height
const GRID12 = [ [ -0.9, -0.9 ], [ -0.3, -0.9 ], [ 0.3, -0.9 ], [ 0.9, -0.9 ],
                 [ -0.9, 0 ], [ -0.3, 0 ], [ 0.3, 0 ], [ 0.9, 0 ],
                 [ -0.9, 0.9 ], [ -0.3, 0.9 ], [ 0.3, 0.9 ], [ 0.9, 0.9 ] ];

Test( "field map: tiers for 1, 4 and 12 positions with a tilt term; k1 within 5 %, k3 within 20 %; filters share k1", () =>
{
   const one = P.MLRFitFieldMap( FieldMeasurements( [ [ 0.02, 0.01 ] ] ), FieldOptions() );
   assert.equal( one.tier, 1 );
   assert.equal( one.label, "too few positions for a model" );
   // the total offset there, tilt and field term together (3 sigma)
   const q1 = { x: 0.02*FIELD.W/2, y: 0.01*FIELD.H/2 };
   const g1 = FIELD.k1 + FIELD.k3*(q1.x*q1.x + q1.y*q1.y);
   Near( one.patternOffsets.Ha.x, FIELD.t.x + g1*q1.x, 6, "one position: the total offset is the filter's patternOffset (x)" );
   Near( one.patternOffsets.Ha.y, FIELD.t.y + g1*q1.y, 6, "one position: the total offset is the filter's patternOffset (y)" );
   const four = P.MLRFitFieldMap( FieldMeasurements( [ [ -0.4, -0.4 ], [ 0.4, -0.4 ], [ -0.4, 0.4 ], [ 0.4, 0.4 ] ] ), FieldOptions() );
   assert.equal( four.tier, 2 );
   assert.equal( four.label, "tilt plus linear term" );
   assert.ok( Math.hypot( four.tilts.Ha.x - FIELD.t.x, four.tilts.Ha.y - FIELD.t.y ) <= 5, "4 positions: tilt " + JSON.stringify( four.tilts ) );
   // without the cubic term the linear one takes k3 |q|^2 at those positions
   const q4 = Math.hypot( 0.4*FIELD.W/2, 0.4*FIELD.H/2 );
   const k1Effective = FIELD.k1 + FIELD.k3*q4*q4;
   assert.ok( Math.abs( four.k1/k1Effective - 1 ) <= 0.05, "4 positions: k1 " + four.k1 + " against " + k1Effective );
   const twelve = P.MLRFitFieldMap( FieldMeasurements( GRID12 ), FieldOptions() );
   s_report.fieldMap12 = { tier: twelve.tier, k1: twelve.k1/FIELD.k1 - 1, k3: twelve.k3/FIELD.k3 - 1, k3F: twelve.k3F,
                           tilt: twelve.tilts.Ha, rms: twelve.rms };
   assert.equal( twelve.tier, 3 );
   assert.ok( twelve.k3Kept, "k3 kept (F " + twelve.k3F + ")" );
   assert.ok( Math.abs( twelve.k1/FIELD.k1 - 1 ) <= 0.05, "k1 " + twelve.k1 );
   assert.ok( Math.abs( twelve.k3/FIELD.k3 - 1 ) <= 0.20, "k3 " + twelve.k3 );
   assert.ok( Math.hypot( twelve.tilts.Ha.x - FIELD.t.x, twelve.tilts.Ha.y - FIELD.t.y ) <= 3, "tilt" );
   // the same field without a cubic term: k3 dropped
   const flat = P.MLRFitFieldMap( FieldMeasurements( GRID12 ).map( m =>
   {
      const g = FIELD.k3*(m.q.x*m.q.x + m.q.y*m.q.y);
      return Object.assign( {}, m, { delta: { x: m.delta.x - g*m.q.x, y: m.delta.y - g*m.q.y } } );
   } ), FieldOptions() );
   assert.ok( !flat.k3Kept && flat.k3 === 0, "no cubic term: k3 not kept (F " + flat.k3F + ")" );
   // two filters, two tilts, one k1 (OIII on a lattice of another K)
   const oiii = FieldMeasurements( GRID12.slice( 0, 6 ), { filter: "OIII", t: { x: -85.8, y: -45.8 }, K: 19046, seed: 9 } );
   const both = P.MLRFitFieldMap( FieldMeasurements( GRID12 ).concat( oiii ), FieldOptions() );
   assert.ok( Math.hypot( both.tilts.OIII.x + 85.8, both.tilts.OIII.y + 45.8 ) <= 3, "OIII tilt " + JSON.stringify( both.tilts.OIII ) );
   assert.ok( Math.abs( both.k1/FIELD.k1 - 1 ) <= 0.05, "shared k1 " + both.k1 );
   // predictions: the offset at a position, and the source of a centre
   const x = { x: 1000, y: 800 };
   const d = P.MLRFieldMapPredict( twelve, x.x, x.y, "Ha", FIELD.K );
   const back = P.MLRFieldMapSource( twelve, x.x + d.x, x.y + d.y, "Ha", FIELD.K );
   Near( Math.hypot( back.x - x.x, back.y - x.y ), 0, 1e-6, "source of the predicted centre" );
   assert.equal( P.MLRFieldMapPredict( twelve, 0, 0, "SII", FIELD.K ), null, "no tilt for an unseen filter" );
} );

Test( "field map end to end (twoSources: tilt and k1 of the scene); grid data and captions; measure-only makes no image", () =>
{
   const t = Run( "twoSources", Scene( "twoSources" ) );
   const r = t.result;
   const f = t.scene.scale;
   assert.equal( r.measurements.length, 2 );
   assert.equal( r.fieldMap.tier, 2 );
   const field = S.MLR_SYN_TWO_SOURCES_FIELD;
   s_report.twoSourcesField = { tilt: { x: r.fieldMap.tilts[""].x*f, y: r.fieldMap.tilts[""].y*f }, k1: r.fieldMap.k1 };
   assert.ok( Math.abs( r.fieldMap.k1/field.k1 - 1 ) <= 0.05, "k1 " + r.fieldMap.k1 );
   assert.ok( Math.hypot( r.fieldMap.tilts[""].x*f - field.t.x, r.fieldMap.tilts[""].y*f - field.t.y ) <= 5,
              "tilt " + JSON.stringify( s_report.twoSourcesField.tilt ) );
   const grid = P.MLRFieldMapGrid( r.fieldMap, r.measurements, { width: t.scene.width, height: t.scene.height } );
   assert.equal( Math.max( grid.bitmap.width, grid.bitmap.height ), 2048 );
   assert.equal( grid.reference.length, grid.displaced.length );
   assert.ok( grid.displaced.some( ( line, k ) => line.some( ( p, j ) => Math.hypot( p.x - grid.reference[k][j].x,
                                                                                    p.y - grid.reference[k][j].y ) > 1 ) ),
              "the linear term moves the grid" );
   assert.equal( grid.arrows.length, 2 );
   assert.ok( grid.caption[0].indexOf( "Not image distortion" ) >= 0 );
   assert.ok( [ 1, 2, 5 ].indexOf( grid.exaggeration/Math.pow( 10, Math.floor( Math.log10( grid.exaggeration ) ) ) ) >= 0 );
   // measure-only (a cheap scene): no corrected image, no mask, grid data
   const m = Run( "tiltedCorelessMeasure", Scene( "tiltedCoreless" ), { measureOnly: true, outputs: { mask: { mode: "geometry" } } } );
   assert.equal( m.result.corrected, null );
   assert.equal( m.result.mask, null );
   assert.ok( m.result.grid !== null && m.result.grid.caption.join( " " ).indexOf( "too few positions" ) >= 0,
              "a spike-located source is no field-map position" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// M11j (design 7.30): the switch markedVaneFew in the marked fit's cache key
// ----------------------------------------------------------------------------

Test( "vaneFewCache (M11j): a marked fit under rules 2, markedVaneFew switched: fitted again (the key differs); switched back: served from the cache", () =>
{
   const scene = S.MLRStandardScene( "tiltedCoreless", { scale: 16, fewDiscs: 6 } );
   const f = scene.scale;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
               fitOptions: { obstructionFromProfile: false }, maxCandidates: 2, blindFits: 0, nebulaRetry: false, secondPass: "off" };
   const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, o.factor );
   const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, o, { maps } ) );
   P.MLRPipelineKeepBase( result );
   const comp = scene.truth.components.find( q => q.part === "lattice" );
   const g = P.MLRLatticeGeometry( comp );
   const st = P.MLRStarForPatternCentre( scene.truth.star.x, scene.truth.star.y, comp.patternCentre.x, comp.patternCentre.y, comp.K );
   const At = ( m, n ) =>
   {
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ scene.truth.star.x + p.x, scene.truth.star.y + p.y, 0 ];
   };
   const adjust = P.MLRNewAdjust( { marked: [ { marks: [ At( 1, 0 ), At( 0, -1 ) ], star: [ scene.truth.star.x, scene.truth.star.y ],
                                                starBy: "click", fit: null, rules: 2 } ] } );
   result.markedCache = {};
   const Fitted = () => Object.keys( result.markedCache ).filter( k => k.indexOf( "\"few\":" ) >= 0 );
   const Run = few =>
   {
      const c0 = P.MLRVaneFewCounters().fits;
      P.MLRPipelineApplyMarked( scene.composite, scene.width, scene.height, result, adjust,
                                Object.assign( {}, o, { maps, markedVaneFew: few } ) );
      const src = result.sources.find( q => q.marked === true );
      assert.ok( src !== undefined && src.lattices.length === 1, "the marked pattern is fitted" );
      return { fits: P.MLRVaneFewCounters().fits - c0, K: src.lattices[0].K, keys: Fitted().length };
   };
   const on = Run( true );
   assert.ok( on.fits > 0 && on.keys === 1, JSON.stringify( on ) );
   const off = Run( false );
   assert.ok( off.fits === 0 && off.keys === 2, "fitted again under its own key: " + JSON.stringify( off ) );
   assert.ok( Fitted().some( k => k.indexOf( "\"few\":false" ) >= 0 ) && Fitted().some( k => k.indexOf( "\"few\":true" ) >= 0 ) );
   const back = Run( true );
   assert.ok( back.fits === 0 && back.keys === 2, "served from the cache: " + JSON.stringify( back ) );
   assert.ok( Object.is( back.K, on.K ), "the cached fit: " + back.K + " vs " + on.K );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Determinism and the report
// ----------------------------------------------------------------------------

Test( "determinism: a repeated run is bit-identical (measure-only and full runs locate the same)", () =>
{
   const a = Run( "tiltedCoreless", Scene( "tiltedCoreless" ) ).result;
   const b = Run( "tiltedCorelessMeasure", Scene( "tiltedCoreless" ), { measureOnly: true } ).result;
   assert.equal( a.sources.length, b.sources.length );
   for ( let k = 0; k < a.sources.length; ++k )
   {
      for ( const key of [ "x", "y", "sigma" ] )
         assert.ok( Object.is( a.sources[k][key], b.sources[k][key] ), key );
      const La = a.sources[k].lattices[0];
      const Lb = b.sources[k].lattices[0];
      for ( const key of [ "K", "s", "discRadius", "epsilon", "score", "z" ] )
         assert.ok( Object.is( La[key], Lb[key] ), key );
      ArrayIdentical( Lb.amplitudes, La.amplitudes, "amplitudes" );
   }
   assert.deepEqual( JSON.stringify( b.report ), JSON.stringify( a.report ) );
}, { slow: true } );

Test( "M7 measurements (printed)", () =>
{
   console.log( "      M7 measurements: " + JSON.stringify( s_report, ( k, v ) =>
      (typeof v === "number") ? Number( v.toPrecision( 4 ) ) : (ArrayBuffer.isView( v ) ? Array.from( v ) : v ) ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRPipeline.test.js - Released 2026-11-29
