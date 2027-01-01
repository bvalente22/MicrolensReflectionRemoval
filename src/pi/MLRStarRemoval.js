// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRStarRemoval.js - Released 2027-01-01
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
 * The stars taken out of a copy of the image by a star removal process that
 * is installed in PixInsight (design section 7.44, D303), for the preview's
 * Starless view only: the copy is a hidden window, read back and closed, and
 * neither the image nor the correction ever sees it.
 *
 *    MLRStarTools()                          the names of those installed
 *    r = MLRRemoveStars( channels, width, height, name, options )
 *                                            { ok, planes, seconds, reason }
 *    MLRStarModel( name )                    the model file to give a process
 *    MLRWithStarModel( name, ask, run )      run( model file ) with the model that
 *                                            a process of some kinds needs
 *    MLRStarToolsSaid()                      the names, each with its model's
 *    MLRStarsKey( channels )                 a short text of the pixels, to
 *                                            tell whether the image changed
 *
 * Each process is asked for the starless image alone: no star image, and
 * StarXTerminator not to take reflections or the glow around stars out
 * (options some of its models have), for those are what is looked at.
 */

#ifndef __MLRStarRemoval_js
#define __MLRStarRemoval_js

#include <pjsr/UndoFlag.jsh>
#include "MLRImageAccess.js"
#include "MLRPersistence.js"

/*
 * Sets the parameters of a process that this version of it has.
 */
function MLRStarToolSet( P, values )
{
   for ( const key in values )
      if ( key in P )
         P[key] = values[key];
   return P;
}

/*
 * The processes known, in the order they are offered. here(): installed;
 * make( options ): an instance set up for a linear or a stretched image.
 * model: the process needs a model file that its user keeps.
 */
var MLR_STAR_TOOLS = [
   { name: "StarXTerminator", model: false,
     here: () => typeof StarXTerminator !== "undefined",
     make: () => MLRStarToolSet( new StarXTerminator, { remove_stars: true, remove_spikes: false, remove_aureoles: false,
                                                        remove_reflections: false, stars: false, output_stars: false,
                                                        unscreen: false, unscreen_stars: false, overlap: 0.2 } ) },
   { name: "StarNet2", model: false,
     here: () => typeof StarNet2 !== "undefined",
     make: o => MLRStarToolSet( new StarNet2, { mask: false, unscreen: false, linear: o.linear === true, upsample: false } ) },
   { name: "MLStarExtraction", model: true,
     here: () => typeof MLStarExtraction !== "undefined",
     make: o => MLRStarToolSet( new MLStarExtraction, Object.assign( { stars: false },
                                                                     (o.model !== "") ? { modelPath: o.model } : {} ) ) }
];

/*
 * D474 (the owner, 2027-01-01; design 15.1): what a window's list of these
 * tools says about one that is not in it. PixInsight offers only the processes
 * of the modules that it has installed, which an update may leave out.
 */
var MLR_STAR_TOOLS_INSTALL_TIP = "install its module again (Process > Modules > Install Modules) and restart PixInsight.";
var MLR_STAR_TOOLS_MISSING_TIP = "StarXTerminator, StarNet2 and MLStarExtraction are offered when they are installed in PixInsight. When one that you have " +
   "is missing here, " + MLR_STAR_TOOLS_INSTALL_TIP;

function MLRStarTool( name )
{
   return MLR_STAR_TOOLS.find( t => t.name === name ) || null;
}

function MLRStarTools()
{
   return MLR_STAR_TOOLS.filter( t =>
   {
      try
      {
         return t.here();
      }
      catch ( x )
      {
         return false;
      }
   } ).map( t => t.name );
}

/*
 * D391, D439: all that a tool is set to, with its process's version, as the
 * process itself writes it: with another setting it is another text. (A maker
 * may leave the version as it is in an update: what was kept is then used until
 * it is MLR_CELLS_KEEP_DAYS old. The files of PixInsight's installation
 * are its own, and are not looked at.) "" when it cannot be said.
 */
function MLRStarToolText( name, options )
{
   try
   {
      return MLRStarTool( name ).make( Object.assign( { linear: true, model: "" }, options || {} ) ).toSource( "XPSM 1.0" );
   }
   catch ( x )
   {
      return "";
   }
}

/*
 * A short text of an image's pixels (a fixed choice of them).
 */
function MLRStarsKey( channels )
{
   return channels.map( X =>
   {
      const step = Math.max( 1, Math.floor( X.length/20011 ) );
      let s = 0;
      for ( let q = 0; q < X.length; q += step )
         s = (s*31 + Math.round( X[q]*1e9 ))%9007199254740881;
      return X.length + ":" + s;
   } ).join( "|" );
}

/*
 * Runs a star removal process on a hidden copy of an image given as whole
 * channels (three or more: the first three, as RGB). options: { linear,
 * model (the model file of a process that needs one, or "") }. Never throws:
 * without a result ok is false and reason says why, and the process's own
 * messages are on the console.
 */
function MLRRemoveStars( channels, width, height, name, options )
{
   const o = Object.assign( { linear: true, model: "" }, options || {} );
   const T = new ElapsedTime;
   // a process may say why in several lines: one, without its full stop
   const Failed = reason => ( { ok: false, planes: null, seconds: T.value,
                                reason: reason.replace( /\s*\n\s*/g, " " ).replace( /[.\s]+$/, "" ) } );
   const tool = MLRStarTool( name );
   if ( tool === null )
      return Failed( name + " is not installed" );
   const from = (channels.length >= 3) ? channels.slice( 0, 3 ) : channels.slice( 0, 1 );
   let w = null;
   try
   {
      w = MLRNewOutputWindow( width, height, from.length, "mlr_starless", 32, true );
      MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile,
                      ( y0, rows ) => from.map( X => X.subarray( y0*width, (y0 + rows)*width ) ) );
      if ( tool.make( o ).executeOn( w.mainView, false ) !== true )
         return Failed( name + " did not finish" );
      const image = w.mainView.image;
      if ( image.width !== width || image.height !== height || image.numberOfChannels < from.length )
         return Failed( name + " gave an image of another size" );
      const planes = MLRReadChannels( image ).slice( 0, from.length );
      if ( MLRStarsKey( planes ) === MLRStarsKey( from ) )
         return Failed( name + " changed nothing" );
      // a second channel or an alpha channel keeps its stars
      for ( let c = planes.length; c < channels.length; ++c )
         planes.push( channels[c] );
      return { ok: true, planes, seconds: T.value, reason: "" };
   }
   catch ( x )
   {
      return Failed( name + " did not run: " + String( (x !== null && x !== undefined && x.message) ? x.message : x ) );
   }
   finally
   {
      if ( w !== null )
         w.forceClose();
   }
}

/*
 * D473 (design 7.115): the model file that PixInsight has set a process to (its
 * user's default for it), or "".
 */
function MLRStarModelOwn( name )
{
   const tool = MLRStarTool( name );
   if ( tool === null || !tool.model )
      return "";
   try
   {
      const path = tool.make( { linear: true, model: "" } ).modelPath;
      return (typeof path === "string" && path.length > 0 && File.exists( path )) ? path : "";
   }
   catch ( x )
   {
      return "";
   }
}

/*
 * The model file kept here for the tools that need one, or "".
 */
function MLRStarModelKept()
{
   const kept = MLRSettingsReadText( MLRPersistenceKey( "Stars/Model" ) );
   return (kept !== null && kept.length > 0 && File.exists( kept )) ? kept : "";
}

/*
 * D473: the model file to give a process: "" (it keeps its own) where PixInsight
 * has set it to one, for that is the one its user works with now; the one kept
 * here may be years old, and is for a process without any.
 */
function MLRStarModel( name )
{
   const tool = MLRStarTool( name );
   return (tool === null || !tool.model || MLRStarModelOwn( name ) !== "") ? "" : MLRStarModelKept();
}

/*
 * The names of the tools installed, each with the name of the model file that
 * it runs with (no folder), for the run log and the problem report.
 */
function MLRStarToolsSaid()
{
   return MLRStarTools().map( name =>
   {
      const path = MLRStarModelOwn( name ) || ((MLRStarTool( name ).model) ? MLRStarModelKept() : "");
      return (path !== "") ? name + " (" + File.extractName( path ) + ")" : name;
   } );
}

/*
 * Returns run( model )'s result ({ ok, ... }), with the model file of
 * MLRStarModel() for the tools that need one ("": none). When such a tool did
 * not run and ask is true, its user is asked for the file, and one that works is
 * kept.
 */
function MLRWithStarModel( name, ask, run )
{
   let r = run( MLRStarModel( name ) );
   if ( !r.ok && ask && MLRStarTool( name ).model && !CoreApplication.automationMode )
   {
      const d = new OpenFileDialog;
      d.caption = "Choose the model file of " + name;
      d.filters = [ [ "Machine learning models", "*.xmlm" ], [ "All files", "*" ] ];
      if ( d.execute() )
      {
         r = run( d.filePath );
         if ( r.ok )
            MLRSettingsWriteText( MLRPersistenceKey( "Stars/Model" ), d.filePath );
      }
   }
   return r;
}

#endif   // __MLRStarRemoval_js

// ----------------------------------------------------------------------------
// EOF MLRStarRemoval.js - Released 2027-01-01
// ----------------------------------------------------------------------------
