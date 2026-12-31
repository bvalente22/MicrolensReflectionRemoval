#engine v8

// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// glow.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D454: the window of MLR FixStarGlow, measured (audit.js) and as pictures; run
 * as main.js.
 */

#define MLR_LIBRARY_MODE
#include "../../../src/MLRFixStarGlow.js"
#include "../../pi/MLRGlowScene.js"
#include "audit.js"

function Assert( ok, text )
{
   if ( !ok )
      throw new Error( text );
}

function Go()
{
   s_AuditOut = Runtime.jsArguments[0];
   s_AuditDir = File.extractDrive( s_AuditOut ) + File.extractDirectory( s_AuditOut );
   MLR_RUNLOG_FOLDER = s_AuditDir + "/runlogs";
   MLR_REPORT_FOLDER = s_AuditDir;
   const s = Scene( "g1_" );
   const view = s.colour.mainView;
   view.id = "masterLight_BIN_1_6248x4176_EXPOSURE_300_00s_RGB_combined_autocrop";
   AuditTry( "glow", () =>
   {
      const dlg = new MLRGlowDialog( view, { auto: false, show: false } );
      dlg.show();
      Audit( dlg, "glow before" );
      dlg.start();
      Audit( dlg, "glow found" );
      const row = dlg.row();
      if ( row !== null && row !== undefined )
      {
         dlg.session.scale = { colourOf: () => ( { ok: true, reason: "", colour: [ 0.52, 1, 1.4 ], error: 0.04, by: "index", G: 2.69, index: -0.39, release: 4, stars: 128 } ) };
         row.photo = null;
         dlg.setValue( "star", "gaia" );
         Audit( dlg, "glow photometry" );
      }
      if ( typeof dlg.statusLabel.setOpen === "function" )
      {
         dlg.statusLabel.setOpen( true );
         Audit( dlg, "glow details" );
      }
      dlg.resize( dlg.minWidth, dlg.minHeight );
      Audit( dlg, "glow least size" );
      AuditEmit( "INFO least " + dlg.minWidth + " x " + dlg.minHeight );
      const S = dlg.panelScroll;
      S.scrollTo( 1e6 );
      Audit( dlg, "glow least size, scrolled down" );
      AuditEmit( "INFO panel " + S.naturalHeight() + " px in " + S.viewport.height + ", at " + S.verticalScrollPosition + " of " + S.maxVerticalScrollPosition );
      const bars = Array.from( S.panel.children ).filter( c => typeof c.toggleSection === "function" );
      bars[1].toggleSection();
      Audit( dlg, "glow one section closed" );
      AuditEmit( "INFO panel " + S.naturalHeight() + " px in " + S.viewport.height + ", window " + dlg.width + " x " + dlg.height );
      bars[1].toggleSection();
      dlg.statusLabel.setOpen( false );
      Audit( dlg, "glow least size, details closed" );
      AuditTry( "glow report", () =>
      {
         const w = dlg.makeReport();
         w.show();
         Audit( w, "glow report" );
         w.hide();
      } );
      dlg.hide();
   } );
   for ( const w of ImageWindow.windows )
      w.forceClose();
   AuditEmit( "DONE 0 failed" );
}

Go();

// ----------------------------------------------------------------------------
// EOF glow.js - Released 2026-12-31
// ----------------------------------------------------------------------------
