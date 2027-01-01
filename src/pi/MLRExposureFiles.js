// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRExposureFiles.js - Released 2026-12-31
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
 * The exposures of the image on this computer (D431, design 7.92): WBPP's log
 * names the calibrated file of each and how it was laid on the image. They are
 * read, never changed or copied, only when Find stacked reflections is pressed.
 *
 *    MLRExposureFiles( list, roots )       those that are there
 *    MLRReadExposures( files, ... )        their pixels on the maps' cells
 *    MLRExposuresOfView( session, ... )    MLRFindExposures() on them
 *
 * What comes out (the differences on the maps' cells: a few megabytes, without
 * a name or a path) is kept in the cells folder (MLRCellStore.js), so that the
 * files are read once. The paths are in the session's memory only (D103).
 */

#ifndef __MLRExposureFiles_js
#define __MLRExposureFiles_js

#include "MLRCellStore.js"
#include "../core/MLRExposures.js"

/*
 * The cells of all the exposures together take at most so many bytes; of more,
 * every second (third ...) exposure is read.
 */
var MLR_EXPOSURES_BYTES = 900*1024*1024;

/*
 * Where a file of the log is now: where it was, or in the same place of the
 * session's folder when that was moved (roots: the folders above the log's and
 * above the image's); "" when it is not there.
 */
function MLRExposureFile( path, roots )
{
   if ( File.exists( path ) )
      return path;
   const p = path.replace( /\\/g, "/" );
   const at = Math.max( p.lastIndexOf( "/calibrated/" ), p.lastIndexOf( "/debayered/" ), p.lastIndexOf( "/registered/" ) );
   if ( at >= 0 )
      for ( const root of roots )
         if ( root !== "" && File.exists( root + p.slice( at ) ) )
            return root + p.slice( at );
   return "";
}

/*
 * The folder above the one a file lies in, or "".
 */
function MLRExposuresRoot( file )
{
   const p = String( file || "" ).replace( /\\/g, "/" ).split( "/" );
   return (p.length > 2) ? p.slice( 0, -2 ).join( "/" ) : "";
}

/*
 * The files of the exposures list (MLRWBPPLogExposures()) that are there: [ {
 * file, matrix (null: a registered one), weight, turn, rotation } ]; the calibrated one
 * when both are.
 */
function MLRExposureFiles( list, roots )
{
   const out = [];
   for ( const e of list )
   {
      const calibrated = MLRExposureFile( e.calibrated, roots );
      const file = (calibrated !== "") ? calibrated : MLRExposureFile( e.registered, roots );
      if ( file !== "" )
         out.push( { file, matrix: (calibrated !== "") ? e.matrix : null, weight: e.weight, turn: e.turn, rotation: e.rotation } );
   }
   return out;
}

/*
 * D431: what the session keeps of a log read from path (MLRReadWBPPLog()'s
 * result r) for the view: { list, roots, there (its exposures are on this
 * computer, by some of them) }, or null.
 */
function MLRExposuresKnown( r, path, view )
{
   if ( !r.ok || r.exposures === undefined || r.exposures.length < MLR_EXPOSURES_OPTIONS.least )
      return null;
   let image = "";
   try
   {
      image = String( view.window.filePath || "" );
   }
   catch ( x )
   {
   }
   const roots = [ MLRExposuresRoot( path ), MLRExposuresRoot( image ) ];
   const some = r.exposures.filter( ( e, k ) => k % Math.ceil( r.exposures.length/10 ) === 0 );
   return { list: r.exposures, roots, there: MLRExposureFiles( some, roots ).length === some.length };
}

/*
 * One exposure's channel as { data, width, height, time (ms, 0: not said) }, or
 * null when it cannot be read or has not that channel (color: the image is a
 * colour one; a frame that is not debayered yet is none).
 */
function MLRReadExposure( file, channel, color )
{
   let f = null;
   let image = null;
   try
   {
      const format = new FileFormat( File.extractExtension( file ).toLowerCase(), true/*toRead*/, false/*toWrite*/ );
      f = format.isNull ? null : new FileFormatInstance( format );
      const d = (f === null || f.isNull) ? null : f.open( file, "verbosity 0 non-interactive" );
      if ( d === null || d === undefined || d.length < 1 || (color && d[0].numberOfChannels < 3) || (!color && d[0].numberOfChannels !== 1) )
         return null;
      let time = 0;
      for ( const k of f.keywords )
         if ( String( k.name ).trim().toUpperCase() === "DATE-OBS" )
         {
            const t = Date.parse( String( k.strippedValue ).replace( /(\.\d{3})\d+/, "$1" ).replace( /Z?$/, "Z" ) );
            if ( isFinite( t ) )
               time = t;
         }
      image = new Image( 1, 1, 1, ColorSpace.Gray, 32, PixelSampleType.Float );
      if ( !f.readImage( image ) )
         return null;
      return { data: image.toFloat32Array( 0, 0, image.width, image.height, channel ), width: image.width, height: image.height, time };
   }
   catch ( x )
   {
      if ( MLRIsCancel( x ) )
         throw x;
      return null;
   }
   finally
   {
      if ( image !== null )
         image.free();
      if ( f !== null && f.isOpen )
         f.close();
   }
}

/*
 * The exposures of files on the cells of an image of width x height (factor
 * pixels each), for MLRFindExposures().
 */
function MLRReadExposures( files, width, height, factor, channel, color )
{
   const bytes = 4*MLRReducedSize( width, factor )*MLRReducedSize( height, factor );
   const every = Math.max( 1, Math.ceil( files.length*bytes/MLR_EXPOSURES_BYTES ) );
   const list = files.filter( ( e, k ) => k % every === 0 );
   const out = [];
   list.forEach( ( e, k ) =>
   {
      const label = "Reading exposure " + (k + 1) + " of " + list.length;
      MLRHeartbeat( label );
      const r = MLRReadExposure( e.file, channel, color );
      MLRHeartbeat( label );
      // (a registered one lies as the image does, or it is another's)
      if ( r !== null && (e.matrix !== null || (r.width === width && r.height === height)) )
         out.push( { cells: MLRExposureSplat( r.data, r.width, r.height, e.matrix, width, height, factor ), turn: e.turn, rotation: e.rotation, weight: e.weight, time: r.time } );
   } );
   return out;
}

/*
 * MLRFindExposures() for the pattern key of a session under adjust, from the
 * store when these files gave it before; null when the session has no log with
 * exposures or too few of them are on this computer.
 */
function MLRExposuresOfView( session, adjust, key, ref )
{
   const known = session.options.exposures;
   if ( known === null || known === undefined || known.list.length < MLR_EXPOSURES_OPTIONS.least )
      return null;
   MLRHeartbeat( "Looking for the exposures" );
   const files = MLRExposureFiles( known.list, known.roots );
   if ( files.length < Math.max( MLR_EXPOSURES_OPTIONS.least, 0.8*known.list.length ) )
      return null;
   const maps = session.result.located.maps;
   const image = session.view.image;
   const pattern = MLRStackPatterns( session.result, adjust ).find( p => p.key === key );
   if ( pattern === undefined )
      return null;
   const master = MLRBuildMaps( [ session.channels[ref] ], image.width, image.height, maps.factor, { meanOnly: true } ).mean[0];
   const L = pattern.lattice;
   const name = MLRCellsName( [ "exposures 2 " + JSON.stringify( [ ref, Math.round( L.discRadius/10 ), Math.round( L.K/50 ), L.epsilon > 0, maps.factor ] ),
                                JSON.stringify( files.map( e => { const i = new FileInfo( e.file ); return [ File.extractName( e.file ), i.size, Number( i.lastModified ), e.weight, e.matrix ]; } ) ),
                                Float32Array.from( master ) ] );
   const stored = MLRCellsRead( name );
   if ( stored !== null )
      return Object.assign( {}, stored.note, { error: Number( stored.note.error ), usable: Uint8Array.from( stored.arrays[0] ), stored: true,
                                               planes: stored.note.shares.map( ( shares, k ) => ( { shares, data: Float64Array.from( stored.arrays[k + 1] ) } ) ) } );
   const exposures = MLRReadExposures( files, image.width, image.height, maps.factor, ref, image.isColor );
   const found = MLRFindExposures( maps, session.result, adjust, key, exposures, master, { ref } );
   if ( found.found )
      MLRCellsWrite( name, { found: true, reason: "", places: found.places, parts: found.parts, groups: found.groups, used: found.used, refused: found.refused, error: found.error,
                             together: found.together, shares: found.planes.map( p => p.shares ) },
                     [ Float32Array.from( found.usable ) ].concat( found.planes.map( p => Float32Array.from( p.data ) ) ) );
   return found;
}

#endif   // __MLRExposureFiles_js

// ----------------------------------------------------------------------------
// EOF MLRExposureFiles.js - Released 2026-12-31
// ----------------------------------------------------------------------------
