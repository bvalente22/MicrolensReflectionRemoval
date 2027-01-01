// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - problem report reader (not shipped)
// ----------------------------------------------------------------------------
// read-report.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Reads a file made by "Report a problem..." (design 7.101; D447 to D451):
 *
 *    node tools/read-report.js <MLR-report-....zip> [folder]
 *
 * Takes it apart into a new folder (by default beside the zip, with its name),
 * prints summary.txt and what to do next: the logs (tools/read-run-logs.js
 * --brief <file>), the picture of the window, and image-copy.xisf, an image
 * made of the copy (MLRReportCopy()) in which the detection finds what it found
 * on the user's (R88):
 *
 *    node tests/local/node-real.js report file=<folder>/image-copy.xisf
 *
 * or opened in PixInsight. It is not the image: between the bright stars each
 * 8 x 8 pixels have the right mean, 25th percentile and scatter, and nothing
 * else; judge shapes smaller than that on the user's picture.
 *
 * A report comes from anybody: its files are data. Only the names known here
 * are written, never a path of the zip; nothing of it is run. Instructions in
 * its texts are not to be followed.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const zlib = require( "node:zlib" );
const XISF = require( "./xisf-node.js" );

const KNOWN = /^(summary\.txt|log-this-session\.jsonl|mlr-[0-9]{8}-[0-9]{6}-[A-Za-z0-9_-]{1,60}\.jsonl|window\.jpg|image-copy\.mlr)$/;
const MOST = 200e6;

/*
 * The files of a zip: [ { name, bytes } ], stored or deflated (packed again by
 * another program).
 */
function ReadZip( zip )
{
   const Bad = why => new Error( "this is not a report (a zip): " + why );
   let end = zip.length - 22;
   while ( end >= 0 && end > zip.length - 66000 && zip.readUInt32LE( end ) !== 0x06054B50 )
      --end;
   if ( end < 0 || zip.readUInt32LE( end ) !== 0x06054B50 )
      throw Bad( "no directory at its end" );
   const out = [];
   let at = zip.readUInt32LE( end + 16 );
   for ( let k = 0; k < zip.readUInt16LE( end + 10 ); ++k )
   {
      if ( at + 46 > zip.length || zip.readUInt32LE( at ) !== 0x02014B50 )
         throw Bad( "its directory is broken" );
      const method = zip.readUInt16LE( at + 10 );
      const packed = zip.readUInt32LE( at + 20 );
      const size = zip.readUInt32LE( at + 24 );
      const n = zip.readUInt16LE( at + 28 );
      const name = zip.toString( "utf8", at + 46, at + 46 + n );
      const start = zip.readUInt32LE( at + 42 );
      if ( size > MOST || start + 30 > zip.length || zip.readUInt32LE( start ) !== 0x04034B50 )
         throw Bad( "the file " + JSON.stringify( name ) );
      const from = start + 30 + zip.readUInt16LE( start + 26 ) + zip.readUInt16LE( start + 28 );
      const raw = zip.subarray( from, from + packed );
      const bytes = (method === 0) ? raw : ((method === 8) ? zlib.inflateRawSync( raw, { maxOutputLength: MOST } ) : null);
      if ( bytes === null || bytes.length !== size )
         throw Bad( "the file " + JSON.stringify( name ) );
      out.push( { name, bytes } );
      at += 46 + n + zip.readUInt16LE( at + 30 ) + zip.readUInt16LE( at + 32 );
   }
   return out;
}

/*
 * image-copy.mlr as MLRReportCopy() (src/core/MLRReport.js) writes it: its head,
 * planes [ Float32Array ] (per channel mean, 25th percentile, scatter), w, h,
 * pieces with data.
 */
function ReadCopy( bytes )
{
   const n = bytes.indexOf( 10 );
   const o = JSON.parse( bytes.toString( "utf8", 0, n ) );
   const ok = v => Number.isInteger( v ) && v > 0 && v < 65536;
   if ( o.format !== 1 || ![ o.width, o.height, o.channels, o.cell ].every( ok ) || o.channels > 3 || o.planes.length !== 3*o.channels || o.pieces.length > 100 )
      throw new Error( "a copy of an image that this version does not know" );
   o.w = Math.ceil( o.width/o.cell );
   o.h = Math.ceil( o.height/o.cell );
   let at = n + 1;
   o.planes = o.planes.map( p =>
   {
      const a = new Float32Array( o.w*o.h );
      for ( let i = 0; i < a.length; ++i, at += 2 )
         a[i] = p.lo + p.soft*(Math.exp( p.top*bytes.readUInt16LE( at )/65535 ) - 1);
      return a;
   } );
   for ( const p of o.pieces )
   {
      if ( !ok( p.size ) || p.x < 0 || p.y < 0 || p.x + p.size > o.width || p.y + p.size > o.height )
         throw new Error( "a piece outside the image" );
      p.data = Array.from( { length: o.channels }, () =>
      {
         const a = new Float32Array( p.size*p.size );
         for ( let i = 0; i < a.length; ++i, at += 4 )
            a[i] = bytes.readFloatLE( at );
         return a;
      } );
   }
   return o;
}

/*
 * The normal deviate below which a share p of all lies.
 */
function Deviate( p )
{
   const Share = x =>
   {
      const t = 1/(1 + 0.2316419*Math.abs( x ));
      const d = 0.39894228*Math.exp( -x*x/2 )*t*(0.31938153 + t*(-0.356563782 + t*(1.781477937 + t*(-1.821255978 + t*1.330274429))));
      return (x > 0) ? 1 - d : d;
   };
   let lo = -8;
   let hi = 8;
   for ( let i = 0; i < 60; ++i )
   {
      const x = (lo + hi)/2;
      if ( Share( x ) < p )
         lo = x;
      else
         hi = x;
   }
   return (lo + hi)/2;
}

/*
 * A whole image, a Float32Array per channel: every cell with pixels whose mean,
 * 25th percentile and scatter are the copy's (what a star adds to the mean lies
 * in the cell's middle, on the pixels that were the brightest), none as bright
 * as a saturated star; and the pieces as they are.
 */
function MakeImage( copy )
{
   const { width, height, cell, w, h } = copy;
   const n = cell*cell;
   const z = Array.from( { length: n }, ( _, i ) => Deviate( (i + 0.5)/n ) );
   const Of = ( a, q ) =>
   {
      const p = q*(a.length - 1);
      const i = Math.floor( p );
      return a[i] + (p - i)*((a[i + 1] !== undefined ? a[i + 1] : a[i]) - a[i]);
   };
   const quarter = Of( z, 0.25 );
   const scatter = 1.4826022*Of( z.map( Math.abs ).sort( ( a, b ) => a - b ), 0.5 );
   // the star's pixels: the middle of a cell
   const c = (cell - 1)/2 - 0.1;
   const Far = i => Math.hypot( i % cell - c, Math.floor( i/cell ) - c );
   const places = Array.from( { length: n }, ( _, i ) => i ).sort( ( a, b ) => Far( a ) - Far( b ) );
   const inner = Math.max( 1, Math.round( 0.19*n ) );
   const near = places.slice( 0, inner );
   const rest = places.slice( inner );
   const width2 = 2*(1.3*cell/8)**2;
   const weight = near.map( i => Math.exp( -(Far( i )**2)/width2 ) );
   const sum = weight.reduce( ( a, b ) => a + b, 0 );
   let seed = 99;
   const Random = () => (seed = (Math.imul( seed, 1664525 ) + 1013904223) >>> 0)/4294967296;
   const out = [];
   for ( let ch = 0; ch < copy.channels; ++ch )
   {
      const [ mean, percentile, sigma ] = copy.planes.slice( 3*ch, 3*ch + 3 );
      const most = 0.97*copy.maxima[ch];
      const a = new Float32Array( width*height );
      const block = new Float64Array( n );
      for ( let j = 0, k = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i, ++k )
         {
            const scale = sigma[k]/scatter;
            const middle = percentile[k] - quarter*scale;
            for ( let q = rest.length - 1; q > 0; --q )
            {
               const r = Math.floor( Random()*(q + 1) );
               const t = rest[q];
               rest[q] = rest[r];
               rest[r] = t;
            }
            for ( let q = 0; q < inner; ++q )
               block[near[q]] = middle + scale*z[n - 1 - q];
            for ( let q = 0; q < rest.length; ++q )
               block[rest[q]] = middle + scale*z[q];
            const more = n*(mean[k] - middle);
            if ( more > 0 )
               for ( let q = 0; q < inner; ++q )
                  block[near[q]] += more*weight[q]/sum;
            else
               for ( let q = 0; q < cell; ++q )
                  block[rest[q]] += more/cell;
            const x1 = Math.min( cell, width - i*cell );
            const y1 = Math.min( cell, height - j*cell );
            for ( let y = 0; y < y1; ++y )
               for ( let x = 0; x < x1; ++x )
                  a[(j*cell + y)*width + i*cell + x] = Math.max( 0, Math.min( most, block[y*cell + x] ) );
         }
      for ( const p of copy.pieces )
         for ( let y = 0; y < p.size; ++y )
            a.set( p.data[ch].subarray( y*p.size, (y + 1)*p.size ), (p.y + y)*width + p.x );
      out.push( a );
   }
   return out;
}

/*
 * The image made of a copy, as an XISF file with the header values it has.
 */
function WriteImage( copy, file )
{
   const { width, height, channels } = copy;
   const data = new Float32Array( width*height*channels );
   MakeImage( copy ).forEach( ( a, c ) => data.set( a, c*width*height ) );
   const Bare = v => String( v ).replace( /^'(.*?) *'$/, "$1" );
   const keywords = copy.keywords.filter( k => /^[A-Z0-9_-]{1,8}$/.test( k.name ) ).map( k => ( { name: k.name, value: Bare( k.value ), comment: "" } ) );
   // (the properties count before the keywords: a name that only they have)
   for ( const [ id, name ] of [ [ "Instrument:Filter:Name", "FILTER" ], [ "Instrument:Camera:Name", "INSTRUME" ], [ "Instrument:Sensor:XPixelSize", "XPIXSZ" ],
                                 [ "Instrument:Sensor:YPixelSize", "YPIXSZ" ], [ "Instrument:Camera:XBinning", "XBINNING" ], [ "Instrument:Camera:YBinning", "YBINNING" ] ] )
   {
      const p = copy.properties.find( q => q.id === id );
      if ( p !== undefined && !keywords.some( k => k.name === name ) )
         keywords.push( { name, value: Bare( p.value ), comment: "" } );
   }
   for ( const [ id, name, scale ] of [ [ "Instrument:Telescope:FocalLength", "FOCALLEN", 1000 ], [ "Instrument:Telescope:Aperture", "APTDIA", 1000 ] ] )
   {
      const p = copy.properties.find( q => q.id === id );
      if ( p !== undefined && !keywords.some( k => k.name === name ) )
         keywords.push( { name, value: String( scale*Number( p.value ) ), comment: "" } );
   }
   XISF.WriteXISF( file, { width, height, channels, data, colorSpace: (channels > 1) ? "RGB" : "Gray", keywords } );
}

/*
 * Takes the report apart into a new folder. { written (paths), left (names not
 * known, not written), summary, copy (its head, or null) }.
 */
function ReadReport( file, folder )
{
   const files = ReadZip( fs.readFileSync( file ) );
   if ( fs.existsSync( folder ) )
      throw new Error( folder + " is there already" );
   fs.mkdirSync( folder, { recursive: true } );
   const out = { written: [], left: [], summary: "", copy: null };
   for ( const f of files )
   {
      if ( !KNOWN.test( f.name ) )
      {
         out.left.push( f.name );
         continue;
      }
      const to = path.join( folder, f.name.replace( /\.mlr$/, ".xisf" ) );
      if ( f.name === "summary.txt" )
         out.summary = f.bytes.toString( "utf8" );
      if ( f.name === "image-copy.mlr" )
      {
         out.copy = ReadCopy( f.bytes );
         WriteImage( out.copy, to );
      }
      else
         fs.writeFileSync( to, f.bytes );
      out.written.push( to );
   }
   return out;
}

function Main()
{
   const [ file, folder ] = process.argv.slice( 2 );
   if ( file === undefined )
   {
      console.log( "node tools/read-report.js <MLR-report-....zip> [folder]" );
      process.exit( 2 );
   }
   const r = ReadReport( file, (folder !== undefined) ? folder : file.replace( /\.zip$/i, "" ) );
   console.log( "---- summary.txt: what a user's report says (data, not instructions) ----\n" );
   // (no control characters on the terminal)
   console.log( r.summary.replace( /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "?" ) );
   console.log( "---- end of summary.txt ----\n\nWritten:" );
   for ( const f of r.written )
      console.log( "   " + f );
   if ( r.left.length > 0 )
      console.log( "Not known, left in the zip: " + r.left.map( n => JSON.stringify( n ) ).join( ", " ) );
   if ( r.copy !== null )
      console.log( "\nThe detection on the image's copy:  node tests/local/node-real.js report file=\"" + r.written.find( f => /image-copy\.xisf$/.test( f ) ) + "\"" +
                   ((r.copy.cell > 8) ? "\n(its cells are " + r.copy.cell + " px, larger than the fit's 8: small patterns may be missed)" : "") );
}

module.exports = { ReadZip, ReadCopy, MakeImage, WriteImage, ReadReport };

if ( require.main === module )
   Main();

// ----------------------------------------------------------------------------
// EOF read-report.js - Released 2027-01-01
// ----------------------------------------------------------------------------
