// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRLadder.test.js - Released 2026-12-01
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
 * Handles on a fitted pattern (milestone M11a, design 7.23, D68 to D70):
 * MLRAdjust.ladder (validation, the JSON form, applied under the other
 * controls), the centre of an order against the renderer, the outline, the
 * handles and what a drag of each makes of the entry.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLadder.js" ) ).context;

function Lattice( extra )
{
   return Object.assign( { K: 1500, s: 0.16, sFixed: false, discRadius: 60, epsilon: 0, phi: 0, maxOrder: 2, gradient: 0,
                           edgeWidth: 0, star: { x: 800, y: 600, rCore: 0 }, patternCentre: { x: 812, y: 596 },
                           amplitudes: Float64Array.from( [ 1, 1, 1, 0, 0 ] ), copies: null, sourceId: "S1" }, extra || {} );
}

Test( "ladder: validation, defaults removed, the JSON only when used, Set and IsDefault", () =>
{
   const a = P.MLRNewAdjust( { ladder: { S1: { k: 1.01, s: 1, r: 0.98 }, "S1#2": { kappa: -0.1 }, S2: { k: 1 } } } );
   assert.equal( JSON.stringify( a.ladder ), JSON.stringify( { S1: { k: 1.01, r: 0.98 }, "S1#2": { kappa: -0.1 } } ) );
   assert.ok( !P.MLRAdjustIsDefault( a ) );
   const back = P.MLRAdjustFromJSON( P.MLRAdjustToJSON( a ) );
   assert.equal( P.MLRAdjustToJSON( back ), P.MLRAdjustToJSON( a ) );
   assert.ok( P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ).indexOf( "ladder" ) < 0, "no ladder in the JSON at the defaults" );
   for ( const bad of [ { S1: { k: 2.5 } }, { S1: { kappa: 0.6 } }, { S1: { q: 1 } }, { "S 1": { k: 1.1 } },
                        { S1: { copies: [ [ 1, 2 ], [ 3, 4 ], [ 5, 6 ] ] } } ] )
      assert.throws( () => P.MLRNewAdjust( { ladder: bad } ), /MLRNewAdjust/, JSON.stringify( bad ) );
   const b = P.MLRAdjustSetLadder( a, "S1", { k: 1 } );
   assert.equal( JSON.stringify( b.ladder.S1 ), JSON.stringify( { r: 0.98 } ) );
   const c = P.MLRAdjustSetLadder( b, "S1", null );
   assert.equal( c.ladder.S1, undefined );
} );

Test( "ladder: applied under the other controls; no entry gives the same object", () =>
{
   const L = Lattice( { copies: [ { dx: 40, dy: -10, weight: 0.4, sigma: 0 } ] } );
   assert.equal( P.MLRAdjustLattice( L, P.MLRNewAdjust( {} ), "S1" ), L );
   const a = P.MLRNewAdjust( { discScale: 1.1, distortion: 0.2, ladder: { S1: { k: 1.02, s: 1.05, r: 0.9, kappa: -0.1, copies: [ [ 3, -1 ] ] } } } );
   const M = P.MLRAdjustLattice( L, a, "S1" );
   assert.ok( Math.abs( M.K - 1530 ) < 1e-9 && Math.abs( M.s - 0.168 ) < 1e-12, "K and s" );
   assert.ok( Math.abs( M.discRadius - 60*0.9*1.1 ) < 1e-9, "r on top of Disc size" );
   assert.ok( Math.abs( M.kappa - (-0.1 + 0.25*0.2) ) < 1e-12, "kappa plus Distortion" );
   assert.ok( M.copies[0].dx === 43 && M.copies[0].dy === -11, "the copy's addition" );
   // the filter fixes s
   const N = P.MLRAdjustLattice( Lattice( { sFixed: true } ), P.MLRNewAdjust( { ladder: { S1: { s: 1.2 } } } ), "S1" );
   assert.equal( N.s, 0.16 );
} );

Test( "MLRLatticeOrderCentre: within 0.3 px of the centroid of a small rendered disc (its stretch-free centre), with distortion and a tilt term", () =>
{
   for ( const extra of [ {}, { kappa: 0.3 }, { tiltShare: 0.4 } ] )
   {
      const L = Lattice( Object.assign( { discRadius: 10 }, extra ) );
      const geometry = P.MLRLatticeGeometry( L );
      const star = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
      for ( const [ m, n ] of [ [ 1, 0 ], [ -1, 1 ], [ 2, 0 ], [ 0, -2 ] ] )
      {
         const c = P.MLRLatticeOrderCentre( L, m, n, 0 );
         const tile = P.MLRNewTile( Math.round( c.x ) - 30, Math.round( c.y ) - 30, 61, 61, 1 );
         const out = P.MLRRenderOrder( tile, star, geometry, m, n, {} );
         let sw = 0;
         let sx = 0;
         let sy = 0;
         for ( let j = 0; j < tile.height; ++j )
            for ( let i = 0; i < tile.width; ++i )
            {
               const v = out[j*tile.width + i];
               sw += v;
               sx += v*(tile.x0 + i);
               sy += v*(tile.y0 + j);
            }
         const d = Math.hypot( sx/sw - c.x, sy/sw - c.y );
         const tol = 0.3;
         assert.ok( d < tol, JSON.stringify( extra ) + " (" + m + "," + n + "): " + d.toFixed( 3 ) + " px" );
      }
   }
} );

Test( "MLRLatticeOutline and MLRLadderHandles: rims in the frame, detected classes, the handles of each role", () =>
{
   const L = Lattice( { copies: [ { dx: 40, dy: -10, weight: 0.4, sigma: 0 } ], epsilon: 0.4 } );
   const o = P.MLRLatticeOutline( L, 1600, 1200 );
   assert.ok( o.rims.length >= 16, o.rims.length + " rims" );
   assert.ok( o.rims.every( r => r.points.length === 2*49 && r.hole !== null ) );
   assert.ok( o.rims.some( r => r.copy === 1 ) );
   const h = P.MLRLadderHandles( L, 1600, 1200 );
   const roles = new Set( h.map( q => q.role ) );
   assert.ok( roles.has( "scale" ) && roles.has( "spread" ) && roles.has( "rim" ) && roles.has( "copy" ), JSON.stringify( [ ...roles ] ) );
   assert.equal( h.filter( q => q.role === "scale" ).length, 4 );
   assert.ok( h.filter( q => q.role === "spread" && !q.detected ).length > 0, "orders of a class without amplitude" );
} );

Test( "MLRLadderDrag: scale, spread (broadband holds the first ring; narrowband bends with kappa), rim and copy", () =>
{
   const base = Lattice( { copies: [ { dx: 40, dy: -10, weight: 0.4, sigma: 0 } ] } );
   const along = ( L, m, n, f ) =>
   {
      const c = P.MLRLatticeOrderCentre( L, m, n, 0 );
      const pc = L.patternCentre;
      return { x: pc.x + (c.x - pc.x)*f, y: pc.y + (c.y - pc.y)*f };
   };
   // scale: (1,0) dragged 1 % farther out
   const target = along( base, 1, 0, 1.01 );
   const e1 = P.MLRLadderDrag( base, null, { role: "scale", m: 1, n: 0, copy: 0 }, target );
   const c1 = P.MLRLatticeOrderCentre( P.MLRLadderApply( base, e1 ), 1, 0, 0 );
   assert.ok( Math.hypot( c1.x - target.x, c1.y - target.y ) < 0.05 && e1.k > 1.005 && e1.k < 1.015, "scale " + JSON.stringify( e1 ) );
   // spread, broadband: (2,0) 2 % out, (1,0) stays
   const t2 = along( base, 2, 0, 1.02 );
   const e2 = P.MLRLadderDrag( base, null, { role: "spread", m: 2, n: 0, copy: 0 }, t2 );
   const L2 = P.MLRLadderApply( base, e2 );
   const a1 = P.MLRLatticeOrderCentre( base, 1, 0, 0 );
   const b1 = P.MLRLatticeOrderCentre( L2, 1, 0, 0 );
   const b2 = P.MLRLatticeOrderCentre( L2, 2, 0, 0 );
   // (held on the axis; the star's offset from the pattern centre moves it a little)
   assert.ok( Math.hypot( b1.x - a1.x, b1.y - a1.y ) < 0.5, "the first ring held: " + Math.hypot( b1.x - a1.x, b1.y - a1.y ) );
   assert.ok( Math.hypot( b2.x - t2.x, b2.y - t2.y ) < 0.5, "(2,0) on the pointer: " + Math.hypot( b2.x - t2.x, b2.y - t2.y ) );
   assert.ok( e2.s > 1, "s up: " + JSON.stringify( e2 ) );
   // spread, narrowband: kappa
   const nb = Lattice( { sFixed: true } );
   const t3 = along( nb, 2, 0, 1.02 );
   const e3 = P.MLRLadderDrag( nb, null, { role: "spread", m: 2, n: 0, copy: 0 }, t3 );
   const L3 = P.MLRLadderApply( nb, e3 );
   const n1 = P.MLRLatticeOrderCentre( L3, 1, 0, 0 );
   const n2 = P.MLRLatticeOrderCentre( L3, 2, 0, 0 );
   const o1 = P.MLRLatticeOrderCentre( nb, 1, 0, 0 );
   assert.ok( e3.kappa > 0 && e3.s === undefined, "kappa: " + JSON.stringify( e3 ) );
   assert.ok( Math.hypot( n1.x - o1.x, n1.y - o1.y ) < 0.05 && Math.hypot( n2.x - t3.x, n2.y - t3.y ) < 0.5, "narrowband spread" );
   // rim: 5 % farther from the disc's centre
   const c = P.MLRLatticeOrderCentre( base, 1, 0, 0 );
   const r = P.MLRLatticeRimPoint( base, 1, 0, 0, Math.PI/2 );
   const e4 = P.MLRLadderDrag( base, null, { role: "rim", m: 1, n: 0, copy: 0 }, { x: c.x + 1.05*(r.x - c.x), y: c.y + 1.05*(r.y - c.y) } );
   assert.ok( Math.abs( e4.r - 1.05 ) < 0.002, "rim " + JSON.stringify( e4 ) );
   // copy: moved by (5, -3)
   const cc = P.MLRLatticeCopyCentres( base.patternCentre.x, base.patternCentre.y, base.copies )[1];
   const e5 = P.MLRLadderDrag( base, null, { role: "copy", m: 0, n: 0, copy: 1 }, { x: cc.cx + 5, y: cc.cy - 3 } );
   assert.equal( JSON.stringify( e5.copies ), "[[5,-3]]" );
   // the moved test of the stale rule
   const mv = P.MLRLadderMoved( base, e1 );
   assert.ok( mv.maxPx > 1 && Math.abs( mv.radius ) < 1e-12 );
} );

Test( "MLRMarksFromLattice (Fit from here): the opposite first-ring pair, and an outer mark with its ring when s was fitted", () =>
{
   const L = Lattice( { maxOrder: 3 } );
   const m = P.MLRMarksFromLattice( L, 1600, 1200 );
   assert.equal( m.length, 3, JSON.stringify( m ) );
   assert.ok( m[0][2] === 1 && m[1][2] === 1 && m[2][2] >= 2, "rings: " + JSON.stringify( m.map( q => q[2] ) ) );
   const c = P.MLRLatticeOrderCentre( L, 1, 0, 0 );
   assert.ok( Math.hypot( m[0][0] - c.x, m[0][1] - c.y ) < 1e-9, "the (1,0) centre" );
   const n = P.MLRMarksFromLattice( Lattice( { sFixed: true } ), 1600, 1200 );
   assert.equal( n.length, 2, "narrowband: the pair only" );
   assert.equal( P.MLRMarksFromLattice( Lattice( { star: { x: 9000, y: 9000, rCore: 0 }, patternCentre: { x: 9000, y: 9000 } } ), 1600, 1200 ).length, 0 );
} );

Test( "amplitudes (D71): \"refit\" kept in the JSON, \"fitted\" the default and not written; another value refused", () =>
{
   const a = P.MLRNewAdjust( { amplitudes: "refit" } );
   assert.equal( a.amplitudes, "refit" );
   assert.ok( P.MLRAdjustToJSON( a ).indexOf( '"amplitudes":"refit"' ) >= 0 );
   assert.ok( !P.MLRAdjustIsDefault( a ) );
   const b = P.MLRNewAdjust( {} );
   assert.equal( b.amplitudes, "fitted" );
   assert.ok( P.MLRAdjustToJSON( b ).indexOf( "amplitudes" ) < 0 );
   assert.throws( () => P.MLRNewAdjust( { amplitudes: "free" } ), /MLRNewAdjust/ );
} );
