// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRStarGhosts.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.32
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The reflections around a bright star itself (design section 7.50, D319):
 * one donut for every pair of surfaces the light went back and forth
 * between, so often more than one about the same star, of different sizes.
 *
 *    r = MLRFindStarGhosts( { data, width, height }, options )
 *
 * They are measured on the image with its stars, at full resolution, by one
 * thing alone: the step in the light across a circle, arc by arc. Medians of
 * small bins along the circle leave the stars out; the star's spikes are left
 * out by their angles. The star's own glow has no edge, so it is not taken
 * for a reflection: it is set aside as a smooth function of the distance and
 * the direction while the steps are measured, and never enters what is
 * returned.
 *
 *    1. every size is tried about the place where a reflection of that size
 *       lies: the beam comes from one side, so its middle is off the star in
 *       proportion to its size. The same sizes about the place on the other
 *       side of the star, where there is none, say how large a step chance
 *       makes.
 *    2. the best size is fitted (place, size, the width of the edge's
 *       diffraction fringes, how bright it is around the edge, the hole's
 *       edge), taken off, and the sizes are tried again, until none is left
 *       that stands out.
 *    3. each donut is measured again on the image less the others, a few
 *       times over; and at last where there is none, at the places turned a
 *       quarter, a half and three quarters round the star: how far off its
 *       brightness may be.
 *
 * Lengths are px of the image; the numbers of MLR_GHOSTS below are for a
 * pattern whose reflections have a radius of 580 px (unit) and are scaled
 * with it.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRStarGhosts_js
#define __MLRStarGhosts_js

#include "MLRAdjust.js"
#include "MLRMaps.js"
#include "MLRNumerics.js"
#include "MLRRenderer.js"

#define MLR_GHOSTS_BLUR  1.559   // the width of an edge's box, in units of its fringes' scale

/*
 * The numbers of the measurement (design 7.50 says where each is from).
 */
var MLR_GHOSTS = {
   unit: 580,                    // the radius (px) the lengths below are for
   arcs: 24,                     // arcs round a circle
   bin: 2,                       // px of radius in a bin
   least: 12,                    // samples a bin needs
   spike: [ 10, 0.02 ],          // the half width of the star's spikes left out: px, and share of the distance
   band: [ 36, 0.10, 3.5 ],      // the band on each side of an edge: at least px, share of R, of the fringes' scale
   holeBand: [ 30, 0.2 ],        // and of a hole's: px, share of the hole's radius
   wide: 1.6,                    // times that where the brightness is measured
   sides: 0.6,                   // the share of an arc's bins needed on each side of the edge
   // the star's glow
   glowCell: 4,                  // px of a cell
   glowFrom: 60,                 // px from the star
   glowTo: 1300,
   glowKnots: 1.3,               // the ratio of one knot's distance to the next
   glowTurn: 8,                  // knots round the star
   glowSpike: [ 14, 0.03 ],
   glowStars: 4,                 // a cell this many sigma above its neighbours is a star
   glowRounds: 3,
   // the sizes tried (in radii of the pattern's reflections, the last a ratio)
   sizes: [ 0.45, 1.30, 1.015 ],
   most: 4,                      // donuts about a star
   take: [ 8, 3, 1.5, 0.75 ],    // z, times the scatter where none is, times the largest there, arcs that agree
   takeNear: [ 5, 2, 0, 0.70 ],  // for a size that is expected (the pattern's own; another filter's)
   near: 0.04,                   // as near as this to an expected size
   moved: 0.015,                 // the most the fit of all edges at once changes a size: one it changes more stays as it was
   channel: [ 0.08, 0.005, 25 ], // (D322) another colour's own size: looked for this far from the first one's, in steps, taken when z squared is so much higher
   apart: 0.06,                  // a size that was refused bars those as near as this
   off: 0.05,                    // the farthest a donut may lie from its expected place, radii
   uneven: 0.6,                  // the most the light may change round the edge, of its mean
   unevenRefused: 1.0,           // one that seems to change more is not a reflection
   keep: [ 5, 0.65 ],            // z and arcs that agree, once fitted
   strong: 10,                   // from this z on the fringes' scale is fitted
   weak: 15,                     // under this one is said to be weak
   beside: 0.05,                 // one fainter than this share of the brightest is what its fit left
   elsewhere: 0.2,               // the least offset (radii) of a place that is to have none
   turns: 12,                    // from this z on the first donut says where the others lie
   around: [ 0.05, 8, 0.08 ],    // (D355) nothing on the expected place: the pattern's own size (within the last, as a ratio) this far around it, in so many directions
   takeAround: [ 20, 1.5, 0.80 ], // z once fitted, times the best one so fitted where there is none, arcs that agree
   scale: 0.85,                  // the fringes' scale where it is not fitted, of the pattern's
   scales: [ 0.6, 1.3, 1.06 ],   // the scales tried
   scaleHeld: 0.05,              // how strongly a scale is held near the expected one
   placeHeld: 0.02,              // a donut's middle is held near its expected place, by this many radii (sigma)
   holeHeld: [ 0.015, 0.015, 0.03 ], // a hole's middle; its ratio near the one known, near the telescope's
   reach: 14,                    // px an edge is looked for on each side of where it was found
   // the hole
   holes: [ 0.06, 0.01 ],        // the ratios tried: this far from the expected one, in steps
   hole: [ 6, 0.06, 0.04, 0.06 ], // z; the farthest its middle is from the donut's; from the ratio known; from the expected one
   holeLight: [ 0.75, 0.5, 1.5 ], // arcs that count; its light against the outer edge's, at least and at most
   rounds: 4,
   together: 2                   // rounds of all edges at once
};

// ----------------------------------------------------------------------------
// The image about the star, and the star's glow
// ----------------------------------------------------------------------------

/*
 * The part of an image about a star within reach px, less layer( tile ) (what
 * is known to lie there, or null), as { a, w, h, x0, y0, f, cell }: means of
 * f x f px (f 1 up to a unit of twice MLR_GHOSTS.unit), a whole number of cells of
 * cell samples (the glow's) a side.
 */
function MLRGhostCrop( image, star, reach, f, cell, layer )
{
   const { data, width, height } = image;
   // from an even sample on: the sizes are tried on pairs
   const x0 = 2*Math.max( 0, Math.floor( (star.x - reach)/(2*f) ) );
   const y0 = 2*Math.max( 0, Math.floor( (star.y - reach)/(2*f) ) );
   const x1 = Math.min( Math.floor( width/f ), Math.ceil( (star.x + reach)/f ) + 1 );
   const y1 = Math.min( Math.floor( height/f ), Math.ceil( (star.y + reach)/f ) + 1 );
   const w = Math.floor( (x1 - x0)/cell )*cell;
   const h = Math.floor( (y1 - y0)/cell )*cell;
   if ( !(w > 8 && h > 8) )
      return null;
   const a = new Float32Array( w*h );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         let s = 0;
         let black = false;
         for ( let y = (y0 + j)*f; y < (y0 + j + 1)*f; ++y )
            for ( let x = (x0 + i)*f; x < (x0 + i + 1)*f; ++x )
            {
               const v = data[y*width + x];
               if ( v === 0 )
                  black = true;
               s += v;
            }
         a[j*w + i] = black ? NaN : s/(f*f);
      }
   if ( layer !== null && layer !== undefined )
   {
      const l = layer( MLRNewTile( x0, y0, w, h, f ) );
      for ( let q = 0; q < a.length; ++q )
         a[q] -= l[q];
   }
   return { a, w, h, x0, y0, f, cell };
}

/*
 * The place (px of the image) of a crop's column or row.
 */
function MLRGhostAt( first, i, f )
{
   return (first + i)*f + (f - 1)/2;
}

/*
 * The values and first knots of the cubic B-splines at t (unit knots).
 */
function MLRGhostSpline( t, out )
{
   const i = Math.floor( t );
   const u = t - i;
   const v = 1 - u;
   out[0] = v*v*v/6;
   out[1] = (3*u*u*u - 6*u*u + 4)/6;
   out[2] = (3*v*v*v - 6*v*v + 4)/6;
   out[3] = u*u*u/6;
   return i;
}

/*
 * The cells the glow is fitted on: medians of blocks of the crop, and which
 * of them count (off the spikes, not a star): { v, use, w, h, n (samples a
 * side), x, y: their places }. The stars are found once, on the image as it is.
 */
function MLRGhostGlowCells( crop, star, spikes, unit )
{
   const G = MLR_GHOSTS;
   const n = crop.cell;
   const w = crop.w/n;
   const h = crop.h/n;
   const x = new Float64Array( w );
   const y = new Float64Array( h );
   for ( let i = 0; i < w; ++i )
      x[i] = MLRGhostAt( crop.x0, i*n + (n - 1)/2, crop.f );
   for ( let j = 0; j < h; ++j )
      y[j] = MLRGhostAt( crop.y0, j*n + (n - 1)/2, crop.f );
   const cells = { v: null, use: new Uint8Array( w*h ), w, h, n, x, y };
   cells.v = MLRGhostCellValues( crop.a, crop, cells );
   const { v, use } = cells;
   // the grain, from neighbours
   const d = new Float64Array( w*h );
   let k = 0;
   for ( let j = 0; j < h; ++j )
      for ( let i = 1; i < w; ++i )
      {
         const e = v[j*w + i] - v[j*w + i - 1];
         if ( e === e )
            d[k++] = e;
      }
   if ( k < 100 )
      return null;
   const some = d.subarray( 0, k );
   const middle = MLRSelectInPlace( some, k >> 1 );
   for ( let i = 0; i < k; ++i )
      some[i] = Math.abs( some[i] - middle );
   const sigma = 1.4826*MLRSelectInPlace( some, k >> 1 )/Math.SQRT2;
   const from = G.glowFrom*unit;
   const to = G.glowTo*unit;
   const starry = new Uint8Array( w*h );
   const near = new Float64Array( 81 );
   for ( let j = 0; j < h; ++j )
   {
      if ( (j & 31) === 0 )
         MLRHeartbeat( "ghosts" );
      for ( let i = 0; i < w; ++i )
      {
         const q = j*w + i;
         const dx = x[i] - star.x;
         const dy = y[j] - star.y;
         const r = Math.hypot( dx, dy );
         if ( !(v[q] === v[q]) || r <= from || r >= to )
            continue;
         let on = true;
         for ( const t of spikes )
            if ( Math.abs( -dx*t[1] + dy*t[0] ) <= G.glowSpike[0]*unit + G.glowSpike[1]*r )
               on = false;
         if ( !on )
            continue;
         use[q] = 1;
         let m = 0;
         for ( let b = Math.max( 0, j - 4 ); b <= Math.min( h - 1, j + 4 ); ++b )
            for ( let a = Math.max( 0, i - 4 ); a <= Math.min( w - 1, i + 4 ); ++a )
            {
               const e = v[b*w + a];
               if ( e === e )
                  near[m++] = e;
            }
         if ( v[q] - MLRSelectInPlace( near.subarray( 0, m ), m >> 1 ) > G.glowStars*sigma )
            starry[q] = 1;
      }
   }
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
         if ( starry[j*w + i] === 1 )
            for ( let b = -2; b <= 2; ++b )
               for ( let a = -2; a <= 2; ++a )
                  if ( Math.abs( a ) + Math.abs( b ) <= 2 && i + a >= 0 && i + a < w && j + b >= 0 && j + b < h )
                     use[(j + b)*w + i + a] = 0;
   return cells;
}

/*
 * The medians of a (of the crop's size) in the blocks of cells.
 */
function MLRGhostCellValues( a, crop, cells )
{
   const { w, h, n } = cells;
   const v = new Float32Array( w*h );
   const buffer = new Float32Array( n*n );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         let m = 0;
         for ( let y = j*n; y < (j + 1)*n; ++y )
            for ( let x = i*n; x < (i + 1)*n; ++x )
            {
               const e = a[y*crop.w + x];
               if ( e === e )
                  buffer[m++] = e;
            }
         if ( 2*m < n*n )
            v[j*w + i] = NaN;
         else
         {
            const s = buffer.subarray( 0, m );
            const top = MLRSelectInPlace( s, m >> 1 );
            if ( m % 2 === 1 )
               v[j*w + i] = top;
            else
            {
               let low = -Infinity;
               for ( let k = 0; k < (m >> 1); ++k )
                  if ( s[k] > low )
                     low = s[k];
               v[j*w + i] = 0.5*(top + low);
            }
         }
      }
   return v;
}

/*
 * The star's glow fitted to a (the crop less the donuts so far): a smooth
 * function of the logarithm of the distance and of the direction, cells far
 * off it given up. Returned on the crop, 0 where it is not known.
 */
function MLRGhostGlow( a, crop, cells, star, unit )
{
   const G = MLR_GHOSTS;
   const v = MLRGhostCellValues( a, crop, cells );
   const from = G.glowFrom*unit;
   const to = G.glowTo*unit;
   const step = Math.log( G.glowKnots );
   const rings = Math.ceil( Math.log( G.glowTo/G.glowFrom )/step ) + 3;
   const nt = G.glowTurn;
   const m = rings*nt;
   const { w, h } = cells;
   // each cell's 16 functions
   const list = [];
   for ( let q = 0; q < w*h; ++q )
      if ( cells.use[q] === 1 && v[q] === v[q] )
         list.push( q );
   if ( list.length < 10*m )
      return null;
   const index = new Int32Array( 16*list.length );
   const value = new Float64Array( 16*list.length );
   const br = new Float64Array( 4 );
   const bt = new Float64Array( 4 );
   const Fill = ( x, y, k ) =>
   {
      const dx = x - star.x;
      const dy = y - star.y;
      const r = Math.hypot( dx, dy );
      const i = MLRGhostSpline( Math.log( r/from )/step, br );
      let t = Math.atan2( dy, dx )/(2*Math.PI);
      if ( t < 0 )
         t += 1;
      const j = MLRGhostSpline( t*nt, bt );
      for ( let p = 0; p < 4; ++p )
      {
         const row = Math.min( rings - 1, i + p )*nt;
         for ( let s = 0; s < 4; ++s, ++k )
         {
            index[k] = row + ((j + s) % nt);
            value[k] = br[p]*bt[s];
         }
      }
   };
   for ( let k = 0; k < list.length; ++k )
      Fill( cells.x[list[k] % w], cells.y[Math.floor( list[k]/w )], 16*k );
   const weight = new Float64Array( list.length ).fill( 1 );
   const off = new Float64Array( list.length );
   let c = null;
   for ( let round = 0; round < G.glowRounds; ++round )
   {
      MLRHeartbeat( "ghosts" );
      const N = new Float64Array( m*m );
      const b = new Float64Array( m );
      for ( let k = 0; k < list.length; ++k )
      {
         const g = weight[k];
         const y = g*v[list[k]];
         const at = 16*k;
         for ( let p = 0; p < 16; ++p )
         {
            const i = index[at + p];
            const vp = value[at + p];
            const gp = g*vp;
            b[i] += y*vp;
            const row = i*m;
            for ( let s = 0; s < 16; ++s )
               N[row + index[at + s]] += gp*value[at + s];
         }
      }
      let trace = 0;
      for ( let i = 0; i < m; ++i )
         trace += N[i*m + i];
      for ( let i = 0; i < m; ++i )
         N[i*m + i] += 1e-9*trace/m;
      const L = MLRCholesky( N, m );
      if ( L === null )
         return null;
      c = MLRCholeskySolve( L, m, b );
      for ( let k = 0; k < list.length; ++k )
      {
         let s = 0;
         for ( let p = 16*k; p < 16*k + 16; ++p )
            s += c[index[p]]*value[p];
         off[k] = v[list[k]] - s;
      }
      const size = 1.4826*MLRMedian( off.map( Math.abs ) );
      if ( !(size > 0) )
         break;
      for ( let k = 0; k < list.length; ++k )
      {
         const u = off[k]/(3*size);
         weight[k] = 1/(1 + u*u*u*u);
      }
   }
   // at the cells' middles, and between them on the crop
   const g = new Float32Array( w*h );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const r = Math.hypot( cells.x[i] - star.x, cells.y[j] - star.y );
         if ( r <= from || r >= to )
            continue;
         Fill( cells.x[i], cells.y[j], 0 );
         let s = 0;
         for ( let p = 0; p < 16; ++p )
            s += c[index[p]]*value[p];
         g[j*w + i] = s;
      }
   const out = new Float32Array( crop.a.length );
   MLRUpsampleBilinear( g, w, h, cells.n, crop.w, crop.h, { x0: 0, y0: 0, width: crop.w, height: crop.h }, out );
   return out;
}

// ----------------------------------------------------------------------------
// The step across a circle
// ----------------------------------------------------------------------------

/*
 * The band within b px of the circle ( cx, cy, R ) (px of the image) in bins:
 * the median of each arc's samples at each distance: { P (arcs x count, NaN:
 * too few), arcs, count, rho (the bins' distances), R }.
 */
function MLRGhostRing( view, cx, cy, R, b )
{
   const { crop, a, star, spikes, unit } = view;
   const G = MLR_GHOSTS;
   const f = crop.f;
   const dr = Math.max( G.bin*unit, f );
   const count = Math.max( 4, Math.round( 2*b/dr ) );
   const arcs = G.arcs;
   const r0 = R - b;
   const reach = R + b + 2*f;
   const i0 = Math.max( 0, Math.floor( (cx - reach)/f ) - crop.x0 );
   const i1 = Math.min( crop.w - 1, Math.ceil( (cx + reach)/f ) - crop.x0 );
   const j0 = Math.max( 0, Math.floor( (cy - reach)/f ) - crop.y0 );
   const j1 = Math.min( crop.h - 1, Math.ceil( (cy + reach)/f ) - crop.y0 );
   const lo2 = Math.max( 0, r0 )*Math.max( 0, r0 );
   const hi2 = (R + b)*(R + b);
   const turn = arcs/(2*Math.PI);
   const s0 = G.spike[0]*unit;
   const s1 = G.spike[1];
   if ( view.keys === undefined || view.keys.length < crop.a.length )
   {
      view.keys = new Int32Array( crop.a.length );
      view.values = new Float32Array( crop.a.length );
      view.sorted = new Float32Array( crop.a.length );
   }
   const { keys, values, sorted } = view;
   const starts = new Int32Array( arcs*count + 1 );
   let n = 0;
   for ( let j = j0; j <= j1; ++j )
   {
      const y = MLRGhostAt( crop.y0, j, f );
      const dy = y - cy;
      const sy = y - star.y;
      const row = j*crop.w;
      if ( dy*dy >= hi2 )
         continue;
      // the columns inside the ring's hole are passed over
      const inner = (dy*dy < lo2) ? Math.sqrt( lo2 - dy*dy ) : 0;
      const skipFrom = (inner > 0) ? Math.ceil( (cx - inner)/f ) - crop.x0 + 1 : i1 + 1;
      const skipTo = (inner > 0) ? Math.floor( (cx + inner)/f ) - crop.x0 - 1 : -1;
      for ( let i = i0; i <= i1; ++i )
      {
         if ( i === skipFrom && skipTo > i )
            i = skipTo;
         const x = MLRGhostAt( crop.x0, i, f );
         const dx = x - cx;
         const r2 = dx*dx + dy*dy;
         if ( r2 < lo2 || r2 >= hi2 )
            continue;
         const v = a[row + i];
         if ( !(v === v) )
            continue;
         const sx = x - star.x;
         const away = s0 + s1*Math.sqrt( sx*sx + sy*sy );
         let on = true;
         for ( let k = 0; k < spikes.length; ++k )
         {
            const d = -sx*spikes[k][1] + sy*spikes[k][0];
            if ( d <= away && d >= -away )
            {
               on = false;
               break;
            }
         }
         if ( !on )
            continue;
         let t = Math.atan2( dy, dx );
         if ( t < 0 )
            t += 2*Math.PI;
         const key = Math.min( arcs - 1, Math.floor( t*turn ) )*count + Math.min( count - 1, Math.floor( (Math.sqrt( r2 ) - r0)/dr ) );
         keys[n] = key;
         values[n++] = v;
         ++starts[key + 1];
      }
   }
   for ( let k = 0; k < arcs*count; ++k )
      starts[k + 1] += starts[k];
   const next = Int32Array.from( starts );
   for ( let k = 0; k < n; ++k )
      sorted[next[keys[k]]++] = values[k];
   const P = new Float64Array( arcs*count );
   const least = Math.max( 5, G.least*unit*unit/(f*f)*Math.min( 1, dr/(G.bin*unit) ) );
   for ( let k = 0; k < arcs*count; ++k )
   {
      const m = starts[k + 1] - starts[k];
      P[k] = (m >= least) ? MLRMedianInPlace( sorted.subarray( starts[k], starts[k + 1] ) ) : NaN;
   }
   const rho = new Float64Array( count );
   for ( let k = 0; k < count; ++k )
      rho[k] = r0 + dr*(k + 0.5);
   ++view.rings;
   return { P, arcs, count, rho, R };
}

/*
 * The share of the light at d px on the lit side of an edge whose fringes
 * have the scale w: as MLRRenderDiscInto() draws it. wide: the edge's own
 * softness (px; default MLR_GHOSTS_BLUR scales).
 */
function MLRGhostEdge( d, w, wide )
{
   const b = (wide > 0) ? wide : MLR_GHOSTS_BLUR*w;
   return (d < -8*w - b/2) ? 0 : MLRFringeEdge( d, b, w );
}

/*
 * The step of each arc of a ring at the circle whose radius there is
 * at( arc ), its fringes' scale w, lit inside it (side -1: a donut's edge) or
 * outside (+1: a hole's): least squares of a parabola and the edge. Returns
 * { s, e (their errors), left (the mean square of what is left) }, NaN for
 * an arc that cannot be measured.
 */
function MLRGhostSteps( ring, at, w, side )
{
   const { P, arcs, count, rho } = ring;
   const s = new Float64Array( arcs ).fill( NaN );
   const e = new Float64Array( arcs ).fill( NaN );
   const left = new Float64Array( arcs ).fill( NaN );
   const need = MLR_GHOSTS.sides*count/2;
   const N = new Float64Array( 16 );
   const v = new Float64Array( 4 );
   const span = Math.max( 1, (rho[count - 1] - rho[0])/2 );
   for ( let j = 0; j < arcs; ++j )
   {
      const R = at( j );
      let below = 0;
      let above = 0;
      N.fill( 0 );
      const b = [ 0, 0, 0, 0 ];
      let yy = 0;
      // about the arc's mean, for the digits' sake
      let mean = 0;
      let n = 0;
      for ( let k = 0; k < count; ++k )
      {
         const y = P[j*count + k];
         if ( !(y === y) )
            continue;
         mean += y;
         ++n;
         if ( rho[k] < R )
            ++below;
         else
            ++above;
      }
      if ( below < need || above < need )
         continue;
      mean /= n;
      for ( let k = 0; k < count; ++k )
      {
         const y = P[j*count + k] - mean;
         if ( !(y === y) )
            continue;
         const t = (rho[k] - R)/span;
         v[0] = 1;
         v[1] = t;
         v[2] = t*t;
         v[3] = MLRGhostEdge( side*(rho[k] - R), w );
         for ( let p = 0; p < 4; ++p )
         {
            for ( let q = p; q < 4; ++q )
               N[4*p + q] += v[p]*v[q];
            b[p] += v[p]*y;
         }
         yy += y*y;
      }
      for ( let p = 0; p < 4; ++p )
         for ( let q = 0; q < p; ++q )
            N[4*p + q] = N[4*q + p];
      const L = MLRCholesky( N, 4 );
      if ( L === null )
         continue;
      const c = MLRCholeskySolve( L, 4, b );
      const rest = Math.max( 0, yy - c[0]*b[0] - c[1]*b[1] - c[2]*b[2] - c[3]*b[3] );
      s[j] = c[3];
      // the last diagonal of the inverse, from its Cholesky factor
      e[j] = Math.sqrt( rest/Math.max( 1, n - 4 ) )/L[15];
      left[j] = rest/n;
   }
   return { s, e, left };
}

/*
 * The step all round: the mean of the arcs' weighted by their errors, arcs far
 * off it given up; z: in its own errors; positive: the share of arcs above 0;
 * n: arcs.
 */
function MLRGhostPooled( steps )
{
   const s = [];
   const e = [];
   for ( let j = 0; j < steps.s.length; ++j )
      if ( steps.s[j] === steps.s[j] && steps.e[j] > 0 )
      {
         s.push( steps.s[j] );
         e.push( steps.e[j] );
      }
   const n = s.length;
   if ( n < 6 )
      return { mean: 0, z: 0, positive: 0, n };
   const usual = MLRMedian( e );
   const w = e.map( v => 1/Math.pow( Math.max( v, usual ), 2 ) );
   const h = new Float64Array( n ).fill( 1 );
   let mean = 0;
   let sum = 0;
   for ( let round = 0; round < 4; ++round )
   {
      sum = 0;
      let top = 0;
      for ( let j = 0; j < n; ++j )
      {
         sum += w[j]*h[j];
         top += w[j]*h[j]*s[j];
      }
      mean = top/sum;
      if ( round < 3 )
         for ( let j = 0; j < n; ++j )
         {
            const d = Math.abs( s[j] - mean )*Math.sqrt( w[j] );
            h[j] = (d > 2) ? 2/d : 1;
         }
   }
   return { mean, z: mean*Math.sqrt( sum ), positive: s.filter( v => v > 0 ).length/n, n };
}

/*
 * How bright a donut is round an edge: the arcs' steps as a mean and two
 * harmonics (cos, sin, cos 2, sin 2 of the direction), each harmonic held
 * near 0 by held times the mean. { c, sigma (the mean's), share (arcs that
 * count) } or null.
 */
function MLRGhostLight( steps, held )
{
   const arcs = steps.s.length;
   const list = [];
   for ( let j = 0; j < arcs; ++j )
      if ( steps.s[j] === steps.s[j] && steps.e[j] > 0 )
         list.push( j );
   if ( list.length < Math.max( 6, arcs/3 ) )
      return null;
   const usual = MLRMedian( list.map( j => steps.e[j] ) );
   const w = list.map( j => 1/Math.pow( Math.max( steps.e[j], usual ), 2 ) );
   const h = new Float64Array( list.length ).fill( 1 );
   const H = list.map( j =>
   {
      const t = (j + 0.5)*2*Math.PI/arcs;
      return [ 1, Math.cos( t ), Math.sin( t ), Math.cos( 2*t ), Math.sin( 2*t ) ];
   } );
   let c = [ MLRMedian( list.map( j => steps.s[j] ) ), 0, 0, 0, 0 ];
   let L = null;
   for ( let round = 0; round < 5; ++round )
   {
      const N = new Float64Array( 25 );
      const b = new Float64Array( 5 );
      for ( let k = 0; k < list.length; ++k )
      {
         const g = w[k]*h[k];
         for ( let p = 0; p < 5; ++p )
         {
            b[p] += g*H[k][p]*steps.s[list[k]];
            for ( let q = 0; q < 5; ++q )
               N[5*p + q] += g*H[k][p]*H[k][q];
         }
      }
      for ( let p = 1; p < 5; ++p )
         N[6*p] += 1/Math.pow( Math.max( held*Math.abs( c[0] ), 1e-12 ), 2 );
      L = MLRCholesky( N, 5 );
      if ( L === null )
         return null;
      c = Array.from( MLRCholeskySolve( L, 5, b ) );
      for ( let k = 0; k < list.length; ++k )
      {
         const d = Math.abs( steps.s[list[k]] - H[k].reduce( ( s, v, p ) => s + v*c[p], 0 ) )*Math.sqrt( w[k] );
         h[k] = (d > 2) ? 2/d : 1;
      }
   }
   return { c, sigma: Math.sqrt( MLRCholeskyInverse( L, 5 )[0] ), share: list.length/arcs };
}

/*
 * A light with its harmonics at most most of its mean, and how large they
 * were ({ c, uneven }).
 */
function MLRGhostEven( c, most )
{
   const size = Math.hypot( c[1], c[2], c[3], c[4] );
   if ( !(c[0] > 0) )
      return { c, uneven: Infinity };
   const k = Math.min( 1, most*c[0]/Math.max( size, 1e-30 ) );
   return { c: [ c[0], k*c[1], k*c[2], k*c[3], k*c[4] ], uneven: size/c[0] };
}

function MLRGhostLightAt( c, t )
{
   return c[0] + c[1]*Math.cos( t ) + c[2]*Math.sin( t ) + c[3]*Math.cos( 2*t ) + c[4]*Math.sin( 2*t );
}

// ----------------------------------------------------------------------------
// One donut
// ----------------------------------------------------------------------------

/*
 * The half width (px) of the band an edge is measured in.
 */
function MLRGhostBand( R, w, unit, hole )
{
   const G = MLR_GHOSTS;
   return hole ? Math.max( G.holeBand[0]*unit, G.holeBand[1]*R ) : Math.max( G.band[0]*unit, G.band[1]*R, G.band[2]*w );
}

/*
 * The circle ( x, y, R ) near the one given with the strongest step all round,
 * the fringes' scale held: a small move of the middle moves the edge in
 * each arc by its part along it, so one ring serves many places; the ring is
 * made again about the place found. held( x, y, R ): what speaks against a
 * circle beforehand (half a chi-square). Returns { x, y, R, z }.
 */
function MLRGhostCircle( view, x, y, R, w, side, held )
{
   const unit = view.unit;
   let best = { x, y, R, z: -Infinity };
   for ( let pass = 0; pass < 3; ++pass )
   {
      const from = (pass === 0) ? { x, y, R } : best;
      const ring = MLRGhostRing( view, from.x, from.y, from.R, MLRGhostBand( from.R, w, unit, side > 0 ) );
      const n = ring.arcs;
      const Z = p => MLRGhostPooled( MLRGhostSteps( ring, j =>
      {
         const t = (j + 0.5)*2*Math.PI/n;
         return from.R + p[2] + p[0]*Math.cos( t ) + p[1]*Math.sin( t );
      }, w, side ) ).z;
      const Cost = p =>
      {
         const z = Z( p );
         return held( from.x + p[0], from.y + p[1], from.R + p[2] ) - z*Math.abs( z )/2;
      };
      const q = MLRNelderMeadMinimize( Cost, [ 0, 0, 0 ], { step: [ 5*unit, 5*unit, 4*unit ], maxEvaluations: 120, xTolerance: 0.1*unit, fTolerance: 0.05 } );
      const moved = Math.hypot( q.x[0], q.x[1] );
      best = { x: from.x + q.x[0], y: from.y + q.x[1], R: from.R + q.x[2], z: Z( q.x ) };
      if ( moved < 1.5*unit && Math.abs( q.x[2] ) < 1.5*unit )
         break;
   }
   return best;
}

/*
 * The radius and the fringes' scale of an edge by what they leave in the
 * arcs, an arc counting for at most 2.5 times the usual one. expected: the
 * scale it is held near (held: how strongly); one: the scale is given.
 * Returns { R, w }.
 */
function MLRGhostShape( view, x, y, R, w, side, one )
{
   const G = MLR_GHOSTS;
   const unit = view.unit;
   const reach = G.reach*unit;
   const ring = MLRGhostRing( view, x, y, R, MLRGhostBand( R, w, unit, side > 0 ) + reach );
   const scales = [];
   if ( one )
      scales.push( w );
   else
      for ( let k = G.scales[0]; k < G.scales[1]*G.scales[2]; k *= G.scales[2] )
         scales.push( k*w );
   let best = { R, w, cost: Infinity };
   for ( let d = -reach; d <= reach + 0.01*unit; d += unit )
   {
      MLRHeartbeat( "ghosts" );
      for ( const v of scales )
      {
         const left = Array.from( MLRGhostSteps( ring, () => R + d, v, side ).left ).filter( q => q === q );
         if ( left.length < 6 )
            continue;
         const top = 2.5*MLRMedian( left );
         let cost = 0;
         for ( const q of left )
            cost += Math.min( q, top );
         // arcs that fall out as the edge moves are no gain
         cost *= view.arcsOf/left.length;
         if ( !one )
            cost *= 1 + G.scaleHeld*Math.pow( Math.log( v/(G.scale*w) )/0.4, 2 );
         if ( cost < best.cost )
            best = { R: R + d, w: v, cost };
      }
   }
   return best;
}

/*
 * The light of donut g at its edges, measured on view: g.outer (and its z,
 * positive and uneven), g.inner. False without light.
 */
function MLRGhostMeasure( view, g )
{
   const G = MLR_GHOSTS;
   const unit = view.unit;
   const ring = MLRGhostRing( view, g.x, g.y, g.R, G.wide*MLRGhostBand( g.R, g.w, unit, false ) );
   const steps = MLRGhostSteps( ring, () => g.R, g.w, -1 );
   const light = MLRGhostLight( steps, 0.3 );
   if ( light === null )
      return false;
   const even = MLRGhostEven( light.c, G.uneven );
   const all = MLRGhostPooled( steps );
   g.outer = even.c;
   g.uneven = even.uneven;
   g.z = all.z;
   g.positive = all.positive;
   g.sigma = light.sigma;
   g.inner = g.outer;
   g.innerOwn = false;
   if ( g.holeMeasured )
   {
      const h = MLRGhostHoleLight( view, g, g.x + g.hx, g.y + g.hy );
      if ( h !== null && h.share >= G.holeLight[0] && h.c[0] > G.holeLight[1]*g.outer[0] )
      {
         g.inner = MLRGhostEven( h.c, G.uneven ).c;
         g.innerOwn = true;
      }
   }
   return g.outer[0] > 0;
}

function MLRGhostHoleLight( view, g, x, y )
{
   const R = g.hole*g.R;
   const ring = MLRGhostRing( view, x, y, R, MLR_GHOSTS.wide*MLRGhostBand( R, g.w, view.unit, true ) );
   return MLRGhostLight( MLRGhostSteps( ring, () => R, g.w, 1 ), 0.2 );
}

/*
 * The place, the size, the fringes and the light of donut g on view: false
 * when there is no light. toward: the expected offset (radii); expected: the
 * pattern's fringes' scale at R.
 */
function MLRGhostGeometry( view, g, toward, expected )
{
   const G = MLR_GHOSTS;
   const R0 = g.R;
   const c = MLRGhostCircle( view, g.x, g.y, g.R, g.w, -1, ( x, y, R ) =>
      0.5*(Math.pow( (x - view.star.x)/R - toward[0], 2 ) + Math.pow( (y - view.star.y)/R - toward[1], 2 ))/(G.placeHeld*G.placeHeld) );
   const off = Math.hypot( (c.x - view.star.x)/c.R - toward[0], (c.y - view.star.y)/c.R - toward[1] );
   if ( off <= G.off && Math.abs( Math.log( c.R/R0 ) ) < 0.04 )
   {
      g.x = c.x;
      g.y = c.y;
      g.R = c.R;
   }
   if ( !MLRGhostMeasure( view, g ) )
      return false;
   if ( g.z >= G.strong )
   {
      const q = MLRGhostShape( view, g.x, g.y, g.R, expected( g.R ), -1, false );
      if ( Math.abs( q.R - g.R ) < (G.reach - 0.5)*view.unit )
      {
         g.R = q.R;
         g.w = q.w;
         g.shaped = true;
         MLRGhostMeasure( view, g );
      }
   }
   if ( !g.shaped )
      g.w = G.scale*expected( g.R );
   return true;
}

/*
 * The hole of donut g on view: its ratio, its middle from the donut's (hx, hy
 * px). known: a donut whose hole was measured, or null; pupil: the telescope's
 * { hole, at: its middle, radii }.
 */
function MLRGhostHole( view, g, known, pupil )
{
   const G = MLR_GHOSTS;
   const unit = view.unit;
   const ratio = pupil.hole;
   const at = (known !== null) ? [ known.hx/known.R, known.hy/known.R ] : pupil.at;
   const near = (known !== null) ? known.hole : ratio;
   g.holeMeasured = false;
   let best = { ratio: 0, z: -Infinity };
   for ( let d = -G.holes[0]; d < G.holes[0] + 1e-9; d += G.holes[1] )
   {
      const k = near + d;
      const R = k*g.R;
      const z = MLRGhostPooled( MLRGhostSteps( MLRGhostRing( view, g.x + at[0]*g.R, g.y + at[1]*g.R, R, MLRGhostBand( R, g.w, unit, true ) ), () => R, g.w, 1 ) ).z;
      if ( z > best.z )
         best = { ratio: k, z };
   }
   if ( best.z >= G.hole[0] - 1 )
   {
      const c = MLRGhostCircle( view, g.x + at[0]*g.R, g.y + at[1]*g.R, best.ratio*g.R, g.w, 1, ( x, y, R ) =>
         0.5*((Math.pow( (x - g.x)/g.R - at[0], 2 ) + Math.pow( (y - g.y)/g.R - at[1], 2 ))/(G.holeHeld[0]*G.holeHeld[0]) +
              Math.pow( (R/g.R - near)/G.holeHeld[(known !== null) ? 1 : 2], 2 )) );
      const now = c.R/g.R;
      if ( c.z >= G.hole[0] && Math.hypot( c.x - g.x, c.y - g.y ) < G.hole[1]*g.R && Math.abs( now - near ) < ((known !== null) ? G.hole[2] : G.hole[3]) )
      {
         g.hole = now;
         g.hx = c.x - g.x;
         g.hy = c.y - g.y;
         g.holeZ = c.z;
         g.holeMeasured = true;
         if ( c.z >= G.strong )
         {
            const q = MLRGhostShape( view, c.x, c.y, c.R, g.w, 1, true );
            if ( Math.abs( q.R - c.R ) < (G.reach - 0.5)*unit )
               g.hole = q.R/g.R;
         }
      }
   }
   if ( !g.holeMeasured )
   {
      g.hole = near;
      g.hx = at[0]*g.R;
      g.hy = at[1]*g.R;
      g.holeZ = 0;
   }
}

/*
 * Adds sign times donut g to a (the crop's size): as MLRRenderGhostDisc()
 * draws MLRStarGhostEntry()'s, near enough to measure the others by. vanes:
 * the directions of the vanes (MLRGhostSpikes()).
 */
function MLRGhostDraw( crop, g, vanes, out, sign )
{
   // D325: a stack: every donut in its place, with its share
   if ( g.copies !== undefined && g.copies !== null )
   {
      for ( const [ x, y, share ] of g.copies )
         MLRGhostDraw( crop, Object.assign( {}, g, { x: g.x + x*g.R, y: g.y + y*g.R, copies: null } ), vanes, out, sign*share );
      return;
   }
   const f = crop.f;
   const reach = g.R + 3.5*g.w + 2*f;
   // (the first column of a crop of cells may lie between two)
   const i0 = Math.max( 0, Math.floor( Math.floor( (g.x - reach)/f ) - crop.x0 ) );
   const i1 = Math.min( crop.w - 1, Math.ceil( Math.ceil( (g.x + reach)/f ) - crop.x0 ) );
   const j0 = Math.max( 0, Math.floor( Math.floor( (g.y - reach)/f ) - crop.y0 ) );
   const j1 = Math.min( crop.h - 1, Math.ceil( Math.ceil( (g.y + reach)/f ) - crop.y0 ) );
   const vane = g.vaneWidth*g.R;
   for ( let j = j0; j <= j1; ++j )
   {
      const dy = MLRGhostAt( crop.y0, j, f ) - g.y;
      for ( let i = i0; i <= i1; ++i )
      {
         const dx = MLRGhostAt( crop.x0, i, f ) - g.x;
         const r = Math.sqrt( dx*dx + dy*dy );
         if ( r > reach )
            continue;
         let v = MLRGhostEdge( g.R - r, g.w );
         const hx = dx - g.hx;
         const hy = dy - g.hy;
         if ( g.hole > 0 )
            v *= MLRGhostEdge( Math.sqrt( hx*hx + hy*hy ) - g.hole*g.R, g.w, g.holeWide );
         if ( !(v > 0) )
            continue;
         if ( g.vaneDepth > 0 )
            for ( const s of vanes )
            {
               const d = Math.abs( -hx*s[1] + hy*s[0] );
               v *= 1 - g.vaneDepth*Math.max( 0, Math.min( 1, (vane - d)/(2*f) + 0.5 ) );
            }
         const t = Math.max( 0, Math.min( 1, (r/g.R - g.hole)/(1 - g.hole) ) );
         const at = Math.atan2( dy, dx );
         v *= t*MLRGhostLightAt( g.outer, at ) + (1 - t)*MLRGhostLightAt( g.inner, at );
         out[j*crop.w + i] += sign*v;
      }
   }
}

// ----------------------------------------------------------------------------
// All edges together, along the star's rays
// ----------------------------------------------------------------------------

/*
 * The hole's edge lies close to the star, where the glow is steep and full of
 * rays, and the holes of two donuts may lie within a fringe of each other. So
 * at last all donuts' edges are fitted at once on the image unwrapped about the
 * star: directions of MLR_GHOST_RAYS.turn degrees by steps of log r. The glow and
 * its rays are smooth along a direction, so each direction has its own smooth
 * curve; what is left across the directions is the edges'.
 */
var MLR_GHOST_RAYS = {
   turn: 3,                      // degrees of a direction
   step: 0.0095,                 // a bin's width, of its distance
   narrow: 1.2,                  // but at least so many samples
   parts: 3,                     // a bin's light is the mean of so many places a side
   // px (unit) from the star; times the largest hole's radius; powers of log r; the share of the bins that must be left
   holes: { from: 80, reach: 1.72, curves: 6, share: 0.35 },
   // times the smallest donut's radius; the largest's
   outers: { from: 0.55, reach: 1.57, curves: 5, share: 0.5 },
   spike: 0.75,                  // degrees more than the spikes' own width left out
   out: [ 5, 1.3, 7 ],           // a bin this many sigma off, or its neighbours' mean, is no part of the glow; alone
   rows: 60,                     // bins a direction needs
   steps: 6,                     // of the fit
   places: [ 1.5, 1.5, 1, 0.12 ], // how far each of x, y, R (px, unit) and the log of a width is moved to see what changes
   most: 6,                      // times that, the most in one step
   holeHeld: [ 0.02, 0.03, 0.3 ],  // sigma: a hole's middle, its ratio (radii), the log of its edge's width
   outerHeld: [ 0.02, 0.2 ],     // a donut's middle (radii), the log of its fringes' scale
   uneven: 0.9,                  // the most the light may change round a hole, of its mean
   light: [ 0.4, 0.3 ]           // the mean, held near what it is outside or was before (of it); the harmonics (of the mean)
};

/*
 * The place of the samples of a map of rays: directions x bins about the star,
 * from ... to px, of an image whose samples are f px wide. Returns { turns,
 * count, edges (the bins', count + 1), r (their middles), px, py (parts x parts
 * places in each bin, bin by bin) }.
 */
function MLRGhostRayGrid( star, from, to, f )
{
   const Y = MLR_GHOST_RAYS;
   const turns = Math.round( 360/Y.turn );
   const edges = [ from ];
   while ( edges[edges.length - 1] < to )
      edges.push( edges[edges.length - 1] + Math.max( Y.step*edges[edges.length - 1], Y.narrow*f ) );
   const count = edges.length - 1;
   const m = Y.parts;
   const px = new Float64Array( turns*count*m*m );
   const py = new Float64Array( turns*count*m*m );
   const r = Float64Array.from( { length: count }, ( v, k ) => (edges[k] + edges[k + 1])/2 );
   let q = 0;
   for ( let j = 0; j < turns; ++j )
      for ( let k = 0; k < count; ++k )
         for ( let u = 0; u < m; ++u )
         {
            const t = (j + (u + 0.5)/m)*2*Math.PI/turns;
            const c = Math.cos( t );
            const s = Math.sin( t );
            for ( let v = 0; v < m; ++v, ++q )
            {
               const d = edges[k] + (edges[k + 1] - edges[k])*(v + 0.5)/m;
               px[q] = star.x + d*c;
               py[q] = star.y + d*s;
            }
         }
   return { star, turns, count, edges, r, px, py };
}

/*
 * The crop's samples as a map of rays: each bin's median, NaN without one or on
 * a spike.
 */
function MLRGhostRayMap( crop, grid, spikes, unit )
{
   const Y = MLR_GHOST_RAYS;
   const { star, turns, count, edges } = grid;
   const f = crop.f;
   const from = edges[0];
   const to = edges[count];
   // the bin at each quarter of a px
   const bins = new Int32Array( Math.ceil( 4*(to - from) ) + 1 );
   for ( let q = 0, k = 0; q < bins.length; ++q )
   {
      while ( k < count - 1 && from + (q + 0.5)/4 >= edges[k + 1] )
         ++k;
      bins[q] = k;
   }
   const keys = new Int32Array( crop.a.length ).fill( -1 );
   const starts = new Int32Array( turns*count + 1 );
   for ( let j = 0; j < crop.h; ++j )
   {
      const y = MLRGhostAt( crop.y0, j, f ) - star.y;
      if ( Math.abs( y ) >= to )
         continue;
      for ( let i = 0; i < crop.w; ++i )
      {
         const v = crop.a[j*crop.w + i];
         const x = MLRGhostAt( crop.x0, i, f ) - star.x;
         const r = Math.sqrt( x*x + y*y );
         if ( !(v === v) || r <= from || r >= to )
            continue;
         let t = Math.atan2( y, x )/(2*Math.PI);
         if ( t < 0 )
            t += 1;
         const key = Math.min( turns - 1, Math.floor( t*turns ) )*count + bins[Math.floor( 4*(r - from) )];
         keys[j*crop.w + i] = key;
         ++starts[key + 1];
      }
   }
   for ( let k = 0; k < turns*count; ++k )
      starts[k + 1] += starts[k];
   const next = Int32Array.from( starts );
   const sorted = new Float32Array( starts[turns*count] );
   for ( let q = 0; q < keys.length; ++q )
      if ( keys[q] >= 0 )
         sorted[next[keys[q]]++] = crop.a[q];
   const M = new Float64Array( turns*count ).fill( NaN );
   for ( let j = 0; j < turns; ++j )
   {
      const t = (j + 0.5)*2*Math.PI/turns;
      for ( let k = 0; k < count; ++k )
      {
         const q = j*count + k;
         const away = MLR_GHOSTS.spike[0]*unit + (MLR_GHOSTS.spike[1] + Y.spike*Math.PI/180)*grid.r[k];
         if ( starts[q + 1] === starts[q] || spikes.some( s => Math.abs( grid.r[k]*(Math.sin( t )*s[0] - Math.cos( t )*s[1]) ) < away ) )
            continue;
         M[q] = MLRMedianInPlace( sorted.subarray( starts[q], starts[q + 1] ) );
      }
   }
   return M;
}

/*
 * The light of donut g on a grid of rays, in ten parts: the outer light's mean
 * and harmonics, the inner's; part p of bin q at 10 q + p.
 */
function MLRGhostRayParts( grid, g, vanes )
{
   const n = grid.turns*grid.count;
   const m = MLR_GHOST_RAYS.parts*MLR_GHOST_RAYS.parts;
   const out = new Float64Array( 10*n );
   const vane = g.vaneWidth*g.R;
   const reach = g.R + 3.5*g.w;
   const hole = g.hole*g.R;
   for ( let q = 0, i = 0; q < n; ++q )
      for ( let s = 0; s < m; ++s, ++i )
      {
         const dx = grid.px[i] - g.x;
         const dy = grid.py[i] - g.y;
         const r = Math.sqrt( dx*dx + dy*dy );
         if ( r >= reach )
            continue;
         let v = MLRGhostEdge( g.R - r, g.w )/m;
         const hx = dx - g.hx;
         const hy = dy - g.hy;
         if ( hole > 0 )
            v *= MLRGhostEdge( Math.sqrt( hx*hx + hy*hy ) - hole, g.w, g.holeWide );
         if ( !(v > 0) )
            continue;
         if ( g.vaneDepth > 0 )
            for ( const u of vanes )
               v *= 1 - g.vaneDepth*Math.max( 0, Math.min( 1, (vane - Math.abs( -hx*u[1] + hy*u[0] ))/2 + 0.5 ) );
         const t = Math.max( 0, Math.min( 1, (r/g.R - g.hole)/(1 - g.hole) ) );
         const c = (r > 0) ? dx/r : 1;
         const e = (r > 0) ? dy/r : 0;
         const at = 10*q;
         const a = v*t;
         const b = v*(1 - t);
         out[at] += a;
         out[at + 1] += a*c;
         out[at + 2] += a*e;
         out[at + 3] += a*(c*c - e*e);
         out[at + 4] += 2*a*c*e;
         out[at + 5] += b;
         out[at + 6] += b*c;
         out[at + 7] += b*e;
         out[at + 8] += b*(c*c - e*e);
         out[at + 9] += 2*b*c*e;
      }
   return out;
}

/*
 * What the fit works on: the map less nothing, its noise by distance, which bins
 * count, and each direction's smooth curves: { grid, M, sigma, basis (curves x
 * count), curves, ok, frames (each direction's curves, orthonormal under its
 * weights) } or null with less than share of the bins left. light: the donuts' light as
 * measured before; what is far off a smooth curve without it (stars, knots of
 * nebula) is left out.
 */
function MLRGhostRayProblem( grid, M, light, curves, share )
{
   const Y = MLR_GHOST_RAYS;
   const { turns, count, r } = grid;
   const n = turns*count;
   const ok = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
      ok[q] = (M[q] === M[q]) ? 1 : 0;
   // the mean glow, and with it times 1 and x and the powers of x (Chebyshev's) the curves
   const L = Float64Array.from( r, Math.log );
   const x = L.map( v => 2*(v - L[0])/(L[count - 1] - L[0]) - 1 );
   const mean = new Float64Array( count );
   for ( let k = 0; k < count; ++k )
   {
      const list = [];
      for ( let j = 0; j < turns; ++j )
         if ( ok[j*count + k] === 1 )
            list.push( M[j*count + k] - light[j*count + k] );
      if ( list.length < 8 )
         return null;
      mean[k] = MLRMedian( list );
   }
   const least = mean.reduce( ( s, v ) => Math.min( s, v ), Infinity );
   const top = mean.reduce( ( s, v ) => Math.max( s, v ), -Infinity );
   const glow = MLRGhostCurve( x, mean.map( v => Math.log( Math.max( v - least, 1e-3*(top - least) ) ) ), 4 ).map( Math.exp );
   const most = glow.reduce( ( s, v ) => Math.max( s, v ), 0 );
   const basis = [ glow.map( v => v/most ), glow.map( ( v, k ) => v/most*x[k] ) ];
   for ( let p = 0; p < curves; ++p )
      basis.push( x.map( v => Math.cos( p*Math.acos( Math.max( -1, Math.min( 1, v ) ) ) ) ) );
   const P = { grid, M, light, basis, ok, sigma: new Float64Array( count ).fill( 1 ), frames: null };
   // the noise at each distance: of the second differences, then of what the curves leave
   const Noise = Of =>
   {
      const s = new Float64Array( count );
      for ( let k = 0; k < count; ++k )
      {
         const list = [];
         for ( let j = 0; j < turns; ++j )
            for ( let i = Math.max( 1, k - 3 ); i <= Math.min( count - 2, k + 3 ); ++i )
            {
               const v = Of( j*count + i );
               if ( v === v )
                  list.push( Math.abs( v ) );
            }
         s[k] = Math.log( Math.max( (list.length > 0) ? 1.4826*MLRMedian( list ) : 0, 1e-12 ) );
      }
      return MLRGhostCurve( x, s, 3 ).map( Math.exp );
   };
   P.sigma = Noise( q => (ok[q] + ok[q - 1] + ok[q + 1] === 3) ? (M[q - 1] + M[q + 1] - 2*M[q])/Math.sqrt( 6 ) : NaN );
   const left = new Float64Array( n );
   const near = new Float64Array( n );
   for ( let round = 0; round < 6; ++round )
   {
      MLRHeartbeat( "ghosts" );
      left.fill( 0 );
      for ( let j = 0; j < turns; ++j )
      {
         const h = new Float64Array( count );
         let have = 0;
         for ( let k = 0; k < count; ++k )
         {
            h[k] = ok[j*count + k];
            have += h[k];
         }
         if ( have < Y.rows )
         {
            for ( let k = 0; k < count; ++k )
               ok[j*count + k] = 0;
            continue;
         }
         for ( let pass = 0; pass < 4; ++pass )
         {
            const w = h.map( ( v, k ) => Math.sqrt( v )/P.sigma[k] );
            const Q = MLRGhostFrame( basis, w );
            const y = new Float64Array( count );
            for ( let k = 0; k < count; ++k )
               y[k] = (ok[j*count + k] === 1) ? (M[j*count + k] - light[j*count + k])*w[k] : 0;
            MLRGhostOff( Q, y );
            for ( let k = 0; k < count; ++k )
               if ( ok[j*count + k] === 1 )
               {
                  const z = (h[k] > 0) ? y[k]/Math.sqrt( h[k] ) : 0;
                  left[j*count + k] = z;
                  if ( pass < 3 )
                     h[k] = Math.max( 1e-6, 1/(1 + Math.pow( z/3, 4 )) );
               }
         }
      }
      // the noise as it is once the curves are off: the glow's own texture counts
      const more = Noise( q => (ok[q] === 1) ? left[q]*P.sigma[q % count] : NaN );
      for ( let q = 0; q < n; ++q )
         left[q] *= P.sigma[q % count]/Math.max( more[q % count], P.sigma[q % count] );
      P.sigma = P.sigma.map( ( v, k ) => Math.max( v, more[k] ) );
      // three directions by seven bins about each
      let found = 0;
      const bad = new Uint8Array( n );
      for ( let j = 0; j < turns; ++j )
         for ( let k = 0; k < count; ++k )
         {
            let s = 0;
            let c = 0;
            for ( let u = -1; u <= 1; ++u )
               for ( let v = Math.max( 0, k - 3 ); v <= Math.min( count - 1, k + 3 ); ++v )
               {
                  const q = ((j + u + turns) % turns)*count + v;
                  if ( ok[q] === 1 )
                  {
                     s += Math.max( -8, Math.min( 8, left[q] ) );
                     ++c;
                  }
               }
            near[j*count + k] = (c > 0) ? s/Math.max( c, 4 ) : 0;
         }
      for ( let j = 0; j < turns; ++j )
         for ( let k = 0; k < count; ++k )
         {
            const q = j*count + k;
            const z = Math.abs( left[q] );
            const m = Math.abs( near[q] );
            if ( ok[q] === 1 && (z > Y.out[2] || m > Y.out[1] || (z > Y.out[0] && m > 0.8)) )
               for ( const u of [ q, ((j + 1) % turns)*count + k, ((j + turns - 1) % turns)*count + k, (k > 0) ? q - 1 : q, (k < count - 1) ? q + 1 : q ] )
                  bad[u] = 1;
         }
      for ( let q = 0; q < n; ++q )
         if ( bad[q] === 1 && ok[q] === 1 )
         {
            ok[q] = 0;
            ++found;
         }
      if ( found === 0 )
         break;
   }
   P.frames = [];
   let used = 0;
   for ( let j = 0; j < turns; ++j )
   {
      let have = 0;
      for ( let k = 0; k < count; ++k )
         have += ok[j*count + k];
      if ( have < Y.rows )
      {
         P.frames.push( null );
         continue;
      }
      used += have;
      P.frames.push( MLRGhostFrame( basis, Float64Array.from( { length: count }, ( v, k ) => ok[j*count + k]/P.sigma[k] ) ) );
   }
   P.share = used/n;
   return (P.share >= share) ? P : null;
}

/*
 * A polynomial of a degree in x (-1 ... 1) through v, least squares: its values.
 */
function MLRGhostCurve( x, v, degree )
{
   const Q = MLRGhostFrame( Array.from( { length: degree + 1 }, ( u, p ) => x.map( t => Math.pow( t, p ) ) ), new Float64Array( x.length ).fill( 1 ) );
   const y = Float64Array.from( v );
   MLRGhostOff( Q, y );
   return y.map( ( t, k ) => v[k] - t );
}

/*
 * The functions of basis times w, made orthonormal: what a direction's smooth
 * part spans; MLRGhostOff() takes that part off y.
 */
function MLRGhostFrame( basis, w )
{
   const Q = [];
   for ( const b of basis )
   {
      const y = b.map( ( v, k ) => v*w[k] );
      const size = Math.sqrt( y.reduce( ( s, v ) => s + v*v, 0 ) );
      MLRGhostOff( Q, y );
      MLRGhostOff( Q, y );
      const left = Math.sqrt( y.reduce( ( s, v ) => s + v*v, 0 ) );
      if ( left > 1e-7*size )
         Q.push( y.map( v => v/left ) );
   }
   return Q;
}

function MLRGhostOff( Q, y )
{
   for ( const q of Q )
   {
      let s = 0;
      for ( let k = 0; k < y.length; ++k )
         s += q[k]*y[k];
      for ( let k = 0; k < y.length; ++k )
         y[k] -= s*q[k];
   }
}

/*
 * Least squares on problem P: y (a map) by columns (maps), all less each
 * direction's smooth part. held: [ expected, sigma ] of each column's number
 * (sigma Infinity: free). Returns { c, cost (half a chi-square), C (their
 * covariance) } or null.
 */
function MLRGhostRaySolve( P, y, columns, held )
{
   const { turns, count } = P.grid;
   const m = columns.length;
   const N = new Float64Array( m*m );
   const b = new Float64Array( m );
   let yy = 0;
   const rows = [];
   for ( let i = 0; i <= m; ++i )
      rows.push( new Float64Array( count ) );
   for ( let j = 0; j < turns; ++j )
   {
      const Q = P.frames[j];
      if ( Q === null )
         continue;
      for ( let i = 0; i <= m; ++i )
      {
         const from = (i < m) ? columns[i] : y;
         const to = rows[i];
         for ( let k = 0; k < count; ++k )
            to[k] = (P.ok[j*count + k] === 1) ? from[j*count + k]/P.sigma[k] : 0;
         MLRGhostOff( Q, to );
      }
      for ( let i = 0; i <= m; ++i )
         for ( let l = 0; l <= i; ++l )
         {
            const u = rows[i];
            const v = rows[l];
            let s = 0;
            for ( let k = 0; k < count; ++k )
               s += u[k]*v[k];
            if ( i < m )
               N[i*m + l] += s;
            else if ( l < m )
               b[l] += s;
            else
               yy += s;
         }
   }
   let more = 0;
   for ( let i = 0; i < m; ++i )
   {
      for ( let l = 0; l < i; ++l )
         N[l*m + i] = N[i*m + l];
      if ( held[i][1] < Infinity )
      {
         const g = 1/(held[i][1]*held[i][1]);
         N[i*m + i] += g;
         b[i] += g*held[i][0];
         more += g*held[i][0]*held[i][0];
      }
   }
   const L = MLRCholesky( N, m );
   if ( L === null )
      return null;
   const c = Array.from( MLRCholeskySolve( L, m, b ) );
   return { c, cost: 0.5*(yy + more - c.reduce( ( s, v, i ) => s + v*b[i], 0 )), C: MLRCholeskyInverse( L, m ) };
}

/*
 * All donuts' holes (outers false: each one's middle, size, how soft its edge
 * is, and the light at it) or outer edges (true: middle, size, the fringes'
 * scale, the light), in one fit on crop, the others as they are. Changes the
 * donuts where it holds; false when there is too little to go by.
 */
function MLRGhostTogether( crop, star, donuts, outers, vanes, spikes, unit, toward, pupil, expected )
{
   const Y = MLR_GHOST_RAYS;
   const o = outers ? Y.outers : Y.holes;
   const sizes = donuts.map( g => outers ? g.R : g.hole*g.R );
   if ( sizes.some( v => !(v > 0) ) )
      return false;
   const from = outers ? o.from*Math.min( ...sizes ) : o.from*unit;
   const grid = MLRGhostRayGrid( star, from, o.reach*Math.max( ...sizes ), crop.f );
   const n = grid.turns*grid.count;
   const free = outers ? 0 : 5;
   // a donut's four numbers, and it with them changed: the other edge stays where it is
   const Numbers = g => outers ? [ g.x, g.y, g.R, Math.log( g.w ) ] : [ g.x + g.hx, g.y + g.hy, g.hole*g.R, Math.log( g.holeWide ) ];
   const With = ( g, p ) => outers ?
      Object.assign( {}, g, { x: p[0], y: p[1], R: p[2], w: Math.exp( p[3] ), hole: g.hole*g.R/p[2], hx: g.x + g.hx - p[0], hy: g.y + g.hy - p[1] } ) :
      Object.assign( {}, g, { hx: p[0] - g.x, hy: p[1] - g.y, hole: p[2]/g.R, holeWide: Math.exp( p[3] ) } );
   const Held = g => outers ?
      [ [ star.x + (g.toward || toward)[0]*g.R, Y.outerHeld[0]*g.R ], [ star.y + (g.toward || toward)[1]*g.R, Y.outerHeld[0]*g.R ], [ g.R, 0.03*g.R ],
        [ Math.log( MLR_GHOSTS.scale*expected( g.R ) ), Y.outerHeld[1] ] ] :
      [ [ g.x + pupil.at[0]*g.R, Y.holeHeld[0]*g.R ], [ g.y + pupil.at[1]*g.R, Y.holeHeld[0]*g.R ], [ pupil.hole*g.R, Y.holeHeld[1]*g.R ],
        [ Math.log( MLR_GHOSTS_BLUR*g.w ), Y.holeHeld[2] ] ];
   const held = donuts.map( Held );
   const Light = ( parts, c ) =>
   {
      const m = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         let s = 0;
         for ( let p = 0; p < 10; ++p )
            s += c[p]*parts[10*q + p];
         m[q] = s;
      }
      return m;
   };
   const Coefs = g => g.outer.concat( g.inner );
   const all = new Float64Array( n );
   for ( const g of donuts )
   {
      const m = Light( MLRGhostRayParts( grid, g, vanes ), Coefs( g ) );
      for ( let q = 0; q < n; ++q )
         all[q] += m[q];
   }
   const P = MLRGhostRayProblem( grid, MLRGhostRayMap( crop, grid, spikes, unit ), all, o.curves, o.share );
   if ( P === null )
      return false;
   const means = donuts.map( g => g.outer[0] );
   const step = [ Y.places[0]*unit, Y.places[1]*unit, Y.places[2]*unit, Y.places[3] ];
   /*
    * The light at the edges fitted for the donuts at numbers; moved: with
    * the numbers' own changes as columns too.
    */
   const Fit = ( numbers, light, moved ) =>
   {
      MLRHeartbeat( "ghosts" );
      const y = Float64Array.from( P.M, v => (v === v) ? v : 0 );
      const columns = [];
      const priors = [];
      const last = [];
      let extra = 0;
      donuts.forEach( ( g0, i ) =>
      {
         const g = With( g0, numbers[i] );
         const parts = MLRGhostRayParts( grid, g, vanes );
         const c = light[i];
         for ( let p = 0; p < 5; ++p )
         {
            const T = new Float64Array( n );
            for ( let q = 0; q < n; ++q )
               T[q] = parts[10*q + free + p];
            columns.push( T );
            const size = Math.max( means[i], c[free] );
            priors.push( (p === 0) ? [ means[i], Y.light[0]*means[i] ] : [ outers ? 0 : g0.outer[p], Y.light[1]*size ] );
         }
         for ( let q = 0; q < n; ++q )
            for ( let p = 5 - free; p < 10 - free; ++p )
               y[q] -= c[p]*parts[10*q + p];
         for ( let k = 0; k < 4; ++k )
         {
            const off = (numbers[i][k] - held[i][k][0])/held[i][k][1];
            extra += off*off/2;
            if ( !moved )
               continue;
            const there = numbers[i].slice();
            there[k] += step[k];
            const other = MLRGhostRayParts( grid, With( g0, there ), vanes );
            const T = new Float64Array( n );
            for ( let q = 0; q < n; ++q )
            {
               let s = 0;
               for ( let p = 0; p < 10; ++p )
                  s += c[p]*(other[10*q + p] - parts[10*q + p]);
               T[q] = s;
            }
            last.push( { T, prior: [ (held[i][k][0] - numbers[i][k])/step[k], held[i][k][1]/step[k] ] } );
         }
      } );
      const r = MLRGhostRaySolve( P, y, columns.concat( last.map( v => v.T ) ), priors.concat( last.map( v => v.prior ) ) );
      if ( r === null )
         return null;
      return { cost: r.cost + (moved ? 0 : extra), C: r.C, m: columns.length + last.length,
               light: light.map( ( c, i ) => c.map( ( v, p ) => (p >= free && p < free + 5) ? r.c[5*i + p - free] : v ) ),
               move: moved ? numbers.map( ( v, i ) => v.map( ( u, k ) => Math.max( -Y.most, Math.min( Y.most, r.c[5*donuts.length + 4*i + k] ) )*step[k] ) ) : null };
   };
   let numbers = donuts.map( Numbers );
   let now = Fit( numbers, donuts.map( Coefs ), false );
   for ( let round = 0; now !== null && round < Y.steps; ++round )
   {
      const next = Fit( numbers, now.light, true );
      if ( next === null )
         break;
      let better = null;
      for ( let share = 1; share > 0.05 && better === null; share *= 0.4 )
      {
         const there = numbers.map( ( v, i ) => v.map( ( u, k ) => u + share*next.move[i][k] ) );
         const t = Fit( there, now.light, false );
         if ( t !== null && t.cost < now.cost )
            better = { numbers: there, fit: t, gain: now.cost - t.cost };
      }
      if ( better === null )
         break;
      numbers = better.numbers;
      now = better.fit;
      if ( better.gain < 0.05 )
         break;
   }
   if ( now === null )
      return false;
   donuts.forEach( ( g, i ) =>
   {
      const c = now.light[i].slice( free, free + 5 );
      const p = numbers[i];
      // a weak donut's outer edge stays as its rings have it
      const sane = c[0] > 0 && (outers ? g.z >= MLR_GHOSTS.weak && Math.abs( Math.log( p[2]/g.R ) ) < MLR_GHOSTS.moved :
                                         Math.hypot( p[0] - g.x, p[1] - g.y ) < MLR_GHOSTS.hole[1]*g.R && Math.abs( p[2]/g.R - pupil.hole ) < 1.5*MLR_GHOSTS.hole[3]);
      if ( !sane )
         return;
      Object.assign( g, With( g, p ) );
      const even = MLRGhostEven( c, outers ? MLR_GHOSTS.uneven : Y.uneven );
      const sigma = Math.sqrt( now.C[5*i*(now.m + 1)] );
      if ( outers )
      {
         g.outer = even.c;
         g.uneven = even.uneven;
         g.shaped = true;
      }
      else
      {
         g.inner = even.c;
         g.innerOwn = true;
         g.innerSigma = sigma;
         g.holeMeasured = true;
      }
   } );
   return true;
}

// ----------------------------------------------------------------------------
// The donuts about a star in a master of several patterns
// ----------------------------------------------------------------------------

/*
 * D325 (design 7.53): in a master whose exposures have the pattern in several
 * places, each reflection around the star is as many donuts beside each other
 * as every other reflection is. No single circle has a step then (across the
 * edges of three the best one sees a third of the light), but nearly all about
 * them is known from the pattern: the places and the shares, the hole, the
 * edges; and one of them has the pattern's own size. So whole stacks are
 * fitted, by least squares on cells, beside the star's glow (free from one
 * distance to the next) and a smooth sky, everything less its own wide mean
 * (the nebula's slow part). The own one and one of another size are looked
 * for together: two that overlap hide each other when tried alone. The same
 * donuts turned about the star, where there are none, say how well chance and
 * the nebula fit, and how large a light they make.
 */
var MLR_GHOST_STACK = {
   cell: 0.0195,                 // a cell's side (of the radius)
   from: 0.27,                   // from the star: nearer, its glow is all there is (of the radius)
   reach: 1.9,                   // from the donuts' middle
   ring: 1.12,                   // the ratio of one of the glow's knots to the next
   wide: 0.25,                   // the wide mean's sigma (of the radius)
   rounds: 4,                    // of a fit, cells far off it given up
   turns: [ 60, 90, 120, 150, 180, 210, 240, 270, 300 ], // degrees
   own: [ 0.95, 0.965, 0.98, 0.995, 1.01 ], // the own one's sizes tried (of the radius)
   others: [ 0.5, 1.3, 1.03 ],   // another's
   apart: 0.08,                  // but not as near as this to one there is
   most: 3,                      // stacks about a star
   gain: 4,                      // times the best fit where there is none
   least: 100,                   // and at least this much better (of the chi-square)
   light: 2.5,                   // each one's light, times what is measured where there is none
   weak: 6,                      // under this one is said to be weak
   evaluations: 90,              // of the fit of the shape
   shape: [ 0.015, 0.03, 0.25 ]  // sigma: how far the sizes (their log), the hole, the edges (their log) are held
};

/*
 * image, options: MLRFindStarGhosts()'s, with copies: [ [ x, y (px, from the
 * pattern's middle), share ] ]; given (donuts of another channel): their light
 * alone is measured. Returns the donuts (as there, with copies: [ [ x, y
 * (radii), share ] ], z: the light over the usual one where there is none,
 * nulls: those), an empty list when there is none, null when it cannot be told.
 */
function MLRFindStarStacks( image, options )
{
   const Y = MLR_GHOST_STACK;
   const G = MLR_GHOSTS;
   const star = options.star;
   const RL = options.radius;
   const unit = RL/G.unit;
   const f = Math.max( 1, Math.floor( unit ) );
   const Log = MLROption( options, "log", null ) || (() => {});
   const given = MLROption( options, "given", null );
   const lines = MLRGhostSpikes( MLROption( options, "angles", [] ) );
   const crop = MLRGhostCrop( image, star, (Y.reach + 0.5)*RL, f, Math.max( 1, Math.round( Y.cell*RL/f ) ), MLROption( options, "layer", null ) );
   const cells = (crop !== null) ? MLRGhostGlowCells( crop, star, lines.all, unit ) : null;
   if ( cells === null )
      return null;
   const { w, h, n } = cells;
   const middle = [ star.x + options.toward[0]*RL, star.y + options.toward[1]*RL ];
   // the cells that count
   const on = new Float64Array( w*h );
   const list = [];
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
         if ( cells.use[j*w + i] === 1 && cells.v[j*w + i] === cells.v[j*w + i] &&
              Math.hypot( cells.x[i] - star.x, cells.y[j] - star.y ) > Y.from*RL && Math.hypot( cells.x[i] - middle[0], cells.y[j] - middle[1] ) < Y.reach*RL )
         {
            on[j*w + i] = 1;
            list.push( j*w + i );
         }
   // the glow's and the sky's functions
   const knots = [ Math.log( Y.from*RL ) ];
   while ( knots[knots.length - 1] < Math.log( (Y.reach + 0.5)*RL ) )
      knots.push( knots[knots.length - 1] + Math.log( Y.ring ) );
   const m = 5 + knots.length;
   const count = list.length;
   if ( count < 20*m )
      return null;
   // everything less its own wide mean, over the cells that count
   const sigma = Y.wide*RL/(n*f);
   const share = MLRGhostWideMean( on, w, h, sigma );
   const Less = a =>
   {
      const c = MLRGhostWideMean( a.map( ( v, q ) => (on[q] === 1) ? v : 0 ), w, h, sigma );
      return Float64Array.from( list, q => a[q] - c[q]/share[q] );
   };
   const smooth = [];
   for ( let p = 0; p < m; ++p )
   {
      const a = new Float64Array( w*h );
      for ( const q of list )
      {
         const dx = (cells.x[q % w] - star.x)/RL;
         const dy = (cells.y[Math.floor( q/w )] - star.y)/RL;
         // (the constant is in the glow's functions)
         a[q] = (p === 0) ? dx : (p === 1) ? dy : (p === 2) ? dx*dx : (p === 3) ? dx*dy : (p === 4) ? dy*dy :
                Math.max( 0, 1 - Math.abs( (Math.log( Math.hypot( dx, dy )*RL ) - knots[p - 5])/Math.log( Y.ring ) ) );
      }
      smooth.push( Less( a ) );
   }
   const data = Less( Float64Array.from( cells.v, v => (v === v) ? v : 0 ) );
   const pupil = { hole: MLROption( options, "hole", 0 ), at: MLROption( options, "holeAt", null ) || [ 0, 0 ] };
   const vanes = MLROption( options, "vanes", null ) || { width: 0, depth: 0 };
   const copies = options.copies.map( c => [ c[0]/RL, c[1]/RL, c[2] ] );
   const Donut = ( R, hole, wide ) => ( { x: star.x + options.toward[0]*R, y: star.y + options.toward[1]*R, R,
      w: wide*G.scale*options.fringe*Math.sqrt( R/RL ), shaped: false, hole, hx: pupil.at[0]*R, hy: pupil.at[1]*R, holeWide: 0, holeMeasured: hole > 0, holeZ: 0,
      vaneWidth: vanes.width, vaneDepth: (hole > 0) ? vanes.depth : 0, outer: [ 1, 0, 0, 0, 0 ], inner: [ 1, 0, 0, 0, 0 ], innerOwn: false,
      z: 0, positive: 1, sigma: 0, uneven: 0, nulls: [], holeNulls: [], capped: false, copies } );
   // a stack of light 1, turned about the star by an angle (degrees): even, or
   // (D443) as it is known to fall off (lit)
   const EVEN = { outer: [ 1, 0, 0, 0, 0 ], inner: [ 1, 0, 0, 0, 0 ] };
   const small = { w, h, x0: crop.x0/n, y0: crop.y0/n, f: n*f };
   const Drawn = ( g, angle ) =>
   {
      MLRHeartbeat( "ghosts" );
      const c = Math.cos( angle*Math.PI/180 );
      const s = Math.sin( angle*Math.PI/180 );
      const Turn = ( x, y ) => [ c*x - s*y, s*x + c*y ];
      const [ x, y ] = Turn( g.x - star.x, g.y - star.y );
      const [ hx, hy ] = Turn( g.hx, g.hy );
      const out = new Float64Array( w*h );
      MLRGhostDraw( small, Object.assign( {}, g, { x: star.x + x, y: star.y + y, hx, hy }, (g.lit !== undefined && angle === 0) ? g.lit : EVEN, {
                                                   copies: g.copies.map( q => Turn( q[0], q[1] ).concat( q[2] ) ) } ), lines.vanes, out, 1 );
      return Less( out );
   };
   /*
    * y by the smooth functions and the stacks T, cells far off given up: {
    * light (of each of T), weight, left, size (the noise), cost }.
    */
   const Fit = ( y, T ) =>
   {
      MLRHeartbeat( "ghosts" );
      const all = smooth.concat( T );
      const M = all.length;
      let weight = new Float64Array( count ).fill( 1 );
      let r = null;
      for ( let round = 0; round < Y.rounds; ++round )
      {
         const N = new Float64Array( M*M );
         const b = new Float64Array( M );
         const u = new Float64Array( count );
         let trace = 0;
         for ( let p = 0; p < M; ++p )
         {
            const a = all[p];
            for ( let k = 0; k < count; ++k )
               u[k] = weight[k]*a[k];
            for ( let q = 0; q <= p; ++q )
               N[p*M + q] = N[q*M + p] = MLRGhostDot( u, all[q] );
            b[p] = MLRGhostDot( u, y );
            trace += N[p*M + p];
         }
         for ( let p = 0; p < M; ++p )
            N[p*M + p] += 1e-10*N[p*M + p] + 1e-14*trace;
         const L = MLRCholesky( N, M );
         if ( L === null )
            return null;
         const c = MLRCholeskySolve( L, M, b );
         const left = Float64Array.from( y );
         for ( let p = 0; p < M; ++p )
            for ( let k = 0; k < count; ++k )
               left[k] -= c[p]*all[p][k];
         const size = 1.4826*MLRMedian( left.map( Math.abs ) );
         if ( !(size > 0) )
            return null;
         let cost = 0;
         weight = new Float64Array( count );
         for ( let k = 0; k < count; ++k )
         {
            const z = left[k]/size;
            weight[k] = 1/(1 + Math.pow( z/3, 4 ));
            cost += Math.min( z*z, 9 );
         }
         r = { light: Array.from( c ).slice( smooth.length ), weight, left, size, cost: cost*size*size };
      }
      return r;
   };
   // what stacks add to the smooth functions and those there are: their parts beside these
   const Beside = ( now, there ) =>
   {
      const Q = MLRGhostFrame( smooth.concat( there ), now.weight.map( Math.sqrt ) );
      return T =>
      {
         const v = T.map( ( e, k ) => e*Math.sqrt( now.weight[k] )/now.size );
         MLRGhostOff( Q, v );
         return v;
      };
   };
   // the best of one stack, or of two, whose light is above 0: { gain (of the chi-square), at: their numbers }
   const Best = ( y, firsts, seconds ) =>
   {
      let best = { gain: 0, at: [] };
      const Take = ( gain, at ) =>
      {
         if ( gain > best.gain )
            best = { gain, at };
      };
      firsts.forEach( ( a, i ) =>
      {
         const aa = MLRGhostDot( a, a );
         const ay = MLRGhostDot( a, y );
         if ( ay > 0 )
            Take( ay*ay/aa, [ i ] );
         seconds.forEach( ( b, j ) =>
         {
            const bb = MLRGhostDot( b, b );
            const by = MLRGhostDot( b, y );
            const ab = MLRGhostDot( a, b );
            const det = aa*bb - ab*ab;
            const p = (ay*bb - by*ab)/det;
            const q = (by*aa - ay*ab)/det;
            if ( p > 0 && q > 0 )
               Take( p*ay + q*by, [ i, j ] );
         } );
      } );
      return best;
   };
   // the light of stacks and what is measured for each where there is none
   const Measured = donuts =>
   {
      const T = donuts.map( g => Drawn( g, 0 ) );
      const r = Fit( data, T );
      if ( r === null )
         return false;
      const y = Float64Array.from( data, ( v, k ) => v - T.reduce( ( s, t, i ) => s + r.light[i]*t[k], 0 ) );
      donuts.forEach( ( g, i ) =>
      {
         g.outer[0] = g.inner[0] = r.light[i];
         g.nulls = [];
      } );
      for ( const a of Y.turns )
      {
         const q = Fit( y, donuts.map( g => Drawn( g, a ) ) );
         if ( q !== null )
            donuts.forEach( ( g, i ) => g.nulls.push( q.light[i] ) );
      }
      for ( const g of donuts )
      {
         g.sigma = Math.sqrt( g.nulls.reduce( ( s, v ) => s + v*v, 0 )/Math.max( 1, g.nulls.length ) );
         g.z = (g.sigma > 0) ? g.outer[0]/g.sigma : 0;
      }
      return true;
   };
   const Text = g => g.R.toFixed( 0 ) + " px, light " + (1e6*g.outer[0]).toFixed( 1 ) + " (where there is none " + (1e6*g.sigma).toFixed( 1 ) + ": " + g.z.toFixed( 1 ) + " times)";
   if ( given !== null )
   {
      const own = given.map( g => Object.assign( {}, g, { outer: [ 1, 0, 0, 0, 0 ], inner: [ 1, 0, 0, 0, 0 ] } ) );
      return Measured( own ) ? own : null;
   }
   const owns = Y.own.map( v => Donut( v*RL, pupil.hole, 1 ) );
   const others = [];
   for ( let v = Y.others[0]; v <= Y.others[1]; v *= Y.others[2] )
      if ( Math.abs( Math.log( v ) ) >= Y.apart )
         others.push( Donut( v*RL, pupil.hole, 1 ) );
   const drawn = new Map();
   const Of = ( g, angle ) =>
   {
      const key = g.R + " " + angle;
      if ( !drawn.has( key ) )
         drawn.set( key, Drawn( g, angle ) );
      return drawn.get( key );
   };
   let donuts = [];
   let chance = 0;
   for ( let turn = 0; turn < Y.most; ++turn )
   {
      const first = donuts.length === 0;
      const there = donuts.map( g => Of( g, 0 ) );
      const free = first ? owns : others.filter( g => !donuts.some( d => Math.abs( Math.log( g.R/d.R ) ) < Y.apart ) );
      let now = Fit( data, there );
      let best = null;
      let chosen = donuts;
      // twice: what counts is told better with the donuts in
      for ( let pass = 0; now !== null && pass < 2; ++pass )
      {
         const Part = Beside( now, there );
         const y = Part( data );
         best = Best( y, free.map( g => Part( Of( g, 0 ) ) ), first ? others.map( g => Part( Of( g, 0 ) ) ) : [] );
         if ( best.at.length === 0 )
            break;
         chosen = donuts.concat( best.at.map( ( v, k ) => (k === 0) ? free[v] : others[v] ) );
         now = Fit( data, chosen.map( g => Of( g, 0 ) ) );
      }
      if ( now === null || best === null || best.at.length === 0 )
         break;
      // the same where there is none
      const less = Float64Array.from( data, ( v, k ) => v - chosen.reduce( ( s, g, i ) => s + now.light[i]*Of( g, 0 )[k], 0 ) );
      const Part = Beside( now, [] );
      const y = Part( less );
      let largest = 0;
      for ( const a of Y.turns )
         largest = Math.max( largest, Best( y, free.map( g => Part( Of( g, a ) ) ), first ? others.map( g => Part( Of( g, a ) ) ) : [] ).gain );
      const found = chosen.slice( donuts.length );
      Log( "ghosts: stacks of " + copies.length + ", " + found.map( g => g.R.toFixed( 0 ) ).join( " and " ) + " px: better by " + best.gain.toFixed( 0 ) +
           ", where there is none by " + largest.toFixed( 0 ) + " at most" );
      if ( best.gain < Math.max( Y.least, Y.gain*largest ) )
         break;
      const more = chosen.map( g => Object.assign( {}, g, { outer: g.outer.slice(), inner: g.inner.slice() } ) );
      if ( !Measured( more ) )
         break;
      Log( "ghosts:    " + more.map( Text ).join( "; " ) );
      if ( more.some( g => g.z < Y.light ) )
         break;
      donuts = more;
      chance = Math.max( chance, largest );
   }
   if ( donuts.length === 0 )
      return donuts;
   /*
    * Their sizes, the hole and how soft the edges are (one pupil: the same for
    * all), each held near what is known. The nebula makes the chi-square say
    * more than it knows: what it gives by chance counts as 3 sigma.
    */
   const [ held, holeHeld, wideHeld ] = Y.shape;
   const now = Fit( data, donuts.map( g => Drawn( g, 0 ) ) );
   const Part = Beside( now, [] );
   const y = Part( data );
   const With = p => donuts.map( ( g, i ) => Donut( g.R*Math.exp( held*p[i + 2] ), Math.max( 0, pupil.hole + ((pupil.hole > 0) ? holeHeld*p[0] : 0) ), Math.exp( wideHeld*p[1] ) ) );
   const Cost = p =>
   {
      const T = With( p ).map( g => Part( Drawn( g, 0 ) ) );
      const N = new Float64Array( T.length*T.length );
      const b = T.map( t => MLRGhostDot( t, y ) );
      T.forEach( ( t, i ) => T.forEach( ( u, j ) => { N[i*T.length + j] = MLRGhostDot( t, u ); } ) );
      const L = MLRCholesky( N, T.length );
      if ( L === null )
         return Infinity;
      const c = MLRCholeskySolve( L, T.length, b );
      const gain = b.reduce( ( s, v, i ) => s + v*c[i], 0 );
      return -gain*9/Math.max( chance, Y.least ) + p.reduce( ( s, v ) => s + v*v, 0 );
   };
   const start = new Array( donuts.length + 2 ).fill( 0 );
   const q = MLRNelderMeadMinimize( Cost, start, { step: start.map( () => 0.7 ), maxEvaluations: Y.evaluations, xTolerance: 0.05, fTolerance: 0.05 } );
   const shaped = With( q.x );
   if ( Measured( shaped ) && shaped.every( g => g.z >= Y.light ) )
   {
      donuts = shaped;
      Log( "ghosts:    hole " + shaped[0].hole.toFixed( 3 ) + ", fringes " + shaped[0].w.toFixed( 1 ) + " px, " + q.evaluations + " tries: " + shaped.map( Text ).join( "; " ) );
   }
   // the first is the pattern's own zero order
   donuts[0].own = true;
   return donuts;
}

/*
 * The light of those stacks in another channel (image): [ { amount (0 when it is
 * no more than chance), donut: null } ], as MLRStarGhostAmounts() has it.
 */
function MLRStarStackAmounts( image, donuts, options )
{
   const own = MLRFindStarStacks( image, Object.assign( {}, options, { given: donuts, log: null } ) );
   return donuts.map( ( g, k ) => ( { amount: (own !== null && own[k].z >= MLR_GHOST_STACK.light) ? own[k].outer[0] : 0, donut: null } ) );
}

function MLRGhostDot( a, b )
{
   let s = 0;
   for ( let k = 0; k < a.length; ++k )
      s += a[k]*b[k];
   return s;
}

/*
 * a (w x h), each value the Gaussian mean of those about it (sigma in cells; 0
 * outside).
 */
function MLRGhostWideMean( a, w, h, sigma )
{
   const m = Math.ceil( 3*sigma );
   const g = Float64Array.from( { length: 2*m + 1 }, ( v, k ) => Math.exp( -(k - m)*(k - m)/(2*sigma*sigma) ) );
   const sum = g.reduce( ( s, v ) => s + v, 0 );
   const Along = ( from, n, step, lines, next ) =>
   {
      const to = new Float64Array( w*h );
      for ( let l = 0; l < lines; ++l )
         for ( let i = 0; i < n; ++i )
         {
            let s = 0;
            const k1 = Math.min( n - 1, i + m );
            for ( let k = Math.max( 0, i - m ); k <= k1; ++k )
               s += g[k - i + m]*from[l*next + k*step];
            to[l*next + i*step] = s/sum;
         }
      return to;
   };
   return Along( Along( a, w, 1, h, w ), h, w, w, 1 );
}

// ----------------------------------------------------------------------------
// The search
// ----------------------------------------------------------------------------

/*
 * A place where no donut lies, for the same measurement: the offset toward
 * (radii) turned about the star by k + 1 quarters; about a star near the axis,
 * where that would be the donut's own place, as far off it (MLR_GHOSTS.elsewhere)
 * in that direction.
 */
function MLRGhostElsewhere( toward, k )
{
   const [ x, y ] = toward;
   const u = [ [ -y, x ], [ -x, -y ], [ y, -x ] ][k];
   const far = MLR_GHOSTS.elsewhere;
   if ( Math.hypot( u[0] - x, u[1] - y ) >= far )
      return u;
   const t = Math.atan2( y, x ) + (k + 1)*Math.PI/2;
   return [ x + far*Math.cos( t ), y + far*Math.sin( t ) ];
}

/*
 * The donuts about a star (the file header). image: { data (a channel), width,
 * height }. options:
 *
 *    star        { x, y }
 *    radius      a reflection's of the pattern (px)
 *    fringe      the pattern's fringes' scale (px; D310)
 *    toward      [ x, y ]: where a donut's middle lies from the star, radii
 *    angles      of the vanes (degrees; the star's spikes lie across them)
 *    hole        the telescope's hole, of its radius (0: a refractor)
 *    holeAt      [ x, y ]: its middle from the pupil's, radii
 *    vanes       { width (half of a vane's, radii), depth }
 *    known       sizes that are expected besides the pattern's (px)
 *    seeds       (D326) edges that are known to lie elsewhere: [ { x, y, R } ], or none
 *    layer       layer( tile ): what of the pattern lies there, or null
 *    log         log( text ), or null
 *
 * Returns { donuts: [ { x, y, R (its shadow line), w (its fringes' scale),
 * shaped (w was measured), hole, hx, hy, holeWide (its edge's softness, px; 0:
 * as the outer edge's), holeMeasured, holeZ, vaneWidth,
 * vaneDepth, outer, inner: [ mean, cos, sin, cos 2, sin 2 ] (the light at its
 * edge and at its hole's), toward (D326: its own, or null), z, positive, sigma, uneven, nulls (what is measured
 * where there is none), capped (w ran to its limit) } ], toward, scatter,
 * rings } or null when the star lies too near the frame's edge.
 */
function MLRFindStarGhosts( image, options )
{
   const G = MLR_GHOSTS;
   const star = options.star;
   const RL = options.radius;
   const Log = MLROption( options, "log", null ) || (() => {});
   const unit = RL/G.unit;
   const f = Math.max( 1, Math.floor( unit ) );
   const lines = MLRGhostSpikes( MLROption( options, "angles", [] ) );
   const spikes = lines.all;
   const pupil = { hole: MLROption( options, "hole", 0 ), at: MLROption( options, "holeAt", null ) || [ 0, 0 ] };
   const ratio = pupil.hole;
   const vanes = MLROption( options, "vanes", null ) || { width: 0, depth: 0 };
   const expected = R => options.fringe*Math.sqrt( R/RL );
   const crop = MLRGhostCrop( image, star, (G.glowTo + 100)*unit, f, Math.max( 1, Math.round( G.glowCell*unit/f ) ),
                              MLROption( options, "layer", null ) );
   if ( crop === null )
      return null;
   const cells = MLRGhostGlowCells( crop, star, spikes, unit );
   if ( cells === null )
      return null;
   const n = crop.a.length;
   const layer = new Float32Array( n );
   const donuts = [];
   let toward = options.toward.slice();
   const view = { crop, a: new Float32Array( n ), star, spikes, unit, rings: 0, arcsOf: G.arcs };
   const rest = new Float32Array( n );
   let glow = null;
   const Glow = () =>
   {
      for ( let q = 0; q < n; ++q )
         rest[q] = crop.a[q] - layer[q];
      glow = MLRGhostGlow( rest, crop, cells, star, unit );
      return glow !== null;
   };
   // the image less the glow and the donuts, but for the one given
   const Less = without =>
   {
      if ( without !== null )
         MLRGhostDraw( crop, without, lines.vanes, layer, -1 );
      for ( let q = 0; q < n; ++q )
         view.a[q] = crop.a[q] - glow[q] - layer[q];
   };
   if ( !Glow() )
      return null;
   const sizes = [];
   for ( let R = G.sizes[0]*RL; R <= G.sizes[1]*RL; R *= G.sizes[2] )
      sizes.push( R );
   // the sizes are tried on samples twice as wide
   const half = { crop: { a: null, w: crop.w >> 1, h: crop.h >> 1, x0: crop.x0/2, y0: crop.y0/2, f: 2*f }, a: null, star, spikes, unit, rings: 0, arcsOf: G.arcs };
   const Halve = () =>
   {
      const c = half.crop;
      half.a = c.a = new Float32Array( c.w*c.h );
      for ( let j = 0; j < c.h; ++j )
         for ( let i = 0; i < c.w; ++i )
         {
            const q = 2*j*crop.w + 2*i;
            c.a[j*c.w + i] = 0.25*(view.a[q] + view.a[q + 1] + view.a[q + crop.w] + view.a[q + crop.w + 1]);
         }
   };
   const Step = ( R, u ) =>
   {
      MLRHeartbeat( "ghosts" );
      const w = expected( R );
      const ring = MLRGhostRing( half, star.x + u[0]*R, star.y + u[1]*R, R, MLRGhostBand( R, w, unit, false ) );
      return MLRGhostPooled( MLRGhostSteps( ring, () => R, w, -1 ) );
   };
   // the donut that says best where the holes are, if better than g does
   const Known = g => donuts.filter( q => q !== g && q.holeMeasured && !(g.holeMeasured && g.holeZ >= q.holeZ) )
                            .reduce( ( s, q ) => (s === null || q.holeZ > s.holeZ) ? q : s, null );
   const Donut = ( x, y, R, own ) => ( { x, y, R, w: G.scale*expected( R ), shaped: false, toward: own,
                                         hole: 0, hx: 0, hy: 0, holeWide: 0, holeMeasured: false, holeZ: 0, vaneWidth: vanes.width, vaneDepth: (ratio > 0) ? vanes.depth : 0,
                                         outer: null, inner: null, innerOwn: false, z: 0, positive: 0, sigma: 0, uneven: 0, nulls: [], holeNulls: [], capped: false } );
   const Take = g =>
   {
      if ( ratio > 0 )
      {
         MLRGhostHole( view, g, Known( g ), pupil );
         MLRGhostMeasure( view, g );
      }
      donuts.push( g );
      MLRGhostDraw( crop, g, lines.vanes, layer, 1 );
      Log( "ghosts: " + MLRGhostText( g, star ) );
   };
   // D326 (design 7.54): a reflection from another surface can lie off the
   // line on which the sizes are tried: those that are known, where they are
   for ( const s of MLROption( options, "seeds", [] ) )
   {
      const own = [ (s.x - star.x)/s.R, (s.y - star.y)/s.R ];
      if ( Math.hypot( own[0] - toward[0], own[1] - toward[1] ) <= G.off || s.R < G.sizes[0]*RL || s.R > G.sizes[1]*RL )
         continue;
      Less( null );
      const g = Donut( s.x, s.y, s.R, own );
      if ( MLRGhostGeometry( view, g, own, expected ) && g.z >= G.take[0] && g.positive >= G.take[3] && g.uneven <= G.unevenRefused )
         Take( g );
      else
         Log( "ghosts: " + s.R.toFixed( 0 ) + " px, off the line, not taken: z " + g.z.toFixed( 1 ) + ", " + (100*g.positive).toFixed( 0 ) + " % of the arcs" );
   }
   const wanted = [ RL ].concat( MLROption( options, "known", [] ) );
   const barred = [];
   let scan = null;
   let scatter = 0;
   let largest = 0;
   const Sizes = () =>
   {
      for ( let tries = 0; donuts.length < G.most && tries < 3*G.most; ++tries )
      {
         if ( scan === null )
         {
            Less( null );
            Halve();
            scan = sizes.map( R => Object.assign( Step( R, toward ), { R } ) );
            const none = sizes.filter( ( R, k ) => k % 2 === 0 ).map( R => Step( R, MLRGhostElsewhere( toward, 1 ) ).z );
            const middle = MLRMedian( none );
            scatter = 1.4826*MLRMedian( none.map( z => Math.abs( z - middle ) ) );
            largest = Math.max( ...none );
         }
         // (D321) nor one as near as that to a donut taken: a smeared edge leaves a second step beside the first
         const open = scan.filter( q => !barred.some( b => b.live && Math.abs( Math.log( q.R/b.R ) ) < G.apart ) &&
                                        !donuts.some( g => Math.abs( Math.log( q.R/g.R ) ) < G.apart ) );
         if ( open.length === 0 )
            break;
         // the strongest of those that pass, by the thresholds of their size
         const Near = R => wanted.some( v => Math.abs( Math.log( R/v ) ) < G.near );
         const Passes = q =>
         {
            const t = Near( q.R ) ? G.takeNear : G.take;
            return q.z >= Math.max( t[0], t[1]*scatter, t[2]*largest ) && q.positive >= t[3];
         };
         const best = open.reduce( ( s, q ) => (q.z > s.z) ? q : s );
         const passing = open.filter( Passes );
         Log( "ghosts: best size " + best.R.toFixed( 0 ) + " px, z " + best.z.toFixed( 1 ) + ", " + (100*best.positive).toFixed( 0 ) +
              " % of the arcs; where there is none: scatter " + scatter.toFixed( 2 ) + ", largest " + largest.toFixed( 1 ) );
         if ( passing.length === 0 )
            break;
         const at = passing.reduce( ( s, q ) => (q.z > s.z) ? q : s );
         const R0 = at.R;
         const near = Near( R0 );
         const g = Donut( star.x + toward[0]*R0, star.y + toward[1]*R0, R0, null );
         const brightest = donuts.reduce( ( s, q ) => Math.max( s, q.outer[0] ), 0 );
         const why = !MLRGhostGeometry( view, g, toward, expected ) ? "no light" :
                     (g.outer[0] < G.beside*brightest) ? "only what the fit of a brighter one left" :
                     ((g.uneven > G.unevenRefused && !near) ? "lit unevenly (" + g.uneven.toFixed( 2 ) + " of the mean)" :
                     ((g.z < G.keep[0] || g.positive < G.keep[1]) ? "z " + g.z.toFixed( 1 ) + ", " + (100*g.positive).toFixed( 0 ) + " % of the arcs, once fitted" : ""));
         if ( why !== "" )
         {
            Log( "ghosts: " + R0.toFixed( 0 ) + " px not taken: " + why );
            const b = barred.find( q => Math.abs( Math.log( q.R/R0 ) ) < G.apart );
            if ( b !== undefined )
            {
               b.live = true;
               ++b.count;
            }
            else
               barred.push( { R: R0, count: 1, live: true } );
            continue;
         }
         if ( donuts.every( q => q.toward !== null ) && g.z > G.turns )
            toward = [ (g.x - star.x)/g.R, (g.y - star.y)/g.R ];
         Take( g );
         scan = null;
         // a size refused gets one more chance: the one taken may have been in its way
         for ( const b of barred )
            b.live = b.count >= 2;
      }
   };
   Sizes();
   // D355 (design 7.67): none on the line from the star through the place that
   // the pattern gives. Over nebula the pattern's middle can be off by more
   // than a donut may lie from its place: its own size is looked for around it
   if ( donuts.length === 0 && MLROption( options, "around", true ) )
   {
      const Fitted = u =>
      {
         let best = null;
         for ( const R of sizes.filter( q => Math.abs( Math.log( q/RL ) ) < G.around[2] ) )
            for ( let k = 0; k < G.around[1]; ++k )
            {
               const t = 2*Math.PI*k/G.around[1];
               const at = [ u[0] + G.around[0]*Math.cos( t ), u[1] + G.around[0]*Math.sin( t ) ];
               const q = Object.assign( Step( R, at ), { R, at } );
               if ( best === null || q.z > best.z )
                  best = q;
            }
         const g = Donut( star.x + best.at[0]*best.R, star.y + best.at[1]*best.R, best.R, null );
         return (MLRGhostGeometry( view, g, best.at, expected ) && g.uneven <= G.unevenRefused && g.positive >= G.keep[1]) ? g : null;
      };
      Less( null );
      Halve();
      const g = Fitted( toward );
      const none = [ 0, 1, 2 ].map( k => Fitted( MLRGhostElsewhere( toward, k ) ) ).reduce( ( z, q ) => (q !== null) ? Math.max( z, q.z ) : z, 0 );
      const taken = g !== null && g.z >= Math.max( G.takeAround[0], G.takeAround[1]*none ) && g.positive >= G.takeAround[2];
      Log( "ghosts: around the expected place: " + ((g !== null) ? MLRGhostText( g, star ) : "none") + "; where there is none: z " + none.toFixed( 1 ) + (taken ? "" : ": not taken") );
      if ( taken )
      {
         toward = [ (g.x - star.x)/g.R, (g.y - star.y)/g.R ];
         Take( g );
         scan = null;
         barred.length = 0;
         Sizes();
      }
   }
   let rounds = G.rounds;
   for ( let round = 0; donuts.length > 0 && round < rounds; ++round )
   {
      if ( !Glow() )
         break;
      // where they lie from the star, all together
      let sum = 0;
      const mean = [ 0, 0 ];
      const lined = donuts.filter( g => g.toward === null );
      for ( const g of lined )
      {
         sum += g.z*g.z;
         mean[0] += g.z*g.z*(g.x - star.x)/g.R;
         mean[1] += g.z*g.z*(g.y - star.y)/g.R;
      }
      if ( lined.some( g => g.z > G.turns ) )
         toward = mean.map( v => v/sum );
      for ( const g of donuts.slice() )
      {
         Less( g );
         if ( round < rounds - 1 )
         {
            MLRGhostGeometry( view, g, g.toward || toward, expected );
            if ( ratio > 0 )
               MLRGhostHole( view, g, Known( g ), pupil );
         }
         // (D321) one that does not hold beside the others is none; the others are fitted again without it
         if ( !MLRGhostMeasure( view, g ) || g.z < G.keep[0] || g.positive < G.keep[1] )
         {
            Log( "ghosts: " + g.R.toFixed( 0 ) + " px dropped: z " + g.z.toFixed( 1 ) + " beside the others" );
            donuts.splice( donuts.indexOf( g ), 1 );
            rounds = Math.max( rounds, round + 3 );
            continue;
         }
         MLRGhostDraw( crop, g, lines.vanes, layer, 1 );
      }
   }
   // all edges at once, along the star's rays
   for ( let round = 0; round < ((donuts.length > 0) ? G.together : 0); ++round )
   {
      const at = { hole: pupil.hole, at: pupil.at };
      for ( const g of donuts )
         if ( !(g.holeWide > 0) )
            g.holeWide = MLR_GHOSTS_BLUR*g.w;
      const done = [ (ratio > 0) && MLRGhostTogether( crop, star, donuts, false, lines.vanes, spikes, unit, toward, at, expected ),
                     MLRGhostTogether( crop, star, donuts, true, lines.vanes, spikes, unit, toward, at, expected ) ];
      Log( "ghosts: all together " + (round + 1) + ", " + (done[0] ? "holes" : "holes not") + ", " + (done[1] ? "outer edges" : "outer edges not") );
      for ( const g of donuts )
         Log( "ghosts:    " + MLRGhostText( g, star ) );
      if ( !done[0] && !done[1] )
         break;
   }
   layer.fill( 0 );
   for ( const g of donuts )
      MLRGhostDraw( crop, g, lines.vanes, layer, 1 );
   Glow();
   // the same where there is none
   Less( null );
   for ( const g of donuts )
   {
      const Turned = ( x, y, k ) =>
      {
         const u = MLRGhostElsewhere( [ (x - star.x)/g.R, (y - star.y)/g.R ], k );
         return [ star.x + u[0]*g.R, star.y + u[1]*g.R ];
      };
      for ( let k = 0; k < 3; ++k )
      {
         const at = Turned( g.x, g.y, k );
         const ring = MLRGhostRing( view, at[0], at[1], g.R, G.wide*MLRGhostBand( g.R, g.w, unit, false ) );
         const l = MLRGhostLight( MLRGhostSteps( ring, () => g.R, g.w, -1 ), 0.3 );
         if ( l !== null )
            g.nulls.push( l.c[0] );
         if ( g.innerOwn )
         {
            const h = Turned( g.x + g.hx, g.y + g.hy, k );
            const q = MLRGhostHoleLight( view, g, h[0], h[1] );
            if ( q !== null )
               g.holeNulls.push( q.c[0] );
         }
      }
   }
   for ( const g of donuts )
   {
      // close to the star the glow reads as a little light at a hole's edge
      if ( g.innerOwn && !(g.innerSigma > 0) && g.holeNulls.length > 0 )
      {
         const c = g.inner.slice();
         c[0] -= Math.max( 0, MLRMedian( g.holeNulls ) );
         const k = Math.min( 1, G.holeLight[2]*g.outer[0]/Math.max( c[0], 1e-30 ) );
         g.inner = (c[0] > g.outer[0]) ? MLRGhostEven( c.map( v => k*v ), G.uneven ).c : g.outer;
      }
      g.capped = g.shaped && g.w >= 0.99*G.scales[1]*expected( g.R );
      Log( "ghosts: " + MLRGhostText( g, star ) + "; where there is none " + g.nulls.map( v => v.toExponential( 1 ) ).join( ", " ) );
   }
   return { donuts, toward, scatter, rings: view.rings };
}

/*
 * The sizes (px, from and to) that are looked for with a pattern whose
 * reflections have the radius.
 */
function MLRStarGhostSizes( radius )
{
   return [ 0, 1 ].map( k => Number( (MLR_GHOSTS.sizes[k]*radius).toFixed( 1 ) ) );
}

/*
 * The donuts of MLRFindStarGhosts() in another channel (image): [ { amount (the
 * light at its edge, 0 under 3 of its errors), donut (D322: as this channel has
 * it, where it shows its place, size and light by itself: a lens brings the
 * colours to a focus at slightly different places, and the reflections' sizes
 * differ with it; or null: as in the first channel) } ]. options: as there.
 */
function MLRStarGhostAmounts( image, donuts, options )
{
   const G = MLR_GHOSTS;
   const star = options.star;
   const unit = options.radius/G.unit;
   const f = Math.max( 1, Math.floor( unit ) );
   const spikes = MLRGhostSpikes( MLROption( options, "angles", [] ) );
   const none = donuts.map( () => ( { amount: 0, donut: null } ) );
   const expected = R => options.fringe*Math.sqrt( R/options.radius );
   const crop = MLRGhostCrop( image, star, (G.glowTo + 100)*unit, f, Math.max( 1, Math.round( G.glowCell*unit/f ) ), MLROption( options, "layer", null ) );
   const cells = (crop !== null) ? MLRGhostGlowCells( crop, star, spikes.all, unit ) : null;
   if ( cells === null )
      return none;
   const n = crop.a.length;
   const layer = new Float32Array( n );
   const view = { crop, a: new Float32Array( n ), star, spikes: spikes.all, unit, rings: 0, arcsOf: G.arcs };
   const own = donuts.map( g => Object.assign( {}, g, { outer: [ 0, 0, 0, 0, 0 ], inner: [ 0, 0, 0, 0, 0 ], holeMeasured: false, z: 0, free: false } ) );
   for ( let round = 0; round < G.rounds; ++round )
   {
      const glow = MLRGhostGlow( crop.a.map( ( v, q ) => v - layer[q] ), crop, cells, star, unit );
      if ( glow === null )
         return none;
      for ( const g of own )
      {
         if ( g.z > 0 )
            MLRGhostDraw( crop, g, spikes.vanes, layer, -1 );
         for ( let q = 0; q < n; ++q )
            view.a[q] = crop.a[q] - glow[q] - layer[q];
         const k = donuts[own.indexOf( g )];
         if ( round === 1 )
            MLRGhostOwnSize( view, g, k, expected );
         else if ( g.free )
            MLRGhostGeometry( view, g, [ (g.x - star.x)/g.R, (g.y - star.y)/g.R ], expected );
         if ( !MLRGhostMeasure( view, g ) || !(g.z > 3) )
         {
            g.z = 0;
            continue;
         }
         // the light round it as the first channel has it, but for one with a size of its own
         if ( g.free )
            g.inner = g.outer.map( ( v, i ) => (i === 0) ? v*k.inner[0]/k.outer[0] : v );
         else
         {
            g.inner = k.inner.map( v => v*g.outer[0]/k.outer[0] );
            g.outer = k.outer.map( v => v*g.outer[0]/k.outer[0] );
         }
         MLRGhostDraw( crop, g, spikes.vanes, layer, 1 );
      }
   }
   return own.map( g => ( { amount: (g.z > 3) ? g.outer[0] : 0, donut: (g.z > 3 && g.free) ? g : null } ) );
}

/*
 * D322: whether donut g (as the first channel has it, k) has another size on
 * view: the sizes near it are tried, all in the same direction from the star;
 * the best one is fitted and taken (g.free) when it is clearly the better.
 */
function MLRGhostOwnSize( view, g, k, expected )
{
   const [ far, step, gain ] = MLR_GHOSTS.channel;
   const star = view.star;
   const At = share =>
   {
      const R = share*k.R;
      const w = k.w*Math.sqrt( share );
      const ring = MLRGhostRing( view, star.x + (k.x - star.x)*share, star.y + (k.y - star.y)*share, R, MLRGhostBand( R, w, view.unit, false ) );
      return { share, z: MLRGhostPooled( MLRGhostSteps( ring, () => R, w, -1 ) ).z };
   };
   let best = null;
   for ( let i = -Math.round( far/step ); i <= Math.round( far/step ); ++i )
   {
      const q = At( 1 + i*step );
      if ( best === null || q.z > best.z )
         best = q;
   }
   if ( !(best.z >= MLR_GHOSTS.turns) )
      return;
   const as = Object.assign( {}, g );
   const there = Object.assign( {}, g, { x: star.x + (k.x - star.x)*best.share, y: star.y + (k.y - star.y)*best.share, R: best.share*k.R, shaped: false } );
   if ( !MLRGhostGeometry( view, there, [ (k.x - star.x)/k.R, (k.y - star.y)/k.R ], expected ) ||
        (MLRGhostMeasure( view, as ) && !(there.z*there.z > as.z*as.z + gain)) )
      return;
   Object.assign( g, there, { free: true } );
}

/*
 * The star's spikes and the vanes' shadows as directions [ cos, sin ], from
 * the vanes' angles (degrees): a spike lies across its vane; both are left out
 * where edges are measured (all; for a cross of vanes the same two lines).
 */
function MLRGhostSpikes( angles )
{
   const Lines = list => list.map( a => [ Math.cos( a*Math.PI/180 ), Math.sin( a*Math.PI/180 ) ] );
   const all = angles.slice();
   for ( const a of angles )
      if ( !all.some( b => Math.abs( (((a + 90 - b) % 180) + 270) % 180 - 90 ) < 2 ) )
         all.push( a + 90 );
   return { vanes: Lines( angles ), all: Lines( all ) };
}

/*
 * A donut of MLRFindStarGhosts() as an entry of a stack's edges.ghosts
 * (MLRNewGhostDonut()). seen: per channel MLRStarGhostAmounts()'s; pupil:
 * MLREdgesAround()'s.
 */
function MLRStarGhostEntry( g, seen, pupil )
{
   const amounts = seen.map( s => s.amount );
   const R = g.R;
   const Round = ( v, d ) => Number( v.toFixed( d ) );
   const width = Round( Math.min( MLR_GHOSTS_BLUR*g.w/R, MLR_STACK_OUTER[1][1] ), 5 );
   // the light at the circles where a donut's is given: linear between its
   // hole's edge and its own
   const Light = q => MLR_STACK_LIGHT_KNOTS.reduce( ( list, rho ) => list.concat( q.outer.map( ( v, k ) =>
   {
      const t = (rho - q.hole)/(1 - q.hole);
      return Round( (t*v + (1 - t)*q.inner[k])/q.outer[0], 4 );
   } ), [ 0, 0 ] ), [] );
   const d = { at: [ Round( g.x, 2 ), Round( g.y, 2 ) ], R: Round( R, 3 ), outer: [ 1, width ],
               hole: (g.hole > 0) ? [ Round( g.hole, 4 ), (g.holeWide > 0) ? Round( Math.min( g.holeWide/R, 1 ), 5 ) : width, Round( g.hx/R, 4 ), Round( g.hy/R, 4 ) ] : [ 0, 0, 0, 0 ],
               fringe: Round( Math.min( g.w/R, MLR_STACK_FRINGE_MOST ), 5 ),
               light: Light( g ),
               amounts: amounts.map( a => Number( a.toPrecision( 8 ) ) ),
               // how far off the brightness may be: its own error, or what is read where there is none
               sigma: Number( Math.max( g.sigma, 1.4826*MLRMedian( g.nulls.map( Math.abs ).concat( (g.nulls.length > 0) ? [] : [ 0 ] ) ) ).toPrecision( 4 ) ) };
   if ( seen.some( s => s.donut !== null ) )
      d.channels = seen.map( s => (s.donut === null) ? null :
         { at: [ Round( s.donut.x, 2 ), Round( s.donut.y, 2 ) ], R: Round( s.donut.R, 3 ),
           outer: [ 1, Round( Math.min( MLR_GHOSTS_BLUR*s.donut.w/s.donut.R, MLR_STACK_OUTER[1][1] ), 5 ) ],
           fringe: Round( Math.min( s.donut.w/s.donut.R, MLR_STACK_FRINGE_MOST ), 5 ), light: Light( s.donut ) } );
   if ( g.hole > 0 && pupil.angles.length > 0 && g.vaneDepth > 0 )
      d.vanes = { x: d.hole[2], y: d.hole[3], width: Round( g.vaneWidth, 4 ), depth: Round( g.vaneDepth, 3 ), blur: 0, measured: true, angles: Array.from( pupil.angles ) };
   const stacked = g.copies !== undefined && g.copies !== null;
   if ( stacked )
      d.copies = g.copies.map( c => [ Round( c[0], 5 ), Round( c[1], 5 ), Round( c[2], 4 ) ] );
   if ( stacked ? g.own === true : Math.abs( R/pupil.radius - 1 ) < MLR_GHOSTS.near )
      d.own = true;
   if ( g.z < (stacked ? MLR_GHOST_STACK.weak : MLR_GHOSTS.weak) || g.capped )
      d.weak = true;
   return d;
}

/*
 * A donut in words, for the log.
 */
function MLRGhostText( g, star )
{
   return "R " + g.R.toFixed( 1 ) + " px at (" + (g.x - star.x).toFixed( 1 ) + ", " + (g.y - star.y).toFixed( 1 ) + ") from the star, fringes " +
          g.w.toFixed( 1 ) + (g.shaped ? "" : " (expected)") + ", z " + g.z.toFixed( 1 ) + ", " + (100*g.positive).toFixed( 0 ) + " % of the arcs, light " +
          g.outer.map( v => (1e6*v).toFixed( 1 ) ).join( " " ) + ((g.hole > 0) ? "; hole " + g.hole.toFixed( 3 ) +
          (g.holeMeasured ? " (z " + g.holeZ.toFixed( 1 ) + ")" : " (not measured)") + " at (" + g.hx.toFixed( 1 ) + ", " + g.hy.toFixed( 1 ) + "), light " +
          g.inner.map( v => (1e6*v).toFixed( 1 ) ).join( " " ) : "");
}

#endif   // __MLRStarGhosts_js

// ----------------------------------------------------------------------------
// EOF MLRStarGhosts.js - Released 2026-12-30
// ----------------------------------------------------------------------------
