// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMetrics.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.37
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Scores of a removal against a synthetic scene (design section 9.2):
 *
 *    residual artifact energy   ||out - clean|| / ||artifact||: 0 for a
 *                               perfect removal, 1 for none
 *    field-star flux change     aperture flux in out over aperture flux in
 *                               clean, minus 1, for the stars inside the
 *                               pattern; the median is the score
 *    nebula gain                least-squares slope of (out - clean + nebula)
 *                               on nebula: 1 when the nebula is kept
 *    null test                  out identical to the input (within a
 *                               tolerance) and no component accepted
 *    parameter errors           radius and centre (px), amplitude and spacing
 *                               (relative)
 *
 * Images are one Float32Array (any array-like) per channel, or a single
 * array for one channel; all of a call's images have the same layout. A
 * mask, where given, is an array-like of the frame with nonzero = included.
 *
 * MLRScoreRemoval() applies them to a scene from MLRSynthetic.js, read as a
 * plain object (this file does not include MLRSynthetic.js).
 *
 * Choices where section 9.2 leaves room (reported with M4):
 *
 * - Flux change compares out with clean, not with the nominal star flux, so
 *   the noise and the neighbours cancel: an unchanged star scores exactly 0.
 *   Aperture radius max( 3, 2 FWHM ); background is the median of the
 *   annulus from the aperture radius + 2 to + 6 px, measured in each image.
 * - Nebula gain is computed inside the pattern support (where a removal acts)
 *   and where the nebula is positive; elsewhere an untouched image would pull
 *   it to 1 trivially. With no pattern (null scene) the whole frame is used.
 * - The null test is bit-exact by default (tolerance 0).
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRMetrics_js
#define __MLRMetrics_js

#include "MLRNumerics.js"

#define MLR_METRIC_APERTURE_FWHM       2        // aperture radius, in FWHM
#define MLR_METRIC_APERTURE_MIN        3        // px
#define MLR_METRIC_ANNULUS_GAP         2        // px beyond the aperture
#define MLR_METRIC_ANNULUS_WIDTH       4        // px
#define MLR_METRIC_MIN_ANNULUS_PIXELS  8

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/*
 * A list of channel arrays from one array (one channel) or a list.
 */
function MLRMetricChannels( images )
{
   if ( images === null || images === undefined )
      throw new Error( "MLRMetrics: an image is required" );
   if ( images.length > 0 && typeof images[0] === "object" )
      return images;
   return [ images ];
}

/*
 * Throws unless every list has the same number of channels and pixels.
 */
function MLRMetricCheckShapes( lists, mask )
{
   const nc = lists[0].length;
   const n = lists[0][0].length;
   for ( const list of lists )
   {
      if ( list.length !== nc )
         throw new Error( "MLRMetrics: the images have different channel counts" );
      for ( const img of list )
         if ( img.length !== n )
            throw new Error( "MLRMetrics: the images have different sizes" );
   }
   if ( mask !== null && mask !== undefined && mask.length !== n )
      throw new Error( "MLRMetrics: the mask does not match the image size" );
   return { nc, n };
}

// ----------------------------------------------------------------------------
// Residual artifact energy
// ----------------------------------------------------------------------------

/*
 * ||out - clean|| / ||artifact|| over all channels (and per channel), within
 * options.mask. NaN when the artifact has no energy (a null scene).
 * Returns { ratio, perChannel: Float64Array, residualNorm, artifactNorm }.
 */
function MLRResidualArtifactEnergy( out, clean, artifact, options )
{
   const o = MLRMetricChannels( out );
   const c = MLRMetricChannels( clean );
   const a = MLRMetricChannels( artifact );
   const mask = MLROption( options, "mask", null );
   const { nc, n } = MLRMetricCheckShapes( [ o, c, a ], mask );
   const perChannel = new Float64Array( nc );
   let rss = 0;
   let ass = 0;
   for ( let ch = 0; ch < nc; ++ch )
   {
      let r = 0;
      let s = 0;
      const oc = o[ch];
      const cc = c[ch];
      const ac = a[ch];
      for ( let k = 0; k < n; ++k )
      {
         if ( mask !== null && !mask[k] )
            continue;
         const d = oc[k] - cc[k];
         r += d*d;
         s += ac[k]*ac[k];
      }
      perChannel[ch] = (s > 0) ? Math.sqrt( r/s ) : NaN;
      rss += r;
      ass += s;
   }
   return {
      ratio: (ass > 0) ? Math.sqrt( rss/ass ) : NaN,
      perChannel,
      residualNorm: Math.sqrt( rss ),
      artifactNorm: Math.sqrt( ass )
   };
}

/*
 * Residual lattice energy of design section 9.2 (added in M6, for the
 * lattice-only removal): ||out - cleanWithGhost|| / ||lattice||, where
 * cleanWithGhost = composite - latticeArtifact keeps the zero-order discs
 * that a lattice-only removal must leave. scene: from MLRSynthetic.js, with
 * latticeArtifact[]. options.mask as in MLRResidualArtifactEnergy().
 * Returns { ratio, perChannel, residualNorm, latticeNorm }.
 */
function MLRResidualLatticeEnergy( out, scene, options )
{
   const o = MLRMetricChannels( out );
   const mask = MLROption( options, "mask", null );
   const nc = scene.channelCount;
   const perChannel = new Float64Array( nc );
   let rss = 0;
   let lss = 0;
   for ( let c = 0; c < nc; ++c )
   {
      const co = scene.composite[c];
      const la = scene.latticeArtifact[c];
      const oc = o[c];
      let r = 0;
      let s = 0;
      for ( let k = 0; k < co.length; ++k )
      {
         if ( mask !== null && !mask[k] )
            continue;
         const d = oc[k] - (co[k] - la[k]);
         r += d*d;
         s += la[k]*la[k];
      }
      perChannel[c] = (s > 0) ? Math.sqrt( r/s ) : NaN;
      rss += r;
      lss += s;
   }
   return { ratio: (lss > 0) ? Math.sqrt( rss/lss ) : NaN, perChannel, residualNorm: Math.sqrt( rss ),
            latticeNorm: Math.sqrt( lss ) };
}

// ----------------------------------------------------------------------------
// Field-star flux change
// ----------------------------------------------------------------------------

/*
 * Background-subtracted aperture flux of one channel about (x, y): the sum
 * over pixels within rAp of (I - median of the annulus [rIn, rOut]). NaN
 * when the aperture leaves the frame or the annulus has too few pixels.
 */
function MLRMetricApertureFlux( img, width, height, x, y, rAp, rIn, rOut )
{
   if ( x - rAp < 0 || y - rAp < 0 || x + rAp > width - 1 || y + rAp > height - 1 )
      return NaN;
   const ring = [];
   const x0 = Math.max( 0, Math.ceil( x - rOut ) );
   const x1 = Math.min( width - 1, Math.floor( x + rOut ) );
   const y0 = Math.max( 0, Math.ceil( y - rOut ) );
   const y1 = Math.min( height - 1, Math.floor( y + rOut ) );
   let sum = 0;
   let count = 0;
   for ( let j = y0; j <= y1; ++j )
      for ( let i = x0; i <= x1; ++i )
      {
         const r2 = (i - x)*(i - x) + (j - y)*(j - y);
         const v = img[j*width + i];
         if ( r2 <= rAp*rAp )
         {
            sum += v;
            ++count;
         }
         else if ( r2 >= rIn*rIn && r2 <= rOut*rOut )
            ring.push( v );
      }
   if ( ring.length < MLR_METRIC_MIN_ANNULUS_PIXELS )
      return NaN;
   return sum - count*MLRMedian( ring );
}

/*
 * Flux change of field stars: for every star (and channel), aperture flux in
 * out over aperture flux in clean, minus 1.
 *
 * stars: [ { x, y, fwhm, inPattern } ] (scene.truth.fieldStars).
 * options: inPatternOnly (true), apertureRadius (max( 3, 2 FWHM )),
 *          channels (all; a list of channel indices).
 * Returns { median, count, values: Float64Array, stars: [ { index, channel,
 * change } ] }; median is NaN when no star qualifies.
 */
function MLRFieldStarFluxChange( out, clean, width, height, stars, options )
{
   const o = MLRMetricChannels( out );
   const c = MLRMetricChannels( clean );
   const { nc } = MLRMetricCheckShapes( [ o, c ], null );
   const inPatternOnly = MLROption( options, "inPatternOnly", true );
   const apertureOption = MLROption( options, "apertureRadius", 0 );
   let channels = MLROption( options, "channels", null );
   if ( channels === null )
   {
      channels = [];
      for ( let ch = 0; ch < nc; ++ch )
         channels.push( ch );
   }
   const list = [];
   for ( let s = 0; s < stars.length; ++s )
   {
      const st = stars[s];
      if ( inPatternOnly && !st.inPattern )
         continue;
      const rAp = (apertureOption > 0) ? apertureOption :
                  Math.max( MLR_METRIC_APERTURE_MIN, MLR_METRIC_APERTURE_FWHM*((st.fwhm > 0) ? st.fwhm : 1) );
      const rIn = rAp + MLR_METRIC_ANNULUS_GAP;
      const rOut = rIn + MLR_METRIC_ANNULUS_WIDTH;
      for ( const ch of channels )
      {
         const fc = MLRMetricApertureFlux( c[ch], width, height, st.x, st.y, rAp, rIn, rOut );
         if ( !(fc > 0) )
            continue;
         const fo = MLRMetricApertureFlux( o[ch], width, height, st.x, st.y, rAp, rIn, rOut );
         if ( fo !== fo )
            continue;
         list.push( { index: s, channel: ch, change: fo/fc - 1 } );
      }
   }
   const values = new Float64Array( list.length );
   for ( let k = 0; k < list.length; ++k )
      values[k] = list[k].change;
   return {
      median: (values.length > 0) ? MLRMedian( values ) : NaN,
      count: values.length,
      values,
      stars: list
   };
}

// ----------------------------------------------------------------------------
// Nebula gain
// ----------------------------------------------------------------------------

/*
 * Gain of the nebula through a removal: Sum (out - clean + nebula) nebula /
 * Sum nebula^2 over the pixels where nebula > options.minNebula (0) within
 * options.mask, all channels together and per channel. 1 exactly for
 * out = clean. Returns { gain, perChannel: Float64Array, count }; NaN where
 * no pixel qualifies.
 */
function MLRNebulaGain( out, clean, nebula, options )
{
   const o = MLRMetricChannels( out );
   const c = MLRMetricChannels( clean );
   const b = MLRMetricChannels( nebula );
   const mask = MLROption( options, "mask", null );
   const minNebula = MLROption( options, "minNebula", 0 );
   const { nc, n } = MLRMetricCheckShapes( [ o, c, b ], mask );
   const perChannel = new Float64Array( nc );
   let num = 0;
   let den = 0;
   let count = 0;
   for ( let ch = 0; ch < nc; ++ch )
   {
      let p = 0;
      let q = 0;
      for ( let k = 0; k < n; ++k )
      {
         const v = b[ch][k];
         if ( !(v > minNebula) || (mask !== null && !mask[k]) )
            continue;
         p += (o[ch][k] - c[ch][k] + v)*v;
         q += v*v;
         ++count;
      }
      perChannel[ch] = (q > 0) ? p/q : NaN;
      num += p;
      den += q;
   }
   return { gain: (den > 0) ? num/den : NaN, perChannel, count };
}

// ----------------------------------------------------------------------------
// Null test
// ----------------------------------------------------------------------------

/*
 * Null test: out against the input it was computed from.
 *
 * options: tolerance (0: bit-identical), accepted (a number, or a list of
 *          components whose accepted === true are counted).
 * Returns { unchanged, changedPixels, maxAbsChange, acceptedCount, passed }.
 */
function MLRNullTestUnchanged( out, input, options )
{
   const o = MLRMetricChannels( out );
   const i = MLRMetricChannels( input );
   const { nc, n } = MLRMetricCheckShapes( [ o, i ], null );
   const tolerance = MLROption( options, "tolerance", 0 );
   let changed = 0;
   let maxAbs = 0;
   for ( let ch = 0; ch < nc; ++ch )
      for ( let k = 0; k < n; ++k )
      {
         const d = Math.abs( o[ch][k] - i[ch][k] );
         if ( d > tolerance || d !== d )
            ++changed;
         if ( d > maxAbs || d !== d )
            maxAbs = d;
      }
   const accepted = MLROption( options, "accepted", 0 );
   let acceptedCount = 0;
   if ( typeof accepted === "number" )
      acceptedCount = accepted;
   else
      for ( const comp of accepted )
         if ( comp !== null && comp.accepted === true )
            ++acceptedCount;
   return {
      unchanged: changed === 0,
      changedPixels: changed,
      maxAbsChange: maxAbs,
      acceptedCount,
      passed: changed === 0 && acceptedCount === 0
   };
}

// ----------------------------------------------------------------------------
// Parameter errors and targets
// ----------------------------------------------------------------------------

/*
 * Errors of fitted parameters against the truth. Both are plain objects with
 * any of R0 (px), x and y (disc centre, px), amplitude, S (px); see
 * MLRSyntheticParameterTruth(). Returns { radius: |dR0| (px), centre: |dc|
 * (px), amplitude: |A/A_true - 1|, spacing: |S/S_true - 1| }, NaN where
 * either side lacks the value.
 */
function MLRParameterErrors( estimate, truth )
{
   function Has( o, name )
   {
      return o !== null && o !== undefined && typeof o[name] === "number" && o[name] === o[name];
   }
   return {
      radius: (Has( estimate, "R0" ) && Has( truth, "R0" )) ? Math.abs( estimate.R0 - truth.R0 ) : NaN,
      centre: (Has( estimate, "x" ) && Has( estimate, "y" ) && Has( truth, "x" ) && Has( truth, "y" )) ?
              Math.hypot( estimate.x - truth.x, estimate.y - truth.y ) : NaN,
      amplitude: (Has( estimate, "amplitude" ) && Has( truth, "amplitude" ) && truth.amplitude !== 0) ?
                 Math.abs( estimate.amplitude/truth.amplitude - 1 ) : NaN,
      spacing: (Has( estimate, "S" ) && Has( truth, "S" ) && truth.S !== 0) ? Math.abs( estimate.S/truth.S - 1 ) : NaN
   };
}

/*
 * The section 9.2 targets: radiusPx 1, centrePx 1.5, amplitudeRel 0.10,
 * spacingRel 0.01, residualEnergy 0.15 (0.30 in mismatch mode),
 * fieldStarFlux 0.01 (median |change|), nebulaGain 0.02 (|gain - 1|),
 * fieldMapK1 0.05, fieldMapK3 0.20.
 */
function MLRMetricTargets( mismatch )
{
   return {
      radiusPx: 1,
      centrePx: 1.5,
      amplitudeRel: 0.10,
      spacingRel: 0.01,
      residualEnergy: mismatch ? 0.30 : 0.15,
      fieldStarFlux: 0.01,
      nebulaGain: 0.02,
      fieldMapK1: 0.05,
      fieldMapK3: 0.20
   };
}

// ----------------------------------------------------------------------------
// Scene scoring
// ----------------------------------------------------------------------------

/*
 * Applies the image metrics to a removal result out (one array per channel)
 * of a synthetic scene: residual artifact energy, field-star flux change
 * (stars inside the pattern), nebula gain inside the pattern support, and the
 * null test against the composite. options.accepted is passed to the null
 * test. Returns { residualEnergy, fieldStarFlux, nebulaGain, nullTest,
 * targets, meetsTargets }; meetsTargets covers the metrics that are defined
 * for the scene (the null test alone when the artifact is empty).
 */
function MLRScoreRemoval( scene, out, options )
{
   const support = new Uint8Array( scene.width*scene.height );
   let supportCount = 0;
   for ( let c = 0; c < scene.channelCount; ++c )
      for ( let k = 0; k < support.length; ++k )
         if ( scene.artifact[c][k] > 0 && support[k] === 0 )
         {
            support[k] = 1;
            ++supportCount;
         }
   const residualEnergy = MLRResidualArtifactEnergy( out, scene.clean, scene.artifact );
   const fieldStarFlux = MLRFieldStarFluxChange( out, scene.clean, scene.width, scene.height, scene.truth.fieldStars );
   const nebulaGain = (scene.layers !== null) ?
                      MLRNebulaGain( out, scene.clean, scene.layers.nebula, { mask: (supportCount > 0) ? support : null } ) :
                      { gain: NaN, perChannel: new Float64Array( scene.channelCount ), count: 0 };
   const nullTest = MLRNullTestUnchanged( out, scene.composite, { accepted: MLROption( options, "accepted", 0 ) } );
   const mismatch = scene.truth.mismatch !== null && scene.truth.mismatch !== undefined;
   const targets = MLRMetricTargets( mismatch );
   let meets;
   if ( supportCount === 0 )
      meets = nullTest.passed;
   else
   {
      meets = residualEnergy.ratio <= targets.residualEnergy;
      if ( fieldStarFlux.count > 0 )
         meets = meets && Math.abs( fieldStarFlux.median ) <= targets.fieldStarFlux;
      if ( nebulaGain.gain === nebulaGain.gain )
         meets = meets && Math.abs( nebulaGain.gain - 1 ) <= targets.nebulaGain;
   }
   return { residualEnergy, fieldStarFlux, nebulaGain, nullTest, targets, meetsTargets: meets };
}

#endif   // __MLRMetrics_js

// ----------------------------------------------------------------------------
// EOF MLRMetrics.js - Released 2026-12-31
