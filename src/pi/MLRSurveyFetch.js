// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSurveyFetch.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.38
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The survey pictures' download (D334; design 7.55, 7.57): the only code of
 * the tool that uses the network. Two things call it: the button of the
 * window in ui/MLRSurveysDialog.js, and a detection with the switch "Use
 * survey pictures automatically" on (D340, pi/MLRAutoSurveys.js). It gets
 * pictures (data, never code) with PixInsight's own NetworkTransfer, which
 * names itself as PixInsight and checks the server's certificate.
 *
 *    source = MLRSurveySource();          the address and the surveys' names
 *    MLRSurveySourceKeep( source );       <prefix>Surveys/Source in Settings
 *    r = MLRFetchPicture( q, heartbeat )  q: an entry of MLRSurveysFor()
 *       r = { file, kept, fault, stopped }: the picture's path, or null with
 *       the reason; kept: it was on this computer already
 *    windows = MLROpenPicture( file, hints )   opened, named for the file
 *    p = MLRTakePicture( file )           a kept picture as open windows
 *    MLRKeptPictures(), MLRClearPictures()   how many there are; all deleted (D363)
 *
 * The pictures are kept in "MicrolensReflectionRemoval/surveys" in the home
 * folder, MLR_SURVEY_KEEP_BYTES together at most, so that the next filter of
 * the field needs no new ones.
 */

#ifndef __MLRSurveyFetch_js
#define __MLRSurveyFetch_js

#include "MLRPersistence.js"
#include "../core/MLRSurveys.js"

/*
 * A folder named outright (the PixInsight tests), or null; and what makes the
 * transfer object (the tests' own), or null for PixInsight's.
 */
var MLR_SURVEY_FOLDER = null;
var MLR_SURVEY_TRANSFER = null;

var MLR_SURVEY_KEEP_BYTES = 500*1024*1024;
var MLR_SURVEY_MAX_BYTES = 128*1024*1024;    // more than any picture asked for
var MLR_SURVEY_CONNECT = 20;                 // s, to reach the server
var MLR_SURVEY_SILENT = 90;                  // s without a byte (the service needs some to cut a picture)

function MLRSurveySource()
{
   return MLRSurveySourceRead( MLRSettingsReadText( MLRPersistenceKey( "Surveys/Source" ) ) );
}

function MLRSurveySourceKeep( source )
{
   const key = MLRPersistenceKey( "Surveys/Source" );
   const text = MLRSurveySourceText( source );
   if ( text !== null )
      MLRSettingsWriteText( key, text );
   else
      Settings.remove( key );
}

/*
 * The folder of the pictures, with forward slashes: the one named by a test,
 * the home folder's under the shipped Settings prefix, else the system's
 * temporary folder.
 */
function MLRSurveyFolder()
{
   if ( MLR_SURVEY_FOLDER !== null )
      return MLR_SURVEY_FOLDER;
   const root = (MLR_PROFILE_SETTINGS_PREFIX === "MicrolensReflectionRemoval/") ? File.homeDirectory : File.systemTempDirectory;
   return root.replace( /\\/g, "/" ).replace( /\/+$/, "" ) + "/MicrolensReflectionRemoval/surveys";
}

/*
 * The first characters of a ByteArray, each byte as one.
 */
function MLRSurveyHead( bytes )
{
   let t = "";
   for ( let i = 0, n = Math.min( bytes.length, 600 ); i < n; ++i )
      t += String.fromCharCode( bytes[i] & 255 );
   return t;
}

/*
 * Gets one picture. heartbeat( bytes, seconds ) is called several times a
 * second; false from it stops the transfer. Never throws.
 */
function MLRFetchPicture( q, heartbeat )
{
   const folder = MLRSurveyFolder();
   const file = folder + "/" + q.file;
   const Fault = fault => ({ file: null, kept: false, fault, stopped: false });
   try
   {
      if ( File.exists( file ) )
         return { file, kept: true, fault: "", stopped: false };
      if ( !File.directoryExists( folder ) )
         File.createDirectory( folder, true );
   }
   catch ( x )
   {
      return Fault( "the folder " + folder + " cannot be written." );
   }
   const data = new ByteArray;
   const T = new ElapsedTime;
   let last = 0;
   let silent = 0;
   let stopped = false;
   let answer = null;
   try
   {
      const N = (MLR_SURVEY_TRANSFER !== null) ? MLR_SURVEY_TRANSFER() : new NetworkTransfer;
      N.setURL( q.url );
      N.setConnectionTimeout( MLR_SURVEY_CONNECT );
      N.onDownloadDataAvailable = chunk =>
      {
         data.add( chunk );
         last = T.value;
         return data.length <= MLR_SURVEY_MAX_BYTES;
      };
      N.onTransferProgress = () =>
      {
         if ( T.value - last > MLR_SURVEY_SILENT )
         {
            silent = MLR_SURVEY_SILENT;
            return false;
         }
         stopped = stopped || heartbeat( data.length, T.value ) === false;
         return !stopped;
      };
      const ok = N.download();
      answer = { code: N.responseCode, bytes: data.length, head: MLRSurveyHead( data ), silent,
                 error: ok ? "" : ((N.errorInformation.length > 0) ? N.errorInformation : "more came than a picture holds") };
      N.closeConnection();
   }
   catch ( x )
   {
      answer = { error: String( x ) };
   }
   if ( stopped )
      return { file: null, kept: false, fault: "stopped.", stopped: true };
   const fault = MLRPictureFault( answer );
   if ( fault !== "" )
      return Fault( fault );
   try
   {
      // (whole or not at all: a copy cut short must not be taken for one)
      File.writeFile( file + ".part", data );
      File.move( file + ".part", file );
   }
   catch ( x )
   {
      return Fault( "it could not be saved in " + folder + ": " + x );
   }
   return { file, kept: false, fault: "", stopped: false };
}

/*
 * Deletes the oldest pictures beyond MLR_SURVEY_KEEP_BYTES, but none of
 * files (paths, in use now).
 */
function MLRPicturesTidy( files )
{
   try
   {
      const names = files.map( v => File.extractName( v ) + File.extractExtension( v ) );
      for ( const name of MLRPicturesPrune( MLRKeptPictures(), names, MLR_SURVEY_KEEP_BYTES ) )
         File.remove( MLRSurveyFolder() + "/" + name );
   }
   catch ( x )
   {
   }
}

/*
 * The pictures of all fields kept on this computer: [ { name, size, time } ].
 */
function MLRKeptPictures()
{
   const list = [];
   try
   {
      const f = new FileFind;
      if ( f.begin( MLRSurveyFolder() + "/survey_*.fits" ) )
         do
            if ( f.isFile )
               list.push( { name: String( f.name ), size: f.size, time: Number( f.lastModified ) } );
         while ( f.next() );
      f.end();
   }
   catch ( x )
   {
   }
   return list;
}

/*
 * Whether a file is one of these pictures.
 */
function MLRIsKeptPictureFile( file )
{
   return String( file || "" ).replace( /\\/g, "/" ).toLowerCase().indexOf( MLRSurveyFolder().toLowerCase() + "/survey_" ) === 0;
}

/*
 * D363: closes the pictures that are open, but not the window keep, and
 * deletes all that are kept. Returns { ids (of the images closed), files,
 * bytes }.
 */
function MLRClearPictures( keep )
{
   const out = { ids: [], files: 0, bytes: 0 };
   for ( const w of ImageWindow.windows.filter( v => MLRIsKeptPictureFile( v.filePath ) && v.mainView.id !== keep.mainView.id ) )
   {
      const id = w.mainView.id;
      w.forceClose();
      out.ids.push( id );
   }
   for ( const q of MLRKeptPictures() )
      try
      {
         File.remove( MLRSurveyFolder() + "/" + q.name );
         ++out.files;
         out.bytes += q.size;
      }
      catch ( x )
      {
      }
   return out;
}

/*
 * How a survey's file is read: its samples (59 to 141650, say) brought to
 * [0,1], and what has no value set to 0, without PixInsight's question about
 * either for every file.
 */
var MLR_SURVEY_HINTS = "rescale-out-of-range fix-non-finite";

/*
 * Whether an image opened with these hints shows anything: outside a survey
 * the service sends a picture whose samples have no value.
 */
function MLRPictureHolds( image )
{
   return image.maximum() > image.minimum();
}

/*
 * Opens a picture's file in PixInsight, not shown yet, and returns its
 * windows. A FITS file's window is only "Image13": it takes the file's name.
 */
function MLROpenPicture( file, hints )
{
   const out = [];
   for ( const w of ((hints !== undefined) ? ImageWindow.open( file, "", hints ) : ImageWindow.open( file )) )
   {
      if ( /^Image[0-9]+$/.test( w.mainView.id ) )
      {
         const id = MLRPictureName( File.extractName( file ) );
         const taken = ImageWindow.windows.map( v => v.mainView.id );
         let k = 1;
         while ( taken.indexOf( (k > 1) ? id + k : id ) >= 0 )
            ++k;
         w.mainView.id = (k > 1) ? id + k : id;
      }
      out.push( w );
   }
   return out;
}

/*
 * A kept picture as windows: { windows (not shown), own (opened here; false
 * for an image that was open from this file already), fault (why it cannot be
 * used, or "") }. One that holds nothing is deleted again.
 */
function MLRTakePicture( file )
{
   const open = ImageWindow.windowByFilePath( file );
   if ( !open.isNull )
      return { windows: [ open ], own: false, fault: "" };
   let windows = [];
   try
   {
      windows = MLROpenPicture( file, MLR_SURVEY_HINTS );
   }
   catch ( x )
   {
   }
   // outside a survey the service sends a picture without a value
   const fault = (windows.length === 0) ? "PixInsight cannot open what came." :
                 (windows.every( w => MLRPictureHolds( w.mainView.image ) ) ? "" : "this survey has nothing at this place.");
   if ( fault !== "" )
   {
      for ( const w of windows )
         w.forceClose();
      try
      {
         File.remove( file );
      }
      catch ( x )
      {
      }
      windows = [];
   }
   return { windows, own: fault === "", fault };
}

#endif   // __MLRSurveyFetch_js

// ----------------------------------------------------------------------------
// EOF MLRSurveyFetch.js - Released 2026-12-31
// ----------------------------------------------------------------------------
