// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// flat-scripts.test.js - Released 2026-12-31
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
 * tools/flat-scripts.js (D459): the scripts in the form that PixInsight's
 * CodeSign can sign run the same code as those of src/. The comparison here
 * is made with the preprocessor of the Node tests, not with the tool's own.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const { FlatScripts } = require( "../../tools/flat-scripts.js" );
const { ENTRIES } = require( "../../tools/set-version.js" );
const { ListTree } = require( "../../tools/check-public.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

function Blobs( files )
{
   return new Map( Object.entries( files ).map( ( [ name, text ] ) => [ name, Buffer.from( text, "utf8" ) ] ) );
}

function Texts( blobs )
{
   return Object.fromEntries( Array.from( blobs, ( [ name, bytes ] ) => [ name, bytes.toString( "utf8" ) ] ) );
}

/*
 * The lines of code that a script runs, each with its file and its line there
 * (an entry script's lines move). PixInsight's own headers become a line of
 * code, once each, and an #ifeq an #ifdef, since the Node preprocessor cannot
 * read them.
 */
function CodeOf( files, entry, defines )
{
   const dir = WriteTree( Object.fromEntries( Object.entries( files ).map( ( [ name, text ] ) => [ name,
      text.replace( /^#include <pjsr\/([\w\/]+)\.jsh?>$/gm, ( m, n ) => "HEADER_" + n.replace( /\W/g, "_" ) + ";" ).replace( /^#ifeq (\w+) (\w+)$/gm, "#ifdef IS_$1_$2" ) ] ) ) );
   try
   {
      const p = PJSRNode.Preprocess( path.join( dir, entry ), { defines } );
      const code = PJSRNode.StripCommentsAndStrings( p.code ).split( "\n" );
      const lines = p.code.split( "\n" );
      const seen = new Set();
      const out = [];
      for ( let i = 0; i < lines.length; ++i )
      {
         if ( code[i].trim().length === 0 && /^\s*(\/\/|$)/.test( lines[i] ) )
            continue;
         if ( lines[i].startsWith( "HEADER_" ) )
         {
            if ( !seen.has( lines[i] ) )
               out.push( lines[i] );
            seen.add( lines[i] );
            continue;
         }
         const file = path.relative( dir, p.lineMap[i].file ).replace( /\\/g, "/" );
         if ( code[i].trim().length > 0 )   // not the comments at the top of a file, which are read later
            out.push( file + ((file === entry) ? "" : ":" + p.lineMap[i].line) + " " + lines[i] );
      }
      return out;
   }
   finally
   {
      RemoveTree( dir );
   }
}

Test( "flat scripts (D459): each entry script includes every file it needs itself, once; no other file includes anything; every line keeps its number", () =>
{
   const files = {};
   for ( const rel of ListTree( path.join( ROOT, "src" ) ) )
      files["src/" + rel] = fs.readFileSync( path.join( ROOT, "src", rel ), "utf8" ).replace( /\r\n/g, "\n" );
   const flat = Texts( FlatScripts( Blobs( files ), ENTRIES ) );
   assert.deepEqual( Object.keys( flat ).sort(), Object.keys( files ).sort() );
   for ( const [ name, text ] of Object.entries( flat ) )
   {
      const includes = text.split( "\n" ).filter( l => /^\s*#\s*include\b/.test( l ) );
      if ( ENTRIES.includes( name ) )
      {
         assert.ok( includes.length > 50, name + ": " + includes.length + " includes" );
         assert.equal( new Set( includes ).size, includes.length, name + " includes a file twice" );
         continue;
      }
      assert.deepEqual( includes, [], name + " includes a file" );
      const a = files[name].split( "\n" );
      const b = text.split( "\n" );
      assert.equal( b.length, a.length, name );
      for ( let i = 0; i < a.length; ++i )
         assert.ok( a[i] === b[i] || (a[i].startsWith( "#include " ) && /^\/\/ \w+\.jsh? is included by /.test( b[i] )), name + ":" + (i + 1) );
   }
   for ( const entry of ENTRIES )
   {
      const a = CodeOf( files, entry, {} );
      assert.ok( a.length > 10000, entry + ": " + a.length + " lines" );
      const b = CodeOf( flat, entry, {} );
      const at = a.findIndex( ( line, i ) => line !== b[i] );
      assert.ok( at < 0 && a.length === b.length, entry + ": " + a[at] + " / " + b[at] );
   }
} );

Test( "plate solver (D461): PixInsight's solver library is included by the script that solves, with the two macros it asks for, and reaches neither of the other two scripts, which would not start", () =>
{
   const files = {};
   for ( const f of ListTree( path.join( ROOT, "src" ) ) )
      if ( /\.js$/.test( f ) )
         files["src/" + f.replace( /\\/g, "/" )] = fs.readFileSync( path.join( ROOT, "src", f ), "utf8" );
   const Reached = entry =>
   {
      const seen = new Set(), found = [];
      const Go = f =>
      {
         if ( seen.has( f ) )
            return;
         seen.add( f );
         for ( const m of files[f].matchAll( /^#include (?:"([^"]+)"|<(pjsr\/astrometry\/[^>]+)>)/gm ) )
            if ( m[2] !== undefined )
               found.push( f );
            else
               Go( path.posix.normalize( path.posix.join( path.posix.dirname( f ), m[1] ) ) );
      };
      Go( entry );
      return found;
   };
   for ( const entry of ENTRIES )
   {
      const by = Reached( entry );
      if ( entry === "src/MicrolensReflectionRemoval.js" )
      {
         assert.deepEqual( by, [ entry ] );
         const at = files[entry].indexOf( "#include <pjsr/astrometry/" );
         for ( const macro of [ "SETTINGS_MODULE", "TITLE" ] )
            assert.ok( files[entry].search( new RegExp( "^#define " + macro + "\\s", "m" ) ) >= 0 && files[entry].indexOf( "#define " + macro ) < at, macro );
      }
      else
         assert.deepEqual( by, [], entry );
   }
} );

Test( "flat scripts: a circle of includes, PixInsight's headers before the code that uses them, and what is refused", () =>
{
   const Part = ( name, includes, code ) => "/*\n * " + name + "\n * #include \"in a comment.js\"\n */\n\n#ifndef __" + name + "_js\n#define __" + name + "_js\n\n" +
                                            includes.map( i => "#include " + i + "\n" ).join( "" ) + "\n" + code + "\n\n#endif\n";
   const files = {
      "src/E.js": "#engine v8\n#define E 1\n#include \"core/A.js\"\n\nvar e = 1;\n#ifndef MLR_CORE_ONLY\n#include \"ui/D.js\"\n#endif\nrun();\n",
      "src/core/A.js": Part( "A", [ "\"B.js\"" ], "var a = 1;" ),
      "src/core/B.js": Part( "B", [ "\"A.js\"", "\"C.js\"" ], "var b = 1;" ),
      "src/core/C.js": Part( "C", [], "var c = 1;" ),
      "src/ui/D.js": Part( "D", [ "<pjsr/StdIcon.jsh>", "\"../core/C.js\"", "\"F.js\"", "<pjsr/UndoFlag.jsh>" ], "var d = StdIcon_Error;" ),
      "src/ui/F.js": Part( "F", [ "<pjsr/UndoFlag.jsh>" ], "var f = StdIcon_Error;" ) };
   const Flat = changed => Texts( FlatScripts( Blobs( Object.assign( {}, files, changed || {} ) ), [ "src/E.js", "src/NotThere.js" ] ) );
   const flat = Flat();
   assert.equal( flat["src/E.js"], "#engine v8\n#define E 1\n#include \"core/C.js\"\n#include \"core/B.js\"\n#include \"core/A.js\"\n\nvar e = 1;\n" +
                 "#ifndef MLR_CORE_ONLY\n#include <pjsr/StdIcon.jsh>\n#include <pjsr/UndoFlag.jsh>\n#include \"ui/F.js\"\n#include \"ui/D.js\"\n#endif\nrun();\n" );
   for ( const defines of [ {}, { MLR_CORE_ONLY: "" } ] )
      assert.deepEqual( CodeOf( flat, "src/E.js", defines ), CodeOf( files, "src/E.js", defines ) );
   assert.ok( flat["src/core/A.js"].includes( "\n// B.js is included by the script itself" ) && flat["src/core/A.js"].includes( " * #include \"in a comment.js\"\n" ) );
   assert.throws( () => Flat( { "src/core/C.js": Part( "C", [], "var c = 1;\n#include \"A.js\"" ) } ), /C\.js:\d+: an include after the code of line \d+/ );
   assert.throws( () => Flat( { "src/core/C.js": "#include \"A.js\"\n" + files["src/core/C.js"] } ), /C\.js:1: an include outside the include guard/ );
   assert.throws( () => Flat( { "src/core/C.js": Part( "C", [ "\"A.js\" // why" ], "var c = 1;" ) } ), /C\.js:\d+: an include in a form/ );
   assert.throws( () => Flat( { "src/core/C.js": Part( "C", [ "\"G.js\"" ], "var c = 1;" ) } ), /includes src\/core\/G\.js, which is not there/ );
} );

// ----------------------------------------------------------------------------
// EOF flat-scripts.test.js - Released 2026-12-31
