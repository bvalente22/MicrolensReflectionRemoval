// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAnimWebM.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.24
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR Compare, WebM video (design section 15, D426). A lossy WebP picture, as
 * PixInsight writes it, is a key frame of the video format VP8, and a WebM file
 * holds such frames: the pictures go into the video as they are.
 *
 * A picture that stands for a second is that key frame and then, 20 times a
 * second, a frame of some hundred bytes that says "as before". Players and web
 * sites expect a steady rate, and many drop the time of a last frame that is
 * followed by nothing.
 *
 * VP8 and the numbers below that belong to it: RFC 6386. The container is a tree
 * of elements (an id, a length, the data; RFC 8794, RFC 9559).
 */

#ifndef __MLRAnimWebM_js
#define __MLRAnimWebM_js

#include "MLRAnimWebP.js"

#define MLR_WEBM_RATE   20      // frames per second

/*
 * The probability that a decoder gives to each "this probability of the
 * coefficients stays" (RFC 6386, 13.4), as 255 minus it: 96 rows of 11, without
 * the zeros at a row's end.
 */
var MLR_VP8_COEFFICIENTS_STAY =
   ";;;79 9;32 14 3;6 2 2;0 11 3;21 1 1;2;0 9 1;16 2 1;1 0 1;0 7 1;4 0 1;;0 2 1;4 1 1;1 0 1;0 1 2 0 1;5 0 1 0 1;1;;;;" +
   "38;30 3 14 2 0 0 1;21 5 14 5 2 0 2 1;0 1;32 1 1;17 2 1 1;0 7 1;6 1;;0 2;8 1;;0 2 1;3;;0 1 1;2;;0 1 2;5;1;;;;" +
   "69 4 5;21 4 11 1;4 4 12 2 1 0 1;0 2 1;19 2 1;4 2 2 1 1;0 1 1;1 1 1;;0 1;1 1;1;;1;;;;;;;;;;;" +
   "7;5 1 3 1;7 1 6 2;0 2 2;9 2 2;3 1 4 1 1;0 1 3;7 1 2;2 0 1 1;0 4 1;10 4 1;2 2 1;0 4 2;3 2 1;0 1;0 3;6 0 1;0 0 1;0 0 2;" +
   "5;;;1;";

/*
 * The same for the motion vectors (17.2), and how likely a block that did not
 * move is, by its neighbours above and on the left: none, one of them, all (the
 * first column of mode_contexts, rows 0, 2 and 5).
 */
var MLR_VP8_VECTORS_STAY = [ 237, 246, 253, 253, 254, 254, 254, 254, 254, 254, 254, 254, 254, 254, 250, 250, 252, 254, 254,
                             231, 243, 245, 253, 254, 254, 254, 254, 254, 254, 254, 254, 254, 254, 251, 251, 254, 254, 254 ];
var MLR_VP8_STILL = [ 7, 135, 234 ];

// ----------------------------------------------------------------------------
// The frame "as before"
// ----------------------------------------------------------------------------

/*
 * Writes yes and no, each with the probability (of 256) that it is no, in as
 * many bits as that is worth (RFC 6386, 7.3).
 */
var MLRVP8Writer = class
{
   constructor()
   {
      this.bytes = [];
      this.m_Range = 255;
      this.m_Bottom = 0;
      this.m_Bits = 24;
   }

   put( yes, probability )
   {
      const split = 1 + (((this.m_Range - 1)*probability) >> 8);
      if ( yes )
      {
         this.m_Bottom += split;
         this.m_Range -= split;
      }
      else
         this.m_Range = split;
      while ( this.m_Range < 128 )
      {
         this.m_Range *= 2;
         if ( this.m_Bottom >= 2147483648 )
         {
            // (a carry into the bytes that are written already)
            let k = this.bytes.length - 1;
            for ( ; this.bytes[k] === 255; --k )
               this.bytes[k] = 0;
            ++this.bytes[k];
            this.m_Bottom -= 2147483648;
         }
         this.m_Bottom *= 2;
         if ( --this.m_Bits === 0 )
         {
            this.bytes.push( Math.floor( this.m_Bottom/16777216 ) );
            this.m_Bottom %= 16777216;
            this.m_Bits = 8;
         }
      }
   }

   /*
    * A number of so many bits, the highest first.
    */
   number( value, bits )
   {
      for ( let k = bits - 1; k >= 0; --k )
         this.put( ((value >> k) & 1) === 1, 128 );
   }

   end()
   {
      this.number( 0, 32 );
      return this.bytes;
   }
};

/*
 * The VP8 frame that repeats the one before it; version: the key frame's (three
 * bits of its first byte).
 */
function MLRVP8Repeat( width, height, version )
{
   const w = new MLRVP8Writer();
   w.number( 0, 1 );       // no segments
   w.number( 0, 10 );      // the loop filter: off
   w.number( 0, 1 );
   w.number( 0, 2 );       // one part of coefficients
   w.number( 0, 7 + 5 );   // the quantisers: of no use here
   w.number( 0, 2 + 4 );   // the two other reference frames stay as they are
   w.number( 0, 2 );       // (no signs turned)
   w.number( 0, 1 );       // the probabilities are for this frame only
   w.number( 1, 1 );       // it takes the place of the last frame
   const rows = MLR_VP8_COEFFICIENTS_STAY.split( ";" );
   for ( const row of rows )
   {
      const p = (row.length > 0) ? row.split( " " ).map( Number ) : [];
      for ( let k = 0; k < 11; ++k )
         w.put( false, 255 - ((k < p.length) ? p[k] : 0) );
   }
   w.number( 1, 1 );       // blocks can be without coefficients,
   w.number( 1, 8 );       // and all are
   w.number( 1, 8 );       // none is drawn anew,
   w.number( 255, 8 );     // all come from the last frame
   w.number( 128, 8 );
   w.number( 0, 2 );
   for ( const p of MLR_VP8_VECTORS_STAY )
      w.put( false, p );
   const across = Math.ceil( width/16 );
   const down = Math.ceil( height/16 );
   for ( let y = 0; y < down; ++y )
      for ( let x = 0; x < across; ++x )
      {
         w.put( true, 1 );
         w.put( true, 1 );
         w.put( false, 255 );
         w.put( false, MLR_VP8_STILL[(x > 0 && y > 0) ? 2 : ((x > 0 || y > 0) ? 1 : 0)] );
      }
   const head = w.end();
   // (not a key frame, shown, the length of the part above; then the part of the coefficients, with none)
   const tag = 1 + 2*version + 16 + 32*head.length;
   return Uint8Array.from( [ tag & 255, (tag >> 8) & 255, (tag >> 16) & 255, ...head, 0, 0, 0, 0 ] );
}

// ----------------------------------------------------------------------------
// The file
// ----------------------------------------------------------------------------

/*
 * The VP8 key frame of a lossy WebP file: { width, height, data }.
 */
function MLRWebMPicture( bytes )
{
   const r = MLRWebPRead( bytes );
   for ( let at = 0; at < r.data.length; )
   {
      const length = MLRWebPNumber( r.data, at + 4, 4 );
      if ( MLRWebPText( r.data, at ) === "VP8 " )
         return { width: r.width, height: r.height, data: r.data.slice( at + 8, at + 8 + length ) };
      at += 8 + length + (length & 1);
   }
   throw new Error( "MLRWebMPicture(): not a lossy picture" );
}

/*
 * A number in as many bytes as it needs, or in so many; the highest first.
 */
function MLRWebMNumber( value, bytes )
{
   const out = [];
   for ( let v = value; (bytes > 0) ? out.length < bytes : (v > 0 || out.length === 0); v = Math.floor( v/256 ) )
      out.unshift( v % 256 );
   return out;
}

/*
 * An element: its id (as hexadecimal digits), its length and its contents, a list
 * of arrays of bytes and of other elements. Returns { length, parts }.
 */
function MLRWebMElement( id, ...contents )
{
   const parts = [];
   let length = 0;
   for ( const c of contents )
   {
      length += c.length;
      if ( c.parts !== undefined )
         for ( const p of c.parts )
            parts.push( p );
      else
         parts.push( c );
   }
   // (the length: its first set bit says how many bytes it takes; all ones are kept for "unknown")
   let n = 1;
   while ( length >= Math.pow( 2, 7*n ) - 1 )
      ++n;
   const size = MLRWebMNumber( length, n );
   size[0] += Math.pow( 2, 8 - n );
   const head = id.match( /../g ).map( t => parseInt( t, 16 ) ).concat( size );
   return { length: head.length + length, parts: [ head ].concat( parts ) };
}

/*
 * The video. frames: [ { bytes (a lossy WebP file), seconds } ], all of one size;
 * rounds: how often they are shown one after the other.
 */
function MLRWebMVideo( frames, rounds )
{
   if ( frames.length === 0 )
      throw new Error( "MLRWebMVideo(): no frames" );
   const pictures = [];
   for ( const f of frames )
   {
      const before = frames.findIndex( g => g.bytes === f.bytes );
      pictures.push( (before < pictures.length) ? pictures[before] : MLRWebMPicture( f.bytes ) );
   }
   const w = pictures[0].width;
   const h = pictures[0].height;
   if ( pictures.some( p => p.width !== w || p.height !== h ) )
      throw new Error( "MLRWebMVideo(): the frames differ in size" );
   const E = MLRWebMElement;
   const N = v => MLRWebMNumber( v, 0 );
   const T = s => Array.from( s, c => c.charCodeAt( 0 ) );
   const step = 1000/MLR_WEBM_RATE;
   const repeats = {};
   const Repeat = p =>
   {
      const version = (p.data[0] >> 1) & 7;
      if ( repeats[version] === undefined )
         repeats[version] = MLRVP8Repeat( w, h, version );
      return repeats[version];
   };
   // each picture is a cluster (its time in ms, then the frames with theirs from there on), and a
   // new one begins where a frame's time would not fit into 16 bits
   const clusters = [];    // { at (in frames), key, element }
   let at = 0;
   let time = 0;
   for ( let r = 0; r < rounds; ++r )
      pictures.forEach( ( p, k ) =>
      {
         time += frames[k].seconds;
         const to = Math.max( at + 1, Math.round( time*MLR_WEBM_RATE ) );
         for ( let from = at; from < to; )
         {
            const n = Math.min( to - from, Math.floor( 32000/step ) );
            const blocks = [];
            for ( let i = 0; i < n; ++i )
            {
               const key = from + i === at;
               blocks.push( E( "a3", [ 0x81, ...MLRWebMNumber( step*i, 2 ), key ? 0x80 : 0 ], key ? p.data : Repeat( p ) ) );
            }
            clusters.push( { at: from, key: from === at, element: E( "1f43b675", E( "e7", N( step*from ) ), ...blocks ) } );
            from += n;
         }
         at = to;
      } );
   const duration = new DataView( new ArrayBuffer( 8 ) );
   duration.setFloat64( 0, step*at );
   const app = T( "MLR Compare" );
   const info = E( "1549a966", E( "2ad7b1", N( 1000000 ) ), E( "4489", new Uint8Array( duration.buffer ) ), E( "4d80", app ), E( "5741", app ) );
   // (the colours are those of WebP: BT.601 from 16 to 235, on sRGB's primaries and curve)
   const colour = E( "55b0", E( "55b1", N( 6 ) ), E( "55b9", N( 1 ) ), E( "55ba", N( 13 ) ), E( "55bb", N( 1 ) ) );
   const track = E( "1654ae6b", E( "ae", E( "d7", N( 1 ) ), E( "73c5", N( 1 ) ), E( "83", N( 1 ) ), E( "9c", N( 0 ) ), E( "86", T( "V_VP8" ) ),
                                         E( "23e383", N( 1000000*step ) ), E( "e0", E( "b0", N( w ) ), E( "ba", N( h ) ), colour ) ) );
   // the places of the key frames, to jump to
   const keys = clusters.filter( c => c.key );
   const Cues = places => E( "1c53bb6b", ...keys.map( ( c, k ) => E( "bb", E( "b3", N( step*c.at ) ), E( "b7", E( "f7", N( 1 ) ), E( "f1", MLRWebMNumber( places[k], 6 ) ) ) ) ) );
   let place = info.length + track.length + Cues( keys.map( () => 0 ) ).length;
   const places = [];
   for ( const c of clusters )
   {
      if ( c.key )
         places.push( place );
      place += c.element.length;
   }
   const file = [ E( "1a45dfa3", E( "4286", N( 1 ) ), E( "42f7", N( 1 ) ), E( "42f2", N( 4 ) ), E( "42f3", N( 8 ) ), E( "4282", T( "webm" ) ), E( "4287", N( 4 ) ), E( "4285", N( 2 ) ) ),
                  E( "18538067", info, track, Cues( places ), ...clusters.map( c => c.element ) ) ];
   const out = new Uint8Array( file[0].length + file[1].length );
   let q = 0;
   for ( const e of file )
      for ( const p of e.parts )
      {
         out.set( p, q );
         q += p.length;
      }
   return out;
}

#endif   // __MLRAnimWebM_js

// ----------------------------------------------------------------------------
// EOF MLRAnimWebM.js - Released 2026-12-29
// ----------------------------------------------------------------------------
