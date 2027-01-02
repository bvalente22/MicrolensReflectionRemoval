// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlowModel.js - Released 2027-01-01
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
 * What the preview of MLR FixStarGlow shows (design section 14): the part of
 * MLRPreviewModel that MLRPreviewControl asks for, over the change that
 * MLRGlowChange() makes of the measured glows, the same call Apply uses.
 *
 *    model = new MLRGlowModel( { channels, width, height } )
 *    model.setItems( items )        what is evened out (MLRGlowChange()'s)
 *    grid  = model.overview         the whole image, 1:bO
 *    grid  = model.tile( x0, y0, width, height, scale )
 *    model.renderARGB( grid, viewName, out, display )
 *
 * Views: Before, After and Removed (what was changed, about a mid grey: what
 * was added is brighter, what was taken away darker). display.balance: how
 * the three colours are brightened: "star" (over the sky of each, so that a
 * star of the colour model.white is white: a glow of the star's own colour
 * has none, and what is uneven shows), "apart" (each by its own sky and
 * noise) or "linked" (all three alike). display.colours (1:
 * as it is; more: stronger) moves the colours shown away from grey, so that
 * a faint cast is easy to see; it never changes the image.
 *
 * Pure JavaScript over typed arrays and the core (no PJSR object).
 */

#ifndef __MLRGlowModel_js
#define __MLRGlowModel_js

#include "../core/MLRDisplay.js"
#include "../core/MLRGlow.js"

var MLR_GLOW_VIEWS = [ "Before", "After", "Removed" ];

var MLRGlowModel = class
{
   constructor( source )
   {
      this.W = source.width;
      this.H = source.height;
      this.channels = source.channels;
      this.nc = this.channels.length;
      this.bO = MLRDisplayOverviewFactor( this.W, this.H );
      this.items = [];
      this.version = 0;
      this.changeScale = 0;
      this.white = null;   // [ red, green, blue ] of the star shown as white
      this.counters = { changes: 0 };
      this.overview = this.tile( 0, 0, Math.ceil( this.W/this.bO ), Math.ceil( this.H/this.bO ), this.bO );
      this.draft = this.overview;
      this.stats = MLRDisplayStatistics( this.overview.B, this.overview.tile.width, this.overview.tile.height,
                                         { smooth: null, cores: [], scale: this.bO, x0: 0, y0: 0 } );
   }

   /*
    * The items to even out: a new list is a new picture.
    */
   setItems( items )
   {
      this.items = items;
      ++this.version;
   }

   /*
    * The rectangle ( x0, y0, width, height ) of samples of scale image px.
    */
   tile( x0, y0, width, height, scale )
   {
      const rect = { x0, y0, width, height };
      const B = this.channels.map( c => MLRDisplayBlockMeans( c, this.W, this.H, scale, rect ) );
      return { tile: { x0, y0, width, height, scale }, B, change: null, version: -1 };
   }

   margin( display, scale )
   {
      return 0;
   }

   // (the pattern overlay of the other window: none here)
   outline( grid )
   {
      return { centres: [] };
   }

   renderOutlineARGB( grid, out )
   {
      out.fill( 0 );
      return out;
   }

   /*
    * What is added to each colour on a grid.
    */
   change( grid )
   {
      if ( grid.version !== this.version )
      {
         grid.change = MLRGlowChange( this.items, grid.tile );
         grid.version = this.version;
         ++this.counters.changes;
      }
      return grid.change;
   }

   planes( grid, viewName )
   {
      if ( viewName === "Before" )
         return grid.B;
      const D = this.change( grid );
      return grid.B.map( ( b, c ) =>
      {
         const o = new Float32Array( b.length );
         for ( let q = 0; q < o.length; ++q )
            o[q] = b[q] + D[c][q];
         return o;
      } );
   }

   /*
    * Half the range of the view Removed: the 99.5th percentile of the change
    * on the overview; the 90th where the glow gets the star's colour by
    * photometry, which changes most close to the star, so that what is
    * evened out farther off still shows.
    */
   m_ChangeRange()
   {
      if ( this.m_RangeOf !== this.version )
      {
         let most = 0;
         const part = this.items.some( i => MLRGlowTint( i.glow, i.settings, i.photo ) !== null ) ? 0.9 : 0.995;
         for ( const d of this.change( this.overview ) )
            most = Math.max( most, MLRDisplayPositiveQuantile( Float32Array.from( d, Math.abs ), part ) );
         this.changeScale = (most > 0) ? most : 1;
         this.m_RangeOf = this.version;
      }
      return this.changeScale;
   }

   /*
    * A colour's plane over its own sky, divided by the star's colour, on
    * green's sky; and the statistics that go with it.
    */
   m_Balanced( plane, c )
   {
      const sky = this.stats.channels[c].med0;
      const at = this.stats.channels[1].med0;
      const k = 1/this.white[c];
      const o = new Float32Array( plane.length );
      for ( let q = 0; q < o.length; ++q )
         o[q] = (plane[q] - sky)*k + at;
      return o;
   }

   m_StarStatistics()
   {
      const at = this.stats.channels[1].med0;
      return { channels: this.stats.channels.map( ( s, c ) => Object.assign( {}, s, { med0: at, med1: at, sigma0: s.sigma0/this.white[c], sigma1: s.sigma1/this.white[c] } ) ) };
   }

   renderARGB( grid, viewName, out, display, draft )
   {
      const w = grid.tile.width;
      const h = grid.tile.height;
      const ch = (display.channel >= 0 && display.channel < this.nc) ? display.channel : -1;
      const Pick = list => (ch >= 0) ? [ list[ch] ] : list;
      if ( viewName === "Removed" )
      {
         const s = this.m_ChangeRange();
         MLRDisplayRenderARGB( Pick( this.change( grid ) ), null, null, w, h, out, { linearRange: [ -s, s ] } );
         return out;
      }
      const setting = (display.custom !== undefined && display.custom !== null) ?
                      MLRDisplayCustomSetting( display.custom.c, display.custom.B, display.custom.w ) :
                      MLRDisplaySetting( display.slider );
      const star = display.balance === "star" && this.white !== null && this.nc >= 3 && ch < 0;
      const mapping = star ? MLRDisplayMapping( this.m_StarStatistics(), setting, true ) : MLRDisplayMapping( this.stats, setting, display.balance === "linked" );
      let planes = this.planes( grid, viewName );
      if ( star )
         planes = planes.map( ( p, c ) => this.m_Balanced( p, c ) );
      MLRDisplayRenderARGB( Pick( planes ), null, Pick( mapping ), w, h, out, null );
      if ( ch < 0 && this.nc >= 3 && display.colours > 1 )
         MLRGlowStrongerColours( out, w*h, display.colours );
      return out;
   }
};

/*
 * The colours of 32-bit pixels moved away from their grey by a factor k.
 */
function MLRGlowStrongerColours( out, n, k )
{
   const Clip = v => (v < 0) ? 0 : ((v > 255) ? 255 : (v + 0.5) | 0);
   for ( let q = 0; q < n; ++q )
   {
      const p = out[q];
      const r = (p >>> 16) & 255;
      const g = (p >>> 8) & 255;
      const b = p & 255;
      const m = (r + g + b)/3;
      out[q] = (0xff000000 | (Clip( m + k*(r - m) ) << 16) | (Clip( m + k*(g - m) ) << 8) | Clip( m + k*(b - m) )) >>> 0;
   }
   return out;
}

#endif   // __MLRGlowModel_js

// ----------------------------------------------------------------------------
// EOF MLRGlowModel.js - Released 2027-01-01
// ----------------------------------------------------------------------------
