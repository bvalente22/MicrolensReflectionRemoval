// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRContrast.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.40
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The preview's contrast (design section 7.44, D304): a display that makes
 * faint reflections, and a change of their correction, plain to see. Display
 * only: nothing here is read by Apply.
 *
 *    n4     = MLRContrastNoise( channel, W, H )       grain of 4 px blocks
 *    field  = MLRContrastField( reference, pattern, options )
 *    levels = MLRContrastLevels( field, tile, linked )       on a grid
 *    d      = MLRContrastPlane( plane, levels[c], field, tile, strength )
 *
 * A value x of the picture is shown as
 *
 *    d = 1/2 + 1/2 u/sqrt( 1 + u^2 )      u = G * [ ( x - b )/k ]/g
 *
 * b is the background (the light of the star's surroundings and of the
 * nebula, wider than a reflection; close to a star its glow, D320), k the unevenness of the image around the
 * point, G a smoothing by a few image pixels that quiets the grain, and g
 * the Contrast slider's. The background is mid-grey: light that is left is
 * lighter, light taken out in excess is darker.
 *
 * The picture must stay steady while the correction is edited (D302, D305):
 * b, k and G are made once, from the correction as fitted, and never follow
 * an edit, so a change shows as exactly what it changes and nowhere else.
 * The smoothing runs on whole numbers: a sample's result depends on its own
 * surroundings alone, to the last digit.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRContrast_js
#define __MLRContrast_js

#define MLR_CONTRAST_CELLS        9      // the background's cells per reflection radius
#define MLR_CONTRAST_CELL_SIDE    12     // at most this many samples a side make a cell's median
#define MLR_CONTRAST_SMOOTH       0.7    // the background's smoothing, in reflection radii
#define MLR_CONTRAST_SPREAD       1.0    // the unevenness's smoothing, in reflection radii
#define MLR_CONTRAST_RINGS        25     // rings of the light around a star
#define MLR_CONTRAST_MASK         0.15   // a cell counts half where the pattern has this share of its strength
#define MLR_CONTRAST_MASK_FLOOR   0.03   // and never less than this
#define MLR_CONTRAST_CENTRES      3      // at most this many stars get rings
#define MLR_CONTRAST_PASSES       2      // the slope of the sky and the rings, in turn
#define MLR_CONTRAST_K            1.2    // k in units of the unevenness
#define MLR_CONTRAST_STEEP        0.5    // and in units of the background's step from cell to cell (a star's glow)
#define MLR_CONTRAST_GRAIN        4.5    // the smoothing (image px) in units of n4/k0
#define MLR_CONTRAST_GRAIN_MAX    6      // at most 6 image px
#define MLR_CONTRAST_GRAIN_RADII  60     // and at most a 60th of a reflection's radius
#define MLR_CONTRAST_K_NOISE      3.2    // k0 at least this many n4 over the smoothing
#define MLR_CONTRAST_CLIP         6      // u beyond +-6 is as good as white or black: cut before smoothing
#define MLR_CONTRAST_UNIT         1024   // steps per k: the smoothing runs on whole numbers
#define MLR_CONTRAST_STRENGTH     50     // the slider's default
#define MLR_CONTRAST_GLOW_FROM    0.06   // a star's glow is followed from here (reflection radii; its core stays white)
#define MLR_CONTRAST_GLOW_UNEVEN  0.15   // a glow is this uneven round the star: k grows by it, and its cells count less
#define MLR_CONTRAST_GLOW_TO      1.3    // to here, where nothing of it is taken off any more
#define MLR_CONTRAST_GLOW_STEP    1.15   // one ring's distance over the last
#define MLR_CONTRAST_GLOW_MOST    600    // samples of a ring that make its mean

/*
 * g of a slider position (0 ... 100): 8 at 0, 2 at 50, 1/2 at 100.
 */
function MLRContrastGain( strength )
{
   const v = Math.max( 0, Math.min( 100, Number( strength ) ) );
   return 2*Math.pow( 4, (50 - v)/50 );
}

/*
 * The median of the first n values of a typed array (reordered).
 */
function MLRContrastMedian( a, n )
{
   if ( n <= 0 )
      return 0;
   const s = a.subarray( 0, n );
   s.sort();
   return (n & 1) ? s[(n - 1) >> 1] : 0.5*(s[n/2 - 1] + s[n/2]);
}

/*
 * The grain of an image channel as the spread of the means of 4 x 4 px
 * blocks (it counts the grain that stacking made coarser than a pixel): a
 * block against the middle of the two 8 px to its sides, so that a gradient
 * is not taken for grain.
 */
function MLRContrastNoise( channel, width, height )
{
   const nx = Math.floor( (width - 20)/16 );
   const ny = Math.floor( (height - 4)/16 );
   if ( nx < 1 || ny < 1 )
      return 0;
   const step = Math.max( 1, Math.ceil( Math.sqrt( nx*ny/40000 ) ) );
   const out = new Float32Array( Math.ceil( nx/step )*Math.ceil( ny/step ) );
   let n = 0;
   for ( let j = 0; j < ny; j += step )
      for ( let i = 0; i < nx; i += step )
      {
         let a = 0;
         let b = 0;
         let black = false;
         for ( let y = 0; y < 4; ++y )
         {
            const row = (16*j + y)*width + 16*i;
            for ( let x = 0; x < 4; ++x )
            {
               const p = channel[row + x];
               const q = channel[row + 8 + x];
               const r = channel[row + 16 + x];
               a += (p + r)/2;
               b += q;
               if ( p === 0 || q === 0 || r === 0 )
                  black = true;
            }
         }
         if ( !black )
            out[n++] = Math.abs( a - b )/16;
      }
   return 1.4826*MLRContrastMedian( out, n )/Math.sqrt( 1.5 );
}

/*
 * The medians of cells of f x f samples (samples of 0, a border, left out),
 * and which cells hold enough of them: { value, known }.
 */
function MLRContrastCells( plane, width, height, f )
{
   const w = Math.ceil( width/f );
   const h = Math.ceil( height/f );
   const step = Math.max( 1, Math.ceil( f/MLR_CONTRAST_CELL_SIDE ) );
   const value = new Float64Array( w*h );
   const known = new Uint8Array( w*h );
   const buffer = new Float32Array( f*f );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         let n = 0;
         let all = 0;
         const y1 = Math.min( height, (j + 1)*f );
         const x1 = Math.min( width, (i + 1)*f );
         for ( let y = j*f; y < y1; y += step )
            for ( let x = i*f; x < x1; x += step )
            {
               const v = plane[y*width + x];
               ++all;
               if ( v !== 0 )
                  buffer[n++] = v;
            }
         if ( 2*n >= all )
         {
            value[j*w + i] = MLRContrastMedian( buffer, n );
            known[j*w + i] = 1;
         }
      }
   return { value, known, w, h };
}

/*
 * The sums of cells under a Gaussian (sigma in cells), along the rows and
 * then down the columns.
 */
function MLRContrastGaussian( value, w, h, sigma )
{
   const r = Math.max( 1, Math.ceil( 3*sigma ) );
   const kernel = new Float64Array( 2*r + 1 );
   for ( let i = -r; i <= r; ++i )
      kernel[i + r] = Math.exp( -0.5*i*i/(sigma*sigma) );
   const rows = new Float64Array( w*h );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const t1 = Math.min( w - 1, i + r );
         let s = 0;
         for ( let t = Math.max( 0, i - r ); t <= t1; ++t )
            s += kernel[t - i + r]*value[j*w + t];
         rows[j*w + i] = s;
      }
   const out = new Float64Array( w*h );
   for ( let j = 0; j < h; ++j )
      for ( let t = Math.max( 0, j - r ); t <= Math.min( h - 1, j + r ); ++t )
      {
         const k = kernel[t - j + r];
         for ( let i = 0; i < w; ++i )
            out[j*w + i] += k*rows[t*w + i];
      }
   return out;
}

/*
 * A Gaussian smoothing of cells that counts each cell by its weight: a
 * function of the values.
 */
function MLRContrastSmoother( weight, w, h, sigma )
{
   const under = MLRContrastGaussian( weight, w, h, sigma );
   return value =>
   {
      const top = new Float64Array( value.length );
      for ( let q = 0; q < top.length; ++q )
         top[q] = value[q]*weight[q];
      const a = MLRContrastGaussian( top, w, h, sigma );
      for ( let q = 0; q < a.length; ++q )
         a[q] = (under[q] > 1e-12) ? a[q]/under[q] : 0;
      return a;
   };
}

/*
 * D320 (design 7.50): the glow of a star at (x, y) (image px) in a plane (samples of
 * scale px), as means in rings about it from r0 to r1 (of the darker half of
 * the samples but the darkest tenth: the star's spikes and nebula only add
 * light), each step times as far out as the last, over the light at r1:
 * { x, y, r0, step, r1, level }.
 * The cells of the background are far too wide to follow it, and what a star
 * removal tool leaves of it; so it is taken off by itself. A ring is even all
 * round and wide, so an edge of a reflection, whose middle lies elsewhere, is
 * not in it. null where too little of the rings lies in the frame.
 */
function MLRContrastGlow( plane, width, height, scale, x, y, r0, r1 )
{
   const n = Math.max( 2, Math.round( Math.log( r1/r0 )/Math.log( MLR_CONTRAST_GLOW_STEP ) ) + 1 );
   const step = Math.log( r1/r0 )/(n - 1);
   const reach = r1*Math.exp( step/2 );
   const rings = [];
   for ( let k = 0; k < n; ++k )
      rings.push( [] );
   const j0 = Math.max( 0, Math.floor( (y - reach)/scale ) );
   const j1 = Math.min( height - 1, Math.ceil( (y + reach)/scale ) );
   const i0 = Math.max( 0, Math.floor( (x - reach)/scale ) );
   const i1 = Math.min( width - 1, Math.ceil( (x + reach)/scale ) );
   for ( let j = j0; j <= j1; ++j )
      for ( let i = i0; i <= i1; ++i )
      {
         const v = plane[j*width + i];
         const r = Math.hypot( (i + 0.5)*scale - 0.5 - x, (j + 0.5)*scale - 0.5 - y );
         const k = Math.round( Math.log( Math.max( 1e-3, r )/r0 )/step );
         if ( v !== 0 && k >= 0 && k < n )
            rings[k].push( v );
      }
   const level = new Float64Array( n );
   let known = 0;
   for ( let k = 0; k < n; ++k )
   {
      // what the ring holds when it lies in the frame
      const r = r0*Math.exp( k*step );
      const all = 2*Math.PI*r*r*step/(scale*scale);
      const every = Math.max( 1, Math.floor( rings[k].length/MLR_CONTRAST_GLOW_MOST ) );
      const some = Float64Array.from( rings[k].filter( ( v, i ) => i % every === 0 ) ).sort();
      const from = Math.floor( 0.1*some.length );
      const to = Math.ceil( 0.5*some.length );
      let sum = 0;
      for ( let i = from; i < to; ++i )
         sum += some[i];
      level[k] = (some.length >= 6 && rings[k].length > 0.4*all) ? sum/(to - from) : NaN;
      if ( level[k] === level[k] )
         ++known;
   }
   if ( known < n/2 || !(level[n - 1] === level[n - 1]) )
      return null;
   for ( let k = n - 2; k >= 0; --k )
      if ( !(level[k] === level[k]) )
         level[k] = level[k + 1];
   const end = level[n - 1];
   return { x, y, r0, step, r1, level: level.map( v => v - end ) };
}

/*
 * Glows (MLRContrastGlow()) added sign times to the samples of a tile (which
 * may begin at a part of a sample).
 */
function MLRContrastAddGlows( glows, tile, plane, sign )
{
   for ( const g of glows )
   {
      const n = g.level.length;
      const At = k => g.level[Math.max( 0, Math.min( n - 1, k ) )];
      const j1 = Math.min( tile.height - 1, Math.ceil( (g.y + g.r1)/tile.scale - tile.y0 ) );
      const i0 = Math.max( 0, Math.floor( (g.x - g.r1)/tile.scale - tile.x0 ) );
      const i1 = Math.min( tile.width - 1, Math.ceil( (g.x + g.r1)/tile.scale - tile.x0 ) );
      for ( let j = Math.max( 0, Math.floor( (g.y - g.r1)/tile.scale - tile.y0 ) ); j <= j1; ++j )
         for ( let i = i0; i <= i1; ++i )
         {
            const r = Math.hypot( (tile.x0 + i + 0.5)*tile.scale - 0.5 - g.x, (tile.y0 + j + 0.5)*tile.scale - 0.5 - g.y );
            if ( r >= g.r1 )
               continue;
            const u = Math.max( 0, Math.log( Math.max( 1e-3, r )/g.r0 )/g.step );
            const k = Math.floor( u );
            const t = u - k;
            const a = At( k - 1 );
            const b = At( k );
            const c = At( k + 1 );
            const d = At( k + 2 );
            // a smooth line through the rings
            plane[j*tile.width + i] += sign*(b + 0.5*t*(c - a + t*(2*a - 5*b + 4*c - d + t*(3*(b - c) + d - a))));
         }
   }
}

/*
 * The light around a star at (x, y) (in cells): the median in rings
 * even in log( r ), read between them. Taken off value in place and added
 * to total. D320: every known cell of a ring counts the same: by the weights,
 * the small arc of a ring that lies outside a reflection would speak for all
 * of it.
 */
function MLRContrastRings( value, weight, w, h, x, y, total )
{
   const n = w*h;
   const t = new Float64Array( n );
   let top = 0;
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const v = Math.log( Math.max( 1, Math.hypot( i + 0.5 - x, j + 0.5 - y ) ) );
         t[j*w + i] = v;
         top = Math.max( top, v );
      }
   if ( !(top > 0) )
      return;
   const rings = [];
   for ( let k = 0; k < MLR_CONTRAST_RINGS; ++k )
      rings.push( [] );
   for ( let q = 0; q < n; ++q )
      if ( weight[q] > 0 )
         rings[Math.min( MLR_CONTRAST_RINGS - 1, Math.floor( t[q]/top*MLR_CONTRAST_RINGS ) )].push( q );
   const at = [];
   const level = [];
   for ( const ring of rings )
      if ( ring.length > 0 )
      {
         at.push( ring.reduce( ( s, q ) => s + t[q], 0 )/ring.length );
         level.push( MLRContrastMedian( Float64Array.from( ring, q => value[q] ), ring.length ) );
      }
   if ( at.length === 0 )
      return;
   for ( let q = 0; q < n; ++q )
   {
      const v = t[q];
      let k = 0;
      while ( k < at.length - 1 && at[k + 1] < v )
         ++k;
      let p = level[k];
      if ( v > at[k] && k < at.length - 1 )
         p += (level[k + 1] - level[k])*(v - at[k])/(at[k + 1] - at[k]);
      value[q] -= p;
      total[q] += p;
   }
}

/*
 * The slope of the sky across the image: the weighted plane through the
 * cells, those far off it cut. Taken off value in place and added to total.
 */
function MLRContrastSlope( value, weight, w, h, total )
{
   const n = w*h;
   const buffer = new Float64Array( n );
   let p = [ 0, 0, 0 ];
   const Off = q => value[q] - (p[0] + p[1]*((q % w)/w - 0.5) + p[2]*(Math.floor( q/w )/h - 0.5));
   for ( let pass = 0; pass < 4; ++pass )
   {
      let m = 0;
      for ( let q = 0; q < n; ++q )
         if ( weight[q] > 0 )
            buffer[m++] = Off( q );
      const middle = MLRContrastMedian( buffer, m );
      for ( let i = 0; i < m; ++i )
         buffer[i] = Math.abs( buffer[i] - middle );
      const cut = 3*1.4826*MLRContrastMedian( buffer, m );
      const s = new Float64Array( 9 );
      for ( let q = 0; q < n; ++q )
         if ( weight[q] > 0 )
         {
            const d = Off( q );
            if ( Math.abs( d - middle ) > cut )
               continue;
            const g = weight[q];
            const x = (q % w)/w - 0.5;
            const y = Math.floor( q/w )/h - 0.5;
            s[0] += g;
            s[1] += g*x;
            s[2] += g*y;
            s[3] += g*x*x;
            s[4] += g*x*y;
            s[5] += g*y*y;
            s[6] += g*d;
            s[7] += g*d*x;
            s[8] += g*d*y;
         }
      const a = s[3]*s[5] - s[4]*s[4];
      const b = s[2]*s[4] - s[1]*s[5];
      const c = s[1]*s[4] - s[2]*s[3];
      const det = s[0]*a + s[1]*b + s[2]*c;
      if ( !(det > 1e-9*s[0]*s[0]*s[0]) )
         break;
      p = [ p[0] + (a*s[6] + b*s[7] + c*s[8])/det,
            p[1] + (b*s[6] + (s[0]*s[5] - s[2]*s[2])*s[7] + (s[1]*s[2] - s[0]*s[4])*s[8])/det,
            p[2] + (c*s[6] + (s[1]*s[2] - s[0]*s[4])*s[7] + (s[0]*s[3] - s[1]*s[1])*s[8])/det ];
   }
   for ( let q = 0; q < n; ++q )
   {
      const d = Off( q );
      total[q] += value[q] - d;
      value[q] = d;
   }
}

/*
 * The fixed part of the contrast: the background and the unevenness of every
 * channel in cells, and the smoothing.
 *
 *    reference   per channel the corrected picture (as fitted) on a grid,
 *                without its stars when those are hidden
 *    pattern     per channel what the correction takes out there (the cells
 *                it covers hardly count, so what is left of a reflection
 *                does not pass for background)
 *    options     { width, height, scale (the grid), radius (a reflection's,
 *                image px), centres [ { x, y } ] (image px), noise (per
 *                channel, MLRContrastNoise()) }
 *
 * Returns { cell (image px), w, h, grain (image px), channels: [ { level,
 * spread, glows (MLRContrastGlow(), of the centres) } ] }.
 */
function MLRContrastField( reference, pattern, options )
{
   const o = options;
   const radius = Math.max( 4*o.scale, o.radius );
   const f = Math.max( 4, Math.round( radius/o.scale/MLR_CONTRAST_CELLS ) );
   const cell = f*o.scale;
   const channels = [];
   let grain = 0;
   let w = 0;
   let h = 0;
   for ( let c = 0; c < reference.length; ++c )
   {
      // D320: the glow of each star, taken off first
      const glows = [];
      let plane = reference[c];
      for ( const at of (o.centres || []).slice( 0, MLR_CONTRAST_CENTRES ) )
      {
         const glow = MLRContrastGlow( plane, o.width, o.height, o.scale, at.x, at.y,
                                       Math.max( 2*o.scale, MLR_CONTRAST_GLOW_FROM*radius ), MLR_CONTRAST_GLOW_TO*radius );
         if ( glow === null )
            continue;
         const less = Float32Array.from( plane );
         MLRContrastAddGlows( [ glow ], { x0: 0, y0: 0, width: o.width, height: o.height, scale: o.scale }, less, -1 );
         // (a border of zeros stays one)
         for ( let q = 0; q < less.length; ++q )
            if ( plane[q] === 0 )
               less[q] = 0;
         plane = less;
         glows.push( glow );
      }
      const cells = MLRContrastCells( plane, o.width, o.height, f );
      w = cells.w;
      h = cells.h;
      const n = w*h;
      const value = cells.value;
      const buffer = new Float64Array( n );
      const Median = ( a, only ) =>
      {
         let m = 0;
         for ( let q = 0; q < n; ++q )
            if ( only( q ) )
               buffer[m++] = a( q );
         return MLRContrastMedian( buffer, m );
      };
      const Known = q => cells.known[q] === 1;
      // the pattern's strength in the cells, and the weights it leaves
      const strength = new Float64Array( n );
      let top = 0;
      let count = 0;
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            const y = Math.min( o.height - 1, j*f + (f >> 1) );
            const x = Math.min( o.width - 1, i*f + (f >> 1) );
            const v = Math.max( 0, pattern[c][y*o.width + x] );
            strength[j*w + i] = v;
            if ( v > 0 )
               buffer[count++] = v;
         }
      if ( count > 0 )
      {
         const s = buffer.subarray( 0, count );
         s.sort();
         top = s[Math.min( count - 1, Math.floor( 0.9*count ) )];
      }
      const weight = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
         if ( cells.known[q] === 1 )
         {
            const r = (top > 0) ? strength[q]/(MLR_CONTRAST_MASK*top) : 0;
            weight[q] = Math.max( MLR_CONTRAST_MASK_FLOOR, 1/(1 + r*r) );
         }
      // D320: where a star's glow is bright, what is left of it says little
      if ( glows.length > 0 )
      {
         const usual = Median( q => value[q], Known );
         const size = 1.4826*Median( q => Math.abs( value[q] - usual ), Known );
         const bright = new Float64Array( n );
         MLRContrastAddGlows( glows, { x0: 0, y0: 0, width: w, height: h, scale: cell }, bright, 1 );
         if ( size > 0 )
            for ( let q = 0; q < n; ++q )
               weight[q] /= 1 + Math.pow( 2*MLR_CONTRAST_GLOW_UNEVEN*bright[q]/size, 2 );
      }
      // the slope of the sky and the light around the stars (each hides a
      // part of the other), then what is wider than a reflection
      const level = new Float64Array( n );
      for ( let pass = 0; pass < MLR_CONTRAST_PASSES; ++pass )
      {
         MLRContrastSlope( value, weight, w, h, level );
         for ( const at of (o.centres || []).slice( 0, MLR_CONTRAST_CENTRES ) )
            MLRContrastRings( value, weight, w, h, at.x/cell, at.y/cell, level );
      }
      const middle = Median( q => value[q], Known );
      const cut = 5*1.4826*Median( q => Math.abs( value[q] - middle ), Known );
      const first = value.map( v => Math.max( middle - cut, Math.min( middle + cut, v ) ) );
      const Wide = MLRContrastSmoother( weight, w, h, MLR_CONTRAST_SMOOTH*radius/cell );
      const Around = MLRContrastSmoother( weight, w, h, MLR_CONTRAST_SPREAD*radius/cell );
      let smooth = Wide( first );
      let spread = null;
      for ( let pass = 0; pass < 4; ++pass )
      {
         const cap = 6*1.4826*Median( q => Math.abs( value[q] - smooth[q] ), Known );
         const square = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
         {
            const d = Math.min( cap, Math.abs( value[q] - smooth[q] ) );
            square[q] = d*d;
         }
         spread = Around( square ).map( v => Math.sqrt( Math.max( 0, v ) ) );
         if ( pass === 3 )
            break;
         const next = new Float64Array( n );
         for ( let q = 0; q < n; ++q )
            next[q] = smooth[q] + Math.max( -2*spread[q], Math.min( 2*spread[q], value[q] - smooth[q] ) );
         smooth = Wide( next );
      }
      let k0 = MLR_CONTRAST_K*Median( q => spread[q], Known );
      const n4 = (o.noise !== undefined && o.noise !== null && o.noise[c] > 0) ? o.noise[c] : 0;
      const g = Math.min( MLR_CONTRAST_GRAIN_MAX, radius/MLR_CONTRAST_GRAIN_RADII, (k0 > 0) ? MLR_CONTRAST_GRAIN*n4/k0 : MLR_CONTRAST_GRAIN_MAX );
      grain = Math.max( grain, g );
      k0 = Math.max( 1e-12, k0, MLR_CONTRAST_K_NOISE*n4/Math.max( 1, g ) );
      for ( let q = 0; q < n; ++q )
         level[q] += smooth[q];
      // where a star's glow is steep, a cell is too wide to follow it
      const steep = new Float64Array( n );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            const x0 = Math.max( 0, i - 1 );
            const x1 = Math.min( w - 1, i + 1 );
            const y0 = Math.max( 0, j - 1 );
            const y1 = Math.min( h - 1, j + 1 );
            steep[j*w + i] = Math.hypot( (level[j*w + x1] - level[j*w + x0])/Math.max( 1, x1 - x0 ),
                                         (level[y1*w + i] - level[y0*w + i])/Math.max( 1, y1 - y0 ) );
         }
      const slope = MLRContrastSmoother( new Float64Array( n ).fill( 1 ), w, h, 1 )( steep );
      for ( let q = 0; q < n; ++q )
         spread[q] = Math.hypot( k0, MLR_CONTRAST_K*spread[q], MLR_CONTRAST_STEEP*slope[q] );
      channels.push( { level, spread, glows } );
   }
   return { cell, w, h, grain, channels };
}

/*
 * The field read (bilinearly) at the samples of a tile: per channel { level,
 * gain (1/k) }. linked: one k for every channel, their mean.
 */
function MLRContrastLevels( field, tile, linked )
{
   const { cell, w, h } = field;
   const nc = field.channels.length;
   let shared = null;
   if ( linked === true && nc > 1 )
   {
      shared = new Float64Array( w*h );
      for ( const ch of field.channels )
         for ( let q = 0; q < shared.length; ++q )
            shared[q] += ch.spread[q]/nc;
   }
   const At = ( origin, n, cells ) =>
   {
      const at = new Int32Array( n );
      const next = new Int32Array( n );
      const part = new Float64Array( n );
      for ( let i = 0; i < n; ++i )
      {
         const u = Math.max( 0, Math.min( cells - 1, (origin + i + 0.5)*tile.scale/cell - 0.5 ) );
         at[i] = Math.floor( u );
         next[i] = Math.min( cells - 1, at[i] + 1 );
         part[i] = u - at[i];
      }
      return { at, next, part };
   };
   const X = At( tile.x0, tile.width, w );
   const Y = At( tile.y0, tile.height, h );
   const Read = ( a, inverse ) =>
   {
      const out = new Float32Array( tile.width*tile.height );
      for ( let j = 0; j < tile.height; ++j )
      {
         const r0 = Y.at[j]*w;
         const r1 = Y.next[j]*w;
         const fy = Y.part[j];
         const row = j*tile.width;
         for ( let i = 0; i < tile.width; ++i )
         {
            const p = X.at[i];
            const q = X.next[i];
            const fx = X.part[i];
            const v = (1 - fy)*((1 - fx)*a[r0 + p] + fx*a[r0 + q]) + fy*((1 - fx)*a[r1 + p] + fx*a[r1 + q]);
            out[row + i] = inverse ? 1/v : v;
         }
      }
      return out;
   };
   const bright = field.channels.map( ch =>
   {
      const a = new Float32Array( tile.width*tile.height );
      MLRContrastAddGlows( ch.glows, tile, a, 1 );
      return a;
   } );
   // D320: k grows with the glow of a star
   const Eased = ( gain, glow ) => gain.map( ( v, q ) => v/Math.sqrt( 1 + Math.pow( MLR_CONTRAST_GLOW_UNEVEN*glow( q )*v, 2 ) ) );
   const gain = (shared !== null) ? Eased( Read( shared, true ), q => bright.reduce( ( s, a ) => s + a[q], 0 )/nc ) : null;
   return field.channels.map( ( ch, c ) =>
   {
      const level = Read( ch.level, false );
      for ( let q = 0; q < level.length; ++q )
         level[q] += bright[c][q];
      return { level, gain: (gain !== null) ? gain : Eased( Read( ch.spread, true ), q => bright[c][q] ) };
   } );
}

/*
 * The radii (samples) of the three running means that together smooth a
 * tile's samples to grain image px, what the samples' own size does already
 * taken off.
 */
function MLRContrastRadii( grain, scale )
{
   const v = Math.max( 0, grain*grain - (scale*scale - 1)/12 )/(scale*scale);
   // a mean of 2 r + 1 samples has the variance r ( r + 1 )/3
   const r = Math.floor( (Math.sqrt( 1 + 4*v ) - 1)/2 );
   const wide = Math.max( 0, Math.min( 3, Math.round( (v - r*(r + 1))/(2*(r + 1)/3) ) ) );
   return [ 0, 1, 2 ].map( k => r + ((k < wide) ? 1 : 0) );
}

/*
 * How many samples past the part shown the smoothing reads: a tile with
 * this margin shows the same wherever it is cut.
 */
function MLRContrastMargin( field, scale )
{
   return MLRContrastRadii( field.grain, scale ).reduce( ( s, r ) => s + r, 0 );
}

/*
 * The running sums of whole numbers over 2 r + 1 samples, along the rows
 * and then down the columns (past the border: nothing). a is overwritten;
 * b is a second buffer.
 */
function MLRContrastSums( a, b, width, height, r )
{
   for ( let j = 0; j < height; ++j )
   {
      const row = j*width;
      let s = 0;
      for ( let i = 0; i < Math.min( r, width ); ++i )
         s += a[row + i];
      for ( let i = 0; i < width; ++i )
      {
         if ( i + r < width )
            s += a[row + i + r];
         if ( i - r - 1 >= 0 )
            s -= a[row + i - r - 1];
         b[row + i] = s;
      }
   }
   const sums = new Float64Array( width );
   for ( let j = 0; j < Math.min( r, height ); ++j )
      for ( let i = 0; i < width; ++i )
         sums[i] += b[j*width + i];
   for ( let j = 0; j < height; ++j )
   {
      const row = j*width;
      if ( j + r < height )
      {
         const at = (j + r)*width;
         for ( let i = 0; i < width; ++i )
            sums[i] += b[at + i];
      }
      if ( j - r - 1 >= 0 )
      {
         const at = (j - r - 1)*width;
         for ( let i = 0; i < width; ++i )
            sums[i] -= b[at + i];
      }
      for ( let i = 0; i < width; ++i )
         a[row + i] = sums[i];
   }
}

/*
 * How many (weighted) samples each of n places sums over after the running
 * sums of radii.
 */
function MLRContrastCounts( n, radii )
{
   let a = new Float64Array( n ).fill( 1 );
   for ( const r of radii )
   {
      const b = new Float64Array( n );
      for ( let i = 0; i < n; ++i )
         for ( let t = Math.max( 0, i - r ); t <= Math.min( n - 1, i + r ); ++t )
            b[i] += a[t];
      a = b;
   }
   return a;
}

/*
 * A channel's picture on a tile as display values 0 ... 1. levels: the
 * channel's entry of MLRContrastLevels().
 */
function MLRContrastPlane( plane, levels, field, tile, strength )
{
   const w = tile.width;
   const h = tile.height;
   const n = w*h;
   const g = MLRContrastGain( strength );
   const clip = Math.round( MLR_CONTRAST_CLIP*g*MLR_CONTRAST_UNIT );
   const { level, gain } = levels;
   const a = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      const v = Math.round( (plane[q] - level[q])*gain[q]*MLR_CONTRAST_UNIT );
      a[q] = (v < clip) ? ((v > -clip) ? v : -clip) : clip;
   }
   const radii = MLRContrastRadii( field.grain, tile.scale ).filter( r => r > 0 );
   if ( radii.length > 0 )
   {
      const b = new Float64Array( n );
      for ( const r of radii )
         MLRContrastSums( a, b, w, h, r );
   }
   const cx = MLRContrastCounts( w, radii );
   const cy = MLRContrastCounts( h, radii );
   const out = new Float32Array( n );
   for ( let j = 0; j < h; ++j )
   {
      const row = j*w;
      const s = 1/(g*MLR_CONTRAST_UNIT*cy[j]);
      for ( let i = 0; i < w; ++i )
      {
         const u = a[row + i]*s/cx[i];
         out[row + i] = 0.5 + 0.5*u/Math.sqrt( 1 + u*u );
      }
   }
   return out;
}

#endif   // __MLRContrast_js

// ----------------------------------------------------------------------------
// EOF MLRContrast.js - Released 2026-12-31
// ----------------------------------------------------------------------------
