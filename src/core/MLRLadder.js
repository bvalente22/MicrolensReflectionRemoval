// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRLadder.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.39
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Handles on a fitted pattern (milestone M11a; design 7.23, D68 to D70): the
 * centre and a rim point of each order of a lattice as the renderer places
 * them (the plate map from the ladder axis, the kappa warp about the
 * pattern centre, the reflector-tilt term), the outline of a lattice, the
 * handles of the Geometry fold and what a drag of one makes of the
 * lattice's ladder entry (MLRAdjust.ladder: factors on the fitted values,
 * never the values themselves).
 *
 *    c   = MLRLatticeOrderCentre( lattice, m, n, copy )
 *    p   = MLRLatticeRimPoint( lattice, m, n, copy, psi )
 *    o   = MLRLatticeOutline( lattice, width, height )
 *    hs  = MLRLadderHandles( lattice, width, height )
 *    e'  = MLRLadderDrag( base, entry, handle, point )
 *    mv  = MLRLadderMoved( base, entry )
 *
 * Pure core code (no PJSR object): the dialog draws what these return.
 */

#ifndef __MLRLadder_js
#define __MLRLadder_js

#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRAdjust.js"

#define MLR_LADDER_OUTLINE_POINTS  48      // points per rim
#define MLR_LADDER_SOLVE_STEPS     40      // ladderSolve: bisection steps
#define MLR_LADDER_FRAME_MARGIN    0.02    // a centre "in the frame": within the frame grown by 2 %

/*
 * The pattern centres of a lattice's copies: [ { cx, cy, weight } ] (one
 * without copies).
 */
function MLRLadderCopies( lattice )
{
   const pc = lattice.patternCentre;
   return MLRLatticeCopyCentres( pc.x, pc.y, lattice.copies ) || [ { cx: pc.x, cy: pc.y, weight: 1 } ];
}

/*
 * A point of direction (a, b) of copy c of a lattice as the renderer places
 * it, image px: the plate map from the ladder axis (the star), the kappa
 * warp about the copy's pattern centre (design 4.2), then the reflector-tilt
 * displacement (design 4.7). null where the direction does not propagate.
 */
function MLRLadderPlace( lattice, geometry, st, c, a, b )
{
   const p = MLRPlateMap( a, b, geometry.K );
   if ( p === null )
      return null;
   let X = p.x;
   let Y = p.y;
   const cx = c.cx - st.x;
   const cy = c.cy - st.y;
   const k = geometry.kappa;
   if ( (k > 0 || k < 0) && geometry.s > 0 )
   {
      const t1 = geometry.s/Math.sqrt( 1 - geometry.s*geometry.s );
      const vx = X - cx;
      const vy = Y - cy;
      const q = MLRKappaFactor( k, t1, Math.hypot( vx, vy )/geometry.K );
      X = cx + vx*q;
      Y = cy + vy*q;
   }
   const terms = MLRPupilTerms( geometry, st );
   if ( terms !== null && terms.tilt !== null )
   {
      const d = MLRTiltDisplacement( terms.tilt, geometry.K, p.x, p.y );
      X += d[0];
      Y += d[1];
   }
   return { x: st.x + X, y: st.y + Y };
}

/*
 * The centre of order (m, n) of copy `copy` of a lattice (as adjusted:
 * MLRAdjustLattice()), image px; null when the copy or the order does not
 * exist.
 */
function MLRLatticeOrderCentre( lattice, m, n, copy )
{
   const copies = MLRLadderCopies( lattice );
   const c = copies[(copy > 0) ? copy : 0];
   if ( c === undefined )
      return null;
   const g = MLRLatticeGeometry( lattice );
   const st = MLRStarForPatternCentre( lattice.star.x, lattice.star.y, c.cx, c.cy, lattice.K );
   const d = MLROrderDirection( m, n, g.s, st.a0, st.b0, g.phi );
   if ( !d.propagates )
      return null;
   return MLRLadderPlace( lattice, g, st, c, d.a, d.b );
}

/*
 * The pupil's edge of order (m, n) of copy `copy` at azimuth psi (rad) from
 * the disc's outward direction, image px; frac (1) the fraction of the
 * pupil radius (the hole: epsilon). null when it does not propagate.
 */
function MLRLatticeRimPoint( lattice, m, n, copy, psi, frac )
{
   const copies = MLRLadderCopies( lattice );
   const c = copies[(copy > 0) ? copy : 0];
   if ( c === undefined )
      return null;
   const g = MLRLatticeGeometry( lattice );
   const st = MLRStarForPatternCentre( lattice.star.x, lattice.star.y, c.cx, c.cy, lattice.K );
   const d = MLROrderDirection( m, n, g.s, st.a0, st.b0, g.phi );
   if ( !d.propagates )
      return null;
   const out = Math.atan2( d.b - st.b0, d.a - st.a0 );
   const NA = ((g.latticeNA > 0) ? g.latticeNA : g.NA)*((frac > 0) ? frac : 1);
   return MLRLadderPlace( lattice, g, st, c, d.a + NA*Math.cos( out + psi ), d.b + NA*Math.sin( out + psi ) );
}

/*
 * The class amplitude of order (m, n) in a lattice, > 0 when the class was
 * detected (the reference channel's, else the lattice's own).
 */
function MLRLadderAmplitude( lattice, m, n )
{
   const i = Math.max( Math.abs( m ), Math.abs( n ) );
   const j = Math.min( Math.abs( m ), Math.abs( n ) );
   const k = MLRClassIndex( i, j );
   const a = lattice.amplitudes;
   return (a !== undefined && a !== null && k < a.length) ? a[k] : 0;
}

/*
 * The outline of a lattice (design 7.23, D70): for every order up to its
 * maxOrder and every copy whose disc reaches the frame, the pupil's edge as
 * MLR_LADDER_OUTLINE_POINTS + 1 points (and the hole's when epsilon > 0).
 * { rims: [ { m, n, copy, detected, points: [ x0, y0, ... ], hole } ],
 * maxOrder }.
 */
function MLRLatticeOutline( lattice, width, height )
{
   const maxOrder = (lattice.maxOrder > 0) ? lattice.maxOrder : 2;
   const copies = MLRLadderCopies( lattice );
   const eps = (lattice.epsilon > 0) ? lattice.epsilon : 0;
   const rims = [];
   for ( let copy = 0; copy < copies.length; ++copy )
      for ( let m = -maxOrder; m <= maxOrder; ++m )
         for ( let n = -maxOrder; n <= maxOrder; ++n )
         {
            if ( m === 0 && n === 0 )
               continue;
            const Rim = f =>
            {
               const pts = [];
               for ( let k = 0; k <= MLR_LADDER_OUTLINE_POINTS; ++k )
               {
                  const p = MLRLatticeRimPoint( lattice, m, n, copy, 2*Math.PI*k/MLR_LADDER_OUTLINE_POINTS, f );
                  if ( p === null )
                     return null;
                  pts.push( p.x, p.y );
               }
               return pts;
            };
            const points = Rim( 1 );
            if ( points === null )
               continue;
            let x0 = Infinity;
            let x1 = -Infinity;
            let y0 = Infinity;
            let y1 = -Infinity;
            for ( let k = 0; k < points.length; k += 2 )
            {
               x0 = Math.min( x0, points[k] );
               x1 = Math.max( x1, points[k] );
               y0 = Math.min( y0, points[k + 1] );
               y1 = Math.max( y1, points[k + 1] );
            }
            if ( x1 < -0.5 || x0 > width - 0.5 || y1 < -0.5 || y0 > height - 0.5 )
               continue;
            rims.push( { m, n, copy, detected: MLRLadderAmplitude( lattice, m, n ) > 0, points,
                         hole: (eps > 0) ? Rim( eps ) : null } );
         }
   return { rims, maxOrder };
}

/*
 * The handles of the Geometry fold on a lattice (design 7.23, D69): scale
 * on every first-ring disc, spread on every other order up to maxOrder, a
 * rim point on each first-ring disc (a quarter turn from outward), each of
 * the first copy and with its centre in the frame (grown by 2 %); and a
 * copy handle per further copy. [ { role, m, n, copy, x, y, detected } ].
 */
function MLRLadderHandles( lattice, width, height )
{
   const out = [];
   const gx = MLR_LADDER_FRAME_MARGIN*width;
   const gy = MLR_LADDER_FRAME_MARGIN*height;
   const In = p => p !== null && p.x >= -gx && p.y >= -gy && p.x <= width - 1 + gx && p.y <= height - 1 + gy;
   const maxOrder = (lattice.maxOrder > 0) ? lattice.maxOrder : 2;
   for ( let m = -maxOrder; m <= maxOrder; ++m )
      for ( let n = -maxOrder; n <= maxOrder; ++n )
      {
         if ( m === 0 && n === 0 )
            continue;
         const c = MLRLatticeOrderCentre( lattice, m, n, 0 );
         if ( !In( c ) )
            continue;
         const first = m*m + n*n === 1;
         out.push( { role: first ? "scale" : "spread", m, n, copy: 0, x: c.x, y: c.y, detected: MLRLadderAmplitude( lattice, m, n ) > 0 } );
         if ( first )
         {
            const r = MLRLatticeRimPoint( lattice, m, n, 0, Math.PI/2 );
            if ( In( r ) )
               out.push( { role: "rim", m, n, copy: 0, x: r.x, y: r.y, detected: true } );
         }
      }
   const copies = MLRLadderCopies( lattice );
   for ( let j = 1; j < copies.length; ++j )
      out.push( { role: "copy", m: 0, n: 0, copy: j, x: copies[j].cx, y: copies[j].cy, detected: true } );
   return out;
}

/*
 * A ladder entry after a drag of a handle to point (design 7.23, "The
 * handles"). base: the lattice as the other controls draw it, without its
 * entry (the fitted values, the nudges, Disc size, Distortion); entry: the
 * entry now (or null); handle: from MLRLadderHandles(). Only the component
 * along the handle's line counts (the line from the pattern centre through
 * the disc's centre; for the rim handle from the disc's centre through the
 * handle); a copy handle takes both. Returns the new entry (the fields of
 * MLRAdjust.ladder).
 */
function MLRLadderDrag( base, entry, handle, point )
{
   const e = Object.assign( {}, entry || {} );
   const now = MLRLadderApply( base, e );
   const c0 = MLRLadderCopies( now )[0];
   if ( handle.role === "copy" )
   {
      const fitted = MLRLadderCopies( base )[handle.copy];
      const n = (base.copies || []).length;
      const list = (e.copies !== undefined && e.copies.length === n) ? e.copies.map( d => d.slice() ) : base.copies.map( () => [ 0, 0 ] );
      if ( fitted !== undefined && handle.copy - 1 < list.length )
         list[handle.copy - 1] = [ point.x - fitted.cx, point.y - fitted.cy ];
      e.copies = list;
      return e;
   }
   if ( handle.role === "rim" )
   {
      const c = MLRLatticeOrderCentre( now, handle.m, handle.n, 0 );
      const h = MLRLatticeRimPoint( now, handle.m, handle.n, 0, Math.PI/2 );
      if ( c === null || h === null )
         return e;
      const d = Math.hypot( h.x - c.x, h.y - c.y );
      const ux = (h.x - c.x)/d;
      const uy = (h.y - c.y)/d;
      const along = (point.x - c.x)*ux + (point.y - c.y)*uy;
      const r0 = (e.r !== undefined) ? e.r : 1;
      e.r = Math.min( 2, Math.max( 0.5, r0*Math.max( 1e-3, along )/d ) );
      return e;
   }
   // scale and spread: the coordinate along the line from the pattern
   // centre through the disc's centre
   const c = MLRLatticeOrderCentre( now, handle.m, handle.n, 0 );
   if ( c === null )
      return e;
   const ux0 = c.x - c0.cx;
   const uy0 = c.y - c0.cy;
   const len = Math.hypot( ux0, uy0 );
   const ux = ux0/len;
   const uy = uy0/len;
   const rho = Math.min( 2*len, Math.max( 0.5*len, (point.x - c0.cx)*ux + (point.y - c0.cy)*uy ) );
   const Coord = L =>
   {
      const p = MLRLatticeOrderCentre( L, handle.m, handle.n, 0 );
      const cc = MLRLadderCopies( L )[0];
      return (p === null) ? NaN : (p.x - cc.cx)*ux + (p.y - cc.cy)*uy;
   };
   const Bisect = ( lo, hi, Make ) =>
   {
      let flo = Coord( Make( lo ) ) - rho;
      let fhi = Coord( Make( hi ) ) - rho;
      if ( !(flo === flo) || !(fhi === fhi) || flo*fhi > 0 )
         return (Math.abs( flo ) <= Math.abs( fhi )) ? lo : hi;
      for ( let k = 0; k < MLR_LADDER_SOLVE_STEPS; ++k )
      {
         const mid = (lo + hi)/2;
         const f = Coord( Make( mid ) ) - rho;
         if ( (f < 0) === (flo < 0) )
         {
            lo = mid;
            flo = f;
         }
         else
            hi = mid;
      }
      return (lo + hi)/2;
   };
   if ( handle.role === "scale" )
   {
      e.k = Bisect( 0.5, 2, kf => MLRLadderApply( base, Object.assign( {}, e, { k: kf } ) ) );
      return e;
   }
   // spread
   if ( base.sFixed !== true )
   {
      // broadband: s, with the first ring held (K follows)
      const sNow = now.s;
      const KNow = now.K;
      const t1 = x => x/Math.sqrt( 1 - x*x );
      const Make = sf =>
      {
         const s2 = Math.min( 0.9, Math.max( 0.02, base.s*sf ) );
         return MLRLadderApply( base, Object.assign( {}, e, { s: sf, k: KNow*t1( sNow )/t1( s2 )/base.K } ) );
      };
      const sf = Bisect( 0.5, 2, Make );
      const s2 = Math.min( 0.9, Math.max( 0.02, base.s*sf ) );
      e.s = sf;
      e.k = Math.min( 2, Math.max( 0.5, KNow*t1( sNow )/t1( s2 )/base.K ) );
      return e;
   }
   // narrowband: kappa (the filter fixes s), the first ring stays
   const k0 = (base.kappa > 0 || base.kappa < 0) ? base.kappa : 0;
   const kf = Bisect( -0.5 - k0, 0.5 - k0, dk => MLRLadderApply( base, Object.assign( {}, e, { kappa: dk } ) ) );
   e.kappa = Math.min( 0.5, Math.max( -0.5, kf ) );
   return e;
}

/*
 * How far a ladder entry moves the pattern (the stale rule of D68): the
 * largest move of an order centre up to maxOrder (every copy), px, and the
 * relative change of the disc radius. { maxPx, radius }.
 */
function MLRLadderMoved( base, entry )
{
   const L = MLRLadderApply( base, entry );
   const maxOrder = (base.maxOrder > 0) ? base.maxOrder : 2;
   const copies = MLRLadderCopies( base ).length;
   let maxPx = 0;
   for ( let copy = 0; copy < copies; ++copy )
      for ( let m = -maxOrder; m <= maxOrder; ++m )
         for ( let n = -maxOrder; n <= maxOrder; ++n )
         {
            if ( m === 0 && n === 0 )
               continue;
            const a = MLRLatticeOrderCentre( base, m, n, copy );
            const b = MLRLatticeOrderCentre( L, m, n, copy );
            if ( a !== null && b !== null )
               maxPx = Math.max( maxPx, Math.hypot( b.x - a.x, b.y - a.y ) );
         }
   return { maxPx, radius: L.discRadius/base.discRadius - 1 };
}

/*
 * Fit from here (design 7.23, D72): marks at the disc centres of a lattice
 * as drawn (its first copy), for the marking mode: the opposite first-ring
 * pair with both centres in the frame, else one with one centre in the
 * frame, else one first-ring disc; and, when s was fitted, a third mark on
 * the outermost order on an axis or a diagonal whose centre is in the
 * frame, its ring typed. [ [ x, y, ring ] ] (empty when none is in reach).
 */
function MLRMarksFromLattice( lattice, width, height )
{
   const In = p => p !== null && p.x >= 0 && p.y >= 0 && p.x <= width - 1 && p.y <= height - 1;
   const C = ( m, n ) => MLRLatticeOrderCentre( lattice, m, n, 0 );
   const pairs = [ [ [ 1, 0 ], [ -1, 0 ] ], [ [ 0, 1 ], [ 0, -1 ] ], [ [ 1, 1 ], [ -1, -1 ] ], [ [ 1, -1 ], [ -1, 1 ] ] ];
   let marks = [];
   for ( const both of [ true, false ] )
   {
      for ( const [ a, b ] of pairs )
      {
         const pa = C( a[0], a[1] );
         const pb = C( b[0], b[1] );
         const ok = both ? (In( pa ) && In( pb )) : ((In( pa ) || In( pb )) && pa !== null && pb !== null);
         if ( ok )
         {
            marks = [ [ pa.x, pa.y, 1 ], [ pb.x, pb.y, 1 ] ];
            break;
         }
      }
      if ( marks.length > 0 )
         break;
   }
   if ( marks.length === 0 )
      for ( const [ m, n ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ] )
      {
         const p = C( m, n );
         if ( In( p ) )
         {
            marks = [ [ p.x, p.y, 1 ] ];
            break;
         }
      }
   if ( marks.length > 0 && lattice.sFixed !== true )
   {
      const maxOrder = (lattice.maxOrder > 0) ? lattice.maxOrder : 2;
      let best = null;
      for ( let k = maxOrder; k >= 2 && best === null; --k )
         for ( const [ m, n ] of [ [ k, 0 ], [ -k, 0 ], [ 0, k ], [ 0, -k ], [ k, k ], [ -k, -k ], [ k, -k ], [ -k, k ] ] )
         {
            const p = C( m, n );
            if ( In( p ) )
            {
               best = [ p.x, p.y, k ];
               break;
            }
         }
      if ( best !== null )
         marks.push( best );
   }
   return marks;
}

#endif   // __MLRLadder_js

// ----------------------------------------------------------------------------
// EOF MLRLadder.js - Released 2026-12-31
