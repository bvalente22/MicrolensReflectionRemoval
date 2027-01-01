// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight Script for microlens reflections
// ----------------------------------------------------------------------------
// MLREdges.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The edges of the reflections, fitted (D306, D307; design 7.45; R50). The
 * lattice fit and MLRFitStack() draw a donut with a straight ramp of
 * brightness from the star's side to the far side. A real one is a
 * crescent: its edge on the star's side is up to eight times as strong as
 * on the far side. Drawn with the ramp, the bright edge is taken away by
 * half, the faint one twice, and the fitted places lean toward the bright
 * side. Both leave arcs.
 *
 *    found = MLRFitEdges( maps, result, adjust, options )
 *    adjust = MLRApplyStack( adjust, found, result )
 *
 * One donut is fitted to all reflections of a pattern at once, at the places
 * of its stack (MLRStack.js) or at one place:
 *
 *    shape     the outer edge and the hole's, how wide they are, the hole's
 *              place, which slides a little across the field, and the vanes'
 *              shadows, which cross in the hole's middle;
 *    places    the stack's places and shares, the pattern's middle, its
 *              scale (two numbers) and a small move of each reflection;
 *    light     round each circle of the donut a mean and five harmonics,
 *              held near the curve of a crescent whose slope is that of the
 *              lattice fit's ramp; one pattern per class of reflections (seen
 *              in a mirror by half of them), a strength and a part of its own
 *              for each of them.
 *
 * The light is linear and solved for at every step (variable projection);
 * the rest by Gauss-Newton with damping. All of it is measured on the fine
 * structure of the cells (as MLRStack.js does: the edges stay; the body and
 * the nebula's slopes drop out). The nebula's own fine structure is the limit
 * (R50: twice the grain's part of the error): the image counts for less than
 * its grain says (noise), and least where the nebula is rough. The shape is
 * found on joined cells and its last rounds go on the maps' own, which draw
 * the fringes at the edges as narrow as they are (D405; design 7.89).
 *
 * How much of its light is a reflection's own, whether the pattern takes the
 * new edges, and which reflections do, is decided on parts of the reflections
 * that the light was not fitted to (D398, D399; design 7.87; R80): what comes
 * off better only by chance does not do so there.
 *
 * What the lattice fit did not see is looked for once the donuts are fitted
 * (D316, D317; design 7.48; R51), and everything is fitted again with it: the
 * hole of donuts it took for filled discs, when the telescope is not known,
 * and the cross of the vanes' shadows, when nobody gave their angles.
 *
 * D431 (design 7.92): options.exposures: beside the image the differences of
 * the stacks of its exposures that hold the pattern at one place each
 * (MLRExposuresStacks()). The sky is the same in all of them and falls out, the
 * nebula with it; the reflections stay, at two places with opposite signs. A
 * reflection's record then has several planes of cells: the image first, then
 * the differences. The light of a reflection is another at every place: it falls
 * from another side of the pupil when the pattern moves, and the sensor is
 * turned by a meridian flip.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLREdges_js
#define __MLREdges_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRAdjust.js"
#include "MLRRemoval.js"
#include "MLRReflections.js"
#include "MLRStack.js"
#include "MLRStarGhosts.js"
#include "MLRPlacedGhosts.js"

/*
 * The options of MLRFitEdges() (lengths in disc radii R of the fitted
 * pattern):
 */
var MLR_EDGES_OPTIONS = {
   patch:          1.5,     // the cells of a reflection reach this far
   smooth:         0.117,   // the fine structure's smooth (Gaussian sigma)
   cells:          36,      // cells of the maps are joined while a radius keeps this many
   cellsFine:      140,     // D405: and the last rounds on finer ones, this many (0: on the same)
   fineRounds:     3,       // so many
   minCells:       0.05,    // a reflection is measured with this share of its patch (D407)
   minLit:         0.03,    // and this share of its disc
   ownCells:       0.16,    // and drawn or not by its own gain with this share, else by its class's
   wholeCells:     0.5,     // and its place and shape count with this share
   minReflections: 3,       // the shape is fitted from
   fewCells:       0.3,     // D373: with fewer (a pattern almost as wide as the image), from this share of the patch
   fewReflections: 2,       // and from this many
   clip:           4.5,     // cells farther than this from the rest are left out
   rounds:         8,       // of the geometry's fit, which stops when one
   leastGain:      0.3,     // gains less than this
   settled:        0.002,   // the profile is fitted once a round gains less than this share
   reach:          0.21,    // the pattern's middle is looked for this far away first
   shapeNoise:     10,      // the noise counts as this many times its variance: geometry
   lightNoise:     30,      // and light
   shapeLight:     [ 0.3, 0.35, 0.05 ],   // how far the light may be from the crescent
   lightLight:     [ 0.5, 0.35, 0.1 ],    // (class, a reflection's strength, its own part)
   lightRounds:    3,       // of weights against the nebula
   ramp:           0.75,    // the ramp's slope is read at this radius
   ownPlace:       0.03,    // a reflection's own move (sigma; D403)
   fringes:        true,    // D310: the edges' diffraction fringes
   radial:         true,    // D311: the profile all reflections share
   radialStep:     0.02,    // its knots
   radialNoise:    10,      // the noise counts as this many times its variance
   radialLoose:    [ 0.3, 0.1 ],   // how far it may be from 1, and from a straight line
   centre:         true,    // D319: the reflections around the star too
   findHole:       false,   // D317: a hole is looked for in a pattern fitted as filled discs (the telescope is not known)
   holeSizes:      [ 0.2, 0.62, 0.03 ],   // from, to, in steps of
   holeLeast:      0.01,    // it takes this share of the chi-square
   findVanes:      true,    // D316: the vanes' shadows are looked for when their angles are not known
   vaneLine:       [ 0.025, 0.05, 0.13 ],  // a line reaches this far to each side; its surroundings from, to
   vaneCross:      5,       // the lines of a cross are this near 90 degrees apart
   vaneLeast:      4,       // each is this many times what lines at other angles do
   vaneNoise:      5,       // and this many times the noise
   turnVanes:      true,    // D344: the angle of each vane is fitted too, near the known one
   vaneShape:      true,    // D347: the shadows' profile is measured on the whole image, with its diffraction
   vaneRows:       0.115,   // across a vane, to each side (radii)
   vaneMean:       0.09,    // of the mean over all of them
   vaneStep:       0.005,
   vaneArm:        [ 0.1, 0.9 ],   // along it, from this far outside the hole's edge to this radius
   vaneShapeLeast: 9,       // what the profile has to gain (chi-square, in units of what it leaves)
   vaneArms:       0.006,   // D404: how far one arm's shadow lies from its line (sigma, radii; 0: all on the lines)
   vaneArmsMost:   0.03,    // looked for this far
   onlyVanes:      false,   // D335: nothing but these shadows is wanted (MLRVaneLook())
   lightOwn:       [ 0.1, 0.3, 1 ],       // D398: that last number is one of these, by
   sectors:        16,      // a reflection's cells in so many sectors
   folds:          4,       // and these in so many parts, one left out at a time
   sure:           3,       // D399: the gain on the parts left out is this many times its error
   placeEdge:      0.05,    // D468: two donuts looked for in one: how soft their edges; D472: and at the start of their fit, at most
   placeTurn:      15,      // in directions so many degrees apart
   placeApart:     [ 0.12, 0.17, 0.23 ], // and so far apart (radii)
   placeNear:      0.03,    // a start that is this near to another, with the same shares (within placeShare), is not fitted again
   placeShare:     0.15,    // the stacking log's shares are the donuts' within this
   placeWorse:     3,       // then one donut may look better by this many times the error (on images of one orientation it does by 9 and more)
   exposureNoise:  1,       // D431: in the differences of stacks the noise counts this many times its variance (against shapeNoise)
   exposurePlace:  0.05,    // how far the places may be from where the exposures have them (sigma)
   exposureShare:  0.03,    // and their shares from those by weight: how strong the pattern is there
   exposureLight:  0.15,    // and the point the light falls from, from where the place's shift takes it
   exposureHole:   0.02,    // D435: and the hole with its vanes, against the outer edge, from where it is on the whole
   maps:           true,    // D433: with the exposures, what every reflection has of its own
   mapRing:        0.08,    // how large that may be on the rings (sigma, share of the light)
   mapHarmonic:    0.3,     // less for a higher harmonic
   mapLift:        0.3,     // more where an edge leaves little light, down to this share of it
   mapArm:         0.15,    // and across the vanes' arms
   mapSky:         [ 0.18, 0.05 ],   // the sky's own differences: knots this far apart (radii), at least so large (share of the light)
   mapRepeats:     6,       // how much a map takes of noise alone, from so many draws of it
   mapLeast:       1.5,     // a map is used when it takes this many times that
   placeLight:     0.35,    // how far a reflection's light may differ from place to place (of what it may from its class)
   // D465 (design 7.108): the light once more, on structures so wide (radii),
   // as sure of it as the sky beside each reflection lets it be ([]: never)
   lightSmooths:   [ 0.25, 0.5 ],
   lightBeside:    [ 1.2, 8 ],   // that sky: so many radii away, in so many directions
   lightTimes:     3,       // its unevenness counts so many times
   lightSure:      4        // taken when the parts left out gain so many times what they do by chance on that sky
};

// ----------------------------------------------------------------------------
// Small solvers and smooths
// ----------------------------------------------------------------------------

/*
 * The solution X of A X = B (A: m x m, B: m x k, row-major; both are
 * destroyed), by elimination with row pivoting; X is B on return, or null
 * when A is singular.
 */
function MLREdgesSolve( A, m, B, k )
{
   for ( let c = 0; c < m; ++c )
   {
      let p = c;
      for ( let r = c + 1; r < m; ++r )
         if ( Math.abs( A[r*m + c] ) > Math.abs( A[p*m + c] ) )
            p = r;
      const d = A[p*m + c];
      if ( !(Math.abs( d ) > 0) )
         return null;
      if ( p !== c )
      {
         for ( let j = 0; j < m; ++j )
         {
            const t = A[c*m + j];
            A[c*m + j] = A[p*m + j];
            A[p*m + j] = t;
         }
         for ( let j = 0; j < k; ++j )
         {
            const t = B[c*k + j];
            B[c*k + j] = B[p*k + j];
            B[p*k + j] = t;
         }
      }
      for ( let r = c + 1; r < m; ++r )
      {
         const f = A[r*m + c]/d;
         if ( f === 0 )
            continue;
         for ( let j = c; j < m; ++j )
            A[r*m + j] -= f*A[c*m + j];
         for ( let j = 0; j < k; ++j )
            B[r*k + j] -= f*B[c*k + j];
      }
   }
   for ( let c = m - 1; c >= 0; --c )
      for ( let j = 0; j < k; ++j )
      {
         let s = B[c*k + j];
         for ( let i = c + 1; i < m; ++i )
            s -= A[c*m + i]*B[i*k + j];
         B[c*k + j] = s/A[c*m + c];
      }
   return B;
}

/*
 * The half widths of three running means that together smooth as a Gaussian
 * of sigma cells.
 */
function MLREdgesBoxes( sigma )
{
   const ideal = Math.sqrt( 4*sigma*sigma + 1 );
   let low = Math.floor( ideal );
   if ( low % 2 === 0 )
      --low;
   low = Math.max( 1, low );
   const m = Math.round( (12*sigma*sigma - 3*low*low - 12*low - 9)/(-4*low - 4) );
   return [ 0, 1, 2 ].map( i => (((i < m) ? low : low + 2) - 1)/2 );
}

/*
 * Image a (w x w; Float64Array) smoothed by three running means (halves,
 * MLREdgesBoxes()), zero outside, in place; tmp and line (w) are scratch.
 */
function MLREdgesSmooth( a, w, halves, tmp, line )
{
   for ( const h of halves )
   {
      if ( h === 0 )
         continue;
      const k = 1/(2*h + 1);
      for ( let j = 0; j < w; ++j )
      {
         const row = j*w;
         let s = 0;
         for ( let i = 0; i < Math.min( h, w ); ++i )
            s += a[row + i];
         for ( let i = 0; i < w; ++i )
         {
            if ( i + h < w )
               s += a[row + i + h];
            if ( i - h - 1 >= 0 )
               s -= a[row + i - h - 1];
            tmp[row + i] = s*k;
         }
      }
      line.fill( 0 );
      for ( let j = 0; j < Math.min( h, w ); ++j )
         for ( let i = 0; i < w; ++i )
            line[i] += tmp[j*w + i];
      for ( let j = 0; j < w; ++j )
      {
         const add = (j + h < w) ? (j + h)*w : -1;
         const off = (j - h - 1 >= 0) ? (j - h - 1)*w : -1;
         if ( add >= 0 )
            for ( let i = 0; i < w; ++i )
               line[i] += tmp[add + i];
         if ( off >= 0 )
            for ( let i = 0; i < w; ++i )
               line[i] -= tmp[off + i];
         const row = j*w;
         for ( let i = 0; i < w; ++i )
            a[row + i] = line[i]*k;
      }
   }
   return a;
}

/*
 * The harmonics of the crescent curve exp( k cos t ) (mean 1) whose first
 * one is g: [ 1, h1, h2, h3, h4, h5 ] (cos n t); g is held within 1.7.
 */
function MLREdgesCrescent( g )
{
   const N = 256;
   const want = Math.min( 1.7, Math.abs( g ) );
   const Of = k =>
   {
      const h = [ 0, 0, 0, 0, 0, 0 ];
      for ( let i = 0; i < N; ++i )
      {
         const t = 2*Math.PI*i/N;
         const v = Math.exp( k*(Math.cos( t ) - 1) );
         for ( let n = 0; n < h.length; ++n )
            h[n] += v*Math.cos( n*t );
      }
      return h.map( ( v, n ) => ((n > 0) ? 2 : 1)*v/h[0] );
   };
   let lo = 0;
   let hi = 40;
   for ( let i = 0; i < 40; ++i )
   {
      const k = 0.5*(lo + hi);
      if ( Of( k )[1] < want )
         lo = k;
      else
         hi = k;
   }
   const h = Of( 0.5*(lo + hi) );
   return (g < 0) ? h.map( ( v, n ) => (n % 2 === 1) ? -v : v ) : h;
}

// ----------------------------------------------------------------------------
// One reflection
// ----------------------------------------------------------------------------

/*
 * The scene's map (E, usable: maps' cells) in cells of b x b of them: the
 * mean of the usable ones, usable where at least half of them are.
 */
function MLREdgesGrid( maps, E, usable, b )
{
   if ( b === 1 )
      return { E, usable, W: maps.width, H: maps.height, f: maps.factor };
   const W = Math.floor( maps.width/b );
   const H = Math.floor( maps.height/b );
   const out = new Float64Array( W*H );
   const ok = new Uint8Array( W*H );
   for ( let j = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i )
      {
         let s = 0;
         let n = 0;
         for ( let y = 0; y < b; ++y )
            for ( let x = 0; x < b; ++x )
            {
               const q = (j*b + y)*maps.width + i*b + x;
               if ( usable[q] )
               {
                  s += E[q];
                  ++n;
               }
            }
         if ( 2*n >= b*b )
         {
            out[j*W + i] = s/n;
            ok[j*W + i] = 1;
         }
      }
   return { E: out, usable: ok, W, H, f: maps.factor*b };
}

#define MLR_EDGES_WIDE           2.0
#define MLR_EDGES_SLANT          1.03    // a pattern's reflections over one around the star: light that falls slanting draws them larger

/*
 * A pattern's geometry for its records: { geometry (the pattern's), wide (the
 * same with a filled disc of MLR_EDGES_WIDE radii), star }.
 */
function MLREdgesBase( lattice, star )
{
   const wide = Object.assign( {}, MLRLatticeGeometry( Object.assign( {}, lattice, {
      discRadius: MLR_EDGES_WIDE*lattice.discRadius, epsilon: 0, edgeWidth: 0, holeEdgeWidth: -1, edgeTail: 0, edgeTailLength: 0, interior: null, align: null,
      vanes: null, vaneLines: null } ) ), { vanes: null, vaneLines: null } );
   return { geometry: Object.assign( {}, MLRLatticeGeometry( lattice ), { vanes: null, vaneLines: null, interior: null, align: null } ), wide, star };
}

/*
 * One reflection prepared: rr, a disc of MLRReflItems() (as drawn now), or
 * only { m, n } for a place where nothing is drawn; grid: MLREdgesGrid();
 * base: MLREdgesBase(); scale: the unit of light. On its patch: the pupil
 * coordinates U, V of every used cell (disc radii, image axes) and how they
 * change per px (the disc is stretched away from the axis), the pupil terms'
 * factor, the fine structure y of the image with this reflection in it, and
 * its noise. null when too little of it can be used. Model( record ): its light as
 * it is known by now, in the form of y (without: as drawn now); no cell is left
 * out for being as bright as that.
 */
function MLREdgesReflection( grid, rr, base, R, scale, o, Model )
{
   MLRHeartbeat( "edges" );
   const f = grid.f;
   const p = MLROrderPosition( rr.m, rr.n, base.geometry, base.star.a0, base.star.b0 );
   const cx = base.star.x + p.x;
   const cy = base.star.y + p.y;
   const half = Math.ceil( 1.12*o.patch*R/f ) + 1;
   const w = 2*half + 1;
   const x0 = Math.round( MLRToReduced( cx, f ) ) - half;
   const y0 = Math.round( MLRToReduced( cy, f ) ) - half;
   const tile = MLRNewTile( x0, y0, w, w, f );
   const cells = MLRRenderOrderCells( tile, base.star, base.wide, rr.m, rr.n, MLRNewCaptureBuffers( w*w ) );
   const dir = MLROrderDirection( rr.m, rr.n, 1, 0, 0, base.geometry.phi );
   const len = Math.hypot( dir.a, dir.b );
   const dx = dir.a/len;
   const dy = dir.b/len;
   const u = new Float64Array( w*w ).fill( NaN );
   const v = new Float64Array( w*w ).fill( NaN );
   const factor = new Float64Array( w*w );
   // D434 (design 7.95): the wide disc in the pattern's own radii. The two
   // go as the sines of their angles, not as their radii in the image
   const reach = base.wide.NA/base.geometry.NA;
   for ( let i = 0; i < cells.q.length; ++i )
   {
      const q = cells.q[i];
      const rho = reach*cells.rho[i];
      u[q] = rho*(cells.ct[i]*dx - cells.st[i]*dy);
      v[q] = rho*(cells.st[i]*dx + cells.ct[i]*dy);
      factor[q] = cells.E[i];
   }
   // ... and how those radii go with the image's px in the reflection's middle
   const mid = half*w + half;
   const slope = [ (u[mid + 1] - u[mid - 1])/(2*f), (u[mid + w] - u[mid - w])/(2*f), (v[mid + 1] - v[mid - 1])/(2*f), (v[mid + w] - v[mid - w])/(2*f) ];
   const Today = q => (q === undefined || q.weight === undefined) ? new Float64Array( w*w ) : MLRReflModel( tile, q, [ 0, 0 ], 1, false ).values;
   const places = (grid.discs !== undefined) ? grid.discs.map( list => Today( list.find( q => q.m === rr.m && q.n === rr.n ) ) ) : null;
   return MLREdgesRecord( grid, { rr, order: rr.m + "," + rr.n, tile, w, dx, dy, slope }, { u, v, factor, today: Today( rr ), places, Model }, R, scale, o );
}

/*
 * The rest of a reflection's record r ( { rr, order, tile, w, dx, dy } ) from
 * its pupil coordinates u, v (NaN: not of it), factor and today (as drawn
 * now), on its patch.
 *
 * D431: with grid.planes ( [ { E, shares, now, noise } ], the image itself first,
 * its shares null) and on.places (as drawn now at every place, as if all the light
 * lay there; now: how much of it a plane holds): r.planes of them; r.y, r.weight and what MLREdgesFine() takes
 * have r.n numbers, the r.cells of one plane after another; r.shares: how much
 * of each place's light a plane holds, against what the image holds; r.scales: what a plane is multiplied by,
 * so that its noise counts as o.shapeNoise times r.sigma's variance.
 */
function MLREdgesRecord( grid, r, on, R, scale, o )
{
   const { u, v, factor, today } = on;
   const f = grid.f;
   const w = r.w;
   const x0 = r.tile.x0;
   const y0 = r.tile.y0;
   const planes = (grid.planes !== undefined && grid.planes !== null) ? grid.planes : null;
   const P = (planes !== null) ? planes.length : 1;
   const images = [];
   for ( let p = 0; p < P; ++p )
      images.push( new Float64Array( w*w ) );
   const image = images[0];
   Object.assign( r, { planes: P, shares: (planes !== null) ? planes.map( q => q.shares ) : null, scales: new Float64Array( P ).fill( 1 ) } );
   const ok = new Uint8Array( w*w );
   let whole = 0;
   let used = 0;
   let disc = 0;
   let lit = 0;
   for ( let j = 1; j < w - 1; ++j )
      for ( let i = 1; i < w - 1; ++i )
      {
         const q = j*w + i;
         if ( !(u[q]*u[q] + v[q]*v[q] < o.patch*o.patch) || !(u[q - 1] === u[q - 1] && u[q + 1] === u[q + 1] && u[q - w] === u[q - w] && u[q + w] === u[q + w]) )
            continue;
         const inside = (u[q]*u[q] + v[q]*v[q] < 1) ? 1 : 0;
         ++whole;
         disc += inside;
         const X = x0 + i;
         const Y = y0 + j;
         if ( X < 0 || Y < 0 || X >= grid.W || Y >= grid.H || !grid.usable[Y*grid.W + X] )
            continue;
         image[q] = (grid.E[Y*grid.W + X] + today[q])/scale;
         for ( let p = 1; p < P; ++p )
         {
            let v = planes[p].E[Y*grid.W + X];
            for ( let k = 0; k < on.places.length; ++k )
               v += planes[p].now[k]*on.places[k][q];
            images[p][q] = v/scale;
         }
         ok[q] = 1;
         ++used;
         lit += inside;
      }
   if ( !(used >= o.minCells*whole) || used < 200 || lit < o.minLit*disc )
      return null;
   Object.assign( r, { share: used/whole, usable: used, halves: MLREdgesBoxes( Math.max( 2, o.smooth*R/f ) ),
                       img: new Float64Array( w*w ), tmp: new Float64Array( w*w ), line: new Float64Array( w ) } );
   const Cells = () =>
   {
      const list = [];
      for ( let q = 0; q < w*w; ++q )
         if ( ok[q] )
            list.push( q );
      r.idx = Int32Array.from( list );
      r.cells = list.length;
      r.n = P*r.cells;
      r.Q = MLRStackBackground( r.idx, w, w );
      for ( let q = 0; q < w*w; ++q )
         r.img[q] = ok[q];
      MLREdgesSmooth( r.img, w, r.halves, r.tmp, r.line );
      r.norm = Float64Array.from( r.idx, q => Math.max( r.img[q], 0.2 ) );
      r.y = new Float64Array( r.n );
      for ( let p = 0; p < P; ++p )
         for ( let t = 0; t < r.cells; ++t )
            r.y[p*r.cells + t] = images[p][r.idx[t]];
      MLREdgesFine( r, r.y );
   };
   const Plane = ( y, p ) => y.subarray( p*r.cells, (p + 1)*r.cells );
   let quiet = [];
   const Fields = () =>
   {
      const n = r.cells;
      quiet = [];
      for ( const k of [ "U", "V", "Ux", "Uy", "Vx", "Vy", "F" ] )
         r[k] = new Float64Array( n );
      for ( let t = 0; t < n; ++t )
      {
         const q = r.idx[t];
         r.U[t] = u[q];
         r.V[t] = v[q];
         r.Ux[t] = (u[q + 1] - u[q - 1])/(2*f);
         r.Uy[t] = (u[q + w] - u[q - w])/(2*f);
         r.Vx[t] = (v[q + 1] - v[q - 1])/(2*f);
         r.Vy[t] = (v[q + w] - v[q - w])/(2*f);
         r.F[t] = factor[q];
         const rho = Math.hypot( u[q], v[q] );
         if ( rho > 1.2 || rho < 0.3 )
            quiet.push( t );
      }
   };
   // the light as it is known, in all planes: with a fitted model that; else as
   // drawn now
   const Known = () =>
   {
      if ( on.Model !== undefined && on.Model !== null )
      {
         Fields();
         return on.Model( r );
      }
      const m = new Float64Array( r.n );
      for ( let t = 0; t < r.cells; ++t )
      {
         const q = r.idx[t];
         m[t] = today[q]/scale;
         for ( let p = 1; p < P; ++p )
            for ( let k = 0; k < on.places.length; ++k )
               m[p*r.cells + t] += planes[p].now[k]*on.places[k][q]/scale;
      }
      return MLREdgesFine( r, m );
   };
   Cells();
   for ( let pass = 0; pass < 4; ++pass )
   {
      // D436 (design 7.97): what is left of a star stands out of the light that
      // is known, and by itself; the brightest parts of a reflection do not
      let out = 0;
      const known = Known();
      for ( let p = 0; p < P; ++p )
      {
         const y = Plane( r.y, p );
         const e = Plane( known, p ).map( ( m, t ) => y[t] - m );
         const s = Math.min( MLRMADSigma( y ), MLRMADSigma( e ) );
         for ( let t = 0; t < r.cells; ++t )
            if ( Math.min( Math.abs( y[t] ), Math.abs( e[t] ) ) > o.clip*s && ok[r.idx[t]] === 1 )
            {
               ok[r.idx[t]] = 0;
               ++out;
            }
      }
      if ( out === 0 )
         break;
      if ( r.cells - out < o.minCells*whole )
         return null;
      Cells();
   }
   Fields();
   const n = r.cells;
   const Sigma = y => MLRMADSigma( (quiet.length > 50) ? quiet.map( t => y[t] ) : y );
   r.sigma = Sigma( Plane( r.y, 0 ) );
   if ( !(r.sigma > 0) )
      return null;
   for ( let p = 1; p < P; ++p )
   {
      const y = Plane( r.y, p );
      const s = Sigma( y );
      if ( !(s > 0) )
         return null;
      r.scales[p] = r.sigma*Math.sqrt( o.shapeNoise/planes[p].noise )/s;
      for ( let t = 0; t < n; ++t )
         y[t] *= r.scales[p];
   }
   r.today = MLREdgesFine( r, MLREdgesOnFirst( r, Float64Array.from( r.idx, q => today[q]/scale ) ) );
   r.weight = new Float64Array( r.n ).fill( 1 );
   return r;
}

/*
 * The fine structure of values v (Float64Array, changed) on a reflection's
 * cells: less a cubic background, less its own smooth over them. D431: in the
 * differences of stacks there is no nebula to be rid of: less the background
 * alone.
 */
function MLREdgesFine( r, v )
{
   for ( let p = 1; p < r.planes; ++p )
      MLRStackProject( r.Q, v.subarray( p*r.cells, (p + 1)*r.cells ) );
   const u = (r.planes > 1) ? v.subarray( 0, r.cells ) : v;
   MLRStackProject( r.Q, u );
   r.img.fill( 0 );
   for ( let t = 0; t < r.cells; ++t )
      r.img[r.idx[t]] = u[t];
   MLREdgesSmooth( r.img, r.w, r.halves, r.tmp, r.line );
   for ( let t = 0; t < r.cells; ++t )
      u[t] -= r.img[r.idx[t]]/r.norm[t];
   return v;
}

/*
 * D431: the light v of one donut on a reflection's cells in all its planes: it
 * is the same in every exposure, so the differences hold nothing of it.
 */
function MLREdgesOnFirst( r, v )
{
   if ( r.planes === 1 )
      return v;
   const out = new Float64Array( r.n );
   out.set( v );
   return out;
}

/*
 * The weights of a reflection's cells against the nebula: from what the fit
 * leaves of the fine structure (e), smoothed over 0.025 radii and squared,
 * its mean over 0.063 radii about each cell: 1 on the quiet fifth of the
 * cells, less where more is left.
 */
function MLREdgesWeights( r, e, R )
{
   if ( r.planes > 1 )
   {
      // D431: there is no nebula in the differences
      const out = new Float64Array( r.n ).fill( 1 );
      out.set( MLREdgesWeights( Object.assign( {}, r, { planes: 1, n: r.cells } ), e.subarray( 0, r.cells ), R ) );
      return out;
   }
   const Smooth = ( v, sigma ) =>
   {
      const k = MLRStackKernel( Math.max( 0.7, sigma*R/r.tile.scale ) );
      const a = new Float64Array( r.w*r.w );
      const b = new Float64Array( r.w*r.w );
      const out = new Float64Array( r.w*r.w );
      const norm = new Float64Array( r.w*r.w );
      for ( let t = 0; t < r.n; ++t )
      {
         a[r.idx[t]] = v[t];
         b[r.idx[t]] = 1;
      }
      MLRStackBlur( a, r.w, r.w, k, r.tmp, out );
      MLRStackBlur( b, r.w, r.w, k, r.tmp, norm );
      return Float64Array.from( r.idx, q => out[q]/Math.max( norm[q], 0.1 ) );
   };
   const s = Smooth( e, 0.025 );
   const v = Smooth( s.map( x => x*x ), 0.063 );
   const low = Float64Array.from( v ).sort()[Math.floor( 0.2*v.length )];
   return v.map( x => (x > low) ? low/x : 1 );
}

// ----------------------------------------------------------------------------
// The donut
// ----------------------------------------------------------------------------

/*
 * The donuts of a reflection on its cells: g = { ro, wo, rh, wh (radii),
 * hx, hy (the hole's middle), depth, half, blur (the vanes' shadows), angles
 * (radians), centre (of the light) , places: [ [ dx, dy, share ] ] (px, of
 * this reflection), fringe (radii, 0: none; D310), radial ( { from, step, v }
 * of MLRRadialValue(), or null; D311), strip (D347: the table of the shadows'
 * measured profile, or null: depth, half and blur) }, as MLRRenderOrder() draws the
 * pattern of MLRStackLattice(). For every place and lit cell: Each( t (the
 * cell), e (what a light of 1 gives it), h (0 on the inner circle of the
 * light, 1 on the outer), ct, st (its direction there), a (its radius: the
 * hole's edge at rh/ro, the outer one at 1), cp, sp (its direction from the
 * donut's middle, image axes), place (its number) ). D431: g.centres: the point
 * the light falls from at each place, in place of centre; the cell is one of all
 * planes, e with the plane's share of the place, which may be below 0. A place's own
 * share is what the image holds of it: its share of the exposures times how
 * strong the pattern is there. g.places may have a place in several parts (
 * MLREdgesShape()): [ dx, dy, share, the place's number, turn (radians), and
 * how much of dx and dy comes from the light's tilt (px; 0 without) ]. D435:
 * g.holes: how far the hole and its vanes lie at every place from where they are
 * on the whole ( [ [ x, y ] ], radii ), or null.
 */
function MLREdgesDonuts( r, R, g, Each )
{
   const f = r.tile.scale;
   const Wo = Math.sqrt( f*f + g.wo*g.wo*R*R );
   const Wh = Math.sqrt( f*f + g.wh*g.wh*R*R );
   const ro = g.ro;
   const eps = g.rh/ro;
   let hx = g.hx/ro;
   let hy = g.hy/ro;
   const lines = (g.depth > 0 && g.rh > 0) ? g.angles.length : 0;
   const sn = g.angles.map( a => Math.sin( a ) );
   const cs = g.angles.map( a => Math.cos( a ) );
   const beside = g.angles.map( ( a, k ) => -hx*sn[k] + hy*cs[k] );
   const holes = (g.holes !== undefined && g.holes !== null) ? g.holes : null;   // D435
   const arms = (r.arms !== undefined && r.arms.length === 2*lines) ? r.arms : null;   // D404
   const wide = 2*g.half/ro;
   const soft = Math.sqrt( Wo*Wo/(R*R) + g.blur*g.blur )/ro;
   const vaneReach = (wide + soft)/2;
   const vaneMost = Math.min( 1, wide/soft );
   const strip = (g.strip !== undefined) ? g.strip : null;
   const k0 = MLR_STACK_LIGHT_KNOTS[0];
   const kd = MLR_STACK_LIGHT_KNOTS[1] - k0;
   const w = g.fringe*R;
   const radial = g.radial;
   const far = 1 + (0.75*Wo + 1.2*MLR_FRINGE_DARK*w)/(R*ro);
   const aside = (holes === null) ? Math.hypot( hx, hy ) : holes.reduce( ( m, q ) => Math.max( m, Math.hypot( g.hx + q[0], g.hy + q[1] )/ro ), 0 );
   const near = Math.max( 0, eps - aside - (0.75*Wh + 1.2*MLR_FRINGE_DARK*w)/(R*ro) );
   const cells = r.cells;
   for ( let part = 0; part < g.places.length; ++part )
   {
      const c = g.places[part];
      const place = (c.length > 3) ? c[3] : part;
      if ( holes !== null )
      {
         hx = (g.hx + holes[place][0])/ro;
         hy = (g.hy + holes[place][1])/ro;
         for ( let k = 0; k < lines; ++k )
            beside[k] = -hx*Math.sin( g.angles[k] ) + hy*Math.cos( g.angles[k] );
      }
      if ( c.length > 4 )
         for ( let k = 0; k < lines; ++k )
         {
            // (the hole turns with the vanes: their distance beside it stays)
            sn[k] = Math.sin( g.angles[k] + c[4] );
            cs[k] = Math.cos( g.angles[k] + c[4] );
         }
      // the direction from the star, turned with it
      const tc = (c.length > 4) ? Math.cos( c[4] ) : 1;
      const ts = (c.length > 4) ? Math.sin( c[4] ) : 0;
      // D434 (design 7.95): the light's tilt moves the donut in the pupil's
      // radii, the same all over it, and so also changes its size in the
      // image a little; the rest moves it in the image
      const tilted = c.length > 6 && r.slope !== undefined;
      const mx = tilted ? c[0] - c[5] : c[0];
      const my = tilted ? c[1] - c[6] : c[1];
      const tu = tilted ? r.slope[0]*c[5] + r.slope[1]*c[6] : 0;
      const tv = tilted ? r.slope[2]*c[5] + r.slope[3]*c[6] : 0;
      const dx = tc*r.dx - ts*r.dy;
      const dy = ts*r.dx + tc*r.dy;
      const from = (g.centres !== undefined && g.centres !== null) ? g.centres[place] : g.centre;
      const c0 = from[0]*dx + from[1]*dy;
      const c1 = from[1]*dx - from[0]*dy;
      const shares = (r.shares === null) ? null : r.shares.map( ( q, p ) => ((q === null) ? 1 : q[place])*c[2]*r.scales[p] );
      for ( let t = 0; t < cells; ++t )
      {
         const u = r.U[t] - r.Ux[t]*mx - r.Uy[t]*my - tu;
         const v = r.V[t] - r.Vx[t]*mx - r.Vy[t]*my - tv;
         const d = Math.sqrt( u*u + v*v );
         const rho = d/ro;
         if ( rho > far || rho < near || !(d > 0) )
            continue;
         const cp = u/d;
         const sp = v/d;
         const gx = (r.Ux[t]*cp + r.Vx[t]*sp)/ro;
         const gy = (r.Uy[t]*cp + r.Vy[t]*sp)/ro;
         const slope = Math.sqrt( gx*gx + gy*gy );
         let a = rho;
         if ( eps > 0 && rho < 1 )
         {
            const rIn = eps + hx*cp + hy*sp;
            a = (rho <= rIn) ? rho*eps/rIn : eps + (rho - rIn)*(1 - eps)/(1 - rIn);
         }
         let e;
         if ( w > 0 )
         {
            const dOut = (1 - a)/slope;
            if ( dOut < -(Wo/2 + MLR_FRINGE_DARK*w) )
               continue;
            e = MLRFringeEdge( dOut, Wo, w );
            if ( eps > 0 )
            {
               const dHole = (a - eps)/slope;
               if ( dHole < -(Wh/2 + MLR_FRINGE_DARK*w) )
                  continue;
               e *= MLRFringeEdge( dHole, Wh, w );
            }
         }
         else
         {
            e = 0.5 - (a - 1)/(slope*Wo);
            e = (e < 0) ? 0 : ((e > 1) ? 1 : e);
            if ( eps > 0 )
            {
               const h = 0.5 - (a - eps)/(slope*Wh);
               e -= (h < 0) ? 0 : ((h > 1) ? 1 : h);
            }
         }
         if ( !(e > 0) )
            continue;
         if ( radial !== null )
            e *= MLRRadialValue( radial, a );
         for ( let k = 0; k < lines; ++k )
         {
            const own = (arms === null) ? 0 : arms[(cp*cs[k] + sp*sn[k] >= 0) ? 2*k : 2*k + 1]/ro;
            const x = Math.abs( a*(sp*cs[k] - cp*sn[k]) - beside[k] - own );
            if ( strip !== null )
               e *= MLRVaneTableAt( strip, x );
            else if ( x < vaneReach )
               e *= 1 - g.depth*Math.min( vaneMost, (vaneReach - x)/soft );
         }
         const x = ro*a*(cp*dx + sp*dy) - c0;
         const y = (ro*a*(sp*dx - cp*dy) - c1)*((r.mirror !== undefined) ? r.mirror : 1);
         const q = Math.sqrt( x*x + y*y );
         const h = (q - k0)/kd;
         if ( shares === null )
            Each( t, e*c[2]*r.F[t], (h < 0) ? 0 : ((h > 1) ? 1 : h), (q > 0) ? x/q : 1, (q > 0) ? y/q : 0, a, cp, sp, place );
         else
            for ( let p = 0; p < shares.length; ++p )
               if ( shares[p] !== 0 )
                  Each( p*cells + t, e*shares[p]*r.F[t], (h < 0) ? 0 : ((h > 1) ? 1 : h), (q > 0) ? x/q : 1, (q > 0) ? y/q : 0, a, cp, sp, place );
      }
   }
}

// the light's numbers of a reflection: round each of the two circles a mean
// and (D401, design 7.87) five harmonics; three could not follow a step at a vane
#define MLR_EDGES_ROUND          11
#define MLR_EDGES_LIGHT          22

/*
 * The fine structure of each of the light's numbers: MLR_EDGES_LIGHT columns
 * in the order of a template's coefficients (MLRInteriorValue()); D431: with
 * g.each so many for each place, one after another. plain: as they are, not
 * their fine structure.
 */
function MLREdgesColumns( r, R, g, plain )
{
   const all = [];
   for ( let k = 0; k < MLR_EDGES_LIGHT*((g.each === true) ? g.count : 1); ++k )
      all.push( new Float64Array( r.n ) );
   const P = MLR_EDGES_ROUND;
   const of = [];
   for ( let k = 0; k < g.count; ++k )
      of.push( (g.each === true) ? all.slice( k*MLR_EDGES_LIGHT, (k + 1)*MLR_EDGES_LIGHT ) : all );
   MLREdgesDonuts( r, R, g, ( t, e, h, ct, st, ra, cp, sp, place ) =>
   {
      const A = of[place];
      const b = e*h;
      const a = e - b;
      A[0][t] += a;
      A[P][t] += b;
      let c = 1;
      let s = 0;
      for ( let j = 1; j < P; j += 2 )
      {
         const x = c*ct - s*st;
         s = s*ct + c*st;
         c = x;
         A[j][t] += a*c;
         A[j + 1][t] += a*s;
         A[P + j][t] += b*c;
         A[P + j + 1][t] += b*s;
      }
   } );
   if ( !plain )
      for ( const a of all )
         MLREdgesFine( r, a );
   return all;
}

/*
 * D431: where in the light c of a reflection (one for all places, or one for
 * each) that of a place begins.
 */
function MLREdgesLightFrom( c, place )
{
   return (c.length > MLR_EDGES_LIGHT) ? place*MLR_EDGES_LIGHT : 0;
}

/*
 * The fine structure of a reflection with light c; as the tool draws it
 * (never below 0), or as the fit solves for it (free).
 */
function MLREdgesDraw( r, R, g, c, free )
{
   const out = new Float64Array( r.n );
   MLREdgesDonuts( r, R, g, ( t, e, h, ct, st, a, cp, sp, place ) =>
   {
      const l = MLREdgesLightAt( c, h, ct, st, MLREdgesLightFrom( c, place ) );
      if ( l > 0 || free )
         out[t] += e*l;
   } );
   return MLREdgesFine( r, out );
}

/*
 * The light c between the two circles (h: 0 on the inner, 1 on the outer) in
 * the direction ct, st; from: where its numbers begin in c.
 */
function MLREdgesLightAt( c, h, ct, st, from )
{
   const P = from + MLR_EDGES_ROUND;
   let v0 = c[from];
   let v1 = c[P];
   let x = 1;
   let y = 0;
   for ( let j = 1; j < MLR_EDGES_ROUND; j += 2 )
   {
      const z = x*ct - y*st;
      y = y*ct + x*st;
      x = z;
      v0 += c[from + j]*x + c[from + j + 1]*y;
      v1 += c[P + j]*x + c[P + j + 1]*y;
   }
   return v0 + h*(v1 - v0);
}

/*
 * The light c of a reflection in each place and lit cell of its donuts:
 * Each( t (the cell), v (the light), a (its radius), cp, sp (its direction,
 * image axes) ).
 */
function MLREdgesLit( r, R, g, c, Each )
{
   MLREdgesDonuts( r, R, g, ( t, e, h, ct, st, a, cp, sp, place ) => { Each( t, e*MLREdgesLightAt( c, h, ct, st, MLREdgesLightFrom( c, place ) ), a, cp, sp ); } );
}

// ----------------------------------------------------------------------------
// The light
// ----------------------------------------------------------------------------

function MLREdgesHarmonic( j )
{
   return (((j % MLR_EDGES_ROUND) + 1) >> 1);
}

/*
 * D397 (design 7.87): the grid is its own mirror image, so the light of (2, 1)
 * falls as that of (2, -1) seen in a mirror: -1 for the orders of a class that
 * are the others' mirror images, else 1.
 */
function MLREdgesMirror( m, n )
{
   return (m*n*(Math.abs( m ) - Math.abs( n )) < 0) ? -1 : 1;
}

/*
 * The light c of a class's pattern as a reflection with that mirror has it, or
 * back: its parts across the order's direction change sign.
 */
function MLREdgesMirrored( c, mirror )
{
   return (mirror < 0) ? Array.from( c, ( x, j ) => ((j % MLR_EDGES_ROUND) > 0 && (j % MLR_EDGES_ROUND) % 2 === 0) ? -x : x ) : Array.from( c );
}

/*
 * The light of every reflection of refl for the donuts G (one record each),
 * with their weights: per class a pattern near the crescent of classes[ key
 * ] ( { mean, a0 } ), per reflection a strength and a small part of its own
 * (loose: [ class, strength, own ], sigmas in shares of a0, the last and the
 * first less for a higher harmonic). noise: the variance's factor. known: what
 * this returned for the same donuts with other weights, or null.
 *
 * Returns { light: [ per reflection ], classes: { key: pattern }, total (the
 * chi-square with what the departures cost), A (the columns), N, b (the
 * weighted normal equations) }.
 */
function MLREdgesLight( refl, R, G, classes, loose, noise, known )
{
   return MLREdgesSolveLight( refl, refl.map( ( r, i ) =>
   {
      MLRHeartbeat( "edges" );
      const A = (known !== null) ? known.keep[i].A : MLREdgesColumns( r, R, G[i] );
      return Object.assign( { A }, MLREdgesEquations( r, A, noise, null, 1 )[0] );
   } ), classes, loose );
}

/*
 * The sums of w a b over the cells for every column a of A and b of B (lists
 * of arrays): an A.length x B.length matrix, row-major. A piece of the cells at
 * a time, which stays in the processor's cache.
 */
function MLREdgesProducts( A, B, w )
{
   const m = B.length;
   const out = new Float64Array( A.length*m );
   const piece = 1024;
   const wa = new Float64Array( piece );
   for ( let from = 0; from < w.length; from += piece )
   {
      const n = Math.min( piece, w.length - from );
      for ( let j = 0; j < A.length; ++j )
      {
         const a = A[j];
         for ( let t = 0; t < n; ++t )
            wa[t] = w[from + t]*a[from + t];
         const last = (A === B) ? j + 1 : m;
         const q = j*m;
         let k = 0;
         for ( ; k + 3 < last; k += 4 )
         {
            const b0 = B[k];
            const b1 = B[k + 1];
            const b2 = B[k + 2];
            const b3 = B[k + 3];
            let v0 = out[q + k];
            let v1 = out[q + k + 1];
            let v2 = out[q + k + 2];
            let v3 = out[q + k + 3];
            for ( let t = 0; t < n; ++t )
            {
               const x = wa[t];
               v0 += x*b0[from + t];
               v1 += x*b1[from + t];
               v2 += x*b2[from + t];
               v3 += x*b3[from + t];
            }
            out[q + k] = v0;
            out[q + k + 1] = v1;
            out[q + k + 2] = v2;
            out[q + k + 3] = v3;
         }
         for ( ; k < last; ++k )
         {
            const b = B[k];
            let v = out[q + k];
            for ( let t = 0; t < n; ++t )
               v += wa[t]*b[from + t];
            out[q + k] = v;
         }
      }
   }
   if ( A === B )
      for ( let j = 0; j < m; ++j )
         for ( let k = 0; k < j; ++k )
            out[k*m + j] = out[j*m + k];
   return out;
}

/*
 * The weighted normal equations of the light of reflection r for its columns
 * A: { N, b, yy } for each of count parts of its cells (part: the part of each
 * cell, or null: one part). noise: the variance's factor, but for a reflection
 * that has its own (r.noise, D465).
 */
function MLREdgesEquations( r, A, noise, part, count )
{
   const s = 1/(((r.noise !== undefined) ? r.noise : noise)*r.sigma*r.sigma);
   const out = [];
   for ( let q = 0; q < count; ++q )
   {
      const w = r.weight.map( ( x, t ) => (part === null || part[t] === q) ? s*x : 0 );
      let yy = 0;
      for ( let t = 0; t < r.n; ++t )
         yy += w[t]*r.y[t]*r.y[t];
      out.push( { N: MLREdgesProducts( A, A, w ), b: MLREdgesProducts( A, [ r.y ], w ), yy } );
   }
   return out;
}

/*
 * The light of every reflection from its equations keep (MLREdgesLight()'s
 * result).
 */
function MLREdgesSolveLight( refl, keep, classes, loose )
{
   // D431: the numbers of the light at every place, or of one light; a number's
   // variance is that of all places together and of each by itself
   const p = (keep.length > 0) ? keep[0].b.length : MLR_EDGES_LIGHT;
   const alone = (p > MLR_EDGES_LIGHT) ? loose[3]*loose[3] : 0;
   const Held1 = ( s, j, k ) => (j === k) ? s*s*(1 + alone) : (((j - k) % MLR_EDGES_LIGHT === 0) ? s*s : 0);
   const light = new Array( refl.length );
   const pattern = {};
   let total = 0;
   for ( const key of Object.keys( classes ) )
   {
      const { a0 } = classes[key];
      const mean = Float64Array.from( { length: p }, ( v, j ) => classes[key].mean[j % MLR_EDGES_LIGHT] );
      const ids = refl.map( ( r, i ) => i ).filter( i => refl[i].cls === key );
      if ( ids.length === 0 )
      {
         pattern[key] = mean.slice();
         continue;
      }
      // the pattern's own covariance, inverted once
      const C = new Float64Array( p*p );
      for ( let j = 0; j < p; ++j )
      {
         const s = loose[0]*a0/Math.max( 1, MLREdgesHarmonic( j ) );
         for ( let k = 0; k < p; ++k )
            C[j*p + k] = 0.25*mean[j]*mean[k] + Held1( s, j, k );
      }
      const I = new Float64Array( p*p );
      for ( let j = 0; j < p; ++j )
         I[j*p + j] = 1;
      const P = MLREdgesSolve( C, p, I, p );
      let m = Float64Array.from( mean );
      const Own = () =>
      {
         const S = new Float64Array( p*p );
         for ( let j = 0; j < p; ++j )
         {
            const s = loose[2]*a0/Math.max( 1, MLREdgesHarmonic( j ) );
            for ( let k = 0; k < p; ++k )
               S[j*p + k] = loose[1]*loose[1]*m[j]*m[k] + Held1( s, j, k );
         }
         return S;
      };
      // ( 1 + N S ), S the covariance of a reflection's own part
      const Held = ( N, S ) =>
      {
         const M = new Float64Array( p*p );
         for ( let j = 0; j < p; ++j )
            for ( let k = 0; k < p; ++k )
            {
               let v = (j === k) ? 1 : 0;
               for ( let l = 0; l < p; ++l )
                  v += N[j*p + l]*S[l*p + k];
               M[j*p + k] = v;
            }
         return M;
      };
      for ( let round = 0; round < 3; ++round )
      {
         const S = Own();
         const N = Float64Array.from( P );
         const b = new Float64Array( p );
         for ( let j = 0; j < p; ++j )
            for ( let k = 0; k < p; ++k )
               b[j] += P[j*p + k]*mean[k];
         for ( const i of ids )
         {
            const q = keep[i];
            const B = new Float64Array( p*(p + 1) );
            for ( let j = 0; j < p; ++j )
            {
               for ( let k = 0; k < p; ++k )
                  B[j*(p + 1) + k] = q.N[j*p + k];
               B[j*(p + 1) + p] = q.b[j];
            }
            MLREdgesSolve( Held( q.N, S ), p, B, p + 1 );
            for ( let j = 0; j < p; ++j )
            {
               for ( let k = 0; k < p; ++k )
                  N[j*p + k] += B[j*(p + 1) + k];
               b[j] += B[j*(p + 1) + p];
            }
         }
         const x = MLREdgesSolve( N, p, b, 1 );
         if ( x !== null )
            m = x;
      }
      for ( let j = 0; j < p; ++j )
         for ( let k = 0; k < p; ++k )
            total += (m[j] - mean[j])*P[j*p + k]*(m[k] - mean[k]);
      const S = Own();
      for ( const i of ids )
      {
         const q = keep[i];
         const e = new Float64Array( p );
         for ( let j = 0; j < p; ++j )
         {
            e[j] = q.b[j];
            for ( let k = 0; k < p; ++k )
               e[j] -= q.N[j*p + k]*m[k];
         }
         MLREdgesSolve( Held( q.N, S ), p, e, 1 );
         const c = Float64Array.from( m );
         for ( let j = 0; j < p; ++j )
         {
            let d = 0;
            for ( let k = 0; k < p; ++k )
               d += S[j*p + k]*e[k];
            c[j] += d;
            total += d*e[j];
         }
         let chi2 = q.yy;
         for ( let j = 0; j < p; ++j )
         {
            chi2 -= 2*c[j]*q.b[j];
            for ( let k = 0; k < p; ++k )
               chi2 += c[j]*c[k]*q.N[j*p + k];
         }
         total += chi2;
         light[i] = c;
      }
      pattern[key] = m;
   }
   return { light, classes: pattern, total, keep };
}

/*
 * The sector (of o.sectors about the middle) of every number of reflection r.
 */
function MLREdgesSectors( r, o )
{
   return Int32Array.from( { length: r.n }, ( u, t ) =>
      Math.min( o.sectors - 1, Math.floor( 0.5*(Math.atan2( r.V[t % r.cells], r.U[t % r.cells] )/Math.PI + 1)*o.sectors ) ) );
}

/*
 * D398 (design 7.87): the light tried on cells it was not fitted to. Every
 * reflection's cells are divided into o.sectors sectors about its middle, and
 * these into o.folds parts; the light of all reflections for the donuts G is
 * fitted without one part at a time, for each of the values own of how far a
 * reflection's light may be its own (o.lightLight's last number).
 *
 * now: per reflection the fine structure of what is drawn now, or null: only
 * the value is wanted.
 *
 * Returns { own (the value that shows the parts left out best), rows (per
 * reflection { before, after, error }: what now leaves of the parts left out
 * and what the light fitted without them leaves, as drawn; the cells count as
 * much as the nebula lets them after either, on average; error: of their
 * difference, from its scatter over the sectors) }.
 */
function MLREdgesHeldOut( refl, R, G, classes, own, now, o )
{
   const sectors = refl.map( r => MLREdgesSectors( r, o ) );
   const parts = sectors.map( s => s.map( q => q % o.folds ) );
   const eq = refl.map( ( r, i ) =>
   {
      MLRHeartbeat( "edges" );
      return MLREdgesEquations( r, MLREdgesColumns( r, R, G[i] ), o.lightNoise, parts[i], o.folds );
   } );
   const p = eq[0][0].b.length;
   // the equations without part k
   const Without = k => eq.map( e =>
   {
      const N = new Float64Array( p*p );
      const b = new Float64Array( p );
      let yy = 0;
      e.forEach( ( q, l ) =>
      {
         if ( l === k )
            return;
         for ( let j = 0; j < p*p; ++j )
            N[j] += q.N[j];
         for ( let j = 0; j < p; ++j )
            b[j] += q.b[j];
         yy += q.yy;
      } );
      return { N, b, yy };
   } );
   let best = null;
   for ( const w of own )
   {
      let left = 0;
      const light = [];
      for ( let k = 0; k < o.folds; ++k )
      {
         const l = MLREdgesSolveLight( refl, Without( k ), classes, [ o.lightLight[0], o.lightLight[1], w, o.placeLight ] ).light;
         light.push( l );
         eq.forEach( ( e, i ) =>
         {
            const c = l[i];
            left += e[k].yy;
            for ( let j = 0; j < p; ++j )
            {
               left -= 2*c[j]*e[k].b[j];
               for ( let q = 0; q < p; ++q )
                  left += c[j]*c[q]*e[k].N[j*p + q];
            }
         } );
      }
      if ( best === null || left < best.left )
         best = { own: w, left, light };
   }
   return { own: best.own, rows: (now === null) ? null : refl.map( ( r, i ) =>
   {
      const models = best.light.map( l => MLREdgesDraw( r, R, G[i], l[i], false ) );
      const b = Float64Array.from( r.y, ( y, t ) => y - models[parts[i][t]][t] );
      const a = Float64Array.from( r.y, ( y, t ) => y - now[i][t] );
      const wa = MLREdgesWeights( r, a, R );
      const wb = MLREdgesWeights( r, b, R );
      const s = 0.5/(r.sigma*r.sigma);
      let before = 0;
      let after = 0;
      const gain = new Float64Array( o.sectors );
      const cells = new Float64Array( o.sectors );
      for ( let t = 0; t < r.n; ++t )
      {
         const u = s*(wa[t] + wb[t])*a[t]*a[t];
         const v = s*(wa[t] + wb[t])*b[t]*b[t];
         before += u;
         after += v;
         gain[sectors[i][t]] += u - v;
         ++cells[sectors[i][t]];
      }
      const seen = Array.from( gain ).filter( ( g, k ) => cells[k] > 0 );
      const n = seen.length;
      const mean = seen.reduce( ( x, g ) => x + g, 0 )/n;
      const error = (n > 1) ? Math.sqrt( seen.reduce( ( x, g ) => x + (g - mean)*(g - mean), 0 )*n/(n - 1) ) : Math.abs( mean );
      return { before, after, error };
   } ) };
}

/*
 * D465 (design 7.108): the light of the reflections measured on wider
 * structures too. The fine structure (o.smooth) shows the edges and leaves the
 * nebula out, and its noise counts o.lightNoise times: right for a bright
 * pattern on nebula. Of a faint one on an even sky little is seen that way: all
 * its reflections come out nearly alike, and their bright sides stay. Here the
 * light is fitted on every width of o.lightSmooths, and the noise is what the
 * image's own sky beside each reflection looks like through the numbers of its
 * light.
 *
 * Nothing changes unless the image shows that the present light is wrong: the
 * light fitted without one part of the reflections at a time has to show the
 * parts left out better than the present one does, and by more than it seems to
 * on the sky beside them with the present light laid on it (o.lightSure times
 * the scatter over the directions), and so on every width: what is wrong with a
 * light shows on all of them, a patch of nebula on one. Of the ways that pass,
 * the one is taken that finds a light laid on that sky again with the least
 * error. The fine structure has the last word (R91): it shows little of a faint
 * pattern, but where it shows the parts left out worse with the new light than
 * with the present one, both fitted without them, the present light stays.
 *
 * c: { maps, o, R, base, scale, classes, usable, grid (the joined cells), fine
 * (the finer ones, or the same), refl and coarse (the reflections on either),
 * light (the present one, per reflection), own (how far it is a reflection's
 * own), Shape( r, i ) (the donut of reflection i on r), Placed( r ), Sky( light )
 * (the image less the pattern with it), LightOf( refl, own ), known (D466: true
 * when another fit of this image has shown that the light is wrong: every way
 * passes), Log }.
 *
 * Returns { smooth, own, refl, coarse, sure } (their noise in r.noise; sure: the
 * times the scatter) or null: the present light stays.
 */
function MLREdgesWiderLight( c )
{
   const { maps, o, R, refl, Log } = c;
   const p = MLR_EDGES_LIGHT;
   const Loose = own => [ o.lightLight[0], o.lightLight[1], own, o.placeLight ];
   const Mean = list => list.reduce( ( s, v ) => s + v, 0 )/list.length;
   // a reflection's cells against their noise: the finer ones hold more
   const Worth = r => r.cells/(r.sigma*r.sigma);
   // the reflections with structures so wide, on the finer and the joined cells
   const Records = smooth =>
   {
      const wide = Object.assign( {}, o, { smooth } );
      const On = grid => refl.map( ( was, i ) =>
      {
         const r = MLREdgesReflection( grid, was.rr, c.base, R, c.scale, wide, q =>
            MLREdgesDraw( q, R, c.Shape( Object.assign( q, { mirror: was.mirror, at: was.at, motion: was.motion, cls: was.cls } ), i ), c.light[i], false ) );
         return (r !== null) ? c.Placed( r ) : null;
      } );
      const joined = On( c.grid );
      const fine = (c.fine === c.grid) ? joined : On( c.fine );
      return joined.concat( fine ).every( r => r !== null ) ? { smooth, refl: fine, coarse: joined } : null;
   };
   // the sky in so many directions beside every reflection, where the cells
   // of one are used; light: of the pattern, which is not in it
   const Beside = light =>
   {
      const sky = c.Sky( light );
      const joinedBy = Math.max( 1, Math.round( c.grid.f/maps.factor ) );
      const list = [];
      for ( let k = 0; k < o.lightBeside[1]; ++k )
      {
         const t = 2*Math.PI*k/o.lightBeside[1];
         const moved = MLREdgesMoved( maps, sky, c.usable, Math.round( o.lightBeside[0]*R/maps.factor*Math.cos( t ) ), Math.round( o.lightBeside[0]*R/maps.factor*Math.sin( t ) ) );
         list.push( MLREdgesGrid( maps, moved.E, moved.usable, joinedBy ) );
      }
      return list;
   };
   // the parts of a reflection's equations but part k (-1: all); by: the
   // noise; on: a light laid on them
   const Whole = ( parts, k, by, on ) =>
   {
      const e = { N: new Float64Array( p*p ), b: new Float64Array( p ), yy: 0 };
      parts.forEach( ( q, l ) =>
      {
         if ( l === k )
            return;
         q.N.forEach( ( v, j ) => { e.N[j] += v/by; } );
         q.b.forEach( ( v, j ) => { e.b[j] += v/by; } );
      } );
      if ( on !== null )
         MLREdgesTimes( e.N, on ).forEach( ( v, j ) => { e.b[j] += v; } );
      return e;
   };
   const widths = [];
   const passed = [];
   let beside = null;
   // the reflections and the sky beside them on structures so wide: their
   // equations in parts, and the noise
   const Width = smooth =>
   {
      const w = Records( smooth );
      if ( w === null )
         return null;
      if ( beside === null )
         beside = Beside( c.LightOf( w.refl, Math.max( ...o.lightOwn ) ).light );
      const wide = Object.assign( {}, o, { smooth } );
      // the equations of its light, for a noise of 1, in parts: of the
      // reflections, and of the sky beside (on the cells both have)
      const columns = w.coarse.map( ( r, i ) => MLREdgesColumns( r, R, c.Shape( r, i ), false ) );
      const parts = w.coarse.map( r => MLREdgesSectors( r, o ).map( q => q % o.folds ) );
      const Parts = ( i, y, weight ) => MLREdgesEquations( Object.assign( {}, w.coarse[i], { noise: 1, y, weight } ), columns[i], 1, parts[i], o.folds );
      w.mine = w.coarse.map( ( r, i ) => Parts( i, r.y, new Float64Array( r.n ).fill( 1 ) ) );
      w.beside = beside.map( grid => w.coarse.map( ( was, i ) =>
      {
         const r = MLREdgesReflection( grid, { m: was.rr.m, n: was.rr.n }, c.base, R, c.scale, wide );
         if ( r === null || r.share < 0.6*was.share )
            return null;
         const at = new Map();
         r.idx.forEach( ( q, t ) => { at.set( q, t ); } );
         const same = Array.from( was.idx, q => at.get( q ) );
         return Parts( i, Float64Array.from( same, t => (t !== undefined) ? r.y[t] : 0 ), Float64Array.from( same, t => (t !== undefined) ? 1 : 0 ) );
      } ) );
      const seen = refl.map( ( r, i ) =>
      {
         const list = w.beside.filter( set => set[i] !== null ).map( set => MLREdgesUneven( Whole( set[i], -1, 1, null ) ) ).filter( v => v !== null );
         return (list.length >= 2) ? Mean( list ) : null;
      } );
      const known = seen.filter( v => v !== null ).sort( ( a, b ) => a - b );
      if ( known.length === 0 )
         return null;
      // a reflection of which little is in the image is not trusted more than before
      w.noise = seen.map( ( v, i ) => Math.max( (refl[i].share < o.ownCells) ? o.lightNoise : 1, o.lightTimes*((v !== null) ? v : known[known.length >> 1]) ) );
      w.coarse.forEach( ( r, i ) => { r.noise = w.noise[i]; } );
      w.refl.forEach( ( r, i ) => { r.noise = w.noise[i]*Worth( r )/Worth( w.coarse[i] ); } );
      w.seen = seen;
      return w;
   };
   for ( const smooth of o.lightSmooths )
   {
      const w = Width( smooth );
      if ( w === null )
         return null;
      widths.push( w );
      const seen = w.seen;
      Log( "   the sky beside, structures of " + w.smooth + " R: " + refl.map( ( r, i ) => "(" + r.order + ") " + ((seen[i] !== null) ? seen[i].toFixed( 1 ) : "-") ).join( ", " ) );
      // by how much a light fitted without them shows the parts left out of
      // the reflections set better than the present one, a reflection; laid: the
      // present one is not in them yet
      const Gain = ( set, own, laid ) =>
      {
         const ids = refl.map( ( r, i ) => i ).filter( i => set[i] !== null && refl[i].share >= o.ownCells );
         let gain = 0;
         for ( let k = 0; k < o.folds; ++k )
         {
            const light = MLREdgesSolveLight( ids.map( i => refl[i] ), ids.map( i => Whole( set[i], k, w.noise[i], laid ? c.light[i] : null ) ), c.classes, Loose( own ) ).light;
            ids.forEach( ( i, j ) =>
            {
               const e = Whole( [ set[i][k] ], -1, w.noise[i], laid ? c.light[i] : null );
               const Chi = x => MLREdgesTimes( e.N, x ).reduce( ( s, v, q ) => s + x[q]*(v - 2*e.b[q]), 0 );
               gain += Chi( c.light[i] ) - Chi( light[j] );
            } );
         }
         return (ids.length > 0) ? gain/ids.length : null;
      };
      for ( const own of o.lightOwn )
      {
         const gain = Gain( w.mine, own, false );
         const chance = w.beside.map( set => Gain( set, own, true ) ).filter( v => v !== null );
         if ( gain === null || chance.length < 4 )
            continue;
         const mean = Mean( chance );
         const sure = (gain - mean)/Math.max( 1e-9, Math.sqrt( chance.reduce( ( s, v ) => s + (v - mean)*(v - mean), 0 )/(chance.length - 1) ) );
         const passes = c.known || (gain > 0 && sure >= o.lightSure && chance.every( v => v < gain ));
         Log( "   light on structures of " + w.smooth + " R, own " + own + ": parts left out better by " + gain.toFixed( 2 ) + ", on the sky beside by " +
              chance.map( v => v.toFixed( 1 ) ).join( " " ) + ": " + sure.toFixed( 1 ) + " times the scatter" + (passes ? "" : " (not enough)") );
         if ( passes )
            passed.push( { width: w, own, gain, sure } );
      }
      if ( !passed.some( way => way.width === w ) )
      {
         Log( "the light stays as measured on structures of " + o.smooth + " R" );
         return null;
      }
   }

   // the error of each way that passed, where the light that shows the parts
   // left out best lies on the sky beside: over the whole reflection, not its
   // fine structure
   const truths = widths.map( w =>
      c.LightOf( w.refl, passed.filter( way => way.width === w ).reduce( ( a, b ) => (b.gain > a.gain) ? b : a ).own ).light );
   const size = c.coarse.map( ( r, i ) =>
   {
      const A = MLREdgesColumns( r, R, c.Shape( r, i ), true );
      return MLREdgesProducts( A, A, new Float64Array( r.n ).fill( 1 ) );
   } );
   const Size = ( i, x ) => MLREdgesTimes( size[i], x ).reduce( ( s, v, j ) => s + v*x[j], 0 );
   for ( const way of passed )
      way.error = Mean( truths.map( truth =>
      {
         let error = 0;
         let light = 0;
         for ( const set of way.width.beside )
         {
            const ids = refl.map( ( r, i ) => i ).filter( i => set[i] !== null );
            const found = MLREdgesSolveLight( ids.map( i => refl[i] ), ids.map( i => Whole( set[i], -1, way.width.noise[i], truth[i] ) ), c.classes, Loose( way.own ) ).light;
            ids.forEach( ( i, k ) =>
            {
               error += Size( i, found[k].map( ( v, j ) => v - truth[i][j] ) );
               light += Size( i, truth[i] );
            } );
         }
         return (light > 0) ? error/light : 0;
      } ) );
   const best = passed.reduce( ( a, b ) => (b.error < a.error) ? b : a );
   Log( "the light on structures of " + best.width.smooth + " R, a reflection's own: " + best.own + " (error to be expected " + passed.map( way =>
        way.width.smooth + "/" + way.own + " " + (100*Math.sqrt( way.error )).toFixed( 0 ) + " %" ).join( ", " ) + ")" );
   if ( !c.known )
   {
      // the fine structure of the parts left out: what the light from width w
      // leaves of it
      const fine = Width( o.smooth );
      if ( fine === null )
         return null;
      const ids = refl.map( ( r, i ) => i ).filter( i => refl[i].share >= o.ownCells );
      const Left = ( w, own, noise ) =>
      {
         let left = 0;
         for ( let k = 0; k < o.folds; ++k )
         {
            const light = MLREdgesSolveLight( ids.map( i => refl[i] ), ids.map( i => Whole( w.mine[i], k, noise( i ), null ) ), c.classes, Loose( own ) ).light;
            ids.forEach( ( i, j ) =>
            {
               const e = Whole( [ fine.mine[i][k] ], -1, fine.noise[i], null );
               left += MLREdgesTimes( e.N, light[j] ).reduce( ( s, v, q ) => s + light[j][q]*(v - 2*e.b[q]), 0 );
            } );
         }
         return left;
      };
      const more = Left( best.width, best.own, i => best.width.noise[i] ) - Left( fine, c.own, () => o.lightNoise );
      Log( "on the fine structure of the parts left out the new light leaves " + Math.abs( more ).toFixed( 1 ) + ((more > 0) ? " more: the light stays as it was" : " less") );
      if ( more > 0 )
         return null;
   }
   return { smooth: best.width.smooth, own: best.own, sure: best.sure, refl: best.width.refl, coarse: best.width.coarse };
}

/*
 * The cells of values E moved by (dx, dy) cells: { E, usable }; what comes
 * from outside is not usable.
 */
function MLREdgesMoved( maps, E, usable, dx, dy )
{
   const X = maps.width;
   const Y = maps.height;
   const out = { E: new Float64Array( X*Y ), usable: new Uint8Array( X*Y ) };
   for ( let j = Math.max( 0, -dy ); j < Math.min( Y, Y - dy ); ++j )
      for ( let i = Math.max( 0, -dx ); i < Math.min( X, X - dx ); ++i )
      {
         const q = (j + dy)*X + i + dx;
         if ( usable[q] )
         {
            out.E[j*X + i] = E[q];
            out.usable[j*X + i] = 1;
         }
      }
   return out;
}

/*
 * The square matrix N (row-major) times x.
 */
function MLREdgesTimes( N, x )
{
   const n = x.length;
   const out = new Float64Array( n );
   for ( let j = 0; j < n; ++j )
      for ( let k = 0; k < n; ++k )
         out[j] += N[j*n + k]*x[k];
   return out;
}

/*
 * How uneven the sky of the equations e (MLREdgesEquations(), for a noise of 1)
 * is in the numbers of a light, against the noise of its cells: 1 for that noise
 * alone; null when it cannot be told.
 */
function MLREdgesUneven( e )
{
   const n = e.b.length;
   const N = Float64Array.from( e.N );
   let trace = 0;
   for ( let j = 0; j < n; ++j )
      trace += N[j*n + j]/n;
   for ( let j = 0; j < n; ++j )
      N[j*n + j] += 1e-3*trace;
   const x = MLREdgesSolve( N, n, Float64Array.from( e.b ), 1 );
   return (x !== null) ? x.reduce( ( s, v, j ) => s + v*e.b[j], 0 )/n : null;
}

/*
 * What the light leaves of a reflection's fine structure.
 */
function MLREdgesLeft( r, A, c )
{
   const e = Float64Array.from( r.y );
   for ( let j = 0; j < c.length; ++j )
      for ( let t = 0; t < r.n; ++t )
         e[t] -= c[j]*A[j][t];
   return e;
}

/*
 * What each of the count numbers of the shared profile gives a reflection's
 * cells (fine structure), with the donut g and the light c.
 */
function MLREdgesRadialColumns( r, R, g, c, count )
{
   const table = MLREdgesRadialTable( new Float64Array( count ), (g.rh > 0) ? g.rh/g.ro : 0 );
   const A = [];
   for ( let k = 0; k < count; ++k )
      A.push( new Float64Array( r.n ) );
   MLREdgesDonuts( r, R, Object.assign( {}, g, { radial: null } ), ( t, e, h, ct, st, a, cp, sp, place ) =>
   {
      const v = e*Math.max( 0, MLREdgesLightAt( c, h, ct, st, MLREdgesLightFrom( c, place ) ) );
      const x = Math.min( count - 1, Math.max( 0, (a - table.from)/table.step ) );
      const k = Math.min( count - 2, Math.floor( x ) );
      A[k][t] += v*(1 - x + k);
      A[k + 1][t] += v*(x - k);
   } );
   for ( const a of A )
      MLREdgesFine( r, a );
   return A;
}

/*
 * How the shared profile is held near 1 and smooth (loose: [ how far from 1,
 * from a straight line ]), as normal equations: { N, b }.
 */
function MLREdgesRadialPrior( count, loose )
{
   const N = new Float64Array( count*count );
   const b = new Float64Array( count ).fill( 1/(loose[0]*loose[0]) );
   for ( let j = 0; j < count; ++j )
      N[j*count + j] = 1/(loose[0]*loose[0]);
   const d = [ 1, -2, 1 ];
   for ( let j = 1; j < count - 1; ++j )
      for ( let p = 0; p < 3; ++p )
         for ( let q = 0; q < 3; ++q )
            N[(j + p - 1)*count + j + q - 1] += d[p]*d[q]/(loose[1]*loose[1]);
   return { N, b };
}

/*
 * D311: the radial profile all reflections share, for the donuts G and the
 * light of each: count numbers from the hole's edge to the outer edge, held
 * near 1 and smooth (loose: [ how far from 1, from a straight line ]); their
 * mean is 1. null when it cannot be solved.
 */
function MLREdgesRadial( refl, R, G, light, count, loose, noise )
{
   const { N, b } = MLREdgesRadialPrior( count, loose );
   refl.forEach( ( r, i ) =>
   {
      MLRHeartbeat( "edges" );
      const A = MLREdgesRadialColumns( r, R, G[i], light[i], count );
      const w = r.weight.map( x => x/(noise*r.sigma*r.sigma) );
      MLREdgesProducts( A, A, w ).forEach( ( v, k ) => { N[k] += v; } );
      MLREdgesProducts( A, [ r.y ], w ).forEach( ( v, k ) => { b[k] += v; } );
   } );
   const v = MLREdgesSolve( N, count, b, 1 );
   if ( v === null )
      return null;
   const mean = v.reduce( ( s, x ) => s + x, 0 )/count;
   return (mean > 0.2) ? v.map( x => Math.min( 5, Math.max( 0, x/mean ) ) ) : null;
}

/*
 * D433 (design 7.94): the map ( MLRNewMap() ) of reflection r: what the donuts g
 * with the light c, as drawn, leave of the differences between the exposures'
 * stacks, where no nebula is. By least squares with every value held near 0
 * (o.mapRing, o.mapArm), beside a sky of its own in every difference: a cubic and
 * a net of knots, as large as the cells outside the reflection show it. eps: the
 * hole's edge (radii of the donut); lines: MLRStackMap()'s, of the vanes, for each
 * of the places.
 *
 * Returns { values (shares of the light), times (the chi-square it takes, over
 * what a map takes of noise alone), sky (per difference, in units of the light) }, or null.
 */
function MLREdgesMap( r, R, g, c, eps, lines, o )
{
   MLRHeartbeat( "edges" );
   const cells = r.cells;
   const P = r.planes - 1;
   const map = lines.map( q => MLRNewMap( eps, q, null ) );
   const count = MLRMapCount( eps, lines[0].length );
   const S = 2*MLR_MAP_HARMONICS + 1;
   const left = MLREdgesDraw( r, R, g, c, false ).map( ( v, t ) => r.y[t] - v );
   // the light in each part of each place, and where it is in the donut
   const one = Object.assign( {}, r, { planes: 1, shares: null, n: cells } );
   const seen = new Float64Array( map[0].rings.count );
   const drawn = new Float64Array( map[0].rings.count );
   const col = new Int32Array( MLR_MAP_TERMS );
   const val = new Float64Array( MLR_MAP_TERMS );
   const parts = g.places.map( ( q, k ) =>
   {
      const place = (q.length > 3) ? q[3] : k;
      const turn = (q.length > 4) ? q[4] : 0;
      const dx = Math.cos( turn )*r.dx - Math.sin( turn )*r.dy;
      const dy = Math.sin( turn )*r.dx + Math.cos( turn )*r.dy;
      const p = { place, v: new Float64Array( cells ), a: new Float64Array( cells ), x: new Float64Array( cells ), y: new Float64Array( cells ) };
      MLREdgesDonuts( one, R, Object.assign( {}, g, { places: [ q.slice( 0, 3 ).concat( place, turn, q.slice( 5 ) ) ] } ), ( t, e, h, ct, st, a, cp, sp ) =>
      {
         const l = MLREdgesLightAt( c, h, ct, st, MLREdgesLightFrom( c, place ) );
         if ( !(l > 0) )
            return;
         p.v[t] = e*l;
         p.a[t] = a;
         p.x[t] = cp*dx + sp*dy;
         p.y[t] = sp*dx - cp*dy;
         const n = MLRMapTerms( map[place], a, 1, 0, col, val );
         if ( n > 0 )
            for ( const j of [ 0, 1 ] )
            {
               const k = col[j]/S;
               seen[k] += val[j];
               drawn[k] += val[j]*e/(q[2]*r.F[t]);
            }
      } );
      return p;
   } );
   // the knots of the sky
   const step = Math.max( 1, o.mapSky[0]*R/r.tile.scale );
   const wide = Math.floor( (r.w - 1)/step ) + 2;
   const K = count + P*(wide*wide + r.Q.length);
   const variance = r.sigma*r.sigma*o.shapeNoise;
   const M = new Float64Array( K*K );
   const draws = o.mapRepeats;
   const B = new Float64Array( K*(1 + draws) );
   const random = new MLRRandom( 433 );
   const row = new Float64Array( K );
   const at = new Int32Array( K );
   const mark = new Int32Array( K ).fill( -1 );
   const rhs = new Float64Array( 1 + draws );
   const sky = new Float64Array( P );
   const outside = [];
   for ( let t = 0; t < cells; ++t )
      if ( Math.hypot( r.U[t], r.V[t] ) > 1.2 )
         outside.push( t );
   for ( let p = 0; p < P; ++p )
   {
      const from = (p + 1)*cells;
      // how large the sky's differences are: the means of the knots' cells
      // outside, less what the noise gives them
      const sum = new Float64Array( wide*wide );
      const n = new Float64Array( wide*wide );
      for ( const t of outside )
      {
         const i = r.idx[t] % r.w;
         const q = Math.floor( ((r.idx[t] - i)/r.w)/step )*wide + Math.floor( i/step );
         sum[q] += left[from + t];
         ++n[q];
      }
      let s = 0;
      let bins = 0;
      for ( let q = 0; q < n.length; ++q )
         if ( n[q] >= 0.25*step*step )
         {
            s += sum[q]*sum[q]/(n[q]*n[q]) - variance/n[q];
            ++bins;
         }
      const light = r.scales[p + 1]*Math.sqrt( r.shares[p + 1].reduce( ( v, x, k ) => v + x*x*g.places.reduce( ( m, q, i ) => (parts[i].place === k) ? m + q[2] : m, 0 ), 0 ) );
      sky[p] = Math.max( o.mapSky[1]*light, (bins >= 8 && s > 0) ? Math.sqrt( s/bins ) : 0 );
      for ( let t = 0; t < cells; ++t )
      {
         let m = 0;
         const Add = ( k, v ) =>
         {
            if ( mark[k] !== from + t )
            {
               mark[k] = from + t;
               at[m++] = k;
               row[k] = 0;
            }
            row[k] += v;
         };
         for ( const q of parts )
         {
            if ( !(q.v[t] > 0) )
               continue;
            const v = q.v[t]*r.shares[p + 1][q.place]*r.scales[p + 1];
            const k = MLRMapTerms( map[q.place], q.a[t], q.x[t], q.y[t], col, val );
            for ( let j = 0; j < k; ++j )
               Add( col[j], v*val[j] );
         }
         const i = r.idx[t] % r.w;
         const x = i/step;
         const y = ((r.idx[t] - i)/r.w)/step;
         const kx = Math.floor( x );
         const ky = Math.floor( y );
         const knots = count + p*(wide*wide + r.Q.length);
         Add( knots + ky*wide + kx, (1 - x + kx)*(1 - y + ky) );
         Add( knots + ky*wide + kx + 1, (x - kx)*(1 - y + ky) );
         Add( knots + (ky + 1)*wide + kx, (1 - x + kx)*(y - ky) );
         Add( knots + (ky + 1)*wide + kx + 1, (x - kx)*(y - ky) );
         for ( let j = 0; j < r.Q.length; ++j )
            Add( knots + wide*wide + j, r.Q[j][t] );
         rhs[0] = left[from + t]/variance;
         for ( let j = 1; j <= draws; ++j )
            rhs[j] = random.gaussian()/Math.sqrt( variance );
         for ( let j = 0; j < m; ++j )
         {
            const a = at[j];
            const v = row[a]/variance;
            for ( let k = 0; k < m; ++k )
               M[a*K + at[k]] += v*row[at[k]];
            for ( let k = 0; k <= draws; ++k )
               B[a*(1 + draws) + k] += row[a]*rhs[k];
         }
      }
   }
   // how near 0 the values are held
   for ( let k = 0; k < count; ++k )
   {
      let s = o.mapArm;
      if ( k < map[0].rings.count*S )
      {
         const ring = Math.floor( k/S );
         s = o.mapRing/((1 + o.mapHarmonic*(((k % S) + 1) >> 1))*Math.min( 1, Math.max( o.mapLift, (seen[ring] > 0) ? drawn[ring]/seen[ring] : 0 ) ));
      }
      M[k*K + k] += 1/(s*s);
   }
   for ( let p = 0; p < P; ++p )
   {
      const knots = count + p*(wide*wide + r.Q.length);
      for ( let k = 0; k < wide*wide + r.Q.length; ++k )
         M[(knots + k)*K + knots + k] += (k < wide*wide) ? 1/(sky[p]*sky[p]) : 1e-9/variance;
   }
   const b = B.slice( 0, count*(1 + draws) );
   const x = MLREdgesSolve( M, K, B, 1 + draws );
   if ( x === null )
      return null;
   const Taken = j =>
   {
      let s = 0;
      for ( let k = 0; k < count; ++k )
         s += b[k*(1 + draws) + j]*x[k*(1 + draws) + j];
      return s;
   };
   let noise = 0;
   for ( let j = 1; j <= draws; ++j )
      noise += Taken( j )/draws;
   return { values: Float64Array.from( { length: count }, ( u, k ) => x[k*(1 + draws)] ), times: Taken( 0 )/Math.max( 1e-9, noise ), sky };
}

// ----------------------------------------------------------------------------
// The geometry
// ----------------------------------------------------------------------------

/*
 * The geometry's numbers: { name, at (the start), step, sigma (how far from
 * the start is likely), lo, hi }, for a donut start { outer, hole, vanes,
 * turns (D344: of how many vanes the angle is fitted) } at the places of
 * copies, and fringe (radii) where its fringes are expected
 * (0: none). exposures (D431): null, or how well the exposures' stacks know
 * them (sigmas): { place, share, light }.
 */
var MLR_EDGES_TURN = { sigma: 1, most: 4 };

function MLREdgesNumbers( start, copies, R, vaned, fringe, telescope, exposures )
{
   const list = [];
   // D323: another image of the telescope holds what it has measured, loosely
   // enough for this image to say otherwise
   const near = telescope || {};
   const Add = ( name, at, step, sigma, lo, hi ) =>
   {
      const t = near[name];
      if ( t !== undefined )
      {
         at = t.at;
         sigma = t.sigma;
      }
      list.push( { name, at: Math.min( hi, Math.max( lo, at ) ), step, sigma, lo, hi } );
   };
   Add( "outer", start.outer[0], 0.01, 0.05, 0.85, 1.2 );
   Add( "outerEdge", start.outer[1], 0.02, 0.05, 0.02, 0.6 );
   if ( start.hole[0] > 0 )
   {
      Add( "hole", start.hole[0], 0.01, 0.05, 0.08, 0.85 );
      Add( "holeEdge", start.hole[1], 0.02, 0.05, 0.02, 0.6 );
      Add( "holeX", start.hole[2], 0.01, 0.07, -0.3, 0.3 );
      Add( "holeY", start.hole[3], 0.01, 0.07, -0.3, 0.3 );
      Add( "slide", 0, 0.01, 0.04, -0.15, 0.15 );
      if ( vaned )
      {
         Add( "depth", start.vanes.depth, 0.1, 0.15, 0, 1 );
         Add( "vane", start.vanes.width, 0.01, 0.01, 0.005, 0.12 );
         // D344: degrees; half a degree is 3 px at the middle of a vane
         for ( let k = 0; k < start.turns; ++k )
            Add( "turn" + k, 0, 0.5, MLR_EDGES_TURN.sigma, -MLR_EDGES_TURN.most, MLR_EDGES_TURN.most );
      }
   }
   for ( let k = 0; k < copies.length - 1; ++k )
   {
      Add( "x" + k, copies[k][0]/R, 0.01, (exposures !== null) ? exposures.place : 0.1, -1, 1 );
      Add( "y" + k, copies[k][1]/R, 0.01, (exposures !== null) ? exposures.place : 0.1, -1, 1 );
      Add( "share" + k, copies[k][2], 0.03, (exposures !== null) ? exposures.share : 0.15, 0.02, 0.96 );
   }
   // D431: the point the light falls from stays where it is on the sensor when
   // the pattern moves
   for ( let k = 0; exposures !== null && k < copies.length; ++k )
   {
      Add( "lightX" + k, -copies[k][0]/R, 0.02, exposures.light, -1, 1 );
      Add( "lightY" + k, -copies[k][1]/R, 0.02, exposures.light, -1, 1 );
   }
   // D435 (design 7.96): the hole lies a little otherwise against the outer
   // edge with the telescope on its other side, or on other nights
   for ( let k = 0; exposures !== null && start.hole[0] > 0 && k < copies.length - 1; ++k )
   {
      Add( "asideX" + k, 0, 0.005, exposures.hole, -MLR_STACK_ASIDE_MOST, MLR_STACK_ASIDE_MOST );
      Add( "asideY" + k, 0, 0.005, exposures.hole, -MLR_STACK_ASIDE_MOST, MLR_STACK_ASIDE_MOST );
   }
   if ( fringe > 0 )
      Add( "fringe", fringe, 0.003, 0.25*fringe, 0.002, MLR_STACK_FRINGE_MOST );
   Add( "centreX", 0, 0.01, 0.05, -0.3, 0.3 );
   Add( "centreY", 0, 0.01, 0.05, -0.3, 0.3 );
   Add( "scale", 0, 0.01, 0.05, -0.3, 0.3 );
   Add( "bend", 0, 0.005, 0.02, -0.1, 0.1 );
   return list;
}

/*
 * The places of a stack from the geometry's values z ( { name: value } ): [
 * [ x, y, share ] ] in radii, their mean at 0.
 */
function MLREdgesPlaces( z, n )
{
   const list = [];
   let x = 0;
   let y = 0;
   let s = 0;
   for ( let k = 0; k < n - 1; ++k )
   {
      const w = z["share" + k];
      list.push( [ z["x" + k], z["y" + k], w ] );
      x += w*z["x" + k];
      y += w*z["y" + k];
      s += w;
   }
   const last = Math.max( 0.02, 1 - s );
   list.push( [ -x/last, -y/last, last ] );
   const sum = s + last;
   return list.map( c => [ c[0], c[1], c[2]/sum ] );
}

/*
 * D431: the point the light falls from at each of n places, or null: the same
 * at all of them.
 */
function MLREdgesCentres( z, centre, n )
{
   if ( z.lightX0 === undefined )
      return null;
   const list = [];
   for ( let k = 0; k < n; ++k )
      list.push( [ centre[0] + z["lightX" + k], centre[1] + z["lightY" + k] ] );
   return list;
}

/*
 * D435: how far the hole and its vanes lie, at each of n places, from where they
 * are on the whole (radii; 0 on average, by the shares), or null: the same at all
 * of them.
 */
function MLREdgesAside( z, n )
{
   if ( z.asideX0 === undefined )
      return null;
   const Held = v => Math.min( MLR_STACK_ASIDE_MOST, Math.max( -MLR_STACK_ASIDE_MOST, v ) );
   const w = MLREdgesPlaces( z, n ).map( c => c[2] );
   const list = [];
   let x = 0;
   let y = 0;
   for ( let k = 0; k < n - 1; ++k )
   {
      list.push( [ z["asideX" + k], z["asideY" + k] ] );
      x += w[k]*list[k][0];
      y += w[k]*list[k][1];
   }
   list.push( [ Held( -x/w[n - 1] ), Held( -y/w[n - 1] ) ] );
   return list;
}

/*
 * How far a reflection moves from where the lattice fit has it (px): with
 * the pattern's middle, its scale and its own move (radii).
 */
function MLREdgesMove( r, R, z, own )
{
   const k = z.scale + z.bend*(r.at[0]*r.at[0] + r.at[1]*r.at[1]);
   return [ R*(r.motion[0]*z.centreX + r.motion[1]*z.centreY + own[0] + k*r.at[0]),
            R*(r.motion[2]*z.centreX + r.motion[3]*z.centreY + own[1] + k*r.at[1]) ];
}

/*
 * The radial profile v (numbers at even steps from the hole's edge, at from,
 * to the outer edge, or null) for MLRRadialValue().
 */
function MLREdgesRadialTable( v, from )
{
   return (v !== null) ? { from, step: (1 - from)/(v.length - 1), v } : null;
}

/*
 * The donuts of one reflection for MLREdgesDonuts(). shared: { copies (how
 * many), angles, blur, centre, radial (the profile's numbers or null), parts
 * (D431: MLRNewAdjust()'s stacks[].edges.parts, or null) }.
 */
function MLREdgesShape( r, R, z, own, shared )
{
   const move = MLREdgesMove( r, R, z, own );
   const hole = z.hole > 0;
   return { ro: z.outer, wo: z.outerEdge, rh: hole ? z.hole : 0, wh: hole ? z.holeEdge : 0,
            hx: hole ? z.holeX + z.slide*r.at[0] : 0, hy: hole ? z.holeY + z.slide*r.at[1] : 0,
            holes: hole ? MLREdgesAside( z, shared.copies ) : null,
            depth: (z.depth > 0) ? z.depth : 0, half: (z.vane > 0) ? z.vane : 0, blur: shared.blur,
            angles: shared.angles.map( ( a, k ) => (z["turn" + k] !== undefined) ? a + z["turn" + k]*Math.PI/180 : a ), centre: shared.centre,
            centres: MLREdgesCentres( z, shared.centre, shared.copies ), each: shared.each === true,
            fringe: (z.fringe > 0) ? z.fringe : 0, strip: (shared.strip !== undefined) ? shared.strip : null, radial: MLREdgesRadialTable( shared.radial, hole ? z.hole/z.outer : 0 ),
            count: shared.copies,
            places: MLREdgesParts( r, MLREdgesPlaces( z, shared.copies ).map( ( c, k ) =>
               {
                  const x = R*(r.motion[0]*c[0] + r.motion[1]*c[1]);
                  const y = R*(r.motion[2]*c[0] + r.motion[3]*c[1]);
                  return [ x + move[0], y + move[1], c[2], k, 0, x, y ];
               } ).map( c => (shared.parts !== undefined && shared.parts !== null) ? c : MLREdgesTilted( r, c ) ),
               (shared.parts !== undefined) ? shared.parts : null ) };
}

/*
 * D431: the places of a reflection (px) in their parts: turned with the pattern
 * about its star, r.off (px) away, it moves across.
 */
function MLREdgesParts( r, places, parts )
{
   if ( parts === null )
      return places;
   return places.flatMap( ( c, k ) => parts[k].map( q =>
   {
      const t = q[2]*Math.PI/180;
      const s = Math.sin( t );
      const m = Math.cos( t ) - 1;
      const x = r.motion[0]*q[0] + r.motion[1]*q[1];
      const y = r.motion[2]*q[0] + r.motion[3]*q[1];
      return MLREdgesTilted( r, [ c[0] + x + m*r.off[0] - s*r.off[1], c[1] + y + s*r.off[0] + m*r.off[1], c[2]*q[3], k, t, c[5] + x, c[6] + y ] );
   } ) );
}

/*
 * D434: a place c of a reflection for MLREdgesDonuts() with its share as bright
 * as the tool draws it: light that falls slanting is weaker away from a donut's
 * middle, counted from the middle, which the tilt has moved (r.oblique: the
 * pattern's K, 0 without this).
 */
function MLREdgesTilted( r, c )
{
   if ( !(r.oblique > 0) )
      return c;
   const Of = ( x, y ) => r.oblique*r.oblique + (r.off[0] + x)*(r.off[0] + x) + (r.off[1] + y)*(r.off[1] + y);
   const f = Of( c[5], c[6] )/Of( 0, 0 );
   return [ c[0], c[1], c[2]*f*f, c[3], c[4], c[5], c[6] ];
}

/*
 * Where the pattern's middle is, coarsely: [ x, y ] in radii of the best of a
 * grid out to reach, the donuts of numbers' start drawn with their classes'
 * crescent, each reflection's amount free. (A pattern 60 px off its lattice's
 * place has no way downhill from there.)
 */
function MLREdgesFindMiddle( refl, R, numbers, shared, classes, reach )
{
   const z = {};
   for ( const q of numbers )
      z[q.name] = q.at;
   z.outerEdge = Math.max( z.outerEdge, 0.1 );
   if ( z.hole > 0 )
      z.holeEdge = Math.max( z.holeEdge, 0.1 );
   const some = refl.slice().sort( ( p, q ) => classes[q.cls].a*q.share - classes[p.cls].a*p.share ).slice( 0, 6 );
   const Gain = ( x, y ) => some.reduce( ( s, r ) =>
   {
      MLRHeartbeat( "edges" );
      const m = MLREdgesDraw( r, R, MLREdgesShape( r, R, Object.assign( {}, z, { centreX: x, centreY: y } ), [ 0, 0 ], shared ), classes[r.cls].mean, true );
      let my = 0;
      let mm = 0;
      for ( let t = 0; t < r.n; ++t )
      {
         my += m[t]*r.y[t];
         mm += m[t]*m[t];
      }
      return s + ((my > 0) ? my*my/(mm*r.sigma*r.sigma) : 0);
   }, 0 );
   const step = reach/3;
   let best = { x: 0, y: 0, gain: Gain( 0, 0 ) };
   for ( let j = -3; j <= 3; ++j )
      for ( let i = -3; i <= 3; ++i )
         if ( (i !== 0 || j !== 0) && i*i + j*j <= 9 )
         {
            const gain = Gain( i*step, j*step );
            if ( gain > best.gain )
               best = { x: i*step, y: j*step, gain };
         }
   return [ best.x, best.y ];
}

/*
 * The geometry fitted to refl: numbers (MLREdgesNumbers()), shared, classes
 * (MLREdgesLight()'s), o the options. from (D405): null, or what a fit of the
 * same numbers on coarser cells returned: o.fineRounds more rounds from there,
 * with the profile in shared. Returns { z, own: [ per reflection, [ x, y ]
 * radii ], sigma: { name: its error }, total }; the reflections keep their
 * last weights.
 */
function MLREdgesFitGeometry( refl, R, numbers, shared, classes, o, from, Log )
{
   const nz = numbers.length;
   const p = MLR_EDGES_LIGHT;
   const Named = v =>
   {
      const z = {};
      numbers.forEach( ( q, k ) => { z[q.name] = v[k]; } );
      return z;
   };
   const Shapes = ( v, own ) => refl.map( ( r, i ) => MLREdgesShape( r, R, Named( v ), own[i], shared ) );
   const count = shared.knots;
   // (D405) what the profile costs, more than the even one
   const prior = (count > 0) ? MLREdgesRadialPrior( count, o.radialLoose ) : null;
   const Uneven = () => (count === 0 || shared.radial === null) ? 0 :
      shared.radial.reduce( ( s, x, j ) => s + (x - 1)*shared.radial.reduce( ( q, y, k ) => q + prior.N[j*count + k]*(y - 1), 0 ), 0 );
   const Cost = ( v, own ) => Uneven() + numbers.reduce( ( s, q, k ) => s + Math.pow( (v[k] - q.at)/q.sigma, 2 ), 0 ) +
                              own.reduce( ( s, d ) => s + (d[0]*d[0] + d[1]*d[1])/(o.ownPlace*o.ownPlace), 0 );
   const Light = ( v, own, known ) =>
   {
      const l = MLREdgesLight( refl, R, Shapes( v, own ), classes, o.shapeLight, o.shapeNoise, known );
      l.total += Cost( v, own );
      return l;
   };
   // D311: the shared profile, first by itself, then (D405) together with the
   // rest: in turn it takes many rounds to let an edge go where it belongs
   const Profile = () =>
   {
      const list = MLREdgesRadial( refl, R, Shapes( v, own ), l.light, count, o.radialLoose, o.radialNoise );
      if ( list !== null )
      {
         shared.radial = list;
         l = Light( v, own, null );
      }
   };
   // (an earlier fit's weights play down what it could not draw)
   for ( const r of refl )
      r.weight.fill( 1 );
   let v;
   let own;
   if ( from === null )
   {
      const middle = MLREdgesFindMiddle( refl, R, numbers, shared, classes, o.reach );
      Log( "   the pattern's middle: (" + middle.map( x => x.toFixed( 2 ) ).join( ", " ) + ") radii from the lattice's" );
      v = numbers.map( q => (q.name === "centreX") ? middle[0] : ((q.name === "centreY") ? middle[1] : q.at) );
      own = refl.map( () => [ 0, 0 ] );
   }
   else
   {
      v = numbers.map( q => (from.z[q.name] !== undefined) ? from.z[q.name] : q.at );
      own = from.own.map( d => d.slice() );
   }
   let damping = 0.01;
   let l = null;
   let sigma = {};
   // the profile waits for the shape: it would take the place of an edge that
   // is not where it belongs yet
   if ( from === null )
      shared.radial = null;
   let settled = (count > 0) ? ((from === null) ? 0 : 1) : -1;
   for ( let round = (from === null) ? 0 : Math.max( 0, o.rounds - o.fineRounds ); round < o.rounds; ++round )
   {
      if ( l === null )
         l = Light( v, own, null );
      if ( (round > 0 || from !== null) && round < o.rounds - 2 )
      {
         refl.forEach( ( r, i ) => { r.weight = MLREdgesWeights( r, MLREdgesLeft( r, l.keep[i].A, l.light[i] ), R ); } );
         l = Light( v, own, l );
      }
      if ( settled > 0 && shared.radial === null )
         Profile();
      const with0 = (settled > 0 && shared.radial !== null) ? nz + 2*refl.length : -1;
      const M = nz + 2*refl.length + ((with0 >= 0) ? count : 0);
      const N = new Float64Array( M*M );
      const b = new Float64Array( M );
      for ( let i = 0; i < refl.length; ++i )
      {
         MLRHeartbeat( "edges" );
         const r = refl[i];
         const c = l.light[i];
         const q = l.keep[i];
         const g = MLREdgesShape( r, R, Named( v ), own[i], shared );
         const base = MLREdgesDraw( r, R, g, c, true );
         const J = [];
         const at = [];
         for ( let k = 0; k < nz + 2; ++k )
         {
            const w = v.slice();
            const d = own[i].slice();
            const step = (k < nz) ? numbers[k].step : 0.01;
            if ( k < nz )
               w[k] += step;
            else
               d[k - nz] += step;
            const D = MLREdgesDraw( r, R, MLREdgesShape( r, R, Named( w ), d, shared ), c, true );
            for ( let t = 0; t < r.n; ++t )
               D[t] = (D[t] - base[t])/step;
            J.push( D );
            at.push( (k < nz) ? k : nz + 2*i + k - nz );
         }
         if ( with0 >= 0 )
            MLREdgesRadialColumns( r, R, g, c, count ).forEach( ( a, k ) =>
            {
               J.push( a );
               at.push( with0 + k );
            } );
         // the part the light can take is left out
         const s = 1/(o.shapeNoise*r.sigma*r.sigma);
         const m = J.length;
         const S = Float64Array.from( q.N );
         let trace = 0;
         for ( let j = 0; j < p; ++j )
            trace += S[j*p + j];
         for ( let j = 0; j < p; ++j )
            S[j*p + j] += 0.01*trace/p;
         const B = MLREdgesProducts( q.A, J, r.weight ).map( x => s*x );
         if ( MLREdgesSolve( S, p, B, m ) === null )
            continue;
         for ( let from = 0; from < r.n; from += 1024 )
         {
            const to = Math.min( r.n, from + 1024 );
            for ( let k = 0; k < m; ++k )
            {
               const d = J[k];
               for ( let j = 0; j < p; ++j )
               {
                  const x = B[j*m + k];
                  const a = q.A[j];
                  for ( let t = from; t < to; ++t )
                     d[t] -= x*a[t];
               }
            }
         }
         const w = r.weight.map( x => s*x );
         const left = Float64Array.from( r.y, ( y, t ) => y - base[t] );
         const NN = MLREdgesProducts( J, J, w );
         const bb = MLREdgesProducts( J, [ left ], w );
         for ( let k = 0; k < m; ++k )
         {
            b[at[k]] += bb[k];
            for ( let j = 0; j < m; ++j )
               N[at[k]*M + at[j]] += NN[k*m + j];
         }
      }
      for ( let k = 0; k < nz + 2*refl.length; ++k )
      {
         const sd = (k < nz) ? numbers[k].sigma : o.ownPlace;
         const x = (k < nz) ? v[k] - numbers[k].at : own[(k - nz) >> 1][(k - nz) & 1];
         N[k*M + k] += 1/(sd*sd);
         b[k] -= x/(sd*sd);
      }
      if ( with0 >= 0 )
         for ( let j = 0; j < count; ++j )
            for ( let k = 0; k < count; ++k )
            {
               N[(with0 + j)*M + with0 + k] += prior.N[j*count + k];
               b[with0 + j] -= prior.N[j*count + k]*(shared.radial[k] - 1);
            }
      const L0 = MLRCholesky( N, M );
      if ( L0 !== null )
      {
         const inverse = MLRCholeskyInverse( L0, M );
         numbers.forEach( ( q, k ) => { sigma[q.name] = Math.sqrt( Math.max( 0, inverse[k*M + k] ) ); } );
      }
      let gained = 0;
      for ( let trial = 0; trial < 5; ++trial )
      {
         const A = Float64Array.from( N );
         for ( let k = 0; k < M; ++k )
            A[k*M + k] *= 1 + damping;
         const L = MLRCholesky( A, M );
         if ( L === null )
         {
            damping *= 8;
            continue;
         }
         const x = MLRCholeskySolve( L, M, b );
         const v1 = v.map( ( a, k ) => Math.min( numbers[k].hi, Math.max( numbers[k].lo, a + Math.max( -4*numbers[k].step, Math.min( 4*numbers[k].step, x[k] ) ) ) ) );
         const own1 = own.map( ( d, i ) => [ d[0] + x[nz + 2*i], d[1] + x[nz + 2*i + 1] ] );
         const profile = shared.radial;
         if ( with0 >= 0 )
         {
            const list = profile.map( ( y, k ) => Math.min( 5, Math.max( 0, y + x[with0 + k] ) ) );
            const mean = list.reduce( ( s, y ) => s + y, 0 )/count;
            shared.radial = list.map( y => y/mean );
         }
         const l1 = Light( v1, own1, null );
         if ( l1.total < l.total )
         {
            gained = l.total - l1.total;
            v = v1;
            own = own1;
            l = l1;
            damping = Math.max( 1e-4, damping/5 );
            break;
         }
         shared.radial = profile;
         damping *= 8;
      }
      Log( "   round " + round + ": " + l.total.toFixed( 1 ) + " (-" + gained.toFixed( 1 ) + ") " +
           numbers.map( ( q, k ) => q.name + " " + v[k].toFixed( 3 ) ).join( " " ) );
      if ( settled >= 0 && (settled > 0 || gained < o.settled*l.total || round >= o.rounds - 5) )
         ++settled;
      if ( gained < o.leastGain && round >= 3 && (settled < 0 || settled > 2) )
         break;
   }
   return { z: Named( v ), own, sigma, total: l.total };
}

// ----------------------------------------------------------------------------
// The vanes
// ----------------------------------------------------------------------------

/*
 * D317 (design 7.48): the size of the hole of donuts fitted as filled discs
 * (fit: what MLREdgesFitGeometry() returned): { size (radii), gain: the share
 * of the chi-square it takes } of the best of o.holeSizes. Without the shared
 * profile, which draws a hole of its own as well as it can.
 */
function MLREdgesFindHole( refl, R, fit, shared, classes, o )
{
   const even = Object.assign( {}, shared, { radial: null } );
   // (the fit's weights play down what it could not draw: the hole's edge)
   for ( const r of refl )
      r.weight.fill( 1 );
   const Total = z => MLREdgesLight( refl, R, refl.map( ( r, i ) => MLREdgesShape( r, R, z, fit.own[i], even ) ), classes, o.shapeLight, o.shapeNoise, null ).total;
   const filled = Total( fit.z );
   const [ from, to, step ] = o.holeSizes;
   let best = { size: 0, gain: 0 };
   for ( let h = from; h <= to + 1e-9; h += step )
   {
      const gain = 1 - Total( Object.assign( {}, fit.z, { hole: h, holeEdge: Math.max( 0.04, fit.z.outerEdge ), holeX: 0, holeY: 0, slide: 0 } ) )/filled;
      if ( gain > best.gain )
         best = { size: h, gain };
   }
   return best;
}

/*
 * D468 (design 7.111): where two donuts could lie in the one that was fitted
 * (fit: what MLREdgesFitGeometry() returned): two with sharp edges
 * (o.placeEdge), equally bright, are laid about its middle in every direction
 * and at every distance of o.placeApart, and the light is measured for each. {
 * list: the best of each direction that is better than the directions beside
 * it, best first, as the copies of a stack (px), log }.
 */
function MLREdgesFindPlaces( refl, R, fit, shared, classes, o )
{
   for ( const r of refl )
      r.weight.fill( 1 );
   const two = Object.assign( {}, shared, { copies: 2, radial: null } );
   const Total = ( z, s ) => MLREdgesLight( refl, R, refl.map( ( r, i ) => MLREdgesShape( r, R, z, fit.own[i], s ) ), classes, o.shapeLight, o.shapeNoise, null ).total;
   const one = Total( fit.z, Object.assign( {}, shared, { radial: null } ) );
   const n = Math.round( 180/o.placeTurn );
   const best = [];
   for ( let k = 0; k < n; ++k )
   {
      const t = k*o.placeTurn*Math.PI/180;
      let at = null;
      for ( const d of o.placeApart )
      {
         const z = Object.assign( {}, fit.z, { outerEdge: Math.min( o.placeEdge, fit.z.outerEdge ), x0: 0.5*d*Math.cos( t ), y0: 0.5*d*Math.sin( t ), share0: 0.5 } );
         if ( z.hole > 0 )
            z.holeEdge = Math.min( o.placeEdge, z.holeEdge );
         const gain = one - Total( z, two );
         if ( at === null || gain > at.gain )
            at = { gain, apart: d, angle: k*o.placeTurn, copies: [ [ z.x0*R, z.y0*R, 0.5 ], [ -z.x0*R, -z.y0*R, 0.5 ] ] };
      }
      best.push( at );
   }
   const list = best.filter( ( q, k ) => q.gain >= best[(k + 1) % n].gain && q.gain > best[(k + n - 1) % n].gain ).sort( ( p, q ) => q.gain - p.gain );
   return { list: list.map( q => q.copies ), log: list.map( q => q.angle + " deg, " + q.apart + " R: " + q.gain.toFixed( 0 ) ).join( "; " ) };
}

/*
 * D316 (design 7.48): the angles of the vanes' shadows, from what the donuts
 * G (one record for each of refl) with their light leave: a shadow is a dark
 * line through the hole's middle, at the same angle in every reflection, as
 * deep as the light there. For every angle the share of the light missing
 * along it, less that beside it, over all reflections. Four vanes make a
 * cross of two lines (owner, D286); known: the one line the lattice fit found
 * (degrees), or null: then only the line across it is looked for.
 *
 * Returns { angles: [ a, b ] (degrees, sorted) or null, lines: [ { angle,
 * depth, z (in noise units), times (what lines at other angles do) } ] }.
 */
function MLREdgesFindVanes( refl, R, G, light, known, o )
{
   const step = 0.005;
   const [ half, from, to ] = o.vaneLine;
   const n = Math.ceil( to/step );
   const B = new Float64Array( 180*(2*n + 1) );
   const C = new Float64Array( 180*(2*n + 1) );
   const cs = Float64Array.from( { length: 180 }, ( q, k ) => Math.cos( k*Math.PI/180 ) );
   const sn = Float64Array.from( { length: 180 }, ( q, k ) => Math.sin( k*Math.PI/180 ) );
   refl.forEach( ( r, i ) =>
   {
      MLRHeartbeat( "edges" );
      const g = G[i];
      const left = MLREdgesDraw( r, R, g, light[i], false );
      for ( let t = 0; t < r.n; ++t )
         left[t] = r.y[t] - left[t];
      const s = 1/(r.sigma*r.sigma);
      const eps = g.rh/g.ro;
      for ( const c of g.places )
      {
         const aside = (g.holes !== null) ? g.holes[c[3]] : [ 0, 0 ];
         const hx = (g.hx + aside[0])/g.ro;
         const hy = (g.hy + aside[1])/g.ro;
         const one = Object.assign( {}, g, { places: [ c ] } );
         MLREdgesLit( r, R, one, light[i], ( t, v, a, cp, sp ) =>
         {
            if ( !(v > 0) || a > 1 || a < eps )
               return;
            const y = s*r.weight[t]*left[t]*v;
            const m = s*r.weight[t]*v*v;
            const px = a*cp - hx;
            const py = a*sp - hy;
            for ( let k = 0; k < 180; ++k )
            {
               const x = Math.round( (py*cs[k] - px*sn[k])/step );
               if ( x >= -n && x <= n )
               {
                  B[k*(2*n + 1) + n + x] += y;
                  C[k*(2*n + 1) + n + x] += m;
               }
            }
         } );
      }
   } );
   const lines = [];
   for ( let k = 0; k < 180; ++k )
   {
      let b1 = 0;
      let c1 = 0;
      let b2 = 0;
      let c2 = 0;
      for ( let x = -n; x <= n; ++x )
      {
         const q = k*(2*n + 1) + n + x;
         const d = Math.abs( x )*step;
         if ( d <= half + 1e-9 )
         {
            b1 += B[q];
            c1 += C[q];
         }
         else if ( d >= from - 1e-9 )
         {
            b2 += B[q];
            c2 += C[q];
         }
      }
      const depth = (c1 > 0 && c2 > 0) ? b2/c2 - b1/c1 : 0;
      lines.push( { angle: k, depth, z: (c1 > 0 && c2 > 0) ? depth/Math.sqrt( 1/c1 + 1/c2 ) : 0, times: 0 } );
   }
   const Apart = ( a, b ) =>
   {
      const d = Math.abs( a - b ) % 180;
      return Math.min( d, 180 - d );
   };
   // (D402: the known line is drawn already and leaves nearly nothing: the one
   // across it decides, else it would be any line near it)
   const Shown = ( p, q ) => (known === null) ? Math.min( p.z, q.z ) : q.z + 1e-6*p.z;
   let best = null;
   for ( const p of lines )
      for ( const q of lines )
         if ( Math.abs( Apart( p.angle, q.angle ) - 90 ) <= o.vaneCross && (known === null || Apart( p.angle, known ) < 3) &&
              (best === null || Shown( p, q ) > Shown( best[0], best[1] )) )
            best = [ p, q ];
   const others = lines.filter( l => best.every( b => Apart( l.angle, b.angle ) > 12 ) );
   const usual = Math.sqrt( others.reduce( ( s, l ) => s + l.z*l.z, 0 )/others.length );
   // to a tenth of a degree or so: the middle of the peak
   for ( const b of best )
   {
      b.times = b.z/Math.max( 1e-9, usual );
      const near = lines.filter( l => Apart( l.angle, b.angle ) <= 3 && l.z > 0.5*b.z );
      let s = 0;
      let w = 0;
      for ( const l of near )
      {
         const d = ((l.angle - b.angle + 270) % 180) - 90;
         s += d*(l.z - 0.5*b.z);
         w += l.z - 0.5*b.z;
      }
      b.at = ((b.angle + ((w > 0) ? s/w : 0)) % 180 + 180) % 180;
   }
   const seen = best.map( b => ({ angle: b.at, depth: b.depth, z: b.z, times: b.times }) );
   // (D335: the known line was measured where it was found; the one across it
   // must show here. D406: what is left of a line that is drawn already says
   // nothing, it is a little more or less than none by chance)
   const Clear = b => b.z >= o.vaneNoise && b.times >= o.vaneLeast && b.depth > 0.05;
   const good = seen.every( ( b, k ) => (known !== null && k === 0) || Clear( b ) );
   return { angles: good ? seen.map( ( b, k ) => (known !== null && k === 0 && !Clear( b )) ? known : b.angle ).sort( ( a, b ) => a - b ) : null,
            lines: seen };
}

// ----------------------------------------------------------------------------
// The reflections around the star
// ----------------------------------------------------------------------------

/*
 * Where a source's star is, for the reflections around it. D326 (design 7.54):
 * a star that was removed from the image is where its halo or its spikes say,
 * when the pattern's fit has it far from there: the fit trades the star's place
 * for the beam's angle. star: the pattern's.
 */
function MLREdgesStar( source, star )
{
   if ( source === undefined || source === null )
      return star;
   const at = source.fitPosition || star;
   return (source.coreReplaced === true && source.sigma > 0 && Math.hypot( source.x - at.x, source.y - at.y ) > 3*source.sigma) ? { x: source.x, y: source.y } : at;
}

/*
 * D326 (design 7.54): the discs the detection is sure of around a source's star
 * ( [ { x, y, R } ], the surest first): one from another surface than the
 * pattern's may lie off the line on which MLRFindStarGhosts() tries the sizes.
 */
function MLREdgesSeeds( source )
{
   if ( source === undefined || source === null )
      return [];
   return (source.ghosts || []).filter( g => g.edgeZ >= MLR_GF_LEVEL_Z && g.tests !== undefined && g.tests.edge && g.tests.disc && g.tests.amplitude )
                               .sort( ( a, b ) => b.edgeZ - a.edgeZ ).map( g => ( { x: g.centre.x, y: g.centre.y, R: g.R0 } ) );
}

/*
 * D319 (design 7.50): the reflections around the star itself, one donut for
 * each found (MLRFindStarGhosts()), looked for with what the pattern's donuts
 * say: the size they have, how wide the edges' fringes are, where the beam
 * comes from, the hole and the vanes. They take the place of the source's
 * ghosts of the sizes looked for (MLRAdjustGhosts()).
 *
 * images: the image's channels with the stars, whole, { data: [ per channel ],
 * width, height }; adjust: with the pattern's new edges (key); at: the star;
 * pupil: { radius, fringe (px), toward, angles, hole, holeAt, vanes, seeds (D326:
 * MLREdgesSeeds()), placed (D443: the differences of the exposures' stacks less
 * the pattern, { list, usable, width, height, factor }, with edge, holeEdge
 * (radii) and copies, for MLRFitPlacedGhosts(); or null) }; known:
 * sizes (px) that other filters of the same telescope show. Returns { around
 * (px, from and to: the sizes looked for), ghosts (the entry's edges.ghosts, or
 * null), rows: [ { key, R, z, amount, sigma, weak } ] } or null.
 */
function MLREdgesAround( images, result, adjust, ref, at, pupil, known, Log )
{
   const plan = MLRRemovalPlan( result.lattices, images.width, images.height, images.data.length, { sources: result.sources, adjust } );
   const options = Object.assign( { star: { x: at.x, y: at.y }, known, log: Log }, pupil );
   const Search = c => Object.assign( {}, options, { layer: tile => MLRRenderLatticeLayer( plan, tile )[c].map( v => v*plan.latticeAmount ) } );
   const image = { data: images.data[ref], width: images.width, height: images.height };
   const out = { around: MLRStarGhostSizes( pupil.radius ), ghosts: null, rows: [] };
   // D443 (design 7.99): the exposures show the whole donuts, not only their edges
   const inPlaces = (pupil.placed !== undefined && pupil.placed !== null) ?
      Object.assign( {}, options, { copies: pupil.placed.copies, edge: pupil.placed.edge, holeEdge: pupil.placed.holeEdge } ) : null;
   const placed = (inPlaces !== null) ? MLRFitPlacedGhosts( pupil.placed, inPlaces ) : null;
   if ( placed !== null )
   {
      if ( placed.length === 0 )
         return out;
      // the other channels: as bright as each shows them
      const seen = images.data.map( ( data, c ) => (c === ref) ? null : MLRStarStackAmounts( Object.assign( {}, image, { data } ), placed.map( d => MLRPlacedAsStack( d, inPlaces ) ),
         Object.assign( Search( c ), { copies: inPlaces.copies } ) ) );
      out.ghosts = {};
      placed.forEach( ( d, k ) =>
      {
         const e = MLRPlacedGhostEntry( d, seen.map( s => (s === null) ? d.amount : s[k].amount ), inPlaces );
         const key = "G" + Math.round( d.R );
         out.ghosts[key] = e;
         out.rows.push( { key, R: d.R, z: d.z, amount: d.amount, sigma: e.sigma, weak: e.weak === true, places: e.copies.length } );
      } );
      return out;
   }
   // D325: in a stack of exposures with the pattern in several places, as many donuts each
   const stacks = (pupil.copies !== undefined && pupil.copies !== null) ? MLRFindStarStacks( image, Search( ref ) ) : null;
   const stacked = stacks !== null && stacks.length > 0;
   const found = stacked ? { donuts: stacks } : MLRFindStarGhosts( image, Search( ref ) );
   if ( found === null )
      return null;
   if ( found.donuts.length === 0 )
      return out;
   // the other channels: the same donuts, as bright (and, D322, as large) as each shows them
   const seen = images.data.map( ( data, c ) => (c === ref) ? found.donuts.map( g => ( { amount: g.outer[0], donut: null } ) ) :
      (stacked ? MLRStarStackAmounts : MLRStarGhostAmounts)( Object.assign( {}, image, { data } ), found.donuts, Search( c ) ) );
   out.ghosts = {};
   found.donuts.forEach( ( g, k ) =>
   {
      const e = MLRStarGhostEntry( g, seen.map( s => s[k] ), pupil );
      const key = "G" + Math.round( g.R );
      out.ghosts[key] = e;
      out.rows.push( { key, R: g.R, z: g.z, amount: g.outer[0], sigma: e.sigma, weak: e.weak === true, places: stacked ? g.copies.length : 1 } );
   } );
   return out;
}

// ----------------------------------------------------------------------------
// The shadows' profile
// ----------------------------------------------------------------------------

/*
 * D347 (design 7.61): the light across the vanes' shadows, from the whole
 * image. The fit's cells are a quarter to half as wide as a shadow, so it
 * knows where the shadows are and how much light they take, not their shape:
 * a flat, steep band with a bright fringe on each side, the diffraction of an
 * opaque strip (MLRVaneProfile()). Every arm of every reflection of orders, in
 * two parts, gives a row: the image less the pattern without shadows, the
 * median along the arm at every distance from the shadow as drawn, in shares
 * of the light there, less a straight line through both ends. Their mean (the
 * quiet rows count most, what lies far off is left out) is fitted by the strip's
 * half width u0, the fringes' scale wF (near fringe, radii: sqrt( lambda 2 h ),
 * the light goes through the gap h twice) and a blur. Then (D404) where the
 * shadow of each arm lies (MLREdgesArms()), and the profile again with every
 * row moved there.
 *
 * images: as MLREdgesAround()'s; With( entry ): the controls with the entry;
 * entry: with its vanes, as fitted; at( order ): the middle of its hole (px);
 * angles: degrees. Returns { u0, wF, blur (radii), depth (the shadow's, 0 to 1),
 * rows (how many), before, after (chi-square) } or null: the profile as fitted
 * on the cells is as good.
 */
function MLREdgesStrip( images, result, With, entry, orders, at, angles, ref, R, fringe, o, Log )
{
   const s = Math.max( 1, Math.round( 0.8*o.vaneStep*R ) );
   const Plan = e => MLRRemovalPlan( result.lattices, images.width, images.height, images.data.length, { sources: result.sources, adjust: With( e ) } );
   const full = Plan( entry );
   const bare = Plan( Object.assign( {}, entry, { vanes: Object.assign( {}, entry.vanes, { depth: 0 } ) } ) );
   const X = images.data[ref];
   const Median = v => MLRMedian( v );
   const count = Math.round( o.vaneRows/o.vaneStep );
   const n = 2*count + 1;
   const ends = Math.round( 0.2*n );
   const from = entry.hole[0]/entry.outer[0] + o.vaneArm[0];
   const to = o.vaneArm[1]*entry.outer[0];
   const rows = [];
   for ( const order of orders )
   {
      MLRHeartbeat( "edges" );
      const c = at( order );
      const half = Math.ceil( 1.02*R*o.vaneArm[1] + o.vaneRows*R );
      // (the tile's first cell)
      const x0 = Math.floor( (c.x - half)/s );
      const y0 = Math.floor( (c.y - half)/s );
      const w = Math.ceil( 2*half/s ) + 1;
      if ( x0*s >= images.width || y0*s >= images.height || (x0 + w)*s <= 0 || (y0 + w)*s <= 0 )
         continue;
      const tile = MLRNewTile( x0, y0, w, w, s );
      // (the light as fitted, whatever Amount is)
      const F = MLRRenderLatticeLayer( full, tile )[ref];
      const B = MLRRenderLatticeLayer( bare, tile )[ref];
      // the image in a cell of the tile, NaN outside
      const Cell = ( i, j ) =>
      {
         let v = 0;
         let m = 0;
         for ( let q = 0; q < s; ++q )
            for ( let t = 0; t < s; ++t )
            {
               const x = (x0 + i)*s + t;
               const y = (y0 + j)*s + q;
               if ( x >= 0 && y >= 0 && x < images.width && y < images.height )
               {
                  v += X[y*images.width + x];
                  ++m;
               }
            }
         return (m === s*s) ? v/m : NaN;
      };
      for ( const a of angles )
         for ( const side of [ 1, -1 ] )
            for ( const part of [ 0, 1 ] )
            {
               const ca = Math.cos( a*Math.PI/180 )*side;
               const sa = Math.sin( a*Math.PI/180 )*side;
               const r0 = (from + part*(to - from)/2)*R;
               const r1 = r0 + (to - from)*R/2;
               const y = [];
               const f = [];
               let light = 0;
               let cells = 0;
               let most = 0;
               for ( let d = -count; d <= count; ++d )
               {
                  const u = [];
                  const v = [];
                  for ( let r = r0; r < r1; r += s )
                  {
                     const i = Math.floor( (c.x + r*ca - d*o.vaneStep*R*sa + 0.5)/s ) - x0;
                     const j = Math.floor( (c.y + r*sa + d*o.vaneStep*R*ca + 0.5)/s ) - y0;
                     ++most;
                     if ( !(i >= 0 && j >= 0 && i < w && j < w) )
                        continue;
                     const q = Cell( i, j );
                     if ( !isFinite( q ) )
                        continue;
                     const b = B[j*w + i];
                     u.push( q - b );
                     v.push( F[j*w + i] - b );
                     light += b;
                     ++cells;
                  }
                  y.push( (u.length > 0) ? Median( u ) : NaN );
                  f.push( (v.length > 0) ? Median( v ) : NaN );
               }
               light /= Math.max( 1, cells );
               if ( cells < 0.9*most || !(light > 0) || y.some( q => !isFinite( q ) ) )
                  continue;
               const l = Median( y.slice( 0, ends ) );
               const h = Median( y.slice( -ends ) );
               const line = y.map( ( q, t ) => (q - l - (h - l)*(t - (ends - 1)/2)/(n - ends))/light );
               const noise = 1.4826*Median( line.slice( 0, ends ).concat( line.slice( -ends ) ).map( Math.abs ) );
               const drawn = f.map( q => q/light );
               let sum = 0;
               let mean = 0;
               drawn.forEach( ( q, t ) =>
               {
                  if ( q < -0.02 )
                  {
                     sum += q;
                     mean += q*(t - count);
                  }
               } );
               if ( noise < 0.8 && sum < 0 )
                  rows.push( { y: line, f: drawn, at: mean/sum, w: 1/Math.pow( Math.max( 0.05, noise ), 2 ), order, part, side, arm: 2*angles.indexOf( a ) + ((side > 0) ? 0 : 1) } );
            }
   }
   if ( rows.length < 6 )
      return null;
   // the mean about the shadows' middles, and its error
   const reach = Math.round( o.vaneMean/o.vaneStep );
   const D = [];
   for ( let d = -reach; d <= reach; ++d )
      D.push( d*o.vaneStep );
   const Mean = name => D.map( ( d, t ) =>
   {
      const list = [];
      for ( const r of rows )
      {
         const x = t - reach + r.at + count;
         const i = Math.floor( x );
         if ( i >= 0 && i + 1 < n )
            list.push( [ r[name][i] + (x - i)*(r[name][i + 1] - r[name][i]), r.w ] );
      }
      const m = Median( list.map( q => q[0] ) );
      const spread = 1.4826*Median( list.map( q => Math.abs( q[0] - m ) ) );
      let a = 0;
      let b = 0;
      let e = 0;
      for ( const q of list )
         if ( Math.abs( q[0] - m ) <= 3*spread + 1e-9 )
         {
            a += q[1]*q[0];
            b += q[1];
         }
      for ( const q of list )
         if ( Math.abs( q[0] - m ) <= 3*spread + 1e-9 )
            e += q[1]*q[1]*(q[0] - a/b)*(q[0] - a/b);
      return { v: a/b, e: Math.max( 0.005, Math.sqrt( e )/b ) };
   } );
   let real = Mean( "y" );
   const drawn = Mean( "f" ).map( q => q.v );
   // the sky under the rows is free
   const Left = m =>
   {
      let a = 0;
      let b = 0;
      real.forEach( ( q, t ) =>
      {
         a += (q.v - m[t])/(q.e*q.e);
         b += 1/(q.e*q.e);
      } );
      return real.reduce( ( v, q, t ) => v + Math.pow( (q.v - m[t] - a/b)/q.e, 2 ), 0 );
   };
   const Table = p => MLRVaneTable( { u0: Math.exp( p[0] ), wF: Math.exp( p[1] ), blur: Math.exp( p[2] ) }, s/R, 0, 0 );
   const Cost = p =>
   {
      const t = Table( p );
      return Left( D.map( d => MLRVaneTableAt( t, Math.abs( d ) ) - 1 ) ) + Math.pow( (p[1] - Math.log( fringe ))/0.25, 2 ) +
             Math.pow( (p[2] - Math.log( 0.015 ))/0.7, 2 );
   };
   const lo = [ 0.03, 0.4*fringe, 0.002 ].map( Math.log );
   const hi = [ 2.5, 2.5*fringe, 0.05 ].map( Math.log );
   const Fitted = () =>
   {
      real = Mean( "y" );
      let best = null;
      for ( const u of [ 0.15, 0.4, 1 ] )
      {
         let p = [ Math.log( u ), Math.log( fringe ), Math.log( 0.015 ) ];
         let cost = Cost( p );
         let step = 0.3;
         while ( step > 0.01 )
         {
            MLRHeartbeat( "edges" );
            let moved = false;
            for ( let i = 0; i < 3; ++i )
               for ( const q of [ step, -step ] )
               {
                  const p1 = p.slice();
                  p1[i] = Math.min( hi[i], Math.max( lo[i], p1[i] + q ) );
                  const c1 = Cost( p1 );
                  if ( c1 < cost )
                  {
                     p = p1;
                     cost = c1;
                     moved = true;
                  }
               }
            if ( !moved )
               step /= 2;
         }
         if ( best === null || cost < best.cost )
            best = { p, cost };
      }
      return best;
   };
   const best = Fitted();
   const before = Left( drawn );
   const least = Math.max( 1, best.cost/(D.length - 4) );
   const table = Table( best.p );
   const Row = v => v.map( q => (100*q).toFixed( 0 ) ).join( " " );
   Log( "the shadows' profile, " + rows.length + " rows: " + Row( real.map( q => q.v ) ) );
   Log( "   as drawn: " + Row( drawn ) + "; chi-square " + before.toFixed( 0 ) );
   Log( "   diffraction: " + Row( D.map( d => MLRVaneTableAt( table, Math.abs( d ) ) - 1 ) ) + "; " + best.cost.toFixed( 0 ) + ", " +
        best.p.map( q => Math.exp( q ).toFixed( 4 ) ).join( ", " ) + " (fringes of " + fringe.toFixed( 4 ) + " expected)" );
   if ( !(before - best.cost >= o.vaneShapeLeast*least) )
      return null;
   // D404: with every row moved to where its shadow lies, the profile is sharper
   const arms = (o.vaneArms > 0) ? MLREdgesArms( rows, table, 2*angles.length, o, Log ) : null;
   let sharp = best;
   if ( arms !== null )
   {
      for ( const r of rows )
         r.at += ((arms[r.order] !== undefined) ? arms[r.order][r.arm] : 0)*r.side/o.vaneStep;
      sharp = Fitted();
      Log( "   and with every arm where its shadow lies: " + Row( real.map( q => q.v ) ) + "; " + sharp.p.map( q => Math.exp( q ).toFixed( 4 ) ).join( ", " ) );
   }
   return { u0: Math.exp( sharp.p[0] ), wF: Math.exp( sharp.p[1] ), blur: Math.exp( sharp.p[2] ),
            depth: 1 - Math.min( ...Table( sharp.p ).values ), rows: rows.length, before, after: best.cost, arms };
}

/*
 * D404 (design 7.88): how far the shadow of each arm of the vanes lies from
 * its line, in each reflection: not quite on it, and not the same in all.
 * rows: MLREdgesStrip()'s (an arm's inner and its outer half, a row each);
 * table: the shadows' profile; count: arms. For every row what is left with
 * the profile moved across it, its depth and the light under it free; for an
 * arm the place that leaves least on its rows, held near the line. It has to
 * bear out: the place that one half gives must leave less on the other half,
 * over all of them by o.sure times the error, and then for the arms that gain
 * themselves. Returns { "m,n": [ radii along ( -sin a, cos a ), by arm; 0: on
 * the line ] } or null.
 */
function MLREdgesArms( rows, table, count, o, Log )
{
   const step = 0.0005;
   const most = Math.round( o.vaneArmsMost/step );
   const n = (rows[0].y.length - 1)/2;
   const span = Math.min( n, Math.round( o.vaneMean/o.vaneStep ) );
   const cells = 2*span + 1;
   const Mean = list => list.reduce( ( s, v ) => s + v, 0 )/list.length;
   const Dot = ( a, b ) => a.reduce( ( s, v, t ) => s + v*b[t], 0 );
   const Less = ( a, b, k ) => a.map( ( v, t ) => v - k*b[t] );
   const together = new Float64Array( span + 1 );   // of the rows' noise with itself, so many cells apart
   for ( const r of rows )
   {
      const cut = r.y.slice( n - span, n + span + 1 );
      const my = Mean( cut );
      const y = cut.map( v => v - my );
      const Shadow = k =>
      {
         const q = y.map( ( v, t ) => MLRVaneTableAt( table, Math.abs( (t - span - r.at)*o.vaneStep - k*step ) ) );
         const mq = Mean( q );
         return q.map( v => v - mq );
      };
      const line = Shadow( 0 );
      let least = null;
      r.left = [];
      r.rise = [];
      for ( let k = -most; k <= most; ++k )
      {
         const f = Shadow( k );
         const deep = Math.max( 0, Dot( f, y )/Math.max( 1e-12, Dot( f, f ) ) );
         const e = Less( y, f, deep );
         const left = Dot( e, e );
         const d = Less( f, line, 1 );
         r.left.push( left );
         r.rise.push( Dot( d, d ) );
         if ( least === null || left < least.left )
            least = { left, e, deep };
      }
      const unit = Math.max( 1e-12, least.left )/(cells - 3);
      r.left = r.left.map( v => v/unit );
      // what a shadow of that depth leaves on the line when it is drawn at k
      r.rise = r.rise.map( v => v*least.deep*least.deep/unit );
      for ( let k = 0; k <= span; ++k )
         together[k] += Dot( least.e.slice( k ), least.e.slice( 0, cells - k ) )/unit;
   }
   // the cells of a row are not independent
   let factor = 1;
   for ( let k = 1; k <= span && together[k] > 0.05*together[0]; ++k )
      factor += 2*together[k]/together[0];
   const Left = ( r, k ) => r.left[k + most]/factor;
   const Place = list =>
   {
      let best = { cost: Infinity, k: 0 };
      for ( let k = -most; k <= most; ++k )
      {
         const cost = list.reduce( ( s, r ) => s + Left( r, k ), 0 ) + Math.pow( k*step/o.vaneArms, 2 );
         if ( cost < best.cost )
            best = { cost, k };
      }
      return best.k;
   };
   const own = {};
   const text = [];
   let sum = 0;
   let error = 0;
   for ( const order of Array.from( new Set( rows.map( r => r.order ) ) ) )
   {
      MLRHeartbeat( "edges" );
      for ( let arm = 0; arm < count; ++arm )
      {
         const halves = rows.filter( r => r.order === order && r.arm === arm );
         if ( halves.length !== 2 )
            continue;
         let gain = 0;
         let noise = 0;
         halves.forEach( ( r, i ) =>
         {
            const k = Place( [ halves[1 - i] ] );
            gain += Left( r, 0 ) - Left( r, k );
            // moved so far, what is left rises by q when the shadow is on the
            // line, and noise changes that by 2 sqrt( q )
            noise += 4*r.rise[k + most]/factor;
         } );
         sum += gain;
         error += noise;
         const k = Place( halves );
         // (the end of the search is no place)
         if ( k !== 0 && Math.abs( k ) < most && gain > Math.sqrt( noise ) )
         {
            if ( own[order] === undefined )
               own[order] = new Array( count ).fill( 0 );
            own[order][arm] = k*step*halves[0].side;
            text.push( "(" + order + ") " + arm + ": " + (1000*k*step*halves[0].side).toFixed( 1 ) + " [" + gain.toFixed( 1 ) + " +- " + Math.sqrt( noise ).toFixed( 1 ) + "]" );
         }
      }
   }
   error = Math.sqrt( error );
   Log( "arms beside their lines (1/1000 radii; " + factor.toFixed( 1 ) + " cells together): " + sum.toFixed( 1 ) + " +- " + error.toFixed( 1 ) + " on the other half of each; " + text.join( ", " ) );
   return (text.length > 0 && sum >= o.sure*error) ? own : null;
}

// ----------------------------------------------------------------------------
// The fit
// ----------------------------------------------------------------------------

/*
 * D323 (design 7.52): how another image of the telescope helps. The errors its
 * numbers are held with (radii; the depth of its own), and when they are not
 * this image's.
 */
var MLR_EDGES_TELESCOPE = {
   known: 0.02,      // the hole's error (radii) under which an image tells others
   hole: 0.015,
   place: 0.02,
   depth: 0.1,
   star: 0.5,        // the hole's middle is the same for a star this near (radii)
   differs: 0.03,    // a hole that differs by more is another one's
   gain: 0.002,      // of the chi-square, for a hole this image does not show by itself
   vanes: 0.15       // the least depth of vanes at another image's angles
};

/*
 * D324 (design 7.52): the error of a reflection's light, as a share of it, from
 * the image itself: its light (model: as drawn, fine structure) fitted in 16
 * directions, each left out in turn. Nebula that crosses it counts, which the
 * noise does not say. The directions are not independent and the shape drawn is
 * not exact, so the spread alone is too small: MLR_EDGES_DOUBT was set on
 * patterns of known light drawn into masters with strong nebula (two thirds of
 * the 47 errors lie inside). NaN when nothing of it is drawn.
 */
const MLR_EDGES_DOUBT = { times: 2, least: 0.07 };

function MLREdgesDoubt( r, model )
{
   const n = 16;
   const xy = new Float64Array( n );
   const xx = new Float64Array( n );
   for ( let t = 0; t < r.n; ++t )
   {
      const k = Math.min( n - 1, Math.floor( (Math.atan2( r.V[t % r.cells], r.U[t % r.cells] )/Math.PI + 1)*n/2 ) );
      const g = r.weight[t]*model[t];
      xy[k] += g*r.y[t];
      xx[k] += g*model[t];
   }
   const XY = xy.reduce( ( s, v ) => s + v, 0 );
   const XX = xx.reduce( ( s, v ) => s + v, 0 );
   if ( !(XX > 0) )
      return NaN;
   const list = [];
   for ( let k = 0; k < n; ++k )
      if ( xx[k] > 0.002*XX && XX - xx[k] > 0.05*XX )
         list.push( (XY - xy[k])/(XX - xx[k]) );
   if ( list.length < 4 )
      return NaN;
   const mean = list.reduce( ( s, v ) => s + v, 0 )/list.length;
   const spread = Math.sqrt( (list.length - 1)/list.length*list.reduce( ( s, v ) => s + (v - mean)*(v - mean), 0 ) );
   return Math.hypot( MLR_EDGES_DOUBT.times*spread, MLR_EDGES_DOUBT.least );
}

/*
 * D431: the differences of the exposures' stacks (options.exposures of
 * MLRFitEdges()) less the pattern as a0 draws it, with all its light at one place
 * after the other: { planes: [ { E (maps' cells), shares } ], discs: [ per place
 * the reflections as drawn there ] }. Cells that cannot be used in them are
 * taken out of the scene's. start: the donut where no stack is drawn yet.
 */
function MLREdgesPlaced( maps, a0, key, ref, scene, start, exposures )
{
   const tile = MLRNewTile( 0, 0, maps.width, maps.height, maps.factor );
   const old = (a0.stacks !== undefined && a0.stacks[key] !== undefined) ? a0.stacks[key] : null;
   const bare = MLRAdjustSetStack( a0, key, null );
   // the places as drawn now that are these places
   const near = (old === null) ? [] : exposures.places.map( c =>
      old.copies.reduce( ( best, q, k ) => (Math.hypot( q[0] - c[0], q[1] - c[1] ) < Math.hypot( old.copies[best][0] - c[0], old.copies[best][1] - c[1] )) ? k : best, 0 ) );
   const same = new Set( near ).size === exposures.places.length;
   // how strong the pattern is at each place, as drawn now
   const strength = exposures.places.map( ( c, k ) => same ? old.copies[near[k]][2]/c[2] : 1 );
   const at = exposures.places.map( ( c, k ) =>
   {
      MLRHeartbeat( "edges" );
      let e;
      if ( old !== null && old.edges !== undefined )
         e = Object.assign( {}, MLRStackAt( old, same ? near[k] : 0 ), { copies: [ [ c[0], c[1], 1 ] ] } );
      else
         e = { copies: [ [ c[0], c[1], 0.5 ], [ c[0], c[1], 0.5 ] ], hole: start.hole, outer: start.outer, orders: scene.discs.map( d => d.m + "," + d.n ) };
      const a = MLRAdjustSetStack( bare, key, e );
      const plan = scene.Plan( a );
      return { layer: MLRRenderLatticeLayer( plan, tile )[ref], discs: scene.Discs( plan, a ) };
   } );
   for ( let q = 0; q < scene.usable.length; ++q )
      if ( !exposures.usable[q] )
         scene.usable[q] = 0;
   return { discs: at.map( q => q.discs ),
            strength,
            planes: exposures.planes.map( p => ( { shares: p.shares, E: Float64Array.from( p.data, ( v, q ) =>
               v - at.reduce( ( s, l, k ) => s + p.shares[k]*strength[k]*l.layer[q], 0 ) ) } ) ) };
}

#define MLR_EDGES_TAKEN          0.05    // D457: a ring that lost this much of its light, and this many times the error
#define MLR_EDGES_TAKEN_ERRORS   2
#define MLR_EDGES_TAKEN_FAINT    0.3     // a fainter ring than this (of the brightest) is held against this much light
#define MLR_EDGES_TAKEN_SEEN     0.1     // a ring is judged when copy and stars together show this much of what is drawn

/*
 * D457 (design 7.103): how much of the pattern's own light a star removal tool
 * took away with the stars: near a bright star it takes the star's glow, and
 * may take part of the reflections in it. What is gone (the maps' mean less
 * starless', as MLRFitEdges()'s) and what is left are both held against every
 * reflection as adjust draws it, in the fine structure, where a glow does not
 * count: so it does not matter that its edges are not fitted yet. Ring by ring
 * of the grid, of at least two reflections: one alone may lie on a star's halo.
 * The share is a lower bound: what was taken has no noise of its own, so its
 * brightest cells are left out as a star's (a third was read as a fifth).
 *
 * Returns null when nothing can be measured, else { share (of the ring's light:
 * the ring that lost most), error, ring ( "1,0", ... ), lost (true: so much, and
 * so clearly, that the copy does not tell the pattern's light) }.
 */
function MLREdgesStarsTook( maps, result, adjust, key, ref, starless )
{
   const o = MLR_EDGES_OPTIONS;
   const patterns = MLRStackPatterns( result, adjust );
   const which = (key !== null && key !== undefined) ? key : ((patterns.length > 0) ? patterns[0].key : null);
   const scene = MLRStackScene( maps, result, adjust, which, ref, starless );
   if ( scene.reason !== undefined )
      return null;
   const R = scene.lattice.discRadius;
   const scale = Math.max( ...scene.discs.map( d => d.weight0 ) );
   if ( scene.discs.length === 0 || !(scale > 0) )
      return null;
   const taken = Float64Array.from( maps.mean[ref], ( v, q ) => v - starless.mean[ref][q] );
   const joined = Math.max( 1, Math.floor( R/(maps.factor*o.cells) ) );
   const grids = [ taken, scene.E ].map( E => MLREdgesGrid( maps, E, scene.usable, joined ) );
   const base = MLREdgesBase( scene.lattice, scene.item.star );
   const rings = {};
   for ( const d of scene.discs )
   {
      // the cells of the first hold what was taken and the reflection as drawn
      const [ r, left ] = (d.weight0 > 0) ? grids.map( g => MLREdgesReflection( g, d, base, R, scale, o ) ) : [ null, null ];
      if ( r === null || left === null )
         continue;
      const by = new Float64Array( o.sectors );
      const drawn = new Float64Array( o.sectors );
      let ty = 0;
      let tt = 0;
      for ( let t = 0; t < r.n; ++t )
      {
         const k = Math.min( o.sectors - 1, Math.floor( 0.5*(Math.atan2( r.V[t], r.U[t] )/Math.PI + 1)*o.sectors ) );
         const a = (r.y[t] - r.today[t])*r.today[t];
         const b = r.today[t]*r.today[t];
         by[k] += a;
         drawn[k] += b;
         ty += a;
         tt += b;
      }
      if ( !(tt > 0) )
         continue;
      let e = 0;
      for ( let k = 0; k < o.sectors; ++k )
         e += (by[k] - ty/tt*drawn[k])*(by[k] - ty/tt*drawn[k]);
      let ly = 0;
      let ll = 0;
      for ( let t = 0; t < left.n; ++t )
      {
         ly += left.y[t]*left.today[t];
         ll += left.today[t]*left.today[t];
      }
      const i = Math.max( Math.abs( d.m ), Math.abs( d.n ) ) + "," + Math.min( Math.abs( d.m ), Math.abs( d.n ) );
      (rings[i] = rings[i] || []).push( { taken: ty/tt, error: Math.sqrt( e )/tt, all: ty/tt + ((ll > 0) ? ly/ll : 0), light: d.weight0/scale } );
   }
   let most = null;
   for ( const ring in rings )
   {
      const list = rings[ring];
      const n = list.length;
      const all = list.reduce( ( s, q ) => s + q.all, 0 )/n;
      if ( n < 2 || !(all >= MLR_EDGES_TAKEN_SEEN) )
         continue;
      const light = list.reduce( ( s, q ) => s + q.light, 0 )/n;
      const unit = light/Math.max( light, MLR_EDGES_TAKEN_FAINT )/all;
      const mean = list.reduce( ( s, q ) => s + q.taken, 0 )/n;
      // their scatter, and what each is known to
      const own = Math.sqrt( list.reduce( ( s, q ) => s + q.error*q.error, 0 ) )/n;
      const scatter = Math.sqrt( list.reduce( ( s, q ) => s + (q.taken - mean)*(q.taken - mean), 0 )/(n - 1)/n );
      const q = { share: unit*mean, error: unit*Math.max( own, scatter ), ring };
      q.lost = q.share >= MLR_EDGES_TAKEN && q.share >= MLR_EDGES_TAKEN_ERRORS*q.error;
      if ( most === null || (q.lost && !most.lost) || (q.lost === most.lost && q.share > most.share) )
         most = q;
   }
   return most;
}

/*
 * The edges of one pattern's reflections (the file header). maps: the
 * pipeline's; result: the pipeline's; adjust: the controls as the preview
 * shows them, with the pattern's stack when it has one. options: key (the
 * pattern's, default the first), ref (the reference channel, 0), starless
 * (the maps of a copy whose stars were removed, or null: better than the
 * star-suppressed cells, R50), images (D319: { data: [ per channel ], width,
 * height }, the whole image with its stars, in which the reflections around the
 * star are looked for; null: they are not), known (sizes, px, of those that
 * other filters show), log( text ) (steps, for the harness), and any of
 * MLR_EDGES_OPTIONS. telescope (D323): what another image of the same telescope
 * and camera showed, its telescope of the return value, or null. exposures
 * (D431): null, or { places: [ [ x, y (px, from the fitted pattern's), share ] ],
 * parts (of each place: MLRNewAdjust()'s stacks[].edges.parts, or null),
 * planes: [ { data (the maps' cells), shares (of each place's light in it, their
 * sum 0) } ], usable (the cells that hold in all of them) }. against, lightWide
 * (D466), findPlaces (D468): MLRFitFaintStack()'s.
 *
 * Returns what MLRFitStack() does ( { key, found, reason, stack, rows, vanes,
 * log: null } ), with edges: true, byHand (how many of the reflections drawn
 * so have values set by hand, which stay on top), centre (D319:
 * MLREdgesAround(), or null), tests: { reflections, before, after (the
 * chi-square of the measured reflections, as drawn), sigma (of the
 * geometry's numbers) }; D323: telescope: { hole (of a reflection's radius),
 * sigma (its error), x, y (the hole's middle, radii), vanes ( { angles (deg,
 * image axes), width, depth }, or null), ghosts (the radii of the reflections
 * around the star, px), star { x, y } }, or null when the hole is not well
 * measured; helped: { hole, vanes, held (true: taken from options.telescope) },
 * or null without it; D324: sigma of every row: the error of its light, of its
 * light (MLREdgesDoubt()).
 */
function MLRFitEdges( maps, result, adjust, options )
{
   const o = Object.assign( {}, MLR_EDGES_OPTIONS );
   for ( const k in o )
      o[k] = MLROption( options, k, o[k] );
   const ref = MLROption( options, "ref", 0 );
   const Log = MLROption( options, "log", null ) || (() => {});
   const a0 = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const patterns = MLRStackPatterns( result, a0 );
   const key = MLROption( options, "key", null ) || ((patterns.length > 0) ? patterns[0].key : null);
   const out = { key, found: false, edges: true, reason: "", stack: null, rows: [], tests: {}, vanes: null, hole: null, byHand: 0, centre: null, telescope: null, helped: null, log: null };
   const No = text =>
   {
      out.reason = text;
      return out;
   };
   const scene = MLRStackScene( maps, result, a0, key, ref, MLROption( options, "starless", null ) );
   if ( scene.reason !== undefined )
      return No( scene.reason );
   const { pattern, item, discs, Discs, Plan, lattice } = scene;
   const R = lattice.discRadius;
   const old = (a0.stacks !== undefined && a0.stacks[key] !== undefined) ? a0.stacks[key] : null;

   // the start: the stack's donut, or the fitted one
   let eps = (lattice.epsilon > 0) ? lattice.epsilon : ((old !== null) ? old.hole[0] : 0);
   const edge = Math.max( 0.02, ((lattice.edgeWidth > 0) ? lattice.edgeWidth : 0)/R );
   const holeEdge = (lattice.holeEdgeWidth >= 0) ? Math.max( 0.02, lattice.holeEdgeWidth/R ) : edge;
   let angles = (eps > 0) ? MLRStackVaneAngles( lattice, a0 ) : [];
   const byHand = MLRAdjustHandVanes( a0 ) !== null;
   const start = { outer: (old !== null) ? old.outer : [ 1, Math.min( 0.12, edge ) ],
                   hole: (old !== null) ? old.hole : ((eps > 0) ? [ eps, Math.min( 0.12, holeEdge ), 0, 0 ] : [ 0, 0, 0, 0 ]),
                   vanes: (old !== null && old.vanes !== undefined) ? old.vanes :
                          { width: MLR_VANE_ASSUMED_WIDTH, depth: MLR_VANE_ASSUMED_DEPTH, blur: 0, measured: false } };
   // D431: the stacks of the exposures say where the pattern was
   const exposures = MLROption( options, "exposures", null );
   const copies = (exposures !== null) ? exposures.places : ((old !== null) ? old.copies : [ [ 0, 0, 1 ] ]);
   const placed = (exposures !== null) ? MLREdgesPlaced( maps, a0, key, ref, scene, start, exposures ) : null;
   const Grid = b =>
   {
      const grid = MLREdgesGrid( maps, scene.E, scene.usable, b );
      if ( placed !== null )
      {
         grid.planes = [ { E: grid.E, shares: null, noise: o.shapeNoise } ].concat( placed.planes.map( q =>
            ( { E: MLREdgesGrid( maps, q.E, scene.usable, b ).E, noise: o.exposureNoise,
                 shares: q.shares.map( ( v, k ) => v/copies[k][2] ), now: q.shares.map( ( v, k ) => v*placed.strength[k] ) } ) ) );
         grid.discs = placed.discs;
      }
      return grid;
   };
   const grid = Grid( Math.max( 1, Math.floor( R/(maps.factor*o.cells) ) ) );
   const base = MLREdgesBase( lattice, item.star );
   const geometry = base.geometry;

   // the light of each class: the crescent of the fitted ramp
   const classes = {};
   const ClassOf = ( m, n ) => Math.max( Math.abs( m ), Math.abs( n ) ) + "," + Math.min( Math.abs( m ), Math.abs( n ) );
   const scale = Math.max( ...discs.map( d => d.weight0 ) )/((a0.latticeAmount > 0) ? a0.latticeAmount : 1);
   if ( discs.length === 0 || !(scale > 0) )
      return No( "There is no pattern to look in." );
   for ( const d of discs )
   {
      const k = ClassOf( d.m, d.n );
      if ( classes[k] !== undefined )
         continue;
      const a = d.weight0/a0.latticeAmount/scale;
      const at = k.split( "," ).map( Number );
      const h = MLREdgesCrescent( o.ramp*MLRClassGradient( geometry, { i: at[0], j: at[1] } ) );
      const one = [ a ].concat( ...h.slice( 1 ).map( x => [ a*x, 0 ] ) );
      classes[k] = { a, a0: Math.max( a, 0.3 ), mean: one.concat( one ) };
   }
   const refl = [];
   const spacing = MLRFirstOrderSpacing( geometry.K, geometry.s );
   const Placed = r =>
   {
      const p = MLROrderPosition( r.rr.m, r.rr.n, geometry, item.star.a0, item.star.b0 );
      r.at = [ p.x/spacing, p.y/spacing ];
      r.off = [ p.x, p.y ];
      r.oblique = (geometry.obliquity === true) ? geometry.K : 0;
      r.cls = ClassOf( r.rr.m, r.rr.n );
      r.mirror = MLREdgesMirror( r.rr.m, r.rr.n );
      r.motion = MLRStackMotion( { lattice, star: item.star }, r.rr.m, r.rr.n );
      return r;
   };
   for ( const d of discs )
   {
      const r = MLREdgesReflection( grid, d, base, R, scale, o );
      if ( r !== null )
         refl.push( Placed( r ) );
   }
   out.tests.reflections = refl.length;
   let whole = refl.filter( r => r.share >= o.wholeCells );
   // D373 (design 7.79): a pattern almost as wide as the image has its
   // reflections at the borders; half of one still shows the edges' shape
   if ( whole.length < o.minReflections )
   {
      whole = refl.filter( r => r.share >= Math.min( o.wholeCells, o.fewCells ) );
      out.tests.few = whole.length;
      if ( whole.length < o.fewReflections )
         return No( "Only " + whole.length + " reflection" + ((whole.length === 1) ? " lies" : "s lie") +
                    " far enough inside the image; the edges need " + o.fewReflections + "." );
   }
   // D400 (design 7.87): once there are enough of them, those the frame cuts
   // take part too, each with the cells it has
   whole = refl;
   const NA = R/lattice.K;
   // D310: where the fringes are expected: sqrt( lambda h ), from the lattice
   // (binned twice or not, when it is not said: between the two)
   const bin = MLROption( options, "binning", 0 );
   const fringe = o.fringes ? Math.sqrt( lattice.s*lattice.K/(2*((bin > 0) ? bin : 1.41)) )/R : 0;
   const Knots = () => o.radial ? Math.min( MLR_STACK_RADIAL_MOST, Math.max( 6, Math.round( (1 - start.hole[0])/o.radialStep ) + 1 ) ) : 0;
   const shared = { copies: copies.length, radial: null, knots: Knots(), angles: angles.map( a => a*Math.PI/180 ), blur: start.vanes.blur,
                    centre: [ -(item.star.a0 || 0)/NA, -(item.star.b0 || 0)/NA ],
                    parts: (exposures !== null) ? (exposures.parts || null) : ((old !== null && old.edges !== undefined) ? (old.edges.parts || null) : null) };
   Log( refl.length + " reflections, " + whole.length + " for the shape; R " + R.toFixed( 1 ) + " px, cells of " + grid.f + " px, " +
        copies.length + " place(s); light from (" + shared.centre.map( v => v.toFixed( 2 ) ).join( ", " ) + ")" );
   // D323: the telescope as another image showed it; its middle holds for a star at the same place
   let other = MLROption( options, "telescope", null );
   const T = MLR_EDGES_TELESCOPE;
   const Near = () =>
   {
      if ( other === null || !(start.hole[0] > 0) )
         return null;
      const size = start.outer[0];
      const near = { hole: { at: other.hole*size, sigma: T.hole } };
      if ( other.star !== undefined && Math.hypot( other.star.x - item.star.x, other.star.y - item.star.y ) < T.star*R )
         Object.assign( near, { holeX: { at: other.x*size, sigma: T.place }, holeY: { at: other.y*size, sigma: T.place } } );
      if ( other.vanes !== null )
         near.depth = { at: other.vanes.depth, sigma: T.depth };
      return near;
   };
   const Numbers = () => MLREdgesNumbers( Object.assign( start, { turns: (o.turnVanes && !byHand && angles.length <= 2) ? angles.length : 0 } ), copies, R, angles.length > 0, fringe, Near(),
      (exposures !== null) ? { place: o.exposurePlace, share: o.exposureShare, light: o.exposureLight, hole: o.exposureHole } : null );
   const Fit = () => MLREdgesFitGeometry( whole, R, Numbers(), shared, classes, o, null, Log );
   const Shapes = q => whole.map( ( r, i ) => MLREdgesShape( r, R, q.z, q.own[i], shared ) );
   // held to another image's hole that is not the detection's, it may stay in a
   // wrong place: both are fitted, below
   const doubted = (other !== null && eps > 0 && Math.abs( eps - other.hole ) > T.differs) ? other : null;
   if ( doubted !== null )
      other = null;
   let fit = Fit();
   out.helped = (other !== null) ? { hole: false, vanes: false, held: eps > 0 } : null;
   // this image shows another hole (radii): its own counts
   const Another = ( hole, most ) =>
   {
      if ( other === null || !(Math.abs( hole/fit.z.outer - other.hole ) > most) )
         return false;
      Log( "the other image's hole (" + other.hole.toFixed( 3 ) + ") is not this one's (" + (hole/fit.z.outer).toFixed( 3 ) + "): left out" );
      other = null;
      out.helped = null;
      return true;
   };
   if ( eps > 0 && Another( fit.z.hole, T.differs ) )
      fit = Fit();
   // two fits held against each other: with the weights the later one left
   const Kept = () => ({ fit, eps, angles, hole: start.hole, knots: shared.knots, radial: shared.radial });
   const Use = k =>
   {
      fit = k.fit;
      eps = k.eps;
      angles = k.angles;
      start.hole = k.hole;
      shared.knots = k.knots;
      shared.radial = k.radial;
      shared.angles = angles.map( a => a*Math.PI/180 );
   };
   const Total = () => MLREdgesLight( whole, R, Shapes( fit ), classes, o.shapeLight, o.shapeNoise, null ).total;
   const Better = before =>
   {
      const now = Kept();
      const is = Total();
      Use( before );
      const was = Total();
      Use( now );
      return 1 - is/was;
   };
   if ( doubted !== null )
   {
      const own = Kept();
      other = doubted;
      out.helped = { hole: false, vanes: false, held: true };
      fit = Fit();
      const gain = Better( own );
      Log( "held to the other image's hole (" + other.hole.toFixed( 3 ) + "): " + (100*gain).toFixed( 1 ) + " % less than without" );
      if ( Another( fit.z.hole, T.differs ) || !(gain > 0) )
      {
         Use( own );
         other = null;
         out.helped = null;
      }
   }
   out.tests.sigma = fit.sigma;

   // D317 (design 7.48): the hole the lattice fit did not see
   if ( eps === 0 && o.findHole )
   {
      const hole = MLREdgesFindHole( whole, R, fit, shared, classes, o );
      Log( "a hole of " + hole.size.toFixed( 2 ) + " radii takes " + (100*hole.gain).toFixed( 1 ) + " % of the chi-square" );
      if ( hole.size > 0 )
      {
         const filled = Kept();
         Another( hole.size, T.differs + o.holeSizes[2] );
         start.hole = [ hole.size, Math.max( 0.04, fit.z.outerEdge ), 0, 0 ];
         eps = hole.size;
         shared.knots = Knots();
         angles = MLRStackVaneAngles( Object.assign( {}, lattice, { epsilon: eps } ), a0 );
         shared.angles = angles.map( a => a*Math.PI/180 );
         fit = Fit();
         if ( Another( fit.z.hole, T.differs ) )
            fit = Fit();
         const gain = Better( filled );
         Log( "fitted with it: " + (100*gain).toFixed( 1 ) + " % less than without" );
         out.tests.hole = { size: fit.z.hole, gain };
         if ( !(gain >= o.holeLeast) )
            Use( filled );
         else
         {
            out.hole = { size: fit.z.hole };
            if ( out.helped !== null )
               out.helped.held = true;
         }
      }
   }

   // D323: nor in this image alone; another one of the telescope has one
   if ( eps === 0 && o.findHole && other !== null )
   {
      const filled = Kept();
      start.hole = [ other.hole*fit.z.outer, Math.max( 0.04, fit.z.outerEdge ), 0, 0 ];
      eps = start.hole[0];
      shared.knots = Knots();
      fit = Fit();
      const gain = Better( filled );
      Log( "with the hole of another image: " + (100*gain).toFixed( 1 ) + " % less than without" );
      if ( !(gain >= T.gain) || Math.abs( fit.z.hole/fit.z.outer - other.hole ) > T.differs )
         Use( filled );
      else
      {
         out.hole = { size: fit.z.hole };
         out.helped.hole = true;
         out.helped.held = true;
      }
   }

   // D316 (design 7.48): the vanes nobody gave the angles of: none known, or
   // one line of the cross
   let found = null;
   const asked = MLRAdjustHandVanes( a0 ) === null && (lattice.vanes === null || lattice.vanes === undefined || lattice.vanes.source === "found");
   if ( o.findVanes && asked && eps > 0 && angles.length < 2 )
   {
      const L = MLREdgesLight( whole, R, Shapes( fit ), classes, o.shapeLight, o.shapeNoise, null );
      const seen = MLREdgesFindVanes( whole, R, Shapes( fit ), L.light, (angles.length === 1) ? angles[0] : null, o );
      Log( "vanes: " + seen.lines.map( l => l.angle.toFixed( 1 ) + " deg, " + (100*l.depth).toFixed( 0 ) + " % deep, " + l.z.toFixed( 1 ) + " sigma, " +
           l.times.toFixed( 1 ) + " times the others" ).join( "; " ) );
      out.tests.vanes = seen.lines;
      if ( seen.angles !== null )
      {
         const without = Kept();
         angles = seen.angles;
         shared.angles = angles.map( a => a*Math.PI/180 );
         fit = Fit();
         const gain = Better( without );
         Log( "fitted with them: " + (100*gain).toFixed( 1 ) + " % less than without" );
         if ( fit.z.depth > 3*fit.sigma.depth && gain > 0 )
         {
            const turn = (a0.vaneAngle !== undefined) ? a0.vaneAngle : 0;
            found = angles.map( a => Number( ((((a - turn) % 180) + 180) % 180).toFixed( 1 ) ) );
         }
         else
            Use( without );
      }
      // D323: at the angles another image of the telescope shows
      if ( found === null && other !== null && other.vanes !== null )
      {
         const without = Kept();
         angles = Array.from( other.vanes.angles );
         shared.angles = angles.map( a => a*Math.PI/180 );
         fit = Fit();
         const gain = Better( without );
         Log( "at the angles of another image: " + (100*gain).toFixed( 1 ) + " % less than without, " + (100*fit.z.depth).toFixed( 0 ) + " % deep" );
         if ( fit.z.depth > T.vanes && gain > 0 )
         {
            const turn = (a0.vaneAngle !== undefined) ? a0.vaneAngle : 0;
            found = angles.map( a => Number( ((((a - turn) % 180) + 180) % 180).toFixed( 1 ) ) );
            out.helped.vanes = true;
         }
         else
            Use( without );
      }
   }
   else if ( asked && old !== null )
      found = MLRStackAngles( lattice.vanes, old );
   // D468: where stacked ones could lie, for MLRFitFaintStack()
   if ( MLROption( options, "findPlaces", false ) === true )
   {
      const seen = MLREdgesFindPlaces( whole, R, fit, shared, classes, o );
      Log( "two places: " + seen.log );
      out.places = seen.list;
   }
   if ( o.onlyVanes )
   {
      out.look = (found !== null) ? { anglesDeg: found, width: fit.z.vane, depth: fit.z.depth, sigma: fit.sigma.depth } : null;
      return out;
   }
   // D405 (design 7.89): the fringes at the edges are as narrow as the joined
   // cells, which draw the edges beside where they are: from there on finer ones
   // D436 (design 7.97): and now with every cell that the light found so far
   // explains
   const coarse = refl.slice();
   let lightGrid = grid;
   const joined = (o.cellsFine > 0) ? Math.max( 1, Math.floor( R/(maps.factor*o.cellsFine) ) ) : 1e9;
   const fineGrid = (maps.factor*joined < grid.f) ? Grid( joined ) : grid;
   const OwnOf = r => (whole.indexOf( r ) >= 0) ? fit.own[whole.indexOf( r )] : [ 0, 0 ];
   const shapes = coarse.map( r => MLREdgesShape( r, R, fit.z, OwnOf( r ), shared ) );
   const light = MLREdgesLight( coarse, R, shapes, classes, o.shapeLight, o.shapeNoise, null ).light;
   const Again = g => coarse.map( ( was, i ) => MLREdgesReflection( g, was.rr, base, R, scale, o, r =>
   {
      r.mirror = was.mirror;
      return MLREdgesDraw( r, R, shapes[i], light[i], false );
   } ) );
   const again = Again( grid );
   const fine = (fineGrid === grid) ? again : Again( fineGrid );
   if ( again.concat( fine ).every( r => r !== null ) && (fineGrid !== grid || again.some( ( r, i ) => r.cells !== coarse[i].cells )) )
   {
      again.forEach( ( r, i ) => { coarse[i] = Placed( r ); } );
      fine.forEach( ( r, i ) => { refl[i] = Placed( r ); } );
      lightGrid = fineGrid;
      Log( "on cells of " + fineGrid.f + " px, " + (100*fine.reduce( ( v, r ) => v + r.cells, 0 )/Math.max( 1, fine.reduce( ( v, r ) => v + r.usable, 0 ) )).toFixed( 1 ) + " % of those that can be used:" );
      fit = MLREdgesFitGeometry( whole, R, Numbers(), shared, classes, o, fit, Log );
      out.tests.sigma = fit.sigma;
   }
   // D344 (design 7.60): the angles as fitted, where the image shows the vanes
   let turned = null;
   if ( fit.z.turn0 !== undefined )
   {
      if ( fit.z.depth > 3*fit.sigma.depth )
      {
         const trim = (a0.vaneAngle !== undefined) ? a0.vaneAngle : 0;
         Log( "vanes turned by " + angles.map( ( a, k ) => fit.z["turn" + k].toFixed( 2 ) ).join( ", " ) + " deg" );
         angles = angles.map( ( a, k ) => a + fit.z["turn" + k] );
         found = angles.map( a => Number( ((((a - trim) % 180) + 180) % 180).toFixed( 1 ) ) );
         shared.angles = angles.map( a => a*Math.PI/180 );
         turned = angles.map( ( a, k ) => fit.z["turn" + k] );
      }
      for ( let k = 0; k < angles.length; ++k )
         delete fit.z["turn" + k];
   }

   // the light of every reflection
   let l = null;
   let ownLight = o.lightLight[2];
   // D431: with the shape known, the light at every place by itself
   shared.each = exposures !== null;
   const LightOf = ( list, own ) =>
   {
      const shapes = list.map( ( r, i ) => MLREdgesShape( r, R, fit.z, OwnOf( refl[i] ), shared ) );
      for ( const r of list )
         r.weight.fill( 1 );
      let l = null;
      for ( let round = 0; round <= o.lightRounds; ++round )
      {
         l = MLREdgesLight( list, R, shapes, classes, [ o.lightLight[0], o.lightLight[1], own, o.placeLight ], o.lightNoise, l );
         if ( round < o.lightRounds )
            list.forEach( ( r, i ) => { r.weight = MLREdgesWeights( r, MLREdgesLeft( r, l.keep[i].A, l.light[i] ), R ); } );
      }
      return l;
   };
   const Lit = () => { l = LightOf( refl, ownLight ); };
   Lit();
   // D398: how much of its light is a reflection's own: what shows cells the
   // light was not fitted to best
   const HeldOn = ( on, list, now ) => MLREdgesHeldOut( on, R, on.map( ( r, i ) => MLREdgesShape( r, R, fit.z, OwnOf( refl[i] ), shared ) ), classes, list, now, o );
   const HeldOut = ( list, now ) => HeldOn( coarse, list, now );
   if ( o.lightOwn.length > 0 )
   {
      const was = ownLight;
      ownLight = HeldOut( o.lightOwn, null ).own;
      Log( "a reflection's own light: " + ownLight );
      out.tests.own = ownLight;
      if ( ownLight !== was )
         Lit();
   }

   // the entry of adjust.stacks: every reflection of the pattern, the ones
   // that cannot be measured with their class's light
   const Round = ( v, d ) => Number( v.toFixed( d ) );
   const Held = ( v, most ) => Math.min( most, Math.max( -most, v ) );
   const z = fit.z;
   const orders = {};
   const Orders = () =>
   {
      for ( const d of discs )
      {
         const order = d.m + "," + d.n;
         const i = refl.findIndex( r => r.order === order );
         const r = (i >= 0) ? refl[i] : Placed( { rr: d } );
         const c = MLREdgesMirrored( (i >= 0) ? l.light[i] : l.classes[r.cls], r.mirror );
         const move = MLREdgesMove( r, R, z, (i >= 0) ? OwnOf( r ) : [ 0, 0 ] );
         const hole = [ 0, 1 ].map( k => (z.hole > 0) ? Held( [ z.holeX, z.holeY ][k] + z.slide*r.at[k], 0.4 ) : 0 );
         orders[order] = [ Round( Held( move[0], MLR_STACK_MAX_PX ), 2 ), Round( Held( move[1], MLR_STACK_MAX_PX ), 2 ), Round( hole[0], 4 ), Round( hole[1], 4 ) ]
            // (D342: one added by hand has a brightness of its own)
            .concat( Array.from( c, x => Round( Held( x/(d.weight0/a0.latticeAmount/scale), MLR_STACK_LIGHT_MOST ), 4 ) ) );
      }
   };
   Orders();
   const places = MLREdgesPlaces( z, copies.length );
   const amounts = {};
   for ( const d of discs )
   {
      const amount = MLRStackClassAmount( lattice, ref, d.m + "," + d.n );
      if ( amount > 0 )
         amounts[ClassOf( d.m, d.n )] = Number( amount.toPrecision( 8 ) );
   }
   const centres = MLREdgesCentres( z, shared.centre, copies.length );
   const aside = (z.hole > 0) ? MLREdgesAside( z, copies.length ) : null;
   const entry = { copies: places.map( c => [ Round( c[0]*R, 2 ), Round( c[1]*R, 2 ), Round( c[2], 4 ) ] ),
                   hole: (z.hole > 0) ? [ Round( z.hole, 4 ), Round( z.holeEdge, 4 ), Round( z.holeX, 4 ), Round( z.holeY, 4 ) ] : [ 0, 0, 0, 0 ],
                   outer: [ Round( z.outer, 4 ), Round( z.outerEdge, 4 ) ], orders: Object.keys( orders ),
                   edges: Object.assign( { centre: shared.centre.map( v => Round( Held( v, 2 ), 4 ) ), channel: ref, amounts },
                                         (z.fringe > 0) ? { fringe: Round( z.fringe, 4 ) } : {},
                                         (shared.parts !== undefined && shared.parts !== null) ?
                                            { parts: shared.parts.map( list => list.map( q => [ Round( q[0], 2 ), Round( q[1], 2 ), Round( q[2], 3 ), Round( q[3], 4 ) ] ) ) } : {},
                                         (centres !== null) ? { centres: centres.map( c => c.map( v => Round( Held( v, 2 ), 4 ) ) ) } : {},
                                         (aside !== null) ? { holes: aside.map( c => c.map( v => Round( v, 4 ) + 0 ) ) } : {},
                                         (shared.radial !== null) ? { radial: Array.from( shared.radial, v => Round( v, 3 ) ) } : {}, { orders } ) };
   if ( angles.length > 0 )
   {
      const measured = start.vanes.measured === true || z.depth > 3*fit.sigma.depth;
      entry.vanes = { x: Round( Held( z.holeX, 0.4 ), 4 ), y: Round( Held( z.holeY, 0.4 ), 4 ), width: Round( z.vane, 4 ), depth: Round( z.depth, 3 ),
                      blur: start.vanes.blur, measured };
      if ( found !== null )
         entry.vanes.angles = Array.from( found );
      // D344: in place of a profile's angles, while these are the ones used
      const given = !asked && found !== null;
      if ( given )
         entry.vanes.given = Array.from( lattice.vanes.anglesDeg );
      out.vanes = { anglesDeg: angles, found: found !== null && !given, measured, z: z.depth/Math.max( 1e-9, fit.sigma.depth ), depth: z.depth, px: Math.hypot( z.holeX, z.holeY )*R };
      if ( turned !== null )
         out.vanes.turned = turned;
   }

   // each reflection as the tool draws it, with its own values
   const With = e => MLRStackWithoutEdges( MLRAdjustSetStack( MLRAdjustSetStack( a0, key, null ), key, e ), pattern, e.orders, true );
   const images = MLROption( options, "images", null );
   // D466: where the edges are, the fine structure tells
   const sharp = { refl: coarse.slice(), own: ownLight };
   // D465 (design 7.108): what a faint pattern shows on wider structures
   if ( exposures === null && o.lightSmooths.length > 0 && o.lightOwn.length > 0 )
   {
      const tile = MLRNewTile( 0, 0, maps.width, maps.height, maps.factor );
      const drawn = MLRRenderLatticeLayer( Plan( a0 ), tile )[ref];
      const wider = MLREdgesWiderLight( {
         maps, o, R, base, scale, classes, usable: scene.usable, grid, fine: lightGrid, refl, coarse, light: l.light, own: ownLight, Log, LightOf, Placed,
         known: MLROption( options, "lightWide", false ) === true,
         Shape: ( r, i ) => MLREdgesShape( r, R, fit.z, OwnOf( refl[i] ), shared ),
         // the image less the pattern with the light h
         Sky: h =>
         {
            const now = l;
            l = { light: h, classes: now.classes };
            Orders();
            const layer = MLRRenderLatticeLayer( Plan( With( entry ) ), tile )[ref];
            l = now;
            Orders();
            return scene.E.map( ( v, q ) => v + a0.latticeAmount*(drawn[q] - layer[q]) );
         } } );
      if ( wider !== null )
      {
         wider.refl.forEach( ( r, i ) => { refl[i] = r; } );
         wider.coarse.forEach( ( r, i ) => { coarse[i] = r; } );
         ownLight = wider.own;
         Lit();
         Orders();
         out.tests.own = ownLight;
         out.tests.smooth = wider.smooth;
      }
   }
   // D347 (design 7.61): the shadows' profile, and the light with it
   if ( o.vaneShape && images !== null && out.vanes !== null && out.vanes.measured && z.hole > 0 && copies.length === 1 && fringe > 0 )
   {
      const At = order =>
      {
         const [ m, n ] = order.split( "," ).map( Number );
         const p = MLROrderPosition( m, n, geometry, item.star.a0, item.star.b0 );
         const v = orders[order];
         return { x: item.star.x + p.x + v[0] + v[2]*R, y: item.star.y + p.y + v[1] + v[3]*R };
      };
      const strip = MLREdgesStrip( images, result, With, entry, whole.map( r => r.order ), At, angles, ref, R, Math.SQRT2*fringe, o, Log );
      if ( strip !== null )
      {
         entry.vanes.profile = [ Round( strip.u0, 4 ), Round( strip.wF, 5 ), Round( strip.blur, 5 ) ];
         out.vanes.depth = strip.depth;
         out.vanes.profile = strip;
         shared.strip = MLRVaneTable( { u0: strip.u0, wF: strip.wF/z.outer, blur: strip.blur/z.outer }, refl[0].tile.scale/(R*z.outer), 0, 0 );
         if ( strip.arms !== null )
         {
            const list = {};
            for ( const order of Object.keys( strip.arms ) )
               list[order] = strip.arms[order].map( v => Round( v, 4 ) );
            entry.vanes.arms = { angles: angles.map( a => Round( a, 2 ) ), orders: list };
            for ( const r of refl.concat( coarse, sharp.refl ) )
               if ( list[r.order] !== undefined )
                  r.arms = list[r.order];
         }
         Lit();
         Orders();
      }
   }
   // D433 (design 7.94): what every reflection has of its own, where the
   // exposures show it
   if ( exposures !== null && o.maps )
   {
      const eps = MLRStackMapHole( entry );
      const measured = z.hole > 0 && z.depth > 0;
      const Lines = ( r, x, y ) => (measured ? angles : []).map( a =>
      {
         const t = a*Math.PI/180;
         const u = t - Math.atan2( r.dy, r.dx );
         return { c: Math.cos( u ), s: Math.sin( u ), p: (-x*Math.sin( t ) + y*Math.cos( t ))/z.outer };
      } );
      const list = {};
      const said = [];
      refl.forEach( ( r, i ) =>
      {
         const g = MLREdgesShape( r, R, z, OwnOf( r ), shared );
         const m = MLREdgesMap( r, R, g, l.light[i], eps, copies.map( ( c, k ) =>
            Lines( r, g.hx + ((aside !== null) ? aside[k][0] : 0), g.hy + ((aside !== null) ? aside[k][1] : 0) ) ), o );
         if ( m === null )
            return;
         said.push( "(" + r.order + ") " + m.times.toFixed( 2 ) );
         if ( m.times >= o.mapLeast )
            list[r.order] = Array.from( m.values, v => Math.round( Held( v/MLR_STACK_MAP_UNIT, MLR_STACK_MAP_MOST ) ) + 0 );
      } );
      Log( "maps, times what they take of noise: " + said.join( ", " ) );
      if ( Object.keys( list ).length > 0 )
         entry.edges.maps = { angles: (measured ? angles : []).map( a => Round( a, 2 ) ), orders: list };
      out.tests.maps = Object.keys( list ).length;
   }
   const drawn = With( entry );
   const now = Discs( Plan( drawn ), drawn );
   // one drawn as a stack's donuts now takes the new edges when they are
   // better than the one donut it would be without them
   const stacked = (old !== null) ? old.orders : [];
   const bare = MLRAdjustSetStack( a0, key, null );
   const single = (stacked.length > 0) ? Discs( Plan( bare ), bare ) : [];
   const Fine = ( r, list ) =>
   {
      MLRHeartbeat( "edges" );
      const model = MLRReflModel( r.tile, list.find( q => q.m === r.rr.m && q.n === r.rr.n ), [ 0, 0 ], 1, false ).values;
      return MLREdgesFine( r, MLREdgesOnFirst( r, Float64Array.from( r.idx, q => model[q]/scale ) ) );
   };
   // D399 (design 7.87): every reflection with the light its other cells give,
   // so that nothing comes off better by chance
   const held = HeldOut( [ ownLight ], coarse.map( r => (stacked.indexOf( r.order ) >= 0) ? Fine( r, single ) : r.today ) ).rows;
   // D466 (design 7.109): these places against another entry, and the same
   // places turned about their middle
   const against = MLROption( options, "against", null );
   if ( against !== null && copies.length > 1 )
   {
      const a = MLRAdjustSetStack( bare, key, against );
      const rivals = Discs( Plan( a ), a );
      const today = sharp.refl.map( r => Fine( r, rivals ) );
      const Rows = q => MLREdgesHeldOut( sharp.refl, R, sharp.refl.map( ( r, i ) => MLREdgesShape( r, R, q, OwnOf( refl[i] ), shared ) ), classes, [ sharp.own ], today, o ).rows;
      const rows = Rows( z );
      const gain = rows.reduce( ( s, g ) => s + g.before - g.after, 0 );
      const turned = ((copies.length === 3) ? [ 1, 2, 3 ] : [ 1, 3 ]).map( quarters =>
      {
         const q = Object.assign( {}, z );
         for ( let k = 0; k < copies.length - 1; ++k )
         {
            const [ c ] = MLRStackTurned( [ [ z["x" + k], z["y" + k], 1 ] ], quarters );
            q["x" + k] = c[0];
            q["y" + k] = c[1];
         }
         const other = Rows( q );
         return { gain: other.reduce( ( s, g ) => s + g.before - g.after, 0 ), error: Math.sqrt( rows.reduce( ( s, g, i ) => s + g.error*g.error + other[i].error*other[i].error, 0 ) ) };
      } );
      // D468: and how clearly better they are than the turned ones
      out.tests.places = { gain, sure: gain/Math.max( 1e-9, Math.sqrt( rows.reduce( ( s, g ) => s + g.error*g.error, 0 ) ) ), turned: turned.map( t => t.gain ),
                           apart: Math.min( ...turned.map( t => (gain - t.gain)/Math.max( 1e-9, t.error ) ) ) };
      Log( "against the other donut: " + rows.map( ( g, i ) => "(" + refl[i].order + ") " + (g.before - g.after).toFixed( 0 ) ).join( ", " ) + "; together " + gain.toFixed( 0 ) + ", " +
           out.tests.places.sure.toFixed( 1 ) + " times the error; turned " + turned.map( t => t.gain.toFixed( 0 ) ).join( ", " ) + ": " + out.tests.places.apart.toFixed( 1 ) + " times the error less" );
   }
   // D407: one that shows few cells follows its class, itself included, and one
   // that shows too few to be measured too; where the class cannot be judged,
   // all of them together, which come off better (below)
   const gains = {};
   refl.forEach( ( r, i ) => { gains[r.cls] = (gains[r.cls] || 0) + held[i].before - held[i].after; } );
   const Drawn = order => !(gains[ClassOf( ...order.split( "," ).map( Number ) )] <= 0);
   const before = {};
   out.tests.before = 0;
   out.tests.after = 0;
   let error = 0;
   refl.forEach( ( r, i ) =>
   {
      const gain = held[i].before - held[i].after;
      before[r.order] = ((r.share >= o.ownCells) ? gain > 0 : Drawn( r.order ));
      out.rows.push( { order: r.order, label: r.rr.label, before: held[i].before, after: held[i].after, gain, ticked: before[r.order], sigma: MLREdgesDoubt( r, Fine( r, now ) ) } );
      out.tests.before += held[i].before;
      out.tests.after += held[i].after;
      error += held[i].error*held[i].error;
   } );
   out.tests.sure = (out.tests.before - out.tests.after)/Math.max( 1e-9, Math.sqrt( error ) );
   entry.orders = entry.orders.filter( q => (before[q] !== undefined) ? before[q] : Drawn( q ) );
   Log( "on the parts left out: " + out.rows.map( q => "(" + q.order + ") " + q.gain.toFixed( 0 ) ).join( ", " ) + "; together " +
        out.tests.sure.toFixed( 1 ) + " times the error" );
   // D352, D399: all of them have the shape in common. One that they do not
   // clearly come off better with, all together, is not theirs, and better on
   // a few by chance
   if ( !(out.tests.sure >= o.sure) )
   {
      // (D468) what MLRFitFaintStack() compares the stacked ones with
      out.tried = entry;
      return No( "Other edges were fitted, but the reflections do not clearly come off better with them." );
   }
   // what was set by hand on them stays on top (said in the text)
   const own = (a0.reflections || {})[pattern.sourceId] || {};
   out.byHand = entry.orders.filter( q =>
   {
      const e = own[((lattice.surface === 2) ? "2:" : "") + q];
      return e !== undefined && [ "amount", "slope", "shape", "nudge", "edges", "holeSize" ].some( g =>
         MLR_REFLECTION_GROUPS[g].some( k => e[k] !== undefined ) && (e.by === undefined || e.by[g] !== "suggested") );
   } ).length;
   out.found = true;
   out.stack = entry;
   // D323: what another image of this telescope can use
   if ( z.hole > 0 && fit.sigma.hole < T.known )
      out.telescope = { hole: z.hole/z.outer, sigma: fit.sigma.hole/z.outer, x: z.holeX/z.outer, y: z.holeY/z.outer,
                        vanes: (angles.length > 0 && z.depth > 3*fit.sigma.depth) ? { angles: Array.from( angles ), width: z.vane/z.outer, depth: z.depth } : null,
                        ghosts: [], star: { x: item.star.x, y: item.star.y } };
   // D319: the reflections around the star, over the pattern as it is drawn now
   if ( o.centre && images !== null && lattice.surface !== 2 && a0.ghostAmount > 0 )
   {
      const source = (result.sources || []).find( q => q.id === pattern.sourceId );
      const at = MLREdgesStar( source, item.star );
      const wide = Math.sqrt( lattice.s*lattice.K/(2*((bin > 0) ? bin : 1.41)) );
      // the size the edges have (a first fit on nebula may be off by 8 %, Ha);
      // light that falls straight in draws a little smaller. D355 (design
      // 7.67): and the pattern's middle where the edges have it
      const radius = R*z.outer/MLR_EDGES_SLANT;
      const drawnNow = MLRApplyStack( a0, out, result );
      out.centre = MLREdgesAround( images, result, drawnNow, ref, at, {
         placed: (exposures === null) ? null :
            { list: MLREdgesPlaced( maps, drawnNow, key, ref, scene, start, exposures ).planes, usable: scene.usable, width: maps.width, height: maps.height, factor: maps.factor,
              edge: z.outerEdge/z.outer, holeEdge: (z.hole > 0) ? z.holeEdge/z.outer : 0, copies: entry.copies.map( ( c, k ) => [ c[0], c[1], exposures.places[k][2] ] ) },
         radius, fringe: (z.fringe > 0) ? Math.min( wide, z.fringe*R/MLR_GHOSTS.scale ) : wide,
         toward: [ (item.star.x - at.x + (z.centreX - shared.centre[0])*R)/radius, (item.star.y - at.y + (z.centreY - shared.centre[1])*R)/radius ],
         angles, hole: (z.hole > 0) ? z.hole/z.outer : 0,
         holeAt: (z.hole > 0) ? [ z.holeX/z.outer, z.holeY/z.outer ] : [ 0, 0 ],
         vanes: (angles.length > 0) ? { width: z.vane/z.outer, depth: z.depth } : null, seeds: MLREdgesSeeds( source ),
         copies: (entry.copies.length > 1) ? entry.copies : null }, MLROption( options, "known", null ) || ((other !== null) ? other.ghosts : []), Log );
      if ( out.centre !== null && out.centre.ghosts !== null )
         Object.assign( entry.edges, { around: out.centre.around, ghosts: out.centre.ghosts } );
      if ( out.telescope !== null && out.centre !== null )
         out.telescope.ghosts = out.centre.rows.filter( q => !q.weak ).map( q => q.R );
   }
   return out;
}

/*
 * D466 (design 7.109): the edges of stacked reflections that are too faint for
 * MLRFitStack(): starts, the entries it refused for too small a gain (its
 * result's starts; D468: with what MLREdgesFindPlaces() sees in the single
 * donut). One donut is fitted, then as many as each start has from its places,
 * and the start that comes off best is taken when its donuts
 *
 *    show the parts of the reflections that they were not fitted to, in their
 *    fine structure, better than the fitted single donut does, by so many times
 *    the error as any new edges have to (MLR_EDGES_OPTIONS.sure);
 *    and gain clearly more than the same places turned about their middle;
 *    and are still apart, with light in each.
 *
 * D468 (design 7.111): where the stacking log has two camera orientations, and
 * their shares can be these donuts', the pattern is known to be in the image
 * twice, and only the places are asked: they must do no clearly worse than one
 * donut, and better than the same places turned by as many times the error.
 *
 * Where the light of the single donut had to be measured on wider structures
 * (D465), that of the stacked ones is too: it is the same image. options: as
 * MLRFitEdges()'s; stacking: the image's log, or null (MLRFitStack()'s).
 *
 * Returns MLRFitEdges()'s result of the stacked donuts, log as MLRFitStack()'s,
 * with found false and a reason when they are not taken.
 */
function MLRFitFaintStack( maps, result, adjust, starts, options )
{
   const Log = MLROption( options, "log", null ) || (() => {});
   const a0 = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const key = MLROption( options, "key", null );
   const bare = MLRAdjustSetStack( a0, key, null );
   const pattern = MLRStackPatterns( result, bare ).find( p => p.key === key );
   const one = MLRFitEdges( maps, result, bare, Object.assign( {}, options, { findPlaces: true } ) );
   // D468 (design 7.111): one donut that does not clearly come off better than
   // the pattern as it is drawn is still what the stacked ones have to beat
   const rival = one.found ? one.stack : one.tried;
   if ( rival === undefined )
      return one;
   const stacking = MLROption( options, "stacking", null );
   const o = MLR_EDGES_OPTIONS;
   const R = pattern.lattice.discRadius;
   // D472 (design 7.114): the edges of one donut drawn over several places are
   // as soft as the places lie apart; a fit that starts from them, and is held
   // near them, does not find the sharp ones. The soft ones are tried too where
   // the sharp start does not clearly do better than one donut
   const Sharp = s => Object.assign( {}, s, { outer: [ s.outer[0], Math.min( o.placeEdge, s.outer[1] ) ] } );
   const list = starts.slice();
   const base = (starts.length > 0) ? starts[0] : Object.assign( {}, rival, { edges: undefined } );
   const Near = ( p, q ) => p.length === q.length && [ [ 0, 1 ], [ 1, 0 ] ].some( at => at.every( ( k, i ) =>
      Math.hypot( p[i][0] - q[k][0], p[i][1] - q[k][1] ) < o.placeNear*R && Math.abs( p[i][2] - q[k][2] ) < o.placeShare ) );
   // what the single donut shows, where no start is near it
   for ( const copies of (one.places || []).slice( 0, 1 ) )
      if ( !list.some( s => Near( s.copies, copies ) ) )
         list.push( Object.assign( {}, base, { copies: copies.map( c => c.slice() ) } ) );
   let best = null;
   for ( const start of list.map( Sharp ).concat( list.filter( s => s.outer[1] > o.placeEdge ) ) )
   {
      if ( start.outer[1] > o.placeEdge && best.found && best.tests.places.sure >= o.sure )
         break;
      const two = MLRFitEdges( maps, result, MLRAdjustSetStack( bare, key, start ),
                               Object.assign( {}, options, { against: rival, lightWide: one.tests.smooth !== undefined } ) );
      const places = two.tests.places;
      if ( places !== undefined )
      {
         const copies = (two.found ? two.stack : two.tried).copies;
         const least = MLRStackLeast( copies );
         const log = MLRStackAgainstLog( { copies }, stacking );
         Object.assign( two.tests, { gain: places.gain, share: least.share, separation: least.separation } );
         const No = text =>
         {
            two.found = false;
            two.stack = null;
            two.reason = text;
         };
         if ( two.found )
         {
            two.log = log;
            const known = log !== null && log.off <= o.placeShare && places.sure >= -o.placeWorse && places.apart >= o.sure;
            if ( !(places.sure >= o.sure) && !known )
               No( "One place fits as well as " + copies.length + ": the edges do not clearly come off better with them." );
            else if ( !(least.share >= MLR_STACK_OPTIONS.minShare && least.separation >= MLR_STACK_OPTIONS.minSeparation*R) )
               No( "One place fits: the places found are too close together or one of them holds almost no light." );
            else if ( places.turned.some( v => !(v < MLR_STACK_OPTIONS.nullShare*places.gain) ) )
               No( "The same places turned about their middle fit nearly as well: this is not the pattern." );
         }
         Log( copies.length + " places from " + start.copies.map( c => "(" + c[0].toFixed( 0 ) + ", " + c[1].toFixed( 0 ) + ")" ).join( " " ) + ", edges of " + start.outer[1].toFixed( 2 ) + ": " +
              copies.map( c => "(" + c[0].toFixed( 0 ) + ", " + c[1].toFixed( 0 ) + ") " + c[2].toFixed( 2 ) ).join( "; " ) + ", " +
              places.sure.toFixed( 1 ) + " times the error" + ((log !== null) ? "; off the log's shares by " + log.off.toFixed( 2 ) : "") + ": " + (two.found ? "taken" : two.reason) );
      }
      const Better = ( p, q ) => (p.found !== q.found) ? p.found : ((p.tests.places !== undefined) ? p.tests.places.gain : -Infinity) > ((q.tests.places !== undefined) ? q.tests.places.gain : -Infinity);
      if ( best === null || Better( two, best ) )
         best = two;
   }
   return best;
}

#endif   // __MLREdges_js

// ----------------------------------------------------------------------------
// EOF MLREdges.js - Released 2027-01-01
