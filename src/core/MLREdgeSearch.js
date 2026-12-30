// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLREdgeSearch.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.34
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#ifndef __MLREdgeSearch_js
#define __MLREdgeSearch_js

/*
 * D339 (design 7.59, R65): the search by edges. The search of the lattice fit
 * compares the brightness of whole reflections with that of the sky beside
 * them; under a bright nebula the sky's own ups and downs are far larger, and
 * a pattern that the eye sees at once is missed. The eye goes by the edges:
 * a rim and a hole of one size, repeated on a square lattice. So does this:
 *
 *  1. the rings about the star are taken off, and everything broader than
 *     about a tenth of a reflection; what is left is divided by its scatter
 *     round about, so that a busy area counts no more than a quiet one;
 *  2. it is compared with a reflection of one size (a disc, less its hole,
 *     filtered alike) at every place at once (by Fourier transforms);
 *  3. the answers are added up over the places of a whole lattice, for every
 *     spacing, colour and middle that are possible for that size;
 *  4. the same with the lattice turned by angles at which no pattern of this
 *     sensor can lie: the scatter of those sums, for each size by itself, is
 *     the unit of the score (z), and the largest of them is what the image
 *     gives by chance.
 *
 * Every reflection size is searched on cells of about a sixteenth of it.
 */

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMaps.js"
#include "MLRExclusion.js"

#define MLR_EDGESEARCH_CELLS        16       // cells per reflection radius, at least
#define MLR_EDGESEARCH_MIN_CELLS    12       // ... a smaller reflection is not searched (on the maps' own cells)
#define MLR_EDGESEARCH_R_STEP       0.03     // steps of the reflection's radius
#define MLR_EDGESEARCH_PER_K_MIN    0.85     // radius per K, times that of the focal ratio in the header (R65: 0.87 to 1)
#define MLR_EDGESEARCH_PER_K_MAX    1.03
#define MLR_EDGESEARCH_PER_K_STEP   0.02
#define MLR_EDGESEARCH_S_STEP       0.006
#define MLR_EDGESEARCH_S_FIRST      0.10     // the colours when neither the filter nor the pixel is known
#define MLR_EDGESEARCH_S_LAST       0.27
#define MLR_EDGESEARCH_BROAD        0.09     // of the radius: the filter's Gaussian (at least MLR_EDGESEARCH_BROAD_MIN)
#define MLR_EDGESEARCH_BROAD_MIN    1.5      // cells
#define MLR_EDGESEARCH_ROUND        2.5      // the scatter round about: a Gaussian this many times as wide
#define MLR_EDGESEARCH_FLOOR        0.3      // of the median scatter: a quiet area counts no more than this allows
#define MLR_EDGESEARCH_CLIP         3        // a cell counts up to 3 times the scatter round about
#define MLR_EDGESEARCH_STAR         0.45     // of the radius: left out about the star
#define MLR_EDGESEARCH_SOFT         0.06     // of the radius: the edge's width (at least a cell)
#define MLR_EDGESEARCH_ORDERS       5        // orders m, n with m^2 + n^2 up to its square ...
#define MLR_EDGESEARCH_SINE         0.6      // ... and up to this sine
#define MLR_EDGESEARCH_PART         0.05     // a reflection counts with this part of it in the frame
#define MLR_EDGESEARCH_TILT         0.01     // of K: the middle lies this far from the star, beside the lattice fit's bound
#define MLR_EDGESEARCH_OFFSET       0.10     // ... of the star's distance from the frame's middle
#define MLR_EDGESEARCH_OFFSET_MIN   10       // ... and this many px of a real frame
#define MLR_EDGESEARCH_EPSILON      0.42     // the hole when the obstruction is not known
#define MLR_EDGESEARCH_RATIO        1.5      // found: the score over the largest of the turned ones ...
#define MLR_EDGESEARCH_REST         1.25     // ... and the same without its strongest reflection
#define MLR_EDGESEARCH_ASK_RATIO    1.25     // a possible pattern: shown, not removed
#define MLR_EDGESEARCH_ASK_REST     1.05
#define MLR_EDGESEARCH_NEIGHBOUR    1.05     // a lattice one place along that scores this much more: another star's

/*
 * The angles (degrees) of the turned lattices.
 */
const MLR_EDGESEARCH_TURNS = [ 13, 19, 25, 32, 39 ];

/*
 * In place, the discrete Fourier transform of n complex numbers (re, im; n a
 * power of two) at offset + k*stride; inverse without its factor 1/n. table:
 * MLREdgeSearchFourierTable( n ).
 */
function MLREdgeSearchFourierLine( re, im, offset, stride, table, inverse )
{
   const { n, cos, sin, swap } = table;
   for ( let k = 0; k < swap.length; k += 2 )
   {
      const a = offset + swap[k]*stride;
      const b = offset + swap[k + 1]*stride;
      const r = re[a];
      const i = im[a];
      re[a] = re[b];
      im[a] = im[b];
      re[b] = r;
      im[b] = i;
   }
   for ( let half = 1; half < n; half *= 2 )
   {
      const step = n/(2*half);
      const d = half*stride;
      for ( let j = 0; j < half; ++j )
      {
         const c = cos[j*step];
         const s = inverse ? sin[j*step] : -sin[j*step];
         for ( let k = offset + j*stride, end = offset + n*stride; k < end; k += 2*d )
         {
            const m = k + d;
            const r = c*re[m] - s*im[m];
            const i = c*im[m] + s*re[m];
            re[m] = re[k] - r;
            im[m] = im[k] - i;
            re[k] += r;
            im[k] += i;
         }
      }
   }
}

function MLREdgeSearchFourierTable( n )
{
   const cos = new Float64Array( n/2 );
   const sin = new Float64Array( n/2 );
   for ( let k = 0; k < n/2; ++k )
   {
      cos[k] = Math.cos( 2*Math.PI*k/n );
      sin[k] = Math.sin( 2*Math.PI*k/n );
   }
   const swap = [];
   for ( let k = 1, j = 0; k < n; ++k )
   {
      let bit = n >> 1;
      for ( ; j & bit; bit >>= 1 )
         j ^= bit;
      j ^= bit;
      if ( k < j )
         swap.push( k, j );
   }
   return { n, cos, sin, swap };
}

/*
 * In place, the transform of a w x h array (tables of w and h).
 */
function MLREdgeSearchFourier( re, im, w, h, tw, th, inverse )
{
   for ( let y = 0; y < h; ++y )
      MLREdgeSearchFourierLine( re, im, y*w, 1, tw, inverse );
   MLRHeartbeat();
   // the columns, by turning the array (its cells lie together in memory)
   const r = new Float64Array( w*h );
   const i = new Float64Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         r[x*h + y] = re[y*w + x];
         i[x*h + y] = im[y*w + x];
      }
   for ( let x = 0; x < w; ++x )
      MLREdgeSearchFourierLine( r, i, x*h, 1, th, inverse );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         re[y*w + x] = r[x*h + y];
         im[y*w + x] = i[x*h + y];
      }
   MLRHeartbeat();
}

/*
 * A map smoothed with a Gaussian of sigma cells, nothing outside: a new map.
 */
function MLREdgeSearchSmooth( map, w, h, sigma )
{
   const n = Math.max( 1, Math.ceil( 3.5*sigma ) );
   const g = new Float64Array( n + 1 );
   let sum = 0;
   for ( let k = 0; k <= n; ++k )
   {
      g[k] = Math.exp( -0.5*k*k/(sigma*sigma) );
      sum += (k > 0) ? 2*g[k] : g[k];
   }
   for ( let k = 0; k <= n; ++k )
      g[k] /= sum;
   const a = new Float64Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const v = map[y*w + x];
         if ( v !== 0 )
            for ( let k = Math.max( -n, -x ), end = Math.min( n, w - 1 - x ); k <= end; ++k )
               a[y*w + x + k] += v*g[(k < 0) ? -k : k];
      }
   const b = new Float64Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let k = Math.max( -n, -y ), end = Math.min( n, h - 1 - y ); k <= end; ++k )
      {
         const c = g[(k < 0) ? -k : k];
         const from = y*w;
         const to = (y + k)*w;
         for ( let x = 0; x < w; ++x )
            b[to + x] += c*a[from + x];
      }
   return b;
}

/*
 * The maps' cells averaged over n x n, the rings about the star taken off (the
 * median of each ring two cells wide): { map, weight, w, h, cell, x, y }: cell
 * in px, the star at x, y in cells. use: 1 for a cell that counts.
 */
function MLREdgeSearchCells( map, use, width, height, factor, star, n )
{
   const w = Math.floor( width/n );
   const h = Math.floor( height/n );
   const out = new Float64Array( w*h );
   const weight = new Float64Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         let sum = 0;
         let count = 0;
         for ( let j = y*n; j < (y + 1)*n; ++j )
            for ( let i = x*n; i < (x + 1)*n; ++i )
               if ( use[j*width + i] )
               {
                  sum += map[j*width + i];
                  ++count;
               }
         if ( 2*count >= n*n )
         {
            out[y*w + x] = sum/count;
            weight[y*w + x] = 1;
         }
      }
   // the frame's own edge says nothing
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         if ( x < 2 || y < 2 || x >= w - 2 || y >= h - 2 )
            weight[y*w + x] = 0;
   const cell = n*factor;
   const cx = (star.x + 0.5)/cell - 0.5;
   const cy = (star.y + 0.5)/cell - 0.5;
   const rings = [];
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         if ( weight[y*w + x] > 0 )
         {
            const k = Math.floor( Math.hypot( x - cx, y - cy )/2 );
            while ( rings.length <= k )
               rings.push( [] );
            rings[k].push( out[y*w + x] );
         }
   const level = rings.map( r => (r.length > 0) ? MLRMedian( r ) : NaN );
   for ( let k = 1; k < level.length; ++k )
      if ( !(level[k] === level[k]) )
         level[k] = level[k - 1];
   for ( let k = level.length - 2; k >= 0; --k )
      if ( !(level[k] === level[k]) )
         level[k] = level[k + 1];
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         if ( weight[y*w + x] > 0 )
         {
            const u = Math.min( Math.max( Math.hypot( x - cx, y - cy )/2 - 0.5, 0 ), level.length - 1 );
            const k = Math.min( Math.floor( u ), Math.max( level.length - 2, 0 ) );
            const next = level[Math.min( k + 1, level.length - 1 )];
            out[y*w + x] -= level[k] + (u - k)*(next - level[k]);
         }
   return { map: out, weight, w, h, cell, x: cx, y: cy };
}

/*
 * Step 1 on the cells of one size: { value, weight }: what is finer than
 * sigma cells, by its scatter round about, and how much each cell counts;
 * nothing within star cells of the star.
 */
function MLREdgeSearchEven( cells, sigma, star )
{
   const { map, w, h } = cells;
   const N = w*h;
   const use = new Float64Array( cells.weight );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         if ( Math.hypot( x - cells.x, y - cells.y ) <= star )
            use[y*w + x] = 0;
   const a = new Float64Array( N );
   for ( let q = 0; q < N; ++q )
      a[q] = map[q]*use[q];
   const broad = MLREdgeSearchSmooth( a, w, h, sigma );
   const share = MLREdgeSearchSmooth( use, w, h, sigma );
   const fine = new Float64Array( N );
   for ( let q = 0; q < N; ++q )
      if ( use[q] > 0 )
      {
         fine[q] = map[q] - broad[q]/Math.max( share[q], 1e-3 );
         a[q] = fine[q]*fine[q];
      }
   const power = MLREdgeSearchSmooth( a, w, h, MLR_EDGESEARCH_ROUND*sigma );
   const around = MLREdgeSearchSmooth( use, w, h, MLR_EDGESEARCH_ROUND*sigma );
   const scatter = [];
   for ( let q = 0; q < N; ++q )
      if ( use[q] > 0 )
      {
         power[q] = Math.sqrt( power[q]/Math.max( around[q], 1e-3 ) );
         scatter.push( power[q] );
      }
   const median = (scatter.length > 0) ? MLRMedian( scatter ) : 0;
   const value = new Float64Array( N );
   const weight = new Float64Array( N );
   if ( !(median > 0) )
      return { value, weight };
   for ( let q = 0; q < N; ++q )
      if ( use[q] > 0 )
      {
         const s = Math.hypot( power[q], MLR_EDGESEARCH_FLOOR*median );
         const v = median/s;
         value[q] = Math.min( Math.max( fine[q]/s, -MLR_EDGESEARCH_CLIP ), MLR_EDGESEARCH_CLIP )*v;
         weight[q] = v*v;
      }
   return { value, weight };
}

/*
 * Step 2: how well a reflection of radius R (cells) with a hole of epsilon
 * fits about every place: { sum, norm, w, h, full }, sum and norm on a grid
 * that goes on past the frame's far side and comes back at its near one
 * (place x at x mod w); full: norm of a reflection wholly in the frame.
 */
function MLREdgeSearchResponse( even, w, h, R, epsilon, sigma, tables )
{
   const Table = n =>
   {
      if ( tables[n] === undefined )
         tables[n] = MLREdgeSearchFourierTable( n );
      return tables[n];
   };
   const Size = n =>
   {
      let p = 64;
      while ( p < n )
         p *= 2;
      return p;
   };
   const soft = Math.max( 1, MLR_EDGESEARCH_SOFT*R );
   const reach = Math.ceil( R + soft + 3.5*sigma );
   const W = Size( w + Math.ceil( R ) + reach + 2 );
   const H = Size( h + Math.ceil( R ) + reach + 2 );
   // the reflection, filtered as the cells are
   const side = 2*reach + 1;
   const disc = new Float64Array( side*side );
   const Step = ( edge, r ) => Math.min( Math.max( (edge - r)/soft + 0.5, 0 ), 1 );
   for ( let j = 0; j < side; ++j )
      for ( let i = 0; i < side; ++i )
      {
         const r = Math.hypot( i - reach, j - reach );
         disc[j*side + i] = Step( R, r ) - ((epsilon > 0) ? Step( epsilon*R, r ) : 0);
      }
   const broad = MLREdgeSearchSmooth( disc, side, side, sigma );
   const kr = new Float64Array( W*H );
   const ki = new Float64Array( W*H );
   let full = 0;
   for ( let j = 0; j < side; ++j )
      for ( let i = 0; i < side; ++i )
      {
         const t = disc[j*side + i] - broad[j*side + i];
         const q = ((j - reach + H)%H)*W + (i - reach + W)%W;
         kr[q] = t;
         ki[q] = t*t;
         full += t*t;
      }
   const tw = Table( W );
   const th = Table( H );
   MLREdgeSearchFourier( kr, ki, W, H, tw, th, false );
   // both maps in one transform; the reflection and its square are even, so
   // that kr is the transform of the one and ki that of the other
   const re = new Float64Array( W*H );
   const im = new Float64Array( W*H );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         re[y*W + x] = even.value[y*w + x];
         im[y*W + x] = even.weight[y*w + x];
      }
   MLREdgeSearchFourier( re, im, W, H, tw, th, false );
   const or = new Float64Array( W*H );
   const oi = new Float64Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const q = y*W + x;
         const p = ((H - y)%H)*W + (W - x)%W;
         // the transforms of value (a) and weight (b)
         const ar = 0.5*(re[q] + re[p]);
         const ai = 0.5*(im[q] - im[p]);
         const br = 0.5*(im[q] + im[p]);
         const bi = -0.5*(re[q] - re[p]);
         or[q] = ar*kr[q] - bi*ki[q];
         oi[q] = ai*kr[q] + br*ki[q];
      }
   MLREdgeSearchFourier( or, oi, W, H, tw, th, true );
   const scale = 1/(W*H);
   for ( let q = 0; q < or.length; ++q )
   {
      or[q] *= scale;
      oi[q] *= scale;
   }
   return { sum: or, norm: oi, w: W, h: H, full };
}

/*
 * The orders of a lattice with sine s: [ { m, n, q } ], q = sine/cosine of the
 * order (its distance from the middle, over K).
 */
function MLREdgeSearchOrders( s )
{
   const out = [];
   const most = MLR_EDGESEARCH_ORDERS;
   for ( let m = -most; m <= most; ++m )
      for ( let n = -most; n <= most; ++n )
      {
         const d = Math.hypot( m, n );
         if ( d > 0 && d <= most && d*s < MLR_EDGESEARCH_SINE )
            out.push( { m, n, d, q: d*s/Math.sqrt( 1 - d*d*s*s ) } );
      }
   return out;
}

/*
 * Step 3: the sums over a lattice of plate constant K (cells) turned by phi,
 * for every middle within reach cells of ( cx, cy ). The best goes into out
 * { score, rest, x, y }: rest without the strongest reflection. moments: the
 * sum of the squares and the count of all of them, or null.
 */
function MLREdgeSearchSum( response, w, h, R, orders, K, phi, cx, cy, reach, work, out, moments )
{
   const { sum, norm, w: W, h: H, full } = response;
   const side = 2*reach + 1;
   const { value, weight, top } = work;
   value.fill( 0, 0, side*side );
   weight.fill( 0, 0, side*side );
   top.fill( 0, 0, side*side );
   const cos = Math.cos( phi );
   const sin = Math.sin( phi );
   const least = MLR_EDGESEARCH_PART*full;
   for ( const o of orders )
   {
      const g = K*o.q/o.d;
      const x0 = Math.round( cx + g*(o.m*cos - o.n*sin) );
      const y0 = Math.round( cy + g*(o.m*sin + o.n*cos) );
      if ( x0 + reach < -R || y0 + reach < -R || x0 - reach > w - 1 + R || y0 - reach > h - 1 + R )
         continue;
      for ( let j = -reach; j <= reach; ++j )
      {
         const y = y0 + j;
         if ( y < -R || y > h - 1 + R )
            continue;
         const row = ((y + H)%H)*W;
         let k = (j + reach)*side;
         for ( let i = -reach; i <= reach; ++i, ++k )
         {
            const x = x0 + i;
            if ( x < -R || x > w - 1 + R )
               continue;
            const q = row + ((x < 0) ? x + W : x);
            const e = norm[q];
            if ( e > least )
            {
               const c = sum[q];
               value[k] += c;
               weight[k] += e;
               if ( c > top[k] )
                  top[k] = c;
            }
         }
      }
   }
   out.score = -Infinity;
   for ( let j = -reach, k = 0; j <= reach; ++j )
      for ( let i = -reach; i <= reach; ++i, ++k )
      {
         if ( i*i + j*j > reach*reach )
            continue;
         const d = Math.sqrt( Math.max( weight[k], 0.1*full ) );
         const v = value[k]/d;
         if ( moments !== null )
         {
            moments.sum += v*v;
            ++moments.count;
         }
         if ( v > out.score )
         {
            out.score = v;
            out.rest = (value[k] - top[k])/d;
            out.x = cx + i;
            out.y = cy + j;
         }
      }
}

/*
 * The colours (grating sines) that a filter's reflections can have: [ first,
 * last ] for a broadband filter of the usual kinds, or a colour channel of
 * them; those of visible light for any other, and the lattice fit's bounds
 * without a pitch. id: R, G or B; pitch in um.
 */
function MLREdgeSearchSines( id, pitch )
{
   const nm = { R: [ 575, 710 ], G: [ 480, 590 ], B: [ 380, 520 ] }[id] || [ 380, 710 ];
   return (pitch > 0) ? nm.map( v => v/1000/pitch ) : [ MLR_EDGESEARCH_S_FIRST, MLR_EDGESEARCH_S_LAST ];
}

/*
 * The search about one star. maps: MLRMaps; options:
 *
 *    star           { x, y } in px
 *    channel        (0)
 *    focalRatio     that of the header (the reflection's size per K follows)
 *    epsilon        the hole's radius over the reflection's, or a list of them
 *    s              the grating sine, when the filter fixes it, or
 *    sRange         [ first, last ] (MLREdgeSearchSines() of nothing)
 *    kRange         [ first, last ] in px
 *    exclusion      areas left out (MLRExclusion.js), or none
 *    lengthScale    (1)
 *
 * Returns null when nothing can be searched, or { K, s, discRadius, epsilon,
 * centre, z (the score over the scatter of the turned lattices of that
 * size), rest (the same without the strongest reflection), nullZ, nullRest
 * (the largest of the turned ones), ratio, restRatio (z and rest over them),
 * neighbour (the best score with the middle one place along, over the
 * score), found, possible }.
 */
function MLREdgeSearch( maps, options )
{
   const star = options.star;
   const factor = maps.factor;
   const channel = MLROption( options, "channel", 0 );
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const perK = 1/(2*options.focalRatio);
   const kRange = options.kRange;
   if ( maps.suppressed === null || !(perK > 0) || !(kRange[1] > kRange[0]) )
      return null;
   const width = maps.width;
   const height = maps.height;
   const map = maps.suppressed[channel];
   const hidden = MLRExclusionRaster( MLROption( options, "exclusion", null ), maps );
   const use = new Uint8Array( width*height );
   for ( let q = 0; q < use.length; ++q )
      use[q] = (map[q] === map[q] && map[q] !== 0 && !hidden[q]) ? 1 : 0;
   const sines = [];
   if ( options.s > 0 )
      sines.push( options.s );
   else
   {
      const [ first, last ] = MLROption( options, "sRange", null ) || MLREdgeSearchSines( null, 0 );
      const steps = Math.max( 1, Math.round( (last - first)/MLR_EDGESEARCH_S_STEP ) );
      for ( let k = 0; k <= steps; ++k )
         sines.push( first + k*(last - first)/steps );
   }
   const orders = sines.map( s => MLREdgeSearchOrders( s ) );
   const epsilon = MLROption( options, "epsilon", MLR_EDGESEARCH_EPSILON );
   const holes = Array.isArray( epsilon ) ? epsilon : [ epsilon ];
   const offset = (MLR_EDGESEARCH_OFFSET_MIN/lengthScale) +
                  MLR_EDGESEARCH_OFFSET*Math.hypot( star.x - (maps.fullWidth - 1)/2, star.y - (maps.fullHeight - 1)/2 );

   const cellsOf = {};
   const tables = {};
   const out = { score: 0, rest: 0, x: 0, y: 0 };
   let best = null;
   let nullZ = 0;
   let nullRest = 0;
   // the largest reflection is one that is still much smaller than the frame
   const last = Math.min( kRange[1]*perK*MLR_EDGESEARCH_PER_K_MAX, 0.5*Math.min( maps.fullWidth, maps.fullHeight ) );
   for ( let R0 = Math.max( kRange[0]*perK, MLR_EDGESEARCH_MIN_CELLS*factor ); R0 <= last; R0 *= 1 + MLR_EDGESEARCH_R_STEP )
   {
      const n = Math.max( 1, Math.floor( R0/MLR_EDGESEARCH_CELLS/factor ) );
      if ( cellsOf[n] === undefined )
         cellsOf[n] = MLREdgeSearchCells( map, use, width, height, factor, star, n );
      const cells = cellsOf[n];
      const { w, h, cell } = cells;
      const R = R0/cell;
      const sigma = Math.max( MLR_EDGESEARCH_BROAD_MIN, MLR_EDGESEARCH_BROAD*R );
      const even = MLREdgeSearchEven( cells, sigma, MLR_EDGESEARCH_STAR*R );
      const reach = Math.max( 1, Math.round( (offset + MLR_EDGESEARCH_TILT*R0/perK)/cell ) );
      const side = 2*reach + 1;
      const work = { value: new Float64Array( side*side ), weight: new Float64Array( side*side ), top: new Float64Array( side*side ) };
      for ( const hole of holes )
      {
         const response = MLREdgeSearchResponse( even, w, h, R, hole, sigma, tables );
         const moments = { sum: 0, count: 0 };
         let top = null;
         let score = 0;
         let rest = 0;
         for ( let p = MLR_EDGESEARCH_PER_K_MIN; p <= MLR_EDGESEARCH_PER_K_MAX + 1e-9; p += MLR_EDGESEARCH_PER_K_STEP )
         {
            const K = R/(perK*p);
            if ( K*cell < kRange[0] || K*cell > kRange[1] )
               continue;
            for ( let k = 0; k < sines.length; ++k )
            {
               MLREdgeSearchSum( response, w, h, R, orders[k], K, 0, cells.x, cells.y, reach, work, out, null );
               if ( top === null || out.score > top.score )
                  top = { score: out.score, rest: out.rest, x: out.x, y: out.y, K, s: sines[k], orders: orders[k], R, hole, cells, sigma };
               for ( const turn of MLR_EDGESEARCH_TURNS )
               {
                  MLREdgeSearchSum( response, w, h, R, orders[k], K, turn*Math.PI/180, cells.x, cells.y, reach, work, out, moments );
                  score = Math.max( score, out.score );
                  rest = Math.max( rest, out.rest );
               }
            }
            MLRHeartbeat();
         }
         if ( top === null || !(moments.sum > 0) )
            continue;
         const scatter = Math.sqrt( moments.sum/moments.count );
         nullZ = Math.max( nullZ, score/scatter );
         nullRest = Math.max( nullRest, rest/scatter );
         top.z = top.score/scatter;
         top.rest /= scatter;
         if ( best === null || top.z > best.z )
            best = top;
      }
   }
   if ( best === null || !(nullZ > 0) || !(nullRest > 0) || !(best.z > 0) )
      return null;

   // the same lattice with one of its first places taken for the middle
   let neighbour = 0;
   {
      const { cells, R, K, orders: of } = best;
      const even = MLREdgeSearchEven( cells, best.sigma, MLR_EDGESEARCH_STAR*R );
      const response = MLREdgeSearchResponse( even, cells.w, cells.h, R, best.hole, best.sigma, tables );
      const g = K*best.s/Math.sqrt( 1 - best.s*best.s );
      const work = { value: new Float64Array( 25 ), weight: new Float64Array( 25 ), top: new Float64Array( 25 ) };
      for ( const [ m, n ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ] )
      {
         MLREdgeSearchSum( response, cells.w, cells.h, R, of, K, 0, best.x + m*g, best.y + n*g, 2, work, out, null );
         neighbour = Math.max( neighbour, out.score/best.score );
      }
   }
   const cell = best.cells.cell;
   const ratio = best.z/nullZ;
   const restRatio = best.rest/nullRest;
   return { K: best.K*cell, s: best.s, discRadius: best.R*cell, epsilon: best.hole,
            centre: { x: (best.x + 0.5)*cell - 0.5, y: (best.y + 0.5)*cell - 0.5 },
            z: best.z, rest: best.rest, nullZ, nullRest, ratio, restRatio, neighbour,
            found: ratio >= MLR_EDGESEARCH_RATIO && restRatio >= MLR_EDGESEARCH_REST && neighbour <= MLR_EDGESEARCH_NEIGHBOUR,
            possible: ratio >= MLR_EDGESEARCH_ASK_RATIO && restRatio >= MLR_EDGESEARCH_ASK_REST &&
                      neighbour <= MLR_EDGESEARCH_NEIGHBOUR };
}

#endif   // __MLREdgeSearch_js

// ----------------------------------------------------------------------------
// EOF MLREdgeSearch.js - Released 2026-12-30
