// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test tooling (not shipped)
// ----------------------------------------------------------------------------
// package-prepare.js - Released 2026-12-06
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
 * M13 (design 11 (a) 6, D278; 9.1's packageRuns and iconRenders), the Node
 * half: unpacks the archive tools/package.js made into
 * tests/pi/output/package/tree/ with tar (never into the PixInsight
 * installation), checks that every entry lies under the package's
 * folders, and writes the two wrappers and the command script that
 * tests/pi/MLRPackageTests.js runs:
 *
 *    node tests/pi/package-prepare.js [archive.zip]
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/output/package/package.scp -Out tests/pi/output/package/package.txt -TimeoutMinutes 10
 *
 * Without an argument the archive is dist/package/<version>/ of the entry
 * script's present version. A failing "run -c+" ends the command script and
 * PixInsight then waits: the driver's timeout is the failure signal (the
 * console log is beside the result file).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );
const P = require( "../../tools/package.js" );

const ROOT = path.resolve( __dirname, "..", ".." );
const ID = "MicrolensReflectionRemoval";
const DIR = path.join( ROOT, "tests", "pi", "output", "package" );
const SCENE = "window";

function Slashes( p )
{
   return p.replace( /\\/g, "/" );
}

/*
 * A wrapper of an entry script: library mode, the tests' Settings prefix
 * and run-log folder, the scene's plan options (as MLRIconTests.js adds
 * them), then main(), which in automation mode corrects the active image
 * into a new window.
 */
function Wrapper( entry, what, extras )
{
   return [
      "#engine v8",
      "",
      "// Written by tests/pi/package-prepare.js (M13, design 11 (a) 6): " + what + ",",
      "// in library mode with the tests' Settings prefix and run-log folder,",
      "// then main(), which corrects the active image into a new window.",
      "",
      "#define MLR_LIBRARY_MODE",
      "#include \"" + Slashes( entry ) + "\"",
      "",
      "MLR_PROFILE_SETTINGS_PREFIX = \"MicrolensReflectionRemoval_Test/\";",
      "MLR_RUNLOG_FOLDER = " + JSON.stringify( Slashes( path.join( DIR, "runlogs" ) ) ) + ";",
      "MLR_RUNLOG_DEFAULT = true;",
      "",
      "(function( extras )",
      "{",
      "   const imported = MLRImportTelescopeParameters;",
      "   MLRImportTelescopeParameters = function()",
      "   {",
      "      return Object.assign( imported(), JSON.parse( extras ) );",
      "   };",
      "})( " + JSON.stringify( extras ) + " );",
      "main();",
      "" ].join( "\n" );
}

function Main( argv )
{
   const release = P.Release();
   const zip = path.resolve( (argv.length > 0) ? argv[0] :
                             path.join( ROOT, "dist", "package", release.version, ID + "-" + release.version + ".zip" ) );
   if ( !fs.existsSync( zip ) )
      throw new Error( "package-prepare: no archive " + zip + ": run node tools/package.js first" );
   const bytes = fs.readFileSync( zip );

   // the entries, read by the tool's reader and listed by tar
   const entries = P.ZipRead( bytes ).map( e => e.name );
   const listed = execFileSync( P.TarProgram(), [ "-tf", zip ], { encoding: "utf8" } ).split( /\r?\n/ ).filter( s => s.length > 0 && !s.endsWith( "/" ) );
   if ( JSON.stringify( listed.slice().sort() ) !== JSON.stringify( entries.slice().sort() ) )
      throw new Error( "package-prepare: tar lists other entries than the archive's directory" );
   const outside = listed.filter( n => n.includes( ".." ) || n.startsWith( "/" ) || !P.FOLDERS.some( f => n.startsWith( f + "/" ) ) );
   if ( outside.length > 0 )
      throw new Error( "package-prepare: entries outside the package's folders: " + outside.join( ", " ) );

   // the unpacked tree
   fs.rmSync( DIR, { recursive: true, force: true } );
   const tree = path.join( DIR, "tree" );
   fs.mkdirSync( tree, { recursive: true } );
   fs.mkdirSync( path.join( DIR, "runlogs" ), { recursive: true } );
   execFileSync( P.TarProgram(), [ "-xf", zip, "-C", tree ], { stdio: [ "ignore", "pipe", "pipe" ] } );

   // the wrappers and the command script
   const spec = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   const scene = spec.scenes.find( e => e.name === SCENE );
   const extras = JSON.stringify( scene.plan || {} );
   const unpackedEntry = path.join( tree, P.FOLDERS[0], ID + ".js" );
   fs.writeFileSync( path.join( DIR, "MLRSrcEntry.js" ), Wrapper( path.join( ROOT, "src", ID + ".js" ), "the entry script of src/", extras ) );
   fs.writeFileSync( path.join( DIR, "MLRPackageEntry.js" ), Wrapper( unpackedEntry, "the unpacked archive's entry script", extras ) );
   const out = Slashes( path.join( DIR, "package.txt" ) );
   const me = Slashes( path.join( ROOT, "tests", "pi", "MLRPackageTests.js" ) );
   const Run = mode => "run -a=\"" + out + "\" -a=\"" + Slashes( ROOT ) + "\" -a=" + mode + " \"" + me + "\"";
   fs.writeFileSync( path.join( DIR, "package.scp" ), [
      ...P.ENTRIES.map( e => "run -c+ \"" + Slashes( path.join( tree, P.FOLDERS[0], path.basename( e ) ) ) + "\"" ),
      Run( "syntax" ),
      Run( "prepare" ),
      "run \"" + Slashes( path.join( DIR, "MLRSrcEntry.js" ) ) + "\"",
      Run( "activate" ),
      "run \"" + Slashes( path.join( DIR, "MLRPackageEntry.js" ) ) + "\"",
      Run( "check" ),
      Run( "done" ),
      "" ].join( "\n" ) );
   fs.writeFileSync( path.join( DIR, "package.json" ), JSON.stringify( {
      archive: path.basename( zip ), size: bytes.length, sha1: P.Sha1( bytes ), version: release.version, scene: SCENE,
      entries } ) + "\n" );
   console.log( "package-prepare: " + path.basename( zip ) + " (" + bytes.length + " bytes, SHA-1 " + P.Sha1( bytes ) + "): " +
                entries.length + " entries, all under the package's folders, unpacked by tar into " + Slashes( path.relative( ROOT, tree ) ) +
                "; run tests/pi/output/package/package.scp next" );
}

try
{
   Main( process.argv.slice( 2 ) );
}
catch ( x )
{
   console.error( String( x.message || x ) );
   process.exitCode = 1;
}

// ----------------------------------------------------------------------------
// EOF package-prepare.js - Released 2026-12-06
