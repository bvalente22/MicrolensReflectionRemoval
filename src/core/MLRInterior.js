// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRInterior.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.34
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Interior templates (milestone M10b; research R15; the owner's rulings of
 * 2026-11-30): the brightness inside the lattice discs, learned from the
 * image after acceptance, in place of the M9b ramp.
 *
 * R15 found the light inside a disc to have steps that a ramp cannot draw,
 * the same in every disc of a turn class (the orders that quarter turns
 * about the pattern centre map onto each other). The model of a disc is
 *
 *    amplitude x E( pixel ) x T( rho, psi )
 *
 * where E is the M9b disc at unit height (edges, hole, vane shadows and the
 * pupil terms, as the removal draws it) and T a template in pupil
 * coordinates (MLRInteriorValue(), MLRRenderer.js): linear hats in rho from
 * below the hole to 1.10 radii times harmonics of psi, the azimuth from the
 * order's outward direction (R15 variant 3b, which matches its best result).
 * E keeps the sliders as they are: disc size, hole size and softening
 * re-render E, and T rides along in pupil coordinates.
 *
 * The fit (MLRFitInterior()), per accepted lattice without copies:
 *
 * 1. The grid is the pipeline's maps (factor bF). Left out of every fit: the
 *    frame border of a registered image, cells at exactly 0, strips about
 *    the source's diffraction spikes (along the vane angles), and the zero
 *    orders' zone about the pattern centre.
 * 2. Each order's cells come from the renderer in capture mode (its own
 *    mapping: plate map, kappa, tilt, passband), with E and the mean pupil
 *    coordinates per cell.
 * 3. The background (MLRInteriorRingBackground()) is fitted once, on the
 *    cells between the discs only, to the data less the ghosts and the
 *    star's halo of the ghost stage. It has narrow rings about the source,
 *    the lattice fit's polynomial, and the halo's first two azimuthal
 *    harmonics on hats in ln r (R15: the halo is lopsided). Three findings
 *    on synthetic scenes with a known truth shaped it:
 *    - fitted through the discs, it takes a share of the disc model's
 *      error, the same for every disc of a class (one distance from the
 *      star), and the templates take it back;
 *    - a ring the discs cover all round has no cells of its own and is
 *      interpolated;
 *    - without the harmonics, a lopsided halo leaves a different offset
 *      under each disc.
 * 4. The target is the data less the background, the ghosts and the other
 *    lattices (and the other orders of the same lattice where they
 *    overlap). Per turn class, normal equations per disc. Each disc gets
 *    the template fitted to the OTHER discs of its class (cross-fitting,
 *    R15 section 4: sky under a disc never enters that disc's correction),
 *    regularised towards the disc's ramp where the other discs carry no
 *    data.
 * 5. The gate (D31). A class takes its templates only when both hold:
 *    - the background under its discs is known: the structure the
 *      background leaves between the discs at their distance from the
 *      source, over the discs' brightness, is at most
 *      MLR_INTERIOR_MAX_UNCERTAINTY, and no disc lies mostly in
 *      interpolated rings. A background error shared by the class is what
 *      cross-fitting cannot see;
 *    - the cross-fitted residual of its discs is lower than the ramp's by
 *      MLR_INTERIOR_GATE.
 *    Otherwise the ramp stays (near a bright star's halo, a faint lattice,
 *    a single disc).
 * 6. MLR_INTERIOR_ROUNDS rounds refit each lattice's templates with the
 *    other lattices' current models taken out.
 *
 * A template carries the shape: the core class amplitude of the reference
 * channel divides it, so every channel keeps its own amplitude.
 *
 * Returns, per lattice, lattice.interior = { orders: { "m,n": template },
 * classes: [ class report ], factor, rounds }.
 *
 * M11d (design 7.26, revision 8.12; D106 to D109, D114): under a fitted
 * table the dark side of each edge has room beyond the ramp
 * (MLRInteriorReach(), stored as interior.reach); a class whose pattern
 * fails may take a radial table (harmonics to 1), judged on its rims; the
 * edge alignment fits an amplitude, a baseline and the shift per sector on
 * half of each disc's cells (MLRInteriorHalves()) and is kept per turn
 * class on the narrow ring at the edge, read on the other half
 * (MLRInteriorEdgeRing()). MLRRegressionOptions( "m11c" ) turns all of it
 * off (interiorReach 0, interiorRadial false, alignEstimator "shift",
 * alignKeep "edgeRss").
 *
 * M11d phase B (D110, D113): a class the four-term alignment refuses tries
 * D32's shift estimator on half 0 under the same keep rule (the corner
 * discs); the discs that stay on the ramp may take the edge feet
 * (MLRInteriorFeet(), lattice.interiorFeet), set the interior also without
 * a pattern; and each disc with a table has its own rings measured on half
 * 0 and kept on half 1 (MLRInteriorOwnRings(), lattice.ownRings), drawn
 * only with the switch ownRings (MLRAdjustLattice()). "m11c" turns them
 * off too (interiorFeet false, interiorRings false; the fallback belongs to
 * the ring rule).
 */

#ifndef __MLRInterior_js
#define __MLRInterior_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRLocal.js"
#include "MLRGhostFit.js"
#include "MLRRemoval.js"
#include "MLRVaneLines.js"

#define MLR_INTERIOR_RHO_MAX          1.10    // the hats run to 1.10 disc radii (R15 variant 3b)
#define MLR_INTERIOR_BELOW_HOLE       0.15    // ... from 0.15 below the hole (0 without one)
#define MLR_INTERIOR_STEP             0.0125  // hat spacing, disc radii (R15) ...
#define MLR_INTERIOR_STEP_CELLS       2       // ... and at least two grid cells
#define MLR_INTERIOR_HARMONICS        8       // classes of four discs or more (R15)
#define MLR_INTERIOR_HARMONICS_FEW    4       // classes of two or three
#define MLR_INTERIOR_MIN_CELLS        150     // a disc with fewer usable cells is not a member
#define MLR_INTERIOR_GATE             0.05    // the template must lower the cross-fitted RSS by 5 %
#define MLR_INTERIOR_MAX_UNCERTAINTY  0.25    // ... and the background under its discs be known to a quarter of their brightness
#define MLR_INTERIOR_RIDGE            1e-3    // the pull towards the ramp, of the mean diagonal
#define MLR_INTERIOR_ROUNDS           2       // template rounds (the lattices against each other)
#define MLR_INTERIOR_BORDER_PX        48      // frame border left out on a registered image (R15)
#define MLR_INTERIOR_SPIKE_HALF_PX    40      // half width of the strips along the source's spikes (R15)
#define MLR_INTERIOR_CENTRE_RADII     1.1     // the zero orders' zone about the pattern centre, disc radii
#define MLR_INTERIOR_BG_ITERATIONS    6       // background: alternations of the rings and the polynomial
#define MLR_INTERIOR_BG_HALO_KNOTS    10      // ... and the halo's harmonics 1 and 2 on 10 hats in ln r (R15)
#define MLR_INTERIOR_RING_MIN_CELLS   8       // a ring with fewer cells between the discs is interpolated
#define MLR_INTERIOR_BG_MIN_CELLS     500     // fewer cells between the discs in all: no background, no template
#define MLR_INTERIOR_FOOTPRINT_RADII  0.08    // the background leaves every disc out, grown by 0.08 radii (R15: 90 px)
#define MLR_ALIGN_SECTOR_DEG          15      // D32: edge displacements in 15 degree sectors (R15) ...
#define MLR_ALIGN_BAND                0.09    // ... from the cells within 0.09 radii of each edge
#define MLR_ALIGN_EDGE_ZONE           0.06    // the gate's edge zone: within 0.06 radii of an edge
#define MLR_ALIGN_ORDER               2       // a Fourier series of order 2 per edge (R15: 3.5 px rms left)
#define MLR_ALIGN_MAX                 0.04    // alignMax: at most 0.04 radii anywhere
#define MLR_ALIGN_STEP                0.01    // the edge moved +/- 0.01 radii for the derivative
#define MLR_ALIGN_MIN_CELLS           20      // a sector with fewer cells in the band is left out
#define MLR_ALIGN_ROUNDS              4       // linearised rounds (a 7 px shift needs 3 on a 6 px edge)
#define MLR_INTERIOR_VANE_ZONE        0.13    // M10f: the vane zone's residual, within 0.13 radii of a centre line
#define MLR_INTERIOR_VANE_MIN_CELLS   3       // vaneLinesMinCells: the family's shadow at least 3 cells wide
// M11d (design 7.26, revision 8.12)
#define MLR_INTERIOR_REACH_MIN        0.05    // interiorReachMin: the room reaches max( w, 0.05 radii ) beyond an edge (D108) ...
#define MLR_INTERIOR_REACH_LEVEL      0.02    // interiorReachLevel: ... where the as-built edge has less light than this
#define MLR_INTERIOR_REACH_HOLE       0.9     // the hole's reach is at most 0.9 of the hole's radius
#define MLR_INTERIOR_RIM_ZONE         0.06    // the radial candidate's rim: within 0.06 radii of an edge, or in the room (D109)
#define MLR_ALIGN_MIN_CELLS4          30      // alignMinCells4: a sector of the four-term estimator (D106)
#define MLR_ALIGN_WEIGHT_FLOOR        0.002   // the series' weights 1/( sigma^2 + 0.002^2 ) (radii)
#define MLR_ALIGN_SOLVE_RIDGE         1e-6    // the four-term solve's ridge, of each diagonal
#define MLR_ALIGN_RING_BAND           0.08    // alignRingBand: the keep rule's ring within 0.08 radii of an edge (D107)
#define MLR_ALIGN_GATE                0.05    // alignGate: the ring score 5 % lower
#define MLR_ALIGN_PAIR_SECTORS        9       // a class of two: nine measured outer sectors on each disc
#define MLR_RING_BIN                  0.004   // ringBin: radial bins of 0.004 radii (at least half a cell)
#define MLR_RING_SECTOR_DEG           30      // the ring score's sectors (image azimuth)
#define MLR_RING_MIN_BIN_CELLS        6       // a bin with fewer cells has no mean
#define MLR_RING_MIN_BINS             8       // a sector and edge with fewer bins is left out
#define MLR_RING_VANE_DEG             6       // cells within 6 degrees of a vane azimuth are left out
// M11d phase B: the edge feet (D110) and each reflection's own rings (D113)
#define MLR_FEET_MIN_DISCS            6       // feetMinDiscs: fewer member discs, no feet
#define MLR_FEET_GATE                 0.03    // feetGate: the feet zones' cross-fitted RSS 3 % lower ...
#define MLR_FEET_MAX                  4       // feetMax: the table clamped to 0 ... 4
#define MLR_FEET_RING                 0.06    // the baseline: the median in a ring 0.06 radii just beyond the foot ...
#define MLR_FEET_RING_MIN_CELLS       20      // ... of at least 20 usable cells
#define MLR_RINGS_SECTORS             8       // the rings' sectors (45 degrees of the image azimuth)
#define MLR_RINGS_FROM                0.10    // the bins run from eps - 0.10 ...
#define MLR_RINGS_TO                  1.10    // ... to 1.10 radii
#define MLR_RINGS_RUN                 0.064   // ringRun: the running mean over +/- 0.064 radii ...
#define MLR_RINGS_RUN_MEASURED        0.75    // ... with at least three quarters of its bins measured
#define MLR_RINGS_MIN_CELLS           10      // ringMinCells: a bin with fewer cells has no mean
#define MLR_RINGS_GATE                0.25    // ringGate: half 1's narrow sum a quarter lower with the table out
#define MLR_RINGS_OTHER               1e-3    // a cell where another disc of the item draws more than 0.1 % of the class amplitude is left out

// ----------------------------------------------------------------------------
// Turn classes and the template basis
// ----------------------------------------------------------------------------

/*
 * The turn class of order (m,n): the member of its orbit under the quarter
 * turn (m, n) -> (-n, m) with m > 0 and n >= 0, as "m,n". (2,1) and (1,2)
 * are different classes: the mirror halves of the core class (2,1), which
 * R15 found to differ (the vanes are not on the lattice's mirror lines).
 */
function MLRInteriorTurnKey( m, n )
{
   let a = m;
   let b = n;
   for ( let k = 0; k < 4; ++k )
   {
      if ( a > 0 && b >= 0 )
         return a + "," + b;
      const t = a;
      a = -b;
      b = t;
   }
   return m + "," + n;
}

/*
 * The template layout of a lattice on a grid of factor f: { rho0, step,
 * count } (MLRInteriorValue()). reach (M11d, D108; optional): the room of
 * MLRInteriorReach(); the hats then run from max( 0, eps - max( 0.15,
 * reachHole/R + step ) ) to max( 1.10, 1 + reachOuter/R + step ), reachOuter
 * and reachHole the room's px (MLRInteriorReachPx()), so that the table can
 * draw it. Without it (or with a room inside that range) the layout is the
 * as-built one.
 */
function MLRInteriorLayout( geometry, f, reach )
{
   const R = geometry.R0;
   const want = Math.max( MLR_INTERIOR_STEP, MLR_INTERIOR_STEP_CELLS*f/R );
   let below = MLR_INTERIOR_BELOW_HOLE;
   let rhoMax = MLR_INTERIOR_RHO_MAX;
   if ( reach !== undefined && reach !== null )
   {
      const px = MLRInteriorReachPx( geometry, reach, f );
      rhoMax = Math.max( MLR_INTERIOR_RHO_MAX, 1 + px.outer/R + want );
      below = Math.max( MLR_INTERIOR_BELOW_HOLE, px.hole/R + want );
   }
   const rho0 = (geometry.epsilon > 0) ? Math.max( 0, geometry.epsilon - below ) : 0;
   const count = Math.max( 2, Math.ceil( (rhoMax - rho0)/want ) + 1 );
   return { rho0, step: (rhoMax - rho0)/(count - 1), count };
}

// ----------------------------------------------------------------------------
// M11d (design 7.26): the halves and the room beyond the ramp
// ----------------------------------------------------------------------------

/*
 * The fitted centre of order (m,n)'s disc on the image, before any
 * alignment or nudge (the centre of MLRReflItems()): the star plus the plate
 * map of the order's direction at the lattice's grating sine. { x, y }.
 */
function MLRInteriorDiscCentre( star, geometry, m, n )
{
   const o = MLROrderDirection( m, n, geometry.s, star.a0 || 0, star.b0 || 0, geometry.phi );
   const z = Math.sqrt( Math.max( 1e-9, 1 - o.a*o.a - o.b*o.b ) );
   return { x: star.x + geometry.K*o.a/z, y: star.y + geometry.K*o.b/z };
}

/*
 * D114: the half (0 or 1) of each cell q[] of a disc on the tile: with a
 * the image azimuth of the cell's centre about the disc's fitted centre
 * (MLRInteriorDiscCentre()), in degrees from 0 to 360, the half is
 * floor( a/2 ) mod 2. It depends on the cell and the unaligned centre only,
 * so it is fixed once per disc whatever the alignment does, and the local
 * scorer of design 9.3 (k) reads the same halves on any grid. Whatever is
 * measured on a disc's own cells uses half 0; its verdict half 1.
 */
function MLRInteriorHalves( tile, centre, q )
{
   const W = tile.width;
   const f = tile.scale;
   const out = new Uint8Array( q.length );
   for ( let t = 0; t < q.length; ++t )
   {
      const x = MLRTileCentre( tile.x0, q[t] % W, f );
      const y = MLRTileCentre( tile.y0, Math.floor( q[t]/W ), f );
      let a = Math.atan2( y - centre.y, x - centre.x )*180/Math.PI;
      if ( a < 0 )
         a += 360;
      if ( a >= 360 )
         a -= 360;
      out[t] = Math.floor( a/2 ) % 2;
   }
   return out;
}

/*
 * D108: the room beyond the ramp of a lattice geometry. Per edge, reach =
 * max( w, interiorReachMin R ) px (w its fitted width: edgeWidth, or
 * holeEdgeWidth where the hole has its own; the hole's reach at most 0.9 of
 * its radius). An edge gets room when the as-built edge profile (the ramp,
 * with the tail where the lattice has one, at full resolution) has less
 * than interiorReachLevel of the disc's light at -reach (the profile at
 * full resolution, W = sqrt( 1 + w^2 )): its dark side is then stretched by
 * s = reach/( w/2 ) (w at least 1 px), 2 or more. Otherwise s = 1: a tail
 * that reaches that far is the room already.
 *
 * options: interiorReach ("auto"; 0, false or "off": none), interiorReachMin,
 * interiorReachLevel. Returns { outer, hole } (the two factors), or null when
 * both are 1.
 */
function MLRInteriorReach( geometry, options )
{
   const mode = MLROption( options, "interiorReach", "auto" );
   if ( mode === 0 || mode === false || mode === "off" || mode === null )
      return null;
   const R = geometry.R0;
   const reachMin = MLROption( options, "interiorReachMin", MLR_INTERIOR_REACH_MIN );
   const level = MLROption( options, "interiorReachLevel", MLR_INTERIOR_REACH_LEVEL );
   const tau = (geometry.edgeTail > 0 && geometry.edgeTailLength > 0) ? geometry.edgeTail : 0;
   const L = (tau > 0) ? geometry.edgeTailLength : 0;
   const Stretch = ( w, cap ) =>
   {
      const W = Math.sqrt( 1 + w*w );
      const half = Math.max( 1, w )/2;
      let reach = Math.max( w, reachMin*R );
      if ( cap !== null )
         reach = Math.min( reach, cap );
      if ( !(reach > half) || !(MLREdgeProfileValue( -reach, W, tau, L ) < level) )
         return 1;
      return reach/half;
   };
   const w = (geometry.edgeWidth > 0) ? geometry.edgeWidth : 0;
   const outer = Stretch( w, null );
   let hole = 1;
   if ( geometry.epsilon > 0 )
      hole = Stretch( (geometry.holeEdgeWidth >= 0) ? geometry.holeEdgeWidth : w, MLR_INTERIOR_REACH_HOLE*geometry.epsilon*R );
   return (outer === 1 && hole === 1) ? null : { outer, hole };
}

/*
 * The room's reach in full-resolution px per edge as a grid of factor f
 * draws it (default 1): { outer, hole }, s sqrt( f^2 + w^2 )/2 for an edge
 * with room (s > 1; the renderer stretches the grid's own ramp) and 0 for
 * one without.
 */
function MLRInteriorReachPx( geometry, reach, f )
{
   const w = (geometry.edgeWidth > 0) ? geometry.edgeWidth : 0;
   const wh = (geometry.holeEdgeWidth >= 0) ? geometry.holeEdgeWidth : w;
   const scale = (f > 1) ? f : 1;
   const Px = ( s, width ) => (s > 1) ? s*Math.sqrt( scale*scale + width*width )/2 : 0;
   if ( reach === undefined || reach === null )
      return { outer: 0, hole: 0 };
   return { outer: Px( reach.outer, w ), hole: (geometry.epsilon > 0) ? Px( reach.hole, wh ) : 0 };
}

/*
 * D108: the prior's factor q( rho_k ) per knot of a layout with room: 1 on
 * the lit side, and on the dark side of an edge with room c_fit( d )/
 * c_fit( d/s ) (zero where the stretched edge is zero), d = the knot's
 * signed distance to the edge in px (rho R; positive into the lit annulus)
 * and c_fit the as-built edge profile at the grid's ramp width sqrt( f^2 +
 * w^2 ). So a table equal to the ramp times q, drawn on the stretched edge,
 * is the as-built ramp to within the hats' interpolation. Returns a
 * Float64Array( layout.count ).
 */
function MLRInteriorRoomPrior( geometry, layout, reach, f )
{
   const q = new Float64Array( layout.count ).fill( 1 );
   if ( reach === undefined || reach === null )
      return q;
   const R = geometry.R0;
   const eps = (geometry.epsilon > 0) ? geometry.epsilon : 0;
   const tau = (geometry.edgeTail > 0 && geometry.edgeTailLength > 0) ? geometry.edgeTail : 0;
   const L = (tau > 0) ? geometry.edgeTailLength : 0;
   const w = (geometry.edgeWidth > 0) ? geometry.edgeWidth : 0;
   const wh = (geometry.holeEdgeWidth >= 0) ? geometry.holeEdgeWidth : w;
   const W = Math.sqrt( f*f + w*w );
   const Wh = Math.sqrt( f*f + wh*wh );
   const Ratio = ( d, s, width ) =>
   {
      const stretched = MLREdgeProfileValue( d/s, width, tau, L );
      return (stretched > 0) ? MLREdgeProfileValue( d, width, tau, L )/stretched : 0;
   };
   for ( let k = 0; k < layout.count; ++k )
   {
      const rho = layout.rho0 + k*layout.step;
      if ( reach.outer > 1 && rho > 1 )
         q[k] *= Ratio( (1 - rho)*R, reach.outer, W );
      if ( eps > 0 && reach.hole > 1 && rho < eps )
         q[k] *= Ratio( (rho - eps)*R, reach.hole, Wh );
   }
   return q;
}

/*
 * The sparse basis row of a cell: the 2 (2H + 1) entries of
 * E B_k( rho ) trig_t( psi ) into idx and val; returns their number.
 */
function MLRInteriorRow( layout, H, E, rho, ct, st, idx, val )
{
   const stride = 2*H + 1;
   let t = (rho - layout.rho0)/layout.step;
   if ( !(t > 0) )
      t = 0;
   else if ( t > layout.count - 1 )
      t = layout.count - 1;
   let k = Math.floor( t );
   if ( k > layout.count - 2 )
      k = layout.count - 2;
   const w = t - k;
   const a0 = E*(1 - w);
   const a1 = E*w;
   const p0 = k*stride;
   const p1 = p0 + stride;
   idx[0] = p0;
   val[0] = a0;
   idx[stride] = p1;
   val[stride] = a1;
   let ch = 1;
   let sh = 0;
   for ( let h = 1; h <= H; ++h )
   {
      const cn = ch*ct - sh*st;
      sh = sh*ct + ch*st;
      ch = cn;
      idx[2*h - 1] = p0 + 2*h - 1;
      val[2*h - 1] = a0*ch;
      idx[2*h] = p0 + 2*h;
      val[2*h] = a0*sh;
      idx[stride + 2*h - 1] = p1 + 2*h - 1;
      val[stride + 2*h - 1] = a1*ch;
      idx[stride + 2*h] = p1 + 2*h;
      val[stride + 2*h] = a1*sh;
   }
   return 2*stride;
}

// ----------------------------------------------------------------------------
// Cells
// ----------------------------------------------------------------------------

/*
 * The cells of the grid left out of every fit (0) or usable (1): the frame
 * border of a registered image, cells at exactly 0 (a registration's fill),
 * strips about the source's spikes, the zero orders' zone about the pattern
 * centre.
 */
function MLRInteriorUsable( tile, data, item, flags )
{
   const W = tile.width;
   const H = tile.height;
   const f = tile.scale;
   const allow = new Uint8Array( W*H );
   const registered = flags !== null && flags !== undefined && (flags.registered === true || flags.warped === true);
   const border = registered ? Math.ceil( MLR_INTERIOR_BORDER_PX/f ) : 0;
   const sx = item.source.x;
   const sy = item.source.y;
   const pc = item.lattice.patternCentre;
   const zone = MLR_INTERIOR_CENTRE_RADII*item.geometry.R0;
   const zone2 = zone*zone;
   const spikes = [];
   const v = item.geometry.vanes;
   if ( v !== null && v !== undefined && v.anglesDeg !== undefined )
      for ( const a of v.anglesDeg )
         spikes.push( { x: Math.cos( a*Math.PI/180 ), y: Math.sin( a*Math.PI/180 ) } );
   const half = MLR_INTERIOR_SPIKE_HALF_PX + f/2;
   for ( let j = 0; j < H; ++j )
   {
      MLRHeartbeat();
      const y = MLRTileCentre( tile.y0, j, f );
      for ( let i = 0; i < W; ++i )
      {
         const q = j*W + i;
         if ( i < border || j < border || i >= W - border || j >= H - border )
            continue;
         const d = data[q];
         if ( d === 0 || d !== d )
            continue;
         const x = MLRTileCentre( tile.x0, i, f );
         if ( (x - pc.x)*(x - pc.x) + (y - pc.y)*(y - pc.y) < zone2 )
            continue;
         let onSpike = false;
         for ( const s of spikes )
            if ( Math.abs( (x - sx)*s.y - (y - sy)*s.x ) < half )
            {
               onSpike = true;
               break;
            }
         if ( !onSpike )
            allow[q] = 1;
      }
   }
   return allow;
}

/*
 * The cells of order (m,n) of a plan item on the tile, from the renderer in
 * capture mode: { q: Int32Array, E, rho, ct, st: Float64Array } (E the
 * disc at unit height, summed over the passband; rho and psi its weighted
 * means). buf: { E, R, C, S, scratch } of the tile size, zero (left zero).
 * reach (M11d; optional): the room beyond the ramp, with which E is
 * captured (as an order with a table is drawn).
 */
function MLRInteriorOrderCells( tile, item, m, n, buf, reach )
{
   return MLRRenderOrderCells( tile, item.star, item.geometry, m, n, buf, reach );
}

// ----------------------------------------------------------------------------
// Background
// ----------------------------------------------------------------------------

/*
 * A Uint8Array of the grid: 1 within g cells (Chebyshev distance) of a cell
 * where unit > 0.
 */
function MLRInteriorGrow( unit, W, H, g )
{
   const row = new Uint8Array( W*H );
   for ( let j = 0; j < H; ++j )
   {
      let last = -1e9;
      for ( let i = 0; i < W; ++i )
      {
         if ( unit[j*W + i] > 0 )
            last = i;
         if ( i - last <= g )
            row[j*W + i] = 1;
      }
      last = 1e9;
      for ( let i = W - 1; i >= 0; --i )
      {
         if ( unit[j*W + i] > 0 )
            last = i;
         if ( last - i <= g )
            row[j*W + i] = 1;
      }
   }
   const out = new Uint8Array( W*H );
   for ( let i = 0; i < W; ++i )
   {
      let last = -1e9;
      for ( let j = 0; j < H; ++j )
      {
         if ( row[j*W + i] )
            last = j;
         if ( j - last <= g )
            out[j*W + i] = 1;
      }
      last = 1e9;
      for ( let j = H - 1; j >= 0; --j )
      {
         if ( row[j*W + i] )
            last = j;
         if ( last - j <= g )
            out[j*W + i] = 1;
      }
   }
   return out;
}

/*
 * Fills the rings without a level (known[k] 0) by linear interpolation of
 * the level between the nearest known rings on either side (the slope is
 * set to 0); beyond the last known ring on one side, its level.
 */
function MLRInteriorFillRings( a0, a1, known, rings )
{
   let last = -1;
   for ( let k = 0; k <= rings; ++k )
   {
      if ( k < rings && !known[k] )
         continue;
      // rings last + 1 ... k - 1 are unknown
      for ( let u = last + 1; u < k; ++u )
      {
         a1[u] = 0;
         if ( last >= 0 && k < rings )
            a0[u] = a0[last] + (a0[k] - a0[last])*(u - last)/(k - last);
         else if ( last >= 0 )
            a0[u] = a0[last];
         else if ( k < rings )
            a0[u] = a0[k];
         else
            a0[u] = 0;
      }
      last = k;
   }
}

/*
 * The background of the template fit, of the same form as the lattice
 * fit's (MLRLatticeSystem()): a level and a slope in each narrow ring about
 * the source (rings of max( 1, 0.02 r ) grid cells, so the star's halo is
 * followed closely), plus a polynomial of five terms over the frame. A ring
 * is a whole circle and the discs cover only part of it, so the cells
 * between the discs pin its level: a disc's interior cannot trade with the
 * halo. With a cruder background the templates took the halo, an error
 * every disc of a class shares, which cross-fitting cannot see.
 *
 * residual: the data less the ghosts; usable: the cells to fit, which are
 * never inside a disc (MLRFitInterior() leaves every footprint out, grown):
 * a background fitted through the discs takes a share of any error of the
 * disc model there, the same for every disc of a class at one distance from
 * the star, and the templates then take it back. Fitted by alternating the rings (2 x 2 solves)
 * and the polynomial, MLR_INTERIOR_BG_ITERATIONS times. Returns the
 * background on the grid { values: Float64Array, measured: Uint8Array (1
 * where the cell's ring had enough cells of its own, 0 where it was
 * interpolated) }, or null with fewer than MLR_INTERIOR_BG_MIN_CELLS usable
 * cells. A ring with too few takes its
 * level from its neighbours (MLRInteriorFillRings()).
 */
function MLRInteriorRingBackground( tile, residual, usable, source, fullWidth, fullHeight )
{
   const W = tile.width;
   const H = tile.height;
   const n = W*H;
   const f = tile.scale;
   // ring index and t in [-1, 1] per cell
   const ring = new Int32Array( n );
   const tt = new Float32Array( n );
   const linear = 50;
   const growth = Math.log( 1.02 );
   let rings = 0;
   for ( let j = 0; j < H; ++j )
   {
      const dy = (MLRTileCentre( tile.y0, j, f ) - source.y)/f;
      for ( let i = 0; i < W; ++i )
      {
         const r = Math.hypot( (MLRTileCentre( tile.x0, i, f ) - source.x)/f, dy );
         let k;
         let lo;
         let hi;
         if ( r < linear )
         {
            k = Math.floor( r );
            lo = k;
            hi = k + 1;
         }
         else
         {
            const e = Math.floor( Math.log( r/linear )/growth );
            k = linear + e;
            lo = linear*Math.exp( e*growth );
            hi = lo*1.02;
         }
         const q = j*W + i;
         ring[q] = k;
         tt[q] = 2*(r - lo)/(hi - lo) - 1;
         if ( k + 1 > rings )
            rings = k + 1;
      }
   }
   // the global part: the lattice fit's polynomial (u, v, u^2, uv, v^2 about
   // the frame centre) and, because R15 found the halo lopsided, its first
   // two azimuthal harmonics about the source on MLR_INTERIOR_BG_HALO_KNOTS
   // hats in ln r. A lopsided halo puts a different offset under each disc
   // of a class, which round rings cannot follow. Sparse: 13 of the
   // columns per cell.
   const xc = (fullWidth - 1)/2;
   const yc = (fullHeight - 1)/2;
   const sc = Math.max( fullWidth, fullHeight )/2;
   const K = MLR_INTERIOR_BG_HALO_KNOTS;
   const lnMin = Math.log( Math.max( 1, f ) );
   const lnMax = Math.log( Math.hypot( Math.max( source.x, fullWidth - source.x ),
                                       Math.max( source.y, fullHeight - source.y ) ) + f );
   const dln = (lnMax - lnMin)/(K - 1);
   const P = 5 + 4*K;
   const gIdx = new Int32Array( 13 );
   const gVal = new Float64Array( 13 );
   const harm = new Float64Array( 4 );
   function GlobalAt( q )
   {
      const x = MLRTileCentre( tile.x0, q % W, f );
      const y = MLRTileCentre( tile.y0, Math.floor( q/W ), f );
      const u = (x - xc)/sc;
      const v = (y - yc)/sc;
      gVal[0] = u;
      gVal[1] = v;
      gVal[2] = u*u;
      gVal[3] = u*v;
      gVal[4] = v*v;
      for ( let p = 0; p < 5; ++p )
         gIdx[p] = p;
      const dx = x - source.x;
      const dy = y - source.y;
      const r = Math.max( 1, Math.hypot( dx, dy ) );
      const ct = dx/r;
      const st = dy/r;
      harm[0] = ct;
      harm[1] = st;
      harm[2] = ct*ct - st*st;
      harm[3] = 2*st*ct;
      let t = (Math.log( r ) - lnMin)/dln;
      t = (t < 0) ? 0 : ((t > K - 1) ? K - 1 : t);
      const k = Math.min( Math.floor( t ), K - 2 );
      const w = t - k;
      for ( let e = 0; e < 4; ++e )
      {
         gIdx[5 + e] = 5 + k*4 + e;
         gVal[5 + e] = (1 - w)*harm[e];
         gIdx[9 + e] = 5 + (k + 1)*4 + e;
         gVal[9 + e] = w*harm[e];
      }
   }
   const a0 = new Float64Array( rings );
   const a1 = new Float64Array( rings );
   const c = new Float64Array( P );
   const poly = new Float64Array( n );
   let knownRings = new Uint8Array( rings );
   for ( let it = 0; it < MLR_INTERIOR_BG_ITERATIONS; ++it )
   {
      MLRHeartbeat( "interior" );
      // the rings, given the polynomial
      const s0 = new Float64Array( rings );
      const s1 = new Float64Array( rings );
      const s2 = new Float64Array( rings );
      const b0 = new Float64Array( rings );
      const b1 = new Float64Array( rings );
      for ( let q = 0; q < n; ++q )
         if ( usable[q] )
         {
            const k = ring[q];
            const t = tt[q];
            const y = residual[q] - poly[q];
            s0[k] += 1;
            s1[k] += t;
            s2[k] += t*t;
            b0[k] += y;
            b1[k] += t*y;
         }
      const known = new Uint8Array( rings );
      knownRings = known;
      for ( let k = 0; k < rings; ++k )
      {
         const det = s0[k]*s2[k] - s1[k]*s1[k];
         a0[k] = 0;
         a1[k] = 0;
         if ( s0[k] >= MLR_INTERIOR_RING_MIN_CELLS && det > 1e-9*s0[k]*s0[k] )
         {
            a0[k] = (s2[k]*b0[k] - s1[k]*b1[k])/det;
            a1[k] = (s0[k]*b1[k] - s1[k]*b0[k])/det;
            known[k] = 1;
         }
      }
      // a ring the discs cover all round (first orders and diagonals of a
      // dense lattice) takes its level from the nearest rings on either side,
      // linearly in the ring index (about ln r): the halo model of the base
      // has taken the steep part, so what is left varies slowly
      MLRInteriorFillRings( a0, a1, known, rings );
      // the global part, given the rings
      const N = new Float64Array( P*P );
      const b = new Float64Array( P );
      for ( let q = 0; q < n; ++q )
         if ( usable[q] )
         {
            const y = residual[q] - (a0[ring[q]] + a1[ring[q]]*tt[q]);
            GlobalAt( q );
            for ( let p = 0; p < 13; ++p )
            {
               const ip = gIdx[p];
               const vp = gVal[p];
               b[ip] += vp*y;
               for ( let s = 0; s < 13; ++s )
                  if ( gIdx[s] <= ip )
                     N[ip*P + gIdx[s]] += vp*gVal[s];
            }
         }
      let trace = 0;
      for ( let p = 0; p < P; ++p )
      {
         for ( let s = 0; s < p; ++s )
            N[s*P + p] = N[p*P + s];
         trace += N[p*P + p];
      }
      for ( let p = 0; p < P; ++p )
         N[p*P + p] += 1e-9*trace/P + 1e-300;
      const L = MLRCholesky( N, P );
      if ( L !== null )
      {
         const x = MLRCholeskySolve( L, P, b );
         for ( let p = 0; p < P; ++p )
            c[p] = x[p];
      }
      for ( let q = 0; q < n; ++q )
      {
         GlobalAt( q );
         let v = 0;
         for ( let p = 0; p < 13; ++p )
            v += c[gIdx[p]]*gVal[p];
         poly[q] = v;
      }
   }
   // too few cells between the discs: no background estimate
   let cells = 0;
   for ( let q = 0; q < n && cells < MLR_INTERIOR_BG_MIN_CELLS; ++q )
      cells += usable[q];
   if ( cells < MLR_INTERIOR_BG_MIN_CELLS )
      return null;
   const values = new Float64Array( n );
   const measured = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
   {
      values[q] = poly[q] + a0[ring[q]] + a1[ring[q]]*tt[q];
      measured[q] = knownRings[ring[q]];
   }
   return { values, measured };
}

// ----------------------------------------------------------------------------
// The fit of one lattice
// ----------------------------------------------------------------------------

/*
 * The templates of one plan item (steps 2 to 5) against target (the data
 * less everything but this item, on the tile), the reference channel ref.
 * Returns { orders, classes, model (this item's model on the tile with the
 * templates where used, the ramp elsewhere), discs ({ "m,n": { q, v } }:
 * each order's own model at its cells, as model has it), reach (the room
 * of MLRInteriorReach(), or null) }.
 *
 * M11d (design 7.26): every order is captured with the room beyond the ramp
 * (D108; options.interiorReach), and the prior of its tables is the ramp on
 * the stretched edge (MLRInteriorRoomPrior()). Per class the candidates of
 * D31's gate are, in order (D109): the pattern (as built); else, when the
 * background under the class is known, a radial table (harmonics to 1 on
 * the same hats; options.interiorRadial), used when it lowers the
 * cross-fitted sum of squares on the rims (within MLR_INTERIOR_RIM_ZONE
 * radii of an edge or in the room) by the gate and the whole disc's not at
 * all. The class report gains candidate ("ramp", "pattern" or "radial"),
 * rimRatio and the rim sums rssRimRamp and rssRimCross; for a radial class
 * rssCross, rssEdgeCross and rssVaneCross are the radial table's (the
 * pattern's are kept in report.pattern).
 */
function MLRInteriorFitItem( tile, item, target, usable, ref, options, uncertainty )
{
   const W = tile.width;
   const n = W*tile.height;
   const f = tile.scale;
   // M11d (D108): the room beyond the ramp under every table of this item
   const reach = MLRInteriorReach( item.geometry, options );
   const layout = MLRInteriorLayout( item.geometry, f, reach );
   const ridgeRel = MLROption( options, "ridge", MLR_INTERIOR_RIDGE );
   const gate = MLROption( options, "gate", MLR_INTERIOR_GATE );
   const maxUncertainty = MLROption( options, "maxUncertainty", MLR_INTERIOR_MAX_UNCERTAINTY );
   const radial = MLROption( options, "interiorRadial", true ) !== false;
   const buf = { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
                 scratch: new Float32Array( n ) };
   // every order of the item: its ramp model (amplitude x render) and cells
   const orders = [];
   const itemModel = new Float64Array( n );
   for ( let j = 0; j < item.classes.length; ++j )
   {
      const amp = item.amplitudes[ref][j];
      for ( const [ m, k ] of item.classes[j].orders )
      {
         MLRHeartbeat( "interior" );
         const ramp = new Float32Array( n );
         const ranges = [];
         MLRRenderOrder( tile, item.star, item.geometry, m, k, { out: ramp, edgeWidth: item.geometry.edgeWidth, ranges } );
         const cells = MLRInteriorOrderCells( tile, item, m, k, buf, reach );
         const rampAt = new Float64Array( cells.q.length );
         for ( let t = 0; t < cells.q.length; ++t )
         {
            rampAt[t] = amp*ramp[cells.q[t]];
            itemModel[cells.q[t]] += rampAt[t];
         }
         const unit = MLROrderDirection( m, k, 1, 0, 0, item.geometry.phi );
         const unitLength = Math.hypot( unit.a, unit.b );
         orders.push( { m, n: k, j, amp, key: MLRInteriorTurnKey( m, k ), cells, rampAt, dx: unit.a/unitLength, dy: unit.b/unitLength,
                        gradient: MLRClassGradient( item.geometry, { i: Math.max( Math.abs( m ), Math.abs( k ) ),
                                                                     j: Math.min( Math.abs( m ), Math.abs( k ) ) } ) } );
      }
   }

   // M10f (design 7.24, step 9): the vane zone, where the keep rule of the
   // vane lines reads the residual: usable cells from eps + 0.06 to 0.94
   // radii within 0.13 radii of a vane line
   const vz = item.geometry.vanes;
   const vaneNormals = (vz !== null && vz !== undefined && vz.mode !== "mask" && vz.width > 0) ?
                       vz.anglesDeg.map( a => [ -Math.sin( a*Math.PI/180 ), Math.cos( a*Math.PI/180 ) ] ) : [];
   // (D292: the lines' distance from the middle)
   const vaneBeside = (vaneNormals.length > 0) ? MLRVaneOffsets( vz ) : [];
   const rhoIn = ((item.geometry.epsilon > 0) ? item.geometry.epsilon : 0) + MLR_VANE_LINES_RHO_IN;
   const InVane = ( o, t ) =>
   {
      if ( vaneNormals.length === 0 )
         return false;
      const rho = o.cells.rho[t];
      if ( rho < rhoIn || rho > MLR_VANE_LINES_RHO_OUT )
         return false;
      const ct = o.cells.ct[t];
      const st = o.cells.st[t];
      const u = rho*(ct*o.dx - st*o.dy);
      const v = rho*(st*o.dx + ct*o.dy);
      for ( let k = 0; k < vaneNormals.length; ++k )
         if ( Math.abs( u*vaneNormals[k][0] + v*vaneNormals[k][1] - vaneBeside[k] ) <= MLR_INTERIOR_VANE_ZONE )
            return true;
      return false;
   };
   // M11d (D109): the rims, where the radial candidate is judged: within
   // MLR_INTERIOR_RIM_ZONE radii of an edge, or in the room beyond it
   const roomPx = MLRInteriorReachPx( item.geometry, reach, f );
   const rimOut = roomPx.outer/item.geometry.R0;
   const rimHole = roomPx.hole/item.geometry.R0;
   const roomQ = MLRInteriorRoomPrior( item.geometry, layout, reach, f );
   // per turn class: normal equations per member, cross-fitted solutions,
   // the gate
   const byKey = {};
   for ( const o of orders )
      (byKey[o.key] = byKey[o.key] || []).push( o );
   const out = { orders: {}, classes: [], discs: {}, reach };
   const model = Float64Array.from( itemModel );
   for ( const key in byKey )
   {
      const all = byKey[key];
      const report = { key, coreClass: all[0].j, members: [], harmonics: 0, coefficients: 0, rssRamp: 0, rssCross: 0,
                       rssEdgeRamp: 0, rssEdgeCross: 0, rssVaneRamp: 0, rssVaneCross: 0, rssRimRamp: 0, rssRimCross: 0,
                       contrast: NaN, used: false, candidate: "ramp", rimRatio: NaN, reason: "" };
      const eps = (item.geometry.epsilon > 0) ? item.geometry.epsilon : -1;
      const InEdge = rho => Math.abs( rho - 1 ) < MLR_ALIGN_EDGE_ZONE || Math.abs( rho - eps ) < MLR_ALIGN_EDGE_ZONE;
      const InRim = rho => Math.abs( rho - 1 ) < MLR_INTERIOR_RIM_ZONE || (rho > 1 && rho <= 1 + rimOut) ||
                           (eps > 0 && (Math.abs( rho - eps ) < MLR_INTERIOR_RIM_ZONE || (rho < eps && rho >= eps - rimHole)));
      out.classes.push( report );
      if ( !(all[0].amp > 0) )
      {
         report.reason = "no amplitude";
         continue;
      }
      // members: orders with enough usable cells; each keeps its usable
      // cells and its target there (the other orders' ramps taken out)
      const members = [];
      for ( const o of all )
      {
         const use = [];
         for ( let t = 0; t < o.cells.q.length; ++t )
            if ( usable[o.cells.q[t]] )
               use.push( t );
         if ( use.length >= MLR_INTERIOR_MIN_CELLS )
            members.push( Object.assign( o, { use } ) );
      }
      report.members = members.map( o => o.m + "," + o.n );
      // how well the background under the discs is known (step 5): the
      // structure it leaves between the discs at the members' distances from
      // the source, over the discs' brightness; a disc mostly in rings the
      // background had to interpolate is not known. A background error is the
      // same for every disc of a class (one distance from the star), so a
      // template would take it and cross-fitting could not see it
      if ( uncertainty !== undefined && uncertainty !== null && members.length > 0 )
      {
         const ratios = [];
         for ( const o of members )
         {
            let rMin = Infinity;
            let rMax = 0;
            let m = 0;
            let interpolated = 0;
            for ( const t of o.use )
            {
               const q = o.cells.q[t];
               const r = Math.hypot( MLRTileCentre( tile.x0, q % W, f ) - uncertainty.source.x,
                                     MLRTileCentre( tile.y0, Math.floor( q/W ), f ) - uncertainty.source.y );
               rMin = Math.min( rMin, r );
               rMax = Math.max( rMax, r );
               m += o.rampAt[t];
               if ( !uncertainty.measured[q] )
                  ++interpolated;
            }
            let s2 = 0;
            let count = 0;
            for ( const b of uncertainty.blocks )
               if ( b.r >= rMin && b.r <= rMax )
               {
                  s2 += b.m*b.m;
                  ++count;
               }
            const mean = m/o.use.length;
            ratios.push( (2*interpolated > o.use.length || count < 4 || !(mean > 0)) ? Infinity : Math.sqrt( s2/count )/mean );
         }
         ratios.sort( ( a, b ) => a - b );
         report.contrast = ratios[Math.floor( (ratios.length - 1)/2 )];
      }
      if ( members.length < 2 )
      {
         report.reason = (members.length === 0) ? "no disc in the frame" : "one disc: nothing to cross-fit";
         continue;
      }
      // the ramp's sums on the members' cells
      for ( const o of members )
      {
         let rss = 0;
         for ( const t of o.use )
         {
            const q = o.cells.q[t];
            const y = target[q] - (itemModel[q] - o.rampAt[t]);
            const r = y - o.rampAt[t];
            rss += r*r;
            if ( InEdge( o.cells.rho[t] ) )
               report.rssEdgeRamp += r*r;
            if ( InVane( o, t ) )
               report.rssVaneRamp += r*r;
            if ( InRim( o.cells.rho[t] ) )
               report.rssRimRamp += r*r;
         }
         o.rssRamp = rss;
         report.rssRamp += rss;
      }
      // the cross-fitted tables of harmonics H2 on the layout's hats: each
      // member from the others, regularised towards the ramp (on the
      // stretched edge, D108), with their residual sums on the members' cells
      const CrossFit = ( H2 ) =>
      {
         const stride = 2*H2 + 1;
         const p = layout.count*stride;
         const idx = new Int32Array( 2*stride );
         const val = new Float64Array( 2*stride );
         // the ramp as a template (absolute: amplitude x ramp), the prior
         const prior = MLRInteriorFromRamp( all[0].gradient, layout.rho0, layout.step, layout.count, H2 ).coef;
         for ( let a = 0; a < p; ++a )
            prior[a] *= all[0].amp;
         if ( reach !== null )
            for ( let k = 0; k < layout.count; ++k )
               if ( roomQ[k] !== 1 )
                  for ( let c = 0; c < stride; ++c )
                     prior[k*stride + c] *= roomQ[k];
         const normals = [];
         for ( const o of members )
         {
            MLRHeartbeat( "interior" );
            const N = new Float64Array( p*p );
            const b = new Float64Array( p );
            for ( const t of o.use )
            {
               const q = o.cells.q[t];
               const y = target[q] - (itemModel[q] - o.rampAt[t]);
               const count = MLRInteriorRow( layout, H2, o.cells.E[t], o.cells.rho[t], o.cells.ct[t], o.cells.st[t], idx, val );
               for ( let a = 0; a < count; ++a )
               {
                  const ia = idx[a];
                  const va = val[a];
                  b[ia] += va*y;
                  const rowA = ia*p;
                  for ( let c = 0; c < count; ++c )
                     if ( idx[c] <= ia )
                        N[rowA + idx[c]] += va*val[c];
               }
            }
            normals.push( { N, b } );
         }
         const fit = { harmonics: H2, p, x: [], rss: 0, rssEdge: 0, rssVane: 0, rssRim: 0, failed: false };
         for ( let i = 0; i < members.length; ++i )
         {
            MLRHeartbeat( "interior" );
            const o = members[i];
            const A = new Float64Array( p*p );
            const b = new Float64Array( p );
            for ( let e = 0; e < members.length; ++e )
               if ( e !== i )
               {
                  const Ne = normals[e].N;
                  const be = normals[e].b;
                  for ( let a = 0; a < p*p; ++a )
                     A[a] += Ne[a];
                  for ( let a = 0; a < p; ++a )
                     b[a] += be[a];
               }
            let trace = 0;
            for ( let a = 0; a < p; ++a )
            {
               for ( let c = 0; c < a; ++c )
                  A[c*p + a] = A[a*p + c];
               trace += A[a*p + a];
            }
            const lambda = ridgeRel*Math.max( trace/p, 1e-30 );
            for ( let a = 0; a < p; ++a )
            {
               A[a*p + a] += lambda;
               b[a] += lambda*prior[a];
            }
            const L = MLRCholesky( A, p );
            const x = (L !== null) ? MLRCholeskySolve( L, p, b ) : null;
            fit.x.push( x );
            if ( x === null )
               fit.failed = true;
            // the cross-fitted residual on this member's cells
            let rss = 0;
            const tpl = { rho0: layout.rho0, step: layout.step, count: layout.count, harmonics: H2, coef: x, mirror: false };
            for ( const t of o.use )
            {
               const q = o.cells.q[t];
               const y = target[q] - (itemModel[q] - o.rampAt[t]);
               let v = (x !== null) ? o.cells.E[t]*MLRInteriorValue( tpl, o.cells.rho[t], o.cells.ct[t], o.cells.st[t] ) : 0;
               if ( v < 0 )
                  v = 0;
               const r = y - ((x !== null) ? v : o.rampAt[t]);
               rss += r*r;
               if ( InEdge( o.cells.rho[t] ) )
                  fit.rssEdge += r*r;
               if ( InVane( o, t ) )
                  fit.rssVane += r*r;
               if ( InRim( o.cells.rho[t] ) )
                  fit.rssRim += r*r;
            }
            fit.rss += rss;
         }
         return fit;
      };
      // the pattern (D31, as built)
      const H = (members.length >= 4) ? MLR_INTERIOR_HARMONICS : MLR_INTERIOR_HARMONICS_FEW;
      const pattern = CrossFit( H );
      report.harmonics = H;
      report.coefficients = pattern.p;
      report.rssCross = pattern.rss;
      report.rssEdgeCross = pattern.rssEdge;
      report.rssVaneCross = pattern.rssVane;
      report.rssRimCross = pattern.rssRim;
      report.rimRatio = (report.rssRimRamp > 0) ? pattern.rssRim/report.rssRimRamp : NaN;
      const uncertain = uncertainty !== undefined && uncertainty !== null && !(report.contrast <= maxUncertainty);
      let chosen = null;
      if ( pattern.failed )
         report.reason = "a solve failed";
      else if ( uncertain )
         report.reason = Number.isFinite( report.contrast ) ?
                         "the background under the discs is uncertain by " + report.contrast.toFixed( 2 ) +
                         " of their brightness: the ramp is safer" :
                         "the background under the discs is not known (rings the discs cover all round): the ramp is safer";
      else if ( !(report.rssCross < (1 - gate)*report.rssRamp) )
         report.reason = "the ramp predicts the discs as well (cross-fitted RSS " +
                         (report.rssCross/report.rssRamp).toFixed( 3 ) + " of the ramp's)";
      else
         chosen = pattern;
      // M11d (D109): the radial table, for a class whose pattern did not pass
      // and whose background is known; judged on the rims, the whole disc a
      // veto
      if ( chosen === null && radial && !uncertain )
      {
         const radialFit = CrossFit( 1 );
         const rimRatio = (report.rssRimRamp > 0) ? radialFit.rssRim/report.rssRimRamp : NaN;
         report.radial = { rssCross: radialFit.rss, rssEdgeCross: radialFit.rssEdge, rssVaneCross: radialFit.rssVane,
                           rssRimCross: radialFit.rssRim, rimRatio };
         if ( !radialFit.failed && radialFit.rssRim <= (1 - gate)*report.rssRimRamp && radialFit.rss <= report.rssRamp )
         {
            report.pattern = { harmonics: H, rssCross: report.rssCross, rssEdgeCross: report.rssEdgeCross,
                               rssVaneCross: report.rssVaneCross, rssRimCross: report.rssRimCross, rimRatio: report.rimRatio,
                               reason: report.reason };
            report.harmonics = 1;
            report.coefficients = radialFit.p;
            report.rssCross = radialFit.rss;
            report.rssEdgeCross = radialFit.rssEdge;
            report.rssVaneCross = radialFit.rssVane;
            report.rssRimCross = radialFit.rssRim;
            report.rimRatio = rimRatio;
            report.reason = "the pattern did not pass (" + report.pattern.reason + "); a radial profile predicts the rims " +
                            "better (cross-fitted RSS " + rimRatio.toFixed( 3 ) + " of the ramp's there, " +
                            (radialFit.rss/report.rssRamp).toFixed( 3 ) + " over the whole disc)";
            chosen = radialFit;
         }
         else
            report.reason += "; nor a radial profile (cross-fitted RSS " + (Number.isFinite( rimRatio ) ? rimRatio.toFixed( 3 ) : "-") +
                             " of the ramp's at the rims, " + (radialFit.rss/report.rssRamp).toFixed( 3 ) + " over the whole disc)";
      }
      if ( chosen === null )
         continue;
      report.used = true;
      report.candidate = (chosen === pattern) ? "pattern" : "radial";
      // the templates (shape: divided by the class amplitude); an order of
      // the class that is not a member takes the mean of the members'
      const Hc = chosen.harmonics;
      const p = chosen.p;
      const Template = coef => (report.candidate === "radial") ?
         { rho0: layout.rho0, step: layout.step, count: layout.count, harmonics: Hc, coef, mirror: false, radial: true } :
         { rho0: layout.rho0, step: layout.step, count: layout.count, harmonics: Hc, coef, mirror: false };
      const mean = new Float64Array( p );
      for ( let i = 0; i < members.length; ++i )
      {
         const o = members[i];
         const coef = new Float64Array( p );
         for ( let a = 0; a < p; ++a )
         {
            coef[a] = chosen.x[i][a]/o.amp;
            mean[a] += coef[a]/members.length;
         }
         out.orders[o.m + "," + o.n] = Template( coef );
      }
      for ( const o of all )
         if ( out.orders[o.m + "," + o.n] === undefined )
            out.orders[o.m + "," + o.n] = Template( Float64Array.from( mean ) );
      // this class's part of the item's model, with its templates
      for ( const o of all )
      {
         const tpl = out.orders[o.m + "," + o.n];
         for ( let t = 0; t < o.cells.q.length; ++t )
         {
            const q = o.cells.q[t];
            let v = o.amp*o.cells.E[t]*MLRInteriorValue( tpl, o.cells.rho[t], o.cells.ct[t], o.cells.st[t] );
            if ( v < 0 )
               v = 0;
            model[q] += v - o.rampAt[t];
         }
      }
   }
   // each order's own model at its cells (the keep rule of the alignment
   // reads a disc's own model, D107)
   for ( const o of orders )
   {
      const tpl = (out.orders[o.m + "," + o.n] !== undefined) ? out.orders[o.m + "," + o.n] : null;
      const v = new Float64Array( o.cells.q.length );
      for ( let t = 0; t < v.length; ++t )
      {
         if ( tpl === null )
            v[t] = o.rampAt[t];
         else
         {
            const x = o.amp*o.cells.E[t]*MLRInteriorValue( tpl, o.cells.rho[t], o.cells.ct[t], o.cells.st[t] );
            v[t] = (x > 0) ? x : 0;
         }
      }
      out.discs[o.m + "," + o.n] = { q: o.cells.q, v };
   }
   out.model = model;
   return out;
}

// ----------------------------------------------------------------------------
// Edge alignment (D32; warped images)
// ----------------------------------------------------------------------------

/*
 * A Fourier series of order K (lowered to what the sectors carry: 3 (2K + 1)
 * of them) of the displacements d[] at azimuths psi[] (radians), with R15's
 * ridge on the harmonics: [ c0, c1, s1, c2, s2 ] (zeros past the order).
 * w (M11d, D106; optional): a weight per sector, normalised here to a mean
 * of 1 so that the ridge keeps its size; without it every sector counts
 * once, as built.
 */
function MLRAlignSeries( psi, d, K, w )
{
   const out = new Float64Array( 5 );
   const n = d.length;
   let order = K;
   while ( order > 0 && n < 3*(2*order + 1) )
      --order;
   if ( n < 3 )
      return out;
   const p = 2*order + 1;
   const N = new Float64Array( p*p );
   const b = new Float64Array( p );
   const row = new Float64Array( p );
   const weighted = w !== undefined && w !== null;
   let wMean = 0;
   if ( weighted )
   {
      for ( let k = 0; k < n; ++k )
         wMean += w[k]/n;
      if ( !(wMean > 0) )
         return out;
   }
   for ( let k = 0; k < n; ++k )
   {
      row[0] = 1;
      for ( let h = 1; h <= order; ++h )
      {
         row[2*h - 1] = Math.cos( h*psi[k] );
         row[2*h] = Math.sin( h*psi[k] );
      }
      if ( weighted )
      {
         const wk = w[k]/wMean;
         for ( let a = 0; a < p; ++a )
         {
            b[a] += wk*row[a]*d[k];
            for ( let c = 0; c < p; ++c )
               N[a*p + c] += wk*row[a]*row[c];
         }
         continue;
      }
      for ( let a = 0; a < p; ++a )
      {
         b[a] += row[a]*d[k];
         for ( let c = 0; c < p; ++c )
            N[a*p + c] += row[a]*row[c];
      }
   }
   for ( let h = 1; h <= order; ++h )
   {
      const ridge = 0.05*n*h*h/16;
      N[(2*h - 1)*p + 2*h - 1] += ridge;
      N[2*h*p + 2*h] += ridge;
   }
   const L = MLRCholesky( N, p );
   if ( L === null )
      return out;
   const x = MLRCholeskySolve( L, p, b );
   for ( let a = 0; a < p; ++a )
      out[a] = x[a];
   return out;
}

/*
 * The largest |d( psi )| of a series (sampled every 5 degrees).
 */
function MLRAlignReach( c )
{
   let worst = 0;
   for ( let k = 0; k < 72; ++k )
   {
      const a = k*Math.PI/36;
      worst = Math.max( worst, Math.abs( c[0] + c[1]*Math.cos( a ) + c[2]*Math.sin( a ) + c[3]*Math.cos( 2*a ) +
                                         c[4]*Math.sin( 2*a ) ) );
   }
   return worst;
}

/*
 * D32: the edge alignment of every disc of one plan item whose class uses a
 * template (a pattern or, M11d, a radial table), against the item's current
 * model. Per disc and edge, the radial displacement in 15 degree sectors
 * (vane sectors left out), the derivative from the disc rendered with that
 * edge moved by +/- one step. A Fourier series of order 2 per edge follows;
 * the first harmonic the two edges share is a translation of the disc.
 * Bounded at MLR_ALIGN_MAX radii; MLR_ALIGN_ROUNDS rounds.
 *
 * The estimator per sector (options.alignEstimator):
 * - "amplitude" (M11d, D106; the default): on the disc's half-0 cells of
 *   the band (MLRInteriorHalves(), D114), least squares of the leftover r =
 *   a M + delta D + c0 + c1 x (M the disc's own model, x = rho - rho_edge;
 *   r, M and D over the disc's mean model brightness), by Cholesky with a
 *   ridge of 1e-6 of each diagonal. A sector counts with at least
 *   MLR_ALIGN_MIN_CELLS4 cells, a solve, |delta| < 2 MLR_ALIGN_MAX and its
 *   error sigma = sqrt( s^2 (N^-1)_dd ) <= MLR_ALIGN_MAX; the series weights
 *   it by 1/( sigma^2 + MLR_ALIGN_WEIGHT_FLOOR^2 ). A brighter sector is
 *   taken by the amplitude, not read as a larger disc;
 * - "shift" (D32 as built, MLRRegressionOptions( "m11c" )): delta = sum r D/
 *   sum D^2 on every cell of the band, unweighted.
 * options also carry interiorReach (the discs are drawn with the room of
 * MLRInteriorReach(), as the templates were fitted).
 *
 * templates: { "m,n": template } (the item's, from MLRInteriorFitItem()).
 * scope (M11d phase B, the per-class fallback; optional): { only: [ "m,n" ]
 * (the discs to align; the other discs with a template are held in the
 * model at fixed[ "m,n" ], or unaligned), fixed: { "m,n": alignment },
 * half0 (true: the "shift" estimator reads half 0 of the band only, D114) }.
 * Returns { align: { "m,n": { tx, ty, outer, hole } }, report: [ per disc:
 * { order, sectors: { outer, hole }, rmsPx: { outer, hole }, aRms: { outer,
 * hole } (four terms: the rms of a over the sectors used), txPx, tyPx,
 * outerPx, holePx } ] }.
 */
function MLRInteriorAlignItem( tile, item, target, usable, ref, templates, options, scope )
{
   const W = tile.width;
   const n = W*tile.height;
   const f = tile.scale;
   const g0 = item.geometry;
   const eps = (g0.epsilon > 0) ? g0.epsilon : 0;
   const NA = (g0.latticeNA > 0) ? g0.latticeNA : g0.NA;
   const Rpx = g0.K*NA;
   const fourTerm = MLROption( options, "alignEstimator", "amplitude" ) !== "shift";
   const reach = MLRInteriorReach( g0, options );
   const buf = { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
                 scratch: new Float32Array( n ) };
   const vanes = MLRVaneAzimuths( g0.vanes, [ 1, eps ] );
   const sectors = Math.round( 360/MLR_ALIGN_SECTOR_DEG );
   const only = (scope !== undefined && scope !== null && Array.isArray( scope.only )) ? scope.only : null;
   const fixedMap = (scope !== undefined && scope !== null && scope.fixed !== undefined && scope.fixed !== null) ? scope.fixed : {};
   const shiftHalf0 = !fourTerm && scope !== undefined && scope !== null && scope.half0 === true;
   // the discs to align, and (with a scope) the discs held where they are
   const discs = [];
   const held = [];
   for ( let j = 0; j < item.classes.length; ++j )
      for ( const [ m, k ] of item.classes[j].orders )
      {
         const tpl = templates[m + "," + k];
         if ( tpl === undefined || tpl === null || tpl.feet === true )
            continue;
         if ( only !== null && only.indexOf( m + "," + k ) < 0 )
         {
            held.push( { m, n: k, key: m + "," + k, amp: item.amplitudes[ref][j], tpl } );
            continue;
         }
         const u = MLROrderDirection( m, k, 1, 0, 0, g0.phi );
         const len = Math.hypot( u.a, u.b );
         discs.push( { m, n: k, key: m + "," + k, amp: item.amplitudes[ref][j], tpl, dx: u.a/len, dy: u.b/len,
                       centre: MLRInteriorDiscCentre( item.star, g0, m, k ),
                       align: { tx: 0, ty: 0, outer: new Float64Array( 5 ), hole: new Float64Array( 5 ) }, report: null } );
      }
   if ( discs.length === 0 )
      return { align: {}, report: [] };
   const AlignMap = ( extra ) =>
   {
      const map = {};
      for ( const d of held )
         if ( fixedMap[d.key] !== undefined && fixedMap[d.key] !== null )
            map[d.key] = fixedMap[d.key];
      for ( const d of discs )
         map[d.key] = (extra !== undefined && extra.disc === d) ? extra.align : d.align;
      return map;
   };
   // the model of one disc under an alignment map: { q -> value } as arrays
   const DiscModel = ( d, map ) =>
   {
      const it = Object.assign( {}, item, { geometry: Object.assign( {}, g0, { align: map } ) } );
      const cells = MLRInteriorOrderCells( tile, it, d.m, d.n, buf, reach );
      const v = new Float64Array( cells.q.length );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const x = d.amp*cells.E[t]*MLRInteriorValue( d.tpl, cells.rho[t], cells.ct[t], cells.st[t] );
         v[t] = (x > 0) ? x : 0;
      }
      return { cells, v };
   };
   const Shifted = ( a, edge, h ) =>
   {
      const b = { tx: a.tx, ty: a.ty, outer: Float64Array.from( a.outer ), hole: Float64Array.from( a.hole ) };
      b[edge][0] += h;
      return b;
   };
   // the held discs' models, once (their alignment does not change here)
   const heldModel = (held.length > 0) ? new Float64Array( n ) : null;
   for ( const d of held )
   {
      MLRHeartbeat( "interior" );
      const v = DiscModel( d, AlignMap() );
      for ( let t = 0; t < v.cells.q.length; ++t )
         heldModel[v.cells.q[t]] += v.v[t];
   }
   for ( let round = 0; round < MLR_ALIGN_ROUNDS; ++round )
   {
      // every disc's current model, and the item's
      const model = (heldModel !== null) ? Float64Array.from( heldModel ) : new Float64Array( n );
      for ( const d of discs )
      {
         MLRHeartbeat( "interior" );
         d.cur = DiscModel( d, AlignMap() );
         for ( let t = 0; t < d.cur.cells.q.length; ++t )
            model[d.cur.cells.q[t]] += d.cur.v[t];
      }
      for ( const d of discs )
      {
         MLRHeartbeat( "interior" );
         const cells = d.cur.cells;
         const where = new Map();
         for ( let t = 0; t < cells.q.length; ++t )
            where.set( cells.q[t], t );
         const report = { order: d.key, sectors: { outer: 0, hole: 0 }, rmsPx: { outer: NaN, hole: NaN },
                          aRms: { outer: NaN, hole: NaN } };
         // the four-term estimator: the disc's mean model brightness and its
         // half-0 cells (D114)
         let meanM = 0;
         let half0 = null;
         if ( fourTerm )
         {
            let s = 0;
            let c = 0;
            for ( let t = 0; t < cells.q.length; ++t )
               if ( d.cur.v[t] > 0 )
               {
                  s += d.cur.v[t];
                  ++c;
               }
            meanM = (c > 0 && s > 0) ? s/c : 1;
            half0 = MLRInteriorHalves( tile, d.centre, cells.q );
         }
         else if ( shiftHalf0 )
            half0 = MLRInteriorHalves( tile, d.centre, cells.q );
         const step = {};
         for ( const edge of (eps > 0) ? [ "outer", "hole" ] : [ "outer" ] )
         {
            const rhoE = (edge === "outer") ? 1 : eps;
            const plus = DiscModel( d, AlignMap( { disc: d, align: Shifted( d.align, edge, MLR_ALIGN_STEP ) } ) );
            const minus = DiscModel( d, AlignMap( { disc: d, align: Shifted( d.align, edge, -MLR_ALIGN_STEP ) } ) );
            const D = new Float64Array( cells.q.length );
            for ( let t = 0; t < plus.cells.q.length; ++t )
            {
               const at = where.get( plus.cells.q[t] );
               if ( at !== undefined )
                  D[at] += plus.v[t]/(2*MLR_ALIGN_STEP);
            }
            for ( let t = 0; t < minus.cells.q.length; ++t )
            {
               const at = where.get( minus.cells.q[t] );
               if ( at !== undefined )
                  D[at] -= minus.v[t]/(2*MLR_ALIGN_STEP);
            }
            const Sector = t =>
            {
               const cp = cells.ct[t]*d.dx - cells.st[t]*d.dy;
               const sp = cells.st[t]*d.dx + cells.ct[t]*d.dy;
               let a = Math.atan2( sp, cp );
               if ( a < 0 )
                  a += 2*Math.PI;
               return Math.min( sectors - 1, Math.floor( a/(2*Math.PI)*sectors ) );
            };
            const VaneSector = mid => vanes.some( v => Math.abs( ((mid - v + 540) % 360) - 180 ) < MLR_ALIGN_SECTOR_DEG/2 + 3 );
            const psi = [];
            const dd = [];
            const ww = [];
            const aa = [];
            if ( fourTerm )
            {
               // per sector the 4 x 4 normal equations of ( M, D, 1, x )
               const sN = new Float64Array( sectors*16 );
               const sB = new Float64Array( sectors*4 );
               const sYY = new Float64Array( sectors );
               const sCount = new Int32Array( sectors );
               const row = new Float64Array( 4 );
               for ( let t = 0; t < cells.q.length; ++t )
               {
                  const q = cells.q[t];
                  if ( !usable[q] || half0[t] !== 0 || Math.abs( cells.rho[t] - rhoE ) >= MLR_ALIGN_BAND )
                     continue;
                  const j = Sector( t );
                  const y = (target[q] - model[q])/meanM;
                  row[0] = d.cur.v[t]/meanM;
                  row[1] = D[t]/meanM;
                  row[2] = 1;
                  row[3] = cells.rho[t] - rhoE;
                  for ( let a = 0; a < 4; ++a )
                  {
                     sB[j*4 + a] += row[a]*y;
                     for ( let c = 0; c < 4; ++c )
                        sN[j*16 + a*4 + c] += row[a]*row[c];
                  }
                  sYY[j] += y*y;
                  ++sCount[j];
               }
               for ( let j = 0; j < sectors; ++j )
               {
                  const mid = (j + 0.5)*MLR_ALIGN_SECTOR_DEG;
                  if ( VaneSector( mid ) || sCount[j] < MLR_ALIGN_MIN_CELLS4 )
                     continue;
                  const N4 = sN.slice( j*16, j*16 + 16 );
                  for ( let a = 0; a < 4; ++a )
                     N4[a*4 + a] += MLR_ALIGN_SOLVE_RIDGE*N4[a*4 + a] + 1e-300;
                  const L4 = MLRCholesky( N4, 4 );
                  if ( L4 === null )
                     continue;
                  const b4 = sB.slice( j*4, j*4 + 4 );
                  const beta = MLRCholeskySolve( L4, 4, b4 );
                  const col = MLRCholeskySolve( L4, 4, Float64Array.from( [ 0, 1, 0, 0 ] ) );
                  let fitted = 0;
                  for ( let a = 0; a < 4; ++a )
                     fitted += beta[a]*b4[a];
                  const s2 = Math.max( 0, sYY[j] - fitted )/Math.max( 1, sCount[j] - 4 );
                  const v2 = s2*col[1];
                  const delta = beta[1];
                  if ( !(Math.abs( delta ) < 2*MLR_ALIGN_MAX) || !(v2 >= 0) || !(Math.sqrt( v2 ) <= MLR_ALIGN_MAX) )
                     continue;
                  psi.push( mid*Math.PI/180 );
                  dd.push( delta );
                  ww.push( 1/(v2 + MLR_ALIGN_WEIGHT_FLOOR*MLR_ALIGN_WEIGHT_FLOOR) );
                  aa.push( beta[0] );
               }
            }
            else
            {
               // D32 as built: one term on every cell of the band
               const sRD = new Float64Array( sectors );
               const sDD = new Float64Array( sectors );
               const sN = new Int32Array( sectors );
               for ( let t = 0; t < cells.q.length; ++t )
               {
                  const q = cells.q[t];
                  if ( !usable[q] || Math.abs( cells.rho[t] - rhoE ) >= MLR_ALIGN_BAND || (half0 !== null && half0[t] !== 0) )
                     continue;
                  const j = Sector( t );
                  const r = target[q] - model[q];
                  sRD[j] += r*D[t];
                  sDD[j] += D[t]*D[t];
                  ++sN[j];
               }
               for ( let j = 0; j < sectors; ++j )
               {
                  const mid = (j + 0.5)*MLR_ALIGN_SECTOR_DEG;
                  if ( VaneSector( mid ) )
                     continue;
                  if ( sN[j] < MLR_ALIGN_MIN_CELLS || !(sDD[j] > 0) )
                     continue;
                  const delta = sRD[j]/sDD[j];
                  if ( !(Math.abs( delta ) < 2*MLR_ALIGN_MAX) )
                     continue;
                  psi.push( mid*Math.PI/180 );
                  dd.push( delta );
               }
            }
            report.sectors[edge] = dd.length;
            report.rmsPx[edge] = (dd.length > 0) ? Rpx*Math.sqrt( dd.reduce( ( s, x ) => s + x*x, 0 )/dd.length ) : NaN;
            if ( fourTerm )
               report.aRms[edge] = (aa.length > 0) ? Math.sqrt( aa.reduce( ( s, x ) => s + x*x, 0 )/aa.length ) : NaN;
            step[edge] = fourTerm ? MLRAlignSeries( psi, dd, MLR_ALIGN_ORDER, ww ) : MLRAlignSeries( psi, dd, MLR_ALIGN_ORDER );
         }
         // the increment: the first harmonic the edges share is a translation
         const o = step.outer;
         const h = (step.hole !== undefined) ? step.hole : null;
         const tx = (h !== null) ? 0.5*(o[1] + h[1]) : o[1];
         const ty = (h !== null) ? 0.5*(o[2] + h[2]) : o[2];
         const a = d.align;
         a.tx += tx*Rpx;
         a.ty += ty*Rpx;
         for ( let c = 0; c < 5; ++c )
         {
            a.outer[c] += o[c] - ((c === 1) ? tx : ((c === 2) ? ty : 0));
            if ( h !== null )
               a.hole[c] += h[c] - ((c === 1) ? tx : ((c === 2) ? ty : 0));
         }
         // the bounds
         const t = Math.hypot( a.tx, a.ty )/Rpx;
         if ( t > MLR_ALIGN_MAX )
         {
            a.tx *= MLR_ALIGN_MAX/t;
            a.ty *= MLR_ALIGN_MAX/t;
         }
         for ( const e of [ a.outer, a.hole ] )
         {
            const reachE = MLRAlignReach( e );
            if ( reachE > MLR_ALIGN_MAX )
               for ( let c = 0; c < 5; ++c )
                  e[c] *= MLR_ALIGN_MAX/reachE;
         }
         d.report = report;
      }
   }
   const align = {};
   for ( const d of discs )
      align[d.key] = { tx: d.align.tx, ty: d.align.ty, outer: d.align.outer, hole: d.align.hole };
   return { align, report: discs.map( d => Object.assign( {}, d.report, { txPx: d.align.tx, tyPx: d.align.ty,
                                                                          outerPx: MLRAlignReach( d.align.outer )*Rpx,
                                                                          holePx: MLRAlignReach( d.align.hole )*Rpx } ) ) };
}

// ----------------------------------------------------------------------------
// M11d: the keep rule of the alignment (design 7.26, D107)
// ----------------------------------------------------------------------------

/*
 * The cells of order (m,n) of a plan item out to 1 + extra radii, for
 * scoring: { q, rho (Float64Array: the pupil radius of the item's geometry
 * without alignment), phi (the image azimuth of the pupil offset, radians),
 * half (MLRInteriorHalves()) }. Captured from a disc of radius ( 1 + extra
 * ) R with no hole, no vanes, no table and a 1 px edge (as
 * MLRReflPupilCoords() does), so the plate map, kappa and the tilt are the
 * renderer's.
 */
function MLRInteriorRingCells( tile, item, m, n, buf, extra )
{
   const g = item.geometry;
   const NA = (g.latticeNA > 0) ? g.latticeNA : g.NA;
   const Rw = g.R0*(1 + extra);
   const NAw = Rw/Math.sqrt( Rw*Rw + g.K*g.K );
   const cap = Object.assign( {}, g, { NA: NAw, latticeNA: NAw, R0: Rw, epsilon: 0, vanes: null, interior: null, align: null,
                                       edgeWidth: 1, holeEdgeWidth: -1, edgeTail: 0, edgeTailLength: 0, obliquity: false,
                                       vaneLines: null } );
   const cells = MLRRenderOrderCells( tile, item.star, cap, m, n, buf );
   const k = NAw/NA;
   const u = MLROrderDirection( m, n, 1, 0, 0, g.phi );
   const len = Math.hypot( u.a, u.b );
   const dx = u.a/len;
   const dy = u.b/len;
   const rho = new Float64Array( cells.q.length );
   const phi = new Float64Array( cells.q.length );
   for ( let t = 0; t < cells.q.length; ++t )
   {
      rho[t] = cells.rho[t]*k;
      phi[t] = Math.atan2( cells.st[t]*dx + cells.ct[t]*dy, cells.ct[t]*dx - cells.st[t]*dy );
   }
   return { q: cells.q, rho, phi, half: MLRInteriorHalves( tile, MLRInteriorDiscCentre( item.star, g, m, n ), cells.q ) };
}

/*
 * D107: the edge ring score of one disc. Its half-1 cells within
 * MLR_ALIGN_RING_BAND radii of an edge (cells within MLR_RING_VANE_DEG of a
 * vane azimuth left out), in sectors of MLR_RING_SECTOR_DEG of the image
 * azimuth and radial bins of ringBin = max( MLR_RING_BIN R, f/2 ) px. Per
 * bin with at least MLR_RING_MIN_BIN_CELLS cells, the mean leftover and the
 * mean of the disc's own model M; per sector and edge with at least
 * MLR_RING_MIN_BINS bins, the bin means fitted with a M + c0 + c1 x
 * (weights the bins' cell counts, x the bin's distance from the edge) and
 * the remainder kept: the narrow part, with the amplitude and the baseline
 * out. The score is the sum over bins of count x remainder^2.
 *
 * ring: { rho, phi, half } (MLRInteriorRingCells()); r[], M[]: the leftover
 * and the disc's own model at the same cells (r NaN: not usable); geo: {
 * eps, R (px), f, vanesDeg (the arms' azimuths, MLRVaneAzimuths()) }.
 * Returns { score, sectors, bins }.
 */
function MLRInteriorEdgeRing( ring, r, M, geo )
{
   const band = MLR_ALIGN_RING_BAND;
   const binR = Math.max( MLR_RING_BIN*geo.R, geo.f/2 )/geo.R;
   const nb = Math.max( 1, Math.ceil( 2*band/binR ) );
   const ns = Math.round( 360/MLR_RING_SECTOR_DEG );
   const edges = (geo.eps > 0) ? [ 1, geo.eps ] : [ 1 ];
   const vanes = geo.vanesDeg || [];
   const size = edges.length*ns*nb;
   const cnt = new Float64Array( size );
   const sr = new Float64Array( size );
   const sm = new Float64Array( size );
   for ( let t = 0; t < ring.rho.length; ++t )
   {
      if ( ring.half[t] !== 1 || !(r[t] === r[t]) )
         continue;
      let a = ring.phi[t]*180/Math.PI;
      if ( a < 0 )
         a += 360;
      if ( vanes.some( v => Math.abs( ((a - v) % 360 + 540) % 360 - 180 ) < MLR_RING_VANE_DEG ) )
         continue;
      const j = Math.min( ns - 1, Math.floor( a/MLR_RING_SECTOR_DEG ) );
      for ( let e = 0; e < edges.length; ++e )
      {
         const x = ring.rho[t] - edges[e];
         if ( !(Math.abs( x ) < band) )
            continue;
         const b = Math.min( nb - 1, Math.floor( (x + band)/binR ) );
         const k = (e*ns + j)*nb + b;
         cnt[k] += 1;
         sr[k] += r[t];
         sm[k] += M[t];
      }
   }
   let score = 0;
   let sectors = 0;
   let bins = 0;
   const N = new Float64Array( 9 );
   const rhs = new Float64Array( 3 );
   for ( let e = 0; e < edges.length; ++e )
      for ( let j = 0; j < ns; ++j )
      {
         const list = [];
         for ( let b = 0; b < nb; ++b )
         {
            const k = (e*ns + j)*nb + b;
            if ( cnt[k] >= MLR_RING_MIN_BIN_CELLS )
               list.push( { w: cnt[k], y: sr[k]/cnt[k], m: sm[k]/cnt[k], x: -band + (b + 0.5)*binR } );
         }
         if ( list.length < MLR_RING_MIN_BINS )
            continue;
         N.fill( 0 );
         rhs.fill( 0 );
         for ( const p of list )
         {
            const row = [ p.m, 1, p.x ];
            for ( let a = 0; a < 3; ++a )
            {
               rhs[a] += p.w*row[a]*p.y;
               for ( let c = 0; c < 3; ++c )
                  N[a*3 + c] += p.w*row[a]*row[c];
            }
         }
         for ( let a = 0; a < 3; ++a )
            N[a*3 + a] += MLR_ALIGN_SOLVE_RIDGE*N[a*3 + a] + 1e-300;
         const L = MLRCholesky( N, 3 );
         if ( L === null )
            continue;
         const c = MLRCholeskySolve( L, 3, rhs );
         for ( const p of list )
         {
            const rem = p.y - (c[0]*p.m + c[1] + c[2]*p.x);
            score += p.w*rem*rem;
         }
         ++sectors;
         bins += list.length;
      }
   return { score, sectors, bins };
}

// ----------------------------------------------------------------------------
// M10f: the discs' cells for the vane lines (design 7.24, "The arm tables")
// ----------------------------------------------------------------------------

/*
 * Per disc of an item with an amplitude: its usable cells' pupil
 * coordinates (u, v) in disc radii along the image axes (the aligned ones,
 * as the renderer draws the lines), the data D (target less the item's other
 * discs as drawn in model) and the model M without vane shadows (amplitude x
 * the disc x its template, or the ramp, both drawn with no vanes), and the
 * alignment's translation along each line's normal (radii, for the stored
 * offsets: D85). geometry: the item's, with its alignment; R: disc radius px;
 * reach (M11d; optional): the room under the templates (MLRInteriorReach()).
 */
function MLRInteriorVaneDiscs( tile, item, geometry, target, usable, ref, result, model, R, reach )
{
   const W = tile.width;
   const n = W*tile.height;
   const buf = { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
                 scratch: new Float32Array( n ) };
   const g0 = Object.assign( {}, geometry, { vanes: null, vaneLines: null } );
   const own = new Float64Array( n );
   const plain = new Float64Array( n );
   const ramp = new Float32Array( n );
   const discs = [];
   const RampInto = ( g, m, k, amp, dst, touched ) =>
   {
      const ranges = [];
      MLRRenderOrder( tile, item.star, g, m, k, { out: ramp, edgeWidth: g.edgeWidth, ranges } );
      for ( const r of ranges )
         for ( let j = r.j0; j <= r.j1; ++j )
            for ( let i = r.i0; i <= r.i1; ++i )
            {
               const q = j*W + i;
               if ( ramp[q] !== 0 )
               {
                  dst[q] = amp*ramp[q];
                  ramp[q] = 0;
                  touched.push( q );
               }
            }
   };
   for ( let c = 0; c < item.classes.length; ++c )
   {
      const amp = item.amplitudes[ref][c];
      if ( !(amp > 0) )
         continue;
      for ( const [ m, k ] of item.classes[c].orders )
      {
         MLRHeartbeat( "interior" );
         const key = m + "," + k;
         const tpl = (result.orders !== undefined && result.orders[key] !== undefined) ? result.orders[key] : null;
         const unit = MLROrderDirection( m, k, 1, 0, 0, geometry.phi );
         const length = Math.hypot( unit.a, unit.b );
         const dx = unit.a/length;
         const dy = unit.b/length;
         const touched = [];
         // the disc's cells without vanes: the coordinates and M
         const cells = MLRRenderOrderCells( tile, item.star, g0, m, k, buf, (tpl !== null) ? reach : undefined );
         if ( tpl !== null )
         {
            for ( let t = 0; t < cells.q.length; ++t )
            {
               const v = amp*cells.E[t]*MLRInteriorValue( tpl, cells.rho[t], cells.ct[t], cells.st[t] );
               plain[cells.q[t]] = (v > 0) ? v : 0;
               touched.push( cells.q[t] );
            }
            const drawn = MLRRenderOrderCells( tile, item.star, geometry, m, k, buf, reach );
            for ( let t = 0; t < drawn.q.length; ++t )
            {
               const v = amp*drawn.E[t]*MLRInteriorValue( tpl, drawn.rho[t], drawn.ct[t], drawn.st[t] );
               own[drawn.q[t]] = (v > 0) ? v : 0;
               touched.push( drawn.q[t] );
            }
         }
         else
         {
            RampInto( g0, m, k, amp, plain, touched );
            RampInto( geometry, m, k, amp, own, touched );
         }
         const u = [];
         const v = [];
         const D = [];
         const M = [];
         for ( let t = 0; t < cells.q.length; ++t )
         {
            const q = cells.q[t];
            if ( !usable[q] )
               continue;
            const rho = cells.rho[t];
            u.push( rho*(cells.ct[t]*dx - cells.st[t]*dy) );
            v.push( rho*(cells.st[t]*dx + cells.ct[t]*dy) );
            D.push( target[q] - model[q] + own[q] );
            M.push( plain[q] );
         }
         for ( const q of touched )
         {
            own[q] = 0;
            plain[q] = 0;
         }
         // the alignment moves the disc and its lines by (tx, ty) px
         const al = (geometry.align !== undefined && geometry.align !== null) ? geometry.align[key] : undefined;
         const shift = geometry.vanes.anglesDeg.map( a =>
            (al !== undefined && al !== null) ? (-al.tx*Math.sin( a*Math.PI/180 ) + al.ty*Math.cos( a*Math.PI/180 ))/R : 0 );
         if ( u.length > 0 )
            discs.push( { key, u: Float64Array.from( u ), v: Float64Array.from( v ), D: Float64Array.from( D ),
                          M: Float64Array.from( M ), shift } );
      }
   }
   return discs;
}

// ----------------------------------------------------------------------------
// M11d phase B: the edge feet (design 7.26, D110)
// ----------------------------------------------------------------------------

/*
 * The median of a list of numbers (the list is sorted in place).
 */
function MLRInteriorMedian( v )
{
   v.sort( ( a, b ) => a - b );
   const k = v.length >> 1;
   return (v.length % 2 === 1) ? v[k] : 0.5*(v[k - 1] + v[k]);
}

/*
 * D110: the edge feet of one plan item, for the discs of the classes that
 * end on the ramp (a class report not used, with an amplitude). One table
 * per edge, P( rho ) on the layout's hats (MLRInteriorLayout() with the
 * room), the lit side's knots holding the ramp; a cell of a member's foot
 * (outer: 1 < rho <= 1 + reachOuter/R; hole: eps - reachHole/R <= rho <
 * eps; MLRInteriorReachPx()) is modelled as A E' P( rho ) ( 1 + g rho cos
 * psi ), E' the disc captured with the room. Per member and edge the
 * baseline, the median of the target in a ring MLR_FEET_RING radii wide just
 * beyond the foot (at least MLR_FEET_RING_MIN_CELLS usable cells, else the
 * disc is not a member for that edge), is taken off the foot's cells for
 * the ramp and the table alike. Each member's table is fitted to the other
 * members (linear least squares, the ridge towards the prior of D108),
 * clamped to 0 ... feetMax. The gate per edge: at least feetMinDiscs
 * members, the cross-fitted sum of squares over the members' feet at most
 * ( 1 - feetGate ) of the ramp's, and lower on more than half of the
 * members. An edge without room (stretch 1) is not tried.
 *
 * When an edge is kept, every order of those classes gets a template
 * { rho0, step, count, harmonics: 1, coef, mirror: false, feet: true }
 * (a member's from the others, a non-member's from all), result.orders
 * and result.model take it, and the classes' reports read candidate
 * "feet". An edge not kept keeps the ramp exactly: its knots hold the ramp
 * and the template carries its own reach ({ outer, hole }, read by
 * MLRRenderOrder() before interior.reach) with no room on that edge. (The
 * design's text has the prior there; on hats a quarter of an edge width
 * apart the prior is not the ramp, as phase A's reachPrior found.)
 *
 * item: the plan item with its geometry as drawn (alignment, vane lines);
 * target: the data less the background, the ghosts and the other lattices;
 * result: MLRInteriorFitItem()'s, changed in place. options: feetMinDiscs,
 * feetGate, feetMax, ridge. Returns { outer: { tried, kept, ratio, discs,
 * better, reason }, hole: { ... }, classes: [ keys ] }, or null when no
 * class is on the ramp with an amplitude or no edge has room.
 */
function MLRInteriorFeet( tile, item, target, usable, ref, result, options )
{
   const reach = result.reach;
   if ( reach === undefined || reach === null )
      return null;
   const g = item.geometry;
   const W = tile.width;
   const n = W*tile.height;
   const f = tile.scale;
   const R = g.R0;
   const eps = (g.epsilon > 0) ? g.epsilon : 0;
   const minDiscs = MLROption( options, "feetMinDiscs", MLR_FEET_MIN_DISCS );
   const gate = MLROption( options, "feetGate", MLR_FEET_GATE );
   const feetMax = MLROption( options, "feetMax", MLR_FEET_MAX );
   const ridgeRel = MLROption( options, "ridge", MLR_INTERIOR_RIDGE );
   const layout = MLRInteriorLayout( g, f, reach );
   const prior = MLRInteriorRoomPrior( g, layout, reach, f );
   const px = MLRInteriorReachPx( g, reach, f );
   const footOut = px.outer/R;
   const footHole = px.hole/R;
   // the orders of the classes on the ramp
   const orders = [];
   const keys = [];
   for ( let j = 0; j < item.classes.length; ++j )
   {
      const amp = item.amplitudes[ref][j];
      if ( !(amp > 0) )
         continue;
      for ( const [ m, k ] of item.classes[j].orders )
      {
         const c = result.classes.find( x => x.key === MLRInteriorTurnKey( m, k ) );
         if ( c === undefined || c.used )
            continue;
         if ( keys.indexOf( c.key ) < 0 )
            keys.push( c.key );
         orders.push( { m, n: k, key: m + "," + k, amp, cls: c,
                        grad: MLRClassGradient( g, { i: Math.max( Math.abs( m ), Math.abs( k ) ), j: Math.min( Math.abs( m ), Math.abs( k ) ) } ) } );
      }
   }
   if ( orders.length === 0 )
      return null;
   const edges = {
      outer: { tried: reach.outer > 1 && footOut > 0, lit: k => layout.rho0 + k*layout.step <= 1 },
      hole: { tried: eps > 0 && reach.hole > 1 && footHole > 0 && eps - footHole > 0,
              lit: k => layout.rho0 + k*layout.step >= eps }
   };
   if ( !edges.outer.tried && !edges.hole.tried )
      return null;
   // the free knots of each edge (the dark side's) and their columns
   for ( const name of [ "outer", "hole" ] )
   {
      const e = edges[name];
      e.col = new Int32Array( layout.count ).fill( -1 );
      e.knots = [];
      for ( let k = 0; k < layout.count; ++k )
      {
         const rho = layout.rho0 + k*layout.step;
         if ( (name === "outer" && rho > 1) || (name === "hole" && eps > 0 && rho < eps) )
         {
            e.col[k] = e.knots.length;
            e.knots.push( k );
         }
      }
      e.members = [];
   }
   const buf = MLRNewCaptureBuffers( n );
   const ramp = new Float32Array( n );
   const idx = new Int32Array( 6 );
   const val = new Float64Array( 6 );
   const extra = Math.max( footOut, footHole ) + MLR_FEET_RING + 0.01;
   for ( const o of orders )
   {
      MLRHeartbeat( "interior" );
      o.cells = MLRInteriorOrderCells( tile, item, o.m, o.n, buf, reach );
      const ranges = [];
      MLRRenderOrder( tile, item.star, g, o.m, o.n, { out: ramp, edgeWidth: g.edgeWidth, ranges } );
      o.rampAt = new Float64Array( o.cells.q.length );
      let lit = 0;
      for ( let t = 0; t < o.cells.q.length; ++t )
      {
         o.rampAt[t] = o.amp*ramp[o.cells.q[t]];
         if ( usable[o.cells.q[t]] )
            ++lit;
      }
      // the baseline rings beyond the feet (the target less the item's
      // other discs as drawn)
      const ring = (lit >= MLR_INTERIOR_MIN_CELLS) ? MLRInteriorRingCells( tile, item, o.m, o.n, buf, extra ) : null;
      const base = { outer: [], hole: [] };
      if ( ring !== null )
         for ( let t = 0; t < ring.q.length; ++t )
         {
            const q = ring.q[t];
            if ( !usable[q] )
               continue;
            const rho = ring.rho[t];
            const y = target[q] - (result.model[q] - o.amp*ramp[q]);
            if ( rho > 1 + footOut && rho <= 1 + footOut + MLR_FEET_RING )
               base.outer.push( y );
            else if ( eps > 0 && rho < eps - footHole && rho >= eps - footHole - MLR_FEET_RING )
               base.hole.push( y );
         }
      for ( const r of ranges )
         for ( let jj = r.j0; jj <= r.j1; ++jj )
            ramp.fill( 0, jj*W + r.i0, jj*W + r.i1 + 1 );
      if ( lit < MLR_INTERIOR_MIN_CELLS )
         continue;
      // the member's normal equations and foot cells, per edge
      for ( const name of [ "outer", "hole" ] )
      {
         const e = edges[name];
         if ( !e.tried || base[name].length < MLR_FEET_RING_MIN_CELLS )
            continue;
         const b0 = MLRInteriorMedian( base[name] );
         const p = e.knots.length;
         const N = new Float64Array( p*p );
         const bv = new Float64Array( p );
         const foot = { y: [], ramp: [], known: [], c0: [], a0: [], c1: [], a1: [] };
         for ( let t = 0; t < o.cells.q.length; ++t )
         {
            const q = o.cells.q[t];
            const rho = o.cells.rho[t];
            const inFoot = (name === "outer") ? (rho > 1 && rho <= 1 + footOut) : (rho < eps && rho >= eps - footHole);
            if ( !usable[q] || !inFoot )
               continue;
            const y = target[q] - (result.model[q] - o.rampAt[t]) - b0;
            MLRInteriorRow( layout, 1, o.cells.E[t], rho, o.cells.ct[t], o.cells.st[t], idx, val );
            let known = 0;
            const cols = [ -1, -1 ];
            const as = [ 0, 0 ];
            for ( let h = 0; h < 2; ++h )
            {
               const k = idx[3*h]/3;
               const a = o.amp*(val[3*h] + o.grad*(layout.rho0 + k*layout.step)*val[3*h + 1]);
               if ( e.col[k] >= 0 )
               {
                  cols[h] = e.col[k];
                  as[h] = a;
               }
               else
                  known += a*((name === "outer" ? edges.hole.col[k] : edges.outer.col[k]) >= 0 ? prior[k] : 1);
            }
            const y1 = y - known;
            for ( let h = 0; h < 2; ++h )
            {
               if ( cols[h] < 0 )
                  continue;
               bv[cols[h]] += as[h]*y1;
               for ( let h2 = 0; h2 < 2; ++h2 )
                  if ( cols[h2] >= 0 )
                     N[cols[h]*p + cols[h2]] += as[h]*as[h2];
            }
            foot.y.push( y );
            foot.ramp.push( o.rampAt[t] );
            foot.known.push( known );
            foot.c0.push( cols[0] );
            foot.a0.push( as[0] );
            foot.c1.push( cols[1] );
            foot.a1.push( as[1] );
         }
         if ( foot.y.length === 0 )
            continue;
         let rssRamp = 0;
         for ( let t = 0; t < foot.y.length; ++t )
            rssRamp += (foot.y[t] - foot.ramp[t])*(foot.y[t] - foot.ramp[t]);
         e.members.push( { o, N, b: bv, foot, rssRamp } );
      }
   }
   // the tables: each member's from the others, and one from all
   const Solve = ( e, list ) =>
   {
      const p = e.knots.length;
      const A = new Float64Array( p*p );
      const b = new Float64Array( p );
      for ( const x of list )
      {
         for ( let a = 0; a < p*p; ++a )
            A[a] += x.N[a];
         for ( let a = 0; a < p; ++a )
            b[a] += x.b[a];
      }
      let trace = 0;
      for ( let a = 0; a < p; ++a )
         trace += A[a*p + a];
      const lambda = ridgeRel*Math.max( trace/p, 1e-30 );
      for ( let a = 0; a < p; ++a )
      {
         A[a*p + a] += lambda;
         b[a] += lambda*prior[e.knots[a]];
      }
      const L = MLRCholesky( A, p );
      const x = (L !== null) ? MLRCholeskySolve( L, p, b ) : Float64Array.from( e.knots, k => prior[k] );
      for ( let a = 0; a < p; ++a )
         x[a] = Math.min( feetMax, Math.max( 0, x[a] ) );
      return x;
   };
   const report = { classes: keys };
   for ( const name of [ "outer", "hole" ] )
   {
      const e = edges[name];
      const rep = { tried: e.tried, kept: false, ratio: NaN, discs: e.members.length, better: 0, reason: "" };
      report[name] = rep;
      if ( !e.tried )
      {
         rep.reason = "no room on this edge";
         continue;
      }
      if ( e.members.length < minDiscs )
      {
         rep.reason = "fewer than six discs";
         continue;
      }
      let sumRamp = 0;
      let sumCross = 0;
      for ( const mb of e.members )
      {
         MLRHeartbeat( "interior" );
         mb.table = Solve( e, e.members.filter( x => x !== mb ) );
         const F = mb.foot;
         let rss = 0;
         for ( let t = 0; t < F.y.length; ++t )
         {
            let v = F.known[t] + ((F.c0[t] >= 0) ? F.a0[t]*mb.table[F.c0[t]] : 0) + ((F.c1[t] >= 0) ? F.a1[t]*mb.table[F.c1[t]] : 0);
            if ( v < 0 )
               v = 0;
            rss += (F.y[t] - v)*(F.y[t] - v);
         }
         mb.rssCross = rss;
         sumRamp += mb.rssRamp;
         sumCross += rss;
         if ( rss < mb.rssRamp )
            ++rep.better;
      }
      rep.ratio = (sumRamp > 0) ? sumCross/sumRamp : NaN;
      rep.kept = sumCross <= (1 - gate)*sumRamp && 2*rep.better > e.members.length;
      // the table from every member against the prior, at the knots the
      // feet reach (a diagnosis for a refused edge as for a kept one)
      e.all = Solve( e, e.members );
      const foot = (name === "outer") ? footOut : footHole;
      rep.knots = [];
      for ( let a = 0; a < e.knots.length; ++a )
      {
         const rho = layout.rho0 + e.knots[a]*layout.step;
         if ( Math.abs( rho - ((name === "outer") ? 1 : eps) ) <= foot + layout.step )
            rep.knots.push( { rho, prior: prior[e.knots[a]], table: e.all[a] } );
      }
      rep.reason = rep.kept ?
         "kept: the feet's cross-fitted RSS " + rep.ratio.toFixed( 4 ) + " of the ramp's, lower on " + rep.better + " of " +
         e.members.length + " discs" :
         "not kept: the feet's cross-fitted RSS " + rep.ratio.toFixed( 4 ) + " of the ramp's (gate " + (1 - gate).toFixed( 2 ) +
         "), lower on " + rep.better + " of " + e.members.length + " discs";
   }
   if ( !report.outer.kept && !report.hole.kept )
      return report;
   // an edge whose feet are refused keeps the ramp exactly: no room there
   // (the template's own reach, stretch 1) and the ramp's knots (1, g rho)
   const own = (report.outer.kept && report.hole.kept) ? null :
               { outer: report.outer.kept ? reach.outer : 1, hole: report.hole.kept ? reach.hole : 1 };
   // the templates of every order of those classes, and the model
   for ( const o of orders )
   {
      const coef = new Float64Array( layout.count*3 );
      for ( let k = 0; k < layout.count; ++k )
      {
         let P = 1;
         for ( const name of [ "outer", "hole" ] )
         {
            const e = edges[name];
            if ( e.col[k] < 0 || !report[name].kept )
               continue;
            const mb = e.members.find( x => x.o === o );
            P = ((mb !== undefined) ? mb.table : e.all)[e.col[k]];
         }
         coef[k*3] = P;
         coef[k*3 + 1] = P*o.grad*(layout.rho0 + k*layout.step);
      }
      const tpl = { rho0: layout.rho0, step: layout.step, count: layout.count, harmonics: 1, coef, mirror: false, feet: true };
      if ( own !== null )
         tpl.reach = own;
      result.orders[o.key] = tpl;
      if ( o.cells === undefined )
         continue;
      // the order's model: its ramp out, the template in (captured with the
      // template's own room, a subset of the cells captured above)
      for ( let t = 0; t < o.cells.q.length; ++t )
         result.model[o.cells.q[t]] -= o.rampAt[t];
      const cells = (own !== null) ? MLRInteriorOrderCells( tile, item, o.m, o.n, buf, own ) : o.cells;
      const v = new Float64Array( cells.q.length );
      for ( let t = 0; t < v.length; ++t )
      {
         const x = o.amp*cells.E[t]*MLRInteriorValue( tpl, cells.rho[t], cells.ct[t], cells.st[t] );
         v[t] = (x > 0) ? x : 0;
         result.model[cells.q[t]] += v[t];
      }
      result.discs[o.key] = { q: cells.q, v };
   }
   const words = [ "outer", "hole" ].filter( name => report[name].kept ).join( " and " );
   for ( const key of keys )
   {
      const c = result.classes.find( x => x.key === key );
      c.candidate = "feet";
      c.reason += "; the edge feet kept on the " + words + " edge" + ((words.indexOf( " and " ) > 0) ? "s" : "");
   }
   return report;
}

// ----------------------------------------------------------------------------
// M11d phase B: each reflection's own rings (design 7.26, D113)
// ----------------------------------------------------------------------------

/*
 * D113: each reflection's own rings, for every disc of the item drawn with
 * a pattern or a radial table (not the feet), against the stage's final
 * model (result.model). The leftover on the disc's cells, in
 * MLR_RINGS_SECTORS sectors of the image azimuth about its drawn centre and
 * radial bins of ringBin = max( 0.004 R, f/2 ) px from eps - 0.10 to 1.10 on
 * its drawn radius; cells left out: not usable, within MLR_RING_VANE_DEG of
 * a vane azimuth, inside another disc of the item. A bin needs
 * ringMinCells cells. Per sector the bin means less their running mean over
 * +/- ringRun radii (three quarters of the window measured), then a mean
 * over three bins, divided by the class amplitude: the table, from half 0
 * (D114; bins without a value are 0). The gate per disc on half 1: the sum
 * over sectors and bins of count x ( narrow leftover )^2, before and with
 * the table taken out as the renderer draws it; kept when after <= ( 1 -
 * ringGate ) before.
 *
 * Returns { tables: { "m,n": { rho0, step, count, sectors, values } } (kept
 * discs only), report: [ { order, kept, before, after } ] }, or null when
 * no disc of the item has a pattern or a radial table.
 */
function MLRInteriorOwnRings( tile, item, target, usable, ref, result, options )
{
   const g = item.geometry;
   const W = tile.width;
   const n = W*tile.height;
   const f = tile.scale;
   const R = g.R0;
   const eps = (g.epsilon > 0) ? g.epsilon : 0;
   const gate = MLROption( options, "ringGate", MLR_RINGS_GATE );
   const minCells = MLROption( options, "ringMinCells", MLR_RINGS_MIN_CELLS );
   const binR = Math.max( MLR_RING_BIN*R, f/2 )/R;
   const rhoStart = Math.max( 0, eps - MLR_RINGS_FROM );
   const nb = Math.max( 3, Math.ceil( (MLR_RINGS_TO - rhoStart)/binR ) );
   const S = MLR_RINGS_SECTORS;
   const run = Math.max( 1, Math.round( MLROption( options, "ringRun", MLR_RINGS_RUN )/binR ) );
   const need = MLR_RINGS_RUN_MEASURED*(2*run + 1);
   const vanes = MLRVaneAzimuths( g.vanes, [ 1, eps ] );
   const discs = [];
   for ( let j = 0; j < item.classes.length; ++j )
   {
      const amp = item.amplitudes[ref][j];
      if ( !(amp > 0) )
         continue;
      for ( const [ m, k ] of item.classes[j].orders )
      {
         const tpl = (result.orders !== undefined) ? result.orders[m + "," + k] : undefined;
         if ( tpl === undefined || tpl === null || tpl.feet === true )
            continue;
         discs.push( { m, n: k, key: m + "," + k, amp } );
      }
   }
   if ( discs.length === 0 )
      return null;
   // the narrow part of the bin means of one half: Float64Array( S nb ),
   // NaN where there is none
   const Narrow = ( cnt, sum ) =>
   {
      const out = new Float64Array( S*nb ).fill( NaN );
      const mean = new Float64Array( nb );
      const has = new Uint8Array( nb );
      for ( let s = 0; s < S; ++s )
      {
         for ( let b = 0; b < nb; ++b )
         {
            const c = cnt[s*nb + b];
            has[b] = (c >= minCells) ? 1 : 0;
            mean[b] = has[b] ? sum[s*nb + b]/c : 0;
         }
         for ( let b = 0; b < nb; ++b )
         {
            if ( !has[b] )
               continue;
            let sm = 0;
            let cm = 0;
            for ( let d = -run; d <= run; ++d )
               if ( b + d >= 0 && b + d < nb && has[b + d] )
               {
                  sm += mean[b + d];
                  ++cm;
               }
            if ( cm >= need )
               out[s*nb + b] = mean[b] - sm/cm;
         }
      }
      return out;
   };
   const Score = ( cnt, narrow ) =>
   {
      let s = 0;
      for ( let a = 0; a < S*nb; ++a )
         if ( narrow[a] === narrow[a] )
            s += cnt[a]*narrow[a]*narrow[a];
      return s;
   };
   const buf = MLRNewCaptureBuffers( n );
   const withRings = new Float32Array( n );
   const without = new Float32Array( n );
   const tables = {};
   const report = [];
   for ( const d of discs )
   {
      MLRHeartbeat( "interior" );
      const cells = MLRInteriorOrderCells( tile, item, d.m, d.n, buf, result.reach );
      const own = new Map();
      const od = result.discs[d.key];
      if ( od !== undefined )
         for ( let t = 0; t < od.q.length; ++t )
            own.set( od.q[t], od.v[t] );
      const u = MLROrderDirection( d.m, d.n, 1, 0, 0, g.phi );
      const len = Math.hypot( u.a, u.b );
      const dx = u.a/len;
      const dy = u.b/len;
      const half = MLRInteriorHalves( tile, MLRInteriorDiscCentre( item.star, g, d.m, d.n ), cells.q );
      const bin = new Int32Array( cells.q.length ).fill( -1 );
      const cnt = [ new Float64Array( S*nb ), new Float64Array( S*nb ) ];
      const sum = [ new Float64Array( S*nb ), new Float64Array( S*nb ) ];
      const r = new Float64Array( cells.q.length );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const q = cells.q[t];
         if ( !usable[q] )
            continue;
         const ov = own.get( q );
         if ( result.model[q] - ((ov !== undefined) ? ov : 0) > MLR_RINGS_OTHER*d.amp )
            continue;
         const b = Math.floor( (cells.rho[t] - rhoStart)/binR );
         if ( b < 0 || b >= nb )
            continue;
         const cp = cells.ct[t]*dx - cells.st[t]*dy;
         const sp = cells.st[t]*dx + cells.ct[t]*dy;
         let a = Math.atan2( sp, cp )*180/Math.PI;
         if ( a < 0 )
            a += 360;
         if ( vanes.some( v => Math.abs( ((a - v) % 360 + 540) % 360 - 180 ) < MLR_RING_VANE_DEG ) )
            continue;
         const s = Math.min( S - 1, Math.floor( a*S/360 ) );
         bin[t] = s*nb + b;
         r[t] = target[q] - result.model[q];
         cnt[half[t]][bin[t]] += 1;
         sum[half[t]][bin[t]] += r[t];
      }
      // the table, from half 0
      const n0 = Narrow( cnt[0], sum[0] );
      const values = new Float32Array( S*nb );
      for ( let s = 0; s < S; ++s )
         for ( let b = 0; b < nb; ++b )
         {
            if ( !(n0[s*nb + b] === n0[s*nb + b]) )
               continue;
            let sm = 0;
            let cm = 0;
            for ( let e = -1; e <= 1; ++e )
               if ( b + e >= 0 && b + e < nb && n0[s*nb + b + e] === n0[s*nb + b + e] )
               {
                  sm += n0[s*nb + b + e];
                  ++cm;
               }
            values[s*nb + b] = sm/cm/d.amp;
         }
      const table = { rho0: rhoStart + 0.5*binR, step: binR, count: nb, sectors: S, values };
      // the verdict, on half 1: the table taken out as it is drawn
      const before = Score( cnt[1], Narrow( cnt[1], sum[1] ) );
      const rings = {};
      rings[d.key] = table;
      const gWith = Object.assign( {}, g, { interior: { orders: result.orders, reach: result.reach, rings } } );
      const gWithout = Object.assign( {}, g, { interior: { orders: result.orders, reach: result.reach } } );
      const r1 = [];
      const r2 = [];
      MLRRenderOrder( tile, item.star, gWith, d.m, d.n, { out: withRings, edgeWidth: g.edgeWidth, weight: d.amp, ranges: r1 } );
      MLRRenderOrder( tile, item.star, gWithout, d.m, d.n, { out: without, edgeWidth: g.edgeWidth, weight: d.amp, ranges: r2 } );
      const sum1 = new Float64Array( S*nb );
      for ( let t = 0; t < cells.q.length; ++t )
         if ( bin[t] >= 0 && half[t] === 1 )
            sum1[bin[t]] += r[t] - (withRings[cells.q[t]] - without[cells.q[t]]);
      for ( const rg of r1.concat( r2 ) )
         for ( let jj = rg.j0; jj <= rg.j1; ++jj )
         {
            withRings.fill( 0, jj*W + rg.i0, jj*W + rg.i1 + 1 );
            without.fill( 0, jj*W + rg.i0, jj*W + rg.i1 + 1 );
         }
      const after = Score( cnt[1], Narrow( cnt[1], sum1 ) );
      const kept = before > 0 && after <= (1 - gate)*before;
      report.push( { order: d.key, kept, before, after } );
      if ( kept )
         tables[d.key] = table;
   }
   return { tables, report };
}

// ----------------------------------------------------------------------------
// The fit
// ----------------------------------------------------------------------------

/*
 * The interior templates of every accepted lattice of a pipeline result
 * (see the file header).
 *
 * maps: the pipeline's maps (MLRBuildMaps(), not the working maps with the
 * lattices subtracted); sources and lattices: the pipeline's; flags: the
 * image flags of stage 0 (registered, warped) or null; options: ref (the
 * reference channel, 0), rounds (MLR_INTERIOR_ROUNDS), ridge, gate.
 *
 * The background (MLRInteriorRingBackground()) is fitted once, to the data
 * less the ghosts on the cells between the discs. Each round then fits
 * every lattice's templates against it, with the other lattices' current
 * models (the ramps at first) taken out.
 *
 * Sets lattice.interior on each lattice it fitted ({ orders, classes,
 * factor, rounds }); a lattice without a class that passed the gate keeps
 * interior null. lattice.interiorClasses holds every class's report.
 * Returns [ { id, sourceId, classes } ].
 */
function MLRFitInterior( maps, sources, lattices, skyModels, flags, options )
{
   const ref = MLROption( options, "ref", 0 );
   const rounds = Math.max( 1, MLROption( options, "rounds", MLR_INTERIOR_ROUNDS ) );
   const f = maps.factor;
   // M10f: the vane lines of an earlier run are fitted again here
   for ( const L of lattices )
   {
      delete L.vaneLines;
      delete L.vaneLinesReport;
      // M11d phase B: and the feet's report and the rings
      delete L.interiorFeet;
      delete L.ownRings;
   }
   const W = maps.width;
   const H = maps.height;
   const n = W*H;
   const tile = MLRNewTile( 0, 0, W, H, f );
   const useSuppressed = MLROption( options, "suppressed", true ) && maps.suppressed !== null && maps.suppressed !== undefined;
   const data = useSuppressed ? maps.suppressed[ref] : maps.mean[ref];
   const plan = MLRRemovalPlan( lattices, maps.fullWidth, maps.fullHeight, maps.channels || maps.mean.length, { sources } );
   // the fixed part: the ghosts, and the star's halo of the ghost stage
   // (its spline only, not its background polynomial), so that the rings
   // carry a small remainder; the sky is the rings' and the polynomial's
   const base = new Float64Array( n );
   const ghost = MLRRenderGhostLayer( plan, tile );
   if ( ghost !== null )
      for ( let q = 0; q < n; ++q )
         base[q] = ghost[ref][q];
   const halos = plan.halos.filter( h => h.halo !== null );
   if ( halos.length > 0 )
      for ( let j = 0; j < H; ++j )
      {
         MLRHeartbeat( "interior" );
         const y = MLRTileCentre( 0, j, f );
         for ( let i = 0; i < W; ++i )
         {
            const x = MLRTileCentre( 0, i, f );
            let best = halos[0];
            let bestD = Infinity;
            for ( const h of halos )
            {
               const d = (x - h.x)*(x - h.x) + (y - h.y)*(y - h.y);
               if ( d < bestD )
               {
                  bestD = d;
                  best = h;
               }
            }
            base[j*W + i] += MLRGhostHaloValue( best.halo, ref, x, y, false );
         }
      }
   const fits = [];
   for ( const item of plan.items )
   {
      const L = lattices.find( q => q === item.lattice || (q.id === item.lattice.id && q.sourceId === item.lattice.sourceId) );
      const one = Object.assign( {}, plan, { items: [ item ] } );
      fits.push( { item, lattice: L, usable: MLRInteriorUsable( tile, data, item, flags ), result: null,
                   model: Float64Array.from( MLRRenderLatticeLayer( one, tile )[ref] ) } );
   }
   // the cells the background is fitted on: usable for every lattice
   const usable = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
   {
      let ok = true;
      for ( const e of fits )
         ok = ok && e.usable[q] === 1;
      usable[q] = ok ? 1 : 0;
   }
   // the background, once, from the cells outside every disc
   const src = (plan.items.length > 0) ? plan.items[0].source : { x: maps.fullWidth/2, y: maps.fullHeight/2 };
   const R0 = plan.items.reduce( ( a, it ) => Math.max( a, it.geometry.R0 ), 0 );
   // the footprint: the discs the removal draws (the models: classes with an
   // amplitude), grown; not every order of every lattice, which on a master
   // with a second, large lattice covers the whole frame
   const drawn = new Float64Array( n );
   for ( const e of fits )
      for ( let q = 0; q < n; ++q )
         drawn[q] += e.model[q];
   const footprint = MLRInteriorGrow( drawn, W, H, Math.ceil( MLR_INTERIOR_FOOTPRINT_RADII*R0/f ) );
   const between = new Uint8Array( n );
   const residual = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      between[q] = (usable[q] === 1 && footprint[q] === 0) ? 1 : 0;
      residual[q] = data[q] - base[q];
   }
   const background = MLRInteriorRingBackground( tile, residual, between, src, maps.fullWidth, maps.fullHeight );
   // options.debug (tests): the grid, the data, the background and the cells it was fitted on
   const debug = MLROption( options, "debug", null );
   if ( debug !== null )
      Object.assign( debug, { tile, data, base, background: (background !== null) ? background.values : null, between, footprint } );
   if ( background === null )
   {
      // never a template without a background: every lattice keeps the ramp
      const report = [];
      for ( const e of fits )
         if ( e.lattice !== undefined )
         {
            e.lattice.interior = null;
            e.lattice.interiorClasses = [ { key: "all", coreClass: -1, members: [], harmonics: 0, coefficients: 0, rssRamp: 0,
                                            rssCross: 0, contrast: NaN, used: false,
                                            reason: "no background estimate: too few cells between the discs" } ];
            report.push( { id: e.lattice.id, sourceId: e.lattice.sourceId, classes: e.lattice.interiorClasses } );
         }
      return report;
   }
   // how well the background is known (the gate of step 5): the structure it
   // leaves between the discs, as means over blocks a quarter of a disc wide
   // (pixel noise averages out), each with its distance from the source;
   // and which cells lie in rings it had to interpolate
   const B = Math.max( 2, Math.round( R0/(4*f) ) );
   const blocks = [];
   for ( let bj = 0; bj*B < H; ++bj )
      for ( let bi = 0; bi*B < W; ++bi )
      {
         let s = 0;
         let c = 0;
         for ( let j = bj*B; j < Math.min( H, bj*B + B ); ++j )
            for ( let i = bi*B; i < Math.min( W, bi*B + B ); ++i )
            {
               const q = j*W + i;
               if ( between[q] )
               {
                  s += residual[q] - background.values[q];
                  ++c;
               }
            }
         if ( 2*c >= B*B )
            blocks.push( { r: Math.hypot( MLRTileCentre( 0, bi*B + (B - 1)/2, f ) - src.x,
                                          MLRTileCentre( 0, bj*B + (B - 1)/2, f ) - src.y ), m: s/c } );
      }
   const uncertainty = { blocks, measured: background.measured, source: src };
   for ( let round = 0; round < rounds; ++round )
   {
      // the templates against it, each lattice with the others' models out
      for ( const e of fits )
      {
         if ( e.item.copies !== null && e.item.copies !== undefined )
            continue;
         const target = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            let others = 0;
            for ( const g of fits )
               if ( g !== e )
                  others += g.model[q];
            target[q] = data[q] - base[q] - background.values[q] - others;
         }
         const r = MLRInteriorFitItem( tile, e.item, target, e.usable, ref, options, uncertainty );
         e.result = r;
         e.model = r.model;
      }
   }
   // D32: on a warped image, each lattice's discs aligned to their class's
   // pattern (design 7.6 step 9). M11d (D106, D107; options.alignEstimator,
   // options.alignKeep): measured with four terms per sector on half 0 of
   // each disc's cells, and kept per turn class when the narrow ring at the
   // edge, read on half 1 (MLRInteriorEdgeRing()), falls by alignGate with
   // the tables fitted again; "edgeRss" keeps D32's rule (every class
   // together, the edge zones' cross-fitted residual 5 % lower)
   const warped = flags !== null && flags !== undefined && flags.warped === true;
   const alignKeep = MLROption( options, "alignKeep", "ring" );
   const alignGate = MLROption( options, "alignGate", MLR_ALIGN_GATE );
   const pairSectors = MLROption( options, "alignPairSectors", MLR_ALIGN_PAIR_SECTORS );
   if ( MLROption( options, "align", warped ? "auto" : "off" ) !== "off" )
      for ( const e of fits )
      {
         if ( e.result === null || e.lattice === undefined || !e.result.classes.some( c => c.used ) )
            continue;
         const target = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            let others = 0;
            for ( const g of fits )
               if ( g !== e )
                  others += g.model[q];
            target[q] = data[q] - base[q] - background.values[q] - others;
         }
         const al = MLRInteriorAlignItem( tile, e.item, target, e.usable, ref, e.result.orders, options );
         const item2 = Object.assign( {}, e.item, { geometry: Object.assign( {}, e.item.geometry, { align: al.align } ) } );
         const r2 = MLRInteriorFitItem( tile, item2, target, e.usable, ref, options, uncertainty );
         const Edge = r => r.classes.filter( c => c.used ).reduce( ( s, c ) => s + c.rssEdgeCross, 0 );
         const keys = r2.classes.filter( c => c.used ).map( c => c.key );
         const before = e.result.classes.filter( c => c.used && keys.includes( c.key ) ).reduce( ( s, c ) => s + c.rssEdgeCross, 0 );
         const after = Edge( r2 );
         if ( alignKeep === "edgeRss" )
         {
            const gate = MLROption( options, "gate", MLR_INTERIOR_GATE );
            const kept = keys.length > 0 && keys.length === e.result.classes.filter( c => c.used ).length &&
                         after < (1 - gate)*before;
            e.alignment = { kept, rssEdgeBefore: before, rssEdgeAfter: after, discs: al.report };
            if ( kept )
            {
               e.result = r2;
               e.model = r2.model;
               e.align = al.align;
            }
            continue;
         }
         // D107: per turn class, the narrow ring at the edge on half 1,
         // without and with the alignment, both with cross-fitted tables
         const g = e.item.geometry;
         const geo = { eps: g.epsilon, R: g.R0, f,
                       vanesDeg: MLRVaneAzimuths( g.vanes, [ 1, (g.epsilon > 0) ? g.epsilon : 0 ] ) };
         const ringBuf = MLRNewCaptureBuffers( n );
         const Ring = ( result, cells, key ) =>
         {
            const own = result.discs[key];
            const at = new Map();
            if ( own !== undefined )
               for ( let t = 0; t < own.q.length; ++t )
                  at.set( own.q[t], own.v[t] );
            const r = new Float64Array( cells.q.length );
            const M = new Float64Array( cells.q.length );
            for ( let t = 0; t < cells.q.length; ++t )
            {
               const q = cells.q[t];
               r[t] = e.usable[q] ? target[q] - result.model[q] : NaN;
               const v = at.get( q );
               M[t] = (v !== undefined) ? v : 0;
            }
            return MLRInteriorEdgeRing( cells, r, M, geo ).score;
         };
         const classes = [];
         const keptAlign = {};
         for ( const c of e.result.classes.filter( c => c.used ) )
         {
            MLRHeartbeat( "interior" );
            const c2 = r2.classes.find( x => x.key === c.key );
            let ringBefore = 0;
            let ringAfter = 0;
            for ( const key of c.members )
            {
               const mn = key.split( "," ).map( Number );
               const cells = MLRInteriorRingCells( tile, e.item, mn[0], mn[1], ringBuf, MLR_ALIGN_RING_BAND + 0.02 );
               ringBefore += Ring( e.result, cells, key );
               ringAfter += Ring( r2, cells, key );
            }
            const discs = Object.keys( al.align ).filter( key =>
            {
               const mn = key.split( "," ).map( Number );
               return MLRInteriorTurnKey( mn[0], mn[1] ) === c.key;
            } );
            const same = c2 !== undefined && c2.used && c2.candidate === c.candidate;
            // a class of two: nine measured outer sectors on each disc
            // (options.alignPairSectors; question 45)
            const sectorsOk = c.members.length !== 2 || c.members.every( key =>
            {
               const d = al.report.find( x => x.order === key );
               return d !== undefined && d.sectors.outer >= pairSectors;
            } );
            const kept = same && sectorsOk && ringBefore > 0 && ringAfter <= (1 - alignGate)*ringBefore;
            const ratio = (ringBefore > 0) ? (ringAfter/ringBefore).toFixed( 3 ) : "-";
            classes.push( { key: c.key, kept, ringBefore, ringAfter, discs, reason: kept ?
               "kept: the ring at the edge " + ratio + " of what it was" :
               (!same ? "not kept: the class would change its table" :
                (!sectorsOk ? "not kept: a class of two needs " + pairSectors + " measured sectors on each disc's rim (ring " + ratio + ")" :
                 "not kept: the ring at the edge " + ratio + " of what it was, not " + (1 - alignGate).toFixed( 2 ))) } );
            if ( kept )
               for ( const key of discs )
                  keptAlign[key] = al.align[key];
         }
         // M11d phase B (the corner discs; the owner's ruling that a remedy
         // is gated per class): a class the four-term estimator could not
         // measure, or whose ring it did not lower, tries D32's shift
         // estimator on half 0 of its discs' cells (D114), the kept classes
         // held where they are, under the same keep rule (the ring on half
         // 1, the same candidate); else it stays where the fit put it.
         // options.alignFallback ("shift"; "off": none);
         // options.alignFallbackPairSectors (0): a class of two's measured
         // outer sectors per disc under the fallback
         const refused = classes.filter( c => !c.kept && c.discs.length > 0 );
         let fallbackDiscs = null;
         if ( refused.length > 0 && MLROption( options, "alignFallback", "shift" ) === "shift" )
         {
            MLRHeartbeat( "interior" );
            const only = [];
            for ( const c of refused )
               for ( const key of c.discs )
                  only.push( key );
            const fb = MLRInteriorAlignItem( tile, e.item, target, e.usable, ref, e.result.orders,
                                             Object.assign( {}, options, { alignEstimator: "shift" } ),
                                             { only, fixed: keptAlign, half0: true } );
            const combo = Object.assign( {}, keptAlign );
            for ( const key of only )
               if ( fb.align[key] !== undefined )
                  combo[key] = fb.align[key];
            const itemB = Object.assign( {}, e.item, { geometry: Object.assign( {}, e.item.geometry, { align: combo } ) } );
            const rB = MLRInteriorFitItem( tile, itemB, target, e.usable, ref, options, uncertainty );
            const fbPairSectors = MLROption( options, "alignFallbackPairSectors", 0 );
            for ( const c of refused )
            {
               MLRHeartbeat( "interior" );
               const cB = rB.classes.find( x => x.key === c.key );
               const c0 = e.result.classes.find( x => x.key === c.key );
               let ringB = 0;
               for ( const key of c0.members )
               {
                  const mn = key.split( "," ).map( Number );
                  const cells = MLRInteriorRingCells( tile, e.item, mn[0], mn[1], ringBuf, MLR_ALIGN_RING_BAND + 0.02 );
                  ringB += Ring( rB, cells, key );
               }
               const sameB = cB !== undefined && cB.used && cB.candidate === c0.candidate;
               const sectorsB = c0.members.length !== 2 || c0.members.every( key =>
               {
                  const d = fb.report.find( x => x.order === key );
                  return d !== undefined && d.sectors.outer >= fbPairSectors;
               } );
               const keptB = sameB && sectorsB && c.ringBefore > 0 && ringB <= (1 - alignGate)*c.ringBefore;
               const ratioB = (c.ringBefore > 0) ? (ringB/c.ringBefore).toFixed( 3 ) : "-";
               const OuterSectors = key =>
               {
                  const d = fb.report.find( x => x.order === key );
                  return (d !== undefined) ? d.sectors.outer : 0;
               };
               c.fallback = { estimator: "shift", kept: keptB, ringAfter: ringB, sectors: c.discs.map( OuterSectors ) };
               if ( keptB )
               {
                  c.kept = true;
                  c.estimator = "shift";
                  c.reason = "kept with D32's estimator: the ring at the edge " + ratioB + " of what it was (four terms: " +
                             c.reason.replace( /^not kept: /, "" ) + ")";
                  for ( const key of c.discs )
                     if ( fb.align[key] !== undefined )
                        keptAlign[key] = fb.align[key];
               }
               else
                  c.reason += "; nor with D32's estimator (ring " + ratioB + (sameB ? "" : ", the class would change its table") +
                              (sectorsB ? "" : ", too few measured sectors") + ")";
            }
            fallbackDiscs = fb.report;
         }
         let kept = classes.some( c => c.kept );
         let reason = kept ? "" : "no class gained at its edges";
         if ( kept )
         {
            // the tables once more with the kept classes' alignments only; a
            // class that had a table and has none now drops the alignment for
            // the lattice (as built)
            const item3 = Object.assign( {}, e.item, { geometry: Object.assign( {}, e.item.geometry, { align: keptAlign } ) } );
            const r3 = MLRInteriorFitItem( tile, item3, target, e.usable, ref, options, uncertainty );
            const lost = e.result.classes.filter( c => c.used ).find( c => !r3.classes.some( x => x.key === c.key && x.used ) );
            if ( lost !== undefined )
            {
               kept = false;
               reason = "dropped for the lattice: the (" + lost.key + ") class lost its table with the kept alignments";
               for ( const c of classes )
                  c.kept = false;
            }
            else
            {
               e.result = r3;
               e.model = r3.model;
               e.align = keptAlign;
            }
         }
         e.alignment = { kept, classes, reason, rssEdgeBefore: before, rssEdgeAfter: after, discs: al.report };
         // M11d phase B: the fallback's measurement per disc, where it ran
         if ( fallbackDiscs !== null )
            e.alignment.fallbackDiscs = fallbackDiscs;
      }
   // M10f (design 7.24, D84): the vane lines per disc and arm, after the
   // alignment's verdict, then the templates once more with them; kept when
   // the same classes keep their pattern and the vane zone's residual does
   // not rise
   const vaneProfile = MLROption( options, "vaneProfile", "auto" );
   const vaneStep = vaneProfile !== "family" || MLROption( options, "vaneOffsets", true ) !== false;
   // on a registered or warped image the vane lines leave out the cells
   // within MLR_INTERIOR_BORDER_PX of the registration's zero fill, as the
   // analysis does (D66): such a cell holds part zeros, and on the OIII
   // master 21 of them in one slice held three quarters of the profile
   // gate's sum (R23 "M10f as built")
   let nearFill = null;
   if ( vaneStep && flags !== null && flags !== undefined && (flags.registered === true || flags.warped === true) )
   {
      const zero = new Uint8Array( n );
      for ( let q = 0; q < n; ++q )
         zero[q] = (data[q] === 0 || data[q] !== data[q]) ? 1 : 0;
      nearFill = MLRInteriorGrow( zero, W, H, Math.ceil( MLR_INTERIOR_BORDER_PX/f ) );
   }
   if ( vaneStep )
      for ( const e of fits )
      {
         if ( e.result === null || e.lattice === undefined || (e.item.copies !== null && e.item.copies !== undefined) )
            continue;
         const g = (e.align !== undefined) ? Object.assign( {}, e.item.geometry, { align: e.align } ) : e.item.geometry;
         const v = g.vanes;
         if ( v === null || v === undefined || v.mode === "mask" || !(v.width > 0) || v.anglesDeg.length !== 2 )
            continue;
         // D293: a profile's vanes that the image does not show have no
         // lines to place
         if ( v.assumed === true )
         {
            e.vaneLinesReport = { reason: "the vanes are the telescope profile's, not measured", kept: false };
            continue;
         }
         const Rpx = g.K*((g.latticeNA > 0) ? g.latticeNA : g.NA);
         if ( 2*v.width*Rpx < MLROption( options, "vaneLinesMinCells", MLR_INTERIOR_VANE_MIN_CELLS )*f )
         {
            e.vaneLinesReport = { reason: "the grid is too coarse for the shadows", kept: false };
            continue;
         }
         const target = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            let others = 0;
            for ( const o of fits )
               if ( o !== e )
                  others += o.model[q];
            target[q] = data[q] - base[q] - background.values[q] - others;
         }
         let vaneUsable = e.usable;
         if ( nearFill !== null )
         {
            vaneUsable = Uint8Array.from( e.usable );
            for ( let q = 0; q < n; ++q )
               if ( nearFill[q] )
                  vaneUsable[q] = 0;
         }
         const discs = MLRInteriorVaneDiscs( tile, e.item, g, target, vaneUsable, ref, e.result, e.model, Rpx,
                                             MLRInteriorReach( e.item.geometry, options ) );
         const edge = (g.edgeWidth > 0) ? g.edgeWidth : 0;
         const wF0 = MLRFresnelScale( g.K, g.s, MLROption( options, "pitchUm", 0 ), MLROption( options, "sImgUm", 0 ) )/Rpx;
         const fit = MLRFitVaneLines( discs, v, { epsilon: g.epsilon, cell: f/Rpx, ramp: Math.sqrt( f*f + edge*edge )/Rpx,
                                                  wF0, radiusPx: Rpx }, options );
         e.vaneLinesReport = fit.report;
         if ( fit.vaneLines === null )
            continue;
         const item3 = Object.assign( {}, e.item, { geometry: Object.assign( {}, g, { vaneLines: fit.vaneLines } ) } );
         const r3 = MLRInteriorFitItem( tile, item3, target, e.usable, ref, options, uncertainty );
         const Used = r => r.classes.filter( c => c.used ).map( c => c.key ).sort().join( "|" );
         const Zone = r => r.classes.reduce( ( s, c ) => s + (c.used ? c.rssVaneCross : c.rssVaneRamp), 0 );
         const before = Zone( e.result );
         const after = Zone( r3 );
         const same = Used( r3 ) === Used( e.result );
         fit.report.rssVaneBefore = before;
         fit.report.rssVaneAfter = after;
         fit.report.kept = same && after <= before;
         if ( !fit.report.kept )
         {
            fit.report.reason = same ? "measured, not kept: the residual along the shadows did not fall" :
                                       "measured, not kept: a class would change between its pattern and the ramp";
            continue;
         }
         e.result = r3;
         e.model = r3.model;
         e.vaneLines = fit.vaneLines;
      }
   // M11d phase B (design 7.26, D110, D113, D114 steps 5 and 6): the edge
   // feet for the classes that are on the ramp now, then each reflection's
   // own rings on the final model; both with the item drawn as it is (its
   // kept alignment and vane lines). options.interiorFeet,
   // options.interiorRings (true: measured; drawing them is the control's)
   const feetOn = MLROption( options, "interiorFeet", true ) !== false;
   const ringsOn = MLROption( options, "interiorRings", true ) !== false;
   if ( feetOn || ringsOn )
      for ( const e of fits )
      {
         if ( e.result === null || e.lattice === undefined || (e.item.copies !== null && e.item.copies !== undefined) )
            continue;
         const target = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            let others = 0;
            for ( const o of fits )
               if ( o !== e )
                  others += o.model[q];
            target[q] = data[q] - base[q] - background.values[q] - others;
         }
         const geometry = Object.assign( {}, e.item.geometry );
         if ( e.align !== undefined )
            geometry.align = e.align;
         if ( e.vaneLines !== undefined )
            geometry.vaneLines = e.vaneLines;
         const item = Object.assign( {}, e.item, { geometry } );
         if ( feetOn )
         {
            const feet = MLRInteriorFeet( tile, item, target, e.usable, ref, e.result, options );
            if ( feet !== null )
            {
               e.feet = feet;
               e.model = e.result.model;
            }
         }
         if ( ringsOn )
         {
            const rings = MLRInteriorOwnRings( tile, item, target, e.usable, ref, e.result, options );
            if ( rings !== null )
               e.ownRings = rings;
         }
      }
   const report = [];
   for ( const e of fits )
   {
      if ( e.result === null || e.lattice === undefined )
         continue;
      // M10f: the vane lines (fit products, beside vanes; design 7.24, D85)
      if ( e.vaneLines !== undefined )
         e.lattice.vaneLines = e.vaneLines;
      if ( e.vaneLinesReport !== undefined )
         e.lattice.vaneLinesReport = e.vaneLinesReport;
      const used = e.result.classes.some( c => c.used );
      // M11d phase B (D110): the feet set the interior also when no class
      // has a pattern
      const feet = e.feet !== undefined && (e.feet.outer.kept || e.feet.hole.kept);
      e.lattice.interior = (used || feet) ? { orders: e.result.orders, classes: e.result.classes, factor: f, rounds } : null;
      // M11d (D108): the room beyond the ramp under the tables
      if ( (used || feet) && e.result.reach !== undefined && e.result.reach !== null )
         e.lattice.interior.reach = e.result.reach;
      if ( feet )
         e.lattice.interior.feet = e.feet;
      if ( e.feet !== undefined )
         e.lattice.interiorFeet = e.feet;
      // M11d (D113): the rings, by reference in the lattice's copies; drawn
      // only with the switch (MLRAdjustLattice())
      if ( e.ownRings !== undefined )
         e.lattice.ownRings = e.ownRings;
      if ( used && e.align !== undefined )
         e.lattice.interior.align = e.align;
      e.lattice.interiorAlignment = (e.alignment !== undefined) ? e.alignment : null;
      e.lattice.interiorClasses = e.result.classes;
      report.push( { id: e.lattice.id, sourceId: e.lattice.sourceId, classes: e.result.classes } );
   }
   return report;
}

// ----------------------------------------------------------------------------
// Stage D: the centre ghost's radial profile (design 7.13, revision 8.3)
// ----------------------------------------------------------------------------

#define MLR_GHOST_PROFILE_RING        40      // ghostProfileRing, full-resolution px (at least 2 cells and one edge width) ...
#define MLR_GHOST_PROFILE_ACROSS      8       // ... and at most 1/8 of the lit width, so that 8 rings span it
#define MLR_GHOST_PROFILE_INNER_HOLE  0.6     // the rings run from 0.6 hole radii (an annulus) ...
#define MLR_GHOST_PROFILE_INNER_DISC  0.3     // ... or 0.3 radii (a disc) ...
#define MLR_GHOST_PROFILE_OUTER       1.6     // ... to 1.6 radii (R15: 0.75 to 1.8; the halo curve needs rings outside the ghost)
#define MLR_GHOST_PROFILE_SECTORS     12      // the jackknife's azimuth sectors (stage B)
#define MLR_GHOST_PROFILE_SECTOR_CELLS 3      // cells for a sector median
#define MLR_GHOST_PROFILE_MIN_SECTORS 6       // sectors for a ring
#define MLR_GHOST_PROFILE_MIN_RINGS   3       // rings between the edges for a profile
#define MLR_GHOST_PROFILE_F           9       // kept at F >= 9 per ring
#define MLR_GHOST_PROFILE_PASSES      8       // Gauss-Newton and biweight passes of the halo curve
#define MLR_GHOST_PROFILE_CORE        1.5     // cells within 1.5 rCore of the source are left out
#define MLR_GHOST_PROFILE_RISE_TOL    0.03    // test 5 (i): the halo model error, as in the ghost fit
#define MLR_GHOST_PROFILE_HOLE_SIGMA  2       // test 5 (ii): rings more than 2 sigma below H ...
#define MLR_GHOST_PROFILE_HOLE_RINGS  0.10    // ... in at most a tenth of the footprint's rings
#define MLR_GHOST_PROFILE_MODEL_ERROR 0.01    // a ring's error includes 1 % of the halo there (the jackknife cannot see the halo model's error)
#define MLR_GHOST_PROFILE_ANCHORS     2       // rings on each side of the lit part that keep their weight ...
#define MLR_GHOST_PROFILE_ANCHOR_W    0.5     // ... at least this biweight weight

/*
 * Biweight weights of the halo curve's rings: the scale of each ring is the
 * residuals' MAD sigma, at least 1 % of the ring's own level (the model
 * error of MLR_GHOST_PROFILE_MODEL_ERROR): on a steep halo a near-perfect
 * fit elsewhere must not make a ring 1 % off an outlier. Writes w[idx[t]].
 */
function MLRGhostProfileWeights( resid, idx, v, w )
{
   const scale = MLRMADSigma( resid );
   for ( let t = 0; t < idx.length; ++t )
   {
      const sk = Math.max( scale, MLR_GHOST_PROFILE_MODEL_ERROR*Math.abs( v[idx[t]] ) );
      if ( !(sk > 0) )
      {
         w[idx[t]] = 1;
         continue;
      }
      const u = resid[t]/(MLR_BIWEIGHT_C*sk);
      const a = 1 - u*u;
      w[idx[t]] = (a > 0) ? a*a : 0;
   }
}

/*
 * The halo curve through ring values v[] at radii r[] (NaN: no value), plus
 * sum_j S_j step_j( r ). Rings with skip[k] set (q free there) do not enter
 * the fit. Robust (biweight passes), absolute residuals.
 *
 * With shape[] (the ghost fit's own smooth model H, as ring values) the
 * curve is beta H + a + b t, t = ln( r/R ): H's shape, rescaled, with a line
 * in ln r for what it misses (form "halo"). Without one (H absent or 0):
 * exp( c . ( 1, t, t^2, t^3 ) ) when every value is positive (R15's form: a
 * power law is a line there, "log"), else the cubic itself ("linear").
 * Returns { fit[] (every ring), S[], form } or null.
 */
function MLRGhostProfileHalo( r, v, R, steps, skip, shape )
{
   const n = r.length;
   const idx = [];
   for ( let k = 0; k < n; ++k )
      if ( v[k] === v[k] && !(skip !== undefined && skip !== null && skip[k]) )
         idx.push( k );
   const m = steps.length;
   const p = 4 + m;
   if ( idx.length < p + 2 )
      return null;
   const useShape = shape !== undefined && shape !== null && idx.every( k => shape[k] === shape[k] ) &&
                    idx.some( k => shape[k] !== 0 );
   if ( useShape )
      return MLRGhostProfileHaloShape( r, v, R, steps, idx, shape );
   const logForm = idx.every( k => v[k] > 0 );
   const basis = k =>
   {
      const t = Math.log( r[k]/R );
      return [ 1, t, t*t, t*t*t ];
   };
   const w = new Float64Array( n ).fill( 1 );
   let c = [ 0, 0, 0, 0 ];
   const S = new Float64Array( m );
   const Curve = k =>
   {
      const b = basis( k );
      const e = c[0]*b[0] + c[1]*b[1] + c[2]*b[2] + c[3]*b[3];
      return logForm ? Math.exp( e ) : e;
   };
   // start: the plain fit of ln v (or v)
   if ( logForm )
   {
      const N = new Float64Array( 16 );
      const b = new Float64Array( 4 );
      for ( const k of idx )
      {
         const row = basis( k );
         const y = Math.log( v[k] );
         for ( let a = 0; a < 4; ++a )
         {
            b[a] += row[a]*y;
            for ( let d = 0; d < 4; ++d )
               N[a*4 + d] += row[a]*row[d];
         }
      }
      const s = MLRGhostSmallSolve( N, b, 4 );
      if ( s === null )
         return null;
      c = Array.from( s );
   }
   const resid = new Float64Array( idx.length );
   for ( let pass = 0; pass < MLR_GHOST_PROFILE_PASSES; ++pass )
   {
      // the linearised system: columns h0 b (log) or b (linear), and the steps
      const N = new Float64Array( p*p );
      const b = new Float64Array( p );
      const row = new Float64Array( p );
      for ( const k of idx )
      {
         if ( !(w[k] > 0) )
            continue;
         const bb = basis( k );
         const h0 = logForm ? Curve( k ) : 1;
         let target = v[k];
         if ( logForm )
            target += h0*(c[0]*bb[0] + c[1]*bb[1] + c[2]*bb[2] + c[3]*bb[3] - 1);
         for ( let a = 0; a < 4; ++a )
            row[a] = h0*bb[a];
         for ( let j = 0; j < m; ++j )
            row[4 + j] = steps[j][k];
         for ( let a = 0; a < p; ++a )
         {
            b[a] += w[k]*row[a]*target;
            for ( let d = 0; d < p; ++d )
               N[a*p + d] += w[k]*row[a]*row[d];
         }
      }
      const s = MLRGhostSmallSolve( N, b, p );
      if ( s === null )
         return null;
      c = [ s[0], s[1], s[2], s[3] ];
      for ( let j = 0; j < m; ++j )
         S[j] = s[4 + j];
      // the biweight weights from the absolute residuals
      for ( let t = 0; t < idx.length; ++t )
      {
         const k = idx[t];
         let model = Curve( k );
         for ( let j = 0; j < m; ++j )
            model += S[j]*steps[j][k];
         resid[t] = v[k] - model;
      }
      MLRGhostProfileWeights( resid, idx, v, w );
   }
   const fit = new Float64Array( n ).fill( NaN );
   for ( let k = 0; k < n; ++k )
   {
      let model = Curve( k );
      for ( let j = 0; j < m; ++j )
         model += S[j]*steps[j][k];
      fit[k] = model;
   }
   return { fit, S, form: logForm ? "log" : "linear", w };
}

/*
 * True when ghost component o is a second fit of the zero order of removed
 * ghost g: concentric (within max( 0.05 R, 20 px )) and within 12 % of g's
 * radius at both edges (the outer, and the hole where either has one).
 */
#define MLR_GHOST_PROFILE_SAME_EDGES  0.12

function MLRGhostProfileSameOrder( o, g )
{
   const R = g.R0;
   if ( Math.hypot( o.centre.x - g.centre.x, o.centre.y - g.centre.y ) > Math.max( 0.05*R, 20 ) )
      return false;
   if ( Math.abs( o.R0 - R ) > MLR_GHOST_PROFILE_SAME_EDGES*R )
      return false;
   const ho = (o.epsilon > 0) ? o.epsilon*o.R0 : 0;
   const hg = (g.epsilon > 0) ? g.epsilon*R : 0;
   return Math.abs( ho - hg ) <= MLR_GHOST_PROFILE_SAME_EDGES*R;
}

/*
 * The "halo" form of MLRGhostProfileHalo(): v = beta H + a + b t + sum S
 * step, linear, on the rings idx, biweight passes.
 */
function MLRGhostProfileHaloShape( r, v, R, steps, idx, shape )
{
   const n = r.length;
   const m = steps.length;
   const p = 3 + m;
   const Row = ( k, row ) =>
   {
      row[0] = shape[k];
      row[1] = 1;
      row[2] = Math.log( r[k]/R );
      for ( let j = 0; j < m; ++j )
         row[3 + j] = steps[j][k];
   };
   const w = new Float64Array( n ).fill( 1 );
   const row = new Float64Array( p );
   const resid = new Float64Array( idx.length );
   let sol = null;
   for ( let pass = 0; pass < MLR_GHOST_PROFILE_PASSES; ++pass )
   {
      const N = new Float64Array( p*p );
      const b = new Float64Array( p );
      for ( const k of idx )
      {
         if ( !(w[k] > 0) )
            continue;
         Row( k, row );
         for ( let a = 0; a < p; ++a )
         {
            b[a] += w[k]*row[a]*v[k];
            for ( let d = 0; d < p; ++d )
               N[a*p + d] += w[k]*row[a]*row[d];
         }
      }
      const s = MLRGhostSmallSolve( N, b, p );
      if ( s === null )
         return null;
      sol = s;
      for ( let t = 0; t < idx.length; ++t )
      {
         Row( idx[t], row );
         let model = 0;
         for ( let a = 0; a < p; ++a )
            model += sol[a]*row[a];
         resid[t] = v[idx[t]] - model;
      }
      MLRGhostProfileWeights( resid, idx, v, w );
   }
   const fit = new Float64Array( n );
   for ( let k = 0; k < n; ++k )
   {
      if ( !(shape[k] === shape[k]) )
      {
         fit[k] = NaN;
         continue;
      }
      Row( k, row );
      let model = 0;
      for ( let a = 0; a < p; ++a )
         model += sol[a]*row[a];
      fit[k] = model;
   }
   const S = new Float64Array( m );
   for ( let j = 0; j < m; ++j )
      S[j] = sol[3 + j];
   return { fit, S, form: "halo", beta: sol[0], w };
}

/*
 * Stage D of design 7.13 (revision 8.3; R15 section 7): a radial profile for
 * every removed centre ghost, per accepted channel, after the lattice's
 * interior templates (step 9 of 7.6), with the geometry and the edge steps
 * held.
 *
 * 1. Rings of ghostProfileRing (at least two grid cells and one edge width)
 *    about the ghost's centre, from 0.8 hole radii (0.3 radii for a disc) to
 *    1.3 radii: medians of twelve sector medians of the block means (not
 *    the suppressed map: its 25th percentiles are biased against a model
 *    of means; the medians reject the stars) less the sky, the final
 *    lattice model, every removed ghost (stage C) and the ghost fit's
 *    polynomial. Left out: the spike strips, the star's core, cells inside
 *    the ghost fit's inner limit about the halo centre (the core, or the
 *    patch star removal left), cells at 0, the frame border of a registered
 *    image.
 * 2. The halo curve (MLRGhostProfileHalo()) is the ghost fit's own smooth
 *    model H, rescaled, plus a line in ln r, robustly, through the rings
 *    outside the lit part and those where q is held at 0; between the
 *    edges q is free, so the curve is interpolated there. On the synthetic
 *    starless master a cubic in ln r (design rev 8.3) could not follow the
 *    halo less the polynomial and left a q of -1 amplitude that cancelled
 *    a correct ghost; H is what stage C, the floor and test 5 use. Where H
 *    has taken part of a real profile, q is smaller: the safe direction.
 *    Without H, a cubic in ln r of the values' log (R15's form). The range is wider than design
 *    rev 8.3 said (0.8 hole radii to 1.3 radii): on a synthetic annulus
 *    that range left so few rings outside the ghost that the curve took
 *    most of a known bump; R15 measured over 0.75 to 1.8 radii.
 * 3. Every edge that was measured and left (another component, a ring left
 *    by ruling) is a step at its own radius in the same solve; rings within
 *    one ring width of it get q = 0, and they are what places the step.
 * 4. q per ring between the edges; errors from the whole fit repeated with
 *    each sector left out (jackknife), plus 1 % of the halo at the ring
 *    (the jackknife cannot see an error of the halo model, the same in
 *    every sector). Kept when the rings reject q = 0 at F >= 9 per ring,
 *    and only when the curve is anchored on both sides: two rings inside
 *    the hole and two outside the ghost keep their robust weight. A filled
 *    disc has no rings inside and keeps stage C. The removed interior is then stage C's plus q( r ),
 *    linear between ring centres, zero at both edges, never negative in
 *    total (MLRRenderGhostDisc()).
 * 5. Test 5 again: the profile is dropped where it makes the smooth light
 *    rise outward or dig below the ghost fit's halo in the footprint, where
 *    stage C did not.
 *
 * Sets ghost.perChannel[c].profile = { u[], q[], radii[], F, rings, form }
 * (u = radius/that channel's radius; q in data units) or null, and
 * ghost.profileReport. options: lengthScale (1), ring (px),
 * ghostProfile (true). Returns the report entries.
 */
function MLRFitGhostProfiles( maps, sources, lattices, skyModels, flags, options )
{
   const report = [];
   if ( MLROption( options, "ghostProfile", true ) === false )
      return report;
   const f = maps.factor;
   const W = maps.width;
   const H = maps.height;
   const nc = maps.mean.length;
   const ls = MLROption( options, "lengthScale", 1 );
   const ringPx = MLROption( options, "ring", MLR_GHOST_PROFILE_RING/ls );
   const registered = flags !== null && flags !== undefined && (flags.registered === true || flags.warped === true);
   const border = registered ? Math.ceil( MLR_INTERIOR_BORDER_PX/f ) : 0;
   const S = MLR_GHOST_PROFILE_SECTORS;
   for ( const s of sources )
   {
      if ( s.ghosts === undefined || s.ghosts === null || s.halo === null || s.halo === undefined )
         continue;
      const removed = s.ghosts.filter( g => MLRAdjustGhostSelected( g, null ) );
      if ( removed.length === 0 )
         continue;
      const at = (s.fitPosition !== undefined && s.fitPosition !== null) ? s.fitPosition : { x: s.x, y: s.y };
      const spikes = [];
      for ( const L of (s.lattices || []) )
         if ( L.vanes !== null && L.vanes !== undefined && L.vanes.anglesDeg !== undefined )
            for ( const a of L.vanes.anglesDeg )
               if ( !spikes.some( e => Math.abs( e.a - a ) < 1e-6 ) )
                  spikes.push( { a, x: Math.cos( a*Math.PI/180 ), y: Math.sin( a*Math.PI/180 ) } );
      const spikeHalf = MLR_INTERIOR_SPIKE_HALF_PX/ls + f/2;
      const core = MLR_GHOST_PROFILE_CORE*(s.rCore || 0);
      // the ghost fit's own inner limit about the halo centre: inside it (the
      // star's core, or the patch that star removal left, R10) the light is
      // not the star's halo, and no halo curve may run through it
      const rIn = (s.ghostFit !== undefined && s.ghostFit !== null && s.ghostFit.region !== undefined &&
                   s.ghostFit.region !== null && s.ghostFit.region.rIn > 0) ? s.ghostFit.region.rIn : 0;
      for ( const g of removed )
      {
         MLRHeartbeat( "ghostProfile" );
         const gx = g.centre.x;
         const gy = g.centre.y;
         const eps = (g.epsilon > 0) ? g.epsilon : 0;
         const channels = [];
         for ( let c = 0; c < nc; ++c )
         {
            const pc = g.perChannel[c];
            if ( pc !== undefined )
               pc.profile = null;
            if ( pc !== undefined && (pc.accepted || g.forced) && pc.amplitude > 0 && pc.radius > 0 )
               channels.push( c );
         }
         const entry = { ghostId: g.id, sourceId: s.id, channels: [] };
         g.profileReport = entry;
         report.push( entry );
         if ( channels.length === 0 )
            continue;
         if ( !(eps > 0) )
         {
            // no rings inside to anchor the halo curve: it would be
            // extrapolated inward from outside (the synthetic star scene
            // took +2.4 amplitudes that way)
            entry.reason = "a filled disc: no rings inside it to anchor the halo";
            continue;
         }
         let Rmax = 0;
         let wEdge = 0;
         for ( const c of channels )
         {
            Rmax = Math.max( Rmax, g.perChannel[c].radius );
            wEdge = Math.max( wEdge, g.perChannel[c].edgeWidth || 0 );
         }
         const ringW = Math.max( Math.min( ringPx, (1 - eps)*g.R0/MLR_GHOST_PROFILE_ACROSS ), 2*f, wEdge );
         const r0 = (eps > 0) ? MLR_GHOST_PROFILE_INNER_HOLE*eps*g.R0 : MLR_GHOST_PROFILE_INNER_DISC*g.R0;
         const r1 = MLR_GHOST_PROFILE_OUTER*Rmax;
         const nr = Math.floor( (r1 - r0)/ringW );
         if ( nr < MLR_GHOST_PROFILE_MIN_RINGS + 2 )
         {
            entry.reason = "too few rings";
            continue;
         }
         const rc = new Float64Array( nr );
         for ( let k = 0; k < nr; ++k )
            rc[k] = r0 + (k + 0.5)*ringW;
         // the crop of the maps
         const i0 = Math.max( 0, Math.floor( (gx - r1)/f ) - 1 );
         const j0 = Math.max( 0, Math.floor( (gy - r1)/f ) - 1 );
         const i1 = Math.min( W, Math.ceil( (gx + r1)/f ) + 2 );
         const j1 = Math.min( H, Math.ceil( (gy + r1)/f ) + 2 );
         if ( i1 - i0 < 4 || j1 - j0 < 4 )
         {
            entry.reason = "outside the frame";
            continue;
         }
         const tw = i1 - i0;
         const th = j1 - j0;
         const tile = MLRNewTile( i0, j0, tw, th, f );
         const plan = MLRRemovalPlan( lattices, maps.fullWidth, maps.fullHeight, nc, { sources } );
         const latticeLayer = (plan.items.length > 0) ? MLRRenderLatticeLayer( plan, tile ) : null;
         const ghostLayer = MLRRenderGhostLayer( plan, tile );
         // the cells: ring and sector, usable
         const cellRing = new Int32Array( tw*th ).fill( -1 );
         const cellSector = new Int32Array( tw*th );
         const ref = channels[0];
         const refMap = maps.mean[ref];
         for ( let j = 0; j < th; ++j )
         {
            const y = MLRTileCentre( j0, j, f );
            for ( let i = 0; i < tw; ++i )
            {
               const I = i0 + i;
               const J = j0 + j;
               if ( I < border || J < border || I >= W - border || J >= H - border )
                  continue;
               const d = refMap[J*W + I];
               if ( d === 0 || d !== d )
                  continue;
               const x = MLRTileCentre( i0, i, f );
               const r = Math.hypot( x - gx, y - gy );
               const k = Math.floor( (r - r0)/ringW );
               if ( k < 0 || k >= nr )
                  continue;
               if ( core > 0 && Math.hypot( x - at.x, y - at.y ) < core )
                  continue;
               if ( rIn > 0 && Math.hypot( x - s.halo.x, y - s.halo.y ) < rIn )
                  continue;
               let onSpike = false;
               for ( const e of spikes )
                  if ( Math.abs( (x - at.x)*e.y - (y - at.y)*e.x ) < spikeHalf )
                  {
                     onSpike = true;
                     break;
                  }
               if ( onSpike )
                  continue;
               let a = Math.atan2( y - gy, x - gx );
               if ( a < 0 )
                  a += 2*Math.PI;
               cellRing[j*tw + i] = k;
               cellSector[j*tw + i] = Math.min( S - 1, Math.floor( a*S/(2*Math.PI) ) );
            }
         }
         // the edges measured and left: steps about their own centres, and
         // the zones where q stays 0
         const steps = [];
         const zeroZone = new Uint8Array( nr );
         const leftEdges = MLROption( options, "leftEdges", "measured" );
         const left = [];
         for ( const o of s.ghosts )
         {
            if ( removed.includes( o ) || !(o.R0 > 0) )
               continue;
            // an edge that was measured: its edge test passed (a candidate
            // that did not reach ghostEdgeZ is not an edge of the image)
            if ( leftEdges === "measured" && !(o.tests !== undefined && o.tests.edge === true) )
               continue;
            // a component concentric with the removed ghost and within 12 %
            // of both its edges is a second fit of the same zero order (on
            // the OIII master 722 / 426 px against 792 / 398 px, 4 px apart):
            // its "edges" are the interior that this stage measures
            if ( MLRGhostProfileSameOrder( o, g ) )
               continue;
            left.push( o.id );
            const d = Math.hypot( o.centre.x - gx, o.centre.y - gy );
            const ow = Math.max( ...o.perChannel.map( p => p.edgeWidth || 0 ), f );
            const radii = [ o.R0 ];
            if ( o.epsilon > 0 )
               radii.push( o.epsilon*o.R0 );
            for ( let e = 0; e < radii.length; ++e )
            {
               const Re = radii[e];
               const lo = Re - d - ow/2;
               const hi = Re + d + ow/2;
               if ( hi < r0 || lo > r1 )
                  continue;
               const col = new Float64Array( nr );
               for ( let k = 0; k < nr; ++k )
               {
                  const x = rc[k];
                  // inside that edge's circle: 1 (its disc adds light; the
                  // hole edge takes it away again)
                  const inside = (x <= lo) ? 1 : ((x >= hi) ? 0 : (hi - x)/(hi - lo));
                  col[k] = (e === 0) ? inside : -inside;
                  // q = 0 within one ring width of the edge, smeared by the
                  // offset of its centre and its width
                  if ( Math.abs( x - Re ) < ringW + d + ow/2 )
                     zeroZone[k] = 1;
               }
               let lo1 = Infinity;
               let hi1 = -Infinity;
               for ( let k = 0; k < nr; ++k )
               {
                  lo1 = Math.min( lo1, col[k] );
                  hi1 = Math.max( hi1, col[k] );
               }
               if ( hi1 - lo1 > 0.5 )
                  steps.push( col );
            }
         }
         for ( const c of channels )
         {
            const pc = g.perChannel[c];
            const A = pc.amplitude;
            const Rc = pc.radius;
            const ce = { channel: c, kept: false, F: NaN, rings: 0, reason: "", left };
            entry.channels.push( ce );
            const map = maps.mean[c];
            // the residual y: data - sky - lattice - ghosts (stage C) - polynomial
            const y = new Float64Array( tw*th );
            const cells = [];
            const cellsH = [];
            for ( let k = 0; k < nr*S; ++k )
            {
               cells.push( [] );
               cellsH.push( [] );
            }
            for ( let j = 0; j < th; ++j )
            {
               const yy = MLRTileCentre( j0, j, f );
               for ( let i = 0; i < tw; ++i )
               {
                  const q = j*tw + i;
                  if ( cellRing[q] < 0 )
                     continue;
                  const xx = MLRTileCentre( i0, i, f );
                  let v = map[(j0 + j)*W + i0 + i] - MLRSkyModelValue( skyModels[c], xx, yy );
                  if ( latticeLayer !== null )
                     v -= latticeLayer[c][q];
                  if ( ghostLayer !== null )
                     v -= ghostLayer[c][q];
                  const h = MLRGhostHaloValue( s.halo, c, xx, yy, false );
                  v -= MLRGhostHaloValue( s.halo, c, xx, yy, true ) - h;
                  y[q] = v;
                  cells[cellRing[q]*S + cellSector[q]].push( v );
                  cellsH[cellRing[q]*S + cellSector[q]].push( h );
               }
            }
            const sectorMed = new Float64Array( nr*S ).fill( NaN );
            const sectorH = new Float64Array( nr*S ).fill( NaN );
            for ( let k = 0; k < nr*S; ++k )
               if ( cells[k].length >= MLR_GHOST_PROFILE_SECTOR_CELLS )
               {
                  sectorMed[k] = MLRMedian( cells[k] );
                  sectorH[k] = MLRMedian( cellsH[k] );
               }
            const RingValues = ( leave, med ) =>
            {
               const out = new Float64Array( nr ).fill( NaN );
               for ( let k = 0; k < nr; ++k )
               {
                  const list = [];
                  for ( let t = 0; t < S; ++t )
                     if ( t !== leave && sectorMed[k*S + t] === sectorMed[k*S + t] )
                        list.push( med[k*S + t] );
                  if ( list.length >= MLR_GHOST_PROFILE_MIN_SECTORS - ((leave >= 0) ? 1 : 0) )
                     out[k] = MLRMedian( list );
               }
               return out;
            };
            // the rings between the edges (q free) and the others (q = 0)
            const e = Math.max( pc.edgeWidth || 0, f );
            const inner = (eps > 0) ? eps*Rc : r0;
            const between = new Uint8Array( nr );
            for ( let k = 0; k < nr; ++k )
               between[k] = (rc[k] - ringW/2 >= inner + e && rc[k] + ringW/2 <= Rc - e && !zeroZone[k]) ? 1 : 0;
            const Profile = leave =>
            {
               const v = RingValues( leave, sectorMed );
               const fit = MLRGhostProfileHalo( rc, v, Rc, steps, between, RingValues( leave, sectorH ) );
               if ( fit === null )
                  return null;
               const q = new Float64Array( nr ).fill( NaN );
               for ( let k = 0; k < nr; ++k )
                  if ( between[k] && v[k] === v[k] )
                     q[k] = v[k] - fit.fit[k];
               return { q, form: fit.form, v, fit: fit.fit, w: fit.w };
            };
            const full = Profile( -1 );
            // gate 1: the curve is anchored on both sides of the lit part
            // (rings inside the hole and outside the ghost that kept their
            // biweight weight), else it is an extrapolation
            let anchorsIn = 0;
            let anchorsOut = 0;
            if ( full !== null )
               for ( let k = 0; k < nr; ++k )
               {
                  if ( !(full.w[k] >= MLR_GHOST_PROFILE_ANCHOR_W) || !(full.v[k] === full.v[k]) || between[k] )
                     continue;
                  if ( rc[k] + ringW/2 <= inner )
                     ++anchorsIn;
                  else if ( rc[k] - ringW/2 >= Rc )
                     ++anchorsOut;
               }
            ce.anchors = [ anchorsIn, anchorsOut ];
            const debug = MLROption( options, "debug", null );
            if ( debug !== null )
               debug.push( { ghost: g.id, channel: c, rc: Array.from( rc ), ringW, between: Array.from( between ),
                             zeroZone: Array.from( zeroZone ), steps: steps.length,
                             v: (full !== null) ? Array.from( full.v ) : null, fit: (full !== null) ? Array.from( full.fit ) : null,
                             A } );
            if ( full === null )
            {
               ce.reason = "no halo curve";
               continue;
            }
            if ( anchorsIn < MLR_GHOST_PROFILE_ANCHORS || anchorsOut < MLR_GHOST_PROFILE_ANCHORS )
            {
               ce.reason = "the halo curve is not anchored on both sides (" + anchorsIn + " rings inside, " + anchorsOut +
                           " outside)";
               continue;
            }
            const jack = [];
            for ( let t = 0; t < S; ++t )
            {
               const one = Profile( t );
               if ( one !== null )
                  jack.push( one.q );
            }
            let chi = 0;
            let count = 0;
            let sumQ2 = 0;
            const sigma = new Float64Array( nr ).fill( NaN );
            for ( let k = 0; k < nr; ++k )
            {
               if ( !(full.q[k] === full.q[k]) )
                  continue;
               const vals = jack.map( a => a[k] ).filter( x => x === x );
               if ( vals.length < 3 )
                  continue;
               const mean = vals.reduce( ( a, x ) => a + x, 0 )/vals.length;
               const model = MLR_GHOST_PROFILE_MODEL_ERROR*Math.abs( full.fit[k] );
               const s2 = (vals.length - 1)/vals.length*vals.reduce( ( a, x ) => a + (x - mean)*(x - mean), 0 ) + model*model;
               sigma[k] = Math.sqrt( s2 );
               if ( s2 > 0 )
               {
                  chi += full.q[k]*full.q[k]/s2;
                  sumQ2 += full.q[k]*full.q[k];
                  ++count;
               }
            }
            ce.rings = count;
            ce.form = full.form;
            ce.F = (count > 0) ? chi/count : NaN;
            ce.rms = (count > 0) ? Math.sqrt( sumQ2/count )/A : NaN;
            if ( count < MLR_GHOST_PROFILE_MIN_RINGS )
            {
               ce.reason = "too few rings between the edges";
               continue;
            }
            if ( !(ce.F >= MLR_GHOST_PROFILE_F) )
            {
               ce.reason = "q = 0 not rejected (F " + ce.F.toFixed( 1 ) + ")";
               continue;
            }
            // the nodes: 0 at the inner end and at the edge, the rings between
            const u = [ inner/Rc ];
            const qv = [ 0 ];
            const radii = [ inner ];
            for ( let k = 0; k < nr; ++k )
               if ( rc[k] > inner && rc[k] < Rc )
               {
                  u.push( rc[k]/Rc );
                  radii.push( rc[k] );
                  qv.push( (full.q[k] === full.q[k] && sigma[k] === sigma[k]) ? full.q[k] : 0 );
               }
            u.push( 1 );
            qv.push( 0 );
            radii.push( Rc );
            const profile = { u: Float64Array.from( u ), q: Float64Array.from( qv ), radii: Float64Array.from( radii ),
                              F: ce.F, rings: count, form: full.form };
            // test 5 again, with the profile against without
            pc.profile = profile;
            const withP = MLRRenderGhostDisc( tile, MLRAdjustGhostChannel( g, c, null, s.id ), { weight: A } );
            pc.profile = null;
            const without = MLRRenderGhostDisc( tile, MLRAdjustGhostChannel( g, c, null, s.id ), { weight: A } );
            const check = MLRGhostProfileSmoothCheck( tile, y, cellRing, withP, without, s.halo, c, g, Rc, ringW );
            ce.test5 = check;
            if ( check.failed )
            {
               ce.reason = "test 5: " + check.why;
               continue;
            }
            pc.profile = profile;
            ce.kept = true;
            ce.reason = "kept";
            ce.max = Math.max( ...qv.map( Math.abs ) )/A;
         }
      }
   }
   return report;
}

/*
 * Test 5 of design 7.13 for a stage D profile: rings about the ghost fit's
 * halo centre, over the ghost's footprint. (i) The ring medians of the
 * corrected data (y less the profile layer) do not rise outward by more than
 * 2 sigma plus the halo model error; (ii) at most a tenth of the rings lie
 * more than 2 sigma below the halo H. Fails only where the profile breaks
 * what stage C kept. Returns { failed, why, rise: [ without, with ],
 * holes: [ without, with ] }.
 */
function MLRGhostProfileSmoothCheck( tile, y, cellUsed, withP, without, halo, c, g, R, ringW )
{
   const f = tile.scale;
   const hx = halo.x;
   const hy = halo.y;
   const d = Math.hypot( g.centre.x - hx, g.centre.y - hy );
   const lo = Math.max( 0, ((g.epsilon > 0) ? g.epsilon*R : 0) - d );
   const hi = R + d;
   const rings = new Map();
   for ( let j = 0; j < tile.height; ++j )
   {
      const yy = MLRTileCentre( tile.y0, j, f );
      for ( let i = 0; i < tile.width; ++i )
      {
         const q = j*tile.width + i;
         if ( cellUsed[q] < 0 )
            continue;
         const xx = MLRTileCentre( tile.x0, i, f );
         const r = Math.hypot( xx - hx, yy - hy );
         if ( r < lo || r > hi )
            continue;
         const key = Math.floor( r/ringW );
         if ( !rings.has( key ) )
            rings.set( key, { a: [], b: [], ha: [], hb: [] } );
         const e = rings.get( key );
         const h = MLRGhostHaloValue( halo, c, xx, yy, false );
         const plain = y[q] + without[q];         // y has stage C out; this is the data less the rest
         const va = plain - without[q];
         const vb = plain - withP[q];
         e.a.push( va );
         e.b.push( vb );
         e.ha.push( va - h );
         e.hb.push( vb - h );
      }
   }
   const keys = Array.from( rings.keys() ).sort( ( p, q ) => p - q );
   const Measure = ( key, hkey ) =>
   {
      let worst = 0;
      for ( let t = 0; t + 1 < keys.length; ++t )
      {
         if ( keys[t + 1] !== keys[t] + 1 )
            continue;
         const A = rings.get( keys[t] )[key];
         const B = rings.get( keys[t + 1] )[key];
         if ( A.length < 8 || B.length < 8 )
            continue;
         const ma = MLRMedian( A );
         const mb = MLRMedian( B );
         const sa = MLRMADSigma( A )*1.2533/Math.sqrt( A.length );
         const sb = MLRMADSigma( B )*1.2533/Math.sqrt( B.length );
         const tol = MLR_GHOST_PROFILE_HOLE_SIGMA*Math.hypot( sa, sb ) + MLR_GHOST_PROFILE_RISE_TOL*Math.abs( ma );
         if ( tol > 0 )
            worst = Math.max( worst, (mb - ma)/tol );
      }
      let below = 0;
      let count = 0;
      for ( const k of keys )
      {
         const v = rings.get( k )[hkey];
         if ( v.length < 8 )
            continue;
         ++count;
         if ( MLRMedian( v ) < -MLR_GHOST_PROFILE_HOLE_SIGMA*MLRMADSigma( v ) )
            ++below;
      }
      return { rise: worst, holes: (count > 0) ? below/count : 0 };
   };
   const a = Measure( "a", "ha" );
   const b = Measure( "b", "hb" );
   const riseFail = b.rise > 1 && b.rise > a.rise + 1e-9;
   const holeFail = b.holes > MLR_GHOST_PROFILE_HOLE_RINGS && b.holes > a.holes;
   return { failed: riseFail || holeFail,
            why: riseFail ? "the smooth light rises outward" : (holeFail ? "below the halo in the footprint" : ""),
            rise: [ a.rise, b.rise ], holes: [ a.holes, b.holes ] };
}

#endif   // __MLRInterior_js

// ----------------------------------------------------------------------------
// EOF MLRInterior.js - Released 2026-12-30
