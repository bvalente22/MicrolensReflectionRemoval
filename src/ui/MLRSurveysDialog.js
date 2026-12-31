// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSurveysDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.39
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The window of Survey pictures... (D328, D334; design 7.57): the public
 * surveys that have the field, each with a box. [Get pictures] downloads the
 * ticked ones and opens them; when all have come the window closes. Nothing
 * is asked of the network before that button is pressed.
 *
 *    const w = new MLRSurveysDialog( field );
 *    if ( w.execute() )
 *       w.ids            // the opened images', [] when none came
 *
 * MLRSurveySourceDialog, behind [Source...], sets where they come from.
 */

#ifndef __MLRSurveysDialog_js
#define __MLRSurveysDialog_js

#include "../pi/MLRSurveyFetch.js"

var MLR_SURVEYS_TEXT =
   "Public surveys have photographed this part of the sky with other telescopes. Their pictures show the nebula without your " +
   "telescope's reflections, so the tool can tell one from the other. Tick the pictures you want and press Get pictures: they are " +
   "downloaded, opened and ticked for you.";

var MLR_SURVEYS_NORTH_TEXT =
   "The narrowband survey helps most. With it, one broadband master of your own beside it is enough.";

var MLR_SURVEYS_SOUTH_TEXT =
   "The narrowband survey does not reach this field, which lies too far south: the photographic plates and the dust picture are what there is.";

var MLR_SURVEYS_CREDITS_TEXT =
   "NSNS: Northern Sky Narrowband Survey, S. Ziegenbalg, for non-commercial use only (CC BY-NC-SA 4.0). DSS2: Digitized Sky Survey. " +
   "WISE: NASA/JPL-Caltech/UCLA. The pictures are only used to measure: nothing of them goes into your image.";

function MLRSurveysPrivacyText( source )
{
   return "Get pictures asks " + MLRSurveyHost( source ) + " for them. The request holds the position and the size of your field and the " +
          "surveys' names, nothing else. The pictures are kept on this computer, so that the next image of this field needs no download.";
}

/*
 * A size in words: "2.1 MB".
 */
function MLRSurveySizeText( bytes )
{
   return (bytes/1048576).toFixed( 1 ) + " MB";
}

function MLRSurveysLabel( parent, text )
{
   const l = new Label( parent );
   l.wordWrapping = true;
   l.text = text;
   l.setScaledMinWidth( 520 );
   return l;
}

var MLRSurveysDialog = class extends Dialog
{
   constructor( field )
   {
      super();
      const self = this;
      this.windowTitle = "Survey pictures of this field";
      this.field = field;
      this.source = MLRSurveySource();
      this.list = MLRSurveysFor( field, this.source );
      this.ids = [];
      this.busy = false;
      this.stop = false;
      // the windows opened here, by survey: { file, windows }
      this.m_Got = {};
      this.boxes = this.list.map( q =>
      {
         const b = new CheckBox( this );
         b.text = q.title;
         b.checked = q.first;
         b.onCheck = function()
         {
            self.m_Update();
         };
         return b;
      } );
      this.note = MLRSurveysLabel( this, "" );
      this.status = MLRSurveysLabel( this, "" );
      this.sourceButton = new PushButton( this );
      this.sourceButton.text = "Source...";
      this.sourceButton.toolTip = MLRTip( "Where the pictures come from. Set it when the service has moved to another address or a survey has got another name." );
      this.sourceButton.onClick = function()
      {
         const w = new MLRSurveySourceDialog( self.source );
         if ( w.execute() )
            self.setSource( w.source() );
      };
      this.getButton = new PushButton( this );
      this.getButton.toolTip = MLRTip( "Download the ticked pictures and open them." );
      this.getButton.onClick = function()
      {
         self.getPictures();
      };
      this.useButton = new PushButton( this );
      this.useButton.text = "Use these";
      this.useButton.toolTip = MLRTip( "Go on with the pictures that have come." );
      this.useButton.onClick = function()
      {
         self.m_Finish();
      };
      this.cancelButton = new PushButton( this );
      this.cancelButton.onClick = function()
      {
         if ( self.busy )
            self.stop = true;
         else
         {
            self.m_Drop();
            self.cancel();
         }
      };
      // (the title bar's close box; Escape closes a dialog without it: D291)
      this.onClose = () =>
      {
         self.m_Leaving();
         return true;
      };
      this.onKeyPress = ( key ) =>
      {
         if ( key === Key_Escape )
            self.m_Leaving();
         return false;
      };
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.add( this.sourceButton );
      buttons.addStretch();
      buttons.add( this.getButton );
      buttons.add( this.useButton );
      buttons.add( this.cancelButton );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( MLRSurveysLabel( this, MLR_SURVEYS_TEXT ) );
      this.sizer.add( MLRSurveysLabel( this, this.list.some( q => q.id === "halpha" ) ? MLR_SURVEYS_NORTH_TEXT : MLR_SURVEYS_SOUTH_TEXT ) );
      this.sizer.addSpacing( 4 );
      for ( const b of this.boxes )
         this.sizer.add( b );
      this.sizer.addSpacing( 4 );
      this.sizer.add( this.note );
      this.sizer.add( MLRSurveysLabel( this, MLR_SURVEYS_CREDITS_TEXT ) );
      this.sizer.add( this.status );
      this.sizer.add( buttons );
      this.m_ShowSource();
      this.m_Update();
      this.adjustToContents();
      MLRGuardWindow( this );
   }

   m_ShowSource()
   {
      this.note.text = MLRSurveysPrivacyText( this.source );
      this.list.forEach( ( q, i ) =>
      {
         this.boxes[i].toolTip = MLRTip( q.url );
      } );
   }

   /*
    * Another source, kept for the next time too.
    */
   setSource( source )
   {
      MLRSurveySourceKeep( source );
      this.source = MLRSurveySource();
      this.list = MLRSurveysFor( this.field, this.source );
      this.m_ShowSource();
      this.m_Update();
   }

   /*
    * The surveys ticked now, and those of them still to get.
    */
   chosen()
   {
      return this.list.filter( ( q, i ) => this.boxes[i].checked );
   }

   m_Missing()
   {
      return this.chosen().filter( q => this.m_Got[q.id] === undefined );
   }

   m_Update()
   {
      const got = this.chosen().length - this.m_Missing().length;
      this.getButton.text = (got > 0) ? "Get the others" : "Get pictures";
      this.getButton.enabled = !this.busy && this.m_Missing().length > 0;
      this.useButton.enabled = !this.busy && got > 0;
      this.useButton.visible = Object.keys( this.m_Got ).length > 0;
      this.sourceButton.enabled = !this.busy;
      this.cancelButton.text = this.busy ? "Stop" : "Cancel";
      this.cancelButton.toolTip = MLRTip( this.busy ? "Stop the download. The pictures that have come stay." : "Close this window and open nothing." );
      for ( const b of this.boxes )
         b.enabled = !this.busy;
   }

   m_Say( text )
   {
      if ( this.status.text !== text )
         this.status.text = text;
   }

   /*
    * [Get pictures]: one after the other. All came: the window closes with
    * them. Else it says which did not, and why, and stays.
    */
   getPictures()
   {
      const want = this.m_Missing();
      const faults = [];
      this.busy = true;
      this.stop = false;
      this.m_Update();
      try
      {
         for ( let k = 0; k < want.length && !this.stop; ++k )
         {
            const q = want[k];
            const at = "Picture " + (k + 1) + " of " + want.length + ", " + q.title + ": ";
            this.m_Say( at + "asking for it..." );
            CoreApplication.processEvents();
            const r = MLRFetchPicture( q, ( bytes, seconds ) =>
            {
               this.m_Say( at + ((bytes > 0) ? MLRSurveySizeText( bytes ) + " have come..." : "waiting for the server (" + Math.floor( seconds ) + " s)...") );
               CoreApplication.processEvents();
               return !this.stop;
            } );
            const fault = (r.file !== null) ? this.m_Open( q, r.file ) : r.fault;
            if ( fault !== "" && !r.stopped )
            {
               faults.push( q.title + ": " + fault );
               console.warningln( "<end><cbr>MicroLensReflection Removal: " + q.title + ": " + fault );
            }
         }
      }
      finally
      {
         this.busy = false;
      }
      if ( this.m_Left )
      {
         this.m_Drop();
         return;
      }
      if ( faults.length === 0 && !this.stop )
      {
         this.m_Finish();
         return;
      }
      this.m_Say( (this.stop ? [ "Stopped." ] : []).concat( faults ).join( "\n" ) );
      this.m_Update();
      this.adjustToContents();
   }

   /*
    * A picture's file in PixInsight, not shown yet; an image open from it
    * already is taken as it is. Returns why it cannot be used, or "".
    */
   m_Open( q, file )
   {
      const p = MLRTakePicture( file );
      if ( p.fault === "" )
         this.m_Got[q.id] = { file, windows: p.windows, own: p.own };
      return p.fault;
   }

   m_Finish()
   {
      const used = this.chosen().map( q => this.m_Got[q.id] ).filter( g => g !== undefined );
      for ( const id of Object.keys( this.m_Got ) )
         if ( used.indexOf( this.m_Got[id] ) < 0 && this.m_Got[id].own )
            this.m_Got[id].windows.forEach( w => w.forceClose() );
      for ( const g of used )
         for ( const w of g.windows )
         {
            w.show();
            this.ids.push( w.mainView.id );
         }
      this.m_Got = {};
      MLRPicturesTidy( used.map( g => g.file ) );
      this.ok();
   }

   /*
    * The window about to close without them: a download in progress stops at
    * its next heartbeat, and what was opened here is closed again.
    */
   m_Leaving()
   {
      this.stop = true;
      if ( this.busy )
         this.m_Left = true;
      else
         this.m_Drop();
   }

   m_Drop()
   {
      for ( const id of Object.keys( this.m_Got ) )
         if ( this.m_Got[id].own )
            this.m_Got[id].windows.forEach( w => w.forceClose() );
      this.m_Got = {};
   }
};

/*
 * Where the pictures come from: the address of the service and the surveys'
 * names there.
 *
 *    const w = new MLRSurveySourceDialog( source );
 *    if ( w.execute() )
 *       w.source()
 */
var MLR_SURVEY_SOURCE_TEXT =
   "The pictures come from the service hips2fits of the CDS (Strasbourg), which cuts a picture of your field out of a survey. Change this " +
   "only when Get pictures says that the service has moved or that it does not know a survey.\n\n" +
   "Another address must be of the same service. A survey's name is the one in the CDS's list of surveys; the web address of the survey's " +
   "data (HiPS) works too.";

var MLRSurveySourceDialog = class extends Dialog
{
   constructor( source )
   {
      super();
      const self = this;
      this.windowTitle = "Source of the survey pictures";
      const width = Math.max( ...MLR_SURVEYS.map( s => this.font.width( s.title + ":M" ) ) );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( MLRSurveysLabel( this, MLR_SURVEY_SOURCE_TEXT ) );
      this.sizer.addSpacing( 4 );
      const Row = ( title, toolTip ) =>
      {
         const l = new Label( this );
         l.text = title + ":";
         l.textAlignment = TextAlign_Right|TextAlign_VertCenter;
         l.setFixedWidth( width );
         const e = new Edit( this );
         e.toolTip = MLRTip( toolTip );
         e.onTextUpdated = function()
         {
            self.m_Update();
         };
         const s = new HorizontalSizer;
         s.spacing = 6;
         s.add( l );
         s.add( e, 100 );
         this.sizer.add( s );
         return e;
      };
      this.atEdit = Row( "Address of the service", "The web address of the service, without what is asked of it. It begins with https://" );
      this.nameEdits = {};
      for ( const s of MLR_SURVEYS )
         this.nameEdits[s.id] = Row( s.title, "The name of this survey at the service. As shipped: " + s.hips );
      this.status = MLRSurveysLabel( this, "" );
      this.shippedButton = new PushButton( this );
      this.shippedButton.text = "As shipped";
      this.shippedButton.toolTip = MLRTip( "Put back the address and the names that came with the tool." );
      this.shippedButton.onClick = function()
      {
         self.set( MLRSurveySourceShipped() );
      };
      this.okButton = new PushButton( this );
      this.okButton.text = "OK";
      this.okButton.toolTip = MLRTip( "Keep this for the next downloads too." );
      this.okButton.onClick = function()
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
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.add( this.shippedButton );
      buttons.addStretch();
      buttons.add( this.okButton );
      buttons.add( cancel );
      this.sizer.add( this.status );
      this.sizer.add( buttons );
      this.set( source );
      this.setScaledMinWidth( 640 );
      this.adjustToContents();
      MLRGuardWindow( this );
   }

   set( source )
   {
      this.atEdit.text = source.at;
      for ( const s of MLR_SURVEYS )
         this.nameEdits[s.id].text = source.names[s.id];
      this.m_Update();
   }

   source()
   {
      const names = {};
      for ( const s of MLR_SURVEYS )
         names[s.id] = this.nameEdits[s.id].text.trim();
      return { at: this.atEdit.text.trim(), names };
   }

   m_Update()
   {
      const o = this.source();
      let fault = MLRSurveyAddressFault( o.at );
      for ( const s of MLR_SURVEYS )
         if ( fault === "" && MLRSurveyNameFault( o.names[s.id] ) !== "" )
            fault = s.title + ": " + MLRSurveyNameFault( o.names[s.id] );
      this.status.text = fault;
      this.okButton.enabled = fault === "";
      this.shippedButton.enabled = MLRSurveySourceText( o ) !== null;
   }
};

#endif   // __MLRSurveysDialog_js

// ----------------------------------------------------------------------------
// EOF MLRSurveysDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
