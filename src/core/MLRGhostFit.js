// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGhostFit.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.32
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The centre-ghost fit of design section 7.13 (milestone M9, revision 7,
 * D12): stage 5b, after the lattice fit of a source.
 *
 *    result = MLRFitGhost( channels, width, height, source, options )
 *    value  = MLRGhostHaloValue( halo, channel, x, y )      the floor's H
 *
 * Model, per channel, on block means of a crop about the source:
 *
 *    Y(x) = H( |x - x*| ) + p(x) + Sum_e A_e D_e( x )
 *    H    = Sum_j d_j S_j( ln r ),  d_j >= 0      S_j = Sum_{k<=j} B_k, the
 *           cumulative cubic B-splines on uniform knots in ln r: every
 *           non-negative combination is non-increasing in r (the halo)
 *    p    = 1, x, y, x^2, xy, y^2 about the source, projected out
 *    D_e  = MLRRenderGhostDisc(): the pupil (epsilon, vanes) of radius R_e,c
 *           about c_e, linear radial gradient gR_e, edge ramp w_e,c
 *
 * The data are the block means minus the sky models minus the accepted
 * lattice model rendered on the same grid. One NNLS on the normal equations
 * (p eliminated by a Schur complement) gives the halo decrements and the
 * amplitudes together; five biweight passes (c = 4.685, scale 1.4826 MAD)
 * with base weights 1/( sigma^2 + ( haloModelError H^ )^2 ). Centres, radii
 * and edge widths are held at the measured values (design 7.13 table).
 *
 * Acceptance per edge (design 7.13, all of them, else "measured, not
 * removed"): 1 an edge (isGhost, edge width <= 0.12 R, >= 120 degrees of
 * arc in the frame); 2 a disc, not a ring or a knee (beats no ghost and a
 * ring of width 2w at F >= 9; on an obstructed train the hole edge measured
 * or the annulus beats the filled disc at F >= 9); 3 an amplitude >= 5 sigma
 * in a channel (channels accepted one by one); 4 flat (the step re-measured
 * at full resolution with the ghost subtracted is <= 0.25 of the original,
 * or within 2 sigma); 5 the halo intact ((i) H refitted alone beyond
 * 1.1 R_max reproduces the joint H there within 3 %; (ii) no more than a
 * tenth of the rings of the corrected crop inside the footprint lie below
 * H by more than 2 sigma); 6 the flux limit when the source's flux is
 * complete; 7 selection (the strongest, plus every edge within 10 % of an
 * accepted lattice's disc radius, up to ghostMaxEdges); a dropped edge that
 * was in the model is refitted out once, its band masked.
 *
 * Choices made where the design leaves room (reported with M9):
 *
 * - The fit uses the block-mean map (blocks the star suppression flagged at
 *   zero weight), not the star-suppressed map: the 25th percentile is not
 *   linear across an edge (it shrinks discs by about a quarter block, M6),
 *   and the amplitude is what this fit measures.
 * - The grid: the ghost factor, coarsened until the region holds at most
 *   ghostMaxCells (2.5e5) cells.
 * - Knots: the largest number of uniform intervals in ln r whose spacing is
 *   at least haloKnotLn and 4 edge widths at the smallest radius.
 * - The F statistics divide the RSS differences by the residual variance of
 *   the full model (weighted, after the last reweighting).
 * - The gradient gR is fitted per edge by golden section in +/- 1 with the
 *   amplitudes and halo re-solved at each trial (channels summed); epsilon,
 *   when the hole edge is not measured, by golden section within +/- 0.06 of
 *   the accepted lattice's (else the profile's) value, kept only at F >= 9.
 * - Test 5 (i) is judged on the rings from 1.1 R_max to rOut as the largest
 *   difference relative to max( H, 3 ring sigma ).
 *
 * Revision 8 (M9b, the default; ghostMode "m9" is the fit above bit for
 * bit, MLRFitGhostM9()): MLRFitGhostM9b() finds the zero orders in 2-D and
 * takes the amount from the edge (design 4.6, 7.13):
 *
 * - One grid about the halo centre covers the height range (3 to 45 mm) and
 *   the search centres: each accepted lattice's pattern centre, the star
 *   for a ghost-only source, the centres of the edges of design 7.5, and,
 *   when the source is placed to 0.05 R, the point a surface parallel to
 *   the lattice's predicts, p_e = x* + ( R/discRadius )( cp - x* ).
 * - Stage A: the smooth model (the halo spline about the star, non-
 *   increasing; without a star its centre fitted by Nelder-Mead and its
 *   sign free) and, by matching pursuit, the ring-step profile of the
 *   residual about every search centre (the stage B estimator at every
 *   radius, a one-block seed width), the strongest peak (z >= 3) fitted as
 *   a component with the ones kept so far held: centre within the bound of
 *   its surface (max( 0.05 R, 20 px ) for the lattice surface's own zero
 *   order, 0.20 R about each centre for another surface with a 5 x 5 start
 *   grid, 0.30 R about a star), radius +/- 5 % (or half the search band),
 *   epsilon +/- 0.06, edge width to 0.15 R, a radial gradient as a shape
 *   term; then per channel the radius and the edge width; the vane depth
 *   kept at F >= 9. Six searched candidates at most, plus each lattice's
 *   disc radius, plus a measured edge of design 7.5 that no kept disc
 *   explains (tested at its own geometry: a ring there is left out of the
 *   fit, as M9 left it). Components that later ones make redundant are
 *   pruned; each kept disc is refitted once with the others held.
 * - Stage B: the edge step in a band max( 4 w, 0.06 R, 3 blocks ) about the
 *   edge, other kept edges in the band as further columns, a cubic trend,
 *   uniform weights (the band is local) and five biweight passes; sigma
 *   from a jackknife over 12 sectors; an annulus also its hole step.
 * - Stage C: the rim level is the edge step; a confirmed hole edge fixes
 *   the gradient from the two steps, else a fainter centre only at F >= 9;
 *   the smooth model solved again with the removed components held (the
 *   floor's H).
 * - Tests 1 to 7 of design 7.13 (revision 8): z_edge >= 5 at a searched
 *   radius, 4 at a lattice-predicted one; disc against none and ring, the
 *   annulus against the filled disc; further channels at z >= 3; flat both
 *   ways at full resolution per channel (a further channel that is not is
 *   not removed); the smooth light intact; flux; selection.
 *
 * Choices made where revision 8 leaves room (reported with M9b): the
 * component fits use the base weights, not robust ones (robust weights at
 * a wrong start discount the cells of the true edge); a held component's
 * column on the channel sum is the sum of its per-channel shapes weighted
 * by its per-channel amplitudes; ghostMaxEdgeWidth is 0.15 R (R12: the
 * Sirius edge is 0.12 R wide, at revision 8's bound; the haloShoulder knee
 * is 0.3 R and stays out).
 *
 * Coordinates: full-resolution image pixels, centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRGhostFit_js
#define __MLRGhostFit_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRMaps.js"
#include "MLRLocal.js"
#include "MLRGhostDisc.js"
#include "MLRRemoval.js"

#define MLR_GF_GHOST_Z            5        // design 7.12 ghostZ
#define MLR_GF_ACCEPT_SIGMA       5        // ghostAcceptSigma
#define MLR_GF_MAX_EDGE_WIDTH     0.12     // ghostMaxEdgeWidth, of the radius
#define MLR_GF_KNOT_LN            0.5      // haloKnotLn
#define MLR_GF_MODEL_ERROR        0.02     // haloModelError
#define MLR_GF_FLATNESS           0.25     // ghostFlatness: residual step <= 0.25 of the step ...
#define MLR_GF_FLATNESS_SIGMA     2        // ... or within 2 sigma
#define MLR_GF_LEVEL_Z            10       // D326: an edge as sure as this is brought to its flat level before it is taken out ...
#define MLR_GF_LEVEL_MIN          0.6      // ... by a factor from this
#define MLR_GF_LEVEL_MAX          1.5      // ... to this
#define MLR_GF_PAIR_Z             10       // D353: two edges at least this sure in the search's first round ...
#define MLR_GF_PAIR_RATIO         1.25     // ... their radii at most this far apart (and MLR_GF_PAIR_NEAR at least) ask for the fit together
#define MLR_GF_PAIR_TRIES         3        // ... at most so many such pairs
#define MLR_GF_PAIR_FROM          0.84     // the two are looked for from this share of their mean radius ...
#define MLR_GF_PAIR_TO            1.19     // ... to this one
#define MLR_GF_PAIR_BAND          0.12     // ... in a band this much wider (radii)
#define MLR_GF_PAIR_NEAR          0.05     // ... at least this far apart
#define MLR_GF_PAIR_WIDTH         0.9      // ... their edges at most this share of the widest one allowed
#define MLR_GF_PAIR_SPREAD        0.06     // ... a channel's radius at most this far from the clearest one's
#define MLR_GF_PAIR_SOFT          0.05     // ... the second's edge at most this wide (radii)
#define MLR_GF_PAIR_MIDDLES       0.03     // ... their middles at most this far apart (radii)
#define MLR_GF_PAIR_ROUNDS        6
#define MLR_GF_LEVEL_GRADIENT     0.9      // D332: ... unless its slope is at its limit (1)
#define MLR_GF_MAX_EDGES          3        // ghostMaxEdges
#define MLR_GF_CANDIDATES         6        // candidate edges in the model
#define MLR_GF_F                  9        // F >= 9 for the model comparisons
#define MLR_GF_MIN_ARC_DEG        120
#define MLR_GF_MAX_CELLS          250000
#define MLR_GF_IRLS_PASSES        5
#define MLR_GF_GRADIENT_MAX       1        // fitGhostGradient: +/- 1
#define MLR_GF_EPSILON_BOUND      0.06
#define MLR_GF_HALO_TOLERANCE     0.03     // test 5 (i)
#define MLR_GF_HOLE_RINGS         0.10     // test 5 (ii): at most a tenth of the rings ...
#define MLR_GF_HOLE_SIGMA         2        // ... more than 2 sigma below H
#define MLR_GF_SELECT_DISC        0.10     // selection: within 10 % of a lattice's disc radius
#define MLR_GF_FLUX_LIMIT         1.0
#define MLR_GF_BAND_WIDTHS        2        // a band of +/- 2 edge widths about an edge not in the model

// revision 8 (M9b; design 7.12 and 7.13)
#define MLR_GF_SEED_Z             3        // ghostSeedZ: ring-step peaks that become candidates
#define MLR_GF_EDGE_Z             5        // ghostEdgeZ at a radius the search chose
#define MLR_GF_EDGE_Z_PREDICTED   4        // ... at a radius an accepted lattice's discRadius predicts
#define MLR_GF_PREDICTED_TOLERANCE 0.03    // ... within 3 %
#define MLR_GF_CHANNEL_Z          3        // ghostChannelZ: the further channels of an accepted zero order
#define MLR_GF_HOLE_Z             3        // a confirmed hole edge
#define MLR_GF_MAX_EDGE_WIDTH_M9B 0.15     // ghostMaxEdgeWidth since M9b (R12: the Sirius edge is 0.12 R wide)
#define MLR_GF_OWN_DISC           0.10     // the lattice surface's own zero order: radius within 10 % of discRadius
#define MLR_GF_OWN_BOUND          0.05     // ghostCentreBound about the pattern centre: max( 0.05 R, ...
#define MLR_GF_OWN_BOUND_PX       20       // ... 20 px of a real frame )

// revision 8.20 (M11m; design 7.31, D184)
#define MLR_CENTRE_MIN_Z          3        // the fallback's outer step, in sigma, to be removed without the box
#define MLR_GF_DRAWN_CENTRE       0.25     // M11r (D242): a kept disc within 0.25 drawn radii of the drawn ghost ...
#define MLR_GF_DRAWN_RADIUS       0.20     // ... and 20 % in radius is the drawn ghost
#define MLR_GF_OTHER_BOUND        0.20     // another surface: 0.20 R about each search centre (revision 8.1)
#define MLR_GF_STAR_BOUND         0.30     // a ghost-only source: 0.30 R about the star
#define MLR_GF_PLACED_FRACTION    0.05     // the predicted point is used when the source is placed to 0.05 R
#define MLR_GF_CENTRE_GRID        5        // ghostCentreGrid: 5 x 5 starts over each search region
#define MLR_GF_RADIUS_BOUND       0.05     // the radius within +/- 5 % of the candidate's
#define MLR_GF_BAND_EDGE_WIDTHS   4        // ghostBand: max( 4 edge widths, ...
#define MLR_GF_BAND_FRACTION      0.06     // ... 0.06 R, ...
#define MLR_GF_BAND_BLOCKS        3        // ... 3 blocks ) either side of the edge
#define MLR_GF_SECTORS            12       // the jackknife's azimuth sectors
#define MLR_GF_SEARCH_CELLS       250000   // cells of the search grid
#define MLR_GF_COMPONENT_EVALS    150      // Nelder-Mead evaluations per component (design: under 200)
#define MLR_GF_HALO_EVALS         60       // ... of the starless halo centre
#define MLR_GF_PEAK_WINDOW        0.04     // ring-step peaks: local maxima within +/- 4 % in radius

var MLR_GF_DEFAULT_MODE = "m9b";           // ghostMode: "m9b"; "m9" is M9's fit bit for bit

// ----------------------------------------------------------------------------
// Halo basis
// ----------------------------------------------------------------------------

/*
 * The cumulative cubic B-spline columns of the halo at u = ln r: S_j( u ) =
 * Sum_{k <= j} B_k( u ), j = 0 ... n + 1 (the last cumulative, 1 everywhere,
 * is the constant and is left to p), for n uniform intervals on [u0, u0 +
 * n du]; u is clamped to that range. Writes count = n + 2 values to out.
 */
function MLRGhostHaloColumns( u, u0, du, n, out )
{
   const m = n + 3;                       // basis functions B_0 ... B_{n+2}
   let t = (u - u0)/du;
   if ( t < 0 )
      t = 0;
   if ( t > n )
      t = n;
   let i = Math.floor( t );
   if ( i >= n )
      i = n - 1;
   const s = t - i;
   const s2 = s*s;
   const s3 = s2*s;
   // B_i ... B_{i+3} are the four non-zero basis functions
   const b0 = (1 - s)*(1 - s)*(1 - s)/6;
   const b1 = (3*s3 - 6*s2 + 4)/6;
   const b2 = (-3*s3 + 3*s2 + 3*s + 1)/6;
   const b3 = s3/6;
   let acc = 0;
   for ( let j = 0; j < m - 1; ++j )
   {
      if ( j === i )
         acc += b0;
      else if ( j === i + 1 )
         acc += b1;
      else if ( j === i + 2 )
         acc += b2;
      else if ( j === i + 3 )
         acc += b3;
      out[j] = acc;
   }
   return m - 1;
}

/*
 * The fitted halo H of a source in one channel at (x, y) (design 7.9 floor
 * and Leftover view): the non-increasing spline about the source; inside
 * rMin the value at rMin, beyond rMax the value at rMax. With options
 * withBackground, the projected-out polynomial p is added.
 */
function MLRGhostHaloValue( halo, channel, x, y, withBackground )
{
   if ( halo === null || halo === undefined )
      return 0;
   const d = halo.coefficients[channel];
   if ( d === undefined || d === null )
      return 0;
   const r = Math.min( Math.max( Math.hypot( x - halo.x, y - halo.y ), halo.rMin ), halo.rMax );
   const cols = halo.scratch || (halo.scratch = new Float64Array( halo.n + 3 ));
   const count = MLRGhostHaloColumns( Math.log( r ), halo.u0, halo.du, halo.n, cols );
   let v = 0;
   for ( let j = 0; j < count && j < d.length; ++j )
      v += d[j]*cols[j];
   if ( halo.power !== undefined && halo.power[channel] > 0 )
      v *= Math.pow( r/halo.rMin, -halo.power[channel] );
   if ( withBackground && halo.poly !== undefined && halo.poly !== null && halo.poly[channel] !== null )
   {
      const p = halo.poly[channel];
      const xs = (x - halo.x)/halo.polyScale;
      const ys = (y - halo.y)/halo.polyScale;
      v += p[0] + p[1]*xs + p[2]*ys + p[3]*xs*xs + p[4]*xs*ys + p[5]*ys*ys;
   }
   return v;
}

// ----------------------------------------------------------------------------
// The linear solve
// ----------------------------------------------------------------------------

/*
 * Weighted NNLS of y on non-negative columns cols[] with the free columns
 * free[] eliminated (Schur complement), on cells sel[] with weights w[].
 * Returns { x (non-negative coefficients), p (free coefficients), rss,
 *           sigma (of x, from the inverse reduced normal matrix of the
 *           active set, times s2 = rss/(n - m)), s2, n }.
 */
function MLRGhostSolve( cols, free, y, w, sel )
{
   return MLRGhostSolveNormal( MLRGhostNormal( cols, free, y, w, sel ) );
}

/*
 * The weighted normal equations of MLRGhostSolve(): { N (M x M, the
 * non-negative columns first), b, yWy, nUsed, m, k }.
 */
function MLRGhostNormal( cols, free, y, w, sel )
{
   MLRHeartbeat();
   const m = cols.length;
   const k = free.length;
   const all = cols.concat( free );
   const M = m + k;
   const N = new Float64Array( M*M );
   const b = new Float64Array( M );
   let yWy = 0;
   let nUsed = 0;
   const v = new Float64Array( M );
   for ( let t = 0; t < sel.length; ++t )
   {
      const q = sel[t];
      const wq = w[q];
      if ( !(wq > 0) )
         continue;
      ++nUsed;
      const yq = y[q];
      yWy += wq*yq*yq;
      for ( let a = 0; a < M; ++a )
         v[a] = all[a][t];
      for ( let a = 0; a < M; ++a )
      {
         const va = v[a];
         if ( va === 0 )
            continue;
         const wa = wq*va;
         b[a] += wa*yq;
         const row = a*M;
         for ( let c = a; c < M; ++c )
            N[row + c] += wa*v[c];
      }
   }
   for ( let a = 0; a < M; ++a )
      for ( let c = 0; c < a; ++c )
         N[a*M + c] = N[c*M + a];
   return { N, b, yWy, nUsed, m, k };
}

/*
 * A copy of normal equations with non-negative column j replaced by col
 * (the others as in allCols = cols.concat( free )).
 */
function MLRGhostReplaceColumn( nrm, j, col, allCols, y, w, sel )
{
   MLRHeartbeat();
   const M = nrm.m + nrm.k;
   const N = Float64Array.from( nrm.N );
   const b = Float64Array.from( nrm.b );
   const row = new Float64Array( M );
   let bj = 0;
   for ( let t = 0; t < sel.length; ++t )
   {
      const q = sel[t];
      const wq = w[q];
      if ( !(wq > 0) )
         continue;
      const vj = col[t];
      if ( vj === 0 )
         continue;
      const wv = wq*vj;
      bj += wv*y[q];
      for ( let c = 0; c < M; ++c )
         row[c] += wv*((c === j) ? vj : allCols[c][t]);
   }
   for ( let c = 0; c < M; ++c )
   {
      N[j*M + c] = row[c];
      N[c*M + j] = row[c];
   }
   b[j] = bj;
   return { N, b, yWy: nrm.yWy, nUsed: nrm.nUsed, m: nrm.m, k: nrm.k };
}

/*
 * Normal equations without the non-negative columns listed in drop.
 */
function MLRGhostDropColumns( nrm, drop )
{
   const M = nrm.m + nrm.k;
   const keep = [];
   for ( let a = 0; a < M; ++a )
      if ( drop.indexOf( a ) < 0 )
         keep.push( a );
   const M2 = keep.length;
   const N = new Float64Array( M2*M2 );
   const b = new Float64Array( M2 );
   for ( let i = 0; i < M2; ++i )
   {
      b[i] = nrm.b[keep[i]];
      for ( let j = 0; j < M2; ++j )
         N[i*M2 + j] = nrm.N[keep[i]*M + keep[j]];
   }
   return { N, b, yWy: nrm.yWy, nUsed: nrm.nUsed, m: nrm.m - drop.length, k: nrm.k };
}

/*
 * The solution of normal equations (see MLRGhostSolve()); the RSS from the
 * quadratic form, rss = yWy - 2 theta'b + theta'N theta.
 */
function MLRGhostSolveNormal( nrm )
{
   const m = nrm.m;
   const k = nrm.k;
   const M = m + k;
   const N = nrm.N;
   const b = nrm.b;
   const nUsed = nrm.nUsed;
   // Schur complement of the free block
   const Nff = new Float64Array( k*k );
   for ( let a = 0; a < k; ++a )
      for ( let c = 0; c < k; ++c )
         Nff[a*k + c] = N[(m + a)*M + m + c];
   MLRAddRidge( Nff, k, 1e-12 );
   const Lf = MLRCholesky( Nff, k );
   const Nr = new Float64Array( m*m );
   const br = new Float64Array( m );
   const X = [];          // Nff^-1 N_fc columns
   for ( let a = 0; a < m; ++a )
   {
      const col = new Float64Array( k );
      for ( let c = 0; c < k; ++c )
         col[c] = N[(m + c)*M + a];
      X.push( (Lf !== null) ? MLRCholeskySolve( Lf, k, col ) : new Float64Array( k ) );
   }
   const bf = new Float64Array( k );
   for ( let c = 0; c < k; ++c )
      bf[c] = b[m + c];
   const xf = (Lf !== null) ? MLRCholeskySolve( Lf, k, bf ) : new Float64Array( k );
   for ( let a = 0; a < m; ++a )
   {
      let s = b[a];
      for ( let c = 0; c < k; ++c )
         s -= N[(m + c)*M + a]*xf[c];
      br[a] = s;
      for ( let c2 = 0; c2 < m; ++c2 )
      {
         let v = N[a*M + c2];
         for ( let c = 0; c < k; ++c )
            v -= N[(m + c)*M + a]*X[c2][c];
         Nr[a*m + c2] = v;
      }
   }
   const Nn = Float64Array.from( Nr );
   MLRAddRidge( Nn, m, 1e-10 );
   const nn = MLRSolveNNLSNormal( Nn, br, m, {} );
   const x = Float64Array.from( nn.x );
   // the free coefficients for these x
   const p = new Float64Array( k );
   for ( let c = 0; c < k; ++c )
   {
      let s = 0;
      for ( let a = 0; a < m; ++a )
         s += X[a][c]*x[a];
      p[c] = xf[c] - s;
   }
   // weighted RSS from the quadratic form
   const theta = new Float64Array( M );
   theta.set( x, 0 );
   theta.set( p, m );
   let quad = 0;
   let lin = 0;
   for ( let a = 0; a < M; ++a )
   {
      lin += theta[a]*b[a];
      let s = 0;
      for ( let c = 0; c < M; ++c )
         s += N[a*M + c]*theta[c];
      quad += theta[a]*s;
   }
   const rss = Math.max( 0, nrm.yWy - 2*lin + quad );
   const s2 = rss/Math.max( 1, nUsed - m - k );
   // sigma of the active coefficients
   const sigma = new Float64Array( m ).fill( Infinity );
   const active = [];
   for ( let a = 0; a < m; ++a )
      if ( x[a] > 0 )
         active.push( a );
   if ( active.length > 0 )
   {
      const na = active.length;
      const A = new Float64Array( na*na );
      for ( let i = 0; i < na; ++i )
         for ( let j = 0; j < na; ++j )
            A[i*na + j] = Nr[active[i]*m + active[j]];
      MLRAddRidge( A, na, 1e-12 );
      const L = MLRCholesky( A, na );
      if ( L !== null )
      {
         const inv = MLRCholeskyInverse( L, na );
         for ( let i = 0; i < na; ++i )
            sigma[active[i]] = Math.sqrt( Math.max( 0, inv[i*na + i] )*s2 );
      }
   }
   return { x, p, rss, sigma, s2, n: nUsed };
}

// ----------------------------------------------------------------------------
// The fit
// ----------------------------------------------------------------------------

/*
 * Fraction of the circle (cx, cy, R) inside the frame, in degrees of arc.
 */
function MLRGhostArcInFrame( cx, cy, R, width, height )
{
   let inside = 0;
   for ( let k = 0; k < 360; ++k )
   {
      const t = (k + 0.5)*Math.PI/180;
      const x = cx + R*Math.cos( t );
      const y = cy + R*Math.sin( t );
      if ( x >= -0.5 && y >= -0.5 && x <= width - 0.5 && y <= height - 0.5 )
         ++inside;
   }
   return inside;
}

/*
 * The geometry of one measured edge in channel c: { cx, cy, R, edgeWidth }.
 */
function MLRGhostEdgeChannel( e, c )
{
   const pc = e.perChannel[c];
   let w = e.edgeWidth[c];
   if ( !(w > 0) )
   {
      w = 0;
      for ( const v of e.edgeWidth )
         if ( v > w )
            w = v;
   }
   const R = (pc !== undefined && pc.counted && pc.R0 > 0) ? pc.R0 : e.R0;
   return { cx: e.cx, cy: e.cy, R, edgeWidth: (w > 0) ? w : 1 };
}

/*
 * The centre-ghost fit of design 7.13 for one source as M9 built it (see
 * the file header): options.ghostMode "m9" (MLRFitGhost()).
 *
 * channels: full-resolution channels; width, height.
 * source: { id, x, y, rCore, ghost (MLRMeasureGhostDiscs() result with
 *          edges), lattices (accepted MLRLattice), coreReplaced, saturated,
 *          spikes, flux: { value, complete } }.
 * options: skyModels (per channel, required), obstruction (the profile's
 *          epsilon), vanes (the train's), levels, exclusion (Uint8Array of
 *          the full frame, 1 = not fitted; optional), lengthScale (1),
 *          ghostZ, ghostAcceptSigma, ghostMaxEdgeWidth, haloKnotLn,
 *          haloModelError, ghostFlatness, ghostMaxEdges, fitGhostGradient
 *          (true), maxCells, reflectionFluxLimit, forced ([ edge radii ]
 *          accepted whatever the tests say), select ([ edge radii ] or
 *          "auto").
 * Returns { ghosts: [ MLRGhost ], halo: MLRHalo | null, factor, crop,
 *           region: { rIn, rOut }, candidates (count), notes: [ text ] }.
 */
function MLRFitGhostM9( channels, width, height, source, options )
{
   const nc = channels.length;
   const notes = [];
   const empty = { ghosts: [], halo: null, factor: 0, crop: null, region: null, candidates: 0, notes };
   const skyModels = MLROption( options, "skyModels", null );
   if ( source.ghost === null || source.ghost === undefined || skyModels === null )
      return empty;
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const maxEdgeWidth = MLROption( options, "ghostMaxEdgeWidth", MLR_GF_MAX_EDGE_WIDTH );
   const acceptSigma = MLROption( options, "ghostAcceptSigma", MLR_GF_ACCEPT_SIGMA );
   const knotLn = MLROption( options, "haloKnotLn", MLR_GF_KNOT_LN );
   const modelError = MLROption( options, "haloModelError", MLR_GF_MODEL_ERROR );
   const flatness = MLROption( options, "ghostFlatness", MLR_GF_FLATNESS );
   const maxEdges = MLROption( options, "ghostMaxEdges", MLR_GF_MAX_EDGES );
   const fitGradient = MLROption( options, "fitGhostGradient", true );
   const maxCells = MLROption( options, "maxCells", MLR_GF_MAX_CELLS );
   const fluxLimit = MLROption( options, "reflectionFluxLimit", MLR_GF_FLUX_LIMIT );
   const forced = MLROption( options, "forced", [] );
   const lattices = (source.lattices || []).filter( L => L.accepted || L.forced );
   const allEdges = source.ghost.edges || [];

   // candidate edges (isGhost, strongest first, at most six) and test 1
   const edges = allEdges.filter( e => e.isGhost ).sort( ( a, b ) => (b.z - a.z) || (a.R0 - b.R0) )
                         .slice( 0, MLR_GF_CANDIDATES );
   if ( edges.length === 0 )
      return Object.assign( empty, { notes: [ "no ghost-strength edge measured" ] } );
   const items = edges.map( ( e, k ) =>
   {
      let w = 0;
      for ( const v of e.edgeWidth )
         if ( v > w )
            w = v;
      const arc = MLRGhostArcInFrame( e.cx, e.cy, e.R0, width, height );
      return { edge: e, index: k, maxWidth: w, arc,
               test1: e.isGhost && w <= maxEdgeWidth*e.R0 && arc >= MLR_GF_MIN_ARC_DEG,
               inModel: true };
   } );

   // the pupil: epsilon from the hole edge, else the accepted lattice's,
   // else the profile; the vanes from the lattice (mask mode when it used
   // it), else the train's
   let lattice0 = (lattices.length > 0) ? lattices[0] : null;
   const profileEpsilon = MLROption( options, "obstruction", 0 );
   const trainVanes = MLROption( options, "vanes", null );
   let vanes = null;
   if ( lattice0 !== null && lattice0.vanes !== null && lattice0.vanes !== undefined )
      vanes = MLRCopyVanes( lattice0.vanes );
   else if ( trainVanes !== null && trainVanes.anglesDeg !== undefined && trainVanes.anglesDeg.length > 0 )
      vanes = MLRCopyVanes( { anglesDeg: trainVanes.anglesDeg, width: trainVanes.width || 0.025, depth: 1, flank: 0,
                              mode: "mask" } );
   for ( const it of items )
   {
      const e = it.edge;
      if ( e.hole !== null && e.hole !== undefined && e.hole.found && e.hole.R > 0 )
      {
         it.epsilon = e.hole.R/e.R0;
         it.epsilonFrom = "hole";
      }
      else if ( lattice0 !== null && lattice0.epsilon > 0 )
      {
         it.epsilon = lattice0.epsilon;
         it.epsilonFrom = "lattice";
      }
      else
      {
         it.epsilon = (profileEpsilon > 0) ? profileEpsilon : 0;
         it.epsilonFrom = (profileEpsilon > 0) ? "profile" : "none";
      }
      it.gradient = 0;
      it.vanes = (it.epsilon > 0) ? vanes : null;
   }

   // region about the source
   const sx = source.x;
   const sy = source.y;
   let rMinE = Infinity;
   let rMaxE = 0;
   for ( const it of items )
   {
      const off = Math.hypot( it.edge.cx - sx, it.edge.cy - sy );
      rMinE = Math.min( rMinE, it.edge.R0 );
      rMaxE = Math.max( rMaxE, it.edge.R0 + off );
   }
   const patch = (source.spikes && source.spikes.patchRadius > 0) ? source.spikes.patchRadius : 0;
   const rIn = Math.max( 1.5*(source.rCore || 0), 0.3*rMinE, 1.2*patch, 4/lengthScale );
   const rOut = 1.7*rMaxE;
   const searchFactor = (source.ghost.search !== undefined && source.ghost.search.factor > 0) ? source.ghost.search.factor : 1;
   let f = Math.max( 1, searchFactor );
   while ( Math.PI*(rOut*rOut - rIn*rIn)/(f*f) > maxCells )
      ++f;
   const reach = rOut + 2*f;
   const x0 = Math.max( 0, Math.floor( (sx - reach)/f )*f );
   const y0 = Math.max( 0, Math.floor( (sy - reach)/f )*f );
   const x1 = Math.min( width, Math.ceil( (sx + reach + 1)/f )*f );
   const y1 = Math.min( height, Math.ceil( (sy + reach + 1)/f )*f );
   if ( !(x1 > x0 + 4*f) || !(y1 > y0 + 4*f) )
      return Object.assign( empty, { notes: [ "the ghost region is outside the frame" ] } );
   const cw = x1 - x0;
   const ch = y1 - y0;
   const crop = { x0, y0, width: cw, height: ch };
   const sub = [];
   for ( let c = 0; c < nc; ++c )
   {
      const a = new Float32Array( cw*ch );
      for ( let j = 0; j < ch; ++j )
      {
         const o = (y0 + j)*width + x0;
         if ( channels[c].subarray )
            a.set( channels[c].subarray( o, o + cw ), j*cw );
         else
            for ( let i = 0; i < cw; ++i )
               a[j*cw + i] = channels[c][o + i];
      }
      sub.push( a );
   }
   const maps = MLRBuildMaps( sub, cw, ch, f );
   const mw = maps.width;
   const mh = maps.height;
   const n = mw*mh;
   const tile = MLRNewTile( x0/f, y0/f, mw, mh, f );
   const cxs = new Float64Array( n );
   const cys = new Float64Array( n );
   for ( let j = 0, q = 0; j < mh; ++j )
      for ( let i = 0; i < mw; ++i, ++q )
      {
         cxs[q] = x0 + MLRBlockCentre( i, f, cw );
         cys[q] = y0 + MLRBlockCentre( j, f, ch );
      }

   // the cells of the region and the masks: suppressed blocks (stars),
   // the exclusion mask, partial blocks
   const exclusion = MLROption( options, "exclusion", null );
   const inRegion = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
   {
      const r = Math.hypot( cxs[q] - sx, cys[q] - sy );
      if ( r < rIn || r > rOut )
         continue;
      const i = q % mw;
      const j = (q - i)/mw;
      if ( (i + 1)*f > cw || (j + 1)*f > ch )
         continue;
      if ( exclusion !== null && exclusion[Math.round( cys[q] )*width + Math.round( cxs[q] )] )
         continue;
      inRegion[q] = 1;
   }
   // bands about measured edges that are not candidates (the 259 and 470 px
   // rings of Sirius), +/- 2 edge widths
   function MaskBand( e, mask )
   {
      let w = 0;
      for ( const v of e.edgeWidth )
         if ( v > w )
            w = v;
      const hw = Math.max( MLR_GF_BAND_WIDTHS*w, f );
      for ( let q = 0; q < n; ++q )
         if ( mask[q] && Math.abs( Math.hypot( cxs[q] - e.cx, cys[q] - e.cy ) - e.R0 ) <= hw )
            mask[q] = 0;
   }
   for ( const e of allEdges )
      if ( !edges.includes( e ) )
         MaskBand( e, inRegion );

   // per channel: data, sky, the lattice model, base weights
   const data = [];
   const baseW = [];
   const powers = [];
   for ( let c = 0; c < nc; ++c )
   {
      const y = new Float64Array( n );
      const sm = skyModels[c];
      const supMask = (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[c] : null;
      for ( let q = 0; q < n; ++q )
         y[q] = maps.mean[c][q] - MLRSkyModelValue( sm, cxs[q], cys[q] );
      // the accepted lattice light on this grid
      for ( const L of lattices )
         for ( const pc of L.perChannel )
            if ( pc.channel === c && MLRLatticeChannelUsed( L, pc ) )
            {
               const geometry = MLRLatticeGeometry( L );
               const star = MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
               const classes = MLROrderClasses( geometry.maxOrder );
               const model = new Float32Array( n );
               for ( let k = 0; k < classes.length && k < pc.amplitudes.length; ++k )
               {
                  const a = pc.amplitudes[k];
                  if ( !(a > 0) )
                     continue;
                  for ( const [ mm, nn ] of classes[k].orders )
                     MLRRenderOrder( tile, star, geometry, mm, nn, { out: model, weight: a, edgeWidth: geometry.edgeWidth } );
               }
               for ( let q = 0; q < n; ++q )
                  y[q] -= model[q];
            }
      const sig = (maps.sigma !== null && maps.sigma !== undefined) ? maps.sigma[c] : null;
      const sigmas = [];
      for ( let q = 0; q < n; ++q )
         if ( inRegion[q] && sig !== null && sig[q] > 0 )
            sigmas.push( sig[q]/f );
      const sigmaFloor = (sigmas.length > 0) ? MLRMedian( sigmas ) : 0;
      // H^: the running non-increasing envelope of the ring medians
      const ringW = Math.max( f, 0.02*rOut );
      const ringCount = Math.ceil( rOut/ringW ) + 1;
      const ringVals = [];
      for ( let k = 0; k < ringCount; ++k )
         ringVals.push( [] );
      for ( let q = 0; q < n; ++q )
         if ( inRegion[q] )
            ringVals[Math.floor( Math.hypot( cxs[q] - sx, cys[q] - sy )/ringW )].push( y[q] );
      const ringMed = new Float64Array( ringCount );
      let running = -Infinity;
      for ( let k = ringCount - 1; k >= 0; --k )
      {
         const v = (ringVals[k].length > 0) ? MLRMedian( ringVals[k] ) : NaN;
         if ( v === v )
            running = Math.max( running, v );
         ringMed[k] = (running > -Infinity) ? Math.max( running, 0 ) : 0;
      }
      // the power-law weight of the spline basis (see below): the
      // shallowest log-log slope of the halo over the region, from a
      // quadratic in ln r fitted to the ring envelope (its slope is linear,
      // so the shallowest is at an end); a weight no steeper than that
      // leaves a ratio that a non-increasing spline can follow
      {
         const us = [];
         const vs = [];
         for ( let k = 0; k < ringCount; ++k )
         {
            const r = (k + 0.5)*ringW;
            if ( r < rIn || r > rOut || !(ringMed[k] > 0) || ringVals[k].length < 4 )
               continue;
            us.push( Math.log( r ) );
            vs.push( Math.log( ringMed[k] ) );
         }
         let b = 0;
         if ( us.length >= 5 )
         {
            const um = us.reduce( ( a, v ) => a + v, 0 )/us.length;
            const cols = [ us.map( () => 1 ), us.map( u => u - um ), us.map( u => (u - um)*(u - um) ) ];
            let sol = null;
            try
            {
               sol = MLRSolveWeightedLeastSquares( cols, vs, null, { ridge: 1e-12 } );
            }
            catch ( x )
            {
               MLRRethrowCancel( x );
               sol = null;
            }
            if ( sol !== null && sol.x !== undefined )
            {
               const slope = u => sol.x[1] + 2*sol.x[2]*(u - um);
               b = Math.max( 0, -Math.max( slope( Math.log( rIn ) ), slope( Math.log( rOut ) ) ) );
            }
         }
         powers.push( Math.min( 6, b ) );
      }
      const w = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         if ( !inRegion[q] || (supMask !== null && supMask[q]) )
            continue;
         const s = (sig !== null && sig[q] > 0) ? Math.max( sig[q]/f, 0.5*sigmaFloor ) : sigmaFloor;
         const Hh = ringMed[Math.floor( Math.hypot( cxs[q] - sx, cys[q] - sy )/ringW )];
         const v = s*s + (modelError*Hh)*(modelError*Hh);
         w[q] = (v > 0) ? 1/v : 0;
      }
      data.push( y );
      baseW.push( w );
   }
   // streak sectors (MLRStreakMask() on the channel sum about the source)
   {
      const sum = new Float32Array( n );
      for ( let c = 0; c < nc; ++c )
         for ( let q = 0; q < n; ++q )
            sum[q] += data[c][q];
      const ci = (sx - x0 - (f - 1)/2)/f;
      const cj = (sy - y0 - (f - 1)/2)/f;
      try
      {
         const profiles = MLRSectorProfiles( sum, mw, mh, ci, cj, { rMax: rOut/f + 2 } );
         const sm = MLRStreakMask( profiles, { rInner: rIn/f, rOuter: rOut/f } );
         if ( sm.evaluated )
         {
            const S = sm.masked.length;
            let masked = 0;
            for ( let s = 0; s < S; ++s )
               masked += sm.masked[s] ? 1 : 0;
            if ( masked > 0 && masked <= S/4 )
               for ( let q = 0; q < n; ++q )
                  if ( inRegion[q] && sm.masked[MLRSectorIndex( (cxs[q] - sx)/f, (cys[q] - sy)/f, S )] )
                     for ( let c = 0; c < nc; ++c )
                        baseW[c][q] = 0;
            notes.push( "streak sectors masked: " + masked );
         }
      }
      catch ( x )
      {
         MLRRethrowCancel( x );
         notes.push( "streak test not evaluated" );
      }
   }

   // the cells used (indices) and the column arrays on them
   const selAll = [];
   for ( let q = 0; q < n; ++q )
      if ( inRegion[q] )
         selAll.push( q );
   const sel = Int32Array.from( selAll );
   const ns = sel.length;
   if ( ns < 200 )
      return Object.assign( empty, { notes: notes.concat( [ "too few cells in the ghost region" ] ), crop, factor: f } );

   // halo columns
   const u0 = Math.log( rIn );
   const u1 = Math.log( rOut );
   let wMax = 0;
   for ( const it of items )
      wMax = Math.max( wMax, it.maxWidth );
   const spacing = Math.max( knotLn, 4*wMax/Math.max( rMinE, 1 ) );
   const nInt = Math.max( 2, Math.floor( (u1 - u0)/spacing + 1e-9 ) );
   const du = (u1 - u0)/nInt;
   // The basis is the cumulative splines times the power law (r/rIn)^-b of
   // the channel's mean log-log slope b (choice made in M9): every
   // non-negative combination is still non-increasing (a non-increasing,
   // positive function times a decreasing power law), and the spline now
   // only carries the slow departure from a power law. Without the weight a
   // spline with knots a factor 1.65 apart cannot follow a halo that falls
   // by two orders of magnitude over the region (window: r^-2.6 from 14 to
   // 108 px), and the ghost took the misfit (+20 % amplitude, the gradient's
   // sign reversed).
   const nHalo = nInt + 2;
   const haloColsC = [];
   const tmp = new Float64Array( nInt + 3 );
   for ( let c = 0; c < nc; ++c )
   {
      const cols = [];
      for ( let j = 0; j < nHalo; ++j )
         cols.push( new Float64Array( ns ) );
      for ( let t = 0; t < ns; ++t )
      {
         const q = sel[t];
         const r = Math.min( Math.max( Math.hypot( cxs[q] - sx, cys[q] - sy ), rIn ), rOut );
         MLRGhostHaloColumns( Math.log( r ), u0, du, nInt, tmp );
         const pw = Math.pow( r/rIn, -powers[c] );
         for ( let j = 0; j < nHalo; ++j )
            cols[j][t] = tmp[j]*pw;
      }
      haloColsC.push( cols );
   }
   const polyScale = rOut;
   const polyCols = [];
   for ( let k = 0; k < 6; ++k )
      polyCols.push( new Float64Array( ns ) );
   for ( let t = 0; t < ns; ++t )
   {
      const q = sel[t];
      const xs = (cxs[q] - sx)/polyScale;
      const ys = (cys[q] - sy)/polyScale;
      polyCols[0][t] = 1;
      polyCols[1][t] = xs;
      polyCols[2][t] = ys;
      polyCols[3][t] = xs*xs;
      polyCols[4][t] = xs*ys;
      polyCols[5][t] = ys*ys;
   }

   // the ghost columns of an item in channel c (geometry overrides)
   function GhostColumn( it, c, over )
   {
      const g = MLRGhostEdgeChannel( it.edge, c );
      const o = over || {};
      const ghost = {
         cx: g.cx, cy: g.cy,
         R: (o.R !== undefined) ? o.R : g.R,
         edgeWidth: (o.edgeWidth !== undefined) ? o.edgeWidth : g.edgeWidth,
         epsilon: (o.epsilon !== undefined) ? o.epsilon : it.epsilon,
         vanes: (o.vanes !== undefined) ? o.vanes : it.vanes,
         gradient: (o.gradient !== undefined) ? o.gradient : it.gradient
      };
      const img = MLRRenderGhostDisc( tile, ghost, {} );
      const col = new Float64Array( ns );
      for ( let t = 0; t < ns; ++t )
         col[t] = img[sel[t]];
      return col;
   }
   function RingColumn( it, c )
   {
      const g = MLRGhostEdgeChannel( it.edge, c );
      const w = Math.max( g.edgeWidth, f );
      return GhostColumn( it, c, { R: g.R + w, epsilon: (g.R - w)/(g.R + w), vanes: null, gradient: 0,
                                   edgeWidth: Math.min( g.edgeWidth, w ) } );
   }

   // the robust solve of one channel for a list of ghost columns; the
   // weights are reweighted from the base weights (5 biweight passes) unless
   // fixed weights are given
   function SolveChannel( c, ghostCols, fixedW )
   {
      MLRHeartbeat();
      const cols = haloColsC[c].concat( ghostCols );
      let w = (fixedW !== null && fixedW !== undefined) ? fixedW : Float64Array.from( baseW[c] );
      let sol = null;
      let nrm = null;
      const passes = (fixedW !== null && fixedW !== undefined) ? 0 : MLR_GF_IRLS_PASSES;
      for ( let pass = 0; pass <= passes; ++pass )
      {
         nrm = MLRGhostNormal( cols, polyCols, data[c], w, sel );
         sol = MLRGhostSolveNormal( nrm );
         if ( pass === passes )
            break;
         const res = new Float64Array( ns );
         const scaled = [];
         for ( let t = 0; t < ns; ++t )
         {
            const q = sel[t];
            let model = 0;
            for ( let a = 0; a < cols.length; ++a )
               model += cols[a][t]*sol.x[a];
            for ( let k = 0; k < 6; ++k )
               model += polyCols[k][t]*sol.p[k];
            res[t] = (data[c][q] - model)*Math.sqrt( baseW[c][q] );
            if ( baseW[c][q] > 0 )
               scaled.push( Math.abs( res[t] ) );
         }
         const scale = Math.max( MLR_MAD_TO_SIGMA*MLRMedian( scaled ), 1e-30 );
         const nw = new Float64Array( n );
         for ( let t = 0; t < ns; ++t )
         {
            const q = sel[t];
            const u = res[t]/(MLR_BIWEIGHT_C*scale);
            const b = 1 - u*u;
            nw[q] = (b > 0) ? baseW[c][q]*b*b : 0;
         }
         w = nw;
      }
      return { sol, w, cols, nrm };
   }

   // every candidate in the model, each channel, robustly; then the
   // gradient and epsilon searches (channels summed) and the tests, all with
   // the final weights held (normal equations reused, one column changed)
   function FitAll( list )
   {
      const per = [];
      for ( let c = 0; c < nc; ++c )
         per.push( SolveChannel( c, list.map( it => GhostColumn( it, c ) ), null ) );
      return per;
   }
   let model = items.filter( it => it.test1 );
   if ( model.length === 0 )
      return Object.assign( empty, { notes: notes.concat( [ "no edge passes test 1" ] ), crop, factor: f,
                                     candidates: items.length } );
   let fits = FitAll( model );
   // the summed RSS with the column of item k replaced (column( c ) gives
   // it per channel), or dropped (column null), on the fits' normals
   function RSSVariant( fitsNow, k, column )
   {
      let rss = 0;
      for ( let c = 0; c < nc; ++c )
      {
         const fc = fitsNow[c];
         const j = nHalo + k;
         const nrm = (column === null) ? MLRGhostDropColumns( fc.nrm, [ j ] ) :
                     MLRGhostReplaceColumn( fc.nrm, j, column( c ), fc.cols.concat( polyCols ), data[c], fc.w, sel );
         rss += MLRGhostSolveNormal( nrm ).rss;
      }
      return rss;
   }
   function SumRSS( fitsNow )
   {
      let rss = 0;
      for ( let c = 0; c < nc; ++c )
         rss += fitsNow[c].sol.rss;
      return rss;
   }
   function SumS2( fitsNow )
   {
      let s2 = 0;
      for ( let c = 0; c < nc; ++c )
         s2 += fitsNow[c].sol.s2;
      return Math.max( s2, 1e-300 );
   }
   // gradient and epsilon, per edge, by golden section on the summed RSS
   for ( let k = 0; k < model.length; ++k )
   {
      const it = model[k];
      const rss0 = SumRSS( fits );
      const s2Sum = SumS2( fits );
      if ( fitGradient )
      {
         const res = MLRGoldenSectionMinimize( g => RSSVariant( fits, k, c => GhostColumn( it, c, { gradient: g } ) ),
                                               -MLR_GF_GRADIENT_MAX, MLR_GF_GRADIENT_MAX, { tolerance: 0.05 } );
         const gain = (rss0 - res.fx)/s2Sum;
         it.gradientGain = gain;
         if ( gain >= MLR_GF_F )
            it.gradient = res.x;
      }
      if ( it.epsilonFrom === "lattice" || it.epsilonFrom === "profile" )
      {
         const e0 = it.epsilon;
         const base = SumRSS( fits );
         const res = MLRGoldenSectionMinimize( e => RSSVariant( fits, k, c => GhostColumn( it, c, { epsilon: e } ) ),
                                               Math.max( 0, e0 - MLR_GF_EPSILON_BOUND ), Math.min( 0.95, e0 + MLR_GF_EPSILON_BOUND ),
                                               { tolerance: 0.01 } );
         if ( (base - res.fx)/s2Sum >= MLR_GF_F )
         {
            it.epsilon = res.x;
            it.epsilonFrom += "+fit";
         }
      }
   }
   if ( model.some( it => it.gradient !== 0 || it.epsilonFrom.indexOf( "+fit" ) >= 0 ) )
      fits = FitAll( model );

   // tests 2 and 3 per item
   function Tests( list, fitsNow )
   {
      const rssFull = SumRSS( fitsNow );
      const s2 = SumS2( fitsNow );
      for ( let k = 0; k < list.length; ++k )
      {
         const it = list[k];
         it.fNone = (RSSVariant( fitsNow, k, null ) - rssFull)/s2;
         it.fRing = (RSSVariant( fitsNow, k, c => RingColumn( it, c ) ) - rssFull)/s2;
         it.shape = "disc";
         let shapeOk = true;
         if ( it.epsilon > 0 )
         {
            const holeMeasured = it.edge.hole !== null && it.edge.hole !== undefined && it.edge.hole.found;
            it.fFilled = (RSSVariant( fitsNow, k, c => GhostColumn( it, c, { epsilon: 0, vanes: null } ) ) - rssFull)/s2;
            it.shape = "annulus";
            it.holeMeasured = holeMeasured;
            shapeOk = holeMeasured || it.fFilled >= MLR_GF_F;
         }
         it.test2 = it.fNone >= MLR_GF_F && it.fRing >= MLR_GF_F && shapeOk;
         it.amplitudes = new Float64Array( nc );
         it.sigmas = new Float64Array( nc );
         it.channelAccepted = new Array( nc ).fill( false );
         for ( let c = 0; c < nc; ++c )
         {
            const a = fitsNow[c].sol.x[nHalo + k];
            const s = fitsNow[c].sol.sigma[nHalo + k];
            it.amplitudes[c] = a;
            it.sigmas[c] = s;
            it.channelAccepted[c] = a > 0 && s > 0 && s < Infinity && a >= acceptSigma*s;
         }
         it.test3 = it.channelAccepted.some( v => v );
      }
   }
   Tests( model, fits );

   // the halo of the joint fit, per channel
   const halo = {
      sourceId: source.id, x: sx, y: sy, u0, du, n: nInt, rMin: rIn, rMax: rOut, polyScale, power: powers,
      coefficients: fits.map( p => Float64Array.from( p.sol.x.subarray( 0, nHalo ) ) ),
      poly: fits.map( p => Float64Array.from( p.sol.p ) ),
      knots: (() => { const k = []; for ( let i = 0; i <= nInt; ++i ) k.push( Math.exp( u0 + i*du ) ); return k; })()
   };

   // test 4: flatness at full resolution, per accepted channel
   function Flatness( it, list, fitsNow )
   {
      const k = list.indexOf( it );
      const g0 = MLRGhostEdgeChannel( it.edge, 0 );
      const band = Math.max( MLR_GHOST_BAND/lengthScale, MLR_GHOST_BAND_PER_WIDTH*it.maxWidth );
      const half = g0.R + Math.hypot( g0.cx - sx, g0.cy - sy )*0 + 2*band + 8;
      const fx0 = Math.max( 0, Math.floor( g0.cx - half ) );
      const fy0 = Math.max( 0, Math.floor( g0.cy - half ) );
      const fx1 = Math.min( width, Math.ceil( g0.cx + half + 1 ) );
      const fy1 = Math.min( height, Math.ceil( g0.cy + half + 1 ) );
      const fw = fx1 - fx0;
      const fh = fy1 - fy0;
      const ftile = MLRNewTile( fx0, fy0, fw, fh, 1 );
      const out = [];
      for ( let c = 0; c < nc; ++c )
      {
         if ( !it.channelAccepted[c] )
         {
            out.push( null );
            continue;
         }
         const g = MLRGhostEdgeChannel( it.edge, c );
         const img = new Float32Array( fw*fh );
         for ( let j = 0; j < fh; ++j )
         {
            const o = (fy0 + j)*width + fx0;
            for ( let i = 0; i < fw; ++i )
               img[j*fw + i] = channels[c][o + i];
         }
         const opt = { band, lengthScale, polarity: 1, trendCentre: { x: sx - fx0, y: sy - fy0 },
                       excludeCore: { x: sx - fx0, y: sy - fy0, r: (source.rCore || 0) + MLR_GHOST_CORE_MARGIN/lengthScale },
                       maxValue: (MLROption( options, "levels", null ) !== null) ? options.levels[c] : Infinity };
         const circle = { cx: g.cx - fx0, cy: g.cy - fy0, R: g.R, edgeWidth: g.edgeWidth };
         const before = MLRGhostEdgeStep( img, fw, fh, circle, opt );
         // subtract every model ghost of this channel
         const ghostImg = new Float32Array( fw*fh );
         for ( let kk = 0; kk < list.length; ++kk )
         {
            const o = list[kk];
            const a = fitsNow[c].sol.x[nHalo + kk];
            if ( !(a > 0) )
               continue;
            const go = MLRGhostEdgeChannel( o.edge, c );
            MLRRenderGhostDisc( ftile, { cx: go.cx, cy: go.cy, R: go.R, edgeWidth: go.edgeWidth, epsilon: o.epsilon,
                                         vanes: o.vanes, gradient: o.gradient }, { out: ghostImg, weight: a } );
         }
         for ( let q = 0; q < img.length; ++q )
            img[q] -= ghostImg[q];
         const after = MLRGhostEdgeStep( img, fw, fh, circle, opt );
         const ok = (Math.abs( after.step ) <= flatness*Math.abs( before.step )) ||
                    (after.stepSigma > 0 && Math.abs( after.step ) <= MLR_GF_FLATNESS_SIGMA*after.stepSigma);
         out.push( { before: before.step, beforeSigma: before.stepSigma, after: after.step, afterSigma: after.stepSigma,
                     ratio: after.step/before.step, passed: ok } );
      }
      return out;
   }

   // test 5 (i): H alone beyond 1.1 R_max reproduces the joint H there,
   // ring by ring, within 3 % of H plus 2 ring sigmas (the ratio reported
   // passes at <= 1); (ii) rings of the corrected crop below H
   function HaloTests( list, fitsNow )
   {
      const res = { tolerance: [], holes: [] };
      let rLimit = 0;
      for ( const it of list )
         rLimit = Math.max( rLimit, it.edge.R0 + Math.hypot( it.edge.cx - sx, it.edge.cy - sy ) );
      const rFrom = 1.1*rLimit;
      const ringW = Math.max( f, 0.03*rOut );
      for ( let c = 0; c < nc; ++c )
      {
         const hc = haloColsC[c];
         const joint = fitsNow[c].sol;
         const outer = [];
         for ( let t = 0; t < ns; ++t )
            if ( Math.hypot( cxs[sel[t]] - sx, cys[sel[t]] - sy ) >= rFrom && fitsNow[c].w[sel[t]] > 0 )
               outer.push( t );
         let worst = 0;
         if ( outer.length > 50 )
         {
            const selO = Int32Array.from( outer.map( t => sel[t] ) );
            const colsO = hc.map( col => Float64Array.from( outer.map( t => col[t] ) ) );
            const polyO = polyCols.map( col => Float64Array.from( outer.map( t => col[t] ) ) );
            const alone = MLRGhostSolve( colsO, polyO, data[c], fitsNow[c].w, selO );
            const rings = new Map();
            for ( let u = 0; u < outer.length; ++u )
            {
               const t = outer[u];
               const q = sel[t];
               let hj = 0;
               let ha = 0;
               for ( let j = 0; j < nHalo; ++j )
               {
                  hj += joint.x[j]*hc[j][t];
                  ha += alone.x[j]*colsO[j][u];
               }
               let pj = 0;
               let pa = 0;
               for ( let k = 0; k < 6; ++k )
               {
                  pj += joint.p[k]*polyCols[k][t];
                  pa += alone.p[k]*polyO[k][u];
               }
               const key = Math.floor( Math.hypot( cxs[q] - sx, cys[q] - sy )/ringW );
               if ( !rings.has( key ) )
                  rings.set( key, { n: 0, mj: 0, ma: 0, h: 0, s: [] } );
               const g = rings.get( key );
               ++g.n;
               g.mj += hj + pj;
               g.ma += ha + pa;
               g.h += ha;
               g.s.push( 1/Math.sqrt( baseW[c][q] ) );
            }
            for ( const [ , g ] of rings )
            {
               if ( g.n < 8 )
                  continue;
               const sig = MLRMedian( g.s )/Math.sqrt( g.n );
               const d = Math.abs( g.mj - g.ma )/g.n;
               worst = Math.max( worst, d/(MLR_GF_HALO_TOLERANCE*Math.abs( g.h/g.n ) + 2*sig) );
            }
         }
         res.tolerance.push( worst );
         // (ii) ring medians of the corrected crop against H inside the
         // footprint
         const rings = new Map();
         const sol = joint;
         for ( let t = 0; t < ns; ++t )
         {
            const q = sel[t];
            let inFoot = false;
            let ghost = 0;
            for ( let k = 0; k < list.length; ++k )
            {
               const v = nHalo + k;
               const colv = fitsNow[c].cols[v][t];
               if ( colv > 0 )
                  inFoot = true;
               ghost += colv*sol.x[v];
            }
            if ( !inFoot || !(fitsNow[c].w[q] > 0) )
               continue;
            let H = 0;
            for ( let j = 0; j < nHalo; ++j )
               H += hc[j][t]*sol.x[j];
            let p = 0;
            for ( let k = 0; k < 6; ++k )
               p += polyCols[k][t]*sol.p[k];
            const r = Math.hypot( cxs[q] - sx, cys[q] - sy );
            const key = Math.floor( r/Math.max( f, 0.02*rOut ) );
            if ( !rings.has( key ) )
               rings.set( key, [] );
            rings.get( key ).push( { d: data[c][q] - ghost - p - H, s: 1/Math.sqrt( baseW[c][q] ) } );
         }
         let below = 0;
         let count = 0;
         for ( const [ , list2 ] of rings )
         {
            if ( list2.length < 8 )
               continue;
            // a hole is a ring median more than 2 sigma below H, sigma the
            // noise of the fitted cells (block means; the base weights'
            // sigma, which includes the halo model error)
            const med = MLRMedian( list2.map( v => v.d ) );
            const sig = MLRMedian( list2.map( v => v.s ) );
            ++count;
            if ( med < -MLR_GF_HOLE_SIGMA*sig )
               ++below;
         }
         res.holes.push( { below, rings: count, fraction: (count > 0) ? below/count : 0 } );
      }
      return res;
   }

   function Evaluate( list, fitsNow )
   {
      MLRHeartbeat();
      const halos = HaloTests( list, fitsNow );
      for ( let k = 0; k < list.length; ++k )
      {
         const it = list[k];
         it.flat = Flatness( it, list, fitsNow );
         // test 4 in every accepted channel
         it.test4 = it.flat.every( ( v, c ) => v === null || !it.channelAccepted[c] || v.passed );
         it.halo = { tolerance: halos.tolerance, holes: halos.holes };
         it.test5 = halos.tolerance.every( ( v, c ) => !it.channelAccepted[c] || v <= 1 ) &&
                    halos.holes.every( ( v, c ) => !it.channelAccepted[c] || v.fraction <= MLR_GF_HOLE_RINGS );
         // test 6: the ghost's flux in the reference channel
         let fluxG = 0;
         const ref = (lattice0 !== null && source.referenceChannel >= 0) ? source.referenceChannel : 0;
         const col = fitsNow[Math.min( ref, nc - 1 )].cols[nHalo + k];
         for ( let t = 0; t < ns; ++t )
            fluxG += col[t];
         fluxG *= f*f*Math.max( 0, it.amplitudes[Math.min( ref, nc - 1 )] );
         it.flux = fluxG;
         const complete = source.flux !== undefined && source.flux !== null && source.flux.complete;
         it.test6 = !complete || !(fluxG > fluxLimit*2*source.flux.value);
         it.passes = it.test1 && it.test2 && it.test3 && it.test4 && it.test5 && it.test6;
      }
   }
   Evaluate( model, fits );

   // a dropped edge that was in the model is refitted out, its band masked
   // (design 7.13 test 7): first the edges that are not ghost discs (tests 2
   // to 4 failed: a ring, a knee, no amplitude, not flat), then the ones the
   // selection leaves out
   const isForced = it => forced.some( R => Math.abs( R - it.edge.R0 ) <= Math.max( 2, 0.02*it.edge.R0 ) );
   function Refit( keep, drop )
   {
      for ( const it of drop )
      {
         it.inModel = false;
         MaskBand( it.edge, inRegion );
      }
      for ( let c = 0; c < nc; ++c )
         for ( let t = 0; t < ns; ++t )
            if ( !inRegion[sel[t]] )
               baseW[c][sel[t]] = 0;
      model = keep;
      fits = FitAll( model );
      Tests( model, fits );
      Evaluate( model, fits );
   }
   const notDiscs = model.filter( it => !(it.test2 && it.test3 && it.test4) && !isForced( it ) );
   if ( notDiscs.length > 0 && notDiscs.length < model.length )
      Refit( model.filter( it => !notDiscs.includes( it ) ), notDiscs );

   // test 7: selection
   function Select( list )
   {
      const passing = list.filter( it => it.passes || isForced( it ) );
      const chosen = [];
      const strongest = passing.slice().sort( ( a, b ) => (b.edge.z - a.edge.z) || (a.edge.R0 - b.edge.R0) )[0];
      if ( strongest !== undefined )
         chosen.push( strongest );
      for ( const it of passing )
         if ( !chosen.includes( it ) && lattices.some( L => Math.abs( it.edge.R0/L.discRadius - 1 ) <= MLR_GF_SELECT_DISC ) )
            chosen.push( it );
      for ( const it of passing )
         if ( !chosen.includes( it ) && isForced( it ) )
            chosen.push( it );
      return chosen.slice( 0, maxEdges );
   }
   const select = MLROption( options, "select", "auto" );
   let chosen = (select === "auto") ? Select( model ) :
                model.filter( it => select.some( R => Math.abs( R - it.edge.R0 ) <= Math.max( 2, 0.02*it.edge.R0 ) ) );
   const dropped = model.filter( it => !chosen.includes( it ) );
   if ( dropped.length > 0 && chosen.length > 0 )
   {
      Refit( chosen, dropped );
      chosen = model.filter( it => it.passes || isForced( it ) );
   }
   halo.coefficients = fits.map( p => Float64Array.from( p.sol.x.subarray( 0, nHalo ) ) );
   halo.poly = fits.map( p => Float64Array.from( p.sol.p ) );

   // the MLRGhost objects (design 6.3), one per candidate edge
   const ghosts = [];
   for ( const it of items )
   {
      const e = it.edge;
      const inFinal = model.includes( it );
      const isSelected = chosen.includes( it );
      const perChannel = [];
      for ( let c = 0; c < nc; ++c )
      {
         const g = MLRGhostEdgeChannel( e, c );
         perChannel.push( {
            channel: c, radius: g.R, edgeWidth: g.edgeWidth,
            amplitude: (inFinal && it.amplitudes !== undefined) ? Math.max( 0, it.amplitudes[c] ) : 0,
            sigma: (inFinal && it.sigmas !== undefined) ? it.sigmas[c] : NaN,
            accepted: inFinal && it.channelAccepted !== undefined && it.channelAccepted[c] === true
         } );
      }
      let latticeId = null;
      for ( const L of lattices )
         if ( Math.abs( e.R0/L.discRadius - 1 ) <= MLR_GF_SELECT_DISC )
            latticeId = L.id;
      const tests = {
         edge: it.test1, arcDeg: it.arc, maxEdgeWidth: it.maxWidth,
         disc: it.test2 === true, fNone: it.fNone, fRing: it.fRing, fFilled: it.fFilled, shape: it.shape || "",
         amplitude: it.test3 === true, flat: it.test4 === true, flatness: it.flat || null,
         halo: it.test5 === true, haloDetail: it.halo || null, flux: it.test6 === true, ghostFlux: it.flux,
         gradientGain: it.gradientGain
      };
      const forcedEdge = forced.some( R => Math.abs( R - e.R0 ) <= Math.max( 2, 0.02*e.R0 ) );
      ghosts.push( {
         id: source.id + "G" + (ghosts.length + 1), sourceId: source.id,
         R0: e.R0, centre: { x: e.cx, y: e.cy, sigma: e.sigmaCentre },
         epsilon: it.epsilon, epsilonFrom: it.epsilonFrom, vanes: it.vanes, gradient: it.gradient,
         perChannel, edgeZ: e.z,
         selected: isSelected, accepted: isSelected && (it.passes === true || forcedEdge), forced: forcedEdge,
         enabled: true, latticeId, tests,
         note: isSelected ? "removed" : ((it.passes === true) ? "passes, not selected" : "measured, not removed")
      } );
   }
   return { ghosts, halo, factor: f, crop, region: { rIn, rOut }, candidates: items.length, notes,
            knots: halo.knots };
}

// ----------------------------------------------------------------------------
// Revision 8 (M9b): the 2-D search, the edge-anchored amount, the interior
// rule, several zero orders and the search centres by surface (design 7.13)
// ----------------------------------------------------------------------------

/*
 * Solves the small dense system N x = b (p unknowns, N symmetric) with a
 * relative ridge; null when it is singular.
 */
function MLRGhostSmallSolve( N, b, p )
{
   const A = Float64Array.from( N );
   let trace = 0;
   for ( let a = 0; a < p; ++a )
      trace += A[a*p + a];
   MLRAddRidge( A, p, 1e-10*Math.max( trace/p, 1e-300 ) );
   const L = MLRCholesky( A, p );
   if ( L === null )
      return null;
   return MLRCholeskySolve( L, p, b );
}

/*
 * The cells of a crop grid within band of the circle (cx, cy, R): indices,
 * radii and azimuth sectors (S sectors). grid: { mw, mh, f, x0, y0, cxs,
 * cys }; weights: only cells with weight > 0.
 */
function MLRGhostBandCells( grid, weights, cx, cy, R, band, S )
{
   MLRHeartbeat();
   const f = grid.f;
   const i0 = Math.max( 0, Math.floor( (cx - R - band - grid.x0)/f ) - 1 );
   const i1 = Math.min( grid.mw - 1, Math.ceil( (cx + R + band - grid.x0)/f ) + 1 );
   const j0 = Math.max( 0, Math.floor( (cy - R - band - grid.y0)/f ) - 1 );
   const j1 = Math.min( grid.mh - 1, Math.ceil( (cy + R + band - grid.y0)/f ) + 1 );
   const idx = [];
   const rs = [];
   const ss = [];
   const lo = Math.max( 0, R - band );
   const hi = R + band;
   const lo2 = lo*lo;
   const hi2 = hi*hi;
   for ( let j = j0; j <= j1; ++j )
   {
      const row = j*grid.mw;
      for ( let i = i0; i <= i1; ++i )
      {
         const q = row + i;
         if ( !(weights[q] > 0) )
            continue;
         const dx = grid.cxs[q] - cx;
         const dy = grid.cys[q] - cy;
         const d2 = dx*dx + dy*dy;
         if ( d2 < lo2 || d2 > hi2 )
            continue;
         idx.push( q );
         rs.push( Math.sqrt( d2 ) );
         let a = Math.atan2( dy, dx );
         if ( a < 0 )
            a += 2*Math.PI;
         ss.push( Math.min( S - 1, Math.floor( a*S/(2*Math.PI) ) ) );
      }
   }
   return { idx, rs, ss };
}

/*
 * The band cells of MLRGhostBandCells() from a ring index (cells sorted by
 * their radius about a fixed centre, with their sectors): a binary search.
 */
function MLRGhostRingBand( ring, weights, R, band )
{
   const lo = R - band;
   const hi = R + band;
   let a = 0;
   let b = ring.r.length;
   while ( a < b )
   {
      const m = (a + b) >> 1;
      if ( ring.r[m] < lo )
         a = m + 1;
      else
         b = m;
   }
   const idx = [];
   const rs = [];
   const ss = [];
   for ( let k = a; k < ring.r.length && ring.r[k] <= hi; ++k )
   {
      const q = ring.idx[k];
      if ( !(weights[q] > 0) )
         continue;
      idx.push( q );
      rs.push( ring.r[k] );
      ss.push( ring.s[k] );
   }
   return { idx, rs, ss };
}

/*
 * The edge step of design 7.13 stage B on a crop grid: over the cells
 * within band of the circle { cx, cy, R, w },
 *
 *    y = A ramp + Sum_j B_j extra_j + c0 + c1 u + c2 u^2 + c3 u^3,
 *    u = ( r - R )/band,
 *
 * weighted (weights), with opt.passes biweight passes, A's sigma from a
 * jackknife over opt.sectors (12) azimuth sectors (sky structure is
 * correlated over tens of pixels). ramp is opt.column (a rendered unit
 * disc on the grid, which carries the block averaging) or, without one,
 * the linear ramp of width sqrt( w^2 + f^2 ): falling outward for
 * opt.polarity +1 (an outer edge), rising for -1 (a hole edge); A > 0 is
 * the sign of a disc either way. extra: grid images of further edges in
 * the band (other measured edges, design 7.13), used when they vary there.
 * Returns { A, sigma, z, count, sectors, level, extra[] }.
 */
function MLRGhostStepAt( grid, values, weights, circle, opt )
{
   MLRHeartbeat();
   const S = MLROption( opt, "sectors", MLR_GF_SECTORS );
   const band = MLROption( opt, "band", 3*grid.f );
   const polarity = MLROption( opt, "polarity", 1 );
   const passes = MLROption( opt, "passes", 1 );
   const column = MLROption( opt, "column", null );
   const extraIn = MLROption( opt, "extra", [] );
   const none = { A: NaN, sigma: Infinity, z: 0, count: 0, sectors: 0, level: NaN, extra: [] };
   const ring = MLROption( opt, "ring", null );
   const cells = (ring !== null) ? MLRGhostRingBand( ring, weights, circle.R, band ) :
                 MLRGhostBandCells( grid, weights, circle.cx, circle.cy, circle.R, band, S );
   const count = cells.idx.length;
   if ( count < 24 )
      return none;
   // further edges that vary over the band
   const extra = [];
   for ( const e of extraIn )
   {
      let lo = Infinity;
      let hi = -Infinity;
      for ( let t = 0; t < count; ++t )
      {
         const v = e[cells.idx[t]];
         if ( v < lo )
            lo = v;
         if ( v > hi )
            hi = v;
      }
      if ( hi - lo > 0.05 )
         extra.push( e );
   }
   const p = 5 + extra.length;
   const W = Math.sqrt( circle.w*circle.w + grid.f*grid.f );
   const X = new Float64Array( count*p );
   const y = new Float64Array( count );
   const w0 = new Float64Array( count );
   for ( let t = 0; t < count; ++t )
   {
      const q = cells.idx[t];
      const u = (cells.rs[t] - circle.R)/band;
      let ramp;
      if ( column !== null )
         ramp = column[q];
      else
      {
         ramp = 0.5 - polarity*(cells.rs[t] - circle.R)/W;
         ramp = (ramp < 0) ? 0 : ((ramp > 1) ? 1 : ramp);
      }
      const o = t*p;
      X[o] = ramp;
      for ( let k = 0; k < extra.length; ++k )
         X[o + 1 + k] = extra[k][q];
      const b = 1 + extra.length;
      X[o + b] = 1;
      X[o + b + 1] = u;
      X[o + b + 2] = u*u;
      X[o + b + 3] = u*u*u;
      y[t] = values[q];
      w0[t] = weights[q];
   }
   let w = Float64Array.from( w0 );
   let NS = null;
   let bS = null;
   let x = null;
   for ( let pass = 0; pass <= passes; ++pass )
   {
      NS = new Float64Array( S*p*p );
      bS = new Float64Array( S*p );
      for ( let t = 0; t < count; ++t )
      {
         const wt = w[t];
         if ( !(wt > 0) )
            continue;
         const s = cells.ss[t];
         const o = t*p;
         const No = s*p*p;
         const bo = s*p;
         for ( let a = 0; a < p; ++a )
         {
            const va = wt*X[o + a];
            if ( va === 0 )
               continue;
            bS[bo + a] += va*y[t];
            for ( let c = a; c < p; ++c )
               NS[No + a*p + c] += va*X[o + c];
         }
      }
      const N = new Float64Array( p*p );
      const bb = new Float64Array( p );
      for ( let s = 0; s < S; ++s )
         for ( let a = 0; a < p; ++a )
         {
            bb[a] += bS[s*p + a];
            for ( let c = a; c < p; ++c )
               N[a*p + c] += NS[s*p*p + a*p + c];
         }
      for ( let a = 0; a < p; ++a )
         for ( let c = 0; c < a; ++c )
            N[a*p + c] = N[c*p + a];
      x = MLRGhostSmallSolve( N, bb, p );
      if ( x === null )
         return none;
      if ( pass === passes )
         break;
      // biweight reweighting (c = 4.685, scale 1.4826 MAD of the weighted
      // residuals)
      const res = new Float64Array( count );
      const abs = [];
      for ( let t = 0; t < count; ++t )
      {
         let m = 0;
         for ( let a = 0; a < p; ++a )
            m += X[t*p + a]*x[a];
         res[t] = (y[t] - m)*Math.sqrt( w0[t] );
         abs.push( Math.abs( res[t] ) );
      }
      const scale = Math.max( MLR_MAD_TO_SIGMA*MLRMedian( abs ), 1e-30 );
      w = new Float64Array( count );
      for ( let t = 0; t < count; ++t )
      {
         const u = res[t]/(MLR_BIWEIGHT_C*scale);
         const b = 1 - u*u;
         w[t] = (b > 0) ? w0[t]*b*b : 0;
      }
   }
   // jackknife over the sectors that hold cells
   const Nt = new Float64Array( p*p );
   const bt = new Float64Array( p );
   const counts = new Int32Array( S );
   for ( let t = 0; t < count; ++t )
      if ( w[t] > 0 )
         ++counts[cells.ss[t]];
   for ( let s = 0; s < S; ++s )
      for ( let a = 0; a < p; ++a )
      {
         bt[a] += bS[s*p + a];
         for ( let c = a; c < p; ++c )
            Nt[a*p + c] += NS[s*p*p + a*p + c];
      }
   const Aj = [];
   for ( let s = 0; s < S; ++s )
   {
      if ( counts[s] < 4 )
         continue;
      const N = new Float64Array( p*p );
      const bb = new Float64Array( p );
      for ( let a = 0; a < p; ++a )
      {
         bb[a] = bt[a] - bS[s*p + a];
         for ( let c = a; c < p; ++c )
         {
            N[a*p + c] = Nt[a*p + c] - NS[s*p*p + a*p + c];
            N[c*p + a] = N[a*p + c];
         }
      }
      const xs = MLRGhostSmallSolve( N, bb, p );
      if ( xs !== null )
         Aj.push( xs[0] );
   }
   let sigma = Infinity;
   if ( Aj.length >= 4 )
   {
      const m = Aj.reduce( ( a, v ) => a + v, 0 )/Aj.length;
      let ss = 0;
      for ( const v of Aj )
         ss += (v - m)*(v - m);
      sigma = Math.sqrt( (Aj.length - 1)/Aj.length*ss );
   }
   const A = x[0];
   return { A, sigma, z: (sigma > 0 && sigma < Infinity) ? A/sigma : 0, count, sectors: Aj.length,
            level: x[1 + extra.length], extra: Array.from( x.subarray( 1, 1 + extra.length ) ) };
}

/*
 * A crop grid about (cx, cy) for the ghost stage: the block-mean maps of
 * the crop at the smallest factor >= minFactor that keeps the grid within
 * maxCells; block centres in full-resolution coordinates.
 */
function MLRGhostGrid( channels, width, height, cx, cy, reach, maxCells, minFactor )
{
   let f = Math.max( 1, Math.round( minFactor ) );
   const box = () => ( {
      x0: Math.max( 0, Math.floor( (cx - reach)/f )*f ),
      y0: Math.max( 0, Math.floor( (cy - reach)/f )*f ),
      x1: Math.min( width, Math.ceil( (cx + reach + 1)/f )*f ),
      y1: Math.min( height, Math.ceil( (cy + reach + 1)/f )*f )
   } );
   let b = box();
   while ( Math.ceil( (b.x1 - b.x0)/f )*Math.ceil( (b.y1 - b.y0)/f ) > maxCells )
   {
      ++f;
      b = box();
   }
   const cw = b.x1 - b.x0;
   const ch = b.y1 - b.y0;
   if ( !(cw > 4*f) || !(ch > 4*f) )
      return null;
   const sub = [];
   for ( let c = 0; c < channels.length; ++c )
   {
      const a = new Float32Array( cw*ch );
      for ( let j = 0; j < ch; ++j )
      {
         const o = (b.y0 + j)*width + b.x0;
         if ( channels[c].subarray )
            a.set( channels[c].subarray( o, o + cw ), j*cw );
         else
            for ( let i = 0; i < cw; ++i )
               a[j*cw + i] = channels[c][o + i];
      }
      sub.push( a );
   }
   const maps = MLRBuildMaps( sub, cw, ch, f );
   const mw = maps.width;
   const mh = maps.height;
   const n = mw*mh;
   const cxs = new Float64Array( n );
   const cys = new Float64Array( n );
   const full = new Uint8Array( n );
   for ( let j = 0, q = 0; j < mh; ++j )
      for ( let i = 0; i < mw; ++i, ++q )
      {
         cxs[q] = b.x0 + MLRBlockCentre( i, f, cw );
         cys[q] = b.y0 + MLRBlockCentre( j, f, ch );
         full[q] = ((i + 1)*f <= cw && (j + 1)*f <= ch) ? 1 : 0;
      }
   return { f, x0: b.x0, y0: b.y0, cw, ch, maps, mw, mh, n, cxs, cys, full,
            tile: MLRNewTile( b.x0/f, b.y0/f, mw, mh, f ) };
}

/*
 * The data of design 7.13 on a ghost grid, per channel: the block means
 * minus the sky models minus the accepted lattice model rendered on the
 * same grid (through the removal plan, so every lattice term is drawn as
 * the removal draws it).
 */
function MLRGhostGridData( grid, skyModels, lattices, width, height, nc )
{
   const data = [];
   for ( let c = 0; c < nc; ++c )
   {
      MLRHeartbeat();
      const y = new Float64Array( grid.n );
      const sm = skyModels[c];
      for ( let q = 0; q < grid.n; ++q )
         y[q] = grid.maps.mean[c][q] - MLRSkyModelValue( sm, grid.cxs[q], grid.cys[q] );
      data.push( y );
   }
   if ( lattices.length > 0 )
   {
      const plan = MLRRemovalPlan( lattices, width, height, nc, {} );
      const layers = MLRRenderLatticeLayer( plan, grid.tile );
      for ( let c = 0; c < nc; ++c )
         for ( let q = 0; q < grid.n; ++q )
            data[c][q] -= layers[c][q];
   }
   return data;
}

/*
 * Base weights 1/( sigma^2 + ( haloModelError H^ )^2 ) of the cells in
 * region (H^ the running non-increasing envelope of the ring medians about
 * (hx, hy)), and the halo's shallowest log-log slope over [rIn, rOut]
 * (the power-law weight of the spline basis, as in M9). Returns { w, power }.
 */
function MLRGhostCellWeights( grid, y, c, region, hx, hy, rIn, rOut, modelError )
{
   const n = grid.n;
   const f = grid.f;
   const sig = (grid.maps.sigma !== null && grid.maps.sigma !== undefined) ? grid.maps.sigma[c] : null;
   const supMask = (grid.maps.suppressedMask !== null && grid.maps.suppressedMask !== undefined) ?
                   grid.maps.suppressedMask[c] : null;
   const sigmas = [];
   for ( let q = 0; q < n; ++q )
      if ( region[q] && sig !== null && sig[q] > 0 )
         sigmas.push( sig[q]/f );
   const sigmaFloor = (sigmas.length > 0) ? MLRMedian( sigmas ) : 0;
   const ringW = Math.max( f, 0.02*rOut );
   const ringCount = Math.ceil( rOut/ringW ) + 2;
   const ringVals = [];
   for ( let k = 0; k < ringCount; ++k )
      ringVals.push( [] );
   for ( let q = 0; q < n; ++q )
      if ( region[q] )
      {
         const k = Math.floor( Math.hypot( grid.cxs[q] - hx, grid.cys[q] - hy )/ringW );
         if ( k < ringCount )
            ringVals[k].push( y[q] );
      }
   const ringMed = new Float64Array( ringCount );
   let running = -Infinity;
   for ( let k = ringCount - 1; k >= 0; --k )
   {
      const v = (ringVals[k].length > 0) ? MLRMedian( ringVals[k] ) : NaN;
      if ( v === v )
         running = Math.max( running, v );
      ringMed[k] = (running > -Infinity) ? Math.max( running, 0 ) : 0;
   }
   const us = [];
   const vs = [];
   for ( let k = 0; k < ringCount; ++k )
   {
      const r = (k + 0.5)*ringW;
      if ( r < rIn || r > rOut || !(ringMed[k] > 0) || ringVals[k].length < 4 )
         continue;
      us.push( Math.log( r ) );
      vs.push( Math.log( ringMed[k] ) );
   }
   let power = 0;
   if ( us.length >= 5 )
   {
      const um = us.reduce( ( a, v ) => a + v, 0 )/us.length;
      const cols = [ us.map( () => 1 ), us.map( u => u - um ), us.map( u => (u - um)*(u - um) ) ];
      let sol = null;
      try
      {
         sol = MLRSolveWeightedLeastSquares( cols, vs, null, { ridge: 1e-12 } );
      }
      catch ( x )
      {
         MLRRethrowCancel( x );
         sol = null;
      }
      if ( sol !== null && sol.x !== undefined )
      {
         const slope = u => sol.x[1] + 2*sol.x[2]*(u - um);
         power = Math.max( 0, -Math.max( slope( Math.log( rIn ) ), slope( Math.log( rOut ) ) ) );
      }
   }
   const w = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      if ( !region[q] || (supMask !== null && supMask[q]) )
         continue;
      const s = (sig !== null && sig[q] > 0) ? Math.max( sig[q]/f, 0.5*sigmaFloor ) : sigmaFloor;
      const k = Math.min( ringCount - 1, Math.floor( Math.hypot( grid.cxs[q] - hx, grid.cys[q] - hy )/ringW ) );
      const v = s*s + (modelError*ringMed[k])*(modelError*ringMed[k]);
      w[q] = (v > 0) ? 1/v : 0;
   }
   return { w, power: Math.min( 6, power ), sigmaFloor };
}

/*
 * The smooth model's halo columns on the cells sel: the cumulative cubic
 * B-splines in ln r about (hx, hy) on [u0, u0 + nInt du] times the power
 * law (r/rIn)^-power (M9's basis).
 */
function MLRGhostHaloBasis( grid, sel, hx, hy, rIn, rOut, u0, du, nInt, power )
{
   const nHalo = nInt + 2;
   const ns = sel.length;
   const cols = [];
   for ( let j = 0; j < nHalo; ++j )
      cols.push( new Float64Array( ns ) );
   const tmp = new Float64Array( nInt + 3 );
   for ( let t = 0; t < ns; ++t )
   {
      const q = sel[t];
      const r = Math.min( Math.max( Math.hypot( grid.cxs[q] - hx, grid.cys[q] - hy ), rIn ), rOut );
      MLRGhostHaloColumns( Math.log( r ), u0, du, nInt, tmp );
      const pw = (power > 0) ? Math.pow( r/rIn, -power ) : 1;
      for ( let j = 0; j < nHalo; ++j )
         cols[j][t] = tmp[j]*pw;
   }
   return cols;
}

/*
 * The polynomial columns 1, x, y, x^2, xy, y^2 about (hx, hy) in units of
 * scale on the cells sel.
 */
function MLRGhostPolyBasis( grid, sel, hx, hy, scale )
{
   const ns = sel.length;
   const cols = [];
   for ( let k = 0; k < 6; ++k )
      cols.push( new Float64Array( ns ) );
   for ( let t = 0; t < ns; ++t )
   {
      const q = sel[t];
      const xs = (grid.cxs[q] - hx)/scale;
      const ys = (grid.cys[q] - hy)/scale;
      cols[0][t] = 1;
      cols[1][t] = xs;
      cols[2][t] = ys;
      cols[3][t] = xs*xs;
      cols[4][t] = xs*ys;
      cols[5][t] = ys*ys;
   }
   return cols;
}

/*
 * The held-geometry refit's form of a fitted component (M9b, MLRRefitHeld()):
 * every field that shapes its columns and its stage B and C solves, so that
 * MLRFitGhostM9b( { heldGhostFit } ) can hold it exactly as the fit had it.
 * keptIndex is its place among the components held in the model (-1: tried,
 * not held).
 */
function MLRGhostHeldSnapshot( g, keptIndex )
{
   return {
      cx: g.cx, cy: g.cy, R: g.R, w: g.w,
      Rc: (g.Rc !== undefined) ? Array.from( g.Rc ) : null, wc: (g.wc !== undefined) ? Array.from( g.wc ) : null,
      epsilon: g.epsilon, epsilonFrom: g.epsilonFrom,
      vanes: (g.vanes !== null && g.vanes !== undefined) ? MLRCopyVanes( g.vanes ) : null, vaneDepth: g.vaneDepth || 0,
      shapeGradient: (g.shapeGradient !== undefined) ? g.shapeGradient : (g.gradient || 0),
      heldShape: g.heldShape || "disc", surface: g.surface, predicted: g.predicted === true,
      chanA: (g.chanA !== undefined) ? Array.from( g.chanA ) : null,
      cand: (g.cand !== undefined) ? { cx: g.cand.cx, cy: g.cand.cy, z: g.cand.z, from: g.cand.from } :
                                     { cx: g.cx, cy: g.cy, z: NaN, from: "held" },
      keptIndex
   };
}

/*
 * A component of MLRFitGhostM9b() rebuilt from its MLRGhostHeldSnapshot().
 */
function MLRGhostHeldComponent( h, nc )
{
   const Rc = new Float64Array( nc );
   const wc = new Float64Array( nc );
   for ( let c = 0; c < nc; ++c )
   {
      Rc[c] = (h.Rc !== null && h.Rc !== undefined && c < h.Rc.length) ? h.Rc[c] : h.R;
      wc[c] = (h.wc !== null && h.wc !== undefined && c < h.wc.length) ? h.wc[c] : h.w;
   }
   const g = {
      cand: Object.assign( { predicted: h.predicted === true }, h.cand ), surface: h.surface, lattice: null, regions: [],
      cx: h.cx, cy: h.cy, R: h.R, w: h.w, Rc, wc, epsilon: h.epsilon, epsilonFrom: h.epsilonFrom,
      vanes: (h.vanes !== null && h.vanes !== undefined) ? MLRCopyVanes( h.vanes ) : null, vaneDepth: h.vaneDepth || 0,
      gradient: h.shapeGradient || 0, predicted: h.predicted === true, held: true
   };
   if ( h.heldShape !== "disc" )
      g.heldShape = h.heldShape;
   if ( h.chanA !== null && h.chanA !== undefined )
      g.chanA = Float64Array.from( h.chanA );
   return g;
}

/*
 * The centre-ghost fit of design 7.13, revision 8 (M9b): the 2-D search
 * about the pattern centre (stage A), the amount from the edge (stage B),
 * the interior by rule (stage C), several zero orders per source and the
 * search centres by surface of revision 8.1. Same arguments and result as
 * MLRFitGhost() (see there), plus per ghost the edge steps, heightMm,
 * predictedK, surface and tilt, and halo.centre = { x, y, sigma, fitted }.
 */
function MLRFitGhostM9b( channels, width, height, source, options )
{
   MLRHeartbeat( "ghost" );
   const nc = channels.length;
   const notes = [];
   const empty = { ghosts: [], halo: null, factor: 0, crop: null, region: null, candidates: 0, notes, mode: "m9b",
                   search: null };
   const skyModels = MLROption( options, "skyModels", null );
   if ( skyModels === null )
      return empty;
   const ls = MLROption( options, "lengthScale", 1 );
   const maxEdgeWidth = MLROption( options, "ghostMaxEdgeWidth", MLR_GF_MAX_EDGE_WIDTH_M9B );
   const knotLn = MLROption( options, "haloKnotLn", MLR_GF_KNOT_LN );
   const modelError = MLROption( options, "haloModelError", MLR_GF_MODEL_ERROR );
   const flatness = MLROption( options, "ghostFlatness", MLR_GF_FLATNESS );
   const ghostLevel = MLROption( options, "ghostLevel", true );
   const maxEdges = MLROption( options, "ghostMaxEdges", MLR_GF_MAX_EDGES );
   const fitGradient = MLROption( options, "fitGhostGradient", true );
   const maxCells = MLROption( options, "maxCells", MLR_GF_MAX_CELLS );
   const fluxLimit = MLROption( options, "reflectionFluxLimit", MLR_GF_FLUX_LIMIT );
   const seedZ = MLROption( options, "ghostSeedZ", MLR_GF_SEED_Z );
   const edgeZ = MLROption( options, "ghostEdgeZ", MLR_GF_EDGE_Z );
   const edgeZPredicted = MLROption( options, "ghostEdgeZPredicted", MLR_GF_EDGE_Z_PREDICTED );
   const channelZ = MLROption( options, "ghostChannelZ", MLR_GF_CHANNEL_Z );
   const ownBound = MLROption( options, "ghostCentreBoundOwn", MLR_GF_OWN_BOUND );
   const otherBound = MLROption( options, "ghostCentreBoundOther", MLR_GF_OTHER_BOUND );
   const starBound = MLROption( options, "ghostCentreBoundStar", MLR_GF_STAR_BOUND );
   const centreGrid = MLROption( options, "ghostCentreGrid", MLR_GF_CENTRE_GRID );
   const evalBudget = MLROption( options, "ghostEvaluations", MLR_GF_COMPONENT_EVALS );
   const forced = MLROption( options, "forced", [] );
   // M11m (design 7.31, D182, D184): "own" beside the radii forces the
   // lattice's own zero order; with none kept, the fallback stands for it
   const forcedRadii = forced.filter( v => typeof v === "number" );
   const forcedOwn = forced.indexOf( "own" ) >= 0;
   const centreFallback = MLROption( options, "centreFallback", true );
   const centreMinZ = MLROption( options, "centreMinZ", MLR_CENTRE_MIN_Z );
   // M11r (design 7.35, D244): a ghost drawn by hand ({ cx, cy, R, hole },
   // or the measured edge that matched it): a search centre, forced when a
   // kept disc matches it, else drawn as drawn (removed even when its edge
   // is not measured: question 124)
   const drawnGhost = MLROption( options, "drawnGhost", null );
   // a diagnostic (the centreFallback test, the scorer): the components of
   // the lattice's surface set aside after the search, as if it had not kept
   // them
   const centreSetAside = MLROption( options, "centreSetAside", false );
   const flags = MLROption( options, "imageFlags", null );
   // the held-geometry refit (M9b, MLRRefitHeld()): the components of an
   // earlier fit ({ components: [ ghost.fit ], masked }) replace the search
   const heldFit = MLROption( options, "heldGhostFit", null );
   // D353: where two discs of nearly one size are fitted together ( { cx, cy, R } )
   const pairAt = (heldFit === null) ? MLROption( options, "ghostPairAt", null ) : null;
   const lattices = (source.lattices || []).filter( L => L.accepted || L.forced );
   const allEdges = (source.ghost !== null && source.ghost !== undefined) ? (source.ghost.edges || []) : [];
   const sx = source.x;
   const sy = source.y;
   const sourceKnown = sx === sx && sy === sy && sx !== undefined && sy !== undefined;
   // a star in the image (design 7.13 stage A): its core is there, nothing
   // says the stars were removed
   const starPresent = !(flags !== null && flags.starless === true) && source.starPresent !== false && sourceKnown &&
                       (source.method === "star" || source.method === "spikes" || source.method === "user" ||
                        source.rCore > 0 || source.saturated === true);
   if ( lattices.length === 0 && !sourceKnown )
      return Object.assign( empty, { notes: [ "no search centre" ] } );
   const N = MLROption( options, "focalRatio", 0 );
   const sImg = MLROption( options, "sImgUm", 0 );
   const range = MLRGhostSearchRange( { focalRatio: N, sImgUm: sImg, hRangeMm: MLROption( options, "hRangeMm", null ) ||
                                        undefined, rCore: starPresent ? (source.rCore || 0) : 0, width, height,
                                        lengthScale: ls } );

   // the pupil: the accepted lattice's epsilon, else the profile's; the
   // vane angles from the lattice, else the train
   const lattice0 = (lattices.length > 0) ? lattices[0] : null;
   const profileEpsilon = MLROption( options, "obstruction", 0 );
   const pupilEpsilon = (lattice0 !== null && lattice0.epsilon > 0) ? lattice0.epsilon : ((profileEpsilon > 0) ? profileEpsilon : 0);
   const epsilonFrom0 = (lattice0 !== null && lattice0.epsilon > 0) ? "lattice" : ((profileEpsilon > 0) ? "profile" : "none");
   const trainVanes = MLROption( options, "vanes", null );
   let vaneAngles = [];
   // D293 (design 7.40): the profile's vanes, drawn soft on a removed ghost
   // that does not show them (fitOptions vanesFromProfile, as the lattice's)
   const assumedVanes = (trainVanes !== null && trainVanes.anglesDeg !== undefined && trainVanes.anglesDeg.length > 0 &&
                         trainVanes.source !== "found" && MLROption( options, "findVanes", true ) !== false &&
                         MLROption( MLROption( options, "fitOptions", null ) || {}, "vanesFromProfile", true ) !== false &&
                         (lattice0 === null || lattice0.vanes === null || lattice0.vanes === undefined || lattice0.vanes.assumed === true)) ?
                        MLRAssumedVanes( trainVanes.anglesDeg ) : null;
   let vaneWidth = 0.025;
   let vaneShift = null;        // D292: the ghost is an image of the same pupil
   if ( lattice0 !== null && lattice0.vanes !== null && lattice0.vanes !== undefined && lattice0.vanes.anglesDeg.length > 0 )
   {
      vaneAngles = lattice0.vanes.anglesDeg.slice();
      vaneWidth = (lattice0.vanes.width > 0 && lattice0.vanes.mode !== "mask") ? lattice0.vanes.width : 0.025;
      vaneShift = MLRVaneShift( lattice0.vanes );
   }
   else if ( trainVanes !== null && trainVanes.anglesDeg !== undefined && trainVanes.anglesDeg.length > 0 )
   {
      vaneAngles = trainVanes.anglesDeg.slice();
      vaneWidth = (trainVanes.width > 0) ? trainVanes.width : 0.025;
   }

   // search centres (design 7.13 stage A item 2)
   const centres = [];
   function AddCentre( x, y, kind, L )
   {
      if ( !(x === x && y === y) )
         return;
      for ( const c of centres )
         if ( Math.hypot( c.x - x, c.y - y ) <= 2/ls )
            return;
      centres.push( { x, y, kind, lattice: L || null } );
   }
   for ( const L of lattices )
      AddCentre( L.patternCentre.x, L.patternCentre.y, "pattern", L );
   if ( lattices.length === 0 )
      AddCentre( sx, sy, "star", null );
   // the measured edges of design 7.5 (with a star in the image) seed the
   // search: their centres are search centres, and an edge that no kept
   // disc explains is tested at its own geometry (ghostEdgeCentres)
   const useEdges = MLROption( options, "ghostEdgeCentres", true );
   if ( useEdges )
      for ( const e of allEdges )
         if ( e.isGhost )
            AddCentre( e.cx, e.cy, "edge", null );
   if ( drawnGhost !== null && heldFit === null )
      AddCentre( drawnGhost.cx, drawnGhost.cy, "drawn", null );
   // M11b (design 7.23, D77): the ghosts of a saved telescope profile, about
   // a measured star: a search centre each and a disc to test at their
   // geometry, as a measured edge that no kept disc explains; the tests
   // decide (a seed makes the search look, never accept)
   const seedEdges = [];
   if ( starPresent && heldFit === null )
      for ( const g of MLROption( options, "ghostSeeds", [] ) )
         if ( g.R > 0 && Array.isArray( g.offset ) && g.offset.length === 2 )
         {
            const cx = sx + g.R*g.offset[0];
            const cy = sy + g.R*g.offset[1];
            seedEdges.push( { cx, cy, R0: g.R, edgeWidth: [ (g.edgeWidth > 0) ? g.edgeWidth : 0 ], z: NaN, isGhost: true,
                              fromProfile: true } );
            AddCentre( cx, cy, "profile", null );
         }
   // another surface parallel to the lattice's: p_e( R ) = x* + ( R/D )( cp - x* ),
   // used when the source is placed to better than 0.05 R (revision 8.1)
   const sourceSigma = (source.sigma >= 0) ? source.sigma : Infinity;
   const sliding = [];
   if ( sourceKnown && MLROption( options, "ghostPredictedCentre", true ) &&
        (source.method === "star" || source.method === "user" || sourceSigma < Infinity) )
      for ( const L of lattices )
         sliding.push( { L, D: L.discRadius, cp: { x: L.patternCentre.x, y: L.patternCentre.y } } );
   function PredictedPoint( sl, R )
   {
      return { x: sx + (R/sl.D)*(sl.cp.x - sx), y: sy + (R/sl.D)*(sl.cp.y - sy) };
   }
   function Placed( R )
   {
      return sourceKnown && sourceSigma <= MLR_GF_PLACED_FRACTION*R;
   }

   // the halo centre: the source when the star is there; otherwise fitted,
   // from the best source estimate, else the pattern centre
   let hx = sourceKnown ? sx : lattice0.patternCentre.x;
   let hy = sourceKnown ? sy : lattice0.patternCentre.y;
   // the removed patch: of a spike refinement (M9), or the residue patch of
   // star removal that package B's source estimation attaches (M9b)
   const patch = Math.max( (source.spikes && source.spikes.patchRadius > 0) ? source.spikes.patchRadius : 0,
                           (source.removedPatch && source.removedPatch.r > 0) ? source.removedPatch.r : 0 );
   const rIn = Math.max( starPresent ? 1.5*(source.rCore || 0) : 0, 1.2*patch, 0.3*range.rMin, 4/ls );

   // ---------------------------------------------------------------- search
   let farCentre = 0;
   for ( const c of centres )
      farCentre = Math.max( farCentre, Math.hypot( c.x - hx, c.y - hy ) );
   const rSearchMax = range.rMax;
   const reach1 = rSearchMax*(1 + MLR_GF_BAND_FRACTION) + farCentre + 4/ls;
   const searchFactor = (source.ghost !== null && source.ghost !== undefined && source.ghost.search !== undefined &&
                         source.ghost.search.factor > 0) ? source.ghost.search.factor : 1;
   const G1 = MLRGhostGrid( channels, width, height, hx, hy, reach1, MLROption( options, "searchCells", MLR_GF_SEARCH_CELLS ),
                            searchFactor );
   if ( G1 === null )
      return Object.assign( empty, { notes: [ "the ghost region is outside the frame" ] } );

   // masks of a grid: the region about (hx, hy), partial blocks, the
   // exclusion mask, the star's spike strips (design 7.13: left out)
   const exclusion = MLROption( options, "exclusion", null );
   function Region( G, rOut )
   {
      const region = new Uint8Array( G.n );
      const spikeHalf = Math.max( G.f, 6/ls );
      const normals = (starPresent && vaneAngles.length > 0) ?
                      vaneAngles.map( a => ( { x: -Math.sin( a*Math.PI/180 ), y: Math.cos( a*Math.PI/180 ) } ) ) : [];
      for ( let q = 0; q < G.n; ++q )
      {
         if ( !G.full[q] )
            continue;
         const r = Math.hypot( G.cxs[q] - hx, G.cys[q] - hy );
         if ( r < rIn || r > rOut )
            continue;
         if ( exclusion !== null && exclusion[Math.round( G.cys[q] )*width + Math.round( G.cxs[q] )] )
            continue;
         let onSpike = false;
         for ( const nv of normals )
            if ( Math.abs( (G.cxs[q] - sx)*nv.x + (G.cys[q] - sy)*nv.y ) <= spikeHalf )
               onSpike = true;
         if ( onSpike )
            continue;
         region[q] = 1;
      }
      return region;
   }
   // the streak sectors about the star (design 7.13: left out)
   function MaskStreaks( G, data, baseW, region, rOut )
   {
      if ( !starPresent )
         return;
      const sum = new Float32Array( G.n );
      for ( let c = 0; c < nc; ++c )
         for ( let q = 0; q < G.n; ++q )
            sum[q] += data[c][q];
      const ci = (sx - G.x0 - (G.f - 1)/2)/G.f;
      const cj = (sy - G.y0 - (G.f - 1)/2)/G.f;
      try
      {
         const profiles = MLRSectorProfiles( sum, G.mw, G.mh, ci, cj, { rMax: rOut/G.f + 2 } );
         const sm = MLRStreakMask( profiles, { rInner: rIn/G.f, rOuter: rOut/G.f } );
         if ( sm.evaluated )
         {
            const S = sm.masked.length;
            let masked = 0;
            for ( let s = 0; s < S; ++s )
               masked += sm.masked[s] ? 1 : 0;
            if ( masked > 0 && masked <= S/4 )
               for ( let q = 0; q < G.n; ++q )
                  if ( region[q] && sm.masked[MLRSectorIndex( (G.cxs[q] - sx)/G.f, (G.cys[q] - sy)/G.f, S )] )
                     for ( let c = 0; c <= nc; ++c )
                        baseW[c][q] = 0;
         }
      }
      catch ( x )
      {
         MLRRethrowCancel( x );
         notes.push( "streak test not evaluated" );
      }
   }

   // the problem on a grid: data per channel and their sum (index nc), base
   // weights, the halo and polynomial bases, the solves
   function Problem( G, rOut )
   {
      const region = Region( G, rOut );
      const data = MLRGhostGridData( G, skyModels, lattices, width, height, nc );
      const sumY = new Float64Array( G.n );
      for ( let c = 0; c < nc; ++c )
         for ( let q = 0; q < G.n; ++q )
            sumY[q] += data[c][q];
      data.push( sumY );
      const baseW = [];
      const noiseW = [];
      const powers = [];
      for ( let c = 0; c <= nc; ++c )
      {
         const cw = MLRGhostCellWeights( G, data[c], Math.min( c, nc - 1 ), region, hx, hy, rIn, rOut, modelError );
         baseW.push( cw.w );
         powers.push( cw.power );
         // uniform weights for the local fits of the edge step: their cubic
         // trend carries the halo (the model-error term of the global fit
         // weights the band's outer side a hundred times more), and the
         // per-block sigma map is inflated wherever an edge crosses a block;
         // within a band the noise is nearly constant, and the biweight
         // drops the outliers
         const u = new Float64Array( G.n );
         for ( let q = 0; q < G.n; ++q )
            u[q] = (cw.w[q] > 0) ? 1 : 0;
         noiseW.push( u );
      }
      // the sum's weights: the inverse of the summed variances
      for ( const W of [ baseW, noiseW ] )
      {
         const w = W[nc];
         for ( let q = 0; q < G.n; ++q )
         {
            let v = 0;
            let ok = true;
            for ( let c = 0; c < nc; ++c )
            {
               if ( !(W[c][q] > 0) )
                  ok = false;
               else
                  v += 1/W[c][q];
            }
            w[q] = (ok && v > 0) ? 1/v : 0;
         }
      }
      MaskStreaks( G, data, baseW, region, rOut );
      for ( let c = 0; c <= nc; ++c )
         for ( let q = 0; q < G.n; ++q )
            if ( !(baseW[c][q] > 0) )
               noiseW[c][q] = 0;
      const selA = [];
      for ( let q = 0; q < G.n; ++q )
         if ( region[q] )
            selA.push( q );
      const sel = Int32Array.from( selA );
      return { G, rOut, region, data, baseW, noiseW, powers, sel, ns: sel.length };
   }
   function Knots( P, wMax, rMinE )
   {
      const u0 = Math.log( rIn );
      const u1 = Math.log( P.rOut );
      const spacing = Math.max( knotLn, 4*wMax/Math.max( rMinE, 1 ) );
      const nInt = Math.max( 2, Math.floor( (u1 - u0)/spacing + 1e-9 ) );
      return { u0, du: (u1 - u0)/nInt, nInt };
   }
   function Bases( P, kn, cx, cy )
   {
      P.kn = kn;
      P.nHalo = kn.nInt + 2;
      P.hx = cx;
      P.hy = cy;
      P.halo = [];
      for ( let c = 0; c <= nc; ++c )
         P.halo.push( MLRGhostHaloBasis( P.G, P.sel, cx, cy, rIn, P.rOut, kn.u0, kn.du, kn.nInt, P.powers[c] ) );
      P.poly = MLRGhostPolyBasis( P.G, P.sel, cx, cy, P.rOut );
   }
   // one robust solve of channel c (nc: the sum) with ghost columns on
   // P.sel; the halo is non-negative (non-increasing) with the star in the
   // image, free in sign without it (design 7.13 stage A)
   function Solve( P, c, ghostCols, fixedW, passesIn )
   {
      MLRHeartbeat();
      const halo = P.halo[c];
      const nH = P.nHalo;
      const cols = starPresent ? halo.concat( ghostCols ) : ghostCols.slice();
      const free = starPresent ? P.poly : halo.concat( P.poly );
      const passes = (passesIn !== undefined) ? passesIn : ((fixedW !== null && fixedW !== undefined) ? 0 : MLR_GF_IRLS_PASSES);
      let w = (fixedW !== null && fixedW !== undefined) ? fixedW : Float64Array.from( P.baseW[c] );
      let sol = null;
      let nrm = null;
      // no non-negative column (starless, no ghost): a zero column keeps the
      // solver's shape
      if ( cols.length === 0 )
         cols.push( new Float64Array( P.ns ) );
      for ( let pass = 0; pass <= passes; ++pass )
      {
         nrm = MLRGhostNormal( cols, free, P.data[c], w, P.sel );
         sol = MLRGhostSolveNormal( nrm );
         if ( pass === passes )
            break;
         const res = new Float64Array( P.ns );
         const scaled = [];
         for ( let t = 0; t < P.ns; ++t )
         {
            const q = P.sel[t];
            let m = 0;
            for ( let a = 0; a < cols.length; ++a )
               m += cols[a][t]*sol.x[a];
            for ( let k = 0; k < free.length; ++k )
               m += free[k][t]*sol.p[k];
            res[t] = (P.data[c][q] - m)*Math.sqrt( P.baseW[c][q] );
            if ( P.baseW[c][q] > 0 )
               scaled.push( Math.abs( res[t] ) );
         }
         const scale = Math.max( MLR_MAD_TO_SIGMA*MLRMedian( scaled ), 1e-30 );
         const nw = new Float64Array( P.G.n );
         for ( let t = 0; t < P.ns; ++t )
         {
            const q = P.sel[t];
            const u = res[t]/(MLR_BIWEIGHT_C*scale);
            const b = 1 - u*u;
            nw[q] = (b > 0) ? P.baseW[c][q]*b*b : 0;
         }
         w = nw;
      }
      const g0 = starPresent ? nH : 0;
      return {
         sol, w, cols, free, nrm, ghostIndex: g0,
         A: k => sol.x[g0 + k], sigma: k => sol.sigma[g0 + k],
         haloCoef: starPresent ? Float64Array.from( sol.x.subarray( 0, nH ) ) : Float64Array.from( sol.p.subarray( 0, nH ) ),
         polyCoef: starPresent ? Float64Array.from( sol.p.subarray( 0, 6 ) ) : Float64Array.from( sol.p.subarray( nH, nH + 6 ) )
      };
   }
   // the noise weights of channel c where a robust solve kept the cell
   function LocalWeights( P, c, robustW )
   {
      const w = new Float64Array( P.G.n );
      for ( let t = 0; t < P.ns; ++t )
      {
         const q = P.sel[t];
         if ( robustW[q] > 0 )
            w[q] = P.noiseW[c][q];
      }
      return w;
   }
   // the smooth model M (halo plus polynomial) of a solve on the grid
   function SmoothOnGrid( P, c, s )
   {
      const out = new Float64Array( P.G.n );
      const halo = P.halo[c];
      for ( let t = 0; t < P.ns; ++t )
      {
         let v = 0;
         for ( let j = 0; j < P.nHalo; ++j )
            v += halo[j][t]*s.haloCoef[j];
         for ( let k = 0; k < 6; ++k )
            v += P.poly[k][t]*s.polyCoef[k];
         out[P.sel[t]] = v;
      }
      return out;
   }
   function PolyOnGrid( P, s )
   {
      const out = new Float64Array( P.G.n );
      for ( let t = 0; t < P.ns; ++t )
      {
         let v = 0;
         for ( let k = 0; k < 6; ++k )
            v += P.poly[k][t]*s.polyCoef[k];
         out[P.sel[t]] = v;
      }
      return out;
   }
   // the halo centre of a starless image (design 7.13 stage A item 1):
   // Nelder-Mead on the channel sum, ghost columns held as given
   function FitHaloCentre( P, ghostColsSum, x0, y0 )
   {
      MLRHeartbeat();
      const base = Solve( P, nc, ghostColsSum, null );
      const w = base.w;
      const bound = Math.max( 0.25*P.rOut, 50/ls );
      const step = Math.max( 4*P.G.f, 0.01*P.rOut );
      const Rss = ( x, y ) =>
      {
         if ( Math.hypot( x - x0, y - y0 ) > bound )
            return Infinity;
         const halo = MLRGhostHaloBasis( P.G, P.sel, x, y, rIn, P.rOut, P.kn.u0, P.kn.du, P.kn.nInt, P.powers[nc] );
         const poly = MLRGhostPolyBasis( P.G, P.sel, x, y, P.rOut );
         const cols = ghostColsSum.length > 0 ? ghostColsSum.slice() : [ new Float64Array( P.ns ) ];
         return MLRGhostSolveNormal( MLRGhostNormal( cols, halo.concat( poly ), P.data[nc], w, P.sel ) ).rss;
      };
      const nm = MLRNelderMeadMinimize( u => Rss( x0 + u[0]*step, y0 + u[1]*step ), new Float64Array( 2 ),
                                        { step: 1, maxEvaluations: MLR_GF_HALO_EVALS, fTolerance: 1e-10, xTolerance: 0.02 } );
      const x = x0 + nm.x[0]*step;
      const y = y0 + nm.x[1]*step;
      // the profile uncertainty from the curvature of chi^2 = RSS/s2
      const s2 = Math.max( base.sol.s2, 1e-300 );
      const h = Math.max( P.G.f, 2/ls );
      const f0 = Rss( x, y );
      const cxx = (Rss( x + h, y ) - 2*f0 + Rss( x - h, y ))/(h*h)/s2;
      const cyy = (Rss( x, y + h ) - 2*f0 + Rss( x, y - h ))/(h*h)/s2;
      const sigma = Math.sqrt( 0.5*((cxx > 0) ? 2/cxx : Infinity) + 0.5*((cyy > 0) ? 2/cyy : Infinity) );
      return { x, y, sigma, evaluations: nm.evaluations };
   }

   // one grid for the search and the fit: the region of the search about
   // the halo centre (the halo is constrained out to there)
   const P = Problem( G1, reach1 );
   // (a star outside the frame: the cells within reach can all lie on the
   // frame's edge, where none has a weight)
   if ( P.ns < 200 || P.baseW.some( w => !P.sel.some( q => w[q] > 0 ) ) )
      return Object.assign( empty, { notes: [ "too few cells in the ghost region" ], factor: G1.f } );
   const G2 = G1;
   const f = G1.f;
   const rOut = reach1;
   Bases( P, Knots( P, 2*f, Math.max( range.rMin, rIn ) ), hx, hy );
   let haloCentre = { x: hx, y: hy, sigma: starPresent ? ((source.sigma >= 0) ? source.sigma : 0) : Infinity,
                      fitted: false };
   if ( !starPresent )
   {
      const hc = FitHaloCentre( P, [], hx, hy );
      hx = hc.x;
      hy = hc.y;
      haloCentre = { x: hx, y: hy, sigma: hc.sigma, fitted: true };
      Bases( P, P.kn, hx, hy );
   }
   const nH = P.nHalo;

   // the ring-step profile (design 7.13 stage A item 2): the edge step of
   // stage B at every radius of the height range, in steps of one block or
   // 1 %, with a seed width of one block
   const radii = [];
   for ( let R = Math.max( range.rMin, 1.05*rIn ); R <= Math.min( rSearchMax, reach1/(1 + MLR_GF_BAND_FRACTION) ); )
   {
      radii.push( R );
      R += Math.max( f, 0.01*R );
   }
   const wSearch = f;
   function Band( R, w )
   {
      return Math.max( MLR_GF_BAND_EDGE_WIDTHS*w, MLR_GF_BAND_FRACTION*R, MLR_GF_BAND_BLOCKS*f );
   }
   // the cells of the region sorted by radius about a fixed centre
   function RingIndex( cx, cy )
   {
      const order = [];
      for ( let t = 0; t < P.ns; ++t )
         order.push( P.sel[t] );
      const rr = new Float64Array( G2.n );
      for ( const q of order )
         rr[q] = Math.hypot( G2.cxs[q] - cx, G2.cys[q] - cy );
      order.sort( ( a, b ) => rr[a] - rr[b] );
      const idx = Int32Array.from( order );
      const r = new Float64Array( idx.length );
      const s = new Int32Array( idx.length );
      for ( let k = 0; k < idx.length; ++k )
      {
         const q = idx[k];
         r[k] = rr[q];
         let a = Math.atan2( G2.cys[q] - cy, G2.cxs[q] - cx );
         if ( a < 0 )
            a += 2*Math.PI;
         s[k] = Math.min( MLR_GF_SECTORS - 1, Math.floor( a*MLR_GF_SECTORS/(2*Math.PI) ) );
      }
      return { cx, cy, idx, r, s };
   }
   const rings = centres.map( c => RingIndex( c.x, c.y ) );
   // the z profile about a centre (ring index, or a centre function for
   // the sliding point of another surface) on a residual
   function Profile( res, wts, ring, centreAt, seedW, stride )
   {
      MLRHeartbeat();
      const zs = new Float64Array( radii.length );
      const As = new Float64Array( radii.length );
      const by = (stride > 1) ? stride : 1;
      for ( let k = 0; k < radii.length; k += by )
      {
         const R = radii[k];
         const c = (ring !== null) ? { x: ring.cx, y: ring.cy } : centreAt( R );
         if ( c === null )
            continue;
         const w = (seedW !== undefined) ? seedW( R ) : wSearch;
         const st = MLRGhostStepAt( G2, res, wts, { cx: c.x, cy: c.y, R, w },
                                    { band: Band( R, w ), passes: 1, ring } );
         zs[k] = st.z;
         As[k] = st.A;
      }
      return { zs, As };
   }
   function Peaks( prof, centreAt, label, out )
   {
      for ( let k = 0; k < radii.length; ++k )
      {
         const z = prof.zs[k];
         if ( !(z >= seedZ) || !(prof.As[k] > 0) )
            continue;
         // the largest z within half a band (the estimator's reach) or 4 %
         const peakWindow = Math.max( MLR_GF_PEAK_WINDOW*radii[k], 0.5*Band( radii[k], wSearch ) );
         let isPeak = true;
         for ( let j = 0; j < radii.length && isPeak; ++j )
            if ( j !== k && Math.abs( radii[j] - radii[k] ) <= peakWindow && prof.zs[j] > z )
               isPeak = false;
         if ( !isPeak )
            continue;
         const c = centreAt( radii[k] );
         out.push( { cx: c.x, cy: c.y, R: radii[k], z, A: prof.As[k], from: label, predicted: false } );
      }
   }
   const picked = [];
   const profileLog = [];

   // a component's unit image on the fit grid and its column on P.sel
   function UnitImage( g, c )
   {
      const R = (c < nc && g.Rc !== undefined) ? g.Rc[c] : g.R;
      const w = (c < nc && g.wc !== undefined) ? g.wc[c] : g.w;
      return MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R, edgeWidth: w, epsilon: g.epsilon,
                                            vanes: g.vanes, gradient: g.gradient || 0 }, {} );
   }
   function Column( img )
   {
      const col = new Float64Array( P.ns );
      for ( let t = 0; t < P.ns; ++t )
         col[t] = img[P.sel[t]];
      return col;
   }
   function ShapeColumn( g, c, shape )
   {
      const R = (c < nc && g.Rc !== undefined) ? g.Rc[c] : g.R;
      const w0 = (c < nc && g.wc !== undefined) ? g.wc[c] : g.w;
      if ( shape === "ring" )
      {
         const w = Math.max( w0, f );
         return Column( MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R: R + w, edgeWidth: Math.min( w0, w ),
                                                       epsilon: (R - w)/(R + w), vanes: null, gradient: 0 }, {} ) );
      }
      if ( shape === "filled" )
         return Column( MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R, edgeWidth: w0, epsilon: 0, vanes: null,
                                                       gradient: 0 }, {} ) );
      return Column( UnitImage( g, c ) );
   }
   function HeldColumns( held, c )
   {
      return held.map( g => SumAwareColumn( g, c ) );
   }
   // a held component's column in channel c; on the channel sum (c = nc)
   // the sum of its per-channel shapes weighted by its per-channel
   // amplitudes (the channels' radii and widths differ: Sirius R 350 px
   // with a 34 px rim, G and B 338 px, sharp), normalised to unit height
   function SumAwareColumn( g, c )
   {
      const shape = g.heldShape || "disc";
      if ( c < nc || nc === 1 || g.chanA === undefined || g.Rc === undefined )
         return ShapeColumn( g, c, shape );
      let total = 0;
      for ( let k = 0; k < nc; ++k )
         total += Math.max( 0, g.chanA[k] );
      if ( !(total > 0) )
         return ShapeColumn( g, c, shape );
      const col = new Float64Array( P.ns );
      for ( let k = 0; k < nc; ++k )
      {
         const a = Math.max( 0, g.chanA[k] )/total;
         if ( !(a > 0) )
            continue;
         const ck = ShapeColumn( g, k, shape );
         for ( let t = 0; t < P.ns; ++t )
            col[t] += a*ck[t];
      }
      return col;
   }

   // the component fit (design 7.13 stage A item 3), on the channel sum,
   // the components already kept held in the model
   const kept = [];
   const tried = [];
   const maskLog = [];
   function SurfaceOf( cand )
   {
      for ( const L of lattices )
         if ( Math.abs( cand.R/L.discRadius - 1 ) <= MLR_GF_OWN_DISC )
            return { surface: "lattice", lattice: L,
                     regions: [ { x: L.patternCentre.x, y: L.patternCentre.y,
                                  r: Math.max( ownBound*cand.R, MLR_GF_OWN_BOUND_PX/ls ) } ] };
      if ( lattices.length === 0 )
         return { surface: "star", lattice: null, regions: [ { x: sx, y: sy, r: starBound*cand.R } ] };
      const regions = [];
      for ( const L of lattices )
         regions.push( { x: L.patternCentre.x, y: L.patternCentre.y, r: otherBound*cand.R, kind: "pattern" } );
      for ( const sl of sliding )
         if ( Placed( cand.R ) )
         {
            const pe = PredictedPoint( sl, cand.R );
            regions.push( { x: pe.x, y: pe.y, r: otherBound*cand.R, kind: "predicted" } );
         }
      // a candidate found about a measured edge's centre outside these
      // regions keeps that centre as one more (design 7.13 item 2)
      if ( !regions.some( g => Math.hypot( cand.cx - g.x, cand.cy - g.y ) <= g.r ) )
         regions.push( { x: cand.cx, y: cand.cy, r: otherBound*cand.R, kind: cand.from } );
      return { surface: "other", lattice: null, regions };
   }
   function FitComponent( cand, heldList )
   {
      MLRHeartbeat();
      const heldBy = (heldList !== undefined) ? heldList : kept;
      const sur = SurfaceOf( cand );
      const g = {
         cand, surface: sur.surface, lattice: sur.lattice, regions: sur.regions,
         cx: cand.cx, cy: cand.cy, R: cand.R, w: (cand.w > 0) ? cand.w : Math.max( 2*f, 0.01*cand.R ),
         epsilon: pupilEpsilon, epsilonFrom: epsilonFrom0, vanes: null, vaneDepth: 0, gradient: 0,
         predicted: cand.predicted === true
      };
      const wMin = Math.max( 0.25, 0.25/ls );
      const wMax = maxEdgeWidth*cand.R;
      g.w = Math.min( g.w, wMax );
      const heldSum = HeldColumns( heldBy, nc );
      // the base weights, not robust ones: robust weights at a wrong start
      // discount the cells of the true edge, and the fit cannot leave it
      // (outliers are already out: suppressed blocks, stars, streaks)
      const start = Solve( P, nc, heldSum.concat( [ ShapeColumn( g, nc, "disc" ) ] ), P.baseW[nc], 0 );
      const nrm0 = start.nrm;
      const allCols0 = start.cols.concat( start.free );
      const j = start.ghostIndex + heldSum.length;
      const fitEps = pupilEpsilon > 0;
      // the radius within +/- 5 % (design 7.13), or half the search band
      // when that is wider: the ring-step peak is only known that well
      const rBound = Math.max( MLR_GF_RADIUS_BOUND*cand.R, 0.5*Band( cand.R, wSearch ) );
      function InBounds( s )
      {
         if ( !(Math.abs( s.R - cand.R ) <= rBound) )
            return false;
         if ( !(Math.abs( s.gradient ) <= MLR_GF_GRADIENT_MAX) )
            return false;
         if ( !(s.w >= wMin && s.w <= maxEdgeWidth*s.R) )
            return false;
         if ( shape === "ring" && !(s.w <= Math.max( 0.5*f, 0.01*cand.R )) )
            return false;
         if ( fitEps && !(Math.abs( s.epsilon - pupilEpsilon ) <= MLR_GF_EPSILON_BOUND) )
            return false;
         return g.regions.some( r => Math.hypot( s.cx - r.x, s.cy - r.y ) <= r.r );
      }
      let shape = "disc";
      function Rss( s )
      {
         if ( !InBounds( s ) )
            return Infinity;
         const col = ShapeColumn( Object.assign( {}, g, s ), nc, shape );
         return MLRGhostSolveNormal( MLRGhostReplaceColumn( nrm0, j, col, allCols0, P.data[nc], start.w, P.sel ) ).rss;
      }
      // starts: the candidate; for another surface the best of a 5 x 5 grid
      // over each search region (a simplex started 0.18 R from an edge does
      // not find it)
      // starts: the candidate at three edge widths (a sharp edge, the seed,
      // a soft one: a fit started wide can stay wide over two edges)
      let best = { cx: g.cx, cy: g.cy, R: g.R, w: g.w, epsilon: g.epsilon, gradient: 0 };
      let bestRss = Rss( best );
      const bandC = Band( cand.R, wSearch );
      for ( const R0 of [ cand.R - 0.25*bandC, cand.R, cand.R + 0.25*bandC ] )
         for ( const w0 of [ Math.max( wMin, 0.5*f ), Math.max( 2*f, 0.01*cand.R ), Math.min( wMax, 0.04*cand.R ) ] )
         {
            const s = { cx: g.cx, cy: g.cy, R: R0, w: w0, epsilon: g.epsilon, gradient: 0 };
            const v = Rss( s );
            if ( v < bestRss )
            {
               bestRss = v;
               best = s;
            }
         }
      if ( g.surface === "other" )
         for ( const r of g.regions )
            for ( let a = 0; a < centreGrid; ++a )
               for ( let b = 0; b < centreGrid; ++b )
               {
                  const fx = (centreGrid > 1) ? (2*a/(centreGrid - 1) - 1) : 0;
                  const fy = (centreGrid > 1) ? (2*b/(centreGrid - 1) - 1) : 0;
                  const s = { cx: r.x + 0.9*r.r*fx, cy: r.y + 0.9*r.r*fy, R: g.R, w: best.w, epsilon: g.epsilon, gradient: 0 };
                  const v = Rss( s );
                  if ( v < bestRss )
                  {
                     bestRss = v;
                     best = s;
                  }
               }
      // the radial gradient is a shape parameter of stage A (the removed
      // interior is set by the rule of stage C): without it a neighbouring
      // component's soft edge takes a rim-bright disc's excess
      const names = fitEps ? [ "cx", "cy", "R", "w", "epsilon", "gradient" ] : [ "cx", "cy", "R", "w", "gradient" ];
      const steps = names.map( nm => (nm === "cx" || nm === "cy") ? Math.max( 0.5*f, 0.004*g.R ) :
                                     ((nm === "R") ? Math.max( 0.25*f, 0.004*g.R ) :
                                      ((nm === "w") ? Math.max( 0.5*f, 0.01*g.R ) : ((nm === "gradient") ? 0.1 : 0.02))) );
      const x0 = names.map( nm => best[nm] );
      const Vec = u =>
      {
         const s = Object.assign( {}, best );
         for ( let k = 0; k < names.length; ++k )
            s[names[k]] = x0[k] + u[k]*steps[k];
         return s;
      };
      let evaluations = 0;
      // Nelder-Mead, restarted once from its result (a fresh simplex leaves
      // a valley the first one collapsed in)
      for ( let pass = 0; pass < 2; ++pass )
      {
         for ( let k = 0; k < names.length; ++k )
            x0[k] = best[names[k]];
         const nm = MLRNelderMeadMinimize( u => Rss( Vec( u ) ), new Float64Array( names.length ),
                                           { step: 1, maxEvaluations: Math.round( evalBudget/2 ), fTolerance: 1e-10, xTolerance: 1e-3 } );
         evaluations += nm.evaluations;
         const fitted = Vec( nm.x );
         const v = Rss( fitted );
         if ( v <= bestRss )
         {
            best = fitted;
            bestRss = v;
         }
      }
      shape = "disc";
      Object.assign( g, best );
      g.shapeGradient = g.gradient;
      if ( fitEps )
         g.epsilonFrom = epsilonFrom0 + "+fit";
      g.evaluations = evaluations;
      // per channel: the radius, then the edge width (design 7.13 item 3)
      g.Rc = new Float64Array( nc ).fill( g.R );
      g.wc = new Float64Array( nc ).fill( g.w );
      if ( nc > 1 )
         for ( let c = 0; c < nc; ++c )
         {
            const held = HeldColumns( heldBy, c );
            const s0 = Solve( P, c, held.concat( [ ShapeColumn( g, c, "disc" ) ] ), P.baseW[c], 0 );
            const jc = s0.ghostIndex + held.length;
            const all = s0.cols.concat( s0.free );
            const RssC = ( R, w ) =>
            {
               const gg = Object.assign( {}, g, { Rc: Float64Array.from( g.Rc ), wc: Float64Array.from( g.wc ) } );
               gg.Rc[c] = R;
               gg.wc[c] = w;
               return MLRGhostSolveNormal( MLRGhostReplaceColumn( s0.nrm, jc, ShapeColumn( gg, c, "disc" ), all, P.data[c],
                                                                  s0.w, P.sel ) ).rss;
            };
            const gr = MLRGoldenSectionMinimize( R => RssC( R, g.wc[c] ), g.R*(1 - MLR_GF_RADIUS_BOUND), g.R*(1 + MLR_GF_RADIUS_BOUND),
                                                 { tolerance: Math.max( 0.05, 0.0005*g.R ) } );
            g.Rc[c] = gr.x;
            const gw = MLRGoldenSectionMinimize( w => RssC( g.Rc[c], w ), wMin, maxEdgeWidth*g.Rc[c],
                                                 { tolerance: Math.max( 0.05, 0.002*g.R ) } );
            g.wc[c] = gw.x;
         }
      // the per-channel amplitudes (the weights of its column on the
      // channel sum when it is held)
      g.chanA = new Float64Array( nc );
      for ( let c = 0; c < nc; ++c )
      {
         const held = HeldColumns( heldBy, c );
         const sc = Solve( P, c, held.concat( [ ShapeColumn( g, c, "disc" ) ] ),
                           P.baseW[c], 0 );
         g.chanA[c] = Math.max( 0, sc.A( held.length ) );
      }
      // vane depth (design 7.13 item 5): 0 to 1, kept at 3 sigma (F >= 9)
      if ( g.epsilon > 0 && vaneAngles.length > 0 )
      {
         const s0 = Solve( P, nc, heldSum.concat( [ ShapeColumn( g, nc, "disc" ) ] ), P.baseW[nc], 0 );
         const all = s0.cols.concat( s0.free );
         const jc = s0.ghostIndex + heldSum.length;
         const RssV = d =>
         {
            const gg = Object.assign( {}, g, { vanes: (d > 0) ? MLRCopyVanes( { anglesDeg: vaneAngles, width: vaneWidth, depth: d,
                                                                              flank: 0, mode: "model", shift: vaneShift } ) : null } );
            return MLRGhostSolveNormal( MLRGhostReplaceColumn( s0.nrm, jc, ShapeColumn( gg, nc, "disc" ), all, P.data[nc],
                                                               s0.w, P.sel ) ).rss;
         };
         const r0 = RssV( 0 );
         const gd = MLRGoldenSectionMinimize( RssV, 0, 1, { tolerance: 0.02 } );
         const gain = (r0 - gd.fx)/Math.max( s0.sol.s2, 1e-300 );
         g.vaneGain = gain;
         if ( gain >= MLR_GF_F && gd.x > 0 )
         {
            g.vaneDepth = gd.x;
            g.vanes = MLRCopyVanes( { anglesDeg: vaneAngles, width: vaneWidth, depth: gd.x, flank: 0, mode: "model",
                                      shift: vaneShift } );
         }
      }
      return g;
   }
   // the shape tests (design 7.13 item 4) of component k of list, per
   // channel, on F of the summed RSS in units of the summed variance
   function ShapeTests( listNow )
   {
      const fits = [];
      for ( let c = 0; c < nc; ++c )
         fits.push( Solve( P, c, listNow.map( g => ShapeColumn( g, c, g.heldShape || "disc" ) ), null ) );
      let rss = 0;
      let s2 = 0;
      for ( const s of fits )
      {
         rss += s.sol.rss;
         s2 += s.sol.s2;
      }
      s2 = Math.max( s2, 1e-300 );
      function Variant( k, shape )
      {
         let v = 0;
         for ( let c = 0; c < nc; ++c )
         {
            const s = fits[c];
            const j = s.ghostIndex + k;
            const nrm = (shape === null) ? MLRGhostDropColumns( s.nrm, [ j ] ) :
                        MLRGhostReplaceColumn( s.nrm, j, ShapeColumn( listNow[k], c, shape ), s.cols.concat( s.free ), P.data[c],
                                               s.w, P.sel );
            v += MLRGhostSolveNormal( nrm ).rss;
         }
         return v;
      }
      for ( let k = 0; k < listNow.length; ++k )
      {
         const g = listNow[k];
         const own = g.heldShape || "disc";
         g.fNoneHeld = (Variant( k, null ) - rss)/s2;
         if ( own !== "disc" )
            continue;
         g.fNone = g.fNoneHeld;
         g.fRing = (Variant( k, "ring" ) - rss)/s2;
         g.fFilled = (g.epsilon > 0) ? (Variant( k, "filled" ) - rss)/s2 : NaN;
         g.jointA = new Float64Array( nc );
         for ( let c = 0; c < nc; ++c )
            g.jointA[c] = fits[c].A( k );
      }
      return fits;
   }

   // D353 (design 7.66): two discs of nearly one size, fitted together. One
   // after the other, the first spans both edges, and neither comes right.
   // As stage B does, in a band about their edges, with a smooth trend of its
   // own there and equal weights: over the whole region the halo's error
   // hides so small a difference. The start is one disc, each channel with a
   // radius and an edge of its own (one colour's edge can be much softer),
   // and beside it a second, at every radius of a range about pairAt; then in
   // turns the middles, which the channels share, the first's radius and edge
   // per channel, and the second's, one for all channels: it is the fainter.
   // The second keeps a narrow edge and lies where the geometry puts it,
   // else it takes up the halo's error. Both are kept: the
   // tests that follow say whether they are discs.
   function FitTogether()
   {
      const wMin = Math.max( 0.25, 0.25/ls );
      const R0 = pairAt.R;
      const near = Math.max( f, MLR_GF_PAIR_NEAR*R0 );
      const step = Math.max( 0.25*f, 0.015*R0 );
      const wOf = R => MLR_GF_PAIR_WIDTH*maxEdgeWidth*R;
      const mean = v => v.reduce( ( t, q ) => t + q, 0 )/nc;
      const w0 = Math.max( 0.5*f, 0.02*R0 );
      // the band's cells, their weights, and the columns of its trend
      let cells = null;
      let weights = null;
      let trend = null;
      const Band2 = ( cx, cy, from, to ) =>
      {
         const list = [];
         for ( let t = 0; t < P.ns; ++t )
         {
            const q = P.sel[t];
            const r = Math.hypot( G2.cxs[q] - cx, G2.cys[q] - cy );
            if ( r >= from && r <= to && P.noiseW[nc][q] > 0 )
               list.push( q );
         }
         cells = Int32Array.from( list );
         weights = Array.from( { length: nc }, () => new Float64Array( cells.length ).fill( 1 ) );
         trend = Array.from( { length: nc }, ( v, c ) =>
         {
            const cols = Array.from( { length: 6 }, () => new Float64Array( cells.length ) );
            const Rm = Math.sqrt( from*to );
            for ( let t = 0; t < cells.length; ++t )
            {
               const x = G2.cxs[cells[t]] - hx;
               const y = G2.cys[cells[t]] - hy;
               const r = Math.max( 1, Math.hypot( x, y ) );
               const u = Math.log( r/Rm );
               const h = Math.exp( P.powers[c]*u );
               cols[0][t] = h;
               cols[1][t] = h*u;
               cols[2][t] = h*u*u;
               cols[3][t] = h*u*u*u;
               cols[4][t] = x/Rm;
               cols[5][t] = y/Rm;
            }
            return cols;
         } );
      };
      const Disc = ( cx, cy, R, w ) =>
      {
         const img = MLRRenderGhostDisc( G2.tile, { cx, cy, R, edgeWidth: w, epsilon: 0, vanes: null, gradient: 0 }, {} );
         return Float64Array.from( cells, q => img[q] );
      };
      // the trend and the discs' columns to channel c: { rss, A (of the
      // discs), left (the residual, with full) }
      const Lsq = ( c, discsNow, full ) =>
      {
         const cols = trend[c].concat( discsNow );
         const M = cols.length;
         const A = new Float64Array( M*M );
         const y = new Float64Array( M );
         let yy = 0;
         for ( let t = 0; t < cells.length; ++t )
         {
            const w = weights[c][t];
            if ( !(w > 0) )
               continue;
            const v = P.data[c][cells[t]];
            yy += w*v*v;
            for ( let i = 0; i < M; ++i )
            {
               const e = w*cols[i][t];
               y[i] += e*v;
               for ( let k = i; k < M; ++k )
                  A[i*M + k] += e*cols[k][t];
            }
         }
         for ( let i = 0; i < M; ++i )
            for ( let k = 0; k < i; ++k )
               A[i*M + k] = A[k*M + i];
         MLRAddRidge( A, M, 1e-12 );
         const L = MLRCholesky( A, M );
         if ( L === null )
            return { rss: Infinity, A: discsNow.map( () => 0 ) };
         const x = MLRCholeskySolve( L, M, y );
         const out = { rss: Math.max( 0, yy - x.reduce( ( s, v, i ) => s + v*y[i], 0 ) ), A: Array.from( x.subarray( trend[c].length ) ) };
         if ( full === true )
            out.left = Float64Array.from( cells, ( q, t ) => P.data[c][q] - cols.reduce( ( s, v, i ) => s + v[t]*x[i], 0 ) );
         return out;
      };
      // the biweight of what a fit leaves; the variance it leaves
      const variance = new Float64Array( nc ).fill( 1 );
      const Weigh = Columns =>
      {
         for ( let c = 0; c < nc; ++c )
         {
            const left = Lsq( c, Columns( c ), true ).left;
            const scale = Math.max( 1e-30, MLR_MAD_TO_SIGMA*MLRMedian( Array.from( left, Math.abs ) ) );
            variance[c] = scale*scale;
            weights[c] = Float64Array.from( left, v => Math.pow( Math.max( 0, 1 - Math.pow( v/(MLR_BIWEIGHT_C*scale), 2 ) ), 2 ) );
         }
      };
      const Total = Columns =>
      {
         let t = 0;
         for ( let c = 0; c < nc; ++c )
            t += Lsq( c, Columns( c ) ).rss/variance[c];
         return t;
      };
      // the discs z ({ cx, cy, Rc, wc }, the smaller first; z[one] the one whose
      // channels each have a radius and an edge of their own) fitted in turns
      const Refine = ( z, one ) =>
      {
         const soft = (z.length > 1) ? 1 - one : -1;
         const at0 = z.map( e => Float64Array.from( e.Rc ) );
         const Now = c => z.map( e => Disc( e.cx, e.cy, e.Rc[c], e.wc[c] ) );
         const Fits = ( k, c, R, w, most ) => Math.abs( R - at0[k][c] ) <= near && (k !== one || Math.abs( R - mean( z[k].Rc ) ) <= MLR_GF_PAIR_SPREAD*R0) && R >= rLow && R <= rHigh && w >= wMin && w <= most &&
                                              (z.length < 2 || (z[1 - k].Rc[c] - R)*(1 - 2*k) >= near);
         const reach = Math.max( otherBound*R0, MLR_GF_OWN_BOUND_PX/ls );
         const by = Math.max( 0.25*f, 0.01*R0 );
         let total = Infinity;
         for ( let round = 0; round < MLR_GF_PAIR_ROUNDS; ++round )
         {
            MLRHeartbeat();
            Weigh( Now );
            // the middles; of two faces of one plate the offset from the star
            // grows with the radius
            const y0 = [];
            for ( const e of z )
               y0.push( e.cx, e.cy );
            const ratio = (soft >= 0) ? mean( z[1].Rc )/mean( z[0].Rc ) : 1;
            const m = MLRNelderMeadMinimize( u =>
            {
               const v = y0.map( ( q, k ) => q + u[k]*by );
               if ( Math.hypot( v[0] - pairAt.cx, v[1] - pairAt.cy ) > reach ||
                    (soft >= 0 && Math.hypot( v[2] - sx - (v[0] - sx)*ratio, v[3] - sy - (v[1] - sy)*ratio ) > MLR_GF_PAIR_MIDDLES*R0) )
                  return Infinity;
               return Total( c => z.map( ( e, k ) => Disc( v[2*k], v[2*k + 1], e.Rc[c], e.wc[c] ) ) );
            }, new Float64Array( y0.length ), { step: 1, maxEvaluations: 60*z.length, fTolerance: 1e-9, xTolerance: 0.01 } );
            z.forEach( ( e, k ) =>
            {
               e.cx = y0[2*k] + m.x[2*k]*by;
               e.cy = y0[2*k + 1] + m.x[2*k + 1]*by;
            } );
            // the first's radius and edge, each channel its own
            const e1 = z[one];
            let sum = 0;
            for ( let c = 0; c < nc; ++c )
            {
               const other = (soft >= 0) ? [ Disc( z[soft].cx, z[soft].cy, z[soft].Rc[c], z[soft].wc[c] ) ] : [];
               const n = MLRNelderMeadMinimize( u =>
               {
                  const R = e1.Rc[c] + u[0]*step;
                  const w = e1.wc[c] + u[1]*step;
                  return Fits( one, c, R, w, wOf( R ) ) ? Lsq( c, [ Disc( e1.cx, e1.cy, R, w ) ].concat( other ) ).rss/variance[c] : Infinity;
               }, new Float64Array( 2 ), { step: 1, maxEvaluations: 80, fTolerance: 1e-9, xTolerance: 0.01 } );
               e1.Rc[c] += n.x[0]*step;
               e1.wc[c] += n.x[1]*step;
               sum += n.fx;
            }
            // the second's, one for all channels: it is the fainter
            if ( soft >= 0 )
            {
               const e2 = z[soft];
               const others = Array.from( { length: nc }, ( v, c ) => Disc( e1.cx, e1.cy, e1.Rc[c], e1.wc[c] ) );
               const n = MLRNelderMeadMinimize( u =>
               {
                  const R = e2.Rc[0] + u[0]*step;
                  const w = e2.wc[0] + u[1]*step;
                  for ( let c = 0; c < nc; ++c )
                     if ( !Fits( soft, c, R, w, MLR_GF_PAIR_SOFT*R0 ) )
                        return Infinity;
                  const d = Disc( e2.cx, e2.cy, R, w );
                  return Total( c => [ d, others[c] ] );
               }, new Float64Array( 2 ), { step: 1, maxEvaluations: 80, fTolerance: 1e-9, xTolerance: 0.01 } );
               e2.Rc.fill( e2.Rc[0] + n.x[0]*step );
               e2.wc.fill( e2.wc[0] + n.x[1]*step );
               sum = n.fx;
            }
            if ( Math.abs( total - sum ) < 0.5 )
               break;
            total = sum;
         }
         notes.push( "fitted together: " + z.map( e => "R " + Array.from( e.Rc, q => q.toFixed( 2 ) ).join( "/" ) + " px, edge " +
                        Array.from( e.wc, q => q.toFixed( 2 ) ).join( "/" ) + " px, middle (" + (e.cx - sx).toFixed( 2 ) + ", " + (e.cy - sy).toFixed( 2 ) + ")" ).join( "; " ) );
      };
      // the start: one disc, each channel with a radius and an edge width of
      // its own; then beside it a second, at every radius of the range, the
      // first fitted again to each
      const list = [];
      for ( let R = MLR_GF_PAIR_FROM*R0; R <= MLR_GF_PAIR_TO*R0; R += step )
         list.push( R );
      const rLow = (MLR_GF_PAIR_FROM - 0.5*MLR_GF_PAIR_BAND)*R0;
      const rHigh = (MLR_GF_PAIR_TO + 0.5*MLR_GF_PAIR_BAND)*R0;
      Band2( pairAt.cx, pairAt.cy, (MLR_GF_PAIR_FROM - MLR_GF_PAIR_BAND)*R0, (MLR_GF_PAIR_TO + MLR_GF_PAIR_BAND)*R0 );
      let about = R0;
      let spread = Infinity;
      const One = ( c, R, w, other ) =>
      {
         const n = MLRNelderMeadMinimize( u =>
         {
            const r = R + u[0]*step;
            const v = w + u[1]*step;
            return (r >= rLow && r <= rHigh && Math.abs( r - about ) <= spread && v >= wMin && v <= wOf( r )) ?
                   Lsq( c, [ Disc( pairAt.cx, pairAt.cy, r, v ) ].concat( other ) ).rss/variance[c] : Infinity;
         }, new Float64Array( 2 ), { step: 1, maxEvaluations: 60, fTolerance: 1e-6, xTolerance: 0.05 } );
         return { R: R + n.x[0]*step, w: w + n.x[1]*step, rss: n.fx };
      };
      const wide = list.map( R => Disc( pairAt.cx, pairAt.cy, R, 2*w0 ) );
      const first = [];
      for ( let pass = 0; pass < 2; ++pass )
      {
         Weigh( c => (pass === 0) ? [] : [ Disc( pairAt.cx, pairAt.cy, first[c].R, first[c].w ) ] );
         // the clearest channel first; the others' radii near its own
         const starts = [];
         for ( let c = 0; c < nc; ++c )
         {
            const rss = wide.map( d => Lsq( c, [ d ] ).rss );
            starts.push( { c, rss, gain: (Lsq( c, [] ).rss - Math.min( ...rss ))/variance[c] } );
         }
         starts.sort( ( a, b ) => (b.gain - a.gain) || (a.c - b.c) );
         spread = Infinity;
         for ( const q of starts )
         {
            let top = -1;
            for ( let i = 0; i < list.length; ++i )
               if ( Math.abs( list[i] - about ) <= spread && (top < 0 || q.rss[i] < q.rss[top]) )
                  top = i;
            first[q.c] = One( q.c, (top < 0) ? about : list[top], 2*w0, [] );
            if ( spread === Infinity )
            {
               about = first[q.c].R;
               spread = MLR_GF_PAIR_SPREAD*about;
            }
         }
      }
      let best = null;
      for ( let k = 0; k < list.length; ++k )
      {
         MLRHeartbeat();
         const d = Disc( pairAt.cx, pairAt.cy, list[k], w0 );
         let rss = 0;
         const each = first.map( ( e, c ) =>
         {
            const q = One( c, e.R, e.w, [ d ] );
            q.A = Lsq( c, [ Disc( pairAt.cx, pairAt.cy, q.R, q.w ), d ] ).A;
            rss += q.rss;
            return q;
         } );
         const good = each.every( q => Math.abs( q.R - list[k] ) >= near && (q.R - list[k])*(each[0].R - list[k]) > 0 ) &&
                      each.some( q => q.A[0] > 0 && q.A[1] > 0 );
         if ( good && (best === null || rss < best.rss) )
            best = { rss, k, each };
      }
      const z = [];
      let one = 0;
      if ( best !== null )
      {
         z.push( { cx: pairAt.cx, cy: pairAt.cy, Rc: Float64Array.from( best.each, q => q.R ), wc: Float64Array.from( best.each, q => q.w ) } );
         z.push( { cx: pairAt.cx, cy: pairAt.cy, Rc: new Float64Array( nc ).fill( list[best.k] ), wc: new Float64Array( nc ).fill( w0 ) } );
         // the second's middle where the first's puts it
         const ratio = mean( z[1].Rc )/mean( z[0].Rc );
         z[1].cx = sx + (z[0].cx - sx)*ratio;
         z[1].cy = sy + (z[0].cy - sy)*ratio;
         if ( z[0].Rc[0] > z[1].Rc[0] )
         {
            z.reverse();
            one = 1;
         }
         Refine( z, one );
      }
      // both bright, all channels together, else the first alone
      const Light = k => Array.from( { length: nc }, ( v, c ) => Lsq( c, z.map( e => Disc( e.cx, e.cy, e.Rc[c], e.wc[c] ) ) ).A[k] ).reduce( ( t, A ) => t + A, 0 );
      if ( best === null || !(Light( 0 ) > 0 && Light( 1 ) > 0) )
      {
         z.length = 0;
         z.push( { cx: pairAt.cx, cy: pairAt.cy, Rc: Float64Array.from( first, q => q.R ), wc: Float64Array.from( first, q => q.w ) } );
         Refine( z, 0 );
         if ( !(Light( 0 ) > 0) )
            return;
      }
      for ( const e of z )
      {
         const cand = MarkPredicted( { cx: e.cx, cy: e.cy, R: e.Rc.reduce( ( a, q ) => a + q, 0 )/nc, z: NaN, A: NaN, from: "pair", predicted: false } );
         const sur = SurfaceOf( cand );
         const g = { cand, surface: sur.surface, lattice: sur.lattice, regions: sur.regions, cx: e.cx, cy: e.cy, R: cand.R,
                     w: e.wc.reduce( ( a, q ) => a + q, 0 )/nc, epsilon: 0, epsilonFrom: epsilonFrom0, vanes: null, vaneDepth: 0, gradient: 0, shapeGradient: 0,
                     predicted: cand.predicted === true, Rc: e.Rc, wc: e.wc, chanA: new Float64Array( nc ), pair: true };
         picked.push( cand );
         kept.push( g );
         tried.push( g );
      }
      for ( let c = 0; c < nc; ++c )
      {
         const q = Solve( P, c, kept.map( g => ShapeColumn( g, c, "disc" ) ), P.baseW[c], 0 );
         kept.forEach( ( g, k ) =>
         {
            g.chanA[c] = Math.max( 0, q.A( k ) );
         } );
      }
   }

   // matching pursuit (design 7.13 stage A items 2 and 3): the residual of
   // the smooth model with the components kept so far, its ring-step
   // profiles, the strongest new peak fitted as a component and held; at
   // most six candidates
   function Residual()
   {
      const held = HeldColumns( kept, nc );
      const s = Solve( P, nc, held, null );
      const res = new Float64Array( G2.n );
      const wts = new Float64Array( G2.n );
      for ( let t = 0; t < P.ns; ++t )
      {
         const q = P.sel[t];
         let m = 0;
         for ( let a = 0; a < s.cols.length; ++a )
            m += s.cols[a][t]*s.sol.x[a];
         for ( let k = 0; k < s.free.length; ++k )
            m += s.free[k][t]*s.sol.p[k];
         res[q] = P.data[nc][q] - m;
         wts[q] = (s.w[q] > 0) ? P.noiseW[nc][q] : 0;
      }
      return { res, wts };
   }
   // leaves the band of a circle out of every fit (all channels)
   function MaskCircle( cx, cy, R, half )
   {
      maskLog.push( { cx, cy, R, half } );
      for ( let t = 0; t < P.ns; ++t )
      {
         const q = P.sel[t];
         if ( Math.abs( Math.hypot( G2.cxs[q] - cx, G2.cys[q] - cy ) - R ) <= half )
            for ( let c = 0; c <= nc; ++c )
            {
               P.baseW[c][q] = 0;
               P.noiseW[c][q] = 0;
            }
      }
   }
   function Explained( c )
   {
      for ( const o of picked )
         if ( Math.abs( c.R/o.R - 1 ) <= MLR_GF_PREDICTED_TOLERANCE &&
              Math.hypot( c.cx - o.cx, c.cy - o.cy ) <= Math.max( otherBound*c.R, MLR_GF_OWN_BOUND_PX/ls ) )
            return true;
      for ( const g of tried )
         if ( Math.abs( c.R/g.R - 1 ) <= MLR_GF_PREDICTED_TOLERANCE &&
              Math.hypot( c.cx - g.cx, c.cy - g.cy ) <= Math.max( otherBound*c.R, MLR_GF_OWN_BOUND_PX/ls ) )
            return true;
      return false;
   }
   function MarkPredicted( c )
   {
      for ( const L of lattices )
         if ( Math.abs( c.R/L.discRadius - 1 ) <= MLR_GF_PREDICTED_TOLERANCE &&
              Math.hypot( c.cx - L.patternCentre.x, c.cy - L.patternCentre.y ) <=
              Math.max( ownBound*c.R, MLR_GF_OWN_BOUND_PX/ls ) )
         {
            c.predicted = true;
            c.lattice = L;
         }
      return c;
   }
   function Consider( cand )
   {
      MLRHeartbeat();
      picked.push( cand );
      const g = FitComponent( cand );
      tried.push( g );
      for ( const L of lattices )
         if ( Math.abs( g.R/L.discRadius - 1 ) <= MLR_GF_PREDICTED_TOLERANCE && g.surface === "lattice" )
            g.predicted = true;
      if ( kept.some( k => Math.abs( g.R/k.R - 1 ) <= 0.02 && Math.hypot( g.cx - k.cx, g.cy - k.cy ) <= 0.5*ownBound*g.R + 2*f ) )
      {
         g.duplicate = true;
         return;
      }
      ShapeTests( kept.concat( [ g ] ) );
      // held in the model for the next candidates when it explains light as
      // a disc; light that a ring explains as well (design 7.13 test 2: a
      // ring, not a disc; the Sirius rings) stays, and its band is left out
      // of the fit (M9's rule for measured edges that are not discs)
      if ( g.fNone >= MLR_GF_F && g.fRing >= MLR_GF_F )
         kept.push( g );
      else
      {
         // the step the search found there is not a disc: its band about the
         // candidate's own circle (the step peak lies within half a band of
         // the edge) is left out
         g.ringLike = Math.max( g.fNone, g.fNone - g.fRing ) >= MLR_GF_F;
      }
   }
   if ( pairAt !== null )
      FitTogether();
   const gridPeaks = [];
   let firstPeaks = [];
   for ( let iter = 0; iter < ((heldFit !== null) ? 0 : MLR_GF_CANDIDATES); ++iter )
   {
      const rw = Residual();
      const peaks = [];
      for ( let i = 0; i < centres.length; ++i )
         Peaks( Profile( rw.res, rw.wts, rings[i], null ), () => ( { x: centres[i].x, y: centres[i].y } ), centres[i].kind, peaks );
      for ( const sl of sliding )
      {
         const at = R => (Placed( R ) && Math.abs( R/sl.D - 1 ) > MLR_GF_OWN_DISC) ? PredictedPoint( sl, R ) : null;
         Peaks( Profile( rw.res, rw.wts, null, at ), at, "predicted", peaks );
      }
      // another surface (revision 8.1): its zero order can lie up to 0.20 R
      // from the pattern centre and from the predicted point, where a
      // profile about either smears its edge; in the first round the
      // profiles are also taken about a 5 x 5 grid over each region (every
      // second radius, a seed width of 2 % of the radius)
      if ( iter === 0 && centreGrid > 1 )
         for ( const L of lattices )
         {
            const sl = sliding.find( v => v.L === L ) || null;
            const bases = [ R => ( { x: L.patternCentre.x, y: L.patternCentre.y } ) ];
            if ( sl !== null )
               bases.push( R => Placed( R ) ? PredictedPoint( sl, R ) : null );
            for ( const base of bases )
               for ( let a = 0; a < centreGrid; ++a )
                  for ( let b = 0; b < centreGrid; ++b )
                  {
                     const fx = 0.9*otherBound*(2*a/(centreGrid - 1) - 1);
                     const fy = 0.9*otherBound*(2*b/(centreGrid - 1) - 1);
                     if ( fx === 0 && fy === 0 )
                        continue;
                     const at = R =>
                     {
                        if ( Math.abs( R/L.discRadius - 1 ) <= MLR_GF_OWN_DISC )
                           return null;
                        const c0 = base( R );
                        return (c0 === null) ? null : { x: c0.x + fx*R, y: c0.y + fy*R };
                     };
                     Peaks( Profile( rw.res, rw.wts, null, at, R => Math.max( f, 0.02*R ), 2 ), at, "grid", gridPeaks );
                  }
         }
      // the grid's peaks of the first round stay candidates in the later
      // ones (their z is the first round's)
      for ( const g of gridPeaks )
         peaks.push( g );
      const fresh = peaks.filter( c => !Explained( c ) ).sort( ( a, b ) => (b.z - a.z) || (a.R - b.R) );
      profileLog.push( fresh.slice( 0, 8 ).map( c => ( { R: c.R, z: c.z, from: c.from } ) ) );
      if ( iter === 0 )
         firstPeaks = fresh.map( c => ( { cx: c.cx, cy: c.cy, R: c.R, z: c.z } ) );
      if ( fresh.length === 0 )
         break;
      Consider( MarkPredicted( fresh[0] ) );
   }
   // the disc radius of each accepted lattice: a candidate without a
   // search (that surface's own zero order is the likeliest ghost)
   for ( const L of ((heldFit !== null) ? [] : lattices) )
   {
      const cand = { cx: L.patternCentre.x, cy: L.patternCentre.y, R: L.discRadius, z: NaN, A: NaN, from: "lattice",
                     predicted: true, lattice: L };
      if ( Explained( cand ) )
      {
         for ( const g of tried )
            if ( Math.abs( g.R/L.discRadius - 1 ) <= MLR_GF_PREDICTED_TOLERANCE && g.surface === "lattice" )
               g.predicted = true;
         continue;
      }
      Consider( cand );
   }
   // the measured edges of design 7.5 that no kept disc explains, tested at
   // their own (precise) geometry as M9 did: a ring is left out of the fit
   // (its band of +/- 2 edge widths masked), a disc the search missed
   // becomes a candidate
   for ( const e of ((useEdges && heldFit === null) ? allEdges : []).concat( seedEdges ) )
   {
      if ( !(e.R0 > 0) )
         continue;
      if ( kept.some( g => Math.abs( e.R0/g.R - 1 ) <= MLR_GF_PREDICTED_TOLERANCE &&
                           Math.hypot( e.cx - g.cx, e.cy - g.cy ) <= Math.max( otherBound*g.R, MLR_GF_OWN_BOUND_PX/ls ) ) )
         continue;
      let w = 0;
      for ( const v of (e.edgeWidth || []) )
         if ( v > w )
            w = v;
      w = Math.max( w, 0.25 );
      const ge = { cx: e.cx, cy: e.cy, R: e.R0, w, epsilon: 0, vanes: null, gradient: 0, Rc: new Float64Array( nc ),
                   wc: new Float64Array( nc ) };
      for ( let c = 0; c < nc; ++c )
      {
         const pc = (e.perChannel !== undefined) ? e.perChannel[c] : undefined;
         ge.Rc[c] = (pc !== undefined && pc.counted && pc.R0 > 0) ? pc.R0 : e.R0;
         const wcv = (e.edgeWidth !== undefined) ? e.edgeWidth[c] : 0;
         ge.wc[c] = (wcv > 0) ? wcv : w;
      }
      ShapeTests( kept.concat( [ ge ] ) );
      if ( ge.fNone >= MLR_GF_F && ge.fRing >= MLR_GF_F )
         Consider( MarkPredicted( { cx: e.cx, cy: e.cy, R: e.R0, w, z: e.z, A: NaN, from: (e.fromProfile === true) ? "profile" : "edge7.5",
                                    predicted: false } ) );
      else if ( Math.max( ge.fNone, ge.fNone - ge.fRing ) >= MLR_GF_F )
         MaskCircle( e.cx, e.cy, e.R0, Math.max( MLR_GF_BAND_WIDTHS*w, f ) );
   }
   // prune: a component that the later ones made redundant (no longer
   // F >= 9 against none, or the same circle as a stronger one within its
   // edge width) leaves the model, the weakest first, until all stand
   function Prune()
   {
      for ( ;; )
      {
         if ( kept.length === 0 )
            break;
         ShapeTests( kept );
         let worst = null;
         for ( const g of kept )
         {
            const twin = kept.some( o => o !== g && o.fNoneHeld > g.fNoneHeld &&
                                         Math.abs( o.R - g.R ) <= Math.max( 0.02*g.R, f, 0.5*Math.min( g.w, o.w ) ) &&
                                         Math.hypot( o.cx - g.cx, o.cy - g.cy ) <= Math.max( ownBound*g.R, MLR_GF_OWN_BOUND_PX/ls, 2*f ) );
            if ( (g.fNoneHeld < MLR_GF_F || twin) && (worst === null || g.fNoneHeld < worst.fNoneHeld) )
               worst = g;
         }
         if ( worst === null )
            break;
         worst.pruned = true;
         kept.splice( kept.indexOf( worst ), 1 );
      }
   }
   // the held components of an earlier fit, as they were, with the bands
   // that fit left out (MLRRefitHeld(): the search above did not run)
   if ( heldFit !== null )
   {
      for ( const m of (heldFit.masked || []) )
         MaskCircle( m.cx, m.cy, m.R, m.half );
      for ( const h of heldFit.components )
      {
         const g = MLRGhostHeldComponent( h, nc );
         kept.push( g );
         tried.push( g );
      }
   }
   if ( heldFit === null )
      Prune();
   // backfitting: each kept disc refitted once with the others held (a
   // component fitted before its neighbour was found spans both)
   for ( let i = 0; i < ((heldFit !== null) ? 0 : kept.length); ++i )
   {
      const g = kept[i];
      if ( (g.heldShape || "disc") !== "disc" || g.pair === true )
         continue;
      const others = kept.filter( o => o !== g );
      const again = FitComponent( { cx: g.cx, cy: g.cy, R: g.R, w: g.w, z: g.cand.z, from: g.cand.from,
                                    predicted: g.predicted }, others );
      again.cand = g.cand;
      again.predicted = g.predicted;
      kept[i] = again;
      tried[tried.indexOf( g )] = again;
   }
   // the backfit can bring two components onto one circle
   if ( heldFit === null )
      Prune();
   if ( centreSetAside && heldFit === null )
      for ( const g of kept.filter( o => o.surface === "lattice" ) )
      {
         g.pruned = true;
         kept.splice( kept.indexOf( g ), 1 );
      }

   // M11m (design 7.31, D182): each lattice's own zero order, the kept disc
   // of its surface nearest its disc radius
   for ( const L of lattices )
   {
      let own = null;
      const off = g => Math.abs( g.R/L.discRadius - 1 );
      for ( const g of kept )
         if ( (g.heldShape || "disc") === "disc" && g.surface === "lattice" && off( g ) <= MLR_GF_OWN_DISC &&
              (own === null || off( g ) < off( own )) )
            own = g;
      if ( own !== null )
         own.ownZero = true;
   }
   // M11r (D242, D244): the kept disc that the drawn ghost names (within
   // 0.25 of its radius and 20 % in radius), else the ghost as drawn: its
   // middle, radius and hole, the lattice's edge width and vanes; the
   // lattice's own zero order when its radius is within 10 % of the disc's
   if ( drawnGhost !== null && heldFit === null && drawnGhost.R > 0 )
   {
      // (the nearest radius; a ghost that no measured edge matched names
      // the pattern's own zero order first)
      let match = null;
      const off = g => Math.abs( g.R/drawnGhost.R - 1 );
      const ownFirst = drawnGhost.matched !== true;
      const better = ( g, h ) => (ownFirst && (g.ownZero === true) !== (h.ownZero === true)) ? g.ownZero === true : off( g ) < off( h );
      for ( const g of kept )
         if ( (g.heldShape || "disc") === "disc" && off( g ) <= MLR_GF_DRAWN_RADIUS &&
              Math.hypot( g.cx - drawnGhost.cx, g.cy - drawnGhost.cy ) <= MLR_GF_DRAWN_CENTRE*drawnGhost.R &&
              (match === null || better( g, match )) )
            match = g;
      if ( match !== null )
         match.drawnGhost = true;
      else
      {
         const R = drawnGhost.R;
         const L = lattice0;
         const w = Math.min( Math.max( (L !== null && L.edgeWidth > 0) ? L.edgeWidth : Math.max( 2*f, 0.01*R ),
                                       Math.max( 0.25, 0.25/ls ) ), maxEdgeWidth*R );
         const eps = (drawnGhost.hole > 0 && drawnGhost.hole < R) ? drawnGhost.hole/R : 0;
         const hasVanes = eps > 0 && L !== null && L.vanes !== null && L.vanes !== undefined && L.vanes.anglesDeg !== undefined &&
                          L.vanes.anglesDeg.length > 0;
         const own = L !== null && L.discRadius > 0 && Math.abs( R/L.discRadius - 1 ) <= MLR_GF_OWN_DISC &&
                     !kept.some( g => g.ownZero === true );
         const drawnDisc = {
            cand: { cx: drawnGhost.cx, cy: drawnGhost.cy, R, z: NaN, from: "drawn", predicted: true },
            surface: own ? "lattice" : "other", lattice: L, regions: [],
            cx: drawnGhost.cx, cy: drawnGhost.cy, R, w, Rc: new Float64Array( nc ).fill( R ), wc: new Float64Array( nc ).fill( w ),
            epsilon: eps, epsilonFrom: "drawn", vanes: hasVanes ? MLRCopyVanes( L.vanes ) : null, vaneDepth: 0,
            gradient: 0, predicted: true, fallback: true, drawnGhost: true
         };
         if ( own )
            drawnDisc.ownZero = true;
         kept.push( drawnDisc );
         tried.push( drawnDisc );
      }
   }
   // D184: with "own" forced and no such disc, the lattice's own disc at the
   // pattern's middle (radius, hole, edge width and vanes the lattice's), a
   // component of the joint fit from here: its two steps by stage B, its
   // gradient by stage C's rule
   let fallback = null;
   if ( forcedOwn && centreFallback && heldFit === null && lattice0 !== null && lattice0.discRadius > 0 &&
        !kept.some( g => g.ownZero === true ) )
   {
      const R = lattice0.discRadius;
      const w = Math.min( Math.max( (lattice0.edgeWidth > 0) ? lattice0.edgeWidth : Math.max( 2*f, 0.01*R ),
                                    Math.max( 0.25, 0.25/ls ) ), maxEdgeWidth*R );
      const eps = (lattice0.epsilon > 0) ? lattice0.epsilon : 0;
      const hasVanes = eps > 0 && lattice0.vanes !== null && lattice0.vanes !== undefined &&
                       lattice0.vanes.anglesDeg !== undefined && lattice0.vanes.anglesDeg.length > 0;
      const cx = lattice0.patternCentre.x;
      const cy = lattice0.patternCentre.y;
      fallback = {
         cand: { cx, cy, R, z: NaN, from: "lattice", predicted: true }, surface: "lattice", lattice: lattice0, regions: [],
         cx, cy, R, w, Rc: new Float64Array( nc ).fill( R ), wc: new Float64Array( nc ).fill( w ),
         epsilon: eps, epsilonFrom: "lattice", vanes: hasVanes ? MLRCopyVanes( lattice0.vanes ) : null, vaneDepth: 0,
         gradient: 0, predicted: true, fallback: true, ownZero: true
      };
      kept.push( fallback );
      tried.push( fallback );
   }
   if ( kept.length > 0 )
      ShapeTests( kept );
   const list = picked;
   let rMaxE = 0;
   for ( const g of kept )
      rMaxE = Math.max( rMaxE, g.R + Math.hypot( g.cx - hx, g.cy - hy ) );
   const searchReport = { factor: f, radii: radii.length, centres: centres.map( c => ( { x: c.x, y: c.y, kind: c.kind } ) ),
                          sliding: sliding.length, rounds: profileLog,
                          candidates: list.map( c => ( { R: c.R, cx: c.cx, cy: c.cy, z: c.z, from: c.from,
                                                         predicted: c.predicted } ) ) };


   // the joint fit of every kept component, per channel (stage A's
   // amplitudes: a diagnostic, interiorRatio)
   const discs = kept.filter( g => (g.heldShape || "disc") === "disc" );
   const jointFits = ShapeTests( kept );

   // ------------------------------------------------- stage B: the edge step
   const smooth = [];
   const images = [];
   for ( let c = 0; c < nc; ++c )
   {
      smooth.push( SmoothOnGrid( P, c, jointFits[c] ) );
      images.push( kept.map( g => ((g.heldShape || "disc") === "ring") ?
                                  MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R: g.Rc[c] + Math.max( g.wc[c], f ),
                                                                 edgeWidth: Math.min( g.wc[c], Math.max( g.wc[c], f ) ),
                                                                 epsilon: (g.Rc[c] - Math.max( g.wc[c], f ))/(g.Rc[c] + Math.max( g.wc[c], f )),
                                                                 vanes: null, gradient: 0 }, {} ) :
                                  UnitImage( g, c ) ) );
   }
   for ( const g of discs )
   {
      const k = kept.indexOf( g );
      g.edgeStep = new Float64Array( nc );
      g.edgeSigma = new Float64Array( nc );
      g.edgeZ = new Float64Array( nc );
      g.holeStep = new Float64Array( nc );
      g.holeSigma = new Float64Array( nc ).fill( Infinity );
      g.holeZ = new Float64Array( nc );
      for ( let c = 0; c < nc; ++c )
      {
         const values = new Float64Array( G2.n );
         for ( let t = 0; t < P.ns; ++t )
         {
            const q = P.sel[t];
            values[q] = P.data[c][q] - smooth[c][q];
         }
         // the weights of the joint fit, without the component's own vane
         // strips (design 7.13 stage B: left out)
         const wts = LocalWeights( P, c, jointFits[c].w );
         if ( g.vanes !== null && g.vanes.assumed !== true )
         {
            const plain = UnitImage( Object.assign( {}, g, { vanes: null } ), c );
            for ( let q = 0; q < G2.n; ++q )
               if ( plain[q] > 0 && images[c][k][q] < 0.999*plain[q] )
                  wts[q] = 0;
         }
         const extra = [];
         for ( let o = 0; o < kept.length; ++o )
            if ( o !== k )
               extra.push( images[c][o] );
         const R = g.Rc[c];
         const w = g.wc[c];
         const filled = MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R, edgeWidth: w, epsilon: 0, vanes: null,
                                                       gradient: 0 }, {} );
         const outer = MLRGhostStepAt( G2, values, wts, { cx: g.cx, cy: g.cy, R, w },
                                       { band: Math.max( MLR_GF_BAND_EDGE_WIDTHS*w, MLR_GF_BAND_FRACTION*R, MLR_GF_BAND_BLOCKS*f ),
                                         column: filled, extra, passes: MLR_GF_IRLS_PASSES } );
         g.edgeStep[c] = outer.A;
         g.edgeSigma[c] = outer.sigma;
         g.edgeZ[c] = outer.z;
         if ( g.epsilon > 0 )
         {
            const Rh = g.epsilon*R;
            const annulus = MLRRenderGhostDisc( G2.tile, { cx: g.cx, cy: g.cy, R, edgeWidth: w, epsilon: g.epsilon, vanes: null,
                                                           gradient: 0 }, {} );
            const hole = MLRGhostStepAt( G2, values, wts, { cx: g.cx, cy: g.cy, R: Rh, w },
                                         { band: Math.min( Math.max( MLR_GF_BAND_EDGE_WIDTHS*w, MLR_GF_BAND_FRACTION*Rh,
                                                                     MLR_GF_BAND_BLOCKS*f ), 0.5*(R - Rh), 0.8*Rh ),
                                           column: annulus, extra, polarity: -1, passes: MLR_GF_IRLS_PASSES } );
            g.holeStep[c] = hole.A;
            g.holeSigma[c] = hole.sigma;
            g.holeZ[c] = hole.z;
         }
      }
      let ref = 0;
      for ( let c = 1; c < nc; ++c )
         if ( g.edgeZ[c] > g.edgeZ[ref] )
            ref = c;
      g.ref = ref;
      g.holeConfirmed = g.epsilon > 0 && g.holeZ[ref] >= MLR_GF_HOLE_Z && g.holeStep[ref] > 0;
      g.interiorRatio = new Float64Array( nc );
      for ( let c = 0; c < nc; ++c )
         g.interiorRatio[c] = (g.edgeStep[c] > 0) ? g.jointA[c]/g.edgeStep[c] : NaN;
      // M11m (D184): the fallback is removed without the box from 3 sigma
      if ( g.fallback === true )
         g.centreState = (g.edgeZ[ref] >= centreMinZ && g.edgeStep[ref] > 0) ? "fallback" : "faint";
   }

   // ------------------------------------------------ stage C: the interior
   // (the rule of design 4.6): the rim level is the edge step; a gradient
   // only from two measured ends, or towards a fainter centre at F >= 9
   function LevelChannels( g )
   {
      const use = new Array( nc ).fill( false );
      for ( let c = 0; c < nc; ++c )
         use[c] = g.edgeStep[c] > 0 && (c === g.ref || g.edgeZ[c] >= channelZ);
      return use;
   }
   for ( const g of discs )
   {
      g.shapeGradient = g.gradient;
      g.gradient = 0;
      g.gradientFrom = "uniform";
      const use = LevelChannels( g );
      if ( g.fallback === true )
      {
         // M11m (D184): the two edges' steps give the rim level and the
         // gradient, a negative step as 0; a faint one is drawn flat
         const Ae = Math.max( 0, g.edgeStep[g.ref] );
         const Ah = (g.epsilon > 0) ? Math.max( 0, g.holeStep[g.ref] ) : Ae;
         if ( g.centreState !== "faint" && Ae + Ah > 0 )
            g.gradient = Math.max( -MLR_GF_GRADIENT_MAX, Math.min( MLR_GF_GRADIENT_MAX, 2*(Ae - Ah)/(Ae + Ah) ) );
         g.gradientFrom = "edges";
      }
      else if ( g.holeConfirmed )
      {
         const Ae = g.edgeStep[g.ref];
         const Ah = g.holeStep[g.ref];
         g.gradient = Math.max( -MLR_GF_GRADIENT_MAX, Math.min( MLR_GF_GRADIENT_MAX, 2*(Ae - Ah)/(Ae + Ah) ) );
         g.gradientFrom = "edges";
      }
      else if ( fitGradient )
      {
         // with the rim level held: the component subtracted at A_edge, the
         // smooth model and the other components re-solved
         const others = kept.filter( o => o !== g );
         const Rss = gR =>
         {
            let rss = 0;
            for ( let c = 0; c < nc; ++c )
            {
               if ( !use[c] )
                  continue;
               const img = UnitImage( Object.assign( {}, g, { gradient: gR } ), c );
               const scale = g.edgeStep[c]/(1 + gR/2);
               const saved = P.data[c];
               const y = Float64Array.from( saved );
               for ( let t = 0; t < P.ns; ++t )
                  y[P.sel[t]] -= scale*img[P.sel[t]];
               P.data[c] = y;
               rss += Solve( P, c, HeldColumns( others, c ), jointFits[c].w, 0 ).sol.rss;
               P.data[c] = saved;
            }
            return rss;
         };
         let s2 = 0;
         for ( let c = 0; c < nc; ++c )
            if ( use[c] )
               s2 += jointFits[c].sol.s2;
         if ( s2 > 0 )
         {
            const r0 = Rss( 0 );
            const gs = MLRGoldenSectionMinimize( Rss, 0, MLR_GF_GRADIENT_MAX, { tolerance: 0.02 } );
            g.gradientGain = (r0 - gs.fx)/s2;
            if ( g.gradientGain >= MLR_GF_F && gs.x > 0 )
            {
               g.gradient = gs.x;
               g.gradientFrom = "fainterCentre";
            }
         }
      }
      g.amplitude = new Float64Array( nc );
      g.amplitudeSigma = new Float64Array( nc );
      for ( let c = 0; c < nc; ++c )
      {
         g.amplitude[c] = use[c] ? g.edgeStep[c]/(1 + g.gradient/2) : 0;
         g.amplitudeSigma[c] = g.edgeSigma[c]/(1 + g.gradient/2);
      }
   }

   // ----------------------------------------------------------- the tests
   // test 1 (an edge), 2 (a disc), 3 (channels)
   for ( const g of discs )
   {
      const thr = g.predicted ? edgeZPredicted : edgeZ;
      g.arc = MLRGhostArcInFrame( g.cx, g.cy, g.R, width, height );
      let wRef = g.wc[g.ref];
      // a width at the bound (within 5 %) is an edge wider than the bound
      g.test1 = g.edgeZ[g.ref] >= thr && g.edgeStep[g.ref] > 0 && wRef < 0.95*maxEdgeWidth*g.Rc[g.ref] &&
                g.arc >= MLR_GF_MIN_ARC_DEG;
      g.shape = (g.epsilon > 0) ? "annulus" : "disc";
      g.test2 = g.fNone >= MLR_GF_F && g.fRing >= MLR_GF_F &&
                (!(g.epsilon > 0) || g.holeConfirmed || g.fFilled >= MLR_GF_F);
      g.channelAccepted = LevelChannels( g );
      g.test3 = g.channelAccepted.some( v => v );
   }
   // the removable components at their levels, the smooth model again with
   // them held (the floor's H, design 7.13 stage C)
   function GhostModel( listNow, c )
   {
      const out = new Float64Array( G2.n );
      for ( const g of listNow )
      {
         if ( !(g.amplitude[c] > 0) )
            continue;
         const img = UnitImage( g, c );
         for ( let q = 0; q < G2.n; ++q )
            out[q] += g.amplitude[c]*img[q];
      }
      return out;
   }
   function FinalSmooth( removable )
   {
      const res = [];
      for ( let c = 0; c < nc; ++c )
      {
         const model = GhostModel( removable, c );
         const saved = P.data[c];
         const y = Float64Array.from( saved );
         for ( let q = 0; q < G2.n; ++q )
            y[q] -= model[q];
         P.data[c] = y;
         const others = kept.filter( g => !removable.includes( g ) );
         const s = Solve( P, c, HeldColumns( others, c ), null );
         P.data[c] = saved;
         res.push( { s, model } );
      }
      return res;
   }
   // test 4: flat both ways, at full resolution (the 1-D step before and
   // after, every removable component of the channel subtracted)
   function Flatness( g, removable )
   {
      const out = [];
      let wMaxC = 0;
      for ( let c = 0; c < nc; ++c )
         wMaxC = Math.max( wMaxC, g.wc[c] );
      const half = g.R*(1 + MLR_GF_RADIUS_BOUND) + 2*Math.max( MLR_GHOST_BAND/ls, MLR_GHOST_BAND_PER_WIDTH*wMaxC ) + 8;
      const fx0 = Math.max( 0, Math.floor( g.cx - half ) );
      const fy0 = Math.max( 0, Math.floor( g.cy - half ) );
      const fx1 = Math.min( width, Math.ceil( g.cx + half + 1 ) );
      const fy1 = Math.min( height, Math.ceil( g.cy + half + 1 ) );
      const fw = fx1 - fx0;
      const fh = fy1 - fy0;
      const ftile = MLRNewTile( fx0, fy0, fw, fh, 1 );
      const trend = { x: hx - fx0, y: hy - fy0 };
      for ( let c = 0; c < nc; ++c )
      {
         if ( !g.channelAccepted[c] )
         {
            out.push( null );
            continue;
         }
         const img = new Float32Array( fw*fh );
         for ( let j = 0; j < fh; ++j )
         {
            const o = (fy0 + j)*width + fx0;
            for ( let i = 0; i < fw; ++i )
               img[j*fw + i] = channels[c][o + i];
         }
         // the band per channel: at least 2.5 edge widths (a 34 px red rim
         // in a band set by a sharp channel loses its step to the trend)
         const band = Math.max( MLR_GHOST_BAND/ls, MLR_GHOST_BAND_PER_WIDTH*g.wc[c] );
         const opt = { band, lengthScale: ls, polarity: 1, trendCentre: trend,
                       excludeCore: starPresent ? { x: sx - fx0, y: sy - fy0, r: (source.rCore || 0) + MLR_GHOST_CORE_MARGIN/ls } : null,
                       maxValue: (MLROption( options, "levels", null ) !== null) ? options.levels[c] : Infinity };
         if ( opt.excludeCore === null )
            delete opt.excludeCore;
         const circle = { cx: g.cx - fx0, cy: g.cy - fy0, R: g.Rc[c], edgeWidth: g.wc[c] };
         const before = MLRGhostEdgeStep( img, fw, fh, circle, opt );
         const ghostImg = new Float32Array( fw*fh );
         for ( const o of removable )
            if ( o.amplitude[c] > 0 )
               MLRRenderGhostDisc( ftile, { cx: o.cx, cy: o.cy, R: o.Rc[c], edgeWidth: o.wc[c], epsilon: o.epsilon,
                                            vanes: o.vanes, gradient: o.gradient }, { out: ghostImg, weight: o.amplitude[c] } );
         for ( let q = 0; q < img.length; ++q )
            img[q] -= ghostImg[q];
         const after = MLRGhostEdgeStep( img, fw, fh, circle, opt );
         const ok = (Math.abs( after.step ) <= flatness*Math.abs( before.step )) ||
                    (after.stepSigma > 0 && Math.abs( after.step ) <= MLR_GF_FLATNESS_SIGMA*after.stepSigma);
         out.push( { before: before.step, beforeSigma: before.stepSigma, after: after.step, afterSigma: after.stepSigma,
                     ratio: after.step/before.step, passed: ok } );
      }
      return out;
   }
   // test 5: the smooth light is intact. (i) the ring medians of the
   // corrected crop about the halo centre do not rise outward by more than
   // 2 sigma (plus the halo model error) across a removed edge or inside the
   // footprint (with the star in the image: anywhere from the inner radius
   // to 1.7 R_max, apart from rings that were measured and left); (ii) no
   // more than a tenth of the rings inside the footprint lie over 2 sigma
   // below the smooth model
   function SmoothLight( removable, finals )
   {
      const res = { rises: [], holes: [] };
      const ringW = Math.max( f, 0.02*rOut );
      let footMin = Infinity;
      let footMax = 0;
      for ( const g of removable )
      {
         const d = Math.hypot( g.cx - hx, g.cy - hy );
         footMin = Math.min( footMin, Math.max( 0, g.epsilon*g.R - d ) );
         footMax = Math.max( footMax, g.R + d );
      }
      const left = kept.filter( g => !removable.includes( g ) );
      for ( let c = 0; c < nc; ++c )
      {
         const fin = finals[c];
         const poly = PolyOnGrid( P, fin.s );
         const sm = SmoothOnGrid( P, c, fin.s );
         const inFoot = new Uint8Array( G2.n );
         for ( let q = 0; q < G2.n; ++q )
            if ( fin.model[q] > 0 )
               inFoot[q] = 1;
         const rings = new Map();
         const holes = new Map();
         for ( let t = 0; t < P.ns; ++t )
         {
            const q = P.sel[t];
            if ( !(fin.s.w[q] > 0) )
               continue;
            const r = Math.hypot( G2.cxs[q] - hx, G2.cys[q] - hy );
            const corrected = P.data[c][q] - fin.model[q];
            const key = Math.floor( r/ringW );
            if ( !rings.has( key ) )
               rings.set( key, { v: [], s: [] } );
            rings.get( key ).v.push( corrected - poly[q] );
            rings.get( key ).s.push( 1/Math.sqrt( P.baseW[c][q] ) );
            if ( inFoot[q] )
            {
               if ( !holes.has( key ) )
                  holes.set( key, { v: [], s: [] } );
               holes.get( key ).v.push( corrected - sm[q] );
               holes.get( key ).s.push( 1/Math.sqrt( P.baseW[c][q] ) );
            }
         }
         const keys = Array.from( rings.keys() ).sort( ( a, b ) => a - b );
         let worst = 0;
         for ( let i = 0; i + 1 < keys.length; ++i )
         {
            const a = rings.get( keys[i] );
            const b = rings.get( keys[i + 1] );
            if ( keys[i + 1] !== keys[i] + 1 || a.v.length < 8 || b.v.length < 8 )
               continue;
            const r = (keys[i] + 1)*ringW;
            const zone = starPresent ? (r >= rIn && r <= 1.7*rMaxE) : (r >= footMin && r <= footMax);
            if ( !zone )
               continue;
            if ( left.some( g => Math.abs( r - g.R ) <= Math.hypot( g.cx - hx, g.cy - hy ) + 2*Math.max( g.w, f ) + ringW ) )
               continue;
            const ma = MLRMedian( a.v );
            const mb = MLRMedian( b.v );
            const sa = MLRMedian( a.s )*1.2533/Math.sqrt( a.v.length );
            const sb = MLRMedian( b.s )*1.2533/Math.sqrt( b.v.length );
            const tol = MLR_GF_HOLE_SIGMA*Math.hypot( sa, sb ) + MLR_GF_HALO_TOLERANCE*Math.abs( ma );
            worst = Math.max( worst, (mb - ma)/tol );
         }
         res.rises.push( worst );
         let below = 0;
         let count = 0;
         for ( const [ , h ] of holes )
         {
            if ( h.v.length < 8 )
               continue;
            ++count;
            if ( MLRMedian( h.v ) < -MLR_GF_HOLE_SIGMA*MLRMedian( h.s ) )
               ++below;
         }
         res.holes.push( { below, rings: count, fraction: (count > 0) ? below/count : 0 } );
      }
      return res;
   }
   // M11m (D182, D184): "own" forces the own zero order, the fallback from
   // MLR_CENTRE_MIN_Z
   const isForced = g => forcedRadii.some( R => Math.abs( R - g.R ) <= Math.max( 2, 0.02*g.R ) ) ||
                         (forcedOwn && g.ownZero === true && g.centreState !== "faint") || g.drawnGhost === true;
   let removable = discs.filter( g => (g.test1 && g.test2 && g.test3) || isForced( g ) );
   let finals = FinalSmooth( removable );
   function Evaluate()
   {
      MLRHeartbeat();
      const light = SmoothLight( removable, finals );
      for ( const g of discs )
      {
         const inModel = removable.includes( g );
         g.flat = inModel ? Flatness( g, removable ) : null;
         g.test4 = inModel && g.flat.every( ( v, c ) => v === null || !g.channelAccepted[c] || v.passed );
         g.light = light;
         g.test5 = inModel && light.rises.every( ( v, c ) => !g.channelAccepted[c] || v <= 1 ) &&
                   light.holes.every( ( v, c ) => !g.channelAccepted[c] || v.fraction <= MLR_GF_HOLE_RINGS );
         // test 6: the ghost's flux in the reference channel
         const ref = (lattice0 !== null && source.referenceChannel >= 0) ? Math.min( source.referenceChannel, nc - 1 ) : g.ref;
         let flux = 0;
         if ( g.amplitude[ref] > 0 )
         {
            const img = UnitImage( g, ref );
            for ( let q = 0; q < G2.n; ++q )
               flux += img[q];
            flux *= f*f*g.amplitude[ref];
         }
         g.flux = flux;
         const complete = source.flux !== undefined && source.flux !== null && source.flux.complete;
         g.test6 = !complete || !(flux > fluxLimit*2*source.flux.value);
         g.passes = g.test1 && g.test2 && g.test3 && g.test4 && g.test5 && g.test6;
      }
   }
   function Note()
   {
      notes.push( "evaluated: " + removable.map( g => g.R.toFixed( 1 ) + " t4 " + g.test4 + " " +
                                                         JSON.stringify( (g.flat || []).map( v => (v === null) ? null : +v.ratio.toFixed( 3 ) ) ) +
                                                         " t5 " + g.test5 + " " + JSON.stringify( g.light.rises.map( v => +v.toFixed( 2 ) ) ) + " " +
                                                         JSON.stringify( g.light.holes.map( h => h.below + "/" + h.rings ) ) + " t6 " + g.test6 ).join( "; " ) );
   }
   Evaluate();
   Note();
   // a further channel (not the reference) whose own step is not flat is
   // not removed (design 7.13 test 3: each further channel is removed where
   // its own edge holds; test 4 in every removed channel)
   {
      let dropped = false;
      for ( const g of removable )
         if ( g.flat !== null && g.flat !== undefined )
            for ( let c = 0; c < nc; ++c )
               if ( c !== g.ref && g.channelAccepted[c] && g.flat[c] !== null && !g.flat[c].passed )
               {
                  g.channelAccepted[c] = false;
                  g.amplitude[c] = 0;
                  g.droppedChannels = (g.droppedChannels || []).concat( [ c ] );
                  dropped = true;
               }
      if ( dropped )
      {
         finals = FinalSmooth( removable );
         Evaluate();
         Note();
      }
   }
   // D326 (design 7.54): the level at which the step left at the edge of g
   // is 0, for an edge that is sure and fails test 4 alone: true when its
   // amplitudes were changed (once). Left out, all of its light would stay.
   // D332: only about a star with a pattern, and with a slope that is not at
   // its limit: bright rings in a star's glow (the hole edges of its donuts)
   // read as a sure disc otherwise (R31's Blue master).
   function LevelFlat( g )
   {
      if ( !ghostLevel || lattices.length === 0 || Math.abs( g.gradient ) > MLR_GF_LEVEL_GRADIENT )
         return false;
      if ( g.levelled !== undefined || !(g.edgeZ[g.ref] >= MLR_GF_LEVEL_Z) || g.test4 || !g.test5 || !g.test6 )
         return false;
      const by = new Float64Array( nc ).fill( 1 );
      for ( let c = 0; c < nc; ++c )
         if ( g.channelAccepted[c] && g.flat[c] !== null && !g.flat[c].passed )
         {
            by[c] = 1/(1 - g.flat[c].ratio);
            if ( !(by[c] >= MLR_GF_LEVEL_MIN && by[c] <= MLR_GF_LEVEL_MAX) )
               return false;
         }
      for ( let c = 0; c < nc; ++c )
         g.amplitude[c] *= by[c];
      g.levelled = Array.from( by );
      return true;
   }

   // a removable component that fails test 4, 5 or 6 is taken out, the
   // worst first (the largest flatness ratio), and the others judged again:
   // it is not removed, and its light is smooth light again
   for ( ;; )
   {
      const failing = removable.filter( g => !g.passes && !isForced( g ) );
      if ( failing.length === 0 )
         break;
      const levelled = failing.filter( LevelFlat );
      if ( levelled.length > 0 )
      {
         notes.push( "levelled: " + levelled.map( g => g.R.toFixed( 1 ) + " " + JSON.stringify( g.levelled.map( v => +v.toFixed( 3 ) ) ) ).join( "; " ) );
         finals = FinalSmooth( removable );
         Evaluate();
         Note();
         continue;
      }
      const badness = g => (g.flat || []).reduce( ( m, v ) => (v === null) ? m : Math.max( m, Math.abs( v.ratio ) ), 0 ) +
                           (g.test5 ? 0 : 1) + (g.test6 ? 0 : 1);
      failing.sort( ( a, b ) => badness( b ) - badness( a ) );
      removable = removable.filter( g => g !== failing[0] );
      finals = FinalSmooth( removable );
      Evaluate();
      Note();
   }

   // test 7: selection (design 7.13): the strongest; every one within 10 %
   // of an accepted lattice's disc radius; every one identified as a pupil
   // image by its shape (a confirmed hole edge or a measured vane shadow);
   // up to ghostMaxEdges
   const select = MLROption( options, "select", "auto" );
   let chosen;
   if ( select === "auto" )
   {
      const passing = discs.filter( g => g.passes || isForced( g ) );
      chosen = [];
      const strongest = passing.slice().sort( ( a, b ) => (b.edgeZ[b.ref] - a.edgeZ[a.ref]) || (a.R - b.R) )[0];
      if ( strongest !== undefined )
         chosen.push( strongest );
      for ( const g of passing )
         if ( !chosen.includes( g ) && lattices.some( L => Math.abs( g.R/L.discRadius - 1 ) <= MLR_GF_SELECT_DISC ) )
            chosen.push( g );
      for ( const g of passing )
         if ( !chosen.includes( g ) && (g.holeConfirmed || (g.vanes !== null && g.vanes.assumed !== true)) )
            chosen.push( g );
      for ( const g of passing )
         if ( !chosen.includes( g ) && isForced( g ) )
            chosen.push( g );
      chosen = chosen.slice( 0, maxEdges );
      // M11m: a forced own zero order beyond ghostMaxEdges (M11r: and the
      // ghost drawn by hand)
      for ( const g of passing )
         if ( ((forcedOwn && g.ownZero === true) || g.drawnGhost === true) && !chosen.includes( g ) && isForced( g ) )
            chosen.push( g );
   }
   else
      chosen = discs.filter( g => select.some( R => Math.abs( R - g.R ) <= Math.max( 2, 0.02*g.R ) ) );
   if ( chosen.length !== removable.length || chosen.some( g => !removable.includes( g ) ) )
   {
      removable = chosen.slice();
      finals = FinalSmooth( removable );
   }

   // the starless halo centre once more, with the removed ghosts held (R12:
   // the ghost must be modelled)
   if ( !starPresent && removable.length > 0 )
   {
      const cols = removable.map( g => Column( UnitImage( g, nc - 1 ) ) );
      const hc = FitHaloCentre( P, cols, hx, hy );
      haloCentre = { x: hc.x, y: hc.y, sigma: hc.sigma, fitted: true };
   }

   const halo = {
      sourceId: source.id, x: hx, y: hy, u0: P.kn.u0, du: P.kn.du, n: P.kn.nInt, rMin: rIn, rMax: rOut, polyScale: rOut,
      power: P.powers.slice( 0, nc ), monotone: starPresent,
      coefficients: finals.map( v => v.s.haloCoef ), poly: finals.map( v => v.s.polyCoef ),
      centre: haloCentre,
      knots: (() => { const k = []; for ( let i = 0; i <= P.kn.nInt; ++i ) k.push( Math.exp( P.kn.u0 + i*P.kn.du ) ); return k; })()
   };

   // the MLRGhost objects (design 6.3), one per fitted component
   const ghosts = [];
   for ( const g of tried )
   {
      if ( g.duplicate || g.pruned )
         continue;
      const isDisc = discs.includes( g );
      const isSelected = isDisc && removable.includes( g );
      const perChannel = [];
      for ( let c = 0; c < nc; ++c )
         perChannel.push( {
            channel: c, radius: g.Rc[c], edgeWidth: g.wc[c],
            amplitude: (isSelected && g.amplitude[c] > 0) ? g.amplitude[c] : 0,
            sigma: isDisc ? g.amplitudeSigma[c] : NaN,
            edgeStep: isDisc ? g.edgeStep[c] : NaN, edgeSigma: isDisc ? g.edgeSigma[c] : NaN, edgeZ: isDisc ? g.edgeZ[c] : NaN,
            holeStep: (isDisc && g.epsilon > 0) ? g.holeStep[c] : NaN, holeZ: (isDisc && g.epsilon > 0) ? g.holeZ[c] : NaN,
            interiorRatio: isDisc ? g.interiorRatio[c] : NaN,
            jointAmplitude: (g.jointA !== undefined) ? g.jointA[c] : NaN,
            accepted: isSelected && g.channelAccepted[c] === true
         } );
      let latticeId = null;
      let predictedK = NaN;
      for ( const L of lattices )
      {
         if ( Math.abs( g.R/L.discRadius - 1 ) <= MLR_GF_SELECT_DISC )
            latticeId = L.id;
         if ( !(predictedK > 0) && L.discRadius > 0 && L.K > 0 )
            predictedK = g.R*L.K/L.discRadius;      // R/NA, NA = discRadius/K of the lattice
      }
      let tilt = null;
      if ( g.surface === "other" && sliding.length > 0 && Placed( g.R ) && N > 0 )
      {
         const pe = PredictedPoint( sliding[0], g.R );
         tilt = { x: (g.cx - pe.x)/(2*N*g.R), y: (g.cy - pe.y)/(2*N*g.R), fromX: pe.x, fromY: pe.y };
      }
      const forcedEdge = isForced( g );
      const tests = {
         edge: g.test1 === true, arcDeg: g.arc, maxEdgeWidth: isDisc ? g.wc[g.ref] : g.w, predicted: g.predicted,
         edgeZ: isDisc ? g.edgeZ[g.ref] : NaN, edgeZThreshold: g.predicted ? edgeZPredicted : edgeZ,
         disc: g.test2 === true, fNone: g.fNone, fRing: g.fRing, fFilled: g.fFilled, shape: isDisc ? g.shape : "ring",
         holeConfirmed: g.holeConfirmed === true, vaneGain: g.vaneGain,
         amplitude: g.test3 === true, flat: g.test4 === true, flatness: g.flat || null,
         halo: g.test5 === true,
         haloDetail: (g.light !== undefined) ? { tolerance: g.light.rises, holes: g.light.holes } : null,
         flux: g.test6 === true, ghostFlux: g.flux, gradientGain: g.gradientGain, gradientFrom: g.gradientFrom,
         droppedChannels: g.droppedChannels || []
      };
      if ( g.levelled !== undefined )
         tests.levelled = g.levelled;
      ghosts.push( {
         id: source.id + "G" + (ghosts.length + 1), sourceId: source.id,
         R0: g.R, centre: { x: g.cx, y: g.cy, sigma: NaN },
         epsilon: g.epsilon, epsilonFrom: g.epsilonFrom,
         vanes: (g.vanes === null && isSelected && g.epsilon > 0) ? assumedVanes : g.vanes, vaneDepth: g.vaneDepth,
         gradient: isDisc ? g.gradient : 0, perChannel, edgeZ: isDisc ? g.edgeZ[g.ref] : g.cand.z,
         heightMm: (N > 0 && sImg > 0) ? g.R*N*sImg/1000 : NaN, predictedK, surface: g.surface, tilt,
         searchCentre: { x: g.cand.cx, y: g.cand.cy, from: g.cand.from }, predicted: g.predicted,
         selected: isSelected, accepted: isSelected && (g.passes === true || forcedEdge), forced: forcedEdge,
         enabled: true, latticeId, tests, fit: MLRGhostHeldSnapshot( g, kept.indexOf( g ) ),
         note: isSelected ? "removed" : (isDisc ? ((g.passes === true) ? "passes, not selected" : "measured, not removed") :
                                         (g.ringLike ? "a ring, not a disc" : "measured, not removed"))
      } );
      // M11m (design 7.31, D184 to D186): the lattice's own zero order; how
      // it came when "own" was asked; the brightest class's amplitude per
      // channel (a faint one is drawn at it when the box is ticked)
      // M11r (design 7.35, D244): the ghost drawn by hand, measured or as
      // drawn, the same way
      if ( g.ownZero === true || g.drawnGhost === true )
      {
         const gh = ghosts[ghosts.length - 1];
         if ( g.ownZero === true )
            gh.ownZero = true;
         if ( g.drawnGhost === true )
            gh.drawnGhost = true;
         if ( forcedOwn || g.drawnGhost === true )
         {
            gh.centreReflection = (g.fallback === true) ? g.centreState : "measured";
            if ( g.fallback === true && g.centreState === "faint" )
               gh.note = "not measured";
            const L = (g.lattice !== null && g.lattice !== undefined) ? g.lattice : lattice0;
            gh.centreNominal = [];
            for ( let c = 0; c < nc; ++c )
            {
               let top = 0;
               if ( L !== null )
               {
                  const pc = L.perChannel.find( p => p.channel === c );
                  if ( pc !== undefined && MLRLatticeChannelUsed( L, pc ) )
                     for ( const a of pc.amplitudes )
                        top = Math.max( top, a );
               }
               gh.centreNominal.push( top );
            }
         }
      }
   }
   return { ghosts, halo, factor: f, crop: { x0: G2.x0, y0: G2.y0, width: G2.cw, height: G2.ch },
            region: { rIn, rOut }, candidates: list.length, notes, knots: halo.knots, mode: "m9b", search: searchReport,
            masked: maskLog, held: heldFit !== null, firstPeaks, obstruction: pupilEpsilon };
}

/*
 * D353 (design 7.66): where to look for two nearly equal discs about a source
 * that the fit one after the other did not take off: { cx, cy, R } (R their
 * mean radius), the surest first. Two faces of one plate, or the plate and the
 * window, reflect discs a few percent apart in size; the first component
 * then spans both edges, and both can fail the tests. Only about a pattern
 * that is accepted or forced, one of the two being its own zero order, and
 * only for a telescope with nothing in its middle: a donut's reflections
 * are fitted together by MLREdges.js. The surest edge alone comes last when
 * nothing about it was removed in every channel: a single disc with an edge
 * much softer in one channel fails the same way. options.ghostPair false:
 * never.
 */
function MLRGhostPairs( fit, source, options )
{
   if ( MLROption( options, "ghostPair", true ) !== true || MLROption( options, "heldGhostFit", null ) !== null ||
        MLROption( options, "ghostPairAt", null ) !== null || MLROption( options, "drawnGhost", null ) !== null ||
        MLROption( options, "select", "auto" ) !== "auto" || !Array.isArray( fit.firstPeaks ) || fit.obstruction > 0 )
      return [];
   const lattices = (source.lattices || []).filter( L => (L.accepted || L.forced) && L.discRadius > 0 );
   // the sure edges, one per radius
   const sure = [];
   for ( const p of fit.firstPeaks.slice().sort( ( a, b ) => (b.z - a.z) || (a.R - b.R) ) )
      if ( p.z >= MLR_GF_PAIR_Z && !sure.some( q => Math.abs( p.R/q.R - 1 ) < MLR_GF_PAIR_NEAR ) )
         sure.push( p );
   const Own = p => lattices.some( L => Math.abs( p.R/L.discRadius - 1 ) <= MLR_GF_SELECT_DISC );
   const pairs = [];
   for ( let i = 0; i < sure.length; ++i )
      for ( let k = i + 1; k < sure.length; ++k )
      {
         const a = sure[i];
         const b = sure[k];
         if ( Math.max( a.R, b.R ) > MLR_GF_PAIR_RATIO*Math.min( a.R, b.R ) || !(Own( a ) || Own( b )) )
            continue;
         const at = { cx: a.cx, cy: a.cy, R: (a.R + b.R)/2, z: b.z };
         // both removed already, in every channel: nothing to do
         if ( MLRGhostPairDiscs( fit, at ).filter( g => g.perChannel.every( c => c.amplitude > 0 ) ).length >= 2 )
            return [];
         pairs.push( at );
      }
   const tries = pairs.sort( ( a, b ) => (b.z - a.z) || (a.R - b.R) ).slice( 0, MLR_GF_PAIR_TRIES );
   if ( sure.length > 0 && lattices.length > 0 )
      tries.push( Object.assign( { alone: true }, sure[0] ) );
   return tries;
}

/*
 * The discs of a ghost fit that are removed, of a pair's range of radii
 * about at (MLRGhostPairs()).
 */
function MLRGhostPairDiscs( fit, at )
{
   return fit.ghosts.filter( g => g.accepted === true && g.R0 >= MLR_GF_PAIR_FROM*at.R && g.R0 <= MLR_GF_PAIR_TO*at.R );
}

/*
 * True when the fit next, with the pair at fitted together, is taken for the
 * fit before: as many discs of the pair removed as before and one at least,
 * nothing left out that before removed elsewhere, and more light.
 */
function MLRGhostPairBetter( next, before, at )
{
   const inPair = MLRGhostPairDiscs( before, at );
   if ( MLRGhostPairDiscs( next, at ).length < Math.max( 1, inPair.length ) )
      return false;
   const removed = next.ghosts.filter( g => g.accepted === true );
   for ( const g of before.ghosts )
      if ( g.accepted === true && !inPair.includes( g ) && !removed.some( e => Math.abs( e.R0/g.R0 - 1 ) <= MLR_GF_PREDICTED_TOLERANCE ) )
         return false;
   const Light = fit => fit.ghosts.reduce( ( s, g ) => s + ((g.accepted === true) ?
                           g.R0*g.R0*(1 - g.epsilon*g.epsilon)*g.perChannel.reduce( ( a, c ) => a + c.amplitude, 0 ) : 0), 0 );
   return Light( next ) > Light( before );
}

/*
 * The centre-ghost fit of a source (design 7.13): revision 8 (M9b) by
 * default; options.ghostMode "m9" is the M9 fit bit for bit
 * (MLRFitGhostM9()).
 */
function MLRFitGhost( channels, width, height, source, options )
{
   if ( MLROption( options, "ghostMode", MLR_GF_DEFAULT_MODE ) === "m9" )
      return MLRFitGhostM9( channels, width, height, source, options );
   const first = MLRFitGhostM9b( channels, width, height, source, options );
   const pairs = MLRGhostPairs( first, source, options );
   let best = first;
   for ( const at of pairs )
   {
      // the surest edge alone: only when it is still there
      if ( at.alone === true && MLRGhostPairDiscs( best, at ).some( g => g.perChannel.every( c => c.amplitude > 0 ) ) )
         break;
      const next = MLRFitGhostM9b( channels, width, height, source, Object.assign( {}, options || {}, { ghostPairAt: at } ) );
      if ( MLRGhostPairBetter( next, best, at ) )
         best = next;
   }
   if ( best !== first )
      best.pairFitted = true;
   return best;
}

#endif   // __MLRGhostFit_js

// ----------------------------------------------------------------------------
// EOF MLRGhostFit.js - Released 2026-12-30
