#engine v8

// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight tests (not shipped)
// ----------------------------------------------------------------------------
// MLRCompareTests.js - Released 2026-12-29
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
 * The third script's window (design section 15) on made-up images: a linear
 * grey pair before and after a correction, the same in colour, a stretched
 * image, a smaller one and one of 16-bit integers.
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRCompareTests.js
 *    python tests/pi/check-animations.py <the output folder>/animations
 *
 * The second command reads the files written here with another program
 * (Pillow): the number of frames, their times, and the pixels.
 *
 * -ScriptArgs "file=<path>;<path>": instead the window on images of one's own,
 * with pictures of it; nothing is written to them. With ",starless" also without
 * their stars, by the first star removal tool installed.
 */

#define MLR_LIBRARY_MODE
#include "../../src/MLRCompare.js"

const BW = 900, BH = 700, BX = 430, BY = 360, BR = 150;

var s_Lines = [];
var s_OutDir = "";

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
      const note = fn();
      Emit( "PASS " + name + ((note !== undefined) ? ": " + note : "") );
   }
   catch ( x )
   {
      Emit( "FAIL " + name + ": " + (String( x ) + " " + String( x.stack || "" )).replace( /\n/g, " | " ) );
   }
}

function Assert( ok, text )
{
   if ( !ok )
      throw new Error( text );
}

function Shot( control, name )
{
   control.render().save( s_OutDir + "/" + name + ".png" );
   return name + ".png";
}

/*
 * A star, a sky with noise, and with ghost > 0 the ring of a reflection.
 */
function Plane( w, h, sky, ghost, seed )
{
   const a = new Float32Array( w*h );
   let s = seed;
   const Noise = () =>
   {
      s = (s*1103515245 + 12345) & 0x7fffffff;
      return s/0x7fffffff - 0.5;
   };
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const r = Math.hypot( x - BX, y - BY );
         const g = Math.hypot( x - BX - 200, y - BY + 60 );
         a[y*w + x] = Math.min( 1, sky*(1 + 0.05*(Noise() + Noise() + Noise())) + 0.8/(1 + Math.pow( r/6, 3 )) +
                                   ((g < BR && g > 0.4*BR) ? ghost : 0) );
      }
   return a;
}

function NewWindow( id, w, h, planes, bits )
{
   const window = new ImageWindow( w, h, planes.length, bits || 32, (bits || 32) === 32, planes.length > 1, id );
   window.mainView.beginProcess( UndoFlag_NoSwapFile );
   for ( let c = 0; c < planes.length; ++c )
      window.mainView.image.setSamples( planes[c], new Rect( w, h ), c );
   window.mainView.endProcess();
   return window;
}

/*
 * A picture's pixel as [ r, g, b ].
 */
function At( bitmap, x, y )
{
   const v = new Uint32Array( bitmap.pixelData() )[y*bitmap.width + x];
   return [ (v >>> 16) & 255, (v >>> 8) & 255, v & 255 ];
}

/*
 * The mean of a square of 21 px of a picture's channel.
 */
function Mean( bitmap, x, y, c )
{
   const p = new Uint32Array( bitmap.pixelData() );
   let s = 0;
   for ( let j = -10; j <= 10; ++j )
      for ( let i = -10; i <= 10; ++i )
         s += (p[(y + j)*bitmap.width + x + i] >>> (16 - 8*c)) & 255;
   return s/441;
}

/*
 * Clicks rows of a list one after the other, as with Ctrl.
 */
function Pick( tree, rows, update )
{
   for ( let k = 0; k < tree.numberOfChildren; ++k )
      tree.child( k ).selected = false;
   update();
   for ( const k of rows )
   {
      tree.child( k ).selected = true;
      update();
   }
}

function Synthetic()
{
   const sky = 0.002;
   const ghost = 0.0006;
   NewWindow( "ba_before", BW, BH, [ Plane( BW, BH, sky, ghost, 1 ) ] );
   NewWindow( "ba_after", BW, BH, [ Plane( BW, BH, sky, 0, 1 ) ] );
   const Colour = g => [ Plane( BW, BH, 1.5*sky, 0, 2 ), Plane( BW, BH, sky, g, 3 ), Plane( BW, BH, 0.8*sky, 0, 4 ) ];
   NewWindow( "ba_rgb_before", BW, BH, Colour( ghost ) );
   NewWindow( "ba_rgb_after", BW, BH, Colour( 0 ) );
   NewWindow( "ba_stretched", BW, BH, [ Plane( BW, BH, 0.2, 0.06, 5 ) ] );
   NewWindow( "ba_small", 500, 400, [ Plane( 500, 400, sky, 0, 6 ) ], 16 );
   const folder = s_OutDir + "/animations";
   if ( !File.directoryExists( folder ) )
      File.createDirectory( folder, true );
   for ( const f of File.searchDirectory( folder + "/*" ) )
      File.remove( f );

   // made-up star removal tools in place of those installed: they take the star
   // out that Plane() draws
   const real = MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length );
   const runs = [];
   let answer = true;
   const Tool = name => ( { name, model: false, here: () => true, make: o => ( { executeOn: view =>
   {
      runs.push( name + ":" + view.image.width + "x" + view.image.numberOfChannels + (o.linear ? "l" : "s") );
      if ( answer !== true )
         return false;
      const image = view.image;
      const planes = MLRReadChannels( image );
      for ( const a of planes )
         for ( let y = 0, q = 0; y < image.height; ++y )
            for ( let x = 0; x < image.width; ++x, ++q )
               a[q] = Math.min( a[q], Math.max( 0.0015, a[q] - 0.8/(1 + Math.pow( Math.hypot( x - BX, y - BY )/6, 3 )) ) );
      MLRWriteStrips( view, UndoFlag_NoSwapFile, ( y0, rows ) => planes.map( a => a.subarray( y0*image.width, (y0 + rows)*image.width ) ) );
      return true;
   } } ) } );
   Check( "no star removal tool: Starless is greyed and says what it needs", () =>
   {
      const d = new MLRCompareDialog( { auto: false } );
      d.start();
      d.addImages( [ "ba_before", "ba_after" ] );
      Assert( !d.starlessCheck.enabled && d.starToolCombo.numberOfItems === 0 && d.starlessCheck.toolTip === MLRTip( MLR_ANIM_STARLESS_NONE_TIP ), "without a tool" );
      d.refresh();
      Assert( d.pictures.length === 2, "the pictures" );
      d.m_Closing();
      Settings.remove( MLRPersistenceKey( "Compare/State" ) );
      // D474: one tool alone is named in its list; D475: the formats that AstroBin takes
      MLR_STAR_TOOLS.push( { name: "OnlyStars", model: false, here: () => true, make: () => null } );
      const e = new MLRCompareDialog( { auto: false } );
      MLR_STAR_TOOLS.pop();
      Assert( e.starToolCombo.numberOfItems === 1 && e.starToolCombo.itemText( 0 ) === "OnlyStars" && e.session.starTool === "OnlyStars", "one tool" );
      const formats = [ 0, 1, 2 ].map( k => e.formatCombo.itemText( k ) );
      Assert( formats.join() === "Animated WebP,Animated GIF (AstroBin),WebM video (AstroBin)", formats.join() );
      e.m_Closing();
      Settings.remove( MLRPersistenceKey( "Compare/State" ) );
      return "installed here: " + (real.filter( t => t.here() ).map( t => t.name ).join( ", " ) || "none");
   } );
   MLR_STAR_TOOLS.push( Tool( "TestStars" ), Tool( "OtherStars" ) );

   const dlg = new MLRCompareDialog( { auto: false } );
   let opened = "";
   dlg.openFolder = f => { opened = f; };
   dlg.setFolder( folder );
   const Row = id => dlg.session.images.findIndex( q => q.id === id );
   const PickImages = ids => Pick( dlg.imageTree, ids.map( Row ), () => dlg.m_ImagesSelected() );
   const PickFrames = rows => Pick( dlg.frameTree, rows, () => dlg.m_FramesSelected() );
   const Order = () => dlg.session.frames.map( f => f.source.join( "-" ).replace( /ba_/g, "" ) ).join( " " );

   Check( "the open images: size, grey or colour, linear or stretched, also of 16-bit integers", () =>
   {
      Assert( !dlg.createButton.enabled && !dlg.panel.enabled, "ready before it looked" );
      dlg.start();
      const kinds = dlg.session.images.map( q => q.id + ":" + q.width + "x" + q.height + ":" + q.channels + (q.linear ? "l" : "s") );
      for ( const k of [ "ba_before:900x700:1l", "ba_rgb_after:900x700:3l", "ba_stretched:900x700:1s", "ba_small:500x400:1l" ] )
         Assert( kinds.indexOf( k ) >= 0, k + " not in " + kinds.join( ", " ) );
      Assert( dlg.imageTree.numberOfChildren === 6 && !dlg.addButton.enabled && !dlg.createButton.enabled, "the list or the buttons" );
      Assert( Math.abs( dlg.session.image( "ba_small" ).stats.median - sky ) < 0.1*sky, "16 bits: " + dlg.session.image( "ba_small" ).stats.median );
      return kinds.join( ", " );
   } );
   Check( "a click on an open image shows it whole, a linear one stretched, whatever 3 Look says; its own slider moves it, linear and stretched ones apart (D424, D427, D429)", () =>
   {
      const Sky = () => Mean( dlg.preview.bitmap, 130, 130, 0 );
      const Look = id =>
      {
         PickImages( [ id ] );
         dlg.refresh();
         return dlg.preview.bitmap;
      };
      Assert( dlg.preview.bitmap === null, "a picture before a click" );
      const a = Look( "ba_before" );
      Assert( a.width === BW && a.height === BH && Math.abs( Sky() - 64 ) < 8 && dlg.looking === "ba_before" && dlg.pictures.length === 0, "the first: " + Sky() );
      Assert( dlg.frameLabel.text === "Open image: ba_before, shown with Basic STF", dlg.frameLabel.text );
      const seen = [ Sky() ];
      Assert( Mean( a, BX + 300, BY - 60, 0 ) > seen[0] + 30, "its reflection" );
      for ( const v of [ 50, 0 ] )
      {
         dlg.setLook( "stretch", v );
         dlg.refresh();
         Assert( Sky() === seen[0] && dlg.looking === "ba_before", "3 Look at " + v + " changed it: " + Sky() );
      }
      dlg.setLook( "stretch", MLR_ANIM_BASIC );
      const Item = () => dlg.openStretch.combo.itemText( dlg.openStretch.combo.currentItem );
      const Slide = v =>
      {
         dlg.openStretch.slider.value = v;
         dlg.openStretch.slider.onValueUpdated( v );
         dlg.refresh();
      };
      Assert( Item() === "Basic STF" && dlg.openStretch.slider.value === 25, "its control: " + Item() );
      for ( const v of [ 50, 0 ] )
      {
         Slide( v );
         seen.push( Sky() );
      }
      dlg.openStretch.slider.onMouseDoubleClick();
      dlg.refresh();
      seen.push( Sky() );
      Assert( seen[1] > seen[0] + 60 && seen[2] < 2 && seen[3] === seen[0] && Item() === "Basic STF", "with its slider: " + seen.map( v => v.toFixed( 1 ) ).join() );
      Look( "ba_after" );
      Assert( Math.abs( Sky() - seen[0] ) < 8, "after: " + Sky() );
      const small = Look( "ba_small" );
      Assert( small.width === 500 && small.height === 400, "the small one: " + small.width );
      Look( "ba_stretched" );
      Assert( Math.abs( Sky() - 51 ) < 2 && dlg.frameLabel.text === "Open image: ba_stretched", "the stretched one: " + Sky() + ", " + dlg.frameLabel.text );
      // the two kinds have a stretch each
      Assert( Item() === "None" && dlg.openStretch.slider.value === 0, "the control for a stretched one: " + Item() );
      Slide( 50 );
      Assert( Sky() > 90 && Item() === "Boosted STF", "a stretched one brightened: " + Sky() + ", " + Item() );
      Look( "ba_before" );
      Assert( Sky() === seen[0] && Item() === "Basic STF", "the linear one after it: " + Sky() + ", " + Item() );
      Look( "ba_stretched" );
      Assert( Item() === "Boosted STF", "the stretched one again: " + Item() );
      dlg.openStretch.slider.onMouseDoubleClick();
      dlg.refresh();
      Assert( Math.abs( Sky() - 51 ) < 2 && Item() === "None", "as it is again: " + Sky() + ", " + Item() );
      Look( "ba_rgb_before" );
      const green = [ 0, 1, 2 ].map( c => Mean( dlg.preview.bitmap, BX + 300, BY - 60, c ) );
      Assert( green[1] > green[0] + 30 && green[1] > green[2] + 30, "in colour: " + green.join() );
      // no rectangle over it
      dlg.preview.onMousePress( 200, 200, 1, 1, 0 );
      Assert( dlg.preview.dragging === null, "a rectangle over an open image" );
      // several: the last one clicked; that one taken back: the one before it; none: no picture
      PickImages( [ "ba_after", "ba_small" ] );
      Assert( dlg.looking === "ba_small", "of two: " + dlg.looking );
      dlg.imageTree.child( Row( "ba_small" ) ).selected = false;
      dlg.m_ImagesSelected();
      Assert( dlg.looking === "ba_after", "taken back: " + dlg.looking );
      PickImages( [] );
      dlg.refresh();
      Assert( dlg.looking === null && dlg.preview.bitmap === null && dlg.frameLabel.text === "", "none" );
      return seen.map( v => v.toFixed( 1 ) ).join( ", " );
   } );
   Check( "the script's own stretch takes no notice of PixInsight's; PI Stretch is that one, in the preview and in the frames; an undone stretch does not count; a rejection map beside it changes nothing (D427, D429)", () =>
   {
      const made = [];
      const Make = ( id, planes ) => { const w = NewWindow( id, BW, BH, planes ); made.push( w ); return w.mainView; };
      const Auto = ( view, grey ) =>
      {
         const med = view.image.median();
         const c0 = med - 2.8*1.4826*view.image.MAD( med );
         const one = [ Math.mtf( grey, med - c0 ), c0, 1, 0, 1 ];
         const none = [ 0.5, 0, 1, 0, 1 ];
         view.stf = [ one, one, one, none ];
      };
      const shown = Make( "ca_shown", [ Plane( BW, BH, sky, ghost, 1 ) ] );
      Auto( shown, 0.15 );
      Make( "ca_plain", [ Plane( BW, BH, 1.7*sky, 0, 8 ) ] );
      // a map: wide values around a median 20 times the master's
      let s = 5;
      const Random = () => { s = (s*48271) % 2147483647; return s/2147483647; };
      Make( "ca_map", [ new Float32Array( BW*BH ).map( () => 0.001 + 0.08*Random() ) ] );
      const undone = Make( "ca_undone", [ Plane( BW, BH, sky, 0, 9 ) ] );
      const kept = new PixelMath;
      kept.expression = "$T";
      kept.executeOn( undone );
      const H = new HistogramTransformation;
      H.H = [ [ 0, 0.5, 1, 0, 1 ], [ 0, 0.5, 1, 0, 1 ], [ 0, 0.5, 1, 0, 1 ], [ 0.0018, 0.001, 1, 0, 1 ], [ 0, 0.5, 1, 0, 1 ] ];
      H.executeOn( undone );
      Assert( MLRViewHistory( undone ).indexOf( "HistogramTransformation" ) >= 0 && MLRViewHistoryXML( undone ).indexOf( "HistogramTransformation" ) > 0, "the step that was made" );
      undone.historyIndex = undone.historyIndex - 1;
      Assert( MLRViewHistory( undone ).indexOf( "HistogramTransformation" ) < 0 && MLRViewHistoryXML( undone ).indexOf( "HistogramTransformation" ) < 0, "the step that was undone: " + MLRViewHistory( undone ).join() );
      Assert( MLRViewHistory( undone ).indexOf( "PixelMath" ) >= 0 && MLRViewHistoryXML( undone ).indexOf( "PixelMath" ) > 0, "the step before it, which the image still has" );
      // few levels: more than half of the pixels have one value
      Make( "ca_levels", [ Plane( BW, BH, sky, 0, 10 ).map( v => Math.max( 1, Math.round( v*500 ) )/500 ) ] );
      const d = new MLRCompareDialog( { auto: false } );
      try
      {
         d.setLook( "stretch", 51 );
         d.setLook( "linked", true );
         d.start();
         const All = name =>
         {
            const out = {};
            for ( const q of d.session.images.filter( i => i.id.startsWith( "ca_" ) || i.id === "ba_before" ) )
            {
               d.lookAt( q.id );
               d.refresh();
               out[q.id] = [ Mean( d.preview.bitmap, 130, 130, 0 ), d.frameLabel.text ];
               d.preview.bitmap.save( s_OutDir + "/open-" + name + q.id + ".png" );
            }
            return out;
         };
         const own = All( "" );
         let note = JSON.stringify( own );
         for ( const id of [ "ca_shown", "ca_plain", "ca_undone", "ba_before" ] )
            Assert( Math.abs( own[id][0] - 0.25*255 ) < 8 && own[id][1] === "Open image: " + id + ", shown with Basic STF", id + ": " + note );
         Assert( d.session.image( "ca_undone" ).linear && own.ca_levels[0] > 20, note );
         const Choose = ( control, text ) =>
         {
            const k = control.items.findIndex( i => i.text === text );
            Assert( control.combo.itemText( k ) === text, "the list has no " + text );
            control.combo.onItemSelected( k );
            d.refresh();
         };
         Choose( d.openStretch, "PI Stretch" );
         const pi = All( "pi-" );
         note += " " + JSON.stringify( pi );
         Assert( Math.abs( pi.ca_shown[0] - 0.15*255 ) < 5 && pi.ca_shown[1] === "Open image: ca_shown, shown with PI Stretch", note );
         for ( const id of [ "ca_plain", "ca_undone", "ba_before" ] )
            Assert( pi[id][0] === own[id][0] && pi[id][1] === "Open image: " + id + ", shown with Basic STF (none in PI)", id + ": " + note );
         // in the frames: for all, then for one alone
         const Skies = () => d.pictures.map( p => Math.round( Mean( p, 130, 130, 0 ) ) );
         const Column = () => d.session.frames.map( ( f, k ) => d.frameTree.child( k ).text( 4 ) );
         d.addImages( [ "ca_shown", "ca_plain", "ca_undone" ] );
         Choose( d.stretch, "PI Stretch" );
         Assert( Column().join( "; " ) === "PI Stretch; Basic STF (none in PI); PI Stretch, as 1" && Math.abs( Skies()[0] - 38 ) < 5 && Math.abs( Skies()[1] - 64 ) < 8 && Math.abs( Skies()[2] - 38 ) < 8,
                 "frames: " + Column().join( "; " ) + " " + Skies().join() );
         note += " " + Skies().join();
         d.m_SaveState();
         const again = new MLRCompareDialog( { auto: false } );
         Assert( again.session.look.stretch === MLR_ANIM_PI && again.session.lookAmounts.linear === 25, "kept: " + again.session.look.stretch );
         again.m_Closing();
         d.setLook( "linked", false );
         Choose( d.stretch, "Basic STF" );
         d.m_Filling = true;
         for ( let k = 0; k < 3; ++k )
            d.frameTree.child( k ).selected = k === 0;
         d.m_Filling = false;
         d.m_FramesSelected();
         Choose( d.ownStretch, "PI Stretch" );
         Assert( Column().join( "; " ) === "PI Stretch; Basic STF; Basic STF" && Math.abs( Skies()[0] - 38 ) < 5 && Math.abs( Skies()[2] - 64 ) < 8, "one frame: " + Column().join( "; " ) + " " + Skies().join() );
         d.ownStretch.slider.onMouseDoubleClick();
         d.refresh();
         Assert( Column()[0] === "Basic STF" && d.session.frames[0].stretch === null, "as set in 3 Look again: " + Column().join( "; " ) );
         d.clearFrames();
         d.setLook( "stretch", 51 );
         d.setLook( "linked", true );
         // the map as a frame beside the master
         d.addImages( [ "ba_before", "ca_map" ] );
         d.refresh();
         Assert( d.session.stretches()[1].as === 1 && Mean( d.pictures[0], 130, 130, 0 ) > 130, "as frames: " + Mean( d.pictures[0], 130, 130, 0 ) );
         return note;
      }
      finally
      {
         d.m_Closing();
         Settings.remove( MLRPersistenceKey( "Compare/State" ) );
         for ( const w of made )
            w.forceClose();
      }
   } );
   Check( "a frame has the image's name in PixInsight, not its file's (D428)", () =>
   {
      const w = NewWindow( "da_name", 300, 200, [ Plane( 300, 200, sky, 0, 3 ) ] );
      const file = s_OutDir + "/a_long_file_name.xisf";
      try
      {
         w.saveAs( file, false, false, false, false );
         w.mainView.id = "HA";
         const s = new MLRAnimSession();
         s.list();
         Assert( s.image( "HA" ).file === "a_long_file_name" && s.newFrame( [ "HA" ] ).caption === "HA", s.image( "HA" ).file + " " + s.newFrame( [ "HA" ] ).caption );
      }
      finally
      {
         w.forceClose();
         if ( File.exists( file ) )
            File.remove( file );
      }
   } );
   Check( "an open image is read without locking the panel: a double-click adds it, another click goes on to that one", () =>
   {
      const read = dlg.session.readImage;
      let done = 0;
      let locked = 0;
      let during = null;
      const Slow = () =>
      {
         dlg.session.m_Looked = [];
         dlg.session.readImage = function( id )
         {
            const T = new ElapsedTime;
            let first = true;
            while ( T.value < 0.5 )
            {
               MLRHeartbeat( "read" );
               locked += dlg.panel.enabled ? 0 : 1;
               if ( first && during !== null )
               {
                  first = false;
                  const f = during;
                  during = null;
                  f();
               }
            }
            read.call( this, id );
            ++done;
         };
      };
      Slow();
      during = () => PickImages( [ "ba_after" ] );
      PickImages( [ "ba_before" ] );
      dlg.refresh();
      Assert( done === 0 && dlg.looking === "ba_after" && !dlg.reading && dlg.preview.busy === null, "it went on reading the first" );
      dlg.refresh();
      Assert( done === 1 && locked === 0 && dlg.frameLabel.text.indexOf( "ba_after" ) > 0, done + " " + locked + " " + dlg.frameLabel.text );
      Slow();
      during = () => dlg.imageTree.onNodeDoubleClicked( dlg.imageTree.child( Row( "ba_after" ) ) );
      PickImages( [ "ba_after" ] );
      dlg.imageTree.onNodeClicked( dlg.imageTree.child( Row( "ba_after" ) ) );
      dlg.session.m_Looked = [];
      dlg.refresh();
      Assert( Order() === "after" && dlg.looking === null && done === 1, "after the double-click: " + Order() );
      dlg.session.readImage = read;
      dlg.refresh();
      Assert( dlg.pictures.length === 1 && dlg.preview.bitmap === dlg.pictures[0], "the new frame is not shown" );
      dlg.clearFrames();
      dlg.refresh();
      Assert( dlg.preview.bitmap === null, "without frames" );
   } );
   Check( "images are added in the order they were clicked, with the numbers in front; then the correction", () =>
   {
      PickImages( [ "ba_after", "ba_before" ] );
      Assert( dlg.imageTree.child( Row( "ba_after" ) ).text( 0 ) === "1" && dlg.imageTree.child( Row( "ba_before" ) ).text( 0 ) === "2", "the numbers" );
      PickImages( [ "ba_before", "ba_after" ] );
      dlg.addButton.onClick();
      Assert( Order() === "before after", Order() );
      dlg.correctionButton.onClick();
      Assert( Order() === "before after before-after", Order() );
      dlg.refresh();
      Assert( dlg.pictures.length === 3 && dlg.createButton.enabled && dlg.shown === 2, "after the refresh: " + dlg.pictures.length );
      return dlg.statusLabel.text;
   } );
   Check( "before and after have one stretch: the same outside the reflection, different in it; the correction is black outside", () =>
   {
      const s = dlg.session.stretches();
      Assert( s[1].as === 0 && s[0].amount === 25, JSON.stringify( s.map( q => [ q.amount, q.as ] ) ) );
      const [ a, b, c ] = dlg.pictures;
      Assert( a.width === BW && a.height === BH, a.width + " x " + a.height );
      const at = [ [ 130, 130 ], [ BX + 300, BY - 60 ] ];
      const v = [ a, b, c ].map( p => at.map( q => Mean( p, q[0], q[1], 0 ) ) );
      const note = v.map( q => q.map( u => u.toFixed( 1 ) ).join( "/" ) ).join( ", " );
      Assert( v[0][0] === v[1][0] && Math.abs( v[0][0] - 64 ) < 8 && v[0][1] > v[1][1] + 30 && v[2][0] === 0 && v[2][1] > 200, note );
      return note;
   } );
   Check( "a click on an image shows it, a click on a frame the frame, also on one that is selected already; playing stops; what is changed is seen (D424)", () =>
   {
      const [ a, b, c ] = dlg.pictures;
      const image = id => dlg.imageTree.child( Row( id ) );
      const Shown = () => { dlg.refresh(); return (dlg.preview.bitmap === a) ? "1" : ((dlg.preview.bitmap === b) ? "2" : ((dlg.preview.bitmap === c) ? "3" : dlg.looking)); };
      Assert( Shown() === "3", "at first " + Shown() );
      dlg.imageTree.onNodeClicked( image( "ba_after" ) );
      Assert( Shown() === "ba_after" && dlg.selected.join() === "2", "an image that was selected: " + Shown() );
      Shot( dlg, "compare-open-image" );
      dlg.frameTree.onNodeClicked( dlg.frameTree.child( 2 ) );
      Assert( Shown() === "3", "a frame that was selected: " + Shown() );
      dlg.setPlaying( true );
      dlg.imageTree.onNodeClicked( image( "ba_before" ) );
      Assert( !dlg.playing && Shown() === "ba_before", "while it plays: " + Shown() );
      dlg.setPlaying( true );
      Assert( dlg.playing && dlg.looking === null && dlg.preview.bitmap === c, "Play goes back to the frames" );
      PickFrames( [ 0 ] );
      Assert( !dlg.playing && Shown() === "1", "a frame while it plays: " + Shown() );
      // a click that takes a selection back is no wish to see it
      image( "ba_before" ).selected = false;
      dlg.imageTree.onNodeClicked( image( "ba_before" ) );
      Assert( Shown() === "1", "an image that was taken back" );
      // what only frames show brings the frame back; the look's stretch does not
      const Back = ( what, fn, to ) =>
      {
         dlg.lookAt( "ba_after" );
         Assert( Shown() === "ba_after", "before " + what );
         fn();
         Assert( dlg.looking === to, what + ": " + dlg.looking );
      };
      Back( "a name", () => dlg.setCaption( "x" ), null );
      Back( "the first name again", () => dlg.setCaption( "ba_before" ), null );
      Back( "a time", () => dlg.setOwnTime( 2 ), null );
      Back( "no time", () => dlg.setOwnTime( null ), null );
      Back( "the names' place", () => dlg.setLook( "place", "bottomLeft" ), null );
      Back( "Whole image", () => dlg.setWhole(), null );
      Back( "a step", () => dlg.step( -1 ), null );
      Back( "the frames' stretch", () => dlg.setLook( "stretch", MLR_ANIM_BASIC ), null );
      Back( "the preview's stretch", () => dlg.setLookAmount( null ), "ba_after" );
      PickFrames( [ 2 ] );
      Assert( Shown() === "3" && dlg.session.frames.every( f => f.seconds === null ), "at the end" );
   } );
   Check( "boosted is brighter, none leaves a linear image dark; a frame's own stretch wins", () =>
   {
      const Sky = () => Mean( dlg.pictures[0], 130, 130, 0 );
      const Item = ( control, index ) =>
      {
         control.combo.currentItem = index;
         control.combo.onItemSelected( index );
         dlg.refresh();
      };
      Item( dlg.stretch, 2 );
      const boosted = Sky();
      Assert( dlg.stretch.slider.value === 50, "the slider at Boosted: " + dlg.stretch.slider.value );
      Item( dlg.stretch, 0 );
      const none = Sky();
      PickFrames( [ 0 ] );
      Item( dlg.ownStretch, 2 );
      const own = Sky();
      const other = Mean( dlg.pictures[1], 130, 130, 0 );
      Item( dlg.ownStretch, 0 );
      Assert( dlg.session.frames[0].stretch === null, "not as set for all again" );
      Item( dlg.stretch, 1 );
      const note = [ boosted, none, own, other ].map( v => v.toFixed( 1 ) ).join( ", " );
      Assert( boosted > own + 60 && none < 2 && Math.abs( own - 64 ) < 8 && other < 2, note );
      return note;
   } );
   Check( "the slider: every amount between and beyond the presets, shown while it moves; a frame's own; a double-click", () =>
   {
      const Sky = k => Mean( dlg.pictures[k], 130, 130, 0 );
      const Move = ( control, v ) =>
      {
         control.slider.value = v;
         control.slider.onValueUpdated( v );
      };
      const Items = c => [ c.combo.numberOfItems, c.combo.itemText( c.combo.currentItem ) ].join();
      dlg.show();
      PickFrames( [ 0 ] );
      const seen = [];
      for ( const v of [ 0, 10, 25, 37, 50, 75, 100 ] )
      {
         Move( dlg.stretch, v );
         dlg.refresh();
         seen.push( Sky( 1 ) );
         Assert( Items( dlg.stretch ) === ((v === 0) ? "4,None" : ((v === 25) ? "4,Basic STF" : ((v === 50) ? "4,Boosted STF" : "5,STF " + v))), v + ": " + Items( dlg.stretch ) );
         Assert( dlg.frameTree.child( 1 ).text( 4 ).indexOf( dlg.stretch.combo.itemText( dlg.stretch.combo.currentItem ) ) === 0 && dlg.ownStretch.slider.value === v, "the frame's: " + dlg.frameTree.child( 1 ).text( 4 ) + ", " + dlg.ownStretch.slider.value );
         dlg.pictures[0].save( s_OutDir + "/amount-" + v + ".png" );
      }
      const note = seen.map( v => v.toFixed( 1 ) ).join( ", " );
      Assert( seen.every( ( v, k ) => k === 0 || k > 4 || v > seen[k - 1] + 20 ), note );
      // moved without a pause, it draws on the way
      let drawn = 0;
      const refresh = dlg.refresh;
      dlg.refresh = () => { ++drawn; refresh.call( dlg ); };
      const T = new ElapsedTime;
      let v = 0;
      while ( T.value < 1.5 )
      {
         Move( dlg.stretch, v++ % 101 );
         CoreApplication.processEvents();
      }
      const moving = drawn;
      while ( T.value < 2 )
         CoreApplication.processEvents();
      dlg.refresh = refresh;
      Assert( moving >= 8 && moving < 50 && drawn <= moving + 1, moving + " and " + drawn + " drawings of " + v + " moves" );
      Assert( dlg.session.stretches()[1].amount === dlg.stretch.slider.value && dlg.amounts[1] === dlg.stretch.slider.value, "the last move is not shown" );
      dlg.stretch.slider.onMouseDoubleClick();
      dlg.refresh();
      Assert( Items( dlg.stretch ) === "4,Basic STF" && dlg.stretch.slider.value === 25 && Math.abs( Sky( 1 ) - seen[2] ) < 0.01, "after the double-click" );
      Move( dlg.ownStretch, 60 );
      dlg.refresh();
      Assert( Items( dlg.ownStretch ) === "6,STF 60" && Sky( 0 ) > Sky( 1 ) + 60 && dlg.frameTree.child( 0 ).text( 4 ) === "STF 60", "its own: " + Items( dlg.ownStretch ) );
      Shot( dlg, "compare-amount" );
      dlg.ownStretch.slider.onMouseDoubleClick();
      dlg.refresh();
      Assert( Items( dlg.ownStretch ) === "5,As set in 3 Look" && dlg.session.frames[0].stretch === null && Sky( 0 ) === Sky( 1 ) && dlg.ownStretch.slider.value === 25, "as set again: " + Items( dlg.ownStretch ) );
      dlg.hide();
      return note + "; " + moving + " drawings in 1.5 s of moving";
   } );
   Check( "Starless: the star goes, the rest stays as bright; the tool runs once for each image, on the whole of it", () =>
   {
      const Star = k => Mean( dlg.pictures[k], BX, BY, 0 );
      const Sky = k => Mean( dlg.pictures[k], 130, 130, 0 );
      const Ring = k => Mean( dlg.pictures[k], BX + 300, BY - 60, 0 );
      const before = [ Star( 0 ), Sky( 0 ), Ring( 0 ) ];
      PickFrames( [ 0 ] );
      Assert( dlg.starlessCheck.enabled && !dlg.starlessCheck.checked, "the box" );
      const Tick = on =>
      {
         dlg.starlessCheck.checked = on;
         dlg.starlessCheck.onCheck( on );
         dlg.refresh();
      };
      Tick( true );
      const now = [ Star( 0 ), Sky( 0 ), Ring( 0 ) ];
      const note = before.concat( now ).map( v => v.toFixed( 1 ) ).join( ", " );
      Assert( before[0] > 200 && now[0] < 90 && Math.abs( now[1] - before[1] ) < 1 && Math.abs( now[2] - before[2] ) < 1 && Star( 1 ) > 200, note );
      Assert( runs.join() === "TestStars:900x1l", "the runs: " + runs.join() );
      Assert( dlg.frameTree.child( 0 ).text( 3 ) === "yes" && dlg.frameTree.child( 1 ).text( 3 ) === "" && dlg.starlessCheck.checked, "the list" );
      Assert( dlg.frameTree.child( 0 ).text( 1 ) === "ba_before starless" && dlg.captionEdit.text === "ba_before starless" && dlg.session.frames[1].caption === "ba_after", "the name (D425): " + dlg.captionEdit.text );
      Shot( dlg, "compare-starless" );
      // a part, the whole again, off and on, a copy of the frame: no further run
      dlg.setRegion( 300, 200, 700, 500 );
      dlg.refresh();
      Assert( Mean( dlg.pictures[0], BX - 300, BY - 200, 0 ) < 90 && Mean( dlg.pictures[1], BX - 300, BY - 200, 0 ) > 200, "a part" );
      dlg.setWhole();
      dlg.refresh();
      Tick( false );
      Assert( Star( 0 ) === before[0] && dlg.captionEdit.text === "ba_before", "the star is not back, or the name: " + dlg.captionEdit.text );
      Tick( true );
      dlg.duplicateFrames();
      dlg.refresh();
      Assert( dlg.session.frames[1].starless && dlg.pictures[0] === dlg.pictures[1] && runs.length === 1, "the copy, or " + runs.length + " runs" );
      dlg.removeFrames();
      dlg.refresh();
      // a correction has no stars of its own: alone it cannot be ticked, with others it stays as it is
      const correction = dlg.pictures[2];
      PickFrames( [ 2 ] );
      Assert( !dlg.starlessCheck.enabled && !dlg.starlessCheck.checked, "the box for a correction" );
      PickFrames( [ 0, 1, 2 ] );
      Tick( true );
      Assert( runs.length === 2 && Star( 1 ) < 90 && dlg.pictures[2] === correction && !dlg.session.frames[2].starless, runs.join() + " " + Star( 1 ) );
      Assert( dlg.session.frames.map( f => f.caption ).join() === "ba_before starless,ba_after starless,Correction", "the names: " + dlg.session.frames.map( f => f.caption ).join() );
      // another tool; one that fails
      dlg.starToolCombo.onItemSelected( 1 );
      dlg.refresh();
      Assert( runs.slice( 2 ).join() === "OtherStars:900x1l,OtherStars:900x1l", runs.join() );
      answer = false;
      dlg.setStarTool( "TestStars" );
      dlg.setRegion( 0, 0, 800, 600 );
      dlg.refresh();
      const said = dlg.statusLabel.text;
      Assert( runs.length === 6 && dlg.session.frames.every( f => !f.starless ) && !dlg.starlessCheck.checked &&
              said.indexOf( "The stars of ba_before and ba_after could not be removed: TestStars did not finish." ) === 0, runs.length + ": " + said );
      Assert( dlg.session.frames.map( f => f.caption ).join() === "ba_before,ba_after,Correction" && dlg.captionEdit.text === "ba_before", "the names after the tool failed" );
      answer = true;
      dlg.setWhole();
      Tick( false );
      Assert( dlg.session.frames.every( f => !f.starless ) && dlg.statusLabel.text.indexOf( "3 frames" ) === 0 && Star( 0 ) === before[0], dlg.statusLabel.text );
      return note + "; " + said;
   } );
   Check( "Contrast: the reflection stands out on mid-grey, before and after alike elsewhere; its slider; a correction; a part; it takes the stretch's place (D446)", () =>
   {
      const Sky = k => Mean( dlg.pictures[k], 130, 130, 0 );
      const Ring = k => Mean( dlg.pictures[k], BX + 300, BY - 60, 0 );
      const stretched = dlg.pictures.slice();
      const steps = [ Ring( 0 ) - Ring( 1 ) ];
      const Tick = on =>
      {
         dlg.contrastCheck.checked = on;
         dlg.contrastCheck.onCheck( on );
         dlg.refresh();
      };
      const Move = v =>
      {
         dlg.contrastSlider.value = v;
         dlg.contrastSlider.onValueUpdated( v );
         dlg.refresh();
      };
      PickFrames( [ 0 ] );
      Assert( dlg.contrastCheck.enabled && !dlg.contrastCheck.checked && !dlg.contrastSlider.enabled && dlg.contrastSlider.value === 50 && dlg.ownStretch.combo.enabled, "at first" );
      const T = new ElapsedTime;
      Tick( true );
      const first = T.value;
      const alone = dlg.pictures[0];
      Assert( dlg.contrastSlider.enabled && !dlg.ownStretch.combo.enabled && dlg.pictures[1] === stretched[1] && dlg.frameTree.child( 0 ).text( 4 ) === "Contrast 50" &&
              dlg.frameTree.child( 1 ).text( 4 ).indexOf( "Basic STF" ) === 0, "one frame: " + dlg.frameTree.child( 0 ).text( 4 ) + ", " + dlg.frameTree.child( 1 ).text( 4 ) );
      PickFrames( [ 1, 2 ] );
      Tick( true );
      // the second frame does not change how the first one is seen
      Assert( dlg.pictures[0] === alone, "the first frame was drawn again" );
      const seen = [ 0, 1, 2 ].map( k => [ Sky( k ), Ring( k ) ] );
      const note = seen.map( v => v.map( u => u.toFixed( 1 ) ).join( "/" ) ).join( ", " );
      Assert( seen[0][0] === seen[1][0] && Math.abs( seen[0][0] - 128 ) < 12 && seen[0][1] > seen[1][1] + 60 && Math.abs( seen[1][1] - 128 ) < 16 &&
              seen[2][0] === 128 && seen[2][1] > 190, note );
      steps.push( seen[0][1] - seen[1][1] );
      Shot( dlg, "compare-contrast" );
      dlg.pictures.forEach( ( p, k ) => p.save( s_OutDir + "/contrast-" + (k + 1) + ".png" ) );
      // the strength, of all that are selected; a double-click; the stretch of all plays no part
      PickFrames( [ 0, 1 ] );
      Move( 0 );
      const gentle = Ring( 0 ) - Ring( 1 );
      Move( 100 );
      const extreme = Ring( 0 ) - Ring( 1 );
      Assert( gentle < steps[1] - 10 && extreme > steps[1] && dlg.frameTree.child( 1 ).text( 4 ) === "Contrast 100", gentle + " " + steps[1] + " " + extreme );
      dlg.contrastSlider.onMouseDoubleClick();
      dlg.refresh();
      Assert( dlg.contrastSlider.value === 50 && Ring( 0 ) === seen[0][1] && dlg.session.frames[0].contrast === 50, "after the double-click" );
      const kept = dlg.pictures[0];
      dlg.setLook( "stretch", 50 );
      dlg.refresh();
      Assert( dlg.pictures[0] === kept, "the stretch changed it" );
      dlg.setLook( "stretch", MLR_ANIM_BASIC );
      // a part looks as it does in the whole
      dlg.setRegion( BX + 100, BY - 260, BX + 460, BY + 140 );
      dlg.refresh();
      const part = [ 0, 1 ].map( k => Mean( dlg.pictures[k], 200, 200, 0 ) );
      Assert( dlg.pictures[0].width === 360 && Math.abs( part[0] - seen[0][1] ) < 2 && Math.abs( part[1] - seen[1][1] ) < 2, "a part: " + part.join() );
      dlg.setWhole();
      // without its stars too: the star is gone, the reflection as plain
      dlg.setStarless( true );
      dlg.refresh();
      const star = [ Mean( dlg.pictures[0], BX, BY, 0 ), Ring( 0 ) - Ring( 1 ), Sky( 0 ) ];
      Assert( star[0] < 200 && star[1] > 60 && Math.abs( star[2] - 128 ) < 12 && dlg.session.frames.map( f => f.contrast ).join() === "50,50,50", "starless: " + star.join() );
      Shot( dlg, "compare-contrast-starless" );
      dlg.setStarless( false );
      PickFrames( [ 0, 1, 2 ] );
      Tick( false );
      Assert( Sky( 0 ) === Mean( stretched[0], 130, 130, 0 ) && dlg.ownStretch.combo.enabled && dlg.session.frames.every( f => f.contrast === null ), "off again" );
      return note + "; the step " + steps.map( v => v.toFixed( 0 ) ).join( " to " ) + " of 255, gentle " + gentle.toFixed( 0 ) + ", extreme " + extreme.toFixed( 0 ) + "; " + first.toFixed( 2 ) + " s the first time";
   } );
   Check( "Contrast in colour, of an image alone and of one that is smaller than the frame; each on its own with the box off (D446)", () =>
   {
      const d = new MLRCompareDialog( { auto: false } );
      d.start();
      d.setLook( "names", false );
      d.addImages( [ "ba_rgb_before", "ba_rgb_after", "ba_small" ] );
      d.selected = [ 0, 1, 2 ];
      d.setContrast( true );
      d.refresh();
      const [ a, b, small ] = d.pictures;
      const of = p => [ 0, 1, 2 ].map( c => Mean( p, BX + 300, BY - 60, c ) );
      const note = of( a ).concat( of( b ) ).map( v => v.toFixed( 0 ) ).join();
      Assert( of( a )[1] > of( b )[1] + 60 && Math.abs( of( a )[0] - of( b )[0] ) < 1 && Math.abs( of( a )[2] - of( b )[2] ) < 1, note );
      Assert( At( small, 199, 350 ).join() === "0,0,0" && At( small, 700, 350 ).join() === "0,0,0" && Math.abs( Mean( small, 300, 200, 0 ) - 128 ) < 20, "the small one: " + Mean( small, 300, 200, 0 ) );
      Shot( d, "compare-contrast-colour" );
      const fields = Object.keys( d.session.m_Fields ).length;
      d.setLook( "alike", false );
      d.refresh();
      Assert( fields === 2 && Object.keys( d.session.m_Fields ).length === 4, fields + " and " + Object.keys( d.session.m_Fields ).length + " backgrounds" );
      // what a corrected image says of itself
      const v = d.session.image( "ba_after" ).view;
      Assert( MLRAnimKnown( v ) === null, "it says nothing" );
      MLRSetJSONProperty( v, "MLR:Sources", [ { id: "S1", x: BX, y: BY, lattices: [ { accepted: true, discRadius: BR } ] } ] );
      Assert( JSON.stringify( MLRAnimKnown( v ) ) === JSON.stringify( { radius: BR, centres: [ { x: BX, y: BY } ] } ), JSON.stringify( MLRAnimKnown( v ) ) );
      v.deleteProperty( "MLR:Sources" );
      d.m_Closing();
      Settings.remove( MLRPersistenceKey( "Compare/State" ) );
      return note;
   } );
   Check( "no tooltip is wider than about 600 pixels (D445)", () =>
   {
      const All = c => [ c.toolTip ];
      const list = [].concat( ...Object.keys( dlg ).map( k => dlg[k] ).filter( c => c instanceof Control && typeof c.toolTip === "string" ).map( All ),
                              ...[ dlg.stretch, dlg.ownStretch, dlg.openStretch ].map( c => [ c.combo.toolTip, c.slider.toolTip ] ) );
      const lines = [].concat( ...list.map( t => t.split( "\n" ) ) );
      const widest = lines.reduce( ( m, t ) => Math.max( m, dlg.font.width( t ) ), 0 );
      Assert( list.length > 30 && lines.every( t => t.length <= MLR_TIP_COLUMNS ), list.length + " tooltips, " + widest + " px" );
      return list.length + " tooltips, the widest line " + widest + " px of " + dlg.availableScreenRect.width;
   } );
   Check( "names: at each of the six places, inside the picture", () =>
   {
      const Bright = ( b, x0, y0 ) =>
      {
         const p = new Uint32Array( b.pixelData() );
         let n = 0;
         for ( let y = y0; y < y0 + 40; ++y )
            for ( let x = x0; x < x0 + 140; ++x )
               if ( (p[y*BW + x] & 255) > 220 )
                  ++n;
         return n;
      };
      const at = [ [ 0, 0 ], [ (BW - 140)/2, 0 ], [ BW - 140, 0 ], [ 0, BH - 40 ], [ (BW - 140)/2, BH - 40 ], [ BW - 140, BH - 40 ] ];
      const seen = [];
      Assert( dlg.placeCombo.currentItem === 3 && dlg.placeCombo.enabled, "the first place: " + dlg.placeCombo.currentItem );
      for ( const k of [ 0, 1, 2, 4, 5, 3 ] )
      {
         dlg.placeCombo.currentItem = k;
         dlg.placeCombo.onItemSelected( k );
         dlg.refresh();
         const n = at.map( q => Bright( dlg.pictures[0], q[0], q[1] ) );
         Assert( n.every( ( v, i ) => (i === k) ? v > 100 : v < 5 ), MLR_ANIM_PLACES[k].text + ": " + n.join() );
         seen.push( MLR_ANIM_PLACES[k].text + " " + n[k] );
         dlg.pictures[0].save( s_OutDir + "/place-" + MLR_ANIM_PLACES[k].key + ".png" );
      }
      return seen.join( ", " );
   } );
   Check( "names: only when ticked, and as typed", () =>
   {
      const Bright = b =>
      {
         const p = new Uint32Array( b.pixelData() );
         let n = 0;
         for ( let y = BH - 40; y < BH; ++y )
            for ( let x = 0; x < 140; ++x )
               if ( (p[y*BW + x] & 255) > 220 )
                  ++n;
         return n;
      };
      const named = Bright( dlg.pictures[0] );
      Assert( dlg.session.frames[0].caption === "ba_before" && dlg.session.frames[2].caption === "Correction", dlg.session.frames.map( f => f.caption ).join( ", " ) );
      PickFrames( [ 0 ] );
      // the panel is not locked meanwhile: the field would lose the keyboard
      const run = dlg.m_Run;
      let locked = 0;
      dlg.m_Run = ( ...a ) => { ++locked; return run.apply( dlg, a ); };
      dlg.captionEdit.onTextUpdated( "Before" );
      dlg.refresh();
      dlg.m_Run = run;
      Assert( locked === 0, "the panel was locked while a name was typed" );
      const typed = Bright( dlg.pictures[0] );
      Assert( dlg.frameTree.child( 0 ).text( 1 ) === "Before" && dlg.captionEdit.text === "Before", "the list: " + dlg.frameTree.child( 0 ).text( 1 ) );
      dlg.setLook( "names", false );
      dlg.refresh();
      const off = Bright( dlg.pictures[0] );
      Assert( !dlg.placeCombo.enabled, "the place without names" );
      dlg.setLook( "names", true );
      dlg.refresh();
      const note = named + ", " + typed + ", " + off;
      Assert( named > 100 && typed > 60 && typed !== named && off < 5, note );
      return note;
   } );
   Check( "frames: up, down, duplicate (one and several), remove; a click shows the frame", () =>
   {
      PickFrames( [ 2 ] );
      Assert( dlg.shown === 2, "shown " + dlg.shown );
      dlg.upButton.onClick();
      Assert( Order() === "before before-after after" && dlg.selected.join() === "1", Order() );
      dlg.downButton.onClick();
      PickFrames( [ 0, 1 ] );
      dlg.duplicateButton.onClick();
      Assert( Order() === "before after before after before-after" && dlg.selected.join() === "2,3", Order() + " " + dlg.selected.join() );
      dlg.refresh();
      Assert( dlg.pictures[0] === dlg.pictures[2] && dlg.pictures[1] === dlg.pictures[3], "the copies are drawn twice" );
      dlg.removeButton.onClick();
      dlg.refresh();
      Assert( Order() === "before after before-after", Order() );
   } );
   Check( "times: for all frames, and one of its own; the round's length", () =>
   {
      dlg.secondsEdit.onValueUpdated( 0.5 );
      PickFrames( [ 2 ] );
      dlg.setOwnTime( 2 );
      Assert( dlg.session.total() === 3 && dlg.frameTree.child( 2 ).text( 2 ) === "2.00 s" && dlg.frameTree.child( 0 ).text( 2 ) === "0.50 s", String( dlg.session.total() ) );
      Assert( dlg.ownCheck.checked && dlg.ownEdit.value === 2, "the controls" );
      PickFrames( [ 0 ] );
      Assert( !dlg.ownCheck.checked && dlg.ownEdit.value === 0.5, "of the first frame" );
      return dlg.statusLabel.text;
   } );
   Check( "Play shows every frame for its time, over and over; Stop", () =>
   {
      dlg.show();
      CoreApplication.processEvents();
      dlg.secondsEdit.onValueUpdated( 0.2 );
      PickFrames( [ 2 ] );
      dlg.setOwnTime( 0.5 );
      dlg.showFrame( 0 );
      const seen = [];
      const T = new ElapsedTime;
      dlg.playButton.onClick();
      let last = -1;
      while ( T.value < 3 )
      {
         CoreApplication.processEvents();
         if ( dlg.shown !== last )
         {
            last = dlg.shown;
            seen.push( [ last, T.value ] );
         }
      }
      Assert( dlg.playing && dlg.playButton.text === "Stop", "not playing" );
      dlg.playButton.onClick();
      Assert( !dlg.playing && dlg.playButton.text === "Play", "still playing" );
      const note = seen.map( q => q[0] + "@" + q[1].toFixed( 2 ) ).join( " " );
      Assert( seen.length >= 7 && seen.every( ( q, k ) => q[0] === k % 3 ), note );
      const third = seen[3][1] - seen[2][1];
      Assert( third > 0.45 && third < 0.75, "the third frame's time " + third + ": " + note );
      return note;
   } );
   Check( "pictures of the window", () =>
   {
      PickFrames( [ 0 ] );
      CoreApplication.processEvents();
      const files = [ Shot( dlg, "compare-window" ) ];
      // D454, D455: long names keep their two ends; the buttons' widths are set
      // again when the window is shown, should PixInsight have dropped them
      const long = "masterLight_BIN_1_6248x4176_EXPOSURE_300_00s_FILTER_Ha_mono_autocrop";
      const f = dlg.session.frames[0];
      const caption = f.caption;
      f.caption = long;
      dlg.m_ShowFrameText();
      const cut = dlg.frameLabel.text;
      f.caption = caption;
      dlg.m_ShowFrameText();
      Assert( !dlg.visible || (cut.indexOf( "..." ) > 0 && cut.endsWith( "autocrop" ) && dlg.frameLabel.font.width( cut ) <= dlg.frameLabel.width), "the frame's name: " + cut );
      const row = [ dlg.upButton, dlg.downButton, dlg.duplicateButton, dlg.removeButton, dlg.clearButton ];
      const kept = row.map( b => b.mlrWidth[0] );
      for ( const b of row )
         b.setMinWidth( 2*b.mlrWidth[0] );
      dlg.onShow();
      Assert( row.every( ( b, k ) => b.minWidth === kept[k] ), "the widths: " + row.map( b => b.minWidth ) + "; " + kept );
      const back = dlg.backButton.width;
      Assert( back === dlg.logicalPixelsToPhysical( 36 ), "the button <: " + back );
      const room = dlg.availableScreenRect;
      const least = [ dlg.width, dlg.height ];
      dlg.resize( 100, 100 );
      CoreApplication.processEvents();
      files.push( Shot( dlg, "compare-smallest" ) );
      const small = [ dlg.width, dlg.height ];
      dlg.resize( least[0], least[1] );
      CoreApplication.processEvents();
      return files.join( ", " ) + "; " + least.join( " x " ) + ", smallest " + small.join( " x " ) + ", screen " + room.width + " x " + room.height;
   } );
   let whole = null;
   Check( "Create: WebP; the status says what was written; the folder is opened; a second one gets a number", () =>
   {
      dlg.secondsEdit.onValueUpdated( 0.5 );
      PickFrames( [ 2 ] );
      dlg.setOwnTime( 2 );
      dlg.formatCombo.currentItem = 0;
      dlg.nameEdit.text = "grey";
      dlg.nameEdit.onTextUpdated( "grey" );
      whole = dlg.create();
      Assert( whole !== null && File.exists( whole.path ) && whole.frames === 3 && whole.seconds === 3, dlg.statusLabel.text );
      Assert( opened === folder, "opened: " + opened );
      dlg.pictures.forEach( ( p, k ) => p.save( folder + "/grey-" + (k + 1) + ".png" ) );
      opened = "";
      dlg.openCheck.checked = false;
      dlg.qualityEdit.setValue( 100 );
      const again = dlg.create();
      Assert( File.extractNameAndExtension( again.path ) === "grey_2.webp" && again.bytes > whole.bytes && opened === "", again.path + " " + again.bytes + " " + whole.bytes );
      return dlg.statusLabel.text;
   } );
   Check( "GIF of the same frames", () =>
   {
      dlg.formatCombo.currentItem = 1;
      const T = new ElapsedTime;
      const r = dlg.create();
      Assert( r !== null && File.extractExtension( r.path ) === ".gif", dlg.statusLabel.text );
      return dlg.statusLabel.text + " " + T.value.toFixed( 2 ) + " s";
   } );
   Check( "WebM of the same frames, in three rounds; its controls (D426)", () =>
   {
      const Format = k =>
      {
         dlg.formatCombo.currentItem = k;
         dlg.formatCombo.onItemSelected( k );
         return [ dlg.qualityEdit.enabled, dlg.roundsEdit.enabled ].join();
      };
      const enabled = [ Format( 0 ), Format( 1 ), Format( 2 ) ];
      Assert( enabled.join( " " ) === "true,false false,false true,true", "the controls: " + enabled.join( " " ) );
      Assert( dlg.roundsEdit.value === 5, "rounds at first: " + dlg.roundsEdit.value );
      dlg.roundsEdit.setValue( 3 );
      dlg.qualityEdit.setValue( 90 );
      const r = dlg.create();
      dlg.qualityEdit.setValue( 100 );
      Assert( r !== null && File.extractExtension( r.path ) === ".webm" && r.rounds === 3 && Math.abs( r.bytes/whole.bytes - 3 ) < 0.1, dlg.statusLabel.text );
      Assert( dlg.statusLabel.text.indexOf( "3.00 s a round, 3 rounds, " ) > 0, dlg.statusLabel.text );
      return dlg.statusLabel.text;
   } );
   Check( "different sizes, grey with colour: the largest size, the smaller image in the middle on black", () =>
   {
      dlg.clearFrames();
      dlg.addImages( [ "ba_rgb_before", "ba_small", "ba_rgb_after", "ba_stretched" ] );
      PickImages( [ "ba_rgb_before", "ba_rgb_after" ] );
      PickFrames( [ 3 ] );
      dlg.addCorrection();
      dlg.setLook( "names", false );
      dlg.refresh();
      const [ a, small, b, stretched, c ] = dlg.pictures;
      Assert( dlg.pictures.every( p => p.width === BW && p.height === BH ), "the sizes" );
      Assert( At( small, 199, 350 ).join() === "0,0,0" && At( small, 700, 350 ).join() === "0,0,0" && At( small, 450, 149 ).join() === "0,0,0", "not black around" );
      Assert( Mean( small, 300, 200, 0 ) > 30, "the small image: " + Mean( small, 300, 200, 0 ) );
      const s = [ 0, 1, 2 ].map( k => Mean( stretched, 130, 130, k ) );
      Assert( Math.abs( s[0] - 51 ) < 2 && s[0] === s[1], "the stretched image is not as it is: " + s.join() );
      const red = [ 0, 1, 2 ].map( k => Mean( c, BX + 300, BY - 60, k ) );
      Assert( red[1] > 200 && red[0] === 0 && red[2] === 0, "the correction's colour: " + red.join() );
      Assert( Mean( a, BX + 300, BY - 60, 1 ) > Mean( b, BX + 300, BY - 60, 1 ) + 30, "the reflection" );
      Assert( dlg.statusLabel.text.indexOf( "500 x 400" ) > 0, dlg.statusLabel.text );
      dlg.nameEdit.text = "mixed";
      dlg.roundsEdit.setValue( 1 );
      const v = dlg.create();
      dlg.formatCombo.currentItem = 1;
      const g = dlg.create();
      dlg.formatCombo.currentItem = 0;
      const w = dlg.create();
      dlg.pictures.forEach( ( p, k ) => p.save( folder + "/mixed-" + (k + 1) + ".png" ) );
      CoreApplication.processEvents();
      Shot( dlg, "compare-mixed" );
      return "GIF " + MLRAnimBytesText( g.bytes ) + ", WebP " + MLRAnimBytesText( w.bytes ) + ", WebM " + MLRAnimBytesText( v.bytes ) + "; " + dlg.statusLabel.text;
   } );
   Check( "a part of the images: a rectangle dragged over the preview, again in it, Whole image", () =>
   {
      const p = dlg.preview.place();
      dlg.preview.onMousePress( p.x + 300*p.scale, p.y + 200*p.scale, 1, 1, 0 );
      dlg.preview.onMouseMove( p.x + 600*p.scale, p.y + 400*p.scale, 1, 0 );
      dlg.preview.onMouseRelease( p.x + 700*p.scale, p.y + 500*p.scale, 1, 0, 0 );
      dlg.refresh();
      const r = dlg.session.shownRegion();
      Assert( [ r.x - 300, r.y - 200, r.width - 400, r.height - 300 ].every( v => Math.abs( v ) <= 2 ), JSON.stringify( r ) );
      Assert( dlg.pictures[0].width === r.width, "the picture " + dlg.pictures[0].width );
      dlg.setRegion( 100, 100, 200, 180 );
      dlg.refresh();
      const q = dlg.session.shownRegion();
      Assert( q.x === r.x + 100 && q.width === 100 && q.height === 80, JSON.stringify( q ) );
      Assert( dlg.wholeButton.enabled, "Whole image" );
      dlg.wholeButton.onClick();
      dlg.refresh();
      Assert( dlg.pictures[0].width === BW && !dlg.wholeButton.enabled, "not whole again" );
   } );
   Check( "Longest side: smaller, and never enlarged", () =>
   {
      dlg.longestEdit.onValueUpdated( 300 );
      dlg.refresh();
      Assert( dlg.pictures[0].width === 300 && dlg.pictures[0].height === 233, dlg.pictures[0].width + " x " + dlg.pictures[0].height );
      dlg.longestEdit.onValueUpdated( 4000 );
      dlg.refresh();
      Assert( dlg.pictures[0].width === BW, String( dlg.pictures[0].width ) );
   } );
   Check( "what cannot be a correction is refused in words; a folder that is gone; one frame alone", () =>
   {
      PickImages( [ "ba_before", "ba_small" ] );
      const n = dlg.session.frames.length;
      dlg.addCorrection();
      const size = dlg.statusLabel.text;
      PickImages( [ "ba_before", "ba_rgb_after" ] );
      dlg.addCorrection();
      const kind = dlg.statusLabel.text;
      Assert( dlg.session.frames.length === n && size.indexOf( "same size" ) > 0 && kind.indexOf( "same kind" ) > 0, size + " | " + kind );
      dlg.setFolder( folder + "/gone" );
      Assert( dlg.create() === null && dlg.statusLabel.text.indexOf( "folder is not there" ) > 0, dlg.statusLabel.text );
      dlg.setFolder( folder );
      dlg.clearFrames();
      dlg.addImages( [ "ba_before" ] );
      dlg.refresh();
      Assert( !dlg.createButton.enabled && dlg.create() === null, "one frame" );
      return dlg.statusLabel.text;
   } );
   Check( "Help and the documentation icon: the installed page (told so here), without it the page of the window itself", () =>
   {
      let browsed = 0;
      dlg.guideInstalled = () => true;
      dlg.browseGuide = () => { ++browsed; return true; };
      dlg.pageButton.onClick();
      dlg.helpButton.onClick();
      Assert( browsed === 2 && dlg.help === null, "the installed page: " + browsed );
      dlg.guideInstalled = () => false;
      dlg.helpButton.onClick();
      Assert( browsed === 2 && dlg.help.visible, "without the page" );
      const T = new ElapsedTime;
      while ( T.value < 10 && !dlg.help.loaded )
         CoreApplication.processEvents();
      let text = null;
      dlg.help.web.onScriptResultAvailable = v => { text = String( v ); };
      dlg.help.web.evaluateScript( "JSON.stringify( [ document.querySelectorAll( 'h2' ).length, document.querySelectorAll( 'h3' ).length, document.body.innerText.length ] )" );
      while ( T.value < 20 && text === null )
         CoreApplication.processEvents();
      Shot( dlg.help, "compare-help" );
      dlg.help.cancel();
      const n = JSON.parse( text );
      Assert( n[0] >= 2 && n[1] >= 4 && n[2] > 1500, "the page: " + text );
      return text;
   } );
   Check( "what was set comes back the next time; closing while it works stops it", () =>
   {
      dlg.setLook( "stretch", 42 );
      dlg.setLook( "linked", true );
      dlg.formatCombo.currentItem = 2;
      dlg.roundsEdit.setValue( 7 );
      dlg.longestEdit.onValueUpdated( 777 );
      dlg.secondsEdit.onValueUpdated( 0.7 );
      dlg.setLook( "place", "topRight" );
      dlg.setStarTool( "OtherStars" );
      dlg.m_Closing();
      dlg.hide();
      const d = new MLRCompareDialog( { auto: false } );
      const got = [ d.stretch.combo.itemText( d.stretch.combo.currentItem ), d.stretch.slider.value, d.linkedCheck.checked, d.formatCombo.currentItem, d.longestEdit.value, d.secondsEdit.value, d.openCheck.checked, d.folder === folder,
                     d.placeCombo.currentItem, d.session.starTool, d.starToolCombo.currentItem, d.roundsEdit.value ];
      Assert( got.join() === "STF 42,42,true,2,777,0.7,false,true,2,OtherStars,1,7", got.join() );
      d.start();
      d.addImages( [ "ba_before", "ba_after" ] );
      const run = d.m_Run;
      d.m_Run = ( title, fn ) => run.call( d, title, () =>
      {
         d.m_Closing();
         return fn();
      } );
      d.refresh();
      Assert( d.closed && d.pictures.length === 0, "it went on" );
   } );
   Check( "shown, the window looks at the images by itself; a change shows after its pause", () =>
   {
      // D474: a tool is named in the window when it is the only one too
      // (visible is false for all controls of a window that is not shown)
      const other = MLR_STAR_TOOLS.pop();
      const d = new MLRCompareDialog();
      MLR_STAR_TOOLS.push( other );
      d.show();
      const T = new ElapsedTime;
      while ( T.value < 10 && !d.started )
         CoreApplication.processEvents();
      Assert( d.started && d.session.images.length === 6 && d.imageTree.numberOfChildren === 6, "not started" );
      Assert( d.starToolCombo.visible && d.starToolCombo.numberOfItems === 1, "the only star removal tool is not shown" );
      d.addImages( [ "ba_before", "ba_after" ] );
      while ( T.value < 20 && d.pictures.length === 0 )
         CoreApplication.processEvents();
      Assert( d.pictures.length === 2 && d.preview.bitmap !== null, "no pictures" );
      d.closeButton.onClick();
      Assert( d.closed && !d.visible, "not closed" );
   } );
   Check( "Report a problem... (D447, D450): the session's own log, an error in a control told by the window, the report on the image as it is", () =>
   {
      const folder = s_OutDir + "/compare-report";
      if ( !File.directoryExists( folder ) )
         File.createDirectory( folder, true );
      for ( const f of File.searchDirectory( folder + "/*.*" ) )
         File.remove( f );
      MLR_RUNLOG_FOLDER = folder;
      MLR_REPORT_FOLDER = folder;
      MLRRunLogSetEnabled( true );
      let d = null;
      try
      {
         d = new MLRCompareDialog( { auto: false } );
         d.start();
         d.addImages( [ "ba_before", "ba_after" ] );
         d.refresh();
         d.setOwnTime( 2 );
         const work = d.showHelp;
         d.showHelp = () =>
         {
            throw new Error( "broken for the test" );
         };
         let thrown = "";
         try
         {
            d.helpButton.onClick();
         }
         catch ( x )
         {
            thrown = String( x );
         }
         d.showHelp = work;
         Assert( thrown.indexOf( "broken for the test" ) >= 0, "the error did not reach PixInsight" );
         Assert( d.statusLabel.text.indexOf( MLR_REPORT_BUTTON_TEXT ) > 0, "the window says: " + d.statusLabel.text );
         const window = d.makeReport();
         window.wordsBox.text = "It is not as I expected.";
         window.imageCheck.checked = window.imageCheck.enabled;
         const r = window.make();
         Assert( r !== null && File.exists( r.path ), window.statusText.text );
         Shot( window, "compare-report" );
         for ( const t of [ "It is not as I expected.", TITLE + ", version " + VERSION, "helpButton.onClick: Error: broken for the test", "begins: Looking at the open images", "addImages", "ba_before" ] )
            Assert( r.summary.indexOf( t ) >= 0, "not in the summary: " + t + "\n" + r.summary );
         Assert( r.summary.indexOf( ":/" ) < 0 && r.notes.length === 0, "a folder in the summary, or something left out: " + r.notes.join() );
         const names = r.files.map( f => f.name ).filter( n => !/^mlr-/.test( n ) ).join( ", " );
         Assert( names === "summary.txt, log-this-session.jsonl, window.jpg", names );
         d.endRunLog();
         d.m_Closing();
         const lines = File.readTextFile( d.runLog.path ).trim().split( "\n" ).map( l => JSON.parse( l ) );
         const types = lines.map( l => l.e );
         Assert( types[0] === "start" && lines[0].tool === TITLE && lines[0].kind === "compare" && lines[0].controls === undefined && types[types.length - 1] === "end" &&
                 lines[types.length - 1].state !== undefined && types.indexOf( "change" ) > 0 && types.indexOf( "step" ) > 0 && types.indexOf( "said" ) > 0, "the log: " + types.join( " " ) );
         Assert( lines.every( l => JSON.stringify( l ).length < 6000 ), "a line of " + Math.max( ...lines.map( l => JSON.stringify( l ).length ) ) + " characters" );
         Assert( !lines.some( l => l.e !== "start" && JSON.stringify( l ).indexOf( ":/" ) >= 0 ), "a folder in the log" );
         return names + "; " + (r.bytes/1048576).toFixed( 2 ) + " MB; " + types.join( " " );
      }
      finally
      {
         MLRRunLogSetEnabled( false );
         MLR_RUNLOG_FOLDER = null;
         MLR_REPORT_FOLDER = null;
         if ( d !== null && !d.closed )
            d.m_Closing();
      }
   } );
   Check( "nothing stays behind in the temporary folder", () =>
   {
      const left = File.searchDirectory( File.systemTempDirectory + "/mlr_compare_*.webp" );
      Assert( left.length === 0, left.join( ", " ) );
   } );
   MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length, ...real );
   for ( const w of ImageWindow.windows )
      w.forceClose();
}

/*
 * The window on images of one's own.
 */
function Own( paths, starless )
{
   Check( "own images", () =>
   {
      const T = new ElapsedTime;
      for ( const p of paths )
         ImageWindow.open( p )[0].show();
      const opened = T.value;
      T.reset();
      const dlg = new MLRCompareDialog( { auto: false } );
      dlg.openFolder = () => {};
      dlg.setFolder( s_OutDir + "/animations" );
      dlg.start();
      const listed = T.value;
      T.reset();
      dlg.addImages( dlg.session.images.map( q => q.id ) );
      if ( paths.length > 1 )
      {
         Pick( dlg.imageTree, [ 0, 1 ], () => dlg.m_ImagesSelected() );
         dlg.addCorrection();
      }
      dlg.session.frames.forEach( ( f, k ) => { f.caption = [ "Before", "After", "Correction" ][k] || f.caption; } );
      dlg.refresh();
      const read = T.value;
      let without = "";
      if ( starless )
      {
         dlg.pictures.forEach( ( p, k ) => p.save( s_OutDir + "/compare-own-stars-" + (k + 1) + ".png" ) );
         dlg.selected = dlg.session.frames.map( ( f, k ) => k );
         T.reset();
         dlg.setStarless( true );
         dlg.refresh();
         Assert( dlg.session.frames.every( f => f.starless === (f.source.length === 1) ), dlg.statusLabel.text );
         without = ", without stars by " + dlg.session.starTool + " " + T.value.toFixed( 1 ) + " s";
      }
      T.reset();
      const looks = dlg.session.images.map( q =>
      {
         dlg.session.m_Looked = [];
         dlg.session.m_PlanesOf = "";
         T.reset();
         dlg.lookAt( q.id );
         dlg.session.readImage( q.id );
         const p = dlg.session.imagePicture( q.id ).bitmap;
         p.save( s_OutDir + "/compare-own-open-" + q.id + ".png" );
         return T.value.toFixed( 2 );
      } );
      without += ", an open image " + looks.join( " and " ) + " s";
      dlg.showFrame( 0 );
      dlg.refresh();
      dlg.show();
      CoreApplication.processEvents();
      Shot( dlg, "compare-own" );
      dlg.pictures.forEach( ( p, k ) => p.save( s_OutDir + "/compare-own-" + (k + 1) + ".png" ) );
      let drawing = 0;
      for ( const v of [ 10, 37, 50, 75, 100, 25 ] )
      {
         dlg.setLook( "stretch", v );
         T.reset();
         dlg.refresh();
         drawing += T.value;
         if ( v !== 25 )
            dlg.pictures.forEach( ( p, k ) => p.save( s_OutDir + "/compare-own-amount" + v + "-" + (k + 1) + ".png" ) );
      }
      const times = [ "a stretch " + (drawing/6).toFixed( 3 ) + " s" ];
      for ( const f of [ 0, 1, 2 ] )
      {
         T.reset();
         dlg.formatCombo.currentItem = f;
         dlg.nameEdit.text = "own";
         dlg.create();
         times.push( T.value.toFixed( 1 ) + " s: " + dlg.statusLabel.text );
      }
      dlg.hide();
      for ( const w of ImageWindow.windows )
         w.forceClose();
      return "opened " + opened.toFixed( 1 ) + " s, listed " + listed.toFixed( 1 ) + " s, first pictures " + read.toFixed( 1 ) + " s" + without + "; " + times.join( " | " );
   } );
}

(function()
{
   s_OutDir = File.extractDrive( Runtime.jsArguments[0] ) + File.extractDirectory( Runtime.jsArguments[0] );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/Compare/";
   MLRRunLogSetEnabled( false );
   try
   {
      Settings.remove( MLRPersistenceKey( "Compare/State" ) );
   }
   catch ( x )
   {
   }
   try
   {
      const own = Runtime.jsArguments.slice( 2 ).find( a => a.startsWith( "file=" ) );
      if ( own === undefined )
         Synthetic();
      else
         Own( own.substring( 5 ).split( ";" ), Runtime.jsArguments.indexOf( "starless" ) >= 0 );
   }
   catch ( x )
   {
      Emit( "FAIL the run: " + String( x ) + " " + String( x.stack || "" ).replace( /\n/g, " | " ) );
   }
   Emit( "DONE" );
})();

// ----------------------------------------------------------------------------
// EOF MLRCompareTests.js - Released 2026-12-29
// ----------------------------------------------------------------------------
