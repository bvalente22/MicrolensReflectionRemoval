// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// MLRAnimGif.test.js - Released 2026-12-29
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
 * Tests of MLR BeforeAfter's GIF files (design section 15; MLRAnimGif.js), read
 * back by a reader of the test's own: the blocks, the times, the LZW codes over
 * every change of their length, the shared colours, and that a place that does
 * not change keeps its colour in every frame.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const G = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRAnimGif.js" ) ).context;

/*
 * The entries of one picture from its LZW codes, by the format's own rules.
 */
function Unpack( data, minimum, count )
{
   const CLEAR = 1 << minimum;
   let size = minimum + 1;
   let table = null;
   let last = null;
   const out = [];
   const Fresh = () =>
   {
      table = [];
      for ( let k = 0; k < CLEAR; ++k )
         table.push( [ k ] );
      table.push( null, null );
      size = minimum + 1;
      last = null;
   };
   Fresh();
   let bits = 0;
   let have = 0;
   let at = 0;
   for ( ;; )
   {
      while ( have < size )
      {
         assert.ok( at < data.length, "the codes end without the end code" );
         bits += data[at++]*2**have;
         have += 8;
      }
      const code = bits % 2**size;
      bits = Math.floor( bits/2**size );
      have -= size;
      if ( code === CLEAR )
      {
         Fresh();
         continue;
      }
      if ( code === CLEAR + 1 )
         break;
      let s;
      if ( last === null )
         s = table[code];
      else
      {
         assert.ok( code <= table.length, "a code not yet known: " + code + " of " + table.length );
         s = (code < table.length) ? table[code] : last.concat( last[0] );
         if ( table.length < 4096 )
            table.push( last.concat( s[0] ) );
         if ( table.length === 2**size && size < 12 )
            ++size;
      }
      for ( const v of s )
         out.push( v );
      last = s;
   }
   assert.equal( out.length, count );
   assert.equal( at, data.length, "nothing after the end code" );
   return out;
}

/*
 * The whole file: { width, height, rounds, frames: [ { x, y, w, h, seconds,
 * pixels (0xRRGGBB of the whole picture as it is seen then) } ] }.
 */
function ReadGif( b )
{
   const u16 = at => b[at] + 256*b[at + 1];
   assert.equal( Buffer.from( b.slice( 0, 6 ) ).toString( "latin1" ), "GIF89a" );
   const width = u16( 6 );
   const height = u16( 8 );
   assert.equal( b[10], 0xf7 );
   const table = b.slice( 13, 13 + 768 );
   const screen = new Array( width*height ).fill( -1 );
   const frames = [];
   let rounds = null;
   let control = null;
   let at = 13 + 768;
   const Blocks = () =>
   {
      const out = [];
      while ( b[at] !== 0 )
      {
         out.push( ...b.slice( at + 1, at + 1 + b[at] ) );
         at += 1 + b[at];
      }
      ++at;
      return out;
   };
   while ( b[at] !== 0x3b )
   {
      if ( b[at] === 0x21 && b[at + 1] === 0xff )
      {
         at += 2;
         const d = Blocks();
         assert.equal( Buffer.from( d.slice( 0, 11 ) ).toString( "latin1" ), "NETSCAPE2.0" );
         rounds = d[12] + 256*d[13];
      }
      else if ( b[at] === 0x21 && b[at + 1] === 0xf9 )
      {
         at += 2;
         const d = Blocks();
         control = { stays: ((d[0] >> 2) & 7) === 1, clear: (d[0] & 1) ? d[3] : -1, seconds: (d[1] + 256*d[2])/100 };
      }
      else
      {
         assert.equal( b[at], 0x2c, "a picture at " + at );
         const [ x, y, w, h ] = [ u16( at + 1 ), u16( at + 3 ), u16( at + 5 ), u16( at + 7 ) ];
         assert.equal( b[at + 9], 0 );
         const minimum = b[at + 10];
         at += 11;
         const entries = Unpack( Blocks(), minimum, w*h );
         assert.ok( control.stays );
         entries.forEach( ( e, q ) =>
         {
            if ( e !== control.clear )
               screen[(y + Math.floor( q/w ))*width + x + q % w] = (table[3*e] << 16) | (table[3*e + 1] << 8) | table[3*e + 2];
         } );
         frames.push( { x, y, w, h, seconds: control.seconds, pixels: screen.slice() } );
      }
   }
   assert.equal( at, b.length - 1 );
   return { width, height, rounds, frames };
}

function Random( seed )
{
   let s = seed;
   return () => (s = (s*48271) % 2147483647)/2147483647;
}

function Grey( n, value )
{
   return new Uint32Array( n ).map( ( v, q ) => (0xff000000 | (0x010101*value( q ))) >>> 0 );
}

const Deviation = ( a, b ) => Math.max( ...[ 16, 8, 0 ].map( s => Math.abs( ((a >> s) & 255) - ((b >> s) & 255) ) ) );

Test( "BeforeAfter GIF: grey frames come back within one step, with their times, for ever", () =>
{
   const w = 90;
   const h = 50;
   const random = Random( 5 );
   const frames = [ Grey( w*h, () => Math.floor( 256*random() ) ), Grey( w*h, q => q % 256 ), Grey( w*h, () => 0 ) ];
   const g = ReadGif( G.MLRGifAnimation( [ 1, 0.25, 12.34 ], k => frames[k], w, h, 0 ) );
   assert.deepEqual( [ g.width, g.height, g.rounds, g.frames.length ], [ w, h, 0, 3 ] );
   assert.deepEqual( g.frames.map( f => f.seconds ), [ 1, 0.25, 12.34 ] );
   g.frames.forEach( ( f, k ) => f.pixels.forEach( ( v, q ) => assert.ok( Deviation( v, frames[k][q] ) <= 1, k + ": " + q ) ) );
} );

Test( "BeforeAfter GIF: the codes are right at every length, whatever number of them ends the picture", () =>
{
   // (the last codes just before, at and after each change of the length, and past a full table)
   const random = Random( 11 );
   const noise = Array.from( { length: 9000 }, () => Math.floor( 255*random() ) );
   const Codes = n =>
   {
      const out = new G.MLRGifBytes();
      G.MLRGifCompress( Uint8Array.from( noise.slice( 0, n ) ), out );
      const b = out.bytes();
      const data = [];
      let at = 1;
      for ( ; b[at] !== 0; at += 1 + b[at] )
         data.push( ...b.slice( at + 1, at + 1 + b[at] ) );
      assert.equal( at, b.length - 1 );
      assert.deepEqual( Unpack( data, b[0], n ), noise.slice( 0, n ) );
   };
   for ( const middle of [ 1, 255, 767, 1800, 3850, 4000, 4400 ] )
      for ( let n = Math.max( 1, middle - 6 ); n < middle + 6; ++n )
         Codes( n );
   for ( let n = 1; n < 9000; n += 97 )
      Codes( n );
} );

Test( "BeforeAfter GIF: long even runs, a string that begins and ends alike", () =>
{
   const w = 300;
   const h = 200;
   const frames = [ Grey( w*h, () => 77 ), Grey( w*h, q => (q % 2 === 0) ? 10 : 200 ) ];
   const g = ReadGif( G.MLRGifAnimation( [ 1, 1 ], k => frames[k], w, h, 0 ) );
   assert.ok( g.frames[0].pixels.every( v => Deviation( v, 0x4d4d4d ) <= 1 ) );
   assert.ok( g.frames[1].pixels.every( ( v, q ) => Deviation( v, frames[1][q] ) <= 1 ) );
} );

Test( "BeforeAfter GIF: only what changed is written, and the rest does not flicker", () =>
{
   const w = 64;
   const h = 48;
   const random = Random( 3 );
   const colour = new Uint32Array( w*h ).map( () => (0xff000000 | Math.floor( 0xffffff*random() )) >>> 0 );
   const other = colour.slice();
   for ( let y = 10; y < 20; ++y )
      for ( let x = 30; x < 44; ++x )
         other[y*w + x] = 0xffffffff;
   const g = ReadGif( G.MLRGifAnimation( [ 1, 1, 1 ], k => [ colour, other, other ][k], w, h, 0 ) );
   assert.deepEqual( [ g.frames[1].x, g.frames[1].y, g.frames[1].w, g.frames[1].h ], [ 30, 10, 14, 10 ] );
   assert.deepEqual( [ g.frames[2].w, g.frames[2].h ], [ 1, 1 ], "a frame like the one before still has its time" );
   for ( let q = 0; q < w*h; ++q )
      if ( other[q] === colour[q] )
         assert.equal( g.frames[1].pixels[q], g.frames[0].pixels[q] );
   assert.deepEqual( g.frames[2].pixels, g.frames[1].pixels );
} );

Test( "BeforeAfter GIF: smooth colours keep their colour on the average over a few pixels", () =>
{
   const w = 128;
   const h = 96;
   const Frame = k => new Uint32Array( w*h ).map( ( v, q ) =>
   {
      const x = q % w;
      const y = Math.floor( q/w );
      return (0xff000000 | (Math.round( 40 + 1.4*x ) << 16) | (Math.round( 30 + 1.5*y ) << 8) | Math.round( 60 + 0.5*x + 0.5*y + 20*k )) >>> 0;
   } );
   const frames = [ Frame( 0 ), Frame( 1 ) ];
   const g = ReadGif( G.MLRGifAnimation( [ 1, 1 ], k => frames[k], w, h, 0 ) );
   let worst = 0;
   for ( let k = 0; k < 2; ++k )
      for ( let y = 0; y < h; y += 8 )
         for ( let x = 0; x < w; x += 8 )
            for ( const s of [ 16, 8, 0 ] )
            {
               let d = 0;
               for ( let j = 0; j < 8; ++j )
                  for ( let i = 0; i < 8; ++i )
                  {
                     const q = (y + j)*w + x + i;
                     d += ((g.frames[k].pixels[q] >> s) & 255) - ((frames[k][q] >> s) & 255);
                  }
               worst = Math.max( worst, Math.abs( d/64 ) );
            }
   assert.ok( worst < 6, "at most " + worst.toFixed( 1 ) + " levels off" );
} );

Test( "BeforeAfter GIF: a few flat colours are kept as they are", () =>
{
   const colours = [ 0xff000000, 0xffffffff, 0xff2060a0, 0xffd08020 ];
   const pixels = new Uint32Array( 40*40 ).map( ( v, q ) => colours[Math.floor( q/400 )] );
   const g = ReadGif( G.MLRGifAnimation( [ 0.5 ], () => pixels, 40, 40, 0 ) );
   g.frames[0].pixels.forEach( ( v, q ) => assert.equal( v, pixels[q] & 0xffffff ) );
} );

Test( "BeforeAfter GIF: no frames, or a size it cannot have, is refused", () =>
{
   assert.throws( () => G.MLRGifAnimation( [], () => null, 10, 10, 0 ), /no frames/ );
   assert.throws( () => G.MLRGifAnimation( [ 1 ], () => null, 70000, 10, 0 ), /size/ );
} );

// ----------------------------------------------------------------------------
// EOF MLRAnimGif.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
