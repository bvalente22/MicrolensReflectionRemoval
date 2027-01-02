// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRLastSetUp.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The last session's set-up in the dialog (D365, D366; design 7.74), over
 * core/MLRSetUp.js (the record and its rules), pi/MLRPersistence.js (where it
 * is kept) and pi/MLROtherFilters.js (the images opened again).
 *
 *    s = new MLRLastSetUp( dialog )
 *    s.wait()           D452: the script opened without a search
 *    s.bringBack()      before the first detection of a session
 *    s.save()           when the session ends
 *    s.release()        closes the images it opened
 *    s.reset()          Reset to defaults
 *
 * What comes back on another image is step 1 as far as it can hold there: the
 * telescope when it is the same one, the stacking log when it is of this image
 * too, the images of the other filters, opened for the tool to choose from
 * (D469). The left-out areas, the adjustments and pictures chosen by hand belong
 * to one image and come back on that image only. Survey pictures are remembered
 * by the survey, never as files.
 */

#ifndef __MLRLastSetUp_js
#define __MLRLastSetUp_js

#include "../core/MLRSetUp.js"
#include "../pi/MLROtherFilters.js"
#include "../pi/MLRPersistence.js"

var MLRLastSetUp = class
{
   constructor( dialog )
   {
      this.dialog = dialog;
      this.done = false;       // bringBack() ran
      this.log = null;         // the path of the stacking log in use, or kept for the next image
      this.before = [];        // the entries remembered until now
      this.left = [];          // those the review left out for this image only
      this.out = [];           // lines: which images were left out, and why
      this.forgotten = false;  // Reset to defaults: nothing of the last session
      this.hand = false;       // D469: the last session's own choice comes back
      this.opened = [];        // the ids of the images opened here, not shown
      this.start = null;       // D452: how step 1 was when the script opened, if it did not search
   }

   /*
    * D452 (the owner, 2026-12-31): the script opened without a search and only
    * shows the image, so nothing is read or opened yet. The settings come back
    * before the first detection; what the user has set by then stays. Returns
    * whether there is anything to come back.
    */
   wait()
   {
      this.start = this.m_Now();
      return MLRPersistenceLoadSetUp() !== null;
   }

   m_Now()
   {
      const d = this.dialog;
      return d.m_PlanTexts().concat( [ MLRAdjustToJSON( d.adjust ) ] );
   }

   /*
    * What the user has set since wait(): { telescope, log, exclude, others,
    * adjust }, each true or false.
    */
   m_SetByHand()
   {
      const d = this.dialog;
      const now = this.m_Now();
      const Changed = k => this.start !== null && now[k] !== this.start[k];
      return { telescope: Changed( 0 ), log: Changed( 1 ) || this.log !== null, exclude: Changed( 2 ),
               others: (Changed( 3 ) && d.othersByHand()) || this.forgotten, adjust: Changed( 4 ) || d.m_PendingSources !== null };
   }

   /*
    * This session's image, as the record has it.
    */
   image()
   {
      const view = this.dialog.session.view;
      const im = view.image;
      return { file: String( view.window.filePath || "" ), width: im.width, height: im.height, channels: im.numberOfChannels };
   }

   /*
    * Returns what came back: { same (the last session's image), telescope,
    * exclude, log ("", "used", "refused"), others, left, adjusted, stopped
    * (cancelled, or the window closed) }, or null when it has run before.
    */
   bringBack()
   {
      const d = this.dialog;
      if ( this.done || d.busy )
         return null;
      this.done = true;
      const got = { same: false, telescope: false, exclude: false, log: "", others: 0, left: 0, adjusted: false, stopped: false };
      const r = MLRPersistenceLoadSetUp();
      if ( r === null )
         return got;
      const own = this.image();
      got.same = MLRSetUpSameImage( own, r.image );
      const byHand = this.m_SetByHand();
      if ( byHand.log )
         r.log = null;
      else
         this.log = r.log;
      r.others = byHand.others ? [] : r.others.filter( e => !MLRIsKeptPictureFile( e.file ) );
      this.before = r.others;
      this.hand = got.same && r.hand && !byHand.others;
      if ( !byHand.telescope )
         this.m_Telescope( r, own, got );
      if ( got.same && r.exclude !== null && !byHand.exclude )
         got.exclude = d.m_LoadPlanOptions( { exclude: r.exclude }, [] ).indexOf( "exclude" ) >= 0;
      if ( r.log !== null || r.others.length > 0 || this.hand )
         this.m_Files( r, own, got );
      if ( got.same && r.adjusted && !got.stopped && !byHand.adjust )
         got.adjusted = this.m_Adjustments( own );
      d.m_ShowPlanOptions();
      this.m_Say( got );
      return got;
   }

   /*
    * The telescope as it was set, on the same image, or on one of the same
    * telescope; there the image's own focal ratio, or the one remembered for
    * the telescope, counts.
    */
   m_Telescope( r, own, got )
   {
      const d = this.dialog;
      const name = MLRTelescopeSettingsName( d.targetView );
      const alike = (r.name !== null || name !== null) ? r.name === name :
                    (own.width === r.image.width && own.height === r.image.height && own.channels === r.image.channels);
      if ( r.telescope === null || !(got.same || alike) )
         return;
      let t = {};
      try
      {
         t = MLRTelescopeFromText( r.telescope );
      }
      catch ( x )
      {
         return;
      }
      if ( !got.same )
         delete t.focalRatio;
      // a profile deleted since
      if ( t.trainId !== undefined && t.trainId !== "none" &&
           !MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.some( q => q.id === t.trainId ) )
         delete t.trainId;
      Object.assign( d.session.options.plan, t );
      got.telescope = Object.keys( t ).length > 0;
   }

   /*
    * The stacking log read again and the other filters' images opened, with
    * the busy display; Cancel detection stops it.
    */
   m_Files( r, own, got )
   {
      const d = this.dialog;
      const T = new ElapsedTime;
      const Stopped = () => d.cancelRequested || console.abortRequested || d.m_Closed;
      const Step = text =>
      {
         d.m_ShowBusy( { title: "Bringing back your last settings", word: "opening", step: text, detail: "", seconds: T.value,
                         note: "" } );
         CoreApplication.processEvents();
         return !Stopped();
      };
      d.busy = true;
      d.cancelRequested = false;
      d.m_EnableControls( false );
      console.abortEnabled = true;
      try
      {
         if ( r.log !== null && Step( "Reading the WBPP log" ) )
         {
            const log = MLRReadWBPPLog( r.log, MLRViewInput( d.session.view, { subHeaders: false } ) );
            d.m_TakeLog( log, r.log );
            got.log = log.ok ? "used" : "refused";
         }
         this.m_Others( r, own, got, Step );
      }
      finally
      {
         got.stopped = Stopped();
         console.abortEnabled = false;
         d.busy = false;
         d.preview.setBusy( null );
         d.windowTitle = d.baseTitle;
         d.m_EnableControls( false );
      }
   }

   /*
    * The owner (2026-12-27): the remembered images are reviewed against this
    * one, and those too near its colour are left out. On the last session's
    * image those ticked by hand come back ticked; else (D469) the images are
    * opened for the tool to choose from, and those it does not take are closed.
    */
   m_Others( r, own, got, Step )
   {
      const d = this.dialog;
      const view = d.session.view;
      const hand = this.hand === true;
      const me = { file: own.file, filter: MLRViewFilterName( view ), same: hand };
      const Out = ( e, reason ) => this.out.push( e.id + ": " + reason );
      const list = [];
      for ( const [ k, e ] of r.others.entries() )
      {
         const v = (hand && e.off) ? { kind: "off", reason: "" } : MLROthersReview( me, e );
         if ( v.kind !== "" )
         {
            this.left.push( e );
            if ( v.kind === "close" )
               Out( e, v.reason );
            continue;
         }
         if ( !Step( "Opening the images of the other filters, " + (k + 1) + " of " + r.others.length ) )
         {
            this.left.push( ...r.others.slice( k ) );
            break;
         }
         const q = MLROtherFilterOpen( e );
         if ( q === null )
            Out( e, "it is not there any more" );
         else
            list.push( { entry: e, view: q.view, own: q.own } );
      }
      const known = (list.length > 0) ? MLROtherFilterViews( view ) : [];
      const likely = MLROtherFiltersAuto( view, known );
      const ids = [];
      for ( const q of list )
      {
         const id = q.view.id;
         const row = known.find( v => v.id === id );
         let why = (row === undefined || !row.usable) ? "it does not lie on this image" + ((row !== undefined && row.reason !== "") ? " (" + row.reason + ")" : "") : "";
         // (a picture of another telescope is placed once the detection has
         // found where this image lies on the sky)
         if ( why !== "" && q.entry.elsewhere && !MLRSolutionWindow( view ).hasAstrometricSolution && q.view.window.hasAstrometricSolution )
            why = "";
         else if ( why === "" && !hand && likely.indexOf( id ) < 0 )
         {
            why = row.unasked;
            // (its header may say another colour than was remembered)
            if ( row.close )
               why = "its colour is too near this image's own";
            if ( row.close || why.indexOf( "serves for this filter" ) > 0 )
               this.left.push( q.entry );
         }
         if ( why !== "" )
         {
            if ( why.indexOf( "serves for this filter" ) < 0 )
               Out( q.entry, why );
            if ( q.own )
               q.view.window.forceClose();
            continue;
         }
         if ( q.own )
            this.opened.push( id );
         ids.push( id );
      }
      const tool = d.starTools[d.starToolCombo.currentItem] || "";
      if ( hand )
         d.session.options.plan.others = Object.assign( { views: ids, tool }, (r.pictures !== null) ? { pictures: r.pictures.slice() } : {} );
      else if ( ids.length > 0 )
         d.session.options.plan.others = { auto: true, tool };
      got.others = ids.length;
      got.left = this.out.length;
   }

   /*
    * The adjustments of the last session, for the detection that follows, as
    * Load settings puts them there before one.
    */
   m_Adjustments( own )
   {
      const d = this.dialog;
      const last = MLRPersistenceLoadLast();
      if ( last === null || last.image.width !== own.width || last.image.height !== own.height || last.image.channels !== own.channels )
         return false;
      const r = d.m_LoadTexts( { adjust: last.adjust, sources: last.sources, edges: last.edges }, "last", "the last session" );
      d.loadNote = "";
      return r !== null;
   }

   /*
    * The status line's note, until the second detection.
    */
   m_Say( got )
   {
      const d = this.dialog;
      const back = [];
      if ( got.log === "used" )
         back.push( "the WBPP log" );
      if ( got.others > 0 )
         back.push( got.others + " image" + ((got.others === 1) ? "" : "s") + " of other filters" );
      if ( got.exclude )
         back.push( "the areas left out" );
      if ( got.adjusted )
         back.push( "your adjustments" );
      const lines = [];
      if ( back.length > 0 )
         lines.push( "From your last session: " + ((back.length > 1) ? back.slice( 0, -1 ).join( ", " ) + " and " + back[back.length - 1] : back[0]) +
                     ". Reset to defaults starts afresh." );
      if ( got.log === "refused" )
         lines.push( "The WBPP log of your last session is not used here: " + d.logRefused + "." );
      for ( const t of this.out )
         lines.push( "Other filters, left out: " + t + "." );
      d.backNote = lines.join( "\n" );
   }

   /*
    * The set-up as the session leaves it. changed: whether its adjustments
    * are other than the fitted ones and stand in Last/Session.
    */
   save( changed )
   {
      const d = this.dialog;
      if ( !this.done && d.m_Detections === 0 )
         return;
      const plan = d.session.options.plan;
      const own = this.image();
      const before = MLRPersistenceLoadSetUp();
      // settings that no detection has taken up yet are still the last session's
      const waiting = d.m_PendingSources !== null && before !== null && before.adjusted && MLRSetUpSameImage( own, before.image );
      const Entry = v => MLROtherFilterEntry( v, this.m_Elsewhere( v.id ) );
      const used = MLROtherFiltersChosen( d.session.view, plan.others );
      const hand = d.othersByHand();
      const chosen = ((used !== null) ? used.views : []).map( id => View.viewById( id ) )
                     .filter( v => v !== null && !v.isNull && !MLRIsKeptPictureFile( v.window.filePath ) ).map( Entry );
      MLRPersistenceSaveSetUp( {
         image: own, name: MLRTelescopeSettingsName( d.targetView ), telescope: MLRTelescopeParameterText( plan ),
         exclude: MLRExcludeParameterText( plan, own.width, own.height ), log: this.log,
         others: MLRSetUpOthers( this.before, chosen, this.left, (own.file !== "") ? Entry( d.session.view ) : null, this.forgotten ),
         hand, pictures: (hand && Array.isArray( plan.others.pictures )) ? plan.others.pictures : null,
         adjusted: changed || waiting } );
   }

   /*
    * Whether an image in use was taken by another telescope.
    */
   m_Elsewhere( id )
   {
      if ( this.m_Views === undefined )
         this.m_Views = MLROtherFilterViews( this.dialog.session.view );
      const q = this.m_Views.find( v => v.id === id );
      return q !== undefined && q.other;
   }

   /*
    * The images opened here closed again. (The dialog is modal: nobody can have
    * shown one.)
    */
   release()
   {
      for ( const id of this.opened )
      {
         const w = ImageWindow.windowById( id );
         if ( !w.isNull )
            w.forceClose();
      }
      this.opened = [];
   }

   /*
    * D366: Reset to defaults: every option as on the first start, and nothing
    * remembered of the last session. The saved telescopes, the run log's
    * switch and the pictures downloaded stay. The detection in hand stays on
    * screen, at its fitted values, until the next one.
    */
   reset()
   {
      const d = this.dialog;
      const plan = d.session.options.plan;
      const before = JSON.stringify( [ d.m_PlanTexts(), d.surveysCheck.checked ] );
      for ( const key of [ "obstruction", "focalRatio", "trainId", "stacking", "others", "exclusion", "nebulaRetry" ] )
         delete plan[key];
      MLRPersistenceForgetTrain( MLRTelescopeSettingsName( d.targetView ) );
      if ( d.options.rememberFocal !== false )
         MLRRememberFocalRatio( d.targetView, 0 );
      d.focalRemembered = 0;
      d.focalAsked = false;
      MLRPersistenceForgetLast();
      MLRSurveySourceKeep( MLRSurveySourceRead( null ) );
      if ( MLR_OTHERS_AUTO_DEFAULT )
         plan.others = d.m_OthersAuto();
      this.log = null;
      this.before = [];
      this.left = [];
      this.out = [];
      this.forgotten = true;
      this.release();
      d.processLog = null;
      d.logRefused = "";
      d.backNote = "";
      d.loadNote = "";
      d.surveysCheck.checked = MLRSurveysAuto();
      d.m_PlanSurveys();
      // the display, the output and the folds, then the adjustments
      d.setStarless( false );
      if ( d.starTools.length > 0 )
         d.starToolCombo.currentItem = 0;
      d.fineCheck.checked = false;
      d.fineControl.visible = false;
      for ( const key in d.oneOpen )
         if ( d.oneOpen[key].open )
            d.closeFold( key );
      for ( const key of [ "setup", "detect" ] )
         d.openFold( key );
      d.m_State = MLRDialogStateDefaults();
      d.m_RestoreState( d.m_State );
      if ( d.model !== null )
      {
         // (the patterns drawn or turned off by hand go, then every control)
         d.m_LoadTexts( { adjust: MLRAdjustParameterText( MLRAdjustSetGhosts( MLRNewAdjust( {} ), d.ghostsOn ) ), edges: MLREdgesParameterText( [] ) }, "defaults", "the defaults" );
         d.resetControls();
      }
      else
      {
         d.adjust = MLRAdjustSetGhosts( MLRNewAdjust( {} ), d.ghostsOn );
         d.m_ShowLoaded();
      }
      d.m_PendingSources = null;
      d.loadNote = "";
      d.m_LastSaved = false;
      d.m_ShowPlanOptions();
      return { detectAgain: JSON.stringify( [ d.m_PlanTexts(), d.surveysCheck.checked ] ) !== before };
   }
};

#endif   // __MLRLastSetUp_js

// ----------------------------------------------------------------------------
// EOF MLRLastSetUp.js - Released 2027-01-01
// ----------------------------------------------------------------------------
