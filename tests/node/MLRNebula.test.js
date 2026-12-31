// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNebula.test.js - Released 2026-12-02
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
 * Bright nebula, a flat-topped star, the missing focal ratio (milestone
 * M11g, design 7.28, the revision 8.15 table of 9.1), through the built
 * pipeline on the obstructed scene's three options:
 *
 *    exclInert, exclArea, exclClass, exclCallers   the areas (D133, D134)
 *    nebulaRetry, nebulaNever                      the retry (D135; the
 *                                                  area suggested, the
 *                                                  null check's fallback)
 *    flatTopStar, flatTopNever                     the flat top (D138)
 *    ratioRetry                                    the second size (D141;
 *                                                  off by default, the
 *                                                  null check's fallback)
 *
 * A hard test fails with its switch off or its input ignored: each runs
 * that case too. nebulaNulls is MLRNebulaNulls.test.js (run by name).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
// (MLRRefit.js includes the pipeline: Refit amplitudes in the same context)
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

const KEYWORDS = [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ];

// the entries of tools/check-regression.js (its m11f level) and the plain
// obstructed scene
const ENTRIES = [
   { name: "nebula", scene: "obstructed", options: { nebula: true }, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "flatTopUnder", scene: "obstructed", options: { flatTopUnder: true }, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "slowRatio", scene: "obstructed", options: { slowRatio: true }, focalRatio: null, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "tiltedCoreless", options: {}, keywords: KEYWORDS,
     plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                    fitOptions: { obstructionFromProfile: false } } } }
];

// the patch of the nebula option (full-scale region x < 3600, y < 2250 and
// its 250 px taper, at the scene's scale of 8)
const AREA = [ 0, 0, 482, 313 ];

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

/*
 * The plan of an entry as the session makes it ({ focalRatio } replaces the
 * truth's; null leaves it out).
 */
function Plan( name, focalRatio )
{
   const entry = Entry( name );
   const scene = Scene( name );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const o = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: true, mask: null, grid: false } } );
   const N = (focalRatio !== undefined) ? focalRatio : ((entry.focalRatio === null) ? null : o.focalRatio);
   if ( N === null )
      delete o.focalRatio;
   else
      o.focalRatio = N;
   return T.MLRPlanRun( input, o );
}

/*
 * The pipeline on a scene with extra options (cached by key): { scene, plan,
 * options, result, seconds }. extra.focalRatio replaces the plan's (null:
 * none).
 */
function Run( name, extra )
{
   const key = name + "|" + JSON.stringify( extra || {} );
   if ( s_runs[key] === undefined )
   {
      const scene = Scene( name );
      const x = Object.assign( {}, extra || {} );
      const plan = Plan( name, x.focalRatio );
      delete x.focalRatio;
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      // (D339: what the drawn area and the retry do by themselves, without the
      // search by edges, which finds these scenes' patterns first)
      const options = Object.assign( {}, plan.pipeline, { edgeSearch: false }, x, { maps } );
      if ( x.fitOptions !== undefined )
         options.fitOptions = Object.assign( {}, plan.pipeline.fitOptions || {}, x.fitOptions );
      const t0 = Date.now();
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      P.MLRPipelineKeepBase( result );
      s_runs[key] = { scene, plan, options, maps, result, seconds: (Date.now() - t0)/1000 };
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

/*
 * The accepted lattice nearest the truth's K (a scene can hold a spurious
 * second one).
 */
function Main( r )
{
   const K = Truth( r.scene ).K;
   return Accepted( r ).reduce( ( p, q ) => (p === null || Math.abs( q.K - K ) < Math.abs( p.K - K )) ? q : p, null );
}

function ChangedInside( r, area )
{
   const sc = r.scene;
   let changed = 0;
   let n = 0;
   for ( let c = 0; c < sc.channelCount; ++c )
      for ( let y = area[1]; y < area[3]; ++y )
         for ( let x = area[0]; x < area[2]; ++x )
         {
            ++n;
            if ( r.result.corrected[c][y*sc.width + x] !== sc.composite[c][y*sc.width + x] )
               ++changed;
         }
   return changed/n;
}

/*
 * Every MLRLatticeRegionWeights() call while fn() runs: { factor, has (an
 * exclusion was given), zeroInside (the weights are 0 on the expected
 * area's raster of that grid) }.
 */
function SpyRegionWeights( expected, fn )
{
   const calls = [];
   const original = P.MLRLatticeRegionWeights;
   P.MLRLatticeRegionWeights = function( problem, grid, options )
   {
      const w = original( problem, grid, options );
      const e = (options !== undefined && options !== null && options.exclusion !== undefined) ? options.exclusion : null;
      const raster = P.MLRExclusionRaster( expected, grid );
      let zero = true;
      for ( let q = 0; q < raster.length; ++q )
         if ( raster[q] && w[q] !== 0 )
            zero = false;
      calls.push( { factor: grid.factor, has: !P.MLRExclusionIsEmpty( e ), zeroInside: zero } );
      return w;
   };
   try
   {
      fn();
   }
   finally
   {
      P.MLRLatticeRegionWeights = original;
   }
   return calls;
}

// ----------------------------------------------------------------------------
// The areas (D133, D134)
// ----------------------------------------------------------------------------

Test( "exclInert: exclusion null and with empty areas give the run without it bit for bit; the class rule is not evaluated", () =>
{
   const base = Run( "tiltedCoreless" );
   for ( const extra of [ { exclusion: null }, { exclusion: { areas: [] } } ] )
   {
      const before = P.MLRExclusionCounters().classRule;
      const r = Run( "tiltedCoreless", extra );
      assert.equal( P.MLRExclusionCounters().classRule, before, "the class rule was evaluated" );
      assert.equal( r.result.lattices.length, base.result.lattices.length );
      for ( let k = 0; k < base.result.lattices.length; ++k )
         for ( const key of [ "K", "s", "discRadius", "epsilon", "z", "score", "sumZ" ] )
            assert.ok( Object.is( r.result.lattices[k][key], base.result.lattices[k][key] ), key );
      for ( let c = 0; c < base.scene.channelCount; ++c )
         assert.ok( Buffer.compare( Buffer.from( new Float32Array( r.result.corrected[c] ).buffer ),
                                    Buffer.from( new Float32Array( base.result.corrected[c] ).buffer ) ) === 0,
                    "corrected channel " + c );
      assert.equal( r.result.located.exclusion, undefined );
      assert.ok( r.result.lattices.every( L => L.notMeasured === undefined && L.exclusion === undefined ) );
      assert.equal( r.result.retry, undefined );
   }
}, { slow: true } );

Test( "exclArea (hard): nebula, nothing accepted as it is; with one rectangle over the patch accepted, K within 0.5 %, the centre within 4 px, the image corrected inside the rectangle", () =>
{
   // (the retry off, M11i's third step too: what the drawn area does alone)
   const asIs = Run( "nebula", { nebulaRetry: false, discSkyRetry: false } );
   assert.equal( Accepted( asIs ).length, 0, "the area ignored: nothing accepted" );
   const r = Run( "nebula", { nebulaRetry: false, exclusion: { areas: [ AREA ] } } );
   const L = Main( r );
   assert.ok( L !== null, "accepted with the area" );
   const t = Truth( r.scene );
   assert.ok( Math.abs( L.K/t.K - 1 ) < 0.005, "K " + L.K + " against " + t.K );
   const d = Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y );
   assert.ok( d < 4, "centre " + d.toFixed( 2 ) + " px off" );
   assert.equal( L.exclusion, "drawn" );
   assert.ok( Array.isArray( L.notMeasured ), "notMeasured with an area" );
   assert.ok( ChangedInside( r, AREA ) > 0.1, "corrected inside the rectangle: " + ChangedInside( r, AREA ) );
   assert.equal( r.result.retry, undefined, "found at the first attempt" );
   const rep = r.result.report[0].lattices.find( q => q.accepted );
   assert.equal( rep.exclusion, "drawn" );
}, { slow: true } );

Test( "exclClass (hard): the classes the area hides are in notMeasured with amplitude 0 and leave the summed z; with the rule off their error is recorded beside the others'", () =>
{
   const on = Main( Run( "nebula", { nebulaRetry: false, exclusion: { areas: [ AREA ] } } ) );
   const off = Main( Run( "nebula", { nebulaRetry: false, exclusion: { areas: [ AREA ] }, fitOptions: { exclusionClassRule: false } } ) );
   assert.ok( on !== null && off !== null );
   assert.ok( on.notMeasured.length > 0, "a class hidden" );
   assert.equal( off.notMeasured.length, 0, "no class hidden with the rule off" );
   const ids = on.classes;
   for ( const id of on.notMeasured )
   {
      const j = ids.indexOf( id );
      assert.ok( j >= 0, id );
      for ( const pc of on.perChannel )
         assert.equal( pc.amplitudes[j], 0, id + " amplitude" );
      // with the rule off: measured, with an error well over the others'
      const sig = off.perChannel[0].sigma;
      const others = [];
      for ( let k = 0; k < sig.length; ++k )
         if ( k !== j && off.perChannel[0].amplitudes[k] !== 0 )
            others.push( sig[k] );
      const median = P.MLRMedian( others );
      assert.ok( off.perChannel[0].amplitudes[j] !== 0 && sig[j] > 3*median, id + ": sigma " + sig[j] + " against " + median );
   }
   assert.ok( on.sumZ > off.sumZ, "summed z " + on.sumZ + " against " + off.sumZ + " with the class added in" );
   const rep = Run( "nebula", { nebulaRetry: false, exclusion: { areas: [ AREA ] } } ).result.report[0];
   assert.equal( JSON.stringify( rep.lattices.find( q => q.accepted ).notMeasured ), JSON.stringify( on.notMeasured ) );
   assert.ok( /^(1 class lies|\d+ classes lie) in the left-out area and (was|were) not measured\.$/.test( P.MLRExclusionInfoLines( on )[0] ),
              P.MLRExclusionInfoLines( on )[0] );
}, { slow: true } );

Test( "exclCallers: with an area every fit's region weights are 0 there at its own grid: the star fits and the finer pass, Add star, a marked fit, Refit amplitudes", () =>
{
   // the finer pass: the near-miss scene of MLRSecondPass.test.js, at fit
   // factor 4, refitted at 2
   const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
   spec.nebula.amplitude = [ 0 ];
   spec.fieldStars.density = 0;
   spec.noise.sigma = spec.noise.sigma.map( v => 4*v );
   spec.amplitudes.filter.lattice = [ spec.amplitudes.filter.lattice[0].map( v => 0.1*v ) ];
   const sc = S.MLRSyntheticScene( spec );
   const corner = { areas: [ [ 600, 0, sc.width, 120 ] ], cells: null };
   const maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 4 );
   let located = null;
   const finer = SpyRegionWeights( corner, () =>
   {
      located = P.MLRLocateSources( sc.composite, sc.width, sc.height, {
         focalRatio: 6.8, obstruction: 0.39, sImgUm: 7.52*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale, factor: 4,
         s: 0.6563/3.76, maxSources: 1, blindFits: 1, vanes: { anglesDeg: [ 40, 129.5 ] }, maps, secondPass: "force",
         exclusion: corner, fitOptions: { acceptRefinedPupil: false } } );
   } );
   assert.ok( finer.some( c => c.factor === 4 ) && finer.some( c => c.factor === 2 ), "the first fits and the finer pass: " +
              JSON.stringify( Array.from( new Set( finer.map( c => c.factor ) ) ) ) );
   assert.ok( finer.every( c => c.has && c.zeroInside ), "every fit with the area" );
   // Add star, a marked fit and Refit amplitudes on obstructedVanes
   const box = { areas: [ [ 600, 0, 729, 120 ] ], cells: null };
   const auto = Run( "obstructedVanes", { exclusion: box } );
   const L0 = auto.result.lattices[0];
   assert.ok( L0 !== undefined && L0.exclusion === "drawn", "found with the area" );
   const none = Run( "obstructedVanes", { exclusion: box, maxSources: 0 } );
   const star = auto.result.sources[0];
   const add = SpyRegionWeights( box, () =>
   {
      const r = P.MLRPipelineApplyMarked( none.scene.composite, none.scene.width, none.scene.height, none.result,
                                          P.MLRNewAdjust( { added: [ [ star.x + 2, star.y - 1 ] ] } ), none.options );
      assert.equal( r.added[0].status, "accepted" );
   } );
   assert.ok( add.length > 0 && add.every( c => c.has && c.zeroInside ), "Add star: " + add.length + " fits" );
   const g = P.MLRLatticeGeometry( L0 );
   const st = P.MLRStarForPatternCentre( L0.star.x, L0.star.y, L0.patternCentre.x, L0.patternCentre.y, L0.K );
   const At = ( m, n ) =>
   {
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ L0.star.x + p.x, L0.star.y + p.y, 0 ];
   };
   const marked = SpyRegionWeights( box, () =>
   {
      const r = P.MLRPipelineApplyMarked( auto.scene.composite, auto.scene.width, auto.scene.height, auto.result,
                                          P.MLRNewAdjust( { marked: [ { marks: [ At( 1, 0 ), At( -1, 0 ) ], star: [ star.x, star.y ],
                                                                        starBy: "auto", fit: null } ] } ), auto.options );
      assert.equal( r.entries[0].status, "fitted" );
   } );
   assert.ok( marked.length > 0 && marked.every( c => c.has && c.zeroInside ), "marked fit: " + marked.length + " fits" );
   // back to the detection, then Refit amplitudes
   P.MLRPipelineApplyMarked( auto.scene.composite, auto.scene.width, auto.scene.height, auto.result, P.MLRNewAdjust( {} ),
                             auto.options );
   const refit = SpyRegionWeights( box, () =>
   {
      P.MLRRefitApply( auto.scene.composite, auto.scene.width, auto.scene.height, auto.result, P.MLRNewAdjust( {} ), auto.options );
   } );
   assert.ok( refit.length > 0 && refit.every( c => c.has && c.zeroInside ), "Refit amplitudes: " + refit.length + " solves" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The retry (D135)
// ----------------------------------------------------------------------------

Test( "nebulaRetry (hard): nebula with the defaults, the first attempt accepts nothing and the retry suggests the automatic area (the null check's fallback); Use suggested area and Detect again finds it; with nebulaRetryAuto the retry accepts with it and a later Refit amplitudes uses it; off, nothing", () =>
{
   const t = Truth( Scene( "nebula" ) );
   const Close = ( L, tol ) =>
   {
      assert.ok( Math.abs( L.K/t.K - 1 ) < (tol || 0.005), "K " + L.K + " against " + t.K );
      const d = Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y );
      assert.ok( d < 4, "centre " + d.toFixed( 2 ) + " px off" );
   };
   // the defaults: the cells only suggested (design 7.28, the null check:
   // 11 of 400 null runs were accepted through them). M11i: without the
   // retry's third step, which finds this pattern by itself
   // (MLRPlaneRetry.test.js, planeNever's note)
   const r = Run( "nebula", { discSkyRetry: false } );
   const retry = r.result.retry;
   assert.ok( retry !== undefined, "the retry ran" );
   assert.ok( retry.cells >= 0.10 && retry.cells <= 0.65, "cells " + retry.cells );
   assert.equal( retry.suggested, true );
   assert.equal( retry.accepted, false );
   assert.equal( retry.steps.length, 0, "no fit with the suggested cells: " + JSON.stringify( retry.steps ) );
   assert.equal( Accepted( r ).length, 0 );
   assert.ok( /^Bright nebula covers \d+ % of the image and may hide the reflections\. Press Use suggested area /
                 .test( P.MLRRetryStatusLine( r.result.located ) ), P.MLRRetryStatusLine( r.result.located ) );
   // Use suggested area: at most eight rectangles, none holding the star,
   // then Detect again finds the lattice at the first attempt
   const W = r.scene.width;
   const H = r.scene.height;
   const areas = P.MLRRetrySuggestedAreas( r.result.located, W, H, 8 );
   const star = r.scene.truth.star;
   assert.ok( areas.length >= 1 && areas.length <= 8, JSON.stringify( areas ) );
   assert.ok( areas.every( a => !(star.x >= a[0] && star.x < a[2] && star.y >= a[1] && star.y < a[3]) ), "a rectangle holds the star" );
   const share = P.MLRExclusionShare( P.MLRExclusionNormalize( { areas, cells: null }, W, H ), W, H );
   assert.ok( share >= retry.cells && share <= retry.cells + 0.15, "the rectangles' share " + share + " against " + retry.cells );
   const used = Run( "nebula", { exclusion: { areas } } );
   const Lu = Main( used );
   assert.ok( Lu !== null && used.result.retry === undefined, "found at the first attempt with the suggested areas" );
   // (the eight rectangles cover 42.9 % against the cells' 39.3 %; K came
   // out 0.56 % long and the centre 1.4 px off, so 1 % here; design 7.28,
   // "As built (M11g)")
   Close( Lu, 0.01 );
   // nebulaRetryAuto (as designed first): the retry fits with the cells
   const auto = Run( "nebula", { nebulaRetryAuto: true } );
   assert.ok( auto.result.retry.steps.length >= 1 && auto.result.retry.steps.every( s => s.step === 2 ),
              JSON.stringify( auto.result.retry.steps ) );
   assert.ok( auto.result.retry.accepted === true && auto.result.retry.suggested === false );
   const L = Main( auto );
   assert.ok( L !== null, "accepted through the retry" );
   assert.equal( L.exclusion, "auto" );
   Close( L );
   assert.ok( auto.result.located.exclusion !== undefined && auto.result.located.exclusion.cells !== null, "located.exclusion" );
   assert.ok( /^Found with the bright nebula left out of the search \(\d+ % of the image, shown in the preview\)\.$/
                 .test( P.MLRRetryStatusLine( auto.result.located ) ), P.MLRRetryStatusLine( auto.result.located ) );
   // Refit amplitudes solves on the same weights
   const cells = auto.result.located.exclusion;
   const refit = SpyRegionWeights( cells, () =>
   {
      P.MLRRefitApply( auto.scene.composite, auto.scene.width, auto.scene.height, auto.result, P.MLRNewAdjust( {} ), auto.options );
   } );
   assert.ok( refit.length > 0 && refit.every( c => c.has && c.zeroInside ), "Refit amplitudes with the cells" );
   // off: nothing, no suggestion (the focal ratio is known: no retry; M11i:
   // nor the third step)
   const off = Run( "nebula", { nebulaRetry: false, discSkyRetry: false } );
   assert.equal( Accepted( off ).length, 0 );
   assert.equal( off.result.retry, undefined );
}, { slow: true } );

Test( "nebulaNever: scenes found at the first attempt (obstructedVanes, tiltedCoreless, flatTopUnder) have no retry, and equal the m11f options' run bit for bit", () =>
{
   for ( const name of [ "obstructedVanes", "tiltedCoreless" ] )
   {
      const a = Run( name );
      const b = Run( name, { nebulaRetry: false, flatTopStar: false, discSizeRetry: false } );
      assert.equal( a.result.retry, undefined, name );
      assert.ok( Accepted( a ).length > 0, name + ": accepted" );
      assert.equal( a.result.lattices.length, b.result.lattices.length );
      for ( let k = 0; k < a.result.lattices.length; ++k )
         for ( const key of [ "K", "s", "discRadius", "epsilon", "z", "score", "sumZ" ] )
            assert.ok( Object.is( a.result.lattices[k][key], b.result.lattices[k][key] ), name + " " + key );
      for ( let c = 0; c < a.scene.channelCount; ++c )
         assert.ok( Buffer.compare( Buffer.from( new Float32Array( a.result.corrected[c] ).buffer ),
                                    Buffer.from( new Float32Array( b.result.corrected[c] ).buffer ) ) === 0, name + " channel " + c );
   }
   // flatTopUnder is found through the flat-topped star, at the first attempt
   assert.equal( Run( "flatTopUnder" ).result.retry, undefined, "flatTopUnder" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The flat top (D138)
// ----------------------------------------------------------------------------

Test( "flatTopStar (hard): flatTopUnder, off the star is not among the star fits; on it is the first, one fit more, accepted, the source within 1.5 px; brightest is not at the border", () =>
{
   const star = Scene( "flatTopUnder" ).truth.star;
   const Near = c => Math.hypot( c.x - star.x, c.y - star.y ) < 3;
   const off = Run( "flatTopUnder", { flatTopStar: false } );
   const fitsOff = off.result.located.candidates.filter( c => c.kind === "star" );
   assert.ok( !fitsOff.some( Near ), "off: the star is not tried" );
   assert.equal( Accepted( off ).filter( L => Math.hypot( L.star.x - star.x, L.star.y - star.y ) < 3 ).length, 0, "off: not found" );
   const on = Run( "flatTopUnder" );
   const fitsOn = on.result.located.candidates.filter( c => c.kind === "star" );
   assert.ok( fitsOn.length > 0 && Near( fitsOn[0] ) && fitsOn[0].flatTopStar === true, "on: the first star fit" );
   assert.equal( fitsOn.length, fitsOff.length + 1, "one fit more" );
   const src = on.result.sources.find( s => Math.hypot( s.x - star.x, s.y - star.y ) < 1.5 );
   assert.ok( src !== undefined, "a source within 1.5 px of the star" );
   assert.ok( src.lattices[0].accepted, "accepted" );
   const det = on.result.located.detection;
   assert.ok( det.brightest !== null && det.brightest.atBorder !== true, "brightest not at the border" );
   assert.ok( Math.hypot( det.brightest.x - star.x, det.brightest.y - star.y ) < 4, "brightest is the star" );
}, { slow: true } );

Test( "flatTopNever: on the scenes run here, brightest is already bright by today's rule, so the flat-top star is never added", () =>
{
   for ( const name of [ "obstructedVanes", "tiltedCoreless", "nebula", "slowRatio" ] )
   {
      // (M11i: the retry's third step does not change the detection; the
      // runs without it are those of the tests above)
      const r = Run( name, (name === "nebula" || name === "slowRatio") ? { discSkyRetry: false } : undefined );
      const det = r.result.located.detection;
      const fluxes = det.candidates.map( c => c.flux );
      const median = P.MLRMedian( fluxes );
      const b = det.brightest;
      assert.ok( b === null || b.saturatedArea >= 5 || b.flux >= 20*median, name + ": brightest not bright" );
      assert.ok( !r.result.located.candidates.some( c => c.flatTopStar === true ), name + ": a flat-top star fit" );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// The second disc size (D141)
// ----------------------------------------------------------------------------

Test( "ratioRetry (hard): slowRatio without the focal ratio and discSizeRetry on, the retry accepts at 0.060 K with the disc within 3 %; with the ratio found at the first attempt; with the default (off, the null check's fallback) nothing", () =>
{
   // (D371 tries other sizes in the search itself and finds it there: off,
   // but for the last check)
   const r = Run( "slowRatio", { discSizeRetry: true, sizeTries: false } );
   const retry = r.result.retry;
   assert.ok( retry !== undefined, "the retry ran" );
   assert.equal( retry.steps[0].step, 1 );
   assert.equal( retry.steps[0].discPerK, 0.060 );
   assert.equal( retry.accepted, true );
   const L = Main( r );
   assert.ok( L !== null && L.discSizeAssumed === 0.060, "accepted at the second size" );
   const t = Truth( r.scene );
   assert.ok( Math.abs( L.discRadius/t.discRadius - 1 ) < 0.03, "disc " + L.discRadius + " against " + t.discRadius );
   assert.ok( !(r.plan.pipeline.focalRatio > 0), "the focal ratio still unknown" );
   const rep = r.result.report.find( s => s.lattices.some( q => q.discSizeAssumed === 0.060 ) );
   assert.ok( rep !== undefined, "the report says the size was assumed" );
   assert.ok( /disc size was measured on the reflections \(about f\/8\.\d/.test( P.MLRExclusionInfoLines( L ).join( " " ) ), P.MLRExclusionInfoLines( L ).join( " " ) );
   const given = Run( "slowRatio", { focalRatio: Scene( "slowRatio" ).truth.instrument.focalRatio } );
   assert.ok( Main( given ) !== null, "with the ratio: accepted" );
   assert.equal( given.result.retry, undefined, "with the ratio: no retry" );
   assert.ok( Main( given ).discSizeAssumed === undefined );
   // (M11i: without the retry's third step, as M11g's defaults)
   const off = Run( "slowRatio", { discSkyRetry: false, sizeTries: false } );
   assert.ok( Main( off ) === null || Math.abs( Main( off ).K/t.K - 1 ) > 0.05, "the default (off): the pattern is not found" );
   assert.ok( off.result.retry === undefined || off.result.retry.steps.every( q => q.step !== 1 ), "the default: no second size" );
   const tries = Run( "slowRatio", { discSkyRetry: false } );
   assert.ok( Main( tries ) !== null && Math.abs( Main( tries ).K/t.K - 1 ) < 0.01 && Math.abs( Main( tries ).discRadius/t.discRadius - 1 ) < 0.03, "D371" );
   assert.equal( tries.result.retry, undefined, "D371: no retry" );
}, { slow: true } );

Test( "starAlone (D463): with no star bright by the rule, the one that outshines all others is tried: 10 times the median flux and 3 times the next; not at the border, not among equals, not in an image without stars", () =>
{
   const Star = ( flux, atBorder ) => ( { x: 0, y: 0, flux, atBorder: atBorder === true } );
   const Alone = stars =>
   {
      const f = stars.map( q => q.flux ).sort( ( a, b ) => a - b ), n = f.length;
      return P.MLRLocateStarAlone( stars, (n === 0) ? 0 : (f[(n - 1) >> 1] + f[n >> 1])/2 );
   };
   // the fluxes of a real short stack: the star is 17 times the median, 4 times the next
   const field = [ 18.6, 9.8, 7.6, 10.1, 71.2, 4.8, 3.8, 3.3, 2.9, 3.1, 2.8, 2.7 ].map( f => Star( f ) );
   assert.equal( Alone( field ), field[4] );
   assert.equal( Alone( field.concat( Star( 30 ) ) ), null, "another one a third as bright: neither stands out" );
   assert.equal( Alone( [ 9, 1, 1, 1, 1 ].map( f => Star( f ) ) ), null, "under 10 times the median" );
   assert.equal( Alone( field.map( ( q, i ) => (i === 4) ? Star( 71.2, true ) : q ) ), null, "at the border: the edge stage's" );
   assert.equal( Alone( [] ), null );
   assert.equal( Alone( [ Star( 5 ) ] ), null, "one star alone is its own median" );
} );

// ----------------------------------------------------------------------------
// EOF MLRNebula.test.js - Released 2026-12-02
