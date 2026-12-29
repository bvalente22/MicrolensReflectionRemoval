// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRInteriorFeet.test.js - Released 2026-12-02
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
 * M11d phase B (design 7.26 "The edge feet", D110; 9.1 revision 8.12):
 * feetTriple, feetNull, feetFew and analysisFeet, on the interior stage
 * alone (MLRSyntheticStageScene()). In a file of their own so that the
 * suite's jobs run them beside the other interior tests.
 *
 * feetTriple's scene: the truth is the sum of R14's three positions of
 * IC2220's master (their offsets scaled by 0.25 to the scene's 300 px disc,
 * weights 0.39 : 0.29 : 0.32), each disc with a sharp edge and a tail of
 * 0.6 exp( d/10 px ) on both edges (light beyond the edge, as R27 found on
 * IC2220); the lattice handed to the stage has one 40 px ramp. A halo
 * whose third harmonic about the star the background cannot draw makes the
 * background under the discs uncertain (0.36 and 0.30 of their
 * brightness), so the pattern is refused, as on IC2220.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const I = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const Rf = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;

const ORDERS = [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ], [ 1, 1 ], [ -1, 1 ], [ 1, -1 ], [ -1, -1 ] ];

/*
 * The feetTriple scene (see the file header); extra overrides the spec.
 */
function TripleSpec( extra )
{
   const cps = [ { dx: -172, dy: 40, weight: 0.39 }, { dx: -75, dy: 30, weight: 0.29 }, { dx: -90, dy: 83, weight: 0.32 } ];
   let mx = 0;
   let my = 0;
   for ( const c of cps )
   {
      mx += c.weight*c.dx;
      my += c.weight*c.dy;
   }
   const star = (extra !== undefined && extra.starAt !== undefined) ? extra.starAt : { x: 1800, y: 1400 };
   return Object.assign( {
      seed: 3, noise: 0.02, edgeWidth: 40, truthEdgeWidth: 4, truthTail: { tau: 0.6, L: 10 }, warped: false,
      copies: cps.map( c => ( { dx: 0.25*(c.dx - mx), dy: 0.25*(c.dy - my), weight: c.weight } ) ),
      skyAt: ( x, y ) =>
      {
         const r = Math.max( 300, Math.hypot( x - star.x, y - star.y ) );
         return 0.4*Math.pow( 810/r, 0.5 )*(1 + Math.cos( 3*Math.atan2( y - star.y, x - star.x ) + 0.7 ));
      } }, extra || {} );
}

function StageFit( spec, options )
{
   const sc = S.MLRSyntheticStageScene( spec );
   I.MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, Object.assign( { ref: 0 }, options || {} ) );
   return sc;
}

function Layer( sc, lattice )
{
   const plan = I.MLRRemovalPlan( [ lattice || sc.lattice ], sc.maps.fullWidth, sc.maps.fullHeight, 1, {} );
   return { plan, model: I.MLRRenderLatticeLayer( plan, sc.tile )[0] };
}

/*
 * The model's mean error against the truth in the skirt (1 < rho <= 1 +
 * room) and the hole's foot (eps - room <= rho < eps), in % of the disc's
 * body, mean over the first orders and diagonals; and the largest model
 * value inside the hole beyond the room (and one cell).
 */
function FootErrors( sc, model )
{
   const plan = I.MLRRemovalPlan( [ sc.lattice ], sc.maps.fullWidth, sc.maps.fullHeight, 1, {} );
   const it = plan.items[0];
   const g = it.geometry;
   const px = I.MLRInteriorReachPx( g, I.MLRInteriorReach( g, {} ), sc.maps.factor );
   const fo = px.outer/g.R0;
   const fh = px.hole/g.R0;
   const eps = g.epsilon;
   const buf = I.MLRNewCaptureBuffers( sc.maps.width*sc.maps.height );
   let skirt = 0;
   let hole = 0;
   let deep = 0;
   for ( const [ m, n ] of ORDERS )
   {
      const cells = I.MLRInteriorRingCells( sc.tile, it, m, n, buf, fo + 0.1 );
      const z = { s: 0, cs: 0, h: 0, ch: 0, b: 0, cb: 0 };
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const q = cells.q[t];
         const rho = cells.rho[t];
         const e = model[q] - sc.truth.data[q];
         if ( rho > 1 && rho <= 1 + fo )
         {
            z.s += e;
            ++z.cs;
         }
         if ( rho < eps && rho >= eps - fh )
         {
            z.h += e;
            ++z.ch;
         }
         if ( rho > eps + 0.1 && rho < 0.9 )
         {
            z.b += sc.truth.data[q];
            ++z.cb;
         }
         if ( rho < eps - fh - sc.maps.factor/g.R0 )
            deep = Math.max( deep, Math.abs( model[q] ) );
      }
      skirt += 100*z.s/z.cs/(z.b/z.cb)/ORDERS.length;
      hole += 100*z.h/z.ch/(z.b/z.cb)/ORDERS.length;
   }
   return { skirt, hole, deep, fo, fh, it };
}

Test( "feetTriple (hard): three positions summed, the background uncertain: the pattern refused, the feet kept on both edges and right", () =>
{
   const sc = StageFit( TripleSpec() );
   const L = sc.lattice;
   for ( const c of L.interiorClasses )
   {
      assert.ok( /uncertain by/.test( c.reason ), c.key + ": the pattern is refused for the background: " + c.reason );
      assert.equal( c.candidate, "feet", c.key );
      assert.equal( c.used, false, c.key + " is not a pattern" );
   }
   assert.ok( L.interior !== null && L.interior.feet !== undefined, "the interior is set without a pattern" );
   assert.ok( L.interior.feet.outer.kept && L.interior.feet.hole.kept, JSON.stringify( L.interiorFeet ) );
   for ( const [ m, n ] of ORDERS )
      assert.ok( L.interior.orders[m + "," + n].feet === true && L.interior.orders[m + "," + n].harmonics === 1, m + "," + n );
   const withFeet = FootErrors( sc, Layer( sc ).model );
   // as before this revision (MLRRegressionOptions( "m11c" )): the ramp
   const old = StageFit( TripleSpec(), I.MLRRegressionOptions( "m11c", { ref: 0 } ) );
   assert.ok( old.lattice.interior === null && old.lattice.interiorFeet === undefined, "m11c: no feet" );
   const asBuilt = FootErrors( old, Layer( old ).model );
   const text = "skirt " + asBuilt.skirt.toFixed( 2 ) + " -> " + withFeet.skirt.toFixed( 2 ) + " %, hole foot " +
                asBuilt.hole.toFixed( 2 ) + " -> " + withFeet.hole.toFixed( 2 ) + " %";
   console.log( "      " + text + "; feet " + L.interiorFeet.outer.ratio.toFixed( 3 ) + " / " + L.interiorFeet.hole.ratio.toFixed( 3 ) );
   assert.ok( Math.abs( asBuilt.skirt ) >= 6 && Math.abs( asBuilt.hole ) >= 6, "as built: " + text );
   assert.ok( Math.abs( withFeet.skirt ) <= 3 && Math.abs( withFeet.hole ) <= 3, "with the feet: " + text );
   assert.ok( withFeet.deep === 0, "nothing inside the hole beyond the room: " + withFeet.deep );
   // the lit side beyond one hat step: the ramp (the lattice with interior
   // null draws the ramp)
   const ramp = Layer( sc, Object.assign( {}, L, { interior: null } ) ).model;
   const model = Layer( sc ).model;
   const step = L.interior.orders["1,0"].step;
   const eps = withFeet.it.geometry.epsilon;
   const buf = I.MLRNewCaptureBuffers( sc.maps.width*sc.maps.height );
   let worst = 0;
   for ( const [ m, n ] of ORDERS )
   {
      const cells = I.MLRInteriorRingCells( sc.tile, withFeet.it, m, n, buf, 0 );
      for ( let t = 0; t < cells.q.length; ++t )
         if ( cells.rho[t] > eps + 2*step && cells.rho[t] < 1 - 2*step )
            worst = Math.max( worst, Math.abs( model[cells.q[t]] - ramp[cells.q[t]] ) );
   }
   assert.ok( worst <= 1e-6, "the lit side beyond one hat step: " + worst );
}, { slow: true } );

Test( "feet, one edge kept: the edge whose feet are refused is drawn as the ramp exactly (no room there)", () =>
{
   // a shorter tail and a steeper halo: the hole's feet pass, the outer's not
   const star = { x: 1800, y: 1400 };
   const sc = StageFit( TripleSpec( { truthTail: { tau: 0.3, L: 12 }, skyAt: ( x, y ) =>
   {
      const r = Math.max( 300, Math.hypot( x - star.x, y - star.y ) );
      return 0.6*Math.pow( 810/r, 2 )*(1 + Math.cos( 3*Math.atan2( y - star.y, x - star.x ) + 0.7 ));
   } } ) );
   const F = sc.lattice.interiorFeet;
   assert.ok( F.hole.kept && !F.outer.kept, JSON.stringify( { outer: F.outer.reason, hole: F.hole.reason } ) );
   const tpl = sc.lattice.interior.orders["1,0"];
   assert.ok( tpl.feet === true && tpl.reach !== undefined && tpl.reach.outer === 1 && tpl.reach.hole > 1, JSON.stringify( tpl.reach ) );
   const model = Layer( sc ).model;
   const ramp = Layer( sc, Object.assign( {}, sc.lattice, { interior: null } ) ).model;
   const it = Layer( sc ).plan.items[0];
   const buf = I.MLRNewCaptureBuffers( sc.maps.width*sc.maps.height );
   let worst = 0;
   let changed = 0;
   for ( const [ m, n ] of ORDERS )
   {
      const cells = I.MLRInteriorRingCells( sc.tile, it, m, n, buf, 0.2 );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const d = Math.abs( model[cells.q[t]] - ramp[cells.q[t]] );
         if ( cells.rho[t] > it.geometry.epsilon + 2*tpl.step )
            worst = Math.max( worst, d );
         else if ( d > 1e-3 )
            ++changed;
      }
   }
   assert.ok( worst <= 1e-6, "the outer edge and the lit side: " + worst );
   assert.ok( changed > 100, "the hole's feet are drawn: " + changed + " cells" );
}, { slow: true } );

Test( "feetNull: a ramp-drawn lattice keeps no feet; with a smooth blob under one disc's rim none are kept and no model changes", () =>
{
   const spec = { seed: 6, noise: 0.02, edgeWidth: 16, maxOrder: 2, warped: false };
   const plain = StageFit( spec );
   const F = plain.lattice.interiorFeet;
   assert.ok( F !== undefined && F.outer.tried && F.outer.discs >= 6, "the feet were tried: " + JSON.stringify( F ) );
   assert.ok( !F.outer.kept && !F.hole.kept, JSON.stringify( F ) );
   assert.equal( plain.lattice.interior, null );
   // a blob of sigma 0.5 radii, half the disc's brightness, at the (1,0)
   // disc's outer rim
   const o = I.MLRInteriorDiscCentre( plain.star, I.MLRLatticeGeometry( plain.lattice ), 1, 0 );
   const bx = o.x + 300;
   const by = o.y;
   const blob = StageFit( Object.assign( {}, spec, { skyAt: ( x, y ) => 0.5*Math.exp( -0.5*((x - bx)*(x - bx) + (y - by)*(y - by))/(150*150) ) } ) );
   const G = blob.lattice.interiorFeet;
   assert.ok( !G.outer.kept && !G.hole.kept, JSON.stringify( G ) );
   assert.equal( blob.lattice.interior, null );
   const a = Layer( plain ).model;
   const b = Layer( blob ).model;
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         assert.fail( "the model changed at cell " + q );
   console.log( "      discs " + F.outer.discs + " / " + F.hole.discs + "; ratios " + F.outer.ratio.toFixed( 4 ) + " / " +
                F.hole.ratio.toFixed( 4 ) + "; with the blob " + G.outer.ratio.toFixed( 4 ) + " / " + G.hole.ratio.toFixed( 4 ) );
}, { slow: true } );

Test( "feetFew: five member discs: no feet, \"fewer than six discs\"", () =>
{
   // three of the eight discs blanked (cells not a number are not usable)
   const base = TripleSpec();
   const gone = [ [ -1, 0 ], [ -1, 1 ], [ -1, -1 ] ].map( ( [ m, n ] ) =>
   {
      const o = I.MLROrderDirection( m, n, 0.16, 0, 0, 0.1 );
      const z = Math.sqrt( 1 - o.a*o.a - o.b*o.b );
      return { x: 1800 + 5000*o.a/z, y: 1400 + 5000*o.b/z };
   } );
   const sc = StageFit( Object.assign( base, { skyAt: ( x, y ) =>
      gone.some( c => Math.hypot( x - c.x, y - c.y ) < 420 ) ? NaN : TripleSpec().skyAt( x, y ) } ) );
   const F = sc.lattice.interiorFeet;
   assert.ok( F !== undefined, "the feet were tried" );
   for ( const e of [ "outer", "hole" ] )
   {
      assert.ok( F[e].discs === 5 && !F[e].kept, e + ": " + JSON.stringify( F[e] ) );
      assert.equal( F[e].reason, "fewer than six discs" );
   }
   assert.equal( sc.lattice.interior, null );
}, { slow: true } );

Test( "analysisFeet: a lattice with feet templates only is on the ramp for the analysis: no fine structure, no fine-structure terms", () =>
{
   const sc = StageFit( TripleSpec() );
   assert.ok( sc.lattice.interior !== null && sc.lattice.interior.feet !== undefined, "feet kept" );
   const Analyse = lattice => Rf.MLRAnalyseReflections( sc.maps, { sources: sc.sources, lattices: [ lattice ], imageFlags: sc.flags },
                                                        Rf.MLRNewAdjust( {} ), { ref: 0 } );
   const withFeet = Analyse( sc.lattice );
   const ramp = Analyse( Object.assign( {}, sc.lattice, { interior: null } ) );
   for ( const an of [ withFeet, ramp ] )
   {
      for ( const r of an.rows )
      {
         assert.ok( r.measure === undefined || r.measure.fine === undefined, r.label + " has a fine-structure measurement" );
         const marks = Object.values( r.marks || {} );
         assert.ok( marks.every( v => !/fine structure/.test( v ) ), r.label + ": " + JSON.stringify( r.marks ) );
      }
      assert.ok( (an.classes || []).length === 0, "no fine-structure class: " + JSON.stringify( an.classes ) );
   }
   assert.deepEqual( withFeet.rows.map( r => r.label ), ramp.rows.map( r => r.label ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRInteriorFeet.test.js - Released 2026-12-02
