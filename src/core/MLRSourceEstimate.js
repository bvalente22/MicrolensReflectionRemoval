// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSourceEstimate.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.28
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Source estimation and the image flags of stage 0 (design revision 8,
 * sections 7.1 and 7.7; milestone M9b).
 *
 *    e      = MLRSourceEstimateStar( m, options )        one estimate each:
 *    e      = MLRSourceEstimateSpikes( r, options )      { method, x, y,
 *    e      = MLRSourceEstimateHalo( centre, options )     sigma, bound,
 *    e      = MLRSourceEstimateOffset( cp, offset, o )     note }
 *    e      = MLRSourceEstimateLattice( lattice, o )
 *    e      = MLRSourceEstimateCentre( cp, radius )
 *    chosen = MLRSelectSourceEstimate( estimates, options )
 *    list   = MLRResiduePatches( channels, w, h, options )  star-removal residue
 *    groups = MLRSkyOrientations( subHeaders )               mixed orientations
 *    flags  = MLRImageFlags( input )                         stage 0
 *    d      = MLRSpikeShadowDistance( prior, angles, discs, reach )
 *    r      = MLRSpikeRefineFromPrior( channels, w, h, prior, plan, options )
 *
 * Three positions are kept apart (design 7.7): the pattern centre cp, always
 * fitted from the lattice; the ladder axis xa that the plate map is drawn
 * from; and the source position x*, which only the report, the pattern-
 * offset map and the halo centre of the ghost fit read. Removal never reads
 * x*. Every method that is available gives an estimate with its own 1-sigma
 * uncertainty per axis; the estimate with the smallest one is the source,
 * the others are cross-checks, and estimates are never averaged (their
 * errors are systematic).
 *
 * Lengths that are physical displacements on a real frame (the spike floor
 * 3 px, the halo-centre floor 12 px, the warp 12 px, the template bias 3 px)
 * are divided by options.lengthScale for a resampled (synthetic) image; the
 * star centre's 0.3 px and the clipped core's 1.5 px are measurement
 * precisions in image pixels and are not.
 *
 * Choices made where the design leaves room (reported with M9b):
 *
 * - haloCentreFloor is 12 px (R12 item 2: the halo-centre estimate on the
 *   two starless masters is 11.5 and 11.8 px off the truth with a jackknife
 *   of 2 to 4 px; revision 8's 5 px was provisional).
 * - A residue patch (MLRResiduePatches()) is a block whose first-difference
 *   variance is under a quarter of the image's median block (design 7.1:
 *   "under a quarter of the local sky's pixel variance"), not at saturation,
 *   not at or below the zero level of a registration border, merged into
 *   8-connected groups. The design asks for patches at more than half of the
 *   detected star candidates; detection (local maxima above 50 sigma) does
 *   not see a patch filled with smooth light, so the stage-0 test counts the
 *   patches against the intact star candidates: starless when there are at
 *   least five patches and more patches than intact candidates.
 * - Sky orientation (R14): a sub's orientation is ROTATOR (or ROTATANG) plus
 *   180 degrees for the west pier side, modulo 360; subs within 90 degrees
 *   of a group's first member share it. Without a rotator angle the pier
 *   side alone is used and the result is marked "rotator unknown".
 * - The spike-to-shadow distance is taken over the discs (lattice orders,
 *   the zero order, accepted ghosts) whose shadow line, within the disc,
 *   overlaps the spike's reach (MLR_SPIKE_REACH) along the vane direction.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSourceEstimate_js
#define __MLRSourceEstimate_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMaps.js"
#include "MLRSpikes.js"
#include "MLRRemoval.js"

#define MLR_SE_STAR_SIGMA          0.3      // px: the point-symmetry centre (M5's target)
#define MLR_SE_PLATEAU_SIGMA       1.5      // px: a clipped core's isophote centroid (R10)
#define MLR_SE_SPIKE_FLOOR         3        // px of a real frame (R10: spikes 1.5 to 3.1 px off the core)
#define MLR_SE_SPIKE_WARP          2        // px of a real frame, added when warped
#define MLR_SE_HALO_FLOOR          12       // px of a real frame: haloCentreFloor (R12; revision 8: 5, provisional)
#define MLR_SE_WARP_SIGMA          12       // px of a real frame: warpSigma (R10: 6 and 17 px)
#define MLR_SE_TEMPLATE_BIAS       3        // px of a real frame: templateBias
#define MLR_SE_TILT_REPEAT         0.005    // rad: tiltRepeat (R9's reading of IC2220)
#define MLR_SE_SAME_NIGHT          3        // px of a real frame: an offset saved the same night
#define MLR_SE_CONFIRM_SIGMA       10       // px of a real frame: sourceConfirmSigma
#define MLR_SE_INCONSISTENT        3        // a cross-check further than 3 combined sigmas is inconsistent
#define MLR_SE_PATCH_VARIANCE      0.25     // a residue patch: under a quarter of the median block variance
#define MLR_SE_PATCH_BLOCK         8        // px: the block of the residue scan, at any scale
#define MLR_SE_PATCH_MIN_COUNT     5        // stage 0: at least five patches for "starless"
#define MLR_SE_PATCH_MIN_BLOCKS    2        // ... each of two or more blocks (a star's size; M9b merge)
#define MLR_SE_SPIKE_SEGMENTS      8        // spikes: at least 8 ridge segments ...
#define MLR_SE_SPIKE_ARMS          2        // ... on at least two arms
#define MLR_SE_SPIKE_MOVE          3        // a refined spike crossing moves at most 3 sigma of its prior
#define MLR_SE_FOCUS_JUMP          5        // a focus jump: 5 robust sigmas of the steps

var MLR_SE_INTEGRATION_PROCESSES = [ "ImageIntegration", "DrizzleIntegration", "FastIntegration" ];
var MLR_SE_REGISTRATION_PROCESSES = [ "StarAlignment", "DynamicAlignment", "ImageRegistration", "FastIntegration",
                                      "TrackingAlignment" ];
var MLR_SE_STAR_REMOVAL_PROCESSES = [ "StarXTerminator", "StarNet2", "StarNet" ];
var MLR_SE_NON_RIGID_PROCESSES = [ "DynamicAlignment" ];

// ----------------------------------------------------------------------------
// Estimates (design 7.7 step 5)
// ----------------------------------------------------------------------------

/*
 * A source estimate { method, x, y, sigma, bound, note }.
 */
function MLRSourceEstimateNew( method, x, y, sigma, note, bound )
{
   return { method, x, y, sigma, bound: bound === true, note: note || "", used: false, inconsistent: false,
            rejected: false };
}

/*
 * The star estimate of a measured star (MLRMeasureStar()): its centre, 0.3
 * px; a clipped core (the plateau rule of design 7.3) 1.5 px.
 */
function MLRSourceEstimateStar( m, options )
{
   void options;
   const plateau = m.plateau !== undefined && m.plateau !== null;
   return MLRSourceEstimateNew( "star", m.x, m.y, plateau ? MLR_SE_PLATEAU_SIGMA : MLR_SE_STAR_SIGMA,
                                plateau ? "clipped core (plateau)" : "" );
}

/*
 * The spike estimate of an MLRSpikeRefine() result r: the fit's sigma
 * combined with the floor of 3 px (on this train the spikes sit 1.5 to 3.1
 * px from the core even unwarped, R10) and 2 px more when warped.
 * options: lengthScale (1), warped (false).
 */
function MLRSourceEstimateSpikes( r, options )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const warped = MLROption( options, "warped", false );
   const floor = MLR_SE_SPIKE_FLOOR/ls;
   const warp = warped ? MLR_SE_SPIKE_WARP/ls : 0;
   const fit = (r.sigma > 0) ? r.sigma : 0;
   return MLRSourceEstimateNew( "spikes", r.x, r.y, Math.sqrt( fit*fit + floor*floor + warp*warp ),
                                MLROption( options, "note", "" ) );
}

/*
 * The halo estimate: the centre of the smooth halo (the ghost fit's fitted
 * halo centre, design 7.13 stage A, or MLRHaloCentre() for a star off the
 * frame) combined with haloCentreFloor (12 px, R12).
 * centre: { x, y, sigma } (sigma the fit's profile uncertainty, or 0).
 * options: lengthScale (1), haloCentreFloor (12), note.
 */
function MLRSourceEstimateHalo( centre, options )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const floor = MLROption( options, "haloCentreFloor", MLR_SE_HALO_FLOOR )/ls;
   const fit = (centre.sigma > 0 && centre.sigma < Infinity) ? centre.sigma : 0;
   return MLRSourceEstimateNew( "halo", centre.x, centre.y, Math.sqrt( fit*fit + floor*floor ),
                                MLROption( options, "note", "" ) );
}

/*
 * The offset estimate cp - offset from a saved pattern offset of the filter
 * { x, y, K, sigma, sameNight, scatter, count } (scaled to this lattice's K)
 * or a field-map prediction { x, y, sigma }. Uncertainty: sigma_cp, the
 * offset's own, the repeatability (3 px for an offset saved the same night;
 * the scatter of three or more saved measurements; else tiltRepeat x K) and
 * warpSigma (12 px) when warped.
 * options: lengthScale (1), warped (false), K (the lattice's), cpSigma (0),
 *          predicted ({ x, y, sigma }: a field-map source instead).
 */
function MLRSourceEstimateOffset( cp, offset, options )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const K = MLROption( options, "K", 0 );
   const cpSigma = MLROption( options, "cpSigma", 0 );
   const warped = MLROption( options, "warped", false );
   const predicted = MLROption( options, "predicted", null );
   let x;
   let y;
   let own = 0;
   let repeat = 0;
   let note = "";
   if ( predicted !== null )
   {
      x = predicted.x;
      y = predicted.y;
      own = (predicted.sigma > 0) ? predicted.sigma : 0;
      note = "field map";
   }
   else
   {
      const f = (offset.K > 0 && K > 0) ? K/offset.K : 1;
      x = cp.x - f*offset.x;
      y = cp.y - f*offset.y;
      own = (offset.sigma > 0) ? f*offset.sigma : 0;
      note = "saved pattern offset";
   }
   const src = (predicted !== null) ? predicted : offset;
   if ( src.sameNight === true )
      repeat = MLR_SE_SAME_NIGHT/ls;
   else if ( src.count >= 3 && src.scatter > 0 )
      repeat = src.scatter;
   else
      repeat = MLR_SE_TILT_REPEAT*K;
   const warp = warped ? MLR_SE_WARP_SIGMA/ls : 0;
   return MLRSourceEstimateNew( "offset", x, y, Math.sqrt( cpSigma*cpSigma + own*own + repeat*repeat + warp*warp ), note );
}

/*
 * The lattice estimate: the fitted ladder axis of a lattice whose axis was
 * free (lattice.sourceFitted). Uncertainty (design 7.7 step 5): its profile
 * uncertainty (lattice.axis.sigma, when the fit gives one), templateBias
 * (3 px) times the lever of the outermost detected order 1/( 1.5 M^2 s^2 ),
 * and, while the tilt share f is not known, a quarter of the offset
 * |cp - xa| (the lever is really 1/( ( 1.5 + 0.5 f ) M^2 s^2 ), design 4.7).
 * Returns null when the axis was not free.
 * options: lengthScale (1), warped (false: adds warpSigma).
 */
function MLRSourceEstimateLattice( lattice, options )
{
   if ( lattice === null || lattice === undefined || !lattice.sourceFitted || lattice.star === undefined )
      return null;
   const ls = MLROption( options, "lengthScale", 1 );
   const warped = MLROption( options, "warped", false );
   // the outermost detected order: the largest m^2 + n^2 of a class at 3 sigma
   let M2 = 1;
   const classes = MLROrderClasses( lattice.maxOrder );
   for ( let j = 0; j < classes.length && j < lattice.amplitudes.length; ++j )
      if ( lattice.amplitudes[j] > 0 && lattice.amplitudes[j] >= 3*lattice.sigma[j] )
      {
         const c = classes[j];
         M2 = Math.max( M2, c.i*c.i + c.j*c.j );
      }
   const s = lattice.s;
   const lever = 1/(1.5*M2*s*s);
   const bias = MLR_SE_TEMPLATE_BIAS/ls*lever;
   const profile = (lattice.axis !== undefined && lattice.axis !== null && lattice.axis.sigma > 0) ? lattice.axis.sigma : 0;
   const fKnown = lattice.tiltFit !== undefined && lattice.tiltFit !== null && lattice.tiltFit.used === true;
   const offset = Math.hypot( lattice.patternCentre.x - lattice.star.x, lattice.patternCentre.y - lattice.star.y );
   const tilt = fKnown ? 0 : 0.25*offset;
   const warp = warped ? MLR_SE_WARP_SIGMA/ls : 0;
   return MLRSourceEstimateNew( "lattice", lattice.star.x, lattice.star.y,
                                Math.sqrt( profile*profile + bias*bias + tilt*tilt + warp*warp ),
                                "the fitted ladder axis (lever " + lever.toFixed( 1 ) + ")" );
}

/*
 * The centre estimate: the pattern centre as a bound, not a sigma: the
 * source lies within the association radius of design 7.7 step 3.
 */
function MLRSourceEstimateCentre( cp, radius )
{
   return MLRSourceEstimateNew( "centre", cp.x, cp.y, radius,
                                "the source lies within " + radius.toFixed( 0 ) + " px of the pattern centre", true );
}

/*
 * Selection (design 7.7 step 5): user wins; otherwise the estimate with the
 * smallest uncertainty; centre only when nothing else exists. The others
 * are cross-checks: one that disagrees with the chosen estimate by more
 * than MLR_SE_INCONSISTENT times their combined uncertainty is marked
 * inconsistent (a centre bound: when the chosen estimate lies outside it).
 *
 * An estimate (other than the user's) outside the centre bound, when the
 * list has one, is rejected: it cannot be the source.
 *
 * options: lengthScale (1), sourceConfirmSigma (10 px of a real frame).
 * Returns { x, y, sigma, method, estimated, confirm, inconsistent: [ method ],
 *           rejected: [ method ], estimates (the list, with used,
 *           inconsistent and rejected set), note }, or null for an empty
 *           list.
 */
function MLRSelectSourceEstimate( estimates, options )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const confirmSigma = MLROption( options, "sourceConfirmSigma", MLR_SE_CONFIRM_SIGMA )/ls;
   let list = estimates.filter( e => e !== null && e !== undefined && e.x === e.x && e.y === e.y );
   if ( list.length === 0 )
      return null;
   // the centre bound holds for every estimate but the user's (a choice
   // made in M9b): the source lies within the association radius of the
   // pattern centre (design 7.7 step 3), so an estimate outside it is
   // impossible, not merely inconsistent (a halo centre fitted where there
   // is no halo runs to the edge of its search; M7's off-frame halo fit can
   // lock on another star's halo); it is kept in the list, marked rejected
   const bound = list.find( e => e.bound ) || null;
   if ( bound !== null )
      for ( const e of list )
         if ( !e.bound && e.method !== "user" && Math.hypot( e.x - bound.x, e.y - bound.y ) > bound.sigma )
            e.rejected = true;
   const all = list;
   list = list.filter( e => e.rejected !== true );
   for ( const e of list )
   {
      e.used = false;
      e.inconsistent = false;
   }
   if ( list.length === 0 )
      list = all.filter( e => e.bound );
   let chosen = list.find( e => e.method === "user" ) || null;
   if ( chosen === null )
      for ( const e of list )
         if ( !e.bound && e.sigma >= 0 && (chosen === null || e.sigma < chosen.sigma) )
            chosen = e;
   if ( chosen === null )
      chosen = list.find( e => e.bound ) || list[0];
   chosen.used = true;
   const inconsistent = [];
   for ( const e of list )
   {
      if ( e === chosen )
         continue;
      const d = Math.hypot( e.x - chosen.x, e.y - chosen.y );
      const limit = e.bound ? e.sigma : MLR_SE_INCONSISTENT*Math.hypot( e.sigma, chosen.bound ? 0 : chosen.sigma );
      if ( d > limit )
      {
         e.inconsistent = true;
         inconsistent.push( e.method );
      }
   }
   const estimated = chosen.method !== "star" && chosen.method !== "user";
   const confirm = estimated && !(chosen.sigma <= confirmSigma);
   let note = "";
   if ( chosen.bound )
      note = chosen.note;
   else if ( confirm )
      note = "source estimated to +/-" + (chosen.sigma*ls).toFixed( 0 ) + " px; place it if you know better";
   else if ( estimated )
      note = "estimated (" + chosen.method + "), star not in the image";
   return { x: chosen.x, y: chosen.y, sigma: chosen.sigma, method: chosen.method, estimated, confirm, inconsistent,
            rejected: all.filter( e => e.rejected === true ).map( e => e.method ), estimates: all, note };
}

// ----------------------------------------------------------------------------
// Residue patches of star removal (design 7.1)
// ----------------------------------------------------------------------------

/*
 * The residue patches of star removal on the full-resolution channels:
 * blocks of b x b pixels (b = MLR_SE_PATCH_BLOCK, 8 px at any scale: with
 * its 112 first differences a block of pure noise practically never passes
 * the test; 3 x 3 blocks gave hundreds of false patches on a synthetic
 * frame and 6 x 6 blocks one in 25 000) whose mean squared first difference
 * (horizontal and vertical, of the
 * channel sum) is under MLR_SE_PATCH_VARIANCE times the median over the
 * blocks examined, merged into 8-connected groups. A saturated star is not
 * a patch (its blocks reach the saturation levels), nor a border of zeros
 * (a block at or below zero), nor a block touching the frame.
 *
 * options: levels (per-channel saturation levels; default
 *          MLRSaturationLevels()), region ({ x, y, r }: only blocks within
 *          it), stride (examine every stride-th block row and column for the
 *          median; 1).
 * Returns { patches: [ { x, y, r, blocks, deficit, level } ], block,
 *           medianVariance, examined }.
 */
function MLRResiduePatches( channels, width, height, options )
{
   const b = MLR_SE_PATCH_BLOCK;
   const region = MLROption( options, "region", null );
   let levels = MLROption( options, "levels", null );
   if ( levels === null )
      levels = MLRSaturationLevels( channels ).levels;
   const nc = channels.length;
   const bw = Math.floor( width/b );
   const bh = Math.floor( height/b );
   let i0 = 1;
   let i1 = bw - 2;
   let j0 = 1;
   let j1 = bh - 2;
   if ( region !== null )
   {
      i0 = Math.max( i0, Math.floor( (region.x - region.r)/b ) );
      i1 = Math.min( i1, Math.ceil( (region.x + region.r)/b ) );
      j0 = Math.max( j0, Math.floor( (region.y - region.r)/b ) );
      j1 = Math.min( j1, Math.ceil( (region.y + region.r)/b ) );
   }
   const empty = { patches: [], block: b, medianVariance: NaN, examined: 0 };
   if ( i1 < i0 || j1 < j0 )
      return empty;
   const nx = i1 - i0 + 1;
   const ny = j1 - j0 + 1;
   const variance = new Float64Array( nx*ny ).fill( NaN );
   const level = new Float64Array( nx*ny );
   const flagged = new Uint8Array( nx*ny );
   const sum = new Float64Array( b*b );
   for ( let j = j0; j <= j1; ++j )
   {
      MLRHeartbeat();
      for ( let i = i0; i <= i1; ++i )
      {
         const q = (j - j0)*nx + (i - i0);
         let saturated = false;
         let lo = Infinity;
         for ( let y = 0; y < b; ++y )
            for ( let x = 0; x < b; ++x )
            {
               const p = (j*b + y)*width + i*b + x;
               let v = 0;
               for ( let c = 0; c < nc; ++c )
               {
                  const a = channels[c][p];
                  v += a;
                  if ( a >= levels[c] )
                     saturated = true;
               }
               sum[y*b + x] = v;
               if ( v < lo )
                  lo = v;
            }
         if ( saturated || !(lo > 0) )
         {
            flagged[q] = 2;
            continue;
         }
         let s2 = 0;
         let n = 0;
         let mean = 0;
         for ( let y = 0; y < b; ++y )
            for ( let x = 0; x < b; ++x )
            {
               const v = sum[y*b + x];
               mean += v;
               if ( x + 1 < b )
               {
                  const d = sum[y*b + x + 1] - v;
                  s2 += d*d;
                  ++n;
               }
               if ( y + 1 < b )
               {
                  const d = sum[(y + 1)*b + x] - v;
                  s2 += d*d;
                  ++n;
               }
            }
         variance[q] = s2/n;
         level[q] = mean/(b*b);
      }
   }
   const finite = [];
   for ( let q = 0; q < variance.length; ++q )
      if ( variance[q] === variance[q] )
         finite.push( variance[q] );
   if ( finite.length === 0 )
      return empty;
   // the reference: the median over the whole image when a region is given
   // (a region about a removed core can be mostly patch)
   let reference = MLROption( options, "referenceVariance", NaN );
   if ( !(reference > 0) )
      reference = MLRMedian( finite );
   for ( let q = 0; q < variance.length; ++q )
      if ( variance[q] === variance[q] && variance[q] < MLR_SE_PATCH_VARIANCE*reference )
         flagged[q] = 1;
   // 8-connected groups of flagged blocks
   const label = new Int32Array( nx*ny ).fill( -1 );
   const patches = [];
   for ( let q0 = 0; q0 < flagged.length; ++q0 )
   {
      if ( flagged[q0] !== 1 || label[q0] >= 0 )
         continue;
      const stack = [ q0 ];
      label[q0] = patches.length;
      let count = 0;
      let sx = 0;
      let sy = 0;
      let sv = 0;
      let sl = 0;
      while ( stack.length > 0 )
      {
         const q = stack.pop();
         const ii = q % nx;
         const jj = (q - ii)/nx;
         ++count;
         sx += (i0 + ii + 0.5)*b - 0.5;
         sy += (j0 + jj + 0.5)*b - 0.5;
         sv += variance[q];
         sl += level[q];
         for ( let dj = -1; dj <= 1; ++dj )
            for ( let di = -1; di <= 1; ++di )
            {
               const a = ii + di;
               const c = jj + dj;
               if ( a < 0 || c < 0 || a >= nx || c >= ny )
                  continue;
               const k = c*nx + a;
               if ( flagged[k] === 1 && label[k] < 0 )
               {
                  label[k] = patches.length;
                  stack.push( k );
               }
            }
      }
      patches.push( { x: sx/count, y: sy/count, r: b*Math.sqrt( count/Math.PI ), blocks: count,
                      deficit: 1 - (sv/count)/reference, level: sl/count/nc } );
   }
   return { patches, block: b, medianVariance: reference, examined: finite.length };
}

/*
 * The patch of a list nearest (x, y) within radius r, or null.
 */
function MLRResiduePatchNear( patches, x, y, r )
{
   let best = null;
   let bestD = Infinity;
   for ( const p of patches )
   {
      const d = Math.hypot( p.x - x, p.y - y );
      if ( d <= r && d < bestD )
      {
         best = p;
         bestD = d;
      }
   }
   return best;
}

// ----------------------------------------------------------------------------
// Stage 0 (design 7.1)
// ----------------------------------------------------------------------------

/*
 * The value of a header entry (keyword or sub-header field) by name, any
 * case, or null.
 */
function MLRSourceHeaderValue( header, name )
{
   if ( header === null || header === undefined )
      return null;
   if ( Array.isArray( header ) )
   {
      for ( const k of header )
         if ( k !== null && k !== undefined && String( k.name ).toUpperCase() === name.toUpperCase() )
         {
            const v = (k.strippedValue !== undefined) ? k.strippedValue : k.value;
            const t = MLRSourceStripQuotes( v );
            if ( t !== null && t.length > 0 )
               return t;
         }
      return null;
   }
   for ( const key of Object.keys( header ) )
      if ( key.toUpperCase() === name.toUpperCase() )
      {
         const t = MLRSourceStripQuotes( header[key] );
         return (t !== null && t.length > 0) ? t : null;
      }
   return null;
}

function MLRSourceStripQuotes( value )
{
   if ( value === undefined || value === null )
      return null;
   if ( typeof value === "number" )
      return String( value );
   let t = String( value ).trim();
   if ( t.length >= 2 && t[0] === "'" && t[t.length - 1] === "'" )
      t = t.slice( 1, -1 ).trim();
   return t;
}

/*
 * The pier side of a header value: "east", "west" or null.
 */
function MLRPierSideOf( value )
{
   if ( value === null || value === undefined )
      return null;
   const t = String( value ).trim().toLowerCase();
   if ( t.startsWith( "e" ) )
      return "east";
   if ( t.startsWith( "w" ) )
      return "west";
   return null;
}

/*
 * The sky orientations of a set of subs (R14): the orientation of a sub is
 * its rotator angle (ROTATOR, else ROTATANG) plus 180 degrees on the west
 * pier side, modulo 360; subs within 90 degrees of a group's first member
 * share its group. Without a rotator angle the pier side alone gives the
 * orientation (rotatorKnown false).
 *
 * subHeaders: [ { PIERSIDE, ROTATOR, ROTATANG, DATE-OBS, FOCPOS, ... } ]
 *             (objects, or keyword lists [ { name, value } ]).
 * Returns { known (some sub has an orientation), groups: [ { angle, count,
 *           weight, pierSides: { east, west } } ] (largest first), counts: [ n ],
 *           shares: [ by weight, in the groups' order ] or null (M11c: when
 *           every header has a weight),
 *           pierCounts: { east, west, unknown }, rotatorKnown, mixed (true,
 *           false or null), focusHint (null or { jump, at, sigma }) }.
 */
function MLRSkyOrientations( subHeaders )
{
   const groups = [];
   const pierCounts = { east: 0, west: 0, unknown: 0 };
   let rotatorKnown = true;
   let weightsKnown = true;
   let known = 0;
   const focus = [];
   for ( const h of (subHeaders || []) )
   {
      const side = MLRPierSideOf( MLRSourceHeaderValue( h, "PIERSIDE" ) );
      pierCounts[(side !== null) ? side : "unknown"] += 1;
      const rotText = MLRSourceHeaderValue( h, "ROTATOR" ) || MLRSourceHeaderValue( h, "ROTATANG" );
      const rot = (rotText !== null) ? Number( rotText ) : NaN;
      const fpText = MLRSourceHeaderValue( h, "FOCPOS" );
      const fp = (fpText !== null) ? Number( fpText ) : NaN;
      const date = MLRSourceHeaderValue( h, "DATE-OBS" );
      if ( isFinite( fp ) && date !== null )
         focus.push( { date, value: fp } );
      if ( side === null )
         continue;
      let angle;
      if ( isFinite( rot ) )
         angle = (((rot + ((side === "west") ? 180 : 0)) % 360) + 360) % 360;
      else
      {
         rotatorKnown = false;
         angle = (side === "west") ? 180 : 0;
      }
      ++known;
      let g = null;
      for ( const q of groups )
      {
         let d = Math.abs( angle - q.angle ) % 360;
         if ( d > 180 )
            d = 360 - d;
         if ( d < 90 )
         {
            g = q;
            break;
         }
      }
      if ( g === null )
      {
         g = { angle, count: 0, weight: 0, pierSides: { east: 0, west: 0 } };
         groups.push( g );
      }
      ++g.count;
      g.pierSides[side] += 1;
      // M11c (D100): the sub's integration weight, when the history gave it
      const w = (h !== null && typeof h === "object" && !Array.isArray( h ) && typeof h.weight === "number") ? h.weight : NaN;
      if ( w >= 0 )
         g.weight += w;
      else
         weightsKnown = false;
   }
   groups.sort( ( a, b ) => b.count - a.count || a.angle - b.angle );
   // a focus-position jump between consecutive subs (R14: a 1.13 mm jump at
   // a train change), a hint only
   let focusHint = null;
   if ( focus.length >= 4 )
   {
      focus.sort( ( a, b ) => (a.date < b.date) ? -1 : ((a.date > b.date) ? 1 : 0) );
      const steps = [];
      for ( let k = 1; k < focus.length; ++k )
         steps.push( Math.abs( focus[k].value - focus[k - 1].value ) );
      const sigma = Math.max( MLRMADSigma( steps ), 1e-12 );
      let best = -1;
      for ( let k = 0; k < steps.length; ++k )
         if ( best < 0 || steps[k] > steps[best] )
            best = k;
      if ( best >= 0 && steps[best] > MLR_SE_FOCUS_JUMP*sigma + MLRMedian( steps ) && steps[best] > 0 )
         focusHint = { jump: focus[best + 1].value - focus[best].value, at: focus[best + 1].date, sigma };
   }
   const weightSum = groups.reduce( ( a, g ) => a + g.weight, 0 );
   return {
      known: known > 0, groups, counts: groups.map( g => g.count ), pierCounts, rotatorKnown,
      shares: (weightsKnown && known > 0 && weightSum > 0) ? groups.map( g => g.weight/weightSum ) : null,
      mixed: (known >= 2) ? groups.length >= 2 : null, focusHint
   };
}

/*
 * The image flags of stage 0 (design 7.1, MLRImageFlags of 6.3, with R14's
 * sky orientations): every flag true, false or null (unknown).
 *
 * input: { stretched, history ([ ids ], oldest first), historyKnown (the
 *          history was read: an empty list then means none), historyDetail
 *          ([ { id, parameters } ] of the XML history, for StarAlignment's
 *          distortion correction), keywords ([ { name, value } ] or an
 *          object), fileName, subHeaders, orientationAnswer ("one" | "both"
 *          | null), patches (MLRResiduePatches() of the whole image),
 *          intactStars (the count of detected candidates with an intact
 *          core), nonRigidProcesses, starRemovalProcesses, pierSideKeyword
 *          ("PIERSIDE"), stacking (M11c: MLRStacking of the WBPP log, or
 *          null) }.
 * Returns { stretched, warped, starless, registered, singleSub, pierSide,
 *           mixedOrientations, orientationCounts, orientationShares,
 *           registrationKnown, pierCounts, mixedPierSides
 *           (alias), orientations (MLRSkyOrientations() or null), from: {
 *           flag: text }, warnings: [ text ] }.
 */
function MLRImageFlags( input )
{
   const history = (input.history || []).slice();
   const historyKnown = input.historyKnown === true || history.length > 0;
   const nonRigid = input.nonRigidProcesses || MLR_SE_NON_RIGID_PROCESSES;
   const starRemoval = input.starRemovalProcesses || MLR_SE_STAR_REMOVAL_PROCESSES;
   const from = {};
   const warnings = [];
   const flags = { stretched: input.stretched === true, warped: false, starless: false, registered: null,
                   singleSub: null, pierSide: null, mixedOrientations: null, orientationCounts: null,
                   pierCounts: null, mixedPierSides: null, orientations: null, from, warnings };
   // M11c (design 7.25, D98): the stacking log, when one matched this image
   const stacking = (input.stacking !== undefined && input.stacking !== null) ? input.stacking : null;
   if ( stacking !== null )
   {
      flags.orientationShares = null;
      flags.registrationKnown = stacking.registration;
   }

   // non-rigid registration: DynamicAlignment, or StarAlignment with its
   // distortion correction on (when the XML history gives its parameters)
   for ( const id of history )
      if ( nonRigid.indexOf( id ) >= 0 )
      {
         flags.warped = true;
         from.warped = id + " in the history";
      }
   for ( const h of (input.historyDetail || []) )
      if ( h.id === "StarAlignment" && h.parameters !== undefined &&
           String( h.parameters.distortionCorrection ).toLowerCase() === "true" )
      {
         flags.warped = true;
         from.warped = "StarAlignment with distortion correction in the history";
      }
   // a log never clears a warped flag the history set
   if ( stacking !== null && stacking.registration === "distortion" && !flags.warped )
   {
      flags.warped = true;
      from.warped = "the stacking log: registration with distortion correction";
   }

   // star removal: a process in the history, or residue patches
   for ( const id of history )
      if ( starRemoval.indexOf( id ) >= 0 )
      {
         flags.starless = true;
         from.starless = id + " in the history";
      }
   const patches = (input.patches !== undefined && input.patches !== null) ? input.patches.patches : [];
   const intact = (input.intactStars >= 0) ? input.intactStars : 0;
   // design 7.1: at more than half of the detected star candidates the core
   // is a patch (input.candidates, input.patchCores). A removed field star
   // is often not detected as a candidate, so package B's count rule stays
   // as a second test, counting only patches of two blocks or more (changed
   // at the M9b merge: a raw sub with its stars intact showed 22 isolated
   // single 8 x 8 blocks at the sky level with a quarter of the median
   // noise, and was flagged starless; a removed star leaves a patch of a
   // star's size, R10 about 10 px in radius: 28 of the 78 patches of the
   // contributed Ha master, 33 of 36 on the starlessMaster scene)
   const multi = patches.filter( p => p.blocks >= MLR_SE_PATCH_MIN_BLOCKS );
   const byCandidates = input.candidates >= 0 && input.patchCores >= 0 &&
                        input.patchCores >= MLR_SE_PATCH_MIN_COUNT && input.patchCores > 0.5*input.candidates;
   const byCount = multi.length >= MLR_SE_PATCH_MIN_COUNT && multi.length > intact;
   if ( !flags.starless && (byCandidates || byCount) )
   {
      flags.starless = true;
      from.starless = byCandidates ?
         input.patchCores + " of " + input.candidates + " star candidates have a residue patch for a core" :
         multi.length + " residue patches of two or more blocks without pixel noise (" + intact + " intact star candidates)";
   }

   // integration and registration, in the order of the history
   let lastIntegration = -1;
   for ( let k = 0; k < history.length; ++k )
      if ( MLR_SE_INTEGRATION_PROCESSES.indexOf( history[k] ) >= 0 )
         lastIntegration = k;
   let registeredAfter = false;
   let registeredAny = false;
   for ( let k = 0; k < history.length; ++k )
      if ( MLR_SE_REGISTRATION_PROCESSES.indexOf( history[k] ) >= 0 && history[k] !== "FastIntegration" )
      {
         registeredAny = true;
         if ( k > lastIntegration )
            registeredAfter = true;
      }
   const ncombine = Number( MLRSourceHeaderValue( input.keywords, "NCOMBINE" ) );
   if ( lastIntegration >= 0 )
   {
      flags.singleSub = false;
      flags.registered = registeredAfter;
      from.singleSub = history[lastIntegration] + " in the history";
   }
   else if ( isFinite( ncombine ) && ncombine > 1 )
   {
      flags.singleSub = false;
      flags.registered = registeredAny ? true : null;
      from.singleSub = "NCOMBINE " + ncombine;
   }
   else if ( historyKnown || MLRSourceHeaderValue( input.keywords, "EXPTIME" ) !== null ||
             MLRSourceHeaderValue( input.keywords, "EXPOSURE" ) !== null )
   {
      flags.singleSub = true;
      flags.registered = registeredAny;
      from.singleSub = historyKnown ? "no integration in the history" : "an exposure without NCOMBINE or a history";
   }
   if ( flags.warped && flags.registered !== true )
      flags.registered = true;

   // pier side and sky orientations
   const side = MLRPierSideOf( MLRSourceHeaderValue( input.keywords, input.pierSideKeyword || "PIERSIDE" ) );
   if ( flags.singleSub === true )
      flags.pierSide = side;
   const subs = input.subHeaders || [];
   if ( flags.singleSub === true )
   {
      flags.mixedOrientations = false;
      from.mixedOrientations = "a single sub";
   }
   else if ( stacking !== null )
   {
      // the order of evidence (D98): the log first; groups larger share first
      const groups = stacking.groups.slice().sort( ( a, b ) => b.share - a.share );
      flags.mixedOrientations = stacking.mixed;
      flags.orientationCounts = groups.map( g => g.count );
      flags.orientationShares = groups.map( g => g.share );
      from.mixedOrientations = "the stacking log (" + stacking.subs + " registrations)";
      if ( stacking.turned )
         warnings.push( "the camera was turned by up to " + stacking.rotationMax.toFixed( 1 ) + " degrees between subs: the " +
                        "pattern is in this master at several angles and is fitted as one" );
   }
   else if ( subs.length >= 2 )
   {
      const o = MLRSkyOrientations( subs );
      flags.orientations = o;
      flags.pierCounts = o.pierCounts;
      if ( o.known )
      {
         flags.mixedOrientations = o.mixed;
         flags.orientationCounts = o.counts;
         if ( o.shares !== null && o.shares !== undefined )
            flags.orientationShares = o.shares;
         from.mixedOrientations = "the headers of " + subs.length + " subs" +
                                  (o.rotatorKnown ? "" : " (pier side only: rotator unknown)");
      }
      if ( o.focusHint !== null )
         warnings.push( "the focus position jumped by " + o.focusHint.jump.toPrecision( 3 ) + " at " + o.focusHint.at +
                        ": something in the train may have changed then (a hint only)" );
   }
   else if ( input.fileName !== undefined && input.fileName !== null && /PIERSIDE[-_ ]?(east|west)/i.test( input.fileName ) )
   {
      flags.mixedOrientations = false;
      from.mixedOrientations = "the file name shows an integration grouped by pier side (rotator unknown)";
   }
   if ( flags.mixedOrientations === null && (input.orientationAnswer === "one" || input.orientationAnswer === "both") )
   {
      flags.mixedOrientations = input.orientationAnswer === "both";
      from.mixedOrientations = "the user's answer";
   }
   flags.mixedPierSides = flags.mixedOrientations;

   // warnings (design 7.1)
   if ( flags.warped )
      warnings.push( "registered non-rigidly (" + from.warped + "): disc edges are displaced by about 10 px and the " +
                     "source estimate is biased; K and epsilon are not affected" );
   if ( flags.starless )
      warnings.push( "the star is not in this image (" + from.starless + "): its position is an estimate" );
   if ( flags.registered === true && !flags.warped )
      warnings.push( "registered to another image: sensor coordinates are not reported" );
   if ( flags.mixedOrientations === true && stacking !== null )
   {
      // M11c (D98): the log's words, with the shares by weight
      const c = flags.orientationCounts || [];
      const s = flags.orientationShares || [];
      warnings.push( "this master mixes sky orientations (" + c.join( " : " ) + " subs, shares " +
                     s.map( v => v.toFixed( 2 ) ).join( " : " ) + " by weight, from the stacking log). Registration turned " +
                     "the subs of one orientation by 180 degrees, so the pattern can be in it twice, displaced" );
   }
   else if ( flags.mixedOrientations === true )
   {
      const c = flags.orientationCounts || [];
      warnings.push( "this master mixes sky orientations (" + c.join( " : " ) + " subs). Registration turned the subs " +
                     "of one orientation by 180 degrees, so the pattern can be in it twice, displaced. For a clean " +
                     "result, integrate each orientation (pier side) separately" );
   }
   else if ( flags.mixedOrientations === null && flags.singleSub !== true )
   {
      // M11c (question 33): a WBPP master whose subs cannot be read
      const integrated = (input.historyDetail || []).some( h => h.id === "ImageIntegration" && h.tables !== undefined &&
                                                                h.tables.images !== undefined && h.tables.images.length > 0 );
      warnings.push( "whether this master mixes sky orientations (pier sides) is not known" +
                     (integrated ? ": read the WBPP log to tell" : "") );
   }
   return flags;
}

// ----------------------------------------------------------------------------
// Spikes as a refinement (design 7.7 step 6)
// ----------------------------------------------------------------------------

/*
 * The discs whose vane shadows can lie beside a spike: every order of the
 * accepted lattices, (0,0) included, and every accepted ghost, as
 * [ { x, y, R } ] in image pixels.
 */
function MLRSpikeShadowDiscs( lattices, ghosts )
{
   const discs = [];
   for ( const L of lattices )
   {
      if ( !(L.accepted || L.forced) )
         continue;
      const g = MLRLatticeGeometry( L );
      const st = MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
      const M = (L.maxOrder > 0) ? L.maxOrder : 2;
      for ( let n = -M; n <= M; ++n )
         for ( let m = -M; m <= M; ++m )
         {
            const p = MLROrderPosition( m, n, g, st.a0, st.b0 );
            if ( p !== null )
               discs.push( { x: L.star.x + p.x, y: L.star.y + p.y, R: L.discRadius } );
         }
   }
   for ( const gh of (ghosts || []) )
      if ( gh.accepted && gh.centre !== undefined )
         discs.push( { x: gh.centre.x, y: gh.centre.y, R: gh.R0 } );
   return discs;
}

/*
 * The distance from a prior source position to the nearest shadow line of
 * the model that is parallel to a spike (design 7.7 step 6): for each vane
 * angle and each disc whose shadow, within the disc, overlaps the spike's
 * reach along the vane direction, the distance of the disc centre from the
 * spike line through the prior. Infinity without such a disc.
 */
function MLRSpikeShadowDistance( prior, anglesDeg, discs, reach )
{
   let best = Infinity;
   for ( const deg of anglesDeg )
   {
      const t = deg*Math.PI/180;
      const ux = Math.cos( t );
      const uy = Math.sin( t );
      for ( const d of discs )
      {
         const dx = d.x - prior.x;
         const dy = d.y - prior.y;
         const along = Math.abs( dx*ux + dy*uy );
         if ( along > reach + d.R )
            continue;
         const across = Math.abs( -dx*uy + dy*ux );
         if ( across < best )
            best = across;
      }
   }
   return best;
}

/*
 * The spike refinement of design 7.7 step 6 about a prior estimate, on the
 * image with the accepted lattices and ghosts subtracted (plan, the removal
 * plan of the pipeline). Run only when all of
 * these hold: the vane angles are known; twice the prior's uncertainty is
 * under half the distance from the prior's spike lines to the nearest
 * parallel shadow line of the model (MLRSpikeShadowDistance()); after the
 * fit, at least MLR_SE_SPIKE_SEGMENTS ridge segments on at least
 * MLR_SE_SPIKE_ARMS arms reach 3 sigma; the refined crossing lies within
 * MLR_SE_SPIKE_MOVE times the prior's uncertainty of it.
 *
 * A choice made in M9b where the design says "their vane strips masked":
 * the ridge fit's search window is kept within half the spike-to-shadow
 * distance instead (its first, wide pass within 3 sigma of the prior, and
 * never as far as the shadow line), which the second condition guarantees
 * room for. Masking the strips (maskStrips true) leaves a strip parallel to
 * the spike and 7 px from it across the whole zero-order disc on the
 * contributed-like scenes, and the ridge fit then loses one arm of each
 * spike (ghostDonut: not found; tiltedCoreless: found only with a wide
 * window); the model's own shadows are subtracted with the model either way.
 *
 * prior: an estimate { x, y, sigma }.
 * options: anglesDeg, lengthScale (1), discs (MLRSpikeShadowDiscs()),
 *          vaneWidth (0.025 of the pupil diameter: the strip mask),
 *          maskStrips (false), factor
 *          (the fit factor), warped (false), refine (extra MLRSpikeRefine()
 *          options).
 * Returns { used, status ("used" | "ambiguous" | "no vanes" | "not found" |
 *           "too few segments" | "moved too far"), distance, estimate (a
 *           spikes estimate, or null), refined (the MLRSpikeRefine() result
 *           in image coordinates, or null), note }.
 */
function MLRSpikeRefineFromPrior( channels, width, height, prior, plan, options )
{
   const angles = MLROption( options, "anglesDeg", [] );
   const ls = MLROption( options, "lengthScale", 1 );
   const discs = MLROption( options, "discs", [] );
   const vaneWidth = MLROption( options, "vaneWidth", 0.025 );
   const factor = MLROption( options, "factor", 8 );
   const reach = MLR_SPIKE_REACH/ls;
   const out = { used: false, status: "", distance: NaN, estimate: null, refined: null, note: "" };
   if ( angles.length < 2 )
   {
      out.status = "no vanes";
      out.note = "no vane angles: refractors have no spikes";
      return out;
   }
   const distance = MLRSpikeShadowDistance( prior, angles, discs, reach );
   out.distance = distance;
   if ( !(2*prior.sigma < 0.5*distance) )
   {
      out.status = "ambiguous";
      out.note = "ambiguous, not used: a shadow line of the model lies " + (distance*ls).toFixed( 0 ) +
                 " px from the spike, and the prior allows +/-" + (2*prior.sigma*ls).toFixed( 0 ) + " px";
      return out;
   }
   // the crop about the prior, the model subtracted, the vane strips masked
   const half = Math.ceil( reach + 2*factor );
   const x0 = Math.max( 0, Math.floor( prior.x - half ) );
   const y0 = Math.max( 0, Math.floor( prior.y - half ) );
   const x1 = Math.min( width - 1, Math.ceil( prior.x + half ) );
   const y1 = Math.min( height - 1, Math.ceil( prior.y + half ) );
   const cw = x1 - x0 + 1;
   const ch = y1 - y0 + 1;
   if ( cw < 16 || ch < 16 )
   {
      out.status = "not found";
      return out;
   }
   const tile = MLRNewTile( x0, y0, cw, ch, 1 );
   const layers = (plan !== null && plan !== undefined && !MLRRemovalPlanIsEmpty( plan )) ?
                  MLRCorrectionLayers( plan, tile ) : null;
   const image = new Float64Array( cw*ch );
   for ( let c = 0; c < channels.length; ++c )
   {
      const L = (layers !== null) ? layers.lattice[c] : null;
      const G = (layers !== null && layers.ghost !== null) ? layers.ghost[c] : null;
      for ( let j = 0; j < ch; ++j )
         for ( let i = 0; i < cw; ++i )
         {
            const q = j*cw + i;
            let v = channels[c][(y0 + j)*width + x0 + i];
            if ( L !== null )
               v -= L[q];
            if ( G !== null )
               v -= G[q];
            image[q] += v;
         }
   }
   // vane strips (core and flank zone) of every disc near the spike, when
   // maskStrips (a choice made in M9b, see below: off by default)
   for ( const deg of (MLROption( options, "maskStrips", false ) ? angles : []) )
   {
      const t = deg*Math.PI/180;
      const ux = Math.cos( t );
      const uy = Math.sin( t );
      for ( const d of discs )
      {
         // the core and the flank zone of the shadow (2 vane widths of the
         // pupil radius), a quarter more for the radial stretch of an
         // outer order, and one pixel of edge ramp
         const stripHalf = 2*vaneWidth*d.R*1.25 + 1;
         const R = 1.3*d.R;
         const ia = Math.max( 0, Math.floor( d.x - R - x0 ) );
         const ib = Math.min( cw - 1, Math.ceil( d.x + R - x0 ) );
         const ja = Math.max( 0, Math.floor( d.y - R - y0 ) );
         const jb = Math.min( ch - 1, Math.ceil( d.y + R - y0 ) );
         for ( let j = ja; j <= jb; ++j )
            for ( let i = ia; i <= ib; ++i )
            {
               const dx = x0 + i - d.x;
               const dy = y0 + j - d.y;
               if ( dx*dx + dy*dy > R*R )
                  continue;
               if ( Math.abs( -dx*uy + dy*ux ) < stripHalf )
                  image[j*cw + i] = NaN;
            }
      }
   }
   // the first, wide pass of MLRSpikeRefine() looks within 3 sigma of the
   // prior (M9's +/- 40 px served a search crossing good to a few blocks),
   // and never as far as the parallel shadow line
   const halfWidth = Math.max( 3, 8/ls );
   const refineOptions = Object.assign( {
      anglesDeg: angles, fillMasked: true,
      segment: Math.max( 4, MLR_SPIKE_SEGMENT/ls ),
      halfWidth,
      wideHalfWidth: Math.max( halfWidth, Math.min( 3*prior.sigma + 1, 0.5*distance ) ) },
      MLROption( options, "refine", {} ) );
   const r = MLRSpikeRefine( [ image ], cw, ch, { x: prior.x - x0, y: prior.y - y0 }, refineOptions );
   if ( !r.found )
   {
      out.status = "not found";
      out.note = "spikes not found about the prior";
      return out;
   }
   const refined = Object.assign( {}, r, { x: r.x + x0, y: r.y + y0,
      lines: r.lines.map( L => Object.assign( {}, L, { x: L.x + x0, y: L.y + y0 } ) ) } );
   out.refined = refined;
   let segments = 0;
   let arms = 0;
   for ( const L of r.lines )
      for ( const a of (L.arms || []) )
      {
         segments += a;
         if ( a > 0 )
            ++arms;
      }
   if ( segments < MLR_SE_SPIKE_SEGMENTS || arms < MLR_SE_SPIKE_ARMS )
   {
      out.status = "too few segments";
      out.note = "spikes: " + segments + " ridge segments on " + arms + " arms (need " + MLR_SE_SPIKE_SEGMENTS +
                 " on " + MLR_SE_SPIKE_ARMS + ")";
      return out;
   }
   const moved = Math.hypot( refined.x - prior.x, refined.y - prior.y );
   if ( moved > MLR_SE_SPIKE_MOVE*prior.sigma )
   {
      out.status = "moved too far";
      out.note = "spikes: the crossing lies " + moved.toFixed( 1 ) + " px from the prior (at most " +
                 (MLR_SE_SPIKE_MOVE*prior.sigma).toFixed( 1 ) + ")";
      return out;
   }
   out.used = true;
   out.status = "used";
   out.estimate = MLRSourceEstimateSpikes( refined, { lengthScale: ls, warped: MLROption( options, "warped", false ),
                                                      note: "refined from the " + prior.method + " estimate" } );
   return out;
}

#endif   // __MLRSourceEstimate_js

// ----------------------------------------------------------------------------
// EOF MLRSourceEstimate.js - Released 2026-12-29
