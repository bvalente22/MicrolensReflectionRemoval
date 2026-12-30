// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMaps.js - Released 2026-12-30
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
 * Reduced maps (design section 7.2): block mean, star-suppressed and sigma
 * maps built from row strips, bilinear up-sampling back to full resolution,
 * and the radial-bin and sector index helpers shared by MLRLocal and the
 * lattice fit.
 *
 * Coordinates: full-resolution pixel centres sit at integers. Reduced pixel
 * i covers full-resolution pixels i*f ... min( (i+1)*f, size ) - 1, and its
 * centre is the centre of that range: i*f + (f - 1)/2 for a whole block, and
 * closer to i*f for the partial block at the right or bottom border.
 *
 * Map layout: one Float32Array per channel, row-major, width x height of the
 * reduced grid. The MLRMaps object of design section 6.3 is
 *
 *    { factor, width, height, fullWidth, fullHeight, channels,
 *      mean[], suppressed[], sigma[], quantile[], suppressedMask[] }
 *
 * where quantile[] holds the raw block 25th percentiles and suppressedMask[]
 * (Uint8Array, 1 = replaced) marks the reduced pixels that the neighbour
 * test of section 7.2 replaced in suppressed[]. Downstream fits give those
 * pixels zero weight. Both are additions to the section 6.3 model.
 *
 * Design choices where section 7.2 is silent (documented here, reported):
 *
 * - One MLRMaps object has one factor. The overview mean map (factor bO) and
 *   the fit maps (factor bF) are two MLRMaps objects; the adapter feeds the
 *   same strips to two MLRMapBuilder instances, so the image is still read
 *   once. The 2*bF search grid is MLRReduceMean() of the bF maps.
 * - "Masked" in the suppressed-map rule means: replaced by the median of the
 *   5x5 neighbours (centre excluded) and flagged in suppressedMask[]. The
 *   "sigma" of the 3-sigma test is the larger of 1.4826 x MAD of those
 *   neighbours and the standard error of the block 25th percentile implied
 *   by the neighbours' median sigma-map value (1.3617 sigma/sqrt( n ) for
 *   normal noise; the centre's own sigma is inflated by a star). One pass,
 *   reading the unmodified percentiles, so the result is order-independent.
 * - Sigma map: 1.4826 x MAD about the block median. It is 0 for a block of
 *   one pixel (factor 1); the neighbour test then relies on the neighbour
 *   MAD alone.
 * - Percentiles interpolate linearly between order statistics at position
 *   p*(n - 1).
 * - Bilinear up-sampling extrapolates linearly over the outer half block at
 *   the image border (it does not clamp), so an affine field round-trips
 *   exactly, partial blocks included.
 */

#ifndef __MLRMaps_js
#define __MLRMaps_js

#include "MLRNumerics.js"

#define MLR_MAPS_OVERVIEW_SIZE         2048     // bO = ceil( max(W,H)/2048 )
#define MLR_MAPS_DISC_PER_FACTOR       40       // bF = floor( R0min/40 )
#define MLR_MAPS_MAX_FIT_FACTOR        8
#define MLR_MAPS_DEFAULT_FIT_FACTOR    8        // window class, when R0min is unknown
#define MLR_MAPS_PERCENTILE            0.25
#define MLR_MAPS_SUPPRESS_K            3
#define MLR_MAPS_SUPPRESS_RADIUS       2        // 5x5 neighbourhood
#define MLR_MAPS_GROW_K                0.5      // hysteresis threshold, sigma
#define MLR_MAPS_GROW_PASSES           2
#define MLR_MAPS_Q25_STANDARD_ERROR    1.3617   // sqrt( p(1-p) )/phi( z_p ), p = 1/4, normal
#define MLR_RING_BIN_FRACTION          0.02     // radial bin width max( 1, 0.02 r )
#define MLR_RING_MIN_BIN_WIDTH         1
#define MLR_SECTOR_COUNT               72

// ----------------------------------------------------------------------------
// Factors and coordinates
// ----------------------------------------------------------------------------

/*
 * Reduction factors of section 7.2 for a width x height image:
 *
 *    overview  bO = ceil( max( W, H )/2048 )
 *    fit       bF = clamp( floor( R0min/40 ), 1, 8 )
 *    search    2 bF
 *
 * R0min is the smallest expected ghost-disc radius in full-resolution
 * pixels. When it is unknown (undefined, null or not positive) bF is 8, the
 * window class: the user's cameras show only that class (R5).
 */
function MLRMapFactors( width, height, R0min )
{
   const overview = Math.max( 1, Math.ceil( Math.max( width, height )/MLR_MAPS_OVERVIEW_SIZE ) );
   let fit = MLR_MAPS_DEFAULT_FIT_FACTOR;
   if ( R0min !== undefined && R0min !== null && R0min > 0 )
      fit = Math.min( MLR_MAPS_MAX_FIT_FACTOR, Math.max( 1, Math.floor( R0min/MLR_MAPS_DISC_PER_FACTOR ) ) );
   return { overview, fit, search: 2*fit };
}

/*
 * Number of reduced pixels along an axis of fullSize pixels.
 */
function MLRReducedSize( fullSize, factor )
{
   return Math.ceil( fullSize/factor );
}

/*
 * Full-resolution coordinate of the centre of reduced pixel index along an
 * axis of fullSize pixels (partial last block included).
 */
function MLRBlockCentre( index, factor, fullSize )
{
   const first = index*factor;
   const last = Math.min( first + factor, fullSize ) - 1;
   return (first + last)/2;
}

/*
 * Full-resolution coordinate to reduced coordinate, for the whole-block
 * lattice (exact away from a partial last block).
 */
function MLRToReduced( v, factor )
{
   return (v - (factor - 1)/2)/factor;
}

/*
 * Reduced coordinate to full-resolution coordinate (inverse of
 * MLRToReduced()).
 */
function MLRToFull( u, factor )
{
   return u*factor + (factor - 1)/2;
}

// ----------------------------------------------------------------------------
// Selection on a range
// ----------------------------------------------------------------------------

/*
 * Rearranges a[lo..hi] (inclusive) so that a[k] holds the value it would have
 * after sorting that range, with no larger value before it and no smaller
 * value after it, within the range. Returns a[k]. Same scheme as
 * MLRSelectInPlace(), on a sub-range, so scratch buffers can be reused
 * without allocation.
 */
function MLRSelectRange( a, lo, hi, k )
{
   while ( hi > lo )
   {
      const mid = (lo + hi) >>> 1;
      let t;
      if ( a[mid] < a[lo] )
      {
         t = a[mid]; a[mid] = a[lo]; a[lo] = t;
      }
      if ( a[hi] < a[lo] )
      {
         t = a[hi]; a[hi] = a[lo]; a[lo] = t;
      }
      if ( a[hi] < a[mid] )
      {
         t = a[hi]; a[hi] = a[mid]; a[mid] = t;
      }
      const pivot = a[mid];
      let i = lo;
      let j = hi;
      while ( i <= j )
      {
         while ( a[i] < pivot )
            ++i;
         while ( a[j] > pivot )
            --j;
         if ( i <= j )
         {
            t = a[i]; a[i] = a[j]; a[j] = t;
            ++i;
            --j;
         }
      }
      if ( k <= j )
         hi = j;
      else if ( k >= i )
         lo = i;
      else
         break;
   }
   return a[k];
}

/*
 * Minimum of a[lo..hi] (inclusive).
 */
function MLRRangeMin( a, lo, hi )
{
   let m = a[lo];
   for ( let i = lo + 1; i <= hi; ++i )
      if ( a[i] < m )
         m = a[i];
   return m;
}

/*
 * Median of a[0..n-1]; the prefix is reordered.
 */
function MLRMedianOfPrefix( a, n )
{
   const h = n >>> 1;
   const upper = MLRSelectRange( a, 0, n - 1, h );
   if ( n & 1 )
      return upper;
   let lower = a[0];
   for ( let i = 1; i < h; ++i )
      if ( a[i] > lower )
         lower = a[i];
   return (lower + upper)/2;
}

/*
 * p-th quantile (0 <= p <= 1) of a[0..n-1], interpolated linearly between
 * the order statistics at position p*(n - 1). The prefix is reordered.
 */
function MLRPercentileOfPrefix( a, n, p )
{
   if ( n === 1 )
      return a[0];
   const pos = p*(n - 1);
   const k = Math.min( n - 1, Math.floor( pos ) );
   const t = pos - k;
   const v = MLRSelectRange( a, 0, n - 1, k );
   if ( !(t > 0) || k + 1 > n - 1 )
      return v;
   return v + t*(MLRRangeMin( a, k + 1, n - 1 ) - v);
}

// ----------------------------------------------------------------------------
// Map builder
// ----------------------------------------------------------------------------

/*
 * Builds the reduced maps of one image at one factor from row strips.
 *
 *    let b = new MLRMapBuilder( width, height, channels, factor, options );
 *    b.addStrip( channel, samples, y0, rows );   // any number of calls
 *    let maps = b.finish();                      // MLRMaps
 *
 * samples: array-like of rows*width values (row-major), typically the
 * Float32Array that Image.toFloat32Array( rect, channel ) returns. Strips of
 * one channel must arrive in order and without gaps, starting at row 0; they
 * may have any height and need not align with blocks. Channels are
 * independent and may be interleaved.
 *
 * options:  meanOnly (false)            skip the percentile and sigma maps
 *           percentile (0.25)           block quantile of the suppressed map
 *           suppressK (3), suppressRadius (2), growK (0.5),
 *           growPasses (2)              neighbour test, MLRSuppressOutliers()
 *
 * Memory: one block row (factor x width samples) per channel plus the maps.
 */
var MLRMapBuilder = class
{
   constructor( width, height, channels, factor, options )
   {
      if ( !(width >= 1) || !(height >= 1) || !(channels >= 1) || !(factor >= 1) ||
           width !== Math.floor( width ) || height !== Math.floor( height ) || factor !== Math.floor( factor ) )
         throw new Error( "MLRMapBuilder: invalid geometry " + width + "x" + height + "x" + channels + ", factor " + factor );
      this.factor = factor;
      this.fullWidth = width;
      this.fullHeight = height;
      this.channels = channels;
      this.width = MLRReducedSize( width, factor );
      this.height = MLRReducedSize( height, factor );
      this.meanOnly = MLROption( options, "meanOnly", false );
      this.percentile = MLROption( options, "percentile", MLR_MAPS_PERCENTILE );
      this.suppressK = MLROption( options, "suppressK", MLR_MAPS_SUPPRESS_K );
      this.suppressRadius = MLROption( options, "suppressRadius", MLR_MAPS_SUPPRESS_RADIUS );
      this.growK = MLROption( options, "growK", MLR_MAPS_GROW_K );
      this.growPasses = MLROption( options, "growPasses", MLR_MAPS_GROW_PASSES );

      const cells = this.width*this.height;
      this.mean = [];
      this.quantile = [];
      this.sigma = [];
      this.m_buffer = [];
      this.m_bufferRows = new Int32Array( channels );
      this.m_nextRow = new Int32Array( channels );
      this.m_blockRow = new Int32Array( channels );
      for ( let c = 0; c < channels; ++c )
      {
         this.mean.push( new Float32Array( cells ) );
         this.quantile.push( this.meanOnly ? null : new Float32Array( cells ) );
         this.sigma.push( this.meanOnly ? null : new Float32Array( cells ) );
         this.m_buffer.push( new Float32Array( factor*width ) );
      }
      this.m_scratch = new Float64Array( factor*factor );
      this.m_deviations = new Float64Array( factor*factor );
      this.m_finished = false;
   }

   addStrip( channel, samples, y0, rows )
   {
      if ( this.m_finished )
         throw new Error( "MLRMapBuilder.addStrip(): the maps are already finished" );
      if ( !(channel >= 0 && channel < this.channels) )
         throw new Error( "MLRMapBuilder.addStrip(): invalid channel " + channel );
      if ( y0 !== this.m_nextRow[channel] )
         throw new Error( "MLRMapBuilder.addStrip(): channel " + channel + " expects row " + this.m_nextRow[channel] + ", got " + y0 );
      if ( rows < 0 || y0 + rows > this.fullHeight )
         throw new Error( "MLRMapBuilder.addStrip(): rows " + y0 + " to " + (y0 + rows - 1) + " exceed the image height " + this.fullHeight );
      const W = this.fullWidth;
      if ( samples.length < rows*W )
         throw new Error( "MLRMapBuilder.addStrip(): " + samples.length + " samples for " + rows + " rows of " + W );
      const f = this.factor;
      const buffer = this.m_buffer[channel];
      for ( let r = 0; r < rows; ++r )
      {
         MLRHeartbeat();
         const k = this.m_bufferRows[channel];
         const src = r*W;
         const dst = k*W;
         for ( let x = 0; x < W; ++x )
            buffer[dst + x] = samples[src + x];
         this.m_bufferRows[channel] = k + 1;
         const by = this.m_blockRow[channel];
         const blockRows = Math.min( f, this.fullHeight - by*f );
         if ( k + 1 === blockRows )
         {
            this.m_ProcessBlockRow( channel, by, blockRows );
            this.m_bufferRows[channel] = 0;
            this.m_blockRow[channel] = by + 1;
         }
      }
      this.m_nextRow[channel] = y0 + rows;
   }

   m_ProcessBlockRow( channel, by, blockRows )
   {
      const f = this.factor;
      const W = this.fullWidth;
      const buffer = this.m_buffer[channel];
      const a = this.m_scratch;
      const d = this.m_deviations;
      const meanMap = this.mean[channel];
      const quantileMap = this.quantile[channel];
      const sigmaMap = this.sigma[channel];
      const p = this.percentile;
      for ( let bx = 0; bx < this.width; ++bx )
      {
         const x0 = bx*f;
         const x1 = Math.min( x0 + f, W );
         let n = 0;
         let sum = 0;
         for ( let r = 0; r < blockRows; ++r )
         {
            const row = r*W;
            for ( let x = x0; x < x1; ++x )
            {
               const v = buffer[row + x];
               sum += v;
               a[n++] = v;
            }
         }
         const cell = by*this.width + bx;
         meanMap[cell] = sum/n;
         if ( this.meanOnly )
            continue;
         const median = MLRMedianOfPrefix( a, n );
         for ( let i = 0; i < n; ++i )
         {
            const t = a[i] - median;
            d[i] = (t < 0) ? -t : t;
         }
         sigmaMap[cell] = MLR_MAD_TO_SIGMA*MLRMedianOfPrefix( d, n );
         quantileMap[cell] = MLRPercentileOfPrefix( a, n, p );
      }
   }

   finish()
   {
      if ( this.m_finished )
         throw new Error( "MLRMapBuilder.finish(): already finished" );
      for ( let c = 0; c < this.channels; ++c )
         if ( this.m_nextRow[c] !== this.fullHeight )
            throw new Error( "MLRMapBuilder.finish(): channel " + c + " has " + this.m_nextRow[c] + " of " + this.fullHeight + " rows" );
      this.m_finished = true;
      this.m_buffer = null;

      const suppressed = [];
      const suppressedMask = [];
      if ( !this.meanOnly )
      {
         const f = this.factor;
         const noise = new Float32Array( this.width*this.height );
         for ( let c = 0; c < this.channels; ++c )
         {
            const sigma = this.sigma[c];
            for ( let by = 0, i = 0; by < this.height; ++by )
            {
               MLRHeartbeat();
               const bh = Math.min( f, this.fullHeight - by*f );
               for ( let bx = 0; bx < this.width; ++bx, ++i )
               {
                  const bw = Math.min( f, this.fullWidth - bx*f );
                  noise[i] = MLR_MAPS_Q25_STANDARD_ERROR*sigma[i]/Math.sqrt( bw*bh );
               }
            }
            const s = MLRSuppressOutliers( this.quantile[c], this.width, this.height,
                                           { k: this.suppressK, radius: this.suppressRadius, noise,
                                             growK: this.growK, growPasses: this.growPasses } );
            suppressed.push( s.values );
            suppressedMask.push( s.mask );
         }
      }
      return {
         factor: this.factor,
         width: this.width,
         height: this.height,
         fullWidth: this.fullWidth,
         fullHeight: this.fullHeight,
         channels: this.channels,
         mean: this.mean,
         suppressed: this.meanOnly ? null : suppressed,
         sigma: this.meanOnly ? null : this.sigma,
         quantile: this.meanOnly ? null : this.quantile,
         suppressedMask: this.meanOnly ? null : suppressedMask
      };
   }
};

/*
 * Builds MLRMaps from whole channels at once (tests, and small images).
 * channels: an array of array-likes of width*height samples each.
 * options: those of MLRMapBuilder.
 */
function MLRBuildMaps( channels, width, height, factor, options )
{
   MLRHeartbeat();
   const b = new MLRMapBuilder( width, height, channels.length, factor, options );
   for ( let c = 0; c < channels.length; ++c )
      b.addStrip( c, channels[c], 0, height );
   return b.finish();
}

// ----------------------------------------------------------------------------
// Star suppression
// ----------------------------------------------------------------------------

/*
 * Neighbour test of section 7.2 on a reduced map: a pixel more than k sigma
 * above the median of its (2 radius + 1)^2 - 1 neighbours (clipped at the
 * border) is replaced by that median and flagged. sigma = max( 1.4826 x MAD
 * of the neighbours, median of noise[] over the neighbours ). The centre's
 * own noise is not used: a bright star inflates the scatter of its block.
 * A pixel with fewer than 3 neighbours is left alone.
 *
 * Growth (an addition to section 7.2): then, growPasses times, a pixel
 * 8-adjacent to a flagged one is also flagged and replaced when it is more
 * than growK sigma above its own neighbour median. This hysteresis catches
 * star wings and stars split across two to four blocks, whose share in each
 * block stays below k sigma. growPasses 0 gives the plain section 7.2 test.
 *
 * options: k (3), radius (2), noise (array-like per pixel, or null),
 *          growK (0.5), growPasses (2).
 * Returns { values: Float32Array, mask: Uint8Array, count }.
 */
function MLRSuppressOutliers( map, width, height, options )
{
   MLRHeartbeat();
   const k = MLROption( options, "k", MLR_MAPS_SUPPRESS_K );
   const radius = MLROption( options, "radius", MLR_MAPS_SUPPRESS_RADIUS );
   const noise = MLROption( options, "noise", null );
   const growK = MLROption( options, "growK", MLR_MAPS_GROW_K );
   const growPasses = MLROption( options, "growPasses", MLR_MAPS_GROW_PASSES );
   const side = 2*radius + 1;
   const a = new Float64Array( side*side );
   const d = new Float64Array( side*side );
   const n = width*height;
   const values = new Float32Array( n );
   const mask = new Uint8Array( n );
   const median = new Float32Array( n ).fill( NaN );
   const excess = new Float32Array( n ).fill( NaN );   // (v - median)/sigma
   // D389: no more of a cell is worked out than decides about it; at least
   // this excess has to be known as it is
   const least = 0.999*Math.min( k, growK );
   let count = 0;
   for ( let y = 0; y < height; ++y )
   {
      MLRHeartbeat();
      const ya = Math.max( 0, y - radius );
      const yb = Math.min( height - 1, y + radius );
      for ( let x = 0; x < width; ++x )
      {
         const i = y*width + x;
         const v = map[i];
         values[i] = v;
         const xa = Math.max( 0, x - radius );
         const xb = Math.min( width - 1, x + radius );
         // not above their median when half of them are not below it (most cells)
         const m = (yb - ya + 1)*(xb - xa + 1) - 1;
         const h = m >>> 1;
         let below = 0;
         for ( let yy = ya; yy <= yb; ++yy )
            for ( let q = yy*width + xa; q <= yy*width + xb; ++q )
               if ( !(map[q] >= v) )
                  ++below;
         if ( m < 3 || below < h )
            continue;
         // the neighbours in order: their median, and from the middle outwards their distances from it
         let c = 0;
         for ( let yy = ya; yy <= yb; ++yy )
            for ( let q = yy*width + xa; q <= yy*width + xb; ++q )
               if ( q !== i )
               {
                  const u = map[q];
                  let j = c++;
                  for ( ; j > 0 && a[j - 1] > u; --j )
                     a[j] = a[j - 1];
                  a[j] = u;
               }
         const med = ((m & 1) === 1) ? a[h] : (a[h - 1] + a[h])/2;
         median[i] = med;
         if ( !(v > med) )
            continue;
         let mad = 0;
         let before = 0;
         for ( let lo = h - 1, hi = h, j = 0; j <= h; ++j )
         {
            before = mad;
            if ( hi >= m || (lo >= 0 && med - a[lo] <= a[hi] - med) )
               mad = med - a[lo--];
            else
               mad = a[hi++] - med;
         }
         let sigma = MLR_MAD_TO_SIGMA*(((m & 1) === 1) ? mad : (before + mad)/2);
         // the noise's median, where it can be more than that: it only makes the excess smaller
         if ( noise !== null && !((v - med)/sigma <= least) )
         {
            let less = 0;
            c = 0;
            for ( let yy = ya; yy <= yb; ++yy )
               for ( let q = yy*width + xa; q <= yy*width + xb; ++q )
                  if ( q !== i )
                  {
                     d[c++] = noise[q];
                     if ( noise[q] <= sigma )
                        ++less;
                  }
            if ( less <= h )
            {
               const floor = MLRMedianOfPrefix( d, m );
               if ( floor > sigma )
                  sigma = floor;
            }
         }
         excess[i] = (sigma > 0) ? (v - med)/sigma : ((v > med) ? Infinity : 0);
         if ( excess[i] > k )
         {
            values[i] = med;
            mask[i] = 1;
            ++count;
         }
      }
   }

   if ( growPasses > 0 )
   {
      const previous = new Uint8Array( n );
      for ( let pass = 0; pass < growPasses; ++pass )
      {
         previous.set( mask );
         let added = 0;
         for ( let y = 0; y < height; ++y )
         {
            MLRHeartbeat();
            for ( let x = 0; x < width; ++x )
            {
               const i = y*width + x;
               if ( previous[i] || !(excess[i] > growK) )
                  continue;
               let adjacent = false;
               for ( let yy = Math.max( 0, y - 1 ); yy <= Math.min( height - 1, y + 1 ) && !adjacent; ++yy )
                  for ( let xx = Math.max( 0, x - 1 ); xx <= Math.min( width - 1, x + 1 ); ++xx )
                     if ( previous[yy*width + xx] )
                     {
                        adjacent = true;
                        break;
                     }
               if ( adjacent )
               {
                  values[i] = median[i];
                  mask[i] = 1;
                  ++added;
               }
            }
         }
         count += added;
         if ( added === 0 )
            break;
      }
   }
   return { values, mask, count };
}

/*
 * Block mean of a width x height map by factor (partial border blocks
 * average the pixels they hold). Used for the 2 bF search grid.
 * Returns { values: Float32Array, width, height }.
 */
function MLRReduceMean( map, width, height, factor )
{
   const w = MLRReducedSize( width, factor );
   const h = MLRReducedSize( height, factor );
   const values = new Float32Array( w*h );
   for ( let by = 0; by < h; ++by )
   {
      const y0 = by*factor;
      const y1 = Math.min( y0 + factor, height );
      for ( let bx = 0; bx < w; ++bx )
      {
         const x0 = bx*factor;
         const x1 = Math.min( x0 + factor, width );
         let sum = 0;
         for ( let y = y0; y < y1; ++y )
            for ( let x = x0; x < x1; ++x )
               sum += map[y*width + x];
         values[by*w + bx] = sum/((x1 - x0)*(y1 - y0));
      }
   }
   return { values, width: w, height: h };
}

// ----------------------------------------------------------------------------
// Interpolation and up-sampling
// ----------------------------------------------------------------------------

/*
 * Bilinear value of a map at (x, y) in its own pixel coordinates. Inside the
 * outer half pixel the border row or column is used as is. Returns NaN
 * outside [-0.5, width - 0.5] x [-0.5, height - 0.5].
 */
function MLRBilinearAt( map, width, height, x, y )
{
   if ( !(x >= -0.5 && x <= width - 0.5 && y >= -0.5 && y <= height - 0.5) )
      return NaN;
   const xc = Math.min( Math.max( x, 0 ), width - 1 );
   const yc = Math.min( Math.max( y, 0 ), height - 1 );
   let i = Math.floor( xc );
   let j = Math.floor( yc );
   if ( i > width - 2 )
      i = Math.max( 0, width - 2 );
   if ( j > height - 2 )
      j = Math.max( 0, height - 2 );
   const tx = (width > 1) ? xc - i : 0;
   const ty = (height > 1) ? yc - j : 0;
   const i1 = (width > 1) ? i + 1 : i;
   const j1 = (height > 1) ? j + 1 : j;
   const v00 = map[j*width + i];
   const v01 = map[j*width + i1];
   const v10 = map[j1*width + i];
   const v11 = map[j1*width + i1];
   return (1 - ty)*((1 - tx)*v00 + tx*v01) + ty*((1 - tx)*v10 + tx*v11);
}

/*
 * Interpolation table along one axis for MLRUpsampleBilinear(): for each
 * full-resolution coordinate start ... start + count - 1, the lower reduced
 * index and the weight of the upper one. Outside the first and last block
 * centres the weight leaves [0, 1] (linear extrapolation).
 */
function MLRUpsampleAxis( mapSize, factor, fullSize, start, count )
{
   const index = new Int32Array( count );
   const weight = new Float64Array( count );
   if ( mapSize < 2 )
      return { index, weight };
   for ( let t = 0; t < count; ++t )
   {
      const x = start + t;
      let i = Math.min( mapSize - 1, Math.floor( x/factor ) );
      let j0 = (x < MLRBlockCentre( i, factor, fullSize )) ? i - 1 : i;
      if ( j0 < 0 )
         j0 = 0;
      else if ( j0 > mapSize - 2 )
         j0 = mapSize - 2;
      const c0 = MLRBlockCentre( j0, factor, fullSize );
      const c1 = MLRBlockCentre( j0 + 1, factor, fullSize );
      index[t] = j0;
      weight[t] = (x - c0)/(c1 - c0);
   }
   return { index, weight };
}

/*
 * Bilinear up-sampling of a reduced map (mapWidth x mapHeight, built at
 * factor from a fullWidth x fullHeight image) to full resolution over rect
 * { x0, y0, width, height } (default: the whole image), interpolating between
 * block centres. Writes into out (Float32Array of rect.width x rect.height)
 * when given. Cost: O( rect area ) plus two small tables; nothing is
 * allocated per pixel. Factor 1 reproduces the map.
 */
function MLRUpsampleBilinear( map, mapWidth, mapHeight, factor, fullWidth, fullHeight, rect, out )
{
   const x0 = (rect !== undefined && rect !== null) ? rect.x0 : 0;
   const y0 = (rect !== undefined && rect !== null) ? rect.y0 : 0;
   const w = (rect !== undefined && rect !== null) ? rect.width : fullWidth;
   const h = (rect !== undefined && rect !== null) ? rect.height : fullHeight;
   if ( x0 < 0 || y0 < 0 || x0 + w > fullWidth || y0 + h > fullHeight )
      throw new Error( "MLRUpsampleBilinear(): rectangle outside the image" );
   if ( out === undefined || out === null )
      out = new Float32Array( w*h );
   const ax = MLRUpsampleAxis( mapWidth, factor, fullWidth, x0, w );
   const ay = MLRUpsampleAxis( mapHeight, factor, fullHeight, y0, h );
   const dx = (mapWidth > 1) ? 1 : 0;
   const dy = (mapHeight > 1) ? mapWidth : 0;
   for ( let r = 0; r < h; ++r )
   {
      const ty = ay.weight[r];
      const row0 = ay.index[r]*mapWidth;
      const row1 = row0 + dy;
      const o = r*w;
      for ( let c = 0; c < w; ++c )
      {
         const tx = ax.weight[c];
         const i = ax.index[c];
         const top = map[row0 + i] + tx*(map[row0 + i + dx] - map[row0 + i]);
         const bottom = map[row1 + i] + tx*(map[row1 + i + dx] - map[row1 + i]);
         out[o + c] = top + ty*(bottom - top);
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// Radial bins and sectors
// ----------------------------------------------------------------------------

/*
 * Radial bins of width max( minWidth, fraction x r ) (section 7.4: 1 and
 * 0.02, in the units of the map). Below rLinear = nLinear x minWidth, with
 * nLinear = round( 1/fraction ), bins have width minWidth; beyond it the
 * edges are rLinear (1 + fraction)^j. Every helper below uses this one
 * definition.
 */
function MLRRadialBinSpec( options )
{
   const fraction = MLROption( options, "binFraction", MLR_RING_BIN_FRACTION );
   const minWidth = MLROption( options, "minBinWidth", MLR_RING_MIN_BIN_WIDTH );
   const nLinear = Math.max( 1, Math.round( 1/fraction ) );
   return { fraction, minWidth, nLinear, rLinear: nLinear*minWidth, logStep: Math.log1p( fraction ) };
}

/*
 * Index of the radial bin holding radius r (r >= 0).
 */
function MLRRadialBinIndex( r, spec )
{
   if ( r < spec.rLinear )
      return Math.floor( r/spec.minWidth );
   return spec.nLinear + Math.floor( Math.log( r/spec.rLinear )/spec.logStep );
}

/*
 * Inner edge of radial bin k.
 */
function MLRRadialBinEdge( k, spec )
{
   if ( k <= spec.nLinear )
      return k*spec.minWidth;
   return spec.rLinear*Math.exp( (k - spec.nLinear)*spec.logStep );
}

/*
 * Edges of the bins that cover 0 ... rMax: Float64Array of binCount + 1.
 */
function MLRRadialBinEdges( rMax, spec )
{
   const binCount = MLRRadialBinIndex( rMax, spec ) + 1;
   const edges = new Float64Array( binCount + 1 );
   for ( let k = 0; k <= binCount; ++k )
      edges[k] = MLRRadialBinEdge( k, spec );
   return edges;
}

/*
 * Sector of the offset (dx, dy) from the centre, 0 ... sectorCount - 1.
 * Sector s covers angles [s, s + 1) x 360/sectorCount degrees, with the
 * angle atan2( dy, dx ) measured from +x towards +y in image coordinates
 * (y down, so clockwise on screen). The 180-degree partner of s is
 * (s + sectorCount/2) mod sectorCount.
 */
function MLRSectorIndex( dx, dy, sectorCount )
{
   let a = Math.atan2( dy, dx );
   if ( a < 0 )
      a += 2*Math.PI;
   const s = Math.floor( a*sectorCount/(2*Math.PI) );
   return (s >= sectorCount) ? sectorCount - 1 : s;
}

/*
 * Centre angle of sector s, in radians.
 */
function MLRSectorAngle( s, sectorCount )
{
   return (s + 0.5)*2*Math.PI/sectorCount;
}

/*
 * Ring and sector index of every pixel of a width x height grid about
 * (cx, cy), in the grid's own coordinates. Pixels beyond rMax (default: the
 * farthest corner) get ring -1.
 *
 * options: sectorCount (72), rMax, binFraction (0.02), minBinWidth (1).
 * Returns { ring: Int32Array, sector: Int32Array, binCount, sectorCount,
 *           edges, spec }.
 */
function MLRRingSectorIndices( width, height, cx, cy, options )
{
   const sectorCount = MLROption( options, "sectorCount", MLR_SECTOR_COUNT );
   const spec = MLRRadialBinSpec( options );
   const farthest = Math.sqrt( Math.pow( Math.max( cx, width - 1 - cx ), 2 ) + Math.pow( Math.max( cy, height - 1 - cy ), 2 ) );
   const rMax = MLROption( options, "rMax", farthest );
   const edges = MLRRadialBinEdges( rMax, spec );
   const ring = new Int32Array( width*height );
   const sector = new Int32Array( width*height );
   // Per-pixel loop: no global lookups (they are slow in a Node vm context).
   // The expressions are those of MLRRadialBinIndex() and MLRSectorIndex().
   const sqrt = Math.sqrt;
   const log = Math.log;
   const atan2 = Math.atan2;
   const floor = Math.floor;
   const twoPi = 2*Math.PI;
   const rLinear = spec.rLinear;
   const minWidth = spec.minWidth;
   const nLinear = spec.nLinear;
   const logStep = spec.logStep;
   for ( let y = 0, i = 0; y < height; ++y )
   {
      const dy = y - cy;
      for ( let x = 0; x < width; ++x, ++i )
      {
         const dx = x - cx;
         const r = sqrt( dx*dx + dy*dy );
         ring[i] = (r > rMax) ? -1 : ((r < rLinear) ? floor( r/minWidth ) : nLinear + floor( log( r/rLinear )/logStep ));
         let a = atan2( dy, dx );
         if ( a < 0 )
            a += twoPi;
         const s = floor( a*sectorCount/twoPi );
         sector[i] = (s >= sectorCount) ? sectorCount - 1 : s;
      }
   }
   return { ring, sector, binCount: edges.length - 1, sectorCount, edges, spec };
}

#endif   // __MLRMaps_js

// ----------------------------------------------------------------------------
// EOF MLRMaps.js - Released 2026-12-30
