// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRLoadDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.37
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The window of [Load settings...] (milestone M12; design 7.38 point 4,
 * D262): the last session kept in Settings and the tool's process icons on
 * the workspace, one choice each, [Load] and [Cancel]. It only chooses; the
 * dialog loads (MLRDialog.loadSettings()). An icon is read, never executed.
 *
 *    const w = new MLRLoadDialog( dialog, last, icons );
 *    const choice = w.ask();   // { kind: "last" }, { kind: "icon", id }, or null
 */

#ifndef __MLRLoadDialog_js
#define __MLRLoadDialog_js

#include <pjsr/TextAlign.jsh>

var MLR_LOAD_WINDOW_TEXT =
   "Loading replaces the adjustments made in this session. A reflection's own values are kept only where its " +
   "pattern is found in this image as it was there.";

var MLR_LOAD_NOTHING_TEXT = "Nothing to load: no last session and no icon of this tool on the workspace.";

/*
 * The line of the last session: "Last session: Ha_master, 5832 x 4375,
 * 2026-12-06 14:02, applied".
 */
function MLRLoadLastText( last )
{
   return "Last session: " + last.image.id + ", " + last.image.width + " x " + last.image.height + ", " + last.time + ", " +
          (last.applied ? "applied" : "not applied");
}

/*
 * The line of an icon: "Icon MLR_Ha_master (made by version 1.0.0)".
 */
function MLRLoadIconText( icon )
{
   return "Icon " + icon.id + ((icon.version.length > 0) ? " (made by version " + icon.version + ")" : "");
}

var MLRLoadDialog = class extends Dialog
{
   /*
    * last: the last session's record (MLRPersistenceLoadLast()) or null;
    * icons: MLRPersistenceIcons().
    */
   constructor( parent, last, icons )
   {
      super();
      const self = this;
      this.windowTitle = "Load settings";
      this.choices = [];
      this.radios = [];
      if ( last !== null && last !== undefined )
      {
         this.choices.push( { kind: "last" } );
         this.m_AddRadio( MLRLoadLastText( last ), "Bring back the adjustments of the last session of this tool, on " +
                          last.image.id + " (" + (last.applied ? "applied" : "closed without Apply") + ")." );
      }
      for ( const icon of (icons || []) )
      {
         this.choices.push( { kind: "icon", id: icon.id } );
         this.m_AddRadio( MLRLoadIconText( icon ), "Bring back the adjustments kept in the process icon " + icon.id +
                          ". The icon is only read, not run." );
      }
      if ( this.radios.length > 0 )
         this.radios[0].checked = true;

      const text = new Label( this );
      text.wordWrapping = true;
      text.text = (this.radios.length > 0) ? MLR_LOAD_WINDOW_TEXT : MLR_LOAD_NOTHING_TEXT;
      text.setScaledMinWidth( 480 );

      this.loadButton = new PushButton( this );
      this.loadButton.text = "Load";
      this.loadButton.toolTip = MLRTip( "Replace this session's adjustments with the chosen ones. The image is not changed until " +
                                "you press Apply." );
      this.loadButton.enabled = this.radios.length > 0;
      this.loadButton.onClick = function()
      {
         self.ok();
      };
      const cancel = new PushButton( this );
      cancel.text = "Cancel";
      cancel.toolTip = MLRTip( "Close this window without loading anything." );
      cancel.onClick = function()
      {
         self.cancel();
      };
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.addStretch();
      buttons.add( this.loadButton );
      buttons.add( cancel );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      for ( const r of this.radios )
         this.sizer.add( r );
      this.sizer.add( text );
      this.sizer.add( buttons );
      this.adjustToContents();
      MLRGuardWindow( this );
   }

   m_AddRadio( text, tip )
   {
      const r = new RadioButton( this );
      r.text = text;
      r.toolTip = MLRTip( tip );
      this.radios.push( r );
   }

   /*
    * The choice ticked now, or null.
    */
   choice()
   {
      for ( let k = 0; k < this.radios.length; ++k )
         if ( this.radios[k].checked )
            return this.choices[k];
      return null;
   }

   /*
    * Shows the window; returns the choice on [Load], null on [Cancel].
    */
   ask()
   {
      return this.execute() ? this.choice() : null;
   }
};

#endif   // __MLRLoadDialog_js

// ----------------------------------------------------------------------------
// EOF MLRLoadDialog.js - Released 2026-12-31
