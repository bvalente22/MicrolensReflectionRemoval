// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFindOriginal.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.23
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D394 (design 7.86): an open image that was corrected by this tool already,
 * and the search for the image it was made from. Nothing is changed and
 * nothing is kept: a file's name is only shown.
 *
 *    MLRCorrectedBefore( view )     { version }, or null for an image that is
 *                                   not corrected (nor is a mask)
 *    MLRFindOriginal( view )        the record of core/MLROriginal.js with
 *                                   where ("open", "session" or "folder"), or
 *                                   null
 *    MLROpenOriginal( found )       its main view, opened and shown, or null
 */

#ifndef __MLRFindOriginal_js
#define __MLRFindOriginal_js

#include "MLRImageAccess.js"
#include "MLRPersistence.js"
#include "MLRSurveyFetch.js"
#include "../core/MLROriginal.js"
#include "../core/MLRSetUp.js"

#define MLR_ORIGINAL_SECONDS   3      // the time to look through the files of a folder

function MLRCorrectedBefore( view )
{
   try
   {
      const v = view.isPreview ? view.window.mainView : view;
      if ( !v.hasProperty( "MLR:Version" ) || v.hasProperty( "MLR:MaskMode" ) || !v.hasProperty( "MLR:Sources" ) ||
           !MLRCorrectedSomething( JSON.parse( String( v.propertyValue( "MLR:Sources" ) ) ) ) )
         return null;
      return { version: String( v.propertyValue( "MLR:Version" ) ) };
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * What the details, the report and a run without a window say of it.
 */
function MLRCorrectedNote( before )
{
   return "This image was already corrected by this tool (version " + before.version + "). What is measured on it is what the " +
          "first correction left: start from the image as it was before.";
}

function MLROriginalOfView( view )
{
   const w = view.window;
   return { id: view.id, file: String( w.filePath || "" ), width: view.image.width, height: view.image.height,
            channels: view.image.numberOfChannels, keywords: MLRViewKeywords( view ), corrected: view.hasProperty( "MLR:Version" ),
            steps: MLRViewHistory( view ).length, time: 0 };
}

/*
 * The record of a file from its header alone, or null when it cannot be read.
 */
function MLROriginalOfFile( path )
{
   let f = null;
   try
   {
      const format = new FileFormat( File.extractExtension( path ).toLowerCase(), true/*toRead*/, false/*toWrite*/ );
      if ( format.isNull )
         return null;
      f = new FileFormatInstance( format );
      const d = f.isNull ? null : f.open( path, "verbosity 0 non-interactive" );
      if ( d === null || d === undefined || d.length < 1 )
         return null;
      // (of a WBPP master with its rejection maps, the first image)
      f.selectedImageIndex = 0;
      return { id: File.extractName( path ), file: path, width: d[0].width, height: d[0].height, channels: d[0].numberOfChannels,
               keywords: Array.from( f.keywords ).map( k => ( { name: k.name, value: k.value } ) ),
               corrected: Array.from( f.imageProperties ).some( p => (Array.isArray( p ) ? p[0] : p.id) === "MLR:Version" ),
               steps: 0, time: Number( (new FileInfo( path )).lastModified ) };
   }
   catch ( x )
   {
      return null;
   }
   finally
   {
      if ( f !== null && f.isOpen )
         f.close();
   }
}

/*
 * The image files of a folder, those named like corrected first.
 */
function MLROriginalFiles( folder, corrected )
{
   const list = [];
   for ( const type of [ "xisf", "fits", "fit" ] )
      for ( const path of File.searchDirectory( folder + "/*." + type, false ) )
         list.push( String( path ) );
   const Near = path => MLROriginalSameName( corrected, { id: "", file: path } ) ? 0 : 1;
   return list.sort( ( a, b ) => (Near( a ) - Near( b )) || ((a < b) ? -1 : 1) );
}

/*
 * The open images first, then the files of the last session, then those beside
 * the corrected image's file. An image that was corrected in place still has
 * the original in its own file, as long as it was not saved.
 */
function MLRFindOriginal( view )
{
   const v = view.isPreview ? view.window.mainView : view;
   const own = MLROriginalOfView( v );
   const open = ImageWindow.windows.filter( w => !w.isNull && w.mainView.id !== v.id );
   const shown = MLROriginalOf( own, open.map( w => MLROriginalOfView( w.mainView ) ) );
   if ( shown !== null )
      return Object.assign( shown, { where: "open" } );
   const T = new ElapsedTime;
   const last = MLRPersistenceLoadSetUp();
   const seen = [];
   const Of = paths =>
   {
      const list = [];
      for ( const path of paths )
         if ( path !== "" && !seen.some( p => MLRSetUpSameFile( p, path ) ) && T.value < MLR_ORIGINAL_SECONDS )
         {
            seen.push( path );
            const q = File.exists( path ) ? MLROriginalOfFile( path ) : null;
            if ( q !== null )
               list.push( q );
         }
      return MLROriginalOf( own, list );
   };
   const kept = (last === null) ? null : Of( [ last.image.file ].concat( last.others.map( e => e.file ) ) );
   if ( kept !== null )
      return Object.assign( kept, { where: "session" } );
   const beside = (own.file === "") ? null : Of( MLROriginalFiles( File.extractDrive( own.file ) + File.extractDirectory( own.file ), own ) );
   return (beside === null) ? null : Object.assign( beside, { where: "folder" } );
}

function MLROpenOriginal( found )
{
   let w = (found.where === "open") ? ImageWindow.windowById( found.id ) : null;
   if ( w === null )
      try
      {
         const windows = MLROpenPicture( found.file );
         for ( const other of windows.slice( 1 ) )
            other.forceClose();
         w = (windows.length > 0) ? windows[0] : null;
      }
      catch ( x )
      {
         console.warningln( "MLR: ! " + File.extractName( found.file ) + " could not be opened: " + x );
      }
   if ( w === null || w.isNull )
      return null;
   w.show();
   w.bringToFront();
   return w.mainView;
}

#endif   // __MLRFindOriginal_js

// ----------------------------------------------------------------------------
// EOF MLRFindOriginal.js - Released 2026-12-29
// ----------------------------------------------------------------------------
