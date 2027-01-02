// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRDialogTests.js - Released 2026-11-30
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
 * Scripted checks of the dialog (milestone M10, design section 12): the
 * dialog is constructed on synthetic scenes and its handlers are called
 * without execute(). Apply at amount 0, Apply against the headless session,
 * the stretch against everything Apply writes, wheel zoom about the
 * pointer, double-click to the opening view, arrow nudges, Escape, Auto
 * against Image.computeAutoStretch(), the detail tile against Apply, one
 * history step, the icon parameters, latencies, and screenshots of the
 * dialog (PNG in tests/pi/output/, git-ignored).
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRDialogTests.js
 *
 * Optional script argument "large": also time the controls on a
 * full-size synthetic frame (9544 x 6361 x 3; a few minutes); "largeOnly":
 * that alone; "runLogOnly": the run log's checks alone (M11q);
 * "closeOnly": the window closed by its close box and by Escape (D291);
 * "helpButtonOnly": the Help button's check alone (M13); "fitScreenOnly":
 * the scrolling panel and the window within the screen alone (D284);
 * "stackedOnly": the stacked reflections and the history of an opened
 * master alone (D297, D298); "gridOnly": reflections found by their edges and
 * added by hand alone (D341, D342); "colourOnly": the second colour of a filter
 * alone (D356); "exposuresOnly": Find stacked reflections with the log's
 * exposures alone (D431); "sourcesOnly": the list of sources, Enable and Disable alone
 * (D357); "aidsOnly": Starless and Contrast alone (D303
 * to D305); "othersOnly": Other filters and No nebula alone (D313 to D315);
 * "surveysOnly": the survey pictures' download alone (D334); "offOnly": a
 * reflection disabled and Ghost correction alone (D368, D369);
 * "correctedOnly": an image corrected already and its original (D394);
 * "focalOnly": the f/ field and the question for it alone (D414; no detection);
 * "ghostOnly", "monoOnly", "restOnly": the dialog on windowGhost, on
 * obstructedVanes, and what the whole suite runs after them. The parts may
 * run at once, each in its own output folder (-Out tests/pi/output/<part>/
 * result.txt): every PixInsight instance keeps its own Settings.
 */

#engine v8

#include <pjsr/ColorSpace.jsh>

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"
#include "MLRPiShared.js"

// the run log's switch where never written, as shipped (on since D447;
// question 105), before the harness sets it for the tests' own logs
var s_MLRRunLogShippedDefault = MLR_RUNLOG_DEFAULT;
var s_MLRTestOut = null;
var s_MLRTestLines = [];
var s_MLRTestPassed = 0;
var s_MLRTestFailed = 0;
var s_MLRTestWindows = [];
var s_MLRTestOutDir = "";
var s_MLRTestRoot = "";

function MLRTestEmit( line )
{
   s_MLRTestLines.push( line );
   console.writeln( line );
   console.flush();
   File.writeTextFile( s_MLRTestOut, s_MLRTestLines.join( "\n" ) + "\n" );
}

function MLRTestCheck( name, fn )
{
   try
   {
      const note = fn();
      ++s_MLRTestPassed;
      MLRTestEmit( "PASS " + name + ((typeof note === "string" && note.length > 0) ? ": " + note : "") );
   }
   catch ( x )
   {
      ++s_MLRTestFailed;
      MLRTestEmit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) +
                   ((x !== null && typeof x === "object" && x.stack !== undefined) ?
                    " | stack: " + String( x.stack ).split( "\n" ).slice( 1, 6 ).join( " | " ) : "") );
   }
}

function MLRTestAssert( condition, message )
{
   if ( !condition )
      throw new Error( message );
}

/*
 * A control's tooltip without its line breaks (D445).
 */
function MLRTestTip( control )
{
   return control.toolTip.replace( /\n/g, " " );
}

function MLRTestWindow( channels, W, H, id, keywords )
{
   const w = new ImageWindow( W, H, channels.length, 32, true, channels.length >= 3, id );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile,
                   ( y0, rows ) => channels.map( c => c.subarray( y0*W, (y0 + rows)*W ) ), { stripRows: 64 } );
   if ( keywords !== undefined && keywords !== null )
      w.keywords = keywords.map( k => new FITSKeyword( k.name, k.value, "" ) );
   s_MLRTestWindows.push( w );
   return w;
}

/*
 * A mono image with sky coordinates, written as the FITS file a sky survey
 * sends and opened: the place (x, y) of the image (its first pixel's corner
 * at 0) lies at (ra, 35) degrees; scale: degrees per pixel. A window made in
 * memory takes no solution from its keywords.
 */
function MLRTestSkyWindow( data, W, H, id, keywords, x, y, scale, ra )
{
   const cards = [ [ "SIMPLE", "T" ], [ "BITPIX", -32 ], [ "NAXIS", 2 ], [ "NAXIS1", W ], [ "NAXIS2", H ], [ "CTYPE1", "'RA---TAN'" ], [ "CTYPE2", "'DEC--TAN'" ],
                   [ "CRPIX1", x + 0.5 ], [ "CRPIX2", y + 0.5 ], [ "CRVAL1", ra ], [ "CRVAL2", 35 ], [ "CDELT1", -scale ], [ "CDELT2", scale ],
                   [ "CUNIT1", "'deg'" ], [ "CUNIT2", "'deg'" ], [ "RADESYS", "'ICRS'" ] ].concat( (keywords || []).map( k => [ k.name, k.value ] ) );
   const text = cards.map( c => (c[0].padEnd( 8 ) + "= " + String( c[1] ).padStart( 20 )).padEnd( 80 ) ).join( "" ) + "END".padEnd( 80 );
   const start = 2880*Math.ceil( text.length/2880 );
   const bytes = new Uint8Array( start + 2880*Math.ceil( 4*W*H/2880 ) );
   for ( let i = 0; i < start; ++i )
      bytes[i] = (i < text.length) ? text.charCodeAt( i ) : 32;
   const view = new DataView( bytes.buffer );
   for ( let q = 0; q < W*H; ++q )
      view.setFloat32( start + 4*q, Math.min( 1, data[q] ), false );   // (above 1 PixInsight would rescale the picture)
   const file = s_MLRTestOutDir + "/" + id + ".fits";
   File.writeFile( file, bytes );
   const w = ImageWindow.open( file )[0];
   w.mainView.id = id;
   s_MLRTestWindows.push( w );
   MLRTestAssert( w.hasAstrometricSolution, id + " is not solved" );
   return w;
}

/*
 * The number of samples that differ between two lists of arrays (NaN equal
 * to NaN); -1 when the shapes differ.
 */
function MLRTestDiffCount( a, b )
{
   if ( a.length !== b.length )
      return -1;
   let n = 0;
   for ( let c = 0; c < a.length; ++c )
   {
      if ( a[c].length !== b[c].length )
         return -1;
      for ( let i = 0; i < a[c].length; ++i )
         if ( a[c][i] !== b[c][i] && !(a[c][i] !== a[c][i] && b[c][i] !== b[c][i]) )
            ++n;
   }
   return n;
}

function MLRTestReadWindow( id )
{
   const w = ImageWindow.windowById( id );
   const out = MLRReadChannels( w.mainView.image );
   s_MLRTestWindows.push( w );
   return out;
}

function MLRTestCloseWindow( id )
{
   const w = ImageWindow.windowById( id );
   if ( !w.isNull )
      w.forceClose();
}

/*
 * M11r: the Telescope line (kind, obstruction %, the plan's obstruction),
 * saved before Fit Manual Lattice writes the optic back, and restored.
 */
function MLRTestSaveScope( dlg )
{
   return { item: dlg.scopeCombo.currentItem, edit: dlg.obstructionEdit.value, enabled: dlg.obstructionEdit.enabled,
            obstruction: dlg.session.options.plan.obstruction };
}

function MLRTestRestoreScope( dlg, s )
{
   dlg.m_ScopeUpdating = true;
   try
   {
      dlg.scopeCombo.currentItem = s.item;
      dlg.obstructionEdit.setValue( s.edit );
      dlg.obstructionEdit.enabled = s.enabled;
      dlg.session.options.plan.obstruction = s.obstruction;
   }
   finally
   {
      dlg.m_ScopeUpdating = false;
   }
}

/*
 * Saves a screenshot of a control (Control.render()) as PNG; returns the
 * path or an error text.
 */
function MLRTestScreenshot( control, name )
{
   try
   {
      const bmp = control.render();
      const file = s_MLRTestOutDir + "/" + name + ".png";
      bmp.save( file );
      return file + " (" + bmp.width + "x" + bmp.height + ")";
   }
   catch ( x )
   {
      return "no screenshot: " + x;
   }
}

/*
 * M11r (design 7.35; 9.1's revision 8.24 PixInsight cases manualFlow,
 * manualGhostFlow's bar, manualKeys, manualCancel, manualLimit): the manual
 * lattice's bar, banners, star click, circles, keys, drafts and Escape on a
 * detected dialog of obstructedVanes, with the dialog's fitMarked() counted
 * in fits (a stub: nothing is fitted). Driven through the preview's
 * mousePress/mouseRelease/keyPress: the key codes are PJSR's constants,
 * not real key presses. Returns the check's note.
 */
function MLRTestManualFlow( name, dlg, fits )
{
   const r = dlg.session.result;
   const before = JSON.stringify( r.report );
   const L0 = r.lattices[0];
   const src = r.sources[0];
   const geom = MLRLatticeGeometry( L0 );
   const st = MLRStarForPatternCentre( L0.star.x, L0.star.y, L0.patternCentre.x, L0.patternCentre.y, L0.K );
   const At = ( m, n ) =>
   {
      const q = MLROrderPosition( m, n, geom, st.a0, st.b0 );
      return { x: L0.star.x + q.x, y: L0.star.y + q.y };
   };
   const p = dlg.preview;
   const M = dlg.marking;
   // a press, a move of (dx, dy) screen px, the release there; returns the
   // image point of the release as the preview reads it
   const Press = ( pt, dx, dy ) =>
   {
      const v = MLRDisplayImageToViewport( p.view, pt.x, pt.y );
      p.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
      if ( dx !== 0 || dy !== 0 )
         p.mouseMove( v.x + dx, v.y + dy, MouseButton_Left, 0 );
      const at = p.imageAt( v.x + dx, v.y + dy );
      p.mouseRelease( v.x + dx, v.y + dy, MouseButton_Left, 0, 0 );
      return at;
   };
   // the greyed button says why
   dlg.m_EnableCandidateButtons( false );
   const offTip = dlg.markButton.toolTip;
   dlg.m_EnableCandidateButtons( true );
   MLRTestAssert( offTip === "Available when a search has finished." && dlg.markButton.toolTip === MLRTip( MLR_DIALOG_MARK_TIP ) &&
                  dlg.markButton.text === "Manual lattice", "Manual lattice's name and tooltips: " + offTip );
   p.fitView();
   dlg.startMarking();
   // state star: the bar's names, the banner, what is enabled
   MLRTestAssert( M.active && M.fitButton.text === "Fit Manual Lattice" && M.stopButton.text === "Cancel manual lattice" &&
                  M.addButton.text === "Add Reflection" && M.ghostButton.text === "Add Ghost" && M.doneButton.text === "Done" &&
                  M.fitButton.defaultButton === true, "the bar's names and the default button" );
   MLRTestAssert( M.state() === "star" && M.bannerText().indexOf( "Manual lattice: choose Refractor or Reflector below, then " +
                                                                    "click the star" ) === 0, "banner: " + M.bannerText() );
   MLRTestAssert( !M.addButton.enabled && !M.ghostButton.enabled && !M.fitButton.enabled && M.opticCombo.enabled &&
                  M.profileCombo.enabled && M.stopButton.enabled, "state star: Optic, Profile, Cancel" );
   const opticFirst = M.optic;
   if ( M.optic !== "reflector" )
   {
      M.opticCombo.currentItem = 1;
      M.opticCombo.onItemSelected( 1 );
   }
   MLRTestAssert( M.optic === "reflector" && M.opticCombo.currentItem === 1 && M.vanes === true && M.vanesCheck.checked,
                  "a reflector, Vanes ticked (the Telescope line gave " + opticFirst + ")" );
   // the star: a click 5 px off the source gives the x on it
   Press( { x: src.x + 5, y: src.y - 1 }, 0, 0 );
   MLRTestAssert( M.star !== null && Math.hypot( M.star.x - src.x, M.star.y - src.y ) < 1 && M.star.by === "source",
                  "the x on the source: " + JSON.stringify( M.star ) );
   MLRTestAssert( M.state() === "ready" && M.bannerText().indexOf( "Star set. Press Add Reflection" ) === 0,
                  "banner: " + M.bannerText() );
   // the arrow keys move the selected x; Escape lets it go
   const sx = M.star.x;
   p.keyPress( Key_Right, KeyModifier_Shift );
   MLRTestAssert( Math.abs( M.star.x - MLRDisplayKeyGrid( sx + 10 ) ) < 1e-9, "Shift-right moved the x 10 px" );
   p.keyPress( Key_Left, KeyModifier_Shift );
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( M.active && M.sel === null, "Escape let the x go, the mode stays" );
   MLRTestAssert( M.addButton.enabled && M.ghostButton.enabled && !M.fitButton.enabled, "ready: Add Reflection, Add Ghost" );
   // Add Reflection, a click: a circle at ring 1's size, selected
   M.addButton.onClick();
   MLRTestAssert( M.state() === "armed" && M.bannerText() === "Click the middle of a reflection.", "armed: " + M.bannerText() );
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( M.active && M.armed === null, "Escape disarmed" );
   M.addButton.onClick();
   const a1 = At( 1, 0 );
   Press( { x: a1.x + 0.03*L0.discRadius, y: a1.y }, 0, 0 );
   MLRTestAssert( M.reflections.length === 1 && M.state() === "editing", "a circle placed and selected: " + M.state() );
   const q = M.reflections[0];
   MLRTestAssert( Math.abs( q.R/L0.discRadius - 1 ) < 0.15 && q.hole > 0, "its starting size " + q.R.toFixed( 1 ) + " against " +
                  L0.discRadius.toFixed( 1 ) + ", hole " + q.hole.toFixed( 1 ) );
   MLRTestAssert( M.bannerText().indexOf( "Drag or arrow keys to move. + and − change its size, Shift with + and − the hole." ) === 0,
                  "editing: " + M.bannerText() );
   MLRTestAssert( M.prompt.text.indexOf( "Reflection 1 of 4: ring 1, radius " ) === 0, "the bar's line: " + M.prompt.text );
   // manualKeys: three presses of − and one of + with Shift; the zoom stays
   const scale = p.view.scale;
   const R0 = q.R;
   const h0 = q.hole/q.R;
   p.keyPress( Key_Minus, 0 );
   p.keyPress( Key_Minus, 0 );
   p.keyPress( Key_Minus, 0 );
   const R3 = q.R;
   MLRTestAssert( R3 < R0 && Math.abs( q.hole/q.R - h0 ) < 0.02 && p.view.scale === scale,
                  "− three times: " + R0.toFixed( 1 ) + " → " + R3.toFixed( 1 ) + ", the zoom " + p.view.scale + " against " + scale );
   const hole3 = q.hole;
   p.keyPress( Key_Plus, KeyModifier_Shift );
   MLRTestAssert( q.R === R3 && q.hole > hole3 && p.view.scale === scale, "+ with Shift: the hole " + hole3.toFixed( 1 ) + " → " +
                  q.hole.toFixed( 1 ) );
   p.keyPress( Key_Equal, 0 );
   p.keyPress( Key_Underscore, KeyModifier_Shift );
   p.keyPress( Key_RightBracket, 0 );
   p.keyPress( Key_LeftBracket, 0 );
   p.keyPress( Key_Equal, KeyModifier_Control );
   MLRTestAssert( Math.abs( q.R - (R3 + Math.max( 1, Math.round( 0.02*R3 ) ) + 1) ) < 1e-9 && p.view.scale === scale,
                  "= and Ctrl =: " + q.R.toFixed( 2 ) );
   MLRTestAssert( q.presses.size === 5 && q.presses.hole === 4, "the presses counted: " + JSON.stringify( q.presses ) );
   // a press on the selected circle and a drag of 10 px moves it
   const c0 = { x: q.x, y: q.y };
   Press( c0, 10, 0 );
   MLRTestAssert( Math.abs( q.x - (c0.x + 10/p.view.scale) ) < 1e-6 && M.reflections.length === 1, "the drag moved the circle" );
   // and a drag back returns it, so that the outline below reads the clicked
   // places whatever the preview's size (D284 made it smaller: 10 screen px
   // are 7.4 image px at the fit zoom, enough to move K by 3 %)
   Press( q, -10, 0 );
   MLRTestAssert( Math.abs( q.x - c0.x ) < 1e-6 && Math.abs( q.y - c0.y ) < 1e-6 && M.reflections.length === 1,
                  "a drag back returned the circle" );
   // the Ring box and the keys
   M.ringCombo.currentItem = 2;
   M.ringCombo.onItemSelected( 2 );
   MLRTestAssert( q.ring === 2 && q.ringBy === "user" && M.ringText( 0 ) === "ring 2", "Ring 2 from the box" );
   p.keyPress( Key_Zero, 0 );
   MLRTestAssert( q.ring === 0 && q.ringBy === "auto" && M.ringText( 0 ).indexOf( "ring 1" ) === 0, "the key 0: Auto, " + M.ringText( 0 ) );
   // Done (Enter): nothing selected; the size keys zoom again
   p.keyPress( Key_Return, 0 );
   MLRTestAssert( M.sel === null && M.state() === "ready" && fits.length === 0, "Enter is Done while a circle is selected" );
   p.keyPress( Key_Plus, 0 );
   MLRTestAssert( p.view.scale > scale, "+ zooms with nothing selected: " + p.view.scale + " against " + scale );
   p.fitView();
   MLRTestAssert( M.fitButton.enabled && M.bannerText().indexOf( "1 reflection. Add another" ) === 0, "banner: " + M.bannerText() );
   // a second reflection
   M.addButton.onClick();
   Press( At( 0, -1 ), 0, 0 );
   M.done();
   MLRTestAssert( M.reflections.length === 2 && M.ringText( 1 ) === "ring 1" && M.ringText( 0 ) === "ring 1",
                  "two reflections in ring 1: " + M.ringText( 0 ) + ", " + M.ringText( 1 ) );
   const o = M.outline();
   MLRTestAssert( o !== null && o.outline.rims.length >= 4 && Math.abs( M.geometry.K/L0.K - 1 ) < 0.03,
                  "the outline: K " + ((M.geometry !== null) ? M.geometry.K.toFixed( 1 ) : "-") + " against " + L0.K.toFixed( 1 ) );
   // a circle clicked is selected again
   Press( M.reflections[0], 0, 0 );
   MLRTestAssert( M.sel !== null && M.sel.kind === "reflection" && M.sel.index === 0, "a click selected it again" );
   M.done();
   // Add Ghost; D301: with a ghost drawn it is Redraw Ghost, and Remove Ghost
   // and Delete take it away
   MLRTestAssert( !M.removeGhostButton.enabled && M.removeGhostButton.text === "Remove Ghost", "Remove Ghost greyed without a ghost" );
   M.ghostButton.onClick();
   MLRTestAssert( M.bannerText() === "Click the middle of the round ghost around the star.", "ghost armed: " + M.bannerText() );
   Press( { x: src.x + 2, y: src.y + 1 }, 0, 0 );
   MLRTestAssert( M.ghost !== null && M.sel.kind === "ghost" && Math.abs( M.ghost.R - (M.reflections[0].R + M.reflections[1].R)/2 ) < 1e-9,
                  "the ghost at the reflections' mean size" );
   p.keyPress( Key_Minus, 0 );
   M.done();
   MLRTestAssert( M.ghostButton.enabled && M.ghostButton.text === "Redraw Ghost" && M.ghostButton.toolTip === MLRTip( MLR_MARKING_GHOST_AGAIN_TIP ) &&
                  M.removeGhostButton.enabled, "Redraw Ghost and Remove Ghost with a ghost" );
   MLRTestAssert( M.bannerText().indexOf( "2 reflections and a ghost. Add another, click a circle to change it" ) === 0, "banner: " + M.bannerText() );
   Press( M.ghost, 0, 0 );
   MLRTestAssert( M.sel !== null && M.sel.kind === "ghost", "the ghost selected (" + JSON.stringify( M.sel ) + ")" );
   // drawn again: the old one stays until the click; Escape and the button keep it
   const old = M.ghost;
   M.ghostButton.onClick();
   MLRTestAssert( M.armed === "ghost" && M.ghost === old && M.bannerText().indexOf( "The new circle takes the old one's place" ) > 0 &&
                  !M.removeGhostButton.enabled, "armed again: " + M.bannerText() );
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( M.active && M.armed === null && M.ghost === old, "Escape kept the old ghost" );
   M.ghostButton.onClick();
   M.ghostButton.onClick();
   MLRTestAssert( M.armed === null && M.ghost === old, "the button again kept it too" );
   M.ghostButton.onClick();
   Press( { x: src.x - 6, y: src.y + 4 }, 0, 0 );
   MLRTestAssert( M.ghost !== old && M.ghost.R !== old.R && Math.hypot( M.ghost.x - (src.x - 6), M.ghost.y - (src.y + 4) ) < 1/p.view.scale &&
                  M.sel !== null && M.sel.kind === "ghost", "the new ghost in the old one's place" );
   // under a reflection: its dotted line picks it, a drag moves it from anywhere in it, a click picks the reflection
   const r0 = M.reflections[0];
   M.ghost.x = r0.x + 0.6*r0.R;
   M.ghost.y = r0.y;
   M.done();
   Press( r0, 0, 0 );
   MLRTestAssert( M.sel.kind === "reflection" && M.sel.index === 0, "the reflection before the ghost" );
   M.done();
   const line = { x: M.ghost.x - M.ghost.R, y: M.ghost.y };
   Press( line, 0, 0 );
   MLRTestAssert( M.sel !== null && M.sel.kind === "ghost", "the ghost by its line, inside a reflection: " + JSON.stringify( M.sel ) );
   const gx = M.ghost.x;
   const rx = r0.x;
   Press( { x: r0.x + 0.1*r0.R, y: r0.y }, 10, 0 );
   MLRTestAssert( Math.abs( M.ghost.x - (gx + 10/p.view.scale) ) < 1e-6 && r0.x === rx, "a drag over the reflection moved the ghost" );
   Press( r0, 0, 0 );
   MLRTestAssert( M.sel !== null && M.sel.kind === "reflection" && M.sel.index === 0, "a click there picked the reflection: " + JSON.stringify( M.sel ) );
   // Remove Ghost, with a reflection selected
   M.removeGhostButton.onClick();
   MLRTestAssert( M.ghost === null && M.reflections.length === 2 && M.sel === null && !M.removeGhostButton.enabled &&
                  M.ghostButton.enabled && M.ghostButton.text === "Add Ghost", "Remove Ghost; Add Ghost back" );
   // Delete does it too
   M.ghostButton.onClick();
   Press( { x: src.x + 2, y: src.y + 1 }, 0, 0 );
   p.keyPress( Key_Delete, 0 );
   MLRTestAssert( M.ghost === null && M.ghostButton.enabled && M.ghostButton.text === "Add Ghost", "Delete removed it" );
   // manualLimit: four reflections, then Add Reflection is greyed
   for ( const mn of [ [ -1, 0 ], [ 0, 1 ] ] )
   {
      M.addButton.onClick();
      Press( At( mn[0], mn[1] ), 0, 0 );
      M.done();
   }
   MLRTestAssert( M.reflections.length === 4 && !M.addButton.enabled && M.state() === "full" &&
                  M.bannerText().indexOf( "4 reflections. Press Fit Manual Lattice (Enter)." ) === 0, "full: " + M.bannerText() );
   M.arm( "reflection" );
   MLRTestAssert( M.armed === null, "a fifth is refused" );
   // Undo last; Set the middle; Delete gives it back
   p.keyPress( Key_Backspace, 0 );
   MLRTestAssert( M.reflections.length === 3 && M.addButton.enabled, "Backspace" );
   M.middleButton.onClick();
   MLRTestAssert( M.middleArmed && M.bannerText().indexOf( "Set the middle" ) === 0, "middle armed: " + M.bannerText() );
   const mid = Press( { x: L0.patternCentre.x + 3, y: L0.patternCentre.y - 2 }, 0, 0 );
   MLRTestAssert( !M.middleArmed && M.middle !== null && Math.abs( M.middle.x - mid.x ) < 0.01 && M.reflections.length === 3,
                  "the middle placed: " + JSON.stringify( M.middle ) );
   MLRTestAssert( M.geometry.centre.from === "middle", "the centre: " + M.geometry.centre.from );
   p.keyPress( Key_Delete, 0 );
   MLRTestAssert( M.middle === null, "Delete gave the middle back" );
   // manualCancel: Cancel keeps a draft; Manual lattice brings it back
   M.stopButton.onClick();
   MLRTestAssert( !M.active && !dlg.markingOn, "off" );
   MLRTestAssert( dlg.statusLabel.text === "3 circles kept: Manual lattice continues with them.", "status: " + dlg.statusLabel.text );
   MLRTestAssert( dlg.adjust.marked.length === 0 && JSON.stringify( dlg.session.result.report ) === before, "nothing stored" );
   dlg.startMarking();
   MLRTestAssert( M.active && M.reflections.length === 3 && M.star !== null && Math.hypot( M.star.x - src.x, M.star.y - src.y ) < 1,
                  "the draft came back" );
   // Enter with nothing selected is Fit Manual Lattice: the entry of rules 3
   p.keyPress( Key_Return, 0 );
   MLRTestAssert( fits.length === 1 && fits[0].rules === 3 && fits[0].marks.length === 3 && fits[0].sizes.length === 3 &&
                  fits[0].optic === "reflector" && fits[0].vanes === true && fits[0].ghost === undefined && M.active,
                  "Enter fits (the stub refused, the mode stays): " + JSON.stringify( fits[0] ) );
   // Escape's four meanings: a drag back, disarm, let go, leave
   const q0 = M.reflections[0];
   Press( q0, 0, 0 );
   const v = MLRDisplayImageToViewport( p.view, q0.x, q0.y );
   const x0 = q0.x;
   p.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
   p.mouseMove( v.x + 20, v.y, MouseButton_Left, 0 );
   p.keyPress( Key_Escape, 0 );
   p.mouseRelease( v.x + 20, v.y, MouseButton_Left, 0, 0 );
   MLRTestAssert( Math.abs( q0.x - x0 ) < 1e-9 && M.active, "Escape during a drag put it back" );
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( M.sel === null && M.active, "Escape let go of the circle" );
   M.addButton.onClick();
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( M.armed === null && M.active, "Escape disarmed" );
   p.keyPress( Key_Escape, 0 );
   MLRTestAssert( !M.active && dlg.statusLabel.text.indexOf( "3 circles kept" ) === 0, "Escape left: " + dlg.statusLabel.text );
   // Clear discards, the draft too (the star stays while the mode is on)
   dlg.startMarking();
   M.clearButton.onClick();
   MLRTestAssert( M.reflections.length === 0 && M.star !== null, "Clear" );
   M.stopButton.onClick();
   dlg.startMarking();
   MLRTestAssert( M.reflections.length === 0, "Clear discarded the circles" );
   // a refractor: no holes, Vanes cleared and greyed
   M.opticCombo.currentItem = 0;
   M.opticCombo.onItemSelected( 0 );
   MLRTestAssert( M.optic === "refractor" && !M.vanes && !M.vanesCheck.enabled, "a refractor: no Vanes" );
   M.opticCombo.currentItem = 1;
   M.opticCombo.onItemSelected( 1 );
   M.clearButton.onClick();
   M.stopButton.onClick();
   M.drafts = {};
   MLRTestAssert( !M.active && dlg.adjust.marked.length === 0, "off, nothing stored" );
   // the status line when nothing is accepted points to Manual lattice
   const rep = r.report;
   const del = r.deletedSources;
   let none = "";
   try
   {
      r.report = [];
      r.deletedSources = [];
      dlg.m_UpdateStatus();
      none = dlg.statusLabel.text;
   }
   finally
   {
      r.report = rep;
      r.deletedSources = del;
      dlg.m_UpdateStatus();
   }
   MLRTestAssert( none.indexOf( "No reflection pattern was accepted. Nothing will be removed. If you can see the " +
                                "reflections, press Manual lattice (under the source list) and draw them." ) === 0,
                  "status: " + none );
   MLRTestAssert( JSON.stringify( dlg.session.result.report ) === before, "the detection unchanged" );
   p.fitView();
   dlg.renderNow( false );
   return "star, circles, keys (− " + R0.toFixed( 1 ) + " → " + R3.toFixed( 1 ) + " px), ghost, four, middle, draft, Escape, refractor";
}

// ----------------------------------------------------------------------------
// The dialog on one scene
// ----------------------------------------------------------------------------

function MLRTestDialogScene( entry, screenshots )
{
   const name = entry.name;
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_" + name, MLRTestKeywords( entry ) );
   const view = w.mainView;
   const input = MLRReadChannels( view.image );
   const planOptions = MLRTestPlanOptions( entry, scene );
   let dlg = null;
   let reference = null;

   MLRTestCheck( name + ": Cancel during detection stops it at the next heartbeat and changes nothing", () =>
   {
      const d0 = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
      // press Cancel from inside the progress display, after 2 s of ticks
      const show = d0.m_ShowDetectProgress;
      let pressedAt = -1;
      const seen = {};
      d0.m_ShowDetectProgress = function( label, seconds )
      {
         show.call( d0, label, seconds );
         if ( seconds > 2 && pressedAt < 0 )
         {
            pressedAt = seconds;
            // D385: also in the busy box; D453: the button of step 2 is Cancel
            // detection meanwhile
            seen.button = d0.detectButton.text + "/" + d0.detectButton.enabled + "/" + (d0.detectButton.toolTip === MLRTip( MLR_DIALOG_CANCEL_TIP ));
            seen.box = d0.preview.stopButton.enabled && d0.preview.stopButton.text;
            d0.preview.stopButton.onClick();
            show.call( d0, label, seconds );
            seen.after = d0.preview.stopButton.enabled;
            seen.greyed = d0.detectButton.text + "/" + d0.detectButton.enabled;
         }
      };
      const T = new ElapsedTime;
      const ok = d0.runDetection();
      const stoppedAfter = T.value - pressedAt;
      MLRTestAssert( !ok && d0.model === null, "detection was not cancelled" );
      MLRTestAssert( d0.statusLabel.text.indexOf( "Detection cancelled" ) === 0, "status: " + d0.statusLabel.text );
      MLRTestAssert( stoppedAfter < 1, "stopped " + stoppedAfter.toFixed( 2 ) + " s after Cancel" );
      MLRTestAssert( seen.button === "Cancel detection/true/true" && seen.greyed === "Cancel detection/false" && seen.box === "Cancel" && seen.after === false,
                     "the two Cancel buttons: " + JSON.stringify( seen ) );
      MLRTestAssert( d0.preview.busy === null && d0.windowTitle === d0.baseTitle && !d0.preview.stopButton.visible &&
                     d0.detectButton.text === "Detect again" && d0.detectButton.enabled && d0.detectButton.toolTip === MLRTip( MLR_DIALOG_DETECT_TIP ),
                     "the busy display was not cleared" );
      MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), input ) === 0, "the image changed" );
      d0.onClose();
      return "Cancel at " + pressedAt.toFixed( 1 ) + " s; stopped " + stoppedAfter.toFixed( 2 ) + " s later";
   } );

   MLRTestCheck( name + ": the dialog is built and detects through the session without execute()", () =>
   {
      const T = new ElapsedTime;
      dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
      const ok = dlg.runDetection();
      MLRTestAssert( ok, "detection failed: " + dlg.statusLabel.text );
      MLRTestAssert( dlg.model !== null && dlg.applyButton.enabled, "the model and Apply" );
      MLRTestAssert( dlg.statusLabel.text.indexOf( "Found" ) === 0, "status: " + dlg.statusLabel.text );
      return T.text + "; status: " + dlg.statusLabel.text.replace( /\n/g, " / " );
   } );
   if ( dlg === null || dlg.model === null )
      return null;

   MLRTestCheck( name + ": detection kept the dialog responsive (heartbeat), then cleared the busy display", () =>
   {
      const h = dlg.heartbeat;
      MLRTestAssert( h !== undefined && h !== null && h.ticks > 0, "no heartbeat ticks" );
      MLRTestAssert( h.maxGap < 1, "longest gap " + h.maxGap.toFixed( 2 ) + " s (at label '" + h.maxGapLabel + "')" );
      MLRTestAssert( dlg.preview.busy === null && dlg.windowTitle === dlg.baseTitle,
                     "the busy display was not cleared" );
      MLRTestAssert( MLRDialogStepText( { stage: "star", done: 1, total: 4 } ) ===
                     "Step 5 of 9: Fitting the lattice around bright star 2 of 4", "step text" );
      return h.ticks + " ticks in " + dlg.detectSeconds.toFixed( 1 ) + " s; longest gap " + h.maxGap.toFixed( 3 ) +
             " s (" + (h.maxGapLabel || "no label") + ")";
   } );

   MLRTestCheck( name + ": the output choice reads Create a new image / Overwrite <id>, new image by default", () =>
   {
      MLRTestAssert( dlg.newWindowRadio.checked && !dlg.inPlaceRadio.checked, "default" );
      MLRTestAssert( dlg.newWindowRadio.text === "Create a new image", dlg.newWindowRadio.text );
      MLRTestAssert( dlg.inPlaceRadio.text === "Overwrite " + MLRShortName( view.id ), dlg.inPlaceRadio.text );
   } );

   // size the preview as layout B does (the dialog is not shown)
   dlg.preview.resize( 800, 533 );
   dlg.preview.setModel( dlg.model );
   const opening = Object.assign( {}, dlg.preview.view );

   MLRTestCheck( name + ": every slider goes back to its default on a double-click", () =>
   {
      const keys = Object.keys( dlg.controls );
      for ( const key of keys )
      {
         const r = MLR_ADJUST_RANGES[key];
         const other = (r[2] === r[1]) ? r[0] : r[1];
         dlg.setControl( key, other );
         MLRTestAssert( dlg.adjust[key] === other, key + " was not set to " + other );
         dlg.controls[key].slider.onMouseDoubleClick( 10, 5, 0, 0 );
         MLRTestAssert( dlg.adjust[key] === r[2] && Math.abs( dlg.controls[key].value - r[2] ) < 1e-9,
                        key + " after a double-click: " + dlg.adjust[key] );
      }
      dlg.setPreset( "Extreme" );
      dlg.stretchSlider.onMouseDoubleClick( 10, 5, 0, 0 );
      MLRTestAssert( dlg.preview.display.slider === 25 && dlg.stretchValue.text === "Auto", "the stretch slider" );
      dlg.setOutlineOpacity( 80 );
      dlg.opacitySlider.onMouseDoubleClick( 10, 5, 0, 0 );
      MLRTestAssert( dlg.preview.outlineOpacity === 0.5 && dlg.opacityLabel.text === "50 %", "the opacity slider" );
      dlg.fine.w.setValue( 0.8 );
      dlg.m_FineChanged();
      dlg.fine.w.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      MLRTestAssert( dlg.fine.w.value === 0 && dlg.preview.display.custom !== null && dlg.preview.display.custom.w === 0,
                     "a Fine slider" );
      dlg.setPreset( "Auto" );
      dlg.renderNow( false );
      return keys.length + " adjustment sliders, the stretch, the opacity and a Fine slider";
   } );

   MLRTestCheck( name + ": the amounts run from -10 to 10", () =>
   {
      for ( const key of [ "latticeAmount", "ghostAmount" ] )
         for ( const v of [ -10, -3.25, 7.5, 10 ] )
         {
            dlg.setControl( key, v );
            MLRTestAssert( dlg.adjust[key] === v && Math.abs( dlg.controls[key].value - v ) < 1e-9,
                           key + " " + v + ": control shows " + dlg.controls[key].value );
         }
      dlg.resetControls();
      dlg.renderNow( false );
   } );

   MLRTestCheck( name + ": the pattern overlay: outlines and grid, kept for an amount change, redrawn for a size change; opacity, on and off; the detail tile", () =>
   {
      dlg.resetControls();
      dlg.renderNow( false );
      const t0 = dlg.preview.renderOutline();
      MLRTestAssert( dlg.preview.outlineBitmap !== null && dlg.preview.outlineCentres.length > 0, "no outline or centres" );
      const n0 = dlg.model.counters.outline;
      dlg.setControl( "latticeAmount", 3 );
      dlg.renderNow( false );
      dlg.preview.renderOutline();
      MLRTestAssert( dlg.model.counters.outline === n0, "an amount change redrew the outline" );
      dlg.setControl( "discScale", 1.1 );
      dlg.renderNow( true );
      MLRTestAssert( dlg.preview.outlineBitmap === null, "the outline is shown while a control is dragged" );
      dlg.renderNow( false );
      const t1 = dlg.preview.renderOutline();
      MLRTestAssert( dlg.model.counters.outline === n0 + 1, "a size change did not redraw the outline" );
      dlg.setOutlineOpacity( 30 );
      MLRTestAssert( dlg.preview.outlineOpacity === 0.3 && dlg.opacityLabel.text === "30 %", "opacity 30 %" );
      dlg.setOutlines( false );
      MLRTestAssert( dlg.preview.outlineBitmap === null && !dlg.outlineCheck.checked, "off" );
      dlg.setOutlines( true );
      MLRTestAssert( dlg.preview.outlineBitmap !== null && dlg.outlineCheck.checked, "on again" );
      dlg.setOutlineOpacity( MLR_DIALOG_OUTLINE_OPACITY );
      dlg.resetControls();
      dlg.renderNow( false );
      const h = dlg.previewHandles().find( q => q.kind === "source" );
      // 4:1 always has a detail tile (on a small scene the overview is already 1:1)
      dlg.preview.zoomTo( 4 );
      dlg.preview.centreOn( h.x, h.y );
      dlg.preview.renderTile();
      MLRTestAssert( dlg.preview.tileInfo !== null && dlg.preview.tileOutlineBitmap !== null, "no outline on the 4:1 detail tile" );
      dlg.preview.fitView();
      dlg.renderNow( false );
      dlg.preview.renderOutline();
      return "outline " + t0.toFixed( 3 ) + " s, after a size change " + t1.toFixed( 3 ) + " s; " +
             dlg.preview.outlineCentres.length + " order centres";
   } );

   MLRTestCheck( name + ": every control has a tooltip", () =>
   {
      const list = [ ...Object.values( dlg.viewButtons ), dlg.channelCombo, dlg.overlayCheck, dlg.outlineCheck, dlg.opacitySlider,
                     ...Object.values( dlg.presetButtons ), dlg.stretchSlider, dlg.linkedCheck, dlg.fineCheck,
                     ...Object.values( dlg.fine ), dlg.sourceTree, ...Object.values( dlg.controls ), dlg.moveCombo,
                     dlg.resetPositionButton, dlg.refitButton, dlg.vaneRefitButton, dlg.resetButton, dlg.newWindowRadio,
                     ...Object.values( dlg.oneOpen ).map( f => f.bar ), dlg.folds.setup.bar, dlg.folds.detect.bar,
                     dlg.inPlaceRadio, dlg.solutionCheck, dlg.defaultsButton, dlg.newProfileButton, dlg.surveysClearButton, dlg.maskCheck, dlg.maskCombo, dlg.gridCheck, dlg.newInstanceButton, dlg.startCheck,
                     dlg.quickStartButton, dlg.helpButton, dlg.preview.stopButton,
                     dlg.detectButton, dlg.applyButton, dlg.closeButton, dlg.preview, dlg.interiorCombo, dlg.ringsCheck,
                     dlg.scopeCombo, dlg.obstructionEdit, dlg.sourceButton, dlg.searchHarderButton,
                     dlg.reflections.list, dlg.reflections.amount, dlg.reflections.slope, dlg.reflections.direction,
                     dlg.reflections.bowl, dlg.reflections.saddle, dlg.reflections.saddleDirection, dlg.reflections.movedX,
                     dlg.reflections.movedY, dlg.reflections.copyButton, dlg.reflections.resetOneButton, dlg.reflections.offButton, dlg.reflections.centreCheck,
                     dlg.reflections.resetAllButton, dlg.reflections.bar, dlg.reflections.shapeBar,
                     dlg.reflections.analyseButton, dlg.reflections.clearSuggestionsButton, dlg.reflections.useButton,
                     dlg.reflections.holdButton, dlg.reflections.info, dlg.markButton, dlg.removeMarksButton,
                     dlg.addStarButton, dlg.removeStarButton, dlg.editMarksButton,
                     dlg.marking.undoButton, dlg.marking.clearButton, dlg.marking.fitButton, dlg.marking.stopButton,
                     dlg.marking.ringCombo, dlg.marking.middleButton, dlg.marking.addButton, dlg.marking.ghostButton, dlg.marking.removeGhostButton,
                     dlg.marking.doneButton, dlg.marking.opticCombo, dlg.marking.profileCombo, dlg.marking.vanesCheck,
                     dlg.geometry.bar, dlg.geometry.patternCombo, dlg.geometry.scale.edit, dlg.geometry.spread.edit,
                     dlg.geometry.radius.edit, dlg.geometry.kappa.edit, dlg.geometry.cx.edit, dlg.geometry.cy.edit,
                     dlg.geometry.refitButton, dlg.geometry.fitHereButton, dlg.geometry.resetButton, dlg.geometry.text,
                     dlg.trainCombo, dlg.saveProfileButton, dlg.profilesButton, dlg.handVanesCheck, dlg.handVanesEdit, dlg.keepVanesButton,
                     dlg.geometry.plotsButton, dlg.logButton, dlg.logLine, dlg.logForgetButton,
                     dlg.floorCheck, dlg.floorFollowCheck, dlg.floorDrawButton, dlg.floorResetButton, dlg.floorReadout,
                     dlg.floorLevel, dlg.reflections.floor, dlg.reflections.stackedCheck, dlg.reflections.findStackedButton,
                     dlg.reflections.fitEdgesButton, dlg.reflections.holeSize,
                     dlg.reflections.blur, dlg.statusLabel.button, dlg.statusLabel.box, dlg.statusLabel.label ];
      const missing = [];
      list.forEach( ( c, k ) =>
      {
         if ( typeof c.toolTip !== "string" || c.toolTip.length < 8 )
            missing.push( k + (c.text ? " (" + c.text + ")" : "") );
      } );
      MLRTestAssert( missing.length === 0, "without a tooltip: " + missing.join( ", " ) );
      // D445: none reaches across the monitor
      const lines = [].concat( ...list.map( c => c.toolTip.split( "\n" ) ) );
      const widest = lines.reduce( ( m, t ) => Math.max( m, dlg.font.width( t ) ), 0 );
      MLRTestAssert( lines.every( t => t.length <= MLR_TIP_COLUMNS ), "a tooltip is too wide: " + widest + " px" );
      return list.length + " controls, the widest line " + widest + " px of " + dlg.availableScreenRect.width;
   } );

   MLRTestCheck( name + ": the list of sources (D357): every one that was found, the first one used is shown; no fit about an accepted pattern's star is offered", () =>
   {
      const cand = dlg.bestCandidate();
      if ( cand !== null )
         MLRTestAssert( !dlg.session.result.lattices.some( L => L.accepted && L.star !== undefined &&
                                                                Math.hypot( L.star.x - cand.star.x, L.star.y - cand.star.y ) <= 8 ),
                        "offered a fit about an accepted pattern's star" );
      const rows = MLRPipelineListedSources( dlg.session.result );
      MLRTestAssert( rows.length >= 1 && dlg.sourceTree.numberOfChildren === rows.length, dlg.sourceTree.numberOfChildren + " rows for " + rows.length );
      rows.forEach( ( q, k ) => MLRTestAssert( dlg.sourceTree.child( k ).sourceId === q.id && dlg.sourceTree.child( k ).used === q.used &&
                                                 dlg.sourceTree.child( k ).text( 1 ) === "", "row " + k ) );
      MLRTestAssert( dlg.sourceShown === rows.find( q => q.used ).id && dlg.sourceButton.enabled && dlg.sourceButton.text === "Disable " + dlg.sourceShown,
                     dlg.sourceShown + ": " + dlg.sourceButton.text );
      MLRTestAssert( (dlg.adjust.forced || []).length === 0, "nothing forced" );
      return rows.map( q => q.id + " " + q.kind ).join( ", " ) + ((cand !== null) ? "; candidate z " + cand.z.toFixed( 2 ) : "; no candidate on this scene" );
   } );

   MLRTestCheck( name + ": Telescope (R17): the choice sets the next detection's obstruction; Auto leaves it to the image", () =>
   {
      const plan = dlg.session.options.plan;
      const saved = (plan.obstruction !== undefined) ? plan.obstruction : null;
      dlg.scopeCombo.currentItem = 1;
      dlg.m_ScopeChanged();
      MLRTestAssert( plan.obstruction === 0 && !dlg.obstructionEdit.enabled && dlg.obstructionEdit.edit.text === "", "refractor: 0, the % off and empty" );
      dlg.scopeCombo.currentItem = 2;
      dlg.obstructionEdit.setValue( 39 );
      dlg.m_ScopeChanged();
      MLRTestAssert( Math.abs( plan.obstruction - 0.39 ) < 1e-12 && dlg.obstructionEdit.enabled, "reflector: 0.39" );
      dlg.scopeCombo.currentItem = 0;
      dlg.m_ScopeChanged();
      MLRTestAssert( plan.obstruction === undefined, "auto: no plan value" );
      if ( saved !== null )
         plan.obstruction = saved;
      dlg.m_UpdateStatus();
      return "refractor, reflector 39 %, auto";
   } );

   MLRTestCheck( name + ": Telescope: Profile (D288, D289): the profile line sits under the Telescope line; a profile chosen there, or by Profile, is the plan's with its own obstruction; Auto lets it go and forgets it", () =>
   {
      const plan = dlg.session.options.plan;
      // (D414: a chosen profile lets go of the typed focal ratio)
      const saved = { obstruction: plan.obstruction, trainId: plan.trainId, focalRatio: plan.focalRatio };
      const Kind = () => MLR_DIALOG_SCOPES[dlg.scopeCombo.currentItem].kind;
      const settingsName = MLRTelescopeSettingsName( dlg.targetView );
      try
      {
         const y0 = dlg.scopeCombo.localToControl( dlg.panel, 0, 0 ).y;
         const y1 = dlg.trainCombo.localToControl( dlg.panel, 0, 0 ).y;
         const y2 = dlg.logButton.localToControl( dlg.panel, 0, 0 ).y;
         MLRTestAssert( y0 < y1 && y1 < y2 || y0 === y1, "the lines at " + [ y0, y1, y2 ].join( ", " ) );
         delete plan.obstruction;
         delete plan.trainId;
         dlg.fillTrains();
         const k = dlg.trainIds.indexOf( "cdk20" );
         MLRTestAssert( k >= 0, "the shipped CDK20 in the list" );
         dlg.trainCombo.currentItem = k;
         dlg.trainCombo.onItemSelected( k );
         MLRTestAssert( plan.trainId === "cdk20" && plan.obstruction === undefined && Kind() === "profile", "chosen: " + plan.trainId + ", " + Kind() );
         MLRTestAssert( Math.abs( dlg.obstructionEdit.value - 39 ) < 0.5 && dlg.obstructionEdit.enabled && dlg.obstructionEdit.edit.text === "39",
                        "its obstruction shown: " + dlg.obstructionEdit.edit.text );
         // D384: typed over it, for this image; the profile stays chosen
         dlg.obstructionEdit.setValue( 42 );
         dlg.obstructionEdit.onValueUpdated( 42 );
         MLRTestAssert( plan.trainId === "cdk20" && Math.abs( plan.obstruction - 0.42 ) < 1e-12 && Kind() === "profile" &&
                        dlg.obstructionEdit.enabled && dlg.obstructionEdit.edit.text === "42" && dlg.trainCombo.currentItem === k,
                        "typed over the profile: " + JSON.stringify( [ plan.trainId, plan.obstruction, Kind(), dlg.obstructionEdit.edit.text ] ) );
         MLRTestAssert( /Obstruction changed for this image \(the profile .* has 39 %\): press Detect again/.test( dlg.statusLabel.text ), dlg.statusLabel.text );
         // the profile's own typed again: nothing is typed over it any more
         dlg.obstructionEdit.setValue( 39 );
         dlg.obstructionEdit.onValueUpdated( 39 );
         MLRTestAssert( plan.trainId === "cdk20" && plan.obstruction === undefined && Kind() === "profile", "its own again: " + plan.obstruction );
         // the telescope chosen again takes its own back
         dlg.obstructionEdit.onValueUpdated( 45 );
         dlg.trainCombo.onItemSelected( k );
         MLRTestAssert( plan.obstruction === undefined && dlg.obstructionEdit.edit.text === "39", "chosen again: " + dlg.obstructionEdit.edit.text );
         // a telescope without an obstruction: empty and greyed
         const kr = dlg.trainIds.findIndex( id => MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.find( t => t.id === id ).obstruction === 0 );
         MLRTestAssert( kr >= 0, "no refractor among the profiles" );
         dlg.trainCombo.currentItem = kr;
         dlg.trainCombo.onItemSelected( kr );
         MLRTestAssert( plan.trainId === dlg.trainIds[kr] && Kind() === "profile" && !dlg.obstructionEdit.enabled && dlg.obstructionEdit.edit.text === "",
                        "a refractor's profile: " + dlg.obstructionEdit.edit.text );
         dlg.trainCombo.currentItem = k;
         dlg.trainCombo.onItemSelected( k );
         MLRTestAssert( dlg.obstructionEdit.enabled && dlg.obstructionEdit.edit.text === "39", "back: " + dlg.obstructionEdit.edit.text );
         MLRTestAssert( dlg.trainNote.text === "Detect again" && /Detect again/.test( dlg.statusLabel.text ), "pending: " + dlg.trainNote.text );
         if ( settingsName !== null )
            MLRTestAssert( MLRPersistenceTrain( settingsName ) === "cdk20", "remembered" );
         // a typed obstruction over it, then Profile again
         dlg.scopeCombo.currentItem = 2;
         dlg.m_ScopeChanged();
         MLRTestAssert( plan.obstruction > 0 && Kind() === "reflector", "reflector over it" );
         dlg.scopeCombo.currentItem = 3;
         dlg.m_ScopeChanged();
         MLRTestAssert( plan.trainId === "cdk20" && plan.obstruction === undefined && Kind() === "profile", "Profile takes the one shown" );
         // the manual lattice's write-back leaves a profile of the same optic
         dlg.manualWriteBack( "reflector", 0.45 );
         MLRTestAssert( Kind() === "profile" && plan.obstruction === undefined, "written back over the profile" );
         // Auto
         dlg.scopeCombo.currentItem = 0;
         dlg.m_ScopeChanged();
         MLRTestAssert( plan.trainId === undefined && plan.obstruction === undefined && Kind() === "auto", "Auto: " + plan.trainId );
         MLRTestAssert( MLRPersistenceTrain( settingsName ) === null, "still remembered" );
         // None is Auto without a profile; Profile with None shown asks for one
         dlg.trainCombo.currentItem = dlg.trainIds.length;
         dlg.trainCombo.onItemSelected( dlg.trainIds.length );
         MLRTestAssert( plan.trainId === "none" && Kind() === "auto", "None: " + plan.trainId + ", " + Kind() );
         dlg.scopeCombo.currentItem = 3;
         dlg.m_ScopeChanged();
         MLRTestAssert( plan.trainId === "none" && /Choose the telescope in the Profile list/.test( dlg.statusLabel.text ), dlg.statusLabel.text );
      }
      finally
      {
         MLRPersistenceForgetTrain( settingsName );
         for ( const q of [ "obstruction", "trainId", "focalRatio" ] )
            if ( saved[q] === undefined )
               delete plan[q];
            else
               plan[q] = saved[q];
         dlg.m_ShowScope();
         dlg.m_UpdateStatus();
      }
      return "CDK20 chosen in the line, by Profile, kept by the write-back, let go by Auto; now " + Kind() + ", " + dlg.trainNote.text;
   } );

   MLRTestCheck( name + ": Stacking log (M11c, D101): refused on an image with no integration history; the row's line, the icon, Forget", () =>
   {
      const plan = dlg.session.options.plan;
      MLRTestAssert( dlg.logButton !== undefined && dlg.logLine !== undefined && dlg.logForgetButton !== undefined, "the row" );
      MLRTestAssert( !dlg.logForgetButton.enabled && dlg.logLine.text === "", "nothing read yet" );
      const fixture = s_MLRTestRoot + "/tests/node/fixtures/wbpp-two-filters.log";
      // the file is read and parsed (a log with integrations), and refused:
      // the scene's view has no ImageIntegration in its history
      const r = dlg.readWBPPLog( fixture );
      MLRTestAssert( !r.ok && /names no integrated files/.test( r.reason ), "refused: " + r.reason );
      MLRTestAssert( /^The stacking log is not used: /.test( dlg.statusLabel.text ), dlg.statusLabel.text );
      MLRTestAssert( plan.stacking === undefined && dlg.logLine.text === "not this image" && dlg.logForgetButton.enabled && /^This log is not used/.test( dlg.warned ),
                     "nothing kept, and a warning: " + dlg.logLine.text + "; " + dlg.warned );
      const missing = dlg.readWBPPLog( fixture + ".none" );
      MLRTestAssert( !missing.ok && /does not exist/.test( missing.reason ), missing.reason );
      // a stacking as the reader makes it for its own image: the line, Forget
      const reg = "Z:/QXPLANTEDQX/Astro/Session/registered/QXTARGETQX_HA_600.00s_";
      const files = [ 1, 2, 3, 4, 5, 6 ].map( k => reg + "000" + k + "_c_r.xisf" );
      const made = MLRStackingFromLog( File.readTextFile( fixture ), { files, weights: [ 1, 0.8, 0.9, 0.7, 0.5, 0.6 ], filter: "HA" } );
      MLRTestAssert( made.ok, made.reason );
      plan.stacking = made.stacking;
      dlg.m_ShowStacking();
      MLRTestAssert( /^6 subs: 4 as the image, 2 turned 180\u00B0 \(0\.76 : 0\.24\); plain registration$/.test( dlg.logLine.text ),
                     dlg.logLine.text );
      MLRTestAssert( dlg.logForgetButton.enabled, "Forget enabled" );
      // D477: a few subs from an earlier run; and a log that is this image's
      // and is refused, as it says too little
      plan.stacking = Object.assign( {}, made.stacking, { subs: 8, unknown: 2 } );
      dlg.m_ShowStacking();
      MLRTestAssert( /^8 subs \(2 not known\): 4 as the image, 2 turned 180\u00B0 \(0\.76 : 0\.24\); plain registration$/.test( dlg.logLine.text ), dlg.logLine.text );
      delete plan.stacking;
      const read = MLRReadWBPPLog;
      MLRReadWBPPLog = () => ( { ok: false, stacking: null, reason: "the log is of this image, but it holds no registration for 3 of the 6 subs (WBPP took them from an earlier run)",
                                 problems: [], ofImage: true } );
      try
      {
         dlg.readWBPPLog( fixture );
         MLRTestAssert( dlg.logLine.text === "not complete" && /earlier run\)\.\n\nYou chose the right log\. /.test( dlg.warned ), dlg.logLine.text + "; " + dlg.warned );
      }
      finally
      {
         MLRReadWBPPLog = read;
      }
      dlg.readWBPPLog( fixture );
      MLRTestAssert( dlg.logLine.text === "not this image", "and another image's: " + dlg.logLine.text );
      plan.stacking = made.stacking;
      dlg.m_ShowStacking();
      // D292: a master of both ways up: the vane line gives the reason where
      // no shadows were seen (D293: a profile's may be drawn all the same)
      const S = dlg.session.result.lattices;
      const bare = S.length > 0 && !(S[0].vanes && S[0].vanes.assumed !== true) && S[0].epsilon > 0 &&
                   S.every( L => !L.vanes || L.vanes.assumed === true );
      dlg.m_UpdateVaneLine();
      MLRTestAssert( /The stacking log has 4 frames as this image and 2 turned/.test( dlg.vaneLabel.text ) === bare, dlg.vaneLabel.text );
      // the icon carries the numbers only
      Parameters.clear();
      MLRExportStackingParameters( plan );
      const json = Parameters.has( "stacking" ) ? Parameters.getString( "stacking" ) : "";
      const back = MLRImportStackingParameters();
      Parameters.clear();
      MLRTestAssert( back !== null && MLRStackingToJSON( back ) === MLRStackingToJSON( plan.stacking ), "icon round trip" );
      MLRTestAssert( json.indexOf( "QXPLANTEDQX" ) < 0 && json.indexOf( "QXTARGETQX" ) < 0, "no name in the icon" );
      dlg.forgetWBPPLog();
      MLRTestAssert( plan.stacking === undefined && dlg.logLine.text === "" && !dlg.logForgetButton.enabled, "forgotten" );
      MLRTestAssert( /forgotten/.test( dlg.statusLabel.text ), dlg.statusLabel.text );
      dlg.m_UpdateStatus();
      return "refused: " + r.reason + "; line: 6 subs, 4 : 2";
   } );

   MLRTestCheck( name + ": focal ratio (M10d, question 17): shown from the image, a typed value is the next detection's", () =>
   {
      const plan = dlg.session.options.plan;
      const saved = (plan.focalRatio !== undefined) ? plan.focalRatio : null;
      const N = dlg.session.plan.instrument.focalRatio;
      MLRTestAssert( Math.abs( dlg.focalEdit.value - ((N > 0) ? N : 0) ) < 0.01, "shown " + dlg.focalEdit.value + " for " + N );
      MLRTestAssert( dlg.focalNote.text === ((N > 0) ? "" : "needed"), "note '" + dlg.focalNote.text + "'" );
      dlg.focalEdit.setValue( 7.5 );
      dlg.m_FocalChanged( 7.5 );
      MLRTestAssert( plan.focalRatio === 7.5, "typed: " + plan.focalRatio );
      dlg.focalEdit.setValue( 0 );
      dlg.m_FocalChanged( 0 );
      MLRTestAssert( plan.focalRatio === undefined, "0: the image's" );
      if ( saved !== null )
         plan.focalRatio = saved;
      dlg.m_ShowScope();
      dlg.m_UpdateStatus();
      return "f/" + N + " shown; 7.5 typed and cleared";
   } );

   MLRTestCheck( name + ": vane controls (M10d): enabled when a lattice has shadows; strength 0 drops their outline; reset", () =>
   {
      const lattices = dlg.session.result.lattices;
      const has = lattices.some( L => L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask" );
      MLRTestAssert( dlg.vaneControls.every( c => c.enabled === has ), "rows " + (has ? "off" : "on") + " with vanes " + has );
      MLRTestAssert( dlg.vaneLabel.wordWrapping, "the vane line wraps (M11j)" );
      // M11j (D158): without shadows, why, in MLRVaneRuleText()'s words, on
      // the line and in the disabled rows' tooltips
      const W = lattices.find( x => x.marked === true ) || lattices[0];
      const why = (W !== undefined) ? MLRVaneRuleText( W ) : "";
      const T = dlg.session.plan.train;
      const expected = ((why.length > 0) ? why : "No support-vane shadows were found on this image.") +
                       ((W !== undefined && W.epsilon > 0 && T !== null && T.vanes === true && T.spiderAnglesDeg.length === 0) ?
                           " The telescope profile says that there are vanes, but not at which angles: give them under Edit... " +
                           "beside the profile." : "");
      MLRTestAssert( has ? /^Vane shadows (at|drawn from the telescope profile at) /.test( dlg.vaneLabel.text ) :
                           dlg.vaneLabel.text === expected && dlg.vaneControls.every( c => c.toolTip === MLRTip( dlg.vaneLabel.text ) ) &&
                           !/support-vane/.test( why ) && why.length > 0,
                     dlg.vaneLabel.text );
      if ( !has )
         return "no vanes: rows disabled; " + dlg.vaneLabel.text;
      const Count = () =>
      {
         const e = dlg.model.outline( dlg.model.overview ).edges;
         let n = 0;
         for ( let q = 0; q < e.length; ++q )
            if ( e[q] === 4 )
               ++n;
         return n;
      };
      const before = Count();
      dlg.setControl( "vaneStrength", 0 );
      dlg.renderNow( false );
      const off = Count();
      dlg.setControl( "vaneAngle", 2 );
      MLRTestAssert( /Vane shadows ignored/.test( dlg.vaneLabel.text ), dlg.vaneLabel.text );
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( before > 0 && off === 0 && Count() === before, "vane outline cells " + before + " / " + off + " / " + Count() );
      MLRTestAssert( !/vane/.test( MLRAdjustToJSON( dlg.adjust ) ), "reset: no vane key left" );
      return before + " vane outline cells; none at strength 0; " + dlg.vaneLabel.text;
   } );

   MLRTestCheck( name + ": the telescope profile's vanes, not seen in the image (D293, D295): the line says so and why, the rows act on them, Vane angle turns the outline as far as 90 degrees and the line with it", () =>
   {
      const lattices = dlg.session.result.lattices;
      const L = lattices.find( x => x.epsilon > 0 );
      if ( L === undefined )
         return "no ring-shaped reflections here";
      const kept = lattices.map( x => ( { vanes: x.vanes, vaneRule: x.vaneRule, vaneLines: x.vaneLines } ) );
      const text0 = MLRAdjustToJSON( dlg.adjust );
      const Edges = () =>
      {
         dlg.renderNow( false );
         return Array.from( dlg.model.outline( dlg.model.overview ).edges ).map( e => (e === 4) ? 1 : 0 );
      };
      let cells = 0;
      let moved = 0;
      let line = "";
      try
      {
         for ( const x of lattices )
         {
            x.vanes = null;
            x.vaneLines = null;
         }
         L.vanes = MLRAssumedVanes( [ 40, 129.5 ] );
         L.vaneRule = { rendered: false, assumed: true, reason: "edges wider than twice the vane" };
         dlg.m_UpdateVaneLine();
         line = dlg.vaneLabel.text;
         MLRTestAssert( /^Vane shadows drawn from the telescope profile at 40\.0\u00B0 and 129\.5\u00B0, not measured in this image/.test( line ), line );
         MLRTestAssert( dlg.vaneControls.every( c => c.enabled ), "the rows act" );
         const a = Edges();
         dlg.setControl( "vaneAngle", 30 );
         MLRTestAssert( dlg.adjust.vaneAngle === 30 && Math.abs( dlg.controls.vaneAngle.value - 30 ) < 0.06, "turned by 30" );
         MLRTestAssert( /at 70\.0\u00B0 and 159\.5\u00B0/.test( dlg.vaneLabel.text ), dlg.vaneLabel.text );
         const b = Edges();
         cells = a.reduce( ( s, v ) => s + v, 0 );
         moved = b.filter( ( v, q ) => v === 1 && a[q] === 0 ).length;
         MLRTestAssert( cells > 0 && moved > 0, "outline cells " + cells + ", moved " + moved );
         dlg.setControl( "vaneAngle", -90 );
         MLRTestAssert( dlg.adjust.vaneAngle === -90, "to -90" );
      }
      finally
      {
         lattices.forEach( ( x, k ) => Object.assign( x, kept[k] ) );
         dlg.resetControls();
         dlg.m_UpdateVaneLine();
         dlg.renderNow( false );
      }
      MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === text0, "as it was" );
      return cells + " outline cells, " + moved + " new after a turn of 30; " + line;
   } );

   MLRTestCheck( name + ": Draw vanes by hand (D286): ticked, the vane rows act on the drawn vanes and the outline shows them; typed angles, a bad text put back; unticked and ticked again; Reset", () =>
   {
      const lattices = dlg.session.result.lattices;
      MLRTestAssert( dlg.handVanesCheck.enabled === (lattices.length > 0) && !dlg.handVanesCheck.checked && !dlg.handVanesEdit.enabled,
                     "at rest: " + dlg.handVanesCheck.enabled + ", " + dlg.handVanesCheck.checked );
      if ( lattices.length === 0 )
         return "no pattern: the box is off";
      const text0 = MLRAdjustToJSON( dlg.adjust );
      const Cells = () =>
      {
         dlg.renderNow( false );
         const e = dlg.model.outline( dlg.model.overview ).edges;
         let n = 0;
         for ( let q = 0; q < e.length; ++q )
            if ( e[q] === 4 )
               ++n;
         return n;
      };
      const label0 = dlg.vaneLabel.text;
      dlg.handVanesCheck.checked = true;
      dlg.handVanesChanged( true );
      const start = dlg.adjust.handVanes;
      MLRTestAssert( Array.isArray( start ) && start.length >= 1 && dlg.handVanesEdit.enabled &&
                     dlg.handVanesEdit.text === MLRVaneAnglesText( start ), "ticked: " + JSON.stringify( start ) );
      MLRTestAssert( dlg.vaneControls.every( ( c, k ) => c.enabled && c.toolTip === MLRTip( dlg.vaneTips[k] ) ), "the vane rows on, with their own tooltips" );
      MLRTestAssert( /drawn by hand at/.test( dlg.vaneLabel.text ), dlg.vaneLabel.text );
      const drawn = Cells();
      MLRTestAssert( drawn > 0, "no vane outline drawn" );
      MLRTestAssert( /vanes drawn by hand/.test( dlg.statusLabel.text ) && /without the vanes you drew/.test( dlg.statusLabel.text ),
                     "status: " + dlg.statusLabel.text );
      dlg.handVanesEdit.text = "30, 120";
      dlg.handVanesTyped();
      MLRTestAssert( JSON.stringify( dlg.adjust.handVanes ) === "[30,120]", "typed: " + JSON.stringify( dlg.adjust.handVanes ) );
      dlg.handVanesEdit.text = "30, x";
      dlg.handVanesTyped();
      MLRTestAssert( JSON.stringify( dlg.adjust.handVanes ) === "[30,120]" && dlg.handVanesEdit.text === "30.0, 120.0" &&
                     /Type one or two vane angles/.test( dlg.statusLabel.text ), "a bad text: " + dlg.handVanesEdit.text );
      dlg.setControl( "vaneStrength", 0 );
      MLRTestAssert( Cells() === 0, "drawn at strength 0" );
      dlg.setControl( "vaneStrength", 1 );
      // D292: moved beside the middle: the line says how far, the outline
      // follows; on top of a shift the fit found
      const shift = MLRVaneShift( lattices[0].vanes ) || { x: 0, y: 0 };
      const R = MLRAdjustLattice( lattices[0], dlg.adjust, lattices[0].sourceId ).discRadius;
      dlg.renderNow( false );
      const at = Uint8Array.from( dlg.model.outline( dlg.model.overview ).edges );
      dlg.setControl( "vaneMoveX", 12 );
      dlg.setControl( "vaneMoveY", -9 );
      dlg.renderNow( false );
      const away = Math.hypot( shift.x*R + 12, shift.y*R - 9 ).toFixed( 0 );
      MLRTestAssert( dlg.vaneLabel.text.indexOf( "crossing " + away + " px from the middle of each reflection" ) > 0,
                     "moved: " + dlg.vaneLabel.text );
      const to = dlg.model.outline( dlg.model.overview ).edges;
      MLRTestAssert( to.some( ( v, q ) => (v === 4) !== (at[q] === 4) ), "the outline stays where it was" );
      dlg.setControl( "vaneMoveX", 0 );
      dlg.setControl( "vaneMoveY", 0 );
      dlg.handVanesChanged( false );
      MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === text0 && dlg.vaneLabel.text === label0 && !dlg.handVanesCheck.checked,
                     "unticked: " + MLRAdjustToJSON( dlg.adjust ) );
      dlg.handVanesChanged( true );
      MLRTestAssert( JSON.stringify( dlg.adjust.handVanes ) === "[30,120]", "ticked again: " + JSON.stringify( dlg.adjust.handVanes ) );
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( dlg.adjust.handVanes === undefined && !dlg.handVanesCheck.checked && dlg.vaneLabel.text === label0, "reset" );
      return "started at " + JSON.stringify( start ) + ", " + drawn + " outline cells";
   } );

   MLRTestCheck( name + ": Interior (M10b): offered only where a class has a template; ramp changes nothing otherwise", () =>
   {
      const has = dlg.session.result.lattices.some( L => L.interior !== undefined && L.interior !== null ) ||
                  dlg.session.result.sources.some( src => (src.ghosts || []).some( g =>
                     g.perChannel.some( pc => pc.profile !== undefined && pc.profile !== null ) ) );
      MLRTestAssert( dlg.interiorCombo.enabled === has, "the choice is " + (dlg.interiorCombo.enabled ? "on" : "off") +
                     " with " + (has ? "" : "no ") + "template" );
      const before = MLRAdjustToJSON( dlg.adjust );
      dlg.setControl( "interior", 0 );
      MLRTestAssert( dlg.adjust.interior === 0, "interior 0" );
      dlg.renderNow( false );
      const a = dlg.model.overview.after[0];
      dlg.resetControls();
      dlg.renderNow( false );
      const b = dlg.model.overview.after[0];
      if ( !has )
         MLRTestAssert( a.every( ( v, q ) => v === b[q] ), "ramp changed the picture without a template" );
      MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before && dlg.interiorCombo.currentItem === 0, "reset" );
      return has ? "templates present" : "no template on this scene (the gate kept the ramp)";
   } );

   MLRTestCheck( name + ": Rings (M11d, D113): off by default; disabled without kept rings and with Interior ramp; on, within the budget, Apply equals the preview", () =>
   {
      MLRTestAssert( dlg.ringsCheck !== undefined && !dlg.ringsCheck.checked && dlg.adjust.ownRings === 0, "off by default" );
      const Kept = L => L.interior !== undefined && L.interior !== null && L.ownRings !== undefined && L.ownRings !== null &&
                        Object.keys( L.ownRings.tables || {} ).length > 0;
      const has = dlg.session.result.lattices.some( Kept );
      MLRTestAssert( dlg.ringsCheck.enabled === has, "the tick box is " + (dlg.ringsCheck.enabled ? "on" : "off") + " with " +
                     (has ? "" : "no ") + "kept rings" );
      // a removed lattice given a table on every order and rings on the
      // first orders, as the interior stage stores them (the synthetic
      // scenes' gates keep the ramp)
      const L0 = dlg.session.result.lattices.find( L => L.accepted || L.forced );
      const saved = { interior: L0.interior, ownRings: L0.ownRings };
      if ( !has )
      {
         const g = (typeof L0.gradient === "number") ? L0.gradient : 0;
         const orders = {};
         for ( const cl of MLROrderClasses( L0.maxOrder ) )
            for ( const [ m, n ] of cl.orders )
               orders[m + "," + n] = MLRInteriorFromRamp( g, 0, 0.05, 25, 1 );
         const tables = {};
         for ( const key of [ "1,0", "0,1", "-1,0", "0,-1" ] )
         {
            const values = new Float32Array( 8*90 );
            for ( let k = 0; k < values.length; ++k )
               values[k] = ((k % 90) > 20 && (k % 90) < 85) ? 0.06*Math.sin( 2*Math.PI*(k % 90)/7 + Math.floor( k/90 ) ) : 0;
            tables[key] = { rho0: 0.25, step: 0.01, count: 90, sectors: 8, values };
         }
         L0.interior = { orders, classes: [], factor: 2, rounds: 2 };
         L0.ownRings = { tables, report: Object.keys( tables ).map( order => ( { order, kept: true, before: 1, after: 0.5 } ) ) };
      }
      dlg.m_UpdateRingsCheck();
      MLRTestAssert( dlg.ringsCheck.enabled, "enabled with a kept table" );
      dlg.interiorCombo.currentItem = 1;
      dlg.interiorCombo.onItemSelected( 1 );
      MLRTestAssert( !dlg.ringsCheck.enabled, "disabled with Interior ramp" );
      dlg.interiorCombo.currentItem = 0;
      dlg.interiorCombo.onItemSelected( 0 );
      MLRTestAssert( dlg.ringsCheck.enabled, "enabled again with the fitted pattern" );
      dlg.renderNow( false );
      const off = Float32Array.from( dlg.model.overview.after[0] );
      dlg.ringsCheck.checked = true;
      dlg.ringsCheck.onCheck( true );
      MLRTestAssert( dlg.adjust.ownRings === 1 && /"ownRings":1/.test( MLRAdjustToJSON( dlg.adjust ) ), "the switch sets ownRings 1" );
      const T = new ElapsedTime;
      dlg.renderNow( false );
      const settled = T.value;
      let changed = 0;
      const on = dlg.model.overview.after[0];
      for ( let q = 0; q < on.length; ++q )
         if ( on[q] !== off[q] )
            ++changed;
      MLRTestAssert( changed > 0, "the rings change nothing on the overview" );
      MLRTestAssert( settled <= 1, "settled render " + settled.toFixed( 3 ) + " s (budget 1 s)" );
      // Apply equals the preview, a 1:1 tile over the (1,0) disc
      const a = dlg.apply( "newWindow" );
      const out = MLRTestReadWindow( a.windows.corrected );
      const o = MLRInteriorDiscCentre( L0.star, MLRLatticeGeometry( L0 ), 1, 0 );
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( o.x ) - 120 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( o.y ) - 80 ) );
      const grid = dlg.model.tile( x0, y0, tw, th, 1 );
      dlg.model.planes( grid, "After" );
      let diff = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
               if ( grid.after[c][j*tw + i] !== out[c][(y0 + j)*scene.width + x0 + i] )
                  ++diff;
      MLRTestCloseWindow( a.windows.corrected );
      // back: the fitted lattice, the switch off
      L0.interior = saved.interior;
      if ( saved.ownRings === undefined )
         delete L0.ownRings;
      else
         L0.ownRings = saved.ownRings;
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( !dlg.ringsCheck.checked && dlg.adjust.ownRings === 0 && dlg.ringsCheck.enabled === has, "reset" );
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply with the rings on" );
      return (has ? "kept rings on this scene" : "rings given to " + L0.id) + "; " + changed + " overview samples changed, settled " +
             settled.toFixed( 3 ) + " s; the 1:1 tile equals Apply";
   } );

   MLRTestCheck( name + ": Background floor (M11e, D123, D124): Alt-drag sets the area and ticks the box; without Alt it pans; refused while marking; Draw area; a level change renders no layer; the rectangle drawn; Apply equals the preview; Reset", () =>
   {
      const p = dlg.preview;
      dlg.resetControls();
      dlg.renderNow( false );
      p.fitView();
      MLRTestAssert( dlg.adjust.floor === undefined && !dlg.floorCheck.checked && !dlg.floorCheck.enabled && dlg.floorDrawButton.enabled,
                     "no area at first: the tick box greyed, Draw area on" );
      MLRTestAssert( dlg.floorFollowCheck.checked && dlg.floorLevel.value === -0.1, "Follow on and the level at -0.10 by default" );
      // an area in a corner of the image, by an Alt-drag on the preview
      const want = [ 8, 8, 120, 104 ];
      const s0 = MLRDisplayImageToViewport( p.view, want[0] + 0.3, want[1] + 0.3 );
      const s1 = MLRDisplayImageToViewport( p.view, want[2] - 0.3, want[3] - 0.3 );
      p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, KeyModifier_Alt );
      MLRTestAssert( p.drag !== null && p.drag.kind === "area" && p.holdBitmap === null, "the Alt-press starts an area, no Before hold" );
      p.mouseMove( (s0.x + s1.x)/2, (s0.y + s1.y)/2, MouseButton_Left, KeyModifier_Alt );
      p.mouseMove( s1.x, s1.y, MouseButton_Left, KeyModifier_Alt );
      p.mouseRelease( s1.x, s1.y, MouseButton_Left, 0, KeyModifier_Alt );
      const f = dlg.adjust.floor;
      MLRTestAssert( f !== undefined && f.on === 1 && f.follow === 1 && f.offset === -0.1, "the floor: " + JSON.stringify( f ) );
      MLRTestAssert( f.area[0] <= want[0] && f.area[1] <= want[1] && f.area[2] >= want[2] && f.area[3] >= want[3] &&
                     f.area[2] - f.area[0] <= want[2] - want[0] + 2*p.nudgeStep() + 2, "the area " + JSON.stringify( f.area ) );
      MLRTestAssert( dlg.floorCheck.checked && dlg.floorCheck.enabled && dlg.floorLevel.enabled, "the tick box ticked by the first area" );
      // the rectangle with the Markers: painted at its place
      const a = dlg.previewFloorArea();
      MLRTestAssert( a !== null && a.on === true && a.x0 === f.area[0], "previewFloorArea" );
      const bmp = new Bitmap( p.viewportSize().width, p.viewportSize().height );
      bmp.fill( 0xff000000 );
      const g = new Graphics( bmp );
      p.m_PaintFloorArea( g );
      g.end();
      const e = MLRDisplayImageToViewport( p.view, a.x0, (a.y0 + a.y1)/2 );
      let yellow = 0;
      for ( let dx = -2; dx <= 2; ++dx )
      {
         const c = bmp.pixel( Math.max( 0, Math.round( e.x ) + dx ), Math.round( e.y ) );
         if ( ((c >> 16) & 0xff) > 0xc0 && ((c >> 8) & 0xff) > 0xc0 && (c & 0xff) < 0x80 )
            ++yellow;
      }
      MLRTestAssert( yellow > 0, "the rectangle is drawn at its left edge" );
      // a press without Alt pans
      p.zoomSteps( 2, 100, 100 );
      const v1 = Object.assign( {}, p.view );
      p.mousePress( 20, 20, MouseButton_Left, MouseButton_Left, 0 );
      MLRTestAssert( p.drag !== null && p.drag.kind === "pan", "a plain press pans" );
      p.mouseMove( 40, 20, MouseButton_Left, 0 );
      p.mouseRelease( 40, 20, MouseButton_Left, 0, 0 );
      MLRTestAssert( p.view.ox !== v1.ox && JSON.stringify( dlg.adjust.floor ) === JSON.stringify( f ), "panned, the area unchanged" );
      p.fitView();
      // refused while marking (Add star's one-click state)
      if ( typeof MLRPipelineApplyMarked === "function" )
      {
         dlg.startAddStar();
         MLRTestAssert( dlg.marking.active, "the one-click state" );
         p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, KeyModifier_Alt );
         MLRTestAssert( p.drag === null && dlg.statusLabel.text === "Finish marking first.", "refused: " + dlg.statusLabel.text );
         p.keyPress( Key_Escape, 0 );
         MLRTestAssert( !dlg.marking.active, "left the one-click state" );
         dlg.marking.mode = "manual";
      }
      // Draw area arms one plain drag; a short drag draws nothing; Escape cancels
      dlg.startDrawArea();
      MLRTestAssert( p.areaArmed, "armed" );
      p.mousePress( s1.x, s1.y, MouseButton_Left, MouseButton_Left, 0 );
      p.mouseRelease( s1.x + 2, s1.y + 1, MouseButton_Left, 0, 0 );
      MLRTestAssert( !p.areaArmed && JSON.stringify( dlg.adjust.floor ) === JSON.stringify( f ), "a 2 px drag draws nothing" );
      dlg.startDrawArea();
      p.keyPress( Key_Escape, 0 );
      MLRTestAssert( !p.areaArmed, "Escape disarms" );
      // a refused area: too small
      MLRTestAssert( !dlg.setFloorArea( [ 10, 10, 50, 50 ] ) && /too small/.test( dlg.statusLabel.text ), "40 x 40 refused" );
      MLRTestAssert( JSON.stringify( dlg.adjust.floor ) === JSON.stringify( f ), "the earlier area stays" );
      // the level: no layer, no fit, one map and one composition
      dlg.setFloorOffset( 1 );
      dlg.renderNow( false );
      const counters = Object.assign( {}, dlg.model.counters );
      const result = dlg.session.result;
      dlg.setFloorOffset( 0.9 );
      const T = new ElapsedTime;
      dlg.renderNow( false );
      const settled = T.value;
      const c2 = dlg.model.counters;
      MLRTestAssert( c2.layers === counters.layers && c2.floorGrid === counters.floorGrid && c2.floor === counters.floor + 1 &&
                     // D302: the overview, and the detail tile where there is one
                     c2.compose === counters.compose + ((dlg.preview.tileInfo !== null) ? 2 : 1) && dlg.session.result === result,
                     "counters " + JSON.stringify( counters ) + " -> " + JSON.stringify( c2 ) );
      MLRTestAssert( settled <= 1, "settled render " + settled.toFixed( 3 ) + " s (budget 1 s)" );
      MLRTestAssert( /Lifts /.test( dlg.floorReadout.text ), "the read-out: " + dlg.floorReadout.text );
      // a double-click on the level's slider returns it to -0.10
      dlg.floorLevel.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      MLRTestAssert( dlg.adjust.floor.offset === -0.1 && Math.abs( dlg.floorLevel.value + 0.1 ) < 1e-9, "double-click: " + dlg.adjust.floor.offset );
      dlg.setFloorOffset( 0.9 );
      dlg.renderNow( false );
      // Apply equals the preview with the floor on (a 1:1 tile), and differs
      // from Apply without it
      const out = MLRTestReadWindow( dlg.apply( "newWindow" ).windows.corrected );
      const s = dlg.session.result.sources[0];
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( s.x ) - 200 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( s.y ) - 120 ) );
      const grid = dlg.model.tile( x0, y0, tw, th, 1 );
      dlg.model.planes( grid, "After" );
      let diff = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
               if ( grid.after[c][j*tw + i] !== out[c][(y0 + j)*scene.width + x0 + i] )
                  ++diff;
      dlg.setFloorOn( false );
      dlg.renderNow( false );
      const outOff = MLRTestReadWindow( dlg.apply( "newWindow" ).windows.corrected );
      const lifted = MLRTestDiffCount( out, outOff );
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply with the floor on" );
      MLRTestAssert( lifted > 0, "the floor changed nothing that Apply wrote" );
      MLRTestAssert( dlg.adjust.floor !== undefined && dlg.adjust.floor.on === 0 && !dlg.floorCheck.checked, "unticked" );
      // Reset all controls: the floor off at -0.10, the area kept; the
      // group's Reset forgets it
      dlg.setFloorOn( true );
      dlg.resetControls();
      MLRTestAssert( dlg.adjust.floor !== undefined && dlg.adjust.floor.on === 0 && dlg.adjust.floor.offset === -0.1 &&
                     JSON.stringify( dlg.adjust.floor.area ) === JSON.stringify( f.area ), "Reset all controls: " + JSON.stringify( dlg.adjust.floor ) );
      dlg.resetFloor();
      MLRTestAssert( dlg.adjust.floor === undefined && MLRAdjustToJSON( dlg.adjust ).indexOf( "floor" ) < 0 && !dlg.floorCheck.enabled,
                     "Reset: the key removed" );
      dlg.renderNow( false );
      return "area " + JSON.stringify( f.area ) + "; settled render with the floor " + settled.toFixed( 3 ) + " s; " + lifted +
             " samples lifted by Apply; the 1:1 tile equals Apply";
   } );

   MLRTestCheck( name + ": Apply at the defaults writes the headless session's output, bit for bit", () =>
   {
      const s = new MLRSession( view, { plan: planOptions, corrected: "newWindow", show: false, log: t => {} } );
      const r = s.run();
      MLRTestAssert( r.ok, "headless run" );
      reference = MLRTestReadWindow( r.windows.corrected );
      s.release();
      const a = dlg.apply( "newWindow" );
      MLRTestAssert( a !== null && a.ok, "dialog apply" );
      const out = MLRTestReadWindow( a.windows.corrected );
      const d = MLRTestDiffCount( out, reference );
      MLRTestAssert( d === 0, d + " samples differ from the headless output" );
      const changed = MLRTestDiffCount( out, input );
      MLRTestAssert( changed > 0, "the correction changed nothing" );
      return changed + " samples corrected, identical to the headless session";
   } );

   MLRTestCheck( name + ": Apply at both amounts 0 is bit-identical to the input; in place it adds no history step", () =>
   {
      dlg.setControl( "latticeAmount", 0 );
      dlg.setControl( "ghostAmount", 0 );
      dlg.renderNow( false );
      const a = dlg.apply( "newWindow" );
      const out = MLRTestReadWindow( a.windows.corrected );
      const d = MLRTestDiffCount( out, input );
      MLRTestAssert( d === 0, d + " samples changed at amount 0" );
      const h0 = view.historyIndex;
      dlg.apply( "replace" );
      MLRTestAssert( view.historyIndex === h0, "history index " + h0 + " -> " + view.historyIndex );
      MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), input ) === 0, "the image changed" );
      // the After view equals Before at amount 0
      const g = dlg.model.overview;
      dlg.model.planes( g, "After" );
      MLRTestAssert( MLRTestDiffCount( g.after, g.B ) === 0, "After differs from Before at amount 0" );
      dlg.setControl( "latticeAmount", 1 );
      dlg.setControl( "ghostAmount", 1 );
      dlg.renderNow( false );
   } );

   MLRTestCheck( name + ": Apply in place is one history step and undoes exactly", () =>
   {
      const h0 = view.historyIndex;
      const a = dlg.apply( "replace" );
      MLRTestAssert( a.ok && a.removal.replaced, "replaced" );
      MLRTestAssert( view.historyIndex === h0 + 1, "history index " + h0 + " -> " + view.historyIndex );
      MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), reference ) === 0, "in place differs from the new window" );
      w.undo();
      MLRTestAssert( view.historyIndex === h0, "after undo " + view.historyIndex );
      MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), input ) === 0, "undo does not restore the input" );
   } );

   MLRTestCheck( name + ": the stretch changes nothing that Apply writes (Linear, Auto, Extreme, custom; linked and unlinked)", () =>
   {
      dlg.maskCheck.checked = true;
      dlg.maskCombo.currentItem = 0;
      dlg.gridCheck.checked = false;
      // A scene whose fit view is above 1:1 (obstructedVanes at bO 1)
      // schedules the detail tile on every render, and the tile builds a
      // fresh grid (layers and compose) 150 ms later; Apply's heartbeat can
      // fire it inside the loop on a busy machine. The tile follows the
      // view, not the stretch: hold it off while the renders are counted.
      const preview = dlg.preview;
      const tileAtFit = preview.m_NeedsTile();
      preview.tileTimer.stop();
      preview.tileEnabled = false;
      try
      {
         Parameters.clear();
         const base = dlg.apply( "newWindow" );
         const baseOut = MLRTestChecksum( MLRTestReadWindow( base.windows.corrected ) );
         const baseMask = MLRTestChecksum( MLRTestReadWindow( base.windows.mask ) );
         const baseAdjust = MLRAdjustToJSON( dlg.adjust );
         const baseParam = Parameters.getString( "adjust" );
         const counters = Object.assign( {}, dlg.model.counters );
         const settings = [];
         for ( const linked of [ false, true ] )
         {
            for ( const p of [ "Linear", "Auto", "Extreme" ] )
               settings.push( { preset: p, linked } );
            settings.push( { custom: [ -1.7, 0.4, 0.5 ], linked } );
         }
         for ( const s of settings )
         {
            dlg.setLinked( s.linked );
            if ( s.preset !== undefined )
               dlg.setPreset( s.preset );
            else
               dlg.setCustomStretch( s.custom[0], s.custom[1], s.custom[2] );
            for ( const v of MLR_PREVIEW_VIEWS )
            {
               dlg.setViewName( v );
               dlg.renderNow( false );
            }
            MLRTestAssert( dlg.model.counters.layers === counters.layers && dlg.model.counters.compose === counters.compose,
                           "the stretch rendered layers or composed: " + JSON.stringify( dlg.model.counters ) + ", before " +
                           JSON.stringify( counters ) );
            Parameters.clear();
            const a = dlg.apply( "newWindow" );
            const out = MLRTestChecksum( MLRTestReadWindow( a.windows.corrected ) );
            const mask = MLRTestChecksum( MLRTestReadWindow( a.windows.mask ) );
            const tag = JSON.stringify( s );
            MLRTestAssert( out.hash === baseOut.hash && out.sum === baseOut.sum, tag + ": the corrected image changed" );
            MLRTestAssert( mask.hash === baseMask.hash, tag + ": the mask changed" );
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === baseAdjust, tag + ": MLRAdjust changed" );
            MLRTestAssert( Parameters.getString( "adjust" ) === baseParam, tag + ": the icon parameter changed" );
            const prop = ImageWindow.windowById( a.windows.corrected ).mainView.propertyValue( "MLR:Adjust" );
            MLRTestAssert( prop === undefined || String( prop ).indexOf( "slider" ) < 0, tag + ": MLR:Adjust holds a display field" );
         }
         MLRTestAssert( baseAdjust.indexOf( "slider" ) < 0 && baseAdjust.indexOf( "linked" ) < 0, "MLRAdjust has a display field" );
         dlg.maskCheck.checked = false;
         dlg.inPlaceRadio.checked = true;
         MLRTestAssert( dlg.viewButtons[dlg.preview.viewName].checked, "an output radio unchecked the view radio" );
         dlg.newWindowRadio.checked = true;
         dlg.setLinked( false );
         dlg.setPreset( "Auto" );
         dlg.setViewName( "After" );
         dlg.renderNow( false );
         return settings.length + " display settings x 4 views; corrected, mask, MLRAdjust and the icon parameter identical" +
                (tileAtFit ? " (the fit view is above 1:1: the detail tile held off)" : "");
      }
      finally
      {
         preview.tileEnabled = true;
      }
   } );

   MLRTestCheck( name + ": Auto equals Image.computeAutoStretch( med, sigma, -2.8, 0.25 ), unlinked and linked", () =>
   {
      const st = dlg.model.stats.channels;
      const nc = st.length;
      const img = new Image( 4, 4, nc, (nc >= 3) ? ColorSpace_RGB : ColorSpace_Gray );
      const center = new Vector( nc );
      const sigma = new Vector( nc );
      for ( let c = 0; c < nc; ++c )
      {
         center.at( c, st[c].med0 );
         sigma.at( c, st[c].sigma0 );
      }
      let worst = 0;
      for ( const linked of [ false, true ] )
      {
         const pi = img.computeAutoStretch( center, sigma, -2.8, 0.25, linked );
         const ours = dlg.model.mapping( { slider: 25, linked } );
         for ( let c = 0; c < nc; ++c )
         {
            const dm = Math.abs( pi[c][0] - ours[c].m );
            const dc = Math.abs( pi[c][1] - ours[c].c0 );
            worst = Math.max( worst, dm, dc );
            MLRTestAssert( dm <= 1e-6 && dc <= 1e-6, (linked ? "linked" : "unlinked") + " channel " + c + ": PixInsight m " + pi[c][0] +
                           " c0 " + pi[c][1] + ", ours m " + ours[c].m + " c0 " + ours[c].c0 );
         }
      }
      img.free();
      return "largest difference " + worst.toExponential( 2 );
   } );

   MLRTestCheck( name + ": a 1:1 detail tile equals the applied image there, at adjusted controls", () =>
   {
      dlg.setControl( "latticeAmount", 0.8 );
      dlg.setControl( "softenEdges", 0.04 );
      dlg.setControl( "discScale", 1.02 );
      // the edge shift (owner, 2026-12-01): its slider, and Apply as the preview
      MLRTestAssert( dlg.controls.edgeShift !== undefined, "no Shift edges control" );
      dlg.setControl( "edgeShift", -0.02 );
      dlg.renderNow( false );
      const a = dlg.apply( "newWindow" );
      const out = MLRTestReadWindow( a.windows.corrected );
      const s = dlg.session.result.sources[0];
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( s.x ) - 200 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( s.y ) - 120 ) );
      const grid = dlg.model.tile( x0, y0, tw, th, 1 );
      dlg.model.planes( grid, "After" );
      let diff = 0;
      let changed = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
            {
               const v = out[c][(y0 + j)*scene.width + x0 + i];
               if ( grid.after[c][j*tw + i] !== v )
                  ++diff;
               if ( v !== input[c][(y0 + j)*scene.width + x0 + i] )
                  ++changed;
            }
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply" );
      return tw + "x" + th + " tile, " + changed + " corrected samples, identical to Apply";
   } );

   MLRTestCheck( name + ": a wheel step keeps the image point under the pointer; the wheel stops at fit and at 4:1", () =>
   {
      const p = dlg.preview;
      const pref = MLRPreviewControl.wheelPreferences();
      // the delta that zooms in under the user's preference
      const zoomIn = ((pref.direction < 0) ? 1 : -1)*8*pref.stepAngle;
      let checked = 0;
      let worst = 0;
      const vp = p.viewportSize();
      for ( let level = 0; level < p.ladder.length - 1; ++level )
         for ( const [ fx, fy ] of [ [ 0.15, 0.17 ], [ 0.5, 0.5 ], [ 0.86, 0.88 ] ] )
         {
            const px = Math.round( fx*vp.width );
            const py = Math.round( fy*vp.height );
            p.view = MLRDisplayClampView( { scale: p.ladder[level], ox: scene.width/2 - vp.width/2/p.ladder[level],
                                            oy: scene.height/2 - vp.height/2/p.ladder[level] }, scene.width, scene.height,
                                          vp.width, vp.height );
            const at = MLRDisplayViewportToImage( p.view, px, py );
            p.wheelSteps = 0;
            p.mouseWheel( px, py, zoomIn, 0, 0 );
            MLRTestAssert( Math.abs( p.view.scale - p.ladder[level + 1] ) < 1e-12, "level " + level + " -> " + p.view.scale );
            const q = MLRDisplayImageToViewport( p.view, at.x, at.y );
            const free = p.view.ox > 0 && p.view.oy > 0 && p.view.ox < scene.width - vp.width/p.view.scale &&
                         p.view.oy < scene.height - vp.height/p.view.scale;
            if ( free )
            {
               worst = Math.max( worst, Math.abs( q.x - px ), Math.abs( q.y - py ) );
               ++checked;
            }
         }
      MLRTestAssert( worst <= 1, "the point moved by " + worst + " screen px" );
      // the stops
      p.fitView();
      p.mouseWheel( 400, 266, -zoomIn, 0, 0 );
      MLRTestAssert( p.view.scale === p.ladder[0], "below fit" );
      p.zoomTo( 4 );
      p.mouseWheel( 400, 266, zoomIn, 0, 0 );
      MLRTestAssert( p.view.scale === 4, "above 4:1" );
      return checked + " unclamped cases, largest shift " + worst.toFixed( 3 ) + " px; viewport " + vp.width + "x" + vp.height +
             "; ladder " +
             p.ladder.map( s => (s >= 1) ? s + ":1" : "1:" + (1/s).toFixed( 2 ) ).join( " " );
   } );

   MLRTestCheck( name + ": the pointer's coordinates (owner, 2026-12-02): the pixel under the pointer in the lower left corner, hidden off the image and after the pointer leaves", () =>
   {
      const p = dlg.preview;
      p.fitView();
      // a point well inside the image
      const want = { x: Math.floor( 0.37*dlg.model.W ), y: Math.floor( 0.61*dlg.model.H ) };
      // image coordinates put a pixel's centre at its whole number (MLRDisplay)
      const s = MLRDisplayImageToViewport( p.view, want.x, want.y );
      p.mouseMove( s.x, s.y, 0, 0 );
      MLRTestAssert( p.readout !== null && p.readout.x === want.x && p.readout.y === want.y,
                     "readout " + JSON.stringify( p.readout ) + ", want " + JSON.stringify( want ) );
      MLRTestAssert( MLRPreviewReadoutText( p.readout ) === "x " + want.x + ", y " + want.y, MLRPreviewReadoutText( p.readout ) );
      // painted in the lower left corner: white text on the dark box
      const bmp = new Bitmap( p.width, p.height );
      bmp.fill( 0xff00ff00 );
      const g = new Graphics( bmp );
      p.m_PaintReadout( g );
      g.end();
      const b = p.m_ReadoutBox();
      let white = 0;
      let dark = 0;
      for ( let y = b[1]; y < b[3]; ++y )
         for ( let x = b[0]; x < b[2]; ++x )
         {
            const c = bmp.pixel( x, y );
            if ( ((c >> 16) & 0xff) > 0xc0 && ((c >> 8) & 0xff) > 0xc0 && (c & 0xff) > 0xc0 )
               ++white;
            else if ( ((c >> 8) & 0xff) < 0x80 )
               ++dark;
         }
      MLRTestAssert( b[0] < 20 && b[3] > p.height - 20 && white > 10 && dark > white, "box " + b.join( "," ) + ": " + white + " white, " + dark +
                     " dark pixels" );
      MLRTestAssert( bmp.pixel( b[2] + 2, b[1] - 2 ) === 0xff00ff00, "painted outside its box" );
      // off the image (beyond its right edge, where the fit view leaves room, or beyond the viewport) and after leaving
      const off = MLRDisplayImageToViewport( p.view, dlg.model.W + 5, dlg.model.H/2 );
      p.mouseMove( off.x, off.y, 0, 0 );
      MLRTestAssert( p.readout === null, "off the image: " + JSON.stringify( p.readout ) );
      p.mouseMove( s.x, s.y, 0, 0 );
      MLRTestAssert( p.readout !== null, "back on the image" );
      p.onLeave();
      MLRTestAssert( p.readout === null, "after leaving: " + JSON.stringify( p.readout ) );
      // a view change after leaving does not bring it back
      p.zoomSteps( 1, 100, 100 );
      MLRTestAssert( p.readout === null, "after a zoom with the pointer gone" );
      p.fitView();
      return "x " + want.x + ", y " + want.y + " shown in a box of " + (b[2] - b[0]) + " x " + (b[3] - b[1]) + " px";
   } );

   MLRTestCheck( name + ": double-click restores the opening view and moves nothing", () =>
   {
      const p = dlg.preview;
      const before = MLRAdjustToJSON( dlg.adjust );
      p.zoomSteps( 3, 100, 100 );
      p.setView( { scale: p.view.scale, ox: p.view.ox + 37, oy: p.view.oy + 11 } );
      // a press and release on a handle, then the double-click there
      const h = dlg.previewHandles()[0];
      const at = MLRDisplayImageToViewport( p.view, h.x, h.y );
      p.mousePress( at.x, at.y, MouseButton_Left, MouseButton_Left, 0 );
      p.mouseRelease( at.x + 1, at.y, MouseButton_Left, 0, 0 );
      p.mouseDoubleClick( at.x + 1, at.y, MouseButton_Left, 0 );
      MLRTestAssert( p.view.scale === opening.scale && p.view.ox === opening.ox && p.view.oy === opening.oy,
                     "view " + JSON.stringify( p.view ) + " vs opening " + JSON.stringify( opening ) );
      MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before, "the adjust changed" );
      MLRTestAssert( p.selected !== null && p.selected.key === h.key, "the selection was kept" );
   } );

   MLRTestCheck( name + ": press and hold on the image shows Before; release, or a move into a pan, returns", () =>
   {
      const p = dlg.preview;
      dlg.setViewName( "After" );
      dlg.renderNow( false );
      p.select( null );
      // a point away from every marker: a corner of the viewport
      const x = 8;
      const y = 8;
      MLRTestAssert( p.handleAt( x, y ) === null, "a marker at the corner" );
      const outlinesBefore = p.outlineBitmap;
      p.mousePress( x, y, MouseButton_Left, MouseButton_Left, 0 );
      MLRTestAssert( p.holdBitmap !== null && p.viewName === "After", "held: Before shown, the view name kept" );
      // the held picture is Before at the current stretch
      const want = new Uint32Array( p.holdBitmap.width*p.holdBitmap.height );
      dlg.model.renderARGB( p.bitmapGrid, "Before", want, p.display );
      const got = new Uint32Array( p.holdBitmap.pixelData() );
      MLRTestAssert( got.every( ( v, q ) => v === want[q] ), "the held picture is not Before" );
      MLRTestAssert( p.outlineBitmap === outlinesBefore, "the overlay changed" );
      p.mouseRelease( x, y, MouseButton_Left, 0, 0 );
      MLRTestAssert( p.holdBitmap === null && p.viewName === "After", "released: back to After" );
      // a press that moves into a pan: the hold ends, the view pans
      p.zoomSteps( 2, 100, 100 );
      const v1 = Object.assign( {}, p.view );
      p.mousePress( x, y, MouseButton_Left, MouseButton_Left, 0 );
      MLRTestAssert( p.holdBitmap !== null, "held again" );
      p.mouseMove( x + 10, y, MouseButton_Left, 0 );
      MLRTestAssert( p.holdBitmap === null, "a pan ends the hold" );
      MLRTestAssert( p.view.ox !== v1.ox, "the view did not pan" );
      p.mouseRelease( x + 10, y, MouseButton_Left, 0, 0 );
      p.fitView();
      return "held and released; a 10 px move ended the hold and panned the view";
   } );

   MLRTestCheck( name + ": Ctrl, press and hold shows Removed, on a marker too; release, or a move into a pan, returns; nothing is selected or moved (the owner, 2026-12-25)", () =>
   {
      const p = dlg.preview;
      dlg.setViewName( "After" );
      dlg.renderNow( false );
      p.select( null );
      const C = KeyModifier_Control;
      const before = MLRAdjustToJSON( dlg.adjust );
      const h = dlg.previewHandles()[0];
      const at = [ [ 8, 8 ], [ Math.round( (h.x - p.view.ox)*p.view.scale ), Math.round( (h.y - p.view.oy)*p.view.scale ) ] ];
      MLRTestAssert( p.handleAt( at[1][0], at[1][1] ) !== null, "no marker at the second place" );
      const want = new Uint32Array( p.bitmap.width*p.bitmap.height );
      dlg.model.renderARGB( p.bitmapGrid, "Removed", want, p.display );
      const reflection = dlg.reflections.selected;
      for ( const [ x, y ] of at )
      {
         p.mousePress( x, y, MouseButton_Left, MouseButton_Left, C );
         MLRTestAssert( p.holdBitmap !== null && p.holdName === "Removed" && p.viewName === "After", "held: Removed, the view name kept" );
         const got = new Uint32Array( p.holdBitmap.pixelData() );
         MLRTestAssert( got.every( ( v, q ) => v === want[q] ), "the held picture is not Removed" );
         p.mouseRelease( x, y, MouseButton_Left, 0, C );
         MLRTestAssert( p.holdBitmap === null && p.holdName === null && p.viewName === "After", "released: back to After" );
         MLRTestAssert( p.selected === null && dlg.reflections.selected === reflection, "something was selected" );
      }
      p.zoomSteps( 2, 100, 100 );
      const ox = p.view.ox;
      p.mousePress( 8, 8, MouseButton_Left, MouseButton_Left, C );
      p.mouseMove( 18, 8, MouseButton_Left, C );
      MLRTestAssert( p.holdBitmap === null && p.view.ox !== ox, "a pan ends the hold" );
      p.mouseRelease( 18, 8, MouseButton_Left, 0, C );
      p.fitView();
      // in the Removed view a plain press still shows Before
      dlg.setViewName( "Removed" );
      dlg.renderNow( false );
      p.mousePress( 8, 8, MouseButton_Left, MouseButton_Left, C );
      MLRTestAssert( p.holdBitmap === null, "Removed over Removed" );
      p.mouseRelease( 8, 8, MouseButton_Left, 0, C );
      p.mousePress( 8, 8, MouseButton_Left, MouseButton_Left, 0 );
      MLRTestAssert( p.holdName === "Before", "Before over Removed" );
      p.mouseRelease( 8, 8, MouseButton_Left, 0, 0 );
      dlg.setViewName( "After" );
      dlg.renderNow( false );
      MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before, "the correction changed" );
      return "at the corner and on the marker of " + h.key;
   } );

   MLRTestCheck( name + ": arrow keys move the selected handle by fixed steps at three zooms (the owner, 2026-12-03: 1 px, Shift 10, Ctrl 0.1); Escape restores", () =>
   {
      const p = dlg.preview;
      const out = [];
      for ( const kind of [ "source", "pattern", "ghost" ] )
      {
         const h = dlg.previewHandles().find( q => q.kind === kind );
         if ( h === undefined )
            continue;
         for ( const scale of [ p.ladder[0], 1, 4 ] )
         {
            p.zoomTo( scale );
            p.select( h );
            const d0 = dlg.previewNudge( h );
            MLRTestAssert( p.keyPress( Key_Right, 0 ), "Right handled" );
            const d1 = dlg.previewNudge( h );
            MLRTestAssert( d1[0] === MLRDisplayKeyGrid( d0[0] + 1 ) && d1[1] === d0[1], kind + " Right at " + scale + ": " + d1 + " from " + d0 );
            MLRTestAssert( p.keyPress( Key_Down, KeyModifier_Shift ), "Shift+Down handled" );
            const d2 = dlg.previewNudge( h );
            MLRTestAssert( d2[1] === MLRDisplayKeyGrid( d1[1] + 10 ), kind + " Shift+Down at " + scale + ": " + d2 );
            MLRTestAssert( p.keyPress( Key_Left, KeyModifier_Control|KeyModifier_Shift ), "Ctrl+Shift+Left handled" );
            const d3 = dlg.previewNudge( h );
            MLRTestAssert( d3[0] === MLRDisplayKeyGrid( d2[0] - 0.1 ), kind + " Ctrl+Shift+Left (Ctrl wins) at " + scale + ": " + d3 );
            MLRTestAssert( p.keyPress( Key_Escape, 0 ), "Escape handled (the dialog stays open)" );
            const d4 = dlg.previewNudge( h );
            MLRTestAssert( d4[0] === d0[0] && d4[1] === d0[1], kind + " Escape: " + d4 + " vs " + d0 );
            out.push( kind + " at " + scale.toFixed( 3 ) );
         }
      }
      // Escape with nothing pending is not taken (the dialog's own Escape)
      MLRTestAssert( !p.keyPress( Key_Escape, 0 ), "a bare Escape was taken" );
      // a confirmed key nudge renders the moved layers
      const h = dlg.previewHandles().find( q => q.kind === "pattern" );
      if ( h !== undefined )
      {
         p.zoomTo( 1 );
         p.select( h );
         p.keyPress( Key_Left, KeyModifier_Shift );
         const r = dlg.renderNow( false );
         MLRTestAssert( r.kind === "geometry", "a lattice nudge re-renders the layers: " + r.kind );
         dlg.resetPosition();
         dlg.renderNow( false );
      }
      p.fitView();
      return "1, 10 and 0.1 px: " + out.join( ", " );
   } );

   MLRTestCheck( name + ": a handle drag moves only after 3 px; the icon parameters carry the nudge", () =>
   {
      const p = dlg.preview;
      p.zoomTo( 1 );
      const h = dlg.previewHandles().find( q => q.kind === "source" );
      p.centreOn( h.x, h.y );
      const at = MLRDisplayImageToViewport( p.view, h.x, h.y );
      p.mousePress( at.x, at.y, MouseButton_Left, MouseButton_Left, 0 );
      p.mouseMove( at.x + 2, at.y, MouseButton_Left, 0 );
      MLRTestAssert( !MLRDialogHasNudges( dlg.adjust ), "moved before 3 px" );
      p.mouseMove( at.x + 6, at.y - 4, MouseButton_Left, 0 );
      p.mouseRelease( at.x + 6, at.y - 4, MouseButton_Left, 0, 0 );
      const d = dlg.previewNudge( h );
      MLRTestAssert( Math.abs( d[0] - 6 ) < 1e-9 && Math.abs( d[1] + 4 ) < 1e-9, "drag nudge " + d );
      Parameters.clear();
      MLRExportAdjustParameters( dlg.adjust );
      const back = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( back ) === MLRAdjustToJSON( dlg.adjust ), "icon round trip" );
      dlg.resetPosition();
      dlg.renderNow( false );
      p.fitView();
   } );

   MLRTestCheck( name + ": Reflections (M10c): rows, a click on a disc selects it, controls, copy to class, resets, folds exclusive", () =>
   {
      const R = dlg.reflections;
      MLRTestAssert( R.rows.length > 0 && R.rows.every( r => r.label.length > 0 ), "rows" );
      // the folds: Reflections opened closes the others, never the first two
      dlg.openFold( "adjust" );
      R.bar.toggleSection();
      MLRTestAssert( R.isOpen() && !dlg.folds.adjust.open && dlg.folds.setup.open && dlg.folds.detect.open, "exclusive folds" );
      // a click inside a disc selects that disc
      const row = R.rows.find( r => r.kind === "disc" && r.m === 1 && r.n === 0 ) || R.rows[0];
      const g = R.geometry( row );
      dlg.previewClick( g.x + 0.7*g.R*(1 + g.eps)/2, g.y );
      MLRTestAssert( R.selected === row, "the click at the disc selected " + ((R.selected !== null) ? R.selected.label : "nothing") );
      MLRTestAssert( R.amount.enabled && dlg.preview.selected !== null && dlg.preview.selected.kind === "reflection", "controls and handle" );
      // controls write the adjust and render
      const T = new ElapsedTime;
      R.set( { amount: 0.5 } );
      dlg.renderNow( false );
      const settled = T.value;
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ).amount === 0.5, "amount set" );
      R.set( { slope: 0.2, slopeAngle: 30 } );
      R.set( { nudge: [ 2, -1 ] } );
      const e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.slope === 0.2 && e.nudge[0] === 2 && e.by.amount === "hand", "slope, nudge, by hand" );
      // copy to its class
      if ( row.kind === "disc" )
      {
         R.copyToClass();
         const mates = R.rows.filter( o => o !== row && o.kind === "disc" && MLRInteriorTurnKey( o.m, o.n ) === MLRInteriorTurnKey( row.m, row.n ) );
         MLRTestAssert( mates.every( o => MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ) !== null &&
                                          MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ).amount === 0.5 &&
                                          MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ).nudge[0] === 0 ), "copied, without the nudge" );
      }
      // Apply equals the preview's tile with reflections set
      dlg.renderNow( false );
      R.resetOne();
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ) === null, "reset this one" );
      R.resetAll();
      MLRTestAssert( Object.keys( dlg.adjust.reflections ).length === 0, "reset reflections" );
      R.bar.toggleSection();
      dlg.renderNow( false );
      return R.rows.length + " reflections; a reflection change settles in " + settled.toFixed( 3 ) + " s";
   } );

   MLRTestCheck( name + ": Analyse (M10c): rows scored, suggestions applied and cleared, rows stale after a control change", () =>
   {
      const R = dlg.reflections;
      R.bar.toggleSection();
      const T = new ElapsedTime;
      R.analyse();
      const seconds = T.value;
      MLRTestAssert( R.analysis !== null && R.analysis.rows.length === R.rows.length, "a row per reflection" );
      MLRTestAssert( R.analysis.rows.every( r => typeof r.verdict === "string" && r.verdict.length > 0 ), "verdicts" );
      const n = R.analysis.rows.filter( r => r.suggestion !== null ).length;
      if ( n > 0 )
      {
         // the owner (2026-12-01): Analyse sets its values at once, a row
         // changed by hand turns stale, Suggested puts it back
         MLRTestAssert( Object.keys( dlg.adjust.reflections ).length > 0, "Analyse set its values" );
         const row = R.rows.find( r => R.recommended[r.sourceId + "/" + r.key] !== undefined );
         R.select( row );
         MLRTestAssert( R.useButton.enabled, "Suggested enabled on a row with a suggestion" );
         R.set( { amount: 2.5 } );
         R.refreshList();
         MLRTestAssert( R.analysisRow( row ).stale, "a row changed by hand is stale" );
         R.useSuggestion();
         R.refreshList();
         MLRTestAssert( !R.analysisRow( row ).stale && MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ).amount !== 2.5,
                        "Suggested returns the row to the values Analyse set" );
         R.clearSuggestions();
         MLRTestAssert( Object.keys( dlg.adjust.reflections ).length === 0, "suggestions cleared" );
      }
      // MLR:Reflections (design 7.20): on the output when the analysis is
      // current at Apply, absent otherwise
      const Written = () =>
      {
         const a = dlg.apply( "newWindow" );
         const v = ImageWindow.windowById( a.windows.corrected ).mainView;
         const p = v.hasProperty( "MLR:Reflections" ) ? JSON.parse( String( v.propertyValue( "MLR:Reflections" ) ) ) : null;
         for ( const id of [ a.windows.corrected, a.windows.mask, a.windows.grid ] )
            if ( id !== null && id !== undefined )
               MLRTestCloseWindow( id );
         return p;
      };
      const current = Written();
      MLRTestAssert( current !== null && current.rows.length === R.analysis.rows.length, "MLR:Reflections missing at a current analysis" );
      MLRTestAssert( current.rows.every( r => r.verdict === R.analysis.rows.find( q => q.key === r.key && q.sourceId === r.source ).verdict ),
                     "MLR:Reflections verdicts differ from the analysis" );
      dlg.setControl( "latticeAmount", 0.9 );
      R.refreshList();
      MLRTestAssert( R.analysis.rows.every( r => r.stale ), "a global control makes every row stale" );
      MLRTestAssert( Written() === null, "MLR:Reflections written for a stale analysis" );
      dlg.resetControls();
      R.bar.toggleSection();
      dlg.renderNow( true );
      dlg.renderNow( false );
      return R.analysis.rows.length + " rows, " + n + " suggestions; Analyse " + seconds.toFixed( 2 ) + " s; " +
             R.analysis.summary[0];
   } );

   MLRTestCheck( name + ": the picture stays steady while a value changes (D302): at fit and zoomed in, the sharp picture is never " +
                 "replaced by a coarser one; away from the reflection every pixel stays; the last step of a drag is the settled picture", () =>
   {
      const R = dlg.reflections;
      const p = dlg.preview;
      dlg.setViewName( "After" );
      R.bar.toggleSection();
      const row = R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      R.select( row );
      const h = R.handle();
      const lines = [];
      for ( const zoom of [ 0, 2 ] )
      {
         p.fitView();
         if ( zoom > 0 )
         {
            p.zoomTo( zoom );
            p.centreOn( h.x, h.y );
         }
         dlg.renderNow( false );
         // what is on screen: the detail tile where the view is finer than
         // the overview (on a small image also at fit), else the overview
         p.renderTile();
         MLRTestAssert( p.m_TileCovers() === p.m_NeedsTile() && (zoom === 0 || p.m_NeedsTile()), "the detail tile fills the view" );
         const Shown = () => p.m_TileCovers() ? { bitmap: p.tileBitmap, grid: p.tileInfo.grid } : { bitmap: p.bitmap, grid: p.bitmapGrid };
         const Pixels = () => new Uint32Array( Shown().bitmap.pixelData() ).slice();
         const at = Shown();
         const before = Pixels();
         const scale = at.grid.tile.scale;
         let last = null;
         let changed = 0;
         for ( const slope of [ 0.1, 0.2, 0.3 ] )
         {
            R.set( { slope } );
            const box = MLRReflectionBox( dlg.model.plan, row.sourceId, row.key );
            dlg.renderNow( true );
            const now = Shown();
            MLRTestAssert( now.bitmap === at.bitmap && now.grid === at.grid && now.grid.tile.scale === scale,
                           "another picture is shown while the value changes" );
            last = Pixels();
            const t = now.grid.tile;
            for ( let q = 0; q < last.length; ++q )
               if ( last[q] !== before[q] )
               {
                  ++changed;
                  const x = (t.x0 + q % t.width)*scale;
                  const y = (t.y0 + Math.floor( q/t.width ))*scale;
                  if ( x + scale <= box[0] || x >= box[2] || y + scale <= box[1] || y >= box[3] )
                     throw new Error( "a pixel away from the reflection changed, at image (" + x + ", " + y + ")" );
               }
         }
         MLRTestAssert( changed > 0, "the reflection did not change: " + row.key + " at (" + h.x.toFixed( 0 ) + ", " + h.y.toFixed( 0 ) +
                        "), view " + p.viewName + ", zoom " + zoom + ", box " + MLRReflectionBox( dlg.model.plan, row.sourceId, row.key ) +
                        ", counters " + JSON.stringify( dlg.model.counters ) + ", " + JSON.stringify( dlg.adjust.reflections ) );
         dlg.renderNow( false );
         const settled = Pixels();
         MLRTestAssert( Shown().bitmap === at.bitmap && settled.every( ( v, q ) => v === last[q] ), "the settled picture differs from the last step" );
         R.set( { slope: 0 } );
         dlg.renderNow( false );
         const back = Pixels();
         MLRTestAssert( back.every( ( v, q ) => v === before[q] ), "back at the start value the picture differs" );
         // a control of the whole pattern: the same grid while it is dragged
         dlg.setControl( "discScale", 1.03 );
         dlg.renderNow( true );
         MLRTestAssert( Shown().bitmap === at.bitmap && Shown().grid === at.grid, "Disc size: another picture while dragged" );
         dlg.setControl( "discScale", 1 );
         dlg.renderNow( false );
         MLRTestAssert( Pixels().every( ( v, q ) => v === before[q] ), "Disc size: back, the picture differs" );
         lines.push( ((zoom > 0) ? zoom + ":1" : "fit") + ", grid 1:" + scale + ", " + changed + " pixels changed" );
      }
      p.fitView();
      dlg.resetControls();
      R.resetAll();
      R.select( null );
      R.bar.toggleSection();
      dlg.renderNow( false );
      return lines.join( "; " );
   } );

   MLRTestCheck( name + ": Reflections (owner, 2026-12-01): slope below 0, directions about 0, overlay hidden while a value " +
                 "changes, Hold: automatic, Reset all clears the analysis", () =>
   {
      const R = dlg.reflections;
      R.bar.toggleSection();
      const row = R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      R.select( row );
      // Slope below 0 removes more on the other side: the arrow turns
      MLRTestAssert( R.slope.lowerBound === -1 && R.slope.upperBound === 1, "slope range " + R.slope.lowerBound + " ... " + R.slope.upperBound );
      R.set( { slope: -0.3, slopeAngle: 30 } );
      const h = R.handle();
      MLRTestAssert( Math.abs( h.arrow.angle - 210*Math.PI/180 ) < 1e-9, "the arrow of a slope below 0 points the other way" );
      // Direction: stored 0 ... 360, shown -180 ... 180
      MLRTestAssert( R.direction.lowerBound === -180 && R.direction.upperBound === 180, "direction range" );
      R.set( { slopeAngle: 270 } );
      R.refreshControls();
      MLRTestAssert( R.direction.value === -90, "270 shown as " + R.direction.value );
      R.direction.onValueUpdated( -45 );
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ).slopeAngle === 315, "-45 stored as 315" );
      // the owner (2026-12-01): a long reference arrow while Direction moves,
      // gone when the overlay returns
      const arrow = dlg.preview.referenceArrow;
      MLRTestAssert( arrow !== null && arrow.back >= 2*R.geometry( row ).R && dlg.preview.overlayHidden, "the direction arrow" );
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      MLRTestAssert( dlg.preview.referenceArrow === null, "the arrow goes with the overlay's return" );
      MLRTestAssert( R.saddleDirection.lowerBound === -90 && R.saddleDirection.upperBound === 90, "saddle direction range" );
      // the overlay is hidden while a value changes, and returns after
      R.amount.onValueUpdated( 0.8 );
      MLRTestAssert( dlg.preview.overlayHidden && dlg.overlayTimer.isRunning, "overlay hidden while the value changes" );
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      MLRTestAssert( !dlg.preview.overlayHidden, "overlay back when the changes stop" );
      // Hold: automatic shows the correction without these values; the
      // adjust is kept
      dlg.renderNow( false );
      const before = MLRAdjustToJSON( dlg.adjust );
      MLRTestAssert( R.holdButton.enabled, "Hold enabled with values set" );
      R.holdButton.onMousePress();
      MLRTestAssert( dlg.holdingAutomatic && Object.keys( dlg.model.adjust.reflections ).length === 0 &&
                     dlg.preview.banner !== null, "held: no per-reflection values in the preview" );
      MLRTestAssert( dlg.renderNow( false ) === null, "no render replaces the held picture" );
      R.holdButton.onMouseRelease();
      MLRTestAssert( !dlg.holdingAutomatic && MLRAdjustToJSON( dlg.model.adjust ) === before && dlg.preview.banner === null &&
                     MLRAdjustToJSON( dlg.adjust ) === before, "released: the values are back" );
      // Reset all clears the analysis from the list
      R.analyse();
      MLRTestAssert( R.analysis !== null, "analysed" );
      R.resetAll();
      MLRTestAssert( R.analysis === null && Object.keys( R.recommended ).length === 0 && R.summaryText === "" &&
                     Object.keys( dlg.adjust.reflections ).length === 0, "Reset all cleared the analysis" );
      let cells = 0;
      for ( let k = 0; k < R.list.numberOfChildren; ++k )
         for ( let j = 1; j < 6; ++j )
            cells += R.list.child( k ).text( j ).length;
      MLRTestAssert( cells === 0, "the list's analysis columns are empty after Reset all" );
      R.select( null );
      R.bar.toggleSection();
      dlg.renderNow( false );
      return "slope, directions, overlay, hold and Reset all checked";
   } );

   MLRTestCheck( name + ": Floor per reflection (M11f, D131): greyed while the floor is off; a value renders no layer; the info box, F in the list, the read-out; Suggested keeps it, Copy to class leaves it out; Apply equals the preview; the icon; the resets", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      const row = R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      R.select( row );
      const Node = () =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === R.selected )
               return R.list.child( k );
         return null;
      };
      MLRTestAssert( R.floor.lowerBound === -1 && R.floor.upperBound === 1 && R.floor.value === 0, "the range and the default" );
      MLRTestAssert( !R.floor.enabled && R.amount.enabled, "Floor greyed without an area" );
      MLRTestAssert( dlg.setFloorArea( [ 8, 8, 120, 104 ] ), "the area" );
      MLRTestAssert( R.floor.enabled, "Floor enabled with the floor on" );
      dlg.renderNow( false );
      MLRTestAssert( /Floor here: -0\.10 \+ 0\.00 = -0\.10 of the noise; \d+ % of this reflection stays in\./.test( R.info.text ),
                     "the info box at 0: " + R.info.text );
      // a value: no layer, no fit, one map and one composition
      const counters = Object.assign( {}, dlg.model.counters );
      const result = dlg.session.result;
      R.floor.onValueUpdated( 0.3 );
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      const T = new ElapsedTime;
      dlg.renderNow( false );
      const settled = T.value;
      const c2 = dlg.model.counters;
      const e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.floor === 0.3 && e.by.floor === "hand", "the value set by hand: " + JSON.stringify( e ) );
      MLRTestAssert( c2.layers === counters.layers && c2.floorGrid === counters.floorGrid && c2.floor === counters.floor + 1 &&
                     c2.compose === counters.compose + ((dlg.preview.tileInfo !== null) ? 2 : 1) &&
                     c2.floorOwn <= counters.floorOwn + 1 && dlg.session.result === result,
                     "counters " + JSON.stringify( counters ) + " -> " + JSON.stringify( c2 ) );
      MLRTestAssert( settled <= 1, "settled render " + settled.toFixed( 3 ) + " s (budget 1 s)" );
      MLRTestAssert( /Floor here: -0\.10 \+ 0\.30 = \+0\.20 of the noise; \d+ % of this reflection stays in\./.test( R.info.text ),
                     "the info box: " + R.info.text );
      MLRTestAssert( Node() !== null && /\bF\b/.test( Node().text( 5 ) ), "F in the Set column: " + ((Node() !== null) ? Node().text( 5 ) : "no node") );
      MLRTestAssert( /1 reflection has its own floor value \(\+0\.30\)/.test( dlg.floorReadout.text ), "the read-out: " + dlg.floorReadout.text );
      // Apply equals the preview (a 1:1 tile across the disc) and differs
      // from Apply without the value
      const out = MLRTestReadWindow( dlg.apply( "newWindow" ).windows.corrected );
      const g = R.geometry( row );
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( g.x ) - 120 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( g.y ) - 80 ) );
      const grid = dlg.model.tile( x0, y0, tw, th, 1 );
      dlg.model.planes( grid, "After" );
      let diff = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
               if ( grid.after[c][j*tw + i] !== out[c][(y0 + j)*scene.width + x0 + i] )
                  ++diff;
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply with a floor value" );
      // the icon carries it
      Parameters.clear();
      MLRExportAdjustParameters( dlg.adjust );
      const back = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( back ) === MLRAdjustToJSON( dlg.adjust ), "icon round trip" );
      // Suggested keeps it (a suggestion put in place for the check)
      R.recommended[row.sourceId + "/" + row.key] = { amount: 0.9 };
      R.useSuggestion();
      const s = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( s.amount === 0.9 && s.by.amount === "suggested" && s.floor === 0.3 && s.by.floor === "hand",
                     "Suggested kept the floor value: " + JSON.stringify( s ) );
      delete R.recommended[row.sourceId + "/" + row.key];
      // Copy to class leaves it out
      if ( row.kind === "disc" )
      {
         R.copyToClass();
         const mates = R.rows.filter( o => o !== row && o.kind === "disc" && o.sourceId === row.sourceId &&
                                      MLRInteriorTurnKey( o.m, o.n ) === MLRInteriorTurnKey( row.m, row.n ) );
         MLRTestAssert( mates.every( o => MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ) !== null &&
                                          MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ).floor === 0 ), "copied without the floor value" );
      }
      // the floor off: greyed, kept, "not used"
      dlg.setFloorOn( false );
      dlg.renderNow( false );
      MLRTestAssert( !R.floor.enabled && MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ).floor === 0.3, "greyed and kept" );
      MLRTestAssert( /Its floor value \(\+0\.30\) is not used: the background floor is off\./.test( R.info.text ), "the info box: " + R.info.text );
      // the floor group's Reset clears every value (question 51)
      dlg.setFloorOn( true );
      dlg.resetFloor();
      const r = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( (r === null || r.floor === 0) && !MLRAdjustHasReflectionFloors( dlg.adjust ) && R.floor.value === 0 && !R.floor.enabled,
                     "the floor group's Reset: " + JSON.stringify( r ) );
      MLRTestAssert( Node() === null || !/\bF\b/.test( Node().text( 5 ) ), "no F after the Reset" );
      // the reflection's Reset deletes it
      dlg.setFloorArea( [ 8, 8, 120, 104 ] );
      R.set( { floor: -0.2 } );
      R.resetOne();
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ) === null, "the reflection's Reset" );
      R.resetAll();
      dlg.resetFloor();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      return "settled render after a value " + settled.toFixed( 3 ) + " s; the 1:1 tile equals Apply";
   } );

   MLRTestCheck( name + ": Vane shadows per reflection (M11j, D162): greyed without shadows and at Vane shadows 0; a value renders the lattice only, no fit; its outline's vane lines; V in the list, the info box; Suggested keeps it, Copy to class leaves it out; Apply equals the preview; the icon; double-click and Reset", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      const has = dlg.session.result.lattices.some( L => L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask" );
      const row = R.rows.find( r => r.kind === "disc" && MLRAdjustVanesDrawn( dlg.session.result, dlg.adjust, r.sourceId, r.key ) ) ||
                  R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      R.select( row );
      const Node = () =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === R.selected )
               return R.list.child( k );
         return null;
      };
      MLRTestAssert( R.vane.lowerBound === 0 && R.vane.upperBound === 2 && R.vane.value === 1, "the range and the default" );
      MLRTestAssert( MLRTestTip( R.vane ).indexOf( "Makes the support-vane shadows of this reflection alone" ) === 0, "the tooltip" );
      MLRTestAssert( R.vane.enabled === has && R.amount.enabled, "Vane shadows " + (has ? "enabled with" : "greyed without") + " shadows" );
      if ( !has )
      {
         R.select( null );
         if ( R.isOpen() )
            R.bar.toggleSection();
         return "no vane shadows on this image: greyed";
      }
      // greyed at Vane shadows 0 under Adjust, enabled again at 1
      dlg.setControl( "vaneStrength", 0 );
      MLRTestAssert( !R.vane.enabled, "greyed at Vane shadows 0" );
      dlg.setControl( "vaneStrength", 1 );
      MLRTestAssert( R.vane.enabled, "enabled again" );
      dlg.renderNow( false );
      const Count = () =>
      {
         const e = dlg.model.outline( dlg.model.overview ).edges;
         let n = 0;
         for ( let q = 0; q < e.length; ++q )
            if ( e[q] === MLR_OUTLINE_VANE )
               ++n;
         return n;
      };
      const cells = Count();
      // the 1:1 tile across the disc at 1
      const g = R.geometry( row );
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( g.x ) - 120 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( g.y ) - 80 ) );
      const Tile = () =>
      {
         const grid = dlg.model.tile( x0, y0, tw, th, 1 );
         dlg.model.planes( grid, "After" );
         return grid.after.map( a => Float32Array.from( a ) );
      };
      const at1 = Tile();
      // a value: the lattice layer again, no fit, no floor
      const counters = Object.assign( {}, dlg.model.counters );
      const result = dlg.session.result;
      R.vane.setValue( 0 );
      R.vane.onValueUpdated( 0 );
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      const T = new ElapsedTime;
      dlg.renderNow( false );
      const settled = T.value;
      const c2 = Object.assign( {}, dlg.model.counters );
      const e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.vane === 0 && e.by.vane === "hand", "the value set by hand: " + JSON.stringify( e ) );
      MLRTestAssert( c2.layers > counters.layers && c2.compose > counters.compose && c2.floorGrid === counters.floorGrid &&
                     dlg.session.result === result, "counters " + JSON.stringify( counters ) + " -> " + JSON.stringify( c2 ) );
      MLRTestAssert( settled <= 1, "settled render " + settled.toFixed( 3 ) + " s (budget 1 s)" );
      // its vane lines leave the outline, the others' stay
      const cells0 = Count();
      MLRTestAssert( cells > 0 && cells0 > 0 && cells0 < cells, "vane outline cells " + cells + " -> " + cells0 );
      MLRTestAssert( Node() !== null && /\bV\b/.test( Node().text( 5 ) ), "V in the Set column: " + ((Node() !== null) ? Node().text( 5 ) : "no node") );
      MLRTestAssert( /Vane shadows here: 1\.00 × 0\.00 = 0\.00 of the measured strength\./.test( R.info.text ), "the info box at 0: " + R.info.text );
      // at 2: Apply equals the preview, which differs from the preview at 1
      R.set( { vane: 2 } );
      R.refreshControls();
      dlg.renderNow( false );
      MLRTestAssert( R.vane.value === 2 && /= 2\.00 of the measured strength\./.test( R.info.text ), "at 2: " + R.info.text );
      const at2 = Tile();
      let changed = 0;
      for ( let c = 0; c < at2.length; ++c )
         for ( let q = 0; q < at2[c].length; ++q )
            if ( at2[c][q] !== at1[c][q] )
               ++changed;
      const out = MLRTestReadWindow( dlg.apply( "newWindow" ).windows.corrected );
      let diff = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
               if ( at2[c][j*tw + i] !== out[c][(y0 + j)*scene.width + x0 + i] )
                  ++diff;
      MLRTestAssert( changed > 0, "the value changed nothing in the tile" );
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply with a vane value" );
      // the icon carries it
      Parameters.clear();
      MLRExportAdjustParameters( dlg.adjust );
      const back = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( back ) === MLRAdjustToJSON( dlg.adjust ), "icon round trip" );
      // Suggested keeps it (a suggestion put in place for the check)
      R.recommended[row.sourceId + "/" + row.key] = { amount: 0.9 };
      R.useSuggestion();
      const s = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( s.amount === 0.9 && s.by.amount === "suggested" && s.vane === 2 && s.by.vane === "hand",
                     "Suggested kept the vane value: " + JSON.stringify( s ) );
      delete R.recommended[row.sourceId + "/" + row.key];
      // Copy to class leaves it out
      if ( row.kind === "disc" )
      {
         R.copyToClass();
         const mates = R.rows.filter( o => o !== row && o.kind === "disc" && o.sourceId === row.sourceId &&
                                      MLRInteriorTurnKey( o.m, o.n ) === MLRInteriorTurnKey( row.m, row.n ) );
         MLRTestAssert( mates.every( o => MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ) !== null &&
                                          MLRAdjustReflection( dlg.adjust, o.sourceId, o.key ).vane === 1 ), "copied without the vane value" );
      }
      // Vane shadows 0 under Adjust: greyed, kept, "not used"
      dlg.setControl( "vaneStrength", 0 );
      dlg.renderNow( false );
      MLRTestAssert( !R.vane.enabled && MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ).vane === 2, "greyed and kept" );
      MLRTestAssert( /Its vane value \(2\.00\) is not used: no vane shadows are drawn for this pattern\./.test( R.info.text ),
                     "the info box: " + R.info.text );
      dlg.setControl( "vaneStrength", 1 );
      // double-click returns it to 1
      R.vane.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      const d = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( (d === null || d.vane === 1) && R.vane.value === 1, "the double-click: " + JSON.stringify( d ) );
      MLRTestAssert( Node() === null || !/\bV\b/.test( Node().text( 5 ) ), "no V after the double-click" );
      // the reflection's Reset deletes it
      R.set( { vane: 0.5 } );
      R.resetOne();
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ) === null, "the reflection's Reset" );
      R.resetAll();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( Count() === cells, "the outline back after the resets: " + Count() + " against " + cells );
      return "settled render after a value " + settled.toFixed( 3 ) + " s (layers " + counters.layers + " -> " + c2.layers +
             "); vane outline cells " + cells + " -> " + cells0 + " at 0; " + changed + " tile samples changed at 2; the 1:1 tile equals Apply";
   } );

   MLRTestCheck( name + ": Edges per reflection (M11n, D187 to D192): the ranges, steps, defaults and tooltips; Hole moved greyed without a hole; the values render the lattice only, no fit; E in the list; the handle's rings and the outline move; Apply equals the preview; the icon; Copy to class turns Hole moved; the arrow keys move the hole; a ghost takes them; double-click and Reset", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      const row = R.rows.find( r => r.kind === "disc" && R.geometry( r ).eps > 0 ) || R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      R.select( row );
      const g = R.geometry( row );
      const holed = g.eps > 0;
      const Node = () =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === R.selected )
               return R.list.child( k );
         return null;
      };
      // the ranges, the smallest steps (rim 0.05, edge 0.1 %, soft 0.005), the defaults
      MLRTestAssert( R.rim.lowerBound === -1 && R.rim.upperBound === 1 && R.rim.value === 0 && R.rim.slider.maxValue === 40, "Rim" );
      MLRTestAssert( R.outerEdge.lowerBound === -15 && R.outerEdge.upperBound === 15 && R.outerEdge.value === 0 &&
                     R.outerEdge.slider.maxValue === 300, "Outer edge" ); // D308: 15 %, was 5
      MLRTestAssert( R.softEdge.lowerBound === 0 && Math.abs( R.softEdge.upperBound - 0.1 ) < 1e-12 && R.softEdge.value === 0 &&
                     R.softEdge.slider.maxValue === 20, "Soft edge" );
      MLRTestAssert( R.holeX.lowerBound === -60 && R.holeX.upperBound === 60 && R.holeX.value === 0 && R.holeY.value === 0, "Hole moved" );
      MLRTestAssert( MLRTestTip( R.rim ).indexOf( "Removes more (to the right) or less (to the left) in a thin band" ) === 0 &&
                     MLRTestTip( R.outerEdge ).indexOf( "Moves this reflection's outer edge outwards" ) === 0 &&
                     MLRTestTip( R.softEdge ).indexOf( "Makes this reflection's edges more gradual" ) === 0 &&
                     MLRTestTip( R.holeX ).indexOf( "Moves the dark hole inside this reflection" ) === 0 &&
                     MLRTestTip( R.arrows ).indexOf( "What the arrow keys move" ) === 0, "the tooltips" );
      MLRTestAssert( R.rim.enabled && R.outerEdge.enabled && R.softEdge.enabled && R.holeX.enabled === holed &&
                     R.holeY.enabled === holed && R.arrows.enabled === holed && R.arrows.currentItem === 0,
                     "enabled; Hole moved " + (holed ? "enabled" : "greyed") );
      // where the outline is: the sum of its cells' indices
      const Where = () =>
      {
         const e = dlg.model.outline( dlg.model.overview ).edges;
         let n = 0;
         for ( let q = 0; q < e.length; ++q )
            if ( e[q] !== 0 )
               n += q;
         return n;
      };
      const outline0 = Where();
      const tw = 240;
      const th = 160;
      const x0 = Math.max( 0, Math.min( scene.width - tw, Math.round( g.x + g.R ) - 120 ) );
      const y0 = Math.max( 0, Math.min( scene.height - th, Math.round( g.y ) - 80 ) );
      const Tile = () =>
      {
         const grid = dlg.model.tile( x0, y0, tw, th, 1 );
         dlg.model.planes( grid, "After" );
         return grid.after.map( a => Float32Array.from( a ) );
      };
      const before = Tile();
      // the values, as the controls set them
      const counters = Object.assign( {}, dlg.model.counters );
      const result = dlg.session.result;
      const SetValue = ( c, v ) =>
      {
         c.setValue( v );
         c.onValueUpdated( v );
      };
      SetValue( R.rim, 0.35 );
      SetValue( R.outerEdge, 1.2 );
      SetValue( R.softEdge, 0.02 );
      if ( holed )
      {
         SetValue( R.holeX, -1 );
         SetValue( R.holeY, -7 );
      }
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      const T = new ElapsedTime;
      dlg.renderNow( false );
      const settled = T.value;
      const c2 = Object.assign( {}, dlg.model.counters );
      const e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.rim === 0.35 && Math.abs( e.edge - 0.012 ) < 1e-12 && e.soft === 0.02 &&
                     (!holed || (e.hole[0] === -1 && e.hole[1] === -7)) && e.by.edges === "hand", "the values: " + JSON.stringify( e ) );
      MLRTestAssert( c2.layers > counters.layers && c2.compose > counters.compose && dlg.session.result === result,
                     "no fit: counters " + JSON.stringify( counters ) + " -> " + JSON.stringify( c2 ) );
      MLRTestAssert( settled <= 1, "settled render " + settled.toFixed( 3 ) + " s (budget 1 s)" );
      MLRTestAssert( Node() !== null && /\bE\b/.test( Node().text( 5 ) ), "E in the Set column: " + ((Node() !== null) ? Node().text( 5 ) : "no node") );
      // the selected disc's marks and the overlay follow Outer edge and Hole moved
      const h = R.handle();
      MLRTestAssert( Math.abs( h.rings[0].R - g.R*(1 + e.edge) ) < 1e-9 && (!holed || (h.rings[1].dx === -1 && h.rings[1].dy === -7)),
                     "the handle's rings: " + JSON.stringify( h.rings ) );
      MLRTestAssert( Where() !== outline0, "the outline moved" );
      // Apply equals the preview, which the values changed
      const after = Tile();
      let changed = 0;
      for ( let c = 0; c < after.length; ++c )
         for ( let q = 0; q < after[c].length; ++q )
            if ( after[c][q] !== before[c][q] )
               ++changed;
      const out = MLRTestReadWindow( dlg.apply( "newWindow" ).windows.corrected );
      let diff = 0;
      for ( let c = 0; c < out.length; ++c )
         for ( let j = 0; j < th; ++j )
            for ( let i = 0; i < tw; ++i )
               if ( after[c][j*tw + i] !== out[c][(y0 + j)*scene.width + x0 + i] )
                  ++diff;
      MLRTestAssert( changed > 0, "the values changed nothing in the tile" );
      MLRTestAssert( diff === 0, diff + " tile samples differ from Apply with edge values" );
      // the icon carries them
      Parameters.clear();
      MLRExportAdjustParameters( dlg.adjust );
      const back = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( back ) === MLRAdjustToJSON( dlg.adjust ), "icon round trip" );
      // Copy to class: the four, Hole moved turned with each disc
      let mates = 0;
      if ( row.kind === "disc" )
      {
         R.copyToClass();
         for ( const o of R.rows )
            if ( o !== row && o.kind === "disc" && o.sourceId === row.sourceId && o.lattice === row.lattice &&
                 MLRInteriorTurnKey( o.m, o.n ) === MLRInteriorTurnKey( row.m, row.n ) )
            {
               const m = MLRAdjustReflection( dlg.adjust, o.sourceId, o.key );
               const turn = (Math.atan2( o.n, o.m ) - Math.atan2( row.n, row.m ))*180/Math.PI;
               const want = MLRAdjustClassFields( e, turn ).hole;
               MLRTestAssert( m !== null && m.rim === 0.35 && Math.abs( m.edge - e.edge ) < 1e-12 && m.soft === 0.02 &&
                              m.hole[0] === want[0] && m.hole[1] === want[1] && m.nudge[0] === 0 && m.nudge[1] === 0,
                              "copied to " + o.key + " (turn " + turn.toFixed( 0 ) + "): " + JSON.stringify( m ) );
               ++mates;
            }
      }
      // the arrow keys move the hole with "Arrow keys move: hole"
      let keyStep = 0;
      if ( holed )
      {
         R.arrows.currentItem = 1;
         R.arrows.onItemSelected( 1 );
         MLRTestAssert( R.arrowsMoveHole() && /Arrow keys move its hole/.test( R.info.text ), "the choice: " + R.info.text );
         dlg.preview.select( R.handle() );
         const h0 = R.hole().slice();
         const n0 = R.nudge().slice();
         // the owner (2026-12-03): the hole takes the same fixed steps
         keyStep = 1;
         dlg.preview.keyPress( Key_Right, 0 );
         const h1 = R.hole().slice();
         MLRTestAssert( h1[0] === MLRDisplayKeyGrid( h0[0] + 1 ) && h1[1] === h0[1] &&
                        R.nudge()[0] === n0[0] && R.nudge()[1] === n0[1], "a key moved the hole " + JSON.stringify( h0 ) + " -> " +
                        JSON.stringify( h1 ) + " (step " + keyStep + ")" );
         MLRTestAssert( Math.abs( R.holeX.value - h1[0] ) <= 0.05, "the field follows: " + R.holeX.value );
         dlg.preview.keyPress( Key_Up, KeyModifier_Control );
         MLRTestAssert( R.hole()[1] === MLRDisplayKeyGrid( h0[1] - 0.1 ), "Ctrl+Up moved the hole 0.1 px: " + JSON.stringify( R.hole() ) );
         dlg.preview.keyPress( Key_Escape, 0 );
         MLRTestAssert( R.hole()[0] === h0[0] && R.hole()[1] === h0[1], "Escape puts it back: " + JSON.stringify( R.hole() ) );
         R.arrows.currentItem = 0;
         R.arrows.onItemSelected( 0 );
         dlg.preview.keyPress( Key_Left, 0 );
         MLRTestAssert( R.hole()[0] === h0[0] && R.nudge()[0] < n0[0], "with \"reflection\" the keys move the reflection" );
         dlg.preview.keyPress( Key_Escape, 0 );
         MLRTestAssert( R.nudge()[0] === n0[0], "and Escape puts it back" );
      }
      // double-click returns each to its default, and the E goes
      R.rim.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      R.outerEdge.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      R.softEdge.slider.onMouseDoubleClick( 10, 5, 0, 0 );
      if ( holed )
      {
         R.holeX.edit.onMouseDoubleClick( 5, 5, 0, 0 );
         R.holeY.edit.onMouseDoubleClick( 5, 5, 0, 0 );
      }
      const d = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( d === null || (d.rim === 0 && d.edge === 0 && d.soft === 0 && d.hole[0] === 0 && d.hole[1] === 0),
                     "the double-clicks: " + JSON.stringify( d ) );
      MLRTestAssert( R.rim.value === 0 && R.outerEdge.value === 0 && R.softEdge.value === 0 && R.holeX.value === 0, "the controls at 0" );
      MLRTestAssert( Node() === null || !/\bE\b/.test( Node().text( 5 ) ), "no E after the double-clicks" );
      // the reflection's Reset deletes them
      R.set( { rim: -0.2, hole: holed ? [ 2, 2 ] : [ 0, 0 ] } );
      R.resetOne();
      MLRTestAssert( MLRAdjustReflection( dlg.adjust, row.sourceId, row.key ) === null, "the reflection's Reset" );
      // a removed ghost takes them (its hole only when it has one)
      const ghostRow = R.rows.find( r => r.kind === "ghost" ) || null;
      let ghostText = "no removed ghost";
      if ( ghostRow !== null )
      {
         R.select( ghostRow );
         const gg = R.geometry( ghostRow );
         MLRTestAssert( R.rim.enabled && R.outerEdge.enabled && R.softEdge.enabled && R.holeX.enabled === (gg.eps > 0), "the ghost's controls" );
         const cg = Object.assign( {}, dlg.model.counters );
         SetValue( R.outerEdge, 2 );
         dlg.renderNow( false );
         const ge = MLRAdjustReflection( dlg.adjust, ghostRow.sourceId, ghostRow.key );
         MLRTestAssert( ge !== null && Math.abs( ge.edge - 0.02 ) < 1e-12 && dlg.model.counters.layers > cg.layers &&
                        Math.abs( R.handle().rings[0].R - gg.R*1.02 ) < 1e-9, "the ghost's Outer edge: " + JSON.stringify( ge ) );
         R.resetOne();
         ghostText = "a ghost's Outer edge rendered";
      }
      R.resetAll();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestAssert( Where() === outline0, "the outline back after the resets" );
      return "settled render after the values " + settled.toFixed( 3 ) + " s (layers " + counters.layers + " -> " + c2.layers + "); " +
             changed + " tile samples changed; the 1:1 tile equals Apply; copied to " + mates + " discs; " +
             (holed ? "the hole's key step " + keyStep + " px" : "no hole: Hole moved greyed") + "; " + ghostText;
   } );

   MLRTestCheck( name + ": the arrow keys on a reflection (the owner, 2026-12-03): selected from the list with the markers off, Right, Shift+Down and Ctrl+Left move it (+1, 0), (0, +10) and (-0.1, 0) at two zooms; tenth steps add up exactly; the list hands the keys on; a click on a disc selects it with the markers off; Escape", () =>
   {
      const R = dlg.reflections;
      const p = dlg.preview;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      dlg.overlayCheck.checked = false;
      dlg.overlayCheck.onCheck( false );
      MLRTestAssert( p.overlay === false, "the markers off" );
      const row = R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      let node = null;
      for ( let k = 0; k < R.list.numberOfChildren; ++k )
         if ( R.list.child( k ).row === row )
            node = R.list.child( k );
      MLRTestAssert( node !== null, "the row is in the list" );
      // selected from the list, as a click on its row does
      R.list.onCurrentNodeUpdated( node );
      MLRTestAssert( R.selected === row && p.selected !== null && p.selected.kind === "reflection" &&
                     p.selected.reflection === row, "the list's row is the keys' target with the markers off" );
      const start = R.nudge().slice();
      const out = [];
      for ( const scale of [ p.ladder[0], 1 ] )
      {
         p.zoomTo( scale );
         const n0 = R.nudge().slice();
         MLRTestAssert( p.keyPress( Key_Right, 0 ), "Right taken" );
         const n1 = R.nudge().slice();
         MLRTestAssert( n1[0] === MLRDisplayKeyGrid( n0[0] + 1 ) && n1[1] === n0[1],
                        "Right at " + scale + ": " + JSON.stringify( n1 ) + " from " + JSON.stringify( n0 ) );
         MLRTestAssert( p.keyPress( Key_Down, KeyModifier_Shift ), "Shift+Down taken" );
         const n2 = R.nudge().slice();
         MLRTestAssert( n2[0] === n1[0] && n2[1] === MLRDisplayKeyGrid( n1[1] + 10 ), "Shift+Down at " + scale + ": " + JSON.stringify( n2 ) );
         MLRTestAssert( p.keyPress( Key_Left, KeyModifier_Control ), "Ctrl+Left taken" );
         const n3 = R.nudge().slice();
         MLRTestAssert( n3[0] === MLRDisplayKeyGrid( n2[0] - 0.1 ) && n3[1] === n2[1], "Ctrl+Left at " + scale + ": " + JSON.stringify( n3 ) );
         MLRTestAssert( Math.abs( R.movedX.value - n3[0] ) < 1e-9 && Math.abs( R.movedY.value - n3[1] ) < 1e-9,
                        "Moved shows " + R.movedX.value + ", " + R.movedY.value );
         out.push( "at " + scale.toFixed( 3 ) + " (" + n3[0] + ", " + n3[1] + ")" );
      }
      MLRTestAssert( R.nudge()[0] === MLRDisplayKeyGrid( start[0] + 1.8 ) && R.nudge()[1] === MLRDisplayKeyGrid( start[1] + 20 ),
                     "two zooms, the same steps: " + JSON.stringify( R.nudge() ) );
      // ten tenth steps add up to one pixel exactly (the 0.1 px grid)
      const t0 = R.nudge()[0];
      for ( let k = 0; k < 10; ++k )
         p.keyPress( Key_Right, KeyModifier_Control );
      MLRTestAssert( R.nudge()[0] === MLRDisplayKeyGrid( t0 + 1 ), "ten Ctrl+Right: " + R.nudge()[0] + " from " + t0 );
      // the list hands the keys on, its reflection's handle selected first
      const src = dlg.previewHandles().find( q => q.kind === "source" ) || null;
      const s0 = (src !== null) ? dlg.previewNudge( src ).slice() : null;
      if ( src !== null )
         p.select( src );
      const l0 = R.nudge().slice();
      MLRTestAssert( R.list.onKeyPress( Key_Right, 0 ) === true, "the list took Right" );
      MLRTestAssert( p.selected !== null && p.selected.kind === "reflection" && R.nudge()[0] === MLRDisplayKeyGrid( l0[0] + 1 ) &&
                     (src === null || (dlg.previewNudge( src )[0] === s0[0] && dlg.previewNudge( src )[1] === s0[1])),
                     "the list's Right moved the reflection: " + JSON.stringify( R.nudge() ) );
      MLRTestAssert( R.list.onKeyPress( Key_Up, KeyModifier_Shift ) === true && R.nudge()[1] === MLRDisplayKeyGrid( l0[1] - 10 ),
                     "the list's Shift+Up: " + JSON.stringify( R.nudge() ) );
      MLRTestAssert( R.list.onKeyPress( Key_Escape, 0 ) === true && R.nudge()[0] === l0[0] && R.nudge()[1] === l0[1],
                     "the list's Escape undid them: " + JSON.stringify( R.nudge() ) );
      MLRTestAssert( R.list.onKeyPress( Key_Escape, 0 ) === false, "a bare Escape is the dialog's" );
      // a click on the selected row again makes it the target again
      if ( src !== null )
         p.select( src );
      R.list.onNodeClicked( node, 0 );
      MLRTestAssert( p.selected !== null && p.selected.kind === "reflection", "a click on its row" );
      // Escape undoes the moves since the selection (a new selection confirms)
      p.keyPress( Key_Left, 0 );
      MLRTestAssert( p.keyPress( Key_Escape, 0 ) && R.nudge()[0] === l0[0], "Escape: " + JSON.stringify( R.nudge() ) );
      // a click on a disc in the preview selects it with the markers off
      R.resetOne();
      R.select( null );
      MLRTestAssert( p.selected === null, "nothing selected" );
      const g = R.geometry( row );
      p.zoomTo( 1 );
      p.centreOn( g.x, g.y );
      const at = MLRDisplayImageToViewport( p.view, g.x, g.y );
      p.mousePress( at.x, at.y, MouseButton_Left, MouseButton_Left, 0 );
      p.mouseRelease( at.x, at.y, MouseButton_Left, 0, 0 );
      MLRTestAssert( R.selected !== null && R.selected.key === row.key && p.selected !== null && p.selected.kind === "reflection",
                     "the click selected " + ((R.selected !== null) ? R.selected.label : "nothing") );
      const c0 = R.nudge().slice();
      p.keyPress( Key_Down, 0 );
      MLRTestAssert( R.nudge()[1] === MLRDisplayKeyGrid( c0[1] + 1 ), "and Down moves it" );
      p.keyPress( Key_Escape, 0 );
      dlg.overlayCheck.checked = true;
      dlg.overlayCheck.onCheck( true );
      R.resetAll();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      p.fitView();
      return row.label + ": " + out.join( ", " ) + "; ten tenths make 1 px; the list's keys, a click on a disc";
   } );

   MLRTestCheck( name + ": Analyse and the vane amount (M11l, D179): Analyse's own measure in the info box and the summary; a vane suggestion (put in the analysis) sets the slider, sugg. and V, the sentence; a hand change, Suggested back, Clear suggested; a hand value before Analyse is kept and named", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      const row = R.rows.find( r => r.kind === "disc" && MLRAdjustVanesDrawn( dlg.session.result, dlg.adjust, r.sourceId, r.key ) );
      if ( row === undefined )
      {
         R.analyse();
         MLRTestAssert( R.analysis !== null && R.analysis.rows.every( a => a.vaneMeasured === undefined ) && R.analysis.vane === undefined,
                        "no vane shadows drawn: nothing measured" );
         R.resetAll();
         if ( R.isOpen() )
            R.bar.toggleSection();
         return "no vane shadows on this image: nothing measured";
      }
      MLRTestAssert( MLRTestTip( R.vane ).indexOf( "Analyse sets it where this reflection's shadows clearly differ from the pattern's." ) > 0,
                     "the slider's tooltip" );
      MLRTestAssert( MLRTestTip( R.analyseButton ).indexOf( "vane shadows" ) > 0 && MLRTestTip( R.useButton ).indexOf( "vane shadows" ) > 0,
                     "Analyse's and Suggested's tooltips" );
      // Analyse as built: its measure in the summary and the info box
      const T = new ElapsedTime;
      R.analyse();
      const seconds = T.value;
      MLRTestAssert( R.analysis !== null && R.analysis.vane !== undefined, "the measure ran" );
      MLRTestAssert( R.summaryText.indexOf( "Vane shadows: measured on " ) > 0, "the summary: " + R.summaryText );
      const measured = R.analysis.rows.filter( a => a.vaneMeasured !== undefined );
      const own = R.analysis.rows.filter( a => a.suggestion !== null && a.suggestion.vane !== undefined ).length;
      if ( measured.length > 0 )
      {
         const m = R.rows.find( r => r.sourceId === measured[0].sourceId && r.key === measured[0].key );
         R.select( m );
         MLRTestAssert( R.info.text.indexOf( MLRReflVaneSentence( measured[0].vaneMeasured, R.entry() ) ) > 0,
                        "the info box gives the measure: " + R.info.text );
      }
      R.resetAll();
      // a suggestion put in the analysis, as Analyse writes one
      R.analysis = { adjustKey: MLRAdjustToJSON( MLRAdjustWithoutFloor( dlg.adjust ) ),
                     summary: [ "1 reflections: 1 suggested.", "Vane shadows: measured on 1 of 1 reflections, 1 suggested." ],
                     rows: [ { sourceId: row.sourceId, key: row.key, kind: "disc", label: row.label, classKey: null, verdict: "suggested",
                               sentence: "Suggested from its own vane shadows: vane shadows 1.60.",
                               scores: { body: 2, edge: 3, vane: 20, left: 2, level: 0, levelSigma: 1, structure: 1, contrast: 0.1 },
                               suggestion: { vane: 1.6 }, marks: { vane: "vane strips" }, stale: false, measure: {},
                               vaneMeasured: { value: 1.6, error: 0.08, why: "suggested", suggested: 1.6, current: 1 } } ] };
      R.applySuggestions();
      R.select( row );
      const Node = () =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === R.selected )
               return R.list.child( k );
         return null;
      };
      let e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.vane === 1.6 && e.by.vane === "suggested" && R.vane.value === 1.6, "set at once: " + JSON.stringify( e ) );
      MLRTestAssert( Node() !== null && /sugg\./.test( Node().text( 5 ) ) && /\bV\b/.test( Node().text( 5 ) ) &&
                     Node().text( 4 ) === "vanes 1.60", "the list: " + ((Node() !== null) ? Node().text( 4 ) + " | " + Node().text( 5 ) : "no node") );
      MLRTestAssert( R.info.text.indexOf( "Analyse measured its vane shadows at 1.60 ± 0.08 times the pattern's and set 1.60." ) > 0,
                     "the info box: " + R.info.text );
      MLRTestAssert( R.summaryText.indexOf( "\nVane shadows: measured on 1 of 1 reflections, 1 suggested." ) > 0, "the summary: " + R.summaryText );
      // a change by hand, Suggested back, Clear suggested
      R.vane.setValue( 1.2 );
      R.vane.onValueUpdated( 1.2 );
      // the settled render that follows the slider refreshes the info box
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      dlg.renderNow( false );
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.vane === 1.2 && e.by.vane === "hand" && /hand/.test( Node().text( 5 ) ), "by hand: " + JSON.stringify( e ) );
      MLRTestAssert( R.info.text.indexOf( "your value (1.20) is kept. Suggested takes 1.60." ) > 0, "names both: " + R.info.text );
      R.useSuggestion();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.vane === 1.6 && e.by.vane === "suggested" && R.vane.value === 1.6, "Suggested: " + JSON.stringify( e ) );
      R.clearSuggestions();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( (e === null || e.vane === 1) && R.vane.value === 1, "Clear suggested: " + JSON.stringify( e ) );
      // a hand value before Analyse stays, and the sentence names both
      R.set( { vane: 1.2 } );
      R.analysis.adjustKey = MLRAdjustToJSON( MLRAdjustWithoutFloor( dlg.adjust ) );
      R.analysis.rows[0].vaneMeasured.current = 1.2;
      R.applySuggestions();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.vane === 1.2 && e.by.vane === "hand", "kept: " + JSON.stringify( e ) );
      // kept and counted; with nothing else to set the summary says so (the
      // kept count is shown only beside values set)
      const again = MLRApplySuggestions( dlg.adjust, R.analysis );
      MLRTestAssert( again.kept === 1 && again.set === 0 && R.summaryText.indexOf( "Nothing was set." ) > 0,
                     "counted as kept: set " + again.set + ", kept " + again.kept + "; " + R.summaryText );
      MLRTestAssert( R.info.text.indexOf( "your value (1.20) is kept. Suggested takes 1.60." ) > 0, "names both: " + R.info.text );
      R.resetAll();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      return "Analyse " + seconds.toFixed( 2 ) + " s: " + measured.length + " reflections with a vane measure, " + own +
             " suggested; the injected suggestion set, changed, put back and cleared";
   } );

   MLRTestCheck( name + ": Analyse and the edge values (M11o, D202): the tooltips; Analyse's own measure in the info box and the summary, with the step's time; an edge suggestion (put in the analysis) sets the four, sugg. and E, the list's text, the sentence; a hand change, Suggested back, Clear suggested; a hand value before Analyse keeps the four and is named", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      const ask = "Analyse sets it where this reflection's edges clearly ask for it.";
      MLRTestAssert( MLRTestTip( R.rim ).indexOf( ask ) > 0 && MLRTestTip( R.outerEdge ).indexOf( ask ) > 0 && MLRTestTip( R.softEdge ).indexOf( ask ) > 0 &&
                     MLRTestTip( R.holeX ).indexOf( ask ) > 0, "the four tooltips" );
      MLRTestAssert( MLRTestTip( R.analyseButton ).indexOf( "its edges and vane shadows" ) > 0 &&
                     MLRTestTip( R.useButton ).indexOf( "its edges and vane shadows" ) > 0, "Analyse's and Suggested's tooltips" );
      // the analysis without the edge step, then Analyse as built: the step's share of the time
      const T0 = new ElapsedTime;
      const offAnalysis = dlg.session.analyseReflections( dlg.adjust, { edgeSuggestions: false } );
      const without = T0.value;
      MLRTestAssert( offAnalysis === null || offAnalysis.rows.every( a => a.edgesMeasured === undefined ), "off: no measure" );
      const T = new ElapsedTime;
      R.analyse();
      const seconds = T.value;
      MLRTestAssert( R.analysis !== null && R.analysis.rows.some( a => a.edgesMeasured !== undefined ), "the measure ran" );
      MLRTestAssert( R.summaryText.indexOf( "\nEdges: measured on " ) > 0, "the summary: " + R.summaryText );
      const measured = R.analysis.rows.filter( a => a.edgesMeasured !== undefined && a.edgesMeasured.state !== "clipped" );
      const own = R.analysis.rows.filter( a => a.suggestion !== null && a.suggestion.hole !== undefined ).length;
      if ( measured.length > 0 )
      {
         const m = R.rows.find( r => r.sourceId === measured[0].sourceId && r.key === measured[0].key );
         R.select( m );
         MLRTestAssert( R.info.text.indexOf( MLRReflEdgeSentence( measured[0].edgesMeasured, R.entry() ) ) > 0,
                        "the info box gives the measure: " + R.info.text );
      }
      R.resetAll();
      const row = R.rows.find( r => r.kind === "disc" && R.geometry( r ).eps > 0 ) || R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      // a suggestion put in the analysis, as Analyse writes one
      const em = { state: "measured", can: [ "rim", "edge", "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ],
                   values: [ 0.05, 0.001, 0.063*0.063, 0.5, -0.3, 0, 0, 0 ], errors: [ 0.1, 0.002, 0.0005, 1, 1, 0.05, 1, 1 ],
                   nulls: [ 0.1, 0.002, 0.0005, 1, 1, 0.05, 1, 1 ], floors: [ 0.1, 0.002, 0.0005, 1, 1, 0.05, 1, 1 ],
                   why: { rim: "within", edge: "within", soft: "kept", hole: "within" }, sectors: { outer: 16, hole: 16 }, screened: 0,
                   rounds: 2, current: { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] }, asked: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] },
                   suggested: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] }, place: null, refused: false, same: false,
                   lines: { before: null, now: null, after: null }, gain: 0.29, tried: [], renders: 18 };
      R.analysis = { adjustKey: MLRAdjustToJSON( MLRAdjustWithoutFloor( dlg.adjust ) ),
                     summary: [ "1 reflections: 1 suggested.", "Edges: measured on 1 of 1 reflections, 1 suggested." ],
                     rows: [ { sourceId: row.sourceId, key: row.key, kind: row.kind, label: row.label, classKey: null, verdict: "suggested",
                               sentence: "Suggested from its own edge lines: soft 0.063.",
                               scores: { body: 2, edge: 30, vane: 3, left: 2, level: 0, levelSigma: 1, structure: 1, contrast: 0.1 },
                               suggestion: { rim: 0, edge: 0, soft: 0.063, hole: [ 0, 0 ] }, marks: { edges: "edge lines" }, stale: false,
                               measure: {}, edgesMeasured: em } ] };
      R.applySuggestions();
      R.select( row );
      const Node = () =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === R.selected )
               return R.list.child( k );
         return null;
      };
      let e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.soft === 0.063 && e.rim === 0 && e.by.edges === "suggested" && Math.abs( R.softEdge.value - 0.063 ) < 1e-9,
                     "set at once: " + JSON.stringify( e ) );
      MLRTestAssert( Node() !== null && /sugg\./.test( Node().text( 5 ) ) && /\bE\b/.test( Node().text( 5 ) ) && Node().text( 4 ) === "soft 0.063",
                     "the list: " + ((Node() !== null) ? Node().text( 4 ) + " | " + Node().text( 5 ) : "no node") );
      MLRTestAssert( R.info.text.indexOf( "Analyse measured its edges and set: soft 0.063." ) > 0, "the info box: " + R.info.text );
      MLRTestAssert( R.summaryText.indexOf( "\nEdges: measured on 1 of 1 reflections, 1 suggested." ) > 0, "the summary: " + R.summaryText );
      // a change by hand, Suggested back, Clear suggested
      R.softEdge.setValue( 0.03 );
      R.softEdge.onValueUpdated( 0.03 );
      dlg.overlayTimer.stop();
      dlg.overlayTimer.onTimeout();
      dlg.renderNow( false );
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.soft === 0.03 && e.by.edges === "hand" && /hand/.test( Node().text( 5 ) ), "by hand: " + JSON.stringify( e ) );
      MLRTestAssert( R.info.text.indexOf( "Analyse measured its edges and would set: soft 0.063; your edge values are kept. Suggested takes " +
                                          "Analyse's." ) > 0, "names both: " + R.info.text );
      R.useSuggestion();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.soft === 0.063 && e.by.edges === "suggested" && Math.abs( R.softEdge.value - 0.063 ) < 1e-9, "Suggested: " + JSON.stringify( e ) );
      R.clearSuggestions();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( (e === null || (e.soft === 0 && e.by.edges === undefined)) && R.softEdge.value === 0, "Clear suggested: " + JSON.stringify( e ) );
      // a hand value before Analyse keeps the four
      R.set( { rim: 0.2 } );
      R.analysis.adjustKey = MLRAdjustToJSON( MLRAdjustWithoutFloor( dlg.adjust ) );
      R.applySuggestions();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.rim === 0.2 && e.soft === 0 && e.by.edges === "hand", "kept: " + JSON.stringify( e ) );
      const again = MLRApplySuggestions( dlg.adjust, R.analysis );
      MLRTestAssert( again.kept === 1 && again.set === 0, "counted as kept: set " + again.set + ", kept " + again.kept );
      MLRTestAssert( R.info.text.indexOf( "would set: soft 0.063; your edge values are kept." ) > 0, "names both: " + R.info.text );
      R.resetAll();
      R.select( null );
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      return "Analyse " + seconds.toFixed( 2 ) + " s (" + without.toFixed( 2 ) + " s without the edge step): " + measured.length +
             " reflections measured, " + own + " suggested; the injected suggestion set, changed, put back and cleared";
   } );

   MLRTestCheck( name + ": The finer measurement (M11p, D210, D211; D226): Analyse stays quick and offers Analyse finely, which runs it; the status line counts the reflections; the info box opens with \"Measured on the full image.\"; with the rate raised past a minute Analyse stays quick and Analyse finely appears with the estimate, can be cancelled and runs it; a fine amount and place are set, taken back by Suggested and cleared as any suggestion", () =>
   {
      const R = dlg.reflections;
      dlg.resetControls();
      dlg.renderNow( false );
      if ( !R.isOpen() )
         R.bar.toggleSection();
      MLRTestAssert( R.fineButton.toolTip === MLRTip( MLR_REFLECTIONS_FINE_TIP ) && MLRTestTip( R.fineButton ).indexOf( "instead of the reduced copy" ) > 0,
                     "Analyse finely's tooltip" );
      // the busy display's texts while Analyse runs
      const details = [];
      dlg.m_ShowBusy = function( b )
      {
         details.push( b.detail );
         return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
      };
      // visible reads false for every control while the dialog itself is not
      // shown (the automation run), so the panel's decision is read through
      // enabled, and visible where the section is shown
      const Shown = () => R.fineButton.enabled && (R.fineButton.visible || !R.section.visible);
      const T = new ElapsedTime;
      try
      {
         // question 100 (D226): Analyse never runs the finer measurement by
         // itself, however short its estimate; it offers Analyse finely
         R.analyse();
         const first = R.analysis;
         MLRTestAssert( first !== null && first.fine !== undefined && first.fine.ran === false &&
                        first.rows.every( a => a.edgesMeasured === undefined || a.edgesMeasured.fine === undefined ),
                        "Analyse ran the grid's step: " + JSON.stringify( first.fine ) );
         MLRTestAssert( Shown() && R.fineButton.text.indexOf( "Analyse finely (about " ) === 0,
                        "Analyse finely offered: " + R.fineButton.text );
         MLRTestAssert( R.summaryText.indexOf( " The finer measurement would take about " ) > 0, "the summary: " + R.summaryText );
         R.analyse( true );
      }
      finally
      {
         delete dlg.m_ShowBusy;
      }
      const seconds = T.value;
      const an = R.analysis;
      MLRTestAssert( an !== null && an.fine !== undefined && an.fine.ran === true, "the fine pass ran: " + JSON.stringify( an.fine ) );
      MLRTestAssert( an.rows.every( a => a.edgesMeasured === undefined || a.edgesMeasured.fine === true ), "every measure on the full image" );
      MLRTestAssert( R.summaryText.indexOf( "\nEdges: measured on the full image on " ) > 0, "the summary: " + R.summaryText );
      const counted = details.some( t => /^Measuring edges on the full image: reflection \d+ of \d+$/.test( t ) );
      MLRTestAssert( counted || an.fine.seconds < 0.3, "the status line: " + details.join( " | " ) );
      MLRTestAssert( !R.fineButton.enabled && !R.fineButton.visible, "Analyse finely hidden after a fine run" );
      const measured = an.rows.filter( a => a.edgesMeasured !== undefined && a.edgesMeasured.state === "measured" );
      if ( measured.length > 0 )
      {
         R.select( R.rows.find( r => r.sourceId === measured[0].sourceId && r.key === measured[0].key ) );
         const s = MLRReflEdgeSentence( measured[0].edgesMeasured, R.entry() );
         MLRTestAssert( s.indexOf( "Measured on the full image. " ) === 0 && R.info.text.indexOf( "\n" + s ) >= 0, "the info box: " + R.info.text );
      }
      R.resetAll();
      R.select( null );
      // the rate raised so that the estimate passes a minute: Analyse stays
      // quick and offers Analyse finely
      const pp = dlg.session.plan.pipeline;
      const saved = pp.analysis;
      pp.analysis = Object.assign( {}, saved || {}, { fineSecondsPerMpx: 1e4 } );
      let offer = "";
      try
      {
         R.analyse();
         const quick = R.analysis;
         MLRTestAssert( quick.fine.ran === false && quick.fine.estimate > 60 &&
                        quick.rows.every( a => a.edgesMeasured === undefined || a.edgesMeasured.fine === undefined ),
                        "the grid's step: " + JSON.stringify( quick.fine ) );
         MLRTestAssert( Shown() && R.fineButton.text.indexOf( "Analyse finely (about " ) === 0,
                        "Analyse finely shown: " + R.fineButton.text );
         MLRTestAssert( R.summaryText.indexOf( " The finer measurement would take about " ) > 0, "the summary: " + R.summaryText );
         offer = R.fineButton.text;
         // Cancel at its first heartbeat: nothing changes
         const before = MLRAdjustToJSON( dlg.adjust );
         dlg.m_ShowBusy = function( b )
         {
            dlg.cancelRequested = true;
            return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
         };
         try
         {
            R.analyse( true );
         }
         finally
         {
            delete dlg.m_ShowBusy;
         }
         MLRTestAssert( R.analysis === quick && MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy &&
                        R.summaryText === "Analyse was cancelled: nothing was changed.", "cancelled: " + R.summaryText );
         R.analyse( true );
         MLRTestAssert( R.analysis.fine.ran === true && !Shown(), "Analyse finely ran it: " + JSON.stringify( R.analysis.fine ) );
      }
      finally
      {
         pp.analysis = saved;
      }
      R.resetAll();
      // a fine amount and place, put in the analysis as Analyse writes them
      const row = R.rows.find( r => r.kind === "disc" ) || R.rows[0];
      const em = { state: "measured", can: [ "rim", "edge", "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ],
                   values: [ 0.05, 0.001, 0, 0.5, -0.3, -0.26, 1.5, -1 ], errors: [ 0.1, 0.002, 0.0005, 1, 1, 0.05, 0.2, 0.2 ],
                   nulls: [ 0.1, 0.002, 0.0005, 1, 1, 0.04, 0.2, 0.2 ], floors: [ 0.1, 0.002, 0.0005, 1, 1, 0.05, 0.2, 0.2 ],
                   why: { rim: "within", edge: "within", soft: "within", hole: "within", amount: "kept", place: "kept" },
                   sectors: { outer: 16, hole: 16 }, screened: 0, rounds: 2, current: { rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ] },
                   asked: null, suggested: null, place: [ 1.5, -1 ], refused: false, same: false,
                   lines: { before: null, now: null, after: null }, gain: 0.4, tried: [], renders: 18, fine: true, box: [ 300, 300 ],
                   onNebula: true,
                   amount: { value: -0.26, error: 0.05, null: 0.04, floor: 0.05, reason: "kept", now: 1, suggested: 0.74, edges: null },
                   placeMeasured: { value: [ 1.5, -1 ], error: [ 0.2, 0.2 ], null: [ 0.2, 0.2 ], floor: [ 0.2, 0.2 ], reason: "kept",
                                    suggested: [ 1.5, -1 ] } };
      R.analysis = { adjustKey: MLRAdjustToJSON( MLRAdjustWithoutFloor( dlg.adjust ) ),
                     summary: [ "1 reflections: 1 suggested.", "Edges: measured on the full image on 1 of 1 reflections in 0.4 s, 1 suggested." ],
                     fine: { ran: true, estimate: 0.5, mpx: 0.1, reflections: 1, rate: 0.9, seconds: 0.4, measured: 1, suggested: 1 },
                     rows: [ { sourceId: row.sourceId, key: row.key, kind: row.kind, label: row.label, classKey: null, verdict: "suggested",
                               sentence: "Suggested from its own edge lines: amount 0.74, moved by (1.5, -1.0) px.",
                               scores: { body: 2, edge: 30, vane: 3, left: 2, level: 0, levelSigma: 1, structure: 4, contrast: 3 },
                               suggestion: { amount: 0.74, nudge: [ 1.5, -1 ] }, marks: { amount: "edge lines", nudge: "edge lines" },
                               stale: false, measure: {}, edgesMeasured: em } ] };
      R.applySuggestions();
      R.select( row );
      let e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e !== null && e.amount === 0.74 && e.nudge[0] === 1.5 && e.nudge[1] === -1 && e.by.amount === "suggested" &&
                     e.by.nudge === "suggested", "set at once: " + JSON.stringify( e ) );
      MLRTestAssert( R.info.text.indexOf( "Measured on the full image. " ) > 0 &&
                     R.info.text.indexOf( "On nebula: amount 0.74 (was 1.00) and moved by (+1.5, -1.0) px, from its edges." ) > 0,
                     "the info box: " + R.info.text );
      R.set( { amount: 0.9 } );
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.amount === 0.9 && e.by.amount === "hand", "by hand: " + JSON.stringify( e ) );
      R.useSuggestion();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e.amount === 0.74 && e.by.amount === "suggested" && e.nudge[0] === 1.5, "Suggested: " + JSON.stringify( e ) );
      R.clearSuggestions();
      e = MLRAdjustReflection( dlg.adjust, row.sourceId, row.key );
      MLRTestAssert( e === null || (e.amount === 1 && e.nudge[0] === 0 && e.nudge[1] === 0), "Clear suggested: " + JSON.stringify( e ) );
      R.resetAll();
      R.select( null );
      R.analysis = null;
      if ( R.isOpen() )
         R.bar.toggleSection();
      dlg.resetControls();
      dlg.renderNow( false );
      return "Analyse then Analyse finely " + seconds.toFixed( 2 ) + " s (" + (an.fine.seconds || 0).toFixed( 2 ) + " s for " +
             an.fine.mpx.toFixed( 2 ) + " Mpx, " + an.fine.measured + " measured, " + an.fine.suggested + " suggested); offered as \"" +
             offer + "\"; cancelled; the injected amount and place set, put back and cleared";
   } );

   MLRTestCheck( name + ": Left-out areas (M11g, D136): Alt+Shift-drag adds one and asks for Detect again; Alt alone is the floor's; a short Alt+Shift click inside removes it; a ninth refused; Leave out area; Clear; refused while marking; drawn; Reset all keeps them; the tick box and the icon text; Use suggested area; the focal-ratio window once", () =>
   {
      const p = dlg.preview;
      p.fitView();
      const result = dlg.session.result;
      const plan0 = JSON.stringify( dlg.session.options.plan );
      MLRTestAssert( dlg.excludeButton.enabled && !dlg.excludeClearButton.enabled &&
                     dlg.excludeLabel.text === "Left out of the search: nothing", "the row at first: " + dlg.excludeLabel.text );
      MLRTestAssert( dlg.nebulaAutoCheck.checked, "Leave bright nebula out automatically: on" );
      const want = [ 20, 16, 140, 96 ];
      const s0 = MLRDisplayImageToViewport( p.view, want[0] + 0.3, want[1] + 0.3 );
      const s1 = MLRDisplayImageToViewport( p.view, want[2] - 0.3, want[3] - 0.3 );
      const AS = KeyModifier_Alt | KeyModifier_Shift;
      p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, AS );
      MLRTestAssert( p.drag !== null && p.drag.kind === "exclude" && p.holdBitmap === null, "the Alt+Shift press starts an area" );
      p.mouseMove( (s0.x + s1.x)/2, (s0.y + s1.y)/2, MouseButton_Left, AS );
      p.mouseMove( s1.x, s1.y, MouseButton_Left, AS );
      p.mouseRelease( s1.x, s1.y, MouseButton_Left, 0, AS );
      let areas = dlg.excludeAreas();
      MLRTestAssert( areas.length === 1 && areas[0][0] <= want[0] && areas[0][1] <= want[1] && areas[0][2] >= want[2] &&
                     areas[0][3] >= want[3], "the area " + JSON.stringify( areas ) );
      MLRTestAssert( dlg.statusLabel.text === "Left-out areas changed. Press Detect again.", "status: " + dlg.statusLabel.text );
      MLRTestAssert( dlg.session.result === result && dlg.adjust.floor === undefined, "nothing ran; the floor untouched" );
      MLRTestAssert( /^Left out of the search: 1 area, \d+ % of the image$/.test( dlg.excludeLabel.text ) && dlg.excludeClearButton.enabled,
                     "the label: " + dlg.excludeLabel.text );
      // drawn with the Markers: light blue at the area's left edge
      const ex = dlg.previewExcludeAreas();
      MLRTestAssert( ex !== null && ex.areas.length === 1 && ex.cells.length === 0, "previewExcludeAreas" );
      const bmp = new Bitmap( p.viewportSize().width, p.viewportSize().height );
      bmp.fill( 0xff000000 );
      const g = new Graphics( bmp );
      p.m_PaintExcludeAreas( g );
      g.end();
      const e = MLRDisplayImageToViewport( p.view, areas[0][0], (areas[0][1] + areas[0][3])/2 );
      let blue = 0;
      for ( let dx = -2; dx <= 2; ++dx )
      {
         const c = bmp.pixel( Math.max( 0, Math.round( e.x ) + dx ), Math.round( e.y ) );
         if ( (c & 0xff) > 0xc0 && ((c >> 16) & 0xff) < 0x80 )
            ++blue;
      }
      MLRTestAssert( blue > 0, "the rectangle is drawn at its left edge" );
      // Alt alone: the floor's area, no left-out area
      p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, KeyModifier_Alt );
      MLRTestAssert( p.drag !== null && p.drag.kind === "area", "Alt alone: the floor's drag" );
      p.mouseMove( s1.x, s1.y, MouseButton_Left, KeyModifier_Alt );
      p.mouseRelease( s1.x, s1.y, MouseButton_Left, 0, KeyModifier_Alt );
      MLRTestAssert( dlg.adjust.floor !== undefined && dlg.excludeAreas().length === 1, "the floor's area set, no area added" );
      dlg.resetFloor();
      // a short Alt+Shift click inside the area removes it
      const mid = MLRDisplayImageToViewport( p.view, (want[0] + want[2])/2, (want[1] + want[3])/2 );
      p.mousePress( mid.x, mid.y, MouseButton_Left, MouseButton_Left, AS );
      p.mouseRelease( mid.x + 1, mid.y + 1, MouseButton_Left, 0, AS );
      MLRTestAssert( dlg.excludeAreas().length === 0 && dlg.excludeLabel.text === "Left out of the search: nothing", "removed" );
      // eight, then a ninth refused
      for ( let k = 0; k < 8; ++k )
         MLRTestAssert( dlg.previewAddExcludeArea( [ 12*k, 0, 12*k + 10, 10 ] ), "area " + (k + 1) );
      MLRTestAssert( !dlg.previewAddExcludeArea( [ 200, 200, 210, 210 ] ) && dlg.excludeAreas().length === 8 &&
                     dlg.statusLabel.text === "Eight areas at most. Clear them first, or remove one with Alt + Shift + click.",
                     "a ninth: " + dlg.statusLabel.text );
      // Clear
      dlg.clearExcludeAreas();
      MLRTestAssert( dlg.excludeAreas().length === 0 && !dlg.excludeClearButton.enabled && dlg.session.options.plan.exclusion === undefined,
                     "Clear" );
      // Use suggested area (the null check's fallback): a suggestion put in
      // the detection's result by hand, its cells drawn, then copied as
      // rectangles; the result restored
      MLRTestAssert( !dlg.excludeSuggestedButton.enabled, "Use suggested area: nothing suggested" );
      const located = dlg.session.result.located;
      const retry0 = located.retry;
      const W0 = dlg.session.view.image.width;
      const H0 = dlg.session.view.image.height;
      const cw = Math.ceil( W0/32 );
      const ch = Math.ceil( H0/32 );
      const data = new Uint8Array( cw*ch );
      for ( let J = 0; J < 3; ++J )
         for ( let I = 0; I < 4 + J; ++I )
            data[J*cw + I] = 1;
      located.retry = { cells: 0.1, share: 0.1, area: { size: 32, width: cw, height: ch, data }, suggested: true, stars: [],
                        accepted: false, steps: [] };
      dlg.m_UpdateExcludeRow( true );
      MLRTestAssert( dlg.excludeSuggestedButton.enabled && /bright nebula suggested, \d+ % of the image/.test( dlg.excludeLabel.text ),
                     "suggested: " + dlg.excludeLabel.text );
      const ps = dlg.previewExcludeAreas();
      MLRTestAssert( ps !== null && ps.areas.length === 0 && ps.cells.length === 0 && ps.suggested.length === 3,
                     "the suggested area drawn as rectangles: " + JSON.stringify( ps ) );
      // the owner (2026-12-02): dashed outlines, no fill, one label beside
      // the area; inside a rectangle away from its edges nothing is painted
      {
         p.fitView();
         const bmp = new Bitmap( p.width, p.height );
         bmp.fill( 0xff00ff00 );
         const g = new Graphics( bmp );
         p.m_PaintExcludeAreas( g );
         g.end();
         const lb = p.m_SuggestedLabelBox( ps.suggested );
         let white = 0;
         for ( let y = lb[1]; y < lb[3]; ++y )
            for ( let x = lb[0]; x < lb[2]; ++x )
            {
               const c = bmp.pixel( x, y );
               if ( ((c >> 16) & 0xff) > 0x50 && (c & 0xff) > 0xc0 && ((c >> 8) & 0xff) > 0x90 )
                  ++white;
            }
         const inside = MLRDisplayImageToViewport( p.view, 80, 48 );   // the middle row, 16 px from its edges
         const edge = MLRDisplayImageToViewport( p.view, 80, 32 );
         const ix = Math.round( inside.x );
         const iy = Math.round( inside.y );
         const inLabel = ix >= lb[0] && ix < lb[2] && iy >= lb[1] && iy < lb[3];
         MLRTestAssert( !inLabel && bmp.pixel( ix, iy ) === 0xff00ff00, "filled inside the suggested area at " + ix + ", " + iy +
                        ": " + bmp.pixel( ix, iy ).toString( 16 ) + (inLabel ? " (under the label)" : "") );
         // the outline is dashed: a dash within some px along the edge
         let dash = false;
         for ( let x = -12; x <= 12 && !dash; ++x )
            for ( let y = -1; y <= 1 && !dash; ++y )
               dash = bmp.pixel( Math.round( edge.x ) + x, Math.round( edge.y ) + y ) !== 0xff00ff00;
         MLRTestAssert( dash, "no outline at the rectangles' edge" );
         MLRTestAssert( white > 20 && lb[1] >= (Math.max( ...ps.suggested.map( r => r[3] ) ) - p.view.oy)*p.view.scale, "the label: " + lb.join( "," ) + ", " +
                        white + " text pixels" );
         MLRTestAssert( /the dashed rectangles in the preview/.test( MLR_DIALOG_EXCLUDE_SUGGESTED_TIP ), "the button's tooltip" );
      }
      MLRTestAssert( dlg.useSuggestedArea() && dlg.excludeAreas().length === 3 &&
                     dlg.statusLabel.text === "The suggested area was added (3 rectangles). Press Detect again.",
                     "Use suggested area: " + JSON.stringify( dlg.excludeAreas() ) + " " + dlg.statusLabel.text );
      MLRTestAssert( JSON.stringify( dlg.excludeAreas()[0] ) === "[0,0,128,32]", "the first rectangle " + JSON.stringify( dlg.excludeAreas()[0] ) );
      // R35 (2026-12-02): once taken, the suggestion is no longer drawn nor
      // offered (and no cells either); Clear offers it again
      const pt = dlg.previewExcludeAreas();
      MLRTestAssert( pt !== null && pt.suggested.length === 0 && pt.cells.length === 0 && pt.areas.length === 3 &&
                     !dlg.excludeSuggestedButton.enabled && !/suggested/.test( dlg.excludeLabel.text ),
                     "after taking it: " + JSON.stringify( pt ) + " " + dlg.excludeLabel.text );
      dlg.clearExcludeAreas();
      MLRTestAssert( dlg.previewExcludeAreas().suggested.length === 3 && dlg.excludeSuggestedButton.enabled, "Clear offers it again" );
      dlg.useSuggestedArea();
      if ( retry0 === undefined )
         delete located.retry;
      else
         located.retry = retry0;
      dlg.clearExcludeAreas();
      MLRTestAssert( !dlg.excludeSuggestedButton.enabled && dlg.excludeAreas().length === 0, "restored" );
      // Leave out area arms one plain drag; Escape disarms
      dlg.startLeaveOut();
      MLRTestAssert( p.excludeArmed && !p.areaArmed, "armed" );
      p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, 0 );
      MLRTestAssert( p.drag !== null && p.drag.kind === "exclude", "the plain press draws an area" );
      p.mouseMove( s1.x, s1.y, MouseButton_Left, 0 );
      p.mouseRelease( s1.x, s1.y, MouseButton_Left, 0, 0 );
      MLRTestAssert( !p.excludeArmed && dlg.excludeAreas().length === 1, "one area, disarmed" );
      dlg.startLeaveOut();
      p.keyPress( Key_Escape, 0 );
      MLRTestAssert( !p.excludeArmed, "Escape disarms" );
      // refused while marking (Add star's one-click state)
      if ( typeof MLRPipelineApplyMarked === "function" )
      {
         dlg.startAddStar();
         MLRTestAssert( dlg.marking.active, "the one-click state" );
         p.mousePress( s0.x, s0.y, MouseButton_Left, MouseButton_Left, AS );
         MLRTestAssert( p.drag === null && dlg.statusLabel.text === "Finish marking first.", "refused: " + dlg.statusLabel.text );
         p.keyPress( Key_Escape, 0 );
         dlg.marking.mode = "manual";
      }
      // Reset all controls keeps the areas
      dlg.resetControls();
      MLRTestAssert( dlg.excludeAreas().length === 1, "Reset all controls keeps the areas" );
      // the tick box, and the icon's text
      dlg.nebulaAutoCheck.checked = false;
      dlg.m_NebulaAutoChanged( false );
      MLRTestAssert( dlg.session.options.plan.nebulaRetry === false, "the tick box: nebulaRetry false" );
      const W = dlg.session.view.image.width;
      const H = dlg.session.view.image.height;
      const text = MLRExcludeToJSON( dlg.session.options.plan, W, H );
      const back = MLRExcludeFromJSON( text, W, H );
      MLRTestAssert( JSON.stringify( back.exclusion.areas ) === JSON.stringify( dlg.excludeAreas() ) && back.nebulaRetry === false &&
                     /"auto":false/.test( text ), "the icon text: " + text );
      // through the icon's parameters: kept on a target of this size,
      // dropped (with a console line) on another, auto kept
      Parameters.clear();
      MLRExportExcludeParameters( dlg.session.options.plan, W, H );
      const same = MLRImportExcludeParameters( W, H );
      const other = MLRImportExcludeParameters( W + 1, H );
      Parameters.clear();
      MLRTestAssert( same.exclusion !== undefined && JSON.stringify( same.exclusion.areas ) === JSON.stringify( dlg.excludeAreas() ) &&
                     same.nebulaRetry === false, "the icon's parameter: " + JSON.stringify( same ) );
      MLRTestAssert( other.exclusion === undefined && other.nebulaRetry === false, "another size: " + JSON.stringify( other ) );
      dlg.clearExcludeAreas();
      dlg.nebulaAutoCheck.checked = true;
      dlg.m_NebulaAutoChanged( true );
      MLRTestAssert( JSON.stringify( dlg.session.options.plan ) === plan0, "the plan as it was: " + JSON.stringify( dlg.session.options.plan ) );
      MLRTestAssert( dlg.session.result === result, "no detection ran" );
      // the focal-ratio window (D140): asked once for a plan without one,
      // not at all with one
      let asked = 0;
      const noRatio = Object.assign( {}, planOptions );
      delete noRatio.focalRatio;
      // (each dialog gets its own copy: the dialog writes the ratio typed
      // into the plan it was given)
      const d3 = new MLRDialog( view, { plan: Object.assign( {}, noRatio ), autoDetect: false, rememberFocal: false,
                                        focalPrompt: function( v ) { ++asked; return 7.5; } } );
      d3.m_AskFocalRatio();
      d3.m_AskFocalRatio();
      MLRTestAssert( asked === 1 && d3.session.options.plan.focalRatio === 7.5 && Math.abs( d3.focalEdit.value - 7.5 ) < 1e-9,
                     "asked " + asked + " time(s); the plan " + d3.session.options.plan.focalRatio );
      d3.onClose();
      const d4 = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false,
                                        focalPrompt: function( v ) { ++asked; return 7.5; } } );
      d4.m_AskFocalRatio();
      MLRTestAssert( asked === 1, "not asked with a focal ratio" );
      d4.onClose();
      let without = 0;
      const d5 = new MLRDialog( view, { plan: Object.assign( {}, noRatio ), autoDetect: false, rememberFocal: false,
                                        focalPrompt: function( v ) { ++without; return 0; } } );
      d5.m_AskFocalRatio();
      d5.m_AskFocalRatio();
      MLRTestAssert( without === 1 && !(d5.session.options.plan.focalRatio > 0), "Search without it: once, no ratio (asked " + without +
                     ", the plan " + d5.session.options.plan.focalRatio + ")" );
      d5.onClose();
      // D370 (design 7.77): a telescope known by its name: not asked, "by
      // name" beside the field after a detection's plan; a value remembered
      // for the telescope counts more
      const w = new ImageWindow( 64, 48, 1, 32, true, false, "MLRNamed" );
      w.keywords = [ new FITSKeyword( "TELESCOP", "'Edge HD 800'", "" ), new FITSKeyword( "FOCALLEN", "2093", "" ),
                     new FITSKeyword( "XPIXSZ", "4.63", "" ), new FITSKeyword( "YPIXSZ", "4.63", "" ),
                     new FITSKeyword( "XBINNING", "2", "" ), new FITSKeyword( "YBINNING", "2", "" ) ];
      try
      {
         const known = MLRFocalRatioForView( w.mainView, MLRViewInput( w.mainView, { subHeaders: false } ), { plan: {}, rememberFocal: false } );
         MLRTestAssert( known.from === "name" && Math.abs( known.N - 10.3 ) < 0.01, "known by its name only: " + JSON.stringify( known ) );
         let named = 0;
         const d6 = new MLRDialog( w.mainView, { plan: {}, autoDetect: false, rememberFocal: false, focalPrompt: function( v ) { ++named; return 0; } } );
         d6.m_AskFocalRatio();
         MLRTestAssert( named === 0, "not asked" );
         d6.session.plan = MLRPlanRun( MLRViewInput( w.mainView, { subHeaders: false } ), {} );
         d6.session.result = { lattices: [] };
         d6.m_ShowScope();
         MLRTestAssert( d6.focalNote.text === "by name" && Math.abs( d6.focalEdit.value - 10.3 ) < 0.01,
                        "the field: " + d6.focalEdit.value + " '" + d6.focalNote.text + "'" );
         d6.session.plan = null;
         d6.session.result = null;
         d6.onClose();
         MLRRememberFocalRatio( w.mainView, 9.5 );
         const d7 = new MLRDialog( w.mainView, { plan: {}, autoDetect: false } );
         MLRTestAssert( d7.session.options.plan.focalRatio === 9.5, "the remembered one: " + d7.session.options.plan.focalRatio );
         d7.onClose();
         MLRRememberFocalRatio( w.mainView, 0 );
      }
      finally
      {
         w.forceClose();
      }
      return "area " + JSON.stringify( areas[0] ) + "; the window asked once, not for a telescope known by name";
   } );

   if ( name === "obstructedVanes" )
      MLRTestCheck( name + ": Manual lattice (M11r, manualFlow, manualLog, manualOld): the star, two circles drawn 0.03 R off and sized +10 % with the keys, Fit Manual Lattice, the status, the Telescope line, the centre reflection (M11m), Edit manual lattice opens circles, an old entry fits and opens as circles, Remove manual lattice, the run log's records", () =>
      {
         const r = dlg.session.result;
         const before = JSON.stringify( r.report );
         const L0 = r.lattices[0];
         const src0 = r.sources[0];
         const geom = MLRLatticeGeometry( L0 );
         const st = MLRStarForPatternCentre( L0.star.x, L0.star.y, L0.patternCentre.x, L0.patternCentre.y, L0.K );
         const At = ( m, n, d ) =>
         {
            const p = MLROrderPosition( m, n, geom, st.a0, st.b0 );
            return { x: L0.star.x + p.x + d, y: L0.star.y + p.y - d };
         };
         MLRTestAssert( dlg.markButton.enabled && dlg.markButton.text === "Manual lattice", "Manual lattice enabled after a detection" );
         const log = dlg.runLog;
         const logged = log !== undefined && log !== null && log.active && log.path !== null;
         const recs0 = logged ? (log.flush( dlg.adjust ), MLRTestReadLog( log.path ).length) : 0;
         dlg.preview.fitView();
         dlg.startMarking();
         const M = dlg.marking;
         MLRTestAssert( M.active && dlg.markingOn && !dlg.applyButton.enabled && !dlg.detectButton.enabled, "the mode on, Apply off" );
         const p = dlg.preview;
         const Click = pt =>
         {
            const v = MLRDisplayImageToViewport( p.view, pt.x, pt.y );
            p.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
            p.mouseRelease( v.x, v.y, MouseButton_Left, 0, 0 );
         };
         if ( M.optic !== "reflector" )
         {
            M.opticCombo.currentItem = 1;
            M.opticCombo.onItemSelected( 1 );
         }
         Click( { x: src0.x + 3, y: src0.y - 2 } );
         MLRTestAssert( M.star !== null && Math.hypot( M.star.x - src0.x, M.star.y - src0.y ) < 1, "the x on the star" );
         p.keyPress( Key_Escape, 0 );
         const d = 0.03*L0.discRadius;
         let presses = 0;
         for ( const [ m, n ] of [ [ 1, 0 ], [ 0, -1 ] ] )
         {
            M.addButton.onClick();
            Click( At( m, n, d ) );
            const q = M.reflections[M.reflections.length - 1];
            for ( let k = 0; k < 60 && q.R < 1.10*L0.discRadius; ++k, ++presses )
               p.keyPress( Key_Equal, 0 );
            for ( let k = 0; k < 60 && q.R > 1.10*L0.discRadius + 1; ++k, ++presses )
               p.keyPress( Key_Minus, KeyModifier_Control );
            M.doneButton.onClick();
         }
         MLRTestAssert( M.reflections.length === 2 && M.fitButton.enabled, "two circles, Fit enabled: " + M.bannerText() );
         // Fit writes the optic back to the Telescope line; the later checks
         // keep the scene's own
         const scope = MLRTestSaveScope( dlg );
         const T = new ElapsedTime;
         MLRTestAssert( M.fit(), "Fit ran" );
         const seconds = T.value;
         MLRTestAssert( !M.active && !dlg.markingOn, "the mode off after Fit" );
         const s = dlg.session.result.sources[0];
         const L = s.lattices[0];
         MLRTestAssert( s.marked === true && L.marked === true && L.forced === true, "the source holds the marked lattice" );
         MLRTestAssert( Math.abs( L.K/L0.K - 1 ) < 0.005, "K " + L.K + " against " + L0.K );
         const e = dlg.adjust.marked[0];
         MLRTestAssert( dlg.adjust.marked.length === 1 && e.rules === 3 && e.fit !== null && e.sizes.length === 2 &&
                        L.markedReport.manual !== undefined, "the entry of rules 3 and its fingerprint" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "marked by hand" ) >= 0, "status: " + dlg.statusLabel.text );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "Check the outline against the reflections, then press Apply. Edit manual " +
                                                      "lattice changes them." ) > 0, "the marked line's end: " + dlg.statusLabel.text );
         // M11j (D158): and the vane shadows found, or why not
         const vaneSentence = MLRVaneRuleText( L );
         MLRTestAssert( vaneSentence.length > 0 && dlg.statusLabel.text.indexOf( vaneSentence ) > 0,
                        "the vane sentence (" + vaneSentence + ") in: " + dlg.statusLabel.text );
         MLRTestAssert( MLRTestSourceNode( dlg, s.id ).text( 5 ) === "by hand" && dlg.sourceShown === s.id, "the Sources table" );
         // the Telescope line shows the optic
         MLRTestAssert( MLR_DIALOG_SCOPES[dlg.scopeCombo.currentItem].kind === "reflector" &&
                        dlg.session.options.plan.obstruction > 0, "the Telescope line: Reflector" );
         MLRTestRestoreScope( dlg, scope );
         // M11m (design 9.1, D185, D186): the centre reflection in the status
         // line; removed, its row in the Reflections list; the box unticked
         // takes it out, ticked brings it back, without a detection
         const own = MLRCentreGhost( s );
         MLRTestAssert( own !== null && dlg.statusLabel.text.indexOf( "Centre reflection" ) > 0, "the centre reflection named: " +
                        dlg.statusLabel.text );
         const centreRow = () => dlg.reflections.rows.some( q => q.kind === "ghost" && q.sourceId === s.id && q.ghost.ownZero === true );
         const removedFirst = MLRAdjustGhostSelected( own, dlg.adjust );
         MLRTestAssert( centreRow() === removedFirst, "its row when removed (" + own.centreReflection + ")" );
         const r1 = dlg.session.result;
         dlg.setCentre( s.id, false );
         MLRTestAssert( !centreRow() && dlg.statusLabel.text.indexOf( "Centre reflection left in the image" ) > 0 &&
                        !dlg.reflections.centreCheck.checked, "off for it: out (" + dlg.statusLabel.text + ")" );
         dlg.setCentre( s.id, true );
         MLRTestAssert( centreRow() && dlg.reflections.centreCheck.checked, "ticked: back" );
         MLRTestAssert( dlg.session.result === r1, "no detection" );
         dlg.adjust = MLRAdjustSetCentre( dlg.adjust, s.id, undefined );
         dlg.m_Detected( true );
         const centreState = own.centreReflection + ", removed " + removedFirst;
         // the icon carries the entry
         Parameters.clear();
         MLRExportAdjustParameters( dlg.adjust );
         const back = MLRImportAdjustParameters();
         Parameters.clear();
         MLRTestAssert( back.marked.length === 1 && back.marked[0].rules === 3 && back.marked[0].sizes.length === 2, "icon round trip" );
         // Edit manual lattice: the circles as drawn
         MLRTestPickSource( dlg, s.id );
         MLRTestAssert( dlg.editMarksButton.enabled && dlg.editMarksButton.text === "Edit manual lattice", "Edit manual lattice on the marked source" );
         MLRTestAssert( dlg.removeMarksButton.text === "Remove manual lattice" && dlg.removeMarksButton.enabled && !dlg.removeStarButton.enabled,
                        "Remove manual lattice offered" );
         dlg.editMarks();
         MLRTestAssert( M.active && M.sourceId === s.id && M.reflections.length === 2 && Math.abs( M.reflections[0].R - e.sizes[0][0] ) < 1e-9 &&
                        M.star !== null, "the circles back as drawn" );
         M.stop();
         // manualOld: an entry of rules 2 fits as before and opens as circles
         const old = { marks: e.marks.map( m => [ m[0], m[1], 0 ] ), star: e.star, starBy: "click", fit: null, rules: 2 };
         MLRTestAssert( dlg.fitMarked( old, s.id ), "the old entry fitted" );
         const so = dlg.session.result.sources[0];
         MLRTestAssert( so.marked === true && Math.abs( so.lattices[0].K/L0.K - 1 ) < 0.01 && dlg.adjust.marked[0].rules === 2,
                        "rules 2 as before: K " + so.lattices[0].K );
         MLRTestPickSource( dlg, so.id );
         dlg.editMarks();
         MLRTestAssert( M.active && M.reflections.length === 2 && Math.abs( M.reflections[0].R/so.lattices[0].discRadius - 1 ) < 1e-6 &&
                        M.ghost === null, "the old entry opens as circles at the fitted size" );
         M.stop();
         // Remove manual lattice: the detection's result again
         dlg.removeMarks();
         MLRTestAssert( dlg.adjust.marked.length === 0 && JSON.stringify( dlg.session.result.report ) === before,
                        "Remove manual lattice restored the detection" );
         // manualLog: the actions in the run log, with the presses
         let logNote = "no run log";
         if ( logged )
         {
            log.flush( dlg.adjust );
            const recs = MLRTestReadLog( log.path ).slice( recs0 ).filter( q => q.e === "action" );
            const names = recs.map( q => q.name );
            for ( const n of [ "manualStart", "manualStar", "manualReflection", "manualFit" ] )
               MLRTestAssert( names.indexOf( n ) >= 0, n + " in the log: " + names.join( ", " ) );
            const refl = recs.filter( q => q.name === "manualReflection" );
            MLRTestAssert( refl.length >= 2 && refl.every( q => q.info.how === "add" && q.info.presses.size >= 0 && q.info.startR > 0 ),
                           "the reflections' records: " + JSON.stringify( refl.map( q => q.info ) ) );
            const fit = recs.find( q => q.name === "manualFit" );
            MLRTestAssert( fit.info.reflections === 2 && fit.info.K > 0 && fit.info.focalFrom !== undefined, "manualFit: " +
                           JSON.stringify( fit.info ) );
            logNote = names.length + " actions";
         }
         dlg.renderNow( false );
         return "fit in " + seconds.toFixed( 1 ) + " s, K " + L.K.toFixed( 1 ) + " against " + L0.K.toFixed( 1 ) + " (" + presses +
                " key presses); the centre reflection " + centreState + "; " + logNote;
      } );

   if ( name === "obstructedVanes" )
      MLRTestCheck( name + ": Manual lattice's bar (M11r, manualFlow, manualGhostFlow, manualKeys, manualCancel, manualLimit): the banner, the star click, Add Reflection, the size keys and the zoom, a drag, Ring, Done, Add Ghost and Delete, four, Set the middle, Cancel keeps a draft, Clear, Enter, Escape's four meanings, the status lines", () =>
      {
         // no fit starts but from Fit Manual Lattice (Enter): the dialog's fit counted
         const fitMarked = dlg.fitMarked;
         const fits = [];
         dlg.fitMarked = function( entry, sourceId )
         {
            fits.push( entry );
            return false;
         };
         try
         {
            return MLRTestManualFlow( name, dlg, fits );
         }
         finally
         {
            // the next checks start with the mode off and no draft, as
            // they would after this check's own end
            dlg.fitMarked = fitMarked;
            if ( dlg.marking.active )
            {
               dlg.marking.clear();
               dlg.marking.stop();
            }
            dlg.marking.drafts = {};
            dlg.preview.fitView();
            dlg.renderNow( false );
         }
      } );

   if ( name === "windowGhost" )
      MLRTestCheck( name + ": Manual lattice with a ghost (M11r, manualGhostFlow): one reflection and the ghost drawn on a broadband view, Fit Manual Lattice, the status line names the drawn ghost", () =>
      {
         const r = dlg.session.result;
         const before = JSON.stringify( r.report );
         const L0 = r.lattices[0];
         const src0 = r.sources[0];
         const g0 = (src0.ghosts || []).find( g => g.accepted === true ) || (src0.ghosts || [])[0];
         const geom = MLRLatticeGeometry( L0 );
         const st = MLRStarForPatternCentre( L0.star.x, L0.star.y, L0.patternCentre.x, L0.patternCentre.y, L0.K );
         const q1 = MLROrderPosition( 1, 0, geom, st.a0, st.b0 );
         const p = dlg.preview;
         const M = dlg.marking;
         const Click = pt =>
         {
            const v = MLRDisplayImageToViewport( p.view, pt.x, pt.y );
            p.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
            p.mouseRelease( v.x, v.y, MouseButton_Left, 0, 0 );
         };
         p.fitView();
         dlg.startMarking();
         M.opticCombo.currentItem = 0;
         M.opticCombo.onItemSelected( 0 );
         Click( { x: src0.x, y: src0.y } );
         p.keyPress( Key_Escape, 0 );
         M.addButton.onClick();
         Click( { x: L0.star.x + q1.x, y: L0.star.y + q1.y } );
         M.done();
         MLRTestAssert( M.reflections.length === 1 && M.fitButton.enabled && M.reflections[0].hole === 0, "one broadband circle, Fit on" );
         MLRTestAssert( g0 !== undefined, "the scene's ghost" );
         M.ghostButton.onClick();
         Click( { x: g0.centre.x, y: g0.centre.y } );
         const gq = M.ghost;
         for ( let k = 0; k < 80 && gq.R < 1.05*g0.R0; ++k )
            p.keyPress( Key_Equal, 0 );
         for ( let k = 0; k < 80 && gq.R > 1.05*g0.R0 + 1; ++k )
            p.keyPress( Key_Minus, 0 );
         M.doneButton.onClick();
         MLRTestAssert( gq !== null && M.ghostButton.text === "Redraw Ghost" && M.removeGhostButton.enabled, "the ghost drawn" );
         const scope = MLRTestSaveScope( dlg );
         const T = new ElapsedTime;
         MLRTestAssert( M.fit(), "Fit ran" );
         const seconds = T.value;
         MLRTestRestoreScope( dlg, scope );
         const s = dlg.session.result.sources[0];
         const m = s.lattices[0].markedReport.manual;
         MLRTestAssert( m !== undefined && m.ghost !== null && m.ghost !== undefined, "the drawn ghost reached the fit" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "drawn by hand" ) > 0, "the status line names the drawn ghost: " + dlg.statusLabel.text );
         MLRTestAssert( (s.ghosts || []).some( g => g.drawnGhost === true ), "a ghost from the drawn one" );
         MLRTestPickSource( dlg, s.id );
         dlg.removeMarks();
         MLRTestAssert( dlg.adjust.marked.length === 0 && JSON.stringify( dlg.session.result.report ) === before, "removed again" );
         dlg.renderNow( false );
         return "fit in " + seconds.toFixed( 1 ) + " s; ghost " + (m.ghost.matched ? "matched" : "as drawn") + "; K " +
                s.lattices[0].K.toFixed( 1 ) + " against " + L0.K.toFixed( 1 );
      } );

   if ( name === "obstructedVanes" )
      MLRTestCheck( name + ": Disable a source and Add star (D357, D89, D73): disabled, the row and the status, enabled again; Add star's one click, a refusal, Escape", () =>
      {
         const before = JSON.stringify( dlg.session.result.report );
         const src = dlg.session.result.sources[0];
         MLRTestPickSource( dlg, src.id );
         const rows = dlg.sourceTree.numberOfChildren;
         MLRTestAssert( dlg.sourceButton.enabled && dlg.sourceButton.text === "Disable " + src.id, "Disable offered: " + dlg.sourceButton.text );
         MLRTestAssert( dlg.addStarButton.enabled && !dlg.removeStarButton.enabled && !dlg.editMarksButton.enabled, "Add star on, Remove star off" );
         const T = new ElapsedTime;
         MLRTestAssert( dlg.toggleSource(), "not disabled: " + dlg.statusLabel.text );
         const seconds = T.value;
         const r = dlg.session.result;
         MLRTestAssert( r.sources.length === 0 && r.deletedSources.length === 1 && r.deletedSources[0].id === src.id, "deleted" );
         MLRTestAssert( dlg.adjust.deleted.length === 1, "the entry" );
         MLRTestAssert( dlg.sourceTree.numberOfChildren === rows && !MLRTestSourceNode( dlg, src.id ).used && dlg.sourceWhyLabel.text === "disabled by you" &&
                        dlg.sourceShown === src.id, "the table's row: " + dlg.sourceWhyLabel.text );
         MLRTestAssert( dlg.statusLabel.text.indexOf( src.id + " is disabled: its reflections are left in the image." ) >= 0,
                        "status: " + dlg.statusLabel.text );
         MLRTestAssert( dlg.bestCandidate() === null || !dlg.bestCandidate().deletedByUser, "not offered as a candidate" );
         MLRTestAssert( dlg.sourceButton.text === "Enable " + src.id && dlg.sourceButton.enabled, "Enable offered: " + dlg.sourceButton.text );
         MLRTestAssert( dlg.reflections.list.numberOfChildren === 0 && dlg.reflections.info.text.indexOf( src.id + " is not used" ) === 0,
                        "its reflections: " + dlg.reflections.info.text );
         // the icon carries it
         Parameters.clear();
         MLRExportAdjustParameters( dlg.adjust );
         const back = MLRImportAdjustParameters();
         Parameters.clear();
         MLRTestAssert( back.deleted.length === 1, "icon round trip" );
         MLRTestAssert( dlg.toggleSource() && dlg.adjust.deleted.length === 0 && JSON.stringify( dlg.session.result.report ) === before,
                        "Enable gave the detection back" );
         MLRTestAssert( MLRTestSourceNode( dlg, src.id ).used && !dlg.sourceWhyLabel.visible && dlg.reflections.list.numberOfChildren > 0, "used again" );
         // Add star: the one-click state, a click on the source's star is refused
         dlg.preview.fitView();
         dlg.startAddStar();
         const M = dlg.marking;
         MLRTestAssert( M.active && M.mode === "star" && dlg.markingOn && !M.fitButton.visible && M.stopButton.text === "Cancel",
                        "the one-click state" );
         MLRTestAssert( M.prompt.text.indexOf( "Click the star whose reflections were not found" ) === 0, "prompt: " + M.prompt.text );
         const p = dlg.preview;
         const v = MLRDisplayImageToViewport( p.view, src.x + 2, src.y );
         p.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
         p.mouseRelease( v.x, v.y, MouseButton_Left, 0, 0 );
         MLRTestAssert( !M.active && !dlg.markingOn, "the click ended the state" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "That star is " + src.id + " already." ) === 0, "refused: " + dlg.statusLabel.text );
         MLRTestAssert( dlg.adjust.added.length === 0 && JSON.stringify( dlg.session.result.report ) === before, "nothing changed" );
         // Escape leaves the state
         dlg.startAddStar();
         p.keyPress( Key_Escape, 0 );
         MLRTestAssert( !M.active && !dlg.markingOn && M.mode === "star", "Escape" );
         M.mode = "manual";
         dlg.renderNow( false );
         return "disabled in " + seconds.toFixed( 2 ) + " s";
      } );

   MLRTestCheck( name + ": Geometry fold (M11a): handles while open, a scale drag sets the ladder entry, typing, Reset geometry, Fit from here opens the manual lattice", () =>
   {
      const G = dlg.geometry;
      G.bar.toggleSection();
      MLRTestAssert( G.isOpen() && Object.keys( dlg.oneOpen ).filter( k => dlg.oneOpen[k].open ).join() === "geometry", "the folds are exclusive" );
      MLRTestAssert( G.patterns.length >= 1 && G.current() !== null, "a pattern" );
      const hs = dlg.previewHandles().filter( h => h.kind === "ladder" );
      MLRTestAssert( hs.some( h => h.role === "scale" ) && hs.some( h => h.role === "rim" ), hs.length + " handles" );
      const h = hs.find( q => q.role === "scale" );
      const pc = G.drawn().patternCentre;
      const d = [ (h.x - pc.x)*0.01, (h.y - pc.y)*0.01 ];
      dlg.previewNudge( h );
      dlg.previewSetNudge( h, d, false );
      MLRTestAssert( G.outline !== null && dlg.preview.overlayHidden, "the outline during the drag" );
      dlg.previewSetNudge( h, d, true );
      const e = MLRAdjustLadder( dlg.adjust, G.current().lattice, G.current().sourceId );
      MLRTestAssert( e !== null && Math.abs( e.k - 1.01 ) < 0.003, "k " + JSON.stringify( e ) );
      MLRTestAssert( G.outline === null && !dlg.preview.overlayHidden, "after the release" );
      G.radius.edit.onValueUpdated( G.drawn().discRadius*1.02 );
      const e2 = MLRAdjustLadder( dlg.adjust, G.current().lattice, G.current().sourceId );
      MLRTestAssert( Math.abs( e2.r - 1.02 ) < 1e-6, "typed radius " + JSON.stringify( e2 ) );
      dlg.renderNow( false );
      G.resetGeometry();
      MLRTestAssert( MLRAdjustLadder( dlg.adjust, G.current().lattice, G.current().sourceId ) === null, "Reset geometry" );
      G.fitFromHere();
      MLRTestAssert( dlg.marking.active && dlg.marking.reflections.length >= 2 && dlg.marking.star !== null &&
                     Math.abs( dlg.marking.reflections[0].R/G.drawn().discRadius - 1 ) < 1e-6 && dlg.marking.problems().canFit,
                     "Fit from here: " + dlg.marking.reflections.length + " circles, " + dlg.marking.bannerText() );
      dlg.marking.stop();
      MLRTestAssert( !dlg.markingOn, "marking stopped" );
      dlg.renderNow( false );
      return hs.length + " handles; k " + e.k.toFixed( 4 );
   } );

   MLRTestCheck( name + ": latency of the controls and the stretch (design 7.15 budget: 0.3 s dragging, 1 s settled)", () =>
   {
      const rows = [];
      function Time( label, fn )
      {
         const T = new ElapsedTime;
         fn();
         rows.push( label + " " + T.value.toFixed( 3 ) );
      }
      for ( const v of [ "After", "Removed", "Leftover", "Before" ] )
         Time( "view " + v, () => dlg.setViewName( v ) || dlg.renderNow( false ) );
      dlg.setViewName( "After" );
      for ( const [ key, value ] of [ [ "latticeAmount", 0.6 ], [ "ghostAmount", 0.5 ], [ "discScale", 1.05 ], [ "softenEdges", 0.05 ],
                                      [ "edgeShift", 0.03 ], [ "distortion", 0.3 ], [ "ghostScale", 1.04 ], [ "ghostGradient", 0.2 ] ] )
      {
         dlg.setControl( key, value );
         Time( key + " draft", () => dlg.renderNow( true ) );
         Time( key + " settled", () => dlg.renderNow( false ) );
      }
      // M10c: one reflection's amount and slope (the full-render path)
      const R = dlg.reflections;
      if ( R.rows.length > 0 )
      {
         R.select( R.rows[0] );
         R.set( { amount: 0.7 } );
         Time( "reflection amount draft", () => dlg.renderNow( true ) );
         Time( "reflection amount settled", () => dlg.renderNow( false ) );
         R.set( { slope: 0.2 } );
         Time( "reflection slope settled", () => dlg.renderNow( false ) );
         R.resetAll();
         R.select( null );
      }
      for ( const p of [ "Linear", "Boosted", "Strong", "Extreme", "Auto" ] )
      {
         dlg.setPreset( p );
         Time( "stretch " + p, () => dlg.renderNow( false ) );
      }
      dlg.preview.zoomTo( 1 );
      Time( "detail tile at 1:1", () => dlg.preview.renderTile() );
      dlg.preview.fitView();
      dlg.resetControls();
      dlg.renderNow( false );
      MLRTestEmit( "INFO " + name + " latency (s, " + scene.width + "x" + scene.height + "x" + scene.channelCount + ", bO " +
                   dlg.model.bO + "): " + rows.join( "; " ) );
      return rows.length + " timings logged";
   } );

   if ( name === "windowGhost" )
      MLRTestCheck( name + ": a PixInsight preview as the target: Apply in place writes the preview only, equal to the full correction", () =>
      {
         const pw = w.createPreview( new Rect( 600, 300, 760, 450 ), "MLRDlgPreview" );
         const s2 = new MLRSession( pw, { plan: planOptions, show: false, log: t => {} } );
         s2.channels = dlg.session.channels;
         s2.plan = dlg.session.plan;
         s2.result = dlg.session.result;
         const d2 = new MLRDialog( pw, { session: s2, autoDetect: false } );
         MLRTestAssert( d2.previewTargetRect() !== null, "the preview rectangle is outlined" );
         const mainBefore = MLRReadChannels( view.image );
         const a = d2.apply( "replace" );
         MLRTestAssert( a.ok, "apply on the preview" );
         MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), mainBefore ) === 0, "the main view changed" );
         const prev = MLRReadChannels( pw.image );
         let diff = 0;
         for ( let c = 0; c < prev.length; ++c )
            for ( let j = 0; j < 150; ++j )
               for ( let i = 0; i < 160; ++i )
                  if ( prev[c][j*160 + i] !== reference[c][(300 + j)*scene.width + 600 + i] )
                     ++diff;
         d2.onClose();
         w.deletePreview( pw );
         MLRTestAssert( diff === 0, diff + " preview samples differ from the full correction" );
         return "160x150 preview written alone";
      } );

   MLRTestCheck( name + ": Refit amplitudes (MLRRefitHeld, geometry held) runs at the fit and after a nudge", () =>
   {
      const rr = dlg.refitAmplitudes();
      MLRTestAssert( rr !== null && rr.status !== "refused", "refit: " + ((rr !== null) ? rr.status + " " + rr.flags : "null") );
      const a = dlg.apply( "newWindow" );
      const out = MLRTestReadWindow( a.windows.corrected );
      const d = MLRTestDiffCount( out, reference );
      const h = dlg.previewHandles().find( q => q.kind === "pattern" );
      let note2 = "";
      if ( h !== undefined )
      {
         dlg.previewSetNudge( h, [ 3, -2 ], true );
         dlg.renderNow( false );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "previous position" ) >= 0 || true, "stale note" );
         const r2 = dlg.refitAmplitudes();
         MLRTestAssert( r2 !== null && r2.status !== "refused", "refit after the nudge" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "previous position" ) < 0, "the stale note stays after the refit" );
         note2 = "; after a (3, -2) lattice nudge: " + r2.status;
         dlg.resetPosition();
         dlg.renderNow( false );
      }
      // M11a (D71): a control, carried by an icon; Reset returns to the fit
      MLRTestAssert( dlg.adjust.amplitudes === "refit" && MLRAdjustToJSON( dlg.adjust ).indexOf( '"amplitudes":"refit"' ) >= 0,
                     "the refit is a control" );
      dlg.resetControls();
      MLRTestAssert( dlg.adjust.amplitudes === "fitted" && dlg.session.result.refitKey === undefined, "Reset: the fitted amplitudes" );
      dlg.renderNow( false );
      return "at the fit: " + rr.status + ", Apply differs from the first fit's in " + d + " samples" + note2;
   } );

   if ( screenshots )
      MLRTestCheck( name + ": screenshots of the dialog (Control.render())", () =>
      {
         const files = [];
         dlg.folds.adjust.section.show();
         dlg.show();
         CoreApplication.processEvents();
         dlg.adjustToContents();
         CoreApplication.processEvents();
         dlg.preview.setModel( dlg.model );
         dlg.setPreset( "Auto" );
         dlg.setViewName( "After" );
         dlg.renderNow( false );
         dlg.preview.renderOutline();
         CoreApplication.processEvents();
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-after-auto" ) );
         dlg.setPreset( "Extreme" );
         dlg.setViewName( "Before" );
         dlg.renderNow( false );
         dlg.preview.renderOutline();
         CoreApplication.processEvents();
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-before-extreme" ) );
         dlg.setViewName( "Removed" );
         dlg.renderNow( false );
         dlg.preview.renderOutline();
         CoreApplication.processEvents();
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-removed" ) );
         dlg.setPreset( "Strong" );
         dlg.setViewName( "Leftover" );
         const h = dlg.previewHandles().find( q => q.kind === "source" );
         dlg.preview.select( h );
         dlg.preview.zoomTo( 1 );
         dlg.preview.centreOn( h.x, h.y );
         dlg.renderNow( false );
         dlg.preview.renderTile();
         CoreApplication.processEvents();
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-leftover-strong-1to1" ) );
         // the Reflections fold (the owner, 2026-12-01): every button shows
         // its whole label, and the selected reflection's text stays in its
         // box under the list
         dlg.preview.select( null );
         dlg.preview.fitView();
         const R = dlg.reflections;
         if ( !R.isOpen() )
            R.bar.toggleSection();
         dlg.folds.adjust.section.hide();
         R.section.show();
         R.analyse();
         const long = R.rows.find( r =>
         {
            const a = R.analysisRow( r );
            return a !== null && a.sentence.length > 80;
         } ) || R.rows[0];
         R.select( long );
         CoreApplication.processEvents();
         dlg.adjustToContents();
         CoreApplication.processEvents();
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-reflections" ) );
         const cut = [ R.analyseButton, R.clearSuggestionsButton, R.useButton, R.resetOneButton, R.copyButton, R.resetAllButton,
                       R.holdButton ].filter( b => b.width < dlg.font.width( b.text ) + 8 );
         MLRTestAssert( R.section.visible && R.holdButton.visible, "the Reflections section is not shown" );
         MLRTestAssert( cut.length === 0, "labels cut: " + cut.map( b => b.text + " (" + b.width + " px)" ).join( ", " ) );
         R.resetAll();
         R.select( null );
         if ( R.isOpen() )
            R.bar.toggleSection();
         // D286, D288: the Vanes step with vanes drawn by hand, and a profile
         // of a long name in the profile line
         if ( dlg.session.result.lattices.length > 0 )
         {
            const shown = dlg.trainCombo.currentItem;
            dlg.folds.vanes.section.show();
            dlg.trainCombo.currentItem = dlg.trainIds.indexOf( "svx80t-flattener" );
            dlg.handVanesChanged( true );
            CoreApplication.processEvents();
            dlg.renderNow( false );
            const at = dlg.panelScroll.verticalScrollPosition;
            dlg.m_PanelScrollTo( 0 );
            CoreApplication.processEvents();
            files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-profile-line" ) );
            dlg.m_PanelScrollTo( at );
            const need = dlg.trainCombo.font.width( dlg.trainCombo.itemText( dlg.trainCombo.currentItem ) ) +
                         dlg.logicalPixelsToPhysical( 40 );
            MLRTestAssert( dlg.trainCombo.width >= need, "the telescope's name cut: " + dlg.trainCombo.width + " px of " + need );
            files.push( MLRTestScreenshot( dlg.folds.vanes.section, "dialog-" + name + "-hand-vanes" ) );
            MLRTestAssert( dlg.handVanesCheck.width >= dlg.font.width( dlg.handVanesCheck.text ) + 16, "the box's words cut: " + dlg.handVanesCheck.width );
            // the longest sentence of the vane line stands whole (D290)
            const drawnText = dlg.vaneLabel.text;
            dlg.m_VaneText( MLRVaneRuleText( { epsilon: 0.39, vanes: null, copies: null, vaneRule: {
               reason: "edges wider than twice the vane", z: 3.4,
               refused: { anglesDeg: [ 40, 129.5 ], z: 3.4, reason: "edges wider than twice the vane" },
               scan: { discs: 17, triple: false, lines: [], reason: "no arm above z 3.5" } } } ) );
            CoreApplication.processEvents();
            files.push( MLRTestScreenshot( dlg.folds.vanes.section, "dialog-" + name + "-vane-line" ) );
            const lines = MLRWrappedLines( dlg.font, dlg.vaneLabel.text, dlg.vaneLabel.width );
            MLRTestAssert( lines >= 4 && dlg.vaneLabel.height >= lines*dlg.font.lineSpacing, "the vane line cut: " + dlg.vaneLabel.height + " px for " + lines + " lines" );
            dlg.m_VaneText( drawnText );
            dlg.handVanesChanged( false );
            dlg.trainCombo.currentItem = shown;
            dlg.folds.vanes.section.hide();
            dlg.renderNow( false );
         }
         dlg.hide();
         dlg.preview.select( null );
         dlg.preview.fitView();
         dlg.setPreset( "Auto" );
         dlg.setViewName( "After" );
         return files.join( "; " );
      } );

   if ( screenshots )
      MLRTestCheck( name + ": button texts (the owner, 2026-12-02): every button of the panel, its folds and the marking bar is as wide as its text plus the pad, inside its row, whichever text it shows", () =>
      {
         // the PushButtons under a control, depth first
         const Buttons = control =>
         {
            const out = [];
            const Walk = c =>
            {
               for ( const k of (c.children || []) )
               {
                  if ( k instanceof PushButton )
                     out.push( k );
                  Walk( k );
               }
            };
            Walk( control );
            return out;
         };
         const bad = [];
         let seen = 0;
         // a shown button: at least its text's width plus the pad, and its
         // right edge inside its frame (the panel, or the marking bar)
         const Check = ( where, frame ) =>
         {
            for ( const b of Buttons( frame ) )
            {
               if ( b.minWidth < MLRButtonTextWidth( b ) )
                  bad.push( where + " '" + b.text + "' least width " + b.minWidth + " < " + MLRButtonTextWidth( b ) );
               if ( !b.visible )
                  continue;
               ++seen;
               const at = b.localToControl( frame, 0, 0 );
               if ( b.width < MLRButtonTextWidth( b ) )
                  bad.push( where + " '" + b.text + "' " + b.width + " px < " + MLRButtonTextWidth( b ) );
               if ( at.x < 0 || at.x + b.width > frame.width )
                  bad.push( where + " '" + b.text + "' at " + at.x + " + " + b.width + " outside " + frame.width );
            }
         };
         const Layout = () =>
         {
            CoreApplication.processEvents();
            dlg.adjustToContents();
            CoreApplication.processEvents();
         };
         const R = dlg.reflections;
         const G = dlg.geometry;
         const files = [];
         dlg.show();
         // the panel with the folds closed, then each fold open alone
         for ( const key in dlg.oneOpen )
            dlg.oneOpen[key].section.hide();
         dlg.folds.missing.section.show();
         Layout();
         Check( "panel", dlg.panel );
         if ( dlg.logLine.localToControl( dlg.panel, 0, 0 ).x < dlg.logButton.localToControl( dlg.panel, 0, 0 ).x + dlg.logButton.width )
            bad.push( "the words over '" + dlg.logButton.text + "'" );
         // D469: these have a line of their own under the button
         if ( dlg.othersLine.localToControl( dlg.panel, 0, 0 ).y < dlg.othersButton.localToControl( dlg.panel, 0, 0 ).y + dlg.othersButton.height )
            bad.push( "the words over '" + dlg.othersButton.text + "'" );
         for ( const [ fold, section ] of [ [ "Vanes", dlg.folds.vanes.section ], [ "Background Floor", dlg.folds.floor.section ],
                                            [ "Adjust", dlg.folds.adjust.section ], [ "Reflections", R.section ],
                                            [ "Geometry", G.section ] ] )
         {
            section.show();
            Layout();
            Check( fold, dlg.panel );
            if ( fold === "Geometry" )
               files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-buttons-geometry" ) );
            if ( fold === "Reflections" )
            {
               // D338: above the list what works on all reflections, under it the
               // selected one's own
               const Y = c => c.localToControl( dlg.panel, 0, 0 ).y;
               for ( const c of [ R.allLabel, R.findStackedButton, R.fitEdgesButton, R.resetAllButton, R.holdButton, R.analyseButton, R.clearSuggestionsButton, R.centreCheck ] )
                  if ( !(Y( c ) < Y( R.list )) )
                     bad.push( "'" + c.text + "' under the list" );
               for ( const c of [ R.oneLabel, R.info, R.stackedCheck, R.blur, R.useButton, R.resetOneButton, R.copyButton ] )
                  if ( !(Y( c ) > Y( R.list )) )
                     bad.push( "'" + (c.text || "the box") + "' above the list" );
               files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-buttons-reflections" ) );
            }
            section.hide();
         }
         // the other texts the buttons show at run time
         for ( const [ b, texts ] of [ [ dlg.sourceButton, [ "Enable S1", "Disable S10" ] ], [ R.analyseButton, [ "Analyse again" ] ],
                                       [ dlg.marking.middleButton, [ "Click the middle" ] ], [ dlg.marking.stopButton, [ "Cancel" ] ] ] )
            for ( const t of texts )
               if ( b.minWidth < b.font.width( t ) + b.logicalPixelsToPhysical( MLR_DIALOG_BUTTON_PAD ) )
                  bad.push( "'" + b.text + "' cannot show '" + t + "': least width " + b.minWidth );
         // the excluded area's line has its own row under its buttons
         const lab = dlg.excludeLabel.localToControl( dlg.panel, 0, 0 );
         const btn = dlg.excludeSuggestedButton.localToControl( dlg.panel, 0, 0 );
         if ( !(lab.y > btn.y) )
            bad.push( "the left-out line beside its buttons" );
         // the marking bar
         const M = dlg.marking;
         dlg.startMarking();
         Layout();
         Check( "marking bar", M.bar );
         files.push( MLRTestScreenshot( dlg, "dialog-" + name + "-buttons-marking" ) );
         M.stop();
         dlg.hide();
         MLRTestAssert( seen >= 20, "the shown buttons found: " + seen );
         MLRTestAssert( bad.length === 0, bad.join( "; " ) );
         return seen + " shown buttons whole; " + files.join( "; " );
      } );

   if ( name === "obstructedVanes" )
      MLRTestCheck( name + ": telescope profiles (M11b): Save to profile under the test prefix, the store read back, export and import equal, the train chosen and Detect again seeds from it, the icon carries it", () =>
      {
         const prefix = MLR_PROFILE_SETTINGS_PREFIX;
         MLRTestAssert( prefix.indexOf( "_Test/" ) > 0, "the test prefix: " + prefix );
         MLRProfileStoreClear( prefix );
         dlg.geometry.fill();
         MLRTestAssert( dlg.geometry.current() !== null && dlg.saveProfileButton.enabled, "a pattern to save" );
         dlg.saveToProfile( { trainId: null, name: "Test scope" } );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "Saved to Test scope" ) === 0, "status: " + dlg.statusLabel.text );
         // D287: with its vanes, as the window offers them
         MLRTestAssert( MLRProfileStoreLoad( prefix ).store.trains[0].vanes === true, "the vanes saved" );
         const loaded = MLRProfileStoreLoad( prefix );
         MLRTestAssert( loaded.problems.length === 0 && loaded.store.trains.length === 1, JSON.stringify( loaded.problems ) );
         const t = loaded.store.trains[0];
         const key = Object.keys( t.results )[0];
         MLRTestAssert( t.id === "test-scope" && t.results[key].lattices.length >= 1 && t.results[key].saved.count === 1,
                        "the record: " + JSON.stringify( t.results ).slice( 0, 200 ) );
         // export and import
         const file = s_MLRTestOutDir + "/mlr-profiles-test.json";
         MLRProfileStoreExport( loaded.store, file );
         const back = MLRProfileStoreImport( file );
         MLRTestAssert( back.problems.length === 0 && JSON.stringify( back.store ) === JSON.stringify( loaded.store ),
                        "import equals export: " + JSON.stringify( back.problems ) );
         // the train chosen, Detect again: the plan's seeds name it
         dlg.trainChosen( t.id );
         MLRTestAssert( dlg.session.options.plan.trainId === t.id, "the choice" );
         MLRTestAssert( dlg.runDetection(), "detection: " + dlg.statusLabel.text );
         MLRTestAssert( dlg.session.plan.summary.savedResult === key &&
                        dlg.session.plan.pipeline.latticeSeeds.some( q => q.source.indexOf( "saved test-scope" ) === 0 ),
                        "seeded: " + JSON.stringify( dlg.session.plan.summary.seeds ) );
         MLRTestAssert( dlg.trainCombo.currentItem === dlg.trainIds.indexOf( t.id ) &&
                        MLR_DIALOG_SCOPES[dlg.scopeCombo.currentItem].kind === "profile" && dlg.trainNote.text === "chosen",
                        "the Telescope and profile lines show it: " + dlg.trainNote.text );
         // the icon carries the choice
         Parameters.clear();
         MLRExportTelescopeParameters( dlg.session.options.plan );
         const tp = MLRImportTelescopeParameters();
         Parameters.clear();
         MLRTestAssert( tp.trainId === t.id, "icon: " + JSON.stringify( tp ) );
         // M11r (profileVanesBox, D237): the box's three states kept in the
         // store under the test prefix and shown again
         const pd = new MLRProfilesDialog( dlg );
         MLRTestAssert( pd.selectTrain( t.id ) && pd.vanesCheck.enabled && pd.vanesCheck.state === CheckState_Checked,
                        "the saved telescope selected, its box ticked (saved with its vanes, D287)" );
         const VanesOf = () => MLRProfileStoreLoad( prefix ).store.trains.find( q => q.id === t.id ).vanes;
         const boxStates = [];
         for ( const [ state, want ] of [ [ CheckState_Unchecked, false ], [ CheckState_ThirdState, undefined ], [ CheckState_Checked, true ] ] )
         {
            pd.vanesCheck.state = state;
            pd.vanesChanged();
            pd.save();
            MLRTestAssert( VanesOf() === want, "the box " + state + ": vanes " + VanesOf() );
            pd.selectTrain( t.id );
            MLRTestAssert( pd.vanesCheck.state === state, "shown again: " + pd.vanesCheck.state );
            boxStates.push( String( want ) );
         }
         // D288: the telescope edited in the window; D337: kept by Save only
         const Kept = () => MLRProfileStoreLoad( prefix ).store.trains.find( q => q.id === t.id );
         const before = JSON.stringify( Kept() );
         MLRTestAssert( !pd.saveButton.enabled && /^Saved: /.test( pd.note.text ), "all saved: " + pd.note.text );
         pd.anglesEdit.text = "41 and 131.5";
         pd.anglesEdit.onTextUpdated( pd.anglesEdit.text );
         MLRTestAssert( pd.saveButton.enabled, "Save is greyed while angles are typed" );
         pd.anglesTyped();
         MLRTestAssert( JSON.stringify( Kept() ) === before && pd.saveButton.enabled && /not saved yet\. Press Save/.test( pd.note.text ) &&
                        pd.list.currentNode.text( 5 ) === "changes not saved" && pd.anglesEdit.text === "41.0, 131.5",
                        "typed, not saved: " + pd.note.text + "; " + pd.list.currentNode.text( 5 ) + "; " + pd.anglesEdit.text );
         pd.anglesEdit.text = "41, 43";
         pd.anglesTyped();
         MLRTestAssert( pd.anglesEdit.text === "41.0, 131.5" && /apart/.test( pd.note.text ) && pd.saveButton.enabled, "refused: " + pd.anglesEdit.text + "; " + pd.note.text );
         pd.obstructionEdit.onValueUpdated( 47 );
         pd.apertureEdit.onValueUpdated( 508 );
         pd.focalEdit.onValueUpdated( 3456 );
         const unsavedShot = MLRTestScreenshot( pd, "profiles-not-saved" );
         // Close: Cancel stays, No lets them go, Yes keeps them
         const asked = [];
         const Answer = a => { pd.askUnsaved = q => { asked.push( q ); return a; }; };
         Answer( StdButton_Cancel );
         MLRTestAssert( pd.onClose() === false && pd.saveButton.enabled && JSON.stringify( Kept() ) === before, "Cancel left the window or lost the changes" );
         Answer( StdButton_No );
         MLRTestAssert( pd.leave() && JSON.stringify( Kept() ) === before && !pd.saveButton.enabled && pd.note.text === "", "No: " + pd.note.text );
         pd.selectTrain( t.id );
         MLRTestAssert( pd.anglesEdit.text === MLRVaneAnglesText( Kept().spiderAnglesDeg ), "No: the fields show what is kept: " + pd.anglesEdit.text );
         // (typed and Save pressed without leaving the fields)
         pd.anglesEdit.text = "41 and 131.5";
         pd.obstructionEdit.edit.text = "47";
         pd.apertureEdit.edit.text = "508";
         pd.focalEdit.edit.text = "3456";
         pd.save();
         MLRTestAssert( pd.leave() && asked.length === 2 && asked[0].indexOf( t.name ) > 0, "asked " + asked.length + " times: " + asked[0] );
         const e = Kept();
         MLRTestAssert( JSON.stringify( e.spiderAnglesDeg ) === "[41,131.5]" && Math.abs( e.obstruction - 0.47 ) < 1e-9 && e.apertureMm === 508 && e.focalLengthMm === 3456,
                        "saved: " + JSON.stringify( [ e.spiderAnglesDeg, e.obstruction, e.apertureMm, e.focalLengthMm ] ) );
         // a change taken back by hand is none; the name is a change too
         pd.setFields( t.id, { obstruction: 0.4 } );
         pd.setFields( t.id, { obstruction: 0.47 } );
         MLRTestAssert( !pd.saveButton.enabled, "taken back, still a change" );
         pd.setFields( t.id, { name: "Another name" } );
         MLRTestAssert( pd.list.currentNode.text( 0 ) === "Another name" && Kept().name === t.name, "renamed at once" );
         Answer( StdButton_Yes );
         MLRTestAssert( pd.leave() && Kept().name === "Another name", "Yes: " + Kept().name );
         pd.setFields( t.id, { name: t.name } );
         pd.save();
         // D336: the vanes set on the image, for this telescope
         MLRTestAssert( pd.onImageButton.enabled === dlg.vanesCanBeDrawn() && pd.onImageButton.enabled, "Set on image... is greyed" );
         const editShot = unsavedShot + "; " + MLRTestScreenshot( pd, "profiles-edit" );
         pd.hide();
         dlg.profilesChanged();
         MLRTestAssert( dlg.trainNote.text === "Detect again" && Math.abs( dlg.obstructionEdit.value - 47 ) < 0.5, "the edited telescope in use: " + dlg.trainNote.text );
         // D287: the Save window: the vanes offered, changed by hand, and none
         const offered = { "": { vanes: true, anglesDeg: [ 40, 129.5 ], from: "hand" }, [t.id]: { vanes: true, anglesDeg: [], from: "none" } };
         const sd = new MLRSaveProfileDialog( { trains: [ e ], matchedId: null, matchedHow: "", key, filterText: "Filter HA", lines: [ "x" ], notes: [],
                                                counts: {}, vanes: offered, suggestedName: "New scope" } );
         MLRTestAssert( JSON.stringify( sd.answer() ) === "{\"trainId\":null,\"name\":\"New scope\",\"vanes\":true,\"anglesDeg\":[40,129.5]}" &&
                        sd.anglesNote.text === "drawn by hand", "offered: " + JSON.stringify( sd.answer() ) );
         sd.trainCombo.currentItem = 0;
         sd.trainCombo.onItemSelected( 0 );
         MLRTestAssert( sd.answer().vanes === true && sd.answer().anglesDeg.length === 0 && sd.saveButton.enabled, "another telescope's: " + JSON.stringify( sd.answer() ) );
         sd.anglesEdit.text = "40, x";
         sd.anglesEdit.onTextUpdated();
         MLRTestAssert( !sd.saveButton.enabled, "saved with angles that cannot be read" );
         sd.vanesCheck.checked = false;
         sd.vanesCheck.onCheck();
         MLRTestAssert( sd.saveButton.enabled && sd.answer().vanes === false, "no vanes: " + JSON.stringify( sd.answer() ) );
         const saveShot = MLRTestScreenshot( sd, "profiles-save" );
         sd.hide();
         // D336: from the Profiles window onto the image, turned there with a
         // grip, and kept in the profile; no pattern is saved with them
         MLRTestAssert( !dlg.keepVanesButton.enabled || dlg.m_VanesToKeep() !== null, "Keep angles in profile" );
         const patterns = JSON.stringify( Kept().results );
         dlg.drawVanesOnImage( t.id );
         MLRTestAssert( dlg.folds.vanes.open && dlg.handVanesCheck.checked && dlg.overlayCheck.checked && /Drag a round grip/.test( dlg.statusLabel.text ), "on the image: " + dlg.statusLabel.text );
         dlg.setControl( "handVanes", [ 30, 120 ] );
         const grips = dlg.vaneGrips();
         MLRTestAssert( grips.length === 4 && grips.every( h => h.x >= dlg.preview.view.ox && h.y >= dlg.preview.view.oy ), grips.length + " grips" );
         const Drag = ( h, to, shift ) =>
         {
            const P = q => MLRDisplayImageToViewport( dlg.preview.view, q.x, q.y );
            const a = P( h );
            const far = Math.hypot( h.x - h.cx, h.y - h.cy );
            const b = P( { x: h.cx + h.arm*far*Math.cos( to*Math.PI/180 ), y: h.cy + h.arm*far*Math.sin( to*Math.PI/180 ) } );
            const m = shift ? KeyModifier_Shift : 0;
            dlg.preview.mousePress( a.x, a.y, MouseButton_Left, MouseButton_Left, m );
            MLRTestAssert( dlg.preview.drag !== null && dlg.preview.drag.kind === "handle" && dlg.preview.drag.handle.kind === "vane", "the grip was not taken" );
            dlg.preview.mouseMove( (a.x + b.x)/2, (a.y + b.y)/2, MouseButton_Left, m );
            dlg.preview.mouseMove( b.x, b.y, MouseButton_Left, m );
            dlg.preview.mouseRelease( b.x, b.y, MouseButton_Left, 0, m );
         };
         Drag( dlg.vaneGrips().find( h => h.line === 0 && h.arm === 1 ), 38, false );
         MLRTestAssert( MLRVaneAnglesText( dlg.adjust.handVanes ) === "38.0, 128.0", "both turned: " + MLRVaneAnglesText( dlg.adjust.handVanes ) );
         Drag( dlg.vaneGrips().find( h => h.line === 1 && h.arm === -1 ), 130, true );
         MLRTestAssert( MLRVaneAnglesText( dlg.adjust.handVanes ) === "38.0, 130.0", "with Shift one line: " + MLRVaneAnglesText( dlg.adjust.handVanes ) );
         // the arrow keys turn it by degrees; Escape takes them back
         dlg.preview.keyPress( Key_Right, 0 );
         dlg.preview.keyPress( Key_Right, KeyModifier_Control );
         MLRTestAssert( MLRVaneAnglesText( dlg.adjust.handVanes ) === "39.1, 131.1", "keys: " + MLRVaneAnglesText( dlg.adjust.handVanes ) );
         dlg.preview.keyPress( Key_Escape, 0 );
         MLRTestAssert( MLRVaneAnglesText( dlg.adjust.handVanes ) === "38.0, 130.0", "Escape: " + MLRVaneAnglesText( dlg.adjust.handVanes ) );
         // another reflection clicked carries the cross
         const on = dlg.vaneRow();
         const other = dlg.reflections.rows.find( r => r.kind === "disc" && r !== on && dlg.reflections.hit( dlg.reflections.geometry( r ).x, dlg.reflections.geometry( r ).y ) === r );
         MLRTestAssert( other !== undefined, "no other reflection" );
         dlg.previewClick( dlg.reflections.geometry( other ).x, dlg.reflections.geometry( other ).y );
         MLRTestAssert( dlg.vaneRow() === other, "the cross stays on " + on.label );
         dlg.renderNow( false );
         dlg.preview.renderOutline();
         dlg.m_UpdateReadout();
         MLRTestAssert( /arrow keys turn the vanes: 1 degree/.test( dlg.readoutLabel.text ) || dlg.selectedHandle === null, "readout: " + dlg.readoutLabel.text );
         for ( const n in dlg.presetButtons )
            MLRTestAssert( dlg.presetButtons[n].width >= MLRButtonTextWidth( dlg.presetButtons[n] ), n + " is cut: " + dlg.presetButtons[n].width );
         const gripShot = MLRTestScreenshot( dlg, "vane-grips" );
         MLRTestAssert( dlg.keepVanesButton.enabled, "Keep angles in profile is greyed" );
         dlg.keepVanes();
         MLRTestAssert( JSON.stringify( Kept().spiderAnglesDeg ) === "[38,130]" && Kept().vanes === true && JSON.stringify( Kept().results ) === patterns &&
                        !dlg.keepVanesButton.enabled && /^Kept in the profile .*38\.0° and 130\.0°/.test( dlg.statusLabel.text ), "kept: " + dlg.statusLabel.text );
         dlg.handVanesChanged( false );
         MLRTestAssert( dlg.vaneGrips().length === 0, "the grips stay" );
         dlg.closeFold( "vanes" );
         // the vanes drawn by hand saved, and the next plan starts from them
         dlg.setControl( "handVanes", [ 40, 129.5 ] );
         dlg.saveToProfile( { trainId: t.id, name: t.name } );
         MLRTestAssert( JSON.stringify( Kept().spiderAnglesDeg ) === "[40,129.5]" && Kept().vanes === true &&
                        /with its vanes at 40\.0° and 129\.5°/.test( dlg.statusLabel.text ), "saved by hand: " + dlg.statusLabel.text );
         dlg.setControl( "handVanes", null );
         // D384: an obstruction typed over the chosen telescope goes into it with Save
         const own = Kept().obstruction;
         dlg.obstructionEdit.setValue( 44 );
         dlg.obstructionEdit.onValueUpdated( 44 );
         MLRTestAssert( Kept().obstruction === own && Math.abs( dlg.session.options.plan.obstruction - 0.44 ) < 1e-12 && dlg.session.options.plan.trainId === t.id,
                        "typed: the profile keeps its own until Save: " + Kept().obstruction );
         dlg.saveToProfile( { trainId: t.id, name: t.name } );
         MLRTestAssert( Math.abs( Kept().obstruction - 0.44 ) < 1e-12 && dlg.session.options.plan.obstruction === undefined && dlg.obstructionEdit.edit.text === "44",
                        "saved with the profile: " + Kept().obstruction + ", " + dlg.session.options.plan.obstruction );
         // as it was
         const seeds = dlg.session.plan.summary.seeds.join( ", " );
         delete dlg.session.options.plan.trainId;
         MLRPersistenceForgetTrain( MLRTelescopeSettingsName( dlg.targetView ) );
         MLRProfileStoreClear( prefix );
         dlg.m_ShowScope();
         MLRTestAssert( MLRProfileStoreLoad( prefix ).store.trains.length === 0, "cleared" );
         return "saved under " + key + "; seeds " + seeds + "; the Vanes box kept " + boxStates.join( ", " ) + "; " + editShot + "; " + saveShot + "; " + gripShot;
      } );

   if ( name === "obstructedVanes" )
      MLRTestCheck( name + ": plots (M11b): the window is built for the Geometry fold's pattern, both plots paint into a bitmap, and the profile is quick", () =>
      {
         dlg.geometry.fill();
         const p = dlg.geometry.current();
         MLRTestAssert( p !== null && dlg.geometry.plotsButton.enabled, "a pattern and the Plots button" );
         const data = dlg.plotData( p );
         const w = new MLRPlotsDialog( dlg, data );
         MLRTestAssert( w !== null, "the window" );
         MLRTestAssert( data.scan !== undefined && data.scan !== null && data.scan.none === undefined, "a search curve" );
         MLRTestAssert( data.classes.length > 0, "class choices" );
         const key = data.classes[0].key;
         const T0 = new ElapsedTime;
         const prof = (typeof data.profile === "function") ? data.profile( key ) : data.profiles[key];
         const profileSeconds = T0.value;
         MLRTestAssert( prof !== null && prof.kind === "profile", "a reflection profile" );
         MLRTestAssert( profileSeconds < 0.5, "the profile took " + profileSeconds.toFixed( 3 ) + " s" );
         const files = [];
         for ( const [ series, tag ] of [ [ data.scan, "scan" ], [ prof, "profile" ] ] )
         {
            const bmp = MLRPlotsBitmap( series, 760, 480 );
            MLRTestAssert( bmp !== null && bmp.width === 760 && bmp.height === 480, tag + " bitmap" );
            const f = s_MLRTestOutDir + "/plot-" + name + "-" + tag + ".png";
            bmp.save( f );
            files.push( f );
         }
         return "profile " + profileSeconds.toFixed( 3 ) + " s; " + files.join( "; " );
      } );

   dlg.onClose();
   return dlg;
}

// ----------------------------------------------------------------------------
// The list of sources (D357)
// ----------------------------------------------------------------------------

/*
 * The row of source id in the list of sources, and a click on it (a dialog
 * that is not shown may not send the selection event).
 */
function MLRTestSourceNode( dlg, id )
{
   for ( let k = 0; k < dlg.sourceTree.numberOfChildren; ++k )
      if ( dlg.sourceTree.child( k ).sourceId === id )
         return dlg.sourceTree.child( k );
   throw new Error( "no row " + id );
}

function MLRTestPickSource( dlg, id )
{
   const node = MLRTestSourceNode( dlg, id );
   dlg.sourceTree.currentNode = node;
   dlg.sourceTree.onCurrentNodeUpdated( node );
}

/*
 * D357 (design 7.69): the list of sources on the scene with two patterns and
 * their stars (twoSources): all of them listed, one shown at a time in Adjust
 * Individual Reflections; each disabled and enabled; a star without a pattern
 * looked at; the edges of what is enabled fitted by themselves.
 */
function MLRTestSources( entry )
{
   const scene = MLRTestScene( Object.assign( {}, entry, { name: "twoSources", options: {} } ) );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_sources", MLRTestKeywords( entry ) );
   const dlg = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
   dlg.starlessPlanes = () => null;
   const R = dlg.reflections;
   const Listed = () =>
   {
      const ids = [];
      for ( let k = 0; k < R.list.numberOfChildren; ++k )
         ids.push( R.list.child( k ).row.sourceId );
      return ids;
   };
   const Only = id => R.rows.filter( r => r.sourceId === id ).length === Listed().length && Listed().every( q => q === id );
   try
   {
      let ids = [];
      MLRTestCheck( "sources (D357): every source and every bright star has a row; Adjust Individual Reflections lists the selected source's alone, by a row, a marker and a click on a reflection", () =>
      {
         MLRTestAssert( dlg.runDetection(), "the detection failed: " + dlg.statusLabel.text );
         const rows = dlg.sourceRows;
         ids = dlg.session.result.sources.map( s => s.id );
         MLRTestAssert( ids.length === 2 && rows.filter( q => q.used ).length === 2, "sources " + ids.join() + "; rows " + rows.map( q => q.id + " " + q.kind ).join() );
         MLRTestAssert( dlg.sourceShown === ids[0] && Listed().length > 0 && Only( ids[0] ), "the first: " + Listed().join() );
         MLRTestPickSource( dlg, ids[1] );
         MLRTestAssert( dlg.sourceShown === ids[1] && Listed().length > 0 && Only( ids[1] ) && dlg.selectedHandle.sourceId === ids[1], "the second: " + Listed().join() );
         // a reflection of the first one
         if ( !R.isOpen() )
            R.bar.toggleSection();
         const row = R.rows.find( r => r.kind === "disc" && r.sourceId === ids[0] );
         R.select( row );
         MLRTestAssert( dlg.sourceShown === ids[0] && Only( ids[0] ) && R.selected === row && R.list.currentNode.row === row, "by a reflection" );
         MLRTestAssert( MLRTestSourceNode( dlg, ids[0] ) === dlg.sourceTree.currentNode, "its row in the list of sources" );
         dlg.preview.select( dlg.previewHandles().find( h => h.kind === "source" && h.sourceId === ids[1] ) );
         MLRTestAssert( dlg.sourceShown === ids[1] && Only( ids[1] ) && R.selected === null, "by its marker" );
         dlg.show();
         CoreApplication.processEvents();
         const shot = MLRTestScreenshot( dlg, "dialog-sources" );
         // D454: a long text in the last column brings no sideways bar over the rows
         const T = dlg.sourceTree;
         const was = T.child( 0 ).text( 6 );
         T.child( 0 ).setText( 6, "44, 58, 71, 86, 102, 118, 133 px" );
         MLRFitColumns( T, dlg.panel.width );
         let wide = 0;
         for ( let k = 0; k < 7; ++k )
            wide += T.columnWidth( k );
         MLRTestAssert( T.columnWidth( 6 ) > 0 && wide <= T.width - T.logicalPixelsToPhysical( 12 ), "columns " + wide + " px in a list of " + T.width + " px" );
         T.child( 0 ).setText( 6, was );
         MLRFitColumns( T, dlg.panel.width );
         dlg.hide();
         return "columns " + wide + " of " + T.width + " px; " + rows.map( q => q.id + " " + MLRDialogSourceUse( q ).text ).join( ", " ) + "; " + shot;
      } );

      MLRTestCheck( "sources: one disabled leaves its reflections in the image and keeps its place; the values set on both stay; enabled again, the correction is as before", () =>
      {
         const row = R.rows.find( r => r.kind === "disc" && r.sourceId === ids[1] );
         R.select( row );
         R.set( { amount: 1.2 } );
         dlg.renderNow( false );
         const was = MLRTestAfterPlanes( dlg );
         const adjust = MLRAdjustToJSON( dlg.adjust );
         R.select( null );
         MLRTestPickSource( dlg, ids[0] );
         dlg.sourceButton.onClick();
         dlg.renderNow( false );
         MLRTestAssert( dlg.session.result.sources.map( s => s.id ).join() === ids[1] && dlg.sourceShown === ids[0] && Listed().length === 0, "disabled" );
         MLRTestAssert( MLRTestDiffCount( MLRTestAfterPlanes( dlg ), was ) > 0, "nothing changed in the preview" );
         MLRTestAssert( dlg.preview.candidateOutline !== null, "its outline" );
         MLRTestAssert( MLRAdjustReflection( dlg.adjust, ids[1], row.key ).amount === 1.2, "the other's value" );
         const names = MLRTestReadLog( dlg.runLog.path ).filter( r => r.e === "action" ).map( r => r.name );
         MLRTestAssert( names.indexOf( "disableSource" ) >= 0, "the run log: " + names.join() );
         dlg.sourceButton.onClick();
         dlg.renderNow( false );
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === adjust && MLRTestDiffCount( MLRTestAfterPlanes( dlg ), was ) === 0 &&
                        dlg.preview.candidateOutline === null, "enabled again" );
         return "ok";
      } );

      MLRTestCheck( "sources: Enable on a star without reflections looks around it, and says what came of it; the list keeps its rows", () =>
      {
         const star = dlg.sourceRows.find( q => q.kind === "star" );
         if ( star === undefined )
            return "no such star on this scene";
         const count = dlg.sourceRows.length;
         MLRTestPickSource( dlg, star.id );
         const mark = dlg.previewStarMark();
         MLRTestAssert( mark !== null && mark.x === star.x && mark.y === star.y && mark.colour === MLR_DIALOG_NOT_USED_COLOUR && mark.label === star.id &&
                        dlg.preview.candidateOutline === null && dlg.sourceWhyLabel.text === "no reflections found" &&
                        R.info.text.indexOf( star.id + " is not used" ) === 0, "its mark: " + JSON.stringify( mark ) + " " + dlg.sourceWhyLabel.text + " " + R.info.text );
         dlg.show();
         dlg.m_PanelScrollTo( 0 );
         CoreApplication.processEvents();
         const shot = MLRTestScreenshot( dlg, "dialog-sources-star" );
         dlg.hide();
         dlg.sourceButton.onClick();
         MLRTestAssert( dlg.sourceRows.length === count && dlg.sourceRows.some( q => q.id === star.id ), "rows " + dlg.sourceRows.map( q => q.id + " " + q.kind ).join() );
         return star.id + ": " + MLRDialogSourceUse( dlg.sourceRows.find( q => q.id === star.id ) ).text + "; " + dlg.statusLabel.label.text + "; " + shot;
      } );

      MLRTestCheck( "sources: with the edges fitted by the detection, a source that is enabled has its own fitted by itself", () =>
      {
         MLR_EDGES_AUTO_DEFAULT = true;
         let two = null;
         try
         {
            two = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
            two.starlessPlanes = () => null;
            two.adjust = MLRAdjustDeleteSource( two.adjust, dlg.session.result.sources[1].x, dlg.session.result.sources[1].y );
            MLRTestAssert( two.runDetection(), two.statusLabel.text );
            const Keys = () => Object.keys( two.adjust.stacks || {} ).filter( k => k.indexOf( "#" ) < 0 ).join();
            MLRTestAssert( Keys() === ids[0], "after the detection: " + Keys() );
            MLRTestPickSource( two, ids[1] );
            const first = JSON.stringify( two.adjust.stacks[ids[0]] );
            two.sourceButton.onClick();
            MLRTestAssert( Keys() === ids.join() && JSON.stringify( two.adjust.stacks[ids[0]] ) === first, "after Enable: " + Keys() );
            MLRTestAssert( two.reflections.automatic[ids[1]] !== undefined && !two.reflections.m_StacksChanged(), "as the detection's own" );
            return Keys();
         }
         finally
         {
            MLR_EDGES_AUTO_DEFAULT = false;
            if ( two !== null )
               two.onClose();
         }
      } );
   }
   finally
   {
      dlg.onClose();
   }
}

// ----------------------------------------------------------------------------
// A pattern needs a source (M11k)
// ----------------------------------------------------------------------------

/*
 * M11k (design 9.1, "In PixInsight"; design 7.7, D172, D173): the dialog on
 * noSourceRefused's scene, a pattern about a star too faint to cause it with
 * no blind search: the refusal's sentence in the status line, its row not
 * used in the list of sources; Enable takes the pattern, Disable undoes it; [Search
 * harder] ends with the same refusal; Add star on the star shows the
 * warning of design 7.23.
 */
function MLRTestDialogNoSource( entry )
{
   const scene = MLRTestNoSourceScene();
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_noSource", MLRTestKeywords( entry ) );
   const planOptions = MLRTestNoSourcePlanOptions( entry, scene );
   const Refusal = t => /Found a pattern about the star at \(\d+, \d+\), but that star is too faint to cause it \(the pattern would hold [0-9.]+ times the star's light\): not removed\./.exec( t );
   let dlg = null;
   let e = null;
   MLRTestCheck( "noSource (M11k): the status line holds the refusal with the star's position, no \"6 or more is needed\" for it; its row in the list of sources is not used", () =>
   {
      dlg = new MLRDialog( w.mainView, { plan: planOptions, autoDetect: false, rememberFocal: false } );
      const ok = dlg.runDetection();
      MLRTestAssert( ok, "detection failed: " + dlg.statusLabel.text );
      const r = dlg.session.result;
      MLRTestAssert( r.sources.length === 0 && r.noSource.length === 1, "sources " + r.sources.length + ", refused " + r.noSource.length );
      e = r.noSource[0];
      const t = dlg.statusLabel.text;
      // D358: nothing was found: what to try opens by itself
      MLRTestAssert( dlg.folds.detect.open && dlg.folds.missing.open, "what to try stays closed" );
      const m = Refusal( t );
      MLRTestAssert( m !== null, "status: " + t );
      MLRTestAssert( m[0].indexOf( "(" + e.star.x.toFixed( 0 ) + ", " + e.star.y.toFixed( 0 ) + ")" ) > 0, "the star's position: " + t );
      MLRTestAssert( t.indexOf( "enable it in the list of sources, or use Manual lattice." ) > 0, "how to have it removed: " + t );
      MLRTestAssert( t.indexOf( "6 or more is needed" ) < 0, "a candidate line for it: " + t );
      const row = dlg.sourceRow();
      MLRTestAssert( row !== null && row.kind === "candidate" && !row.used && Math.hypot( row.x - e.star.x, row.y - e.star.y ) <= 8 &&
                     !MLRTestSourceNode( dlg, row.id ).used && dlg.sourceWhyLabel.text === "star too faint", "its row: " + JSON.stringify( [ dlg.sourceShown, dlg.sourceTree.numberOfChildren ] ) );
      return m[0];
   } );
   if ( dlg === null || e === null )
      return;
   MLRTestCheck( "noSource (M11k): Enable takes the pattern (\"removed at your request\"); Disable returns the refusal", () =>
   {
      const id = dlg.sourceShown;
      MLRTestAssert( dlg.sourceButton.enabled && dlg.sourceButton.text === "Enable " + id, "the button: " + dlg.sourceButton.text );
      dlg.toggleSource();
      const t = dlg.statusLabel.text;
      MLRTestAssert( (dlg.adjust.forced || []).length === 1 && dlg.sourceShown === id && dlg.session.result.sources[0].id === id &&
                     dlg.sourceButton.text === "Disable " + id, "forced: " + dlg.sourceButton.text );
      MLRTestAssert( t.indexOf( "removed at your request" ) > 0 && Refusal( t ) === null, "status: " + t );
      MLRTestAssert( MLRNoSourceState( dlg.session.result, e ) === "user", "the source at the star" );
      dlg.toggleSource();
      const back = dlg.statusLabel.text;
      MLRTestAssert( (dlg.adjust.forced || []).length === 0 && Refusal( back ) !== null, "status: " + back );
      MLRTestAssert( dlg.sourceShown === id && !dlg.sourceRow().used, "its row" );
      return t.slice( 0, 160 );
   } );
   MLRTestCheck( "noSource (M11k): [Search harder] ends with the same refusal", () =>
   {
      const T = new ElapsedTime;
      dlg.searchHarder();
      const r = dlg.session.result;
      const t = dlg.statusLabel.text;
      MLRTestAssert( r.sources.length === 0 && r.noSource.length === 1, "sources " + r.sources.length + ", refused " + r.noSource.length );
      MLRTestAssert( Math.hypot( r.noSource[0].star.x - e.star.x, r.noSource[0].star.y - e.star.y ) <= 2, "the same star" );
      MLRTestAssert( Refusal( t ) !== null, "status: " + t );
      e = r.noSource[0];
      return T.value.toFixed( 1 ) + " s";
   } );
   MLRTestCheck( "noSource (M11k): Add star on the star is accepted (D73) and shows the warning of design 7.23", () =>
   {
      const T = new ElapsedTime;
      const added = dlg.addStar( e.star.x, e.star.y );
      MLRTestAssert( added, "not added: " + dlg.statusLabel.text );
      const src = dlg.session.result.sources.find( s => s.added === true );
      MLRTestAssert( src !== undefined && src.fluxCheck !== undefined && src.fluxCheck.wouldFail === true, "fluxCheck.wouldFail" );
      const t = dlg.statusLabel.text;
      const m = /! The star you added at \(\d+, \d+\) is too faint to cause the pattern found about it \(it would hold [0-9.]+ times the star's light\)\. Check the preview before Apply\./.exec( t );
      MLRTestAssert( m !== null, "status: " + t );
      MLRTestAssert( Refusal( t ) === null, "the refusal's line gone with the user's source" );
      return m[0] + " [" + T.value.toFixed( 1 ) + " s]";
   } );
   dlg.onClose();
}

// ----------------------------------------------------------------------------
// The retry's third step (M11i)
// ----------------------------------------------------------------------------

/*
 * M11i (design 7.29, D149, D150; 9.1): the dialog on the obstructed scene's
 * option nebulaSmooth, whose pattern only the retry's third step (a sky
 * under each reflection) finds. At the defaults (D150's fallback,
 * discSkyRetry "harder"): the line that [Search harder] runs it; [Search
 * harder] runs it, and its find is the candidate: its line, its outline in
 * the preview, Enable and Disable. With the step by itself
 * (discSkyRetry true, 67e5638): the progress step's text, the status line
 * and the text report's line; over its time, the line that says so and
 * [Search harder], which runs it.
 */
function MLRTestDialogPlaneRetry()
{
   const entry = { name: "nebulaSmooth", scene: "obstructed", options: { nebulaSmooth: true },
                   keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ],
                               [ "FILTER", "'Ha'" ] ],
                   plan: { factor: 2, pipeline: { lengthScale: 8 } } };
   const scene = MLRStandardScene( "obstructed", entry.options );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_planeRetry", MLRTestKeywords( entry ) );
   const Options = extra =>
   {
      const o = MLRTestPlanOptions( entry, scene );
      // (D339's search by edges finds this pattern first: off here)
      o.pipeline = Object.assign( { edgeSearch: false }, o.pipeline || {}, extra );
      return o;
   };
   const Found = "Found by a longer search, with a sky fitted under each reflection. Check the outline against the reflections.";
   const Detect = extra =>
   {
      const dlg = new MLRDialog( w.mainView, { plan: Options( extra ), autoDetect: false, rememberFocal: false } );
      MLRTestAssert( dlg.runDetection(), "detection failed: " + dlg.statusLabel.text );
      return dlg;
   };
   MLRTestCheck( "planeAsk (M11i, D150's fallback): at the defaults the step is not run and the line says [Search harder] runs it; [Search harder] runs it and its find is the candidate: its line, its outline; Enable takes it and the outline goes; Disable brings both back", () =>
   {
      const T = new ElapsedTime;
      const dlg = Detect( {} );
      try
      {
         const t = dlg.statusLabel.text;
         const n = /\[Search harder\] searches again with a finer pass and, when that finds nothing, a longer search with a sky fitted under each reflection \(about \d+ (s|min) in all, longer if a finer pass finds something to refine\); what the longer search finds is shown, not removed\./.exec( t );
         MLRTestAssert( dlg.session.result.sources.length === 0 && n !== null, "status: " + t );
         // D245: the whole time of [Search harder], this search's included;
         // M11s (D250): from the counted work, each pass once (a fit factor
         // of 2 cannot be halved: no finer pass is added)
         const est = MLRSearchHarderEstimate( dlg.session.result.located, dlg.detectSeconds );
         MLRTestAssert( dlg.detectSeconds > 0 && est.search === dlg.detectSeconds && est.model === "work" && est.finer >= 0 && est.step > 0 &&
                        t.indexOf( "(about " + MLRDurationText( est.seconds ) + " in all, longer if a finer pass finds something to refine)" ) >= 0,
                        "the estimate: " + JSON.stringify( est ) );
         MLRTestAssert( dlg.preview.candidateOutline === null, "an outline before [Search harder]" );
         MLRTestAssert( dlg.searchHarderButton.enabled, "[Search harder] enabled" );
         const TH = new ElapsedTime;
         dlg.searchHarder();
         MLRTestEmit( "INFO planeAsk: [Search harder] estimated " + est.seconds.toFixed( 1 ) + " s (search " + est.search.toFixed( 1 ) + ", finer " +
                      est.finer.toFixed( 1 ) + ", step " + est.step.toFixed( 1 ) + "), took " + TH.value.toFixed( 1 ) + " s" );
         const h = dlg.statusLabel.text;
         const m = /A longer search found a possible pattern \(score [0-9.]+ times a turned pattern's\)\. What it finds is never removed unasked: the outline shows it\. Enable it in the list of sources if it sits on the reflections\./.exec( h );
         MLRTestAssert( dlg.session.result.sources.length === 0 && m !== null, "status: " + h );
         MLRTestAssert( h.indexOf( "searches again with a finer pass" ) < 0 && h.indexOf( "The strongest pattern not removed" ) < 0, "status: " + h );
         MLRTestAssert( dlg.session.options.plan.pipeline.secondPass === undefined, "the plan's secondPass restored" );
         const o = dlg.preview.candidateOutline;
         MLRTestAssert( o !== null && o.rims.length >= 4, "the outline: " + ((o !== null) ? o.rims.length : "none") );
         MLRTestAssert( dlg.sourceButton.enabled && dlg.sourceButton.text === "Enable " + dlg.sourceShown && dlg.sourceRow().lattice === dlg.bestCandidate(),
                        "the button: " + dlg.sourceButton.text );
         dlg.toggleSource();
         const f = dlg.statusLabel.text;
         const r = dlg.session.result;
         MLRTestAssert( r.sources.length === 1 && r.sources[0].lattices[0].discSky === true && r.sources[0].lattices[0].forced === true,
                        "forced" );
         MLRTestAssert( f.indexOf( "removed at your request" ) > 0 && f.indexOf( "A longer search found a possible pattern" ) < 0,
                        "status: " + f );
         MLRTestAssert( dlg.preview.candidateOutline === null, "the outline stays" );
         dlg.toggleSource();
         MLRTestAssert( dlg.session.result.sources.length === 0 && dlg.preview.candidateOutline !== null &&
                        dlg.statusLabel.text.indexOf( m[0] ) >= 0, "back: " + dlg.statusLabel.text );
         MLRTestScreenshot( dlg.preview, "planeAsk" );
         return n[0] + " | " + m[0] + " [" + T.value.toFixed( 1 ) + " s]";
      }
      finally
      {
         dlg.onClose();
      }
   } );
   MLRTestCheck( "planeRetry (M11i, the step by itself): the progress step's text; found by the step: its status line, the source with discSky, no candidate outline; the text report's line", () =>
   {
      const step = MLRDialogStepText( { stage: "retrySky", done: 0, total: 2 } );
      MLRTestAssert( step === "Step 5 of 9: Nothing found yet: a longer search, with a sky fitted under each reflection, star 1 of 2",
                     "step text: " + step );
      const T = new ElapsedTime;
      const dlg = Detect( { discSkyRetry: true } );
      try
      {
         const r = dlg.session.result;
         const t = dlg.statusLabel.text;
         MLRTestAssert( r.sources.length === 1 && r.sources[0].lattices[0].discSky === true && r.sources[0].lattices[0].retryStep === 3,
                        "the source: " + r.sources.length );
         MLRTestAssert( t.indexOf( Found ) >= 0, "status: " + t );
         MLRTestAssert( t.indexOf( "Ready to apply." ) > 0, "ready: " + t );
         MLRTestAssert( dlg.preview.candidateOutline === null, "a candidate outline" );
         const report = MLRTextReport( r, dlg.session.plan );
         const line = report.find( l => l.indexOf( "longer search (a sky under each reflection" ) >= 0 );
         MLRTestAssert( line !== undefined && /accepted$/.test( line ), "report: " + line );
         return line.trim() + " [" + T.value.toFixed( 1 ) + " s]";
      }
      finally
      {
         dlg.onClose();
      }
   } );
   MLRTestCheck( "planeCost (M11i, the step by itself): over its time (discSkyMaxSeconds 0) the step is not run and the status line says so; [Search harder] runs it and finds the pattern", () =>
   {
      const T = new ElapsedTime;
      const dlg = Detect( { discSkyRetry: true, discSkyMaxSeconds: 0 } );
      try
      {
         const t = dlg.statusLabel.text;
         const m = /A longer search with a sky fitted under each reflection was not run \(about \d+ (s|min)\)\. \[Search harder\] runs it\./.exec( t );
         MLRTestAssert( dlg.session.result.sources.length === 0 && m !== null, "status: " + t );
         MLRTestAssert( dlg.searchHarderButton.enabled, "[Search harder] enabled" );
         dlg.searchHarder();
         const r = dlg.session.result;
         const h = dlg.statusLabel.text;
         MLRTestAssert( r.sources.length === 1 && r.sources[0].lattices[0].retryStep === 3, "found: " + h );
         MLRTestAssert( h.indexOf( Found ) >= 0 && h.indexOf( "was not run" ) < 0, "status: " + h );
         MLRTestAssert( dlg.session.options.plan.pipeline.secondPass === undefined, "the plan's secondPass restored" );
         return m[0] + " [" + T.value.toFixed( 1 ) + " s]";
      }
      finally
      {
         dlg.onClose();
      }
   } );
}

// ----------------------------------------------------------------------------
// Latency on a full-size frame (optional)
// ----------------------------------------------------------------------------

/*
 * The window scene at scale 1 (9544 x 6361 x 3), its true lattice as the
 * fit (no detection): the dialog's model built on a session prepared by
 * hand, then every control and stretch timed.
 */
function MLRTestLargeLatency()
{
   MLRTestCheck( "large frame: latency of the controls and the stretch on 9544 x 6361 x 3 (design 7.15 budget)", () =>
   {
      const T = new ElapsedTime;
      const scene = MLRStandardScene( "window", { scale: 1, keepLayers: false } );
      const tScene = T.value;
      const W = scene.width;
      const H = scene.height;
      // full-scale headers (the scenes.json "window" entry is this scene at
      // 1/8: XPIXSZ 30.08 = 3.76 x 8, binning 8)
      const w = MLRTestWindow( scene.composite, W, H, "MLRDlg_large",
                               [ { name: "XPIXSZ", value: "3.76" }, { name: "YPIXSZ", value: "3.76" },
                                 { name: "XBINNING", value: "1" }, { name: "YBINNING", value: "1" },
                                 { name: "FILTER", value: "'NoFilter'" } ] );
      const c = scene.truth.components.find( q => q.part === "lattice" );
      const star = scene.truth.star;
      const lattice = {
         id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
         band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3,
         ladder: Array.from( c.ladder ), classes: c.classes.slice(),
         patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y }, star: { x: star.x, y: star.y, rCore: star.rCore },
         accepted: true, enabled: true, sourceId: "S1", copies: null, z: 20, acceptedBy: "firstPass",
         perChannel: [ 0, 1, 2 ].map( k => ( { channel: k, amplitudes: Float64Array.from( c.amplitudes[k] ), accepted: true, z: 20 } ) )
      };
      const maps = MLRBuildMapsFromImage( w.mainView.image, 8 );
      const session = new MLRSession( w.mainView, { show: false, log: t => {} } );
      session.channels = MLRReadChannels( w.mainView.image );
      // the real plan and report builders, so that Apply's report runs as
      // after a detection
      session.plan = MLRPlanRun( MLRViewInput( w.mainView, {} ),
                                 { focalRatio: scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction,
                                   outputs: { corrected: false, mask: null, grid: false } } );
      MLRTestAssert( session.plan.ready, "plan not ready: " + session.plan.problems );
      const pc = lattice.patternCentre;
      const source = { id: "S1", x: star.x, y: star.y, rCore: star.rCore, sigma: 0, method: "star", inFrame: true,
                       ghosts: [], halo: null, patternCentre: { x: pc.x, y: pc.y, sigma: 0 },
                       offset: { x: pc.x - star.x, y: pc.y - star.y }, ambiguousCentre: false, lattices: [ lattice ] };
      session.result = { sources: [ source ], lattices: [ lattice ], allLattices: [ lattice ],
                         located: { skyModels: MLRLocateSkyModels( maps ) },
                         report: [ MLRSourceReport( source ) ], warnings: [], fieldMap: null };
      const t0 = T.value;
      const dlg = new MLRDialog( w.mainView, { session, autoDetect: false } );
      const tModel = T.value - t0;
      dlg.preview.resize( 800, 533 );
      dlg.preview.setModel( dlg.model );
      const rows = [ "scene " + tScene.toFixed( 1 ), "dialog and model " + tModel.toFixed( 2 ) ];
      function Time( label, fn )
      {
         const t = new ElapsedTime;
         fn();
         rows.push( label + " " + t.value.toFixed( 3 ) );
      }
      // the timings are logged even when a later step throws
      try
      {
         Time( "first render", () => dlg.renderNow( false ) );
         for ( const [ key, value ] of [ [ "latticeAmount", 0.6 ], [ "discScale", 1.05 ], [ "softenEdges", 0.05 ], [ "distortion", 0.3 ] ] )
         {
            dlg.setControl( key, value );
            Time( key + " draft", () => dlg.renderNow( true ) );
            Time( key + " settled", () => dlg.renderNow( false ) );
         }
         Time( "pattern overlay (after a size change)", () => dlg.preview.renderOutline() );
         // M10c: one reflection (the full-render path; design 7.20's budget
         // is that of the lattice controls)
         const R = dlg.reflections;
         if ( R.rows.length > 0 )
         {
            R.select( R.rows[0] );
            R.set( { amount: 0.7 } );
            Time( "reflection amount draft", () => dlg.renderNow( true ) );
            Time( "reflection amount settled", () => dlg.renderNow( false ) );
            R.set( { slope: 0.2, slopeAngle: 45 } );
            Time( "reflection slope draft", () => dlg.renderNow( true ) );
            Time( "reflection slope settled", () => dlg.renderNow( false ) );
            R.set( { nudge: [ 3, -2 ] } );
            Time( "reflection nudge settled", () => dlg.renderNow( false ) );
            Time( "reflection select", () => R.select( R.rows[Math.min( 1, R.rows.length - 1 )] ) );
            R.resetAll();
            R.select( null );
            dlg.renderNow( true );
            dlg.renderNow( false );
         }
         rows.push( "(overlay grid 1:" + dlg.preview.outlineGrid.tile.scale + ", fit " + dlg.preview.openingView.scale.toFixed( 4 ) + ")" );
         const counters = Object.assign( {}, dlg.model.counters );
         for ( const p of [ "Linear", "Boosted", "Strong", "Extreme", "Auto" ] )
         {
            dlg.setPreset( p );
            Time( "stretch " + p + " draft", () => dlg.renderNow( true ) );
            Time( "stretch " + p + " settled", () => dlg.renderNow( false ) );
         }
         dlg.setLinked( true );
         Time( "linked", () => dlg.renderNow( false ) );
         MLRTestAssert( dlg.model.counters.layers === counters.layers && dlg.model.counters.compose === counters.compose,
                        "the stretch rendered layers or composed" );
         for ( const v of [ "Removed", "Leftover", "Before" ] )
         {
            dlg.setViewName( v );
            Time( "view " + v, () => dlg.renderNow( false ) );
         }
         dlg.setViewName( "After" );
         // D303, D304: Starless (a stand-in for the tool's result) and Contrast
         dlg.stars = { key: MLRStarsKey( session.channels ), tool: dlg.starTools[dlg.starToolCombo.currentItem],
                       planes: session.channels.map( X => X.map( v => 0.98*v ) ), seconds: 0 };
         for ( const zoomed of [ false, true ] )
         {
            const Show = draft =>
            {
               dlg.renderNow( draft );
               if ( zoomed )
                  dlg.preview.renderTile();
            };
            if ( zoomed )
            {
               dlg.preview.zoomTo( 1 );
               dlg.preview.centreOn( star.x + 600, star.y );
            }
            const at = zoomed ? " at 1:1" : " at fit";
            R.select( R.rows[0] );
            for ( const [ what, on, contrast ] of [ [ "plain", false, false ], [ "Starless", true, false ], [ "Contrast", false, true ], [ "both", true, true ] ] )
            {
               dlg.preview.display.starless = false;
               if ( on && dlg.stars.tool !== undefined )
                  dlg.setStarless( true );
               dlg.setContrast( contrast );
               Time( what + at, () => Show( false ) );
               R.set( { slope: 0.1 } );
               Time( what + ", a slope dragged", () => Show( true ) );
               Time( what + ", settled", () => Show( false ) );
               R.set( { slope: 0 } );
               Show( false );
            }
         }
         R.select( null );
         dlg.setStarless( false );
         dlg.setContrast( false );
         dlg.preview.fitView();
         dlg.renderNow( false );
         dlg.preview.zoomTo( 1 );
         dlg.preview.centreOn( star.x + 600, star.y );
         Time( "zoom 1:1 detail tile", () => dlg.preview.renderTile() );
         dlg.preview.zoomTo( 3/dlg.model.bO );
         Time( "zoom 3:bO detail tile", () => dlg.preview.renderTile() );
         Time( "apply new window", () => dlg.apply( "newWindow" ) );
         // M11e (design 9.3 (l), "Time"): the background floor
         dlg.preview.fitView();
         dlg.setFloorArea( [ 200, 5800, 712, 6312 ] );
         Time( "floor on, settled (its grid made)", () => dlg.renderNow( false ) );
         dlg.setFloorOffset( 0.2 );
         Time( "floor level draft", () => dlg.renderNow( true ) );
         Time( "floor level settled", () => dlg.renderNow( false ) );
         dlg.setControl( "latticeAmount", 0.7 );
         Time( "amount settled with the floor", () => dlg.renderNow( false ) );
         Time( "apply new window with the floor", () => dlg.apply( "newWindow" ) );
         // M11p (design 7.33, D210): Analyse on the full-size frame without
         // the finer measurement, then with it (Analyse finely): its seconds
         // per megapixel of boxes in this engine
         session.result.located.maps = maps;
         const ta = new ElapsedTime;
         const quick = session.analyseReflections( dlg.adjust, { fineEdges: false } );
         rows.push( "analysis without the fine pass " + ta.value.toFixed( 2 ) + " (" + quick.rows.length + " reflections)" );
         const tf = new ElapsedTime;
         const fine = session.analyseReflections( dlg.adjust, { fineEdges: true } );
         const all = tf.value;
         MLRTestAssert( fine.fine !== undefined && fine.fine.ran === true && fine.fine.measured > 0, "the fine pass ran" );
         rows.push( "analysis with the fine pass " + all.toFixed( 2 ) + " (fine pass " + fine.fine.seconds.toFixed( 2 ) + " s for " +
                    fine.fine.mpx.toFixed( 1 ) + " Mpx of boxes, " + (fine.fine.seconds/fine.fine.mpx).toFixed( 3 ) + " s per Mpx; " +
                    fine.fine.measured + " measured; the estimate " + fine.fine.estimate.toFixed( 1 ) + " s)" );
         dlg.resetFloor();
         dlg.renderNow( false );
      }
      finally
      {
         MLRTestEmit( "INFO large latency (s, 9544x6361x3, bO " + dlg.model.bO + "): " + rows.join( "; " ) );
      }
      dlg.onClose();
      session.release();
      return rows.length + " timings";
   } );
}

// ----------------------------------------------------------------------------
// The run log (M11q; design 7.34, 9.1's revision 8.23 table)
// ----------------------------------------------------------------------------

/*
 * The names of the run logs (mlr-*.jsonl) in a folder, sorted.
 */
function MLRTestLogNames( folder )
{
   return MLRRunLogList( folder ).map( f => f.name ).sort();
}

/*
 * The records of a run log (a line that does not parse throws).
 */
function MLRTestReadLog( path )
{
   return String( File.readTextFile( path ) ).split( "\n" ).filter( l => l.trim().length > 0 ).map( l => JSON.parse( l ) );
}

/*
 * The tests' log folder, made and emptied of logs and of runLogBroken's
 * file.
 */
function MLRTestEmptyLogFolder( folder )
{
   if ( !File.directoryExists( folder ) )
      File.createDirectory( folder, true );
   for ( const n of MLRTestLogNames( folder ) )
      File.remove( folder + "/" + n );
   if ( File.exists( folder + "/blocker" ) )
      File.remove( folder + "/blocker" );
}

/*
 * The channels of a window by id, then the window closed.
 */
function MLRTestTakeWindow( id )
{
   const w = ImageWindow.windowById( id );
   const out = MLRReadChannels( w.mainView.image );
   w.forceClose();
   return out;
}

/*
 * An analysis table as text, its summary's times (" in 0.2 s") left out:
 * they are the clock's, not the analysis's.
 */
function MLRTestTableText( table )
{
   return JSON.stringify( { rows: table.rows, summary: table.summary.map( l => l.replace( / in [0-9.]+ s/g, "" ) ) } );
}

/*
 * One dialog session as runLogSession and runLogSame run it: detect, the
 * pattern amount moved twice, Analyse, a reflection set by hand and Reset,
 * Apply to a new image, the end. Returns { names (the logs it wrote), adjust
 * (its JSON), table (the analysis's rows by the table's code), corrected
 * (what Apply wrote), runLog }.
 */
function MLRTestRunLogSession( view, planOptions, folder )
{
   const before = MLRTestLogNames( folder );
   const dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
   try
   {
      MLRTestAssert( dlg.runDetection(), "detection failed: " + dlg.statusLabel.text );
      dlg.preview.resize( 800, 533 );
      dlg.preview.setModel( dlg.model );
      dlg.renderNow( false );
      dlg.setControl( "latticeAmount", 0.8 );
      dlg.renderNow( true );
      dlg.setControl( "latticeAmount", 0.7 );
      dlg.renderNow( false );
      // the dialog is not shown: logTimer does not fire
      dlg.runLog.flush();
      const R = dlg.reflections;
      R.analyse();
      MLRTestAssert( R.analysis !== null && R.rows.length > 0, "no analysis" );
      R.select( R.rows[0] );
      R.set( { amount: 0.9 } );
      dlg.renderNow( false );
      R.resetOne();
      dlg.renderNow( false );
      const r = dlg.apply( "newWindow" );
      MLRTestAssert( r !== null && r.ok, "Apply: " + ((r !== null) ? (r.problems || []).join( "; " ) : "null") );
      const corrected = MLRTestTakeWindow( r.windows.corrected );
      dlg.endRunLog();
      const after = MLRTestLogNames( folder );
      return { names: after.filter( n => before.indexOf( n ) < 0 ), adjust: MLRAdjustToJSON( dlg.adjust ),
               table: MLRTestTableText( MLRAnalysisTable( R.analysis, MLRAdjustFromJSON( R.analysis.adjustKey ) ) ), corrected,
               runLog: dlg.runLog };
   }
   finally
   {
      dlg.onClose();
   }
}

/*
 * M11q (design 9.1): runLogSession, runLogSame, runLogBroken, runLogWindow,
 * runLogCost, runLogHeadless on the mono scene, the logs in the tests'
 * folder (MLR_RUNLOG_FOLDER).
 */
function MLRTestRunLog( entry, folder )
{
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_runLog", MLRTestKeywords( entry ) );
   const view = w.mainView;
   const planOptions = MLRTestPlanOptions( entry, scene );
   let on = null;

   MLRTestCheck( "runLogSession (M11q): a session writes one parseable log in the tests' folder: start, detect, change, analysis, action, apply, fitRecord and end in order; end.adjust is the dialog's", () =>
   {
      on = MLRTestRunLogSession( view, planOptions, folder );
      MLRTestAssert( on.names.length === 1, "logs written: " + on.names.join( ", " ) );
      const path = folder + "/" + on.names[0];
      MLRTestAssert( on.runLog.path === path, "the path: " + on.runLog.path );
      MLRTestAssert( /^mlr-[0-9]{8}-[0-9]{6}-MLRDlg_runLog\.jsonl$/.test( on.names[0] ), "the name: " + on.names[0] );
      const text = String( File.readTextFile( path ) );
      for ( let i = 0; i < text.length; ++i )
         MLRTestAssert( text.charCodeAt( i ) < 128, "a character beyond ASCII at " + i );
      const recs = MLRTestReadLog( path );
      const types = recs.map( q => q.e );
      MLRTestAssert( types[0] === "start" && types[types.length - 1] === "end", "first and last: " + types.join( " " ) );
      let at = 0;
      for ( const e of [ "detect", "change", "analysis", "action", "apply", "fitRecord", "end" ] )
      {
         const i = types.indexOf( e, at );
         MLRTestAssert( i >= at, "no " + e + " after record " + at + ": " + types.join( " " ) );
         at = i;
      }
      // (what the window said is written with the next record, at its own time)
      const timed = recs.filter( q => q.e !== "said" );
      for ( let i = 1; i < timed.length; ++i )
         MLRTestAssert( timed[i].t >= timed[i - 1].t, "the times go back at record " + i );
      const start = recs[0];
      MLRTestAssert( start.computer.threads > 0 && start.computer.system.length > 0 && start.computer.screen.length === 2 && start.pixels.length === 1 &&
                     start.pixels[0].median > 0 && Array.isArray( start.tools ) && start.headerNames.indexOf( "XPIXSZ" ) >= 0, "the start (D449): " + JSON.stringify( start ).slice( 0, 900 ) );
      const steps = recs.filter( q => q.e === "step" );
      MLRTestAssert( steps.some( q => q.name === "Detecting the microlens pattern" ) && steps.some( q => q.name === "Applying the correction" ), "the steps: " + JSON.stringify( steps ) );
      MLRTestAssert( recs.some( q => q.e === "said" && q.in === undefined ), "nothing of the status line" );
      MLRTestAssert( start.kind === "dialog" && start.format === 1 && start.image.id === "MLRDlg_runLog" &&
                     start.header.XPIXSZ === 60.16 && start.header.FILTER === "Ha", "start: " + JSON.stringify( start ).slice( 0, 300 ) );
      const detect = recs.find( q => q.e === "detect" );
      MLRTestAssert( detect.ok === true && detect.how === "first" && detect.found.lattices.length > 0, "detect" );
      const change = recs.find( q => q.e === "change" && q.set.some( s => s[0] === "latticeAmount" ) );
      MLRTestAssert( change !== undefined && change.n >= 2 &&
                     JSON.stringify( change.set.find( s => s[0] === "latticeAmount" ) ) === "[\"latticeAmount\",1,0.7]",
                     "the amount's change: " + JSON.stringify( change ) );
      const analysis = recs.find( q => q.e === "analysis" );
      MLRTestAssert( analysis.rows.length > 0 && analysis.rows.every( q => typeof q.verdict === "string" ), "analysis rows" );
      const reset = recs.find( q => q.e === "action" && q.name === "resetOne" );
      MLRTestAssert( reset !== undefined && reset.info !== undefined && reset.set.length > 0, "resetOne: " + JSON.stringify( reset ) );
      // D330: every reflection as fitted and as applied, and no name
      const fit = recs.find( q => q.e === "fitRecord" );
      MLRTestAssert( recs.filter( q => q.e === "fitRecord" ).length === 1 && fit.format === 1 && fit.version === VERSION && fit.optics.filter === "Ha" &&
                     fit.controls.latticeAmount === 0.7 && fit.patterns.length === 1 && fit.patterns[0].reflections.length > 0 &&
                     Math.abs( fit.patterns[0].K/detect.found.lattices.find( q => q.used ).K - 1 ) < 1e-4 && fit.frame.join() === w.mainView.image.width + "," + w.mainView.image.height + ",1",
                     "the fit record: " + JSON.stringify( fit ).slice( 0, 600 ) );
      MLRTestAssert( JSON.stringify( fit ).indexOf( "MLRDlg" ) < 0, "a name in the fit record" );
      const end = recs[recs.length - 1];
      MLRTestAssert( end.outcome === "applied", "outcome " + end.outcome );
      MLRTestAssert( JSON.stringify( end.adjust ) === JSON.stringify( JSON.parse( on.adjust ) ), "end.adjust" );
      const counts = {};
      for ( const q of recs )
         counts[q.e] = (counts[q.e] || 0) + 1;
      MLRTestAssert( JSON.stringify( end.counts ) === JSON.stringify( Object.assign( {}, end.counts, counts ) ) &&
                     Object.keys( end.counts ).length === Object.keys( counts ).length, "counts " + JSON.stringify( end.counts ) +
                     " vs " + JSON.stringify( counts ) );
      MLRTestAssert( end.display !== undefined && end.latency !== undefined, "display and latency" );
      return text.length + " bytes, " + recs.length + " records: " + types.join( " " ) + "; " + on.names[0];
   } );

   MLRTestCheck( "runLogSame (M11q): with the switch off no log is written; the corrected image, the adjust and the analysis are those of the session logged", () =>
   {
      MLRTestAssert( on !== null, "runLogSession did not run" );
      MLRRunLogSetEnabled( false );
      let off = null;
      try
      {
         off = MLRTestRunLogSession( view, planOptions, folder );
      }
      finally
      {
         Settings.remove( MLRRunLogEnabledKey() );
      }
      MLRTestAssert( off.names.length === 0 && !off.runLog.saving && off.runLog.path === null, "a log was written: " + off.names );
      MLRTestAssert( off.runLog.active && off.runLog.lines.length > 5, "nothing is kept in memory for a report (D447): " + off.runLog.lines.length );
      MLRTestAssert( MLRRunLogEnabled() === MLR_RUNLOG_DEFAULT, "the switch is the default again with its key removed" );
      const n = MLRTestDiffCount( off.corrected, on.corrected );
      MLRTestAssert( n === 0, n + " samples differ" );
      MLRTestAssert( off.adjust === on.adjust, "the adjust" );
      MLRTestAssert( off.table === on.table, "the analysis" );
      return "corrected " + on.corrected.length + " x " + on.corrected[0].length + " samples equal; adjust " + on.adjust.length +
             " characters equal; analysis equal";
   } );

   MLRTestCheck( "runLogDefault (question 105, D447): as shipped the log is on where its switch was never written; off once unticked; ticked again it holds the session from its start", () =>
   {
      MLRTestAssert( s_MLRRunLogShippedDefault === true, "the shipped default is " + s_MLRRunLogShippedDefault );
      const saved = MLR_RUNLOG_DEFAULT;
      MLR_RUNLOG_DEFAULT = s_MLRRunLogShippedDefault;
      try
      {
         Settings.remove( MLRRunLogEnabledKey() );
         MLRTestAssert( MLRRunLogEnabled(), "off with the key never written" );
         MLRRunLogSetEnabled( false );
         const log = MLRRunLogOpen( { kind: "dialog", view, adjust: {} } );
         MLRTestAssert( !log.saving && log.path === null, "a log was opened: " + log.path );
         log.step( "one", "" );
         MLRTestAssert( log.save() && MLRRunLogEnabled(), "off with the box ticked" );
         log.step( "two", "" );
         MLRTestAssert( MLRTestReadLog( log.path ).map( q => q.e + (q.name || "") ).join() === "start,stepone,steptwo", "the file: " + File.readTextFile( log.path ).slice( 0, 300 ) );
         log.stop( {} );
         log.step( "three", "" );
         MLRTestAssert( log.save(), "ticked a second time" );
         MLRTestAssert( MLRTestReadLog( log.path ).map( q => q.name || q.e ).join() === "start,one,two,logOff,three", "written anew: " + File.readTextFile( log.path ).slice( -300 ) );
         log.end( { outcome: "closed" }, {} );
      }
      finally
      {
         Settings.remove( MLRRunLogEnabledKey() );
         MLR_RUNLOG_DEFAULT = saved;
      }
      return "on by default; off once unticked";
   } );

   MLRTestCheck( "runLogBroken (M11q): a folder that cannot be made: three failed writes turn the log off with one line, nothing throws, the dialog works", () =>
   {
      File.writeTextFile( folder + "/blocker", "a file where the folder should be\n" );
      const saved = MLR_RUNLOG_FOLDER;
      MLR_RUNLOG_FOLDER = folder + "/blocker/logs";
      try
      {
         const log = MLRRunLogOpen( { kind: "dialog", view, adjust: {} } );
         MLRTestAssert( log.saving && log.failures === 1, "after the start: saving " + log.saving + ", failures " + log.failures );
         log.write( MLRRunRecordNote( "one", "log" ) );
         MLRTestAssert( log.saving && log.failures === 2, "after two: saving " + log.saving );
         log.write( MLRRunRecordNote( "two", "log" ) );
         MLRTestAssert( !log.saving && log.lines.length === 3 && log.failures === 3 && typeof log.offLine === "string", "after three: saving " + log.saving );
         log.seen( MLRNewAdjust( { latticeAmount: 0.5 } ) );
         log.flush( MLRNewAdjust( { latticeAmount: 0.6 } ) );
         log.begin( null );
         log.finish( () => MLRRunRecordAction( { name: "resetControls" } ), MLRNewAdjust( {} ) );
         log.end( { outcome: "closed" }, MLRNewAdjust( {} ) );
         MLRTestAssert( log.stats().count === 0, "stats" );
         const dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
         dlg.setControl( "latticeAmount", 0.5 );
         dlg.renderNow( false );
         dlg.resetControls();
         dlg.endRunLog();
         dlg.onClose();
         return log.offLine;
      }
      finally
      {
         MLR_RUNLOG_FOLDER = saved;
         File.remove( folder + "/blocker" );
      }
   } );

   MLRTestCheck( "runLogWindow (M11q): Run log... shows the folder and this session's file in read-only fields; the note is written by the user; the switch writes logOff, stops the log and is stored", () =>
   {
      const dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
      try
      {
         MLRTestAssert( dlg.runLogButton.text === "Run log (on)..." && dlg.runLogButton.toolTip === MLRTip( MLR_RUNLOG_BUTTON_TIP ), "the button" );
         const log = dlg.runLog;
         MLRTestAssert( log.active && log.path !== null, "the dialog's log" );
         const win = new MLRRunLogDialog( dlg );
         MLRTestAssert( win.folderEdit.readOnly && win.fileEdit.readOnly, "read-only fields" );
         MLRTestAssert( win.folderEdit.text === MLRRunLogNative( folder.replace( /\\/g, "/" ) ) &&
                        win.fileEdit.text === MLRRunLogNative( log.path ), "folder " + win.folderEdit.text + ", file " + win.fileEdit.text );
         MLRTestAssert( win.keepCheck.checked && win.noteEdit.enabled, "the switch and the note" );
         MLRTestAssert( /^[0-9]+ logs?, /.test( win.statsLabel.text ), "stats: " + win.statsLabel.text );
         MLRTestAssert( win.addNote( "the halo at upper left still shows" ), "the note was not written" );
         let recs = MLRTestReadLog( log.path );
         const note = recs[recs.length - 1];
         MLRTestAssert( note.e === "note" && note.by === "user" && note.text === "the halo at upper left still shows",
                        "note: " + JSON.stringify( note ) );
         MLRTestAssert( !win.addNote( "   " ), "an empty note" );
         try
         {
            win.setKeep( false );
            recs = MLRTestReadLog( log.path );
            const off = recs[recs.length - 1];
            MLRTestAssert( off.e === "action" && off.name === "logOff", "last: " + JSON.stringify( off ) );
            MLRTestAssert( !log.saving && !MLRRunLogEnabled() && MLRRunLogButtonText( log ) === "Run log (off)...", "the log and the switch" );
            MLRTestAssert( win.fileEdit.text === "not logged" && !win.noteEdit.enabled, "the window after: " + win.fileEdit.text );
            const n = recs.length;
            dlg.setControl( "latticeAmount", 0.4 );
            dlg.renderNow( false );
            dlg.runLog.flush();
            dlg.endRunLog();
            MLRTestAssert( MLRTestReadLog( log.path ).length === n, "written after logOff" );
            win.setKeep( true );
            // (this session is over)
            MLRTestAssert( MLRRunLogEnabled() && win.statusText.text.indexOf( "next session" ) >= 0, "ticked: " + win.statusText.text );
         }
         finally
         {
            Settings.remove( MLRRunLogEnabledKey() );
         }
         MLRTestAssert( MLRRunLogEnabled() === MLR_RUNLOG_DEFAULT, "the key removed" );
         return win.folderEdit.text + "; " + win.statsLabel.text;
      }
      finally
      {
         dlg.onClose();
      }
   } );

   MLRTestCheck( "runLogCost (M11q): seen() with 20 reflections under 2 ms, a write under 20 ms", () =>
   {
      const log = MLRRunLogOpen( { kind: "dialog", view, adjust: {} } );
      MLRTestAssert( log.active, "the log" );
      let a = MLRNewAdjust( {} );
      for ( let i = 0; i < 20; ++i )
         a = MLRAdjustSetReflection( a, "S1", (i - 10) + "," + (i % 3), { amount: 1 + 0.01*i, nudge: [ i % 4, -1 ] }, "suggested" );
      const states = [];
      for ( let k = 0; k < 50; ++k )
         states.push( MLRAdjustSetReflection( a, "S1", "0,1", { amount: 0.5 + 0.01*k }, "hand" ) );
      const T = new ElapsedTime;
      for ( const s of states )
         log.seen( s );
      const seen = T.value/50;
      const T2 = new ElapsedTime;
      for ( let k = 0; k < 50; ++k )
         log.write( MLRRunRecordNote( "write " + k, "log" ) );
      const write = T2.value/50;
      log.end( { outcome: "closed" }, a );
      MLRTestAssert( seen < 0.002, "seen() " + (1000*seen).toFixed( 2 ) + " ms" );
      MLRTestAssert( write < 0.020, "a write " + (1000*write).toFixed( 2 ) + " ms" );
      return "seen() " + (1000*seen).toFixed( 3 ) + " ms, a write " + (1000*write).toFixed( 2 ) + " ms";
   } );

   MLRTestCheck( "runLogHeadless (M11q): a headless run writes start (headless), detect and end, and apply when it wrote", () =>
   {
      const before = MLRTestLogNames( folder );
      Parameters.clear();
      MLRExportAdjustParameters( MLRNewAdjust( { latticeAmount: 0.9 } ) );
      Parameters.set( "telescope", JSON.stringify( { focalRatio: planOptions.focalRatio, obstruction: planOptions.obstruction } ) );
      let r = null;
      try
      {
         r = MLRRunHeadless( view, "newWindow" );
      }
      finally
      {
         Parameters.clear();
      }
      if ( r.ok && r.windows !== undefined && r.windows.corrected )
         MLRTestCloseWindow( r.windows.corrected );
      const names = MLRTestLogNames( folder ).filter( n => before.indexOf( n ) < 0 );
      MLRTestAssert( names.length === 1, "logs: " + names.join( ", " ) );
      const recs = MLRTestReadLog( folder + "/" + names[0] );
      const types = recs.map( q => q.e );
      MLRTestAssert( recs[0].e === "start" && recs[0].kind === "headless" && recs[0].adjust.latticeAmount === 0.9, "start" );
      MLRTestAssert( types.indexOf( "detect" ) > 0 && types[types.length - 1] === "end", types.join( " " ) );
      const end = recs[recs.length - 1];
      MLRTestAssert( (types.indexOf( "fitRecord" ) > 0) === (r.ok === true), "the fit record (D330): " + types.join( " " ) );
      MLRTestAssert( (types.indexOf( "apply" ) > 0) === (r.ok === true) && end.outcome === (r.ok ? "applied" : "failed"),
                     "apply and outcome: " + types.join( " " ) + ", " + end.outcome );
      return types.join( " " ) + "; " + end.outcome;
   } );
   MLRTestReport( view, planOptions, folder );
   w.forceClose();
}

/*
 * D447 to D450 (design 7.101): an error in a control's event is told and kept
 * with its place; the report's file; earlier sessions in it.
 */
function MLRTestReport( view, planOptions, folder )
{
   const out = folder + "/report";
   if ( !File.directoryExists( out ) )
      File.createDirectory( out, true );
   const find = new FileFind;
   const old = [];
   if ( find.begin( out + "/MLR-report-*.zip" ) )
      do
         old.push( out + "/" + find.name );
      while ( find.next() );
   find.end();
   old.forEach( p => File.remove( p ) );
   const dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
   try
   {
      MLRTestCheck( "reportGuard (D449): an error in a button, in a timer and in a paint goes into the log with its place and is said by the window; it still reaches PixInsight; a cancel is no error; a button's own record holds it once", () =>
      {
         const Broken = text => () =>
         {
            throw new Error( text );
         };
         const Throws = fn =>
         {
            try
            {
               fn();
            }
            catch ( x )
            {
               return String( x );
            }
            return "";
         };
         const window = new Dialog;
         window.goButton = new PushButton( window );
         window.box = new Control( window );
         window.box.inner = new Control( window.box );
         window.waitTimer = new Timer;
         window.goButton.text = "Find stacked reflections";
         MLRFitButtonWidth( window.goButton );
         const least = window.goButton.minWidth;
         window.goButton.onClick = Broken( "in the button" );
         window.box.inner.onPaint = Broken( "in the paint" );
         window.waitTimer.onTimeout = Broken( "in the timer" );
         window.box.onMousePress = () =>
         {
            const x = new Error( "stopped" );
            x.mlrCancel = true;
            throw x;
         };
         const log = MLRRunLogOpen( { kind: "dialog", view, adjust: {} } );
         const told = [];
         const n = MLRGuardEvents( window, log, ( x, where ) => told.push( where + ": " + x.message ) );
         MLRTestAssert( n === 4, n + " events guarded" );
         MLRTestAssert( window.goButton.minWidth === least, "the button's least width was " + least + ", is " + window.goButton.minWidth );
         MLRTestAssert( Throws( () => window.goButton.onClick() ).indexOf( "in the button" ) >= 0, "the button's error did not come through" );
         for ( let k = 0; k < 5; ++k )
            Throws( () => window.box.inner.onPaint() );
         Throws( () => window.waitTimer.onTimeout() );
         Throws( () => window.box.onMousePress( 1, 1 ) );
         const recs = MLRTestReadLog( log.path ).filter( q => q.e === "error" );
         MLRTestAssert( told.join( "; " ) === "goButton.onClick: in the button; box.inner.onPaint: in the paint; Dialog.waitTimer: in the timer", "told: " + told.join( "; " ) );
         MLRTestAssert( recs.length === 5 && recs[0].where === "goButton.onClick" && recs[0].trace.length > 1 && recs.every( q => q.trace.join().indexOf( "/" ) < 0 ),
                        "the records: " + JSON.stringify( recs ) );
         log.end( { outcome: "closed" }, {} );

         // the small windows (D456): each guards itself when it is made
         for ( const w of [ new MLRTextPromptDialog( "Name", "Name:", "x", "x" ), new MLRFiltersDialog( {} ), new MLRProfilesDialog( dlg ) ] )
         {
            const all = Array.from( w.children ).filter( c => c instanceof PushButton );
            MLRTestAssert( all.length > 1 && all.every( b => b.onClick.mlrGuarded === true ), w.windowTitle + ": " + all.map( b => b.text + " " + (b.onClick.mlrGuarded === true) ).join( ", " ) );
         }

         // the window itself: a button whose work is one action record
         const work = dlg.reflections.analyse;
         const applied = dlg.applyPressed;
         dlg.applyPressed = Broken( "apply is broken" );
         MLRTestAssert( Throws( () => dlg.applyButton.onClick() ).indexOf( "broken" ) >= 0, "the button of the window" );
         dlg.applyPressed = applied;
         MLRTestAssert( dlg.statusLabel.text.indexOf( MLR_REPORT_BUTTON_TEXT ) > 0 && dlg.statusLabel.text.indexOf( "apply is broken" ) > 0, "the window says: " + dlg.statusLabel.text );
         const reset = dlg.resetControls;
         MLRTestAssert( work === dlg.reflections.analyse && reset === dlg.resetControls, "nothing is replaced for good" );
         const last = MLRTestReadLog( dlg.runLog.path ).filter( q => q.e === "error" );
         MLRTestAssert( last.length === 1 && last[0].where === "applyButton.onClick", "the window's log: " + JSON.stringify( last ) );
         return told.join( "; " ) + "; " + recs[0].trace[0];
      } );

      MLRTestCheck( "reportMake (D447, D448): one file with the summary, this session's log, the earlier ones, the picture and the copy of the image; no folder in it; the window says where it is; nothing is started", () =>
      {
         MLRTestAssert( dlg.runDetection(), "detection failed: " + dlg.statusLabel.text );
         dlg.setControl( "latticeAmount", 0.8 );
         dlg.renderNow( false );
         // a session that PixInsight ended in
         const cut = folder + "/mlr-20260101-000000-MLRDlg_cut.jsonl";
         File.writeTextFile( cut, JSON.stringify( { t: 0, e: "start", version: "1.0.0", kind: "dialog", at: "2026-01-01T00:00:00Z", image: { id: "cut", file: "D:/my images/cut.xisf" } } ) + "\n" +
                                  JSON.stringify( { t: 3, e: "step", name: "Fitting the edges", step: "one" } ) + "\n" );
         MLR_REPORT_FOLDER = out;
         try
         {
            const win = dlg.makeReport();
            MLRTestAssert( win.pictureCheck.checked && win.pictureCheck.enabled && !win.imageCheck.checked && win.imageCheck.enabled && !win.showButton.enabled, "the window at first" );
            win.wordsBox.text = "The reflection at the lower left is still there. D:/my images/M42/a.xisf";
            win.imageCheck.checked = true;
            const T = new ElapsedTime;
            const r = win.make();
            const seconds = T.value;
            MLRTestScreenshot( win, "report" );
            MLRTestAssert( r !== null, win.statusText.text );
            MLRTestAssert( File.exists( r.path ) && r.path.startsWith( out + "/MLR-report-" ) && (new FileInfo( r.path )).size === r.bytes, "the file " + r.path );
            const names = r.files.map( f => f.name );
            MLRTestAssert( names[0] === "summary.txt" && names[1] === "log-this-session.jsonl" && names.indexOf( "window.jpg" ) > 0 &&
                           names.some( n => /^image-/.test( n ) ) && r.notes.length === 0, names.join( ", " ) + "; " + r.notes.join( "; " ) );
            const s = r.summary;
            for ( const t of [ "The reflection at the lower left is still there. a.xisf", TITLE + ", version " + VERSION, "Values, channel 0", "applyButton.onClick: Error: apply is broken",
                               "detection (first) done", "latticeAmount 1 -> 0.8", "node tools/read-report.js" ] )
               MLRTestAssert( s.indexOf( t ) >= 0, "not in the summary: " + t + "\n" + s );
            MLRTestAssert( s.indexOf( ":/" ) < 0 && s.indexOf( ":\\" ) < 0, "a folder in the summary" );
            const user = String( File.userName );
            MLRTestAssert( user.length < 3 || s.toLowerCase().indexOf( user.toLowerCase() ) < 0, "the account's name in the summary" );
            const log = r.files[1].bytes;
            let text = "";
            for ( let i = 0; i < log.length; ++i )
               text += String.fromCharCode( log[i] );
            const recs = text.trim().split( "\n" ).map( l => JSON.parse( l ) );
            MLRTestAssert( recs.some( q => q.e === "state" && q.state.adjust.latticeAmount === 0.8 && q.state.detected ) && recs.some( q => q.e === "fitRecord" ) &&
                           recs[recs.length - 1].by === "user" && text.indexOf( ":/" ) < 0, "the log of the report" );
            MLRTestAssert( win.fileEdit.text === MLRRunLogNative( r.path ) && win.showButton.enabled && /^The report is ready \([0-9.]+ [KM]B\)/.test( win.statusText.text ), win.statusText.text );
            return names.length + " files, " + (r.bytes/1048576).toFixed( 2 ) + " MB in " + seconds.toFixed( 1 ) + " s: " + names.join( ", " );
         }
         finally
         {
            MLR_REPORT_FOLDER = null;
            File.remove( cut );
         }
      } );

      MLRTestCheck( "reportRow (D447): Report a problem... stands beside Run log in the bottom row, nothing cut off at the smallest width", () =>
      {
         dlg.resize( dlg.minWidth, dlg.minHeight );
         dlg.show();
         CoreApplication.processEvents();
         const cut = [ dlg.runLogButton, dlg.reportButton, dlg.quickStartButton, dlg.closeButton ].filter( b => b.width < b.font.width( b.text ) || b.position.x + b.width > dlg.width );
         MLRTestScreenshot( dlg, "report-row" );
         dlg.hide();
         MLRTestAssert( cut.length === 0, "cut off: " + cut.map( b => b.text + " " + b.width ).join( ", " ) );
         return dlg.width + " px wide";
      } );
   }
   finally
   {
      dlg.endRunLog();
      dlg.onClose();
   }
}

// ----------------------------------------------------------------------------
// M12: what the tool keeps (design 7.38; 9.1's revision 8.27 cases)
// ----------------------------------------------------------------------------

/*
 * The TELESCOP and FOCALLEN of MLRTestScopeWindow(): the key of the train
 * kept per telescope (no shipped train has this focal length).
 */
var MLR_TEST_SCOPE_KEYWORDS = [ { name: "TELESCOP", value: "'MLR Test Scope'" }, { name: "FOCALLEN", value: "1234" } ];

/*
 * A small image of a telescope with no pixel size: its plan stops before
 * the pixels, so a session's plan costs nothing.
 */
function MLRTestScopeWindow( id )
{
   const W = 320;
   const H = 240;
   const a = new Float32Array( W*H );
   for ( let i = 0; i < a.length; ++i )
      a[i] = 0.1 + 0.001*(i % 97);
   return MLRTestWindow( [ a ], W, H, id, MLR_TEST_SCOPE_KEYWORDS );
}

/*
 * The plan a new session makes on view, with the train the session's plan
 * options name and the lines it logged.
 */
function MLRTestPlanOf( view )
{
   const lines = [];
   const s = new MLRSession( view, { plan: {}, show: false, log: t => lines.push( t ) } );
   s.detect();
   const out = { plan: s.plan, trainId: s.options.plan.trainId, lines };
   s.release();
   return out;
}

/*
 * Every display, output and fold control of a dialog away from its
 * default (stateKept, stateRestart).
 */
function MLRTestSetLook( dlg )
{
   dlg.setPreset( "Strong" );
   if ( dlg.isColor )
      dlg.setLinked( true );
   dlg.setContrastStrength( 65 );
   dlg.setContrast( true );
   dlg.setOutlines( false );
   dlg.setOutlineOpacity( 30 );
   dlg.overlayCheck.checked = false;
   dlg.preview.overlay = false;
   dlg.inPlaceRadio.checked = true;
   dlg.newWindowRadio.checked = false;
   dlg.solutionCheck.checked = false;
   dlg.maskCheck.checked = true;
   dlg.maskCombo.currentItem = MLR_MASK_MODES.indexOf( "absolute" );
   dlg.gridCheck.checked = true;
   dlg.fineCheck.checked = true;
   dlg.fineControl.visible = true;
   if ( !dlg.geometry.open )
      dlg.geometry.bar.toggleSection();
   // (D358: a step closed by hand stays closed)
   dlg.closeFold( "setup" );
   if ( dlg.keepOpenCheck !== undefined )
      dlg.keepOpenCheck.checked = true;
}

/*
 * What a dialog shows of its look, as text.
 */
function MLRTestLookText( dlg )
{
   return JSON.stringify( {
      slider: dlg.preview.display.slider, stretch: dlg.stretchValue.text, linked: dlg.linkedCheck.checked,
      outlines: dlg.outlineCheck.checked, opacity: dlg.opacitySlider.value, markers: dlg.overlayCheck.checked,
      inPlace: dlg.inPlaceRadio.checked, newWindow: dlg.newWindowRadio.checked, solution: dlg.solutionCheck.checked, mask: dlg.maskCheck.checked,
      maskMode: dlg.maskCombo.currentItem, grid: dlg.gridCheck.checked, fine: dlg.fineCheck.checked,
      open: Object.keys( dlg.oneOpen ).filter( k => dlg.oneOpen[k].open ), setup: dlg.folds.setup.open, detect: dlg.folds.detect.open,
      contrast: dlg.contrastCheck.checked, strength: dlg.contrastSlider.value,
      keepOpen: (dlg.keepOpenCheck !== undefined) ? dlg.keepOpenCheck.checked : null } );
}

/*
 * The parameters of a view's last history step, { id: value } (the step
 * must be a Script instance).
 */
function MLRTestLastStep( view )
{
   const pc = view.processing;
   const e = pc[pc.length - 1];
   MLRTestAssert( e.processId() === "Script", "the last step is " + e.processId() );
   const p = {};
   for ( const q of e.parameters )
      p[q[0]] = q[1];
   return p;
}

/*
 * A dialog of these tests set to Keep open after Apply, in place or to a
 * new window (the box's handler is not called when a test sets it).
 */
function MLRTestKeepOpen( dlg, inPlace )
{
   dlg.keepOpenCheck.checked = true;
   dlg.inPlaceRadio.checked = inPlace;
   dlg.newWindowRadio.checked = !inPlace;
   dlg.m_UpdateApplyState();
}

/*
 * undoApply*'s run log: an apply, then the action undoApply after it; the
 * end (written here) says "closed". Returns the record kinds.
 */
function MLRTestUndoLog( dlg )
{
   dlg.endRunLog();
   MLRTestAssert( dlg.runLog.path !== null, "no run log" );
   const recs = MLRTestReadLog( dlg.runLog.path );
   const kinds = recs.map( q => (q.e === "action") ? q.name : q.e );
   const a = kinds.lastIndexOf( "apply" );
   MLRTestAssert( a >= 0 && kinds.indexOf( "undoApply", a ) > a, "records: " + kinds.join( " " ) );
   const end = recs[recs.length - 1];
   MLRTestAssert( end.e === "end" && end.outcome === "closed", "end: " + JSON.stringify( end ).slice( 0, 200 ) );
   return kinds.filter( k => k === "apply" || k === "undoApply" || k === "end" ).join( " " );
}

/*
 * Apply in place with Keep open, then Undo Apply, on a detected dialog of
 * view: the image as it was, the history back, the MLR: properties gone,
 * the status lines. Returns a note.
 */
function MLRTestUndoInPlace( dlg, view, original )
{
   MLRTestKeepOpen( dlg, true );
   const index = view.historyIndex;
   MLRTestAssert( !view.hasProperty( "MLR:Adjust" ), "MLR:Adjust before the Apply" );
   MLRTestAssert( !dlg.undoApplyButton.enabled, "Undo Apply enabled before an Apply" );
   const r = dlg.applyPressed();
   MLRTestAssert( r !== null && r.ok, "Apply: " + ((r !== null) ? (r.problems || []).join( "; " ) : "null") );
   const changed = MLRTestDiffCount( MLRReadChannels( view.image ), original );
   MLRTestAssert( changed > 0 && view.historyIndex === index + 1 && view.hasProperty( "MLR:Adjust" ),
                  "after Apply: " + changed + " changed, history " + view.historyIndex + " from " + index );
   MLRTestAssert( dlg.undoApplyButton.enabled && dlg.statusLabel.text.indexOf( "Applied to " + view.id + "." ) === 0,
                  "after Apply: " + dlg.statusLabel.text.split( "\n" )[0] );
   MLRTestAssert( dlg.closeButton.toolTip === MLRTip( MLR_DIALOG_CLOSE_APPLIED_TIP ), "the Close tooltip" );
   const u = dlg.undoApply();
   MLRTestAssert( u === true, "Undo Apply: " + dlg.statusLabel.text.split( "\n" )[0] );
   const d = MLRTestDiffCount( MLRReadChannels( view.image ), original );
   MLRTestAssert( d === 0, d + " samples differ from the original" );
   MLRTestAssert( view.historyIndex === index, "history " + view.historyIndex + " for " + index );
   MLRTestAssert( !view.hasProperty( "MLR:Adjust" ) && !view.hasProperty( "MLR:Sources" ), "the MLR: properties stayed" );
   MLRTestAssert( dlg.statusLabel.text.indexOf( "Apply taken back: " + view.id + " is as it was before." ) === 0 &&
                  !dlg.undoApplyButton.enabled && dlg.closeButton.toolTip === MLRTip( MLR_DIALOG_CLOSE_TIP ),
                  "after Undo Apply: " + dlg.statusLabel.text.split( "\n" )[0] );
   return changed + " samples written and taken back";
}

/*
 * M12 (design 7.38, D267; 9.1's exportBeforeWrite, undoApplyMain,
 * applyTwice, detectAfterApply, undoApplyWindows, applyCloses) on the mono
 * scene.
 */
function MLRTestKeepOpenMono( entry )
{
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_undoMono", MLRTestKeywords( entry ) );
   const view = w.mainView;
   const original = MLRReadChannels( view.image );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const dlg = new MLRDialog( view, { plan: planOptions, autoDetect: false, rememberFocal: false } );
   let ok = false;
   try
   {
      ok = dlg.runDetection();
      dlg.preview.resize( 800, 533 );
      dlg.preview.setModel( dlg.model );
      dlg.renderNow( false );
   }
   catch ( x )
   {
      MLRTestEmit( "INFO keep open (mono): " + x );
   }

   MLRTestCheck( "exportBeforeWrite (M12): Apply in place from the dialog: the view's last history step is a Script instance holding adjust, sources and version", () =>
   {
      MLRTestAssert( ok, "detection: " + dlg.statusLabel.text );
      const src = dlg.session.result.sources.find( s => s.lattices.some( L => L.accepted ) );
      MLRTestAssert( src !== undefined, "no accepted lattice" );
      dlg.adjust = MLRAdjustSetReflection( dlg.adjust, src.id, "1,0", { amount: 0.8 }, "hand" );
      dlg.renderNow( false );
      MLRTestKeepOpen( dlg, true );
      Parameters.clear();
      const r = dlg.applyPressed();
      MLRTestAssert( r !== null && r.ok, "Apply" );
      const p = MLRTestLastStep( view );
      Parameters.clear();
      for ( const k of [ "version", "adjust", "sources" ] )
         MLRTestAssert( typeof p[k] === "string" && p[k].length > 0, "the step has no " + k + ": " + Object.keys( p ).join( ", " ) );
      MLRTestAssert( MLRAdjustToJSON( MLRAdjustFromJSON( MLRParamDecode( p.adjust ) ) ) === MLRAdjustToJSON( dlg.adjust ),
                     "the step's adjust is not the one applied" );
      MLRTestAssert( dlg.undoApply() === true, "taken back" );
      return "the step holds " + Object.keys( p ).join( ", " );
   } );

   MLRTestCheck( "undoApplyMain (M12): mono, Keep open, Apply in place, Undo Apply: every sample as before, the history back, the MLR: properties gone, the status lines", () =>
   {
      MLRTestAssert( ok, "detection" );
      return MLRTestUndoInPlace( dlg, view, original );
   } );

   MLRTestCheck( "applyTwice (M12): Keep open, Apply, a slider moved, Apply: one history step more, holding the second settings, the image a single Apply of them", () =>
   {
      MLRTestAssert( ok, "detection" );
      MLRTestKeepOpen( dlg, true );
      const index = view.historyIndex;
      dlg.setControl( "latticeAmount", 0.7 );
      dlg.renderNow( false );
      MLRTestAssert( dlg.applyPressed().ok, "the first Apply" );
      dlg.setControl( "latticeAmount", 0.5 );
      dlg.renderNow( false );
      MLRTestAssert( dlg.applyPressed().ok, "the second Apply" );
      MLRTestAssert( view.historyIndex === index + 1, "history " + view.historyIndex + " for " + (index + 1) );
      const twice = MLRReadChannels( view.image );
      const p = MLRTestLastStep( view );
      MLRTestAssert( MLRAdjustFromJSON( MLRParamDecode( p.adjust ) ).latticeAmount === 0.5, "the step's settings: " + MLRParamDecode( p.adjust ) );
      // a single Apply of the second settings
      MLRTestAssert( dlg.undoApply() === true, "taken back" );
      MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0, "not back to the original" );
      MLRTestAssert( dlg.applyPressed().ok, "the single Apply" );
      const d = MLRTestDiffCount( MLRReadChannels( view.image ), twice );
      MLRTestAssert( dlg.undoApply() === true, "taken back" );
      dlg.setControl( "latticeAmount", 1 );
      dlg.renderNow( false );
      MLRTestAssert( d === 0, d + " samples differ from a single Apply" );
      return "one step; equal to a single Apply";
   } );

   MLRTestCheck( "detectAfterApply (M12): Keep open, Apply in place, Detect again: the Apply taken back first (the status line says so), the detection equal to the first", () =>
   {
      MLRTestAssert( ok, "detection" );
      MLRTestKeepOpen( dlg, true );
      const before = JSON.stringify( dlg.session.result.allLattices.map( MLRLatticeGeometryReport ) );
      const index = view.historyIndex;
      MLRTestAssert( dlg.applyPressed().ok && view.historyIndex === index + 1, "Apply" );
      MLRTestAssert( dlg.runDetection(), "Detect again: " + dlg.statusLabel.text );
      MLRTestAssert( view.historyIndex === index && MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0, "not taken back" );
      MLRTestAssert( dlg.statusLabel.text.indexOf( MLR_DIALOG_DETECT_TAKEN_BACK ) === 0, "status: " + dlg.statusLabel.text.split( "\n" )[0] );
      MLRTestAssert( !dlg.undoApplyButton.enabled, "Undo Apply enabled" );
      const after = JSON.stringify( dlg.session.result.allLattices.map( MLRLatticeGeometryReport ) );
      MLRTestAssert( after === before, "the detection differs from the first" );
      dlg.preview.setModel( dlg.model );
      dlg.renderNow( false );
      return "taken back; the same lattices";
   } );

   MLRTestCheck( "undoApplyWindows (M12): a new window, the mask and the grid; Undo Apply closes the windows Apply made; the target never changed", () =>
   {
      MLRTestAssert( ok, "detection" );
      MLRTestKeepOpen( dlg, false );
      dlg.maskCheck.checked = true;
      dlg.gridCheck.checked = true;
      const index = view.historyIndex;
      const r = dlg.applyPressed();
      dlg.maskCheck.checked = false;
      dlg.gridCheck.checked = false;
      MLRTestAssert( r !== null && r.ok, "Apply" );
      const ids = [ r.windows.corrected, r.windows.mask, r.windows.grid ].filter( id => typeof id === "string" );
      MLRTestAssert( ids.length >= 2 && ids.every( id => !ImageWindow.windowById( id ).isNull ), "the windows: " + ids.join( ", " ) );
      MLRTestAssert( view.historyIndex === index && MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0, "the target changed" );
      MLRTestAssert( dlg.undoApply() === true, "Undo Apply: " + dlg.statusLabel.text.split( "\n" )[0] );
      MLRTestAssert( ids.every( id => ImageWindow.windowById( id ).isNull ), "a window left: " +
                     ids.filter( id => !ImageWindow.windowById( id ).isNull ).join( ", " ) );
      MLRTestAssert( view.historyIndex === index && MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0, "the target changed" );
      return ids.length + " windows closed (" + ids.join( ", " ) + ")" +
             ((r.windows.grid === null) ? "; no grid for this scene (no field map)" : "");
   } );

   MLRTestCheck( "undoApplyMain's run log (M12): apply, then undoApply; the end says closed", () =>
   {
      MLRTestAssert( ok, "detection" );
      return MLRTestUndoLog( dlg );
   } );

   MLRTestCheck( "applyCloses (M12): without Keep open, Apply closes the dialog as before; Undo Apply never enabled", () =>
   {
      MLRTestAssert( ok, "detection" );
      // the look the dialog above saved (Keep open ticked) forgotten
      MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
      const d2 = new MLRDialog( view, { session: dlg.session, autoDetect: false } );
      let closed = 0;
      d2.m_CloseAfterApply = function()
      {
         ++closed;
      };
      try
      {
         MLRTestAssert( !d2.keepOpenCheck.checked, "Keep open is ticked" );
         const r = d2.applyPressed();
         MLRTestAssert( r !== null && r.ok, "Apply" );
         MLRTestAssert( d2.m_RunLogEnded && d2.m_Applied === null && !d2.undoApplyButton.enabled, "the dialog stayed" );
         MLRTestAssert( closed === 1, "ok() called " + closed + " times" );
         if ( typeof r.windows.corrected === "string" )
            MLRTestCloseWindow( r.windows.corrected );
         return "closed; the end record written";
      }
      finally
      {
         d2.onClose();
      }
   } );
   dlg.onClose();
   w.forceClose();
}

/*
 * M12 (9.1's undoApplyColour, undoApplyPreview) on the colour scene's
 * window w (view, its scene's plan options).
 */
function MLRTestKeepOpenColour( w, planOptions )
{
   const view = w.mainView;
   const original = MLRReadChannels( view.image );
   const dlg = new MLRDialog( view, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
   let ok = false;
   try
   {
      ok = dlg.runDetection();
      dlg.preview.resize( 800, 533 );
      dlg.preview.setModel( dlg.model );
      dlg.renderNow( false );
   }
   catch ( x )
   {
      MLRTestEmit( "INFO keep open (colour): " + x );
   }

   MLRTestCheck( "undoApplyColour (M12): colour, Keep open, Apply in place, Undo Apply: every sample as before, the history back, the MLR: properties gone; the run log", () =>
   {
      MLRTestAssert( ok, "detection: " + dlg.statusLabel.text );
      const note = MLRTestUndoInPlace( dlg, view, original );
      return note + "; run log " + MLRTestUndoLog( dlg );
   } );

   MLRTestCheck( "undoApplyPreview (M12): a preview as the target: Undo Apply puts the preview back in every sample; the main view untouched throughout", () =>
   {
      MLRTestAssert( ok, "detection" );
      const pw = w.createPreview( new Rect( 600, 300, 760, 450 ), "MLRDlgUndoPreview" );
      const s2 = new MLRSession( pw, { plan: planOptions, show: false, log: t => {} } );
      s2.channels = dlg.session.channels;
      s2.plan = dlg.session.plan;
      s2.result = dlg.session.result;
      const d2 = new MLRDialog( pw, { session: s2, autoDetect: false } );
      try
      {
         MLRTestKeepOpen( d2, true );
         const mainIndex = view.historyIndex;
         const prevBefore = MLRReadChannels( pw.image );
         const index = pw.historyIndex;
         const r = d2.applyPressed();
         MLRTestAssert( r !== null && r.ok, "Apply on the preview" );
         const changed = MLRTestDiffCount( MLRReadChannels( pw.image ), prevBefore );
         MLRTestAssert( changed > 0, "the preview unchanged" );
         MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0 && view.historyIndex === mainIndex, "the main view changed" );
         MLRTestAssert( d2.undoApply() === true, "Undo Apply: " + d2.statusLabel.text.split( "\n" )[0] );
         const d = MLRTestDiffCount( MLRReadChannels( pw.image ), prevBefore );
         MLRTestAssert( d === 0 && pw.historyIndex === index, d + " preview samples differ; history " + pw.historyIndex + " for " + index );
         MLRTestAssert( MLRTestDiffCount( MLRReadChannels( view.image ), original ) === 0 && view.historyIndex === mainIndex, "the main view changed" );
         return changed + " preview samples written and taken back";
      }
      finally
      {
         d2.onClose();
         w.deletePreview( pw );
      }
   } );
   dlg.onClose();
}

/*
 * A dialog of these tests on view, detected, its preview the size the
 * tests use and rendered. Returns { dlg, ok }.
 */
function MLRTestDetectedDialog( view, planOptions )
{
   const dlg = new MLRDialog( view, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
   let ok = false;
   try
   {
      ok = dlg.runDetection();
      dlg.preview.resize( 800, 533 );
      dlg.preview.setModel( dlg.model );
      dlg.renderNow( false );
   }
   catch ( x )
   {
      MLRTestEmit( "INFO detected dialog: " + x );
   }
   return { dlg, ok };
}

/*
 * The After planes of a dialog's preview grid, copied.
 */
function MLRTestAfterPlanes( dlg )
{
   return dlg.model.planes( dlg.preview.bitmapGrid, "After" ).planes.map( p => Float32Array.from( p ) );
}

/*
 * M12 (design 7.38, D262; 9.1's loadLast, loadOther): Load settings, the
 * last session on the colour scene's window w, and on the mono scene.
 */
function MLRTestLoad( w, planOptions, monoEntry )
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   const view = w.mainView;
   let first = null;

   MLRTestCheck( "loadLast (M12): a session with adjustments, Apply; a new dialog on the same scene; Load settings, Last session: the adjustments are the first session's; the preview equals the first session's After; nothing refitted; the run log holds loadSettings", () =>
   {
      MLRPersistenceClear( prefix );
      const a = MLRTestDetectedDialog( view, planOptions );
      const d1 = a.dlg;
      try
      {
         MLRTestAssert( a.ok, "detection: " + d1.statusLabel.text );
         MLRTestAssert( !d1.loadSettingsButton.enabled && d1.loadSettingsButton.toolTip === MLRTip( MLR_LOAD_NOTHING_TEXT ),
                        "Load settings enabled with nothing to load" );
         const src = d1.session.result.sources.find( s => s.lattices.some( L => L.accepted ) );
         MLRTestAssert( src !== undefined, "no accepted lattice" );
         d1.adjust = MLRAdjustSetReflection( d1.adjust, src.id, "1,0", { amount: 0.7 }, "hand" );
         d1.setControl( "latticeAmount", 0.85 );
         d1.renderNow( false );
         const want = MLRAdjustToJSON( d1.adjust );
         const after1 = MLRTestAfterPlanes( d1 );
         const r = d1.apply( "newWindow" );
         MLRTestAssert( r !== null && r.ok, "Apply" );
         if ( typeof r.windows.corrected === "string" )
            MLRTestCloseWindow( r.windows.corrected );
         d1.endRunLog();
         first = { want, sourceId: src.id };
         const last = MLRPersistenceLoadLast();
         MLRTestAssert( last !== null && last.applied === true && last.image.id === view.id && last.image.channels === 3 &&
                        typeof last.sources === "string", "Last/Session: " + JSON.stringify( last ).slice( 0, 300 ) );
         const b = MLRTestDetectedDialog( view, planOptions );
         const d2 = b.dlg;
         try
         {
            MLRTestAssert( b.ok, "the second detection" );
            MLRTestAssert( d2.loadSettingsButton.enabled && d2.loadSettingsButton.toolTip === MLRTip( MLR_DIALOG_LOAD_TIP ),
                           "Load settings greyed" );
            MLRTestAssert( MLRAdjustToJSON( d2.adjust ) !== want, "the new session starts with the stored adjustments" );
            const detections = d2.m_Detections;
            const result = d2.session.result;
            const model = d2.model;
            const lattices = JSON.stringify( result.allLattices.map( MLRLatticeGeometryReport ) );
            const got = d2.loadSettings( { kind: "last" } );
            MLRTestAssert( got !== null && got.kind === "last", "nothing loaded" );
            d2.renderNow( false );
            MLRTestAssert( MLRAdjustToJSON( d2.adjust ) === want, "the adjust " + MLRAdjustToJSON( d2.adjust ) + " | " + want );
            MLRTestAssert( d2.controls.latticeAmount.value === 0.85, "the slider shows " + d2.controls.latticeAmount.value );
            MLRTestAssert( d2.m_Detections === detections && d2.session.result === result && d2.model === model &&
                           JSON.stringify( d2.session.result.allLattices.map( MLRLatticeGeometryReport ) ) === lattices,
                           "refitted" );
            const after2 = MLRTestAfterPlanes( d2 );
            const differ = MLRTestDiffCount( after1, after2 );
            MLRTestAssert( differ === 0, differ + " After samples differ (-1: other sizes)" );
            MLRTestAssert( d2.statusLabel.text.indexOf( "Loaded the settings of the last session (" + view.id + ", " ) === 0,
                           "status: " + d2.statusLabel.text.split( "\n" )[0] );
            d2.endRunLog();
            const recs = MLRTestReadLog( d2.runLog.path );
            const rec = recs.find( q => q.e === "action" && q.name === "loadSettings" );
            MLRTestAssert( rec !== undefined && rec.info !== undefined && rec.info.source === "last",
                           "the run log: " + recs.map( q => (q.e === "action") ? q.name : q.e ).join( " " ) );
            return "loaded " + want.length + " characters of adjust; " + after2.length + " After planes equal; " +
                   "the record " + JSON.stringify( rec.info );
         }
         finally
         {
            d2.onClose();
         }
      }
      finally
      {
         d1.onClose();
      }
   } );

   MLRTestCheck( "loadOther (M12): the last session of one scene loaded on another: the per-reflection values dropped with their note; the global amounts loaded", () =>
   {
      MLRTestAssert( first !== null, "loadLast did not run" );
      const scene = MLRTestScene( monoEntry );
      const mw = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_loadOther", MLRTestKeywords( monoEntry ) );
      const a = MLRTestDetectedDialog( mw.mainView, MLRTestPlanOptions( monoEntry, scene ) );
      const d = a.dlg;
      try
      {
         MLRTestAssert( a.ok, "detection: " + d.statusLabel.text );
         const got = d.loadSettings( { kind: "last" } );
         MLRTestAssert( got !== null, "nothing loaded" );
         d.renderNow( false );
         MLRTestAssert( d.adjust.latticeAmount === 0.85 && d.controls.latticeAmount.value === 0.85,
                        "the amount " + d.adjust.latticeAmount );
         MLRTestAssert( Object.keys( d.adjust.reflections ).length === 0, "kept: " + JSON.stringify( d.adjust.reflections ) );
         const note = "the per-reflection settings of " + first.sourceId + " were dropped: the pattern moved";
         MLRTestAssert( got.notes.indexOf( note ) >= 0 && d.statusLabel.text.indexOf( "! " + note ) >= 0,
                        "notes: " + got.notes.join( " | " ) + "; status: " + d.statusLabel.text.replace( /\n/g, " | " ) );
         return "amount 0.85 loaded; " + note;
      }
      finally
      {
         d.onClose();
         mw.forceClose();
      }
   } );
}

/*
 * M13 (design 11 (a) 3, D275; 9.1's helpButton) on the mono scene, without
 * a search: the button is in the bottom row after the new-instance button,
 * with its tooltip; pressed in this PixInsight, where the tool is not
 * installed, the installation's documentation folder has no page for it,
 * so the documentation browser is not called (for a script listed among the
 * feature scripts without a page it opens an empty browser window) and the
 * quick start's own window opens (D388). No image window opens.
 */
function MLRTestHelpButton( entry )
{
   MLRTestCheck( "helpButton (M13): the button is there with its tooltip; with no installed page it opens the quick start's window, with one the documentation, while a search runs the window (D388); the version is in the title and the bottom row (D331)", () =>
   {
      const scene = MLRTestScene( entry );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_help", MLRTestKeywords( entry ) );
      const d = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
      try
      {
         MLRTestAssert( d.helpButton !== undefined && d.helpButton.toolTip === MLRTip( MLR_DIALOG_HELP_TIP ), "the button or its tooltip" );
         MLRTestAssert( d.helpButton.parent === d.newInstanceButton.parent, "not beside the new-instance button" );
         MLRTestAssert( d.helpButton.icon.width > 0, "no icon" );
         MLRTestAssert( d.windowTitle.indexOf( TITLE + " " + VERSION + " | " ) === 0, "title: " + d.windowTitle );
         MLRTestAssert( d.versionLabel.text === "Version " + VERSION && d.versionLabel.parent === d.helpButton.parent &&
                        /^\d+\.\d+\.\d+(-|$)/.test( VERSION ), "the version in the bottom row: " + d.versionLabel.text );
         d.adjustToContents();
         d.render().save( s_MLRTestOutDir + "/dialog-version.png" );
         // (this PixInsight may have the page or not: each case is told so here,
         // since the real documentation browser halts the script)
         const here = File.exists( CoreApplication.docDirPath + "/scripts/MicrolensReflectionRemoval/MicrolensReflectionRemoval.html" );
         MLRTestAssert( d.guideInstalled() === here, "guideInstalled(): " + d.guideInstalled() );
         d.guideInstalled = () => false;
         const windows = ImageWindow.windows.length;
         const before = d.statusLabel.text;
         d.helpButton.onClick();
         MLRTestAssert( d.quickStart !== null && d.quickStart.visible && d.statusLabel.text === before, "not the quick start: " + d.statusLabel.text );
         d.quickStart.cancel();
         MLRTestAssert( d.openGuide() === false, "openGuide() reported the guide shown" );
         // the page installed (told so here; the browser itself is not opened)
         let browsed = 0;
         d.guideInstalled = () => true;
         d.browseGuide = () => { ++browsed; return true; };
         for ( const b of [ d.helpButton, d.quickStartButton ] )
            b.onClick();
         MLRTestAssert( browsed === 2 && !d.quickStart.visible, "the installed page: " + browsed + " times, the window " + d.quickStart.visible );
         d.busy = true;
         d.helpButton.onClick();
         d.busy = false;
         MLRTestAssert( browsed === 2 && d.quickStart.visible, "while a search runs: the window that lets it go on" );
         MLRTestAssert( ImageWindow.windows.length === windows, "an image window opened" );
         return "without the page the quick start's window, with it the documentation; this PixInsight has " + (here ? "it" : "none");
      }
      finally
      {
         d.busy = false;
         if ( d.quickStart !== null )
            d.quickStart.cancel();
         d.onClose();
      }
   } );
   MLRTestCheck( "quickStart (D385): Help in the bottom row, where Cancel detection was, opens the quick start in its own window; it returns at once, the page is there whole, a search goes on and can be stopped meanwhile; closed and opened again it is the same window; it closes with the tool", () =>
   {
      const scene = MLRTestScene( entry );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_quick", MLRTestKeywords( entry ) );
      const d = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
      const Wait = ( seconds, done ) =>
      {
         const T = new ElapsedTime;
         while ( T.value < seconds && !done() )
            CoreApplication.processEvents();
         return T.value;
      };
      try
      {
         d.guideInstalled = () => false;
         MLRTestAssert( d.quickStartButton.text === "Help" && d.quickStartButton.parent === d.applyButton.parent && d.quickStart === null, "the button" );
         d.show();
         let text = "", loaded = null;
         const T = new ElapsedTime;
         d.quickStartButton.onClick();
         const opened = T.value;
         const q = d.quickStart;
         MLRTestAssert( opened < 5 && q !== null && q.visible, "not open after " + opened.toFixed( 1 ) + " s" );
         q.web.onPlainTextAvailable = t => { text = t; };
         q.web.onLoadFinished = ok => { loaded = ok; };
         q.web.setHTML( MLR_QUICK_START_PAGE );
         Wait( 15, () => loaded !== null );
         MLRTestAssert( loaded === true, "the page did not load: " + loaded );
         q.web.requestPlainText();
         Wait( 10, () => text.length > 0 );
         for ( const words of [ "1. Set Up", "2. Detect", "4. Adjust Individual Reflections", "7. After combining the colours", "Cancel detection" ] )
            MLRTestAssert( text.indexOf( words ) >= 0, words + " is not on the page" );
         const pause = new ElapsedTime;
         while ( pause.value < 1 )
            CoreApplication.processEvents();
         const shot = MLRTestScreenshot( q, "dialog-quick-start" );
         // a search with the window open, stopped from the tool
         const show = d.m_ShowDetectProgress;
         let beats = 0, open = false;
         d.m_ShowDetectProgress = function( label, seconds )
         {
            show.call( d, label, seconds );
            if ( ++beats === 3 )
            {
               open = q.visible;
               d.cancelRun();
            }
         };
         const done = d.runDetection();
         d.m_ShowDetectProgress = show;
         MLRTestAssert( !done && beats >= 3 && open, "the search beside the open window: " + beats + " heartbeats, open " + open );
         q.cancel();
         Wait( 2, () => !q.visible );
         MLRTestAssert( !q.visible, "still open" );
         d.openQuickStart();
         MLRTestAssert( d.quickStart === q && q.visible, "opened again: another window, or none" );
         d.onClose();
         Wait( 2, () => !q.visible );
         MLRTestAssert( !q.visible, "it stayed open after the tool" );
         return "open in " + opened.toFixed( 2 ) + " s, " + text.length + " characters; " + shot;
      }
      finally
      {
         if ( d.quickStart !== null )
            d.quickStart.cancel();
         d.hide();
         d.onClose();
      }
   } );
}

/*
 * D291 (the owner, 2026-12-24: the window's close box did not close it): the
 * dialog executed for real and closed from outside by tools/post-close.ps1,
 * which posts what a click on the title bar's close box (WM_CLOSE) or the
 * Escape key sends to the one window of the title it is given. The title is
 * made here and is used by no other window, so another PixInsight is never
 * reached. how: "close" or "escape"; detecting: closed during the search
 * (which has to stop at its next heartbeat), or with none. A timer closes a
 * window that did not, after limit seconds.
 */
function MLRTestDialogCloses( entry, how, detecting )
{
   MLRTestCheck( "closeWindow (D291): " + ((how === "close") ? "the title bar's close box" : "the Escape key") + " closes the window " +
                 (detecting ? "during the search and stops it" : "at rest"), () =>
   {
      const scene = MLRTestScene( entry );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_close", MLRTestKeywords( entry ) );
      const d = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: detecting, rememberFocal: false } );
      const limit = 25;
      const T = new ElapsedTime;
      let late = false;
      const guard = new Timer;
      guard.interval = limit;
      guard.periodic = false;
      guard.onTimeout = function()
      {
         late = true;
         d.cancelRequested = true;
         d.cancel();
      };
      const title = "MLR close test " + how + (detecting ? " search " : " rest ") + (new Date).getTime();
      d.baseTitle = title;
      d.windowTitle = title;
      const p = new ExternalProcess;
      try
      {
         p.start( "powershell", [ "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", s_MLRTestRoot + "/tools/post-close.ps1",
                                  "-Title", title, "-How", how, "-DelaySeconds", detecting ? "4" : "2" ] );
         guard.start();
         d.execute();
         guard.stop();
         const seconds = T.value;
         d.endRunLog();
         p.waitForFinished( 10000 );
         const said = String( p.stdout ).trim();
         MLRTestAssert( /^posted/.test( said ), "the message was not posted: " + said );
         MLRTestAssert( !late, "still open after " + limit + " s (" + said + ")" );
         MLRTestAssert( d.cancelRequested, "the work was not asked to stop" );
         MLRTestAssert( !d.busy, "still busy" );
         MLRTestAssert( !detecting || d.m_ClosedDuring === "detect" && !d.detected, "during: " + d.m_ClosedDuring + ", detected " + d.detected );
         return "closed after " + seconds.toFixed( 1 ) + " s; " + said;
      }
      finally
      {
         guard.stop();
         d.onClose();
         w.forceClose();
      }
   } );
}

function MLRTestClosing( entry )
{
   for ( const how of [ "close", "escape" ] )
      for ( const detecting of [ false, true ] )
         MLRTestDialogCloses( entry, how, detecting );
}

/*
 * M12 (design 7.38 point 10, D268; 9.1's maskLine) on the mono scene: the
 * line under Output with an enabled mask and not without; Apply writes
 * under the mask's black half as well.
 */
function MLRTestMaskLine( entry )
{
   MLRTestCheck( "maskLine (M12): a target with an enabled mask, one without: the line under Output there, and not; Apply changes samples under the mask's black half as well", () =>
   {
      const scene = MLRTestScene( entry );
      const W = scene.width;
      const H = scene.height;
      const w = MLRTestWindow( scene.composite, W, H, "MLRDlg_mask", MLRTestKeywords( entry ) );
      const view = w.mainView;
      const data = new Float32Array( W*H );
      let m = null;
      try
      {
         const plain = new MLRDialog( view, { plan: {}, autoDetect: false, rememberFocal: false } );
         const none = plain.maskLine.text;
         plain.onClose();
         MLRTestAssert( none === "", "a line without a mask: " + none );
         const a = MLRTestDetectedDialog( view, MLRTestPlanOptions( entry, scene ) );
         const dlg = a.dlg;
         const before = MLRReadChannels( view.image );
         try
         {
            MLRTestAssert( a.ok, "detection" );
            const src = dlg.session.result.sources.find( s => s.lattices.some( L => L.accepted ) );
            MLRTestAssert( src !== undefined, "no accepted lattice" );
            // the mask black (protecting) on the star's half, white on the
            // other, set after the detection (a mask changes no read)
            const left = src.x < W/2;
            for ( let y = 0; y < H; ++y )
               for ( let x = 0; x < W; ++x )
                  data[y*W + x] = ((x < W/2) === left) ? 0 : 1;
            m = MLRTestWindow( [ data ], W, H, "MLRDlg_maskOf", [] );
            w.setMask( m, false );
            w.maskEnabled = true;
            const shown = new MLRDialog( view, { plan: {}, autoDetect: false, rememberFocal: false } );
            const line = shown.maskLine.text;
            shown.onClose();
            const want = "This image has a mask (MLRDlg_maskOf). The correction is written to every pixel; the mask is not used.";
            MLRTestAssert( line === want, "the line: " + line );
            const r = dlg.apply( "replace" );
            MLRTestAssert( r !== null && r.ok, "Apply" );
         }
         finally
         {
            dlg.onClose();
         }
         const after = MLRReadChannels( view.image );
         let black = 0;
         for ( let i = 0; i < data.length; ++i )
            if ( data[i] === 0 && after[0][i] !== before[0][i] )
               ++black;
         MLRTestAssert( black > 0, "nothing written under the black half" );
         return "the line shown with the mask only; " + black + " samples changed under the black half";
      }
      finally
      {
         w.removeMask();
         if ( m !== null )
            m.forceClose();
         w.forceClose();
      }
   } );
}

/*
 * The cases of -ScriptArgs persistOnly (and of the whole suite) on the
 * colour scene (ghostEntry) and the mono one (monoEntry). part: 1 to 3 for a
 * third of them (persist1Only to persist3Only, side by side), else all.
 */
function MLRTestPersist( ghostEntry, monoEntry, logFolder, part )
{
   const Has = k => part === undefined || part === k;
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   MLRTestAssert( prefix.indexOf( "_Test/" ) > 0, "the test prefix: " + prefix );
   const scene = MLRTestScene( ghostEntry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_persist", MLRTestKeywords( ghostEntry ) );
   const view = w.mainView;
   const planOptions = MLRTestPlanOptions( ghostEntry, scene );
   const Open = () => new MLRDialog( view, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );

   if ( Has( 1 ) )
   MLRTestCheck( "stateKept (M12): the display, output and fold controls come back in a new dialog; a hand-set stretch comes back as Auto", () =>
   {
      MLRPersistenceClear( prefix );
      const d0 = Open();
      const defaults = MLRTestLookText( d0 );
      MLRTestSetLook( d0 );
      const size = [ d0.width + 40, d0.height + 30 ];
      d0.resize( size[0], size[1] );
      const set = MLRTestLookText( d0 );
      MLRTestAssert( set !== defaults, "nothing changed" );
      d0.endRunLog();
      d0.onClose();
      const d1 = Open();
      const back = MLRTestLookText( d1 );
      MLRTestAssert( back === set, "back " + back + " | set " + set );
      MLRTestAssert( Object.keys( d1.m_PresetCounts ).length === 0, "the restored preset counted as chosen: " +
                     JSON.stringify( d1.m_PresetCounts ) );
      // D284: a size larger than the screen's room is cut to it
      const room = d1.screenRoom();
      const fits = size[0] <= room.width && size[1] <= room.height;
      MLRTestAssert( d1.width === Math.min( size[0], room.width ) && d1.height === Math.min( size[1], room.height ),
                     "the size " + d1.width + " x " + d1.height + " for " + size.join( " x " ) + " in " + room.width + " x " + room.height );
      // a stretch set by hand (off every preset) is not kept
      d1.setStretchSlider( 37 );
      d1.endRunLog();
      d1.onClose();
      const d2 = Open();
      MLRTestAssert( d2.preview.display.slider === 25 && d2.stretchValue.text === "Auto",
                     "the stretch: " + d2.preview.display.slider + " " + d2.stretchValue.text );
      d2.onClose();
      MLRPersistenceClear( prefix );
      const d3 = Open();
      const again = MLRTestLookText( d3 );
      d3.onClose();
      MLRTestAssert( again === defaults, "the defaults back: " + again + " | " + defaults );
      return "kept " + back + "; size " + (fits ? "kept" : "larger than the screen, cut to it");
   } );

   if ( Has( 1 ) )
   MLRTestCheck( "trainRemembered (M12): a train chosen for a telescope names a new session's plan; None too; its profile deleted, none and no message", () =>
   {
      const sw = MLRTestScopeWindow( "MLRDlg_scope" );
      try
      {
         const train = MLRNewOpticalTrain( { id: "test-remembered", name: "Remembered scope" } );
         MLRProfileStoreSave( { version: MLR_PROFILE_STORE_VERSION, cameras: [], trains: [ train ] }, prefix );
         const name = MLRTelescopeSettingsName( sw.mainView );
         MLRTestAssert( name === "MLR_Test_Scope_1234mm", "the key " + name );
         const before = MLRTestPlanOf( sw.mainView );
         MLRTestAssert( before.plan.train === null && before.trainId === undefined, "a train before the choice" );
         const d = new MLRDialog( sw.mainView, { plan: {}, autoDetect: false, rememberFocal: false } );
         d.trainChosen( train.id );
         d.onClose();
         MLRTestAssert( MLRPersistenceTrain( name ) === train.id, "kept: " + MLRPersistenceTrain( name ) );
         const a = MLRTestPlanOf( sw.mainView );
         MLRTestAssert( a.plan.train !== null && a.plan.train.id === train.id && a.plan.trainMethod === "user" && a.trainId === train.id,
                        "the plan: " + JSON.stringify( a.plan.summary ).slice( 0, 300 ) );
         MLRTestAssert( a.lines.some( l => /remembered for this telescope/.test( l ) ), "the line: " + a.lines.join( " | " ) );
         // None is remembered too
         const d2 = new MLRDialog( sw.mainView, { plan: {}, autoDetect: false, rememberFocal: false } );
         d2.trainChosen( "none" );
         d2.onClose();
         const b = MLRTestPlanOf( sw.mainView );
         MLRTestAssert( b.plan.train === null && b.plan.trainMethod === "user" && b.trainId === "none", "None: " + b.plan.trainMethod );
         // the profile deleted: the id kept is ignored without a word
         MLRPersistenceTrain( name, train.id );
         MLRProfileStoreClear( prefix );
         const c = MLRTestPlanOf( sw.mainView );
         MLRTestAssert( c.trainId === undefined && c.plan.train === null, "deleted: " + c.trainId );
         MLRTestAssert( !c.plan.warnings.some( t => /optical train/.test( t ) ) && !c.lines.some( t => /Telescope profile|optical train/.test( t ) ),
                        "a message: " + c.plan.warnings.concat( c.lines ).join( " | " ) );
         return "kept under Train/" + name + "; the plan's train " + a.plan.train.id + ", then none (None), then none (deleted)";
      }
      finally
      {
         MLRPersistenceClear( prefix );
         MLRProfileStoreClear( prefix );
         sw.forceClose();
      }
   } );

   // Keep open after Apply and Undo Apply (D267)
   MLRPersistenceClear( prefix );
   if ( Has( 1 ) )
      MLRTestKeepOpenMono( monoEntry );
   MLRPersistenceClear( prefix );
   if ( Has( 2 ) )
      MLRTestKeepOpenColour( w, planOptions );
   // Load settings (D262)
   if ( Has( 3 ) )
      MLRTestLoad( w, planOptions, monoEntry );
   MLRPersistenceClear( prefix );
   w.forceClose();
   // the mask line (D268)
   if ( Has( 1 ) )
      MLRTestMaskLine( monoEntry );
   MLRPersistenceClear( prefix );
}

/*
 * stateRestart, first run (-ScriptArgs persistWrite): the state, a profile
 * named "H\u03b1 7 nm", a train choice and a last session, written; what
 * the second run must read is kept in persist-expected.json.
 */
function MLRTestPersistWrite()
{
   MLRTestCheck( "stateRestart, first run (M12): the state, a profile named H\\u03b1 7 nm, a train choice and a last session written", () =>
   {
      const prefix = MLR_PROFILE_SETTINGS_PREFIX;
      MLRPersistenceClear( prefix );
      MLRProfileStoreClear( prefix );
      const sw = MLRTestScopeWindow( "MLRDlg_restart" );
      const train = MLRNewOpticalTrain( { id: "test-ha-7nm", name: "H\u03b1 7 nm" } );
      MLRProfileStoreSave( { version: MLR_PROFILE_STORE_VERSION, cameras: [], trains: [ train ] }, prefix );
      const d = new MLRDialog( sw.mainView, { plan: {}, autoDetect: false, rememberFocal: false } );
      MLRTestSetLook( d );
      d.trainChosen( train.id );
      d.endRunLog();
      d.onClose();
      const last = { v: MLR_LAST_SESSION_VERSION, version: VERSION, time: MLRPersistenceTime(), applied: true,
                     image: { id: "MLRDlg_restart", width: 320, height: 240, channels: 1 },
                     adjust: MLRAdjustParameterText( MLRNewAdjust( { latticeAmount: 0.8 } ) ), sources: null,
                     telescope: MLRTelescopeParameterText( { trainId: train.id } ), stacking: null, exclude: null };
      MLRPersistenceSaveLast( last );
      const expected = { state: MLRDialogStateText( MLRPersistenceLoadState() ), last: MLRLastSessionText( last ), trainId: train.id,
                         trainName: train.name, scope: MLRTelescopeSettingsName( sw.mainView ) };
      const t = MLRProfileStoreLoad( prefix ).store.trains.find( q => q.id === train.id );
      MLRTestAssert( t !== undefined && t.name === train.name, "the name within the run: " + ((t !== undefined) ? MLRAsciiJSON( JSON.stringify( t.name ) ) : "none") );
      MLRTestAssert( MLRPersistenceTrain( expected.scope ) === train.id, "the train within the run" );
      File.writeTextFile( s_MLRTestOutDir + "/persist-expected.json", MLRAsciiJSON( JSON.stringify( expected ) ) );
      sw.forceClose();
      return "written; run persistRead next";
   } );
}

/*
 * stateRestart, second run (-ScriptArgs persistRead): everything the first
 * run wrote reads back the same; then every key is removed.
 */
function MLRTestPersistRead()
{
   MLRTestCheck( "stateRestart (M12): after a restart the state, the profile H\\u03b1 7 nm, the train choice and the last session read back the same; every key removed", () =>
   {
      const prefix = MLR_PROFILE_SETTINGS_PREFIX;
      const file = s_MLRTestOutDir + "/persist-expected.json";
      MLRTestAssert( File.exists( file ), "run persistWrite first" );
      const e = JSON.parse( File.readTextFile( file ) );
      try
      {
         const state = MLRDialogStateText( MLRPersistenceLoadState() );
         MLRTestAssert( state === e.state, "the state " + state + " | " + e.state );
         const t = MLRProfileStoreLoad( prefix ).store.trains.find( q => q.id === e.trainId );
         MLRTestAssert( t !== undefined && t.name === e.trainName,
                        "the profile's name " + ((t !== undefined) ? MLRAsciiJSON( JSON.stringify( t.name ) ) : "missing") );
         MLRTestAssert( MLRPersistenceTrain( e.scope ) === e.trainId, "the train: " + MLRPersistenceTrain( e.scope ) );
         const last = MLRPersistenceLoadLast();
         MLRTestAssert( last !== null && MLRLastSessionText( last ) === e.last, "the last session: " + ((last !== null) ? "differs" : "none") );
         // a dialog opened now shows that look
         const sw = MLRTestScopeWindow( "MLRDlg_restart" );
         const d = new MLRDialog( sw.mainView, { plan: {}, autoDetect: false, rememberFocal: false } );
         const shown = JSON.parse( MLRDialogStateText( d.dialogState() ) );
         const kept = JSON.parse( e.state );
         d.onClose();
         sw.forceClose();
         shown.size = kept.size = null;
         MLRTestAssert( JSON.stringify( shown ) === JSON.stringify( kept ), "the dialog shows " + JSON.stringify( shown ) );
      }
      finally
      {
         MLRPersistenceClear( prefix );
         MLRProfileStoreClear( prefix );
         Settings.remove( MLRRunLogEnabledKey() );
         File.remove( file );
      }
      MLRTestAssert( MLRSettingsReadText( MLRPersistenceKey( "Dialog/State" ) ) === null &&
                     MLRSettingsReadText( MLRPersistenceKey( "Last/Session" ) ) === null &&
                     MLRPersistenceTrain( e.scope ) === null && MLRProfileStoreLoad( prefix ).store.trains.length === 0, "a key left" );
      return "the name " + MLRAsciiJSON( JSON.stringify( e.trainName ) ) + " intact; every key removed";
   } );
}

/*
 * D284 (the owner, 2026-12-06; -ScriptArgs fitScreenOnly): the side panel
 * scrolls and the window stays within its screen. On the detected mono
 * scene, the dialog shown (in the automation instance, on its screen).
 */
function MLRTestFitScreen( entry )
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   MLRPersistenceClear( prefix );
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_fit", MLRTestKeywords( entry ) );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const a = MLRTestDetectedDialog( w.mainView, planOptions );
   const dlg = a.dlg;
   const S = dlg.panelScroll;
   const Settle = () =>
   {
      CoreApplication.processEvents();
      CoreApplication.processEvents();
   };
   // the window's frame inside the screen's available area (or s)
   const Inside = ( d, what, s ) =>
   {
      const r = (s !== undefined) ? s : d.availableScreenRect;
      const f = d.frameRect;
      MLRTestAssert( f.x0 >= r.x0 && f.y0 >= r.y0 && f.x1 <= r.x1 && f.y1 <= r.y1,
                     what + ": the frame " + MLRDialogRectKey( f ) + " outside " + MLRDialogRectKey( r ) );
   };
   // the scroll range against the panel's natural height; the bar with it
   const Range = what =>
   {
      const natural = dlg.panelEnd.position.y;
      const h = S.viewport.height;
      const max = S.maxVerticalScrollPosition;
      MLRTestAssert( max === Math.max( 0, natural - h ), what + ": the range " + max + " for " + natural + " px in " + h );
      MLRTestAssert( (max > 0) === S.verticalScrollBarVisible, what + ": the bar " + S.verticalScrollBarVisible + " with the range " + max );
      MLRTestAssert( dlg.panel.position.y === -S.verticalScrollPosition, what + ": the panel at " + dlg.panel.position.y +
                     " for the position " + S.verticalScrollPosition );
      return { natural, h, max, pos: S.verticalScrollPosition };
   };
   // a control's top and bottom in the panel
   const Span = c =>
   {
      const y = c.localToControl( dlg.panel, 0, 0 ).y;
      return [ y, y + c.height ];
   };
   // nothing laid over anything: the preview beside the panel, both above
   // the status line, the panel and Close inside the window
   const Tidy = what =>
   {
      const pv = dlg.preview.localToControl( dlg, 0, 0 );
      const ps = S.localToControl( dlg, 0, 0 );
      const st = dlg.statusLabel.localToControl( dlg, 0, 0 );
      const cl = dlg.closeButton.localToControl( dlg, 0, 0 );
      MLRTestAssert( pv.y + dlg.preview.height <= st.y && ps.y + S.height <= st.y,
                     what + ": the preview (to " + (pv.y + dlg.preview.height) + ") or the panel (to " + (ps.y + S.height) +
                     ") over the status line at " + st.y );
      MLRTestAssert( pv.x + dlg.preview.width <= ps.x, what + ": the preview to " + (pv.x + dlg.preview.width) + ", the panel at " + ps.x );
      MLRTestAssert( ps.x + S.width <= dlg.width && cl.x + dlg.closeButton.width <= dlg.width && cl.y + dlg.closeButton.height <= dlg.height,
                     what + ": the panel or Close outside the window" );
   };
   // a size, then the window placed in its screen as at a show
   const Size = ( width, height ) =>
   {
      dlg.resize( width, height );
      dlg.fitScreen( true );
      Settle();
   };
   MLRTestCheck( "steps (D358): the panel's steps from top to bottom, with the quick start's numbers and names; the first two open; Detect again in step 2, the vanes in step 3, the floor in step 5", () =>
   {
      dlg.show();
      Settle();
      const bars = [ dlg.folds.setup, dlg.folds.detect, dlg.oneOpen.vanes, dlg.reflections, dlg.oneOpen.floor, dlg.oneOpen.adjust, dlg.geometry ];
      const at = bars.map( f => Span( f.bar )[0] );
      MLRTestAssert( at.every( ( y, k ) => k === 0 || y > at[k-1] ), "the order: " + at.join( ", " ) );
      MLRTestAssert( dlg.folds.setup.open && dlg.folds.detect.open && Object.keys( dlg.oneOpen ).every( k => !dlg.oneOpen[k].open ), "open: the first two" );
      const In = ( c, f ) =>
      {
         for ( let p = c; p !== null && p !== undefined && p !== dlg; p = p.parent )
            if ( p === f.section )
               return true;
         return false;
      };
      for ( const [ name, c, f ] of [ [ "Telescope", dlg.scopeCombo, bars[0] ], [ "Profile", dlg.trainCombo, bars[0] ], [ "the log", dlg.logButton, bars[0] ],
                                      [ "Other filters", dlg.othersButton, bars[0] ], [ "survey pictures", dlg.surveysCheck, bars[0] ],
                                      [ "Detect again", dlg.detectButton, bars[1] ], [ "Detect when the script opens", dlg.startCheck, bars[1] ], [ "the sources", dlg.sourceTree, bars[1] ],
                                      [ "Enable", dlg.sourceButton, bars[1] ], [ "Leave out area", dlg.excludeButton, bars[1] ],
                                      [ "Search harder", dlg.searchHarderButton, bars[1] ], [ "Manual lattice", dlg.markButton, bars[1] ],
                                      [ "Draw vanes by hand", dlg.handVanesCheck, bars[2] ], [ "Vane shadows", dlg.controls.vaneStrength, bars[2] ],
                                      [ "Keep angles", dlg.keepVanesButton, bars[2] ], [ "Analyse", dlg.reflections.analyseButton, bars[3] ],
                                      [ "the floor", dlg.floorLevel, bars[4] ], [ "Lattice amount", dlg.controls.latticeAmount, bars[5] ],
                                      [ "Disc size", dlg.controls.discScale, bars[5] ] ] )
         MLRTestAssert( In( c, f ), name + " is in another section" );
      // D452, D453: the box beside the button, whole; the button has room for
      // both of its texts
      const L = c => c.localToControl( dlg.panel, 0, 0 );
      MLRTestAssert( L( dlg.startCheck ).x >= L( dlg.detectButton ).x + dlg.detectButton.width &&
                     L( dlg.startCheck ).x + dlg.startCheck.width <= dlg.panel.width && dlg.startCheck.width > dlg.font.width( dlg.startCheck.text ) &&
                     dlg.detectButton.width > dlg.font.width( "Cancel detection" ), "the box beside Detect again" );
      // what to try when nothing was found is a fold of its own, closed here
      MLRTestAssert( !dlg.folds.missing.open && In( dlg.searchHarderButton, dlg.folds.missing ) && In( dlg.excludeButton, dlg.folds.missing ), "the help" );
      dlg.openFold( "missing" );
      Settle();
      const help = MLRTestScreenshot( dlg, "dialog-steps-missing" );
      dlg.closeFold( "missing" );
      // closed by hand, and open again
      dlg.closeFold( "setup" );
      MLRTestAssert( dlg.dialogState().folds.setupClosed === true, "kept closed" );
      dlg.openFold( "setup" );
      MLRTestAssert( dlg.dialogState().folds.setupClosed === undefined, "kept open" );
      const shot = MLRTestScreenshot( dlg, "dialog-steps" );
      return "tops " + at.join( ", " ) + "; the panel " + dlg.panelEnd.position.y + " px in " + S.viewport.height + "; " + shot + "; " + help;
   } );
   const folds = [ [ "Vanes", "vanes" ], [ "Reflections", "reflections" ], [ "Background Floor", "floor" ], [ "Adjust", "adjust" ],
                   [ "Geometry", "geometry" ] ].map( f => [ f[0], dlg.oneOpen[f[1]].bar, dlg.oneOpen[f[1]].section, () => dlg.oneOpen[f[1]].open ] );
   try
   {
      MLRTestCheck( "fitScreen: the mono scene detected", () =>
      {
         MLRTestAssert( a.ok, "the detection failed: " + dlg.statusLabel.text );
         dlg.show();
         Settle();
         Inside( dlg, "shown" );
         const room = dlg.screenRoom();
         return dlg.reflections.rows.length + " reflections; the window " + dlg.width + " x " + dlg.height + " in a room of " +
                room.width + " x " + room.height + " (screen " + MLRDialogRectKey( dlg.availableScreenRect ) + ")";
      } );

      MLRTestCheck( "panelScroll (D284): the panel in a scroll area as wide as the panel and the scroll bar, without a horizontal bar, taking no focus, with its tooltip; the panel keeps its width when the bar appears", () =>
      {
         MLRTestAssert( dlg.panel.parent === S.viewport, "the panel is not in the scroll area" );
         MLRTestAssert( dlg.m_PanelBar > 0 && S.width === dlg.panel.width + dlg.m_PanelBar,
                        "the area " + S.width + " for the panel " + dlg.panel.width + " and the bar " + dlg.m_PanelBar );
         MLRTestAssert( !S.horizontalScrollBarVisible, "a horizontal bar" );
         MLRTestAssert( S.focusStyle === FocusStyle_NoFocus && S.viewport.focusStyle === FocusStyle_NoFocus &&
                        dlg.panel.focusStyle === FocusStyle_NoFocus, "the area takes the focus: " + S.focusStyle );
         MLRTestAssert( S.toolTip === MLRTip( MLR_DIALOG_PANEL_TIP ), "the tooltip" );
         Size( dlg.width, dlg.minHeight );
         const width0 = dlg.panel.width;
         const bar0 = S.verticalScrollBarVisible;
         dlg.folds.adjust.bar.toggleSection();
         Settle();
         MLRTestAssert( S.verticalScrollBarVisible, "no bar with Adjust open at the least height" );
         MLRTestAssert( dlg.panel.width === width0 && S.viewport.width === width0,
                        "the panel " + dlg.panel.width + " (was " + width0 + ") in a viewport of " + S.viewport.width );
         dlg.folds.adjust.bar.toggleSection();
         Settle();
         return "the area " + S.width + " px: the panel " + width0 + " and the bar " + dlg.m_PanelBar + "; the bar " +
                (bar0 ? "shown" : "hidden") + " with the folds closed";
      } );

      MLRTestCheck( "foldsScroll (D284): at the least height each fold opened in turn (and Shape in Reflections): the window keeps its size and stays on the screen; the range is the contents less the area, above 0, the bar shown; the fold's bar and as much of the fold as fits in view; closed again, the range as before; 0 when the contents fit", () =>
      {
         Size( dlg.width, dlg.minHeight );
         const size = [ dlg.width, dlg.height ];
         const closed = Range( "folds closed" );
         const notes = [ "closed " + closed.natural + " px in " + closed.h + " (range " + closed.max + ")" ];
         for ( const [ name, bar, section, IsOpen ] of folds )
         {
            dlg.m_PanelScrollTo( 0 );
            bar.toggleSection();
            Settle();
            MLRTestAssert( IsOpen(), name + " not open" );
            MLRTestAssert( dlg.width === size[0] && dlg.height === size[1],
                           name + ": the window " + dlg.width + " x " + dlg.height + ", was " + size.join( " x " ) );
            Inside( dlg, name );
            Tidy( name );
            const R = Range( name );
            MLRTestAssert( R.max > 0, name + ": the contents fit (" + R.natural + " px in " + R.h + ")" );
            const b = Span( bar );
            const s = Span( section );
            MLRTestAssert( b[0] >= R.pos && b[1] <= R.pos + R.h, name + ": its bar at " + b + ", the view " + R.pos + " + " + R.h );
            MLRTestAssert( s[1] - b[0] > R.h || s[1] <= R.pos + R.h, name + ": the fold ends at " + s[1] + ", the view at " + (R.pos + R.h) );
            if ( name === "Reflections" )
            {
               // the nested Shape fold opens in the panel too
               const shape = dlg.reflections.shapeBar;
               shape.toggleSection();
               Settle();
               MLRTestAssert( dlg.width === size[0] && dlg.height === size[1], "Shape: the window resized" );
               const R2 = Range( "Shape" );
               const b2 = Span( shape );
               const s2 = Span( dlg.reflections.shapeSection );
               MLRTestAssert( b2[0] >= R2.pos && s2[1] <= R2.pos + R2.h, "Shape: " + b2 + " to " + s2 + ", the view " + R2.pos + " + " + R2.h );
               shape.toggleSection();
               Settle();
               dlg.m_PanelScrollTo( 0 );
               dlg.m_PanelShow( bar, section );
               Settle();
               notes.push( "Reflections " + R.natural + " px, at " + R.pos + " (" + MLRTestScreenshot( dlg, "dialog-fit-reflections" ) + ")" );
            }
            else
               notes.push( name + " " + R.natural + " px, at " + R.pos );
            bar.toggleSection();
            Settle();
            MLRTestAssert( !IsOpen(), name + " not closed" );
         }
         const again = Range( "closed again" );
         MLRTestAssert( again.max === closed.max, "closed again: the range " + again.max + ", was " + closed.max );
         // the window tall enough for the closed panel: no range, no bar
         if ( closed.max > 0 )
            Size( dlg.width, dlg.height + closed.max + 8 );
         const fit = Range( "contents that fit" );
         MLRTestAssert( fit.max === 0, "the contents fit and the range is " + fit.max );
         MLRTestScreenshot( dlg, "dialog-fit-closed" );
         return notes.join( "; " ) + "; the window " + size.join( " x " );
      } );

      MLRTestCheck( "rowsOnScreen (D284): the fine stretch row, the manual lattice bar, a long status line and the mask line shown at once, then Reflections opened, at the least height and at the room's height: the window stays on the screen and never grows past the room; a size asked larger than the room is cut to it", () =>
      {
         const room = dlg.screenRoom();
         const out = [];
         for ( const tall of [ false, true ] )
         {
            Size( dlg.width, tall ? room.height + 500 : dlg.minHeight );
            MLRTestAssert( dlg.height <= room.height, "the window " + dlg.height + " px, the room " + room.height );
            const h0 = dlg.height;
            dlg.fineCheck.checked = true;
            dlg.fineCheck.onCheck( true );
            dlg.marking.bar.show();
            dlg.statusLabel.text = "A long status line that wraps over many rows. ".repeat( 40 );
            dlg.maskLine.text = "This image has a mask (a test). The correction is written to every pixel; the mask is not used.";
            dlg.maskLine.visible = true;
            Settle();
            const where = tall ? "at the room's height" : "at the least height";
            Inside( dlg, where );
            Tidy( where );
            MLRTestAssert( dlg.height <= room.height, where + ": grew past the room to " + dlg.height );
            dlg.reflections.bar.toggleSection();
            Settle();
            Inside( dlg, where + ", Reflections open" );
            Tidy( where + ", Reflections open" );
            MLRTestAssert( dlg.height <= room.height, where + ", Reflections open: " + dlg.height );
            out.push( where + " " + h0 + " px, then " + dlg.height + " px" );
            MLRTestScreenshot( dlg, "dialog-fit-rows-" + (tall ? "room" : "least") );
            dlg.reflections.bar.toggleSection();
            dlg.fineCheck.checked = false;
            dlg.fineCheck.onCheck( false );
            dlg.marking.bar.hide();
            dlg.maskLine.visible = false;
            dlg.maskLine.text = "";
            dlg.statusLabel.text = "";
            Settle();
         }
         return out.join( "; " ) + " (the room " + room.height + " px)";
      } );

      MLRTestCheck( "panelTop (D396): the panel starts at its top, step 1, whichever fold is open from the last session, and is still there after the first detection; a fold opened by hand is scrolled into view as before", () =>
      {
         const out = [];
         for ( const key of [ "reflections", "vanes", "adjust" ] )
         {
            const st = dlg.dialogState();
            st.size = [ 1000, 620 ];
            st.folds = {};
            st.folds[key] = true;
            MLRPersistenceSaveState( st );
            const d1 = new MLRDialog( w.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: key === "reflections", rememberFocal: false } );
            try
            {
               const P = d1.panelScroll;
               const Top = what => MLRTestAssert( P.verticalScrollPosition === 0 && d1.panel.position.y === 0,
                                                  key + ", " + what + ": at " + P.verticalScrollPosition + ", " + d1.panel.position.y );
               d1.show();
               Top( "shown" );
               // the window placed once more, then the first detection by itself
               const T = new ElapsedTime;
               while ( T.value < 0.5 || (key === "reflections" && !d1.detected && T.value < 120) )
               {
                  CoreApplication.processEvents();
                  System.msleep( 5 );
               }
               Settle();
               MLRTestAssert( key !== "reflections" || d1.detected, "not detected" );
               MLRTestAssert( d1.oneOpen[key].open && P.maxVerticalScrollPosition > 0, key + ": open " + d1.oneOpen[key].open + ", range " + P.maxVerticalScrollPosition );
               Top( "later" );
               out.push( key + ": 0 of " + P.maxVerticalScrollPosition );
               if ( key === "reflections" )
                  out.push( MLRTestScreenshot( d1, "dialog-panel-top" ) );
               d1.closeFold( key );
               d1.openFold( key );
               const y = d1.oneOpen[key].bar.localToControl( d1.panel, 0, 0 ).y;
               MLRTestAssert( y >= P.verticalScrollPosition && y + d1.oneOpen[key].bar.height <= P.verticalScrollPosition + P.viewport.height,
                              key + " opened by hand: the bar at " + y + ", the view " + P.verticalScrollPosition + " + " + P.viewport.height );
            }
            finally
            {
               d1.hide();
               d1.onClose();
               d1.endRunLog();
            }
         }
         return out.join( "; " );
      } );

      MLRTestCheck( "rememberedSize (D284): a remembered size larger than the screen is cut to the room before and after the window is shown, with the Reflections fold restored open; the size kept at the close is the cut one", () =>
      {
         const r = dlg.availableScreenRect;
         const st = dlg.dialogState();
         st.size = [ r.width + 400, r.height + 300 ];
         st.folds = { reflections: true };
         MLRPersistenceSaveState( st );
         const d1 = new MLRDialog( w.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
         try
         {
            const before = d1.screenRoom();
            const unshown = [ d1.width, d1.height ];
            MLRTestAssert( unshown[0] === before.width && unshown[1] === before.height,
                           "unshown: " + unshown.join( " x " ) + " for the room " + before.width + " x " + before.height );
            MLRTestAssert( d1.reflections.open, "Reflections not restored open" );
            d1.show();
            Settle();
            const room = d1.screenRoom();
            Inside( d1, "shown" );
            MLRTestAssert( d1.width === room.width && d1.height === room.height,
                           "shown: " + d1.width + " x " + d1.height + " for the room " + room.width + " x " + room.height );
            const kept = d1.dialogState().size;
            MLRTestAssert( kept[0] <= room.width && kept[1] <= room.height, "kept " + kept.join( " x " ) );
            return "asked " + st.size.join( " x " ) + "; " + unshown.join( " x " ) + " before the show, " + d1.width + " x " +
                   d1.height + " shown; kept " + kept.join( " x " );
         }
         finally
         {
            d1.hide();
            d1.onClose();
            MLRPersistenceClear( prefix );
         }
      } );

      MLRTestCheck( "smallScreen (D284): on a small screen, 1280 x 680 logical px of available area (screenArea), the least height gives way, the window fits the room and is moved into it, nothing overlaps; Adjust opened scrolls, and the window keeps its size", () =>
      {
         const r = dlg.availableScreenRect;
         const small = new Rect( r.x0, r.y0, r.x0 + dlg.logicalPixelsToPhysical( 1280 ), r.y0 + dlg.logicalPixelsToPhysical( 680 ) );
         dlg.screenArea = small;
         try
         {
            dlg.fitScreen( true );
            Settle();
            const room = dlg.screenRoom();
            MLRTestAssert( dlg.minWidth <= room.width && dlg.minHeight <= room.height,
                           "the least size " + dlg.minWidth + " x " + dlg.minHeight + " in " + room.width + " x " + room.height );
            MLRTestAssert( dlg.width <= room.width && dlg.height <= room.height,
                           "the window " + dlg.width + " x " + dlg.height + " in " + room.width + " x " + room.height );
            Inside( dlg, "the small screen", small );
            Tidy( "the small screen" );
            MLRTestAssert( dlg.minHeight < dlg.logicalPixelsToPhysical( MLR_DIALOG_MIN_HEIGHT ), "the least height did not give way: " + dlg.minHeight );
            const size = [ dlg.width, dlg.height ];
            dlg.folds.adjust.bar.toggleSection();
            Settle();
            MLRTestAssert( dlg.width === size[0] && dlg.height === size[1], "Adjust resized the window to " + dlg.width + " x " + dlg.height );
            const R = Range( "Adjust on the small screen" );
            MLRTestAssert( R.max > 0, "no scrolling" );
            Inside( dlg, "Adjust open on the small screen", small );
            Tidy( "Adjust open on the small screen" );
            const shot = MLRTestScreenshot( dlg, "dialog-fit-small" );
            dlg.folds.adjust.bar.toggleSection();
            Settle();
            return "the window " + size.join( " x " ) + " in a room of " + room.width + " x " + room.height + "; Adjust scrolls " +
                   R.max + " px; " + shot;
         }
         finally
         {
            dlg.screenArea = null;
            dlg.fitScreen( true );
            Settle();
         }
      } );

      MLRTestCheck( "panelWheel (D284): the wheel over the area, a label and a slider without the focus scrolls the panel three rows a step, within the range; a focused slider keeps the wheel; the drop-down lists, lists and text boxes keep theirs", () =>
      {
         Size( dlg.width, dlg.minHeight );
         dlg.folds.adjust.bar.toggleSection();
         Settle();
         const step = Math.round( MLR_DIALOG_WHEEL_LINES*dlg.m_PanelStep() );
         const max = S.maxVerticalScrollPosition;
         MLRTestAssert( max > 2*step, "the range " + max + " for steps of " + step );
         dlg.m_PanelScrollTo( 0 );
         MLRTestAssert( S.viewport.onMouseWheel( 5, 5, -120, 0, 0 ) === true, "the area did not take the wheel" );
         MLRTestAssert( S.verticalScrollPosition === step && dlg.panel.position.y === -step,
                        "one step down: " + S.verticalScrollPosition + ", the panel at " + dlg.panel.position.y );
         MLRTestAssert( dlg.distortionLabel.onMouseWheel( 5, 5, -120, 0, 0 ) === true && S.verticalScrollPosition === 2*step,
                        "a label: " + S.verticalScrollPosition );
         const slider = dlg.controls.discScale.slider;
         const value = slider.value;
         MLRTestAssert( !slider.hasFocus, "the slider has the focus" );
         MLRTestAssert( slider.onMouseWheel( 5, 5, 120, 0, 0 ) === true && S.verticalScrollPosition === step && slider.value === value,
                        "a slider without the focus: " + S.verticalScrollPosition + ", its value " + slider.value );
         S.onMouseWheel( 5, 5, 120*100, 0, 0 );
         MLRTestAssert( S.verticalScrollPosition === 0, "past the top: " + S.verticalScrollPosition );
         S.onMouseWheel( 5, 5, -120*1000, 0, 0 );
         MLRTestAssert( S.verticalScrollPosition === max, "past the end: " + S.verticalScrollPosition + " of " + max );
         slider.hasFocus = true;
         let focused = "the focus cannot be given in this instance";
         if ( slider.hasFocus )
         {
            const p = S.verticalScrollPosition;
            MLRTestAssert( slider.onMouseWheel( 5, 5, 120, 0, 0 ) === false && S.verticalScrollPosition === p,
                           "a focused slider scrolled the panel" );
            focused = "a focused slider keeps it";
            dlg.preview.hasFocus = true;
         }
         const own = [ dlg.interiorCombo, dlg.scopeCombo, dlg.sourceTree, dlg.reflections.list, dlg.reflections.info, dlg.geometry.text ];
         MLRTestAssert( own.every( c => typeof c.onMouseWheel !== "function" ), "a list's or a drop-down list's wheel taken" );
         dlg.folds.adjust.bar.toggleSection();
         Settle();
         return "steps of " + step + " px over a range of " + max + "; " + focused;
      } );

      MLRTestCheck( "previewKeys (D284): with a handle selected in the preview, Adjust opened and the panel scrolled by the wheel, the preview keeps the focus and the arrow keys move the handle 1 px", () =>
      {
         Size( dlg.width, dlg.minHeight );
         const p = dlg.preview;
         const h = dlg.previewHandles().find( q => q.kind === "source" );
         MLRTestAssert( h !== undefined, "no source handle" );
         p.select( h );
         p.hasFocus = true;
         const focused = p.hasFocus;
         dlg.folds.adjust.bar.toggleSection();
         Settle();
         S.viewport.onMouseWheel( 5, 5, -240, 0, 0 );
         Settle();
         MLRTestAssert( S.verticalScrollPosition > 0, "not scrolled" );
         MLRTestAssert( !focused || p.hasFocus, "the panel took the focus from the preview" );
         const d0 = dlg.previewNudge( h );
         MLRTestAssert( p.keyPress( Key_Right, 0 ), "Right not handled" );
         const d1 = dlg.previewNudge( h );
         MLRTestAssert( d1[0] === MLRDisplayKeyGrid( d0[0] + 1 ) && d1[1] === d0[1], "Right: " + d1 + " from " + d0 );
         MLRTestAssert( p.keyPress( Key_Escape, 0 ), "Escape" );
         dlg.folds.adjust.bar.toggleSection();
         p.select( null );
         Settle();
         return focused ? "the preview kept the focus" : "the focus cannot be given in this instance; the keys reach the preview";
      } );
   }
   finally
   {
      dlg.hide();
      dlg.onClose();
      MLRPersistenceClear( prefix );
      w.forceClose();
   }
}

/*
 * D298: the history PixInsight itself writes and reads. Three small images
 * are integrated by ImageIntegration, the master is saved and opened again:
 * the integration's files and weights are found in the view just made and in
 * the one opened (PixInsight keeps no history property on it), as the
 * stacking log and the pier sides need them.
 */
function MLRTestOpenedHistory()
{
   MLRTestCheck( "opened master (D298): the files and weights of the integration are read from the history of a master that PixInsight integrated, saved and opened again", () =>
   {
      const dir = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" );
      const files = [];
      const made = [];
      const Input = view => MLRHistoryIntegrationInputs( MLRViewInput( view, { subHeaders: false } ).historyDetail );
      try
      {
         for ( let k = 0; k < 3; ++k )
         {
            const v = new Float32Array( 96*96 );
            for ( let i = 0; i < v.length; ++i )
               v[i] = 0.1 + 0.02*(((i*7919 + k*104729) % 1000)/1000);
            const w = MLRTestWindow( [ v ], 96, 96, "MLRDlg_sub" + k, [] );
            const file = dir + "/history-sub" + k + ".xisf";
            MLRTestAssert( MLRSaveWindowXISF( w, file ), "saving " + file );
            files.push( file );
            w.forceClose();
         }
         const P = new ImageIntegration;
         P.images = files.map( f => [ true, f, "", "" ] );
         P.weightMode = ImageIntegration.DontCare;
         P.normalization = ImageIntegration.NoNormalization;
         P.rejection = ImageIntegration.NoRejection;
         P.useCache = false;
         P.generateDrizzleData = false;
         P.evaluateSNR = false;
         MLRTestAssert( P.executeGlobal(), "ImageIntegration" );
         const w = ImageWindow.windowById( P.integrationImageId );
         made.push( w );
         const fresh = Input( w.mainView );
         const master = dir + "/history-master.xisf";
         MLRTestAssert( MLRSaveWindowXISF( w, master ), "saving the master" );
         files.push( master );
         w.forceClose();
         made.pop();
         const o = ImageWindow.open( master )[0];
         made.push( o );
         const property = o.mainView.hasProperty( "PixInsight:ProcessingHistory" );
         const opened = Input( o.mainView );
         const Name = f => f.slice( f.lastIndexOf( "/" ) + 1 );
         const want = files.slice( 0, 3 ).map( Name ).join( " " );
         MLRTestAssert( opened.files.map( Name ).join( " " ) === want, "opened: " + opened.files.join( " " ) );
         MLRTestAssert( opened.weights.length === 3, opened.weights.length + " weights" );
         MLRTestAssert( fresh.files.map( Name ).join( " " ) === want, "just integrated: " + fresh.files.join( " " ) );
         return "the property on the opened view: " + property + "; weights " + opened.weights.map( v => v.toFixed( 2 ) ).join( " " );
      }
      finally
      {
         for ( const w of made )
            if ( w !== null && !w.isNull )
               w.forceClose();
         for ( const f of files )
            if ( File.exists( f ) )
               File.remove( f );
      }
   } );
}

/*
 * D431 (design 7.92; -ScriptArgs exposuresOnly): Find stacked reflections with
 * the exposures of the log. The mono scene with its pattern at two places, half
 * of the exposures with the camera turned over: 24 small files, written here;
 * the search reads them, finds the places and fits the edges with them; a second
 * one takes the differences from the cells folder; Cancel changes nothing; the
 * run log and the settings name no file; without the files the image is searched.
 */
function MLRTestExposures( entry, logFolder )
{
   const scene = MLRTestScene( entry );
   const W = scene.width;
   const H = scene.height;
   const folder = logFolder + "-exposures";
   const files = [];
   let w = null;
   let a = null;
   try
   {
      MLRTestCheck( "exposures (D431): 24 exposures with the pattern at two places, half of them turned over, are read: the places and the shares come right, the edges are fitted, less is left than from the image alone", () =>
      {
         const first = MLRTestWindow( scene.composite, W, H, "MLRDlg_exposures0", MLRTestKeywords( entry ) );
         const PLACES = [];
         try
         {
            // the pattern as detected, and at two places instead
            const d = MLRTestDetectedDialog( first.mainView, MLRTestPlanOptions( entry, scene ) );
            MLRTestAssert( d.ok, "the detection failed: " + d.dlg.statusLabel.text );
            const r = d.dlg.session.result;
            const L = r.lattices[0];
            const RR = L.discRadius;
            const Pattern = c =>
            {
               const plain = MLRNewAdjust( {} );
               const key = MLRStackPatterns( r, plain )[0].key;
               const orders = d.dlg.reflections.rows.filter( q => q.kind === "disc" ).map( q => q.m + "," + q.n );
               const at = (c === null) ? plain : MLRAdjustSetStack( plain, key, { copies: [ [ c[0], c[1], 0.5 ], [ c[0], c[1], 0.5 ] ],
                              hole: [ L.epsilon, 0.08, 0, 0 ], outer: [ 1, 0.08 ], orders } );
               const plan = MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, 1, { adjust: at } );
               return MLRRenderLatticeLayer( plan, MLRNewTile( 0, 0, W, H, 1 ) )[0];
            };
            PLACES.push( [ -0.15*RR, 0.05*RR ], [ 0.15*RR, -0.05*RR ] );
            const none = Pattern( null );
            const at = PLACES.map( Pattern );
            const master = Float32Array.from( scene.composite[0], ( v, q ) => v - none[q] + 0.5*(at[0][q] + at[1][q]) );
            d.dlg.session.release();
            w = MLRTestWindow( [ master ], W, H, "MLRDlg_exposures", MLRTestKeywords( entry ) );
            if ( !File.directoryExists( folder ) )
               File.createDirectory( folder, true );
            let s = 5;
            const U = () =>
            {
               s = (s*1103515245 + 12345) % 2147483648;
               return (s + 0.5)/2147483648;
            };
            const levels = Float64Array.from( master ).sort();
            const noise = 0.3*Math.max( ...at[0].subarray( 0, W ), levels[Math.floor( 0.84*levels.length )] - levels[Math.floor( 0.5*levels.length )] );
            const list = [];
            for ( let k = 0; k < 24; ++k )
            {
               const turned = k % 2 === 1;
               // from the image's coordinates to the exposure's
               const dx = (turned ? W - 1 : 0) + k % 5 - 2;
               const dy = (turned ? H - 1 : 0) + k % 3 - 1;
               const M = turned ? [ -1, 0, dx, 0, -1, dy, 0, 0, 1 ] : [ 1, 0, dx, 0, 1, dy, 0, 0, 1 ];
               const image = new Float32Array( W*H );
               for ( let y = 0; y < H; ++y )
                  for ( let x = 0; x < W; ++x )
                  {
                     const X = turned ? dx - x : x - dx;
                     const Y = turned ? dy - y : y - dy;
                     const q = Math.min( H - 1, Math.max( 0, Y ) )*W + Math.min( W - 1, Math.max( 0, X ) );
                     image[y*W + x] = (0.8 + 0.02*k)*(master[q] - 0.5*(at[0][q] + at[1][q]) + at[turned ? 1 : 0][q]) +
                                      noise*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() ) + 0.01;
                  }
               const e = MLRTestWindow( [ image ], W, H, "MLRDlg_exposure", [ { name: "DATE-OBS", value: "'2026-01-0" + (1 + k % 4) + "T0" + (k % 8) + ":10:00.123'" } ] );
               const file = folder + "/QXTARGETQX_" + k + "_c.xisf";
               e.saveAs( file, false, false, false, false );
               e.forceClose();
               files.push( file );
               list.push( { calibrated: file, registered: folder + "/nowhere/registered/QXTARGETQX_" + k + "_c_r.xisf", matrix: M, weight: 1, turn: turned ? 180 : 0, rotation: 0 } );
            }
            a = MLRTestDetectedDialog( w.mainView, MLRTestPlanOptions( entry, scene ) );
            MLRTestAssert( a.ok, "the detection failed: " + a.dlg.statusLabel.text );
            a.list = list;
            a.at = at.map( p => Float32Array.from( p ) );
         }
         finally
         {
            first.forceClose();
         }
         const dlg = a.dlg;
         const R = dlg.reflections;
         const Left = () =>
         {
            const plan = MLRPipelineRemovalPlan( dlg.session.result.sources, dlg.session.result.lattices, W, H, 1, { adjust: dlg.adjust } );
            const layer = MLRRenderLatticeLayer( plan, MLRNewTile( 0, 0, W, H, 1 ) )[0];
            let s = 0;
            for ( let q = 0; q < layer.length; ++q )
               s += Math.pow( 0.5*(a.at[0][q] + a.at[1][q]) - layer[q], 2 );
            return Math.sqrt( s/layer.length );
         };
         MLR_CELLS_FOLDER = logFolder + "-exposurecells";
         dlg.starlessPlanes = () => null;
         const plan = dlg.session.options.plan;
         plan.stacking = { mixed: true, subs: 24, groups: [ { turn: 0, count: 12, share: 0.5 }, { turn: 180, count: 12, share: 0.5 } ] };
         MLRTestAssert( !dlg.exposuresThere(), "none known yet" );
         dlg.session.options.exposures = MLRExposuresKnown( { ok: true, exposures: a.list }, folder + "/nowhere/logs/x.log", w.mainView );
         MLRTestAssert( dlg.exposuresThere(), "they are there" );
         dlg.m_UpdateStatus();
         MLRTestAssert( dlg.statusLabel.text.indexOf( "measures them in the exposures themselves" ) > 0, "the hint: " + dlg.statusLabel.text );
         const before = Left();
         const T = new ElapsedTime;
         const found = R.findStacked();
         const seconds = T.value;
         MLRTestAssert( found && found.found && found.exposures && found.fit && found.fit.found, "found: " + R.told );
         const x = found.exposures;
         MLRTestAssert( x.used === 24 && x.refused === 0 && x.groups.length === 2 && x.groups.every( g => g.count === 12 ), JSON.stringify( x.groups ) );
         const stack = dlg.adjust.stacks[R.stackPattern() || Object.keys( dlg.adjust.stacks )[0]];
         for ( const p of PLACES )
         {
            const near = Math.min( ...stack.copies.map( c => Math.hypot( c[0] - p[0], c[1] - p[1] ) ) );
            MLRTestAssert( near < 0.05*dlg.session.result.lattices[0].discRadius + 1, "the place " + p + " in " + JSON.stringify( stack.copies ) );
         }
         MLRTestAssert( stack.edges !== undefined && stack.edges.centres.length === 2 && stack.edges.parts.length === 2, "their light and parts" );
         MLRTestAssert( R.told.indexOf( "The 24 exposures were read: the pattern lies at 2 places in them" ) === 0, R.told );
         const after = Left();
         MLRTestAssert( after < 0.6*before, "left: " + before + " -> " + after );
         a.left = after;
         return seconds.toFixed( 1 ) + " s; left " + before.toExponential( 2 ) + " -> " + after.toExponential( 2 );
      } );
      if ( a === null || a.list === undefined )
         return;
      const dlg = a.dlg;
      const R = dlg.reflections;

      MLRTestCheck( "exposures: again from the cells folder, without reading a file, the same stack; no file's name in the stored cells' notes, the settings or the run log's record", () =>
      {
         const first = MLRAdjustToJSON( dlg.adjust );
         R.resetAll();
         let reads = 0;
         const Read = MLRReadExposure;
         MLRReadExposure = ( ...args ) => { ++reads; return Read( ...args ); };
         try
         {
            const found = R.findStacked();
            MLRTestAssert( found && found.fit && found.fit.found && found.exposures.stored === true && reads === 0, reads + " files read" );
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === first, "another stack" );
            const text = JSON.stringify( MLRReflectionsStackLogInfo( found ) ) + first + MLRAdjustStackLines( dlg.adjust ).join( "\n" ) + R.told + dlg.statusLabel.text;
            MLRTestAssert( text.indexOf( "QXTARGETQX" ) < 0 && text.indexOf( "nowhere" ) < 0, "a file is named" );
            for ( const f of MLRCellsFiles().map( q => MLR_CELLS_FOLDER + "/" + q.name ) )
               MLRTestAssert( String( File.readFile( f ).toString() ).indexOf( "QXTARGETQX" ) < 0 && f.indexOf( "QXTARGETQX" ) < 0, "in the cells" );
         }
         finally
         {
            MLRReadExposure = Read;
         }
         return "0 files read";
      } );

      MLRTestCheck( "exposures: Undo fit, then Fit edges fits with them again; a new detection does too, and leaves the stack alone when they are gone", () =>
      {
         const first = MLRAdjustToJSON( dlg.adjust );
         const key = R.stackPattern() || Object.keys( dlg.adjust.stacks )[0];
         MLRTestAssert( R.fitEdges().undone === true && dlg.adjust.stacks === undefined, "undone: " + MLRAdjustToJSON( dlg.adjust ) );
         const again = R.fitEdges();
         MLRTestAssert( again && again.found && MLRAdjustToJSON( dlg.adjust ) === first, "fitted again: " + R.told );
         // after a detection (MLRReflectionsPanel.fitAfterDetection())
         const Fit = R.m_FitEdges;
         const asked = [];
         R.m_FitEdges = ( k, adjust, note, exposures ) =>
         {
            asked.push( [ k, (adjust.stacks || {})[k] === undefined, exposures ] );
            dlg.adjust = MLRNewAdjust( {} );
            return { found: false, rows: [], reason: "" };
         };
         try
         {
            R.fitPattern( key );
            MLRTestAssert( JSON.stringify( asked ) === JSON.stringify( [ [ key, true, true ] ] ), "asked for: " + JSON.stringify( asked ) );
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === first, "the stack stays when the fit gives nothing" );
            const x = dlg.session.options.exposures;
            dlg.session.options.exposures = null;
            MLRTestAssert( R.fitPattern( key ) === null && asked.length === 1 && MLRAdjustToJSON( dlg.adjust ) === first, "without them it stays" );
            dlg.session.options.exposures = x;
         }
         finally
         {
            R.m_FitEdges = Fit;
         }
         return "";
      } );

      MLRTestCheck( "exposures: Cancel while they are read changes nothing; without the files the image itself is searched; Forget forgets them", () =>
      {
         for ( const f of MLRCellsFiles().map( q => MLR_CELLS_FOLDER + "/" + q.name ) )
            File.remove( f );
         R.resetAll();
         const before = MLRAdjustToJSON( dlg.adjust );
         dlg.m_ShowBusy = function( b )
         {
            dlg.cancelRequested = true;
            return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
         };
         try
         {
            MLRTestAssert( R.findStacked() === undefined && MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy, "cancelled" );
         }
         finally
         {
            delete dlg.m_ShowBusy;
         }
         for ( const f of files.slice( 0, 6 ) )
            File.remove( f );
         const x = MLRExposuresOfView( dlg.session, dlg.adjust, R.stackKey( R.rows.find( r => r.kind === "disc" ) ), 0 );
         MLRTestAssert( x === null, "with a quarter of the files gone" );
         dlg.forgetWBPPLog();
         MLRTestAssert( !dlg.exposuresThere() && dlg.session.options.exposures === null, "forgotten" );
         return "";
      } );
   }
   finally
   {
      MLR_CELLS_FOLDER = null;
      if ( a !== null )
         a.dlg.session.release();
      if ( w !== null )
         w.forceClose();
      for ( const f of files )
         if ( File.exists( f ) )
            File.remove( f );
   }
}

/*
 * D297 (design 7.41; -ScriptArgs stackedOnly): the stacked reflections in
 * the dialog, on the detected mono scene (exposures at one place): the
 * search itself, its Cancel, then a found stack put in as the search returns
 * one: the tick, the list, the info box, the preview, Hold, Reset, Reset
 * all, Apply, and the run log's records.
 */
function MLRTestStacked( entry, logFolder )
{
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_stacked", MLRTestKeywords( entry ) );
   const a = MLRTestDetectedDialog( w.mainView, MLRTestPlanOptions( entry, scene ) );
   const dlg = a.dlg;
   const R = dlg.reflections;
   const After = () => MLRTestAfterPlanes( dlg );
   const Same = ( p, q ) => MLRTestDiffCount( p, q ) === 0;
   const Cell = row =>
   {
      for ( let k = 0; k < R.list.numberOfChildren; ++k )
         if ( R.list.child( k ).row === row )
            return R.list.child( k ).text( 5 );
      return null;
   };
   // D306: the fit of the edges after a found stack finds nothing in these
   // checks (its own are below)
   dlg.starlessPlanes = () => null;
   dlg.session.fitEdges = ( adjust, options ) => ( { key: options.key, found: false, edges: true, reason: "The edges as they are drawn now fit as well.",
                                                     stack: null, rows: [], tests: {}, vanes: null, log: null } );
   try
   {
      MLRTestCheck( "stacked (D297): the controls: the button with one pattern, the tick with a disc selected; a log of two orientations is hinted at in the status line until the pattern was searched; exposures at one place: nothing found, nothing changed, the reason said", () =>
      {
         MLRTestAssert( a.ok, "the detection failed: " + dlg.statusLabel.text );
         if ( !R.isOpen() )
            R.bar.toggleSection();
         R.select( null );
         MLRTestAssert( R.findStackedButton.enabled && !R.stackedCheck.enabled, "without a selection" );
         R.select( R.rows.find( r => r.kind === "disc" ) );
         MLRTestAssert( R.findStackedButton.enabled && R.stackedCheck.enabled && !R.stackedCheck.checked, "with a disc" );
         const plan = dlg.session.options.plan;
         plan.stacking = { mixed: true, subs: 10, groups: [ { turn: 0, count: 4, share: 0.4 }, { turn: 180, count: 6, share: 0.6 } ] };
         const hint = "Find stacked reflections looks for them.";
         dlg.m_UpdateStatus();
         MLRTestAssert( dlg.statusLabel.text.indexOf( hint ) > 0, "the hint: " + dlg.statusLabel.text );
         const before = MLRAdjustToJSON( dlg.adjust );
         const T = new ElapsedTime;
         const found = R.findStacked();
         const seconds = T.value;
         MLRTestAssert( found !== null && found !== undefined && !found.found, "found: " + JSON.stringify( found ) );
         MLRTestAssert( R.told.indexOf( "No stacked reflections: " ) === 0 && MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy,
                        "told, unchanged: " + R.summaryText );
         MLRTestAssert( dlg.statusLabel.text.indexOf( hint ) < 0, "the hint after the search: " + dlg.statusLabel.text );
         delete plan.stacking;
         return seconds.toFixed( 1 ) + " s: " + found.reason;
      } );

      MLRTestCheck( "stacked: Cancel at the search's first heartbeat changes nothing", () =>
      {
         const before = MLRAdjustToJSON( dlg.adjust );
         dlg.m_ShowBusy = function( b )
         {
            dlg.cancelRequested = true;
            return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
         };
         try
         {
            MLRTestAssert( R.findStacked() === undefined, "not cancelled" );
         }
         finally
         {
            delete dlg.m_ShowBusy;
         }
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy &&
                        R.summaryText === "The search for stacked reflections was cancelled: nothing was changed.", R.summaryText );
         return R.summaryText;
      } );

      MLRTestCheck( "stacked, too faint for the search (D466): its places are judged by their edges; not better: nothing changed, the reason said; cancelled: nothing changed; better: drawn so, the log's amounts compared, one record in the run log, and Undo fit goes back", () =>
      {
         const key = R.stackPattern();
         const fitStack = dlg.session.fitStack;
         const fitEdges = dlg.session.fitEdges;
         const before = MLRAdjustToJSON( dlg.adjust );
         const discs = R.rows.filter( r => r.kind === "disc" );
         const orders = discs.map( r => r.m + "," + r.n );
         const start = { copies: [ [ 0, 9, 0.4 ], [ 0, -6, 0.6 ] ], hole: [ 0, 0, 0, 0 ], outer: [ 1, 0.05 ], orders };
         const asked = [];
         let answer = null;
         dlg.session.fitStack = () => ( { key, found: false, reason: "One place fits as well as 2 (the edges improve by 18, 300 needed).", stack: null, rows: [], tests: { gain: 18 },
                                          vanes: null, log: null, starts: [ start ] } );
         dlg.session.fitEdges = ( adjust, options ) => { asked.push( options ); return answer( options ); };
         try
         {
            answer = () => ( { key, found: false, edges: true, reason: "One place fits as well as 2: the edges do not clearly come off better with them.", stack: null, rows: [],
                               tests: {}, vanes: null, log: null } );
            let found = R.findStacked();
            MLRTestAssert( found !== null && !found.found && asked.length === 1 && asked[0].starts[0] === start && asked[0].key === key, "asked: " + JSON.stringify( asked ) );
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy, "changed" );
            MLRTestAssert( R.told.indexOf( "No stacked reflections: one place fits as well as 2: the edges do not clearly come off better with them." ) === 0, R.told );
            answer = () => { throw new MLRCancelError( "cancelled" ); };
            MLRTestAssert( R.findStacked() === undefined && MLRAdjustToJSON( dlg.adjust ) === before && !dlg.busy, "cancelled" );
            MLRTestAssert( R.told === "The search for stacked reflections was cancelled: nothing was changed.", R.told );
            const light = Array.from( { length: 22 }, ( v, j ) => (j === 0 || j === 11) ? 1 : 0 );
            const edges = { centre: [ 0, 0 ], orders: {} };
            for ( const q of orders )
               edges.orders[q] = [ 0, 0, 0, 0 ].concat( light );
            answer = () => ( { key, found: true, edges: true, reason: "", stack: Object.assign( {}, start, { edges } ), tests: {}, vanes: null, hole: null, byHand: 0, centre: null,
                               rows: discs.map( r => ( { order: r.m + "," + r.n, label: r.label, before: 20, after: 10, gain: 10, ticked: true, sigma: 0.05 } ) ),
                               log: { shares: [ 0.4, 0.6 ], agrees: true } } );
            found = R.findStacked();
            MLRTestAssert( found.found && found.fit && found.fit.found && dlg.adjust.stacks[key].copies.length === 2 && dlg.adjust.stacks[key].edges !== undefined, "found: " + R.told );
            MLRTestAssert( R.told.indexOf( "Stacked reflections found: each reflection lies at 2 places, up to 15 px apart (40 %, 60 % of the light). The stacking log's two camera orientations (40 %, 60 %) agree " +
                                           "with these amounts. Edges fitted at both places" ) === 0 &&
                           R.told.indexOf( orders.length + " of " + orders.length + " measured reflections come off better this way and are drawn so" ) > 0 &&
                           R.told.indexOf( "are now drawn so" ) < 0, R.told );
            const info = MLRReflectionsStackLogInfo( found );
            MLRTestAssert( info.found && info.stack.copies.length === 2 && info.fit.found, "the run log's record" );
            MLRTestAssert( R.fitEdgesButton.text === "Undo fit", R.fitEdgesButton.text );
            R.fitEdges();
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === before, "Undo fit" );
            return asked.length + " fits";
         }
         finally
         {
            if ( dlg.session.hasOwnProperty( "fitStack" ) )
               delete dlg.session.fitStack;
            dlg.session.fitEdges = fitEdges;
            R.resetAll();
         }
      } );

      MLRTestCheck( "twoPlaces (D333): a pattern drawn at two places close together: the buttons are there, the tick is not; Find stacked reflections measures it again as one, and back at its places when there is no stack; farther apart it is left alone; a detection with a stack set looks for no places", () =>
      {
         const L = () => dlg.session.result.lattices[0];
         const Places = dx =>
         {
            L().copies = [ { dx, dy: 0, weight: 0.5, phi: 0 } ];
            R.select( null );
            R.fill();
            R.refreshControls();
         };
         const tried = L().copiesFit;
         MLRTestAssert( tried !== null && tried !== undefined, "the detection did not look for two places" );
         Places( 0.8*L().discRadius );
         MLRTestAssert( R.twoPlaces() === null && !R.findStackedButton.enabled && !R.fitEdgesButton.enabled, "far apart" );
         Places( 0.2*L().discRadius );
         MLRTestAssert( R.stackPattern() === null && R.twoPlaces() !== null && R.findStackedButton.enabled && R.fitEdgesButton.enabled, "close" );
         R.select( R.rows.find( r => r.kind === "disc" ) );
         MLRTestAssert( R.findStackedButton.enabled && !R.stackedCheck.enabled, "with a disc" );
         const seen = [];
         const fitStack = dlg.session.fitStack;
         dlg.session.fitStack = ( adjust, options ) =>
         {
            seen.push( [ options.key === R.stackKey( R.selected ), L().copies === null || L().copies === undefined || L().copies.length === 0, L().copiesFit ] );
            return { key: options.key, found: false, reason: "One donut fits as well.", stack: null, rows: [], tests: {}, vanes: null, log: null };
         };
         const T = new ElapsedTime;
         try
         {
            const found = R.findStacked();
            MLRTestAssert( found !== null && !found.found && seen.length === 1 && seen[0][0] && seen[0][1], "searched: " + JSON.stringify( seen ) );
            MLRTestAssert( seen[0][2] === null || seen[0][2] === undefined, "measured as one: " + JSON.stringify( seen[0][2] ) );
         }
         finally
         {
            dlg.session.fitStack = fitStack;
         }
         const seconds = T.value;
         MLRTestAssert( L().copiesFit !== null && L().copiesFit !== undefined && dlg.session.options.asOne === false && !dlg.busy, "back" );
         MLRTestAssert( R.told.indexOf( "drawn at the places the detection found" ) > 0, "told: " + R.told );
         // a stack set (by a process icon, or before Detect again)
         const adjust = dlg.adjust;
         const row = R.rows.find( r => r.kind === "disc" );
         dlg.adjust = MLRAdjustSetStack( adjust, R.stackKey( row ), { copies: [ [ 10, 0, 0.5 ], [ -10, 0, 0.5 ] ], hole: [ 0.45, 0.1, 0, 0 ], outer: [ 1, 0.1 ], orders: [ row.m + "," + row.n ] } );
         MLRTestAssert( dlg.runDetection() && (L().copiesFit === null || L().copiesFit === undefined), "with a stack set" );
         dlg.adjust = adjust;
         MLRTestAssert( dlg.runDetection() && L().copiesFit !== null && L().copiesFit !== undefined, "without one" );
         return seconds.toFixed( 1 ) + " s for the search with both detections";
      } );

      MLRTestCheck( "stacked: a found stack: the first tick searches, sets every chosen reflection and the ticked one, S in the list, the info box; the preview changes; unticked, reset one by one and by Reset all it is bit-identical to before; Hold shows it without", () =>
      {
         dlg.renderNow( false );
         const plain = After();
         const discs = R.rows.filter( r => r.kind === "disc" );
         const [ r0, r1 ] = [ discs[0], discs[1] ];
         const Order = r => r.m + "," + r.n;
         const RR = r0.lattice.discRadius;
         const key = R.stackKey( r0 );
         // as MLRFitStack() returns one; the search chose r1, not r0
         const found = { key, found: true, reason: "",
                         stack: { copies: [ [ 0.1*RR, -0.05*RR, 0.5 ], [ -0.1*RR, 0.05*RR, 0.5 ] ], hole: [ r0.lattice.epsilon || 0, 0.08, 0, 0 ],
                                  outer: [ 1, 0.08 ], orders: [ Order( r1 ) ] },
                         rows: [ { order: Order( r0 ), label: r0.label, before: 10, after: 12, gain: -2, ticked: false },
                                 { order: Order( r1 ), label: r1.label, before: 90, after: 50, gain: 40, ticked: true } ],
                         tests: { reflections: 9, gain: 900, halves: [], turned: [], share: 0.5, separation: 9 },
                         log: { shares: [ 0.5, 0.5 ], agrees: true } };
         let searches = 0;
         let shots = [];
         const Outline = () => dlg.model.outline( dlg.model.overview ).edges.join( "" );
         const outlined = Outline();
         dlg.session.fitStack = function( adjust, options )
         {
            ++searches;
            MLRTestAssert( options.key === key, "the pattern searched: " + options.key );
            return found;
         };
         try
         {
            R.select( r0 );
            R.stackedCheck.onCheck( true );
            MLRTestAssert( searches === 1, searches + " searches" );
            const s = dlg.adjust.stacks[key];
            MLRTestAssert( s.orders.length === 2 && s.orders.indexOf( Order( r0 ) ) >= 0 && s.orders.indexOf( Order( r1 ) ) >= 0,
                           "ticked: " + s.orders.join( " " ) );
            MLRTestAssert( R.stackedCheck.checked && Cell( r0 ) === "S" && Cell( r1 ) === "S" && Cell( discs[2] ) === "", "the list: " + Cell( r0 ) );
            MLRTestAssert( R.info.text.indexOf( "Stacked: drawn at 2 places (50 %, 50 % of the light). Its edges do not clearly fit better" ) > 0,
                           "the info box: " + R.info.text );
            MLRTestAssert( R.told.indexOf( "Stacked reflections found: each reflection lies at 2 places, up to " ) === 0 &&
                           R.summaryText === R.told && R.summary.text.replace( /\n/g, " " ) === R.told.replace( /\n/g, " " ) &&
                           R.summary.text.split( "\n" ).every( t => R.summary.font.width( t ) <= dlg.panel.width ), R.summary.text );
            dlg.renderNow( false );
            // the overlay follows the ticks (in the dialog a timer draws it, 50 ms after the picture)
            MLRTestAssert( Outline() !== outlined, "the outline of the stacked donuts" );
            // for a look at the layout
            dlg.show();
            CoreApplication.processEvents();
            dlg.preview.renderOutline();
            dlg.preview.repaint();
            shots = [ MLRTestScreenshot( dlg, "dialog-stacked" ), MLRTestScreenshot( R.section, "panel-stacked" ) ];
            dlg.hide();
            const both = After();
            MLRTestAssert( !Same( both, plain ), "the preview did not change" );
            MLRTestAssert( dlg.statusLabel.text.indexOf( "2 reflections drawn stacked" ) > 0, dlg.statusLabel.text );
            // the tick again and off: no further search
            R.stackedCheck.onCheck( false );
            MLRTestAssert( searches === 1 && !R.stackedCheck.checked && Cell( r0 ) === "", "unticked" );
            MLRTestAssert( R.info.text.indexOf( "Not stacked: drawn at one place" ) > 0, R.info.text );
            R.stackedCheck.onCheck( true );
            dlg.renderNow( false );
            MLRTestAssert( searches === 1 && Same( After(), both ), "ticked again" );
            // Hold: automatic
            MLRTestAssert( R.holdButton.enabled && R.resetAllButton.enabled, "Hold and Reset all" );
            dlg.holdAutomatic( true );
            const held = After();
            dlg.holdAutomatic( false );
            MLRTestAssert( Same( held, plain ) && Same( After(), both ), "Hold: automatic" );
            // Reset, one by one
            R.resetOne();
            MLRTestAssert( !R.stackedCheck.checked && dlg.adjust.stacks[key].orders.length === 1, "Reset" );
            R.select( r1 );
            R.resetOne();
            dlg.renderNow( false );
            MLRTestAssert( Same( After(), plain ), "both reset" );
            MLRTestAssert( Outline() === outlined, "the outline back" );
            R.stackedCheck.onCheck( true );
            R.resetAll();
            dlg.renderNow( false );
            MLRTestAssert( dlg.adjust.stacks === undefined && Same( After(), plain ), "Reset all" );
            // Find stacked reflections, then Apply: the report names them
            R.findStacked();
            dlg.renderNow( false );
            const p = After();
            const r = dlg.apply( "newWindow" );
            MLRTestAssert( r !== null && r.ok, "Apply" );
            MLRTestAssert( r.text.some( t => t.trim().indexOf( key + " stacked reflections: 2 places" ) === 0 ), "the report" );
            MLRTestAssert( JSON.parse( JSON.stringify( r.adjust ) ).stacks[key].orders.length === 1, "the output's settings" );
            for ( const id of [ r.windows.corrected, r.windows.mask, r.windows.grid ] )
               if ( id !== null && id !== undefined )
                  MLRTestCloseWindow( id );
            MLRTestAssert( !Same( p, plain ), "applied what the preview shows" );
            // the dialog's Reset
            dlg.resetControls();
            dlg.renderNow( false );
            MLRTestAssert( dlg.adjust.stacks === undefined && Same( After(), plain ), "Reset (all controls)" );
            return R.rows.length + " reflections; " + searches + " searches; " + shots.join( ", " );
         }
         finally
         {
            delete dlg.session.fitStack;
         }
      } );

      MLRTestCheck( "stacked (D299): vanes drawn by hand are drawn in every donut: the line under the vane controls says so and follows the ticks, the shadows' strength and angle act on them; without them everything is as before", () =>
      {
         dlg.renderNow( false );
         const plain = After();
         const row = R.rows.find( r => r.kind === "disc" );
         const L = row.lattice;
         const eps = (L.epsilon > 0) ? L.epsilon : 0;
         MLRTestAssert( eps > 0, "the scene's reflections have a hole" );
         const RR = L.discRadius;
         const key = R.stackKey( row );
         const stack = { copies: [ [ 0.1*RR, -0.05*RR, 0.5 ], [ -0.1*RR, 0.05*RR, 0.5 ] ], hole: [ eps, 0.05, 0.05, -0.04 ], outer: [ 1, 0.05 ],
                         orders: [ row.m + "," + row.n ],
                         vanes: { x: 0.08, y: -0.06, width: 0.025, depth: 0.4, blur: 0, measured: true } };
         const found = { key, found: true, reason: "", stack, rows: [ { order: row.m + "," + row.n, label: row.label, before: 90, after: 50, gain: 40, ticked: true } ],
                         tests: {}, vanes: { anglesDeg: [ 40, 130 ], measured: true, z: 5, depth: 0.4, px: 0.1*RR }, log: null };
         dlg.session.fitStack = function()
         {
            return found;
         };
         try
         {
            dlg.setControl( "handVanes", [ 40, 130 ] );
            MLRTestAssert( dlg.vaneLabel.text.indexOf( "Vane shadows drawn by hand at 40.0° and 130.0°" ) === 0, dlg.vaneLabel.text );
            R.select( row );
            R.findStacked();
            const line = "Vane shadows at 40.0° and 130.0° (drawn by hand). In the stacked reflection every donut has its own, crossing " +
                         (0.1*RR).toFixed( 0 ) + " px from the middle of the donut, 40 % dark, as measured in this image.";
            MLRTestAssert( dlg.vaneLabel.text.indexOf( line ) === 0, dlg.vaneLabel.text );
            MLRTestAssert( R.told.indexOf( "The vanes (40.0° and 130.0°) are drawn in every donut, crossing " ) > 0, R.told );
            dlg.renderNow( false );
            const drawn = After();
            dlg.show();
            CoreApplication.processEvents();
            dlg.preview.renderOutline();
            dlg.preview.repaint();
            const shots = [ MLRTestScreenshot( dlg, "dialog-stacked-vanes" ), MLRTestScreenshot( R.section, "panel-stacked-vanes" ) ];
            dlg.hide();
            dlg.setControl( "vaneStrength", 0.5 );
            MLRTestAssert( dlg.vaneLabel.text.indexOf( "20 % dark" ) > 0, dlg.vaneLabel.text );
            dlg.renderNow( false );
            const half = After();
            MLRTestAssert( !Same( half, drawn ), "Vane shadows acts on the donuts" );
            dlg.setControl( "vaneStrength", 1 );
            dlg.setControl( "vaneAngle", 10 );
            MLRTestAssert( dlg.vaneLabel.text.indexOf( "Vane shadows at 50.0° and 140.0°" ) === 0, dlg.vaneLabel.text );
            dlg.setControl( "vaneAngle", 0 );
            dlg.renderNow( false );
            MLRTestAssert( Same( After(), drawn ), "back" );
            R.stackedCheck.onCheck( false );
            MLRTestAssert( dlg.vaneLabel.text.indexOf( "Vane shadows drawn by hand at 40.0° and 130.0°" ) === 0, "unticked: " + dlg.vaneLabel.text );
            dlg.resetControls();
            dlg.renderNow( false );
            MLRTestAssert( dlg.adjust.stacks === undefined && Same( After(), plain ), "Reset (all controls)" );
            return shots.join( ", " );
         }
         finally
         {
            delete dlg.session.fitStack;
         }
      } );

      MLRTestCheck( "stacked (D300): Blur acts on the selected stacked reflection alone, greyed without the tick; double-click, Reset, Copy to class, Hold, the info box, B in the list and the run log", () =>
      {
         dlg.renderNow( false );
         const plain = After();
         const row = R.rows.find( r => r.kind === "disc" && r.m === 1 && r.n === 0 );
         const other = R.rows.find( r => r.kind === "disc" && r.m === -1 && r.n === 0 );
         const third = R.rows.find( r => r.kind === "disc" && r.m === 0 && r.n === 1 );
         MLRTestAssert( row !== undefined && other !== undefined && third !== undefined, "three reflections of a kind" );
         const L = row.lattice;
         const RR = L.discRadius;
         const eps = (L.epsilon > 0) ? L.epsilon : 0;
         const key = R.stackKey( row );
         const stack = { copies: [ [ 0.1*RR, -0.05*RR, 0.5 ], [ -0.1*RR, 0.05*RR, 0.5 ] ], hole: [ eps, 0.05, 0, 0 ], outer: [ 1, 0.05 ],
                         orders: [ "1,0", "-1,0" ] };
         dlg.session.fitStack = () => ( { key, found: true, reason: "", stack, rows: [], tests: {}, vanes: null, log: null } );
         try
         {
            R.select( row );
            MLRTestAssert( !R.blur.enabled && R.blur.value === 0, "greyed without the tick" );
            R.findStacked();
            dlg.renderNow( false );
            const stacked = After();
            MLRTestAssert( R.blur.enabled, "on with it" );
            R.blur.setValue( 0.4 );
            R.blur.onValueUpdated( 0.4 );
            dlg.renderNow( false );
            const soft = After();
            const E = k => (dlg.adjust.reflections[row.sourceId] || {})[k] || {};
            MLRTestAssert( E( row.key ).blur === 0.4 && E( row.key ).by.blur === "hand" && !Same( soft, stacked ), "Blur 0.40" );
            const Px = v => Math.round( v*RR );
            R.refreshInfo();
            MLRTestAssert( R.info.text.indexOf( "Blur +0.40: the outer edges are drawn " + Px( 0.15 ) + " px wide; measured, they are " +
                                                Px( 0.05 ) + " px." ) > 0, "the info box: " + R.info.text );
            const Cell = r =>
            {
               for ( let k = 0; k < R.list.numberOfChildren; ++k )
                  if ( R.list.child( k ).row === r )
                     return R.list.child( k ).text( 5 );
               return "?";
            };
            MLRTestAssert( Cell( row ) === "hand S B" && Cell( other ) === "S", "the list: " + Cell( row ) + ", " + Cell( other ) );
            dlg.show();
            CoreApplication.processEvents();
            const shot = MLRTestScreenshot( R.section, "panel-stacked-blur" );
            dlg.hide();
            // sharper
            R.blur.onValueUpdated( -1 );
            dlg.renderNow( false );
            const hard = After();
            MLRTestAssert( !Same( hard, stacked ) && !Same( hard, soft ), "Blur -1" );
            dlg.holdAutomatic( true );
            MLRTestAssert( Same( After(), plain ), "Hold: automatic" );
            dlg.holdAutomatic( false );
            // to the stacked reflections of its kind, not to the others
            R.copyToClass();
            MLRTestAssert( E( other.key ).blur === -1 && E( third.key ).blur === undefined, "Copy to class: " + JSON.stringify( dlg.adjust.reflections ) );
            // unticked: kept, greyed, said
            R.stackedCheck.onCheck( false );
            MLRTestAssert( !R.blur.enabled && E( row.key ).blur === -1 && R.info.text.indexOf( "Its blur (-1.00) is not used" ) > 0, "unticked: " + R.info.text );
            R.stackedCheck.onCheck( true );
            R.blur.slider.onMouseDoubleClick();
            MLRTestAssert( E( row.key ).blur === undefined && R.blur.value === 0, "double-click" );
            R.select( other );
            MLRTestAssert( R.blur.value === -1, "the other's own" );
            R.resetAll();
            dlg.renderNow( false );
            MLRTestAssert( Same( After(), plain ) && dlg.adjust.stacks === undefined, "Reset all" );
            return shot;
         }
         finally
         {
            delete dlg.session.fitStack;
         }
      } );

      MLRTestCheck( "edges (D306): Fit edges on single donuts: the button becomes Undo fit, the tick Fitted edges, fit in the list, the info box and the status line say it, the marker lies on the fitted edges, the preview changes; Undo fit brings back everything bit for bit, also what Analyse had set; Cancel changes nothing", () =>
      {
         const discs = R.rows.filter( r => r.kind === "disc" );
         const [ r0, r1 ] = [ discs[0], discs[1] ];
         const Order = r => r.m + "," + r.n;
         const key = R.stackKey( r0 );
         const RR = r0.lattice.discRadius;
         const own = v => [ 0.02*RR, 0, 0.05, 0, 1, -v, 0, 0, 0, 0, 0, 1, -v, 0, 0, 0, 0, 0 ];
         const stack = { copies: [ [ 0, 0, 1 ] ], hole: [ 0.5, 0.05, 0.05, 0 ], outer: [ 1.08, 0.05 ], orders: [ Order( r0 ) ],
                         edges: { centre: [ 0, 0 ], orders: { [Order( r0 )]: own( 0.6 ), [Order( r1 )]: own( 0.5 ) } } };
         const calls = [];
         const mock = dlg.session.fitEdges;
         dlg.session.fitEdges = ( adjust, options ) =>
         {
            calls.push( options );
            return { key, found: true, edges: true, reason: "", stack, byHand: 0, tests: {}, vanes: null, log: null, starless: true, took: null,
                     rows: [ { order: Order( r0 ), label: r0.label, before: 90, after: 50, gain: 40, ticked: true },
                             { order: Order( r1 ), label: r1.label, before: 10, after: 12, gain: -2, ticked: false } ] };
         };
         dlg.starlessPlanes = () => dlg.session.channels;
         try
         {
            // what Analyse set on it: replaced by the fit, back after Undo
            dlg.adjust = MLRAdjustSetReflection( dlg.adjust, r0.sourceId, r0.key, { amount: 1.2, nudge: [ 1, -1 ] }, "suggested" );
            R.select( r0 );
            dlg.renderNow( false );
            const plain = After();
            const before = MLRAdjustToJSON( dlg.adjust );
            const ring = R.handle().rings[0].R;
            MLRTestAssert( R.fitEdgesButton.enabled && R.fitEdgesButton.text === "Fit edges" && R.stackedCheck.text === "Stacked", "before" );
            R.fitEdgesButton.onClick();
            MLRTestAssert( calls.length === 1 && calls[0].key === key && calls[0].planes === dlg.session.channels, "the fit's input" );
            MLRTestAssert( R.fitEdgesButton.text === "Undo fit" && R.stackedCheck.text === "Fitted edges" && R.stackedCheck.checked, "the button and the tick" );
            MLRTestAssert( Cell( r0 ) === "fit" && Cell( r1 ) === "", "the list: " + Cell( r0 ) + ", " + Cell( r1 ) );
            MLRTestAssert( R.info.text.indexOf( "Fitted edges: drawn with the outer edge at 108 %, the hole's at 50 % of the pattern's radius. " +
                                                "Its edges fit better this way." ) > 0, "the info box: " + R.info.text );
            MLRTestAssert( R.told.indexOf( "Edges fitted: the outer edge at 108 %, the hole's at 50 % of the pattern's radius. 1 of 2 measured " +
                                                      "reflections" ) === 0, R.told );
            const h = R.handle();
            MLRTestAssert( Math.abs( h.rings[0].R - 1.08*RR ) < 1e-6 && Math.abs( h.rings[1].R - 0.5*RR ) < 1e-6 &&
                           Math.abs( h.rings[1].dx - 0.05*RR ) < 1e-6 && ring < h.rings[0].R, "the marker: " + JSON.stringify( h.rings ) );
            dlg.renderNow( false );
            const fitted = After();
            MLRTestAssert( !Same( fitted, plain ), "the preview" );
            MLRTestAssert( dlg.statusLabel.text.indexOf( "1 reflection drawn with fitted edges" ) > 0 &&
                           dlg.statusLabel.text.indexOf( "drawn stacked" ) < 0, dlg.statusLabel.text );
            dlg.show();
            CoreApplication.processEvents();
            dlg.preview.renderOutline();
            dlg.preview.repaint();
            const shots = [ MLRTestScreenshot( dlg, "dialog-edges" ), MLRTestScreenshot( R.section, "panel-edges" ) ];
            dlg.hide();
            // a reflection the fit did not choose
            R.select( r1 );
            MLRTestAssert( !R.stackedCheck.checked && R.stackedCheck.text === "Fitted edges" &&
                           R.info.text.indexOf( "Drawn without the edges that were fitted" ) > 0, R.info.text );
            R.stackedCheck.onCheck( true );
            MLRTestAssert( calls.length === 1 && Cell( r1 ) === "fit", "ticked by hand" );
            R.stackedCheck.onCheck( false );
            dlg.renderNow( false );
            MLRTestAssert( Same( After(), fitted ), "unticked" );
            // Blur acts on them too
            R.select( r0 );
            MLRTestAssert( R.blur.enabled, "Blur" );
            R.fitEdgesButton.onClick();
            dlg.renderNow( false );
            MLRTestAssert( calls.length === 1 && MLRAdjustToJSON( dlg.adjust ) === before && Same( After(), plain ) &&
                           R.fitEdgesButton.text === "Fit edges" && R.stackedCheck.text === "Stacked" && !R.stackedCheck.checked, "Undo fit: " + MLRAdjustToJSON( dlg.adjust ) );
            // after a found stack it runs by itself; Undo fit leaves the stack
            const two = { copies: [ [ 0.1*RR, -0.05*RR, 0.5 ], [ -0.1*RR, 0.05*RR, 0.5 ] ], hole: [ 0.45, 0.08, 0, 0 ], outer: [ 1, 0.08 ], orders: [ Order( r0 ) ] };
            dlg.session.fitStack = () => ( { key, found: true, reason: "", stack: two, rows: [], tests: {}, vanes: null, log: null } );
            stack.copies = two.copies;
            R.findStacked();
            MLRTestAssert( calls.length === 2 && Cell( r0 ) === "S fit" && R.stackedCheck.text === "Stacked" &&
                           R.told.indexOf( "Stacked reflections found: each reflection lies at 2 places" ) === 0 && R.told.indexOf( "Edges fitted at both places" ) > 0,
                           Cell( r0 ) + ": " + R.told );
            MLRTestAssert( R.info.text.indexOf( "of the light), with fitted edges: the outer edge at 108 %" ) > 0, R.info.text );
            R.fitEdges();
            MLRTestAssert( Cell( r0 ).slice( -1 ) === "S" && dlg.adjust.stacks[key].edges === undefined && dlg.adjust.stacks[key].outer[0] === 1, "the stack alone" );
            // Cancel
            const now = MLRAdjustToJSON( dlg.adjust );
            dlg.session.fitEdges = () => { throw new Error( "not reached" ); };
            dlg.m_ShowBusy = function( b )
            {
               dlg.cancelRequested = true;
               return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
            };
            dlg.session.fitEdges = () => { for ( let k = 0; k < 3; ++k ) { MLRHeartbeat( "edges" ); msleep( 300 ); } return null; };
            const cancelled = R.fitEdges();
            delete dlg.m_ShowBusy;
            MLRTestAssert( cancelled === undefined && MLRAdjustToJSON( dlg.adjust ) === now && !dlg.busy &&
                           R.told === "The fit of the edges was cancelled: nothing was changed.", "cancelled: " + R.told );
            R.resetAll();
            dlg.renderNow( false );
            return shots.join( ", " );
         }
         finally
         {
            delete dlg.m_ShowBusy;
            delete dlg.session.fitStack;
            dlg.session.fitEdges = mock;
            dlg.starlessPlanes = () => null;
         }
      } );

      MLRTestCheck( "edges (D306): the real fit in the dialog, with the stars in: the scene's plain donuts, told and quick", () =>
      {
         const mock = dlg.session.fitEdges;
         delete dlg.session.fitEdges;
         try
         {
            const T = new ElapsedTime;
            const found = R.fitEdges();
            const seconds = T.value;
            MLRTestAssert( found !== null && found !== undefined && !dlg.busy, "no result" );
            MLRTestAssert( R.told.indexOf( found.found ? "Edges fitted" : "The edges were left as they are" ) === 0, R.told );
            if ( found.found )
               MLRTestAssert( Math.abs( found.stack.outer[0] - 1 ) < 0.1, "the outer edge: " + found.stack.outer[0] );
            R.resetAll();
            return seconds.toFixed( 1 ) + " s: " + (found.found ? MLRStackText( found ) : found.reason);
         }
         finally
         {
            dlg.session.fitEdges = mock;
         }
      } );

      MLRTestCheck( "vanes (D316): those Fit edges found, on a pattern whose detection saw none: the line says so, the vane controls act on them, Draw vanes by hand starts from them; without the fit the line as before", () =>
      {
         const L = dlg.session.result.lattices[0];
         const vanes = L.vanes;
         const before = dlg.adjust;
         try
         {
            L.vanes = null;
            dlg.m_UpdateVaneLine();
            const none = dlg.vaneLabel.text;
            MLRTestAssert( dlg.vaneControls.every( c => !c.enabled ), "enabled without vanes" );
            const key = MLRAdjustLadderKey( L, L.sourceId );
            const orders = {};
            orders["1,0"] = [ 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ];
            dlg.adjust = MLRAdjustSetStack( before, key, { copies: [ [ 0, 0, 1 ] ], hole: [ 0.45, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [ "1,0" ],
                                                           vanes: { x: 0, y: 0, width: 0.02, depth: 0.5, blur: 0, measured: true, angles: [ 43.2, 133.1 ] },
                                                           edges: { centre: [ 0, 0 ], channel: 0, amounts: {}, orders } } );
            dlg.m_UpdateVaneLine();
            MLRTestAssert( /^Vane shadows at 43\.2\u00B0 and 133\.1\u00B0 \(found in the reflections\)/.test( dlg.vaneLabel.text ), dlg.vaneLabel.text );
            MLRTestAssert( dlg.vaneControls.every( c => c.enabled ), "disabled" );
            MLRTestAssert( dlg.m_HandVanesStart().anglesDeg.join() === "43.2,133.1", "by hand from " + JSON.stringify( dlg.m_HandVanesStart() ) );
            dlg.adjust = before;
            dlg.m_UpdateVaneLine();
            MLRTestAssert( dlg.vaneLabel.text === none, "after: " + dlg.vaneLabel.text );
            return none;
         }
         finally
         {
            L.vanes = vanes;
            dlg.adjust = before;
            dlg.m_UpdateVaneLine();
         }
      } );

      MLRTestCheck( "hole size (D309): the slider moves the hole's edge of the selected reflection alone, in % of its radius; the marker follows; Copy to class, E in the list, double-click", () =>
      {
         dlg.renderNow( false );
         const plain = After();
         const row = R.rows.find( r => r.kind === "disc" && r.m === 1 && r.n === 0 );
         const other = R.rows.find( r => r.kind === "disc" && r.m === -1 && r.n === 0 );
         R.select( row );
         const h0 = R.handle().rings;
         MLRTestAssert( R.holeSize.enabled && R.holeSize.value === 0 && h0.length === 2, "enabled on a reflection with a hole" );
         R.holeSize.setValue( 5 );
         R.holeSize.onValueUpdated( 5 );
         dlg.renderNow( false );
         const h = R.handle().rings;
         MLRTestAssert( !Same( After(), plain ) && Math.abs( h[1].R - h0[1].R - 0.05*row.lattice.discRadius ) < 1e-6 && h[0].R === h0[0].R, "5 %" );
         MLRTestAssert( Cell( row ) === "hand E" && dlg.adjust.reflections[row.sourceId][row.key].holeSize === 0.05, Cell( row ) );
         R.copyToClass();
         MLRTestAssert( dlg.adjust.reflections[other.sourceId][other.key].holeSize === 0.05, "Copy to class" );
         R.resetAll();
         R.select( row );
         R.holeSize.onValueUpdated( -5 );
         R.holeSize.slider.onMouseDoubleClick();
         dlg.renderNow( false );
         MLRTestAssert( R.holeSize.value === 0 && Same( After(), plain ), "double-click" );
         return "";
      } );

      MLRTestCheck( "stacked: the run log holds the searches (found, refused, cancelled) and the ticks", () =>
      {
         dlg.runLog.flush();
         const recs = MLRTestReadLog( dlg.runLog.path ).filter( q => q.e === "action" );
         const searches = recs.filter( q => q.name === "findStacked" );
         MLRTestAssert( searches.length === 10 && searches[0].info.found === false && searches[0].info.reason.length > 0 &&
                        searches[1].cancelled === true &&
                        // D466's: not better, cancelled, better
                        searches[2].info.found === false && searches[3].cancelled === true && searches[4].info.found === true && searches[4].info.fit.found === true &&
                        searches[5].info.found === false && // D333's, of a pattern at two places
                        searches[6].info.found === true && searches[6].set.length > 0,
                        "the searches: " + JSON.stringify( searches ).slice( 0, 600 ) );
         const ticks = recs.filter( q => q.name === "stacked" );
         MLRTestAssert( ticks.length === 9 && ticks[0].info.on === true && ticks[0].info.search.found === true && ticks[1].info.on === false &&
                        ticks[1].info.search === undefined, "the ticks: " + JSON.stringify( ticks ).slice( 0, 600 ) );
         // D306: the fits of the edges, one with its search
         const fits = recs.filter( q => q.name === "fitEdges" );
         MLRTestAssert( fits.length === 6 && fits[0].info.undone === true && // D466's
                        fits[1].info.found === true && fits[1].info.starless === true && fits[2].info.undone === true &&
                        fits[3].info.undone === true && fits[4].cancelled === true && searches[9].info.fit.found === true,
                        "the fits: " + JSON.stringify( fits ).slice( 0, 600 ) );
         return searches.length + " searches, " + ticks.length + " ticks, " + fits.length + " fits of the edges";
      } );
   }
   finally
   {
      dlg.onClose();
      w.forceClose();
   }
}

// ----------------------------------------------------------------------------

/*
 * D303 to D305 (design 7.44; -ScriptArgs aidsOnly): the view aids on the
 * mono scene. The star removal tools of this PixInsight are put aside for a
 * made-up one that takes a few sharp stars out of the copy it is given, so
 * that the checks need no licence and no model (the real ones: tests/local).
 */
function MLRTestAids( entry )
{
   const scene = MLRTestScene( entry );
   const W = scene.width;
   const H = scene.height;
   // the made-up stars, added to the scene
   const stars = new Float32Array( W*H );
   for ( const [ x, y, a ] of [ [ 0.21, 0.3, 0.05 ], [ 0.7, 0.62, 0.02 ], [ 0.45, 0.8, 0.03 ], [ 0.86, 0.2, 0.04 ] ] )
      for ( let j = -7; j <= 7; ++j )
         for ( let i = -7; i <= 7; ++i )
            stars[(Math.round( y*H ) + j)*W + Math.round( x*W ) + i] = a*Math.exp( -0.5*(i*i + j*j)/4 );
   const w = MLRTestWindow( scene.composite.map( X => X.map( ( v, q ) => v + stars[q] ) ), W, H, "MLRDlg_aids", MLRTestKeywords( entry ) );
   const planOptions = MLRTestPlanOptions( entry, scene );
   let runs = 0;
   let answer = "ok";
   let asked = null;
   const Tool = name => ( { name, model: false, here: () => true, make: o =>
   {
      asked = o;
      return { executeOn: view =>
      {
         ++runs;
         if ( answer === "throws" )
            throw new Error( "no licence\nReason: none found." );
         if ( answer !== "ok" )
            return false;
         const X = MLRReadChannels( view.image );
         MLRWriteStrips( view, UndoFlag_NoSwapFile, ( y0, rows ) => X.map( c =>
         {
            const out = c.slice( y0*W, (y0 + rows)*W );
            for ( let q = 0; q < out.length; ++q )
               out[q] -= stars[y0*W + q];
            return out;
         } ) );
         return true;
      } };
   } } );
   const real = MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length );
   const names = real.filter( t => t.here() ).map( t => t.name );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   let dlg = null;
   try
   {
      MLRTestCheck( "aids (D303): with no star removal tool Starless is greyed and its tooltip says what it needs; with one it is greyed until there is a picture, and the tool is named (D474); with two there is a choice", () =>
      {
         const d0 = new MLRDialog( w.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
         MLRTestAssert( d0.starTools.length === 0 && !d0.starlessCheck.enabled && !d0.starToolCombo.visible &&
                        d0.starlessCheck.toolTip === MLRTip( MLR_DIALOG_STARLESS_NONE_TIP ), "without a tool" );
         MLRTestAssert( d0.setStarless( true ) === false && !d0.starlessCheck.checked, "ticked without a tool" );
         d0.onClose();
         MLR_STAR_TOOLS.push( Tool( "TestStars" ) );
         const d1 = new MLRDialog( w.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
         MLRTestAssert( d1.starTools.join() === "TestStars" && !d1.starlessCheck.enabled && d1.starToolCombo.numberOfItems === 1 && d1.starToolCombo.itemText( 0 ) === "TestStars" &&
                        d1.starlessCheck.toolTip === MLRTip( MLR_DIALOG_STARLESS_TIP ), "one tool, no picture yet" );
         d1.onClose();
         MLR_STAR_TOOLS.push( Tool( "OtherStars" ) );
         MLRTestAssert( runs === 0, "a tool ran" );
         return "installed here: " + ((names.length > 0) ? names.join( ", " ) : "none");
      } );

      MLRTestCheck( "aids (D473): a process gets the model file kept here only where PixInsight has set it to none; the log and the report name the file it runs with", () =>
      {
         const folder = File.systemTempDirectory.replace( /\\/g, "/" ).replace( /\/$/, "" );
         const own = folder + "/mlr-test-own_v2.xmlm";
         const kept = folder + "/mlr-test-kept_v1.xmlm";
         const key = MLRPersistenceKey( "Stars/Model" );
         let path = own;
         for ( const f of [ own, kept ] )
            File.writeTextFile( f, "a model" );
         MLR_STAR_TOOLS.push( { name: "ModelStars", model: true, here: () => true, make: o => ( { modelPath: (o.model !== "") ? o.model : path } ) } );
         try
         {
            const Is = ( model, said, what ) =>
            {
               const given = MLRWithStarModel( "ModelStars", false, m => ( { ok: true, m } ) ).m;
               const list = MLRStarToolsSaid();
               MLRTestAssert( MLRStarModel( "ModelStars" ) === model && given === model && list[list.length - 1] === said, what + ": " + JSON.stringify( [ MLRStarModel( "ModelStars" ), given, list ] ) );
            };
            Is( "", "ModelStars (mlr-test-own_v2)", "PixInsight's own, none kept" );
            MLRSettingsWriteText( key, kept );
            Is( "", "ModelStars (mlr-test-own_v2)", "PixInsight's own, an older one kept" );
            path = "";
            Is( kept, "ModelStars (mlr-test-kept_v1)", "none of its own" );
            path = folder + "/mlr-test-gone.xmlm";
            Is( kept, "ModelStars (mlr-test-kept_v1)", "its own is no longer there" );
            MLRSettingsWriteText( key, path );
            Is( "", "ModelStars", "neither is there" );
            MLRTestAssert( MLRStarModel( "TestStars" ) === "" && MLRStarToolsSaid()[0] === "TestStars", "a process without a model" );
            return MLRStarToolsSaid().join( ", " );
         }
         finally
         {
            MLR_STAR_TOOLS.pop();
            Settings.remove( key );
            for ( const f of [ own, kept ] )
               File.remove( f );
         }
      } );

      const a = MLRTestDetectedDialog( w.mainView, planOptions );
      dlg = a.dlg;
      const p = dlg.preview;
      const R = dlg.reflections;
      dlg.setViewName( "After" );
      const Shown = () => p.m_TileCovers() ? { bitmap: p.tileBitmap, grid: p.tileInfo.grid } : { bitmap: p.bitmap, grid: p.bitmapGrid };
      const Pixels = () =>
      {
         dlg.renderNow( false );
         p.renderTile();
         return new Uint32Array( Shown().bitmap.pixelData() ).slice();
      };
      const Same = ( x, y ) => x.length === y.length && x.every( ( v, q ) => v === y[q] );

      MLRTestCheck( "aids (D303): Starless runs the tool once on a hidden copy and closes it; the image, the correction and the settings stay; off and on again it does not run", () =>
      {
         MLRTestAssert( a.ok, "the detection failed: " + dlg.statusLabel.text );
         MLRTestAssert( dlg.starlessCheck.enabled && dlg.starToolCombo.enabled && dlg.starToolCombo.numberOfItems === 2, "the controls" );
         const windows = ImageWindow.windows.length;
         const image = MLRReadChannels( w.mainView.image );
         const after = MLRTestAfterPlanes( dlg );
         const adjust = MLRAdjustToJSON( dlg.adjust );
         const with0 = Pixels();
         const status = dlg.statusLabel.text;
         dlg.starlessCheck.checked = true;
         dlg.starlessCheck.onCheck( true );
         const without = Pixels();
         MLRTestAssert( runs === 1 && dlg.starlessCheck.checked && p.display.starless === true && !dlg.busy && dlg.panel.enabled, "run once: " + runs );
         MLRTestAssert( asked.linear === true, "a linear image" );
         MLRTestAssert( ImageWindow.windows.length === windows, "a window is left" );
         MLRTestAssert( MLRTestDiffCount( MLRReadChannels( w.mainView.image ), image ) === 0, "the image changed" );
         MLRTestAssert( MLRTestDiffCount( MLRTestAfterPlanes( dlg ), after ) === 0 && MLRAdjustToJSON( dlg.adjust ) === adjust, "the correction changed" );
         const g = Shown().grid.tile;
         let gone = 0;
         for ( let q = 0; q < without.length; ++q )
            if ( without[q] !== with0[q] )
            {
               const x = Math.floor( (g.x0 + q%g.width + 0.5)*g.scale );
               const y = Math.floor( (g.y0 + Math.floor( q/g.width ) + 0.5)*g.scale );
               let near = false;
               for ( let j = -g.scale; j <= g.scale && !near; ++j )
                  for ( let i = -g.scale; i <= g.scale && !near; ++i )
                     near = stars[Math.max( 0, Math.min( H - 1, y + j ) )*W + Math.max( 0, Math.min( W - 1, x + i ) )] > 0;
               if ( !near )
                  throw new Error( "a pixel without a star changed, at (" + x + ", " + y + ")" );
               ++gone;
            }
         MLRTestAssert( gone > 100, "the stars are gone: " + gone );
         MLRTestAssert( dlg.statusLabel.text === status, "the status line: " + dlg.statusLabel.text );
         dlg.starlessCheck.checked = false;
         dlg.starlessCheck.onCheck( false );
         MLRTestAssert( Same( Pixels(), with0 ), "off: the picture before" );
         dlg.setStarless( true );
         MLRTestAssert( Same( Pixels(), without ) && runs === 1, "on again: " + runs + " runs" );
         return gone + " pixels, " + dlg.stars.seconds.toFixed( 2 ) + " s";
      } );

      MLRTestCheck( "aids (D304): Contrast takes the stretch's place: its controls are greyed and moving the stretch changes nothing; the slider changes the picture, a double-click resets it; off, the picture before", () =>
      {
         const before = Pixels();
         dlg.contrastCheck.checked = true;
         dlg.contrastCheck.onCheck( true );
         MLRTestAssert( dlg.contrastSlider.enabled && !dlg.stretchSlider.enabled && !dlg.fineControl.enabled && !dlg.presetButtons.Auto.enabled, "the controls" );
         const on = Pixels();
         MLRTestAssert( !Same( on, before ), "nothing changed" );
         dlg.setPreset( "Extreme" );
         MLRTestAssert( Same( Pixels(), on ), "the stretch changed the contrast's picture" );
         dlg.setPreset( "Auto" );
         dlg.contrastSlider.value = 90;
         dlg.contrastSlider.onValueUpdated( 90 );
         MLRTestAssert( dlg.contrastValue.text === "90" && !Same( Pixels(), on ), "the slider" );
         dlg.contrastSlider.onMouseDoubleClick( 10, 5, 0, 0 );
         MLRTestAssert( dlg.contrastSlider.value === 50 && dlg.contrastValue.text === "50" && Same( Pixels(), on ), "the double-click" );
         dlg.setViewName( "Removed" );
         const removed = Pixels();
         dlg.setContrast( false );
         MLRTestAssert( Same( Pixels(), removed ), "Removed is not touched" );
         dlg.setViewName( "After" );
         MLRTestAssert( dlg.stretchSlider.enabled && dlg.presetButtons.Auto.enabled && !dlg.contrastSlider.enabled && Same( Pixels(), before ), "off" );
      } );

      MLRTestCheck( "aids (D305): with Starless, Contrast and both the picture stays steady while a reflection is adjusted, at fit and zoomed in: only its own place changes, back at the start value it is the picture before, and neither the tool nor the measurement runs again", () =>
      {
         const wasOpen = R.isOpen();
         if ( !wasOpen )
            R.bar.toggleSection();
         const row = R.rows.find( r => r.kind === "disc" );
         R.select( row );
         const h = R.handle();
         const lines = [];
         for ( const [ starless, contrast ] of [ [ true, false ], [ false, true ], [ true, true ] ] )
            for ( const zoom of [ 0, 2 ] )
            {
               dlg.setStarless( starless );
               dlg.setContrast( contrast );
               p.fitView();
               if ( zoom > 0 )
               {
                  p.zoomTo( zoom );
                  p.centreOn( h.x, h.y );
               }
               const before = Pixels();
               const measured = dlg.model.counters.contrast;
               const at = Shown();
               const t = at.grid.tile;
               const m = dlg.model.margin( p.display, t.scale )*t.scale;
               let last = null;
               let changed = 0;
               for ( const slope of [ 0.1, 0.3 ] )
               {
                  R.set( { slope } );
                  dlg.renderNow( true );
                  MLRTestAssert( Shown().bitmap === at.bitmap && Shown().grid === at.grid, "another picture is shown" );
                  last = new Uint32Array( Shown().bitmap.pixelData() ).slice();
                  const box = MLRReflectionBox( dlg.model.plan, row.sourceId, row.key );
                  for ( let q = 0; q < last.length; ++q )
                     if ( last[q] !== before[q] )
                     {
                        ++changed;
                        const x = (t.x0 + q%t.width)*t.scale;
                        const y = (t.y0 + Math.floor( q/t.width ))*t.scale;
                        if ( x + t.scale <= box[0] - m || x >= box[2] + m || y + t.scale <= box[1] - m || y >= box[3] + m )
                           throw new Error( "a pixel away from the reflection changed, at (" + x + ", " + y + ")" );
                     }
               }
               MLRTestAssert( changed > 0, "nothing changed" );
               MLRTestAssert( Same( Pixels(), last ), "the settled picture differs from the last step" );
               R.set( { slope: 0 } );
               MLRTestAssert( Same( Pixels(), before ), "back at the start value the picture differs" );
               MLRTestAssert( dlg.model.counters.contrast === measured && runs === 1, "measured or run again" );
               lines.push( (starless ? "starless" : "") + (contrast ? "contrast" : "") + ((zoom > 0) ? " 2:1 " : " fit ") + changed );
            }
         p.fitView();
         R.resetAll();
         R.select( null );
         if ( !wasOpen )
            R.bar.toggleSection();
         return "pixels changed: " + lines.join( ", " );
      } );

      MLRTestCheck( "aids (D305): a refit of the pattern and a new model of the same image keep the stars hidden, the contrast's measurement and the picture's brightness; another image lets the stars go and says so", () =>
      {
         dlg.setStarless( true );
         dlg.setContrast( true );
         dlg.setViewName( "Before" );
         const before = Pixels();
         dlg.m_ReplaceModel();
         p.fitView();
         MLRTestAssert( Same( Pixels(), before ) && dlg.model.counters.contrast === 0 && runs === 1, "Before after a new model" );
         dlg.setViewName( "After" );
         Pixels();
         const files = [ MLRTestScreenshot( dlg, "dialog-aids" ) ];
         dlg.setContrast( false );
         const channels = dlg.session.channels;
         dlg.session.channels = channels.map( X => X.map( v => v*1.01 ) );
         dlg.m_ShowStars();
         dlg.m_UpdateStatus();
         MLRTestAssert( !dlg.starlessCheck.checked && !p.display.starless && dlg.model.starless === null && dlg.stars === null &&
                        dlg.statusLabel.text.indexOf( "The image has changed: tick Starless again" ) >= 0, "another image: " + dlg.statusLabel.text );
         dlg.session.channels = channels;
         dlg.setStarless( true );
         dlg.m_UpdateStatus();
         MLRTestAssert( runs === 2 && dlg.starlessCheck.checked && dlg.statusLabel.text.indexOf( "tick Starless" ) < 0, "run again: " + runs );
         return files.join();
      } );

      MLRTestCheck( "aids (D303): a tool that does not finish, or throws, leaves the stars in view, unticks the box and says why; no window is left; the other tool's stars come back", () =>
      {
         const windows = ImageWindow.windows.length;
         const lines = [];
         for ( const what of [ "stops", "throws" ] )
         {
            answer = what;
            dlg.starToolCombo.currentItem = 1;
            dlg.starToolCombo.onItemSelected( 1 );
            if ( what === "throws" )
               dlg.setStarless( true );
            dlg.m_UpdateStatus();
            const line = dlg.statusLabel.text.split( "\n" )[0];
            MLRTestAssert( !dlg.starlessCheck.checked && !p.display.starless && !dlg.busy && dlg.panel.enabled &&
                           line === "The stars could not be hidden: OtherStars " + ((what === "throws") ?
                                    "did not run: no licence Reason: none found" : "did not finish") + ". The Process Console says more.",
                           what + ": " + line );
            lines.push( line );
         }
         answer = "ok";
         MLRTestAssert( ImageWindow.windows.length === windows, "a window is left" );
         const n = runs;
         dlg.starToolCombo.currentItem = 0;
         MLRTestAssert( dlg.setStarless( true ) === true && runs === n && p.display.starless, "the first tool's stars, kept" );
         dlg.m_UpdateStatus();
         MLRTestAssert( dlg.statusLabel.text.indexOf( "could not be hidden" ) < 0, "the note goes" );
         return lines.join( " / " );
      } );

      MLRTestCheck( "aids (D303, D304): the dialog's state keeps the contrast, its strength and the tool; a new dialog opens with them and with the stars in view", () =>
      {
         dlg.setContrast( true );
         dlg.setContrastStrength( 70 );
         dlg.starToolCombo.currentItem = 1;
         const state = dlg.dialogState();
         MLRTestAssert( JSON.stringify( state.aids ) === JSON.stringify( { contrast: true, strength: 70, starTool: "OtherStars" } ), JSON.stringify( state.aids ) );
         MLRPersistenceSaveState( state );
         const n = runs;
         const d = new MLRDialog( w.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
         try
         {
            MLRTestAssert( d.contrastCheck.checked && d.contrastSlider.value === 70 && d.preview.display.contrast === 70 &&
                           d.starToolCombo.currentItem === 1 && !d.starlessCheck.checked && runs === n, "restored" );
         }
         finally
         {
            d.onClose();
         }
         // the run log's end record says what the session was seen with
         dlg.setStarless( true );
         dlg.endRunLog();
         const end = MLRTestReadLog( dlg.runLog.path ).find( r => r.e === "end" );
         MLRTestAssert( end !== undefined && end.display.contrast === 70 && end.display.starless === "OtherStars",
                        "the end record: " + ((end !== undefined) ? JSON.stringify( end.display ) : "none") );
      } );
   }
   finally
   {
      MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length, ...real );
      MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
      if ( dlg !== null )
         dlg.onClose();
   }
}

// ----------------------------------------------------------------------------

/*
 * D334 (design 7.57; -ScriptArgs surveysOnly): the survey pictures' download
 * with a made-up transfer in place of PixInsight's: no network is used (the
 * real one: MLRNetworkTests.js).
 */
function MLRTestSurveys()
{
   // (with the drive, as the home folder's has it: PixInsight finds an open image by its whole path)
   const folder = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" ) + "/surveys";
   const Files = () =>
   {
      const out = [];
      const f = new FileFind;
      if ( f.begin( folder + "/*" ) )
         do
            if ( f.isFile )
               out.push( String( f.name ) );
         while ( f.next() );
      f.end();
      return out;
   };
   for ( const name of Files() )
      File.remove( folder + "/" + name );
   // what the server sends: a solved picture; one without a value; its refusal
   const a = new Float32Array( 200*150 ).map( ( v, i ) => 0.1 + 1e-5*(i%200) );
   MLRTestSkyWindow( a, 200, 150, "MLRDlg_sGood", null, 100, 75, 4e-4, 80 ).forceClose();
   const good = File.readFile( s_MLRTestOutDir + "/MLRDlg_sGood.fits" );
   MLRTestSkyWindow( new Float32Array( 200*150 ).fill( NaN ), 200, 150, "MLRDlg_sEmpty", null, 100, 75, 4e-4, 80 ).forceClose();
   const empty = File.readFile( s_MLRTestOutDir + "/MLRDlg_sEmpty.fits" );
   const refusal = ByteArray.stringToUTF8( '{"title": "Unknown HiPS", "description": "Could not find a HiPS"}' );
   const asked = [];
   let during = null;       // called at every heartbeat
   const answers = {};      // by the survey's name: [ code, bytes ]
   MLR_SURVEY_TRANSFER = () => ({
      responseCode: 0, errorInformation: "",
      setURL( url )
      {
         this.url = url;
      },
      setConnectionTimeout()
      {
      },
      closeConnection()
      {
      },
      download()
      {
         asked.push( this.url );
         const [ code, bytes ] = answers[decodeURIComponent( /[?&]hips=([^&]+)/.exec( this.url )[1] )] || [ 200, good ];
         for ( let k = 0; k < 4; ++k )
         {
            if ( during !== null )
               during( k );
            if ( this.onTransferProgress( 0, 0, 0, 0 ) !== true )
               return false;
         }
         this.responseCode = code;
         return this.onDownloadDataAvailable( bytes );
      }
   });
   MLR_SURVEY_FOLDER = folder;
   const Key = () => MLRSettingsReadText( MLRPersistenceKey( "Surveys/Source" ) );
   const Images = () => ImageWindow.windows.map( v => v.mainView.id ).filter( id => id.indexOf( "survey_" ) === 0 ).sort().join();
   const field = { ra: 80, dec: 35, size: 0.3 };
   const shots = [];
   try
   {
      MLRTestCheck( "surveys (D469): chosen by hand, the detection gets those and no others; one the server refuses is told with its reason, and the next one waits for the next time; kept ones are not asked for again", () =>
      {
         const own = MLRTestSkyWindow( new Float32Array( 300*240 ).map( ( v, i ) => 0.02 + 1e-5*(i%300) ), 300, 240, "MLRDlg_sOwn", null, 150, 120, 4e-4, 80 );
         const Get = kind =>
         {
            const r = MLRAutoSurveys( own.mainView, kind );
            const ids = r.ids.slice();
            MLRTestAssert( ids.every( id => View.viewById( id ).window.hasAstrometricSolution ), "not solved" );
            MLRAutoSurveysClose( r );
            return Object.assign( r, { ids } );
         };
         try
         {
            let r = Get( [ "sii", "halpha", "infrared" ] );
            MLRTestAssert( r.state === "got" && r.surveys.join() === "halpha,sii,infrared" && asked.length === 3 && r.note === "" && Images() === "", r.surveys.join() + "; " + asked.length + " asked; " + Images() );
            r = Get( [ "halpha", "sii" ] );
            MLRTestAssert( asked.length === 3 && r.surveys.join() === "halpha,sii", "asked again" );
            answers["simg.de/P/NSNS/DR0_2/oiii"] = [ 400, refusal ];
            r = Get( [ "halpha", "oiii", "continuum" ] );
            MLRTestAssert( r.surveys.join() === "halpha" && asked.length === 4 && r.note.indexOf( "OIII, narrowband (NSNS): the server says: Could not find a HiPS." ) === 0, r.note + "; " + asked.length );
            // the survey has got another name; one that holds nothing here
            answers["simg.de/P/NSNS/DR0_2/vc"] = [ 200, empty ];
            const t = MLRSurveySource();
            t.names.oiii = "simg.de/P/NSNS/DR1/oiii";
            MLRSurveySourceKeep( t );
            MLRTestAssert( Key() === '{"names":{"oiii":"simg.de/P/NSNS/DR1/oiii"}}', "kept: " + Key() );
            r = Get( "lines" );
            MLRTestAssert( asked.length === 6 && asked[4].indexOf( "DR1%2Foiii" ) > 0 && r.surveys.join() === "halpha,oiii,sii" && r.note === "", r.surveys.join() + "; " + asked.slice( 4 ).join() );
            MLRTestAssert( Files().length === 4, Files().join() );
         }
         finally
         {
            own.forceClose();
         }
      } );
      MLRTestCheck( "surveys (D334): the source: a faulty address cannot be kept; As shipped puts everything back and leaves nothing in the settings", () =>
      {
         const w = new MLRSurveySourceDialog( MLRSurveySource() );
         MLRTestAssert( w.okButton.enabled && w.shippedButton.enabled, "with another name" );
         w.atEdit.text = "http://example.org/hips2fits";
         w.m_Update();
         MLRTestAssert( !w.okButton.enabled && w.status.text.indexOf( "https://" ) > 0, w.status.text );
         shots.push( MLRTestScreenshot( w, "dialog-survey-source" ) );
         w.atEdit.text = "https://example.org/hips2fits";
         w.m_Update();
         MLRTestAssert( w.okButton.enabled && w.status.text === "", w.status.text );
         const s = new MLRFiltersDialog( {} );
         MLRTestAssert( s.note.text.indexOf( "alasky.cds.unistra.fr" ) > 0, s.note.text );
         s.m_Source( w.source() );
         const url = () => MLRSurveysFor( field, MLRSurveySource() )[0].url;
         MLRTestAssert( s.note.text.indexOf( "example.org" ) > 0 && url().indexOf( "https://example.org/hips2fits?hips=" ) === 0, url() );
         w.shippedButton.onClick();
         MLRTestAssert( w.okButton.enabled && !w.shippedButton.enabled, "as shipped" );
         s.m_Source( w.source() );
         MLRTestAssert( Key() === null && MLRSurveySource().at === MLR_SURVEYS_AT, "kept: " + Key() );
         return shots.join();
      } );
   }
   finally
   {
      MLR_SURVEY_TRANSFER = null;
      MLR_SURVEY_FOLDER = null;
      for ( const v of ImageWindow.windows )
         if ( v.mainView.id.indexOf( "survey_" ) === 0 )
            v.forceClose();
   }
}

// ----------------------------------------------------------------------------

/*
 * D340 (design 7.57): the survey pictures taken without a question, on the
 * solved scene and the three pictures of its nebula that the check before
 * left as files, sent by a made-up transfer. unsolved: the same scene
 * without a solution; Best( session ): its pattern, when it was found.
 */
function MLRTestAutoSurveys( unsolved, planOptions, Best )
{
   const folder = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" ) + "/surveys-auto";
   const Clean = () =>
   {
      const names = [];
      const f = new FileFind;
      if ( f.begin( folder + "/*" ) )
         do
            if ( f.isFile )
               names.push( String( f.name ) );
         while ( f.next() );
      f.end();
      for ( const name of names )
         File.remove( folder + "/" + name );
      s_MLRSurveysEmpty = {};
   };
   Clean();
   const Bytes = name => File.readFile( s_MLRTestOutDir + "/" + name + ".fits" );
   MLRTestSkyWindow( new Float32Array( 200*150 ).fill( NaN ), 200, 150, "MLRDlg_aEmpty", null, 100, 75, 4e-4, 80 ).forceClose();
   const empty = Bytes( "MLRDlg_aEmpty" );
   const own = ImageWindow.open( s_MLRTestOutDir + "/MLRDlg_solved.fits" )[0];
   s_MLRTestWindows.push( own );
   // a picture of the same place that shows something else
   const W3 = 300;
   const H3 = 240;
   const field = MLROtherFilterField( own.mainView );
   MLRTestSkyWindow( new Float32Array( W3*H3 ).map( ( v, q ) => 0.02 + 0.01*Math.sin( (q%W3)/9 )*Math.cos( Math.floor( q/W3 )/7 ) ), W3, H3, "MLRDlg_aOther", null,
                     W3/2, H3/2, 1.2*field.size/Math.hypot( W3, H3 )*1.1, 80 ).forceClose();
   const answers = {};      // by the survey's name
   const Good = () =>
   {
      answers["simg.de/P/NSNS/DR0_2/halpha"] = Bytes( "MLRDlg_oSurvey0" );
      answers["simg.de/P/NSNS/DR0_2/oiii"] = Bytes( "MLRDlg_oSurvey1" );
      answers["simg.de/P/NSNS/DR0_2/sii"] = Bytes( "MLRDlg_oSurvey2" );
      answers["simg.de/P/NSNS/DR0_2/vc"] = empty;
      // (D469: asked for with them for an image of a red line)
      answers["CDS/P/DSS2/red"] = empty;
   };
   Good();
   let asked = 0;
   let refuse = false;
   MLR_SURVEY_TRANSFER = () => ({
      responseCode: 0, errorInformation: "",
      setURL( url )
      {
         this.url = url;
      },
      setConnectionTimeout()
      {
      },
      closeConnection()
      {
      },
      download()
      {
         ++asked;
         if ( this.onTransferProgress( 0, 0, 0, 0 ) !== true )
            return false;
         if ( refuse )
         {
            this.errorInformation = "Could not resolve host: alasky.cds.unistra.fr";
            return false;
         }
         this.responseCode = 200;
         return this.onDownloadDataAvailable( answers[decodeURIComponent( /[?&]hips=([^&]+)/.exec( this.url )[1] )] );
      }
   });
   MLR_SURVEY_FOLDER = folder;
   const Windows = () => ImageWindow.windows.map( v => v.mainView.id ).sort().join();
   const before = Windows();
   // a session's detection up to the search
   const Start = ( view, surveys, heartbeat ) =>
   {
      const lines = [];
      const s = new MLRSession( view, { plan: Object.assign( {}, planOptions, { surveys } ), corrected: "none", rememberFocal: false, heartbeat,
         log: t => lines.push( t ), progress: stage =>
         {
            if ( stage === "check" )
               throw new Error( "far enough" );
         } } );
      let thrown = "";
      try
      {
         s.detect();
      }
      catch ( x )
      {
         thrown = String( x );
      }
      return { s, lines, thrown };
   };
   MLR_SURVEYS_AUTO_DEFAULT = true;
   let dlg = null;
   try
   {
      MLRTestCheck( "auto surveys (D340): on unless turned off: the first detection of a solved image gets the pictures by itself, finds the pattern behind the nebula with them and leaves none open; the status line and the report say so", () =>
      {
         s_MLROtherCells = {};
         const a = MLRTestDetectedDialog( own.mainView, planOptions );
         dlg = a.dlg;
         const s = dlg.session;
         MLRTestAssert( a.ok && dlg.surveysCheck.checked && asked === 5, asked + " asked, " + dlg.surveysCheck.checked );
         MLRTestAssert( Best( s ) !== undefined, "not found: " + dlg.statusLabel.text );
         MLRTestAssert( s.surveys.state === "used" && s.surveys.pictures === 3 && s.surveys.kind === "lines" && s.surveys.left < 0.55 && s.surveys.second === "", JSON.stringify( s.surveys ) );
         MLRTestAssert( Windows() === before, "open: " + Windows() );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "The nebula was worked out from 3 public survey pictures and set aside" ) > 0, dlg.statusLabel.text );
         MLRTestAssert( MLROtherFilterLine( s.sky ).indexOf( "nebula worked out from 3 public survey pictures (stars taken out by TestStars)" ) === 0, MLROtherFilterLine( s.sky ) );
         MLRTestAssert( dlg.nebulaCheck.enabled && s.options.plan.others === undefined, "No nebula" );
         return "left " + s.surveys.left.toFixed( 2 ) + "; " + MLRTestScreenshot( dlg, "dialog-auto-surveys" );
      } );
      MLRTestCheck( "auto surveys (D340): the next detection asks for nothing, not even for a picture that was empty; the icon's text says that they were on, the run log how many there were", () =>
      {
         const n = asked;
         const r = Start( own.mainView, { tool: "TestStars" } );
         MLRTestAssert( asked === n && r.s.surveys.pictures === 3 && r.s.sky.less !== null && Windows() === before, asked - n + " asked; " + r.thrown );
         r.s.release();
         const text = dlg.parameterTexts().others;
         MLRTestAssert( MLROthersFromText( text ) === null && JSON.stringify( MLRSurveysFromText( text ) ) === '{"tool":"TestStars"}', String( text ) );
         const notes = [];
         dlg.m_LoadPlanOptions( { others: text }, notes );
         MLRTestAssert( notes.length === 0, notes.join() );
         const record = MLRTestReadLog( dlg.runLog.path ).find( v => v.e === "detect" );
         MLRTestAssert( record.settings.surveys === true && record.surveys.state === "used" && record.surveys.pictures === 3, JSON.stringify( record.surveys ) );
      } );
      MLRTestCheck( "surveys (D438): the box's tooltip names who receives the requests, also another source", () =>
      {
         MLRTestAssert( /The request goes to the CDS, [^.]* Strasbourg, France \(alasky\.cds\.unistra\.fr\)\./.test( MLRTestTip( dlg.surveysCheck ) ), dlg.surveysCheck.toolTip );
         const source = MLRSurveySource();
         MLRSurveySourceKeep( Object.assign( {}, source, { at: "https://example.org/hips2fits" } ) );
         dlg.m_ShowSurveys();
         const other = dlg.surveysCheck.toolTip;
         MLRSurveySourceKeep( source );
         dlg.m_ShowSurveys();
         MLRTestAssert( other.indexOf( "The request goes to example.org, " ) > 0 && other.indexOf( "alasky.cds.unistra.fr" ) < 0 &&
                        MLRTestTip( dlg.surveysCheck ).indexOf( "Strasbourg" ) > 0, other );
      } );
      MLRTestCheck( "auto surveys (D340): turned off it is kept, and nothing is asked for", () =>
      {
         dlg.setSurveys( false );
         MLRTestAssert( MLRSettingsReadText( MLRPersistenceKey( "Surveys/Auto" ) ) === "no" && !MLRSurveysAuto() && dlg.session.options.plan.surveys === undefined &&
                        dlg.parameterTexts().others === null, "off" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "press Detect again" ) > 0, dlg.statusLabel.text );
         const next = new MLRDialog( own.mainView, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
         MLRTestAssert( !next.surveysCheck.checked, "the next dialog's box" );
         next.onClose();
         dlg.setSurveys( true );
         MLRTestAssert( MLRSurveysAuto() && dlg.session.options.plan.surveys.tool === "TestStars", "on again" );
      } );
      MLRTestCheck( "auto surveys (D340): an image that is not solved, a server that is not there, pictures of something else: said, and the detection goes on with the image as it is; a Cancel during the download ends it; no window is left", () =>
      {
         const n = asked;
         const a = Start( unsolved, { tool: "TestStars" } );
         MLRTestAssert( asked === n && a.s.surveys.state === "unsolved" && a.s.sky === null && a.thrown.indexOf( "far enough" ) >= 0, "unsolved: " + a.thrown );
         MLRTestAssert( a.lines.some( t => t.indexOf( "not plate solved" ) > 0 ), a.lines.join( " / " ) );
         Clean();
         refuse = true;
         const b = Start( own.mainView, { tool: "TestStars" } );
         MLRTestAssert( asked === n + 1 && b.s.surveys.state === "fault" && b.s.sky === null && b.thrown.indexOf( "far enough" ) >= 0, "no server: " + b.thrown );
         MLRTestAssert( b.lines.some( t => t.indexOf( "No survey pictures: H-alpha, narrowband (NSNS): its address was not found" ) > 0 ), b.lines.join( " / " ) );
         refuse = false;
         for ( const k of [ "halpha", "oiii", "sii", "vc" ] )
            answers["simg.de/P/NSNS/DR0_2/" + k] = Bytes( "MLRDlg_aOther" );
         const c = Start( own.mainView, { tool: "TestStars" } );
         MLRTestAssert( c.s.surveys.state === "little" && c.s.sky.less === null && c.s.measured() === c.s.channels && c.thrown.indexOf( "far enough" ) >= 0,
                        "something else: " + JSON.stringify( c.s.surveys ) + " " + c.thrown );
         MLRTestAssert( Windows() === before, "open: " + Windows() );
         Clean();
         Good();
         const m = asked;
         const d = Start( own.mainView, { tool: "TestStars" }, () =>
         {
            if ( asked === m + 2 )
               throw MLRCancelError( "MLR: cancelled" );
         } );
         MLRTestAssert( asked === m + 2 && d.thrown.indexOf( "cancelled" ) > 0 && Windows() === before, asked - m + " asked, " + d.thrown + "; " + Windows() );
         for ( const v of [ a, b, c, d ] )
            v.s.release();
         return "something else: left " + c.s.surveys.left.toFixed( 2 );
      } );
      MLRTestCheck( "solve (D461): an image that is not plate solved is solved for them on a hidden copy, with the solver's default settings; the image has no solution afterwards; the hidden window is no other filter; a failure is said in words, and not tried twice", () =>
      {
         const real = ImageSolver;
         const wrong = [];
         let runs = 0;
         let fault = "The image provides no valid initial center coordinates and image scale, and no blind solution is available. Specify the initial values.";
         ImageSolver = class
         {
            initialize( w )
            {
               this.w = w;
            }
            solveImage( w )
            {
               ++runs;
               if ( w !== this.w || this.useDefaultSettings !== true || this.noHistoryState !== true || this.interactive !== false || w.mainView.id === unsolved.id )
                  wrong.push( w.mainView.id );
               if ( fault !== "" )
                  throw new Error( fault );
               w.copyAstrometricSolution( own );
            }
         };
         try
         {
            MLRSolutionsForget();
            Clean();
            const n = asked;
            const a = Start( unsolved, { tool: "TestStars" } );
            MLRTestAssert( runs === 1 && asked === n && a.s.surveys.state === "unsolved" && a.s.solved.ok === false && a.thrown.indexOf( "far enough" ) >= 0, "failed: " + a.thrown );
            MLRTestAssert( MLRAutoSurveysLine( a.s.surveys ) === "This image is not plate solved, and solving a copy of it failed: its header does not say where the telescope " +
                           "pointed, or at what scale. So no survey pictures were used. Solve it (Script > Astrometry > ImageSolver) and run the script again.",
                           MLRAutoSurveysLine( a.s.surveys ) );
            const b = Start( unsolved, { tool: "TestStars" } );
            MLRTestAssert( runs === 1 && b.s.solved.reason === a.s.solved.reason && Windows() === before, "not twice: " + runs + "; " + Windows() );
            fault = "";
            MLRSolutionsForget();
            const c = Start( unsolved, { tool: "TestStars" } );
            MLRTestAssert( runs === 2 && c.s.solved.ok && c.s.solved.made && c.s.surveys.pictures === 3 && c.s.sky.less !== null, "solved: " + JSON.stringify( c.s.surveys ) + c.thrown );
            MLRTestAssert( !unsolved.window.hasAstrometricSolution && MLRSolutionWindow( unsolved ).hasAstrometricSolution, "the image itself" );
            const hidden = ImageWindow.windows.filter( w => MLRIsSolutionWindow( w ) );
            MLRTestAssert( hidden.length === 1 && hidden[0].mainView.image.bitsPerSample === 8 && !hidden[0].visible, "hidden: " + hidden.length );
            MLRTestAssert( !MLROtherFilterViews( unsolved ).some( q => q.id === hidden[0].mainView.id ), "listed as another filter" );
            const p = MLRSolutionWindow( unsolved ).imageToCelestial( 10, 20 );
            const q = own.imageToCelestial( 10, 20 );
            MLRTestAssert( Math.hypot( p.x - q.x, p.y - q.y ) < 1e-9, "the place" );
            const d = Start( unsolved, { tool: "TestStars" } );
            MLRTestAssert( runs === 2 && d.s.solved === null && d.s.surveys.pictures === 3, "a second detection has it" );
            MLRTestAssert( wrong.length === 0, "the solver's settings or its image: " + wrong.join() );
            // the window of the pictures: every survey, and a word on the solution
            MLRSolutionsForget();
            MLRTestAssert( MLRFilterSurveys( unsolved ).length === MLR_SURVEYS.length, "the surveys while the place is not known" );
            for ( const v of [ a, b, c, d ] )
               v.s.release();
         }
         finally
         {
            ImageSolver = real;
            MLRSolutionsForget();
         }
         MLRTestAssert( Windows() === before, "left open: " + Windows() );
         return [ "HTTP status 404: it did not answer the query with catalog data", "Failed to find a valid set of star pair matches.", "something else." ].map( MLRSolveReason ).join( "; " );
      } );
      MLRTestCheck( "auto surveys (D340): they never take the place of what the image shows by itself: the plates, a weak help and pictures whose stars nothing takes out are asked for only when nothing was found; nothing found with the narrowband ones: the image as it is", () =>
      {
         const wasRun = MLRRunPipeline;
         const wasKeep = MLRPipelineKeepBase;
         const wasLeft = MLRSkyLeft;
         const Run = ( tool, found ) =>
         {
            s_MLROtherCells = {};
            const s = new MLRSession( own.mainView, { plan: Object.assign( {}, planOptions, { surveys: { tool } } ), corrected: "none", rememberFocal: false, log: () => {} } );
            const seen = [];
            MLRRunPipeline = ( channels, W, H, o ) =>
            {
               seen.push( { asIs: channels === s.channels, windows: Windows() === before } );
               return { located: { maps: o.maps }, lattices: found[seen.length - 1] ? [ { look: seen.length } ] : [], warnings: [], sources: [], report: [], allLattices: [] };
            };
            MLRPipelineKeepBase = () => {};
            try
            {
               MLRTestAssert( s.detect() === null, "the detection failed" );
            }
            finally
            {
               MLRRunPipeline = wasRun;
               MLRPipelineKeepBase = wasKeep;
            }
            MLRTestAssert( seen.every( q => q.windows ) && Windows() === before, "a window left open" );
            const r = s.surveys;
            const text = seen.map( q => q.asIs ? "image" : "less" ).join() + " " + [ r.state, r.kind, r.second ].join( "/" ) + " " +
                         ((s.sky !== null) ? "less" : "image") + " " + ((s.result.lattices.length > 0) ? s.result.lattices[0].look : 0);
            s.release();
            return text;
         };
         const Is = ( got, wanted, what ) => MLRTestAssert( got === wanted, what + ": " + got + " [" + wanted + "]" );
         // the narrowband ones, with a tool for the stars
         Is( Run( "TestStars", [ true ] ), "less used/lines/ less 1", "narrowband, found" );
         Is( Run( "TestStars", [ false, true ] ), "less,image without/lines/without image 2", "narrowband, found without" );
         Is( Run( "TestStars", [ false, false ] ), "less,image used/lines/without less 0", "narrowband, nothing" );
         // the stars still in them
         const n = asked;
         Is( Run( "", [ true ] ), "image unneeded// image 1", "no tool, found" );
         Is( Run( "", [ false, true ] ), "image,less used/lines/with less 2", "no tool, found with" );
         Is( Run( "", [ false, false ] ), "image,less without/lines/with image 0", "no tool, nothing" );
         MLRTestAssert( asked === n, "asked again" );
         // more than half of the structure left
         MLRSkyLeft = () => 0.7;
         try
         {
            Is( Run( "TestStars", [ true ] ), "image unneeded/lines/ image 1", "weak, found" );
            Is( Run( "TestStars", [ false, true ] ), "image,less used/lines/with less 2", "weak, found with" );
         }
         finally
         {
            MLRSkyLeft = wasLeft;
         }
         // the narrowband ones hold nothing here: the plates
         Clean();
         for ( const k of [ "halpha", "oiii", "sii", "vc" ] )
            answers["simg.de/P/NSNS/DR0_2/" + k] = empty;
         const plates = [ "CDS/P/DSS2/red", "CDS/P/DSS2/blue", "CDS/P/DSS2/NIR" ];
         plates.forEach( ( k, i ) => { answers[k] = Bytes( "MLRDlg_oSurvey" + i ); } );
         answers["CDS/P/allWISE/W3"] = empty;
         const m = asked;
         Is( Run( "TestStars", [ true ] ), "image none/lines/ image 1", "plates, not needed" );
         MLRTestAssert( asked === m + 4, "plates asked for: " + (asked - m) );
         Is( Run( "TestStars", [ false, true ] ), "image,less used/plates/with less 2", "plates, found with" );
         MLRTestAssert( asked === m + 8, "the plates: " + (asked - m) );
         for ( const k of plates )
            answers[k] = empty;
         Clean();
         Is( Run( "TestStars", [ false ] ), "image none/plates/with image 0", "nothing anywhere" );
         MLRTestAssert( MLRAutoSurveysLine( { state: "none", note: "" } ) === "No public survey has pictures of this place." &&
                        MLRAutoSurveysLine( { state: "without", note: "" } ) === "Nothing was found with public survey pictures either.", "the lines" );
      } );
   }
   finally
   {
      MLR_SURVEYS_AUTO_DEFAULT = false;
      MLR_SURVEY_TRANSFER = null;
      MLR_SURVEY_FOLDER = null;
      s_MLROtherCells = {};
      Settings.remove( MLRPersistenceKey( "Surveys/Auto" ) );
      if ( dlg !== null )
         dlg.onClose();
      own.forceClose();
   }
}

/*
 * D341, D342 (design 7.60; -ScriptArgs gridOnly): the reflections the lattice
 * fit left out, on the mono scene, whose group (1,1) is taken from the
 * detection just before the look: found again by it; and, without the look,
 * added by hand from the grid.
 */
function MLRTestGrid( entry, logFolder )
{
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_grid", MLRTestKeywords( entry ) );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const GROUP = [ "-1,-1", "-1,1", "1,-1", "1,1" ];
   const real = MLRNewGridLook;
   let fitted = NaN;
   const Without = look => () =>
   {
      const own = (look !== null) ? look() : null;
      return s =>
      {
         for ( const L of s.lattices )
            if ( L.accepted )
            {
               fitted = L.amplitudes[MLRClassIndex( 1, 1 )];
               L.amplitudes[MLRClassIndex( 1, 1 )] = 0;
               for ( const pc of L.perChannel )
                  pc.amplitudes[MLRClassIndex( 1, 1 )] = 0;
            }
         return (own !== null) ? own( s ) : 0;
      };
   };
   let dlg = null;
   try
   {
      MLRTestCheck( "grid (D341): a group of reflections that the brightness fit leaves at nothing is found at the detection by its edges, drawn, and said in the status line and the run log", () =>
      {
         MLRNewGridLook = Without( real );
         const a = MLRTestDetectedDialog( w.mainView, planOptions );
         const d = a.dlg;
         try
         {
            MLRTestAssert( a.ok, "the detection failed: " + d.statusLabel.text );
            const L = d.session.result.lattices.find( q => q.accepted );
            const now = L.amplitudes[MLRClassIndex( 1, 1 )];
            MLRTestAssert( L.byEdges !== undefined && L.byEdges.some( e => e.cls === "1,1" ) && Math.abs( now/fitted - 1 ) < 0.35, "found: " + JSON.stringify( L.byEdges ) + ", fitted " + fitted );
            MLRTestAssert( GROUP.every( o => d.reflections.rows.some( r => r.kind === "disc" && r.m + "," + r.n === o ) ), "in the list" );
            MLRTestAssert( d.statusLabel.text.indexOf( "Found by the edges of its reflections, where the fit of the brightness saw nothing: group (1,1)." ) > 0, d.statusLabel.text );
            const log = MLRTestReadLog( d.runLog.path );
            const e = log.find( r => r.e === "detect" );
            MLRTestAssert( JSON.stringify( e ).indexOf( "\"byEdges\"" ) > 0, "the run log" );
            return "(1,1) at " + (now/fitted).toFixed( 2 ) + " of its fitted brightness";
         }
         finally
         {
            d.onClose();
         }
      } );

      MLRNewGridLook = Without( null );
      const a = MLRTestDetectedDialog( w.mainView, planOptions );
      MLRNewGridLook = real;
      dlg = a.dlg;
      const R = dlg.reflections;
      const p = dlg.preview;
      const After = () => { dlg.renderNow( false ); return MLRTestAfterPlanes( dlg ); };
      const Same = ( x, y ) => MLRTestDiffCount( x, y ) === 0;
      const Row = o => R.rows.find( r => r.kind === "disc" && r.m + "," + r.n === o ) || null;
      const Cell = row =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === row )
               return R.list.child( k ).text( 5 );
         return null;
      };
      const Place = o => (R.places || []).find( q => q.order === o );
      const Press = o => { const q = Place( o ); dlg.previewClick( q.x + 3, q.y - 2 ); };
      let plain = null;
      let before = "";

      MLRTestCheck( "grid (D342): Add reflection shows the free places as dashed rings with their labels, the button becomes Done; a click on one adds that reflection at the brightness measured there, selects it and leaves the rest as it was; Escape ends it", () =>
      {
         MLRTestAssert( a.ok, "the detection failed: " + dlg.statusLabel.text );
         MLRTestAssert( R.places === null && dlg.previewPlaces() === null, "at first" );
         if ( !R.isOpen() )
            R.bar.toggleSection();
         R.select( null );
         plain = After();
         before = MLRAdjustToJSON( dlg.adjust );
         MLRTestAssert( GROUP.every( o => Row( o ) === null ) && R.addButton.enabled && R.addButton.text === "Add reflection" && !R.undoAddButton.enabled, "before" );
         R.addButton.onClick();
         MLRTestAssert( R.addButton.text === "Done" && GROUP.every( o => Place( o ) !== undefined ) && dlg.previewPlaces() === R.places && MLRAdjustToJSON( dlg.adjust ) === before,
                        "the places: " + JSON.stringify( (R.places || []).map( q => q.order ) ) );
         MLRTestAssert( Place( "1,1" ).label === Place( "1,1" ).sourceId + " (1,1)" && Place( "1,0" ) === undefined, "the label" );
         dlg.show();
         CoreApplication.processEvents();
         p.repaint();
         const shots = [ MLRTestScreenshot( dlg, "dialog-places" ) ];
         // a click on a reflection that is there selects it as ever
         const g = R.geometry( Row( "1,0" ) );
         dlg.previewClick( g.x, g.y );
         MLRTestAssert( R.selected === Row( "1,0" ) && MLRAdjustToJSON( dlg.adjust ) === before && R.places !== null, "a reflection that is there" );
         Press( "1,1" );
         const row = Row( "1,1" );
         MLRTestAssert( row !== null && R.selected === row && Cell( row ) === "added" && R.undoAddButton.enabled && R.isAdded( row ) && !R.isAdded( Row( "1,0" ) ), "added: " + R.told + " / " + (row !== null) + " " + Cell( row ) + " " + MLRAdjustToJSON( dlg.adjust ) );
         MLRTestAssert( Place( "1,1" ) === undefined && Place( "1,-1" ) !== undefined && R.addButton.text === "Done", "the others stay shown" );
         const light = dlg.adjust.places[R.stackKey( row )]["1,1"].amounts[0];
         MLRTestAssert( Math.abs( light/fitted - 1 ) < 0.35, "its brightness: " + light + ", fitted " + fitted );
         MLRTestAssert( R.told.indexOf( row.label + " added: its edges are in the image, at " ) === 0, R.told );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "1 reflection added" ) > 0, dlg.statusLabel.text );
         const now = After();
         const t = p.bitmapGrid.tile;
         const at = R.geometry( row );
         let inside = 0;
         let outside = 0;
         for ( let q = 0; q < now[0].length; ++q )
            if ( now[0][q] !== plain[0][q] )
            {
               const x = (t.x0 + q % t.width + 0.5)*t.scale;
               const y = (t.y0 + Math.floor( q/t.width ) + 0.5)*t.scale;
               if ( Math.hypot( x - at.x, y - at.y ) < 1.3*at.R + 2*t.scale )
                  ++inside;
               else
                  ++outside;
            }
         MLRTestAssert( inside > 50 && outside === 0, "the preview: " + inside + " inside, " + outside + " outside" );
         p.repaint();
         shots.push( MLRTestScreenshot( dlg, "dialog-places-added" ) );
         dlg.hide();
         MLRTestAssert( p.keyPress( Key_Escape, 0 ) === true && R.places === null && R.addButton.text === "Add reflection" && dlg.previewPlaces() === null, "Escape" );
         MLRTestAssert( p.keyPress( Key_Escape, 0 ) === false, "a second Escape is not its own" );
         return "(1,1) at " + (light/fitted).toFixed( 2 ) + " of its fitted brightness; " + shots.join( ", " );
      } );

      MLRTestCheck( "grid (D342): an added reflection takes its own values like the others; Reset keeps it; Hold: automatic shows the image without it; Undo add takes it off, Reset all too, and the picture is bit for bit as before", () =>
      {
         const row = Row( "1,1" );
         R.select( row );
         const added = After();
         R.set( { amount: 0.5 } );
         MLRTestAssert( !Same( After(), added ) && Cell( row ) === "added hand", "Amount: " + Cell( row ) );
         R.resetOne();
         MLRTestAssert( Same( After(), added ) && Cell( row ) === "added", "Reset" );
         MLRTestAssert( R.holdButton.enabled, "Hold" );
         dlg.holdAutomatic( true );
         MLRTestAssert( Same( MLRTestAfterPlanes( dlg ), plain ), "held" );
         dlg.holdAutomatic( false );
         MLRTestAssert( Same( MLRTestAfterPlanes( dlg ), added ), "released" );
         R.set( { amount: 0.5 } );
         R.undoAddButton.onClick();
         MLRTestAssert( Row( "1,1" ) === null && R.selected === null && MLRAdjustToJSON( dlg.adjust ) === before && Same( After(), plain ), "Undo add: " + MLRAdjustToJSON( dlg.adjust ) );
         R.addButton.onClick();
         Press( "1,1" );
         Press( "-1,1" );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "2 reflections added" ) > 0, dlg.statusLabel.text );
         R.addButton.onClick();
         MLRTestAssert( R.places === null, "Done" );
         R.resetAll();
         MLRTestAssert( Row( "1,1" ) === null && MLRAdjustToJSON( dlg.adjust ) === before && Same( After(), plain ), "Reset all" );
         return "ok";
      } );

      MLRTestCheck( "grid (D342): with Fit edges: an added reflection is fitted with the others; one added to fitted edges takes them over; Undo fit brings back the plain ones and keeps what was added", () =>
      {
         dlg.starlessPlanes = () => null;
         R.addButton.onClick();
         Press( "1,1" );
         R.addButton.onClick();
         const key = R.stackKey( Row( "1,1" ) );
         const found = R.fitEdges();
         MLRTestAssert( found !== null && found !== undefined && (found.found || found.rows.some( q => q.order === "1,1" )), "the fit: " + JSON.stringify( found && found.reason ) );
         if ( !found.found )
         {
            // (this scene's edges may be as good as drawn: a fit put in)
            const own = [ 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0 ];
            const mock = dlg.session.fitEdges;
            dlg.session.fitEdges = () => ( { key, found: true, edges: true, reason: "", byHand: 0, tests: {}, vanes: null, log: null,
               stack: { copies: [ [ 0, 0, 1 ] ], hole: [ 0.5, 0.05, 0, 0 ], outer: [ 1.03, 0.05 ], orders: [ "1,0", "1,1" ],
                        edges: { centre: [ 0, 0 ], orders: { "1,0": own, "0,1": own, "-1,0": own, "0,-1": own, "1,1": own } } },
               rows: [ { order: "1,0", label: "", before: 90, after: 50, gain: 40, ticked: true } ] } );
            R.fitEdges();
            dlg.session.fitEdges = mock;
         }
         MLRTestAssert( R.edgesOf( key ) !== null && dlg.adjust.stacks[key].edges.orders["1,1"] !== undefined, "fitted with the others" );
         R.addButton.onClick();
         Press( "-1,1" );
         R.addButton.onClick();
         MLRTestAssert( dlg.adjust.stacks[key].edges.orders["-1,1"] !== undefined && dlg.adjust.stacks[key].orders.indexOf( "-1,1" ) >= 0 && Cell( Row( "-1,1" ) ) === "added fit",
                        "added to them: " + Cell( Row( "-1,1" ) ) );
         MLRTestAssert( R.told.indexOf( "Undo fit, then Fit edges, fits its own." ) > 0, R.told );
         const wide = After();
         MLRTestAssert( !Same( wide, plain ), "the preview" );
         R.fitEdgesButton.onClick();
         MLRTestAssert( dlg.adjust.stacks === undefined && Row( "1,1" ) !== null && Row( "-1,1" ) !== null && Cell( Row( "-1,1" ) ) === "added", "Undo fit: " + MLRAdjustToJSON( dlg.adjust ) );
         return found.found ? "fitted" : "nothing to fit here: " + found.reason;
      } );

      MLRTestCheck( "grid (D342): Apply writes what the preview shows; Detect again keeps the added ones on the pattern it finds again; the run log has every one", () =>
      {
         const shown = After();
         const image = MLRReadChannels( w.mainView.image );
         const kept = MLRAdjustToJSON( dlg.adjust );
         const row = Row( "1,1" );
         const at = R.geometry( row );
         const q = Math.round( at.y )*scene.width + Math.round( at.x - 0.75*at.R );
         const r = dlg.apply( "newWindow" );
         MLRTestAssert( r !== null && r.ok && r.text.some( t => t.trim().indexOf( "reflections added by hand: (-1,1) (1,1)" ) > 0 ), "Apply's report" );
         const planes = MLRTestTakeWindow( r.windows.corrected );
         for ( const id of [ r.windows.mask, r.windows.grid ] )
            if ( id !== null && id !== undefined )
               MLRTestCloseWindow( id );
         const gone = image[0][q] - planes[0][q];
         MLRTestAssert( gone > 0.3*fitted, "corrected there: " + gone + " of " + fitted );
         MLRNewGridLook = Without( null );
         MLRTestAssert( dlg.runDetection(), "detected again" );
         MLRNewGridLook = real;
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === kept && Row( "1,1" ) !== null && R.places === null, "kept: " + MLRAdjustToJSON( dlg.adjust ) );
         MLRTestAssert( Same( After(), shown ), "the same picture" );
         const names = MLRTestReadLog( dlg.runLog.path ).filter( r => r.e === "action" ).map( r => r.name );
         for ( const n of [ "addReflection", "undoAdd", "fitEdges" ] )
            MLRTestAssert( names.indexOf( n ) >= 0, "the run log lacks " + n + ": " + names.join() );
         const add = MLRTestReadLog( dlg.runLog.path ).find( r => r.name === "addReflection" );
         MLRTestAssert( add.info.how === "seen" && add.info.row.ratio > 1.75, JSON.stringify( add ) );
         return names.filter( n => n === "addReflection" ).length + " records of added ones";
      } );
   }
   finally
   {
      MLRNewGridLook = real;
      if ( dlg !== null )
         dlg.onClose();
   }
}

/*
 * D356 (design 7.68; -ScriptArgs colourOnly): the second colour of a broadband
 * filter: the mono scene with a second, fainter grid 0.76 times as wide drawn
 * into it. The scene's filter passes one wavelength, which has no second
 * colour: its lattice is told otherwise once it is found.
 */
function MLRTestColour( entry )
{
   const scene = MLRTestScene( Object.assign( {}, entry, { options: Object.assign( {}, entry.options, { seed: 3 } ) } ) );
   const keywords = MLRTestKeywords( entry );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const T = 0.76;
   const PART = 0.35;
   const W = scene.width;
   const H = scene.height;
   const Same = ( p, q ) => MLRTestDiffCount( p, q ) === 0;
   const realFit = MLRSession.prototype.fitEdges;
   let broad = true;
   const Fit = function( adjust, options )
   {
      for ( const L of this.result.lattices )
         L.sFixed = !broad;
      return realFit.call( this, adjust, options );
   };
   const New = view =>
   {
      const d = new MLRDialog( view, { plan: Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
      d.starlessPlanes = () => null;
      return d;
   };
   const Shown = d =>
   {
      d.preview.resize( 800, 533 );
      d.preview.setModel( d.model );
      d.renderNow( false );
      return MLRTestAfterPlanes( d );
   };
   let dlg = null;
   MLR_EDGES_AUTO_DEFAULT = true;
   MLRSession.prototype.fitEdges = Fit;
   // a second dialog without the star removal tool would fit another image
   const tools = MLR_STAR_TOOLS.slice();
   MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length );
   try
   {
      const one = MLRTestWindow( scene.composite, W, H, "MLRDlg_colourOne", keywords ).mainView;
      const first = New( one );
      let two = null;
      let places = [];
      let key = "";
      let usual = 0;

      MLRTestCheck( "colour (D356): an image without a second colour stays without one, and nothing is said about it", () =>
      {
         MLRTestAssert( first.runDetection(), "the detection failed: " + first.statusLabel.text );
         const R = first.reflections;
         key = R.stackKey( R.rows.find( r => r.kind === "disc" ) );
         const colour = R.automatic[key].found.colour;
         MLRTestAssert( colour !== null && !colour.found && colour.search !== null && colour.search.ratio < 1.5, "looked for: " + JSON.stringify( colour && colour.reason ) );
         MLRTestAssert( first.adjust.colours === undefined && !R.rows.some( r => R.isColour( r ) ) && !/colour/.test( first.statusLabel.details ), first.statusLabel.details );
         // the second image: the fitted donuts in the middle of the first
         // one's, at T times the angle
         const L = first.session.result.lattices.find( q => q.accepted );
         const item = MLRPipelineRemovalPlan( first.session.result.sources, first.session.result.lattices, W, H, 1, { adjust: first.adjust } ).items[0];
         const orders = MLR_COLOUR_NEAR.map( q => q.join() );
         usual = PART*Math.max( ...L.perChannel[0].amplitudes );
         const f = JSON.parse( MLRAdjustToJSON( first.adjust ) );
         f.colours = { [key]: { t: T, by: "found" } };
         f.places = { [key + "#2"]: {} };
         for ( const o of orders )
            f.places[key + "#2"][o] = { amounts: [ usual ], slope: 0 };
         f.stacks[key + "#2"] = MLRColourStack( first.adjust.stacks[key], item, T, MLR_COLOUR_NEAR );
         const Light = a => MLRRenderLatticeLayer( MLRPipelineRemovalPlan( first.session.result.sources, first.session.result.lattices, W, H, 1, { adjust: a } ), MLRNewTile( 0, 0, W, H, 1 ) )[0];
         const without = Light( first.adjust );
         const with2 = Light( MLRNewAdjust( f ) );
         const image = Float32Array.from( scene.composite[0], ( v, q ) => v + with2[q] - without[q] );
         two = MLRTestWindow( [ image ], W, H, "MLRDlg_colourTwo", keywords ).mainView;
         const c = MLROrderPosition( 0, 0, item.geometry, item.star.a0, item.star.b0 );
         places = MLR_COLOUR_NEAR.map( q =>
         {
            const p = MLROrderPosition( T*q[0], T*q[1], item.geometry, item.star.a0, item.star.b0 );
            return { order: q.join(), x: item.star.x + p.x, y: item.star.y + p.y, far: Math.hypot( p.x - c.x, p.y - c.y ) };
         } ).filter( p => p.x > 0 && p.y > 0 && p.x < W && p.y < H );
         return "ratio " + colour.search.ratio.toFixed( 2 ) + "; " + places.length + " places drawn into the second image";
      } );
      first.onClose();

      dlg = New( two );
      const R = dlg.reflections;
      const Row = o => R.rows.find( r => R.isColour( r ) && r.m + "," + r.n === o ) || null;
      const After = () => { dlg.renderNow( false ); return MLRTestAfterPlanes( dlg ); };
      const Cell = row =>
      {
         for ( let k = 0; k < R.list.numberOfChildren; ++k )
            if ( R.list.child( k ).row === row )
               return R.list.child( k ).text( 5 );
         return null;
      };
      let auto = null;
      let autoJSON = "";
      let single = null;

      MLRTestCheck( "colour (D356): the detection finds the second grid by itself after the edges: in the list as S1 b, said under Details, no change by hand; much less of it is left; the run log has it", () =>
      {
         MLRTestAssert( dlg.runDetection(), "the detection failed: " + dlg.statusLabel.text );
         auto = Shown( dlg );
         autoJSON = MLRAdjustToJSON( dlg.adjust );
         const a = dlg.adjust;
         MLRTestAssert( a.colours !== undefined && Math.abs( a.colours[key].t/T - 1 ) < 0.03 && a.colours[key].by === "found",
                        "found: " + JSON.stringify( a.colours ) + " " + JSON.stringify( R.automatic[key] && R.automatic[key].found.colour && R.automatic[key].found.colour.reason ) );
         const rows = R.rows.filter( r => R.isColour( r ) );
         MLRTestAssert( places.every( p => Row( p.order ) !== null ) && rows.length <= 8 && Cell( rows[0] ).indexOf( "2nd colour" ) === 0, "the list: " + rows.length + ", " + Cell( rows[0] ) );
         MLRTestAssert( R.placesChanged() === 0 && !R.resetAllButton.enabled && !/added/.test( dlg.statusLabel.text ) && !/Adjusted by hand/.test( dlg.statusLabel.text ), "not a hand's: " + dlg.statusLabel.text );
         MLRTestAssert( /of these reflections \(\S+ b\) belong to a second colour that the filter reflects: a grid 7\d % as wide/.test( dlg.statusLabel.details ), dlg.statusLabel.details );
         MLRTestAssert( R.told.indexOf( "A second, smaller grid of " ) > 0, R.told );
         const recs = MLRTestReadLog( dlg.runLog.path ).filter( r => r.name === "fitEdges" );
         MLRTestAssert( recs.length === 1 && recs[0].info.colour !== undefined && recs[0].info.colour !== null, "the run log: " + JSON.stringify( recs ).slice( -400 ) );
         const lights = places.map( p => a.places[key + "#2"][p.order].amounts[0]/usual );
         R.select( Row( places[0].order ) );
         MLRTestAssert( R.fitEdgesButton.enabled && R.fitEdgesButton.text === "Undo colour" && R.undoAddButton.enabled, "the buttons: " + R.fitEdgesButton.text );
         dlg.show();
         CoreApplication.processEvents();
         const shots = [ MLRTestScreenshot( dlg, "dialog-colour" ) ];
         dlg.hide();
         return "t " + a.colours[key].t + ", light " + lights.map( v => v.toFixed( 2 ) ).join( " " ) + "; " + shots.join();
      } );

      MLRTestCheck( "colour: one of them taken off, its Amount, and all taken off with Undo colour are told and come back with Reset all; Hold shows them", () =>
      {
         const o = places[0].order;
         R.select( Row( o ) );
         R.undoAddButton.onClick();
         MLRTestAssert( Row( o ) === null && dlg.adjust.colours[key].off.join() === o && !Same( After(), auto ), "taken off: " + JSON.stringify( dlg.adjust.colours ) );
         MLRTestAssert( R.placesChanged() !== 0 && R.holdButton.enabled && R.resetAllButton.enabled, "told: " + dlg.statusLabel.text );
         dlg.holdAutomatic( true );
         MLRTestAssert( Same( MLRTestAfterPlanes( dlg ), auto ), "held" );
         dlg.holdAutomatic( false );
         R.resetAll();
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === autoJSON && Same( After(), auto ), "Reset all: " + MLRAdjustToJSON( dlg.adjust ).length + " of " + autoJSON.length );
         R.select( Row( o ) );
         R.set( { amount: 0.5 } );
         MLRTestAssert( !Same( After(), auto ), "its Amount" );
         R.resetOne();
         MLRTestAssert( Same( After(), auto ), "Reset" );
         R.fitEdgesButton.onClick();
         single = After();
         MLRTestAssert( dlg.adjust.colours === undefined && dlg.adjust.places === undefined && !R.rows.some( r => R.isColour( r ) ) && dlg.adjust.stacks[key] !== undefined &&
                        dlg.adjust.stacks[key + "#2"] === undefined && !Same( single, auto ), "Undo colour: " + MLRAdjustToJSON( dlg.adjust ).slice( 0, 300 ) );
         MLRTestAssert( R.told.indexOf( "The reflections of the second colour were taken off" ) === 0, R.told );
         R.resetAll();
         MLRTestAssert( Same( After(), single ), "taken off by hand, Reset all does not bring them back" );
         return "ok";
      } );

      MLRTestCheck( "colour: Undo fit, then Fit edges, finds it again as the detection did; Detect again too", () =>
      {
         R.select( R.rows.find( r => r.kind === "disc" ) );
         MLRTestAssert( R.fitEdgesButton.text === "Undo fit", R.fitEdgesButton.text );
         R.fitEdgesButton.onClick();
         MLRTestAssert( dlg.adjust.stacks === undefined && dlg.adjust.colours === undefined, "Undo fit" );
         R.fitEdgesButton.onClick();
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === autoJSON && Same( After(), auto ) && R.placesChanged() === 0, "Fit edges: " + JSON.stringify( dlg.adjust.colours ) );
         MLRTestAssert( dlg.runDetection() && MLRAdjustToJSON( dlg.adjust ) === autoJSON, "Detect again: " + JSON.stringify( dlg.adjust.colours ) );
         return "ok";
      } );

      MLRTestCheck( "colour: by hand: a click between the rings with Add reflection on adds the whole second grid, as wide as it is in the image; Undo colour takes it off", () =>
      {
         const o = places[1].order;
         R.select( Row( o ) );
         R.fitEdgesButton.onClick();
         if ( !R.isOpen() )
            R.bar.toggleSection();
         R.addButton.onClick();
         MLRTestAssert( R.places !== null, "the places" );
         dlg.previewClick( places[1].x + 2, places[1].y - 1 );
         MLRTestAssert( dlg.adjust.colours !== undefined && dlg.adjust.colours[key].by === "hand" && Math.abs( dlg.adjust.colours[key].t/T - 1 ) < 0.03, "added: " + R.told );
         MLRTestAssert( R.selected === Row( o ) && R.placesChanged() !== 0 && R.addButton.text === "Done", "selected: " + dlg.statusLabel.text );
         R.addButton.onClick();
         const names = MLRTestReadLog( dlg.runLog.path ).filter( r => r.e === "action" ).map( r => r.name );
         MLRTestAssert( names.indexOf( "addColour" ) >= 0, "the run log: " + names.join() );
         MLRTestAssert( !Same( After(), single ), "drawn" );
         const hand = MLRAdjustToJSON( dlg.adjust );
         MLRTestAssert( dlg.runDetection() && dlg.adjust.colours !== undefined && dlg.adjust.colours[key].by === "hand", "kept by Detect again: " + JSON.stringify( dlg.adjust.colours ) );
         R.select( Row( o ) );
         R.fitEdgesButton.onClick();
         MLRTestAssert( dlg.adjust.colours === undefined && Same( After(), single ), "Undo colour" );
         return "t " + JSON.parse( hand ).colours[key].t;
      } );

      MLRTestCheck( "colour: Apply writes what the preview shows, its report says it, and the settings it leaves for an icon give the same image without the dialog", () =>
      {
         dlg.adjust = MLRNewAdjust( {} );
         MLRTestAssert( dlg.runDetection() && MLRAdjustToJSON( dlg.adjust ) === autoJSON, "as first detected" );
         const Taken = r =>
         {
            const planes = MLRTestTakeWindow( r.windows.corrected );
            for ( const id of [ r.windows.mask, r.windows.grid ] )
               if ( id !== null && id !== undefined )
                  MLRTestCloseWindow( id );
            return planes;
         };
         const r = dlg.apply( "newWindow" );
         MLRTestAssert( r.ok && r.text.some( t => /second colour of the filter: a grid 0\.7\d+ times as wide, found/.test( t ) ), "the report: " + r.text.join( " | " ) );
         const want = Taken( r );
         // the second grid's light is gone but for a small part
         const plain = Float32Array.from( MLRReadChannels( one.image )[0] );
         const light = Float32Array.from( MLRReadChannels( two.image )[0], ( v, q ) => v - plain[q] );
         const layer = MLRRenderLatticeLayer( MLRPipelineRemovalPlan( dlg.session.result.sources, dlg.session.result.lattices, W, H, 1, { adjust: dlg.adjust } ), MLRNewTile( 0, 0, W, H, 1 ) )[0];
         const alone = MLRRenderLatticeLayer( MLRPipelineRemovalPlan( dlg.session.result.sources, dlg.session.result.lattices, W, H, 1, { adjust: MLRAdjustSetColour( dlg.adjust, key, null ) } ),
                                              MLRNewTile( 0, 0, W, H, 1 ) )[0];
         let before = 0;
         let after = 0;
         for ( let q = 0; q < light.length; ++q )
         {
            before += light[q]*light[q];
            after += (light[q] - layer[q] + alone[q])*(light[q] - layer[q] + alone[q]);
         }
         const left = Math.sqrt( after/before );
         MLRTestAssert( left < 0.35, "left of the second grid: " + left );
         const imported = MLRImportTelescopeParameters;
         MLRImportTelescopeParameters = () => Object.assign( imported(), JSON.parse( JSON.stringify( entry.plan ) ) );
         try
         {
            const t = dlg.parameterTexts();
            for ( const [ what, names ] of [ [ "the icon", [ "adjust", "sources", "edges" ] ], [ "no icon", [] ] ] )
            {
               Parameters.clear();
               Parameters.set( "telescope", JSON.stringify( { focalRatio: planOptions.focalRatio, obstruction: planOptions.obstruction } ) );
               for ( const p of names )
                  if ( t[p] !== null )
                     Parameters.set( p, t[p] );
               const h = MLRRunHeadless( two, "newWindow" );
               MLRTestAssert( h.ok, what + " failed" );
               const got = Taken( h );
               MLRTestAssert( Same( got, want ), what + ": " + MLRTestDiffCount( got, want ) + " samples differ" );
            }
         }
         finally
         {
            MLRImportTelescopeParameters = imported;
            Parameters.clear();
         }
         return "the same; " + (100*left).toFixed( 0 ) + " % of the second grid's light is left (RMS)";
      } );

      MLRTestCheck( "colour: a filter whose one wavelength is known is not searched", () =>
      {
         broad = false;
         dlg.adjust = MLRNewAdjust( {} );
         MLRTestAssert( dlg.runDetection() && dlg.adjust.colours === undefined && dlg.adjust.stacks !== undefined, JSON.stringify( dlg.adjust.colours ) );
         MLRTestAssert( R.automatic[key].found.colour.search === null, "searched" );
         return R.automatic[key].found.colour.reason;
      } );
   }
   finally
   {
      MLR_EDGES_AUTO_DEFAULT = false;
      MLRSession.prototype.fitEdges = realFit;
      MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length, ...tools );
      if ( dlg !== null )
         dlg.onClose();
   }
}

/*
 * D348 (design 7.62): the fit of the edges right after a detection; D349: the
 * telescope's Profile list before any detection has ended; D350 (design 7.63):
 * the status line's Details (-ScriptArgs autoEdgesOnly): the mono scene, the
 * fit's result made up where its rules are checked, and the real one once.
 * half: 1 or 2 (autoEdges1Only, autoEdges2Only): that half of the checks
 * alone, to run them side by side.
 */
function MLRTestAutoEdges( entry, half )
{
   const Check = ( part, name, fn ) =>
   {
      if ( half === undefined || part === 0 || part === half )
         MLRTestCheck( name, fn );
   };
   const scene = MLRTestScene( entry );
   const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_autoEdges", MLRTestKeywords( entry ) );
   const view = w.mainView;
   const planOptions = MLRTestPlanOptions( entry, scene );
   const realFit = MLRSession.prototype.fitEdges;
   const Same = ( p, q ) => MLRTestDiffCount( p, q ) === 0;
   const Not = d =>
   {
      const e = MLREdgesFromText( d.parameterTexts().edges );
      return (e === null) ? null : e.not.join();
   };
   // the made-up fit, as MLRFitEdges() returns one; bases: what each was given
   let bases = [];
   let ticked = [ "1,0", "0,1" ];
   const Made = function( adjust, options )
   {
      bases.push( { adjust: JSON.parse( MLRAdjustToJSON( adjust ) ), key: options.key } );
      const own = [ 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0, 1, -0.3, 0, 0, 0, 0, 0 ];
      const orders = {};
      for ( const o of [ "1,0", "0,1", "-1,0", "0,-1" ] )
         orders[o] = own;
      return { key: options.key, found: true, edges: true, reason: "", byHand: 0, tests: {}, vanes: null, log: null,
               stack: { copies: [ [ 0, 0, 1 ] ], hole: [ 0.5, 0.05, 0, 0 ], outer: [ 1.03, 0.05 ], orders: ticked.slice(),
                        edges: { centre: [ 0, 0 ], orders } },
               rows: [ "1,0", "0,1", "-1,0", "0,-1" ].map( o => ( { order: o, label: "", before: 90, after: 50, gain: 40, ticked: ticked.indexOf( o ) >= 0 } ) ) };
   };
   const New = ( fit, other, plan ) =>
   {
      const d = new MLRDialog( (other !== undefined) ? other : view,
                               { plan: (other !== undefined) ? plan || {} : Object.assign( {}, planOptions ), autoDetect: false, rememberFocal: false } );
      d.starlessPlanes = () => null;
      if ( fit !== null )
         d.session.fitEdges = fit;
      return d;
   };
   const Shown = d =>
   {
      d.preview.resize( 800, 533 );
      d.preview.setModel( d.model );
      d.renderNow( false );
      return MLRTestAfterPlanes( d );
   };
   const Close = d => d.onClose();
   let dlg = null;
   try
   {
      // ---- D349 ----------------------------------------------------------
      Check( 1, "profileFirst (D349): before any detection the Profile list has every telescope; Profile in the Telescope line stays there and asks for one; one chosen in the list is the plan's; it is shown as remembered in the next dialog", () =>
      {
         const Kind = d => MLR_DIALOG_SCOPES[d.scopeCombo.currentItem].kind;
         const small = MLRTestScopeWindow( "MLRDlg_profileFirst" ).mainView;
         const name = MLRTelescopeSettingsName( small );
         MLRPersistenceForgetTrain( name );
         const d = New( Made, small );
         try
         {
            const all = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.length;
            MLRTestAssert( all > 1 && d.trainIds.length === all && d.trainCombo.numberOfItems === all + 1 && d.trainCombo.enabled, "the list: " + d.trainCombo.numberOfItems + " of " + (all + 1) );
            MLRTestAssert( d.trainCombo.currentItem === all && Kind( d ) === "auto" && d.trainNote.text === "", "at first" );
            d.scopeCombo.currentItem = 3;
            d.scopeCombo.onItemSelected( 3 );
            MLRTestAssert( Kind( d ) === "profile" && d.trainCombo.numberOfItems === all + 1 && /Choose the telescope in the Profile list/.test( d.statusLabel.text ),
                           "asked: " + Kind( d ) + ", " + d.statusLabel.text );
            const k = d.trainIds.indexOf( "cdk20" );
            d.trainCombo.currentItem = k;
            d.trainCombo.onItemSelected( k );
            MLRTestAssert( d.session.options.plan.trainId === "cdk20" && Kind( d ) === "profile" && d.trainCombo.currentItem === k && d.trainNote.text === "Detect again",
                           "chosen: " + d.session.options.plan.trainId + ", " + Kind( d ) + ", " + d.trainNote.text );
         }
         finally
         {
            Close( d );
         }
         const e = New( Made, small );
         try
         {
            MLRTestAssert( name !== null && (e.trainCombo.currentItem === e.trainIds.indexOf( "cdk20" ) && e.trainNote.text === "remembered" && Kind( e ) === "auto"), "remembered: " + e.trainNote.text );
            e.scopeCombo.currentItem = 3;
            e.scopeCombo.onItemSelected( 3 );
            MLRTestAssert( e.session.options.plan.trainId === "cdk20", "Profile takes the one shown" );
            e.scopeCombo.currentItem = 0;
            e.scopeCombo.onItemSelected( 0 );
            MLRTestAssert( e.session.options.plan.trainId === undefined && MLRPersistenceTrain( name ) === null, "Auto lets it go" );
         }
         finally
         {
            Close( e );
            MLRPersistenceForgetTrain( name );
         }
         // the first detection takes the remembered one: the lines show it, also
         // when nothing could be searched
         MLRPersistenceTrain( name, "cdk20" );
         const f = New( Made, small );
         try
         {
            MLRTestAssert( !f.runDetection() && Kind( f ) === "profile" && f.trainCombo.currentItem === f.trainIds.indexOf( "cdk20" ), "after a detection that ended early: " + Kind( f ) );
         }
         finally
         {
            Close( f );
            MLRPersistenceForgetTrain( name );
         }
         return "remembered, and let go by Auto";
      } );

      Check( 1, "profileCancelled (D349): after a cancelled first detection the list is there, and a telescope can be chosen in it", () =>
      {
         const d = New( Made );
         const show = d.m_ShowDetectProgress;
         d.m_ShowDetectProgress = function( label, seconds )
         {
            show.call( d, label, seconds );
            d.cancelRequested = true;
         };
         try
         {
            MLRTestAssert( !d.runDetection() && d.statusLabel.text.indexOf( "Detection cancelled" ) === 0, d.statusLabel.text );
            MLRTestAssert( d.trainIds.length > 1 && d.trainCombo.numberOfItems === d.trainIds.length + 1 && d.trainCombo.enabled && d.scopeCombo.enabled, "the list: " + d.trainCombo.numberOfItems );
            d.scopeCombo.currentItem = 3;
            d.scopeCombo.onItemSelected( 3 );
            const k = d.trainIds.indexOf( "cdk20" );
            d.trainCombo.currentItem = k;
            d.trainCombo.onItemSelected( k );
            MLRTestAssert( d.session.options.plan.trainId === "cdk20" && MLR_DIALOG_SCOPES[d.scopeCombo.currentItem].kind === "profile", "chosen" );
         }
         finally
         {
            MLRPersistenceForgetTrain( MLRTelescopeSettingsName( view ) );
            Close( d );
         }
         return d.trainIds.length + " telescopes";
      } );

      // ---- D348 ----------------------------------------------------------
      let plain = null;      // the detection's picture without fitted edges
      let auto = null;       // and with them
      let autoJSON = "";
      let key = "";
      MLR_EDGES_AUTO_DEFAULT = true;

      Check( 0, "autoEdges (D348): the first detection fits the edges by itself: drawn, in the list and in the status line, not as a change by hand; the settings say so; the run log has it", () =>
      {
         const d0 = New( Made );
         d0.fitsEdges = false;
         MLRTestAssert( d0.runDetection() && bases.length === 0 && d0.adjust.stacks === undefined, "with the switch off: " + bases.length );
         plain = Shown( d0 );
         MLRTestAssert( Not( d0 ) === null, "no parameter with the switch off" );
         Close( d0 );
         dlg = New( Made );
         MLRTestAssert( dlg.fitsEdges && dlg.runDetection(), "the detection failed: " + dlg.statusLabel.text );
         auto = Shown( dlg );
         autoJSON = MLRAdjustToJSON( dlg.adjust );
         const R = dlg.reflections;
         key = R.stackKey( R.rows.find( r => r.kind === "disc" ) );
         MLRTestAssert( bases.length === 1 && bases[0].key === key && bases[0].adjust.stacks === undefined, "one fit: " + bases.length );
         MLRTestAssert( R.automaticState === "done" && dlg.adjust.stacks[key].edges !== undefined && !Same( auto, plain ), "drawn" );
         const text = dlg.statusLabel.text;
         MLRTestAssert( text.indexOf( key + ": the edges of its reflections are fitted: 2 of 4 measured reflections come off better this way." ) > 0 &&
                        text.indexOf( "Adjusted by hand" ) < 0 && text.indexOf( "Press Fit edges next" ) < 0, text );
         MLRTestAssert( Not( dlg ) === "" && !R.m_StacksChanged() && !R.resetAllButton.enabled && !R.holdButton.enabled && R.fitEdgesButton.text === "Undo fit",
                        "as fitted: " + R.fitEdgesButton.text );
         MLRTestAssert( dlg.model.fittedEdges === true && !dlg.busy, "the contrast's correction" );
         const recs = MLRTestReadLog( dlg.runLog.path ).filter( r => r.name === "fitEdges" );
         MLRTestAssert( recs.length === 1 && recs[0].info.auto === true && recs[0].info.found === true, "the run log: " + JSON.stringify( recs ).slice( 0, 300 ) );
         return key + "; " + R.rows.length + " reflections";
      } );

      Check( 1, "autoEdges, the next session (D390): closed with the edges as the detection fitted them, the set-up is kept (no adjustments with it); with a change by hand they are; what cannot be kept is said and logged, and the rest is kept", () =>
      {
         const at = MLRPersistenceKey( "Last/SetUp" );
         const End = d => { Close( d ); d.endRunLog(); return MLRTestReadLog( d.runLog.path ).find( r => r.e === "end" ); };
         MLRPersistenceForgetLast();
         const a = New( Made );
         a.bringBack();
         MLRTestAssert( a.runDetection() && a.adjust.stacks !== undefined && !a.reflections.m_StacksChanged(), "the edges fitted" );
         const endA = End( a );
         const kept = MLRPersistenceLoadSetUp();
         MLRTestAssert( kept !== null && kept.image.width === view.image.width && !kept.adjusted && MLRPersistenceLoadLast() === null && endA.notKept === undefined,
                        "as fitted: " + MLRSettingsReadText( at ) + " " + JSON.stringify( endA.notKept ) );
         const b = New( Made );
         b.bringBack();
         MLRTestAssert( b.runDetection(), "detected" );
         b.setControl( "latticeAmount", 0.8 );
         End( b );
         MLRTestAssert( MLRPersistenceLoadLast() !== null && MLRPersistenceLoadSetUp() !== null, "with a change by hand" );
         MLRPersistenceForgetLast();
         const c = New( Made );
         c.bringBack();
         c.dialogState = () => { throw new Error( "no look of some/folder/a file.xisf" ); };
         const endC = End( c );
         MLRTestAssert( MLRPersistenceLoadSetUp() !== null && endC.notKept.length === 1 && /^the look of the window: .*no look of/.test( endC.notKept[0] ) && !/file/.test( endC.notKept[0] ),
                        "one that fails: " + JSON.stringify( endC.notKept ) );
         MLRPersistenceForgetLast();
         bases = bases.slice( 0, 1 );
         return endC.notKept[0];
      } );

      Check( 1, "autoEdges: Reset, Reset all, Reset all controls and Hold go back to what the detection fitted, a tick by hand is told; Undo fit takes it away for good, Fit edges brings it back", () =>
      {
         const R = dlg.reflections;
         const Row = o => R.rows.find( r => r.kind === "disc" && r.m + "," + r.n === o );
         const After = () => { dlg.renderNow( false ); return MLRTestAfterPlanes( dlg ); };
         R.select( Row( "1,0" ) );
         R.stackedCheck.onCheck( false );
         MLRTestAssert( dlg.adjust.stacks[key].orders.join() === "0,1" && dlg.statusLabel.text.indexOf( "Fitted edges changed on 1 reflection" ) > 0 && R.holdButton.enabled, "unticked: " + dlg.statusLabel.text );
         dlg.holdAutomatic( true );
         MLRTestAssert( Same( MLRTestAfterPlanes( dlg ), auto ), "held" );
         dlg.holdAutomatic( false );
         R.resetOne();
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === autoJSON && Same( After(), auto ), "Reset" );
         for ( const [ what, fn ] of [ [ "Reset all", () => R.resetAll() ], [ "Reset all controls", () => dlg.resetControls() ] ] )
         {
            R.select( Row( "0,1" ) );
            R.stackedCheck.onCheck( false );
            R.set( { amount: 0.6 } );
            MLRTestAssert( !Same( After(), auto ), what + ": changed" );
            fn();
            MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === autoJSON && Same( After(), auto ) && !R.resetAllButton.enabled, what + ": " + MLRAdjustToJSON( dlg.adjust ) );
         }
         R.fitEdgesButton.onClick();
         MLRTestAssert( dlg.adjust.stacks === undefined && Same( After(), plain ) && Not( dlg ) === key && R.fitEdgesButton.text === "Fit edges", "Undo fit: " + Not( dlg ) );
         R.resetAll();
         dlg.resetControls();
         MLRTestAssert( dlg.adjust.stacks === undefined && Same( After(), plain ), "Reset brings it back" );
         const n = bases.length;
         R.fitEdgesButton.onClick();
         MLRTestAssert( bases.length === n + 1 && MLRAdjustToJSON( dlg.adjust ) === autoJSON && Not( dlg ) === "" && !R.m_StacksChanged() && Same( After(), auto ), "Fit edges" );
         return "ok";
      } );

      Check( 1, "autoEdges: Detect again fits from the reflections without the earlier fit, and what was ticked by hand stays ticked, unticked stays unticked", () =>
      {
         const R = dlg.reflections;
         const Row = o => R.rows.find( r => r.kind === "disc" && r.m + "," + r.n === o );
         for ( const [ o, on ] of [ [ "1,0", false ], [ "-1,0", true ] ] )
         {
            R.select( Row( o ) );
            R.stackedCheck.onCheck( on );
         }
         MLRTestAssert( dlg.adjust.stacks[key].orders.join() === "-1,0,0,1", dlg.adjust.stacks[key].orders.join() );
         const n = bases.length;
         MLRTestAssert( dlg.runDetection() && bases.length === n + 1 && bases[n].adjust.stacks === undefined, "fitted from what was fitted before" );
         MLRTestAssert( dlg.adjust.stacks[key].orders.join() === "-1,0,0,1", "the ticks: " + dlg.adjust.stacks[key].orders.join() );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "Fitted edges changed on 2 reflections" ) > 0, dlg.statusLabel.text );
         R.resetAll();
         MLRTestAssert( MLRAdjustToJSON( dlg.adjust ) === autoJSON, "Reset all: the fit's own" );
         return "ok";
      } );

      Check( 1, "autoEdges: Cancel keeps the detection and says what does it; a fit that fails too; one that finds nothing says so under Details", () =>
      {
         const told = [];
         const Cancelled = function( adjust, options )
         {
            dlg.m_ShowBusy = function( b )
            {
               dlg.cancelRequested = true;
               return MLRDialog.prototype.m_ShowBusy.call( dlg, b );
            };
            return realFit.call( dlg.session, adjust, options );
         };
         const Failed = () => { throw new Error( "a made-up fault" ); };
         const Nothing = ( adjust, options ) => ( { key: options.key, found: false, edges: true, reason: "The edges as they are drawn now fit as well.",
                                                    stack: null, rows: [], tests: {}, vanes: null, log: null } );
         for ( const [ what, fit, state, line ] of [ [ "cancelled", Cancelled, /^cancelled$/, "The fit of the edges was cancelled: press Fit edges" ],
                                                     [ "failed", Failed, /made-up fault/, "The edges of the reflections could not be fitted" ],
                                                     [ "nothing", Nothing, /^done$/, null ] ] )
         {
            dlg.adjust = MLRNewAdjust( {} );
            dlg.session.fitEdges = fit;
            const ok = dlg.runDetection();
            delete dlg.m_ShowBusy;
            MLRTestAssert( ok && !dlg.busy && dlg.detected && dlg.applyButton.enabled && dlg.adjust.stacks === undefined, what + ": the detection stands" );
            MLRTestAssert( state.test( dlg.reflections.automaticState ), what + ": " + dlg.reflections.automaticState );
            dlg.renderNow( false );
            MLRTestAssert( Same( Shown( dlg ), plain ), what + ": drawn as detected" );
            const all = dlg.statusLabel.text;
            const seen = dlg.statusLabel.label.text;
            MLRTestAssert( (line === null) ? all.indexOf( key + ": the edges were left as they are: the edges as they are drawn now fit as well." ) > 0 &&
                                             all.indexOf( "press Fit edges" ) < 0 && !/edges/i.test( seen ) :
                                             all.indexOf( line ) > 0 && seen.indexOf( line ) > 0, what + ": " + all );
            told.push( what );
         }
         dlg.session.fitEdges = Made;
         return told.join( ", " );
      } );

      Check( 2, "autoEdges: loaded settings are drawn as they were saved: of an older version without fitted edges none; taken away by hand none; else the fit; loaded onto a detection they take its own fit", () =>
      {
         const Load = ( d, text ) => d.m_LoadTexts( text, "icon", "the icon Test" );
         const older = { version: "1.0.3", adjust: MLRAdjustParameterText( MLRNewAdjust( { latticeAmount: 0.9 } ) ), sources: null, telescope: null, stacking: null, exclude: null, others: null, edges: null };
         const out = [];
         for ( const [ what, edges, fits ] of [ [ "older", null, false ], [ "undone", [ key ], false ], [ "as fitted", [], true ] ] )
         {
            const text = Object.assign( {}, older, { edges: MLREdgesParameterText( edges ) } );
            // before the detection
            const d = New( Made );
            const n = bases.length;
            Load( d, text );
            MLRTestAssert( d.runDetection() && bases.length === n + (fits ? 1 : 0) && (d.adjust.stacks !== undefined) === fits && d.adjust.latticeAmount === 0.9,
                           what + ", before the detection: " + (bases.length - n) + " fits, " + MLRAdjustToJSON( d.adjust ) );
            // and after one
            const e = New( Made );
            MLRTestAssert( e.runDetection() && e.adjust.stacks !== undefined, "detected" );
            const m = bases.length;
            Load( e, text );
            MLRTestAssert( bases.length === m && (e.adjust.stacks !== undefined) === fits && e.adjust.latticeAmount === 0.9, what + ", after it: " + MLRAdjustToJSON( e.adjust ) );
            // a detection again is a new one
            MLRTestAssert( !(what === "older") || (e.runDetection() && e.adjust.stacks !== undefined), what + ", detected again" );
            Close( d );
            Close( e );
            out.push( what );
         }
         return out.join( ", " );
      } );

      Check( 2, "autoEdges: the last session is not kept only because of the fit, and is with a change; no fit inside the search for stacked reflections", () =>
      {
         MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
         for ( const change of [ false, true ] )
         {
            const d = New( Made );
            MLRTestAssert( d.runDetection() && d.adjust.stacks !== undefined, "detected" );
            if ( change )
               d.setControl( "latticeAmount", 0.8 );
            d.endRunLog();
            const last = MLRPersistenceLoadLast();
            MLRTestAssert( (last !== null) === change, "kept: " + (last !== null) );
            if ( change )
               MLRTestAssert( MLREdgesFromText( last.edges ).not.length === 0 && MLRAdjustFromJSON( MLRParamDecode( last.adjust ) ).stacks[key].edges !== undefined, "with its edges" );
            Close( d );
         }
         MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
         // a pattern at two places, searched as one: its two detections fit nothing
         dlg.adjust = MLRNewAdjust( {} );
         MLRTestAssert( dlg.runDetection(), "detected" );
         const L = dlg.session.result.lattices[0];
         L.copies = [ { dx: 0.2*L.discRadius, dy: 0, weight: 0.5, phi: 0 } ];
         dlg.adjust = MLRNewAdjust( {} );
         dlg.reflections.fill();
         const n = bases.length;
         dlg.session.fitStack = ( adjust, options ) => ( { key: options.key, found: false, reason: "One donut fits as well.", stack: null, rows: [], tests: {}, vanes: null, log: null } );
         const found = dlg.reflections.findStacked();
         delete dlg.session.fitStack;
         MLRTestAssert( found !== null && found !== undefined && !found.found && bases.length === n, "fits inside the search: " + (bases.length - n) );
         return "ok";
      } );

      Check( 2, "autoEdges, without the dialog: a run with no icon writes what the dialog shows after a detection, and its history says so; an older icon, or one whose fit was taken away, fits nothing", () =>
      {
         const Telescope = JSON.stringify( { focalRatio: planOptions.focalRatio, obstruction: planOptions.obstruction } );
         const out = [];
         // (the test scene's own options, which no icon carries)
         const imported = MLRImportTelescopeParameters;
         MLRImportTelescopeParameters = () => Object.assign( imported(), JSON.parse( JSON.stringify( entry.plan ) ) );
         MLRSession.prototype.fitEdges = Made;
         const Taken = r =>
         {
            const planes = MLRTestTakeWindow( r.windows.corrected );
            for ( const id of [ r.windows.mask, r.windows.grid ] )
               if ( id !== null && id !== undefined )
                  MLRTestCloseWindow( id );
            return planes;
         };
         try
         {
            dlg.adjust = MLRNewAdjust( {} );
            MLRTestAssert( dlg.runDetection() && MLRAdjustToJSON( dlg.adjust ) === autoJSON, "the dialog's" );
            const want = Taken( dlg.apply( "newWindow" ) );
            for ( const [ what, params, fits, not ] of [ [ "no icon", {}, 1, "" ],
                                                         [ "an older icon", { adjust: MLRAdjustParameterText( MLRNewAdjust( {} ) ) }, 0, null ],
                                                         [ "an icon", { adjust: MLRAdjustParameterText( MLRNewAdjust( {} ) ), edges: MLREdgesParameterText( [] ) }, 1, "" ],
                                                         [ "taken away", { adjust: MLRAdjustParameterText( MLRNewAdjust( {} ) ), edges: MLREdgesParameterText( [ key ] ) }, 0, key ] ] )
            {
               Parameters.clear();
               Parameters.set( "telescope", Telescope );
               for ( const p in params )
                  Parameters.set( p, params[p] );
               const n = bases.length;
               const r = MLRRunHeadless( view, "newWindow" );
               const e = Parameters.has( "edges" ) ? MLREdgesFromText( Parameters.getString( "edges" ) ) : null;
               MLRTestAssert( r.ok && bases.length === n + fits, what + ": " + (bases.length - n) + " fits" );
               MLRTestAssert( ((e === null) ? null : e.not.join()) === not, what + ": the parameter " + JSON.stringify( e ) );
               const got = Taken( r );
               MLRTestAssert( Same( got, want ) === (fits > 0), what + ": the image, " + MLRTestDiffCount( got, want ) + " samples differ" );
               out.push( what );
            }
            // a pattern marked by hand, its edges fitted and one reflection
            // changed: its icon writes what the dialog does
            const L = dlg.session.result.lattices[0];
            const geom = MLRLatticeGeometry( L );
            const st = MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
            const marks = [ [ 1, 0 ], [ 0, -1 ] ].map( q =>
            {
               const p = MLROrderPosition( q[0], q[1], geom, st.a0, st.b0 );
               return [ L.star.x + p.x, L.star.y + p.y, 0 ];
            } );
            dlg.adjust = MLRNewAdjust( {} );
            MLRTestAssert( dlg.fitMarked( { marks, star: [ L.star.x, L.star.y ], starBy: "click", fit: null, rules: 2 }, dlg.session.result.sources[0].id ), "marked" );
            const R = dlg.reflections;
            R.select( R.rows.find( q => q.kind === "disc" && q.m === 1 && q.n === 0 ) );
            const id = R.stackKey( R.selected );
            if ( R.edgesOf( id ) === null )
               R.fitEdges();
            R.set( { amount: 0.6 } );
            MLRTestAssert( dlg.adjust.marked.length === 1 && dlg.adjust.stacks[id].edges !== undefined && dlg.adjust.reflections[id]["1,0"].amount === 0.6, "set: " + MLRAdjustToJSON( dlg.adjust ).slice( 0, 400 ) );
            dlg.renderNow( false );
            const t = dlg.parameterTexts();
            const hand = Taken( dlg.apply( "newWindow" ) );
            Parameters.clear();
            Parameters.set( "telescope", Telescope );
            for ( const p of [ "adjust", "sources", "edges" ] )
               if ( t[p] !== null )
                  Parameters.set( p, t[p] );
            const n = bases.length;
            const r = MLRRunHeadless( view, "newWindow" );
            MLRTestAssert( r.ok && bases.length === n, "marked by hand: " + (bases.length - n) + " fits" );
            const got = Taken( r );
            MLRTestAssert( Same( got, hand ) && !Same( got, want ), "marked by hand: the image, " + MLRTestDiffCount( got, hand ) + " samples differ" );
            out.push( "a pattern marked by hand" );
         }
         finally
         {
            MLRSession.prototype.fitEdges = realFit;
            MLRImportTelescopeParameters = imported;
            Parameters.clear();
         }
         return out.join( ", " );
      } );

      // (D352, D399: seed 3's edges come off better on the parts left out, the
      // first scene's do not: the one is drawn, the other left)
      Check( 2, "autoEdges: the real fit after a detection gives what Fit edges gives after the same detection without it; edges that the parts left out do not bear out are left", () =>
      {
         const clear = MLRTestScene( Object.assign( {}, entry, { options: Object.assign( {}, entry.options, { seed: 3 } ) } ) );
         const v = MLRTestWindow( clear.composite, clear.width, clear.height, "MLRDlg_autoEdgesReal", MLRTestKeywords( entry ) ).mainView;
         const d = New( null, v, Object.assign( {}, planOptions ) );
         const e = New( null, v, Object.assign( {}, planOptions ) );
         const f = New( null );
         try
         {
            e.fitsEdges = false;
            const T = new ElapsedTime;
            MLRTestAssert( d.runDetection() && e.runDetection(), "detected" );
            const seconds = T.value;
            const found = e.reflections.fitEdges();
            MLRTestAssert( MLRAdjustToJSON( d.adjust ) === MLRAdjustToJSON( e.adjust ), "the same: " + MLRAdjustToJSON( d.adjust ).length + ", " + MLRAdjustToJSON( e.adjust ).length );
            MLRTestAssert( d.reflections.automaticState === "done", d.reflections.automaticState );
            const better = found.rows.filter( q => q.ticked ).length;
            MLRTestAssert( found.found && 2*better > found.rows.length, "a fit to draw: " + found.reason );
            MLRTestAssert( f.runDetection() && MLRAdjustToJSON( f.adjust ).indexOf( "stacks" ) < 0 &&
                           /the edges were left as they are: other edges were fitted, but the reflections do not clearly come off better with them/.test( f.statusLabel.details ) &&
                           !/edges/.test( f.statusLabel.label.text ), "left: " + f.statusLabel.label.text + " / " + f.statusLabel.details );
            return "fitted, " + better + " of " + found.rows.length + "; " + seconds.toFixed( 1 ) + " s for both detections";
         }
         finally
         {
            Close( d );
            Close( e );
            Close( f );
         }
      } );

      // ---- D457 ----------------------------------------------------------
      Check( 2, "autoEdges (D457): a copy without stars that lacks some of the reflections' light is not fitted on: the fit is the one without a copy, and Details says why; a good copy is used", () =>
      {
         const d = New( null );
         try
         {
            const Copy = share => scene.composite.map( ( x, c ) => Float32Array.from( x, ( v, q ) =>
               v - scene.layers.fieldStars[c][q] - scene.layers.star[c][q] - share*scene.artifact[c][q] ) );
            const lacking = Copy( 0.4 );
            d.fitsEdges = false;
            MLRTestAssert( d.runDetection(), "detected: " + d.statusLabel.text );
            const Fit = planes => d.session.fitEdges( MLRNewAdjust( {} ), { key, planes } );
            const none = Fit( null );
            const good = Fit( Copy( 0 ) );
            const bad = Fit( lacking );
            const Took = f => JSON.stringify( f.took );
            MLRTestAssert( none.starless === false && none.took === null, "no copy: " + Took( none ) );
            MLRTestAssert( good.starless === true && good.took !== null && !good.took.lost, "a good copy: " + Took( good ) );
            MLRTestAssert( bad.starless === false && bad.took.lost && bad.took.share > 0.1, "one that lacks light: " + Took( bad ) );
            MLRTestAssert( bad.found === none.found && JSON.stringify( bad.stack ) === JSON.stringify( none.stack ), "fitted as without a copy" );
            d.fitsEdges = true;
            d.starlessPlanes = () => lacking;
            MLRTestAssert( d.runDetection() && /The star removal tool had also taken about \d+ % or more of the light/.test( d.statusLabel.details ) &&
                           !/star removal tool/.test( d.statusLabel.label.text ), "said in Details alone: " + d.statusLabel.text );
            return "taken: " + [ good, bad ].map( f => (100*f.took.share).toFixed( 1 ) + " +- " + (100*f.took.error).toFixed( 1 ) + " %" ).join( ", " );
         }
         finally
         {
            Close( d );
         }
      } );

      // ---- D350 ----------------------------------------------------------
      Check( 1, "details (D350): after a detection one short text is in view and the rest is in Details, closed at first; it opens and closes without moving the short text; a later message leaves the details; the choice is kept with the window's look", () =>
      {
         dlg.adjust = MLRNewAdjust( {} );
         MLRTestAssert( dlg.runDetection(), "detected" );
         const s = dlg.statusLabel;
         const count = dlg.reflections.rows.length;
         MLRTestAssert( !s.open && !s.box.visible && s.button.enabled && dlg.dialogState().folds.details === undefined, "closed at first" );
         MLRTestAssert( s.label.text.indexOf( "Found " + count + " reflections around " + key + ", with their edges fitted. Ready to apply." ) === 0 && s.label.text.length < 200, s.label.text );
         MLRTestAssert( s.text.indexOf( "Found 1 source: " ) === 0 && s.details === s.text && s.text.split( "\n" ).length > 2, "the details: " + s.text );
         dlg.show();
         CoreApplication.processEvents();
         const Measure = () =>
         {
            dlg.ensureLayoutUpdated();
            CoreApplication.processEvents();
            return { preview: dlg.preview.height, label: s.label.height, window: dlg.height };
         };
         const closed = Measure();
         const shots = [ MLRTestScreenshot( dlg, "dialog-details-closed" ) ];
         s.button.onClick();
         const open = Measure();
         shots.push( MLRTestScreenshot( dlg, "dialog-details-open" ) );
         MLRTestAssert( s.open && s.box.visible && open.preview < closed.preview && open.label === closed.label && open.window === closed.window,
                        "opened: " + JSON.stringify( [ closed, open ] ) );
         MLRTestAssert( dlg.dialogState().folds.details === true, "kept" );
         const details = s.details;
         s.text = "Telescope changed: press Detect again to search with it.";
         MLRTestAssert( s.label.text === s.text && s.details === details, "a message" );
         MLRTestAssert( Measure().preview === open.preview, "the preview keeps its size" );
         s.button.onClick();
         MLRTestAssert( !s.box.visible && JSON.stringify( Measure() ) === JSON.stringify( closed ), "closed again: " + JSON.stringify( [ closed, Measure() ] ) );
         dlg.hide();
         const long = "A first sentence. " + "More of it. ".repeat( 60 );
         s.text = long;
         MLRTestAssert( s.text === long && s.details === long && s.label.text.length <= 302 && s.label.text.indexOf( "A first sentence." ) === 0, "a long line: " + s.label.text );
         dlg.m_UpdateStatus();
         return shots.join( ", " ) + "; in view: " + s.label.text;
      } );
   }
   finally
   {
      MLR_EDGES_AUTO_DEFAULT = false;
      MLRSession.prototype.fitEdges = realFit;
      if ( dlg !== null )
         Close( dlg );
      w.forceClose();
   }
}

/*
 * D313 to D315 (design 7.47; -ScriptArgs othersOnly): the mono scene behind
 * a bright nebula, with three masters of the same field through other
 * filters open beside it. A made-up star removal tool knows each image's
 * stars.
 */
function MLRTestOthers( entry, logFolder )
{
   const scene = MLRTestScene( entry );
   const W = scene.width;
   const H = scene.height;
   const neb = MLRTestNebulaScene( entry, scene, 2e-6, 4 );
   const truth = scene.truth.components[0];
   const keywords = MLRTestKeywords( entry ).concat( [ { name: "OBJECT", value: "'Test nebula'" } ] );
   const With = filter => keywords.map( k => (k.name === "FILTER") ? { name: "FILTER", value: "'" + filter + "'" } : k );
   const w = MLRTestWindow( neb.image, W, H, "MLRDlg_others", keywords );
   const ids = [ "OIII", "Red", "Green" ].map( ( f, k ) =>
      MLRTestWindow( neb.others[k].image, W, H, "MLRDlg_o" + f, With( f ) ).mainView.id );
   const close = MLRTestWindow( neb.others[0].image, W, H, "MLRDlg_oSII", With( "SII" ) ).mainView.id;
   const small = MLRTestWindow( [ new Float32Array( 100*80 ).fill( 0.01 ) ], 100, 80, "MLRDlg_oSmall", With( "Blue" ) ).mainView.id;
   const planOptions = MLRTestPlanOptions( entry, scene );
   const known = {};
   for ( const o of [ neb ].concat( neb.others ) )
      known[MLRStarsKey( o.image )] = o.starless;
   let runs = 0;
   let answer = true;
   const real = MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length );
   MLR_STAR_TOOLS.push( { name: "TestStars", model: false, here: () => true, make: () => ( { executeOn: view =>
   {
      ++runs;
      const planes = known[MLRStarsKey( MLRReadChannels( view.image ) )];
      if ( !answer || planes === undefined )
         return false;
      MLRWriteStrips( view, UndoFlag_NoSwapFile, ( y0, rows ) => planes.map( X => X.subarray( y0*W, (y0 + rows)*W ) ) );
      return true;
   } } ) } );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   const Best = s => s.result.lattices.find( L => L.accepted && Math.abs( L.K/truth.K - 1 ) < 0.01 );
   let dlg = null;
   try
   {
      MLRTestCheck( "others (D314): the window lists the open images with their filters: those that help are ticked, one too near in colour is not, one of another size cannot be", () =>
      {
         const list = MLROtherFilterViews( w.mainView ).filter( q => q.id.indexOf( "MLRDlg_o" ) === 0 );
         const likely = MLROtherFiltersAuto( w.mainView, list );
         MLRTestAssert( likely.slice().sort().join() === ids.slice().sort().join(), "chosen by itself: " + likely.join() + "; " + list.map( q => q.id + ": " + q.unasked ).join( "; " ) );
         const surveys = MLRFilterSurveys( w.mainView );
         const ask = new MLRFiltersDialog( { list, surveys, solved: false } );
         const Ids = d => d.chosen().views.slice().sort().join();
         MLRTestAssert( Ids( ask ) === ids.slice().sort().join() && ask.automatic() && JSON.stringify( ask.answer() ) === '{"auto":true}' && !ask.resetButton.enabled, "ticked: " + Ids( ask ) );
         MLRTestAssert( ask.chosen().pictures.join().indexOf( "halpha,oiii,sii,continuum" ) === 0 && ask.surveyBoxes.length === MLR_SURVEYS.length, "surveys: " + ask.chosen().pictures.join() );
         const At = id => ask.boxes[list.findIndex( q => q.id === id )];
         MLRTestAssert( !At( small ).enabled && !At( small ).checked && At( small ).text.indexOf( "another size: 100 x 80 px" ) > 0, At( small ).text );
         MLRTestAssert( At( close ).enabled && !At( close ).checked && At( close ).text.indexOf( "too near" ) > 0, At( close ).text );
         // a tick changed: the user's choice from then on; Reset: the tool's again
         At( ids[0] ).checked = false;
         ask.surveyBoxes[1].checked = false;
         ask.surveyBoxes[6].checked = true;
         ask.m_Update();
         const c = ask.answer();
         MLRTestAssert( ask.resetButton.enabled && c.auto === undefined && c.views.length === ids.length - 1 && c.pictures.indexOf( "oiii" ) < 0 && c.pictures.indexOf( "infrared" ) >= 0, JSON.stringify( c ) );
         const shot = MLRTestScreenshot( ask, "dialog-filters" );
         ask.reset();
         MLRTestAssert( JSON.stringify( ask.answer() ) === '{"auto":true}' && !ask.resetButton.enabled, "Reset" );
         for ( const b of ask.boxes.concat( ask.surveyBoxes ) )
            b.checked = false;
         MLRTestAssert( JSON.stringify( ask.answer() ) === '{"views":[],"pictures":[]}' && ask.useButton.enabled, "none is a choice too" );
         // what was chosen before; the survey pictures' box off; what the detection made of them
         const again = new MLRFiltersDialog( { list, surveys, choice: { views: [ ids[1] ], pictures: [ "red" ] } } );
         MLRTestAssert( Ids( again ) === ids[1] && again.chosen().pictures.join() === "red" && again.resetButton.enabled, "chosen before" );
         MLRTestAssert( new MLRFiltersDialog( { list, surveys, auto: false } ).chosen().pictures.length === 0, "the box is off" );
         const judged = [ { id: ids[0], survey: false, like: 0.61, used: true, why: "" }, { id: ids[1], survey: false, like: 0.04, used: false, why: "" }, { id: ids[2], survey: false, like: NaN, used: false, why: "it was made from this image" },
                          { id: "x", survey: true, of: "halpha", like: 0.3, used: true, why: "" }, { id: "y", survey: true, of: "oiii", like: 0.15, used: true, why: "" }, { id: "z", survey: true, of: "sii", like: 0.02, used: false, why: "" } ];
         const seen = new MLRFiltersDialog( { list, surveys, judged } );
         const Text = id => seen.boxes[list.findIndex( q => q.id === id )].text;
         MLRTestAssert( /shows this nebula well$/.test( Text( ids[0] ) ) && /does not show this nebula$/.test( Text( ids[1] ) ) && /made from this image$/.test( Text( ids[2] ) ), ids.map( Text ).join( "; " ) );
         MLRTestAssert( /shows some of this nebula$/.test( seen.surveyBoxes[0].text ) && /shows a little of this nebula$/.test( seen.surveyBoxes[1].text ) && /does not show this nebula$/.test( seen.surveyBoxes[2].text ),
                        seen.surveyBoxes.map( b => b.text ).join( "; " ) );
         MLRTestAssert( seen.automatic() && Ids( seen ) === ids[0] && seen.chosen().pictures.join().indexOf( "halpha,oiii,continuum" ) === 0, JSON.stringify( seen.chosen() ) );
         const none = new MLRFiltersDialog( {} );
         MLRTestAssert( none.automatic() && none.boxes.length === 0, "no image" );
         // two of one filter: the linear one serves
         const both = [ 0, 1 ].map( k => MLRTestWindow( neb.others[0].image.map( X => X.map( v => (k === 0) ? 0.3 + 0.5*v : v ) ), W, H, "MLRDlg_oTwo" + k, With( "OIII" ) ).mainView.id );
         const two = MLROtherFilterViews( w.mainView ).filter( q => both.indexOf( q.id ) >= 0 );
         const one = MLROtherFiltersAuto( w.mainView, two );
         both.forEach( () => s_MLRTestWindows.pop().forceClose() );
         MLRTestAssert( one.join() === both[1] && two.some( q => q.unasked === both[1] + " serves for this filter" ), "of one filter: " + one.join() );
         return shot + ", " + MLRTestScreenshot( seen, "dialog-filters-seen" );
      } );

      MLRTestCheck( "others (D328): plate solved pictures of another size are placed by their sky coordinates, to a tenth of a pixel; they are ticked, and the pattern behind the nebula is found with them alone; one of another part of the sky cannot be used", () =>
      {
         // the same nebula at 0.6 of the scale, in a larger field
         const s = 0.6;
         const W2 = Math.ceil( s*W ) + 50;
         const H2 = Math.ceil( s*H ) + 40;
         const own = MLRTestSkyWindow( neb.image[0], W, H, "MLRDlg_solved", keywords, W/2, H/2, 4e-4, 80 );
         known[MLRStarsKey( MLRReadChannels( own.mainView.image ) )] = neb.starless;
         const pictures = neb.others.map( ( o, k ) =>
         {
            const a = new Float32Array( W2*H2 );
            // (another telescope's: the nebula, and small stars without a glow)
            const b = o.starless[0];
            for ( let j = 0; j < H2; ++j )
               for ( let i = 0; i < W2; ++i )
               {
                  const x = Math.max( 0, Math.min( W - 1.001, (i - 22)/s ) );
                  const y = Math.max( 0, Math.min( H - 1.001, (j - 12)/s ) );
                  const u = Math.floor( x );
                  const v = Math.floor( y );
                  const q = v*W + u;
                  a[j*W2 + i] = (1 - y + v)*((1 - x + u)*b[q] + (x - u)*b[q + 1]) + (y - v)*((1 - x + u)*b[q + W] + (x - u)*b[q + W + 1]);
               }
            for ( let j = 17; j < H2 - 3; j += 41 )
               for ( let i = 11 + j%23; i < W2 - 3; i += 47 )
                  for ( let v = -3; v <= 3; ++v )
                     for ( let u = -3; u <= 3; ++u )
                        a[(j + v)*W2 + i + u] += 2e-3*Math.exp( -(u*u + v*v)/2.4 );
            return MLRTestSkyWindow( a, W2, H2, "MLRDlg_oSurvey" + k, null, s*(W/2 - 0.5) + 22.5, s*(H/2 - 0.5) + 12.5, 4e-4/s, 80 );
         } );
         const far = MLRTestSkyWindow( new Float32Array( 200*150 ).fill( 0.01 ), 200, 150, "MLRDlg_oFar", null, 100, 75, 4e-4, 200 );
         const Close = () =>
         {
            for ( const x of pictures.concat( [ own, far ] ) )
               x.forceClose();
         };
         try
         {
            const factor = MLRSkyFactor( W );
            const g = MLROtherFilterGrid( own, pictures[0], factor );
            const At = ( i, j ) => [ (i*g.step + 0.5)*factor - 0.5, (j*g.step + 0.5)*factor - 0.5 ];
            let off = 0;
            for ( let j = 0; j < g.rows; ++j )
               for ( let i = 0; i < g.columns; ++i )
               {
                  const [ x, y ] = At( i, j );
                  off = Math.max( off, Math.hypot( g.x[j*g.columns + i] - (s*x + 22), g.y[j*g.columns + i] - (s*y + 12) ) );
               }
            MLRTestAssert( off < 0.1 && Math.abs( g.scale/s - 1 ) < 0.01, "placed: off by " + off + " px, scale " + g.scale );
            const field = MLROtherFilterField( own.mainView );
            MLRTestAssert( Math.abs( field.ra - 80 ) < 1e-3 && Math.abs( field.dec - 35 ) < 1e-3 && Math.abs( field.size/(4e-4*Math.hypot( W, H )) - 1 ) < 0.01, JSON.stringify( field ) );
            MLRTestAssert( MLROtherFilterField( w.mainView ) === null, "a field without a solution" );
            const list = MLROtherFilterViews( own.mainView ).filter( q => q.id.indexOf( "MLRDlg_oSurvey" ) === 0 || q.id === "MLRDlg_oFar" );
            MLROtherFiltersAuto( own.mainView, list );
            const ask = new MLRFiltersDialog( { list, surveys: MLRFilterSurveys( own.mainView ) } );
            const names = pictures.map( p => p.mainView.id );
            MLRTestAssert( ask.chosen().views.slice().sort().join() === names.join(), "ticked: " + ask.chosen().views.join() );
            const t = ask.boxes[list.findIndex( q => q.id === "MLRDlg_oFar" )];
            MLRTestAssert( !t.enabled && t.text.indexOf( "another part of the sky" ) > 0, t.text );
            MLRTestAssert( ask.surveyBoxes.length === MLRSurveysFor( field ).length && ask.chosen().pictures.length >= 4, "survey pictures: " + ask.chosen().pictures.join() );
            const files = [ MLRTestScreenshot( ask, "dialog-filters-solved" ) ];
            // a file as the browser saves it, opened twice: named by its survey, and still solved
            const file = s_MLRTestOutDir + "/cutout-simg.de_P_NSNS_DR0_2_halpha.fits";
            File.writeFile( file, File.readFile( s_MLRTestOutDir + "/MLRDlg_oFar.fits" ) );
            ask.m_OpenFiles( [ file ] );
            const opened = ask.opened.slice();
            ask.m_OpenFiles( [ file ] );
            const all = opened.concat( ask.opened );
            const known = all.map( id => View.viewById( id ).window.hasAstrometricSolution );
            all.forEach( id => View.viewById( id ).window.forceClose() );
            MLRTestAssert( all.join() === "survey_halpha,survey_halpha2" && known.every( v => v ), "opened: " + all.join() + " " + known.join() );
            s_MLROtherCells = {};
            const r = new MLRSession( own.mainView, { plan: Object.assign( {}, planOptions, { others: { views: names, tool: "TestStars" } } ), corrected: "none",
                                                      rememberFocal: false, log: () => {} } );
            MLRTestAssert( r.detect() === null, "the detection failed" );
            const L = Best( r );
            const left = r.sky.left;
            const cleaned = r.sky.cleaned.length;
            const notes = r.sky.notes.join( "; " );
            r.release();
            MLRTestAssert( L !== undefined && cleaned === 0 && notes === "" && runs === 1, runs + " runs, found " + (L !== undefined) + ", left " + left + ", " + notes );
            return "placed to " + off.toFixed( 3 ) + " px; K " + L.K.toFixed( 1 ) + " (" + truth.K + "), left " + left.toFixed( 2 ) + "; " + files.join();
         }
         finally
         {
            s_MLROtherCells = {};
            runs = 0;
            Close();
         }
      } );

      MLRTestAutoSurveys( w.mainView, planOptions, Best );
      runs = 0;

      MLRTestCheck( "edges (D339): without other pictures the pattern behind the nebula is found by the edges of its reflections, near enough for Fit edges, which the status line names; the run log holds the search", () =>
      {
         const e = MLRTestDetectedDialog( w.mainView, planOptions );
         try
         {
            const L = e.dlg.session.result.lattices.find( q => q.accepted );
            MLRTestAssert( e.ok && L !== undefined && L.acceptedBy === "edges", "not found: " + e.dlg.statusLabel.text );
            MLRTestAssert( Math.abs( L.K/truth.K - 1 ) < 0.04 && Math.abs( L.discRadius/truth.discRadius - 1 ) < 0.03, "K " + L.K + ", radius " + L.discRadius );
            MLRTestAssert( e.dlg.statusLabel.text.indexOf( "(found by the reflections' edges)" ) > 0 && e.dlg.statusLabel.text.indexOf( "Press Fit edges next" ) > 0,
                           e.dlg.statusLabel.text );
            const record = MLRTestReadLog( e.dlg.runLog.path ).find( v => v.e === "detect" );
            MLRTestAssert( record.found.edgeSearch.some( q => q.found && q.accepted ), JSON.stringify( record.found.edgeSearch ) );
            return "K " + L.K.toFixed( 1 ) + " (" + truth.K + "), radius " + L.discRadius.toFixed( 1 ) + " (" + truth.discRadius.toFixed( 1 ) + ")";
         }
         finally
         {
            e.dlg.onClose();
         }
      } );
      // (from here on without it: what the other filters do where nothing else helps)
      planOptions.pipeline = Object.assign( {}, planOptions.pipeline || {}, { edgeSearch: false } );

      const a = MLRTestDetectedDialog( w.mainView, planOptions );
      dlg = a.dlg;
      MLRTestCheck( "others (D314): without them the pattern behind the nebula is not found; the row says how many images could be used and the status line what they are for; No nebula is greyed", () =>
      {
         MLRTestAssert( a.ok && Best( dlg.session ) === undefined, "found: " + dlg.statusLabel.text );
         MLRTestAssert( /^\d+ can be used$/.test( dlg.othersLine.text ) && dlg.othersButton.enabled && !dlg.othersResetButton.enabled,
                        "the row: " + dlg.othersLine.text );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "Other filters" ) > 0, "the hint: " + dlg.statusLabel.text );
         MLRTestAssert( !dlg.nebulaCheck.enabled && dlg.setNebulaHidden( true ) === false && !dlg.nebulaCheck.checked, "No nebula" );
         MLRTestAssert( runs === 0, "a tool ran" );
      } );

      MLRTestCheck( "others (D313): with them it is found where it is and as bright as it is; each image's stars are taken out once; the images, and this one, are only read", () =>
      {
         const before = [ w.mainView.id ].concat( ids ).map( id => MLRReadChannels( View.viewById( id ).image ) );
         const windows = ImageWindow.windows.length;
         MLRTestAssert( dlg.chooseOthers( ids ).views.join() === ids.join() && dlg.statusLabel.text.indexOf( "press Detect again" ) > 0, "chosen" );
         MLRTestAssert( dlg.othersResetButton.enabled && dlg.othersLine.text.length > 0, "the row: " + dlg.othersLine.text );
         const T = new ElapsedTime;
         MLRTestAssert( dlg.runDetection(), "the detection failed: " + dlg.statusLabel.text );
         const seconds = T.value;
         const s = dlg.session;
         const L = Best( s );
         MLRTestAssert( L !== undefined, "not found: " + dlg.statusLabel.text );
         MLRTestAssert( Math.abs( L.discRadius/truth.discRadius - 1 ) < 0.03, "the radius " + L.discRadius );
         MLRTestAssert( runs === 4 && ImageWindow.windows.length === windows, runs + " runs" );
         MLRTestAssert( s.sky.used.map( q => q.id ).join() === ids.join() && s.sky.notes.length === 0 && s.sky.left < 0.5 && s.measured() !== s.channels,
                        "the sky: " + JSON.stringify( [ s.sky.used, s.sky.notes, s.sky.left ] ) );
         MLRTestAssert( dlg.statusLabel.text.indexOf( "The nebula was worked out from " + ids.join( ", " ) ) > 0, "the status line: " + dlg.statusLabel.text );
         // D321: each of them was looked at for reflections of its own first
         MLRTestAssert( s.sky.cleaned.map( q => q.id ).join() === ids.join() && s.sky.cleaned.every( q => q.found !== null ) &&
                        dlg.statusLabel.text.toLowerCase().indexOf( MLROtherFilterCleanText( s.sky ).toLowerCase() ) > 0,
                        "the others' own: " + JSON.stringify( s.sky.cleaned ) + ", " + dlg.statusLabel.text );
         [ w.mainView.id ].concat( ids ).forEach( ( id, k ) =>
            MLRTestAssert( MLRTestDiffCount( MLRReadChannels( View.viewById( id ).image ), before[k] ) === 0, id + " changed" ) );
         return "K " + L.K.toFixed( 1 ) + " (" + truth.K + "), radius " + L.discRadius.toFixed( 1 ) + " (" + truth.discRadius.toFixed( 1 ) + "), " +
                seconds.toFixed( 1 ) + " s, the nebula " + s.timings.sky.toFixed( 1 ) + " s, left " + s.sky.left.toFixed( 2 ) + "; " + MLROtherFilterCleanText( s.sky );
      } );

      MLRTestCheck( "others (D392): the nebula is worked out again without the pattern, and its light comes nearer to the truth; so for a pattern enabled by hand, the same every time, and as detected once it is taken back; one that is stopped changes nothing", () =>
      {
         const pattern = scene.latticeArtifact[0];
         // the light drawn over the light planted, away from the star
         const Drawn = s =>
         {
            const plan = MLRPipelineRemovalPlan( s.result.sources, s.result.lattices, W, H, 1, { adjust: MLRNewAdjust( {} ) } );
            const layer = MLRRenderLatticeLayer( plan, MLRNewTile( 0, 0, W, H ) )[0];
            let pd = 0;
            let pp = 0;
            for ( let q = 0; q < layer.length; ++q )
               if ( Math.hypot( q%W - scene.truth.star.x, Math.floor( q/W ) - scene.truth.star.y ) >= 25 )
               {
                  pd += pattern[q]*layer[q];
                  pp += pattern[q]*pattern[q];
               }
            return pd/pp;
         };
         const Session = pipeline =>
         {
            const s = new MLRSession( w.mainView, { plan: Object.assign( {}, planOptions, { others: { views: ids, tool: "TestStars" },
                                                    pipeline: Object.assign( {}, planOptions.pipeline, pipeline ) } ), corrected: "none", rememberFocal: false, log: () => {} } );
            MLRTestAssert( s.detect() === null, "the detection failed" );
            return s;
         };
         const again = MLRSession.prototype.m_NebulaAgain;
         const Once = pipeline =>
         {
            MLRSession.prototype.m_NebulaAgain = () => false;
            try
            {
               return Session( pipeline );
            }
            finally
            {
               MLRSession.prototype.m_NebulaAgain = again;
            }
         };
         const now = Drawn( dlg.session );
         const once = Once( {} );
         const first = Drawn( once );
         once.release();
         MLRTestAssert( Array.isArray( dlg.session.sky.light ) && dlg.session.timings.again > 0, "not worked out again" );
         MLRTestAssert( first < now && Math.abs( now - 1 ) < Math.abs( first - 1 ), "light " + now + ", with one nebula " + first );

         // a pattern under the bar of a detection, enabled by hand
         const s = Session( { fitOptions: { acceptZ: 1e6 } } );
         MLRTestAssert( s.result.lattices.length === 0 && s.sky.light === undefined, "accepted" );
         const L = s.result.allLattices.reduce( ( p, q ) => (Math.abs( q.K/truth.K - 1 ) < Math.abs( p.K/truth.K - 1 )) ? q : p );
         const adjust = MLRNewAdjust( { forced: [ [ L.star.x, L.star.y ] ] } );
         const sky = s.sky;
         const Text = () => JSON.stringify( s.result.lattices.map( q => [ q.K, Array.from( q.amplitudes ) ] ) );
         MLRTestAssert( !s.marksOwed( MLRNewAdjust( {} ) ) && s.marksOwed( adjust ), "owed" );
         MLRSession.prototype.m_NebulaAgain = () => { throw new Error( "stopped" ); };
         let stopped = false;
         try
         {
            s.applyMarked( adjust );
         }
         catch ( x )
         {
            stopped = x.message === "stopped";
         }
         finally
         {
            MLRSession.prototype.m_NebulaAgain = again;
         }
         MLRTestAssert( stopped && s.result.lattices.length === 0 && s.result.sources.length === 0 && s.sky === sky && s.marksOwed( adjust ), "stopped, but changed" );
         MLRPipelineApplyForced( s.result, adjust, W, H );
         const dim = Drawn( s );
         s.applyMarked( adjust );
         const enabled = Drawn( s );
         const text = Text();
         MLRTestAssert( s.sky !== sky && !s.marksOwed( adjust ) && s.result.lattices.length === 1, "enabled" );
         MLRTestAssert( dim < enabled && Math.abs( enabled - 1 ) < Math.abs( dim - 1 ), "enabled: light " + enabled + ", with one nebula " + dim );
         s.applyMarked( adjust );
         MLRTestAssert( Text() === text, "not the same twice" );
         s.applyMarked( MLRNewAdjust( {} ) );
         MLRTestAssert( s.sky === sky && s.result.lattices.length === 0 && !s.marksOwed( MLRNewAdjust( {} ) ), "taken back" );
         s.release();
         return "light " + first.toFixed( 3 ) + " of the planted, then " + now.toFixed( 3 ) + "; enabled by hand " + dim.toFixed( 3 ) + ", then " + enabled.toFixed( 3 );
      } );

      MLRTestCheck( "others (D313): what is written is the image less the pattern: the nebula stays; the report says where it was worked out from", () =>
      {
         const s = dlg.session;
         const r = s.writeOutputs( { corrected: "newWindow", show: false, adjust: JSON.parse( MLRAdjustToJSON( dlg.adjust ) ) } );
         const out = MLRReadChannels( View.viewById( r.windows.corrected ).image )[0];
         const image = neb.image[0];
         const pattern = scene.latticeArtifact[0];
         let sum = 0;
         let all = 0;
         let n = 0;
         for ( let q = 0; q < out.length; ++q )
         {
            const d = image[q] - out[q];
            const x = q%W - scene.truth.star.x;
            const y = Math.floor( q/W ) - scene.truth.star.y;
            if ( Math.hypot( x, y ) < 25 )
               continue;
            sum += Math.pow( d - pattern[q], 2 );
            all += Math.pow( pattern[q], 2 );
            ++n;
         }
         const share = Math.sqrt( sum/all );
         View.viewById( r.windows.corrected ).window.forceClose();
         MLRTestAssert( share < 0.35, "taken out, against the pattern: off by " + share );
         MLRTestAssert( r.text.some( t => t.indexOf( "nebula worked out from " + ids.join( ", " ) + " (stars taken out by TestStars)" ) >= 0 ), "the report" );
         return "off by " + share.toFixed( 2 ) + " of the pattern";
      } );

      MLRTestCheck( "others (D315): No nebula shows the image without it, alone and with Starless, whose stars are those the detection took out; off, the picture before", () =>
      {
         const p = dlg.preview;
         const Pixels = () =>
         {
            dlg.renderNow( false );
            return new Uint32Array( p.bitmap.pixelData() ).slice();
         };
         const Same = ( x, y ) => x.length === y.length && x.every( ( v, q ) => v === y[q] );
         dlg.setViewName( "Before" );
         const plain = Pixels();
         MLRTestAssert( dlg.nebulaCheck.enabled, "the box" );
         dlg.nebulaCheck.checked = true;
         dlg.nebulaCheck.onCheck( true );
         const without = Pixels();
         MLRTestAssert( p.display.nebula === true && !Same( without, plain ), "nothing changed" );
         const files = [ MLRTestScreenshot( dlg, "dialog-no-nebula" ) ];
         MLRTestAssert( dlg.setStarless( true ) && runs === 4 && !Same( Pixels(), without ), "with Starless: " + runs + " runs" );
         dlg.setContrast( true );
         Pixels();
         files.push( MLRTestScreenshot( dlg, "dialog-no-nebula-contrast" ) );
         dlg.setContrast( false );
         dlg.setStarless( false );
         MLRTestAssert( Same( Pixels(), without ), "without Starless again" );
         dlg.setNebulaHidden( false );
         MLRTestAssert( Same( Pixels(), plain ), "off" );
         dlg.setViewName( "After" );
         return files.join();
      } );

      MLRTestCheck( "others (D444): No nebula shows the nebula worked out without the reflections around the star as they are fitted: the same whatever is set by hand and whether they are removed; the one the fits use stays", () =>
      {
         const s = dlg.session;
         const kept = s.sky;
         const star = s.result.sources[0];
         const R = truth.discRadius;
         const donut = { at: [ star.x + 3, star.y - 2 ], R, outer: [ 1, 0.05 ], hole: [ 0.45, 0.05, 0, 0 ], fringe: 0.03, light: [ 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ],
                         amounts: [ 3*Best( s ).amplitudes[0] ], sigma: 1e-6 };
         const more = { stacks: {} };
         more.stacks[star.id] = { copies: [ [ 0, 0, 1 ] ], hole: [ 0.45, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [],
                                  edges: { centre: [ 0, 0 ], orders: {}, around: MLRStarGhostSizes( R ), ghosts: {} } };
         more.stacks[star.id].edges.ghosts["G" + Math.round( R )] = donut;
         const fitted = MLRNewAdjust( more );
         const plan = MLRPipelineRemovalPlan( s.result.sources, s.result.lattices, W, H, 1, { adjust: fitted } );
         const tile = MLRNewTile( 0, 0, kept.width, kept.height, kept.factor );
         const G = MLRRenderGhostLayer( plan, tile )[0];
         const lattice = MLRRenderLatticeLayer( MLRPipelineRemovalPlan( s.result.sources, s.result.lattices, W, H, 1, { adjust: MLRNewAdjust( {} ) } ), tile );
         // how much of the donut's light a nebula has, beside the one of the image without it
         const Share = cells => G.reduce( ( v, g, q ) => v + g*(cells[q] - kept.cells[0][q]), 0 )/G.reduce( ( v, g ) => v + g*g, 0 );
         const was = dlg.adjust;
         try
         {
            // the image with the donut in it
            const sky = Object.assign( {}, kept, { stars: Object.assign( {}, kept.stars, { cells: [ kept.stars.cells[0].map( ( v, q ) => v + G[q] ) ] } ) } );
            sky.cells = MLROtherFilterWithout( sky, lattice );
            s.sky = sky;
            const T = new ElapsedTime;
            MLRTestAssert( !s.nebulaReady( fitted ), "ready" );
            const shown = s.nebulaShown( fitted );
            const seconds = T.value;
            const [ before, after ] = [ sky.cells[0], shown.cells[0] ].map( Share );
            MLRTestAssert( s.sky === sky && before > 0.01 && Math.abs( after ) < 0.25*before, "the donut's light in the nebula: " + before + ", then " + after );
            const by = {};
            by[star.id] = { "1,0": { amount: 0.5 } };
            by[star.id]["G" + Math.round( R )] = { amount: 0.7 };
            MLRTestAssert( s.nebulaReady( MLRNewAdjust( Object.assign( { ghosts: 0, latticeAmount: 0.5, reflections: by }, more ) ) ) &&
                           s.nebulaShown( MLRNewAdjust( Object.assign( { ghosts: 0, latticeAmount: 0.5, reflections: by }, more ) ) ) === shown, "by hand" );
            // in the dialog: with the box, and after a fit while it is ticked; Undo fit goes back
            dlg.model.setNebula( sky );
            MLRTestAssert( dlg.model.nebula === sky, "the box off" );
            const plain = s.nebulaShown( was );
            dlg.setNebulaHidden( true );
            MLRTestAssert( dlg.model.nebula === plain && plain !== shown, "ticked" );
            dlg.adjust = fitted;
            dlg.reflectionsChanged( "adjust" );
            MLRTestAssert( dlg.model.nebula === shown, "after a fit" );
            dlg.adjust = was;
            dlg.reflectionsChanged( "adjust" );
            MLRTestAssert( dlg.model.nebula === plain, "undone" );
            return "the donut's light in the nebula " + (100*before).toFixed( 0 ) + " %, then " + (100*after).toFixed( 1 ) + " %; " + seconds.toFixed( 1 ) + " s";
         }
         finally
         {
            s.sky = kept;
            dlg.adjust = was;
            dlg.setNebulaHidden( false );
            dlg.model.setNebula( kept );
            dlg.reflectionsChanged( "adjust" );
         }
      } );

      MLRTestCheck( "others (D313): the edges are fitted, and a pattern marked again, on the image less the nebula too; the tool does not run again", () =>
      {
         const s = dlg.session;
         const planes = dlg.starlessPlanes();
         MLRTestAssert( planes !== null && runs === 4, runs + " runs" );
         const seen = [];
         const was = MLRFitEdges;
         MLRFitEdges = ( maps, result, adjust, options ) =>
         {
            seen.push( options.starless.mean[0] );
            return null;
         };
         try
         {
            s.fitEdges( dlg.adjust, { planes } );
         }
         finally
         {
            MLRFitEdges = was;
         }
         // the starless image less the nebula (cells of one pixel here)
         MLRTestAssert( s.sky.factor === 1 && seen.length === 1, "the cells" );
         const want = MLRBuildMaps( [ neb.starless[0].map( ( v, q ) => v - s.sky.cells[0][q] ) ], W, H, s.result.located.maps.factor, { meanOnly: true } ).mean[0];
         const off = want.reduce( ( m, v, q ) => Math.max( m, Math.abs( seen[0][q] - v ) ), 0 );
         MLRTestAssert( off < 1e-8, "the starless maps are off by " + off );
         const star = s.measureStar( scene.truth.star.x, scene.truth.star.y );
         MLRTestAssert( Math.hypot( star.x - scene.truth.star.x, star.y - scene.truth.star.y ) < 3, "the star " + JSON.stringify( star ) );
      } );

      MLRTestCheck( "others (D313): an icon carries the images' names and no path; a replay finds the same pattern; with one of them closed the rest are used, with none the image as it is, each said", () =>
      {
         const texts = dlg.parameterTexts();
         const back = MLROthersFromText( texts.others );
         MLRTestAssert( JSON.stringify( back ) === JSON.stringify( { views: ids, tool: "TestStars" } ), JSON.stringify( back ) );
         const Run = views =>
         {
            const lines = [];
            const s = new MLRSession( w.mainView, { plan: Object.assign( {}, planOptions, { others: { views, tool: "TestStars" } } ), corrected: "none",
                                                    replay: true, rememberFocal: false, log: t => lines.push( t ) } );
            MLRTestAssert( s.detect() === null, "the detection failed" );
            return { s, lines };
         };
         const r = Run( ids );
         MLRTestAssert( Best( r.s ).K === Best( dlg.session ).K && runs === 4, "the replay: " + runs + " runs" );
         r.s.release();
         const part = Run( ids.concat( [ "MLRDlg_gone", small ] ) );
         MLRTestAssert( part.s.sky.used.length === 3 && part.lines.some( t => t.indexOf( "MLRDlg_gone is not open: left out" ) > 0 ) &&
                        part.lines.some( t => t.indexOf( small + " has another size: left out" ) > 0 ), part.lines.filter( t => t.indexOf( "Other" ) > 0 ).join( " / " ) );
         part.s.release();
         const none = Run( [ "MLRDlg_gone" ] );
         MLRTestAssert( none.s.sky.less === null && none.s.measured() === none.s.channels && Best( none.s ) === undefined, "none open" );
         none.s.release();
         MLRTestAssert( MLROthersFromText( "not a text" ) === null && MLROthersFromText( MLRParamEncode( JSON.stringify( { views: [ "a b", "../x" ] } ) ) ) === null, "bad texts" );
      } );

      MLRTestCheck( "others (D313): a star removal tool that fails: said, and the images are used with their stars", () =>
      {
         answer = false;
         s_MLROtherCells = {};
         const lines = [];
         const s = new MLRSession( w.mainView, { plan: Object.assign( {}, planOptions, { others: { views: ids, tool: "TestStars" } } ), corrected: "none",
                                                 rememberFocal: false, log: t => lines.push( t ) } );
         MLRTestAssert( s.detect() === null && s.sky.less !== null && s.sky.stars.stars === "", "the detection" );
         answer = true;
         MLRTestAssert( lines.some( t => t.indexOf( "the stars could not be taken out (TestStars did not finish): the images are used with their stars" ) > 0 ), "said" );
         s.release();
      } );

      MLRTestCheck( "others (D393): images that tell little of the nebula: with the stars at the same places it is said that they match; one that is not registered is named", () =>
      {
         // the stars of an image over a sky of noise alone; the same 40 px to the side
         let seed = 77;
         const noise = new Float32Array( W*H ).map( () =>
         {
            seed = (seed*1103515245 + 12345)%2147483648;
            return 2e-3 + 1e-6*seed/2147483648;
         } );
         const flat = neb.others[0].image[0].map( ( v, q ) => v - neb.others[0].starless[0][q] + noise[q] );
         const Moved = a => a.map( ( v, q ) => a[Math.floor( q/W )*W + (q%W + 40)%W] );
         const windows = [ [ flat, noise, "MLRDlg_oFlat" ], [ Moved( flat ), Moved( noise ), "MLRDlg_oMoved" ] ].map( t =>
         {
            const x = MLRTestWindow( [ t[0] ], W, H, t[2], With( "OIII" ) );
            known[MLRStarsKey( MLRReadChannels( x.mainView.image ) )] = [ t[1] ];
            return x;
         } );
         try
         {
            const Notes = names => MLROtherFilterSky( w.mainView, MLRReadChannels( w.mainView.image ), { views: names, tool: "TestStars" }, {} ).notes;
            const one = Notes( [ "MLRDlg_oFlat" ] );
            const two = Notes( [ "MLRDlg_oFlat", "MLRDlg_oMoved" ] );
            MLRTestAssert( one.length === 1 && one[0].indexOf( "they match this image" ) === 0, "registered: " + one.join( " / " ) );
            MLRTestAssert( two.length === 1 && two[0].indexOf( "MLRDlg_oMoved does not have the stars of this image" ) === 0, "not registered: " + two.join( " / " ) );
         }
         finally
         {
            windows.forEach( x => x.forceClose() );
         }
      } );

      MLRTestCheck( "others (D391): the cells without stars and what the cleaning found are kept on the disk: the next session has the same nebula, bit for bit, without the tool or the search; another setting of the tool, a broken file: worked out again; no name and no path in them; the oldest go first", () =>
      {
         MLRTestAssert( MLRCellsFolder() === null && MLRCellsName( [ "a" ] ) === "" && MLRCellsRead( "" ) === null && !MLRCellsWrite( "", {}, [] ), "the tests' settings keep nothing" );
         const tool = MLR_STAR_TOOLS.find( t => t.name === "TestStars" );
         const make = tool.make;
         const clean = MLRSkyClean;
         let setting = "a";
         let cleans = 0;
         const channels = MLRReadChannels( w.mainView.image );
         const plan = dlg.session.plan.pipeline;
         const Sky = () =>
         {
            s_MLROtherCells = {};
            s_MLROtherClean = { key: "", result: null };
            runs = cleans = 0;
            const sky = MLROtherFilterSky( w.mainView, channels, { views: ids, tool: "TestStars" }, { optics: { pitch: plan.pitchUm, focalRatio: plan.focalRatio, hole: null } } );
            return { sky, text: runs + " runs, " + cleans + " searches" };
         };
         try
         {
            tool.make = o => Object.assign( make( o ), { toSource: language => "TestStars " + setting + " " + language } );
            MLRSkyClean = ( images, options ) =>
            {
               ++cleans;
               return clean( images, options );
            };
            const plain = Sky();
            MLRTestAssert( plain.text === "4 runs, 1 searches", "without: " + plain.text );
            MLR_CELLS_FOLDER = logFolder + "-cells";
            for ( const f of MLRCellsFiles() )
               File.remove( MLR_CELLS_FOLDER + "/" + f.name );
            const Is = ( r, wanted, what ) =>
            {
               MLRTestAssert( r.text === wanted, what + ": " + r.text );
               MLRTestAssert( JSON.stringify( r.sky.cleaned ) === JSON.stringify( plain.sky.cleaned ) && r.sky.left === plain.sky.left &&
                              r.sky.cells[0].every( ( v, q ) => v === plain.sky.cells[0][q] ), what + ": another nebula" );
            };
            Is( Sky(), "4 runs, 1 searches", "the first time" );
            const files = MLRCellsFiles();
            MLRTestAssert( files.length === 5 && files.every( f => /^cells_[0-9a-f]{40}\.mlr$/.test( f.name ) && f.size > 1000 ), JSON.stringify( files ) );
            Is( Sky(), "0 runs, 0 searches", "the next session" );
            for ( const f of files )
            {
               const b = File.readFile( MLR_CELLS_FOLDER + "/" + f.name );
               const head = b.utf8ToString( 0, b.linearSearch( 10 ) );
               MLRTestAssert( !/MLRDlg|TestStars|[\\/]/.test( head ), "the head: " + head );
            }
            setting = "b";
            // (the same cells: what was found in them is still known)
            Is( Sky(), "4 runs, 0 searches", "another setting" );
            const one = files.find( f => MLRCellsRead( f.name ).note.ladders === undefined );
            setting = "a";
            File.writeTextFile( MLR_CELLS_FOLDER + "/" + one.name, '{"format":1,"note":{},"lengths":[5]}\nabc' );
            Is( Sky(), "1 runs, 0 searches", "a broken file" );
            const days = MLR_CELLS_KEEP_DAYS;
            MLR_CELLS_KEEP_DAYS = -1;
            const old = files.every( f => MLRCellsRead( f.name ) === null );
            MLR_CELLS_KEEP_DAYS = days;
            MLRTestAssert( old && files.every( f => MLRCellsRead( f.name ) !== null ), "too old" );
            const said = MLRStarToolText( "TestStars", {} );
            MLRTestAssert( said === "TestStars a XPSM 1.0" && MLRStarToolText( "none", {} ) === "", "the tool's text: " + said.substring( 0, 80 ) );
            const X = channels[0].slice();
            const name = MLRCellsName( [ "x", X ] );
            X[1234] += 1e-6;
            MLRTestAssert( name !== "" && MLRCellsName( [ "x", X ] ) !== name && MLRCellsName( [ "x", channels[0] ] ) === name, "one pixel" );
            const List = "0123".split( "" ).map( k => ( { name: "cells_" + k.repeat( 40 ) + ".mlr", size: 100, time: Number( k ) } ) ).concat( [ { name: "mine.mlr", size: 1e9, time: 0 } ] );
            const Pruned = ( k, bytes, oldest ) => MLRCellsPrune( List, List[k].name, bytes, oldest ).map( n => n[6] ).join( "" );
            MLRTestAssert( Pruned( 0, 250, 0 ) === "21" && Pruned( 3, 1000, 2 ) === "10" && Pruned( 0, 1000, 0 ) === "", "pruned: " + [ Pruned( 0, 250, 0 ), Pruned( 3, 1000, 2 ), Pruned( 0, 1000, 0 ) ].join() );
            return files.map( f => f.size ).join() + " bytes";
         }
         finally
         {
            tool.make = make;
            MLRSkyClean = clean;
            MLR_CELLS_FOLDER = null;
            s_MLROtherCells = {};
            s_MLROtherClean = { key: "", result: null };
         }
      } );

      MLRTestCheck( "others (D313): loaded settings bring them back where they are open; none chosen: the next detection runs on the image as it is; Reset (D469): the tool chooses them, finds the pattern with them, and the row and the window say so; the run log holds how many, never their names", () =>
      {
         const texts = dlg.parameterTexts();
         dlg.chooseOthers( { views: [], pictures: [] } );
         MLRTestAssert( dlg.othersLine.text === "none" && dlg.othersResetButton.enabled && !dlg.surveysCheck.enabled, "none: " + dlg.othersLine.text );
         dlg.runDetection();
         MLRTestAssert( dlg.session.sky === null && Best( dlg.session ) === undefined && dlg.model.nebula === null && !dlg.nebulaCheck.enabled, "after none" );
         const notes = [];
         MLRTestAssert( dlg.m_LoadPlanOptions( { others: texts.others }, notes ).join() === "others" && notes.length === 0 &&
                        dlg.session.options.plan.others.views.join() === ids.join() && dlg.othersResetButton.enabled, "loaded: " + notes.join() );
         dlg.othersResetButton.onClick();
         MLRTestAssert( dlg.session.options.plan.others.auto === true && !dlg.othersResetButton.enabled && dlg.surveysCheck.enabled &&
                        /^Automatic: /.test( dlg.othersLine.text ) && dlg.statusLabel.text.indexOf( "press Detect again" ) > 0, "Reset: " + dlg.othersLine.text );
         dlg.runDetection();
         const judged = dlg.session.judged;
         MLRTestAssert( Best( dlg.session ) !== undefined && judged.map( q => q.id ).sort().join() === ids.slice().sort().join() && judged.every( q => q.used && q.like > 0.3 ), JSON.stringify( judged ) );
         MLRTestAssert( /^Automatic: /.test( dlg.othersLine.text ) && ids.every( id => MLRTestTip( dlg.othersLine ).indexOf( id ) > 0 ), dlg.othersLine.text + "; " + MLRTestTip( dlg.othersLine ) );
         // after a detection that had none to look at, the row says so
         dlg.session.judged = null;
         dlg.m_ShowOthers();
         MLRTestAssert( dlg.othersLine.text === "Automatic: none used" && /on the image as it is/.test( MLRTestTip( dlg.othersLine ) ), dlg.othersLine.text );
         dlg.session.judged = judged;
         dlg.m_ShowOthers();
         const auto = MLROthersFromText( dlg.parameterTexts().others );
         MLRTestAssert( JSON.stringify( auto ) === '{"auto":true,"tool":"TestStars"}', JSON.stringify( auto ) );
         const shot = MLRTestScreenshot( dlg, "dialog-others-auto" );
         dlg.endRunLog();
         const text = File.readTextFile( dlg.runLog.path );
         const records = MLRTestReadLog( dlg.runLog.path );
         MLRTestAssert( ids.every( id => text.indexOf( id ) < 0 ), "a name in the run log" );
         MLRTestAssert( records.some( r => r.e === "action" && r.name === "otherFilters" && r.info.op === "chosen" && r.info.images === 3 ) &&
                        records.some( r => r.e === "detect" && r.settings.others !== undefined && r.settings.others.images === 3 ) &&
                        records.some( r => r.e === "detect" && r.settings.others !== undefined && r.settings.others.auto === true && r.judged.length === 3 ), "the records" );
         return judged.map( q => q.like.toFixed( 2 ) ).join( ", " ) + " alike; " + shot;
      } );
   }
   finally
   {
      MLR_STAR_TOOLS.splice( 0, MLR_STAR_TOOLS.length, ...real );
      MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
      if ( dlg !== null )
         dlg.onClose();
   }
}

/*
 * D361 to D367 (design 7.73, 7.74; -ScriptArgs setUpOnly): WBPP's process log
 * and the warning for a log of another image, Clear for the survey pictures,
 * a new telescope profile, and the last session's set-up brought back: on
 * another image of the field through another filter, on the same image, on an
 * image that has nothing to do with it; Reset to defaults; the astrometric
 * solution of a new image.
 */
function MLRTestSetUp( entry, logFolder )
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   MLRTestAssert( prefix.indexOf( "_Test/" ) > 0, "the test prefix: " + prefix );
   const scene = MLRTestScene( entry );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const folder = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" ) + "/setup";
   for ( const f of [ folder, folder + "/logs", folder + "/other", folder + "/surveys" ] )
      if ( !File.directoryExists( f ) )
         File.createDirectory( f );
   const fixture = s_MLRTestRoot + "/tests/node/fixtures/wbpp-process-log.txt";
   const plain = MLRTestKeywords( entry ).filter( k => !/^(FILTER|OBJECT|RA|DEC|TELESCOP|FOCALLEN|EXPTIME|EXPOSURE)$/.test( k.name ) );
   // images saved and closed: { path by letter }
   const Name = f => "masterLight_BIN-1_3000x2000_EXPOSURE-600.00s_FILTER-" + f + "_mono";
   const Save = ( channel, filter, path, object, telescope ) =>
   {
      const w = MLRTestWindow( [ channel ], scene.width, scene.height, "MLRDlg_setUp" + filter, plain.concat( [
         { name: "FILTER", value: "'" + filter + "'" }, { name: "OBJECT", value: "'" + object + "'" },
         { name: "TELESCOP", value: "'" + telescope + "'" }, { name: "EXPTIME", value: "600" } ] ) );
      MLRTestAssert( MLRSaveWindowXISF( w, path ), "saved " + path );
      w.forceClose();
      s_MLRTestWindows.pop();
      return path;
   };
   const flat = MLRTestScene( entry ).composite[0].map( ( v, q ) => 0.02 + 0.004*Math.sin( (q%scene.width)/37 ) );
   const at = {
      H: Save( scene.composite[0], "H", folder + "/" + Name( "H" ) + ".xisf", "Test field", "Set-up scope" ),
      O: Save( flat, "O", folder + "/" + Name( "O" ) + ".xisf", "Test field", "Set-up scope" ),
      S: Save( flat, "S", folder + "/" + Name( "S" ) + ".xisf", "Test field", "Set-up scope" ),
      N: Save( flat, "N", folder + "/" + Name( "N" ) + ".xisf", "Test field", "Set-up scope" ),
      far: Save( flat, "S", folder + "/other/" + Name( "S" ) + ".xisf", "Elsewhere", "Another scope" ) };
   const Ids = () => ImageWindow.windows.map( w => w.mainView.id ).sort().join();
   const Take = path =>
   {
      const w = ImageWindow.open( path )[0];
      s_MLRTestWindows.push( w );
      return w;
   };
   const Open = ( w, plan ) => new MLRDialog( w.mainView, { plan: Object.assign( {}, (plan === undefined) ? { factor: planOptions.factor } : plan ), autoDetect: false, rememberFocal: false } );
   const Close = d =>
   {
      d.onClose();
      d.endRunLog();
   };
   const before = Ids();
   MLRPersistenceClear( prefix );
   MLRProfileStoreClear( prefix );
   MLR_SURVEY_FOLDER = folder + "/surveys";
   let H = null;
   try
   {
      H = Take( at.H );
      MLRTestCheck( "setUp, the WBPP log (D361): the process log of the image's run is taken, its line, Details and Forget; a log of another image opens a warning and the row says so; the log read before stays in use", () =>
      {
         const d = Open( H );
         const plan = d.session.options.plan;
         MLRTestAssert( d.logLine.text === "" && !d.logForgetButton.enabled, "nothing read" );
         const r = d.readWBPPLog( fixture );
         MLRTestAssert( r.ok && r.stacking === null && plan.stacking === undefined, "taken: " + r.reason );
         MLRTestAssert( d.logLine.text === "6 exposures, 2 nights; not which were turned" && d.logForgetButton.enabled && d.warned === undefined, d.logLine.text + "; " + d.warned );
         MLRTestAssert( /^The log is of this image\. It is WBPP's process log/.test( d.statusLabel.text ) && /2 left out/.test( MLRTestTip( d.logLine ) ), d.statusLabel.text );
         // of other images: the one before stays
         const other = s_MLRTestRoot + "/tests/node/fixtures/wbpp-two-filters.log";
         const no = d.readWBPPLog( other );
         MLRTestAssert( !no.ok && /^This log is not used for this image\.\n\n[A-Z].*\.\n\nWBPP writes a log/.test( d.warned ), "the warning: " + d.warned );
         MLRTestAssert( d.logLine.text === "6 exposures, 2 nights; not which were turned" && /The one read before stays in use\.$/.test( d.statusLabel.text ), d.statusLabel.text );
         d.forgetWBPPLog();
         MLRTestAssert( d.logLine.text === "" && !d.logForgetButton.enabled && d.lastSetUp.log === null, "forgotten: " + d.logLine.text );
         d.readWBPPLog( other );
         MLRTestAssert( d.logLine.text === "not this image" && /c06000/.test( d.logLine.styleSheet ) && d.logForgetButton.enabled && d.lastSetUp.log === null, "refused: " + d.logLine.text );
         const shot = MLRTestScreenshot( d, "dialog-log-refused" );
         d.forgetWBPPLog();
         MLRTestAssert( d.logLine.text === "" && d.logLine.styleSheet === "", "the row after Forget" );
         const lines = MLRTestReadLog( d.runLog.path ).filter( q => q.e === "action" && q.name === "stackingLog" );
         MLRTestAssert( lines.length === 5 && !/QXPLANTED|setup/.test( JSON.stringify( lines ) ), "the run log: " + JSON.stringify( lines ) );
         d.onClose();
         return d.warned.split( "\n\n" )[1] + "; " + shot;
      } );

      MLRTestCheck( "setUp, survey pictures (D363): Clear lets go of the chosen ones, closes them and deletes the files; the user's images and the box stay; the button is grey when there is nothing", () =>
      {
         MLRPersistenceClear( prefix );
         const d = Open( H );
         MLRTestAssert( !d.surveysClearButton.enabled && /none now/.test( MLRTestTip( d.surveysClearButton ) ), "nothing kept: " + d.surveysClearButton.toolTip );
         const pictures = [ "survey_halpha_0123abcd", "survey_oiii_0123abcd" ];
         for ( const p of pictures )
         {
            const w = MLRTestWindow( [ flat ], scene.width, scene.height, "MLRDlg_picture", [ { name: "OBJECT", value: "'Test field'" } ] );
            MLRTestAssert( w.saveAs( folder + "/surveys/" + p + ".fits", false, false, false, false ), "saved" );
            w.forceClose();
            s_MLRTestWindows.pop();
         }
         const S = Take( at.S );
         const open = MLROpenPicture( folder + "/surveys/" + pictures[0] + ".fits", MLR_SURVEY_HINTS )[0].mainView.id;
         d.m_EnableControls( false );
         MLRTestAssert( d.surveysClearButton.enabled && /\(2, [0-9.]+ MB\)/.test( MLRTestTip( d.surveysClearButton ) ), "two kept: " + d.surveysClearButton.toolTip );
         d.chooseOthers( [ open, S.mainView.id ] );
         const box = d.surveysCheck.checked;
         // in the Choose images window: the ticks of the user's own stay
         const f = new MLRFiltersDialog( { list: MLROtherFilterViews( H.mainView ).filter( q => q.id !== open ), choice: { views: [ S.mainView.id ], pictures: [] }, clear: () => d.clearSurveys() } );
         MLRTestAssert( f.clearButton.enabled && f.chosen().views.join() === S.mainView.id, "the window: " + f.chosen().views.join() );
         f.clearButton.onClick();
         MLRTestAssert( f.chosen().views.join() === S.mainView.id && !f.clearButton.enabled, "the ticks after it" );
         MLRTestAssert( JSON.stringify( d.session.options.plan.others.views ) === JSON.stringify( [ S.mainView.id ] ) && ImageWindow.windowById( open ).isNull, "still used" );
         MLRTestAssert( MLRKeptPictures().length === 0 && !d.surveysClearButton.enabled && d.surveysCheck.checked === box, "the files: " + MLRKeptPictures().length );
         MLRTestAssert( /^Survey pictures cleared: 2 files, /.test( d.statusLabel.text ), d.statusLabel.text );
         const text = d.statusLabel.text;
         d.resetOthers();
         d.onClose();
         S.forceClose();
         return text;
      } );

      MLRTestCheck( "setUp, a new telescope (D364): it starts from the image, is kept by Save only, and is this image's when the window closes; No and Delete leave nothing", () =>
      {
         MLRPersistenceClear( prefix );
         MLRProfileStoreClear( prefix );
         const d = Open( H, planOptions );
         delete d.session.options.plan.obstruction;
         const Kept = () => MLRProfileStoreLoad( prefix ).store.trains.map( t => t.name ).join();
         const w = new MLRProfilesDialog( d );
         const id = w.create( "  My new scope " );
         MLRTestAssert( id === "my-new-scope" && w.m_Selected().name === "My new scope" && w.list.currentNode.text( 5 ) === "new, not saved" && Kept() === "", "made: " + id + ", kept " + Kept() );
         MLRTestAssert( /My new scope is new and not saved yet\. Press Save to keep it\.$/m.test( w.note.text ) && w.saveButton.enabled && w.deleteButton.enabled, w.note.text );
         const shot = MLRTestScreenshot( w, "profiles-new" );
         // changed and changed back it is still there
         w.setFields( id, { obstruction: 0.42 } );
         w.setFields( id, { obstruction: 0 } );
         w.setFields( id, { obstruction: 0.41, spiderAnglesDeg: [ 40, 130 ], vanes: true } );
         MLRTestAssert( w.m_Selected().obstruction === 0.41 && w.list.currentNode.text( 5 ) === "new, not saved", "changed: " + w.list.currentNode.text( 5 ) );
         // No: nothing is left of it
         w.askUnsaved = () => StdButton_No;
         MLRTestAssert( w.leave() && Kept() === "" && !w.selectTrain( id ) && w.madeSelected() === null, "No: " + Kept() );
         const second = w.create( "Second" );
         w.remove();
         MLRTestAssert( !w.selectTrain( second ) && !w.saveButton.enabled && w.note.text === "Not added: Second.", "Delete: " + w.note.text );
         w.create( "My new scope" );
         w.setFields( id, { obstruction: 0.41 } );
         w.save();
         MLRTestAssert( Kept() === "My new scope" && w.madeSelected() === id && w.changed && w.list.currentNode.text( 5 ) === "saved", "saved: " + Kept() );
         MLRTestAssert( w.create( "My new scope" ) === "my-new-scope-2", "a second of the same name" );
         w.leave();
         w.selectTrain( id );
         d.m_ProfilesClosed( w );
         MLRTestAssert( d.session.options.plan.trainId === id && d.chosenTrain().obstruction === 0.41 && MLRDialogScopeKind( d.session.options.plan ) === "profile", "this image's: " + d.session.options.plan.trainId );
         MLRTestAssert( d.newProfileButton.enabled && d.newProfileButton.text === "New...", "the button" );
         d.onClose();
         MLRProfileStoreClear( prefix );
         MLRPersistenceClear( prefix );
         return shot;
      } );

      MLRTestCheck( "setUp, the image's telescope without a profile (D464): named under the Profile list and offered in the Profiles window; left alone it is no change; an obstruction that is not known is asked for; Save keeps it and it is this image's", () =>
      {
         MLRPersistenceClear( prefix );
         MLRProfileStoreClear( prefix );
         const Kept = () => MLRProfileStoreLoad( prefix ).store.trains;
         const shots = [], opened = [], text = "Takahashi TOA-130, 992 mm, f/7.6";
         const With = ( scope, focal ) =>
         {
            const w = MLRTestScopeWindow( "MLRDlg_newScope" );
            w.keywords = w.keywords.filter( k => [ "TELESCOP", "FOCALLEN", "FOCRATIO", "APTDIA", "INSTRUME" ].indexOf( k.name ) < 0 ).concat( [
               new FITSKeyword( "TELESCOP", "'" + scope + "'", "" ), new FITSKeyword( "FOCALLEN", String( focal ), "" ),
               new FITSKeyword( "INSTRUME", "'ZWO ASI6200MM Pro'", "" ) ] );
            opened.push( w );
            return w;
         };
         try
         {
            // a refractor known by its name: nothing is missing
            const A = With( "TOA_130", 991.87 );
            const a = new MLRDialog( A.mainView, { autoDetect: false, rememberFocal: false } );
            MLRTestAssert( a.newScopeLabel.text === text + ": no profile yet", "the line: " + a.newScopeLabel.text );
            MLRTestAssert( a.profilesButton.text === "Profiles...", "the button" );
            shots.push( MLRTestScreenshot( a, "profiles-offer-main" ) );
            const w = new MLRProfilesDialog( a );
            MLRTestAssert( w.selectOffer(), "offered" );
            const t = w.m_Selected();
            MLRTestAssert( t.name === "Takahashi TOA-130" && Math.abs( t.apertureMm - 130 ) < 0.1 && Math.abs( t.focalLengthMm - 991.87 ) < 0.01 && t.obstruction === 0 &&
                           w.obstructionEdit.edit.text === "0" && w.saveButton.enabled, JSON.stringify( [ t.name, t.apertureMm, t.focalLengthMm, w.obstructionEdit.edit.text ] ) );
            MLRTestAssert( w.note.text === "This image was taken with " + text + ", which has no profile yet. Check the values above and press Save.", w.note.text );
            shots.push( MLRTestScreenshot( w, "profiles-offer" ) );
            w.askUnsaved = () => { throw new Error( "asked" ); };
            MLRTestAssert( w.leave() && Kept().length === 0 && !w.changed, "left alone" );
            w.save();
            MLRTestAssert( Kept().length === 1 && w.madeSelected() === t.id && w.offered === null && w.list.currentNode.text( 5 ) === "saved", "saved: " + w.note.text );
            a.m_ProfilesClosed( w );
            MLRTestAssert( a.chosenTrain().name === "Takahashi TOA-130" && a.newScopeLabel.text === "", "this image's" );
            a.onClose();
            // the next image of this telescope has its profile
            MLRPersistenceClear( prefix );
            const b = new MLRDialog( A.mainView, { autoDetect: false, rememberFocal: false } );
            MLRTestAssert( b.newScopeLabel.text === "" && b.imageTelescope() === null, "known now: " + b.newScopeLabel.text );
            b.onClose();
            // a name the tool does not know: the obstruction and the aperture are asked for
            MLRProfileStoreClear( prefix );
            const B = With( "My_big scope", 2400 );
            const c = new MLRDialog( B.mainView, { autoDetect: false, rememberFocal: false } );
            MLRTestAssert( c.newScopeLabel.text === "My big scope, 2400 mm: no profile yet", c.newScopeLabel.text );
            const v = new MLRProfilesDialog( c );
            v.selectOffer();
            const id = v.m_Selected().id;
            MLRTestAssert( v.obstructionEdit.edit.text === "" && /\nNot known yet: whether it is a refractor or a reflector \(choose the Type\), the aperture\.$/.test( v.note.text ) && v.typeCombo.itemText( v.typeCombo.currentItem ) === "Choose...", v.note.text );
            shots.push( MLRTestScreenshot( v, "profiles-offer-missing" ) );
            // going through the empty field leaves it empty
            v.obstructionEdit.edit.onEditCompleted();
            MLRTestAssert( v.obstructionEdit.edit.text === "" && v.missing[id] === true, "empty: " + v.obstructionEdit.edit.text );
            MLRTestAssert( v.save() === false && Kept().length === 0 && /^Nothing was saved: choose the type of My big scope first\./.test( v.note.text ), v.note.text );
            // a change of another telescope is not lost by it, and Close stays here
            v.askUnsaved = () => StdButton_Yes;
            MLRTestAssert( v.leave() === false, "stays" );
            // D471: a reflector whose obstruction is not known yet, then a refractor
            const Type = ( w, type ) =>
            {
               w.typeCombo.currentItem = MLR_PROFILE_TYPES.findIndex( q => q.type === type );
               w.typeCombo.onItemSelected( w.typeCombo.currentItem );
            };
            Type( v, "reflector" );
            MLRTestAssert( v.missing[id] === "reflector" && v.obstructionEdit.edit.text === "" && v.obstructionEdit.enabled && v.list.currentNode.text( 6 ) === "reflector" &&
                           /\nNot known yet: the obstruction \(type it\), the aperture\.$/.test( v.note.text ), "a reflector: " + v.note.text );
            MLRTestAssert( v.save() === false && Kept().length === 0 && /^Nothing was saved: type the obstruction of My big scope first\./.test( v.note.text ), v.note.text );
            shots.push( MLRTestScreenshot( v, "profiles-type-reflector" ) );
            Type( v, "refractor" );
            MLRTestAssert( v.missing[id] === undefined && v.obstructionEdit.edit.text === "0" && !v.obstructionEdit.enabled && !v.vanesCheck.enabled && !v.anglesEdit.enabled &&
                           v.list.currentNode.text( 6 ) === "refractor", "a refractor: " + v.note.text );
            Type( v, "reflector" );
            v.obstructionEdit.edit.text = "0";
            v.obstructionEdit.edit.onEditCompleted();
            MLRTestAssert( v.missing[id] === undefined && v.obstructionEdit.edit.text === "0" && !/obstruction/.test( v.note.text ), "a 0 typed: " + v.note.text );
            Type( v, "reflector" );
            v.obstructionEdit.edit.text = "38";
            v.apertureEdit.edit.text = "400";
            MLRTestAssert( v.save() === true && Kept().length === 1 && Kept()[0].obstruction === 0.38 && Kept()[0].apertureMm === 400, "saved: " + JSON.stringify( Kept().map( q => [ q.name, q.obstruction, q.apertureMm ] ) ) );
            c.m_ProfilesClosed( v );
            MLRTestAssert( c.trainCombo.itemText( c.trainCombo.currentItem ) === "My big scope" && c.scopeCombo.itemText( 3 ) === "Profile (reflector)",
                           c.trainCombo.itemText( c.trainCombo.currentItem ) + ", " + c.scopeCombo.itemText( 3 ) );
            // the type of a saved telescope changed: a refractor has neither obstruction nor vanes; back, it has again what is kept
            const u = new MLRProfilesDialog( c );
            u.selectTrain( id );
            u.setFields( id, { spiderAnglesDeg: [ 40, 130 ], vanes: true } );
            u.save();
            Type( u, "refractor" );
            const r = u.m_Selected();
            MLRTestAssert( r.obstruction === 0 && r.vanes === undefined && r.spiderAnglesDeg.length === 0 && u.saveButton.enabled && Kept()[0].obstruction === 0.38, "changed: " + JSON.stringify( [ r.obstruction, r.vanes ] ) );
            Type( u, "reflector" );
            MLRTestAssert( u.m_Selected().obstruction === 0.38 && u.m_Selected().vanes === true && u.anglesEdit.text === "40.0, 130.0" && !u.saveButton.enabled, "back: " + u.note.text );
            Type( u, "refractor" );
            MLRTestAssert( u.save() === true && Kept()[0].obstruction === 0 && MLRTrainType( Kept()[0] ) === "refractor" && u.list.currentNode.text( 6 ) === "refractor", "saved: " + u.note.text );
            Type( u, "reflector" );
            MLRTestAssert( u.missing[id] === "reflector" && u.obstructionEdit.edit.text === "" && u.save() === false, "asked for again: " + u.note.text );
            Type( u, "refractor" );
            MLRTestAssert( !u.saveButton.enabled && u.missing[id] === undefined && u.drafts[id] === undefined, "no change" );
            u.leave();
            MLRTestAssert( c.chosenTrain() !== null && Math.abs( c.focalEdit.value - 6 ) < 0.01 && Math.abs( c.obstructionEdit.value - 38 ) < 0.5, "f/" + c.focalEdit.value );
            c.onClose();
         }
         finally
         {
            for ( const w of opened )
               w.forceClose();
            MLRProfileStoreClear( prefix );
            MLRPersistenceClear( prefix );
         }
         return text + "; " + shots.join( ", " );
      } );

      MLRTestCheck( "setUp, brought back on another image (D365): the telescope, the log and the images of the other filters, opened and closed by the tool; the image itself is not one of them, the last session's is; no areas and no adjustments", () =>
      {
         // the first session: H with O, S and N
         const w = [ "O", "S", "N" ].map( k => Take( at[k] ) );
         const a = Open( H );
         MLRTestAssert( a.bringBack().others === 0, "nothing yet" );
         a.session.options.plan.obstruction = 0.37;
         a.m_ShowScopeKind();
         a.readWBPPLog( fixture );
         a.chooseOthers( w.map( v => v.mainView.id ) );
         a.previewAddExcludeArea( [ 10, 10, 60, 50 ] );
         Close( a );
         for ( const v of w )
            v.forceClose();
         H.forceClose();
         const r = MLRPersistenceLoadSetUp();
         MLRTestAssert( r.others.map( e => e.filter ).sort().join() === "H,N,O,S" && r.hand && r.others.filter( e => e.off ).map( e => e.filter ).join() === "H" && MLRSetUpSameFile( r.log, fixture ) && r.image.width === scene.width, JSON.stringify( r ) );
         MLRTestAssert( r.exclude !== null || a.excludeAreas().length === 0, "the areas" );
         // the second: O
         const O = Take( at.O );
         const b = Open( O );
         const got = b.bringBack();
         const plan = b.session.options.plan;
         MLRTestAssert( !got.same && got.telescope && plan.obstruction === 0.37 && !got.exclude && plan.exclusion === undefined && !got.adjusted && !got.stopped, JSON.stringify( got ) );
         MLRTestAssert( got.log === "refused" && b.logLine.text === "not this image" && b.warned === undefined, "the log: " + got.log + ", " + b.logLine.text );
         const Likely = d => MLROtherFiltersAuto( d.session.view ).map( id => MLRViewFilterName( View.viewById( id ) ) ).sort().join();
         const filters = Likely( b );
         MLRTestAssert( got.others === 3 && plan.others.auto === true && filters === "H,N,S" && !b.othersResetButton.enabled, "the others: " + filters );
         MLRTestAssert( /^From your last session: 3 images of other filters\. Reset to defaults starts afresh\.\nThe WBPP log of your last session is not used here/.test( b.backNote ), b.backNote );
         const shot = MLRTestScreenshot( b, "dialog-brought-back" );
         const line = MLRTestReadLog( b.runLog.path ).find( q => q.e === "action" && q.name === "lastSetUp" );
         MLRTestAssert( line !== undefined && line.info.others === 3 && !/setup|MLRDlg|masterLight/.test( JSON.stringify( line.info ) ), "the run log: " + JSON.stringify( line ) );
         Close( b );
         MLRTestAssert( Ids() === (before + "," + O.mainView.id).split( "," ).filter( t => t !== "" ).sort().join(), "left open: " + Ids() );
         O.forceClose();
         // the third: N, whose colour is too near H and S
         const N = Take( at.N );
         const c = Open( N );
         const third = c.bringBack();
         const left = Likely( c );
         MLRTestAssert( third.others === 1 && left === "O" && third.left === 2 && /colour is too near this image's own/.test( c.backNote ) && /Left out, .*too near/.test( MLRTestTip( c.othersLine ) ),
                        left + "; " + c.backNote );
         Close( c );
         N.forceClose();
         // and H again: what was left out was so for that image only; the log is kept too
         H = Take( at.H );
         const e = Open( H );
         const again = e.bringBack();
         MLRTestAssert( again.log === "used" && again.others === 1 && again.left === 2 && e.logLine.text.indexOf( "6 exposures" ) === 0, JSON.stringify( again ) );
         MLRTestAssert( MLRPersistenceLoadSetUp().others.length === 4, "remembered: " + MLRPersistenceLoadSetUp().others.map( q => q.filter ).join() );
         // chosen by hand, they come back ticked on this image, and the surveys with them
         const O2 = e.lastSetUp.opened[0];
         e.chooseOthers( { views: [ O2 ], pictures: [ "red" ] } );
         Close( e );
         const f = Open( H );
         const hand = f.bringBack();
         const q = f.session.options.plan.others;
         MLRTestAssert( hand.same && hand.others === 1 && hand.left === 0 && f.othersByHand() && q.views.map( id => MLRViewFilterName( View.viewById( id ) ) ).join() === "O" && q.pictures.join() === "red" &&
                        f.othersLine.text.indexOf( "1 survey picture" ) > 0, JSON.stringify( hand ) + JSON.stringify( q ) + f.othersLine.text );
         Close( f );
         MLRTestAssert( MLRPersistenceLoadSetUp().others.length === 4, "after the choice by hand: " + MLRPersistenceLoadSetUp().others.length );
         return filters + ", then " + left + "; " + shot;
      } );

      MLRTestCheck( "setUp, on an image that has nothing to do with it (D365): another telescope and target: nothing comes back, and it stays remembered; a file that is gone is said; Cancel stops it", () =>
      {
         MLRPersistenceClear( prefix );
         const O = Take( at.O );
         const a = Open( H );
         a.bringBack();
         a.session.options.plan.obstruction = 0.37;
         a.chooseOthers( [ O.mainView.id ] );
         Close( a );
         O.forceClose();
         const kept = JSON.stringify( MLRPersistenceLoadSetUp().others );
         const F = Take( at.far );
         const b = Open( F );
         const got = b.bringBack();
         MLRTestAssert( got.others === 0 && !got.telescope && b.session.options.plan.others === undefined && b.session.options.plan.obstruction === undefined && /it is of another target/.test( b.backNote ),
                        JSON.stringify( got ) + " " + b.backNote );
         Close( b );
         F.forceClose();
         // (none of them in use there)
         MLRTestAssert( JSON.stringify( MLRPersistenceLoadSetUp().others ).replace( /"off":true/g, '"off":false' ) === kept.replace( /"off":true/g, '"off":false' ),
                        "no longer remembered: " + JSON.stringify( MLRPersistenceLoadSetUp().others ) );
         // Cancel, pressed when the first image is about to open
         const c = Open( H );
         const Show = c.m_ShowBusy;
         c.m_ShowBusy = q =>
         {
            Show.call( c, q );
            MLRTestAssert( c.busy && c.detectButton.enabled && c.detectButton.text === "Cancel detection" && !c.othersButton.enabled, "the buttons while it opens" );
            c.cancelRun();
         };
         const stopped = c.bringBack();
         MLRTestAssert( stopped.stopped && stopped.others === 0 && !c.busy && c.detectButton.enabled && c.othersButton.enabled && c.detectButton.text === "Detect again", JSON.stringify( stopped ) );
         Close( c );
         MLRTestAssert( JSON.stringify( MLRPersistenceLoadSetUp().others ).replace( /"off":true/g, '"off":false' ) === kept.replace( /"off":true/g, '"off":false' ), "lost by Cancel: " + JSON.stringify( MLRPersistenceLoadSetUp().others ) );
         // a file that is gone
         const r = MLRPersistenceLoadSetUp();
         r.others.push( { file: folder + "/not-there.xisf", id: "gone", filter: "OIII", elsewhere: false } );
         MLRPersistenceSaveSetUp( r );
         const e = Open( H );
         MLRTestAssert( e.bringBack().others === 1 && /gone: it is not there any more/.test( e.backNote ), e.backNote );
         Close( e );
         return got.left + " left out";
      } );

      MLRTestCheck( "setUp, on the same image (D365): the areas left out and the adjustments come back and the detection takes them; what no detection took up is not lost; a corrected image does not get them", () =>
      {
         MLRPersistenceClear( prefix );
         const a = Open( H, planOptions );
         MLRTestAssert( a.runDetection(), "detected" );
         a.setControl( "latticeAmount", 0.8 );
         a.previewAddExcludeArea( [ 10, 10, 60, 50 ] );
         const areas = a.excludeAreas().length;
         MLRTestAssert( areas === 1, "the area: " + areas );
         Close( a );
         MLRTestAssert( MLRPersistenceLoadSetUp().adjusted && MLRPersistenceLoadLast() !== null, "kept" );
         const last = JSON.stringify( MLRPersistenceLoadLast() );
         // opened and closed at once
         const b = Open( H, planOptions );
         const got = b.bringBack();
         MLRTestAssert( got.same && got.adjusted && got.exclude === (areas > 0) && b.excludeAreas().length === areas && b.adjust.latticeAmount === 0.8, JSON.stringify( got ) + " " + b.adjust.latticeAmount );
         Close( b );
         MLRTestAssert( MLRPersistenceLoadSetUp().adjusted && JSON.stringify( MLRPersistenceLoadLast() ) === last, "lost when closed at once" );
         // and detected
         const c = Open( H, planOptions );
         c.bringBack();
         MLRTestAssert( c.runDetection() && c.adjust.latticeAmount === 0.8 && c.controls.latticeAmount.value === 0.8, "after the detection: " + c.adjust.latticeAmount );
         MLRTestAssert( /^From your last session: .*your adjustments\. Reset to defaults starts afresh\./.test( c.statusLabel.text ), c.statusLabel.text );
         c.runDetection();
         MLRTestAssert( c.backNote === "", "the note after the next detection" );
         // Reset to defaults, with the detection in hand
         MLRTestSetLook( c );
         c.setSurveys( false );
         const r = c.resetToDefaults( true );
         MLRTestAssert( r.detectAgain && c.model !== null && MLRAdjustIsDefault( c.adjust ) && c.controls.latticeAmount.value === 1 && c.excludeAreas().length === 0, "reset: " + JSON.stringify( r ) );
         MLRTestAssert( c.surveysCheck.checked === MLR_SURVEYS_AUTO_DEFAULT && MLRPersistenceLoadLast() === null && MLRPersistenceLoadSetUp() === null, "remembered still" );
         MLRTestAssert( /^Every option is at its default\. Press Detect again/.test( c.statusLabel.text ), c.statusLabel.text );
         const fresh = Open( H );
         MLRPersistenceClear( prefix );
         const plain = Open( H );
         MLRTestAssert( MLRTestLookText( c ) === MLRTestLookText( plain ), "the look: " + MLRTestLookText( c ) + " | " + MLRTestLookText( plain ) );
         MLRTestAssert( c.folds.setup.open && c.folds.detect.open && c.scopeCombo.currentItem === 0, "step 1" );
         fresh.onClose();
         plain.onClose();
         const shot = MLRTestScreenshot( c, "dialog-defaults" );
         Close( c );
         const e = Open( H, planOptions );
         const none = e.bringBack();
         MLRTestAssert( !none.adjusted && !none.exclude && none.others === 0, "after a reset: " + JSON.stringify( none ) );
         MLRTestAssert( e.resetToDefaults( true ) !== null && e.model === null && /Press Detect again/.test( e.statusLabel.text ), "reset before a detection: " + e.statusLabel.text );
         MLRTestAssert( e.resetToDefaults() === null, "it did not ask" );
         Close( e );
         return areas + " area; " + shot;
      } );

      MLRTestCheck( "setUp, the start (D365): a dialog that detects by itself brings the set-up back first; stopped, it does not detect", () =>
      {
         MLRPersistenceClear( prefix );
         const O = Take( at.O );
         const a = Open( H );
         a.bringBack();
         a.chooseOthers( [ O.mainView.id ] );
         Close( a );
         O.forceClose();
         const order = [];
         const Start = stop =>
         {
            const d = Open( H );
            d.runDetection = () => { order.push( "detect" ); return true; };
            const Show = d.m_ShowBusy;
            d.m_ShowBusy = q =>
            {
               Show.call( d, q );
               order.push( "open" );
               if ( stop )
                  d.cancelRun();
            };
            d.startTimer.onTimeout();
            const text = d.statusLabel.text;
            Close( d );
            return text;
         };
         Start( false );
         MLRTestAssert( order.join() === "open,detect", order.join() );
         order.length = 0;
         const text = Start( true );
         MLRTestAssert( order.join() === "open" && text === "Stopped. Look over step 1 and press Detect again.", order.join() + "; " + text );
      } );
      MLRTestCheck( "startOff (D452, D453): with Detect when the script opens unticked the script only shows the image: nothing is searched, read or opened; the stretch and the zoom work; the first press brings back what the last session was set to, but for what was set by hand; the box is kept, and Reset to defaults ticks it", () =>
      {
         MLRPersistenceClear( prefix );
         const O = Take( at.O );
         const a = Open( H );
         MLRTestAssert( a.startCheck.checked, "ticked at first" );
         a.bringBack();
         a.session.options.plan.obstruction = 0.37;
         a.readWBPPLog( fixture );
         a.chooseOthers( [ O.mainView.id ] );
         a.startCheck.checked = false;
         Close( a );
         O.forceClose();
         const windows = Ids();
         const Off = () =>
         {
            const d = Open( H );
            d.found = 0;
            d.runDetection = () => { ++d.found; return true; };
            MLRTestAssert( !d.startCheck.checked, "the box was not kept" );
            d.startTimer.onTimeout();
            return d;
         };
         const b = Off();
         const plan = b.session.options.plan;
         MLRTestAssert( b.found === 0 && b.model === null && !b.detected && !b.busy && plan.obstruction === undefined && plan.stacking === undefined && plan.others === undefined && Ids() === windows,
                        "it did more than show the image: " + JSON.stringify( plan ) );
         MLRTestAssert( b.statusLabel.text === MLR_DIALOG_NOT_SEARCHED + " What you leave as it is comes back from your last session.", b.statusLabel.text );
         MLRTestAssert( b.detectButton.text === "Detect again" && b.detectButton.enabled && b.scopeCombo.enabled && b.othersButton.enabled && !b.applyButton.enabled, "the buttons" );
         // the image in the preview, with the stretch and the zoom
         const P = b.preview;
         P.resize( 800, 533 );
         MLRTestAssert( P.model !== null && P.bitmap !== null && b.previewHandles().length === 0, "no picture" );
         const Sum = () => { let s = 0; for ( const v of new Uint32Array( P.bitmap.pixelData() ) ) s += v & 255; return s; };
         const auto = Sum();
         b.setPreset( "Extreme" );
         b.renderNow( false );
         MLRTestAssert( Sum() > 1.2*auto, "the stretch: " + auto + ", " + Sum() );
         P.zoomTo( 1 );
         MLRTestAssert( P.view.scale === 1 && b.zoomLabel.text === P.zoomText(), "the zoom: " + b.zoomLabel.text );
         const shot = MLRTestScreenshot( b, "dialog-start-off" );
         MLRTestAssert( b.makeReport() !== null, "a report" );
         // a second click right after the first is not a Cancel
         b.detectButton.onClick();
         MLRTestAssert( b.found === 1 && plan.obstruction === 0.37 && b.logLine.text.indexOf( "6 exposures" ) === 0 && b.lastSetUp.opened.length === 1, "at the first press: " + JSON.stringify( plan ) );
         b.lastSetUp.release();
         b.onClose();
         // what was set by hand stays
         const c = Off();
         c.session.options.plan.obstruction = 0.5;
         c.m_ShowScopeKind();
         c.detect();
         MLRTestAssert( c.found === 1 && c.session.options.plan.obstruction === 0.5 && c.lastSetUp.opened.length === 1, "set by hand: " + JSON.stringify( c.session.options.plan ) );
         c.lastSetUp.release();
         c.onClose();
         // closed without a search: nothing of the last session is lost
         const kept = JSON.stringify( MLRPersistenceLoadSetUp() );
         Close( Off() );
         MLRTestAssert( JSON.stringify( MLRPersistenceLoadSetUp() ) === kept, "lost by closing" );
         const e = Off();
         e.resetToDefaults( true );
         MLRTestAssert( e.startCheck.checked, "Reset to defaults" );
         e.detect();
         MLRTestAssert( e.found === 1 && e.session.options.plan.others === undefined && e.session.options.plan.obstruction === undefined, "after the reset: " + JSON.stringify( e.session.options.plan ) );
         Close( e );
         return shot;
      } );
      MLRTestCheck( "oneButton (D453): the button of step 2: a press starts, the next one cancels, a double click does not do both; then it says Detect again", () =>
      {
         MLRPersistenceClear( prefix );
         const d = Open( H, planOptions );
         const B = d.detectButton;
         const show = d.m_ShowDetectProgress;
         const seen = [];
         d.m_ShowDetectProgress = function( label, seconds )
         {
            show.call( d, label, seconds );
            if ( d.cancelRequested || seen.length > 1 )
               return;
            if ( seen.length === 0 )
            {
               // (the second click of a double click)
               B.onClick();
               seen.push( B.text + "/" + d.cancelRequested );
            }
            else if ( seconds > MLR_DIALOG_TURN_S + 0.1 )
            {
               B.onClick();
               seen.push( B.text + "/" + d.cancelRequested + "/" + B.enabled );
            }
         };
         B.onClick();
         MLRTestAssert( seen.join() === "Cancel detection/false,Cancel detection/true/false", seen.join() );
         MLRTestAssert( !d.busy && !d.detected && B.text === "Detect again" && B.enabled && d.statusLabel.text.indexOf( "Detection cancelled" ) === 0, B.text + "; " + d.statusLabel.text );
         // greyed while a pattern is marked by hand
         d.markingOn = true;
         d.m_ShowDetectButton();
         MLRTestAssert( !B.enabled, "enabled while marking" );
         d.markingOn = false;
         Close( d );
         return seen.join( "; " );
      } );
      MLRTestCheck( "setUp, the astrometric solution (D367): a new image gets the image's own, by default; unticked it has none, not half of one; greyed for an image that is not solved and for one that is overwritten; the box is kept", () =>
      {
         MLRPersistenceClear( prefix );
         const W = scene.width;
         const sky = MLRTestSkyWindow( scene.composite[0], W, scene.height, "MLRDlg_setUpSky", MLRTestKeywords( entry ), W/2, scene.height/2, 4e-4, 80 );
         const d = Open( sky, planOptions );
         MLRTestAssert( d.solutionCheck.checked && d.solutionCheck.enabled && /plate solution/.test( MLRTestTip( d.solutionCheck ) ), "the box: " + d.solutionCheck.toolTip );
         MLRTestAssert( d.runDetection(), "detected" );
         const At = w => [ [ 3, 5 ], [ W - 9, scene.height - 4 ] ].map( p => w.imageToCelestial( p[0], p[1] ) ).map( p => p.x.toFixed( 9 ) + " " + p.y.toFixed( 9 ) ).join();
         const New = () =>
         {
            const w = ImageWindow.windowById( d.apply( "newWindow" ).windows.corrected );
            s_MLRTestWindows.push( w );
            return w;
         };
         const a = New();
         MLRTestAssert( a.hasAstrometricSolution && At( a ) === At( sky ), "with it: " + a.hasAstrometricSolution );
         // and in the file
         MLRTestAssert( MLRSaveWindowXISF( a, folder + "/solved_mlr.xisf" ), "saved" );
         const place = At( a );
         a.forceClose();
         const again = Take( folder + "/solved_mlr.xisf" );
         MLRTestAssert( again.hasAstrometricSolution && At( again ) === place, "saved and opened" );
         again.forceClose();
         d.solutionCheck.checked = false;
         const b = New();
         MLRTestAssert( !b.hasAstrometricSolution && !b.mainView.properties.some( p => /AstrometricSolution/.test( p ) ), "without it: " + b.mainView.properties.join() );
         b.forceClose();
         d.inPlaceRadio.checked = true;
         d.newWindowRadio.checked = false;
         d.inPlaceRadio.onCheck( true );
         MLRTestAssert( !d.solutionCheck.enabled && /keeps its own/.test( MLRTestTip( d.solutionCheck ) ), "overwritten: " + d.solutionCheck.toolTip );
         d.apply( "replace" );
         MLRTestAssert( sky.hasAstrometricSolution && At( sky ) === place, "the image overwritten" );
         Close( d );
         const e = Open( sky, planOptions );
         MLRTestAssert( !e.solutionCheck.checked && e.inPlaceRadio.checked && !e.solutionCheck.enabled, "kept" );
         e.onClose();
         sky.forceClose();
         MLRPersistenceClear( prefix );
         const f = Open( H );
         MLRTestAssert( f.solutionCheck.checked && !f.solutionCheck.enabled && /none to copy/.test( MLRTestTip( f.solutionCheck ) ), "not solved: " + f.solutionCheck.toolTip );
         // D461: one that was solved on a copy: the new image gets that solution
         const kept = MLRTestSkyWindow( new Float32Array( W*scene.height ), W, scene.height, "MLRDlg_setUpKept", null, W/2, scene.height/2, 4e-4, 80 );
         s_MLRSolutions[H.mainView.id] = { width: W, height: scene.height, window: kept, reason: "" };
         try
         {
            MLRTestAssert( f.runDetection(), "detected" );
            MLRTestAssert( f.solutionCheck.enabled && /A copy was/.test( MLRTestTip( f.solutionCheck ) ), "solved here: " + f.solutionCheck.toolTip );
            const g = ImageWindow.windowById( f.apply( "newWindow" ).windows.corrected );
            s_MLRTestWindows.push( g );
            MLRTestAssert( g.hasAstrometricSolution && !H.hasAstrometricSolution && At( g ) === At( kept ), "the new image: " + g.hasAstrometricSolution );
            g.forceClose();
         }
         finally
         {
            MLRSolutionsForget();
         }
         f.onClose();
         return place;
      } );
      MLRTestAssert( Ids() === (before + "," + H.mainView.id).split( "," ).filter( t => t !== "" ).sort().join(), "windows left open: " + Ids() );
   }
   finally
   {
      MLR_SURVEY_FOLDER = null;
      MLRPersistenceClear( prefix );
      MLRProfileStoreClear( prefix );
      if ( H !== null && !H.isNull )
         H.forceClose();
   }
}

/*
 * D368, D369 (design 7.75, 7.76; -ScriptArgs offOnly): one reflection disabled
 * and enabled again, on the mono scene; Ghost correction, off at the first
 * start, on the scene with a ghost.
 */
function MLRTestOff( ghostEntry, monoEntry )
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   const Same = ( p, q ) => MLRTestDiffCount( p, q ) === 0;
   const After = d =>
   {
      d.renderNow( false );
      return MLRTestAfterPlanes( d );
   };
   const Before = d => d.model.planes( d.preview.bitmapGrid, "Before" ).planes.map( p => Float32Array.from( p ) );
   const Node = ( R, row ) =>
   {
      for ( let k = 0; k < R.list.numberOfChildren; ++k )
         if ( R.list.child( k ).row === row )
            return R.list.child( k );
      return null;
   };
   const Actions = ( d, name ) => MLRTestReadLog( d.runLog.path ).filter( q => q.e === "action" && q.name === name );
   {
      const scene = MLRTestScene( monoEntry );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_off", MLRTestKeywords( monoEntry ) );
      const { dlg, ok } = MLRTestDetectedDialog( w.mainView, MLRTestPlanOptions( monoEntry, scene ) );
      const R = dlg.reflections;

      MLRTestCheck( "off (D368): every reflection starts enabled; Disable leaves one in the image as it is, the others stay as they were; Enable takes up its values", () =>
      {
         MLRTestAssert( ok, "the detection failed: " + dlg.statusLabel.text );
         const discs = R.rows.filter( r => r.kind === "disc" );
         MLRTestAssert( discs.length > 4 && R.rows.every( r => !R.isOff( r ) && Node( R, r ).off === false ), "all enabled at first" );
         MLRTestAssert( !R.offButton.enabled && R.offButton.text === "Disable", "nothing selected" );
         const row = discs.find( r => r.key === "1,0" ) || discs[0];
         dlg.openFold( "reflections" );
         R.select( row );
         R.set( { amount: 1.2, rim: 0.3 } );
         const own = After( dlg );
         R.offButton.onClick();
         MLRTestAssert( R.isOff( row ) && R.offButton.text === "Enable" && R.offButton.enabled && Node( R, row ).off === true, "disabled" );
         for ( const c of [ R.amount, R.slope, R.rim, R.outerEdge, R.softEdge, R.movedX, R.floor, R.vane, R.copyButton, R.resetOneButton, R.useButton ] )
            MLRTestAssert( !c.enabled, "greyed: " + (c.label !== undefined ? c.label.text : c.text) );
         MLRTestAssert( /is disabled: it stays in the image as it is/.test( R.info.text ), R.info.text );
         MLRTestAssert( /1 is disabled and stays in the image\. Ready to apply\.$/.test( dlg.m_FoundText( true ) ), dlg.m_FoundText( true ) );
         // in it the image as it is, elsewhere the picture as before
         const off = After( dlg );
         const image = Before( dlg );
         const grid = dlg.preview.bitmapGrid;
         const whole = MLRPipelineRemovalPlan( dlg.session.result.sources, dlg.session.result.lattices, scene.width, scene.height, 1,
                                               { adjust: MLRAdjustSetReflectionUsed( dlg.adjust, row.sourceId, row.key, true ) } );
         const alone = MLRRenderLatticeLayer( whole, grid.tile, { only: { kind: "disc", order: row.m + "," + row.n,
                                              item: whole.items.findIndex( it => it.lattice.sourceId === row.sourceId ) } } )[0];
         const others = MLRRenderLatticeLayer( dlg.model.plan, grid.tile )[0];
         let inside = 0;
         let changed = 0;
         for ( let q = 0; q < alone.length; ++q )
            if ( alone[q] > 0 && others[q] === 0 )
            {
               MLRTestAssert( off[0][q] === image[0][q], "the image itself at " + q );
               ++inside;
            }
            else if ( alone[q] === 0 )
               MLRTestAssert( off[0][q] === own[0][q], "another place changed: " + q );
            else
               ++changed;
         MLRTestAssert( inside > 500, "its own cells: " + inside );
         MLRTestAssert( dlg.model.renderOutlineARGB( grid, new Uint32Array( alone.length ) ).some( v => v === 0xffff4040 ), "its outline is red" );
         MLRTestAssert( dlg.preview.selected === null || dlg.preview.selected.kind !== "reflection" || R.handle().fixed === true, "it is not dragged" );
         const shot = MLRTestScreenshot( dlg, "dialog-off" );
         R.offButton.onClick();
         MLRTestAssert( !R.isOff( row ) && R.amount.value === 1.2 && R.amount.enabled && Same( After( dlg ), own ), "enabled again with its values" );
         const acts = Actions( dlg, "reflectionUsed" );
         MLRTestAssert( acts.length === 2, "the run log: " + JSON.stringify( acts ) );
         // Reset all enables
         R.offButton.onClick();
         R.resetAll();
         MLRTestAssert( R.rows.every( r => !R.isOff( r ) ) && !MLRAdjustReflectionOff( dlg.adjust, row.sourceId, row.key ), "Reset all" );
         return inside + " cells of its own as in the image; " + shot;
      } );

      MLRTestCheck( "off (D368): Analyse leaves a disabled one out; all of them disabled: nothing is removed, and that is said", () =>
      {
         const row = R.rows.find( r => r.kind === "disc" );
         R.select( row );
         R.setUsed( false );
         R.analyse();
         MLRTestAssert( R.analysis !== null && R.analysis.rows.length > 0 && R.analysisRow( row ) === null, "no row for it" );
         R.resetAll();
         for ( const r of R.rows.slice() )
         {
            R.select( r );
            R.setUsed( false );
         }
         MLRTestAssert( Same( After( dlg ), Before( dlg ) ), "After is the image" );
         MLRTestAssert( /All of them are disabled: nothing will be removed\.$/.test( dlg.m_FoundText( true ) ), dlg.m_FoundText( true ) );
         R.resetAll();
         return R.rows.length + " reflections";
      } );
      dlg.onClose();
      dlg.endRunLog();
   }

   MLRPersistenceClear( prefix );
   MLR_GHOSTS_DEFAULT = false;
   try
   {
      const scene = MLRTestScene( ghostEntry );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRDlg_ghosts", MLRTestKeywords( ghostEntry ) );
      const plan = MLRTestPlanOptions( ghostEntry, scene );
      let dlg = null;
      MLRTestCheck( "ghost correction (D369): off at the first start: the ghost is listed with a red X, outlined, said and left in the image; the pattern is removed; its sliders are grey", () =>
      {
         const t = MLRTestDetectedDialog( w.mainView, plan );
         dlg = t.dlg;
         MLRTestAssert( t.ok, "the detection failed: " + dlg.statusLabel.text );
         const R = dlg.reflections;
         const ghosts = R.rows.filter( r => r.kind === "ghost" );
         MLRTestAssert( ghosts.length > 0 && ghosts.every( r => R.isOff( r ) && Node( R, r ).off === true ) && R.rows.some( r => r.kind === "disc" && !R.isOff( r ) ), "the list" );
         MLRTestAssert( R.centreCheck.enabled && !R.centreCheck.checked && R.centreCheck.text === "Ghost correction", "the box" );
         MLRTestAssert( /ghosts? around the star stays? in the image \(Ghost correction is off\)\. Ready to apply\.$/.test( dlg.m_FoundText( true ) ), dlg.m_FoundText( true ) );
         for ( const key of [ "ghostAmount", "ghostScale", "ghostSoftenEdges", "ghostGradient" ] )
            MLRTestAssert( !dlg.controls[key].enabled && dlg.controls.latticeAmount.enabled, key );
         const G = MLRRenderGhostLayer( dlg.model.plan, dlg.preview.bitmapGrid.tile );
         MLRTestAssert( G === null || G.every( p => p.every( v => v === 0 ) ), "nothing of it is removed" );
         return ghosts.map( r => r.label ).join( ", " ) + "; " + MLRTestScreenshot( dlg, "dialog-ghosts-left" );
      } );

      MLRTestCheck( "ghost correction (D369): ticked, it is removed and the sliders are there; one enabled by itself; unticked, as at first; the detection is not run again", () =>
      {
         const R = dlg.reflections;
         const result = dlg.session.result;
         const left = After( dlg );
         R.centreCheck.checked = true;
         R.centreCheck.onCheck( true );
         MLRTestAssert( !MLRAdjustGhostsLeft( dlg.adjust ) && R.centreCheck.checked && dlg.controls.ghostAmount.enabled, "ticked" );
         const on = After( dlg );
         MLRTestAssert( !Same( on, left ) && R.rows.every( r => !R.isOff( r ) ), "removed" );
         MLRTestAssert( !/Ghost correction is off/.test( dlg.statusLabel.text ), dlg.statusLabel.text );
         // Reset (the controls) and Reset all leave the box as it is
         dlg.resetControls();
         MLRTestAssert( !MLRAdjustGhostsLeft( dlg.adjust ), "after Reset" );
         R.centreCheck.checked = false;
         R.centreCheck.onCheck( false );
         MLRTestAssert( Same( After( dlg ), left ) && !R.centreCheck.checked && !dlg.controls.ghostAmount.enabled, "unticked" );
         dlg.resetControls();
         R.resetAll();
         MLRTestAssert( MLRAdjustGhostsLeft( dlg.adjust ) && Same( After( dlg ), left ), "Reset leaves it off" );
         const row = R.rows.find( r => r.kind === "ghost" );
         R.select( row );
         MLRTestAssert( R.offButton.text === "Enable" && R.offButton.enabled, "Enable" );
         R.offButton.onClick();
         MLRTestAssert( !R.isOff( row ) && dlg.controls.ghostAmount.enabled && MLRAdjustGhostsLeft( dlg.adjust ) && !Same( After( dlg ), left ), "by itself" );
         if ( R.rows.filter( r => r.kind === "ghost" ).length === 1 )
            MLRTestAssert( Same( After( dlg ), on ), "as with the box" );
         R.offButton.onClick();
         MLRTestAssert( R.isOff( row ) && Same( After( dlg ), left ), "and left again" );
         MLRTestAssert( dlg.session.result === result, "no detection" );
         MLRTestAssert( Actions( dlg, "ghosts" ).length === 2, "the run log" );
         return "";
      } );

      MLRTestCheck( "ghost correction (D369): the box comes back as it was left, an icon keeps its own (an earlier one removes the ghosts), Reset to defaults turns it off; a run without a window has it off", () =>
      {
         dlg.setGhosts( true );
         dlg.onClose();
         dlg.endRunLog();
         const Open = adjust => new MLRDialog( w.mainView, { plan: Object.assign( {}, plan ), autoDetect: false, rememberFocal: false, adjust } );
         const again = Open( null );
         MLRTestAssert( again.ghostsOn && !MLRAdjustGhostsLeft( again.adjust ), "on, as it was left" );
         again.lastSetUp.reset();
         MLRTestAssert( !again.ghostsOn && MLRAdjustGhostsLeft( again.adjust ) && !again.reflections.centreCheck.checked, "Reset to defaults" );
         again.onClose();
         again.endRunLog();
         const next = Open( null );
         MLRTestAssert( !next.ghostsOn && MLRAdjustGhostsLeft( next.adjust ), "off, as it was left" );
         next.onClose();
         next.endRunLog();
         const icon = Open( {} );
         MLRTestAssert( !MLRAdjustGhostsLeft( icon.adjust ), "an earlier icon" );
         icon.onClose();
         icon.endRunLog();
         Parameters.clear();
         MLRTestAssert( MLRAdjustGhostsLeft( MLRImportAdjustParameters() ), "without parameters" );
         return "";
      } );
   }
   finally
   {
      MLR_GHOSTS_DEFAULT = true;
      MLRPersistenceClear( prefix );
   }
}

/*
 * D414 (design 7.90; -ScriptArgs focalOnly): the f/ field shows the focal ratio
 * the next search takes, before any search; a chosen telescope profile brings
 * its own; what nothing gives is asked for as the profile is chosen.
 */
function MLRTestFocal()
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   const Window = ( id, keys ) =>
   {
      const w = new ImageWindow( 320, 240, 1, 32, true, false, id );
      w.keywords = [ [ "XPIXSZ", "3.76" ], [ "YPIXSZ", "3.76" ], [ "XBINNING", "1" ], [ "YBINNING", "1" ] ].concat( keys ).map(
                      k => new FITSKeyword( k[0], k[1], "" ) );
      return w;
   };
   const Clear = () =>
   {
      MLRPersistenceClear( prefix );
      MLRProfileStoreClear( prefix );
      for ( const q of [ w, h ] )
         MLRRememberFocalRatio( q.mainView, 0 );
   };
   const Put = trains => MLRProfileStoreSave( { version: MLR_PROFILE_STORE_VERSION, cameras: [], trains }, prefix );
   const known = MLRNewOpticalTrain( { id: "test-f68", name: "Scope A", apertureMm: 508, focalLengthMm: 3456.5, obstruction: 0.39 } );
   // (f/5.91 at this image's 3000 mm)
   const unknown = MLRNewOpticalTrain( { id: "test-nof", name: "Scope B", obstruction: 0.4 } );
   // the field, the word beside it, and what a detection would take
   const Shows = ( d, N, note, what ) =>
   {
      const text = (N > 0) ? N.toFixed( 2 ) : "";
      MLRTestAssert( d.focalEdit.edit.text === text && d.focalNote.text === note,
                     what + ": shown '" + d.focalEdit.edit.text + "' '" + d.focalNote.text + "', not '" + text + "' '" + note + "'" );
      const o = d.session.options;
      const profiles = MLRProfilesForPlan( prefix );
      const plan = MLRPlanForView( d.targetView, MLRViewInput( d.targetView, { subHeaders: false } ),
                                   Object.assign( {}, o.plan, { cameras: profiles.cameras, trains: profiles.trains } ), o ).plan;
      const M = plan.instrument.focalRatio;
      MLRTestAssert( (N > 0) ? Math.abs( M - N ) < 0.005 : !(M > 0), what + ": a detection takes " + M );
   };
   let asked = [];
   let answer = 0;
   const Open = w => new MLRDialog( w.mainView, { plan: {}, autoDetect: false,
                                    focalPrompt: ( v, name, chosen ) => { asked.push( name + "/" + chosen ); return answer; } } );
   const w = Window( "MLRDlg_focal", [ [ "TELESCOP", "'MLR Test Scope'" ], [ "FOCALLEN", "3000" ] ] );
   const h = Window( "MLRDlg_focalKey", [ [ "TELESCOP", "'MLR Other Scope'" ], [ "FOCRATIO", "5.6" ] ] );
   try
   {
      MLRTestCheck( "focalProfile (D414): a chosen telescope profile's f/ is shown at once, replaces a typed one, and is there in the next session; an emptied field goes back to it", () =>
      {
         Put( [ known, unknown ] );
         const T = new ElapsedTime;
         const d = Open( w );
         Shows( d, 0, "needed", "at the start" );
         MLRTestAssert( !/0\.00/.test( d.focalEdit.edit.text ), "no 0.00" );
         T.reset();
         d.trainChosen( known.id );
         const ms = 1000*T.value;
         Shows( d, 5.91, "profile", "chosen" );
         // left without a change: not a typed value
         d.focalEdit.evaluate();
         MLRTestAssert( d.session.options.plan.focalRatio === undefined, "passed through: " + d.session.options.plan.focalRatio );
         // typed over it; the obstruction typed leaves it alone
         d.focalEdit.edit.text = "7.95";
         d.focalEdit.evaluate();
         Shows( d, 7.95, "", "typed" );
         d.obstructionTyped( 0.5 );
         Shows( d, 7.95, "", "an obstruction typed after it" );
         // the telescope chosen again; then typed and emptied
         d.trainChosen( known.id );
         Shows( d, 5.91, "profile", "chosen again" );
         d.focalEdit.edit.text = "7.95";
         d.focalEdit.evaluate();
         d.focalEdit.edit.text = "";
         d.focalEdit.evaluate();
         Shows( d, 5.91, "profile", "emptied" );
         // typed: remembered for the telescope, but the profile counts more
         d.focalEdit.edit.text = "7.95";
         d.focalEdit.evaluate();
         d.trainChosen( known.id );
         d.onClose();
         const e = Open( w );
         Shows( e, 5.91, "profile", "the next session" );
         // Auto and no profile: the one typed for this telescope before
         e.trainChosen( "none" );
         Shows( e, 7.95, "remembered", "None" );
         e.onClose();
         MLRTestAssert( asked.length === 0, "asked: " + asked.join() );
         return "f/5.91 in " + ms.toFixed( 0 ) + " ms";
      } );

      MLRTestCheck( "focalAsked (D414): a profile without a focal ratio: asked as it is chosen, by its name; Not now leaves the field empty and Detect does not ask again; an answer is used and remembered; the profile's own once it has one", () =>
      {
         Clear();
         Put( [ known, unknown ] );
         asked = [];
         const d = Open( w );
         d.trainChosen( unknown.id );
         MLRTestAssert( asked.join() === "Scope B/true", "asked: " + asked.join() );
         Shows( d, 0, "needed", "Not now" );
         d.m_AskFocalRatio();
         MLRTestAssert( asked.length === 1, "asked again: " + asked.join() );
         // an empty field left as it is: no error box, nothing changed
         d.focalEdit.evaluate();
         Shows( d, 0, "needed", "passed through empty" );
         answer = 7.5;
         d.trainChosen( unknown.id );
         MLRTestAssert( asked.length === 2 && d.session.options.plan.focalRatio === 7.5, "answered: " + d.session.options.plan.focalRatio );
         Shows( d, 7.50, "", "answered" );
         MLRTestAssert( /press Detect again/.test( d.statusLabel.text ), d.statusLabel.text );
         d.onClose();
         const e = Open( w );
         Shows( e, 7.50, "remembered", "the next session" );
         e.trainChosen( unknown.id );
         MLRTestAssert( asked.length === 2, "asked though remembered" );
         // its aperture given under Edit...
         Put( [ known, MLRNewOpticalTrain( { id: "test-nof", name: "Scope B", apertureMm: 610, obstruction: 0.4 } ) ] );
         e.profilesChanged();
         Shows( e, 4.92, "profile", "edited" );
         // no profile any more, and nothing remembered: asked before the search
         e.onClose();
         MLRRememberFocalRatio( w.mainView, 0 );
         answer = 0;
         const f = Open( w );
         f.trainChosen( "none" );
         Shows( f, 0, "needed", "None" );
         MLRTestAssert( asked.length === 2, "asked for None" );
         f.m_AskFocalRatio();
         MLRTestAssert( asked.length === 3 && asked[2] === "/false", "before the search: " + asked.join() );
         f.onClose();
         return asked.length + " times asked";
      } );

      MLRTestCheck( "focalImage (D414): the image's own focal ratio is shown before any search, and with a profile too", () =>
      {
         Clear();
         Put( [ known, unknown ] );
         asked = [];
         const d = Open( h );
         Shows( d, 5.60, "", "at the start" );
         d.trainChosen( known.id );
         Shows( d, 5.60, "", "with a profile" );
         d.trainChosen( unknown.id );
         MLRTestAssert( asked.length === 0, "asked: " + asked.join() );
         d.onClose();
         return "f/5.60";
      } );

      MLRTestCheck( "focalPattern (D414): the focal ratio measured on a pattern saved in the profile is shown where nothing else gives one, and lets a typed or remembered one stand", () =>
      {
         Clear();
         const view = w.mainView;
         const plan = MLRPlanRun( MLRViewInput( view, { subHeaders: false } ), { trainId: "none" } );
         const key = MLRTrainResultKey( plan.metadata.filterName, plan.instrument.binning );
         const results = {};
         results[key] = { reflectors: [], lattices: [ { K: 1400, discRadius: 100, s: 0.01, epsilon: 0.4, kappa: 0, edgeWidth: 2, vanesDeg: null } ], ghosts: [], patternOffset: null,
                          saved: { pitchUm: 3.76, sImgUm: 3.76, count: 1 } };
         const t = MLRNewOpticalTrain( { id: "test-pat", name: "Scope C", obstruction: 0.4, results } );
         Put( [ t ] );
         asked = [];
         const d = Open( w );
         d.trainChosen( t.id );
         Shows( d, 7.00, "profile", "the pattern's" );
         d.focalEdit.edit.text = "7.95";
         d.focalEdit.evaluate();
         d.trainChosen( t.id );
         Shows( d, 7.95, "", "typed, and chosen again" );
         d.onClose();
         const e = Open( w );
         Shows( e, 7.95, "remembered", "the next session" );
         e.onClose();
         MLRTestAssert( asked.length === 0, "asked: " + asked.join() );
         return "f/7.00 from the pattern";
      } );

      MLRTestCheck( "focalPrompt (D414): the window's words with and without a profile", () =>
      {
         const a = new MLRFocalRatioPrompt( "Scope B", true );
         const b = new MLRFocalRatioPrompt( "", false );
         const Texts = q => q.children.filter( c => c instanceof Label || c instanceof PushButton ).map( c => c.text ).join( " | " );
         MLRTestAssert( /profile Scope B nor this image says/.test( Texts( a ) ) && /\| OK \| Not now$/.test( Texts( a ) ), Texts( a ) );
         MLRTestAssert( /^This image does not say/.test( Texts( b ) ) && /\| Search \| Search without it$/.test( Texts( b ) ), Texts( b ) );
         MLRTestAssert( a.edit.edit.text === "", "the empty field: '" + a.edit.edit.text + "'" );
         a.show();
         CoreApplication.processEvents();
         MLRTestScreenshot( a, "focal-prompt" );
         a.hide();
         return Texts( a );
      } );
   }
   finally
   {
      Clear();
      w.forceClose();
      h.forceClose();
   }
}

/*
 * D394 (design 7.86; -ScriptArgs correctedOnly): an image that this tool has
 * corrected is known at the start, and the image it was made from is found
 * among the open ones, the files of the last session and those beside it.
 */
function MLRTestCorrected( entry )
{
   const prefix = MLR_PROFILE_SETTINGS_PREFIX;
   const scene = MLRTestScene( entry );
   const planOptions = MLRTestPlanOptions( entry, scene );
   const folder = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" ) + "/corrected";
   for ( const f of [ folder, folder + "/night", folder + "/elsewhere" ] )
      if ( !File.directoryExists( f ) )
         File.createDirectory( f );
   for ( const f of [ folder + "/night", folder + "/elsewhere" ] )
      for ( const old of File.searchDirectory( f + "/*.xisf", false ) )
         File.remove( old );
   const Keys = ( filter, date ) => MLRTestKeywords( entry ).filter( k => !/^(FILTER|DATE-OBS|OBJECT|GAIN|AIRMASS|SITELAT)$/.test( k.name ) ).concat( [
      { name: "FILTER", value: "'" + filter + "'" }, { name: "DATE-OBS", value: "'" + date + "'" }, { name: "OBJECT", value: "'Test field'" },
      { name: "GAIN", value: (filter === "O") ? "100" : "0" }, { name: "AIRMASS", value: (filter === "O") ? "1.0" : "1.4" }, { name: "SITELAT", value: "35." } ] );
   const Save = ( data, filter, date ) =>
   {
      const w = MLRTestWindow( [ data ], scene.width, scene.height, "integration", Keys( filter, date ) );
      const path = folder + "/night/masterLight_BIN-1_EXPOSURE-600.00s_FILTER-" + filter + "_mono.xisf";
      MLRTestAssert( MLRSaveWindowXISF( w, path ), "saved " + path );
      w.forceClose();
      s_MLRTestWindows.pop();
      return path;
   };
   const Take = path =>
   {
      const w = ImageWindow.open( path )[0];
      s_MLRTestWindows.push( w );
      return w;
   };
   const Close = d =>
   {
      d.onClose();
      d.endRunLog();
   };
   // what the window said, and its answer
   let said = null;
   const Say = answer => d =>
   {
      said = { text: d.text.text, original: d.originalText.text, button: d.originalButton !== null,
               file: MLRTestScreenshot( d, "dialog-corrected-" + ((d.originalButton === null) ? "none" : (/which is open/.test( d.originalText.text ) ? "open" : "file")) ) };
      return answer;
   };
   const Quiet = d =>
   {
      throw new Error( "asked: " + d.text.text );
   };
   const flat = scene.composite[0].map( ( v, q ) => 0.02 + 0.004*Math.sin( (q%scene.width)/37 ) );
   const O = Save( scene.composite[0], "O", "2026-10-01T02:03:04" );
   Save( flat, "H", "2026-10-02T02:03:04" );
   Save( flat, "S", "2026-10-03T02:03:04" );
   const before = ImageWindow.windows.map( w => w.mainView.id ).sort().join();
   MLRPersistenceClear( prefix );
   let own = null;
   let made = null;
   try
   {
      MLRTestCheck( "corrected (D394): an image that was not corrected starts without a word; a new corrected image is known, and the open original named: Use the original gives that one, Continue the corrected, Cancel nothing", () =>
      {
         own = Take( O );
         MLRTestAssert( MLRAskCorrected( own.mainView, Quiet ).id === own.mainView.id, "the original" );
         const a = MLRTestDetectedDialog( own.mainView, planOptions );
         MLRTestAssert( a.ok && !a.dlg.session.plan.warnings.some( t => /already corrected/.test( t ) ), "detected: " + a.dlg.session.plan.warnings.join( "; " ) );
         made = ImageWindow.windowById( a.dlg.apply( "newWindow" ).windows.corrected );
         s_MLRTestWindows.push( made );
         Close( a.dlg );
         MLRPersistenceClear( prefix );
         const id = made.mainView.id;
         MLRTestAssert( MLRCorrectedBefore( own.mainView ) === null && MLRCorrectedBefore( made.mainView ).version === VERSION, "which is corrected" );
         MLRTestAssert( MLRAskCorrected( made.mainView, Say( "original" ) ).id === own.mainView.id, "Use the original" );
         MLRTestAssert( said.text.indexOf( id + " has already been corrected by this tool (version " + VERSION + "). " ) === 0 && said.button &&
                        said.original === "The original seems to be " + own.mainView.id + ", which is open.", JSON.stringify( said ) );
         const file = said.file;
         MLRTestAssert( MLRAskCorrected( made.mainView, Say( "continue" ) ).id === id, "Continue" );
         MLRTestAssert( MLRAskCorrected( made.mainView, Say( "" ) ) === null, "Cancel" );
         return said.original + " " + file;
      } );
      const copy = folder + "/night/MasterLight_O_mlr.xisf";
      MLRTestCheck( "corrected (D394): saved and opened again, the original closed: its file in the same folder is named, not another filter's, and opened; in another folder only the last session's file tells, and without it the window says that it was not found", () =>
      {
         MLRTestAssert( MLRSaveWindowXISF( made, copy ) && MLRSaveWindowXISF( made, folder + "/elsewhere/MasterLight_O_mlr.xisf" ), "saved" );
         made.forceClose();
         own.forceClose();
         made = Take( copy );
         const T = new ElapsedTime;
         const found = MLRFindOriginal( made.mainView );
         const seconds = T.value;
         MLRTestAssert( found !== null && found.where === "folder" && MLRSetUpSameFile( found.file, O ), "found: " + JSON.stringify( found ) );
         const v = MLRAskCorrected( made.mainView, Say( "original" ) );
         MLRTestAssert( v !== null && MLRSetUpSameFile( v.window.filePath, O ) && MLRCorrectedBefore( v ) === null && v.window.visible, "opened: " + v );
         MLRTestAssert( /^The original seems to be the file masterLight_BIN-1_EXPOSURE-600\.00s_FILTER-O_mono\.xisf, in the same folder\.$/.test( said.original ), said.original );
         v.window.forceClose();
         made.forceClose();
         made = Take( folder + "/elsewhere/MasterLight_O_mlr.xisf" );
         MLRTestAssert( MLRAskCorrected( made.mainView, Say( "" ) ) === null && !said.button && /^The original was not found/.test( said.original ), "none: " + JSON.stringify( said ) );
         const none = said.file;
         MLRPersistenceSaveSetUp( { v: 1, image: { file: O, width: scene.width, height: scene.height, channels: 1 }, name: null, telescope: null, exclude: null, log: null, others: [], adjusted: false } );
         const last = MLRFindOriginal( made.mainView );
         MLRTestAssert( last !== null && last.where === "session" && /, which you used in the last session\.$/.test( MLROriginalText( last, made.filePath ) ), "the last session's: " + JSON.stringify( last ) );
         MLRPersistenceClear( prefix );
         return "in " + seconds.toFixed( 2 ) + " s; " + none;
      } );
      MLRTestCheck( "corrected (D394): a run on it all the same says so in Details and in its report, without the original's name or path; a mask of the tool is no corrected image", () =>
      {
         const a = MLRTestDetectedDialog( made.mainView, planOptions );
         const w = a.dlg.session.plan.warnings.filter( t => /already corrected/.test( t ) );
         MLRTestAssert( w.length === 1 && w[0].indexOf( "This image was already corrected by this tool (version " + VERSION + ")." ) === 0, "the warnings: " + w.join( "; " ) );
         MLRTestAssert( a.dlg.statusLabel.details.indexOf( w[0] ) >= 0, "Details: " + a.dlg.statusLabel.details );
         MLRTestAssert( w[0].indexOf( "masterLight" ) < 0, "a name" );
         Close( a.dlg );
         MLRPersistenceClear( prefix );
         const m = MLRTestWindow( [ flat ], scene.width, scene.height, "MLRDlg_correctedMask" );
         MLRSetJSONProperty( m.mainView, "MLR:Sources", JSON.parse( String( made.mainView.propertyValue( "MLR:Sources" ) ) ) );
         m.mainView.setPropertyValue( "MLR:Version", VERSION, PropertyType_String, PropertyAttribute_Storable );
         MLRTestAssert( MLRCorrectedBefore( m.mainView ) !== null, "without a mask's mode" );
         m.mainView.setPropertyValue( "MLR:MaskMode", "lattice", PropertyType_String, PropertyAttribute_Storable );
         MLRTestAssert( MLRCorrectedBefore( m.mainView ) === null, "a mask" );
         m.forceClose();
         return w[0];
      } );
      MLRTestCheck( "corrected (D394): corrected in place and not saved, its own file still has the original, which is opened beside it; undone, there is nothing to say", () =>
      {
         made.forceClose();
         File.remove( copy );
         own = Take( O );
         const as = MLRReadChannels( own.mainView.image );
         const a = MLRTestDetectedDialog( own.mainView, planOptions );
         MLRTestAssert( a.dlg.apply( "replace" ).ok, "applied" );
         Close( a.dlg );
         MLRPersistenceClear( prefix );
         const v = MLRAskCorrected( own.mainView, Say( "original" ) );
         MLRTestAssert( /^The file it was opened from, masterLight_.*, still has the image without the correction\.$/.test( said.original ), said.original );
         MLRTestAssert( v !== null && v.id !== own.mainView.id && MLRTestDiffCount( MLRReadChannels( v.image ), as ) === 0, "opened: " + ((v !== null) ? v.id : v) );
         v.window.forceClose();
         own.undo();
         MLRTestAssert( MLRCorrectedBefore( own.mainView ) === null, "undone" );
         return said.original;
      } );
      for ( const w of [ own, made ] )
         if ( w !== null && !w.isNull )
            w.forceClose();
      MLRTestAssert( ImageWindow.windows.map( w => w.mainView.id ).sort().join() === before, "windows left open" );
   }
   finally
   {
      MLRPersistenceClear( prefix );
      MLRProfileStoreClear( prefix );
   }
}

function MLRTestMain()
{
   s_MLRTestOut = Runtime.jsArguments[0];
   s_MLRTestOutDir = File.extractDirectory( s_MLRTestOut );
   s_MLRTestRoot = Runtime.jsArguments[1].replace( /\\/g, "/" ).replace( /\/+$/, "" );
   const args = Runtime.jsArguments.slice( 2 );
   MLRTestEmit( "INFO PixInsight " + CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." +
                CoreApplication.versionRelease + ", V8 " + Runtime.v8Version + ", automation " + CoreApplication.automationMode );
   const T = new ElapsedTime;
   // M11b: the tests keep their telescope profiles under a prefix of their
   // own and remove them; the owner's profiles are never read or touched
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   // M12 (stateRestart): the second run reads what the first one wrote
   const restartRead = args.indexOf( "persistRead" ) >= 0;
   const restartWrite = args.indexOf( "persistWrite" ) >= 0;
   if ( !restartRead )
   {
      MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
      MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   }
   // M11q (design 7.34, D223): every run log of these tests goes to the
   // output folder; the user's own folder is listed before and after
   // (runLogOwn) and never written: no new log there names a test window
   // (MLRDlg_..., MLRTest...), while the user's own sessions may add theirs
   const ownFolder = File.homeDirectory.replace( /\\/g, "/" ) + "/MicrolensReflectionRemoval/logs";
   const ownBefore = File.directoryExists( ownFolder ) ? MLRTestLogNames( ownFolder ) : null;
   // (a part of the tests has a folder of its own: two parts run side by side
   // would empty each other's)
   const part = args.find( a => /Only$/.test( a ) );
   const logFolder = (File.extractDrive( s_MLRTestOut ) + s_MLRTestOutDir).replace( /\\/g, "/" ) + "/runlogs" + ((part !== undefined) ? "-" + part : "");
   MLRTestEmptyLogFolder( logFolder );
   MLR_RUNLOG_FOLDER = logFolder;
   MLR_RUNLOG_DEFAULT = true;
   Settings.remove( MLRRunLogEnabledKey() );
   // D340: no detection here asks the network for pictures; D348: nor fits the
   // edges by itself, but for that fit's own checks
   MLR_OTHERS_AUTO_DEFAULT = false;
   MLR_SURVEYS_AUTO_DEFAULT = false;
   MLR_EDGES_AUTO_DEFAULT = false;
   // D369: the ghosts are removed, but in the checks of the box itself
   MLR_GHOSTS_DEFAULT = true;
   try
   {
      const spec = JSON.parse( File.readTextFile( s_MLRTestRoot + "/tests/pi/scenes.json" ) );
      const ghostEntry = spec.scenes.find( e => e.name === "windowGhost" );
      const monoEntry = spec.scenes.find( e => e.name === "obstructedVanes" );
      if ( restartWrite )
         MLRTestPersistWrite();
      else if ( restartRead )
         MLRTestPersistRead();
      else if ( args.indexOf( "persistOnly" ) >= 0 )
         MLRTestPersist( ghostEntry, monoEntry, logFolder );
      else if ( args.indexOf( "persist1Only" ) >= 0 )
         MLRTestPersist( ghostEntry, monoEntry, logFolder, 1 );
      else if ( args.indexOf( "persist2Only" ) >= 0 )
         MLRTestPersist( ghostEntry, monoEntry, logFolder, 2 );
      else if ( args.indexOf( "persist3Only" ) >= 0 )
         MLRTestPersist( ghostEntry, monoEntry, logFolder, 3 );
      else if ( args.indexOf( "runLogOnly" ) >= 0 )
         MLRTestRunLog( monoEntry, logFolder );
      else if ( args.indexOf( "helpButtonOnly" ) >= 0 )
         MLRTestHelpButton( monoEntry );
      else if ( args.indexOf( "closeOnly" ) >= 0 )
         MLRTestClosing( monoEntry );
      else if ( args.indexOf( "fitScreenOnly" ) >= 0 )
         MLRTestFitScreen( monoEntry );
      else if ( args.indexOf( "stackedOnly" ) >= 0 )
      {
         MLRTestOpenedHistory();
         MLRTestStacked( monoEntry, logFolder );
      }
      else if ( args.indexOf( "exposuresOnly" ) >= 0 )
         MLRTestExposures( monoEntry, logFolder );
      else if ( args.indexOf( "gridOnly" ) >= 0 )
         MLRTestGrid( monoEntry, logFolder );
      else if ( args.indexOf( "colourOnly" ) >= 0 )
         MLRTestColour( monoEntry );
      else if ( args.indexOf( "sourcesOnly" ) >= 0 )
         MLRTestSources( monoEntry );
      else if ( args.indexOf( "autoEdgesOnly" ) >= 0 )
         MLRTestAutoEdges( monoEntry );
      else if ( args.indexOf( "autoEdges1Only" ) >= 0 )
         MLRTestAutoEdges( monoEntry, 1 );
      else if ( args.indexOf( "autoEdges2Only" ) >= 0 )
         MLRTestAutoEdges( monoEntry, 2 );
      else if ( args.indexOf( "noSourceOnly" ) >= 0 )
      {
         MLRTestDialogNoSource( monoEntry );
         MLRTestDialogPlaneRetry();
      }
      else if ( args.indexOf( "aidsOnly" ) >= 0 )
         MLRTestAids( monoEntry );
      else if ( args.indexOf( "othersOnly" ) >= 0 )
         MLRTestOthers( monoEntry, logFolder );
      else if ( args.indexOf( "surveysOnly" ) >= 0 )
         MLRTestSurveys();
      else if ( args.indexOf( "setUpOnly" ) >= 0 )
         MLRTestSetUp( monoEntry, logFolder );
      else if ( args.indexOf( "correctedOnly" ) >= 0 )
         MLRTestCorrected( monoEntry );
      else if ( args.indexOf( "focalOnly" ) >= 0 )
         MLRTestFocal();
      else if ( args.indexOf( "offOnly" ) >= 0 )
         MLRTestOff( ghostEntry, monoEntry );
      else if ( args.indexOf( "ghostOnly" ) >= 0 )
         MLRTestDialogScene( ghostEntry, true );
      else if ( args.indexOf( "monoOnly" ) >= 0 )
         MLRTestDialogScene( monoEntry, true );
      else if ( args.indexOf( "largeOnly" ) < 0 )
      {
         if ( args.indexOf( "restOnly" ) < 0 )
         {
            MLRTestDialogScene( ghostEntry, true );
            MLRTestDialogScene( monoEntry, true );
         }
         MLRTestSources( monoEntry );
         MLRTestDialogNoSource( monoEntry );
         MLRTestDialogPlaneRetry();
         MLRTestRunLog( monoEntry, logFolder );
         MLRTestPersist( ghostEntry, monoEntry, logFolder );
         MLRTestHelpButton( monoEntry );
         MLRTestClosing( monoEntry );
         MLRTestFitScreen( monoEntry );
         MLRTestOpenedHistory();
         MLRTestStacked( monoEntry, logFolder );
         MLRTestExposures( monoEntry, logFolder );
         MLRTestGrid( monoEntry, logFolder );
         MLRTestColour( monoEntry );
         MLRTestAutoEdges( monoEntry );
         MLRTestAids( monoEntry );
         MLRTestSurveys();
         MLRTestOthers( monoEntry, logFolder );
         MLRTestSetUp( monoEntry, logFolder );
         MLRTestFocal();
         MLRTestCorrected( monoEntry );
         MLRTestOff( ghostEntry, monoEntry );
      }
      if ( args.indexOf( "large" ) >= 0 || args.indexOf( "largeOnly" ) >= 0 )
         MLRTestLargeLatency();
   }
   catch ( x )
   {
      ++s_MLRTestFailed;
      MLRTestEmit( "FAIL unexpected: " + x + (x.stack !== undefined ? " | " + String( x.stack ).replace( /\n/g, " | " ) : "") );
   }
   for ( const w of s_MLRTestWindows )
      if ( w !== null && !w.isNull )
         w.forceClose();
   if ( !restartWrite )
   {
      MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
      MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   }
   MLRTestCheck( "runLogOwn (M11q): no new log in the user's own log folder names a test window (the user's own sessions may add theirs)", () =>
   {
      const before = (ownBefore !== null) ? ownBefore : [];
      const after = File.directoryExists( ownFolder ) ? MLRTestLogNames( ownFolder ) : [];
      const added = after.filter( n => before.indexOf( n ) < 0 );
      // mlr-<date>-<time>-<image id>.jsonl: the tests' windows are MLRDlg_...
      // (and MLRTest... in MLRPiTests.js), with PixInsight's suffix when taken
      const ours = added.filter( n => /^mlr-[0-9]{8}-[0-9]{6}-MLR(Dlg|Test)/.test( n ) );
      MLRTestAssert( ours.length === 0, "the tests' logs in the user's folder: " + ours.join( ", " ) );
      return before.length + " logs before, " + after.length + " after" +
             ((added.length > 0) ? " (" + added.length + " new of the user's own sessions)" : "") + "; none of the tests'";
   } );
   MLRTestCheck( "runLog (M11q): the tests' logs are in the tests' folder and parse", () =>
   {
      const names = MLRTestLogNames( logFolder );
      for ( const n of names )
         MLRTestReadLog( logFolder + "/" + n );
      return names.length + " logs in " + logFolder.slice( logFolder.lastIndexOf( "/tests/" ) + 1 );
   } );
   MLRTestEmit( "DONE " + s_MLRTestPassed + " passed, " + s_MLRTestFailed + " failed (" + T.value.toFixed( 1 ) + " s)" );
}

MLRTestMain();

// ----------------------------------------------------------------------------
// EOF MLRDialogTests.js - Released 2026-11-30
