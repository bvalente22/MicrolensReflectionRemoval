// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFixStarGlow.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.40
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#engine v8

// The menu sorts its entries by the codes of their characters: "&" (the letter
// after it opens the entry from the keyboard) puts this one second.
#feature-id    MLRFixStarGlow : MLR > MLR &FixStarGlow

#feature-icon  @script_icons_dir/MicrolensReflectionRemoval.svg

#feature-info  Evens out the colour of the glow around a bright star in a \
   linear colour image. MicroLensReflection Removal corrects the ghosts of each \
   filter on its own, and what is left differs from filter to filter, so the \
   combined image can have a glow with green or purple parts. The script finds \
   the corrected stars, evens out the glow of each, and brings it to the star's \
   own colour: by photometry with PixInsight's Gaia databases, or as measured \
   close to the star.<br/>

#define VERSION "1.0.40"
#define TITLE   "MLR FixStarGlow"
#define MLR_BUILD ""

CoreApplication.ensureMinimumVersion( 1, 9, 6 );

#include "core/MLRGlow.js"
#include "core/MLRGlowStars.js"
#include "core/MLRStarColour.js"

#ifndef MLR_CORE_ONLY

#include "ui/MLRGlowDialog.js"

/*
 * Without the window: on a process icon's target, with the stars and values
 * the icon carries; without an icon, every corrected star with the defaults.
 */
function MLRGlowRunHeadless( view, inPlace )
{
   const session = new MLRGlowSession( view );
   const fault = session.fault();
   if ( fault.length > 0 )
   {
      console.warningln( "<end><cbr>" + TITLE + ": " + fault );
      return null;
   }
   session.find();
   const saved = MLRGlowImportParameters();
   if ( saved !== null )
      MLRGlowImportRows( session, saved );
   for ( const row of session.rows )
      if ( row.used )
      {
         session.measure( row );
         console.writeln( "<end><cbr>" + TITLE + ": " + ((row.glow !== null) ? MLRGlowResultText( row.id, row.glow ) + " " +
                          MLRGlowColourText( row.glow, row.settings, row.photo ) : row.id + ": " + row.fault) );
      }
   if ( session.items().length === 0 )
   {
      console.warningln( "<end><cbr>" + TITLE + ": no star to correct; the image is unchanged." );
      return null;
   }
   return session.write( { inPlace } );
}

function main()
{
   if ( Parameters.isViewTarget )
   {
      MLRGlowRunHeadless( Parameters.targetView, true );
      return;
   }
   const window = ImageWindow.activeWindow;
   const Say = text =>
   {
      if ( CoreApplication.automationMode )
         console.warningln( TITLE + ": " + text );
      else
         (new MessageBox( text, TITLE, StdIcon_Error, StdButton_Ok )).execute();
   };
   if ( window.isNull )
   {
      Say( "Open the linear colour image made from the corrected red, green and blue images, and run the script again." );
      return;
   }
   if ( CoreApplication.automationMode )
   {
      MLRGlowRunHeadless( window.currentView, false );
      return;
   }
   const fault = (new MLRGlowSession( window.currentView )).fault();
   if ( fault.length > 0 )
   {
      Say( fault );
      return;
   }
   const dialog = new MLRGlowDialog( window.currentView, { saved: MLRGlowImportParameters() } );
   try
   {
      dialog.execute();
   }
   finally
   {
      dialog.endRunLog();
   }
}

#endif   // MLR_CORE_ONLY

#ifndef MLR_LIBRARY_MODE
main();
#endif

// ----------------------------------------------------------------------------
// EOF MLRFixStarGlow.js - Released 2026-12-31
// ----------------------------------------------------------------------------
