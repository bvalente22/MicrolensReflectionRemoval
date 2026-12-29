// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// MLRAnimWebM.test.js - Released 2026-12-29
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
 * Tests of MLR Compare's WebM video (design section 15, D426; MLRAnimWebM.js):
 * the file is read back by a reader of elements, and the frame "as before" by a
 * reader of yes and no, both written here from RFC 8794 and RFC 6386. That other
 * programs show it is checked on the files of tests/pi/MLRCompareTests.js
 * (tests/pi/check-animations.py, with ffmpeg).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRAnimWebM.js" ) ).context;

const Text = s => Array.from( s, c => c.charCodeAt( 0 ) );
const U32 = v => [ v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255 ];
const Chunk = ( name, data ) => [ ...Text( name ), ...U32( data.length ), ...data, ...((data.length & 1) ? [ 0 ] : []) ];
const File = chunks => Uint8Array.from( [ ...Text( "RIFF" ), ...U32( 4 + chunks.length ), ...Text( "WEBP" ), ...chunks ] );
const Key = ( w, h, rest ) => [ 0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8, ...rest ];
const Lossy = ( w, h, rest ) => File( Chunk( "VP8 ", Key( w, h, rest ) ) );

const MASTERS = [ "1a45dfa3", "18538067", "1549a966", "1654ae6b", "ae", "e0", "55b0", "1c53bb6b", "bb", "b7", "1f43b675" ];
const Number_ = a => a.reduce( ( s, v ) => 256*s + v, 0 );

/*
 * The elements of a piece of a file: [ { id, at (of the element), data, in } ].
 */
function Elements( bytes, from, to )
{
   const out = [];
   for ( let at = from; at < to; )
   {
      const start = at;
      let n = 1;
      for ( let b = bytes[at]; (b & 0x80) === 0; b <<= 1 )
         ++n;
      const id = Buffer.from( bytes.slice( at, at + n ) ).toString( "hex" );
      at += n;
      let m = 1;
      for ( let b = bytes[at]; (b & 0x80) === 0; b <<= 1 )
         ++m;
      let length = bytes[at] & ((1 << (8 - m)) - 1);
      for ( let k = 1; k < m; ++k )
         length = 256*length + bytes[at + k];
      at += m;
      assert.ok( at + length <= to, id + " is longer than what holds it" );
      out.push( { id, at: start, from: at, data: Array.from( bytes.slice( at, at + length ) ), in: MASTERS.includes( id ) ? Elements( bytes, at, at + length ) : [] } );
      at += length;
   }
   return out;
}

const Find = ( list, id ) => list.filter( e => e.id === id );

/*
 * RFC 6386, 7.3: the reader of yes and no.
 */
class Reader
{
   constructor( bytes )
   {
      this.bytes = bytes;
      this.at = 2;
      this.value = 256*bytes[0] + bytes[1];
      this.range = 255;
      this.bits = 0;
   }

   read( probability )
   {
      const split = 1 + (((this.range - 1)*probability) >> 8);
      const yes = this.value >= 256*split;
      if ( yes )
      {
         this.range -= split;
         this.value -= 256*split;
      }
      else
         this.range = split;
      while ( this.range < 128 )
      {
         this.value *= 2;
         this.range *= 2;
         if ( ++this.bits === 8 )
         {
            this.bits = 0;
            this.value += this.bytes[this.at++] || 0;
         }
      }
      return yes;
   }

   number( bits )
   {
      let v = 0;
      for ( let k = 0; k < bits; ++k )
         v = 2*v + (this.read( 128 ) ? 1 : 0);
      return v;
   }
}

Test( "Compare WebM: yes and no come back as they were written, with every probability, also after a carry", () =>
{
   let s = 7;
   const Random = n => { s = (s*48271) % 2147483647; return s % n; };
   for ( let round = 0; round < 60; ++round )
   {
      const all = [];
      const w = new M.MLRVP8Writer();
      const often = [ 2, 20, 250 ][round % 3];
      for ( let k = 0; k < 700; ++k )
      {
         const q = [ Random( 256 ) < often, 1 + Random( 255 ) ];
         all.push( q );
         w.put( q[0], q[1] );
      }
      const r = new Reader( w.end() );
      assert.ok( all.every( q => r.read( q[1] ) === q[0] ), "round " + round );
   }
} );

Test( "Compare WebM: the frame 'as before' says so for every block, at sizes that are no multiple of 16 too", () =>
{
   const stay = Array.from( M.MLR_VP8_COEFFICIENTS_STAY.split( ";" ), row => { const p = (row === "") ? [] : row.split( " " ).map( Number ); return p.concat( new Array( 11 - p.length ).fill( 0 ) ); } ).flat();
   // (the table: its length, and its sum as in the RFC)
   assert.deepEqual( [ stay.length, stay.reduce( ( a, v ) => a + 255 - v, 0 ) ], [ 1056, 268469 ] );
   for ( const [ w, h, version ] of [ [ 900, 700, 0 ], [ 16, 16, 1 ], [ 1201, 17, 3 ], [ 5, 333, 0 ] ] )
   {
      const f = M.MLRVP8Repeat( w, h, version );
      const tag = f[0] + 256*f[1] + 65536*f[2];
      assert.deepEqual( [ tag & 1, (tag >> 1) & 7, (tag >> 4) & 1, tag >> 5 ], [ 1, version, 1, f.length - 7 ], "the head: not a key frame, shown" );
      const r = new Reader( f.slice( 3, f.length - 4 ) );
      assert.equal( r.number( 1 + 1 + 6 + 3 + 1 + 2 + 7 + 5 ), 0 );
      assert.equal( r.number( 2 + 4 + 2 + 1 ), 0 );
      assert.equal( r.number( 1 ), 1, "it becomes the last frame" );
      assert.ok( stay.every( v => !r.read( 255 - v ) ), "the coefficients' probabilities stay" );
      assert.equal( r.number( 1 ), 1 );
      const [ skip, inter, last ] = [ r.number( 8 ), r.number( 8 ), r.number( 8 ) ];
      r.number( 8 );
      assert.equal( r.number( 2 ), 0 );
      assert.ok( Array.from( M.MLR_VP8_VECTORS_STAY ).every( v => !r.read( v ) ), "the vectors'" );
      const across = Math.ceil( w/16 );
      for ( let k = 0; k < across*Math.ceil( h/16 ); ++k )
      {
         // what the neighbours above (2), on the left (2) and between (1) are worth
         const x = k % across, y = Math.floor( k/across );
         const worth = ((y > 0) ? 2 : 0) + ((x > 0) ? 2 : 0) + ((x > 0 && y > 0) ? 1 : 0);
         assert.deepEqual( [ r.read( skip ), r.read( inter ), r.read( last ), r.read( [ 7, 14, 135, 60, 159, 234 ][worth] ) ], [ true, true, false, false ], "block " + k );
      }
      assert.ok( f.length < 150, "short: " + f.length );
   }
} );

Test( "Compare WebM: the video read back: size, colours, times, rounds, the pictures as they are, and places to jump to", () =>
{
   const one = Lossy( 300, 200, [ 1, 2, 3 ] );
   const two = Lossy( 300, 200, [ 4, 5 ] );
   const b = M.MLRWebMVideo( [ { bytes: one, seconds: 0.5 }, { bytes: two, seconds: 0.07 }, { bytes: one, seconds: 40 } ], 2 );
   const top = Elements( b, 0, b.length );
   assert.deepEqual( top.map( e => e.id ), [ "1a45dfa3", "18538067" ] );
   assert.equal( Buffer.from( Find( top[0].in, "4282" )[0].data ).toString(), "webm" );
   const segment = top[1];
   assert.deepEqual( segment.in.slice( 0, 3 ).map( e => e.id ), [ "1549a966", "1654ae6b", "1c53bb6b" ] );
   const info = segment.in[0].in;
   assert.equal( Number_( Find( info, "2ad7b1" )[0].data ), 1000000 );
   // 0.5 s, 0.07 s (the nearest frame), 40 s; twice: 81.14 s to the frame
   assert.equal( Buffer.from( Find( info, "4489" )[0].data ).readDoubleBE( 0 ), 81150 );
   const video = Find( Find( segment.in[1].in, "ae" )[0].in, "e0" )[0].in;
   assert.deepEqual( [ "b0", "ba" ].map( id => Number_( Find( video, id )[0].data ) ), [ 300, 200 ] );
   assert.deepEqual( Find( video, "55b0" )[0].in.map( e => [ e.id, e.data[0] ] ), [ [ "55b1", 6 ], [ "55b9", 1 ], [ "55ba", 13 ], [ "55bb", 1 ] ] );
   const frames = [];
   for ( const c of Find( segment.in, "1f43b675" ) )
   {
      const at = Number_( Find( c.in, "e7" )[0].data );
      for ( const e of Find( c.in, "a3" ) )
      {
         assert.equal( e.data[0], 0x81 );
         assert.ok( e.data[1] < 128, "a time that does not fit" );
         frames.push( { t: at + 256*e.data[1] + e.data[2], key: e.data[3] === 0x80, data: e.data.slice( 4 ), c } );
      }
   }
   assert.ok( frames.every( ( f, k ) => f.t === 50*k ), "a frame every 50 ms" );
   assert.equal( frames.length, 81150/50 );
   const keys = frames.filter( f => f.key );
   assert.deepEqual( keys.map( f => f.t ), [ 0, 500, 550, 40550, 41050, 41150 ] );
   assert.deepEqual( keys.map( f => f.data ), [ one, two, one, one, two, one ].map( f => Array.from( f.slice( 20, f.length - (f[16] & 1) ) ) ) );
   const repeat = Array.from( M.MLRVP8Repeat( 300, 200, 0 ) );
   assert.ok( frames.every( f => f.key || f.data.join() === repeat.join() ), "the frames between" );
   const cues = Find( segment.in[2].in, "bb" ).map( p => [ Number_( Find( p.in, "b3" )[0].data ), Number_( Find( Find( p.in, "b7" )[0].in, "f1" )[0].data ) ] );
   assert.deepEqual( cues, keys.map( f => [ f.t, f.c.at - segment.from ] ) );
} );

Test( "Compare WebM: a picture without loss, frames of different sizes, or none, are refused", () =>
{
   assert.throws( () => M.MLRWebMVideo( [], 1 ), /no frames/ );
   assert.throws( () => M.MLRWebMVideo( [ { bytes: Lossy( 10, 10, [] ), seconds: 1 }, { bytes: Lossy( 10, 11, [] ), seconds: 1 } ], 1 ), /differ in size/ );
   assert.throws( () => M.MLRWebMPicture( File( Chunk( "VP8L", [ 0x2f, 4, 0, 1, 0, 7 ] ) ) ), /not a lossy/ );
} );

// ----------------------------------------------------------------------------
// EOF MLRAnimWebM.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
