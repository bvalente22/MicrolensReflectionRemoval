// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// xisf-node.test.js - Released 2026-11-29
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
 * Tests of tools/xisf-node.js and tools/png-node.js: an XISF write/read
 * round trip (preamble, header, keywords, metadata, data bit for bit), the
 * structural check, header parsing of a PixInsight-style header, and the
 * PNG chunk layout.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const zlib = require( "node:zlib" );
const { ROOT, assert, Test, ArrayIdentical, WriteTree, RemoveTree } = require( "./harness.js" );
const XISF = require( path.join( ROOT, "tools", "xisf-node.js" ) );
const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );

function SampleImage( width, height )
{
   const data = new Float32Array( width*height );
   for ( let k = 0; k < data.length; ++k )
      data[k] = ((k*7919) % 1000)/999;
   data[0] = 0;
   data[1] = 1;
   data[2] = 1e-7;
   return data;
}

Test( "XISF round trip: preamble, geometry, keywords, metadata and data", () =>
{
   const dir = WriteTree( {} );
   try
   {
      const file = path.join( dir, "round trip.xisf" );
      const data = SampleImage( 13, 7 );
      const keywords = [
         { name: "IMAGETYP", value: "Model mask", comment: "a 'quoted' & <escaped> \"comment\"" },
         { name: "MLRS", value: 867.5, comment: "spacing" },
         { name: "MLRA10", value: 8.1e-5, comment: "" },
         { name: "MLRFLAG", value: true, comment: "" },
         { name: "OBJECT", value: "it's", comment: "" },
         { name: "COMMENT", value: "", comment: "free text" }
      ];
      const w = XISF.WriteXISF( file, { width: 13, height: 7, data, keywords, id: "mask",
                                        creationTime: "2026-11-29T12:00:00Z", creatorApplication: "test" } );
      assert.equal( w.dataOffset % 4096, 0 );
      assert.equal( w.dataSize, 13*7*4 );
      assert.equal( fs.statSync( file ).size, w.fileSize );

      const raw = fs.readFileSync( file );
      assert.equal( raw.toString( "latin1", 0, 8 ), "XISF0100" );
      assert.equal( raw.readUInt32LE( 8 ), w.headerLength );
      assert.equal( raw.readUInt32LE( 12 ), 0 );

      const h = XISF.ReadXISFHeader( file );
      assert.equal( h.images.length, 1 );
      const im = h.images[0];
      assert.deepEqual( [ im.width, im.height, im.channels ], [ 13, 7, 1 ] );
      assert.equal( im.sampleFormat, "Float32" );
      assert.deepEqual( im.bounds, [ 0, 1 ] );
      assert.equal( im.colorSpace, "Gray" );
      assert.equal( im.id, "mask" );
      assert.deepEqual( im.location, { kind: "attachment", offset: w.dataOffset, size: w.dataSize } );
      assert.deepEqual( im.keywords.map( k => k.name ), keywords.map( k => k.name ) );
      assert.equal( im.keywords[0].value, "'Model mask'" );
      assert.equal( im.keywords[0].comment, keywords[0].comment );
      assert.equal( Number( im.keywords[1].value ), 867.5 );
      assert.equal( Number( im.keywords[2].value ), 8.1e-5 );
      assert.equal( im.keywords[3].value, "T" );
      assert.equal( im.keywords[4].value, "'it''s'" );
      const meta = {};
      for ( const p of h.metadata )
         meta[p.id] = p;
      assert.equal( meta["XISF:CreationTime"].type, "TimePoint" );
      assert.equal( meta["XISF:CreationTime"].value, "2026-11-29T12:00:00Z" );
      assert.equal( meta["XISF:CreatorApplication"].value, "test" );

      ArrayIdentical( XISF.ReadXISFChannel( file, im, 0 ), data, "pixels" );
      assert.deepEqual( XISF.CheckXISFStructure( file ), [] );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

Test( "XISF writer rejects bad keyword names and mismatched data", () =>
{
   const dir = WriteTree( {} );
   try
   {
      const file = path.join( dir, "bad.xisf" );
      assert.throws( () => XISF.WriteXISF( file, { width: 2, height: 2, data: new Float32Array( 4 ),
                                                   keywords: [ { name: "TOOLONGNAME", value: 1 } ] } ), /keyword name/ );
      assert.throws( () => XISF.WriteXISF( file, { width: 2, height: 2, data: new Float32Array( 3 ) } ), /samples/ );
      assert.throws( () => XISF.WriteXISF( file, { width: 2, height: 2, data: new Float64Array( 4 ) } ), /Float32Array/ );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

Test( "XISF header parser reads a PixInsight-style multichannel header", () =>
{
   const xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><!--\nCreated with PixInsight\n-->" +
               "<xisf version=\"1.0\" xmlns=\"http://www.pixinsight.com/xisf\">" +
               "<Image id=\"img\" geometry=\"40:30:3\" sampleFormat=\"Float32\" bounds=\"0:1\" colorSpace=\"RGB\" " +
               "location=\"attachment:8192:14400\">" +
               "<FITSKeyword name=\"XPIXSZ\" value=\"3.76\" comment=\"Pixel size &amp; binning\"/>" +
               "<FITSKeyword name=\"FILTER\" value=\"'NoFilter'\" comment=\"\"/>" +
               "<Property id=\"Observation:Object:Name\" type=\"String\">Sirius &lt;A&gt;</Property>" +
               "<ICCProfile location=\"inline:base64\">AAAA</ICCProfile>" +
               "</Image><Metadata><Property id=\"XISF:CreatorApplication\" type=\"String\">PixInsight 1.9.6</Property>" +
               "<Property id=\"XISF:BlockAlignmentSize\" type=\"UInt16\" value=\"4096\"/></Metadata></xisf>";
   const h = XISF.ParseXISFHeaderXML( xml );
   const im = h.images[0];
   assert.deepEqual( [ im.width, im.height, im.channels, im.colorSpace, im.pixelStorage ], [ 40, 30, 3, "RGB", "Planar" ] );
   assert.equal( im.keywords[0].comment, "Pixel size & binning" );
   assert.equal( im.keywords[1].value, "'NoFilter'" );
   assert.equal( im.properties[0].value, "Sirius <A>" );
   assert.equal( h.metadata[1].value, "4096" );
   assert.throws( () => XISF.ParseXML( "<a><b></a>" ), /closes/ );
} );

Test( "PNG encoder: signature, chunk CRCs and scanlines", () =>
{
   const pixels = Uint8Array.from( [ 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 255, 1, 2, 3, 4, 5, 6 ] );
   const png = PNG.EncodePNG( 3, 2, 3, pixels );
   assert.ok( png.subarray( 0, 8 ).equals( PNG.PNG_SIGNATURE ) );
   let pos = 8;
   const types = [];
   let idat = null;
   while ( pos < png.length )
   {
      const length = png.readUInt32BE( pos );
      const type = png.toString( "latin1", pos + 4, pos + 8 );
      const body = png.subarray( pos + 8, pos + 8 + length );
      const crc = png.readUInt32BE( pos + 8 + length );
      assert.equal( crc, zlib.crc32( png.subarray( pos + 4, pos + 8 + length ) ), type + " CRC" );
      if ( type === "IHDR" )
         assert.deepEqual( [ body.readUInt32BE( 0 ), body.readUInt32BE( 4 ), body[8], body[9] ], [ 3, 2, 8, 2 ] );
      if ( type === "IDAT" )
         idat = body;
      types.push( type );
      pos += 12 + length;
   }
   assert.deepEqual( types, [ "IHDR", "IDAT", "IEND" ] );
   const rows = zlib.inflateSync( idat );
   assert.equal( rows.length, 2*(1 + 9) );
   assert.deepEqual( Array.from( rows.subarray( 0, 10 ) ), [ 0 ].concat( Array.from( pixels.subarray( 0, 9 ) ) ) );
   assert.deepEqual( Array.from( rows.subarray( 10 ) ), [ 0 ].concat( Array.from( pixels.subarray( 9 ) ) ) );
} );

// ----------------------------------------------------------------------------
// EOF xisf-node.test.js - Released 2026-11-29
