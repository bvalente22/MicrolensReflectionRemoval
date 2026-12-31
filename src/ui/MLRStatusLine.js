// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRStatusLine.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.36
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The status line under the preview (D350, design 7.63; the owner,
 * 2026-12-27: "too much text-based details are on the screen at once"): one
 * short sentence or two, always in view, and everything a detection has to
 * tell in a fold below them, Details, closed at first.
 *
 * - text: what the dialog says now, as a plain label's text. One line is
 *   shown whole and leaves the last detection's details as they are; of more
 *   lines the first is shown, and all of them are the details;
 * - setResult( short, text ): a detection's result: short in view, text in
 *   the fold (and what the property text returns);
 * - clearDetails(): a new detection starts.
 */

#ifndef __MLRStatusLine_js
#define __MLRStatusLine_js

#include <pjsr/FocusStyle.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/TextAlign.jsh>

#define MLR_STATUS_ROWS             2     // the rows always kept for the short text: the preview above keeps its size
#define MLR_STATUS_LONGEST          300   // characters; a longer line is cut at a sentence, whole in the fold
#define MLR_STATUS_DETAILS_HEIGHT   130   // the fold's height (logical px); it scrolls

/*
 * The part of a line that is always in view: the whole of a short one, else
 * its first sentences, as many as fit in MLR_STATUS_LONGEST characters.
 */
function MLRStatusShort( line )
{
   if ( line.length <= MLR_STATUS_LONGEST )
      return line;
   const head = line.substring( 0, MLR_STATUS_LONGEST - 1 );
   const end = head.lastIndexOf( ". " );
   return ((end > 0) ? head.substring( 0, end + 1 ) : head.substring( 0, Math.max( head.lastIndexOf( " " ), 1 ) )) + " \u2026";
}

var MLRStatusLine = class extends Control
{
   constructor( parent )
   {
      super( parent );
      this.m_Text = "";
      this.details = "";
      this.open = false;
      this.onSaid = null;        // told every text, whole (D449: the run log)
      const self = this;

      this.label = new Label( this );
      this.label.wordWrapping = true;
      this.label.frameStyle = FrameStyle_Box;
      this.label.margin = 4;
      this.label.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.label.setMinHeight( MLR_STATUS_ROWS*this.font.lineSpacing + this.logicalPixelsToPhysical( 12 ) );

      // (the icons of the panel's folds)
      this.button = new PushButton( this );
      this.button.text = "Details";
      this.button.icon = this.scaledResource( ":/process-interface/expand-vert.png" );
      this.button.focusStyle = FocusStyle_NoFocus;
      this.button.toolTip = MLRTip( "Show or hide everything the last search has to say: each pattern with its place and strength, what " +
                            "was tried, notes and warnings." );
      this.button.enabled = false;
      this.button.onClick = function()
      {
         self.toggle();
      };

      this.box = new TextBox( this );
      this.box.readOnly = true;
      this.box.setScaledFixedHeight( MLR_STATUS_DETAILS_HEIGHT );
      this.box.toolTip = MLRTip( "The details of the last search. Details hides them again." );
      this.box.visible = false;

      const row = new HorizontalSizer;
      row.spacing = 6;
      row.add( this.label, 100 );
      row.add( this.button );
      this.sizer = new VerticalSizer;
      this.sizer.spacing = 4;
      this.sizer.add( row );
      this.sizer.add( this.box );
   }

   get text()
   {
      return this.m_Text;
   }

   set text( text )
   {
      const first = text.split( "\n" )[0];
      const short = MLRStatusShort( first );
      this.m_Text = text;
      if ( this.onSaid !== null )
         this.onSaid( text );
      if ( short !== text )
         this.m_SetDetails( text );
      this.m_ShowShort( short );
   }

   setResult( short, text )
   {
      this.m_Text = text;
      if ( this.onSaid !== null )
         this.onSaid( text );
      this.m_SetDetails( text );
      this.m_ShowShort( MLRStatusShort( short ) );
   }

   clearDetails()
   {
      this.m_SetDetails( "" );
   }

   /*
    * The fold opened or closed. The preview above gives or takes the room.
    */
   toggle()
   {
      this.setOpen( !this.open );
   }

   setOpen( on )
   {
      this.open = on === true;
      this.box.visible = this.open;
      this.button.icon = this.scaledResource( this.open ? ":/process-interface/contract-vert.png" : ":/process-interface/expand-vert.png" );
   }

   m_ShowShort( short )
   {
      this.label.text = short;
      this.label.toolTip = MLRTip( (short.length > 0) ? short : "What the tool found, and what to do next." );
   }

   m_SetDetails( text )
   {
      if ( text === this.details )
         return;
      this.details = text;
      // (a text box reads marks between < and >)
      this.box.text = (text.indexOf( "<" ) >= 0) ? "<raw>" + text + "</raw>" : text;
      this.button.enabled = text.length > 0 || this.open;
   }
};

#endif   // __MLRStatusLine_js

// ----------------------------------------------------------------------------
// EOF MLRStatusLine.js - Released 2026-12-31
// ----------------------------------------------------------------------------
