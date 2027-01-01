#engine v8

// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// main.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D454: every state of the main window and all its small windows, measured
 * (audit.js) and as pictures beside the result, on made-up scenes.
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/local/ui/main.js
 *       -Out tests/local/output/ui/mono/result.txt -ScriptArgs mono
 *
 * -ScriptArgs: mono (with short: a short image name) or colour; edges: with the
 * fit of the edges; ghosts: with Ghost correction on.
 */

#include <pjsr/ColorSpace.jsh>
#define MLR_LIBRARY_MODE
#include "../../../src/MicrolensReflectionRemoval.js"
#include "../../pi/MLRPiShared.js"
#include "audit.js"

var LONG = "masterLight_BIN_1_6248x4176_EXPOSURE_300_00s_FILTER_Ha_mono_autocrop";
var s_Windows = [];

function Win( channels, W, H, id, keywords )
{
   const w = new ImageWindow( W, H, channels.length, 32, true, channels.length >= 3, id );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile, ( y0, rows ) => channels.map( c => c.subarray( y0*W, (y0 + rows)*W ) ), { stripRows: 64 } );
   w.keywords = keywords.map( k => new FITSKeyword( k.name, k.value, "" ) );
   s_Windows.push( w );
   return w;
}

function Small( name, make, prepare )
{
   AuditTry( name, () =>
   {
      const w = make();
      w.show();
      CoreApplication.processEvents();
      if ( prepare !== undefined )
         prepare( w );
      CoreApplication.processEvents();
      Audit( w, name );
      w.hide();
   } );
}

function Panel( dlg, name )
{
   CoreApplication.processEvents();
   const b = dlg.panel.render();
   b.subimage( 0, 0, b.width, Math.min( b.height, dlg.panelEnd.position.y + 8 ) ).save( s_AuditDir + "/" + name + ".png" );
}

function Main( tag, entry, id, all )
{
   const scene = MLRTestScene( entry );
   const keywords = MLRTestKeywords( entry );
   const w = Win( scene.composite, scene.width, scene.height, id, keywords );
   const plan = MLRTestPlanOptions( entry, scene );
   const dlg = new MLRDialog( w.mainView, { plan, autoDetect: false, rememberFocal: false } );
   dlg.show();
   CoreApplication.processEvents();
   Audit( dlg, tag + " before the search" );
   AuditTry( "image only", () =>
   {
      dlg.startCheck.checked = false;
      dlg.startTimer.onTimeout();
      Audit( dlg, tag + " image only" );
      dlg.preview.zoomTo( 1 );
      dlg.preview.renderTile();
      dlg.setContrast( true );
      dlg.renderNow( false );
      Audit( dlg, tag + " image only, 1 to 1 with contrast" );
      dlg.setContrast( false );
      dlg.startCheck.checked = true;
   } );
   dlg.runDetection();
   dlg.preview.setModel( dlg.model );
   dlg.renderNow( false );
   Audit( dlg, tag + " searched" );
   Panel( dlg, tag + "-panel" );
   dlg.openFold( "missing" );
   Audit( dlg, tag + " missing open" );
   Panel( dlg, tag + "-panel-missing" );
   dlg.closeFold( "missing" );
   for ( const f of [ "vanes", "reflections", "floor", "adjust", "geometry" ] )
      AuditTry( f, () =>
      {
         dlg.openFold( f );
         Audit( dlg, tag + " " + f );
         Panel( dlg, tag + "-panel-" + f );
         if ( f === "reflections" )
         {
            const R = dlg.reflections;
            R.shapeBar.toggleSection();
            R.edgesBar.toggleSection();
            Audit( dlg, tag + " reflections none selected" );
            for ( const kind of [ "disc", "ghost" ] )
            {
               const row = R.rows.find( r => r.kind === kind );
               if ( row === undefined )
                  continue;
               R.select( row );
               Audit( dlg, tag + " reflections " + kind );
               Panel( dlg, tag + "-panel-reflections-" + kind );
            }
            R.analyse();
            Audit( dlg, tag + " reflections analysed" );
            Panel( dlg, tag + "-panel-reflections-analysed" );
            const long = R.rows.find( r => { const a = R.analysisRow( r ); return a !== null && a.sentence.length > 80; } );
            if ( long !== undefined )
            {
               R.select( long );
               Audit( dlg, tag + " reflections long sentence" );
               Panel( dlg, tag + "-panel-reflections-sentence" );
            }
            R.offButton.onClick();
            Audit( dlg, tag + " reflections one disabled" );
            R.offButton.onClick();
            R.resetAll();
         }
         if ( f === "vanes" && all )
         {
            dlg.handVanesChanged( true );
            Audit( dlg, tag + " vanes by hand" );
            Panel( dlg, tag + "-panel-vanes-hand" );
            dlg.handVanesChanged( false );
         }
         if ( f === "floor" )
         {
            dlg.setFloorArea( [ 10, 10, 60, 60 ] );
            Audit( dlg, tag + " floor set" );
            Panel( dlg, tag + "-panel-floor-set" );
            dlg.resetFloor();
         }
         dlg.closeFold( f );
      } );
   AuditTry( "details", () =>
   {
      dlg.statusLabel.setOpen( true );
      dlg.fineCheck.checked = true;
      dlg.fineControl.visible = true;
      dlg.setContrast( true );
      Audit( dlg, tag + " details and fine" );
   } );
   AuditTry( "least", () =>
   {
      dlg.resize( dlg.minWidth, dlg.minHeight );
      Audit( dlg, tag + " least size with details and fine" );
      dlg.statusLabel.setOpen( false );
      dlg.fineCheck.checked = false;
      dlg.fineControl.visible = false;
      CoreApplication.processEvents();
      dlg.resize( dlg.minWidth, dlg.minHeight );
      Audit( dlg, tag + " least size" );
   } );
   AuditTry( "marking", () =>
   {
      dlg.startMarking();
      Audit( dlg, tag + " manual lattice, least size" );
      const M = dlg.marking;
      M.opticCombo.currentItem = 1;
      M.opticCombo.onItemSelected( 1 );
      const src = dlg.session.result.sources[0];
      const v = MLRDisplayImageToViewport( dlg.preview.view, src.x, src.y );
      dlg.preview.mousePress( v.x, v.y, MouseButton_Left, MouseButton_Left, 0 );
      dlg.preview.mouseRelease( v.x, v.y, MouseButton_Left, 0, 0 );
      Audit( dlg, tag + " manual lattice, star set" );
      M.addButton.onClick();
      Audit( dlg, tag + " manual lattice, add reflection" );
      M.stop();
      dlg.startAddStar();
      Audit( dlg, tag + " add star" );
      M.stop();
   } );
   AuditTry( "disabled source", () =>
   {
      dlg.toggleSource();
      Audit( dlg, tag + " source disabled" );
      Panel( dlg, tag + "-panel-source-disabled" );
      dlg.toggleSource();
   } );
   AuditTry( "scopes", () =>
   {
      for ( let k = 0; k < dlg.scopeCombo.numberOfItems; ++k )
      {
         dlg.scopeCombo.currentItem = k;
         dlg.m_ScopeChanged();
         Audit( dlg, tag + " telescope " + dlg.scopeCombo.itemText( k ) );
         Panel( dlg, tag + "-panel-scope-" + k );
      }
      for ( let k = 0; k < dlg.trainIds.length; ++k )
      {
         dlg.trainCombo.currentItem = k;
         dlg.trainChosen( dlg.trainIds[k] );
         Audit( dlg, tag + " profile " + k, false );
         Panel( dlg, tag + "-panel-profile-" + k );
      }
   } );
   if ( all )
      Windows( dlg, w, tag );
   AuditTry( "apply", () =>
   {
      dlg.keepOpenCheck.checked = true;
      dlg.m_UpdateApplyState();
      Audit( dlg, tag + " keep open" );
      dlg.inPlaceRadio.checked = true;
      dlg.applyPressed();
      Audit( dlg, tag + " applied" );
      dlg.undoApply();
   } );
   AuditTry( "busy", () =>
   {
      let n = 0;
      const show = dlg.m_ShowBusy;
      dlg.m_ShowBusy = function( b )
      {
         const r = show.call( this, b );
         if ( ++n === 3 )
            Audit( dlg, tag + " searching" );
         return r;
      };
      dlg.runDetection();
      dlg.m_ShowBusy = show;
   } );
   dlg.hide();
   dlg.endRunLog();
   return dlg;
}

function Windows( dlg, w, tag )
{
   Small( "focal ratio with a profile", () => new MLRFocalRatioPrompt( "PlaneWave CDK20 with the 0.66 reducer", true ), d =>
   {
      d.note.text = "Type a value from 1 to 50, or press Not now.";
   } );
   Small( "focal ratio", () => new MLRFocalRatioPrompt( "", false ), d =>
   {
      d.note.text = "Type a value from 1 to 50, or press Search without it.";
   } );
   const before = { version: "1.0.35" };
   Small( "corrected, no original", () => new MLRCorrectedDialog( LONG + "_mlr", before, null, "" ) );
   Small( "corrected, open original", () => new MLRCorrectedDialog( LONG + "_mlr", before, { where: "open", id: LONG }, "" ) );
   Small( "corrected, original file", () => new MLRCorrectedDialog( LONG + "_mlr", before, { where: "folder", file: File.systemTempDirectory + "/" + LONG + ".xisf" }, File.systemTempDirectory + "/other.xisf" ) );
   Small( "load settings, nothing", () => new MLRLoadDialog( dlg, null, [] ) );
   Small( "load settings", () => new MLRLoadDialog( dlg, { image: { id: LONG, width: 6248, height: 4176 }, time: "2026-12-30 21:02", applied: false },
                                                   [ { id: "MLR_" + LONG, version: "1.0.34" }, { id: "Process01", version: "" } ] ) );
   const list = [ { id: LONG.replace( "Ha", "OIII" ), filter: "OIII", usable: true, close: false, known: true, other: false, solved: false, reason: "" },
                  { id: LONG.replace( "Ha", "SII" ), filter: "SII", usable: true, close: true, known: true, other: false, solved: false, reason: "" },
                  { id: "survey_halpha", filter: "", usable: true, close: false, known: false, other: true, solved: true, reason: "" },
                  { id: "Image07", filter: "Red", usable: false, close: false, known: true, other: false, solved: false, reason: "3000 x 2000 px" } ];
   const surveys = MLR_SURVEYS.map( q => ( { id: q.id, title: q.title, first: q.first || q.id === "red" } ) );
   const judged = [ { id: list[0].id, survey: false, like: 0.62, used: true, why: "" }, { id: "x", survey: true, of: "halpha", like: 0.18, used: true, why: "" }, { id: "y", survey: true, of: "red", like: 0.03, used: false, why: "" } ];
   Small( "other filters, none", () => new MLRFiltersDialog( { surveys, clear: () => {} } ) );
   Small( "other filters, not solved", () => new MLRFiltersDialog( { list, surveys, solved: false } ) );
   Small( "other filters, solved", () => new MLRFiltersDialog( { list, surveys, judged, clear: () => {} } ) );
   Small( "other filters, south, by hand", () => new MLRFiltersDialog( { list, surveys: surveys.slice( 4 ).map( q => Object.assign( {}, q, { first: false, later: true } ) ), choice: { views: [], pictures: [ "blue" ] } } ) );
   const many = [];
   for ( let k = 0; k < 30; ++k )
      many.push( Object.assign( {}, list[k%4], { id: list[k%4].id + "_" + k } ) );
   Small( "other filters, 30 images", () => new MLRFiltersDialog( { list: many, surveys, clear: () => {} } ) );
   Small( "survey source", () => new MLRSurveySourceDialog( MLRSurveySource() ), d =>
   {
      d.atEdit.text = "http://example.org/hips2fits";
      d.m_Update();
   } );
   Small( "survey source as shipped", () => new MLRSurveySourceDialog( MLRSurveySource() ) );
   Small( "run log", () => new MLRRunLogDialog( dlg ) );
   Small( "run log off", () => new MLRRunLogDialog( dlg ), d =>
   {
      d.statusText.text = "The log is off: this session is not logged from now on.";
   } );
   Small( "report", () => dlg.makeReport() );
   Small( "report made", () => dlg.makeReport(), d =>
   {
      d.make();
   } );
   Small( "rename", () => new MLRTextPromptDialog( "Rename telescope", "Name:", "PlaneWave CDK20 with the 0.66 reducer", "x" ) );
   AuditTry( "save profile", () =>
   {
      dlg.openFold( "geometry" );
      dlg.geometry.fill();
      const real = MLRSaveProfileDialog;
      let kept = null;
      let info = null;
      MLRSaveProfileDialog = function( q )
      {
         info = q;
         throw new Error( "kept" );
      };
      try
      {
         dlg.saveToProfile();
      }
      catch ( x )
      {
      }
      MLRSaveProfileDialog = real;
      if ( info !== null )
      {
         kept = new MLRSaveProfileDialog( info );
         let calls = 0;
         const was = MLRSaveProfileDialog.prototype.execute;
         MLRSaveProfileDialog.prototype.execute = function()
         {
            ++calls;
         };
         AuditEmit( "INFO execute: own " + Object.prototype.hasOwnProperty.call( kept, "execute" ) + ", the class's is used " +
                    (kept.execute === MLRSaveProfileDialog.prototype.execute) + ", on the class " +
                    Object.prototype.hasOwnProperty.call( MLRSaveProfileDialog.prototype, "execute" ) );
         MLRSaveProfileDialog.prototype.execute = was;
      }
      AuditEmit( "INFO save profile window " + (kept !== null) + "; " + dlg.statusLabel.text );
      if ( kept !== null )
         (function()
         {
         this.show();
         Audit( this, "save profile" );
         this.trainCombo.currentItem = 0;
         this.trainCombo.onItemSelected();
         Audit( this, "save profile, known telescope" );
         this.vanesCheck.checked = true;
         this.anglesEdit.text = "40, x";
         this.vanesByHand = true;
         this.m_Update();
         Audit( this, "save profile, wrong angles" );
         this.anglesEdit.text = "40, 42";
         this.m_Update();
         Audit( this, "save profile, angles too near" );
         this.hide();
         }).call( kept );
      dlg.closeFold( "geometry" );
   } );
   Small( "profiles", () => new MLRProfilesDialog( dlg ) );
   Small( "profiles changed", () => new MLRProfilesDialog( dlg ), d =>
   {
      const id = dlg.trainIds.find( q => q !== "none" );
      d.selectTrain( id );
      d.setFields( id, { obstruction: 0.47, name: "PlaneWave CDK20 with the 0.66 reducer and OAG" } );
      Audit( d, "profiles, not saved" );
      d.anglesEdit.text = "41, 43";
      d.anglesTyped();
      d.askUnsaved = () => StdButton_No;
   } );
   AuditTry( "plots", () =>
   {
      dlg.geometry.fill();
      const p = dlg.geometry.current();
      const d = new MLRPlotsDialog( dlg, dlg.plotData( p ) );
      d.show();
      Audit( d, "plots, search curve" );
      d.plotCombo.currentItem = 1;
      if ( typeof d.plotCombo.onItemSelected === "function" )
         d.plotCombo.onItemSelected( 1 );
      Audit( d, "plots, profile" );
      d.hide();
   } );
   Small( "quick start", () => new MLRQuickStartWindow( MLR_QUICK_START_PAGE, "Quick start" ) );
}

function Go()
{
   s_AuditOut = Runtime.jsArguments[0];
   s_AuditDir = File.extractDrive( s_AuditOut ) + File.extractDirectory( s_AuditOut );
   const root = Runtime.jsArguments[1];
   const args = Runtime.jsArguments.slice( 2 );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLR_RUNLOG_FOLDER = s_AuditDir + "/runlogs";
   MLR_OTHERS_AUTO_DEFAULT = false;
   MLR_SURVEYS_AUTO_DEFAULT = false;
   MLR_EDGES_AUTO_DEFAULT = args.indexOf( "edges" ) >= 0;
   MLR_GHOSTS_DEFAULT = args.indexOf( "ghosts" ) >= 0;
   MLR_REPORT_FOLDER = s_AuditDir;
   AuditEmit( "INFO PixInsight " + CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." + CoreApplication.versionRelease );
   const spec = JSON.parse( File.readTextFile( root + "/tests/pi/scenes.json" ) );
   const T = new ElapsedTime;
   if ( args.indexOf( "colour" ) >= 0 )
      AuditTry( "colour", () => Main( "colour", spec.scenes.find( e => e.name === "windowGhost" ), "Orion_RGB_linear", false ) );
   else
      AuditTry( "mono", () => Main( "mono", spec.scenes.find( e => e.name === "obstructedVanes" ), (args.indexOf( "short" ) >= 0) ? "Ha_master" : LONG, true ) );
   for ( const w of s_Windows )
      if ( !w.isNull )
         w.forceClose();
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   AuditEmit( "DONE 0 failed (" + T.value.toFixed( 0 ) + " s)" );
}

Go();

// ----------------------------------------------------------------------------
// EOF main.js - Released 2026-12-31
// ----------------------------------------------------------------------------
