// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRunLog.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.30
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The run log's file (milestone M11q; design 7.34, D213 to D225): the
 * folder, the switch in Settings, the clock, the append, the limits. The
 * records themselves are core/MLRRunRecord.js's.
 *
 *    let log = MLRRunLogOpen( { kind: "dialog", view, adjust } );
 *    log.seen( adjust );            at every render (a pending change)
 *    log.flush();                   the pending change as a change record
 *    log.begin( adjust );           before a button, Analyse, a detection
 *    log.finish( build, adjust );   after it: build() makes the record
 *    log.fit( () => MLRRunLogFit( session, adjust, edges ) );   after an
 *                                   Apply that wrote (D330)
 *    log.end( fields, adjust );     once, when the session is over
 *
 * The folder: MLR_RUNLOG_FOLDER when a test names one; else
 * "MicrolensReflectionRemoval/logs" in the home folder, but only under the
 * shipped Settings prefix: under the tests' prefix with no folder named,
 * nothing is written (D223). The switch is <prefix>RunLog/Enabled, off when
 * it was never written (MLR_RUNLOG_DEFAULT; question 105, D285).
 *
 * Never in the way (D219): MLRRunLog.write() is the only place that
 * touches the file (open, seek to the end, one line, close), inside try;
 * after three failures in a row the log is off for the session with one
 * console line. No method throws to its caller. MLRSession writes no log:
 * the dialog and MLRRunHeadless() own it (D222).
 */

#ifndef __MLRRunLog_js
#define __MLRRunLog_js

#include <pjsr/DataType.jsh>
#include "MLRImageAccess.js"
#include "MLRProfileStore.js"
#include "../core/MLRRunRecord.js"

#ifndef VERSION
#define VERSION "0.0.1"
#endif
#ifndef MLR_BUILD
#define MLR_BUILD ""
#endif

/*
 * A folder named outright (the PixInsight tests: under tests/pi/output/),
 * or null.
 */
var MLR_RUNLOG_FOLDER = null;

/*
 * The switch where it was never written: off (question 105, answered by the
 * owner 2026-12-08; D285). The PixInsight tests set it on.
 */
var MLR_RUNLOG_DEFAULT = false;

/*
 * The Settings prefix of the shipped tool: only under it is the home
 * folder's log written.
 */
var MLR_RUNLOG_SHIPPED_PREFIX = "MicrolensReflectionRemoval/";

/*
 * The folder of the logs, with forward slashes, or null (no log).
 */
function MLRRunLogFolder()
{
   if ( typeof MLR_RUNLOG_FOLDER === "string" && MLR_RUNLOG_FOLDER.length > 0 )
      return MLR_RUNLOG_FOLDER.replace( /\\/g, "/" ).replace( /\/+$/, "" );
   if ( MLR_PROFILE_SETTINGS_PREFIX === MLR_RUNLOG_SHIPPED_PREFIX )
      return File.homeDirectory.replace( /\\/g, "/" ).replace( /\/+$/, "" ) + "/MicrolensReflectionRemoval/logs";
   return null;
}

function MLRRunLogEnabledKey()
{
   return MLR_PROFILE_SETTINGS_PREFIX + "RunLog/Enabled";
}

/*
 * The switch "Keep a run log of each session": as written, else
 * MLR_RUNLOG_DEFAULT (off).
 */
function MLRRunLogEnabled()
{
   try
   {
      const v = Settings.read( MLRRunLogEnabledKey(), DataType_Boolean );
      return Settings.lastReadOK ? v === true : MLR_RUNLOG_DEFAULT === true;
   }
   catch ( x )
   {
      return MLR_RUNLOG_DEFAULT === true;
   }
}

function MLRRunLogSetEnabled( on )
{
   try
   {
      Settings.write( MLRRunLogEnabledKey(), DataType_Boolean, on === true );
   }
   catch ( x )
   {
   }
}

/*
 * A path in the system's form (backslashes on Windows), for the window and
 * the console.
 */
function MLRRunLogNative( path )
{
   if ( typeof path !== "string" )
      return "";
#ifeq __PI_PLATFORM__ MSWINDOWS
   return path.split( "/" ).join( "\\" );
#else
   return path;
#endif
}

/*
 * The files of a folder named mlr-*.jsonl: [ { name, size } ] ([] when the
 * folder cannot be read).
 */
function MLRRunLogList( folder )
{
   const out = [];
   try
   {
      const f = new FileFind;
      if ( f.begin( folder + "/mlr-*.jsonl" ) )
      {
         do
            if ( f.isFile )
               out.push( { name: String( f.name ), size: f.size } );
         while ( f.next() );
      }
      f.end();
   }
   catch ( x )
   {
   }
   return out;
}

/*
 * The log of a session: always an object (a silent one when the log is off,
 * the folder is null or anything fails), so no caller tests for null.
 * o: kind ("dialog", "headless"), view (the target), adjust (the adjust the
 * session starts with), version (VERSION by default).
 */
function MLRRunLogOpen( o )
{
   let folder = null;
   let enabled = false;
   try
   {
      folder = MLRRunLogFolder();
      enabled = folder !== null && MLRRunLogEnabled();
   }
   catch ( x )
   {
      enabled = false;
   }
   return new MLRRunLog( folder, enabled, o || {} );
}

var MLRRunLog = class
{
   constructor( folder, enabled, o )
   {
      this.folder = folder;
      this.path = null;
      this.active = false;
      this.failures = 0;
      this.bytes = 0;
      this.full = false;
      this.counts = {};
      this.written = null;
      this.pending = null;
      this.holding = 0;
      this.lastFound = null;
      this.ended = false;
      this.offLine = null;
      this.m_Via = null;
      this.T = new ElapsedTime;
      if ( folder === null || !enabled )
         return;
      try
      {
         const view = o.view;
         const main = view.isPreview ? view.window.mainView : view;
         try
         {
            if ( !File.directoryExists( folder ) )
               File.createDirectory( folder, true );
         }
         catch ( x )
         {
         }
         // the oldest logs beyond the limits (question 108), then the name
         const list = MLRRunLogList( folder );
         const pruned = MLRRunLogPrune( list, MLR_RUNLOG_KEEP_FILES, MLR_RUNLOG_KEEP_BYTES );
         for ( const name of pruned )
            try
            {
               File.remove( folder + "/" + name );
            }
            catch ( x )
            {
            }
         const d = new Date;
         const name = MLRRunLogFileName( { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hours: d.getHours(),
                                           minutes: d.getMinutes(), seconds: d.getSeconds() }, main.id,
                                         list.map( f => f.name ).filter( n => pruned.indexOf( n ) < 0 ) );
         this.path = folder + "/" + name;
         this.active = true;
         this.written = MLRAdjustToJSON( o.adjust || {} );
         if ( this.write( MLRRunLogStartRecord( o, view, main, d ) ) )
            console.writeln( "<end><cbr>MicroLensReflection Removal: this session's run log is " + MLRRunLogNative( this.path ) );
      }
      catch ( x )
      {
         this.m_Failed();
      }
   }

   m_Time()
   {
      return Math.round( 10*this.T.value )/10;
   }

   m_Failed()
   {
      ++this.failures;
      if ( this.active && this.failures >= MLR_RUNLOG_MAX_FAILURES )
      {
         this.active = false;
         this.offLine = "the run log could not be written; this session is not logged";
         try
         {
            console.warningln( "<end><cbr>MicroLensReflection Removal: " + this.offLine +
                               ((this.path !== null) ? " (" + MLRRunLogNative( this.path ) + ")." : ".") );
         }
         catch ( x )
         {
         }
      }
   }

   /*
    * Appends one record (with its time) as one line. The only place that
    * touches the file. Returns true when the line was written. Past
    * MLR_RUNLOG_MAX_BYTES only apply and end are written, after a note.
    */
   write( record )
   {
      if ( !this.active || record === null || record === undefined )
         return false;
      if ( this.full && record.e !== "apply" && record.e !== "end" )
         return false;
      if ( !this.m_Append( record ) )
         return false;
      if ( !this.full && this.bytes >= MLR_RUNLOG_MAX_BYTES )
      {
         this.full = true;
         this.m_Append( MLRRunRecordNote( "this log reached " + MLR_RUNLOG_MAX_BYTES + " bytes: only apply and end are " +
                                          "written after this", "log" ) );
      }
      return true;
   }

   m_Append( record )
   {
      let f = null;
      try
      {
         const line = MLRRunRecordLine( Object.assign( { t: this.m_Time() }, record ) );
         f = new File;
         f.openOrCreate( this.path );
         f.seekEnd();
         f.outTextLn( line );
         f.close();
         f = null;
         this.failures = 0;
         this.bytes += line.length + 1;
         this.counts[record.e] = (this.counts[record.e] || 0) + 1;
         return true;
      }
      catch ( x )
      {
         if ( f !== null )
            try
            {
               f.close();
            }
            catch ( y )
            {
            }
         this.m_Failed();
         return false;
      }
   }

   /*
    * The preview's next state was moved by the arrow keys ("keys") or a
    * drag ("drag").
    */
   via( how )
   {
      this.m_Via = how;
   }

   /*
    * A state of the adjust seen at a render (D217): a different one extends
    * the pending change. Returns true when it did (the dialog restarts its
    * timer). Nothing while a button, Analyse or a detection runs.
    */
   seen( adjust )
   {
      if ( !this.active || this.holding > 0 || adjust === null || adjust === undefined )
         return false;
      try
      {
         const before = this.pending;
         this.pending = MLRRunRecordFold( this.pending, this.written, MLRAdjustToJSON( adjust ), this.m_Time(), this.m_Via );
         this.m_Via = null;
         return this.pending !== before;
      }
      catch ( x )
      {
         return false;
      }
   }

   /*
    * The pending change written (with adjust: seen first, so that a change
    * made since the last render is in it). An empty difference writes
    * nothing.
    */
   flush( adjust )
   {
      if ( !this.active || this.holding > 0 )
         return;
      try
      {
         if ( adjust !== undefined && adjust !== null )
            this.seen( adjust );
         const p = this.pending;
         this.pending = null;
         if ( p === null )
            return;
         const r = MLRRunRecordChange( p, this.written );
         this.written = p.text;
         if ( r !== null )
            this.write( r );
      }
      catch ( x )
      {
      }
   }

   /*
    * Before a button, Analyse, Apply or a detection: the hand changes made
    * until now written as their own change (adjust: the current one; null
    * when the work has already changed it, as a settled Geometry edit), then
    * held until finish().
    */
   begin( adjust )
   {
      if ( !this.active )
         return;
      try
      {
         this.flush( adjust );
      }
      catch ( x )
      {
      }
      ++this.holding;
   }

   /*
    * After the work: build() (or a record) makes the record, given whether
    * the adjust changed; null writes nothing and leaves the change pending.
    * The record's set is what the work changed in the adjust.
    */
   finish( build, adjust )
   {
      if ( this.holding > 0 )
         --this.holding;
      if ( !this.active )
         return;
      try
      {
         const text = MLRAdjustToJSON( (adjust !== undefined && adjust !== null) ? adjust : {} );
         const set = MLRRunRecordDiff( this.written, text );
         const r = (typeof build === "function") ? build( set.length > 0 ) : build;
         if ( r === null || r === undefined )
         {
            this.seen( adjust );
            return;
         }
         if ( "set" in r )
            r.set = (set.length > 0) ? set : null;
         this.written = text;
         this.pending = null;
         this.write( r );
      }
      catch ( x )
      {
      }
   }

   /*
    * D330: the fit record after an Apply that wrote. build() makes it; it
    * must not stand in the way of the Apply.
    */
   fit( build )
   {
      if ( !this.active )
         return;
      try
      {
         this.write( build() );
      }
      catch ( x )
      {
      }
   }

   /*
    * What a result holds (MLRRunRecordFound()), when always or when it
    * differs from what was last written; else null.
    */
   found( result, plan, always )
   {
      if ( !this.active || result === null || result === undefined )
         return null;
      try
      {
         const f = MLRRunRecordFound( result, plan );
         const text = JSON.stringify( f );
         if ( always !== true && text === this.lastFound )
            return null;
         this.lastFound = text;
         return f;
      }
      catch ( x )
      {
         return null;
      }
   }

   /*
    * A note of the user's (question 111). Returns true when written.
    */
   note( text, adjust )
   {
      if ( !this.active || typeof text !== "string" || text.trim().length === 0 )
         return false;
      this.flush( adjust );
      return this.write( MLRRunRecordNote( text.trim(), "user" ) );
   }

   /*
    * The switch unticked: an action "logOff", then nothing more this
    * session; the switch stored.
    */
   stop( adjust )
   {
      MLRRunLogSetEnabled( false );
      if ( !this.active )
         return;
      this.begin( adjust );
      this.finish( () => MLRRunRecordAction( { name: "logOff" } ), adjust );
      this.active = false;
      this.stopped = true;
   }

   /*
    * The end record, once (fields: those of MLRRunRecordEnd() but adjust
    * and counts); the path on the console.
    */
   end( fields, adjust )
   {
      if ( this.ended )
         return;
      this.ended = true;
      if ( !this.active )
         return;
      try
      {
         this.holding = 0;
         this.flush( adjust );
         const counts = Object.assign( {}, this.counts );
         counts.end = (counts.end || 0) + 1;
         const ok = this.write( MLRRunRecordEnd( Object.assign( {}, fields || {}, { adjust, counts,
                                                                seconds: Math.round( 10*this.T.value )/10 } ) ) );
         if ( ok )
            console.writeln( "<end><cbr>MicroLensReflection Removal: the run log of this session is " + MLRRunLogNative( this.path ) );
      }
      catch ( x )
      {
      }
   }

   /*
    * The logs of the folder: { count, bytes } (zeros when none or no folder).
    */
   stats()
   {
      let count = 0;
      let bytes = 0;
      if ( this.folder !== null )
         for ( const f of MLRRunLogList( this.folder ) )
         {
            ++count;
            bytes += f.size;
         }
      return { count, bytes };
   }
};

/*
 * D330: the fit record (MLRRunRecordFit()) of a session as just applied with
 * adjust. edges: { pattern: MLRFitEdges()'s result }, or null.
 */
function MLRRunLogFit( session, adjust, edges )
{
   const image = session.view.image;
   const sky = session.sky;
   const others = sky !== null && sky !== undefined && sky.cells !== null && Array.isArray( sky.used );
   return MLRRunRecordFit( { version: VERSION, result: session.result, plan: session.plan, adjust: MLRNewAdjust( adjust ), width: image.width,
                             height: image.height, channels: image.numberOfNominalChannels, edges, others: others ? sky.used.length : 0,
                             left: others ? sky.left : null, light: others ? sky.light : null } );
}

/*
 * The start record of a log (o: as MLRRunLogOpen()'s; d: the time it
 * opened).
 */
function MLRRunLogStartRecord( o, view, main, d )
{
   let file = null;
   try
   {
      file = String( main.window.filePath );
   }
   catch ( x )
   {
   }
   let preview = null;
   if ( view.isPreview )
      try
      {
         const r = view.window.previewRect( view );
         preview = [ r.x0, r.y0, r.x1, r.y1 ];
      }
      catch ( x )
      {
      }
   let keywords = [];
   let properties = [];
   try
   {
      keywords = MLRViewKeywords( main );
      properties = MLRViewProperties( main );
   }
   catch ( x )
   {
   }
   const image = main.image;
   return MLRRunRecordStart( {
      version: (o.version !== undefined) ? o.version : VERSION, build: MLR_BUILD,
      pi: CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." + CoreApplication.versionRelease,
      platform: String( CoreApplication.platform ), kind: o.kind || "dialog", at: d.toISOString().replace( /\.[0-9]+Z$/, "Z" ),
      utcOffsetMin: -d.getTimezoneOffset(),
      image: { id: main.id, file: (file !== null) ? file.replace( /\\/g, "/" ) : null, width: image.width, height: image.height,
               channels: image.numberOfChannels, preview },
      keywords, properties, adjust: o.adjust || null } );
}

#endif   // __MLRRunLog_js

// ----------------------------------------------------------------------------
// EOF MLRRunLog.js - Released 2026-12-30
// ----------------------------------------------------------------------------
