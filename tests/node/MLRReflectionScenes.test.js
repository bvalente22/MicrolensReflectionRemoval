// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflectionScenes.test.js - Released 2026-11-30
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
 * The scenes of design 7.20 for the per-reflection analysis (milestone
 * M10c): perDisc, perDiscNull, perDiscSky, perDiscHalo, perDiscIrregular and
 * perDiscCopies, with the targets as R18 restated them (amount within 0.10,
 * slope within 0.15, centre <> edge within 0.10, shift within 1 px).
 *
 * Each scene is a frame drawn by the renderer with planted per-reflection
 * values (the truth), noise and sky features; the fit result the analysis
 * reads is the lattice without them, so the fit itself is not under test.
 * The lattice: discs of 300 px, hole 0.3, first orders only (two turn
 * classes of four discs), sharp edges.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;

const FW = 3600;
const FH = 2800;

function Lattice( extra )
{
   return Object.assign( { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.3, phi: 0.1, maxOrder: 1, gradient: 0, edgeWidth: 4,
                           star: { x: 1800, y: 1400, rCore: 0 }, patternCentre: { x: 1800, y: 1400 }, accepted: true,
                           sourceId: "S1", perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 0.004, 0.003 ] ), accepted: true } ] },
                         extra || {} );
}

/*
 * o: planted ({ key: values }), seed, features ([ ( x, y ) => value ]
 * added to the frame), lattice (extra lattice fields), irregular ({ key, k,
 * a }: that disc times 1 + a cos( k phi ) about its centre).
 */
function Scene( o )
{
   const L = Lattice( o.lattice );
   const tile = Q.MLRNewTile( 0, 0, FW, FH, 1 );
   const plan = Q.MLRRemovalPlan( [ L ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: o.planted || {} } } ) } );
   const layer = Q.MLRRenderLatticeLayer( plan, tile )[0];
   if ( o.irregular !== undefined )
   {
      const without = Object.assign( {}, o.planted || {} );
      without[o.irregular.key] = Object.assign( {}, without[o.irregular.key] || {}, { amount: 0 } );
      const p2 = Q.MLRRemovalPlan( [ L ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: without } } ) } );
      const l2 = Q.MLRRenderLatticeLayer( p2, tile )[0];
      const it = Q.MLRReflItems( plan, { sources: [] }, Q.MLRNewAdjust( {} ), 0 ).find( r => r.key === o.irregular.key );
      const c = it.centres[0];
      for ( let j = 0; j < FH; ++j )
         for ( let i = 0; i < FW; ++i )
         {
            const q = j*FW + i;
            const d = layer[q] - l2[q];
            if ( d !== 0 )
               layer[q] += d*o.irregular.a*Math.cos( o.irregular.k*Math.atan2( j - c.y, i - c.x ) );
         }
   }
   let s = o.seed || 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const img = new Float32Array( FW*FH );
   for ( let q = 0; q < img.length; ++q )
      img[q] = 0.01 + layer[q] + 0.002*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   for ( const F of (o.features || []) )
      for ( let j = 0; j < FH; ++j )
         for ( let i = 0; i < FW; ++i )
            img[j*FW + i] += F( i, j );
   const maps = Q.MLRBuildMaps( [ img ], FW, FH, 4 );
   const source = { id: "S1", x: 1800, y: 1400, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { maps, result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

function Analyse( sc, adjust )
{
   return Q.MLRAnalyseReflections( sc.maps, sc.result, adjust || Q.MLRNewAdjust( {} ), { ref: 0 } );
}

function Gauss( x0, y0, sigma, peak )
{
   return ( i, j ) => peak*Math.exp( -((i - x0)*(i - x0) + (j - y0)*(j - y0))/(2*sigma*sigma) );
}

function Brightness( s )
{
   return s !== null && (s.amount !== undefined || s.slope !== undefined || s.bowl !== undefined || s.saddle !== undefined);
}

const Row = ( an, key ) => an.rows.find( r => r.key === key );

// the (1,0) disc of the scene lies about (2606, 1481), radius 300; its
// brightness is about 0.004
const C10 = { x: 2606, y: 1481 };

Test( "perDisc: two amounts, a slope, a centre <> edge term and a move recovered; untouched discs get nothing; a second Analyse suggests nothing", () =>
{
   const sc = Scene( { seed: 4242, planted: { "1,0": { amount: 1.30 }, "-1,0": { amount: 0.75 }, "0,1": { slope: 0.35, slopeAngle: 40 },
                                              "1,1": { nudge: [ 7, -5 ] }, "-1,1": { bowl: 0.20 } } } );
   const an = Analyse( sc );
   const s = key => Row( an, key ).suggestion || {};
   assert.ok( Math.abs( s( "1,0" ).amount - 1.30 ) <= 0.10, "amount 1.30: " + JSON.stringify( s( "1,0" ) ) );
   assert.ok( Math.abs( s( "-1,0" ).amount - 0.75 ) <= 0.10, "amount 0.75: " + JSON.stringify( s( "-1,0" ) ) );
   const sl = s( "0,1" );
   assert.ok( Math.abs( sl.slope - 0.35 ) <= 0.15, "slope: " + JSON.stringify( sl ) );
   const dA = Math.abs( ((sl.slopeAngle - 40 + 540) % 360) - 180 );
   assert.ok( dA <= 15, "slope angle " + sl.slopeAngle );
   assert.ok( Math.abs( s( "-1,1" ).bowl - 0.20 ) <= 0.10, "centre <> edge: " + JSON.stringify( s( "-1,1" ) ) );
   const nd = s( "1,1" ).nudge;
   assert.ok( nd !== undefined && Math.hypot( nd[0] - 7, nd[1] + 5 ) <= 1, "move: " + JSON.stringify( s( "1,1" ) ) );
   for ( const key of [ "0,-1", "-1,-1", "1,-1" ] )
      assert.equal( Row( an, key ).suggestion, null, key + " got " + JSON.stringify( Row( an, key ).suggestion ) );
   // only what was planted, nothing else on the planted discs
   assert.ok( !Brightness( s( "1,1" ) ) && s( "1,0" ).nudge === undefined && s( "0,1" ).amount === undefined,
              JSON.stringify( an.rows.map( r => [ r.key, r.suggestion ] ) ) );
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( {} ), an ).adjust;
   const again = Analyse( sc, applied );
   const left = again.rows.filter( r => r.suggestion !== null );
   assert.equal( left.length, 0, "after Apply suggestions: " + JSON.stringify( left.map( r => [ r.key, r.suggestion ] ) ) );
}, { slow: true } );

Test( "self-check (owner, 2026-12-01): every suggestion kept lowers its own reflection's leftover, and the check only removes suggestions", () =>
{
   const sc = Scene( { seed: 4242, planted: { "1,0": { amount: 1.30 }, "-1,0": { amount: 0.75 }, "1,1": { nudge: [ 7, -5 ] } } } );
   const an = Analyse( sc );
   const kept = an.rows.filter( r => r.suggestion !== null );
   assert.ok( kept.length >= 3, kept.length + " suggestions" );
   for ( const r of kept )
   {
      const c = r.measure.check;
      assert.ok( c !== undefined && c.after !== null, r.key + ": no check" );
      const Sum = z => ((z.body === z.body) ? z.body : 0) + ((z.edge === z.edge) ? z.edge : 0);
      assert.ok( Sum( c.after ) < Sum( c.before ), r.key + ": " + JSON.stringify( c ) );
   }
   const off = Q.MLRAnalyseReflections( sc.maps, sc.result, Q.MLRNewAdjust( {} ), { ref: 0, selfCheck: false } );
   // with the check off the suggestions are the earlier analysis's (a
   // subset relation: the check only removes)
   for ( const r of kept )
      assert.ok( off.rows.find( q => q.key === r.key ).suggestion !== null, r.key );
}, { slow: true } );

Test( "perDiscNull: 12 noise draws with nothing planted give suggestions on at most 1 % of the reflections, none an amount", () =>
{
   let total = 0;
   const got = [];
   for ( let k = 1; k <= 12; ++k )
   {
      const an = Analyse( Scene( { seed: 1000 + 17*k } ) );
      total += an.rows.length;
      for ( const r of an.rows )
         if ( r.suggestion !== null )
            got.push( [ k, r.key, r.suggestion ] );
   }
   assert.ok( got.length <= 0.01*total, got.length + " of " + total + ": " + JSON.stringify( got ) );
   assert.ok( got.every( g => g[2].amount === undefined || Math.abs( g[2].amount - 1 ) <= 0.08 ), JSON.stringify( got ) );
}, { slow: true } );

Test( "perDiscSky: smooth sky under, on the edge of and beside a disc (blobs of two sizes, a filament, a plane, a wide glow) is never taken by a brightness suggestion", () =>
{
   const features = {
      "large blob under": Gauss( C10.x, C10.y, 75, 0.002 ),
      "large blob on the edge": Gauss( C10.x + 300, C10.y, 75, 0.002 ),
      "large blob beside": Gauss( C10.x + 420, C10.y, 75, 0.002 ),
      "small blob under": Gauss( C10.x + 100, C10.y + 60, 27, 0.002 ),
      "small blob on the edge": Gauss( C10.x, C10.y - 300, 27, 0.002 ),
      "filament": ( i, j ) => 0.002*Math.exp( -Math.pow( (i - C10.x)*0.6 + (j - C10.y)*0.8, 2 )/(2*20*20) ),
      "plane": ( i, j ) => 0.002*(i - C10.x)/300,
      "wide glow": Gauss( C10.x + 150, C10.y + 100, 300, 0.002 ) };
   for ( const name in features )
   {
      const an = Analyse( Scene( { seed: 55, features: [ features[name] ] } ) );
      for ( const r of an.rows )
      {
         assert.ok( !Brightness( r.suggestion ), name + ": " + r.key + " got " + JSON.stringify( r.suggestion ) );
         if ( r.suggestion !== null && r.suggestion.nudge !== undefined )
            assert.ok( Math.hypot( r.suggestion.nudge[0], r.suggestion.nudge[1] ) <= 1, name + ": " + r.key + " moved " +
                       JSON.stringify( r.suggestion.nudge ) );
      }
   }
}, { slow: true } );

Test( "perDiscHalo: under a steep halo (background contrast above 1) nothing is suggested, even for a disc planted 30 % brighter", () =>
{
   const halo = ( i, j ) =>
   {
      const r = Math.hypot( i - 1800, j - 1400 ) + 50;
      return 0.024*Math.pow( 800/r, 3 );
   };
   const an = Analyse( Scene( { seed: 9, features: [ halo ], planted: { "1,0": { amount: 1.3 } } } ) );
   const high = an.rows.filter( r => r.scores.contrast > 1 );
   assert.ok( high.length >= 4, "contrast: " + an.rows.map( r => r.scores.contrast.toFixed( 2 ) ).join( ", " ) );
   for ( const r of high )
      assert.ok( r.suggestion === null && r.verdict === "halo", r.key + ": " + r.verdict + " " + JSON.stringify( r.suggestion ) );
}, { slow: true } );

Test( "perDiscIrregular: a disc with an irregular interior is called irregular and gets no amount or shape", () =>
{
   const an = Analyse( Scene( { seed: 21, irregular: { key: "0,-1", k: 5, a: 0.4 } } ) );
   const r = Row( an, "0,-1" );
   assert.ok( r.verdict === "irregular" || r.verdict === "edges", r.verdict );
   assert.ok( !Brightness( r.suggestion ), JSON.stringify( r.suggestion ) );
   for ( const o of an.rows )
      if ( o.key !== "0,-1" )
         assert.ok( o.suggestion === null && (o.verdict === "ok"), o.key + ": " + o.verdict + " " + JSON.stringify( o.suggestion ) );
}, { slow: true } );

Test( "perDiscCopies: with a pier-flip copy (weight 0.4) a planted amount and a move apply to both copies and are recovered", () =>
{
   const an = Analyse( Scene( { seed: 31, lattice: { copies: [ { dx: 45, dy: 30, weight: 0.4 } ] },
                                planted: { "1,0": { amount: 1.3 }, "0,1": { nudge: [ 5, 4 ] } } } ) );
   const a = Row( an, "1,0" ).suggestion || {};
   assert.ok( Math.abs( a.amount - 1.3 ) <= 0.10, JSON.stringify( a ) );
   const n = Row( an, "0,1" ).suggestion || {};
   assert.ok( n.nudge !== undefined && Math.hypot( n.nudge[0] - 5, n.nudge[1] - 4 ) <= 1, JSON.stringify( n ) );
   for ( const r of an.rows )
      if ( r.key !== "1,0" && r.key !== "0,1" )
         assert.equal( r.suggestion, null, r.key + " got " + JSON.stringify( r.suggestion ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Design 7.22 (revision 8.7, D61 to D63): the fine-structure estimator, on
// discs drawn with a fitted pattern (a flat template for every first order)
// ----------------------------------------------------------------------------

const FLAT = Q.MLRInteriorFromRamp( 0, 0, 0.05, 30, 1 );
const PATTERN = { interior: { orders: { "1,0": FLAT, "-1,0": FLAT, "0,1": FLAT, "0,-1": FLAT,
                                        "1,1": FLAT, "-1,-1": FLAT, "1,-1": FLAT, "-1,1": FLAT } } };

Test( "fine structure: per-disc amounts and a slope within a class are recovered against the class, marked fine structure", () =>
{
   const sc = Scene( { seed: 777, lattice: PATTERN,
                       planted: { "1,0": { amount: 1.25 }, "-1,0": { amount: 0.80 }, "0,1": { slope: 0.30, slopeAngle: 60 } } } );
   const an = Analyse( sc );
   const s = key => Row( an, key ).suggestion || {};
   const cls = an.classes.find( c => c.key.endsWith( ":1,0" ) );
   assert.ok( cls !== undefined && cls.passed, "the first-order class passes: " + JSON.stringify( an.classes ) );
   // the class mean of the planted departures is (0.25 - 0.20)/4
   assert.ok( Math.abs( s( "1,0" ).amount - 1.25 ) <= 0.10, "amount 1.25: " + JSON.stringify( s( "1,0" ) ) );
   assert.ok( Math.abs( s( "-1,0" ).amount - 0.80 ) <= 0.10, "amount 0.80: " + JSON.stringify( s( "-1,0" ) ) );
   assert.equal( Row( an, "1,0" ).marks.amount, "fine structure" );
   const sl = s( "0,1" );
   assert.ok( Math.abs( sl.slope - 0.30 ) <= 0.15, "slope 0.30: " + JSON.stringify( sl ) );
   assert.ok( Math.abs( ((sl.slopeAngle - 60 + 540) % 360) - 180 ) <= 20, "slope angle " + sl.slopeAngle );
   assert.equal( s( "0,-1" ).amount, undefined, "the untouched disc: " + JSON.stringify( s( "0,-1" ) ) );
}, { slow: true } );

Test( "fine structure: a smooth sky blob under one disc is not taken as its amount (the high-pass)", () =>
{
   const sc = Scene( { seed: 778, lattice: PATTERN, planted: { "1,0": { amount: 1.25 } },
                       features: [ Gauss( 1800, 1400 - 820, 150, 0.002 ) ] } );
   const an = Analyse( sc );
   const r = Row( an, "0,-1" );
   const a = (r.suggestion !== null && r.suggestion.amount !== undefined) ? r.suggestion.amount : 1;
   assert.ok( Math.abs( a - 1 ) < 0.10, "the disc under the blob: " + JSON.stringify( r.suggestion ) + " " + r.sentence );
}, { slow: true } );

Test( "fine structure: noise alone gives no amount and no slope (6 draws)", () =>
{
   let n = 0;
   for ( let seed = 900; seed < 906; ++seed )
   {
      const an = Analyse( Scene( { seed, lattice: PATTERN } ) );
      n += an.rows.filter( r => r.suggestion !== null && (r.suggestion.amount !== undefined || r.suggestion.slope !== undefined) ).length;
   }
   assert.equal( n, 0, n + " brightness suggestions on noise" );
}, { slow: true } );
