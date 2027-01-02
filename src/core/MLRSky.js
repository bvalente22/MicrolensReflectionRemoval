// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSky.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The nebula an image shares with the masters of the same target taken
 * through other filters (design section 7.47, D313): worked out from them,
 * and taken out of the copy of the image on which the pattern is measured.
 * The pattern is not shared: its spacing grows with the wavelength, so a
 * reflection of one filter lies on open sky in the others.
 *
 *    sky  = MLRSkyFromOthers( target, others, width, height, options )
 *    less = MLRSkyTaken( channel, W, H, sky, width, height, factor )
 *
 * target and others are maps of cells (block means, the stars taken out) of
 * registered images, all width x height. Each is split into bands of ever
 * coarser structure, whose sum it is (the differences between smoothings of
 * the map by one width and the next). In band j
 *
 *    target_j ~ sum_k a_jk( x, y ) * others_kj
 *
 * by least squares: the fine bands in windows of a few blocks of cells, so
 * that the mix of lines may change over the nebula, the coarse ones with one
 * mix for the whole frame, the coarsest beside a polynomial of the second
 * degree that is not counted as sky. A window is much larger than a
 * reflection's edge is wide and holds structure of all the other images, so
 * a reflection, which none of them has, stays in what is left.
 *
 * It is done twice: the second time, cells where much more is left than
 * elsewhere (a star's glow, a galaxy: light the other images do not have)
 * count little, so that they do not bend the mix around them.
 *
 * D328 (section 7.55): a picture of the same sky by another telescope, or of a
 * public survey, serves as well as another filter, and better where it is of
 * the same line: it has none of these reflections. It is brought to the cells
 * through the sky coordinates of both:
 *
 *    r = MLRSkyFromPicture( { data, width, height }, grid, width, height )
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSky_js
#define __MLRSky_js

#include "MLRMaps.js"
#include "MLRMetadata.js"
#include "MLRNumerics.js"

#define MLR_OTHERSKY_CELLS        1200    // the cells are chosen so that the image is about this many wide
#define MLR_OTHERSKY_SPAN         5       // blocks across a window (three passes)
#define MLR_OTHERSKY_RIDGE        1e-3    // of the windows' normal equations, relative
#define MLR_OTHERSKY_PASSES       2
#define MLR_OTHERSKY_OFF          5       // what is left counts half at this many times its usual size
#define MLR_OTHERSKY_KEEP         0.8     // samples above this share of the brightest are left as they are
#define MLR_OTHERSKY_CUT          0.995   // stars left in the cells are cut at this quantile of the smoothed cells
#define MLR_OTHERSKY_CUT_WIDTH    15      // cells
#define MLR_OTHERSKY_CLOSE        0.1     // two lines nearer than this share of the wavelength are too close
#define MLR_OTHERSKY_LOW          0.01    // the sky is counted from this quantile of it
#define MLR_OTHERSKY_LIKE         0.1     // D469: a picture less like the image than this tells nothing of its nebula
#define MLR_OTHERSKY_LIKE_CUT     4       // what stands out more (times the usual size) is cut: stars, a galaxy
#define MLR_PICTURE_STEP          16      // cells between the places whose sky coordinates are worked out
#define MLR_PICTURE_MEDIAN        15      // cells, at least: a star stands out of the median over so many
#define MLR_PICTURE_MEDIAN_PIXELS 5       // and at least so many of the picture's pixels
#define MLR_PICTURE_STAR          2.5     // by so many times the usual difference
#define MLR_PICTURE_AROUND        2       // cells around a star that go with it
#define MLR_PICTURE_LEVELS        2048    // the steps the running median counts in

/*
 * The bands: the widths (cells) of the three box passes that separate them,
 * and the blocks (cells) of each band's windows, 0 for one mix over the
 * whole frame. One band more than widths: the coarsest.
 */
var MLR_OTHERSKY_WIDTHS = [ 3, 7, 15, 31, 63, 127, 255 ];
var MLR_OTHERSKY_BLOCKS = [ 8, 8, 12, 24, 48, 0, 0, 0 ];

/*
 * The factor (image pixels a cell) for an image's width.
 */
function MLRSkyFactor( W )
{
   return Math.max( 1, Math.round( W/MLR_OTHERSKY_CELLS ) );
}

/*
 * One line of n samples at a (offset o, step s) averaged over 2 half + 1
 * samples, the ends repeated (nearest) or taken as 0; in place, line: n
 * samples of room.
 */
function MLRSkyBoxLine( a, o, s, n, half, nearest, line )
{
   for ( let i = 0, q = o; i < n; ++i, q += s )
      line[i] = a[q];
   const first = nearest ? line[0] : 0;
   const last = nearest ? line[n - 1] : 0;
   const At = i => (i < 0) ? first : ((i >= n) ? last : line[i]);
   const m = 1/(2*half + 1);
   let sum = 0;
   for ( let i = -half; i <= half; ++i )
      sum += At( i );
   for ( let i = 0, q = o; i < n; ++i, q += s )
   {
      a[q] = sum*m;
      const j = i + half + 1;
      const k = i - half;
      sum += ((j >= n) ? last : line[j]) - ((k < 0) ? first : line[k]);
   }
}

/*
 * Three box passes of an odd width over a map, in place. nearest false: the
 * outside counts as 0.
 */
function MLRSkyBox( a, w, h, width, nearest )
{
   const half = (width - 1) >> 1;
   if ( half < 1 )
      return a;
   const line = new Float64Array( Math.max( w, h ) );
   for ( let y = 0; y < h; ++y )
      for ( let p = 0; p < 3; ++p )
         MLRSkyBoxLine( a, y*w, 1, w, half, nearest, line );
   MLRHeartbeat( "sky" );
   // the columns in turned order, for the memory's sake
   const t = new Float64Array( w*h );
   for ( let y = 0, q = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x, ++q )
         t[x*h + y] = a[q];
   for ( let x = 0; x < w; ++x )
      for ( let p = 0; p < 3; ++p )
         MLRSkyBoxLine( t, x*h, 1, h, half, nearest, line );
   for ( let y = 0, q = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x, ++q )
         a[q] = t[x*h + y];
   MLRHeartbeat( "sky" );
   return a;
}

/*
 * Cells that still hold their stars (no star removal tool), cut at the light
 * of all but the brightest part of the image: a saturated star's core would
 * spread into every band. A new map.
 */
function MLRSkyCut( cells, w, h )
{
   const wide = MLRSkyBox( new Float64Array( cells ), w, h, MLR_OTHERSKY_CUT_WIDTH, true );
   const some = [];
   for ( let q = 0; q < wide.length; q += 7 )
      some.push( wide[q] );
   some.sort( ( a, b ) => a - b );
   const top = some[Math.floor( MLR_OTHERSKY_CUT*(some.length - 1) )];
   return Float32Array.from( cells, v => Math.min( v, top ) );
}

/*
 * D328: the median of the cells round each cell (a square of an odd width,
 * cut at the frame), to one of MLR_PICTURE_LEVELS steps of equal count.
 */
function MLRSkyMedian( a, w, h, width )
{
   const some = [];
   for ( let q = 0, step = Math.max( 1, Math.floor( a.length/20011 ) ); q < a.length; q += step )
      some.push( a[q] );
   some.sort( ( p, q ) => p - q );
   const n = MLR_PICTURE_LEVELS;
   const level = new Float64Array( n );
   for ( let k = 0; k < n; ++k )
      level[k] = some[Math.round( k*(some.length - 1)/(n - 1) )];
   const at = new Uint16Array( a.length );
   for ( let q = 0; q < a.length; ++q )
   {
      let lo = 0;
      let hi = n - 1;
      while ( lo < hi )
      {
         const m = (lo + hi) >> 1;
         if ( level[m] < a[q] )
            lo = m + 1;
         else
            hi = m;
      }
      at[q] = lo;
   }
   const half = (width - 1) >> 1;
   const out = new Float32Array( a.length );
   const count = new Int32Array( n );
   for ( let y = 0; y < h; ++y )
   {
      const y0 = Math.max( 0, y - half );
      const y1 = Math.min( h - 1, y + half );
      count.fill( 0 );
      let all = 0;
      let k = 0;        // the median's step, and how many lie under it
      let under = 0;
      const Column = ( x, by ) =>
      {
         for ( let j = y0; j <= y1; ++j )
         {
            const b = at[j*w + x];
            count[b] += by;
            if ( b < k )
               under += by;
         }
         all += by*(y1 - y0 + 1);
      };
      for ( let x = 0; x < half && x < w; ++x )
         Column( x, 1 );
      for ( let x = 0; x < w; ++x )
      {
         if ( x + half < w )
            Column( x + half, 1 );
         if ( x - half - 1 >= 0 )
            Column( x - half - 1, -1 );
         const middle = all >> 1;
         while ( under > middle )
            under -= count[--k];
         while ( under + count[k] <= middle )
            under += count[k++];
         out[y*w + x] = level[k];
      }
      MLRHeartbeat( "sky" );
   }
   return out;
}

/*
 * D328: cells without their stars where no tool took them out: what stands out
 * of the median around it, and is more than one cell, takes the median. A new
 * map. pixel: the size of the picture's pixels, in cells.
 */
function MLRSkyStarless( cells, w, h, pixel )
{
   const width = 2*Math.ceil( (Math.max( MLR_PICTURE_MEDIAN, MLR_PICTURE_MEDIAN_PIXELS*pixel ) - 1)/2 ) + 1;
   const median = MLRSkyMedian( cells, w, h, width );
   const off = cells.map( ( v, q ) => v - median[q] );
   const some = [];
   for ( let q = 0, step = Math.max( 1, Math.floor( off.length/20011 ) ); q < off.length; q += step )
      some.push( Math.abs( off[q] ) );
   const limit = MLR_PICTURE_STAR*1.4826*MLRMedian( some );
   const star = new Uint8Array( cells.length );
   for ( let y = 1; y < h - 1; ++y )
      for ( let x = 1; x < w - 1; ++x )
      {
         const q = y*w + x;
         if ( !(off[q] > limit) )
            continue;
         let more = 0;
         for ( let j = -1; j <= 1; ++j )
            for ( let i = -1; i <= 1; ++i )
               if ( off[q + j*w + i] > 0 )
                  ++more;
         if ( more < 5 )
            continue;
         const e = MLR_PICTURE_AROUND;
         for ( let j = Math.max( 0, y - e ); j <= Math.min( h - 1, y + e ); ++j )
            for ( let i = Math.max( 0, x - e ); i <= Math.min( w - 1, x + e ); ++i )
               if ( Math.abs( i - x ) + Math.abs( j - y ) <= e )
                  star[j*w + i] = 1;
      }
   return cells.map( ( v, q ) => (star[q] !== 0) ? median[q] : v );
}

/*
 * D328 (design 7.55): one channel of a picture of the same sky as cells of an
 * image, width x height of them. picture: { data, width, height }; grid: {
 * step (cells), columns, rows, x, y } (every step-th cell's place in the
 * picture, its first pixel's middle at 0; NaN: not on it). Returns { cells
 * (its stars taken out), covered (the share of the cells that lie on it; the
 * others take the nearest value), pixel (the size of its pixels, cells) }, or
 * null when nothing of it lies there.
 */
function MLRSkyFromPicture( picture, grid, width, height )
{
   const at = ( a, i, j ) => a[j*grid.columns + i];
   // how large the picture's pixels are: from places next to each other
   const sizes = [];
   for ( let j = 0; j < grid.rows; ++j )
      for ( let i = 0; i + 1 < grid.columns; ++i )
         sizes.push( Math.hypot( at( grid.x, i + 1, j ) - at( grid.x, i, j ), at( grid.y, i + 1, j ) - at( grid.y, i, j ) )/grid.step );
   const known = sizes.filter( v => v > 0 );
   if ( known.length === 0 )
      return null;
   const across = MLRMedian( known );      // of its pixels in a cell
   // a finer picture is averaged first
   const n = Math.max( 1, Math.floor( across + 0.25 ) );
   let a = picture.data;
   let w = picture.width;
   let h = picture.height;
   if ( n > 1 )
   {
      w = Math.floor( w/n );
      h = Math.floor( h/n );
      a = new Float32Array( w*h );
      for ( let y = 0; y < h; ++y )
         for ( let x = 0; x < w; ++x )
         {
            let s = 0;
            for ( let j = 0; j < n; ++j )
               for ( let i = 0; i < n; ++i )
                  s += picture.data[(y*n + j)*picture.width + x*n + i];
            a[y*w + x] = s/(n*n);
         }
   }
   const cells = new Float32Array( width*height );
   let on = 0;
   for ( let y = 0; y < height; ++y )
   {
      const v = Math.min( grid.rows - 2, Math.floor( y/grid.step ) );
      const fv = y/grid.step - v;
      for ( let x = 0; x < width; ++x )
      {
         const u = Math.min( grid.columns - 2, Math.floor( x/grid.step ) );
         const fu = x/grid.step - u;
         const Of = b => (1 - fv)*((1 - fu)*at( b, u, v ) + fu*at( b, u + 1, v )) + fv*((1 - fu)*at( b, u, v + 1 ) + fu*at( b, u + 1, v + 1 ));
         let px = (Of( grid.x ) + 0.5)/n - 0.5;
         let py = (Of( grid.y ) + 0.5)/n - 0.5;
         if ( !(px === px && py === py) )
         {
            cells[y*width + x] = NaN;
            continue;
         }
         if ( px >= -0.5 && py >= -0.5 && px <= w - 0.5 && py <= h - 0.5 )
            ++on;
         px = Math.max( 0, Math.min( w - 1.001, px ) );
         py = Math.max( 0, Math.min( h - 1.001, py ) );
         const i = Math.floor( px );
         const j = Math.floor( py );
         const q = j*w + i;
         cells[y*width + x] = (1 - py + j)*((1 - px + i)*a[q] + (px - i)*a[q + 1]) + (py - j)*((1 - px + i)*a[q + w] + (px - i)*a[q + w + 1]);
      }
   }
   MLRHeartbeat( "sky" );
   const covered = on/cells.length;
   const pixel = 1/across;
   const good = cells.filter( v => v === v );
   if ( good.length === 0 )
      return null;
   if ( good.length < cells.length )
   {
      const usual = MLRMedian( Array.from( good.filter( ( v, q ) => q % 97 === 0 ) ) );
      for ( let q = 0; q < cells.length; ++q )
         if ( cells[q] !== cells[q] )
            cells[q] = usual;
   }
   return { cells: MLRSkyStarless( cells, width, height, pixel ), covered, pixel };
}

/*
 * Whether a filter's reflections lie almost where another's do, by the
 * filters' names: two narrow filters whose wavelengths are within 10 % (Ha,
 * NII and SII among each other), or the same filter. Such an image cannot
 * tell this one's reflections from the sky (R51).
 */
function MLRSkyTooClose( filter, other )
{
   const a = MLRLookupFilter( filter, null );
   const b = MLRLookupFilter( other, null );
   if ( a.id !== null && a.id === b.id )
      return true;
   return a.kind === "narrowband" && b.kind === "narrowband" && a.lambdaNm > 0 && b.lambdaNm > 0 &&
          Math.abs( a.lambdaNm - b.lambdaNm ) < MLR_OTHERSKY_CLOSE*a.lambdaNm;
}

/*
 * The solution of the symmetric system N x = b (m unknowns, row-major), a
 * share ridge of the mean diagonal added; zeros where it cannot be solved.
 */
function MLRSkySolve( N, b, m, ridge )
{
   let trace = 0;
   for ( let i = 0; i < m; ++i )
      trace += N[i*m + i];
   if ( !(trace > 0) )
      return new Float64Array( m );
   for ( let i = 0; i < m; ++i )
      N[i*m + i] += ridge*trace/m;
   const L = MLRCholesky( N, m );
   return (L !== null) ? MLRCholeskySolve( L, m, b ) : new Float64Array( m );
}

function MLRSkyScale( p, weight )
{
   let s = 0;
   let n = 0;
   for ( let q = 0; q < p.length; ++q )
   {
      s += weight[q]*p[q]*p[q];
      n += weight[q];
   }
   return (n > 0 && s > 0) ? Math.sqrt( s/n ) : 0;
}

/*
 * A band with a mix that changes over the frame: adds the prediction of t
 * from P (scales: their sizes) to out.
 */
function MLRSkyLocalBand( t, P, scales, weight, w, h, block, span, ridge, out )
{
   const m = P.length;
   const bw = Math.ceil( w/block );
   const bh = Math.ceil( h/block );
   const pairs = m*(m + 1)/2;
   const many = pairs + m;
   const all = new Float64Array( bw*bh*many );     // the sums of a block side by side
   const v = new Float64Array( m );
   for ( let y = 0, q = 0; y < h; ++y )
   {
      if ( (y & 63) === 0 )
         MLRHeartbeat( "sky" );
      const row = Math.floor( y/block )*bw;
      for ( let x = 0; x < w; ++x, ++q )
      {
         const g = weight[q];
         if ( !(g > 0) )
            continue;
         let k = (row + Math.floor( x/block ))*many;
         for ( let i = 0; i < m; ++i )
            v[i] = P[i][q]/scales[i];
         const gt = g*t[q];
         for ( let i = 0; i < m; ++i )
         {
            const gi = g*v[i];
            for ( let j = i; j < m; ++j, ++k )
               all[k] += gi*v[j];
         }
         for ( let i = 0; i < m; ++i, ++k )
            all[k] += gt*v[i];
      }
   }
   const sums = [];
   for ( let k = 0; k < many; ++k )
   {
      const s = new Float64Array( bw*bh );
      for ( let c = 0; c < s.length; ++c )
         s[c] = all[c*many + k];
      sums.push( MLRSkyBox( s, bw, bh, span, false ) );
   }
   const mix = [];
   for ( let i = 0; i < m; ++i )
      mix.push( new Float64Array( bw*bh ) );
   const b = new Float64Array( m );
   for ( let c = 0; c < bw*bh; ++c )
   {
      const N = new Float64Array( m*m );
      let k = 0;
      for ( let i = 0; i < m; ++i )
         for ( let j = i; j < m; ++j, ++k )
            N[i*m + j] = N[j*m + i] = sums[k][c];
      for ( let i = 0; i < m; ++i, ++k )
         b[i] = sums[k][c];
      const a = MLRSkySolve( N, b, m, ridge );
      for ( let i = 0; i < m; ++i )
         mix[i][c] = a[i]/scales[i];
   }
   // the mix between the blocks' centres, held at the frame's edges
   const At = ( n, count ) =>
   {
      const i0 = new Int32Array( n );
      const f = new Float64Array( n );
      for ( let x = 0; x < n; ++x )
      {
         const u = Math.min( count - 1, Math.max( 0, (x + 0.5)/block - 0.5 ) );
         i0[x] = Math.min( Math.max( 0, count - 2 ), Math.floor( u ) );
         f[x] = u - i0[x];
      }
      return { i0, f };
   };
   const ax = At( w, bw );
   const ay = At( h, bh );
   const dx = (bw > 1) ? 1 : 0;
   const dy = (bh > 1) ? bw : 0;
   for ( let i = 0; i < m; ++i )
   {
      const A = mix[i];
      const p = P[i];
      for ( let y = 0, q = 0; y < h; ++y )
      {
         const r = ay.i0[y]*bw;
         const fy = ay.f[y];
         for ( let x = 0; x < w; ++x, ++q )
         {
            const c = r + ax.i0[x];
            const fx = ax.f[x];
            const top = A[c] + fx*(A[c + dx] - A[c]);
            const low = A[c + dy] + fx*(A[c + dy + dx] - A[c + dy]);
            out[q] += (top + fy*(low - top))*p[q];
         }
      }
      MLRHeartbeat( "sky" );
   }
}

/*
 * A band with one mix for the whole frame, beside a polynomial of the
 * degree given (0 or 2), which is not added.
 */
function MLRSkyWholeBand( t, P, scales, weight, w, h, degree, out )
{
   const k = P.length;
   const m = k + ((degree >= 2) ? 6 : 1);
   const N = new Float64Array( m*m );
   const b = new Float64Array( m );
   const v = new Float64Array( m );
   v[k] = 1;
   for ( let y = 0, q = 0; y < h; ++y )
   {
      if ( (y & 63) === 0 )
         MLRHeartbeat( "sky" );
      const ys = (2*y - h)/w;
      for ( let x = 0; x < w; ++x, ++q )
      {
         const g = weight[q];
         if ( !(g > 0) )
            continue;
         for ( let i = 0; i < k; ++i )
            v[i] = P[i][q]/scales[i];
         if ( degree >= 2 )
         {
            const xs = (2*x - w)/w;
            v[k + 1] = xs;
            v[k + 2] = ys;
            v[k + 3] = xs*xs;
            v[k + 4] = xs*ys;
            v[k + 5] = ys*ys;
         }
         const gt = g*t[q];
         for ( let i = 0; i < m; ++i )
         {
            const gi = g*v[i];
            const row = i*m;
            for ( let j = i; j < m; ++j )
               N[row + j] += gi*v[j];
            b[i] += gt*v[i];
         }
      }
   }
   for ( let i = 0; i < m; ++i )
      for ( let j = 0; j < i; ++j )
         N[i*m + j] = N[j*m + i];
   const a = MLRSkySolve( N, b, m, 1e-9 );
   for ( let i = 0; i < k; ++i )
   {
      const c = a[i]/scales[i];
      const p = P[i];
      for ( let q = 0; q < out.length; ++q )
         out[q] += c*p[q];
   }
}

/*
 * D389 (section 7.82): all bands of a map, the finest first, as MLRSkyPass()
 * works them out one by one.
 */
function MLRSkyBands( a, width, height, widths )
{
   const rest = new Float64Array( a );
   const bands = widths.map( wide =>
   {
      const low = MLRSkyBox( new Float64Array( a ), width, height, wide, true );
      for ( let q = 0; q < low.length; ++q )
      {
         const v = low[q];
         low[q] = rest[q] - v;
         rest[q] = v;
      }
      return low;
   } );
   return bands.concat( [ rest ] );
}

/*
 * The sky of maps[0] from the maps after it, the cells counting by weight.
 * bands: the maps' MLRSkyBands(), or null: worked out here, one at a time (all
 * of them take much memory).
 */
function MLRSkyPass( maps, bands, weight, width, height, o )
{
   const n = width*height;
   // each map at the band's finer end: the map smoothed by the width before
   const rest = (bands === null) ? maps.map( a => new Float64Array( a ) ) : null;
   const sky = new Float64Array( n );
   for ( let j = 0; j <= o.widths.length; ++j )
   {
      const last = j === o.widths.length;
      const band = (bands !== null) ? bands.map( b => b[j] ) : rest.map( ( a, i ) =>
      {
         if ( last )
            return a;
         const low = MLRSkyBox( new Float64Array( maps[i] ), width, height, o.widths[j], true );
         for ( let q = 0; q < n; ++q )
         {
            const v = low[q];
            low[q] = a[q] - v;
            a[q] = v;
         }
         return low;
      } );
      const P = band.slice( 1 );
      const scales = P.map( p => MLRSkyScale( p, weight ) );
      const use = P.map( ( p, i ) => i ).filter( i => scales[i] > 0 );
      if ( use.length === 0 )
         continue;
      const Q = use.map( i => P[i] );
      const S = use.map( i => scales[i] );
      if ( o.blocks[j] > 0 )
         MLRSkyLocalBand( band[0], Q, S, weight, width, height, o.blocks[j], o.span, o.ridge, sky );
      else
         MLRSkyWholeBand( band[0], Q, S, weight, width, height, last ? 2 : 0, sky );
   }
   return sky;
}

/*
 * The weights of the next pass: valid, less where |target - sky| is far
 * above its usual size.
 */
function MLRSkyWeights( target, sky, valid, width, height )
{
   const n = width*height;
   const e = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
      e[q] = target[q] - sky[q];
   MLRSkyBox( e, width, height, 3, true );
   const Some = fn =>
   {
      const list = [];
      for ( let q = 0; q < n; q += 7 )
         if ( valid[q] > 0 )
            list.push( fn( e[q] ) );
      return (list.length > 0) ? MLRMedian( list ) : 0;
   };
   const middle = Some( v => v );
   const size = 1.4826*Some( v => Math.abs( v - middle ) );
   if ( !(size > 0) )
      return valid;
   const w = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      const u = Math.pow( (e[q] - middle)/(MLR_OTHERSKY_OFF*size), 2 );
      w[q] = 1/(1 + u*u);
   }
   MLRSkyBox( w, width, height, 7, true );
   for ( let q = 0; q < n; ++q )
      w[q] *= valid[q];
   return w;
}

/*
 * The sky of target (a map of width x height cells) from the maps others
 * (same size), as a Float32Array of cells counted from its low end, or null
 * without a usable map. options: weight (cells, 0 ... 1: how much a cell
 * counts in the fits), widths, blocks, span, ridge, passes (2), kept (a Map:
 * the others' bands are kept in it by their arrays, for the next call with the
 * same widths). Cells that are not finite, or 0 or less in any map (the empty
 * borders of registered images), do not count.
 */
function MLRSkyFromOthers( target, others, width, height, options )
{
   const o = { widths: MLROption( options, "widths", MLR_OTHERSKY_WIDTHS ), blocks: MLROption( options, "blocks", MLR_OTHERSKY_BLOCKS ),
               span: MLROption( options, "span", MLR_OTHERSKY_SPAN ), ridge: MLROption( options, "ridge", MLR_OTHERSKY_RIDGE ) };
   const given = MLROption( options, "weight", null );
   const kept = MLROption( options, "kept", null );
   const n = width*height;
   const list = others.filter( p => p.length === n );
   if ( target.length !== n || list.length === 0 )
      return null;
   const weight = new Float64Array( n );
   let count = 0;
   for ( let q = 0; q < n; ++q )
   {
      let g = (given !== null) ? given[q] : 1;
      if ( !(target[q] > 0) )
         g = 0;
      for ( const p of list )
         if ( !(p[q] > 0) )
            g = 0;
      weight[q] = g;
      if ( g > 0 )
         ++count;
   }
   if ( count < 0.2*n )
      return null;
   // the maps, the target first; an empty cell takes the map's mean, so that
   // a border makes no more of an edge than it must
   const Whole = p =>
   {
      const a = new Float64Array( n );
      let s = 0;
      let k = 0;
      for ( let q = 0; q < n; ++q )
         if ( p[q] > 0 && isFinite( p[q] ) )
         {
            s += p[q];
            ++k;
         }
      const mean = (k > 0) ? s/k : 0;
      for ( let q = 0; q < n; ++q )
         a[q] = (p[q] > 0 && isFinite( p[q] )) ? p[q] : mean;
      return a;
   };
   let maps = null;
   let bands = null;
   if ( kept === null )
      maps = [ target ].concat( list ).map( Whole );
   else
   {
      maps = [ Whole( target ) ];
      bands = [ target ].concat( list ).map( ( p, i ) =>
      {
         const b = kept.get( p ) || MLRSkyBands( (i === 0) ? maps[0] : Whole( p ), width, height, o.widths );
         if ( i > 0 )
            kept.set( p, b );
         return b;
      } );
   }
   let sky = MLRSkyPass( maps, bands, weight, width, height, o );
   for ( let p = 1; p < MLROption( options, "passes", MLR_OTHERSKY_PASSES ); ++p )
      sky = MLRSkyPass( maps, bands, MLRSkyWeights( maps[0], sky, weight, width, height ), width, height, o );
   // counted from its low end: taking it out makes no sample darker than the
   // darkest sky
   const some = [];
   for ( let q = 0; q < n; q += 7 )
      if ( weight[q] > 0 )
         some.push( sky[q] );
   some.sort( ( a, b ) => a - b );
   const low = (some.length > 0) ? some[Math.floor( MLR_OTHERSKY_LOW*(some.length - 1) )] : 0;
   const out = new Float32Array( n );
   for ( let q = 0; q < n; ++q )
      out[q] = sky[q] - low;
   return out;
}

/*
 * D469 (design 7.112): how alike two maps of cells are: the correlation of
 * their structures between 3 and 31 cells, what stands out of them cut. R93:
 * 0.3 to 0.9 for a picture that shows the image's nebula, 0.01 to 0.2 for the
 * near infrared plate, the warm dust or a line the nebula does not shine in,
 * about 0 for another part of the sky.
 */
function MLRSkyLikeness( a, b, width, height )
{
   const n = width*height;
   const some = [];
   const Shown = c =>
   {
      const fine = MLRSkyBox( new Float64Array( c ), width, height, 3, true );
      const wide = MLRSkyBox( new Float64Array( c ), width, height, 31, true );
      some.length = 0;
      for ( let q = 0; q < n; ++q )
      {
         fine[q] -= wide[q];
         if ( q % 7 === 0 && a[q] > 0 && b[q] > 0 )
            some.push( Math.abs( fine[q] ) );
      }
      const most = (some.length > 0) ? MLR_OTHERSKY_LIKE_CUT*1.4826*MLRMedian( some ) : 0;
      for ( let q = 0; q < n; ++q )
         fine[q] = Math.max( -most, Math.min( most, fine[q] ) );
      return fine;
   };
   const x = Shown( a );
   const y = Shown( b );
   let count = 0;
   let sx = 0;
   let sy = 0;
   let xx = 0;
   let yy = 0;
   let xy = 0;
   for ( let q = 0; q < n; ++q )
      if ( a[q] > 0 && b[q] > 0 )
      {
         ++count;
         sx += x[q];
         sy += y[q];
         xx += x[q]*x[q];
         yy += y[q]*y[q];
         xy += x[q]*y[q];
      }
   if ( count === 0 )
      return 0;
   const v = (xx - sx*sx/count)*(yy - sy*sy/count);
   return (v > 0) ? (xy - sx*sy/count)/Math.sqrt( v ) : 0;
}

/*
 * How much of a map's structure (from 7 to 127 cells) is left when the sky
 * is taken out: about 0.15 to 0.4 where the other images show the same sky
 * (R51), near 1 where they do not.
 */
function MLRSkyLeft( target, sky, width, height )
{
   const Size = a =>
   {
      const fine = MLRSkyBox( new Float64Array( a ), width, height, 7, true );
      const wide = MLRSkyBox( new Float64Array( a ), width, height, 127, true );
      const some = [];
      for ( let q = 0; q < fine.length; q += 7 )
         some.push( Math.abs( fine[q] - wide[q] ) );
      return MLRMedian( some );
   };
   const all = Size( target );
   return (all > 0) ? Size( Float64Array.from( target, ( v, q ) => v - sky[q] ) )/all : 1;
}

#define MLR_SKY_STARS_OF         0.005   // D393: the brightest points of the one image
#define MLR_SKY_STARS_IN         0.02    // are looked for among so many of the other's

/*
 * D393 (design 7.85): whether two images of a size (cells, with their stars)
 * show the same stars at the same places: the share of the brightest points of
 * a (against what is about them) that are bright in b too. Well over a half
 * for registered images, 0.02 by chance.
 */
function MLRSkySameStars( a, b, width, height )
{
   const Points = X =>
   {
      const about = MLRSkyBox( new Float64Array( X ), width, height, 9, true );
      return Float64Array.from( X, ( v, q ) => v - about[q] );
   };
   const Above = ( P, share ) =>
   {
      const sorted = Float64Array.from( P ).sort();
      return sorted[Math.max( 0, Math.min( P.length - 1, Math.floor( (1 - share)*P.length ) ) )];
   };
   const A = Points( a );
   const B = Points( b );
   const inA = Above( A, MLR_SKY_STARS_OF );
   const inB = Above( B, MLR_SKY_STARS_IN );
   let all = 0;
   let both = 0;
   for ( let q = 0; q < A.length; ++q )
      if ( A[q] > inA )
      {
         ++all;
         if ( B[q] > inB )
            ++both;
      }
   return (all > 0) ? both/all : 0;
}

#define MLR_SKY_GRAIN_TILE       96      // D432: pixels
#define MLR_SKY_GRAIN_TILES      7       // along each axis
#define MLR_SKY_GRAIN_SAME       0.2     // two images whose grain goes together by more than this are not two
#define MLR_SKY_GRAIN_NOISE      0.6     // what the grain filter keeps of noise, against a wider one: 1.4 or more; of stars and nebula: 0.1

/*
 * D432 (design 7.93): how much of its grain a whole channel a (W x H) has in
 * common with another, b: the correlation of what changes from pixel to pixel
 * along both axes at once, stars left out, the middle one of tiles all over the
 * image. The noise of two masters is their own: 0.02 or less. An image made
 * from the other (its continuum subtracted, a copy corrected before) has it
 * too: 0.9. Between -1 and 1; 0 where it cannot be told: where the noise was
 * taken out of one of them, what is left are the stars and the nebula, which
 * every filter has in common.
 */
function MLRSkySameGrain( a, b, W, H )
{
   const S = MLR_SKY_GRAIN_TILE;
   const T = MLR_SKY_GRAIN_TILES;
   if ( W < 3*S || H < 3*S || a.length !== b.length )
      return 0;
   // { d, sigma (0: not noise) }
   const Grain = ( X, x0, y0 ) =>
   {
      const d = new Float64Array( S*S );
      const wide = new Float64Array( S*S );
      for ( let j = 0, k = 0; j < S; ++j )
         for ( let i = 0, q = (y0 + j)*W + x0; i < S; ++i, ++q, ++k )
         {
            const beside = 0.25*(X[q - 1] + X[q + 1] + X[q - W] + X[q + W]);
            const v = X[q] - 2*beside + 0.25*(X[q - W - 1] + X[q - W + 1] + X[q + W - 1] + X[q + W + 1]);
            d[k] = (v === v) ? v : 0;
            wide[k] = (v === v) ? X[q] - beside : 0;
         }
      const sigma = MLRMADSigma( d );
      const w = MLRMADSigma( wide );
      return { d, sigma: (sigma*sigma >= MLR_SKY_GRAIN_NOISE*w*w) ? sigma : 0 };
   };
   const list = [];
   for ( let v = 0; v < T; ++v )
      for ( let u = 0; u < T; ++u )
      {
         const x0 = 1 + Math.floor( (u + 0.5)/T*(W - S - 2) );
         const y0 = 1 + Math.floor( (v + 0.5)/T*(H - S - 2) );
         const A = Grain( a, x0, y0 );
         const B = Grain( b, x0, y0 );
         const p = A.d;
         const r = B.d;
         const sp = 3*A.sigma;
         const sr = 3*B.sigma;
         if ( !(sp > 0) || !(sr > 0) )
            continue;
         let pp = 0;
         let rr = 0;
         let pr = 0;
         for ( let k = 0; k < p.length; ++k )
            if ( Math.abs( p[k] ) < sp && Math.abs( r[k] ) < sr )
            {
               pp += p[k]*p[k];
               rr += r[k]*r[k];
               pr += p[k]*r[k];
            }
         if ( pp > 0 && rr > 0 )
            list.push( pr/Math.sqrt( pp*rr ) );
      }
   return (list.length >= 5) ? MLRMedian( list ) : 0;
}

/*
 * A copy of a whole channel (W x H) less the sky (cells of factor pixels),
 * bilinear between the cells' centres. The brightest samples (a saturated
 * star's flat top, by which it is known) stay as they are; starless true
 * (the stars are out: the brightest samples are nebula): none do.
 */
function MLRSkyTaken( X, W, H, sky, width, height, factor, starless )
{
   let top = 0;
   for ( let q = 0; q < X.length; ++q )
      if ( X[q] > top )
         top = X[q];
   const keep = (starless === true) ? Infinity : MLR_OTHERSKY_KEEP*top;
   const out = new Float32Array( X.length );
   const rows = 128;
   const strip = new Float32Array( W*rows );
   for ( let y0 = 0; y0 < H; y0 += rows )
   {
      MLRHeartbeat( "sky" );
      const n = Math.min( rows, H - y0 );
      MLRUpsampleBilinear( sky, width, height, factor, W, H, { x0: 0, y0, width: W, height: n }, strip );
      for ( let q = y0*W, k = 0; k < n*W; ++q, ++k )
         out[q] = (X[q] > keep) ? X[q] : X[q] - strip[k];
   }
   return out;
}

#endif   // __MLRSky_js

// ----------------------------------------------------------------------------
// EOF MLRSky.js - Released 2027-01-01
// ----------------------------------------------------------------------------
