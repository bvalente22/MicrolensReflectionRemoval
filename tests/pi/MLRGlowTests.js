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
   Check( "photometry (D440 to D442): no astrometric solution here, so the glow's own colour is taken, and the window says why", () =>
   {
      const row = dlg.row();
      Assert( row.photo !== null && !row.photo.ok && row.photo.reason === "this image has no astrometric solution", JSON.stringify( row.photo ) );
      Assert( dlg.colourLine.text.indexOf( "Photometric star colour not used: this image has no astrometric solution. Star colour from the glow" ) === 0, dlg.colourLine.text );
      Assert( dlg.colourLine.styleSheet === MLR_GLOW_NOT_SO_STYLE && !dlg.controls.photometry.control.enabled && dlg.starColourCombo.enabled, "the controls" );
      Assert( dlg.starTree.child( 0 ).text( 4 ) === "glow" && dlg.statusLabel.text.indexOf( "not by photometry: this image has no" ) > 0, dlg.statusLabel.text );
      const has = [ "DataRelease_4_SP", "DataRelease_4", "DataRelease_3_SP", "DataRelease_3" ].map( n => (new MLRGaiaCatalogue).has( n ) );
      Assert( has.every( v => typeof v === "boolean" ) && !(new MLRGaiaCatalogue).has( "DataRelease_99" ), has.join( " " ) );
      return "databases set up here: " + has.join( " " );
   } );
   Check( "photometry: a star whose colour is known: the line, the list, the results and the white of the preview are the star's; From the glow and back; asked once", () =>
   {
      const row = dlg.row();
      const photo = { ok: true, reason: "", colour: [ 0.52, 1, 1.4 ], error: 0.04, by: "index", G: 2.69, index: -0.39, release: 4, stars: 128 };
      let asked = 0;
      const own = dlg.session.scale;
      dlg.session.scale = { colourOf: s => { ++asked; Assert( Math.hypot( s.x - GX, s.y - GY ) < 1.5 && s.radius > 8 && s.radius < 30, JSON.stringify( s ) ); return photo; } };
      row.photo = null;
      dlg.setValue( "star", "gaia" );
      Assert( asked === 1 && row.photo === photo, "asked " + asked );
      Assert( dlg.colourLine.text.indexOf( "Photometric star colour, by Gaia DR4 (G 2.7, BP-RP -0.39): red 0.52, green 1, blue 1.40" ) === 0, dlg.colourLine.text );
      Assert( dlg.colourLine.styleSheet === MLR_GLOW_IN_USE_STYLE && dlg.controls.photometry.control.enabled, "the controls" );
      Assert( dlg.starTree.child( 0 ).text( 4 ) === "Gaia" && dlg.statusLabel.text.indexOf( "Photometric star colour (Gaia DR4)." ) > 0, dlg.statusLabel.text );
      Assert( dlg.model.white === photo.colour, "white " + dlg.model.white );
      // the glow's light between two places, from its colour to the star's
      const Colour = () =>
      {
         const [ a, b ] = [ 60, 100 ].map( r => dlg.model.planes( dlg.model.tile( GX - 4, GY - r - 4, 9, 9, 1 ), "After" ).map( p => MLRMedian( p ) ) );
         return [ (a[0] - b[0])/(a[1] - b[1]), (a[2] - b[2])/(a[1] - b[1]) ];
      };
      const gaia = Colour();
      Shot( dlg, "glow-photometry" );
      dlg.setValue( "photometry", 0.5 );
      const half = Colour();
      dlg.setValue( "star", "glow" );
      const glow = Colour();
      Assert( !dlg.controls.photometry.control.enabled && dlg.colourLine.text.indexOf( "Star colour from the glow" ) === 0 && dlg.colourLine.styleSheet === "", dlg.colourLine.text );
      const note = [ glow, half, gaia ].map( c => c.map( v => v.toFixed( 2 ) ).join( "/" ) ).join( ", " );
      Assert( Math.abs( gaia[0] - 0.52 ) < 0.03 && Math.abs( gaia[1] - 1.4 ) < 0.05 && Math.abs( glow[0] - 0.7 ) < 0.03 && Math.abs( half[0] - 0.61 ) < 0.03, note );
      dlg.setValue( "star", "auto" );
      dlg.setValue( "photometry", 1 );
      Assert( asked === 1, "asked again" );
      // an icon keeps it, and does not ask again
      const saved = MLRGlowRowsRead( MLRGlowRowsText( dlg.session.rows ) );
      const other = new MLRGlowSession( view );
      other.scale = { colourOf: () => { throw new Error( "asked for an icon's star" ); } };
      other.find();
      MLRGlowImportRows( other, saved );
      const again = other.rows.find( r => r.used );
      other.measure( again );
      Assert( again.photo.ok && again.photo.colour[2] === 1.4 && MLRGlowReport( again ).starColour.from === "Gaia DR4", JSON.stringify( again.photo ) );
      // the rest of the tests: as without photometry
      dlg.session.scale = own;
      row.photo = null;
      dlg.setValue( "star", "auto" );
      Assert( row.photo.ok === false, "still there" );
      return note;
   } );
   Check( "photometry: the colour of a saturated star from the others of the image and a catalogue (a made-up one, by the calls the real one gets)", () =>
   {
      // black bodies through passbands of its own, 4000 to 8000 K; the star 16000 K
      const N = 685;
      const Body = T => Float32Array.from( { length: N }, ( _, i ) => 1e9/(Math.pow( (336 + i)/500, 4 )*(Math.exp( 14387769/((336 + i)*T) ) - 1)) );
      const Through = flux => { const s = [ [ 596, 700 ], [ 500, 575 ], [ 388, 498 ] ].map( e => flux.reduce( ( v, f, i ) => v + ((336 + i >= e[0] && 336 + i < e[1]) ? f : 0), 0 ) ); return [ 0.7*s[0]/s[1], 1, 1.5*s[2]/s[1] ]; };
      const bands = MLRStarBands( 336, 1, N );
      const planes = [ 0, 1, 2 ].map( c => new Float32Array( GW*GH ).fill( 0.001*(c + 1) ) );
      const stars = [];
      const Put = ( x, y, light, c, s ) =>
      {
         for ( let v = Math.max( 0, Math.round( y ) - 40 ); v <= Math.min( GH - 1, Math.round( y ) + 40 ); ++v )
            for ( let u = Math.max( 0, Math.round( x ) - 40 ); u <= Math.min( GW - 1, Math.round( x ) + 40 ); ++u )
               for ( let k = 0; k < 3; ++k )
                  planes[k][v*GW + u] = Math.min( 1, planes[k][v*GW + u] + light*c[k]*Math.exp( -((u - x)*(u - x) + (v - y)*(v - y))/(2*s*s) ) );
      };
      for ( let j = 0; j < 9; ++j )
         for ( let i = 0; i < 11; ++i )
            if ( Math.hypot( 80 + 100*i - 580, 80 + 100*j - 480 ) > 60 )
            {
               const flux = Body( 4000 + 40*stars.length );
               const light = 0.05 + 0.2*((i*7 + j*3) % 5)/5;
               stars.push( { ra: 80.3 + 100*i, dec: 80.6 + 100*j, G: 20 - 2.5*Math.log10( light*1e5 ), index: 1, colours: MLRStarSpectrumColours( flux, bands ) } );
               Put( 80.3 + 100*i, 80.6 + 100*j, light, Through( flux ), 2.1 );
            }
      Put( 580, 480, 60, Through( Body( 16000 ) ), 3 );
      // two solutions: the first is another field's, 300 px off
      const Solution = d => ( { imageToCelestial: p => new Point( p.x + d, p.y ), celestialToImage: p => new Point( p.x - d, p.y ) } );
      const scale = new MLRStarScale( view, planes, [ 0.98, 0.98, 0.98 ], [ Solution( 337 ), Solution( 0 ) ] );
      const calls = [];
      const star = { ra: 580, dec: 480, G: 5, index: -0.15, colours: MLRStarSpectrumColours( Body( 16000 ), bands ) };
      scale.catalogue = { has: n => n.indexOf( "DataRelease_3" ) === 0, search: ( n, ra, dec, r, low, high ) =>
      {
         calls.push( n );
         return stars.concat( [ star ] ).filter( s => s.G > low && s.G <= high && Math.hypot( s.ra - ra, s.dec - dec ) < 5000 );
      } };
      const p = scale.colourOf( { x: 580, y: 480, radius: 9 } );
      Assert( scale.window === scale.windows[1], "the solution of another field was taken" );
      const truth = Through( Body( 16000 ) );
      Assert( p.ok && p.release === 3 && p.stars >= 90 && p.G === 5, JSON.stringify( p ) );
      const note = p.colour.map( v => v.toFixed( 3 ) ).join( " " ) + " by the " + p.by + ", truly " + truth.map( v => v.toFixed( 3 ) ).join( " " ) + ", error " + p.error.toFixed( 3 );
      Assert( Math.abs( p.colour[0]/truth[0] - 1 ) < 0.05 && Math.abs( p.colour[2]/truth[2] - 1 ) < 0.07, note );
      const n = calls.length;
      scale.colourOf( { x: 580, y: 480, radius: 9 } );
      Assert( calls.length === n + 2, "the field measured twice: " + calls.join( " " ) );
      // a star that is not in the catalogue; a catalogue that cannot be read; none
      star.G = 14;
      Assert( scale.colourOf( { x: 580, y: 480, radius: 9 } ).reason === "Gaia has no entry for this star", "missing" );
      scale.catalogue.search = () => { throw new Error( "disk" ); };
      Assert( scale.colourOf( { x: 580, y: 480, radius: 9 } ).reason === "PixInsight's Gaia database could not be read", "not read" );
      const none = new MLRStarScale( view, planes, [ 1, 1, 1 ], [ Solution( 0 ) ] );
      none.catalogue = { has: () => false };
      Assert( none.colourOf( { x: 580, y: 480, radius: 9 } ).reason.indexOf( "PixInsight has no Gaia database with spectra" ) === 0, "none" );
      return note + "; " + p.stars + " stars";
   } );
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
   Check( "the panel scrolls where the window is small (D454): nothing is squeezed with the details open, the wheel moves it, a section opens and closes without changing the window", () =>
   {
      const S = dlg.panelScroll;
      const was = [ dlg.width, dlg.height ];
      dlg.show();
      dlg.resize( dlg.minWidth, dlg.minHeight );
      dlg.statusLabel.setOpen( true );
      CoreApplication.processEvents();
      const whole = S.naturalHeight();
      const size = [ dlg.width, dlg.height ];
      const kids = Array.from( S.panel.children ).filter( c => c.visible && c.height > 0 ).sort( ( a, b ) => a.position.y - b.position.y );
      for ( let k = 1; k < kids.length; ++k )
         Assert( kids[k].position.y >= kids[k-1].position.y + kids[k-1].height, "row " + k + " lies over the one before" );
      Assert( dlg.statusLabel.position.y >= dlg.preview.position.y + dlg.preview.height, "the status line lies over the preview" );
      Assert( S.maxVerticalScrollPosition === whole - S.viewport.height && S.maxVerticalScrollPosition > 0, "the range " + S.maxVerticalScrollPosition + " of " + whole );
      dlg.panel.onMouseWheel( 5, 5, -120, 0, 0 );
      const rolled = S.verticalScrollPosition;
      Assert( rolled > 0 && dlg.panel.position.y === -rolled, "the wheel: " + rolled );
      S.scrollTo( 1e6 );
      Assert( S.verticalScrollPosition === S.maxVerticalScrollPosition, "the end" );
      const bar = kids.filter( c => typeof c.toggleSection === "function" )[1];
      bar.toggleSection();
      const less = S.naturalHeight();
      bar.toggleSection();
      Assert( less < whole && S.naturalHeight() === whole && dlg.width === size[0] && dlg.height === size[1], "a section closed: " + less + " of " + whole );
      dlg.statusLabel.setOpen( false );
      dlg.resize( was[0], was[1] );
      S.scrollTo( 0 );
      CoreApplication.processEvents();
      dlg.hide();
      return whole + " px in " + S.viewport.height + ", smallest " + size.join( " x " );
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
      Assert( n[0] === 3 && n[1] === 7 && n[2] === 22 && n[3] > 6000, "the page: " + text );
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
   Check( "Report a problem... (D447, D450): the session's own log, an error in a control told by the window, the report on the image as it is", () =>
   {
      const folder = s_OutDir + "/glow-report";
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
         d = new MLRGlowDialog( view, { auto: false, show: false } );
         Assert( d.start(), "not started" );
         d.setValue( "fade", 0.3 );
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
         Shot( window, "glow-report" );
         for ( const t of [ "It is not as I expected.", TITLE + ", version " + VERSION, "helpButton.onClick: Error: broken for the test", "begins: Looking at the glow of the stars", "stars/S1/settings/fade 0 -> 0.3", "Values, channel 2" ] )
            Assert( r.summary.indexOf( t ) >= 0, "not in the summary: " + t + "\n" + r.summary );
         Assert( r.summary.indexOf( ":/" ) < 0 && r.notes.length === 0, "a folder in the summary, or something left out: " + r.notes.join() );
         const names = r.files.map( f => f.name ).filter( n => !/^mlr-/.test( n ) ).join( ", " );
         Assert( names === "summary.txt, log-this-session.jsonl, window.jpg, image-copy.mlr", names );
         d.endRunLog();
         d.m_Closing();
         const lines = File.readTextFile( d.runLog.path ).trim().split( "\n" ).map( l => JSON.parse( l ) );
         const types = lines.map( l => l.e );
         Assert( types[0] === "start" && lines[0].tool === TITLE && lines[0].kind === "glow" && lines[0].controls === undefined && types[types.length - 1] === "end" &&
                 lines[types.length - 1].state !== undefined && types.indexOf( "change" ) > 0 && types.indexOf( "step" ) > 0 && types.indexOf( "said" ) > 0, "the log: " + types.join( " " ) );
         Assert( !lines.some( l => l.e !== "start" && JSON.stringify( l ).indexOf( ":/" ) >= 0 ), "a folder in the log" );
         return names + "; " + (r.bytes/1048576).toFixed( 2 ) + " MB; " + types.join( " " );
      }
      finally
      {
         MLRRunLogSetEnabled( false );
         MLR_RUNLOG_FOLDER = "";
         MLR_REPORT_FOLDER = null;
         if ( d !== null && !d.closed )
            d.m_Closing();
      }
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
      const shots = [ Shot( dlg, "own-window" ) ];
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
            for ( const l of MLRGlowDetails( r.id, r.glow, r.settings, r.photo ) )
               Emit( "INFO    " + l );
      dlg.m_Closing();
      w.forceClose();
      return seconds.toFixed( 1 ) + " s; how: " + dlg.session.how + "; " + shots.length + " pictures";
   } );
}

function main_()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   // (never a log of the tests in the user's folder, which logs= reads)
   MLRRunLogSetEnabled( false );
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
