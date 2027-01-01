// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight Script for microlens reflections
// ----------------------------------------------------------------------------
// MLRStack.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Stacked reflections (D296, D297; design 7.41; R46): a master whose
 * exposures held the pattern at two or three places (a meridian flip, a
 * shift in the light path between runs) shows every reflection as that many donuts laid over
 * each other, not quite in line. One wide-edged donut, as the lattice fit
 * draws it, takes their light away and leaves their edges: a double arc.
 *
 *    found = MLRFitStack( maps, result, adjust, options )
 *    adjust = MLRApplyStack( adjust, found )
 *
 * The places are fitted from the image, the same for every reflection (one
 * reflection alone cannot tell a donut's edge from the sky's); nothing of
 * the lattice is fitted again. What is fitted, in this order:
 *
 *    A   one donut: its hole's size, edge and place and its outer size and
 *        edge, the best a single donut can do;
 *    B   three donuts of one shape: two places and two shares (the third
 *        follows: the shares sum to 1 and their mean place is the fitted
 *        one, so that a reflection keeps its light and its place), from
 *        four blind starts and two guesses of the reflections' own places,
 *        then shape and places in turn; two donuts when a third is not
 *        needed;
 *    C   with vanes at known angles (a telescope profile's, drawn by hand or
 *        from the lattice fit; D299, design 7.42): where they cross in every
 *        donut, and how dark their shadows are (MLRStackFitVanes()).
 *
 * A place is another tilt of the reflector: it moves the outer reflections
 * by more than the inner ones (MLRStarMoved(), MLRStackMotion()).
 *
 * Every reflection's own place and amount are free in both, so that a wrong
 * one cannot bend the rest; they are not kept. All of it is measured on the
 * fine structure: the star-suppressed cells of the maps less a cubic
 * background and less their own smooth (the edges stay; the body, the
 * nebula's slopes and the halo drop out).
 *
 * The rule (R46 section 6; measured on a master of three places and on three
 * stacks of one): B gains enough on A; its places, fitted on either half of
 * the reflections, stay where they are and gain on the other half; turned by
 * a quarter, a half and three quarters they do not gain; no share is small
 * and no two places are close. A reflection is then drawn as the stack when
 * its own fine structure gets better by it as the tool would draw it.
 *
 * The WBPP log proves that a master mixes orientations and gives their
 * shares; it holds no place of the pattern (R46 section 4), so it is
 * compared with the result and not used in the fit.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRStack_js
#define __MLRStack_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRMaps.js"
#include "MLRAdjust.js"
#include "MLRRemoval.js"
#include "MLRInterior.js"
#include "MLRReflections.js"

/*
 * The options of MLRFitStack() (lengths in disc radii R; the rule's numbers
 * in units of the fine structure's chi-square):
 */
var MLR_STACK_OPTIONS = {
   patch:         1.5,     // the cells of a reflection reach this far
   smooth:        0.117,   // the fine structure's smooth (Gaussian sigma)
   minCells:      0.16,    // a reflection is used with this share of its patch
   minReflections: 8,      // fewer: the halves would hold under four each
   ownPlace:      0.17,    // a reflection's own place, free within
   startShare:    0.45,    // the blind starts' radius, of the fitted edge width
   minGain:       300,     // B against A
   minHalfGain:   100,     // on the half that did not fit the places
   maxMove:       0.036,   // of a place, fitted on a half
   nullShare:     1/3,     // a turned stack gains less than this of B's
   minShare:      0.15,
   minSeparation: 0.058,
   tick:          9        // a reflection's own gain, as drawn
};

// ----------------------------------------------------------------------------
// The fine structure of one reflection
// ----------------------------------------------------------------------------

/*
 * A Gaussian smooth of image a (w x h; Float64Array) by sigma cells, zero
 * outside, into out; tmp is scratch of the same size.
 */
function MLRStackBlur( a, w, h, kernel, tmp, out )
{
   const reach = (kernel.length - 1) >> 1;
   for ( let j = 0; j < h; ++j )
   {
      const row = j*w;
      for ( let i = 0; i < w; ++i )
      {
         const lo = Math.max( -reach, -i );
         const hi = Math.min( reach, w - 1 - i );
         let s = 0;
         for ( let d = lo; d <= hi; ++d )
            s += kernel[d + reach]*a[row + i + d];
         tmp[row + i] = s;
      }
   }
   out.fill( 0 );
   for ( let j = 0; j < h; ++j )
   {
      const lo = Math.max( -reach, -j );
      const hi = Math.min( reach, h - 1 - j );
      const row = j*w;
      for ( let d = lo; d <= hi; ++d )
      {
         const k = kernel[d + reach];
         const from = (j + d)*w;
         for ( let i = 0; i < w; ++i )
            out[row + i] += k*tmp[from + i];
      }
   }
   return out;
}

function MLRStackKernel( sigma )
{
   const reach = Math.ceil( 4*sigma );
   const k = new Float64Array( 2*reach + 1 );
   let s = 0;
   for ( let d = -reach; d <= reach; ++d )
      s += (k[d + reach] = Math.exp( -0.5*d*d/(sigma*sigma) ));
   for ( let i = 0; i < k.length; ++i )
      k[i] /= s;
   return k;
}

/*
 * The orthonormal columns of a cubic background on the cells idx of a
 * patch: ten Float64Arrays (Gram-Schmidt, twice).
 */
function MLRStackBackground( idx, w, h )
{
   const n = idx.length;
   const columns = [];
   for ( let order = 0; order <= 3; ++order )
      for ( let k = 0; k <= order; ++k )
      {
         const c = new Float64Array( n );
         for ( let t = 0; t < n; ++t )
         {
            const i = idx[t] % w;
            const u = 2*(i + 0.5)/w - 1;
            const v = 2*((idx[t] - i)/w + 0.5)/h - 1;
            c[t] = Math.pow( u, order - k )*Math.pow( v, k );
         }
         for ( let pass = 0; pass < 2; ++pass )
            MLRStackProject( columns, c );
         let s = 0;
         for ( let t = 0; t < n; ++t )
            s += c[t]*c[t];
         s = Math.sqrt( s );
         if ( !(s > 1e-9) )
            continue;
         for ( let t = 0; t < n; ++t )
            c[t] /= s;
         columns.push( c );
      }
   return columns;
}

/*
 * Vector v less its part in the span of orthonormal columns, in place.
 */
function MLRStackProject( columns, v )
{
   for ( const c of columns )
   {
      let s = 0;
      for ( let t = 0; t < v.length; ++t )
         s += c[t]*v[t];
      for ( let t = 0; t < v.length; ++t )
         v[t] -= s*c[t];
   }
   return v;
}

/*
 * One reflection prepared (R46 step 13): rr, a disc of MLRReflItems(); E,
 * the star-suppressed map less everything the correction draws; usable, the
 * map's cells that count. Its patch in cells of the map, the cells used (no
 * star, inside patch radii, within 3 sigma of the one-donut fit), their fine
 * structure y and its noise. null when too little of it can be used.
 */
function MLRStackReflection( maps, E, usable, rr, R, o )
{
   MLRHeartbeat( "stack" );
   const f = maps.factor;
   const half = Math.ceil( o.patch*R/f ) + 1;
   let cx = 0;
   let cy = 0;
   for ( let k = 0; k < rr.centres.length; ++k )
   {
      cx += rr.copies[k].weight*rr.centres[k].x;
      cy += rr.copies[k].weight*rr.centres[k].y;
   }
   const w = 2*half + 1;
   const x0 = Math.round( MLRToReduced( cx, f ) ) - half;
   const y0 = Math.round( MLRToReduced( cy, f ) ) - half;
   const tile = MLRNewTile( x0, y0, w, w, f );
   const today = MLRReflModel( tile, rr, [ 0, 0 ], 1, false ).values;
   const image = new Float64Array( w*w );
   const rho = new Float64Array( w*w );
   let cells = [];
   let whole = 0;
   for ( let j = 0; j < w; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const q = j*w + i;
         const x = MLRTileCentre( x0, i, f ) - cx;
         const y = MLRTileCentre( y0, j, f ) - cy;
         rho[q] = Math.sqrt( x*x + y*y )/R;
         if ( !(rho[q] <= o.patch) )
            continue;
         ++whole;
         const X = x0 + i;
         const Y = y0 + j;
         if ( X < 0 || Y < 0 || X >= maps.width || Y >= maps.height || !usable[Y*maps.width + X] )
            continue;
         image[q] = E[Y*maps.width + X] + today[q];
         cells.push( q );
      }
   if ( cells.length < o.minCells*whole )
      return null;
   // 3 sigma about the one donut with its amount free on the background
   const Residual = list =>
   {
      const idx = Int32Array.from( list );
      const Q = MLRStackBackground( idx, w, w );
      const y = MLRStackProject( Q, Float64Array.from( idx, q => image[q] ) );
      const m = MLRStackProject( Q, Float64Array.from( idx, q => today[q] ) );
      let my = 0;
      let mm = 0;
      for ( let t = 0; t < y.length; ++t )
      {
         my += m[t]*y[t];
         mm += m[t]*m[t];
      }
      const a = (mm > 0) ? my/mm : 0;
      for ( let t = 0; t < y.length; ++t )
         m[t] = y[t] - a*m[t];
      return { idx, Q, y, r: m };
   };
   let fit = Residual( cells );
   for ( let pass = 0; pass < 3; ++pass )
   {
      const s = MLRMADSigma( fit.r );
      const kept = [];
      for ( let t = 0; t < fit.r.length; ++t )
         if ( Math.abs( fit.r[t] ) < 3*s )
            kept.push( fit.idx[t] );
      if ( kept.length === fit.r.length )
         break;
      if ( kept.length < o.minCells*whole )
         return null;
      fit = Residual( kept );
   }
   const idx = fit.idx;
   const n = idx.length;
   const kernel = o.kernel;
   const img = new Float64Array( w*w );
   const tmp = new Float64Array( w*w );
   const smooth = new Float64Array( w*w );
   for ( let t = 0; t < n; ++t )
      img[idx[t]] = 1;
   const norm = new Float64Array( n );
   MLRStackBlur( img, w, w, kernel, tmp, smooth );
   for ( let t = 0; t < n; ++t )
      norm[t] = Math.max( smooth[idx[t]], 0.2 );
   const r = { rr, order: rr.m + "," + rr.n, tile, w, idx, n, Q: fit.Q, norm, kernel, img, tmp, smooth, today, own: [ 0, 0 ] };
   r.y = MLRStackFine( r, fit.y );
   // the noise: the fine structure outside the reflection and in its hole
   const eps = rr.eps;
   const quiet = [];
   for ( let t = 0; t < n; ++t )
      if ( rho[idx[t]] > 1.2 || rho[idx[t]] < eps - 0.15 )
         quiet.push( r.y[t] );
   r.sigma = MLRMADSigma( (quiet.length > 50) ? quiet : r.y );
   if ( !(r.sigma > 0) )
      return null;
   r.yy = 0;
   for ( let t = 0; t < n; ++t )
      r.yy += r.y[t]*r.y[t];
   return r;
}

/*
 * The fine structure of values v on a prepared reflection's cells (after its
 * background): v less its smooth over the used cells. A new array.
 */
function MLRStackFine( r, v )
{
   r.img.fill( 0 );
   for ( let t = 0; t < r.n; ++t )
      r.img[r.idx[t]] = v[t];
   MLRStackBlur( r.img, r.w, r.w, r.kernel, r.tmp, r.smooth );
   const out = new Float64Array( r.n );
   for ( let t = 0; t < r.n; ++t )
      out[t] = v[t] - r.smooth[r.idx[t]]/r.norm[t];
   return out;
}

/*
 * The fine structure's chi-square of a reflection with model m (its patch):
 * the amount free, or as drawn (free false).
 */
function MLRStackChi2( r, m, free )
{
   const v = new Float64Array( r.n );
   for ( let t = 0; t < r.n; ++t )
      v[t] = m[r.idx[t]];
   const fine = MLRStackFine( r, MLRStackProject( r.Q, v ) );
   let my = 0;
   let mm = 0;
   for ( let t = 0; t < r.n; ++t )
   {
      my += fine[t]*r.y[t];
      mm += fine[t]*fine[t];
   }
   if ( !free )
      return (r.yy - 2*my + mm)/(r.sigma*r.sigma);
   return ((mm > 0 && my > 0) ? r.yy - my*my/mm : r.yy)/(r.sigma*r.sigma);
}

// ----------------------------------------------------------------------------
// Templates and places
// ----------------------------------------------------------------------------

/*
 * The shape of one exposure's donut as the fit's numbers: q = [ outer
 * radius, outer edge, hole radius, hole edge, hole x, hole y ] in disc
 * radii (the last four only with a hole), held inside bounds.
 */
function MLRStackShape( q, eps )
{
   const Held = ( v, lo, hi ) => Math.min( hi, Math.max( lo, v ) );
   const outer = [ Held( q[0], 0.9, 1.12 ), Held( Math.abs( q[1] ), 0.02, 0.6 ) ];
   const hole = (eps > 0) ? [ Held( q[2], 0.68*eps, Math.min( 0.85, 1.6*eps ) ), Held( Math.abs( q[3] ), 0.02, 0.6 ),
                              Held( q[4], -0.2, 0.2 ), Held( q[5], -0.2, 0.2 ) ] : [ 0, 0, 0, 0 ];
   return { outer, hole };
}

/*
 * One reflection drawn on its patch as one exposure's donut (geometry) at
 * the places of list ( [ [ dx, dy, weight ] ], px of the pattern's centre)
 * and moved by its own place (px in the image): a new Float32Array.
 */
function MLRStackDraw( ctx, r, geometry, list, own )
{
   const out = new Float32Array( r.w*r.w );
   for ( const c of list )
   {
      const star = MLRStarMoved( ctx.star, ctx.lattice.K, c[0], c[1] );
      star.x += own[0];
      star.y += own[1];
      MLRRenderOrder( r.tile, star, geometry, r.rr.m, r.rr.n,
                      { out, edgeWidth: geometry.edgeWidth, weight: r.rr.weight0*c[2] } );
   }
   return out;
}

/*
 * How far a reflection moves with the pattern's centre: [ x by x, x by y, y
 * by x, y by y ] (1, 0, 0, 1 near the axis; more, along the line to it, for
 * the outer ones).
 */
function MLRStackMotion( ctx, m, n )
{
   const g = MLRLatticeGeometry( ctx.lattice );
   const At = ( dx, dy ) =>
   {
      const star = MLRStarMoved( ctx.star, ctx.lattice.K, dx, dy );
      const o = MLROrderDirection( m, n, g.s, star.a0, star.b0, g.phi );
      const z = Math.sqrt( Math.max( 1e-9, 1 - o.a*o.a - o.b*o.b ) );
      return [ g.K*o.a/z, g.K*o.b/z ];
   };
   const h = 20;
   const x1 = At( h, 0 );
   const x0 = At( -h, 0 );
   const y1 = At( 0, h );
   const y0 = At( 0, -h );
   return [ (x1[0] - x0[0])/(2*h), (y1[0] - y0[0])/(2*h), (x1[1] - x0[1])/(2*h), (y1[1] - y0[1])/(2*h) ];
}

/*
 * The templates of every reflection for shape s, ready to be moved: the
 * donut drawn once, less its smooth, on a patch with a rim of zeros
 * (R46 step 18: smoothing first and moving after is within 4 % of the
 * exact order; the rule's numbers use the exact one).
 */
function MLRStackTemplates( ctx, s, only )
{
   const geometry = MLRLatticeGeometry( MLRStackLattice( ctx.lattice, s ) );
   return ctx.refl.map( ( r, k ) =>
   {
      if ( only !== undefined && only !== null && !only[k] )
         return null;
      MLRHeartbeat( "stack" );
      const m = MLRStackDraw( ctx, r, geometry, [ [ 0, 0, 1 ] ], [ 0, 0 ] );
      const w = r.w;
      for ( let q = 0; q < m.length; ++q )
         r.img[q] = m[q];
      MLRStackBlur( r.img, w, w, r.kernel, r.tmp, r.smooth );
      const p = ctx.rim;
      const W = w + 2*p;
      const t = new Float64Array( W*W );
      for ( let j = 0; j < w; ++j )
         for ( let i = 0; i < w; ++i )
            t[(j + p)*W + i + p] = m[j*w + i] - r.smooth[j*w + i];
      return t;
   } );
}

/*
 * The template of reflection k laid down where the pattern at the places of
 * list puts it (MLRStackMotion()), moved by own, on the reflection's cells
 * (bilinear between cells), into out. False
 * when a place is beyond the rim.
 */
function MLRStackLay( ctx, k, template, list, own, out )
{
   const r = ctx.refl[k];
   const f = r.tile.scale;
   const p = ctx.rim;
   const W = r.w + 2*p;
   const at = r.at;
   const n = r.n;
   out.fill( 0 );
   for ( const c of list )
   {
      const sx = (r.motion[0]*c[0] + r.motion[1]*c[1] + own[0])/f;
      const sy = (r.motion[2]*c[0] + r.motion[3]*c[1] + own[1])/f;
      const ix = Math.floor( sx );
      const iy = Math.floor( sy );
      if ( Math.abs( ix ) > p - 2 || Math.abs( iy ) > p - 2 )
         return false;
      const fx = sx - ix;
      const fy = sy - iy;
      const o = -iy*W - ix;
      const a = c[2]*(1 - fx)*(1 - fy);
      const b = c[2]*fx*(1 - fy);
      const d = c[2]*(1 - fx)*fy;
      const e = c[2]*fx*fy;
      for ( let t = 0; t < n; ++t )
      {
         const q = at[t] + o;
         out[t] += a*template[q] + b*template[q - 1] + d*template[q - W] + e*template[q - W - 1];
      }
   }
   return true;
}

/*
 * The chi-square of reflection k with its template at the places of list
 * and its own place, the amount free.
 */
function MLRStackLaidChi2( ctx, k, template, list, own )
{
   const r = ctx.refl[k];
   const m = r.laid;
   if ( !MLRStackLay( ctx, k, template, list, own, m ) )
      return Infinity;
   let my = 0;
   let mm = 0;
   for ( let t = 0; t < r.n; ++t )
   {
      my += m[t]*r.y[t];
      mm += m[t]*m[t];
   }
   return ((mm > 0 && my > 0) ? r.yy - my*my/mm : r.yy)/(r.sigma*r.sigma);
}

/*
 * The places of n copies from the fit's numbers x: n - 1 places and n - 1
 * shares; the last copy holds the rest of the light and brings the weighted
 * mean to the fitted place.
 */
function MLRStackPlaces( x, n )
{
   if ( n === 1 )
      return [ [ 0, 0, 1 ] ];
   const list = [];
   let rest = 1;
   let sx = 0;
   let sy = 0;
   for ( let k = 0; k < n - 1; ++k )
   {
      const w = Math.min( 0.9, Math.max( 0.05, x[2*(n - 1) + k] ) );
      list.push( [ x[2*k], x[2*k + 1], w ] );
      rest -= w;
      sx += w*x[2*k];
      sy += w*x[2*k + 1];
   }
   rest = Math.max( 0.02, rest );
   list.push( [ -sx/rest, -sy/rest, rest ] );
   const sum = list.reduce( ( s, c ) => s + c[2], 0 );
   for ( const c of list )
      c[2] /= sum;
   return list;
}

function MLRStackPlaceNumbers( list )
{
   const x = [];
   for ( let k = 0; k < list.length - 1; ++k )
      x.push( list[k][0], list[k][1] );
   for ( let k = 0; k < list.length - 1; ++k )
      x.push( list[k][2] );
   return x;
}

/*
 * Every reflection's own place under the templates at the places of list:
 * on a grid first when search is true, then refined from where it is.
 */
function MLRStackOwnPlaces( ctx, templates, list, from, search )
{
   const reach = ctx.o.ownPlace*ctx.R;
   const step = 0.058*ctx.R;
   return ctx.refl.map( ( r, k ) =>
   {
      if ( templates[k] === null )
         return from[k];
      MLRHeartbeat( "stack" );
      const Of = p => (Math.abs( p[0] ) > reach || Math.abs( p[1] ) > reach) ? Infinity : MLRStackLaidChi2( ctx, k, templates[k], list, p );
      let best = search ? [ 0, 0 ] : from[k].slice();
      if ( search )
      {
         let v = Of( best );
         const steps = Math.floor( reach/step );
         for ( let i = -steps; i <= steps; ++i )
            for ( let j = -steps; j <= steps; ++j )
            {
               const p = [ i*step, j*step ];
               const u = Of( p );
               if ( u < v )
               {
                  v = u;
                  best = p;
               }
            }
      }
      const m = MLRNelderMeadMinimize( Of, best, { step: 0.024*ctx.R, maxEvaluations: 80, fTolerance: 0.5, xTolerance: 0.5 } );
      return [ m.x[0], m.x[1] ];
   } );
}

/*
 * The places of n copies refined from x over the reflections of only (all
 * without it), each at its own place. Returns { x, chi2 }.
 */
function MLRStackFitPlaces( ctx, templates, x, n, own, only, maxEvaluations, step )
{
   const Of = v =>
   {
      const list = MLRStackPlaces( v, n );
      let s = 0;
      for ( let k = 0; k < ctx.refl.length; ++k )
         if ( only === null || only[k] )
            s += MLRStackLaidChi2( ctx, k, templates[k], list, own[k] );
      return s;
   };
   const steps = [];
   for ( let k = 0; k < x.length; ++k )
      steps.push( (k < 2*(n - 1)) ? step*ctx.R : 0.1 );
   const m = MLRNelderMeadMinimize( Of, x, { step: steps, maxEvaluations, fTolerance: 1, xTolerance: 0.5 } );
   return { x: Array.from( m.x ), chi2: m.fx };
}

/*
 * The donut's shape refined from q at the places of list and each
 * reflection's own (Gauss-Newton with damping on the shape, every amount
 * eliminated). Returns { q, chi2 }.
 */
function MLRStackFitShape( ctx, q, list, own )
{
   const eps = ctx.lattice.epsilon;
   const p = q.length;
   const steps = [ 0.01, 0.02, 0.012, 0.02, 0.012, 0.012 ];
   const Laid = v =>
   {
      const templates = MLRStackTemplates( ctx, MLRStackShape( v, eps ) );
      return templates.map( ( t, k ) =>
      {
         const m = new Float64Array( ctx.refl[k].n );
         MLRStackLay( ctx, k, t, list, own[k], m );
         return m;
      } );
   };
   const Dot = ( a, b ) =>
   {
      let s = 0;
      for ( let t = 0; t < a.length; ++t )
         s += a[t]*b[t];
      return s;
   };
   const Chi2 = M => M.reduce( ( s, m, k ) =>
   {
      const r = ctx.refl[k];
      const mm = Dot( m, m );
      const my = Dot( m, r.y );
      return s + ((mm > 0 && my > 0) ? r.yy - my*my/mm : r.yy)/(r.sigma*r.sigma);
   }, 0 );
   let at = q.slice();
   let M = Laid( at );
   let chi2 = Chi2( M );
   let damping = 0.01;
   for ( let round = 0; round < 6; ++round )
   {
      const D = [];
      for ( let j = 0; j < p; ++j )
      {
         const v = at.slice();
         v[j] += steps[j];
         D.push( Laid( v ) );
      }
      const N = new Float64Array( p*p );
      const b = new Float64Array( p );
      for ( let k = 0; k < ctx.refl.length; ++k )
      {
         const r = ctx.refl[k];
         const m = M[k];
         const mm = Dot( m, m );
         const a = (mm > 0) ? Dot( m, r.y )/mm : 0;
         if ( !(a > 0) )
            continue;
         const w = 1/(r.sigma*r.sigma);
         const J = [];
         for ( let j = 0; j < p; ++j )
         {
            const d = D[j][k];
            for ( let t = 0; t < d.length; ++t )
               d[t] = a*(d[t] - m[t])/steps[j];
            const c = Dot( d, m )/mm;
            for ( let t = 0; t < d.length; ++t )
               d[t] -= c*m[t];
            J.push( d );
         }
         const e = new Float64Array( m.length );
         for ( let t = 0; t < m.length; ++t )
            e[t] = r.y[t] - a*m[t];
         for ( let i = 0; i < p; ++i )
         {
            b[i] += w*Dot( J[i], e );
            for ( let j = 0; j <= i; ++j )
            {
               const s = w*Dot( J[i], J[j] );
               N[i*p + j] += s;
               if ( j !== i )
                  N[j*p + i] += s;
            }
         }
      }
      let gained = 0;
      for ( let trial = 0; trial < 4; ++trial )
      {
         const A = Float64Array.from( N );
         for ( let i = 0; i < p; ++i )
            A[i*p + i] += damping*N[i*p + i] + 1e-12;
         const L = MLRCholesky( A, p );
         if ( L === null )
         {
            damping *= 10;
            continue;
         }
         const x = MLRCholeskySolve( L, p, b );
         const s = MLRStackShape( at.map( ( v, i ) => v + Math.max( -8*steps[i], Math.min( 8*steps[i], x[i] ) ) ), eps );
         const v = s.outer.concat( (eps > 0) ? s.hole : [] );
         const T = Laid( v );
         const c = Chi2( T );
         if ( c < chi2 )
         {
            gained = chi2 - c;
            at = v;
            M = T;
            chi2 = c;
            damping = Math.max( 1e-4, damping/5 );
            break;
         }
         damping *= 10;
      }
      if ( gained < 1 )
         break;
   }
   return { q: at, chi2 };
}

// ----------------------------------------------------------------------------
// The vane shadows (D299)
// ----------------------------------------------------------------------------

/*
 * The numbers of MLRStackFitVanes() (R48; radii of the fitted pattern):
 */
var MLR_STACK_VANE_OPTIONS = {
   width:       0.025,   // half a shadow's
   depth:       0.5,     // the usual depth, and
   depthSigma:  0.15,    // how far a telescope's own can be from it
   placeSigma:  0.03,    // how far a line passes from the hole's middle
   reach:       0.075,   // the distances tried, either side of it
   step:        0.0125,
   nullTurns:   [ 15, 30, 45, 60, 75 ],
   nullOffsets: [ -0.05, 0, 0.05 ],
   minZ:        3,       // measured: the depth against its own error
   minDepth:    0.2      // not measured: at least this (the vanes are there: D293)
};

/*
 * The vane shadows of the donuts of a stack (design 7.42): angles (degrees),
 * from a telescope profile, by hand or from the lattice fit; shape, list and
 * own: the donut, its places and the reflections' own. A spider's vanes meet
 * in front of the secondary mirror, so its shadows cross in the donut's hole
 * and at the same point of every donut, whichever way up the camera was
 * (R48: within 0.045 radii of the hole's middle in five stacks of one place).
 *
 * Each line's distance from there and one depth for all of them are the most
 * likely ones: the fine structure's chi-square, divided by what lines at
 * other angles gain by chance (the same number of reflections, no shadow
 * there), against what is known beforehand (the options). So a clear image
 * decides, and one that says nothing leaves the usual shadow in the hole,
 * spread by how far from its middle the vanes can cross.
 *
 * Returns { x, y, width, depth, blur, measured, z (the depth the image alone
 * gives over its error), alone (that depth), chance (the gain by chance) },
 * or null without a line to place.
 */
function MLRStackFitVanes( ctx, shape, list, own, angles, options )
{
   const o = Object.assign( {}, MLR_STACK_VANE_OPTIONS, options || {} );
   if ( !(shape.hole[0] > 0) || angles.length === 0 )
      return null;
   const scale = shape.outer[0];
   const lattice = MLRStackLattice( ctx.lattice, shape );
   const geometry = Object.assign( {}, MLRLatticeGeometry( lattice ), { vanes: null, vaneLines: null } );
   const f = ctx.refl[0].tile.scale;
   const edge = Math.sqrt( f*f + lattice.edgeWidth*lattice.edgeWidth )/ctx.R;
   // every reflection's donuts at their places: the cells used, their light
   // and their offsets in the pupil (radii of the fitted pattern)
   const refl = ctx.refl.map( ( r, k ) =>
   {
      MLRHeartbeat( "stack" );
      const buf = MLRNewCaptureBuffers( r.w*r.w );
      const at = new Int32Array( r.w*r.w ).fill( -1 );
      for ( let t = 0; t < r.n; ++t )
         at[r.idx[t]] = t;
      const out = MLROrderDirection( r.rr.m, r.rr.n, 1, 0, 0, geometry.phi );
      const length = Math.hypot( out.a, out.b );
      const dx = out.a/length;
      const dy = out.b/length;
      const plain = new Float64Array( r.n );
      const donuts = list.map( c =>
      {
         const star = MLRStarMoved( ctx.star, ctx.lattice.K, c[0], c[1] );
         star.x += own[k][0];
         star.y += own[k][1];
         const cells = MLRRenderOrderCells( r.tile, star, geometry, r.rr.m, r.rr.n, buf );
         const d = { t: [], u: [], v: [], e: [] };
         for ( let i = 0; i < cells.q.length; ++i )
         {
            const t = at[cells.q[i]];
            if ( t < 0 )
               continue;
            const rho = cells.rho[i]*scale;
            d.t.push( t );
            d.u.push( rho*(cells.ct[i]*dx - cells.st[i]*dy) );
            d.v.push( rho*(cells.st[i]*dx + cells.ct[i]*dy) );
            d.e.push( cells.E[i]*c[2] );
            plain[t] += cells.E[i]*c[2];
         }
         return d;
      } );
      const m = MLRStackFine( r, MLRStackProject( r.Q, plain ) );
      let mm = 0;
      let my = 0;
      for ( let t = 0; t < r.n; ++t )
      {
         mm += m[t]*m[t];
         my += m[t]*r.y[t];
      }
      return { r, donuts, m, mm, amount: (mm > 0) ? Math.max( 0, my/mm ) : 0 };
   } );
   // a line at angle a (degrees), distance p: { b, c }, the chi-square
   // lowered by 2 b d - c d^2 at depth d, every reflection's amount free
   const Line = ( a, p ) =>
   {
      const sin = Math.sin( a*Math.PI/180 );
      const cos = Math.cos( a*Math.PI/180 );
      const far = o.width + edge/2;
      let b = 0;
      let c = 0;
      for ( const q of refl )
      {
         if ( !(q.amount > 0) )
            continue;
         const r = q.r;
         const s = new Float64Array( r.n );
         for ( const d of q.donuts )
            for ( let i = 0; i < d.t.length; ++i )
            {
               const e = Math.abs( -d.u[i]*sin + d.v[i]*cos - p );
               if ( e < far )
                  s[d.t[i]] += d.e[i]*MLRVaneStripSpread( e, o.width, edge, 0 );
            }
         const fine = MLRStackFine( r, MLRStackProject( r.Q, s ) );
         let fm = 0;
         for ( let t = 0; t < r.n; ++t )
            fm += fine[t]*q.m[t];
         fm /= q.mm;
         let sy = 0;
         let ss = 0;
         for ( let t = 0; t < r.n; ++t )
         {
            const g = fine[t] - fm*q.m[t];
            sy += g*(r.y[t] - q.amount*q.m[t]);
            ss += g*g;
         }
         b -= q.amount*sy/(r.sigma*r.sigma);
         c += q.amount*q.amount*ss/(r.sigma*r.sigma);
      }
      MLRHeartbeat( "stack" );
      return { b, c };
   };
   const hx = shape.hole[2];
   const hy = shape.hole[3];
   const Middle = a => -hx*Math.sin( a*Math.PI/180 ) + hy*Math.cos( a*Math.PI/180 );
   // what lines gain by chance: at the angles between the vanes
   let chance = 0;
   let count = 0;
   for ( const turn of o.nullTurns )
      for ( const a of angles )
      {
         if ( angles.some( v => MLRStackLineApart( v, a + turn ) < 10 ) )
            continue;
         for ( const p of o.nullOffsets )
         {
            const l = Line( a + turn, Middle( a + turn ) + p );
            chance += (l.c > 0) ? l.b*l.b/l.c : 0;
            ++count;
         }
      }
   chance = Math.max( 1, (count > 0) ? chance/count : 1 );
   // each line on its distances; more than two lines have no common point to
   // move: they stay in the hole's middle
   const steps = (angles.length <= 2) ? Math.round( o.reach/o.step ) : 0;
   const table = angles.map( a =>
   {
      const row = [];
      for ( let k = -steps; k <= steps; ++k )
         row.push( Line( a, Middle( a ) + k*o.step ) );
      return row;
   } );
   const Best = ( row, d ) =>
   {
      const v = row.map( ( l, k ) => (2*l.b*d - l.c*d*d)/chance - Math.pow( (k - steps)*o.step/o.placeSigma, 2 ) );
      let k = v.indexOf( Math.max( ...v ) );
      let value = v[k];
      if ( k > 0 && k < v.length - 1 )
      {
         const bend = v[k - 1] - 2*v[k] + v[k + 1];
         if ( bend < 0 )
         {
            const x = 0.5*(v[k - 1] - v[k + 1])/bend;
            value -= 0.25*(v[k - 1] - v[k + 1])*x;
            k += x;
         }
      }
      return { value, move: (k - steps)*o.step, line: row[Math.round( k )] };
   };
   let best = null;
   for ( let d = 0.02; d <= 1.0001; d += 0.02 )
   {
      const lines = table.map( row => Best( row, d ) );
      const value = lines.reduce( ( s, l ) => s + l.value, 0 ) - Math.pow( (d - o.depth)/o.depthSigma, 2 );
      if ( best === null || value > best.value )
         best = { value, d, lines };
   }
   const b = best.lines.reduce( ( s, l ) => s + l.line.b, 0 );
   const c = best.lines.reduce( ( s, l ) => s + l.line.c, 0 );
   const alone = (c > 0) ? b/c : 0;
   const move = (steps > 0) ? MLRVaneShiftFrom( angles, best.lines.map( l => l.move ) ) : { x: 0, y: 0 };
   const z = (c > 0) ? alone*Math.sqrt( c/chance ) : 0;
   const measured = z >= o.minZ;
   return { x: hx + move.x, y: hy + move.y, width: o.width, depth: measured ? best.d : Math.max( o.minDepth, best.d ),
            blur: measured ? 0 : MLR_STACK_VANE_BLUR, measured, z, alone, chance };
}

/*
 * The angles (degrees) of the vanes of a lattice as adjust draws them: by
 * hand, else the lattice's own (fitted or a profile's), turned by Vane
 * angle; [] without vanes. D316: those Fit edges found, where neither a hand
 * nor a profile gives any.
 */
function MLRStackVaneAngles( lattice, adjust )
{
   const hand = MLRAdjustHandVanes( adjust );
   const v = lattice.vanes;
   const found = MLRStackAngles( v, MLRAdjustStack( adjust, lattice, lattice.sourceId ) );
   const list = (hand !== null) ? hand : (found !== null) ? found : ((v !== null && v !== undefined && v.mode !== "mask") ? v.anglesDeg : []);
   const turn = (adjust !== null && adjust !== undefined && adjust.vaneAngle !== undefined) ? adjust.vaneAngle : 0;
   return Array.from( list ).map( a => (((a + turn) % 180) + 180) % 180 );
}

/*
 * The angle between two lines (degrees, any range), 0 to 90.
 */
function MLRStackLineApart( a, b )
{
   const d = (((a - b) % 180) + 180) % 180;
   return Math.min( d, 180 - d );
}

// ----------------------------------------------------------------------------
// The fit and its rule
// ----------------------------------------------------------------------------

/*
 * The smallest share and the smallest distance (px) of a list of places.
 */
function MLRStackLeast( list )
{
   let share = Infinity;
   let separation = Infinity;
   for ( let i = 0; i < list.length; ++i )
   {
      share = Math.min( share, list[i][2] );
      for ( let j = 0; j < i; ++j )
         separation = Math.min( separation, Math.hypot( list[i][0] - list[j][0], list[i][1] - list[j][1] ) );
   }
   return { share, separation };
}

/*
 * A list of places turned by quarters of a turn about their mean.
 */
function MLRStackTurned( list, quarters )
{
   return list.map( c =>
   {
      let x = c[0];
      let y = c[1];
      for ( let k = 0; k < quarters; ++k )
      {
         const v = x;
         x = -y;
         y = v;
      }
      return [ x, y, c[2] ];
   } );
}

/*
 * The patterns a stack can be looked for in, under adjust: [ { key (the
 * ladder's), lattice, sourceId, copies (true: already drawn at several
 * places, design 7.17) } ].
 */
function MLRStackPatterns( result, adjust )
{
   const out = [];
   for ( const L of MLRWithColours( (result !== null && result !== undefined && result.lattices) || [], adjust ) )
      if ( L.enabled !== false && (L.accepted || L.forced) )
         out.push( { key: MLRAdjustLadderKey( L, L.sourceId ), lattice: L, sourceId: L.sourceId,
                     copies: L.copies !== undefined && L.copies !== null && L.copies.length > 0 } );
   return out;
}

/*
 * D348 (design 7.62): the patterns (their keys) whose edges are fitted by
 * themselves right after a detection: every one that is removed and drawn at
 * one place (D356: a second colour's follow its first pattern's). given: null,
 * or the settings that the run started from (a process
 * icon's, or loaded ones): { adjust, edges (MLREdgesFromText(), or null: an
 * icon older than D348) }. Those are drawn as they were saved: then only the
 * patterns that have no fitted edges in adjust, less the ones whose fit was
 * taken away by hand; none where an older icon had no fitted edges.
 */
function MLRAutoEdgesKeys( result, adjust, given )
{
   const Stacks = a => ((a !== null && a !== undefined) ? a.stacks : undefined) || {};
   const keys = MLRStackPatterns( result, adjust ).filter( p => !p.copies && p.lattice.colour === undefined ).map( p => p.key );
   if ( given === null || given === undefined )
      return keys;
   const had = given.edges !== null && given.edges !== undefined;
   if ( !had && !Object.values( Stacks( given.adjust ) ).some( e => e.edges !== undefined ) )
      return [];
   return keys.filter( key => Stacks( adjust )[key] === undefined && !(had && given.edges.not.indexOf( key ) >= 0) );
}

/*
 * D348: adjust with pattern key as it was before its edges were fitted: its
 * stack alone, or nothing.
 */
function MLRAdjustWithoutFittedEdges( adjust, key )
{
   const e = ((adjust !== null && adjust !== undefined) ? adjust.stacks || {} : {})[key];
   if ( e === undefined || e.edges === undefined )
      return adjust;
   const without = MLRAdjustSetStack( adjust, key, null );
   if ( e.copies.length < 2 )
      return without;
   const alone = Object.assign( {}, e );
   delete alone.edges;
   return MLRAdjustSetStack( without, key, alone );
}

/*
 * D333 (design 7.56): the largest distance (px) between the places at which
 * the detection drew a pattern (design 7.17), NaN for a pattern at one place.
 */
function MLRStackCopiesApart( lattice )
{
   if ( lattice === null || lattice === undefined || lattice.copies === undefined || lattice.copies === null || lattice.copies.length === 0 )
      return NaN;
   const at = MLRLatticeCopyCentres( lattice.patternCentre.x, lattice.patternCentre.y, lattice.copies );
   let d = 0;
   for ( const a of at )
      for ( const b of at )
         d = Math.max( d, Math.hypot( a.cx - b.cx, a.cy - b.cy ) );
   return d;
}

#define MLR_STACK_COPIES_CLOSE    0.5      // disc radii

/*
 * D333: true when those places are so close that the donuts lie on each
 * other: measured as one pattern, they can be looked for as a stack, which
 * draws up to three, with edges of their own.
 */
function MLRStackCopiesClose( lattice )
{
   return MLRStackCopiesApart( lattice ) <= MLR_STACK_COPIES_CLOSE*lattice.discRadius;
}

/*
 * What a fit of a pattern's donuts starts from (MLRFitStack(), and
 * MLRFitEdges() of MLREdges.js). maps, result: the pipeline's; adjust: the
 * controls with the reflections as they are drawn; key: the pattern's; ref:
 * the channel; starless: the maps of a copy with its stars removed, or null:
 * the star-suppressed cells of maps.
 *
 * Returns { pattern (MLRStackPatterns()), item (the plan's), discs (its
 * reflections, MLRReflItems()), Discs( plan, adjust ), Plan( adjust ), E (the
 * map less everything the correction draws), usable (the cells that count),
 * lattice (as fitted, with the ladder's values, under no other control: the
 * donuts are drawn from it) }, or { reason } (a sentence).
 */
function MLRStackScene( maps, result, adjust, key, ref, starless )
{
   const pattern = MLRStackPatterns( result, adjust ).find( p => p.key === key );
   if ( pattern === undefined )
      return { reason: "There is no pattern to look in." };
   if ( pattern.copies )
      return { reason: "This pattern is already drawn at " + (pattern.lattice.copies.length + 1) + " places." };
   if ( !(adjust.latticeAmount > 0) )
      return { reason: "The overall amount is at 0 or below: there is no model to compare." };
   MLRHeartbeat( "stack" );
   const Plan = a => MLRRemovalPlan( result.lattices, maps.fullWidth, maps.fullHeight, maps.mean.length, { sources: result.sources, adjust: a, measuring: true } );
   const plan = Plan( adjust );
   const item = plan.items.find( it => MLRAdjustLadderKey( it.lattice, it.lattice.sourceId ) === key );
   if ( item === undefined )
      return { reason: "There is no pattern to look in." };
   const Discs = ( p, a ) => MLRReflItems( p, result, a, ref ).filter( q => q.kind === "disc" && q.sourceId === pattern.sourceId &&
                                                                            (q.lattice.surface === 2) === (pattern.lattice.surface === 2) );
   const discs = Discs( plan, adjust );
   const f = maps.factor;
   const W = maps.width;
   const H = maps.height;
   const n = W*H;
   const tile = MLRNewTile( 0, 0, W, H, f );
   const Has = x => x !== null && x !== undefined;
   const data = Has( starless ) ? starless.mean[ref] : (Has( maps.suppressed ) ? maps.suppressed[ref] : maps.mean[ref]);
   const masked = (!Has( starless ) && Has( maps.suppressedMask )) ? maps.suppressedMask[ref] : null;
   const lat = MLRRenderLatticeLayer( plan, tile )[ref];
   const gho = MLRRenderGhostLayer( plan, tile );
   const E = new Float64Array( n );
   const zero = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
   {
      E[q] = data[q] - adjust.latticeAmount*lat[q] - ((gho !== null) ? adjust.ghostAmount*gho[ref][q] : 0);
      const v = maps.mean[ref][q];
      zero[q] = (v === 0 || v !== v) ? 1 : 0;
   }
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   const g = (flags !== null && (flags.registered === true || flags.warped === true)) ? Math.ceil( MLR_INTERIOR_BORDER_PX/f ) : 0;
   const near = (g > 0) ? MLRInteriorGrow( zero, W, H, g ) : zero;
   const usable = new Uint8Array( n );
   for ( let j = g; j < H - g; ++j )
      for ( let i = g; i < W - g; ++i )
         usable[j*W + i] = (near[j*W + i] || (masked !== null && masked[j*W + i])) ? 0 : 1;
   const ladder = MLRAdjustLadder( adjust, pattern.lattice, pattern.sourceId );
   return { pattern, item, discs, Discs, Plan, E, usable,
            lattice: (ladder !== null) ? MLRLadderApply( pattern.lattice, ladder ) : pattern.lattice };
}

/*
 * Stacked reflections of one pattern (the file header). maps: the
 * pipeline's; result: the pipeline's; adjust: the controls as the preview
 * shows them. options: key (the pattern's, default the first), ref (the
 * reference channel, 0), stacking (MLRStacking of the image's log, or null:
 * compared with the shares found), log( text ) (steps, for the harness), and
 * any of MLR_STACK_OPTIONS.
 *
 * Returns { key, found, reason (why not, a sentence), stack (the entry of
 * adjust.stacks: places, shape, the ticked orders; null when not found),
 * rows: [ { order, label, before, after, gain, ticked } ] (chi-square as
 * drawn), tests: { reflections, gain, halves: [ { gain, move } ], turned:
 * [ gain ], share, separation (px) }, vanes (D299: { anglesDeg,
 * measured, z, depth, px (from a donut's middle to where they cross) }; null
 * without vanes at known angles), log: { shares, agrees } or null, starts
 * (D466, D468: only when MLRFitFaintStack() may still tell: the entries of
 * adjust.stacks that the donuts would have which gain too little to be sure of,
 * or none; with a log of two camera orientations also where nothing was found)
 * }.
 */
function MLRFitStack( maps, result, adjust, options )
{
   const o = Object.assign( {}, MLR_STACK_OPTIONS );
   for ( const k in o )
      o[k] = MLROption( options, k, o[k] );
   const ref = MLROption( options, "ref", 0 );
   const Log = MLROption( options, "log", null ) || (() => {});
   const a0 = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const patterns = MLRStackPatterns( result, a0 );
   const key = MLROption( options, "key", null ) || ((patterns.length > 0) ? patterns[0].key : null);
   const out = { key, found: false, reason: "", stack: null, rows: [], tests: {}, vanes: null, log: null };
   const No = text =>
   {
      out.reason = text;
      return out;
   };
   // the reflections as drawn now, without an earlier stack
   const single = MLRAdjustSetStack( a0, key, null );
   const scene = MLRStackScene( maps, result, single, key, ref, null );
   if ( scene.reason !== undefined )
      return No( scene.reason );
   const { pattern, item, discs, Discs, Plan, E, usable, lattice } = scene;
   const f = maps.factor;
   const R = lattice.discRadius;
   o.kernel = MLRStackKernel( Math.max( 2, o.smooth*R/f ) );
   const refl = [];
   for ( const rr of discs )
   {
      const r = MLRStackReflection( maps, E, usable, rr, R, o );
      if ( r !== null )
         refl.push( r );
   }
   out.tests.reflections = refl.length;
   if ( refl.length < o.minReflections )
      return No( "Only " + refl.length + " reflections can be measured; stacked ones need " + o.minReflections + "." );
   const rim = Math.ceil( 0.55*R/f ) + 2;
   for ( const r of refl )
   {
      r.laid = new Float64Array( r.n );
      r.at = Int32Array.from( r.idx, q =>
      {
         const i = q % r.w;
         return ((q - i)/r.w + rim)*(r.w + 2*rim) + i + rim;
      } );
   }
   const ctx = { lattice, star: item.star, R, refl, o, rim };
   for ( const r of refl )
      r.motion = MLRStackMotion( ctx, r.rr.m, r.rr.n );
   const eps = (lattice.epsilon > 0) ? lattice.epsilon : 0;
   const edge = Math.max( 0.02, ((lattice.edgeWidth > 0) ? lattice.edgeWidth : 0)/R );
   const ONE = [ [ 0, 0, 1 ] ];
   const Px = list => list.map( c => "(" + c[0].toFixed( 0 ) + ", " + c[1].toFixed( 0 ) + ") " + c[2].toFixed( 2 ) ).join( "; " );
   Log( refl.length + " reflections; R " + R.toFixed( 1 ) + ", hole " + (eps*R).toFixed( 1 ) + ", edge " + (edge*R).toFixed( 1 ) + " px; cells " +
        refl.map( r => r.n ).join( " " ) );

   // the exact chi-square of every reflection, drawn at the places
   const Exact = ( shape, list, own ) =>
   {
      const geometry = MLRLatticeGeometry( MLRStackLattice( lattice, shape ) );
      return refl.map( ( r, k ) =>
      {
         MLRHeartbeat( "stack" );
         return MLRStackChi2( r, MLRStackDraw( ctx, r, geometry, list, own[k] ), true );
      } );
   };
   const Sum = ( list, keep ) => list.reduce( ( s, v, k ) => s + ((keep === undefined || keep( k )) ? v : 0), 0 );
   const Zero = refl.map( () => [ 0, 0 ] );

   // A: the best single donut
   let qA = [ 1, edge ].concat( (eps > 0) ? [ eps, (lattice.holeEdgeWidth >= 0) ? Math.max( 0.02, lattice.holeEdgeWidth/R ) : edge, 0, 0 ] : [] );
   let TA = MLRStackTemplates( ctx, MLRStackShape( qA, eps ) );
   let ownA = MLRStackOwnPlaces( ctx, TA, ONE, Zero, true );
   for ( let round = 0; round < 2; ++round )
   {
      qA = MLRStackFitShape( ctx, qA, ONE, ownA ).q;
      TA = MLRStackTemplates( ctx, MLRStackShape( qA, eps ) );
      ownA = MLRStackOwnPlaces( ctx, TA, ONE, ownA, false );
   }
   const cA = Exact( MLRStackShape( qA, eps ), ONE, ownA );
   Log( "one donut: shape " + qA.map( v => v.toFixed( 3 ) ).join( " " ) + ", chi2 " + Sum( cA ).toFixed( 0 ) );

   // B: three, else two, donuts of one shape
   const qStart = [ 1, 0.5*edge ].concat( (eps > 0) ? [ 1.1*eps, Math.max( 0.02, 0.25*edge ), 0, 0 ] : [] );
   const TS = MLRStackTemplates( ctx, MLRStackShape( qStart, eps ) );
   // two guesses of the reflections' own places: where a single donut fits,
   // and as the lattice fit has them (with sharp edges the single donut
   // settles on one of the places, not on their middle)
   const owns = [ MLRStackOwnPlaces( ctx, TS, ONE, Zero, true ), Zero ];
   const radius = Math.min( 0.25, Math.max( 0.06, o.startShare*edge ) )*R;
   const Stack = copies =>
   {
      let best = null;
      const turns = (copies === 3) ? [ 0, 30, 60, 90 ] : [ 0, 45, 90, 135 ];
      for ( const [ which, turn ] of [ 0, 1 ].flatMap( k => turns.map( t => [ k, t ] ) ) )
      {
         const list = [];
         for ( let k = 0; k < copies; ++k )
         {
            const t = (turn + 360*k/copies)*Math.PI/180;
            list.push( [ radius*Math.cos( t ), radius*Math.sin( t ), 1/copies ] );
         }
         const m = MLRStackFitPlaces( ctx, TS, MLRStackPlaceNumbers( list ), copies, owns[which], null, 350, 0.06 );
         Log( "   start " + which + " " + turn + ": chi2 " + m.chi2.toFixed( 0 ) + "; " + Px( MLRStackPlaces( m.x, copies ) ) );
         if ( best === null || m.chi2 < best.chi2 )
            best = Object.assign( m, { own: owns[which] } );
      }
      let q = qStart;
      let T = TS;
      let own = best.own;
      let x = best.x;
      for ( let round = 0; round < 2; ++round )
      {
         own = MLRStackOwnPlaces( ctx, T, MLRStackPlaces( x, copies ), own, false );
         q = MLRStackFitShape( ctx, q, MLRStackPlaces( x, copies ), own ).q;
         T = MLRStackTemplates( ctx, MLRStackShape( q, eps ) );
         x = MLRStackFitPlaces( ctx, T, x, copies, own, null, 400, 0.06 ).x;
      }
      const list = MLRStackPlaces( x, copies );
      own = MLRStackOwnPlaces( ctx, T, list, own, false );
      const c = Exact( MLRStackShape( q, eps ), list, own );
      const least = MLRStackLeast( list );
      Log( copies + " donuts: shape " + q.map( v => v.toFixed( 3 ) ).join( " " ) + "; " + Px( list ) + "; chi2 " + Sum( c ).toFixed( 0 ) + " (" +
           (Sum( c ) - Sum( cA )).toFixed( 0 ) + ")" );
      return { copies, q, T, own, x, list, chi2: c, least, apart: least.share >= o.minShare && least.separation >= o.minSeparation*R };
   };
   let B = Stack( 3 );
   if ( !B.apart )
      B = Stack( 2 );
   const gain = Sum( cA ) - Sum( B.chi2 );
   Object.assign( out.tests, { gain, share: B.least.share, separation: B.least.separation, places: B.list.map( c => c.slice() ),
                               halves: [], turned: [] } );
   // D468 (design 7.111): the log has the pattern in the image twice
   if ( MLRStackAgainstLog( { copies: B.list }, MLROption( options, "stacking", null ) ) !== null )
      out.starts = [];
   if ( !B.apart )
      return No( "One place fits: the places found are too close together or one of them holds almost no light." );
   const Round = ( v, d ) => Number( v.toFixed( d ) );
   const shape = MLRStackShape( B.q, eps );
   const Entry = b =>
   {
      const g = MLRStackShape( b.q, eps );
      return { copies: b.list.slice().sort( ( p, q ) => q[2] - p[2] ).map( c => [ Round( c[0], 2 ), Round( c[1], 2 ), Round( c[2], 4 ) ] ),
               hole: g.hole.map( v => Round( v, 4 ) ), outer: g.outer.map( v => Round( v, 4 ) ), orders: discs.map( r => r.m + "," + r.n ) };
   };
   const entry = Entry( B );
   // D466 (design 7.109): too faint for this; the edges may still tell. D468
   // (design 7.111): and whether there are three or two
   if ( !(gain >= o.minGain) )
   {
      out.starts = [ entry ];
      if ( B.copies === 3 )
      {
         const two = Stack( 2 );
         if ( two.apart )
            out.starts.push( Entry( two ) );
      }
      return No( "One place fits as well as " + B.copies + " (the edges improve by " + gain.toFixed( 0 ) + ", " + o.minGain + " needed)." );
   }

   // the places turned must not gain
   for ( const quarters of (B.copies === 3) ? [ 1, 2, 3 ] : [ 1, 3 ] )
   {
      const list = MLRStackTurned( B.list, quarters );
      const own = MLRStackOwnPlaces( ctx, B.T, list, B.own, false );
      out.tests.turned.push( Sum( cA ) - Sum( Exact( MLRStackShape( B.q, eps ), list, own ) ) );
   }
   Log( "turned: gains " + out.tests.turned.map( v => v.toFixed( 0 ) ).join( ", " ) );
   if ( out.tests.turned.some( v => !(v < o.nullShare*gain) ) )
      return No( "The same places turned about their middle fit nearly as well: this is not the pattern." );

   // fitted on either half of the reflections, they gain on the other half
   for ( const half of [ 0, 1 ] )
   {
      const only = refl.map( ( r, k ) => k % 2 === half );
      const m = MLRStackFitPlaces( ctx, B.T, B.x, B.copies, B.own, only, 400, 0.036 );
      const list = MLRStackPlaces( m.x, B.copies );
      const own = MLRStackOwnPlaces( ctx, B.T, list, B.own, false );
      const c = Exact( MLRStackShape( B.q, eps ), list, own );
      const Held = k => k % 2 !== half;
      out.tests.halves.push( { gain: Sum( cA, Held ) - Sum( c, Held ),
                               move: Math.max( ...list.map( ( p, k ) => Math.hypot( p[0] - B.list[k][0], p[1] - B.list[k][1] ) ) ) } );
   }
   Log( "halves: " + out.tests.halves.map( h => "gain " + h.gain.toFixed( 0 ) + ", move " + h.move.toFixed( 1 ) + " px" ).join( "; " ) );
   const far = Math.max( out.tests.halves[0].move, out.tests.halves[1].move );
   if ( far > o.maxMove*R )
      return No( "The places differ between two halves of the reflections (by " + far.toFixed( 0 ) + " px): they cannot be trusted." );
   if ( out.tests.halves.some( h => !(h.gain >= o.minHalfGain) ) )
      return No( "The places found on one half of the reflections do not help the other half." );

   // each reflection as the tool would draw it, with its own values: the
   // edge values Analyse suggested for the one donut are left out
   // C (D299): the vanes in every donut
   const angles = MLRStackVaneAngles( lattice, a0 );
   const v = MLRStackFitVanes( ctx, shape, B.list, B.own, angles );
   if ( v !== null )
   {
      entry.vanes = { x: Round( v.x, 4 ), y: Round( v.y, 4 ), width: v.width, depth: Round( v.depth, 3 ), blur: v.blur, measured: v.measured };
      const found = (MLRAdjustHandVanes( a0 ) === null) ? MLRStackAngles( lattice.vanes, MLRAdjustStack( a0, lattice, lattice.sourceId ) ) : null;
      if ( found !== null )
      {
         entry.vanes.angles = found.slice();
         // (D344)
         const given = MLRAdjustStack( a0, lattice, lattice.sourceId ).vanes.given;
         if ( given !== undefined )
            entry.vanes.given = given.slice();
      }
      out.vanes = { anglesDeg: angles, measured: v.measured, z: v.z, depth: v.depth, px: Math.hypot( v.x, v.y )*R };
      Log( "vanes at " + angles.map( a => a.toFixed( 1 ) ).join( ", " ) + ": crossing (" + (v.x*R).toFixed( 0 ) + ", " + (v.y*R).toFixed( 0 ) +
           ") px from the middle, the hole's at (" + (shape.hole[2]*R).toFixed( 0 ) + ", " + (shape.hole[3]*R).toFixed( 0 ) + "); depth " +
           v.depth.toFixed( 2 ) + " (the image alone " + v.alone.toFixed( 2 ) + ", z " + v.z.toFixed( 1 ) + "; chance " + v.chance.toFixed( 1 ) + ")" );
   }
   const drawn = MLRStackWithoutEdges( MLRAdjustSetStack( single, key, entry ), pattern, entry.orders );
   const stacked = Discs( Plan( drawn ), drawn );
   for ( const r of refl )
   {
      MLRHeartbeat( "stack" );
      const s = stacked.find( q => q.m === r.rr.m && q.n === r.rr.n );
      const before = MLRStackChi2( r, r.today, false );
      const after = MLRStackChi2( r, MLRReflModel( r.tile, s, [ 0, 0 ], 1, false ).values, false );
      out.rows.push( { order: r.order, label: r.rr.label, before, after, gain: before - after, ticked: before - after >= o.tick } );
   }
   entry.orders = out.rows.filter( q => q.ticked ).map( q => q.order );
   Log( "as drawn: " + out.rows.map( q => "(" + q.order + ") " + q.gain.toFixed( 0 ) ).join( ", " ) );
   if ( entry.orders.length === 0 )
      return No( "Several places were found, but no reflection gets better by them." );
   out.found = true;
   delete out.starts;
   out.stack = entry;
   out.log = MLRStackAgainstLog( entry, MLROption( options, "stacking", null ) );
   return out;
}

/*
 * The shares found against the stacking log's two orientations: { shares:
 * [ as the image, turned ], off (the places split into the two groups whose
 * shares are nearest to the log's: how far these are off), agrees (within 0.08)
 * }; null without a log or with one orientation.
 */
function MLRStackAgainstLog( entry, stacking )
{
   if ( stacking === null || stacking === undefined || !Array.isArray( stacking.groups ) )
      return null;
   const Share = turn => stacking.groups.filter( g => g.turn === turn ).reduce( ( s, g ) => s + g.share, 0 );
   const shares = [ Share( 0 ), Share( 180 ) ];
   if ( !(shares[0] > 0.02) || !(shares[1] > 0.02) )
      return null;
   let least = Infinity;
   for ( let set = 1; set < (1 << entry.copies.length) - 1; ++set )
   {
      let s = 0;
      entry.copies.forEach( ( c, k ) =>
      {
         if ( set & (1 << k) )
            s += c[2];
      } );
      least = Math.min( least, Math.abs( s - shares[0] ) );
   }
   return { shares, off: least, agrees: least <= 0.08 };
}

/*
 * An adjust without the edge values that Analyse suggested (by "suggested")
 * for the reflections orders of a pattern: they fitted one donut to the
 * stack's edges, which the stack now draws itself. D306: with fitted edges
 * (every true) without anything Analyse suggested for them, but the vanes: the
 * amount, the slope and the place are measured with the edges. What was set
 * by hand stays.
 */
function MLRStackWithoutEdges( adjust, pattern, orders, every )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const map = (f.reflections || {})[pattern.sourceId] || {};
   for ( const order of orders )
   {
      const e = map[((pattern.lattice.surface === 2) ? "2:" : "") + order];
      if ( e !== undefined && e.by !== undefined )
         for ( const g of (every === true) ? [ "edges", "amount", "slope", "shape", "nudge" ] : [ "edges" ] )
            if ( e.by[g] === "suggested" )
            {
               for ( const k of MLR_REFLECTION_GROUPS[g] )
                  delete e[k];
               delete e.by[g];
            }
   }
   return MLRNewAdjust( f );
}

/*
 * An adjust with a found stack applied to the pattern it was found in (the
 * adjust itself when none was found).
 */
function MLRApplyStack( adjust, found, result )
{
   if ( !found.found )
      return adjust;
   const pattern = MLRStackPatterns( result, adjust ).find( p => p.key === found.key );
   const a = MLRAdjustSetStack( MLRAdjustSetStack( adjust, found.key, null ), found.key, found.stack );
   return (pattern !== undefined) ? MLRStackWithoutEdges( a, pattern, found.stack.orders, found.edges === true ) : a;
}

/*
 * What was found, in one or two sentences, for the panel and the report
 * (D306: also of MLRFitEdges(), found.edges).
 */
function MLRStackText( found )
{
   if ( found.edges === true )
      return MLRStackEdgesText( found );
   if ( !found.found )
      return "No stacked reflections: " + found.reason.charAt( 0 ).toLowerCase() + found.reason.slice( 1 );
   const s = found.stack;
   const far = Math.max( ...s.copies.map( ( c, i ) => Math.max( ...s.copies.map( ( d, j ) => (j === i) ? 0 : Math.hypot( c[0] - d[0], c[1] - d[1] ) ) ) ) );
   // D471: a refractor's reflections are discs, not donuts: the text counts places
   let text = "Stacked reflections found: each reflection lies at " + s.copies.length + " places, up to " + far.toFixed( 0 ) + " px apart (" +
              s.copies.map( c => (100*c[2]).toFixed( 0 ) + " %" ).join( ", " ) + " of the light).";
   // D466: of a faint pattern the edges' text says how many
   if ( found.tests.faint === undefined )
      text += " " + s.orders.length + " of " + found.rows.length + " measured reflections are now drawn so.";
   // D306: with their edges fitted too, that text says it
   if ( found.fit === undefined || found.fit === null || !found.fit.found )
      text += MLRStackVanesText( found );
   if ( found.log !== null )
      text += " The stacking log's two camera orientations (" + found.log.shares.map( v => (100*v).toFixed( 0 ) + " %" ).join( ", " ) + ") " +
              (found.log.agrees ? "agree with these amounts." : "do not match these amounts: check the result.");
   return text;
}

/*
 * D306 (design 7.45): the same of the fitted edges.
 */
function MLRStackEdgesText( found )
{
   if ( !found.found )
      return "The edges were left as they are: " + found.reason.charAt( 0 ).toLowerCase() + found.reason.slice( 1 ) + MLRStackTookText( found );
   const s = found.stack;
   const better = found.rows.filter( q => q.ticked ).length;
   return "Edges fitted" + ((s.copies.length > 1) ? " at " + ((s.copies.length === 2) ? "both" : "all " + s.copies.length) + " places" : "") + ": " + MLRStackEdgesSizes( s ) + ". " +
          // D317
          ((found.hole !== null && found.hole !== undefined) ?
             "The reflections have a hole the detection did not see: the telescope is a reflector (Telescope line). " : "") +
          better + " of " + found.rows.length + " measured reflections come off better this way and are drawn so, each with its own light." +
          MLRStackVanesText( found ) +
          MLRStackTelescopeText( found ) +
          MLRStackAroundText( found.centre, found.stack.copies.length > 1 ) +
          MLRStackDoubtText( found ) +
          MLRStackTookText( found ) +
          ((found.byHand > 0) ? " " + found.byHand + " of them also " + ((found.byHand === 1) ? "has" : "have") + " values you set by hand, " +
                                "which stay on top: Reset shows such a reflection without them." : "");
}

/*
 * D457 (design 7.103): the sentence on a copy without stars that lacked some of
 * the reflections' light too (found.took: MLREdgesStarsTook()).
 */
function MLRStackTookText( found )
{
   const t = found.took;
   return (t !== null && t !== undefined && t.lost) ?
      " The star removal tool had also taken about " + (100*t.share).toFixed( 0 ) + " % or more of the light of the reflections near the star, " +
      "so they were measured on the image itself." : "";
}

/*
 * D323 (design 7.52): the sentence on what another image of the telescope gave
 * (found.helped, found.helpedBy: its filter).
 */
function MLRStackTelescopeText( found )
{
   const h = found.helped;
   if ( h === null || h === undefined || !h.held )
      return "";
   const own = (h.hole && h.vanes) ? "the hole and the vanes are" : h.hole ? "the hole is" : h.vanes ? "the vanes are" : "";
   return " The telescope as measured on " + ((typeof found.helpedBy === "string" && found.helpedBy.length > 0) ? "its " + found.helpedBy + " image" : "another of its images") + " was used" +
          ((own !== "") ? ": " + own + " too faint here to be found alone." : " as the start.");
}

/*
 * D324 (design 7.52): the sentence on how well the light is known; when nebula
 * makes it uncertain and nothing told it apart (found.nebula: true), what helps.
 */
#define MLR_STACK_DOUBT_MUCH     0.25

function MLRStackDoubt( rows )
{
   const list = rows.filter( q => q.ticked && q.sigma > 0 ).map( q => q.sigma ).sort( ( a, b ) => a - b );
   return (list.length > 0) ? list[Math.floor( list.length/2 )] : NaN;
}

function MLRStackDoubtText( found )
{
   const d = MLRStackDoubt( found.rows );
   if ( !(d >= 0.005) )
      return "";
   return " Their light is known to about \u00B1" + (100*Math.min( d, 1 )).toFixed( 0 ) + " %" +
          ((d >= MLR_STACK_DOUBT_MUCH && found.nebula === true) ?
             ": nebula lies over them. Masters of this field through other filters would help (Other filters)." : ".");
}

/*
 * D319 (design 7.50): the sentence on the reflections around the star
 * (MLREdgesAround()).
 */
function MLRStackAroundText( around, stacked )
{
   if ( around === null || around === undefined )
      return "";
   const rows = around.rows;
   if ( rows.length === 0 )
      return " No reflection was found around the star itself." +
             ((stacked === false) ? " If the reflections look doubled, use Find stacked reflections first: one around the star is only found so." : "");
   const weak = rows.filter( q => q.weak );
   return ((rows.length === 1) ? " One reflection was found around the star itself, " : " " + rows.length + " reflections were found around the star itself, ") +
          MLRStarGhostSizesText( rows.map( q => q.R ) ) + " in radius: " + ((rows.length === 1) ? "it is" : "each is") + " drawn " +
          ((rows[0].places > 1) ? "at " + rows[0].places + " places, like the others, and" : "and") + " has a row of its own." +
          ((weak.length === 0) ? "" : (weak.length === rows.length) ? ((rows.length === 1) ? " It is weak: check it." : " All are weak: check them.") :
             " The one" + ((weak.length > 1) ? "s" : "") + " of " + MLRStarGhostSizesText( weak.map( q => q.R ) ) + ((weak.length > 1) ? " are" : " is") + " weak: check the result there.");
}

/*
 * D306: "the outer edge at 108 %, the hole's at 51 % of the measured size".
 */
function MLRStackEdgesSizes( stack )
{
   const P = v => (100*v).toFixed( 0 ) + " %";
   return "the outer edge at " + P( stack.outer[0] ) + ((stack.hole[0] > 0) ? ", the hole's at " + P( stack.hole[0] ) : "") +
          " of the pattern's radius";
}

/*
 * D299: the sentence on the vane shadows of what was found.
 */
function MLRStackVanesText( found )
{
   const s = found.stack;
   const v = found.vanes;
   let text = "";
   if ( v !== null && v !== undefined )
      text += " The vanes (" + v.anglesDeg.map( a => a.toFixed( 1 ) + "\u00B0" ).join( " and " ) + ") are drawn in every " + ((s.copies.length > 1) ? "donut" : "one of them") + ", " +
              ((v.found === true) ? "found in the reflections, " : "") +
              // D344: a profile's angles, set to what the image shows
              ((v.found !== true && v.turned !== undefined && Math.max( ...v.turned.map( Math.abs ) ) >= 0.1) ?
                 "turned by up to " + Math.max( ...v.turned.map( Math.abs ) ).toFixed( 1 ) + "\u00B0 to where the reflections show them, " : "") +
              (v.measured ? "crossing " + v.px.toFixed( 0 ) + " px from its middle and " + (100*v.depth).toFixed( 0 ) + " % dark, as measured in this image." :
                            "crossing in its hole: this image does not show them clearly.");
   else if ( s.hole[0] > 0 )
      text += " No vanes are drawn: their angles are not known (choose a telescope profile, or tick Draw vanes by hand under Vanes).";
   return text;
}

/*
 * D299: the line under the vane controls for a pattern (lattice) with
 * reflections drawn as stacked donuts; "" without them or without vanes.
 */
function MLRStackVaneLine( lattice, adjust )
{
   const stack = MLRAdjustStack( adjust, lattice, lattice.sourceId );
   const angles = MLRStackVaneAngles( lattice, adjust );
   if ( stack === null || stack.orders.length === 0 || angles.length === 0 || !(stack.hole[0] > 0) )
      return "";
   const drawn = MLRAdjustLattice( lattice, adjust, lattice.sourceId, stack );
   if ( drawn.vanes === null )
      return "Vane shadows ignored (strength 0).";
   const hand = MLRAdjustHandVanes( adjust ) !== null;
   const n = stack.orders.length;
   return "Vane shadows at " + angles.map( a => a.toFixed( 1 ) + "\u00B0" ).join( " and " ) +
          (hand ? " (drawn by hand)" : ((lattice.vanes === null || lattice.vanes === undefined || lattice.vanes.source === "found") ?
                                           " (found in the reflections)" : " (telescope profile)")) +
          // D306: one donut with fitted edges, or a stack's
          ((stack.copies.length === 1) ? ". In the " + ((n === 1) ? "reflection" : n + " reflections") + " with fitted edges they are drawn" :
             ". In the " + ((n === 1) ? "stacked reflection" : n + " stacked reflections") + " every donut has its own") +
          MLRVaneShiftText( drawn.vanes, drawn.discRadius ).replace( "each reflection", "the donut" ) + ", " + (100*drawn.vanes.depth).toFixed( 0 ) +
          " % dark" + ((drawn.vanes.assumed === true) ? ": this image does not show them clearly, so they cross in the donut's hole." :
                                                         ", as measured in this image.") +
          ((!hand && lattice.vanes !== null && lattice.vanes !== undefined && lattice.vanes.assumed === true) ? " In the others they are drawn soft." : "") +
          " Vane angle turns them, Vane shadows sets how dark they are, and 0 turns them off.";
}

/*
 * D297: the status line's hint that the reflections may be stacked ones: the
 * stacking log holds two camera orientations, and a removed pattern is
 * drawn at one place and was not searched yet (searched: the keys of those
 * that were). "" when there is nothing to say. exposures (D431): the log's
 * exposures are on this computer.
 */
function MLRStackHint( stacking, result, adjust, searched, exposures )
{
   if ( stacking === null || stacking === undefined || stacking.mixed !== true || !Array.isArray( stacking.groups ) )
      return "";
   const shares = [ 0, 180 ].map( turn => stacking.groups.filter( g => g.turn === turn ).reduce( ( s, g ) => s + g.share, 0 ) );
   if ( !(shares[0] >= 0.05) || !(shares[1] >= 0.05) )
      return "";
   const done = (adjust !== null && adjust !== undefined && adjust.stacks !== undefined) ? adjust.stacks : {};
   // D306: a pattern with fitted edges alone was not searched
   const One = key => done[key] === undefined || done[key].copies.length < 2;
   if ( !MLRStackPatterns( result, adjust ).some( p => !p.copies && One( p.key ) && (searched || []).indexOf( p.key ) < 0 ) )
      return "";
   return "The stacking log holds two camera orientations (" + shares.map( v => (100*v).toFixed( 0 ) + " %" ).join( ", " ) + " of the light): " +
          "each reflection can lie at two places, partly over itself. Under Adjust Individual Reflections, Find stacked reflections " +
          ((exposures === true) ? "measures them in the exposures themselves, which are on this computer." : "looks for them.");
}

#endif   // __MLRStack_js

// ----------------------------------------------------------------------------
// EOF MLRStack.js - Released 2027-01-01
