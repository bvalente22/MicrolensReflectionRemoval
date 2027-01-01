// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPlacedGhosts.js - Released 2026-12-31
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
 * The reflections around a bright star itself, from the exposures (design
 * section 7.99, D443; R86). In the finished image they lie under the star's
 * glow and whatever nebula is there, and only their edges can be told from
 * those; how the light falls off inside them cannot. In a stack whose exposures
 * have the pattern in several places (MLRExposures.js) the differences between
 * the places' stacks hold no nebula, and of the glow only what changed from
 * night to night. The donuts moved from place to place, so all of them shows in
 * the differences: edges, hole and light.
 *
 *    donuts = MLRFitPlacedGhosts( planes, options )
 *
 *    1. the pattern's reflections are off the differences already, as drawn at
 *       each place (MLREdgesPlaced()). In each difference the glow is free: rings
 *       about the star, uneven around it, and a sky.
 *    2. the one of the pattern's own size and one of another size are looked for
 *       together, then others in what those leave.
 *    3. place, size, hole and edges of all of them are fitted at once, with a
 *       light that differs from the inside to the rim and around it, the same
 *       at all places but for its strength.
 *    4. each has to explain much more than the same donut does turned about the
 *       star, where there is none; that also says how far off its light may be.
 *    5. last the rings of light and shade in them, the diffraction at their
 *       edges: only what a light that changes slowly along the radius cannot be.
 *
 * They are drawn by MLREdgesDonuts() of MLREdges.js, which includes this file,
 * as every other reflection of the pattern is while its edges are fitted.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRPlacedGhosts_js
#define __MLRPlacedGhosts_js

#include "MLRAdjust.js"
#include "MLRNumerics.js"
#include "MLRStarGhosts.js"

/*
 * Lengths are radii of the pattern's reflections, but where another unit is
 * said.
 */
var MLR_PLACED_GHOSTS = {
   cells: 48,                    // cells are joined while a radius keeps this many
   from: 0.25,                   // from the star: nearer, its spikes are all there is
   reach: 1.75,
   spokes: 0.39,                 // inside this the star's spokes add to the noise, as the square of the distance
   // the glow: knots of its distance, and how many harmonics of the direction out to where
   knots: [ 0.25, 0.286, 0.332, 0.389, 0.458, 0.549, 0.664, 0.80, 0.984, 1.24, 1.56, 1.97 ],
   harmonics: 2,
   uneven: 9,
   own: [ 0.94, 0.955, 0.97, 0.985, 1.0, 1.015 ],  // the own one's sizes tried
   others: [ 0.5, 1.3, 1.04 ],   // another's: from, to, a ratio
   apart: 0.12,                  // but not as near as this to one there is (log)
   most: 3,
   gain: 4,                      // times what the same donut explains where there is none
   least: 100,                   // and at least so much (chi-square)
   weak: 6,                      // its light, times what is measured where there is none: under this it is said to be weak
   turns: [ 60, 90, 120, 150, 180, 210, 240, 270, 300 ], // degrees
   rings: 12,                    // the noise is told for so many distances from the star
   patch: 4,                     // from patches of so many cells a side
   clip: [ 12, 5 ],              // cells farther off than this count little: before and with the donuts (sigma)
   rounds: 12,                   // of a fit
   settled: 0.5,                 // a round that gains less is the last (chi-square)
   // how far from the start (sigma): the own one's place and size (log), another's, the hole, the edges (log),
   // the fringes' scale (log), how far another one moves from place to place (of what the pattern does; a tilt moves
   // a reflection in proportion to its size), how strong it is at each
   place: [ 0.05, 0.10 ],
   size: [ 0.03, 0.06 ],
   hole: 0.05,
   edge: 0.7,
   fringe: 0.3,
   move: 0.03,
   moves: 0.1,                   // and at most
   edges: 0.12,                  // the softest rim (radii)
   strength: 0.25,
   strengths: [ 0.3, 2 ],        // and at least and at most
   lopsided: 0.6,                // the most the light may change around it, of its mean
   ring: 0.15,                   // how far the rings may be from 1
   ringStep: 0.02                // their knots (of a donut's radius)
};

/*
 * The light's six numbers: a mean, cos and sin of the direction at each of the
 * two circles of a donut's light (MLR_STACK_LIGHT_KNOTS).
 */
#define MLR_PLACED_LIGHT   6

/*
 * planes: { list: [ { E (cells), shares (of each place's stack in it, their sum
 * 0) } ], usable, width, height, factor (px of a cell) }: the differences of the
 * exposures' stacks less the pattern, as MLREdgesPlaced() gives them. options:
 * star: { x, y } (px); radius (px, the pattern's); toward: [ x, y ] (from the star
 * to the pattern's middle, radii); hole (of the radius, 0: none), holeAt: [ x, y ];
 * edge, holeEdge (radii); fringe (px, an edge's diffraction); angles (degrees),
 * vanes: { width, depth } or null; copies: [ [ x, y (px, from the pattern's
 * middle), its exposures' share ] ]; log( text ).
 *
 * Returns the donuts, the strongest first: [ { x, y, R (px), hole, holeEdge,
 * outerEdge, fringe (of its radius), move, light (MLR_PLACED_LIGHT numbers),
 * strength (at each place), radial (or null), amount (its mean light in the
 * image), sigma, z, own } ], an empty list when there is none, null when it cannot be
 * told: too little of the image about the star.
 */
function MLRFitPlacedGhosts( planes, options )
{
   // looked for on cells twice as wide, a quarter of the work
   const found = MLRPlacedAround( planes, options, MLR_PLACED_GHOSTS.cells/2, null );
   return (found === null || found.length === 0) ? found : MLRPlacedAround( planes, options, MLR_PLACED_GHOSTS.cells, found );
}

/*
 * One pass of MLRFitPlacedGhosts() on cells of which a radius has so many: from:
 * the donuts to start from, whose rings are fitted too, or null: they are looked
 * for.
 */
function MLRPlacedAround( planes, options, cells, from )
{
   const Y = MLR_PLACED_GHOSTS;
   const star = options.star;
   const RL = options.radius;
   const Log = MLROption( options, "log", null ) || (() => {});
   const join = Math.max( 1, Math.floor( RL/(planes.factor*cells) ) );
   const grids = planes.list.map( p => MLREdgesGrid( planes, p.E, planes.usable, join ) );
   const W = grids[0].W;
   const f = grids[0].f;
   const P = grids.length;
   const places = options.copies.length;
   const holeAt = MLROption( options, "holeAt", null ) || [ 0, 0 ];
   const vanes = MLROption( options, "vanes", null );
   const angles = (vanes !== null && options.hole > 0) ? MLROption( options, "angles", [] ).map( a => a*Math.PI/180 ) : [];

   // the cells about the star
   const list = [];
   for ( let j = 0, q = 0; j < grids[0].H; ++j )
      for ( let i = 0; i < W; ++i, ++q )
      {
         const r = Math.hypot( (i + 0.5)*f - 0.5 - star.x, (j + 0.5)*f - 0.5 - star.y )/RL;
         if ( grids[0].usable[q] && r > Y.from && r < Y.reach )
            list.push( q );
      }
   const n = list.length;
   const smooth = MLRPlacedGlow( list.map( q => [ ((q % W + 0.5)*f - 0.5 - star.x)/RL, ((Math.floor( q/W ) + 0.5)*f - 0.5 - star.y)/RL ] ) );
   const m = smooth.length;
   if ( n < 20*m )
      return null;
   const X = Float64Array.from( list, q => (q % W + 0.5)*f - 0.5 - star.x );
   const V = Float64Array.from( list, q => (Math.floor( q/W ) + 0.5)*f - 0.5 - star.y );
   const data = new Float64Array( P*n );
   const base = new Float64Array( P*n );
   grids.forEach( ( g, p ) =>
   {
      // the noise, from cells side by side
      const steps = [];
      for ( let k = 0; k < n; ++k )
      {
         const q = list[k];
         data[p*n + k] = g.E[q];
         if ( k + 1 < n && list[k + 1] === q + 1 )
            steps.push( Math.abs( g.E[q + 1] - g.E[q] ) );
      }
      const s = 1.4826*MLRMedian( steps )/Math.SQRT2;
      for ( let k = 0; k < n; ++k )
         base[p*n + k] = (s > 0) ? 1/(s*Math.sqrt( 1 + Math.pow( Y.spokes*RL, 4 )/Math.pow( X[k]*X[k] + V[k]*V[k], 2 ) )) : 0;
   } );
   if ( !(MLRMedian( base ) > 0) )
      return null;

   // what the glow and the sky of each difference cannot be, in sigmas
   let weight = Float64Array.from( base );
   let frames = null;
   const Frames = () =>
   {
      frames = grids.map( ( g, p ) =>
      {
         MLRHeartbeat( "ghosts" );
         return MLRGhostFrame( smooth, weight.subarray( p*n, (p + 1)*n ) );
      } );
   };
   const Beside = v =>
   {
      const out = v.map( ( x, k ) => x*weight[k] );
      frames.forEach( ( Q, p ) => MLRGhostOff( Q, out.subarray( p*n, (p + 1)*n ) ) );
      return out;
   };
   // cells far off are given up, and the closer to the star, the more its glow
   // leaves that is no noise: patches of cells differ by more than their noise
   // says. Every distance counts by what its patches show
   const ring = Float64Array.from( X, ( v, k ) => (Math.log( Math.hypot( v, V[k] )/RL ) - Math.log( Y.from ))/(Math.log( Y.reach ) - Math.log( Y.from ))*Y.rings );
   const patch = Int32Array.from( list, q => Math.floor( Math.floor( q/W )/Y.patch )*W + Math.floor( (q % W)/Y.patch ) );
   const Reweigh = ( left, clip ) =>
   {
      const e = left.map( ( v, k ) => v*base[k]/weight[k] );
      const s = Math.max( 1, 1.4826*MLRMedian( e.map( Math.abs ) ) )*clip;
      weight = new Float64Array( P*n );
      for ( let p = 0; p < P; ++p )
      {
         const sums = new Map();
         for ( let k = 0; k < n; ++k )
         {
            const v = e[p*n + k];
            if ( !(Math.abs( v ) < s) )
               continue;
            let a = sums.get( patch[k] );
            if ( a === undefined )
               sums.set( patch[k], a = [ 0, 0, 0 ] );
            a[0] += v;
            ++a[1];
            a[2] += ring[k];
         }
         const of = Array.from( { length: Y.rings }, () => [] );
         for ( const a of sums.values() )
            if ( a[1] >= 0.5*Y.patch*Y.patch )
               of[Math.min( Y.rings - 1, Math.floor( a[2]/a[1] ) )].push( Math.abs( a[0] )/Math.sqrt( a[1] ) );
         const times = of.map( v => (v.length >= 5) ? Math.max( 1, 1.4826*MLRMedian( v ) ) : NaN );
         for ( let i = Y.rings - 1; i >= 0; --i )
            if ( times[i] !== times[i] )
               times[i] = (i + 1 < Y.rings) ? times[i + 1] : 1;
         for ( let k = 0; k < n; ++k )
         {
            const x = Math.min( Y.rings - 1, Math.max( 0, ring[k] - 0.5 ) );
            const i = Math.min( Y.rings - 2, Math.floor( x ) );
            weight[p*n + k] = base[p*n + k]/((times[i] + (x - i)*(times[i + 1] - times[i]))*Math.sqrt( 1 + Math.pow( e[p*n + k]/s, 4 ) ));
         }
         noise[p] = times;
      }
      Frames();
   };
   const noise = [];

   // a donut's cells: Each() as MLREdgesDonuts() has it, every place at its full light
   const one = new Float64Array( n ).fill( 1 );
   const nil = new Float64Array( n );
   const shares = planes.list.map( p => p.shares );
   const scales = shares.map( () => 1 );
   const Donut = ( d, Each ) =>
   {
      MLRHeartbeat( "ghosts" );
      const per = new Float64Array( n ).fill( 1/d.R );
      const c = Math.cos( (d.turn || 0)*Math.PI/180 );
      const s = Math.sin( (d.turn || 0)*Math.PI/180 );
      const x0 = c*d.x - s*d.y;
      const y0 = s*d.x + c*d.y;
      MLREdgesDonuts( { tile: { scale: f }, cells: n, U: X.map( v => (v - x0)/d.R ), V: V.map( v => (v - y0)/d.R ), Ux: per, Uy: nil, Vx: nil, Vy: per,
                        F: one, dx: 1, dy: 0, shares, scales }, d.R,
                      { ro: 1, wo: d.outerEdge, rh: d.hole, wh: d.holeEdge, hx: c*d.hx - s*d.hy, hy: s*d.hx + c*d.hy, depth: (angles.length > 0) ? vanes.depth : 0,
                        half: (angles.length > 0) ? vanes.width : 0, blur: 0, angles, centre: [ 0, 0 ], fringe: d.fringe,
                        radial: (d.radial !== null) ? MLREdgesRadialTable( d.radial, d.hole ) : null,
                        places: options.copies.map( ( q, k ) => [ d.move*(c*q[0] - s*q[1]), d.move*(s*q[0] + c*q[1]), 1, k ] ) }, Each );
   };
   const Light = ( L, h, ct, st ) => (1 - h)*(L[0] + L[1]*ct + L[2]*st) + h*(L[3] + L[4]*ct + L[5]*st);
   const Add = ( out, d, sign ) =>
   {
      Donut( d, ( t, e, h, ct, st, a, cp, sp, place ) =>
      {
         const v = Light( d.light, h, ct, st );
         if ( v > 0 )
            out[t] += sign*e*v*d.strength[place];
      } );
      return out;
   };
   const Drawn = donuts =>
   {
      const out = new Float64Array( P*n );
      for ( const d of donuts )
         Add( out, d, 1 );
      return out;
   };
   // what each number of its light gives, where there is any (all: everywhere), and each place's strength
   const Columns = ( d, all ) =>
   {
      const A = Array.from( { length: MLR_PLACED_LIGHT + (all ? 0 : places) }, () => new Float64Array( P*n ) );
      Donut( d, ( t, e, h, ct, st, a, cp, sp, place ) =>
      {
         const v = all ? 1 : Light( d.light, h, ct, st );
         if ( !(v > 0) )
            return;
         const s = e*d.strength[place];
         const i = s*(1 - h);
         const o = s*h;
         A[0][t] += i;
         A[1][t] += i*ct;
         A[2][t] += i*st;
         A[3][t] += o;
         A[4][t] += o*ct;
         A[5][t] += o*st;
         if ( !all )
            A[MLR_PLACED_LIGHT + place][t] += e*v;
      } );
      return A;
   };

   // least squares of columns that lie beside the glow: { c, gain }
   const Solve = ( A, y ) =>
   {
      const k = A.length;
      const N = new Float64Array( k*k );
      const b = A.map( a => MLRGhostDot( a, y ) );
      let trace = 0;
      for ( let i = 0; i < k; ++i )
      {
         for ( let j = 0; j <= i; ++j )
            N[i*k + j] = N[j*k + i] = MLRGhostDot( A[i], A[j] );
         trace += N[i*k + i];
      }
      for ( let i = 0; i < k; ++i )
         N[i*k + i] += 1e-6*N[i*k + i] + 1e-9*trace;
      const L = MLRCholesky( N, k );
      if ( L === null )
         return { c: new Array( k ).fill( 0 ), gain: 0 };
      const c = Array.from( MLRCholeskySolve( L, k, b ) );
      return { c, gain: c.reduce( ( s, v, i ) => s + v*b[i], 0 ) };
   };

   const Start = ( R, own ) => ( { x: options.toward[0]*R*RL, y: options.toward[1]*R*RL, R: R*RL, move: own ? 1 : R, hole: options.hole, hx: holeAt[0], hy: holeAt[1],
      outerEdge: options.edge, holeEdge: options.holeEdge, fringe: MLR_GHOSTS.scale*options.fringe/(RL*Math.sqrt( R )), radial: null,
      light: [ 1, 0, 0, 1, 0, 0 ], strength: new Array( places ).fill( 1 ), own, amount: 0, sigma: 0, z: 0 } );

   /*
    * The numbers of a donut that are fitted, each in units of how far it is
    * held (at), as { step (for its derivative), put( donut, value ) }.
    */
   const Free = at =>
   {
      const k = at.own ? 0 : 1;
      const Times = ( name, sigma, step ) => ( { step: step/sigma, put: ( d, v ) => { d[name] = at[name]*Math.exp( v*sigma ); } } );
      const Plus = ( name, sigma, step ) => ( { step: step/sigma, put: ( d, v ) => { d[name] = at[name] + v*sigma; } } );
      const out = [ Plus( "x", Y.place[k]*RL, 0.008*RL ), Plus( "y", Y.place[k]*RL, 0.008*RL ), Times( "R", Y.size[k], 0.008 ),
                    Times( "outerEdge", Y.edge, 0.15 ), Times( "fringe", Y.fringe, 0.1 ) ];
      if ( at.hole > 0 )
         out.push( Plus( "hole", Y.hole, 0.008 ), Times( "holeEdge", Y.edge, 0.15 ) );
      if ( !at.own )
         out.push( { step: 1, put: ( d, v ) => { d.move = d.R/RL + Math.min( Y.moves, Math.max( -Y.moves, v*Y.move ) ); } } );
      return out;
   };
   const Sane = d => d.R > 0.35*RL && d.R < 1.6*RL && d.hole >= 0 && d.hole < 0.85 && d.outerEdge < Y.edges && d.holeEdge < 0.4 && d.fringe < MLR_STACK_FRINGE_MOST;

   /*
    * All numbers of the donuts at once (Gauss-Newton, steps halved until one
    * helps), from where they stand. Returns what they leave, beside the glow.
    */
   const Fit = donuts =>
   {
      const free = donuts.map( d => Free( Object.assign( {}, d ) ) );
      let at = free.map( q => q.map( () => 0 ) );
      const Put = ( d, i, p ) =>
      {
         const out = Object.assign( {}, d );
         free[i].forEach( ( q, k ) => q.put( out, p[k] ) );
         return out;
      };
      const Cost = ( left, list, p ) => MLRGhostDot( left, left ) + p.reduce( ( s, q ) => s + q.reduce( ( t, v ) => t + v*v, 0 ), 0 ) +
         list.reduce( ( s, d ) => s + d.strength.reduce( ( t, v ) => t + (v - 1)*(v - 1)/(Y.strength*Y.strength), 0 ), 0 );
      const Left = list =>
      {
         const y = Float64Array.from( data );
         for ( const d of list )
            Add( y, d, -1 );
         return Beside( y );
      };
      let now = donuts;
      let left = Left( now );
      let cost = Cost( left, now, at );
      for ( let round = 0; round < Y.rounds && now.length > 0; ++round )
      {
         const A = [];
         const held = [];   // of each column: [ how strongly (1 over the square of sigma), how far it is from where it is held to ]
         const lit = [];    // the columns of the light at the two circles: [ column, how much it is now ]
         now.forEach( ( d, i ) =>
         {
            Columns( d, false ).forEach( ( a, k ) =>
            {
               if ( k === 0 || k === 3 )
                  lit.push( [ A.length, d.light[k] ] );
               A.push( Beside( a ) );
               held.push( (k < MLR_PLACED_LIGHT) ? [ 0, 0 ] : [ 1/(Y.strength*Y.strength), d.strength[k - MLR_PLACED_LIGHT] - 1 ] );
            } );
            free[i].forEach( ( q, k ) =>
            {
               const Of = s => Add( new Float64Array( P*n ), Put( d, i, at[i].map( ( v, l ) => (l === k) ? v + s*q.step : v ) ), 1 );
               const a = Of( 1 );
               const b = Of( -1 );
               A.push( Beside( a.map( ( v, t ) => (v - b[t])/(2*q.step) ) ) );
               held.push( [ 1, at[i][k] ] );
            } );
         } );
         const size = A.length;
         const N = new Float64Array( size*size );
         const b = new Float64Array( size );
         let trace = 0;
         for ( let i = 0; i < size; ++i )
         {
            for ( let j = 0; j <= i; ++j )
               N[i*size + j] = N[j*size + i] = MLRGhostDot( A[i], A[j] );
            b[i] = MLRGhostDot( A[i], left );
         }
         for ( let i = 0; i < size; ++i )
         {
            N[i*size + i] = N[i*size + i]*(1 + 1e-6) + held[i][0];
            b[i] -= held[i][0]*held[i][1];
            trace = Math.max( trace, N[i*size + i] );
         }
         // (a number nothing depends on, where all its light is cut off)
         for ( let i = 0; i < size; ++i )
            if ( !(N[i*size + i] > 0) )
               N[i*size + i] = trace;
         // light is never below 0: a donut drawn too large would hide its rim
         // so. Where a step would take it there, it goes to 0 and the others
         // are solved for once more
         let step = null;
         for ( let below = lit; below.length > 0; )
         {
            const L = MLRCholesky( N, size );
            step = (L !== null) ? MLRCholeskySolve( L, size, b ) : null;
            below = (step !== null) ? lit.filter( q => q[1] + step[q[0]] < -1e-6*Math.abs( q[1] ) - 1e-12 ) : [];
            for ( const [ i, v ] of below )
            {
               N[i*size + i] += 1e9*trace;
               b[i] -= 1e9*trace*v;
            }
         }
         if ( step === null )
            break;
         let better = null;
         for ( let share = 1; share > 0.05 && better === null; share /= 2 )
         {
            let k = 0;
            const p = at.map( q => q.slice() );
            const next = now.map( ( d, i ) =>
            {
               const e = Object.assign( {}, d, { light: MLRPlacedLevel( d, d.light.map( v => v + share*step[k++] ) ), strength: d.strength.map( v => Math.min( Y.strengths[1], Math.max( Y.strengths[0], v + share*step[k++] ) ) ) } );
               p[i] = p[i].map( v => v + share*step[k++] );
               return Put( e, i, p[i] );
            } );
            if ( !next.every( Sane ) )
               continue;
            const l = Left( next );
            const c = Cost( l, next, p );
            if ( c < cost )
               better = { next, l, c, p };
         }
         if ( better === null )
            break;
         const gain = cost - better.c;
         now = better.next;
         left = better.l;
         cost = better.c;
         at = better.p;
         if ( gain < Y.settled )
            break;
      }
      return { donuts: now, left };
   };
   // twice: the cells to be left out are told better with the donuts in
   const Fitted = donuts =>
   {
      let r = Fit( donuts );
      Reweigh( r.left, Y.clip[1] );
      r = Fit( r.donuts );
      Reweigh( r.left, Y.clip[1] );
      return { donuts: r.donuts, left: Beside( Drawn( r.donuts ).map( ( v, k ) => data[k] - v ) ) };
   };

   /*
    * How much each donut explains, and the same one turned about the star, in
    * what they leave: gain, chance (the most of those), sigma (of the mean
    * light, from what is read there), amount, z.
    */
   const Judge = r => r.donuts.forEach( d =>
   {
      // (its light in the image, where each place counts with its share)
      const mean = d.strength.reduce( ( s, v, k ) => s + v*options.copies[k][2], 0 )/options.copies.reduce( ( s, c ) => s + c[2], 0 );
      d.light = d.light.map( v => v*mean );
      d.strength = d.strength.map( v => v/mean );
      const mine = Beside( Add( new Float64Array( P*n ), d, 1 ) );
      const y = r.left.map( ( v, k ) => v + mine[k] );
      d.gain = Solve( Columns( d, true ).map( Beside ), y ).gain;
      d.amount = MLRPlacedMean( d, d.light );
      let sum = 0;
      d.chance = 0;
      for ( const turn of Y.turns )
      {
         const s = Solve( Columns( Object.assign( {}, d, { turn } ), true ).map( Beside ), r.left );
         const a = MLRPlacedMean( d, s.c );
         sum += a*a;
         if ( a > 0 )
            d.chance = Math.max( d.chance, s.gain );
      }
      d.sigma = Math.sqrt( sum/Y.turns.length );
      d.z = (d.sigma > 0) ? d.amount/d.sigma : 0;
   } );
   const Apart = ( d, there ) => !there.some( q => Math.abs( Math.log( d.R/q.R ) ) < Y.apart );
   // (two of nearly the same size are one whose shape is not quite right)
   const Good = ( d, all ) => d.amount > 0 && d.gain >= Math.max( Y.least, Y.gain*d.chance ) && !all.some( q => q !== d && q.gain > d.gain && !Apart( d, [ q ] ) );
   const Text = d => d.R.toFixed( 1 ) + " px at (" + d.x.toFixed( 1 ) + ", " + d.y.toFixed( 1 ) + ") from the star, moves " + d.move.toFixed( 2 ) + ", hole " + d.hole.toFixed( 3 ) +
      ", edges " + d.outerEdge.toFixed( 3 ) + " " + d.holeEdge.toFixed( 3 ) + ", fringes " + d.fringe.toFixed( 3 ) + ", light " + d.light.map( v => (1e6*v).toFixed( 1 ) ).join( " " ) +
      ", at the places " + d.strength.map( v => v.toFixed( 2 ) ).join( " " ) + ((d.gain !== undefined) ? "; explains " + d.gain.toFixed( 0 ) + " (where there is none " +
      d.chance.toFixed( 0 ) + "), " + (1e6*d.amount).toFixed( 1 ) + " +- " + (1e6*d.sigma).toFixed( 1 ) : "");

   Frames();
   /*
    * The donuts fitted together, the one that is no reflection taken out, until
    * all are good: { donuts, left }.
    */
   const Settled = list =>
   {
      let kept = list;
      for ( ;; )
      {
         // one of another size that turned out to have the pattern's own
         if ( !kept.some( d => d.own ) )
         {
            const i = kept.findIndex( d => Math.abs( Math.log( d.R/RL ) ) < 0.5*Y.apart );
            if ( i >= 0 )
               kept = kept.map( ( d, k ) => (k === i) ? Object.assign( {}, d, { own: true, move: 1 } ) : d );
         }
         const r = Fitted( kept );
         Judge( r );
         r.donuts.forEach( d => Log( (Good( d, r.donuts ) ? "around the star, from the exposures: " : "not taken: ") + Text( d ) ) );
         const bad = r.donuts.filter( d => !Good( d, r.donuts ) ).sort( ( a, b ) => a.gain/Math.max( a.chance, 1 ) - b.gain/Math.max( b.chance, 1 ) );
         if ( bad.length === 0 )
            return r;
         kept = r.donuts.filter( d => d !== bad[0] );
      }
   };
   let r = null;
   if ( from !== null )
   {
      Reweigh( Beside( Drawn( from ).map( ( v, k ) => data[k] - v ) ), Y.clip[1] );
      r = Settled( from );
      if ( r.donuts.length === 0 )
         return [];
   }
   else
   {
      Reweigh( Beside( data ), Y.clip[0] );
      const others = [];
      for ( let v = Y.others[0]; v <= Y.others[1]; v *= Y.others[2] )
         others.push( Start( v, false ) );
      const drawn = new Map();
      // (even around it: its light at the two circles alone)
      const Of = d =>
      {
         if ( !drawn.has( d ) )
            drawn.set( d, Columns( d, true ).filter( ( a, k ) => k % 3 === 0 ).map( Beside ) );
         return drawn.get( d );
      };
      let best = null;
      // donuts and what the least squares of their lights by y gives
      const Take = ( donuts, y ) =>
      {
         const s = Solve( [].concat( ...donuts.map( Of ) ), y );
         const lit = donuts.map( ( d, i ) => Object.assign( {}, d, { light: [ s.c[2*i], 0, 0, s.c[2*i + 1], 0, 0 ] } ) );
         if ( s.gain > best.gain && lit.every( d => d.light[0] > 0 && MLRPlacedMean( d, d.light ) > 0 ) )
            best = { gain: s.gain, donuts: lit };
      };
      r = { donuts: [], left: Beside( data ) };
      while ( r.donuts.length < Y.most )
      {
         best = { gain: 0, donuts: [] };
         if ( r.donuts.length === 0 )
         {
            // the own one and one of another size together: two that overlap hide each other
            const owns = Y.own.map( v => Start( v, true ) );
            for ( const a of owns )
            {
               Take( [ a ], r.left );
               for ( const b of others )
                  if ( Apart( b, [ a ] ) )
                     Take( [ a, b ], r.left );
            }
         }
         for ( const b of others )
            if ( Apart( b, (r.donuts.length > 0) ? r.donuts : [ { R: RL } ] ) )
               Take( [ b ], r.left );
         if ( best.donuts.length === 0 )
            break;
         const next = Settled( r.donuts.concat( best.donuts ) );
         if ( next.donuts.length <= r.donuts.length )
            break;
         r = next;
         drawn.clear();
      }
      return r.donuts;
   }

   // the rings
   for ( let round = 0; round < 2; ++round )
   {
      const rings = MLRPlacedRings( r.donuts, Donut, Light, Beside, r.left, P*n );
      if ( rings === null )
         break;
      r = Fit( r.donuts.map( ( d, i ) => Object.assign( {}, d, { radial: rings[i] } ) ) );
   }
   Judge( r );
   Log( "noise by the distance from the star: " + noise.map( v => v.map( q => q.toFixed( 1 ) ).join( " " ) ).join( "; " ) );
   r.donuts.forEach( d => Log( "with its rings: " + Text( d ) ) );
   return r.donuts.sort( ( a, b ) => b.z - a.z );
}

/*
 * The functions of a place (radii from the star) that a difference's glow and
 * sky are made of.
 */
function MLRPlacedGlow( at )
{
   const Y = MLR_PLACED_GHOSTS;
   const knots = Y.knots.map( Math.log );
   const out = [ ( x, y ) => x, ( x, y ) => y, ( x, y ) => x*x, ( x, y ) => y*y, ( x, y ) => x*y ].map( g => Float64Array.from( at, p => g( p[0], p[1] ) ) );
   const rings = knots.map( ( k, i ) => Float64Array.from( at, p =>
   {
      const l = Math.log( Math.hypot( p[0], p[1] ) );
      if ( l <= k )
         return (i === 0) ? 1 : Math.max( 0, (l - knots[i - 1])/(k - knots[i - 1]) );
      return (i === knots.length - 1) ? 1 : Math.max( 0, (knots[i + 1] - l)/(knots[i + 1] - k) );
   } ) );
   out.push( ...rings );
   for ( let h = 1; h <= Y.harmonics; ++h )
      for ( const g of [ Math.cos, Math.sin ] )
         for ( const a of rings.slice( 0, Y.uneven ) )
            out.push( a.map( ( v, k ) => v*g( h*Math.atan2( at[k][1], at[k][0] ) ) ) );
   return out;
}

/*
 * The numbers L of the light of donut d, changing around it no more than a
 * reflection's does.
 */
function MLRPlacedLevel( d, L )
{
   const most = MLR_PLACED_GHOSTS.lopsided*Math.max( 0, MLRPlacedMean( d, [ L[0], 0, 0, L[3], 0, 0 ] ) );
   const out = L.slice();
   for ( const k of [ 1, 4 ] )
   {
      const size = Math.hypot( L[k], L[k + 1] );
      if ( size > most )
      {
         out[k] *= most/size;
         out[k + 1] *= most/size;
      }
   }
   return out;
}

/*
 * The mean light of a donut d with the numbers L, over its area.
 */
function MLRPlacedMean( d, L )
{
   let sum = 0;
   let area = 0;
   for ( let k = 0; k < 40; ++k )
   {
      const rho = d.hole + (k + 0.5)*(1 - d.hole)/40;
      const h = Math.min( 1, Math.max( 0, (rho - MLR_STACK_LIGHT_KNOTS[0])/(MLR_STACK_LIGHT_KNOTS[1] - MLR_STACK_LIGHT_KNOTS[0]) ) );
      const a = (1 - h)*L[0] + h*L[3];
      const b = Math.hypot( (1 - h)*L[1] + h*L[4], (1 - h)*L[2] + h*L[5] );
      // (what would be below 0 is drawn as 0)
      let v = a;
      if ( b > Math.abs( a ) )
      {
         const t = Math.acos( -a/b );
         v = (a*t + b*Math.sin( t ))/Math.PI;
      }
      else if ( a < 0 )
         v = 0;
      sum += rho*v;
      area += rho;
   }
   return sum/area;
}

/*
 * The rings of the donuts: how much brighter than its light each is at every
 * distance from its middle, from the hole's edge to the rim (a mean of 1, 0 to
 * 5). What a parabola of the distance would do is the light's: it is left out.
 * left: what the donuts leave. Per donut an array, or null when it cannot be
 * solved.
 */
function MLRPlacedRings( donuts, Donut, Light, Beside, left, cells )
{
   const Y = MLR_PLACED_GHOSTS;
   // (as many as there are already: the hole may have moved since)
   const counts = donuts.map( d => (d.radial !== null) ? d.radial.length : Math.min( MLR_STACK_RADIAL_MOST, Math.max( 6, Math.round( (1 - d.hole)/Y.ringStep ) + 1 ) ) );
   const A = [];
   donuts.forEach( ( d, i ) =>
   {
      const count = counts[i];
      const B = Array.from( { length: count }, () => new Float64Array( cells ) );
      Donut( Object.assign( {}, d, { radial: null } ), ( t, e, h, ct, st, a, cp, sp, place ) =>
      {
         const v = Light( d.light, h, ct, st )*e*d.strength[place];
         if ( !(Light( d.light, h, ct, st ) > 0) )
            return;
         const x = Math.min( count - 1, Math.max( 0, (a - d.hole)/(1 - d.hole)*(count - 1) ) );
         const k = Math.min( count - 2, Math.floor( x ) );
         B[k][t] += v*(1 - x + k);
         B[k + 1][t] += v*(x - k);
      } );
      A.push( ...B.map( Beside ) );
   } );
   // what the rings as they are already take
   const now = [].concat( ...donuts.map( ( d, i ) => Array.from( { length: counts[i] }, ( v, k ) => (d.radial !== null) ? d.radial[k] - 1 : 0 ) ) );
   const y = Float64Array.from( left );
   now.forEach( ( v, k ) =>
   {
      if ( v !== 0 )
         for ( let t = 0; t < y.length; ++t )
            y[t] += v*A[k][t];
   } );
   const size = A.length;
   const N = new Float64Array( size*size );
   const b = new Float64Array( size );
   for ( let i = 0; i < size; ++i )
   {
      for ( let j = 0; j <= i; ++j )
         N[i*size + j] = N[j*size + i] = MLRGhostDot( A[i], A[j] );
      b[i] = MLRGhostDot( A[i], y );
   }
   let first = 0;
   for ( const count of counts )
   {
      const Q = MLRGhostFrame( [ 0, 1, 2 ].map( p => Float64Array.from( { length: count }, ( v, k ) => Math.pow( k/(count - 1), p ) ) ), new Float64Array( count ).fill( 1 ) );
      const most = 1e6*Math.max( ...Array.from( { length: count }, ( v, k ) => N[(first + k)*(size + 1)] ), 1/(Y.ring*Y.ring) );
      for ( let i = 0; i < count; ++i )
         for ( let j = 0; j < count; ++j )
            N[(first + i)*size + first + j] += ((i === j) ? 1/(Y.ring*Y.ring) : 0) + most*Q.reduce( ( s, q ) => s + q[i]*q[j], 0 );
      first += count;
   }
   const L = MLRCholesky( N, size );
   if ( L === null )
      return null;
   const c = MLRCholeskySolve( L, size, b );
   first = 0;
   return counts.map( count =>
   {
      const v = Array.from( c.subarray( first, first + count ), x => Math.min( 5, Math.max( 0, 1 + x ) ) );
      first += count;
      return v;
   } );
}

/*
 * A donut of MLRFitPlacedGhosts() as MLRStarStackAmounts() takes them, to be
 * measured in another channel: with the same light, brighter or fainter.
 * options: MLRFitPlacedGhosts()'s.
 */
function MLRPlacedAsStack( d, options )
{
   const entry = MLRPlacedGhostEntry( d, [ 1 ], options );
   // its light at the hole's edge and at its own, of its mean
   const At = rho =>
   {
      const h = Math.min( 1, Math.max( 0, (rho - MLR_STACK_LIGHT_KNOTS[0])/(MLR_STACK_LIGHT_KNOTS[1] - MLR_STACK_LIGHT_KNOTS[0]) ) );
      return [ 0, 1, 2, 3, 4 ].map( k => (1 - h)*entry.light[k] + h*entry.light[entry.light.length/2 + k] );
   };
   return { x: entry.at[0], y: entry.at[1], R: d.R, w: d.fringe*d.R, shaped: true, hole: d.hole, hx: d.hx*d.R, hy: d.hy*d.R, holeWide: 0, holeMeasured: d.hole > 0, holeZ: 0,
            vaneWidth: (entry.vanes !== undefined) ? entry.vanes.width : 0, vaneDepth: (entry.vanes !== undefined) ? entry.vanes.depth : 0,
            outer: [ 1, 0, 0, 0, 0 ], inner: [ 1, 0, 0, 0, 0 ], innerOwn: false, z: 0, positive: 1, sigma: 0, uneven: 0, nulls: [], holeNulls: [], capped: false,
            copies: entry.copies, lit: { outer: At( 1 ), inner: At( d.hole ) } };
}

/*
 * A donut of MLRFitPlacedGhosts() as an entry of a stack's edges.ghosts
 * (MLRNewGhostDonut()): its light at every place goes into the copies' shares.
 * amounts: per channel its mean light; options: as there.
 */
function MLRPlacedGhostEntry( d, amounts, options )
{
   const Round = ( v, k ) => Number( v.toFixed( k ) ) + 0;
   const mean = MLRPlacedMean( d, d.light );
   const lit = options.copies.map( ( c, k ) => c[2]*d.strength[k] );
   const sum = lit.reduce( ( s, v ) => s + v, 0 );
   const Most = v => Math.min( MLR_STACK_LIGHT_MOST, Math.max( -MLR_STACK_LIGHT_MOST, v/mean ) );
   const light = [ 0, 3 ].reduce( ( list, k ) => list.concat( [ 0, 1, 2 ].map( q => Round( Most( d.light[k + q] ), 4 ) ), [ 0, 0, 0, 0 ] ), [] );
   const out = { at: [ Round( options.star.x + d.x, 2 ), Round( options.star.y + d.y, 2 ) ], R: Round( d.R, 3 ), outer: [ 1, Round( d.outerEdge, 5 ) ],
                 hole: (d.hole > 0) ? [ Round( d.hole, 4 ), Round( d.holeEdge, 5 ), Round( d.hx, 4 ), Round( d.hy, 4 ) ] : [ 0, 0, 0, 0 ],
                 fringe: Round( d.fringe, 5 ), light, amounts: amounts.map( a => Number( a.toPrecision( 8 ) ) ), sigma: Number( d.sigma.toPrecision( 4 ) ),
                 copies: options.copies.map( ( c, k ) => [ Round( d.move*c[0]/d.R, 5 ), Round( d.move*c[1]/d.R, 5 ), Round( lit[k]/sum, 4 ) ] ) };
   if ( d.radial !== null )
      out.radial = d.radial.map( v => Round( v, 3 ) );
   if ( d.hole > 0 && options.angles.length > 0 && options.vanes !== null && options.vanes.depth > 0 )
      out.vanes = { x: out.hole[2], y: out.hole[3], width: Round( options.vanes.width, 4 ), depth: Round( options.vanes.depth, 3 ), blur: 0, measured: true, angles: Array.from( options.angles ) };
   if ( d.own )
      out.own = true;
   if ( d.z < MLR_PLACED_GHOSTS.weak )
      out.weak = true;
   return out;
}

#endif   // __MLRPlacedGhosts_js

// ----------------------------------------------------------------------------
// EOF MLRPlacedGhosts.js - Released 2026-12-31
// ----------------------------------------------------------------------------
