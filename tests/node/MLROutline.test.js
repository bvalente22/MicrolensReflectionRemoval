// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLROutline.test.js - Released 2026-11-30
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
 * The outlines of the dialog's pattern overlay (MLROutlineMap(), M10, in
 * MLRRemoval.js). On obstructedVanes, with its true lattice as the fit:
 *
 * - every outlined order has a centroid, and the first orders lie at the
 *   ladder's first radius from the pattern centre;
 * - the outline holds the donut's hole as well as the outer edge;
 * - a lattice nudge moves the first orders by the nudge (within 0.6 px; the
 *   plate map moves higher orders a little more);
 * - the amounts change nothing (the outline is geometry only);
 * - the vanes are outlined in every reflection whatever its band smears and
 *   however soft its edges are (design 7.60).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) );
const P = LIB.context;
// the outline codes are #define constants
const LATTICE = Number( LIB.defines.get( "MLR_OUTLINE_LATTICE" ) );
const GHOST = Number( LIB.defines.get( "MLR_OUTLINE_GHOST" ) );
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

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
   const sources = [ { id: "S1", x: star.x, y: star.y, rCore: star.rCore, ghosts: [], halo: null } ];
   s_fixture = { scene, c, sources, lattices: [ lattice ] };
   return s_fixture;
}

function Outline( adjust )
{
   const F = Fixture();
   const plan = P.MLRPipelineRemovalPlan( F.sources, F.lattices, F.scene.width, F.scene.height, 1, { adjust } );
   return P.MLROutlineMap( plan, P.MLRNewTile( 0, 0, F.scene.width, F.scene.height, 1 ) );
}

function Count( edges, code )
{
   let n = 0;
   for ( let q = 0; q < edges.length; ++q )
      if ( edges[q] === code )
         ++n;
   return n;
}

// ----------------------------------------------------------------------------

Test( "MLROutlineMap: every outlined order has a centroid; the first orders lie at the first ladder radius", () =>
{
   const F = Fixture();
   const o = Outline( {} );
   assert.ok( Count( o.edges, LATTICE ) > 200, "lattice outline pixels" );
   assert.equal( Count( o.edges, GHOST ), 0, "no ghost in this fit" );
   const first = o.centres.filter( e => Math.abs( e.m ) + Math.abs( e.n ) === 1 );
   assert.ok( first.length >= 2, "first orders in the frame: " + first.length );
   const pc = F.c.patternCentre;
   const R1 = F.c.ladder[0];
   const errors = first.map( e => Math.abs( Math.hypot( e.x - pc.x, e.y - pc.y )/R1 - 1 ) ).sort( ( a, b ) => a - b );
   assert.ok( errors[0] < 0.02, "the best first-order centroid is " + (100*errors[0]).toFixed( 2 ) + " % off the ladder" );
   return first.length + " first orders; relative distance errors " + errors.map( e => (100*e).toFixed( 2 ) + " %" ).join( ", " );
} );

Test( "MLROutlineMap: a donut's hole is outlined as well as its outer edge", () =>
{
   const F = Fixture();
   assert.ok( F.c.epsilon > 0.2, "the scene is obstructed" );
   const o = Outline( {} );
   const e = o.centres.find( q => Math.abs( q.m ) + Math.abs( q.n ) === 1 );
   const R = F.c.discRadius;
   // outline pixels near the hole radius and near the outer radius of one disc
   let hole = 0;
   let outer = 0;
   const W = F.scene.width;
   for ( let q = 0; q < o.edges.length; ++q )
      if ( o.edges[q] !== 0 )
      {
         const r = Math.hypot( (q % W) - e.x, Math.floor( q/W ) - e.y );
         if ( Math.abs( r - F.c.epsilon*R ) < 0.15*R )
            ++hole;
         if ( Math.abs( r - R ) < 0.15*R )
            ++outer;
      }
   assert.ok( hole > 20 && outer > 20, "hole " + hole + ", outer " + outer );
} );

Test( "MLROutlineMap: a lattice nudge moves the first orders by the nudge; the amounts change nothing", () =>
{
   const F = Fixture();
   const a = Outline( {} );
   const b = Outline( { nudges: { S1: { lattice: [ 6, -4 ] } } } );
   // discs wholly inside the frame (a clipped disc's centroid moves less)
   const m = 1.2*F.c.discRadius + 8;
   const Inside = e => e.x > m && e.y > m && e.x < F.scene.width - 1 - m && e.y < F.scene.height - 1 - m;
   let checked = 0;
   for ( const e of a.centres )
   {
      const f = b.centres.find( q => q.m === e.m && q.n === e.n && q.copy === e.copy );
      if ( f === undefined || !Inside( e ) || !Inside( f ) || Math.abs( e.m ) + Math.abs( e.n ) !== 1 )
         continue;
      // a nudge moves the pattern centre, so the off-axis angle changes and
      // the plate map moves higher orders a little more (2 px at order 3 for
      // a 7 px nudge): first orders only
      const tol = 0.6;
      assert.ok( Math.abs( f.x - e.x - 6 ) < tol && Math.abs( f.y - e.y + 4 ) < tol,
                 "order (" + e.m + "," + e.n + ") moved (" + (f.x - e.x).toFixed( 2 ) + ", " + (f.y - e.y).toFixed( 2 ) + ")" );
      ++checked;
   }
   assert.ok( checked >= 1, "orders compared: " + checked );
   const c = Outline( { latticeAmount: 0.3, ghostAmount: -0.5 } );
   assert.deepEqual( Array.from( c.edges ), Array.from( a.edges ), "the amounts changed the outline" );
} );

Test( "MLROutlineMap: the vanes of every reflection are outlined, across the band's smear and with soft edges too (D343)", () =>
{
   const F = Fixture();
   const VANE = Number( LIB.defines.get( "MLR_OUTLINE_VANE" ) );
   // vane samples per disc, of those whole in the image and clear of the others
   const Vanes = extra =>
   {
      const L = Object.assign( {}, F.lattices[0], extra );
      const plan = P.MLRPipelineRemovalPlan( F.sources, [ L ], F.scene.width, F.scene.height, 1, {} );
      const o = P.MLROutlineMap( plan, P.MLRNewTile( 0, 0, F.scene.width, F.scene.height, 1 ) );
      const R = L.discRadius;
      const out = {};
      for ( const c of o.centres )
      {
         if ( Math.max( Math.abs( c.m ), Math.abs( c.n ) ) !== 1 || c.x < R || c.y < R || c.x > F.scene.width - R || c.y > F.scene.height - R )
            continue;
         let n = 0;
         for ( let q = 0; q < o.edges.length; ++q )
            if ( o.edges[q] === VANE && Math.hypot( q % F.scene.width - c.x, Math.floor( q/F.scene.width ) - c.y ) < 0.9*R )
               ++n;
         out[c.m + "," + c.n] = n/R;
      }
      return out;
   };
   const sharp = Vanes( { band: 0, passbandSamples: 1 } );
   assert.ok( Object.keys( sharp ).length >= 3 && Object.values( sharp ).every( n => n > 1.5 ), JSON.stringify( sharp ) );
   for ( const [ what, extra ] of [ [ "a wide band", { band: 0.08, passbandSamples: 5 } ], [ "soft edges", { band: 0, passbandSamples: 1, edgeWidth: 0.4*F.lattices[0].discRadius } ] ] )
   {
      const n = Vanes( extra );
      for ( const o of Object.keys( sharp ) )
         assert.ok( n[o] > 0.75*sharp[o], what + ", (" + o + "): " + n[o] + " of " + sharp[o] );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLROutline.test.js - Released 2026-11-30
