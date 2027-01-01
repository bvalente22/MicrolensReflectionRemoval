// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight and Node test tooling (not shipped)
// ----------------------------------------------------------------------------
// compare-figures.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#engine v8

/*
 * The figures of docs/compare.md (D415), from made-up images only, as
 * tools/glow-figures.js makes those of FixStarGlow's page. Run it in a new
 * automation instance:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tools/compare-figures.js -Out dist/figures/compare.txt
 *
 * The files go to docs/figures/ under the names the page gives them. Settings go
 * under the tests' prefix and are removed at the end.
 */

#define MLR_LIBRARY_MODE
#include "../src/MLRCompare.js"

#define MLR_FIG_JPEG_QUALITY 88

const W = 1800, H = 1200, X = 860, Y = 610;

var s_Lines = [];
var s_Failed = 0;
var s_Dir = "";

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
 * A bright star in a nebula with small stars; with the reflections: a grid of
 * donuts with the shadows of four vanes, the outer ones brighter.
 */
function Plane( reflections )
{
   let seed = 4711;
   const Random = () =>
   {
      seed = (seed*1103515245 + 12345) & 0x7fffffff;
      return seed/0x7fffffff;
   };
   const clouds = [];
   for ( let k = 0; k < 24; ++k )
      clouds.push( { x: W*(1.3*Random() - 0.15), y: H*(1.3*Random() - 0.15), s: 110 + 230*Random(), a: 0.4 + Random() } );
   const stars = [];
   for ( let k = 0; k < 700; ++k )
      stars.push( { x: W*Random(), y: H*Random(), a: 0.0012*Math.pow( Random() + 0.004, -1.1 ) } );
   const a = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - X, y - Y );
         let nebula = 0;
         for ( const q of clouds )
            nebula += q.a*Math.exp( -((x - q.x)*(x - q.x) + (y - q.y)*(y - q.y))/(2*q.s*q.s) );
         a[y*W + x] = 0.0011 + 4e-5*nebula + 5e-5*(Random() + Random() + Random() - 1.5) + 1.3*Math.exp( -r*r/200 ) + 0.25/(1 + Math.pow( r/10, 2.2 ));
      }
   if ( reflections )
      for ( let n = -2; n <= 2; ++n )
         for ( let m = -3; m <= 3; ++m )
         {
            if ( m === 0 && n === 0 )
               continue;
            const cx = X + 300*m;
            const cy = Y + 300*n;
            const R = 120 + 2*Math.hypot( m, n );
            const light = 1.1e-4*(0.8 + 0.7*((m*m + n*n) % 3));
            for ( let y = Math.max( 0, Math.floor( cy - R - 8 ) ); y < Math.min( H, cy + R + 8 ); ++y )
               for ( let x = Math.max( 0, Math.floor( cx - R - 8 ) ); x < Math.min( W, cx + R + 8 ); ++x )
               {
                  const u = x - cx;
                  const v = y - cy;
                  const r = Math.hypot( u, v );
                  const vane = Math.min( Math.abs( u - v ), Math.abs( u + v ) )/Math.SQRT2;
                  a[y*W + x] += light/(1 + Math.exp( (r - R)/2 ))/(1 + Math.exp( (0.45*R - r)/2 ))*(1 - 0.6*Math.exp( -vane*vane/18 ));
               }
         }
   for ( const s of stars )
   {
      const x0 = Math.round( s.x );
      const y0 = Math.round( s.y );
      for ( let y = Math.max( 0, y0 - 9 ); y <= Math.min( H - 1, y0 + 9 ); ++y )
         for ( let x = Math.max( 0, x0 - 9 ); x <= Math.min( W - 1, x0 + 9 ); ++x )
            a[y*W + x] += s.a*Math.exp( -((x - s.x)*(x - s.x) + (y - s.y)*(y - s.y))/(2*1.8*1.8) );
   }
   return a.map( v => Math.min( 1, Math.max( 0, v ) ) );
}

function NewWindow( id, plane )
{
   const w = new ImageWindow( W, H, 1, 32, true, false, id );
   w.mainView.beginProcess( UndoFlag_NoSwapFile );
   w.mainView.image.setSamples( plane, new Rect( W, H ), 0 );
   w.mainView.endProcess();
   return w;
}

function Save( bmp, name )
{
   const file = s_Dir + "/" + name;
   if ( File.exists( file ) )
      File.remove( file );
   if ( !bmp.save( file, MLR_FIG_JPEG_QUALITY ) )
      throw new Error( "not written: " + file );
   return bmp.width + "x" + bmp.height + ", " + Math.round( (new FileInfo( file )).size/1024 ) + " KB";
}

function Main()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   s_Dir = Runtime.jsArguments[1] + "/docs/figures";
   Settings.remove( MLRPersistenceKey( "Compare/State" ) );
   // (the same picture whatever star removal tools are installed)
   MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length, { name: "StarXTerminator", model: false, here: () => true, make: () => null } );
   const windows = [ NewWindow( "OIII", Plane( true ) ), NewWindow( "OIII_mlr", Plane( false ) ) ];
   const dlg = new MLRCompareDialog( { auto: false } );
   dlg.setFolder( File.systemTempDirectory );
   dlg.start();
   // (no folder of this computer in the picture)
   dlg.folderEdit.text = "D:\\images\\animations";
   dlg.imageTree.child( 0 ).selected = true;
   dlg.m_ImagesSelected();
   dlg.imageTree.child( 1 ).selected = true;
   dlg.m_ImagesSelected();
   dlg.addImages();
   dlg.addCorrection();
   [ "Before", "After", "Correction" ].forEach( ( t, k ) =>
   {
      dlg.session.frames[k].caption = t;
   } );
   dlg.session.frames[2].seconds = 2;
   Check( "compare-window.jpg", () =>
   {
      dlg.resize( dlg.logicalPixelsToPhysical( 1100 ), dlg.logicalPixelsToPhysical( 760 ) );
      dlg.refresh();
      dlg.selected = [ 0 ];
      dlg.showFrame( 0 );
      dlg.m_ShowFrames();
      dlg.m_EnableControls();
      dlg.show();
      CoreApplication.processEvents();
      const b = dlg.render();
      return Save( b.scaled( Math.min( 1, 1100/b.width ) ), "compare-window.jpg" );
   } );
   Check( "compare-frames.jpg", () =>
   {
      dlg.longestEdit.onValueUpdated( 270 );
      dlg.session.region = { x: X - 540, y: Y - 540, width: 1080, height: 1080 };
      dlg.refresh();
      const p = dlg.pictures;
      const out = new Bitmap( 3*p[0].width + 12, p[0].height );
      out.fill( 0xffffffff );
      p.forEach( ( b, k ) => out.copy( new Point( k*(b.width + 6), 0 ), b ) );
      return Save( out, "compare-frames.jpg" );
   } );
   Check( "compare-contrast.jpg", () =>
   {
      dlg.longestEdit.onValueUpdated( 420 );
      dlg.session.region = { x: X - 540, y: Y - 380, width: 1080, height: 760 };
      dlg.setLook( "stretch", 50 );
      dlg.refresh();
      const p = dlg.pictures.slice( 0, 2 );
      dlg.selected = [ 0, 1 ];
      dlg.setContrast( true );
      dlg.refresh();
      p.push( dlg.pictures[0], dlg.pictures[1] );
      const w = p[0].width;
      const h = p[0].height;
      const out = new Bitmap( 2*w + 6, 2*h + 6 );
      out.fill( 0xffffffff );
      p.forEach( ( b, k ) => out.copy( new Point( (k % 2)*(w + 6), Math.floor( k/2 )*(h + 6) ), b ) );
      return Save( out, "compare-contrast.jpg" );
   } );
   dlg.hide();
   dlg.m_Closing();
   for ( const w of windows )
      w.forceClose();
   Settings.remove( MLRPersistenceKey( "Compare/State" ) );
   Emit( "DONE " + s_Failed + " failed" );
}

Main();

// ----------------------------------------------------------------------------
// EOF compare-figures.js - Released 2027-01-01
// ----------------------------------------------------------------------------
