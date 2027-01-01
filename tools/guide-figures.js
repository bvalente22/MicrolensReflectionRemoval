// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// guide-figures.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The user guide's figures (milestone M13, design 11 (a) 3, D275), from
 * synthetic scenes only (tests/pi/scenes.json, MLRStandardScene()'s
 * scenes, with made-up header values): no real image and no real path ever
 * appears in a figure. Run it in a new automation instance:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tools/guide-figures.js -Out dist/figures/result.txt
 *
 * It builds the dialog on a scene as the dialog suite does (without
 * execute()), searches, and takes pictures with the controls' own render():
 * the whole dialog, and crops of the preview's picture with one control
 * set two ways. The files are written to docs/figures/ under the names
 * docs/user-guide.md gives them; the result file lists each with its size.
 * Settings go under the tests' prefix and are removed at the end, and the
 * run logs go beside the result file: the owner's own are never touched.
 */

#engine v8

#define MLR_LIBRARY_MODE
#include "../src/MicrolensReflectionRemoval.js"
#include "../tests/pi/MLRPiShared.js"

#define MLR_FIG_JPEG_QUALITY 85

var s_FigOut = null;
var s_FigLines = [];
var s_FigFailed = 0;
var s_FigWindows = [];
var s_FigDir = "";

function MLRFigEmit( line )
{
   s_FigLines.push( line );
   console.writeln( line );
   console.flush();
   File.writeTextFile( s_FigOut, s_FigLines.join( "\n" ) + "\n" );
}

function MLRFigCheck( name, fn )
{
   try
   {
      const note = fn();
      MLRFigEmit( "PASS " + name + ((typeof note === "string" && note.length > 0) ? ": " + note : "") );
   }
   catch ( x )
   {
      ++s_FigFailed;
      MLRFigEmit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) +
                  ((x !== null && typeof x === "object" && x.stack !== undefined) ?
                   " | stack: " + String( x.stack ).split( "\n" ).slice( 1, 6 ).join( " | " ) : "") );
   }
}

/*
 * A window holding a synthetic scene, with the entry's made-up keywords.
 */
function MLRFigWindow( entry, scene )
{
   const channels = scene.composite;
   const W = scene.width;
   const w = new ImageWindow( W, scene.height, channels.length, 32, true, channels.length >= 3, "MLRFig_" + entry.name );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile,
                   ( y0, rows ) => channels.map( c => c.subarray( y0*W, (y0 + rows)*W ) ), { stripRows: 64 } );
   w.keywords = MLRTestKeywords( entry ).map( k => new FITSKeyword( k.name, k.value, "" ) );
   s_FigWindows.push( w );
   return w;
}

/*
 * The dialog on a scene, searched, shown and laid out.
 */
function MLRFigDialog( entry )
{
   const scene = MLRTestScene( entry );
   const w = MLRFigWindow( entry, scene );
   const dlg = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
   const T = new ElapsedTime;
   if ( !dlg.runDetection() )
      throw new Error( entry.name + ": the search failed: " + dlg.statusLabel.text );
   dlg.show();
   CoreApplication.processEvents();
   dlg.adjustToContents();
   CoreApplication.processEvents();
   dlg.preview.setModel( dlg.model );
   const star = dlg.previewHandles().find( q => q.kind === "source" );
   return { dlg, star, W: scene.width, H: scene.height, seconds: T.value };
}

/*
 * Draws the preview as the controls now stand, without the timers.
 */
function MLRFigSettle( dlg )
{
   if ( dlg.overlayTimer !== undefined && dlg.overlayTimer.isRunning )
   {
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
   }
   dlg.renderNow( false );
   if ( dlg.preview.outlines )
      dlg.preview.renderOutline();
   CoreApplication.processEvents();
}

/*
 * A square of the preview's whole-image picture about an image point,
 * half the given size in image px, scaled to size px.
 */
function MLRFigCrop( f, cx, cy, half, size )
{
   const b = f.dlg.preview.bitmap;
   const k = b.width/f.W;
   const h = Math.round( half*k );
   let x0 = Math.round( cx*k ) - h;
   let y0 = Math.round( cy*k ) - h;
   x0 = Math.max( 0, Math.min( b.width - 2*h, x0 ) );
   y0 = Math.max( 0, Math.min( b.height - 2*h, y0 ) );
   if ( 2*h > b.width || 2*h > b.height )
      throw new Error( "the crop of " + 2*h + " px does not fit a picture of " + b.width + " x " + b.height );
   return b.subimage( x0, y0, x0 + 2*h, y0 + 2*h ).scaledTo( size, size );
}

/*
 * Bitmaps side by side in rows, with a white gap.
 */
function MLRFigMontage( rows, gap )
{
   const cw = rows[0][0].width;
   const ch = rows[0][0].height;
   const n = rows[0].length;
   const out = new Bitmap( n*cw + (n - 1)*gap, rows.length*ch + (rows.length - 1)*gap );
   out.fill( 0xffffffff );
   for ( let r = 0; r < rows.length; ++r )
      for ( let c = 0; c < n; ++c )
         out.copy( new Point( c*(cw + gap), r*(ch + gap) ), rows[r][c] );
   return out;
}

function MLRFigSave( bmp, name )
{
   const file = s_FigDir + "/" + name;
   if ( File.exists( file ) )
      File.remove( file );
   // JPEG at a fixed quality: the stretched synthetic sky is noise, which
   // PNG cannot compress (the eleven figures came to 3.8 MB as PNG)
   if ( !(/\.jpg$/.test( name ) ? bmp.save( file, MLR_FIG_JPEG_QUALITY ) : bmp.save( file )) )
      throw new Error( "not written: " + file );
   return name + " " + bmp.width + "x" + bmp.height + ", " + Math.round( (new FileInfo( file )).size/1024 ) + " KB";
}

/*
 * One control set two ways (left, right), the rest as found: a pair of
 * crops in the given view and stretch.
 */
function MLRFigPair( f, name, view, preset, settings, half, size )
{
   const dlg = f.dlg;
   dlg.resetControls();
   dlg.setPreset( preset );
   dlg.setViewName( view );
   const crops = [];
   for ( const s of settings )
   {
      dlg.resetControls();
      for ( const key in s )
         dlg.setControl( key, s[key] );
      MLRFigSettle( dlg );
      // half 0: the whole picture, size px wide
      crops.push( (half > 0) ? MLRFigCrop( f, f.star.x, f.star.y, half, size ) :
                  dlg.preview.bitmap.scaledTo( size, Math.round( size*f.H/f.W ) ) );
   }
   dlg.resetControls();
   return MLRFigSave( MLRFigMontage( [ crops ], 6 ), name );
}

function MLRFigMain()
{
   s_FigOut = Runtime.jsArguments[0];
   const root = Runtime.jsArguments[1];
   s_FigDir = root + "/docs/figures";
   if ( !File.directoryExists( s_FigDir ) )
      File.createDirectory( s_FigDir, true );
   MLRFigEmit( "INFO PixInsight " + CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." +
               CoreApplication.versionRelease + ", automation " + CoreApplication.automationMode );
   const T = new ElapsedTime;
   // the tests' Settings prefix and a log folder beside the result: the
   // owner's profiles, state and logs are never read or written
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLR_RUNLOG_FOLDER = File.extractDrive( s_FigOut ) + File.extractDirectory( s_FigOut ) + "/runlogs";
   Settings.remove( MLRRunLogEnabledKey() );
   const dialogs = [];
   try
   {
      const spec = JSON.parse( File.readTextFile( root + "/tests/pi/scenes.json" ) );
      const ghostEntry = spec.scenes.find( e => e.name === "windowGhost" );
      const vanesEntry = spec.scenes.find( e => e.name === "obstructedVanes" );
      let g = null;
      MLRFigCheck( "windowGhost: searched", () =>
      {
         g = MLRFigDialog( ghostEntry );
         dialogs.push( g.dlg );
         return g.seconds.toFixed( 1 ) + " s; " + g.W + " x " + g.H + "; star at (" + g.star.x.toFixed( 0 ) + ", " + g.star.y.toFixed( 0 ) +
                "); " + g.dlg.statusLabel.text.split( "\n" )[0];
      } );
      if ( g !== null )
      {
         const dlg = g.dlg;
         MLRFigCheck( "dialog.jpg", () =>
         {
            dlg.setPreset( "Auto" );
            dlg.setViewName( "After" );
            dlg.setOutlines( true );
            MLRFigSettle( dlg );
            const bmp = dlg.render();
            return MLRFigSave( bmp.scaled( Math.min( 1, 1100/bmp.width ) ), "dialog.jpg" );
         } );
         // the window as it opens; the others with the ghost removed (D369)
         dlg.setGhosts( true );
         MLRFigCheck( "views.jpg", () =>
         {
            dlg.setOutlines( false );
            dlg.preview.overlay = false;
            dlg.setPreset( "Strong" );
            const crops = [];
            for ( const v of [ "Before", "After", "Removed", "Leftover" ] )
            {
               dlg.setViewName( v );
               MLRFigSettle( dlg );
               crops.push( MLRFigCrop( g, g.star.x, g.star.y, 300, 300 ) );
            }
            return MLRFigSave( MLRFigMontage( [ crops.slice( 0, 2 ), crops.slice( 2 ) ], 6 ), "views.jpg" );
         } );
         MLRFigCheck( "overlay.jpg", () =>
         {
            dlg.setPreset( "Extreme" );
            dlg.setViewName( "Before" );
            dlg.preview.overlay = true;
            dlg.setOutlines( true );
            dlg.preview.fitView();
            MLRFigSettle( dlg );
            const bmp = dlg.preview.render();
            dlg.setOutlines( false );
            dlg.preview.overlay = false;
            return MLRFigSave( bmp.scaled( Math.min( 1, 640/bmp.width ) ), "overlay.jpg" );
         } );
         MLRFigCheck( "lattice-amount.jpg", () =>
            MLRFigPair( g, "lattice-amount.jpg", "After", "Strong", [ { latticeAmount: 0 }, { latticeAmount: 1 } ], 300, 300 ) );
         MLRFigCheck( "ghost-amount.jpg", () =>
            MLRFigPair( g, "ghost-amount.jpg", "After", "Strong", [ { ghostAmount: 0 }, { ghostAmount: 1 } ], 120, 300 ) );
         MLRFigCheck( "disc-size.jpg", () =>
            MLRFigPair( g, "disc-size.jpg", "Leftover", "Strong", [ { discScale: 0.95 }, { discScale: 1 } ], 300, 300 ) );
         MLRFigCheck( "soften-edges.jpg", () =>
            MLRFigPair( g, "soften-edges.jpg", "Leftover", "Strong",
                        [ { discScale: 0.97, softenEdges: 0 }, { discScale: 0.97, softenEdges: 0.10 } ], 300, 300 ) );
         MLRFigCheck( "distortion.jpg", () =>
            MLRFigPair( g, "distortion.jpg", "Leftover", "Strong", [ { distortion: -1 }, { distortion: 0 } ],
                        Math.floor( Math.min( g.W, g.H )/2 ) - 2, 300 ) );
      }
      let o = null;
      MLRFigCheck( "obstructedVanes: searched", () =>
      {
         o = MLRFigDialog( vanesEntry );
         dialogs.push( o.dlg );
         o.dlg.setOutlines( false );
         o.dlg.preview.overlay = false;
         return o.seconds.toFixed( 1 ) + " s; " + o.W + " x " + o.H + "; star at (" + o.star.x.toFixed( 0 ) + ", " + o.star.y.toFixed( 0 ) +
                "); " + o.dlg.statusLabel.text.split( "\n" )[0];
      } );
      if ( o !== null )
      {
         // the whole frame in the Removed view: the model alone shows the
         // holes and the vane shadows (the Leftover view of this scene is
         // the star's glow)
         MLRFigCheck( "hole-size.jpg", () =>
            MLRFigPair( o, "hole-size.jpg", "Removed", "Strong", [ { holeScale: 0.90 }, { holeScale: 1 } ], 0, 300 ) );
         // on a filled disc Shift edges is Disc size by another name (R +
         // d against s R): only a ring shows the difference, both its edges
         // moving by the same distance
         MLRFigCheck( "shift-edges.jpg", () =>
            MLRFigPair( o, "shift-edges.jpg", "Removed", "Strong", [ { edgeShift: -0.10 }, { edgeShift: 0 } ], 0, 300 ) );
         MLRFigCheck( "vane-shadows.jpg", () =>
            MLRFigPair( o, "vane-shadows.jpg", "Removed", "Strong", [ { vaneStrength: 0 }, { vaneStrength: 1 } ], 0, 300 ) );
      }
   }
   catch ( x )
   {
      ++s_FigFailed;
      MLRFigEmit( "FAIL unexpected: " + x + (x.stack !== undefined ? " | " + String( x.stack ).replace( /\n/g, " | " ) : "") );
   }
   for ( const d of dialogs )
      try
      {
         d.hide();
      }
      catch ( x )
      {
      }
   for ( const w of s_FigWindows )
      if ( w !== null && !w.isNull )
         w.forceClose();
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRFigEmit( "DONE " + s_FigFailed + " failed (" + T.value.toFixed( 1 ) + " s)" );
}

MLRFigMain();

// ----------------------------------------------------------------------------
// EOF guide-figures.js - Released 2027-01-01
