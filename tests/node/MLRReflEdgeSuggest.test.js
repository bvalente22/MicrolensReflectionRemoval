// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflEdgeSuggest.test.js - Released 2026-12-04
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
 * Analyse suggests each reflection's four edge values (milestone M11o;
 * design 7.32, "Analyse and the edge values"; D194 to D204; the
 * reflEdgeSuggest rows of design 9.1's revision 8.21 table). Drawn scenes
 * (tools/refl-vane-scenes.js) as R40 drew them: the renderer's lattice
 * layer with the values to be found written into the reflections' entries,
 * an edge width of 8 px (two grid cells), a flat sky and white noise; the
 * lattice handed to the analysis has no values, so no fit is under test.
 * The slow tests draw R40's 2400 px frame (discs of 300 px on a 4 px grid);
 * the quick ones a 1200 or 800 px frame. "Hard" tests fail with
 * analysis.edgeSuggestions false.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const V = require( "../../tools/refl-vane-scenes.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const { LEVELS } = require( "../../tools/check-regression.js" );

const s_scenes = {};

/*
 * A drawn scene, cached by its options (an edge width of 8 px unless given).
 */
function Scene( o )
{
   const spec = Object.assign( { edgeWidth: 8 }, o );
   const key = JSON.stringify( spec );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = V.DrawnScene( Q, spec );
   return s_scenes[key];
}

function Analyse( sc, adjust, options )
{
   return V.AnalyseScene( Q, sc, adjust, options );
}

const Row = ( an, key ) => an.rows.find( r => r.key === key );
const EdgeKeys = an => Array.from( an.rows.filter( r => r.suggestion !== null && r.suggestion.hole !== undefined ), r => r.key ).sort();
const Plain = an => JSON.stringify( an, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
const Show = an => JSON.stringify( an.rows.map( r => [ r.key, r.suggestion, (r.edgesMeasured !== undefined) ?
                                                       [ r.edgesMeasured.state, r.edgesMeasured.why ] : null ] ) );

// R40's four values, one on each of four reflections
const FOUR = { "1,0": { rim: 0.35 }, "-1,0": { edge: 0.012 }, "0,1": { soft: 0.04 }, "0,-1": { hole: [ 8, -6 ] } };
// reflEdgeSuggest's scene: light/noise 4 on a plain sky
const SUGGEST = { seed: 1, size: 2400, snr: 4, nebula: false, cut: false, planted: FOUR };

/*
 * The analysis with the edge step's own fields taken out (its rows'
 * edgesMeasured and its summary line).
 */
function WithoutEdges( an )
{
   const c = JSON.parse( Plain( an ) );
   for ( const r of c.rows )
      delete r.edgesMeasured;
   c.summary = c.summary.filter( line => line.indexOf( "Edges: measured" ) !== 0 );
   return JSON.stringify( c );
}

/*
 * No suggestion of an analysis holds an edge field, no row an
 * edgesMeasured, and the summary has no edge line.
 */
function NoEdges( an, label )
{
   assert.ok( an.rows.every( r => r.edgesMeasured === undefined &&
                             (r.suggestion === null || [ "rim", "edge", "soft", "hole" ].every( k => r.suggestion[k] === undefined )) ),
              label + ": " + Show( an ) );
   assert.ok( an.summary.every( line => line.indexOf( "Edges:" ) !== 0 ), label + ": " + an.summary.join( " | " ) );
}

// ----------------------------------------------------------------------------
// Quick
// ----------------------------------------------------------------------------

Test( "reflEdgeSuggestText: the info box's sentence of every case of design 7.32's table, the summary's line, the list's text, the table's edgesMeasured and the report's lines", () =>
{
   const S = ( em, e ) => Q.MLRReflEdgeSentence( em, (e !== undefined) ? e : null );
   const base = { state: "measured", can: [ "rim", "edge", "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ],
                  values: [ 0.36, 0.011, 0.033*0.033, 3.5, -4.6, 0.02, 0.1, -0.1 ], errors: [ 0.28, 0.004, 0.001, 3.2, 3.1, 0.05, 1, 1 ],
                  nulls: [ 0.2, 0.002, 0.001, 2, 2, 0.04, 1, 1 ], floors: [ 0.28, 0.004, 0.001, 3.2, 3.1, 0.05, 1, 1 ], why: {},
                  sectors: { outer: 16, hole: 16 }, screened: 0, rounds: 1, current: { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] },
                  asked: null, suggested: null, place: null, refused: false, same: false, lines: { before: null, now: null, after: null },
                  gain: NaN, tried: [], renders: 8 };
   const E = o => Object.assign( {}, base, o );
   assert.equal( S( E( { suggested: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] } } ) ), "Analyse measured its edges and set: soft 0.063." );
   assert.equal( S( E( { suggested: { rim: 0, edge: 0, soft: 0, hole: [ 9.7, 8.6 ] }, place: [ -6, -4.8 ] } ) ),
                 "Analyse measured its edges and set: hole moved (+9.7, +8.6) px. Its hole is off-centre, so its place was corrected " +
                 "by (-6.0, -4.8) px." );
   const hand = Q.MLRAdjustReflection( Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { rim: 0.2 }, "hand" ), "S1", "1,0" );
   assert.equal( S( E( { suggested: { rim: 0, edge: 0, soft: 0, hole: [ 9.7, 8.6 ] } } ), hand ),
                 "Analyse measured its edges and would set: hole moved (+9.7, +8.6) px; your edge values are kept. Suggested takes " +
                 "Analyse's." );
   // once set (marked suggested) the sentence says it was set
   const set = Q.MLRAdjustReflection( Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { hole: [ 9.7, 8.6 ] }, "suggested" ),
                                      "S1", "1,0" );
   assert.equal( S( E( { suggested: { rim: 0, edge: 0, soft: 0, hole: [ 9.7, 8.6 ] } } ), set ),
                 "Analyse measured its edges and set: hole moved (+9.7, +8.6) px." );
   assert.equal( S( E( {} ) ), "Its edges show no clear difference from the pattern's (rim +0.36 ± 0.28, outer edge +1.1 ± 0.4 %, " +
                               "soft 0.033, hole moved (+3.5, -4.6) ± 3.2 px)." );
   assert.equal( S( E( { refused: true, asked: { rim: 0, edge: 0, soft: 0.068, hole: [ 0, 0 ] } } ) ),
                 "Its edges seem to ask for soft 0.068, but drawn that way its edge lines would not get cleaner: nothing is suggested." );
   assert.equal( S( E( { same: true, current: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] } } ) ),
                 "Its edges measure as they are drawn now (soft 0.063): nothing new is suggested." );
   assert.equal( S( E( { state: "few", values: null } ) ), "Its edges could not be measured: too little of them can be used here." );
   assert.equal( S( E( { state: "clipped", values: null } ) ), "" );
   assert.equal( S( undefined ), "" );
   // without a hole zone (no Hole moved) and without the outer zone
   assert.equal( Q.MLRReflEdgeMeasuredText( E( { can: [ "rim", "edge", "soft2", "amount", "placeX", "placeY" ] } ) ),
                 "rim +0.36 ± 0.28, outer edge +1.1 ± 0.4 %, soft 0.033" );
   assert.equal( Q.MLRReflEdgeMeasuredText( E( { can: [ "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ] } ) ),
                 "soft 0.033, hole moved (+3.5, -4.6) ± 3.2 px" );
   // the table and the report
   const em = E( { suggested: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] }, why: { soft: "kept", rim: "within" },
                   lines: { before: { outer: { ring: 22.2, oneSided: NaN }, power: 492.84 }, now: { outer: { ring: 22.2, oneSided: NaN }, power: 492.84 },
                            after: { outer: { ring: 18.7, oneSided: NaN }, power: 349.69 } }, gain: 0.29,
                   tried: [ { keep: [ "soft2" ], gain: 0.29, lineRise: -3.5, scoreRise: 0.2, pass: true } ] } );
   const row = { sourceId: "S1", key: "1,0", kind: "disc", label: "S1 (1,0)", verdict: "suggested",
                 sentence: "Suggested from its own edge lines: soft 0.063.", scores: { body: 10, edge: 20, vane: NaN, left: 12, level: 1, contrast: 2 },
                 suggestion: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] }, marks: { edges: "edge lines" }, stale: false, edgesMeasured: em };
   const an = { adjustKey: Q.MLRAdjustToJSON( Q.MLRAdjustWithoutFloor( Q.MLRNewAdjust( {} ) ) ), rows: [ row ],
                summary: [ "1 reflections: 1 suggested.", "Edges: measured on 1 of 1 reflections, 1 suggested." ] };
   const table = Q.MLRAnalysisTable( an, Q.MLRNewAdjust( {} ) );
   const t = table.rows[0].edgesMeasured;
   assert.ok( t.state === "measured" && t.suggested.soft === 0.063 && t.why.soft === "kept" && t.lines.after.outer.ring === 18.7 &&
              t.lines.after.outer.oneSided === null && t.gain === 0.29 && t.tried[0].pass === true && t.floors[0] === 0.28,
              JSON.stringify( t ) );
   const lines = Q.MLRAnalysisReportLines( table );
   assert.ok( lines[0].indexOf( "Edges: measured on 1 of 1 reflections, 1 suggested." ) >= 0, lines[0] );
   assert.ok( lines[1].indexOf( "; suggested soft 0.063" ) >= 0 && lines[1].indexOf( "; edges measured: rim +0.36 ± 0.28" ) >= 0, lines[1] );
   // the adjust's report line names a suggested set "(suggested)"
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an );
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" ).by.edges, "suggested" );
   const report = Q.MLRAdjustReflectionLines( applied.adjust );
   assert.ok( report.some( l => l.indexOf( "soft 0.063 (suggested)" ) >= 0 ), report.join( " | " ) );
} );

Test( "reflEdgeSuggestOff (quick part): on a drawn scene with nothing planted, the analysis with edgeSuggestions false has no edgesMeasured, no edge field and no edge line, and equals the default's without them", () =>
{
   const sc = Scene( { seed: 3, size: 800, snr: 4, nebula: false, cut: false } );
   const on = Analyse( sc );
   const off = Analyse( sc, {}, { edgeSuggestions: false } );
   NoEdges( off, "off" );
   assert.deepEqual( EdgeKeys( on ), [], Show( on ) );
   assert.ok( on.rows.some( r => r.edgesMeasured !== undefined && r.edgesMeasured.state === "measured" ), Show( on ) );
   assert.ok( on.summary.some( line => /^Edges: measured on \d+ of 8 reflections, none suggested\.$/.test( line ) ), on.summary.join( " | " ) );
   assert.equal( WithoutEdges( on ), Plain( off ) );
} );

Test( "reflEdgeSuggestCheck: kept values that the test replaces by ones that raise a line by more than 1 point are dropped by the check; a subset that passes is taken; edgesMeasured records what was tried", () =>
{
   const sc = Scene( { seed: 1, size: 1200, snr: 4, nebula: false, cut: false, planted: { "1,0": { rim: 0.35, hole: [ 8, -6 ] } } } );
   // every set of two or more groups (Hole moved one group) drawn with a rim of -1
   const spoiled = [];
   const debug = { edgeValues: ( key, names, v ) =>
   {
      const groups = names.filter( n => n !== "holeY" && n !== "placeY" ).length;
      if ( key !== "1,0" || groups < 2 )
         return v;
      spoiled.push( names.join( "," ) );
      return Object.assign( {}, v, { rim: -1 } );
   } };
   const an = Analyse( sc, {}, { debug } );
   const r = Row( an, "1,0" );
   const em = r.edgesMeasured;
   assert.ok( spoiled.length >= 1, "the full set was spoiled" );
   assert.ok( em.tried.length >= 2 && em.tried[0].pass === false && em.tried[0].keep.length >= 2, JSON.stringify( em.tried ) );
   assert.ok( em.tried[0].lineRise > 1 || em.tried[0].gain < 0.15, JSON.stringify( em.tried[0] ) );
   assert.ok( em.tried.some( t => t.pass && t.keep.length === 1 ), JSON.stringify( em.tried ) );
   assert.ok( r.suggestion !== null && r.suggestion.hole !== undefined && em.suggested !== null && !em.refused, Show( an ) );
   // one group only: the set taken was one value alone
   const s = em.suggested;
   const set = [ s.rim !== 0, s.edge !== 0, s.soft !== 0, s.hole[0] !== 0 || s.hole[1] !== 0 ].filter( x => x ).length;
   assert.equal( set, 1, JSON.stringify( s ) );
   assert.ok( s.rim !== -1, "the spoiled rim is not suggested" );
   // no other reflection gets a value
   assert.deepEqual( EdgeKeys( an ), [ "1,0" ], Show( an ) );
} );

Test( "regressionM11n: MLRRegressionOptions( \"m11n\" ) (commit 3399728) sets the analysis's edgeSuggestions false below the caller's own, as every older level does; check-regression's m11n level has the drawn edge scene", () =>
{
   // (M11p, D212: and fineEdges, last)
   // (M11r, D240: and the three switches of M11r; M11s, D253: and costModel
   // "frame", last)
   // (M11t, D257: and fitOptions' two switches, last)
   const R_OFF = { manualSizes: false, manualGhost: false, profileVanes: false, costModel: "frame",
                   fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: false, needChannel: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11n" ) ), JSON.stringify( Object.assign( { analysis: { fineEdges: false, edgeSuggestions: false } }, R_OFF ) ) );
   assert.equal( P.MLRRegressionOptions( "m11n", { analysis: { edgeSuggestions: true } } ).analysis.edgeSuggestions, true );
   const o = { factor: 2, analysis: { pairRule: true } };
   const r = P.MLRRegressionOptions( "m11n", o );
   assert.ok( r !== o && o.analysis.edgeSuggestions === undefined, "a copy" );
   assert.equal( JSON.stringify( r ), JSON.stringify( Object.assign( { factor: 2, analysis: { fineEdges: false, edgeSuggestions: false, pairRule: true } }, R_OFF ) ) );
   for ( const level of [ "m9", "m10c", "m10e1", "m11b", "m11d", "m11g", "m11i", "m11k", "m11l" ] )
      assert.equal( P.MLRRegressionOptions( level ).analysis.edgeSuggestions, false, level );
   assert.equal( LEVELS.m11n.rev, "3399728" );
   assert.ok( LEVELS.m11n.drawnEdge === true && LEVELS.m11n.drawnVane === true && LEVELS.m11n.forced === true );
} );

// ----------------------------------------------------------------------------
// Slow
// ----------------------------------------------------------------------------

Test( "reflEdgeSuggest (hard): R40's four values at light/noise 4: each reflection gets edge values whose drawing lowers its lines' power by half or more; the hole within 3 px, the outer edge within 0.4 %, the rim and the soft edge within 0.15 and 0.02 where named; no other reflection; by.edges suggested; off: none", () =>
{
   const sc = Scene( SUGGEST );
   const an = Analyse( sc );
   assert.deepEqual( EdgeKeys( an ), [ "-1,0", "0,-1", "0,1", "1,0" ], Show( an ) );
   for ( const key of Object.keys( FOUR ) )
   {
      const r = Row( an, key );
      const em = r.edgesMeasured;
      assert.ok( em.gain >= 0.5, key + ": gain " + em.gain );
      assert.equal( r.marks.edges, "edge lines" );
      const s = r.suggestion;
      assert.ok( [ "rim", "edge", "soft", "hole" ].every( k => s[k] !== undefined ), key + ": all four fields: " + JSON.stringify( s ) );
      const p = FOUR[key];
      if ( p.hole !== undefined )
         assert.ok( Math.hypot( s.hole[0] - p.hole[0], s.hole[1] - p.hole[1] ) <= 3, key + ": " + JSON.stringify( s ) );
      if ( p.edge !== undefined )
         assert.ok( Math.abs( s.edge - p.edge ) <= 0.004, key + ": " + JSON.stringify( s ) );
      if ( p.rim !== undefined && s.rim !== 0 )
         assert.ok( Math.abs( s.rim - p.rim ) <= 0.15, key + ": " + JSON.stringify( s ) );
      if ( p.soft !== undefined && s.soft !== 0 )
         assert.ok( Math.abs( s.soft - p.soft ) <= 0.02, key + ": " + JSON.stringify( s ) );
   }
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an );
   for ( const key of Object.keys( FOUR ) )
      assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", key ).by.edges, "suggested", key );
   assert.ok( an.summary.indexOf( "Edges: measured on 8 of 8 reflections, 4 suggested." ) >= 0, an.summary.join( " | " ) );
   NoEdges( Analyse( sc, {}, { edgeSuggestions: false } ), "off" );
}, { slow: true } );

Test( "reflEdgeSuggestNone (hard for the check): drawn scenes with nothing planted, four seeds each at light/noise 4, 1 and 0.5, plain and with smooth structure: no edge value", () =>
{
   let measured = 0;
   for ( const snr of [ 4, 1, 0.5 ] )
      for ( const nebula of [ false, true ] )
         for ( let seed = 1; seed <= 4; ++seed )
         {
            const an = Analyse( V.DrawnScene( Q, { seed: 100*seed + 10*snr + (nebula ? 1 : 0), size: 2400, snr, nebula, cut: false,
                                                   edgeWidth: 8 } ) );
            assert.deepEqual( EdgeKeys( an ), [], snr + " " + nebula + " " + seed + ": " + Show( an ) );
            measured += an.rows.filter( r => r.edgesMeasured !== undefined && r.edgesMeasured.state === "measured" ).length;
         }
   assert.ok( measured >= 150, measured + " measured" );
}, { slow: true } );

Test( "reflEdgeSuggestOther: one reflection 1.3 times as bright, one 4 px off its place, no edge value: the amount and the place as M11n suggests them, no edge value", () =>
{
   const sc = Scene( { seed: 12, size: 2400, snr: 4, nebula: false, cut: false, planted: { "1,0": { amount: 1.3 }, "0,1": { nudge: [ 4, 0 ] } } } );
   const an = Analyse( sc );
   const off = Analyse( sc, {}, { edgeSuggestions: false } );
   assert.deepEqual( EdgeKeys( an ), [], Show( an ) );
   assert.ok( Row( an, "1,0" ).suggestion !== null && Math.abs( Row( an, "1,0" ).suggestion.amount - 1.3 ) <= 0.05, Show( an ) );
   assert.ok( Row( an, "0,1" ).suggestion !== null && Math.abs( Row( an, "0,1" ).suggestion.nudge[0] - 4 ) <= 1, Show( an ) );
   assert.equal( WithoutEdges( an ), Plain( off ) );
}, { slow: true } );

Test( "reflEdgeSuggestPlace (hard): a hole moved by (10, 0) px: Hole moved within 2 px, the suggested place within 1.5 px of the fit's; with the place set by hand to (1, 0) the place is kept and no value is set that fails the check", () =>
{
   const sc = Scene( { seed: 2, size: 2400, snr: 4, nebula: false, cut: false, planted: { "1,0": { hole: [ 10, 0 ] } } } );
   const an = Analyse( sc );
   const r = Row( an, "1,0" );
   assert.ok( r.suggestion !== null && r.suggestion.hole !== undefined, Show( an ) );
   assert.ok( Math.hypot( r.suggestion.hole[0] - 10, r.suggestion.hole[1] ) <= 2, JSON.stringify( r.suggestion ) );
   const nudge = (r.suggestion.nudge !== undefined) ? r.suggestion.nudge : [ 0, 0 ];
   assert.ok( Math.hypot( nudge[0], nudge[1] ) <= 1.5, JSON.stringify( r.suggestion ) );
   // the place alone (M11n): moved part of the way towards the hole
   const off = Row( Analyse( sc, {}, { edgeSuggestions: false } ), "1,0" );
   assert.ok( off.suggestion === null || off.suggestion.hole === undefined, JSON.stringify( off.suggestion ) );
   if ( r.edgesMeasured.place !== null )
      assert.ok( Math.hypot( off.suggestion.nudge[0] + r.edgesMeasured.place[0] - nudge[0],
                             off.suggestion.nudge[1] + r.edgesMeasured.place[1] - nudge[1] ) <= 0.01, "revised: the earlier plus the change" );
   // the place set by hand
   const hand = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { nudge: [ 1, 0 ] }, "hand" );
   const h = Row( Analyse( sc, hand ), "1,0" );
   assert.ok( h.suggestion === null || h.suggestion.nudge === undefined, JSON.stringify( h.suggestion ) );
   assert.ok( h.edgesMeasured.place === null && h.edgesMeasured.why.place === undefined, JSON.stringify( h.edgesMeasured.why ) );
   if ( h.edgesMeasured.suggested !== null )
      assert.ok( h.edgesMeasured.tried.some( t => t.pass ), JSON.stringify( h.edgesMeasured.tried ) );
   const e = Q.MLRAdjustReflection( Q.MLRApplySuggestions( hand, { rows: [ h ] } ).adjust, "S1", "1,0" );
   assert.deepEqual( Array.from( e.nudge ), [ 1, 0 ] );
   assert.equal( e.by.nudge, "hand" );
}, { slow: true } );

Test( "reflEdgeSuggestFaint: R40's four values at light/noise 0.25: edgesMeasured holds the values and their floors; no planted value more than 3 floors (a pair: 4) from its measure; a suggestion only where a value was planted", () =>
{
   const an = Analyse( Scene( { seed: 9, size: 2400, snr: 0.25, nebula: false, cut: false, planted: FOUR } ) );
   for ( const key of Object.keys( FOUR ) )
   {
      const em = Row( an, key ).edgesMeasured;
      assert.equal( em.state, "measured", key );
      const p = Object.assign( { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] }, FOUR[key] );
      const v = em.values;
      const f = em.floors;
      assert.ok( Math.abs( v[0] - p.rim ) <= 3*f[0], key + " rim " + v[0] + " ± " + f[0] );
      assert.ok( Math.abs( v[1] - p.edge ) <= 3*f[1], key + " edge " + v[1] + " ± " + f[1] );
      assert.ok( Math.abs( v[2] - p.soft*p.soft ) <= 3*f[2], key + " soft2 " + v[2] + " ± " + f[2] );
      assert.ok( Math.hypot( v[3] - p.hole[0], v[4] - p.hole[1] ) <= 4*Math.max( f[3], f[4] ), key + " hole " + v[3] + ", " + v[4] );
   }
   assert.ok( EdgeKeys( an ).every( k => FOUR[k] !== undefined ), Show( an ) );
}, { slow: true } );

Test( "reflEdgeSuggestCut: the star off the middle: a reflection with fewer than 6 sectors could not be measured; one with 6 or more of the outer zone and fewer than 12 of the hole's gets no Hole moved, its hole moved by (8, -6) px", () =>
{
   const an = Analyse( Scene( { seed: 1, size: 1200, snr: 4, nebula: false, star: { x: 730, y: 430 }, planted: { "-1,0": { hole: [ 8, -6 ] } } } ) );
   const few = Row( an, "0,-1" ).edgesMeasured;
   assert.ok( few.state === "few" && few.sectors.outer < 6, JSON.stringify( few ) );
   assert.equal( Q.MLRReflEdgeSentence( few, null ), "Its edges could not be measured: too little of them can be used here." );
   const part = Row( an, "-1,0" ).edgesMeasured;
   assert.ok( part.state === "measured" && part.sectors.outer >= 6 && part.sectors.hole < 12, JSON.stringify( part.sectors ) );
   assert.ok( part.can.indexOf( "holeX" ) < 0 && part.why.hole === undefined, JSON.stringify( part.can ) );
   const s = Row( an, "-1,0" ).suggestion;
   assert.ok( s === null || s.hole === undefined || (s.hole[0] === 0 && s.hole[1] === 0), JSON.stringify( s ) );
}, { slow: true } );

Test( "reflEdgeSuggestStar: a patch of 40 times the reflection's brightness on an outer edge: 3 cells across, the bins' medians hold; 30 cells across, the screen leaves its bins out; no edge value, every value within its floors", () =>
{
   const base = { seed: 13, size: 2400, snr: 4, nebula: false, cut: false, star: { x: 1200, y: 1200 }, phi: 0.1 };
   // (1,0)'s outer edge, 40 times the first class's brightness
   for ( const r of [ 6, 60 ] )
   {
      const an = Analyse( Scene( Object.assign( {}, base, { patches: [ { x: 1569, y: 1200, r, value: 40*V.AMP[0] } ] } ) ) );
      assert.deepEqual( EdgeKeys( an ), [], r + ": " + Show( an ) );
      const em = Row( an, "1,0" ).edgesMeasured;
      assert.equal( em.state, "measured" );
      if ( r === 60 )
         assert.ok( em.screened >= 5, "screened " + em.screened );
      for ( let k = 0; k < 3; ++k )
         assert.ok( Math.abs( em.values[k] ) <= 3*em.floors[k], r + ": " + k + " " + em.values[k] + " ± " + em.floors[k] );
      assert.ok( Math.hypot( em.values[3], em.values[4] ) <= 4*Math.max( em.floors[3], em.floors[4] ), r + ": hole" );
   }
}, { slow: true } );

Test( "reflEdgeSuggestHand: a rim of 0.2 set by hand on the reflection with the hole moved: the suggestion is in the row; MLRApplySuggestions() keeps the four and counts them; the place is not revised; Suggested takes the four; Clear suggested removes a suggested group's four and no hand value", () =>
{
   const sc = Scene( SUGGEST );
   const hand = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "0,-1", { rim: 0.2 }, "hand" );
   const an = Analyse( sc, hand );
   const r = Row( an, "0,-1" );
   assert.ok( r.suggestion !== null && r.suggestion.hole !== undefined && Math.hypot( r.suggestion.hole[0] - 8, r.suggestion.hole[1] + 6 ) <= 3,
              Show( an ) );
   assert.ok( r.edgesMeasured.place === null && r.edgesMeasured.why.place === undefined, JSON.stringify( r.edgesMeasured.why ) );
   const off = Row( Analyse( sc, hand, { edgeSuggestions: false } ), "0,-1" );
   assert.deepEqual( (r.suggestion.nudge !== undefined) ? r.suggestion.nudge : null,
                     (off.suggestion !== null && off.suggestion.nudge !== undefined) ? off.suggestion.nudge : null, "the place is not revised" );
   const e0 = Q.MLRAdjustReflection( hand, "S1", "0,-1" );
   assert.ok( Q.MLRReflEdgeSentence( r.edgesMeasured, e0 ).indexOf( "your edge values are kept" ) >= 0 );
   const applied = Q.MLRApplySuggestions( hand, an );
   assert.ok( applied.kept >= 1, "kept " + applied.kept );
   const e = Q.MLRAdjustReflection( applied.adjust, "S1", "0,-1" );
   assert.ok( e.rim === 0.2 && e.hole[0] === 0 && e.hole[1] === 0 && e.by.edges === "hand", JSON.stringify( e ) );
   // the others are set and marked suggested
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" ).by.edges, "suggested" );
   // Suggested (the dialog): the entry is the suggestion alone
   const f = JSON.parse( Q.MLRAdjustToJSON( applied.adjust ) );
   delete f.reflections.S1["0,-1"];
   const taken = Q.MLRAdjustReflection( Q.MLRAdjustSetReflection( Q.MLRNewAdjust( f ), "S1", "0,-1", r.suggestion, "suggested" ), "S1", "0,-1" );
   assert.ok( taken.rim === 0 && taken.hole[0] === r.suggestion.hole[0] && taken.by.edges === "suggested", JSON.stringify( taken ) );
   // Clear suggested: the suggested fours go, the hand rim stays
   const cleared = Q.MLRClearSuggestions( applied.adjust ).adjust;
   const c1 = Q.MLRAdjustReflection( cleared, "S1", "1,0" );
   assert.ok( c1 === null || (c1.rim === 0 && c1.edge === 0 && c1.soft === 0 && c1.hole[0] === 0 && c1.by.edges === undefined),
              JSON.stringify( c1 ) );
   assert.equal( Q.MLRAdjustReflection( cleared, "S1", "0,-1" ).rim, 0.2 );
}, { slow: true } );

Test( "reflEdgeSuggestAgain: the suggestions set, the analysis again: no further edge suggestion; no set reflection's body, edge or vane score more than 1 point higher", () =>
{
   const sc = Scene( SUGGEST );
   const an = Analyse( sc );
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   const again = Analyse( sc, applied );
   assert.deepEqual( EdgeKeys( again ), [], Show( again ) );
   for ( const key of Object.keys( FOUR ) )
   {
      const a = Row( an, key ).scores;
      const b = Row( again, key ).scores;
      for ( const z of [ "body", "edge", "vane" ] )
         if ( a[z] === a[z] && b[z] === b[z] )
            assert.ok( b[z] <= a[z] + 1, key + " " + z + ": " + a[z] + " -> " + b[z] );
      const em = Row( again, key ).edgesMeasured;
      assert.ok( em.suggested === null, key + ": " + JSON.stringify( em.suggested ) );
   }
}, { slow: true } );

Test( "reflEdgeSuggestOrder (hard): one reflection with a hole moved by (8, -6) px and a vane amount of 1.6: both are suggested; the edge values are the same with vaneAmount false", () =>
{
   const sc = Scene( { seed: 21, size: 2400, snr: 4, nebula: false, cut: false, planted: { "1,0": { hole: [ 8, -6 ], vane: 1.6 } } } );
   const an = Analyse( sc );
   const r = Row( an, "1,0" );
   assert.ok( r.suggestion !== null && r.suggestion.hole !== undefined && r.suggestion.vane !== undefined, Show( an ) );
   assert.ok( Math.hypot( r.suggestion.hole[0] - 8, r.suggestion.hole[1] + 6 ) <= 3 && Math.abs( r.suggestion.vane - 1.6 ) <= 0.15,
              JSON.stringify( r.suggestion ) );
   const nv = Row( Analyse( sc, {}, { vaneAmount: false } ), "1,0" );
   assert.deepEqual( [ nv.suggestion.rim, nv.suggestion.edge, nv.suggestion.soft, nv.suggestion.hole ],
                     [ r.suggestion.rim, r.suggestion.edge, r.suggestion.soft, r.suggestion.hole ] );
   const off = Row( Analyse( sc, {}, { edgeSuggestions: false } ), "1,0" );
   assert.ok( off.suggestion === null || off.suggestion.hole === undefined, JSON.stringify( off.suggestion ) );
}, { slow: true } );

Test( "reflEdgeSuggestGhost (hard): a removed ghost with an outer edge of +1.2 % and a hole moved by (-1, -10) px: both suggested within 0.4 % and 3 px, no disc gets a value; a clean ghost: nothing", () =>
{
   const probe = Scene( { seed: 3, size: 2400, snr: 4, nebula: false, cut: false, ghost: true } );
   const key = probe.ghostKey;
   const sc = Scene( { seed: 3, size: 2400, snr: 4, nebula: false, cut: false, ghost: true,
                       planted: { [key]: { edge: 0.012, hole: [ -1, -10 ] } } } );
   const an = Analyse( sc );
   const g = Row( an, key );
   assert.equal( g.kind, "ghost" );
   assert.ok( g.suggestion !== null && g.suggestion.hole !== undefined, Show( an ) );
   assert.ok( Math.abs( g.suggestion.edge - 0.012 ) <= 0.004 && Math.hypot( g.suggestion.hole[0] + 1, g.suggestion.hole[1] + 10 ) <= 3,
              JSON.stringify( g.suggestion ) );
   assert.deepEqual( EdgeKeys( an ), [ key ], Show( an ) );
   // set, the ghost draws them
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   assert.equal( Q.MLRAdjustReflection( applied, "S1", key ).by.edges, "suggested" );
   const off = Row( Analyse( sc, {}, { edgeSuggestions: false } ), key );
   assert.ok( off.suggestion === null || off.suggestion.hole === undefined, JSON.stringify( off.suggestion ) );
   const clean = Analyse( probe );
   assert.deepEqual( EdgeKeys( clean ), [], Show( clean ) );
   assert.equal( Row( clean, key ).edgesMeasured.state, "measured" );
}, { slow: true } );

Test( "reflEdgeSuggestAlign: a lattice with a fitted alignment (D32), one hole moved by (8, -6) px: suggested as on the ramp", () =>
{
   const align = { "0,-1": { tx: 1.5, ty: -0.5, outer: [ 0.01, 0.004, -0.003, 0.002, 0 ], hole: [ 0.005, 0.02, 0.01, 0, 0.003 ] },
                   "1,0": { tx: -1, ty: 0.5, outer: [ -0.008, 0.003, 0.002, 0, 0 ], hole: [ 0.01, -0.01, 0.015, 0.002, 0 ] } };
   const an = Analyse( Scene( { seed: 31, size: 2400, snr: 4, nebula: false, cut: false, align, planted: { "0,-1": { hole: [ 8, -6 ] } } } ) );
   assert.deepEqual( EdgeKeys( an ), [ "0,-1" ], Show( an ) );
   const s = Row( an, "0,-1" ).suggestion;
   assert.ok( Math.hypot( s.hole[0] - 8, s.hole[1] + 6 ) <= 3 && s.rim === 0 && s.edge === 0 && s.soft === 0, JSON.stringify( s ) );
}, { slow: true } );

Test( "reflEdgeSuggestNarrow: an edge of half a grid cell and a rim of +0.35: a suggestion, if any, within 0.15 of the rim and confirmed as drawn; no other reflection", () =>
{
   const an = Analyse( Scene( { seed: 4, size: 2400, snr: 4, nebula: false, cut: false, edgeWidth: 2, planted: { "1,0": { rim: 0.35 } } } ) );
   assert.ok( EdgeKeys( an ).every( k => k === "1,0" ), Show( an ) );
   const r = Row( an, "1,0" );
   if ( r.suggestion !== null && r.suggestion.hole !== undefined )
   {
      assert.ok( Math.abs( r.suggestion.rim - 0.35 ) <= 0.15 && r.suggestion.edge === 0 && r.suggestion.soft === 0, JSON.stringify( r.suggestion ) );
      assert.ok( r.edgesMeasured.tried.some( t => t.pass ), JSON.stringify( r.edgesMeasured.tried ) );
   }
}, { slow: true } );

Test( "reflEdgeSuggestTime: on reflEdgeSuggest's scene the edge step adds at most a third to the analysis's time", () =>
{
   const sc = Scene( SUGGEST );
   Analyse( sc );
   // the step's own time, by a wrapper on its entry point in the core's context
   const step = Q.MLRReflEdgeAnalysis;
   let ms = 0;
   Q.MLRReflEdgeAnalysis = function( ctx )
   {
      const t0 = process.hrtime.bigint();
      const r = step( ctx );
      ms += Number( process.hrtime.bigint() - t0 )/1e6;
      return r;
   };
   try
   {
      const t0 = process.hrtime.bigint();
      Analyse( sc );
      const total = Number( process.hrtime.bigint() - t0 )/1e6;
      console.log( "      the edge step: " + ms.toFixed( 0 ) + " ms of an analysis of " + total.toFixed( 0 ) + " ms (" +
                   (100*ms/(total - ms)).toFixed( 0 ) + " % added)" );
      assert.ok( ms > 0 && ms <= (total - ms)/3, ms + " ms of " + total + " ms" );
   }
   finally
   {
      Q.MLRReflEdgeAnalysis = step;
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRReflEdgeSuggest.test.js - Released 2026-12-04
