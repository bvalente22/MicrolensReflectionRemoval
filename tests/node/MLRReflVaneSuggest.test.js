// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflVaneSuggest.test.js - Released 2026-12-03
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
 * Analyse suggests each reflection's vane amount (milestone M11l; design
 * 7.30, "Analyse and the vane amount"; D175 to D181; the reflVaneSuggest
 * rows of design 9.1's revision 8.19 table). Drawn scenes
 * (tools/refl-vane-scenes.js): the renderer's lattice layer with the values
 * to be found written into the reflections' entries, on a flat sky with
 * white noise; the lattice handed to the analysis has no values, so no fit
 * is under test. The quick tests draw a 1200 px frame (discs of 150 px on a
 * 3 px grid); the slow ones R38's 2400 px frame (discs of 300 px on a 4 px
 * grid). "Hard" tests fail with analysis.vaneAmount false.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const V = require( "../../tools/refl-vane-scenes.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;

const s_scenes = {};

/*
 * A drawn scene, cached by its options.
 */
function Scene( o )
{
   const key = JSON.stringify( o );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = V.DrawnScene( Q, o );
   return s_scenes[key];
}

function Analyse( sc, adjust, options )
{
   return V.AnalyseScene( Q, sc, adjust, options );
}

const Row = ( an, key ) => an.rows.find( r => r.key === key );
const VaneKeys = an => Array.from( an.rows.filter( r => r.suggestion !== null && r.suggestion.vane !== undefined ), r => r.key ).sort();
const Plain = an => JSON.stringify( an, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
const Show = an => JSON.stringify( an.rows.map( r => [ r.key, r.suggestion, r.vaneMeasured ] ) );

// the quick scene: light/noise 4 on a plain sky, (1,0) at 1.6 and (0,1) at 0.4
const SMALL = { seed: 1, size: 1200, snr: 4, nebula: false, cut: false, planted: { "1,0": { vane: 1.6 }, "0,1": { vane: 0.4 } } };
// the same at R38's size
const FULL = Object.assign( {}, SMALL, { size: 2400 } );

/*
 * Asserts that key is suggested within the larger of 0.10 and 3 floors of
 * value.
 */
function Suggested( an, key, value, label )
{
   const r = Row( an, key );
   assert.ok( r.suggestion !== null && r.suggestion.vane !== undefined, label + ": " + key + " not suggested: " + Show( an ) );
   const tol = Math.max( 0.10, 3*r.vaneMeasured.error );
   assert.ok( Math.abs( r.suggestion.vane - value ) <= tol, label + ": " + key + " suggested " + r.suggestion.vane + " for " + value +
              " (tolerance " + tol.toFixed( 3 ) + ")" );
   assert.equal( r.marks.vane, "vane strips" );
}

// ----------------------------------------------------------------------------
// Quick
// ----------------------------------------------------------------------------

Test( "reflVaneSuggest (hard): (1,0) at 1.6 and (0,1) at 0.4 are suggested within the larger of 0.10 and 3 floors, no other reflection; by.vane reads suggested once set; off: no vane value, no vaneMeasured", () =>
{
   const sc = Scene( SMALL );
   const an = Analyse( sc );
   Suggested( an, "1,0", 1.6, "small" );
   Suggested( an, "0,1", 0.4, "small" );
   assert.deepEqual( VaneKeys( an ), [ "0,1", "1,0" ], Show( an ) );
   assert.ok( an.summary.indexOf( "Vane shadows: measured on 8 of 8 reflections, 2 suggested." ) >= 0, an.summary.join( " | " ) );
   assert.ok( Row( an, "1,0" ).sentence.indexOf( "vane shadows 1." ) >= 0, Row( an, "1,0" ).sentence );
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an );
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" ).by.vane, "suggested" );
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" ).vane, Row( an, "1,0" ).suggestion.vane );
   const off = Analyse( sc, {}, { vaneAmount: false } );
   assert.ok( off.rows.every( r => (r.suggestion === null || r.suggestion.vane === undefined) && r.vaneMeasured === undefined ) &&
              off.vane === undefined, Show( off ) );
   // (2.2 s with M11o's edge step: slow from M11o on)
}, { slow: true } );

Test( "reflVaneSuggestOff: with nothing to measure (no vanes, mask mode, Vane shadows at 0) the analysis equals the one with vaneAmount false, without vaneMeasured", () =>
{
   const cases = [ [ "no vanes", Object.assign( {}, SMALL, { size: 800, mode: "none", planted: {} } ), {} ],
                   [ "mask mode", Object.assign( {}, SMALL, { size: 800, mask: true } ), {} ],
                   [ "vaneStrength 0", Object.assign( {}, SMALL, { size: 800 } ), { vaneStrength: 0 } ] ];
   for ( const [ label, o, adjust ] of cases )
   {
      const sc = Scene( o );
      const on = Analyse( sc, adjust );
      const off = Analyse( sc, adjust, { vaneAmount: false } );
      assert.equal( Plain( on ), Plain( off ), label );
      assert.ok( on.rows.every( r => r.vaneMeasured === undefined ) && on.vane === undefined, label );
   }
   // (2.0 s with M11o's edge step: slow from M11o on)
}, { slow: true } );

Test( "reflVaneSuggestCommon (quick part; hard for the check): every reflection at 1, light/noise 1: no vane suggestion, every measured value within 3 floors of 1", () =>
{
   const an = Analyse( Scene( { seed: 5, size: 1200, snr: 1, nebula: false, cut: false } ) );
   assert.deepEqual( VaneKeys( an ), [], Show( an ) );
   const measured = an.rows.filter( r => r.vaneMeasured !== undefined && r.vaneMeasured.why !== "few pieces" );
   assert.ok( measured.length >= 6, measured.length + " measured" );
   for ( const r of measured )
      assert.ok( Math.abs( r.vaneMeasured.value - 1 ) <= 3*r.vaneMeasured.error, r.key + ": " + JSON.stringify( r.vaneMeasured ) );
} );

Test( "reflVaneSuggestHand: a hand value of 1.2 on the reflection at 1.6 is kept and counted, the suggestion stays in the row; Clear suggested removes the suggested value and keeps the hand one", () =>
{
   const sc = Scene( SMALL );
   const hand = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { vane: 1.2 }, "hand" );
   const an = Analyse( sc, hand );
   const r = Row( an, "1,0" );
   assert.ok( r.suggestion !== null && Math.abs( r.suggestion.vane - 1.6 ) <= Math.max( 0.10, 3*r.vaneMeasured.error ), Show( an ) );
   assert.equal( r.vaneMeasured.current, 1.2 );
   const applied = Q.MLRApplySuggestions( hand, an );
   assert.ok( applied.kept >= 1, "kept " + applied.kept );
   const e = Q.MLRAdjustReflection( applied.adjust, "S1", "1,0" );
   assert.ok( e.vane === 1.2 && e.by.vane === "hand", JSON.stringify( e ) );
   assert.ok( Q.MLRReflVaneSentence( r.vaneMeasured, e ).indexOf( "your value (1.20) is kept" ) >= 0,
              Q.MLRReflVaneSentence( r.vaneMeasured, e ) );
   assert.equal( Q.MLRAdjustReflection( applied.adjust, "S1", "0,1" ).by.vane, "suggested" );
   const cleared = Q.MLRClearSuggestions( applied.adjust ).adjust;
   assert.equal( Q.MLRAdjustReflection( cleared, "S1", "1,0" ).vane, 1.2 );
   const e01 = Q.MLRAdjustReflection( cleared, "S1", "0,1" );
   assert.ok( e01 === null || e01.vane === 1, JSON.stringify( e01 ) );
} );

Test( "reflVaneSuggestCheck: a value replaced by one that raises its vane score by more than 1 point is dropped by the self-check, which records it; the other reflection keeps its value", () =>
{
   const sc = Scene( SMALL );
   const an = Analyse( sc, {}, { debug: { vaneValue: ( key, v ) => (key === "1,0") ? 0 : v } } );
   const r = Row( an, "1,0" );
   assert.ok( r.suggestion === null || r.suggestion.vane === undefined, Show( an ) );
   assert.equal( r.vaneMeasured.why, "check" );
   const c = r.measure.check;
   assert.ok( c !== undefined && c.vane !== undefined && c.vane.kept === false && c.kept.indexOf( "vane" ) < 0, JSON.stringify( c ) );
   assert.ok( c.vane.after.vane > c.vane.before.vane + 1, JSON.stringify( c.vane ) );
   assert.ok( Q.MLRReflVaneSentence( r.vaneMeasured, null ).indexOf( "would not leave its strips cleaner" ) >= 0 );
   Suggested( an, "0,1", 0.4, "the other" );
   assert.ok( Row( an, "0,1" ).measure.check.kept.indexOf( "vane" ) >= 0 );
} );

Test( "reflVaneSuggestText: the info box's sentence of every case, the common value's two forms (only at 0.10 and 3 errors), the table's vaneMeasured and the report's lines", () =>
{
   const vm = ( why, extra ) => Object.assign( { value: 1.6, error: 0.08, why, suggested: null, current: 1 }, extra || {} );
   const entry = ( vane, by ) => ( { vane, by: { vane: by } } );
   const S = ( m, e ) => Q.MLRReflVaneSentence( m, (e !== undefined) ? e : null );
   assert.equal( S( vm( "suggested", { suggested: 1.6 } ), entry( 1.6, "suggested" ) ),
                 "Analyse measured its vane shadows at 1.60 ± 0.08 times the pattern's and set 1.60." );
   assert.equal( S( vm( "suggested", { suggested: 1.6 } ), entry( 1.2, "hand" ) ),
                 "Analyse measured its vane shadows at 1.60 ± 0.08 times the pattern's; your value (1.20) is kept. Suggested takes 1.60." );
   assert.equal( S( vm( "within", { value: 1.04, error: 0.23 } ) ),
                 "Its vane shadows measure 1.04 ± 0.23 times the pattern's: no clear difference." );
   assert.ok( /could not be measured well here \(1\.30 ± 0\.90\): nothing is suggested\.$/.test( S( vm( "uncertain", { value: 1.3, error: 0.9 } ) ) ) );
   assert.equal( S( vm( "together", { value: 0.72, error: 0.05 } ) ),
                 "Its vane shadows measure 0.72 ± 0.05 times the pattern's, and so do the others': see Analyse's summary." );
   for ( const why of [ "strips", "check" ] )
      assert.equal( S( vm( why, { value: 0.45, error: 0.06 } ) ),
                    "Its vane shadows measure 0.45 ± 0.06 times the pattern's, but that value would not leave its strips " +
                    "cleaner: nothing is suggested. Check its amount, and Vane width under Vanes." );
   assert.equal( S( vm( "few pieces", { value: NaN } ) ), "Its vane shadows could not be measured: too little of them can be used here." );
   assert.ok( S( vm( "step", { current: 1.55 } ) ).indexOf( "close to its value now (1.55)" ) >= 0 );
   assert.ok( S( vm( "range", { value: 2.6 } ) ).indexOf( "outside what Vane shadows can set here" ) >= 0 );
   assert.equal( S( undefined ), "" );
   // the common value
   const firm = { value: 0.8, error: 0.02, differs: true, firm: true };
   assert.equal( Q.MLRReflVaneCommonSentence( firm, 1 ), "Together the reflections ask for 0.80 times the vane shadows as drawn. " +
                 "Set Vane shadows under Vanes to 0.80 (now 1.00) and Analyse again; no reflection was given a vane amount." );
   assert.equal( Q.MLRReflVaneCommonSentence( Object.assign( {}, firm, { value: 0.7, firm: false } ), 1 ),
                 "Together the reflections seem to ask for 0.70 times the vane shadows as drawn, but their strips do not show it " +
                 "clearly. Try Vane shadows under Vanes at 0.70 (now 1.00), or check the reflections' amounts, and Analyse again; " +
                 "no reflection was given a vane amount." );
   assert.ok( Q.MLRReflVaneCommonSentence( Object.assign( {}, firm, { value: 1.5 } ), 1.6 ).indexOf( "to 2.00 (now 1.60)" ) >= 0,
              "held to the slider's range" );
   assert.equal( Q.MLRReflVaneCommonSentence( Object.assign( {}, firm, { differs: false } ), 1 ), "" );
   // the rule's hold: 0.10 and 3 errors
   const Rec = ( value, own ) => ( { state: "measured", value, own, nulls: [ own ], current: 1, depth: 0.5,
                                     zone: { sse0: 1, sSS: 1, sSy: 0, cells: 10 } } );
   const Common = ( values, own ) => Q.MLRReflVaneRule( values.map( v => Rec( v, own ) ) );
   assert.equal( Common( [ 0.91, 0.92, 0.91, 0.92 ], 0.01 ).differs, false, "under 0.10" );
   assert.equal( Common( [ 0.80, 0.80, 0.80 ], 0.2 ).differs, false, "under 3 errors" );
   assert.equal( Common( [ 0.80, 0.80, 0.80 ], 0.01 ).differs, true );
   assert.ok( Number.isNaN( Common( [ 0.80, 0.80 ], 0.01 ).value ), "two judged: no common value" );
   // the table and the report
   const a = Q.MLRNewAdjust( {} );
   const analysis = { adjustKey: Q.MLRAdjustToJSON( Q.MLRAdjustWithoutFloor( a ) ), summary: [ "1 reflections: 1 suggested." ],
                      rows: [ { sourceId: "S1", key: "1,0", label: "S1 (1,0)", verdict: "suggested", stale: false,
                                scores: { left: 3, level: 1, body: 2, edge: 4, vane: 12, contrast: 0.2 }, suggestion: { vane: 1.6 },
                                marks: { vane: "vane strips" }, measure: {},
                                vaneMeasured: { value: 1.6012, error: 0.0811, why: "suggested", suggested: 1.6, current: 1 } } ] };
   const table = Q.MLRAnalysisTable( analysis, a );
   assert.equal( JSON.stringify( table.rows[0].vaneMeasured ), JSON.stringify( { value: 1.6, error: 0.08, why: "suggested", suggested: 1.6 } ) );
   const lines = Q.MLRAnalysisReportLines( table );
   assert.ok( /suggested vane shadows 1\.60; vanes measured 1\.60 ± 0\.08$/.test( lines[1] ), lines[1] );
   // a row without the measure keeps M11i's table row
   delete analysis.rows[0].vaneMeasured;
   assert.equal( Q.MLRAnalysisTable( analysis, a ).rows[0].vaneMeasured, undefined );
} );

// ----------------------------------------------------------------------------
// Slow: R38's scenes
// ----------------------------------------------------------------------------

Test( "reflVaneSuggest at R38's size (2400 px), and reflVaneSuggestTime: both suggested within the larger of 0.10 and 3 floors; the measure adds at most a third to the analysis's time", () =>
{
   const sc = Scene( FULL );
   const an = Analyse( sc );
   Suggested( an, "1,0", 1.6, "full" );
   Suggested( an, "0,1", 0.4, "full" );
   assert.deepEqual( VaneKeys( an ), [ "0,1", "1,0" ], Show( an ) );
   const Time = options =>
   {
      const t = [];
      for ( let k = 0; k < 3; ++k )
      {
         const t0 = process.hrtime.bigint();
         Analyse( sc, {}, options );
         t.push( Number( process.hrtime.bigint() - t0 )/1e9 );
      }
      return t.sort( ( p, q ) => p - q )[1];
   };
   const off = Time( { vaneAmount: false } );
   const on = Time( {} );
   assert.ok( on <= off*4/3, "with the measure " + on.toFixed( 2 ) + " s, without " + off.toFixed( 2 ) + " s" );
}, { slow: true } );

Test( "reflVaneSuggestEnds: a reflection at 0 and one at the black shadow's value are suggested within 0.05; never a value outside the range", () =>
{
   for ( const seed of [ 2, 6 ] )
   {
      const probe = Scene( { seed, size: 2400, snr: 4, nebula: false, cut: false, noise: false } );
      const black = Math.min( 2, Math.floor( 100/probe.depth )/100 );
      const an = Analyse( Scene( { seed, size: 2400, snr: 4, nebula: false, cut: false,
                                   planted: { "1,0": { vane: 0 }, "-1,1": { vane: black } } } ) );
      for ( const [ key, v ] of [ [ "1,0", 0 ], [ "-1,1", black ] ] )
      {
         const r = Row( an, key );
         assert.ok( r.suggestion !== null && Math.abs( r.suggestion.vane - v ) <= 0.05, "seed " + seed + " " + key + " at " + v + ": " + Show( an ) );
      }
      for ( const r of an.rows )
         if ( r.suggestion !== null && r.suggestion.vane !== undefined )
            assert.ok( r.suggestion.vane >= 0 && r.suggestion.vane <= black, r.key + " " + r.suggestion.vane );
   }
}, { slow: true } );

Test( "reflVaneSuggestCommon (hard for the check): every reflection at 1, four seeds each at light/noise 4, 1 and 0.5, plain and with smooth structure: no vane suggestion; every measured value within 3 floors of 1", () =>
{
   const far = [];
   let measured = 0;
   for ( const snr of [ 4, 1, 0.5 ] )
      for ( const nebula of [ false, true ] )
         for ( let seed = 1; seed <= 4; ++seed )
         {
            const an = Analyse( V.DrawnScene( Q, { seed: 100*seed + 10*snr + (nebula ? 1 : 0), size: 2400, snr, nebula, cut: false } ) );
            assert.deepEqual( VaneKeys( an ), [], "snr " + snr + (nebula ? " structure" : " plain") + " seed " + seed + ": " + Show( an ) );
            for ( const r of an.rows )
               if ( r.vaneMeasured !== undefined && r.vaneMeasured.why !== "few pieces" )
               {
                  ++measured;
                  if ( !(Math.abs( r.vaneMeasured.value - 1 ) <= 3*r.vaneMeasured.error) )
                     far.push( [ snr, nebula, seed, r.key, r.vaneMeasured ] );
               }
         }
   assert.ok( measured >= 150, measured + " measured" );
   assert.deepEqual( far, [] );
}, { slow: true } );

Test( "reflVaneSuggestFaint: light/noise 0.25 with (1,0) at 1.6: no suggestion; its measure holds a floor above 1/3 or the strips' reason", () =>
{
   const an = Analyse( Scene( { seed: 9, size: 2400, snr: 0.25, nebula: false, cut: false, planted: { "1,0": { vane: 1.6 } } } ) );
   assert.deepEqual( VaneKeys( an ), [], Show( an ) );
   const vm = Row( an, "1,0" ).vaneMeasured;
   assert.ok( vm !== undefined && (vm.error > 1/3 || [ "strips", "check", "within", "uncertain" ].indexOf( vm.why ) >= 0), JSON.stringify( vm ) );
}, { slow: true } );

Test( "reflVaneSuggestCut: the star off the middle leaves a reflection too few pieces, and so does a left-out area over one: could not be measured; the others as usual", () =>
{
   // the star 430 px from the frame's edge: (-1,0) keeps no piece of its shadows
   const cut = Analyse( Scene( { seed: 3, size: 2400, snr: 4, nebula: false, star: { x: 430, y: 1200 } } ) );
   const few = cut.rows.filter( r => r.vaneMeasured !== undefined && r.vaneMeasured.why === "few pieces" );
   assert.ok( few.length >= 1, Show( cut ) );
   assert.ok( Q.MLRReflVaneSentence( few[0].vaneMeasured, null ).indexOf( "could not be measured" ) >= 0 );
   assert.deepEqual( VaneKeys( cut ), [], Show( cut ) );
   // a left-out area (zeros) over most of (1,0)
   const plain = { seed: 4, size: 2400, snr: 4, nebula: false, cut: false };
   const sc = Scene( plain );
   const items = Q.MLRReflItems( Q.MLRRemovalPlan( sc.result.lattices, 2400, 2400, 1, { adjust: Q.MLRNewAdjust( {} ) } ), sc.result,
                                 Q.MLRNewAdjust( {} ), 0 );
   const c = items.find( r => r.key === "1,0" ).centres[0];
   const an = Analyse( Scene( Object.assign( {}, plain, { holes: [ { x: c.x - 60, y: c.y, r: 330 } ] } ) ) );
   const r = Row( an, "1,0" );
   assert.ok( r.vaneMeasured === undefined || r.vaneMeasured.why === "few pieces", JSON.stringify( r.vaneMeasured ) + " " + r.verdict );
   assert.ok( an.rows.filter( q => q.vaneMeasured !== undefined && q.vaneMeasured.why === "within" ).length >= 6, Show( an ) );
}, { slow: true } );

Test( "reflVaneSuggestOrder (hard): (1,0) 1.3 times as bright at the common depth: the amount is suggested and no vane value, its measure reads 1 within 3 floors; with its shadows at 1.6 as well, both are suggested", () =>
{
   const base = { seed: 12, size: 2400, snr: 4, nebula: false, cut: false };
   const first = Analyse( Scene( Object.assign( {}, base, { planted: { "1,0": { amount: 1.3 } } } ) ) );
   const r = Row( first, "1,0" );
   assert.ok( r.suggestion !== null && Math.abs( r.suggestion.amount - 1.3 ) <= 0.10, Show( first ) );
   assert.deepEqual( VaneKeys( first ), [], Show( first ) );
   assert.ok( Math.abs( r.vaneMeasured.value - 1 ) <= 3*r.vaneMeasured.error, JSON.stringify( r.vaneMeasured ) );
   const second = Analyse( Scene( Object.assign( {}, base, { planted: { "1,0": { amount: 1.3, vane: 1.6 } } } ) ) );
   const s = Row( second, "1,0" );
   assert.ok( s.suggestion !== null && Math.abs( s.suggestion.amount - 1.3 ) <= 0.10, Show( second ) );
   Suggested( second, "1,0", 1.6, "second" );
   assert.deepEqual( VaneKeys( second ), [ "1,0" ], Show( second ) );
}, { slow: true } );

Test( "reflVaneSuggestBrightness: (1,0) 1.3 times as bright with its amount set by hand (0.99, kept): no vane value; where its value departs, the strips refuse it and the sentence points to the amount", () =>
{
   const sc = Scene( { seed: 12, size: 2400, snr: 4, nebula: false, cut: false, planted: { "1,0": { amount: 1.3 } } } );
   const hand = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { amount: 0.99 }, "hand" );
   const an = Analyse( sc, hand );
   assert.deepEqual( VaneKeys( an ), [], Show( an ) );
   const applied = Q.MLRApplySuggestions( hand, an ).adjust;
   assert.equal( Q.MLRAdjustReflection( applied, "S1", "1,0" ).amount, 0.99, "the amount kept as set" );
   const vm = Row( an, "1,0" ).vaneMeasured;
   if ( vm.judged && Math.abs( vm.value - 1 ) >= 3*vm.error && Math.abs( vm.value - 1 ) >= 0.10 )
   {
      assert.ok( vm.why === "strips" || vm.why === "check", JSON.stringify( vm ) );
      assert.ok( Q.MLRReflVaneSentence( vm, null ).indexOf( "Check its amount" ) >= 0 );
   }
}, { slow: true } );

Test( "reflVaneSuggestAgain: with the suggestions set, a second Analyse suggests no further vane value, and no set reflection's vane, body or edge score is more than 1 point higher", () =>
{
   const sc = Scene( FULL );
   const an = Analyse( sc );
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   const again = Analyse( sc, applied );
   assert.deepEqual( VaneKeys( again ), [], Show( again ) );
   for ( const key of VaneKeys( an ) )
   {
      const b = Row( an, key ).scores;
      const c = Row( again, key ).scores;
      for ( const z of [ "vane", "body", "edge" ] )
         if ( b[z] === b[z] && c[z] === c[z] )
            assert.ok( c[z] <= b[z] + 1, key + " " + z + ": " + b[z] + " -> " + c[z] );
      const m0 = Row( an, key ).vaneMeasured.value;
      const m1 = Row( again, key ).vaneMeasured.value;
      assert.ok( Math.abs( m1 - m0 ) <= 0.02, key + " measured " + m0 + " then " + m1 );
   }
}, { slow: true } );

Test( "reflVaneSuggestTogether (hard): every reflection's shadows at 0.7: no vane value; the firm sentence at light/noise 4, the hedged one at 1; with Vane shadows at 0.7 nothing; no shadows in the frame: no value, a common value within 0.2 of 0", () =>
{
   const all = {};
   for ( const key of V.KEYS )
      all[key] = { vane: 0.7 };
   const Common = an => an.summary.find( line => line.indexOf( "Together the reflections" ) === 0 );
   const sc = Scene( { seed: 21, size: 2400, snr: 4, nebula: false, cut: false, planted: all } );
   const an = Analyse( sc );
   assert.deepEqual( VaneKeys( an ), [], Show( an ) );
   const firm = Common( an );
   assert.ok( firm !== undefined && firm.indexOf( "Together the reflections ask for 0.7" ) === 0 && firm.indexOf( "(now 1.00)" ) > 0, String( firm ) );
   assert.ok( an.vane.lattices[0].differs && Math.abs( an.vane.lattices[0].common - 0.7 ) <= Math.max( 0.03, 3*an.vane.lattices[0].error ),
              JSON.stringify( an.vane ) );
   assert.ok( an.rows.every( r => r.vaneMeasured === undefined || r.vaneMeasured.why !== "within" ), Show( an ) );
   const faint = Analyse( Scene( { seed: 22, size: 2400, snr: 1, nebula: false, cut: false, planted: all } ) );
   assert.deepEqual( VaneKeys( faint ), [], Show( faint ) );
   assert.ok( Common( faint ) !== undefined, faint.summary.join( " | " ) );
   const moved = Analyse( sc, { vaneStrength: 0.7 } );
   assert.deepEqual( VaneKeys( moved ), [], Show( moved ) );
   assert.equal( Common( moved ), undefined, moved.summary.join( " | " ) );
   const absent = Analyse( Scene( { seed: 23, size: 2400, snr: 4, nebula: false, cut: false, mode: "absent" } ) );
   assert.deepEqual( VaneKeys( absent ), [], Show( absent ) );
   assert.ok( Common( absent ) !== undefined && Math.abs( absent.vane.lattices[0].common ) <= 0.2, JSON.stringify( absent.vane ) );
   // record which form the light/noise 1 scene took (design 9.1: the hedged one)
   console.log( "      light/noise 1: " + Common( faint ).slice( 0, 50 ) + "...; strips " + faint.vane.lattices[0].strips.toFixed( 3 ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Slow: the suite's scene, tiltedCoreless
// ----------------------------------------------------------------------------

let s_P = null;
let s_S = null;

function Cores()
{
   if ( s_P === null )
   {
      s_P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
      s_S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   }
   return { P: s_P, S: s_S };
}

Test( "reflVaneSuggestPipeline (hard): tiltedCoreless at scale 6 through the pipeline with (1,0)'s shadows at 1.6: (1,0) suggested within 0.15 of 1.6 and no other; without: none", () =>
{
   const { P, S } = Cores();
   const Run = vaneDepth =>
   {
      const scene = S.MLRStandardScene( "tiltedCoreless", Object.assign( { keepLayers: false, scale: 6, seed: 1 },
                                                                         (vaneDepth !== null) ? { vaneDepth } : {} ) );
      const f = scene.scale;
      const options = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: 7.94, obstruction: 0.45, sImgUm: 3.76*f,
                        vanes: { anglesDeg: [ 40.8, 130.65 ] }, fitOptions: { obstructionFromProfile: false } };
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      P.MLRPipelineKeepBase( result );
      return Q.MLRAnalyseReflections( result.located.maps, result, Q.MLRNewAdjust( {} ), { ref: P.MLRPipelineReferenceChannel( result.sources ) } );
   };
   const deep = Run( { "1,0": 1.6 } );
   const r = deep.rows.find( q => q.key === "1,0" );
   assert.ok( r.suggestion !== null && Math.abs( r.suggestion.vane - 1.6 ) <= 0.15, Show( deep ) );
   assert.deepEqual( VaneKeys( deep ), [ "1,0" ], Show( deep ) );
   const plain = Run( null );
   assert.deepEqual( VaneKeys( plain ), [], Show( plain ) );
}, { slow: true } );

Test( "reflVaneSuggestUnplaced: tiltedCoreless at scale 8 with its true lattice and no vane lines, 12 seeds, with (1,0)'s shadows at 1.6 and without: no vane suggestion", () =>
{
   const { P, S } = Cores();
   const got = [];
   for ( let seed = 1; seed <= 12; ++seed )
      for ( const vaneDepth of [ { "1,0": 1.6 }, null ] )
      {
         const scene = S.MLRStandardScene( "tiltedCoreless", Object.assign( { keepLayers: false, scale: 8, seed },
                                                                            (vaneDepth !== null) ? { vaneDepth } : {} ) );
         const c = scene.truth.components.find( q => q.part === "lattice" );
         const star = scene.truth.star;
         const L = { id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
                     band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
                     patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y }, star: { x: star.x, y: star.y, rCore: star.rCore },
                     accepted: true, enabled: true, sourceId: "S1",
                     perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ] };
         const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 );
         const source = { id: "S1", x: star.x, y: star.y, rCore: star.rCore, lattices: [ L ], ghosts: [], halo: null };
         const an = Q.MLRAnalyseReflections( maps, { sources: [ source ], lattices: [ L ], located: { skyModels: P.MLRLocateSkyModels( maps ) } },
                                             Q.MLRNewAdjust( {} ), { ref: 0 } );
         for ( const key of VaneKeys( an ) )
            got.push( [ seed, vaneDepth, key, Row( an, key ).vaneMeasured ] );
      }
   assert.deepEqual( got, [] );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRReflVaneSuggest.test.js - Released 2026-12-03
