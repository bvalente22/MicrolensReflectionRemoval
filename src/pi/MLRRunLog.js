// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRunLog.js - Released 2027-01-01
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
 *    log.step( title, step );       a long step begins (D449)
 *    log.said( text );              what the window says now: written with
 *                                   the next record that is no change
 *    log.fault( error, where );     an error no button's record holds
 *    log.state( state );            how all is set (a report is made)
 *    log.end( fields, adjust );     once, when the session is over
 *
 * D447: a session is always recorded in memory (lines), so that a report can
 * be made of it with the switch off too; saving says whether the lines go
 * into a file as well.
 *
 * The folder: MLR_RUNLOG_FOLDER when a test names one; else
 * "MicrolensReflectionRemoval/logs" in the home folder, but only under the
 * shipped Settings prefix: under the tests' prefix with no folder named,
 * nothing is written (D223). The switch is <prefix>RunLog/Enabled, on when
 * it was never written (MLR_RUNLOG_DEFAULT; question 105, D285, D447).
 *
 * Never in the way (D219): MLRRunLog.write() is the only place that
 * touches the file (open, seek to the end, one line, close), inside try;
 * after three failures in a row nothing more is saved in this session, with
 * one console line. No method throws to its caller. MLRSession writes no log:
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
 * The switch where it was never written: on (the owner, 2026-12-30; D447: a
 * problem is often noticed after the window was closed; off until then, D285).
 */
var MLR_RUNLOG_DEFAULT = true;

#define MLR_RUNLOG_HISTORY_MOST   40    // steps of the image's history, the last ones
#define MLR_RUNLOG_PIXEL_ROWS     48    // rows of the image its few numbers are taken from
#define MLR_RUNLOG_PIXEL_STEP     3     // and every third pixel of them
#define MLR_RUNLOG_ERROR_TIMES    3     // the same error is written this often in a session, then counted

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
 * MLR_RUNLOG_DEFAULT.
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
 * The computer a session runs on (D449): the system, the processor's threads,
 * the memory in GB, and the screen of dialog (null: none). No name of the user
 * or the computer.
 */
function MLRRunLogComputer( dialog )
{
   const out = {};
   const Take = ( key, f ) =>
   {
      try
      {
         out[key] = f();
      }
      catch ( x )
      {
      }
   };
   Take( "system", () => System.osName + " " + System.osVersion + " (" + System.kernelVersion + ", " + System.cpuArchitecture + ")" );
   Take( "threads", () => System.cpuInfo().numberOfLogicalProcessors );
   Take( "memoryGB", () => Math.round( System.physicalMemoryStatus().totalBytes/1073741824 ) );
   Take( "freeGB", () => Math.round( 10*System.physicalMemoryStatus().availableBytes/1073741824 )/10 );
   if ( dialog !== null && dialog !== undefined )
   {
      Take( "screen", () => [ dialog.availableScreenRect.width, dialog.availableScreenRect.height ] );
      Take( "scale", () => dialog.displayPixelRatio );
   }
   return out;
}

/*
 * A few numbers of an image, per channel, from some of its rows: whether it is
 * linear, dark, clipped or padded with zeros (D449).
 */
function MLRRunLogPixels( image )
{
   const out = [];
   try
   {
      const w = image.width;
      const h = image.height;
      const n = Math.min( h, MLR_RUNLOG_PIXEL_ROWS );
      for ( let c = 0; c < Math.min( 3, image.numberOfNominalChannels ); ++c )
      {
         const a = new Float32Array( n*Math.ceil( w/MLR_RUNLOG_PIXEL_STEP ) );
         let k = 0;
         for ( let j = 0; j < n; ++j )
         {
            const y = Math.floor( (j + 0.5)*h/n );
            const row = image.toFloat32Array( 0, y, w, y + 1, c );
            for ( let i = j % MLR_RUNLOG_PIXEL_STEP; i < w; i += MLR_RUNLOG_PIXEL_STEP )
               a[k++] = row[i];
         }
         const v = a.subarray( 0, k ).sort();
         let zero = 0;
         while ( zero < k && v[zero] <= 0 )
            ++zero;
         const At = q => v[Math.min( k - 1, Math.floor( q*k ) )];
         out.push( { median: At( 0.5 ), p01: At( 0.01 ), p99: At( 0.99 ), max: v[k - 1], zero: Math.round( 1000*zero/k )/1000 } );
      }
   }
   catch ( x )
   {
   }
   return out;
}

/*
 * The log of a session: always an object (nothing is saved when the log is
 * off, the folder is null or anything fails), so no caller tests for null.
 * o: kind ("dialog", "headless", "glow", "compare"), view (the target, or null),
 * adjust (the adjust the session starts with), version (VERSION by default),
 * tool (the script's name when it is not the main one), dialog (the window),
 * text( state ) (the two smaller windows: their state as a text, compared as
 * the adjust is; the adjust itself then stays out of the start record).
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
      this.active = true;      // records are taken
      this.saving = false;     // and written into the file path
      this.lines = [];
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
      this.m_Said = {};        // by place: the text shown, not written yet
      this.m_LastSaid = {};
      this.m_Errors = {};
      this.m_LastError = null;
      this.T = new ElapsedTime;
      // (the two smaller windows compare a plain object of their own)
      this.m_Text = (typeof o.text === "function") ? o.text : MLRAdjustToJSON;
      const view = (o.view !== undefined && o.view !== null) ? o.view : null;
      const main = (view !== null && view.isPreview) ? view.window.mainView : view;
      const d = new Date;
      this.m_Opened = { d, id: (main !== null) ? main.id : (o.kind || "image"), at: d.toISOString() };
      this.written = this.m_Text( o.adjust || {} );
      if ( folder !== null && enabled )
         this.m_Open();
      try
      {
         this.write( MLRRunLogStartRecord( o, view, main, d ) );
      }
      catch ( x )
      {
         this.write( { e: "start", kind: o.kind || "dialog", version: VERSION, error: String( x ) } );
      }
      if ( this.saving )
         console.writeln( "<end><cbr>" + (o.tool || "MicroLensReflection Removal") + ": this session's run log is " + MLRRunLogNative( this.path ) );
   }

   /*
    * Finds a name for the file, in the folder, after the oldest logs beyond the
    * limits are gone (question 108).
    */
   m_Open()
   {
      try
      {
         const folder = this.folder;
         try
         {
            if ( !File.directoryExists( folder ) )
               File.createDirectory( folder, true );
         }
         catch ( x )
         {
         }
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
         const d = this.m_Opened.d;
         const name = MLRRunLogFileName( { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hours: d.getHours(),
                                           minutes: d.getMinutes(), seconds: d.getSeconds() }, this.m_Opened.id,
                                         list.map( f => f.name ).filter( n => pruned.indexOf( n ) < 0 ) );
         this.path = folder + "/" + name;
         this.saving = true;
      }
      catch ( x )
      {
         this.saving = true;
         this.m_Failed();
      }
   }

   /*
    * The switch ticked while a session runs: what was recorded so far goes into
    * a file, and all that follows.
    */
   save()
   {
      MLRRunLogSetEnabled( true );
      if ( this.saving || this.folder === null || this.ended )
         return this.saving;
      const lines = this.lines.slice();
      this.failures = 0;
      if ( this.path === null )
         this.m_Open();
      else
      {
         // (stopped and ticked again: the file is written anew, whole)
         this.saving = true;
         try
         {
            File.remove( this.path );
         }
         catch ( x )
         {
         }
      }
      for ( const line of lines )
         if ( this.saving && !this.m_Save( line ) )
            this.m_Failed();
      return this.saving;
   }

   m_Time()
   {
      return Math.round( 10*this.T.value )/10;
   }

   m_Failed()
   {
      ++this.failures;
      if ( this.saving && this.failures >= MLR_RUNLOG_MAX_FAILURES )
      {
         this.saving = false;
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
    * Takes one record (with its time) as one line, and appends it to the file.
    * Returns true when it was taken. Past MLR_RUNLOG_MAX_BYTES only apply,
    * end and what a report adds are taken, after a note.
    */
   write( record )
   {
      if ( !this.active || record === null || record === undefined )
         return false;
      // (a slider moves the status line's text along: only the last one counts)
      if ( record.e !== "change" && record.e !== "said" )
         for ( const place of Object.keys( this.m_Said ) )
         {
            const said = this.m_Said[place];
            delete this.m_Said[place];
            this.m_LastSaid[place] = said.text;
            this.write( Object.assign( { t: said.t }, MLRRunRecordSaid( said.text, place ) ) );
         }
      if ( this.full && [ "apply", "end", "state", "note", "error" ].indexOf( record.e ) < 0 )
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
      try
      {
         const line = MLRRunRecordLine( Object.assign( { t: this.m_Time() }, record ) );
         this.lines.push( line );
         this.bytes += line.length + 1;
         this.counts[record.e] = (this.counts[record.e] || 0) + 1;
         if ( this.saving && !this.m_Save( line ) )
            this.m_Failed();
         return true;
      }
      catch ( x )
      {
         return false;
      }
   }

   /*
    * The only place that touches the file: one line at its end.
    */
   m_Save( line )
   {
      let f = null;
      try
      {
         f = new File;
         f.openOrCreate( this.path );
         f.seekEnd();
         f.outTextLn( line );
         f.close();
         f = null;
         this.failures = 0;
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
         return false;
      }
   }

   /*
    * D449: a long step begins. Written at once: when PixInsight ends in it,
    * this is the log's last line.
    */
   step( title, step )
   {
      this.write( MLRRunRecordStep( title, step ) );
   }

   /*
    * What the window says now, in its status line (place: none) or elsewhere.
    */
   said( text, place )
   {
      const t = String( text );
      const at = place || "status";
      if ( t.length > 0 && t !== this.m_LastSaid[at] )
         this.m_Said[at] = { text: t, t: this.m_Time() };
      else
         delete this.m_Said[at];
   }

   /*
    * An error that reached a control's event (where): once, whoever tells it;
    * one that comes again and again (a paint) a few times, then no more. Returns
    * true when it was not told before.
    */
   fault( error, where )
   {
      if ( error !== null && typeof error === "object" )
      {
         if ( error === this.m_LastError )
            return false;
         this.m_LastError = error;
      }
      const key = String( error );
      this.m_Errors[key] = (this.m_Errors[key] || 0) + 1;
      if ( this.m_Errors[key] <= MLR_RUNLOG_ERROR_TIMES )
         this.write( MLRRunRecordError( error, where ) );
      return true;
   }

   /*
    * An error that a button's record holds: not written again by the event.
    */
   told( error )
   {
      this.m_LastError = error;
   }

   /*
    * D448: a report is made: the change that is pending, how all is set (a
    * plain object), the user's words.
    */
   report( state, words, adjust )
   {
      this.flush( adjust );
      this.write( MLRRunRecordState( state ) );
      if ( typeof words === "string" && words.trim().length > 0 )
         this.write( MLRRunRecordNote( words.trim(), "user" ) );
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
         this.pending = MLRRunRecordFold( this.pending, this.written, this.m_Text( adjust ), this.m_Time(), this.m_Via );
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
         const text = this.m_Text( (adjust !== undefined && adjust !== null) ? adjust : {} );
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
    * The switch unticked: an action "logOff", then nothing more is saved in
    * this session; the switch stored.
    */
   stop( adjust )
   {
      MLRRunLogSetEnabled( false );
      if ( !this.saving )
         return;
      this.begin( adjust );
      this.finish( () => MLRRunRecordAction( { name: "logOff" } ), adjust );
      this.saving = false;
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
         this.write( MLRRunRecordEnd( Object.assign( {}, fields || {}, (this.m_Text === MLRAdjustToJSON) ? { adjust } : { state: adjust || {} }, { counts,
                                                                seconds: Math.round( 10*this.T.value )/10 } ) ) );
         if ( this.saving )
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
   if ( view !== null && view.isPreview )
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
   let history = [];
   let tools;
   try
   {
      if ( main !== null )
         history = MLRViewHistory( main );
      if ( typeof MLRStarToolsSaid === "function" )
         tools = MLRStarToolsSaid();
   }
   catch ( x )
   {
   }
   const image = (main !== null) ? main.image : { width: 0, height: 0, numberOfChannels: 0 };
   return MLRRunRecordStart( {
      version: (o.version !== undefined) ? o.version : VERSION, build: MLR_BUILD, tool: o.tool,
      pi: CoreApplication.versionMajor + "." + CoreApplication.versionMinor + "." + CoreApplication.versionRelease + " (" + CoreApplication.versionBuild + ")",
      platform: String( CoreApplication.platform ), computer: MLRRunLogComputer( o.dialog ), tools, history: history.slice( -MLR_RUNLOG_HISTORY_MOST ),
      pixels: (main !== null) ? MLRRunLogPixels( image ) : [], kind: o.kind || "dialog", at: d.toISOString().replace( /\.[0-9]+Z$/, "Z" ),
      utcOffsetMin: -d.getTimezoneOffset(),
      image: (main === null) ? null : { id: main.id, file: (file !== null) ? file.replace( /\\/g, "/" ) : null, width: image.width, height: image.height,
               channels: image.numberOfChannels, preview },
      keywords, properties, adjust: o.adjust || null } );
}

#endif   // __MLRRunLog_js

// ----------------------------------------------------------------------------
// EOF MLRRunLog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
