// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRExclusion.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.30
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Areas left out of the search (design 7.28, D133 to D135; milestone M11g).
 *
 *    e     = MLRExclusionNormalize( exclusion, width, height )
 *    mask  = MLRExclusionRaster( e, grid )
 *    share = MLRExclusionShare( e, width, height )
 *    cells = MLRNebulaCells( maps, skyModels, stars, options )
 *    areas = MLRExclusionSuggestedAreas( cells, width, height, keep, max )
 *    text  = MLRExcludeToJSON( planOptions, width, height )   (the icon)
 *
 * An exclusion is { areas: [ [ x0, y0, x1, y1 ], ... ], cells: null |
 * { size, width, height, data } }. areas: at most MLR_EXCLUSION_MAX_AREAS
 * rectangles in image pixels, integers, x0 < x1 and y0 < y1, holding the
 * pixel columns x0 to x1 - 1 and the rows y0 to y1 - 1. cells: the
 * automatic area of a bright nebula (MLRNebulaCells()): data[ J width + I ]
 * = 1 leaves out the square of size image pixels whose corner is ( I size,
 * J size ).
 *
 * A block of a grid of any factor is left out when its centre
 * (MLRTileCentre()) lies in a rectangle or in a cell that is set, so the
 * same areas serve every grid. The lattice fit gives those blocks zero
 * weight (MLRLatticeRegionWeights()); the removal is applied inside them as
 * everywhere.
 */

#ifndef __MLRExclusion_js
#define __MLRExclusion_js

#include "MLRNumerics.js"
#include "MLRRenderer.js"
#include "MLRLocal.js"

#define MLR_EXCLUSION_MAX_AREAS    8
#define MLR_NEBULA_CELL_PX         64       // px of a real frame (divided by lengthScale)
#define MLR_NEBULA_K               2.5      // nebulaK: a hit is B > nebulaK b0
#define MLR_NEBULA_MAJORITY        13       // nebulaMajority: hits of the 5 x 5 cells
#define MLR_NEBULA_PROTECT_PX      300      // nebulaProtect: px of a real frame about a star
#define MLR_NEBULA_MIN_CELLS       40       // nebulaMinCells: a smaller group is dropped
#define MLR_NEBULA_GROW            4        // nebulaGrow: cells grown, 8 neighbours a step
#define MLR_NEBULA_MIN_SHARE       0.10     // nebulaMinShare: the retry uses the cells ...
#define MLR_NEBULA_MAX_SHARE       0.65     // ... within this part of the frame
#define MLR_NEBULA_RETRY_STARS     2        // nebulaRetryStars: star fits refitted by the retry
#define MLR_DISC_PER_K_ALT         0.060    // D141: the retry's second disc size (f/8.33)

/*
 * Counters of the class rule of D134 (MLRLatticeBasis()): classRule counts
 * the bases on which the rule was evaluated (for the tests).
 */
var s_MLRExclusionCounters = { classRule: 0 };

function MLRExclusionCounters()
{
   return s_MLRExclusionCounters;
}

// ----------------------------------------------------------------------------
// The data
// ----------------------------------------------------------------------------

/*
 * The checked and clipped copy of an exclusion for an image of width x
 * height pixels, or null when it holds nothing. A rectangle's corners are
 * rounded outward to whole pixels, clipped to the image, and the rectangle
 * dropped when nothing is left. Throws on a rectangle that is not four
 * finite numbers and on more than MLR_EXCLUSION_MAX_AREAS rectangles.
 */
function MLRExclusionNormalize( exclusion, width, height )
{
   if ( exclusion === undefined || exclusion === null )
      return null;
   const given = (exclusion.areas !== undefined && exclusion.areas !== null) ? exclusion.areas : [];
   if ( typeof given.length !== "number" )
      throw new Error( "MLRExclusionNormalize(): areas must be a list of rectangles" );
   if ( given.length > MLR_EXCLUSION_MAX_AREAS )
      throw new Error( "MLRExclusionNormalize(): at most " + MLR_EXCLUSION_MAX_AREAS + " areas" );
   const areas = [];
   for ( let k = 0; k < given.length; ++k )
   {
      const a = given[k];
      if ( a === null || a === undefined || a.length !== 4 )
         throw new Error( "MLRExclusionNormalize(): area " + (k + 1) + " is not four numbers" );
      for ( let p = 0; p < 4; ++p )
         if ( typeof a[p] !== "number" || !isFinite( a[p] ) )
            throw new Error( "MLRExclusionNormalize(): area " + (k + 1) + " is not four finite numbers" );
      const x0 = Math.max( 0, Math.floor( Math.min( a[0], a[2] ) ) );
      const y0 = Math.max( 0, Math.floor( Math.min( a[1], a[3] ) ) );
      const x1 = Math.min( width, Math.ceil( Math.max( a[0], a[2] ) ) );
      const y1 = Math.min( height, Math.ceil( Math.max( a[1], a[3] ) ) );
      if ( x1 > x0 && y1 > y0 )
         areas.push( [ x0, y0, x1, y1 ] );
   }
   let cells = null;
   const c = exclusion.cells;
   if ( c !== undefined && c !== null )
   {
      if ( !(c.size > 0) || !(c.width > 0) || !(c.height > 0) || c.data === undefined || c.data.length !== c.width*c.height )
         throw new Error( "MLRExclusionNormalize(): malformed cells" );
      const data = Uint8Array.from( c.data );
      let any = false;
      for ( let q = 0; q < data.length && !any; ++q )
         any = data[q] !== 0;
      if ( any )
         cells = { size: c.size, width: c.width, height: c.height, data };
   }
   if ( areas.length === 0 && cells === null )
      return null;
   return { areas, cells };
}

/*
 * True when an exclusion leaves nothing out (null, no areas, no cell set).
 */
function MLRExclusionIsEmpty( exclusion )
{
   if ( exclusion === undefined || exclusion === null )
      return true;
   if ( exclusion.areas !== undefined && exclusion.areas !== null && exclusion.areas.length > 0 )
      return false;
   const c = exclusion.cells;
   if ( c === undefined || c === null )
      return true;
   for ( let q = 0; q < c.data.length; ++q )
      if ( c.data[q] !== 0 )
         return false;
   return true;
}

/*
 * The union of the drawn areas of one exclusion and the cells of another
 * (the retry's "areas and cells").
 */
function MLRExclusionUnion( drawn, cells )
{
   const areas = (drawn !== null && drawn !== undefined && drawn.areas !== undefined && drawn.areas !== null) ?
                 drawn.areas.map( a => a.slice() ) : [];
   return { areas, cells: (cells !== undefined) ? cells : null };
}

/*
 * The label of an exclusion on a lattice: "drawn" (areas only), "auto"
 * (cells only), "both", or null when it is empty.
 */
function MLRExclusionLabel( exclusion )
{
   if ( MLRExclusionIsEmpty( exclusion ) )
      return null;
   const drawn = exclusion.areas !== undefined && exclusion.areas !== null && exclusion.areas.length > 0;
   const auto = exclusion.cells !== undefined && exclusion.cells !== null &&
                !MLRExclusionIsEmpty( { areas: [], cells: exclusion.cells } );
   return (drawn && auto) ? "both" : (auto ? "auto" : "drawn");
}

/*
 * A Uint8Array of grid ({ width, height, factor }): 1 where the block's
 * centre (MLRTileCentre()) lies in a rectangle or in a cell that is set.
 * A rectangle holds the continuous coordinates [ x0 - 0.5, x1 - 0.5 ) by
 * [ y0 - 0.5, y1 - 0.5 ) (its pixels); a cell those of its square.
 */
function MLRExclusionRaster( exclusion, grid )
{
   const w = grid.width;
   const h = grid.height;
   const F = grid.factor;
   const out = new Uint8Array( w*h );
   if ( exclusion === undefined || exclusion === null )
      return out;
   const X = new Float64Array( w );
   const Y = new Float64Array( h );
   for ( let i = 0; i < w; ++i )
      X[i] = MLRTileCentre( 0, i, F );
   for ( let j = 0; j < h; ++j )
      Y[j] = MLRTileCentre( 0, j, F );
   for ( const a of (exclusion.areas || []) )
   {
      const ax0 = a[0] - 0.5;
      const ay0 = a[1] - 0.5;
      const ax1 = a[2] - 0.5;
      const ay1 = a[3] - 0.5;
      for ( let j = 0; j < h; ++j )
      {
         if ( !(Y[j] >= ay0 && Y[j] < ay1) )
            continue;
         for ( let i = 0; i < w; ++i )
            if ( X[i] >= ax0 && X[i] < ax1 )
               out[j*w + i] = 1;
      }
   }
   const c = exclusion.cells;
   if ( c !== undefined && c !== null )
      for ( let j = 0; j < h; ++j )
      {
         const J = Math.floor( (Y[j] + 0.5)/c.size );
         if ( J < 0 || J >= c.height )
            continue;
         for ( let i = 0; i < w; ++i )
         {
            const I = Math.floor( (X[i] + 0.5)/c.size );
            if ( I >= 0 && I < c.width && c.data[J*c.width + I] )
               out[j*w + i] = 1;
         }
      }
   return out;
}

/*
 * The part of an image of width x height pixels that an exclusion leaves
 * out (0 to 1): the union of its rectangles and set cells, row by row.
 */
function MLRExclusionShare( exclusion, width, height )
{
   if ( MLRExclusionIsEmpty( exclusion ) || !(width > 0) || !(height > 0) )
      return 0;
   const areas = exclusion.areas || [];
   const c = exclusion.cells;
   let count = 0;
   for ( let y = 0; y < height; ++y )
   {
      const runs = [];
      for ( const a of areas )
         if ( y >= a[1] && y < a[3] )
            runs.push( [ Math.max( 0, a[0] ), Math.min( width, a[2] ) ] );
      if ( c !== undefined && c !== null )
      {
         const J = Math.floor( y/c.size );
         if ( J < c.height )
            for ( let I = 0; I < c.width; ++I )
               if ( c.data[J*c.width + I] )
                  runs.push( [ I*c.size, Math.min( width, (I + 1)*c.size ) ] );
      }
      if ( runs.length === 0 )
         continue;
      runs.sort( ( p, q ) => p[0] - q[0] );
      let x0 = runs[0][0];
      let x1 = runs[0][1];
      for ( let k = 1; k < runs.length; ++k )
         if ( runs[k][0] <= x1 )
            x1 = Math.max( x1, runs[k][1] );
         else
         {
            count += Math.max( 0, x1 - x0 );
            x0 = runs[k][0];
            x1 = runs[k][1];
         }
      count += Math.max( 0, x1 - x0 );
   }
   return count/(width*height);
}

/*
 * The cells of an exclusion as rectangles, each row's set cells merged into
 * runs: [ [ x0, y0, x1, y1 ] ] in image pixels, clipped to width x height
 * (for drawing, and for "Use suggested area").
 */
function MLRExclusionCellRuns( cells, width, height )
{
   const out = [];
   if ( cells === undefined || cells === null )
      return out;
   for ( let J = 0; J < cells.height; ++J )
   {
      let I = 0;
      while ( I < cells.width )
      {
         if ( !cells.data[J*cells.width + I] )
         {
            ++I;
            continue;
         }
         const I0 = I;
         while ( I < cells.width && cells.data[J*cells.width + I] )
            ++I;
         const x0 = I0*cells.size;
         const y0 = J*cells.size;
         const x1 = Math.min( width, I*cells.size );
         const y1 = Math.min( height, (J + 1)*cells.size );
         if ( x1 > x0 && y1 > y0 )
            out.push( [ x0, y0, x1, y1 ] );
      }
   }
   return out;
}

/*
 * "Use suggested area" (design 7.28, "The null check", question 53's
 * alternative; M11g): the cells of the automatic area as at most max
 * (MLR_EXCLUSION_MAX_AREAS) rectangles in image pixels, for the plan's
 * drawn areas. From the cells' runs (MLRExclusionCellRuns()), the two
 * rectangles whose bounding rectangle adds the least area beyond the two
 * are merged, again and again, until max are left; no merged rectangle may
 * hold a point of keep (the retry's stars: [ { x, y } ]), so a pair that
 * would is never merged, and when more than max are then left the largest
 * max are kept. Sorted by y0, then x0.
 */
function MLRExclusionSuggestedAreas( cells, width, height, keep, max )
{
   const limit = (max > 0) ? max : MLR_EXCLUSION_MAX_AREAS;
   const points = Array.isArray( keep ) ? keep : [];
   let rects = MLRExclusionCellRuns( cells, width, height );
   const Area = r => (r[2] - r[0])*(r[3] - r[1]);
   const Holds = r => points.some( p => p.x >= r[0] && p.x < r[2] && p.y >= r[1] && p.y < r[3] );
   while ( rects.length > limit )
   {
      let best = null;
      for ( let a = 0; a < rects.length; ++a )
         for ( let b = a + 1; b < rects.length; ++b )
         {
            const p = rects[a];
            const q = rects[b];
            const u = [ Math.min( p[0], q[0] ), Math.min( p[1], q[1] ), Math.max( p[2], q[2] ), Math.max( p[3], q[3] ) ];
            const cost = Area( u ) - Area( p ) - Area( q );
            if ( (best === null || cost < best.cost) && !Holds( u ) )
               best = { a, b, u, cost };
         }
      if ( best === null )
         break;
      rects = rects.filter( ( r, k ) => k !== best.a && k !== best.b );
      rects.push( best.u );
   }
   if ( rects.length > limit )
      rects = rects.slice().sort( ( p, q ) => Area( q ) - Area( p ) ).slice( 0, limit );
   return rects.sort( ( p, q ) => (p[1] - q[1]) || (p[0] - q[0]) );
}

// ----------------------------------------------------------------------------
// The icon's parameter (D137)
// ----------------------------------------------------------------------------

/*
 * The text of the icon parameter "exclude" for the plan options planOptions
 * ({ exclusion, nebulaRetry }) of an image of width x height, or null when
 * there is nothing to write (no area, and the automatic area on): { "areas":
 * [ [ x0, y0, x1, y1 ] ], "size": [ W, H ] } and "auto": false only when the
 * automatic area is off. The cells are never written.
 */
function MLRExcludeToJSON( planOptions, width, height )
{
   const p = planOptions || {};
   const areas = (p.exclusion !== undefined && p.exclusion !== null && Array.isArray( p.exclusion.areas )) ?
                 p.exclusion.areas.map( a => a.slice() ) : [];
   const autoOff = p.nebulaRetry === false;
   if ( areas.length === 0 && !autoOff )
      return null;
   const e = { areas, size: [ width, height ] };
   if ( autoOff )
      e.auto = false;
   return JSON.stringify( e );
}

/*
 * The plan options of an icon's "exclude" text on a target of width x
 * height: { exclusion (null, or { areas, cells: null } checked by
 * MLRExclusionNormalize()), nebulaRetry (false only when the icon says so),
 * note ("" or the line for the console) }. Areas drawn on an image of
 * another size are dropped (auto is kept); a text that is not valid gives
 * nothing and a note.
 */
function MLRExcludeFromJSON( text, width, height )
{
   const out = { exclusion: null, nebulaRetry: true, note: "" };
   let e = null;
   try
   {
      e = JSON.parse( text );
   }
   catch ( x )
   {
      e = null;
   }
   if ( e === null || typeof e !== "object" )
   {
      out.note = "The icon's left-out areas are not valid and are not used.";
      return out;
   }
   if ( e.auto === false )
      out.nebulaRetry = false;
   const areas = Array.isArray( e.areas ) ? e.areas : [];
   if ( areas.length === 0 )
      return out;
   const size = Array.isArray( e.size ) ? e.size : [];
   if ( size[0] !== width || size[1] !== height )
   {
      out.note = "The left-out areas were drawn on an image of another size and are not used.";
      return out;
   }
   try
   {
      out.exclusion = MLRExclusionNormalize( { areas, cells: null }, width, height );
   }
   catch ( x )
   {
      out.exclusion = null;
      out.note = "The icon's left-out areas are not valid and are not used.";
   }
   return out;
}

// ----------------------------------------------------------------------------
// The automatic area of a bright nebula (D135)
// ----------------------------------------------------------------------------

/*
 * The automatic area: cells of bright, structured nebula (design 7.28,
 * steps 1 to 8).
 *
 * maps: the detection's MLRMaps; skyModels: the detection's sky models
 * (MLRLocateSkyModels()); stars: [ { x, y } ] the retry's stars, whose
 * halos are taken out and about which nothing is left out.
 * options: lengthScale (1), nebulaCell (blocks; default 64 px of a real
 * frame in whole blocks, at least 2), nebulaK (2.5), nebulaMajority (13),
 * nebulaProtect (300 px of a real frame), nebulaMinCells (40), nebulaGrow
 * (4).
 * Returns { size (image px), width, height, data (Uint8Array), share, hits
 * (the raw hits' part of the cells), b0 }.
 */
function MLRNebulaCells( maps, skyModels, stars, options )
{
   const lengthScale = MLROption( options, "lengthScale", 1 );
   const f = maps.factor;
   const w = maps.width;
   const h = maps.height;
   const n = w*h;
   const cell = Math.max( 2, MLROption( options, "nebulaCell", Math.round( MLR_NEBULA_CELL_PX/lengthScale/f ) ) );
   const k = MLROption( options, "nebulaK", MLR_NEBULA_K );
   const majority = MLROption( options, "nebulaMajority", MLR_NEBULA_MAJORITY );
   const protect = MLROption( options, "nebulaProtect", MLR_NEBULA_PROTECT_PX )/lengthScale;
   const minCells = MLROption( options, "nebulaMinCells", MLR_NEBULA_MIN_CELLS );
   const grow = MLROption( options, "nebulaGrow", MLR_NEBULA_GROW );
   const starList = stars || [];

   // 1. the star-suppressed maps less their sky, channels summed; a block
   // flagged in any channel has no value
   const D = new Float64Array( n );
   const ok = new Uint8Array( n ).fill( 1 );
   for ( let c = 0; c < maps.channels; ++c )
   {
      MLRHeartbeat( "nebula" );
      const model = skyModels[c];
      const sky = MLRRenderSkyModel( model, f );
      const supp = (maps.suppressed !== null) ? maps.suppressed[c] : maps.mean[c];
      const off = (maps.suppressed !== null) ? (model.suppressedOffset || 0) : 0;
      const flags = (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[c] : null;
      for ( let q = 0; q < n; ++q )
      {
         D[q] += supp[q] - sky[q] - off;
         if ( flags !== null && flags[q] )
            ok[q] = 0;
      }
   }

   // 2. the cells' medians
   const cw = Math.ceil( w/cell );
   const ch = Math.ceil( h/cell );
   const cn = cw*ch;
   const L = new Float64Array( cn );
   const minCount = Math.max( 4, cell*cell/8 );
   for ( let J = 0; J < ch; ++J )
      for ( let I = 0; I < cw; ++I )
      {
         const v = [];
         for ( let j = J*cell; j < Math.min( h, (J + 1)*cell ); ++j )
            for ( let i = I*cell; i < Math.min( w, (I + 1)*cell ); ++i )
               if ( ok[j*w + i] )
                  v.push( D[j*w + i] );
         L[J*cw + I] = (v.length >= minCount) ? MLRMedian( v ) : NaN;
      }

   // 3. each star's halo out: the median of L in rings one cell wide about
   // it, interpolated in the distance
   for ( const s of starList )
   {
      const sx = s.x/(cell*f) - 0.5;
      const sy = s.y/(cell*f) - 0.5;
      const rings = [];
      for ( let J = 0; J < ch; ++J )
         for ( let I = 0; I < cw; ++I )
         {
            const v = L[J*cw + I];
            if ( v !== v )
               continue;
            const r = Math.round( Math.hypot( I - sx, J - sy ) );
            if ( rings[r] === undefined )
               rings[r] = [];
            rings[r].push( v );
         }
      const profile = new Float64Array( rings.length );
      for ( let r = 0; r < rings.length; ++r )
         profile[r] = (rings[r] !== undefined && rings[r].length >= 3) ? MLRMedian( rings[r] ) : NaN;
      for ( let J = 0; J < ch; ++J )
         for ( let I = 0; I < cw; ++I )
         {
            const r = Math.hypot( I - sx, J - sy );
            const k0 = Math.floor( r );
            const k1 = Math.min( profile.length - 1, k0 + 1 );
            const a = (k0 < profile.length) ? profile[k0] : NaN;
            const b = (k1 >= 0 && k1 < profile.length) ? profile[k1] : NaN;
            const v = (a === a && b === b) ? a + (r - k0)*(b - a) : ((a === a) ? a : b);
            if ( v === v )
               L[J*cw + I] -= v;
         }
   }

   // 4. structure: | L - the median of the 5 x 5 cells about it |, hits
   // above nebulaK times the frame's median
   const B = new Float64Array( cn );
   const finite = [];
   for ( let J = 0; J < ch; ++J )
      for ( let I = 0; I < cw; ++I )
      {
         const q = J*cw + I;
         B[q] = NaN;
         if ( L[q] !== L[q] )
            continue;
         const v = [];
         for ( let j = Math.max( 0, J - 2 ); j <= Math.min( ch - 1, J + 2 ); ++j )
            for ( let i = Math.max( 0, I - 2 ); i <= Math.min( cw - 1, I + 2 ); ++i )
               if ( L[j*cw + i] === L[j*cw + i] )
                  v.push( L[j*cw + i] );
         B[q] = Math.abs( L[q] - MLRMedian( v ) );
         finite.push( B[q] );
      }
   const empty = { size: cell*f, width: cw, height: ch, data: new Uint8Array( cn ), share: 0, hits: 0, b0: NaN };
   if ( finite.length === 0 )
      return empty;
   const b0 = MLRMedian( finite );
   const hit = new Uint8Array( cn );
   let raw = 0;
   for ( let q = 0; q < cn; ++q )
      if ( B[q] > k*b0 )
      {
         hit[q] = 1;
         ++raw;
      }

   // 5. thick: kept, or added, with a majority of the 5 x 5 cells about it
   let set = new Uint8Array( cn );
   for ( let J = 0; J < ch; ++J )
      for ( let I = 0; I < cw; ++I )
      {
         let count = 0;
         for ( let j = Math.max( 0, J - 2 ); j <= Math.min( ch - 1, J + 2 ); ++j )
            for ( let i = Math.max( 0, I - 2 ); i <= Math.min( cw - 1, I + 2 ); ++i )
               count += hit[j*cw + i];
         set[J*cw + I] = (count >= majority) ? 1 : 0;
      }

   // 6. nothing about a star
   function Protect()
   {
      for ( let J = 0; J < ch; ++J )
         for ( let I = 0; I < cw; ++I )
         {
            const x = (I + 0.5)*cell*f;
            const y = (J + 0.5)*cell*f;
            for ( const s of starList )
               if ( Math.hypot( x - s.x, y - s.y ) < protect )
                  set[J*cw + I] = 0;
         }
   }
   Protect();

   // 7. small groups dropped (4-connected)
   const seen = new Uint8Array( cn );
   for ( let q0 = 0; q0 < cn; ++q0 )
   {
      if ( !set[q0] || seen[q0] )
         continue;
      const stack = [ q0 ];
      const members = [];
      seen[q0] = 1;
      while ( stack.length > 0 )
      {
         const q = stack.pop();
         members.push( q );
         const I = q % cw;
         const J = (q - I)/cw;
         const next = [ [ I + 1, J ], [ I - 1, J ], [ I, J + 1 ], [ I, J - 1 ] ];
         for ( const p of next )
         {
            if ( p[0] < 0 || p[1] < 0 || p[0] >= cw || p[1] >= ch )
               continue;
            const r = p[1]*cw + p[0];
            if ( set[r] && !seen[r] )
            {
               seen[r] = 1;
               stack.push( r );
            }
         }
      }
      if ( members.length < minCells )
         for ( const q of members )
            set[q] = 0;
   }

   // 8. grown by nebulaGrow cells, then nothing about a star again
   for ( let step = 0; step < grow; ++step )
   {
      const next = Uint8Array.from( set );
      for ( let J = 0; J < ch; ++J )
         for ( let I = 0; I < cw; ++I )
            if ( set[J*cw + I] )
               for ( let j = Math.max( 0, J - 1 ); j <= Math.min( ch - 1, J + 1 ); ++j )
                  for ( let i = Math.max( 0, I - 1 ); i <= Math.min( cw - 1, I + 1 ); ++i )
                     next[j*cw + i] = 1;
      set = next;
   }
   Protect();

   const out = { size: cell*f, width: cw, height: ch, data: set, share: 0, hits: raw/cn, b0 };
   out.share = MLRExclusionShare( { areas: [], cells: out }, maps.fullWidth, maps.fullHeight );
   return out;
}

#endif   // __MLRExclusion_js

// ----------------------------------------------------------------------------
// EOF MLRExclusion.js - Released 2026-12-30
