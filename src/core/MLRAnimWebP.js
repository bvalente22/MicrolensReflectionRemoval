// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAnimWebP.js - Released 2026-12-29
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
 * MLR BeforeAfter, animated WebP (design section 15, D417): single WebP files,
 * as PixInsight writes them, put together into one animated file. The pictures
 * inside are not touched, so nothing is compressed twice.
 *
 * The container is RIFF: chunks of a four-letter name, a length (32 bits, the
 * lowest byte first) and the data, filled up to an even length. An animated
 * file holds VP8X (what it has, the size), ANIM (the background and the
 * number of rounds) and one ANMF per frame, with the frame's picture chunks
 * inside (RFC 9649).
 */

#ifndef __MLRAnimWebP_js
#define __MLRAnimWebP_js

#define MLR_WEBP_SIDE_MAX     16383   // the largest side of a picture
#define MLR_WEBP_ANIMATED     0x02    // VP8X's flags
#define MLR_WEBP_ALPHA        0x10
#define MLR_WEBP_NO_BLEND     0x02    // ANMF's: the frame replaces what was there

function MLRWebPText( bytes, at )
{
   return String.fromCharCode( bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3] );
}

function MLRWebPNumber( bytes, at, n )
{
   let v = 0;
   for ( let k = n - 1; k >= 0; --k )
      v = 256*v + bytes[at + k];
   return v;
}

function MLRWebPPut( bytes, at, value, n )
{
   for ( let k = 0; k < n; ++k )
   {
      bytes[at + k] = value % 256;
      value = Math.floor( value/256 );
   }
}

function MLRWebPPutText( bytes, at, text )
{
   for ( let k = 0; k < text.length; ++k )
      bytes[at + k] = text.charCodeAt( k );
}

/*
 * One still WebP file: { width, height, alpha, data (its picture chunks, with
 * their names and lengths, as they go into a frame) }. Throws on anything else.
 */
function MLRWebPRead( bytes )
{
   if ( bytes.length < 20 || MLRWebPText( bytes, 0 ) !== "RIFF" || MLRWebPText( bytes, 8 ) !== "WEBP" )
      throw new Error( "MLRWebPRead(): not a WebP file" );
   const end = Math.min( bytes.length, 8 + MLRWebPNumber( bytes, 4, 4 ) );
   const parts = [];
   let picture = null;
   let alpha = false;
   for ( let at = 12; at + 8 <= end; )
   {
      const name = MLRWebPText( bytes, at );
      const length = MLRWebPNumber( bytes, at + 4, 4 );
      const data = at + 8;
      if ( data + length > end )
         throw new Error( "MLRWebPRead(): the file is cut short" );
      if ( name === "ANMF" )
         throw new Error( "MLRWebPRead(): the file is animated already" );
      if ( name === "ALPH" )
      {
         parts.push( [ at, length ] );
         alpha = true;
      }
      else if ( name === "VP8 " )
      {
         // after the 3 bytes of the frame's tag, 9d 01 2a, then the two sides
         if ( bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 || bytes[data + 5] !== 0x2a )
            throw new Error( "MLRWebPRead(): not a key frame" );
         picture = { width: MLRWebPNumber( bytes, data + 6, 2 ) & 0x3fff, height: MLRWebPNumber( bytes, data + 8, 2 ) & 0x3fff };
         parts.push( [ at, length ] );
      }
      else if ( name === "VP8L" )
      {
         if ( bytes[data] !== 0x2f )
            throw new Error( "MLRWebPRead(): not a lossless picture" );
         const b = MLRWebPNumber( bytes, data + 1, 4 );
         picture = { width: (b % 16384) + 1, height: (Math.floor( b/16384 ) % 16384) + 1 };
         alpha = alpha || Math.floor( b/268435456 ) % 2 === 1;
         parts.push( [ at, length ] );
      }
      if ( picture !== null )
         break;
      at = data + length + (length & 1);
   }
   if ( picture === null )
      throw new Error( "MLRWebPRead(): no picture in the file" );
   const total = parts.reduce( ( s, p ) => s + 8 + p[1] + (p[1] & 1), 0 );
   const out = new Uint8Array( total );
   let q = 0;
   for ( const [ at, length ] of parts )
   {
      for ( let k = 0; k < 8 + length; ++k )
         out[q + k] = bytes[at + k];
      q += 8 + length + (length & 1);
   }
   return { width: picture.width, height: picture.height, alpha, data: out };
}

/*
 * The animated file. frames: [ { bytes (a still WebP file), seconds } ], all of
 * one size; rounds: how often it plays (0: without end).
 */
function MLRWebPAnimation( frames, rounds )
{
   if ( frames.length === 0 )
      throw new Error( "MLRWebPAnimation(): no frames" );
   const read = frames.map( f => MLRWebPRead( f.bytes ) );
   const w = read[0].width;
   const h = read[0].height;
   if ( read.some( r => r.width !== w || r.height !== h ) )
      throw new Error( "MLRWebPAnimation(): the frames differ in size" );
   const size = 12 + 18 + 14 + read.reduce( ( s, r ) => s + 8 + 16 + r.data.length, 0 );
   const out = new Uint8Array( size );
   MLRWebPPutText( out, 0, "RIFF" );
   MLRWebPPut( out, 4, size - 8, 4 );
   MLRWebPPutText( out, 8, "WEBPVP8X" );
   MLRWebPPut( out, 16, 10, 4 );
   out[20] = MLR_WEBP_ANIMATED | (read.some( r => r.alpha ) ? MLR_WEBP_ALPHA : 0);
   MLRWebPPut( out, 24, w - 1, 3 );
   MLRWebPPut( out, 27, h - 1, 3 );
   MLRWebPPutText( out, 30, "ANIM" );
   MLRWebPPut( out, 34, 6, 4 );
   // (the background: black, opaque; as blue, green, red, alpha)
   out[41] = 255;
   MLRWebPPut( out, 42, (rounds > 0) ? rounds : 0, 2 );
   let at = 44;
   read.forEach( ( r, k ) =>
   {
      MLRWebPPutText( out, at, "ANMF" );
      MLRWebPPut( out, at + 4, 16 + r.data.length, 4 );
      // (its place, 0, 0, stays 0)
      MLRWebPPut( out, at + 14, w - 1, 3 );
      MLRWebPPut( out, at + 17, h - 1, 3 );
      MLRWebPPut( out, at + 20, Math.round( 1000*frames[k].seconds ), 3 );
      out[at + 23] = MLR_WEBP_NO_BLEND;
      out.set( r.data, at + 24 );
      at += 24 + r.data.length;
   } );
   return out;
}

#endif   // __MLRAnimWebP_js

// ----------------------------------------------------------------------------
// EOF MLRAnimWebP.js - Released 2026-12-29
// ----------------------------------------------------------------------------
