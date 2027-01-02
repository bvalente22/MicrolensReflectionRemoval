// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRReportDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * "Report a problem..." in the windows of the three scripts (design 7.101;
 * the owner, 2026-12-30):
 *
 * - MLRReportDialog: the user's words, what goes into the file, Make the
 *   report; then the file shown on the desktop, and the page of the issues in
 *   the web browser. Nothing is sent by the script;
 * - MLRGuardEvents(): an error in any event of a window's controls goes into
 *   the session's log with its place, and the window says so: PixInsight
 *   writes it on the console alone, behind the window, which stays open;
 * - MLRRunLogAction(): the method m_Logged() of the two smaller windows.
 */

#ifndef __MLRReportDialog_js
#define __MLRReportDialog_js

#include <pjsr/TextAlign.jsh>
#include "MLRControls.js"
#include "MLRRunLogDialog.js"
#include "../pi/MLRReportFile.js"

#define MLR_REPORT_WIDTH          560   // logical pixels
#define MLR_REPORT_WORDS_HEIGHT   120

var MLR_REPORT_BUTTON_TEXT = "Report a problem...";
var MLR_REPORT_BUTTON_TIP = "Something is wrong, or the result is not what you expected? This makes one file with everything needed to look into it. " +
   "You then attach it to a message yourself: nothing is sent by the script.";

var MLR_REPORT_TEXT = "Write what went wrong, what you expected, and where in the image. Then press Make the report: the script puts all that is needed to " +
   "look into it in one file on your desktop. You attach that file to an issue on GitHub yourself. Nothing is sent by the script.";

var MLR_REPORT_PUBLIC = "Everybody can see what is attached on GitHub. The file names your images (this session's and those of a few earlier ones), the object, the " +
   "telescope, the camera, the filter and your telescope profiles. It holds no folders, no account name and no place on Earth. It is a zip: open it to see what is inside.";

var MLR_REPORT_FAULT = "Something went wrong in the script. Press Report a problem... so that it can be looked into. ";

/*
 * Every event of a control that a window can have.
 */
var MLR_REPORT_EVENTS = [ "onClick", "onPress", "onRelease", "onCheck", "onValueUpdated", "onEditCompleted", "onTextUpdated", "onItemSelected", "onItemHighlighted",
   "onEditTextUpdated", "onCurrentNodeUpdated", "onNodeSelectionUpdated", "onNodeActivated", "onNodeClicked", "onNodeDoubleClicked", "onNodeUpdated", "onNodeExpanded",
   "onNodeCollapsed", "onToggleSection", "onMousePress", "onMouseRelease", "onMouseMove", "onMouseWheel", "onMouseDoubleClick", "onKeyPress", "onKeyRelease",
   "onPaint", "onResize", "onMove", "onShow", "onHide", "onEnter", "onLeave", "onGetFocus", "onLoseFocus", "onClose", "onHorizontalScrollPosUpdated",
   "onVerticalScrollPosUpdated" ];

/*
 * The keys that a script gave a control. Those of PixInsight's own are known by
 * a plain control of each kind, and are never read here: to read the width of a
 * button before its window is laid out makes PixInsight forget the least width
 * it was given (all had its style's own, and their texts were cut).
 */
var MLRReportNativeKeys = null;

function MLRReportOwnKeys( object )
{
   if ( MLRReportNativeKeys === null )
   {
      MLRReportNativeKeys = new Set( [ "parent", "window", "dialog", "nextSiblingToFocus", "previousSiblingToFocus", "focusProxy" ] );
      const d = new Dialog;
      const Keys = c => Object.keys( c ).forEach( key => MLRReportNativeKeys.add( key ) );
      Keys( d );
      for ( const kind of [ Control, Frame, GroupBox, Label, PushButton, ToolButton, CheckBox, RadioButton, Edit, TextBox, ComboBox, SpinBox, Slider, TreeBox, ScrollBox ] )
         Keys( new kind( d ) );
   }
   return Object.keys( object ).filter( key => !MLRReportNativeKeys.has( key ) );
}

/*
 * Guards the events of a window's controls and its timers as they are now. log:
 * the session's MLRRunLog; told( error, where ): the window's way to say it
 * (none: nothing), for what comes by itself again and again (a paint) once. The
 * error goes on to PixInsight as without this. Returns how many events are
 * guarded.
 */
function MLRGuardEvents( window, log, told )
{
   let count = 0;
   const seen = new Set;
   const said = new Set;
   const often = [ "onPaint", "onMouseMove", "onResize", "onMove", "onTimeout" ];
   const Guard = ( object, event, where ) =>
   {
      const work = object[event];
      if ( typeof work !== "function" || work.mlrGuarded === true )
         return;
      const f = function()
      {
         try
         {
            return work.apply( this, arguments );
         }
         catch ( x )
         {
            if ( !MLRIsCancel( x ) )
            {
               log.fault( x, where );
               if ( typeof told === "function" && (often.indexOf( event ) < 0 || !said.has( where + x )) )
                  told( x, where );
               said.add( where + x );
            }
            throw x;
         }
      };
      f.mlrGuarded = true;
      object[event] = f;
      ++count;
   };
   const Walk = ( control, name ) =>
   {
      if ( control === null || control === undefined || seen.has( control ) )
         return;
      seen.add( control );
      for ( const event of MLR_REPORT_EVENTS )
         Guard( control, event, name + "." + event );
      for ( const key of MLRReportOwnKeys( control ) )
         if ( control[key] instanceof Timer )
            Guard( control[key], "onTimeout", name + "." + key );
      let k = 0;
      for ( const child of Array.from( control.children || [] ) )
      {
         ++k;
         if ( child instanceof Control && !(child instanceof Dialog) )
            Walk( child, (all.get( child ) || name + "[" + child.constructor.name + " " + k + "]") );
      }
   };
   // the names the window and its panels give their controls, wherever they
   // stand, the shortest first
   const all = new Map;
   let level = [ [ window, "" ] ];
   for ( let depth = 0; depth < 4; ++depth )
   {
      const next = [];
      for ( const [ object, path ] of level )
         for ( const key of MLRReportOwnKeys( object ) )
         {
            const v = object[key];
            if ( v instanceof Control && v !== window && !(v instanceof Dialog) && !all.has( v ) )
            {
               all.set( v, path + key );
               next.push( [ v, path + key + "." ] );
            }
         }
      level = next;
   }
   Walk( window, window.constructor.name );
   return count;
}

/*
 * The windows that a main window opens: each guards itself at the end of its
 * constructor, with the log of the main window that is open (MLRReportOwner);
 * nothing without one. (Until D456 their execute() was wrapped on the class,
 * which did nothing: PixInsight gives every window its own.) Returns the
 * window.
 */
var MLRReportOwner = { log: null, told: null };

function MLRGuardWindow( window )
{
   if ( MLRReportOwner.log !== null )
      MLRGuardEvents( window, MLRReportOwner.log, MLRReportOwner.told );
   return window;
}

/*
 * A main window is built: its events are guarded, and those of the windows it
 * opens; what goes wrong is said by its status line (m_ShowFault()).
 */
function MLRReportGuard( window )
{
   MLRReportOwner.log = window.runLog;
   MLRReportOwner.told = ( x, where ) => window.m_ShowFault( x, where );
   return MLRGuardEvents( window, window.runLog, MLRReportOwner.told );
}

/*
 * The button of a main window.
 */
function MLRReportButton( window )
{
   const b = new PushButton( window );
   b.text = MLR_REPORT_BUTTON_TEXT;
   b.toolTip = MLRTip( MLR_REPORT_BUTTON_TIP );
   b.onClick = () => window.showReport();
   return MLRFitButtonWidth( b );
}

/*
 * What the two smaller windows share with the main one: m_Logged(),
 * m_ShowFault(), showReport(). They have runLog, m_LogDepth, statusLabel,
 * logState() (how all is set: a plain object) and reportImage().
 */
var MLR_REPORT_METHODS = {
   m_Logged( spec, self, args, call )
   {
      return MLRRunLogAction.call( this, spec, self, args, call );
   },

   m_ShowFault( error )
   {
      const text = MLR_REPORT_FAULT + "(" + error + ")";
      this.statusLabel.text = text;
      this.runLog.said( text );
   },

   m_Seen()
   {
      if ( this.m_LogDepth > 0 )
         return;
      // (one change ends where nothing was moved for a while)
      const p = this.runLog.pending;
      if ( p !== null && this.runLog.m_Time() - p.t1 > MLR_RUNLOG_QUIET_S )
         this.runLog.flush();
      this.runLog.seen( this.logState() );
   },

   makeReport()
   {
      return new MLRReportDialog( { script: TITLE, log: this.runLog, state: () => this.logState(), adjust: () => this.logState(),
                                    picture: MLRReportWindowPicture( this ), image: () => this.reportImage() } );
   },

   showReport()
   {
      this.makeReport().execute();
   }
};

/*
 * A window as it is on the screen, or null.
 */
function MLRReportWindowPicture( window )
{
   try
   {
      return window.render();
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * m_Logged() for a window whose state is a plain object (logState()): a button
 * as one action record, with what it changed (MLRRunLogWrap()'s spec).
 */
function MLRRunLogAction( spec, self, args, call )
{
   const log = this.runLog;
   if ( log === undefined || log === null || this.m_LogDepth > 0 )
      return call();
   const name = (typeof spec.name === "function") ? spec.name( self, args ) : spec.name;
   if ( typeof name !== "string" )
      return call();
   log.begin( this.logState() );
   this.m_LogDepth = 1;
   const T = new ElapsedTime;
   let result;
   let error = null;
   try
   {
      result = call();
      return result;
   }
   catch ( x )
   {
      error = x;
      throw x;
   }
   finally
   {
      this.m_LogDepth = 0;
      const seconds = T.value;
      const cancelled = error !== null && MLRIsCancel( error );
      log.finish( changed =>
      {
         const info = (typeof spec.info === "function") ? spec.info( self, args, result ) : ((spec.info !== undefined) ? spec.info : null);
         if ( info === false || (!changed && error === null && spec.always !== true) )
            return null;
         return MLRRunRecordAction( { name, info, seconds: (seconds >= 0.1) ? Math.round( 100*seconds )/100 : 0, cancelled,
                                      error: cancelled ? null : error } );
      }, this.logState() );
      if ( error !== null )
         log.told( error );
   }
}

/*
 * The window. o: script (its name), log (MLRRunLog), state() (a plain object:
 * how all is set), adjust() (what the log compares: the adjust, or logState()),
 * picture (a bitmap of the window as it was, or null), image() ({ view,
 * channels } for the small copy, or null: no image to copy).
 */
var MLRReportDialog = class extends Dialog
{
   constructor( o )
   {
      super();
      this.o = o;
      this.made = null;
      this.windowTitle = "Report a problem";
      const Text = text =>
      {
         const l = new Label( this );
         l.wordWrapping = true;
         l.text = text;
         l.setScaledMinWidth( MLR_REPORT_WIDTH );
         return l;
      };
      const Button = ( text, tip, onClick ) =>
      {
         const b = new PushButton( this );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = onClick;
         return MLRFitButtonWidth( b );
      };
      const Check = ( text, on, tip ) =>
      {
         const c = new CheckBox( this );
         c.text = text;
         c.checked = on;
         c.toolTip = MLRTip( tip );
         return c;
      };
      this.wordsBox = new TextBox( this );
      this.wordsBox.setScaledMinHeight( MLR_REPORT_WORDS_HEIGHT );
      this.wordsBox.toolTip = MLRTip( "Your own words, in any language. For example: \"The reflection to the lower left of the star is still there, " +
                                      "and the one above it is now too dark.\"" );
      this.pictureCheck = Check( "Add a picture of the window", o.picture !== null,
                                 "The window as it was when you pressed Report a problem..., with your image as it is shown there. It says more than many words." );
      this.pictureCheck.enabled = o.picture !== null;
      this.imageCheck = Check( "Add a small copy of the image", false,
                               "Your image itself, much reduced: enough to repeat the search for the reflections on it and to see what goes wrong. " +
                               "The file grows to as much as 24 MB. Your image is not changed." );
      this.imageCheck.enabled = o.image() !== null;
      this.imageCheck.visible = this.imageCheck.enabled;
      this.makeButton = Button( "Make the report", "Writes the file on your desktop and shows it there.", () => this.make() );
      this.makeButton.icon = this.scaledResource( ":/icons/ok.png" );
      MLRSetButtonWidth( this.makeButton, MLRButtonTextWidth( this.makeButton ) + this.logicalPixelsToPhysical( 20 ) );
      this.fileEdit = new Edit( this );
      this.fileEdit.readOnly = true;
      this.fileEdit.toolTip = MLRTip( "The file that was made. Ctrl+C copies where it is." );
      this.showButton = Button( "Show the file", "Shows the file in its folder, ready to drag into the message.", () => this.showFile() );
      this.pageButton = Button( "Open GitHub Issues", "Opens the page for problems and questions in your web browser. You need a GitHub account, which is free. " +
                                "Choose Problem and drag the file into the form.", () => this.openPage() );
      this.runLogButton = Button( "Log Settings...", MLR_RUNLOG_BUTTON_TIP, () =>
      {
         (new MLRRunLogDialog( { runLog: o.log, adjust: o.adjust() } )).execute();
      } );
      this.closeButton = Button( "Close", "Closes this window.", () => this.ok() );
      this.statusText = Text( "" );

      const makeRow = new HorizontalSizer;
      makeRow.spacing = 6;
      makeRow.add( this.makeButton );
      makeRow.add( this.fileEdit, 100 );
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.add( this.showButton );
      buttons.add( this.pageButton );
      buttons.addStretch();
      buttons.add( this.runLogButton );
      buttons.add( this.closeButton );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 8;
      this.sizer.add( Text( MLR_REPORT_TEXT ) );
      this.sizer.add( this.wordsBox, 100 );
      this.sizer.add( this.pictureCheck );
      this.sizer.add( this.imageCheck );
      this.sizer.add( Text( MLR_REPORT_PUBLIC ) );
      this.sizer.add( makeRow );
      this.sizer.add( this.statusText );
      this.sizer.add( buttons );
      this.m_Enable();
      this.userResizable = true;
      this.adjustToContents();
      this.onShow = () =>
      {
         this.wordsBox.hasFocus = true;
      };
   }

   m_Enable()
   {
      this.showButton.enabled = this.made !== null;
      this.fileEdit.enabled = this.made !== null;
   }

   /*
    * Make the report. Returns MLRReportMake()'s result, or null.
    */
   make()
   {
      this.makeButton.enabled = false;
      this.statusText.text = "Making the report ...";
      CoreApplication.processEvents( true );
      const image = this.imageCheck.checked ? this.o.image() : null;
      try
      {
         this.made = MLRReportMake( {
            script: this.o.script, log: this.o.log, state: this.o.state(), adjust: this.o.adjust(), words: this.wordsBox.text,
            picture: this.pictureCheck.checked ? this.o.picture : null,
            view: (image !== null) ? image.view : null, channels: (image !== null) ? image.channels : null } );
      }
      catch ( x )
      {
         this.statusText.text = "The report could not be written: " + ((x !== null && x.message !== undefined) ? x.message : String( x ));
         return null;
      }
      finally
      {
         this.makeButton.enabled = true;
         this.m_Enable();
      }
      const size = this.made.bytes/1048576;
      this.fileEdit.text = MLRRunLogNative( this.made.path );
      this.fileEdit.selectAll();
      this.statusText.text = "The report is ready (" + ((size >= 0.95) ? size.toFixed( 1 ) + " MB" : Math.max( 1, Math.round( this.made.bytes/1024 ) ) + " KB") + "). " +
                             "Press Open GitHub Issues, choose Problem, and drag the file into the form." +
                             ((this.made.notes.length > 0) ? " Not in it: " + this.made.notes.join( ", " ) + "." : "");
      this.showFile();
      return this.made;
   }

   /*
    * (no other program is started where nobody sits at the screen)
    */
   showFile()
   {
      if ( this.made !== null && !CoreApplication.automationMode )
         MLRShowFile( this.made.path );
   }

   openPage()
   {
      if ( !CoreApplication.automationMode && !MLROpenAddress( MLR_REPORT_ADDRESS ) )
         this.statusText.text = "The web browser could not be opened. The page is " + MLR_REPORT_ADDRESS;
   }
};

#endif   // __MLRReportDialog_js

// ----------------------------------------------------------------------------
// EOF MLRReportDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
