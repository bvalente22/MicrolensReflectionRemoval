// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRLocal.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.16
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Star-local measurements on the reduced maps (design section 7.4) and the
 * frame sky model (section 7.2):
 *
 *    MLRSectorProfiles()   polar resampling of a map about the star
 *    MLRStreakMask()       two-fold symmetric streaks, spider angles
 *    MLRHaloEstimate()     robust azimuthal halo H(r)
 *    MLRFitSkyModel()      robust quadratic sky through the lowest quartile
 *
 * Milestone M3. Milestone M5 adds the star centre and core of section 7.3,
 * on full-resolution data:
 *
 *    MLRSaturationLevels() automatic saturation level per channel
 *    MLRStarCore()         saturated blob, centroid, rSaturated, rCore
 *    MLRStarCentre()       point-symmetry centre on a 0.5 px grid
 *    MLRMeasureStar()      the three together, as section 7.3 runs them
 *
 * The M3 functions take the centre and rCore from the caller.
 *
 * Units: every function works in the pixel coordinates of the map it is
 * given (reduced pixels for a reduced map), with pixel centres at integers.
 * MLRToReduced()/MLRToFull() of MLRMaps.js convert a full-resolution star
 * position; MLRStreakAnnulus() converts the section 7.4 radii.
 *
 * Design choices where sections 7.2 and 7.4 are silent (reported):
 *
 * - The sky model lives here, not in MLRMaps.js: section 6.1 lists it under
 *   MLRLocal although section 7.2 describes it with the maps.
 * - Profiles subtract the sky (options.sky) before any statistic, so H(r) is
 *   the halo alone, as the Leftover view I - sky - H - C needs. A profile
 *   cell is the mean of the map pixels whose centres fall in it; an empty
 *   cell (small radii, where a 5-degree sector is narrower than a pixel) is
 *   the bilinear value at the cell centre; a cell outside the image is NaN
 *   and drops out of every statistic, which handles partial rings.
 * - Streak ratios use the sky-subtracted profiles. The robust z-score uses
 *   centre = median and scale = max( 1.4826 x median |ratio - centre| over
 *   the sectors at or below the centre, minScale ), minScale 0.01, both over
 *   the sectors not yet flagged, iterated until the flagged set is stable.
 *   Both are choices: with nebula in 40 % of the sectors plus streaks, more
 *   than half of the sectors sit above the clean level, a single median
 *   lands among them, a two-sided MAD grows about tenfold, and 35 % streaks
 *   then go unmasked. The floor keeps noise-free synthetic data or a
 *   slightly elliptical halo from masking most sectors. Sectors that cannot
 *   be evaluated (fewer than 3 annulus bins) are not masked.
 * - Halo: when fewer than minUnmasked (8) sectors survive the mask, all
 *   sectors are used and the result says so. "Smoothed over 5 bins" is a
 *   centred 5-bin local linear fit of log H against log r, which is exact
 *   for a power law (a plain running mean biases a r^-2.5 halo by about +3 %
 *   in the 1-pixel bins at small radii); where a value in the window is not
 *   positive it falls back to the running mean. "Made non-increasing" is a
 *   weighted isotonic (pool-adjacent-violators) regression, which does not
 *   carry the downward bias of a running minimum.
 * - The 25th percentile across sectors sits about 0.67 sigma_cell below the
 *   halo for noise sigma_cell per profile cell. The halo adds that back from
 *   the cells' own standard errors (an addition to section 7.4; noiseZ 0
 *   turns it off).
 * - Sky model: "the lowest quartile of the suppressed map" is taken per zone
 *   on a 4 x 4 grid of zones, so a frame-wide gradient does not confine the
 *   selection to one corner. That selection gives the first quadratic; then
 *   five passes refit with biweight weights, sigma from the negative
 *   residuals only (1.4826 x their median absolute value) and positive
 *   residuals above 2.5 sigma rejected. This centres the surface on the sky
 *   rather than on the lower quartile of the noise. sigma (sigmaSky) is the
 *   residual scatter of the map the model was fitted to; pixelSigma, when a
 *   sigma map is given, is the median per-pixel noise over the sky pixels.
 *   With the mean map given, the surface is moved from the 25th-percentile
 *   level to the true sky level (levelOffset).
 * - A halo whose wings stay above the reduced-map noise across the whole
 *   frame is degenerate with a quadratic sky; the fit then absorbs part of
 *   it. The sky model is frame-wide by design (section 7.2); the lattice fit
 *   does not depend on it (ring demeaning and its own polynomial terms).
 */

#ifndef __MLRLocal_js
#define __MLRLocal_js

#include "MLRNumerics.js"
#include "MLRMaps.js"

#define MLR_STREAK_Z                3
#define MLR_STREAK_MIN_SCALE        0.01
#define MLR_STREAK_CORE_MARGIN      10      // full-resolution pixels beyond rCore
#define MLR_STREAK_DISC_FRACTION    0.9     // of R0min
#define MLR_STREAK_DEFAULT_OUTER    300     // full-resolution pixels, no disc known
#define MLR_STREAK_MIN_BINS         3
#define MLR_STREAK_ITERATIONS       10
#define MLR_HALO_PERCENTILE         0.25
#define MLR_HALO_SMOOTH_BINS        5
#define MLR_HALO_MIN_SECTORS        3
#define MLR_HALO_MIN_UNMASKED       8
#define MLR_HALO_NOISE_Z            0.6745  // -Phi^-1( 0.25 )
#define MLR_SKY_ZONES               4
#define MLR_SKY_PASSES              5
#define MLR_SKY_CLIP                2.5
#define MLR_SKY_TERMS               6
#define MLR_SAT_FRACTION            0.98    // of the channel maximum
#define MLR_SAT_MIN_PIXELS          5
#define MLR_CORE_MARGIN             3       // rCore = rSaturated + 3 px
#define MLR_CORE_SEARCH_RADIUS      10      // px about the seed
#define MLR_CORE_MIN_UNSATURATED    2       // px, unsaturated rCore before the margin
#define MLR_SYMMETRY_INNER_MARGIN   2       // annulus rCore + 2 ... 2 rCore
#define MLR_SYMMETRY_GRID_HALF      2       // px, half-width of the 0.5 px grid
#define MLR_SYMMETRY_MAX_MOVES      4
#define MLR_SYMMETRY_MIN_PAIRS      16
#define MLR_PLATEAU_TOLERANCE       0.10    // plateauTolerance (design 7.3, M9b)
#define MLR_PLATEAU_MIN_PIXELS      20      // plateauMinPixels
#define MLR_PLATEAU_MAX_PIXELS      262144
#define MLR_FLAT_TOP_TOLERANCE      0.02    // flatTopTolerance (design 7.28, D138; M11g)
#define MLR_FLAT_TOP_MIN_PIXELS     20      // flatTopMinPixels
#define MLR_FLAT_TOP_LEVEL          0.90    // flatTopLevel: of the summed saturation levels
#define MLR_FLAT_TOP_OVER_BLOB      4       // flatTopOverBlob: of the saturated blob's pixels

// ----------------------------------------------------------------------------
// Sector profiles
// ----------------------------------------------------------------------------

/*
 * Polar resampling of a width x height map about (cx, cy): sectorCount
 * sectors (72, of 5 degrees) and radial bins of width
 * max( minBinWidth, binFraction x r ) (1 and 0.02), out to rMax (default:
 * the farthest image corner).
 *
 * Radial correction (on by default): at small radii a bin of one pixel
 * spans a large part of the halo gradient, and which pixels fall in a cell
 * depends on the sector, which would show up as false streaks along the
 * pixel axes. Each cell mean is therefore moved from its pixels' mean radius
 * to the bin centre with the slope of the all-sector median profile
 * (central differences): value += slope_k x (centre_k - meanRadius).
 *
 * options: sectorCount, rMax, binFraction, minBinWidth,
 *          sky (null, a number, or an array-like the size of the map;
 *               subtracted first), fillEmpty (true), radialCorrection (true).
 *
 * Returns { cx, cy, sectorCount, binCount, edges, centres, spec,
 *           values: Float64Array( binCount x sectorCount ), bin-major,
 *                   NaN where the cell is outside the image,
 *           counts: Int32Array, pixels per cell (0 for a filled cell),
 *           meanRadius: Float64Array, per cell,
 *           standardErrors: Float64Array, per cell: the standard error of
 *                   the cell mean from its pixels' scatter about the local
 *                   radial trend; NaN below 2 pixels }.
 * Cost: one pass over the pixels within rMax of the centre.
 */
function MLRSectorProfiles( map, width, height, cx, cy, options )
{
   const sectorCount = MLROption( options, "sectorCount", MLR_SECTOR_COUNT );
   const spec = MLRRadialBinSpec( options );
   const farthest = Math.sqrt( Math.pow( Math.max( cx, width - 1 - cx ), 2 ) + Math.pow( Math.max( cy, height - 1 - cy ), 2 ) );
   const rMax = MLROption( options, "rMax", farthest );
   const sky = MLROption( options, "sky", null );
   const fillEmpty = MLROption( options, "fillEmpty", true );
   const radialCorrection = MLROption( options, "radialCorrection", true );
   if ( sky !== null && typeof sky !== "number" && sky.length !== width*height )
      throw new Error( "MLRSectorProfiles(): the sky array has " + sky.length + " values for a " + width + "x" + height + " map" );

   const edges = MLRRadialBinEdges( rMax, spec );
   const binCount = edges.length - 1;
   const S = sectorCount;
   const sums = new Float64Array( binCount*S );
   const squares = new Float64Array( binCount*S );
   const radii = new Float64Array( binCount*S );
   const radii2 = new Float64Array( binCount*S );
   const products = new Float64Array( binCount*S );
   const counts = new Int32Array( binCount*S );

   const xa = Math.max( 0, Math.floor( cx - rMax ) );
   const xb = Math.min( width - 1, Math.ceil( cx + rMax ) );
   const ya = Math.max( 0, Math.floor( cy - rMax ) );
   const yb = Math.min( height - 1, Math.ceil( cy + rMax ) );
   // Per-pixel loop: no global lookups (they are slow in a Node vm context).
   // The bin and sector expressions are those of MLRRadialBinIndex() and
   // MLRSectorIndex(); the tests check that the cell counts agree with them.
   const sqrt = Math.sqrt;
   const log = Math.log;
   const atan2 = Math.atan2;
   const floor = Math.floor;
   const twoPi = 2*Math.PI;
   const rLinear = spec.rLinear;
   const minWidth = spec.minWidth;
   const nLinear = spec.nLinear;
   const logStep = spec.logStep;
   const skyArray = (sky !== null && typeof sky !== "number") ? sky : null;
   const skyConstant = (typeof sky === "number") ? sky : 0;
   for ( let y = ya; y <= yb; ++y )
   {
      MLRHeartbeat();
      const dy = y - cy;
      for ( let x = xa; x <= xb; ++x )
      {
         const dx = x - cx;
         const r = sqrt( dx*dx + dy*dy );
         if ( r > rMax )
            continue;
         const i = y*width + x;
         const v = map[i] - ((skyArray !== null) ? skyArray[i] : skyConstant);
         if ( v !== v )
            continue;
         const k = (r < rLinear) ? floor( r/minWidth ) : nLinear + floor( log( r/rLinear )/logStep );
         let a = atan2( dy, dx );
         if ( a < 0 )
            a += twoPi;
         let s = floor( a*S/twoPi );
         if ( s >= S )
            s = S - 1;
         const cell = k*S + s;
         sums[cell] += v;
         squares[cell] += v*v;
         radii[cell] += r;
         radii2[cell] += r*r;
         products[cell] += v*r;
         ++counts[cell];
      }
   }

   const values = new Float64Array( binCount*S );
   const meanRadius = new Float64Array( binCount*S );
   const centres = new Float64Array( binCount );
   for ( let k = 0; k < binCount; ++k )
   {
      const rm = (edges[k] + edges[k + 1])/2;
      centres[k] = rm;
      for ( let s = 0; s < S; ++s )
      {
         const cell = k*S + s;
         meanRadius[cell] = rm;
         if ( counts[cell] > 0 )
         {
            values[cell] = sums[cell]/counts[cell];
            meanRadius[cell] = radii[cell]/counts[cell];
         }
         else if ( fillEmpty )
         {
            const a = MLRSectorAngle( s, S );
            const x = cx + rm*Math.cos( a );
            const y = cy + rm*Math.sin( a );
            let v = MLRBilinearAt( map, width, height, x, y );
            if ( sky !== null )
               v -= (typeof sky === "number") ? sky : MLRBilinearAt( sky, width, height, x, y );
            values[cell] = v;
         }
         else
            values[cell] = NaN;
      }
   }

   // slope of the all-sector median profile, for the radial correction and
   // the detrended cell scatter
   const slopes = new Float64Array( binCount ).fill( NaN );
   if ( binCount > 1 )
   {
      const median = new Float64Array( binCount ).fill( NaN );
      const a = new Float64Array( S );
      for ( let k = 0; k < binCount; ++k )
      {
         let n = 0;
         for ( let s = 0; s < S; ++s )
         {
            const v = values[k*S + s];
            if ( v === v )
               a[n++] = v;
         }
         if ( n > 0 )
            median[k] = MLRMedianOfPrefix( a, n );
      }
      for ( let k = 0; k < binCount; ++k )
      {
         const k0 = Math.max( 0, k - 1 );
         const k1 = Math.min( binCount - 1, k + 1 );
         slopes[k] = (median[k1] - median[k0])/(centres[k1] - centres[k0]);
      }
   }

   // standard error of each cell mean, from the pixel scatter about the
   // local radial trend: var( v - slope r ) / (n - 1)
   const standardErrors = new Float64Array( binCount*S ).fill( NaN );
   for ( let k = 0; k < binCount; ++k )
   {
      const slope = (slopes[k] === slopes[k]) ? slopes[k] : 0;
      for ( let s = 0; s < S; ++s )
      {
         const cell = k*S + s;
         const n = counts[cell];
         if ( n < 2 )
            continue;
         const mv = sums[cell]/n;
         const mr = radii[cell]/n;
         const varV = squares[cell]/n - mv*mv;
         const varR = radii2[cell]/n - mr*mr;
         const cov = products[cell]/n - mv*mr;
         const residual = varV - 2*slope*cov + slope*slope*varR;
         standardErrors[cell] = Math.sqrt( Math.max( 0, residual )/(n - 1) );
      }
   }

   if ( radialCorrection )
      for ( let k = 0; k < binCount; ++k )
      {
         const slope = slopes[k];
         if ( slope !== slope )
            continue;
         for ( let s = 0; s < S; ++s )
         {
            const cell = k*S + s;
            if ( counts[cell] > 0 )
               values[cell] += slope*(centres[k] - meanRadius[cell]);
         }
      }
   return { cx, cy, sectorCount: S, binCount, edges, centres, spec, values, counts, meanRadius, standardErrors };
}

// ----------------------------------------------------------------------------
// Streak mask
// ----------------------------------------------------------------------------

/*
 * Annulus of the streak test, section 7.4, in reduced pixels:
 * rCore + 10 ... 0.9 R0min, or rCore + 10 ... 300 when no disc radius is
 * known (R0min undefined, null or not positive). rCore and R0min are in
 * full-resolution pixels.
 */
function MLRStreakAnnulus( rCore, R0min, factor )
{
   const outer = (R0min !== undefined && R0min !== null && R0min > 0) ?
                     MLR_STREAK_DISC_FRACTION*R0min : MLR_STREAK_DEFAULT_OUTER;
   return { rInner: (rCore + MLR_STREAK_CORE_MARGIN)/factor, rOuter: outer/factor };
}

/*
 * Streak mask of section 7.4 from sector profiles. In the annulus
 * rInner ... rOuter (bin centres, in profile units), each bin's values are
 * divided by the median over the sectors; each sector's median ratio becomes
 * a robust z-score across sectors. Sectors with |z| > streakZ, their
 * 180-degree partners and the sectors within spiderHalfWidth of each spider
 * angle (and its partner) are masked at all radii.
 *
 * options: rInner, rOuter (required), streakZ (3), minScale (0.01),
 *          spiderAngles (degrees, same convention as MLRSectorIndex(), []),
 *          spiderHalfWidth (degrees, 2.5),
 *          lowerScale (true: the scale comes from the sectors at or below
 *                      the centre; false: the plain MAD of all sectors).
 *
 * Returns { masked: Uint8Array( sectorCount ), streak: Uint8Array (masked by
 *           their own z), z: Float64Array, ratio: Float64Array (NaN when not
 *           evaluated), centre, scale, binsUsed, evaluated }.
 */
function MLRStreakMask( profiles, options )
{
   const rInner = MLROption( options, "rInner", NaN );
   const rOuter = MLROption( options, "rOuter", NaN );
   if ( !(rInner >= 0) || !(rOuter >= 0) )
      throw new Error( "MLRStreakMask(): rInner and rOuter are required" );
   const streakZ = MLROption( options, "streakZ", MLR_STREAK_Z );
   const minScale = MLROption( options, "minScale", MLR_STREAK_MIN_SCALE );
   const spiderAngles = MLROption( options, "spiderAngles", [] );
   const spiderHalfWidth = MLROption( options, "spiderHalfWidth", 2.5 );
   const lowerScale = MLROption( options, "lowerScale", true );

   const S = profiles.sectorCount;
   const half = S >>> 1;
   const masked = new Uint8Array( S );
   const streak = new Uint8Array( S );
   const z = new Float64Array( S ).fill( NaN );
   const ratio = new Float64Array( S ).fill( NaN );

   // bins in the annulus
   const bins = [];
   for ( let k = 0; k < profiles.binCount; ++k )
      if ( profiles.centres[k] >= rInner && profiles.centres[k] <= rOuter )
         bins.push( k );

   // ratio of every cell to its bin's all-sector median
   const nb = bins.length;
   const ratios = new Float64Array( nb*S ).fill( NaN );
   const a = new Float64Array( S );
   let binsUsed = 0;
   for ( let b = 0; b < nb; ++b )
   {
      const row = bins[b]*S;
      let n = 0;
      for ( let s = 0; s < S; ++s )
      {
         const v = profiles.values[row + s];
         if ( v === v )
            a[n++] = v;
      }
      if ( n < 3 )
         continue;
      const m = MLRMedianOfPrefix( a, n );
      if ( !(m > 0) )
         continue;
      ++binsUsed;
      for ( let s = 0; s < S; ++s )
      {
         const v = profiles.values[row + s];
         if ( v === v )
            ratios[b*S + s] = v/m;
      }
   }

   // each sector's median ratio
   const column = new Float64Array( Math.max( 1, nb ) );
   const sectorRatios = new Float64Array( S );
   let ns = 0;
   for ( let s = 0; s < S; ++s )
   {
      let n = 0;
      for ( let b = 0; b < nb; ++b )
      {
         const q = ratios[b*S + s];
         if ( q === q )
            column[n++] = q;
      }
      if ( n >= MLR_STREAK_MIN_BINS )
      {
         ratio[s] = MLRMedianOfPrefix( column, n );
         sectorRatios[ns++] = ratio[s];
      }
   }

   let centre = NaN;
   let scale = NaN;
   const evaluated = ns >= 3;
   if ( evaluated )
   {
      // Centre and scale from the sectors not yet flagged, repeated until
      // the flagged set is stable: with nebula in 40 % of the sectors plus
      // streaks, more than half of the sectors can sit above the clean
      // level, and a single all-sector median lands among them.
      const active = new Float64Array( ns );
      const d = new Float64Array( ns );
      for ( let iteration = 0; iteration < MLR_STREAK_ITERATIONS; ++iteration )
      {
         let na = 0;
         for ( let s = 0; s < S; ++s )
            if ( ratio[s] === ratio[s] && !streak[s] )
               active[na++] = ratio[s];
         if ( na < 3 )
            break;
         centre = MLRMedianOfPrefix( active, na );
         let n = 0;
         if ( lowerScale )
         {
            // nebula and streaks only add light: the sectors below the
            // centre carry the clean scatter
            for ( let s = 0; s < S; ++s )
               if ( ratio[s] <= centre && !streak[s] )
                  d[n++] = centre - ratio[s];
         }
         if ( n < 3 )
         {
            n = 0;
            for ( let s = 0; s < S; ++s )
               if ( ratio[s] === ratio[s] && !streak[s] )
                  d[n++] = Math.abs( ratio[s] - centre );
         }
         scale = Math.max( MLR_MAD_TO_SIGMA*MLRMedianOfPrefix( d, n ), minScale );
         let changed = false;
         for ( let s = 0; s < S; ++s )
            if ( ratio[s] === ratio[s] )
            {
               z[s] = (ratio[s] - centre)/scale;
               const flagged = (Math.abs( z[s] ) > streakZ) ? 1 : 0;
               if ( flagged !== streak[s] )
               {
                  streak[s] = flagged;
                  changed = true;
               }
            }
         if ( !changed )
            break;
      }
      for ( let s = 0; s < S; ++s )
         if ( streak[s] )
         {
            masked[s] = 1;
            masked[(s + half)%S] = 1;
         }
   }

   // spider angles, with their 180-degree partners
   const width = 360/S;
   for ( let j = 0; j < spiderAngles.length; ++j )
   {
      const lo = spiderAngles[j] - spiderHalfWidth;
      const hi = spiderAngles[j] + spiderHalfWidth;
      const first = Math.floor( lo/width );
      const last = Math.floor( hi/width );
      for ( let t = first; t <= last; ++t )
      {
         const s = ((t%S) + S)%S;
         masked[s] = 1;
         masked[(s + half)%S] = 1;
      }
   }

   return { masked, streak, z, ratio, centre, scale, binsUsed, evaluated };
}

// ----------------------------------------------------------------------------
// Halo estimate
// ----------------------------------------------------------------------------

/*
 * Weighted isotonic regression, non-increasing, of the finite values of y
 * (pool adjacent violators). NaN entries are skipped and stay NaN.
 * Returns a new Float64Array.
 */
function MLRNonIncreasingFit( y, w )
{
   const n = y.length;
   const out = new Float64Array( n ).fill( NaN );
   const value = new Float64Array( n );
   const weight = new Float64Array( n );
   const start = new Int32Array( n );
   const index = new Int32Array( n );
   let m = 0;
   for ( let i = 0; i < n; ++i )
      if ( y[i] === y[i] )
         index[m++] = i;
   let top = 0;
   for ( let t = 0; t < m; ++t )
   {
      const i = index[t];
      value[top] = y[i];
      weight[top] = (w[i] > 0) ? w[i] : 1;
      start[top] = t;
      ++top;
      while ( top > 1 && value[top - 2] < value[top - 1] )
      {
         const sw = weight[top - 2] + weight[top - 1];
         value[top - 2] = (weight[top - 2]*value[top - 2] + weight[top - 1]*value[top - 1])/sw;
         weight[top - 2] = sw;
         --top;
      }
   }
   for ( let b = 0; b < top; ++b )
   {
      const end = (b + 1 < top) ? start[b + 1] : m;
      for ( let t = start[b]; t < end; ++t )
         out[index[t]] = value[b];
   }
   return out;
}

/*
 * Halo H(r) of section 7.4: at each radial bin the 25th percentile of the
 * profile values across the unmasked sectors, smoothed over 5 bins and made
 * non-increasing.
 *
 * sectorMask: Uint8Array( sectorCount ), nonzero = masked (the masked field
 * of MLRStreakMask()), or null.
 * Noise correction (on by default): a low percentile of noisy cell means
 * sits below the halo by z_p x the cell standard error (0.674 for the 25th
 * percentile of normal noise). The raw percentile is raised by
 * noiseZ x the median standard error of the cells used, from
 * profiles.standardErrors. This keeps the estimate unbiased where the halo
 * is only a few tens of cell sigmas, at the price of a little over-correction
 * where unmasked nebula is among the sectors used.
 *
 * options: percentile (0.25), smoothBins (5), monotone (true),
 *          minSectors (3), minUnmasked (8),
 *          noiseZ (0.6745 for the 25th percentile; 0 for any other
 *                  percentile unless given; 0 turns the correction off).
 *
 * Returns { edges, centres, raw, halo (Float64Array per bin; NaN where
 *           fewer than minSectors sectors had data), sectors (Int32Array,
 *           sectors used per bin), maskIgnored }.
 */
function MLRHaloEstimate( profiles, sectorMask, options )
{
   const percentile = MLROption( options, "percentile", MLR_HALO_PERCENTILE );
   const smoothBins = MLROption( options, "smoothBins", MLR_HALO_SMOOTH_BINS );
   const monotone = MLROption( options, "monotone", true );
   const minSectors = MLROption( options, "minSectors", MLR_HALO_MIN_SECTORS );
   const minUnmasked = MLROption( options, "minUnmasked", MLR_HALO_MIN_UNMASKED );
   const noiseZ = MLROption( options, "noiseZ", (percentile === MLR_HALO_PERCENTILE) ? MLR_HALO_NOISE_Z : 0 );
   const standardErrors = (profiles.standardErrors !== undefined) ? profiles.standardErrors : null;

   const S = profiles.sectorCount;
   const K = profiles.binCount;
   let unmasked = 0;
   for ( let s = 0; s < S; ++s )
      if ( sectorMask === null || !sectorMask[s] )
         ++unmasked;
   const maskIgnored = sectorMask !== null && unmasked < minUnmasked;
   const use = new Uint8Array( S );
   for ( let s = 0; s < S; ++s )
      use[s] = (sectorMask === null || maskIgnored || !sectorMask[s]) ? 1 : 0;

   const raw = new Float64Array( K ).fill( NaN );
   const sectors = new Int32Array( K );
   const a = new Float64Array( S );
   const e = new Float64Array( S );
   for ( let k = 0; k < K; ++k )
   {
      let n = 0;
      let ne = 0;
      for ( let s = 0; s < S; ++s )
         if ( use[s] )
         {
            const v = profiles.values[k*S + s];
            if ( v === v )
            {
               a[n++] = v;
               if ( standardErrors !== null && standardErrors[k*S + s] === standardErrors[k*S + s] )
                  e[ne++] = standardErrors[k*S + s];
            }
         }
      sectors[k] = n;
      if ( n >= minSectors )
      {
         raw[k] = MLRPercentileOfPrefix( a, n, percentile );
         if ( noiseZ !== 0 && ne > 0 )
            raw[k] += noiseZ*MLRMedianOfPrefix( e, ne );
      }
   }

   let halo = raw;
   if ( smoothBins > 1 )
   {
      const h = smoothBins >>> 1;
      const centres = profiles.centres;
      halo = new Float64Array( K ).fill( NaN );
      for ( let k = 0; k < K; ++k )
      {
         if ( raw[k] !== raw[k] )
            continue;
         const j0 = Math.max( 0, k - h );
         const j1 = Math.min( K - 1, k + h );
         // local linear fit of log H on log r: exact for a power law, so a
         // steep halo is not biased upwards by its curvature
         let n = 0;
         let positive = true;
         let sx = 0;
         let sy = 0;
         let sxx = 0;
         let sxy = 0;
         let sum = 0;
         for ( let j = j0; j <= j1; ++j )
            if ( raw[j] === raw[j] )
            {
               ++n;
               sum += raw[j];
               if ( !(raw[j] > 0) || !(centres[j] > 0) )
                  positive = false;
               else
               {
                  const lx = Math.log( centres[j] );
                  const ly = Math.log( raw[j] );
                  sx += lx;
                  sy += ly;
                  sxx += lx*lx;
                  sxy += lx*ly;
               }
            }
         const det = n*sxx - sx*sx;
         if ( positive && n >= 3 && det > 0 )
         {
            const slope = (n*sxy - sx*sy)/det;
            const intercept = (sy - slope*sx)/n;
            halo[k] = Math.exp( intercept + slope*Math.log( centres[k] ) );
         }
         else
            halo[k] = sum/n;
      }
   }
   if ( monotone )
      halo = MLRNonIncreasingFit( halo, sectors );

   return { edges: profiles.edges, centres: profiles.centres, raw, halo, sectors, maskIgnored };
}

/*
 * H at radius r (profile units): linear interpolation between bin centres,
 * constant beyond the first and last. NaN propagates.
 */
function MLRHaloValue( halo, r )
{
   const c = halo.centres;
   const h = halo.halo;
   const K = c.length;
   if ( r <= c[0] )
      return h[0];
   if ( r >= c[K - 1] )
      return h[K - 1];
   let lo = 0;
   let hi = K - 1;
   while ( hi - lo > 1 )
   {
      const mid = (lo + hi) >>> 1;
      if ( c[mid] <= r )
         lo = mid;
      else
         hi = mid;
   }
   const t = (r - c[lo])/(c[hi] - c[lo]);
   return h[lo] + t*(h[hi] - h[lo]);
}

// ----------------------------------------------------------------------------
// Sky model
// ----------------------------------------------------------------------------

/*
 * Robust quadratic sky surface of section 7.2, fitted to a reduced map
 * (normally the suppressed map) built at factor from a fullWidth x
 * fullHeight image. The surface is expressed in full-resolution coordinates.
 *
 * options: factor (1), fullWidth (width x factor), fullHeight,
 *          mask (array-like, nonzero = excluded; normally suppressedMask),
 *          exclude (a second such mask, e.g. the user's exclusion view),
 *          sigmaMap (array-like, for pixelSigma), zones (4), passes (5),
 *          clip (2.5),
 *          meanMap (array-like, the block-mean map of the same grid, or
 *                   null).
 *
 * Level: a 25th-percentile map sits about 0.67 pixel sigma below the true
 * sky. With meanMap, the surface is raised by levelOffset = the median of
 * (meanMap - map) over the final sky pixels, so the model gives the sky
 * itself (as the floor of section 7.8 and the Leftover view need) and
 * model + suppressedOffset (= -levelOffset) matches the suppressed map.
 * Without meanMap the model stays at the level of the map it was fitted to
 * and levelOffset is 0.
 *
 * Returns the model { coefficients: Float64Array( 6 ) for
 *          1, u, v, u^2, uv, v^2 with u = (x - xc)/scale, v = (y - yc)/scale,
 *          xc, yc, scale, fullWidth, fullHeight, sigma, pixelSigma, count,
 *          levelOffset, suppressedOffset }
 * where count is the number of pixels with nonzero weight in the last pass.
 */
function MLRFitSkyModel( map, width, height, options )
{
   MLRHeartbeat();
   const factor = MLROption( options, "factor", 1 );
   const fullWidth = MLROption( options, "fullWidth", width*factor );
   const fullHeight = MLROption( options, "fullHeight", height*factor );
   const mask = MLROption( options, "mask", null );
   const exclude = MLROption( options, "exclude", null );
   const sigmaMap = MLROption( options, "sigmaMap", null );
   const zones = MLROption( options, "zones", MLR_SKY_ZONES );
   const passes = MLROption( options, "passes", MLR_SKY_PASSES );
   const clip = MLROption( options, "clip", MLR_SKY_CLIP );
   const meanMap = MLROption( options, "meanMap", null );

   const xc = (fullWidth - 1)/2;
   const yc = (fullHeight - 1)/2;
   const scale = Math.max( fullWidth, fullHeight )/2;

   // valid pixels
   const valid = new Int32Array( width*height );
   let n = 0;
   for ( let i = 0; i < width*height; ++i )
   {
      const v = map[i];
      if ( v === v && (mask === null || !mask[i]) && (exclude === null || !exclude[i]) )
         valid[n++] = i;
   }
   if ( n < MLR_SKY_TERMS )
      throw new Error( "MLRFitSkyModel(): only " + n + " usable pixels" );

   const y = new Float64Array( n );
   const columns = [];
   for ( let j = 0; j < MLR_SKY_TERMS; ++j )
      columns.push( new Float64Array( n ) );
   const zone = new Int32Array( n );
   for ( let t = 0; t < n; ++t )
   {
      const i = valid[t];
      const px = i%width;
      const py = (i - px)/width;
      const u = (MLRBlockCentre( px, factor, fullWidth ) - xc)/scale;
      const v = (MLRBlockCentre( py, factor, fullHeight ) - yc)/scale;
      y[t] = map[i];
      columns[0][t] = 1;
      columns[1][t] = u;
      columns[2][t] = v;
      columns[3][t] = u*u;
      columns[4][t] = u*v;
      columns[5][t] = v*v;
      zone[t] = Math.min( zones - 1, Math.floor( py*zones/height ) )*zones + Math.min( zones - 1, Math.floor( px*zones/width ) );
   }

   // lowest quartile within each zone
   const w = new Float64Array( n );
   const zoneCount = zones*zones;
   MLRHeartbeat();
   const zoneSize = new Int32Array( zoneCount );
   for ( let t = 0; t < n; ++t )
      ++zoneSize[zone[t]];
   const zoneOffset = new Int32Array( zoneCount + 1 );
   for ( let z = 0; z < zoneCount; ++z )
      zoneOffset[z + 1] = zoneOffset[z] + zoneSize[z];
   const sorted = new Float64Array( n );
   const fillAt = Int32Array.from( zoneOffset.subarray( 0, zoneCount ) );
   for ( let t = 0; t < n; ++t )
      sorted[fillAt[zone[t]]++] = y[t];
   const threshold = new Float64Array( zoneCount ).fill( -Infinity );
   for ( let z = 0; z < zoneCount; ++z )
      if ( zoneSize[z] > 0 )
         threshold[z] = MLRPercentileOfPrefix( sorted.subarray( zoneOffset[z], zoneOffset[z + 1] ), zoneSize[z], MLR_MAPS_PERCENTILE );
   for ( let t = 0; t < n; ++t )
      w[t] = (y[t] <= threshold[zone[t]]) ? 1 : 0;

   let coefficients = MLRSolveWeightedLeastSquares( columns, y, w, { ridge: 1e-12 } ).x;

   // reweighting passes about the sky
   const residual = new Float64Array( n );
   const negative = new Float64Array( n );
   let sigma = 0;
   function Residuals()
   {
      MLRHeartbeat();
      let m = 0;
      for ( let t = 0; t < n; ++t )
      {
         let model = 0;
         for ( let j = 0; j < MLR_SKY_TERMS; ++j )
            model += coefficients[j]*columns[j][t];
         const r = y[t] - model;
         residual[t] = r;
         if ( r <= 0 )
            negative[m++] = -r;
      }
      return (m > 0) ? MLR_MAD_TO_SIGMA*MLRMedianOfPrefix( negative, m ) : 0;
   }
   for ( let pass = 0; pass < passes; ++pass )
   {
      MLRHeartbeat();
      sigma = Residuals();
      if ( !(sigma > 0) )
         break;
      const cs = MLR_BIWEIGHT_C*sigma;
      let used = 0;
      for ( let t = 0; t < n; ++t )
      {
         const r = residual[t];
         if ( r > clip*sigma )
            w[t] = 0;
         else
         {
            const q = r/cs;
            const b = 1 - q*q;
            w[t] = (b > 0) ? b*b : 0;
         }
         if ( w[t] > 0 )
            ++used;
      }
      if ( used < MLR_SKY_TERMS )
         break;
      coefficients = MLRSolveWeightedLeastSquares( columns, y, w, { ridge: 1e-12 } ).x;
   }
   sigma = Residuals();

   MLRHeartbeat();
   let count = 0;
   for ( let t = 0; t < n; ++t )
      if ( w[t] > 0 )
         ++count;

   let pixelSigma = NaN;
   if ( sigmaMap !== null && count > 0 )
   {
      const s = new Float64Array( count );
      let m = 0;
      for ( let t = 0; t < n; ++t )
         if ( w[t] > 0 )
            s[m++] = sigmaMap[valid[t]];
      pixelSigma = MLRMedianOfPrefix( s, m );
   }

   let levelOffset = 0;
   if ( meanMap !== null && count > 0 )
   {
      const s = new Float64Array( count );
      let m = 0;
      for ( let t = 0; t < n; ++t )
         if ( w[t] > 0 )
         {
            const d = meanMap[valid[t]] - y[t];
            if ( d === d )
               s[m++] = d;
         }
      if ( m > 0 )
         levelOffset = MLRMedianOfPrefix( s, m );
   }
   const result = MLRToFloat64( coefficients );
   result[0] += levelOffset;

   return { coefficients: result, xc, yc, scale, fullWidth, fullHeight, sigma, pixelSigma, count,
            levelOffset, suppressedOffset: -levelOffset };
}

/*
 * Sky model value at full-resolution coordinates (x, y).
 */
function MLRSkyModelValue( model, x, y )
{
   const c = model.coefficients;
   const u = (x - model.xc)/model.scale;
   const v = (y - model.yc)/model.scale;
   return c[0] + c[1]*u + c[2]*v + c[3]*u*u + c[4]*u*v + c[5]*v*v;
}

/*
 * Sky model on the reduced grid of factor (block centres of the model's
 * image), into out (Float32Array) when given. The result can be passed as
 * options.sky of MLRSectorProfiles().
 */
function MLRRenderSkyModel( model, factor, out )
{
   const w = MLRReducedSize( model.fullWidth, factor );
   const h = MLRReducedSize( model.fullHeight, factor );
   if ( out === undefined || out === null )
      out = new Float32Array( w*h );
   for ( let py = 0, i = 0; py < h; ++py )
   {
      const y = MLRBlockCentre( py, factor, model.fullHeight );
      for ( let px = 0; px < w; ++px, ++i )
         out[i] = MLRSkyModelValue( model, MLRBlockCentre( px, factor, model.fullWidth ), y );
   }
   return out;
}

// ----------------------------------------------------------------------------
// Star centre and core
// ----------------------------------------------------------------------------

/*
 * Automatic saturation levels of section 7.3: for each channel, 0.98 x the
 * channel maximum when at least 5 pixels reach that level, else Infinity
 * (the channel is not saturated).
 *
 * Choice: the level is per channel, because the channels of a debayered,
 * white-balanced OSC master clip at different values; a pixel is saturated
 * when any channel reaches its own level.
 *
 * channels: an array of array-likes (one per channel, full resolution).
 * options: satLevel (a number, or an array-like with one value per channel:
 *                    used as given; undefined, null or "auto": automatic),
 *          fraction (0.98), minPixels (5).
 * Returns { levels: Float64Array, maxima: Float64Array, counts: Int32Array
 *           (pixels at or above the automatic level), automatic,
 *           isSaturated (some level is finite) }.
 */
function MLRSaturationLevels( channels, options )
{
   const nc = channels.length;
   const given = MLROption( options, "satLevel", null );
   const fraction = MLROption( options, "fraction", MLR_SAT_FRACTION );
   const minPixels = MLROption( options, "minPixels", MLR_SAT_MIN_PIXELS );
   const levels = new Float64Array( nc );
   const maxima = new Float64Array( nc );
   const counts = new Int32Array( nc );
   const automatic = given === null || given === "auto";
   for ( let c = 0; c < nc; ++c )
   {
      const a = channels[c];
      let m = -Infinity;
      for ( let i0 = 0; i0 < a.length; i0 += MLR_HEARTBEAT_CHUNK )
      {
         MLRHeartbeat();
         const i1 = Math.min( a.length, i0 + MLR_HEARTBEAT_CHUNK );
         for ( let i = i0; i < i1; ++i )
            if ( a[i] > m )
               m = a[i];
      }
      maxima[c] = m;
      const t = fraction*m;
      let n = 0;
      for ( let i0 = 0; i0 < a.length; i0 += MLR_HEARTBEAT_CHUNK )
      {
         MLRHeartbeat();
         const i1 = Math.min( a.length, i0 + MLR_HEARTBEAT_CHUNK );
         for ( let i = i0; i < i1; ++i )
            if ( a[i] >= t )
               ++n;
      }
      counts[c] = n;
      if ( !automatic )
         levels[c] = (typeof given === "number") ? given : given[c];
      else
         levels[c] = (m > 0 && n >= minPixels) ? t : Infinity;
   }
   let isSaturated = false;
   for ( let c = 0; c < nc; ++c )
      isSaturated = isSaturated || levels[c] < Infinity;
   return { levels, maxima, counts, automatic, isSaturated };
}

/*
 * True when pixel i reaches its channel's saturation level in any channel.
 */
function MLRIsSaturatedPixel( channels, levels, i )
{
   for ( let c = 0; c < channels.length; ++c )
      if ( channels[c][i] >= levels[c] )
         return true;
   return false;
}

/*
 * Saturated core of the star nearest (x0, y0), section 7.3: the 8-connected
 * blob of saturated pixels (MLRIsSaturatedPixel()) grown from the saturated
 * pixel nearest the seed within searchRadius.
 *
 * levels: per-channel saturation levels (MLRSaturationLevels().levels).
 * options: searchRadius (10 px), margin (3 px), maxPixels (4194304),
 *          centre ({ x, y }: measure rSaturated from it; default the blob
 *          centroid).
 * Returns { isSaturated, pixels: Int32Array (pixel indices), pixelCount,
 *           centroid: { x, y } | null, rSaturated (largest distance from
 *           the centre to a blob pixel), rCore (rSaturated + margin),
 *           truncated (the blob reached maxPixels) }.
 * Without a saturated pixel near the seed: isSaturated false, no pixels,
 * centroid null, rSaturated 0 and rCore NaN.
 */
function MLRStarCore( channels, width, height, x0, y0, levels, options )
{
   const searchRadius = MLROption( options, "searchRadius", MLR_CORE_SEARCH_RADIUS );
   const margin = MLROption( options, "margin", MLR_CORE_MARGIN );
   const maxPixels = MLROption( options, "maxPixels", 4194304 );
   const centre = MLROption( options, "centre", null );

   // the saturated pixel nearest the seed
   let seed = -1;
   let best = Infinity;
   const xa = Math.max( 0, Math.floor( x0 - searchRadius ) );
   const xb = Math.min( width - 1, Math.ceil( x0 + searchRadius ) );
   const ya = Math.max( 0, Math.floor( y0 - searchRadius ) );
   const yb = Math.min( height - 1, Math.ceil( y0 + searchRadius ) );
   for ( let y = ya; y <= yb; ++y )
      for ( let x = xa; x <= xb; ++x )
      {
         const d2 = (x - x0)*(x - x0) + (y - y0)*(y - y0);
         if ( d2 <= searchRadius*searchRadius && d2 < best && MLRIsSaturatedPixel( channels, levels, y*width + x ) )
         {
            best = d2;
            seed = y*width + x;
         }
      }
   if ( seed < 0 )
      return { isSaturated: false, pixels: new Int32Array( 0 ), pixelCount: 0, centroid: null,
               rSaturated: 0, rCore: NaN, truncated: false };

   // 8-connected flood fill; visited pixels are tracked in a sparse set
   const visited = new Set();
   const stack = [ seed ];
   const pixels = [];
   visited.add( seed );
   let truncated = false;
   while ( stack.length > 0 )
   {
      const i = stack.pop();
      pixels.push( i );
      if ( pixels.length >= maxPixels )
      {
         truncated = true;
         break;
      }
      const x = i % width;
      const y = (i - x)/width;
      for ( let dy = -1; dy <= 1; ++dy )
      {
         const yy = y + dy;
         if ( yy < 0 || yy >= height )
            continue;
         for ( let dx = -1; dx <= 1; ++dx )
         {
            const xx = x + dx;
            if ( xx < 0 || xx >= width || (dx === 0 && dy === 0) )
               continue;
            const j = yy*width + xx;
            if ( !visited.has( j ) && MLRIsSaturatedPixel( channels, levels, j ) )
            {
               visited.add( j );
               stack.push( j );
            }
         }
      }
   }
   pixels.sort( ( a, b ) => a - b );

   let sx = 0;
   let sy = 0;
   for ( const i of pixels )
   {
      const x = i % width;
      sx += x;
      sy += (i - x)/width;
   }
   const centroid = { x: sx/pixels.length, y: sy/pixels.length };
   const c = (centre !== null) ? centre : centroid;
   const rSaturated = MLRStarCoreRadius( pixels, width, c.x, c.y );
   return { isSaturated: true, pixels: Int32Array.from( pixels ), pixelCount: pixels.length, centroid,
            rSaturated, rCore: rSaturated + margin, truncated };
}

/*
 * Largest distance from (cx, cy) to the pixels (indices) of a core blob.
 */
function MLRStarCoreRadius( pixels, width, cx, cy )
{
   let r2 = 0;
   for ( let k = 0; k < pixels.length; ++k )
   {
      const x = pixels[k] % width;
      const y = (pixels[k] - x)/width;
      const d2 = (x - cx)*(x - cx) + (y - cy)*(y - cy);
      if ( d2 > r2 )
         r2 = d2;
   }
   return Math.sqrt( r2 );
}

/*
 * Point-symmetry cost of section 7.3 for the centre (cx2/2, cy2/2), cx2 and
 * cy2 integers: the median of |I(p) - I(q)| over the pixel pairs p, q = 2c - p
 * with rInner <= |p - c| <= rOuter, each pair counted once. On the 0.5 px
 * grid both members of a pair are pixel centres, so no interpolation is
 * needed. Pixels that are NaN or at or above maxValue are skipped.
 * Returns { cost, pairs } (cost NaN without a pair).
 */
function MLRSymmetryCost( image, width, height, cx2, cy2, rInner, rOuter, maxValue, scratch )
{
   const cx = cx2/2;
   const cy = cy2/2;
   const ri2 = rInner*rInner;
   const ro2 = rOuter*rOuter;
   const xa = Math.max( 0, Math.ceil( cx - rOuter ) );
   const xb = Math.min( width - 1, Math.floor( cx + rOuter ) );
   const ya = Math.max( 0, Math.ceil( cy ) );
   const yb = Math.min( height - 1, Math.floor( cy + rOuter ) );
   let n = 0;
   for ( let y = ya; y <= yb; ++y )
   {
      const qy = cy2 - y;
      if ( qy < 0 || qy >= height )
         continue;
      const dy = y - cy;
      for ( let x = xa; x <= xb; ++x )
      {
         // one member of each pair: the upper half-plane, and half of the
         // row through the centre
         if ( 2*y === cy2 && 2*x <= cx2 )
            continue;
         const dx = x - cx;
         const d2 = dx*dx + dy*dy;
         if ( d2 < ri2 || d2 > ro2 )
            continue;
         const qx = cx2 - x;
         if ( qx < 0 || qx >= width )
            continue;
         const a = image[y*width + x];
         const b = image[qy*width + qx];
         if ( !(a < maxValue) || !(b < maxValue) )
            continue;
         if ( n < scratch.length )
            scratch[n++] = Math.abs( a - b );
      }
   }
   if ( n === 0 )
      return { cost: NaN, pairs: 0 };
   return { cost: MLRMedianInPlace( scratch.subarray( 0, n ) ), pairs: n };
}

/*
 * Point-symmetry centre of section 7.3 on one full-resolution image (for
 * colour data, the sum of the channels): the cost of MLRSymmetryCost() over
 * rCore + 2 ... 2 rCore is evaluated on a 0.5 px grid of half-width 2 px
 * about (x0, y0), the grid is moved while its minimum lies on its border (at
 * most 4 times), and a parabola through the minimum and its two neighbours
 * on each axis gives the sub-grid position (clamped to a quarter pixel).
 *
 * options: rInner (rCore + 2), rOuter (2 rCore), gridHalfWidth (2 px),
 *          maxMoves (4), maxValue (Infinity: skip pixels at or above),
 *          minPairs (16).
 * Returns { x, y, cost, pairs, moves, converged (the minimum is inside the
 *           last grid and has enough pairs) }.
 */
function MLRStarCentre( image, width, height, x0, y0, rCore, options )
{
   const rInner = MLROption( options, "rInner", rCore + MLR_SYMMETRY_INNER_MARGIN );
   const rOuter = MLROption( options, "rOuter", 2*rCore );
   const half = Math.max( 1, Math.round( 2*MLROption( options, "gridHalfWidth", MLR_SYMMETRY_GRID_HALF ) ) );
   const maxMoves = MLROption( options, "maxMoves", MLR_SYMMETRY_MAX_MOVES );
   const maxValue = MLROption( options, "maxValue", Infinity );
   const minPairs = MLROption( options, "minPairs", MLR_SYMMETRY_MIN_PAIRS );
   if ( !(rOuter > rInner) )
      throw new Error( "MLRStarCentre(): empty annulus " + rInner + " ... " + rOuter );

   const scratch = new Float64Array( Math.ceil( Math.PI*rOuter*rOuter ) + 4*Math.ceil( rOuter ) + 16 );
   const memo = new Map();
   function Cost( i2, j2 )
   {
      const key = i2 + "," + j2;
      let v = memo.get( key );
      if ( v === undefined )
      {
         v = MLRSymmetryCost( image, width, height, i2, j2, rInner, rOuter, maxValue, scratch );
         if ( v.pairs < minPairs )
            v = { cost: NaN, pairs: v.pairs };
         memo.set( key, v );
      }
      return v;
   }
   function Value( i2, j2 )
   {
      const c = Cost( i2, j2 ).cost;
      return (c === c) ? c : Infinity;
   }

   let ci = Math.round( 2*x0 );
   let cj = Math.round( 2*y0 );
   let moves = 0;
   let bi = ci;
   let bj = cj;
   for ( ;; )
   {
      let bv = Infinity;
      bi = ci;
      bj = cj;
      for ( let dj = -half; dj <= half; ++dj )
         for ( let di = -half; di <= half; ++di )
         {
            const v = Value( ci + di, cj + dj );
            if ( v < bv )
            {
               bv = v;
               bi = ci + di;
               bj = cj + dj;
            }
         }
      const onBorder = Math.abs( bi - ci ) === half || Math.abs( bj - cj ) === half;
      if ( !onBorder || moves >= maxMoves || bv === Infinity )
         break;
      ci = bi;
      cj = bj;
      ++moves;
   }

   const f0 = Value( bi, bj );
   function Vertex( fm, fp )
   {
      const d = fm - 2*f0 + fp;
      if ( !(d > 0) || fm === Infinity || fp === Infinity )
         return 0;
      const t = 0.5*(fm - fp)/d;                       // grid steps
      return 0.5*Math.max( -0.5, Math.min( 0.5, t ) ); // px
   }
   const x = bi/2 + Vertex( Value( bi - 1, bj ), Value( bi + 1, bj ) );
   const y = bj/2 + Vertex( Value( bi, bj - 1 ), Value( bi, bj + 1 ) );
   const c = Cost( bi, bj );
   const converged = c.cost === c.cost && Math.abs( bi - ci ) < half && Math.abs( bj - cj ) < half;
   return { x, y, cost: c.cost, pairs: c.pairs, moves, converged };
}

/*
 * The plateau rule of design 7.3 (revision 8, R10; M9b): a saturated core
 * that has been divided by a flat is no longer flat, so the 98 % level of
 * MLRSaturationLevels() misses it. A plateau is a connected region of at
 * least plateauMinPixels (20) about the brightest pixel (px, py) of the
 * channel sum in which every pixel is within plateauTolerance (10 %) of the
 * region's median. Its centre is the centroid of the isophote at half the
 * plateau level above the local background (the median of the ring from
 * 2 to 3 plateau radii). A choice made in M9b: the region must also be free
 * of pixel noise (its mean squared first difference under a quarter of the
 * background ring's), since the top 10 % of any broad, smooth peak (a star
 * of large FWHM, a halo rim) also passes the level test; a clipped core,
 * divided by a flat or not, carries no noise; and an exactly constant
 * region is a fill (star removal), not a clipped core.
 *
 * Returns null, or { x, y, level, background, pixels (plateau), isophote
 * (pixels), rPlateau (largest distance of a plateau pixel from the centre) }.
 */
function MLRStarPlateau( channels, width, height, px, py, options )
{
   const tol = MLROption( options, "plateauTolerance", MLR_PLATEAU_TOLERANCE );
   const minPixels = MLROption( options, "plateauMinPixels", MLR_PLATEAU_MIN_PIXELS );
   const nc = channels.length;
   const Value = i =>
   {
      let v = 0;
      for ( let c = 0; c < nc; ++c )
         v += channels[c][i];
      return v;
   };
   function Flood( start, threshold )
   {
      const seen = new Set( [ start ] );
      const stack = [ start ];
      const out = [];
      while ( stack.length > 0 && out.length < MLR_PLATEAU_MAX_PIXELS )
      {
         const i = stack.pop();
         out.push( i );
         const x = i % width;
         const y = (i - x)/width;
         for ( let dy = -1; dy <= 1; ++dy )
            for ( let dx = -1; dx <= 1; ++dx )
            {
               const xx = x + dx;
               const yy = y + dy;
               if ( xx < 0 || yy < 0 || xx >= width || yy >= height )
                  continue;
               const j = yy*width + xx;
               if ( !seen.has( j ) && Value( j ) >= threshold )
               {
                  seen.add( j );
                  stack.push( j );
               }
            }
      }
      return out;
   }
   const start = py*width + px;
   const peak = Value( start );
   if ( !(peak > 0) )
      return null;
   const region = Flood( start, (1 - tol)*peak );
   if ( region.length < minPixels || region.length >= MLR_PLATEAU_MAX_PIXELS )
      return null;
   const values = region.map( Value );
   const level = MLRMedian( values );
   for ( const v of values )
      if ( Math.abs( v - level ) > tol*level )
         return null;
   // the local background: the ring from 2 to 3 plateau radii
   const rp = Math.sqrt( region.length/Math.PI );
   const ring = [];
   for ( let y = Math.max( 0, Math.floor( py - 3*rp ) ); y <= Math.min( height - 1, Math.ceil( py + 3*rp ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( px - 3*rp ) ); x <= Math.min( width - 1, Math.ceil( px + 3*rp ) ); ++x )
      {
         const d = Math.hypot( x - px, y - py );
         if ( d >= 2*rp && d <= 3*rp )
            ring.push( Value( y*width + x ) );
      }
   const background = (ring.length > 0) ? MLRMedian( ring ) : 0;
   // free of pixel noise: the mean squared horizontal first difference
   // inside the region, against that of the background ring
   const inRegion = new Set( region );
   let d2 = 0;
   let nd = 0;
   for ( const i of region )
      if ( inRegion.has( i + 1 ) && (i + 1) % width !== 0 )
      {
         const d = Value( i + 1 ) - Value( i );
         d2 += d*d;
         ++nd;
      }
   let r2b = 0;
   let nb = 0;
   for ( let y = Math.max( 0, Math.floor( py - 3*rp ) ); y <= Math.min( height - 1, Math.ceil( py + 3*rp ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( px - 3*rp ) ); x < Math.min( width - 1, Math.ceil( px + 3*rp ) ); ++x )
      {
         const d = Math.hypot( x - px, y - py );
         if ( d >= 2*rp && d <= 3*rp )
         {
            const e = Value( y*width + x + 1 ) - Value( y*width + x );
            r2b += e*e;
            ++nb;
         }
      }
   // an exactly constant region is a fill (the patch of a star removal, or
   // a replaced core), not a clipped core divided by a flat
   if ( !(nd > 0 && nb > 0) || !(d2/nd < 0.25*(r2b/nb)) || d2 === 0 )
      return null;
   const iso = Flood( start, background + 0.5*(level - background) );
   let sx = 0;
   let sy = 0;
   for ( const i of iso )
   {
      const x = i % width;
      sx += x;
      sy += (i - x)/width;
   }
   const cx = sx/iso.length;
   const cy = sy/iso.length;
   let r2 = 0;
   for ( const i of region )
   {
      const x = i % width;
      const y = (i - x)/width;
      r2 = Math.max( r2, (x - cx)*(x - cx) + (y - cy)*(y - cy) );
   }
   return { x: cx, y: cy, level: level/nc, background: background/nc, pixels: region.length, isophote: iso.length,
            rPlateau: Math.sqrt( r2 ) };
}

/*
 * The flat top of design 7.28 (D138; M11g): a star clipped a little under
 * the frame's saturation level by the stack. P is the brightest pixel of
 * the channel sum within searchRadius of (x, y); the region is the pixels
 * 8-connected to it whose sum is at least ( 1 - flatTopTolerance ) P (2 %).
 * Null when it holds fewer than flatTopMinPixels (20), when all its values
 * are equal (a painted patch), or when P is under flatTopLevel (0.90) of
 * the summed saturation levels (none known: null).
 *
 * options: searchRadius (MLR_CORE_SEARCH_RADIUS), levels (per channel;
 *          MLRSaturationLevels() when absent), flatTopTolerance,
 *          flatTopMinPixels, flatTopLevel, plateauTolerance (10 %: the
 *          region for rCore).
 * Returns null, or { x, y (the region's centroid), pixels, radius
 * ( sqrt( pixels/pi ) ), rCore ( sqrt( n10/pi ) + MLR_CORE_MARGIN, n10 the
 * region at plateauTolerance ), level (the region's median, per channel) }.
 */
function MLRStarFlatTop( channels, width, height, x, y, options )
{
   const searchRadius = MLROption( options, "searchRadius", MLR_CORE_SEARCH_RADIUS );
   const tol = MLROption( options, "flatTopTolerance", MLR_FLAT_TOP_TOLERANCE );
   const minPixels = MLROption( options, "flatTopMinPixels", MLR_FLAT_TOP_MIN_PIXELS );
   const minLevel = MLROption( options, "flatTopLevel", MLR_FLAT_TOP_LEVEL );
   const tol10 = MLROption( options, "plateauTolerance", MLR_PLATEAU_TOLERANCE );
   const given = MLROption( options, "levels", null );
   const levels = (given !== null) ? given : MLRSaturationLevels( channels, options ).levels;
   const nc = channels.length;
   const Value = i =>
   {
      let v = 0;
      for ( let c = 0; c < nc; ++c )
         v += channels[c][i];
      return v;
   };
   let saturation = 0;
   for ( let c = 0; c < nc; ++c )
      saturation += levels[c];
   if ( !(saturation < Infinity) )
      return null;
   // P: the brightest pixel within searchRadius
   let start = -1;
   let peak = -Infinity;
   for ( let yy = Math.max( 0, Math.floor( y - searchRadius ) ); yy <= Math.min( height - 1, Math.ceil( y + searchRadius ) ); ++yy )
      for ( let xx = Math.max( 0, Math.floor( x - searchRadius ) ); xx <= Math.min( width - 1, Math.ceil( x + searchRadius ) ); ++xx )
      {
         if ( (xx - x)*(xx - x) + (yy - y)*(yy - y) > searchRadius*searchRadius )
            continue;
         const v = Value( yy*width + xx );
         if ( v > peak )
         {
            peak = v;
            start = yy*width + xx;
         }
      }
   if ( start < 0 || !(peak > 0) || peak < minLevel*saturation )
      return null;
   function Flood( threshold )
   {
      const seen = new Set( [ start ] );
      const stack = [ start ];
      const out = [];
      while ( stack.length > 0 && out.length < MLR_PLATEAU_MAX_PIXELS )
      {
         const i = stack.pop();
         out.push( i );
         const px = i % width;
         const py = (i - px)/width;
         for ( let dy = -1; dy <= 1; ++dy )
            for ( let dx = -1; dx <= 1; ++dx )
            {
               const xx = px + dx;
               const yy = py + dy;
               if ( xx < 0 || yy < 0 || xx >= width || yy >= height )
                  continue;
               const j = yy*width + xx;
               if ( !seen.has( j ) && Value( j ) >= threshold )
               {
                  seen.add( j );
                  stack.push( j );
               }
            }
      }
      return out;
   }
   const region = Flood( (1 - tol)*peak );
   if ( region.length < minPixels )
      return null;
   const values = region.map( Value );
   let equal = true;
   for ( let k = 1; k < values.length && equal; ++k )
      equal = values[k] === values[0];
   if ( equal )
      return null;
   let sx = 0;
   let sy = 0;
   for ( const i of region )
   {
      const px = i % width;
      sx += px;
      sy += (i - px)/width;
   }
   const n10 = Flood( (1 - tol10)*peak ).length;
   return { x: sx/region.length, y: sy/region.length, pixels: region.length, radius: Math.sqrt( region.length/Math.PI ),
            rCore: Math.sqrt( n10/Math.PI ) + MLR_CORE_MARGIN, level: MLRMedian( values )/nc };
}

/*
 * Star centre and core of section 7.3 for the star nearest (x0, y0), on the
 * full-resolution channels: saturation levels, the saturated blob and its
 * centroid, the point-symmetry centre (on the sum of the channels, over a
 * tile of about 4 rCore), then rSaturated and rCore measured from that
 * centre.
 *
 * Unsaturated star (a choice; section 7.3 defines rCore for saturated stars
 * only): the start is the brightest pixel of the channel sum within
 * searchRadius, and rCore = max( 2, 2 r_half ) + margin, where r_half is the
 * radius of a disc whose area equals the number of pixels of the search
 * window above half the peak (background = median of the window).
 *
 * options: those of MLRSaturationLevels(), MLRStarCore() and
 *          MLRStarCentre(); levels (skip MLRSaturationLevels()); plateau
 *          (false: M9; true: the plateau rule of MLRStarPlateau(), M9b),
 *          plateauTolerance, plateauMinPixels; flatTop (false; M11g, D138:
 *          true measures a flat top under the saturation level,
 *          MLRStarFlatTop(), which replaces the measurement when it holds
 *          at least flatTopOverBlob (4) times the saturated blob's pixels:
 *          the star then has x, y and rCore from it, isSaturated true and
 *          flatTop { pixels, radius, level }; the field is present, null
 *          or not, only with the option).
 * Returns { x, y, isSaturated, rSaturated, rCore, centroid, pixelCount,
 *           levels, symmetry (the MLRStarCentre() result), plateau (null, or
 *           the MLRStarPlateau() result when the rule found one: x and y are
 *           then its isophote centroid) }.
 */
function MLRMeasureStar( channels, width, height, x0, y0, options )
{
   MLRHeartbeat();
   const margin = MLROption( options, "margin", MLR_CORE_MARGIN );
   const searchRadius = MLROption( options, "searchRadius", MLR_CORE_SEARCH_RADIUS );
   const given = MLROption( options, "levels", null );
   const levels = (given !== null) ? Float64Array.from( given ) : MLRSaturationLevels( channels, options ).levels;
   const core = MLRStarCore( channels, width, height, x0, y0, levels,
                             { searchRadius, margin, maxPixels: MLROption( options, "maxPixels", 4194304 ) } );

   let sx = x0;
   let sy = y0;
   let rCore;
   if ( core.isSaturated )
   {
      sx = core.centroid.x;
      sy = core.centroid.y;
      rCore = core.rCore;
   }
   else
   {
      const xa = Math.max( 0, Math.floor( x0 - searchRadius ) );
      const xb = Math.min( width - 1, Math.ceil( x0 + searchRadius ) );
      const ya = Math.max( 0, Math.floor( y0 - searchRadius ) );
      const yb = Math.min( height - 1, Math.ceil( y0 + searchRadius ) );
      const values = [];
      let peak = -Infinity;
      for ( let y = ya; y <= yb; ++y )
         for ( let x = xa; x <= xb; ++x )
         {
            let v = 0;
            for ( let c = 0; c < channels.length; ++c )
               v += channels[c][y*width + x];
            values.push( v );
            if ( v > peak )
            {
               peak = v;
               sx = x;
               sy = y;
            }
         }
      const background = MLRMedian( values );
      const halfLevel = (peak + background)/2;
      let above = 0;
      for ( const v of values )
         if ( v >= halfLevel )
            ++above;
      rCore = Math.max( MLR_CORE_MIN_UNSATURATED, 2*Math.sqrt( above/Math.PI ) ) + margin;
   }

   // the tile: the channel sum about the start, pixels saturated in any
   // channel set to NaN
   const reach = 2*rCore + MLROption( options, "gridHalfWidth", MLR_SYMMETRY_GRID_HALF )*
                 (1 + MLROption( options, "maxMoves", MLR_SYMMETRY_MAX_MOVES )) + 2;
   const tx0 = Math.max( 0, Math.floor( sx - reach ) );
   const tx1 = Math.min( width - 1, Math.ceil( sx + reach ) );
   const ty0 = Math.max( 0, Math.floor( sy - reach ) );
   const ty1 = Math.min( height - 1, Math.ceil( sy + reach ) );
   const tw = tx1 - tx0 + 1;
   const th = ty1 - ty0 + 1;
   const tile = new Float64Array( tw*th );
   for ( let y = ty0; y <= ty1; ++y )
      for ( let x = tx0; x <= tx1; ++x )
      {
         const i = y*width + x;
         let v = 0;
         for ( let c = 0; c < channels.length; ++c )
            v += channels[c][i];
         tile[(y - ty0)*tw + (x - tx0)] = MLRIsSaturatedPixel( channels, levels, i ) ? NaN : v;
      }
   const symmetry = MLRStarCentre( tile, tw, th, sx - tx0, sy - ty0, rCore, options );
   const x = symmetry.x + tx0;
   const y = symmetry.y + ty0;

   let rSaturated = 0;
   if ( core.isSaturated )
   {
      rSaturated = MLRStarCoreRadius( core.pixels, width, x, y );
      rCore = rSaturated + margin;
   }
   // the plateau rule (M9b): a clipped core divided by a flat. Its 98 %
   // level marks no pixel, or only a few at one edge of the plateau (where
   // the flat is lowest); the plateau then wins when it is at least twice
   // that saturated blob (a raw saturated core is its own plateau)
   const flatTopOption = MLROption( options, "flatTop", false ) === true;
   let measured = null;
   if ( MLROption( options, "plateau", false ) )
   {
      let px = Math.round( sx );
      let py = Math.round( sy );
      if ( core.isSaturated )
      {
         // the flood starts at the brightest pixel of the channel sum near
         // the blob
         let best = -Infinity;
         const r = Math.ceil( core.rSaturated ) + 2;
         for ( let yy = Math.max( 0, Math.round( sy ) - r ); yy <= Math.min( height - 1, Math.round( sy ) + r ); ++yy )
            for ( let xx = Math.max( 0, Math.round( sx ) - r ); xx <= Math.min( width - 1, Math.round( sx ) + r ); ++xx )
            {
               let v = 0;
               for ( let c = 0; c < channels.length; ++c )
                  v += channels[c][yy*width + xx];
               if ( v > best )
               {
                  best = v;
                  px = xx;
                  py = yy;
               }
            }
      }
      const p = MLRStarPlateau( channels, width, height, px, py, options );
      if ( p !== null && p.pixels >= 2*core.pixelCount )
      {
         measured = { x: p.x, y: p.y, isSaturated: false, rSaturated: p.rPlateau, rCore: p.rPlateau + margin,
                      centroid: { x: p.x, y: p.y }, pixelCount: p.pixels, levels,
                      symmetry: Object.assign( {}, symmetry, { x, y } ), plateau: p };
         if ( !flatTopOption )
            return measured;
      }
   }
   const out = (measured !== null) ? measured :
               { x, y, isSaturated: core.isSaturated, rSaturated, rCore, centroid: core.centroid,
                 pixelCount: core.pixelCount, levels,
                 symmetry: Object.assign( {}, symmetry, { x, y } ), plateau: null };
   // M11g (design 7.28, D138): a flat top under the saturation level, after
   // the measurement of today (the plateau included); it replaces that
   // measurement when it holds flatTopOverBlob times the saturated blob
   if ( flatTopOption )
   {
      out.flatTop = null;
      const ft = MLRStarFlatTop( channels, width, height, x0, y0, { searchRadius, levels } );
      if ( ft !== null && ft.pixels >= MLROption( options, "flatTopOverBlob", MLR_FLAT_TOP_OVER_BLOB )*core.pixelCount )
         return Object.assign( out, { x: ft.x, y: ft.y, isSaturated: true, rSaturated: ft.radius, rCore: ft.rCore,
                                      centroid: { x: ft.x, y: ft.y }, pixelCount: ft.pixels, plateau: null,
                                      flatTop: { pixels: ft.pixels, radius: ft.radius, level: ft.level } } );
   }
   return out;
}

#endif   // __MLRLocal_js

// ----------------------------------------------------------------------------
// EOF MLRLocal.js - Released 2026-12-29
