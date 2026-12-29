// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// png-node.test.js - Released 2026-11-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Tests of the PNG decoder of tools/png-node.js (M8, the local harness's
 * stroke masks): an 8-bit round trip through the encoder, and a hand-made
 * 1-bit image with every filter type.
 */

"use strict";

const zlib = require( "node:zlib" );
const { assert, Test } = require( "./harness.js" );
const PNG = require( "../../tools/png-node.js" );

Test( "an 8-bit greyscale PNG decodes to what was encoded", () =>
{
   const W = 37;
   const H = 11;
   const pixels = new Uint8Array( W*H );
   for ( let i = 0; i < pixels.length; ++i )
      pixels[i] = (i*73 + 5) & 0xFF;
   const d = PNG.DecodePNG( PNG.EncodePNG( W, H, 1, pixels ) );
   assert.equal( d.width, W );
   assert.equal( d.height, H );
   assert.equal( d.depth, 8 );
   assert.deepEqual( Array.from( d.values ), Array.from( pixels ) );
} );

Test( "a 1-bit greyscale PNG with filters 0 to 4 decodes bit by bit", () =>
{
   const W = 13;
   const H = 5;
   const stride = Math.ceil( W/8 );
   const bits = [];
   const rows = [];
   for ( let y = 0; y < H; ++y )
   {
      const row = Buffer.alloc( stride );
      for ( let x = 0; x < W; ++x )
      {
         const b = ((x*7 + y*3) % 5 < 2) ? 1 : 0;
         bits.push( b );
         if ( b )
            row[x >> 3] |= 0x80 >> (x & 7);
      }
      rows.push( row );
   }
   // filter row y with type y (bpp 1 for bit depths below 8)
   const raw = [];
   for ( let y = 0; y < H; ++y )
   {
      const f = y;
      const line = Buffer.alloc( stride );
      for ( let i = 0; i < stride; ++i )
      {
         const a = (i >= 1) ? rows[y][i - 1] : 0;
         const b = (y > 0) ? rows[y - 1][i] : 0;
         const c = (i >= 1 && y > 0) ? rows[y - 1][i - 1] : 0;
         let p = 0;
         if ( f === 1 )
            p = a;
         else if ( f === 2 )
            p = b;
         else if ( f === 3 )
            p = (a + b) >> 1;
         else if ( f === 4 )
         {
            const q = a + b - c;
            const pa = Math.abs( q - a );
            const pb = Math.abs( q - b );
            const pc = Math.abs( q - c );
            p = (pa <= pb && pa <= pc) ? a : ((pb <= pc) ? b : c);
         }
         line[i] = (rows[y][i] - p) & 0xFF;
      }
      raw.push( Buffer.from( [ f ] ), line );
   }
   const ihdr = Buffer.alloc( 13 );
   ihdr.writeUInt32BE( W, 0 );
   ihdr.writeUInt32BE( H, 4 );
   ihdr[8] = 1;
   function Chunk( type, data )
   {
      const head = Buffer.alloc( 8 );
      head.writeUInt32BE( data.length, 0 );
      head.write( type, 4, "latin1" );
      const crc = Buffer.alloc( 4 );
      crc.writeUInt32BE( PNG.CRC32( Buffer.concat( [ head.subarray( 4 ), data ] ) ), 0 );
      return Buffer.concat( [ head, data, crc ] );
   }
   const file = Buffer.concat( [ PNG.PNG_SIGNATURE, Chunk( "IHDR", ihdr ), Chunk( "IDAT", zlib.deflateSync( Buffer.concat( raw ) ) ),
                                 Chunk( "IEND", Buffer.alloc( 0 ) ) ] );
   const d = PNG.DecodePNG( file );
   assert.equal( d.depth, 1 );
   assert.deepEqual( Array.from( d.values ), bits );
} );

// ----------------------------------------------------------------------------
// EOF png-node.test.js - Released 2026-11-29
