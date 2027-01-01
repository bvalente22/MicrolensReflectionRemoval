// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAutoSurveys.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The survey pictures taken without being asked for (D340; design 7.57): a
 * detection with the plan option surveys ({ tool }) gets the public surveys'
 * pictures of the image's field, uses them as it uses other filters
 * (MLROtherFilterSky()) and closes them again. They need the image's place on
 * the sky: its own solution, or the one the session works out (D461,
 * MLRSolve.js). Nothing of this can stop a detection but its Cancel: without
 * the pictures it runs on the image as it is.
 *
 * Two kinds: "lines", the narrowband survey and, for an image of the red lines,
 * the red plate (D469: MLRSurveyFirst()), is used from the start (it tells
 * the nebula well: R65, 19 to 52 % left on the M42 field). "plates", the
 * others, only when nothing was found without them, and only where the
 * narrowband survey has nothing: on the two fields that it does not reach they
 * left 60 and 70 % and made a pattern that the image shows by itself fainter
 * (Sirius: z 6.1 instead of 13.4). Or those that were chosen by hand.
 *
 *    on = MLRSurveysAuto();               the switch, on unless turned off
 *    MLRSurveysAutoKeep( on );            <prefix>Surveys/Auto in Settings
 *    a = MLRAutoSurveys( view, kind, progress )   // kind: one of the two, or the surveys' ids
 *       a = { state: "got", "none" (this kind holds nothing here), "unsolved"
 *       or "fault", ids, surveys (theirs, in step), windows (those opened here, never shown), note (why
 *       there are fewer than asked for, or "") }
 *    MLRAutoSurveysClose( a );            closes its windows
 */

#ifndef __MLRAutoSurveys_js
#define __MLRAutoSurveys_js

#include "MLROtherFilters.js"
#include "MLRSurveyFetch.js"

/*
 * What the switch is on a computer where it was never touched (the
 * PixInsight tests set false: they ask the network for nothing).
 */
var MLR_SURVEYS_AUTO_DEFAULT = true;

var MLR_SURVEYS_AUTO_WAIT = 45;     // s for the first byte of a picture; then the detection goes on without
#define MLR_SURVEYS_AUTO_LEFT 0.55  // with more of the structure left, the image is looked at as it is first

/*
 * The pictures that turned out to hold nothing, by file name: a survey that
 * does not reach a field is asked once in a session.
 */
var s_MLRSurveysEmpty = {};

/*
 * D363: they are asked again.
 */
function MLRAutoSurveysForget()
{
   s_MLRSurveysEmpty = {};
}

function MLRSurveysAuto()
{
   const text = MLRSettingsReadText( MLRPersistenceKey( "Surveys/Auto" ) );
   return (text === "yes") ? true : ((text === "no") ? false : MLR_SURVEYS_AUTO_DEFAULT);
}

function MLRSurveysAutoKeep( on )
{
   try
   {
      MLRSettingsWriteText( MLRPersistenceKey( "Surveys/Auto" ), on ? "yes" : "no" );
   }
   catch ( x )
   {
   }
}

/*
 * The pictures of view's field of one kind ("lines" or "plates"), or of the
 * surveys whose ids are given (D469).
 * progress( done, total ): before each. What a Cancel throws from the
 * heartbeat goes on to the caller, with nothing left open.
 */
function MLRAutoSurveys( view, kind, progress )
{
   const out = { state: "got", ids: [], surveys: [], windows: [], note: "" };
   const field = MLROtherFilterField( view );
   if ( field === null )
   {
      out.state = "unsolved";
      return out;
   }
   // (MLRSurveysFor() has the plates first where the narrowband survey does
   // not reach)
   const all = MLRSurveysFor( field, MLRSurveySource(), MLRViewFilterName( view ) );
   const Narrow = q => MLR_SURVEYS.find( s => s.id === q.id ).first;
   const lines = all.some( Narrow );
   const list = all.filter( q => Array.isArray( kind ) ? kind.indexOf( q.id ) >= 0 : ((kind === "lines") ? lines && q.first : !Narrow( q )) );
   const files = [];
   let thrown = null;
   try
   {
      for ( let k = 0; k < list.length && out.note === ""; ++k )
      {
         const q = list[k];
         // (the red plate goes with the narrowband ones, never in their place)
         if ( s_MLRSurveysEmpty[q.file] === true || kind === "lines" && !Narrow( q ) && files.length === 0 )
            continue;
         if ( typeof progress === "function" )
            progress( k, list.length );
         let late = false;
         const r = MLRFetchPicture( q, ( bytes, seconds ) =>
         {
            // (a Cancel must not be thrown through PixInsight's transfer)
            try
            {
               MLRHeartbeat( "surveys" );
            }
            catch ( x )
            {
               thrown = x;
               return false;
            }
            late = bytes === 0 && seconds > MLR_SURVEYS_AUTO_WAIT;
            return !late;
         } );
         if ( thrown !== null )
            throw thrown;
         if ( r.file === null )
         {
            // one that does not come: neither will the next
            out.note = q.title + ": " + (late ? "nothing came for " + MLR_SURVEYS_AUTO_WAIT + " seconds. Try again later." : r.fault);
            break;
         }
         const got = MLRTakePicture( r.file );
         if ( got.fault !== "" )
         {
            s_MLRSurveysEmpty[q.file] = true;
            continue;
         }
         if ( got.own )
            out.windows.push( ...got.windows );
         out.ids.push( ...got.windows.map( w => w.mainView.id ) );
         out.surveys.push( ...got.windows.map( () => q.id ) );
         files.push( r.file );
      }
   }
   catch ( x )
   {
      MLRAutoSurveysClose( out );
      throw x;
   }
   if ( files.length > 0 )
      MLRPicturesTidy( files );
   else
      out.state = (out.note !== "") ? "fault" : "none";
   return out;
}

/*
 * Whether sky (MLROtherFilterSky()'s) rests on survey pictures alone, and
 * whether the pictures that nobody chose (D469: unasked, the open images too)
 * are a weak help: the stars still in them (R65: their sizes differ, and a
 * pattern that the image shows by itself was lost), or more than half of the
 * structure left. The image is then looked at as it is first.
 */
function MLRAutoSurveysAlone( sky )
{
   return sky !== null && sky.used.length > 0 && sky.used.every( q => q.survey === true );
}

function MLRAutoSurveysWeak( sky, unasked )
{
   return sky.used.length > 0 && (unasked === true || MLRAutoSurveysAlone( sky )) && (sky.stars.stars === "" || sky.left > MLR_SURVEYS_AUTO_LEFT);
}

function MLRAutoSurveysClose( a )
{
   for ( const w of a.windows )
      try
      {
         w.forceClose();
      }
      catch ( x )
      {
      }
   a.windows = [];
}

/*
 * What became of them, in words for the status line where nothing was found
 * and for the console ("" when they were not asked for, or there is nothing
 * to say). s: the session's surveys.
 */
function MLRAutoSurveysLine( s )
{
   if ( s === null || s === undefined )
      return "";
   switch ( s.state )
   {
   case "used":
      return (s.note !== "") ? "Not all survey pictures came. " + s.note : "";
   case "little":
      return "The survey pictures show little of what this image shows: they were not used.";
   case "without":
      return "Nothing was found with public survey pictures either.";
   case "none":
      return "No public survey has pictures of this place.";
   case "unsolved":
      return "This image is not plate solved" + ((s.note !== "") ? ", and solving a copy of it failed: " + s.note : "") +
             ". So no survey pictures were used. Solve it (Script > Astrometry > ImageSolver) and run the script again.";
   case "fault":
      return "No survey pictures: " + s.note;
   }
   return "";
}

#endif   // __MLRAutoSurveys_js

// ----------------------------------------------------------------------------
// EOF MLRAutoSurveys.js - Released 2027-01-01
// ----------------------------------------------------------------------------
