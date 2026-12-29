// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflections.test.js - Released 2026-11-30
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
 * Per-reflection adjustments (milestone M10c, design 7.20, D36 to D40),
 * step 1: the data model in MLRAdjust and the rendering of the four
 * controls (amount, slope, smooth shape, position nudge).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRemoval.js" ) ).context;

const W = 900;
const H = 700;
const TILE = P.MLRNewTile( 0, 0, W, H, 4 );

/*
 * A small accepted lattice of source S1: first orders about 810 px from the
 * pattern centre, discs of 300 px, hole 0.3, no gradient.
 */
function Lattice( extra )
{
   return Object.assign( { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.3, phi: 0.1, maxOrder: 1, gradient: 0, edgeWidth: 4,
                           star: { x: 1800, y: 1400, rCore: 0 }, patternCentre: { x: 1800, y: 1400 }, accepted: true,
                           sourceId: "S1", perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 1, 0.5 ] ), accepted: true } ] },
                         extra || {} );
}

function Layer( adjust, options )
{
   const plan = P.MLRRemovalPlan( [ Lattice() ], 3600, 2800, 1, { adjust: (adjust !== null) ? P.MLRNewAdjust( adjust ) : null } );
   return P.MLRRenderLatticeLayer( plan, TILE, options || {} )[0];
}

function Sum( a )
{
   let s = 0;
   for ( let q = 0; q < a.length; ++q )
      s += a[q];
   return s;
}

// ----------------------------------------------------------------------------
// Data model
// ----------------------------------------------------------------------------

Test( "reflections: sparse (defaults, angles without a strength, empty entries and sources dropped), sorted, a JSON round trip", () =>
{
   const a = P.MLRNewAdjust( { reflections: {
      S2: { "1,0": { amount: 1 } },
      S1: { "0,1": { amount: 0.8, slopeAngle: 40, by: { amount: "suggested", slope: "hand" } },
            "-1,0": { slope: 0.2, slopeAngle: 90, nudge: [ 1.5, -0.5 ] },
            "2:1,0": { bowl: -0.1, saddle: 0.08, saddleAngle: 30, by: { shape: "hand" } },
            G338: { amount: 0.85, nudge: [ 0, 0 ] } } } } );
   assert.deepEqual( Object.keys( a.reflections ), [ "S1" ], "S2 had only defaults" );
   assert.deepEqual( Object.keys( a.reflections.S1 ), [ "-1,0", "0,1", "2:1,0", "G338" ] );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1["0,1"] ) ), { amount: 0.8, by: { amount: "suggested" } },
                     "the angle went with its zero slope, and so did its by" );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1.G338 ) ), { amount: 0.85 }, "a zero nudge is not stored" );
   const text = P.MLRAdjustToJSON( a );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.ok( !/reflections/.test( P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ) ), "not in the JSON when empty" );
   assert.ok( !P.MLRAdjustIsDefault( a ) && P.MLRAdjustIsDefault( P.MLRNewAdjust( {} ) ) );
   const e = P.MLRAdjustReflection( a, "S1", "-1,0" );
   assert.equal( e.amount, 1 );
   assert.equal( e.slope, 0.2 );
   assert.deepEqual( Array.from( e.nudge ), [ 1.5, -0.5 ] );
   assert.equal( P.MLRAdjustReflection( a, "S1", "G340" ).amount, 0.85, "a ghost matches within 2 %" );
   assert.equal( P.MLRAdjustReflection( a, "S1", "1,1" ), null );
} );

Test( "reflections: validation errors (keys, fields, ranges, angles, nudges, by, a ghost's shape)", () =>
{
   const bad = [
      { S1: { "0,0": { amount: 2 } } }, { S1: { "1.5,0": { amount: 2 } } }, { S1: { "3:1,0": { amount: 2 } } },
      { S1: { "1,0": { amount: 3.5 } } }, { S1: { "1,0": { amount: -0.1 } } }, { S1: { "1,0": { slope: 0.2, slopeAngle: 360 } } },
      { S1: { "1,0": { saddle: 0.1, saddleAngle: 180 } } }, { S1: { "1,0": { bowl: 0.6 } } }, { S1: { "1,0": { colour: 1 } } },
      { S1: { "1,0": { nudge: [ 1 ] } } }, { S1: { "1,0": { nudge: [ 101, 0 ] } } }, { S1: { "1,0": { amount: 2, by: { amount: "auto" } } } },
      { S1: { "1,0": { amount: 2, by: { size: "hand" } } } }, { S1: { G338: { bowl: 0.1 } } },
      { S1: { "1,0": { slope: -1.1, slopeAngle: 30 } } } ];
   for ( const r of bad )
      assert.throws( () => P.MLRNewAdjust( { reflections: r } ), /MLRNewAdjust/, JSON.stringify( r ) );
   // the owner (2026-12-01): a slope below 0 removes more on the other side
   const neg = P.MLRNewAdjust( { reflections: { S1: { "1,0": { slope: -0.3, slopeAngle: 30 } } } } );
   assert.equal( P.MLRAdjustReflection( neg, "S1", "1,0" ).slope, -0.3 );
   const tn = P.MLRAdjustReflectionTerms( P.MLRAdjustReflection( neg, "S1", "1,0" ) );
   const tp = P.MLRAdjustReflectionTerms( P.MLRAdjustReflection(
                 P.MLRNewAdjust( { reflections: { S1: { "1,0": { slope: 0.3, slopeAngle: 210 } } } } ), "S1", "1,0" ) );
   assert.ok( Math.abs( tn.sx - tp.sx ) < 1e-12 && Math.abs( tn.sy - tp.sy ) < 1e-12, "slope -0.3 at 30 = 0.3 at 210" );
} );

Test( "MLRAdjustSetReflection: sets fields with their group's by; a default clears; keys of lattices and ghosts", () =>
{
   let a = P.MLRNewAdjust( {} );
   a = P.MLRAdjustSetReflection( a, "S1", "1,0", { amount: 1.2, slope: 0.1, slopeAngle: 30 }, "suggested" );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1["1,0"].by ) ), { amount: "suggested", slope: "suggested" } );
   a = P.MLRAdjustSetReflection( a, "S1", "1,0", { amount: 1 }, "hand" );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1["1,0"] ) ), { slope: 0.1, slopeAngle: 30, by: { slope: "suggested" } } );
   assert.equal( P.MLRAdjustReflectionKey( { surface: 2 }, 1, -1 ), "2:1,-1" );
   assert.equal( P.MLRAdjustReflectionKey( { surface: 1 }, 0, 1 ), "0,1" );
   assert.equal( P.MLRAdjustGhostKey( { R0: 338.4 } ), "G338" );
} );

// ----------------------------------------------------------------------------
// The four controls
// ----------------------------------------------------------------------------

Test( "the terms as defined: slope 1 +/- q at the limbs, bowl 1 -/+ c at the hole and outer edges, saddle 1 +/- a along and across", () =>
{
   const eps = 0.3;
   const Own = e => Object.assign( P.MLRAdjustReflectionTerms( Object.assign( { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0,
                                                                                saddleAngle: 0, nudge: [ 0, 0 ] }, e ) ),
                                   { epsilon: eps } );
   const F = ( own, u, v ) => P.MLROwnFactor( own, u, v, 1 );
   const slope = Own( { slope: 0.2, slopeAngle: 90 } );
   Near( F( slope, 0, 1 ), 1.2, 1e-12, "limb towards the angle (+y)" );
   Near( F( slope, 0, -1 ), 0.8, 1e-12, "opposite limb" );
   Near( F( slope, 1, 0 ), 1, 1e-12, "across" );
   Near( F( slope, 0, 1.4 ), 1.2, 1e-12, "past the rim: held at the limb's value" );
   const bowl = Own( { bowl: 0.15 } );
   Near( F( bowl, eps, 0 ), 0.85, 1e-12, "hole edge" );
   Near( F( bowl, 0, -1 ), 1.15, 1e-12, "outer edge" );
   const saddle = Own( { saddle: 0.1, saddleAngle: 30 } );
   const a = 30*Math.PI/180;
   Near( F( saddle, Math.cos( a ), Math.sin( a ) ), 1.1, 1e-12, "along" );
   Near( F( saddle, -Math.sin( a ), Math.cos( a ) ), 0.9, 1e-12, "across" );
} );

Test( "slope and shape move light inside a disc without changing its total (1 %); the limb levels follow the slope (2 %)", () =>
{
   const base = Layer( null );
   const total0 = Sum( base );
   for ( const e of [ { slope: 0.3, slopeAngle: 0 }, { bowl: 0.2 }, { saddle: 0.15, saddleAngle: 45 } ] )
   {
      const t = Sum( Layer( { reflections: { S1: { "1,0": e } } } ) );
      assert.ok( Math.abs( t/total0 - 1 ) < 0.01, JSON.stringify( e ) + ": total " + (t/total0).toFixed( 4 ) );
   }
   // limb levels of the (1,0) disc with slope 0.3 towards +x (its centre about 810 px from the pattern centre along phi)
   const sloped = Layer( { reflections: { S1: { "1,0": { slope: 0.3, slopeAngle: 0 } } } } );
   const cx = 1800 + 5000*Math.tan( Math.asin( 0.16 ) )*Math.cos( 0.1 );
   const cy = 1400 + 5000*Math.tan( Math.asin( 0.16 ) )*Math.sin( 0.1 );
   for ( const [ dx, want ] of [ [ 240, 1 + 0.3*0.8 ], [ -240, 1 - 0.3*0.8 ] ] )
   {
      const q = Math.round( cy/4 )*W + Math.round( (cx + dx)/4 );
      assert.ok( Math.abs( sloped[q]/base[q] - want ) < 0.02, "limb at " + dx + ": " + (sloped[q]/base[q]).toFixed( 3 ) +
                 " against " + want.toFixed( 3 ) );
   }
} );

Test( "amount 0 leaves the disc's own pixels untouched; amount 2 doubles it; a nudge of one order equals that order moved", () =>
{
   const base = Layer( null );
   const without = Layer( { reflections: { S1: { "1,0": { amount: 0 } } } } );
   const doubled = Layer( { reflections: { S1: { "1,0": { amount: 2 } } } } );
   const alone = P.MLRRenderOrder( TILE, P.MLRRemovalPlan( [ Lattice() ], 3600, 2800, 1, {} ).items[0].star,
                                   P.MLRLatticeGeometry( Lattice() ), 1, 0, { edgeWidth: 4 } );
   let only = 0;
   for ( let q = 0; q < base.length; ++q )
   {
      if ( alone[q] > 0 && base[q] === alone[q] )
      {
         ++only;
         assert.equal( without[q], 0, "a pixel only the (1,0) disc covers" );
      }
      Near( doubled[q] - base[q], alone[q], 1e-5, "amount 2 adds the disc once more" );
   }
   assert.ok( only > 1000, only + " pixels" );
   // the whole pattern nudged by its source ("all": the star and the pattern
   // centre together) equals every order nudged by itself
   const d = [ 3.5, -2.25 ];
   const viaSource = Layer( { nudges: { S1: { all: d } } } );
   const each = {};
   for ( const key of [ "1,0", "0,1", "-1,0", "0,-1", "1,1", "-1,1", "1,-1", "-1,-1" ] )
      each[key] = { nudge: d };
   const viaOrders = Layer( { reflections: { S1: each } } );
   let worst = 0;
   for ( let q = 0; q < base.length; ++q )
      worst = Math.max( worst, Math.abs( viaSource[q] - viaOrders[q] ) );
   assert.ok( worst < 1e-4, "worst " + worst );
} );

Test( "geometry mode ignores the amount and the terms and honours the nudge; the outline moves with the nudge", () =>
{
   const g0 = Layer( null, { geometryMode: true } );
   const g1 = Layer( { reflections: { S1: { "1,0": { amount: 0, slope: 0.5 } } } }, { geometryMode: true } );
   assert.ok( g0.every( ( v, q ) => v === g1[q] ), "amount and slope do not reach the footprint" );
   const g2 = Layer( { reflections: { S1: { "1,0": { nudge: [ 20, 0 ] } } } }, { geometryMode: true } );
   assert.ok( g2.some( ( v, q ) => v !== g0[q] ), "the nudge moves it" );
   const plan0 = P.MLRRemovalPlan( [ Lattice() ], 3600, 2800, 1, { adjust: P.MLRNewAdjust( {} ) } );
   const plan1 = P.MLRRemovalPlan( [ Lattice() ], 3600, 2800, 1,
                                   { adjust: P.MLRNewAdjust( { reflections: { S1: { "1,0": { nudge: [ 20, 0 ] } } } } ) } );
   const c0 = P.MLROutlineMap( plan0, TILE ).centres.find( c => c.m === 1 && c.n === 0 );
   const c1 = P.MLROutlineMap( plan1, TILE ).centres.find( c => c.m === 1 && c.n === 0 );
   Near( c1.x - c0.x, 20, 1, "the outline centre moved 20 px" );
} );

Test( "a ghost takes the amount, the slope and its own nudge", () =>
{
   const ghost = { id: "S1G1", sourceId: "S1", R0: 200, centre: { x: 1800, y: 1400 }, epsilon: 0.5, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 200, edgeWidth: 4, amplitude: 2, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const source = { id: "S1", x: 1800, y: 1400, rCore: 0, ghosts: [ ghost ], halo: null };
   const Ghost = adjust =>
   {
      const plan = P.MLRRemovalPlan( [], 3600, 2800, 1, { sources: [ source ], adjust: (adjust !== null) ? P.MLRNewAdjust( adjust ) : null } );
      return P.MLRRenderGhostLayer( plan, TILE )[0];
   };
   const g0 = Ghost( null );
   const half = Ghost( { reflections: { S1: { G200: { amount: 0.5 } } } } );
   assert.ok( g0.every( ( v, q ) => Math.abs( half[q] - 0.5*v ) < 1e-6 ), "amount 0.5" );
   const sloped = Ghost( { reflections: { S1: { G200: { slope: 0.25, slopeAngle: 0 } } } } );
   Near( Sum( sloped )/Sum( g0 ), 1, 0.01, "slope keeps the total" );
   const moved = Ghost( { reflections: { S1: { G200: { nudge: [ 8, 0 ] } } } } );
   const q0 = Math.round( 1400/4 )*W + Math.round( (1800 - 196)/4 );
   assert.ok( moved[q0] < g0[q0], "the left rim moved right" );
} );

Test( "the held refit's basis carries the reflections: an order at amount 0 leaves its class image, at 2 it counts twice", () =>
{
   const L = Lattice();
   const plan = P.MLRRemovalPlan( [ L ], 3600, 2800, 1, {} );
   const star = plan.items[0].star;
   const geometry = P.MLRLatticeGeometry( L );
   const Basis = reflections => P.MLRRenderLatticeBasisSparse( TILE, star, geometry, { edgeWidth: 4, reflections } );
   const Terms = e => P.MLRAdjustReflectionTerms( Object.assign( { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0, saddleAngle: 0,
                                                                   nudge: [ 0, 0 ] }, e ) );
   const SumOf = b => b.images.map( im => im.value.reduce( ( s, v ) => s + v, 0 ) );
   const plain = SumOf( Basis( null ) );
   const zero = SumOf( Basis( { "1,0": Terms( { amount: 0 } ) } ) );
   const two = SumOf( Basis( { "1,0": Terms( { amount: 2 } ) } ) );
   const disc = plain[0]/4;
   Near( zero[0], plain[0] - disc, 1e-3*plain[0], "class (1,0) without the (1,0) disc" );
   Near( two[0], plain[0] + disc, 1e-3*plain[0], "class (1,0) with it twice" );
   Near( zero[1], plain[1], 1e-9*plain[1], "the other class unchanged" );
} );

Test( "kept or dropped when the fit changes: kept in place, re-keyed when renumbered, dropped when moved or K changed", () =>
{
   const I = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const Result = ( id, dx, kScale ) => ( { sources: [ { id, x: 1800 + dx, y: 1400, ghosts: [ { R0: 338 } ],
      lattices: [ Lattice( { K: 5000*kScale, patternCentre: { x: 1800 + dx, y: 1400 }, accepted: true, maxOrder: 1 } ) ] } ] } );
   const adjust = I.MLRNewAdjust( { reflections: { S1: { "1,0": { amount: 1.2 }, "5,0": { amount: 0.5 }, G338: { amount: 0.9 },
                                                         G500: { amount: 0.8 } } } } );
   const saved = I.MLRSourceFingerprints( Result( "S1", 0, 1 ), adjust );
   let k = I.MLRAdjustKeepReflections( adjust, saved, Result( "S1", 1, 1 ), 2 );
   assert.deepEqual( Object.keys( k.adjust.reflections.S1 ), [ "1,0", "5,0", "G338", "G500" ], "kept" );
   assert.ok( k.notes.some( n => /5,0/.test( n ) && /G500/.test( n ) && !/G338/.test( n ) ), JSON.stringify( k.notes ) );
   k = I.MLRAdjustKeepReflections( adjust, saved, Result( "S2", 0, 1 ), 2 );
   assert.ok( k.adjust.reflections.S2 !== undefined && k.adjust.reflections.S1 === undefined, "re-keyed" );
   k = I.MLRAdjustKeepReflections( adjust, saved, Result( "S1", 30, 1 ), 2 );
   assert.equal( Object.keys( k.adjust.reflections ).length, 0, "moved: dropped" );
   assert.ok( k.notes.some( n => /dropped: the pattern moved/.test( n ) ) );
   k = I.MLRAdjustKeepReflections( adjust, saved, Result( "S1", 0, 1.02 ), 2 );
   assert.equal( Object.keys( k.adjust.reflections ).length, 0, "K 2 % off: dropped" );
   k = I.MLRAdjustKeepReflections( adjust, null, Result( "S1", 0, 1 ), 2 );
   assert.ok( k.adjust.reflections.S1 !== undefined && k.notes.some( n => /could not be checked/.test( n ) ), "nothing saved: kept, said" );
} );

Test( "the report lines: one per reflection with how each value was set, a count, the shape warning", () =>
{
   const a = P.MLRNewAdjust( { reflections: { S1: {
      "-1,1": { amount: 0.9, slope: 0.15, slopeAngle: 215, nudge: [ 1.5, -0.75 ], by: { nudge: "suggested" } },
      "1,0": { bowl: -0.1, by: { shape: "hand" } }, G338: { amount: 0.85, by: { amount: "suggested" } } } } } );
   const lines = P.MLRAdjustReflectionLines( a );
   assert.ok( lines.some( l => l === "S1 (-1,1): amount 0.90 (by hand), slope 0.15 at 215 deg (by hand), moved (+1.50, -0.75) px (suggested)" ),
              lines.join( " | " ) );
   assert.ok( lines.some( l => /^S1 \(0,0\) 338 px: amount 0.85 \(suggested\)$/.test( l ) ) );
   assert.ok( lines.some( l => l === "3 reflections adjusted: 2 values from suggestions, 3 by hand" ), lines.join( " | " ) );
   assert.ok( lines.some( l => /smooth shape on 1 reflection/.test( l ) ) );
   assert.deepEqual( Array.from( P.MLRAdjustReflectionLines( P.MLRNewAdjust( {} ) ) ), [] );
} );

// ----------------------------------------------------------------------------
// Suggestions: applying, clearing, staleness (the analysis itself follows R18)
// ----------------------------------------------------------------------------

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;

function Analysis( adjust, rows )
{
   return { adjustKey: Q.MLRAdjustToJSON( adjust ), rows: rows.map( r => Object.assign( { stale: false, kind: "disc" }, r ) ), summary: [] };
}

Test( "Apply suggestions sets suggested groups and keeps hand values; Clear suggestions removes only suggested ones", () =>
{
   let a = Q.MLRNewAdjust( { reflections: { S1: { "0,1": { slope: 0.2, slopeAngle: 10 } } } } );   // no by: hand
   const an = Analysis( a, [
      { sourceId: "S1", key: "1,0", suggestion: { amount: 1.12 } },
      { sourceId: "S1", key: "0,1", suggestion: { amount: 0.9, slope: 0.1, slopeAngle: 30 } },
      { sourceId: "S1", key: "-1,0", suggestion: { nudge: [ 1, -0.5 ] }, stale: true },
      { sourceId: "S1", key: "G338", kind: "ghost", suggestion: null } ] );
   const r = Q.MLRApplySuggestions( a, an );
   assert.equal( r.set, 2, "amount of (1,0) and of (0,1)" );
   assert.equal( r.kept, 1, "the hand slope of (0,1)" );
   assert.equal( r.reflections, 2 );
   const e = Q.MLRAdjustReflection( r.adjust, "S1", "0,1" );
   assert.ok( e.amount === 0.9 && e.by.amount === "suggested" && e.slope === 0.2 && e.slopeAngle === 10, "hand slope kept" );
   assert.equal( Q.MLRAdjustReflection( r.adjust, "S1", "-1,0" ), null, "a stale row is not applied" );
   const c = Q.MLRClearSuggestions( r.adjust );
   assert.equal( c.cleared, 2 );
   assert.equal( Q.MLRAdjustReflection( c.adjust, "S1", "1,0" ), null, "a suggested-only entry is gone" );
   const e2 = Q.MLRAdjustReflection( c.adjust, "S1", "0,1" );
   assert.ok( e2.amount === 1 && e2.slope === 0.2, "the hand slope stays" );
} );

Test( "staleness: a global control marks every row; one reflection's change marks its own row; current only for its adjust", () =>
{
   const a = Q.MLRNewAdjust( {} );
   const rows = [ { sourceId: "S1", key: "1,0", suggestion: null }, { sourceId: "S1", key: "0,1", suggestion: null } ];
   let an = Analysis( a, rows );
   assert.ok( Q.MLRAnalysisCurrent( an, a ) );
   const b = Q.MLRAdjustSetReflection( a, "S1", "1,0", { amount: 1.1 }, "hand" );
   assert.ok( !Q.MLRAnalysisCurrent( an, b ) );
   assert.equal( Q.MLRAnalysisMarkStale( an, a, b ), 1 );
   assert.ok( an.rows[0].stale && !an.rows[1].stale );
   an = Analysis( a, rows.map( r => Object.assign( {}, r ) ) );
   assert.equal( Q.MLRAnalysisMarkStale( an, a, Q.MLRNewAdjust( { latticeAmount: 0.8 } ) ), 2, "a global control" );
} );

Test( "MLR:Reflections: the table only for a current analysis, numbers rounded, JSON-safe; the report lines", () =>
{
   const a = Q.MLRNewAdjust( {} );
   const scores = { left: 12.34, level: -5.67, body: 9.87, edge: 15.55, vane: 3.21, contrast: Infinity };
   const an = Analysis( a, [
      { sourceId: "S1", key: "1,0", label: "S1 (1,0)", verdict: "suggested", scores, suggestion: { amount: 1.18, nudge: [ -3.06, 0.52 ] },
        marks: { amount: "own edges" } },
      { sourceId: "S1", key: "0,2", label: "S1 (0,2)", verdict: "clipped", scores: { contrast: Infinity }, suggestion: null } ] );
   an.summary = [ "2 reflections: 1 suggested, 1 clipped." ];
   const t = Q.MLRAnalysisTable( an, a );
   assert.ok( t !== null && t.rows.length === 2 );
   const r = t.rows[0];
   assert.ok( r.source === "S1" && r.key === "1,0" && r.left === 12.3 && r.level === -5.7 && r.edge === 15.6 && r.contrast === null,
              JSON.stringify( r ) );
   assert.equal( JSON.stringify( r.suggestion ), JSON.stringify( { amount: 1.18, nudge: [ -3.06, 0.52 ] } ) );
   assert.equal( JSON.stringify( JSON.parse( JSON.stringify( t ) ) ), JSON.stringify( t ), "JSON round trip" );
   r.suggestion.amount = 2;
   assert.equal( an.rows[0].suggestion.amount, 1.18, "the table is a copy" );
   assert.equal( Q.MLRAnalysisTable( an, Q.MLRNewAdjust( { latticeAmount: 0.8 } ) ), null, "another adjust: no table" );
   assert.equal( Q.MLRAnalysisTable( null, a ), null );
   const lines = Q.MLRAnalysisReportLines( Q.MLRAnalysisTable( an, a ) );
   assert.equal( lines.length, 3 );
   assert.ok( /2 reflections/.test( lines[0] ), lines[0] );
   assert.ok( /S1 \(1,0\): suggested, left 12 %, level -6 %, contrast -; suggested amount 1\.18, moved \(-3\.1, 0\.5\) px/.test( lines[1] ), lines[1] );
   assert.equal( lines[2], "  S1 (0,2): clipped" );
   assert.equal( Q.MLRAnalysisReportLines( null ).length, 0 );
} );

// ----------------------------------------------------------------------------
// The analysis (R18; the owner's ruling: positions, and brightness only
// where a disc departs from its class)
// ----------------------------------------------------------------------------

/*
 * A frame drawn with planted per-reflection values (the truth), noise and a
 * sky level; the fit result the analysis reads (no planted values in it).
 */
function PlantedScene( planted, seed, blob )
{
   const FW = 3600;
   const FH = 2800;
   const L = Lattice( { perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 0.004, 0.003 ] ), accepted: true } ] } );
   const plan = Q.MLRRemovalPlan( [ L ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: planted } } ) } );
   const layer = Q.MLRRenderLatticeLayer( plan, Q.MLRNewTile( 0, 0, FW, FH, 1 ) )[0];
   let s = seed;
   const U = () => { s = (s*1103515245 + 12345) % 2147483648; return (s + 0.5)/2147483648; };
   const img = new Float32Array( FW*FH );
   for ( let q = 0; q < img.length; ++q )
      img[q] = 0.01 + layer[q] + 0.002*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   // a smooth sky feature (R15 section 4): a Gaussian of sigma 300 px at half
   // a disc's brightness under or beside a disc
   if ( blob !== undefined )
      for ( let j = 0; j < FH; ++j )
         for ( let i = 0; i < FW; ++i )
         {
            const d2 = (i - blob.x)*(i - blob.x) + (j - blob.y)*(j - blob.y);
            img[j*FW + i] += blob.peak*Math.exp( -d2/(2*300*300) );
         }
   const maps = Q.MLRBuildMaps( [ img ], FW, FH, 4 );
   const source = { id: "S1", x: 1800, y: 1400, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { maps, result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

Test( "Analyse: a moved disc and a brighter disc are found and suggested; the untouched discs get nothing", () =>
{
   const sc = PlantedScene( { "1,0": { nudge: [ 3, -2 ] }, "0,1": { amount: 1.35 } }, 4242 );
   const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0 } );
   const row = key => an.rows.find( r => r.key === key );
   const moved = row( "1,0" );
   assert.ok( moved.suggestion !== null && moved.suggestion.nudge !== undefined, "nudge: " + JSON.stringify( moved.measure.position ) );
   assert.ok( Math.abs( moved.suggestion.nudge[0] - 3 ) < 1 && Math.abs( moved.suggestion.nudge[1] + 2 ) < 1,
              "nudge " + JSON.stringify( moved.suggestion.nudge ) );
   const bright = row( "0,1" );
   assert.ok( bright.suggestion !== null && bright.suggestion.amount !== undefined, "amount: " + JSON.stringify( bright.measure.amountDeparture ) );
   assert.ok( Math.abs( bright.suggestion.amount - 1.35 ) < 0.10, "amount " + bright.suggestion.amount );
   for ( const r of an.rows )
      if ( r.key !== "1,0" && r.key !== "0,1" )
         assert.ok( r.suggestion === null, r.key + " got " + JSON.stringify( r.suggestion ) );
   // applied, a second analysis suggests nothing more
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   const again = Q.MLRAnalyseReflections( sc.maps, sc.result, applied, { ref: 0 } );
   const left = again.rows.filter( r => r.suggestion !== null );
   assert.equal( left.length, 0, "after Apply suggestions: " + JSON.stringify( left.map( r => [ r.key, r.suggestion ] ) ) );
}, { slow: true } );

Test( "Analyse: nothing planted gives no suggestion; a smooth sky blob under or beside a disc gives none either", () =>
{
   const none = Q.MLRAnalyseReflections( PlantedScene( {}, 777 ).maps, PlantedScene( {}, 777 ).result, Q.MLRNewAdjust( {} ), { ref: 0 } );
   const got = none.rows.filter( r => r.suggestion !== null );
   assert.equal( got.length, 0, "nothing planted: " + JSON.stringify( got.map( r => [ r.key, r.suggestion ] ) ) );
   // the (1,0) disc lies about 800 px from (1800, 1400) along x
   for ( const blob of [ { x: 2610, y: 1480, peak: 0.002 }, { x: 2610 + 250, y: 1480, peak: 0.002 } ] )
   {
      const sc = PlantedScene( {}, 778, blob );
      const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0 } );
      const r = an.rows.find( q => q.key === "1,0" );
      assert.ok( r.suggestion === null || (r.suggestion.amount === undefined && r.suggestion.slope === undefined &&
                                           r.suggestion.bowl === undefined && r.suggestion.saddle === undefined),
                 "blob at (" + blob.x + ", " + blob.y + "): " + JSON.stringify( r.suggestion ) );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// Analyse: a class of two (design 7.26, D112; the pair rule)
// ----------------------------------------------------------------------------

/*
 * A class of exactly two measured discs, both clipped: the (1,0) and (-1,0)
 * discs of a lattice whose pattern centre lies 270 px above a frame 400 px
 * tall, so that each shows its part beyond 0.6 of its radius below the
 * centre (eight 15 degree sectors) and no other disc reaches the frame.
 * Discs of 450 px drawn with a flat template (gate 1), first orders about
 * 1300 px from the pattern centre.
 * o: planted ({ key: values }), seed, noise (0.004 per full-resolution
 * pixel), ripple ({ c, k }: each disc plus c cos( k phi ) about its centre,
 * as a share of the disc at amount 1: sector-to-sector structure that the
 * fine structure does not follow, so that its errors are those of a real
 * pair, R29: 0.1 to 0.15), mutate( layer, own, FW, FH ) (own[key]: { centre,
 * d, d1 }: the disc as planted and at the defaults).
 */
function PairScene( o )
{
   const FW = 3600;
   const FH = 400;
   const CY = -270;
   const flat = Q.MLRInteriorFromRamp( 0, 0, 0.05, 30, 1 );
   const orders = {};
   for ( const k of [ "1,0", "-1,0", "0,1", "0,-1", "1,1", "-1,-1", "1,-1", "-1,1" ] )
      orders[k] = flat;
   const L = Lattice( { K: 8000, discRadius: 450, phi: 0, star: { x: 1800, y: CY, rCore: 0 }, patternCentre: { x: 1800, y: CY },
                        perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 0.004, 0.003 ] ), accepted: true } ],
                        interior: { orders } } );
   const planted = o.planted || {};
   const tile = Q.MLRNewTile( 0, 0, FW, FH, 1 );
   const Draw = p => Q.MLRRenderLatticeLayer( Q.MLRRemovalPlan( [ L ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: p } } ) } ),
                                              tile )[0];
   const layer = Float32Array.from( Draw( planted ) );
   const plan = Q.MLRRemovalPlan( [ L ], FW, FH, 1, {} );
   const own = {};
   for ( const key of [ "1,0", "-1,0" ] )
   {
      const without = Object.assign( {}, planted );
      without[key] = { amount: 0 };
      const atDefault = Object.assign( {}, planted );
      delete atDefault[key];
      const l0 = Draw( without );
      const l1 = Draw( atDefault );
      const centre = Q.MLRReflItems( plan, { sources: [] }, Q.MLRNewAdjust( {} ), 0 ).find( r => r.key === key ).centres[0];
      own[key] = { centre, d: Float32Array.from( layer, ( v, q ) => v - l0[q] ), d1: Float32Array.from( l1, ( v, q ) => v - l0[q] ) };
   }
   if ( o.ripple !== undefined )
      for ( const key in own )
      {
         const e = own[key];
         for ( let j = 0; j < FH; ++j )
            for ( let i = 0; i < FW; ++i )
            {
               const q = j*FW + i;
               if ( e.d1[q] !== 0 )
                  layer[q] += e.d1[q]*o.ripple.c*Math.cos( o.ripple.k*Math.atan2( j - e.centre.y, i - e.centre.x ) );
            }
      }
   if ( o.mutate !== undefined )
      o.mutate( layer, own, FW, FH );
   let s = o.seed || 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const noise = (o.noise !== undefined) ? o.noise : 0.004;
   const img = new Float32Array( FW*FH );
   for ( let q = 0; q < img.length; ++q )
      img[q] = 0.01 + layer[q] + noise*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   const maps = Q.MLRBuildMaps( [ img ], FW, FH, 4 );
   const source = { id: "S1", x: 1800, y: CY, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { maps, result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

const PAIR_MARK = "fine structure (pair)";

function PairTerms( an )
{
   return an.rows.filter( r => r.marks.amount === PAIR_MARK || r.marks.slope === PAIR_MARK );
}

function SlopeVector( g )
{
   return [ g.slope*Math.cos( g.slopeAngle*Math.PI/180 ), g.slope*Math.sin( g.slopeAngle*Math.PI/180 ) ];
}

// the pair of design 9.1: amounts 1.25 and 0.75, and slopes along x whose
// departures from the class (amount x slope, in each disc's own frame) are
// +0.3 and -0.3 of the disc's brightness: 0.24 and 0.40 towards 0 deg
const PAIR_PLANTED = { "1,0": { amount: 1.25, slope: 0.24, slopeAngle: 0 }, "-1,0": { amount: 0.75, slope: 0.40, slopeAngle: 0 } };

Test( "pairConfident: a confident pair of clipped discs gets amount and slope on both, marked fine structure (pair); pairRule false: neither", () =>
{
   const sc = PairScene( { planted: PAIR_PLANTED, seed: 18, ripple: { c: 0.12, k: 6 } } );
   const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0 } );
   for ( const key of [ "1,0", "-1,0" ] )
   {
      const r = an.rows.find( x => x.key === key );
      const g = r.suggestion || {};
      const F = r.measure.fine;
      assert.ok( F.sectors >= 6 && F.sectors <= 8, key + ": " + F.sectors + " sectors" );
      assert.equal( r.verdict, "suggested", key + ": " + r.sentence );
      assert.ok( r.marks.amount === PAIR_MARK && r.marks.slope === PAIR_MARK, key + ": " + JSON.stringify( r.marks ) );
      Near( g.amount, PAIR_PLANTED[key].amount, 0.08, key + " amount" );
      const sv = SlopeVector( g );
      const tv = SlopeVector( PAIR_PLANTED[key] );
      assert.ok( Math.hypot( sv[0] - tv[0], sv[1] - tv[1] ) <= 0.1, key + " slope " + JSON.stringify( g ) );
      assert.ok( F.pair.confident && F.pair.chi2 >= 14.2 && F.pair.body <= 0.75, key + ": " + JSON.stringify( F.pair ) );
      assert.ok( r.measure.check.kept.includes( "amount" ) && r.measure.check.kept.includes( "slope" ), "the self-check keeps them" );
      assert.ok( /against the one other disc of its kind/.test( r.sentence ), r.sentence );
   }
   const line = an.summary.find( l => /a pair/.test( l ) );
   assert.ok( /: a pair; measured together \(χ² [0-9.]+\), the smooth light confirms it\.$/.test( line ), line );
   const cls = an.classes.find( c => c.pair !== undefined );
   assert.ok( cls !== undefined && cls.pair.confident, "the class carries its pair" );
   // the as-built rule withholds both terms on both discs (gate 5: each
   // disc's own error is about a third of its departure)
   const off = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0, pairRule: false } );
   for ( const key of [ "1,0", "-1,0" ] )
   {
      const g = off.rows.find( x => x.key === key ).suggestion || {};
      assert.ok( g.amount === undefined && g.slope === undefined, "pairRule false, " + key + ": " + JSON.stringify( g ) );
   }
   assert.equal( PairTerms( off ).length, 0 );
   assert.ok( !off.summary.some( l => /a pair/.test( l ) ), "no pair line under pairRule false" );
}, { slow: true } );

Test( "pairNull: the same discs equal (40 noise draws): no pair term", () =>
{
   let confident = 0;
   for ( let seed = 1; seed <= 40; ++seed )
   {
      const sc = PairScene( { seed: 1000 + seed, ripple: { c: 0.12, k: 6 } } );
      const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0 } );
      assert.equal( PairTerms( an ).length, 0, "seed " + seed + ": " +
                    JSON.stringify( an.rows.filter( r => r.suggestion !== null ).map( r => [ r.key, r.suggestion, r.marks ] ) ) );
      if ( an.classes.some( c => c.pair !== undefined && c.pair.confident ) )
         ++confident;
   }
   assert.equal( confident, 0, "confident pairs" );
}, { slow: true } );

Test( "pairBodyRefuses: equal discs, fine structure added at one disc's rim so that chi2 passes while the body does not improve: no pair term", () =>
{
   // the (1,0) disc 40 % brighter between 0.94 and 1.0 of its radius only:
   // its edges, which the fine structure reads, say "brighter"; its body
   // says "as the class"
   const Rim = ( layer, own, FW, FH ) =>
   {
      const e = own["1,0"];
      for ( let j = 0; j < FH; ++j )
         for ( let i = 0; i < FW; ++i )
         {
            const q = j*FW + i;
            const rho = Math.hypot( i - e.centre.x, j - e.centre.y )/450;
            if ( e.d1[q] !== 0 && rho >= 0.94 && rho <= 1 )
               layer[q] += 0.4*e.d1[q];
         }
   };
   const sc = PairScene( { seed: 21, mutate: Rim } );
   // gate 4 off (fineAgree 0, a test option): equal bodies agree with
   // nothing, and the body is what is under test here
   const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0, fineAgree: 0 } );
   const P = an.rows.find( x => x.key === "1,0" ).measure.fine.pair;
   assert.ok( P !== undefined && P.chi2 >= 14.2, "chi2 passes: " + JSON.stringify( P ) );
   assert.ok( P.body > 0.75 && !P.confident, "the body refuses: " + JSON.stringify( P ) );
   assert.equal( PairTerms( an ).length, 0 );
   const line = an.summary.find( l => /a pair/.test( l ) );
   assert.ok( /not confident \(χ² [0-9.]+, the smooth light does not confirm it\): no amount or slope is suggested\./.test( line ),
              line );
}, { slow: true } );

Test( "pairSelfCheck: the self-check drops both pair terms on one disc (a planted edge error): neither disc keeps one; a nudge stays", () =>
{
   // the (-1,0) disc drawn as at the defaults (amount 1, slope 0) between
   // 0.98 and 1.02 of its radius: setting its amount or its slope raises its
   // edge score
   const Edge = ( layer, own, FW, FH ) =>
   {
      const e = own["-1,0"];
      for ( let j = 0; j < FH; ++j )
         for ( let i = 0; i < FW; ++i )
         {
            const q = j*FW + i;
            const rho = Math.hypot( i - e.centre.x, j - e.centre.y )/450;
            if ( rho >= 0.98 && rho <= 1.02 )
               layer[q] += e.d1[q] - e.d[q];
         }
   };
   const planted = Object.assign( {}, PAIR_PLANTED, { "1,0": Object.assign( {}, PAIR_PLANTED["1,0"], { nudge: [ 4, 0 ] } ) } );
   const sc = PairScene( { planted, seed: 23, mutate: Edge } );
   const an = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0 } );
   const a = an.rows.find( x => x.key === "1,0" );
   const b = an.rows.find( x => x.key === "-1,0" );
   assert.ok( a.measure.fine.pair.confident, "a confident pair: " + JSON.stringify( a.measure.fine.pair ) );
   assert.ok( b.measure.check !== undefined && !b.measure.check.kept.includes( "amount" ) && !b.measure.check.kept.includes( "slope" ),
              "the self-check drops both on (-1,0): " + JSON.stringify( b.measure.check ) );
   assert.equal( PairTerms( an ).length, 0, JSON.stringify( an.rows.map( r => [ r.key, r.suggestion, r.marks ] ) ) );
   assert.ok( a.measure.fine.pair.dropped === true && b.measure.fine.pair.dropped === true, "recorded" );
   assert.ok( a.suggestion !== null && a.suggestion.nudge !== undefined && a.suggestion.amount === undefined &&
              a.suggestion.slope === undefined, "(1,0) keeps its nudge only: " + JSON.stringify( a.suggestion ) + " " + a.sentence );
   assert.ok( Math.abs( a.suggestion.nudge[0] - 4 ) < 1.5, "the nudge: " + JSON.stringify( a.suggestion.nudge ) );
   assert.equal( a.verdict, "suggested" );
   assert.ok( /Suggested from its own edges: moved/.test( a.sentence ), a.sentence );
}, { slow: true } );

Test( "reflVaneHeld (M11j, D161): the refit's basis and the analysis's model draw a reflection at vane 0 without shadows, as the layer's term; the refit key and that row's staleness follow the value", () =>
{
   const vanes = { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0.2 };
   const L = Lattice( { vanes } );
   const adjust = P.MLRNewAdjust( { reflections: { S1: { "1,0": { vane: 0 } } } } );
   const plan = P.MLRRemovalPlan( [ L ], 3600, 2800, 1, { adjust } );
   const plain = P.MLRRemovalPlan( [ L ], 3600, 2800, 1, {} );
   const only = { only: { kind: "disc", item: 0, order: "1,0" } };
   const t0 = P.MLRRenderLatticeLayer( plan, TILE, only )[0];
   const t1 = P.MLRRenderLatticeLayer( plain, TILE, only )[0];
   const unvaned = P.MLRRenderLatticeLayer( P.MLRRemovalPlan( [ Lattice() ], 3600, 2800, 1, {} ), TILE, only )[0];
   let worst = 0;
   for ( let q = 0; q < t0.length; ++q )
      worst = Math.max( worst, Math.abs( t0[q] - unvaned[q] ) );
   assert.ok( worst < 1e-6, "the layer's term at 0 has no shadows: " + worst );
   assert.ok( t1.some( ( v, q ) => Math.abs( v - unvaned[q] ) > 0.1 ), "at 1 it has" );
   // the refit's basis: class (1,0) with the (1,0) disc at 0 is the class at 1 less its term at 1 plus its term at 0
   const geometry = P.MLRLatticeGeometry( P.MLRAdjustLattice( L, adjust, "S1" ) );
   const Dense = b =>
   {
      const out = new Float64Array( W*H );
      for ( let k = 0; k < b.index.length; ++k )
         out[b.index[k]] = b.value[k];
      return out;
   };
   const b0 = Dense( P.MLRRenderLatticeBasisSparse( TILE, plan.items[0].star, geometry, { edgeWidth: 4, reflections: plan.items[0].reflections } ).images[0] );
   const b1 = Dense( P.MLRRenderLatticeBasisSparse( TILE, plain.items[0].star, geometry, { edgeWidth: 4, reflections: null } ).images[0] );
   const amp = L.perChannel[0].amplitudes[0];
   worst = 0;
   for ( let q = 0; q < b0.length; ++q )
      worst = Math.max( worst, Math.abs( (b0[q] - b1[q]) - (t0[q] - t1[q])/amp ) );
   assert.ok( worst < 1e-5, "the basis draws it as the layer: " + worst );
   // the analysis's model of that reflection
   const items = Q.MLRReflItems( plan, { sources: [ { id: "S1", ghosts: [], lattices: [ L ] } ] }, adjust, 0 );
   const rr = items.find( r => r.kind === "disc" && r.key === "1,0" );
   assert.equal( rr.vane, 0 );
   assert.equal( items.find( r => r.kind === "disc" && r.key === "0,1" ).vane, 1 );
   const model = Q.MLRReflModel( TILE, rr, [ 0, 0 ], 1, false ).values;
   worst = 0;
   for ( let q = 0; q < model.length; ++q )
      worst = Math.max( worst, Math.abs( model[q] - t0[q] ) );
   assert.ok( worst < 1e-5*amp, "the analysis's model as the layer's term: " + worst );
   // the refit key changes with the value; that reflection's row goes stale
   const Rf = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
   const a = Q.MLRNewAdjust( {} );
   assert.notEqual( Rf.MLRRefitKey( adjust ), Rf.MLRRefitKey( a ) );
   const an = Analysis( a, [ { sourceId: "S1", key: "1,0", suggestion: null }, { sourceId: "S1", key: "0,1", suggestion: null } ] );
   assert.equal( Q.MLRAnalysisMarkStale( an, a, Q.MLRAdjustSetReflection( a, "S1", "1,0", { vane: 0 }, "hand" ) ), 1 );
   assert.ok( an.rows[0].stale && !an.rows[1].stale );
} );

// ----------------------------------------------------------------------------
// EOF MLRReflections.test.js - Released 2026-11-30

