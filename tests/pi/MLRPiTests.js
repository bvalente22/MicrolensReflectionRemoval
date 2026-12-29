// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPiTests.js - Released 2026-11-29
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
 * PixInsight tests of the adapter and the headless session (milestone M8,
 * design sections 9.4 and 12): strip round trips, maps from strips,
 * keywords and properties into the plan, an XISF file round trip, window
 * naming, properties, one undo step, and synthetic scenes through the full
 * adapter compared with the Node reference (tests/pi/reference.js).
 *
 * Run unattended in a new instance:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRPiTests.js -Before tests/pi/reference.js
 *
 * Runtime.jsArguments[0] is the result file. Each test writes one line,
 * "PASS <name>" or "FAIL <name>: <reason>"; "INFO" lines carry numbers;
 * the last line is "DONE <passed> passed, <failed> failed".
 */

#engine v8

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"
#include "MLRPiShared.js"
#include "../../src/pi/MLRSession.js"

var s_MLRTestOut = null;
var s_MLRTestLines = [];
var s_MLRTestPassed = 0;
var s_MLRTestFailed = 0;
var s_MLRTestWindows = [];

function MLRTestEmit( line )
{
   s_MLRTestLines.push( line );
   console.writeln( line );
   console.flush();
   File.writeTextFile( s_MLRTestOut, s_MLRTestLines.join( "\n" ) + "\n" );
}

/*
 * Runs one test: fn returns nothing (pass), a string (pass with a note) or
 * throws (fail).
 */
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
      MLRTestEmit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) );
   }
}

function MLRTestAssert( condition, message )
{
   if ( !condition )
      throw new Error( message );
}

/*
 * A new hidden 32-bit float window holding the given channels, with FITS
 * keywords [ { name, value } ].
 */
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

function MLRTestRandomChannels( W, H, nc, seed )
{
   const rng = new MLRRandom( seed );
   const out = [];
   for ( let c = 0; c < nc; ++c )
   {
      const a = new Float32Array( W*H );
      for ( let i = 0; i < a.length; ++i )
         a[i] = rng.uniform();
      out.push( a );
   }
   return out;
}

function MLRTestSameArrays( a, b, what )
{
   MLRTestAssert( a.length === b.length, what + ": " + a.length + " vs " + b.length + " channels" );
   for ( let c = 0; c < a.length; ++c )
   {
      MLRTestAssert( a[c].length === b[c].length, what + ": channel " + c + " length" );
      for ( let i = 0; i < a[c].length; ++i )
         if ( a[c][i] !== b[c][i] && !(a[c][i] !== a[c][i] && b[c][i] !== b[c][i]) )
            throw new Error( what + ": channel " + c + " sample " + i + ": " + a[c][i] + " vs " + b[c][i] );
   }
}

// ----------------------------------------------------------------------------
// Adapter
// ----------------------------------------------------------------------------

function MLRTestAdapter( outDir )
{
   const W = 301;
   const H = 203;
   const rgb = MLRTestRandomChannels( W, H, 3, 11 );
   let w3 = null;

   MLRTestCheck( "strip round trip, RGB, 64-row writes and whole-channel reads, exact", () =>
   {
      w3 = MLRTestWindow( rgb, W, H, "MLRTestRGB", null );
      MLRTestSameArrays( MLRReadChannels( w3.mainView.image ), rgb, "read back" );
      const strip = MLRReadStrip( w3.mainView.image, 50, 17 );
      MLRTestSameArrays( strip, rgb.map( c => c.subarray( 50*W, 67*W ) ), "strip 50..66" );
   } );

   MLRTestCheck( "strip round trip, mono, 37-row writes, exact", () =>
   {
      const mono = MLRTestRandomChannels( W, H, 1, 12 );
      const w = new ImageWindow( W, H, 1, 32, true, false, "MLRTestMono" );
      s_MLRTestWindows.push( w );
      MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile, ( y0, rows ) => [ mono[0].subarray( y0*W, (y0 + rows)*W ) ],
                      { stripRows: 37 } );
      MLRTestSameArrays( MLRReadChannels( w.mainView.image ), mono, "read back" );
      MLRTestAssert( !w.mainView.image.isColor && w.mainView.image.numberOfChannels === 1, "mono window" );
   } );

   MLRTestCheck( "maps from 37-row strips equal maps from whole channels", () =>
   {
      const a = MLRBuildMapsFromImage( w3.mainView.image, 8, { stripRows: 37 } );
      const b = MLRBuildMaps( rgb, W, H, 8 );
      MLRTestAssert( a.width === b.width && a.height === b.height, "map size" );
      MLRTestSameArrays( a.mean, b.mean, "mean maps" );
      MLRTestSameArrays( a.suppressed, b.suppressed, "suppressed maps" );
      MLRTestSameArrays( a.sigma, b.sigma, "sigma maps" );
   } );

   MLRTestCheck( "keywords and XISF properties into MLRPlanRun (IC2220-like header)", () =>
   {
      const w = MLRTestWindow( [ rgb[0] ], W, H, "MLRTestHeader", [
         { name: "XPIXSZ", value: "7.52" }, { name: "XBINNING", value: "2" }, { name: "YBINNING", value: "2" },
         { name: "FOCALLEN", value: "3456.5415" }, { name: "FILTER", value: "'HA'" } ] );
      const v = w.mainView;
      v.setPropertyValue( "Instrument:Sensor:XPixelSize", 7.52, PropertyType_Float64 );
      v.setPropertyValue( "Instrument:Filter:Name", "HA", PropertyType_String );
      const input = MLRViewInput( v );
      MLRTestAssert( input.keywords.length === 5, "5 keywords read, got " + input.keywords.length );
      MLRTestAssert( input.keywords.some( k => k.name === "FILTER" && MLRKeywordText( k.value ) === "HA" ), "FILTER value" );
      MLRTestAssert( input.properties.some( p => p.id === "Instrument:Sensor:XPixelSize" && p.value === 7.52 ),
                     "pixel-size property" );
      const plan = MLRPlanRun( input, {} );
      MLRTestAssert( plan.ready, "plan ready: " + plan.problems.join( "; " ) );
      MLRTestAssert( Math.abs( plan.pipeline.pitchUm - 3.76 ) < 1e-12, "pitch " + plan.pipeline.pitchUm );
      MLRTestAssert( plan.summary.sources.pixelSizeX === "property:Instrument:Sensor:XPixelSize", "property wins" );
      MLRTestAssert( Math.abs( plan.pipeline.s - 0.65628/3.76 ) < 1e-12, "s " + plan.pipeline.s );
      MLRTestAssert( plan.summary.train === "cdk20" && plan.summary.camera === "moravian-c5a-100m", "profiles " +
                     plan.summary.train + ", " + plan.summary.camera );
      return "pitch 3.76, f/" + plan.pipeline.focalRatio.toFixed( 3 ) + ", s " + plan.pipeline.s.toFixed( 5 );
   } );

   MLRTestCheck( "XISF file round trip: pixels, keywords and an MLR property", () =>
   {
      w3.keywords = [ new FITSKeyword( "XPIXSZ", "3.76", "" ), new FITSKeyword( "FILTER", "'NoFilter'", "" ) ];
      MLRSetJSONProperty( w3.mainView, "MLR:Test", { a: 1, b: [ 2, 3 ] } );
      const file = outDir + "/MLRTestRoundTrip.xisf";
      MLRTestAssert( MLRSaveWindowXISF( w3, file ), "saveAs" );
      const opened = ImageWindow.open( file );
      MLRTestAssert( opened.length === 1, "opened " + opened.length );
      const w = opened[0];
      s_MLRTestWindows.push( w );
      MLRTestSameArrays( MLRReadChannels( w.mainView.image ), rgb, "pixels after the file round trip" );
      const kw = MLRViewKeywords( w.mainView );
      MLRTestAssert( kw.some( k => k.name === "XPIXSZ" && MLRKeywordNumber( k.value ) === 3.76 ), "XPIXSZ keyword" );
      const p = JSON.parse( w.mainView.propertyValue( "MLR:Test" ) );
      MLRTestAssert( p.a === 1 && p.b[1] === 3, "MLR:Test property" );
      File.remove( file );
   } );

   MLRTestCheck( "window ids are made unique and valid", () =>
   {
      MLRTestAssert( MLRUniqueWindowId( "MLRTestRGB" ) === "MLRTestRGB_1", "first suffix: " + MLRUniqueWindowId( "MLRTestRGB" ) );
      const w = MLRNewOutputWindow( 8, 8, 1, "MLRTestRGB", 32, true );
      s_MLRTestWindows.push( w );
      MLRTestAssert( w.mainView.id === "MLRTestRGB_1", "new window id " + w.mainView.id );
      MLRTestAssert( MLRUniqueWindowId( "MLRTestRGB" ) === "MLRTestRGB_2", "second suffix" );
      MLRTestAssert( MLRValidImageId( "a-b c" ) === "a_b_c" && MLRValidImageId( "1abc" ) === "_1abc", "sanitised ids" );
   } );

   MLRTestCheck( "core and PJSR coordinates differ by half a pixel", () =>
   {
      const p = MLRCoreToPJSR( { x: 10, y: 20 } );
      const q = MLRPJSRToCore( p );
      MLRTestAssert( p.x === 10.5 && p.y === 20.5 && q.x === 10 && q.y === 20, "conversion" );
   } );
}

// ----------------------------------------------------------------------------
// Synthetic scenes through the session
// ----------------------------------------------------------------------------

function MLRTestScenes( baseDir, reference )
{
   const spec = JSON.parse( File.readTextFile( baseDir + "/scenes.json" ) );
   for ( const entry of spec.scenes )
   {
      const ref = reference.scenes[entry.name];
      const name = entry.name;
      let scene = null;
      let w = null;
      let session = null;
      let r = null;
      MLRTestCheck( name + ": the synthetic scene generated in PixInsight matches Node's", () =>
      {
         scene = MLRTestScene( entry );
         const c = MLRTestChecksum( scene.composite );
         MLRTestAssert( c.count === ref.composite.count, "sample count" );
         MLRTestAssert( Math.abs( c.sum - ref.composite.sum ) <= 1e-9*Math.abs( ref.composite.sum ), "sum " + c.sum + " vs " + ref.composite.sum );
         return (c.hash === ref.composite.hash) ? "bit-identical" : "within 1e-9 (not bit-identical: hash " + c.hash +
                                                                    " vs " + ref.composite.hash + ")";
      } );
      if ( scene === null )
         continue;
      MLRTestCheck( name + ": the session reproduces the Node result", () =>
      {
         w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRTest_" + name, MLRTestKeywords( entry ) );
         session = new MLRSession( w.mainView, {
            plan: MLRTestPlanOptions( entry, scene ), corrected: "newWindow",
            mask: { mode: "absolute", channels: "perChannel" },
            extraMasks: [ { mode: "geometry" }, { mode: "normalised" } ], grid: true, show: false,
            log: t => console.writeln( t ) } );
         r = session.run();
         MLRTestAssert( r.ok, "session failed: " + r.problems.join( "; " ) );
         const corrected = MLRReadChannels( ImageWindow.windowById( r.windows.corrected ).mainView.image );
         const mask = MLRReadChannels( ImageWindow.windowById( r.windows.mask ).mainView.image );
         const summary = MLRTestSummary( session.result, r.removal, MLRTestChecksum( corrected ), MLRTestChecksum( mask ) );
         const diffs = MLRTestCompare( summary, ref.summary, { px: 0.05, relative: 1e-4, z: 0.05, checksum: 1e-5, count: 1e-3 } );
         const exact = summary.corrected.hash === ref.summary.corrected.hash && summary.mask.hash === ref.summary.mask.hash;
         MLRTestEmit( "INFO " + name + ": pipeline " + r.timings.pipeline.toFixed( 1 ) + " s in PixInsight, " +
                      ref.seconds.toFixed( 1 ) + " s in Node (whole run); corrected and mask " +
                      (exact ? "bit-identical to Node" : "not bit-identical to Node") );
         MLRTestAssert( diffs.length === 0, diffs.join( "; " ) );
         return summary.sources.length + " source(s), K " + summary.sources.map( s => (s.lattices.length > 0) ? s.lattices[0].K.toFixed( 2 ) : "-" ).join( ", " ) +
                ", ghosts removed " + r.removal.ghosts;
      } );
      if ( r === null || !r.ok )
         continue;
      MLRTestCheck( name + ": output windows have the ids of design 7.10", () =>
      {
         const id = w.mainView.id;
         MLRTestAssert( r.windows.corrected === id + "_mlr", "corrected " + r.windows.corrected );
         MLRTestAssert( r.windows.mask === id + "_mlr_mask", "mask " + r.windows.mask );
         MLRTestAssert( r.windows.masks.geometry === id + "_mlr_mask_geometry", "geometry mask " + r.windows.masks.geometry );
         MLRTestAssert( r.fieldMap !== null && r.fieldMap.tier >= 1, "field map tier " + (r.fieldMap && r.fieldMap.tier) );
         MLRTestAssert( r.windows.grid === id + "_mlr_grid", "grid " + r.windows.grid );
         const g = ImageWindow.windowById( r.windows.grid ).mainView.image;
         MLRTestAssert( Math.max( g.width, g.height ) === 2048 && g.numberOfChannels === 3 && g.bitsPerSample === 8,
                        "grid image " + g.width + "x" + g.height + "x" + g.numberOfChannels + " " + g.bitsPerSample + " bit" );
         for ( const wid of [ r.windows.corrected, r.windows.mask, r.windows.masks.geometry, r.windows.masks.normalised ] )
            s_MLRTestWindows.push( ImageWindow.windowById( wid ) );
         s_MLRTestWindows.push( ImageWindow.windowById( r.windows.grid ) );
      } );
      MLRTestCheck( name + ": output windows carry MLR:Version, MLR:Sources, MLR:Geometry and the mask scale", () =>
      {
         for ( const wid of [ r.windows.corrected, r.windows.mask, r.windows.grid ] )
         {
            const v = ImageWindow.windowById( wid ).mainView;
            MLRTestAssert( v.propertyValue( "MLR:Version" ) === VERSION, wid + " MLR:Version" );
            const sources = JSON.parse( v.propertyValue( "MLR:Sources" ) );
            MLRTestAssert( sources.length === r.report.length, wid + " MLR:Sources" );
            MLRTestAssert( JSON.parse( v.propertyValue( "MLR:Geometry" ) ).length === r.lattices.length, wid + " MLR:Geometry" );
         }
         const m = ImageWindow.windowById( r.windows.masks.normalised ).mainView;
         MLRTestAssert( m.propertyValue( "MLR:MaskScale" ) > 0 && m.propertyValue( "MLR:MaskMode" ) === "normalised", "normalised mask" );
         MLRTestAssert( JSON.parse( m.propertyValue( "MLR:Accepted" ) ).some( a => a ), "MLR:Accepted" );
      } );
      MLRTestCheck( name + ": target - absolute mask = corrected where the clamp is inactive; untouched outside the footprint", () =>
      {
         const target = session.channels;
         const corrected = MLRReadChannels( ImageWindow.windowById( r.windows.corrected ).mainView.image );
         const mask = MLRReadChannels( ImageWindow.windowById( r.windows.mask ).mainView.image );
         let mismatch = 0;
         let outside = 0;
         for ( let c = 0; c < target.length; ++c )
            for ( let i = 0; i < target[c].length; ++i )
            {
               if ( mask[c][i] === 0 )
               {
                  if ( corrected[c][i] !== target[c][i] )
                     ++outside;
               }
               else if ( Math.fround( target[c][i] - mask[c][i] ) !== corrected[c][i] )
                  ++mismatch;
            }
         MLRTestAssert( outside === 0, outside + " samples changed outside the footprint" );
         let core = 0;
         for ( const it of r.removal.rCore )
            core += target.length*Math.PI*it.rCore*it.rCore;
         MLRTestAssert( mismatch <= r.removal.clamped + Math.ceil( 1.1*core + 10 ),
                        mismatch + " mismatches against " + r.removal.clamped + " clamped and about " + Math.round( core ) + " core samples" );
         return mismatch + " samples differ (" + r.removal.clamped + " clamped, about " + Math.round( core ) + " in the core)";
      } );
      if ( name === "windowGhost" )
      {
         MLRTestCheck( name + ": MLR:Ghost and MLR:Adjust on the outputs; the ghost removed and the rings left", () =>
         {
            const v = ImageWindow.windowById( r.windows.corrected ).mainView;
            const ghosts = JSON.parse( v.propertyValue( "MLR:Ghost" ) );
            const removed = ghosts.filter( g => g.selected && g.accepted );
            MLRTestAssert( removed.length === 2, "two ghost edges removed: " + ghosts.map( g => g.R0.toFixed( 1 ) + " " + g.note ).join( "; " ) );
            const adjust = JSON.parse( v.propertyValue( "MLR:Adjust" ) );
            MLRTestAssert( adjust.latticeAmount === 1 && adjust.ghostAmount === 1, "MLR:Adjust defaults" );
            return removed.map( g => g.R0.toFixed( 1 ) ).join( ", " ) + " px removed";
         } );
         MLRTestCheck( name + ": the controls survive the instance parameters (Parameters) bit for bit", () =>
         {
            const a = MLRNewAdjust( { latticeAmount: 0.7, ghostAmount: -0.4, discScale: 1.03, distortion: 0.2,
                                      nudges: { S1: { all: [ 0.25, -1 ] } }, ghostEdges: { S1: [ 42.3 ] } } );
            Parameters.clear();
            MLRExportAdjustParameters( a );
            const b = MLRImportAdjustParameters();
            Parameters.clear();
            MLRTestAssert( MLRAdjustToJSON( b ) === MLRAdjustToJSON( a ), MLRAdjustToJSON( b ) );
         } );
         MLRTestCheck( name + ": ghostAmount 0 in the session equals the lattice-only removal of revision 6", () =>
         {
            const s0 = new MLRSession( w.mainView, { plan: MLRTestPlanOptions( entry, scene ), corrected: "newWindow",
                                                     adjust: { ghostAmount: 0 }, show: false, log: t => {} } );
            const r0 = s0.run();
            const out0 = MLRReadChannels( ImageWindow.windowById( r0.windows.corrected ).mainView.image );
            const plan6 = MLRRemovalPlan( s0.result.lattices, scene.width, scene.height, scene.channelCount, {} );
            const ref6 = MLRApplyRemoval( s0.channels, scene.width, scene.height, plan6, { skyModels: s0.result.located.skyModels } );
            MLRTestSameArrays( out0, ref6.channels, "ghostAmount 0" );
            ImageWindow.windowById( r0.windows.corrected ).forceClose();
            s0.release();
         } );
         MLRTestCheck( name + ": a preview as target: only the preview changes, equal to the full correction there", () =>
         {
            const pw = w.createPreview( new Rect( 600, 300, 760, 450 ), "MLRTestPreview" );
            const before = MLRReadChannels( w.mainView.image );
            const sp = new MLRSession( pw, { plan: MLRTestPlanOptions( entry, scene ), corrected: "replace", show: false,
                                             log: t => {} } );
            const rp = sp.run();
            MLRTestAssert( rp.ok && rp.removal.ghosts > 0, "the preview session ran with the ghost" );
            MLRTestSameArrays( MLRReadChannels( w.mainView.image ), before, "the main view is unchanged" );
            const full = MLRReadChannels( ImageWindow.windowById( r.windows.corrected ).mainView.image );
            const prev = MLRReadChannels( pw.image );
            let diff = 0;
            for ( let c = 0; c < full.length; ++c )
               for ( let j = 0; j < 150; ++j )
                  for ( let i = 0; i < 160; ++i )
                     if ( prev[c][j*160 + i] !== full[c][(300 + j)*scene.width + 600 + i] )
                        ++diff;
            sp.release();
            w.deletePreview( pw );
            MLRTestAssert( diff === 0, diff + " preview samples differ from the full correction" );
            return "160x150 preview written alone, bit-identical to the full correction there";
         } );
      }
      if ( name === "window" )
         MLRTestCheck( name + ": an in-place correction is one history step and undoes exactly", () =>
         {
            const v = w.mainView;
            const before = MLRReadChannels( v.image );
            const h0 = v.historyIndex;
            const plan = MLRPipelineRemovalPlan( session.result.sources, session.result.lattices, scene.width, scene.height,
                                                 scene.channelCount, session.plan.pipeline );
            const c = MLRWriteCorrected( v, session.channels, plan, { mode: "replace", skyModels: session.result.located.skyModels,
                                                                       result: session.result, show: false } );
            MLRTestAssert( c.replaced, "the target was modified" );
            MLRTestAssert( v.historyIndex === h0 + 1, "history index " + h0 + " -> " + v.historyIndex );
            const corrected = MLRReadChannels( ImageWindow.windowById( r.windows.corrected ).mainView.image );
            MLRTestSameArrays( MLRReadChannels( v.image ), corrected, "in place equals the new-window output" );
            w.undo();
            MLRTestAssert( v.historyIndex === h0, "history index after undo " + v.historyIndex );
            MLRTestSameArrays( MLRReadChannels( v.image ), before, "after undo" );
            w.redo();
            MLRTestSameArrays( MLRReadChannels( v.image ), corrected, "after redo" );
         } );
      if ( session !== null )
         session.release();
   }
}

// ----------------------------------------------------------------------------
// M11d (design 9.1, "In PixInsight"): the interior stage alone
// ----------------------------------------------------------------------------

function MLRTestStage( reference )
{
   const ref = reference.stage;
   let sc = null;
   MLRTestCheck( "stage (M11d): the warped stepped scene gives the same candidates, alignment, feet and rings verdicts as Node", () =>
   {
      MLRTestAssert( ref !== undefined, "no stage entry in reference.json: run node tests/pi/reference.js" );
      sc = MLRSyntheticStageScene( MLRTestStageSpec() );
      const T = new ElapsedTime;
      MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, { ref: 0 } );
      const verdicts = MLRTestStageVerdicts( sc.lattice );
      MLRTestAssert( verdicts === ref.verdicts, verdicts + " against Node's " + ref.verdicts );
      MLRTestAssert( sc.lattice.ownRings !== undefined && Object.keys( sc.lattice.ownRings.tables ).length > 0, "no rings kept" );
      return verdicts + " (" + T.text + ")";
   } );
   if ( sc === null )
      return;
   MLRTestCheck( "stage (M11d): a view corrected with the rings on (ownRings 1) equals Node's", () =>
   {
      const W = sc.maps.fullWidth;
      const H = sc.maps.fullHeight;
      const flat = new Float32Array( W*H ).fill( 0.5 );
      const w = MLRTestWindow( [ flat ], W, H, "MLRTest_stage", [] );
      const plan = MLRRemovalPlan( [ sc.lattice ], W, H, 1, { adjust: MLRNewAdjust( { ownRings: 1 } ) } );
      const corrected = MLRApplyRemoval( MLRReadChannels( w.mainView.image ), W, H, plan, {} ).channels;
      const v = MLRTestWindow( corrected, W, H, "MLRTest_stage_rings", [] );
      const c = MLRTestChecksum( MLRReadChannels( v.mainView.image ) );
      MLRTestAssert( c.count === ref.corrected.count, "sample count" );
      MLRTestAssert( Math.abs( c.sum - ref.corrected.sum ) <= 1e-9*Math.abs( ref.corrected.sum ), "sum " + c.sum + " vs " + ref.corrected.sum );
      return (c.hash === ref.corrected.hash) ? "bit-identical to Node" : "within 1e-9 of Node's sum (not bit-identical)";
   } );
   MLRTestCheck( "stage (M11d): the adjust parameter keeps ownRings through an icon (Parameters)", () =>
   {
      const a = MLRNewAdjust( { ownRings: 1, softenEdges: 0.02 } );
      Parameters.clear();
      MLRExportAdjustParameters( a );
      const b = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( b ) === MLRAdjustToJSON( a ) && b.ownRings === 1, MLRAdjustToJSON( b ) );
      return MLRAdjustToJSON( b );
   } );
}

// ----------------------------------------------------------------------------
// M11e (design 9.1, "In PixInsight"): the background floor
// ----------------------------------------------------------------------------

function MLRTestFloor( reference )
{
   const ref = reference.floor;
   const Corrected = ( sc, id, adjust, rows ) =>
   {
      const W = sc.width;
      const H = sc.height;
      const w = MLRTestWindow( sc.composite, W, H, id, [] );
      const channels = MLRReadChannels( w.mainView.image );
      const sky = MLRLocateSkyModels( MLRBuildMapsFromImage( w.mainView.image, 2, { stripRows: 37 } ) );
      const plan = MLRRemovalPlan( [ sc.truth.lattice ], W, H, 1, { adjust: MLRNewAdjust( adjust ) } );
      const c = MLRWriteCorrected( w.mainView, channels, plan, { mode: "newWindow", skyModels: sky, show: false, stripRows: rows } );
      const out = ImageWindow.windowById( c.id );
      s_MLRTestWindows.push( out );
      return { c, image: MLRReadChannels( out.mainView.image ) };
   };
   MLRTestCheck( "floor (M11e): a view corrected with the background floor equals Node's, with 37- and 64-row writes", () =>
   {
      MLRTestAssert( ref !== undefined, "no floor entry in reference.json: run node tests/pi/reference.js" );
      const sc = MLRTestFloorScene( {} );
      const T = new ElapsedTime;
      const a = Corrected( sc, "MLRTest_floor37", { floor: { area: MLR_TEST_FLOOR_AREA } }, 37 );
      const seconds = T.value;
      const b = Corrected( sc, "MLRTest_floor64", { floor: { area: MLR_TEST_FLOOR_AREA } }, 64 );
      MLRTestSameArrays( a.image, b.image, "37- against 64-row writes" );
      const c = MLRTestChecksum( a.image );
      MLRTestAssert( c.count === ref.corrected.count, "sample count" );
      MLRTestAssert( Math.abs( c.sum - ref.corrected.sum ) <= 1e-9*Math.abs( ref.corrected.sum ), "sum " + c.sum + " vs " + ref.corrected.sum );
      MLRTestAssert( a.c.lifted === ref.lifted && a.c.lifted > 0, "lifted " + a.c.lifted + " vs Node's " + ref.lifted );
      MLRTestAssert( JSON.stringify( a.c.floor.lines ) === JSON.stringify( ref.lines ), JSON.stringify( a.c.floor.lines ) );
      return ((c.hash === ref.corrected.hash) ? "bit-identical to Node" : "within 1e-9 of Node's sum (not bit-identical)") + "; " +
             a.c.lifted + " lifted; " + a.c.floor.lines.join( "; " ) + " (" + seconds.toFixed( 2 ) + " s with its map)";
   } );
   MLRTestCheck( "floor (M11e): the adjust parameter keeps floor through an icon, and a replay on a second image reads the area there", () =>
   {
      MLRTestAssert( reference.floorReplay !== undefined, "no floorReplay entry in reference.json" );
      const a = MLRNewAdjust( { latticeAmount: 0.9, floor: { area: MLR_TEST_FLOOR_AREA, offset: -0.2, follow: 0 } } );
      Parameters.clear();
      MLRExportAdjustParameters( a );
      // M12 (D259): the parameter is encoded; its JSON is the decoded text
      const json = MLRParamDecode( Parameters.getString( "adjust" ) );
      const b = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( b ) === MLRAdjustToJSON( a ) && /"floor":\{"area":\[16,200,144,584\],"on":1,"offset":-0\.2,"follow":0\}\}$/.test( json ),
                     json );
      // the replay: the icon's area read on another image (Node's numbers there)
      const sc2 = MLRTestFloorScene( { ramp: true, seed: 2 } );
      const r = Corrected( sc2, "MLRTest_floorReplay", { floor: { area: MLR_TEST_FLOOR_AREA } }, 64 );
      const c = MLRTestChecksum( r.image );
      MLRTestAssert( r.c.floor.used && Math.abs( r.c.floor.channels[0].median - reference.floorReplay.median ) <= 1e-12,
                     "median " + r.c.floor.channels[0].median + " vs Node's " + reference.floorReplay.median );
      MLRTestAssert( Math.abs( r.c.floor.channels[0].median - reference.floor.median ) > 1e-6, "the second image's own area" );
      MLRTestAssert( Math.abs( c.sum - reference.floorReplay.corrected.sum ) <= 1e-9*Math.abs( reference.floorReplay.corrected.sum ), "sum" );
      MLRTestAssert( MLRFloorReportLines( r.c.floor ).length >= 1, "the report line" );
      return MLRFloorReportLines( r.c.floor ).join( " | " );
   } );
   MLRTestCheck( "marked (M11h, D143): rules and middle survive the icon's parameters; an entry of an older version reads as rules 1", () =>
   {
      const entry = { marks: [ [ 100.5, 200, 0 ], [ 300, 200.25, 2 ] ], star: [ 50, 60 ], starBy: "auto", fit: null, rules: 2,
                      middle: [ 120.5, 230 ] };
      const a = MLRNewAdjust( { marked: [ entry ] } );
      Parameters.clear();
      MLRExportAdjustParameters( a );
      // M12 (D259): the parameter is encoded; its JSON is the decoded text
      const json = MLRParamDecode( Parameters.getString( "adjust" ) );
      const b = MLRImportAdjustParameters();
      Parameters.clear();
      MLRTestAssert( MLRAdjustToJSON( b ) === MLRAdjustToJSON( a ) && b.marked[0].rules === 2 &&
                     JSON.stringify( b.marked[0].middle ) === "[120.5,230]", json );
      const old = MLRNewAdjust( { marked: [ { marks: entry.marks, star: entry.star, starBy: "auto", fit: null } ] } );
      MLRTestAssert( MLRMarkedRules( old.marked[0] ) === 1 && old.marked[0].middle === undefined &&
                     !/rules|middle/.test( MLRAdjustToJSON( old ) ), MLRAdjustToJSON( old ) );
      return json;
   } );
}

/*
 * M11k (design 9.1, "In PixInsight"): a view of noSourceRefused's scene
 * gives Node's result: nothing removed, the refusal's entry, the report's
 * line.
 */
function MLRTestNoSource( baseDir, reference )
{
   const ref = reference.noSource;
   MLRTestCheck( "noSource (M11k): a view of noSourceRefused's scene gives Node's result: nothing removed, the refused pattern's entry and line", () =>
   {
      MLRTestAssert( ref !== undefined, "reference.json has no noSource entry" );
      const spec = JSON.parse( File.readTextFile( baseDir + "/scenes.json" ) );
      const entry = spec.scenes.find( e => e.name === "obstructedVanes" );
      const scene = MLRTestNoSourceScene();
      MLRTestAssert( MLRTestChecksum( scene.composite ).hash === ref.composite.hash, "the scene differs from Node's" );
      const w = MLRTestWindow( scene.composite, scene.width, scene.height, "MLRTest_noSource", MLRTestKeywords( entry ) );
      const session = new MLRSession( w.mainView, { plan: MLRTestNoSourcePlanOptions( entry, scene ), corrected: "newWindow",
                                                    show: false, log: t => console.writeln( t ) } );
      const r = session.run();
      MLRTestAssert( r.ok, "session failed: " + r.problems.join( "; " ) );
      if ( r.windows.corrected !== null )
         s_MLRTestWindows.push( ImageWindow.windowById( r.windows.corrected ) );
      const e = session.result.noSource;
      MLRTestAssert( r.removal.changed === 0 && ref.changed === 0, "changed " + r.removal.changed );
      MLRTestAssert( session.result.sources.length === 0 && ref.sources === 0, "sources " + session.result.sources.length );
      MLRTestAssert( e.length === 1 && ref.entries.length === 1, "entries " + e.length );
      // the core's coordinates: the session's equal Node's
      MLRTestAssert( Math.abs( e[0].star.x - ref.entries[0].x ) <= 0.05 && Math.abs( e[0].star.y - ref.entries[0].y ) <= 0.05,
                     "star " + e[0].star.x + ", " + e[0].star.y + " vs Node's " + ref.entries[0].x + ", " + ref.entries[0].y );
      MLRTestAssert( Math.abs( e[0].ratio/ref.entries[0].ratio - 1 ) <= 1e-4 && Math.abs( e[0].K/ref.entries[0].K - 1 ) <= 1e-4,
                     "ratio " + e[0].ratio + " K " + e[0].K );
      const line = r.text.find( t => /Pattern not removed \(no source\)/.test( t ) );
      MLRTestAssert( line !== undefined, "the report's line" );
      session.release();
      return line.trim();
   } );
}

// ----------------------------------------------------------------------------

function MLRTestMain()
{
   s_MLRTestOut = Runtime.jsArguments[0];
   const outDir = File.extractDirectory( s_MLRTestOut );
   const baseDir = File.extractDirectory( outDir );
   MLRTestEmit( "INFO PixInsight " + CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." +
                CoreApplication.versionRelease + ", V8 " + Runtime.v8Version );
   const T = new ElapsedTime;
   // M11b: telescope profiles under the tests' own Settings prefix (empty)
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLRProfileStoreClear( MLR_PROFILE_SETTINGS_PREFIX );
   // M11q (design 7.34, D223): any run log of these tests goes to the
   // output folder, never to the user's own
   MLR_RUNLOG_FOLDER = File.extractDrive( s_MLRTestOut ) + outDir + "/runlogs";
   try
   {
      MLRTestAdapter( outDir );
      const refFile = outDir + "/reference.json";
      if ( File.exists( refFile ) )
      {
         const reference = JSON.parse( File.readTextFile( refFile ) );
         MLRTestScenes( baseDir, reference );
         MLRTestStage( reference );
         MLRTestFloor( reference );
         MLRTestNoSource( baseDir, reference );
      }
      else
      {
         ++s_MLRTestFailed;
         MLRTestEmit( "FAIL reference: " + refFile + " is missing; run node tests/pi/reference.js first" );
      }
   }
   catch ( x )
   {
      ++s_MLRTestFailed;
      MLRTestEmit( "FAIL unexpected: " + x );
   }
   for ( const w of s_MLRTestWindows )
      if ( w !== null && !w.isNull )
         w.forceClose();
   MLRTestEmit( "DONE " + s_MLRTestPassed + " passed, " + s_MLRTestFailed + " failed (" + T.value.toFixed( 1 ) + " s)" );
}

MLRTestMain();

// ----------------------------------------------------------------------------
// EOF MLRPiTests.js - Released 2026-11-29
