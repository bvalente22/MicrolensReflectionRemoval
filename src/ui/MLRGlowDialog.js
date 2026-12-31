// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlowDialog.js - Released 2026-12-31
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
 * The window of MLR FixStarGlow (design section 14, D377): the preview of
 * the other window (MLRPreviewControl) beside four steps: the stars, the
 * evening of the colour, the star's own colour by photometry (D440), the
 * fading of the glow. The stars are looked for and measured by themselves
 * when it opens.
 *
 * A test drives it without executing it: new MLRGlowDialog( view, { auto:
 * false } ), start(), setValue(), apply().
 */

#ifndef __MLRGlowDialog_js
#define __MLRGlowDialog_js

#include <pjsr/FocusStyle.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/TextAlign.jsh>

#include "MLRControls.js"
#include "MLRGlowHelpPage.js"
#include "MLRGlowModel.js"
#include "MLRPreview.js"
#include "MLRQuickStart.js"
#include "MLRReportDialog.js"
#include "MLRScrollPanel.js"
#include "MLRStatusLine.js"
#include "../pi/MLRGlowSession.js"
#include "../pi/MLRSession.js"

#define MLR_GLOW_PANEL_WIDTH      400
#define MLR_GLOW_MIN_WIDTH        1040
#define MLR_GLOW_MIN_HEIGHT       560    // (the panel scrolls)
#define MLR_GLOW_SETTLE_DELAY     0.25   // a value that needs a new measurement: after this pause
#define MLR_GLOW_COLOURS          2.5    // Stronger colours, when ticked
#define MLR_GLOW_REACH_COLOUR     0xff40d0ff
#define MLR_GLOW_USED_COLOUR      0xff30e050
#define MLR_GLOW_NOT_USED_COLOUR  0xffff4040
#define MLR_GLOW_IN_USE_STYLE     "QLabel { color: #208040; }"   // the line of the star's colour: by photometry,
#define MLR_GLOW_NOT_SO_STYLE     "QLabel { color: #c06000; }"   //    and where that was asked for but is not used

#define MLR_GLOW_PAGE_ID          "MLRFixStarGlow"   // the script's feature id, by which PixInsight names its page

// D408: the documentation icon and Help, which show the same
var MLR_GLOW_HELP_TIP = "Open the documentation of this script: when to run it, the steps in order, then every control. Close that window to go on here.";

var MLR_GLOW_BALANCES = [ { key: "star", text: "Star white" }, { key: "apart", text: "Channels apart" }, { key: "linked", text: "As they are" } ];
var MLR_GLOW_VIEW_TEXTS = { Before: "Before", After: "After", Removed: "Change" };
var MLR_GLOW_VIEW_TIPS = {
   Before: "The image as it is. You can also press and hold the left mouse button on the image.",
   After: "The image with the glow's colour evened out.",
   Removed: "What is changed, alone: brighter than grey is added, darker is taken away. You can also hold Ctrl and press on the image."
};
var MLR_GLOW_FROM_TEXTS = { images: "its images", logs: "run logs", itself: "this image", image: "bright star", click: "your click" };
var MLR_GLOW_COLOUR_TEXTS = { photometry: "Gaia", glow: "glow" };
var MLR_GLOW_COLOUR_TIPS = {
   photometry: "its glow is brought to the star's own colour, by photometry (Gaia).",
   glow: "its glow is brought to the colour it has close to the star, not to the star's colour by photometry."
};
var MLR_GLOW_FROM_TIPS = {
   images: "found in the notes that MicroLensReflection Removal left in the images this one was made from.",
   logs: "found in MicroLensReflection Removal's run logs of the images this one was made from.",
   itself: "found in the notes that MicroLensReflection Removal left in this image.",
   image: "a bright star; no correction of its ghosts is known.",
   click: "added by you."
};

var MLRGlowDialog = class extends Dialog
{
   constructor( view, options )
   {
      super();
      this.options = Object.assign( { auto: true, saved: null }, options || {} );
      this.session = new MLRGlowSession( view );
      // D450 (design 7.101): a log of this session, for Report a problem...
      this.m_LogDepth = 0;
      this.runLog = MLRRunLogOpen( { kind: "glow", tool: TITLE, view, dialog: this, text: s => JSON.stringify( s ) } );
      this.model = null;
      this.busy = false;
      this.cancelRequested = false;
      this.adding = false;
      this.shown = null;         // the id of the star whose values are shown
      this.dirty = [];           // rows to measure again
      this.lastApply = null;
      this.help = null;
      this.closed = false;
      this.m_Build();

      this.settleTimer = new Timer;
      this.settleTimer.interval = MLR_GLOW_SETTLE_DELAY;
      this.settleTimer.periodic = false;
      this.settleTimer.onTimeout = () =>
      {
         this.settle();
      };
      this.startTimer = new Timer;
      this.startTimer.interval = 0.05;
      this.startTimer.periodic = false;
      this.startTimer.onTimeout = () =>
      {
         this.start();
      };
      this.onShow = () =>
      {
         MLRKeepButtonWidths( this );
         this.panelScroll.shown();
         if ( this.options.auto && this.model === null && !this.busy )
            this.startTimer.start();
      };
      this.onClose = () =>
      {
         this.m_Closing();
         return true;
      };
      this.m_RestoreState();
      this.statusLabel.onSaid = text => this.runLog.said( text );
      MLRReportGuard( this );
   }

   /*
    * How all is set: what the log compares, and what the report tells.
    */
   logState()
   {
      const d = this.preview.display;
      return {
         stars: Object.assign( {}, ...this.session.rows.map( r => ( { [r.id]: { x: r.x, y: r.y, from: r.from, used: r.used, measured: r.glow !== null,
                                                                                 fault: r.fault, settings: r.settings } } ) ) ),
         shown: this.shown, view: this.preview.viewName, stretch: d.slider, balance: d.balance, colours: d.colours, inPlace: this.inPlaceRadio.checked };
   }

   reportImage()
   {
      return this.busy ? null : { view: this.session.view, channels: null };
   }

   endRunLog()
   {
      this.runLog.end( { outcome: (this.lastApply !== null) ? "applied" : "closed", during: this.busy ? "measuring" : null }, this.logState() );
   }

   // -------------------------------------------------------------------------
   // Layout
   // -------------------------------------------------------------------------

   m_Label( parent, text, width )
   {
      const l = new Label( parent );
      l.text = text;
      l.textAlignment = ((width > 0) ? TextAlign_Right : TextAlign_Left)|TextAlign_VertCenter;
      if ( width > 0 )
         l.setFixedWidth( width );
      return l;
   }

   m_Check( parent, text, checked, toolTip, onCheck )
   {
      const c = new CheckBox( parent );
      c.text = text;
      c.checked = checked;
      c.toolTip = MLRTip( toolTip );
      c.onCheck = onCheck;
      return c;
   }

   m_Button( parent, text, toolTip, onClick, texts )
   {
      const b = new PushButton( parent );
      b.text = text;
      b.toolTip = MLRTip( toolTip );
      b.onClick = onClick;
      MLRFitButtonWidth( b, texts );
      return b;
   }

   /*
    * A labelled slider for one value of the shown star. scale: the slider's
    * units per unit of the setting (100: percent).
    */
   m_Slider( parent, key, text, lo, hi, scale, precision, labelWidth, toolTip )
   {
      const c = new NumericControl( parent );
      c.label.text = text;
      c.label.setFixedWidth( labelWidth );
      c.setRange( lo, hi );
      c.setPrecision( precision );
      c.setReal( precision > 0 );
      c.slider.setRange( 0, 200 );
      c.slider.setScaledMinWidth( 140 );
      c.edit.setFixedWidth( this.font.width( "00000M" ) );
      c.toolTip = MLRTip( toolTip );
      c.onValueUpdated = value => this.setValue( key, value/scale );
      c.slider.onMouseDoubleClick = () => this.setValue( key, MLRGlowSettings( {} )[key] );
      this.controls[key] = { control: c, scale };
      return c;
   }

   m_Build()
   {
      const self = this;
      const view = this.session.view;
      this.controls = {};
      this.baseTitle = TITLE + " " + VERSION + " | " + view.id + " | " + view.image.width + "x" + view.image.height;
      this.windowTitle = this.baseTitle;

      // ---- the view -------------------------------------------------------
      const viewRow = new HorizontalSizer;
      viewRow.spacing = 6;
      viewRow.add( this.m_Label( this, "View:" ) );
      this.viewBox = new Control( this );
      this.viewBox.sizer = new HorizontalSizer;
      this.viewBox.sizer.spacing = 6;
      this.viewButtons = {};
      for ( const name of MLR_GLOW_VIEWS )
      {
         const b = new RadioButton( this.viewBox );
         b.text = MLR_GLOW_VIEW_TEXTS[name];
         b.toolTip = MLRTip( MLR_GLOW_VIEW_TIPS[name] );
         b.checked = name === "After";
         b.onClick = checked =>
         {
            if ( checked )
               this.setViewName( name );
         };
         this.viewButtons[name] = b;
         this.viewBox.sizer.add( b );
      }
      viewRow.add( this.viewBox );
      viewRow.addSpacing( 12 );
      this.channelCombo = new ComboBox( this );
      for ( const t of [ "RGB", "R", "G", "B" ] )
         this.channelCombo.addItem( t );
      this.channelCombo.toolTip = MLRTip( "Which colour to look at. This changes only the display." );
      this.channelCombo.onItemSelected = index =>
      {
         this.preview.display.channel = index - 1;
         this.preview.regenerate();
      };
      viewRow.add( this.channelCombo );
      this.markersCheck = this.m_Check( this, "Markers", true, "Show the selected star, the circle its correction reaches, and inside it the circle where the correction begins to fade out.", checked =>
      {
         this.preview.overlay = checked;
         this.preview.update();
      } );
      viewRow.add( this.markersCheck );
      viewRow.addStretch();
      for ( const [ text, steps, tip ] of [ [ "-", -1, "Zoom out." ], [ "+", 1, "Zoom in." ], [ "1:1", 0, "One image pixel per screen pixel." ],
                                            [ "Star", 98, "Show the selected star and its glow." ], [ "Fit", 99, "Show the whole image." ] ] )
      {
         const b = new PushButton( this );
         b.text = text;
         b.toolTip = MLRTip( tip );
         MLRSetButtonWidth( b, this.logicalPixelsToPhysical( 50 ), true );
         b.onClick = () =>
         {
            if ( this.model === null )
               return;
            if ( steps === 99 )
               this.preview.fitView();
            else if ( steps === 98 )
               this.showStar();
            else if ( steps === 0 )
               this.preview.zoomTo( 1 );
            else
               this.preview.zoomSteps( steps );
         };
         viewRow.add( b );
      }
      this.zoomLabel = new Label( this );
      this.zoomLabel.setFixedWidth( this.font.width( "1:12.0 (fit)M" ) );
      this.zoomLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      viewRow.add( this.zoomLabel );

      // ---- the display ----------------------------------------------------
      const stretchRow = new HorizontalSizer;
      stretchRow.spacing = 6;
      stretchRow.add( this.m_Label( this, "Display stretch:" ) );
      for ( const p of MLR_DISPLAY_PRESETS.slice( 0, 3 ) )
      {
         const b = new PushButton( this );
         b.text = p.name;
         MLRSetButtonWidth( b, this.logicalPixelsToPhysical( 70 ), true );
         b.toolTip = MLRTip( "Brighten the preview (" + p.name + "). The image is not changed." );
         b.onClick = () => this.setStretch( p.slider );
         stretchRow.add( b );
      }
      this.stretchSlider = new HorizontalSlider( this );
      this.stretchSlider.setRange( 0, 100 );
      this.stretchSlider.value = 25;
      this.stretchSlider.setScaledMinWidth( 140 );
      this.stretchSlider.toolTip = MLRTip( "How much the preview is brightened. Double-click to return to Auto." );
      this.stretchSlider.onValueUpdated = value => this.setStretch( value );
      this.stretchSlider.onMouseDoubleClick = () => this.setStretch( 25 );
      stretchRow.add( this.stretchSlider, 100 );
      stretchRow.add( this.m_Label( this, "Colours:" ) );
      this.balanceCombo = new ComboBox( this );
      for ( const b of MLR_GLOW_BALANCES )
         this.balanceCombo.addItem( b.text );
      this.balanceCombo.toolTip = MLRTip( "How the preview balances the colours. The image is not changed.\n\n" +
                                  "Star white: the selected star's own colour is shown as white. An even glow is then white or grey, and any cast in it is easy to see.\n" +
                                  "Channels apart: each colour is brightened on its own, as PixInsight's unlinked auto-stretch does. A blue star, and an even glow about it, can look teal.\n" +
                                  "As they are: the three colours are brightened alike." );
      this.balanceCombo.onItemSelected = index =>
      {
         this.preview.display.balance = MLR_GLOW_BALANCES[index].key;
         this.preview.regenerate();
      };
      stretchRow.add( this.balanceCombo );
      this.coloursCheck = this.m_Check( this, "Stronger colours", false,
         "Show the colours stronger than they are, so that a faint cast in the glow is easy to see.", checked =>
         {
            this.preview.display.colours = checked ? MLR_GLOW_COLOURS : 1;
            this.preview.regenerate();
         } );
      stretchRow.add( this.coloursCheck );
      const displayOnly = this.m_Label( this, "Display only" );
      displayOnly.toolTip = MLRTip( "The brightening and the colours change what you see here, never the image." );
      stretchRow.add( displayOnly );

      // ---- the preview ----------------------------------------------------
      this.preview = new MLRPreviewControl( this, this );
      this.preview.setScaledMinSize( 560, 240 );   // (room for the details in the least window)
      this.preview.outlines = false;
      this.preview.message = "Looking for the stars ...";
      Object.assign( this.preview.display, { linked: false, balance: "star", slider: 25, colours: 1 } );

      // ---- the panel ------------------------------------------------------
      // (D454: in a scroll area, so that a small screen or open details do not
      // squeeze its rows)
      this.panelScroll = new MLRScrollPanel( this, MLR_GLOW_PANEL_WIDTH );
      this.panel = this.panelScroll.panel;
      const Section = title => this.panelScroll.addSection( title );
      const labelWidth = this.font.width( "Row band:MMM" );

      const stars = Section( "1  Stars" );
      this.starTree = new TreeBox( stars );
      this.starTree.numberOfColumns = 6;
      this.starTree.headerVisible = true;
      this.starTree.rootDecoration = false;
      this.starTree.alternateRowColor = true;
      for ( const [ k, t ] of [ "Star", "Used", "x", "y", "Colour by", "Found by" ].entries() )
         this.starTree.setHeaderText( k, t );
      this.starTree.setScaledFixedHeight( 100 );
      this.starTree.toolTip = MLRTip( "The stars whose glow can be evened out. A green check: it is evened out; a red X: it is left alone. Click a star to " +
                              "see its values below and its mark in the image." );
      this.starTree.onCurrentNodeUpdated = node =>
      {
         if ( !this.m_Filling && node !== null && node.starId !== undefined )
            this.selectStar( node.starId );
      };
      stars.sizer.add( this.starTree );
      const starRow = new HorizontalSizer;
      starRow.spacing = 6;
      this.useButton = this.m_Button( stars, "Disable S1", "Even out the glow of the selected star, or leave it alone.", () => this.toggleStar(),
                                      [ "Disable S8", "Enable S8" ] );
      starRow.add( this.useButton );
      this.addButton = this.m_Button( stars, "Add star", "Press, then click a star in the image.", () => this.setAdding( !this.adding ), [ "Click a star" ] );
      starRow.add( this.addButton );
      starRow.addStretch();
      stars.sizer.add( starRow );

      const colour = Section( "2  Even Out the Colour" );
      colour.sizer.add( this.m_Slider( colour, "amount", "Amount:", 0, 100, 100, 0, labelWidth,
         "How much of the uneven colour is taken out, in percent. 100: all that was measured; 0: none. Double-click to return to 100." ) );
      colour.sizer.add( this.m_Slider( colour, "green", "Green:", 0, 100, 100, 0, labelWidth,
         "Takes out green that is still in the glow, in percent. Only green beyond the star's own colour is taken, and only within Reach. 0: none; " +
         "100: all of it. The nebula's own green stays, as Keep nebula says. Double-click to return to " + Math.round( 100*MLRGlowSettings( {} ).green ) + "." ) );
      colour.sizer.add( this.m_Slider( colour, "nebula", "Keep nebula:", 0, 100, 100, 0, labelWidth,
         "How strictly the nebula under the glow keeps its own colour. 100: no colour is moved past that of the nebula around the glow, so the nebula " +
         "goes on through the circle. Lower: more colour is taken out, also the nebula's. Double-click to return to 100." ) );
      const reachRow = new HorizontalSizer;
      reachRow.spacing = 6;
      reachRow.add( this.m_Slider( colour, "reach", "Reach:", 50, 2000, 1, 0, labelWidth,
         "How far from the star the correction goes, in pixels: the dashed circle in the image. It starts a little outside the ghosts that were " +
         "corrected. Make it larger if colour is left outside the circle, smaller if the nebula there loses colour." ), 100 );
      this.reachAuto = this.m_Check( colour, "Auto", true, "The reach from the size of the star's ghosts.", checked =>
      {
         const row = this.row();
         this.setValue( "reach", (checked || row === null || row.glow === null) ? null : row.glow.reach );
      } );
      reachRow.add( this.reachAuto );
      colour.sizer.add( reachRow );
      colour.sizer.add( this.m_Slider( colour, "edge", "Soft edge:", 0, 100, 100, 0, labelWidth,
         "Fades the correction out towards the circle of Reach, so that it blends into the image around it. The fading begins at the inner circle. " +
         "0: a sharp edge; 100: it fades all the way from the star. If colour comes back near the edge, make Reach larger. Double-click to return to " +
         Math.round( 100*MLRGlowSettings( {} ).edge ) + "." ) );
      const byRow = new HorizontalSizer;
      byRow.spacing = 6;
      byRow.add( this.m_Label( colour, "Go by:", labelWidth ) );
      this.followCombo = new ComboBox( colour );
      for ( const f of MLR_GLOW_FOLLOW )
         this.followCombo.addItem( f.text );
      this.followCombo.toolTip = MLRTip( "Which colour keeps its brightness while the others are moved to it. Automatic: each by how surely its ghost was " +
                                 "measured, so the colour with the worst correction moves most." );
      this.followCombo.onItemSelected = index => this.setValue( "follow", MLR_GLOW_FOLLOW[index].key );
      byRow.add( this.followCombo, 100 );
      colour.sizer.add( byRow );
      const bandRow = new HorizontalSizer;
      bandRow.addUnscaledSpacing( labelWidth + this.logicalPixelsToPhysical( 6 ) );
      this.bandCheck = this.m_Check( colour, "Also the band along the rows", true,
         "Bright stars can leave a faint coloured band along the rows of the sensor, on both sides of the star. Untick to leave it.", checked =>
            this.setValue( "band", checked ) );
      bandRow.add( this.bandCheck );
      bandRow.addStretch();
      colour.sizer.add( bandRow );

      // D440: the star's own colour
      const star = Section( "3  Photometric Star Colour" );
      const starColourRow = new HorizontalSizer;
      starColourRow.spacing = 6;
      starColourRow.add( this.m_Label( star, "Star colour:", labelWidth ) );
      this.starColourCombo = new ComboBox( star );
      for ( const f of MLR_GLOW_STAR )
         this.starColourCombo.addItem( f.text );
      this.starColourCombo.toolTip = MLRTip( "Which colour the glow is brought to.\n\n" +
         "Automatic: the star's own colour by photometry, from PixInsight's Gaia databases; the colour of the glow where that is not known or not sure.\n" +
         "Photometry (Gaia): the same, also where it is less sure, for example for a very red star.\n" +
         "From the glow: the colour the glow has close to the star. Filters and optics scatter each colour differently, so it is often not the star's.\n\n" +
         "Photometry needs an image with an astrometric solution, and a Gaia database with spectra set up in PixInsight's Gaia process, as " +
         "SpectrophotometricColorCalibration does." );
      this.starColourCombo.onItemSelected = index => this.setValue( "star", MLR_GLOW_STAR[index].key );
      starColourRow.add( this.starColourCombo, 100 );
      star.sizer.add( starColourRow );
      star.sizer.add( this.m_Slider( star, "photometry", "Photometry:", 0, 100, 100, 0, labelWidth,
         "How far the glow is brought to the star's own colour by photometry, in percent. 100: all the way; 0: it keeps the colour it has close to the star. " +
         "Double-click to return to 100." ) );
      this.colourLine = new Label( star );
      this.colourLine.wordWrapping = true;
      this.colourLine.setMinHeight( 3*this.font.lineSpacing );
      this.colourLine.textAlignment = TextAlign_Left|TextAlign_Top;
      this.colourLine.toolTip = MLRTip( "The colour the glow is brought to, and where it comes from. By photometry: from Gaia's measurement of the star, seen through this " +
                                "image's filters, which are worked out from the other stars of the image. G is the star's brightness, BP-RP its colour index: " +
                                "below 0 a blue star, 0.8 one like the sun, above 1.5 a red one." );
      star.sizer.add( this.colourLine );

      const fade = Section( "4  Fade the Glow" );
      fade.sizer.add( this.m_Slider( fade, "fade", "Fade:", 0, 100, 100, 0, labelWidth,
         "Makes the glow itself weaker, in all colours alike. 0: the glow keeps its brightness. The star and the nebula stay. Double-click to return to 0." ) );
      this.panelScroll.finish();

      const middle = new HorizontalSizer;
      middle.spacing = 8;
      middle.add( this.preview, 100 );
      middle.add( this.panelScroll );

      // ---- status, output, buttons ----------------------------------------
      this.statusLabel = new MLRStatusLine( this );
      this.statusLabel.text = "";
      const outRow = new HorizontalSizer;
      outRow.spacing = 6;
      outRow.add( this.m_Label( this, "5  Output:" ) );
      this.outBox = new Control( this );
      this.outBox.sizer = new HorizontalSizer;
      this.outBox.sizer.spacing = 6;
      this.newWindowRadio = new RadioButton( this.outBox );
      this.newWindowRadio.text = "Create a new image";
      this.newWindowRadio.checked = true;
      this.newWindowRadio.toolTip = MLRTip( "Apply writes a new image (" + view.id + "_glow); " + view.id + " is left as it is." );
      this.outBox.sizer.add( this.newWindowRadio );
      this.inPlaceRadio = new RadioButton( this.outBox );
      this.inPlaceRadio.text = "Overwrite " + MLRShortName( view.id );
      this.inPlaceRadio.toolTip = MLRTip( "Apply changes " + view.id + " itself, as one step in its history. Undo in PixInsight takes it back." );
      this.outBox.sizer.add( this.inPlaceRadio );
      outRow.add( this.outBox );
      const solved = view.window.hasAstrometricSolution;
      this.solutionCheck = this.m_Check( this, "Copy astrometric solution", true,
         solved ? "The new image gets this image's plate solution." : "This image has no astrometric solution, so there is none to copy.", null );
      this.solutionCheck.enabled = solved;
      this.newWindowRadio.onCheck = this.inPlaceRadio.onCheck = () =>
      {
         this.solutionCheck.enabled = solved && !this.inPlaceRadio.checked;
      };
      outRow.add( this.solutionCheck );
      outRow.addStretch();

      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      this.newInstanceButton = new ToolButton( this );
      this.newInstanceButton.icon = this.scaledResource( ":/process-interface/new-instance.png" );
      this.newInstanceButton.setScaledFixedSize( 24, 24 );
      this.newInstanceButton.toolTip = MLRTip( "Drag this onto the workspace to keep the stars and their values as a process icon. Dropping the icon on the " +
                                       "same image applies them without this window." );
      this.newInstanceButton.onMousePress = function()
      {
         this.hasFocus = true;
         MLRGlowExportParameters( self.session.rows );
         this.pushed = false;
         self.newInstance();
      };
      buttons.add( this.newInstanceButton );
      this.pageButton = new ToolButton( this );
      this.pageButton.icon = this.scaledResource( ":/process-interface/browse-documentation.png" );
      this.pageButton.setScaledFixedSize( 24, 24 );
      this.pageButton.toolTip = MLRTip( MLR_GLOW_HELP_TIP );
      this.pageButton.onClick = () => this.showHelp();
      buttons.add( this.pageButton );
      this.resetButton = this.m_Button( this, "Reset to defaults", "Put every value of every star back to how it was at first.", () => this.resetValues() );
      buttons.add( this.resetButton );
      this.reportButton = MLRReportButton( this );
      buttons.add( this.reportButton );
      this.versionLabel = this.m_Label( this, "Version " + VERSION );
      buttons.add( this.versionLabel );
      buttons.addStretch();
      this.helpButton = this.m_Button( this, "Help", MLR_GLOW_HELP_TIP, () => this.showHelp() );
      buttons.add( this.helpButton );
      this.cancelButton = this.m_Button( this, "Cancel", "Stop measuring. The image is not changed.", () =>
      {
         this.cancelRequested = true;
      } );
      buttons.add( this.cancelButton );
      this.applyButton = this.m_Button( this, "Apply", "Write the image as the view After shows it, and close this window.", () =>
      {
         if ( this.apply() !== null )
            this.ok();
      } );
      this.applyButton.icon = this.scaledResource( ":/icons/ok.png" );
      buttons.add( this.applyButton );
      this.closeButton = this.m_Button( this, "Close", "Close without changing the image.", () =>
      {
         this.m_Closing();
         this.cancel();
      } );
      this.closeButton.icon = this.scaledResource( ":/icons/close.png" );
      buttons.add( this.closeButton );
      for ( const b of [ this.applyButton, this.closeButton ] )
         MLRSetButtonWidth( b, MLRButtonTextWidth( b ) + this.logicalPixelsToPhysical( 20 ) );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( viewRow );
      this.sizer.add( stretchRow );
      this.sizer.add( middle, 100 );
      this.sizer.add( this.statusLabel );
      this.sizer.add( outRow );
      this.sizer.add( buttons );
      this.userResizable = true;
      this.autoDefaultButton = false;
      this.m_EnableControls();
      this.panelScroll.fitWindow( this );
      const room = this.availableScreenRect;
      this.setMinSize( Math.min( this.logicalPixelsToPhysical( MLR_GLOW_MIN_WIDTH ), room.width ),
                       Math.min( this.logicalPixelsToPhysical( MLR_GLOW_MIN_HEIGHT ), room.height - this.logicalPixelsToPhysical( MLR_SCROLL_FRAME ) ) );
   }

   m_EnableControls()
   {
      const row = this.row();
      const ready = this.model !== null && !this.busy;
      const on = ready && row !== null && row.used && row.glow !== null;
      for ( const key in this.controls )
         this.controls[key].control.enabled = on;
      for ( const c of [ this.followCombo, this.bandCheck, this.reachAuto, this.starColourCombo ] )
         c.enabled = on;
      this.controls.photometry.control.enabled = on && MLRGlowTarget( row.glow, row.settings, row.photo ).photometric;
      this.useButton.enabled = ready && row !== null;
      this.addButton.enabled = ready;
      this.resetButton.enabled = ready;
      this.starTree.enabled = ready;
      this.applyButton.enabled = ready && this.session.items().length > 0;
      this.newInstanceButton.enabled = ready && this.session.items().length > 0;
      this.cancelButton.enabled = this.busy;
   }

   // -------------------------------------------------------------------------
   // Work
   // -------------------------------------------------------------------------

   /*
    * Runs fn() with the busy box over the preview; Cancel stops it (then
    * null is returned).
    */
   m_Run( title, step, fn, cancellable )
   {
      const T = new ElapsedTime;
      let phase = 0;
      const Show = label =>
      {
         this.preview.setBusy( { lines: [ title, MLR_GLOW_STEP_TEXTS[label] || step ], phase: ++phase, footer: MLRFormatElapsed( T.value ) + " elapsed" } );
      };
      this.runLog.step( title, "" );
      this.busy = true;
      this.cancelRequested = false;
      this.m_EnableControls();
      this.cancelButton.enabled = cancellable !== false;
      const hook = MLRHeartbeatHook( { interval: 0.1, userInput: cancellable !== false, onTick: label => Show( label ),
                                       cancelled: () => cancellable !== false && this.cancelRequested, cancelText: "MLR: cancelled" } );
      Show( "" );
      CoreApplication.processEvents( true );
      try
      {
         return MLRWithHeartbeat( hook, fn );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         return null;
      }
      finally
      {
         this.busy = false;
         if ( !this.closed )
         {
            this.preview.setBusy( null );
            this.m_EnableControls();
         }
      }
   }

   /*
    * Finds and measures the stars; the first thing that happens.
    */
   start()
   {
      if ( this.busy )
         return false;
      const saved = this.options.saved;
      const done = this.m_Run( "Looking at the glow of the stars", "reading the image", () =>
      {
         this.session.find();
         if ( saved !== null )
            MLRGlowImportRows( this.session, saved );
         for ( const row of this.session.rows )
            if ( row.used )
               this.session.measure( row );
         return true;
      } );
      if ( this.closed )
         return false;
      if ( done === null )
      {
         // what was found so far stays; a used star that was not measured is
         // measured when it is enabled again
         for ( const row of this.session.rows )
            if ( row.glow === null )
               row.used = false;
      }
      this.model = new MLRGlowModel( { channels: this.session.read(), width: this.session.view.image.width, height: this.session.view.image.height } );
      this.model.setItems( this.session.items() );
      const first = this.session.rows.find( r => r.used ) || this.session.rows[0];
      this.shown = (first !== undefined) ? first.id : null;
      this.m_SetWhite();
      this.preview.message = "";
      this.preview.setModel( this.model );
      this.m_FillStars();
      this.m_ShowValues();
      if ( first !== undefined && first.used )
         this.showStar();
      this.m_Status( done === null );
      this.m_EnableControls();
      return done === true;
   }

   row()
   {
      return this.session.rows.find( r => r.id === this.shown ) || null;
   }

   m_FillStars()
   {
      this.m_Filling = true;
      this.starTree.clear();
      for ( const r of this.session.rows )
      {
         const node = new TreeBoxNode( this.starTree );
         node.starId = r.id;
         const by = (r.glow === null) ? "" : (MLRGlowTarget( r.glow, r.settings, r.photo ).photometric ? "photometry" : "glow");
         [ r.id, "", r.x.toFixed( 1 ), r.y.toFixed( 1 ), MLR_GLOW_COLOUR_TEXTS[by] || "", MLR_GLOW_FROM_TEXTS[r.from] ].forEach( ( t, k ) =>
         {
            node.setText( k, t );
            node.setToolTip( k, MLRTip( r.id + ": " + ((k === 4 && by.length > 0) ? MLR_GLOW_COLOUR_TIPS[by] : MLR_GLOW_FROM_TIPS[r.from]) ) );
            if ( !r.used )
               node.setTextColor( k, 0xff808080 );
         } );
         node.setIcon( 1, this.scaledResource( r.used ? ":/browser/enabled.png" : ":/browser/disabled.png" ) );
         if ( r.id === this.shown )
            this.starTree.currentNode = node;
      }
      for ( let k = 0; k < this.starTree.numberOfColumns; ++k )
         this.starTree.adjustColumnWidthToContents( k );
      this.m_Filling = false;
   }

   /*
    * The selected star's own colour (MLRGlowTarget()) is the preview's white.
    */
   m_SetWhite()
   {
      const row = this.row();
      if ( this.model !== null && row !== null && row.glow !== null )
         this.model.white = MLRGlowTarget( row.glow, row.settings, row.photo ).colour;
   }

   selectStar( id )
   {
      if ( this.shown === id )
         return;
      this.shown = id;
      this.m_SetWhite();
      this.preview.regenerate();
      this.m_FillStars();
      this.m_ShowValues();
      this.m_EnableControls();
      this.preview.update();
   }

   /*
    * The shown star in the middle of the preview, its glow filling it.
    */
   showStar()
   {
      const row = this.row();
      if ( row === null || this.model === null )
         return;
      const reach = (row.glow !== null) ? row.glow.reach : 300;
      const vp = this.preview.viewportSize();
      this.preview.zoomTo( Math.min( vp.width, vp.height )/(2.6*reach) );
      this.preview.centreOn( row.x, row.y );
   }

   m_ShowValues()
   {
      const row = this.row();
      const s = (row !== null) ? row.settings : MLRGlowSettings( {} );
      this.m_Showing = true;
      this.controls.amount.control.setValue( 100*s.amount );
      this.controls.green.control.setValue( 100*s.green );
      this.controls.nebula.control.setValue( 100*s.nebula );
      this.controls.edge.control.setValue( 100*s.edge );
      this.controls.photometry.control.setValue( 100*s.photometry );
      this.controls.fade.control.setValue( 100*s.fade );
      this.controls.reach.control.setValue( (s.reach !== null) ? s.reach : ((row !== null && row.glow !== null) ? row.glow.reach : 0) );
      this.reachAuto.checked = s.reach === null;
      this.bandCheck.checked = s.band;
      this.followCombo.currentItem = Math.max( 0, MLR_GLOW_FOLLOW.findIndex( f => f.key === s.follow ) );
      this.starColourCombo.currentItem = Math.max( 0, MLR_GLOW_STAR.findIndex( f => f.key === s.star ) );
      this.m_Showing = false;
      if ( row !== null )
         this.useButton.text = (row.used ? "Disable " : "Enable ") + row.id;
      this.colourLine.text = (row === null) ? "" : ((row.glow !== null) ? MLRGlowColourText( row.glow, row.settings, row.photo ) : row.fault);
      const target = (row !== null && row.glow !== null) ? MLRGlowTarget( row.glow, row.settings, row.photo ) : null;
      this.colourLine.styleSheet = (target === null) ? "" : (target.photometric ? MLR_GLOW_IN_USE_STYLE : ((target.why.length > 0) ? MLR_GLOW_NOT_SO_STYLE : ""));
   }

   /*
    * One value of the shown star. The reach needs a new measurement and gets
    * it after a pause; the star's colour is asked for when it is first needed;
    * the others show at once.
    */
   setValue( key, value )
   {
      const row = this.row();
      if ( this.m_Showing || row === null )
         return;
      row.settings = MLRGlowSettings( Object.assign( {}, row.settings, { [key]: value } ) );
      if ( key === "star" )
      {
         if ( row.photo === null && row.glow !== null && row.settings.star !== "glow" && !this.busy )
            this.m_Run( "Asking for the star's colour", "", () => this.session.photometry( row ) );
         if ( !this.closed && this.model !== null )
            this.refresh();
         return;
      }
      if ( key !== "reach" )
      {
         if ( this.model !== null )
         {
            this.model.setItems( this.session.items() );
            this.preview.regenerate( true );
         }
         this.m_ShowValues();
         this.m_Seen();
         return;
      }
      this.m_ShowValues();
      if ( this.dirty.indexOf( row ) < 0 )
         this.dirty.push( row );
      this.preview.update();
      this.settleTimer.stop();
      this.settleTimer.start();
   }

   /*
    * Measures again what a change made stale, and shows it.
    */
   settle()
   {
      this.settleTimer.stop();
      if ( this.busy || this.closed || this.model === null )
         return;
      const rows = this.dirty.filter( r => r.used );
      this.dirty = [];
      if ( rows.length > 0 )
         this.m_Run( "Measuring the glow again", "", () =>
         {
            for ( const r of rows )
               this.session.measure( r );
            return true;
         } );
      this.refresh();
   }

   refresh()
   {
      if ( this.closed )
         return;
      this.model.setItems( this.session.items() );
      this.m_SetWhite();
      this.preview.regenerate();
      this.m_FillStars();
      this.m_ShowValues();
      this.m_Status( false );
      this.m_EnableControls();
      this.m_Seen();
   }

   toggleStar()
   {
      const row = this.row();
      if ( row === null || this.busy )
         return;
      row.used = !row.used;
      if ( row.used && row.glow === null )
      {
         this.m_Run( "Measuring the glow of " + row.id, "", () => this.session.measure( row ) );
         if ( row.glow === null )
            row.used = false;
      }
      this.refresh();
   }

   /*
    * Add star: the next click in the preview names it.
    */
   setAdding( on )
   {
      this.adding = on;
      this.addButton.text = on ? "Click a star" : "Add star";
      this.preview.cursor = new Cursor( on ? StdCursor_Cross : StdCursor_Arrow );
   }

   addStar( x, y )
   {
      this.setAdding( false );
      const row = this.session.addRow( x, y, "click", null, false );
      this.shown = row.id;
      if ( !row.used )
         this.toggleStar();
      else
         this.refresh();
      return row;
   }

   resetValues()
   {
      for ( const r of this.session.rows )
      {
         r.settings = MLRGlowSettings( {} );
         if ( r.used && this.dirty.indexOf( r ) < 0 )
            this.dirty.push( r );
      }
      this.settle();
   }

   /*
    * Writes the image. Returns the session's result, or null.
    */
   apply()
   {
      if ( this.busy || this.model === null || this.session.items().length === 0 )
         return null;
      if ( this.dirty.length > 0 )
         this.settle();
      this.m_SaveState();
      MLRGlowExportParameters( this.session.rows );
      this.lastApply = this.m_Run( "Writing the image", "", () =>
         this.session.write( { inPlace: this.inPlaceRadio.checked, solution: this.solutionCheck.checked, show: this.options.show !== false } ), false );
      return this.lastApply;
   }

   /*
    * D408: Help and the documentation icon, as in the other window (D388): the
    * script's page in PixInsight's documentation; its first chapters in a
    * window of their own where the page is not installed, and while something
    * runs, which PixInsight's documentation window would halt.
    */
   showHelp()
   {
      let shown = false;
      if ( !this.busy )
         try
         {
            shown = this.guideInstalled() && this.browseGuide();
         }
         catch ( x )
         {
         }
      if ( shown )
         return;
      if ( this.help === null )
         this.help = new MLRQuickStartWindow( MLR_GLOW_HELP_PAGE, "Help" );
      if ( !this.help.visible )
         this.help.open();
   }

   guideInstalled()
   {
      return MLRScriptPageInstalled( MLR_GLOW_PAGE_ID );
   }

   browseGuide()
   {
      return MLRBrowseScriptPage( MLR_GLOW_PAGE_ID );
   }

   m_Closing()
   {
      if ( this.help !== null )
         this.help.cancel();
      this.cancelRequested = true;
      if ( !this.closed )
         this.m_SaveState();
      this.closed = true;
      for ( const t of [ this.startTimer, this.settleTimer, this.preview.tileTimer, this.preview.outlineTimer ] )
         t.stop();
   }

   m_Status( cancelled )
   {
      const s = this.session;
      const used = s.rows.filter( r => r.used && r.glow !== null );
      const faults = s.rows.filter( r => r.fault.length > 0 );
      let short;
      if ( cancelled )
         short = "Stopped. Select a star and press Enable to measure its glow.";
      else if ( s.rows.length === 0 )
         short = "No bright star was found. Press Add star and click the star whose glow is uneven.";
      else if ( used.length === 0 )
         short = (faults.length > 0) ? faults[0].id + ": " + faults[0].fault : "No star is used. Select one and press Enable.";
      else
      {
         short = used.map( r => MLRGlowResultText( r.id, r.glow ) ).join( " " );
         // which colour it is, said once where it is the same for all
         const by = used.map( r => MLRGlowColourShort( r.glow, r.settings, r.photo ) );
         short += by.every( t => t === by[0] ) ? " " + by[0] : by.map( ( t, k ) => " " + used[k].id + ": " + t ).join( "" );
         if ( s.how === "" && used.every( r => r.from === "image" ) )
            short += " No record of a ghost correction was found, so the brightest star was taken.";
      }
      const lines = [ short, "" ];
      if ( s.how === "names" || s.how === "filters" )
         lines.push( "Made from: " + [ "red", "green", "blue" ].map( ( c, k ) => c + " " + ((s.combined[k].length > 0) ? s.combined[k] : "unknown") ).join( ", " ) +
                     ((s.how === "filters") ? " (by the object, the size and the filters; the image's history does not name them)." : ".") );
      for ( const r of used )
         lines.push( "", ...MLRGlowDetails( r.id, r.glow, r.settings, r.photo ) );
      this.statusLabel.setResult( short, lines.join( "\n" ) );
   }

   // -------------------------------------------------------------------------
   // The preview's owner (MLRPreviewControl)
   // -------------------------------------------------------------------------

   setViewName( name )
   {
      for ( const n of MLR_GLOW_VIEWS )
         this.viewButtons[n].checked = n === name;
      this.preview.viewName = name;
      this.preview.regenerate();
   }

   setStretch( value )
   {
      this.stretchSlider.value = value;
      this.preview.display.slider = value;
      this.preview.regenerate();
   }

   previewHandles()
   {
      const row = this.row();
      if ( row === null )
         return [];
      const reach = (row.settings.reach !== null) ? row.settings.reach : ((row.glow !== null) ? row.glow.reach : 0);
      return (row.used && reach > 0) ? [ { key: "star", kind: "circle", fixed: true, x: row.x, y: row.y, colour: MLR_GLOW_REACH_COLOUR, label: "",
                                           rings: [ { R: reach, dashed: true } ].concat( (row.settings.edge > 0 && row.settings.edge < 1) ?
                                                                                         [ { R: reach*(1 - row.settings.edge), dashed: true } ] : [] ) } ] : [];
   }

   previewStarMark()
   {
      const row = this.row();
      return (row !== null && this.preview.overlay) ?
             { x: row.x, y: row.y, label: row.id, colour: row.used ? MLR_GLOW_USED_COLOUR : MLR_GLOW_NOT_USED_COLOUR } : null;
   }

   previewNudge( handle )
   {
      return [ 0, 0 ];
   }

   previewSetNudge( handle, d, final )
   {
   }

   previewViewChanged()
   {
      this.zoomLabel.text = this.preview.zoomText();
   }

   previewClick( x, y )
   {
      if ( this.adding )
      {
         this.addStar( x, y );
         return;
      }
      // a click on a listed star selects it
      const near = this.session.rows.find( r => Math.hypot( r.x - x, r.y - y ) < Math.max( 12/this.preview.view.scale, r.rSaturated ) );
      if ( near !== undefined )
         this.selectStar( near.id );
   }

   // -------------------------------------------------------------------------
   // What is kept between runs
   // -------------------------------------------------------------------------

   m_SaveState()
   {
      try
      {
         MLRSettingsWriteText( MLRPersistenceKey( "Glow/State" ), JSON.stringify( {
            stretch: this.stretchSlider.value, balance: this.preview.display.balance, colours: this.coloursCheck.checked, markers: this.markersCheck.checked,
            inPlace: this.inPlaceRadio.checked, solution: this.solutionCheck.checked, size: [ this.width, this.height ] } ) );
      }
      catch ( x )
      {
      }
   }

   m_RestoreState()
   {
      let s = null;
      try
      {
         s = JSON.parse( MLRSettingsReadText( MLRPersistenceKey( "Glow/State" ) ) );
      }
      catch ( x )
      {
      }
      if ( s === null || typeof s !== "object" )
         return;
      if ( s.stretch >= 0 && s.stretch <= 100 )
         this.stretchSlider.value = this.preview.display.slider = Math.round( s.stretch );
      this.preview.display.balance = MLR_GLOW_BALANCES.some( b => b.key === s.balance ) ? s.balance : "star";
      this.balanceCombo.currentItem = MLR_GLOW_BALANCES.findIndex( b => b.key === this.preview.display.balance );
      this.coloursCheck.checked = s.colours === true;
      this.preview.display.colours = (s.colours === true) ? MLR_GLOW_COLOURS : 1;
      this.markersCheck.checked = this.preview.overlay = s.markers !== false;
      this.inPlaceRadio.checked = s.inPlace === true;
      this.newWindowRadio.checked = s.inPlace !== true;
      this.solutionCheck.checked = s.solution !== false;
      this.solutionCheck.enabled = this.solutionCheck.enabled && s.inPlace !== true;
      if ( Array.isArray( s.size ) && s.size[0] > 0 && s.size[1] > 0 )
      {
         const room = this.availableScreenRect;
         this.resize( Math.min( s.size[0], room.width ), Math.min( s.size[1], room.height - this.logicalPixelsToPhysical( 40 ) ) );
      }
   }
};

Object.assign( MLRGlowDialog.prototype, MLR_REPORT_METHODS );
MLRRunLogWrap( MLRGlowDialog.prototype, {
   start: { name: "start", always: true },
   toggleStar: { name: "toggleStar" },
   addStar: { name: "addStar", info: ( d, a ) => ( { x: Math.round( a[0] ), y: Math.round( a[1] ) } ) },
   resetValues: { name: "resetValues" },
   apply: { name: "apply", always: true, info: ( d, a, r ) => (r !== null && r !== undefined) ? { written: r.id } : { written: null } }
} );

/*
 * What a step is called while it runs (the heartbeat's labels).
 */
var MLR_GLOW_STEP_TEXTS = {
   read: "reading the image",
   logs: "looking for the corrections of its colours",
   maps: "looking for bright stars",
   stars: "looking for bright stars",
   glow: "measuring the colour of the glow",
   gaia: "asking Gaia for the colours of the stars",
   field: "measuring the other stars of the image",
   write: "writing the image"
};

// ----------------------------------------------------------------------------
// Process icons
// ----------------------------------------------------------------------------

/*
 * The used stars and their values as the script's parameters.
 */
function MLRGlowExportParameters( rows )
{
   Parameters.clear();
   Parameters.set( "version", VERSION );
   Parameters.set( "stars", MLRGlowRowsText( rows ) );
}

/*
 * The stars of an icon's or a history step's parameters (MLRGlowRowsRead()),
 * or null.
 */
function MLRGlowImportParameters()
{
   return Parameters.has( "stars" ) ? MLRGlowRowsRead( Parameters.getString( "stars" ) ) : null;
}

/*
 * Puts saved stars into a session after find(): each on the star of the list
 * at its place, or a new row; the other stars are not used.
 */
function MLRGlowImportRows( session, saved )
{
   for ( const r of session.rows )
      r.used = false;
   for ( const s of saved )
   {
      const row = session.addRow( s.x, s.y, "click", null, true );
      row.used = true;
      row.settings = s.settings;
      if ( s.star !== null )
         row.star = s.star;
      row.saved = { photo: s.photo, own: s.own };
   }
}

#endif   // __MLRGlowDialog_js

// ----------------------------------------------------------------------------
// EOF MLRGlowDialog.js - Released 2026-12-31
// ----------------------------------------------------------------------------
