// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSolve.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.42
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The place on the sky of an image that is not plate solved (D461; design
 * 7.104): PixInsight's own solver, the library of its ImageSolver script, runs
 * on a hidden copy, with its default settings and not with those its user
 * keeps for it. The image itself is not changed. Only its solution is kept, in
 * a hidden window of the image's size, until the script ends.
 *
 *    w = MLRSolutionWindow( view )
 *             the window whose astrometric solution is view's: its own, the
 *             hidden one, or its own without a solution
 *    r = MLRSolveView( view, again )
 *             { ok, made (solved here), reason (why not, in words), seconds }.
 *             A view that could not be solved is not tried twice, unless
 *             again is true. Never throws
 *    MLRIsSolutionWindow( window )
 *             whether window is one of the hidden ones (no image of the user's)
 *    MLRSolutionsForget()
 *             closes them
 *
 * The solver takes the reference stars from the Gaia databases that
 * PixInsight's Gaia process knows, and where there are none from VizieR
 * (CDS, Strasbourg), which is then told the image's place on the sky.
 *
 * The library is included by the script that solves, before this file, and not
 * here: it asks that script for the macros SETTINGS_MODULE and TITLE, and the
 * other two scripts, which read this file too, never solve and would not start
 * with it (MicrolensReflectionRemoval.js alone has it).
 */

#ifndef __MLRSolve_js
#define __MLRSolve_js

#include "MLRImageAccess.js"

/*
 * What is known of the views, by the id of their main view: { width, height,
 * window (hidden, or null), reason }.
 */
var s_MLRSolutions = {};

function MLRSolutionKnown( view )
{
   const s = s_MLRSolutions[view.window.mainView.id];
   return (s !== undefined && s.width === view.window.mainView.image.width && s.height === view.window.mainView.image.height) ? s : null;
}

function MLRSolutionWindow( view )
{
   const own = view.window;
   if ( own.hasAstrometricSolution )
      return own;
   const s = MLRSolutionKnown( view );
   return (s !== null && s.window !== null && !s.window.isNull) ? s.window : own;
}

/*
 * The solver's message in our words: what its user can do about it.
 */
function MLRSolveReason( text )
{
   const t = String( text ).replace( /\s+/g, " " ).trim();
   if ( /initial center coordinates|image scale/i.test( t ) )
      return "its header does not say where the telescope pointed, or at what scale";
   if ( /vizier|download|server|network|connection|HTTP/i.test( t ) )
      return "the reference stars could not be downloaded, and PixInsight has no Gaia database on this computer";
   if ( /stars/i.test( t ) || /align|match/i.test( t ) )
      return "its stars could not be matched with the catalog";
   return t.replace( /[.\s]+$/, "" );
}

function MLRSolveView( view, again )
{
   const T = new ElapsedTime;
   const main = view.window.mainView;
   if ( MLRSolutionWindow( view ).hasAstrometricSolution )
      return { ok: true, made: false, reason: "", seconds: 0 };
   const known = MLRSolutionKnown( view );
   if ( known !== null && again !== true )
      return { ok: false, made: false, reason: known.reason, seconds: 0 };
   const s = { width: main.image.width, height: main.image.height, window: null, reason: "" };
   let copy = null;
   let kept = null;
   try
   {
      copy = MLRNewOutputWindow( s.width, s.height, main.image.numberOfChannels >= 3 ? 3 : 1, "mlr_solve", 32, true );
      const channels = MLRReadChannels( main.image ).slice( 0, copy.mainView.image.numberOfChannels );
      MLRWriteStrips( copy.mainView, UndoFlag_NoSwapFile,
                      ( y0, rows ) => channels.map( X => X.subarray( y0*s.width, (y0 + rows)*s.width ) ) );
      MLRCopyMetadata( main, copy.mainView );
      const solver = new ImageSolver;
      solver.useDefaultSettings = true;
      solver.noHistoryState = true;
      solver.interactive = false;
      solver.initialize( copy, false );
      solver.solveImage( copy );
      if ( !copy.hasAstrometricSolution )
         throw new Error( "the stars gave no solution" );
      // the solution alone: a byte for a pixel
      kept = MLRNewOutputWindow( s.width, s.height, 1, "mlr_solution", 8, false );
      kept.copyAstrometricSolution( copy );
      if ( !kept.hasAstrometricSolution )
         throw new Error( "the solution could not be kept" );
      s.window = kept;
   }
   catch ( x )
   {
      s.reason = MLRSolveReason( (x !== null && x !== undefined && x.message) ? x.message : x );
      if ( kept !== null )
         kept.forceClose();
   }
   finally
   {
      if ( copy !== null )
         copy.forceClose();
   }
   s_MLRSolutions[main.id] = s;
   return { ok: s.window !== null, made: s.window !== null, reason: s.reason, seconds: T.value };
}

function MLRIsSolutionWindow( window )
{
   return Object.values( s_MLRSolutions ).some( s => s.window !== null && !s.window.isNull && s.window.mainView.id === window.mainView.id );
}

function MLRSolutionsForget()
{
   for ( const s of Object.values( s_MLRSolutions ) )
      try
      {
         if ( s.window !== null && !s.window.isNull )
            s.window.forceClose();
      }
      catch ( x )
      {
      }
   s_MLRSolutions = {};
}

#endif   // __MLRSolve_js

// ----------------------------------------------------------------------------
// EOF MLRSolve.js - Released 2026-12-31
// ----------------------------------------------------------------------------
