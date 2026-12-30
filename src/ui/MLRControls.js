// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRControls.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.29
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Small helpers for the controls of every window of the tool (D375: apart
 * from MLRDialog.js, so that MLR FixStarGlow has them without that window).
 */

#ifndef __MLRControls_js
#define __MLRControls_js

/*
 * The owner's request (2026-12-02): a button's text is never cut. A
 * PushButton's least width is the width of the widest of its texts in its
 * own font, plus the frame and the margins that a PushButton draws
 * (MLR_DIALOG_BUTTON_PAD logical pixels), so that no sizer can shrink it
 * below its text. texts: the other texts the button shows at run time (none:
 * its text alone). Used by the dialog and by the panels it includes. Returns
 * the button.
 */
#define MLR_DIALOG_BUTTON_PAD     24

function MLRFitButtonWidth( button, texts )
{
   const all = [ button.text ].concat( texts || [] );
   const w = all.reduce( ( m, t ) => Math.max( m, button.font.width( t ) ), 0 );
   button.setMinWidth( w + button.logicalPixelsToPhysical( MLR_DIALOG_BUTTON_PAD ) );
   return button;
}

/*
 * The lines a word-wrapped text takes at a width (physical px).
 */
function MLRWrappedLines( font, text, width )
{
   let lines = 1;
   let w = 0;
   for ( const word of text.split( " " ) )
   {
      const ww = font.width( word + " " );
      if ( w > 0 && w + ww > width )
      {
         ++lines;
         w = 0;
      }
      w += ww;
   }
   return lines;
}

/*
 * The width a button needs for its current text by the rule above.
 */
function MLRButtonTextWidth( button )
{
   return button.font.width( button.text ) + button.logicalPixelsToPhysical( MLR_DIALOG_BUTTON_PAD );
}

/*
 * Seconds as m:ss (h:mm:ss from an hour).
 */
function MLRFormatElapsed( seconds )
{
   const s = Math.max( 0, Math.floor( seconds ) );
   const h = Math.floor( s/3600 );
   const m = Math.floor( (s % 3600)/60 );
   const ss = s % 60;
   const two = v => ((v < 10) ? "0" : "") + v;
   return (h > 0) ? h + ":" + two( m ) + ":" + two( ss ) : m + ":" + two( ss );
}

#endif   // __MLRControls_js

// ----------------------------------------------------------------------------
// EOF MLRControls.js - Released 2026-12-29
// ----------------------------------------------------------------------------
