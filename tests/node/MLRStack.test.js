// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRStack.test.js - Released 2026-12-24
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0-rc.3
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Stacked reflections (D296, D297; design 7.41): the adjust's stacks, one
 * exposure's donut, the drawing, the outline, the analysis's items, the
 * search (MLRFitStack()) with its refusals, what a new fit keeps, the hint
 * and the texts.
 *
 * The scenes here are drawn without the code under test: a stack is the
 * weighted sum of one sharp pattern rendered at three pattern centres, each
 * as a plain lattice; the fit is handed one soft donut at their mean, as the
 * tool would fit it.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRStack.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const N = 3600;
const R = 260;
const EPS = 0.45;

// three places about their weighted mean, px, and their shares
const PLACES = [ [ 26, -15, 0.40 ], [ 3, 27, 0.30 ], [ -37.6667, -7, 0.30 ] ];

function Lattice( extra )
{
   return Object.assign( { id: "L1", K: 6000, s: 0.13, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: 0.1, maxOrder: 2, gradient: 0,
                           edgeWidth: 75, star: { x: 1800, y: 1800, rCore: 0 }, patternCentre: { x: 1800, y: 1800 }, accepted: true,
                           sourceId: "S1", vanes: null, perChannel: [ { channel: 0, accepted: true,
                              amplitudes: Float64Array.from( [ 0.004, 0.003, 0.0025, 0.002, 0.0015 ] ) } ] }, extra || {} );
}

/*
 * One exposure's pattern: sharper edges than the fit's, its centre moved.
 */
function Sharp( dx, dy, vanes )
{
   return Lattice( { edgeWidth: 14, holeEdgeWidth: 10, patternCentre: { x: 1800 + dx, y: 1800 + dy }, vanes: vanes || null } );
}

function Layer( lattice, adjust, tile )
{
   const plan = Q.MLRRemovalPlan( [ lattice ], N, N, 1, { adjust: adjust || Q.MLRNewAdjust( {} ) } );
   return Q.MLRRenderLatticeLayer( plan, tile || Q.MLRNewTile( 0, 0, N, N, 1 ) )[0];
}

/*
 * o: places (of the exposures; default PLACES), seed, lattice (the fitted
 * lattice's extra fields), vanes (of every exposure). The noise is that of a real master against its
 * reflections (a tenth of the brightest one per map pixel).
 */
function Scene( o )
{
   const img = new Float32Array( N*N );
   for ( const p of o.places || PLACES )
   {
      const one = Layer( Sharp( p[0], p[1], o.vanes ) );
      for ( let q = 0; q < img.length; ++q )
         img[q] += p[2]*one[q];
   }
   let s = o.seed || 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   for ( let q = 0; q < img.length; ++q )
      img[q] += 0.01 + 0.0016*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   const maps = Q.MLRBuildMaps( [ img ], N, N, 6 );
   const L = Lattice( o.lattice );
   const source = { id: "S1", x: 1800, y: 1800, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { maps, result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

const s_scenes = {};

function Cached( name, o )
{
   if ( s_scenes[name] === undefined )
      s_scenes[name] = Scene( o );
   return s_scenes[name];
}

const ENTRY = { copies: PLACES.map( p => p.slice() ), hole: [ EPS, 10/R, 0, 0 ], outer: [ 1, 14/R ], orders: [ "1,0", "0,-1" ] };

function Adjust( entry, more )
{
   return Q.MLRNewAdjust( Object.assign( { stacks: { S1: Object.assign( {}, ENTRY, entry || {} ) } }, more || {} ) );
}

// ----------------------------------------------------------------------------
// The adjust
// ----------------------------------------------------------------------------

Test( "stacks (D296): kept through JSON, written last and only when there is one; a stack without a ticked reflection is no change", () =>
{
   const plain = Q.MLRNewAdjust( {} );
   assert.equal( plain.stacks, undefined );
   assert.ok( !Q.MLRAdjustToJSON( plain ).includes( "stacks" ), "earlier settings keep their text" );
   assert.equal( Q.MLRNewAdjust( { stacks: {} } ).stacks, undefined, "empty" );
   const a = Adjust();
   const text = Q.MLRAdjustToJSON( a );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.equal( Object.keys( JSON.parse( text ) ).pop(), "stacks", "last" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.orders, [ "0,-1", "1,0" ], "sorted" );
   assert.ok( !Q.MLRAdjustIsDefault( a ) && Q.MLRAdjustIsDefault( Adjust( { orders: [] } ) ) );
   } );

Test( "stacks: a bad value is an error, named", () =>
{
   const Bad = ( entry, pattern ) => assert.throws( () => Adjust( entry ), pattern, JSON.stringify( entry ) );
   Bad( { copies: [ [ 0, 0, 1 ] ] }, /copies/ );
   Bad( { copies: [ 1, 2, 3, 4 ].map( k => [ k, 0, 0.25 ] ) }, /copies/ );
   Bad( { copies: [ [ 0, 0, 0.5 ], [ 9, 0, 0.4 ] ] }, /summing to 1/ );
   Bad( { copies: [ [ 0, 0, 1.2 ], [ 9, 0, -0.2 ] ] }, /copies/ );
   Bad( { copies: [ [ 501, 0, 0.5 ], [ 9, 0, 0.5 ] ] }, /copies/ );
   Bad( { copies: [ [ "x", 0, 0.5 ], [ 9, 0, 0.5 ] ] }, /copies/ );
   Bad( { hole: [ 0.5, 0.1, 0 ] }, /hole must be 4 numbers/ );
   Bad( { hole: [ 0.95, 0.1, 0, 0 ] }, /hole\[0\]/ );
   Bad( { outer: [ 2, 0.1 ] }, /outer\[0\]/ );
   Bad( { orders: [ "1;0" ] }, /orders/ );
   Bad( { orders: [ "0,0" ] }, /orders/ );
   Bad( { extra: 1 }, /unknown field extra/ );
   assert.throws( () => Q.MLRNewAdjust( { stacks: { "S 1": ENTRY } } ), /not a source id/ );
   assert.throws( () => Q.MLRNewAdjust( { stacks: [ ENTRY ] } ), /must be an object/ );
} );

Test( "stacks: set, ticked, unticked and removed without touching the adjust given", () =>
{
   const a = Adjust();
   const text = Q.MLRAdjustToJSON( a );
   assert.deepEqual( Array.from( Q.MLRAdjustTickStack( a, "S1", "1,1", true ).stacks.S1.orders ), [ "0,-1", "1,0", "1,1" ] );
   assert.deepEqual( Array.from( Q.MLRAdjustTickStack( a, "S1", "1,0", true ).stacks.S1.orders ), [ "0,-1", "1,0" ], "twice" );
   assert.deepEqual( Array.from( Q.MLRAdjustTickStack( a, "S1", "1,0", false ).stacks.S1.orders ), [ "0,-1" ] );
   assert.equal( Q.MLRAdjustTickStack( a, "S2", "1,0", true ), a, "no stack there" );
   assert.equal( Q.MLRAdjustSetStack( a, "S1", null ).stacks, undefined, "removed" );
   assert.equal( Q.MLRAdjustToJSON( a ), text, "the adjust given" );
   const lattice = Lattice();
   assert.equal( Q.MLRAdjustStack( a, lattice, "S1" ), a.stacks.S1 );
   assert.equal( Q.MLRAdjustStack( a, Object.assign( {}, lattice, { surface: 2 } ), "S1" ), null, "its second surface has none" );
   assert.equal( Q.MLRAdjustStack( Q.MLRNewAdjust( {} ), lattice, "S1" ), null );
} );

Test( "one exposure's donut (MLRStackLattice()): the stack's size, edges and hole; what was measured on the smeared reflections is left out", () =>
{
   const L = Lattice( { interior: [ {} ], ownRings: {}, vaneLines: {}, vanes: null, gradients: [ 0.1 ] } );
   const g = Q.MLRStackLattice( L, { copies: ENTRY.copies, hole: [ 0.5, 0.04, 0.1, -0.05 ], outer: [ 1.02, 0.08 ], orders: [] } );
   const Near = ( a, b, what ) => assert.ok( Math.abs( a - b ) < 1e-9, what + ": " + a + " for " + b );
   Near( g.discRadius, 1.02*R, "radius" );
   Near( g.edgeWidth, 0.08*R, "edge" );
   Near( g.epsilon*g.discRadius, 0.5*R, "hole radius" );
   Near( g.holeEdgeWidth, 0.04*R, "hole edge" );
   Near( g.align["1,0"].hole[1]*g.discRadius, 0.1*R, "hole x" );
   Near( g.align["-2,1"].hole[2]*g.discRadius, -0.05*R, "hole y" );
   assert.ok( g.interior === null && g.ownRings === null && g.vaneLines === null );
   assert.ok( g.vanes === null && g.gradients === L.gradients, "the slopes stay" );
   assert.equal( L.discRadius, R, "the lattice given" );
   const filled = Q.MLRStackLattice( Lattice( { epsilon: 0 } ), ENTRY );
   assert.ok( filled.epsilon === 0 && filled.align === null, "a filled disc gets no hole" );
} );

// D299: the vanes of a telescope profile, and a spider in front of the hole
const ANGLES = [ 40, 129.5 ];
const PROFILE = Q.MLRAssumedVanes( ANGLES );
const SPIDER = { anglesDeg: ANGLES, width: 0.025, depth: 0.5, flank: 0, mode: "model", blur: 0, shift: { x: 0.06, y: -0.05 } };
const DONUT_VANES = { x: 0.06, y: -0.05, width: 0.025, depth: 0.5, blur: 0, measured: true };

Test( "a donut's vanes (D299, MLRStackVanes()): at the lattice's angles as the stack has them, else across the middle of its hole; none without vanes or a hole", () =>
{
   const hole = [ 0.5, 0.04, 0.1, -0.05 ];
   const Of = ( vanes, stack ) => Q.MLRStackLattice( Lattice( { vanes } ), Object.assign( {}, ENTRY, { hole, outer: [ 1.02, 0.08 ] }, stack || {} ) ).vanes;
   const Near = ( a, b, what ) => assert.ok( Math.abs( a - b ) < 1e-9, what + ": " + a + " for " + b );
   const own = Of( PROFILE, { vanes: DONUT_VANES } );
   assert.deepEqual( Array.from( own.anglesDeg ), ANGLES );
   Near( own.shift.x*1.02, 0.06, "x, in the fitted pattern's radii" );
   Near( own.shift.y*1.02, -0.05, "y" );
   Near( own.width*1.02, 0.025, "width" );
   assert.ok( own.depth === 0.5 && own.blur === 0 && own.assumed === undefined && own.source === "profile", JSON.stringify( own ) );
   const placed = Of( PROFILE );
   Near( placed.shift.x*1.02, 0.1, "the hole's x" );
   Near( placed.shift.y*1.02, -0.05, "the hole's y" );
   assert.ok( placed.assumed === true && placed.depth === 0.5 && placed.blur < PROFILE.blur/3, "far sharper than the one donut's: " + JSON.stringify( placed ) );
   assert.equal( Of( null, { vanes: DONUT_VANES } ), null, "no vanes at the lattice" );
   const mask = { anglesDeg: ANGLES, width: 0.025, mode: "mask" };
   assert.equal( Of( mask, { vanes: DONUT_VANES } ), mask );
   const filled = Q.MLRStackLattice( Lattice( { epsilon: 0, vanes: PROFILE } ), Object.assign( { vanes: DONUT_VANES }, ENTRY ) );
   assert.equal( filled.vanes, PROFILE, "a filled disc" );
   // drawn by hand, turned, moved and at another strength: the controls act on the donut's own
   const a = Adjust( { vanes: DONUT_VANES }, { handVanes: [ 10, 100 ], vaneAngle: 5, vaneStrength: 0.5, vaneMoveX: 13 } );
   const v = Q.MLRAdjustLattice( Lattice( { vanes: PROFILE } ), a, "S1", a.stacks.S1 ).vanes;
   assert.deepEqual( Array.from( v.anglesDeg ), [ 15, 105 ] );
   Near( v.depth, 0.25, "depth" );
   Near( v.shift.x, 0.06 + 13/R, "moved" );
} );

Test( "a donut's vanes in the adjust: kept through JSON, a bad value is an error, one without them is written as before", () =>
{
   const a = Adjust( { vanes: DONUT_VANES } );
   const text = Q.MLRAdjustToJSON( a );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text );
   assert.deepEqual( JSON.parse( text ).stacks.S1.vanes, DONUT_VANES );
   assert.ok( !Q.MLRAdjustToJSON( Adjust() ).includes( "vanes" ) && !Q.MLRAdjustToJSON( Adjust( { vanes: null } ) ).includes( "vanes" ) );
   assert.deepEqual( JSON.parse( Q.MLRAdjustToJSON( Q.MLRAdjustTickStack( a, "S1", "1,1", true ) ) ).stacks.S1.vanes, DONUT_VANES, "ticked" );
   const Bad = ( v, pattern ) => assert.throws( () => Adjust( { vanes: Object.assign( {}, DONUT_VANES, v ) } ), pattern );
   Bad( { depth: 1.1 }, /vanes\.depth/ );
   Bad( { x: "a" }, /vanes\.x/ );
   Bad( { width: null }, /vanes\.width/ );
   Bad( { angle: 3 }, /unknown field angle/ );
} );

// ----------------------------------------------------------------------------
// The drawing
// ----------------------------------------------------------------------------

/*
 * The middle of an order's disc: its light's centroid in the layer drawn
 * with that order alone.
 */
const C10 = { x: 1800 + 771, y: 1800 + 77 };
const Near10 = Q.MLRNewTile( Math.round( C10.x ) - 380, Math.round( C10.y ) - 380, 760, 760, 1 );

Test( "drawn (D296): a ticked reflection is the weighted sum of the sharp pattern at the three places, its light kept; an unticked one is bit-identical", () =>
{
   const L = Lattice();
   const single = Layer( L, null, Near10 );
   const stacked = Layer( L, Adjust(), Near10 );
   const sum = new Float64Array( single.length );
   for ( const p of PLACES )
   {
      const one = Layer( Sharp( p[0], p[1] ), null, Near10 );
      for ( let q = 0; q < sum.length; ++q )
         sum[q] += p[2]*one[q];
   }
   let light = 0;
   let light0 = 0;
   let worst = 0;
   let change = 0;
   for ( let q = 0; q < sum.length; ++q )
   {
      light += stacked[q];
      light0 += single[q];
      worst = Math.max( worst, Math.abs( stacked[q] - sum[q] ) );
      change = Math.max( change, Math.abs( stacked[q] - single[q] ) );
   }
   assert.ok( change > 0.2*0.004, "it changed: " + change );
   assert.ok( worst < 0.02*0.004, "against the sum drawn apart: " + worst );
   assert.ok( Math.abs( light/light0 - 1 ) < 0.01, "its light: " + light/light0 );
   // (-1,0) lies opposite and is not ticked
   const far = Q.MLRNewTile( 3600 - Near10.x0 - 760, 3600 - Near10.y0 - 760, 760, 760, 1 );
   assert.deepEqual( Buffer.from( Float64Array.from( Layer( L, Adjust(), far ) ).buffer ),
                     Buffer.from( Float64Array.from( Layer( L, null, far ) ).buffer ), "(-1,0)" );
} );

Test( "drawn (D299): every donut of a stacked reflection has the vanes, where they cross in it; the one donut's soft band is not that", () =>
{
   const L = Lattice( { vanes: PROFILE } );
   const Diff = ( a, b ) => a.reduce( ( s, v, q ) => Math.max( s, Math.abs( v - b[q] ) ), 0 );
   const stacked = Layer( L, Adjust( { vanes: DONUT_VANES } ), Near10 );
   const sum = new Float64Array( stacked.length );
   for ( const p of PLACES )
   {
      const one = Layer( Sharp( p[0], p[1], SPIDER ), null, Near10 );
      for ( let q = 0; q < sum.length; ++q )
         sum[q] += p[2]*one[q];
   }
   assert.ok( Diff( stacked, sum ) < 0.02*0.004, "against the sum drawn apart: " + Diff( stacked, sum ) );
   const plain = Layer( Lattice(), Adjust(), Near10 );
   assert.ok( Diff( stacked, plain ) > 0.15*0.004, "the shadows: " + Diff( stacked, plain ) );
   // strength 0, and a reflection's own vane value 0: none
   assert.deepEqual( Array.from( Layer( L, Adjust( { vanes: DONUT_VANES }, { vaneStrength: 0 } ), Near10 ) ), Array.from( plain ) );
   assert.deepEqual( Array.from( Layer( L, Adjust( { vanes: DONUT_VANES }, { reflections: { S1: { "1,0": { vane: 0 } } } } ), Near10 ) ), Array.from( plain ) );
   // the analysis measures no vane amount on several shadows at once
   const a = Adjust( { vanes: DONUT_VANES } );
   const items = Q.MLRReflItems( Q.MLRRemovalPlan( [ L ], N, N, 1, { adjust: a } ), { sources: [] }, a, 0 );
   assert.equal( Q.MLRReflVanesOf( items.find( r => r.key === "1,0" ) ), null );
} );

Test( "a place moves the pattern as another tilt of the reflector does: the outer reflections by more than the inner, along the line to the star", () =>
{
   const L = Lattice();
   const Centre = ( key, adjust ) => Q.MLRReflItems( Q.MLRRemovalPlan( [ L ], N, N, 1, { adjust } ), { sources: [] }, adjust, 0 ).find( r => r.key === key ).centres[0];
   const Moved = key =>
   {
      const at = Centre( key, Adjust( { copies: [ [ 50, 0, 0.5 ], [ -50, 0, 0.5 ] ], orders: [ key ] } ) );
      const was = Centre( key, Q.MLRNewAdjust( {} ) );
      return at.x - was.x;
   };
   const inner = Moved( "1,0" );
   const outer = Moved( "2,0" );
   const across = Moved( "0,2" );
   assert.ok( inner > 51 && inner < 53, "(1,0) " + inner );
   assert.ok( outer > 1.04*inner, "(2,0) " + outer );
   assert.ok( across > 50 && across < inner + 1.5, "(0,2), off to the side " + across );
} );

Test( "drawn: a stack with nothing ticked, or of another source, changes nothing; a pattern drawn at several places already takes none", () =>
{
   const Same = ( L, a, what ) => assert.deepEqual( Array.from( Layer( L, a, Near10 ) ), Array.from( Layer( L, null, Near10 ) ), what );
   Same( Lattice(), Adjust( { orders: [] } ), "nothing ticked" );
   Same( Lattice(), Q.MLRNewAdjust( { stacks: { S2: ENTRY } } ), "another source" );
   Same( Lattice( { copies: [ { dx: 30, dy: 0, weight: 0.4, phi: 0 } ] } ), Adjust(), "copies" );
} );

Test( "a pattern at two places (D333): their distance, and whether the donuts lie on each other", () =>
{
   const At = copies => Lattice( { copies } );
   assert.ok( Number.isNaN( Q.MLRStackCopiesApart( Lattice() ) ) && !Q.MLRStackCopiesClose( Lattice() ), "one place" );
   assert.ok( Number.isNaN( Q.MLRStackCopiesApart( null ) ) && !Q.MLRStackCopiesClose( At( [] ) ), "none" );
   assert.equal( Q.MLRStackCopiesApart( At( [ { dx: 30, dy: 40, weight: 0.4 } ] ) ), 50 );
   assert.equal( Q.MLRStackCopiesApart( At( [ { dx: 60, dy: 0, weight: 0.3 }, { dx: -60, dy: 0, weight: 0.3 } ] ) ), 120, "the two farthest" );
   assert.ok( Q.MLRStackCopiesClose( At( [ { dx: 0.49*R, dy: 0, weight: 0.4 } ] ) ), "under half a radius" );
   assert.ok( !Q.MLRStackCopiesClose( At( [ { dx: 0.51*R, dy: 0, weight: 0.4 } ] ) ), "over half a radius" );
} );

Test( "drawn: a reflection's own amount, move and rim act on its stacked donuts too", () =>
{
   const L = Lattice();
   const base = Layer( L, Adjust(), Near10 );
   const Own = e => Layer( L, Adjust( {}, { reflections: { S1: { "1,0": e } } } ), Near10 );
   const half = Own( { amount: 0.5 } );
   assert.ok( base.every( ( v, q ) => Math.abs( half[q] - 0.5*v ) < 1e-9 ), "amount" );
   const moved = Own( { nudge: [ 7, 0 ] } );
   const w = 760;
   let worst = 0;
   for ( let j = 0; j < w; ++j )
      for ( let i = 10; i < w; ++i )
         worst = Math.max( worst, Math.abs( moved[j*w + i] - base[j*w + i - 7] ) );
   assert.ok( worst < 1e-6, "moved: " + worst );
   assert.ok( Own( { rim: 0.5 } ).some( ( v, q ) => v > base[q] + 1e-5 ), "rim" );
} );

/*
 * The width of an edge, px: how far a profile across it takes from a quarter
 * to three quarters of its height, on the row through (1,0)'s middle.
 */
function Rise( layer, from, step )
{
   const row = Math.round( C10.y - Near10.y0 )*760 + Math.round( C10.x - Near10.x0 );
   const At = d => layer[row + from + step*d];
   const top = At( 0 );
   let a = -1;
   for ( let d = 0; d < 200; ++d )
   {
      if ( a < 0 && At( d ) < 0.75*top )
         a = d;
      if ( At( d ) < 0.25*top )
         return d - a;
   }
   return NaN;
}

Test( "blur (D300): a stacked reflection's edges, wider above 0 by up to a quarter of its radius, narrower below 0 down to hard ones; its light, place and size and the other reflections stay; no blur is bit-identical", () =>
{
   const L = Lattice();
   // one place, so that its edges can be read off
   const at = { copies: [ [ 0, 0, 0.5 ], [ 0, 0, 0.5 ] ] };
   const Own = ( b, entry, tile ) => Layer( L, Adjust( Object.assign( {}, at, entry || {} ), { reflections: { S1: { "1,0": { blur: b } } } } ), tile || Near10 );
   const base = Layer( L, Adjust( at ), Near10 );
   assert.deepEqual( Array.from( Own( 0 ) ), Array.from( base ), "0" );
   const Sum = a => a.reduce( ( s, v ) => s + v, 0 );
   // from the middle of the ring outwards, and inwards to the hole
   const mid = Math.round( 0.72*R );
   const Outer = a => Rise( a, mid, 1 );
   const Hole = a => Rise( a, mid, -1 );
   const soft = Own( 0.4 );
   const hard = Own( -1 );
   assert.ok( Math.abs( Outer( base ) - 7 ) <= 2 && Math.abs( Outer( soft ) - (7 + 0.5*0.1*R) ) <= 4 && Outer( hard ) <= 2,
              "outer: " + [ base, soft, hard ].map( Outer ).join( " " ) );
   assert.ok( Math.abs( Hole( base ) - 5 ) <= 2 && Math.abs( Hole( soft ) - (5 + 0.5*0.1*R) ) <= 4 && Hole( hard ) <= 2,
              "hole: " + [ base, soft, hard ].map( Hole ).join( " " ) );
   for ( const [ name, a ] of [ [ "soft", soft ], [ "hard", hard ] ] )
      assert.ok( Math.abs( Sum( a )/Sum( base ) - 1 ) < 0.01, name + ", its light: " + Sum( a )/Sum( base ) );
   // half way to hard: half the width
   assert.ok( Math.abs( Q.MLRStackBlurred( Q.MLRStackLattice( L, ENTRY ), -0.5 ).edgeWidth - 7 ) < 1e-9 );
   assert.ok( Math.abs( Q.MLRStackBlurred( Q.MLRStackLattice( L, ENTRY ), 1 ).holeEdgeWidth - (10 + 0.25*R) ) < 1e-9 );
   // the shadows that the image does not show lose their spread with the edges; those it shows have none
   const V = b => Q.MLRStackBlurred( Q.MLRStackLattice( Lattice( { vanes: PROFILE } ), ENTRY ), b ).vanes.blur;
   assert.ok( V( 0 ) > 0 && Math.abs( V( -0.5 ) - 0.5*V( 0 ) ) < 1e-12 && V( -1 ) === 0 && V( 0.5 ) === V( 0 ), "vanes" );
   // (0,-1), stacked too, without a blur of its own
   const C01 = Q.MLRNewTile( 1800 + 77 - 380, 1800 - 771 - 380, 760, 760, 1 );
   assert.deepEqual( Array.from( Own( 0.4, null, C01 ) ), Array.from( Layer( L, Adjust( at ), C01 ) ), "(0,-1)" );
   // not stacked: the value is kept and does nothing
   assert.deepEqual( Array.from( Own( 0.4, { orders: [ "0,-1" ] } ) ), Array.from( Layer( L, null, Near10 ) ), "not stacked" );
} );

Test( "blur (D300) in the adjust: kept through JSON, by hand only, out of range an error; the report says when it is not used; it is no reason to refit", () =>
{
   const a = Q.MLRAdjustSetReflection( Adjust(), "S1", "1,0", { blur: -0.35 }, "suggested" );
   const e = JSON.parse( Q.MLRAdjustToJSON( a ) ).reflections.S1["1,0"];
   assert.deepEqual( e, { blur: -0.35, by: { blur: "hand" } } );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustSetReflection( a, "S1", "1,0", { blur: 0 }, "hand" ) ), Q.MLRAdjustToJSON( Adjust() ), "back at 0: gone" );
   assert.throws( () => Q.MLRAdjustSetReflection( Adjust(), "S1", "1,0", { blur: 1.2 }, "hand" ), /blur = 1\.2 is outside/ );
   const Line = x => Q.MLRAdjustReflectionLines( x )[0];
   assert.equal( Line( a ), "S1 (1,0): blur -0.35 (by hand)" );
   assert.equal( Line( Q.MLRAdjustSetReflection( Adjust(), "S1", "1,1", { blur: 0.2 }, "hand" ) ),
                 "S1 (1,1): blur +0.20 (by hand; not used: not drawn stacked or with fitted edges)" );
   const rows = { rows: [ "1,0", "0,-1" ].map( key => ( { sourceId: "S1", key, stale: false } ) ) };
   Q.MLRAnalysisMarkStale( rows, Adjust(), a );
   assert.deepEqual( rows.rows.map( r => r.stale ), [ true, false ] );
   const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
   assert.equal( F.MLRRefitKey( F.MLRNewAdjust( JSON.parse( Q.MLRAdjustToJSON( a ) ) ) ), F.MLRRefitKey( F.MLRNewAdjust( {} ) ) );
} );

Test( "the outline and the analysis's items (D296): every place outlined, the centre at their mean; the items carry the places", () =>
{
   const L = Lattice();
   const Plan = a => Q.MLRRemovalPlan( [ L ], N, N, 1, { adjust: a } );
   const tile = Q.MLRNewTile( 0, 0, 900, 900, 4 );
   const one = Q.MLROutlineMap( Plan( Q.MLRNewAdjust( {} ) ), tile );
   const three = Q.MLROutlineMap( Plan( Adjust() ), tile );
   assert.equal( three.centres.length, one.centres.length, "one centre per reflection" );
   const At = ( o, m, n ) => o.centres.find( c => c.m === m && c.n === n );
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, -1 ], [ -1, 0 ] ] )
      assert.ok( Math.hypot( At( one, m, n ).x - At( three, m, n ).x, At( one, m, n ).y - At( three, m, n ).y ) < 1.5, m + "," + n );
   const Count = o => o.edges.reduce( ( s, v ) => s + ((v !== 0) ? 1 : 0), 0 );
   // two of the 20 reflections in the frame have three outlines
   assert.ok( Count( three ) > Count( one ) + 1500, Count( three ) + " outline samples for " + Count( one ) );
   const items = Q.MLRReflItems( Plan( Adjust() ), { sources: [] }, Adjust(), 0 );
   const Item = key => items.find( r => r.key === key );
   assert.equal( Item( "1,0" ).centres.length, 3 );
   assert.equal( Item( "-1,0" ).centres.length, 1 );
} );

// ----------------------------------------------------------------------------
// The search
// ----------------------------------------------------------------------------

/*
 * The largest distance (px) and the largest difference in share between the
 * found places and the scene's, each matched to its nearest.
 */
function Errors( stack )
{
   let far = 0;
   let share = 0;
   for ( const p of PLACES )
   {
      const c = stack.copies.slice().sort( ( a, b ) => Math.hypot( a[0] - p[0], a[1] - p[1] ) - Math.hypot( b[0] - p[0], b[1] - p[1] ) )[0];
      far = Math.max( far, Math.hypot( c[0] - p[0], c[1] - p[1] ) );
      share = Math.max( share, Math.abs( c[2] - p[2] ) );
   }
   return { far, share };
}

const LOG = { mixed: true, groups: [ { turn: 0, count: 40, share: 0.40 }, { turn: 180, count: 60, share: 0.60 } ] };

Test( "found (D297): three places, their shares, one exposure's edges and hole; the ticked reflections leave less; the log's amounts agree; what Analyse set on one donut's edges is dropped", () =>
{
   const sc = Cached( "stack", { seed: 77 } );
   const suggested = Q.MLRAdjustSetReflection( Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { soft: 0.05 }, "suggested" ),
                                               "S1", "0,-1", { soft: 0.05, amount: 1.05 }, "hand" );
   const before = Q.MLRAdjustToJSON( suggested );
   const found = Q.MLRFitStack( sc.maps, sc.result, suggested, { stacking: LOG } );
   assert.ok( found.found, found.reason + " " + JSON.stringify( found.tests ) );
   assert.equal( found.key, "S1" );
   const e = Errors( found.stack );
   console.log( "      " + found.stack.copies.map( c => c.join( " " ) ).join( "; " ) + "; off by " + e.far.toFixed( 1 ) + " px, " +
                e.share.toFixed( 3 ) + "; hole " + found.stack.hole.join( " " ) + ", outer " + found.stack.outer.join( " " ) + "; gain " +
                found.tests.gain.toFixed( 0 ) + ", turned " + found.tests.turned.map( v => v.toFixed( 0 ) ).join( " " ) );
   assert.ok( found.stack.copies.length === 3 && e.far <= 6 && e.share <= 0.06, JSON.stringify( found.stack ) );
   assert.ok( Math.abs( found.stack.hole[0] - EPS ) <= 0.02 && Math.abs( found.stack.outer[0] - 1 ) <= 0.02, "size" );
   assert.ok( found.stack.outer[1]*R <= 28 && found.stack.hole[1]*R <= 24, "sharper than the one donut's 75 px" );
   assert.ok( found.tests.turned.every( v => v < found.tests.gain/3 ), "turned places do not fit" );
   assert.ok( found.stack.orders.length >= 0.7*found.rows.length, found.stack.orders.length + " of " + found.rows.length );
   assert.ok( found.log !== null && found.log.agrees, JSON.stringify( found.log ) );
   assert.equal( Q.MLRAdjustToJSON( suggested ), before, "the adjust given" );
   const a = Q.MLRApplyStack( suggested, found, sc.result );
   assert.equal( a.reflections.S1["1,0"], undefined, "the suggested edge value is gone" );
   assert.equal( a.reflections.S1["0,-1"].soft, 0.05, "the one set by hand stays" );
   assert.match( Q.MLRStackText( found ), /^Stacked reflections found: each reflection lies at 3 places, up to \d+ px apart \(\d+ %, \d+ %, \d+ % of the light\)\. \d+ of 24 measured reflections are now drawn so\. .* agree with these amounts\.$/ );
   // what is left at the ticked reflections, measured by Analyse
   const Left = adjust => Q.MLRAnalyseReflections( sc.maps, sc.result, adjust, { ref: 0 } );
   const one = Left( Q.MLRNewAdjust( {} ) );
   const three = Left( Q.MLRNewAdjust( { stacks: { S1: found.stack } } ) );
   const Sum = an => found.stack.orders.reduce( ( s, o ) => s + an.rows.find( r => r.key === o ).scores.edge, 0 );
   console.log( "      edges left, summed over the ticked reflections: " + Sum( one ).toFixed( 1 ) + " to " + Sum( three ).toFixed( 1 ) );
   assert.ok( Sum( three ) < 0.6*Sum( one ), Sum( three ) + " of " + Sum( one ) );
}, { slow: true } );

Test( "found with vanes (D299): at the profile's angles, where they cross in the donuts and how dark they are; without the angles none", () =>
{
   const sc = Cached( "vanes", { seed: 78, vanes: SPIDER, lattice: { vanes: PROFILE } } );
   const found = Q.MLRFitStack( sc.maps, sc.result, Q.MLRNewAdjust( {} ), {} );
   assert.ok( found.found, found.reason );
   const v = found.stack.vanes;
   console.log( "      crossing " + (v.x*R).toFixed( 1 ) + ", " + (v.y*R).toFixed( 1 ) + " px (" + SPIDER.shift.x*R + ", " + SPIDER.shift.y*R + "), depth " + v.depth +
                " (0.5), z " + found.vanes.z.toFixed( 1 ) );
   assert.ok( v.measured && Math.hypot( v.x - SPIDER.shift.x, v.y - SPIDER.shift.y )*R <= 5, JSON.stringify( v ) );
   assert.ok( Math.abs( v.depth - 0.5 ) <= 0.12, "depth " + v.depth );
   assert.match( Q.MLRStackText( found ), / The vanes \(40\.0° and 129\.5°\) are drawn in every donut, crossing \d+ px from its middle and \d+ % dark, as measured in this image\./ );
   const L = sc.result.lattices[0];
   const a = Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, sc.result );
   assert.match( Q.MLRStackVaneLine( L, a ), /^Vane shadows at 40\.0° and 129\.5° \(telescope profile\)\. In the \d+ stacked reflections every donut has its own, crossing \d+ px from the middle of the donut, \d+ % dark, as measured in this image\. In the others they are drawn soft\./ );
   assert.match( Q.MLRAdjustStackLines( a )[0], /; vanes measured, crossing at \(0\.\d+, -0\.\d+\) radii, depth 0\.\d+; drawn so/ );
   // the same image without angles: no vanes, and the way to them
   const bare = Object.assign( {}, L, { vanes: null } );
   const none = Q.MLRFitStack( sc.maps, Object.assign( {}, sc.result, { lattices: [ bare ], sources: [ Object.assign( {}, sc.result.sources[0], { lattices: [ bare ] } ) ] } ),
                               Q.MLRNewAdjust( {} ), {} );
   assert.ok( none.found && none.stack.vanes === undefined && none.vanes === null, none.reason );
   assert.match( Q.MLRStackText( none ), /No vanes are drawn: their angles are not known/ );
}, { slow: true } );

Test( "found with a profile's vanes that the image does not show (D299): drawn all the same, across the donuts' holes, and said not to show", () =>
{
   const sc = Cached( "stack", { seed: 77 } );
   const L = Object.assign( {}, sc.result.lattices[0], { vanes: PROFILE } );
   const result = Object.assign( {}, sc.result, { lattices: [ L ], sources: [ Object.assign( {}, sc.result.sources[0], { lattices: [ L ] } ) ] } );
   const found = Q.MLRFitStack( sc.maps, result, Q.MLRNewAdjust( {} ), {} );
   assert.ok( found.found, found.reason );
   const v = found.stack.vanes;
   console.log( "      " + JSON.stringify( v ) + ", z " + found.vanes.z.toFixed( 1 ) );
   assert.ok( !v.measured && v.depth >= 0.2 && v.blur > 0, JSON.stringify( v ) );
   assert.ok( Math.hypot( v.x - found.stack.hole[2], v.y - found.stack.hole[3] ) <= 0.06, "near the hole's middle" );
   assert.match( Q.MLRStackText( found ), /are drawn in every donut, crossing in its hole: this image does not show them clearly\./ );
   assert.match( Q.MLRStackVaneLine( L, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, result ) ), /: this image does not show them clearly, so they cross in the donut's hole\./ );
}, { slow: true } );

for ( const [ seed, edgeWidth ] of [ [ 5, 16 ], [ 6, 40 ] ] )
   Test( "not found (D297): exposures at one place, seed " + seed + ", fitted with an edge of " + edgeWidth + " px (theirs is 14); the sentence says " +
         "why and the adjust stays the same", () =>
   {
      const sc = Cached( "one" + seed, { seed, places: [ [ 0, 0, 1 ] ], lattice: { edgeWidth } } );
      const found = Q.MLRFitStack( sc.maps, sc.result, Q.MLRNewAdjust( {} ), {} );
      assert.ok( !found.found && found.stack === null, JSON.stringify( found ) );
      assert.match( Q.MLRStackText( found ), /^No stacked reflections: one place fits/ );
      const a = Q.MLRNewAdjust( {} );
      assert.equal( Q.MLRApplyStack( a, found, sc.result ), a );
   }, { slow: true } );

Test( "not looked for: no pattern, a pattern at several places already, too few reflections, nothing removed", () =>
{
   const sc = Cached( "one5", { seed: 5, places: [ [ 0, 0, 1 ] ], lattice: { edgeWidth: 16 } } );
   const Reason = ( lattice, adjust, options ) =>
   {
      const L = Object.assign( {}, sc.result.lattices[0], lattice );
      const result = Object.assign( {}, sc.result, { lattices: [ L ], sources: [ Object.assign( {}, sc.result.sources[0], { lattices: [ L ] } ) ] } );
      const f = Q.MLRFitStack( sc.maps, result, adjust || Q.MLRNewAdjust( {} ), options || {} );
      assert.equal( f.found, false );
      return f.reason;
   };
   assert.match( Reason( { accepted: false } ), /no pattern/ );
   assert.match( Reason( {}, null, { key: "S9" } ), /no pattern/ );
   assert.match( Reason( { copies: [ { dx: 30, dy: 0, weight: 0.4, phi: 0 } ] } ), /already drawn at 2 places/ );
   assert.match( Reason( { maxOrder: 1, perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( [ 0.004, 0 ] ) } ] } ),
                 /Only 4 reflections/ );
   assert.match( Reason( {}, Q.MLRNewAdjust( { latticeAmount: 0 } ) ), /amount/ );
}, { slow: true } );

Test( "the log's two orientations (MLRStackAgainstLog()): the places split into its shares, or not; none with one orientation or without a log", () =>
{
   const Log = ( a, b ) => ( { mixed: true, groups: [ { turn: 0, share: a }, { turn: 180, share: b } ] } );
   assert.equal( Q.MLRStackAgainstLog( ENTRY, Log( 0.32, 0.68 ) ).agrees, true, "0.30 and 0.70" );
   assert.equal( Q.MLRStackAgainstLog( ENTRY, Log( 0.10, 0.90 ) ).agrees, false );
   // D468: how far off, for the looser rule of faint patterns
   assert.ok( Math.abs( Q.MLRStackAgainstLog( ENTRY, Log( 0.32, 0.68 ) ).off - 0.02 ) < 0.005 );
   assert.equal( Q.MLRStackAgainstLog( ENTRY, null ), null );
   assert.equal( Q.MLRStackAgainstLog( ENTRY, { mixed: false, groups: [ { turn: 0, share: 1 } ] } ), null );
} );

// ----------------------------------------------------------------------------
// Kept, stale, hinted, told
// ----------------------------------------------------------------------------

Test( "a new fit (D296): the stack is kept, re-keyed, where the pattern is found on the same place and size; dropped with a note where it moved by more than 2 % of a reflection's radius", () =>
{
   const Result = ( id, dx, r ) =>
   {
      const L = Lattice( { sourceId: id, discRadius: r, patternCentre: { x: 1800 + dx, y: 1800 } } );
      return { sources: [ { id, x: 1800, y: 1800, lattices: [ L ], ghosts: [] } ], lattices: [ L ] };
   };
   const a = Adjust( {}, { reflections: { S1: { "1,0": { amount: 1.2 } } } } );
   const saved = P.MLRSourceFingerprints( Result( "S1", 0, R ), a );
   assert.ok( P.MLRSourceFingerprints( Result( "S1", 0, R ), Adjust() ).S1 !== undefined, "a stack alone is reason enough" );
   const Keep = ( result, s ) => P.MLRAdjustKeepReflections( a, s, result, 2 );
   const same = Keep( Result( "S1", 1, R ), saved );
   assert.equal( Q.MLRAdjustToJSON( same.adjust ), Q.MLRAdjustToJSON( a ) );
   assert.equal( same.notes.length, 0, same.notes.join() );
   assert.deepEqual( Object.keys( Keep( Result( "S3", 1, R ), saved ).adjust.stacks ), [ "S3" ], "re-keyed" );
   for ( const [ what, result ] of [ [ "moved", Result( "S1", 9, R ) ], [ "resized", Result( "S1", 0, 1.04*R ) ] ] )
   {
      const k = Keep( result, saved );
      assert.equal( k.adjust.stacks, undefined, what );
      assert.ok( k.adjust.reflections.S1 !== undefined, what + ": the other values have the wider match" );
      assert.ok( k.notes.some( n => /stacked reflections of S1 were dropped/.test( n ) ), what + ": " + k.notes.join() );
   }
   assert.ok( Keep( Result( "S1", 0, R ), null ).adjust.stacks !== undefined, "nothing to check against" );
} );

/*
 * The fitted edges of one donut (D306) as Fit edges leaves them.
 */
const EDGES = { copies: [ [ 0, 0, 1 ] ], hole: [ EPS, 0.05, 0, 0 ], outer: [ 1.02, 0.05 ], orders: [ "0,-1", "1,0" ],
                edges: { centre: [ 0, 0 ], orders: { "1,0": [ 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0 ] } } };

Test( "a new fit (D348): fitted edges are kept and dropped as a stack is, the note names them; nothing is said when they are fitted again right after it; dropped too where the pattern is now drawn at two places", () =>
{
   const Result = ( dx, copies ) =>
   {
      const L = Lattice( { patternCentre: { x: 1800 + dx, y: 1800 }, copies } );
      return { sources: [ { id: "S1", x: 1800, y: 1800, lattices: [ L ], ghosts: [] } ], lattices: [ L ] };
   };
   const two = [ { dx: 60, dy: 0, weight: 0.5, phi: 0 } ];
   const a = Q.MLRNewAdjust( { stacks: { S1: EDGES } } );
   const saved = P.MLRSourceFingerprints( Result( 0 ), a );
   const Keep = ( adjust, result, refit ) => P.MLRAdjustKeepReflections( adjust, saved, result, 2, refit );
   assert.equal( Q.MLRAdjustToJSON( Keep( a, Result( 1 ) ).adjust ), Q.MLRAdjustToJSON( a ) );
   const moved = Keep( a, Result( 9 ) );
   assert.ok( moved.adjust.stacks === undefined && moved.notes.join() === "the fitted edges of S1 were dropped: the pattern moved. Fit edges finds them again", moved.notes.join() );
   const again = Keep( a, Result( 9 ), true );
   assert.ok( again.adjust.stacks === undefined && again.notes.length === 0, again.notes.join() );
   assert.equal( Keep( a, Result( 0, two ), true ).adjust.stacks, undefined, "two places" );
   // a stack found on request: said in both cases, and kept at two places
   const s = Adjust();
   assert.ok( /stacked reflections of S1 were dropped/.test( Keep( s, Result( 9 ), true ).notes.join() ) );
   assert.ok( Keep( s, Result( 0, two ), true ).adjust.stacks !== undefined );
} );

Test( "the fit after a detection (D348): every pattern that is removed and drawn at one place; with settings loaded, only those without their own, less the ones taken away by hand; none for an older icon without fitted edges", () =>
{
   const Pattern = ( id, more ) => Lattice( Object.assign( { id: "L" + id, sourceId: id }, more || {} ) );
   const Result = ( ...lattices ) => ( { sources: lattices.map( L => ( { id: L.sourceId, x: 1800, y: 1800, lattices: [ L ], ghosts: [] } ) ), lattices } );
   const two = [ { dx: 60, dy: 0, weight: 0.5, phi: 0 } ];
   const r = Result( Pattern( "S1" ), Pattern( "S2" ), Pattern( "S3", { copies: two } ), Pattern( "S4", { accepted: false } ) );
   const plain = Q.MLRNewAdjust( {} );
   const Keys = ( adjust, given ) => Array.from( Q.MLRAutoEdgesKeys( r, adjust, given ) );
   assert.deepEqual( Keys( plain, null ), [ "S1", "S2" ] );
   assert.deepEqual( Array.from( Q.MLRAutoEdgesKeys( Result( Pattern( "S4", { accepted: false } ) ), plain, null ) ), [], "nothing removed" );
   const own = Q.MLRNewAdjust( { stacks: { S1: EDGES } } );
   assert.deepEqual( Keys( own, null ), [ "S1", "S2" ], "a detection again: all of them" );
   // loaded: by this version, an older one with and without fitted edges
   assert.deepEqual( Keys( own, { adjust: own, edges: { not: [] } } ), [ "S2" ] );
   assert.deepEqual( Keys( own, { adjust: own, edges: { not: [ "S2" ] } } ), [] );
   assert.deepEqual( Keys( plain, { adjust: plain, edges: { not: [] } } ), [ "S1", "S2" ] );
   assert.deepEqual( Keys( own, { adjust: own, edges: null } ), [ "S2" ], "older, with them" );
   assert.deepEqual( Keys( plain, { adjust: own, edges: null } ), [ "S1", "S2" ], "older, dropped: the pattern moved" );
   assert.deepEqual( Keys( plain, { adjust: plain, edges: null } ), [], "older, without" );
   assert.deepEqual( Keys( Adjust(), { adjust: Adjust(), edges: null } ), [], "older, a stack without fitted edges" );
   assert.deepEqual( Keys( Adjust(), { adjust: Adjust(), edges: { not: [] } } ), [ "S2" ], "a loaded stack stays as saved" );
} );

Test( "without its fitted edges (D348): a pattern is drawn as before the fit: nothing left of a single donut's, the stack alone of a stack's; the adjust given is not touched", () =>
{
   const a = Q.MLRNewAdjust( { latticeAmount: 0.9, stacks: { S1: EDGES, S2: Object.assign( {}, ENTRY, { edges: EDGES.edges } ), S3: ENTRY } } );
   const text = Q.MLRAdjustToJSON( a );
   const one = Q.MLRAdjustWithoutFittedEdges( a, "S1" );
   assert.ok( one.stacks.S1 === undefined && one.stacks.S2.edges !== undefined && one.latticeAmount === 0.9 );
   const stack = Q.MLRAdjustWithoutFittedEdges( a, "S2" );
   assert.ok( stack.stacks.S1.edges !== undefined && stack.stacks.S2.edges === undefined && stack.stacks.S2.copies.length === 3 );
   for ( const key of [ "S3", "S4" ] )
      assert.equal( Q.MLRAdjustWithoutFittedEdges( a, key ), a, key );
   assert.equal( Q.MLRAdjustWithoutFittedEdges( Q.MLRAdjustWithoutFittedEdges( Q.MLRNewAdjust( { stacks: { S1: EDGES } } ), "S1" ), "S1" ).stacks, undefined );
   assert.equal( Q.MLRAdjustToJSON( a ), text );
} );

Test( "an analysis (D297): only the reflections drawn another way turn stale; the brightness refit does not depend on a stack", () =>
{
   const Rows = () => ( { rows: [ "1,0", "0,-1", "1,1" ].map( key => ( { sourceId: "S1", key, stale: false } ) ) } );
   const plain = Q.MLRNewAdjust( {} );
   const Stale = ( a, b ) =>
   {
      const an = Rows();
      Q.MLRAnalysisMarkStale( an, a, b );
      return an.rows.filter( r => r.stale ).map( r => r.key );
   };
   assert.deepEqual( Stale( plain, Adjust() ), [ "1,0", "0,-1" ] );
   assert.deepEqual( Stale( Adjust(), Q.MLRAdjustTickStack( Adjust(), "S1", "1,1", true ) ), [ "1,1" ] );
   assert.deepEqual( Stale( Adjust(), Adjust( { outer: [ 1.01, 0.05 ] } ) ), [ "1,0", "0,-1" ] );
   assert.deepEqual( Stale( Adjust(), Adjust() ), [] );
   const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
   assert.equal( F.MLRRefitKey( F.MLRNewAdjust( JSON.parse( Q.MLRAdjustToJSON( Adjust() ) ) ) ), F.MLRRefitKey( F.MLRNewAdjust( {} ) ) );
} );

Test( "the hint and the report lines (D297): only with a log of two orientations, a pattern at one place, and no search yet", () =>
{
   const L = Lattice();
   const result = { sources: [], lattices: [ L ] };
   const plain = Q.MLRNewAdjust( {} );
   assert.match( Q.MLRStackHint( LOG, result, plain, [] ), /two camera orientations \(40 %, 60 % of the light\).*Find stacked reflections/ );
   assert.match( Q.MLRStackHint( LOG, result, plain, [], true ), /Find stacked reflections measures them in the exposures themselves, which are on this computer\.$/, "D431" );
   assert.equal( Q.MLRStackHint( LOG, result, plain, [ "S1" ] ), "", "searched" );
   assert.equal( Q.MLRStackHint( LOG, result, Adjust(), [] ), "", "found" );
   assert.equal( Q.MLRStackHint( undefined, result, plain, [] ), "", "no log" );
   assert.equal( Q.MLRStackHint( { mixed: false, groups: [ { turn: 0, share: 1 } ] }, result, plain, [] ), "" );
   assert.equal( Q.MLRStackHint( LOG, { lattices: [ Lattice( { copies: [ { dx: 1, dy: 0, weight: 0.4 } ] } ) ] }, plain, [] ), "", "several places" );
   assert.equal( Q.MLRAdjustStackLines( plain ).length, 0 );
   assert.deepEqual( Array.from( Q.MLRAdjustStackLines( Adjust() ) ),
                     [ "S1 stacked reflections: 3 places, (+26, -15) px at 40 %, (+3, +27) px at 30 %, (-38, -7) px at 30 %; drawn so: (0,-1) (1,0)" ] );
} );
