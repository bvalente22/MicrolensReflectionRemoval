// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// flat-scripts.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.40
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The scripts as they are handed out (D459): the files of src/, but each
 * entry script includes every file it needs itself, once, and no other file
 * includes anything.
 *
 * Why: PixInsight's CodeSign follows every #include, at most 16 deep, and
 * knows neither include guards nor #pragma once (tried in 1.9.6). In src/
 * each file includes what it uses, so that the tests can load it alone; for
 * CodeSign that is an endless circle (core/MLRGhostFit.js and
 * core/MLRRemoval.js include each other) and, without the circle, some
 * 16,000 readings of the files and 22 seconds.
 *
 * What changes in the text, and nothing else:
 * - in a file that is not an entry script, a line #include becomes a comment,
 *   so its line numbers stay those of src/;
 * - in an entry script, what an included file needs (ours, and PixInsight's
 *   <pjsr/...>) is included just before it, in the order in which PixInsight
 *   reads it from src/.
 * So the code that runs is the same, line by line and in the same order (only
 * the comments at the top of a file are read later); FlatScripts() compares
 * the two and throws otherwise.
 *
 * tools/package.js and tools/publish.js use it. Look at the result:
 *
 *    node tools/flat-scripts.js <folder>      writes HEAD's scripts there
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );

const INCLUDE = /^#include\s+(?:"([^"]+)"|<([^>]+)>)\s*$/;   // ours, or PixInsight's
const MARK = " is included by the script itself (tools/flat-scripts.js)";

/*
 * The bytes of files (repository paths) as the commit ref holds them, read
 * by one git process, whatever line endings the working copy has
 * (core.autocrlf checks files out with CRLF on Windows): a Map.
 */
function GitBlobs( root, ref, paths )
{
   const input = paths.map( p => ref + ":" + p ).join( "\n" ) + "\n";
   const out = execFileSync( "git", [ "cat-file", "--batch" ], { cwd: root, input, maxBuffer: 256*1024*1024 } );
   const blobs = new Map();
   let at = 0;
   for ( const p of paths )
   {
      const nl = out.indexOf( 10, at );
      const head = (nl < 0) ? [] : out.toString( "utf8", at, nl ).split( " " );
      if ( head.length !== 3 || head[1] !== "blob" )
         throw new Error( "flat-scripts: " + p + " is not a file of " + ref );
      const size = Number( head[2] );
      blobs.set( p, out.subarray( nl + 1, nl + 1 + size ) );
      at = nl + 1 + size + 1;
   }
   return blobs;
}

/*
 * What an #include line m (a match of INCLUDE) in the file names: the
 * repository path of a file of ours, or "<pjsr/X.jsh>".
 */
function Target( file, m )
{
   return (m[1] !== undefined) ? path.posix.normalize( path.posix.join( path.posix.dirname( file ), m[1] ) ) : "<" + m[2] + ">";
}

/*
 * One file that is not an entry script: { lines, includes: [ { at, target } ] }.
 * Throws unless its includes stand inside its guard and before its code: only
 * then can they be read earlier without a change.
 */
function ReadPart( file, text )
{
   const lines = text.split( "\n" );
   const includes = [];
   let guard = 0;         // 1 after #ifndef, 2 after its #define
   let comment = false;   // inside a block comment
   let code = 0;          // the first line of code
   for ( let i = 0; i < lines.length; ++i )
   {
      const line = lines[i];
      if ( comment )
      {
         comment = !line.includes( "*/" );
         continue;
      }
      const m = INCLUDE.exec( line );
      if ( m !== null )
      {
         if ( guard !== 2 )
            throw new Error( "flat-scripts: " + file + ":" + (i + 1) + ": an include outside the include guard" );
         if ( code > 0 )
            throw new Error( "flat-scripts: " + file + ":" + (i + 1) + ": an include after the code of line " + code );
         includes.push( { at: i, target: Target( file, m ) } );
      }
      else if ( /^\s*#\s*include\b/.test( line ) )
         throw new Error( "flat-scripts: " + file + ":" + (i + 1) + ": an include in a form this tool does not know" );
      else if ( guard === 0 && /^#ifndef __\w+_js$/.test( line ) )
         guard = 1;
      else if ( guard === 1 && /^#define __\w+_js$/.test( line ) )
         guard = 2;
      else if ( /^\s*\/\*/.test( line ) )
         comment = !line.includes( "*/" );
      else if ( code === 0 && !/^\s*(\/\/.*)?$/.test( line ) )
         code = i + 1;
   }
   return { lines, includes };
}

/*
 * What PixInsight reads from an entry script, in order: [ "file:line text" ]
 * without empty lines, comments, the include guards and the includes of our
 * own files; PixInsight's headers where they are read first (they have guards
 * too). An entry's own lines have no number, since they move. texts: a Map of
 * path to text.
 */
function Reading( entry, texts )
{
   const seen = new Set();
   const out = [];
   ( function Read( file, from )
   {
      if ( seen.has( file ) )
         return;   // its guard
      seen.add( file );
      if ( file.startsWith( "<" ) )
      {
         out.push( file );
         return;
      }
      if ( !texts.has( file ) )
         throw new Error( "flat-scripts: " + from + " includes " + file + ", which is not there" );
      let comment = false;
      texts.get( file ).split( "\n" ).forEach( ( line, i ) =>
      {
         const m = comment ? null : INCLUDE.exec( line );
         if ( m !== null )
            Read( Target( file, m ), file );
         else if ( comment || /^\s*\/\*/.test( line ) )
            comment = !line.includes( "*/" );
         else if ( !/^\s*(\/\/.*)?$/.test( line ) && !/^#(ifndef|define) __\w+_js$/.test( line ) )
            out.push( file + ((file === entry) ? "" : ":" + (i + 1)) + " " + line );
      } );
   } )( entry, "" );
   return out;
}

/*
 * The flat form of the scripts. blobs: a Map of repository path to bytes, with
 * every .js file of src/ (other files are left out of the result); entries:
 * the entry scripts' paths. Returns a Map of path to bytes.
 */
function FlatScripts( blobs, entries )
{
   const texts = new Map();
   for ( const [ file, bytes ] of blobs )
      if ( /\.js$/.test( file ) )
         texts.set( file, bytes.toString( "utf8" ) );
   const parts = new Map();
   for ( const [ file, text ] of texts )
      if ( !entries.includes( file ) )
         parts.set( file, ReadPart( file, text ) );

   const flat = new Map();
   for ( const [ file, part ] of parts )
   {
      const lines = part.lines.slice();
      for ( const { at, target } of part.includes )
         lines[at] = "// " + target.replace( /^.*\/|>$/g, "" ) + MARK;
      flat.set( file, lines.join( "\n" ) );
   }

   for ( const entry of entries )
   {
      if ( !texts.has( entry ) )
         continue;   // a commit from before that script
      const named = new Set();
      const lines = [];
      const Name = ( file, from ) =>
      {
         if ( named.has( file ) )
            return;
         named.add( file );
         if ( file.startsWith( "<" ) )
         {
            lines.push( "#include " + file );
            return;
         }
         if ( !parts.has( file ) )
            throw new Error( "flat-scripts: " + from + " includes " + file + ", which is not there" );
         for ( const { target } of parts.get( file ).includes )
            Name( target, file );
         lines.push( "#include \"" + path.posix.relative( path.posix.dirname( entry ), file ) + "\"" );
      };
      for ( const line of texts.get( entry ).split( "\n" ) )
      {
         const m = INCLUDE.exec( line );
         if ( m !== null )
            Name( Target( entry, m ), entry );
         else
            lines.push( line );
      }
      flat.set( entry, lines.join( "\n" ) );
   }

   // the same reading, line by line, as from src/
   for ( const entry of entries )
      if ( texts.has( entry ) )
      {
         const a = Reading( entry, texts );
         const b = Reading( entry, flat );
         const at = a.findIndex( ( line, i ) => line !== b[i] );
         if ( at >= 0 || a.length !== b.length )
            throw new Error( "flat-scripts: " + entry + " would not run the same code: " + a[Math.max( 0, at )] + " / " + b[Math.max( 0, at )] );
      }
   return new Map( Array.from( flat, ( [ file, text ] ) => [ file, Buffer.from( text, "utf8" ) ] ) );
}

if ( require.main === module )
{
   const root = path.resolve( __dirname, ".." );
   const to = process.argv[2];
   if ( to === undefined )
   {
      console.error( "usage: node tools/flat-scripts.js <folder>" );
      process.exit( 1 );
   }
   const names = execFileSync( "git", [ "ls-files", "-z", "--", "src" ], { cwd: root, encoding: "utf8" } ).split( "\0" ).filter( s => /\.js$/.test( s ) );
   const flat = FlatScripts( GitBlobs( root, "HEAD", names ), require( "./set-version.js" ).ENTRIES );
   for ( const [ file, bytes ] of flat )
   {
      const out = path.join( path.resolve( to ), path.relative( "src", file ) );
      fs.mkdirSync( path.dirname( out ), { recursive: true } );
      fs.writeFileSync( out, bytes );
   }
   console.log( "flat-scripts: " + flat.size + " files in " + path.resolve( to ) );
}

module.exports = { GitBlobs, FlatScripts };

// ----------------------------------------------------------------------------
// EOF flat-scripts.js - Released 2026-12-31
