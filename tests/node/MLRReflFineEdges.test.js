// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflFineEdges.test.js - Released 2026-12-04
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
 * The finer measurement (milestone M11p; design 7.33; D205 to D212; the
 * rows of design 9.1's revision 8.22 table): Analyse's edge step on the
 * full-resolution image, with the amount and the place of a reflection
 * above the background-contrast limit. Drawn scenes (tools/refl-vane-
 * scenes.js) as revision 8.21's, most with R41's strong smooth structure
 * (16 blobs of 30 to 250 px at 3 to 15 times the reflection's brightness),
 * each handing its image to the analysis. "Hard" tests fail with
 * analysis.fineEdges false. Seeds where the rule passes were chosen by a
 * search (the amount passes on few reflections: R41 found 8 of 76).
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
const s_analyses = {};

/*
 * A drawn scene, cached by its options (an edge width of 8 px, no cut).
 */
function Scene( o )
{
   const spec = Object.assign( { edgeWidth: 8, cut: false }, o );
   const key = JSON.stringify( spec );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = V.DrawnScene( Q, spec );
   return s_scenes[key];
}

function Analyse( sc, adjust, options )
{
   return V.AnalyseScene( Q, sc, adjust, options );
}

/*
 * The analysis with the fine pass (the scene's image handed over,
 * fineEdges true, the clock for its time), cached by the scene and the
 * adjust when neither options nor a debug hook is given.
 */
function Fine( sc, adjust, options )
{
   const o = Object.assign( { image: sc.image, fineEdges: true, clock: () => Number( process.hrtime.bigint() )/1e9 }, options || {} );
   if ( options !== undefined )
      return Analyse( sc, adjust, o );
   const key = JSON.stringify( [ Object.keys( s_scenes ).find( k => s_scenes[k] === sc ), adjust || {} ] );
   if ( s_analyses[key] === undefined )
      s_analyses[key] = Analyse( sc, adjust, o );
   return s_analyses[key];
}

const Row = ( an, key ) => an.rows.find( r => r.key === key );
const Plain = an => JSON.stringify( an, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
const Show = an => JSON.stringify( an.rows.map( r => [ r.key, +r.scores.contrast.toFixed( 2 ), r.suggestion, r.marks,
                                                       (r.edgesMeasured !== undefined) ? [ r.edgesMeasured.state, r.edgesMeasured.why ] : null ] ) );
// the rows whose suggestion the fine pass made (a field marked "edge lines";
// an array of this realm, not the core's context)
const FineKeys = an => Array.from( an.rows.filter( r => r.suggestion !== null &&
                                                        [ "edges", "amount", "nudge" ].some( g => r.marks[g] === "edge lines" ) ),
                                   r => r.key ).sort();

// R41's strong smooth structure at light/noise 4
const STRONG = { size: 2400, snr: 4, structure: "strong" };
// reflFine's scene (check-regression's drawnFine): three edge values
const EDGES = { "1,0": { soft: 0.04 }, "0,-1": { hole: [ 8, -6 ] }, "-1,0": { edge: 0.012 } };
const FINE = Object.assign( { seed: 1, planted: EDGES }, STRONG );
// the amount at 0.7 and 1.3, the place 4 px off, on four reflections
const AMOUNTS = { "1,0": { amount: 0.7 }, "-1,0": { amount: 1.3 }, "0,1": { amount: 0.7 }, "0,-1": { amount: 1.3 } };
const PLACES = { "1,0": { nudge: [ 4, 0 ] }, "-1,0": { nudge: [ 0, 4 ] }, "0,1": { nudge: [ -2.83, 2.83 ] }, "0,-1": { nudge: [ 0, -4 ] } };
const AMOUNT = Object.assign( { seed: 18, planted: AMOUNTS }, STRONG );
const PLACE = Object.assign( { seed: 13, planted: PLACES }, STRONG );

// ----------------------------------------------------------------------------
// Quick
// ----------------------------------------------------------------------------

Test( "reflFineText: the info box's sentences of design 7.33's \"What is shown\", the list's text, the summary's lines, the table's edgesMeasured and the report's line", () =>
{
   const S = ( em, e ) => Q.MLRReflEdgeSentence( em, (e !== undefined) ? e : null );
   const base = { state: "measured", can: [ "rim", "edge", "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ],
                  values: [ 0.36, 0.011, 0.033*0.033, 3.5, -4.6, 0.21, 11, 3 ], errors: [ 0.28, 0.004, 0.001, 3.2, 3.1, 0.3, 4, 4 ],
                  nulls: [ 0.2, 0.002, 0.001, 2, 2, 0.2, 3, 3 ], floors: [ 0.28, 0.004, 0.001, 3.2, 3.1, 0.39, 5, 5 ], why: {},
                  sectors: { outer: 16, hole: 16 }, screened: 0, rounds: 2, current: { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] },
                  asked: null, suggested: null, place: null, refused: false, same: false, lines: { before: null, now: null, after: null },
                  gain: NaN, tried: [], renders: 8, fine: true, box: [ 820, 812 ], onNebula: true,
                  amount: { value: 0.21, error: 0.3, null: 0.2, floor: 0.39, reason: "within", now: 1, suggested: null, edges: null },
                  placeMeasured: { value: [ 11, 3 ], error: [ 4, 4 ], null: [ 3, 3 ], floor: [ 5, 5 ], reason: "within", suggested: null } };
   const E = o => Object.assign( {}, base, o );
   const plain = "Its edges show no clear difference from the pattern's (rim +0.36 ± 0.28, outer edge +1.1 ± 0.4 %, soft 0.033, " +
                 "hole moved (+3.5, -4.6) ± 3.2 px).";
   // read, not set
   assert.equal( S( E( {} ) ), "Measured on the full image. " + plain + " Its edges give an amount of +21 % ± 39 % and a move of (11, 3) ± " +
                               "(5, 5) px: within the uncertainty." );
   // small floors: to 0.1 px; no "-0"
   assert.equal( S( E( { amount: Object.assign( {}, base.amount, { value: -0.004, floor: 0.09 } ),
                         placeMeasured: Object.assign( {}, base.placeMeasured, { value: [ 0.33, 2.54 ], floor: [ 0.83, 0.66 ] } ) } ) ),
                 "Measured on the full image. " + plain + " Its edges give an amount of 0 % ± 9 % and a move of (0.3, 2.5) ± (0.8, 0.7) px: " +
                 "within the uncertainty." );
   // kept by the rule, refused as drawn
   assert.equal( S( E( { amount: Object.assign( {}, base.amount, { reason: "drawn" } ) } ) ),
                 "Measured on the full image. " + plain + " Its edges give an amount of +21 % ± 39 % and a move of (11, 3) ± (5, 5) px, " +
                 "but drawn that way its edge lines would not get cleaner." );
   // set on nebula
   assert.equal( S( E( { amount: Object.assign( {}, base.amount, { reason: "kept", suggested: 0.74, now: 1 } ), place: [ 3.2, -1.4 ],
                         placeMeasured: Object.assign( {}, base.placeMeasured, { reason: "kept", suggested: [ 3.2, -1.4 ] } ) } ) ),
                 "Measured on the full image. " + plain + " On nebula: amount 0.74 (was 1.00) and moved by (+3.2, -1.4) px, from its edges." );
   // with the four set: D202's sentence, the place told as the nebula's
   assert.equal( S( E( { suggested: { rim: 0, edge: 0, soft: 0, hole: [ 9.7, 8.6 ] }, place: [ 2, -1 ] } ) ),
                 "Measured on the full image. Analyse measured its edges and set: hole moved (+9.7, +8.6) px. On nebula: moved by " +
                 "(+2.0, -1.0) px, from its edges." );
   // below the contrast limit: the hole's correction of the place, as M11o
   assert.equal( S( E( { onNebula: false, suggested: { rim: 0, edge: 0, soft: 0, hole: [ 9.7, 8.6 ] }, place: [ -6, -4.8 ],
                         amount: Object.assign( {}, base.amount, { reason: "contrast" } ),
                         placeMeasured: Object.assign( {}, base.placeMeasured, { reason: "contrast" } ) } ) ),
                 "Measured on the full image. Analyse measured its edges and set: hole moved (+9.7, +8.6) px. Its hole is off-centre, so its " +
                 "place was corrected by (-6.0, -4.8) px." );
   // the two edges' amounts
   assert.equal( S( E( { amount: Object.assign( {}, base.amount, { edges: [ [ 0.3, 0.05 ], [ -0.1, 0.05 ] ] } ) } ) ),
                 "Measured on the full image. " + plain + " Its edges give an amount of +21 % ± 39 % and a move of (11, 3) ± (5, 5) px: " +
                 "within the uncertainty. Its two edges ask for different amounts; try Slope." );
   assert.equal( S( E( { amount: Object.assign( {}, base.amount, { edges: [ [ 0.3, 0.1 ], [ 0.1, 0.1 ] ] } ) } ) ).indexOf( "Slope" ), -1 );
   // not measured
   assert.equal( S( E( { state: "few", values: null } ) ), "Measured on the full image. Its edges could not be measured: too little of them " +
                                                          "can be used here." );
   assert.equal( S( E( { state: "clipped", values: null } ) ), "" );
   // the list's text
   assert.equal( Q.MLRReflEdgeMeasuredText( E( {} ) ), "rim +0.36 ± 0.28, outer edge +1.1 ± 0.4 %, soft 0.033, hole moved (+3.5, -4.6) ± " +
                                                      "3.2 px, amount +21 ± 39 %, place (+11.0, +3.0) ± (5.0, 5.0) px" );
   // the table and the report
   const em = E( { amount: Object.assign( {}, base.amount, { reason: "kept", suggested: 0.74 } ), place: [ 3.2, -1.4 ],
                   placeMeasured: Object.assign( {}, base.placeMeasured, { reason: "kept", suggested: [ 3.2, -1.4 ] } ) } );
   const row = { sourceId: "S1", key: "1,0", kind: "disc", label: "S1 (1,0)", verdict: "suggested", sentence: "",
                 scores: { body: 10, edge: 20, vane: NaN, left: 12, level: 1, contrast: 3 },
                 suggestion: { amount: 0.74, nudge: [ 3.2, -1.4 ] }, marks: { amount: "edge lines", nudge: "edge lines" }, stale: false,
                 edgesMeasured: em };
   const an = { adjustKey: Q.MLRAdjustToJSON( Q.MLRAdjustWithoutFloor( Q.MLRNewAdjust( {} ) ) ), rows: [ row ],
                summary: [ "1 reflections: 1 suggested.", "Edges: measured on the full image on 1 of 1 reflections in 2.5 s, 1 suggested." ] };
   const t = Q.MLRAnalysisTable( an, Q.MLRNewAdjust( {} ) ).rows[0].edgesMeasured;
   assert.ok( t.fine === true && t.box[0] === 820 && t.onNebula === true && t.amount.suggested === 0.74 && t.amount.floor === 0.39 &&
              t.placeMeasured.value[0] === 11 && t.placeMeasured.suggested[1] === -1.4, JSON.stringify( t ) );
   const lines = Q.MLRAnalysisReportLines( Q.MLRAnalysisTable( an, Q.MLRNewAdjust( {} ) ) );
   assert.ok( lines[0].indexOf( "Edges: measured on the full image on 1 of 1 reflections in 2.5 s, 1 suggested." ) >= 0, lines[0] );
   assert.ok( lines[1].indexOf( "; edges measured on the full image: rim +0.36" ) >= 0 && lines[1].indexOf( "amount +21 ± 39 %" ) >= 0,
              lines[1] );
   // the offer
   const offer = { summary: [] };
   Q.MLRReflFineOffer( offer, { estimate: { seconds: 459.6, mpx: 510.7, reflections: 8 }, rate: 0.9 } );
   assert.deepEqual( offer.summary, [ "The finer measurement would take about 460 s: Analyse finely." ] );
   assert.ok( offer.fine.ran === false && offer.fine.estimate === 459.6 && offer.fine.reflections === 8, JSON.stringify( offer.fine ) );
} );

Test( "reflFineOff (quick part): fineEdges false, no image handed over, or an image of another size: the analysis is M11o's, with no fine field", () =>
{
   const sc = Scene( { seed: 3, size: 800, snr: 4, nebula: false } );
   const grid = Plain( Analyse( sc ) );
   assert.equal( Plain( Analyse( sc, {}, { fineEdges: false, image: sc.image } ) ), grid );
   assert.equal( Plain( Analyse( sc, {}, { fineEdges: true } ) ), grid );
   const other = { channels: [ new Float32Array( 400*400 ) ], width: 400, height: 400 };
   assert.equal( Plain( Analyse( sc, {}, { fineEdges: true, image: other } ) ), grid );
   const an = Analyse( sc );
   assert.ok( an.fine === undefined && an.rows.every( r => r.edgesMeasured === undefined || r.edgesMeasured.fine === undefined ), Show( an ) );
}, { slow: true } );

Test( "reflFineBox (quick): the box is the centres ± 1.32 R and 4 px, cut by the frame; its leftover is the image less MLRApplyRemoval()'s correction with the same adjust, less the grid's background interpolated; a pixel of 0, not finite or in an unusable grid cell is not used", () =>
{
   // the rectangle
   assert.deepEqual( Object.assign( {}, Q.MLRReflFineRect( { R: 80, centres: [ { x: 300, y: 200 } ] }, 1000, 1000 ) ),
                     { x0: 190, y0: 90, w: 220, h: 220 } );
   assert.deepEqual( Object.assign( {}, Q.MLRReflFineRect( { R: 80, centres: [ { x: 50, y: 200 }, { x: 60, y: 210 } ] }, 1000, 280 ) ),
                     { x0: 0, y0: 90, w: 170, h: 190 } );
   assert.equal( Q.MLRReflFineRect( { R: 80, centres: [ { x: -100, y: 200 } ] }, 1000, 1000 ), null );
   // a small scene (discs of 80 px), the star off the middle: boxes cut by
   // the frame and boxes that reach a neighbour's disc
   const sc = V.DrawnScene( Q, { seed: 3, size: 640, snr: 4, nebula: false, cut: true, edgeWidth: 8 } );
   const W = sc.image.width;
   const H = sc.image.height;
   const img = sc.image.channels[0];
   // a few pixels of 0 and one not finite in the middle of the frame
   const dead = [ 320*W + 300, 320*W + 301, 321*W + 300 ];
   for ( const q of dead )
      img[q] = 0;
   img[322*W + 302] = NaN;
   dead.push( 322*W + 302 );
   const debug = { fineBoxes: [] };
   const an = Analyse( sc, {}, { image: sc.image, fineEdges: true, debug } );
   const boxes = debug.fineBoxes;
   assert.ok( boxes.length >= 4, boxes.length + " boxes" );
   assert.ok( boxes.some( b => b.rect.x0 === 0 || b.rect.y0 === 0 || b.rect.x0 + b.rect.w === W || b.rect.y0 + b.rect.h === H ), "one cut" );
   const Meets = ( a, b ) => a.x0 < b.x0 + b.w && b.x0 < a.x0 + a.w && a.y0 < b.y0 + b.h && b.y0 < a.y0 + a.h;
   assert.ok( boxes.some( a => boxes.some( b => a !== b && Meets( a.rect, b.rect ) ) ), "boxes that overlap" );
   // the correction as the removal draws it, with the same adjust
   const plan = Q.MLRRemovalPlan( sc.result.lattices, W, H, 1, { sources: sc.result.sources, adjust: boxes[0].adjust } );
   const C = Q.MLRApplyRemoval( [ img ], W, H, plan, { keepModel: true, floor: null } ).model[0];
   let worst = 0;
   let checked = 0;
   for ( const b of boxes )
   {
      const g = b.grid;
      const f = g.scale;
      const Wg = g.width;
      const Hg = g.height;
      const { x0, y0, w, h } = b.rect;
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            const X = x0 + i;
            const Y = y0 + j;
            const q = Y*W + X;
            // the background: grid cell k centred at k f + (f - 1)/2
            const u = Math.max( 0, Math.min( Wg - 1, (X - (f - 1)/2)/f ) );
            const v = Math.max( 0, Math.min( Hg - 1, (Y - (f - 1)/2)/f ) );
            const ku = Math.min( Wg - 2, Math.floor( u ) );
            const kv = Math.min( Hg - 2, Math.floor( v ) );
            const a = u - ku;
            const c = v - kv;
            const B = b.B;
            const bg = (1 - c)*((1 - a)*B[kv*Wg + ku] + a*B[kv*Wg + ku + 1]) + c*((1 - a)*B[(kv + 1)*Wg + ku] + a*B[(kv + 1)*Wg + ku + 1]);
            const cell = Math.min( Hg - 1, Math.floor( Y/f ) )*Wg + Math.min( Wg - 1, Math.floor( X/f ) );
            const usable = img[q] !== 0 && isFinite( img[q] ) && b.gridUsable[cell] ? 1 : 0;
            assert.equal( b.usable[j*w + i], usable, "usable at " + X + ", " + Y );
            if ( !usable )
               continue;
            worst = Math.max( worst, Math.abs( b.y[j*w + i] - (img[q] - C[q] - bg) ) );
            ++checked;
         }
   }
   // (the correction is held in 32 bits)
   assert.ok( worst <= 1e-3*V.AMP[0], "worst " + worst + " of " + checked );
   assert.ok( dead.some( q => boxes.some( b => { const X = q % W; const Y = Math.floor( q/W );
                                                 return X >= b.rect.x0 && X < b.rect.x0 + b.rect.w && Y >= b.rect.y0 && Y < b.rect.y0 + b.rect.h; } ) ),
              "a dead pixel lies in a box" );
   assert.ok( an.rows.some( r => r.edgesMeasured !== undefined && r.edgesMeasured.fine === true ), Show( an ) );
} );

Test( "regressionM11o: MLRRegressionOptions( \"m11o\" ) (commit 44ad84d) sets the analysis's fineEdges false, as every older level does; check-regression's m11o level has the drawn fine scene", () =>
{
   // (M11r, D240: and the three switches of M11r; M11s, D253: and costModel
   // "frame"; M11t, D257: and fitOptions' two switches, last)
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11o" ) ),
                 JSON.stringify( { analysis: { fineEdges: false }, manualSizes: false, manualGhost: false, profileVanes: false,
                                   costModel: "frame", fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: false, needChannel: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   assert.equal( P.MLRRegressionOptions( "m11o", { analysis: { fineEdges: true } } ).analysis.fineEdges, true );
   for ( const level of [ "m9", "m10c", "m10e1", "m11b", "m11d", "m11g", "m11i", "m11k", "m11l", "m11n" ] )
      assert.equal( P.MLRRegressionOptions( level ).analysis.fineEdges, false, level );
   assert.equal( LEVELS.m11o.rev, "44ad84d" );
   assert.ok( LEVELS.m11o.drawnFine === true && LEVELS.m11o.drawnEdge === true && LEVELS.m11o.forced === true );
} );

// ----------------------------------------------------------------------------
// Slow
// ----------------------------------------------------------------------------

Test( "reflFineOff: with fineEdges false and the image handed over, M11o's scenes (plain, a ghost, the strong structure) analyse as with no image", () =>
{
   for ( const o of [ { seed: 1, size: 2400, snr: 4, nebula: false, planted: { "1,0": { rim: 0.35 }, "0,-1": { hole: [ 8, -6 ] } } },
                      { seed: 3, size: 2400, snr: 4, nebula: false, ghost: true },
                      FINE ] )
   {
      const sc = Scene( o );
      assert.equal( Plain( Analyse( sc, {}, { image: sc.image, fineEdges: false } ) ), Plain( Analyse( sc ) ), JSON.stringify( o ) );
   }
}, { slow: true } );

Test( "reflFine (hard): a soft edge of 0.04, a hole moved by (8, -6) px and an outer edge of +1.2 % under the strong structure: each found by the fine pass (the hole within 3 px, the outer edge within 0.4 %, the soft edge within 0.02); fine true and the box's size on every measured row; no other reflection", () =>
{
   const sc = Scene( FINE );
   const an = Fine( sc );
   assert.deepEqual( FineKeys( an ), Object.keys( EDGES ).sort(), Show( an ) );
   for ( const key of Object.keys( EDGES ) )
   {
      const s = Row( an, key ).suggestion;
      const p = EDGES[key];
      if ( p.hole !== undefined )
         assert.ok( Math.hypot( s.hole[0] - p.hole[0], s.hole[1] - p.hole[1] ) <= 3, key + ": " + JSON.stringify( s ) );
      if ( p.edge !== undefined )
         assert.ok( Math.abs( s.edge - p.edge ) <= 0.004, key + ": " + JSON.stringify( s ) );
      if ( p.soft !== undefined )
         assert.ok( Math.abs( s.soft - p.soft ) <= 0.02, key + ": " + JSON.stringify( s ) );
      assert.equal( Row( an, key ).marks.edges, "edge lines" );
   }
   for ( const r of an.rows )
      if ( r.edgesMeasured !== undefined && r.edgesMeasured.state === "measured" )
         assert.ok( r.edgesMeasured.fine === true && r.edgesMeasured.box[0] >= 16 && r.edgesMeasured.box[1] >= 16, r.key );
   assert.ok( an.fine.ran === true && an.fine.measured === 8 && an.fine.suggested === 3, JSON.stringify( an.fine ) );
   // hard: with fineEdges false no row is measured on the full image (the
   // grid's step finds the same three values on this scene, as R41 found on
   // SII: the full image's gain is the amount and the place on nebula)
   const grid = Analyse( sc, {}, { image: sc.image, fineEdges: false } );
   assert.ok( grid.fine === undefined && grid.rows.every( r => r.edgesMeasured === undefined || r.edgesMeasured.fine === undefined ),
              "no fine field with fineEdges false" );
}, { slow: true } );

Test( "reflFineNone (hard for the check): the strong structure with nothing planted, two seeds each at light/noise 4, 1 and 0.5: no value from the fine pass", () =>
{
   let measured = 0;
   for ( const snr of [ 4, 1, 0.5 ] )
      for ( const seed of [ 0, 1 ] )
      {
         const an = Fine( V.DrawnScene( Q, { seed, size: 2400, snr, structure: "strong", cut: false, edgeWidth: 8 } ), {}, {} );
         assert.deepEqual( FineKeys( an ), [], snr + " " + seed + ": " + Show( an ) );
         assert.ok( an.rows.every( r => r.suggestion === null || [ "rim", "edge", "soft", "hole" ].every( k => r.suggestion[k] === undefined ) ),
                    snr + " " + seed + ": " + Show( an ) );
         measured += an.rows.filter( r => r.edgesMeasured !== undefined && r.edgesMeasured.state === "measured" ).length;
      }
   assert.ok( measured >= 40, measured + " measured" );
}, { slow: true } );

Test( "reflFineAmount (hard): reflections above the contrast limit drawn at 0.7 and 1.3 of their amount: each gets an amount within 0.06 of the truth, marked edge lines; with fineEdges false none does (R18 declines)", () =>
{
   const sc = Scene( AMOUNT );
   const an = Fine( sc );
   for ( const key of [ "-1,0", "0,1", "1,0" ] )
   {
      const r = Row( an, key );
      assert.ok( r.scores.contrast > 1, key + " above the limit" );
      assert.ok( r.suggestion !== null && Math.abs( r.suggestion.amount - AMOUNTS[key].amount ) <= 0.06 && r.marks.amount === "edge lines",
                 key + ": " + Show( an ) );
      assert.ok( r.edgesMeasured.amount.reason === "kept" && r.edgesMeasured.amount.suggested === r.suggestion.amount,
                 JSON.stringify( r.edgesMeasured.amount ) );
   }
   assert.ok( FineKeys( an ).every( k => AMOUNTS[k] !== undefined ), Show( an ) );
   const off = Analyse( sc );
   for ( const key of [ "-1,0", "0,1", "1,0" ] )
   {
      const r = Row( off, key );
      assert.ok( r.suggestion === null || r.suggestion.amount === undefined, key + ": " + Show( off ) );
   }
}, { slow: true } );

Test( "reflFinePlace (hard): reflections above the contrast limit 4 px off their place: each place within 1.5 px; with fineEdges false none", () =>
{
   const sc = Scene( PLACE );
   const an = Fine( sc );
   for ( const key of Object.keys( PLACES ) )
   {
      const r = Row( an, key );
      const p = PLACES[key].nudge;
      assert.ok( r.scores.contrast > 1, key + " above the limit" );
      assert.ok( r.suggestion !== null && Math.hypot( r.suggestion.nudge[0] - p[0], r.suggestion.nudge[1] - p[1] ) <= 1.5 &&
                 r.marks.nudge === "edge lines", key + ": " + Show( an ) );
   }
   const off = Analyse( sc );
   assert.ok( off.rows.every( r => r.suggestion === null || r.suggestion.nudge === undefined ), Show( off ) );
}, { slow: true } );

Test( "reflFineBelow: on a plain sky (every contrast at most 1) a reflection at 0.7 of its amount and one 4 px off: the amount and the place are R18's, as with fineEdges false; a hole moved there is checked with the grid's scores read", () =>
{
   const sc = Scene( { seed: 12, size: 2400, snr: 4, nebula: false,
                       planted: { "1,0": { amount: 0.7 }, "0,1": { nudge: [ 4, 0 ] }, "-1,0": { hole: [ 8, -6 ] } } } );
   const an = Fine( sc );
   const off = Analyse( sc );
   assert.ok( an.rows.every( r => r.scores.contrast <= 1 ), Show( an ) );
   for ( const key of [ "1,0", "0,1" ] )
   {
      const a = Row( an, key );
      const b = Row( off, key );
      assert.deepEqual( [ a.suggestion.amount, a.suggestion.nudge, a.marks.amount, a.marks.nudge ],
                        [ b.suggestion.amount, b.suggestion.nudge, b.marks.amount, b.marks.nudge ], key );
   }
   assert.ok( Math.abs( Row( an, "1,0" ).suggestion.amount - 0.7 ) <= 0.05 && Row( an, "1,0" ).marks.amount !== "edge lines" );
   assert.equal( Row( an, "1,0" ).edgesMeasured.amount.reason, "contrast" );
   const h = Row( an, "-1,0" );
   assert.ok( h.suggestion !== null && Math.hypot( h.suggestion.hole[0] - 8, h.suggestion.hole[1] + 6 ) <= 3, Show( an ) );
   assert.ok( h.edgesMeasured.tried.length >= 1 && h.edgesMeasured.tried.every( t => typeof t.scoreRise === "number" && isFinite( t.scoreRise ) ),
              JSON.stringify( h.edgesMeasured.tried ) );
}, { slow: true } );

Test( "reflFineSigma: the amount read between 3 and 4 floors, the place between 5 and 4 on nebula: neither set; the row gives the value, the error, the floor and \"within the uncertainty\"", () =>
{
   const a = Row( Fine( Scene( Object.assign( {}, AMOUNT, { seed: 4, snr: 2.5 } ) ) ), "1,0" );
   const am = a.edgesMeasured.amount;
   assert.ok( a.scores.contrast > 1 && Math.abs( am.value )/am.floor >= 3 && Math.abs( am.value )/am.floor < 4 && am.reason === "within",
              JSON.stringify( am ) );
   assert.ok( a.suggestion === null || a.suggestion.amount === undefined, JSON.stringify( a.suggestion ) );
   assert.ok( am.error > 0 && am.null > 0, JSON.stringify( am ) );
   assert.ok( Q.MLRReflEdgeSentence( a.edgesMeasured, null ).indexOf( ": within the uncertainty." ) > 0, Q.MLRReflEdgeSentence( a.edgesMeasured, null ) );
   const p = Row( Fine( Scene( Object.assign( {}, PLACE, { snr: 1 } ) ) ), "0,-1" );
   const pm = p.edgesMeasured.placeMeasured;
   const ratio = Math.hypot( pm.value[0], pm.value[1] )/Math.max( pm.floor[0], pm.floor[1] );
   assert.ok( p.scores.contrast > 1 && ratio >= 4 && ratio < 5 && pm.reason === "within", ratio + " " + JSON.stringify( pm ) );
   assert.ok( p.suggestion === null || p.suggestion.nudge === undefined, JSON.stringify( p.suggestion ) );
   assert.ok( Q.MLRReflEdgeSentence( p.edgesMeasured, null ).indexOf( "a move of (" ) > 0, Q.MLRReflEdgeSentence( p.edgesMeasured, null ) );
}, { slow: true } );

Test( "reflFineRefit: a hole moved by (8, -6) px with the place 2 px off (under 5 floors): Hole moved within 3 px; the place is fitted beside it and not set", () =>
{
   const planted = { "1,0": { hole: [ 8, -6 ], nudge: [ 2, 0 ] }, "-1,0": { hole: [ 8, -6 ], nudge: [ 0, 2 ] } };
   const an = Fine( Scene( Object.assign( { seed: 1, planted }, STRONG ) ) );
   for ( const key of Object.keys( planted ) )
   {
      const r = Row( an, key );
      const em = r.edgesMeasured;
      assert.ok( r.suggestion !== null && Math.hypot( r.suggestion.hole[0] - 8, r.suggestion.hole[1] + 6 ) <= 3, key + ": " + Show( an ) );
      assert.ok( r.suggestion.nudge === undefined && r.marks.nudge === undefined, key + ": " + JSON.stringify( r.suggestion ) );
      const pm = em.placeMeasured;
      const n = planted[key].nudge;
      assert.ok( pm.reason === "within" && Math.hypot( pm.value[0] - n[0], pm.value[1] - n[1] ) <= 1, key + ": " + JSON.stringify( pm ) );
   }
}, { slow: true } );

Test( "reflFineNebulaCheck: a reflection above the limit 4 px off its place, whose body score rises with the place set: set (the lines decide alone); with the grid's scores read there (a test option) refused for the score", () =>
{
   const sc = Scene( Object.assign( { seed: 0, planted: PLACES }, STRONG ) );
   const r = Row( Fine( sc ), "1,0" );
   assert.ok( r.scores.contrast > 1 && r.suggestion !== null && Math.hypot( r.suggestion.nudge[0] - 4, r.suggestion.nudge[1] ) <= 1.5,
              JSON.stringify( r.suggestion ) );
   assert.ok( r.edgesMeasured.tried.every( t => !(t.scoreRise === t.scoreRise) ), "no score read" );
   const s = Row( Fine( sc, {}, { debug: { fineNebulaScores: true } } ), "1,0" );
   assert.ok( s.suggestion === null || s.suggestion.nudge === undefined, JSON.stringify( s.suggestion ) );
   const t = s.edgesMeasured.tried;
   assert.ok( t.length >= 1 && t.every( q => !q.pass ) && t.some( q => q.scoreRise > 1 && q.gain >= 0.15 ), JSON.stringify( t ) );
   assert.equal( s.edgesMeasured.placeMeasured.reason, "drawn" );
}, { slow: true } );

Test( "reflFineHand: reflFine's scene with a rim set by hand on the reflection of the soft edge: it gets nothing from the fine pass and its row lists what would be set; reflFineAmount's with an amount set by hand: the hand amount stays", () =>
{
   const sc = Scene( FINE );
   const hand = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { rim: 0.2 }, "hand" );
   const an = Fine( sc, hand );
   const r = Row( an, "1,0" );
   const em = r.edgesMeasured;
   assert.ok( r.suggestion !== null && Math.abs( r.suggestion.soft - 0.04 ) <= 0.02, Show( an ) );
   assert.ok( em.amount.reason === "edges by hand" && em.placeMeasured.reason === "edges by hand", JSON.stringify( [ em.amount, em.placeMeasured ] ) );
   const e0 = Q.MLRAdjustReflection( hand, "S1", "1,0" );
   assert.ok( Q.MLRReflEdgeSentence( em, e0 ).indexOf( "your edge values are kept" ) >= 0, Q.MLRReflEdgeSentence( em, e0 ) );
   const applied = Q.MLRApplySuggestions( hand, an );
   const e = Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" );
   assert.ok( e.rim === 0.2 && e.soft === 0 && e.by.edges === "hand", JSON.stringify( e ) );
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "0,-1" ).by.edges, "suggested" );
   // the amount by hand
   const sa = Scene( AMOUNT );
   const ha = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { amount: 0.85 }, "hand" );
   const ra = Row( Fine( sa, ha ), "1,0" );
   assert.ok( ra.suggestion === null || ra.suggestion.amount === undefined, JSON.stringify( ra.suggestion ) );
   assert.equal( ra.edgesMeasured.amount.reason, "by hand" );
   const ea = Q.MLRAdjustReflection( Q.MLRApplySuggestions( ha, { rows: [ ra ] } ).adjust, "S1", "1,0" );
   assert.ok( ea.amount === 0.85 && ea.by.amount === "hand", JSON.stringify( ea ) );
}, { slow: true } );

Test( "reflFineAuto: fineEdges \"auto\" at 0.9 s per megapixel runs the fine pass; at 100 the grid's step runs (M11o's values), the summary gives the estimate and names Analyse finely; fineEdges true runs it whatever the estimate", () =>
{
   const sc = Scene( FINE );
   const auto = Analyse( sc, {}, { image: sc.image, fineEdges: "auto", fineSecondsPerMpx: 0.9 } );
   assert.ok( auto.fine.ran === true && auto.fine.estimate <= 60, JSON.stringify( auto.fine ) );
   assert.deepEqual( FineKeys( auto ), Object.keys( EDGES ).sort() );
   const slow = Analyse( sc, {}, { image: sc.image, fineEdges: "auto", fineSecondsPerMpx: 100 } );
   assert.ok( slow.fine.ran === false && slow.fine.estimate > 60 && slow.fine.reflections === 8, JSON.stringify( slow.fine ) );
   const line = "The finer measurement would take about " + Math.round( slow.fine.estimate ) + " s: Analyse finely.";
   assert.ok( slow.summary.indexOf( line ) >= 0, slow.summary.join( " | " ) );
   const c = JSON.parse( Plain( slow ) );
   delete c.fine;
   c.summary = c.summary.filter( s => s !== line );
   assert.equal( JSON.stringify( c ), Plain( Analyse( sc ) ) );
   const forced = Analyse( sc, {}, { image: sc.image, fineEdges: true, fineSecondsPerMpx: 100 } );
   assert.ok( forced.fine.ran === true, JSON.stringify( forced.fine ) );
   // question 100 (owner, 2026-12-04; D226): "offer", the dialog's, never
   // runs it, however short the estimate: the grid's step and the offer
   const offer = Analyse( sc, {}, { image: sc.image, fineEdges: "offer", fineSecondsPerMpx: 0.9 } );
   assert.ok( offer.fine.ran === false && offer.fine.estimate <= 60 && offer.fine.reflections === 8, JSON.stringify( offer.fine ) );
   const offered = "The finer measurement would take about " + Math.round( offer.fine.estimate ) + " s: Analyse finely.";
   assert.ok( offer.summary.indexOf( offered ) >= 0, offer.summary.join( " | " ) );
   const o = JSON.parse( Plain( offer ) );
   delete o.fine;
   o.summary = o.summary.filter( s => s !== offered );
   assert.equal( JSON.stringify( o ), Plain( Analyse( sc ) ) );
}, { slow: true } );

Test( "reflFineOrder: vane shadows, a hole moved by (8, -6) px and a vane amount of 1.6: one edge step (every measured row fine); both suggested, the edge values the same with vaneAmount false; the suggestions set, a second analysis adds nothing", () =>
{
   const sc = Scene( { seed: 21, size: 2400, snr: 4, nebula: false, planted: { "1,0": { hole: [ 8, -6 ], vane: 1.6 } } } );
   const an = Fine( sc );
   assert.ok( an.rows.every( r => r.edgesMeasured === undefined || r.edgesMeasured.fine === true ), Show( an ) );
   assert.equal( an.summary.filter( s => s.indexOf( "Edges: measured" ) === 0 ).length, 1 );
   const r = Row( an, "1,0" );
   assert.ok( r.suggestion !== null && Math.hypot( r.suggestion.hole[0] - 8, r.suggestion.hole[1] + 6 ) <= 3 &&
              Math.abs( r.suggestion.vane - 1.6 ) <= 0.15, JSON.stringify( r.suggestion ) );
   const nv = Row( Fine( sc, {}, { vaneAmount: false } ), "1,0" );
   assert.deepEqual( [ nv.suggestion.rim, nv.suggestion.edge, nv.suggestion.soft, nv.suggestion.hole ],
                     [ r.suggestion.rim, r.suggestion.edge, r.suggestion.soft, r.suggestion.hole ] );
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   const again = Fine( sc, applied );
   assert.deepEqual( FineKeys( again ), [], Show( again ) );
   const ra = Row( again, "1,0" );
   assert.ok( ra.suggestion === null || ra.suggestion.vane === undefined, JSON.stringify( ra.suggestion ) );
}, { slow: true } );

Test( "reflFineTime: on reflFine's scene the fine pass takes at most 1 s per megapixel of boxes", () =>
{
   const an = Fine( Scene( FINE ) );
   const rate = an.fine.seconds/an.fine.mpx;
   console.log( "      the fine pass: " + an.fine.seconds.toFixed( 1 ) + " s for " + an.fine.mpx.toFixed( 2 ) + " Mpx of boxes (" +
                rate.toFixed( 2 ) + " s per Mpx)" );
   assert.ok( rate > 0 && rate <= 1, rate + " s per Mpx" );
}, { slow: true } );

Test( "reflFineMemory: a drawn scene of 9600 x 6400 with discs of 1140 px (boxes of 9 Mpx): the fine pass runs within Node's default heap, its live memory under 1.5 GB", () =>
{
   // the collector, to read the live memory when the sampled one is high
   let gc = null;
   try
   {
      require( "node:v8" ).setFlagsFromString( "--expose_gc" );
      gc = require( "node:vm" ).runInNewContext( "gc" );
   }
   catch ( x )
   {
      gc = null;
   }
   const Used = () => { const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; };
   // the baseline: the full suite runs every file in one process, and what
   // the files before this one still hold is not this pass's memory
   if ( gc !== null )
      gc();
   const base = Used();
   const sc = V.DrawnScene( Q, { seed: 1, size: 9120, width: 9600, height: 6400, snr: 4, cut: false, edgeWidth: 8, strips: true,
                                 structure: "strong" } );
   let peak = 0;
   let sampled = 0;
   const Sample = () =>
   {
      let m = Used();
      sampled = Math.max( sampled, m );
      if ( m - base > 1.2e9 && gc !== null )
      {
         gc();
         m = Used();
      }
      peak = Math.max( peak, m );
   };
   Q.MLRSetHeartbeat( Sample );
   let an;
   try
   {
      an = Analyse( sc, {}, { image: sc.image, fineEdges: true, clock: () => Number( process.hrtime.bigint() )/1e9 } );
   }
   finally
   {
      Q.MLRSetHeartbeat( null );
   }
   const boxes = an.rows.filter( r => r.edgesMeasured !== undefined && r.edgesMeasured.fine === true && r.edgesMeasured.box !== null &&
                                      r.edgesMeasured.box[0]*r.edgesMeasured.box[1] >= 9e6 );
   console.log( "      " + an.fine.mpx.toFixed( 1 ) + " Mpx of boxes in " + an.fine.seconds.toFixed( 1 ) + " s; live peak " +
                ((peak - base)/1e6).toFixed( 0 ) + " MB (sampled " + ((sampled - base)/1e6).toFixed( 0 ) + " MB" + ((gc === null) ? ", no collector" : "") +
                "; above " + (base/1e6).toFixed( 0 ) + " MB held before)" );
   assert.ok( boxes.length >= 2 && an.fine.ran === true && an.fine.measured >= 2, JSON.stringify( an.fine ) );
   assert.ok( peak - base < 1.5e9, ((peak - base)/1e6).toFixed( 0 ) + " MB above the baseline" );
}, { slow: true } );

Test( "regressionM11o (the fine scene): under MLRRegressionOptions( \"m11o\" ), with the image handed over, reflFine's scene analyses as with no image", () =>
{
   const sc = Scene( FINE );
   const o = Object.assign( { image: sc.image }, P.MLRRegressionOptions( "m11o" ).analysis );
   assert.equal( Plain( Analyse( sc, {}, o ) ), Plain( Analyse( sc ) ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRReflFineEdges.test.js - Released 2026-12-04
