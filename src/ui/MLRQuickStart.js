// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRQuickStart.js - Released 2026-12-31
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
 * The quick start in a window of its own (D385; the owner, 2026-12-28), in
 * PixInsight's web view: what Help shows where the tool's page is not installed
 * in PixInsight's documentation, and while a search runs (D388). The dialog opens it with open(), which returns at
 * once, so that a detection in progress goes on; while it is open PixInsight
 * takes no input for the dialog behind it (measured: every second window of a
 * script is modal to the first). Closed, it is kept and opens again at the
 * same place. MLR FixStarGlow's Help shows its own page in it (D408).
 */

#ifndef __MLRQuickStart_js
#define __MLRQuickStart_js

#include <pjsr/TextAlign.jsh>

#define MLR_QUICK_START_WIDTH    820   // the window's size where the screen allows it (logical px)
#define MLR_QUICK_START_HEIGHT   860

/*
 * Whether PixInsight's documentation has the page of a script, named by its
 * feature id, and showing it. For a script PixInsight lists among its feature
 * scripts but has no page for, browseScriptDocumentation() opens an empty
 * browser window (seen in M13), so it is called only when the page is there.
 */
function MLRScriptPageInstalled( id )
{
   return File.exists( CoreApplication.docDirPath + "/scripts/" + id + "/" + id + ".html" );
}

function MLRBrowseScriptPage( id )
{
   return Dialog.browseScriptDocumentation( id ) !== false;
}

/*
 * page: the HTML text; name: what the window's title calls it.
 */
var MLRQuickStartWindow = class extends Dialog
{
   constructor( page, name )
   {
      super();
      this.windowTitle = name + " | " + TITLE + " " + VERSION;
      this.loaded = false;
      this.web = new WebView( this );
      this.web.setScaledMinSize( 420, 260 );
      this.web.onLoadFinished = ( ok ) =>
      {
         this.loaded = ok === true;
      };
      this.note = new Label( this );
      this.note.text = "Close this window to go on with the tool.";
      this.note.toolTip = MLRTip( "The guide to every control comes with the tool from its update repository: Help then opens it in PixInsight's documentation." );
      this.note.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.closeButton = new PushButton( this );
      this.closeButton.text = "Close";
      this.closeButton.toolTip = MLRTip( "Close this window. Help opens it again at this place." );
      this.closeButton.icon = this.scaledResource( ":/icons/close.png" );
      this.closeButton.defaultButton = true;
      this.closeButton.onClick = () =>
      {
         this.ok();
      };
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.add( this.note );
      buttons.addStretch();
      buttons.add( this.closeButton );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( this.web, 100 );
      this.sizer.add( buttons );
      this.userResizable = true;
      this.adjustToContents();
      const room = this.availableScreenRect;
      this.resize( Math.min( this.logicalPixelsToPhysical( MLR_QUICK_START_WIDTH ), Math.round( 0.9*room.width ) ),
                   Math.min( this.logicalPixelsToPhysical( MLR_QUICK_START_HEIGHT ), Math.round( 0.85*room.height ) ) );
      this.web.setHTML( page );
   }
};

#endif   // __MLRQuickStart_js

// ----------------------------------------------------------------------------
// EOF MLRQuickStart.js - Released 2026-12-31
// ----------------------------------------------------------------------------
