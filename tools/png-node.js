// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// png-node.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Minimal 8-bit PNG encoder (greyscale or RGB) for previews, using only
 * node:zlib. Every row uses filter type 0. Since M8 also a decoder for
 * non-interlaced greyscale PNGs (the stroke masks of the local harness).
 */

"use strict";

const fs = require( "node:fs" );
const zlib = require( "node:zlib" );

const PNG_SIGNATURE = Buffer.from( [ 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A ] );

let s_crcTable = null;

/*
 * CRC-32 (ISO 3309, as PNG uses it) of a byte array.
 */
function CRC32( bytes )
{
   if ( s_crcTable === null )
   {
      s_crcTable = new Uint32Array( 256 );
      for ( let n = 0; n < 256; ++n )
      {
         let c = n;
         for ( let k = 0; k < 8; ++k )
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
         s_crcTable[n] = c >>> 0;
      }
   }
   let c = 0xFFFFFFFF;
   for ( let i = 0; i < bytes.length; ++i )
      c = s_crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
   return (c ^ 0xFFFFFFFF) >>> 0;
}

function Chunk( type, data )
{
   const head = Buffer.alloc( 8 );
   head.writeUInt32BE( data.length, 0 );
   head.write( type, 4, "latin1" );
   const crc = Buffer.alloc( 4 );
   crc.writeUInt32BE( CRC32( Buffer.concat( [ head.subarray( 4 ), data ] ) ), 0 );
   return Buffer.concat( [ head, data, crc ] );
}

/*
 * Encodes width x height pixels of 1 (grey) or 3 (RGB) interleaved 8-bit
 * channels, row-major, as a PNG file image. Returns a Buffer.
 */
function EncodePNG( width, height, channels, pixels )
{
   if ( channels !== 1 && channels !== 3 )
      throw new Error( "EncodePNG(): channels must be 1 or 3" );
   if ( pixels.length !== width*height*channels )
      throw new Error( "EncodePNG(): expected " + width*height*channels + " bytes, got " + pixels.length );
   const ihdr = Buffer.alloc( 13 );
   ihdr.writeUInt32BE( width, 0 );
   ihdr.writeUInt32BE( height, 4 );
   ihdr[8] = 8;                          // bit depth
   ihdr[9] = (channels === 3) ? 2 : 0;   // colour type: RGB or greyscale
   ihdr[10] = 0;                         // deflate
   ihdr[11] = 0;                         // adaptive filtering
   ihdr[12] = 0;                         // no interlace
   const stride = width*channels;
   const raw = Buffer.alloc( (stride + 1)*height );
   for ( let y = 0; y < height; ++y )
   {
      raw[y*(stride + 1)] = 0;
      for ( let i = 0; i < stride; ++i )
         raw[y*(stride + 1) + 1 + i] = pixels[y*stride + i];
   }
   return Buffer.concat( [
      PNG_SIGNATURE,
      Chunk( "IHDR", ihdr ),
      Chunk( "IDAT", zlib.deflateSync( raw, { level: 9 } ) ),
      Chunk( "IEND", Buffer.alloc( 0 ) )
   ] );
}

function WritePNG( filePath, width, height, channels, pixels )
{
   fs.writeFileSync( filePath, EncodePNG( width, height, channels, pixels ) );
}

/*
 * Decodes a non-interlaced greyscale PNG of bit depth 1, 8 or 16 (M8: the
 * stroke masks of the local harness). Returns { width, height, depth,
 * values: Uint8Array | Uint16Array } with one sample per pixel, row-major
 * (bit depth 1: 0 or 1).
 */
function DecodePNG( buffer )
{
   if ( !buffer.subarray( 0, 8 ).equals( PNG_SIGNATURE ) )
      throw new Error( "DecodePNG(): not a PNG file" );
   let width = 0;
   let height = 0;
   let depth = 0;
   let type = -1;
   const idat = [];
   for ( let p = 8; p < buffer.length; )
   {
      const length = buffer.readUInt32BE( p );
      const name = buffer.toString( "latin1", p + 4, p + 8 );
      const data = buffer.subarray( p + 8, p + 8 + length );
      if ( name === "IHDR" )
      {
         width = data.readUInt32BE( 0 );
         height = data.readUInt32BE( 4 );
         depth = data[8];
         type = data[9];
         if ( data[12] !== 0 )
            throw new Error( "DecodePNG(): interlaced images are not supported" );
      }
      else if ( name === "IDAT" )
         idat.push( data );
      else if ( name === "IEND" )
         break;
      p += 12 + length;
   }
   if ( type !== 0 || [ 1, 8, 16 ].indexOf( depth ) < 0 )
      throw new Error( "DecodePNG(): only greyscale at 1, 8 or 16 bits is supported (type " + type + ", depth " + depth + ")" );
   const raw = zlib.inflateSync( Buffer.concat( idat ) );
   const bpp = Math.max( 1, depth/8 );
   const stride = Math.ceil( width*depth/8 );
   const rows = Buffer.alloc( stride*height );
   const prev = Buffer.alloc( stride );
   for ( let y = 0; y < height; ++y )
   {
      const filter = raw[y*(stride + 1)];
      const line = raw.subarray( y*(stride + 1) + 1, (y + 1)*(stride + 1) );
      const out = rows.subarray( y*stride, (y + 1)*stride );
      const up = (y > 0) ? rows.subarray( (y - 1)*stride, y*stride ) : prev;
      for ( let i = 0; i < stride; ++i )
      {
         const a = (i >= bpp) ? out[i - bpp] : 0;
         const b = up[i];
         const c = (i >= bpp) ? up[i - bpp] : 0;
         let v = line[i];
         if ( filter === 1 )
            v += a;
         else if ( filter === 2 )
            v += b;
         else if ( filter === 3 )
            v += (a + b) >> 1;
         else if ( filter === 4 )
         {
            const q = a + b - c;
            const pa = Math.abs( q - a );
            const pb = Math.abs( q - b );
            const pc = Math.abs( q - c );
            v += (pa <= pb && pa <= pc) ? a : ((pb <= pc) ? b : c);
         }
         out[i] = v & 0xFF;
      }
   }
   const values = (depth === 16) ? new Uint16Array( width*height ) : new Uint8Array( width*height );
   for ( let y = 0; y < height; ++y )
      for ( let x = 0; x < width; ++x )
      {
         const o = y*stride;
         if ( depth === 1 )
            values[y*width + x] = (rows[o + (x >> 3)] >> (7 - (x & 7))) & 1;
         else if ( depth === 8 )
            values[y*width + x] = rows[o + x];
         else
            values[y*width + x] = rows.readUInt16BE( o + 2*x );
      }
   return { width, height, depth, values };
}

function ReadPNG( filePath )
{
   return DecodePNG( fs.readFileSync( filePath ) );
}

module.exports = { CRC32, EncodePNG, WritePNG, DecodePNG, ReadPNG, PNG_SIGNATURE };

// ----------------------------------------------------------------------------
// EOF png-node.js - Released 2026-12-30
