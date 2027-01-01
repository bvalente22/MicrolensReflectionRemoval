// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSurveysDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The public surveys' pictures in the window (D328, D334, D469; design 7.57,
 * 7.112): what is said of them where they are chosen (MLRFiltersDialog.js),
 * and MLRSurveySourceDialog, behind [Source...] there, which sets where they
 * come from. The detection downloads them (pi/MLRAutoSurveys.js); nothing is
 * asked of the network before.
 */

#ifndef __MLRSurveysDialog_js
#define __MLRSurveysDialog_js

#include "../pi/MLRSurveyFetch.js"

var MLR_SURVEYS_CREDITS_TEXT =
   "NSNS: Northern Sky Narrowband Survey, S. Ziegenbalg, for non-commercial use only (CC BY-NC-SA 4.0). DSS2: Digitized Sky Survey. " +
   "WISE: NASA/JPL-Caltech/UCLA. The pictures are only used to measure: nothing of them goes into your image.";

function MLRSurveysPrivacyText( source )
{
   return "The detection asks " + MLRSurveyHost( source ) + " for the ticked ones. The request holds the position and the size of your field " +
          "and the surveys' names, nothing else. The pictures are kept on this computer, so that the next image of this field needs no download.";
}

function MLRSurveysLabel( parent, text )
{
   const l = new Label( parent );
   l.wordWrapping = true;
   l.text = text;
   l.setScaledMinWidth( 520 );
   return l;
}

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
// EOF MLRSurveysDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
