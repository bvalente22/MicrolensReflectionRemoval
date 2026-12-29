// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVaneLook.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The closer look for the vanes' shadows once a pattern is found (D335,
 * design 7.58; src/core/MLRVaneLook.js), on the pipeline's result of the
 * synthetic scene obstructedVanes (vanes at 40 and 129.5 degrees, 0.6 deep)
 * whose lattice fit is told not to look for them.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRVaneLook.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

const TRUE_ANGLES = [ 40, 129.5 ];

const s_kept = {};

function Kept( name, Make )
{
   if ( s_kept[name] === undefined )
      s_kept[name] = Make();
   return s_kept[name];
}

/*
 * The scene, with or without its vanes, and the pipeline's result on it with
 * the lattice fit's own search for them off: { scene, options, maps, run }.
 */
function Found( vanes )
{
   return Kept( "found" + vanes, () =>
   {
      const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
      if ( !vanes )
         spec.reflectors[0].lattice.vanes = null;
      const scene = S.MLRSyntheticScene( spec );
      const f = scene.scale;
      const options = { lengthScale: f, factor: 2, pitchUm: 3.76*f, sImgUm: 7.52*f, s: 0.6563/3.76, focalRatio: scene.truth.instrument.focalRatio,
                        obstruction: scene.truth.instrument.obstruction, fitOptions: { findVanes: false }, blindFits: 0, secondPass: "off",
                        nebulaRetry: false, outputs: { corrected: false } };
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 );
      return { scene, options, maps, run: Run( { scene, options, maps } ) };
   } );
}

function Run( d, extra )
{
   return P.MLRRunPipeline( d.scene.composite, d.scene.width, d.scene.height, Object.assign( {}, d.options, { maps: d.maps }, extra || {} ) );
}

/*
 * What the pipeline hands the look, on a copy of the result; change( lattice )
 * first. Returns { taken, L, scene }.
 */
function Look( d, change, options, kept )
{
   const seen = new Map();
   const sources = P.MLRPipelineDeepCopy( d.run.sources, seen );
   const lattices = P.MLRPipelineDeepCopy( d.run.lattices, seen );
   if ( change )
      change( lattices[0] );
   const scene = { maps: d.maps, sources, lattices, located: d.run.located, flags: d.run.imageFlags, options: Object.assign( {}, d.options, options || {} ) };
   return { taken: P.MLRVaneLook( scene, kept || {} ), L: lattices[0], sources, scene };
}

function AtTrue( angles, tol )
{
   return angles.length === 2 && TRUE_ANGLES.every( ( t, k ) => Math.abs( angles[k] - t ) <= tol );
}

const Bits = L => JSON.stringify( [ L.vanes, Array.from( L.amplitudes ), L.K, L.discRadius, L.perChannel.map( p => Array.from( p.amplitudes ) ) ] );

Test( "D335: a pattern found without vanes: the closer look finds the cross at the true angles, and the brightness is measured again with it, the place held", () =>
{
   const d = Found( true );
   const was = d.run.lattices[0];
   assert.equal( was.vanes, null );
   const r = Look( d );
   assert.equal( r.taken, 1 );
   assert.ok( AtTrue( r.L.vanes.anglesDeg, 0.6 ), JSON.stringify( r.L.vanes ) );
   assert.ok( r.L.vanes.source === "found" && r.L.vanes.mode === "model" && Math.abs( r.L.vanes.depth - 0.6 ) < 0.2 && Math.abs( r.L.vanes.width - 0.025 ) < 0.012, JSON.stringify( r.L.vanes ) );
   for ( const k of [ "K", "s", "discRadius", "epsilon", "accepted", "id", "sourceId" ] )
      assert.equal( r.L[k], was[k], k );
   assert.ok( r.L.refit === undefined && r.sources[0].lattices[0] === r.L );
   const up = r.L.amplitudes[0]/was.amplitudes[0];
   assert.ok( up > 1.005 && up < 1.08, "the light between the shadows: " + up );
   assert.ok( r.L.vaneRule.rendered && r.L.vaneRule.source === "found" && r.L.vaneRule.look.found && r.L.vaneRule.look.line === null && r.L.vaneRule.z > 3 );
   assert.match( P.MLRVaneRuleText( r.L ), /^Vane shadows at \d+\.\d° and \d+\.\d° \(found in the reflections\)\.$/ );
}, { slow: true } );

Test( "D335: one line of the cross known: the other is found across it; at a wrong angle none is, and nothing changes", () =>
{
   const d = Found( true );
   const One = a => L => { L.vanes = { anglesDeg: [ a ], width: 0.025, depth: 0.5, flank: 0, mode: "model", source: "found" }; };
   const r = Look( d, One( 129.2 ) );
   assert.ok( r.taken === 1 && AtTrue( r.L.vanes.anglesDeg, 0.6 ) && r.L.vaneRule.look.line === 129.2, JSON.stringify( r.L.vanes ) );
   // (D402: the line itself, not any line near it)
   assert.ok( Math.abs( r.L.vanes.anglesDeg[0] - 40 ) < 0.2 && r.L.vaneRule.look.lines[1].depth > 0.3, JSON.stringify( r.L.vaneRule.look ) );
   const o = Look( d, One( 40 ) );
   assert.ok( o.taken === 1 && Math.abs( o.L.vanes.anglesDeg[1] - 129.5 ) < 0.2, JSON.stringify( o.L.vanes ) );
   const w = Look( d, One( 75 ) );
   assert.ok( w.taken === 0 && w.L.vanes.anglesDeg[0] === 75 && w.L.vaneRule.look.found === false, JSON.stringify( w.L.vanes ) );
   assert.deepEqual( Array.from( w.L.amplitudes ), Array.from( d.run.lattices[0].amplitudes ) );
}, { slow: true } );

Test( "D335: not looked for: a telescope without vanes, a profile's angles, two places, no hole, a manual lattice said to have none, a candidate", () =>
{
   const L = { accepted: true, epsilon: 0.4, vanes: null, copies: null };
   const Wanted = ( c, o ) => P.MLRVaneLookWanted( Object.assign( {}, L, c ), o || {} );
   assert.ok( Wanted( {} ) && Wanted( { accepted: false, forced: true } ) && Wanted( { vanes: { anglesDeg: [ 40 ], source: "found" } } ) );
   assert.ok( !Wanted( {}, { findVanes: false } ) );
   assert.ok( !Wanted( { vanes: { anglesDeg: [ 40 ], source: "profile" } } ) && !Wanted( { vanes: { anglesDeg: [ 40, 130 ], source: "found" } } ) );
   assert.ok( !Wanted( { vanes: { anglesDeg: [ 40, 130 ], source: "profile", assumed: true } } ) );
   assert.ok( !Wanted( { copies: [ {} ] } ) && !Wanted( { epsilon: 0 } ) && !Wanted( { accepted: false } ) && !Wanted( { enabled: false } ) );
   assert.ok( !Wanted( { markedReport: { manual: { vanes: false } } } ) && Wanted( { markedReport: { manual: { vanes: true } } } ) );
} );

Test( "D335: reflections without vanes get none, bit for bit as before; the same pattern is looked at once", () =>
{
   const d = Found( false );
   const kept = {};
   const r = Look( d, null, {}, kept );
   assert.equal( r.taken, 0 );
   assert.equal( Bits( r.L ), Bits( d.run.lattices[0] ) );
   assert.equal( r.L.vaneRule.look.found, false );
   assert.equal( Object.keys( kept ).length, 1 );
   // (what was kept answers, not the image)
   kept[Object.keys( kept )[0]] = { look: { anglesDeg: [ 10, 100 ], width: 0.02, depth: 0.5, sigma: 0.05 }, lines: [] };
   assert.deepEqual( Array.from( Look( d, null, {}, kept ).L.vanes.anglesDeg ), [ 10, 100 ] );
}, { slow: true } );

Test( "D335: in the pipeline, before the light inside the reflections is measured, and again where patterns are marked; without it the pipeline is as before", () =>
{
   const d = Found( true );
   const order = [];
   const look = P.MLRNewVaneLook();
   const r = Run( d, { progress: s => order.push( s ), vaneLook: s => { assert.ok( s.lattices.every( L => L.interior === null || L.interior === undefined ) ); return look( s ); } } );
   assert.ok( AtTrue( r.lattices[0].vanes.anglesDeg, 0.6 ) );
   assert.ok( order.indexOf( "vaneLook" ) > order.indexOf( "estimate" ) && order.indexOf( "vaneLook" ) < order.indexOf( "interior" ), order.join() );
   assert.equal( r.report[0].lattices[0].vaneRule.look.found, true );
   assert.equal( Bits( Look( d ).L ), Bits( r.lattices[0] ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRVaneLook.test.js - Released 2026-12-26
