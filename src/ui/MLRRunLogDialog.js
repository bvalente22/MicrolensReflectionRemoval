// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRunLogDialog.js - Released 2026-12-31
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
 * The run log in the dialog (milestone M11q; design 7.34, D217, D221):
 *
 * - MLRRunLogWrap(): the buttons of a class written as action records, each
 *   through its owner's m_Logged() (the dialog's), from one table per class
 *   instead of a call in every handler;
 * - MLRRunLogDialog: the window that Run log... opens: where the logs are,
 *   this session's file (selected, so Ctrl+C copies it: PJSR has no
 *   clipboard), the switch, a note of the user's own (question 111). No
 *   Open folder and no Copy button: no outside program (question 107).
 */

#ifndef __MLRRunLogDialog_js
#define __MLRRunLogDialog_js

#include <pjsr/TextAlign.jsh>
#include "../pi/MLRRunLog.js"

/*
 * Wraps the methods of proto named in table so that each runs through
 * owner( this ).m_Logged( spec, this, args, call ) (owner: the object
 * itself when not given). spec: name (a text, or a function( self, args )
 * returning one, null to log nothing), info (an object, or a function( self,
 * args, result ) returning one; false: nothing was done), always (write
 * the action even when the adjust and the result did not change), after
 * (the work changed the adjust before the call: a settled Geometry edit).
 */
function MLRRunLogWrap( proto, table, owner )
{
   for ( const method of Object.keys( table ) )
   {
      const work = proto[method];
      if ( typeof work !== "function" )
         throw new Error( "MLRRunLogWrap(): no method " + method );
      const spec = table[method];
      proto[method] = function()
      {
         const args = Array.prototype.slice.call( arguments );
         const self = this;
         const d = (typeof owner === "function") ? owner( this ) : this;
         if ( d === null || d === undefined || typeof d.m_Logged !== "function" )
            return work.apply( self, args );
         return d.m_Logged( spec, self, args, () => work.apply( self, args ) );
      };
   }
}

/*
 * A size in bytes in words: "640 bytes", "37 KB", "1.4 MB".
 */
function MLRRunLogSizeText( bytes )
{
   if ( bytes < 1024 )
      return bytes + " bytes";
   if ( bytes < 1024*1024 )
      return Math.round( bytes/1024 ) + " KB";
   return String( Number( (bytes/(1024*1024)).toFixed( 1 ) ) ) + " MB";
}

var MLR_RUNLOG_WINDOW_TEXT =
   "With Keep a run log of each session ticked, the scripts keep a log of each session: the image and what was found " +
   "on it, every step and adjustment, and any error. When something goes wrong, Report a problem... puts it into the " +
   "file that you send. The logs are text files on this computer. Nothing is sent anywhere by itself.";

var MLR_RUNLOG_BUTTON_TIP =
   "Shows where the run logs are kept, and turns them on or off (on until you turn them off). A log lists what the " +
   "script found and every step you take, so that a problem can be looked into. It stays on this computer.";

/*
 * The button's text says whether the log is kept (D447: it is on by default).
 */
function MLRRunLogButtonText( log )
{
   return log.saving ? "Run log (on)..." : "Run log (off)...";
}

/*
 * The Run log window (D221). dialog: the window whose log it shows: its runLog
 * and adjust. setKeep( on ) and addNote( text ) are the tests' entries.
 */
var MLRRunLogDialog = class extends Dialog
{
   constructor( dialog )
   {
      super();
      const self = this;
      // (not "dialog": Control.dialog is PJSR's own, read-only)
      this.mainDialog = dialog;
      this.log = dialog.runLog;
      this.windowTitle = "Run log";
      const labelWidth = this.font.width( "This session:M" );

      const text = new Label( this );
      text.wordWrapping = true;
      text.text = MLR_RUNLOG_WINDOW_TEXT;
      text.setScaledMinWidth( 520 );

      const Row = ( label, edit ) =>
      {
         const s = new HorizontalSizer;
         s.spacing = 6;
         const l = new Label( this );
         l.text = label;
         l.textAlignment = TextAlign_Right | TextAlign_VertCenter;
         l.setFixedWidth( labelWidth );
         s.add( l );
         s.add( edit, 100 );
         return s;
      };
      this.folderEdit = new Edit( this );
      this.folderEdit.readOnly = true;
      this.folderEdit.toolTip = MLRTip( "The folder where the logs are kept, one file per session. You can delete it at any time." );
      this.fileEdit = new Edit( this );
      this.fileEdit.readOnly = true;
      this.fileEdit.toolTip = MLRTip( "This session's log. The text is selected: press Ctrl+C to copy it, for example to paste " +
                              "into a message." );
      this.statsLabel = new Label( this );
      this.statsLabel.wordWrapping = true;
      this.statsLabel.toolTip = MLRTip( "How many logs the folder holds now. The oldest are deleted by the tool when there are " +
                                "more than " + MLR_RUNLOG_KEEP_FILES + " or they take more than " +
                                MLRRunLogSizeText( MLR_RUNLOG_KEEP_BYTES ) + "." );

      this.keepCheck = new CheckBox( this );
      this.keepCheck.text = "Keep a run log of each session";
      this.keepCheck.toolTip = MLRTip( "Tick to keep a log of this session and the later ones. Untick to stop it now and for later " +
                               "sessions. It is on until you untick it." );
      this.keepCheck.checked = MLRRunLogEnabled();
      this.keepCheck.onCheck = function( checked )
      {
         self.setKeep( checked );
      };

      this.noteEdit = new Edit( this );
      this.noteEdit.toolTip = MLRTip( "A few words of your own for the log, for example what still looks wrong in the result. " +
                              "Press Add to write them." );
      this.noteButton = new PushButton( this );
      this.noteButton.text = "Add";
      this.noteButton.toolTip = MLRTip( "Writes your note into this session's log, with the time." );
      this.noteButton.onClick = function()
      {
         self.addNote( self.noteEdit.text );
      };
      const noteRow = Row( "Add a note:", this.noteEdit );
      noteRow.add( this.noteButton );

      this.statusText = new Label( this );
      this.statusText.text = "";

      const close = new PushButton( this );
      close.text = "Close";
      close.toolTip = MLRTip( "Closes this window. The log goes on." );
      close.onClick = function()
      {
         self.ok();
      };
      const buttons = new HorizontalSizer;
      buttons.addStretch();
      buttons.add( close );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( text );
      this.sizer.add( Row( "Folder:", this.folderEdit ) );
      this.sizer.add( Row( "This session:", this.fileEdit ) );
      this.sizer.add( this.statsLabel );
      this.sizer.add( this.keepCheck );
      this.sizer.add( noteRow );
      this.sizer.add( this.statusText );
      this.sizer.add( buttons );
      this.refresh();
      this.adjustToContents();
      this.onShow = function()
      {
         self.fileEdit.hasFocus = true;
         self.fileEdit.selectAll();
      };
   }

   /*
    * The fields from the log as it stands.
    */
   refresh()
   {
      const log = this.log;
      const folder = (log !== null && log !== undefined) ? log.folder : null;
      const logging = log !== null && log !== undefined && log.saving && log.path !== null;
      this.folderEdit.text = (folder !== null) ? MLRRunLogNative( folder ) : "none (no log is kept by this copy)";
      this.fileEdit.text = logging ? MLRRunLogNative( log.path ) : "not logged";
      this.fileEdit.selectAll();
      const s = (log !== null && log !== undefined) ? log.stats() : { count: 0, bytes: 0 };
      this.statsLabel.text = s.count + ((s.count === 1) ? " log, " : " logs, ") + MLRRunLogSizeText( s.bytes ) +
                             ". The oldest are removed beyond " + MLR_RUNLOG_KEEP_FILES + " logs or " +
                             MLRRunLogSizeText( MLR_RUNLOG_KEEP_BYTES ) + ".";
      this.noteEdit.enabled = logging;
      this.noteButton.enabled = logging;
   }

   /*
    * The switch: unticked, the log stops now (an action "logOff") and stays
    * off; ticked, this session is written whole, and the later ones.
    */
   setKeep( on )
   {
      if ( this.keepCheck.checked !== (on === true) )
         this.keepCheck.checked = on === true;
      if ( on === true )
      {
         const saving = this.log.save();
         this.statusText.text = saving ? "" : "A log is kept from the next session.";
      }
      else
      {
         this.log.stop( this.mainDialog.adjust );
         this.statusText.text = "The log is off: this session is not logged from now on.";
      }
      this.refresh();
   }

   /*
    * The note written as a note record (by "user"). Returns true when written.
    */
   addNote( text )
   {
      const ok = this.log.note( String( text ), this.mainDialog.adjust );
      if ( ok )
      {
         this.noteEdit.text = "";
         this.statusText.text = "Note added.";
      }
      else
         this.statusText.text = (String( text ).trim().length === 0) ? "Type a note first." : "The note could not be written.";
      return ok;
   }
};

#endif   // __MLRRunLogDialog_js

// ----------------------------------------------------------------------------
// EOF MLRRunLogDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
