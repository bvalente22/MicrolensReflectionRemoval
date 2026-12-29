// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAnimGif.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.21
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR BeforeAfter, animated GIF (design section 15, D417). A GIF has 256
 * colours at most, one table for all frames here, so that a place that does
 * not change between two frames does not flicker:
 *
 * - grey frames: 255 steps of grey, nothing lost that can be seen;
 * - colour frames: 255 colours chosen from all frames together (boxes of
 *   colours split where they vary most, then moved to the means of what they
 *   stand for), and a fixed pattern of dots (ordered dither) for the steps
 *   between them. A pattern that depends on the place alone is the same in
 *   every frame.
 *
 * The 256th entry is "as before": a frame holds only the rectangle that
 * changed, and in it only the pixels that did.
 */

#ifndef __MLRAnimGif_js
#define __MLRAnimGif_js

#include "MLRStore.js"

#define MLR_GIF_COLOURS       255
#define MLR_GIF_SAME          255     // the entry for "as before"
#define MLR_GIF_SIDE_MAX      65535
#define MLR_GIF_CODES         4096    // LZW: codes of 12 bits at most
#define MLR_GIF_HASH          16384
#define MLR_GIF_MEANS         3       // rounds of moving the colours to their means
#define MLR_GIF_DITHER_MOST   24      // the dither's range, levels of 255
#define MLR_GIF_ROWS          64      // rows between two heartbeats

/*
 * An 8 x 8 ordered pattern, -0.5 ... 0.5.
 */
var MLR_GIF_PATTERN = (function()
{
   const p = new Float32Array( 64 );
   for ( let y = 0; y < 8; ++y )
      for ( let x = 0; x < 8; ++x )
      {
         let v = 0;
         for ( let b = 0; b < 3; ++b )
         {
            const xb = (x >> b) & 1;
            const yb = (y >> b) & 1;
            v |= (((xb ^ yb) << 1) | yb) << (2*(2 - b));
         }
         p[8*y + x] = (v + 0.5)/64 - 0.5;
      }
   return p;
})();

// ----------------------------------------------------------------------------
// Colours
// ----------------------------------------------------------------------------

/*
 * A box of the colour histogram: the bins [ from, to ) of list, with the sums
 * that say how much it varies and along which colour.
 */
function MLRGifBox( bins, list, from, to )
{
   let n = 0;
   const s = [ 0, 0, 0 ];
   const ss = [ 0, 0, 0 ];
   for ( let k = from; k < to; ++k )
   {
      const b = list[k];
      const w = bins.count[b];
      n += w;
      for ( let c = 0; c < 3; ++c )
      {
         const v = bins.mean[c][b];
         s[c] += w*v;
         ss[c] += w*v*v;
      }
   }
   // the eye sees green best, blue least
   const weights = [ 3, 4, 2 ];
   let axis = 0;
   let most = -1;
   let total = 0;
   for ( let c = 0; c < 3; ++c )
   {
      const v = weights[c]*Math.max( 0, ss[c] - s[c]*s[c]/n );
      total += v;
      if ( v > most )
      {
         most = v;
         axis = c;
      }
   }
   return { from, to, n, mean: s.map( v => v/n ), axis, spread: (to - from > 1) ? total : 0 };
}

/*
 * The nearest colour of a table (n entries, r, g, b) to a colour.
 */
function MLRGifNearest( table, n, r, g, b )
{
   let best = 0;
   let least = Infinity;
   for ( let k = 0, q = 0; k < n; ++k, q += 3 )
   {
      const dr = table[q] - r;
      const dg = table[q + 1] - g;
      const db = table[q + 2] - b;
      const d = 3*dr*dr + 4*dg*dg + 2*db*db;
      if ( d < least )
      {
         least = d;
         best = k;
      }
   }
   return best;
}

/*
 * The colours of a set of frames. frame( k ) gives frame k's pixels
 * (AARRGGBB). Returns { grey, table (256 x 3 bytes), n, dither (levels) }.
 */
function MLRGifTable( count, frame )
{
   const total = new Float64Array( 262144 );
   const sums = [ new Float64Array( 262144 ), new Float64Array( 262144 ), new Float64Array( 262144 ) ];
   let grey = true;
   for ( let k = 0; k < count; ++k )
   {
      const p = frame( k );
      MLRHeartbeat( "colours" );
      for ( let q = 0; q < p.length; ++q )
      {
         const v = p[q];
         const r = (v >>> 16) & 255;
         const g = (v >>> 8) & 255;
         const b = v & 255;
         if ( r !== g || g !== b )
            grey = false;
         const bin = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
         ++total[bin];
         sums[0][bin] += r;
         sums[1][bin] += g;
         sums[2][bin] += b;
      }
   }
   const table = new Uint8Array( 768 );
   if ( grey )
   {
      for ( let k = 0; k < MLR_GIF_COLOURS; ++k )
         table[3*k] = table[3*k + 1] = table[3*k + 2] = Math.round( 255*k/(MLR_GIF_COLOURS - 1) );
      return { grey, table, n: MLR_GIF_COLOURS, dither: 0 };
   }
   // the bins that are not empty, each by the mean of its colours
   const list = [];
   for ( let b = 0; b < 262144; ++b )
      if ( total[b] > 0 )
         list.push( b );
   const bins = { count: total, mean: sums.map( s => s.map( ( v, b ) => (total[b] > 0) ? v/total[b] : 0 ) ) };
   const boxes = [ MLRGifBox( bins, list, 0, list.length ) ];
   while ( boxes.length < MLR_GIF_COLOURS )
   {
      let at = 0;
      for ( let k = 1; k < boxes.length; ++k )
         if ( boxes[k].spread > boxes[at].spread )
            at = k;
      const box = boxes[at];
      if ( !(box.spread > 0) )
         break;
      MLRHeartbeat( "colours" );
      // split at the mean of the colour that varies most
      const m = bins.mean[box.axis];
      const part = list.slice( box.from, box.to ).sort( ( a, b ) => (m[a] - m[b]) || (a - b) );
      let cut = 0;
      while ( cut < part.length && m[part[cut]] <= box.mean[box.axis] )
         ++cut;
      cut = Math.max( 1, Math.min( part.length - 1, cut ) );
      for ( let k = 0; k < part.length; ++k )
         list[box.from + k] = part[k];
      boxes[at] = MLRGifBox( bins, list, box.from, box.from + cut );
      boxes.push( MLRGifBox( bins, list, box.from + cut, box.to ) );
   }
   const n = boxes.length;
   let colours = new Float64Array( 3*n );
   boxes.forEach( ( b, k ) => b.mean.forEach( ( v, c ) =>
   {
      colours[3*k + c] = v;
   } ) );
   let error = 0;
   for ( let round = 0; round < MLR_GIF_MEANS; ++round )
   {
      MLRHeartbeat( "colours" );
      const w = new Float64Array( n );
      const s = new Float64Array( 3*n );
      let e = 0;
      let all = 0;
      for ( const b of list )
      {
         const r = bins.mean[0][b];
         const g = bins.mean[1][b];
         const u = bins.mean[2][b];
         const k = MLRGifNearest( colours, n, r, g, u );
         const c = total[b];
         w[k] += c;
         s[3*k] += c*r;
         s[3*k + 1] += c*g;
         s[3*k + 2] += c*u;
         e += c*((r - colours[3*k])*(r - colours[3*k]) + (g - colours[3*k + 1])*(g - colours[3*k + 1]) + (u - colours[3*k + 2])*(u - colours[3*k + 2]))/3;
         all += c;
      }
      error = Math.sqrt( e/all );
      colours = colours.map( ( v, q ) => (w[Math.floor( q/3 )] > 0) ? s[q]/w[Math.floor( q/3 )] : v );
   }
   for ( let q = 0; q < 3*n; ++q )
      table[q] = Math.round( colours[q] );
   // a pattern as wide as the steps between the colours: about 3.5 times the
   // error's deviation, which a step's even spread has
   return { grey, table, n, dither: Math.min( MLR_GIF_DITHER_MOST, 3.5*error ) };
}

/*
 * A frame's pixels as entries of a table. near: an Int16Array( 262144 ) of -1
 * that keeps what was looked up, one per table.
 */
function MLRGifEntries( pixels, width, height, t, near )
{
   const out = new Uint8Array( pixels.length );
   if ( t.grey )
   {
      const step = new Uint8Array( 256 );
      for ( let v = 0; v < 256; ++v )
         step[v] = Math.round( v*(MLR_GIF_COLOURS - 1)/255 );
      for ( let q = 0; q < out.length; ++q )
         out[q] = step[pixels[q] & 255];
      return out;
   }
   for ( let y = 0, q = 0; y < height; ++y )
   {
      if ( y % MLR_GIF_ROWS === 0 )
         MLRHeartbeat( "encode" );
      for ( let x = 0; x < width; ++x, ++q )
      {
         const v = pixels[q];
         const d = t.dither*MLR_GIF_PATTERN[8*(y & 7) + (x & 7)];
         const r = Math.max( 0, Math.min( 255, ((v >>> 16) & 255) + d ) );
         const g = Math.max( 0, Math.min( 255, ((v >>> 8) & 255) + d ) );
         const b = Math.max( 0, Math.min( 255, (v & 255) + d ) );
         const bin = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
         let k = near[bin];
         if ( k < 0 )
            k = near[bin] = MLRGifNearest( t.table, t.n, ((r >> 2) << 2) + 1.5, ((g >> 2) << 2) + 1.5, ((b >> 2) << 2) + 1.5 );
         out[q] = k;
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// The file
// ----------------------------------------------------------------------------

/*
 * Bytes that grow.
 */
var MLRGifBytes = class
{
   constructor()
   {
      this.m_Bytes = new Uint8Array( 65536 );
      this.length = 0;
   }

   put( v )
   {
      if ( this.length === this.m_Bytes.length )
      {
         const more = new Uint8Array( 2*this.m_Bytes.length );
         more.set( this.m_Bytes );
         this.m_Bytes = more;
      }
      this.m_Bytes[this.length++] = v;
   }

   put16( v )
   {
      this.put( v & 255 );
      this.put( (v >> 8) & 255 );
   }

   text( s )
   {
      for ( let k = 0; k < s.length; ++k )
         this.put( s.charCodeAt( k ) );
   }

   bytes()
   {
      return this.m_Bytes.slice( 0, this.length );
   }
};

/*
 * GIF's LZW of n entries at( q ) into out, in blocks of 255 bytes at most.
 */
function MLRGifCompress( entries, out )
{
   const CLEAR = 256;
   const block = new Uint8Array( 255 );
   let filled = 0;
   let bits = 0;
   let have = 0;
   let size = 9;
   const Byte = v =>
   {
      block[filled++] = v;
      if ( filled === 255 )
      {
         out.put( 255 );
         for ( let k = 0; k < 255; ++k )
            out.put( block[k] );
         filled = 0;
      }
   };
   const Code = c =>
   {
      bits |= c << have;
      have += size;
      while ( have >= 8 )
      {
         Byte( bits & 255 );
         bits >>>= 8;
         have -= 8;
      }
   };
   // the strings known: ( prefix, entry ) -> code
   const keys = new Int32Array( MLR_GIF_HASH ).fill( -1 );
   const codes = new Int16Array( MLR_GIF_HASH );
   let next = CLEAR + 2;
   out.put( 8 );
   Code( CLEAR );
   let prefix = entries[0];
   for ( let q = 1; q < entries.length; ++q )
   {
      const v = entries[q];
      const key = (prefix << 8) | v;
      let h = (Math.imul( key, 0x9e3779b1 ) >>> 18) & (MLR_GIF_HASH - 1);
      while ( keys[h] !== -1 && keys[h] !== key )
         h = (h + 1) & (MLR_GIF_HASH - 1);
      if ( keys[h] === key )
      {
         prefix = codes[h];
         continue;
      }
      Code( prefix );
      if ( next < MLR_GIF_CODES )
      {
         keys[h] = key;
         codes[h] = next;
         // the code just made is the first that needs one more bit
         if ( next === (1 << size) )
            ++size;
         ++next;
      }
      else
      {
         Code( CLEAR );
         keys.fill( -1 );
         next = CLEAR + 2;
         size = 9;
      }
      prefix = v;
   }
   Code( prefix );
   // the end needs the size the reader has by then
   if ( next === (1 << size) && size < 12 )
      ++size;
   Code( CLEAR + 1 );
   if ( have > 0 )
      Byte( bits & 255 );
   if ( filled > 0 )
   {
      out.put( filled );
      for ( let k = 0; k < filled; ++k )
         out.put( block[k] );
   }
   out.put( 0 );
}

/*
 * The animated file. seconds: the time of every frame; frame( k ): frame k's
 * pixels (AARRGGBB, width x height), asked for twice; rounds: how often it
 * plays (0: without end).
 */
function MLRGifAnimation( seconds, frame, width, height, rounds )
{
   if ( seconds.length === 0 )
      throw new Error( "MLRGifAnimation(): no frames" );
   if ( !(width >= 1 && height >= 1 && width <= MLR_GIF_SIDE_MAX && height <= MLR_GIF_SIDE_MAX) )
      throw new Error( "MLRGifAnimation(): size " + width + " x " + height );
   const t = MLRGifTable( seconds.length, frame );
   const near = new Int16Array( 262144 ).fill( -1 );
   const out = new MLRGifBytes();
   out.text( "GIF89a" );
   out.put16( width );
   out.put16( height );
   out.put( 0xf7 );   // one table of 256 colours, 8 bits each
   out.put( 0 );
   out.put( 0 );
   for ( let q = 0; q < 768; ++q )
      out.put( t.table[q] );
   out.put( 0x21 );
   out.put( 0xff );
   out.put( 11 );
   out.text( "NETSCAPE2.0" );
   out.put( 3 );
   out.put( 1 );
   out.put16( (rounds > 0) ? rounds : 0 );
   out.put( 0 );
   let before = null;
   for ( let k = 0; k < seconds.length; ++k )
   {
      const now = MLRGifEntries( frame( k ), width, height, t, near );
      let x0 = 0;
      let y0 = 0;
      let x1 = width;
      let y1 = height;
      if ( before !== null )
      {
         // the rectangle of what changed; one pixel when nothing did
         x0 = width;
         y0 = height;
         x1 = 0;
         y1 = 0;
         for ( let y = 0, q = 0; y < height; ++y )
            for ( let x = 0; x < width; ++x, ++q )
               if ( now[q] !== before[q] )
               {
                  if ( x < x0 )
                     x0 = x;
                  if ( x >= x1 )
                     x1 = x + 1;
                  if ( y < y0 )
                     y0 = y;
                  y1 = y + 1;
               }
         if ( x1 === 0 )
         {
            x0 = y0 = 0;
            x1 = y1 = 1;
         }
      }
      const w = x1 - x0;
      const h = y1 - y0;
      const entries = new Uint8Array( w*h );
      for ( let y = 0, q = 0; y < h; ++y )
         for ( let x = 0, p = (y0 + y)*width + x0; x < w; ++x, ++p, ++q )
            entries[q] = (before !== null && now[p] === before[p]) ? MLR_GIF_SAME : now[p];
      MLRHeartbeat( "encode" );
      out.put( 0x21 );
      out.put( 0xf9 );
      out.put( 4 );
      out.put( (1 << 2) | ((before !== null) ? 1 : 0) );   // stays on screen; "as before" is see-through
      out.put16( Math.round( 100*seconds[k] ) );
      out.put( MLR_GIF_SAME );
      out.put( 0 );
      out.put( 0x2c );
      out.put16( x0 );
      out.put16( y0 );
      out.put16( w );
      out.put16( h );
      out.put( 0 );
      MLRGifCompress( entries, out );
      before = now;
   }
   out.put( 0x3b );
   return out.bytes();
}

#endif   // __MLRAnimGif_js

// ----------------------------------------------------------------------------
// EOF MLRAnimGif.js - Released 2026-12-29
// ----------------------------------------------------------------------------
