// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval.js - Released 2027-01-01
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

// The menu sorts its entries by the codes of their characters: "&" (the letter
// after it opens the entry from the keyboard) puts this one first.
#feature-id    MicrolensReflectionRemoval : MLR > &MicroLensReflection Removal

#feature-icon  @script_icons_dir/MicrolensReflectionRemoval.svg

#feature-info  Removes the reflection pattern that a camera window or a filter \
   adds around bright stars on linear images: the lattice of faint discs \
   and the centre ghost disc. It finds the pattern, shows the correction in \
   a preview where you can check and adjust it, and changes the image only \
   when you press Apply.<br/> \
   <br/> \
   For the best results run it on the masters straight out of WBPP, and give \
   it WBPP's log and the masters of all your other filters.<br/> \
   <br/> \
   The Help button opens the quick start, the steps in order. The guide \
   opens with the page at the bottom left of the dialog, and from \
   PixInsight's documentation browser, once the tool is installed from its \
   update repository.

#define VERSION "1.0.43"
#define TITLE   "MicroLensReflection Removal"
// the commit of a published copy: tools/publish.js writes it, in its own copy
#define MLR_BUILD ""

// D461: PixInsight's plate solver (included below, used by pi/MLRSolve.js)
// wants its user's name for the settings of its star catalogs (none are written)
#define SETTINGS_MODULE "MicrolensReflectionRemoval"

CoreApplication.ensureMinimumVersion( 1, 9, 6 );

/*
 * Each source file includes the files it depends on, and its include guard
 * makes a repeated include empty. The list is in dependency order anyway.
 */
#include "core/MLRNumerics.js"
#include "core/MLRForwardModel.js"
#include "core/MLRRenderer.js"
#include "core/MLRMetadata.js"
#include "core/MLRMaps.js"
#include "core/MLRLocal.js"
#include "core/MLRGhostDisc.js"
#include "core/MLRSynthetic.js"
#include "core/MLRMetrics.js"
#include "core/MLRVanes.js"
#include "core/MLRExclusion.js"
#include "core/MLRLatticeFit.js"
#include "core/MLRGhostFit.js"
#include "core/MLRAdjust.js"
#include "core/MLRRemoval.js"
#include "core/MLRFloor.js"
#include "core/MLRMask.js"
#include "core/MLRDetect.js"
#include "core/MLRFieldMap.js"
#include "core/MLRSpikes.js"
#include "core/MLRSourceEstimate.js"
#include "core/MLRSourceLocate.js"
#include "core/MLRVaneLines.js"
#include "core/MLRInterior.js"
#include "core/MLRPipeline.js"
#include "core/MLRPlan.js"
#include "core/MLRRefit.js"
#include "core/MLRReflections.js"
#include "core/MLRStack.js"
#include "core/MLRStarGhosts.js"
#include "core/MLRPlacedGhosts.js"
#include "core/MLREdges.js"
#include "core/MLRExposures.js"
#include "core/MLRVaneLook.js"
#include "core/MLRGrid.js"
#include "core/MLRColour.js"
#include "core/MLRMarks.js"
#include "core/MLRLadder.js"
#include "core/MLRProfiles.js"
#include "core/MLRPlotData.js"
#include "core/MLRWBPPLog.js"
#include "core/MLRRunRecord.js"
#include "core/MLRStore.js"
#include "core/MLROriginal.js"

#include "core/MLRDisplay.js"
#include "core/MLRContrast.js"
#include "core/MLRSky.js"
#include "core/MLRSkyClean.js"
#include "core/MLRSurveys.js"

/*
 * The platform part: the session, the outputs and the dialog. Node loads
 * the core alone (MLR_CORE_ONLY), since these files include PJSR headers.
 */
#ifndef MLR_CORE_ONLY

#include <pjsr/astrometry/ImageSolverEngine.js>
#include "pi/MLRRunLog.js"
#include "ui/MLRDialog.js"
#include "ui/MLRCorrectedDialog.js"

/*
 * A headless run (design 6.2 step 4): on a process icon's view target, from
 * a process icon executed globally (the active view), and in automation
 * mode. The controls come from the icon's "adjust" parameter.
 */
function MLRRunHeadless( view, corrected )
{
   const adjust = MLRImportAdjustParameters();
   // M11q (design 7.34, D222): a short run log (start, detect, apply,
   // end); the session itself writes none
   const log = MLRRunLogOpen( { kind: "headless", view, adjust } );
   const T = new ElapsedTime;
   // M10: the heartbeat keeps PixInsight responsive during the run, and the
   // console's Abort button stops it (before anything is written)
   let writing = false;
   const heartbeat = MLRHeartbeatHook( { interval: 0.25, cancelled: () => !writing && console.abortRequested,
                                         cancelText: "MLR: aborted" } );
   // M10e (D57): the Telescope row's values the icon carries; M11c (D102):
   // the stacking log's numbers, checked against this image by the plan
   const plan = MLRImportTelescopeParameters();
   const stacking = MLRImportStackingParameters();
   if ( stacking !== null )
      plan.stacking = stacking;
   // D313: the other filters, where they are open
   const others = MLRImportOthersParameters();
   if ( others !== null )
      plan.others = others;
   // D340: and the survey pictures, where the icon was made with them
   const surveys = MLRImportSurveysParameter();
   if ( surveys !== null )
      plan.surveys = surveys;
   // M11g (D137): the left-out areas, on a target of the size they were
   // drawn on
   const target = view.isPreview ? view.window.mainView : view;
   // M12 (D268): a mask on the target is not used, and that is said once
   const maskNote = MLRMaskNote( view );
   if ( maskNote.length > 0 )
      console.warningln( "<end><cbr>" + TITLE + ": " + maskNote );
   Object.assign( plan, MLRImportExcludeParameters( target.image.width, target.image.height ) );
   const session = new MLRSession( view, { corrected, adjust: JSON.parse( MLRAdjustToJSON( adjust ) ), show: true,
                                           heartbeat, plan, replay: true } );
   console.abortEnabled = true;
   let r = null;
   let logged = false;
   let kept = null;
   let edges = false;
   try
   {
      log.step( "Detecting the microlens pattern", "" );
      const failed = session.detect();
      if ( failed === null )
      {
         // D348: the patterns as the dialog had them, those marked by hand
         // and those removed anyway with them, before what was set on their
         // reflections is matched
         let own = adjust;
         if ( session.marksOwed( adjust ) )
         {
            const am = MLRWithHeartbeat( heartbeat, () => session.applyMarked( adjust, { replay: true } ) );
            session.markedDropped = am.dropped;
            for ( const d of am.dropped )
               console.warningln( "<end><cbr>" + TITLE + ": " + d );
            own = MLRNewAdjust( am.adjust );
         }
         else
            MLRPipelineApplyForced( session.result, adjust, session.view.image.width, session.view.image.height );
         // M10c: the per-reflection values only where their sources are
         // found again (design 7.20)
         kept = MLRAdjustKeepReflections( own, MLRImportSourceParameters(), session.result,
                                          session.plan.pipeline.factor, MLR_EDGES_AUTO_DEFAULT );
         // D348: then the edges, while the run can still be stopped
         if ( MLR_EDGES_AUTO_DEFAULT )
         {
            const given = MLRImportEdgesGiven( adjust );
            const fit = session.fitAllEdges( kept.adjust, given, MLRHeadlessStarTool() );
            kept.adjust = fit.adjust;
            edges = given === null || fit.fits.length > 0;
            for ( const f of fit.fits )
               console.writeln( "<end><cbr>" + TITLE + ": " + f.key + ": " + MLRStackText( f ) + ((f.colour !== undefined) ? " " + MLRColourText( f.colour ) : "") );
         }
      }
      writing = true;
      // M11g (D140): no prompt in a headless run, a line instead
      if ( session.plan !== null && session.plan.ready && !(session.plan.instrument.focalRatio > 0) )
         console.warningln( "<end><cbr>" + TITLE + ": The focal ratio is not known: the size of the reflections is " +
                            "assumed. Give it in the Telescope row or in a profile." );
      if ( failed === null )
      {
         for ( const n of kept.notes )
            console.warningln( "<end><cbr>" + TITLE + ": " + n );
         session.options.adjust = JSON.parse( MLRAdjustToJSON( kept.adjust ) );
         // M12 (design 7.38, D261): the history step holds the parameters
         // as they are during the write: the adjustments applied, not those
         // the icon asked for
         MLRExportAdjustParameters( kept.adjust, session.result );
         // D348: the history step says that the edges were fitted here
         if ( edges && !Parameters.has( "edges" ) )
            Parameters.set( "edges", MLREdgesParameterText( [] ) );
      }
      MLRRunHeadlessLogDetect( log, session, failed, T.value, kept );
      logged = true;
      const T1 = new ElapsedTime;
      log.step( "Applying the correction", "" );
      r = (failed !== null) ? failed : session.writeOutputs( session.options );
      if ( failed === null )
         log.finish( () => MLRRunRecordApply( { result: r, mode: corrected, seconds: Math.round( 100*T1.value )/100 } ),
                     session.options.adjust );
      if ( failed === null && r !== null && r.ok )
         log.fit( () => MLRRunLogFit( session, session.options.adjust, null ) );
      // M11k (design 7.7, D173): a pattern refused for want of a source and
      // not removed, as a warning
      if ( failed === null && session.result !== null && session.result !== undefined )
         for ( const e of (session.result.noSource || []) )
            if ( MLRNoSourceState( session.result, e ) === "refused" )
               console.warningln( "<end><cbr>" + TITLE + ": " + MLRNoSourceReportLine( e, "refused" ) );
   }
   catch ( x )
   {
      if ( !MLRIsCancel( x ) )
      {
         log.fault( x, "MLRRunHeadless" );
         log.end( { outcome: "failed" }, adjust );
         throw x;
      }
      console.warningln( "<end><cbr>" + TITLE + ": aborted; the image is unchanged." );
      r = { ok: false, problems: [ "aborted" ] };
      if ( !logged )
         MLRRunHeadlessLogDetect( log, session, null, T.value, null, true );
   }
   finally
   {
      console.abortEnabled = false;
   }
   log.end( { outcome: (r.ok === true) ? "applied" : "failed", cancelled: r.problems !== undefined && r.problems[0] === "aborted" },
            (session.options.adjust !== null && session.options.adjust !== undefined) ? session.options.adjust : adjust );
   session.release();
   if ( !r.ok )
      console.warningln( "<end><cbr>" + TITLE + ": " + r.problems.join( "; " ) );
   return r;
}

/*
 * D348: the star removal tool for the fit of the edges, as the dialog keeps it:
 * { tool, model }.
 */
function MLRHeadlessStarTool()
{
   const state = MLRPersistenceLoadState();
   const model = MLRSettingsReadText( MLRPersistenceKey( "Stars/Model" ) );
   return { tool: (state !== null && state !== undefined && state.aids !== undefined) ? state.aids.starTool || "" : "",
            model: (model !== null && File.exists( model )) ? model : "" };
}

/*
 * M11q (D222): the detect record of a headless run (failed: detect()'s
 * failed result, or null; kept: MLRAdjustKeepReflections()'s, or null).
 */
function MLRRunHeadlessLogDetect( log, session, failed, seconds, kept, cancelled )
{
   const ok = failed === null && cancelled !== true;
   log.finish( () => MLRRunRecordDetect( {
      how: "first", ok, seconds: Math.round( 100*seconds )/100, cancelled: cancelled === true,
      problems: (failed !== null && failed !== undefined) ? failed.problems : null, plan: session.plan,
      planOptions: session.options.plan, timings: session.timings, surveys: session.surveys, solved: session.solved,
      found: ok ? log.found( session.result, session.plan, true ) : null,
      kept: (kept !== null && kept !== undefined) ? kept.notes : [] } ),
      (kept !== null && kept !== undefined) ? kept.adjust : session.options.adjust );
}

function main()
{
   try
   {
      console.show();
      console.writeln( "<end><cbr><b>" + TITLE + " " + VERSION + "</b>" );
      if ( Parameters.isViewTarget )
      {
         MLRRunHeadless( Parameters.targetView, "replace" );
         return;
      }
      const window = ImageWindow.activeWindow;
      if ( window.isNull )
      {
         const text = TITLE + ": open an image (the linear master as it comes out of integration) and run the script again.";
         if ( CoreApplication.automationMode )
            console.warningln( text );
         else
            (new MessageBox( text, TITLE, StdIcon_Error, StdButton_Ok )).execute();
         return;
      }
      if ( Parameters.isGlobalTarget || CoreApplication.automationMode )
      {
         MLRRunHeadless( window.currentView, "newWindow" );
         return;
      }
      // D394: an image that was corrected already
      const view = MLRAskCorrected( window.currentView );
      if ( view === null )
         return;
      const dialog = new MLRDialog( view, {} );
      try
      {
         dialog.execute();
      }
      finally
      {
         // M11q (design 7.34): every way of closing the dialog passes here
         dialog.endRunLog();
      }
   }
   finally
   {
      // D461: the hidden window that holds a solution worked out here
      MLRSolutionsForget();
   }
}

#endif   // MLR_CORE_ONLY

/*
 * A script that defines MLR_LIBRARY_MODE before including this file (the
 * test suites) gets the definitions without running main().
 */
#ifndef MLR_LIBRARY_MODE
main();
#endif

// ----------------------------------------------------------------------------
// EOF MicrolensReflectionRemoval.js - Released 2027-01-01
