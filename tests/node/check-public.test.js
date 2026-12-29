// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// check-public.test.js - Released 2026-12-06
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
 * tools/check-public.js (milestone M13; design 11 (a) 7, D280; 9.1's
 * checkPublic): a made-up repository with a planted private name, an
 * absolute path, a keys file and a file added by force under an ignored
 * folder, scanned with a pattern file of the test's own. The owner's own
 * pattern file is never read here: every call names the test's.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const CP = require( "../../tools/check-public.js" );

const TOOL = path.join( ROOT, "tools", "check-public.js" );

function Git( dir, args )
{
   return execFileSync( "git", [ "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "init.defaultBranch=main" ].concat( args ),
                        { cwd: dir, encoding: "utf8", stdio: [ "ignore", "pipe", "pipe" ] } );
}

/*
 * Runs the tool; returns { code, out }.
 */
function Run( args )
{
   try
   {
      return { code: 0, out: execFileSync( process.execPath, [ TOOL ].concat( args ), { encoding: "utf8", stdio: [ "ignore", "pipe", "pipe" ] } ) };
   }
   catch ( x )
   {
      return { code: x.status, out: String( x.stdout ) + String( x.stderr ) };
   }
}

// the planted absolute paths, put together at run time so that this file
// itself holds none (the scan reads it too)
const PLANT_DRIVE = [ "D", ":\\Astro\\master.xisf" ].join( "" );
const PLANT_HOME = [ "/ho", "me/someone" ].join( "" );

function CleanFiles()
{
   return {
      ".gitignore": "secret/\n*.xssk\n",
      "README.md": "# A tool\n\nInstall it from C:\\Program Files\\PixInsight, logs in C:\\Users\\<you>\\logs.\n",
      "src/a.js": "// nothing private here\nvar x = 1;\n",
      "tools/public-allow.txt": "C:/Program Files/PixInsight\nC:/Users/<\n"
   };
}

Test( "checkPublic: a clean made-up folder passes; the planted names, the absolute paths and the keys file are found with file and line", () =>
{
   const dir = WriteTree( CleanFiles() );
   const patterns = WriteTree( { "patterns.txt": "# the test's own list\nPlantedName\nre:\\bQX[0-9]+QX\\b\n" } );
   const list = path.join( patterns, "patterns.txt" );
   try
   {
      const clean = CP.CheckPublic( { root: dir, mode: "tree", arg: dir, patterns: list } );
      assert.deepEqual( clean.finds, [] );
      assert.ok( clean.count >= 4, clean.count + " files read" );
      fs.writeFileSync( path.join( dir, "src", "a.js" ), "// nothing private here\nvar who = \"plantedname\";\nvar id = \"QX42QX\";\n" );
      fs.writeFileSync( path.join( dir, "docs.md" ), "line one\nsee " + PLANT_DRIVE + " and " + PLANT_HOME + "/x\n" );
      fs.writeFileSync( path.join( dir, "keys.xssk" ), "not really keys" );
      const lines = CP.CheckPublic( { root: dir, mode: "tree", arg: dir, patterns: list } ).finds.map( f => f.file + ":" + f.line + ": " + f.what );
      const want = [ /^src\/a\.js:2: private pattern "PlantedName"$/, /^src\/a\.js:3: private pattern "re:/,
                     "docs.md:2: absolute path \"" + PLANT_DRIVE + "\"", "docs.md:2: absolute path \"" + PLANT_HOME + "\"",
                     /^keys\.xssk:0: a signing keys file$/ ];
      for ( const w of want )
         assert.ok( lines.some( l => (typeof w === "string") ? l === w : w.test( l ) ), "not found: " + w + "\n" + lines.join( "\n" ) );
      assert.equal( lines.length, want.length, lines.join( "\n" ) );
   }
   finally
   {
      RemoveTree( dir );
      RemoveTree( patterns );
   }
} );

// the git modes spawn git a few dozen times: over 2 s on Windows
Test( "checkPublic (git): a clean made-up repository passes; the plants and the forced files are found in what git tracks, stages and has committed; the command line exits 1, or 2 without a pattern file", () =>
{
   const dir = WriteTree( CleanFiles() );
   const patterns = WriteTree( { "patterns.txt": "# the test's own list\nPlantedName\nre:\\bQX[0-9]+QX\\b\n" } );
   const list = path.join( patterns, "patterns.txt" );
   try
   {
      Git( dir, [ "init", "-q" ] );
      Git( dir, [ "add", "-A" ] );
      Git( dir, [ "commit", "-q", "-m", "clean" ] );
      const clean = Run( [ "--root", dir, "--patterns", list ] );
      assert.equal( clean.code, 0, clean.out );
      assert.match( clean.out, /0 finds/ );

      // the plants
      fs.writeFileSync( path.join( dir, "src", "a.js" ), "// nothing private here\nvar who = \"plantedname\";\nvar id = \"QX42QX\";\n" );
      fs.writeFileSync( path.join( dir, "docs.md" ), "line one\nsee " + PLANT_DRIVE + " and " + PLANT_HOME + "/x\n" );
      fs.writeFileSync( path.join( dir, "keys.xssk" ), "not really keys" );
      // a figure whose bytes read as a drive path: binary, so no find
      fs.writeFileSync( path.join( dir, "figure.jpg" ), Buffer.from( [ 0xff, 0xd8, 0x79, 0x3a, 0x5c, 0x9a, 0x33, 0x4b, 0xff, 0xd9 ] ) );
      fs.mkdirSync( path.join( dir, "secret" ) );
      fs.writeFileSync( path.join( dir, "secret", "data.txt" ), "private" );
      Git( dir, [ "add", "src/a.js", "docs.md", "figure.jpg" ] );
      Git( dir, [ "add", "-f", "keys.xssk", "secret/data.txt" ] );
      const r = CP.CheckPublic( { root: dir, mode: "tracked", arg: null, patterns: list } );
      const lines = r.finds.map( f => f.file + ":" + f.line + ": " + f.what );
      const want = [ /^src\/a\.js:2: private pattern "PlantedName"$/, /^src\/a\.js:3: private pattern "re:/,
                     "docs.md:2: absolute path \"" + PLANT_DRIVE + "\"", "docs.md:2: absolute path \"" + PLANT_HOME + "\"",
                     /^keys\.xssk:0: a signing keys file$/, /^keys\.xssk:0: tracked although git ignores/,
                     /^secret\/data\.txt:0: tracked although git ignores/ ];
      for ( const w of want )
         assert.ok( lines.some( l => (typeof w === "string") ? l === w : w.test( l ) ), "not found: " + w + "\n" + lines.join( "\n" ) );
      assert.equal( lines.length, want.length, lines.join( "\n" ) );
      // the command line: exit 1, the finds printed
      const cli = Run( [ "--root", dir, "--patterns", list ] );
      assert.equal( cli.code, 1 );
      assert.match( cli.out, /src\/a\.js:2: private pattern "PlantedName"/ );
      // --staged reads the staged texts only
      const staged = CP.CheckPublic( { root: dir, mode: "staged", arg: null, patterns: list } );
      assert.ok( staged.finds.some( f => f.file === "docs.md" && f.line === 2 ), "staged" );
      // --history: nothing of the plants is committed yet; then it is
      const h0 = CP.CheckPublic( { root: dir, mode: "history", arg: "main", patterns: list } ).finds.filter( f => !/ignores/.test( f.what ) );
      assert.equal( h0.length, 0, JSON.stringify( h0 ) );
      Git( dir, [ "commit", "-q", "-m", "plants by QX7QX" ] );
      const h = CP.CheckPublic( { root: dir, mode: "history", arg: "main", patterns: list } );
      assert.ok( h.finds.some( f => /^src\/a\.js \(blob/.test( f.file ) && f.line === 2 ), "history blob" );
      assert.ok( h.finds.some( f => /^commit [0-9a-f]+ message$/.test( f.file ) ), "history message" );
      // a blob is known by its path (the 2026-12-08 dry run: a figure read
      // as text; a keys file would have passed)
      assert.ok( h.finds.some( f => /^keys\.xssk \(blob/.test( f.file ) && f.what === "a signing keys file" ), "history keys file" );
      assert.ok( !h.finds.some( f => /^figure\.jpg/.test( f.file ) ), "history binary: " +
                 JSON.stringify( h.finds.filter( f => /^figure/.test( f.file ) ) ) );
      // a folder (a package's tree), and a missing pattern file
      const t = CP.CheckPublic( { root: dir, mode: "tree", arg: path.join( dir, "src" ), patterns: list } );
      assert.ok( t.finds.some( f => f.file === "a.js" && f.line === 2 ), "tree" );
      const none = Run( [ "--root", dir, "--patterns", path.join( patterns, "missing.txt" ) ] );
      assert.equal( none.code, 2 );
   }
   finally
   {
      RemoveTree( dir );
      RemoveTree( patterns );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF check-public.test.js - Released 2026-12-06
