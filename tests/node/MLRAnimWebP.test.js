// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// MLRAnimWebP.test.js - Released 2026-12-29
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
 * Tests of MLR BeforeAfter's WebP files (design section 15; MLRAnimWebP.js):
 * the reading of still files, and the animated file by its bytes, as RFC 9649
 * describes them. That it plays is checked in tests/pi/MLRBeforeAfterTests.js
 * on files PixInsight wrote.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const W = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRAnimWebP.js" ) ).context;

function U32( v )
{
   return [ v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255 ];
}

const Text = s => Array.from( s, c => c.charCodeAt( 0 ) );
const Chunk = ( name, data ) => [ ...Text( name ), ...U32( data.length ), ...data, ...((data.length & 1) ? [ 0 ] : []) ];
const File = chunks => Uint8Array.from( [ ...Text( "RIFF" ), ...U32( 4 + chunks.length ), ...Text( "WEBP" ), ...chunks ] );

/*
 * The head of a lossy and of a lossless picture; what follows is of no matter here.
 */
const Lossy = ( w, h, rest ) => Chunk( "VP8 ", [ 0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8, ...rest ] );
const Lossless = ( w, h, alpha, rest ) => Chunk( "VP8L", [ 0x2f, ...U32( ((w - 1) | ((h - 1) << 14) | (alpha ? 1 << 28 : 0)) >>> 0 ), ...rest ] );

Test( "BeforeAfter WebP: a still file's size and picture, lossy and lossless, with other chunks around", () =>
{
   const a = W.MLRWebPRead( File( Lossy( 1200, 801, [ 1, 2, 3 ] ) ) );
   assert.deepEqual( [ a.width, a.height, a.alpha ], [ 1200, 801, false ] );
   assert.deepEqual( Array.from( a.data ), Lossy( 1200, 801, [ 1, 2, 3 ] ) );
   const b = W.MLRWebPRead( File( [ ...Chunk( "VP8X", new Array( 10 ).fill( 0 ) ), ...Chunk( "ICCP", [ 9, 9, 9 ] ), ...Lossless( 16383, 2, false, [ 7 ] ), ...Chunk( "EXIF", [ 5 ] ) ] ) );
   assert.deepEqual( [ b.width, b.height, b.alpha ], [ 16383, 2, false ] );
   assert.deepEqual( Array.from( b.data ), Lossless( 16383, 2, false, [ 7 ] ) );
   assert.equal( W.MLRWebPRead( File( Lossless( 5, 5, true, [ 7 ] ) ) ).alpha, true );
   const c = W.MLRWebPRead( File( [ ...Chunk( "ALPH", [ 1 ] ), ...Lossy( 4, 4, [] ) ] ) );
   assert.equal( c.alpha, true );
   assert.equal( c.data.length, 8 + 2 + 8 + 10 );
} );

Test( "BeforeAfter WebP: anything that is no still WebP file is refused", () =>
{
   assert.throws( () => W.MLRWebPRead( Uint8Array.from( Text( "GIF89a and some more bytes" ) ) ), /not a WebP/ );
   assert.throws( () => W.MLRWebPRead( File( Chunk( "EXIF", [ 1, 2, 3, 4 ] ) ) ), /no picture/ );
   assert.throws( () => W.MLRWebPRead( File( Lossy( 5, 5, [ 1, 2, 3, 4, 5, 6 ] ) ).slice( 0, 28 ) ), /cut short/ );
} );

Test( "BeforeAfter WebP: the animated file, byte by byte", () =>
{
   const one = File( Lossy( 300, 200, [ 1, 2, 3 ] ) );
   const two = File( Lossless( 300, 200, false, [ 4, 5, 6 ] ) );
   const b = Array.from( W.MLRWebPAnimation( [ { bytes: one, seconds: 1 }, { bytes: two, seconds: 0.25 } ], 0 ) );
   const Frame = ( data, ms ) => Chunk( "ANMF", [ 0, 0, 0, 0, 0, 0, 43, 1, 0, 199, 0, 0, ms & 255, ms >> 8, 0, 2, ...data ] );
   const chunks = [ ...Chunk( "VP8X", [ 2, 0, 0, 0, 43, 1, 0, 199, 0, 0 ] ),
                    ...Chunk( "ANIM", [ 0, 0, 0, 255, 0, 0 ] ),
                    ...Frame( Lossy( 300, 200, [ 1, 2, 3 ] ), 1000 ),
                    ...Frame( Lossless( 300, 200, false, [ 4, 5, 6 ] ), 250 ) ];
   assert.deepEqual( b, Array.from( File( chunks ) ) );
} );

Test( "BeforeAfter WebP: frames of different sizes, or none, are refused", () =>
{
   assert.throws( () => W.MLRWebPAnimation( [], 0 ), /no frames/ );
   assert.throws( () => W.MLRWebPAnimation( [ { bytes: File( Lossy( 10, 10, [] ) ), seconds: 1 }, { bytes: File( Lossy( 10, 11, [] ) ), seconds: 1 } ], 0 ), /differ in size/ );
} );

// ----------------------------------------------------------------------------
// EOF MLRAnimWebP.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
