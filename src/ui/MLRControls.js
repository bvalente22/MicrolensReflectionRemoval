// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRControls.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.33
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
 * D445: a tooltip in lines of at most MLR_TIP_COLUMNS characters, about 600
 * pixels on the owner's screen. PixInsight does not break the lines of one, and
 * a sentence or two reached across the whole monitor. Every tooltip is set
 * through this (tips.test.js); its own line breaks stay. A word that is longer, as
 * a path or an address, is cut after one of its marks. Lines that fit are left
 * alone, so a text may come through twice.
 */
#define MLR_TIP_COLUMNS           75

function MLRTip( text )
{
   const out = [];
   for ( const line of ((text === undefined || text === null) ? "" : String( text )).split( "\n" ) )
   {
      let rest = line;
      while ( rest.length > MLR_TIP_COLUMNS )
      {
         const space = rest.lastIndexOf( " ", MLR_TIP_COLUMNS );
         let at = space;
         if ( rest.substring( 0, Math.max( 0, space ) ).trim().length === 0 )
         {
            at = MLR_TIP_COLUMNS;
            for ( let k = MLR_TIP_COLUMNS; k > MLR_TIP_COLUMNS/2; --k )
               if ( "\x2f\\&?_-,;.".indexOf( rest.charAt( k - 1 ) ) >= 0 )
               {
                  at = k;
                  break;
               }
         }
         out.push( rest.substring( 0, at ).replace( / +$/, "" ) );
         rest = rest.substring( at ).replace( /^ +/, "" );
      }
      out.push( rest );
   }
   return out.join( "\n" );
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
// EOF MLRControls.js - Released 2026-12-30
// ----------------------------------------------------------------------------
