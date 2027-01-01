// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRIconTests.js - Released 2026-12-06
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
 * M12 (design 7.38 point 11, D269, D270; 9.1's revision 8.27 cases
 * iconView, iconGlobal, iconHistory, iconUndo, iconLogs and loadIcon): the
 * tool run through a real process icon. A script cannot execute a Script
 * instance, so a command script does it (R45):
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRIconTests.js -ScriptArgs make -Out tests/pi/output/icon/make.txt
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/output/icon/icon.scp -Out tests/pi/output/icon/icon.txt -TimeoutMinutes 10
 *
 * The modes (the third script argument):
 *
 * make     writes into tests/pi/output/icon/: MLRIconEntry.js (the entry
 *          script in library mode with the tests' Settings prefix and
 *          run-log folder, then main()), icon.xpsm (one Script instance of
 *          that wrapper, md5sum empty, parameters made by the tool's own
 *          export functions, the telescope's train id odd on purpose),
 *          icon.scp, and two synthetic masters in batch/ for the by-hand
 *          ImageContainer check.
 * prepare  (from icon.scp) opens the scene four times: the view the icon
 *          runs on, the window active for its global execution, the
 *          original, and a reference corrected in process with the icon's
 *          parameters.
 * check    (from icon.scp, after the two executions) compares.
 * loadIcon (from icon.scp) the dialog lists the icon and loads it.
 * done     the last line.
 *
 * A failing "instance" command ends a command script and PixInsight then
 * waits: the driver's timeout is the failure signal (the console log is
 * beside the result file).
 */

#engine v8

#include <pjsr/UndoFlag.jsh>

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"
#include "MLRPiShared.js"

var MLR_ICON_ID = "MLRIconTest";
var MLR_ICON_VIEW = "MLRIconView";
var MLR_ICON_GLOBAL = "MLRIconGlobal";
var MLR_ICON_ORIGINAL = "MLRIconOriginal";
var MLR_ICON_REFERENCE = "MLRIconReference";

/*
 * A train id made odd on purpose (design 7.38 point 11): a space, both
 * quotes and a non-ASCII letter. No profile has it, so the plan warns and
 * uses none; what is tested is that it reaches the history step intact.
 */
var MLR_ICON_TRAIN = "odd \"train\" it's H\u03b1 7 nm";

var s_MLRIconOut = null;
var s_MLRIconLines = [];

function MLRIconEmit( line )
{
   s_MLRIconLines.push( line );
   console.writeln( "<end><cbr><raw>" + line + "</raw>" );
   console.flush();
   File.writeTextFile( s_MLRIconOut, s_MLRIconLines.join( "\n" ) + "\n" );
}

function MLRIconCheck( name, fn )
{
   try
   {
      const note = fn();
      MLRIconEmit( "PASS " + name + ((typeof note === "string" && note.length > 0) ? ": " + note : "") );
   }
   catch ( x )
   {
      MLRIconEmit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) +
                   ((x !== null && typeof x === "object" && x.stack !== undefined) ?
                    " | stack: " + String( x.stack ).split( "\n" ).slice( 1, 6 ).join( " | " ) : "") );
   }
}

function MLRIconAssert( condition, message )
{
   if ( !condition )
      throw new Error( message );
}

function MLRIconDir( root )
{
   return root + "/tests/pi/output/icon";
}

function MLRIconEnsureDir( dir )
{
   if ( !File.directoryExists( dir ) )
      File.createDirectory( dir, true );
}

function MLRIconEmptyDir( dir, pattern )
{
   MLRIconEnsureDir( dir );
   for ( const name of MLRIconList( dir, pattern ) )
      File.remove( dir + "/" + name );
}

/*
 * The names of the files in dir that match pattern (a regular expression).
 */
function MLRIconList( dir, pattern )
{
   const names = [];
   if ( !File.directoryExists( dir ) )
      return names;
   const f = new FileFind;
   if ( f.begin( dir + "/*" ) )
      do
         if ( !f.isDirectory && pattern.test( f.name ) )
            names.push( f.name );
      while ( f.next() );
   f.end();
   return names.sort();
}

/*
 * The scenes.json entry and its scene (the test scale).
 */
function MLRIconScene( root, name )
{
   const spec = JSON.parse( File.readTextFile( root + "/tests/pi/scenes.json" ) );
   const entry = spec.scenes.find( e => e.name === name );
   return { entry, scene: MLRTestScene( entry ) };
}

function MLRIconWindow( scene, entry, id )
{
   const W = scene.width;
   const channels = scene.composite;
   const w = new ImageWindow( W, scene.height, channels.length, 32, true, channels.length >= 3, id );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile,
                   ( y0, rows ) => channels.map( c => c.subarray( y0*W, (y0 + rows)*W ) ), { stripRows: 64 } );
   w.keywords = MLRTestKeywords( entry ).map( k => new FITSKeyword( k.name, k.value, "" ) );
   return w;
}

/*
 * The number of samples that differ between two views (-1 when the shapes
 * differ).
 */
function MLRIconDiff( a, b )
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

function MLRIconView( id )
{
   const w = ImageWindow.windowById( id );
   MLRIconAssert( !w.isNull, "no window " + id + "; open: " + ImageWindow.windows.map( q => q.mainView.id ).join( ", " ) );
   return w.mainView;
}

/*
 * The test's hook (not the tool's): the scene's plan options that an icon
 * cannot carry (the factor and pipeline options of the test scale), added
 * to what the icon's telescope parameter gives. make writes this function's
 * text into the wrapper, and prepare applies it to the reference, so that
 * both corrections run on the same options.
 */
function MLRIconPlanHook( extras )
{
   const imported = MLRImportTelescopeParameters;
   MLRImportTelescopeParameters = function()
   {
      return Object.assign( imported(), JSON.parse( extras ) );
   };
}

/*
 * The plan options of the window scene's entry, as text (factor, pipeline).
 */
function MLRIconExtras( entry )
{
   return JSON.stringify( entry.plan || {} );
}

/*
 * The parameters of an icon as { id: value }.
 */
function MLRIconParameters( id )
{
   const out = {};
   for ( const p of ProcessInstance.fromIcon( id ).parameters )
      out[p[0]] = p[1];
   return out;
}

// ----------------------------------------------------------------------------

function MLRIconMake( root )
{
   const dir = MLRIconDir( root );
   MLRIconEnsureDir( dir );
   MLRIconEmptyDir( dir + "/runlogs", /\.jsonl$/ );
   MLRIconEmptyDir( dir + "/reference-runlogs", /\.jsonl$/ );
   MLRIconEmptyDir( dir + "/batch", /\.xisf$/ );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   const { entry, scene } = MLRIconScene( root, "window" );
   const planOptions = MLRTestPlanOptions( entry, scene );
   let texts = null;
   MLRIconCheck( "iconMake: the scene's detection, and the icon's parameters from the tool's own export functions", () =>
   {
      // the detection whose sources the icon carries (per-reflection values
      // are kept only where their pattern is found again)
      const w = MLRIconWindow( scene, entry, "MLRIconMake" );
      const session = new MLRSession( w.mainView, { plan: planOptions, show: false, log: t => {} } );
      try
      {
         const failed = session.detect();
         MLRIconAssert( failed === null, "detection: " + ((failed !== null) ? failed.problems.join( "; " ) : "") );
         const r = session.result;
         const src = r.sources.find( s => s.lattices.some( L => L.accepted ) );
         MLRIconAssert( src !== undefined, "no source with an accepted lattice" );
         let adjust = MLRNewAdjust( { latticeAmount: 0.9 } );
         adjust = MLRAdjustSetReflection( adjust, src.id, "1,0", { amount: 0.75 }, "hand" );
         const plan = { focalRatio: planOptions.focalRatio, obstruction: planOptions.obstruction, trainId: MLR_ICON_TRAIN };
         texts = MLRSessionParameterTexts( adjust, r, plan, scene.width, scene.height );
      }
      finally
      {
         session.release();
         w.forceClose();
      }
      MLRIconAssert( typeof texts.sources === "string", "no sources text" );
      for ( const k of MLR_LAST_SESSION_PARAMS )
         if ( typeof texts[k] === "string" )
            MLRIconAssert( texts[k].indexOf( "\"" ) < 0 && !/[^\x20-\x7e]/.test( texts[k] ), k + " is not a command-line-safe text" );
      return "adjust " + texts.adjust.length + " characters, sources " + texts.sources.length + ", telescope " + texts.telescope;
   } );
   if ( texts === null )
   {
      MLRIconEmit( "DONE" );
      return;
   }

   // the icon: a snapshot of this script's instance with the parameters,
   // then the wrapper as its file and an empty md5sum (D260: runs any
   // source); the XPSM form as PixInsight writes it
   MLRSetSessionParameters( texts );
   const P = new Script;
   Parameters.clear();
   const wrapper = dir + "/MLRIconEntry.js";
   let xpsm = P.toSource( "XPSM 1.0" );
   xpsm = xpsm.replace( /<parameter id="filePath">[^<]*<\/parameter>/, "<parameter id=\"filePath\">" + wrapper + "</parameter>" );
   xpsm = xpsm.replace( /<parameter id="md5sum">[^<]*<\/parameter>/, "<parameter id=\"md5sum\"></parameter>" );
   xpsm = xpsm.replace( /(<instance[^>]* id=")[^"]+"/, "$1" + MLR_ICON_ID + "_instance\"" );
   File.writeTextFile( dir + "/icon.xpsm",
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<xpsm version=\"1.0\" xmlns=\"http://www.pixinsight.com/xpsm\">\n" + xpsm +
      "\n<icon id=\"" + MLR_ICON_ID + "\" instance=\"" + MLR_ICON_ID + "_instance\" xpos=\"8\" ypos=\"8\" workspace=\"Workspace01\"/>\n</xpsm>\n" );
   File.writeTextFile( dir + "/params.json", JSON.stringify( texts ) );

   // the wrapper: the tests' Settings prefix and log folder, as the suites
   // set them, and the test's plan hook
   File.writeTextFile( wrapper, [
      "#engine v8",
      "",
      "// Written by tests/pi/MLRIconTests.js (make; M12, design 7.38 point 11):",
      "// the entry script in library mode with the tests' Settings prefix and",
      "// run-log folder, then main(). An icon of the entry script itself would",
      "// write to the owner's log folder.",
      "",
      "#define MLR_LIBRARY_MODE",
      "#include \"../../../../src/MicrolensReflectionRemoval.js\"",
      "",
      "MLR_PROFILE_SETTINGS_PREFIX = \"MicrolensReflectionRemoval_Test/\";",
      "MLR_RUNLOG_FOLDER = " + JSON.stringify( dir + "/runlogs" ) + ";",
      "MLR_RUNLOG_DEFAULT = true;",
      "MLR_OTHERS_AUTO_DEFAULT = false;",
      "MLR_SURVEYS_AUTO_DEFAULT = false;",
      "MLR_EDGES_AUTO_DEFAULT = false;",
      "MLR_GHOSTS_DEFAULT = true;",
      "",
      MLRIconPlanHook.toString(),
      "",
      "MLRIconPlanHook( " + JSON.stringify( MLRIconExtras( entry ) ) + " );",
      "main();",
      "" ].join( "\n" ) );

   // the command script
   const me = root + "/tests/pi/MLRIconTests.js";
   const Run = mode => "run -a=\"" + dir + "/icon.txt\" -a=\"" + root + "\" -a=" + mode + " \"" + me + "\"";
   File.writeTextFile( dir + "/icon.scp", [
      "open \"" + dir + "/icon.xpsm\"",
      Run( "prepare" ),
      "instance --icon=" + MLR_ICON_ID + " " + MLR_ICON_VIEW,
      "instance --icon=" + MLR_ICON_ID + " -execute-global",
      Run( "check" ),
      Run( "loadIcon" ),
      Run( "done" ),
      "" ].join( "\n" ) );

   // two synthetic masters for the owner's ImageContainer check (by hand)
   MLRIconCheck( "iconBatch: two synthetic masters written for the ImageContainer check by hand", () =>
   {
      const names = [];
      for ( const name of [ "window", "windowGhost" ] )
      {
         const s = MLRIconScene( root, name );
         const w = MLRIconWindow( s.scene, s.entry, "MLRIconBatch_" + name );
         const file = dir + "/batch/MLRIconBatch_" + name + ".xisf";
         MLRIconAssert( MLRSaveWindowXISF( w, file ), "saveAs " + file );
         w.forceClose();
         names.push( File.extractNameAndExtension( file ) );
      }
      return "batch/: " + names.join( ", " );
   } );
   MLRIconEmit( "INFO wrote icon.xpsm (icon " + MLR_ICON_ID + "), MLRIconEntry.js, icon.scp; run icon.scp next" );
   MLRIconEmit( "DONE" );
}

function MLRIconPrepare( root )
{
   const dir = MLRIconDir( root );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   Settings.remove( MLRRunLogEnabledKey() );
   // the reference's run log apart, so that the tests' folder holds only
   // the icon's two runs (logged although off by default: D285)
   MLR_RUNLOG_FOLDER = dir + "/reference-runlogs";
   MLR_RUNLOG_DEFAULT = true;
   MLR_OTHERS_AUTO_DEFAULT = false;
   MLR_SURVEYS_AUTO_DEFAULT = false;
   MLR_EDGES_AUTO_DEFAULT = false;
   MLR_GHOSTS_DEFAULT = true;
   const { entry, scene } = MLRIconScene( root, "window" );
   MLRIconCheck( "iconFile: the icon read back from its file holds the parameters as written", () =>
   {
      const written = JSON.parse( File.readTextFile( dir + "/params.json" ) );
      const p = MLRIconParameters( MLR_ICON_ID );
      for ( const k of [ "version" ].concat( MLR_LAST_SESSION_PARAMS ) )
         MLRIconAssert( (typeof written[k] === "string") ? p[k] === written[k] : p[k] === undefined, k + " differs" );
      const t = MLRTelescopeFromText( p.telescope );
      MLRIconAssert( t.trainId === MLR_ICON_TRAIN, "train id " + JSON.stringify( t.trainId ) );
      return Object.keys( p ).join( ", " );
   } );
   const original = MLRIconWindow( scene, entry, MLR_ICON_ORIGINAL );
   const reference = MLRIconWindow( scene, entry, MLR_ICON_REFERENCE );
   const view = MLRIconWindow( scene, entry, MLR_ICON_VIEW );
   const global = MLRIconWindow( scene, entry, MLR_ICON_GLOBAL );
   for ( const w of [ original, reference, view, global ] )
      w.show();
   MLRIconCheck( "iconReference: the scene corrected in process with the icon's parameters", () =>
   {
      Parameters.clear();
      const p = MLRIconParameters( MLR_ICON_ID );
      for ( const k in p )
         Parameters.set( k, p[k] );
      MLRIconPlanHook( MLRIconExtras( entry ) );
      const T = new ElapsedTime;
      const r = MLRRunHeadless( reference.mainView, "replace" );
      Parameters.clear();
      MLRIconAssert( r.ok, "the reference run: " + (r.problems || []).join( "; " ) );
      const d = MLRIconDiff( reference.mainView, original.mainView );
      MLRIconAssert( d > 0, "the reference equals the scene: nothing corrected" );
      return d + " samples corrected (" + T.value.toFixed( 1 ) + " s)";
   } );
   File.writeTextFile( dir + "/state.json", JSON.stringify( { viewIndex: view.mainView.historyIndex,
                                                              globalIndex: global.mainView.historyIndex } ) );
   // the global execution runs on the active window
   global.bringToFront();
   MLRIconEmit( "INFO active window before the icon runs: " + ImageWindow.activeWindow.mainView.id );
}

function MLRIconCheckAll( root )
{
   const dir = MLRIconDir( root );
   const state = JSON.parse( File.readTextFile( dir + "/state.json" ) );
   const icon = MLRIconParameters( MLR_ICON_ID );

   MLRIconCheck( "iconView: the view the icon ran on equals the in-process reference bit for bit", () =>
   {
      const d = MLRIconDiff( MLRIconView( MLR_ICON_VIEW ), MLRIconView( MLR_ICON_REFERENCE ) );
      MLRIconAssert( d === 0, d + " samples differ" );
      const changed = MLRIconDiff( MLRIconView( MLR_ICON_VIEW ), MLRIconView( MLR_ICON_ORIGINAL ) );
      MLRIconAssert( changed > 0, "the view is unchanged" );
      return changed + " samples corrected, identical to the reference";
   } );

   MLRIconCheck( "iconHistory: one step more, a Script instance holding adjust, sources and telescope with the odd train id intact", () =>
   {
      const v = MLRIconView( MLR_ICON_VIEW );
      MLRIconAssert( v.historyIndex === state.viewIndex + 1, "history index " + v.historyIndex + ", before " + state.viewIndex );
      const pc = v.processing;
      const e = pc[pc.length - 1];
      MLRIconAssert( e.processId() === "Script", "the step is " + e.processId() );
      const p = {};
      for ( const q of e.parameters )
         p[q[0]] = q[1];
      for ( const k of [ "version", "adjust", "sources", "telescope" ] )
         MLRIconAssert( typeof p[k] === "string" && p[k].length > 0, "the step has no " + k );
      const t = MLRTelescopeFromText( p.telescope );
      MLRIconAssert( t.trainId === MLR_ICON_TRAIN, "train id " + JSON.stringify( t.trainId ) );
      const applied = MLRAdjustToJSON( MLRAdjustFromJSON( MLRParamDecode( p.adjust ) ) );
      const asked = MLRAdjustToJSON( MLRAdjustFromJSON( MLRParamDecode( icon.adjust ) ) );
      MLRIconAssert( applied === asked, "the step's adjust " + applied + ", the icon's " + asked );
      return "parameters " + Object.keys( p ).join( ", " ) + "; train id " + MLRAsciiJSON( JSON.stringify( t.trainId ) );
   } );

   MLRIconCheck( "iconGlobal: the global execution made <id>_mlr, equal to the reference; its own window unchanged", () =>
   {
      const out = MLRIconView( MLR_ICON_GLOBAL + "_mlr" );
      const d = MLRIconDiff( out, MLRIconView( MLR_ICON_REFERENCE ) );
      MLRIconAssert( d === 0, d + " samples differ from the reference" );
      const g = MLRIconView( MLR_ICON_GLOBAL );
      MLRIconAssert( MLRIconDiff( g, MLRIconView( MLR_ICON_ORIGINAL ) ) === 0, "the active window changed" );
      MLRIconAssert( g.historyIndex === state.globalIndex, "the active window's history moved" );
      return out.id + " identical to the reference";
   } );

   MLRIconCheck( "iconUndo: one undo restores the scene bit for bit", () =>
   {
      const v = MLRIconView( MLR_ICON_VIEW );
      v.window.undo();
      const d = MLRIconDiff( v, MLRIconView( MLR_ICON_ORIGINAL ) );
      MLRIconAssert( d === 0, d + " samples differ after the undo" );
      MLRIconAssert( v.historyIndex === state.viewIndex, "history index " + v.historyIndex );
      return "history index " + v.historyIndex;
   } );

   MLRIconCheck( "iconLogs: the tests' log folder holds the two runs; the owner's has none of them", () =>
   {
      const folder = dir + "/runlogs";
      const names = MLRIconList( folder, /\.jsonl$/ );
      MLRIconAssert( names.length === 2, "logs: " + names.join( ", " ) );
      const outcomes = [];
      for ( const n of names )
      {
         const recs = File.readTextFile( folder + "/" + n ).split( "\n" ).filter( l => l.length > 0 ).map( l => JSON.parse( l ) );
         MLRIconAssert( recs[0].e === "start" && recs[0].kind === "headless", n + ": start " + JSON.stringify( recs[0] ).substring( 0, 120 ) );
         const end = recs[recs.length - 1];
         MLRIconAssert( end.e === "end" && end.outcome === "applied", n + ": end " + JSON.stringify( end ) );
         outcomes.push( recs.map( q => q.e ).join( " " ) );
      }
      MLRIconAssert( names.some( n => n.indexOf( MLR_ICON_VIEW ) >= 0 ) && names.some( n => n.indexOf( MLR_ICON_GLOBAL ) >= 0 ),
                     "the logs name " + names.join( ", " ) );
      const own = File.homeDirectory.replace( /\\/g, "/" ) + "/MicrolensReflectionRemoval/logs";
      const ours = MLRIconList( own, /MLRIcon/ );
      MLRIconAssert( ours.length === 0, "in the owner's folder: " + ours.join( ", " ) );
      return outcomes.join( "; " );
   } );
}

/*
 * loadIcon (9.1): the dialog on the scene with the test's icon on the
 * workspace: Load settings lists the icon (the wrapper counts as the tool's
 * file here) and loads its adjustments, never running it.
 */
function MLRIconLoad( root )
{
   const dir = MLRIconDir( root );
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
   // the dialog's run log apart from the icon's two runs
   MLR_RUNLOG_FOLDER = dir + "/reference-runlogs";
   MLR_RUNLOG_DEFAULT = true;
   MLR_OTHERS_AUTO_DEFAULT = false;
   MLR_SURVEYS_AUTO_DEFAULT = false;
   MLR_EDGES_AUTO_DEFAULT = false;
   MLR_GHOSTS_DEFAULT = true;
   MLR_TOOL_SCRIPT_NAMES.push( "MLRIconEntry" );
   const { entry, scene } = MLRIconScene( root, "window" );
   MLRIconCheck( "loadIcon: the dialog on the scene with the icon on the workspace: Load settings lists the icon and loads its adjustments", () =>
   {
      const w = MLRIconWindow( scene, entry, "MLRIconLoad" );
      const dlg = new MLRDialog( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), autoDetect: false, rememberFocal: false } );
      try
      {
         const icons = dlg.m_LoadSources().icons;
         const icon = icons.find( q => q.id === MLR_ICON_ID );
         MLRIconAssert( icon !== undefined, "the icons listed: " + icons.map( q => q.id ).join( ", " ) );
         MLRIconAssert( dlg.loadSettingsButton.enabled, "Load settings greyed" );
         // the window's line of the icon (no last session)
         const win = new MLRLoadDialog( dlg, null, icons );
         const k = win.choices.findIndex( c => c.kind === "icon" && c.id === MLR_ICON_ID );
         MLRIconAssert( k >= 0 && win.radios[k].text === MLRLoadIconText( icon ), "the window's list" );
         const line = win.radios[k].text;
         MLRIconAssert( dlg.runDetection(), "detection: " + dlg.statusLabel.text );
         const r = dlg.loadSettings( { kind: "icon", id: MLR_ICON_ID } );
         MLRIconAssert( r !== null && r.kind === "icon", "nothing loaded" );
         const want = MLRAdjustToJSON( MLRAdjustFromJSON( MLRParamDecode( MLRIconParameters( MLR_ICON_ID ).adjust ) ) );
         MLRIconAssert( MLRAdjustToJSON( dlg.adjust ) === want, "the adjust " + MLRAdjustToJSON( dlg.adjust ) + " | " + want );
         MLRIconAssert( dlg.session.options.plan.trainId === MLR_ICON_TRAIN, "the plan's train id" );
         MLRIconAssert( dlg.statusLabel.text.indexOf( "Loaded the settings of the icon " + MLR_ICON_ID + ". " +
                                                      MLR_DIALOG_LOAD_DETECT ) === 0,
                        "status: " + dlg.statusLabel.text.split( "\n" )[0] );
         return "listed as \"" + line + "\"; its adjust loaded, the telescope values for the next detection";
      }
      finally
      {
         dlg.endRunLog();
         dlg.onClose();
         w.forceClose();
         MLRPersistenceClear( MLR_PROFILE_SETTINGS_PREFIX );
      }
   } );
}

function MLRIconDone()
{
   const passed = s_MLRIconLines.filter( l => /^PASS /.test( l ) ).length;
   const failed = s_MLRIconLines.filter( l => /^FAIL /.test( l ) ).length;
   MLRIconEmit( "DONE " + passed + " passed, " + failed + " failed" );
}

function MLRIconMain()
{
   s_MLRIconOut = Runtime.jsArguments[0];
   const root = Runtime.jsArguments[1].replace( /\\/g, "/" ).replace( /\/+$/, "" );
   const mode = Runtime.jsArguments[2];
   // the modes of one command script append to one result file
   if ( File.exists( s_MLRIconOut ) )
      s_MLRIconLines = File.readTextFile( s_MLRIconOut ).split( "\n" ).filter( l => l.length > 0 && !/^DONE/.test( l ) );
   try
   {
      if ( mode === "make" )
         MLRIconMake( root );
      else if ( mode === "prepare" )
         MLRIconPrepare( root );
      else if ( mode === "check" )
         MLRIconCheckAll( root );
      else if ( mode === "loadIcon" )
         MLRIconLoad( root );
      else if ( mode === "done" )
         MLRIconDone();
      else
         MLRIconEmit( "FAIL mode: unknown mode " + mode );
   }
   catch ( x )
   {
      MLRIconEmit( "FAIL unexpected (" + mode + "): " + x + (x.stack !== undefined ? " | " + String( x.stack ).replace( /\n/g, " | " ) : "") );
      if ( mode === "make" )
         MLRIconEmit( "DONE" );
   }
}

MLRIconMain();

// ----------------------------------------------------------------------------
// EOF MLRIconTests.js - Released 2026-12-06
