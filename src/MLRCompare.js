// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCompare.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#engine v8

#feature-id    MLRCompare : MLR > MLR Compare

#feature-icon  @script_icons_dir/MicrolensReflectionRemoval.svg

#feature-info  Makes an animated picture (WebP or GIF) or a WebM video of open images, to show \
   how well a correction worked: before, after, and the correction alone. The \
   images can be linear or stretched, grey or in colour, and of different \
   sizes. Each frame has its own time, can show the name of its file, and can \
   be shown without its stars.<br/>

#define VERSION "1.0.46"
#define TITLE   "MLR Compare"
#define MLR_BUILD ""

CoreApplication.ensureMinimumVersion( 1, 9, 6 );

#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>

#include "core/MLRAnimContrast.js"
#include "core/MLRAnimFrames.js"
#include "core/MLRAnimGif.js"
#include "core/MLRAnimWebM.js"
#include "core/MLRAnimWebP.js"

#ifndef MLR_CORE_ONLY

#include "ui/MLRCompareDialog.js"

function main()
{
   if ( CoreApplication.automationMode )
   {
      console.warningln( TITLE + ": this script needs its window." );
      return;
   }
   if ( ImageWindow.windows.length === 0 )
   {
      (new MessageBox( "Open the images to compare, for example the one before and the one after the correction, and run the script again.",
                       TITLE, StdIcon_Information, StdButton_Ok )).execute();
      return;
   }
   const dialog = new MLRCompareDialog();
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
// EOF MLRCompare.js - Released 2027-01-01
// ----------------------------------------------------------------------------
