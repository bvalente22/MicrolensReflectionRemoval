// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCorrectedDialog.js - Released 2027-01-01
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
 * D394 (the owner, 2026-12-28; design 7.86): what is said when the script is
 * started on an image that it has corrected already, with the name of the
 * image that one was made from, where it is found.
 *
 *    MLRAskCorrected( view )     the view to work on: view itself (not
 *                                corrected, or the user goes on with it), or
 *                                the original's; null: Cancel
 */

#ifndef __MLRCorrectedDialog_js
#define __MLRCorrectedDialog_js

#include "../pi/MLRFindOriginal.js"

function MLRCorrectedText( id, before )
{
   return id + " has already been corrected by this tool (version " + before.version + "). Correcting it again measures only what " +
          "the first correction left, and can take off too much. Start from the image as it was before the correction.";
}

/*
 * file: the corrected image's own.
 */
function MLROriginalText( found, file )
{
   if ( found === null )
      return "The original was not found, neither among the open images nor beside this image's file. Open it and start the script on it, " +
             "or undo the correction if you have just made it.";
   if ( found.where === "open" )
      return "The original seems to be " + found.id + ", which is open.";
   const name = File.extractName( found.file ) + File.extractExtension( found.file );
   if ( MLRSetUpSameFile( found.file, file ) )
      return "The file it was opened from, " + name + ", still has the image without the correction.";
   return "The original seems to be the file " + name + ((found.where === "folder") ? ", in the same folder." : ", which you used in the last session.");
}

var MLRCorrectedDialog = class extends Dialog
{
   constructor( id, before, found, file )
   {
      super();
      const self = this;
      // "original", "continue", or "" for Cancel and the Escape key
      this.answer = "";
      this.windowTitle = "This image is already corrected";
      const Line = text =>
      {
         const l = new Label( this );
         l.wordWrapping = true;
         l.text = text;
         l.setScaledMinWidth( 480 );
         return l;
      };
      const Button = ( text, tip, answer ) =>
      {
         const b = new PushButton( this );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            self.answer = answer;
            if ( answer === "" )
               self.cancel();
            else
               self.ok();
         };
         return b;
      };
      this.text = Line( MLRCorrectedText( id, before ) );
      this.originalText = Line( MLROriginalText( found, file ) );
      this.originalButton = (found === null) ? null :
         Button( "Use the original", "Start with the original instead" + ((found.where !== "open") ? "; it is opened for you" : "") +
                 ". The corrected image stays as it is.", "original" );
      this.continueButton = Button( "Continue with this image", "Correct this image once more, for example for a second star that was left out " +
                                    "the first time.", "continue" );
      this.cancelButton = Button( "Cancel", "Close the script and change nothing.", "" );
      ((this.originalButton !== null) ? this.originalButton : this.cancelButton).defaultButton = true;
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.addStretch();
      if ( this.originalButton !== null )
         buttons.add( this.originalButton );
      buttons.add( this.continueButton );
      buttons.add( this.cancelButton );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 8;
      this.sizer.add( this.text );
      this.sizer.add( this.originalText );
      this.sizer.addSpacing( 4 );
      this.sizer.add( buttons );
      this.adjustToContents();
   }
};

/*
 * ask: given instead of the window (the tests): ( window ) => its answer.
 */
function MLRAskCorrected( view, ask )
{
   const before = MLRCorrectedBefore( view );
   if ( before === null )
      return view;
   const main = view.isPreview ? view.window.mainView : view;
   const found = MLRFindOriginal( main );
   const d = new MLRCorrectedDialog( main.id, before, found, String( main.window.filePath || "" ) );
   if ( typeof ask === "function" )
      d.answer = ask( d );
   else
      d.execute();
   if ( d.answer === "continue" )
      return view;
   if ( d.answer !== "original" )
      return null;
   const original = MLROpenOriginal( found );
   if ( original === null && typeof ask !== "function" )
      (new MessageBox( "The original could not be opened. Open it yourself and start the script again.", d.windowTitle,
                       StdIcon_Warning, StdButton_Ok )).execute();
   return original;
}

#endif   // __MLRCorrectedDialog_js

// ----------------------------------------------------------------------------
// EOF MLRCorrectedDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
