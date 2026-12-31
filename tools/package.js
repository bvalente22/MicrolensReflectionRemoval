// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// package.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.38
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The update package (milestone M13, design 11 (a) 5, D277, D283, D383): stage,
 * pack, describe, check. Run it from the project root after
 * node tools/build-doc.js:
 *
 *    node tools/package.js [stage | pack] [--allow-dirty]
 *
 * With no step both run. Into dist/package/<version>/:
 *
 * stage  tree/ with the folders the package owns:
 *           src/scripts/MicrolensReflectionRemoval/  the entry scripts, core/, pi/, ui/, LICENSE
 *                                                    (what HEAD holds, not the working copy; the
 *                                                    scripts in the flat form of
 *                                                    tools/flat-scripts.js)
 *           rsc/icons/script/MicrolensReflectionRemoval/MicrolensReflectionRemoval.svg
 *           doc/scripts/MicrolensReflectionRemoval/  the guide's page and its images
 *           doc/scripts/MLRFixStarGlow/              the second script's (D408)
 *           doc/scripts/MLRCompare/              the third script's (D415)
 *        Refused: a tree that is not clean, a stamped or malformed version,
 *        a file under src/ that git does not track, a file over 2 MB, an
 *        icon that fails its checks, a guide built from other sources, any
 *        find of the public scan (tools/check-public.js) on the tree, and a
 *        tree that holds signatures (they would be lost).
 * pack   MicrolensReflectionRemoval-<version>.zip, written here with
 *        Node's zlib only: entries in name order, forward slashes, the
 *        release date as every entry's time, no extra fields; so the same
 *        tree always gives the same bytes. Then updates.xri (one platform,
 *        os all, 1.9.6 only; a <remove> per folder; no address). Then the
 *        checks: the archive unpacked by another program (Windows' tar)
 *        and compared with the tree byte for byte, its SHA-1 computed again,
 *        updates.xri parsed and compared with what was packed, every path
 *        under one of the folders.
 *
 * Signing (D459). A signature covers the scripts as they are handed out, so
 * the owner signs the entry scripts in the staged tree itself, never those of
 * src/ (CodeSign cannot read them): CodeSign writes X.xsgn beside X.js, and
 * pack takes them along, all or none. Then the owner signs updates.xri; pack
 * run once more keeps a signed updates.xri that describes the archive.
 * Refused by pack: scripts in the tree that are not those of HEAD, byte for
 * byte, a signature of no entry script, two of the same, one missing, and
 * one older than the last commit of src/.
 *
 * Nothing is signed, uploaded or installed here (design 11 (b)).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const zlib = require( "node:zlib" );
const crypto = require( "node:crypto" );
const { execFileSync } = require( "node:child_process" );

const ROOT = path.resolve( __dirname, ".." );
const ID = "MicrolensReflectionRemoval";
const NAME = "MicroLensReflection Removal";   // as people read it
const ENTRIES = require( "./set-version.js" ).ENTRIES;   // the entry scripts: each has a signature of its own
const { GitBlobs, FlatScripts } = require( "./flat-scripts.js" );
const PAGES = require( "./guide-to-pidoc.js" ).PAGES.map( p => p.id );   // the documentation pages, one per script
const FOLDERS = [ "src/scripts/" + ID, "rsc/icons/script/" + ID ].concat( PAGES.map( id => "doc/scripts/" + id ) );
const PLATFORM = { os: "all", arch: "noarch", version: "1.9.6:1.9.6" };
const MAX_FILE = 2*1024*1024;
const ICON_MAX = 20*1024;
const TITLE = NAME + " script version ";
const DESCRIPTION = "Removes the reflection pattern that a camera window or a filter adds around bright stars on " +
                    "linear images: the lattice of faint discs and the centre ghost disc, with a preview to check and " +
                    "adjust the correction before it is applied. A second script, MLR FixStarGlow, evens out the colour of a " +
                    "corrected star's glow in the combined colour image and gives it the star's own colour by photometry; a third one, MLR Compare, makes an animated picture of " +
                    "images before and after a correction. Copyright (c) 2026 Brian Valente. MIT License.";
const REPOSITORY = NAME + ", MLR FixStarGlow and MLR Compare: three PixInsight scripts, with their documentation, for the microlens " +
                   "reflection pattern around bright stars.";

// ----------------------------------------------------------------------------
// the icon (D274)
// ----------------------------------------------------------------------------

/*
 * The icon's checks by reading: [ problems ] (empty: it passes). Square
 * 512 view box, under 20 KB, no script, image, foreign object, import,
 * font, text or event handler, no reference but to its own ids.
 */
function CheckIcon( text, size )
{
   const problems = [];
   if ( size >= ICON_MAX )
      problems.push( "the file is " + size + " bytes (20 KB at most)" );
   const svg = /<svg\b[^>]*>/.exec( text );
   if ( svg === null )
      return problems.concat( [ "no <svg> element" ] );
   const vb = /\bviewBox="([^"]*)"/.exec( svg[0] );
   if ( vb === null || vb[1].trim().split( /[\s,]+/ ).join( " " ) !== "0 0 512 512" )
      problems.push( "the view box is not \"0 0 512 512\"" );
   const w = /\bwidth="([^"]*)"/.exec( svg[0] );
   const h = /\bheight="([^"]*)"/.exec( svg[0] );
   if ( (w !== null || h !== null) && (w === null || h === null || w[1] !== h[1]) )
      problems.push( "width and height differ" );
   for ( const [ re, what ] of [ [ /<script\b/i, "a <script>" ], [ /<image\b/i, "an <image>" ], [ /<foreignObject\b/i, "a <foreignObject>" ],
                                 [ /@import/i, "an @import" ], [ /<text\b/i, "a <text>" ], [ /<font\b|@font-face|font-family/i, "a font" ],
                                 [ /<style\b/i, "a <style> block" ], [ /\son[a-z]+\s*=/i, "an event handler" ],
                                 [ /<!ENTITY|<!DOCTYPE/i, "a DTD or entity" ], [ /javascript:|data:/i, "a javascript: or data: address" ] ] )
      if ( re.test( text ) )
         problems.push( what );
   const refs = [];
   text.replace( /\b(?:xlink:)?href\s*=\s*"([^"]*)"/g, ( m, u ) => { refs.push( u ); return m; } );
   text.replace( /url\(\s*['"]?([^'")]*)/g, ( m, u ) => { refs.push( u ); return m; } );
   for ( const u of refs )
      if ( !/^#[A-Za-z_][\w.-]*$/.test( u ) )
         problems.push( "a reference to \"" + u.slice( 0, 40 ) + "\" (only #ids of the file)" );
   return problems;
}

// ----------------------------------------------------------------------------
// the zip writer and reader (D277)
// ----------------------------------------------------------------------------

const CRC_TABLE = ( () =>
{
   const t = new Uint32Array( 256 );
   for ( let n = 0; n < 256; ++n )
   {
      let c = n;
      for ( let k = 0; k < 8; ++k )
         c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
   }
   return t;
} )();

function Crc32( bytes )
{
   let c = 0xFFFFFFFF;
   for ( let i = 0; i < bytes.length; ++i )
      c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
   return (c ^ 0xFFFFFFFF) >>> 0;
}

/*
 * The MS-DOS date of "YYYY-MM-DD" (the time is 00:00:00).
 */
function DosDate( date )
{
   const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec( date );
   if ( m === null || +m[1] < 1980 )
      throw new Error( "package: bad release date " + date );
   return ((+m[1] - 1980) << 9) | (+m[2] << 5) | +m[3];
}

/*
 * A zip archive of entries [ { name, data: Buffer } ]: in name order,
 * deflated (stored when that is smaller), one fixed time, no extra field,
 * no comment. Names use forward slashes, ASCII only, no "..", no leading
 * slash, no drive.
 */
function ZipWrite( entries, date )
{
   const dosDate = DosDate( date );
   const sorted = entries.slice().sort( ( a, b ) => (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0 );
   const parts = [];
   const central = [];
   let offset = 0;
   for ( let i = 0; i < sorted.length; ++i )
   {
      const e = sorted[i];
      if ( i > 0 && e.name === sorted[i - 1].name )
         throw new Error( "package: the name " + e.name + " twice" );
      if ( /\\/.test( e.name ) || /^\/|^[A-Za-z]:|(^|\/)\.\.(\/|$)|\/$/.test( e.name ) || !/^[\x21-\x7e]+(\/[\x21-\x7e]+)*$/.test( e.name ) )
         throw new Error( "package: the entry name \"" + e.name + "\" is not a relative path with forward slashes in ASCII" );
      const name = Buffer.from( e.name, "ascii" );
      const deflated = zlib.deflateRawSync( e.data, { level: 9 } );
      const store = deflated.length >= e.data.length;
      const body = store ? e.data : deflated;
      const crc = Crc32( e.data );
      const local = Buffer.alloc( 30 );
      local.writeUInt32LE( 0x04034b50, 0 );
      local.writeUInt16LE( 20, 4 );              // version needed: 2.0
      local.writeUInt16LE( 0, 6 );               // flags
      local.writeUInt16LE( store ? 0 : 8, 8 );   // method
      local.writeUInt16LE( 0, 10 );              // time 00:00:00
      local.writeUInt16LE( dosDate, 12 );
      local.writeUInt32LE( crc, 14 );
      local.writeUInt32LE( body.length, 18 );
      local.writeUInt32LE( e.data.length, 22 );
      local.writeUInt16LE( name.length, 26 );
      local.writeUInt16LE( 0, 28 );              // no extra field
      parts.push( local, name, body );
      const c = Buffer.alloc( 46 );
      c.writeUInt32LE( 0x02014b50, 0 );
      c.writeUInt16LE( 20, 4 );                  // made by: MS-DOS, 2.0
      c.writeUInt16LE( 20, 6 );
      c.writeUInt16LE( 0, 8 );
      c.writeUInt16LE( store ? 0 : 8, 10 );
      c.writeUInt16LE( 0, 12 );
      c.writeUInt16LE( dosDate, 14 );
      c.writeUInt32LE( crc, 16 );
      c.writeUInt32LE( body.length, 20 );
      c.writeUInt32LE( e.data.length, 24 );
      c.writeUInt16LE( name.length, 28 );
      // extra 0, comment 0, disk 0, internal 0, external 0
      c.writeUInt32LE( offset, 42 );
      central.push( c, name );
      offset += 30 + name.length + body.length;
   }
   const cd = Buffer.concat( central );
   const end = Buffer.alloc( 22 );
   end.writeUInt32LE( 0x06054b50, 0 );
   end.writeUInt16LE( sorted.length, 8 );
   end.writeUInt16LE( sorted.length, 10 );
   end.writeUInt32LE( cd.length, 12 );
   end.writeUInt32LE( offset, 16 );
   return Buffer.concat( parts.concat( [ cd, end ] ) );
}

/*
 * The entries of a zip archive written by ZipWrite(): [ { name, data } ],
 * each checked against its CRC.
 */
function ZipRead( zip )
{
   const endAt = zip.length - 22;
   if ( endAt < 0 || zip.readUInt32LE( endAt ) !== 0x06054b50 )
      throw new Error( "package: no end of central directory" );
   const count = zip.readUInt16LE( endAt + 10 );
   let at = zip.readUInt32LE( endAt + 16 );
   const out = [];
   for ( let i = 0; i < count; ++i )
   {
      if ( zip.readUInt32LE( at ) !== 0x02014b50 )
         throw new Error( "package: bad central directory entry " + i );
      const method = zip.readUInt16LE( at + 10 );
      const crc = zip.readUInt32LE( at + 16 );
      const csize = zip.readUInt32LE( at + 20 );
      const nlen = zip.readUInt16LE( at + 28 );
      const xlen = zip.readUInt16LE( at + 30 );
      const clen = zip.readUInt16LE( at + 32 );
      const local = zip.readUInt32LE( at + 42 );
      const name = zip.toString( "ascii", at + 46, at + 46 + nlen );
      const dataAt = local + 30 + zip.readUInt16LE( local + 26 ) + zip.readUInt16LE( local + 28 );
      const body = zip.subarray( dataAt, dataAt + csize );
      const data = (method === 8) ? zlib.inflateRawSync( body ) : Buffer.from( body );
      if ( Crc32( data ) !== crc )
         throw new Error( "package: CRC of " + name );
      out.push( { name, data } );
      at += 46 + nlen + xlen + clen;
   }
   return out;
}

// ----------------------------------------------------------------------------
// updates.xri (D277, D283)
// ----------------------------------------------------------------------------

function XmlEscape( s )
{
   return String( s ).replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" ).replace( /"/g, "&quot;" );
}

/*
 * The repository information of one script package (no address: the
 * repository's is the owner's, question 139).
 */
function XriText( p )
{
   return [
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
      "<xri version=\"1.0\">",
      "   <description>",
      "      <p>" + XmlEscape( REPOSITORY ) + "</p>",
      "   </description>",
      "   <platform os=\"" + PLATFORM.os + "\" arch=\"" + PLATFORM.arch + "\" version=\"" + PLATFORM.version + "\">",
      "      <package fileName=\"" + XmlEscape( p.fileName ) + "\"",
      "               sha1=\"" + p.sha1 + "\"",
      "               type=\"script\"",
      "               releaseDate=\"" + p.releaseDate + "\">",
      "         <title>" + XmlEscape( TITLE + p.version ) + "</title>",
      "         <remove>" ].concat( FOLDERS.map( f => "            " + f ) ).concat( [
      "         </remove>",
      "         <description>",
      "            <p>" + XmlEscape( DESCRIPTION ) + "</p>",
      "         </description>",
      "      </package>",
      "   </platform>",
      "</xri>",
      "" ] ).join( "\n" );
}

/*
 * A small XML reader, enough to check updates.xri: elements with their
 * attributes and text, well-formed nesting, the five predefined entities
 * and numeric references. Returns the root { name, attrs, children, text }.
 */
function XmlParse( text )
{
   const Unescape = s => s.replace( /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, ( m, e ) =>
      (e[0] === "#") ? String.fromCodePoint( (e[1] === "x") ? parseInt( e.slice( 2 ), 16 ) : +e.slice( 1 ) ) :
      { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" }[e] );
   const root = { name: null, attrs: {}, children: [], text: "" };
   const stack = [ root ];
   let at = 0;
   const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)|(<)/g;
   let m;
   while ( (m = re.exec( text )) !== null )
   {
      at = re.lastIndex;
      if ( m[6] !== undefined )
         throw new Error( "xml: a stray '<' at offset " + m.index );
      if ( m[5] !== undefined )
      {
         if ( /&(?!(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);)/.test( m[5] ) )
            throw new Error( "xml: a bare '&' at offset " + m.index );
         stack[stack.length - 1].text += Unescape( m[5] );
         continue;
      }
      if ( m[2] === undefined )
         continue;   // declaration or comment
      if ( m[1] === "/" )
      {
         const top = stack.pop();
         if ( top.name !== m[2] )
            throw new Error( "xml: </" + m[2] + "> closes <" + top.name + ">" );
         continue;
      }
      const attrs = {};
      m[3].replace( /([A-Za-z_][\w.:-]*)\s*=\s*"([^"]*)"/g, ( q, k, v ) => { attrs[k] = Unescape( v ); return q; } );
      const el = { name: m[2], attrs, children: [], text: "" };
      stack[stack.length - 1].children.push( el );
      if ( m[4] !== "/" )
         stack.push( el );
   }
   if ( stack.length !== 1 )
      throw new Error( "xml: <" + stack[stack.length - 1].name + "> is not closed" );
   if ( root.children.length !== 1 || root.text.trim().length > 0 )
      throw new Error( "xml: not one root element" );
   return root.children[0];
}

/*
 * What a parsed updates.xri says of its package: { platform, package,
 * title, remove: [ paths ] }, checked against the format (D277).
 */
function XriRead( text )
{
   const xri = XmlParse( text );
   if ( xri.name !== "xri" || xri.attrs.version !== "1.0" )
      throw new Error( "xri: the root is not <xri version=\"1.0\">" );
   const platforms = xri.children.filter( c => c.name === "platform" );
   if ( platforms.length !== 1 )
      throw new Error( "xri: " + platforms.length + " platform elements" );
   const packages = platforms[0].children.filter( c => c.name === "package" );
   if ( packages.length !== 1 )
      throw new Error( "xri: " + packages.length + " package elements" );
   const p = packages[0];
   const d = /^(\d{4})(\d{2})(\d{2})$/.exec( p.attrs.releaseDate || "" );
   const day = (d !== null) ? new Date( Date.UTC( +d[1], +d[2] - 1, +d[3] ) ) : null;
   if ( d === null || +d[1] < 2010 || day.getUTCMonth() !== +d[2] - 1 || day.getUTCDate() !== +d[3] )
      throw new Error( "xri: the release date \"" + p.attrs.releaseDate + "\" is not a valid YYYYMMDD" );
   if ( !/^[0-9a-f]{40}$/.test( p.attrs.sha1 || "" ) )
      throw new Error( "xri: sha1 is not 40 lower-case hexadecimal digits" );
   const remove = p.children.filter( c => c.name === "remove" ).map( c => c.text ).join( "\n" )
                   .split( /[\n,]/ ).map( s => s.trim() ).filter( s => s.length > 0 );
   const title = p.children.filter( c => c.name === "title" ).map( c => c.text.trim() ).join( "" );
   if ( xri.children.filter( c => c.name === "description" ).length !== 1 || title.length === 0 || title.length > 80 ||
        p.children.filter( c => c.name === "description" ).length !== 1 )
      throw new Error( "xri: a repository description, a package title (80 characters at most) and a description are needed" );
   return { platform: platforms[0].attrs, package: p.attrs, title, remove };
}

// ----------------------------------------------------------------------------
// stage and pack
// ----------------------------------------------------------------------------

function Git( args )
{
   return execFileSync( "git", args, { cwd: ROOT, encoding: "utf8" } );
}

function Sha1( bytes )
{
   return crypto.createHash( "sha1" ).update( bytes ).digest( "hex" );
}

function ListTree( dir )
{
   return require( "./check-public.js" ).ListTree( dir );
}

/*
 * The version and release date of the tree: { version, date }.
 */
function Release()
{
   const text = fs.readFileSync( path.join( ROOT, "src", ID + ".js" ), "utf8" );
   const v = /#define VERSION "([^"]*)"/.exec( text );
   const d = /^\/\/ MicrolensReflectionRemoval\.js - Released (\d{4}-\d{2}-\d{2})$/m.exec( text );
   if ( v === null || d === null )
      throw new Error( "package: the entry script has no VERSION or release date" );
   if ( v[1].includes( "+" ) || require( "./set-version.js" ).ParseVersion( v[1] ) === null )
      throw new Error( "package: VERSION \"" + v[1] + "\" is stamped or not a version: a package is built only from a " +
                       "version that tools/set-version.js wrote" );
   for ( const entry of ENTRIES )
      if ( !fs.readFileSync( path.join( ROOT, entry ), "utf8" ).includes( "#define VERSION \"" + v[1] + "\"" ) )
         throw new Error( "package: " + entry + " has another VERSION than " + v[1] );
   return { version: v[1], date: d[1] };
}

// ----------------------------------------------------------------------------
// the signatures (D279, D383, D459)
// ----------------------------------------------------------------------------

/*
 * Which signature belongs to which entry script. signatures: [ { file, text } ],
 * scripts: [ { name ("X.js"), text } ], changed: when the scripts last
 * changed (a Date). A signature names its script by the script's feature
 * id. Returns [ { file, name ("X.xsgn"), developer } ] in the scripts' order;
 * [] for no signature at all. Whether a signature is genuine only PixInsight
 * can tell.
 */
function MatchSignatures( signatures, scripts, changed )
{
   if ( signatures.length === 0 )
      return [];
   const wanted = scripts.map( s =>
   {
      const id = /^#feature-id\s+([^\s:]+)/m.exec( s.text );
      if ( id === null )
         throw new Error( "package: " + s.name + " has no feature id" );
      return { id: id[1], script: s.name, found: null };
   } );
   for ( const { file, text } of signatures )
   {
      const base = path.basename( file );
      const element = /<Signature\s([^>]*)>/.exec( text );
      const Attribute = name => ((new RegExp( "\\b" + name + "=\"([^\"]*)\"" )).exec( (element !== null) ? element[1] : "" ) || [ "", "" ])[1];
      const made = /<CreationTime>([^<]*)<\/CreationTime>/.exec( text );
      const time = (made !== null) ? new Date( made[1] ) : new Date( NaN );
      if ( !/<xsgn\s/.test( text ) || Attribute( "scriptId" ) === "" || !/<CodeSignature\b[^>]*>[^<]+<\/CodeSignature>/.test( text ) || isNaN( time.getTime() ) )
         throw new Error( "package: " + base + " is not a signature file of PixInsight's CodeSign" );
      const w = wanted.find( e => e.id === Attribute( "scriptId" ) );
      if ( w === undefined )
         throw new Error( "package: " + base + " signs " + Attribute( "scriptId" ) + ", not a script of this package" );
      if ( w.found !== null )
         throw new Error( "package: two signatures of " + w.script + ": " + w.found.base + " and " + base );
      if ( time < changed )
         throw new Error( "package: " + base + " is older than the last commit of src/ (" + time.toISOString() + ", " + changed.toISOString() +
                          "): sign " + w.script + " again" );
      w.found = { file, base, name: w.script.replace( /\.js$/, ".xsgn" ), developer: Attribute( "developerId" ) };
   }
   const missing = wanted.filter( w => w.found === null );
   if ( missing.length > 0 )
      throw new Error( "package: no signature of " + missing.map( w => w.script ).join( ", " ) + ": sign every entry script, or give none" );
   if ( new Set( wanted.map( w => w.found.developer ) ).size > 1 )
      throw new Error( "package: the signatures are of different developers: " + wanted.map( w => w.found.developer ).join( ", " ) );
   return wanted.map( w => ( { file: w.found.file, name: w.found.name, developer: w.found.developer } ) );
}

function Copy( from, to )
{
   fs.mkdirSync( path.dirname( to ), { recursive: true } );
   fs.copyFileSync( from, to );
}

function WriteBytes( to, bytes )
{
   fs.mkdirSync( path.dirname( to ), { recursive: true } );
   fs.writeFileSync( to, bytes );
}

/*
 * The script's folder as the package holds it: a Map of path in the tree to
 * bytes. Every file of src/, each tracked by git, with the bytes of the
 * commit (so the archive does not depend on this checkout), in the flat form
 * that CodeSign can read (tools/flat-scripts.js, D459), and the licence.
 */
function ScriptFiles()
{
   const tracked = Git( [ "ls-files", "-z", "--", "src" ] ).split( "\0" ).filter( s => s.length > 0 );
   for ( const rel of ListTree( path.join( ROOT, "src" ) ) )
      if ( tracked.indexOf( "src/" + rel ) < 0 )
         throw new Error( "package: src/" + rel + " is not in git" );
   const blobs = GitBlobs( ROOT, "HEAD", tracked.concat( [ "LICENSE" ] ) );
   const flat = FlatScripts( blobs, ENTRIES );
   const out = new Map();
   for ( const rel of tracked )
      out.set( FOLDERS[0] + "/" + rel.slice( "src/".length ), flat.get( rel ) || blobs.get( rel ) );
   out.set( FOLDERS[0] + "/LICENSE", blobs.get( "LICENSE" ) );
   return out;
}

/*
 * The public scan of the tree; the number of files it read.
 */
function Scan( tree )
{
   const patterns = path.join( ROOT, "tools", "private-patterns.local.txt" );
   if ( !fs.existsSync( patterns ) )
      throw new Error( "package: no private list (tools/private-patterns.local.txt) for the public scan" );
   const scan = require( "./check-public.js" ).CheckPublic( { root: ROOT, mode: "tree", arg: tree, patterns } );
   if ( scan.finds.length > 0 )
      throw new Error( "package: the public scan found:\n" + scan.finds.map( f => f.file + ":" + f.line + ": " + f.what ).join( "\n" ) );
   return scan.count;
}

/*
 * The pages must come from the sources as they are: the build record of
 * tools/build-doc.js names the version, the date and the SHA-1 of every
 * text and figure. Returns the folder the pages' folders are in.
 */
function CheckDocBuild( release )
{
   const docDir = path.join( ROOT, "dist", "doc" );
   const recordFile = path.join( docDir, "build.json" );
   if ( !fs.existsSync( recordFile ) )
      throw new Error( "package: the guide is not built: run node tools/build-doc.js first" );
   const record = JSON.parse( fs.readFileSync( recordFile, "utf8" ) );
   const sources = require( "./build-doc.js" ).DocSources( ROOT );
   if ( record.version !== release.version || record.date !== release.date || JSON.stringify( record.sources ) !== JSON.stringify( sources ) )
      throw new Error( "package: the guide was built from other sources or for another version: run node tools/build-doc.js again" );
   if ( record.ok !== true )
      throw new Error( "package: the last guide build did not pass: " + (record.problems || []).join( "; " ) );
   return path.join( docDir, "tree", "scripts" );
}

function Stage( options )
{
   const release = Release();
   const dirty = Git( [ "status", "--porcelain" ] ).trim();
   if ( dirty.length > 0 && !options.allowDirty )
      throw new Error( "package: the tree is not clean; commit first:\n" + dirty );
   const out = path.join( ROOT, "dist", "package", release.version );
   const tree = path.join( out, "tree" );
   if ( fs.existsSync( tree ) && ListTree( tree ).some( f => /\.xsgn$/i.test( f ) ) )
      throw new Error( "package: the scripts in " + path.relative( ROOT, tree ) + " are signed: node tools/package.js pack makes the package " +
                       "with them. To stage anew, and sign again, first delete " + path.relative( ROOT, out ) );
   fs.rmSync( out, { recursive: true, force: true } );
   fs.mkdirSync( tree, { recursive: true } );

   for ( const [ name, bytes ] of ScriptFiles() )
      WriteBytes( path.join( tree, name ), bytes );

   // the icon
   const iconPath = "rsc/" + ID + ".svg";
   const icon = GitBlobs( ROOT, "HEAD", [ iconPath ] ).get( iconPath );
   const iconProblems = CheckIcon( icon.toString( "utf8" ), icon.length );
   if ( iconProblems.length > 0 )
      throw new Error( "package: the icon: " + iconProblems.join( "; " ) );
   WriteBytes( path.join( tree, FOLDERS[1], ID + ".svg" ), icon );

   // the documentation
   const docFrom = CheckDocBuild( release );
   for ( const id of PAGES )
      for ( const rel of ListTree( path.join( docFrom, id ) ) )
         Copy( path.join( docFrom, id, rel ), path.join( tree, "doc/scripts", id, rel ) );

   // sizes and the public scan
   const files = ListTree( tree );
   for ( const rel of files )
      if ( fs.statSync( path.join( tree, rel ) ).size > MAX_FILE )
         throw new Error( "package: " + rel + " is larger than 2 MB" );
   console.log( "stage: " + files.length + " files in " + path.relative( ROOT, tree ) + "; the public scan read " + Scan( tree ) +
                " files and found nothing" );
   return { release, out, tree, files };
}

/*
 * The tar program that reads zip archives: Windows' own bsdtar (the Git
 * shell's GNU tar does not), else bsdtar or tar on the path.
 */
function TarProgram()
{
   if ( process.platform === "win32" )
      return path.join( process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe" );
   return "bsdtar";
}

/*
 * Unpacks zipFile into dir with tar (another program than the writer) and
 * compares dir with tree byte for byte. Returns the number of files.
 */
function CheckUnpacked( zipFile, tree, dir )
{
   fs.rmSync( dir, { recursive: true, force: true } );
   fs.mkdirSync( dir, { recursive: true } );
   execFileSync( TarProgram(), [ "-xf", zipFile, "-C", dir ], { stdio: [ "ignore", "pipe", "pipe" ] } );
   const a = ListTree( tree );
   const b = ListTree( dir );
   if ( JSON.stringify( a ) !== JSON.stringify( b ) )
      throw new Error( "package: tar unpacked other files than the tree's: " +
                       b.filter( x => !a.includes( x ) ).concat( a.filter( x => !b.includes( x ) ).map( x => "missing " + x ) ).join( ", " ) );
   for ( const rel of a )
      if ( !fs.readFileSync( path.join( tree, rel ) ).equals( fs.readFileSync( path.join( dir, rel ) ) ) )
         throw new Error( "package: " + rel + " differs after tar -xf" );
   return a.length;
}

/*
 * An updates.xri apart from its signature: { text, developer ("" when it is
 * not signed) }. PixInsight writes the signature after the root element.
 */
function SplitXri( text )
{
   const m = /<Signature\s([^>]*)>[^<]+<\/Signature>\s*$/.exec( text );
   if ( m === null )
      return { text, developer: "" };
   const id = /\bdeveloperId="([^"]+)"/.exec( m[1] );
   if ( id === null )
      throw new Error( "xri: a signature without a developer" );
   return { text: text.slice( 0, m.index ), developer: id[1] };
}

/*
 * The developer who signed the updates.xri in file, when it describes the
 * archive (it is kept then, since any change breaks its signature); else "".
 */
function SignedFor( file, zipName, sha1 )
{
   if ( !fs.existsSync( file ) )
      return "";
   const xri = SplitXri( fs.readFileSync( file, "utf8" ) );
   if ( xri.developer === "" )
      return "";
   const x = XriRead( xri.text );
   return (x.package.fileName === zipName && x.package.sha1 === sha1) ? xri.developer : "";
}

function Pack( staged )
{
   const { release, out, tree } = staged;
   const files = ListTree( tree );

   // the scripts still those of HEAD, and the owner's signatures beside them
   const scripts = ScriptFiles();
   for ( const name of files )
      if ( name.startsWith( FOLDERS[0] + "/" ) && !/\.xsgn$/i.test( name ) && !scripts.has( name ) )
         throw new Error( "package: " + name + " in the tree is not a file of the commit: stage it again" );
   for ( const [ name, bytes ] of scripts )
      if ( !files.includes( name ) || !fs.readFileSync( path.join( tree, name ) ).equals( bytes ) )
         throw new Error( "package: " + name + " in the tree is not the commit's: stage it again" );
   const signatures = MatchSignatures( files.filter( f => /\.xsgn$/i.test( f ) ).map( file => ( { file, text: fs.readFileSync( path.join( tree, file ), "utf8" ) } ) ),
                                       ENTRIES.map( e => ( { name: path.basename( e ), text: scripts.get( FOLDERS[0] + "/" + path.basename( e ) ).toString( "utf8" ) } ) ),
                                       new Date( Git( [ "log", "-1", "--format=%cI", "--", "src" ] ).trim() ) );
   for ( const s of signatures )
      if ( s.file !== FOLDERS[0] + "/" + s.name )
         throw new Error( "package: " + s.file + " must lie beside its script, as " + FOLDERS[0] + "/" + s.name );
   if ( signatures.length > 0 )
      Scan( tree );

   const zipName = ID + "-" + release.version + ".zip";
   const zipFile = path.join( out, zipName );
   const zip = ZipWrite( files.map( name => ( { name, data: fs.readFileSync( path.join( tree, name ) ) } ) ), release.date );
   fs.writeFileSync( zipFile, zip );
   const sha1 = Sha1( fs.readFileSync( zipFile ) );
   const xriFile = path.join( out, "updates.xri" );
   const xriSigned = SignedFor( xriFile, zipName, sha1 );
   if ( xriSigned === "" )
      fs.writeFileSync( xriFile, XriText( { fileName: zipName, sha1, releaseDate: release.date.replace( /-/g, "" ), version: release.version } ) );

   // the checks
   if ( Sha1( ZipWrite( files.map( name => ( { name, data: fs.readFileSync( path.join( tree, name ) ) } ) ), release.date ) ) !== sha1 )
      throw new Error( "package: a second archive of the same tree differs" );
   const entries = ZipRead( fs.readFileSync( zipFile ) );
   for ( const e of entries )
      if ( !FOLDERS.some( f => e.name.startsWith( f + "/" ) ) )
         throw new Error( "package: " + e.name + " lies outside the package's folders" );
   const n = CheckUnpacked( zipFile, tree, path.join( out, "unpacked" ) );
   fs.rmSync( path.join( out, "unpacked" ), { recursive: true, force: true } );
   const x = XriRead( SplitXri( fs.readFileSync( xriFile, "utf8" ) ).text );
   if ( x.package.fileName !== zipName || x.package.sha1 !== Sha1( fs.readFileSync( zipFile ) ) ||
        x.package.type !== "script" || x.package.releaseDate !== release.date.replace( /-/g, "" ) ||
        JSON.stringify( x.remove ) !== JSON.stringify( FOLDERS ) ||
        x.platform.os !== PLATFORM.os || x.platform.arch !== PLATFORM.arch || x.platform.version !== PLATFORM.version )
      throw new Error( "package: updates.xri does not describe the archive: " + JSON.stringify( x ) );
   const size = fs.statSync( zipFile ).size;
   const report = [
      ID + " " + release.version + " (released " + release.date + ")" +
      ((signatures.length > 0) ? ", signed by " + signatures[0].developer + " (" + signatures.map( s => s.name ).join( ", " ) + ")" : ", unsigned") +
      "; updates.xri " + ((xriSigned !== "") ? "signed by " + xriSigned : "unsigned"),
      "archive  " + zipName + ", " + size + " bytes, SHA-1 " + sha1,
      "entries  " + entries.length + ", all under " + FOLDERS.join( ", " ),
      "checks   the same tree gave the same bytes twice; tar -xf (" + path.basename( TarProgram() ) + ") unpacked " + n +
      " files equal to the tree; updates.xri parsed and matches (platform " + x.platform.os + "/" + x.platform.arch + " " +
      x.platform.version + ", " + x.remove.length + " remove paths)",
      "" ].join( "\n" );
   fs.writeFileSync( path.join( out, "package.txt" ), report );
   process.stdout.write( report );
   if ( signatures.length === 0 )
      console.log( "To sign it: with Script > Development > CodeSign, " + ENTRIES.map( e => path.basename( e ) ).join( ", " ) + " in\n   " +
                   path.join( tree, FOLDERS[0] ) + "\nthen node tools/package.js pack, then sign " + xriFile );
   else if ( xriSigned === "" )
      console.log( "Left to sign, with Script > Development > CodeSign:\n   " + xriFile );
   return { zipFile, sha1, size, entries: entries.length };
}

function Main()
{
   const args = process.argv.slice( 2 );
   const options = { step: "all", allowDirty: false };
   for ( let i = 0; i < args.length; ++i )
      if ( args[i] === "stage" || args[i] === "pack" )
         options.step = args[i];
      else if ( args[i] === "--allow-dirty" )
         options.allowDirty = true;   // for trying the tool only (it packs HEAD as committed): never for a package handed out
      else
         throw new Error( "package: unknown argument " + args[i] );
   try
   {
      if ( options.step === "pack" )
      {
         const release = Release();
         const out = path.join( ROOT, "dist", "package", release.version );
         if ( !fs.existsSync( path.join( out, "tree" ) ) )
            throw new Error( "package: nothing staged for " + release.version + ": run node tools/package.js stage first" );
         Pack( { release, out, tree: path.join( out, "tree" ) } );
      }
      else
      {
         const staged = Stage( options );
         if ( options.step === "all" )
            Pack( staged );
      }
   }
   catch ( x )
   {
      console.error( String( x.message || x ) );
      process.exit( 1 );
   }
}

if ( require.main === module )
   Main();

module.exports = { MatchSignatures, SplitXri, ENTRIES, CheckIcon, Crc32, ZipWrite, ZipRead, XriText, XriRead, XmlParse, TarProgram, CheckUnpacked, Sha1, Release, FOLDERS, PLATFORM };

// ----------------------------------------------------------------------------
// EOF package.js - Released 2026-12-31
