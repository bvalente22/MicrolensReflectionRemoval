// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVaneProfile.test.js - Released 2026-12-24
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
 * A telescope profile's vanes that the image does not show (D293), the vane
 * shadow's blur that keeps its light (D294) and the wide Vane angle (D295;
 * design 7.40): the family and its table, the three disc renderers, the soft
 * shadow, its words, what uses a lattice's vanes, the regression level d292,
 * and (slow) a drawn scene without shadows through the pipeline.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const Pr = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRProfiles.js" ) ).context;
const { LEVELS } = require( "../../tools/check-regression.js" );

const Plain = v => JSON.parse( JSON.stringify( v ) );
const VANES = { anglesDeg: [ 40, 129.5 ], width: 0.025, depth: 0.6, flank: 0.2, mode: "model" };
const Kept = ( b, v ) => Object.assign( {}, v || VANES, { blur: b } );
const NO_FLANK = Object.assign( {}, VANES, { flank: 0 } );

// the light a shadow takes away across its line, in radii
function Light( vanes, w )
{
   let s = 0;
   for ( let k = -20000; k <= 20000; ++k )
      s += (1 - P.MLRVaneFamily( k*0.00005, vanes, w ))*0.00005;
   return s;
}

// ----------------------------------------------------------------------------
// D294: the blur
// ----------------------------------------------------------------------------

Test( "vanes.blur: absent, the ramps bit for bit; 0, the same values while the blur is under the shadow's width; wider, the light taken away stays 2 width depth and the middle is depth 2 width/w", () =>
{
   for ( const w of [ 0, 0.01, 0.03, 0.05 ] )
      for ( let k = 0; k <= 200; ++k )
      {
         const t = k*0.001;
         if ( w > 0 || Math.abs( t - 0.025 ) > 1e-9 && Math.abs( t - 0.05 ) > 1e-9 )
            Near( P.MLRVaneFamily( t, Kept( 0 ), w ), P.MLRVaneFamily( t, VANES, w ), 1e-12, "w " + w + " at " + t );
      }
   for ( const w of [ 0.02, 0.05, 0.1, 0.3 ] )
      Near( Light( Kept( 0, NO_FLANK ), w ), 2*0.025*0.6, 1e-4, "light at w " + w );
   Near( 1 - P.MLRVaneFamily( 0, Kept( 0, NO_FLANK ), 0.3 ), 0.6*0.05/0.3, 1e-12, "the middle" );
   // what the ramps did at a blur of 0.3 radii: 3.5 times the depth, twice the light
   Near( (1 - P.MLRVaneFamily( 0, NO_FLANK, 0.3 ))/(0.6*0.05/0.3), 3.5, 0.02 );
   Near( Light( NO_FLANK, 0.3 )/(2*0.025*0.6), 2.04, 0.02 );
   // blur on top of the edges' blur: the running mean over it, the light kept, no steep side
   for ( const w of [ 0, 0.02, 0.1, 0.3 ] )
   {
      const v = Kept( 0.25, NO_FLANK );
      Near( Light( v, w ), 2*0.025*0.6, 1e-4, "light at w " + w + " and blur 0.25" );
      for ( const t of [ 0, 0.03, 0.11, 0.2, 0.31 ] )
      {
         let mean = 0;
         for ( let k = 0; k < 2000; ++k )
            mean += P.MLRVaneFamily( Math.abs( t + ((k + 0.5)/2000 - 0.5)*0.25 ), Kept( 0, NO_FLANK ), w )/2000;
         Near( P.MLRVaneFamily( t, v, w ), mean, 2e-3, "w " + w + " at " + t );
      }
   }
   let steep = 0;
   for ( let k = 0; k < 400; ++k )
      steep = Math.max( steep, Math.abs( P.MLRVaneFamily( (k + 1)*0.001, Kept( 0.25, NO_FLANK ), 0.3 ) -
                                         P.MLRVaneFamily( k*0.001, Kept( 0.25, NO_FLANK ), 0.3 ) )/0.001 );
   assert.ok( steep < 0.45, "steepest side " + steep.toFixed( 3 ) + " per radius" );
} );

Test( "the table of a kept blur reaches as far as the shadow; the copy keeps blur and assumed, and adds no key without them; the outline is of the vane, not of its blur", () =>
{
   const v = Kept( 0.25 );
   const t = P.MLRVaneFamilyTable( v, 0.05 );
   assert.ok( t.end >= 0.05 + 0.125, "end " + t.end );
   Near( P.MLRVaneTableAt( t, 0.1 ), P.MLRVaneFamily( 0.1, v, 0.05 ), 1e-3 );
   const soft = P.MLRCopyVanes( P.MLRAssumedVanes( [ 40, 129.5 ] ) );
   assert.deepEqual( Plain( soft ), Plain( P.MLRAssumedVanes( [ 40, 129.5 ] ) ) );
   assert.ok( !("blur" in P.MLRCopyVanes( VANES )) && !("assumed" in P.MLRCopyVanes( VANES )) );
   assert.ok( !("blur" in R.MLROutlineVanes( soft )) );
} );

/*
 * The disc of order (1, 0), radius 95 px, on a tile about its middle, with
 * edges edgeWidth px wide; terms: further geometry (kappa, the pupil terms).
 */
function Drawn( vanes, edgeWidth, terms )
{
   const K = 1400;
   const star = { x: 0, y: 0, a0: 0, b0: 0 };
   const g = Object.assign( { K, NA: 95/K, latticeNA: 95/K, s: 0.17, phi: 0, epsilon: 0, maxOrder: 1, vanes }, terms || {} );
   const d = P.MLROrderDirection( 1, 0, g.s, 0, 0, 0 );
   const c = P.MLRPlateMap( d.a, d.b, K );
   const tile = P.MLRNewTile( Math.floor( c.x ) - 160, Math.floor( c.y ) - 160, 320, 320, 1 );
   return P.MLRRenderOrder( tile, star, g, 1, 0, { edgeWidth } );
}

Test( "the disc renderers draw a kept blur alike: the ramps' picture while it is narrow, and the light kept when the edges are wide", () =>
{
   for ( const [ name, terms ] of [ [ "plain", {} ], [ "pupil terms", { obliquity: true } ] ] )
   {
      const Sum = ( v, w ) => Drawn( v, w, terms ).reduce( ( s, x ) => s + x, 0 );
      const a = Drawn( VANES, 2, terms );
      const b = Drawn( Kept( 0 ), 2, terms );
      let far = 0;
      for ( let q = 0; q < a.length; ++q )
         far = Math.max( far, Math.abs( a[q] - b[q] ) );
      assert.ok( far < 0.03, name + ": narrow, at most " + far.toFixed( 4 ) + " apart" );
      const Taken = ( v, w ) => 1 - Sum( v, w )/Sum( null, w );
      const sharp = Taken( Kept( 0, NO_FLANK ), 1 );
      const wide = Taken( Kept( 0, NO_FLANK ), 28 );
      assert.ok( Math.abs( wide/sharp - 1 ) < 0.12, name + ": light " + sharp.toFixed( 4 ) + " sharp, " + wide.toFixed( 4 ) + " wide" );
      assert.ok( Taken( NO_FLANK, 28 )/sharp > 1.7, name + ": the ramps took away too much" );
   }
} );

// ----------------------------------------------------------------------------
// D293: the profile's vanes
// ----------------------------------------------------------------------------

Test( "MLRAssumedVanes: the profile's angles, a usual vane's light, spread over the places the shadows can cross", () =>
{
   const v = P.MLRAssumedVanes( [ 40, 129.5 ] );
   assert.deepEqual( Plain( v ), { anglesDeg: [ 40, 129.5 ], width: 0.025, depth: 0.5, flank: 0, mode: "model", source: "profile",
                                   blur: 0.25, assumed: true } );
   Near( Light( v, 0.02 ), 0.025, 1e-4 );
   Near( 1 - P.MLRVaneFamily( 0, v, 0.02 ), 0.1, 1e-9, "a band a tenth deep" );
} );

Test( "the words: drawn from the profile, not measured, with why, the angle turned with the control; the stacking log still speaks", () =>
{
   const L = why => ( { discRadius: 400, epsilon: 0.4, vanes: P.MLRAssumedVanes( [ 40, 129.5 ] ),
                        vaneRule: { rendered: false, assumed: true, reason: why } } );
   const blurred = P.MLRVaneRuleText( L( "edges wider than twice the vane" ) );
   assert.ok( /^Vane shadows drawn from the telescope profile at 40\.0° and 129\.5°, not measured in this image: its reflections have soft edges/.test( blurred ), blurred );
   const unseen = P.MLRVaneRuleText( L( "depth below 3 sigma" ), 10 );
   assert.ok( /at 50\.0° and 139\.5°, not measured in this image: no clear dark lines show/.test( unseen ), unseen );
   for ( const t of [ blurred, unseen ] )
      assert.ok( /Vane angle turns them/.test( t ) && /0 turns them off/.test( t ), t );
   const log = { mixed: true, groups: [ { turn: 0, count: 4 }, { turn: 180, count: 2 } ] };
   assert.ok( P.MLRStackingVaneText( log, L( "" ) ).length > 0 );
   assert.equal( P.MLRStackingVaneText( log, { epsilon: 0.4, vanes: VANES } ), "" );
} );

function Lattice( vanes, vaneRule )
{
   return { id: "S1L1", sourceId: "S1", enabled: true, accepted: true, K: 2888, s: 0.0872, sFixed: 0, phi: 0, discRadius: 411,
            epsilon: 0.39, edgeWidth: 20, vanes, gradient: 0, gradients: [], band: null, maxOrder: 2, star: { x: 0, y: 0 },
            patternCentre: { x: 0, y: 0 }, perChannel: [], vaneRule: vaneRule || null };
}

Test( "the profile's vanes in use: turned they are the user's (saved, with their angles), as they are they are not saved again; vanes by hand start from them and are drawn sharp; the controls act on them", () =>
{
   const L = Lattice( P.MLRAssumedVanes( [ 40, 129.5 ] ) );
   const Of = ( adjust, train ) => Plain( Pr.MLRProfileVanesOf( { sources: [ { id: "S1", lattices: [ L ] } ] }, "S1", adjust, train ) );
   assert.deepEqual( Of( {}, null ), { vanes: true, anglesDeg: [], from: "none" } );
   assert.deepEqual( Of( { vaneAngle: -30 }, null ), { vanes: true, anglesDeg: [ 10, 99.5 ], from: "hand" } );
   assert.deepEqual( Plain( R.MLRHandVanesStart( [ L ], null ) ), { anglesDeg: [ 40, 129.5 ], from: "profile" } );
   const turned = R.MLRAdjustLattice( L, R.MLRNewAdjust( { vaneAngle: 60, vaneStrength: 1.5 } ), "S1" ).vanes;
   assert.deepEqual( Plain( turned.anglesDeg ), [ 100, 189.5 ] );
   Near( turned.depth, 0.75, 1e-12 );
   assert.ok( turned.assumed === true && turned.blur === 0.25 );
   assert.equal( R.MLRAdjustLattice( L, R.MLRNewAdjust( { vaneStrength: 0 } ), "S1" ).vanes, null );
   const hand = R.MLRAdjustLattice( L, R.MLRNewAdjust( { handVanes: [ 45, 135 ] } ), "S1" ).vanes;
   assert.deepEqual( Plain( hand ), { anglesDeg: [ 45, 135 ], width: 0.025, depth: 0.5, flank: 0.15, mode: "model", source: "hand", blur: 0 } );
} );

Test( "Vane angle reaches 90 degrees either way (D295), and no further", () =>
{
   assert.equal( R.MLRNewAdjust( { vaneAngle: 90 } ).vaneAngle, 90 );
   assert.equal( R.MLRNewAdjust( { vaneAngle: -90 } ).vaneAngle, -90 );
   assert.throws( () => R.MLRNewAdjust( { vaneAngle: 91 } ) );
} );

// ----------------------------------------------------------------------------
// The level
// ----------------------------------------------------------------------------

Test( "regressionD292: MLRRegressionOptions( \"d292\" ) (commit b3b4e5c) sets fitOptions' vanesFromProfile false and nothing else, as every older level does, below the caller's own", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "d292" ) ),
                 JSON.stringify( { fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   for ( const level of Object.keys( LEVELS ) )
      assert.equal( P.MLRRegressionOptions( level ).fitOptions.vanesFromProfile, false, level );
   assert.equal( P.MLRRegressionOptions( "d292", { fitOptions: { vanesFromProfile: true } } ).fitOptions.vanesFromProfile, true );
   assert.equal( LEVELS.d292.rev, "b3b4e5c" );
} );

// ----------------------------------------------------------------------------
// Drawn scenes through the pipeline
// ----------------------------------------------------------------------------

function Run( change, vanes, options )
{
   const spec = S.MLRSyntheticSceneSpec( "tiltedCoreless", { scale: 8, seed: 1 } );
   change( spec );
   const scene = S.MLRSyntheticScene( spec );
   const f = scene.scale;
   const o = Object.assign( { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
                              fitOptions: { obstructionFromProfile: false }, outputs: { corrected: false, mask: null, grid: false } },
                            options || {} );
   if ( vanes !== null )
      o.vanes = { anglesDeg: vanes };
   const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
   return Object.assign( { line: r.report[0].lattices[0] }, r.lattices[0] );
}

Test( "drawn scene without shadows: the profile's vanes are drawn soft and said not to be measured; without a profile, or with vanesFromProfile false, none", () =>
{
   const Bare = spec =>
   {
      spec.reflectors[0].lattice.vanes = null;
   };
   const angles = [ 40.8, 130.65 ];
   const L = Run( Bare, angles );
   assert.ok( L.accepted, "accepted" );
   assert.deepEqual( Plain( L.vanes ), Plain( P.MLRAssumedVanes( angles ) ) );
   assert.ok( L.vaneRule.rendered === false && L.vaneRule.assumed === true && L.line.vaneRule.assumed === true );
   assert.equal( Run( Bare, null ).vanes, null );
   const off = Run( Bare, angles, { fitOptions: { obstructionFromProfile: false, vanesFromProfile: false } } );
   assert.equal( off.vanes, null );
   assert.ok( Math.abs( L.z/off.z - 1 ) < 0.05, "z " + L.z.toFixed( 1 ) + " against " + off.z.toFixed( 1 ) );
}, { slow: true } );

Test( "drawn scene with shadows: they are measured, at the profile's angles and at others, before the profile's soft ones", () =>
{
   const seen = Run( () => {}, [ 40.8, 130.65 ] );
   assert.ok( seen.vanes !== null && seen.vanes.assumed !== true && seen.vanes.source === "profile" );
   Near( seen.vanes.depth, 0.55, 0.1, "depth" );
   const turned = Run( () => {}, [ 5, 95 ] );
   assert.ok( turned.vanes !== null && turned.vanes.assumed !== true && turned.vanes.source === "found", JSON.stringify( turned.vanes ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRVaneProfile.test.js - Released 2026-12-24
