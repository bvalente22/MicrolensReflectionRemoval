// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRDetect.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.17
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Bright-star candidates of design section 7.3 (milestone M7):
 *
 *    result = MLRDetectBrightStars( maps, options )
 *
 * Local maxima of the block-mean map (the channels summed, the sky model of
 * each channel subtracted) above detectK x sigma, with a concentration above
 * 3, ranked by saturated area, then by peak. The candidates are seeds for
 * MLRMeasureStar() and for the star association of design section 7.7; they
 * are not star centres.
 *
 * Choices made where section 7.3 leaves room (reported with M7):
 *
 * - sigma is the robust scatter (1.4826 MAD) of the sky-subtracted summed
 *   mean map over the frame, so a nebula raises the threshold rather than
 *   adding candidates.
 * - Concentration is the peak over the median of the map on a ring about
 *   it, taken as the largest over rings of 2, 4, 8 and 16 blocks (a
 *   saturated star is flat out to its saturation radius, and a replaced core
 *   is a dark patch inside a bright rim, so a single ring radius cannot serve
 *   both a field star and a bright star). A ring median at or below sigma
 *   counts as sigma.
 * - Non-maximum suppression: a maximum within nmsRadius (16 blocks, at least
 *   64 full-resolution pixels divided by lengthScale) of a higher one is
 *   dropped, so a saturated plateau or the bright rim of a replaced core
 *   gives one candidate.
 * - Saturated area is the pixel count of the saturated blob (MLRStarCore())
 *   grown from the saturated pixel nearest the candidate within its block
 *   neighbourhood, when the full-resolution channels are given.
 * - flux is the sum of the sky-subtracted summed map within 6 blocks of the
 *   peak, in full-resolution pixel units (a lower bound for a saturated
 *   star).
 * - A candidate within one block of the frame border is flagged atBorder: it
 *   may be the edge of a star outside the image (design 7.7 step 4), and it
 *   is never used as a star centre.
 *
 * Coordinates: full-resolution pixels, centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRDetect_js
#define __MLRDetect_js

#include "MLRNumerics.js"
#include "MLRMaps.js"
#include "MLRLocal.js"

#define MLR_DETECT_K                50
#define MLR_DETECT_CONCENTRATION    3
#define MLR_DETECT_MAX_CANDIDATES   12
#define MLR_DETECT_NMS_BLOCKS       16
#define MLR_DETECT_NMS_MIN_PX       64       // full-resolution px of a real frame (divided by lengthScale)
#define MLR_DETECT_FLUX_BLOCKS      6

/*
 * Median of a map on the ring of radius r (blocks, width 1) about (i, j);
 * NaN when the ring leaves the map entirely.
 */
function MLRDetectRingMedian( map, width, height, i, j, r )
{
   const values = [];
   const r0 = r - 0.5;
   const r1 = r + 0.5;
   const R = Math.ceil( r1 );
   for ( let dj = -R; dj <= R; ++dj )
   {
      const jj = j + dj;
      if ( jj < 0 || jj >= height )
         continue;
      for ( let di = -R; di <= R; ++di )
      {
         const ii = i + di;
         if ( ii < 0 || ii >= width )
            continue;
         const d = Math.sqrt( di*di + dj*dj );
         if ( d >= r0 && d < r1 )
            values.push( map[jj*width + ii] );
      }
   }
   return (values.length > 0) ? MLRMedian( values ) : NaN;
}

/*
 * Bright-star candidates (see the file header).
 *
 * maps: MLRMaps (mean and suppressed maps).
 * options:
 *    channels      full-resolution channels (array-likes), for the
 *                  saturated area; without them every area is 0
 *    levels        per-channel saturation levels (MLRSaturationLevels())
 *    skyModels     per-channel MLRFitSkyModel() results (fitted here)
 *    detectK (50), minConcentration (3), maxCandidates (12),
 *    nmsRadius (full-resolution px), lengthScale (1)
 * Returns { candidates: [ { x, y, i, j, peak, z, concentration,
 *           saturatedArea, flux, atBorder } ], sigma, skyModels, levels,
 *           brightest (M11g: the largest-flux candidate of all found, not
 *           at the border, or null) }.
 */
function MLRDetectBrightStars( maps, options )
{
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const n = w*h;
   const nc = maps.channels;
   const detectK = MLROption( options, "detectK", MLR_DETECT_K );
   const minConcentration = MLROption( options, "minConcentration", MLR_DETECT_CONCENTRATION );
   const maxCandidates = MLROption( options, "maxCandidates", MLR_DETECT_MAX_CANDIDATES );
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const nmsRadius = MLROption( options, "nmsRadius",
                                Math.max( MLR_DETECT_NMS_BLOCKS*f, MLR_DETECT_NMS_MIN_PX/lengthScale ) );
   const channels = MLROption( options, "channels", null );

   // the summed, sky-subtracted mean map
   let skyModels = MLROption( options, "skyModels", null );
   if ( skyModels === null )
   {
      skyModels = [];
      for ( let c = 0; c < nc; ++c )
         skyModels.push( MLRFitSkyModel( (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c], w, h, {
            factor: f, fullWidth: maps.fullWidth, fullHeight: maps.fullHeight,
            mask: (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[c] : null,
            sigmaMap: (maps.sigma !== null && maps.sigma !== undefined) ? maps.sigma[c] : null,
            meanMap: maps.mean[c] } ) );
   }
   const S = new Float64Array( n );
   const skyMaps = [];
   for ( let c = 0; c < nc; ++c )
   {
      MLRHeartbeat();
      const sky = MLRRenderSkyModel( skyModels[c], f );
      skyMaps.push( sky );
      const m = maps.mean[c];
      for ( let q = 0; q < n; ++q )
         S[q] += m[q] - sky[q];
   }
   const sigma = MLRMADSigma( S );
   const threshold = detectK*sigma;

   // local maxima above the threshold, with their concentration
   const found = [];
   for ( let j = 0; j < h; ++j )
   {
      MLRHeartbeat();
      for ( let i = 0; i < w; ++i )
      {
         const q = j*w + i;
         const v = S[q];
         if ( !(v > threshold) )
            continue;
         let isMax = true;
         for ( let dj = -1; dj <= 1 && isMax; ++dj )
            for ( let di = -1; di <= 1; ++di )
            {
               const ii = i + di;
               const jj = j + dj;
               if ( (di === 0 && dj === 0) || ii < 0 || jj < 0 || ii >= w || jj >= h )
                  continue;
               const u = S[jj*w + ii];
               // ties go to the first pixel in raster order
               if ( u > v || (u === v && jj*w + ii < q) )
               {
                  isMax = false;
                  break;
               }
            }
         if ( !isMax )
            continue;
         let concentration = 0;
         for ( const r of [ 2, 4, 8, 16 ] )
         {
            const med = MLRDetectRingMedian( S, w, h, i, j, r );
            if ( med === med )
               concentration = Math.max( concentration, v/Math.max( med, sigma ) );
         }
         if ( !(concentration >= minConcentration) )
            continue;
         found.push( { i, j, q, peak: v, concentration } );
      }
   }

   // non-maximum suppression, strongest first
   found.sort( ( a, b ) => (b.peak - a.peak) || (a.q - b.q) );
   const kept = [];
   const r2 = (nmsRadius/f)*(nmsRadius/f);
   for ( const c of found )
   {
      let near = false;
      for ( const k of kept )
         if ( (c.i - k.i)*(c.i - k.i) + (c.j - k.j)*(c.j - k.j) <= r2 )
         {
            near = true;
            break;
         }
      if ( !near )
         kept.push( c );
   }

   // saturated area and border flag, then the ranking
   let levels = MLROption( options, "levels", null );
   if ( channels !== null && levels === null )
      levels = MLRSaturationLevels( channels, options ).levels;
   const candidates = [];
   for ( const c of kept )
   {
      const x = MLRBlockCentre( c.i, f, maps.fullWidth );
      const y = MLRBlockCentre( c.j, f, maps.fullHeight );
      let flux = 0;
      const fluxPerChannel = new Float64Array( nc );
      const R = MLR_DETECT_FLUX_BLOCKS;
      for ( let jj = Math.max( 0, c.j - R ); jj <= Math.min( h - 1, c.j + R ); ++jj )
         for ( let ii = Math.max( 0, c.i - R ); ii <= Math.min( w - 1, c.i + R ); ++ii )
            if ( (ii - c.i)*(ii - c.i) + (jj - c.j)*(jj - c.j) <= R*R )
            {
               const q = jj*w + ii;
               flux += S[q];
               // per channel (M9: the flux check of design 7.7 step 3 uses
               // the reference channel)
               for ( let ch = 0; ch < nc; ++ch )
                  fluxPerChannel[ch] += maps.mean[ch][q] - skyMaps[ch][q];
            }
      flux *= f*f;
      for ( let ch = 0; ch < nc; ++ch )
         fluxPerChannel[ch] *= f*f;
      let area = 0;
      if ( channels !== null )
      {
         const core = MLRStarCore( channels, maps.fullWidth, maps.fullHeight, x, y, levels,
                                   { searchRadius: 2*f + 2 } );
         area = core.pixelCount;
      }
      candidates.push( {
         x, y, i: c.i, j: c.j, peak: c.peak, z: (sigma > 0) ? c.peak/sigma : Infinity,
         concentration: c.concentration, saturatedArea: area, flux, fluxPerChannel,
         atBorder: c.i < 1 || c.j < 1 || c.i > w - 2 || c.j > h - 2
      } );
   }
   // M11g (design 7.28, D138): the largest-flux candidate not at the
   // border, before the cap (the same object when it is kept)
   let brightest = null;
   for ( const c of candidates )
      if ( !c.atBorder && (brightest === null || c.flux > brightest.flux) )
         brightest = c;
   candidates.sort( ( a, b ) => (b.saturatedArea - a.saturatedArea) || (b.peak - a.peak) || (a.j - b.j) || (a.i - b.i) );
   return { candidates: candidates.slice( 0, maxCandidates ), sigma, skyModels, levels, brightest };
}

#endif   // __MLRDetect_js

// ----------------------------------------------------------------------------
// EOF MLRDetect.js - Released 2026-12-29
