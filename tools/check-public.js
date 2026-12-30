// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// check-public.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.26
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The public scan (milestone M13, design 11 (a) 7, D280): reads what would
 * be made public for what must not be.
 *
 *    node tools/check-public.js                 every file git tracks (as in the working tree)
 *    node tools/check-public.js --staged        the files staged for the next commit (their staged text)
 *    node tools/check-public.js --history [ref] every blob and every commit message reachable from ref (main)
 *    node tools/check-public.js --tree <dir>    every file under a folder (a package's staged tree)
 *
 * Options: --root <dir> (the repository; default this one), --patterns
 * <file> (default tools/private-patterns.local.txt; "none" for none).
 *
 * What it looks for:
 *  - the patterns of the owner's private list, tools/private-patterns.local.txt,
 *    which git ignores because the list of private names is itself private:
 *    one pattern a line, a literal text matched in any case, or a regular
 *    expression after "re:" (also in any case); "#" starts a comment line;
 *  - absolute Windows paths (a drive letter, a colon, a slash) and home-folder paths
 *    (/Users/<name>, /home/<name>), except those that begin with a prefix
 *    of tools/public-allow.txt (made-up test paths, the standard
 *    PixInsight installation folder, placeholders such as <you>);
 *  - signing keys files (*.xssk) and private key blocks;
 *  - a tracked file under a path git ignores (added by force).
 *
 * It prints the file and line of each find and exits 1 on any (2 when the
 * private list is missing: a scan without it proves nothing).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );

const DEFAULT_PATTERNS = "tools/private-patterns.local.txt";
const ALLOW_FILE = "tools/public-allow.txt";
// a path's characters: no white space or quote; a <placeholder> allowed;
// " Files" after a drive path continues it (the Program Files folder)
const PATH_CHARS = "(?:<[A-Za-z]+>|[^\\s\"'`<>|*?()\\[\\]{},;])*";
const DRIVE_PATH = new RegExp( "(?<![A-Za-z0-9_\\\\])[A-Za-z]:(?:\\\\\\\\|\\\\|/)" + PATH_CHARS + "(?: Files\\b" + PATH_CHARS + ")?", "g" );
const HOME_PATH = /(?<![A-Za-z0-9_.])\/(?:Users|home)\/(?!<)[A-Za-z0-9._-]+/g;
const KEY_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const BINARY_SUFFIXES = /\.(png|jpe?g|webp|gif|xlsx|xisf|fits?|zip|gz|ico)$/i;

/*
 * The private list: [ { text, re } ] from a file (null: none given).
 */
function ReadPatterns( file )
{
   if ( file === null )
      return [];
   const out = [];
   for ( const raw of fs.readFileSync( file, "utf8" ).split( /\r?\n/ ) )
   {
      const line = raw.trim();
      if ( line.length === 0 || line.startsWith( "#" ) )
         continue;
      if ( line.startsWith( "re:" ) )
         out.push( { text: line, re: new RegExp( line.slice( 3 ), "i" ) } );
      else
         out.push( { text: line, re: new RegExp( line.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" ), "i" ) } );
   }
   return out;
}

/*
 * The allowed paths (tools/public-allow.txt; one a line, "#" comments): a
 * prefix, or the whole path when the line ends with "$"; compared in any
 * case, with forward slashes and single separators.
 */
function ReadAllowed( root )
{
   const file = path.join( root, ALLOW_FILE );
   if ( !fs.existsSync( file ) )
      return [];
   return fs.readFileSync( file, "utf8" ).split( /\r?\n/ ).map( s => s.trim() ).filter( s => s.length > 0 && !s.startsWith( "#" ) )
            .map( s => s.endsWith( "$" ) ? { exact: true, path: NormalPath( s.slice( 0, -1 ) ) } : { exact: false, path: NormalPath( s ) } );
}

function NormalPath( p )
{
   return p.replace( /\\\\/g, "/" ).replace( /\\/g, "/" ).replace( /\/+/g, "/" ).toLowerCase();
}

/*
 * The finds in one text: [ { line, what } ].
 */
function ScanText( text, patterns, allowed )
{
   const finds = [];
   const lines = text.split( /\r?\n/ );
   for ( let i = 0; i < lines.length; ++i )
   {
      const line = lines[i];
      for ( const p of patterns )
         if ( p.re.test( line ) )
            finds.push( { line: i + 1, what: "private pattern \"" + p.text + "\"" } );
      for ( const re of (allowed !== null) ? [ DRIVE_PATH, HOME_PATH ] : [] )
      {
         re.lastIndex = 0;
         let m;
         while ( (m = re.exec( line )) !== null )
         {
            const p = NormalPath( m[0] );
            if ( !allowed.some( a => a.exact ? p === a.path : p.startsWith( a.path ) ) )
               finds.push( { line: i + 1, what: "absolute path \"" + m[0].slice( 0, 60 ) + "\"" } );
         }
      }
      if ( KEY_BLOCK.test( line ) )
         finds.push( { line: i + 1, what: "a private key block" } );
   }
   return finds;
}

/*
 * Scans named texts: items [ { name, text: () => Buffer|string } ].
 * Returns [ { file, line, what } ].
 */
function ScanItems( items, patterns, allowed )
{
   const finds = [];
   for ( const item of items )
   {
      // the file's own name: a blob of the history is named "<path> (blob <id>)"
      const file = item.path || item.name;
      if ( /\.xssk$/i.test( file ) )
         finds.push( { file: item.name, line: 0, what: "a signing keys file" } );
      if ( BINARY_SUFFIXES.test( file ) )
      {
         // binary files: the private list only, on their bytes as Latin-1
         const bytes = item.text();
         const text = Buffer.isBuffer( bytes ) ? bytes.toString( "latin1" ) : String( bytes );
         for ( const p of patterns )
            if ( p.re.test( text ) )
               finds.push( { file: item.name, line: 0, what: "private pattern \"" + p.text + "\" (binary file)" } );
         continue;
      }
      const t = item.text();
      for ( const f of ScanText( Buffer.isBuffer( t ) ? t.toString( "utf8" ) : String( t ), patterns, (file === ALLOW_FILE) ? null : allowed ) )
         finds.push( Object.assign( { file: item.name }, f ) );
   }
   return finds;
}

function GitText( root, args )
{
   return execFileSync( "git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 } );
}

function GitBuffer( root, args )
{
   return execFileSync( "git", args, { cwd: root, maxBuffer: 1 << 30 } );
}

/*
 * Every file under dir, relative, with forward slashes, in name order.
 */
function ListTree( dir )
{
   const out = [];
   ( function Walk( d, rel )
   {
      for ( const e of fs.readdirSync( d, { withFileTypes: true } ).sort( ( a, b ) => (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0 ) )
         if ( e.isDirectory() )
            Walk( path.join( d, e.name ), rel + e.name + "/" );
         else
            out.push( rel + e.name );
   } )( dir, "" );
   return out;
}

/*
 * The items of a mode: { items, extra: [ finds not tied to a text ] }.
 */
function Collect( root, mode, arg )
{
   const extra = [];
   if ( mode === "tree" )
   {
      const dir = path.resolve( arg );
      return { items: ListTree( dir ).map( name => ( { name, text: () => fs.readFileSync( path.join( dir, name ) ) } ) ), extra };
   }
   // tracked files under an ignored path (added by force)
   for ( const name of GitText( root, [ "ls-files", "-z", "--cached", "--ignored", "--exclude-standard" ] ).split( "\0" ) )
      if ( name.length > 0 )
         extra.push( { file: name, line: 0, what: "tracked although git ignores its path (added by force)" } );
   if ( mode === "tracked" )
   {
      const names = GitText( root, [ "ls-files", "-z" ] ).split( "\0" ).filter( s => s.length > 0 );
      return { items: names.filter( n => fs.existsSync( path.join( root, n ) ) )
                           .map( name => ( { name, text: () => fs.readFileSync( path.join( root, name ) ) } ) ), extra };
   }
   if ( mode === "staged" )
   {
      const names = GitText( root, [ "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z" ] ).split( "\0" ).filter( s => s.length > 0 );
      return { items: names.map( name => ( { name, text: () => GitBuffer( root, [ "show", ":" + name ] ) } ) ), extra };
   }
   // history: every blob reachable from the ref, once, and every message
   const ref = arg || "main";
   const items = [];
   const names = new Map();
   for ( const line of GitText( root, [ "rev-list", "--objects", ref ] ).split( "\n" ) )
   {
      const sp = line.indexOf( " " );
      if ( sp > 0 && !names.has( line.slice( 0, sp ) ) )
         names.set( line.slice( 0, sp ), line.slice( sp + 1 ) );
   }
   // one git process reads them all: "<id> <type> <size>\n<bytes>\n" each
   const ids = Array.from( names.keys() );
   const out = execFileSync( "git", [ "cat-file", "--batch" ], { cwd: root, input: ids.join( "\n" ) + "\n", maxBuffer: 1 << 30 } );
   let at = 0;
   while ( at < out.length )
   {
      const nl = out.indexOf( 10, at );
      const head = out.toString( "latin1", at, nl ).split( " " );
      const size = +head[2];
      const bytes = out.subarray( nl + 1, nl + 1 + size );
      at = nl + 1 + size + 1;
      if ( head[1] === "blob" )
         items.push( { name: names.get( head[0] ) + " (blob " + head[0].slice( 0, 10 ) + ")", path: names.get( head[0] ), text: () => bytes } );
   }
   for ( const c of GitText( root, [ "rev-list", ref ] ).split( "\n" ).filter( s => s.length > 0 ) )
      items.push( { name: "commit " + c.slice( 0, 10 ) + " message", text: () => GitText( root, [ "log", "-1", "--format=%an <%ae>%n%B", c ] ) } );
   return { items, extra };
}

/*
 * The scan: { finds, count } (count: the texts read). patterns: a file,
 * or null for none.
 */
function CheckPublic( options )
{
   const root = path.resolve( options.root );
   const patterns = ReadPatterns( options.patterns );
   const allowed = ReadAllowed( root );
   const { items, extra } = Collect( root, options.mode, options.arg );
   const finds = extra.concat( ScanItems( items, patterns, allowed ) );
   return { finds, count: items.length, patterns: patterns.length };
}

function Main()
{
   const args = process.argv.slice( 2 );
   let root = path.resolve( __dirname, ".." );
   let mode = "tracked";
   let arg = null;
   let patterns = undefined;
   for ( let i = 0; i < args.length; ++i )
      if ( args[i] === "--root" )
         root = path.resolve( args[++i] );
      else if ( args[i] === "--patterns" )
         patterns = args[++i];
      else if ( args[i] === "--staged" )
         mode = "staged";
      else if ( args[i] === "--tree" )
      {
         mode = "tree";
         arg = args[++i];
      }
      else if ( args[i] === "--history" )
      {
         mode = "history";
         if ( i + 1 < args.length && !args[i + 1].startsWith( "--" ) )
            arg = args[++i];
      }
      else
      {
         console.error( "check-public: unknown argument " + args[i] );
         process.exit( 2 );
      }
   if ( patterns === undefined )
      patterns = path.join( root, DEFAULT_PATTERNS );
   if ( patterns === "none" )
      patterns = null;
   else if ( !fs.existsSync( patterns ) )
   {
      console.error( "check-public: no private list at " + patterns + ". Write it (one private name or path a line; git " +
                     "ignores it), or pass --patterns none to run the built-in checks alone." );
      process.exit( 2 );
   }
   const r = CheckPublic( { root, mode, arg, patterns } );
   for ( const f of r.finds )
      console.log( f.file + (f.line > 0 ? ":" + f.line : "") + ": " + f.what );
   console.log( "check-public (" + mode + (arg !== null ? " " + arg : "") + "): " + r.count + " texts read, " + r.patterns +
                " private patterns" + (patterns === null ? " (none given)" : "") + ", " + r.finds.length + " finds" );
   process.exit( r.finds.length > 0 ? 1 : 0 );
}

if ( require.main === module )
   Main();

module.exports = { CheckPublic, ScanText, ReadPatterns, ListTree };

// ----------------------------------------------------------------------------
// EOF check-public.js - Released 2026-12-29
