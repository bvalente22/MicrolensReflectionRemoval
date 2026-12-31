#engine v8

// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// compare.js - Released 2026-12-31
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
 * D454: the window of MLR Compare, measured (audit.js) and as pictures; run as
 * main.js.
 */

#define MLR_LIBRARY_MODE
#include "../../../src/MLRCompare.js"
#include "audit.js"

function Plane( w, h, ghost )
{
   const a = new Float32Array( w*h );
   let s = 7;
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         s = (s*1103515245 + 12345) & 0x7fffffff;
         const r = Math.hypot( x - 430, y - 360 );
         const g = Math.hypot( x - 630, y - 300 );
         a[y*w + x] = Math.min( 1, 0.002*(1 + 0.1*(s/0x7fffffff - 0.5)) + 0.8/(1 + Math.pow( r/6, 3 )) + ((g < 150 && g > 60) ? ghost : 0) );
      }
   return a;
}

function NewWindow( id, w, h, planes )
{
   const window = new ImageWindow( w, h, planes.length, 32, true, planes.length > 1, id );
   window.mainView.beginProcess( UndoFlag_NoSwapFile );
   for ( let c = 0; c < planes.length; ++c )
      window.mainView.image.setSamples( planes[c], new Rect( w, h ), c );
   window.mainView.endProcess();
   return window;
}

function Go()
{
   s_AuditOut = Runtime.jsArguments[0];
   s_AuditDir = File.extractDrive( s_AuditOut ) + File.extractDirectory( s_AuditOut );
   MLR_RUNLOG_FOLDER = s_AuditDir + "/runlogs";
   MLR_REPORT_FOLDER = s_AuditDir;
   const L = "masterLight_BIN_1_6248x4176_EXPOSURE_300_00s_FILTER_Ha_mono_autocrop";
   NewWindow( L, 900, 700, [ Plane( 900, 700, 0.0004 ) ] );
   NewWindow( L + "_mlr", 900, 700, [ Plane( 900, 700, 0 ) ] );
   for ( const k of [ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ] )
      NewWindow( "Image" + k, 300, 200, [ Plane( 300, 200, 0 ) ] );
   AuditTry( "compare", () =>
   {
      const dlg = new MLRCompareDialog( { auto: false } );
      dlg.show();
      Audit( dlg, "compare before" );
      dlg.start();
      Audit( dlg, "compare opened" );
      dlg.addImages( [ L, L + "_mlr" ] );
      dlg.refresh();
      Audit( dlg, "compare two images" );
      dlg.resize( dlg.minWidth, dlg.minHeight );
      Audit( dlg, "compare least size" );
      AuditEmit( "INFO " + Object.keys( dlg ).filter( k => /Combo|Button|Check/.test( k ) ).join( " " ) );
      const fc = dlg.formatCombo;
      if ( fc !== undefined )
         for ( let k = 0; k < fc.numberOfItems; ++k )
         {
            fc.currentItem = k;
            if ( typeof fc.onItemSelected === "function" )
               fc.onItemSelected( k );
            Audit( dlg, "compare format " + fc.itemText( k ) );
         }
      AuditTry( "compare report", () =>
      {
         const w = dlg.makeReport();
         w.show();
         Audit( w, "compare report" );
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
// EOF compare.js - Released 2026-12-31
// ----------------------------------------------------------------------------
