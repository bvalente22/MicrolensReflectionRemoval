// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflectionOff.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.8
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D368 (design 7.75): a reflection that is disabled. Its values are kept and
 * nothing of it is drawn, by the removal, the mask or the measurements of
 * Analyse and the edge fit; the others are drawn as before; its outline has a
 * code of its own. D369 (design 7.76): Ghost correction off: the same for every
 * reflection around a star, but for one enabled by itself, and its light is
 * still taken out where the others are measured.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) );
const P = LIB.context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMask.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const Code = name => Number( LIB.defines.get( "MLR_OUTLINE_" + name ) );
const Plain = o => JSON.parse( JSON.stringify( o ) );

let s_fixture = null;

function Fixture()
{
   if ( s_fixture !== null )
      return s_fixture;
   const scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: false } );
   const c = scene.truth.components.find( q => q.part === "lattice" );
   const star = scene.truth.star;
   const lattice = {
      id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
      band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
      patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
      star: { x: star.x, y: star.y, rCore: star.rCore },
      accepted: true, enabled: true, sourceId: "S1",
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ]
   };
   const sources = [ { id: "S1", x: star.x, y: star.y, rCore: star.rCore, ghosts: [], halo: null, lattices: [ lattice ] } ];
   s_fixture = { scene, sources, lattices: [ lattice ], tile: P.MLRNewTile( 0, 0, scene.width, scene.height, 1 ) };
   return s_fixture;
}

function Plan( reflections )
{
   const F = Fixture();
   return P.MLRPipelineRemovalPlan( F.sources, F.lattices, F.scene.width, F.scene.height, 1, { adjust: P.MLRNewAdjust( { reflections } ) } );
}

const Layer = ( plan, options ) => P.MLRRenderLatticeLayer( plan, Fixture().tile, options || {} )[0];
const Sum = a => a.reduce( ( s, v ) => s + v, 0 );

// ----------------------------------------------------------------------------

Test( "off: stored only when disabled, the other values are kept; 0 or 1 only; the report says it; a ghost measured anew takes it along", () =>
{
   let a = P.MLRAdjustSetReflection( P.MLRNewAdjust( {} ), "S1", "1,0", { amount: 1.3, nudge: [ 2, 0 ] }, "hand" );
   const text = P.MLRAdjustToJSON( a );
   a = P.MLRAdjustSetReflection( a, "S1", "1,0", { off: 1 }, "hand" );
   assert.deepEqual( Plain( a.reflections.S1["1,0"] ), { amount: 1.3, off: 1, nudge: [ 2, 0 ], by: { amount: "hand", nudge: "hand" } } );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( P.MLRAdjustToJSON( a ) ) ), P.MLRAdjustToJSON( a ), "round trip" );
   assert.ok( P.MLRAdjustReflectionOff( a, "S1", "1,0" ) && !P.MLRAdjustReflectionOff( a, "S1", "0,1" ) && !P.MLRAdjustIsDefault( a ) );
   const t = P.MLRAdjustReflectionTerms( P.MLRAdjustReflection( a, "S1", "1,0" ) );
   assert.ok( t.off === true && t.amount === 0 && t.dx === 0 && t.vane === 1 && t.floor === 0 && !t.shaped && !t.edges, JSON.stringify( t ) );
   assert.deepEqual( Plain( P.MLRAdjustReflectionLines( a ) ), [ "S1 (1,0): disabled, left in the image", "1 reflection disabled" ] );
   assert.deepEqual( Plain( P.MLRAdjustReflectionCounts( P.MLRAdjustSetReflection( a, "S1", "0,1", { amount: 0.9 }, "hand" ) ) ), { off: 1, own: 1 } );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustSetReflection( a, "S1", "1,0", { off: 0 }, "hand" ) ), text, "enabled again: as it was" );
   for ( const v of [ 0.5, 2, -1, "x" ] )
      assert.throws( () => P.MLRNewAdjust( { reflections: { S1: { "1,0": { off: v } } } } ), /off/, String( v ) );
   // a ghost's key follows its radius
   let g = P.MLRAdjustSetReflection( P.MLRNewAdjust( {} ), "S1", "G338", { off: 1 }, "hand" );
   assert.ok( P.MLRAdjustReflectionOff( g, "S1", "G341" ) );
   g = P.MLRAdjustSetReflection( g, "S1", "G341", { off: 0 }, "hand" );
   assert.ok( !P.MLRAdjustReflectionOff( g, "S1", "G341" ) && !P.MLRAdjustReflectionOff( g, "S1", "G338" ), "enabled under its new radius" );
} );

Test( "off: nothing of the reflection is drawn whatever its values are, every other one is as before; the mask leaves it out too", () =>
{
   const all = Layer( Plan( {} ) );
   const one = Layer( Plan( {} ), { only: { kind: "disc", item: 0, order: "1,0" } } );
   assert.ok( Sum( one ) > 0, "the scene has (1,0)" );
   const plan = Plan( { S1: { "1,0": { amount: 2, slope: 0.4, slopeAngle: 30, rim: 0.5, floor: 0.4, vane: 0.2, nudge: [ 4, 3 ], hole: [ 2, 1 ], off: 1 } } } );
   const off = Layer( plan );
   assert.equal( Sum( Layer( plan, { only: { kind: "disc", item: 0, order: "1,0" } } ) ), 0, "alone: nothing" );
   let same = 0;
   let less = 0;
   for ( let q = 0; q < all.length; ++q )
      if ( one[q] === 0 )
      {
         assert.equal( off[q], all[q], "another reflection's pixel " + q );
         ++same;
      }
      else
      {
         assert.ok( Math.abs( off[q] + one[q] - all[q] ) <= 1e-6*Math.abs( all[q] ) + 1e-12, "pixel " + q );
         ++less;
      }
   // as amount 0, bit for bit
   assert.deepEqual( Buffer.from( off.buffer ).compare( Buffer.from( Layer( Plan( { S1: { "1,0": { amount: 0 } } } ) ).buffer ) ), 0 );
   // the mask's geometry mode too
   const mask = P.MLRRenderLatticeLayer( plan, Fixture().tile, { geometryMode: true } )[0];
   const whole = P.MLRRenderLatticeLayer( Plan( {} ), Fixture().tile, { geometryMode: true } )[0];
   assert.ok( Sum( whole ) - Sum( mask ) > 0.5*Math.PI*Fixture().lattices[0].discRadius**2*0.5, "the mask has a disc less" );
   return less + " pixels of it, " + same + " of the others";
} );

Test( "off: a plan with every reflection disabled changes nothing; Analyse and the edge fit do not measure one that is", () =>
{
   const plan = Plan( { S1: { "1,0": { off: 1 } } } );
   assert.ok( !P.MLRRemovalPlanIsEmpty( plan ) );
   const every = {};
   for ( const c of plan.items[0].classes )
      for ( const o of c.orders )
         every[o.join()] = { off: 1 };
   assert.ok( P.MLRRemovalPlanIsEmpty( Plan( { S1: every } ) ), "all of them" );
   const Items = p => R.MLRReflItems( p, null, p.adjust, 0 ).map( q => q.key );
   const before = Items( Plan( {} ) );
   const now = Items( plan );
   assert.ok( before.indexOf( "1,0" ) >= 0 && now.length === before.length - 1 && now.indexOf( "1,0" ) < 0, now.join( " " ) );
} );

Test( "off: outlined in its own code, without vanes, the others as before", () =>
{
   const F = Fixture();
   const OFF = Code( "OFF" );
   const a = P.MLROutlineMap( Plan( {} ), F.tile );
   const b = P.MLROutlineMap( Plan( { S1: { "1,0": { off: 1 } } } ), F.tile );
   const Count = ( e, code ) => e.reduce( ( n, v ) => n + ((v === code) ? 1 : 0), 0 );
   assert.equal( Count( a.edges, OFF ), 0 );
   assert.ok( Count( b.edges, OFF ) > 100, "outlined: " + Count( b.edges, OFF ) );
   assert.ok( Count( b.edges, Code( "VANE" ) ) < Count( a.edges, Code( "VANE" ) ), "its vanes are gone" );
   assert.equal( b.centres.length, a.centres.length, "the grid's lines still go through it" );
   return Count( b.edges, OFF ) + " outline pixels";
} );

function Ghosted( fields, options )
{
   const F = Fixture();
   const star = F.scene.truth.star;
   const ghost = { id: "S1G1", sourceId: "S1", R0: 60, centre: { x: star.x, y: star.y }, epsilon: 0.4, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 60, edgeWidth: 4, amplitude: 0.01, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const s = Object.assign( {}, F.sources[0], { ghosts: [ ghost, Object.assign( {}, ghost, { id: "S1G2", R0: 40,
      perChannel: [ Object.assign( {}, ghost.perChannel[0], { radius: 40 } ) ] } ) ] } );
   return P.MLRRemovalPlan( F.lattices, F.scene.width, F.scene.height, 1,
                            Object.assign( { sources: [ s ], adjust: P.MLRNewAdjust( fields ) }, options || {} ) );
}

const GhostSum = ( plan, options ) => Sum( P.MLRRenderGhostLayer( plan, Fixture().tile, options || {} )[0] );

Test( "off: a reflection around the star", () =>
{
   const F = Fixture();
   const on = Ghosted( { reflections: { S1: { G40: { off: 1 } } } } );
   assert.equal( on.ghosts.length, 2, "both listed" );
   assert.ok( on.ghosts[0].perChannel[0].amplitude > 0 && on.ghosts[0].perChannel[0].off === undefined );
   const off = Ghosted( { reflections: { S1: { G60: { amount: 1.5, off: 1 }, G40: { off: 1 } } } } );
   assert.ok( off.ghosts[0].perChannel[0].amplitude === 0 && off.ghosts[0].perChannel[0].off === true );
   const e = P.MLROutlineMap( off, F.tile ).edges;
   assert.ok( e.some( v => v === Code( "OFF" ) ) && !e.some( v => v === Code( "GHOST" ) ), "outlined as disabled" );
   // not drawn, neither in the correction nor in the mask
   for ( const geometryMode of [ false, true ] )
   {
      const [ a, b ] = [ on, off ].map( p => GhostSum( p, { geometryMode } ) );
      assert.ok( a > 0, "removed when enabled, geometry " + geometryMode );
      assert.equal( b, 0, "not when disabled, geometry " + geometryMode );
   }
} );

Test( "ghost correction off (D369): every ghost stays, listed and outlined; one enabled by itself is removed; the pattern as before; measured round", () =>
{
   const F = Fixture();
   const none = P.MLRNewAdjust( {} );
   const left = P.MLRAdjustSetGhosts( none, false );
   assert.ok( !/ghosts/.test( P.MLRAdjustToJSON( none ) ), "earlier settings keep their text" );
   assert.ok( /,"ghosts":0\}$/.test( P.MLRAdjustToJSON( left ) ) && P.MLRAdjustToJSON( P.MLRAdjustFromJSON( P.MLRAdjustToJSON( left ) ) ) === P.MLRAdjustToJSON( left ) );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustSetGhosts( left, true ) ), P.MLRAdjustToJSON( none ), "there and back" );
   assert.ok( P.MLRAdjustIsDefault( left ) && P.MLRAdjustGhostsLeft( left ) && !P.MLRAdjustGhostsLeft( none ) && !P.MLRAdjustGhostsLeft( null ) );
   for ( const v of [ 0.5, 2, "no" ] )
      assert.throws( () => P.MLRNewAdjust( { ghosts: v } ), /ghosts/, String( v ) );
   const on = Ghosted( {} );
   const off = Ghosted( { ghosts: 0 } );
   assert.ok( GhostSum( on ) > 0 && off.ghosts.length === 2 && off.ghosts.every( g => g.perChannel[0].off === true ) );
   assert.equal( GhostSum( off ), 0 );
   assert.equal( GhostSum( off, { geometryMode: true } ), 0, "nor in the mask" );
   assert.deepEqual( Layer( off ), Layer( on ), "the pattern" );
   const e = P.MLROutlineMap( off, F.tile ).edges;
   assert.ok( e.some( v => v === Code( "OFF" ) ) && !e.some( v => v === Code( "GHOST" ) ), "outlined" );
   // measured round: as if it were removed
   assert.equal( GhostSum( Ghosted( { ghosts: 0 }, { measuring: true } ) ), GhostSum( on ) );
   assert.equal( R.MLRReflItems( Ghosted( { ghosts: 0 }, { measuring: true } ), null, left, 0 ).filter( q => q.kind === "ghost" ).length, 2 );
   // one by itself, and the box again: what was set one by one is forgotten
   const one = P.MLRAdjustSetReflectionUsed( left, "S1", "G40", true );
   assert.ok( !P.MLRAdjustReflectionOff( one, "S1", "G40" ) && P.MLRAdjustReflectionOff( one, "S1", "G60" ) );
   const plan = Ghosted( Plain( one ) );
   assert.ok( GhostSum( plan ) > 0 && plan.ghosts[1].perChannel[0].off === undefined && plan.ghosts[0].perChannel[0].off === true );
   assert.deepEqual( Plain( P.MLRAdjustReflectionLines( one ) ), [ "S1 (0,0) 40 px: enabled, Ghost correction is off for the others" ] );
   assert.deepEqual( Plain( P.MLRAdjustReflectionCounts( one ) ), { off: 0, own: 0 } );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustSetReflectionUsed( one, "S1", "G40", false ) ), P.MLRAdjustToJSON( left ), "and disabled" );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustSetGhosts( one, false ) ), P.MLRAdjustToJSON( left ) );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustSetGhosts( P.MLRAdjustSetReflectionUsed( none, "S1", "G40", false ), true ) ), P.MLRAdjustToJSON( none ) );
   // the words
   const src = { id: "S1", ghosts: on.ghosts.map( g => g.ghost ) };
   assert.equal( P.MLRCentreStatusText( src, left ), "ghosts of 60 and 40 px left in the image (Ghost correction is off)" );
   assert.equal( P.MLRCentreStatusText( src, one ), "ghost of 40 px removed, ghost of 60 px left in the image (Ghost correction is off)" );
   assert.ok( !P.MLRCentreBoxShown( src, left ) && P.MLRCentreBoxShown( src, none ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRReflectionOff.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
