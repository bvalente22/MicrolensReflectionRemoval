// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSpikes.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.33
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Diffraction spikes (design section 7.7 step 5; milestone M9, revision 7,
 * D14): a source whose core was replaced or clipped is located where its
 * spike lines cross.
 *
 *    search   = MLRSpikeSearch( maps, options )                 once per image
 *    refined  = MLRSpikeRefine( channels, w, h, crossing, o )   full resolution
 *    flatTop  = MLRFlatTopCount( channels, w, h, x, y, r, c )   the flux check
 *    centre   = MLRSpikeCentre( channels, w, h, x0, y0, o )     M7 (moved here)
 *
 * Why the M7 search (MLRSpikeCentre()) fails on the contributed pair (M8):
 * it starts only from a detected star candidate, and a replaced core at
 * background level gives none; it looks between 3 and 36 core radii of that
 * candidate; and it demands a 5 sigma ridge in every one-pixel cross-section.
 * The new search needs no candidate and integrates along the spike:
 *
 * - Search, on the block-mean map at the fit factor (the mean, not the
 *   star-suppressed map, which thins a narrow line), sky subtracted, the
 *   detected stars masked: for each vane angle and trial angles within
 *   +/- spikeSearchDeg in steps of 0.25 degrees, the profile across that
 *   direction of the interquartile mean along every line (offsets in half
 *   blocks), high-passed by the running median of +/- 8 bins; peaks of at
 *   least spikeSearchZ robust sigmas, at most four per vane angle.
 * - Pairing: a crossing of one line from each of two vane directions whose
 *   excess along both lines is present on both sides of the crossing and
 *   larger near it than farther out, inside the sensor frame.
 * - Refinement at full resolution about a crossing: each line fitted to
 *   ridge points taken from cross-sections averaged along segments of the
 *   line (32 px, doubled outward until the averaged ridge reaches 3 sigma or
 *   the frame edge), from the edge of a replaced patch or 1.5 rCore
 *   outward; the lines intersected by weighted least squares.
 *
 * Choices made where the design leaves room (reported with M9):
 *
 * - The line integral is taken in segments of 32 blocks along the line and
 *   a line's statistic is its best run of 2 to 6 consecutive segments
 *   (MLRSpikeProfile()). The design's trimmed mean over the whole line was
 *   tried first (an interquartile mean, MLRSpikeInterquartileMean()): on the
 *   contributed frames it trims out a spike that covers well under a quarter
 *   of its frame-long line. Cells are capped at median + 20 sigma.
 * - The zero border of a registered master is masked (with two blocks).
 * - The both-sides test compares the line with its parallels position by
 *   position (so the halo's fall along the line cancels), at 2 sigma.
 * - After a lattice is accepted about a candidate that fails the flux check
 *   (MLRSourceLocate.js), the search is repeated on the maps with that
 *   lattice subtracted, in a region about it, and every crossing there is
 *   refined; one that two seeds converge on is the spike candidate. On the
 *   contributed frames the lattice's own vane shadows lie at the spike
 *   angles and dominate the whole-frame statistic.
 * - A star's halo also raises the lines that pass near it, at every angle;
 *   the high-pass leaves a narrow peak there too. Such a peak only ever
 *   crosses at the star itself, which is the answer the search is for, so it
 *   is not rejected; the both-sides test removes satellite trails and
 *   galaxy edges, which are not centred on a crossing.
 * - The replaced patch is the largest radius about the crossing out to
 *   which the rings of the channel sum have zero scatter (a noise-free
 *   patch); without such a patch the refinement starts at
 *   max( 1.5 rCore, 8 px ).
 *
 * Coordinates: full-resolution image pixels, centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSpikes_js
#define __MLRSpikes_js

#include "MLRNumerics.js"
#include "MLRMaps.js"
#include "MLRLocal.js"

#define MLR_SPIKE_SEARCH_DEG          2
#define MLR_SPIKE_MIN_POINTS          12
#define MLR_SPIKE_MIN_SNR             5
#define MLR_SPIKE_CONTRAST            1.5      // spike ridge / ridge 10 degrees off
#define MLR_SPIKE_IRLS_PASSES         5
#define MLR_SPIKE_SEARCH_Z            6        // design 7.12 spikeSearchZ
#define MLR_SPIKE_SEARCH_STEP_DEG     0.25
#define MLR_SPIKE_PER_ANGLE           4
#define MLR_SPIKE_HIGHPASS_BINS       8
#define MLR_SPIKE_SEGMENT             32       // px, design 7.12 spikeSegment
#define MLR_SPIKE_SEGMENT_BLOCKS      32       // the search's segments along a line, in blocks
#define MLR_SPIKE_CAP_SIGMA           20       // cells capped at median + 20 robust sigmas
#define MLR_SPIKE_REACH               1500     // px of a real frame: a spike's reach about its star (R7)
#define MLR_SPIKE_SEGMENT_SNR         3
#define MLR_SPIKE_STAR_MASK_BLOCKS    3
#define MLR_SPIKE_FLAT_TOP            1e-4     // relative: a flat top is within 1e-4 of the peak

// ----------------------------------------------------------------------------
// Search on the maps
// ----------------------------------------------------------------------------

/*
 * The interquartile mean of values[0 ... n - 1] (reordered in place).
 */
function MLRSpikeInterquartileMean( values, n )
{
   if ( n <= 0 )
      return NaN;
   if ( n < 4 )
   {
      let s = 0;
      for ( let i = 0; i < n; ++i )
         s += values[i];
      return s/n;
   }
   const a = values.subarray( 0, n );
   const lo = Math.floor( n/4 );
   const hi = Math.ceil( 3*n/4 ) - 1;
   MLRSelectInPlace( a, lo );
   const qLo = a[lo];
   MLRSelectInPlace( a, hi );
   const qHi = a[hi];
   let s = 0;
   let m = 0;
   for ( let i = 0; i < n; ++i )
      if ( a[i] >= qLo && a[i] <= qHi )
      {
         s += a[i];
         ++m;
      }
   return (m > 0) ? s/m : NaN;
}

/*
 * The line statistic of a map across the direction thetaDeg (see the file
 * header): the map is binned across the direction (half blocks) and along
 * it in segments of MLR_SPIKE_SEGMENT_BLOCKS blocks; each segment's
 * profile across is high-passed (minus the running median of +/- 8 bins
 * without the bin and its neighbours) and normalised by its robust scatter,
 * and a line's statistic is the best run of 2 to 6 consecutive segments,
 * Sum z/sqrt( run ). A spike is contiguous along its line and stands out in
 * every segment it crosses; a field star or a knot is one segment, and the
 * frame-long mean of revision 7's first wording dilutes a spike that covers
 * a small part of its line (M9 on the contributed frames: a trimmed mean
 * over the whole line removed it). Cells are capped at the map's median +
 * 20 robust sigmas, so one bright star does not dominate a segment.
 * Returns { d0, step, values (the statistic per bin, in sigmas), sigma (1),
 *           nx, ny }.
 */
function MLRSpikeProfile( S, valid, maps, thetaDeg, scratch )
{
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const t = thetaDeg*Math.PI/180;
   const nx = -Math.sin( t );
   const ny = Math.cos( t );
   const ux = Math.cos( t );
   const uy = Math.sin( t );
   const step = f/2;
   const segLength = MLR_SPIKE_SEGMENT_BLOCKS*f;
   let dMin = Infinity;
   let dMax = -Infinity;
   let aMin = Infinity;
   let aMax = -Infinity;
   for ( const [ i, j ] of [ [ 0, 0 ], [ w - 1, 0 ], [ 0, h - 1 ], [ w - 1, h - 1 ] ] )
   {
      const x = MLRBlockCentre( i, f, maps.fullWidth );
      const y = MLRBlockCentre( j, f, maps.fullHeight );
      dMin = Math.min( dMin, x*nx + y*ny );
      dMax = Math.max( dMax, x*nx + y*ny );
      aMin = Math.min( aMin, x*ux + y*uy );
      aMax = Math.max( aMax, x*ux + y*uy );
   }
   const bins = Math.floor( (dMax - dMin)/step ) + 1;
   const segs = Math.floor( (aMax - aMin)/segLength ) + 1;
   const sum = new Float64Array( bins*segs );
   const cnt = new Float64Array( bins*segs );
   const cap = scratch.cap;
   for ( let j = 0, q = 0; j < h; ++j )
   {
      const y = MLRBlockCentre( j, f, maps.fullHeight );
      for ( let i = 0; i < w; ++i, ++q )
      {
         if ( !valid[q] )
            continue;
         const x = MLRBlockCentre( i, f, maps.fullWidth );
         const k = Math.floor( (x*nx + y*ny - dMin)/step );
         const g = Math.floor( (x*ux + y*uy - aMin)/segLength );
         const v = S[q];
         sum[g*bins + k] += (v < cap) ? v : cap;
         cnt[g*bins + k] += 1;
      }
   }
   // per segment: high-passed, normalised profile
   const Z = new Float64Array( bins*segs ).fill( NaN );
   const runWindow = new Float64Array( 2*MLR_SPIKE_HIGHPASS_BINS + 1 );
   const P = new Float64Array( bins );
   const Hp = new Float64Array( bins );
   for ( let g = 0; g < segs; ++g )
   {
      const row = g*bins;
      for ( let k = 0; k < bins; ++k )
         P[k] = (cnt[row + k] >= 4) ? sum[row + k]/cnt[row + k] : NaN;
      const finite = [];
      for ( let k = 0; k < bins; ++k )
      {
         Hp[k] = NaN;
         if ( P[k] !== P[k] )
            continue;
         let n = 0;
         for ( let o = -MLR_SPIKE_HIGHPASS_BINS; o <= MLR_SPIKE_HIGHPASS_BINS; ++o )
         {
            if ( o >= -1 && o <= 1 )
               continue;
            const kk = k + o;
            if ( kk < 0 || kk >= bins )
               continue;
            const v = P[kk];
            if ( v === v )
               runWindow[n++] = v;
         }
         if ( n >= 6 )
         {
            Hp[k] = P[k] - MLRMedianInPlace( runWindow.subarray( 0, n ) );
            finite.push( Hp[k] );
         }
      }
      if ( finite.length < 20 )
         continue;
      const sigma = MLRMADSigma( finite );
      if ( !(sigma > 0) )
         continue;
      for ( let k = 0; k < bins; ++k )
         if ( Hp[k] === Hp[k] )
            Z[row + k] = Hp[k]/sigma;
   }
   // the best run of consecutive segments per bin
   const values = new Float64Array( bins ).fill( NaN );
   for ( let k = 0; k < bins; ++k )
   {
      let best = -Infinity;
      for ( let a = 0; a < segs; ++a )
      {
         let s = 0;
         for ( let len = 1; len <= 6 && a + len <= segs; ++len )
         {
            const z = Z[(a + len - 1)*bins + k];
            if ( z !== z )
               break;
            s += z;
            if ( len >= 2 && s/Math.sqrt( len ) > best )
               best = s/Math.sqrt( len );
         }
      }
      if ( best > -Infinity )
         values[k] = best;
   }
   return { d0: dMin + step/2, step, values, sigma: 1, nx, ny };
}

/*
 * The spike search of design 7.7 step 5 on the maps (see the file header).
 *
 * maps: MLRMaps at the fit factor (mean maps used).
 * options: anglesDeg (the vane angles; required), skyModels (per channel;
 *          fitted here when absent), stars ([ { x, y, r } ] masked: detected
 *          candidates), searchDeg (2), stepDeg (0.25), z (6), perAngle (4),
 *          frame ({ x0, y0, x1, y1 } where a crossing may lie; default the
 *          image), sigmaMinimum (the map's own sky noise floor).
 * Returns { lines: [ { baseDeg, angleDeg, offset, z, nx, ny } ], crossings:
 *           [ { x, y, z, lines: [ two lines ], sides: [ excess ] } ] }.
 */
function MLRSpikeSearch( maps, options )
{
   const angles = MLROption( options, "anglesDeg", [] );
   const none = { lines: [], crossings: [] };
   if ( angles.length < 2 )
      return none;
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const n = w*h;
   const searchDeg = MLROption( options, "searchDeg", MLR_SPIKE_SEARCH_DEG );
   const stepDeg = MLROption( options, "stepDeg", MLR_SPIKE_SEARCH_STEP_DEG );
   const zMin = MLROption( options, "z", MLR_SPIKE_SEARCH_Z );
   const perAngle = MLROption( options, "perAngle", MLR_SPIKE_PER_ANGLE );
   const frame = MLROption( options, "frame", { x0: -0.5, y0: -0.5, x1: maps.fullWidth - 0.5, y1: maps.fullHeight - 0.5 } );
   let skyModels = MLROption( options, "skyModels", null );
   if ( skyModels === null )
   {
      skyModels = [];
      for ( let c = 0; c < maps.channels; ++c )
         skyModels.push( MLRFitSkyModel( (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c], w, h, {
            factor: f, fullWidth: maps.fullWidth, fullHeight: maps.fullHeight,
            mask: (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[c] : null,
            meanMap: maps.mean[c] } ) );
   }
   // the summed sky-subtracted mean map, detected stars masked
   const S = new Float64Array( n );
   for ( let c = 0; c < maps.channels; ++c )
   {
      const sky = MLRRenderSkyModel( skyModels[c], f );
      const m = maps.mean[c];
      for ( let q = 0; q < n; ++q )
         S[q] += m[q] - sky[q];
   }
   const valid = new Uint8Array( n ).fill( 1 );
   for ( const st of MLROption( options, "stars", [] ) )
   {
      const r = (st.r > 0 ? st.r/f : 0) + MLR_SPIKE_STAR_MASK_BLOCKS;
      const ci = MLRToReduced( st.x, f );
      const cj = MLRToReduced( st.y, f );
      for ( let j = Math.max( 0, Math.floor( cj - r ) ); j <= Math.min( h - 1, Math.ceil( cj + r ) ); ++j )
         for ( let i = Math.max( 0, Math.floor( ci - r ) ); i <= Math.min( w - 1, Math.ceil( ci + r ) ); ++i )
            if ( (i - ci)*(i - ci) + (j - cj)*(j - cj) <= r*r )
               valid[j*w + i] = 0;
   }
   for ( let q = 0; q < n; ++q )
      if ( !(S[q] === S[q]) )
         valid[q] = 0;
   // a region ({ x, y, r }): only the cells within it are integrated
   const region = MLROption( options, "region", null );
   if ( region !== null )
      for ( let j = 0, q = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i, ++q )
            if ( Math.hypot( MLRBlockCentre( i, f, maps.fullWidth ) - region.x, MLRBlockCentre( j, f, maps.fullHeight ) - region.y ) > region.r )
               valid[q] = 0;
   // the zero border of a registered master (and two blocks about it) is
   // not data
   const zero = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
   {
      let allZero = true;
      for ( let c = 0; c < maps.channels && allZero; ++c )
         allZero = maps.mean[c][q] === 0;
      zero[q] = allZero ? 1 : 0;
   }
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
         if ( zero[j*w + i] )
            for ( let dj = -2; dj <= 2; ++dj )
               for ( let di = -2; di <= 2; ++di )
               {
                  const ii = i + di;
                  const jj = j + dj;
                  if ( ii >= 0 && jj >= 0 && ii < w && jj < h )
                     valid[jj*w + ii] = 0;
               }
   const kept = [];
   for ( let q = 0; q < n; ++q )
      if ( valid[q] )
         kept.push( S[q] );
   const med = (kept.length > 0) ? MLRMedian( kept ) : 0;
   const scratch = { cap: med + MLR_SPIKE_CAP_SIGMA*((kept.length > 0) ? MLRMADSigma( kept ) : 0) };

   // lines: per vane angle, the trial angles; peaks merged across the trial
   // angles (one line per offset, the strongest trial)
   const lines = [];
   for ( const base of angles )
   {
      const found = [];
      for ( let a = -searchDeg; a <= searchDeg + 1e-9; a += stepDeg )
      {
         const p = MLRSpikeProfile( S, valid, maps, base + a, scratch );
         if ( !(p.sigma > 0) )
            continue;
         const H = p.values;
         for ( let k = 1; k < H.length - 1; ++k )
         {
            const v = H[k];
            if ( !(v >= zMin*p.sigma) || !(v >= H[k - 1]) || !(v > H[k + 1]) )
               continue;
            // parabolic peak offset
            const den = H[k - 1] - 2*v + H[k + 1];
            const o = (den < 0 && H[k - 1] === H[k - 1] && H[k + 1] === H[k + 1]) ?
                      Math.max( -0.5, Math.min( 0.5, 0.5*(H[k - 1] - H[k + 1])/den ) ) : 0;
            found.push( { baseDeg: base, angleDeg: base + a, offset: p.d0 + (k + o)*p.step, z: v/p.sigma,
                          nx: p.nx, ny: p.ny } );
         }
      }
      found.sort( ( x, y ) => (y.z - x.z) || (x.offset - y.offset) );
      const kept = [];
      for ( const L of found )
      {
         // the same line seen at another trial angle: within 4 blocks of a
         // kept line where both cross the frame centre region
         let same = false;
         for ( const K of kept )
         {
            const cx = (maps.fullWidth - 1)/2;
            const cy = (maps.fullHeight - 1)/2;
            const dL = cx*L.nx + cy*L.ny - L.offset;
            const dK = cx*K.nx + cy*K.ny - K.offset;
            if ( Math.abs( dL - dK ) <= 4*f )
               same = true;
         }
         if ( !same )
            kept.push( L );
         if ( kept.length >= perAngle )
            break;
      }
      for ( const L of kept )
         lines.push( L );
   }

   // crossings with the both-sides test along each line
   const Sample = ( x, y ) =>
   {
      const i = Math.round( MLRToReduced( x, f ) );
      const j = Math.round( MLRToReduced( y, f ) );
      if ( i < 0 || j < 0 || i >= w || j >= h )
         return NaN;
      const q = j*w + i;
      return valid[q] ? S[q] : NaN;
   };
   function SideExcess( L, x, y, sign )
   {
      // along the line from the crossing: the excess over the parallels at
      // +/- 3 to 6 blocks, position by position (so the halo's own fall
      // along the line cancels), near (4 to 30 blocks: a replaced core,
      // flat out to 90 px on the contributed frames, takes at most a third
      // of it) and far (30 to 80 blocks); the median difference and its
      // standard error
      const ux = L.ny;
      const uy = -L.nx;
      const parts = [];
      for ( const [ a, b ] of [ [ 4, 30 ], [ 30, 80 ] ] )
      {
         const d = [];
         for ( let s = a; s <= b; s += 0.5 )
         {
            const px = x + sign*s*f*ux;
            const py = y + sign*s*f*uy;
            const v = Sample( px, py );
            if ( v !== v )
               continue;
            const off = [];
            for ( const o of [ -6, -4.5, -3, 3, 4.5, 6 ] )
            {
               const u = Sample( px + o*f*L.nx, py + o*f*L.ny );
               if ( u === u )
                  off.push( u );
            }
            if ( off.length >= 3 )
               d.push( v - MLRMedian( off ) );
         }
         parts.push( (d.length >= 6) ? { excess: MLRMedian( d ), sigma: 1.2533*MLRMADSigma( d )/Math.sqrt( d.length ) } :
                                       { excess: NaN, sigma: NaN } );
      }
      return parts;
   }
   const crossings = [];
   const pairs = [];
   for ( let a = 0; a < lines.length; ++a )
      for ( let b = a + 1; b < lines.length; ++b )
      {
         const A = lines[a];
         const B = lines[b];
         if ( A.baseDeg === B.baseDeg )
            continue;
         const det = A.nx*B.ny - A.ny*B.nx;
         if ( Math.abs( det ) < 0.2 )
            continue;
         const x = (A.offset*B.ny - B.offset*A.ny)/det;
         const y = (A.nx*B.offset - B.nx*A.offset)/det;
         if ( !(x >= frame.x0 && x <= frame.x1 && y >= frame.y0 && y <= frame.y1) )
            continue;
         let ok = true;
         const sides = [];
         const detail = [];
         for ( const L of [ A, B ] )
            for ( const sign of [ -1, 1 ] )
            {
               const p = SideExcess( L, x, y, sign );
               const near = p[0];
               const far = p[1];
               sides.push( near.excess );
               detail.push( [ near.excess, near.sigma, far.excess, far.sigma ] );
               // present near the crossing on this side (2 sigma) ...
               if ( !(near.excess > 2*near.sigma) )
                  ok = false;
               // ... and not rising away from it (where the far part is
               // measured, within its own 2 sigma)
               if ( far.excess === far.excess && !(near.excess > far.excess - 2*far.sigma) )
                  ok = false;
            }
         pairs.push( { x, y, ok, sides, detail, z: Math.min( A.z, B.z ) } );
         if ( ok )
            crossings.push( { x, y, z: Math.min( A.z, B.z ), lines: [ A, B ], sides } );
      }
   crossings.sort( ( p, q ) => (q.z - p.z) || (p.x - q.x) );
   return { lines, crossings, pairs };
}

// ----------------------------------------------------------------------------
// Refinement at full resolution
// ----------------------------------------------------------------------------

/*
 * The radius of a replaced (noise-free) patch about (x, y): the largest r up
 * to which every 1 px ring of the channel sum has zero scatter (at least 12
 * pixels per ring), searched to rMax (200 px). 0 when the centre is not flat.
 */
function MLRReplacedPatchRadius( channels, width, height, x, y, rMax )
{
   const R = Math.min( rMax || 200, Math.min( width, height )/2 );
   const cx = Math.round( x );
   const cy = Math.round( y );
   let radius = 0;
   for ( let r = 1; r <= R; ++r )
   {
      const values = [];
      for ( let dy = -r; dy <= r; ++dy )
         for ( let dx = -r; dx <= r; ++dx )
         {
            const d = Math.sqrt( dx*dx + dy*dy );
            if ( d < r - 0.5 || d >= r + 0.5 )
               continue;
            const px = cx + dx;
            const py = cy + dy;
            if ( px < 0 || py < 0 || px >= width || py >= height )
               continue;
            let v = 0;
            for ( const c of channels )
               v += c[py*width + px];
            // a masked (NaN) pixel is not part of a ring (M9b: the spike
            // refinement masks the model's vane strips)
            if ( v === v )
               values.push( v );
         }
      if ( values.length < 12 )
         continue;
      let lo = Infinity;
      let hi = -Infinity;
      for ( const v of values )
      {
         lo = Math.min( lo, v );
         hi = Math.max( hi, v );
      }
      if ( hi - lo > 1e-6*Math.max( Math.abs( hi ), 1e-12 ) )
         break;
      radius = r;
   }
   return radius;
}

/*
 * Refines a spike crossing at full resolution (see the file header).
 *
 * crossing: { x, y, lines: [ { angleDeg } ... ] } (MLRSpikeSearch()), or any
 *           { x, y } with options.anglesDeg.
 * options: anglesDeg, rCore (0), rInner (the patch edge or max( 1.5 rCore,
 *          8 px )), segment (32 px), halfWidth (8 px), snr (3), fillMasked
 *          (false; M9b: offsets that a masked (NaN) strip leaves empty, up
 *          to half of them, are left out of the statistics and the peak).
 * Returns { found, x, y, sigma, patchRadius, rInner, lines: [ { angleDeg,
 *           x, y, dx, dy, count, rms, sigmaOffset } ], flux (a lower bound:
 *           the channel sum within 3 rInner outside rInner) }.
 */
function MLRSpikeRefine( channels, width, height, crossing, options )
{
   const segment0 = MLROption( options, "segment", MLR_SPIKE_SEGMENT );
   const halfWidth = MLROption( options, "halfWidth", 8 );
   const snrMin = MLROption( options, "snr", MLR_SPIKE_SEGMENT_SNR );
   const rCore = MLROption( options, "rCore", 0 );
   const fillMasked = MLROption( options, "fillMasked", false );
   const angles = (crossing.lines !== undefined) ? crossing.lines.map( L => L.angleDeg ) :
                  MLROption( options, "anglesDeg", [] );
   const none = { found: false, x: NaN, y: NaN, sigma: NaN, patchRadius: 0, rInner: 0, lines: [], flux: 0 };
   if ( angles.length < 2 )
      return none;
   let image = channels[0];
   if ( channels.length > 1 )
   {
      image = new Float64Array( width*height );
      for ( const c of channels )
         for ( let k = 0; k < image.length; ++k )
            image[k] += c[k];
   }
   const rLimit = 0.45*Math.min( width, height );
   // two passes (M9): a wide cross-section about the search's crossing (its
   // lines are good to a few blocks), then +/- halfWidth about the first
   // pass's intersection, with the patch measured there
   const wide = MLROption( options, "wideHalfWidth", Math.max( halfWidth, 40 ) );
   let x0 = crossing.x;
   let y0 = crossing.y;
   let patch = 0;
   let rInner = 0;
   let lines = [];
   let angleList = angles;
   for ( let pass = 0; pass < 2; ++pass )
   {
      const hw = (pass === 0) ? wide : halfWidth;
      patch = MLRReplacedPatchRadius( channels, width, height, x0, y0, 200 );
      rInner = MLROption( options, "rInner", Math.max( patch + 4, 1.5*rCore, 8 ) );
      lines = [];
      for ( const deg of angleList )
      {
         const theta = deg*Math.PI/180;
         const ux = Math.cos( theta );
         const uy = Math.sin( theta );
         const vx = -uy;
         const vy = ux;
         const s = [];
         const t = [];
         for ( const side of [ -1, 1 ] )
         {
            let d = rInner;
            let L = segment0;
            while ( d < rLimit )
            {
               const count = Math.round( 2*hw/0.5 );
               const prof = new Float64Array( count + 1 );
               const nprof = new Int32Array( count + 1 );
               for ( let a = d; a < d + L; a += 1 )
               {
                  const px = x0 + side*a*ux;
                  const py = y0 + side*a*uy;
                  for ( let k = 0; k <= count; ++k )
                  {
                     const o = -hw + 0.5*k;
                     const v = MLRSpikeSample( image, width, height, px + o*vx, py + o*vy );
                     if ( v === v )
                     {
                        prof[k] += v;
                        ++nprof[k];
                     }
                  }
               }
               let complete = true;
               let empty = 0;
               for ( let k = 0; k <= count; ++k )
               {
                  if ( nprof[k] === 0 )
                  {
                     complete = false;
                     ++empty;
                  }
                  else
                     prof[k] /= nprof[k];
               }
               if ( !complete )
               {
                  // M9b: offsets that no sample reached lie in a masked strip
                  // parallel to the line (the model's vane shadows, design
                  // 7.7 step 6): up to half of them are left out of the
                  // statistics and the peak. More: the frame edge
                  if ( !fillMasked || 2*empty > count + 1 )
                     break;
               }
               // the statistics and the peak over the offsets with samples
               // (all of them unless a strip was masked)
               let best = -1;
               for ( let k = 1; k < count; ++k )
                  if ( nprof[k] > 0 && nprof[k - 1] > 0 && nprof[k + 1] > 0 && (best < 0 || prof[k] > prof[best]) )
                     best = k;
               if ( best < 0 )
                  best = 1;
               let valid = prof;
               if ( !complete )
               {
                  valid = [];
                  for ( let k = 0; k <= count; ++k )
                     if ( nprof[k] > 0 )
                        valid.push( prof[k] );
               }
               const med = MLRMedian( valid );
               const sigma = MLRMADSigma( valid );
               const snr = (sigma > 0) ? (prof[best] - med)/sigma : 0;
               if ( snr >= snrMin && best > 0 && best < count )
               {
                  const fm = prof[best - 1];
                  const fp = prof[best + 1];
                  const den = fm - 2*prof[best] + fp;
                  const off = (den < 0) ? Math.max( -0.5, Math.min( 0.5, 0.5*(fm - fp)/den ) ) : 0;
                  s.push( side*(d + L/2) );
                  t.push( -hw + 0.5*(best + off) );
                  d += L;
                  L = segment0;
               }
               else if ( !(sigma > 1e-6*Math.abs( med )) )
               {
                  // a flat (replaced) region: skip it
                  d += L;
                  L = segment0;
               }
               else
               {
                  // too faint here: a longer segment from the same start, up to
                  // 16 times the first; beyond that the start moves on
                  L *= 2;
                  if ( L > 16*segment0 )
                  {
                     d += segment0;
                     L = segment0;
                  }
                  if ( d + L > rLimit )
                     break;
               }
            }
         }
         const fit = MLRSpikeLineFit( s, t );
         if ( fit === null || fit.count < 4 )
            continue;
         const px = x0 - fit.a*uy;
         const py = y0 + fit.a*ux;
         const phi = theta + Math.atan( fit.b );
         // the ridge segments on each arm (M9b: design 7.7 step 6 asks for 8
         // segments on at least two arms)
         let minus = 0;
         let plus = 0;
         for ( const v of s )
            if ( v < 0 )
               ++minus;
            else
               ++plus;
         lines.push( { angleDeg: phi*180/Math.PI, x: px, y: py, dx: Math.cos( phi ), dy: Math.sin( phi ),
                       count: fit.count, rms: fit.rms, sigmaOffset: Math.max( 0.05, fit.rms/Math.sqrt( Math.max( 1, fit.count ) ) ),
                       arms: [ minus, plus ] } );
      }
      if ( lines.length < 2 )
         return Object.assign( none, { lines, patchRadius: patch, rInner } );
      const Xp = MLRSpikeIntersect( lines );
      if ( Xp === null )
         return Object.assign( none, { lines, patchRadius: patch, rInner } );
      if ( pass === 0 )
      {
         x0 = Xp.x;
         y0 = Xp.y;
         angleList = lines.map( L => L.angleDeg );
      }
   }
   const X = MLRSpikeIntersect( lines );
   if ( X === null )
      return Object.assign( none, { lines, patchRadius: patch, rInner } );
   // a lower bound on the flux: the channel sum in the annulus rInner to
   // 3 rInner, sky not subtracted beyond the annulus' own median edge
   let flux = 0;
   const R2 = 3*rInner;
   const edge = [];
   for ( let y = Math.max( 0, Math.floor( X.y - R2 - 2 ) ); y <= Math.min( height - 1, Math.ceil( X.y + R2 + 2 ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( X.x - R2 - 2 ) ); x <= Math.min( width - 1, Math.ceil( X.x + R2 + 2 ) ); ++x )
      {
         const r = Math.hypot( x - X.x, y - X.y );
         if ( r >= R2 && r < R2 + 2 )
            edge.push( image[y*width + x] );
      }
   const level = (edge.length > 0) ? MLRMedian( edge ) : 0;
   for ( let y = Math.max( 0, Math.floor( X.y - R2 ) ); y <= Math.min( height - 1, Math.ceil( X.y + R2 ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( X.x - R2 ) ); x <= Math.min( width - 1, Math.ceil( X.x + R2 ) ); ++x )
      {
         const r = Math.hypot( x - X.x, y - X.y );
         if ( r >= rInner && r < R2 )
            flux += Math.max( 0, image[y*width + x] - level );
      }
   return { found: true, x: X.x, y: X.y, sigma: X.sigma, patchRadius: patch, rInner, lines, flux };
}

/*
 * Weighted least-squares intersection of lines { x, y, dx, dy, sigmaOffset }:
 * { x, y, sigma } or null.
 */
function MLRSpikeIntersect( lines )
{
   let a11 = 0;
   let a12 = 0;
   let a22 = 0;
   let b1 = 0;
   let b2 = 0;
   for ( const L of lines )
   {
      const nx = -L.dy;
      const ny = L.dx;
      const w = 1/Math.max( 1e-6, L.sigmaOffset*L.sigmaOffset );
      a11 += w*nx*nx;
      a12 += w*nx*ny;
      a22 += w*ny*ny;
      const c = nx*L.x + ny*L.y;
      b1 += w*nx*c;
      b2 += w*ny*c;
   }
   const det = a11*a22 - a12*a12;
   if ( !(det > 0) )
      return null;
   return { x: (a22*b1 - a12*b2)/det, y: (a11*b2 - a12*b1)/det, sigma: Math.sqrt( (a11 + a22)/det ) };
}

/*
 * The pixels on a flat top about (x, y) in channel c (design 7.7 step 3: a
 * star with five or more is saturated for the flux check): the count of
 * pixels within radius r whose value is within MLR_SPIKE_FLAT_TOP (relative)
 * of the largest value there.
 */
function MLRFlatTopCount( channels, width, height, x, y, r, c )
{
   const a = channels[(c >= 0 && c < channels.length) ? c : 0];
   const R = Math.max( 2, r );
   let peak = -Infinity;
   const x0 = Math.max( 0, Math.floor( x - R ) );
   const x1 = Math.min( width - 1, Math.ceil( x + R ) );
   const y0 = Math.max( 0, Math.floor( y - R ) );
   const y1 = Math.min( height - 1, Math.ceil( y + R ) );
   for ( let py = y0; py <= y1; ++py )
      for ( let px = x0; px <= x1; ++px )
         if ( (px - x)*(px - x) + (py - y)*(py - y) <= R*R && a[py*width + px] > peak )
            peak = a[py*width + px];
   if ( !(peak > 0) )
      return 0;
   let n = 0;
   for ( let py = y0; py <= y1; ++py )
      for ( let px = x0; px <= x1; ++px )
         if ( (px - x)*(px - x) + (py - y)*(py - y) <= R*R && a[py*width + px] >= peak*(1 - MLR_SPIKE_FLAT_TOP) )
            ++n;
   return n;
}

// ----------------------------------------------------------------------------
// The M7 spike search about a candidate (moved here from MLRSourceLocate.js)
// ----------------------------------------------------------------------------

/*
 * Bilinear value of a full-resolution image at (x, y); NaN outside.
 */
function MLRSpikeSample( image, width, height, x, y )
{
   if ( !(x >= 0 && y >= 0 && x <= width - 1 && y <= height - 1) )
      return NaN;
   const i = Math.min( width - 2, Math.floor( x ) );
   const j = Math.min( height - 2, Math.floor( y ) );
   const fx = x - i;
   const fy = y - j;
   const a = image[j*width + i];
   const b = image[j*width + i + 1];
   const c = image[(j + 1)*width + i];
   const d = image[(j + 1)*width + i + 1];
   return (a + fx*(b - a)) + fy*((c + fx*(d - c)) - (a + fx*(b - a)));
}

/*
 * Ridge points of one line through (x0, y0) at angle theta (radians): for
 * every distance d in [rInner, rOuter] on both sides, the cross-section
 * across the line within +/- halfWidth(d) of the prediction a + b d is
 * sampled every 0.25 px, and the ridge is its maximum, refined by a parabola,
 * when it stands MLR_SPIKE_MIN_SNR robust sigmas above the cross-section's
 * median. Returns { s: [], t: [], excess: [] } (s the signed distance along
 * the line, t the offset across it).
 */
function MLRSpikePoints( image, width, height, x0, y0, theta, rInner, rOuter, a, b, halfWidth )
{
   const ux = Math.cos( theta );
   const uy = Math.sin( theta );
   const vx = -uy;
   const vy = ux;
   const out = { s: [], t: [], excess: [] };
   for ( const side of [ -1, 1 ] )
      for ( let d = rInner; d <= rOuter; d += 1 )
      {
         const s = side*d;
         const t0 = a + b*s;
         const hw = halfWidth( d );
         const px = x0 + s*ux;
         const py = y0 + s*uy;
         const values = [];
         let best = -Infinity;
         let bestK = -1;
         const count = Math.round( 2*hw/0.25 );
         for ( let k = 0; k <= count; ++k )
         {
            const t = t0 - hw + 0.25*k;
            const v = MLRSpikeSample( image, width, height, px + t*vx, py + t*vy );
            values.push( v );
            if ( v > best )
            {
               best = v;
               bestK = k;
            }
         }
         if ( bestK <= 0 || bestK >= count || values.some( v => !(v === v) ) )
            continue;
         const med = MLRMedian( values );
         const sigma = MLRMADSigma( values );
         if ( !(sigma > 0) || !((best - med)/sigma >= MLR_SPIKE_MIN_SNR) )
            continue;
         const fm = values[bestK - 1];
         const fp = values[bestK + 1];
         const den = fm - 2*best + fp;
         const off = (den < 0) ? Math.max( -0.5, Math.min( 0.5, 0.5*(fm - fp)/den ) ) : 0;
         out.s.push( s );
         out.t.push( t0 - hw + 0.25*(bestK + off) );
         out.excess.push( best - med );
      }
   return out;
}

/*
 * Robust straight-line fit t = a + b s (biweight, five passes).
 * Returns { a, b, rms, count } or null.
 */
function MLRSpikeLineFit( s, t )
{
   const n = s.length;
   if ( n < 3 )
      return null;
   let w = new Float64Array( n ).fill( 1 );
   let a = 0;
   let b = 0;
   for ( let pass = 0; pass <= MLR_SPIKE_IRLS_PASSES; ++pass )
   {
      let sw = 0;
      let ss = 0;
      let st = 0;
      let sss = 0;
      let sst = 0;
      for ( let k = 0; k < n; ++k )
      {
         sw += w[k];
         ss += w[k]*s[k];
         st += w[k]*t[k];
         sss += w[k]*s[k]*s[k];
         sst += w[k]*s[k]*t[k];
      }
      const det = sw*sss - ss*ss;
      if ( !(det > 0) )
         return null;
      b = (sw*sst - ss*st)/det;
      a = (st - b*ss)/sw;
      if ( pass === MLR_SPIKE_IRLS_PASSES )
         break;
      const r = new Float64Array( n );
      for ( let k = 0; k < n; ++k )
         r[k] = t[k] - a - b*s[k];
      const scale = Math.max( MLRMADSigma( r ), 0.02 );
      for ( let k = 0; k < n; ++k )
      {
         const u = r[k]/(MLR_BIWEIGHT_C*scale);
         const q = 1 - u*u;
         w[k] = (q > 0) ? q*q : 0;
      }
   }
   let rss = 0;
   let sw = 0;
   let used = 0;
   for ( let k = 0; k < n; ++k )
   {
      const r = t[k] - a - b*s[k];
      rss += w[k]*r*r;
      sw += w[k];
      if ( w[k] > 0 )
         ++used;
   }
   return { a, b, rms: (sw > 0) ? Math.sqrt( rss/sw ) : NaN, count: used };
}

/*
 * The source position from the diffraction-spike lines (design 7.7 step
 * 5): each line is fitted to the spike ridge on both sides of the star, at
 * the train's vane angles +/- 2 degrees, and the lines are intersected.
 *
 * channels: full-resolution channels (summed); (x0, y0) the seed.
 * options: anglesDeg (the vane or spike angles; required), searchDeg (2),
 *          rInner (px; default 3 rCore, at least 4), rOuter (default 12
 *          rInner, within the frame), seedError (px, 8), rCore.
 * A spike is present when its ridge stands MLR_SPIKE_CONTRAST times above
 * the ridge found 10 degrees off it (the halo alone also peaks across a
 * section through the star).
 * Returns { found, spikesPresent, x, y, sigma, lines: [ { angleDeg, x, y,
 *           count, rms, contrast } ] }.
 */
function MLRSpikeCentre( channels, width, height, x0, y0, options )
{
   const angles = MLROption( options, "anglesDeg", [] );
   const searchDeg = MLROption( options, "searchDeg", MLR_SPIKE_SEARCH_DEG );
   const rCore = MLROption( options, "rCore", 0 );
   const rInner = MLROption( options, "rInner", Math.max( 4, 3*rCore ) );
   const rOuter = MLROption( options, "rOuter", Math.min( 12*rInner, 0.45*Math.min( width, height ) ) );
   const seedError = MLROption( options, "seedError", 8 );
   const none = { found: false, spikesPresent: false, x: NaN, y: NaN, sigma: NaN, lines: [] };
   if ( angles.length === 0 )
      return none;
   // the channel sum
   let image = channels[0];
   if ( channels.length > 1 )
   {
      image = new Float64Array( width*height );
      for ( const c of channels )
         for ( let k = 0; k < image.length; ++k )
            image[k] += c[k];
   }
   const tanSearch = Math.tan( searchDeg*Math.PI/180 );
   const lines = [];
   function Line( theta )
   {
      // pass 1: wide window about the seed; pass 2: +/- 3 px about the line
      const p1 = MLRSpikePoints( image, width, height, x0, y0, theta, rInner, rOuter, 0, 0,
                                 d => seedError + d*tanSearch + 2 );
      const f1 = MLRSpikeLineFit( p1.s, p1.t );
      if ( f1 === null || f1.count < MLR_SPIKE_MIN_POINTS || Math.abs( f1.b ) > tanSearch )
         return null;
      const p2 = MLRSpikePoints( image, width, height, x0, y0, theta, rInner, rOuter, f1.a, f1.b, () => 3 );
      const f2 = MLRSpikeLineFit( p2.s, p2.t );
      if ( f2 === null || f2.count < MLR_SPIKE_MIN_POINTS || Math.abs( f2.b ) > tanSearch )
         return null;
      const excess = MLRMedian( p2.excess );
      return { fit: f2, excess };
   }
   for ( const deg of angles )
   {
      const theta = deg*Math.PI/180;
      const on = Line( theta );
      if ( on === null )
         continue;
      const off = Line( theta + 10*Math.PI/180 );
      const contrast = (off !== null && off.excess > 0) ? on.excess/off.excess : Infinity;
      const ux = Math.cos( theta );
      const uy = Math.sin( theta );
      // the line: the point seed + a v, the direction u turned by atan( b )
      const px = x0 - on.fit.a*uy;
      const py = y0 + on.fit.a*ux;
      const phi = theta + Math.atan( on.fit.b );
      lines.push( { angleDeg: phi*180/Math.PI, x: px, y: py, dx: Math.cos( phi ), dy: Math.sin( phi ),
                    count: on.fit.count, rms: on.fit.rms, contrast,
                    sigmaOffset: on.fit.rms/Math.sqrt( Math.max( 1, on.fit.count ) ) } );
   }
   if ( lines.length < 2 )
      return Object.assign( none, { lines } );
   // least-squares intersection: Sum ( n_i . (X - P_i) )^2, n_i the normals
   let a11 = 0;
   let a12 = 0;
   let a22 = 0;
   let b1 = 0;
   let b2 = 0;
   for ( const L of lines )
   {
      const nx = -L.dy;
      const ny = L.dx;
      const w = 1/Math.max( 1e-6, L.sigmaOffset*L.sigmaOffset );
      a11 += w*nx*nx;
      a12 += w*nx*ny;
      a22 += w*ny*ny;
      const c = nx*L.x + ny*L.y;
      b1 += w*nx*c;
      b2 += w*ny*c;
   }
   const det = a11*a22 - a12*a12;
   if ( !(det > 0) )
      return Object.assign( none, { lines } );
   const x = (a22*b1 - a12*b2)/det;
   const y = (a11*b2 - a12*b1)/det;
   const sigma = Math.sqrt( (a11 + a22)/det );
   const spikesPresent = lines.filter( L => L.contrast >= MLR_SPIKE_CONTRAST ).length >= 2;
   return { found: true, spikesPresent, x, y, sigma, lines };
}

/*
 * True when the core of a measured star looks replaced or clipped (see the
 * file header): not saturated, and the brightest pixel within 1.5 px of its
 * centre is below half the brightest within 2 rCore (a dark patch inside a
 * bright rim), or the central 5 x 5 pixels are flat (no scatter: a
 * noise-free patch).
 */
function MLRCoreLooksReplaced( channels, width, height, star )
{
   if ( star.isSaturated )
      return false;
   const r = Math.max( 3, 2*(star.rCore || 0) );
   const cx = Math.round( star.x );
   const cy = Math.round( star.y );
   let peak = -Infinity;
   let central = -Infinity;
   const centre = [];
   for ( let y = Math.max( 0, Math.floor( cy - r ) ); y <= Math.min( height - 1, Math.ceil( cy + r ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( cx - r ) ); x <= Math.min( width - 1, Math.ceil( cx + r ) ); ++x )
      {
         let v = 0;
         for ( const c of channels )
            v += c[y*width + x];
         const d2 = (x - star.x)*(x - star.x) + (y - star.y)*(y - star.y);
         if ( d2 <= r*r && v > peak )
            peak = v;
         if ( d2 <= 1.5*1.5 && v > central )
            central = v;
         if ( Math.abs( x - cx ) <= 2 && Math.abs( y - cy ) <= 2 )
            centre.push( v );
      }
   if ( centre.length === 0 )
      return false;
   return central < 0.5*peak || MLRMADSigma( centre ) === 0;
}

#endif   // __MLRSpikes_js

// ----------------------------------------------------------------------------
// EOF MLRSpikes.js - Released 2026-12-30
