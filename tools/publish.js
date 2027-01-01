// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - publishing tool (not shipped)
// ----------------------------------------------------------------------------
// publish.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.42
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * A published copy of the script for everyday use, apart from the
 * development tree (the owner, 2026-12-01): the src/ tree of a commit
 * (HEAD by default; never the working tree's uncommitted edits) is written
 * to dist/MicrolensReflectionRemoval/ (git-ignored), with the version and
 * the date in each script's description, the commit in MLR_BUILD (the run
 * log and a tooltip show it), and a PUBLISHED.txt that says what it is. The
 * scripts are in the flat form of the package (tools/flat-scripts.js, D459).
 * Run it from the project root:
 *
 *    node tools/publish.js [ref] [--to <folder>] [--allow-dirty] [--root <dir>]
 *
 * One version, one copy (the owner, 2026-12-26; D331): refused when the
 * folder already holds this version with another src/ tree (run
 * tools/set-version.js next first, and commit), when it holds a later
 * version, and when CHANGELOG.md has no section for the version.
 *
 * The folder is replaced as a whole. In PixInsight, add the folder in
 * Script > Feature Scripts (and remove the development src/ folder there, if
 * it was added: both use the feature id MicrolensReflectionRemoval), or run
 * <folder>/MicrolensReflectionRemoval.js with Script > Execute Script File.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );
const { ENTRIES, ParseVersion, CompareVersions } = require( "./set-version.js" );
const { GitBlobs, FlatScripts } = require( "./flat-scripts.js" );

/*
 * Throws when the version of ref cannot be published to the folder: Git
 * runs git in the repository.
 */
function CheckVersion( Git, ref, version, to )
{
   if ( ParseVersion( version ) === null )
      throw new Error( "publish: VERSION \"" + version + "\" is not a version of tools/set-version.js" );
   if ( !Git( [ "show", ref + ":CHANGELOG.md" ] ).split( /\r?\n/ ).some( l => l.startsWith( "## [" + version + "]" ) ) )
      throw new Error( "publish: CHANGELOG.md has no section \"## [" + version + "]\" in that commit" );
   const file = path.join( to, "PUBLISHED.txt" );
   if ( !fs.existsSync( file ) )
      return;
   const text = fs.readFileSync( file, "utf8" );
   const was = /^MicrolensReflectionRemoval ([^\s+]+)/.exec( text );
   const commit = /^Commit ([0-9a-f]+)/m.exec( text );
   if ( was === null || commit === null || ParseVersion( was[1] ) === null )
      return;
   const order = CompareVersions( version, was[1] );
   if ( order < 0 )
      throw new Error( "publish: " + was[1] + " is published there already, which is later than " + version );
   let same = false;
   try
   {
      same = Git( [ "rev-parse", commit[1] + ":src" ] ) === Git( [ "rev-parse", ref + ":src" ] );
   }
   catch ( x )
   {
      // the commit of that copy is not in this repository: another tree
   }
   if ( order === 0 && !same )
      throw new Error( "publish: " + version + " is published already, from commit " + commit[1] + ", and src/ has changed since: " +
                       "run node tools/set-version.js next, give it a section in CHANGELOG.md, and commit" );
}

function Main()
{
   const args = process.argv.slice( 2 );
   let ref = "HEAD";
   let ROOT = path.resolve( __dirname, ".." );
   let to = null;
   let allowDirty = false;
   for ( let i = 0; i < args.length; ++i )
      if ( args[i] === "--to" )
         to = path.resolve( args[++i] );
      else if ( args[i] === "--allow-dirty" )
         allowDirty = true;
      else if ( args[i] === "--root" )
         ROOT = path.resolve( args[++i] );
      else
         ref = args[i];
   if ( to === null )
      to = path.join( ROOT, "dist", "MicrolensReflectionRemoval" );
   const Git = list => execFileSync( "git", list, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20, stdio: [ "ignore", "pipe", "pipe" ] } ).trim();
   const commit = Git( [ "rev-parse", "--short", ref ] );
   const subject = Git( [ "log", "-1", "--format=%s", ref ] );
   const date = Git( [ "log", "-1", "--format=%cs", ref ] );
   const dirty = Git( [ "status", "--porcelain", "--", "src" ] );
   if ( ref === "HEAD" && dirty.length > 0 && !allowDirty )
      console.log( "note: src/ has uncommitted changes; they are NOT published (the commit " + commit + " is)." );

   const version = /#define VERSION "([^"]+)"/.exec( Git( [ "show", ref + ":src/MicrolensReflectionRemoval.js" ] ) );
   if ( version === null )
      throw new Error( "publish: no VERSION define in the entry script" );
   CheckVersion( Git, ref, version[1], to );

   // the commit's src/ tree (its bytes, never the working tree's)
   const names = Git( [ "ls-tree", "-r", "--name-only", ref, "--", "src" ] ).split( "\n" ).filter( s => s.length > 0 );
   const blobs = GitBlobs( ROOT, ref, names.concat( [ "LICENSE" ] ) );
   const flat = FlatScripts( blobs, ENTRIES );

   // the folder replaced as a whole
   if ( fs.existsSync( to ) )
      fs.rmSync( to, { recursive: true, force: true } );
   fs.mkdirSync( to, { recursive: true } );
   for ( const name of names )
   {
      const out = path.join( to, path.relative( "src", name ) );
      fs.mkdirSync( path.dirname( out ), { recursive: true } );
      fs.writeFileSync( out, flat.get( name ) || blobs.get( name ) );
   }
   fs.writeFileSync( path.join( to, "LICENSE" ), blobs.get( "LICENSE" ) );

   // the stamp: the description says the version and its date, MLR_BUILD the commit
   for ( const name of ENTRIES )
   {
      const entry = path.join( to, path.relative( "src", name ) );
      if ( !fs.existsSync( entry ) )
         continue;   // a commit from before the second script
      let text = fs.readFileSync( entry, "utf8" );
      if ( !text.includes( "#define MLR_BUILD \"\"" ) )
         throw new Error( "publish: no empty MLR_BUILD define in " + name );
      if ( !text.includes( "#define VERSION \"" + version[1] + "\"" ) )
         throw new Error( "publish: " + name + " has another VERSION than " + version[1] );
      text = text.replace( "#define MLR_BUILD \"\"", "#define MLR_BUILD \"" + commit + "\"" );
      text = text.replace( /(#feature-info[\s\S]*?)(\n#define VERSION)/,
                           ( m, info, rest ) => info.replace( /\s*$/, "" ) + " \\\n   <br/>Version " + version[1] + " (" + date +
                                                ")." + "\n" + rest );
      fs.writeFileSync( entry, text );
   }

   const files = [];
   ( function Walk( dir )
   {
      for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) )
         if ( e.isDirectory() )
            Walk( path.join( dir, e.name ) );
         else
            files.push( path.relative( to, path.join( dir, e.name ) ) );
   } )( to );
   fs.writeFileSync( path.join( to, "PUBLISHED.txt" ),
      "MicrolensReflectionRemoval " + version[1] + "\n" +
      "Commit " + commit + " (" + date + "): " + subject + "\n" +
      "Published " + new Date().toISOString() + " by tools/publish.js from the src/ tree of that commit.\n\n" +
      "Use: in PixInsight, Script > Feature Scripts > Add this folder (and remove the development src/ folder if it\n" +
      "is listed: both use the feature id MicrolensReflectionRemoval); the scripts are then under Script > MLR.\n" +
      "Or run MicrolensReflectionRemoval.js, MLRFixStarGlow.js or MLRCompare.js here with Script > Execute Script File.\n\n" +
      files.length + " files.\n" );
   console.log( "published " + version[1] + " (commit " + commit + ") to " + to + " (" + files.length + " files)" );
}

try
{
   Main();
}
catch ( x )
{
   console.error( String( x.message || x ) );
   process.exit( 1 );
}

// ----------------------------------------------------------------------------
// EOF publish.js - Released 2026-12-31
