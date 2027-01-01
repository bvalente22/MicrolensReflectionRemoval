// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRDisplay.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.42
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The arithmetic of the dialog's preview display (design section 7.19,
 * milestone M10): the display statistics, PixInsight's screen transfer
 * function, the Stretch slider's schedule through the five presets, the
 * flatten term, the zoom ladder and the view geometry. Everything here is
 * display only: nothing is read by Apply, the masks, the grid, MLRAdjust
 * or the instance parameters.
 *
 *    stats    = MLRDisplayStatistics( planes, width, height, options )
 *    setting  = MLRDisplaySetting( slider )            or { c, B, w, custom }
 *    mapping  = MLRDisplayMapping( stats, setting, linked )
 *    d        = MLRDisplayMapValue( x, s, map )        one sample, 0 ... 1
 *    MLRDisplayRenderARGB( planes, smooth, mapping, width, height, out )
 *    ladder   = MLRDisplayZoomLadder( W, H, viewW, viewH, bO )
 *    view     = MLRDisplayZoomAbout( view, W, H, viewW, viewH, px, py, scale )
 *
 * The stretch (per channel; med the median, sigma 1.4826 MAD):
 *
 *    d  = MTF( m, clamp( ( x_w - c0 )/( 1 - c0 ), 0, 1 ) )
 *    c0 = clamp( med + c sigma, 0, 1 )      m = MTF( B, med - c0 )
 *    x_w = x - w ( S - sBar )               S the smooth model (sky + halo)
 *
 * View coordinates: an image of W x H pixels spans the edge coordinates
 * 0 ... W and 0 ... H (pixel i covers i ... i + 1; its centre, the core's
 * pixel coordinate i, is at i + 0.5). A view is { scale, ox, oy }: the edge
 * coordinate (ox, oy) is at the viewport's top left corner and scale is
 * screen pixels per image pixel.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRDisplay_js
#define __MLRDisplay_js

#define MLR_DISPLAY_SIGMA_MAD       1.4826
#define MLR_DISPLAY_MAX_SAMPLES     1000000  // statistics: at most this many samples (a fixed stride)
#define MLR_DISPLAY_OVERVIEW_SIDE   2048     // bO = ceil( max( W, H )/2048 )
#define MLR_DISPLAY_MAX_ZOOM        4        // 4:1, the largest level
#define MLR_DISPLAY_REDUCTION_GAP   1.3      // a 1:n level within this factor of fit or 1:bO is left out
#define MLR_DISPLAY_MIN_STEP        0.25     // the nudge step never falls below 0.25 image px
#define MLR_DISPLAY_KEY_STEP        1        // the owner (2026-12-03): an arrow key moves 1 image px,
#define MLR_DISPLAY_KEY_SHIFT       10       // Shift 10 px,
#define MLR_DISPLAY_KEY_CTRL        0.1      // Ctrl 0.1 px (Ctrl wins over Shift), at any zoom
#define MLR_DISPLAY_FINE_C_MIN      -10
#define MLR_DISPLAY_FINE_C_MAX      -0.05

/*
 * The presets of design 7.19: their slider stop, shadows clipping c (in
 * sigma), target background B and flatten share w. Linear is the identity.
 */
var MLR_DISPLAY_PRESETS = [
   { name: "Linear",  slider: 0,   c: null,  B: null, w: 0 },
   { name: "Auto",    slider: 25,  c: -2.80, B: 0.25, w: 0 },
   { name: "Boosted", slider: 50,  c: -1.25, B: 0.75, w: 0 },
   { name: "Strong",  slider: 75,  c: -0.60, B: 0.75, w: 1 },
   { name: "Extreme", slider: 100, c: -0.30, B: 0.75, w: 1 }
];

// ----------------------------------------------------------------------------
// The transfer function
// ----------------------------------------------------------------------------

/*
 * The midtones transfer function MTF( m, x ) = ( m - 1 ) x/( ( 2m - 1 ) x - m )
 * on 0 ... 1 (PixInsight's Math.mtf()).
 */
function MLRDisplayMTF( m, x )
{
   if ( !(x > 0) )
      return 0;
   if ( x >= 1 )
      return 1;
   if ( m === 0.5 )
      return x;
   if ( !(m > 0) )
      return 1;
   if ( m >= 1 )
      return 0;
   return (m - 1)*x/((2*m - 1)*x - m);
}

// ----------------------------------------------------------------------------
// Statistics
// ----------------------------------------------------------------------------

function MLRDisplayMedianOf( values, n )
{
   if ( n <= 0 )
      return 0;
   const a = values.subarray( 0, n );
   a.sort();
   return (n & 1) ? a[(n - 1) >> 1] : 0.5*(a[n/2 - 1] + a[n/2]);
}

/*
 * The median and sigma = 1.4826 MAD of the first n values (the array is
 * reordered).
 */
function MLRDisplayMedianSigma( values, n )
{
   const med = MLRDisplayMedianOf( values, n );
   for ( let i = 0; i < n; ++i )
      values[i] = Math.abs( values[i] - med );
   const mad = MLRDisplayMedianOf( values, n );
   return { med, sigma: MLR_DISPLAY_SIGMA_MAD*mad };
}

/*
 * The display statistics of design 7.19 on a grid (the Before overview):
 * per channel med0 and sigma0 of the samples, med1 and sigma1 of the
 * flattened samples x - S + sBar, and sBar, the median of S.
 *
 * planes: one array per channel (width x height). options:
 *    smooth      per-channel arrays of the smooth model S on the same grid,
 *                or null (then med1 = med0, sigma1 = sigma0, sBar = 0)
 *    cores       [ { x, y, rCore } ] in full-resolution pixels; samples
 *                within rCore are left out
 *    scale, x0, y0   the grid: sample (i, j) is centred on the full-resolution
 *                pixel ( (x0 + i) scale + (scale - 1)/2, ... ) (default 1, 0, 0)
 *    saturation  samples at or above it are left out (default 1)
 *    maxSamples  a fixed stride keeps at most this many (MLR_DISPLAY_MAX_SAMPLES)
 * Samples equal to 0 (borders) are left out.
 * Returns { channels: [ { med0, sigma0, med1, sigma1, sBar, count } ] }.
 */
function MLRDisplayStatistics( planes, width, height, options )
{
   const o = options || {};
   const smooth = (o.smooth !== undefined) ? o.smooth : null;
   const cores = o.cores || [];
   const scale = (o.scale > 0) ? o.scale : 1;
   const x0 = o.x0 || 0;
   const y0 = o.y0 || 0;
   const saturation = (o.saturation > 0) ? o.saturation : 1;
   const maxSamples = (o.maxSamples > 0) ? o.maxSamples : MLR_DISPLAY_MAX_SAMPLES;
   const n = width*height;
   const stride = Math.max( 1, Math.ceil( n/maxSamples ) );
   const half = (scale - 1)/2;
   // the samples outside every core, at the stride
   const keep = new Uint8Array( n );
   for ( let q = 0; q < n; q += stride )
   {
      const j = Math.floor( q/width );
      const i = q - j*width;
      const x = (x0 + i)*scale + half;
      const y = (y0 + j)*scale + half;
      let inCore = false;
      for ( const k of cores )
         if ( k.rCore > 0 && (x - k.x)*(x - k.x) + (y - k.y)*(y - k.y) <= k.rCore*k.rCore )
         {
            inCore = true;
            break;
         }
      keep[q] = inCore ? 0 : 1;
   }
   const out = [];
   const buffer = new Float32Array( Math.ceil( n/stride ) + 1 );
   for ( let c = 0; c < planes.length; ++c )
   {
      const X = planes[c];
      const S = (smooth !== null && smooth[c] !== undefined && smooth[c] !== null) ? smooth[c] : null;
      // which samples count: kept, not 0, below saturation
      let count = 0;
      for ( let q = 0; q < n; q += stride )
         if ( keep[q] !== 0 )
         {
            const v = X[q];
            if ( v > 0 && v < saturation )
               buffer[count++] = v;
         }
      const a = MLRDisplayMedianSigma( buffer, count );
      let sBar = 0;
      let b = a;
      if ( S !== null && count > 0 )
      {
         let m = 0;
         for ( let q = 0; q < n; q += stride )
            if ( keep[q] !== 0 )
            {
               const v = X[q];
               if ( v > 0 && v < saturation )
                  buffer[m++] = S[q];
            }
         sBar = MLRDisplayMedianOf( buffer, m );
         m = 0;
         for ( let q = 0; q < n; q += stride )
            if ( keep[q] !== 0 )
            {
               const v = X[q];
               if ( v > 0 && v < saturation )
                  buffer[m++] = v - S[q] + sBar;
            }
         b = MLRDisplayMedianSigma( buffer, m );
      }
      out.push( { med0: a.med, sigma0: a.sigma, med1: b.med, sigma1: b.sigma, sBar, count } );
   }
   return { channels: out };
}

// ----------------------------------------------------------------------------
// Slider schedule and mapping
// ----------------------------------------------------------------------------

/*
 * The setting of a Stretch slider position (whole numbers 0 ... 100):
 * { slider, low (0 ... 1 between Linear and Auto, else -1), c, B, w, preset
 * (the name at a stop, else "") }. Between Linear and Auto (design 7.19)
 * c0 = low c0(Auto) and B = med^( 1 - low ) 0.25^low; above Auto |c| is
 * interpolated geometrically and B linearly between the neighbouring
 * presets, and w rises linearly from 0 at Boosted to 1 at Strong.
 */
function MLRDisplaySetting( slider )
{
   const v = Math.max( 0, Math.min( 100, Number( slider ) ) );
   const P = MLR_DISPLAY_PRESETS;
   let preset = "";
   for ( const p of P )
      if ( p.slider === v )
         preset = p.name;
   const w = Math.max( 0, Math.min( 1, (v - P[2].slider)/(P[3].slider - P[2].slider) ) );
   if ( v <= P[1].slider )
      return { slider: v, low: v/P[1].slider, c: P[1].c, B: P[1].B, w: 0, preset, custom: false };
   let k = 1;
   while ( k + 1 < P.length - 1 && v > P[k + 1].slider )
      ++k;
   const a = P[k];
   const b = P[k + 1];
   const s = (v - a.slider)/(b.slider - a.slider);
   const c = -Math.exp( (1 - s)*Math.log( -a.c ) + s*Math.log( -b.c ) );
   const B = (1 - s)*a.B + s*b.B;
   return { slider: v, low: -1, c, B, w, preset, custom: false };
}

/*
 * A custom setting from the Fine controls: c (-10 ... -0.05), B (0.05 ...
 * 0.95), w (0 ... 1).
 */
function MLRDisplayCustomSetting( c, B, w )
{
   return { slider: -1, low: -1, c: Math.max( MLR_DISPLAY_FINE_C_MIN, Math.min( MLR_DISPLAY_FINE_C_MAX, c ) ),
            B: Math.max( 0.05, Math.min( 0.95, B ) ), w: Math.max( 0, Math.min( 1, w ) ), preset: "", custom: true };
}

/*
 * The location and scale of a channel at flatten share w: med = ( 1 - w )
 * med0 + w med1, sigma = sigma0^( 1 - w ) sigma1^w.
 */
function MLRDisplayLocation( st, w )
{
   if ( w <= 0 )
      return { med: st.med0, sigma: st.sigma0 };
   if ( w >= 1 )
      return { med: st.med1, sigma: st.sigma1 };
   const s0 = Math.max( st.sigma0, 1e-30 );
   const s1 = Math.max( st.sigma1, 1e-30 );
   return { med: (1 - w)*st.med0 + w*st.med1, sigma: Math.exp( (1 - w)*Math.log( s0 ) + w*Math.log( s1 ) ) };
}

/*
 * The STF of one location: { c0, m } for shadows clipping c and target
 * background B (PixInsight's computeAutoStretch() for one channel).
 */
function MLRDisplaySTF( med, sigma, c, B )
{
   const c0 = Math.max( 0, Math.min( 1, med + c*sigma ) );
   return { c0, m: MLRDisplayMTF( B, med - c0 ) };
}

/*
 * The mapping of every channel: [ { c0, m, w, sBar } ]. linked: one c0
 * and m for all channels, from the channel means of med and sigma (the
 * smooth model is still subtracted per channel).
 */
function MLRDisplayMapping( stats, setting, linked )
{
   const chs = stats.channels;
   const nc = chs.length;
   const w = setting.w;
   const loc = chs.map( st => MLRDisplayLocation( st, w ) );
   let use = loc;
   if ( linked && nc > 1 )
   {
      let med = 0;
      let sigma = 0;
      for ( const l of loc )
      {
         med += l.med;
         sigma += l.sigma;
      }
      const one = { med: med/nc, sigma: sigma/nc };
      use = loc.map( () => one );
   }
   const out = [];
   for ( let c = 0; c < nc; ++c )
   {
      const l = use[c];
      let map;
      if ( setting.low >= 0 )
      {
         // Linear ... Auto: c0 = low c0(Auto), B = med^( 1 - low ) 0.25^low
         const s = setting.low;
         const auto = MLRDisplaySTF( l.med, l.sigma, setting.c, setting.B );
         const c0 = s*auto.c0;
         const med = Math.max( l.med, 1e-12 );
         const B = (s >= 1) ? setting.B : Math.exp( (1 - s)*Math.log( med ) + s*Math.log( setting.B ) );
         map = (s <= 0) ? { c0: 0, m: 0.5 } : { c0, m: MLRDisplayMTF( B, l.med - c0 ) };
         if ( s >= 1 )
            map = auto;
      }
      else
         map = MLRDisplaySTF( l.med, l.sigma, setting.c, setting.B );
      out.push( { c0: map.c0, m: map.m, w, sBar: chs[c].sBar } );
   }
   return out;
}

/*
 * One displayed value: x the sample, s the smooth model there (ignored at
 * w = 0), map one entry of MLRDisplayMapping().
 */
function MLRDisplayMapValue( x, s, map )
{
   const xw = (map.w > 0) ? x - map.w*(s - map.sBar) : x;
   const t = (map.c0 < 1) ? (xw - map.c0)/(1 - map.c0) : 0;
   return MLRDisplayMTF( map.m, t );
}

/*
 * Renders display values into 32-bit AARRGGBB pixels (a Bitmap's pixel
 * buffer as a Uint32Array): planes are one (grey) or three (RGB) arrays of
 * width x height; smooth the matching arrays of S, or null; mapping one
 * entry per plane. options.linearRange: [ lo, hi ] shows the planes
 * linearly (the Removed view; mapping is then ignored).
 */
function MLRDisplayRenderARGB( planes, smooth, mapping, width, height, out, options )
{
   const n = width*height;
   const linear = (options !== undefined && options !== null && options.linearRange !== undefined) ? options.linearRange : null;
   const nc = planes.length;
   const levels = [];
   for ( let c = 0; c < nc; ++c )
   {
      const X = planes[c];
      const S = (smooth !== null && smooth !== undefined && smooth[c] !== undefined) ? smooth[c] : null;
      const L = new Uint8Array( n );
      if ( linear !== null )
      {
         const lo = linear[0];
         const k = 1/Math.max( 1e-30, linear[1] - linear[0] );
         for ( let q = 0; q < n; ++q )
         {
            const t = (X[q] - lo)*k;
            L[q] = (t > 0) ? ((t < 1) ? Math.round( 255*t ) : 255) : 0;
         }
      }
      else
      {
         const map = mapping[c];
         const c0 = map.c0;
         const k = (c0 < 1) ? 1/(1 - c0) : 0;
         const m = map.m;
         const w = (S !== null) ? map.w : 0;
         const sBar = map.sBar;
         // MTF( m, t ) = ( m - 1 ) t/( ( 2m - 1 ) t - m )
         const a = m - 1;
         const b = 2*m - 1;
         for ( let q = 0; q < n; ++q )
         {
            const xw = (w > 0) ? X[q] - w*(S[q] - sBar) : X[q];
            const t = (xw - c0)*k;
            let d;
            if ( !(t > 0) )
               d = 0;
            else if ( t >= 1 )
               d = 1;
            else if ( m === 0.5 )
               d = t;
            else
               d = a*t/(b*t - m);
            L[q] = Math.round( 255*d );
         }
      }
      levels.push( L );
   }
   if ( nc >= 3 )
   {
      const R = levels[0];
      const G = levels[1];
      const B = levels[2];
      for ( let q = 0; q < n; ++q )
         out[q] = (0xff000000 | (R[q] << 16) | (G[q] << 8) | B[q]) >>> 0;
   }
   else
   {
      const K = levels[0];
      for ( let q = 0; q < n; ++q )
      {
         const v = K[q];
         out[q] = (0xff000000 | (v << 16) | (v << 8) | v) >>> 0;
      }
   }
   return out;
}

/*
 * The p-th quantile (0 ... 1) of the positive values of an array (at most
 * maxSamples by a fixed stride), or 0 when none is positive. The Removed
 * view scales each layer by its 99.9th percentile at amount 1.
 */
function MLRDisplayPositiveQuantile( values, p, maxSamples )
{
   const n = values.length;
   const stride = Math.max( 1, Math.ceil( n/((maxSamples > 0) ? maxSamples : MLR_DISPLAY_MAX_SAMPLES) ) );
   const buffer = new Float32Array( Math.ceil( n/stride ) + 1 );
   let m = 0;
   for ( let q = 0; q < n; q += stride )
      if ( values[q] > 0 )
         buffer[m++] = values[q];
   if ( m === 0 )
      return 0;
   const a = buffer.subarray( 0, m );
   a.sort();
   return a[Math.min( m - 1, Math.max( 0, Math.round( p*(m - 1) ) ) )];
}

// ----------------------------------------------------------------------------
// Navigation
// ----------------------------------------------------------------------------

/*
 * The overview factor bO = ceil( max( W, H )/2048 ) (design 7.15).
 */
function MLRDisplayOverviewFactor( width, height )
{
   return Math.max( 1, Math.ceil( Math.max( width, height )/MLR_DISPLAY_OVERVIEW_SIDE ) );
}

/*
 * The zoom ladder of design 7.19 for a W x H image in a viewW x viewH
 * viewport with overview factor bO: the scales (screen px per image px) in
 * increasing order, the first being fit (the whole image, fitted exactly),
 * the last 4:1.
 */
function MLRDisplayZoomLadder( width, height, viewW, viewH, bO )
{
   const fit = Math.min( viewW/width, viewH/height );
   const b = Math.max( 1, bO || 1 );
   const candidates = [];
   const ov = 1/b;
   for ( let n = 64; n >= 2; n /= 2 )
   {
      const s = 1/n;
      if ( s > fit*MLR_DISPLAY_REDUCTION_GAP && s*MLR_DISPLAY_REDUCTION_GAP < ov )
         candidates.push( s );
   }
   candidates.push( ov );
   for ( let j = 1; ; ++j )
   {
      const k = Math.round( b/Math.pow( 2, j ) );
      if ( k <= 1 )
         break;
      if ( k < b )
         candidates.push( k/b );
   }
   candidates.push( 1, 2, MLR_DISPLAY_MAX_ZOOM );
   const ladder = [ fit ];
   candidates.sort( ( p, q ) => p - q );
   for ( const s of candidates )
      if ( s > fit*1.02 && s > ladder[ladder.length - 1]*1.0001 && s <= MLR_DISPLAY_MAX_ZOOM )
         ladder.push( s );
   return ladder;
}

/*
 * The index of the ladder level nearest (in ratio) to scale.
 */
function MLRDisplayLadderIndex( ladder, scale )
{
   let best = 0;
   let bestD = Infinity;
   for ( let i = 0; i < ladder.length; ++i )
   {
      const d = Math.abs( Math.log( ladder[i]/scale ) );
      if ( d < bestD )
      {
         bestD = d;
         best = i;
      }
   }
   return best;
}

/*
 * The scale steps levels up (positive) or down from scale, stopping at fit
 * and at 4:1.
 */
function MLRDisplayZoomStep( ladder, scale, steps )
{
   const i = MLRDisplayLadderIndex( ladder, scale );
   return ladder[Math.max( 0, Math.min( ladder.length - 1, i + steps ) )];
}

/*
 * A view clamped to the image: on an axis where the image is narrower than
 * the viewport it is centred, else the viewport stays inside the image.
 */
function MLRDisplayClampView( view, width, height, viewW, viewH )
{
   function Axis( o, size, span )
   {
      if ( size <= span )
         return (size - span)/2;
      return Math.max( 0, Math.min( size - span, o ) );
   }
   return { scale: view.scale, ox: Axis( view.ox, width, viewW/view.scale ), oy: Axis( view.oy, height, viewH/view.scale ) };
}

/*
 * The opening (fit) view: the whole image, centred.
 */
function MLRDisplayFitView( width, height, viewW, viewH, ladder )
{
   return MLRDisplayClampView( { scale: ladder[0], ox: 0, oy: 0 }, width, height, viewW, viewH );
}

/*
 * The view at a new scale that keeps the image point under the viewport
 * point (px, py) where it is (as far as the clamp allows).
 */
function MLRDisplayZoomAbout( view, width, height, viewW, viewH, px, py, scale )
{
   const u = view.ox + px/view.scale;
   const v = view.oy + py/view.scale;
   return MLRDisplayClampView( { scale, ox: u - px/scale, oy: v - py/scale }, width, height, viewW, viewH );
}

/*
 * Viewport point of a core image coordinate (pixel centres at integers),
 * and back.
 */
function MLRDisplayImageToViewport( view, x, y )
{
   return { x: (x + 0.5 - view.ox)*view.scale, y: (y + 0.5 - view.oy)*view.scale };
}

function MLRDisplayViewportToImage( view, px, py )
{
   return { x: view.ox + px/view.scale - 0.5, y: view.oy + py/view.scale - 0.5 };
}

/*
 * One screen pixel at a scale in image pixels, never less than 0.25: design
 * 7.14's nudge step until the owner's fixed steps (2026-12-03,
 * MLRDisplayKeyStep()); still the tolerance of a drag.
 */
function MLRDisplayNudgeStep( scale )
{
   return Math.max( MLR_DISPLAY_MIN_STEP, 1/scale );
}

/*
 * The owner (2026-12-03): an arrow key's step in image pixels, whatever the
 * zoom: 1, 10 with Shift, 0.1 with Ctrl (Ctrl wins when both are held).
 */
function MLRDisplayKeyStep( shift, ctrl )
{
   return (ctrl === true) ? MLR_DISPLAY_KEY_CTRL : ((shift === true) ? MLR_DISPLAY_KEY_SHIFT : MLR_DISPLAY_KEY_STEP);
}

/*
 * A value moved by the arrow keys, kept on the 0.1 px grid (MLR_DISPLAY_KEY_CTRL)
 * so that tenth steps never build up rounding noise (never -0).
 */
function MLRDisplayKeyGrid( v )
{
   // k/10, the double nearest to it (k*0.1 is not: 3*0.1 = 0.30000000000000004)
   return Math.round( 10*v )/10 + 0;
}

/*
 * The detail-tile scale at a view scale: ceil( image px per screen px ), so
 * the tile never has more samples than the viewport has pixels.
 */
function MLRDisplayTileScale( scale )
{
   return Math.max( 1, Math.ceil( 1/scale - 1e-9 ) );
}

/*
 * The block means of a channel on a reduced grid of factor f: an array of
 * ceil( W/f ) x ceil( H/f ) (partial blocks at the right and bottom edges
 * average the pixels they hold). rect (optional) { x0, y0, width, height }
 * in reduced units restricts it to a tile.
 */
function MLRDisplayBlockMeans( channel, width, height, f, rect )
{
   const RW = Math.ceil( width/f );
   const RH = Math.ceil( height/f );
   const r = rect || { x0: 0, y0: 0, width: RW, height: RH };
   const out = new Float32Array( r.width*r.height );
   const sums = new Float64Array( r.width );
   const counts = new Float64Array( r.width );
   for ( let j = 0; j < r.height; ++j )
   {
      sums.fill( 0 );
      counts.fill( 0 );
      const ya = (r.y0 + j)*f;
      const yb = Math.min( height, ya + f );
      for ( let y = ya; y < yb; ++y )
      {
         const row = y*width;
         for ( let i = 0; i < r.width; ++i )
         {
            const xa = (r.x0 + i)*f;
            const xb = Math.min( width, xa + f );
            let s = 0;
            for ( let x = xa; x < xb; ++x )
               s += channel[row + x];
            sums[i] += s;
            counts[i] += Math.max( 0, xb - xa );
         }
      }
      for ( let i = 0; i < r.width; ++i )
         out[j*r.width + i] = (counts[i] > 0) ? sums[i]/counts[i] : 0;
   }
   return out;
}

#endif   // __MLRDisplay_js

// ----------------------------------------------------------------------------
// EOF MLRDisplay.js - Released 2026-12-31
