// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// set-version.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.21
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Sets the tool's version (milestone M13, design 11 (a) 1, D273): the
 * entry scripts' #define VERSION (one number for both scripts, D377) and, in every file git tracks under src/
 * and tools/, the banner's line "This file is part of
 * MicrolensReflectionRemoval script version ..." and its two "Released"
 * dates (one release, one date, in every file). Run it from the project
 * root, then commit:
 *
 *    node tools/set-version.js next [--date YYYY-MM-DD] [--root <dir>]
 *    node tools/set-version.js <version> [--date YYYY-MM-DD] [--root <dir>]
 *
 * next (the owner, 2026-12-26; D331: every copy handed out gets the next
 * number): the present version with its last number one higher, 1.0.0 to
 * 1.0.1; of a pre-release, its release.
 *
 * <version> is MAJOR.MINOR.PATCH with an optional pre-release part, such as
 * 1.0.0-rc.1. Refused: a tree with uncommitted changes to tracked files, a
 * version below the present one, a version that already has a git tag
 * (<version> or v<version>), and a build stamp ("+..."). The date defaults
 * to today's.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );

const ENTRY = "src/MicrolensReflectionRemoval.js";
const ENTRIES = [ ENTRY, "src/MLRFixStarGlow.js", "src/MLRBeforeAfter.js" ];
const VERSION_LINE = /(This file is part of MicrolensReflectionRemoval script version )(\S+)/;
const RELEASED_LINE = /^(\s*(?:\/\/|#)\s*(?:EOF\s+)?\S+ - Released )(\d{4}-\d{2}-\d{2})(\s*)$/gm;
const DEFINE_LINE = /#define VERSION "([^"]*)"/;

/*
 * A version as { major, minor, patch, pre: [ identifiers ] }, or null.
 */
function ParseVersion( text )
{
   const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec( text );
   if ( m === null )
      return null;
   return { major: +m[1], minor: +m[2], patch: +m[3], pre: (m[4] !== undefined) ? m[4].split( "." ) : [] };
}

/*
 * Semantic-version precedence: < 0, 0 or > 0. A pre-release sorts before
 * its release; numeric identifiers sort numerically and before others.
 */
function CompareVersions( a, b )
{
   const x = (typeof a === "string") ? ParseVersion( a ) : a;
   const y = (typeof b === "string") ? ParseVersion( b ) : b;
   for ( const k of [ "major", "minor", "patch" ] )
      if ( x[k] !== y[k] )
         return x[k] - y[k];
   if ( x.pre.length === 0 || y.pre.length === 0 )
      return y.pre.length - x.pre.length;
   for ( let i = 0; i < Math.min( x.pre.length, y.pre.length ); ++i )
   {
      const p = x.pre[i];
      const q = y.pre[i];
      if ( p === q )
         continue;
      const pn = /^\d+$/.test( p );
      const qn = /^\d+$/.test( q );
      if ( pn && qn )
         return +p - +q;
      if ( pn !== qn )
         return pn ? -1 : 1;
      return (p < q) ? -1 : 1;
   }
   return x.pre.length - y.pre.length;
}

function Today()
{
   const d = new Date();
   return d.getFullYear() + "-" + String( d.getMonth() + 1 ).padStart( 2, "0" ) + "-" + String( d.getDate() ).padStart( 2, "0" );
}

function ValidDate( text )
{
   const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec( text );
   if ( m === null )
      return false;
   const d = new Date( Date.UTC( +m[1], +m[2] - 1, +m[3] ) );
   return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/*
 * The present version: the entry script's VERSION.
 */
function PresentVersion( root )
{
   const m = DEFINE_LINE.exec( fs.readFileSync( path.join( root, ENTRY ), "utf8" ) );
   if ( m === null )
      throw new Error( "set-version: no #define VERSION in " + ENTRY );
   return m[1];
}

/*
 * The version after this one (D331): 1.0.0 to 1.0.1, 1.0.9 to 1.0.10; a
 * pre-release's own release, 1.0.0-rc.3 to 1.0.0.
 */
function NextVersion( version )
{
   const v = ParseVersion( version );
   if ( v === null )
      throw new Error( "set-version: the present version \"" + version + "\" is not MAJOR.MINOR.PATCH" );
   return v.major + "." + v.minor + "." + (v.patch + ((v.pre.length > 0) ? 0 : 1));
}

/*
 * Sets the version and the date in root's tracked src/ and tools/ files.
 * Returns { from, to, date, files } (files: the paths changed). Throws with
 * the reason when refused.
 */
function SetVersion( root, version, date )
{
   const Git = args => execFileSync( "git", args, { cwd: root, encoding: "utf8" } );
   const v = ParseVersion( version );
   if ( v === null )
      throw new Error( "set-version: \"" + version + "\" is not MAJOR.MINOR.PATCH[-pre-release] (a build stamp \"+...\" is " +
                       "not part of a version)" );
   if ( !ValidDate( date ) )
      throw new Error( "set-version: \"" + date + "\" is not a date YYYY-MM-DD" );
   const dirty = Git( [ "status", "--porcelain", "--untracked-files=no" ] ).trim();
   if ( dirty.length > 0 )
      throw new Error( "set-version: the tree has uncommitted changes; commit them first:\n" + dirty );
   const from = PresentVersion( root );
   const present = ParseVersion( from.replace( /\+.*$/, "" ) );
   if ( present !== null && CompareVersions( v, present ) < 0 )
      throw new Error( "set-version: " + version + " is below the present version " + from );
   const tags = Git( [ "tag", "--list", version, "v" + version ] ).trim();
   if ( tags.length > 0 )
      throw new Error( "set-version: " + version + " already has a git tag (" + tags.split( /\s+/ ).join( ", " ) + ")" );

   const changed = [];
   const names = Git( [ "ls-files", "-z", "--", "src", "tools" ] ).split( "\0" ).filter( s => s.length > 0 ).sort();
   for ( const name of names )
   {
      const file = path.join( root, name );
      const text = fs.readFileSync( file, "utf8" );
      let next = text.replace( VERSION_LINE, ( m, a ) => a + version );
      next = next.replace( RELEASED_LINE, ( m, a, d, b ) => a + date + b );
      if ( ENTRIES.includes( name ) )
         next = next.replace( DEFINE_LINE, "#define VERSION \"" + version + "\"" );
      if ( next !== text )
      {
         fs.writeFileSync( file, next );
         changed.push( name );
      }
   }
   return { from, to: version, date, files: changed };
}

function Main()
{
   const args = process.argv.slice( 2 );
   let version = null;
   let date = Today();
   let root = path.resolve( __dirname, ".." );
   for ( let i = 0; i < args.length; ++i )
      if ( args[i] === "--date" )
         date = args[++i];
      else if ( args[i] === "--root" )
         root = path.resolve( args[++i] );
      else if ( version === null )
         version = args[i];
      else
         throw new Error( "set-version: unexpected argument " + args[i] );
   if ( version === null )
   {
      console.log( "usage: node tools/set-version.js next|<version> [--date YYYY-MM-DD]" );
      process.exit( 2 );
   }
   try
   {
      const r = SetVersion( root, (version === "next") ? NextVersion( PresentVersion( root ) ) : version, date );
      console.log( "set-version: " + r.from + " -> " + r.to + ", released " + r.date + "; " + r.files.length +
                   " files changed. Give it a section in CHANGELOG.md and commit before publishing or building a package." );
   }
   catch ( x )
   {
      console.error( String( x.message || x ) );
      process.exit( 1 );
   }
}

if ( require.main === module )
   Main();

module.exports = { ENTRIES, ParseVersion, CompareVersions, NextVersion, SetVersion, PresentVersion, ValidDate };

// ----------------------------------------------------------------------------
// EOF set-version.js - Released 2026-12-29
