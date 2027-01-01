// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSourceLocate.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Stage 6 of design section 7.7, source localisation (milestone M7):
 *
 *    peaks   = MLRBlindPatternSearch( maps, options )       step 1 (b)
 *    spikes  = MLRSpikeCentre( channels, w, h, x0, y0, o )  step 5
 *    star    = MLRAssociateStar( lattice, detection, ... )  step 3
 *    located = MLRLocateSources( channels, w, h, options )  steps 1 to 7
 *
 * The source position x* is where the star's light is focused; the pattern
 * centre cp is where the lattice is centred. cp is always fitted from the
 * lattice (MLRFitLattice(), design 7.6). x* comes from, in order of
 * preference:
 *
 *    star     a bright star associated with the lattice and centred by
 *             MLRMeasureStar() (saturated or not);
 *    spikes   the intersection of the diffraction-spike lines, when the
 *             star's core cannot be centred (replaced or clipped, R7);
 *    lattice  no star: the offset predicted by the field map or the saved
 *             patternOffset of the filter, else the source position the
 *             lattice itself gives (the plate map distorts the order ladder
 *             asymmetrically about cp by an amount set by the tilt, so the
 *             fit can free x*: MLRFitLattice( { fitSource } )).
 *
 *    halo     (an addition to the design's methods) a star outside the
 *             frame whose halo enters it: the centre of a power law fitted
 *             to the halo (MLRHaloCentre()).
 *
 * Choices made where section 7.7 leaves room (reported with M7):
 *
 * - Blind search grid: 8 bF (the fit grid's quick level; finer when the
 *   short side would have fewer than 64 grid pixels), centres over the
 *   sensor frame (or the image grown by offFrameMargin) on the same block
 *   lattice, every second centre first and each peak refined about its
 *   point; K over the height range in 5 % steps, s over the broadband range
 *   in steps of 0.03 (one value for narrowband); orders to 3; disc radius
 *   K/(2N). Bright blocks (summed map above 30 robust sigmas: halos, ghost
 *   discs, bright nebula) are left out. The kernel is the mean over the
 *   pupil (disc or annulus) minus the mean over a surround ring of equal
 *   area (weighted means, so masked blocks drop out), in units of its robust
 *   scatter and clipped at +/- 3 (one order landing on a star or a ghost
 *   then adds at most 3). Order positions are those of zero tilt (nearest
 *   grid pixel). A class sum is divided by the square root of its count of
 *   in-frame orders, and the response, the normalised sum over the classes,
 *   is close to a unit normal on noise and is used as the z itself (see
 *   MLRBlindClassResponse() for the deviations from the design's root of
 *   summed squares normalised over the domain: that statistic collapses
 *   when most centres have no positive class, and the lattice's own aliases
 *   inflate a domain-wide scatter). A peak is a candidate when z >= blindZ
 *   and z is at least 1.5 times the largest z of the same pattern turned
 *   22.5 and 67.5 degrees anywhere in the domain. For RGB the search runs on
 *   each channel decorrelated from the others (alpha >= 0 by a robust
 *   regression on the search grid, as in design 7.8); a peak whose response
 *   in its raw channel is below a quarter of its z (the anti-lattice that
 *   minus alpha times another channel's lattice leaves) is ranked by that
 *   raw response.
 * - The blind peaks only place candidates: each is refined with the full
 *   design 7.6 fit (scan over the whole height range, in 3 % K steps for
 *   speed, so z keeps its meaning; centre and source free; alias test).
 * - Bright stars: a detected star is "bright" when it is saturated (5 or
 *   more saturated pixels) or its flux is at least 20 times the median flux
 *   of the candidates (it stands out from the field stars), and it is not
 *   at the frame border. Lattices are fitted about bright stars in rank
 *   order, and only bright stars are associated with blind lattices.
 *   Without this a starless frame would fit and associate field stars.
 *   D463 (design 7.106): where no star is bright so, the one of the largest
 *   flux is, when it has at least 10 times the median flux and 3 times that
 *   of any other candidate: in a short stack nothing is saturated, and where
 *   only a few stars stand out the median is one of them.
 * - A star whose core looks replaced (no saturation and its central pixels
 *   below half the brightest pixel near it, or a flat noise-free centre) or
 *   whose symmetry centre does not converge is located by its spikes when
 *   the train gives vane angles, else its MLRMeasureStar() centre is kept
 *   with method "star" flagged coreReplaced.
 * - Edge candidates: a bright detected candidate at the frame border is
 *   the halo of a star just outside the image; a lattice is fitted about
 *   it with the source free before the blind rounds (the blind search alone
 *   is weak there: the halo raises the rotated null of every pattern).
 * - Zero order: a ghost edge with a common offset of at least 5 % of its
 *   radius (and 15 px/lengthScale) about the star is a zero order of a
 *   tilted reflector; the strongest such edge's centre seeds the pattern
 *   centre (design 4.3).
 * - Several sources: after each accepted source its lattice is subtracted
 *   from the working maps; blind rounds follow the star fits. The joint pass
 *   (two or more sources) refits every source from its lattice with the
 *   others' lattices subtracted: one Gauss-Seidel sweep, which is the joint
 *   refinement pass of step 6 and, through each refit's linear solve, the
 *   block form of the joint linear solve.
 *
 * Coordinates: full-resolution image pixels, centres at integers; sources
 * may lie outside the image.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSourceLocate_js
#define __MLRSourceLocate_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRMaps.js"
#include "MLRLocal.js"
#include "MLRGhostDisc.js"
#include "MLRLatticeFit.js"
#include "MLRDetect.js"
#include "MLRFieldMap.js"
#include "MLRSpikes.js"
#include "MLRSourceEstimate.js"
#include "MLREdgeSearch.js"
#include "MLRMetadata.js"

#define MLR_LOCATE_BLIND_Z            4
#define MLR_LOCATE_MAX_SOURCES        4
#define MLR_LOCATE_OFF_FRAME_MARGIN   0.10
#define MLR_LOCATE_OFFSET_BOUND       0.10     // px/px
#define MLR_LOCATE_TILT_BOUND         0.03     // rad: tiltBound (revision 8.1; 0.015 before)
#define MLR_LOCATE_BOUND_FLOOR        10       // px of a real frame (divided by lengthScale)
#define MLR_LOCATE_BLIND_LEVEL        8        // search grid = 8 bF at most ...
#define MLR_LOCATE_BLIND_MIN_SIDE     64       // ... with at least 64 grid pixels on the short side
#define MLR_LOCATE_BLIND_K_STEP       0.05
#define MLR_LOCATE_BLIND_S_STEP       0.03
#define MLR_LOCATE_BLIND_MAX_ORDER    3
#define MLR_LOCATE_BLIND_CLIP         3
#define MLR_LOCATE_BLIND_PEAKS        6
#define MLR_LOCATE_BLIND_NULL_RATIO   1.5      // a blind peak's z over its rotated null's largest z
#define MLR_LOCATE_BLIND_BRIGHT_K     30       // bright blocks left out of the blind search
#define MLR_LOCATE_BLIND_STRIDE       2        // first pass on every second centre
#define MLR_LOCATE_BLIND_RAW_FRACTION 0.25     // RGB: a peak's raw-channel z below this x z demotes it
#define MLR_LOCATE_BLIND_FITS         2        // blind candidates fitted per round
#define MLR_LOCATE_FIT_K_STEP         0.03     // K step of the fit of a blind candidate
#define MLR_LOCATE_STAR_SATURATED     5        // saturated pixels for a star fit
#define MLR_LOCATE_STAR_OUTSTANDING   20       // or this many times the median candidate flux
#define MLR_LOCATE_STAR_ALONE         10       // D463: with no star bright so, the brightest from this many times on
#define MLR_LOCATE_STAR_ALONE_NEXT    3        // D463: ... and this many times the next one's flux
#define MLR_LOCATE_ZERO_ORDER_OFFSET  0.05     // of R0: a tilted reflector's zero order
#define MLR_LOCATE_ZERO_MIN_OFFSET    15       // px of a real frame (divided by lengthScale)
#define MLR_LOCATE_GHOST_OFFSET       0.3      // maxOffsetFraction of the ghost search (design 4.3)
#define MLR_LOCATE_JOINT_EVALUATIONS  120
#define MLR_LOCATE_EDGE_PASSES        2        // refits of an edge lattice about its fitted source
#define MLR_LOCATE_HALO_START_BLOCKS  4        // the halo-centre fit starts this far outside the border
#define MLR_LOCATE_HALO_DECADES       0.02     // ... and uses the halo above 2 % of its in-frame peak
#define MLR_LOCATE_FLUX_LIMIT         1.0      // design 7.12 reflectionFluxLimit (M9)
#define MLR_LOCATE_FLAT_TOP           5        // pixels on a flat top: a saturated star (M9)
#define MLR_LOCATE_GLASS_FLUX         2        // D346: a star this many times as bright must show the pattern too
#define MLR_LOCATE_GLASS_SIZE         1.25     // the size of its reflections, within this factor
#define MLR_LOCATE_GLASS_STEP         1.1      // and their first distance from the middle
#define MLR_LOCATE_NO_SOURCE_SAME_K   0.10     // M11k (D172): a refused pattern found again, K within 10 %
#define MLR_SECOND_PASS_BAND          1.5      // design 7.6: acceptZ - 1.5 <= z < acceptZ (M9)
#define MLR_SECOND_PASS_NULL          2        // ... score >= 2 x the rotated null
#define MLR_SECOND_PASS_SIGMA         4        // ... summed amplitude >= 4 sigma
#define MLR_SECOND_PASS_K             0.01     // guard 2: K within 1 %
#define MLR_SECOND_PASS_DISC          0.05     // ... disc radius within 5 %
#define MLR_SECOND_PASS_EPSILON       0.05     // ... epsilon within 0.05
#define MLR_SECOND_PASS_CHEAP_SECONDS 60       // D20: the cheap trigger, T2 <= 60 s (M9b)
#define MLR_SECOND_PASS_T_MAPS        4.0e-8   // D20 cost formula ("frame"): s per pixel and channel of the strip pass
#define MLR_SECOND_PASS_T_FIT         2.0e-5   // ... s per reduced cell of the finer fit, per mode unit
// M11s (design 7.36, D247 to D249; R43; provisional: one machine and build)
#define MLR_SECOND_PASS_T_MAPS_WORK   7.6e-8   // "work": s per pixel and channel of the strip pass
#define MLR_SECOND_PASS_G             1.0      // ... the finer fit per G times the refined first pass's work
#define MLR_SECOND_PASS_G_FORCED      2.0      // ... a forced pass's finer fit per G times the first pass's work
#define MLR_SECOND_PASS_K_FIRST       0.6      // ... the first pass refined inside a forced pass, one channel
#define MLR_SECOND_PASS_K_FIRST_RGB   3        // ... the same on RGB
#define MLR_DISC_SKY_K_STEP           9        // ... the step's fit per scan work of the star's first fit
#define MLR_DISC_SKY_NULL_RATIO       8        // M11i (D149) discSkyNullRatio: the retry's third step, score >= 8 x the turned null
#define MLR_DISC_SKY_MAX_SECONDS      60       // ... discSkyMaxSeconds: it runs by itself up to this estimate (D20's limit)
#define MLR_DISC_SKY_T_FIT            2.5e-4   // ... discSkyTimePerBlock ("frame"): s per fit block of one star's fit with discSky
// D339 (design 7.59): the search by edges and the fit from what it finds
#define MLR_LOCATE_EDGES_STARS        2        // the brightest stars it is made about
#define MLR_LOCATE_SIZES_STARS        2        // D371: the stars whose fit is tried at other sizes when the focal ratio is not known
#define MLR_LOCATE_BRIGHT_STARS       2        // D374: the stars whose refused fit is made again with the scan for bright reflections
#define MLR_LOCATE_SIZES_LEAN         0.05     // ... a size fitted this far from the one assumed may be pulled by it (the bound is 0.15): the next one is tried too
#define MLR_LOCATE_EDGES_H_MIN        6        // mm: a nearer surface's reflections are too small to have edges of their own
#define MLR_LOCATE_EDGES_NULL_RATIO   2        // the fit's score over the turned null: the search has its own proof (every other fit: 3)
#define MLR_LOCATE_EDGES_SPACING      0.06     // the fit stays with the search: spacing within 6 % ...
#define MLR_LOCATE_EDGES_SIZE         0.12     // ... the reflections' size within 12 % ...
#define MLR_LOCATE_EDGES_CENTRE       0.35     // ... the middle within 0.35 of their radius
#define MLR_SPLIT_HALF_SIGMA          3        // guard 4 (provisional)
#define MLR_SPLIT_HALF_RATIO          2.5
#define MLR_GHOST_CENTRE_OFFSET       0.05     // design 7.5 step 5: offsets about the pattern centre

// ----------------------------------------------------------------------------
// Working maps and lattice models
// ----------------------------------------------------------------------------

/*
 * D463 (design 7.106): the one candidate star that outshines all others, for
 * an image without a star that is bright by the rule at the top of this file:
 * the largest flux inside the frame, at least MLR_LOCATE_STAR_ALONE times the
 * median and MLR_LOCATE_STAR_ALONE_NEXT times any other candidate's; or null.
 */
function MLRLocateStarAlone( stars, medianFlux )
{
   let best = null, next = 0;
   for ( const c of stars )
      if ( best === null || c.flux > best.flux )
      {
         next = (best !== null) ? best.flux : 0;
         best = c;
      }
      else if ( c.flux > next )
         next = c.flux;
   if ( best === null || best.atBorder || !(medianFlux > 0) )
      return null;
   return (best.flux >= MLR_LOCATE_STAR_ALONE*medianFlux && best.flux >= MLR_LOCATE_STAR_ALONE_NEXT*next) ? best : null;
}

/*
 * A copy of MLRMaps whose mean and suppressed maps can be modified.
 */
function MLRLocateCopyMaps( maps )
{
   return Object.assign( {}, maps, {
      mean: maps.mean.map( a => Float32Array.from( a ) ),
      suppressed: (maps.suppressed !== null) ? maps.suppressed.map( a => Float32Array.from( a ) ) : null
   } );
}

/*
 * The model of one lattice on the grid of maps (factor bF), for amplitudes
 * (MLROrderClasses( lattice.maxOrder ) order): a Float64Array of the grid.
 */
function MLRLatticeModelMap( lattice, amplitudes, maps )
{
   const tile = MLRNewTile( 0, 0, maps.width, maps.height, maps.factor );
   const geometry = MLRLatticeGeometry( lattice );
   const out = new Float64Array( maps.width*maps.height );
   // lattice copies (design 7.17, M9b): the sum of the copies at their
   // weights; a lattice without copies is drawn once, as before
   const list = MLRLatticeCopyCentres( lattice.patternCentre.x, lattice.patternCentre.y, lattice.copies );
   const copies = (list === null) ? [ { cx: lattice.patternCentre.x, cy: lattice.patternCentre.y, weight: 1 } ] : list;
   for ( const cp of copies )
   {
      const star = MLRStarForPatternCentre( lattice.star.x, lattice.star.y, cp.cx, cp.cy, lattice.K );
      const basis = MLRRenderLatticeBasisSparse( tile, star, geometry, { edgeWidth: lattice.edgeWidth || 0 } );
      for ( let j = 0; j < basis.images.length && j < amplitudes.length; ++j )
      {
         const a = (list === null) ? amplitudes[j] : cp.weight*amplitudes[j];
         if ( !(amplitudes[j] > 0) )
            continue;
         const im = basis.images[j];
         for ( let p = 0; p < im.index.length; ++p )
            out[im.index[p]] += a*im.value[p];
      }
   }
   return out;
}

/*
 * Adds sign x the accepted lattice light of a list of lattices to the mean
 * and suppressed maps of working maps (in place): each accepted channel's
 * amplitudes (MLRRemovalPlan() rules).
 */
function MLRLocateAddLattices( work, lattices, sign )
{
   const n = work.width*work.height;
   for ( const L of lattices )
   {
      if ( !(L.accepted || L.forced) || L.enabled === false )
         continue;
      for ( const pc of L.perChannel )
      {
         if ( !MLRLatticeChannelUsed( L, pc ) || !(pc.channel >= 0 && pc.channel < work.channels) )
            continue;
         const m = MLRLatticeModelMap( L, pc.amplitudes, work );
         const mean = work.mean[pc.channel];
         const supp = (work.suppressed !== null) ? work.suppressed[pc.channel] : null;
         for ( let q = 0; q < n; ++q )
            if ( m[q] !== 0 )
            {
               mean[q] += sign*m[q];
               if ( supp !== null )
                  supp[q] += sign*m[q];
            }
      }
   }
}

/*
 * Radial halo models of bright stars (choice made in M7): per star and
 * channel, MLRHaloEstimate() (25th percentile across sectors, non-
 * increasing) of the sky-subtracted suppressed map about the star, used
 * from 2 rCore outwards where it is positive. A fit about one star subtracts
 * the halos of the others first: a halo is radial about its own star only,
 * so the fit's ring projection removes it there but nowhere else (twoSources:
 * star B's halo alone moved star A's K by 2 % and its centre by 16 px).
 * stars: [ { x, y, rCore } ]. Returns [ [ { ci, cj, rIn, halo } per channel ]
 * per star ].
 */
function MLRLocateHaloModels( maps, stars, skyModels )
{
   const f = maps.factor;
   const out = [];
   for ( const st of stars )
   {
      const perChannel = [];
      const ci = MLRToReduced( st.x, f );
      const cj = MLRToReduced( st.y, f );
      for ( let c = 0; c < maps.channels; ++c )
      {
         const sky = MLRRenderSkyModel( skyModels[c], f );
         const off = (maps.suppressed !== null) ? (skyModels[c].suppressedOffset || 0) : 0;
         const src = (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c];
         const skyOff = new Float64Array( sky.length );
         for ( let q = 0; q < sky.length; ++q )
            skyOff[q] = sky[q] + off;
         const profiles = MLRSectorProfiles( src, maps.width, maps.height, ci, cj, { sky: skyOff } );
         perChannel.push( { ci, cj, rIn: 2*(st.rCore || 0)/f + 1, halo: MLRHaloEstimate( profiles, null ) } );
      }
      out.push( perChannel );
   }
   return out;
}

/*
 * A copy of maps with the halo models of stars subtracted, except the one at
 * index except (-1: none excepted). null when there is nothing to subtract.
 */
function MLRLocateWithoutHalos( maps, haloModels, except )
{
   let any = false;
   for ( let k = 0; k < haloModels.length; ++k )
      if ( k !== except )
         any = true;
   if ( !any )
      return null;
   const out = MLRLocateCopyMaps( maps );
   for ( let k = 0; k < haloModels.length; ++k )
   {
      if ( k === except )
         continue;
      for ( let c = 0; c < maps.channels; ++c )
      {
         MLRHeartbeat();
         const hm = haloModels[k][c];
         const mean = out.mean[c];
         const supp = (out.suppressed !== null) ? out.suppressed[c] : null;
         for ( let j = 0, q = 0; j < maps.height; ++j )
            for ( let i = 0; i < maps.width; ++i, ++q )
            {
               const r = Math.hypot( i - hm.ci, j - hm.cj );
               if ( r < hm.rIn )
                  continue;
               const h = MLRHaloValue( hm.halo, r );
               if ( h > 0 )
               {
                  mean[q] -= h;
                  if ( supp !== null )
                     supp[q] -= h;
               }
            }
      }
   }
   return out;
}

/*
 * Per-channel sky models of maps (MLRFitSkyModel() on the suppressed map,
 * levelled by the mean map).
 */
function MLRLocateSkyModels( maps )
{
   const out = [];
   for ( let c = 0; c < maps.channels; ++c )
      out.push( MLRFitSkyModel( (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c], maps.width, maps.height, {
         factor: maps.factor, fullWidth: maps.fullWidth, fullHeight: maps.fullHeight,
         mask: (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[c] : null,
         sigmaMap: (maps.sigma !== null && maps.sigma !== undefined) ? maps.sigma[c] : null,
         meanMap: maps.mean[c] } ) );
   return out;
}

// ----------------------------------------------------------------------------
// Blind pattern search (design 7.7 step 1 b)
// ----------------------------------------------------------------------------

/*
 * Row prefix sums of v w and w over a width x height grid: Float64Array of
 * height x (width + 1) each.
 */
function MLRBlindPrefix( values, weights, width, height )
{
   const W1 = width + 1;
   const pv = new Float64Array( height*W1 );
   const pw = new Float64Array( height*W1 );
   for ( let j = 0; j < height; ++j )
   {
      let sv = 0;
      let sw = 0;
      for ( let i = 0; i < width; ++i )
      {
         const q = j*width + i;
         const w = weights[q];
         if ( w > 0 )
         {
            sv += w*values[q];
            sw += w;
         }
         pv[j*W1 + i + 1] = sv;
         pw[j*W1 + i + 1] = sw;
      }
   }
   return { pv, pw, W1 };
}

/*
 * Weighted sums over the disc of radius r (grid px, pixel centres within r)
 * about every grid pixel: { sv, sw, area } (Float64Array each, area the
 * nominal pixel count).
 */
function MLRBlindDiscSums( prefix, width, height, r )
{
   const R = Math.floor( r );
   const half = new Int32Array( 2*R + 1 );
   let area = 0;
   for ( let d = -R; d <= R; ++d )
   {
      half[d + R] = Math.floor( Math.sqrt( Math.max( 0, r*r - d*d ) ) );
      area += 2*half[d + R] + 1;
   }
   const sv = new Float64Array( width*height );
   const sw = new Float64Array( width*height );
   const W1 = prefix.W1;
   for ( let j = 0; j < height; ++j )
   {
      MLRHeartbeat();
      for ( let i = 0; i < width; ++i )
      {
         let a = 0;
         let b = 0;
         for ( let d = -R; d <= R; ++d )
         {
            const jj = j + d;
            if ( jj < 0 || jj >= height )
               continue;
            const h = half[d + R];
            const i0 = Math.max( 0, i - h );
            const i1 = Math.min( width - 1, i + h );
            if ( i1 < i0 )
               continue;
            a += prefix.pv[jj*W1 + i1 + 1] - prefix.pv[jj*W1 + i0];
            b += prefix.pw[jj*W1 + i1 + 1] - prefix.pw[jj*W1 + i0];
         }
         sv[j*width + i] = a;
         sw[j*width + i] = b;
      }
   }
   return { sv, sw, area };
}

/*
 * The pupil-kernel response E of a grid image for disc radius r (grid px)
 * and obstruction epsilon: mean over the pupil minus mean over a surround
 * ring of equal area, in robust sigmas, clipped at +/- MLR_LOCATE_BLIND_CLIP.
 * Pixels whose pupil or surround is less than half covered get NaN.
 */
function MLRBlindResponse( prefix, width, height, r, epsilon )
{
   MLRHeartbeat();
   const outer = MLRBlindDiscSums( prefix, width, height, r );
   const ro = r*Math.sqrt( 2 - epsilon*epsilon );
   const ring = MLRBlindDiscSums( prefix, width, height, Math.max( ro, r + 1 ) );
   const hole = (epsilon > 0 && epsilon*r >= 0.5) ? MLRBlindDiscSums( prefix, width, height, epsilon*r ) : null;
   const n = width*height;
   const E = new Float64Array( n ).fill( NaN );
   const pupilArea = outer.area - ((hole !== null) ? hole.area : 0);
   const ringArea = ring.area - outer.area;
   const valid = [];
   for ( let q = 0; q < n; ++q )
   {
      const pv = outer.sv[q] - ((hole !== null) ? hole.sv[q] : 0);
      const pw = outer.sw[q] - ((hole !== null) ? hole.sw[q] : 0);
      const sv = ring.sv[q] - outer.sv[q];
      const sw = ring.sw[q] - outer.sw[q];
      if ( !(pw >= 0.5*pupilArea) || !(sw >= 0.5*ringArea) || !(pw > 0) || !(sw > 0) )
         continue;
      E[q] = pv/pw - sv/sw;
      valid.push( E[q] );
   }
   if ( valid.length < 10 )
      return E;
   const s = MLRMADSigma( valid );
   const clip = MLR_LOCATE_BLIND_CLIP;
   for ( let q = 0; q < n; ++q )
      if ( E[q] === E[q] )
      {
         const z = (s > 0) ? E[q]/s : 0;
         E[q] = (z > clip) ? clip : ((z < -clip) ? -clip : z);
      }
   return E;
}

/*
 * The blind pattern search of design 7.7 step 1 (b); see the file header.
 *
 * maps: MLRMaps at bF (the working maps, accepted lattices subtracted).
 * options:
 *    skyModels      per-channel sky models (fitted here)
 *    focalRatio     N (disc radius K/(2N)); else 0.075 K
 *    obstruction    epsilon of the kernel (0)
 *    kRange         [ Kmin, Kmax ] px, or sImgUm with hRangeMm ([ 3, 45 ])
 *    s              the grating sine (narrowband); else sRange [ 0.10, 0.27 ]
 *    kStep (0.03), sStep (0.03), maxOrder (3), level (8: grid of 8 bF)
 *    frame          { x0, y0, x1, y1 } the search domain (image coordinates;
 *                   default the image grown by offFrameMargin)
 *    offFrameMargin (0.10), blindZ (4), maxPeaks (6)
 *    exclusion      left-out areas (M11g, design 7.28): the blocks of the
 *                   fit grid whose centre they hold get no weight
 * Returns { peaks: [ { cx, cy, K, s, z, zNull, zRaw, passesNull, channel,
 *           inFrame } ] (ranked by z; see zRaw), factor,
 *           trials, frame }.
 */
function MLRBlindPatternSearch( maps, options )
{
   const f = maps.factor;
   // the search grid: 8 bF, or finer so that the short side keeps at least
   // MLR_LOCATE_BLIND_MIN_SIDE grid pixels (a small frame)
   const autoLevel = Math.max( 1, Math.min( MLR_LOCATE_BLIND_LEVEL,
      Math.floor( Math.min( maps.fullWidth, maps.fullHeight )/(MLR_LOCATE_BLIND_MIN_SIDE*f) ) ) );
   const level = MLROption( options, "level", autoLevel );
   const F = f*level;
   const fullW = maps.fullWidth;
   const fullH = maps.fullHeight;
   const N = MLROption( options, "focalRatio", 0 );
   const epsilon = MLROption( options, "obstruction", 0 );
   const sFixed = MLROption( options, "s", 0 );
   const sRange = MLROption( options, "sRange", [ MLR_FIT_S_MIN, MLR_FIT_S_MAX ] );
   const kStep = MLROption( options, "kStep", MLR_LOCATE_BLIND_K_STEP );
   const sStep = MLROption( options, "sStep", MLR_LOCATE_BLIND_S_STEP );
   const maxOrder = MLROption( options, "maxOrder", MLR_LOCATE_BLIND_MAX_ORDER );
   const blindZ = MLROption( options, "blindZ", MLR_LOCATE_BLIND_Z );
   const maxPeaks = MLROption( options, "maxPeaks", MLR_LOCATE_BLIND_PEAKS );
   let kRange = MLROption( options, "kRange", null );
   if ( kRange === null )
   {
      const sImgUm = MLROption( options, "sImgUm", 0 );
      if ( !(sImgUm > 0) )
         throw new Error( "MLRBlindPatternSearch(): needs kRange or sImgUm" );
      const hr = MLROption( options, "hRangeMm", [ MLR_FIT_H_MIN_MM, MLR_FIT_H_MAX_MM ] );
      kRange = [ MLRPlateConstant( hr[0], sImgUm ), MLRPlateConstant( hr[1], sImgUm ) ];
   }
   const margin = MLROption( options, "offFrameMargin", MLR_LOCATE_OFF_FRAME_MARGIN );
   const frame = MLROption( options, "frame", { x0: -margin*fullW, y0: -margin*fullH,
                                                x1: (fullW - 1) + margin*fullW, y1: (fullH - 1) + margin*fullH } );

   // the search-grid images: each channel minus the mean of the others
   const fine = MLRLatticeNewGrid( fullW, fullH, f );
   const coarse = MLRLatticeNewGrid( fullW, fullH, F );
   const skyModels = MLROption( options, "skyModels", null ) || MLRLocateSkyModels( maps );
   const nc = maps.channels;
   const n = fine.n;
   const base = [];
   const wFine = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
      wFine[q] = fine.partial[q] ? 0 : 1;
   for ( let c = 0; c < nc; ++c )
   {
      const sky = MLRRenderSkyModel( skyModels[c], f );
      const src = (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c];
      const off = (maps.suppressed !== null) ? (skyModels[c].suppressedOffset || 0) : 0;
      const v = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         v[q] = src[q] - sky[q] - off;
         if ( maps.suppressedMask !== null && maps.suppressedMask !== undefined && maps.suppressedMask[c][q] )
            wFine[q] = 0;
      }
      base.push( v );
   }
   // M11g (design 7.28, D133): the left-out areas, before the bright blocks'
   // statistics
   const exclusion = MLROption( options, "exclusion", null );
   if ( !MLRExclusionIsEmpty( exclusion ) )
   {
      const left = MLRExclusionRaster( exclusion, fine );
      for ( let q = 0; q < n; ++q )
         if ( left[q] )
            wFine[q] = 0;
   }
   // bright blocks (a halo, a ghost disc, bright nebula) are left out of
   // the search and its decorrelation: the summed map above
   // MLR_LOCATE_BLIND_BRIGHT_K robust sigmas, grown by one block (choice made
   // in M7: the search has no radial projection, and an off-frame star's
   // halo at the frame edge otherwise sets the colour coefficients)
   {
      const sum = new Float64Array( n );
      const used = [];
      for ( let q = 0; q < n; ++q )
      {
         for ( let c = 0; c < nc; ++c )
            sum[q] += base[c][q];
         if ( wFine[q] > 0 )
            used.push( sum[q] );
      }
      const med = MLRMedian( used );
      const sig = MLRMADSigma( used );
      const limit = med + MLROption( options, "blindBrightK", MLR_LOCATE_BLIND_BRIGHT_K )*sig;
      const bright = new Uint8Array( n );
      for ( let q = 0; q < n; ++q )
         if ( sum[q] > limit )
            bright[q] = 1;
      for ( let j = 0; j < fine.height; ++j )
         for ( let i = 0; i < fine.width; ++i )
            if ( bright[j*fine.width + i] )
               for ( let jj = Math.max( 0, j - 1 ); jj <= Math.min( fine.height - 1, j + 1 ); ++jj )
                  for ( let ii = Math.max( 0, i - 1 ); ii <= Math.min( fine.width - 1, i + 1 ); ++ii )
                     wFine[jj*fine.width + ii] = 0;
   }
   const reduced = base.map( v => MLRLatticeReduce( v, wFine, fine, coarse ) );
   const images = [];
   for ( let c = 0; c < nc; ++c )
   {
      const r = reduced[c];
      let v = r.values;
      let alpha = null;
      if ( nc > 1 )
      {
         alpha = MLRBlindDecorrelation( reduced, c );
         v = Float64Array.from( r.values );
         for ( let k = 0; k < nc; ++k )
            if ( k !== c && alpha[k] > 0 )
               for ( let q = 0; q < v.length; ++q )
                  v[q] -= alpha[k]*reduced[k].values[q];
      }
      images.push( { channel: c, alpha, values: v, weights: r.weights,
                     prefix: MLRBlindPrefix( v, r.weights, coarse.width, coarse.height ),
                     rawPrefix: (nc > 1) ? MLRBlindPrefix( r.values, r.weights, coarse.width, coarse.height ) : null } );
   }
   const cw = coarse.width;
   const ch = coarse.height;
   // centres: the block lattice of the coarse grid over the frame
   const ci0 = Math.floor( MLRToReduced( frame.x0, F ) );
   const ci1 = Math.ceil( MLRToReduced( frame.x1, F ) );
   const cj0 = Math.floor( MLRToReduced( frame.y0, F ) );
   const cj1 = Math.ceil( MLRToReduced( frame.y1, F ) );
   const dw = ci1 - ci0 + 1;
   const dh = cj1 - cj0 + 1;
   const zBest = new Float64Array( dw*dh ).fill( -Infinity );
   const tBest = new Int32Array( dw*dh ).fill( -1 );
   const trials = [];
   const kValues = [];
   for ( let K = kRange[0]; K <= kRange[1]*(1 + 1e-12); K *= 1 + kStep )
      kValues.push( K );
   const sValues = [];
   if ( sFixed > 0 )
      sValues.push( sFixed );
   else
      for ( let s = sRange[0]; s <= sRange[1] + 1e-12; s += sStep )
         sValues.push( s );
   const classes = MLROrderClasses( maxOrder );
   const classCount = classes.length;
   const R = new Float64Array( dw*dh );
   const domain = { ci0, cj0, dw, dh, cw, ch };
   // the first pass evaluates every second centre (choice made in M7, for
   // speed); each peak is then refined on the full centre grid
   const stride = MLROption( options, "stride", MLR_LOCATE_BLIND_STRIDE );
   for ( const K of kValues )
   {
      const r = ((N > 0) ? K/(2*N) : MLR_FIT_DISC_PER_K*K)/F;
      const responses = images.map( im => MLRBlindResponse( im.prefix, cw, ch, Math.max( 0.5, r ), epsilon ) );
      for ( const s of sValues )
      {
         const offsets = MLRBlindOffsets( classes, K, s, F, 0 );
         for ( let c = 0; c < images.length; ++c )
         {
            const st = MLRBlindClassResponse( responses[c], offsets, classCount, domain, R, stride );
            if ( st === null )
               continue;
            const t = trials.length;
            trials.push( { K, s, channel: images[c].channel } );
            for ( let q = 0; q < dw*dh; ++q )
               if ( R[q] === R[q] )
               {
                  const z = R[q];
                  if ( z > zBest[q] )
                  {
                     zBest[q] = z;
                     tBest[q] = t;
                  }
               }
         }
      }
   }

   // peaks: local maxima of the best z, non-maximum suppressed within half
   // the first-order spacing of their trial
   const found = [];
   for ( let dj = 0; dj < dh; dj += stride )
      for ( let di = 0; di < dw; di += stride )
      {
         const q = dj*dw + di;
         const z = zBest[q];
         if ( !(z >= blindZ) )
            continue;
         let isMax = true;
         for ( let b = -stride; b <= stride && isMax; b += stride )
            for ( let a = -stride; a <= stride; a += stride )
            {
               const ii = di + a;
               const jj = dj + b;
               if ( (a === 0 && b === 0) || ii < 0 || jj < 0 || ii >= dw || jj >= dh )
                  continue;
               const u = zBest[jj*dw + ii];
               if ( u > z || (u === z && jj*dw + ii < q) )
               {
                  isMax = false;
                  break;
               }
            }
         if ( isMax )
            found.push( { di, dj, z, t: tBest[q] } );
      }
   // each peak refined on the full grid about its stride point, for its trial
   const responseCache = new Map();
   function TrialResponse( t, raw )
   {
      const key = t + (raw ? "r" : "");
      let E = responseCache.get( key );
      if ( E === undefined )
      {
         const tr = trials[t];
         const r = ((N > 0) ? tr.K/(2*N) : MLR_FIT_DISC_PER_K*tr.K)/F;
         const im = images.find( q => q.channel === tr.channel );
         E = MLRBlindResponse( raw ? im.rawPrefix : im.prefix, cw, ch, Math.max( 0.5, r ), epsilon );
         responseCache.set( key, E );
      }
      return E;
   }
   if ( stride > 1 )
      for ( const p of found )
      {
         const tr = trials[p.t];
         const E = TrialResponse( p.t, false );
         const offsets = MLRBlindOffsets( classes, tr.K, tr.s, F, 0 );
         let best = { di: p.di, dj: p.dj, z: p.z };
         for ( let b = -(stride - 1); b <= stride - 1; ++b )
            for ( let a = -(stride - 1); a <= stride - 1; ++a )
            {
               const di = p.di + a;
               const dj = p.dj + b;
               if ( (a === 0 && b === 0) || di < 0 || dj < 0 || di >= dw || dj >= dh )
                  continue;
               const z = MLRBlindCentreResponse( E, offsets, classCount, ci0 + di, cj0 + dj, cw, ch );
               if ( z > best.z )
                  best = { di, dj, z };
            }
         p.di = best.di;
         p.dj = best.dj;
         p.z = best.z;
      }
   found.sort( ( a, b ) => (b.z - a.z) || (a.dj - b.dj) || (a.di - b.di) );
   const peaks = [];
   const nullRatio = MLROption( options, "blindNullRatio", MLR_LOCATE_BLIND_NULL_RATIO );
   const nullCache = new Map();
   for ( const p of found )
   {
      const tr = trials[p.t];
      const X1 = MLRLadderRadius( tr.K, tr.s, 1 )/F;
      if ( peaks.some( k => Math.hypot( k.di - p.di, k.dj - p.dj ) < 0.5*X1 ) )
         continue;
      // The rotated null of the peak's trial (choice made in M7): the
      // largest z anywhere in the domain of the same pattern turned 22.5 and
      // 67.5 degrees. A ghost disc, a nebula knot or a lattice remnant
      // raises the response of any pattern, aligned with the sensor or not.
      let zNull = nullCache.get( p.t );
      if ( zNull === undefined )
      {
         zNull = -Infinity;
         const E = TrialResponse( p.t, false );
         for ( const deg of [ MLR_FIT_NULL_ROTATION_DEG, 3*MLR_FIT_NULL_ROTATION_DEG ] )
         {
            const st = MLRBlindClassResponse( E, MLRBlindOffsets( classes, tr.K, tr.s, F, deg*Math.PI/180 ), classCount,
                                              domain, R, stride );
            if ( st !== null )
               for ( let q = 0; q < dw*dh; ++q )
                  if ( R[q] === R[q] )
                     zNull = Math.max( zNull, R[q] );
         }
         nullCache.set( p.t, zNull );
      }
      // RGB (choice made in M7): the response of the raw channel at the
      // peak. A channel's decorrelated image holds minus alpha times a
      // lattice of another channel, and that anti-lattice responds between
      // its discs; the raw channel has no lattice there. Peaks are ranked
      // by z, except that a peak whose raw z is below a quarter of its z
      // ranks by its raw z.
      let zRaw = p.z;
      if ( images[0].rawPrefix !== null )
      {
         zRaw = MLRBlindCentreResponse( TrialResponse( p.t, true ), MLRBlindOffsets( classes, tr.K, tr.s, F, 0 ), classCount,
                                        ci0 + p.di, cj0 + p.dj, cw, ch );
         if ( !(zRaw === zRaw) )
            zRaw = -Infinity;
      }
      const cx = MLRToFull( ci0 + p.di, F );
      const cy = MLRToFull( cj0 + p.dj, F );
      peaks.push( { di: p.di, dj: p.dj, cx, cy, K: tr.K, s: tr.s, z: p.z, zNull, zRaw, channel: tr.channel,
                    inFrame: cx >= -0.5 && cy >= -0.5 && cx <= fullW - 0.5 && cy <= fullH - 0.5,
                    passesNull: p.z >= nullRatio*Math.max( zNull, 0 ) } );
      if ( peaks.length >= ((images[0].rawPrefix !== null) ? 4*maxPeaks : maxPeaks) )
         break;
   }
   const RankKey = p => (p.zRaw >= MLR_LOCATE_BLIND_RAW_FRACTION*p.z) ? p.z : Math.min( p.z, p.zRaw );
   peaks.sort( ( a, b ) => (RankKey( b ) - RankKey( a )) || (b.z - a.z) );
   peaks.length = Math.min( peaks.length, maxPeaks );
   return { peaks: peaks.map( p => ( { cx: p.cx, cy: p.cy, K: p.K, s: p.s, z: p.z, zNull: p.zNull, zRaw: p.zRaw,
                                       passesNull: p.passesNull, channel: p.channel, inFrame: p.inFrame } ) ),
            factor: F, trials: trials.length, frame };
}

/*
 * The class response of one centre (i, j) of the search grid (see
 * MLRBlindClassResponse()); NaN when no class has an in-frame order.
 */
function MLRBlindCentreResponse( E, offsets, classCount, i, j, cw, ch )
{
   const sums = new Float64Array( classCount );
   const counts = new Int32Array( classCount );
   for ( const o of offsets )
   {
      const ii = i + o.di;
      const jj = j + o.dj;
      if ( ii < 0 || jj < 0 || ii >= cw || jj >= ch )
         continue;
      const e = E[jj*cw + ii];
      if ( e === e )
      {
         sums[o.k] += e;
         ++counts[o.k];
      }
   }
   let rr = 0;
   let present = 0;
   for ( let k = 0; k < classCount; ++k )
      if ( counts[k] > 0 )
      {
         ++present;
         rr += sums[k]/Math.sqrt( counts[k] );
      }
   return (present > 0) ? rr/Math.sqrt( present ) : NaN;
}

/*
 * Colour decorrelation of a search-grid channel (design 7.8, for the blind
 * search): alpha >= 0 of the biweight-reweighted least squares of channel
 * c on the others (a constant included), dropping the most negative channel
 * until all are >= 0. reduced: [ { values, weights } ] per channel.
 * Returns Float64Array alpha (alpha[c] = 0).
 */
function MLRBlindDecorrelation( reduced, c )
{
   const nc = reduced.length;
   const alpha = new Float64Array( nc );
   const n = reduced[c].values.length;
   const w0 = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      let w = reduced[c].weights[q];
      for ( let k = 0; k < nc; ++k )
         w = Math.min( w, reduced[k].weights[q] );
      w0[q] = (w > 0) ? 1 : 0;
   }
   const ones = new Float64Array( n ).fill( 1 );
   let active = [];
   for ( let k = 0; k < nc; ++k )
      if ( k !== c )
         active.push( k );
   while ( active.length > 0 )
   {
      const cols = active.map( k => reduced[k].values ).concat( [ ones ] );
      let w = w0;
      let x = null;
      for ( let pass = 0; pass <= MLR_FIT_IRLS_PASSES; ++pass )
      {
         x = MLRSolveWeightedLeastSquares( cols, reduced[c].values, w, { ridge: 1e-10 } ).x;
         if ( pass === MLR_FIT_IRLS_PASSES )
            break;
         const r = new Float64Array( n );
         const used = [];
         for ( let q = 0; q < n; ++q )
         {
            let v = reduced[c].values[q];
            for ( let k = 0; k < cols.length; ++k )
               v -= x[k]*cols[k][q];
            r[q] = v;
            if ( w0[q] > 0 )
               used.push( v );
         }
         const scale = (used.length > 10) ? MLRMADSigma( used ) : 0;
         if ( !(scale > 0) )
            break;
         const nw = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            const u = r[q]/(MLR_BIWEIGHT_C*scale);
            const b = 1 - u*u;
            nw[q] = (w0[q] > 0 && b > 0) ? b*b : 0;
         }
         w = nw;
      }
      let worst = -1;
      for ( let k = 0; k < active.length; ++k )
         if ( x[k] < 0 && (worst < 0 || x[k] < x[worst]) )
            worst = k;
      if ( worst < 0 )
      {
         for ( let k = 0; k < active.length; ++k )
            alpha[active[k]] = x[k];
         break;
      }
      active.splice( worst, 1 );
   }
   return alpha;
}

/*
 * The order offsets of a trial lattice (K, s) of zero tilt, turned by phi
 * (radians), in grid pixels of factor F: [ { di, dj, k (class) } ], orders
 * to the classes' maximum.
 */
function MLRBlindOffsets( classes, K, s, F, phi )
{
   const offsets = [];
   for ( let k = 0; k < classes.length; ++k )
      for ( const [ m, n ] of classes[k].orders )
      {
         const d = MLROrderDirection( m, n, s, 0, 0, phi );
         if ( !d.propagates )
            continue;
         const p = MLRPlateMap( d.a, d.b, K );
         offsets.push( { di: Math.round( p.x/F ), dj: Math.round( p.y/F ), k } );
      }
   return offsets;
}

/*
 * The class response R of every domain centre for a kernel response E and
 * order offsets (into R, NaN where no class has an in-frame order): the sum
 * of the class sums, each divided by the square root of its in-frame
 * count, divided by the square root of the number of classes present.
 * Returns { median, scatter } of R, or null when there are too few centres.
 *
 * Deviation from design 7.7 (M7): the design's response is the root of the
 * summed squares of the positive class sums. Over a sensor frame larger than
 * the image, most centres keep few in-frame orders and more than half of
 * them have no positive class at all, so that response has a point mass at
 * zero, its median and MAD collapse to 0, and its z becomes meaningless
 * (thousands on noise). The signed sum has a continuous null, and a class
 * that is absent (evenOrders) costs only its noise.
 */
function MLRBlindClassResponse( E, offsets, classCount, domain, R, stride )
{
   const step = (stride > 1) ? stride : 1;
   if ( step > 1 )
      R.fill( NaN );
   const ci0 = domain.ci0;
   const cj0 = domain.cj0;
   const dw = domain.dw;
   const dh = domain.dh;
   const cw = domain.cw;
   const ch = domain.ch;
   const sums = new Float64Array( classCount );
   const counts = new Int32Array( classCount );
   const used = [];
   for ( let dj = 0; dj < dh; dj += step )
      for ( let di = 0; di < dw; di += step )
      {
         const i = ci0 + di;
         const j = cj0 + dj;
         sums.fill( 0 );
         counts.fill( 0 );
         for ( const o of offsets )
         {
            const ii = i + o.di;
            const jj = j + o.dj;
            if ( ii < 0 || jj < 0 || ii >= cw || jj >= ch )
               continue;
            const e = E[jj*cw + ii];
            if ( e === e )
            {
               sums[o.k] += e;
               ++counts[o.k];
            }
         }
         let rr = 0;
         let present = 0;
         for ( let k = 0; k < classCount; ++k )
            if ( counts[k] > 0 )
            {
               ++present;
               rr += sums[k]/Math.sqrt( counts[k] );
            }
         const q = dj*dw + di;
         R[q] = (present > 0) ? rr/Math.sqrt( present ) : NaN;
         if ( present > 0 )
            used.push( R[q] );
      }
   if ( used.length < 10 )
      return null;
   const median = MLRMedian( used );
   const scatter = MLRMADSigma( used );
   return (scatter > 0) ? { median, scatter } : null;
}

// ----------------------------------------------------------------------------
// The halo centre of a star outside the frame (design 7.7 step 4, M7)
// ----------------------------------------------------------------------------

/*
 * The centre of a star's halo from the part of it inside the frame: on the
 * sky-subtracted, star-suppressed maps (channels summed), every block
 * within rMax of the seed whose value is above 30 robust sigmas and 2 % of
 * the largest value, and below half of it (no saturated plateau), is
 * fitted, in log space, by ln S = a + b ln r + q ln^2 r about a free centre
 * (a power law with a curvature term, for a softened profile and the steps
 * of ghost discs; without it the offFrame centre was 21 px off, with it
 * 11 px): Nelder-Mead over the centre, a, b and q by weighted least squares
 * at each centre (variable projection), with Tukey-biweight reweighting
 * (three rounds), so streaks, the lattice and nebula, all small against a
 * bright halo, drop out. The start lies 4 blocks outside the border nearest
 * the seed; blocks within one block of a trial centre are left out.
 *
 * Choice made in M7: an off-frame source shows only one side of its order
 * ladder, and then a shift of x* is nearly absorbed by the pattern centre
 * and K, so the lattice cannot place it (offFrame: 60 px off). Its halo
 * can.
 *
 * Returns { found, x, y, power (the log-log slope at the mean radius), rms,
 *           count } (full-resolution pixels).
 */
function MLRHaloCentre( maps, skyModels, x0, y0, options )
{
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const n = w*h;
   const rMax = MLROption( options, "rMax", 0.3*Math.min( maps.fullWidth, maps.fullHeight ) );
   const S = new Float64Array( n );
   for ( let c = 0; c < maps.channels; ++c )
   {
      const sky = MLRRenderSkyModel( skyModels[c], f );
      const src = (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c];
      const off = (maps.suppressed !== null) ? (skyModels[c].suppressedOffset || 0) : 0;
      for ( let q = 0; q < n; ++q )
         S[q] += src[q] - sky[q] - off;
   }
   const sigma = MLRMADSigma( S );
   let peak = -Infinity;
   const near = [];
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const x = MLRBlockCentre( i, f, maps.fullWidth );
         const y = MLRBlockCentre( j, f, maps.fullHeight );
         if ( Math.hypot( x - x0, y - y0 ) <= rMax )
         {
            near.push( j*w + i );
            peak = Math.max( peak, S[j*w + i] );
         }
      }
   const xs = [];
   const ys = [];
   const ls = [];
   for ( const q of near )
   {
      const v = S[q];
      if ( !(v > Math.max( MLR_LOCATE_BLIND_BRIGHT_K*sigma, MLR_LOCATE_HALO_DECADES*peak )) || !(v < 0.5*peak) )
         continue;
      const i = q % w;
      xs.push( MLRBlockCentre( i, f, maps.fullWidth ) );
      ys.push( MLRBlockCentre( (q - i)/w, f, maps.fullHeight ) );
      ls.push( Math.log( v ) );
   }
   const count = xs.length;
   const none = { found: false, x: NaN, y: NaN, power: NaN, rms: NaN, count };
   if ( count < 20 )
      return none;
   let wts = new Float64Array( count ).fill( 1 );
   // power-law fit at a centre: weighted LS of ln S on (1, ln r, ln^2 r),
   // the quadratic term for a softened or stepped profile (ghost discs)
   function Fit( cx, cy, weights )
   {
      const N = new Float64Array( 9 );
      const B = new Float64Array( 3 );
      let used = 0;
      for ( let k = 0; k < count; ++k )
      {
         const r = Math.hypot( xs[k] - cx, ys[k] - cy );
         if ( !(r > f) )
            continue;
         const t = Math.log( r );
         const u = [ 1, t, t*t ];
         const wk = weights[k];
         for ( let a = 0; a < 3; ++a )
         {
            B[a] += wk*u[a]*ls[k];
            for ( let b = 0; b < 3; ++b )
               N[a*3 + b] += wk*u[a]*u[b];
         }
         used += wk;
      }
      MLRAddRidge( N, 3, 1e-12 );
      const L = MLRCholesky( N, 3 );
      if ( L === null || !(used > 0) )
         return null;
      const c = MLRCholeskySolve( L, 3, B );
      let rss = 0;
      for ( let k = 0; k < count; ++k )
      {
         const r = Math.hypot( xs[k] - cx, ys[k] - cy );
         if ( !(r > f) )
            continue;
         const t = Math.log( r );
         const e = ls[k] - c[0] - c[1]*t - c[2]*t*t;
         rss += weights[k]*e*e;
      }
      // points too near the trial centre are left out; the RSS is scaled
      // to the full weight so that leaving points out does not pay
      return { a: c[0], b: c[1], q: c[2], rss: rss*s0Total( weights )/used };
   }
   function s0Total( weights )
   {
      let t = 0;
      for ( let k = 0; k < count; ++k )
         t += weights[k];
      return t;
   }
   // the start: outside the frame, beyond the border nearest the seed
   const dl = x0 + 0.5;
   const dr = maps.fullWidth - 0.5 - x0;
   const dt = y0 + 0.5;
   const db = maps.fullHeight - 0.5 - y0;
   const dmin = Math.min( dl, dr, dt, db );
   const push = MLR_LOCATE_HALO_START_BLOCKS*f;
   let cx = x0 + ((dmin === dl) ? -push : ((dmin === dr) ? push : 0));
   let cy = y0 + ((dmin === dl || dmin === dr) ? 0 : ((dmin === dt) ? -push : push));
   let best = null;
   for ( let round = 0; round < 3; ++round )
   {
      const start = [ cx, cy ];
      const nm = MLRNelderMeadMinimize( v =>
      {
         const r = Fit( v[0], v[1], wts );
         return (r === null) ? Infinity : r.rss;
      }, Float64Array.from( start ), { step: [ 4*f, 4*f ], maxEvaluations: 300, fTolerance: 1e-12, xTolerance: 1e-3 } );
      cx = nm.x[0];
      cy = nm.x[1];
      best = Fit( cx, cy, wts );
      if ( best === null )
         return none;
      // biweight weights on the log residuals
      const res = new Float64Array( count );
      for ( let k = 0; k < count; ++k )
      {
         const t = Math.log( Math.max( f, Math.hypot( xs[k] - cx, ys[k] - cy ) ) );
         res[k] = ls[k] - best.a - best.b*t - best.q*t*t;
      }
      const scale = Math.max( MLRMADSigma( res ), 1e-3 );
      const nw = new Float64Array( count );
      for ( let k = 0; k < count; ++k )
      {
         const u = res[k]/(MLR_BIWEIGHT_C*scale);
         const q = 1 - u*u;
         nw[k] = (q > 0) ? q*q : 0;
      }
      wts = nw;
   }
   let sw = 0;
   let st = 0;
   for ( let k = 0; k < count; ++k )
   {
      sw += wts[k];
      st += wts[k]*Math.log( Math.max( f, Math.hypot( xs[k] - cx, ys[k] - cy ) ) );
   }
   // the log-log slope at the weighted mean log radius
   const slope = -(best.b + 2*best.q*st/Math.max( sw, 1e-300 ));
   return { found: slope > 0, x: cx, y: cy, power: slope, rms: Math.sqrt( best.rss/Math.max( sw, 1 ) ), count };
}

// ----------------------------------------------------------------------------
// Star association (design 7.7 step 3)
// ----------------------------------------------------------------------------

/*
 * The association radius of design 7.7 step 3 about a pattern centre cp:
 * max( 3 sigma_cp, offsetBound |cp - c0| + tiltBound K + 10 px/lengthScale ).
 * tiltBound: 0.03 rad by default (revision 8.1; 0.015 before).
 */
function MLRAssociationRadius( cp, K, sensorCentre, lengthScale, sigma, tiltBound )
{
   const d = Math.hypot( cp.x - sensorCentre.x, cp.y - sensorCentre.y );
   const t = (tiltBound >= 0) ? tiltBound : MLR_LOCATE_TILT_BOUND;
   return Math.max( 3*((sigma > 0) ? sigma : 0),
                    MLR_LOCATE_OFFSET_BOUND*d + t*K + MLR_LOCATE_BOUND_FLOOR/lengthScale );
}

/*
 * The predicted source of a lattice: the field map (when it predicts for
 * the filter), else the saved patternOffset of the filter, else the
 * lattice's own source (fitted when its source was free; else its star),
 * else the pattern centre. Returns { x, y, from }.
 */
function MLRPredictSource( lattice, context )
{
   const cp = lattice.patternCentre;
   if ( context.fieldMap !== null )
   {
      const s = MLRFieldMapSource( context.fieldMap, cp.x, cp.y, context.filter, lattice.K );
      if ( s !== null )
         return { x: s.x, y: s.y, from: "fieldMap" };
   }
   if ( context.patternOffset !== null )
   {
      const f = (context.patternOffset.K > 0) ? lattice.K/context.patternOffset.K : 1;
      return { x: cp.x - f*context.patternOffset.x, y: cp.y - f*context.patternOffset.y, from: "patternOffset" };
   }
   if ( lattice.star !== undefined && lattice.star !== null )
      return { x: lattice.star.x, y: lattice.star.y, from: lattice.sourceFitted ? "lattice" : "star" };
   return { x: cp.x, y: cp.y, from: "patternCentre" };
}

/*
 * M11h (design 7.29, D143): the centre-ghost edges of a star's ghost
 * measurement (MLRMeasureSourceGhost()) as a candidate keeps them:
 * [ { cx, cy, R0, dx, dy, z } ].
 */
function MLRLocateGhostEdgeList( ghost )
{
   const out = [];
   if ( ghost === null || ghost === undefined )
      return out;
   for ( const e of (ghost.edges || []) )
      if ( e.isGhost )
         out.push( { cx: e.cx, cy: e.cy, R0: e.R0, dx: e.dx, dy: e.dy, z: e.z } );
   return out;
}

/*
 * M11h: the zero-order edge among a star's ghost edges (design 7.7 step 1
 * a, the rule of the star fits' centre): the centre-ghost edge of highest z
 * whose centre lies at least max( 0.05 R0, 15 px ) from the star; null when
 * none. edges: MLRMeasureSourceGhost()'s, or MLRLocateGhostEdgeList()'s.
 */
function MLRLocateZeroOrder( edges, lengthScale )
{
   const ls = (lengthScale > 0) ? lengthScale : 1;
   let zeroOrder = null;
   for ( const e of (edges || []) )
   {
      if ( e.isGhost === false )
         continue;
      const off = Math.hypot( e.dx, e.dy );
      if ( off >= Math.max( MLR_LOCATE_ZERO_ORDER_OFFSET*e.R0, MLR_LOCATE_ZERO_MIN_OFFSET/ls ) &&
           (zeroOrder === null || e.z > zeroOrder.z) )
         zeroOrder = e;
   }
   return zeroOrder;
}

/*
 * The first of candidates (bright stars in rank order, not at the border)
 * within the association radius of the predicted source of a lattice, or
 * null.
 */
function MLRAssociateStar( lattice, candidates, context )
{
   const p = MLRPredictSource( lattice, context );
   const radius = MLRAssociationRadius( lattice.patternCentre, lattice.K, context.sensorCentre, context.lengthScale, 0,
                                        context.tiltBound );
   for ( const c of candidates )
   {
      if ( c.atBorder )
         continue;
      if ( Math.hypot( c.x - p.x, c.y - p.y ) <= radius + 2*context.factor )
         return { candidate: c, predicted: p, radius };
   }
   return null;
}

// ----------------------------------------------------------------------------
// Sources
// ----------------------------------------------------------------------------

/*
 * The fit options shared by every lattice fit of a run.
 */
function MLRLocateFitOptions( context, extra )
{
   const o = {
      focalRatio: context.focalRatio,
      obstruction: context.obstruction,
      obstructionUnknown: context.obstructionUnknown,
      pitchUm: context.pitchUm,
      maxLattices: context.maxLattices,
      fitDistortion: context.fitDistortion,
      tiltBound: context.tiltBound,
      imageFlags: context.imageFlags,
      lengthScale: context.lengthScale,
      progress: null
   };
   if ( context.sImgUm > 0 )
      o.sImgUm = context.sImgUm;
   if ( context.kRange !== null )
      o.kRange = context.kRange;
   if ( context.hRangeMm !== null )
      o.hRangeMm = context.hRangeMm;
   if ( context.s > 0 )
      o.s = context.s;
   if ( context.vanes !== null )
      o.vanes = context.vanes;
   if ( context.fitOptions !== null )
      Object.assign( o, context.fitOptions );
   return Object.assign( o, extra || {} );
}

/*
 * M11i (design 7.29, D149): the fit options a later fit of lattice L takes
 * over from the retry's third step: its sky under each reflection and its
 * rule (the score over the turned null it was judged at); {} for a lattice
 * that did not come from that step.
 */
function MLRLocateCarriedSky( L )
{
   // (D339: and from the search by edges, whose rule is every other fit's)
   if ( L === undefined || L === null || (L.retryStep !== 3 && L.retryStep !== 4) )
      return {};
   const o = { discSky: true };
   if ( L.nullRatioRule > 0 )
      o.nullRatio = L.nullRatioRule;
   return o;
}

/*
 * D371 (design 7.77): the focal ratios tried, one after another, when that of
 * the telescope is not known and the fit at 1/( 2 MLR_FIT_DISC_PER_K ) = 6.7
 * accepts nothing. Each fit leaves the size of the reflections free by 15 %,
 * so together they reach from f/3.2 to f/12.4.
 */
const MLR_LOCATE_SIZES = [ 8.33, 10.6, 5, 3.8 ];

/*
 * D371: a star's fit at one size after another: the first one that is
 * accepted, or, when the size it fitted leans to one side, the better one of
 * it and its neighbour. first: the fit at the usual size; Fit( N ): the fit at
 * focal ratio N; bright: they are made with the scan for bright reflections
 * (D374), for the list only. Returns { fit, focalRatio, accepted, tried }
 * (focalRatio 0: the usual size; fit: the first one when none is accepted),
 * tried: [ { focalRatio, bright, z, accepted, fitted } ].
 */
function MLRLocateTrySizes( first, Fit, bright )
{
   const usual = 1/(2*MLR_FIT_DISC_PER_K);
   const tried = [];
   const At = ( fit, N ) =>
   {
      const L = (fit.lattices.length > 0) ? fit.lattices[0] : null;
      const e = { fit, focalRatio: N, z: (L !== null) ? L.z : NaN, accepted: L !== null && L.accepted === true, score: (L !== null) ? L.score : 0,
                  fitted: (L !== null) ? L.K/(2*L.discRadius) : NaN };
      tried.push( e );
      return e;
   };
   const known = {};
   const Get = N => known[N] || (known[N] = At( Fit( N ), N ));
   known[usual] = At( first, usual );
   let best = known[usual].accepted ? known[usual] : null;
   for ( let k = 0; k < MLR_LOCATE_SIZES.length && best === null; ++k )
      if ( Get( MLR_LOCATE_SIZES[k] ).accepted )
         best = known[MLR_LOCATE_SIZES[k]];
   // the size leans on the bound of its try: the next one
   const all = MLR_LOCATE_SIZES.concat( [ usual ] ).sort( ( a, b ) => a - b );
   for ( let step = 0; step < all.length && best !== null; ++step )
   {
      const lean = best.fitted/best.focalRatio - 1;
      if ( !(Math.abs( lean ) >= MLR_LOCATE_SIZES_LEAN) )
         break;
      const next = all[all.indexOf( best.focalRatio ) + ((lean > 0) ? 1 : -1)];
      if ( next === undefined || known[next] !== undefined )
         break;
      const e = Get( next );
      if ( !(e.accepted && e.score > best.score) )
         break;
      best = e;
   }
   return { fit: (best !== null) ? best.fit : first, focalRatio: (best !== null && best.focalRatio !== usual) ? best.focalRatio : 0,
            accepted: best !== null,
            tried: tried.map( e => ( { focalRatio: e.focalRatio, bright, z: e.z, accepted: e.accepted, fitted: e.fitted } ) ) };
}

/*
 * D339 (design 7.59): the search by edges about one star, on the colours that
 * the filter lets through: the best of the channels, with its channel, or
 * null. maps: those of the star's fits.
 */
function MLRLocateEdgeSearch( maps, context, m )
{
   let kRange = context.kRange;
   if ( kRange === null )
   {
      if ( !(context.sImgUm > 0) )
         return null;
      const h = (context.hRangeMm !== null) ? context.hRangeMm : [ MLR_FIT_H_MIN_MM, MLR_FIT_H_MAX_MM ];
      kRange = [ MLRPlateConstant( Math.max( h[0], MLR_LOCATE_EDGES_H_MIN ), context.sImgUm ), MLRPlateConstant( h[1], context.sImgUm ) ];
   }
   // D371: a telescope whose focal ratio is not known: every size (the search
   // reaches from 0.97 to 1.18 times each)
   const ratios = (context.focalRatio > 0) ? [ context.focalRatio ] :
                  [ 1/(2*MLR_FIT_DISC_PER_K), 1/(2*MLR_DISC_PER_K_ALT) ].concat( (context.sizeTries !== false) ? [ 10, 5.5, 4.5, 3.7 ] : [] );
   const epsilon = (context.obstructionUnknown && !(context.obstruction > 0)) ? [ MLR_EDGESEARCH_EPSILON, 0 ] : context.obstruction;
   const filter = MLRLookupFilter( context.filter, null );
   let best = null;
   for ( let channel = 0; channel < maps.channels; ++channel )
      for ( const focalRatio of ratios )
      {
         const r = MLREdgeSearch( maps, {
            star: { x: m.x, y: m.y }, channel, focalRatio, epsilon, kRange, lengthScale: context.lengthScale,
            exclusion: (context.exclusion !== undefined) ? context.exclusion : null, s: context.s,
            sRange: MLREdgeSearchSines( (maps.channels === 3) ? "RGB".charAt( channel ) : filter.id, context.pitchUm ) } );
         if ( r !== null && (best === null || r.ratio > best.ratio) )
            best = Object.assign( r, { channel, focalRatio } );
      }
   return best;
}

/*
 * M11i (design 7.29, D149, "Between 3 and 8"): true when lattice L passes
 * the acceptance rule of every other fit (z, the summed amplitude, and a
 * score of MLR_FIT_NULL_RATIO times the turned null); a fit of the retry's
 * third step that does so and is not accepted at its own, stricter ratio
 * is the detection's candidate.
 */
function MLRLocateBandLattice( L )
{
   const a = (L.acceptance !== undefined && L.acceptance !== null) ? L.acceptance : null;
   return a !== null && a.z === true && a.sum === true && L.score > 0 &&
          L.score >= MLR_FIT_NULL_RATIO*Math.max( L.nullScore, 0 );
}

/*
 * M11i: the lattices of a refit of L0 carry L0's step and rule (nothing for
 * a lattice that did not come from the retry's third step).
 */
function MLRLocateMarkStep( fit, L0 )
{
   if ( L0 === undefined || L0 === null || (L0.retryStep !== 3 && L0.retryStep !== 4) )
      return;
   for ( const L of fit.lattices )
   {
      L.retryStep = L0.retryStep;
      L.nullRatioRule = L0.nullRatioRule;
      if ( L0.retryStep === 4 )
      {
         L.acceptedBy = L0.acceptedBy;
         L.edgeSearch = L0.edgeSearch;
      }
   }
}

/*
 * The estimated cost T2 of the finer second pass, in seconds in PixInsight
 * on the reference machine (design 7.6, D20; M9b; M11s: design 7.36, D247,
 * D248). It reads no clock (the core has none, design 6.2), so the same
 * image takes the same path on every machine.
 *
 * With first = { work, refined, costModel } (the first pass's fit as it
 * counted its own work, MLRFitWorkSeconds() w; whether its lattice was
 * refined; the model, "work" unless "frame"), the "work" model (M11s):
 *
 *    T2    = tMaps + tFit
 *    tMaps = 7.6e-8 W H channels                 one strip pass
 *    tFit  = 1.0 G w                             a refined first pass: every
 *                                                pass D20's rule decides on
 *          = ( kFirst + 2.0 G ) w                a first pass that stopped at
 *                                                its scan (only [Search
 *                                                harder] forces its pass)
 *    G = ( bF/b2 )^2, b2 = max( 2, bF/2 ); kFirst 0.6 on one channel, 3 on RGB
 *
 * The finer fit repeats a refined first pass on G times the cells; a forced
 * pass refines its first pass first, and its figure is the mean of R43's
 * forced passes (one that stops at its scan takes 40 to 80 % of it, one
 * that refines 1 to 5 times it). R43 (PixInsight, 17 passes with a refined
 * first pass): within 25 % of the time in 9, median factor 1.2; it cannot
 * know that a finer fit will stop at its scan or be accepted.
 *
 * Without first.work, or with costModel "frame" (the level "m11r" and
 * older), M9b's formula in the frame size:
 *
 *    tMaps = 4.0e-8 W H channels
 *    tFit  = 2.0e-5 ( W H / b2^2 ) mode
 *
 * mode is 1 for one fitted image with s fixed (mono narrowband), 3 for one
 * fitted image with s scanned (mono broadband) and 9 for decorrelated RGB
 * (MLRSecondPassMode()).
 * Returns { seconds, tMaps, tFit, b2, mode, model ("work" or "frame"), and
 * with "work" G, w, refined }.
 */
function MLRSecondPassCost( width, height, channels, factor, mode, first )
{
   const b2 = Math.max( 2, factor/2 );
   if ( first !== undefined && first !== null && first.work !== undefined && first.work !== null && first.costModel !== "frame" )
   {
      const G = (factor/b2)*(factor/b2);
      const w = MLRFitWorkSeconds( first.work );
      const refined = first.refined === true;
      const kFirst = (channels > 1) ? MLR_SECOND_PASS_K_FIRST_RGB : MLR_SECOND_PASS_K_FIRST;
      const tMaps = MLR_SECOND_PASS_T_MAPS_WORK*width*height*channels;
      const tFit = refined ? MLR_SECOND_PASS_G*G*w : (kFirst + MLR_SECOND_PASS_G_FORCED*G)*w;
      return { seconds: tMaps + tFit, tMaps, tFit, b2, mode, model: "work", G, w, refined };
   }
   const tMaps = MLR_SECOND_PASS_T_MAPS*width*height*channels;
   const tFit = MLR_SECOND_PASS_T_FIT*(width*height/(b2*b2))*mode;
   return { seconds: tMaps + tFit, tMaps, tFit, b2, mode, model: "frame" };
}

/*
 * M11i (design 7.29, D149; M11s: design 7.36, D249): the estimated time of
 * one star's third retry step, in seconds in PixInsight on the reference
 * machine. With scanWork (the counted work of the scan of the star's first
 * fit of the search) and the "work" model (costModel, "work" unless
 * "frame"):
 *
 *    T3 = 9 MLRFitWorkSeconds( scanWork ) fits
 *
 * the median of R43's 22 step fits (a fit with a sky under each reflection
 * takes about 3.6 times its own counted work, the sky solve not being
 * counted, and its own work is not known before it runs): within a factor
 * 2 of the time in 12 of them, median factor 1.9; 7 to 16 times low where
 * the step's fit refines what it finds (the nebulaSmooth scenes). Without
 * scanWork, or with "frame" (the level "m11r" and older), M11i's figure:
 *
 *    T3 = perBlock ( W H / bF^2 ) fits
 *
 * perBlock (discSkyTimePerBlock, 2.5e-4 s) is one fit with discSky per
 * block of the fit grid, measured with the scan and the refinement: 24.5 s
 * on nebulaSmooth (99.7k blocks, mono, s fixed) and 19.9 s on the null
 * scene at scale 16 (59.4k blocks, RGB, s scanned); R43: 2.2 to 11.6 times
 * high on the M42-field masters. fits is two when the second disc size is
 * tried. Like MLRSecondPassCost() it reads no clock, so the same image
 * takes the same path on every machine.
 * Returns { seconds, blocks, fits, model ("work" or "frame") }.
 */
function MLRDiscSkyStepCost( width, height, factor, fits, perBlock, scanWork, costModel )
{
   const blocks = width*height/(factor*factor);
   if ( scanWork !== undefined && scanWork !== null && costModel !== "frame" )
      return { seconds: MLR_DISC_SKY_K_STEP*MLRFitWorkSeconds( scanWork )*fits, blocks, fits, model: "work" };
   return { seconds: perBlock*blocks*fits, blocks, fits, model: "frame" };
}

/*
 * The mode of MLRSecondPassCost(): 9 for more than one channel (the
 * decorrelated geometry image, s scanned), else 1 when the grating sine is
 * fixed (narrowband) and 3 when it is scanned (broadband).
 */
function MLRSecondPassMode( channels, sFixed )
{
   if ( channels > 1 )
      return 9;
   return (sFixed > 0) ? 1 : 3;
}

/*
 * M10d (design 7.6 step 3a): support-vane shadows found in the discs of an
 * accepted lattice become the seeds of every later fit of the run (further
 * sources, refits, the interior's spike strips), as a profile's would.
 */
function MLRLocateLearnVanes( context, fit )
{
   if ( context.vanes !== null || fit === null || fit === undefined )
      return;
   for ( const L of fit.lattices )
      if ( (L.accepted || (L.forced === true && L.confirmed === true)) && L.vanes !== null && L.vanes !== undefined &&
           L.vanes.source === "found" && L.vanes.mode !== "mask" )
      {
         context.vanes = MLRCopyVanes( L.vanes );
         return;
      }
}

/*
 * The second pass of design 7.6 (revision 7, D13; M9; the cheap trigger of
 * D20 in M9b) for a first-pass fit in the band [acceptZ - 1.5, acceptZ):
 * about a detected bright star, or in a starless image the strongest blind
 * candidate (the caller decides which fits are candidates). It runs on
 * either trigger: (a) the near miss, score >= 2 x the rotated null and
 * summed amplitude >= 4 sigma, at any cost; (b) cheap (D20), the estimated
 * cost T2 of MLRSecondPassCost() at most secondPassCheapSeconds (60), with
 * no condition on the null ratio or the sum (options.secondPassCheap false
 * turns it off: M9 bit for bit); (c) requested (R17, D43, [Search harder]):
 * options.secondPass "force" runs it on any first pass below acceptZ. The
 * maps are rebuilt at max( 2, bF/2 )
 * (the accepted sources' lattices subtracted, and the other bright stars'
 * halos as in the first pass), and the fit is repeated with the first-pass
 * geometry as a seed. The result is kept only if it passes every guard:
 * (1) the unchanged thresholds; (2) the same lattice (K within 1 %, pattern
 * centre within one first-pass block or 3 sigma, disc radius within 5 %,
 * epsilon within 0.05); (3) z does not fall; (4) split halves
 * (MLRSplitHalves()); (5) one retry.
 *
 * Guard 2 compares like with like (M9b, secondPassRefineFirst, default
 * true): a first pass below the scan's z is reported at its scan geometry
 * and never refined (M6), so it is refined here from that geometry on the
 * first-pass maps (firstMaps, the data the first pass was fitted on) before
 * the comparison, and the refined geometry seeds the second pass. M9
 * compared the refined second pass with the unrefined scan state, which a
 * real lattice fails: the scan quantises K to 1 % steps and keeps the seed
 * centre and pupil (synthetic: K 3 to 6 % low, the centre 4 to 10 blocks
 * off). Off: M9 bit for bit.
 *
 * Returns { fit (the second-pass MLRFitLattice() result, its first lattice
 *           marked acceptedBy "secondPass" with secondPassTrigger "nearMiss"
 *           or "cheap", secondPassCost T2 and zFirstPass, or null), report
 *           ({ tried, firstZ, factor, z, guards, accepted, reason, nearMiss,
 *           cheap, T2, trigger, costModel (M11s: the model T2 was made
 *           with, "work" or "frame"), forceable (M11s: [Search harder]
 *           runs this pass: the first z under acceptZ and a factor that
 *           can be halved) }) }. M11s: T2 is MLRSecondPassCost() of the
 *           first pass's counted work (fit.work) and whether its lattice
 *           was refined, under options.costModel ("work"; "frame" or a fit
 *           without work: M9b's formula).
 */
function MLRLocateSecondPass( channels, width, height, maps, fit, fitOptions, sources, haloStars, brightIndex, context, options,
                              firstMaps )
{
   MLRHeartbeat( "second" );
   const L1 = fit.lattices[0];
   const acceptZ = MLROption( fitOptions, "acceptZ", MLR_FIT_ACCEPT_Z );
   const band = MLROption( options, "secondPassBand", MLR_SECOND_PASS_BAND );
   const report = { tried: false, firstZ: L1.z, factor: 0, z: NaN, guards: {}, accepted: false, reason: "" };
   const inBand = L1.z >= acceptZ - band && L1.z < acceptZ;
   const nullOk = L1.score > 0 && L1.score >= MLROption( options, "secondPassNull", MLR_SECOND_PASS_NULL )*Math.max( L1.nullScore, 0 );
   const sumOk = L1.sumZ >= MLROption( options, "secondPassSigma", MLR_SECOND_PASS_SIGMA );
   // the cheap trigger (D20): the estimated cost of the finer pass (M11s,
   // D247, D248: from the work the first pass counted, and whether it was
   // refined)
   const refined = L1.refinement !== undefined && L1.refinement !== null && L1.refinement.evaluations > 0;
   const sFixed = (context !== null && context !== undefined && context.s > 0) ? context.s : 0;
   const cost = MLRSecondPassCost( width, height, maps.channels, maps.factor, MLRSecondPassMode( maps.channels, sFixed ),
                                   (fit.work !== undefined && fit.work !== null) ?
                                      { work: fit.work, refined, costModel: MLROption( options, "costModel", "work" ) } : null );
   const cheap = MLROption( options, "secondPassCheap", true ) &&
                 cost.seconds <= MLROption( options, "secondPassCheapSeconds", MLR_SECOND_PASS_CHEAP_SECONDS );
   const factor = Math.max( 2, Math.floor( MLROption( options, "secondPassFactor", maps.factor/2 ) ) );
   report.nearMiss = inBand && nullOk && sumOk;
   report.cheap = cheap;
   report.T2 = cost.seconds;
   report.costModel = cost.model;
   report.requested = MLROption( options, "secondPass", "auto" ) === "force" && L1.z < acceptZ;
   // M11s (D250): whether [Search harder] (secondPass "force") runs this pass
   report.forceable = L1.z < acceptZ && factor < maps.factor;
   if ( !(report.requested || (inBand && ((nullOk && sumOk) || cheap))) )
   {
      report.reason = (inBand ? "not a near miss and not cheap" : "not in the band") + " (z " + L1.z.toFixed( 2 ) +
                      ", score/null " + (L1.score/Math.max( L1.nullScore, 1e-300 )).toFixed( 2 ) + ", sum " +
                      L1.sumZ.toFixed( 1 ) + " sigma, T2 " + cost.seconds.toFixed( 0 ) + " s)";
      return { fit: null, report };
   }
   report.trigger = !inBand ? "requested" : ((nullOk && sumOk) ? "nearMiss" : (cheap ? "cheap" : "requested"));
   if ( factor >= maps.factor )
   {
      report.reason = "the fit factor cannot be halved";
      return { fit: null, report };
   }
   report.tried = true;
   report.factor = factor;
   // guard 2's reference: the first pass refined at its own factor (M9b)
   let reference = L1;
   if ( MLROption( options, "secondPassRefineFirst", true ) && !refined )
   {
      const r1 = MLRFitLattice( (firstMaps !== undefined && firstMaps !== null) ? firstMaps : maps,
                                Object.assign( {}, fitOptions, { initial: L1, maxLattices: 1, seeds: [], aliasTest: false } ) );
      if ( r1.lattices.length > 0 )
      {
         reference = r1.lattices[0];
         report.firstRefined = { K: reference.K, centre: { x: reference.patternCentre.x, y: reference.patternCentre.y },
                                 discRadius: reference.discRadius, epsilon: reference.epsilon || 0 };
      }
   }
   const maps2 = MLRBuildMaps( channels, width, height, factor );
   const work2 = MLRLocateCopyMaps( maps2 );
   for ( const s of sources )
      MLRLocateAddLattices( work2, s.lattices, -1 );
   let fitMaps = work2;
   if ( haloStars.length >= 2 )
   {
      const halos2 = MLRLocateHaloModels( maps2, haloStars, MLRLocateSkyModels( maps2 ) );
      fitMaps = MLRLocateWithoutHalos( work2, halos2, brightIndex ) || work2;
   }
   const seeds = (fitOptions.seeds || []).concat( [ { K: reference.K, s: reference.s,
                                                      centre: { x: reference.patternCentre.x, y: reference.patternCentre.y },
                                                      discRadius: reference.discRadius, source: "firstPass" } ] );
   const fit2 = MLRFitLattice( fitMaps, Object.assign( {}, fitOptions, { seeds, maxLattices: 1 } ) );
   const L2 = fit2.lattices[0];
   if ( L2 === undefined )
   {
      report.reason = "no lattice";
      return { fit: null, report };
   }
   report.z = L2.z;
   const g = report.guards;
   g.thresholds = L2.accepted === true;
   g.sameK = Math.abs( L2.K/reference.K - 1 ) <= MLR_SECOND_PASS_K;
   // a lattice with copies is compared by its copies' weighted mean centre,
   // where a single lattice fitted to the same light lies (R22: the first
   // copy's centre failed this guard, and a master with accepted copies
   // lost its only lattice); without copies the pattern centre, as before
   const MeanCentre = Lx =>
   {
      const cs = MLRLatticeCopyCentres( Lx.patternCentre.x, Lx.patternCentre.y, Lx.copies );
      if ( cs === null )
         return Lx.patternCentre;
      let x = 0;
      let y = 0;
      let w = 0;
      for ( const c of cs )
      {
         x += c.weight*c.cx;
         y += c.weight*c.cy;
         w += c.weight;
      }
      return (w > 0) ? { x: x/w, y: y/w } : Lx.patternCentre;
   };
   const c2 = MeanCentre( L2 );
   const c1 = MeanCentre( reference );
   g.sameCentre = Math.hypot( c2.x - c1.x, c2.y - c1.y ) <= Math.max( maps.factor, 3*maps.factor/4 );
   g.sameDisc = Math.abs( L2.discRadius/reference.discRadius - 1 ) <= MLR_SECOND_PASS_DISC;
   g.sameEpsilon = Math.abs( (L2.epsilon || 0) - (reference.epsilon || 0) ) <= MLR_SECOND_PASS_EPSILON;
   g.zRises = L2.z >= L1.z;
   g.splitHalves = false;
   const pass = g.thresholds && g.sameK && g.sameCentre && g.sameDisc && g.sameEpsilon && g.zRises;
   if ( pass )
   {
      const halves = MLRSplitHalves( fitMaps, L2, Object.assign( {}, fitOptions, { referenceChannel: fit2.referenceChannel } ),
                                     MLROption( options, "splitHalfSigma", MLR_SPLIT_HALF_SIGMA ),
                                     MLROption( options, "splitHalfRatio", MLR_SPLIT_HALF_RATIO ) );
      report.halves = halves;
      g.splitHalves = halves.passed;
   }
   if ( !(pass && g.splitHalves) )
   {
      report.reason = "a guard failed";
      return { fit: null, report };
   }
   L2.acceptedBy = "secondPass";
   L2.zFirstPass = L1.z;
   L2.secondPassFactor = factor;
   L2.secondPassTrigger = report.trigger;
   L2.secondPassCost = cost.seconds;
   report.accepted = true;
   return { fit: fit2, report };
}

/*
 * Guard 4 of the second pass (design 7.6): with the geometry of lattice L
 * held, its class amplitudes are solved separately on the two halves of the
 * frame on either side of a line through its pattern centre (of the
 * horizontal, vertical and two diagonal lines, the one that splits the
 * in-frame disc area most evenly). Each half's summed amplitude must reach
 * sigmaMin sigma, and the two sums must agree within a factor ratioMax.
 * Returns { passed, angleDeg, areas, halves: [ { sum, sumZ } ] }. M11t
 * (D257): the half fits run without the colour rules of design 7.37.
 */
function MLRSplitHalves( maps, L, fitOptions, sigmaMin, ratioMax )
{
   MLRHeartbeat( "halves" );
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const n = w*h;
   const classes = MLROrderClasses( L.maxOrder );
   const ones = new Float64Array( classes.length ).fill( 1 );
   const footprint = MLRLatticeModelMap( L, ones, maps );
   const cx = L.patternCentre.x;
   const cy = L.patternCentre.y;
   let best = null;
   for ( const deg of [ 0, 90, 45, 135 ] )
   {
      const t = deg*Math.PI/180;
      const nx = -Math.sin( t );
      const ny = Math.cos( t );
      let a = 0;
      let b = 0;
      for ( let j = 0, q = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i, ++q )
            if ( footprint[q] > 0 )
            {
               const d = (MLRBlockCentre( i, f, maps.fullWidth ) - cx)*nx + (MLRBlockCentre( j, f, maps.fullHeight ) - cy)*ny;
               if ( d >= 0 )
                  a += footprint[q];
               else
                  b += footprint[q];
            }
      const balance = Math.min( a, b )/Math.max( a, b, 1e-300 );
      if ( best === null || balance > best.balance )
         best = { deg, nx, ny, a, b, balance };
   }
   const halves = [];
   for ( const side of [ 1, -1 ] )
   {
      const exclude = new Uint8Array( n );
      for ( let j = 0, q = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i, ++q )
         {
            const d = (MLRBlockCentre( i, f, maps.fullWidth ) - cx)*best.nx + (MLRBlockCentre( j, f, maps.fullHeight ) - cy)*best.ny;
            if ( side*d < 0 )
               exclude[q] = 1;
         }
      // (M11t, design 7.37, D257: the halves read only the sums; the colour
      // rules off, and D360's evidence)
      const r = MLRFitLattice( maps, Object.assign( {}, fitOptions, {
         initial: L, maxEvaluations: 0, maxLattices: 1, exclude, seeds: [], aliasTest: false,
         nullOwnWeights: false, needChannel: false, reflectionEvidence: false } ) );
      const H = r.lattices[0];
      let sum = 0;
      for ( let k = 0; k < H.amplitudes.length; ++k )
         sum += H.amplitudes[k];
      halves.push( { sum, sumZ: H.sumZ } );
   }
   const s0 = halves[0].sum;
   const s1 = halves[1].sum;
   const ratio = Math.max( s0, s1 )/Math.max( Math.min( s0, s1 ), 1e-300 );
   const passed = halves[0].sumZ >= sigmaMin && halves[1].sumZ >= sigmaMin && s0 > 0 && s1 > 0 && ratio <= ratioMax;
   return { passed, angleDeg: best.deg, areas: [ best.a, best.b ], halves, ratio };
}

/*
 * An MLRSource (design 6.3) for accepted lattices.
 */
function MLRLocateNewSource( id, method, x, y, sigma, lattices, context, extra )
{
   const L = lattices[0];
   const W = context.width;
   const H = context.height;
   const inFrame = x >= -0.5 && y >= -0.5 && x <= W - 0.5 && y <= H - 0.5;
   const origin = context.sensorOrigin;
   return Object.assign( {
      id, x, y, sigma, method, inFrame,
      sensor: (origin !== null) ? { x: x + origin.x, y: y + origin.y } : null,
      saturated: false, rCore: 0,
      patternCentre: { x: L.patternCentre.x, y: L.patternCentre.y, sigma: context.factor/4 },
      offset: { x: L.patternCentre.x - x, y: L.patternCentre.y - y },
      ambiguousCentre: (L.alias !== null && L.alias !== undefined) ? L.alias.ambiguous : false,
      lattices,
      ghost: null,
      note: ""
   }, extra || {} );
}

/*
 * The options of the ghost-edge measurement about a star (design 7.5), as
 * the star fits of MLRLocateSources() give them; M11a (D73): also the fit
 * about a star the user adds.
 */
function MLRLocateGhostOptions( context, detection, options )
{
   const ghostOptions = {
      focalRatio: context.focalRatio, obstruction: context.obstruction, sImgUm: context.sImgUm,
      lengthScale: context.lengthScale,
      levels: detection.levels, skyModels: detection.skyModels,
      ghostFactor: MLROption( options, "ghostFactor", null ) || undefined,
      offsetTiers: MLROption( options, "ghostOffsetTiers", [ MLR_GHOST_MAX_OFFSET_FRACTION, MLR_LOCATE_GHOST_OFFSET ] )
   };
   if ( ghostOptions.ghostFactor === undefined )
      delete ghostOptions.ghostFactor;
   return ghostOptions;
}

/*
 * Source localisation over a whole image (design 7.7; see the file header).
 *
 * channels: full-resolution channels (array-likes); width, height.
 * options:
 *    maps             MLRMaps at the fit factor (built here when absent)
 *    factor           fit factor bF when the maps are built (2)
 *    focalRatio, obstruction, vanes ({ anglesDeg }), pitchUm, sImgUm,
 *    hRangeMm, kRange, s (narrowband grating sine)     the train
 *    sensorCentre     { x, y } image coordinates (default the image centre)
 *    sensorFrame      { x0, y0, x1, y1 } the sensor's pixel array in image
 *                     coordinates (default: the image grown by
 *                     offFrameMargin)
 *    sensorOrigin     { x, y }: sensor coordinates of image pixel (0, 0)
 *    filter, patternOffset ({ x, y, K } saved for the filter), fieldMap
 *    patternOffsetAny M11h: { x, y, K } saved for another filter of the
 *                     train (a marked fit's reference point only)
 *    latticeSeeds     [ { K, s, source } ] from profiles and saved results
 *    lengthScale (1), maxSources (4), maxLattices (2), blindZ (4),
 *    aliasMargin (0.1), offFrameMargin (0.1), detectK (50),
 *    maxCandidates (12), blindFits (2), fitOptions (extra MLRFitLattice()
 *    options), progress ( stage, done, total )
 *    exclusion        M11g (design 7.28, D133): areas left out of every
 *                     lattice fit and of the blind search (MLRExclusion.js)
 *    nebulaRetry (true), discSizeRetry (false)   M11g (D135, D141): the
 *                     retry when nothing is accepted (MLRNebulaCells() and
 *                     its options, nebulaMinShare, nebulaMaxShare,
 *                     nebulaRetryStars; clock: a function giving
 *                     milliseconds, for the retry's report only); the
 *                     second disc size is off by default, the null
 *                     check's fallback (design 7.28)
 *    nebulaRetryAuto (false)  M11g, the null check's fallback (design
 *                     7.28): the automatic area is only suggested (the
 *                     retry's area, suggested true); true fits with it in
 *                     the retry, as designed first
 *    discSkyRetry ("harder")  M11i (design 7.29, D149, D150): the retry's
 *                     third step, after its first two accepted nothing for
 *                     every star: each retry star fitted again with a sky
 *                     under each reflection (discSky). "harder" (D150's
 *                     fallback: the null check accepted one of 392 empty
 *                     scenes, at 10.58): it runs only with secondPass
 *                     "force" ([Search harder]), and a fit of it that
 *                     passes the rule of 3 or of 8 is never accepted: it
 *                     is the detection's candidate (discSkyBand and
 *                     discSkyAsk; accepted false); without "force",
 *                     retry.skipped holds its estimate. true (67e5638):
 *                     accepted at a score of discSkyNullRatio (8) times
 *                     the turned null; it runs by itself when its estimate
 *                     (MLRDiscSkyStepCost(); M11s: the largest star's) is at
 *                     most discSkyMaxSeconds (60) per star, else only with
 *                     secondPass "force"; a lattice of the step that
 *                     passes the rule of 3 and not that of 8 is marked
 *                     discSkyBand, the detection's candidate. false: not
 *                     run (M11k and older)
 *    edgeSearch (true)  D339 (design 7.59): after the fit about each of the
 *                     two brightest stars, while no source is found, the
 *                     search by edges (MLREdgeSearch.js) and the fit from
 *                     what it finds (acceptedBy "edges", retryStep 4)
 *    jointFollows (true)  D345 (design 7.60): in a mono image the joint pass
 *                     lets the channel follow its pattern, as the star's own
 *                     fit does (R17, D42)
 *    sameSurfaces (true)  D346 (design 7.60): a pattern about a star that is
 *                     fainter than a source found already must be one that
 *                     the brighter star shows too: the same glass makes both
 *    flatTopStar (true)  M11g (D138): the largest-flux star, measured from
 *                     its flat top, fitted first when it is not bright
 *    ghostCrop (true)  M9 (design 7.5): the ghost edges about each star
 *                     measured on crop maps at the ghost factor, two tiers;
 *                     false is M8's search on the fit maps at 0.30 (the
 *                     "m8" regression level only)
 *    needSource (true)  M11k (design 7.7, "A pattern needs a source"; D170
 *                     to D174): a star fit's lattice whose star fails the
 *                     flux check, with no other qualifying star, no bright
 *                     border candidate and no patch of star removal within
 *                     reach, is refused (a candidate, not subtracted);
 *                     false keeps it as a source without a star (M11j)
 *    costModel ("work")  M11s (design 7.36, D253): the finer pass's T2 and
 *                     the third step's estimate from the work the first
 *                     fits counted (MLRSecondPassCost(),
 *                     MLRDiscSkyStepCost()); "frame" is M9b's and M11i's
 *                     formulas in the frame size (the level "m11r" and
 *                     older)
 * Returns { sources: [ MLRSource ], lattices: [ every fitted MLRLattice ],
 *           detection, blind: [ search results ], candidates: [ { kind,
 *           x, y, accepted, z } ], skyModels, maps, work, exclusion (the
 *           areas the lattices were found with; absent when none), retry
 *           (M11g: present when the retry ran: { cells (the automatic
 *           area's part of the frame when within its bounds, else null),
 *           share, area (those cells), suggested (true when they are only
 *           suggested), stars ([ { x, y } ] the retry's stars), accepted,
 *           steps: [ { star, step, cells, discPerK, z, accepted, seconds }
 *           ] (M11i: an entry of step 3 also has discSky true and ratio,
 *           the score over the turned null), discSky (M11i: present when
 *           the third step was considered: { ran, estimate (s per star;
 *           M11s: the largest star's), max, nullRatio, accepted, band (null, or { star, K, z, ratio,
 *           discRadius, centre } of the strongest fit of the step between
 *           the rules of 3 and 8, or with ask of every fit that passes the
 *           rule of 3), ask (true under discSkyRetry "harder": what the
 *           step finds is only a candidate) }), skipped (M11i: present when
 *           the third step was not run, for its cost or, with ask, for want
 *           of [Search harder]: { seconds (the estimate for every star;
 *           M11s: their sum), max, ask }) }), costModel (M11s: the
 *           option's value), noSource (M11k: [ { star, ratio, reflected, starFlux, K,
 *           discRadius, centre, z, nullRatio, radius, others: [ { x, y,
 *           ratio } ], limit (twice reflectionFluxLimit), confirmedBy } ],
 *           the patterns refused for want of a source; confirmedBy null,
 *           or { source, lattice, K, z } of the lattice a later stage
 *           accepted with K within 10 %),
 *           noSourceHidden (M11k: [ { star, ratio, K, border: [ { x, y } ],
 *           patch: [ { x, y } ] } ], the rule's tests that a border
 *           candidate or a patch kept on today's path), noSourceTested (M11k:
 *           the number of times the rule's test was evaluated), edgeSearch
 *           (D339: present when the search by edges ran: [ { star, found,
 *           possible (MLREdgeSearch()'s, with its other fields), fitted,
 *           stays (the fit from there stayed with it), nullRatio, accepted }
 *           ], one for each star) }.
 */
function MLRLocateSources( channels, width, height, options )
{
   const lengthScale = MLROption( options, "lengthScale", 1 );
   let maps = MLROption( options, "maps", null );
   if ( maps === null )
      maps = MLRBuildMaps( channels, width, height, MLROption( options, "factor", 2 ) );
   const progress = MLROption( options, "progress", null );
   const context = {
      width, height, lengthScale, factor: maps.factor,
      focalRatio: MLROption( options, "focalRatio", 0 ),
      obstruction: MLROption( options, "obstruction", 0 ),
      // R17 (owner, 2026-11-30): no train and no user value: the fit decides
      // between an annulus and a filled disc (MLRFitLattice())
      obstructionUnknown: MLROption( options, "obstructionUnknown", false ) === true,
      vanes: MLROption( options, "vanes", null ),
      pitchUm: MLROption( options, "pitchUm", 0 ),
      sImgUm: MLROption( options, "sImgUm", 0 ),
      kRange: MLROption( options, "kRange", null ),
      hRangeMm: MLROption( options, "hRangeMm", null ),
      s: MLROption( options, "s", 0 ),
      maxLattices: MLROption( options, "maxLattices", MLR_FIT_MAX_LATTICES ),
      sensorCentre: MLROption( options, "sensorCentre", { x: (width - 1)/2, y: (height - 1)/2 } ),
      sensorOrigin: MLROption( options, "sensorOrigin", null ),
      filter: MLROption( options, "filter", "" ),
      patternOffset: MLROption( options, "patternOffset", null ),
      // M11h (design 7.29, D143): another filter's saved offset, for a
      // marked fit's reference point only
      patternOffsetAny: MLROption( options, "patternOffsetAny", null ),
      fieldMap: MLROption( options, "fieldMap", null ),
      fitOptions: MLROption( options, "fitOptions", null ),
      fitDistortion: MLROption( options, "fitDistortion", true ),
      // M9b (design 7.7): tiltBound 0.03 rad (0.015 before); sourceMode
      // "m9b" (a residue patch is not a star, spikes only refine, the
      // plateau rule) or "m9" (M9 bit for bit); the image flags of stage 0
      tiltBound: MLROption( options, "tiltBound", MLR_LOCATE_TILT_BOUND ),
      sourceMode: MLROption( options, "sourceMode", "m9b" ),
      imageFlags: MLROption( options, "imageFlags", null )
   };
   const m9b = context.sourceMode !== "m9";
   const starless = m9b && context.imageFlags !== null && context.imageFlags.starless === true;
   // M11g (design 7.28, D133): the left-out areas go to every lattice fit
   // through context.fitOptions; the three switches of revision 8.15
   const exclusion0 = MLRExclusionNormalize( MLROption( options, "exclusion", null ), width, height );
   if ( exclusion0 !== null )
   {
      context.exclusion = exclusion0;
      context.fitOptions = Object.assign( {}, context.fitOptions || {}, { exclusion: exclusion0 } );
   }
   const nebulaRetryOn = MLROption( options, "nebulaRetry", true ) !== false;
   const nebulaRetryAuto = MLROption( options, "nebulaRetryAuto", false ) === true;
   // D371 (design 7.77): other sizes when the focal ratio is not known
   const sizeTriesOn = MLROption( options, "sizeTries", true ) !== false && !(context.focalRatio > 0) &&
                       !((context.fitOptions || {}).focalRatio > 0);
   if ( !sizeTriesOn )
      context.sizeTries = false;
   const sizeSearches = [];
   // D374 (design 7.80): a scan for bright reflections where a single
   // channel's fit is refused
   const brightScanOn = MLROption( options, "brightScan", true ) !== false && channels.length === 1;
   const discSizeRetryOn = MLROption( options, "discSizeRetry", false ) === true;
   // M11i (design 7.29, D149, D150): the retry's third step; false is M11k,
   // true 67e5638 (by itself, accepted at 8), "harder" the null check's
   // fallback (only from [Search harder], its finds always a candidate)
   const discSkyMode = MLROption( options, "discSkyRetry", "harder" );
   const discSkyRetryOn = discSkyMode !== false;
   const discSkyAuto = discSkyMode === true;
   // D339 (design 7.59): the search by edges after a star fit that found nothing
   const edgeSearchOn = MLROption( options, "edgeSearch", true ) !== false;
   // D345, D346 (design 7.60): several patterns in one image
   const jointFollows = MLROption( options, "jointFollows", true ) !== false;
   const sameSurfaces = MLROption( options, "sameSurfaces", true ) !== false;
   const flatTopStarOn = MLROption( options, "flatTopStar", true ) !== false;
   // M11k (design 7.7, "A pattern needs a source"; D170): false is M11j
   const needSource = MLROption( options, "needSource", true ) !== false;
   const noSource = [];
   const noSourceHidden = [];
   const noSourceAfter = new Map();
   let noSourceTested = 0;
   // the blind spike search is a diagnostic since revision 8 (design 7.7
   // step 6): spikeSearch true reproduces M9
   const spikeSearchOn = MLROption( options, "spikeSearch", !m9b );
   const margin = MLROption( options, "offFrameMargin", MLR_LOCATE_OFF_FRAME_MARGIN );
   const frame = MLROption( options, "sensorFrame", { x0: -margin*width, y0: -margin*height,
                                                      x1: width - 1 + margin*width, y1: height - 1 + margin*height } );
   const maxSources = MLROption( options, "maxSources", MLR_LOCATE_MAX_SOURCES );
   const blindFits = MLROption( options, "blindFits", MLR_LOCATE_BLIND_FITS );
   const latticeSeeds = MLROption( options, "latticeSeeds", [] );
   const vaneAngles = (context.vanes !== null && context.vanes.anglesDeg !== undefined) ? context.vanes.anglesDeg : [];
   function Progress( stage, done, total )
   {
      if ( progress !== null )
         progress( stage, done, total );
   }

   // bright stars
   Progress( "detect", 0, 1 );
   // (M9b: stage 0 may have run the detection already, on the same maps)
   const detection = MLROption( options, "detection", null ) || MLRDetectBrightStars( maps, {
      channels, lengthScale, detectK: MLROption( options, "detectK", MLR_DETECT_K ),
      maxCandidates: MLROption( options, "maxCandidates", MLR_DETECT_MAX_CANDIDATES ) } );
   const work = MLRLocateCopyMaps( maps );
   const sources = [];
   const lattices = [];
   const candidates = [];
   const medianFlux = (detection.candidates.length > 0) ? MLRMedian( detection.candidates.map( c => c.flux ) ) : 0;
   const brightToday = detection.candidates.filter( c => !c.atBorder &&
      (c.saturatedArea >= MLR_LOCATE_STAR_SATURATED || c.flux >= MLR_LOCATE_STAR_OUTSTANDING*Math.max( medianFlux, 0 )) );
   // M11g (design 7.28, D138): the largest-flux star of the detection, when
   // it is not bright by the rule above and is measured from a flat top
   // under the saturation level, is fitted first (one fit more)
   let flatTopFirst = null;
   if ( m9b && flatTopStarOn && detection.brightest !== undefined && detection.brightest !== null &&
        brightToday.indexOf( detection.brightest ) < 0 )
   {
      const b = detection.brightest;
      const mt = MLRMeasureStar( channels, width, height, Math.round( b.x ), Math.round( b.y ),
                                 { levels: detection.levels, searchRadius: 2*maps.factor + 4, plateau: true, flatTop: true } );
      if ( mt.flatTop !== null && mt.flatTop !== undefined )
         flatTopFirst = Object.assign( {}, b, { flatTopStar: true, flatTopMeasure: mt } );
   }
   const bright = (flatTopFirst !== null) ? [ flatTopFirst ].concat( brightToday ) : brightToday;
   // D463: the star that outshines all others is never passed over
   // (flatTopStar false leaves out both rules beyond the first)
   if ( flatTopStarOn && bright.length === 0 )
   {
      const alone = MLRLocateStarAlone( detection.candidates, medianFlux );
      if ( alone !== null )
         bright.push( alone );
   }
   // the full-resolution spike refinement, its lengths in px of a real frame
   // (divided by lengthScale for a resampled image)
   function SpikeRefineOptions( extra )
   {
      return Object.assign( {
         segment: Math.max( 4, MLROption( options, "spikeSegment", MLR_SPIKE_SEGMENT )/lengthScale ),
         halfWidth: Math.max( 3, 8/lengthScale ),
         wideHalfWidth: Math.max( 6, 40/lengthScale, 3*maps.factor ) }, extra );
   }
   // spike crossings (M9, design 7.7 step 5, D14): no star candidate needed
   const ref0 = 0;
   let spikeSearch = { lines: [], crossings: [] };
   const spikeCandidates = [];
   if ( vaneAngles.length >= 2 && spikeSearchOn )
   {
      Progress( "spikes", 0, 1 );
      spikeSearch = MLRSpikeSearch( maps, {
         anglesDeg: vaneAngles, skyModels: detection.skyModels,
         stars: detection.candidates.map( c => ( { x: c.x, y: c.y, r: 2*maps.factor } ) ),
         z: MLROption( options, "spikeSearchZ", MLR_SPIKE_SEARCH_Z ),
         searchDeg: MLROption( options, "spikeSearchDeg", MLR_SPIKE_SEARCH_DEG ),
         frame: { x0: -0.5, y0: -0.5, x1: width - 0.5, y1: height - 0.5 } } );
      for ( const X of spikeSearch.crossings )
      {
         if ( spikeCandidates.some( s => Math.hypot( s.seed.x - X.x, s.seed.y - X.y ) < 3*maps.factor ) )
            continue;
         const r = MLRSpikeRefine( channels, width, height, X, SpikeRefineOptions( {} ) );
         if ( !r.found || Math.hypot( r.x - X.x, r.y - X.y ) > 4*maps.factor )
            continue;
         spikeCandidates.push( { kind: "spikes", x: r.x, y: r.y, seed: { x: X.x, y: X.y }, z: X.z, spikes: r,
                                 flux: r.flux, fluxPerChannel: null, saturatedArea: 0, atBorder: false,
                                 coreReplaced: r.patchRadius > 0 } );
      }
      if ( spikeCandidates.length > 8 )
         spikeCandidates.length = 8;
   }
   // a spike crossing near a detected bright star belongs to that star (used
   // when its core looks replaced); the others are candidates of their own
   const ownSpikes = spikeCandidates.filter( s => !bright.some( c => Math.hypot( c.x - s.x, c.y - s.y ) <= 2*maps.factor + 6 ) );
   const starFits = bright.slice( 0, maxSources + ((flatTopFirst !== null) ? 1 : 0) ).concat( ownSpikes );
   const measured = new Map();
   function Measure( c )
   {
      if ( measured.has( c ) )
         return measured.get( c );
      if ( c.kind === "spikes" )
      {
         const r = { star: null, method: "spikes", x: c.x, y: c.y, sigma: Math.max( c.spikes.sigma, 0.1 ), spikes: c.spikes,
                     coreReplaced: c.coreReplaced, rCore: Math.max( c.spikes.patchRadius, 0 ), saturated: false,
                     flatTop: 0, kind: "spikes" };
         measured.set( c, r );
         return r;
      }
      const m = (c.flatTopMeasure !== undefined) ? c.flatTopMeasure :
                MLRMeasureStar( channels, width, height, Math.round( c.x ), Math.round( c.y ),
                                { levels: detection.levels, searchRadius: 2*maps.factor + 4, plateau: m9b } );
      if ( m9b )
      {
         // M9b (design 7.7 step 3, 7.1): a candidate whose core is a residue
         // patch of star removal is not a star, and in a starless image no
         // candidate is; a clipped core (the plateau rule, 7.3) is a star
         const plateau = m.plateau !== undefined && m.plateau !== null;
         const residue = starless || (!m.isSaturated && !plateau && MLRCoreLooksReplaced( channels, width, height, m ));
         const r = residue ?
            { star: m, method: "halo", x: m.x, y: m.y, sigma: MLR_SE_HALO_FLOOR/lengthScale, spikes: null,
              coreReplaced: true, coreRemoved: true, starPresent: false, residue: true,
              patchRadius: MLRReplacedPatchRadius( channels, width, height, m.x, m.y, 4*Math.max( m.rCore, 4 ) ),
              rCore: m.rCore, saturated: false, kind: "residue", flatTop: 0, plateau: false } :
            { star: m, method: "star", x: m.x, y: m.y,
              sigma: (plateau || c.flatTopStar === true) ? MLR_SE_PLATEAU_SIGMA : MLR_SE_STAR_SIGMA,
              spikes: null, coreReplaced: false, coreRemoved: false, starPresent: true, residue: false,
              rCore: m.rCore, saturated: m.isSaturated || plateau, kind: "star", plateau,
              flatTop: MLRFlatTopCount( channels, width, height, m.x, m.y, Math.max( 3, m.rCore ), ref0 ) };
         // M11g (D138): a star measured from its flat top counts as saturated
         // in the flux check
         if ( c.flatTopStar === true && !residue )
            r.flatTopStar = true;
         measured.set( c, r );
         return r;
      }
      let method = "star";
      let x = m.x;
      let y = m.y;
      let sigma = 0.3;
      let spikes = null;
      const replaced = MLRCoreLooksReplaced( channels, width, height, m );
      if ( (replaced || !m.symmetry.converged) && vaneAngles.length > 0 )
      {
         // re-centred on the nearest spike crossing (M9), else the M7 search
         // about the candidate
         let near = null;
         for ( const s of spikeCandidates )
            if ( Math.hypot( s.x - m.x, s.y - m.y ) <= 4*maps.factor + 2*m.rCore &&
                 (near === null || Math.hypot( s.x - m.x, s.y - m.y ) < Math.hypot( near.x - m.x, near.y - m.y )) )
               near = s;
         if ( near !== null )
            spikes = Object.assign( { spikesPresent: true }, near.spikes );
         else
            spikes = MLRSpikeCentre( channels, width, height, m.x, m.y,
                                     { anglesDeg: vaneAngles, rCore: Math.max( m.rCore, 2*Math.hypot( m.x - c.x, m.y - c.y ) ),
                                       seedError: 2*maps.factor + 6 } );
         if ( spikes.found && spikes.spikesPresent )
         {
            method = "spikes";
            x = spikes.x;
            y = spikes.y;
            sigma = Math.max( spikes.sigma, 0.1 );
         }
      }
      const r = { star: m, method, x, y, sigma, spikes, coreReplaced: replaced,
                  rCore: m.rCore, saturated: m.isSaturated, kind: "star",
                  flatTop: MLRFlatTopCount( channels, width, height, m.x, m.y, Math.max( 3, m.rCore ), ref0 ) };
      measured.set( c, r );
      return r;
   }
   // the flux check of design 7.7 step 3 (D14): a reflection cannot carry
   // more light than its source. F_refl is the in-frame flux of the accepted
   // lattice model in its reference channel (the ghost is checked by the
   // ghost fit, test 6); F_star the candidate's sky-subtracted flux in that
   // channel. Only a complete flux can fail: an intact core with fewer than
   // MLR_LOCATE_FLAT_TOP pixels on a flat top.
   const fluxLimit = MLROption( options, "reflectionFluxLimit", MLR_LOCATE_FLUX_LIMIT );
   function FluxCheck( L, c, m, reference )
   {
      let reflected = 0;
      for ( const pc of L.perChannel )
         if ( pc.channel === reference || (L.perChannel.length === 1) )
         {
            const model = MLRLatticeModelMap( L, pc.amplitudes, maps );
            for ( let q = 0; q < model.length; ++q )
               reflected += model[q];
         }
      reflected *= maps.factor*maps.factor;
      const starFlux = (c.fluxPerChannel !== null && c.fluxPerChannel !== undefined) ?
                       c.fluxPerChannel[Math.min( reference, c.fluxPerChannel.length - 1 )] : c.flux;
      // "saturated" here is a flat top, not the 98 % level of MLRMeasureStar()
      // (design 7.7 step 3: the contributed masters peak at 0.015, and a
      // level of 98 % of the maximum marks nothing real)
      const complete = c.kind !== "spikes" && !m.coreReplaced && m.flatTop < MLR_LOCATE_FLAT_TOP && m.plateau !== true &&
                       m.flatTopStar !== true;
      const ratio = (starFlux > 0) ? reflected/starFlux : Infinity;
      return { reflected, star: starFlux, ratio, complete, passed: !complete || !(reflected > fluxLimit*2*starFlux) };
   }
   // D346 (design 7.60): the source, brighter than star c, whose reflections
   // are of another size or spacing than those of lattice L about c, or null.
   // The glass in front of the sensor is the same for every star, so a
   // fainter star's strongest pattern is one of the brighter one's. Nothing
   // is said where c's light is not known (a clipped or replaced core)
   function OtherGlass( L, c, m, reference )
   {
      if ( !sameSurfaces || c.kind === "spikes" || m.coreReplaced || m.flatTop >= MLR_LOCATE_FLAT_TOP || m.plateau === true || m.flatTopStar === true )
         return null;
      const flux = (c.fluxPerChannel !== null && c.fluxPerChannel !== undefined) ?
                   c.fluxPerChannel[Math.min( reference, c.fluxPerChannel.length - 1 )] : c.flux;
      const brighter = sources.filter( s => s.method === "star" && s.flux !== undefined && s.flux !== null && s.flux.value > MLR_LOCATE_GLASS_FLUX*flux );
      const Same = Q => Math.abs( Math.log( L.discRadius/Q.discRadius ) ) <= Math.log( MLR_LOCATE_GLASS_SIZE ) &&
                        Math.abs( Math.log( MLRLadderRadius( L.K, L.s, 1 )/MLRLadderRadius( Q.K, Q.s, 1 ) ) ) <= Math.log( MLR_LOCATE_GLASS_STEP );
      return (brighter.length > 0 && !brighter.some( s => s.lattices.some( Same ) )) ? brighter[0] : null;
   }
   const fluxRejected = new Set();
   const ghostSources = [];

   // the bright stars' halo models (only needed with two or more)
   const brightMeasured = bright.map( c => Measure( c ) );
   const haloModels = (bright.length >= 2) ?
      MLRLocateHaloModels( maps, brightMeasured.map( m => ( { x: m.x, y: m.y, rCore: m.rCore } ) ),
                           MLRLocateSkyModels( maps ) ) : [];
   const FitMaps = ( except ) => ((haloModels.length > 0) ? MLRLocateWithoutHalos( work, haloModels, except ) : null) || work;

   // star fits, in rank order (design 7.7 step 1 a)
   const ghostOptions = MLRLocateGhostOptions( context, detection, options );
   // the M9 ghost stage on crop maps (design 7.5); false is M8's (the "m8"
   // regression level, design 12)
   const ghostCrop = MLROption( options, "ghostCrop", true ) !== false;
   const secondPassMode = MLROption( options, "secondPass", "auto" );
   // M11g (design 7.28): each star fit in two parts, so that the retry can
   // fit a star again with options added: its setup (the measurement, the
   // ghost edges about it, the seeds and the fit options), made once per
   // candidate, and the steps after the fit (StarFitDone())
   const setups = new Map();
   // M11s (design 7.36, D249): the work each star's first fit of the search
   // counted, for the retry's third step's estimate
   const firstWork = new Map();
   function StarSetup( c )
   {
      if ( setups.has( c ) )
         return setups.get( c );
      const m = Measure( c );
      // M9b: a residue patch is not a star (design 7.7 step 3). A lattice is
      // still fitted about it, as about any bright candidate (the blind
      // search is weak for a pattern larger than the frame), but with its
      // ladder axis free and no flux check: the patch never becomes the
      // source; the source is estimated after the ghost fit (7.7 step 5)
      const anchor = m9b && m.residue === true;
      // ghost edges about the star: report, seeds, masks, zero-order centre.
      // M9 (design 7.5, D15): on its own crop maps at the ghost factor, with
      // the pipeline's sky models, offsets 0.12 then 0.30 (two tiers).
      // ghostCrop false (the "m8" regression level only): M8's search on the
      // fit maps, one tier at 0.30
      const ghost = ghostCrop ?
         MLRMeasureSourceGhost( channels, width, height, { x: m.x, y: m.y, rCore: m.rCore }, ghostOptions ) :
         MLRMeasureGhostDiscs( channels, width, height, { x: m.x, y: m.y, rCore: m.rCore }, {
            maps, focalRatio: context.focalRatio, obstruction: context.obstruction, sImgUm: context.sImgUm,
            lengthScale: context.lengthScale, maxOffsetFraction: MLR_LOCATE_GHOST_OFFSET, levels: detection.levels } );
      const seeds = latticeSeeds.slice();
      const ghostEdges = [];
      let zeroOrder = null;
      for ( const e of ghost.edges )
      {
         if ( !e.isGhost )
            continue;
         let w = 0;
         for ( const v of e.edgeWidth )
            if ( v > w )
               w = v;
         ghostEdges.push( { cx: e.cx, cy: e.cy, R0: e.R0, edgeWidth: w } );
         if ( context.focalRatio > 0 )
            seeds.push( { K: 2*context.focalRatio*e.R0, centre: { x: e.cx, y: e.cy },
                          source: "ghostEdge " + e.R0.toFixed( 1 ) } );
         const off = Math.hypot( e.dx, e.dy );
         if ( off >= Math.max( MLR_LOCATE_ZERO_ORDER_OFFSET*e.R0, MLR_LOCATE_ZERO_MIN_OFFSET/lengthScale ) &&
              (zeroOrder === null || e.z > zeroOrder.z) )
            zeroOrder = e;
      }
      const centre = (zeroOrder !== null) ? { x: zeroOrder.cx, y: zeroOrder.cy } : { x: m.x, y: m.y };
      // R17 (D42): about a measured star (its core, or its spikes' crossing)
      // a mono channel follows its lattice; a residue patch of star removal
      // is no star, and a lattice of the blind search keeps M7's test (the
      // M9 level keeps it everywhere)
      const realStar = !anchor && m.starPresent !== false && m.coreReplaced !== true;
      const follow = realStar && !(context.fitOptions !== null && context.fitOptions !== undefined &&
                                   context.fitOptions.monoFollowsLattice === false);
      const fitOptions = MLRLocateFitOptions( context, Object.assign( {
         star: { x: m.x, y: m.y, rCore: m.rCore }, centre, seeds, ghostEdges, monoFollowsLattice: follow },
         anchor ? { source: { x: m.x, y: m.y }, fitSource: true } : {} ) );
      const setup = { m, anchor, ghost, zeroOrder, fitOptions };
      setups.set( c, setup );
      return setup;
   }
   // no lattice, but ghost edges about a bright star: a ghost-only source
   // for the ghost fit (M9, design 7.13: sources of every method are
   // eligible; a lattice never creates a ghost, and a ghost needs no
   // lattice). M11k (D172): also the star of a refused pattern
   function GhostOnlySource( c, m, ghost, anchor )
   {
      // (once per star: the retry can refuse a star's pattern again)
      if ( ghost.edges.some( e => e.isGhost ) && c.kind !== "spikes" && !anchor && !ghostSources.some( g => g.candidate === c ) )
         ghostSources.push( {
            id: "G" + (ghostSources.length + 1), method: m.method, x: m.x, y: m.y, sigma: m.sigma,
            inFrame: true, sensor: (context.sensorOrigin !== null) ?
               { x: m.x + context.sensorOrigin.x, y: m.y + context.sensorOrigin.y } : null,
            saturated: m.saturated, rCore: m.rCore, coreReplaced: m.coreReplaced, spikes: m.spikes,
            patternCentre: { x: m.x, y: m.y, sigma: m.sigma }, offset: { x: 0, y: 0 }, ambiguousCentre: false,
            lattices: [], ghost, note: "centre ghost only (no lattice accepted)", centreSeed: "star",
            referenceChannel: -1, candidate: c,
            flux: { value: (c.fluxPerChannel !== null && c.fluxPerChannel !== undefined) ? c.fluxPerChannel[0] : c.flux,
                    complete: !m.coreReplaced && m.flatTop < MLR_LOCATE_FLAT_TOP } } );
   }
   // M11k (design 7.7, "A pattern needs a source"; D171): what within reach
   // of a pattern centre can hide its source: a bright candidate at the
   // frame border (the edge stage's rule: the halo of a star just outside
   // the frame) and a bright candidate whose core is a patch of star removal
   function NoSourceHidden( centre, reach, c )
   {
      const At = q => Math.hypot( q.x - centre.x, q.y - centre.y ) <= reach;
      const border = detection.candidates.filter( q => q.atBorder &&
         (q.saturatedArea >= MLR_LOCATE_STAR_SATURATED || q.flux >= MLR_LOCATE_STAR_OUTSTANDING*Math.max( medianFlux, 0 )) && At( q ) );
      const patch = bright.filter( o => o !== c && Measure( o ).residue === true && At( o ) );
      return { border: border.map( q => ( { x: q.x, y: q.y } ) ), patch: patch.map( o => ( { x: o.x, y: o.y } ) ) };
   }
   function StarFitDone( k, c, setup, fit, record )
   {
      const m = setup.m;
      const anchor = setup.anchor;
      const ghost = setup.ghost;
      const zeroOrder = setup.zeroOrder;
      // D346: what a brighter star's pattern rules out is neither a source nor
      // a candidate
      if ( !anchor && sources.length > 0 )
         for ( const L of fit.lattices )
         {
            const other = OtherGlass( L, c, m, fit.referenceChannel );
            if ( other === null )
               continue;
            if ( L.accepted )
               record.rejected = "otherGlass";
            L.accepted = false;
            for ( const pc of L.perChannel )
               pc.accepted = false;
            L.refused = "otherGlass";
            L.otherGlass = other.id;
         }
      let accepted = fit.lattices.filter( L => L.accepted );
      record.accepted = accepted.length > 0;
      if ( accepted.length === 0 )
      {
         GhostOnlySource( c, m, ghost, anchor );
         return;
      }

      // the flux check (design 7.7 step 3, D14); none about a residue patch
      // (M9b: it is not a star, and its flux is no measure of the source's)
      let check = anchor ? null : FluxCheck( accepted[0], c, m, fit.referenceChannel );
      // M9b (design 7.7 step 3): the association radius holds for a lattice
      // fitted about a star too; a star outside it is not this lattice's
      // source (tiltWide: with tiltBound 0.015 the star 162 px from the
      // pattern centre lies outside; with 0.03 inside)
      if ( m9b && !anchor && check.passed )
      {
         const L0a = accepted[0];
         const radius = MLRAssociationRadius( L0a.patternCentre, L0a.K, context.sensorCentre, lengthScale, 0,
                                              context.tiltBound );
         const pred = MLRPredictSource( Object.assign( {}, L0a, { star: null } ), context );
         const d = Math.hypot( m.x - pred.x, m.y - pred.y );
         if ( d > radius + 2*maps.factor )
            check = Object.assign( {}, check, { passed: false, association: { distance: d, radius } } );
      }
      record.fluxCheck = check;
      // M11i (D149): a lattice of the retry's third step is refitted with
      // its own sky and rule (absent elsewhere: every other fit as before)
      const carried = MLRLocateCarriedSky( accepted[0] );
      let use = { c, m };
      if ( !anchor && !check.passed )
      {
         fluxRejected.add( c );
         record.accepted = false;
         record.rejected = (check.association !== undefined) ? "association" : "flux";
         // another qualifying candidate about the lattice's predicted source
         const L0 = accepted[0];
         const radius = MLRAssociationRadius( L0.patternCentre, L0.K, context.sensorCentre, lengthScale, 0, context.tiltBound );
         // M9: spikes searched again with this lattice subtracted (its vane
         // shadows and flanks lie at the spike angles and dominate the line
         // statistic of the whole frame), crossings within the association
         // radius only
         if ( vaneAngles.length >= 2 && spikeSearchOn )
         {
            const clean = MLRLocateCopyMaps( work );
            MLRLocateAddLattices( clean, accepted, -1 );
            const local = MLRSpikeSearch( clean, {
               anglesDeg: vaneAngles, skyModels: detection.skyModels,
               stars: detection.candidates.map( q => ( { x: q.x, y: q.y, r: 2*maps.factor } ) ),
               z: MLROption( options, "spikeSearchZ", MLR_SPIKE_SEARCH_Z ),
               searchDeg: MLROption( options, "spikeSearchDeg", MLR_SPIKE_SEARCH_DEG ), perAngle: 2*MLR_SPIKE_PER_ANGLE,
               region: { x: L0.patternCentre.x, y: L0.patternCentre.y, r: radius + MLR_SPIKE_REACH/lengthScale },
               frame: { x0: Math.max( -0.5, L0.patternCentre.x - radius ), y0: Math.max( -0.5, L0.patternCentre.y - radius ),
                        x1: Math.min( width - 0.5, L0.patternCentre.x + radius ),
                        y1: Math.min( height - 0.5, L0.patternCentre.y + radius ) } } );
            // the lattice says a source is here, so every crossing of a line
            // pair within the association radius is refined (the pairing
            // test of the blind search is not required), plus the pattern
            // centre as a seed; the best-determined intersection is kept
            const seeds = local.pairs.filter( X => Math.hypot( X.x - L0.patternCentre.x, X.y - L0.patternCentre.y ) <= radius )
                                     .sort( ( p, q ) => q.z - p.z ).slice( 0, 8 )
                                     .concat( [ { x: L0.patternCentre.x, y: L0.patternCentre.y, z: 0 } ] );
            // a refined intersection counts when two different seeds reach it
            // (within 2 blocks): a spike pulls every nearby seed to its
            // crossing, a stray line pair does not
            const refined = [];
            for ( const X of seeds )
            {
               const r = MLRSpikeRefine( channels, width, height, { x: X.x, y: X.y },
                                         SpikeRefineOptions( { anglesDeg: vaneAngles } ) );
               if ( !r.found || Math.hypot( r.x - L0.patternCentre.x, r.y - L0.patternCentre.y ) > radius ||
                    r.lines.length < 2 || r.lines.some( L => L.count < MLR_SPIKE_MIN_POINTS ) )
                  continue;
               // every star of a train with vanes has spikes: a crossing on
               // a star that failed the flux check is that star
               if ( [ c ].concat( Array.from( fluxRejected ) ).some( q => Math.hypot( q.x - r.x, q.y - r.y ) <= 2*maps.factor + 6 ) )
                  continue;
               refined.push( { r, X } );
            }
            let bestSpike = null;
            let bestVotes = 1;
            for ( const a of refined )
            {
               const votes = refined.filter( b => Math.hypot( b.r.x - a.r.x, b.r.y - a.r.y ) <= 2*maps.factor ).length;
               if ( votes > bestVotes || (votes === bestVotes && bestSpike !== null && a.r.sigma < bestSpike.r.sigma) )
               {
                  bestVotes = votes;
                  bestSpike = a;
               }
            }
            if ( bestSpike !== null )
            {
               const r = bestSpike.r;
               const sc = { kind: "spikes", x: r.x, y: r.y, seed: { x: bestSpike.X.x, y: bestSpike.X.y }, z: bestSpike.X.z,
                            spikes: r, flux: r.flux, fluxPerChannel: null, saturatedArea: 0, atBorder: false,
                            coreReplaced: r.patchRadius > 0, afterLattice: true };
               spikeCandidates.push( sc );
               starFits.splice( k + 1, 0, sc );
            }
            record.spikeSearchAfterLattice = { lines: local.lines.length, pairs: seeds.length,
                                               found: (bestSpike !== null) ? { x: bestSpike.r.x, y: bestSpike.r.y,
                                                                               sigma: bestSpike.r.sigma } : null };
         }
         let alt = null;
         const others = [];
         for ( const o of starFits )
         {
            if ( o === c || fluxRejected.has( o ) || o.atBorder || (m9b && Measure( o ).residue === true) )
               continue;
            if ( Math.hypot( o.x - L0.patternCentre.x, o.y - L0.patternCentre.y ) > radius + 2*maps.factor )
               continue;
            const mo = Measure( o );
            const ch = FluxCheck( L0, o, mo, fit.referenceChannel );
            if ( !ch.passed )
            {
               fluxRejected.add( o );
               candidates.push( { kind: o.kind || "star", x: mo.x, y: mo.y, accepted: false, rejected: "flux",
                                  fluxCheck: ch, z: NaN } );
               others.push( { x: mo.x, y: mo.y, ratio: ch.ratio } );
               continue;
            }
            alt = { c: o, m: mo, check: ch };
            break;
         }
         // M11k (design 7.7, "A pattern needs a source"; D170, D171): the
         // star fails by flux and no other star in reach qualifies. Unless
         // a bright border candidate or a patch of star removal in reach can
         // hide the source, the pattern is refused: a candidate, listed with
         // its star, not subtracted from the working maps (D172). A failure
         // by the association radius is left as it is
         if ( alt === null && needSource && m9b && check.association === undefined )
         {
            ++noSourceTested;
            const hidden = NoSourceHidden( L0.patternCentre, radius + 2*maps.factor, c );
            if ( hidden.border.length === 0 && hidden.patch.length === 0 )
            {
               const info = { star: { x: m.x, y: m.y }, ratio: check.ratio, reflected: check.reflected, starFlux: check.star,
                              K: L0.K, discRadius: L0.discRadius, centre: { x: L0.patternCentre.x, y: L0.patternCentre.y },
                              z: L0.z, nullRatio: L0.score/Math.max( L0.nullScore, 1e-30 ), radius, others,
                              limit: 2*fluxLimit, confirmedBy: null };
               for ( const L of accepted )
               {
                  L.accepted = false;
                  L.refused = "noSource";
                  L.noSource = { star: { x: m.x, y: m.y }, ratio: check.ratio, reflected: check.reflected,
                                 starFlux: check.star };
               }
               record.refused = "noSource";
               // (the retry's fit about the same star adds no second entry;
               // a stronger one gives the entry its numbers: the lattice
               // that [Enable] takes there)
               const same = noSource.find( e => Math.hypot( e.star.x - m.x, e.star.y - m.y ) <= 2*maps.factor + 6 );
               if ( same === undefined )
               {
                  noSource.push( info );
                  noSourceAfter.set( info, { count: sources.length, lattices: accepted.slice() } );
               }
               else
               {
                  noSourceAfter.get( same ).lattices.push( ...accepted );
                  if ( info.z > same.z )
                     Object.assign( same, info, { confirmedBy: same.confirmedBy } );
               }
               // otherwise a star whose fit accepted nothing
               GhostOnlySource( c, m, ghost, anchor );
               return;
            }
            noSourceHidden.push( { star: { x: m.x, y: m.y }, ratio: check.ratio, K: L0.K, border: hidden.border,
                                   patch: hidden.patch } );
         }
         if ( alt === null )
         {
            // no qualifying star: a lattice source (design 7.7 step 3), its
            // position from the lattice itself (the source freed, as for a
            // blind lattice, M7), else the prediction of the field map, the
            // saved offset or the pattern centre
            let pred = MLRPredictSource( Object.assign( {}, L0, { star: null } ), context );
            if ( pred.from === "patternCentre" )
            {
               const freed = MLRFitLattice( FitMaps( -1 ), MLRLocateFitOptions( context, Object.assign( {
                  star: { x: L0.patternCentre.x, y: L0.patternCentre.y, rCore: 0 }, initial: L0,
                  source: { x: L0.patternCentre.x, y: L0.patternCentre.y }, fitSource: true, sourceBound: radius,
                  maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS, referenceChannel: fit.referenceChannel, maxLattices: 1,
                  maskStreaks: false }, carried ) ) );
               const F0 = freed.lattices[0];
               MLRLocateMarkStep( freed, L0 );
               // a freed source that stays on the star that failed the flux
               // check (its start) is not a position: the pattern centre is
               // kept
               const stuck = F0 !== undefined && Array.from( fluxRejected ).some( q =>
                  Math.hypot( q.x - F0.star.x, q.y - F0.star.y ) <= 2*maps.factor + 6 );
               if ( F0 !== undefined && F0.accepted && !stuck )
               {
                  lattices.push( F0 );
                  F0.id = L0.id;
                  accepted = [ F0 ].concat( accepted.slice( 1 ) );
                  pred = { x: F0.star.x, y: F0.star.y, from: "lattice" };
               }
            }
            // its zero order is searched about the pattern centre (design
            // 7.5 step 5), with the lattice's disc radius tested directly
            let gl = null;
            if ( MLROption( options, "ghostCentreSearch", true ) )
               gl = MLRMeasureGhostDiscsCrop( channels, width, height, { x: pred.x, y: pred.y, rCore: 0 },
                  Object.assign( {}, ghostOptions, { searchCentre: { x: L0.patternCentre.x, y: L0.patternCentre.y },
                                                     maxOffsetFraction: MLR_GHOST_CENTRE_OFFSET,
                                                     extraInits: [ { cx: L0.patternCentre.x, cy: L0.patternCentre.y,
                                                                     R: L0.discRadius } ] } ) );
            const src = MLRLocateNewSource( "S" + (sources.length + 1), "lattice", pred.x, pred.y,
                                            Math.max( maps.factor, 0.25*Math.hypot( L0.star.x - L0.patternCentre.x,
                                                                                   L0.star.y - L0.patternCentre.y ) ),
                                            accepted, context, {
               ghost: (gl !== null) ? Object.assign( {}, gl, { centreSearch: gl.search } ) : null,
               flux: { value: 0, complete: false },
               centreSeed: "star", sourceFrom: pred.from, referenceChannel: fit.referenceChannel, alpha: fit.alpha, fit,
               fluxCheck: check, rejectedCandidates: [ { x: m.x, y: m.y, ratio: check.ratio } ],
               note: (check.association !== undefined) ?
                     "the star lies outside the association radius of the pattern centre; no star at this position" :
                     "the star candidate failed the flux check; no star at this position" } );
            sources.push( src );
            MLRLocateAddLattices( work, accepted, -1 );
            return;
         }
         // refit from the lattice about the qualifying candidate
         const refit = MLRFitLattice( FitMaps( bright.indexOf( alt.c ) ), MLRLocateFitOptions( context, Object.assign( {
            star: { x: alt.m.x, y: alt.m.y, rCore: alt.m.rCore }, initial: L0, maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS,
            referenceChannel: fit.referenceChannel, maxLattices: 1 }, carried ) ) );
         MLRLocateMarkStep( refit, L0 );
         const acc2 = refit.lattices.filter( q => q.accepted );
         if ( acc2.length > 0 )
         {
            for ( const L of refit.lattices )
               lattices.push( L );
            accepted = acc2.concat( accepted.slice( 1 ) );
         }
         candidates.push( { kind: alt.c.kind || "star", x: alt.m.x, y: alt.m.y, accepted: true, z: accepted[0].z,
                            fluxCheck: alt.check, via: "flux check" } );
         use = { c: alt.c, m: alt.m, check: alt.check, rejected: [ { x: m.x, y: m.y, ratio: check.ratio } ] };
      }
      const um = use.m;
      // the second ghost search about the fitted pattern centre (design 7.5
      // step 5), with the lattice's own disc radius tested directly
      const L1 = accepted[0];
      let ghostAll = ghost;
      if ( MLROption( options, "ghostCentreSearch", true ) )
      {
         const g2 = MLRMeasureGhostDiscsCrop( channels, width, height, { x: um.x, y: um.y, rCore: um.rCore },
            Object.assign( {}, ghostOptions, { searchCentre: { x: L1.patternCentre.x, y: L1.patternCentre.y },
                                               maxOffsetFraction: MLR_GHOST_CENTRE_OFFSET,
                                               extraInits: [ { cx: L1.patternCentre.x, cy: L1.patternCentre.y,
                                                               R: L1.discRadius } ] } ) );
         ghostAll = Object.assign( {}, (use.c === c) ? ghost : g2, {
            edges: MLRMergeGhostEdges( (use.c === c) ? ghost.edges : [], g2.edges ),
            centreSearch: g2.search, starSearch: (use.c === c) ? ghost.search : null } );
      }
      const src = MLRLocateNewSource( "S" + (sources.length + 1), um.method, um.x, um.y, um.sigma, accepted, context, {
         saturated: um.saturated, rCore: um.rCore, coreReplaced: um.coreReplaced, spikes: um.spikes, candidate: use.c,
         ghost: ghostAll, centreSeed: (zeroOrder !== null) ? "zeroOrder" : "star",
         seedRanking: (fit.seedRankings.length > 0) ? fit.seedRankings[0] : [],
         referenceChannel: fit.referenceChannel, alpha: fit.alpha, fit,
         fluxCheck: (use.c === c) ? check : use.check, rejectedCandidates: use.rejected || [],
         flux: { value: (use.c.fluxPerChannel !== null && use.c.fluxPerChannel !== undefined) ?
                        use.c.fluxPerChannel[Math.min( fit.referenceChannel, use.c.fluxPerChannel.length - 1 )] : use.c.flux,
                 complete: anchor ? false : ((use.c === c) ? check : use.check).complete },
         starPresent: !anchor && um.starPresent !== false, coreRemoved: um.coreRemoved === true,
         residueAnchor: anchor ? { x: m.x, y: m.y, r: Math.max( m.patchRadius || 0, m.rCore || 0 ) } : null,
         note: anchor ? "the bright candidate is a residue patch of star removal: the source is estimated" : "" } );
      sources.push( src );
      MLRLocateAddLattices( work, accepted, -1 );
   }
   // D339 (design 7.59): the search by edges about a star whose own fit
   // accepted nothing. What it finds is fitted from there, with a sky under
   // each reflection (the plain fit drifts off after the nebula). Accepted
   // when the search is sure, the fit stays with it and passes every other
   // fit's rules; a less sure one is the detection's candidate. True when the
   // star is a source now
   const edgeSearches = [];
   function SearchEdges( k, c )
   {
      const setup = setups.get( c );
      const m = setup.m;
      Progress( "edgeSearch", k, starFits.length );
      const e = MLRLocateEdgeSearch( FitMaps( bright.indexOf( c ) ), context, m );
      const report = Object.assign( { star: { x: m.x, y: m.y }, found: false, possible: false, fitted: false, stays: false, accepted: false }, e || {} );
      edgeSearches.push( report );
      if ( !(report.found || report.possible) )
         return false;
      const fit = MLRFitLattice( FitMaps( bright.indexOf( c ) ), Object.assign( {}, setup.fitOptions, {
         discSky: true, maxLattices: 1, referenceChannel: e.channel, focalRatio: e.focalRatio, nullRatio: MLR_LOCATE_EDGES_NULL_RATIO,
         initial: { K: e.K, s: e.s, discRadius: e.discRadius, epsilon: e.epsilon, cx: e.centre.x, cy: e.centre.y, z: e.z,
                    seed: "edges" } } ) );
      report.fitted = true;
      for ( const L of fit.lattices )
      {
         const stays = Math.abs( L.K*L.s/(e.K*e.s) - 1 ) <= MLR_LOCATE_EDGES_SPACING &&
                       Math.abs( L.discRadius/e.discRadius - 1 ) <= MLR_LOCATE_EDGES_SIZE &&
                       Math.hypot( L.patternCentre.x - e.centre.x, L.patternCentre.y - e.centre.y ) <=
                          MLR_LOCATE_EDGES_CENTRE*e.discRadius;
         const passes = L.accepted;
         report.stays = stays;
         report.nullRatio = L.score/Math.max( L.nullScore, 1e-30 );
         L.retryStep = 4;
         L.nullRatioRule = MLR_LOCATE_EDGES_NULL_RATIO;
         L.edgeSearch = { z: e.z, ratio: e.ratio, restRatio: e.restRatio, found: e.found, stays };
         if ( L.accepted && stays && e.found )
            L.acceptedBy = "edges";
         else
         {
            L.accepted = false;
            for ( const pc of (L.perChannel || []) )
               pc.accepted = false;
            if ( passes && stays )
               L.discSkyBand = true;
         }
         lattices.push( L );
      }
      if ( !fit.lattices.some( L => L.accepted ) )
         return false;
      const before = sources.length;
      const record = { kind: "edges", x: m.x, y: m.y, accepted: false, z: fit.lattices[0].z };
      candidates.push( record );
      MLRLocateLearnVanes( context, fit );
      StarFitDone( k, c, setup, fit, record );
      report.accepted = sources.length > before;
      return report.accepted;
   }
   let byEdges = false;
   for ( let k = 0; k < starFits.length && sources.length < maxSources && !byEdges; ++k )
   {
      const c = starFits[k];
      if ( fluxRejected.has( c ) )
         continue;
      // a candidate inside an accepted source's association radius is that
      // source's (its lattice is already subtracted)
      if ( sources.some( s => Math.hypot( c.x - s.x, c.y - s.y ) <=
                              MLRAssociationRadius( s.patternCentre, s.lattices[0].K, context.sensorCentre, lengthScale, 0,
                                                    context.tiltBound ) ) )
         continue;
      Progress( "star", k, starFits.length );
      const setup = StarSetup( c );
      const m = setup.m;
      let fit = MLRFitLattice( FitMaps( bright.indexOf( c ) ), setup.fitOptions );
      if ( !firstWork.has( c ) )
         firstWork.set( c, fit.work );
      for ( const L of fit.lattices )
         lattices.push( L );
      const fitOptionsBefore = context.fitOptions;
      const setupBefore = setup.fitOptions;
      const looksOn = sources.length === 0 && c.kind !== "spikes";
      const usual = 1/(2*MLR_FIT_DISC_PER_K);
      const Named = N => ( { focalRatio: N, discSizeAssumed: 1/(2*N) } );
      const FitAt = ( stage, N, brightScan ) =>
      {
         Progress( stage, k, starFits.length );
         return MLRFitLattice( FitMaps( bright.indexOf( c ) ),
                               Object.assign( {}, setup.fitOptions, (N !== usual) ? Named( N ) : {}, brightScan ? { brightScan } : {} ) );
      };
      const Take = ( taken, focalRatio ) =>
      {
         if ( taken !== fit )
         {
            fit = taken;
            for ( const L of fit.lattices )
               lattices.push( L );
         }
         if ( focalRatio > 0 )
         {
            context.fitOptions = Object.assign( {}, context.fitOptions || {}, Named( focalRatio ) );
            setup.fitOptions = Object.assign( {}, setup.fitOptions, Named( focalRatio ) );
         }
      };
      let sizeSearch = null;
      if ( sizeTriesOn && looksOn && k < MLR_LOCATE_SIZES_STARS )
      {
         const r = MLRLocateTrySizes( fit, N => FitAt( "sizes", N, false ), false );
         sizeSearch = { star: { x: m.x, y: m.y }, focalRatio: r.focalRatio, tried: r.tried };
         sizeSearches.push( sizeSearch );
         Take( r.fit, r.focalRatio );
      }
      MLRLocateLearnVanes( context, fit );
      const record = { kind: setup.anchor ? "residue" : (c.kind || "star"), x: m.x, y: m.y, accepted: false,
                       z: (fit.lattices.length > 0) ? fit.lattices[0].z : NaN };
      // M11h (design 7.29, D143): its ghost edges, for a marked fit's
      // reference point
      record.ghostEdges = MLRLocateGhostEdgeList( setup.ghost );
      candidates.push( record );
      if ( c.flatTopStar === true )
         record.flatTopStar = true;

      // the second pass of design 7.6 (revision 7, D13): a near miss about a
      // detected bright star, once, at half the fit factor, with every guard
      if ( fit.lattices.length > 0 && !fit.lattices[0].accepted && c.kind !== "spikes" && secondPassMode !== false &&
           secondPassMode !== "off" )
      {
         const sp = MLRLocateSecondPass( channels, width, height, maps, fit, setup.fitOptions, sources,
                                         brightMeasured.map( q => ( { x: q.x, y: q.y, rCore: q.rCore } ) ),
                                         bright.indexOf( c ), context, options, FitMaps( bright.indexOf( c ) ) );
         record.secondPass = sp.report;
         if ( sp.fit !== null )
         {
            fit = sp.fit;
            for ( const L of fit.lattices )
               lattices.push( L );
            record.z = fit.lattices[0].z;
         }
      }
      // D374: refused by the usual fit and by the finer one too (that one
      // measures better): once more with the scan for bright reflections, at
      // every size when it is not known. A refused one of these says nothing
      if ( brightScanOn && looksOn && k < (sizeTriesOn ? 1 : MLR_LOCATE_BRIGHT_STARS) &&
           !(fit.lattices.length > 0 && fit.lattices[0].accepted) )
      {
         const again = FitAt( "bright", usual, true );
         const r = sizeTriesOn ? MLRLocateTrySizes( again, N => FitAt( "sizes", N, true ), true ) :
                   { fit: again, focalRatio: 0, accepted: again.lattices.length > 0 && again.lattices[0].accepted, tried: [] };
         if ( sizeSearch !== null )
            sizeSearch.tried = sizeSearch.tried.concat( r.tried );
         if ( r.accepted )
         {
            Take( r.fit, r.focalRatio );
            if ( sizeSearch !== null )
               sizeSearch.focalRatio = r.focalRatio;
            record.z = fit.lattices[0].z;
            MLRLocateLearnVanes( context, fit );
         }
      }
      StarFitDone( k, c, setup, fit, record );
      // D371: a pattern that is no source's says nothing about the size
      if ( sources.length === 0 )
      {
         context.fitOptions = fitOptionsBefore;
         setup.fitOptions = setupBefore;
      }
      // (once a pattern is found this way the search ends: the other stars'
      // fits see less than the one that saw nothing here)
      if ( edgeSearchOn && sources.length === 0 && edgeSearches.length < MLR_LOCATE_EDGES_STARS && !setup.anchor &&
           c.kind !== "spikes" )
         byEdges = SearchEdges( k, c );
   }

   // Edge candidates (design 7.7 step 4; choice made in M7): a bright
   // candidate at the frame border is the halo of a star just outside the
   // image. A lattice is fitted about it with the source free (an off-frame
   // source has no centre to measure), the centre searched within the offset
   // bound about it.
   const edges = detection.candidates.filter( c => c.atBorder &&
      (c.saturatedArea >= MLR_LOCATE_STAR_SATURATED || c.flux >= MLR_LOCATE_STAR_OUTSTANDING*Math.max( medianFlux, 0 )) );
   for ( let k = 0; k < edges.length && sources.length < maxSources && !byEdges; ++k )
   {
      const c = edges[k];
      Progress( "edge", k, edges.length );
      if ( sources.some( s => Math.hypot( c.x - s.patternCentre.x, c.y - s.patternCentre.y ) <
                              MLRAssociationRadius( s.patternCentre, s.lattices[0].K, context.sensorCentre, lengthScale, 0,
                                                    context.tiltBound ) ) )
         continue;
      // the halo centre of the star outside the frame, when it can be fitted
      const halo = MLRHaloCentre( maps, detection.skyModels, c.x, c.y, {} );
      const at = halo.found ? { x: halo.x, y: halo.y } : { x: c.x, y: c.y };
      const fit = MLRFitLattice( FitMaps( -1 ), MLRLocateFitOptions( context, {
         star: { x: at.x, y: at.y, rCore: 0 }, centre: at, source: at, fitSource: !halo.found, maskStreaks: false,
         sourceBound: MLRAssociationRadius( at, (context.kRange !== null) ? context.kRange[1] :
                                            MLRPlateConstant( (context.hRangeMm !== null) ? context.hRangeMm[1] : MLR_FIT_H_MAX_MM,
                                                              context.sImgUm ), context.sensorCentre, lengthScale, 0,
                                            context.tiltBound ),
         kStep: MLR_LOCATE_FIT_K_STEP, aliasTest: true, aliasPrefer: [], seeds: latticeSeeds } ) );
      MLRLocateLearnVanes( context, fit );
      for ( const L of fit.lattices )
         lattices.push( L );
      let accepted = fit.lattices.filter( L => L.accepted );
      candidates.push( { kind: "edge", x: at.x, y: at.y, accepted: accepted.length > 0,
                         z: (fit.lattices.length > 0) ? fit.lattices[0].z : NaN } );
      if ( accepted.length === 0 )
         continue;
      // without a halo centre the radial projection was about the border
      // candidate, not the star: refit from the lattice about its own fitted
      // source (twice)
      for ( let pass = 0; pass < (halo.found ? 0 : MLR_LOCATE_EDGE_PASSES); ++pass )
      {
         const L0 = accepted[0];
         const refit = MLRFitLattice( FitMaps( -1 ), MLRLocateFitOptions( context, {
            star: { x: L0.star.x, y: L0.star.y, rCore: 0 }, initial: L0, source: { x: L0.star.x, y: L0.star.y },
            fitSource: true, maskStreaks: false, maxLattices: 1, maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS,
            referenceChannel: fit.referenceChannel,
            sourceBound: MLRAssociationRadius( L0.patternCentre, L0.K, context.sensorCentre, lengthScale, 0,
                                               context.tiltBound ) } ) );
         const R = refit.lattices[0];
         if ( R === undefined || !R.accepted )
            break;
         R.alias = L0.alias;
         lattices.push( R );
         accepted = [ R ].concat( accepted.slice( 1 ) );
      }
      const L = accepted[0];
      const pred = halo.found ? { x: halo.x, y: halo.y, from: "halo" } : MLRPredictSource( L, context );
      const sigma = halo.found ? Math.max( maps.factor, halo.rms*maps.factor ) :
                    Math.max( maps.factor, 0.25*Math.hypot( L.star.x - L.patternCentre.x, L.star.y - L.patternCentre.y ) );
      const src = MLRLocateNewSource( "S" + (sources.length + 1), halo.found ? "halo" : "lattice", pred.x, pred.y, sigma,
                                      accepted, context, {
         centreSeed: "edge", sourceFrom: pred.from, halo, haloCentreFit: halo, referenceChannel: fit.referenceChannel,
         alpha: fit.alpha, fit,
         note: (pred.x >= -0.5 && pred.y >= -0.5 && pred.x <= width - 0.5 && pred.y <= height - 0.5) ?
               "no star at this position" : "source outside the image" } );
      sources.push( src );
      MLRLocateAddLattices( work, accepted, -1 );
   }

   // blind rounds (design 7.7 step 1 b, step 4 off-frame, step 6)
   const blind = [];
   const preferred = bright.map( c => ( { x: c.x, y: c.y } ) );
   // the starless exception of the second pass (design 7.6, M9b): in a
   // starless image no star vouches for a lattice, so the strongest blind
   // first pass in the band is a candidate too
   const starlessImage = (MLROption( options, "imageFlags", null ) || {}).starless === true &&
                         MLROption( options, "secondPassStarless", true );
   let blindRetry = null;
   for ( let round = 0; sources.length < maxSources && !byEdges; ++round )
   {
      Progress( "blind", round, maxSources );
      const search = MLRBlindPatternSearch( work, {
         focalRatio: context.focalRatio,
         // an unknown pupil is scanned as an annulus: a refractor's lattice is
         // still found that way (R17), a reflector's can be missed as discs
         obstruction: (context.obstructionUnknown && !(context.obstruction > 0)) ? MLR_FIT_EPSILON_UNKNOWN : context.obstruction,
         s: context.s,
         sImgUm: context.sImgUm, kRange: context.kRange, hRangeMm: context.hRangeMm || undefined,
         frame, blindZ: MLROption( options, "blindZ", MLR_LOCATE_BLIND_Z ),
         exclusion: (context.exclusion !== undefined) ? context.exclusion : null } );
      blind.push( search );
      // peaks near an accepted source's pattern centre are its leftovers
      const peaks = search.peaks.filter( p => sources.every( s =>
         Math.hypot( p.cx - s.patternCentre.x, p.cy - s.patternCentre.y ) >
         0.5*MLRLadderRadius( s.lattices[0].K, s.lattices[0].s, 1 ) ) && p.passesNull ).slice( 0, blindFits );
      let acceptedOne = false;
      for ( const p of peaks )
      {
         const cp = { x: p.cx, y: p.cy };
         const prior = MLRPredictSource( { patternCentre: cp, K: p.K, star: null }, context );
         const source0 = (prior.from === "patternCentre") ? cp : { x: prior.x, y: prior.y };
         const blindOptions = MLRLocateFitOptions( context, {
            star: { x: cp.x, y: cp.y, rCore: 0 }, centre: cp, source: source0, fitSource: true,
            sourceBound: MLRAssociationRadius( cp, p.K, context.sensorCentre, lengthScale, 0, context.tiltBound ),
            centreSearchRadius: 1.5*search.factor, kStep: MLR_LOCATE_FIT_K_STEP, maskStreaks: false,
            referenceChannel: (maps.channels > 1) ? p.channel : -1,
            aliasTest: true, aliasMargin: MLROption( options, "aliasMargin", MLR_FIT_ALIAS_MARGIN ),
            aliasPrefer: preferred, seeds: latticeSeeds } );
         const fit = MLRFitLattice( FitMaps( -1 ), blindOptions );
         for ( const L of fit.lattices )
            lattices.push( L );
         MLRLocateLearnVanes( context, fit );
         const accepted = fit.lattices.filter( L => L.accepted );
         const blindRecord = { kind: "blind", x: cp.x, y: cp.y, accepted: accepted.length > 0, blindZ: p.z,
                               z: (fit.lattices.length > 0) ? fit.lattices[0].z : NaN };
         candidates.push( blindRecord );
         if ( accepted.length === 0 )
         {
            if ( starlessImage && fit.lattices.length > 0 && (blindRetry === null || fit.lattices[0].z > blindRetry.fit.lattices[0].z) )
               blindRetry = { fit, options: blindOptions, peak: p, record: blindRecord, search };
            continue;
         }
         const L = accepted[0];
         // star association (design 7.7 step 3)
         let assoc = MLRAssociateStar( L, bright.filter( q => !fluxRejected.has( q ) &&
                                                             !(m9b && Measure( q ).residue === true) ).concat( ownSpikes ),
                                       context );
         // the flux check (M9, design 7.7 step 3)
         if ( assoc !== null )
         {
            const ch = FluxCheck( L, assoc.candidate, Measure( assoc.candidate ), fit.referenceChannel );
            if ( !ch.passed )
            {
               fluxRejected.add( assoc.candidate );
               candidates.push( { kind: assoc.candidate.kind || "star", x: assoc.candidate.x, y: assoc.candidate.y,
                                  accepted: false, rejected: "flux", fluxCheck: ch, z: NaN } );
               assoc = null;
            }
         }
         let src;
         if ( assoc !== null )
         {
            const m = Measure( assoc.candidate );
            // the tilt is now defined by the star: refit from the lattice
            const refit = MLRFitLattice( FitMaps( bright.indexOf( assoc.candidate ) ), MLRLocateFitOptions( context, {
               star: { x: m.x, y: m.y, rCore: m.rCore }, initial: L, maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS,
               referenceChannel: fit.referenceChannel, maxLattices: 1 } ) );
            const acc2 = refit.lattices.filter( q => q.accepted );
            const use = (acc2.length > 0) ? acc2.concat( accepted.slice( 1 ) ) : accepted;
            src = MLRLocateNewSource( "S" + (sources.length + 1), m.method, m.x, m.y, m.sigma, use, context, {
               saturated: m.saturated, rCore: m.rCore, coreReplaced: m.coreReplaced, spikes: m.spikes,
               candidate: assoc.candidate,
               centreSeed: "blind", blind: p, referenceChannel: fit.referenceChannel, alpha: fit.alpha, fit } );
         }
         else
         {
            const pred = MLRPredictSource( L, context );
            const offsetSigma = (pred.from === "lattice") ?
                                Math.max( search.factor/4, 0.25*Math.hypot( L.star.x - L.patternCentre.x, L.star.y - L.patternCentre.y ) ) :
                                search.factor/4;
            src = MLRLocateNewSource( "S" + (sources.length + 1), "lattice", pred.x, pred.y, offsetSigma, accepted, context, {
               centreSeed: "blind", blind: p, sourceFrom: pred.from, referenceChannel: fit.referenceChannel,
               alpha: fit.alpha, fit,
               note: (pred.x >= -0.5 && pred.y >= -0.5 && pred.x <= width - 0.5 && pred.y <= height - 0.5) ?
                     "no star at this position" : "source outside the image" } );
         }
         sources.push( src );
         MLRLocateAddLattices( work, src.lattices, -1 );
         acceptedOne = true;
         break;
      }
      if ( !acceptedOne )
         break;
   }

   // the starless exception of the second pass (design 7.6, M9b): one retry
   // of the strongest blind first pass, made a lattice source when it is
   // accepted through every guard
   if ( blindRetry !== null && sources.length < maxSources && secondPassMode !== false && secondPassMode !== "off" )
   {
      const sp = MLRLocateSecondPass( channels, width, height, maps, blindRetry.fit, blindRetry.options, sources,
                                      brightMeasured.map( q => ( { x: q.x, y: q.y, rCore: q.rCore } ) ), -1, context, options,
                                      FitMaps( -1 ) );
      blindRetry.record.secondPass = sp.report;
      blindRetry.record.starlessException = true;
      if ( sp.fit !== null )
      {
         const fit = sp.fit;
         for ( const L of fit.lattices )
            lattices.push( L );
         const accepted = fit.lattices.filter( L => L.accepted );
         if ( accepted.length > 0 )
         {
            const L = accepted[0];
            blindRetry.record.accepted = true;
            blindRetry.record.z = L.z;
            const pred = MLRPredictSource( L, context );
            const offsetSigma = (pred.from === "lattice") ?
                                Math.max( blindRetry.search.factor/4,
                                          0.25*Math.hypot( L.star.x - L.patternCentre.x, L.star.y - L.patternCentre.y ) ) :
                                blindRetry.search.factor/4;
            const src = MLRLocateNewSource( "S" + (sources.length + 1), "lattice", pred.x, pred.y, offsetSigma, accepted, context, {
               centreSeed: "blind", blind: blindRetry.peak, sourceFrom: pred.from, referenceChannel: fit.referenceChannel,
               alpha: fit.alpha, fit,
               note: (pred.x >= -0.5 && pred.y >= -0.5 && pred.x <= width - 0.5 && pred.y <= height - 0.5) ?
                     "no star at this position" : "source outside the image" } );
            sources.push( src );
            MLRLocateAddLattices( work, src.lattices, -1 );
         }
      }
   }

   // M11g (design 7.28, D135, D141): the retry, when no source has an
   // accepted lattice: the first star fits again, at the second disc size
   // when the focal ratio is unknown, and with the bright nebula left out
   function Retry()
   {
      const clock = MLROption( options, "clock", null );
      const Now = () => (typeof clock === "function") ? clock() : NaN;
      const stars = Array.from( setups.keys() ).slice( 0, MLROption( options, "nebulaRetryStars", MLR_NEBULA_RETRY_STARS ) );
      const unknown = !(context.focalRatio > 0);
      const sizeAlt = discSizeRetryOn && unknown;
      const report = { cells: null, share: null, area: null, suggested: false,
                       stars: stars.map( c => ( { x: setups.get( c ).m.x, y: setups.get( c ).m.y } ) ), accepted: false, steps: [] };
      Progress( "retry", 0, 1 );
      if ( nebulaRetryOn )
      {
         const cells = MLRNebulaCells( maps, detection.skyModels, stars.map( c => ( { x: setups.get( c ).m.x, y: setups.get( c ).m.y } ) ),
                                       Object.assign( {}, options || {}, { lengthScale } ) );
         report.share = cells.share;
         if ( cells.share >= MLROption( options, "nebulaMinShare", MLR_NEBULA_MIN_SHARE ) &&
              cells.share <= MLROption( options, "nebulaMaxShare", MLR_NEBULA_MAX_SHARE ) )
         {
            report.cells = cells.share;
            report.area = cells;
         }
      }
      // the null check's fallback (design 7.28): by default the cells are
      // only suggested; nebulaRetryAuto fits with them
      report.suggested = report.area !== null && !nebulaRetryAuto;
      const withCells = (report.area !== null && nebulaRetryAuto) ?
                        MLRExclusionUnion( (context.exclusion !== undefined) ? context.exclusion : null, report.area ) : null;
      // one star fit again, the named options added
      function Try( c, extra, step )
      {
         const setup = setups.get( c );
         const t0 = Now();
         const fit = MLRFitLattice( FitMaps( bright.indexOf( c ) ), Object.assign( {}, setup.fitOptions, extra ) );
         // M11i (D150's fallback, discSkyRetry "harder"): what the third
         // step finds is never accepted; a fit that passes its rule or the
         // rule of 3 is the detection's candidate (discSkyAsk), as the fit
         // itself takes back a second lattice that fails its tests
         if ( step === 3 && !discSkyAuto )
            for ( const L of fit.lattices )
               if ( L.accepted || MLRLocateBandLattice( L ) )
               {
                  L.accepted = false;
                  for ( const pc of (L.perChannel || []) )
                     pc.accepted = false;
                  L.discSkyAsk = true;
               }
         const accepted = fit.lattices.some( L => L.accepted );
         const z = (fit.lattices.length > 0) ? fit.lattices[0].z : NaN;
         const entry = { star: { x: setup.m.x, y: setup.m.y }, step, cells: (extra.exclusion !== undefined) ? report.cells : null,
                         discPerK: (extra.focalRatio !== undefined) ? MLR_DISC_PER_K_ALT :
                                   (unknown ? MLR_FIT_DISC_PER_K : 1/(2*context.focalRatio)),
                         z, accepted, seconds: (Now() - t0)/1000 };
         // M11i (D149): the third step's fits carry their step, their rule
         // and the score over the turned null; a fit between the rules of 3
         // and 8 is the detection's candidate (discSkyBand)
         if ( step === 3 )
         {
            const L0 = (fit.lattices.length > 0) ? fit.lattices[0] : null;
            entry.discSky = true;
            entry.ratio = (L0 !== null) ? L0.score/Math.max( L0.nullScore, 1e-30 ) : NaN;
            for ( const L of fit.lattices )
            {
               L.retryStep = 3;
               L.nullRatioRule = extra.nullRatio;
            }
            if ( L0 !== null && !L0.accepted && (L0.discSkyAsk === true || MLRLocateBandLattice( L0 )) )
               L0.discSkyBand = true;
         }
         report.steps.push( entry );
         if ( !accepted )
            for ( const L of fit.lattices )
               lattices.push( L );
         return { c, fit, extra, accepted, z, entry };
      }
      // the accepted fit goes the way an accepted star fit goes, and every
      // later fit of the detection uses its options. M11k (D172): a fit
      // that the rule of design 7.7 refuses is a step that accepted nothing:
      // its options are taken back and null is returned (the retry goes on)
      function Done( r )
      {
         const extra = r.extra;
         const named = {};
         const exclusionBefore = context.exclusion;
         const fitOptionsBefore = context.fitOptions;
         if ( extra.exclusion !== undefined )
         {
            context.exclusion = extra.exclusion;
            named.exclusion = extra.exclusion;
         }
         if ( extra.focalRatio !== undefined )
         {
            named.focalRatio = extra.focalRatio;
            named.discSizeAssumed = extra.discSizeAssumed;
         }
         context.fitOptions = Object.assign( {}, context.fitOptions || {}, named );
         for ( const L of r.fit.lattices )
            lattices.push( L );
         MLRLocateLearnVanes( context, r.fit );
         const setup = setups.get( r.c );
         const record = { kind: "retry", x: setup.m.x, y: setup.m.y, accepted: false, z: r.z,
                          retry: report.steps[report.steps.length - 1] };
         candidates.push( record );
         StarFitDone( starFits.indexOf( r.c ), r.c, setup, r.fit, record );
         if ( record.refused === "noSource" )
         {
            if ( exclusionBefore === undefined )
               delete context.exclusion;
            else
               context.exclusion = exclusionBefore;
            context.fitOptions = fitOptionsBefore;
            r.entry.accepted = false;
            r.entry.refused = "noSource";
            return null;
         }
         report.accepted = sources.length > 0;
         return report;
      }
      const alt = { focalRatio: 1/(2*MLR_DISC_PER_K_ALT), discSizeAssumed: MLR_DISC_PER_K_ALT };
      for ( const c of stars )
      {
         if ( sizeAlt && !sizeSearches.some( q => q.star.x === setups.get( c ).m.x && q.star.y === setups.get( c ).m.y ) )
         {
            const r = Try( c, alt, 1 );
            const done = r.accepted ? Done( r ) : null;
            if ( done !== null )
               return done;
         }
         if ( withCells !== null )
         {
            const a = Try( c, { exclusion: withCells }, 2 );
            const b = sizeAlt ? Try( c, Object.assign( { exclusion: withCells }, alt ), 2 ) : null;
            let best = a.accepted ? a : null;
            if ( b !== null && b.accepted && (best === null || b.z > best.z) )
               best = b;
            const done = (best !== null) ? Done( best ) : null;
            if ( done !== null )
               return done;
         }
      }
      // M11i (design 7.29, D149, D150): the third step, after the first two
      // accepted nothing for every star: each star fitted again with a sky
      // under each reflection, the exclusion in force (the drawn areas, and
      // the cells where the retry fits with them), accepted at a score of
      // discSkyNullRatio times the turned null; by itself only up to an
      // estimated discSkyMaxSeconds per star, else with secondPass "force".
      // D150's fallback ("harder", the default): only with secondPass
      // "force", whatever its estimate, and nothing it finds is accepted
      if ( discSkyRetryOn )
      {
         const nullRatio = MLROption( options, "discSkyNullRatio", MLR_DISC_SKY_NULL_RATIO );
         // one lattice a fit (the build's choice; the design is silent): on
         // M11g's nebula scene the fit's second lattice, under the freer
         // sky, is the same pattern again 37 px off (K 622.15 beside 592.12
         // and the truth's 595) and passes the rule of 8 (8.37 times). The
         // first lattice does not depend on it
         const sky = { discSky: true, nullRatio, maxLattices: 1 };
         if ( withCells !== null )
            sky.exclusion = withCells;
         // M11s (design 7.36, D249): each star's figure from the scan work of
         // its first fit of this search; the limit is read against the
         // largest, the line quotes their sum ("frame": one figure for
         // every star, as M11i)
         const costModel = MLROption( options, "costModel", "work" );
         const perBlock = MLROption( options, "discSkyTimePerBlock", MLR_DISC_SKY_T_FIT );
         let estimate = 0;
         let sum = 0;
         if ( costModel === "frame" )
         {
            estimate = MLRDiscSkyStepCost( width, height, maps.factor, sizeAlt ? 2 : 1, perBlock ).seconds;
            sum = estimate*stars.length;
         }
         else
            for ( const c of stars )
            {
               const w = firstWork.has( c ) ? firstWork.get( c ) : null;
               const cost = MLRDiscSkyStepCost( width, height, maps.factor, sizeAlt ? 2 : 1, perBlock,
                                                (w !== null && w !== undefined) ? w.scan : null, costModel );
               estimate = Math.max( estimate, cost.seconds );
               sum += cost.seconds;
            }
         const max = MLROption( options, "discSkyMaxSeconds", MLR_DISC_SKY_MAX_SECONDS );
         const forced = MLROption( options, "secondPass", "auto" ) === "force";
         report.discSky = { ran: false, estimate, max, nullRatio, accepted: false, band: null, ask: !discSkyAuto };
         if ( discSkyAuto ? !(estimate <= max) && !forced : !forced )
            report.skipped = { seconds: sum, max, ask: !discSkyAuto };
         else
         {
            report.discSky.ran = true;
            Progress( "retrySky", 0, stars.length );
            let k = 0;
            for ( const c of stars )
            {
               Progress( "retrySky", k++, stars.length );
               const a = Try( c, sky, 3 );
               const b = sizeAlt ? Try( c, Object.assign( {}, sky, alt ), 3 ) : null;
               for ( const r of [ a, b ] )
               {
                  const L = (r !== null && r.fit.lattices.length > 0) ? r.fit.lattices[0] : null;
                  if ( L !== null && L.discSkyBand === true && (report.discSky.band === null || L.z > report.discSky.band.z) )
                     report.discSky.band = { star: { x: L.star.x, y: L.star.y }, K: L.K, z: L.z, ratio: r.entry.ratio,
                                             discRadius: L.discRadius, centre: { x: L.patternCentre.x, y: L.patternCentre.y } };
               }
               let best = a.accepted ? a : null;
               if ( b !== null && b.accepted && (best === null || b.z > best.z) )
                  best = b;
               const done = (best !== null) ? Done( best ) : null;
               if ( done !== null )
               {
                  report.discSky.accepted = sources.length > 0;
                  return done;
               }
            }
         }
      }
      return report;
   }
   // (it runs only when it has a step to try: the automatic area, the
   // second disc size with the focal ratio unknown, or, M11i, the third
   // step)
   let retry = null;
   if ( sources.length === 0 && (nebulaRetryOn || (discSizeRetryOn && !(context.focalRatio > 0)) || discSkyRetryOn) &&
        setups.size > 0 )
      retry = Retry();

   // joint pass (design 7.7 step 6): each source refitted from its lattice
   // with the others subtracted
   if ( sources.length >= 2 )
      for ( let k = 0; k < sources.length; ++k )
      {
         Progress( "joint", k, sources.length );
         const src = sources[k];
         MLRLocateAddLattices( work, src.lattices, +1 );   // put its own light back
         const L = src.lattices[0];
         const own = (src.candidate !== undefined) ? bright.indexOf( src.candidate ) : -1;
         const refit = MLRFitLattice( FitMaps( own ), MLRLocateFitOptions( context, Object.assign( {
            star: { x: L.star.x, y: L.star.y, rCore: src.rCore }, initial: L, maxLattices: 1,
            maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS, referenceChannel: src.referenceChannel,
            fitSource: src.method === "lattice", source: { x: L.star.x, y: L.star.y },
            sourceBound: MLRAssociationRadius( L.patternCentre, L.K, context.sensorCentre, lengthScale, 0, context.tiltBound ),
            maskStreaks: src.method !== "lattice" },
            // D345: the rule of the star's own fit
            (jointFollows && src.candidate !== undefined && setups.has( src.candidate ) &&
             setups.get( src.candidate ).fitOptions.monoFollowsLattice === true) ? { monoFollowsLattice: true } : {} ) ) );
         const R = refit.lattices[0];
         if ( R !== undefined && R.accepted )
         {
            R.id = L.id;
            R.alias = L.alias;
            src.lattices[0] = R;
            lattices.push( R );
            src.patternCentre = { x: R.patternCentre.x, y: R.patternCentre.y, sigma: src.patternCentre.sigma };
            if ( src.method === "lattice" )
            {
               const pred = MLRPredictSource( R, context );
               src.x = pred.x;
               src.y = pred.y;
            }
            src.offset = { x: src.patternCentre.x - src.x, y: src.patternCentre.y - src.y };
            src.joint = true;
         }
         MLRLocateAddLattices( work, src.lattices, -1 );
      }

   // M11k (D172): a refused pattern found again without a star: a lattice
   // that a later stage (the edge stage, the blind search: no star fit)
   // accepted with K within 10 % of the refused one's. (Its pattern centre
   // is not compared: the blind search's fit of faintSource lands one
   // lattice step away.)
   // The refused lattices carry it too (L.noSource.confirmedBy): [Remove
   // anyway] does not offer a pattern that is removed already.
   for ( const info of noSource )
   {
      const after = noSourceAfter.get( info );
      for ( const src of sources.slice( after.count ) )
         for ( const L of src.lattices )
            if ( info.confirmedBy === null && (src.centreSeed === "edge" || src.centreSeed === "blind") && L.accepted &&
                 Math.abs( L.K/info.K - 1 ) <= MLR_LOCATE_NO_SOURCE_SAME_K )
               info.confirmedBy = { source: src.id, lattice: L.id, K: L.K, z: L.z };
      if ( info.confirmedBy !== null )
         for ( const L of after.lattices )
            L.noSource.confirmedBy = info.confirmedBy;
   }

   // sky models of the image without the accepted lattices, for the
   // removal floor
   const skyModels = MLRLocateSkyModels( work );
   // ghost-only sources are kept only where no accepted source lies within
   // its association radius (its ghost was measured with that source)
   const ghostOnly = ghostSources.filter( g => !sources.some( s =>
      Math.hypot( g.x - s.x, g.y - s.y ) <= MLRAssociationRadius( s.patternCentre, s.lattices[0].K, context.sensorCentre,
                                                                    lengthScale, 0, context.tiltBound ) ) );
   // the residue patches among the bright candidates (M9b): seeds of the
   // halo centre of a source without a star
   const residues = m9b ? brightMeasured.filter( r => r.residue === true ).map( r =>
      ( { x: r.x, y: r.y, r: Math.max( r.patchRadius, r.rCore || 0 ), kind: "candidate" } ) ) : [];
   const out = { sources, lattices, detection, blind, candidates, skyModels, maps, work, context, ghostSources: ghostOnly,
            spikeSearch, spikeCandidates, residues, noSource, noSourceHidden, noSourceTested,
            // the bright stars whose halos the fits removed (M9b: the
            // held-geometry refit removes them the same way)
            haloStars: (haloModels.length > 0) ? brightMeasured.map( m => ( { x: m.x, y: m.y, rCore: m.rCore } ) ) : [] };
   // M11g (design 7.28): the areas the lattices were found with, and the
   // retry's report (present only when they exist)
   if ( context.exclusion !== undefined )
      out.exclusion = context.exclusion;
   if ( retry !== null )
      out.retry = retry;
   // D339: what the search by edges saw about each star
   if ( edgeSearches.length > 0 )
      out.edgeSearch = edgeSearches;
   if ( sizeSearches.length > 0 )
      out.sizeSearch = sizeSearches;
   // M11s (D250): the model of the time estimates, for [Search harder]'s line
   out.costModel = MLROption( options, "costModel", "work" );
   return out;
}

#endif   // __MLRSourceLocate_js

// ----------------------------------------------------------------------------
// EOF MLRSourceLocate.js - Released 2027-01-01
