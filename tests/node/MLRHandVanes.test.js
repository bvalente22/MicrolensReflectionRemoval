// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRHandVanes.test.js - Released 2026-12-24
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
 * Vanes drawn by hand (D286) and the vanes a telescope profile keeps (D287):
 * the adjust's handVanes (validation, the sparse JSON, what they replace on
 * a lattice and a ghost, the stale amplitudes), what Save to profile offers
 * and writes, and that a later image's plan starts from it. One slow test:
 * on a scene fitted without vanes, drawing them by hand at their angles
 * corrects better, before and after Refit amplitudes.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPlan.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRProfiles.js" ) ).context;

const Plain = v => JSON.parse( JSON.stringify( v ) );

/*
 * A fitted lattice of a CDK-like pattern, with vanes (or null).
 */
function Lattice( vanes, extra )
{
   return Object.assign( { id: "L1", sourceId: "S1", accepted: true, enabled: true, K: 6400, s: 0.1745, phi: 0, discRadius: 411,
                           epsilon: 0.39, edgeWidth: 40, kappa: 0, maxOrder: 2, star: { x: 2000, y: 2000 },
                           patternCentre: { x: 1900, y: 2050 }, vanes, perChannel: [ { channel: 0, accepted: true } ] }, extra || {} );
}

const FITTED = { anglesDeg: [ 41, 131 ], width: 0.031, depth: 0.42, flank: 0.2, mode: "model", source: "found" };

// ----------------------------------------------------------------------------
// Turned on the image (D336)
// ----------------------------------------------------------------------------

Test( "D336: the vanes turned with a grip: the turn that brings a line under the pointer, both lines as one or one alone, to 0.1 degrees, never two within 5 degrees", () =>
{
   const At = a => [ Math.cos( a*Math.PI/180 ), Math.sin( a*Math.PI/180 ) ];
   for ( const [ line, to, turn ] of [ [ 30, 38, 8 ], [ 30, 218, 8 ], [ 175, 5, 10 ], [ 5, 175, -10 ], [ 0, 89, 89 ], [ 0, 91, -89 ], [ 133.1, 133.1, 0 ] ] )
      assert.ok( Near( R.MLRAdjustTurnTo( line, ...At( to ) ), turn, 1e-9 ) !== false && Math.abs( R.MLRAdjustTurnTo( line, ...At( to ) ) - turn ) < 1e-9, line + " to " + to );
   assert.deepEqual( Plain( R.MLRAdjustTurnVanes( [ 30, 120 ], 0, 8, false ) ), [ 38, 128 ] );
   assert.deepEqual( Plain( R.MLRAdjustTurnVanes( [ 30, 120 ], 1, 8.26, true ) ), [ 30, 128.3 ] );
   assert.deepEqual( Plain( R.MLRAdjustTurnVanes( [ 30, 120 ], 0, 70, false ) ), [ 100, 10 ] );
   assert.deepEqual( Plain( R.MLRAdjustTurnVanes( [ 45 ], 0, -50, false ) ), [ 175 ] );
   assert.equal( R.MLRAdjustTurnVanes( [ 30, 120 ], 0, 88, true ), null );
} );

// ----------------------------------------------------------------------------
// The control
// ----------------------------------------------------------------------------

Test( "handVanes: sparse JSON (absent keeps every earlier text), written last, angles turned into 0 to 180, a round trip; errors for none, three, a string, two within 5 degrees", () =>
{
   const none = R.MLRAdjustToJSON( R.MLRNewAdjust( {} ) );
   assert.ok( none.indexOf( "handVanes" ) < 0 );
   const a = R.MLRNewAdjust( { handVanes: [ -50, 220 ], floor: { area: [ 0, 0, 64, 64 ] } } );
   assert.deepEqual( Plain( a.handVanes ), [ 130, 40 ] );
   const text = R.MLRAdjustToJSON( a );
   assert.ok( /"handVanes":\[130,40\]\}$/.test( text ), text );
   assert.equal( R.MLRAdjustToJSON( R.MLRAdjustFromJSON( text ) ), text );
   assert.equal( R.MLRAdjustToJSON( R.MLRNewAdjust( { handVanes: null } ) ), none );
   assert.deepEqual( Plain( R.MLRNewAdjust( { handVanes: [ 180 ] } ).handVanes ), [ 0 ] );
   for ( const bad of [ [], [ 1, 60, 120 ], "40", [ "40" ], [ NaN ], [ 40, 43 ], [ 1, 179 ] ] )
      assert.throws( () => R.MLRNewAdjust( { handVanes: bad } ), /handVanes/, JSON.stringify( bad ) );
   assert.ok( R.MLRAdjustIsDefault( R.MLRNewAdjust( {} ) ) );
   assert.ok( !R.MLRAdjustIsDefault( a ) );
   assert.ok( R.MLRAdjustIsDefault( a, [ "latticeAmount" ] ) );
} );

Test( "handVanes on a lattice: the seed where none were fitted, the fitted depth and width where some were; the three vane controls act on top; the fitted object is not touched", () =>
{
   const hand = R.MLRNewAdjust( { handVanes: [ 40, 129.5 ] } );
   const L0 = Lattice( null );
   const A = R.MLRAdjustLattice( L0, hand, "S1" );
   assert.deepEqual( Plain( A.vanes ), { anglesDeg: [ 40, 129.5 ], width: 0.025, depth: 0.5, flank: 0.15, mode: "model", source: "hand", blur: 0 } );
   assert.equal( L0.vanes, null );
   assert.deepEqual( Plain( R.MLRLatticeGeometry( A ).vanes ), Plain( A.vanes ), "the renderer's geometry carries them" );
   // the fitted shadows' own depth and width, their placed lines left out
   const L1 = Lattice( FITTED, { vaneLines: { offsets: {}, placed: {} } } );
   const B = R.MLRAdjustLattice( L1, hand, "S1" );
   assert.deepEqual( Plain( B.vanes ), Object.assign( {}, FITTED, { anglesDeg: [ 40, 129.5 ], source: "hand" } ) );
   assert.equal( B.vaneLines, null );
   assert.ok( L1.vaneLines !== null && L1.vanes === FITTED );
   // a masked shadow (never drawn) counts as none
   assert.equal( R.MLRAdjustLattice( Lattice( Object.assign( {}, FITTED, { mode: "mask" } ) ), hand, "S1" ).vanes.depth, 0.5 );
   // the vane controls on top
   const C = R.MLRAdjustLattice( L0, R.MLRNewAdjust( { handVanes: [ 40 ], vaneStrength: 0.4, vaneWidth: 2, vaneAngle: 1.5 } ), "S1" );
   Near( C.vanes.depth, 0.2, 1e-12 );
   Near( C.vanes.width, 0.05, 1e-12 );
   Near( C.vanes.anglesDeg[0], 41.5, 1e-12 );
   assert.equal( C.vanes.source, "hand" );
   assert.equal( R.MLRAdjustLattice( L0, R.MLRNewAdjust( { handVanes: [ 40 ], vaneStrength: 0 } ), "S1" ).vanes, null );
   // absent: the same object, as before
   assert.ok( R.MLRAdjustLattice( L0, R.MLRNewAdjust( {} ), "S1" ) === L0 );
} );

Test( "handVanes on a ghost with a hole only; drawn for the reflections' own vane amount; the amplitudes stale; the report's line with the angle control", () =>
{
   const Ghost = eps => ( { sourceId: "S1", R0: 300, epsilon: eps, centre: { x: 100, y: 100 }, vanes: null, gradient: 0,
                            perChannel: [ { channel: 0, radius: 300, edgeWidth: 10, amplitude: 1 } ] } );
   const hand = R.MLRNewAdjust( { handVanes: [ 40, 129.5 ] } );
   assert.deepEqual( Plain( R.MLRAdjustGhostChannel( Ghost( 0.39 ), 0, hand, "S1" ).vanes.anglesDeg ), [ 40, 129.5 ] );
   assert.equal( R.MLRAdjustGhostChannel( Ghost( 0 ), 0, hand, "S1" ).vanes, null );
   assert.equal( R.MLRAdjustGhostChannel( Ghost( 0.39 ), 0, R.MLRNewAdjust( {} ), "S1" ).vanes, null );
   const result = { sources: [ { id: "S1", lattices: [ Lattice( null ) ], ghosts: [ Ghost( 0.39 ) ] } ] };
   const Drawn = ( a, key ) => R.MLRAdjustVanesDrawn( result, a, "S1", key );
   assert.ok( Drawn( hand, "1,0" ) && Drawn( hand, "G300" ) );
   assert.ok( !Drawn( R.MLRNewAdjust( {} ), "1,0" ) && !Drawn( R.MLRNewAdjust( { handVanes: [ 40 ], vaneStrength: 0 } ), "1,0" ) );
   assert.ok( !Drawn( hand, "2:1,0" ), "no second pattern here" );
   assert.ok( R.MLRAdjustAmplitudesStale( hand, "S1", 411, [ Lattice( null ) ] ) );
   assert.ok( !R.MLRAdjustAmplitudesStale( R.MLRNewAdjust( {} ), "S1", 411, [ Lattice( null ) ] ) );
   assert.deepEqual( Plain( R.MLRAdjustHandVanesLines( R.MLRNewAdjust( {} ) ) ), [] );
   assert.deepEqual( Plain( R.MLRAdjustHandVanesLines( R.MLRNewAdjust( { handVanes: [ 40, 129.5 ], vaneAngle: 1 } ) ) ),
                     [ "vane shadows drawn by hand at 41.0 and 130.5 deg, strength 1.00" ] );
} );

// ----------------------------------------------------------------------------
// The profile
// ----------------------------------------------------------------------------

function Train( fields )
{
   return P.MLRNewOpticalTrain( Object.assign( { id: "test-scope", name: "Test scope", apertureMm: 508, focalLengthMm: 3456.5,
                                                 obstruction: 0.39 }, fields || {} ) );
}

function Plan( train )
{
   const p = P.MLRPlanRun( {
      width: 5832, height: 4375, channelCount: 1, history: [ "ImageIntegration" ],
      keywords: [ { name: "XPIXSZ", value: "7.52" }, { name: "XBINNING", value: "2" }, { name: "FILTER", value: "'HA'" },
                  { name: "FOCALLEN", value: "3456.5415" } ],
      properties: [] }, { trains: [ train ] } );
   assert.ok( p.ready, p.problems.join( "; " ) );
   return p;
}

Test( "profileVanesOffer: what Save to profile offers: drawn by hand (with the angle control) before found, else the telescope's own, else by the optic", () =>
{
   const Of = ( vanes, adjust, train, extra ) =>
      Plain( R.MLRProfileVanesOf( { sources: [ { id: "S1", lattices: [ Lattice( vanes, extra ) ] } ] }, "S1", adjust, train ) );
   assert.deepEqual( Of( null, { handVanes: [ 40, 129.5 ], vaneAngle: 0.52 }, null ), { vanes: true, anglesDeg: [ 40.5, 130 ], from: "hand" } );
   assert.deepEqual( Of( FITTED, {}, null ), { vanes: true, anglesDeg: [ 41, 131 ], from: "found" } );
   assert.deepEqual( Of( Object.assign( {}, FITTED, { source: "profile" } ), {}, null ).from, "profile" );
   assert.deepEqual( Of( null, {}, Train( { spiderAnglesDeg: [ 40, 129.5 ] } ) ), { vanes: true, anglesDeg: [ 40, 129.5 ], from: "train" } );
   assert.deepEqual( Of( null, {}, Train( { vanes: false } ) ), { vanes: false, anglesDeg: [], from: "none" } );
   assert.deepEqual( Of( null, {}, Train() ), { vanes: true, anglesDeg: [], from: "none" } );
   assert.deepEqual( Of( null, {}, null ), { vanes: true, anglesDeg: [], from: "none" }, "ring-shaped reflections: a reflector" );
   assert.deepEqual( Of( null, {}, null, { epsilon: 0 } ), { vanes: false, anglesDeg: [], from: "none" } );
} );

Test( "profileVanesKept: a saved telescope holds its vanes and angles through the store and the shared file, and the next image's plan starts from them; no vanes keeps the angles unused", () =>
{
   const t = R.MLRTrainWithVanes( Train(), true, [ 220.04, 129.5 ] );
   assert.equal( t.vanes, true );
   assert.deepEqual( Plain( t.spiderAnglesDeg ), [ 40, 129.5 ] );
   const shared = R.MLRProfileStoreFromShared(
      R.MLRProfileStoreToShared( R.MLRProfileStorePut( R.MLRNewProfileStore( {} ), t, null ), { cameras: [], trains: [] } ) );
   const back = shared.store.trains.find( q => q.id === "test-scope" );
   assert.equal( back.vanes, true );
   assert.deepEqual( Plain( back.spiderAnglesDeg ), [ 40, 129.5 ] );
   const p = Plan( back );
   assert.deepEqual( Plain( p.pipeline.vanes ), { anglesDeg: [ 40, 129.5 ] } );
   assert.equal( p.summary.vanesRule, "yes (profile)" );
   // an empty list leaves the known angles
   assert.deepEqual( Plain( R.MLRTrainWithVanes( t, true, [] ).spiderAnglesDeg ), [ 40, 129.5 ] );
   const no = R.MLRTrainWithVanes( t, false, [ 10 ] );
   assert.equal( no.vanes, false );
   assert.deepEqual( Plain( no.spiderAnglesDeg ), [ 40, 129.5 ] );
   assert.equal( Plan( no ).pipeline.findVanes, false );
   assert.throws( () => R.MLRTrainWithVanes( t, true, [ 40, 42 ] ), /apart/ );
   // the shipped CDK20 says that it has vanes
   const cdk = P.MLRSeedOpticalTrains().find( q => q.id === "cdk20" );
   assert.equal( cdk.vanes, true );
   assert.equal( cdk.spiderAnglesDeg.length, 2 );
} );

// ----------------------------------------------------------------------------
// The correction
// ----------------------------------------------------------------------------

Test( "handVanes corrects: obstructedVanes fitted with no vane search; drawn by hand at the true angles the lattice left over falls, and falls again or stays with Refit amplitudes; at wrong angles it rises", () =>
{
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
   const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;
   const sc = S.MLRStandardScene( "obstructedVanes", { keepLayers: true } );
   const f = sc.scale;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76*f, focalRatio: sc.truth.instrument.focalRatio,
               obstruction: sc.truth.instrument.obstruction, s: 0.6563/3.76, sImgUm: 7.52*f, findVanes: false };
   const maps = F.MLRBuildMaps( sc.composite, sc.width, sc.height, o.factor );
   const run = F.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { maps } ) );
   assert.ok( run.lattices.length > 0 && run.lattices[0].vanes === null );
   const Left = adjust =>
   {
      const plan = F.MLRPipelineRemovalPlan( run.sources, run.lattices, sc.width, sc.height, sc.channelCount,
                                             { adjust: F.MLRNewAdjust( Object.assign( { ghostAmount: 0 }, adjust ) ) } );
      return M.MLRResidualLatticeEnergy( F.MLRApplyRemoval( sc.composite, sc.width, sc.height, plan, {} ).channels, sc ).ratio;
   };
   const angles = [ 40.8, 130.65 ];
   const none = Left( {} );
   const drawn = Left( { handVanes: angles } );
   const wrong = Left( { handVanes: angles.map( a => a + 25 ) } );
   F.MLRRefitApply( sc.composite, sc.width, sc.height, run, F.MLRNewAdjust( { handVanes: angles } ), o );
   const refit = Left( { handVanes: angles } );
   const text = "none " + none.toFixed( 5 ) + ", drawn " + drawn.toFixed( 5 ) + ", refitted " + refit.toFixed( 5 ) + ", wrong " + wrong.toFixed( 5 );
   // measured 2026-12-24: 0.1952 with none, 0.1761 drawn (the lowest over
   // strengths 0.6 to 1.4 and widths 1 to 1.4), 0.2176 at wrong angles; the
   // rest is not the vanes'. The search finds none in discs this small (58 px)
   assert.ok( drawn < 0.93*none, text );
   assert.ok( drawn < Left( { handVanes: angles, vaneStrength: 0.4 } ) && drawn < Left( { handVanes: angles, vaneStrength: 1.6 } ), text );
   assert.ok( refit < 1.02*drawn, text );
   assert.ok( wrong > none, text );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRHandVanes.test.js - Released 2026-12-24
