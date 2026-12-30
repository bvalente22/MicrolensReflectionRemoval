// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// seam.test.js - Released 2026-11-29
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
 * The seam (design section 6.2): src/core/ uses ES2020, typed arrays and plain
 * objects only. Two checks enforce it:
 *
 * 1. Static: after comments and strings are removed, no core file names a
 *    platform, host or nondeterministic global, and none includes <pjsr/...>.
 * 2. Dynamic: every core file loads alone in the bare vm context, which has
 *    none of those globals, so a reference that runs fails with a
 *    ReferenceError.
 *
 * The last tests prove that a deliberate console reference trips both checks.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const CORE_DIR = path.join( ROOT, "src", "core" );

/*
 * Globals that core code must not name: Node and browser hosts, the PJSR
 * platform, and nondeterministic built-ins.
 */
const FORBIDDEN_GLOBALS = [
   // hosts
   "console", "require", "module", "exports", "process", "global", "Buffer", "__dirname", "__filename",
   "setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "queueMicrotask",
   "performance", "fetch", "window", "document", "navigator", "WebAssembly",
   // nondeterministic or locale-dependent
   "Date", "Intl",
   // PJSR platform
   "CoreApplication", "ImageWindow", "View", "Image", "Parameters", "Settings", "File", "FileFind",
   "Bitmap", "Graphics", "VectorGraphics", "Dialog", "Control", "Sizer", "HorizontalSizer", "VerticalSizer",
   "Thread", "Parallel", "ProcessInstance", "StarDetector", "UndoFlag", "MessageBox", "StdButton", "StdIcon",
   "Console", "processEvents", "gc", "jsAbortRequested"
];

/*
 * Returns [ { name, line } ] for every seam violation in a source text.
 */
function FindSeamViolations( source )
{
   const violations = [];
   const code = PJSRNode.StripCommentsAndStrings( source ).split( "\n" );
   const raw = source.split( /\r?\n/ );
   const names = new RegExp( "(?<![.\\w$])(" + FORBIDDEN_GLOBALS.join( "|" ) + ")(?![\\w$])", "g" );
   for ( let i = 0; i < code.length; ++i )
   {
      for ( const m of code[i].matchAll( names ) )
         violations.push( { name: m[1], line: i + 1 } );
      if ( /\bMath\s*\.\s*random\b/.test( code[i] ) )
         violations.push( { name: "Math.random", line: i + 1 } );
      if ( /^\s*#\s*include\s*</.test( raw[i] ) )
         violations.push( { name: "#include <...>", line: i + 1 } );
   }
   return violations;
}

function CoreFiles()
{
   return fs.readdirSync( CORE_DIR ).filter( f => f.endsWith( ".js" ) ).sort().map( f => path.join( CORE_DIR, f ) );
}

Test( "src/core has at least one file", () =>
{
   assert.ok( CoreFiles().length > 0 );
} );

Test( "no core file names a platform, host or nondeterministic global", () =>
{
   const found = [];
   for ( const file of CoreFiles() )
      for ( const v of FindSeamViolations( fs.readFileSync( file, "utf8" ) ) )
         found.push( path.relative( ROOT, file ) + ":" + v.line + "  " + v.name );
   assert.deepEqual( found, [], "seam violations:\n   " + found.join( "\n   " ) );
} );

// M11q (design 9.1, runLogSeam): the run log's records are core; the clock,
// the file and the Settings switch are pi/MLRRunLog.js's
Test( "runLogSeam: core/MLRRunRecord.js names no clock, console, file or Settings, and loads alone", () =>
{
   const file = path.join( CORE_DIR, "MLRRunRecord.js" );
   assert.deepEqual( FindSeamViolations( fs.readFileSync( file, "utf8" ) ), [] );
   const lib = PJSRNode.Load( file );
   assert.equal( typeof lib.context.MLRRunRecordLine, "function" );
} );

// M12 (design 7.38, D263): what the tool keeps is core text; Settings, the
// icons and the clock are pi/MLRPersistence.js's
Test( "storeSeam: core/MLRStore.js names no Settings, Parameters, file or clock, and loads alone", () =>
{
   const file = path.join( CORE_DIR, "MLRStore.js" );
   assert.ok( CoreFiles().indexOf( file ) >= 0, "core/MLRStore.js is in the list" );
   assert.deepEqual( FindSeamViolations( fs.readFileSync( file, "utf8" ) ), [] );
   const lib = PJSRNode.Load( file );
   for ( const name of [ "MLRParamEncode", "MLRParamDecode", "MLRAsciiJSON", "MLRDialogStateRead", "MLRLastSessionRead" ] )
      assert.equal( typeof lib.context[name], "function", name );
} );

// What PixInsight 1.9.6 writes a warning about: ProcessContainer.at() and a
// folder dialog's directory (now directoryPath)
Test( "no source uses a member that PixInsight calls deprecated", () =>
{
   const bad = [];
   const Walk = dir =>
   {
      for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) )
      {
         const file = path.join( dir, e.name );
         if ( e.isDirectory() )
            Walk( file );
         else if ( e.name.endsWith( ".js" ) )
         {
            const code = PJSRNode.StripCommentsAndStrings( fs.readFileSync( file, "utf8" ) );
            const folders = [ ...code.matchAll( /(\w+) = new GetDirectoryDialog\b/g ) ].map( m => m[1] );
            code.split( "\n" ).forEach( ( line, k ) =>
            {
               if ( folders.some( d => new RegExp( "\\b" + d + "\\.directory\\b" ).test( line ) ) || /\b(processing|initialProcessing|container|steps|pc|all)\.at\(/.test( line ) )
                  bad.push( path.relative( ROOT, file ) + ":" + (k + 1) );
            } );
         }
      }
   };
   Walk( path.join( ROOT, "src" ) );
   assert.deepEqual( bad, [] );
} );

// PixInsight's preprocessor takes // inside a regular expression for a comment
// (PixInsight 1.9.6: "Invalid regular expression: missing /"); Node does not.
Test( "no regular expression of src holds two slashes in a row", () =>
{
   const bad = [];
   const Walk = dir =>
   {
      for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) )
      {
         const file = path.join( dir, e.name );
         if ( e.isDirectory() )
            Walk( file );
         else if ( e.name.endsWith( ".js" ) )
            fs.readFileSync( file, "utf8" ).split( /\r?\n/ ).forEach( ( line, k ) =>
            {
               if ( line.indexOf( "\\/" + "/" ) >= 0 )
                  bad.push( path.relative( ROOT, file ) + ":" + (k + 1) );
            } );
      }
   };
   Walk( path.join( ROOT, "src" ) );
   assert.deepEqual( bad, [] );
} );

// D439: what lies in PixInsight's installation is its own and can change; only
// the documentation folder, whose layout is laid down for scripts, is looked at.
Test( "no file of src reads PixInsight's program folders", () =>
{
   const bad = [];
   for ( const name of fs.readdirSync( path.join( ROOT, "src" ), { recursive: true } ) )
      if ( name.endsWith( ".js" ) &&
           /\b(binDirPath|baseDirPath|etcDirPath|libraryDirPath|rscDirPath|srcDirPath|includeDirPath)\b|-pxm/.test( fs.readFileSync( path.join( ROOT, "src", name ), "utf8" ) ) )
         bad.push( name );
   assert.deepEqual( bad, [] );
} );

Test( "every core file loads alone in the bare context", () =>
{
   for ( const file of CoreFiles() )
      PJSRNode.Load( file );
} );

// (2026-12-24: every file is one global scope, so a second function of a
// name silently replaces the first, in whatever file it stands)
Test( "no two functions of src share a name", () =>
{
   const where = new Map();
   const Walk = dir =>
   {
      for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) )
      {
         const file = path.join( dir, e.name );
         if ( e.isDirectory() )
            Walk( file );
         else if ( e.name.endsWith( ".js" ) )
            for ( const m of fs.readFileSync( file, "utf8" ).matchAll( /^function\s+([\w$]+)/gm ) )
               where.set( m[1], (where.get( m[1] ) || []).concat( path.relative( ROOT, file ) ) );
      }
   };
   Walk( path.join( ROOT, "src" ) );
   assert.ok( where.size > 1000, where.size + " functions read" );
   // the two entry scripts are two programs, never loaded together (D377)
   const entries = require( "../../tools/set-version.js" ).ENTRIES.map( e => path.normalize( e ) );
   assert.deepEqual( where.get( "main" ).slice().sort(), entries.slice().sort() );
   assert.deepEqual( Array.from( where ).filter( ( [ name, files ] ) => name !== "main" && files.length > 1 ), [] );
} );

Test( "the bare context holds only ECMAScript built-ins", () =>
{
   const bare = PJSRNode.CreateBareContext();
   const vm = require( "node:vm" );
   const probe = vm.runInContext(
      "[ typeof console, typeof require, typeof process, typeof Date, typeof Intl, typeof WebAssembly, " +
      "  typeof Math.random, typeof Math.sqrt, typeof Float64Array, typeof CoreApplication ]", bare.context );
   assert.deepEqual( Array.from( probe ),
      [ "undefined", "undefined", "undefined", "undefined", "undefined", "undefined",
        "undefined", "function", "function", "undefined" ] );
   assert.ok( bare.removed.includes( "console" ), "console was present and removed" );
   const evalName = vm.runInContext( "(function(){ try { eval( \"1\" ); return \"allowed\"; } catch ( x ) { return x.name; } })()", bare.context );
   assert.equal( evalName, "EvalError" );
} );

Test( "a deliberate console reference in a core file fails the static seam check", () =>
{
   const source = [
      "#ifndef __Bad_js",
      "#define __Bad_js",
      "// console in a comment is fine, and so is \"console\" in a string",
      "function Bad( x )",
      "{",
      "   console.writeln( x );",
      "   return options.console;",
      "}",
      "#endif"
   ].join( "\n" );
   assert.deepEqual( FindSeamViolations( source ), [ { name: "console", line: 6 } ] );
} );

Test( "a deliberate console reference in a core file fails in the bare context", () =>
{
   const dir = WriteTree( {
      "core/Bad.js": [
         "#ifndef __Bad_js",
         "#define __Bad_js",
         "function Bad( x )",
         "{",
         "   console.writeln( x );",
         "}",
         "#endif",
         ""
      ].join( "\n" ),
      "core/BadAtLoad.js": "console.log( 1 );\n"
   } );
   try
   {
      const lib = PJSRNode.Load( path.join( dir, "core", "Bad.js" ) );
      assert.throws( () => lib.context.Bad( 1 ), x => x.name === "ReferenceError" && /console is not defined/.test( x.message ) );
      assert.throws( () => PJSRNode.Load( path.join( dir, "core", "BadAtLoad.js" ) ),
                     x => x.name === "ReferenceError" && /BadAtLoad\.js:1/.test( x.stack ) );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

// ----------------------------------------------------------------------------
// EOF seam.test.js - Released 2026-11-29
