// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRReportFile.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * "Report a problem" (design 7.101; D447 to D452): the file on the user's
 * computer. MLRReportMake() gathers this session's log, the last sessions'
 * logs, a picture of the window and, when asked for, the reduced image,
 * and writes them as one zip on the desktop. Nothing is sent: the user
 * attaches the file to an issue on GitHub. What it holds is core/MLRReport.js's.
 *
 * MLRShowFile() and MLROpenAddress() start the system's file browser and web
 * browser (explorer.exe, open or xdg-open), and nothing else.
 */

#ifndef __MLRReportFile_js
#define __MLRReportFile_js

#include "MLRImageAccess.js"
#include "MLRRunLog.js"
#include "../core/MLRMaps.js"
#include "../core/MLRReport.js"

#define MLR_REPORT_OTHERS_MOST    3     // earlier sessions' logs in a report
#define MLR_REPORT_OTHERS_LATEST  2     // the newest ones, whatever they are ...
#define MLR_REPORT_OTHERS_LOOK    10    // ... and those without an end among so many
#define MLR_REPORT_JPEG_QUALITY   92
#define MLR_REPORT_SPARE          200000   // bytes kept free for the summary and the zip's own
#define MLR_REPORT_ROWS           64    // rows of an image read at a time

/*
 * Where problems are told (the owner, 2026-12-30): the repository's issues.
 */
var MLR_REPORT_ADDRESS = "https://github.com/bvalente22/MicrolensReflectionRemoval/issues/new/choose";

/*
 * A folder named outright for the report (the PixInsight tests), or null: the
 * desktop.
 */
var MLR_REPORT_FOLDER = null;

/*
 * The user's desktop (moved into OneDrive on many computers), else the home
 * folder, with forward slashes.
 */
function MLRReportFolder()
{
   if ( typeof MLR_REPORT_FOLDER === "string" && MLR_REPORT_FOLDER.length > 0 )
      return MLR_REPORT_FOLDER;
   const homes = [];
   try
   {
      for ( const name of [ "OneDrive", "OneDriveConsumer" ] )
         homes.push( String( System.getEnvironmentVariable( name ) || "" ) );
   }
   catch ( x )
   {
   }
   homes.push( File.homeDirectory );
   for ( const h of homes )
   {
      const d = h.replace( /\\/g, "/" ).replace( /\/+$/, "" ) + "/Desktop";
      if ( h.length > 0 && File.directoryExists( d ) )
         return d;
   }
   return File.homeDirectory.replace( /\\/g, "/" ).replace( /\/+$/, "" );
}

/*
 * What takes the folders, the account's and the computer's name out of a text.
 */
function MLRReportCleanerHere()
{
   const names = {};
   try
   {
      names.user = String( File.userName );
      names.computer = String( System.hostName );
   }
   catch ( x )
   {
   }
   return MLRReportCleaner( names );
}

/*
 * The earlier sessions' logs that go along: the newest ones, and newer than
 * them or not, those that have no end (PixInsight ended in them). path: this
 * session's own file. [ { name, records, bad } ], newest first.
 */
function MLRReportOtherLogs( folder, path, clean )
{
   const out = [];
   if ( folder === null )
      return out;
   const names = MLRRunLogList( folder ).map( f => f.name ).filter( n => folder + "/" + n !== path ).sort().reverse();
   for ( let i = 0; i < Math.min( names.length, MLR_REPORT_OTHERS_LOOK ) && out.length < MLR_REPORT_OTHERS_MOST; ++i )
   {
      let log = null;
      try
      {
         log = MLRReportReadLog( File.readTextFile( folder + "/" + names[i] ), clean );
      }
      catch ( x )
      {
         continue;
      }
      if ( i < MLR_REPORT_OTHERS_LATEST || MLRReportUnfinished( log.records ).length > 0 )
         out.push( { name: names[i], records: log.records, bad: log.bad } );
   }
   return out;
}

/*
 * What the detection reads of an image, as one file (MLRReportCopy()). view:
 * its header; channels: its whole channels where they are in hand (the image
 * before a correction that was written into it), else they are read from the
 * view; most: bytes. { bytes, cell }.
 */
function MLRReportImage( view, channels, clean, most )
{
   const image = view.image;
   const width = image.width;
   const height = image.height;
   const n = Math.min( 3, (channels !== null) ? channels.length : image.numberOfNominalChannels );
   const cell = MLRReportCell( width, height, n, most );
   const builder = new MLRMapBuilder( width, height, n, cell );
   const Read = ( c, x0, y0, x1, y1 ) =>
   {
      if ( channels === null )
         return image.toFloat32Array( x0, y0, x1, y1, c );
      if ( x1 - x0 === width )
         return channels[c].subarray( y0*width, y1*width );
      const out = new Float32Array( (x1 - x0)*(y1 - y0) );
      for ( let y = y0; y < y1; ++y )
         out.set( channels[c].subarray( y*width + x0, y*width + x1 ), (y - y0)*(x1 - x0) );
      return out;
   };
   const maxima = [];
   for ( let c = 0; c < n; ++c )
   {
      let most = 0;
      for ( let y = 0; y < height; y += MLR_REPORT_ROWS )
      {
         const rows = Math.min( MLR_REPORT_ROWS, height - y );
         const a = Read( c, 0, y, width, y + rows );
         for ( let i = 0; i < rows*width; ++i )
            if ( a[i] > most )
               most = a[i];
         builder.addStrip( c, a, y, rows );
      }
      maxima.push( most );
   }
   const planes = [];
   for ( let c = 0; c < n; ++c )
      planes.push( MLRReportCode( builder.mean[c] ), MLRReportCode( builder.quantile[c] ), MLRReportCode( builder.sigma[c] ) );
   const pieces = MLRReportPiecePlaces( builder.mean, builder.width, builder.height, cell, width, height );
   for ( const p of pieces )
   {
      p.data = [];
      for ( let c = 0; c < n; ++c )
         p.data.push( Float32Array.from( Read( c, p.x, p.y, p.x + p.size, p.y + p.size ) ) );
   }
   const keywords = MLRViewKeywords( view ).filter( q => MLR_RUNLOG_HEADER_KEYWORDS.indexOf( String( q.name ).toUpperCase() ) >= 0 )
                                           .map( q => ( { name: String( q.name ).toUpperCase(), value: clean( String( q.value ) ) } ) );
   const properties = MLRViewProperties( view ).filter( q => MLR_RUNLOG_HEADER_PROPERTIES.indexOf( q.id ) >= 0 )
                                               .map( q => ( { id: q.id, value: (typeof q.value === "number") ? q.value : clean( String( q.value ) ) } ) );
   return { bytes: MLRReportCopy( { width, height, channels: n, keywords, properties, history: MLRViewHistory( view ) }, cell, planes, pieces, maxima ), cell };
}

/*
 * A bitmap as the bytes of a JPEG file, by way of a file of the system's own
 * folder for such.
 */
function MLRReportPicture( bitmap )
{
   const path = File.uniqueFileName( File.systemTempDirectory, 12, "mlr_", ".jpg" );
   try
   {
      if ( !bitmap.save( path, MLR_REPORT_JPEG_QUALITY ) )
         return null;
      const r = File.readFile( path );
      return new Uint8Array( (r.buffer !== undefined) ? r.buffer : r );
   }
   finally
   {
      if ( File.exists( path ) )
         File.remove( path );
   }
}

/*
 * Makes the report. o: script (its name), log (the session's MLRRunLog), state
 * (a plain object: how all is set), words (the user's), adjust, picture (a
 * bitmap, or null), view and channels (the image to put in, reduced; null:
 * none). Returns { path, bytes, files: [ { name, bytes } ], summary, notes
 * (what could not be put in) }. Throws when the file cannot be written.
 */
function MLRReportMake( o )
{
   const clean = MLRReportCleanerHere();
   o.log.report( o.state, o.words, o.adjust );
   const mine = MLRReportReadLog( o.log.lines.join( "\n" ), clean );
   const others = MLRReportOtherLogs( o.log.folder, o.log.path, clean );
   const files = [ { name: "log-this-session.jsonl", bytes: MLRReportBytes( MLRReportLogText( mine.records ) ), what: "everything this session recorded, a line each" } ];
   others.forEach( q => files.push( { name: q.name, bytes: MLRReportBytes( MLRReportLogText( q.records ) ), what: "an earlier session" } ) );
   const notes = [];
   if ( o.picture !== null && o.picture !== undefined )
      try
      {
         const bytes = MLRReportPicture( o.picture );
         if ( bytes !== null )
            files.push( { name: "window.jpg", bytes, what: "the window as it was" } );
      }
      catch ( x )
      {
         notes.push( "the picture of the window (" + x + ")" );
      }
   if ( o.view !== null && o.view !== undefined )
      try
      {
         const r = MLRReportImage( o.view, (o.channels !== undefined) ? o.channels : null, clean,
                                   MLR_REPORT_BYTES - MLR_REPORT_SPARE - files.reduce( ( n, f ) => n + f.bytes.length, 0 ) );
         files.push( { name: "image-copy.mlr", bytes: r.bytes, what: "of the image, for every " + r.cell + " x " + r.cell + " pixels their mean, 25th percentile and scatter, and small pieces of it about the brightest stars" } );
      }
      catch ( x )
      {
         notes.push( "the small copy of the image (" + x + ")" );
      }
   const d = new Date;
   const P = n => ("0" + n).slice( -2 );
   const summary = MLRReportSummary( { script: o.script, version: VERSION, build: MLR_BUILD,
      at: d.getFullYear() + "-" + P( d.getMonth() + 1 ) + "-" + P( d.getDate() ) + " " + P( d.getHours() ) + ":" + P( d.getMinutes() ),
      words: clean( o.words || "" ), records: mine.records, others,
      files: files.map( f => ( { name: f.name, what: f.what } ) ).concat( notes.map( t => ( { name: "missing", what: clean( t ) } ) ) ) } );
   files.unshift( { name: "summary.txt", bytes: MLRReportBytes( summary ) } );
   const zip = MLRReportZip( files, { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hours: d.getHours(), minutes: d.getMinutes(), seconds: d.getSeconds() } );
   const base = MLRReportFolder() + "/MLR-report-" + d.getFullYear() + P( d.getMonth() + 1 ) + P( d.getDate() ) + "-" + P( d.getHours() ) + P( d.getMinutes() ) + P( d.getSeconds() );
   let path = base + ".zip";
   for ( let k = 2; File.exists( path ); ++k )
      path = base + "-" + k + ".zip";
   File.writeFile( path, zip );
   return { path, bytes: zip.length, files, summary, notes };
}

/*
 * The program that opens folders and addresses on this system.
 */
function MLRSystemOpener()
{
   if ( CoreApplication.platform === "Windows" )
      return "explorer.exe";
   return (CoreApplication.platform === "macOS" || CoreApplication.platform === "MacOSX") ? "open" : "xdg-open";
}

/*
 * Shows a folder in the system's file browser, without waiting for it.
 */
function MLROpenFolder( folder )
{
   const p = new ExternalProcess;
   // (Explorer takes a comma in a plain path for the end of it, but not in an address)
   if ( CoreApplication.platform === "Windows" )
      return p.startDetached( MLRSystemOpener(), [ (folder.indexOf( "," ) < 0) ? File.unixPathToWindows( folder ) :
                                                ((folder.startsWith( "//" ) ? "file:" : "file:///") + folder.replace( /[%#, ]/g, c => "%" + c.charCodeAt( 0 ).toString( 16 ).toUpperCase() )) ] );
   return p.startDetached( MLRSystemOpener(), [ folder ] );
}

/*
 * Shows a file, selected, in its folder (on Linux the folder alone).
 */
function MLRShowFile( path )
{
   const folder = path.substring( 0, path.lastIndexOf( "/" ) );
   const opener = MLRSystemOpener();
   if ( opener === "explorer.exe" && path.indexOf( "," ) < 0 )
      return (new ExternalProcess).startDetached( opener, [ "/select,", File.unixPathToWindows( path ) ] );
   if ( opener === "open" )
      return (new ExternalProcess).startDetached( opener, [ "-R", path ] );
   return MLROpenFolder( folder );
}

/*
 * Opens an address in the user's own web browser. (PixInsight's own window for
 * pages knows no sign-in and takes no file.)
 */
function MLROpenAddress( address )
{
   return (new ExternalProcess).startDetached( MLRSystemOpener(), [ address ] );
}

#endif   // __MLRReportFile_js

// ----------------------------------------------------------------------------
// EOF MLRReportFile.js - Released 2027-01-01
// ----------------------------------------------------------------------------
