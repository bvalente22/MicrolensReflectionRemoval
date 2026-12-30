// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight and Node test tooling (not shipped)
// ----------------------------------------------------------------------------
// glow-figures.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.34
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#engine v8

/*
 * The figures of docs/fixstarglow.md (D408), from a made-up image only, as
 * tools/guide-figures.js makes those of the user guide. Run it in a new
 * automation instance:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tools/glow-figures.js -Out dist/figures/glow.txt
 *
 * The star's colour by photometry (D440) is a made-up one too: no Gaia
 * database is asked. The window is built on the scene without execute(), measures it, and draws
 * itself; the files go to docs/figures/ under the names the page gives them.
 * Settings go under the tests' prefix and are removed at the end.
 */

#define MLR_LIBRARY_MODE
#include "../src/MLRFixStarGlow.js"
#include "../tests/pi/MLRGlowScene.js"

#define MLR_FIG_JPEG_QUALITY 88

var MLR_RUNLOG_FOLDER = "";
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
 * A colour of the made-up sky: a blue star, clouds of a reddish nebula, small
 * stars, and what is left of each colour's ghost: a part of a ring in green,
 * a fainter one on the other side in red.
 */
function FigurePlane( c )
{
   let seed = 4711;
   const Random = () =>
   {
      seed = (seed*1103515245 + 12345) & 0x7fffffff;
      return seed/0x7fffffff;
   };
   // the same clouds and stars in every colour
   const clouds = [];
   for ( let k = 0; k < 26; ++k )
      clouds.push( { x: GW*(1.3*Random() - 0.15), y: GH*(1.3*Random() - 0.15), s: 90 + 170*Random(), a: 0.4 + Random() } );
   const stars = [];
   for ( let k = 0; k < 420; ++k )
   {
      const red = Random();
      stars.push( { x: GW*Random(), y: GH*Random(), a: 0.0012*Math.pow( Random() + 0.004, -1.1 ), colour: [ 0.65 + 0.6*red, 1, 1.35 - 0.7*red ][c] } );
   }
   seed = 99 + 1777*c;
   const star = [ 0.68, 1, 1.22 ][c];
   const a = new Float32Array( GW*GH );
   for ( let y = 0; y < GH; ++y )
      for ( let x = 0; x < GW; ++x )
      {
         const r = Math.hypot( x - GX, y - GY );
         const gx = x - GX + 25;
         const gy = y - GY - 15;
         const g = Math.hypot( gx, gy );
         const t = Math.atan2( gy, gx );
         let nebula = 0;
         for ( const q of clouds )
            nebula += q.a*Math.exp( -((x - q.x)*(x - q.x) + (y - q.y)*(y - q.y))/(2*q.s*q.s) );
         let v = [ 0.0012, 0.001, 0.0009 ][c] + [ 6.5e-5, 2.2e-5, 2.6e-5 ][c]*nebula + 3e-5*(Random() + Random() + Random() - 1.5);
         v += star*(1.3*Math.exp( -r*r/(2*9*9) ) + 0.30/(1 + Math.pow( r/12, 2.1 )));
         const ring = 1/(1 + Math.exp( (g - GR)/4 ))/(1 + Math.exp( (0.42*GR - g)/4 ));
         if ( c === 1 )
            v += 2.3e-4*ring*(0.62 + 0.38*Math.cos( t + 0.7 ));
         else if ( c === 0 )
            v += 1.5e-4*ring*(0.40 - 0.60*Math.cos( t + 0.7 ));
         a[y*GW + x] = v;
      }
   for ( const s of stars )
   {
      const X = Math.round( s.x );
      const Y = Math.round( s.y );
      for ( let y = Math.max( 0, Y - 9 ); y <= Math.min( GH - 1, Y + 9 ); ++y )
         for ( let x = Math.max( 0, X - 9 ); x <= Math.min( GW - 1, X + 9 ); ++x )
            a[y*GW + x] += s.a*s.colour*Math.exp( -((x - s.x)*(x - s.x) + (y - s.y)*(y - s.y))/(2*1.7*1.7) );
   }
   return a.map( v => Math.min( 1, Math.max( 0, v ) ) );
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

/*
 * The middle square of the preview, the star's glow, size px wide.
 */
function Middle( dlg, size )
{
   dlg.showStar();
   CoreApplication.processEvents();
   const b = dlg.preview.render();
   const n = Math.min( b.width, b.height ) - 24;
   const x0 = (b.width - n) >> 1;
   const y0 = (b.height - n) >> 1;
   return b.subimage( x0, y0, x0 + n, y0 + n ).scaledTo( size, size );
}

function Row( pictures, gap )
{
   const w = pictures[0].width;
   const out = new Bitmap( pictures.length*w + (pictures.length - 1)*gap, pictures[0].height );
   out.fill( 0xffffffff );
   pictures.forEach( ( p, k ) => out.copy( new Point( k*(w + gap), 0 ), p ) );
   return out;
}

function Main()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   s_Dir = Runtime.jsArguments[1] + "/docs/figures";
   Settings.remove( MLRPersistenceKey( "Glow/State" ) );
   const s = Scene( "", FigurePlane );
   s.colour.mainView.id = "RGB";
   let dlg = null;
   Check( "measured", () =>
   {
      dlg = new MLRGlowDialog( s.colour.mainView, { auto: false, show: false } );
      dlg.session.scale = { colourOf: () => ( { ok: true, reason: "", colour: [ 0.52, 1, 1.52 ], error: 0.04, by: "spectrum", G: 5.12, index: -0.16, release: 4, stars: 212 } ) };
      if ( !dlg.start() )
         throw new Error( dlg.statusLabel.text );
      dlg.resize( 1240, 800 );
      dlg.show();
      CoreApplication.processEvents();
      return dlg.statusLabel.text;
   } );
   if ( dlg !== null && dlg.model !== null )
   {
      const Colours = on =>
      {
         dlg.coloursCheck.checked = on;
         dlg.preview.display.colours = on ? MLR_GLOW_COLOURS : 1;
      };
      Check( "fsg-window.jpg", () =>
      {
         dlg.setStretch( 32 );
         dlg.setViewName( "After" );
         dlg.showStar();
         CoreApplication.processEvents();
         const b = dlg.render();
         return Save( b.scaled( Math.min( 1, 1100/b.width ) ), "fsg-window.jpg" );
      } );
      dlg.preview.overlay = false;
      Check( "fsg-views.jpg", () =>
      {
         Colours( true );
         return Save( Row( MLR_GLOW_VIEWS.map( v =>
         {
            dlg.setViewName( v );
            return Middle( dlg, 270 );  // the three fit the page's column
         } ), 6 ), "fsg-views.jpg" );
      } );
      Check( "fsg-colours.jpg", () =>
      {
         Colours( false );
         dlg.setViewName( "After" );
         return Save( Row( [ "star", "apart" ].map( key =>
         {
            dlg.preview.display.balance = key;
            dlg.preview.regenerate();
            return Middle( dlg, 300 );
         } ), 6 ), "fsg-colours.jpg" );
      } );
      Check( "fsg-photometry.jpg", () =>
      {
         dlg.preview.display.balance = "linked";
         Colours( true );
         const row = Row( [ "glow", "auto" ].map( key =>
         {
            dlg.setValue( "star", key );
            return Middle( dlg, 300 );
         } ), 6 );
         return Save( row, "fsg-photometry.jpg" );
      } );
      dlg.hide();
      dlg.m_Closing();
   }
   Close( [ s.colour ].concat( s.parts ) );
   Settings.remove( MLRPersistenceKey( "Glow/State" ) );
   Emit( "DONE " + s_Failed + " failed" );
}

Main();

// ----------------------------------------------------------------------------
// EOF glow-figures.js - Released 2026-12-30
// ----------------------------------------------------------------------------
