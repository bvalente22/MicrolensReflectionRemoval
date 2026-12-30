// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGhostDisc.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.31
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Zero-order ghost-disc measurement (design sections 4.3 and 7.5, milestone
 * M5). MEASUREMENT ONLY: v1 never subtracts or alters the ghost disc. No
 * function in this file writes to an image, and none renders the disc.
 *
 * Each edge is reported per reflector, with its own R0, centre and K =
 * 2 N R0. Nothing here ties a ghost disc to a lattice: the lattice may come
 * from another surface (R6, docs/research/06: on Sirius the lattice belongs
 * to the 9.15 mm face, the 400 px edge, not the 338 px one; IC2220 has a
 * lattice and no ghost disc), so the lattice fit must not take its scale or
 * K from these results unless a later step shows they share a surface. The
 * grouping into a train uses only the shared chief-ray tilt, and keeps every
 * edge as a separate reflector.
 *
 *    MLRGhostSearchRange()   radii to search, from hRange and N or the frame
 *    MLRGhostLogSlopes()     per-sector radial log-derivative of a profile set
 *    MLRGhostEdgeSearch()    step 1: candidate edges on the sector profiles
 *    MLRGhostCircleFit()     step 2: per-sector steepest drop, circle fit
 *    MLRGhostRefineEdge()    step 2: full-resolution refinement in a band
 *    MLRGhostEdgeStep()      step 4: the step at a fixed edge, per channel
 *    MLRGhostGroupTrains()   step 3: trains of edges sharing one tilt
 *    MLRMeasureGhostDiscs()  the whole stage for one source
 *
 * Units. The profile functions work in the units of the profiles (reduced
 * pixels for a reduced map); the full-resolution functions and every result
 * of MLRMeasureGhostDiscs() are in full-resolution pixels, centres at
 * integers. Fixed lengths of the design (the 15 px offset floor, the 40 px
 * band, the rCore + 5 search start) are full-resolution pixels of a real
 * frame; options.lengthScale divides them for an image that has been
 * resampled (a synthetic scene at scale s passes lengthScale = s).
 *
 * Edge model. A disc edge of radius R about (cx, cy) is, along the radial
 * coordinate rho = |p - c| - R, a linear ramp of width w,
 * ramp = clamp( 0.5 - rho/w, 0, 1 ), on top of a smooth local trend: in each
 * sector, v = c0 + c1 t + c2 t^2 + c3 t^3 + gamma ramp, with t = (|p - s| -
 * R)/band the distance from the star s (the halo's own centre). This is the
 * profile MLRRenderDiscInto() draws, so R is the ramp mid-point, which is the
 * radius MLRPupilRadiusOnAxis() reports. gamma is the step, inside minus
 * outside.
 *
 * Choices made where design section 7.5 leaves room (reported with M5):
 *
 * - Step 1 aligns the sectors before the median. An offset disc's edge lies
 *   at R + dx cos(theta) + dy sin(theta), so in a profile about the star it
 *   is spread over 2 |d| of radius; for Sirius (34.7 px at 338 px, bins of
 *   6.8 px) that is ten bins, and a plain sector median at one radius never
 *   sees it. The search therefore evaluates the sector median of the
 *   log-derivative along trial circles R (1 + u . e_theta), for relative
 *   offsets |u| <= max( 0.12, 15 px/R ) on a grid of 0.02 (maxOffset of
 *   section 7.5 is that bound), and keeps the most negative median per
 *   radius, D( R ). Using u = d/R makes the search scale-free: every disc of
 *   one train has the same u (offset/R0 = 2 N (a0, b0)).
 * - "Log-derivative" is the log-log slope d ln I/d ln r by central
 *   differences, with I the sky-subtracted profile and the denominator the
 *   all-sector median profile (so a negative cell does not break the log).
 *   A power-law halo has a constant slope, and a drop shows as a dip. z is
 *   (baseline - D)/scale, the running median of D and the running 1.4826
 *   median |D - baseline| over radii within +/-0.5 in ln r, with bins beyond
 *   3 scales dropped (5 passes). The minimum over u is in both D and its
 *   baseline, so z is calibrated against the same search.
 * - Steps 1 and 2 run together, one edge at a time: the strongest dip gets
 *   the profile circle fit (each sector's steepest drop within
 *   +/-max( 2 bins, 4 % of R ) of its trial circle, and no nearer to an
 *   accepted edge than half the gap; r(theta) = R + dx cos + dy sin, five
 *   biweight passes). It is a candidate only if it is circular: the sector
 *   edges scatter by at most 0.25 of that window (real edges: 0.03 to 0.2;
 *   the lattice's outline and shoulders between two edges: 0.6 and more).
 *   A candidate's circle is then removed from the slopes (bridged linearly in
 *   each sector, which does not bias the sector median) and D is
 *   re-evaluated, so that a cluster of edges does not inflate the scale of
 *   its members. Without this a weak disc 8 px outside a strong one, or an
 *   unrelated ring among them, is lost.
 * - Full-resolution refinement: per sector, the edge position rho0 is the
 *   least-squares optimum of the edge model on a grid (coarse max( step,
 *   w/4 ), then fine 0.25 px/lengthScale, at least 0.05) with a parabola
 *   through the best three, two passes with biweight pixel weights (scale
 *   about zero, at least a tenth of the step, so the ramp pixels are never
 *   the ones rejected); the sector edges give the circle by the same polar
 *   fit; three rounds, the band recollected about the new circle each time.
 *   The local trend is cubic in the star distance, not the linear trend
 *   section 7.5 names for the step: a halo r^-2.6 curves by about 7 % of
 *   its level over +/-40 px at 338 px, more than a 5 % step, and its cubic
 *   term (odd, like the ramp) biased the step by 15 % with a quadratic.
 * - Ramp width: the narrowest w whose RSS is within 9 noise variances of the
 *   golden-section minimum (a weak edge on a slightly misfitted halo would
 *   otherwise drift to a wide ramp), over the sectors whose RSS is at most 4
 *   times the median. The band then widens to 2.5 w (at most twice the
 *   band, 0.3 R, and never past a neighbouring candidate edge), because a
 *   34 px red rim in a +/-40 px band loses a quarter of its step to the
 *   trend.
 * - Two passes over the edges: first each alone, then again without the
 *   pixels within w/2 + 1 px of the other ghost-strength edges whose ring
 *   crosses the band. Pixels inside rCore + 5 are always left out. Two
 *   candidates that converge to one circle (the red rim and the G/B edge of
 *   one disc) are merged, the stronger kept.
 * - Channels. Detection runs on the sum of the channels. The refinement runs
 *   per channel; a channel counts when its step has z >= ghostZ. The edge's
 *   R0 and centre are the inverse-variance means over the counted channels
 *   (each channel's own values are kept in perChannel, so the 3.5 % larger
 *   red disc of R5's Sirius is visible), and the other channels' steps are
 *   measured at that circle. z of an edge is its largest channel z.
 * - Step z: per sector gamma, biweight location over the sectors divided by
 *   its standard error (biweight scale / sqrt( n )).
 * - Grouping: edges are taken strongest first; an edge joins a group when
 *   |u - u_group| <= max( 4 sigma, 0.01 ) (combined sigma; 0.01 is 1 % of
 *   the radius). The train is the group with the largest summed z; every
 *   other edge is unassigned. Its tilt is the inverse-variance mean of the
 *   members' MLRTiltFromOffset( dx, dy, 2 N R0 ).
 * - Hole (epsilon > 0): searched at the exact radius of pupil radius
 *   epsilon, K epsilon NA/sqrt( 1 - (epsilon NA)^2 ) with K = 2 N R0 (about
 *   epsilon R0), centre held at the disc's, as a rising edge with the disc's
 *   ramp width, in a band of at most a fifth of its radius and sectors of at
 *   least 3 px of arc (it sits deep in the halo, where a wider band bends
 *   the result by up to 0.5 px); reported with its own z and found when
 *   z >= ghostZ.
 * - reflectorId is assigned only when options.reflectors lists reflectors
 *   with an R0: the nearest within 15 %, each reflector once.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRGhostDisc_js
#define __MLRGhostDisc_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMaps.js"
#include "MLRLocal.js"

#define MLR_GHOST_EDGE_Z              4
#define MLR_GHOST_Z                   5
#define MLR_GHOST_MAX_OFFSET_FRACTION 0.12
#define MLR_GHOST_MIN_OFFSET          15      // full-resolution px
#define MLR_GHOST_BAND                40      // full-resolution px, half-width
#define MLR_GHOST_CORE_MARGIN         5       // search starts at rCore + 5
#define MLR_GHOST_H_MIN_MM            3
#define MLR_GHOST_H_MAX_MM            45      // raised from 25 in M6 (design revision 5; R7: 35.8 mm)
#define MLR_GHOST_U_STEP              0.02
#define MLR_GHOST_BASELINE_LN         0.5
#define MLR_GHOST_BASELINE_CLIP       3
#define MLR_GHOST_BASELINE_PASSES     5
#define MLR_GHOST_WINDOW_FRACTION     0.04
#define MLR_GHOST_BLANK_FRACTION      0.06
#define MLR_GHOST_CIRCULARITY         0.25
#define MLR_GHOST_TREND_ORDER         3
#define MLR_GHOST_WEIGHT_STEP_FLOOR   0.1     // pixel-weight scale >= 0.1 |step|
#define MLR_GHOST_HOLE_BAND_FRACTION  0.2     // hole band <= Rh/5
#define MLR_GHOST_WIDTH_CHI2          9       // ramp width: RSS within 9 sigma^2 of the minimum
#define MLR_GHOST_WIDTH_RSS_CLIP      4       // ramp width: sectors with RSS <= 4 x median
#define MLR_GHOST_BAND_PER_WIDTH      2.5     // band >= 2.5 w
#define MLR_GHOST_MAX_BAND_FACTOR     2
#define MLR_GHOST_MAX_BAND_FRACTION   0.3     // of R
#define MLR_GHOST_MAX_EDGES           6
#define MLR_GHOST_ROUNDS              3
#define MLR_GHOST_SCAN_STEP           0.25    // px
#define MLR_GHOST_MIN_EDGE_WIDTH      1       // image px, not scaled by lengthScale
#define MLR_GHOST_MIN_SECTOR_PIXELS   12
#define MLR_GHOST_GROUP_K             4
#define MLR_GHOST_GROUP_FLOOR         0.01
#define MLR_GHOST_IRLS_PASSES         5
#define MLR_GHOST_REFLECTOR_TOLERANCE 0.15

// ----------------------------------------------------------------------------
// Search range
// ----------------------------------------------------------------------------

/*
 * Radii to search for ghost edges (section 7.5 step 1), full-resolution
 * pixels: R0 = h/(N sImg) for h in hRangeMm when the focal ratio and the
 * image sampling are known, else rCore + 5 to half the frame diagonal; the
 * lower end is never inside rCore + 5.
 *
 * options: focalRatio, sImgUm, hRangeMm ([ 3, 45 ]), rCore (0),
 *          width, height (for the diagonal), lengthScale (1), rMin, rMax
 *          (override).
 * Returns { rMin, rMax, fromPhysics }.
 */
function MLRGhostSearchRange( options )
{
   const N = MLROption( options, "focalRatio", null );
   const sImg = MLROption( options, "sImgUm", null );
   const hRange = MLROption( options, "hRangeMm", [ MLR_GHOST_H_MIN_MM, MLR_GHOST_H_MAX_MM ] );
   const rCore = MLROption( options, "rCore", 0 );
   const scale = MLROption( options, "lengthScale", 1 );
   const width = MLROption( options, "width", 0 );
   const height = MLROption( options, "height", 0 );
   const floor = ((rCore > 0) ? rCore : 0) + MLR_GHOST_CORE_MARGIN/scale;
   let rMin = floor;
   let rMax = Math.hypot( width, height )/2;
   const fromPhysics = N > 0 && sImg > 0;
   if ( fromPhysics )
   {
      rMin = Math.max( floor, 1000*hRange[0]/(N*sImg) );
      rMax = 1000*hRange[1]/(N*sImg);
      if ( width > 0 && height > 0 )
         rMax = Math.min( rMax, Math.hypot( width, height )/2 );
   }
   rMin = MLROption( options, "rMin", rMin );
   rMax = MLROption( options, "rMax", rMax );
   return { rMin, rMax, fromPhysics };
}

// ----------------------------------------------------------------------------
// Profile edge search
// ----------------------------------------------------------------------------

/*
 * Fractional bin coordinate of radius r in the increasing bin centres:
 * k + f for centres[k] <= r < centres[k + 1]; -1 outside the centres.
 */
function MLRGhostBinCoordinate( centres, r )
{
   const n = centres.length;
   if ( !(r >= centres[0]) || !(r <= centres[n - 1]) )
      return -1;
   let lo = 0;
   let hi = n - 1;
   while ( hi - lo > 1 )
   {
      const mid = (lo + hi) >>> 1;
      if ( centres[mid] <= r )
         lo = mid;
      else
         hi = mid;
   }
   const d = centres[hi] - centres[lo];
   return lo + ((d > 0) ? (r - centres[lo])/d : 0);
}

/*
 * Value of a bin-major (binCount x S) table at fractional bin coordinate t,
 * sector s, by linear interpolation; NaN outside or next to a NaN.
 */
function MLRGhostInterpolate( table, S, binCount, t, s )
{
   if ( t < 0 )
      return NaN;
   const k = Math.min( Math.floor( t ), binCount - 2 );
   const f = t - k;
   const a = table[k*S + s];
   const b = table[(k + 1)*S + s];
   if ( f === 0 )
      return a;
   return a + f*(b - a);
}

/*
 * Per-sector radial log-derivative of a sector-profile set (section 7.5
 * step 1): g = (v[k+1] - v[k-1])/(ref[k] (ln c[k+1] - ln c[k-1])), the
 * log-log slope with ref the median profile over the sectors. A bin whose
 * reference is not positive and at least levelK (3) times its noise (the
 * median cell standard error) is invalid: its slopes are NaN.
 *
 * options: sectorMask (Uint8Array, nonzero = masked; masked sectors are
 *          left out of the reference), levelK (3).
 * Returns { g: Float64Array( binCount x S ), reference, noise, valid }.
 */
function MLRGhostLogSlopes( profiles, options )
{
   MLRHeartbeat();
   const mask = MLROption( options, "sectorMask", null );
   const levelK = MLROption( options, "levelK", 3 );
   const S = profiles.sectorCount;
   const B = profiles.binCount;
   const values = profiles.values;
   const reference = new Float64Array( B ).fill( NaN );
   const noise = new Float64Array( B ).fill( NaN );
   const valid = new Uint8Array( B );
   const a = new Float64Array( S );
   const e = new Float64Array( S );
   for ( let k = 0; k < B; ++k )
   {
      let n = 0;
      let m = 0;
      for ( let s = 0; s < S; ++s )
      {
         if ( mask !== null && mask[s] )
            continue;
         const v = values[k*S + s];
         if ( v === v )
            a[n++] = v;
         const se = profiles.standardErrors[k*S + s];
         if ( se === se )
            e[m++] = se;
      }
      if ( n > 0 )
         reference[k] = MLRMedianInPlace( a.subarray( 0, n ) );
      if ( m > 0 )
         noise[k] = MLRMedianInPlace( e.subarray( 0, m ) );
      const r = reference[k];
      valid[k] = (r > 0 && !(levelK*noise[k] > r)) ? 1 : 0;
   }
   const g = new Float64Array( B*S ).fill( NaN );
   const c = profiles.centres;
   for ( let k = 1; k < B - 1; ++k )
   {
      if ( !valid[k] )
         continue;
      const den = reference[k]*(Math.log( c[k + 1] ) - Math.log( c[k - 1] ));
      for ( let s = 0; s < S; ++s )
      {
         const d = values[(k + 1)*S + s] - values[(k - 1)*S + s];
         if ( d === d )
            g[k*S + s] = d/den;
      }
   }
   return { g, reference, noise, valid };
}

/*
 * Candidate edges of section 7.5 steps 1 and 2 on sector profiles about a
 * star (normally of the sky-subtracted reduced map): see the file header for
 * the aligned sector median, the z-score, the circularity test and the
 * blanking of found edges.
 *
 * options: rMin, rMax (profile units; the default is the whole profile),
 *          sectorMask, maxOffsetFraction (0.12), minOffset (profile units,
 *          0), uStep (0.02), edgeZ (4), baselineLn (0.5), baselineClip (3),
 *          minSectors (a third of the sectors), maxCandidates (8),
 *          circularity (0.25), windowFraction (0.04), blankFraction (0.06),
 *          slopes (a MLRGhostLogSlopes() result).
 * Returns { candidates: [ { R, u: { x, y }, z, depth, bin, fit (the
 *           MLRGhostCircleFit() result), circularity } ] by decreasing z,
 *           rejected (the non-circular dips, same form), radii, dMin,
 *           baseline, scale, zCurve (Float64Array over the bins, after the
 *           candidates are removed; NaN outside the range), uGridSize,
 *           slopes }.
 * z is positive for a drop.
 */
function MLRGhostEdgeSearch( profiles, options )
{
   const S = profiles.sectorCount;
   const B = profiles.binCount;
   const c = profiles.centres;
   const mask = MLROption( options, "sectorMask", null );
   const rMin = MLROption( options, "rMin", c[1] );
   const rMax = MLROption( options, "rMax", c[B - 2] );
   const fraction = MLROption( options, "maxOffsetFraction", MLR_GHOST_MAX_OFFSET_FRACTION );
   const minOffset = MLROption( options, "minOffset", 0 );
   const uStep = MLROption( options, "uStep", MLR_GHOST_U_STEP );
   const edgeZ = MLROption( options, "edgeZ", MLR_GHOST_EDGE_Z );
   const baselineLn = MLROption( options, "baselineLn", MLR_GHOST_BASELINE_LN );
   const baselineClip = MLROption( options, "baselineClip", MLR_GHOST_BASELINE_CLIP );
   const minSectors = MLROption( options, "minSectors", Math.ceil( S/3 ) );
   const maxCandidates = MLROption( options, "maxCandidates", MLR_GHOST_MAX_EDGES + 2 );
   const blankFraction = MLROption( options, "blankFraction", MLR_GHOST_BLANK_FRACTION );
   const windowFraction = MLROption( options, "windowFraction", MLR_GHOST_WINDOW_FRACTION );
   const circularityMax = MLROption( options, "circularity", MLR_GHOST_CIRCULARITY );
   const slopes = MLROption( options, "slopes", null ) || MLRGhostLogSlopes( profiles, { sectorMask: mask } );
   const g = slopes.g;

   // the bins searched
   const bins = [];
   for ( let k = 1; k < B - 1; ++k )
      if ( c[k] >= rMin && c[k] <= rMax )
         bins.push( k );

   // the grid of relative offsets
   const uMaxAll = (bins.length > 0) ? Math.max( fraction, minOffset/c[bins[0]] ) : fraction;
   const steps = Math.max( 0, Math.floor( uMaxAll/uStep + 1e-9 ) );
   const ux = [];
   const uy = [];
   for ( let j = -steps; j <= steps; ++j )
   {
      MLRHeartbeat();
      for ( let i = -steps; i <= steps; ++i )
      {
         const x = i*uStep;
         const y = j*uStep;
         if ( x*x + y*y <= uMaxAll*uMaxAll*(1 + 1e-9) )
         {
            ux.push( x );
            uy.push( y );
         }
      }
   }
   const cosines = new Float64Array( S );
   const sines = new Float64Array( S );
   for ( let s = 0; s < S; ++s )
   {
      MLRHeartbeat();
      const a = MLRSectorAngle( s, S );
      cosines[s] = Math.cos( a );
      sines[s] = Math.sin( a );
   }

   // D( R ) = min over u of the aligned sector median, on a working copy of
   // the slopes in which the edges already found are blanked
   const work = Float64Array.from( g );
   const dMin = new Float64Array( B ).fill( NaN );
   const uBestX = new Float64Array( B );
   const uBestY = new Float64Array( B );
   const scratch = new Float64Array( S );
   function Evaluate( k )
   {
      const R = c[k];
      const uMax = Math.max( fraction, minOffset/R );
      let best = Infinity;
      dMin[k] = NaN;
      for ( let q = 0; q < ux.length; ++q )
      {
         if ( ux[q]*ux[q] + uy[q]*uy[q] > uMax*uMax*(1 + 1e-9) )
            continue;
         let n = 0;
         for ( let s = 0; s < S; ++s )
         {
            if ( mask !== null && mask[s] )
               continue;
            const t = MLRGhostBinCoordinate( c, R*(1 + ux[q]*cosines[s] + uy[q]*sines[s]) );
            const v = MLRGhostInterpolate( work, S, B, t, s );
            if ( v === v )
               scratch[n++] = v;
         }
         if ( n < minSectors )
            continue;
         const D = MLRMedianInPlace( scratch.subarray( 0, n ) );
         if ( D < best )
         {
            best = D;
            uBestX[k] = ux[q];
            uBestY[k] = uy[q];
         }
      }
      if ( best < Infinity )
         dMin[k] = best;
   }
   for ( const k of bins )
      Evaluate( k );

   // running baseline and scale in ln r: the baseline is the running median
   // of D, the scale the running 1.4826 x median |D - baseline| (so a slow
   // trend of the halo slope does not count as scatter); bins more than
   // clipK scales from the baseline are dropped from both and the two are
   // recomputed (MLR_GHOST_BASELINE_PASSES passes)
   const baseline = new Float64Array( B ).fill( NaN );
   const scale = new Float64Array( B ).fill( NaN );
   const zCurve = new Float64Array( B ).fill( NaN );
   const values = new Float64Array( B );
   const used = new Uint8Array( B );
   const logC = new Float64Array( B );
   for ( let k = 0; k < B; ++k )
      logC[k] = Math.log( c[k] );
   function Baseline()
   {
      for ( const k of bins )
         used[k] = (dMin[k] === dMin[k]) ? 1 : 0;
      for ( let pass = 0; pass < MLR_GHOST_BASELINE_PASSES; ++pass )
      {
         for ( const k of bins )
         {
            baseline[k] = NaN;
            if ( dMin[k] !== dMin[k] )
               continue;
            let n = 0;
            for ( const j of bins )
               if ( used[j] && Math.abs( logC[j] - logC[k] ) <= baselineLn )
                  values[n++] = dMin[j];
            if ( n >= 5 )
               baseline[k] = MLRMedianInPlace( values.subarray( 0, n ) );
         }
         for ( const k of bins )
         {
            scale[k] = NaN;
            if ( baseline[k] !== baseline[k] )
               continue;
            let n = 0;
            for ( const j of bins )
               if ( used[j] && baseline[j] === baseline[j] && Math.abs( logC[j] - logC[k] ) <= baselineLn )
                  values[n++] = Math.abs( dMin[j] - baseline[j] );
            if ( n >= 5 )
               scale[k] = MLR_MAD_TO_SIGMA*MLRMedianInPlace( values.subarray( 0, n ) );
         }
         let changed = false;
         for ( const k of bins )
         {
            const keep = (dMin[k] === dMin[k] && !(Math.abs( dMin[k] - baseline[k] ) > baselineClip*scale[k])) ? 1 : 0;
            if ( keep !== used[k] )
               changed = true;
            used[k] = keep;
         }
         if ( !changed )
            break;
      }
      for ( const k of bins )
         zCurve[k] = (scale[k] > 0) ? (baseline[k] - dMin[k])/scale[k] : NaN;
   }

   // one edge at a time (section 7.5 steps 1 and 2 together): the strongest
   // drop not yet visited gets the profile circle fit; a circular one (the
   // sector edges scatter by at most circularity x the fit window) is a
   // candidate, its fitted circle is blanked in the slopes and D is
   // re-evaluated where the trial circles can meet it, so that a cluster of
   // edges does not inflate the scale of the others; a non-circular one (the
   // lattice's outline, a shoulder between two edges) is only marked visited
   const candidates = [];
   const rejected = [];
   const visited = new Uint8Array( B );
   let needBaseline = true;
   for ( let iteration = 0; iteration < bins.length && candidates.length < maxCandidates; ++iteration )
   {
      if ( needBaseline )
      {
         Baseline();
         needBaseline = false;
      }
      let kBest = -1;
      for ( const k of bins )
         if ( !visited[k] && zCurve[k] >= edgeZ && (kBest < 0 || zCurve[k] > zCurve[kBest]) )
            kBest = k;
      if ( kBest < 0 )
         break;
      const k = kBest;
      visited[k] = 1;
      // parabola through the neighbouring values of D, in radius
      let R = c[k];
      const dm = dMin[k - 1];
      const dp = dMin[k + 1];
      if ( dm === dm && dp === dp )
      {
         const den = dm - 2*dMin[k] + dp;
         if ( den > 0 )
         {
            const t = Math.max( -0.5, Math.min( 0.5, 0.5*(dm - dp)/den ) );
            R = (t >= 0) ? c[k] + t*(c[k + 1] - c[k]) : c[k] + t*(c[k] - c[k - 1]);
         }
      }
      const candidate = { R, u: { x: uBestX[k], y: uBestY[k] }, z: zCurve[k], depth: baseline[k] - dMin[k], bin: k,
                          fit: null, circularity: Infinity };
      const fit = MLRGhostCircleFit( profiles, candidate, { slopes, sectorMask: mask, windowFraction, others: candidates } );
      const binWidth = c[Math.min( k + 1, B - 1 )] - c[Math.max( k - 1, 0 )];
      if ( fit !== null )
      {
         candidate.fit = fit;
         candidate.circularity = fit.scatter/Math.max( binWidth, windowFraction*R );
      }
      if ( fit === null || fit.used < minSectors || !(candidate.circularity <= circularityMax) )
      {
         rejected.push( candidate );
         continue;
      }
      candidates.push( candidate );

      // blank the fitted circle in the slopes, +/-max( 1.5 bins,
      // min( blankFraction R, 3 scatter + 1 bin ) )
      const hw = Math.max( 0.75*binWidth, Math.min( blankFraction*R, 3*fit.scatter + binWidth/2 ) );
      for ( let s = 0; s < S; ++s )
      {
         const rs = fit.R + fit.dx*cosines[s] + fit.dy*sines[s];
         let j0 = -1;
         let j1 = -1;
         for ( let j = 0; j < B; ++j )
            if ( Math.abs( c[j] - rs ) <= hw )
            {
               if ( j0 < 0 )
                  j0 = j;
               j1 = j;
            }
         if ( j0 < 0 )
            continue;
         // linear across the gap from the sector's own values on either
         // side, so the sector median is not biased by missing values
         const a = (j0 > 0) ? work[(j0 - 1)*S + s] : NaN;
         const b = (j1 < B - 1) ? work[(j1 + 1)*S + s] : NaN;
         for ( let j = j0; j <= j1; ++j )
         {
            let v = NaN;
            if ( a === a && b === b )
               v = a + (b - a)*(c[j] - c[j0 - 1])/(c[j1 + 1] - c[j0 - 1]);
            else if ( a === a )
               v = a;
            else if ( b === b )
               v = b;
            work[j*S + s] = v;
         }
      }
      const d = Math.hypot( fit.dx, fit.dy );
      const lo = (fit.R - d - hw - binWidth)/(1 + uMaxAll);
      const hi = (fit.R + d + hw + binWidth)/Math.max( 1e-9, 1 - uMaxAll );
      for ( const j of bins )
         if ( c[j] >= lo && c[j] <= hi )
            Evaluate( j );
      needBaseline = true;
   }
   Baseline();
   candidates.sort( ( a, b ) => (b.z - a.z) || (a.R - b.R) );
   return { candidates, rejected, radii: c, dMin, baseline, scale, zCurve, uGridSize: ux.length, slopes };
}

// ----------------------------------------------------------------------------
// Circle fits
// ----------------------------------------------------------------------------

/*
 * Robust scale of regression residuals: 1.4826 x median |r|, about zero
 * (not about their median: an outlier-pulled first fit shifts every
 * residual, and a scale about the median would then reject the inliers).
 */
function MLRGhostZeroScale( residuals )
{
   const a = new Float64Array( residuals.length );
   for ( let i = 0; i < a.length; ++i )
      a[i] = Math.abs( residuals[i] );
   return (a.length > 0) ? MLR_MAD_TO_SIGMA*MLRMedianInPlace( a ) : 0;
}

/*
 * Robust polar circle fit r_i = R + dx cos(theta_i) + dy sin(theta_i) (the
 * first-order form of section 7.5 step 2), five biweight passes. With
 * fitCentre false only R is fitted (dx = dy = 0).
 * Returns { R, dx, dy, sigmaR, sigmaX, sigmaY, scatter, used, weights } or
 * null with fewer than 4 points (2 without the centre).
 */
function MLRGhostPolarCircleFit( theta, r, fitCentre, minScale )
{
   const n = r.length;
   const m = fitCentre ? 3 : 1;
   if ( n < m + 1 )
      return null;
   const one = new Float64Array( n ).fill( 1 );
   const cs = new Float64Array( n );
   const sn = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
   {
      cs[i] = Math.cos( theta[i] );
      sn[i] = Math.sin( theta[i] );
   }
   const columns = fitCentre ? [ one, cs, sn ] : [ one ];
   const w = new Float64Array( n ).fill( 1 );
   const residuals = new Float64Array( n );
   let x = null;
   let inverse = null;
   let sigma = 0;
   for ( let pass = 0; pass <= MLR_GHOST_IRLS_PASSES; ++pass )
   {
      let solution;
      try
      {
         solution = MLRSolveWeightedLeastSquares( columns, r, w, { inverse: true } );
      }
      catch ( error )
      {
         MLRRethrowCancel( error );
         return null;
      }
      x = solution.x;
      inverse = solution.inverse;
      for ( let i = 0; i < n; ++i )
      {
         let model = x[0];
         if ( fitCentre )
            model += x[1]*cs[i] + x[2]*sn[i];
         residuals[i] = r[i] - model;
      }
      sigma = Math.max( MLRGhostZeroScale( residuals ), minScale );
      if ( pass < MLR_GHOST_IRLS_PASSES )
         MLRBiweightWeights( residuals, sigma, MLR_BIWEIGHT_C, w );
   }
   let used = 0;
   for ( let i = 0; i < n; ++i )
      if ( w[i] > 0 )
         ++used;
   // the scatter of the points kept, for the standard errors
   const kept = [];
   for ( let i = 0; i < n; ++i )
      if ( w[i] > 0 )
         kept.push( residuals[i] );
   const scatter = Math.max( (kept.length > 1) ? MLRBiweightScale( kept, 0 ) : sigma, minScale );
   // inverse is (A'WA)^-1 with biweight weights at most 1; scale it to the
   // effective number of points
   let sw = 0;
   let sw2 = 0;
   for ( let i = 0; i < n; ++i )
   {
      sw += w[i];
      sw2 += w[i]*w[i];
   }
   const f = (sw2 > 0) ? sw2/sw : 1;
   const varFactor = scatter*scatter*f;
   return {
      R: x[0],
      dx: fitCentre ? x[1] : 0,
      dy: fitCentre ? x[2] : 0,
      sigmaR: Math.sqrt( inverse[0]*varFactor ),
      sigmaX: fitCentre ? Math.sqrt( inverse[4]*varFactor ) : 0,
      sigmaY: fitCentre ? Math.sqrt( inverse[8]*varFactor ) : 0,
      scatter,
      used,
      weights: w
   };
}

/*
 * Section 7.5 step 2 on the profiles: in each unmasked sector, the radius
 * of the steepest drop (most negative log-derivative, parabola between
 * bins) within +/-max( 2 bins, windowFraction R ) of the trial circle
 * R (1 + u . e_theta) of a candidate, then MLRGhostPolarCircleFit().
 *
 * candidate: { R, u: { x, y } } (MLRGhostEdgeSearch()).
 * options: slopes (MLRGhostLogSlopes(), computed when absent), sectorMask,
 *          windowFraction (0.04), others ([ { R, u } ]: the other
 *          candidates; a sector's window stops half-way to them).
 * Returns the fit in profile units, relative to the profile centre, plus
 * { theta, radii } of the sector edges; null when the fit fails.
 */
function MLRGhostCircleFit( profiles, candidate, options )
{
   MLRHeartbeat();
   const S = profiles.sectorCount;
   const B = profiles.binCount;
   const c = profiles.centres;
   const mask = MLROption( options, "sectorMask", null );
   const slopes = MLROption( options, "slopes", null ) || MLRGhostLogSlopes( profiles, { sectorMask: mask } );
   const windowFraction = MLROption( options, "windowFraction", MLR_GHOST_WINDOW_FRACTION );
   const others = MLROption( options, "others", [] );
   const g = slopes.g;
   const theta = [];
   const radii = [];
   for ( let s = 0; s < S; ++s )
   {
      if ( mask !== null && mask[s] )
         continue;
      const a = MLRSectorAngle( s, S );
      const ca = Math.cos( a );
      const sa = Math.sin( a );
      const r0 = candidate.R*(1 + candidate.u.x*ca + candidate.u.y*sa);
      const t0 = MLRGhostBinCoordinate( c, r0 );
      if ( t0 < 0 )
         continue;
      const k0 = Math.min( Math.floor( t0 ), B - 2 );
      const binWidth = c[k0 + 1] - c[k0];
      let lo = r0 - Math.max( 2*binWidth, windowFraction*candidate.R );
      let hi = r0 + Math.max( 2*binWidth, windowFraction*candidate.R );
      for ( const o of others )
      {
         const ro = (o.fit !== undefined && o.fit !== null) ? o.fit.R + o.fit.dx*ca + o.fit.dy*sa :
                                                              o.R*(1 + o.u.x*ca + o.u.y*sa);
         if ( ro > r0 )
            hi = Math.min( hi, (r0 + ro)/2 );
         else if ( ro < r0 )
            lo = Math.max( lo, (r0 + ro)/2 );
      }
      let kBest = -1;
      let vBest = Infinity;
      for ( let k = 1; k < B - 1; ++k )
      {
         if ( c[k] < lo || c[k] > hi )
            continue;
         const v = g[k*S + s];
         if ( v === v && v < vBest )
         {
            vBest = v;
            kBest = k;
         }
      }
      if ( kBest < 0 )
         continue;
      let r = c[kBest];
      const gm = g[(kBest - 1)*S + s];
      const gp = g[(kBest + 1)*S + s];
      if ( gm === gm && gp === gp )
      {
         const den = gm - 2*vBest + gp;
         if ( den > 0 )
         {
            const t = Math.max( -0.5, Math.min( 0.5, 0.5*(gm - gp)/den ) );
            r = (t >= 0) ? c[kBest] + t*(c[kBest + 1] - c[kBest]) : c[kBest] + t*(c[kBest] - c[kBest - 1]);
         }
      }
      theta.push( a );
      radii.push( r );
   }
   const fit = MLRGhostPolarCircleFit( Float64Array.from( theta ), Float64Array.from( radii ), true,
                                       0.05*(c[Math.min( B - 1, 1 )] - c[0]) );
   if ( fit === null )
      return null;
   fit.theta = theta;
   fit.radii = radii;
   return fit;
}

// ----------------------------------------------------------------------------
// Full-resolution edge model
// ----------------------------------------------------------------------------

/*
 * Pixels of image within +/-band of the circle (cx, cy, R), bucketed into
 * sectorCount sectors about (cx, cy). Pixels that are NaN or at or above
 * maxValue, inside excludeCore ({ x, y, r }) or within halfWidth of an
 * excluded circle ({ cx, cy, R, halfWidth }) are left out. The trend
 * coordinate of each pixel is |p - trendCentre| - R (options.trendCentre
 * { x, y }, normally the star), or rho without one; trendOrder (3) is the
 * degree of the trend polynomial.
 * Returns { rho, value, trend, trendOrder, start (Int32Array( S + 1 )),
 *           count, sectorCount }.
 */
function MLRGhostCollectBand( image, width, height, circle, band, sectorCount, options )
{
   const maxValue = MLROption( options, "maxValue", Infinity );
   const core = MLROption( options, "excludeCore", null );
   const exclude = MLROption( options, "exclude", [] );
   const trendCentre = MLROption( options, "trendCentre", null );
   const trendOrder = MLROption( options, "trendOrder", MLR_GHOST_TREND_ORDER );
   const cx = circle.cx;
   const cy = circle.cy;
   const R = circle.R;
   const outer = R + band;
   const inner = Math.max( 0, R - band );
   const xa = Math.max( 0, Math.ceil( cx - outer ) );
   const xb = Math.min( width - 1, Math.floor( cx + outer ) );
   const ya = Math.max( 0, Math.ceil( cy - outer ) );
   const yb = Math.min( height - 1, Math.floor( cy + outer ) );
   const S = sectorCount;
   const twoPi = 2*Math.PI;
   const rhoList = [];
   const trendList = [];
   const valueList = [];
   const sectorList = [];
   const counts = new Int32Array( S );
   for ( let y = ya; y <= yb; ++y )
   {
      MLRHeartbeat();
      const dy = y - cy;
      for ( let x = xa; x <= xb; ++x )
      {
         const dx = x - cx;
         const d = Math.sqrt( dx*dx + dy*dy );
         if ( d < inner || d > outer )
            continue;
         const v = image[y*width + x];
         if ( !(v < maxValue) )
            continue;
         if ( core !== null && Math.hypot( x - core.x, y - core.y ) < core.r )
            continue;
         let skip = false;
         for ( const e of exclude )
            if ( Math.abs( Math.hypot( x - e.cx, y - e.cy ) - e.R ) <= e.halfWidth )
            {
               skip = true;
               break;
            }
         if ( skip )
            continue;
         let a = Math.atan2( dy, dx );
         if ( a < 0 )
            a += twoPi;
         let s = Math.floor( a*S/twoPi );
         if ( s >= S )
            s = S - 1;
         rhoList.push( d - R );
         trendList.push( (trendCentre !== null) ? Math.hypot( x - trendCentre.x, y - trendCentre.y ) - R : d - R );
         valueList.push( v );
         sectorList.push( s );
         ++counts[s];
      }
   }
   const start = new Int32Array( S + 1 );
   for ( let s = 0; s < S; ++s )
      start[s + 1] = start[s] + counts[s];
   const fill = Int32Array.from( start.subarray( 0, S ) );
   const rho = new Float64Array( rhoList.length );
   const value = new Float64Array( rhoList.length );
   const trend = new Float64Array( rhoList.length );
   for ( let i = 0; i < rhoList.length; ++i )
   {
      const k = fill[sectorList[i]]++;
      rho[k] = rhoList[i];
      trend[k] = trendList[i];
      value[k] = valueList[i];
   }
   return { rho, value, trend, trendOrder, start, count: rho.length, sectorCount: S };
}

/*
 * Weighted least squares of the edge model on pixels i0 ... i1 - 1 of a
 * band: v = Sum_j c_j t^j (j = 0 ... trendOrder) + gamma ramp( rho - rho0, w ),
 * t = trend/band (the trend coordinate of MLRGhostCollectBand()). Returns
 * { rss, coefficients, alpha (= c_0, the level at the edge outside),
 * gamma } or null when the normal matrix is singular (e.g. every pixel on
 * one side of the ramp).
 */
function MLRGhostSectorModel( data, weight, i0, i1, rho0, w, band )
{
   MLRHeartbeat();
   const rho = data.rho;
   const value = data.value;
   const trend = data.trend;
   const nt = data.trendOrder + 1;
   const m = nt + 1;
   const N = new Float64Array( m*m );
   const b = new Float64Array( m );
   const a = new Float64Array( m );
   let yy = 0;
   const invBand = 1/band;
   const invW = 1/w;
   for ( let i = i0; i < i1; ++i )
   {
      const wt = (weight !== null) ? weight[i] : 1;
      if ( !(wt > 0) )
         continue;
      const t = trend[i]*invBand;
      let tp = 1;
      for ( let j = 0; j < nt; ++j )
      {
         a[j] = tp;
         tp *= t;
      }
      let p = 0.5 - (rho[i] - rho0)*invW;
      a[nt] = (p < 0) ? 0 : ((p > 1) ? 1 : p);
      const v = value[i];
      for ( let j = 0; j < m; ++j )
      {
         const wa = wt*a[j];
         b[j] += wa*v;
         for ( let k = 0; k <= j; ++k )
            N[j*m + k] += wa*a[k];
      }
      yy += wt*v*v;
   }
   for ( let j = 0; j < m; ++j )
      for ( let k = 0; k < j; ++k )
         N[k*m + j] = N[j*m + k];
   const L = MLRCholesky( N, m );
   if ( L === null )
      return null;
   const x = MLRCholeskySolve( L, m, b );
   let explained = 0;
   for ( let j = 0; j < m; ++j )
      explained += x[j]*b[j];
   const rss = yy - explained;
   return { rss: (rss > 0) ? rss : 0, coefficients: x.subarray( 0, nt ), alpha: x[0], gamma: x[nt] };
}

/*
 * Biweight pixel weights of a sector from the residuals of a sector model.
 * The scale (about zero) is at least a tenth of the step: the weights are
 * there to drop field stars and hot pixels, not the ramp pixels, whose
 * residuals grow with any mismatch of the ramp width (on noise-free data the
 * scale would otherwise be zero and the edge itself would be rejected).
 */
function MLRGhostSectorWeights( data, weight, i0, i1, model, rho0, w, band )
{
   const rho = data.rho;
   const value = data.value;
   const trend = data.trend;
   const c = model.coefficients;
   const n = i1 - i0;
   const residuals = new Float64Array( n );
   for ( let i = i0; i < i1; ++i )
   {
      const t = trend[i]/band;
      let v = 0;
      for ( let j = c.length - 1; j >= 0; --j )
         v = v*t + c[j];
      let p = 0.5 - (rho[i] - rho0)/w;
      p = (p < 0) ? 0 : ((p > 1) ? 1 : p);
      residuals[i - i0] = value[i] - (v + model.gamma*p);
   }
   const sigma = Math.max( MLRGhostZeroScale( residuals ), MLR_GHOST_WEIGHT_STEP_FLOOR*Math.abs( model.gamma ) );
   const out = new Float64Array( n );
   if ( sigma > 0 )
      MLRBiweightWeights( residuals, sigma, MLR_BIWEIGHT_C, out );
   else
      out.fill( 1 );
   for ( let i = 0; i < n; ++i )
      weight[i0 + i] = out[i];
}

/*
 * Best edge position rho0 of one sector within [-reach, reach], with
 * polarity x gamma > 0: a coarse grid of max( step, w/4 ), then a grid of
 * step px within one coarse step of the best, and a parabola through the
 * best three RSS values. Returns { rho0, rss, model } or null.
 */
function MLRGhostSectorScan( band, i0, i1, weight, w, reach, step, polarity, bandWidth )
{
   function Grid( centre, half, h )
   {
      const count = Math.max( 1, Math.round( half/h ) );
      const rss = new Float64Array( 2*count + 1 ).fill( Infinity );
      let best = 0;
      let found = false;
      for ( let k = -count; k <= count; ++k )
      {
         const x = centre + k*h;
         if ( Math.abs( x ) > reach + 1e-9 )
            continue;
         const m = MLRGhostSectorModel( band, weight, i0, i1, x, w, bandWidth );
         if ( m === null || !(polarity*m.gamma > 0) )
            continue;
         rss[k + count] = m.rss;
         if ( !found || m.rss < rss[best + count] )
         {
            best = k;
            found = true;
         }
      }
      return found ? { x: centre + best*h, k: best, count, rss } : null;
   }
   const coarseStep = Math.max( step, w/4 );
   const coarse = Grid( 0, reach, coarseStep );
   if ( coarse === null )
      return null;
   const fine = (coarseStep > step) ? Grid( coarse.x, coarseStep, step ) : coarse;
   if ( fine === null )
      return null;
   let rho0 = fine.x;
   const bestRss = fine.rss[fine.k + fine.count];
   const fm = (fine.k > -fine.count) ? fine.rss[fine.k - 1 + fine.count] : Infinity;
   const fp = (fine.k < fine.count) ? fine.rss[fine.k + 1 + fine.count] : Infinity;
   if ( fm < Infinity && fp < Infinity )
   {
      const den = fm - 2*bestRss + fp;
      if ( den > 0 )
         rho0 += step*Math.max( -0.5, Math.min( 0.5, 0.5*(fm - fp)/den ) );
   }
   const model = MLRGhostSectorModel( band, weight, i0, i1, rho0, w, bandWidth );
   if ( model === null || !(polarity*model.gamma > 0) )
      return { rho0: fine.x, rss: bestRss, model: MLRGhostSectorModel( band, weight, i0, i1, fine.x, w, bandWidth ) };
   return { rho0, rss: model.rss, model };
}

/*
 * Step of section 7.5 step 4 at a fixed edge (cx, cy, R, edgeWidth) of one
 * full-resolution image: per sector, the edge model with rho0 = 0 (two
 * passes, biweight pixel weights); the step is the biweight location of the
 * sector gammas, stepSigma its standard error, z = polarity x step /
 * stepSigma; level is the biweight location of the outside level alpha.
 *
 * options: band (40/lengthScale), lengthScale (1), sectorCount (72),
 *          polarity (+1: a disc edge, inside brighter; -1: a hole edge),
 *          maxValue, excludeCore, exclude (MLRGhostCollectBand()),
 *          minSectorPixels (12).
 * Returns { step, stepSigma, z, level, sectors, pixels, gammas }.
 */
function MLRGhostEdgeStep( image, width, height, circle, options )
{
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const bandWidth = MLROption( options, "band", MLR_GHOST_BAND/lengthScale );
   const S = MLROption( options, "sectorCount", MLR_SECTOR_COUNT );
   const polarity = MLROption( options, "polarity", 1 );
   const minPixels = MLROption( options, "minSectorPixels", MLR_GHOST_MIN_SECTOR_PIXELS );
   const w = Math.max( MLR_GHOST_MIN_EDGE_WIDTH, (circle.edgeWidth > 0) ? circle.edgeWidth : 1 );
   const band = MLRGhostCollectBand( image, width, height, circle, bandWidth, S, options );
   const weight = new Float64Array( band.count ).fill( 1 );
   const gammas = [];
   const alphas = [];
   for ( let s = 0; s < S; ++s )
   {
      const i0 = band.start[s];
      const i1 = band.start[s + 1];
      if ( i1 - i0 < minPixels )
         continue;
      let m = MLRGhostSectorModel( band, weight, i0, i1, 0, w, bandWidth );
      if ( m === null )
         continue;
      MLRGhostSectorWeights( band, weight, i0, i1, m, 0, w, bandWidth );
      m = MLRGhostSectorModel( band, weight, i0, i1, 0, w, bandWidth );
      if ( m === null )
         continue;
      gammas.push( m.gamma );
      alphas.push( m.alpha );
   }
   if ( gammas.length < 3 )
      return { step: NaN, stepSigma: NaN, z: NaN, level: NaN, sectors: gammas.length, pixels: band.count, gammas };
   const step = MLRBiweightLocation( gammas );
   const scatter = MLRBiweightScale( gammas, step );
   const stepSigma = scatter/Math.sqrt( gammas.length );
   const z = (stepSigma > 0) ? polarity*step/stepSigma : ((polarity*step > 0) ? Infinity : 0);
   return { step, stepSigma, z, level: MLRBiweightLocation( alphas ), sectors: gammas.length, pixels: band.count,
            gammas: Float64Array.from( gammas ) };
}

/*
 * Full-resolution refinement of section 7.5 step 2 for one image, from an
 * initial circle { cx, cy, R } (see the file header): per-sector edge
 * positions in a band of +/-band, the ramp width, and the circle, for
 * `rounds` rounds; then MLRGhostEdgeStep() at the result.
 *
 * options: band (40/lengthScale), lengthScale (1), sectorCount (72),
 *          polarity (+1 or -1), fitCentre (true), rounds (3),
 *          edgeWidth (initial w, 2/lengthScale), maxEdgeWidth (0.8 x the
 *          current band), adaptBand (true: the band grows to 2.5 w, at
 *          most 2 band and 0.3 R, and never past one of the neighbours
 *          [ { cx, cy, R } ]), fixedEdgeWidth (null: w is fitted),
 *          trendCentre, trendOrder (MLRGhostCollectBand()),
 *          reach (the first round's scan half-width, band/2; later rounds
 *          max( 2 w, 4 scan steps )), scanStep (max( 0.05, 0.25/lengthScale
 *          ) px), maxValue, excludeCore, exclude,
 *          minSectorPixels (12).
 * Returns { cx, cy, R, edgeWidth, sigmaR, sigmaX, sigmaY, sectors, rounds,
 *           shift (last change of the circle), step, stepSigma, z, level,
 *           stepSectors } or null when too few sectors had an edge.
 */
function MLRGhostRefineEdge( image, width, height, init, options )
{
   MLRHeartbeat();
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const bandWidth = MLROption( options, "band", MLR_GHOST_BAND/lengthScale );
   const S = MLROption( options, "sectorCount", MLR_SECTOR_COUNT );
   const polarity = MLROption( options, "polarity", 1 );
   const fitCentre = MLROption( options, "fitCentre", true );
   const rounds = MLROption( options, "rounds", MLR_GHOST_ROUNDS );
   const minW = MLR_GHOST_MIN_EDGE_WIDTH;   // image pixels: the pixel itself blurs an edge by 1 px
   const maxWidthOption = MLROption( options, "maxEdgeWidth", null );
   const MaxW = b => Math.max( 2*minW, (maxWidthOption !== null) ? maxWidthOption : 0.8*b );
   const scanStep = MLROption( options, "scanStep", Math.max( 0.05, MLR_GHOST_SCAN_STEP/lengthScale ) );
   const firstReach = MLROption( options, "reach", bandWidth/2 );
   const minPixels = MLROption( options, "minSectorPixels", MLR_GHOST_MIN_SECTOR_PIXELS );
   const adaptBand = MLROption( options, "adaptBand", true );
   const fixedWidth = MLROption( options, "fixedEdgeWidth", null );
   const neighbours = MLROption( options, "neighbours", [] );
   let w = Math.min( MaxW( bandWidth ), Math.max( minW, MLROption( options, "edgeWidth", 2/lengthScale ) ) );
   if ( fixedWidth !== null )
      w = Math.max( minW, fixedWidth );
   let cx = init.cx;
   let cy = init.cy;
   let R = init.R;
   let fit = null;
   let shift = Infinity;
   let round = 0;
   let bandNow = bandWidth;
   for ( ; round < rounds; ++round )
   {
      const band = MLRGhostCollectBand( image, width, height, { cx, cy, R }, bandNow, S, options );
      const weight = new Float64Array( band.count ).fill( 1 );
      const reach = (round === 0) ? firstReach : Math.max( 2*w, 4*scanStep );
      const limit = Math.max( scanStep, Math.min( reach, bandNow - w/2 - 1/lengthScale ) );

      // per-sector edges, two passes with pixel weights
      const rho0 = new Float64Array( S ).fill( NaN );
      for ( let s = 0; s < S; ++s )
      {
         const i0 = band.start[s];
         const i1 = band.start[s + 1];
         if ( i1 - i0 < minPixels )
            continue;
         let scan = MLRGhostSectorScan( band, i0, i1, weight, w, limit, scanStep, polarity, bandNow );
         if ( scan === null || scan.model === null )
            continue;
         MLRGhostSectorWeights( band, weight, i0, i1, scan.model, scan.rho0, w, bandNow );
         scan = MLRGhostSectorScan( band, i0, i1, weight, w, limit, scanStep, polarity, bandNow );
         if ( scan === null || scan.model === null )
            continue;
         rho0[s] = scan.rho0;
      }

      // the ramp width, with the sector edges held, over the sectors whose
      // RSS at the current width is at most 4 x the median (a field star or
      // a nebula knot in a few sectors must not set the width of all)
      const inWidthFit = new Uint8Array( S );
      {
         const rssList = [];
         const rssOf = new Float64Array( S ).fill( NaN );
         for ( let s = 0; s < S; ++s )
            if ( rho0[s] === rho0[s] )
            {
               const m = MLRGhostSectorModel( band, weight, band.start[s], band.start[s + 1], rho0[s], w, bandNow );
               if ( m !== null )
               {
                  rssOf[s] = m.rss;
                  rssList.push( m.rss );
               }
            }
         const medianRss = (rssList.length > 0) ? MLRMedian( rssList ) : 0;
         for ( let s = 0; s < S; ++s )
            inWidthFit[s] = (rssOf[s] === rssOf[s] && rssOf[s] <= MLR_GHOST_WIDTH_RSS_CLIP*medianRss) ? 1 : 0;
      }
      const Total = function( width_ )
      {
         let total = 0;
         for ( let s = 0; s < S; ++s )
         {
            if ( !inWidthFit[s] )
               continue;
            const m = MLRGhostSectorModel( band, weight, band.start[s], band.start[s + 1], rho0[s],
                                           width_, bandNow );
            if ( m !== null )
               total += m.rss;
         }
         return total;
      };
      if ( fixedWidth !== null )
         w = Math.max( minW, fixedWidth );
      else
      {
         // the narrowest width consistent with the data: the smallest w
         // whose RSS is within widthChi2 (9, three sigma) noise variances of
         // the minimum; a weak edge on a slightly misfitted halo then does
         // not drift to a wide ramp that soaks up the trend
         const best = MLRGoldenSectionMinimize( Total, minW, MaxW( bandNow ), { tolerance: 0.02*minW } );
         let pixels = 0;
         let sectors = 0;
         for ( let s = 0; s < S; ++s )
            if ( inWidthFit[s] )
            {
               ++sectors;
               for ( let i = band.start[s]; i < band.start[s + 1]; ++i )
                  pixels += weight[i];
            }
         const dof = pixels - sectors*(band.trendOrder + 2) - 1;
         const limit = best.fx*(1 + MLR_GHOST_WIDTH_CHI2/Math.max( 1, dof ));
         w = best.x;
         if ( Total( minW ) <= limit )
            w = minW;
         else
         {
            let lo = minW;
            let hi = best.x;
            for ( let it = 0; it < 30 && hi - lo > 0.01*minW; ++it )
            {
               const mid = (lo + hi)/2;
               if ( Total( mid ) <= limit )
                  hi = mid;
               else
                  lo = mid;
            }
            w = hi;
         }
      }
      // a wide ramp needs a wider band to separate it from the trend
      // (never beyond the nearest neighbouring edge, less a pixel)
      if ( adaptBand )
      {
         let cap = Math.min( MLR_GHOST_MAX_BAND_FACTOR*bandWidth, MLR_GHOST_MAX_BAND_FRACTION*R );
         for ( const o of neighbours )
            cap = Math.min( cap, Math.abs( o.R - R ) - Math.hypot( o.cx - cx, o.cy - cy ) - 1 );
         bandNow = Math.max( bandWidth, Math.min( cap, MLR_GHOST_BAND_PER_WIDTH*w ) );
      }

      // the circle
      const theta = [];
      const radii = [];
      for ( let s = 0; s < S; ++s )
         if ( rho0[s] === rho0[s] )
         {
            theta.push( MLRSectorAngle( s, S ) );
            radii.push( R + rho0[s] );
         }
      // scale floor: a tenth of the ramp, about the pixelisation of the
      // sector edges
      const f = MLRGhostPolarCircleFit( Float64Array.from( theta ), Float64Array.from( radii ), fitCentre, 0.1*w );
      if ( f === null )
         return null;
      fit = f;
      shift = Math.hypot( f.dx, f.dy, f.R - R );
      cx += f.dx;
      cy += f.dy;
      R = f.R;
      if ( shift < 0.01/lengthScale && round > 0 )
      {
         ++round;
         break;
      }
   }
   if ( fit === null )
      return null;
   const st = MLRGhostEdgeStep( image, width, height, { cx, cy, R, edgeWidth: w },
                                Object.assign( {}, options || {}, { band: bandNow } ) );
   return {
      cx, cy, R, edgeWidth: w, band: bandNow,
      sigmaR: fit.sigmaR, sigmaX: fit.sigmaX, sigmaY: fit.sigmaY,
      sectors: fit.used, rounds: round, shift,
      step: st.step, stepSigma: st.stepSigma, z: st.z, level: st.level, stepSectors: st.sectors
   };
}

// ----------------------------------------------------------------------------
// Grouping
// ----------------------------------------------------------------------------

/*
 * Section 7.5 step 3: groups edges whose offsets scale with their radii
 * (the same u = (dx, dy)/R0) into trains; see the file header for the rule.
 *
 * edges: [ { R0, dx, dy, u: { x, y }, sigmaU, z } ] (MLRMeasureGhostDiscs()).
 * options: groupK (4), groupFloor (0.01), focalRatio (for the tilt).
 * Returns { groups: [ { members: [ edge indices ], u, sigmaU, z } ],
 *           train: { members, u, sigmaU, tilt: { a0, b0 } | null,
 *                    sigmaTilt } | null,
 *           unassigned: [ edge indices ] }.
 */
function MLRGhostGroupTrains( edges, options )
{
   const groupK = MLROption( options, "groupK", MLR_GHOST_GROUP_K );
   const floor = MLROption( options, "groupFloor", MLR_GHOST_GROUP_FLOOR );
   const N = MLROption( options, "focalRatio", null );
   const order = edges.map( ( e, i ) => i ).sort( ( a, b ) => (edges[b].z - edges[a].z) || (a - b) );
   const groups = [];
   function Update( g )
   {
      let sw = 0;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for ( const i of g.members )
      {
         const e = edges[i];
         const wi = 1/Math.max( e.sigmaU*e.sigmaU, 1e-12 );
         sw += wi;
         sx += wi*e.u.x;
         sy += wi*e.u.y;
         sz += e.z;
      }
      g.u = { x: sx/sw, y: sy/sw };
      g.sigmaU = 1/Math.sqrt( sw );
      g.z = sz;
   }
   for ( const i of order )
   {
      const e = edges[i];
      let joined = false;
      for ( const g of groups )
      {
         const tol = Math.max( groupK*Math.hypot( e.sigmaU, g.sigmaU ), floor );
         if ( Math.hypot( e.u.x - g.u.x, e.u.y - g.u.y ) <= tol )
         {
            g.members.push( i );
            Update( g );
            joined = true;
            break;
         }
      }
      if ( !joined )
      {
         const g = { members: [ i ] };
         Update( g );
         groups.push( g );
      }
   }
   let best = -1;
   for ( let k = 0; k < groups.length; ++k )
      if ( best < 0 || groups[k].z > groups[best].z )
         best = k;
   const unassigned = [];
   for ( let k = 0; k < groups.length; ++k )
      if ( k !== best )
         for ( const i of groups[k].members )
            unassigned.push( i );
   unassigned.sort( ( a, b ) => a - b );
   let train = null;
   if ( best >= 0 )
   {
      const g = groups[best];
      let tilt = null;
      let sigmaTilt = NaN;
      if ( N > 0 )
      {
         let sw = 0;
         let sa = 0;
         let sb = 0;
         for ( const i of g.members )
         {
            const e = edges[i];
            const t = MLRTiltFromOffset( e.dx, e.dy, 2*N*e.R0 );
            const st = e.sigmaU/(2*N);
            const wi = 1/Math.max( st*st, 1e-16 );
            sw += wi;
            sa += wi*t.a;
            sb += wi*t.b;
         }
         tilt = { a0: sa/sw, b0: sb/sw };
         sigmaTilt = 1/Math.sqrt( sw );
      }
      train = { members: g.members.slice().sort( ( a, b ) => a - b ), u: g.u, sigmaU: g.sigmaU, tilt, sigmaTilt };
   }
   return { groups, train, unassigned };
}

// ----------------------------------------------------------------------------
// The stage
// ----------------------------------------------------------------------------

/*
 * Inverse-variance mean of the values with positive finite sigma.
 */
function MLRGhostWeightedMean( values, sigmas )
{
   let sw = 0;
   let sv = 0;
   for ( let i = 0; i < values.length; ++i )
   {
      const s = Math.max( sigmas[i], 1e-9 );
      const wi = 1/(s*s);
      sw += wi;
      sv += wi*values[i];
   }
   return { value: sv/sw, sigma: 1/Math.sqrt( sw ) };
}

/*
 * Ghost-disc measurement of section 7.5 for one source with a visible star:
 * the reduced maps, the sector profiles about the star, the edge search,
 * the profile circle fits, the per-channel full-resolution refinement and
 * steps, the hole edges (epsilon > 0), the grouping into a train and its
 * tilt. Nothing is subtracted and no input is modified.
 *
 * channels: array of full-resolution array-likes (one per channel).
 * star: { x, y, rCore } (full-resolution px; MLRMeasureStar()).
 * options:
 *    maps          MLRMaps of the channels (built here when absent)
 *    factor        map factor when the maps are built (MLRMapFactors() of
 *                  the search rMin)
 *    sky           per-channel sky at map resolution (arrays or numbers);
 *                  fitted with MLRFitSkyModel() when absent
 *    focalRatio, sImgUm, hRangeMm, rMin, rMax   the search range
 *                  (MLRGhostSearchRange())
 *    obstruction   epsilon, for the hole edge (0)
 *    lengthScale   (1), band, maxEdges (6), edgeZ (4), ghostZ (5),
 *    maxOffsetFraction (0.12), uStep, sectorMask, levels (per-channel
 *    saturation levels; pixels at or above are skipped), starSigma (0 px,
 *    added to the centre uncertainty of each offset), groupK, groupFloor,
 *    reflectors ([ { id, R0 } ], for reflectorId)
 * Returns {
 *    search: { rMin, rMax, factor, candidates, edgeSearch },
 *    edges: [ { R0, cx, cy, dx, dy, u, sigmaU, band, sigmaR, sigmaCentre, z,
 *               searchZ, isGhost, edgeWidth[], step[], stepSigma[],
 *               stepZ[], level[], perChannel[], hole, reflectorId } ],
 *    train: (MLRGhostGroupTrains().train) | null,
 *    unassigned: [ edge indices ],
 *    ghost: [ { reflectorId, R0, dx, dy, edgeWidth[], step[], z } ] of the
 *           train members (the MLRSource.ghost entries of design 6.3)
 * }
 */
function MLRMeasureGhostDiscs( channels, width, height, star, options )
{
   const nc = channels.length;
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const N = MLROption( options, "focalRatio", null );
   const epsilon = MLROption( options, "obstruction", 0 );
   const edgeZ = MLROption( options, "edgeZ", MLR_GHOST_EDGE_Z );
   const ghostZ = MLROption( options, "ghostZ", MLR_GHOST_Z );
   const maxEdges = MLROption( options, "maxEdges", MLR_GHOST_MAX_EDGES );
   const bandWidth = MLROption( options, "band", MLR_GHOST_BAND/lengthScale );
   const levels = MLROption( options, "levels", null );
   const starSigma = MLROption( options, "starSigma", 0 );
   const rCore = (star.rCore > 0) ? star.rCore : 0;

   const range = MLRGhostSearchRange( Object.assign( {}, options || {}, { rCore, width, height } ) );

   // maps, sky and the detection map
   let maps = MLROption( options, "maps", null );
   if ( maps === null )
   {
      const factor = MLROption( options, "factor", MLRMapFactors( width, height, range.rMin ).fit );
      maps = MLRBuildMaps( channels, width, height, factor );
   }
   const f = maps.factor;
   const mw = maps.width;
   const mh = maps.height;
   const source = (maps.suppressed !== null) ? maps.suppressed : maps.mean;
   let sky = MLROption( options, "sky", null );
   if ( sky === null )
   {
      sky = [];
      for ( let c = 0; c < nc; ++c )
      {
         const model = MLRFitSkyModel( source[c], mw, mh,
                                       { factor: f, fullWidth: width, fullHeight: height,
                                         mask: (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ?
                                               maps.suppressedMask[c] : null } );
         sky.push( MLRRenderSkyModel( model, f ) );
      }
   }
   const detection = new Float64Array( mw*mh );
   for ( let c = 0; c < nc; ++c )
   {
      const m = source[c];
      const s = sky[c];
      for ( let i = 0; i < detection.length; ++i )
         detection[i] += m[i] - ((typeof s === "number") ? s : s[i]);
   }

   // profiles and the edge search (profile units), about the star or, for
   // the second search of design 7.5 step 5 (M9), about options.searchCentre
   // (the fitted pattern centre); the local trend stays about the star
   const searchCentre = MLROption( options, "searchCentre", null ) || star;
   const cxR = MLRToReduced( searchCentre.x, f );
   const cyR = MLRToReduced( searchCentre.y, f );
   const fraction = MLROption( options, "maxOffsetFraction", MLR_GHOST_MAX_OFFSET_FRACTION );
   const minOffsetR = MLR_GHOST_MIN_OFFSET/lengthScale/f;
   const rMinR = range.rMin/f;
   const rMaxR = range.rMax/f;
   const uMax = Math.max( fraction, minOffsetR/Math.max( rMinR, 1e-9 ) );
   const profiles = MLRSectorProfiles( detection, mw, mh, cxR, cyR, { rMax: rMaxR*(1 + uMax) + 3 } );
   const sectorMask = MLROption( options, "sectorMask", null );
   const slopes = MLRGhostLogSlopes( profiles, { sectorMask } );
   const edgeSearch = MLRGhostEdgeSearch( profiles, {
      rMin: rMinR, rMax: rMaxR, sectorMask, slopes, maxOffsetFraction: fraction, minOffset: minOffsetR,
      uStep: MLROption( options, "uStep", MLR_GHOST_U_STEP ), edgeZ
   } );
   const candidates = edgeSearch.candidates.slice( 0, maxEdges );

   // profile circle fits, converted to full resolution
   const inits = [];
   for ( let k = 0; k < candidates.length; ++k )
   {
      const fit = candidates[k].fit;
      inits.push( { cx: searchCentre.x + fit.dx*f, cy: searchCentre.y + fit.dy*f, R: fit.R*f, searchZ: candidates[k].z } );
   }
   // circles tested directly (M9, design 7.5 step 5: the zero order of an
   // accepted lattice's own surface, at its disc radius about its pattern
   // centre), refined like the search's candidates
   for ( const e of MLROption( options, "extraInits", [] ) )
      if ( e.R > rCore && e.R < Math.hypot( width, height ) )
         inits.push( { cx: e.cx, cy: e.cy, R: e.R, searchZ: NaN, direct: true } );

   // full-resolution refinement per channel, for one initial circle and a
   // list of excluded neighbouring edges
   const core = { x: star.x, y: star.y, r: rCore + MLR_GHOST_CORE_MARGIN/lengthScale };
   const trendCentre = { x: star.x, y: star.y };
   function MeasureEdge( init, exclude, reach, neighbours )
   {
      const perChannel = [];
      for ( let c = 0; c < nc; ++c )
         perChannel.push( MLRGhostRefineEdge( channels[c], width, height, init, {
            band: bandWidth, lengthScale, polarity: 1, excludeCore: core, exclude, reach, trendCentre, neighbours,
            maxValue: (levels !== null) ? levels[c] : Infinity } ) );
      // the counted channels
      const counted = [];
      for ( let c = 0; c < nc; ++c )
         if ( perChannel[c] !== null && perChannel[c].z >= ghostZ )
            counted.push( c );
      let best = -1;
      for ( let c = 0; c < nc; ++c )
         if ( perChannel[c] !== null && (best < 0 || perChannel[c].z > perChannel[best].z) )
            best = c;
      if ( best < 0 )
         return null;
      const use = (counted.length > 0) ? counted : [ best ];
      const R0 = MLRGhostWeightedMean( use.map( c => perChannel[c].R ), use.map( c => perChannel[c].sigmaR ) );
      const ex = MLRGhostWeightedMean( use.map( c => perChannel[c].cx ), use.map( c => perChannel[c].sigmaX ) );
      const ey = MLRGhostWeightedMean( use.map( c => perChannel[c].cy ), use.map( c => perChannel[c].sigmaY ) );
      let sharedWidth = 0;
      let band = bandWidth;
      for ( const c of use )
      {
         sharedWidth += perChannel[c].edgeWidth/use.length;
         band = Math.max( band, perChannel[c].band );
      }

      const edgeWidth = new Float64Array( nc ).fill( NaN );
      const step = new Float64Array( nc ).fill( NaN );
      const stepSigma = new Float64Array( nc ).fill( NaN );
      const stepZ = new Float64Array( nc ).fill( NaN );
      const level = new Float64Array( nc ).fill( NaN );
      const channelResults = [];
      for ( let c = 0; c < nc; ++c )
      {
         const r = perChannel[c];
         if ( use.indexOf( c ) >= 0 )
         {
            edgeWidth[c] = r.edgeWidth;
            step[c] = r.step;
            stepSigma[c] = r.stepSigma;
            stepZ[c] = r.z;
            level[c] = r.level;
            channelResults.push( { R0: r.R, cx: r.cx, cy: r.cy, sigmaR: r.sigmaR, sigmaX: r.sigmaX, sigmaY: r.sigmaY,
                                   edgeWidth: r.edgeWidth, step: r.step, stepSigma: r.stepSigma, z: r.z,
                                   level: r.level, counted: true, sectors: r.sectors } );
         }
         else
         {
            // measured at the shared circle
            const st = MLRGhostEdgeStep( channels[c], width, height,
                                         { cx: ex.value, cy: ey.value, R: R0.value, edgeWidth: sharedWidth },
                                         { band: bandWidth, lengthScale, polarity: 1, excludeCore: core, exclude, trendCentre,
                                           maxValue: (levels !== null) ? levels[c] : Infinity } );
            edgeWidth[c] = sharedWidth;
            step[c] = st.step;
            stepSigma[c] = st.stepSigma;
            stepZ[c] = st.z;
            level[c] = st.level;
            channelResults.push( { R0: (r !== null) ? r.R : NaN, cx: (r !== null) ? r.cx : NaN,
                                   cy: (r !== null) ? r.cy : NaN, sigmaR: NaN, sigmaX: NaN, sigmaY: NaN,
                                   edgeWidth: sharedWidth, step: st.step, stepSigma: st.stepSigma, z: st.z,
                                   level: st.level, counted: false, sectors: st.sectors } );
         }
      }
      let z = -Infinity;
      for ( let c = 0; c < nc; ++c )
         if ( stepZ[c] === stepZ[c] && stepZ[c] > z )
            z = stepZ[c];
      const dx = ex.value - star.x;
      const dy = ey.value - star.y;
      const sigmaOffset = Math.hypot( ex.sigma, ey.sigma, starSigma*Math.SQRT2 );
      const u = { x: dx/R0.value, y: dy/R0.value };
      const sigmaU = Math.hypot( sigmaOffset/R0.value, Math.hypot( u.x, u.y )*R0.sigma/R0.value );
      return {
         R0: R0.value, cx: ex.value, cy: ey.value, dx, dy, u, sigmaU, band,
         sigmaR: R0.sigma, sigmaCentre: Math.hypot( ex.sigma, ey.sigma ), z, searchZ: init.searchZ,
         isGhost: z >= ghostZ, edgeWidth, step, stepSigma, stepZ, level, perChannel: channelResults,
         hole: null, reflectorId: null
      };
   }
   function ExclusionOf( e )
   {
      let w = 0;
      for ( let c = 0; c < nc; ++c )
         if ( e.edgeWidth[c] > w )
            w = e.edgeWidth[c];
      return { cx: e.cx, cy: e.cy, R: e.R0, halfWidth: w/2 + 1 };
   }

   // the same physical edge found from two candidates (the wide red rim of
   // a disc, a shoulder): keep the stronger
   function Dedupe( list )
   {
      const out = [];
      for ( const e of list.slice().sort( ( a, b ) => (b.z - a.z) || (a.initIndex - b.initIndex) ) )
      {
         let duplicate = false;
         for ( const k of out )
         {
            const tol = Math.max( f, ExclusionOf( k ).halfWidth );
            if ( Math.abs( e.R0 - k.R0 ) <= tol && Math.hypot( e.cx - k.cx, e.cy - k.cy ) <= tol )
               duplicate = true;
         }
         if ( !duplicate )
            out.push( e );
      }
      return out.sort( ( a, b ) => a.initIndex - b.initIndex );
   }

   // pass 1: every candidate alone; pass 2: again, without the pixels near
   // the other significant edges of pass 1 (a neighbouring disc must not
   // bend the trend of a band), for the edges whose band such an edge
   // crosses
   const first = [];
   for ( let k = 0; k < inits.length; ++k )
   {
      const e = MeasureEdge( inits[k], [], Math.max( 2*f, bandWidth/2 ), inits.filter( ( o, j ) => j !== k ) );
      if ( e !== null )
      {
         e.initIndex = k;
         first.push( e );
      }
   }
   const distinct = Dedupe( first );
   const edges = [];
   for ( const e of distinct )
   {
      const exclude = [];
      for ( const o of distinct )
         if ( o !== e && o.isGhost )
         {
            const x = ExclusionOf( o );
            const d = Math.hypot( x.cx - e.cx, x.cy - e.cy );
            if ( x.R + d + x.halfWidth >= e.R0 - e.band && x.R - d - x.halfWidth <= e.R0 + e.band )
               exclude.push( x );
         }
      let again = e;
      if ( exclude.length > 0 )
      {
         again = MeasureEdge( { cx: e.cx, cy: e.cy, R: e.R0, searchZ: e.searchZ }, exclude, undefined,
                              distinct.filter( o => o !== e ).map( o => ( { cx: o.cx, cy: o.cy, R: o.R0 } ) ) );
         if ( again !== null )
            again.initIndex = e.initIndex;
      }
      if ( again !== null )
         edges.push( again );
   }
   const kept = Dedupe( edges );
   kept.sort( ( a, b ) => a.R0 - b.R0 );
   for ( const e of kept )
      delete e.initIndex;

   // hole edges of the ghost discs
   if ( epsilon > 0 )
      for ( const e of kept )
      {
         if ( !e.isGhost )
            continue;
         let Rh = epsilon*e.R0;
         if ( N > 0 )
         {
            const NA = MLRNumericalAperture( N );
            Rh = 2*N*e.R0*epsilon*NA/Math.sqrt( 1 - epsilon*epsilon*NA*NA );
         }
         // a hole sits deep in the halo: a narrower band (a fifth of its
         // radius) and sectors of at least 3 px of arc
         const holeBand = Math.min( bandWidth, MLR_GHOST_HOLE_BAND_FRACTION*Rh );
         const holeSectors = Math.max( 24, Math.min( MLR_SECTOR_COUNT, Math.round( 2*Math.PI*Rh/3 ) ) );
         const perChannel = [];
         let best = null;
         for ( let c = 0; c < nc; ++c )
         {
            const r = MLRGhostRefineEdge( channels[c], width, height, { cx: e.cx, cy: e.cy, R: Rh },
                                          { band: holeBand, lengthScale, polarity: -1, fitCentre: false, adaptBand: false,
                                            sectorCount: holeSectors,
                                            excludeCore: core, reach: holeBand/2, trendCentre,
                                            fixedEdgeWidth: (e.edgeWidth[c] > 0) ? e.edgeWidth[c] : null,
                                            maxValue: (levels !== null) ? levels[c] : Infinity } );
            perChannel.push( (r === null) ? null :
                             { R: r.R, sigmaR: r.sigmaR, edgeWidth: r.edgeWidth, step: r.step,
                               stepSigma: r.stepSigma, z: r.z } );
            if ( r !== null && (best === null || r.z > best.z) )
               best = r;
         }
         e.hole = {
            expectedR: Rh,
            R: (best !== null) ? best.R : NaN,
            sigmaR: (best !== null) ? best.sigmaR : NaN,
            z: (best !== null) ? best.z : NaN,
            found: best !== null && best.z >= ghostZ,
            perChannel
         };
      }

   // reflector ids, nearest predicted R0 within 15 %, each reflector once
   const reflectors = MLROption( options, "reflectors", null );
   if ( reflectors !== null )
   {
      const taken = new Set();
      for ( const e of kept.filter( e => e.isGhost ).sort( ( a, b ) => b.z - a.z ) )
      {
         let bestId = null;
         let bestD = Infinity;
         for ( const r of reflectors )
            if ( r.R0 > 0 && !taken.has( r.id ) )
            {
               const d = Math.abs( e.R0/r.R0 - 1 );
               if ( d <= MLR_GHOST_REFLECTOR_TOLERANCE && d < bestD )
               {
                  bestD = d;
                  bestId = r.id;
               }
            }
         if ( bestId !== null )
         {
            e.reflectorId = bestId;
            taken.add( bestId );
         }
      }
   }

   // trains among the ghost edges
   const ghostIndices = [];
   for ( let i = 0; i < kept.length; ++i )
      if ( kept[i].isGhost )
         ghostIndices.push( i );
   const grouping = MLRGhostGroupTrains( ghostIndices.map( i => kept[i] ),
                                         { groupK: MLROption( options, "groupK", MLR_GHOST_GROUP_K ),
                                           groupFloor: MLROption( options, "groupFloor", MLR_GHOST_GROUP_FLOOR ),
                                           focalRatio: N } );
   let train = null;
   if ( grouping.train !== null )
      train = Object.assign( {}, grouping.train, { members: grouping.train.members.map( i => ghostIndices[i] ) } );
   const unassigned = grouping.unassigned.map( i => ghostIndices[i] );
   const ghost = (train === null) ? [] : train.members.map( i =>
   {
      const e = kept[i];
      return { reflectorId: e.reflectorId, R0: e.R0, dx: e.dx, dy: e.dy, edgeWidth: Array.from( e.edgeWidth ),
               step: Array.from( e.step ), z: e.z };
   } );

   return {
      search: { rMin: range.rMin, rMax: range.rMax, fromPhysics: range.fromPhysics, factor: f,
                candidates: edgeSearch.candidates, edgeSearch },
      edges: kept,
      train,
      unassigned,
      ghost
   };
}

// ----------------------------------------------------------------------------
// The ghost stage on its own maps (M9, design 7.5: the wiring fix)
// ----------------------------------------------------------------------------

/*
 * MLRMeasureGhostDiscs() on a crop about the source with maps at the ghost
 * factor (design 7.5 fix, steps 1 and 2): the crop has half-size
 * rMax (1 + uMax) + margin about the search centre, clipped by the frame,
 * with its origin on the factor's block lattice; the sky comes from the
 * pipeline's analytic sky models (options.skyModels, MLRFitSkyModel() of the
 * fit maps, evaluated on the crop's grid, with their suppressedOffset), not
 * from a refit on the crop. Every result is in full-frame coordinates.
 *
 * options: those of MLRMeasureGhostDiscs() (except maps, sky, factor),
 *          ghostFactor (default MLRMapFactors( W, H, rMin ).fit), skyModels,
 *          margin (px, 2 band + 16).
 * Returns the MLRMeasureGhostDiscs() result with search.crop and
 * search.factor, plus crop and maps (the crop's maps with options.keepMaps,
 * else null).
 */
function MLRMeasureGhostDiscsCrop( channels, width, height, star, options )
{
   MLRHeartbeat();
   const nc = channels.length;
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const rCore = (star.rCore > 0) ? star.rCore : 0;
   const range = MLRGhostSearchRange( Object.assign( {}, options || {}, { rCore, width, height } ) );
   const f = Math.max( 1, Math.round( MLROption( options, "ghostFactor", MLRMapFactors( width, height, range.rMin ).fit ) ) );
   const fraction = MLROption( options, "maxOffsetFraction", MLR_GHOST_MAX_OFFSET_FRACTION );
   const uMax = Math.max( fraction, MLR_GHOST_MIN_OFFSET/lengthScale/Math.max( range.rMin, 1e-9 ) );
   const band = MLROption( options, "band", MLR_GHOST_BAND/lengthScale );
   const margin = MLROption( options, "margin", 2*band*MLR_GHOST_MAX_BAND_FACTOR + 16/lengthScale );
   const centre = MLROption( options, "searchCentre", null ) || star;
   let reach = range.rMax*(1 + uMax) + margin;
   for ( const e of MLROption( options, "extraInits", [] ) )
      reach = Math.max( reach, Math.hypot( e.cx - centre.x, e.cy - centre.y ) + 1.3*e.R + margin );
   let x0 = Math.max( 0, Math.floor( (centre.x - reach)/f )*f );
   let y0 = Math.max( 0, Math.floor( (centre.y - reach)/f )*f );
   const x1 = Math.min( width, Math.ceil( (centre.x + reach + 1)/f )*f );
   const y1 = Math.min( height, Math.ceil( (centre.y + reach + 1)/f )*f );
   const cw = x1 - x0;
   const ch = y1 - y0;
   const crop = { x0, y0, width: cw, height: ch };
   const sub = [];
   for ( let c = 0; c < nc; ++c )
   {
      const a = new Float32Array( cw*ch );
      const src = channels[c];
      for ( let j = 0; j < ch; ++j )
      {
         const o = (y0 + j)*width + x0;
         if ( src.subarray )
            a.set( src.subarray( o, o + cw ), j*cw );
         else
            for ( let i = 0; i < cw; ++i )
               a[j*cw + i] = src[o + i];
      }
      sub.push( a );
   }
   const maps = MLRBuildMaps( sub, cw, ch, f );
   const skyModels = MLROption( options, "skyModels", null );
   let sky = null;
   if ( skyModels !== null )
   {
      sky = [];
      for ( let c = 0; c < nc; ++c )
      {
         const m = skyModels[c];
         const off = (maps.suppressed !== null) ? (m.suppressedOffset || 0) : 0;
         const s = new Float64Array( maps.width*maps.height );
         for ( let j = 0, q = 0; j < maps.height; ++j )
         {
            const y = y0 + MLRBlockCentre( j, f, ch );
            for ( let i = 0; i < maps.width; ++i, ++q )
               s[q] = MLRSkyModelValue( m, x0 + MLRBlockCentre( i, f, cw ), y ) + off;
         }
         sky.push( s );
      }
   }
   const shift = p => ( { x: p.x - x0, y: p.y - y0 } );
   const o = Object.assign( {}, options || {}, {
      maps, sky,
      rMin: range.rMin, rMax: range.rMax,
      searchCentre: (MLROption( options, "searchCentre", null ) !== null) ? shift( options.searchCentre ) : null,
      extraInits: MLROption( options, "extraInits", [] ).map( e => ( { cx: e.cx - x0, cy: e.cy - y0, R: e.R } ) )
   } );
   delete o.skyModels;
   const s0 = shift( star );
   const r = MLRMeasureGhostDiscs( sub, cw, ch, { x: s0.x, y: s0.y, rCore }, o );
   for ( const e of r.edges )
   {
      e.cx += x0;
      e.cy += y0;
      for ( const p of e.perChannel )
         if ( p.cx === p.cx )
         {
            p.cx += x0;
            p.cy += y0;
         }
   }
   r.search.crop = crop;
   r.search.factor = f;
   r.search.maxOffsetFraction = fraction;
   r.crop = crop;
   // the crop's maps on request (a Sirius crop at factor 3 holds 2.5 MP per
   // channel; the crop's pixels are never kept)
   r.maps = MLROption( options, "keepMaps", false ) ? maps : null;
   return r;
}

/*
 * Merges the edges of two ghost measurements of one source (design 7.5 step
 * 5): an edge of b within max( 2 % of R, its half edge width + 1 px ) of an
 * edge of a in radius and centre is the same edge; the stronger is kept.
 * Returns a new array sorted by radius.
 */
function MLRMergeGhostEdges( a, b )
{
   const out = a.slice();
   for ( const e of b )
   {
      let same = -1;
      for ( let k = 0; k < out.length; ++k )
      {
         const o = out[k];
         let w = 0;
         for ( const v of o.edgeWidth )
            if ( v > w )
               w = v;
         const tol = Math.max( 0.02*o.R0, w/2 + 1 );
         if ( Math.abs( e.R0 - o.R0 ) <= tol && Math.hypot( e.cx - o.cx, e.cy - o.cy ) <= tol )
            same = k;
      }
      if ( same < 0 )
         out.push( e );
      else if ( e.z > out[same].z )
         out[same] = e;
   }
   return out.sort( ( p, q ) => p.R0 - q.R0 );
}

/*
 * The ghost stage of one source (design 7.5, M9): the search about the star
 * at maxOffsetFraction 0.12, again at 0.30 when the first finds no
 * ghost-strength edge (two tiers), each on its own crop maps.
 * options: those of MLRMeasureGhostDiscsCrop(); offsetTiers ([ 0.12, 0.30 ]).
 * Returns the chosen measurement with search.tiers: [ { fraction, ghosts } ].
 */
function MLRMeasureSourceGhost( channels, width, height, star, options )
{
   MLRHeartbeat( "ghostEdges" );
   const tiers = MLROption( options, "offsetTiers", [ MLR_GHOST_MAX_OFFSET_FRACTION, 0.30 ] );
   let r = null;
   const log = [];
   for ( const fraction of tiers )
   {
      r = MLRMeasureGhostDiscsCrop( channels, width, height, star,
                                    Object.assign( {}, options || {}, { maxOffsetFraction: fraction } ) );
      const ghosts = r.edges.filter( e => e.isGhost ).length;
      log.push( { fraction, ghosts, edges: r.edges.length } );
      if ( ghosts > 0 )
         break;
   }
   r.search.tiers = log;
   return r;
}

#endif   // __MLRGhostDisc_js

// ----------------------------------------------------------------------------
// EOF MLRGhostDisc.js - Released 2026-12-30
