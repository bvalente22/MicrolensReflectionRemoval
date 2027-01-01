// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSession.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The headless session (milestone M8, design section 6.2 step 4): runs the
 * pipeline on a view with given options, without a dialog, and makes the
 * outputs of section 7.10.
 *
 *    let session = new MLRSession( view, options );
 *    let r = session.run();
 *
 * options:
 *    plan        options of MLRPlanRun() (profiles, user values, factor,
 *                pipeline overrides)
 *    corrected   "newWindow" (default for headless runs, design 7.10),
 *                "replace" (in place, one undo step) or "none"
 *    mask        null, or { mode, channels } for <id>_mlr_mask
 *    extraMasks  [ { mode, channels } ] further masks, <id>_mlr_mask_<mode>
 *    grid        false; true for <id>_mlr_grid (the text report is always
 *                made)
 *    show        true: show the new windows
 *    log         function( text ) for progress lines (default the console)
 *    adjust      M9: the controls of design 7.14 (MLRNewAdjust() fields;
 *                default all at their defaults), applied to the corrected
 *                image and the masks, stored as MLR:Adjust. M11e: its
 *                background floor (floor) is read on the target itself,
 *                whatever image the area was drawn on (design 7.27,
 *                question 48), and reported in the text
 *    subHeaders  M9b (design 7.1): true (default) reads the headers (only)
 *                of the files that the history's ImageIntegration names, for
 *                the sky-orientation check; false leaves them out
 *    progress    M10: function( stage, done, total ) at each stage of
 *                detection ("maps", "read", then the pipeline's stages)
 *    wbppLog     M11c (design 7.25, D102): the path of WBPP's log for the
 *                image, read after the image's input is known; the stacking
 *                it gives goes to the plan (plan.stacking, which can also be
 *                given instead). The path is stored nowhere
 *    heartbeat   M10: a hook for MLRSetHeartbeat() (MLRHeartbeatHook()),
 *                installed while detect() and writeOutputs() run, so that
 *                the window stays responsive; it may throw MLRCancelError()
 *
 * Masks take { mode, channels, components } (M9: "both", "lattice" or
 * "ghost"). When the view is a preview (M9, design 7.15) detection and
 * fitting read the main view of its window, and the corrected image is the
 * preview's rectangle, written to the preview only (corrected "replace").
 *
 * run() returns { ok, problems, plan (summary), warnings, report (per
 * source), lattices (every fitted lattice's geometry), removal { changed,
 * clamped, empty, rCore }, windows { corrected, mask, masks { mode: id },
 * grid }, fieldMap, text: [ lines ], timings: { stage: seconds } }. The full
 * pipeline result is kept as session.result and the channels as
 * session.channels until release().
 *
 * D313 (design 7.47): with plan.others { views, tool } the nebula is worked
 * out from those other open images (session.sky, MLROtherFilterSky()) and
 * the pattern is found and fitted on the channels less it (measured()); the
 * correction is then written to the image as it is. D340: with plan.surveys
 * { tool } the public surveys' pictures of the field are taken for it too, by
 * themselves (MLRAutoSurveys()); session.surveys says what became of them:
 * null (not asked for) or { state: "used" (the result rests on them),
 * "unneeded" (a pattern was found before they were asked for), "without" (the
 * result is that of the image as it is), "little" (they show little of it: not
 * used), "none" (no survey reaches the field), "unsolved" or "fault", kind
 * ("lines", "plates", "chosen" (D469: by hand, others.pictures) or null), pictures, left, note, seconds, second (the
 * second look, when there was one: "with" or "without" them, or "") }. D461:
 * an image that is not plate solved is solved for them on a hidden copy;
 * session.solved is MLRSolveView()'s, or null where that was not needed.
 *
 * Choices made in M8 (design 8, memory check): the session holds every
 * channel as a whole Float32Array (Sirius: 3 x 243 MB), because
 * MLRMeasureStar(), MLRMeasureGhostDiscs() and the spike search read full
 * resolution about the star; the maps are built from strips; the removal
 * and the masks are written strip by strip from those arrays.
 */

#ifndef __MLRSession_js
#define __MLRSession_js

#include "MLRImageAccess.js"
#include "MLROutputs.js"
#include "MLROtherFilters.js"
#include "MLRExposureFiles.js"
#include "MLRAutoSurveys.js"
#include "MLRSolve.js"
#include "MLRProfileStore.js"
#include "MLRPersistence.js"
#include "MLRFindOriginal.js"
#include "../core/MLRStore.js"

/*
 * M11p (design 7.33, D210): the finer measurement's seconds per megapixel
 * of boxes in PixInsight's engine, from which Analyse estimates its time
 * ("auto": at most 60 s runs it). Measured by tests/pi/MLRDialogTests.js's
 * large frame (2026-12-04): 207 s for 57.4 Mpx of boxes on the full-size
 * "window" scene, 3.6 s per Mpx, 3.7 times Node's there (the small scenes:
 * 0.5 and 1.1). Node's is the core's MLR_REFL_FINE_S_PER_MPX.
 */
#define MLR_PI_FINE_S_PER_MPX  3.6

/*
 * A heartbeat hook for MLRSetHeartbeat() (M10). The core calls it often; at
 * most every interval seconds it calls onTick( label, seconds ) (label: the
 * latest one the core gave), lets PixInsight process its events, so that
 * the window repaints and does not look hung, and throws MLRCancelError()
 * when cancelled() returns true.
 *
 * options: interval (0.1 s), userInput (true: clicks are handled while it
 * runs; false: repaint only, for writes that must not be interrupted),
 * onTick, cancelled, cancelText.
 *
 * The hook carries: label (settable; "" clears it), force (true: the next
 * call ticks whatever the interval), ticks, and maxGap / maxGapLabel (the
 * longest time between two calls and the label at its end: a test of how
 * often the core calls it).
 */
function MLRHeartbeatHook( options )
{
   const o = Object.assign( { interval: 0.1, userInput: true, onTick: null, cancelled: null,
                              cancelText: "MLR: cancelled" }, options || {} );
   const T = new ElapsedTime;
   let next = 0;
   let last = 0;
   const hook = function( label )
   {
      if ( typeof label === "string" && label.length > 0 )
         hook.label = label;
      const t = T.value;
      if ( t - last > hook.maxGap )
      {
         hook.maxGap = t - last;
         hook.maxGapLabel = hook.label;
      }
      last = t;
      if ( t < next && !hook.force )
         return;
      hook.force = false;
      next = t + o.interval;
      ++hook.ticks;
      if ( o.onTick !== null )
         o.onTick( hook.label, t );
      CoreApplication.processEvents( !o.userInput );
      if ( o.cancelled !== null && o.cancelled() )
         throw MLRCancelError( o.cancelText );
   };
   hook.label = "";
   hook.force = false;
   hook.ticks = 0;
   hook.maxGap = 0;
   hook.maxGapLabel = "";
   return hook;
}

/*
 * Runs fn() with hook installed as the heartbeat (none given: the hook in
 * place stays), restoring the previous one afterwards.
 */
function MLRWithHeartbeat( hook, fn )
{
   if ( typeof hook !== "function" )
      return fn();
   const previous = MLRSetHeartbeat( hook );
   try
   {
      return fn();
   }
   finally
   {
      MLRSetHeartbeat( previous );
   }
}

var MLRSession = class
{
   constructor( view, options )
   {
      if ( view === null || view === undefined || view.isNull )
         throw new Error( "MLRSession: no view" );
      // a preview target (design 7.15): fit on the main view, write the
      // preview
      this.previewView = view.isPreview ? view : null;
      this.view = view.isPreview ? view.window.mainView : view;
      this.options = Object.assign( { plan: {}, corrected: "newWindow", mask: null, extraMasks: [], grid: false,
                                      show: true, log: null, adjust: null }, options || {} );
      this.adjust = MLRNewAdjust( this.options.adjust || {} );
      this.result = null;
      this.channels = null;
      this.plan = null;
      this.sky = null;
      this.surveys = null;
      this.solved = null;
      this.m_AsDetected = null;   // D392: { sky, maps, work } of the detection with other filters
      this.m_Shown = null;     // D444: nebulaShown()'s, { of, list }
      this.m_Auto = null;      // MLRAutoSurveys()'s, while its windows are open
   }

   /*
    * D313: the channels the pattern is measured on: the image's, less the
    * nebula where other filters gave it. The image's own (this.channels) are
    * shown and corrected.
    */
   measured()
   {
      const sky = this.sky;
      return (sky !== null && sky !== undefined && sky.less !== null) ? sky.less : this.channels;
   }

   m_Log( text )
   {
      if ( this.options.log !== null )
         this.options.log( text );
      else
         console.writeln( text );
   }

   run()
   {
      const failed = this.detect();
      if ( failed !== null )
         return failed;
      return this.writeOutputs( this.options );
   }

   /*
    * M10: detection and fitting alone (stage 0 to the pipeline), keeping
    * the channels and the result for writeOutputs() and the dialog.
    * Returns null when it succeeded, else the failed run() result.
    * options.progress (M10): an extra function( stage, done, total ) called
    * at each stage (the dialog's progress text); options.heartbeat: the hook
    * installed while it runs (it may throw to stop the run).
    */
   detect()
   {
      try
      {
         return MLRWithHeartbeat( this.options.heartbeat, () => this.m_Detect() );
      }
      finally
      {
         this.m_CloseSurveys();
      }
   }

   /*
    * D392 (design 7.84): the nebula of the other filters without the patterns
    * found, and their light measured on what that leaves. Returns whether it
    * was done; where it cannot be, all stays as it is.
    */
   m_NebulaAgain( result, options )
   {
      const sky = this.sky;
      if ( sky === null || sky === undefined || sky.less === null || result.lattices.length === 0 )
         return false;
      const W = this.view.image.width;
      const H = this.view.image.height;
      const plan = MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, this.channels.length, { adjust: MLRNewAdjust( {} ) } );
      const next = MLROtherFilterAgain( sky, this.channels, W, H,
                                        MLRRenderLatticeLayer( plan, MLRNewTile( 0, 0, sky.width, sky.height, sky.factor ) ) );
      if ( next === null )
         return false;
      const r = MLRMeasureAgain( next.less, W, H, result, MLRBuildMaps( next.less, W, H, result.located.maps.factor ), options );
      const light = r.light.map( v => v.toFixed( 2 ) ).join( ", " );
      if ( r.ok )
      {
         next.light = r.light;
         this.sky = next;
         this.m_Log( "MLR: the nebula worked out again without the pattern: its light is " + light + " of what it was" );
      }
      else
         this.m_Log( "MLR: ! The nebula worked out again without the pattern does not fit it (light " + light + "): the first one stays" );
      return r.ok;
   }

   /*
    * D444 (design 7.99): the nebula for the view "No nebula". The one that is
    * set aside for the measurements (this.sky) was worked out with the grid
    * out of the image as it was detected; the reflections around the stars,
    * and what the fit of the edges has added since, were still in it, and a
    * share of their light passes for nebula. Taken out of a corrected picture
    * it takes that share off twice, and leaves a dark disc. So here all the
    * reflections are out first, as they were fitted (the stacks and the second
    * colours of adjust; no value set by hand, and the ghosts also while Ghost
    * correction is off: the nebula is the same behind them). The measurements
    * stay with this.sky: what is fitted must not depend on what was fitted
    * before. The last few are kept (Undo fit goes back to one).
    */
   nebulaShown( adjust )
   {
      const at = this.m_NebulaKey( adjust );
      if ( at === null )
         return (this.sky !== undefined) ? this.sky : null;
      const known = this.m_Shown.list.filter( q => q.at === at );
      if ( known.length > 0 )
         return known[0].sky;
      const sky = this.sky;
      const plan = MLRPipelineRemovalPlan( this.result.sources, this.result.lattices, this.view.image.width, this.view.image.height, this.channels.length,
                                           { adjust: this.m_AsFitted( adjust ) } );
      const tile = MLRNewTile( 0, 0, sky.width, sky.height, sky.factor );
      const pattern = MLRRenderLatticeLayer( plan, tile );
      const ghosts = MLRRenderGhostLayer( plan, tile );
      if ( ghosts !== null )
         pattern.forEach( ( p, c ) =>
         {
            for ( let q = 0; q < p.length; ++q )
               p[q] += ghosts[c][q];
         } );
      const cells = MLROtherFilterWithout( sky, pattern );
      // (nothing left to work with: the one there is)
      const shown = (cells !== null) ? Object.assign( {}, sky, { cells } ) : sky;
      this.m_Shown.list = [ { at, sky: shown } ].concat( this.m_Shown.list ).slice( 0, 3 );
      return shown;
   }

   /*
    * Whether nebulaShown() has it ready (else it takes seconds).
    */
   nebulaReady( adjust )
   {
      const at = this.m_NebulaKey( adjust );
      return at === null || this.m_Shown.list.some( q => q.at === at );
   }

   // the fitted part of an adjust
   m_AsFitted( adjust )
   {
      const a = MLRNewAdjust( adjust || {} );
      const f = {};
      for ( const k of [ "stacks", "colours" ] )
         if ( a[k] !== undefined && a[k] !== null )
            f[k] = a[k];
      return MLRNewAdjust( f );
   }

   // what nebulaShown() depends on; null where there is nothing to work out
   m_NebulaKey( adjust )
   {
      const sky = this.sky;
      if ( sky === null || sky === undefined || sky.less === null || sky.cells === null || this.result === null || this.result.lattices.length === 0 )
         return null;
      if ( this.m_Shown === null || this.m_Shown.of !== sky )
         this.m_Shown = { of: sky, list: [] };
      const f = this.m_AsFitted( adjust );
      return JSON.stringify( [ f.stacks || null, f.colours || null, this.result.markedKey || "", this.result.forcedKey || "",
                               this.result.lattices.map( L => [ L.sourceId, L.accepted === true, L.K ] ) ] );
   }

   m_CloseSurveys()
   {
      if ( this.m_Auto !== null )
         MLRAutoSurveysClose( this.m_Auto );
      this.m_Auto = null;
   }

   /*
    * D340: the survey pictures of the image's field, of one kind ("lines" or
    * "plates"), or those of the surveys whose ids are given (D469):
    * MLRAutoSurveys()'s, or null without any. Fills this.surveys.
    */
   m_TakeSurveys( kind, Lap, T )
   {
      const o = this.options;
      const t0 = T.value;
      const a = MLRAutoSurveys( this.view, kind, ( done, total ) =>
      {
         if ( typeof o.progress === "function" )
            o.progress( "surveys", done, total );
      } );
      this.m_Auto = a;
      const s = this.surveys;
      s.state = (a.state === "got") ? "used" : a.state;
      s.pictures = a.ids.length;
      s.kind = Array.isArray( kind ) ? "chosen" : kind;
      s.note = (a.state === "unsolved" && this.solved !== null) ? this.solved.reason : a.note;
      s.seconds += T.value - t0;
      const line = (a.state === "none" && kind === "lines") ? "" : MLRAutoSurveysLine( s );
      if ( line !== "" )
         this.m_Log( "MLR: " + line );
      Lap( "surveys", t0 );
      return (a.ids.length > 0) ? a : null;
   }

   /*
    * D461 (design 7.104): the image's place on the sky, where something of the
    * plan needs it and the image does not say it: the survey pictures, or a
    * chosen image of another size.
    */
   m_Solve( Lap, T )
   {
      this.solved = null;
      const p = this.options.plan;
      const W = this.view.image.width;
      const H = this.view.image.height;
      const Other = id =>
      {
         const v = View.viewById( id );
         return v !== null && !v.isNull && (v.image.width !== W || v.image.height !== H) && v.window.hasAstrometricSolution;
      };
      const wanted = this.m_SurveysAsked() ||
                     (p.others !== undefined && p.others !== null && (p.others.views || []).some( Other ));
      if ( !wanted || MLRSolutionWindow( this.view ).hasAstrometricSolution )
         return;
      const t0 = T.value;
      if ( typeof this.options.progress === "function" )
         this.options.progress( "solve", 0, 1 );
      MLRHeartbeat( "solve" );
      this.solved = MLRSolveView( this.view, false );
      this.m_Log( "MLR: " + (this.solved.ok ? "the image is not plate solved: a copy was, for its place on the sky; the image itself is as it was" :
                                              "! the image is not plate solved, and solving a copy failed: " + this.solved.reason) );
      Lap( "solve", t0 );
      MLRHeartbeat( "solve" );
   }

   /*
    * D469 (design 7.112): the ids of the surveys chosen by hand, or null: nobody
    * chose; and whether survey pictures are wanted at all.
    */
   m_SurveysByHand()
   {
      const o = this.options.plan.others;
      return (o !== undefined && o !== null && Array.isArray( o.pictures )) ? o.pictures : null;
   }

   m_SurveysAsked()
   {
      const byHand = this.m_SurveysByHand();
      const s = this.options.plan.surveys;
      return (byHand !== null) ? byHand.length > 0 : s !== undefined && s !== null;
   }

   /*
    * The images the nebula is worked out from, as MLROtherFilterSky() takes
    * them, with judge, the ids of those that nobody chose by hand: those of the
    * plan option others and the survey pictures; null without any.
    */
   m_Others( auto )
   {
      const p = this.options.plan;
      const own = MLROtherFiltersChosen( this.view, p.others );
      const chosen = (own !== null) ? own.views : [];
      const views = chosen.concat( (auto !== null) ? auto.ids.filter( id => chosen.indexOf( id ) < 0 ) : [] );
      if ( auto !== null )
      {
         // (one chosen by hand is no longer the tool's own)
         auto.surveys = auto.surveys.filter( ( s, k ) => chosen.indexOf( auto.ids[k] ) < 0 );
         auto.ids = auto.ids.filter( id => chosen.indexOf( id ) < 0 );
      }
      if ( views.length === 0 )
         return null;
      const tool = (p.others !== undefined && p.others !== null) ? p.others.tool : p.surveys.tool;
      return { views, tool: tool || "", judge: ((own !== null && p.others.auto === true) ? chosen : []).concat( (auto !== null && this.m_SurveysByHand() === null) ? auto.ids : [] ) };
   }

   /*
    * D340: survey pictures alone that show little of what the image shows are
    * not used: nobody chose them, so the image is measured as it is.
    */
   m_SurveysUsed( sky )
   {
      const s = this.surveys;
      if ( s === null || s.state !== "used" )
         return;
      s.left = sky.left;
      // (D469: chosen by hand, they are used)
      if ( s.kind === "chosen" )
         return;
      if ( sky.used.some( q => q.survey !== true ) || (sky.less !== null && sky.left <= MLR_OTHERS_LEFT_MOST) )
         return;
      s.state = "little";
      sky.less = null;
      sky.cells = null;
      sky.used = [];
      sky.notes = [];
      this.m_Log( "MLR: " + MLRAutoSurveysLine( s ) );
   }

   m_Detect()
   {
      const o = this.options;
      function Stage( name )
      {
         if ( typeof o.progress === "function" )
            o.progress( name, 0, 1 );
      }
      const timings = {};
      this.timings = timings;
      const T = new ElapsedTime;
      const self = this;
      function Lap( name, t0 )
      {
         timings[name] = T.value - t0;
         self.m_Log( "MLR: " + name + " " + timings[name].toFixed( 2 ) + " s" );
      }

      // stage 0: metadata and plan
      let t0 = T.value;
      const input = MLRViewInput( this.view, { subHeaders: o.subHeaders !== false } );
      // M11b (design 7.23, D75): the shipped profiles with the user's stored
      // ones standing in, unless the caller gave its own lists
      const profiles = (o.plan.cameras === undefined && o.plan.trains === undefined && o.profiles !== false) ?
                       MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ) : null;
      if ( profiles !== null )
         for ( const p of profiles.problems )
            this.m_Log( "MLR: " + p );
      // M11c (D102): the stacking log of a headless run
      let stacking = null;
      if ( typeof o.wbppLog === "string" && o.wbppLog.length > 0 )
      {
         const read = MLRReadWBPPLog( o.wbppLog, input );
         if ( read.ok )
         {
            stacking = read.stacking;
            // D361: WBPP's process log has nothing the detection uses
            if ( stacking === null )
               this.m_Log( "MLR: " + MLRProcessLogText( read.processLog ) );
         }
         else
            this.m_Log( "MLR: the stacking log is not used: " + read.reason );
      }
      const planOptions = Object.assign( {}, o.plan,
         (profiles !== null) ? { cameras: profiles.cameras, trains: profiles.trains } : {},
         (stacking !== null) ? { stacking } : {},
         { outputs: { corrected: false, mask: null, grid: o.grid } } );
      const planned = MLRPlanForView( this.view, input, planOptions, o );
      const plan = planned.plan;
      if ( planned.trainId !== null )
         o.plan.trainId = planned.trainId;
      for ( const line of planned.notes )
         this.m_Log( "MLR: " + line );
      // D335 (design 7.58): the closer look for the vanes' shadows
      if ( plan.ready && o.vaneLook !== false )
         plan.pipeline.vaneLook = MLRNewVaneLook();
      // D341 (design 7.60): and for reflections the lattice fit left out
      if ( plan.ready && o.gridLook !== false )
         plan.pipeline.gridLook = MLRNewGridLook();
      // D394 (design 7.86)
      const before = MLRCorrectedBefore( this.view );
      if ( before !== null )
         plan.warnings.push( MLRCorrectedNote( before ) );
      this.plan = plan;
      Lap( "plan", t0 );
      if ( !plan.ready )
         return { ok: false, problems: plan.problems, plan: plan.summary, warnings: plan.warnings, report: [],
                  lattices: [], removal: null, windows: {}, fieldMap: null, text: plan.problems, timings };

      // pixels: maps from strips, whole channels for the full-resolution stages
      Stage( "maps" );
      t0 = T.value;
      const image = this.view.image;
      const W = image.width;
      const H = image.height;
      const nc = image.numberOfChannels;
      // D340: the narrowband survey's pictures of the field, before anything
      // else needs the time. The plates, and pictures whose stars nothing can
      // take out, only when nothing was found without them (below)
      this.m_Solve( Lap, T );
      const asked = this.m_SurveysAsked();
      const byHand = this.m_SurveysByHand();
      const given = (o.plan.others !== undefined && o.plan.others !== null) ? o.plan.others : o.plan.surveys;
      const early = asked && (byHand !== null || ((given !== undefined && given !== null) ? given.tool || "" : "") !== "");
      this.surveys = asked ? { state: "unneeded", kind: null, pictures: 0, left: null, note: "", seconds: 0, second: "" } : null;
      const auto = early ? this.m_TakeSurveys( (byHand !== null) ? byHand : "lines", Lap, T ) : null;
      const others = this.m_Others( auto );
      // D469: nobody chose any of them
      const unasked = given !== undefined && given !== null && given.auto === true;
      this.judged = null;
      this.second = "";
      let maps = (others !== null) ? null : MLRBuildMapsFromImage( image, plan.pipeline.factor );
      if ( others === null )
         Lap( "maps", t0 );
      Stage( "read" );
      t0 = T.value;
      this.channels = MLRReadChannels( image );
      this.sky = null;
      Lap( "read", t0 );
      // D313: the nebula from the other filters, and the maps of what is left
      const Sky = ( images, pictures ) =>
      {
         const t0 = T.value;
         const sky = MLROtherFilterSky( this.view, this.channels, images, {
            // D321: for the other images' own reflections
            optics: { pitch: plan.pipeline.pitchUm, focalRatio: plan.pipeline.focalRatio,
                      hole: (plan.pipeline.obstructionUnknown === true || !(plan.pipeline.obstruction >= 0)) ? null : plan.pipeline.obstruction },
            pictures: (pictures !== null) ? pictures.ids : [],
            judge: images.judge || [],
            progress: ( done, total, what ) =>
            {
               if ( typeof o.progress === "function" )
                  o.progress( (what === "clean") ? "clean" : "sky", done, total );
            } } );
         // D469: which survey each of them was (their windows are closed now)
         for ( const q of sky.judged )
            if ( q.survey && pictures !== null )
               q.of = pictures.surveys[pictures.ids.indexOf( q.id )];
         this.m_CloseSurveys();
         this.judged = sky.judged;
         for ( const q of sky.judged )
            if ( !q.used )
               this.m_Log( "MLR: " + q.id + " is left out: " + ((q.why !== "") ? q.why : "it does not show this image's nebula (" + (100*q.like).toFixed( 0 ) + " % alike)") );
         this.m_SurveysUsed( sky );
         for ( const n of sky.notes )
            this.m_Log( "MLR: ! Other filters: " + n + "." );
         if ( sky.less !== null )
            this.m_Log( "MLR: " + MLROtherFilterLine( sky ) + "; " + (100*sky.left).toFixed( 0 ) + " % of the structure is left" );
         Lap( "sky", t0 );
         return sky;
      };
      const Maps = () =>
      {
         const t0 = T.value;
         const m = (this.sky !== null && this.sky.less !== null) ? MLRBuildMaps( this.measured(), W, H, plan.pipeline.factor ) :
                                                                  MLRBuildMapsFromImage( image, plan.pipeline.factor );
         Lap( "maps", t0 );
         return m;
      };
      let later = null;      // D340: a weak help from the survey pictures, kept for a second look
      if ( others !== null )
      {
         this.sky = Sky( others, auto );
         if ( byHand === null && MLRAutoSurveysWeak( this.sky, unasked ) )
         {
            later = this.sky;
            this.sky = null;
            if ( this.surveys !== null && this.surveys.state === "used" )
               this.surveys.state = "unneeded";
            this.m_Log( "MLR: the other pictures of the nebula are a weak help here: the image is looked at as it is first" );
         }
         maps = Maps();
      }

      // the pipeline (corrected image and masks are made here, strip by strip)
      t0 = T.value;
      const pipelineOptions = Object.assign( {}, plan.pipeline, {
         progress: ( stage, done, total ) =>
         {
            self.m_Log( "MLR:   " + stage + " " + done + "/" + total + " at " + (T.value - t0).toFixed( 1 ) + " s" );
            if ( typeof o.progress === "function" )
               o.progress( stage, done, total );
         }
      } );
      // D333 (design 7.56): a pattern whose donuts are drawn as a stack was
      // measured as one: not at two places here again (o.asOne: the dialog's
      // Find stacked reflections, before there is a stack)
      // (D348: fitted edges of single donuts say nothing of its places)
      if ( o.asOne === true ||
           Object.values( ((o.stacksOf !== undefined) ? o.stacksOf : this.adjust).stacks || {} ).some( e => (e.copies || []).length > 1 ) )
         pipelineOptions.fitOptions = Object.assign( {}, pipelineOptions.fitOptions || {}, { fitCopies: false } );
      const Located = r => r.located !== null && r.located !== undefined;
      const Found = r => Located( r ) && r.lattices.length > 0;
      const Look = maps =>
      {
         const all = Object.assign( {}, pipelineOptions, { maps } );
         const r = MLRRunPipeline( this.measured(), W, H, all );
         // D470 (design 7.113)
         if ( !Located( r ) || Found( r ) || !MLRPipelineFilled( all ) )
            return r;
         this.m_Log( "MLR: nothing found with filled discs: a second look with rings" );
         return MLRPipelineWithRings( this.measured(), W, H, all ) || r;
      };
      let result = Look( maps );
      maps = null;
      // D340: nothing found: another look, without the pictures that nobody chose
      // (D469: the open images too), or with those not used until now. It counts
      // only when it finds a pattern. What was chosen by hand is what the image is
      // looked at with
      const first = this.sky;
      const Second = how =>
      {
         this.second = how;
         if ( this.surveys !== null )
            this.surveys.second = how;
      };
      const Again = ( how, sky ) =>
      {
         this.m_Log( "MLR: nothing found: a second look " + how + " the other pictures of the nebula" );
         Second( how );
         this.sky = sky;
         const other = Look( Maps() );
         if ( Found( other ) )
            result = other;
         else
            this.sky = first;
         // which of the two the result rests on
         const s = this.surveys;
         if ( s !== null && s.state === "used" && !(this.sky !== null && this.sky.used.some( q => q.survey === true )) )
            s.state = "without";
      };
      const Nothing = () => byHand === null && Located( result ) && !Found( result );
      if ( Nothing() && first !== null && first.less !== null && (unasked || MLRAutoSurveysAlone( first )) )
         Again( "without", null );
      if ( Nothing() && later !== null )
      {
         if ( this.surveys !== null && later.used.some( q => q.survey === true ) )
            this.surveys.state = "used";
         Again( "with", later );
      }
      else if ( Nothing() && asked && (this.surveys.state === "unneeded" || this.surveys.state === "none") )
      {
         const s = this.surveys;
         Second( "with" );
         let pictures = early ? null : this.m_TakeSurveys( "lines", Lap, T );
         if ( pictures === null && (s.state === "unneeded" || s.state === "none") )
            pictures = this.m_TakeSurveys( "plates", Lap, T );
         const sky = (pictures !== null) ? Sky( this.m_Others( pictures ), pictures ) : null;
         if ( sky !== null && s.state === "used" )
            Again( "with", sky );
      }
      // D392: the light again, on the image less a nebula without the pattern
      if ( Found( result ) )
      {
         const t0 = T.value;
         if ( typeof o.progress === "function" )
            o.progress( "again", 0, 1 );
         if ( this.m_NebulaAgain( result, pipelineOptions ) )
            Lap( "again", t0 );
      }
      this.result = result;
      this.m_AsDetected = (Located( result ) && this.sky !== null && this.sky.less !== null) ?
                          { sky: this.sky, maps: result.located.maps, work: result.located.work } : null;
      // M10e (D56): the detection kept, from which the marked patterns are
      // applied every time
      if ( result.located !== null && result.located !== undefined )
         MLRPipelineKeepBase( result );
      Lap( "pipeline", t0 );
      if ( result.located === null )
         return { ok: false, problems: result.warnings, plan: plan.summary, warnings: plan.warnings.concat( result.warnings ),
                  report: [], lattices: [], removal: null, windows: {}, fieldMap: null, text: result.warnings, timings };
      return null;
   }

   /*
    * M10: the outputs of design 7.10 from the detected result (detect()
    * first): o.corrected ("newWindow", "replace" or "none"), o.mask,
    * o.extraMasks, o.grid, o.show, o.solution (false: a new window without
    * the image's astrometric solution), and o.adjust (MLRNewAdjust() fields;
    * default this.adjust). The dialog's Apply calls it with its own
    * adjust; run() with the session's options. Returns run()'s result.
    * o.heartbeat (M10): the hook installed while it writes. o.analysis
    * (M10c): the dialog's last analysis (MLRAnalyseReflections()); it is
    * written as MLR:Reflections and to the report only when it was computed
    * for the adjust written (MLRAnalysisTable()).
    */
   writeOutputs( outputOptions )
   {
      const o = Object.assign( { corrected: "newWindow", mask: null, extraMasks: [], grid: false, show: true },
                               outputOptions || {} );
      return MLRWithHeartbeat( o.heartbeat, () => this.m_WriteOutputs( o ) );
   }

   m_WriteOutputs( o )
   {
      if ( o.adjust !== undefined && o.adjust !== null )
         this.adjust = MLRNewAdjust( o.adjust );
      const timings = this.timings || {};
      const T = new ElapsedTime;
      const self = this;
      function Lap( name, t0 )
      {
         timings[name] = T.value - t0;
         self.m_Log( "MLR: " + name + " " + timings[name].toFixed( 2 ) + " s" );
      }
      let t0 = T.value;
      const plan = this.plan;
      const result = this.result;
      const channels = this.channels;
      const image = this.view.image;
      const W = image.width;
      const H = image.height;
      const nc = image.numberOfChannels;

      // M10c: the analysis table, when it describes what is written
      const reflections = MLRAnalysisTable( o.analysis, this.adjust );
      // R17 (D43): the candidates the user asked to remove anyway
      // M10e (D56, D57): the marked patterns when they are not applied yet
      // (a replay, or marks changed since); otherwise only the forced
      // candidates, as before, so that a Refit amplitudes made since stays
      if ( this.marksOwed( this.adjust ) )
      {
         const am = this.applyMarked( this.adjust, { replay: this.options.replay === true } );
         for ( const d of am.dropped )
            this.m_Log( "MLR: ! " + d );
         this.markedDropped = am.dropped;
      }
      else
      {
         MLRPipelineApplyForced( result, this.adjust, W, H );
         // M11m (design 7.31, D183, D185): the centre reflection of a forced
         // candidate or a ticked box (the cache when the dialog made it)
         MLRPipelineApplyCentre( this.measured(), W, H, result, this.adjust, plan.pipeline );
      }
      // M11a (D71): an icon's replay refits the amplitudes when its adjust
      // says so (the dialog's Apply writes what its preview shows)
      if ( this.options.replay === true && MLRNewAdjust( this.adjust ).amplitudes === "refit" &&
           result.refitKey !== MLRRefitKey( this.adjust ) )
         MLRRefitApply( this.measured(), W, H, result, this.adjust, plan.pipeline );
      // removal (design 7.9), with the controls of design 7.14
      const removalPlan = MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, nc,
                                                  Object.assign( {}, plan.pipeline, { adjust: this.adjust } ) );
      this.removalPlan = removalPlan;
      const windows = { corrected: null, mask: null, masks: {}, grid: null };
      let removal = { changed: 0, clamped: 0, empty: MLRRemovalPlanIsEmpty( removalPlan ),
                      rCore: removalPlan.cores.map( k => ( { x: k.x, y: k.y, rCore: k.rCore } ) ),
                      ghosts: removalPlan.ghosts.length };
      if ( o.corrected !== "none" )
      {
         t0 = T.value;
         const c = MLRWriteCorrected( this.view, channels, removalPlan, {
            mode: (this.previewView !== null) ? "replace" : o.corrected, skyModels: result.located.skyModels,
            floorK: (plan.pipeline.floorK !== undefined) ? plan.pipeline.floorK : MLR_REMOVAL_FLOOR_K,
            result, adjust: this.adjust, reflections: reflections, show: o.show, solution: o.solution, previewView: this.previewView } );
         removal.changed = c.changed;
         removal.clamped = c.clamped;
         removal.replaced = c.replaced;
         // M11e (design 7.27, D125): the background floor as read on this
         // image (an icon's area is read again on its own target)
         removal.lifted = c.lifted;
         removal.floor = c.floor;
         windows.corrected = c.id;
         Lap( "corrected", t0 );
      }

      // masks (design 7.10)
      const reference = MLRPipelineReferenceChannel( result.sources );
      const maskLattices = result.allLattices.filter( L => L.accepted ).length > 0 ? result.lattices : result.allLattices;
      const masks = [];
      if ( o.mask !== null && o.mask !== undefined )
         masks.push( { spec: o.mask, id: this.view.id + "_mlr_mask", primary: true } );
      for ( const m of o.extraMasks )
         masks.push( { spec: m, id: this.view.id + "_mlr_mask_" + (m.mode || "normalised") +
                                    ((m.components !== undefined && m.components !== "both") ? "_" + m.components : ""),
                       primary: false } );
      for ( const m of masks )
      {
         t0 = T.value;
         // absolute: what the removal subtracts; normalised and geometry:
         // every lattice the session holds (design 7.10)
         const list = (m.spec.mode === "absolute") ? result.lattices : maskLattices;
         const w = MLRWriteMask( this.view, list, {
            mode: m.spec.mode || "normalised", channels: m.spec.channels || "reference", channel: reference,
            components: m.spec.components || "both", sources: result.sources, adjust: this.adjust,
            id: m.id, result, reflections: reflections, show: o.show } );
         if ( m.primary )
            windows.mask = w.id;
         windows.masks[w.mode + ((m.spec.components !== undefined && m.spec.components !== "both") ?
                                 "_" + m.spec.components : "")] = w.id;
         Lap( "mask " + w.mode, t0 );
      }

      // distortion grid (design 7.10, 7.11)
      if ( o.grid && result.grid !== null && result.fieldMap !== null && result.fieldMap.tier >= 1 )
      {
         t0 = T.value;
         windows.grid = MLRDrawGrid( this.view, result.grid, { result, show: o.show } ).id;
         Lap( "grid", t0 );
      }

      const text = MLRTextReport( result, plan, [ "removal: " + removal.changed + " samples changed, " + removal.clamped +
                                                  " clamped at the floor" + (removal.empty ? " (nothing to remove)" : "") ]
                                                .concat( MLRFloorReportLines( removal.floor ) )
                                                .concat( result.stackingReport || [] )
                                                // D313: where the nebula came from
                                                .concat( (this.sky !== null && this.sky !== undefined && this.sky.less !== null) ?
                                                         [ MLROtherFilterLine( this.sky ) ] : [] )
                                                // M11j (D162): a vane value where no shadows are drawn reads "not used"
                                                .concat( MLRAdjustReflectionLines( this.adjust, ( id, key ) =>
                                                   MLRAdjustVanesDrawn( result, this.adjust, id, key ) ) )
                                                // D286: the vanes drawn by hand
                                                .concat( MLRAdjustHandVanesLines( this.adjust ) )
                                                // D296: the stacked reflections
                                                .concat( MLRAdjustStackLines( this.adjust ) )
                                                .concat( MLRAnalysisReportLines( reflections ) )
                                                // M11m (design 7.31, D186): how each centre reflection came
                                                .concat( MLRCentreReportLines( result, this.adjust ) ) );
      for ( const line of text )
         this.m_Log( line );
      return {
         ok: true, problems: [], plan: plan.summary, warnings: plan.warnings.concat( result.warnings ),
         report: result.report, lattices: result.allLattices.map( MLRLatticeGeometryReport ),
         acceptedLattices: result.lattices.map( L => L.id ),
         removal, windows, referenceChannel: reference, adjust: JSON.parse( MLRAdjustToJSON( this.adjust ) ),
         reflections,
         ghosts: result.sources.map( s => (s.ghosts || []).map( MLRGhostReport ) ),
         fieldMap: (result.fieldMap !== null) ? { tier: result.fieldMap.tier, count: result.fieldMap.count,
                                                  label: result.fieldMap.label } : null,
         imageFlags: (result.imageFlags !== undefined) ? result.imageFlags : null,
         text, timings
      };
   }

   /*
    * Drops the channel arrays and the pipeline result.
    */
   release()
   {
      this.channels = null;
      this.sky = null;
      this.m_AsDetected = null;
      this.m_Shown = null;
      this.result = null;
      this.removalPlan = null;
   }
};

/*
 * The controls as instance parameters (design 6.4, M9): "version" and
 * "adjust" (the JSON form of MLRAdjustToJSON()). Export writes them into the
 * script's Parameters; import reads them back (defaults when absent).
 */
/*
 * M10c: the per-reflection analysis of the detected result (design 7.20,
 * D39), for the dialog and scripts: MLRAnalyseReflections() on the
 * pipeline's maps, at adjust (the controls as the preview shows them).
 */
/*
 * M10e (design 7.21, D56): the detection's result with the forced
 * candidates and the marked patterns of adjust (MLRPipelineApplyMarked()).
 * options.replay: an icon's run (a mark is used only where this image
 * confirms it). Returns { adjust (with the fingerprints), dropped, entries }.
 * With other filters the nebula is then worked out again without all of them
 * (D392). One that is stopped leaves the result as it was.
 */
MLRSession.prototype.applyMarked = function( adjust, options )
{
   const image = this.view.image;
   const result = this.result;
   const located = result.located;
   const was = { sky: this.sky, result: Object.assign( {}, result ), located: Object.assign( {}, located || {} ) };
   const Back = ( object, before ) =>
   {
      for ( const k of Object.keys( object ) )
         if ( !(k in before) )
            delete object[k];
      Object.assign( object, before );
   };
   try
   {
      const first = this.m_AsDetected;
      if ( first !== null )
      {
         // from the nebula of the detection, every time
         this.sky = first.sky;
         located.maps = first.maps;
         located.work = first.work;
      }
      const o = Object.assign( {}, this.plan.pipeline, options || {} );
      const r = MLRPipelineApplyMarked( this.measured(), image.width, image.height, result, MLRNewAdjust( adjust || {} ), o );
      // that nebula has a share of the light of the patterns that came with it
      if ( first !== null && result.sources.some( s => (s.added === true || s.marked === true || s.forcedByUser === true) && s.lattices.length > 0 ) )
         this.m_NebulaAgain( result, o );
      result.markedKey = MLRMarkedKey( r.adjust );
      result.forcedKey = MLRForcedKey( r.adjust );
      // M11a (D71): Refit amplitudes is a control: made again on every rebuild
      const a = MLRNewAdjust( r.adjust );
      if ( a.amplitudes === "refit" )
         MLRRefitApply( this.measured(), image.width, image.height, result, a, this.plan.pipeline );
      return r;
   }
   catch ( x )
   {
      this.sky = was.sky;
      Back( result, was.result );
      if ( located !== null && located !== undefined )
         Back( located, was.located );
      throw x;
   }
};

/*
 * Whether the result does not hold yet what adjust says of the patterns
 * marked, added or deleted by hand, so that applyMarked() is due; with other
 * filters (D392) of those enabled by hand too, which are measured again on a
 * nebula without them.
 */
MLRSession.prototype.marksOwed = function( adjust )
{
   const r = this.result;
   return MLRMarkedKey( adjust ) !== (r.markedKey || MLRMarkedKey( null )) ||
          (this.m_AsDetected !== null && MLRForcedKey( adjust ) !== (r.forcedKey || MLRForcedKey( null )));
};

/*
 * The patterns of an adjust that were enabled by hand.
 */
function MLRForcedKey( adjust )
{
   return JSON.stringify( (adjust !== null && adjust !== undefined && adjust.forced !== undefined) ? adjust.forced : [] );
}

/*
 * The marks of an adjust without their fingerprints: what decides whether
 * the result holds them already.
 */
function MLRMarkedKey( adjust )
{
   const list = (adjust !== null && adjust !== undefined && adjust.marked !== undefined) ? adjust.marked : [];
   // M11h (D143): an entry of rules 2 with its rules and middle; M11r
   // (D229): an entry of rules 3 with what was drawn
   const key = list.map( e => (e.rules === 3) ? [ e.marks, e.star, e.starBy, 3, (e.middle !== undefined) ? e.middle : null, e.sizes,
                                                  e.ringBy, e.optic, e.vanes, (e.ghost !== undefined) ? e.ghost : null ] :
                              ((e.rules === 2) ? [ e.marks, e.star, e.starBy, 2, (e.middle !== undefined) ? e.middle : null ] :
                                                 [ e.marks, e.star, e.starBy ]) );
   // M11a (D73): the stars the user added
   const added = (adjust !== null && adjust !== undefined && adjust.added !== undefined) ? adjust.added : [];
   // M11a (D89): the sources the user deleted
   const deleted = (adjust !== null && adjust !== undefined && adjust.deleted !== undefined) ? adjust.deleted : [];
   // D357: those of the user's own that are disabled
   const off = (adjust !== null && adjust !== undefined && adjust.off !== undefined) ? adjust.off : [];
   return (added.length > 0 || deleted.length > 0 || off.length > 0) ?
          JSON.stringify( Object.assign( { marked: key, added, deleted }, (off.length > 0) ? { off } : {} ) ) : JSON.stringify( key );
}

/*
 * M11r (design 7.35, D230): the star a click of the manual lattice names
 * (MLRPipelineMeasureStar()): { x, y, rCore, by ("source", "measured" or
 * "placed"), id }.
 */
MLRSession.prototype.measureStar = function( x, y )
{
   const image = this.view.image;
   if ( this.result === null || this.channels === null || this.channels === undefined )
      return { x, y, rCore: 0, by: "placed", id: null };
   return MLRPipelineMeasureStar( this.measured(), image.width, image.height, this.result, [ x, y ], this.plan.pipeline );
};

MLRSession.prototype.analyseReflections = function( adjust, options )
{
   if ( this.result === null || this.result.located === null || this.result.located === undefined )
      return null;
   // design 7.22 (D67): options of the analysis pass through (the plan's
   // pipeline "analysis" options, then the caller's; the dialog passes none)
   const planned = (this.plan !== null && this.plan !== undefined && this.plan.pipeline !== undefined) ?
                   (this.plan.pipeline.analysis || {}) : {};
   // M11p (design 7.33, D210): the channels the pipeline ran on, for the
   // finer measurement, with PixInsight's rate and a clock for its time.
   // Question 100 (owner, 2026-12-04; D226): only from Analyse finely
   // (options.fineEdges true); Analyse itself runs the grid's step and
   // offers it ("offer"), whatever the estimate
   const image = this.view.image;
   const fine = (this.channels !== null && this.channels !== undefined) ?
                { image: { channels: this.measured(), width: image.width, height: image.height },
                  fineEdges: "offer", fineSecondsPerMpx: MLR_PI_FINE_S_PER_MPX, clock: () => Date.now()/1000 } : {};
   return MLRAnalyseReflections( this.result.located.maps, this.result, MLRNewAdjust( adjust || {} ),
                                 Object.assign( {}, fine, planned, options || {},
                                                { ref: MLRPipelineReferenceChannel( this.result.sources ) } ) );
};

/*
 * D297 (design 7.41): the stacked reflections of a pattern under adjust
 * (MLRFitStack()'s result), compared with the stacking log's numbers when
 * the detection had them; null without a detection. options: key, the
 * pattern's.
 *
 * D431 (design 7.92): with the log's exposures on this computer they are read
 * instead, and say where the pattern was in each: exposures is then
 * MLRFindExposures()'s result, for fitEdges(), and stack its places alone. Only
 * when they cannot tell is the image itself searched.
 */
MLRSession.prototype.fitStack = function( adjust, options )
{
   if ( this.result === null || this.result.located === null || this.result.located === undefined )
      return null;
   const pipeline = (this.plan !== null && this.plan !== undefined && this.plan.pipeline !== undefined) ? this.plan.pipeline : {};
   const ref = MLRPipelineReferenceChannel( this.result.sources );
   const key = MLROption( options, "key", null );
   const x = (key !== null) ? MLRExposuresOfView( this, MLRNewAdjust( adjust || {} ), key, ref ) : null;
   if ( x !== null )
   {
      this.m_Log( "MLR: " + MLRExposuresText( x ) );
      if ( x.found || x.single === true )
         return { key, found: x.found, reason: x.reason, stack: null, rows: [], tests: {}, vanes: null, log: null, exposures: x };
   }
   return MLRFitStack( this.result.located.maps, this.result, MLRNewAdjust( adjust || {} ),
                       Object.assign( { stacking: pipeline.stacking }, options || {}, { ref } ) );
};

/*
 * D342 (design 7.60): a reflection added by hand at a free place of a
 * pattern's grid under adjust (MLRGridAdd()'s result); null without a
 * detection. options: key, the pattern's; order, "m,n".
 */
MLRSession.prototype.addReflection = function( adjust, options )
{
   if ( this.result === null || this.result.located === null || this.result.located === undefined )
      return null;
   return MLRGridAdd( this.result.located.maps, this.result, MLRNewAdjust( adjust || {} ),
                      { key: options.key, order: options.order, ref: MLRPipelineReferenceChannel( this.result.sources ) } );
};

/*
 * D306 (design 7.45): the edges of a pattern's reflections fitted under
 * adjust (MLRFitEdges()'s result); null without a detection. options: key,
 * the pattern's; planes, the image's channels with its stars taken out
 * (MLRRemoveStars(): the fit is better without them), or null; exposures
 * (D431), fitStack()'s, or null; true: read them (or what is kept of them), and
 * null when they do not tell; starts (D466, D468): the donuts that fitStack()
 * found too faint to be sure of (its result's starts), judged by their edges
 * (MLRFitFaintStack()'s result).
 */
MLRSession.prototype.fitEdges = function( adjust, options )
{
   if ( this.result === null || this.result.located === null || this.result.located === undefined )
      return null;
   const maps = this.result.located.maps;
   const ref = MLRPipelineReferenceChannel( this.result.sources );
   const planes = MLROption( options, "planes", null );
   const pipeline = (this.plan !== null && this.plan !== undefined && this.plan.pipeline !== undefined) ? this.plan.pipeline : {};
   // D323: what the telescope's other images showed
   const name = MLRMeasuredName( this.view );
   const id = MLRMeasuredId( this.view.id );
   const other = MLRMeasuredFor( MLRPersistenceMeasured( name ), id );
   const key = MLROption( options, "key", null );
   // D356: the pattern first, the second colour in what that leaves: so the
   // fit is the same whether one was found before or not
   let a = MLRNewAdjust( adjust || {} );
   if ( key !== null && MLRAdjustColour( a, key ) !== null )
      a = MLRAdjustSetColour( a, key, null );
   // D457: a copy that lacks some of the pattern's light too does not tell it
   const copy = this.m_StarlessMaps( planes, ref, a, key );
   const starless = copy.maps;
   let exposures = MLROption( options, "exposures", null );
   if ( exposures === true )
   {
      exposures = (key !== null) ? MLRExposuresOfView( this, a, key, ref ) : null;
      if ( exposures === null || !exposures.found )
         return null;
   }
   const starts = MLROption( options, "starts", null );
   const Fitted = (starts !== null) ? o => MLRFitFaintStack( maps, this.result, a, starts, Object.assign( { stacking: pipeline.stacking }, o ) ) :
                                      o => MLRFitEdges( maps, this.result, a, o );
   const found = Fitted( { key, ref, starless, exposures,
                         telescope: (other !== null) ? other.telescope : null,
                         // D316, D317: the telescope says no vanes; nothing says whether there is a hole
                         findVanes: pipeline.findVanes !== false, findHole: pipeline.obstructionUnknown === true,
                         // D319: the image itself, for the reflections around the star
                         images: { data: this.channels, width: this.view.image.width, height: this.view.image.height },
                         // D310: how wide the edges' fringes are expected
                         binning: (this.plan !== null && this.plan.instrument !== undefined && this.plan.instrument.binning > 0) ? this.plan.instrument.binning : 0 } );
   if ( found !== null )
   {
      found.starless = starless !== null;
      found.took = copy.took;
   }
   if ( found !== null && found.found )
   {
      if ( other !== null )
         found.helpedBy = other.filter;
      // D324: other filters could tell its nebula apart
      found.nebula = this.sky === null || this.sky === undefined || this.sky.less === null;
      if ( found.telescope !== null )
         MLRPersistenceMeasured( name, { id, filter: MLRViewFilterName( this.view ), telescope: found.telescope } );
   }
   return found;
};

/*
 * The image without its stars (planes, or null: none) in channel ref, for the
 * fits on it: { maps (null: none, or not to be used), took (what the star
 * removal tool took of the light of pattern key as adjust draws it:
 * MLREdgesStarsTook(), or null) }. D457: a copy that lost some of that light is
 * not used.
 */
MLRSession.prototype.m_StarlessMaps = function( planes, ref, adjust, key )
{
   if ( planes === null )
      return { maps: null, took: null };
   const starless = { mean: [] };
   // D313: less the nebula, as the maps are
   const N = (this.sky !== null && this.sky !== undefined && this.sky.less !== null) ? this.sky.cells[ref] : null;
   const plane = (N === null || N === undefined) ? planes[ref] :
                 MLRSkyTaken( planes[ref], this.view.image.width, this.view.image.height, N, this.sky.width, this.sky.height, this.sky.factor, true );
   starless.mean[ref] = MLRBuildMaps( [ plane ], this.view.image.width, this.view.image.height, this.result.located.maps.factor, { meanOnly: true } ).mean[0];
   const took = MLREdgesStarsTook( this.result.located.maps, this.result, adjust, key, ref, starless );
   return { maps: (took !== null && took.lost) ? null : starless, took };
};

/*
 * D356 (design 7.68): the second colour of a pattern whose edges are fitted
 * under adjust, looked for, or made again when adjust has one: MLRColourFind()'s
 * result, whose adjust is without one where there is none; null without a
 * detection. options: key, the pattern's; planes, as fitEdges() has them; t,
 * the one a hand gave (default: that of adjust when it was a hand's).
 */
MLRSession.prototype.fitColour = function( adjust, options )
{
   if ( this.result === null || this.result.located === null || this.result.located === undefined )
      return null;
   const key = options.key;
   const a = MLRNewAdjust( adjust || {} );
   const ref = MLRPipelineReferenceChannel( this.result.sources );
   const was = MLRAdjustColour( a, key );
   const t = MLROption( options, "t", (was !== null && was.colour.by === "hand") ? was.colour.t : null );
   const found = MLRColourFind( this.result.located.maps, this.result, a, {
      key, ref, t, starless: this.m_StarlessMaps( MLROption( options, "planes", null ), ref, a, key ).maps,
      // what a hand took off, or added farther out
      off: (was !== null) ? was.colour.off || [] : [], also: (was !== null) ? Object.keys( was.places ) : [],
      binning: (this.plan !== null && this.plan !== undefined && this.plan.instrument !== undefined && this.plan.instrument.binning > 0) ? this.plan.instrument.binning : 0 } );
   if ( !found.found && was !== null && t === null )
      found.adjust = MLRAdjustSetColour( a, key, null );
   if ( found.found && was !== null )
   {
      // what was set on its reflections stays
      const own = MLRAdjustColour( found.adjust, key );
      found.adjust = MLRAdjustTakeColour( a, key, own );
   }
   return found;
};

/*
 * D348 (design 7.62): the edges of the reflections are fitted right after every
 * detection, in the dialog and in a run without it. The tests turn it off.
 */
var MLR_EDGES_AUTO_DEFAULT = true;

/*
 * D348: that fit in a run without the dialog: every pattern of
 * MLRAutoEdgesKeys( result, adjust, given ), one after another. options:
 * tool (the star removal tool chosen in the dialog, or ""), model (its file).
 * Returns { adjust, fits: [ MLRFitEdges()'s results ] }.
 */
MLRSession.prototype.fitAllEdges = function( adjust, given, options )
{
   const Work = () =>
   {
      const out = { adjust, fits: [] };
      const keys = MLRAutoEdgesKeys( this.result, adjust, given );
      if ( keys.length === 0 )
         return out;
      const planes = this.m_Starless( MLROption( options, "tool", "" ), MLROption( options, "model", "" ) );
      for ( const key of keys )
      {
         const base = MLRAdjustWithoutFittedEdges( out.adjust, key );
         const found = this.fitEdges( base, { key, planes } );
         if ( found === null )
            continue;
         out.fits.push( found );
         out.adjust = MLRApplyStack( base, found, this.result );
         // D356: then the second colour of the filter
         if ( found.found )
         {
            found.colour = this.fitColour( out.adjust, { key, planes } );
            out.adjust = found.colour.adjust;
         }
      }
      return out;
   };
   const hook = this.options.heartbeat;
   return (hook !== null && hook !== undefined) ? MLRWithHeartbeat( hook, Work ) : Work();
};

/*
 * D348: the image without its stars for that fit: as the detection with other
 * filters made it, else by the tool named (or the first one installed); null
 * without a tool, or when it did not run.
 */
MLRSession.prototype.m_Starless = function( name, model )
{
   const own = (this.sky !== null && this.sky !== undefined) ? this.sky.stars : null;
   if ( own !== null && own !== undefined && own.planes !== null && own.planes !== undefined )
      return own.planes;
   const tools = MLRStarTools();
   const tool = (tools.indexOf( name ) >= 0) ? name : tools[0];
   if ( tool === undefined )
      return null;
   MLRHeartbeat( "stars" );
   const r = MLRRemoveStars( this.channels, this.view.image.width, this.view.image.height, tool,
                             { linear: MLRLooksLinear( this.channels[0] ), model } );
   return r.ok ? r.planes : null;
};

/*
 * D323 (design 7.52): the images whose measurements of the telescope hold for a
 * view's: the same telescope and camera by the header, the same size.
 */
function MLRMeasuredName( view )
{
   let camera = "";
   try
   {
      for ( const k of view.window.keywords )
         if ( k.name.trim().toUpperCase() === "INSTRUME" )
            camera = String( (k.strippedValue !== undefined) ? k.strippedValue : k.value ).replace( /'/g, "" ).trim();
   }
   catch ( x )
   {
   }
   const telescope = MLRTelescopeSettingsName( view );
   return (((telescope !== null) ? telescope : "") + "_" + camera + "_" + view.image.width + "x" + view.image.height).replace( /[^A-Za-z0-9_]/g, "_" );
}

/*
 * M12 (design 7.38, D259): every parameter written as JSON (adjust,
 * sources, telescope, stacking, exclude) goes through MLRParamEncode(), so
 * that an icon can always be executed, and is read through
 * MLRParamDecode(), which passes an older icon's plain JSON as it is.
 * version stays plain. The texts below are the encoded ones, or null where
 * there is nothing to write.
 */
function MLRAdjustParameterText( adjust )
{
   return MLRParamEncode( MLRAdjustToJSON( adjust || {} ) );
}

/*
 * M10c: where the sources with per-reflection values were, so that a replay
 * keeps them only where the pattern is found again (design 7.20); M12: also
 * for a source whose only value is its Centre reflection box (M11m), which
 * MLRSourceFingerprints() and MLRAdjustKeepReflections() already cover.
 */
function MLRSourcesParameterText( adjust, result )
{
   const a = MLRNewAdjust( adjust || {} );
   if ( (Object.keys( a.reflections ).length === 0 && Object.keys( a.centre ).length === 0 && a.stacks === undefined && a.places === undefined) ||
        result === null || result === undefined )
      return null;
   return MLRParamEncode( JSON.stringify( MLRSourceFingerprints( result, a ) ) );
}

function MLRExportAdjustParameters( adjust, result )
{
   Parameters.set( "version", VERSION );
   Parameters.set( "adjust", MLRAdjustParameterText( adjust ) );
   const sources = MLRSourcesParameterText( adjust, result );
   if ( sources !== null )
      Parameters.set( "sources", sources );
}

function MLRImportAdjustParameters()
{
   if ( Parameters.has( "adjust" ) )
      return MLRAdjustFromJSON( MLRParamDecode( Parameters.getString( "adjust" ) ) );
   // D369
   return MLRAdjustSetGhosts( MLRNewAdjust( {} ), MLR_GHOSTS_DEFAULT );
}

/*
 * D348: the parameter "edges": { auto: true, not: [ the patterns whose fitted
 * edges were taken away by hand ] }: a replay on another image fits the edges
 * of its patterns too. null: the fit does not run by itself.
 */
function MLREdgesParameterText( not )
{
   return (not !== null && not !== undefined) ? MLRParamEncode( JSON.stringify( { auto: true, not } ) ) : null;
}

/*
 * { not } of an "edges" text; null: none, or not a valid one.
 */
function MLREdgesFromText( text )
{
   if ( typeof text !== "string" )
      return null;
   try
   {
      const o = JSON.parse( MLRParamDecode( text ) );
      return (o !== null && typeof o === "object" && o.auto === true) ?
             { not: Array.isArray( o.not ) ? o.not.filter( k => typeof k === "string" ) : [] } : null;
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * What MLRAutoEdgesKeys() is given in a run without the dialog: null without a
 * process icon.
 */
function MLRImportEdgesGiven( adjust )
{
   return Parameters.has( "adjust" ) ?
          { adjust, edges: Parameters.has( "edges" ) ? MLREdgesFromText( Parameters.getString( "edges" ) ) : null } : null;
}

/*
 * M12 (D261, D263): the parameter texts of a dialog session, { version,
 * adjust, sources, telescope, stacking, exclude, others, edges } (each an encoded
 * text or null): what the new-instance triangle gives, what Apply sets before it
 * writes (so that the history step holds them), and what Last/Session keeps.
 * plan: the session's plan options; width, height: the main view's size;
 * edges: MLREdgesParameterText()'s argument.
 */
function MLRSessionParameterTexts( adjust, result, plan, width, height, edges )
{
   return { version: VERSION, adjust: MLRAdjustParameterText( adjust ), sources: MLRSourcesParameterText( adjust, result ),
            telescope: MLRTelescopeParameterText( plan ), stacking: MLRStackingParameterText( plan ),
            exclude: MLRExcludeParameterText( plan, width, height ), others: MLROthersParameterText( plan ),
            edges: MLREdgesParameterText( edges ) };
}

/*
 * Sets the script's Parameters to texts (MLRSessionParameterTexts()) alone:
 * cleared first, so that a value the session no longer has (a forgotten
 * stacking log, areas cleared) does not stay in the icon or the history.
 */
function MLRSetSessionParameters( texts )
{
   Parameters.clear();
   for ( const k of [ "version" ].concat( MLR_LAST_SESSION_PARAMS ) )
      if ( typeof texts[k] === "string" )
         Parameters.set( k, texts[k] );
}

/*
 * M10e (design D57): the Telescope row's values typed in the dialog (the
 * plan options focalRatio and obstruction) travel with an icon as the
 * parameter "telescope", so that a replay fits with the same disc size and
 * pupil. Only the values that were set are written.
 */
var MLR_TELESCOPE_KEYS = [ "focalRatio", "obstruction" ];

function MLRTelescopeParameterText( plan )
{
   const t = {};
   for ( const k of MLR_TELESCOPE_KEYS )
      if ( plan !== null && plan !== undefined && typeof plan[k] === "number" && plan[k] >= 0 )
         t[k] = plan[k];
   // M11b (design 7.23): the telescope profile chosen in the dialog
   if ( plan !== null && plan !== undefined && typeof plan.trainId === "string" && plan.trainId.length > 0 )
      t.trainId = plan.trainId;
   return (Object.keys( t ).length > 0) ? MLRParamEncode( JSON.stringify( t ) ) : null;
}

function MLRExportTelescopeParameters( plan )
{
   const text = MLRTelescopeParameterText( plan );
   if ( text !== null )
      Parameters.set( "telescope", text );
}

/*
 * The plan options of a telescope text (an icon's parameter, or a loaded
 * session's): { focalRatio, obstruction, trainId } where set ({} for null).
 */
function MLRTelescopeFromText( text )
{
   const out = {};
   if ( typeof text !== "string" )
      return out;
   const t = JSON.parse( MLRParamDecode( text ) );
   for ( const k of MLR_TELESCOPE_KEYS )
      if ( typeof t[k] === "number" && t[k] >= 0 )
         out[k] = t[k];
   if ( typeof t.trainId === "string" && t.trainId.length > 0 )
      out.trainId = t.trainId;
   return out;
}

function MLRImportTelescopeParameters()
{
   if ( !Parameters.has( "telescope" ) )
      return {};
   return MLRTelescopeFromText( Parameters.getString( "telescope" ) );
}

/*
 * M11c (design 7.25, D102): the stacking log's numbers travel with an icon as
 * the parameter "stacking" (MLRStackingToJSON(): no per-sub rows, no name),
 * written only while a log is in use. A replay validates it
 * (MLRStackingFromJSON()) and MLRPlanRun() uses it only on the image whose
 * integration history has its key.
 */
function MLRStackingParameterText( plan )
{
   if ( plan !== null && plan !== undefined && plan.stacking !== null && plan.stacking !== undefined )
      return MLRParamEncode( MLRStackingToJSON( plan.stacking ) );
   return null;
}

function MLRExportStackingParameters( plan )
{
   const text = MLRStackingParameterText( plan );
   if ( text !== null )
      Parameters.set( "stacking", text );
}

/*
 * The icon's stacking, or null (none, or not valid: a console line says so).
 */
function MLRImportStackingParameters()
{
   if ( !Parameters.has( "stacking" ) )
      return null;
   const s = MLRStackingFromJSON( MLRParamDecode( Parameters.getString( "stacking" ) ) );
   if ( s === null )
      console.warningln( "<end><cbr>MLR: the icon's stacking parameter is not valid: not used" );
   return s;
}

/*
 * A focal ratio typed for a telescope is remembered (the owner,
 * 2026-12-01: the OIII master's header has a focal length and no aperture,
 * and without the focal ratio its discs are fitted 6.7 % too large). The
 * key is the image's TELESCOP and FOCALLEN; with neither nothing is
 * remembered. Returns the Settings key, or null.
 */
function MLRTelescopeSettingsKey( view )
{
   const name = MLRTelescopeSettingsName( view );
   // (M11g: under the Settings prefix, so the PixInsight tests see their own)
   return (name !== null) ? MLR_PROFILE_SETTINGS_PREFIX + "FocalRatio/" + name : null;
}

/*
 * M12 (D266): the telescope's part of those keys, TELESCOP and FOCALLEN as
 * "<name>_<mm>mm" with every other character an underscore, or null; also
 * the key of the telescope profile chosen for it (MLRPersistenceTrain()).
 */
function MLRTelescopeSettingsName( view )
{
   let telescope = "";
   let focal = "";
   try
   {
      for ( const k of view.window.keywords )
      {
         const name = k.name.trim().toUpperCase();
         const value = String( (k.strippedValue !== undefined) ? k.strippedValue : k.value ).replace( /'/g, "" ).trim();
         if ( name === "TELESCOP" )
            telescope = value;
         else if ( name === "FOCALLEN" && parseFloat( value ) > 0 )
            focal = String( Math.round( parseFloat( value ) ) );
      }
   }
   catch ( x )
   {
      return null;
   }
   if ( telescope.length === 0 && focal.length === 0 )
      return null;
   return (telescope + "_" + focal + "mm").replace( /[^A-Za-z0-9_]/g, "_" );
}

/*
 * D414 (design 7.90): the plan of a detection of view with what is remembered
 * for its telescope, for the detection and for what the window shows before
 * one. input: MLRViewInput(); planOptions: MLRPlanRun()'s, with the profiles
 * (nothing is written into them); remember: { rememberTrain, rememberFocal }
 * (false: not used). Returns { plan, trainId (a remembered telescope profile
 * that was taken, or null), notes (a line for each value remembered) }.
 */
function MLRPlanForView( view, input, planOptions, remember )
{
   const notes = [];
   let options = planOptions;
   let trainId = null;
   let plan = MLRPlanRun( input, options );
   // M12 (design 7.38, D266): the telescope profile chosen for this telescope
   // before, when nothing names a train (an icon's telescope wins); one that
   // is gone or of another camera is ignored silently
   if ( options.trainId === undefined && remember.rememberTrain !== false )
   {
      const id = MLRPersistenceTrain( MLRTelescopeSettingsName( view ) );
      const train = (id === null || id === "none") ? null :
                    (options.trains || MLRSeedOpticalTrains()).find( t => t.id === id ) || null;
      const fits = id === "none" ||
                   (train !== null && (train.cameraId === null || plan.camera === null || train.cameraId === plan.camera.id));
      if ( fits )
      {
         trainId = id;
         options = Object.assign( {}, options, { trainId: id } );
         plan = MLRPlanRun( input, options );
         notes.push( "Telescope profile " + ((train !== null) ? train.name : "none") + ", remembered for this telescope." );
      }
   }
   // M11g (design 7.28, D140): a focal ratio typed for this telescope before,
   // when the icon, the header and the profile give none (D370: it wins over
   // the one that the telescope's name gives; D414: and over the one measured
   // on a pattern saved in the profile)
   const from = String( plan.summary.focalRatioFrom );
   if ( plan.ready && remember.rememberFocal !== false &&
        (!(plan.instrument.focalRatio > 0) || from === "profile" || from.indexOf( MLR_FOCAL_FROM_NAME ) === 0) )
   {
      const remembered = MLRReadRememberedFocalRatio( view );
      if ( remembered > 0 )
      {
         plan = MLRPlanRun( input, Object.assign( {}, options, { focalRatio: remembered } ) );
         plan.summary.focalRatioFrom = "remembered";
         notes.push( "Focal ratio f/" + remembered.toFixed( 2 ) + ", remembered for this telescope." );
      }
   }
   return { plan, trainId, notes };
}

/*
 * D414: the focal ratio that a detection of view would take, and where it
 * comes from: { N (0: not known), from: "typed", "remembered", "image" (its
 * header), "profile" (its aperture), "pattern" (measured on a pattern saved in
 * the profile), "name" (D370) or "none" }. options: the session's.
 */
function MLRFocalRatioForView( view, input, options )
{
   const p = options.plan || {};
   const profiles = (p.cameras === undefined && p.trains === undefined && options.profiles !== false) ?
                    MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ) : null;
   const plan = MLRPlanForView( view, input, Object.assign( {}, p,
                   (profiles !== null) ? { cameras: profiles.cameras, trains: profiles.trains } : {} ), options ).plan;
   const N = plan.instrument.focalRatio;
   if ( !(N > 0) )
      return { N: 0, from: "none" };
   const from = String( plan.summary.focalRatioFrom );
   return { N, from: (from === "remembered") ? from :
                     ((from === "user") ? "typed" :
                     ((from === "profile") ? "pattern" :
                     ((from.indexOf( "/train aperture:" ) > 0) ? "profile" :
                     ((from.indexOf( MLR_FOCAL_FROM_NAME ) === 0) ? "name" : "image")))) };
}

function MLRReadRememberedFocalRatio( view )
{
   const key = MLRTelescopeSettingsKey( view );
   if ( key === null )
      return 0;
   const v = Settings.read( key, DataType_Double );
   return (Settings.lastReadOK && v > 0) ? v : 0;
}

function MLRRememberFocalRatio( view, value )
{
   const key = MLRTelescopeSettingsKey( view );
   if ( key === null )
      return;
   if ( value > 0 )
      Settings.write( key, DataType_Double, value );
   else
      Settings.remove( key );
}

/*
 * M11g (design 7.28, D137): the left-out areas travel with an icon as the
 * parameter "exclude" (MLRExcludeToJSON(): the areas, the size of the image
 * they were drawn on, and auto false when the automatic area is off),
 * written only when it holds something. plan: the session's plan options.
 */
function MLRExcludeParameterText( plan, width, height )
{
   const text = MLRExcludeToJSON( plan, width, height );
   return (text !== null) ? MLRParamEncode( text ) : null;
}

function MLRExportExcludeParameters( plan, width, height )
{
   const text = MLRExcludeParameterText( plan, width, height );
   if ( text !== null )
      Parameters.set( "exclude", text );
}

/*
 * The left-out areas of an exclude text (an icon's parameter, or a loaded
 * session's) as plan options for a target of width x height: { options:
 * { exclusion, nebulaRetry } where set, note } ({} and "" for null). Areas
 * drawn on an image of another size are dropped, and the note says so.
 */
function MLRExcludeFromText( text, width, height )
{
   const out = {};
   if ( typeof text !== "string" )
      return { options: out, note: "" };
   const e = MLRExcludeFromJSON( MLRParamDecode( text ), width, height );
   if ( e.exclusion !== null )
      out.exclusion = e.exclusion;
   if ( e.nebulaRetry === false )
      out.nebulaRetry = false;
   return { options: out, note: e.note };
}

/*
 * The icon's left-out areas as plan options for a target of width x height
 * ({ exclusion, nebulaRetry } where set; {} without the parameter). Areas
 * drawn on an image of another size are dropped, with a console line.
 */
function MLRImportExcludeParameters( width, height )
{
   if ( !Parameters.has( "exclude" ) )
      return {};
   const e = MLRExcludeFromText( Parameters.getString( "exclude" ), width, height );
   if ( e.note.length > 0 )
      console.warningln( "<end><cbr>MLR: " + e.note );
   return e.options;
}

/*
 * M12 (design 7.38 point 10, D268; question 135): the line said when the
 * window of view (a preview's too) has an enabled mask, else "". A
 * script's write is not masked: the correction goes to every pixel.
 */
function MLRMaskNote( view )
{
   try
   {
      const w = view.window;
      const m = w.mask;
      if ( m !== null && m !== undefined && !m.isNull && w.maskEnabled )
         return "This image has a mask (" + m.mainView.id + "). The correction is written to every pixel; the mask is not used.";
   }
   catch ( x )
   {
   }
   return "";
}

function MLRImportSourceParameters()
{
   if ( Parameters.has( "sources" ) )
      return JSON.parse( MLRParamDecode( Parameters.getString( "sources" ) ) );
   return null;
}

#endif   // __MLRSession_js

// ----------------------------------------------------------------------------
// EOF MLRSession.js - Released 2027-01-01
