// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRControls.js - Released 2026-12-31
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
   return MLRSetButtonWidth( button, w + button.logicalPixelsToPhysical( MLR_DIALOG_BUTTON_PAD ) );
}

/*
 * D455: a button's least width (physical px), or with fixed its only one, kept
 * with the button. PixInsight gives a button its style's own widths again when
 * it styles it anew, as it does when the screen changes while a window opens:
 * all were then as wide as the widest style, and rows of them lay over each
 * other. MLRKeepButtonWidths() sets the kept ones of a window again; each main
 * window calls it when it is shown.
 */
function MLRSetButtonWidth( button, width, fixed )
{
   button.mlrWidth = [ width, fixed === true ];
   if ( fixed === true )
      button.setFixedWidth( width );
   else
      button.setMinWidth( width );
   return button;
}

function MLRKeepButtonWidths( control )
{
   for ( const c of Array.from( control.children || [] ) )
      if ( c instanceof PushButton )
      {
         if ( Array.isArray( c.mlrWidth ) )
            MLRSetButtonWidth( c, c.mlrWidth[0], c.mlrWidth[1] );
      }
      else if ( c instanceof Control && !(c instanceof Dialog) )
         MLRKeepButtonWidths( c );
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
 * text in lines of at most width physical pixels in font, broken at spaces;
 * its own line breaks stay. A number stays with its "%". Returns the lines.
 */
function MLRWrapText( font, text, width )
{
   const out = [];
   for ( const own of String( text ).split( "\n" ) )
   {
      let line = "";
      for ( const word of own.split( " " ) )
         if ( line === "" )
            line = word;
         else if ( word.charAt( 0 ) === "%" || font.width( line + " " + word ) <= width )
            line += " " + word;
         else
         {
            out.push( line );
            line = word;
         }
      out.push( line );
   }
   return out;
}

/*
 * A name of at most MLR_SHORT_NAME characters for a control in a row: a longer
 * one, such as WBPP gives, loses its middle. The control's tooltip has it whole.
 */
#define MLR_SHORT_NAME            22

function MLRShortName( name )
{
   const n = String( name );
   if ( n.length <= MLR_SHORT_NAME )
      return n;
   const tail = Math.floor( (MLR_SHORT_NAME - 3)/2 );
   return n.substring( 0, MLR_SHORT_NAME - 3 - tail ) + "..." + n.substring( n.length - tail );
}

/*
 * The same for a control with a given room: as much of the name as fits in
 * width physical px, its middle left out where it does not.
 */
function MLRFitName( font, name, width )
{
   const n = String( name );
   if ( font.width( n ) <= width )
      return n;
   let keep = n.length - 1;
   const Cut = k => n.substring( 0, k - (k >> 1) ) + "..." + n.substring( n.length - (k >> 1) );
   while ( keep > 2 && font.width( Cut( keep ) ) > width )
      --keep;
   return Cut( keep );
}

/*
 * A list's columns as wide as what stands in them (D454), but the last one no
 * wider than the list leaves (width physical px in all): a long text there
 * loses its middle, and no bar lies over the rows.
 */
#define MLR_LIST_BAR              22    // the list's own scroll bar and frame (logical px)

function MLRFitColumns( tree, width )
{
   const last = tree.numberOfColumns - 1;
   let room = width - tree.logicalPixelsToPhysical( MLR_LIST_BAR );
   for ( let k = 0; k <= last; ++k )
   {
      tree.adjustColumnWidthToContents( k );
      if ( k < last )
         room -= tree.columnWidth( k );
   }
   if ( tree.columnWidth( last ) > room )
      tree.setColumnWidth( last, Math.max( room, tree.logicalPixelsToPhysical( 30 ) ) );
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
// EOF MLRControls.js - Released 2026-12-31
// ----------------------------------------------------------------------------
