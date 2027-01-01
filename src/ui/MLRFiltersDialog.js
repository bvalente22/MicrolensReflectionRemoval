// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFiltersDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The window behind Choose images... of the Other filters row (design 7.47,
 * D314; 7.112, D469): every picture that can show the image's nebula, the open
 * images of this target and the public surveys' pictures of the field, ticked
 * as the tool chooses them and with what each of them shows. The ticks can be
 * changed: from then on they are the user's choice, until Reset.
 *
 *    const w = new MLRFiltersDialog( {
 *       list,       // MLROtherFilterViews(), seen by MLROtherFiltersAuto()
 *       surveys,    // [ { id, title, first } ], MLRFilterSurveys()
 *       choice,     // null: the tool's own; or { views: [ id ], pictures: [ id of a survey ] }
 *       judged,     // what the last detection made of them (sky.judged), or null
 *       auto,       // whether survey pictures are used without being asked for
 *       solved,     // whether the image knows its place on the sky
 *       clear } );  // what Clear survey pictures does, or null
 *    const c = w.ask();   // null on Cancel; { auto: true }, or { views, pictures }
 *
 * MLRAskFilters( view, choice, o ) asks, and again after images were opened from
 * it.
 */

#ifndef __MLRFiltersDialog_js
#define __MLRFiltersDialog_js

#include "../pi/MLROtherFilters.js"
#include "../pi/MLRSurveyFetch.js"
#include "MLRSurveysDialog.js"

var MLR_FILTERS_WINDOW_TEXT =
   "These pictures show the nebula without this image's reflections. The tool sets the nebula aside while it looks for the " +
   "reflections and measures them, so that faint ones stand out. It has ticked the pictures that help. Change the ticks as you " +
   "like: yours then count, until you press Reset. More is not better: a picture that does not show this nebula only adds errors.";

var MLR_FILTERS_OWN_TEXT =
   "They must be registered to this image, as WBPP leaves them, or be plate solved pictures of this field by another telescope. They are only read.";

var MLR_FILTERS_NOTHING_TEXT =
   "No other image is open. Open files... opens the masters of this target taken through other filters, registered to this image.";

var MLR_FILTERS_NOT_SOLVED_TEXT =
   "This image is not plate solved. The detection first finds its place on the sky, on a copy, which takes some seconds.";

// D454: with more images than this the list of them scrolls, so that the
// buttons stay on a small screen
#define MLR_FILTERS_ROWS   12
#define MLR_FILTERS_WELL   0.5     // D469: so much alike: the picture shows the nebula well
#define MLR_FILTERS_SOME   0.25    // and less than this: a little of it

/*
 * The surveys' pictures for the window: [ { id, title, first (used without being
 * asked for) } ] of the image view; all surveys while its place on the sky is not
 * known.
 */
function MLRFilterSurveys( view )
{
   const filter = MLRViewFilterName( view );
   const field = MLROtherFilterField( view );
   if ( field === null )
      return MLR_SURVEYS.map( s => ( { id: s.id, title: s.title, first: MLRSurveyFirst( s, filter ) } ) );
   const list = MLRSurveysFor( field, MLRSurveySource(), filter );
   // (where the narrowband survey has nothing, the others are kept for an image
   // that nothing is found in without them: D340)
   const lines = list.some( q => MLR_SURVEYS.find( s => s.id === q.id ).first );
   return list.map( q => ( { id: q.id, title: q.title, first: lines && q.first, later: !lines } ) );
}

/*
 * What a picture was seen to show, in words (like: MLRSkyLikeness()).
 */
function MLRFiltersLikeText( like )
{
   return (like >= MLR_FILTERS_WELL) ? "shows this nebula well" : ((like >= MLR_FILTERS_SOME) ? "shows some of this nebula" :
          ((like >= MLR_OTHERSKY_LIKE) ? "shows a little of this nebula" : "does not show this nebula"));
}

function MLRFiltersLikeTip( like )
{
   return "In the last detection its structure was " + Math.max( 0, 100*like ).toFixed( 0 ) + " % like this image's.";
}

/*
 * Whether the tool uses an open image without being asked for.
 */
function MLRFiltersUnasked( q )
{
   return (q.unasked !== undefined) ? q.unasked === "" : q.usable && (q.other || (q.known && !q.close));
}

/*
 * The rows: an open image (q: MLROtherFilterViews()'s) and a survey's picture,
 * with j, its entry of sky.judged, or undefined: { text, toolTip }.
 */
function MLRFiltersRow( q, j )
{
   const name = q.id + ((q.filter.length > 0 && q.filter !== q.id) ? "   (" + q.filter + ")" : "");
   if ( !q.usable )
      return { text: name + ((q.reason.indexOf( "it shows" ) === 0) ? "   - " + q.reason : "   - another size: " + q.reason),
               toolTip: "This image cannot be used: it is not registered to this one. A picture of another size can be used when it " +
                        "and this image are plate solved and it shows the whole field." };
   const seen = (j !== undefined && j.why === "") ? " " + MLRFiltersLikeTip( j.like ) : "";
   if ( j !== undefined && j.why !== "" )
      return { text: name + "   - made from this image", toolTip: "It is not used: " + j.why + "." };
   if ( q.close )
      return { text: name + "   - too near this image's own colour",
               toolTip: "Its reflections lie almost where this image's do, so they would be taken for nebula. Tick it only when it has been corrected already." + seen };
   if ( j !== undefined )
      return { text: name + "   - " + MLRFiltersLikeText( j.like ), toolTip: "Use " + q.id + " to tell nebula from reflections." + seen };
   if ( !MLRFiltersUnasked( q ) )
      return { text: name + "   - " + (q.unasked || "its filter is not known"),
               toolTip: "The tool does not use it by itself. Tick it when it shows this target through another filter." };
   return { text: name + (q.solved ? "   - placed by its sky coordinates" : ""), toolTip: "Use " + q.id + " to tell nebula from reflections." };
}

function MLRFiltersSurveyRow( q, j )
{
   if ( j !== undefined )
      return { text: q.title + "   - " + MLRFiltersLikeText( j.like ), toolTip: MLRFiltersLikeTip( j.like ) };
   if ( q.later )
      return { text: q.title, toolTip: "Used by the tool only when nothing is found without it: no narrowband survey reaches this field." };
   if ( q.first )
      return { text: q.title, toolTip: "The next detection gets it and says how much of this nebula it shows." };
   return (q.id === "red") ? { text: q.title + "   - for H-alpha, NII and SII images", toolTip: "It shows the nebula in the light of the red lines. Other images it does not help." } :
                             { text: q.title + "   - rarely helps", toolTip: "It shows stars, or other light than this image does. Tick it to try." };
}

var MLRFiltersDialog = class extends Dialog
{
   constructor( options )
   {
      super();
      const self = this;
      const o = Object.assign( { list: [], surveys: [], choice: null, judged: null, auto: true, solved: true, clear: null }, options || {} );
      this.windowTitle = "Other pictures of this nebula";
      // the files opened from here: the caller asks again with them
      this.opened = null;
      this.o = o;
      this.list = o.list;
      this.surveys = o.surveys;
      const judged = o.judged || [];
      const Own = id => judged.find( j => j.survey !== true && j.id === id );
      const Survey = id => judged.find( j => j.survey === true && j.of === id );
      // the tool's own choice
      this.likely = { views: o.list.filter( q => MLRFiltersUnasked( q ) && !(Own( q.id ) !== undefined && !Own( q.id ).used) ).map( q => q.id ),
                      pictures: (o.auto !== true) ? [] : o.surveys.filter( q => (Survey( q.id ) !== undefined) ? Survey( q.id ).used && (q.first || q.later) : q.first ).map( q => q.id ) };
      const ticked = (o.choice !== null) ? { views: o.choice.views || [], pictures: o.choice.pictures || this.likely.pictures } : this.likely;

      this.listScroll = (o.list.length > MLR_FILTERS_ROWS) ? new ScrollBox( this ) : null;
      this.listRows = (this.listScroll !== null) ? new Control( this.listScroll.viewport ) : this;
      const Box = ( parent, row, on ) =>
      {
         const b = new CheckBox( parent );
         b.text = row.text;
         b.toolTip = MLRTip( row.toolTip );
         b.checked = on;
         b.onCheck = function()
         {
            self.m_Update();
         };
         return b;
      };
      this.boxes = o.list.map( q =>
      {
         const b = Box( this.listRows, MLRFiltersRow( q, Own( q.id ) ), q.usable && ticked.views.indexOf( q.id ) >= 0 );
         b.enabled = q.usable;
         return b;
      } );
      this.surveyBoxes = o.surveys.map( q => Box( this, MLRFiltersSurveyRow( q, Survey( q.id ) ), ticked.pictures.indexOf( q.id ) >= 0 ) );

      const Button = ( text, toolTip, onClick ) =>
      {
         const b = new PushButton( this );
         b.text = text;
         b.toolTip = MLRTip( toolTip );
         b.onClick = onClick;
         return b;
      };
      this.filesButton = Button( "Open files...", "Open images of this target from disk, to choose them here.", () => self.m_OpenFiles() );
      this.sourceButton = Button( "Source...", "Where the survey pictures come from. Set it when the service has moved to another address or a survey has got another name.",
                                  () => self.m_Source() );
      // D363 (the owner, 2026-12-27)
      this.clearButton = Button( "Clear survey pictures", "Delete the survey pictures kept on this computer. Your own images stay.", () => self.m_Clear() );
      this.clearButton.enabled = typeof o.clear === "function" && MLRKeptPictures().length > 0;
      this.resetButton = Button( "Reset", "Tick what the tool chooses by itself, and let it choose from now on.", () => self.reset() );
      this.useButton = Button( "Use", "Use the ticked pictures from the next detection on.", () => self.ok() );
      const cancel = Button( "Cancel", "Close this window and change nothing.", () => self.cancel() );
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      for ( const b of [ this.filesButton, this.sourceButton, this.clearButton ] )
         buttons.add( b );
      buttons.addStretch();
      for ( const b of [ this.resetButton, this.useButton, cancel ] )
         buttons.add( b );

      const Title = text =>
      {
         const l = new Label( this );
         l.text = "<b>" + text + "</b>";
         l.useRichText = true;
         return l;
      };
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( MLRSurveysLabel( this, MLR_FILTERS_WINDOW_TEXT ) );
      this.sizer.addSpacing( 4 );
      this.sizer.add( Title( "Your open images of this target" ) );
      this.sizer.add( MLRSurveysLabel( this, (o.list.length > 0) ? MLR_FILTERS_OWN_TEXT : MLR_FILTERS_NOTHING_TEXT ) );
      if ( this.listScroll !== null )
         this.sizer.add( this.m_Scrolled(), 100 );
      else
         for ( const b of this.boxes )
            this.sizer.add( b );
      this.sizer.addSpacing( 4 );
      this.sizer.add( Title( "Public survey pictures of this field" ) );
      if ( !o.solved )
         this.sizer.add( MLRSurveysLabel( this, MLR_FILTERS_NOT_SOLVED_TEXT ) );
      for ( const b of this.surveyBoxes )
         this.sizer.add( b );
      this.note = MLRSurveysLabel( this, MLRSurveysPrivacyText( MLRSurveySource() ) );
      this.sizer.add( this.note );
      this.sizer.add( MLRSurveysLabel( this, MLR_SURVEYS_CREDITS_TEXT ) );
      this.sizer.addSpacing( 4 );
      this.sizer.add( buttons );
      this.m_Update();
      this.adjustToContents();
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

   /*
    * Whether the ticks are the tool's own choice.
    */
   automatic()
   {
      const Same = ( a, b ) => a.length === b.length && a.every( v => b.indexOf( v ) >= 0 );
      const now = this.chosen();
      return Same( now.views, this.likely.views ) && Same( now.pictures, this.likely.pictures );
   }

   m_Update()
   {
      this.resetButton.enabled = !this.automatic();
   }

   /*
    * What is ticked now: { views, pictures }.
    */
   chosen()
   {
      return { views: this.list.filter( ( q, i ) => this.boxes[i].checked ).map( q => q.id ),
               pictures: this.surveys.filter( ( q, i ) => this.surveyBoxes[i].checked ).map( q => q.id ) };
   }

   reset()
   {
      this.list.forEach( ( q, i ) => { this.boxes[i].checked = this.likely.views.indexOf( q.id ) >= 0; } );
      this.surveys.forEach( ( q, i ) => { this.surveyBoxes[i].checked = this.likely.pictures.indexOf( q.id ) >= 0; } );
      this.m_Update();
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
    * D334: another source, kept for the next time too. source: given instead
    * of asked (the tests).
    */
   m_Source( source )
   {
      let s = source;
      if ( s === undefined )
      {
         const w = new MLRSurveySourceDialog( MLRSurveySource() );
         if ( !w.execute() )
            return;
         s = w.source();
      }
      MLRSurveySourceKeep( s );
      this.note.text = MLRSurveysPrivacyText( MLRSurveySource() );
   }

   m_Clear()
   {
      this.o.clear();
      this.clearButton.enabled = MLRKeptPictures().length > 0;
   }

   ask()
   {
      return this.execute() ? this.answer() : null;
   }

   /*
    * The choice as the ticks are: the tool's own while nothing was changed.
    */
   answer()
   {
      return this.automatic() ? { auto: true } : this.chosen();
   }
};

/*
 * The choice made for view, or null on Cancel (what was opened stays open). o: {
 * judged, auto, clear } as MLRFiltersDialog's.
 */
function MLRAskFilters( view, choice, o )
{
   for ( let now = choice;; )
   {
      const list = MLROtherFilterViews( view ).filter( q => !MLRIsKeptPictureFile( View.viewById( q.id ).window.filePath ) );
      MLROtherFiltersAuto( view, list );
      const w = new MLRFiltersDialog( Object.assign( { list, surveys: MLRFilterSurveys( view ), choice: now, solved: MLROtherFilterField( view ) !== null },
                                                     o ) );
      const c = w.ask();
      if ( c === null || w.opened === null )
         return c;
      // (while it is the tool's own choice, it chooses among them too)
      const t = w.answer();
      now = (t.auto === true) ? null : { views: t.views.concat( w.opened ), pictures: t.pictures };
   }
}

#endif   // __MLRFiltersDialog_js

// ----------------------------------------------------------------------------
// EOF MLRFiltersDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
