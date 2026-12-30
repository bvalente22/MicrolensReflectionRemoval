// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight and Node test tooling (not shipped)
// ----------------------------------------------------------------------------
// readme-figures.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.33
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The pictures of README.md, from a made-up image only: no real image and no
 * real path appears in one. The scripts themselves make them: the main script
 * finds the pattern of a synthetic scene and corrects it, and MLR Compare makes
 * the animation of the image, its correction and what was taken away. Run it in
 * a new automation instance:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tools/readme-figures.js -Out dist/figures/readme.txt
 *
 * The files go to docs/figures/: readme-window.jpg, readme-animation.gif.
 * Settings go under the tests' prefix and are removed at the end; run logs go
 * beside the result file.
 */

#engine v8

#define MLR_LIBRARY_MODE
#include "../src/MicrolensReflectionRemoval.js"
#include "../src/pi/MLRCompareSession.js"

#define MLR_FIG_JPEG_QUALITY 88

var s_Lines = [];
var s_Failed = 0;

function Emit( line )
{
   s_Lines.push( line );
   console.writeln( line );
   console.flush();
   File.writeTextFile( Runtime.jsArguments[0], s_Lines.join( "\n" ) + "\n" );
}

function Check( name, fn )
{
   try
   {
      Emit( "PASS " + name + ": " + fn() );
   }
   catch ( x )
   {
      ++s_Failed;
      Emit( "FAIL " + name + ": " + (String( x ) + " " + String( x.stack || "" )).replace( /\n/g, " | " ) );
   }
}

/*
 * A mono H-alpha master of a reflector at f/6.8, a quarter of the camera's
 * size, with a bright star near its middle and ring-shaped reflections with the
 * shadows of four vanes. The search is given the angles of the vanes, as a
 * telescope profile gives them (README.md says so).
 */
function Scene()
{
   const spec = MLRSyntheticSceneSpec( "obstructedVanes", { scale: 4, faintSource: { star: 0.6, gain: 8 } } );
   spec.star.x = 0.47*spec.width;
   spec.star.y = 0.50*spec.height;
   return MLRSyntheticScene( spec );
}

function Main()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   const dir = Runtime.jsArguments[1] + "/docs/figures";
   const out = Runtime.jsArguments[0].replace( /\\/g, "/" );
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLR_RUNLOG_FOLDER = out.slice( 0, out.lastIndexOf( "/" ) ) + "/runlogs";
   Settings.remove( MLRRunLogEnabledKey() );
   let w = null;
   let dlg = null;
   let made = null;
   const T = new ElapsedTime;
   Check( "readme-window.jpg", () =>
   {
      const scene = Scene();
      w = new ImageWindow( scene.width, scene.height, 1, 32, true, false, "Ha" );
      w.mainView.beginProcess( UndoFlag_NoSwapFile );
      w.mainView.image.setSamples( scene.composite[0], new Rect( scene.width, scene.height ), 0 );
      w.mainView.endProcess();
      w.keywords = [ [ "XPIXSZ", "30.08" ], [ "YPIXSZ", "30.08" ], [ "XBINNING", "8" ], [ "YBINNING", "8" ], [ "FILTER", "'Ha'" ] ].map(
                      k => new FITSKeyword( k[0], k[1], "" ) );
      dlg = new MLRDialog( w.mainView, { plan: { factor: 2, pipeline: { lengthScale: 4, vanes: { anglesDeg: [ 40.0, 129.5 ] } }, focalRatio: scene.truth.instrument.focalRatio,
                                                 obstruction: scene.truth.instrument.obstruction }, autoDetect: false, rememberFocal: false } );
      if ( !dlg.runDetection() )
         throw new Error( "the search failed: " + dlg.statusLabel.text );
      dlg.show();
      CoreApplication.processEvents();
      dlg.adjustToContents();
      CoreApplication.processEvents();
      dlg.preview.setModel( dlg.model );
      dlg.setPreset( "Boosted" );
      dlg.setViewName( "Before" );
      dlg.setOutlines( true );
      dlg.preview.fitView();
      dlg.renderNow( false );
      dlg.preview.renderOutline();
      CoreApplication.processEvents();
      const b = dlg.render();
      const s = b.scaled( Math.min( 1, 1100/b.width ) );
      if ( !s.save( dir + "/readme-window.jpg", MLR_FIG_JPEG_QUALITY ) )
         throw new Error( "not written" );
      return s.width + "x" + s.height + "; " + dlg.statusLabel.text;
   } );
   Check( "readme-animation.gif", () =>
   {
      const before = ImageWindow.windows.map( q => q.mainView.id );
      const r = dlg.apply( "new" );
      if ( r === null || !r.ok )
         throw new Error( "not applied" );
      made = ImageWindow.windows.find( q => before.indexOf( q.mainView.id ) < 0 );
      const S = new MLRAnimSession;
      S.list();
      S.frames = [ [ "Ha" ], [ made.mainView.id ], [ "Ha", made.mainView.id ] ].map( q => S.newFrame( q ) );
      [ "Before", "After", "Removed" ].forEach( ( t, k ) =>
      {
         S.frames[k].caption = t;
      } );
      S.seconds = 1.5;
      S.longest = 800;
      S.look.stretch = 35;
      const file = dir + "/readme-animation.gif";
      if ( File.exists( file ) )
         File.remove( file );
      const f = S.write( { folder: dir, name: "readme-animation", format: "gif", quality: 90, rounds: 0 } );
      return f.width + "x" + f.height + ", " + f.frames + " frames, " + Math.round( f.bytes/1024 ) + " KB";
   } );
   if ( dlg !== null )
      dlg.hide();
   for ( const q of [ made, w ] )
      if ( q !== null && q !== undefined && !q.isNull )
         q.forceClose();
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   Emit( "DONE " + s_Failed + " failed (" + T.value.toFixed( 1 ) + " s)" );
}

Main();

// ----------------------------------------------------------------------------
// EOF readme-figures.js - Released 2026-12-30
// ----------------------------------------------------------------------------
