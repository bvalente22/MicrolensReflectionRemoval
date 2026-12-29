#engine v8
// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight tests of MLR FixStarGlow (not shipped)
// ----------------------------------------------------------------------------
// MLRGlowTests.js - Released 2026-12-28
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.11
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The second script's window (design section 14) on a made-up colour image:
 * three corrected single-colour images with the notes that
 * MicrolensReflectionRemoval leaves in them, put together by
 * ChannelCombination, with too much green left where the green ghost was.
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRGlowTests.js
 *
 * -ScriptArgs "file=<path>" (and "logs=<folder>"): also the window on a colour
 * image of one's own, with a picture of each view; nothing is written to it.
 */

#define MLR_LIBRARY_MODE
#include "../../src/MLRFixStarGlow.js"
#include "MLRGlowScene.js"

var s_Lines = [];
var s_OutDir = "";
var MLR_RUNLOG_FOLDER = "";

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
   const bmp = control.render();
   bmp.save( s_OutDir + "/" + name + ".png" );
   return name + ".png";
}

/*
 * The mean of a channel's square of 21 px about a point.
 */
function Mean( view, c, x, y )
{
   return view.image.mean( new Rect( x - 10, y - 10, x + 11, y + 11 ), c, c );
}

function Synthetic()
{
   const s = Scene( "g1_" );
   const view = s.colour.mainView;
   let dlg = null;
   Check( "the stars: found by the notes of the three images, with no log; the window has one used star at its place", () =>
   {
      Assert( view.image.isColor && view.image.width === GW, "the colour image: " + view.id );
      dlg = new MLRGlowDialog( view, { auto: false, show: false } );
      Assert( dlg.start(), "start: " + dlg.statusLabel.text );
      const r = dlg.session.rows;
      Assert( r.length >= 1 && r[0].used && Math.hypot( r[0].x - GX, r[0].y - GY ) < 1.5, JSON.stringify( r.map( q => [ q.id, q.x, q.y, q.used, q.from ] ) ) );
      Assert( r[0].from === "images" && dlg.session.how === "names", r[0].from + " " + dlg.session.how );
      Assert( r[0].glow !== null, r[0].fault );
      return dlg.session.combined.join( ", " ) + "; " + dlg.statusLabel.text;
   } );
   if ( dlg === null || dlg.model === null )
      return;
   Check( "the three balances of the preview: only with the star white is the middle of the glow white", () =>
   {
      const near = dlg.model.tile( GX + 95, GY - 5, 10, 10, 1 );
      const out = new Uint32Array( 100 );
      const Cast = key =>
      {
         dlg.model.renderARGB( near, "After", out, { slider: 12, channel: -1, balance: key, colours: 1 } );
         const p = [ 0, 0, 0 ];
         for ( const v of out )
            [ 16, 8, 0 ].forEach( ( s, k ) => p[k] += ((v >>> s) & 255)/100 );
         return p;
      };
      const star = Cast( "star" );
      const linked = Cast( "linked" );
      const note = [ star, Cast( "apart" ), linked ].map( p => p.map( v => v.toFixed( 0 ) ).join( "/" ) ).join( ", " );
      Assert( star[1] > 20 && star[1] < 250 && Math.max( ...star ) - Math.min( ...star ) < 0.04*star[1] + 1 && linked[0] < 0.95*linked[1], note );
      return note;
   } );
   Check( "the picture of the window: before, after, change; at the smallest size", () =>
   {
      dlg.show();
      CoreApplication.processEvents();
      dlg.showStar();
      const files = [];
      for ( const v of MLR_GLOW_VIEWS )
      {
         dlg.setViewName( v );
         CoreApplication.processEvents();
         files.push( Shot( dlg, "glow-" + v ) );
      }
      dlg.setViewName( "After" );
      dlg.resize( 100, 100 );
      CoreApplication.processEvents();
      files.push( Shot( dlg, "glow-smallest" ) );
      dlg.hide();
      return files.join( ", " ) + "; " + dlg.width + " x " + dlg.height;
   } );
   Check( "Help and the documentation icon (D408): the installed page (told so here: the real one halts the script), without it or while something runs the page of the window itself, whole, in a window that lets the script go on", () =>
   {
      const here = File.exists( CoreApplication.docDirPath + "/scripts/MLRFixStarGlow/MLRFixStarGlow.html" );
      Assert( dlg.guideInstalled() === here, "guideInstalled(): " + dlg.guideInstalled() );
      Assert( dlg.pageButton.icon.width > 0 && dlg.helpButton.text === "Help" && dlg.pageButton.toolTip === dlg.helpButton.toolTip, "the buttons" );
      let browsed = 0;
      dlg.guideInstalled = () => true;
      dlg.browseGuide = () => { ++browsed; return true; };
      dlg.pageButton.onClick();
      dlg.helpButton.onClick();
      Assert( browsed === 2 && dlg.help === null, "the installed page: " + browsed );
      dlg.busy = true;
      dlg.helpButton.onClick();
      dlg.busy = false;
      Assert( browsed === 2 && dlg.help !== null && dlg.help.visible, "while something runs" );
      dlg.help.cancel();
      dlg.guideInstalled = () => false;
      dlg.pageButton.onClick();
      Assert( browsed === 2 && dlg.help.visible, "without the page" );
      const T = new ElapsedTime;
      while ( T.value < 10 && !dlg.help.loaded )
         CoreApplication.processEvents();
      Assert( dlg.help.loaded, "the page did not load" );
      let text = null;
      dlg.help.web.onScriptResultAvailable = v => { text = String( v ); };
      dlg.help.web.evaluateScript( "JSON.stringify( [ document.querySelectorAll( 'h2' ).length, document.querySelectorAll( 'h3' ).length, document.querySelectorAll( 'td' ).length, document.body.innerText.length ] )" );
      while ( T.value < 20 && text === null )
         CoreApplication.processEvents();
      Shot( dlg.help, "glow-help" );
      const title = dlg.help.windowTitle;
      dlg.help.cancel();
      const n = JSON.parse( text );
      Assert( n[0] === 3 && n[1] === 6 && n[2] === 20 && n[3] > 5000, "the page: " + text );
      return title + ": " + text + "; this PixInsight has " + (here ? "the page" : "no page");
   } );
   Check( "a value: amount and fade draw again without measuring, reach measures; Reset puts them back", () =>
   {
      const row = dlg.row();
      const first = row.glow;
      for ( const [ key, value ] of [ [ "amount", 0.5 ], [ "fade", 0.3 ], [ "green", 0.4 ], [ "nebula", 0.2 ], [ "edge", 0.7 ], [ "follow", "blue" ], [ "band", false ] ] )
      {
         dlg.setValue( key, value );
         Assert( row.glow === first && row.settings[key] === value, key + " " + JSON.stringify( row.settings ) );
      }
      dlg.setValue( "reach", 380 );
      dlg.settle();
      Assert( row.glow !== null && row.glow !== first && Math.abs( row.glow.reach - 380 ) < 1, "reach " + ((row.glow !== null) ? row.glow.reach : row.fault) );
      Assert( !dlg.reachAuto.checked, "Auto still ticked" );
      dlg.resetValues();
      Assert( row.settings.reach === null && row.settings.amount === 1 && row.settings.fade === 0 && row.settings.nebula === 1 && row.settings.edge === MLR_GLOW_EDGE && row.settings.follow === "auto" && row.settings.band && Math.abs( row.glow.reach - first.reach ) < 1, JSON.stringify( row.settings ) );
   } );
   Check( "Disable and Enable; a second star by a click; a click on a star selects it", () =>
   {
      const n = dlg.session.rows.length;
      dlg.toggleStar();
      Assert( dlg.session.items().length === 0 && !dlg.applyButton.enabled && dlg.row().used === false, "still used" );
      dlg.toggleStar();
      Assert( dlg.session.items().length === 1 && dlg.applyButton.enabled, "not used again" );
      dlg.setAdding( true );
      dlg.previewClick( GX + 3, GY - 4 );
      Assert( dlg.session.rows.length === n && dlg.shown === "S1", "the same star twice" );
      dlg.setAdding( true );
      dlg.previewClick( 200, 200 );
      const added = dlg.row();
      Assert( dlg.session.rows.length === n + 1 && added.from === "click", dlg.session.rows.length + " " + added.id );
      const note = added.id + ": " + ((added.glow !== null) ? "measured" : "not measured: " + added.fault);
      added.used = false;
      dlg.previewClick( GX, GY );
      Assert( dlg.shown === "S1", dlg.shown );
      dlg.refresh();
      return note;
   } );
   let made = null;
   Check( "Apply writes a new image: what the view After shows; the source stays; the solution, the note and the parameters", () =>
   {
      const before = [ 0, 1, 2 ].map( c => Mean( view, c, GX + 180, GY ) );
      made = dlg.apply();
      Assert( made !== null && made.id === view.id + "_glow" && made.changed > 1000, JSON.stringify( made && [ made.id, made.changed ] ) );
      const out = made.window.mainView;
      Assert( out.hasProperty( "MLR:Glow" ), "no note" );
      Assert( [ 0, 1, 2 ].every( c => Mean( view, c, GX + 180, GY ) === before[c] ), "the source changed" );
      const T = dlg.model.tile( GX + 170, GY - 10, 21, 21, 1 );
      const A = dlg.model.planes( T, "After" );
      const got = new Float32Array( 441 );
      let worst = 0;
      for ( let c = 0; c < 3; ++c )
      {
         out.image.getSamples( got, new Rect( GX + 170, GY - 10, GX + 191, GY + 11 ), c );
         for ( let q = 0; q < 441; ++q )
            worst = Math.max( worst, Math.abs( got[q] - A[c][q] ) );
      }
      Assert( worst < 1e-7, "differs from the preview by " + worst );
      const saved = MLRGlowImportParameters();
      Assert( saved !== null && saved.length === 1 && Math.abs( saved[0].x - dlg.session.rows[0].x ) < 0.01, JSON.stringify( saved ) );
      return made.id + ", " + made.changed + " pixels";
   } );
   Check( "the glow is even: green against red and blue between the hole and the edge, as inside the hole", () =>
   {
      const Ratio = ( v, dx ) =>
      {
         // over the sky far out, of the same slope
         const q = [ 0, 1, 2 ].map( c => Mean( v, c, GX + dx, GY ) - (Mean( v, c, GX + dx, 40 ) + Mean( v, c, GX + dx, GH - 40 ))/2 );
         return [ q[0]/q[1], q[2]/q[1] ];
      };
      const b = Ratio( view, 200 );
      const a = Ratio( made.window.mainView, 200 );
      const note = "R/G " + b[0].toFixed( 2 ) + " to " + a[0].toFixed( 2 ) + " (0.70), B/G " + b[1].toFixed( 2 ) + " to " + a[1].toFixed( 2 ) + " (1.05)";
      Assert( Math.abs( a[0] - 0.7 ) < 0.05 && Math.abs( a[1] - 1.05 ) < 0.07, note );
      return note;
   } );
   Check( "an icon: its parameters on the same image without the window give the same pixels, in place, as one step", () =>
   {
      const w = NewWindow( "g1_copy", [ 0, 1, 2 ].map( c => Plane( c ) ) );
      const r = MLRGlowRunHeadless( w.mainView, true );
      Assert( r !== null && r.id === "g1_copy", JSON.stringify( r && r.id ) );
      const a = Mean( w.mainView, 1, GX + 200, GY );
      const b = Mean( made.window.mainView, 1, GX + 200, GY );
      w.forceClose();
      Assert( Math.abs( a - b ) < 2e-6, a + " " + b );
   } );
   Check( "Cancel while it measures: the window stays usable, and Enable measures the star", () =>
   {
      const d = new MLRGlowDialog( view, { auto: false, show: false } );
      const run = d.m_Run;
      d.m_Run = ( a, b, fn, c ) => run.call( d, a, b, () =>
      {
         d.cancelRequested = true;
         return fn();
      }, c );
      Assert( d.start() === false && d.model !== null, "went on" );
      d.m_Run = run;
      if ( d.row() !== null )
      {
         d.toggleStar();
         Assert( d.session.items().length === 1, d.statusLabel.text );
      }
      const note = d.session.rows.length + " stars listed";
      d.m_Closing();
      return note;
   } );
   Check( "images it cannot use: grey, stretched", () =>
   {
      Assert( (new MLRGlowSession( s.parts[0].mainView )).fault().indexOf( "not a colour image" ) > 0, "grey" );
      const w = NewWindow( "g1_bright", [ 0, 1, 2 ].map( c => Plane( c ).map( v => Math.min( 1, v + 0.3 ) ) ) );
      const f = (new MLRGlowSession( w.mainView )).fault();
      w.forceClose();
      Assert( f.indexOf( "stretched" ) > 0, "stretched: " + f );
   } );
   dlg.m_Closing();
   Close( [ s.colour, made ? made.window : ImageWindow.windowById( "none" ) ].concat( s.parts ) );
}

/*
 * One's own colour image: the window's pictures and what it says.
 */
function Own( file )
{
   Check( "one's own image", () =>
   {
      const w = ImageWindow.open( file )[0];
      const T = new ElapsedTime;
      const dlg = new MLRGlowDialog( w.mainView, { auto: false, show: false } );
      dlg.start();
      const seconds = T.value;
      dlg.resize( 1500, 1000 );
      dlg.show();
      CoreApplication.processEvents();
      dlg.showStar();
      const shots = [];
      for ( const [ colours, tag ] of [ [ false, "" ], [ true, "-strong" ] ] )
      {
         dlg.coloursCheck.checked = colours;
         dlg.preview.display.colours = colours ? MLR_GLOW_COLOURS : 1;
         for ( const v of MLR_GLOW_VIEWS )
         {
            dlg.setViewName( v );
            CoreApplication.processEvents();
            shots.push( Shot( dlg, "own-" + v + tag ) );
         }
      }
      dlg.hide();
      for ( const r of dlg.session.rows )
         Emit( "INFO " + r.id + " (" + r.x.toFixed( 1 ) + ", " + r.y.toFixed( 1 ) + ") " + (r.used ? "used" : "not used") + ", " + r.from );
      for ( const r of dlg.session.rows )
         if ( r.used && r.glow !== null )
            for ( const l of MLRGlowDetails( r.id, r.glow ) )
               Emit( "INFO    " + l );
      dlg.m_Closing();
      w.forceClose();
      return seconds.toFixed( 1 ) + " s; how: " + dlg.session.how + "; " + shots.length + " pictures";
   } );
}

function main_()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   s_OutDir = Runtime.jsArguments[0].replace( /\\/g, "/" ).replace( /\/[^\/]*$/, "" );
   let own = "";
   for ( const a of Runtime.jsArguments.slice( 2 ) )
      if ( a.startsWith( "file=" ) )
         own = a.slice( 5 );
      else if ( a.startsWith( "logs=" ) )
         MLR_RUNLOG_FOLDER = a.slice( 5 );
   if ( own.length > 0 )
      Own( own );
   else
      Synthetic();
   MLRGlowTestClear();
   Emit( "DONE" );
}

function MLRGlowTestClear()
{
   try
   {
      Settings.remove( MLRPersistenceKey( "Glow/State" ) );
   }
   catch ( x )
   {
   }
}

main_();
