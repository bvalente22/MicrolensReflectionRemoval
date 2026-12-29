// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPackageTests.js - Released 2026-12-06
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
 * M13 (design 11 (a) 2 and 6, D274, D278; 9.1's packageRuns and
 * iconRenders): the package tried in PixInsight, never installed. The
 * Node half (tests/pi/package-prepare.js) unpacks the archive into
 * tests/pi/output/package/tree/ and writes the command script that runs
 * this file's modes around the two wrappers:
 *
 *    node tests/pi/package-prepare.js
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/output/package/package.scp -Out tests/pi/output/package/package.txt -TimeoutMinutes 10
 *
 * The modes (the third script argument):
 *
 * syntax   after "run -c+" on the unpacked entry script: reached only when
 *          the check passed (a failing command ends the command script).
 * prepare  opens the scene three times (the original, the window src/
 *          corrects, the window the unpacked tool corrects) and makes the
 *          second active.
 * activate makes the third active, after the run from src/.
 * check    compares, renders the unpacked icon, reads the unpacked tree and
 *          the run logs.
 * done     the last line.
 */

#engine v8

#include <pjsr/UndoFlag.jsh>

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"
#include "MLRPiShared.js"

var MLR_PKG_ORIGINAL = "MLRPkgOriginal";
var MLR_PKG_SRC = "MLRPkgSrc";
var MLR_PKG_TREE = "MLRPkgTree";
var MLR_PKG_ID = "MicrolensReflectionRemoval";
var MLR_PKG_FOLDERS = [ "src/scripts/" + MLR_PKG_ID, "rsc/icons/script/" + MLR_PKG_ID, "doc/scripts/" + MLR_PKG_ID, "doc/scripts/MLRFixStarGlow", "doc/scripts/MLRBeforeAfter" ];

var s_MLRPkgOut = null;
var s_MLRPkgLines = [];

function MLRPkgEmit( line )
{
   s_MLRPkgLines.push( line );
   console.writeln( "<end><cbr><raw>" + line + "</raw>" );
   console.flush();
   File.writeTextFile( s_MLRPkgOut, s_MLRPkgLines.join( "\n" ) + "\n" );
}

function MLRPkgCheck( name, fn )
{
   try
   {
      const note = fn();
      MLRPkgEmit( "PASS " + name + ((typeof note === "string" && note.length > 0) ? ": " + note : "") );
   }
   catch ( x )
   {
      MLRPkgEmit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) +
                  ((x !== null && typeof x === "object" && x.stack !== undefined) ?
                   " | stack: " + String( x.stack ).split( "\n" ).slice( 1, 6 ).join( " | " ) : "") );
   }
}

function MLRPkgAssert( condition, message )
{
   if ( !condition )
      throw new Error( message );
}

function MLRPkgDir( root )
{
   return root + "/tests/pi/output/package";
}

/*
 * The files under dir, as paths relative to it, in name order.
 */
function MLRPkgFiles( dir, prefix )
{
   const out = [];
   const f = new FileFind;
   const sub = [];
   if ( f.begin( dir + "/*" ) )
      do
         if ( f.name !== "." && f.name !== ".." )
         {
            if ( f.isDirectory )
               sub.push( f.name );
            else
               out.push( prefix + f.name );
         }
      while ( f.next() );
   f.end();
   for ( const s of sub )
      for ( const n of MLRPkgFiles( dir + "/" + s, prefix + s + "/" ) )
         out.push( n );
   return out.sort();
}

function MLRPkgScene( root )
{
   const spec = JSON.parse( File.readTextFile( root + "/tests/pi/scenes.json" ) );
   const entry = spec.scenes.find( e => e.name === "window" );
   return { entry, scene: MLRTestScene( entry ) };
}

function MLRPkgWindow( scene, entry, id )
{
   const W = scene.width;
   const channels = scene.composite;
   const w = new ImageWindow( W, scene.height, channels.length, 32, true, channels.length >= 3, id );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile,
                   ( y0, rows ) => channels.map( c => c.subarray( y0*W, (y0 + rows)*W ) ), { stripRows: 64 } );
   w.keywords = MLRTestKeywords( entry ).map( k => new FITSKeyword( k.name, k.value, "" ) );
   return w;
}

function MLRPkgView( id )
{
   const w = ImageWindow.windowById( id );
   MLRPkgAssert( !w.isNull, "no window " + id + "; open: " + ImageWindow.windows.map( q => q.mainView.id ).join( ", " ) );
   return w.mainView;
}

/*
 * The number of samples that differ between two views (-1 when the shapes
 * differ).
 */
function MLRPkgDiff( a, b )
{
   const x = MLRReadChannels( a.image );
   const y = MLRReadChannels( b.image );
   if ( x.length !== y.length )
      return -1;
   let n = 0;
   for ( let c = 0; c < x.length; ++c )
   {
      if ( x[c].length !== y[c].length )
         return -1;
      for ( let i = 0; i < x[c].length; ++i )
         if ( x[c][i] !== y[c][i] )
            ++n;
   }
   return n;
}

// ----------------------------------------------------------------------------

function MLRPkgSyntax( root )
{
   MLRPkgCheck( "packageSyntax: run -c+ passed on the three unpacked entry scripts and every file they include", () =>
   {
      const p = JSON.parse( File.readTextFile( MLRPkgDir( root ) + "/package.json" ) );
      return p.archive + ", " + p.size + " bytes, SHA-1 " + p.sha1 + "; the command script went on past the check";
   } );
}

function MLRPkgPrepare( root )
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   Settings.remove( MLRRunLogEnabledKey() );
   const { entry, scene } = MLRPkgScene( root );
   const windows = [ MLR_PKG_ORIGINAL, MLR_PKG_TREE, MLR_PKG_SRC ].map( id => MLRPkgWindow( scene, entry, id ) );
   for ( const w of windows )
      w.show();
   windows[2].bringToFront();
   MLRPkgEmit( "INFO the scene " + entry.name + " (" + scene.width + " x " + scene.height + ") opened three times; active: " +
               ImageWindow.activeWindow.mainView.id );
}

function MLRPkgActivate()
{
   MLRPkgCheck( "packageSrcRun: the entry script of src/ corrected the active window into a new one", () =>
   {
      const out = MLRPkgView( MLR_PKG_SRC + "_mlr" );
      MLRPkgView( MLR_PKG_TREE ).window.bringToFront();
      MLRPkgAssert( ImageWindow.activeWindow.mainView.id === MLR_PKG_TREE, "active: " + ImageWindow.activeWindow.mainView.id );
      return out.id + "; active now " + MLR_PKG_TREE;
   } );
}

function MLRPkgCheckAll( root )
{
   const dir = MLRPkgDir( root );
   const tree = dir + "/tree";

   MLRPkgCheck( "packageRuns: the unpacked tool corrects the scene bit for bit as src/ does", () =>
   {
      const a = MLRPkgView( MLR_PKG_TREE + "_mlr" );
      const b = MLRPkgView( MLR_PKG_SRC + "_mlr" );
      const d = MLRPkgDiff( a, b );
      MLRPkgAssert( d === 0, d + " samples differ" );
      const changed = MLRPkgDiff( a, MLRPkgView( MLR_PKG_ORIGINAL ) );
      MLRPkgAssert( changed > 0, "nothing corrected" );
      MLRPkgAssert( MLRPkgDiff( MLRPkgView( MLR_PKG_TREE ), MLRPkgView( MLR_PKG_ORIGINAL ) ) === 0, "the active window itself changed" );
      return changed + " samples corrected in " + a.id + ", identical to " + b.id;
   } );

   MLRPkgCheck( "packageFiles: every unpacked file lies under the package's folders; the script, its licence, the icon and the three scripts' pages are there", () =>
   {
      const files = MLRPkgFiles( tree, "" );
      const outside = files.filter( f => !MLR_PKG_FOLDERS.some( d => f.indexOf( d + "/" ) === 0 ) );
      MLRPkgAssert( outside.length === 0, "outside: " + outside.join( ", " ) );
      for ( const f of [ MLR_PKG_FOLDERS[0] + "/" + MLR_PKG_ID + ".js", MLR_PKG_FOLDERS[0] + "/LICENSE",
                         MLR_PKG_FOLDERS[1] + "/" + MLR_PKG_ID + ".svg", MLR_PKG_FOLDERS[2] + "/" + MLR_PKG_ID + ".html",
                         MLR_PKG_FOLDERS[3] + "/MLRFixStarGlow.html", MLR_PKG_FOLDERS[4] + "/MLRBeforeAfter.html" ] )
         MLRPkgAssert( files.indexOf( f ) >= 0, "missing " + f );
      const p = JSON.parse( File.readTextFile( dir + "/package.json" ) );
      MLRPkgAssert( JSON.stringify( files ) === JSON.stringify( p.entries.slice().sort() ), "the unpacked files are not the archive's entries" );
      const n = f => files.filter( q => q.indexOf( f + "/" ) === 0 ).length;
      return files.length + " files: " + MLR_PKG_FOLDERS.map( f => f + " " + n( f ) ).join( ", " );
   } );

   MLRPkgCheck( "iconRenders: the unpacked icon renders at 16, 24, 48 and 512 px, no bitmap blank or of one colour", () =>
   {
      const file = tree + "/" + MLR_PKG_FOLDERS[1] + "/" + MLR_PKG_ID + ".svg";
      const notes = [];
      for ( const size of [ 16, 24, 48, 512 ] )
      {
         const b = Bitmap.fromSVGFile( file, size, size );
         MLRPkgAssert( b.width === size && b.height === size, size + " px: a bitmap of " + b.width + " x " + b.height );
         const colours = {};
         let opaque = 0;
         let k = 0;
         for ( let y = 0; y < size; ++y )
            for ( let x = 0; x < size; ++x )
            {
               const v = b.pixel( x, y ) >>> 0;
               if ( (v >>> 24) > 0 )
                  ++opaque;
               if ( colours[v] === undefined )
               {
                  colours[v] = true;
                  ++k;
               }
            }
         MLRPkgAssert( opaque > 0, size + " px: blank" );
         MLRPkgAssert( k > 1, size + " px: one colour" );
         b.save( dir + "/icon-" + size + ".png" );
         notes.push( size + " px " + k + " colours, " + Math.round( 100*opaque/(size*size) ) + " % opaque" );
      }
      return notes.join( "; " ) + " (saved as icon-<size>.png beside the result)";
   } );

   MLRPkgCheck( "packageLogs: the two runs logged in the tests' folder; the owner's folder has none of them", () =>
   {
      const logs = MLRPkgFiles( dir + "/runlogs", "" ).filter( n => /\.jsonl$/.test( n ) );
      MLRPkgAssert( logs.length === 2, "logs: " + logs.join( ", " ) );
      for ( const n of logs )
      {
         const recs = File.readTextFile( dir + "/runlogs/" + n ).split( "\n" ).filter( l => l.length > 0 ).map( l => JSON.parse( l ) );
         MLRPkgAssert( recs[0].e === "start" && recs[0].kind === "headless", n + ": start" );
         MLRPkgAssert( recs[recs.length - 1].e === "end" && recs[recs.length - 1].outcome === "applied", n + ": end" );
      }
      const own = File.homeDirectory.replace( /\\/g, "/" ) + "/MicrolensReflectionRemoval/logs";
      const ours = File.directoryExists( own ) ? MLRPkgFiles( own, "" ).filter( n => n.indexOf( "MLRPkg" ) >= 0 ) : [];
      MLRPkgAssert( ours.length === 0, "in the owner's folder: " + ours.join( ", " ) );
      return logs.join( ", " );
   } );
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
}

function MLRPkgDone()
{
   const passed = s_MLRPkgLines.filter( l => /^PASS /.test( l ) ).length;
   const failed = s_MLRPkgLines.filter( l => /^FAIL /.test( l ) ).length;
   MLRPkgEmit( "DONE " + passed + " passed, " + failed + " failed" );
}

function MLRPkgMain()
{
   s_MLRPkgOut = Runtime.jsArguments[0];
   const root = Runtime.jsArguments[1].replace( /\\/g, "/" ).replace( /\/+$/, "" );
   const mode = Runtime.jsArguments[2];
   // the modes of one command script append to one result file
   if ( File.exists( s_MLRPkgOut ) )
      s_MLRPkgLines = File.readTextFile( s_MLRPkgOut ).split( "\n" ).filter( l => l.length > 0 && !/^DONE/.test( l ) );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   try
   {
      if ( mode === "syntax" )
         MLRPkgSyntax( root );
      else if ( mode === "prepare" )
         MLRPkgPrepare( root );
      else if ( mode === "activate" )
         MLRPkgActivate();
      else if ( mode === "check" )
         MLRPkgCheckAll( root );
      else if ( mode === "done" )
         MLRPkgDone();
      else
         MLRPkgEmit( "FAIL mode: unknown mode " + mode );
   }
   catch ( x )
   {
      MLRPkgEmit( "FAIL unexpected (" + mode + "): " + x + (x.stack !== undefined ? " | " + String( x.stack ).replace( /\n/g, " | " ) : "") );
   }
}

MLRPkgMain();

// ----------------------------------------------------------------------------
// EOF MLRPackageTests.js - Released 2026-12-06
