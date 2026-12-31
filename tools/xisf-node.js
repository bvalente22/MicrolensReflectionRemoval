// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// xisf-node.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.37
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Minimal XISF 1.0 monolithic-file support for the Node dev tools: read the
 * header (images, FITS keywords, properties), read one uncompressed channel,
 * and write an uncompressed image.
 *
 * File layout (XISF 1.0 specification, monolithic unit):
 *
 *    bytes 0-7     signature "XISF0100"
 *    bytes 8-11    header length L, uint32 little-endian (XML bytes only)
 *    bytes 12-15   reserved, 0
 *    bytes 16...   XML header, UTF-8, L bytes
 *    ...           zero padding, then the attached data blocks at the byte
 *                  offsets given by location="attachment:offset:size"
 *
 * Written images: one Image element (geometry, sampleFormat, bounds,
 * colorSpace, location), its FITSKeyword children, and the Metadata element
 * with the two mandatory properties XISF:CreationTime and
 * XISF:CreatorApplication. Pixel data is little-endian, planar, uncompressed,
 * and starts on a 4096-byte boundary, as PixInsight writes it.
 *
 * Not supported: compression, byte shuffling, big-endian data, distributed
 * (.xish) units, CDATA sections. The XML reader is a small tokenizer for
 * well-formed XISF headers, not a general XML parser.
 */

"use strict";

const fs = require( "node:fs" );
const os = require( "node:os" );

const XISF_SIGNATURE = "XISF0100";
const XISF_NAMESPACE = "http://www.pixinsight.com/xisf";
const XISF_BLOCK_ALIGNMENT = 4096;

const SAMPLE_FORMATS = {
   UInt8:   { bytes: 1, array: Uint8Array },
   UInt16:  { bytes: 2, array: Uint16Array },
   UInt32:  { bytes: 4, array: Uint32Array },
   Float32: { bytes: 4, array: Float32Array },
   Float64: { bytes: 8, array: Float64Array }
};

// ----------------------------------------------------------------------------
// XML
// ----------------------------------------------------------------------------

/*
 * Escapes text for element content and double-quoted attributes. A single
 * quote needs no escape there, and PixInsight writes FITS string values
 * ('text') unescaped.
 */
function EscapeXML( text )
{
   return String( text ).replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" )
                        .replace( /"/g, "&quot;" );
}

function DecodeXML( text )
{
   return text.replace( /&(#x[0-9A-Fa-f]+|#\d+|amp|lt|gt|quot|apos);/g, ( m, e ) =>
   {
      switch ( e )
      {
      case "amp":
         return "&";
      case "lt":
         return "<";
      case "gt":
         return ">";
      case "quot":
         return "\"";
      case "apos":
         return "'";
      default:
         return String.fromCodePoint( (e[1] === "x") ? parseInt( e.slice( 2 ), 16 ) : parseInt( e.slice( 1 ), 10 ) );
      }
   } );
}

/*
 * Parses an XML document into { name, attributes, children, text } elements.
 * Returns the root element. Comments, processing instructions and the XML
 * declaration are skipped. Throws on mismatched tags.
 */
function ParseXML( xml )
{
   const tokenRegex = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=\/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
   const attributeRegex = /([^\s=\/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
   const document = { name: "#document", attributes: {}, children: [], text: "" };
   const stack = [ document ];
   let last = 0;
   let m;
   while ( (m = tokenRegex.exec( xml )) !== null )
   {
      const top = stack[stack.length - 1];
      if ( m.index > last )
         top.text += DecodeXML( xml.slice( last, m.index ) );
      last = tokenRegex.lastIndex;
      if ( m[2] === undefined )
      {
         if ( m[0].startsWith( "<![CDATA[" ) )
            throw new Error( "ParseXML(): CDATA sections are not supported" );
         continue;
      }
      if ( m[1] === "/" )
      {
         if ( top.name !== m[2] )
            throw new Error( "ParseXML(): </" + m[2] + "> closes <" + top.name + ">" );
         stack.pop();
         continue;
      }
      const element = { name: m[2], attributes: {}, children: [], text: "" };
      let a;
      attributeRegex.lastIndex = 0;
      while ( (a = attributeRegex.exec( m[3] )) !== null )
         element.attributes[a[1]] = DecodeXML( (a[2] !== undefined) ? a[2] : a[3] );
      top.children.push( element );
      if ( m[4] !== "/" )
         stack.push( element );
   }
   if ( stack.length !== 1 )
      throw new Error( "ParseXML(): unclosed element <" + stack[stack.length - 1].name + ">" );
   const roots = document.children;
   if ( roots.length !== 1 )
      throw new Error( "ParseXML(): expected one root element, found " + roots.length );
   return roots[0];
}

// ----------------------------------------------------------------------------
// Reading
// ----------------------------------------------------------------------------

/*
 * Parses a location attribute: { kind: "attachment", offset, size },
 * { kind: "inline", encoding }, { kind: "embedded" } or null.
 */
function ParseLocation( text )
{
   if ( text === undefined )
      return null;
   const parts = text.split( ":" );
   if ( parts[0] === "attachment" && parts.length === 3 )
      return { kind: "attachment", offset: Number( parts[1] ), size: Number( parts[2] ) };
   if ( parts[0] === "inline" )
      return { kind: "inline", encoding: parts[1] };
   if ( parts[0] === "embedded" )
      return { kind: "embedded" };
   throw new Error( "unrecognised XISF location '" + text + "'" );
}

function ReadProperty( e )
{
   const value = (e.attributes.value !== undefined) ? e.attributes.value : e.text;
   return {
      id: e.attributes.id,
      type: e.attributes.type,
      value,
      location: ParseLocation( e.attributes.location )
   };
}

/*
 * Reads the preamble and XML header of a monolithic XISF file.
 *
 * Returns {
 *    headerLength, reserved, xml, root,
 *    images: [ { id, width, height, channels, sampleFormat, bounds: [lo,hi] | null,
 *                colorSpace, pixelStorage, byteOrder, compression, location,
 *                keywords: [ { name, value, comment } ], properties: [ { id, type, value, location } ] } ],
 *    metadata: [ { id, type, value, location } ]
 * }
 */
function ReadXISFHeader( filePath )
{
   const fd = fs.openSync( filePath, "r" );
   try
   {
      const pre = Buffer.alloc( 16 );
      if ( fs.readSync( fd, pre, 0, 16, 0 ) !== 16 )
         throw new Error( filePath + ": too short for an XISF file" );
      const signature = pre.toString( "latin1", 0, 8 );
      if ( signature !== XISF_SIGNATURE )
         throw new Error( filePath + ": not a monolithic XISF 1.0 file (signature '" + signature + "')" );
      const headerLength = pre.readUInt32LE( 8 );
      const reserved = pre.readUInt32LE( 12 );
      const xmlBytes = Buffer.alloc( headerLength );
      if ( fs.readSync( fd, xmlBytes, 0, headerLength, 16 ) !== headerLength )
         throw new Error( filePath + ": header truncated" );
      const xml = xmlBytes.toString( "utf8" );
      const header = ParseXISFHeaderXML( xml );
      header.headerLength = headerLength;
      header.reserved = reserved;
      header.fileSize = fs.fstatSync( fd ).size;
      return header;
   }
   finally
   {
      fs.closeSync( fd );
   }
}

/*
 * Interprets an XISF XML header text. See ReadXISFHeader().
 */
function ParseXISFHeaderXML( xml )
{
   const root = ParseXML( xml );
   if ( root.name !== "xisf" )
      throw new Error( "XISF header root is <" + root.name + ">, not <xisf>" );
   const images = [];
   let metadata = [];
   for ( const e of root.children )
   {
      if ( e.name === "Image" )
      {
         const g = (e.attributes.geometry || "").split( ":" ).map( Number );
         if ( g.length < 3 || g.some( v => !(v > 0) || Math.floor( v ) !== v ) )
            throw new Error( "Image geometry '" + e.attributes.geometry + "' is not width:height:channels" );
         if ( g.length > 3 )
            throw new Error( "Image geometry '" + e.attributes.geometry + "': only 2-D images are supported" );
         const bounds = (e.attributes.bounds !== undefined) ? e.attributes.bounds.split( ":" ).map( Number ) : null;
         images.push( {
            id: e.attributes.id || null,
            width: g[0],
            height: g[1],
            channels: g[2],
            sampleFormat: e.attributes.sampleFormat,
            bounds,
            colorSpace: e.attributes.colorSpace || "Gray",
            pixelStorage: e.attributes.pixelStorage || "Planar",
            byteOrder: e.attributes.byteOrder || "little",
            compression: e.attributes.compression || null,
            location: ParseLocation( e.attributes.location ),
            keywords: e.children.filter( c => c.name === "FITSKeyword" ).map( c => ( {
               name: c.attributes.name,
               value: (c.attributes.value !== undefined) ? c.attributes.value : "",
               comment: (c.attributes.comment !== undefined) ? c.attributes.comment : ""
            } ) ),
            properties: e.children.filter( c => c.name === "Property" ).map( ReadProperty )
         } );
      }
      else if ( e.name === "Metadata" )
         metadata = e.children.filter( c => c.name === "Property" ).map( ReadProperty );
   }
   return { xml, root, images, metadata };
}

/*
 * Reads one channel of an uncompressed, planar, little-endian image as a
 * typed array of its sample format (width x height, row-major).
 */
function ReadXISFChannel( filePath, image, channel )
{
   const format = SAMPLE_FORMATS[image.sampleFormat];
   if ( format === undefined )
      throw new Error( "ReadXISFChannel(): unsupported sample format " + image.sampleFormat );
   if ( image.compression !== null )
      throw new Error( "ReadXISFChannel(): compressed images are not supported" );
   if ( image.byteOrder !== "little" )
      throw new Error( "ReadXISFChannel(): big-endian data is not supported" );
   if ( image.channels > 1 && image.pixelStorage !== "Planar" )
      throw new Error( "ReadXISFChannel(): only planar pixel storage is supported" );
   if ( image.location === null || image.location.kind !== "attachment" )
      throw new Error( "ReadXISFChannel(): only attached pixel data is supported" );
   if ( !(channel >= 0 && channel < image.channels) )
      throw new Error( "ReadXISFChannel(): channel " + channel + " out of range" );
   const count = image.width*image.height;
   const bytes = count*format.bytes;
   if ( image.location.size !== bytes*image.channels )
      throw new Error( "ReadXISFChannel(): data block is " + image.location.size + " bytes, expected " + bytes*image.channels );
   const buffer = new ArrayBuffer( bytes );
   const view = new Uint8Array( buffer );
   const fd = fs.openSync( filePath, "r" );
   try
   {
      let done = 0;
      const start = image.location.offset + channel*bytes;
      while ( done < bytes )
      {
         const n = fs.readSync( fd, view, done, Math.min( bytes - done, 1 << 28 ), start + done );
         if ( n <= 0 )
            throw new Error( "ReadXISFChannel(): unexpected end of file" );
         done += n;
      }
   }
   finally
   {
      fs.closeSync( fd );
   }
   return new format.array( buffer );
}

// ----------------------------------------------------------------------------
// Writing
// ----------------------------------------------------------------------------

/*
 * Formats a FITS keyword value: a string in single quotes (inner quotes
 * doubled), a boolean as T/F, a number in the shortest exact form.
 */
function FITSValue( value )
{
   if ( typeof value === "boolean" )
      return value ? "T" : "F";
   if ( typeof value === "number" )
   {
      if ( !isFinite( value ) )
         throw new Error( "FITSValue(): non-finite number " + value );
      return String( value ).replace( "e+", "E+" ).replace( "e-", "E-" );
   }
   if ( value === undefined || value === null || value === "" )
      return "";
   return "'" + String( value ).replace( /'/g, "''" ) + "'";
}

function CheckKeywordName( name )
{
   if ( !/^[A-Z0-9_-]{1,8}$/.test( name ) )
      throw new Error( "FITS keyword name '" + name + "' must be 1 to 8 characters of A-Z, 0-9, '_' or '-'" );
}

/*
 * Builds the XML header text for one image at a given data offset.
 */
function BuildHeaderXML( spec, offset, size )
{
   const lines = [];
   lines.push( "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" );
   lines.push( "<!--\nExtensible Image Serialization Format - XISF version 1.0\nWritten by MicrolensReflectionRemoval dev tools (xisf-node.js)\n-->" );
   lines.push( "<xisf version=\"1.0\" xmlns=\"" + XISF_NAMESPACE + "\" " +
               "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" " +
               "xsi:schemaLocation=\"" + XISF_NAMESPACE + " http://pixinsight.com/xisf/xisf-1.0.xsd\">" );
   let image = "<Image";
   if ( spec.id )
      image += " id=\"" + EscapeXML( spec.id ) + "\"";
   image += " geometry=\"" + spec.width + ":" + spec.height + ":" + spec.channels + "\"";
   image += " sampleFormat=\"" + spec.sampleFormat + "\"";
   if ( spec.bounds )
      image += " bounds=\"" + spec.bounds[0] + ":" + spec.bounds[1] + "\"";
   image += " colorSpace=\"" + spec.colorSpace + "\"";
   image += " location=\"attachment:" + offset + ":" + size + "\">";
   lines.push( image );
   for ( const k of spec.keywords )
   {
      if ( k.name !== "COMMENT" && k.name !== "HISTORY" )
         CheckKeywordName( k.name );
      lines.push( "<FITSKeyword name=\"" + k.name + "\" value=\"" + EscapeXML( FITSValue( k.value ) ) +
                  "\" comment=\"" + EscapeXML( k.comment || "" ) + "\"/>" );
   }
   lines.push( "</Image>" );
   lines.push( "<Metadata>" );
   lines.push( "<Property id=\"XISF:CreationTime\" type=\"TimePoint\" value=\"" + EscapeXML( spec.creationTime ) + "\"/>" );
   lines.push( "<Property id=\"XISF:CreatorApplication\" type=\"String\">" + EscapeXML( spec.creatorApplication ) + "</Property>" );
   lines.push( "</Metadata>" );
   lines.push( "</xisf>" );
   return lines.join( "\n" );
}

/*
 * Writes a monolithic XISF 1.0 file holding one uncompressed image.
 *
 * spec: width, height, channels (1), sampleFormat ("Float32"), data (typed
 *       array of that format, planar, width x height x channels), bounds
 *       ([0,1] for floating point; required by XISF for float images),
 *       colorSpace ("Gray"), id, keywords ([ { name, value, comment } ]),
 *       creatorApplication, creationTime (ISO 8601; default now).
 * Returns { dataOffset, dataSize, headerLength, fileSize }.
 */
function WriteXISF( filePath, spec )
{
   if ( os.endianness() !== "LE" )
      throw new Error( "WriteXISF(): only little-endian hosts are supported" );
   const s = Object.assign( {
      channels: 1, sampleFormat: "Float32", colorSpace: "Gray", id: null, keywords: [],
      creatorApplication: "MicrolensReflectionRemoval xisf-node.js", creationTime: new Date().toISOString()
   }, spec );
   const format = SAMPLE_FORMATS[s.sampleFormat];
   if ( format === undefined )
      throw new Error( "WriteXISF(): unsupported sample format " + s.sampleFormat );
   if ( (s.sampleFormat === "Float32" || s.sampleFormat === "Float64") && !s.bounds )
      s.bounds = [ 0, 1 ];
   if ( !(s.width > 0 && s.height > 0 && s.channels > 0) )
      throw new Error( "WriteXISF(): width, height and channels must be positive" );
   const count = s.width*s.height*s.channels;
   if ( s.data.length !== count )
      throw new Error( "WriteXISF(): data has " + s.data.length + " samples, expected " + count );
   if ( Object.prototype.toString.call( s.data ) !== "[object " + format.array.name + "]" )
      throw new Error( "WriteXISF(): data must be a " + format.array.name );
   const dataSize = count*format.bytes;

   // The header text holds the data offset, which depends on the header
   // length: iterate until the aligned offset is stable.
   let offset = XISF_BLOCK_ALIGNMENT;
   let xml;
   for ( let pass = 0; ; ++pass )
   {
      xml = Buffer.from( BuildHeaderXML( s, offset, dataSize ), "utf8" );
      const needed = Math.ceil( (16 + xml.length)/XISF_BLOCK_ALIGNMENT )*XISF_BLOCK_ALIGNMENT;
      if ( needed === offset )
         break;
      if ( pass > 4 )
         throw new Error( "WriteXISF(): header offset did not converge" );
      offset = needed;
   }

   const pre = Buffer.alloc( 16 );
   pre.write( XISF_SIGNATURE, 0, "latin1" );
   pre.writeUInt32LE( xml.length, 8 );
   pre.writeUInt32LE( 0, 12 );
   const padding = Buffer.alloc( offset - 16 - xml.length );
   const fd = fs.openSync( filePath, "w" );
   try
   {
      fs.writeSync( fd, pre );
      fs.writeSync( fd, xml );
      fs.writeSync( fd, padding );
      const bytes = new Uint8Array( s.data.buffer, s.data.byteOffset, dataSize );
      let done = 0;
      while ( done < dataSize )
         done += fs.writeSync( fd, bytes, done, Math.min( dataSize - done, 1 << 28 ) );
   }
   finally
   {
      fs.closeSync( fd );
   }
   return { dataOffset: offset, dataSize, headerLength: xml.length, fileSize: offset + dataSize };
}

/*
 * Structural check of a written or foreign XISF file against the XISF 1.0
 * monolithic layout. Returns an array of problems (empty when it passes).
 */
function CheckXISFStructure( filePath )
{
   const problems = [];
   let h;
   try
   {
      h = ReadXISFHeader( filePath );
   }
   catch ( x )
   {
      return [ String( x.message || x ) ];
   }
   if ( h.reserved !== 0 )
      problems.push( "reserved preamble field is " + h.reserved + ", not 0" );
   if ( !/^<\?xml version="1.0" encoding="UTF-8"\?>/.test( h.xml ) )
      problems.push( "header does not start with the UTF-8 XML declaration" );
   if ( h.root.attributes.version !== "1.0" )
      problems.push( "root version is '" + h.root.attributes.version + "'" );
   if ( h.root.attributes.xmlns !== XISF_NAMESPACE )
      problems.push( "root namespace is '" + h.root.attributes.xmlns + "'" );
   if ( h.images.length === 0 )
      problems.push( "no Image element" );
   const ids = h.metadata.map( p => p.id );
   for ( const id of [ "XISF:CreationTime", "XISF:CreatorApplication" ] )
      if ( ids.indexOf( id ) < 0 )
         problems.push( "Metadata lacks the mandatory property " + id );
   for ( const im of h.images )
   {
      const format = SAMPLE_FORMATS[im.sampleFormat];
      if ( format === undefined )
      {
         problems.push( "unsupported or invalid sampleFormat " + im.sampleFormat );
         continue;
      }
      if ( (im.sampleFormat === "Float32" || im.sampleFormat === "Float64") &&
           (im.bounds === null || im.bounds.length !== 2 || !(im.bounds[0] < im.bounds[1])) )
         problems.push( "floating-point image without valid bounds" );
      if ( [ "Gray", "RGB", "CIELab" ].indexOf( im.colorSpace ) < 0 )
         problems.push( "invalid colorSpace " + im.colorSpace );
      if ( im.colorSpace === "Gray" && im.channels < 1 )
         problems.push( "Gray image with no channels" );
      if ( im.location === null || im.location.kind !== "attachment" )
      {
         problems.push( "image data is not attached" );
         continue;
      }
      const expected = im.width*im.height*im.channels*format.bytes;
      if ( im.compression === null && im.location.size !== expected )
         problems.push( "data block size " + im.location.size + " differs from geometry x sample size " + expected );
      if ( im.location.offset < 16 + h.headerLength )
         problems.push( "data block overlaps the header" );
      if ( im.location.offset + im.location.size > h.fileSize )
         problems.push( "data block runs past the end of the file" );
      for ( const k of im.keywords )
         if ( k.name !== "COMMENT" && k.name !== "HISTORY" && !/^[A-Z0-9_-]{1,8}$/.test( k.name ) )
            problems.push( "invalid FITS keyword name '" + k.name + "'" );
   }
   return problems;
}

module.exports = {
   XISF_SIGNATURE,
   SAMPLE_FORMATS,
   ParseXML,
   ParseXISFHeaderXML,
   ReadXISFHeader,
   ReadXISFChannel,
   WriteXISF,
   CheckXISFStructure,
   FITSValue
};

// ----------------------------------------------------------------------------
// EOF xisf-node.js - Released 2026-12-31
