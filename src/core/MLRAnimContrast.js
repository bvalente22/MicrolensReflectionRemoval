// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAnimContrast.js - Released 2027-01-01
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
 * MLR Compare, the contrast of its frames (design section 15.5, D446): the
 * preview's contrast of the main script (MLRContrast.js) for open images, of which
 * nothing is known but what they show.
 *
 *    field = MLRAnimContrastField( images, options )
 *
 * What has to be the same in frames that show the same picture is measured once,
 * for all of them: on the image that has the least light (the corrected one),
 * with the places where the images differ counting little (there the correction
 * was made). So the frames differ by the correction alone. The size of the
 * reflections and the star are given where a corrected image says them (its MLR:
 * properties), and else found here, in what the images differ by.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRAnimContrast_js
#define __MLRAnimContrast_js

#include "MLRContrast.js"
#include "MLRDisplay.js"

#define MLR_ANIM_DIFFERS         0.2    // less than this, in units of the grain, is no difference (images kept in 16 bits)
#define MLR_ANIM_CELLS           150    // the difference is looked at in so many cells over the longer side
#define MLR_ANIM_SPOT_SHARE      0.15   // a cell with this share of the strong light belongs to a reflection
#define MLR_ANIM_SPOT_ROUND      0.7    // the least ratio of a round spot's sides
#define MLR_ANIM_SPOT_LEAST      0.25   // a spot of less than this share of the largest one's cells is a part of one
#define MLR_ANIM_SPOT_MOST       0.25   // and one wider than this share of the longer side is several, touching
#define MLR_ANIM_RADIUS_PART     20     // without a spot: the longer side over this
#define MLR_ANIM_STAR_PART       80     // the star is looked for with a window of this part of the longer side
#define MLR_ANIM_STAR_SIGMAS     10     // and is this many times the image's own spread above it,
#define MLR_ANIM_STAR_FALL       0.5    // with this share of its light gone four windows further out (a nebula is wide)

/*
 * What the same picture differs by in several images: images: per image its
 * planes; noise: the grain per channel. Returns { corrected (the number of the
 * image with the least light), pattern (per channel, the most minus the least
 * of them at every sample) }.
 */
function MLRAnimDifference( images, noise )
{
   const light = images.map( () => 0 );
   const pattern = images[0].map( ( first, c ) =>
   {
      const low = Float32Array.from( first );
      const high = Float32Array.from( first );
      images.forEach( ( planes, k ) =>
      {
         const p = planes[c];
         let sum = 0;
         for ( let q = 0; q < p.length; ++q )
         {
            const v = p[q];
            sum += v - first[q];
            if ( v < low[q] )
               low[q] = v;
            if ( v > high[q] )
               high[q] = v;
         }
         light[k] += sum;
      } );
      const least = MLR_ANIM_DIFFERS*noise[c];
      return high.map( ( v, q ) => (v - low[q] > least) ? v - low[q] : 0 );
   } );
   return { corrected: light.indexOf( Math.min( ...light ) ), pattern };
}

/*
 * The radius of the reflections (samples) in what images differ by: the usual
 * size of its round spots; 0 where there is none, as where all touch.
 */
function MLRAnimSpotRadius( pattern, width, height )
{
   const side = Math.max( width, height );
   const f = Math.max( 1, Math.round( side/MLR_ANIM_CELLS ) );
   const w = Math.floor( width/f );
   const h = Math.floor( height/f );
   const cells = new Float64Array( w*h );
   for ( const p of pattern )
      for ( let y = 0; y < h*f; ++y )
         for ( let x = 0, r = Math.floor( y/f )*w; x < w*f; ++x )
            cells[r + Math.floor( x/f )] += p[y*width + x];
   const top = MLRDisplayPositiveQuantile( cells, 0.9 );
   if ( !(top > 0) )
      return 0;
   const open = Uint8Array.from( cells, v => (v > MLR_ANIM_SPOT_SHARE*top) ? 1 : 0 );
   const spots = [];
   for ( let s = 0; s < open.length; ++s )
   {
      if ( open[s] === 0 )
         continue;
      const spot = { n: 0, x0: w, x1: -1, y0: h, y1: -1 };
      const todo = [ s ];
      open[s] = 0;
      while ( todo.length > 0 )
      {
         const q = todo.pop();
         const x = q % w;
         const y = Math.floor( q/w );
         ++spot.n;
         spot.x0 = Math.min( spot.x0, x );
         spot.x1 = Math.max( spot.x1, x );
         spot.y0 = Math.min( spot.y0, y );
         spot.y1 = Math.max( spot.y1, y );
         for ( const [ i, j ] of [ [ x - 1, y ], [ x + 1, y ], [ x, y - 1 ], [ x, y + 1 ] ] )
            if ( i >= 0 && i < w && j >= 0 && j < h && open[j*w + i] === 1 )
            {
               open[j*w + i] = 0;
               todo.push( j*w + i );
            }
      }
      const a = spot.x1 - spot.x0 + 1;
      const b = spot.y1 - spot.y0 + 1;
      // (one that the frame cuts says nothing)
      if ( spot.x0 > 0 && spot.y0 > 0 && spot.x1 < w - 1 && spot.y1 < h - 1 && Math.min( a, b ) >= MLR_ANIM_SPOT_ROUND*Math.max( a, b ) &&
           f*(a + b)/2 <= MLR_ANIM_SPOT_MOST*side )
         spots.push( { n: spot.n, radius: f*(a + b)/4 } );
   }
   const most = spots.reduce( ( m, s ) => Math.max( m, s.n ), 0 );
   const usual = spots.filter( s => s.n >= MLR_ANIM_SPOT_LEAST*most ).map( s => s.radius );
   return MLRContrastMedian( Float64Array.from( usual ), usual.length );
}

/*
 * The place (samples) of the brightest star of an image: where a window holds
 * the most light; null where nothing stands out.
 */
function MLRAnimBrightest( planes, width, height )
{
   const r = Math.max( 1, Math.round( Math.max( width, height )/MLR_ANIM_STAR_PART ) );
   if ( width < 2*r + 1 || height < 2*r + 1 )
      return null;
   const all = new Float64Array( width*height );
   for ( const p of planes )
      for ( let q = 0; q < all.length; ++q )
         all[q] += p[q];
   const own = MLRDisplayMedianSigma( Float32Array.from( all ), all.length );
   MLRContrastSums( all, new Float64Array( all.length ), width, height, r );
   let best = -1;
   for ( let y = r; y < height - r; ++y )
      for ( let q = y*width + r; q < y*width + width - r; ++q )
         if ( best < 0 || all[q] > all[best] )
            best = q;
   const x = best % width;
   const y = Math.floor( best/width );
   const Over = q => all[q]/((2*r + 1)*(2*r + 1)) - own.med;
   const around = [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ] ].filter( ( [ i, j ] ) => x + 5*r*i >= 0 && x + 5*r*i < width && y + 5*r*j >= 0 && y + 5*r*j < height );
   const far = around.map( ( [ i, j ] ) => Over( (y + 4*r*j)*width + x + 4*r*i ) );
   return (Over( best ) > MLR_ANIM_STAR_SIGMAS*own.sigma && Math.min( ...far ) < (1 - MLR_ANIM_STAR_FALL)*Over( best )) ? { x, y } : null;
}

/*
 * The fixed part of the contrast (MLRContrastField()) for images that show the
 * same picture: images: per image its planes, all on one grid; options: { width,
 * height, scale (the grid), noise (per channel, of the images at full size),
 * known ({ radius, centres } in image px, or null), starless (null, or { of: the
 * number of an image, planes: that one's without its stars }: the frames are
 * without theirs) }.
 */
function MLRAnimContrastField( images, options )
{
   const o = options;
   const d = MLRAnimDifference( images, o.noise );
   const last = images[d.corrected];
   let radius = 0;
   let centres = [];
   if ( o.known !== null )
      ( { radius, centres } = o.known );
   else
   {
      radius = o.scale*MLRAnimSpotRadius( d.pattern, o.width, o.height );
      const star = MLRAnimBrightest( last, o.width, o.height );
      if ( star !== null )
         centres = [ { x: (star.x + 0.5)*o.scale - 0.5, y: (star.y + 0.5)*o.scale - 0.5 } ];
   }
   const s = o.starless;
   // without its stars, the corrected image is an image without its stars less what was corrected
   const reference = (s === null) ? last : ((s.of === d.corrected) ? s.planes :
                     s.planes.map( ( p, c ) => p.map( ( v, q ) => v - (images[s.of][c][q] - last[c][q]) ) ));
   return MLRContrastField( reference, d.pattern, { width: o.width, height: o.height, scale: o.scale, noise: o.noise, centres,
                                                    radius: (radius > 0) ? radius : o.scale*Math.max( o.width, o.height )/MLR_ANIM_RADIUS_PART } );
}

/*
 * A frame's planes as the contrast shows them, 0 ... 1: levels (per channel, of
 * MLRContrastLevels()) and field as above. correction: the planes are the
 * difference of two images, whose background is nothing: mid-grey is where they
 * are the same, in the same measure as in the images themselves.
 */
function MLRAnimContrastPlanes( planes, levels, field, tile, strength, correction )
{
   const none = correction ? new Float32Array( tile.width*tile.height ) : null;
   return planes.map( ( p, c ) => MLRContrastPlane( p, (none !== null) ? { level: none, gain: levels[c].gain } : levels[c], field, tile, strength ) );
}

#endif   // __MLRAnimContrast_js

// ----------------------------------------------------------------------------
// EOF MLRAnimContrast.js - Released 2027-01-01
// ----------------------------------------------------------------------------
