// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFiltersDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.40
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The window of Other filters: [Choose...] (D313; design 7.47): the open
 * images, each with a box; those of another size are listed but cannot be
 * ticked, unless they and the image know where on the sky they are (D328). It
 * only chooses.
 *
 *    const w = new MLRFiltersDialog( list, chosen, field );
 *    const ids = w.ask();      // [ id ], or null on Cancel
 *
 * MLRAskFilters( view, chosen ) asks, and again after pictures were opened
 * from it, from files or from the public surveys (MLRSurveysDialog).
 */

#ifndef __MLRFiltersDialog_js
#define __MLRFiltersDialog_js

#include "../pi/MLRSurveyFetch.js"
#include "MLRSurveysDialog.js"

var MLR_FILTERS_WINDOW_TEXT =
   "Tick the masters of this same target taken through other filters. They must be registered to this image, as WBPP " +
   "leaves them, and open in PixInsight. The nebula they share with this image is worked out from them and set aside " +
   "while the pattern is measured, so that faint reflections stand out. Your images are only read, and the nebula stays " +
   "in the corrected image.\n\n" +
   "Three or more work best: two broadband masters and a narrowband one of another colour (H-alpha for OIII, OIII for " +
   "H-alpha and SII). H-alpha, NII and SII are too alike to help each other, unless that master has been corrected first.\n\n" +
   "A picture of this field by another telescope works as well, of any size, when it and this image are plate solved: it has " +
   "none of these reflections. Survey pictures... downloads some of this field; Open files... opens those you have.";

var MLR_FILTERS_NOTHING_TEXT =
   "No other image is open. Open files... opens the masters of this target taken through other filters, registered to this " +
   "one, or plate solved pictures of this field by another telescope. Survey pictures... downloads some of this field.";

var MLR_FILTERS_NOT_SOLVED_TEXT =
   "This image is not plate solved. Survey pictures... first finds its place on the sky, on a copy, which takes some seconds. The " +
   "image itself is not changed.";

// D461: reason: MLRSolveView()'s
var MLRFiltersFailedText = reason => "Survey pictures cannot be used: this image is not plate solved, and solving a copy of it failed: " + reason +
   ". Close the script, solve the image (Script > Astrometry > ImageSolver) and start again.";

// D454: with more images than this the list of them scrolls, so that the
// buttons stay on a small screen
#define MLR_FILTERS_ROWS   16

var MLR_FILTERS_NO_SURVEY_TEXT = "Survey pictures cannot be used: none of the public surveys has this part of the sky.";

function MLRFiltersRowText( q )
{
   return q.id + ((q.filter.length > 0 && q.filter !== q.id) ? "   (" + q.filter + ")" : "") +
          (q.usable ? (q.close ? "   - too near this image's own colour" : (q.solved ? "   - placed by its sky coordinates" : "")) :
                      ((q.reason.indexOf( "it shows" ) === 0) ? "   - " + q.reason : "   - another size: " + q.reason));
}

var MLRFiltersDialog = class extends Dialog
{
   /*
    * list: MLROtherFilterViews(); chosen: the ids ticked at first; with
    * none, those that are likely to help (a known filter, not too near).
    * field: the image's place on the sky, or null; Solve (D461): called when
    * survey pictures are asked for without one: { field, reason }.
    */
   constructor( list, chosen, field, clear, Solve )
   {
      super();
      const self = this;
      this.windowTitle = "Other filters of this target";
      // the files opened from here: the caller asks again with them
      this.opened = null;
      const ticked = (chosen || []).filter( id => list.some( q => q.usable && q.id === id ) );
      this.list = list;
      this.listScroll = (list.length > MLR_FILTERS_ROWS) ? new ScrollBox( this ) : null;
      this.listRows = (this.listScroll !== null) ? new Control( this.listScroll.viewport ) : this;
      this.boxes = list.map( q =>
      {
         const b = new CheckBox( this.listRows );
         b.text = MLRFiltersRowText( q );
         b.enabled = q.usable;
         b.checked = q.usable && ((ticked.length > 0) ? ticked.indexOf( q.id ) >= 0 : (q.other || (q.known && !q.close)));
         b.toolTip = MLRTip( q.usable ? (q.close ? "Its reflections lie almost where this image's do, so they would be taken for nebula. " +
                                           "Tick it only when it has been corrected already." :
                                           "Use " + q.id + " to tell nebula from reflections.") :
                                "This image cannot be used: it is not registered to this one. A picture of another size can be used when it " +
                                "and this image are plate solved and it shows the whole field." );
         b.onCheck = function()
         {
            self.m_Update();
         };
         return b;
      } );
      const text = new Label( this );
      text.wordWrapping = true;
      text.text = (list.length > 0) ? MLR_FILTERS_WINDOW_TEXT : MLR_FILTERS_NOTHING_TEXT;
      text.setScaledMinWidth( 520 );

      this.useButton = new PushButton( this );
      this.useButton.text = "Use";
      this.useButton.toolTip = MLRTip( "Use the ticked images from the next detection on." );
      this.useButton.onClick = function()
      {
         self.ok();
      };
      const cancel = new PushButton( this );
      cancel.text = "Cancel";
      cancel.toolTip = MLRTip( "Close this window and change nothing." );
      cancel.onClick = function()
      {
         self.cancel();
      };
      this.filesButton = new PushButton( this );
      this.filesButton.text = "Open files...";
      this.filesButton.toolTip = MLRTip( "Open images of this target from disk, to choose them here." );
      this.filesButton.onClick = function()
      {
         self.m_OpenFiles();
      };
      this.surveysButton = new PushButton( this );
      this.surveysButton.text = "Survey pictures...";
      // (without its place, D461: it is looked for when the button is pressed)
      const unsolved = field === null || field === undefined;
      this.surveysButton.enabled = unsolved ? typeof Solve === "function" : MLRSurveysFor( field ).length > 0;
      // D395 (the owner, 2026-12-28): the reason in view, not only in the tooltip
      this.surveysNote = null;
      if ( unsolved || !this.surveysButton.enabled )
      {
         this.surveysNote = new Label( this );
         this.surveysNote.wordWrapping = true;
         this.surveysNote.text = unsolved ? MLR_FILTERS_NOT_SOLVED_TEXT : MLR_FILTERS_NO_SURVEY_TEXT;
         this.surveysNote.setScaledMinWidth( 520 );
      }
      this.surveysButton.toolTip = MLRTip( this.surveysButton.enabled ?
         "Downloads pictures of this field from public sky surveys, to tell nebula from reflections. They are ticked here when they have come." :
         this.surveysNote.text );
      this.surveysButton.onClick = function()
      {
         const at = unsolved ? self.m_Solve( Solve ) : field;
         if ( at !== null )
            self.m_SurveyPictures( new MLRSurveysDialog( at ) );
      };
      // D363 (the owner, 2026-12-27)
      this.clearButton = new PushButton( this );
      this.clearButton.text = "Clear survey pictures";
      this.clearButton.enabled = typeof clear === "function" && MLRKeptPictures().length > 0;
      this.clearButton.toolTip = MLRTip( "Close the survey pictures that are open and delete the ones kept on this computer. Your own images stay." );
      this.clearButton.onClick = function()
      {
         self.m_Clear( clear );
      };
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.add( this.filesButton );
      buttons.add( this.surveysButton );
      buttons.add( this.clearButton );
      buttons.addStretch();
      buttons.add( this.useButton );
      buttons.add( cancel );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( text );
      this.sizer.addSpacing( 4 );
      if ( this.listScroll !== null )
         this.sizer.add( this.m_Scrolled(), 100 );
      else
         for ( const b of this.boxes )
            this.sizer.add( b );
      this.sizer.addSpacing( 4 );
      this.sizer.add( buttons );
      if ( this.surveysNote !== null )
         this.sizer.add( this.surveysNote );
      this.adjustToContents();
      this.m_Update();
      MLRGuardWindow( this );
   }

   /*
    * D454: the images in a box that shows MLR_FILTERS_ROWS of them.
    */
   m_Scrolled()
   {
      const S = this.listScroll;
      const P = this.listRows;
      P.sizer = new VerticalSizer;
      P.sizer.margin = 4;
      P.sizer.spacing = 6;
      for ( const b of this.boxes )
         P.sizer.add( b );
      P.adjustToContents();
      const least = P.width;
      const tall = P.height;
      S.horizontalScrollBarVisible = false;
      S.setMinSize( least + this.logicalPixelsToPhysical( 24 ), Math.round( tall*MLR_FILTERS_ROWS/this.boxes.length ) );
      const To = pos =>
      {
         const p = Math.max( 0, Math.min( S.maxVerticalScrollPosition, Math.round( pos ) ) );
         if ( S.verticalScrollPosition !== p )
            S.verticalScrollPosition = p;
         P.move( 0, -p );
      };
      S.onVerticalScrollPosUpdated = pos => P.move( 0, -pos );
      S.viewport.onResize = () =>
      {
         const h = S.viewport.height;
         P.resize( Math.max( least, S.viewport.width ), Math.max( tall, h ) );
         S.setVerticalScrollRange( 0, Math.max( 0, tall - h ) );
         S.pageHeight = Math.max( 1, h );
         S.lineHeight = Math.round( tall/this.boxes.length );
         To( S.verticalScrollPosition );
      };
      for ( const c of [ S.viewport, P ].concat( this.boxes ) )
         c.onMouseWheel = ( x, y, delta ) =>
         {
            To( S.verticalScrollPosition - delta/40*S.lineHeight );
            return true;
         };
      return S;
   }

   m_Update()
   {
      this.useButton.enabled = this.chosen().length > 0;
   }

   /*
    * The ids ticked now.
    */
   chosen()
   {
      return this.list.filter( ( q, i ) => this.boxes[i].checked ).map( q => q.id );
   }

   /*
    * Open files...: the images are opened in PixInsight and the window closes,
    * to be asked again with them ticked (MLRAskFilters()). files: given
    * instead of asked (the tests).
    */
   m_OpenFiles( files )
   {
      let names = files;
      if ( names === undefined )
      {
         const d = new OpenFileDialog;
         d.multipleSelections = true;
         d.caption = "Images of this target";
         d.loadImageFilters();
         if ( !d.execute() )
            return;
         names = Array.from( d.filePaths );
      }
      this.opened = [];
      for ( const name of names )
         try
         {
            for ( const w of MLROpenPicture( name ) )
            {
               w.show();
               this.opened.push( w.mainView.id );
            }
         }
         catch ( x )
         {
            console.warningln( "MLR: ! " + File.extractName( name ) + " could not be opened: " + x );
         }
      this.ok();
   }

   /*
    * Survey pictures... (D334): w downloads and opens them; with any, this
    * window closes like after Open files...
    */
   m_SurveyPictures( w )
   {
      if ( !w.execute() || w.ids.length === 0 )
         return;
      this.opened = w.ids.slice();
      this.ok();
   }

   /*
    * D363: the pictures go, and this window closes, to be asked again with the
    * images that are left.
    */
   m_Clear( clear )
   {
      const ticked = this.chosen();
      clear();
      this.left = ticked.filter( id => !ImageWindow.windowById( id ).isNull );
      this.opened = [];
      this.ok();
   }

   /*
    * D461: the image's place on the sky, looked for now; null, with the reason
    * in view and the button off, where it cannot be found or no survey has it.
    */
   m_Solve( Solve )
   {
      this.surveysNote.text = "Finding this image's place on the sky ...";
      this.surveysButton.enabled = false;
      CoreApplication.processEvents( true );
      const r = Solve();
      const has = r.field !== null && MLRSurveysFor( r.field ).length > 0;
      this.surveysNote.text = has ? "" : ((r.field === null) ? MLRFiltersFailedText( r.reason ) : MLR_FILTERS_NO_SURVEY_TEXT);
      this.surveysButton.enabled = has;
      this.surveysButton.toolTip = MLRTip( has ? "Downloads pictures of this field from public sky surveys, to tell nebula from reflections. They " +
                                                 "are ticked here when they have come." : this.surveysNote.text );
      this.adjustToContents();
      return has ? r.field : null;
   }

   ask()
   {
      return this.execute() ? ((this.left !== undefined) ? this.left : this.chosen()) : null;
   }
};

/*
 * The ids chosen for view, or null on Cancel (what was opened stays open).
 * clear: what Clear survey pictures does.
 */
function MLRAskFilters( view, chosen, clear )
{
   for ( let now = chosen;; )
   {
      const w = new MLRFiltersDialog( MLROtherFilterViews( view ), now, MLROtherFilterField( view ), clear, () =>
      {
         const r = MLRSolveView( view, true );
         return { field: r.ok ? MLROtherFilterField( view ) : null, reason: r.reason };
      } );
      const ids = w.ask();
      if ( ids === null || w.opened === null )
         return ids;
      now = ids.concat( w.opened );
   }
}

#endif   // __MLRFiltersDialog_js

// ----------------------------------------------------------------------------
// EOF MLRFiltersDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
