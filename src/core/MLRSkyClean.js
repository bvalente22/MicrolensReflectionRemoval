// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSkyClean.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.23
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The other filters' own reflections taken out of them before they tell the
 * nebula (design section 7.51, D321). A master through another filter has a
 * pattern of its own, at another spacing; what of it goes into the nebula
 * (MLRSky.js) comes out of the target as dark copies.
 *
 *    r = MLRSkyClean( images, options )
 *
 * images: the target first, then the others, each { cells (its stars taken
 * out), lambda (nm), broad (a broadband filter), from (the images its nebula
 * is worked out from) }. In each round
 *
 * 1. the nebula of every image from the others less their patterns so far,
 *    on cells twice as wide, and what is left of the image without it;
 * 2. where the pattern lies in that: a ladder of reflections about the
 *    brightest star (MLRSkyLadder()), by the light inside against that
 *    around them, taken only when it stands well above the same search on
 *    ladders turned against the sensor;
 * 3. the pattern itself (MLRSkyPattern()): per kind of order one profile over
 *    the radius with two terms round it (a broadband reflection is drawn out
 *    away from the star), never negative.
 *
 * Nothing here touches the corrected image by itself.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSkyClean_js
#define __MLRSkyClean_js

#include "MLRMetadata.js"
#include "MLRNumerics.js"
#include "MLRSky.js"

var MLR_SKYCLEAN = {
   rounds: 2,
   coarse: 2,              // the search's cells, in cells of the maps given to it
   orders: 3,              // the farthest order looked for, and drawn
   calm: 6,                // the blocks (search cells) in which the unevenness is measured: uneven ones count less
   least: 0.35,            // of a reflection's body and surround in the frame, to count in the search
   body: [ 0.62, 0.93 ],   // radii of the light inside the edge, and outside it
   around: [ 1.05, 1.18 ],
   ring: [ 1.15, 1.85, 0.85 ],     // of the hole's radius: the light outside its edge, from and to, and inside it
   holes: [ 0.45, 0.33, 0 ],       // the holes tried where the telescope's is not known, radii
   size: [ 0.87, 1.09, 1.04 ],     // the radii tried, of the one the focal ratio gives, the last a ratio
   wide: 28,               // a radius of more cells than this is looked for on cells twice as wide
   step: [ 0.10, 0.75, 1.015 ],    // the spacings tried (of the image's width), the last a ratio
   off: 0.3,               // the farthest the pattern's middle lies from the star, radii
   offStep: 0.06,
   offGuided: 0.09,        // from where the first pattern found has it
   deep: 1.7,              // the most the depth of the reflecting surface differs from that one's
   turns: [ 15, 22.5, 30, 37.5 ],  // degrees the ladders without a pattern are turned by
   take: 1.35,             // the best score over the best of the turned ladders
   leastScore: [ 4.6, 3.4 ],       // and the least itself; the least at another image's depth
   guide: 1.8,             // the same for one that says where the others' lie
   same: [ 0.02, 0.75 ],   // a weak ladder of another one's depth: this near to it, and at least this share of the best score
   // the ladder laid on the edges
   edgeArcs: 24,           // arcs round a reflection
   edgeBands: [ 0.24, 0.14, 0.08 ],    // how far the light is looked at on each side, radii: one after the other
   edgeCount: 0.7,         // of the usual arc's step: 3 of these are the most one counts
   edgeSizes: [ 0.80, 1.12 ],      // the radii possible, of the one the focal ratio gives
   far: 1.2,               // nothing is measured nearer the star than this many radii
   // the pattern in rings
   bins: 56,
   reach: 1.4,             // radii
   ground: 1.2,            // the light from here on is the ground
   drawn: 1.16,            // nothing is drawn past this
   cells: 100,             // the least in a ring
   passes: 4,
   edgeLight: [ 0.72, 0.94, 1.02, 1.26 ],  // radii: the bands inside and outside the edge
   edgeSeen: 9,            // directions (of 24) in which both must be seen
   edgeShare: 0.7          // what the step shows of a reflection's light, at least
};

/*
 * The spacing's sine for a filter: lambda over the pitch.
 */
function MLRSkySine( lambda, pitch )
{
   return lambda/1000/pitch;
}

/*
 * The wavelengths (nm) at which the reflections of an image's channels lie, by
 * its filter's name; 0 for one that is not known, or that passes every colour:
 * its reflections are drawn out too far to be found. The broadband ones are the
 * middles of the usual filters: only the search starts from them.
 */
function MLRSkyWavelengths( filter, channels )
{
   if ( channels === 3 )
      return [ 635, 535, 450 ];
   const f = MLRLookupFilter( filter, null );
   const broad = { R: 635, G: 535, B: 450 }[f.id];
   return new Array( channels ).fill( (f.lambdaNm > 0) ? f.lambdaNm : ((broad !== undefined) ? broad : 0) );
}

/*
 * The brightest star of an image: where its cells with the stars stand
 * highest above those without them: { x, y } (cells).
 */
function MLRSkyBrightest( cells, starless, w, h )
{
   const d = new Float64Array( w*h );
   for ( let q = 0; q < d.length; ++q )
      d[q] = Math.max( 0, cells[q] - starless[q] );
   const s = MLRSkyBox( new Float64Array( d ), w, h, 5, false );
   let best = 0;
   for ( let q = 1; q < s.length; ++q )
      if ( s[q] > s[best] )
         best = q;
   const x0 = best%w;
   const y0 = Math.floor( best/w );
   let sum = 0;
   let x = 0;
   let y = 0;
   for ( let j = Math.max( 0, y0 - 5 ); j <= Math.min( h - 1, y0 + 5 ); ++j )
      for ( let i = Math.max( 0, x0 - 5 ); i <= Math.min( w - 1, x0 + 5 ); ++i )
      {
         sum += d[j*w + i];
         x += i*d[j*w + i];
         y += j*d[j*w + i];
      }
   return (sum > 0) ? { x: x/sum, y: y/sum } : { x: x0, y: y0 };
}

/*
 * A map averaged over n x n cells; cells that weigh nothing are left out:
 * { value, weight, w, h }.
 */
function MLRSkyCoarse( a, weight, w, h, n )
{
   const cw = Math.floor( w/n );
   const ch = Math.floor( h/n );
   const value = new Float64Array( cw*ch );
   const sum = new Float64Array( cw*ch );
   for ( let y = 0; y < ch*n; ++y )
   {
      const row = Math.floor( y/n )*cw;
      for ( let x = 0; x < cw*n; ++x )
      {
         const g = weight[y*w + x];
         if ( g > 0 )
         {
            const c = row + Math.floor( x/n );
            value[c] += g*a[y*w + x];
            sum[c] += g;
         }
      }
   }
   for ( let c = 0; c < value.length; ++c )
   {
      if ( sum[c] > 0 )
         value[c] /= sum[c];
      sum[c] /= n*n;
   }
   return { value, weight: sum, w: cw, h: ch };
}

/*
 * The weights of a coarse map less where it is uneven from one cell to the
 * next (a star's streaks, bright nebula that is not shared).
 */
function MLRSkyCalm( m )
{
   const { w, h } = m;
   const n = MLR_SKYCLEAN.calm;
   const bw = Math.ceil( w/n );
   const bh = Math.ceil( h/n );
   const sum = new Float64Array( bw*bh );
   const count = new Float64Array( bw*bh );
   for ( let y = 2; y < h; ++y )
      for ( let x = 2; x < w; ++x )
      {
         const q = y*w + x;
         if ( !(m.weight[q] > 0.5 && m.weight[q - 2] > 0.5 && m.weight[q - 2*w] > 0.5) )
            continue;
         const b = Math.floor( y/n )*bw + Math.floor( x/n );
         sum[b] += Math.pow( m.value[q] - m.value[q - 2], 2 ) + Math.pow( m.value[q] - m.value[q - 2*w], 2 );
         ++count[b];
      }
   const all = [];
   for ( let b = 0; b < sum.length; ++b )
      if ( count[b] > 0 )
         all.push( sum[b] /= count[b] );
   if ( all.length === 0 )
      return m;
   const usual = MLRMedian( all );
   MLRSkyBox( sum, bw, bh, 3, true );
   const weight = m.weight.map( ( g, q ) => g/(1 + sum[Math.floor( Math.floor( q/w )/n )*bw + Math.floor( (q % w)/n )]/Math.max( 1e-30, usual )) );
   return { value: m.value, weight, w, h };
}

/*
 * Adds to a row the sums of up to four spans of cells, from the running sums X
 * along the rows: at[k] and at[k + 1] are a span's two ends for the row's first
 * cell, the next spans' behind them. The order of the additions is the spans'.
 */
function MLRSkyAddSpans( row, X, at, k )
{
   const n = row.length;
   const a0 = at[k];
   const b0 = at[k + 1];
   if ( k + 8 > at.length )
   {
      for ( ; k < at.length; k += 2 )
      {
         const a = at[k];
         const b = at[k + 1];
         for ( let x = 0; x < n; ++x )
            row[x] += X[b + x] - X[a + x];
      }
      return;
   }
   const a1 = at[k + 2];
   const b1 = at[k + 3];
   const a2 = at[k + 4];
   const b2 = at[k + 5];
   const a3 = at[k + 6];
   const b3 = at[k + 7];
   for ( let x = 0; x < n; ++x )
      row[x] = row[x] + (X[b0 + x] - X[a0 + x]) + (X[b1 + x] - X[a1 + x]) + (X[b2 + x] - X[a2 + x]) + (X[b3 + x] - X[a3 + x]);
}

/*
 * For a radius R (cells of map m) what a reflection centred on each cell of
 * the map, and pad cells around it, would show: the step of the light across
 * its outer edge and, with a hole (radii; 0: none), across the hole's edge:
 * { edges: [ { step (of its usual size; 0 where too little of it is seen), ok } ],
 * pad, w, h }. star { x, y } (cells): what lies about it does not count. outer:
 * a Map in which the outer edges are kept by the map and the radius (the same
 * for every hole), or null.
 */
function MLRSkyBodies( m, R, pad, hole, star, outer )
{
   const { w, h } = m;
   // the map with room around it, and its running sums along the rows
   const S = MLR_SKYCLEAN;
   const reach = Math.ceil( S.around[1]*R ) + 1;
   const W = w + 2*pad;
   const H = h + 2*pad;
   const P = W + 2*reach + 1;
   const Q = H + 2*reach;
   const A = new Float64Array( P*Q );
   const B = new Float64Array( P*Q );
   const far = S.far*R;
   for ( let y = 0; y < h; ++y )
   {
      const row = (y + pad + reach)*P + pad + reach + 1;
      let a = 0;
      let b = 0;
      for ( let x = 0; x < w; ++x )
      {
         const d = (x - star.x)*(x - star.x) + (y - star.y)*(y - star.y);
         // Math.hypot() (slow) only where the square is too near to say
         if ( (Math.abs( d - far*far ) > 1e-6*far*far) ? d > far*far : Math.hypot( x - star.x, y - star.y ) > far )
         {
            a += m.value[y*w + x]*m.weight[y*w + x];
            b += m.weight[y*w + x];
         }
         A[row + x] = a;
         B[row + x] = b;
      }
      for ( let q = row + w; q < (y + pad + reach + 1)*P; ++q )
      {
         A[q] = a;
         B[q] = b;
      }
   }
   const Ring = ( r0, r1 ) =>
   {
      const sum = new Float64Array( W*H );
      const count = new Float64Array( W*H );
      let area = 0;
      const spans = [];       // [ row, from, to ], the rows in their order
      const Span = ( j, from, to ) =>
      {
         const a = Math.round( from + 0.5 );
         const b = Math.round( to + 0.5 );
         if ( b <= a )
            return;
         area += b - a;
         spans.push( [ j, a, b ] );
      };
      for ( let j = -Math.floor( r1 ); j <= Math.floor( r1 ); ++j )
      {
         const outer = Math.sqrt( r1*r1 - j*j );
         if ( r0*r0 - j*j > 0 )
         {
            const inner = Math.sqrt( r0*r0 - j*j );
            Span( j, -outer, -inner );
            Span( j, inner, outer );
         }
         else
            Span( j, -outer, outer );
      }
      // row by row of the answer, four spans at a time: every cell adds them up in their order
      for ( let y = 0; y < H; ++y )
      {
         const to = sum.subarray( y*W, y*W + W );
         const many = count.subarray( y*W, y*W + W );
         const at = [];
         for ( const [ j, from, end ] of spans )
            if ( y + j >= pad && y + j < pad + h )
               at.push( (y + reach + j)*P + reach + from, (y + reach + j)*P + reach + end );
         for ( let k = 0; k < at.length; k += 8 )
         {
            MLRSkyAddSpans( to, A, at, k );
            MLRSkyAddSpans( many, B, at, k );
         }
      }
      return { sum, count, area };
   };
   // (one map is asked for many radii)
   const usual = (m.usual !== undefined) ? m.usual : (m.usual = MLRMedian( Array.from( m.weight ).filter( v => v > 0 ) ));
   const Edge = ( light, dark ) =>
   {
      const a = Ring( light[0]*R, light[1]*R );
      const b = Ring( dark[0]*R, dark[1]*R );
      const step = new Float32Array( W*H );
      const ok = new Uint8Array( W*H );
      const some = [];
      for ( let q = 0; q < W*H; ++q )
         if ( a.count[q] >= S.least*a.area*usual && b.count[q] >= S.least*b.area*usual )
         {
            step[q] = a.sum[q]/a.count[q] - b.sum[q]/b.count[q];
            ok[q] = 1;
            if ( (q & 3) === 0 )
               some.push( Math.abs( step[q] ) );
         }
      const sigma = (some.length > 20) ? 1.4826*MLRMedian( some ) : 0;
      if ( sigma > 0 )
         for ( let q = 0; q < step.length; ++q )
            step[q] /= sigma;
      return { step, ok };
   };
   const key = m.n + " " + R;
   const known = (outer !== null) ? outer.get( key ) : undefined;
   const edges = [ (known !== undefined) ? known : Edge( S.body, S.around ) ];
   if ( outer !== null )
      outer.set( key, edges[0] );
   if ( hole > 0 )
      edges.push( Edge( [ S.ring[0]*hole, S.ring[1]*hole ], [ 0, S.ring[2]*hole ] ) );
   return { edges, pad, w: W, h: H };
}

/*
 * The orders of a ladder up to the farthest used, without the star's own.
 */
function MLRSkyOrders()
{
   const n = MLR_SKYCLEAN.orders;
   const list = [];
   for ( let a = -n; a <= n; ++a )
      for ( let b = -n; b <= n; ++b )
         if ( a !== 0 || b !== 0 )
            list.push( [ a, b ] );
   return list;
}

/*
 * Where an order lies from the pattern's middle: [ x, y ] in units of the
 * spacing D, for the sine s of the first order, turned by angle.
 */
function MLRSkyPlace( m, n, s, angle )
{
   const q = 1/Math.sqrt( Math.max( 0.05, 1 - (m*m + n*n)*s*s ) );
   const c = Math.cos( angle );
   const d = Math.sin( angle );
   return [ q*(m*c - n*d), q*(m*d + n*c) ];
}

/*
 * The maps the ladders are looked for in (MLRSkyLadder(), MLRSkyLadderFine()):
 * a (cells, weight 0 where nothing counts) on wider cells, each twice as wide
 * as the one before.
 */
function MLRSkySearchMaps( a, weight, w, h )
{
   return [ 1, 2, 4 ].map( k =>
   {
      const n = k*MLR_SKYCLEAN.coarse;
      return Object.assign( MLRSkyCalm( MLRSkyCoarse( a, weight, w, h, n ) ), { n } );
   } );
}

/*
 * The one of them for a radius (cells of a).
 */
function MLRSkySearchMap( maps, R )
{
   return maps.find( m => R/m.n <= MLR_SKYCLEAN.wide ) || maps[maps.length - 1];
}

/*
 * What a step (of its usual size) counts: beyond 3 hardly more, but always a
 * little, so that a strong pattern still has one best place.
 */
function MLRSkyVote( s )
{
   const a = Math.abs( s );
   return (a <= 3) ? s : Math.sign( s )*(3 + 0.1*Math.min( a - 3, 10 ));
}

/*
 * The ladder of a map (MLRSkySearchMaps()): options { star { x, y } (cells of
 * the maps), sine, ratio (a reflection's radius over the spacing, from the
 * focal ratio), hole (of a reflection, radii; 0: none), guide (a ladder of
 * another image, whose middle lies about where this one's does; or null),
 * same (true: of the guide's depth), outer (MLRSkyBodies()'s; or null) }.
 * Returns { D, R, x, y (the middle; cells), score, count, none (the turned
 * ladders' best), taken }.
 */
function MLRSkyLadder( maps, options )
{
   const S = MLR_SKYCLEAN;
   const orders = MLRSkyOrders();
   const guide = options.guide;
   const width = maps[0].w*maps[0].n;
   // the spacings that are possible (cells), by the guide's depth when there is one
   const deep = (options.same === true) ? 1 + S.same[0] : S.deep;
   const D0 = Math.max( S.step[0]*width, (guide !== null) ? guide.D/guide.sine*options.sine/deep : 0 );
   const D1 = Math.min( S.step[1]*width, (guide !== null) ? guide.D/guide.sine*options.sine*deep : Infinity );
   const off = [ 0, 1 ].map( k => (guide !== null) ? ((k === 0) ? guide.x - options.star.x : guide.y - options.star.y)/guide.R : 0 );
   const many = Math.round( ((guide !== null) ? S.offGuided : S.off)/S.offStep );
   const angles = [ 0 ].concat( S.turns.map( t => t*Math.PI/180 ) );
   const best = angles.map( () => ( { score: 0, count: 0, D: 0, R: 0, x: 0, y: 0 } ) );
   for ( let size = Math.max( 4*maps[0].n, S.size[0]*options.ratio*D0 ); size <= S.size[1]*options.ratio*D1; size *= S.size[2] )
   {
      const map = MLRSkySearchMap( maps, size );
      const n = map.n;
      const R = size/n;
      const star = { x: (options.star.x + 0.5)/n - 0.5, y: (options.star.y + 0.5)/n - 0.5 };
      const pad = Math.ceil( 0.5*R );
      const b = MLRSkyBodies( map, R, pad, options.hole, star, MLROption( options, "outer", null ) );
      // what each cell of an edge counts; NaN: too little of it is seen
      const votes = b.edges.map( e =>
      {
         const v = new Float64Array( e.step.length ).fill( NaN );
         for ( let q = 0; q < v.length; ++q )
            if ( e.ok[q] === 1 )
               v[q] = MLRSkyVote( e.step[q] );
         return v;
      } );
      MLRHeartbeat( "clean" );
      for ( let D = Math.max( R/(options.ratio*S.size[1]), D0/n ); D <= Math.min( R/(options.ratio*S.size[0]), D1/n ); D *= S.step[2] )
         for ( let t = 0; t < angles.length; ++t )
         {
            const at = orders.map( ( [ u, v ] ) => MLRSkyPlace( u, v, options.sine, angles[t] ).map( p => p*D ) );
            const dx = Float64Array.from( at, p => p[0] );
            const dy = Float64Array.from( at, p => p[1] );
            for ( let i = -many; i <= many; ++i )
               for ( let j = -many; j <= many; ++j )
               {
                  const x = star.x + (off[0] + i*S.offStep)*R;
                  const y = star.y + (off[1] + j*S.offStep)*R;
                  let sum = 0;
                  let count = 0;
                  for ( let k = 0; k < dx.length; ++k )
                  {
                     const px = Math.round( x + dx[k] ) + pad;
                     const py = Math.round( y + dy[k] ) + pad;
                     if ( px < 0 || py < 0 || px >= b.w || py >= b.h )
                        continue;
                     // no single place decides
                     for ( let e = 0; e < votes.length; ++e )
                     {
                        const vote = votes[e][py*b.w + px];
                        if ( vote === vote )
                        {
                           sum += vote;
                           ++count;
                        }
                     }
                  }
                  if ( count < 3*b.edges.length )
                     continue;
                  const score = sum/Math.sqrt( count );
                  if ( score > best[t].score )
                     best[t] = { score, count, D: D*n, R: R*n, x: (x + 0.5)*n - 0.5, y: (y + 0.5)*n - 0.5 };
               }
         }
      MLRHeartbeat( "clean" );
   }
   const none = Math.max( ...best.slice( 1 ).map( q => q.score ) );
   return Object.assign( best[0], { none, taken: best[0].score > S.take*none && best[0].score > S.leastScore[(options.same === true) ? 1 : 0], sine: options.sine } );
}

/*
 * A ladder found, its spacing, middle and size in finer steps than the
 * search's: a new one with the same score, none and taken.
 */
function MLRSkyLadderFine( maps, ladder, options )
{
   const map = maps[0];
   const n = map.n;
   const orders = MLRSkyOrders();
   const star = { x: (options.star.x + 0.5)/n - 0.5, y: (options.star.y + 0.5)/n - 0.5 };
   const At = u => (u + 0.5)/n - 0.5;
   let best = null;
   for ( const share of [ 0.955, 0.985, 1.015, 1.045 ] )
   {
      const R = share*ladder.R/n;
      const pad = Math.ceil( 0.5*R );
      const b = MLRSkyBodies( map, R, pad, options.hole, star, null );
      MLRHeartbeat( "clean" );
      const Score = ( D, x, y ) =>
      {
         let sum = 0;
         let count = 0;
         for ( const [ u, v ] of orders )
         {
            const p = MLRSkyPlace( u, v, options.sine, 0 );
            const px = x + p[0]*D + pad;
            const py = y + p[1]*D + pad;
            const i = Math.floor( px );
            const j = Math.floor( py );
            if ( i < 0 || j < 0 || i + 1 >= b.w || j + 1 >= b.h )
               continue;
            const q = j*b.w + i;
            const fx = px - i;
            const fy = py - j;
            for ( const e of b.edges )
               if ( e.ok[q] === 1 && e.ok[q + 1] === 1 && e.ok[q + b.w] === 1 && e.ok[q + b.w + 1] === 1 )
               {
                  const s = (1 - fy)*((1 - fx)*e.step[q] + fx*e.step[q + 1]) + fy*((1 - fx)*e.step[q + b.w] + fx*e.step[q + b.w + 1]);
                  sum += MLRSkyVote( s );
                  ++count;
               }
         }
         return (count >= 3*b.edges.length) ? sum/Math.sqrt( count ) : 0;
      };
      let p = [ ladder.D/n, At( ladder.x ), At( ladder.y ) ];
      let score = Score( ...p );
      for ( let step = 1; step > 0.1; )
      {
         let better = null;
         for ( const d of [ [ 1, 0, 0 ], [ -1, 0, 0 ], [ 0, 1, 0 ], [ 0, -1, 0 ], [ 0, 0, 1 ], [ 0, 0, -1 ] ] )
         {
            const there = [ p[0]*(1 + 0.012*step*d[0]), p[1] + 0.04*R*step*d[1], p[2] + 0.04*R*step*d[2] ];
            const s = Score( ...there );
            if ( s > score && (better === null || s > better.s) )
               better = { s, there };
         }
         if ( better === null )
            step *= 0.6;
         else
         {
            p = better.there;
            score = better.s;
         }
      }
      if ( best === null || score > best.score )
         best = { score, D: p[0]*n, R: R*n, x: (p[1] + 0.5)*n - 0.5, y: (p[2] + 0.5)*n - 0.5 };
   }
   return Object.assign( {}, ladder, { D: best.D, R: best.R, x: best.x, y: best.y } );
}

/*
 * A ladder laid on the edges of its reflections: their outer circle, seen in
 * arcs, each the light just inside it against that just outside, first over a
 * wide band, then over narrow ones. The search's score has the light of whole
 * reflections and is a few per cent off. a, weight: the cells the pattern is
 * measured on. A new ladder with edge: the sum of the arcs' steps over its
 * error; the one given when nothing holds it.
 */
function MLRSkyLadderEdges( a, weight, w, h, ladder, options )
{
   const S = MLR_SKYCLEAN;
   const [ r0, r1 ] = S.edgeSizes.map( v => v*options.ratio );     // of the spacing
   const smooth = MLRSkyBox( Float64Array.from( a ), w, h, 3, false );
   const orders = MLRSkyOrders();
   const arcs = S.edgeArcs;
   const dirs = [];
   for ( let k = 0; k < 3*arcs; ++k )
      dirs.push( [ Math.cos( (k + 0.5)*2*Math.PI/(3*arcs) ), Math.sin( (k + 0.5)*2*Math.PI/(3*arcs) ) ] );
   const Steps = ( D, x, y, R, band, angle ) =>
   {
      const list = [];
      const far = Math.pow( S.far*R, 2 );
      const out = band.map( v => 1 + v );
      const into = band.map( v => 1 - v );
      const Mean = ( px, py, k, radii ) =>
      {
         let sum = 0;
         for ( let i = 3*k; i < 3*k + 3; ++i )
            for ( const r of radii )
            {
               const X = px + r*R*dirs[i][0];
               const Y = py + r*R*dirs[i][1];
               const u = Math.floor( X );
               const v = Math.floor( Y );
               if ( u < 0 || v < 0 || u + 1 >= w || v + 1 >= h || (X - options.star.x)*(X - options.star.x) + (Y - options.star.y)*(Y - options.star.y) < far )
                  return NaN;
               const q = v*w + u;
               if ( !(weight[q] > 0 && weight[q + 1] > 0 && weight[q + w] > 0 && weight[q + w + 1] > 0) )
                  return NaN;
               const fx = X - u;
               const fy = Y - v;
               sum += (1 - fy)*((1 - fx)*smooth[q] + fx*smooth[q + 1]) + fy*((1 - fx)*smooth[q + w] + fx*smooth[q + w + 1]);
            }
         return sum/(3*radii.length);
      };
      for ( const [ m, n ] of orders )
      {
         const p = MLRSkyPlace( m, n, options.sine, angle );
         const px = x + p[0]*D;
         const py = y + p[1]*D;
         if ( px < -R || py < -R || px > w + R || py > h + R )
            continue;
         for ( let k = 0; k < arcs; ++k )
         {
            const s = Mean( px, py, k, into ) - Mean( px, py, k, out );
            if ( s === s )
               list.push( s );
         }
      }
      return list;
   };
   let p = [ ladder.D, ladder.x, ladder.y, ladder.R ];
   let edge = 0;
   for ( const wide of S.edgeBands )
   {
      const band = [ 0.25*wide, 0.6*wide, wide ];
      const none = [];
      for ( const t of S.turns )
         for ( const s of Steps( p[0], p[1], p[2], p[3], band, t*Math.PI/180 ) )
            none.push( Math.abs( s ) );
      if ( none.length < 2*arcs )
         return ladder;
      // counted so that the usual arc of the pattern itself still says where its edge is sharpest
      p[3] = Math.min( r1*p[0], Math.max( r0*p[0], p[3] ) );
      const seen = Steps( p[0], p[1], p[2], p[3], band, 0 );
      const usual = Math.max( 1.4826*MLRMedian( none ), (seen.length > 0) ? S.edgeCount*MLRMedian( seen ) : 0 );
      const Score = v =>
      {
         if ( !(v[3] >= r0*v[0] && v[3] <= r1*v[0]) )
            return -Infinity;
         const list = Steps( v[0], v[1], v[2], v[3], band, 0 );
         let sum = 0;
         for ( const s of list )
            sum += MLRSkyVote( s/usual );
         return (list.length >= 2*arcs) ? sum/Math.sqrt( list.length ) : -Infinity;
      };
      let score = Score( p );
      const scale = [ 0.25*wide*p[3]/2, 0.5*wide*p[3], 0.5*wide*p[3], 0.5*wide*p[3] ];
      const moves = [];
      for ( let k = 0; k < 4; ++k )
         for ( const s of [ -1, 1 ] )
            moves.push( [ 0, 1, 2, 3 ].map( j => (j === k) ? s : 0 ) );
      // the spacing with the middle, and with the size
      for ( const s of [ -1, 1 ] )
         moves.push( [ s, s, 0, 0 ], [ s, -s, 0, 0 ], [ s, 0, s, 0 ], [ s, 0, -s, 0 ], [ s, 0, 0, s ], [ s, 0, 0, -s ] );
      for ( let step = 2; step > 0.15; )
      {
         let better = null;
         for ( const d of moves )
         {
            const there = p.map( ( v, k ) => v + step*scale[k]*d[k] );
            const s = Score( there );
            if ( s > score + 1e-9 && (better === null || s > better.s) )
               better = { s, there };
         }
         MLRHeartbeat( "clean" );
         if ( better === null )
            step *= 0.6;
         else
         {
            p = better.there;
            score = better.s;
         }
      }
      edge = score;
   }
   return Object.assign( {}, ladder, { D: p[0], x: p[1], y: p[2], R: p[3], edge } );
}

/*
 * The places of a ladder's reflections that reach into a frame w x h (cells),
 * by the kind of their order: { "a,b": [ { x, y, cos, sin (away from the
 * middle) } ] }.
 */
function MLRSkyPlaces( ladder, sine, w, h )
{
   const out = {};
   const far = MLR_SKYCLEAN.drawn*ladder.R;
   for ( const [ m, n ] of MLRSkyOrders() )
   {
      const p = MLRSkyPlace( m, n, sine, 0 );
      const x = ladder.x + p[0]*ladder.D;
      const y = ladder.y + p[1]*ladder.D;
      if ( x < -far || y < -far || x > w - 1 + far || y > h - 1 + far )
         continue;
      const a = Math.abs( m );
      const b = Math.abs( n );
      const key = Math.max( a, b ) + "," + Math.min( a, b );
      const d = Math.hypot( p[0], p[1] );
      (out[key] = out[key] || []).push( { x, y, cos: p[0]/d, sin: p[1]/d } );
   }
   return out;
}

/*
 * The light of one reflection by the step across its outer edge, over a smooth
 * background (a plane and its curvature, the same on both sides): its mean
 * round the edge, or null when too little of the edge is seen. Nebula wider
 * than the bands is not taken for light, as it is where only the inside and
 * the ground are held against each other. p: MLRSkyPlaces()'s.
 */
function MLRSkyEdgeLight( a, weight, w, h, p, R, star )
{
   const S = MLR_SKYCLEAN;
   const [ r0, r1, r2, r3 ] = S.edgeLight.map( v => v*R );
   const terms = [];
   const light = [];
   const angles = new Uint8Array( 24 );
   for ( let y = Math.max( 0, Math.ceil( p.y - r3 ) ); y <= Math.min( h - 1, Math.floor( p.y + r3 ) ); ++y )
      for ( let x = Math.max( 0, Math.ceil( p.x - r3 ) ); x <= Math.min( w - 1, Math.floor( p.x + r3 ) ); ++x )
      {
         const u = x - p.x;
         const v = y - p.y;
         const r = Math.sqrt( u*u + v*v );
         if ( r < r0 || r > r3 || (r > r1 && r < r2) || !(weight[y*w + x] > 0) || Math.hypot( x - star.x, y - star.y ) <= S.far*R )
            continue;
         const c = (u*p.cos + v*p.sin)/r;
         const into = (r <= r1) ? 1 : 0;
         angles[Math.min( 23, Math.floor( (Math.atan2( v, u )/Math.PI + 1)*12 ) )] |= (into === 1) ? 1 : 2;
         terms.push( into, into*c, into*(2*c*c - 1), 1, u/R, v/R, u*u/(R*R), v*v/(R*R), u*v/(R*R) );
         light.push( a[y*w + x] );
      }
   if ( angles.reduce( ( s, v ) => s + ((v === 3) ? 1 : 0), 0 ) < S.edgeSeen )
      return null;
   const n = 9;
   let c = null;
   let size = 0;
   for ( let pass = 0; pass < S.passes; ++pass )
   {
      const N = new Float64Array( n*n );
      const b = new Float64Array( n );
      const off = [];
      const Off = i =>
      {
         let s = light[i];
         for ( let j = 0; j < n; ++j )
            s -= c[j]*terms[i*n + j];
         return s;
      };
      for ( let i = 0; i < light.length; ++i )
      {
         const e = (size > 0) ? Off( i )/(3*size) : 0;
         const g = 1/(1 + e*e*e*e);
         for ( let j = 0; j < n; ++j )
         {
            const v = g*terms[i*n + j];
            b[j] += v*light[i];
            for ( let k = 0; k < n; ++k )
               N[j*n + k] += v*terms[i*n + k];
         }
      }
      c = MLRSkySolve( N, b, n, 1e-6 );
      for ( let i = 0; i < light.length; i += 1 + Math.floor( light.length/20000 ) )
         off.push( Math.abs( Off( i ) ) );
      size = 1.4826*MLRMedian( off );
      MLRHeartbeat( "clean" );
   }
   return c[0];
}

/*
 * The light of a ladder's reflections, by the kind of their order, measured
 * in rings on a (cells less their nebula; weight 0 where nothing counts):
 * { ladder, sine, kinds: { "a,b": [ mean, cos, cos 2 ] (each per ring) } }, the
 * angle counted from the direction away from the pattern's middle.
 */
function MLRSkyPattern( a, weight, w, h, ladder, options )
{
   const S = MLR_SKYCLEAN;
   const R = ladder.R;
   const bins = S.bins;
   const star = options.star;
   const places = MLRSkyPlaces( ladder, options.sine, w, h );
   const kinds = {};
   for ( const key in places )
   {
      // the cells of all of them: which ring, the angle's cosine, the light over the ground
      const ring = [];
      const cos = [];
      const light = [];
      const g = [];
      let seen = 0;
      for ( const p of places[key] )
      {
         const from = ring.length;
         const ground = [];
         const x0 = Math.max( 0, Math.ceil( p.x - S.reach*R ) );
         const x1 = Math.min( w - 1, Math.floor( p.x + S.reach*R ) );
         const y0 = Math.max( 0, Math.ceil( p.y - S.reach*R ) );
         const y1 = Math.min( h - 1, Math.floor( p.y + S.reach*R ) );
         for ( let y = y0; y <= y1; ++y )
            for ( let x = x0; x <= x1; ++x )
            {
               const q = y*w + x;
               const dx = x - p.x;
               const dy = y - p.y;
               const r = Math.sqrt( dx*dx + dy*dy );
               if ( !(weight[q] > 0) || r >= S.reach*R || Math.hypot( x - star.x, y - star.y ) <= S.far*R )
                  continue;
               ring.push( Math.floor( r/(S.reach*R)*bins ) );
               cos.push( (dx*p.cos + dy*p.sin)/Math.max( r, 1e-6 ) );
               light.push( a[q] );
               g.push( weight[q] );
               if ( r > S.ground*R )
                  ground.push( a[q] );
            }
         MLRHeartbeat( "clean" );
         // a sliver, or one without its ground, says nothing
         if ( ring.length - from < 0.1*Math.PI*S.reach*S.reach*R*R || ground.length < S.cells )
         {
            for ( const list of [ ring, cos, light, g ] )
               list.length = from;
            continue;
         }
         ++seen;
         const base = MLRMedian( ground );
         for ( let i = from; i < light.length; ++i )
            light[i] -= base;
      }
      // one piece of a far kind tells too little
      if ( seen === 0 || (seen < 2 && Number( key[0] ) > 2) )
         continue;
      const n = ring.length;
      const c = [ new Float64Array( bins ), new Float64Array( bins ), new Float64Array( bins ) ];
      const some = [];
      const Off = i => light[i] - c[0][ring[i]] - c[1][ring[i]]*cos[i] - c[2][ring[i]]*(2*cos[i]*cos[i] - 1);
      let size = 0;
      for ( let pass = 0; pass < S.passes; ++pass )
      {
         const N = new Float64Array( 9*bins );
         const count = new Float64Array( bins );
         for ( let i = 0; i < n; ++i )
         {
            const e = (size > 0) ? Off( i )/(3*size) : 0;
            const v = g[i]/(1 + e*e*e*e);
            const k = 9*ring[i];
            const c1 = cos[i];
            const c2 = 2*c1*c1 - 1;
            ++count[ring[i]];
            N[k] += v;
            N[k + 1] += v*c1;
            N[k + 2] += v*c2;
            N[k + 3] += v*c1*c1;
            N[k + 4] += v*c1*c2;
            N[k + 5] += v*c2*c2;
            N[k + 6] += v*light[i];
            N[k + 7] += v*light[i]*c1;
            N[k + 8] += v*light[i]*c2;
         }
         for ( let b = 0; b < bins; ++b )
         {
            const s = N.subarray( 9*b, 9*b + 9 );
            const u = (count[b] >= S.cells) ? MLRSkySolve( Float64Array.from( [ s[0], s[1], s[2], s[1], s[3], s[4], s[2], s[4], s[5] ] ), Float64Array.from( [ s[6], s[7], s[8] ] ), 3, 1e-2 ) : [ 0, 0, 0 ];
            for ( let k = 0; k < 3; ++k )
               c[k][b] = u[k];
         }
         some.length = 0;
         for ( let i = 0; i < n; i += 1 + Math.floor( n/20000 ) )
            some.push( Math.abs( Off( i ) ) );
         size = 1.4826*MLRMedian( some );
         MLRHeartbeat( "clean" );
      }
      // a reflection only adds light, and ends at its edge
      for ( let b = 0; b < bins; ++b )
      {
         const most = ((b + 0.5)/bins*S.reach < S.drawn) ? Math.max( 0, c[0][b] ) : 0;
         c[0][b] = most;
         c[1][b] = Math.max( -most, Math.min( most, c[1][b] ) );
         c[2][b] = Math.max( -most, Math.min( most, c[2][b] ) );
      }
      kinds[key] = c;
      // the far kinds have one or two places, and nebula there would pass for
      // their light: no more of it than the step across their edges shows
      if ( Number( key[0] ) + Number( key[2] ) > 2 )
      {
         const seenAt = places[key].map( p => MLRSkyEdgeLight( a, weight, w, h, p, R, star ) ).filter( v => v !== null ).sort( ( p, q ) => p - q );
         const body = c[0].slice( Math.floor( S.edgeLight[0]/S.reach*bins ), Math.floor( S.edgeLight[1]/S.reach*bins ) );
         const mean = body.reduce( ( s, v ) => s + v/body.length, 0 );
         if ( seenAt.length > 0 && mean > 0 )
         {
            const share = Math.max( 0, Math.min( 1, seenAt[Math.floor( (seenAt.length - 1)/2 )]/(S.edgeShare*mean) ) );
            for ( const part of c )
               for ( let b = 0; b < bins; ++b )
                  part[b] *= share;
         }
      }
   }
   return { ladder, sine: options.sine, kinds };
}

/*
 * A pattern (MLRSkyPattern(), measured on cells) drawn on a map w x h whose
 * cells are 1/finer as wide.
 */
function MLRSkyPatternDraw( pattern, w, h, finer )
{
   const S = MLR_SKYCLEAN;
   const out = new Float32Array( w*h );
   const At = u => (u + 0.5)*finer - 0.5;
   const ladder = { x: At( pattern.ladder.x ), y: At( pattern.ladder.y ), D: pattern.ladder.D*finer, R: pattern.ladder.R*finer };
   const places = MLRSkyPlaces( ladder, pattern.sine, w, h );
   const reach = S.drawn*ladder.R;
   for ( const key in pattern.kinds )
   {
      const c = pattern.kinds[key];
      for ( const p of (places[key] || []) )
      {
         for ( let y = Math.max( 0, Math.ceil( p.y - reach ) ); y <= Math.min( h - 1, Math.floor( p.y + reach ) ); ++y )
            for ( let x = Math.max( 0, Math.ceil( p.x - reach ) ); x <= Math.min( w - 1, Math.floor( p.x + reach ) ); ++x )
            {
               const dx = x - p.x;
               const dy = y - p.y;
               const r = Math.sqrt( dx*dx + dy*dy );
               if ( r >= reach )
                  continue;
               const u = Math.max( 0, r/(S.reach*ladder.R)*S.bins - 0.5 );
               const b = Math.min( S.bins - 2, Math.floor( u ) );
               const f = u - b;
               const c1 = (dx*p.cos + dy*p.sin)/Math.max( r, 1e-6 );
               const c2 = 2*c1*c1 - 1;
               const V = k => c[0][k] + c[1][k]*c1 + c[2][k]*c2;
               out[y*w + x] += Math.max( 0, (1 - f)*V( b ) + f*V( b + 1 ) );
            }
         MLRHeartbeat( "clean" );
      }
   }
   return out;
}

/*
 * The images' own patterns (the file header). images: [ { cells (Float32Array,
 * width x height), lambda (nm; 0: not known), from: [ index ] } ]. options:
 *
 *    width, height   of the cells
 *    star            { x, y } (cells)
 *    pitch           of the sensor's pixels (um, unbinned)
 *    focalRatio
 *    hole            the telescope's, radii (0: a refractor), or null: not known
 *    progress        progress( done, total ), or null
 *    log             log( text ), or null
 *
 * Returns { patterns: [ Float32Array, or null: none found, or not looked for ],
 * ladders: [ MLRSkyLadder()'s, or null ], hole }.
 */
function MLRSkyClean( images, options )
{
   const S = MLR_SKYCLEAN;
   const Log = MLROption( options, "log", null ) || (() => {});
   const Progress = MLROption( options, "progress", null ) || (() => {});
   const fine = 2;
   const count = images.length;
   const none = { patterns: images.map( () => null ), ladders: images.map( () => null ), hole: options.hole };
   if ( !(options.pitch > 0) || !(options.focalRatio > 0) )
      return none;
   const ones = new Float32Array( options.width*options.height ).fill( 1 );
   const cells = images.map( q => MLRSkyCoarse( q.cells, ones, options.width, options.height, fine ).value );
   const w = Math.floor( options.width/fine );
   const h = Math.floor( options.height/fine );
   const star = { x: (options.star.x + 0.5)/fine - 0.5, y: (options.star.y + 0.5)/fine - 0.5 };
   const weight = new Float32Array( w*h );
   for ( let y = 3; y < h - 3; ++y )
      for ( let x = 3; x < w - 3; ++x )
         weight[y*w + x] = 1;
   const clean = cells.map( a => a );
   const kept = new Map();       // the bands of those, for the next image they are asked about
   const patterns = images.map( () => null );
   const ladders = images.map( () => null );
   // the image itself last: the others say where to look in it
   const turn = images.map( ( q, i ) => i ).slice( 1 ).concat( [ 0 ] );
   let hole = options.hole;
   let guide = null;
   const total = S.rounds*count;
   let done = 0;
   const Say = ( i, text, l ) => Log( "clean: image " + i + ", " + text + ": spacing " + (fine*l.D).toFixed( 1 ) + ", radius " + (fine*l.R).toFixed( 1 ) + ", middle (" +
                                      (fine*l.x).toFixed( 1 ) + ", " + (fine*l.y).toFixed( 1 ) + "), score " + l.score.toFixed( 1 ) + " of " + l.count + ", without " + l.none.toFixed( 1 ) + ((l.edge !== undefined) ? ", edges " + l.edge.toFixed( 1 ) : "") );
   const Above = l => l.score/Math.max( l.none, 1e-9 );
   // what of an image the others, less their patterns, do not have
   const Left = i =>
   {
      const from = images[i].from.map( k => clean[k] );
      const N = (from.length > 0) ? MLRSkyFromOthers( cells[i], from, w, h, { widths: [ 3, 7, 15, 31, 63, 127 ], blocks: [ 4, 6, 12, 24, 0, 0, 0 ], kept } ) : null;
      return (N !== null) ? cells[i].map( ( v, k ) => v - N[k] ) : null;
   };
   const Options = i =>
   {
      const sine = MLRSkySine( images[i].lambda, options.pitch );
      return { star, sine, ratio: 1/(2*options.focalRatio*sine), hole: (hole !== null) ? hole : 0, guide };
   };
   const Measure = ( i, left, maps, round ) =>
   {
      const o = Object.assign( Options( i ), { hole: ladders[i].hole } );
      ladders[i] = MLRSkyLadderEdges( left, weight, w, h, MLRSkyLadderFine( maps, ladders[i], o ), o );
      patterns[i] = MLRSkyPattern( left, weight, w, h, ladders[i], o );
      const Body = c => c.slice( Math.floor( S.body[0]/S.reach*S.bins ), Math.floor( S.body[1]/S.reach*S.bins ) ).reduce( ( s, v, k, all ) => s + v/all.length, 0 );
      Say( i, "round " + round + ", light " + Object.keys( patterns[i].kinds ).map( k => k + ":" + (1e6*Body( patterns[i].kinds[k][0] )).toFixed( 1 ) ).join( " " ), ladders[i] );
      const P = MLRSkyPatternDraw( patterns[i], w, h, 1 );
      kept.delete( clean[i] );
      clean[i] = cells[i].map( ( v, k ) => v - P[k] );
   };
   // the first round: those that show their pattern clearly, then the others with what those say
   const weak = [];
   for ( const i of turn )
   {
      const left = (images[i].lambda > 0) ? Left( i ) : null;
      if ( left === null )
      {
         Progress( ++done, total );
         continue;
      }
      const maps = MLRSkySearchMaps( left, weight, w, h );
      const outer = (hole !== null) ? null : new Map();
      for ( const e of (hole !== null) ? [ hole ] : S.holes )
      {
         const l = Object.assign( MLRSkyLadder( maps, Object.assign( Options( i ), { hole: e, outer } ) ), { hole: e } );
         Say( i, "hole " + e, l );
         // the hole that adds the most: its edges are looked for besides the outer ones
         if ( ladders[i] === null || (l.taken && !ladders[i].taken) || (l.taken === ladders[i].taken && l.score > ladders[i].score) )
            ladders[i] = l;
      }
      if ( Above( ladders[i] ) <= S.guide )
      {
         weak.push( i );
         continue;
      }
      if ( guide === null )
      {
         guide = ladders[i];
         hole = guide.hole;
      }
      Measure( i, left, maps, 0 );
      Progress( ++done, total );
   }
   for ( const i of weak )
   {
      const left = Left( i );
      const maps = MLRSkySearchMaps( left, weight, w, h );
      // filters of one make have one thickness: the depths found, one by one
      const free = MLRSkyLadder( maps, Options( i ) );
      let best = free;
      Say( i, "again", free );
      for ( const l of ladders.filter( ( q, k ) => patterns[k] !== null ) )
      {
         const s = MLRSkyLadder( maps, Object.assign( Options( i ), { guide: l, same: true } ) );
         Say( i, "at the depth " + (l.D/l.sine).toFixed( 0 ), s );
         if ( s.taken && s.score > S.same[1]*free.score && (best === free || s.score > best.score) )
            best = s;
      }
      ladders[i] = Object.assign( best, { hole: (hole !== null) ? hole : 0 } );
      if ( best.taken )
         Measure( i, left, maps, 0 );
      Progress( ++done, total );
   }
   for ( let round = 1; round < S.rounds; ++round )
      for ( const i of turn )
      {
         const left = (patterns[i] !== null) ? Left( i ) : null;
         if ( left !== null )
            Measure( i, left, MLRSkySearchMaps( left, weight, w, h ), round );
         Progress( ++done, total );
      }
   Progress( total, total );
   return { patterns: patterns.map( p => (p !== null) ? MLRSkyPatternDraw( p, options.width, options.height, fine ) : null ), ladders, hole };
}

#endif   // __MLRSkyClean_js

// ----------------------------------------------------------------------------
// EOF MLRSkyClean.js - Released 2026-12-29
// ----------------------------------------------------------------------------
