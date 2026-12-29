// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFloor.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.19
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The background floor of design section 7.27 (milestone M11e, revision
 * 8.13, D117 to D127): an area of clean sky drawn by the user sets a floor
 * per channel, its median plus offset times its noise (1.4826 x MAD). Where
 * the corrected image's smooth level S lies below the floor, the shortfall
 * D = max( 0, F - S ) is given back to the pixels the correction lowered,
 * never past their original value:
 *
 *    out = min( I, out_7.9 + d )    where C > 0, outside rCore
 *
 * with d the map D read bilinearly between the cell centres. The grain is
 * kept: the smooth level is lifted, not each pixel.
 *
 *    grid  = MLRFloorNewGrid( width, height, g )         cells of g px (16)
 *            MLRFloorGridMeans( grid, channels )         B: the block means
 *            MLRFloorGridLayers( grid, plan )            the layers at scale g
 *            MLRFloorGridAfter( grid, plan, options )    A (the After of 7.9 on
 *                                                        the grid) and S
 *            MLRFloorGridBackground( grid )              Bg (Follow the
 *                                                        background)
 *    stats = MLRFloorAreaStats( channels, w, h, area )   median, noise, stars
 *    F     = MLRFloorLevels( grid, stats, offset, follow )   a level per cell
 *    map   = MLRFloorMap( grid, F )                      D, and the shares
 *    d     = MLRFloorLift( map, c, x, y )                the lift at a pixel
 *    r     = MLRFloorPrepare( plan, channels, w, h, floor, options )
 *                                                        all of it: { map,
 *                                                        report }
 *
 * Follow the background (the owner, 2026-12-02; question 46): the floor at a
 * cell is the area's value plus the difference between the local background
 * there and at the area. The local background is the corrected image
 * without the floor (A) on the floor's grid: medians of 64 px blocks, then
 * the median over 5 x 5 of them (320 px), read bilinearly at each cell. A
 * shadow wider than about 160 px is taken for background and stays.
 *
 * D127 (the door left open for a floor per reflection): MLRFloorMap() takes
 * the floor as a level per cell and channel; the flat floor fills it with
 * one value, so the easing never assumes a constant.
 *
 * M11f (revision 8.14, D128 to D132): a floor per reflection. A reflection
 * may carry its own value v_r (MLRAdjust.reflections, field floor), added
 * to the level under it alone, in the area's noise:
 *
 *    F( q, c ) = median_c + ( offset + v( q, c ) ) sigmaA_c  [ + Follow ]
 *    v( q, c ) = ( k * N_c )( q )/( k * W_c )( q )   (0 where the denominator
 *                is not above 0), held within [ min( 0, min v_r ), max( 0,
 *                max v_r ) ]
 *    N_c       = sum v_r a_r own_r,c   over the reflections with a value
 *    W_c       = max( 0, aL ) L16_c + max( 0, aG ) G16_c
 *
 * own_r is the reflection alone on the grid (the layer functions with
 * option only), a_r its layer's amount (max( 0, aL ) or max( 0, aG )) and k
 * the kernel of S. Alone, a reflection has its value over its whole
 * footprint; where reflections overlap the values mix by each one's share
 * of the light removed, with no seam. With no value the levels are M11e's,
 * bit for bit.
 *
 *    list  = MLRFloorReflections( plan )                the values set
 *    r     = MLRFloorFindReflection( plan, id, key )    one reflection
 *    own   = MLRFloorOwn( plan, grid, r )                it alone on the grid
 *    v     = MLRFloorOffsets( grid, plan, list, owns )  v per cell, or null
 *    share = MLRFloorReflectionShare( grid, map, plan, r, own )
 *                                                        of its removed light,
 *                                                        what the floor
 *                                                        leaves in
 *
 * The builders call MLRCorrectionLayers() and MLRComposeCorrection() of
 * MLRRemoval.js, which includes this file; the composition reads the map
 * (its option floor) and calls nothing here.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRFloor_js
#define __MLRFloor_js

#include "MLRNumerics.js"
#include "MLRRenderer.js"
#include "MLRDisplay.js"

#define MLR_FLOOR_GRID            16       // floorGrid: cells of 16 px fixed to the image's origin (D118)
#define MLR_FLOOR_MIN_PIXELS      2304     // an area under 48 x 48 px is refused (D121)
#define MLR_FLOOR_SMALL_PIXELS    16384    // under 128 x 128 px: "small"
#define MLR_FLOOR_MAX_SAMPLES     65536    // the area's statistics from at most 65,536 pixels on a regular lattice
#define MLR_FLOOR_STAR_SIGMA      5        // a pixel above median + 5 sigma is a star ...
#define MLR_FLOOR_STAR_SHARE      0.01     // ... and more than 1 % of them is "stars"
#define MLR_FLOOR_UNEVEN          0.10     // the area's own S scatters by more than 0.10 of its noise: "uneven"
#define MLR_FLOOR_UNEVEN_CELLS    16       // ... measured on at least 16 cells
#define MLR_FLOOR_UNEVEN_LEVEL    2.5      // the level proposed: 2.5 times that scatter, below 0
#define MLR_FLOOR_LEFT_IN_WARN    0.10     // more than 10 % of the removed light left in: "too high"
#define MLR_FLOOR_BACKGROUND_PX   64       // Follow: medians of 64 px blocks ...
#define MLR_FLOOR_BACKGROUND_SPAN 2        // ... then over 5 x 5 of them (320 px)
#define MLR_FLOOR_MEDIAN_ERROR    2.125    // the median's error in units of sigma/sqrt( N ): 1.25 x 1.7 (correlated pixels)

// ----------------------------------------------------------------------------
// The area
// ----------------------------------------------------------------------------

/*
 * The rectangle [ x0, y0, x1, y1 ) clipped to the image (integers, rounded
 * outward), or null when nothing of it is left.
 */
function MLRFloorClipArea( area, width, height )
{
   if ( area === null || area === undefined || area.length !== 4 )
      return null;
   const x0 = Math.max( 0, Math.floor( Math.min( area[0], area[2] ) ) );
   const y0 = Math.max( 0, Math.floor( Math.min( area[1], area[3] ) ) );
   const x1 = Math.min( width, Math.ceil( Math.max( area[0], area[2] ) ) );
   const y1 = Math.min( height, Math.ceil( Math.max( area[1], area[3] ) ) );
   if ( !(x1 > x0) || !(y1 > y0) )
      return null;
   return [ x0, y0, x1, y1 ];
}

/*
 * The statistics of an area of the image before correction (D121): per
 * channel the median and the noise sigmaA = 1.4826 x MAD from at most
 * 65,536 of its pixels on a regular lattice, and the share of them above
 * median + 5 sigmaA (stars).
 *
 * Returns { area (clipped, or null), pixels (inside the image), samples,
 * refused ("" | "outside" | "small"), channels: [ { median, sigma, stars } ],
 * stars (the largest share of any channel), small (under 16,384 px),
 * uncertainty (the median's error in units of the noise) }.
 */
function MLRFloorAreaStats( channels, width, height, area )
{
   const a = MLRFloorClipArea( area, width, height );
   const out = { area: a, pixels: 0, samples: 0, refused: "", channels: [], stars: 0, small: false, uncertainty: 0 };
   if ( a === null )
   {
      out.refused = "outside";
      return out;
   }
   const w = a[2] - a[0];
   const h = a[3] - a[1];
   out.pixels = w*h;
   if ( out.pixels < MLR_FLOOR_MIN_PIXELS )
   {
      out.refused = "small";
      return out;
   }
   let k = 1;
   while ( Math.ceil( w/k )*Math.ceil( h/k ) > MLR_FLOOR_MAX_SAMPLES )
      ++k;
   const nx = Math.ceil( w/k );
   const ny = Math.ceil( h/k );
   out.samples = nx*ny;
   for ( let c = 0; c < channels.length; ++c )
   {
      const ch = channels[c];
      const v = new Float64Array( nx*ny );
      let n = 0;
      for ( let j = 0; j < ny; ++j )
      {
         const row = (a[1] + j*k)*width + a[0];
         for ( let i = 0; i < nx; ++i )
            v[n++] = ch[row + i*k];
      }
      const median = MLRMedian( v );
      const sigma = MLR_MAD_TO_SIGMA*MLRMAD( v, median );
      let above = 0;
      const top = median + MLR_FLOOR_STAR_SIGMA*sigma;
      if ( sigma > 0 )
         for ( let q = 0; q < n; ++q )
            if ( v[q] > top )
               ++above;
      const stars = above/n;
      out.channels.push( { median, sigma, stars } );
      out.stars = Math.max( out.stars, stars );
   }
   out.small = out.pixels < MLR_FLOOR_SMALL_PIXELS;
   out.uncertainty = MLR_FLOOR_MEDIAN_ERROR/Math.sqrt( out.pixels );
   return out;
}

// ----------------------------------------------------------------------------
// The grid
// ----------------------------------------------------------------------------

/*
 * The floor's grid (D118): cells of g px fixed to the image's origin, cell
 * ( i, j ) = pixels [ g i, g i + g ) x [ g j, g j + g ) (border cells over
 * the pixels they have). Its parts are filled by the functions below and
 * may be kept between changes (the dialog's preview model does).
 */
function MLRFloorNewGrid( width, height, g )
{
   const f = (g > 0) ? Math.round( g ) : MLR_FLOOR_GRID;
   const GW = Math.ceil( width/f );
   const GH = Math.ceil( height/f );
   return { g: f, GW, GH, width, height, tile: MLRNewTile( 0, 0, GW, GH, f ), B: null, layers: null, A: null, S: null, Bg: null,
            Ws: null };
}

/*
 * B: the image's block means on the grid, one Float32Array per channel (the
 * preview's reduced grids use the same function).
 */
function MLRFloorGridMeans( grid, channels )
{
   grid.B = channels.map( ch => MLRDisplayBlockMeans( ch, grid.width, grid.height, grid.g ) );
   return grid.B;
}

/*
 * The two layers at amount 1 on the grid (MLRCorrectionLayers()).
 */
function MLRFloorGridLayers( grid, plan )
{
   MLRHeartbeat( "floor" );
   grid.layers = MLRCorrectionLayers( plan, grid.tile );
   return grid.layers;
}

/*
 * A: the After of design 7.9 on the grid, composed exactly as the preview
 * composes a reduced tile (the per-pixel floor of 7.9 included, this floor
 * not); S: A smoothed with [ 1 2 1 ]/4 each way. The background of Follow is
 * made again on demand. options: those of MLRComposeCorrection() (skyModels,
 * floorK, sigmaSky).
 */
function MLRFloorGridAfter( grid, plan, options )
{
   const o = Object.assign( {}, options || {} );
   delete o.floor;
   grid.A = MLRComposeCorrection( plan, grid.B, grid.layers, grid.tile, o ).out;
   grid.S = grid.A.map( a => MLRFloorSmooth( a, grid.GW, grid.GH ) );
   grid.Bg = null;
   // M11f: the smoothed weights follow the amounts
   grid.Ws = null;
   return grid;
}

/*
 * [ 1 2 1 ]/4 along each axis of a GW x GH grid, border cells repeated:
 * sigma 0.71 cells, 29 px at half height on a 16 px grid.
 */
function MLRFloorSmooth( a, GW, GH )
{
   const t = new Float32Array( GW*GH );
   const o = new Float32Array( GW*GH );
   for ( let j = 0; j < GH; ++j )
   {
      const row = j*GW;
      for ( let i = 0; i < GW; ++i )
      {
         const q = row + i;
         t[q] = 0.25*((i > 0) ? a[q - 1] : a[q]) + 0.5*a[q] + 0.25*((i < GW - 1) ? a[q + 1] : a[q]);
      }
   }
   for ( let j = 0; j < GH; ++j )
   {
      const row = j*GW;
      for ( let i = 0; i < GW; ++i )
      {
         const q = row + i;
         o[q] = 0.25*((j > 0) ? t[q - GW] : t[q]) + 0.5*t[q] + 0.25*((j < GH - 1) ? t[q + GW] : t[q]);
      }
   }
   return o;
}

/*
 * Follow the background (question 46): the local background of A per cell
 * and channel, kept on the grid (grid.Bg). The medians of round( 64/g )
 * cells square, then the median over 5 x 5 of those (320 px at g = 16),
 * read bilinearly between their centres and held beyond the outermost.
 */
function MLRFloorGridBackground( grid )
{
   if ( grid.Bg !== null && grid.Bg !== undefined )
      return grid.Bg;
   const GW = grid.GW;
   const GH = grid.GH;
   const sb = Math.max( 1, Math.round( MLR_FLOOR_BACKGROUND_PX/grid.g ) );
   const SW = Math.ceil( GW/sb );
   const SH = Math.ceil( GH/sb );
   const span = MLR_FLOOR_BACKGROUND_SPAN;
   const buffer = new Float64Array( Math.max( sb*sb, (2*span + 1)*(2*span + 1) ) );
   grid.Bg = grid.A.map( a =>
   {
      const blocks = new Float64Array( SW*SH );
      for ( let J = 0; J < SH; ++J )
         for ( let I = 0; I < SW; ++I )
         {
            let n = 0;
            for ( let j = J*sb; j < Math.min( GH, (J + 1)*sb ); ++j )
               for ( let i = I*sb; i < Math.min( GW, (I + 1)*sb ); ++i )
                  buffer[n++] = a[j*GW + i];
            blocks[J*SW + I] = MLRMedianInPlace( buffer.subarray( 0, n ) );
         }
      const wide = new Float64Array( SW*SH );
      for ( let J = 0; J < SH; ++J )
         for ( let I = 0; I < SW; ++I )
         {
            let n = 0;
            for ( let jj = Math.max( 0, J - span ); jj <= Math.min( SH - 1, J + span ); ++jj )
               for ( let ii = Math.max( 0, I - span ); ii <= Math.min( SW - 1, I + span ); ++ii )
                  buffer[n++] = blocks[jj*SW + ii];
            wide[J*SW + I] = MLRMedianInPlace( buffer.subarray( 0, n ) );
         }
      const bg = new Float32Array( GW*GH );
      for ( let j = 0; j < GH; ++j )
      {
         const gy = Math.min( Math.max( (j + 0.5)/sb - 0.5, 0 ), SH - 1 );
         const J0 = Math.floor( gy );
         const J1 = Math.min( J0 + 1, SH - 1 );
         const fy = gy - J0;
         for ( let i = 0; i < GW; ++i )
         {
            const gx = Math.min( Math.max( (i + 0.5)/sb - 0.5, 0 ), SW - 1 );
            const I0 = Math.floor( gx );
            const I1 = Math.min( I0 + 1, SW - 1 );
            const fx = gx - I0;
            bg[j*GW + i] = (1 - fy)*((1 - fx)*wide[J0*SW + I0] + fx*wide[J0*SW + I1]) +
                           fy*((1 - fx)*wide[J1*SW + I0] + fx*wide[J1*SW + I1]);
         }
      }
      return bg;
   } );
   return grid.Bg;
}

/*
 * The cells of the grid whose centres lie in an area [ x0, y0, x1, y1 )
 * (image pixels): [ q ].
 */
function MLRFloorAreaCells( grid, area )
{
   const out = [];
   if ( area === null || area === undefined )
      return out;
   const g = grid.g;
   for ( let j = 0; j < grid.GH; ++j )
   {
      const y = (j + 0.5)*g;
      if ( y < area[1] || y >= area[3] )
         continue;
      for ( let i = 0; i < grid.GW; ++i )
      {
         const x = (i + 0.5)*g;
         if ( x >= area[0] && x < area[2] )
            out.push( j*grid.GW + i );
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// The floor and its map
// ----------------------------------------------------------------------------

/*
 * The floor as a level per cell and channel (D119; D127): F_c = median_c +
 * offset x sigmaA_c, the same in every cell (flat), or with follow that
 * value plus Bg_c( cell ) - Bg_c( area ), Bg_c( area ) the median of Bg_c
 * over the area's cells (Follow the background). M11f (D129): offsets,
 * MLRFloorOffsets() or null, adds v( q, c ) to offset in each cell; null
 * runs the statements of M11e.
 *
 * Returns { F: [ Float64Array per channel ], value: [ the floor at the area
 * per channel ], background: [ Bg at the area per channel ] | null, follow }.
 */
function MLRFloorLevels( grid, stats, offset, follow, offsets )
{
   if ( offsets !== null && offsets !== undefined )
      return MLRFloorLevelsWithOffsets( grid, stats, offset, follow, offsets );
   const n = grid.GW*grid.GH;
   const F = [];
   const value = [];
   let background = null;
   const cells = follow ? MLRFloorAreaCells( grid, stats.area ) : [];
   const Bg = follow ? MLRFloorGridBackground( grid ) : null;
   if ( follow )
      background = [];
   for ( let c = 0; c < stats.channels.length; ++c )
   {
      const s = stats.channels[c];
      const v = s.median + offset*s.sigma;
      value.push( v );
      const f = new Float64Array( n );
      if ( !follow || cells.length === 0 )
      {
         f.fill( v );
         if ( follow )
            background.push( NaN );
      }
      else
      {
         const b = Bg[c];
         const at = MLRMedian( cells.map( q => b[q] ) );
         background.push( at );
         for ( let q = 0; q < n; ++q )
            f[q] = v + (b[q] - at);
      }
      F.push( f );
   }
   return { F, value, background, follow: follow === true };
}

/*
 * M11f (D129): MLRFloorLevels() with each cell's offset v( q, c ) added to
 * offset: where v is 0 the level is M11e's bit for bit.
 */
function MLRFloorLevelsWithOffsets( grid, stats, offset, follow, offsets )
{
   const n = grid.GW*grid.GH;
   const F = [];
   const value = [];
   let background = null;
   const cells = follow ? MLRFloorAreaCells( grid, stats.area ) : [];
   const Bg = follow ? MLRFloorGridBackground( grid ) : null;
   if ( follow )
      background = [];
   for ( let c = 0; c < stats.channels.length; ++c )
   {
      const s = stats.channels[c];
      value.push( s.median + offset*s.sigma );
      const v = offsets[c];
      const f = new Float64Array( n );
      if ( !follow || cells.length === 0 )
      {
         for ( let q = 0; q < n; ++q )
            f[q] = s.median + (offset + v[q])*s.sigma;
         if ( follow )
            background.push( NaN );
      }
      else
      {
         const b = Bg[c];
         const at = MLRMedian( cells.map( q => b[q] ) );
         background.push( at );
         for ( let q = 0; q < n; ++q )
            f[q] = s.median + (offset + v[q])*s.sigma + (b[q] - at);
      }
      F.push( f );
   }
   return { F, value, background, follow: follow === true };
}

// ----------------------------------------------------------------------------
// A floor per reflection (M11f; design 7.27, D128 to D132)
// ----------------------------------------------------------------------------

/*
 * The reflections of a plan that have their own floor value, in the plan's
 * order: [ { kind: "disc", item (index in plan.items), order ("m,n"),
 * sourceId, key (the adjust's: "m,n" or "2:m,n"), v } | { kind: "ghost",
 * ghost (index in plan.ghosts), sourceId, key ("G<R>"), v } ].
 */
function MLRFloorReflections( plan )
{
   const out = [];
   if ( plan === null || plan === undefined )
      return out;
   for ( let k = 0; k < plan.items.length; ++k )
   {
      const item = plan.items[k];
      if ( item.reflections === null || item.reflections === undefined )
         continue;
      const prefix = (item.lattice.surface === 2) ? "2:" : "";
      for ( const order of Object.keys( item.reflections ) )
      {
         const v = item.reflections[order].floor;
         if ( v !== undefined && v !== 0 )
            out.push( { kind: "disc", item: k, order, sourceId: item.lattice.sourceId, key: prefix + order, v } );
      }
   }
   const ghosts = plan.ghosts || [];
   for ( let i = 0; i < ghosts.length; ++i )
      if ( ghosts[i].floor !== undefined && ghosts[i].floor !== 0 )
         out.push( { kind: "ghost", ghost: i, sourceId: ghosts[i].sourceId, key: MLRAdjustGhostKey( ghosts[i].ghost ),
                     v: ghosts[i].floor } );
   return out;
}

/*
 * The reflection of a plan that an adjust names by source and key (a ghost
 * within max( 2 px, 2 % ) of its radius, as MLRAdjustReflection() matches
 * it), described as MLRFloorReflections() describes one (v 0 without a
 * value); null when the plan draws no such order or ghost.
 */
function MLRFloorFindReflection( plan, sourceId, key )
{
   if ( plan === null || plan === undefined || typeof key !== "string" )
      return null;
   if ( key.charAt( 0 ) === "G" )
   {
      const R = Number( key.slice( 1 ) );
      const ghosts = plan.ghosts || [];
      for ( let i = 0; i < ghosts.length; ++i )
      {
         const g = ghosts[i];
         const own = MLRAdjustGhostKey( g.ghost );
         if ( g.sourceId === sourceId && Math.abs( Number( own.slice( 1 ) ) - R ) <= Math.max( 2, 0.02*R ) )
            return { kind: "ghost", ghost: i, sourceId, key: own, v: (g.floor !== undefined) ? g.floor : 0 };
      }
      return null;
   }
   const second = key.indexOf( "2:" ) === 0;
   const order = second ? key.slice( 2 ) : key;
   for ( let k = 0; k < plan.items.length; ++k )
   {
      const item = plan.items[k];
      if ( item.lattice.sourceId !== sourceId || (item.lattice.surface === 2) !== second )
         continue;
      if ( !item.classes.some( cl => cl.orders.some( o => o[0] + "," + o[1] === order ) ) )
         continue;
      const t = (item.reflections !== null && item.reflections !== undefined) ? item.reflections[order] : undefined;
      return { kind: "disc", item: k, order, sourceId, key, v: (t !== undefined) ? t.floor : 0 };
   }
   return null;
}

/*
 * One reflection alone on the floor's grid (D130): its term of the lattice
 * or the ghost layer at layer amount 1 (every copy, its own amount, slope,
 * shape and nudge), drawn by the layer functions with option only, kept
 * over its bounding box. Returns { kind, i0, j0, i1, j1, w: [ Float32Array
 * per channel over the box, row by row ] }; i1 < i0 when it draws nothing.
 */
function MLRFloorOwn( plan, grid, reflection )
{
   MLRHeartbeat( "floor" );
   const GW = grid.GW;
   const GH = grid.GH;
   const ghost = reflection.kind === "ghost";
   const only = ghost ? { kind: "ghost", ghost: reflection.ghost } : { kind: "disc", item: reflection.item, order: reflection.order };
   const layer = ghost ? MLRRenderGhostLayer( plan, grid.tile, { only } ) : MLRRenderLatticeLayer( plan, grid.tile, { only } );
   let i0 = GW;
   let i1 = -1;
   let j0 = GH;
   let j1 = -1;
   if ( layer !== null )
      for ( const a of layer )
         for ( let j = 0; j < GH; ++j )
         {
            const row = j*GW;
            for ( let i = 0; i < GW; ++i )
               if ( a[row + i] !== 0 )
               {
                  if ( i < i0 )
                     i0 = i;
                  if ( i > i1 )
                     i1 = i;
                  if ( j < j0 )
                     j0 = j;
                  if ( j > j1 )
                     j1 = j;
               }
         }
   const w = [];
   for ( let c = 0; c < plan.channelCount; ++c )
   {
      if ( i1 < i0 || layer === null )
      {
         w.push( new Float32Array( 0 ) );
         continue;
      }
      const bw = i1 - i0 + 1;
      const box = new Float32Array( bw*(j1 - j0 + 1) );
      for ( let j = j0; j <= j1; ++j )
         box.set( layer[c].subarray( j*GW + i0, j*GW + i1 + 1 ), (j - j0)*bw );
      w.push( box );
   }
   return { kind: reflection.kind, i0, j0, i1, j1, w };
}

/*
 * D129: the denominator of the shares, k * W_c with W_c = max( 0, aL )
 * L16_c + max( 0, aG ) G16_c, from the floor grid's layers; kept on the
 * grid (grid.Ws) until its After is made again (an amount changed).
 */
function MLRFloorGridWeights( grid, plan )
{
   if ( grid.Ws !== null && grid.Ws !== undefined )
      return grid.Ws;
   const aL = Math.max( 0, plan.latticeAmount );
   const aG = Math.max( 0, plan.ghostAmount );
   const n = grid.GW*grid.GH;
   grid.Ws = grid.layers.lattice.map( ( L, c ) =>
   {
      const G = (grid.layers.ghost !== null) ? grid.layers.ghost[c] : null;
      const w = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
         w[q] = aL*L[q] + ((G !== null) ? aG*G[q] : 0);
      return MLRFloorSmooth( w, grid.GW, grid.GH );
   } );
   return grid.Ws;
}

/*
 * D129: the offset v( q, c ) of every cell and channel (see the file
 * header), or null when no reflection has a value. reflections:
 * MLRFloorReflections( plan ); owns: their MLRFloorOwn(), in the same order.
 * Returns [ Float64Array per channel ] | null.
 */
function MLRFloorOffsets( grid, plan, reflections, owns )
{
   if ( reflections === null || reflections === undefined || reflections.length === 0 )
      return null;
   const GW = grid.GW;
   const n = GW*grid.GH;
   const Ws = MLRFloorGridWeights( grid, plan );
   const aL = Math.max( 0, plan.latticeAmount );
   const aG = Math.max( 0, plan.ghostAmount );
   let lo = 0;
   let hi = 0;
   for ( const r of reflections )
   {
      lo = Math.min( lo, r.v );
      hi = Math.max( hi, r.v );
   }
   const out = [];
   for ( let c = 0; c < Ws.length; ++c )
   {
      const N = new Float64Array( n );
      for ( let k = 0; k < reflections.length; ++k )
      {
         const own = owns[k];
         const a = (reflections[k].kind === "ghost") ? aG : aL;
         if ( !(a > 0) || own.i1 < own.i0 )
            continue;
         const f = reflections[k].v*a;
         const w = own.w[c];
         const bw = own.i1 - own.i0 + 1;
         for ( let j = own.j0; j <= own.j1; ++j )
         {
            const row = j*GW + own.i0;
            const at = (j - own.j0)*bw;
            for ( let i = 0; i < bw; ++i )
               N[row + i] += f*w[at + i];
         }
      }
      const Ns = MLRFloorSmooth( N, GW, grid.GH );
      const W = Ws[c];
      const v = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         const d = W[q];
         if ( !(d > 0) )
            continue;
         const x = Ns[q]/d;
         v[q] = (x < lo) ? lo : ((x > hi) ? hi : x);
      }
      out.push( v );
   }
   return out;
}

/*
 * D131: of the light a reflection removes, the share the floor leaves in:
 * sum min( D, B16 - A16 ) s over sum ( B16 - A16 ) s, s = w/W (its part of
 * the correction at the cell, unsmoothed), every channel summed, over its
 * box. 0 when it removes nothing; with map null, 0.
 */
function MLRFloorReflectionShare( grid, map, plan, reflection, own )
{
   if ( own === null || own === undefined || own.i1 < own.i0 || grid.A === null || grid.B === null )
      return 0;
   const aL = Math.max( 0, plan.latticeAmount );
   const aG = Math.max( 0, plan.ghostAmount );
   const a = (reflection.kind === "ghost") ? aG : aL;
   if ( !(a > 0) )
      return 0;
   const GW = grid.GW;
   const bw = own.i1 - own.i0 + 1;
   let removed = 0;
   let back = 0;
   for ( let c = 0; c < grid.A.length; ++c )
   {
      const L = grid.layers.lattice[c];
      const G = (grid.layers.ghost !== null) ? grid.layers.ghost[c] : null;
      const D = (map !== null && map !== undefined) ? map.D[c] : null;
      const w = own.w[c];
      for ( let j = own.j0; j <= own.j1; ++j )
         for ( let i = 0; i < bw; ++i )
         {
            const q = j*GW + own.i0 + i;
            const rem = grid.B[c][q] - grid.A[c][q];
            if ( !(rem > 0) )
               continue;
            const total = aL*L[q] + ((G !== null) ? aG*G[q] : 0);
            if ( !(total > 0) )
               continue;
            const s = Math.min( 1, Math.max( 0, a*w[(j - own.j0)*bw + i]/total ) );
            removed += rem*s;
            if ( D !== null )
               back += Math.min( D[q], rem )*s;
         }
   }
   return (removed > 0) ? back/removed : 0;
}

/*
 * The map of the lift (D117, D122): D = max( 0, F - S ) per cell and
 * channel, F given as a level per cell and channel (an array of
 * Float64Arrays or of numbers, one per channel: a number fills the grid).
 * The shares from the grid (D121): of the cells the correction lowered
 * (B - A > 0), the share that the floor lifts, and the removed light it
 * gives back, sum min( D, B - A ) over sum ( B - A ), every channel summed.
 *
 * Returns { g, GW, GH, D: [ Float32Array ], F, lifted, leftIn, corrected }.
 */
function MLRFloorMap( grid, F )
{
   const n = grid.GW*grid.GH;
   const D = [];
   let corrected = 0;
   let liftedCells = 0;
   let removed = 0;
   let back = 0;
   for ( let c = 0; c < grid.S.length; ++c )
   {
      const S = grid.S[c];
      const level = F[c];
      const flat = typeof level === "number";
      const d = new Float32Array( n );
      for ( let q = 0; q < n; ++q )
      {
         const f = flat ? level : level[q];
         const v = f - S[q];
         d[q] = (v > 0) ? v : 0;
      }
      D.push( d );
      if ( grid.B !== null && grid.A !== null )
      {
         const B = grid.B[c];
         const A = grid.A[c];
         for ( let q = 0; q < n; ++q )
         {
            const rem = B[q] - A[q];
            if ( !(rem > 0) )
               continue;
            ++corrected;
            removed += rem;
            const l = Math.min( d[q], rem );
            if ( l > 0 )
            {
               ++liftedCells;
               back += l;
            }
         }
      }
   }
   return { g: grid.g, GW: grid.GW, GH: grid.GH, D, F, corrected, lifted: (corrected > 0) ? liftedCells/corrected : 0,
            leftIn: (removed > 0) ? back/removed : 0 };
}

/*
 * The lift at full-resolution core coordinates ( x, y ) (pixel centres at
 * integers; a reduced tile passes its sample's centre) in channel c: D read
 * bilinearly between the cell centres ( g i + (g - 1)/2, g j + (g - 1)/2 )
 * and held beyond the outermost, first between the two grid rows, then
 * between the two columns. MLRComposeCorrection() computes the same, in the
 * same order, with the row's values and the column terms kept.
 */
function MLRFloorLift( map, c, x, y )
{
   const D = map.D[c];
   const GW = map.GW;
   const GH = map.GH;
   const gy = Math.min( Math.max( (y + 0.5)/map.g - 0.5, 0 ), GH - 1 );
   const j0 = Math.floor( gy );
   const j1 = Math.min( j0 + 1, GH - 1 );
   const fy = gy - j0;
   const gx = Math.min( Math.max( (x + 0.5)/map.g - 0.5, 0 ), GW - 1 );
   const i0 = Math.floor( gx );
   const i1 = Math.min( i0 + 1, GW - 1 );
   const fx = gx - i0;
   const a = (1 - fy)*D[j0*GW + i0] + fy*D[j1*GW + i0];
   const b = (1 - fy)*D[j0*GW + i1] + fy*D[j1*GW + i1];
   return (1 - fx)*a + fx*b;
}

// ----------------------------------------------------------------------------
// Warnings and the read-out
// ----------------------------------------------------------------------------

/*
 * A number of the image's scale, three significant digits.
 */
function MLRFloorNumber( v )
{
   if ( !isFinite( v ) )
      return "-";
   if ( v === 0 )
      return "0";
   const a = Math.abs( v );
   return (a >= 1e-4 && a < 1e5) ? Number( v.toPrecision( 3 ) ).toString() : v.toExponential( 2 );
}

/*
 * A share as a percentage: one decimal under 10 %.
 */
function MLRFloorPercent( share )
{
   const p = 100*share;
   return ((p < 10) ? (Math.round( p*10 )/10).toString() : Math.round( p ).toString()) + " %";
}

/*
 * The checks of D121 on an area that was read: on a reflection (a cell of
 * the area that the correction changes at the controls as they are: its
 * After differs from its block mean, so the layers' far tails below the
 * image's precision do not count; or a source's core over it), stars,
 * uneven (its own S), small; and, with a map, too high. Returns [ { code,
 * text } ].
 */
function MLRFloorWarnings( plan, grid, stats, map )
{
   const out = [];
   const a = stats.area;
   const cells = MLRFloorAreaCells( grid, a );
   // on a reflection
   let onReflection = 0;
   if ( grid.A !== null && grid.B !== null && cells.length > 0 )
      for ( const q of cells )
      {
         let hit = false;
         for ( let c = 0; c < grid.A.length && !hit; ++c )
            hit = grid.A[c][q] !== grid.B[c][q];
         if ( hit )
            ++onReflection;
      }
   let core = false;
   for ( const k of (plan.cores || []) )
      if ( k.rCore > 0 )
      {
         const cx = Math.max( a[0], Math.min( a[2], k.x ) );
         const cy = Math.max( a[1], Math.min( a[3], k.y ) );
         if ( (k.x - cx)*(k.x - cx) + (k.y - cy)*(k.y - cy) <= k.rCore*k.rCore )
            core = true;
      }
   if ( onReflection > 0 || core )
      out.push( { code: "reflection",
                  text: "Part of the area lies on a reflection (" + MLRFloorPercent( (cells.length > 0) ? onReflection/cells.length : 1 ) +
                        "), so the floor is too high. Choose clean sky." } );
   // stars
   if ( stats.stars > MLR_FLOOR_STAR_SHARE )
      out.push( { code: "stars", text: "The area holds stars or bright structure (" + MLRFloorPercent( stats.stars ) + " of it)." } );
   // uneven: the scatter of the area's own smooth level, in its noise
   if ( grid.S !== null && cells.length >= MLR_FLOOR_UNEVEN_CELLS )
   {
      let worst = 0;
      for ( let c = 0; c < stats.channels.length; ++c )
      {
         const s = stats.channels[c].sigma;
         if ( !(s > 0) )
            continue;
         const S = grid.S[c];
         worst = Math.max( worst, MLR_MAD_TO_SIGMA*MLRMAD( cells.map( q => S[q] ) )/s );
      }
      if ( worst > MLR_FLOOR_UNEVEN )
         out.push( { code: "uneven", scatter: worst,
                     text: "The area is not even (stars, nebulosity or a gradient). Try a level near -" +
                           Math.min( 1, MLR_FLOOR_UNEVEN_LEVEL*worst ).toFixed( 2 ) + "." } );
   }
   // small
   if ( stats.small )
      out.push( { code: "small", text: "Small area: its level is uncertain by ±" + Math.max( 0.01, stats.uncertainty ).toFixed( 2 ) +
                                       " of its noise." } );
   // too high
   if ( map !== null && map !== undefined && map.leftIn > MLR_FLOOR_LEFT_IN_WARN )
      out.push( { code: "high", text: "The floor is above the background under much of the pattern: " + MLRFloorPercent( map.leftIn ) +
                                      " of the removed light stays in. Lower the level or choose a darker area." } );
   return out;
}

/*
 * The report of a floor (D121, D125): what the dialog's read-out and the
 * session's report line say. floor: the adjust's { area, on, offset,
 * follow }; stats, levels, map as made (any may be null). M11f (D131):
 * reflections, the count and range of the reflections' own values.
 */
function MLRFloorReport( plan, grid, floor, stats, levels, map )
{
   const r = { on: floor !== null && floor !== undefined && floor.on === 1, used: false, refused: "", area: null, pixels: 0,
               offset: (floor !== null && floor !== undefined) ? floor.offset : 0,
               follow: floor !== null && floor !== undefined && floor.follow === 1,
               channels: [], lifted: 0, leftIn: 0, warnings: [], lines: [], reflections: MLRFloorValueRange( plan ) };
   if ( floor === null || floor === undefined )
      return r;
   if ( stats !== null && stats !== undefined )
   {
      r.area = stats.area;
      r.pixels = stats.pixels;
      r.refused = stats.refused;
      for ( let c = 0; c < stats.channels.length; ++c )
         r.channels.push( { median: stats.channels[c].median, sigma: stats.channels[c].sigma,
                            floor: (levels !== null && levels !== undefined) ? levels.value[c] : NaN } );
   }
   if ( r.refused === "outside" )
      r.lines.push( "The area lies outside the image: the floor is off." );
   else if ( r.refused === "small" )
      r.lines.push( "The area is too small (" + r.pixels + " px inside the image; at least " + MLR_FLOOR_MIN_PIXELS +
                    "): the floor is off." );
   if ( r.refused !== "" || stats === null || stats === undefined )
      return r;
   const Join = f => r.channels.map( f ).join( " / " );
   const level = ((r.offset < 0) ? " - " : " + ") + Math.abs( r.offset ).toFixed( 2 ) + " × noise ";
   r.lines.push( (r.follow ? "Floor at the area " : "Floor ") + Join( s => MLRFloorNumber( s.floor ) ) + " = area " +
                 Join( s => MLRFloorNumber( s.median ) ) + level + Join( s => MLRFloorNumber( s.sigma ) ) +
                 (r.follow ? ", following the background" : "") + (r.on ? "" : " (off)") );
   if ( map !== null && map !== undefined )
   {
      r.lifted = map.lifted;
      r.leftIn = map.leftIn;
      r.used = r.on;
      r.lines.push( "Lifts " + MLRFloorPercent( map.lifted ) + " of the corrected area; " + MLRFloorPercent( map.leftIn ) +
                    " of the removed light stays in" );
   }
   // M11f (D131): the reflections with their own value
   if ( r.on && r.reflections.count > 0 )
      r.lines.push( MLRFloorValuesText( r.reflections, true ) + "." );
   if ( grid !== null && grid !== undefined )
      r.warnings = MLRFloorWarnings( plan, grid, stats, map );
   return r;
}

/*
 * M11f (D131): the count and range of the reflections' own values that a
 * plan draws: { count, min, max }.
 */
function MLRFloorValueRange( plan )
{
   const list = MLRFloorReflections( plan );
   let min = Infinity;
   let max = -Infinity;
   for ( const r of list )
   {
      min = Math.min( min, r.v );
      max = Math.max( max, r.v );
   }
   return { count: list.length, min: (list.length > 0) ? min : 0, max: (list.length > 0) ? max : 0 };
}

/*
 * M11f: "3 reflections have their own floor value (-0.10 to +0.30)" (the
 * read-out) or "3 reflections with their own floor value (...)" (the
 * report line); one value is given alone.
 */
function MLRFloorValuesText( range, sentence )
{
   const Signed = v => ((v >= 0) ? "+" : "") + v.toFixed( 2 );
   const values = (range.min === range.max) ? Signed( range.min ) : Signed( range.min ) + " to " + Signed( range.max );
   const one = range.count === 1;
   return range.count + (one ? " reflection" : " reflections") + (sentence ? (one ? " has its" : " have their") : " with " +
          (one ? "its" : "their")) + " own floor value (" + values + ")";
}

/*
 * The session's report line (D125): "Background floor: 0.00405 (area 256 x
 * 256 at 5200, 800: median 0.00407, noise 0.00014, level -0.10); 3 % of the
 * corrected area lifted; 1.7 % of the removed light left in", then the
 * warnings. [] when there is no floor.
 */
function MLRFloorReportLines( report )
{
   if ( report === null || report === undefined || (!report.on && report.refused === "") )
      return [];
   if ( report.refused !== "" )
      return [ "Background floor: " + report.lines.join( " " ) ];
   const a = report.area;
   const Join = f => report.channels.map( f ).join( " / " );
   const lines = [ "Background floor: " + Join( s => MLRFloorNumber( s.floor ) ) + (report.follow ? " at the area, following the background" : "") +
                   " (area " + (a[2] - a[0]) + " × " + (a[3] - a[1]) + " at " + a[0] + ", " + a[1] + ": median " +
                   Join( s => MLRFloorNumber( s.median ) ) + ", noise " + Join( s => MLRFloorNumber( s.sigma ) ) + ", level " +
                   report.offset.toFixed( 2 ) + "); " + MLRFloorPercent( report.lifted ) + " of the corrected area lifted; " +
                   MLRFloorPercent( report.leftIn ) + " of the removed light left in" +
                   ((report.reflections !== undefined && report.reflections.count > 0) ?
                    "; " + MLRFloorValuesText( report.reflections, false ) : "") ];
   for ( const w of report.warnings )
      lines.push( "Background floor: ! " + w.text );
   return lines;
}

// ----------------------------------------------------------------------------
// All of it, for Apply
// ----------------------------------------------------------------------------

/*
 * The map of a plan's floor (D122), made once for the image before the
 * first strip: the grid, the area's statistics on the channels given (the
 * image before correction), the levels and the map.
 *
 * floor: MLRAdjust.floor ({ area, on, offset, follow }; null or on 0: no
 * map). options: those of MLRComposeCorrection() (skyModels, floorK,
 * sigmaSky), floorGrid (16).
 * Returns { map (or null), report (MLRFloorReport()), grid, stats }.
 */
function MLRFloorPrepare( plan, channels, width, height, floor, options )
{
   if ( floor === null || floor === undefined || floor.on !== 1 )
      return { map: null, report: MLRFloorReport( plan, null, floor, null, null, null ), grid: null, stats: null };
   const stats = MLRFloorAreaStats( channels, width, height, floor.area );
   if ( stats.refused !== "" )
      return { map: null, report: MLRFloorReport( plan, null, floor, stats, null, null ), grid: null, stats };
   const grid = MLRFloorNewGrid( width, height, MLROption( options, "floorGrid", MLR_FLOOR_GRID ) );
   MLRFloorGridMeans( grid, channels );
   MLRFloorGridLayers( grid, plan );
   MLRFloorGridAfter( grid, plan, options );
   // M11f (D129, D130): the reflections' own values, each reflection with a
   // value drawn alone on the grid
   const reflections = MLRFloorReflections( plan );
   const owns = reflections.map( r => MLRFloorOwn( plan, grid, r ) );
   const offsets = MLRFloorOffsets( grid, plan, reflections, owns );
   const levels = MLRFloorLevels( grid, stats, floor.offset, floor.follow === 1, offsets );
   const map = MLRFloorMap( grid, levels.F );
   return { map, report: MLRFloorReport( plan, grid, floor, stats, levels, map ), grid, stats };
}

#endif   // __MLRFloor_js

// ----------------------------------------------------------------------------
// EOF MLRFloor.js - Released 2026-12-29
