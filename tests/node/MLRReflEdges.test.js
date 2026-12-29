// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflEdges.test.js - Released 2026-12-03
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
 * The edge controls per reflection (milestone M11n; design 7.31, D187 to
 * D192; the reflEdge, reflRim, reflSoft and reflHole rows of design 9.1's
 * revision 8.20 table): Rim, Outer edge, Soft edge and Hole moved. The
 * lattice is tiltedCoreless's at scale 8 (a disc of 141.9 px, hole 0.546)
 * with a long plate constant (K 20000, so that the (1,0) disc is round to
 * 0.1 px), no vanes, a flat interior and 3 px edges; every render is that
 * disc alone on a tile about it. "Hard" tests fail when the value is
 * ignored.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;

let s_fixture = null;

/*
 * The lattice, the (1,0) disc's centre and a tile 1.3 R about it. The
 * renderer samples pixel (i, j) of a tile at image point (x0 + i, y0 + j).
 */
function Fixture()
{
   if ( s_fixture === null )
   {
      const scene = S.MLRStandardScene( "tiltedCoreless", { scale: 8, keepLayers: false } );
      const c = scene.truth.components.find( q => q.part === "lattice" );
      const star = scene.truth.star;
      const L = {
         id: "L1", K: 20000, s: 0.02, discRadius: c.discRadius, epsilon: c.epsilon, vanes: null, gradient: 0,
         band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3,
         patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
         star: { x: star.x, y: star.y, rCore: star.rCore },
         accepted: true, enabled: true, sourceId: "S1",
         perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ]
      };
      const centre = Centre( L, 1, 0 );
      const R = L.discRadius;
      const half = Math.ceil( 1.3*R );
      const tile = P.MLRNewTile( Math.round( centre.x ) - half, Math.round( centre.y ) - half, 2*half, 2*half, 1 );
      s_fixture = { L, W: scene.width, H: scene.height, tile, cx: centre.x, cy: centre.y, R, eps: L.epsilon, w: 3,
                    amplitude: c.amplitudes[0][0], star };
   }
   return s_fixture;
}

function Centre( L, m, n )
{
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return { x: L.star.x + p.x, y: L.star.y + p.y };
}

function Values( map, extra )
{
   return Object.assign( { reflections: { S1: map } }, extra || {} );
}

function With( L, fields )
{
   return Object.assign( {}, L, fields );
}

function Plan( F, L, adjust, sources )
{
   return P.MLRRemovalPlan( [ L ], F.W, F.H, 1, Object.assign( { adjust: P.MLRNewAdjust( adjust || {} ) },
                                                              (sources !== undefined) ? { sources } : {} ) );
}

/*
 * The (1,0) disc alone on the fixture's tile (lattice L, the fixture's by
 * default).
 */
function Layer( F, adjust, L )
{
   return P.MLRRenderLatticeLayer( Plan( F, (L !== undefined) ? L : F.L, adjust ), F.tile,
                                   { only: { kind: "disc", item: 0, order: "1,0" } } )[0];
}

function Identical( a, b, what )
{
   assert.equal( a.length, b.length, what + ": length" );
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         assert.fail( what + ": sample " + q + " differs: " + a[q] + " vs " + b[q] );
}

function Worst( a, b, keep )
{
   let w = 0;
   for ( let q = 0; q < a.length; ++q )
      if ( keep === undefined || keep( q ) )
         w = Math.max( w, Math.abs( a[q] - b[q] ) );
   return w;
}

function Diff( a, b )
{
   const d = new Float64Array( a.length );
   for ( let q = 0; q < a.length; ++q )
      d[q] = a[q] - b[q];
   return d;
}

/*
 * The distance of tile sample q from (cx, cy).
 */
function Radius( F, q, cx, cy )
{
   const i = q % F.tile.width;
   const j = (q - i)/F.tile.width;
   return Math.hypot( F.tile.x0 + i - ((cx !== undefined) ? cx : F.cx), F.tile.y0 + j - ((cy !== undefined) ? cy : F.cy) );
}

/*
 * The lines a residual D leaves about the circle of radius r0 (R39's
 * measure): 16 sectors and 1 px rings within hw of the circle; "ring" the
 * rms over the rings of the all-round mean, "emboss" of the first harmonic
 * (the one-sided part), in D's units.
 */
function Lines( F, D, r0, hw, cx, cy )
{
   const S = 16;
   const NB = 2*hw;
   const sum = new Float64Array( S*NB );
   const cnt = new Float64Array( S*NB );
   const X = (cx !== undefined) ? cx : F.cx;
   const Y = (cy !== undefined) ? cy : F.cy;
   for ( let j = 0; j < F.tile.height; ++j )
      for ( let i = 0; i < F.tile.width; ++i )
      {
         const dx = F.tile.x0 + i - X;
         const dy = F.tile.y0 + j - Y;
         const u = Math.hypot( dx, dy ) - r0;
         if ( u < -hw || u >= hw )
            continue;
         const b = Math.min( NB - 1, Math.floor( u + hw ) );
         let th = Math.atan2( dy, dx );
         if ( th < 0 )
            th += 2*Math.PI;
         const s = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
         sum[s*NB + b] += D[j*F.tile.width + i];
         cnt[s*NB + b]++;
      }
   let r2 = 0;
   let e2 = 0;
   let n = 0;
   for ( let b = 0; b < NB; ++b )
   {
      let m0 = 0;
      let c1 = 0;
      let s1 = 0;
      let cn = 0;
      for ( let s = 0; s < S; ++s )
      {
         const k = s*NB + b;
         if ( cnt[k] === 0 )
            continue;
         const a = sum[k]/cnt[k];
         const th = (s + 0.5)/S*2*Math.PI;
         m0 += a;
         c1 += a*Math.cos( th );
         s1 += a*Math.sin( th );
         ++cn;
      }
      if ( cn < S )
         continue;
      m0 /= cn;
      c1 *= 2/cn;
      s1 *= 2/cn;
      r2 += m0*m0;
      e2 += c1*c1 + s1*s1;
      ++n;
   }
   return { ring: Math.sqrt( r2/Math.max( 1, n ) ), emboss: Math.sqrt( e2/Math.max( 1, n ) ) };
}

/*
 * Where M crosses half its top along the ray at angle th (degrees, the
 * image's sense: 90 is +y) from (cx, cy), going from radius r0 to r1;
 * bilinear between samples.
 */
function Crossing( F, M, th, r0, r1, cx, cy )
{
   let top = 0;
   for ( const v of M )
      top = Math.max( top, v );
   const X = (cx !== undefined) ? cx : F.cx;
   const Y = (cy !== undefined) ? cy : F.cy;
   const W = F.tile.width;
   const At = ( x, y ) =>
   {
      const fx = x - F.tile.x0;
      const fy = y - F.tile.y0;
      const i = Math.floor( fx );
      const j = Math.floor( fy );
      const a = fx - i;
      const b = fy - j;
      return (1 - a)*(1 - b)*M[j*W + i] + a*(1 - b)*M[j*W + i + 1] + (1 - a)*b*M[(j + 1)*W + i] + a*b*M[(j + 1)*W + i + 1];
   };
   const c = Math.cos( th*Math.PI/180 );
   const s = Math.sin( th*Math.PI/180 );
   const step = (r1 > r0) ? 0.01 : -0.01;
   let prev = At( X + r0*c, Y + r0*s ) - top/2;
   for ( let r = r0 + step; (r1 > r0) ? r <= r1 : r >= r1; r += step )
   {
      const v = At( X + r*c, Y + r*s ) - top/2;
      if ( prev*v <= 0 )
         return r - step*v/(v - prev);
      prev = v;
   }
   return NaN;
}

const ANGLES = [ 0, 45, 90, 135, 180, 225, 270, 315 ];

/*
 * The outer and hole crossings of M at the eight angles.
 */
function Edges( F, M, R, eps, cx, cy )
{
   const r = (R !== undefined) ? R : F.R;
   const e = (eps !== undefined) ? eps : F.eps;
   return {
      outer: ANGLES.map( th => Crossing( F, M, th, 0.85*r, 1.15*r, cx, cy ) ),
      hole: ANGLES.map( th => Crossing( F, M, th, 0.5*(1 + e)*r, 0.6*e*r, cx, cy ) )
   };
}

// ----------------------------------------------------------------------------

Test( "reflEdgeNone: edge fields at their defaults are not stored; the render, the outline, the ghost's geometry and the report are as without them, bit for bit", () =>
{
   const F = Fixture();
   const zeros = { "1,0": { amount: 1.3, slope: 0.2, slopeAngle: 40, nudge: [ 1.5, -2 ], rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] },
                   "0,1": { amount: 1.2, rim: 0, hole: [ 0, 0 ] }, "1,1": { edge: 0, soft: 0 } };
   const other = { "1,0": { amount: 1.3, slope: 0.2, slopeAngle: 40, nudge: [ 1.5, -2 ] }, "0,1": { amount: 1.2 } };
   assert.equal( P.MLRAdjustToJSON( P.MLRNewAdjust( Values( zeros ) ) ), P.MLRAdjustToJSON( P.MLRNewAdjust( Values( other ) ) ) );
   Identical( Layer( F, Values( zeros ) ), Layer( F, Values( other ) ), "the layer" );
   const o1 = P.MLROutlineMap( Plan( F, F.L, Values( zeros ) ), F.tile );
   const o0 = P.MLROutlineMap( Plan( F, F.L, Values( other ) ), F.tile );
   Identical( o1.edges, o0.edges, "the outline" );
   assert.deepEqual( Array.from( P.MLRAdjustReflectionLines( P.MLRNewAdjust( Values( zeros ) ) ) ),
                     Array.from( P.MLRAdjustReflectionLines( P.MLRNewAdjust( Values( other ) ) ) ) );
   // the terms say so, and the options are handed back untouched
   const t = P.MLRAdjustReflectionTerms( P.MLRAdjustReflection( P.MLRNewAdjust( Values( other ) ), "S1", "1,0" ) );
   assert.equal( t.edges, false );
   const o = { edgeWidth: 3, own: null };
   assert.ok( P.MLRReflectionEdgeOptions( o, t, P.MLRLatticeGeometry( F.L ), 1, 0 ) === o );
   assert.deepEqual( Array.from( Object.keys( o ) ), [ "edgeWidth", "own" ] );
   // a ghost without edge values: no align and no rim in its geometry
   const ghost = { id: "S1G1", sourceId: "S1", R0: 120, centre: { x: F.cx, y: F.cy }, epsilon: 0.5, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 120, edgeWidth: 3, amplitude: F.amplitude, accepted: true } ] };
   const g = P.MLRAdjustGhostChannel( ghost, 0, P.MLRNewAdjust( Values( { G120: { amount: 0.8, nudge: [ 1, 1 ] } } ) ), "S1" );
   assert.ok( g.align === undefined && (g.own === undefined || g.own === null || g.own.rim === undefined) );
} );

Test( "reflRim (hard): a band of +0.4 on the outer edge: rim 0.4 brings the outer ring line under a quarter; -0.4 doubles it; beyond 8 band widths and in the hole nothing changes", () =>
{
   const F = Fixture();
   const M0 = Layer( F, {} );
   const sigma = Math.max( F.w, 2 );
   const T = M0.map( ( v, q ) => v*(1 + 0.4*Math.exp( -0.5*Math.pow( (Radius( F, q ) - F.R)/sigma, 2 ) )) );
   const plus = Layer( F, Values( { "1,0": { rim: 0.4 } } ) );
   const minus = Layer( F, Values( { "1,0": { rim: -0.4 } } ) );
   const before = Lines( F, Diff( T, M0 ), F.R, 4*F.w ).ring;
   const after = Lines( F, Diff( T, plus ), F.R, 4*F.w ).ring;
   const worse = Lines( F, Diff( T, minus ), F.R, 4*F.w ).ring;
   console.log( "      the outer ring line, in % of the brightness: " + (100*before/F.amplitude).toFixed( 2 ) + " before, " +
                (100*after/F.amplitude).toFixed( 3 ) + " with rim 0.4, " + (100*worse/F.amplitude).toFixed( 2 ) + " with -0.4" );
   assert.ok( before > 0.02*F.amplitude, "the band is drawn: " + before );
   assert.ok( after < 0.25*before, "rim 0.4: " + after/before );
   assert.ok( worse > 1.8*before && worse < 2.2*before, "rim -0.4 doubles it: " + worse/before );
   // the band is cut at 8 of its widths (D188, as built): bit for bit beyond
   const far = Worst( plus, M0, q => Math.abs( Radius( F, q ) - F.R ) > 8*sigma + 1 );
   assert.ok( far <= 1e-6*F.amplitude, "beyond 8 band widths: " + far );
   // the band never goes below 0
   const floor = Layer( F, Values( { "1,0": { rim: -1 } } ) );
   for ( let q = 0; q < floor.length; ++q )
      assert.ok( floor[q] >= 0 && floor[q] <= M0[q] + 1e-12, "rim -1 at sample " + q );
} );

Test( "reflEdge (hard): a reflection drawn 1.5 % larger outside, its hole as fitted: edge 0.015 brings the outer line under a quarter; the outer edge moves by 0.015 R; the hole's half-height contour and the inside of the hole are unchanged", () =>
{
   const F = Fixture();
   const M0 = Layer( F, {} );
   const T = Layer( F, {}, With( F.L, { discRadius: 1.015*F.R, epsilon: F.eps/1.015 } ) );
   const E = Layer( F, Values( { "1,0": { edge: 0.015 } } ) );
   const before = Lines( F, Diff( T, M0 ), 1.0075*F.R, 4*F.w ).ring;
   const after = Lines( F, Diff( T, E ), 1.0075*F.R, 4*F.w ).ring;
   console.log( "      the outer ring line, in % of the brightness: " + (100*before/F.amplitude).toFixed( 2 ) + " before, " +
                (100*after/F.amplitude).toFixed( 3 ) + " with edge 0.015" );
   assert.ok( after < 0.25*before, "edge 0.015: " + after/before );
   const e0 = Edges( F, M0 );
   const e1 = Edges( F, E );
   for ( let k = 0; k < ANGLES.length; ++k )
   {
      assert.ok( Math.abs( e1.outer[k] - e0.outer[k] - 0.015*F.R ) < 0.1, "the outer edge at " + ANGLES[k] + ": " + (e1.outer[k] - e0.outer[k]) );
      assert.ok( Math.abs( e1.hole[k] - e0.hole[k] ) < 0.05, "the hole's edge at " + ANGLES[k] + ": " + (e1.hole[k] - e0.hole[k]) );
   }
   // inside the hole's edge (the design's "hole's zone": its annulus side
   // follows the linear map of D32 and widens by 3 %, as built)
   const inside = Worst( E, M0, q => Radius( F, q ) < F.eps*F.R - 4*F.w );
   assert.ok( inside <= 1e-6*F.amplitude, "inside the hole: " + inside );
   assert.ok( Worst( E, M0 ) > 0.2*F.amplitude, "the value changes the disc" );
} );

Test( "reflSoft (hard): a reflection drawn with twice the edge width: soft at the matching value brings both edge lines under a quarter, and equals Soften edges at that value", () =>
{
   const F = Fixture();
   const M0 = Layer( F, {} );
   const T = Layer( F, {}, With( F.L, { edgeWidth: 2*F.w } ) );
   const soft = Math.sqrt( 3 )*F.w/F.R;
   const V = Layer( F, Values( { "1,0": { soft } } ) );
   for ( const [ name, r0 ] of [ [ "outer", F.R ], [ "hole", F.eps*F.R ] ] )
   {
      const before = Lines( F, Diff( T, M0 ), r0, 4*F.w ).ring;
      const after = Lines( F, Diff( T, V ), r0, 4*F.w ).ring;
      assert.ok( before > 0.01*F.amplitude && after < 0.25*before, name + ": " + before + " -> " + after );
   }
   const pattern = Layer( F, { softenEdges: soft } );
   assert.ok( Worst( V, pattern ) <= 1e-9*F.amplitude, "as Soften edges: " + Worst( V, pattern ) );
   // the other reflections keep their edges
   const all = P.MLRRenderLatticeLayer( Plan( F, F.L, Values( { "1,0": { soft } } ) ), F.tile )[0];
   const all0 = P.MLRRenderLatticeLayer( Plan( F, F.L, {} ), F.tile )[0];
   assert.ok( Worst( Diff( all, V ), Diff( all0, M0 ) ) <= 1e-9*F.amplitude, "only (1,0) changes" );
} );

Test( "reflHole (hard): a reflection drawn with its hole 12 px off: hole (12, 0) brings the hole's one-sided line under a quarter; the hole's edge moves 12 px, the outer edge stays; a length past half the annulus is held there", () =>
{
   const F = Fixture();
   const M0 = Layer( F, {} );
   const T = Layer( F, {}, With( F.L, { interior: { align: { "1,0": { tx: 0, ty: 0, outer: [ 0, 0, 0, 0, 0 ],
                                                                         hole: [ 0, 12/F.R, 0, 0, 0 ] } } } } ) );
   const H = Layer( F, Values( { "1,0": { hole: [ 12, 0 ] } } ) );
   const before = Lines( F, Diff( T, M0 ), F.eps*F.R, 4*F.w ).emboss;
   const after = Lines( F, Diff( T, H ), F.eps*F.R, 4*F.w ).emboss;
   assert.ok( before > 0.1*F.amplitude && after < 0.25*before, "the hole's one-sided line: " + before + " -> " + after );
   const e0 = Edges( F, M0 );
   const e1 = Edges( F, H );
   for ( let k = 0; k < ANGLES.length; ++k )
   {
      const want = 12*Math.cos( ANGLES[k]*Math.PI/180 );
      assert.ok( Math.abs( e1.hole[k] - e0.hole[k] - want ) < 0.25, "the hole's edge at " + ANGLES[k] + ": " + (e1.hole[k] - e0.hole[k]) );
      assert.ok( Math.abs( e1.outer[k] - e0.outer[k] ) < 0.05, "the outer edge at " + ANGLES[k] + ": " + (e1.outer[k] - e0.outer[k]) );
   }
   const outside = Worst( H, M0, q => Radius( F, q ) > F.R + 4*F.w );
   assert.ok( outside <= 1e-6*F.amplitude, "outside the outer edge: " + outside );
   // y, upwards
   const Hy = Edges( F, Layer( F, Values( { "1,0": { hole: [ 0, -9 ] } } ) ) );
   assert.ok( Math.abs( Hy.hole[6] - e0.hole[6] - 9 ) < 0.25 && Math.abs( Hy.hole[2] - e0.hole[2] + 9 ) < 0.25,
              "hole (0, -9): " + (Hy.hole[6] - e0.hole[6]) + ", " + (Hy.hole[2] - e0.hole[2]) );
   // held to half the annulus's width, (1 - eps) R/2
   const most = 0.5*(1 - F.eps)*F.R;
   const H60 = Layer( F, Values( { "1,0": { hole: [ 60, 0 ] } } ) );
   const Hm = Layer( F, Values( { "1,0": { hole: [ most, 0 ] } } ) );
   assert.ok( Worst( H60, Hm ) <= 1e-9*F.amplitude, "held: " + Worst( H60, Hm ) );
   const e60 = Edges( F, H60 );
   assert.ok( Math.abs( e60.hole[0] - e0.hole[0] - most ) < 0.3, "moved " + (e60.hole[0] - e0.hole[0]) + " of " + most );
   assert.throws( () => P.MLRNewAdjust( Values( { "1,0": { hole: [ 61, 0 ] } } ) ), /hole must be/ );
   assert.throws( () => P.MLRNewAdjust( Values( { "1,0": { hole: [ 1 ] } } ) ), /hole must be/ );
} );

Test( "reflEdgeGhost (hard): a removed ghost with a rim, an outer edge, a soft edge and a moved hole: each acts on the ghost's layer as on a disc; the lattice is untouched; a shape on a ghost is still an error", () =>
{
   const F = Fixture();
   const Ghost = () => ( { id: "S1G1", sourceId: "S1", R0: 120, centre: { x: F.cx, y: F.cy }, epsilon: 0.5, vanes: null, gradient: 0,
                           perChannel: [ { channel: 0, radius: 120, edgeWidth: 3, amplitude: 2*F.amplitude, accepted: true } ],
                           selected: true, accepted: true, forced: false, enabled: true } );
   const Source = g => ( { id: "S1", x: F.star.x, y: F.star.y, rCore: 0, ghosts: [ g ], halo: null } );
   const GhostLayer = adjust => P.MLRRenderGhostLayer( Plan( F, F.L, adjust, [ Source( Ghost() ) ] ), F.tile )[0];
   const G0 = GhostLayer( {} );
   const e0 = Edges( F, G0, 120, 0.5 );
   // Soft edge: as the ghost's Soften edges
   Identical( GhostLayer( Values( { G120: { soft: 0.03 } } ) ), GhostLayer( { ghostSoftenEdges: 0.03 } ), "soft" );
   // Outer edge: the outer edge out by 0.02 R, the hole's edge stays
   const eE = Edges( F, GhostLayer( Values( { G120: { edge: 0.02 } } ) ), 120, 0.5 );
   // Hole moved: the hole's edge by (6, -4), the outer edge stays
   const eH = Edges( F, GhostLayer( Values( { G120: { hole: [ 6, -4 ] } } ) ), 120, 0.5 );
   for ( let k = 0; k < ANGLES.length; ++k )
   {
      const a = ANGLES[k]*Math.PI/180;
      assert.ok( Math.abs( eE.outer[k] - e0.outer[k] - 2.4 ) < 0.1 && Math.abs( eE.hole[k] - e0.hole[k] ) < 0.05,
                 "edge at " + ANGLES[k] + ": " + (eE.outer[k] - e0.outer[k]) + ", " + (eE.hole[k] - e0.hole[k]) );
      const want = 6*Math.cos( a ) - 4*Math.sin( a );
      assert.ok( Math.abs( eH.hole[k] - e0.hole[k] - want ) < 0.25 && Math.abs( eH.outer[k] - e0.outer[k] ) < 0.05,
                 "hole at " + ANGLES[k] + ": " + (eH.hole[k] - e0.hole[k]) + " for " + want );
   }
   // Rim: a band of +0.4 on its outer edge taken away
   const sigma = Math.max( 3, 2 );
   const T = G0.map( ( v, q ) => v*(1 + 0.4*Math.exp( -0.5*Math.pow( (Radius( F, q ) - 120)/sigma, 2 ) )) );
   const before = Lines( F, Diff( T, G0 ), 120, 12 ).ring;
   const after = Lines( F, Diff( T, GhostLayer( Values( { G120: { rim: 0.4 } } ) ) ), 120, 12 ).ring;
   assert.ok( before > 0.05*F.amplitude && after < 0.25*before, "rim: " + before + " -> " + after );
   // the lattice's layer is untouched by the ghost's values
   const all = Values( { G120: { rim: 0.4, edge: 0.02, soft: 0.03, hole: [ 6, -4 ] } } );
   Identical( P.MLRRenderLatticeLayer( Plan( F, F.L, all ), F.tile )[0], P.MLRRenderLatticeLayer( Plan( F, F.L, {} ), F.tile )[0],
              "the lattice" );
   // the ghost's outline follows its outer edge and hole
   const o1 = P.MLROutlineMap( Plan( F, F.L, Values( { G120: { edge: 0.02, hole: [ 6, -4 ] } } ), [ Source( Ghost() ) ] ), F.tile );
   const o0 = P.MLROutlineMap( Plan( F, F.L, {}, [ Source( Ghost() ) ] ), F.tile );
   let changed = 0;
   for ( let q = 0; q < o1.edges.length; ++q )
      if ( o1.edges[q] !== o0.edges[q] )
         ++changed;
   assert.ok( changed > 200, changed + " outline samples moved" );
   assert.throws( () => P.MLRNewAdjust( Values( { G120: { bowl: 0.1, rim: 0.2 } } ) ), /no smooth shape/ );
} );

Test( "reflEdgeAlign: a fitted alignment (D32) and an edge value add; at 0 the fitted alignment alone, bit for bit; on a lattice with no interior the ramp is drawn with the alignment", () =>
{
   const F = Fixture();
   const R = F.R;
   const fitted = { tx: 1.5, ty: -0.5, outer: [ 0.01, 0.004, -0.003, 0.002, 0 ], hole: [ 0.005, 0.02, 0.01, 0, 0.003 ] };
   const LA = With( F.L, { interior: { align: { "1,0": fitted } } } );
   Identical( Layer( F, Values( { "1,0": { amount: 1.1, edge: 0, hole: [ 0, 0 ] } } ), LA ), Layer( F, Values( { "1,0": { amount: 1.1 } } ), LA ),
              "the value at 0" );
   const sum = { tx: 1.5, ty: -0.5, outer: [ 0.022, 0.004, -0.003, 0.002, 0 ], hole: [ 0.005, 0.02 + 3/R, 0.01 - 2/R, 0, 0.003 ] };
   const added = Layer( F, Values( { "1,0": { edge: 0.012, hole: [ 3, -2 ] } } ), LA );
   const want = Layer( F, {}, With( F.L, { interior: { align: { "1,0": sum } } } ) );
   assert.ok( Worst( added, want ) <= 1e-9*F.amplitude, "the two add: " + Worst( added, want ) );
   assert.ok( Worst( added, Layer( F, {}, LA ) ) > 0.1*F.amplitude, "the value changes the fitted disc" );
   // no interior: the alignment alone, the ramp drawn with it
   const bare = Layer( F, Values( { "1,0": { edge: 0.012, hole: [ 3, -2 ] } } ) );
   const own = Layer( F, {}, With( F.L, { interior: { align: { "1,0": { tx: 0, ty: 0, outer: [ 0.012, 0, 0, 0, 0 ],
                                                                         hole: [ 0, 3/R, -2/R, 0, 0 ] } } } } ) );
   assert.ok( Worst( bare, own ) <= 1e-9*F.amplitude, "no interior: " + Worst( bare, own ) );
   // the record itself
   const r = P.MLRAlignWithOwn( fitted, 0.012, 3, -2, R, F.eps );
   assert.deepEqual( Array.from( r.outer, v => +v.toFixed( 12 ) ), sum.outer.map( v => +v.toFixed( 12 ) ) );
   assert.deepEqual( Array.from( r.hole, v => +v.toFixed( 12 ) ), sum.hole.map( v => +v.toFixed( 12 ) ) );
   assert.deepEqual( fitted.outer, [ 0.01, 0.004, -0.003, 0.002, 0 ], "the fitted record is not changed" );
} );

Test( "reflEdgeBooks: sparse storage; by.edges is \"hand\" or (M11o) \"suggested\"; Copy to class turns Hole moved with the disc; Clear suggested keeps them; Reset and a moved pattern drop them; a changed value marks its row stale; the report names them", () =>
{
   const F = Fixture();
   let a = P.MLRNewAdjust( {} );
   a = P.MLRAdjustSetReflection( a, "S1", "1,0", { rim: 0.35, edge: 0.012, soft: 0.02, hole: [ -1, -7 ] }, "hand" );
   const json = P.MLRAdjustToJSON( a );
   assert.equal( JSON.stringify( JSON.parse( json ).reflections ),
                 "{\"S1\":{\"1,0\":{\"rim\":0.35,\"edge\":0.012,\"soft\":0.02,\"hole\":[-1,-7],\"by\":{\"edges\":\"hand\"}}}}" );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( json ) ), json, "round trip" );
   // M11o (design 7.32, D202): "suggested" is valid in the JSON form and
   // through the setter (M11n allowed "hand" only); anything else is an error
   assert.equal( P.MLRAdjustReflection( P.MLRNewAdjust( Values( { "1,0": { rim: 0.2, by: { edges: "suggested" } } } ) ), "S1", "1,0" ).by.edges,
                 "suggested" );
   assert.throws( () => P.MLRNewAdjust( Values( { "1,0": { rim: 0.2, by: { edges: "maybe" } } } ) ), /must be "hand" or "suggested"/ );
   const s = P.MLRAdjustSetReflection( P.MLRNewAdjust( {} ), "S1", "1,0", { rim: 0.2 }, "suggested" );
   assert.equal( P.MLRAdjustReflection( s, "S1", "1,0" ).by.edges, "suggested" );
   // ranges
   for ( const [ k, v ] of [ [ "rim", 1.01 ], [ "rim", -1.01 ], [ "edge", 0.151 ], [ "edge", -0.151 ], [ "holeSize", 0.151 ], [ "soft", -0.001 ], [ "soft", 0.101 ] ] )
      assert.throws( () => P.MLRNewAdjust( Values( { "1,0": { [k]: v } } ) ), /outside/, k + " " + v );
   // set back to the defaults: the entry is dropped
   const back = P.MLRAdjustSetReflection( a, "S1", "1,0", { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] }, "hand" );
   assert.equal( P.MLRAdjustToJSON( back ), P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ) );
   // Copy to class: the four, Hole moved turned with each disc
   const e = P.MLRAdjustReflection( P.MLRAdjustSetReflection( a, "S1", "1,0", { amount: 1.2, nudge: [ 3, 4 ], vane: 0.5, floor: 0.2 }, "hand" ),
                                    "S1", "1,0" );
   const c90 = P.MLRAdjustClassFields( e, 90 );
   assert.deepEqual( [ c90.rim, c90.edge, c90.soft, c90.hole[0], c90.hole[1], c90.amount ], [ 0.35, 0.012, 0.02, 7, -1, 1.2 ] );
   assert.ok( c90.nudge === undefined && c90.vane === undefined && c90.floor === undefined, "the position, the vane and the floor stay" );
   assert.deepEqual( Array.from( P.MLRAdjustClassFields( e, 180 ).hole ), [ 1, 7 ] );
   assert.deepEqual( Array.from( P.MLRAdjustClassFields( e, 270 ).hole ), [ -7, 1 ] );
   assert.deepEqual( Array.from( P.MLRAdjustClassFields( e, -90 ).hole ), [ -7, 1 ] );
   const c45 = P.MLRAdjustClassFields( e, 45 ).hole;
   assert.ok( Math.abs( c45[0] - (-1*Math.SQRT1_2 + 7*Math.SQRT1_2) ) < 1e-12 && Math.abs( c45[1] - (-1*Math.SQRT1_2 - 7*Math.SQRT1_2) ) < 1e-12 );
   // Suggested and Clear suggested: a suggested amount beside the edge values
   const analysis = { rows: [ { sourceId: "S1", key: "1,0", stale: false, suggestion: { amount: 0.8 } } ] };
   const applied = Q.MLRApplySuggestions( Q.MLRNewAdjust( JSON.parse( P.MLRAdjustToJSON( a ) ) ), analysis ).adjust;
   const ae = Q.MLRAdjustReflection( applied, "S1", "1,0" );
   assert.ok( ae.amount === 0.8 && ae.by.amount === "suggested" && ae.rim === 0.35 && ae.by.edges === "hand" );
   const cleared = Q.MLRClearSuggestions( applied ).adjust;
   assert.equal( Q.MLRAdjustToJSON( cleared ), json, "Clear suggested keeps the edge values" );
   // a changed edge value marks its row stale, as a hand value does
   const rows = { rows: [ { sourceId: "S1", key: "1,0", stale: false }, { sourceId: "S1", key: "0,1", stale: false } ] };
   assert.equal( Q.MLRAnalysisMarkStale( rows, a, P.MLRAdjustSetReflection( a, "S1", "1,0", { hole: [ -1, -6.5 ] }, "hand" ) ), 1 );
   assert.ok( rows.rows[0].stale && !rows.rows[1].stale );
   // kept with the pattern, dropped with it when it moved
   const L = With( F.L, { accepted: true } );
   const result = { sources: [ { id: "S1", x: L.star.x, y: L.star.y, lattices: [ L ], ghosts: [] } ] };
   const saved = { S1: { x: L.star.x, y: L.star.y, K: L.K, cx: L.patternCentre.x, cy: L.patternCentre.y, R: L.discRadius } };
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustKeepReflections( a, saved, result, 2 ).adjust ), json, "kept" );
   const moved = { S1: Object.assign( {}, saved.S1, { cx: saved.S1.cx + 0.5*L.discRadius } ) };
   const dropped = P.MLRAdjustKeepReflections( a, moved, result, 2 );
   assert.equal( P.MLRAdjustToJSON( dropped.adjust ), P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ), "dropped" );
   // the report
   const lines = P.MLRAdjustReflectionLines( a );
   assert.ok( lines.some( l => l.indexOf( "rim +0.35, outer edge +1.2 %, soft 0.020, hole moved (-1.0, -7.0) px (by hand)" ) >= 0 ),
              lines.join( " | " ) );
   assert.equal( P.MLRAdjustEdgesText( { amount: 1.2 } ), "" );
} );

Test( "reflEdgeOutline: with edge and hole set, the outline's outer circle and hole circle lie where the render crosses half height, to a pixel; Rim and Soft edge leave it alone", () =>
{
   const F = Fixture();
   const adjust = Values( { "1,0": { edge: 0.02, hole: [ 10, -6 ] } } );
   const o = P.MLROutlineMap( Plan( F, F.L, adjust ), F.tile );
   const e = Edges( F, Layer( F, adjust ) );
   const code = (P.MLR_OUTLINE_LATTICE !== undefined) ? P.MLR_OUTLINE_LATTICE : 1;
   const W = F.tile.width;
   // the outline samples along a ray within 3 px of radius r
   const Near = ( th, r ) =>
   {
      let best = Infinity;
      for ( let d = -3; d <= 3; d += 0.1 )
      {
         const x = Math.round( F.cx + (r + d)*Math.cos( th*Math.PI/180 ) ) - F.tile.x0;
         const y = Math.round( F.cy + (r + d)*Math.sin( th*Math.PI/180 ) ) - F.tile.y0;
         if ( o.edges[y*W + x] === code )
            best = Math.min( best, Math.abs( d ) );
      }
      return best;
   };
   for ( let k = 0; k < ANGLES.length; ++k )
   {
      assert.ok( Near( ANGLES[k], e.outer[k] ) <= 1, "the outer circle at " + ANGLES[k] + ": " + Near( ANGLES[k], e.outer[k] ) );
      assert.ok( Near( ANGLES[k], e.hole[k] ) <= 1, "the hole's circle at " + ANGLES[k] + ": " + Near( ANGLES[k], e.hole[k] ) );
   }
   const o0 = P.MLROutlineMap( Plan( F, F.L, {} ), F.tile );
   assert.ok( o.edges.some( ( v, q ) => v !== o0.edges[q] ), "the values move the outline" );
   Identical( P.MLROutlineMap( Plan( F, F.L, Values( { "1,0": { rim: 0.5, soft: 0.05 } } ) ), F.tile ).edges, o0.edges, "Rim and Soft edge" );
} );

Test( "reflEdgeTime (slow): a full-size reflection (R 580 px) with all four set re-renders within 2 times its time with Outer edge and Hole moved alone (D32's aligned path, which they take) and within 5 times its time without them (design 7.31, as built)", () =>
{
   const F = Fixture();
   const L = With( F.L, { K: 80000, discRadius: 580, edgeWidth: 6, star: { x: 1000, y: 1500, rCore: 0 },
                          patternCentre: { x: 1000, y: 1500 } } );
   const c = Centre( L, 1, 0 );
   const half = Math.ceil( 1.3*580 );
   const tile = P.MLRNewTile( Math.round( c.x ) - half, Math.round( c.y ) - half, 2*half, 2*half, 1 );
   const plans = {};
   for ( const [ name, entry ] of [ [ "without", { amount: 1.1 } ], [ "aligned", { amount: 1.1, edge: 0.012, hole: [ -1, -7 ] } ],
                                    [ "all", { amount: 1.1, rim: 0.3, edge: 0.012, soft: 0.02, hole: [ -1, -7 ] } ] ] )
      plans[name] = P.MLRRemovalPlan( [ L ], 4000, 3000, 1, { adjust: P.MLRNewAdjust( Values( { "1,0": entry } ) ) } );
   const best = { without: Infinity, aligned: Infinity, all: Infinity };
   // interleaved, after three rounds untimed (the compiler settles), the
   // best of seven of each
   for ( let k = 0; k < 10; ++k )
      for ( const name in plans )
      {
         const t = process.hrtime.bigint();
         P.MLRRenderLatticeLayer( plans[name], tile, { only: { kind: "disc", item: 0, order: "1,0" } } );
         if ( k >= 3 )
            best[name] = Math.min( best[name], Number( process.hrtime.bigint() - t )/1e6 );
      }
   console.log( "      one reflection of 580 px: " + best.without.toFixed( 0 ) + " ms without, " + best.aligned.toFixed( 0 ) +
                " ms with Outer edge and Hole moved, " + best.all.toFixed( 0 ) + " ms with the four (" +
                (best.all/best.aligned).toFixed( 2 ) + " and " + (best.all/best.without).toFixed( 2 ) + " times)" );
   assert.ok( best.all <= 2*best.aligned, (best.all/best.aligned).toFixed( 2 ) + " times the aligned path" );
   assert.ok( best.all <= 5*best.without, (best.all/best.without).toFixed( 2 ) + " times the plain one" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRReflEdges.test.js - Released 2026-12-03
