// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRUserSources.test.js - Released 2026-12-01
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
 * Sources the user adds or deletes (milestone M11a, design 7.23): Add star
 * (D73: MLRAdjust.added; MLRPipelineApplyMarked() fits the star as the
 * detection fits a bright star, with its acceptance; the refusals; the null
 * scene; removing it) and Delete source (D89: MLRAdjust.deleted; the source
 * out of the result and back).
 *
 * M11h (design 7.29, D143 to D147; design 9.1's revision 8.16 table): the
 * marked fit under rules 2: markSecondFit, markSecondNever, markGhostCentre,
 * markCarried (on the obstructed scene's options nebulaUnder and
 * ghostSecond); markEvidence (D478, design 7.118): a fit that jumped.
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

const s_cache = {};

/*
 * A scene of tests/pi (or another scene drawn with an entry's plan)
 * detected as the session does, with extra pipeline options: { scene,
 * plan, options, result, report (the detection's, JSON) }.
 */
function Detect( entryName, sceneName, extra )
{
   const key = entryName + "|" + (sceneName || "") + "|" + JSON.stringify( extra || {} );
   if ( s_cache[key] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === entryName );
      const scene = S.MLRStandardScene( sceneName || entry.name, entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const options = Object.assign( {}, plan.pipeline, extra || {}, { maps } );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      P.MLRPipelineKeepBase( result );
      s_cache[key] = { scene, plan, options, result, report: JSON.stringify( result.report ) };
   }
   return s_cache[key];
}

function ApplyAdjust( d, fields, extra )
{
   return P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, P.MLRNewAdjust( fields ),
                                    Object.assign( {}, d.options, extra || {} ) );
}

function Apply( d, added, extra )
{
   return ApplyAdjust( d, (added.length > 0) ? { added } : {}, extra );
}

// ----------------------------------------------------------------------------

Test( "MLRAdjust.added: in the JSON only when set, not default, AddStar and RemoveStar, at most four", () =>
{
   const a0 = P.MLRNewAdjust( {} );
   assert.equal( a0.added.length, 0 );
   assert.ok( !/added/.test( P.MLRAdjustToJSON( a0 ) ), "absent from an untouched adjust's JSON" );
   const a1 = P.MLRAdjustAddStar( a0, 120.5, 340 );
   assert.equal( JSON.stringify( a1.added ), "[[120.5,340]]" );
   assert.ok( !P.MLRAdjustIsDefault( a1 ), "an added star is not the default" );
   assert.equal( JSON.stringify( P.MLRNewAdjust( JSON.parse( P.MLRAdjustToJSON( a1 ) ) ).added ), "[[120.5,340]]", "round trip" );
   const a2 = P.MLRAdjustAddStar( a1, 10, 20 );
   assert.equal( JSON.stringify( P.MLRAdjustRemoveStar( a2, 0 ).added ), "[[10,20]]" );
   assert.ok( !/added/.test( P.MLRAdjustToJSON( P.MLRAdjustRemoveStar( a1, 0 ) ) ), "the last one removed: absent" );
   assert.throws( () => P.MLRNewAdjust( { added: [ [ 1, 1 ], [ 2, 2 ], [ 3, 3 ], [ 4, 4 ], [ 5, 5 ] ] } ), /at most 4/ );
   assert.throws( () => P.MLRNewAdjust( { added: [ [ 1 ] ] } ) );
} );

Test( "Add star (obstructedVanes): with the star kept out of the search, the added star gets the automatic fit; again from the cache; removing it gives the detection back bit for bit", () =>
{
   const auto = Detect( "obstructedVanes" );
   const L0 = auto.result.lattices[0];
   const src0 = auto.result.sources[0];
   const d = Detect( "obstructedVanes", null, { maxSources: 0 } );
   assert.equal( d.result.sources.length, 0, "nothing found with maxSources 0" );
   // a click a few pixels off the star
   const r = Apply( d, [ [ src0.x + 2.5, src0.y - 1.5 ] ] );
   assert.equal( r.added[0].status, "accepted", JSON.stringify( r.added ) );
   const s = d.result.sources.find( q => q.added === true );
   assert.ok( s !== undefined && s.method === "star" && s.addedEntry === 0, "an added source" );
   assert.ok( Math.hypot( s.x - src0.x, s.y - src0.y ) < 0.5, "the star measured at " + s.x + ", " + s.y );
   const L = s.lattices[0];
   assert.ok( L.accepted === true && L.forced !== true, "accepted by the detection's rule, not forced" );
   assert.ok( Math.abs( L.K/L0.K - 1 ) < 0.001, "K " + L.K + " against " + L0.K );
   assert.ok( Math.hypot( L.patternCentre.x - L0.patternCentre.x, L.patternCentre.y - L0.patternCentre.y ) < 2, "centre" );
   const rep = d.result.report.find( q => q.id === s.id );
   assert.ok( rep.added === true && rep.addedEntry === 0, "the report says added" );
   // again: from the cache, the same lattice
   Apply( d, [ [ src0.x + 2.5, src0.y - 1.5 ] ] );
   assert.equal( d.result.sources.find( q => q.added === true ).lattices[0].K, L.K );
   // removed: the detection's report exactly
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "Add star refusals: a point on a source, a point of empty sky; the detection's result unchanged", () =>
{
   const d = Detect( "obstructedVanes" );
   const src = d.result.sources[0];
   const r1 = Apply( d, [ [ src.x + 3, src.y - 2 ] ] );
   assert.equal( r1.added[0].status, "refused" );
   assert.ok( /already/.test( r1.added[0].message ), r1.added[0].message );
   assert.equal( JSON.stringify( d.result.report ), d.report, "nothing changed" );
   // empty sky: the point of a coarse grid farthest from every star the
   // detection saw and from the source
   const stars = (d.result.located.detection.candidates || []).map( c => [ c.x, c.y ] ).concat( [ [ src.x, src.y ] ] );
   let best = null;
   for ( let y = 60; y < d.scene.height - 60; y += 40 )
      for ( let x = 60; x < d.scene.width - 60; x += 40 )
      {
         const dmin = Math.min( ...stars.map( p => Math.hypot( p[0] - x, p[1] - y ) ) );
         if ( best === null || dmin > best.d )
            best = { x, y, d: dmin };
      }
   const r2 = Apply( d, [ [ best.x, best.y ] ] );
   assert.equal( r2.added[0].status, "refused", "(" + best.x + ", " + best.y + "): " + JSON.stringify( r2.added ) );
   assert.ok( /No star was found/.test( r2.added[0].message ), r2.added[0].message );
   assert.ok( r2.dropped.length === 1 && /was not used/.test( r2.dropped[0] ) );
   assert.equal( JSON.stringify( d.result.report ), d.report, "nothing changed" );
}, { slow: true } );

Test( "Add star on the null scene (no pattern): never accepted, nothing removed", () =>
{
   const d = Detect( "window", "null" );
   const star = d.scene.truth.star;
   const r = Apply( d, [ [ star.x, star.y ] ] );
   assert.ok( r.added[0].status !== "accepted", JSON.stringify( r.added ) );
   assert.ok( !d.result.lattices.some( L => L.accepted || L.forced ), "no lattice removed" );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Delete source (D89)

Test( "MLRAdjust.deleted: in the JSON only when set, not default, DeleteSource and RestoreSource, at most eight", () =>
{
   const a0 = P.MLRNewAdjust( {} );
   assert.equal( a0.deleted.length, 0 );
   assert.ok( !/deleted/.test( P.MLRAdjustToJSON( a0 ) ) );
   const a1 = P.MLRAdjustDeleteSource( a0, 512.25, 77 );
   assert.equal( JSON.stringify( a1.deleted ), "[[512.25,77]]" );
   assert.ok( !P.MLRAdjustIsDefault( a1 ) );
   assert.equal( JSON.stringify( P.MLRNewAdjust( JSON.parse( P.MLRAdjustToJSON( a1 ) ) ).deleted ), "[[512.25,77]]" );
   assert.ok( !/deleted/.test( P.MLRAdjustToJSON( P.MLRAdjustRestoreSource( a1, 0 ) ) ) );
   const nine = [];
   for ( let k = 0; k < 9; ++k )
      nine.push( [ k, k ] );
   assert.throws( () => P.MLRNewAdjust( { deleted: nine } ), /at most 8/ );
} );

Test( "Delete source (obstructedVanes): the source out of the result and nothing removed for it, its lattice offered to nothing; an entry that matches nothing is ignored with a line; restoring gives the detection back bit for bit", () =>
{
   const d = Detect( "obstructedVanes" );
   const src = d.result.sources[0];
   const id = src.id;
   const r = ApplyAdjust( d, { deleted: [ [ src.x + 3, src.y - 2 ] ] } );
   assert.equal( r.deleted[0].sourceId, id, JSON.stringify( r.deleted ) );
   assert.equal( d.result.sources.length, 0, "no source left" );
   assert.equal( d.result.lattices.length, 0, "no lattice removed" );
   assert.equal( d.result.report.length, 0 );
   assert.ok( d.result.deletedSources.length === 1 && d.result.deletedSources[0].id === id, "kept to restore" );
   assert.ok( d.result.deletedSources[0].lattices.every( L => L.deletedByUser === true ), "its lattices flagged" );
   // nowhere near a source: nothing deleted, said
   const r2 = ApplyAdjust( d, { deleted: [ [ src.x + 500, src.y ] ] } );
   assert.equal( r2.deleted[0].sourceId, null );
   assert.ok( r2.dropped.length === 1 && /nothing was deleted/.test( r2.dropped[0] ), JSON.stringify( r2.dropped ) );
   assert.equal( JSON.stringify( d.result.report ), d.report );
   // restored
   ApplyAdjust( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
   assert.equal( d.result.deletedSources.length, 0 );
}, { slow: true } );

Test( "Delete source leaves a star the user added alone (Remove star is its button)", () =>
{
   const auto = Detect( "obstructedVanes" );
   const src0 = auto.result.sources[0];
   const d = Detect( "obstructedVanes", null, { maxSources: 0 } );
   const r = ApplyAdjust( d, { added: [ [ src0.x, src0.y ] ], deleted: [ [ src0.x, src0.y ] ] } );
   assert.equal( r.added[0].status, "accepted" );
   assert.equal( r.deleted[0].sourceId, null, "the added source is not deleted" );
   assert.ok( d.result.sources.some( q => q.added === true ) );
   ApplyAdjust( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

// ----------------------------------------------------------------------------
// M11g (design 7.28, D139): Add star measures a flat top under the
// saturation level
// ----------------------------------------------------------------------------

/*
 * flatTopUnder (the obstructed scene's option) detected as the session does,
 * with extra pipeline options (cached).
 */
function DetectFlatTop( extra )
{
   const key = "flatTopUnder|" + JSON.stringify( extra || {} );
   if ( s_cache[key] === undefined )
   {
      const entry = { name: "flatTopUnder", options: { flatTopUnder: true },
                      keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ],
                                  [ "FILTER", "'Ha'" ] ],
                      plan: { factor: 2, pipeline: { lengthScale: 8 } } };
      const scene = S.MLRStandardScene( "obstructed", entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const options = Object.assign( {}, plan.pipeline, extra || {}, { maps } );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      P.MLRPipelineKeepBase( result );
      s_cache[key] = { scene, plan, options, result, report: JSON.stringify( result.report ) };
   }
   return s_cache[key];
}

Test( "flatTopAdd: Add star on flatTopUnder's star (the detection without the flat top) is accepted, fitted and counted as saturated, with the switch on as off; a saturated star's fit as without it; the sky still refused", () =>
{
   const d = DetectFlatTop( { flatTopStar: false } );
   const star = d.scene.truth.star;
   assert.ok( !d.result.sources.some( s => Math.hypot( s.x - star.x, s.y - star.y ) < 3 ), "the detection did not find it" );
   // as built, Add star's own plateau rule (MLRMeasureStar's plateau, 10 %)
   // already takes this clipped core: with the switch off it is accepted
   // with the same fit (design 7.28, "As built (M11g)")
   const off = Apply( d, [ [ star.x + 1, star.y - 1 ] ], { flatTopStar: false } );
   assert.equal( off.added[0].status, "accepted", "switch off: " + JSON.stringify( off.added ) );
   const so = d.result.sources.find( q => q.added === true );
   const offFit = JSON.stringify( [ so.x, so.y, so.saturated, so.lattices[0].K, so.lattices[0].z ] );
   Apply( d, [] );
   const r = Apply( d, [ [ star.x + 1, star.y - 1 ] ], { flatTopStar: true } );
   assert.equal( r.added[0].status, "accepted", JSON.stringify( r.added ) );
   const s = d.result.sources.find( q => q.added === true );
   assert.ok( Math.hypot( s.x - star.x, s.y - star.y ) < 1.5, "the star from its flat top at " + s.x + ", " + s.y );
   assert.ok( s.saturated === true, "counted as saturated" );
   assert.equal( JSON.stringify( [ s.x, s.y, s.saturated, s.lattices[0].K, s.lattices[0].z ] ), offFit, "the same fit as with the switch off" );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
   // the sky: still refused
   const sky = Apply( d, [ [ 600, 80 ] ], { flatTopStar: true } );
   assert.equal( sky.added[0].status, "refused", JSON.stringify( sky.added ) );
   Apply( d, [] );
   // a saturated star (window): the same fit with and without the switch
   const w = Detect( "window", null, { maxSources: 0 } );
   const ws = w.scene.truth.star;
   const a = Apply( w, [ [ ws.x + 2, ws.y - 1 ] ], { flatTopStar: false } );
   const La = (a.added[0].status === "accepted") ? w.result.sources.find( q => q.added === true ).lattices[0] : null;
   const ka = (La !== null) ? [ La.K, La.discRadius, La.patternCentre.x, La.z ] : a.added[0].status;
   Apply( w, [] );
   const b = Apply( w, [ [ ws.x + 2, ws.y - 1 ] ], { flatTopStar: true } );
   const Lb = (b.added[0].status === "accepted") ? w.result.sources.find( q => q.added === true ).lattices[0] : null;
   const kb = (Lb !== null) ? [ Lb.K, Lb.discRadius, Lb.patternCentre.x, Lb.z ] : b.added[0].status;
   assert.equal( JSON.stringify( kb ), JSON.stringify( ka ), "the saturated star's fit" );
   Apply( w, [] );
   assert.equal( JSON.stringify( w.result.report ), w.report );
}, { slow: true } );

// ----------------------------------------------------------------------------
// M11h (design 7.29, D143 to D147): the marked fit under rules 2
// ----------------------------------------------------------------------------

const KEYWORDS = [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ];

/*
 * The obstructed scene with options (nebulaUnder, ghostSecond) detected as
 * the session does, with the plan of tools/check-regression.js's entries.
 */
function DetectObstructed( options, extra )
{
   const key = "obstructed|" + JSON.stringify( options ) + "|" + JSON.stringify( extra || {} );
   if ( s_cache[key] === undefined )
   {
      const entry = { keywords: KEYWORDS, plan: { factor: 2, pipeline: { lengthScale: 8 } } };
      const scene = S.MLRStandardScene( "obstructed", options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const o = Object.assign( {}, plan.pipeline, extra || {}, { maps } );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
      P.MLRPipelineKeepBase( result );
      s_cache[key] = { scene, plan, options: o, result, report: JSON.stringify( result.report ) };
   }
   return s_cache[key];
}

/*
 * The scene's lattice truth and the image position of its order (m,n),
 * moved by (dx, dy) scene px: [ x, y, 0 ].
 */
function Truth( scene )
{
   const t = scene.truth.components.find( c => c.part === "lattice" );
   return { K: t.K, s: t.s, discRadius: t.discRadius, epsilon: t.epsilon, band: t.band, phi: 0, patternCentre: t.patternCentre,
            star: { x: scene.truth.star.x, y: scene.truth.star.y } };
}

function TruthAt( scene, m, n, dx, dy )
{
   const L = Truth( scene );
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return [ L.star.x + p.x + dx, L.star.y + p.y + dy, 0 ];
}

/*
 * Two marks on one side, (1,0) and (2,0), clicked about 11 px of a real
 * frame off (1.4 px at the scene's scale of 8), the star given: an entry.
 */
function OneSide( scene, rules )
{
   const e = { marks: [ TruthAt( scene, 1, 0, 1.25, -0.6 ), TruthAt( scene, 2, 0, -0.6, 1.25 ) ],
               star: [ scene.truth.star.x, scene.truth.star.y ], starBy: "auto", fit: null };
   if ( rules === 2 )
      e.rules = 2;
   return e;
}

function MarkedLattice( d )
{
   const s = d.result.sources.find( q => q.marked === true );
   return (s !== undefined) ? s.lattices[0] : null;
}

const s_second = {};

/*
 * nebulaUnder's two discs marked under rules 2 (cached: markSecondFit and
 * markCarried read it): { d, r, L, fits (discSky fits), second }.
 */
function SecondFit()
{
   if ( s_second.r === undefined )
   {
      const d = DetectObstructed( { nebulaUnder: true } );
      const fits = P.MLRDiscSkyCounters().fits;
      const second = P.MLRMarkedCounters().second;
      s_second.r = ApplyAdjust( d, { marked: [ OneSide( d.scene, 2 ) ] } );
      s_second.d = d;
      s_second.L = MarkedLattice( d );
      s_second.src = d.result.sources.find( q => q.marked === true );
      s_second.fits = P.MLRDiscSkyCounters().fits - fits;
      s_second.second = P.MLRMarkedCounters().second - second;
   }
   return s_second;
}

Test( "markSecondFit (hard): nebulaUnder's two discs on one side; the first fit is weak and far, the second (discSky) stands on the marks with K within 2 %, kept fit, lattice.discSky; with markedDiscSky false the marks are kept as in M11g", () =>
{
   const x = SecondFit();
   const L = x.L;
   const R = L.markedReport;
   const t = Truth( x.d.scene );
   assert.equal( JSON.stringify( R.marks ), "[[1,0],[2,0]]" );
   assert.ok( R.rules === 2 && R.second !== null && R.second.stood === true, JSON.stringify( R.second ) );
   assert.ok( R.second.first.weak === true && R.second.first.maxRadii > 0.15, "the first fit: " + JSON.stringify( R.second.first ) );
   assert.equal( x.second, 1, "one second attempt" );
   assert.ok( x.fits >= 1, "fits with discSky: " + x.fits );
   assert.equal( R.kept, "fit" );
   assert.ok( R.moved.maxRadii <= 0.15, "moved " + R.moved.maxRadii + " R" );
   assert.ok( Math.abs( L.K/t.K - 1 ) < 0.02, "K " + L.K + " against " + t.K );
   assert.ok( L.discSky === true && R.discSky === true && L.marked === true && L.forced === true );
   assert.equal( x.r.entries[0].kept, "fit" );
   // the report and the fingerprint
   const rep = x.d.result.report.find( q => q.id === x.src.id ).lattices[0];
   assert.ok( rep.discSky === true, "the report's lattice" );
   assert.ok( x.r.adjust.marked[0].rules === 2 && x.r.adjust.marked[0].fit.kept === "fit" );
   console.log( "      markSecondFit: first fit " + R.second.first.maxRadii.toFixed( 2 ) + " R from the marks, dK " +
                (100*R.second.first.dK).toFixed( 1 ) + " %, ratio " + R.second.first.ratio.toFixed( 2 ) + "; second " +
                R.moved.maxRadii.toFixed( 3 ) + " R, K " + (100*(L.K/t.K - 1)).toFixed( 2 ) + " % from the truth, centre " +
                Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y ).toFixed( 2 ) + " px, ratio " +
                R.ratio.toFixed( 2 ) );
   // the switch off: the marks kept, solved with today's sky (M11g)
   const before = P.MLRMarkedCounters().second;
   const off = ApplyAdjust( x.d, { marked: [ OneSide( x.d.scene, 2 ) ] }, { markedDiscSky: false } );
   const Loff = MarkedLattice( x.d );
   assert.equal( P.MLRMarkedCounters().second, before, "no second attempt" );
   assert.ok( Loff.markedReport.kept === "marks" && Loff.markedReport.second === null && Loff.discSky !== true );
   assert.equal( off.entries[0].kept, "marks" );
   ApplyAdjust( x.d, {} );
   assert.equal( JSON.stringify( x.d.result.report ), x.d.report );
   s_second.r = undefined;
}, { slow: true } );

Test( "markEvidence (hard; D478): a faint pattern over bright nebula, one mark: the first fit lands a disc radius away and is not weak; its reflections do not show one by one, so the second fit decides and ends on the pattern; without the rule it stays away", () =>
{
   const d = DetectObstructed( { nebulaUnder: true, nebulaUnderAmplitude: 2e-4, seed: 102 },
                               { edgeSearch: false, nebulaRetry: false, brightScan: false, sizeTries: false, discSkyRetry: false,
                                 secondPass: false, maxSources: 1 } );
   const t = Truth( d.scene );
   const at = 2.4*102 + 700*2e-4;
   const e = { marks: [ TruthAt( d.scene, 1, 0, 0.03*t.discRadius*Math.cos( at ), 0.03*t.discRadius*Math.sin( at ) ) ],
               star: [ t.star.x, t.star.y ], starBy: "auto", fit: null, rules: 2 };
   const Off = L => Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y )/t.discRadius;
   ApplyAdjust( d, { marked: [ e ] }, { markedEvidence: false } );
   const L1 = MarkedLattice( d );
   const R1 = L1.markedReport;
   assert.ok( R1.kept === "fit" && R1.weak === false && R1.second === null && L1.evidence === undefined, JSON.stringify( R1 ) );
   assert.ok( R1.moved.maxRadii > 0.5 && Off( L1 ) > 0.5, "the fit that jumped: " + R1.moved.maxRadii + " R, " + Off( L1 ) );
   ApplyAdjust( d, { marked: [ e ] } );
   const L2 = MarkedLattice( d );
   const R2 = L2.markedReport;
   assert.ok( R2.second !== null && R2.second.first.weak === false && R2.second.first.evidence < 5, JSON.stringify( R2.second ) );
   assert.equal( R2.second.first.maxRadii, R1.moved.maxRadii );
   assert.ok( R2.moved.maxRadii <= 0.15 && Off( L2 ) < 0.1, "the second: " + R2.moved.maxRadii + " R, " + Off( L2 ) );
   assert.ok( L2.discSky === true && L2.forced === true );
   console.log( "      markEvidence: the first fit " + R1.moved.maxRadii.toFixed( 2 ) + " R from the mark, evidence " +
                R2.second.first.evidence.toFixed( 1 ) + "; from the truth " + Off( L1 ).toFixed( 3 ) + " R without the rule, " +
                Off( L2 ).toFixed( 3 ) + " R with it" );
   ApplyAdjust( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "markSecondNever: M10e's marked scenes as rules 2 entries: the first fit stands, no second attempt; a centre from a pair gives rules 1's result", () =>
{
   const d = Detect( "obstructedVanes" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const e = 0.2*L0.discRadius;
   const At = ( m, n, dx, dy ) =>
   {
      const g = P.MLRLatticeGeometry( L0 );
      const st = P.MLRStarForPatternCentre( L0.star.x, L0.star.y, L0.patternCentre.x, L0.patternCentre.y, L0.K );
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ L0.star.x + p.x + dx, L0.star.y + p.y + dy, 0 ];
   };
   const cases = [ [ At( 1, 0, e, -0.5*e ), At( -1, 0, -0.7*e, e ) ], [ At( 1, 0, 0.1*L0.discRadius, 0.05*L0.discRadius ) ] ];
   // D478: the number that would tell a jump is measured, and changes nothing
   const Plain = L => JSON.stringify( L, ( key, value ) => (key === "evidence") ? undefined : value );
   const before = P.MLRMarkedCounters().second;
   cases.forEach( ( marks, k ) =>
   {
      const one = { marks, star: [ src.x, src.y ], starBy: "auto", fit: null };
      ApplyAdjust( d, { marked: [ one ] } );
      const L1 = MarkedLattice( d );
      ApplyAdjust( d, { marked: [ Object.assign( {}, one, { rules: 2 } ) ] } );
      const L2 = MarkedLattice( d );
      assert.ok( L2.markedReport.kept === "fit" && L2.markedReport.second === null && L2.discSky !== true, "case " + k );
      assert.ok( L2.evidence.value >= 5 && L2.acceptance.evidence === undefined, "case " + k + ", evidence " + L2.evidence.value );
      const plain = Plain( L2 );
      ApplyAdjust( d, { marked: [ Object.assign( {}, one, { rules: 2 } ) ] }, { markedEvidence: false } );
      assert.equal( MarkedLattice( d ).evidence, undefined );
      assert.ok( Plain( MarkedLattice( d ) ) === plain, "case " + k + ": the same fit, bit for bit" );
      if ( k === 0 )
      {
         assert.equal( L2.markedReport.centreFrom, "pair" );
         for ( const key of [ "K", "s", "discRadius", "epsilon", "sumZ", "score" ] )
            assert.ok( Object.is( L1[key], L2[key] ), key + " " + L1[key] + " " + L2[key] );
         assert.equal( JSON.stringify( L2.patternCentre ), JSON.stringify( L1.patternCentre ) );
         assert.equal( JSON.stringify( L2.perChannel.map( pc => Array.from( pc.amplitudes ) ) ),
                       JSON.stringify( L1.perChannel.map( pc => Array.from( pc.amplitudes ) ) ) );
      }
      else
         console.log( "      markSecondNever: one mark, rules 1 centre from " + L1.markedReport.centreFrom + ", K " + L1.K.toFixed( 2 ) +
                      "; rules 2 from " + L2.markedReport.centreFrom + ", K " + L2.K.toFixed( 2 ) + " (detected " + L0.K.toFixed( 2 ) + ")" );
   } );
   // broadband (window): three marks in two rings
   const w = Detect( "window" );
   const W0 = w.result.lattices[0];
   const ws = w.result.sources[0];
   const f = 0.15*W0.discRadius;
   const AtW = ( m, n, dx, dy ) =>
   {
      const g = P.MLRLatticeGeometry( W0 );
      const st = P.MLRStarForPatternCentre( W0.star.x, W0.star.y, W0.patternCentre.x, W0.patternCentre.y, W0.K );
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ W0.star.x + p.x + dx, W0.star.y + p.y + dy, 0 ];
   };
   const three = { marks: [ AtW( 1, 0, f, 0 ), AtW( -1, 0, -f, 0.5*f ), AtW( 2, 0, 0.5*f, -f ) ], star: [ ws.x, ws.y ], starBy: "auto",
                   fit: null };
   ApplyAdjust( w, { marked: [ three ] } );
   const B1 = MarkedLattice( w );
   ApplyAdjust( w, { marked: [ Object.assign( {}, three, { rules: 2 } ) ] } );
   const B2 = MarkedLattice( w );
   assert.ok( B2.markedReport.kept === "fit" && B2.markedReport.second === null );
   assert.equal( B2.markedReport.centreFrom, "pair" );
   for ( const key of [ "K", "s", "discRadius", "sumZ" ] )
      assert.ok( Object.is( B1[key], B2[key] ), "window " + key );
   assert.equal( P.MLRMarkedCounters().second, before, "no second attempt" );
   ApplyAdjust( d, {} );
   ApplyAdjust( w, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "markGhostCentre (hard): ghostSecond, two marks on one side: the centre ghost of a surface at 0.68 of K scaled by about 1.47 starts the fit within 10 px of the truth and the fit stands there; with the factor forced to 1 the start is more than 20 px off", () =>
{
   const d = DetectObstructed( { ghostSecond: true } );
   const t = Truth( d.scene );
   const sc = d.scene.scale;
   const measured = P.MLRMarkedCounters().ghostMeasured;
   ApplyAdjust( d, { marked: [ OneSide( d.scene, 2 ) ] } );
   const L = MarkedLattice( d );
   const R = L.markedReport;
   assert.equal( P.MLRMarkedCounters().ghostMeasured, measured, "the detection's ghost measurement" );
   assert.equal( R.centreFrom, "ghost" );
   assert.ok( Math.abs( R.centreFactor*0.68 - 1 ) < 0.05, "factor " + R.centreFactor );
   const start = sc*Math.hypot( R.start.centre[0] - t.patternCentre.x, R.start.centre[1] - t.patternCentre.y );
   const fitted = sc*Math.hypot( L.patternCentre.x - t.patternCentre.x, L.patternCentre.y - t.patternCentre.y );
   assert.ok( start < 10, "the start " + start.toFixed( 1 ) + " px (full scale) from the truth" );
   assert.ok( fitted < 10, "the fit " + fitted.toFixed( 1 ) + " px from the truth" );
   // the scaling off
   ApplyAdjust( d, { marked: [ OneSide( d.scene, 2 ) ] }, { markGhostBand: Infinity } );
   const L1 = MarkedLattice( d );
   const R1 = L1.markedReport;
   assert.equal( R1.centreFactor, 1 );
   const start1 = sc*Math.hypot( R1.start.centre[0] - t.patternCentre.x, R1.start.centre[1] - t.patternCentre.y );
   const fitted1 = sc*Math.hypot( L1.patternCentre.x - t.patternCentre.x, L1.patternCentre.y - t.patternCentre.y );
   assert.ok( start1 > 20, "the unscaled start " + start1.toFixed( 1 ) + " px from the truth" );
   // recorded: on this scene every disc is in view, so the fit finds the
   // centre from either start (the premise of a centre the fit cannot see
   // rests on the real data, design 9.3 (o))
   console.log( "      markGhostCentre: scaled start " + start.toFixed( 1 ) + " px, fit " + fitted.toFixed( 1 ) + " px; unscaled start " +
                start1.toFixed( 1 ) + " px, fit " + fitted1.toFixed( 1 ) + " px (full scale)" );
   ApplyAdjust( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

/*
 * The dialog's pool of stars for marking (ui/MLRMarking.js,
 * MLRMarkingPool()): the result's sources, then the detection's star
 * candidates not within MLR_FORCED_MATCH_PX (8 px) of one.
 */
function MarkingPool( result )
{
   const pool = [];
   for ( const s of result.sources )
      pool.push( { x: s.x, y: s.y, id: s.id, kind: "source", estimated: s.estimated === true,
                   brightness: (s.lattices.length > 0) ? (s.lattices[0].sumZ || 0) : 0 } );
   for ( const c of (result.located.candidates || []) )
   {
      if ( [ "star", "spikes", "residue" ].indexOf( c.kind ) < 0 && c.kind !== undefined )
         continue;
      if ( !(c.x === c.x) || pool.some( p => Math.hypot( p.x - c.x, p.y - c.y ) <= 8 ) )
         continue;
      pool.push( { x: c.x, y: c.y, id: null, kind: c.kind || "star", estimated: false, brightness: c.flux || 0 } );
   }
   return pool;
}

Test( "markStarAgain (hard; 2026-12-03): ghostSecond, two marks on one side with the dialog's star: the centre ghost; marked again after the fit, with the marked source estimated at the pattern centre (a warped master), the same star and the same lattice", () =>
{
   const d = DetectObstructed( { ghostSecond: true } );
   const sc = d.scene;
   const lc = d.result.located.context;
   const context = { star: null, s: (lc.s > 0) ? lc.s : 0, pitchUm: lc.pitchUm, sRange: (lc.fitOptions || {}).sRange || null,
                     focalRatio: lc.focalRatio, obstruction: lc.obstruction, obstructionUnknown: lc.obstructionUnknown,
                     width: lc.width, height: lc.height, sensorCentre: lc.sensorCentre, tiltBound: lc.tiltBound, rules: 2 };
   const entry = OneSide( sc, 2 );
   const marks = entry.marks.map( q => ( { x: q[0], y: q[1], ring: q[2] } ) );
   // the first time: the detection's pool
   const pick = P.MLRMarksStar( marks, MarkingPool( d.result ), { clicked: -1, selected: -1, context } );
   assert.ok( pick.star !== null && Math.hypot( pick.star.x - sc.truth.star.x, pick.star.y - sc.truth.star.y ) < 2,
              "the star " + JSON.stringify( pick.star ) );
   ApplyAdjust( d, { marked: [ Object.assign( {}, entry, { star: [ pick.star.x, pick.star.y ] } ) ] } );
   const L1 = MarkedLattice( d );
   assert.equal( L1.markedReport.centreFrom, "ghost" );
   // the pool after the fit, as on the warped OIII master: the marked source
   // estimated at the pattern centre, the brightest entry; edited (selected)
   // and as a new pick
   const after = MarkingPool( d.result );
   const k = after.findIndex( p => p.id === d.result.sources.find( q => q.marked === true ).id );
   after[k] = Object.assign( {}, after[k], { x: L1.patternCentre.x, y: L1.patternCentre.y, estimated: true,
                                             brightness: Math.max( L1.sumZ, 1 ) } );
   if ( !after.some( p => p.kind !== "source" && Math.hypot( p.x - pick.star.x, p.y - pick.star.y ) < 1 ) )
      after.push( { x: pick.star.x, y: pick.star.y, id: null, kind: "star", estimated: false, brightness: 0 } );
   for ( const selected of [ -1, k ] )
   {
      const again = P.MLRMarksStar( marks, after, { clicked: -1, selected, context } );
      assert.equal( JSON.stringify( again.star ), JSON.stringify( pick.star ), "selected " + selected );
   }
   ApplyAdjust( d, { marked: [ Object.assign( {}, entry, { star: [ pick.star.x, pick.star.y ] } ) ] } );
   const L2 = MarkedLattice( d );
   assert.ok( Object.is( L2.K, L1.K ) && JSON.stringify( L2.patternCentre ) === JSON.stringify( L1.patternCentre ), "the same lattice" );
   ApplyAdjust( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "markCarried: a lattice of the second attempt is refitted with discSky by the loop back, Refit amplitudes and Fit from here; a lattice without the flag as today", () =>
{
   const x = SecondFit();
   const R = P;
   // the loop back (design 7.7 step 5): it runs for a pattern fitted without
   // its star, so on a copy of a detected source marked as such, with and
   // without the flag
   const v = Detect( "obstructedVanes" );
   const LoopBack = flag =>
   {
      const located = v.result.located;
      const src = P.MLRPipelineDeepCopy( v.result.sources[0], new Map() );
      src.lattices[0].sourceFitted = true;
      if ( flag )
         src.lattices[0].discSky = true;
      const work = P.MLRLocateCopyMaps( located.work );
      const mini = Object.assign( {}, located, { sources: [ src ], ghostSources: [], lattices: located.lattices.slice(), work,
                                                 skyModels: P.MLRLocateSkyModels( work ) } );
      const n = R.MLRDiscSkyCounters().fits;
      P.MLRPipelineEstimateSources( v.scene.composite, v.scene.width, v.scene.height, mini, null, v.options );
      return { src, fits: R.MLRDiscSkyCounters().fits - n };
   };
   const on = LoopBack( true );
   assert.ok( on.src.axisRefit !== undefined && on.src.axisRefit !== null, "the loop back ran" );
   assert.equal( on.fits, 1, "the loop back's fit with discSky" );
   assert.ok( on.src.lattices[0].discSky === true, "the loop back's lattice" );
   const offLoop = LoopBack( false );
   assert.ok( offLoop.src.axisRefit !== undefined && offLoop.src.axisRefit !== null && offLoop.fits === 0 &&
              offLoop.src.lattices[0].discSky !== true, "without the flag" );
   assert.ok( x.L.discSky === true );
   // Refit amplitudes
   const fits0 = R.MLRDiscSkyCounters().fits;
   const rr = R.MLRRefitApply( x.d.scene.composite, x.d.scene.width, x.d.scene.height, x.d.result, x.r.adjust, x.d.options );
   assert.ok( rr.status !== "refused", rr.status );
   assert.ok( R.MLRDiscSkyCounters().fits > fits0, "Refit amplitudes with discSky" );
   assert.ok( x.d.result.sources.find( q => q.marked === true ).lattices[0].discSky === true );
   // without the flag: Refit amplitudes makes no discSky fit
   const fits1 = R.MLRDiscSkyCounters().fits;
   R.MLRRefitApply( v.scene.composite, v.scene.width, v.scene.height, v.result, P.MLRNewAdjust( {} ), v.options );
   assert.equal( R.MLRDiscSkyCounters().fits, fits1, "a lattice without the flag" );
   ApplyAdjust( v, {} );
   // Fit from here on a source whose lattice carries the flag: the first fit
   // is made with discSky, and no second attempt
   const base = v.result.markedBase.sources[0].lattices[0];
   base.discSky = true;
   try
   {
      const fits2 = P.MLRDiscSkyCounters().fits;
      const second = P.MLRMarkedCounters().second;
      const Ld = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLadder.js" ) ).context;
      const marks = Ld.MLRMarksFromLattice( base, v.scene.width, v.scene.height );
      ApplyAdjust( v, { marked: [ { marks, star: [ v.result.sources[0].x, v.result.sources[0].y ], starBy: "auto", fit: null, rules: 2 } ] } );
      const L = MarkedLattice( v );
      assert.ok( P.MLRDiscSkyCounters().fits > fits2 && P.MLRMarkedCounters().second === second );
      assert.ok( L.discSky === true && L.markedReport.second === null );
   }
   finally
   {
      delete base.discSky;
   }
   ApplyAdjust( v, {} );
   assert.equal( JSON.stringify( v.result.report ), v.report );
}, { slow: true } );
