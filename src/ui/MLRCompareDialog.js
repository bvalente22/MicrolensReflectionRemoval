// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCompareDialog.js - Released 2027-01-01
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
 * The window of MLR Compare (design section 15): the frame as it will be
 * written, or the animation playing, or an open image that was clicked, beside
 * three steps (the open images, the frames, how they look), and the file below. Every change shows at once; the
 * images are read again only when another part or another size is asked for.
 *
 * A test drives it without executing it: new MLRCompareDialog( { auto:
 * false } ), start(), addImages(), refresh(), create().
 */

#ifndef __MLRCompareDialog_js
#define __MLRCompareDialog_js

#include <pjsr/FocusStyle.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/StdCursor.jsh>
#include <pjsr/TextAlign.jsh>

#include "MLRCompareHelpPage.js"
#include "MLRControls.js"
#include "MLRQuickStart.js"
#include "MLRReportDialog.js"
#include "../pi/MLRCompareSession.js"
#include "../pi/MLRSession.js"

#define MLR_ANIM_PANEL_WIDTH      430
#define MLR_ANIM_MIN_WIDTH        1000
#define MLR_ANIM_MIN_HEIGHT       620
#define MLR_ANIM_BAR_WIDTH        22     // a list's scroll bar and frame
#define MLR_ANIM_SETTLE_DELAY     0.15   // a change is shown after this pause
#define MLR_ANIM_MOVING_DELAY     0.03   // and while a slider moves, each time after this one
#define MLR_ANIM_READ_NOTE        0.25   // reading an open image is mentioned only after this time
#define MLR_ANIM_ENLARGE_MOST     3      // a small picture is shown this many times larger at most
#define MLR_ANIM_DRAG_LEAST       6      // screen pixels; less is a click

#define MLR_ANIM_PAGE_ID          "MLRCompare"   // the script's feature id, by which PixInsight names its page

var MLR_ANIM_STARLESS_TIP = "Show the selected frames without their stars, so that what lies under them is easy to see. A star removal tool installed in " +
   "PixInsight takes them out of a copy of the image, once for each image: a few seconds with a graphics card, some minutes without. Your images keep their " +
   "stars. A correction does not need it: the stars are the same before and after, and cancel.";
var MLR_ANIM_STARLESS_NONE_TIP = "Shows frames without their stars. It needs StarXTerminator, StarNet2 or MLStarExtraction, and none of them is installed in " +
   "this PixInsight. When you have one, " + MLR_STAR_TOOLS_INSTALL_TIP;

var MLR_ANIM_CONTRAST_TIP = "Make faint reflections and small changes easy to see, as Contrast in MicroLensReflection Removal does. The sky, the nebula's glow and the " +
   "star's glow are flattened to mid-grey and the grain is smoothed: light that is left shows lighter, light taken out in excess shows darker. Give it to the frame " +
   "before and the frame after the correction alike: both are measured in the same way, so only what was corrected changes between them. It takes the place of the " +
   "stretch and works best together with Starless.\n\nFor a correction: mid-grey where nothing was changed, lighter where light was taken away, darker where it was added.";
var MLR_ANIM_STRENGTH_TIP = "How strong the contrast of the selected frames is, from gentle (left) to extreme (right). Double-click to return to " +
   MLR_CONTRAST_STRENGTH + ".";

var MLR_ANIM_HELP_TIP = "Open the documentation of this script: the steps in order, then every control. Close that window to go on here.";

/*
 * What a step is called while it runs (the heartbeat's labels).
 */
var MLR_ANIM_STEP_TEXTS = {
   list: "looking at the open images",
   stars: "removing the stars",
   read: "reading the images",
   contrast: "measuring the background",
   draw: "drawing the frames",
   colours: "choosing the colours",
   encode: "writing the frames"
};

// ----------------------------------------------------------------------------
// The picture
// ----------------------------------------------------------------------------

/*
 * Shows one bitmap, fitted, on dark ground. A rectangle dragged over it is
 * given to onRegion( x0, y0, x1, y1 ), in the bitmap's pixels, unless it was
 * shown without selectable.
 */
var MLRAnimPreview = class extends Control
{
   constructor( parent )
   {
      super( parent );
      this.bitmap = null;
      this.selectable = true;
      this.message = "";
      this.busy = null;          // the lines shown over the picture while something runs
      this.dragging = null;      // [ x0, y0, x1, y1 ], screen pixels
      this.onRegion = null;
      this.cursor = new Cursor( StdCursor_Cross );
      this.onPaint = () => this.m_Paint();
      this.onMousePress = ( x, y, button ) =>
      {
         if ( this.bitmap !== null && this.selectable && this.busy === null && button === 1 )
            this.dragging = [ x, y, x, y ];
      };
      this.onMouseMove = ( x, y ) =>
      {
         if ( this.dragging !== null )
         {
            this.dragging[2] = x;
            this.dragging[3] = y;
            this.update();
         }
      };
      this.onMouseRelease = ( x, y ) =>
      {
         const d = this.dragging;
         this.dragging = null;
         this.update();
         if ( d === null || this.bitmap === null || this.onRegion === null ||
              Math.min( Math.abs( x - d[0] ), Math.abs( y - d[1] ) ) < MLR_ANIM_DRAG_LEAST )
            return;
         const p = this.place();
         const X = v => Math.max( 0, Math.min( this.bitmap.width, (v - p.x)/p.scale ) );
         const Y = v => Math.max( 0, Math.min( this.bitmap.height, (v - p.y)/p.scale ) );
         this.onRegion( X( Math.min( x, d[0] ) ), Y( Math.min( y, d[1] ) ), X( Math.max( x, d[0] ) ), Y( Math.max( y, d[1] ) ) );
      };
   }

   showPicture( bitmap, selectable )
   {
      this.bitmap = bitmap;
      if ( this.selectable !== selectable )
         this.cursor = new Cursor( selectable ? StdCursor_Cross : StdCursor_Arrow );
      this.selectable = selectable;
      this.update();
   }

   /*
    * Where the bitmap is drawn: { x, y, scale }.
    */
   place()
   {
      const b = this.bitmap;
      const scale = Math.min( MLR_ANIM_ENLARGE_MOST, this.width/b.width, this.height/b.height );
      return { x: Math.round( (this.width - scale*b.width)/2 ), y: Math.round( (this.height - scale*b.height)/2 ), scale };
   }

   setBusy( lines )
   {
      this.busy = lines;
      this.update();
   }

   m_Paint()
   {
      const g = new Graphics( this );
      try
      {
         g.fillRect( 0, 0, this.width, this.height, new Brush( 0xff202020 ) );
         if ( this.bitmap !== null )
         {
            const p = this.place();
            g.smoothInterpolation = p.scale !== 1;
            g.drawScaledBitmapRect( p.x, p.y, p.x + Math.round( p.scale*this.bitmap.width ), p.y + Math.round( p.scale*this.bitmap.height ),
                                    this.bitmap, 0, 0, this.bitmap.width, this.bitmap.height );
         }
         else if ( this.busy === null )
         {
            g.pen = new Pen( 0xffd0d0d0 );
            g.drawTextRect( 0, 0, this.width, this.height, this.message, TextAlign_Center );
         }
         if ( this.dragging !== null )
         {
            const d = this.dragging;
            const r = [ Math.min( d[0], d[2] ), Math.min( d[1], d[3] ), Math.max( d[0], d[2] ), Math.max( d[1], d[3] ) ];
            g.pen = new Pen( 0xff000000, 3 );
            g.drawRect( ...r );
            g.pen = new Pen( 0xffffffff, 1 );
            g.drawRect( ...r );
         }
         if ( this.busy !== null )
         {
            const lh = Math.round( 1.6*(this.font.ascent + this.font.descent) );
            const w = Math.min( this.width - 20, Math.max( this.logicalPixelsToPhysical( 360 ), ...this.busy.map( t => this.font.width( t + "MMMM" ) ) ) );
            const h = (this.busy.length + 1)*lh;
            const x = Math.round( (this.width - w)/2 );
            const y = Math.round( (this.height - h)/2 );
            g.fillRect( x, y, x + w, y + h, new Brush( 0xe0181818 ) );
            g.pen = new Pen( 0xff606060 );
            g.drawRect( x, y, x + w, y + h );
            g.pen = new Pen( 0xfff0f0f0 );
            this.busy.forEach( ( t, k ) => g.drawTextRect( x, y + (k + 0.5)*lh, x + w, y + (k + 1.5)*lh, t, TextAlign_Center ) );
         }
      }
      finally
      {
         g.end();
      }
   }
};

// ----------------------------------------------------------------------------
// The amount of a stretch
// ----------------------------------------------------------------------------

/*
 * A list of the presets and PixInsight's stretch (D429) with a slider beside it
 * that takes every amount (D423); an amount between the presets is a further item
 * of the list while it is set. first: an item in front ("": none), for which
 * onAmount is given null. A double-click on the slider sets reset.
 */
var MLRAnimAmountControl = class
{
   constructor( parent, first, reset, listTip, sliderTip, onAmount )
   {
      this.items = ((first.length > 0) ? [ { text: first, amount: null } ] : []).concat( MLR_ANIM_STRETCHES, { text: MLR_ANIM_PI_TEXT, amount: MLR_ANIM_PI } );
      this.reset = reset;
      this.m_OnAmount = onAmount;
      this.combo = new ComboBox( parent );
      for ( const s of this.items )
         this.combo.addItem( s.text );
      this.combo.toolTip = MLRTip( listTip );
      this.combo.onItemSelected = index =>
      {
         if ( index < this.items.length )
            this.set( this.items[index].amount );
      };
      this.slider = new HorizontalSlider( parent );
      this.slider.setRange( 0, MLR_ANIM_AMOUNT_MOST );
      this.slider.setScaledMinWidth( 100 );
      this.slider.toolTip = MLRTip( sliderTip );
      this.slider.onValueUpdated = value => this.set( value );
      this.slider.onMouseDoubleClick = () => this.set( this.reset );
   }

   set( amount )
   {
      this.show( amount, this.slider.value );
      this.m_OnAmount( amount );
   }

   /*
    * Shows an amount; for what is none the slider stands at general, the amount in
    * use, or at Basic.
    */
   show( amount, general )
   {
      const n = this.items.length;
      let at = this.items.findIndex( s => s.amount === amount );
      if ( at < 0 )
      {
         at = n;
         if ( this.combo.numberOfItems > n )
            this.combo.setItemText( n, MLRAnimAmountText( amount ) );
         else
            this.combo.addItem( MLRAnimAmountText( amount ) );
      }
      this.combo.currentItem = at;
      if ( at < n && this.combo.numberOfItems > n )
         this.combo.removeItem( n );
      const v = [ amount, general, MLR_ANIM_BASIC ].find( a => typeof a === "number" );
      if ( this.slider.value !== v )
         this.slider.value = v;
   }

   set enabled( on )
   {
      this.combo.enabled = on;
      this.slider.enabled = on;
   }
};

// ----------------------------------------------------------------------------
// The window
// ----------------------------------------------------------------------------

var MLRCompareDialog = class extends Dialog
{
   constructor( options )
   {
      super();
      this.options = Object.assign( { auto: true }, options || {} );
      this.session = new MLRAnimSession();
      // D450 (design 7.101): a log of this session, for Report a problem...
      this.m_LogDepth = 0;
      this.runLog = MLRRunLogOpen( { kind: "compare", tool: TITLE, view: null, dialog: this, text: s => JSON.stringify( s ) } );
      this.starTools = MLRStarTools();
      this.session.starTool = this.starTools[0] || "";
      this.session.onStars = q => this.m_ShowStarsBusy( q );
      this.picked = [];          // the images selected, in the order of the clicks (their places in the list)
      this.selected = [];        // the frames selected (their numbers)
      this.shown = 0;            // the frame in the preview
      this.looking = null;       // the open image (its id) in the preview instead of the frame (D424)
      this.lookedHow = "";       // its stretch as it is drawn, in words
      this.reading = false;      // it is being read
      this.pictures = [];
      this.amounts = [];         // each frame's stretch as it is drawn
      this.contrastAmount = MLR_CONTRAST_STRENGTH;   // the strength of the next frame that gets a contrast: the last one set
      this.playing = false;
      this.busy = false;
      this.started = false;
      this.closed = false;
      this.cancelRequested = false;
      this.nameTyped = false;    // the file's name is the user's
      this.lastFile = null;
      this.help = null;
      this.m_Build();

      this.settleTimer = new Timer;
      this.settleTimer.periodic = false;
      this.settleTimer.onTimeout = () => this.refresh();
      this.playTimer = new Timer;
      this.playTimer.periodic = false;
      this.playTimer.onTimeout = () => this.nextFrame();
      this.startTimer = new Timer;
      this.startTimer.interval = 0.05;
      this.startTimer.periodic = false;
      this.startTimer.onTimeout = () => this.start();
      this.onShow = () =>
      {
         MLRKeepButtonWidths( this );
         if ( this.options.auto && !this.started && !this.busy )
            this.startTimer.start();
      };
      this.onClose = () =>
      {
         this.m_Closing();
         return true;
      };
      this.m_RestoreState();
      this.m_ShowControls();
      MLRReportGuard( this );
   }

   /*
    * How all is set: what the log compares, and what the report tells.
    */
   logState()
   {
      const s = this.session;
      return {
         images: Object.assign( {}, ...s.images.map( q => ( { [q.id]: { width: q.width, height: q.height, channels: q.channels, linear: q.linear, stretched: q.screen !== null,
                                                                              levels: q.stats.channels.map( c => [ c.med, c.sigma ] ) } } ) ) ),
         frames: s.frames.map( f => Object.assign( {}, f ) ), look: Object.assign( {}, s.look ), region: s.region, longest: s.longest, seconds: s.seconds,
         starTool: s.starTool, format: MLR_ANIM_FORMATS[this.formatCombo.currentItem].key, quality: this.qualityEdit.value, rounds: this.roundsEdit.value,
         selected: this.selected.slice(), lookingAt: this.looking };
   }

   reportImage()
   {
      return null;
   }

   endRunLog()
   {
      this.runLog.end( { outcome: (this.lastFile !== null) ? "applied" : "closed", during: this.busy ? "working" : null }, this.logState() );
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
      b.focusStyle = FocusStyle_NoFocus;
      b.onClick = onClick;
      MLRFitButtonWidth( b, texts );
      return b;
   }

   m_Combo( parent, texts, toolTip, onItemSelected )
   {
      const c = new ComboBox( parent );
      for ( const t of texts )
         c.addItem( t );
      c.toolTip = MLRTip( toolTip );
      c.onItemSelected = onItemSelected;
      return c;
   }

   m_Number( parent, text, lo, hi, precision, value, labelWidth, toolTip, onChange )
   {
      const e = new NumericEdit( parent );
      e.label.text = text;
      if ( labelWidth > 0 )
         e.label.setFixedWidth( labelWidth );
      e.setRange( lo, hi );
      e.setReal( precision > 0 );
      e.setPrecision( precision );
      e.setValue( value );
      e.edit.setFixedWidth( this.font.width( "0000.00M" ) );
      e.toolTip = MLRTip( toolTip );
      e.onValueUpdated = onChange;
      return e;
   }

   m_Tree( parent, titles, height, toolTip )
   {
      const t = new TreeBox( parent );
      t.numberOfColumns = titles.length;
      t.headerVisible = true;
      t.rootDecoration = false;
      t.alternateRowColor = true;
      t.multipleSelection = true;
      titles.forEach( ( text, k ) => t.setHeaderText( k, text ) );
      t.setScaledMinHeight( height );
      t.toolTip = MLRTip( toolTip );
      return t;
   }

   m_Row( ...items )
   {
      const row = new HorizontalSizer;
      row.spacing = 6;
      for ( const c of items )
         if ( c === null )
            row.addStretch();
         else if ( Array.isArray( c ) )
            row.add( c[0], c[1] );
         else
            row.add( c );
      return row;
   }

   m_Build()
   {
      this.windowTitle = TITLE + " " + VERSION;

      // ---- the preview ----------------------------------------------------
      this.preview = new MLRAnimPreview( this );
      this.preview.setScaledMinSize( 480, 320 );
      this.preview.message = "Click an image on the right to see it; press Add to make it a frame.";
      this.preview.toolTip = MLRTip( "The selected frame as it will be written, or the open image you clicked. Drag a rectangle over a frame to keep only that part of the " +
         "images, in every frame." );
      this.preview.onRegion = ( x0, y0, x1, y1 ) => this.setRegion( x0, y0, x1, y1 );
      this.playButton = this.m_Button( this, "Play", "Play the frames with their times, as the file will.", () => this.setPlaying( !this.playing ), [ "Stop" ] );
      this.playButton.icon = this.scaledResource( ":/icons/play.png" );
      MLRSetButtonWidth( this.playButton, this.playButton.font.width( "Play" ) + this.logicalPixelsToPhysical( MLR_DIALOG_BUTTON_PAD + 24 ) );
      this.backButton = this.m_Button( this, "<", "The frame before.", () => this.step( -1 ) );
      this.forwardButton = this.m_Button( this, ">", "The next frame.", () => this.step( 1 ) );
      for ( const b of [ this.backButton, this.forwardButton ] )
         MLRSetButtonWidth( b, this.logicalPixelsToPhysical( 36 ), true );
      this.frameLabel = this.m_Label( this, "" );
      this.frameLabel.setScaledMinWidth( 60 );   // (a long name must not widen the window)
      this.frameLabel.onResize = () => this.m_ShowFrameText();
      this.wholeButton = this.m_Button( this, "Whole image", "Take the whole images again, not only a part of them.", () => this.setWhole(), [ "Whole images" ] );
      const playRow = this.m_Row( this.playButton, this.backButton, this.forwardButton, [ this.frameLabel, 100 ], this.wholeButton );
      const left = new VerticalSizer;
      left.spacing = 6;
      left.add( this.preview, 100 );
      left.add( playRow );

      // ---- the panel ------------------------------------------------------
      // (the two lists share the height that the rest leaves, so that the panel
      // fits a small screen without scrolling)
      this.panel = new Control( this );
      this.panel.setScaledFixedWidth( MLR_ANIM_PANEL_WIDTH );
      this.panel.sizer = new VerticalSizer;
      this.panel.sizer.spacing = 6;
      this.bars = [];
      const Section = ( title, share ) =>
      {
         const section = new Control( this.panel );
         section.sizer = new VerticalSizer;
         section.sizer.spacing = 6;
         const bar = new SectionBar( this.panel, title );
         bar.setSection( section );
         // (SectionBar's own way fits the window to its contents)
         bar.toggleSection = () =>
         {
            section.visible = !section.visible;
         };
         this.bars.push( bar );
         this.panel.sizer.add( bar );
         this.panel.sizer.add( section, share );
         return section;
      };
      const labelWidth = this.font.width( "Stretch linear images:M" );

      const images = Section( "1  Open Images", 40 );
      this.imageTree = this.m_Tree( images, [ "", "Image", "Size", "Kind" ], 58,
         "The images open in PixInsight. Click one to see it; with Ctrl or Shift, select several. The numbers in front are the order in which Add puts them in " +
         "the animation: the order of your clicks. A double-click adds an image at once." );
      this.imageTree.onNodeSelectionUpdated = () => this.m_ImagesSelected();
      // (a click on an image that is selected already)
      this.imageTree.onNodeClicked = node =>
      {
         if ( node !== null && node.selected && node.at !== undefined )
            this.lookAt( this.session.images[node.at].id );
      };
      this.imageTree.onNodeDoubleClicked = node =>
      {
         this.addImages( [ this.session.images[node.at].id ] );
      };
      images.sizer.add( this.imageTree, 100 );
      this.addButton = this.m_Button( images, "Add", "Put the selected images into the animation, in the order of their numbers, after the selected frame. " +
                                      "An image can be added as often as you like.", () => this.addImages() );
      this.correctionButton = this.m_Button( images, "Add correction",
         "Add a frame that shows only what the correction took away: the first image minus the second one, brightened. Select the image before and the " +
         "image after the correction; with none selected, the first two images of the frames are taken.", () => this.addCorrection() );
      images.sizer.add( this.m_Row( this.addButton, this.correctionButton, null ) );

      this.openStretch = new MLRAnimAmountControl( images, "", MLR_ANIM_BASIC,
         "How the image you click is brightened here, in the preview. It changes nothing in the frames.\n\nBasic STF, Boosted STF and the slider: an automatic stretch " +
         "that this script works out from the image.\nPI Stretch: the stretch the image has on PixInsight's screen now.\n\nLinear images start with Basic STF and stretched " +
         "ones with None. Each of the two kinds keeps what you choose for it.",
         "The strength of the stretch in the preview, from none (left) to the strongest (right). Double-click to return to Basic STF, or to None for a stretched image.",
         amount => this.setLookAmount( amount ) );
      this.m_ShowLookAmount( "linear" );
      images.sizer.add( this.m_Row( this.m_Label( images, "Preview stretch:", labelWidth ), [ this.openStretch.combo, 50 ], [ this.openStretch.slider, 50 ] ) );

      const frames = Section( "2  Frames", 60 );
      this.frameTree = this.m_Tree( frames, [ "", "Name", "Time", "Starless", "Stretch" ], 80,
         "The frames in the order they are shown, from the top; after the last one it starts again. Click a frame to see it; with Ctrl or Shift, " +
         "select several to move, double or remove them together." );
      this.frameTree.onNodeSelectionUpdated = () => this.m_FramesSelected();
      this.frameTree.onNodeClicked = node =>
      {
         if ( node !== null && node.selected && node.at !== undefined && (this.playing || this.looking !== null || this.shown !== node.at) )
         {
            this.setPlaying( false );
            this.showFrame( node.at );
         }
      };
      frames.sizer.add( this.frameTree, 100 );
      this.upButton = this.m_Button( frames, "Up", "Show the selected frames earlier.", () => this.moveFrames( -1 ) );
      this.downButton = this.m_Button( frames, "Down", "Show the selected frames later.", () => this.moveFrames( 1 ) );
      this.duplicateButton = this.m_Button( frames, "Duplicate", "Add copies of the selected frames after them, with their names and times.", () => this.duplicateFrames() );
      this.removeButton = this.m_Button( frames, "Remove", "Take the selected frames out of the animation. The images stay open.", () => this.removeFrames() );
      this.clearButton = this.m_Button( frames, "Clear", "Remove all frames.", () => this.clearFrames() );
      frames.sizer.add( this.m_Row( this.upButton, this.downButton, this.duplicateButton, this.removeButton, null, this.clearButton ) );
      this.secondsEdit = this.m_Number( frames, "Seconds per frame:", MLR_ANIM_SECONDS_MIN, MLR_ANIM_SECONDS_MAX, 2, 1, labelWidth,
         "How long each frame stays, in seconds. Frames with a time of their own keep it.", value =>
         {
            this.session.seconds = MLRAnimSeconds( value );
            this.m_TimesChanged();
         } );
      this.ownCheck = this.m_Check( frames, "This one:", false, "Give the selected frames a time of their own, for example a longer one for the last frame.",
                                    checked => this.setOwnTime( checked ? this.ownEdit.value : null ) );
      this.ownEdit = this.m_Number( frames, "", MLR_ANIM_SECONDS_MIN, MLR_ANIM_SECONDS_MAX, 2, 1, 0, "How long the selected frames stay, in seconds.",
                                    value => this.setOwnTime( value ) );
      this.ownEdit.label.hide();
      frames.sizer.add( this.m_Row( this.secondsEdit, null, this.ownCheck, this.ownEdit ) );
      this.ownStretch = new MLRAnimAmountControl( frames, "As set in 3 Look", null,
         "How the selected frames are brightened, whatever 3 Look says. Use it when an image was taken for linear and is not, or the other way round. " +
         "PI Stretch takes the stretch the image has on PixInsight's screen.\n\nFor a correction, None shows its light evenly from black to white; the others lift the faint parts.",
         "Give the selected frames an amount of their own, from none (left) to the strongest (right). Double-click to have them as set in 3 Look again.",
         amount => this.setOwnStretch( amount ) );
      frames.sizer.add( this.m_Row( this.m_Label( frames, "Its stretch:", labelWidth ), [ this.ownStretch.combo, 50 ], [ this.ownStretch.slider, 50 ] ) );
      this.contrastCheck = this.m_Check( frames, "Contrast", false, MLR_ANIM_CONTRAST_TIP, checked => this.setContrast( checked ) );
      this.contrastSlider = new HorizontalSlider( frames );
      this.contrastSlider.setRange( 0, 100 );
      this.contrastSlider.setScaledMinWidth( 100 );
      this.contrastSlider.value = this.contrastAmount;
      this.contrastSlider.toolTip = MLRTip( MLR_ANIM_STRENGTH_TIP );
      this.contrastSlider.onValueUpdated = value => this.setContrastAmount( value );
      this.contrastSlider.onMouseDoubleClick = () =>
      {
         this.contrastSlider.value = MLR_CONTRAST_STRENGTH;
         this.setContrastAmount( MLR_CONTRAST_STRENGTH );
      };
      frames.sizer.add( this.m_Row( this.m_Label( frames, "Its contrast:", labelWidth ), [ this.contrastCheck, 50 ], [ this.contrastSlider, 50 ] ) );
      this.starlessCheck = this.m_Check( frames, "Starless", false, (this.starTools.length > 0) ? MLR_ANIM_STARLESS_TIP : MLR_ANIM_STARLESS_NONE_TIP,
                                         checked => this.setStarless( checked ) );
      this.starToolCombo = this.m_Combo( frames, this.starTools, "The star removal tool that Starless uses, for all frames.\n\n" + MLR_STAR_TOOLS_MISSING_TIP,
                                         index => this.setStarTool( this.starTools[index] ) );
      // D474: one alone is shown too, so that it can be seen which one runs
      this.starToolCombo.visible = this.starTools.length > 0;
      frames.sizer.add( this.m_Row( this.m_Label( frames, "Its stars:", labelWidth ), this.starlessCheck, null, this.starToolCombo ) );
      this.captionEdit = new Edit( frames );
      this.captionEdit.toolTip = MLRTip( "The name shown in the selected frame. At first the image's name in PixInsight; type what you like, for example Before." );
      this.captionEdit.onTextUpdated = text => this.setCaption( text );
      frames.sizer.add( this.m_Row( this.m_Label( frames, "Its name:", labelWidth ), [ this.captionEdit, 100 ] ) );

      const look = Section( "3  Look", 0 );
      this.stretch = new MLRAnimAmountControl( look, "", MLR_ANIM_BASIC,
         "How linear images are brightened; images that are stretched already stay as they are. Your images are not changed.\n\n" +
         "None: shown as they are, almost black.\nBasic STF: an automatic stretch as PixInsight's, worked out by this script.\nBoosted STF: the same, much brighter, for faint " +
         "reflections.\nPI Stretch: the stretch each image has on PixInsight's screen now. Images without one get Basic STF.\n\n" +
         "The slider takes every amount of this script's own stretch.",
         "How strong the stretch of linear images is, from none (left) to the strongest (right). Basic STF is at a quarter of the way and Boosted STF at half; " +
         "beyond it faint light stands out still more, and the noise too. Double-click to return to Basic STF.",
         amount => this.setLook( "stretch", amount ) );
      look.sizer.add( this.m_Row( this.m_Label( look, "Stretch linear images:", labelWidth ), [ this.stretch.combo, 50 ], [ this.stretch.slider, 50 ] ) );
      const LookCheck = ( key, text, toolTip ) =>
         this.m_Check( look, text, this.session.look[key], toolTip, checked => this.setLook( key, checked ) );
      this.alikeCheck = LookCheck( "alike", "Same stretch for images alike",
         "Images that show the same picture, as before and after a correction, are brightened in exactly the same way, so that only what was corrected " +
         "changes. Untick to brighten each image on its own." );
      this.linkedCheck = LookCheck( "linked", "Link the colour channels",
         "Brighten red, green and blue alike. Leave it off for images whose colour is not calibrated yet: their background then turns grey." );
      this.namesCheck = LookCheck( "names", "Show the name in the frames",
         "Write each frame's name in the picture, at the place chosen on the right. The names can be changed under 2 Frames." );
      this.placeCombo = this.m_Combo( look, MLR_ANIM_PLACES.map( p => p.text ), "Where the names stand in the picture, in every frame.", index =>
         this.setLook( "place", MLR_ANIM_PLACES[index].key ) );
      look.sizer.add( this.m_Row( this.alikeCheck, null, this.linkedCheck ) );
      look.sizer.add( this.m_Row( this.namesCheck, null, this.placeCombo ) );
      this.panel.sizer.addStretch( 1 );

      const middle = new HorizontalSizer;
      middle.spacing = 8;
      middle.add( left, 100 );
      middle.add( this.panel );

      // ---- the file -------------------------------------------------------
      this.formatCombo = this.m_Combo( this, MLR_ANIM_FORMATS.map( f => f.text ),
         "Animated WebP: small files in full colour; every current web browser shows them.\nAnimated GIF: shown everywhere, also by old programs and forums, " +
         "but larger, and with 255 colours at most.\nWebM video: small files in full colour, for sites that take videos. It ends after its rounds.\n\n" +
         "AstroBin lists animated GIF and WebM video among the files it takes, but not WebP. A GIF repeats without end there; a video has better colours and a smaller file.", () =>
         {
            this.m_EnableControls();
            this.m_Status( "" );
         } );
      this.qualityEdit = this.m_Number( this, "Quality:", 1, 100, 0, 90, 0,
         "WebP and WebM: lower values make smaller files. 90 is hard to tell from 100. WebP with 100 writes every pixel exactly.", () => {} );
      this.roundsEdit = this.m_Number( this, "Rounds:", 1, MLR_ANIM_ROUNDS_MAX, 0, 5, 0,
         "Video only: how often all frames are shown, one after the other, before the video ends. Animated WebP and GIF go on without end.", () => {} );
      this.longestEdit = this.m_Number( this, "Longest side (px):", MLR_ANIM_SIDE_MIN, MLR_ANIM_SIDE_MAX, 0, 1200, 0,
         "The size of the picture: its longer side in pixels. Larger images are made smaller; nothing is ever enlarged.", value =>
         {
            this.session.longest = value;
            this.changed();
         } );
      this.sizeLabel = this.m_Label( this, "" );
      const outRow = this.m_Row( this.m_Label( this, "4  Output:" ), this.formatCombo, this.qualityEdit, this.roundsEdit, this.longestEdit, [ this.sizeLabel, 100 ] );
      this.folderEdit = new Edit( this );
      this.folderEdit.readOnly = true;
      this.folderEdit.toolTip = MLRTip( "The folder the file is written to." );
      this.folderButton = this.m_Button( this, "Choose...", "Choose the folder the file is written to.", () => this.chooseFolder() );
      this.nameEdit = new Edit( this );
      this.nameEdit.setMinWidth( this.font.width( "a file name of ordinary length" ) );
      this.nameEdit.toolTip = MLRTip( "The file's name, without its ending. A file that is there already is never replaced: the new one gets a number." );
      this.nameEdit.onTextUpdated = text =>
      {
         this.nameTyped = text.trim().length > 0;
      };
      this.openCheck = this.m_Check( this, "Open the folder when done", true, "Show the folder in the file browser after the file was written.", null );
      const fileRow = this.m_Row( this.m_Label( this, "Folder:" ), [ this.folderEdit, 60 ], this.folderButton, this.m_Label( this, "Name:" ), [ this.nameEdit, 40 ], this.openCheck );

      this.statusLabel = new Label( this );
      this.statusLabel.wordWrapping = true;
      this.statusLabel.frameStyle = FrameStyle_Box;
      this.statusLabel.margin = 4;
      this.statusLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.statusLabel.setMinHeight( 2*this.font.lineSpacing + this.logicalPixelsToPhysical( 12 ) );

      this.pageButton = new ToolButton( this );
      this.pageButton.icon = this.scaledResource( ":/process-interface/browse-documentation.png" );
      this.pageButton.setScaledFixedSize( 24, 24 );
      this.pageButton.toolTip = MLRTip( MLR_ANIM_HELP_TIP );
      this.pageButton.onClick = () => this.showHelp();
      this.versionLabel = this.m_Label( this, "Version " + VERSION );
      this.helpButton = this.m_Button( this, "Help", MLR_ANIM_HELP_TIP, () => this.showHelp() );
      this.createButton = this.m_Button( this, "Create", "Write the animation. This window stays open.", () => this.create() );
      this.createButton.icon = this.scaledResource( ":/icons/ok.png" );
      this.closeButton = this.m_Button( this, "Close", "Close this window. Your images are not changed.", () =>
      {
         this.m_Closing();
         this.cancel();
      } );
      this.closeButton.icon = this.scaledResource( ":/icons/close.png" );
      for ( const b of [ this.createButton, this.closeButton ] )
         MLRSetButtonWidth( b, MLRButtonTextWidth( b ) + this.logicalPixelsToPhysical( 20 ) );
      this.reportButton = MLRReportButton( this );
      const buttons = this.m_Row( this.pageButton, this.reportButton, this.versionLabel, null, this.helpButton, this.createButton, this.closeButton );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( middle, 100 );
      this.sizer.add( outRow );
      this.sizer.add( fileRow );
      this.sizer.add( this.statusLabel );
      this.sizer.add( buttons );
      this.userResizable = true;
      this.autoDefaultButton = false;
      this.adjustToContents();
      const room = this.availableScreenRect;
      this.setMinSize( Math.min( this.logicalPixelsToPhysical( MLR_ANIM_MIN_WIDTH ), room.width ),
                       Math.min( this.logicalPixelsToPhysical( MLR_ANIM_MIN_HEIGHT ), room.height ) );
      this.resize( Math.min( this.logicalPixelsToPhysical( 1280 ), Math.round( 0.95*room.width ) ),
                   Math.min( this.logicalPixelsToPhysical( 900 ), Math.round( 0.9*room.height ) ) );
   }

   m_EnableControls()
   {
      const ready = this.started && !this.busy;
      const n = this.session.frames.length;
      const some = ready && this.selected.length > 0;
      this.panel.enabled = ready;
      this.addButton.enabled = this.picked.length > 0;
      this.correctionButton.enabled = this.session.images.length > 1;
      for ( const c of [ this.upButton, this.downButton, this.duplicateButton, this.removeButton, this.ownCheck, this.contrastCheck ] )
         c.enabled = some;
      // (the contrast takes the stretch's place)
      this.ownStretch.enabled = some && !this.contrastCheck.checked;
      this.contrastSlider.enabled = some && this.contrastCheck.checked;
      this.ownEdit.enabled = some && this.ownCheck.checked;
      this.captionEdit.enabled = some && this.selected.length === 1;
      this.starlessCheck.enabled = some && this.starTools.length > 0 && this.m_ImageFrames().length > 0;
      this.starToolCombo.enabled = ready;
      this.placeCombo.enabled = ready && this.session.look.names;
      this.clearButton.enabled = n > 0;
      for ( const c of [ this.playButton, this.backButton, this.forwardButton ] )
         c.enabled = ready && n > 1;
      this.wholeButton.enabled = ready && this.session.region !== null;
      const format = MLR_ANIM_FORMATS[this.formatCombo.currentItem];
      this.qualityEdit.enabled = ready && format.most > 0;
      this.roundsEdit.enabled = ready && format.video;
      for ( const c of [ this.formatCombo, this.longestEdit, this.folderButton, this.nameEdit ] )
         c.enabled = ready;
      this.createButton.enabled = ready && n > 1;
   }

   // -------------------------------------------------------------------------
   // Work
   // -------------------------------------------------------------------------

   /*
    * Runs fn() with a note over the preview. Closing the window stops it (then
    * null is returned).
    */
   m_Run( title, fn )
   {
      const T = new ElapsedTime;
      this.runLog.step( title, "" );
      const Show = label => this.preview.setBusy( [ title, MLR_ANIM_STEP_TEXTS[label] || "", MLRFormatElapsed( T.value ) + " elapsed" ] );
      this.busy = true;
      this.cancelRequested = false;
      this.m_EnableControls();
      const hook = MLRHeartbeatHook( { interval: 0.1, userInput: true, onTick: label => Show( label ), cancelled: () => this.cancelRequested,
                                       cancelText: "MLR: cancelled" } );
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
    * Looks at the open images; the first thing that happens.
    */
   start()
   {
      if ( this.busy || this.started )
         return;
      this.m_Run( "Looking at the open images", () => this.session.list() );
      if ( this.closed )
         return;
      this.started = true;
      this.m_Filling = true;
      this.imageTree.clear();
      this.session.images.forEach( ( q, k ) =>
      {
         const node = new TreeBoxNode( this.imageTree );
         node.at = k;
         [ "", q.id, q.width + " x " + q.height, ((q.channels > 1) ? "Colour" : "Grey") + (q.linear ? ", linear" : ", stretched") ].forEach( ( t, c ) => node.setText( c, t ) );
         node.setToolTip( 1, MLRTip( (q.file !== q.id) ? q.id + "\n" + q.file : q.id ) );
         node.setToolTip( 3, MLRTip( q.linear ? "Taken for linear: it is brightened as 3 Look says." :
                                        "Taken for stretched already, by its history or its bright background: it is shown as it is. 2 Frames can change that for a frame." ) );
      } );
      this.imageTree.setColumnWidth( 0, this.font.width( "00M" ) );
      for ( let c = 1; c < 4; ++c )
         this.imageTree.adjustColumnWidthToContents( c );
      // D454: a long name loses its middle, as in the frames' list, and the
      // size and the kind stay in view: an image and its corrected copy often
      // differ only at the end of the name
      const T = this.imageTree;
      let room = T.width - this.logicalPixelsToPhysical( MLR_ANIM_BAR_WIDTH ) - this.font.width( "00M" );
      for ( const c of [ 2, 3 ] )
      {
         let w = T.columnWidth( c );
         for ( let k = 0; k < T.numberOfChildren; ++k )
            w = Math.max( w, T.font.width( T.child( k ).text( c ) ) + this.logicalPixelsToPhysical( 14 ) );
         T.setColumnWidth( c, w );
         room -= w;
      }
      if ( T.columnWidth( 1 ) > room )
         T.setColumnWidth( 1, Math.max( room, this.logicalPixelsToPhysical( 100 ) ) );
      this.m_Filling = false;
      if ( this.folder === "" )
      {
         const q = this.session.images.find( i => i.folder.length > 0 );
         this.setFolder( (q !== undefined) ? q.folder : File.homeDirectory );
      }
      this.m_ShowFrames();
      this.m_Status( "" );
      this.m_EnableControls();
   }

   /*
    * Something changed that the pictures show: they are made again after a pause;
    * while a slider moves, again and again.
    */
   changed( moving )
   {
      this.m_Seen();
      if ( moving === true && this.settleTimer.isRunning )
         return;
      this.settleTimer.stop();
      this.settleTimer.interval = (moving === true) ? MLR_ANIM_MOVING_DELAY : MLR_ANIM_SETTLE_DELAY;
      this.settleTimer.start();
   }

   /*
    * The pictures as everything is set now.
    */
   refresh()
   {
      this.settleTimer.stop();
      if ( this.closed || !this.started )
         return;
      if ( this.busy || this.reading )
      {
         this.settleTimer.start();
         return;
      }
      const playing = this.playing;
      this.setPlaying( false );
      const s = this.session;
      if ( s.frames.length === 0 )
         this.pictures = [];
      else
      {
         // (what needs no reading is drawn at once: the note over the preview locks
         // the panel, and a name being typed would lose the keyboard)
         const made = s.ready() ? s.pictures() : this.m_Run( "Preparing the frames", () =>
         {
            s.prepare();
            return s.pictures();
         } );
         if ( this.closed || made === null )
            return;
         this.pictures = made;
      }
      this.m_ShowFrames();
      this.m_Status( s.starNote );
      s.starNote = "";
      this.m_EnableControls();
      if ( this.looking !== null )
      {
         this.m_ShowImage();
         return;
      }
      this.showFrame( this.shown );
      if ( playing )
         this.setPlaying( true );
   }

   /*
    * Shows an open image instead of a frame (null: the frame again).
    */
   lookAt( id )
   {
      if ( this.looking === id )
         return;
      if ( id === null )
      {
         this.showFrame( this.shown );
         return;
      }
      this.setPlaying( false );
      this.looking = id;
      this.m_ShowLookAmount( MLRAnimSession.lookKind( this.session.image( id ) ) );
      this.changed( true );
   }

   /*
    * The stretch of the open images in the preview; the one clicked last shows it.
    */
   setLookAmount( amount )
   {
      const last = (this.picked.length > 0) ? this.session.images[this.picked[this.picked.length - 1]].id : null;
      const id = (this.looking !== null) ? this.looking : last;
      this.session.lookAmounts[(id !== null) ? MLRAnimSession.lookKind( this.session.image( id ) ) : "linear"] = amount;
      if ( this.looking !== null )
         this.changed( true );
      else if ( last !== null )
         this.lookAt( last );
   }

   /*
    * The control has the stretch of the kind of image that is looked at.
    */
   m_ShowLookAmount( kind )
   {
      this.openStretch.reset = (kind === "linear") ? MLR_ANIM_BASIC : 0;
      this.openStretch.show( this.session.lookAmounts[kind], this.openStretch.reset );
   }

   /*
    * Draws the open image that is looked at. The panel is not locked while it is
    * read, so that the second click of a double-click, or a click on another image,
    * is taken at once; then what was read so far is of no use.
    */
   m_ShowImage()
   {
      const s = this.session;
      const id = this.looking;
      if ( !s.imageRead( id ) )
      {
         const T = new ElapsedTime;
         const hook = MLRHeartbeatHook( { interval: 0.05, userInput: true, cancelled: () => this.closed || this.looking !== id, cancelText: "MLR: cancelled", onTick: () =>
         {
            if ( T.value > MLR_ANIM_READ_NOTE && !this.busy )
               this.preview.setBusy( [ "Reading " + id ] );
         } } );
         this.reading = true;
         try
         {
            MLRWithHeartbeat( hook, () => s.readImage( id ) );
         }
         catch ( x )
         {
            if ( !MLRIsCancel( x ) )
               throw x;
            return;
         }
         finally
         {
            this.reading = false;
            if ( !this.closed )
               this.preview.setBusy( null );
         }
      }
      const p = s.imagePicture( id );
      this.lookedHow = p.how;
      this.preview.showPicture( p.bitmap, false );
      this.m_ShowFrameText();
   }

   /*
    * The names of the image and frame lists' selections.
    */
   m_ImagesSelected()
   {
      if ( this.m_Filling )
         return;
      const on = [];
      for ( let k = 0; k < this.imageTree.numberOfChildren; ++k )
         if ( this.imageTree.child( k ).selected )
            on.push( k );
      this.picked = MLRAnimPicked( this.picked, on );
      for ( let k = 0; k < this.imageTree.numberOfChildren; ++k )
      {
         const at = this.picked.indexOf( k );
         this.imageTree.child( k ).setText( 0, (at >= 0) ? String( at + 1 ) : "" );
      }
      if ( this.picked.length === 0 )
         this.m_ShowLookAmount( "linear" );
      this.lookAt( (this.picked.length > 0) ? this.session.images[this.picked[this.picked.length - 1]].id : null );
      this.m_EnableControls();
   }

   m_FramesSelected()
   {
      if ( this.m_Filling )
         return;
      const on = [];
      for ( let k = 0; k < this.frameTree.numberOfChildren; ++k )
         if ( this.frameTree.child( k ).selected )
            on.push( k );
      const fresh = on.filter( k => this.selected.indexOf( k ) < 0 );
      this.selected = on;
      if ( on.length > 0 )
      {
         this.setPlaying( false );
         this.showFrame( (fresh.length > 0) ? fresh[fresh.length - 1] : on[0] );
      }
      this.m_ShowOwn();
      this.m_EnableControls();
   }

   /*
    * The list of frames as the session has it.
    */
   m_ShowFrames()
   {
      const s = this.session;
      const stretches = s.ready() ? s.stretches() : null;
      this.amounts = (stretches !== null) ? stretches.map( t => t.amount ) : [];
      this.m_Filling = true;
      const n = s.frames.length;
      while ( this.frameTree.numberOfChildren > n )
         this.frameTree.remove( this.frameTree.numberOfChildren - 1 );
      while ( this.frameTree.numberOfChildren < n )
         new TreeBoxNode( this.frameTree );
      s.frames.forEach( ( f, k ) =>
      {
         const node = this.frameTree.child( k );
         node.at = k;
         let how = "";
         let tip = "";
         if ( stretches !== null )
         {
            const t = stretches[k];
            how = MLRAnimAmountText( t.amount ) + ((t.as !== k) ? ", as " + (t.as + 1) : "") + (t.missing ? " (none in PI)" : "");
            tip = t.missing ? "PixInsight shows this image without a stretch, so it has this script's basic one." : (t.as !== k) ? "Brightened exactly as frame " + (t.as + 1) + ", which shows the same picture." :
                                 ((f.source.length > 1) ? "What the correction took away, from black (nothing) to white (the most)." : "");
         }
         if ( f.contrast !== null )
         {
            how = "Contrast " + f.contrast;
            tip = (f.source.length > 1) ? "Mid-grey where nothing was changed, lighter where light was taken away, darker where it was added." :
                                          "The background is mid-grey: light that is left is lighter, light taken out in excess is darker.";
         }
         [ String( k + 1 ), f.caption, s.secondsOf( f ).toFixed( 2 ) + " s", f.starless ? "yes" : "", how ].forEach( ( t, c ) => node.setText( c, t ) );
         node.setToolTip( 1, MLRTip( (f.source.length > 1) ? f.source[0] + " minus " + f.source[1] : f.source[0] ) );
         node.setToolTip( 2, MLRTip( (f.seconds !== null) ? "Its own time." : "The time of all frames." ) );
         node.setToolTip( 3, MLRTip( f.starless ? "Shown without its stars." : ((f.source.length > 1) ? "A correction has no stars: they are the same before and after, and cancel." : "") ) );
         node.setToolTip( 4, MLRTip( tip ) );
         node.selected = this.selected.indexOf( k ) >= 0;
      } );
      this.frameTree.setColumnWidth( 0, this.font.width( "00M" ) );
      this.frameTree.setColumnWidth( 1, this.logicalPixelsToPhysical( 150 ) );
      for ( let c = 2; c < 5; ++c )
         this.frameTree.adjustColumnWidthToContents( c );
      this.m_Filling = false;
      if ( !this.nameTyped )
         this.nameEdit.text = (n > 0) ? s.frames[0].source[0] + "_compare" : "compare";
      const size = s.size();
      this.sizeLabel.text = (size !== null) ? size.width + " x " + size.height + " pixels" : "";
      this.m_ShowOwn();
   }

   /*
    * The selected frames' own time, stretch and name.
    */
   m_ShowOwn()
   {
      const f = (this.selected.length > 0) ? this.session.frames[this.selected[0]] : null;
      this.m_Showing = true;
      this.ownCheck.checked = f !== null && f.seconds !== null;
      this.ownEdit.setValue( (f !== null) ? this.session.secondsOf( f ) : this.session.seconds );
      const used = this.amounts[this.selected[0]];
      this.ownStretch.show( (f !== null) ? f.stretch : null, (used !== undefined) ? used : this.session.look.stretch );
      this.contrastCheck.checked = f !== null && f.contrast !== null;
      const strength = (f !== null && f.contrast !== null) ? f.contrast : this.contrastAmount;
      if ( this.contrastSlider.value !== strength )
         this.contrastSlider.value = strength;
      this.starlessCheck.checked = this.m_ImageFrames().slice( 0, 1 ).some( q => q.starless );
      if ( this.captionEdit.text !== ((f !== null) ? f.caption : "") )
         this.captionEdit.text = (f !== null) ? f.caption : "";
      this.m_Showing = false;
   }

   /*
    * What the session is set to, in the controls.
    */
   m_ShowControls()
   {
      const s = this.session;
      this.stretch.show( s.look.stretch, s.look.stretch );
      this.alikeCheck.checked = s.look.alike;
      this.linkedCheck.checked = s.look.linked;
      this.namesCheck.checked = s.look.names;
      this.placeCombo.currentItem = MLR_ANIM_PLACES.findIndex( p => p.key === s.look.place );
      if ( this.starTools.length > 0 )
         this.starToolCombo.currentItem = this.starTools.indexOf( s.starTool );
      this.secondsEdit.setValue( s.seconds );
      this.longestEdit.setValue( s.longest );
      this.m_EnableControls();
   }

   // -------------------------------------------------------------------------
   // Images and frames
   // -------------------------------------------------------------------------

   /*
    * Puts frames after the last selected one (none: at the end), and selects
    * them.
    */
   m_Insert( frames )
   {
      const s = this.session;
      const at = (this.selected.length > 0) ? Math.max( ...this.selected ) + 1 : s.frames.length;
      const canvas = JSON.stringify( s.canvas() );
      s.frames.splice( at, 0, ...frames );
      if ( JSON.stringify( s.canvas() ) !== canvas )
         s.region = null;
      this.selected = frames.map( ( f, k ) => at + k );
      this.shown = at;
      this.looking = null;
      this.m_ShowFrames();
      this.changed();
   }

   /*
    * Adds images (their ids; none given: the selected ones, in the order of the
    * clicks).
    */
   addImages( ids )
   {
      if ( this.busy || !this.started )
         return;
      const list = Array.isArray( ids ) ? ids : this.picked.map( k => this.session.images[k].id );
      if ( list.length > 0 )
         this.m_Insert( list.map( id => this.session.newFrame( [ id ] ) ) );
   }

   /*
    * A frame of what the correction took away, between the first two selected
    * images, else the first two images of the frames.
    */
   addCorrection()
   {
      if ( this.busy || !this.started )
         return;
      const s = this.session;
      let ids = this.picked.map( k => s.images[k].id );
      if ( ids.length < 2 )
         ids = s.frames.filter( f => f.source.length === 1 ).map( f => f.source[0] ).filter( ( id, k, a ) => a.indexOf( id ) === k );
      if ( ids.length < 2 )
      {
         this.m_Status( "Select two images first, the one before and the one after the correction: click the first, then the second with Ctrl." );
         return;
      }
      const fault = s.correctionFault( ids[0], ids[1] );
      if ( fault.length > 0 )
      {
         this.m_Status( fault );
         return;
      }
      this.m_Insert( [ s.newFrame( ids.slice( 0, 2 ) ) ] );
   }

   m_Take( r )
   {
      const s = this.session;
      const canvas = JSON.stringify( s.canvas() );
      s.frames = r.frames;
      if ( JSON.stringify( s.canvas() ) !== canvas )
         s.region = null;
      this.selected = r.selected;
      this.shown = (r.selected.length > 0) ? r.selected[0] : 0;
      this.looking = null;
      this.m_ShowFrames();
      this.changed();
   }

   moveFrames( by )
   {
      this.m_Take( MLRAnimMove( this.session.frames, this.selected, by ) );
   }

   duplicateFrames()
   {
      this.m_Take( MLRAnimDuplicate( this.session.frames, this.selected ) );
   }

   removeFrames()
   {
      this.m_Take( MLRAnimRemove( this.session.frames, this.selected ) );
   }

   clearFrames()
   {
      this.m_Take( { frames: [], selected: [] } );
   }

   /*
    * What is changed now is seen in the frames only: one of the selected ones
    * takes the place of an open image.
    */
   m_BackToFrame()
   {
      if ( this.looking !== null && this.pictures.length > 0 )
         this.showFrame( (this.selected.length === 0 || this.selected.indexOf( this.shown ) >= 0) ? this.shown : this.selected[0] );
   }

   /*
    * One value of all selected frames.
    */
   m_SetOwn( key, value )
   {
      if ( this.m_Showing )
         return false;
      for ( const k of this.selected )
         this.session.frames[k][key] = value;
      if ( this.selected.length > 0 )
         this.m_BackToFrame();
      return this.selected.length > 0;
   }

   setOwnTime( value )
   {
      if ( this.m_SetOwn( "seconds", (value !== null) ? MLRAnimSeconds( value ) : null ) )
         this.m_TimesChanged();
      this.m_EnableControls();
   }

   setOwnStretch( amount )
   {
      if ( this.m_SetOwn( "stretch", amount ) )
         this.changed( true );
   }

   /*
    * The main script's contrast for the selected frames, in place of a stretch
    * (D446).
    */
   setContrast( on )
   {
      if ( !this.m_SetOwn( "contrast", on ? this.contrastAmount : null ) )
         return;
      this.m_ShowFrames();
      this.m_EnableControls();
      this.changed();
   }

   setContrastAmount( value )
   {
      if ( this.m_Showing || !this.contrastCheck.checked )
         return;
      this.contrastAmount = value;
      if ( this.m_SetOwn( "contrast", value ) )
         this.changed( true );
   }

   setCaption( text )
   {
      if ( this.m_SetOwn( "caption", text ) )
         this.changed();
   }

   /*
    * The selected frames that show one image, not a correction.
    */
   m_ImageFrames()
   {
      return this.selected.map( k => this.session.frames[k] ).filter( f => f.source.length === 1 );
   }

   /*
    * The names say it too (D425), in the list and the field at once.
    */
   setStarless( on )
   {
      if ( this.m_Showing )
         return;
      for ( const f of this.m_ImageFrames() )
         MLRAnimSetStarless( f, on );
      this.m_BackToFrame();
      this.m_ShowFrames();
      this.changed();
   }

   setStarTool( name )
   {
      this.session.setStarTool( name );
      if ( this.session.frames.some( f => f.starless ) )
         this.changed();
   }

   /*
    * The note while a star removal tool runs: it gives no sign of its own.
    */
   m_ShowStarsBusy( q )
   {
      this.preview.setBusy( [ "Removing the stars of " + q.id, this.session.starTool + " is running on a copy of the image.", "Your image is not changed." ] );
      CoreApplication.processEvents( true );
   }

   setLook( key, value )
   {
      this.session.look[key] = value;
      this.m_BackToFrame();
      this.m_EnableControls();
      this.changed( key === "stretch" );
   }

   /*
    * The times alone do not change a picture.
    */
   m_TimesChanged()
   {
      this.m_ShowFrames();
      this.m_ShowFrameText();
      this.m_Status( "" );
      this.m_Seen();
   }

   /*
    * Only a part of the images: a rectangle of the picture shown (its pixels).
    */
   setRegion( x0, y0, x1, y1 )
   {
      const s = this.session;
      const size = s.size();
      if ( size === null || this.busy )
         return;
      const r = s.shownRegion();
      const k = r.width/size.width;
      const l = r.height/size.height;
      if ( (x1 - x0)*k < MLR_ANIM_REGION_MIN || (y1 - y0)*l < MLR_ANIM_REGION_MIN )
         return;
      s.region = MLRAnimRegion( s.canvas(), { x: r.x + k*x0, y: r.y + l*y0, width: k*(x1 - x0), height: l*(y1 - y0) } );
      this.changed();
   }

   setWhole()
   {
      this.session.region = null;
      this.m_BackToFrame();
      this.changed();
   }

   // -------------------------------------------------------------------------
   // The preview
   // -------------------------------------------------------------------------

   showFrame( k )
   {
      const n = this.pictures.length;
      this.shown = Math.max( 0, Math.min( n - 1, k ) );
      this.looking = null;
      this.preview.showPicture( (n > 0) ? this.pictures[this.shown] : null, true );
      this.m_ShowFrameText();
   }

   m_ShowFrameText()
   {
      // (a name that does not fit loses its middle; the tooltip has it whole)
      const s = this.session;
      const Show = ( before, name, after ) =>
      {
         const L = this.frameLabel;
         L.text = before + (this.visible ? MLRFitName( L.font, name, L.width - L.font.width( before + after + "M" ) ) : name) + after;
         L.toolTip = MLRTip( before + name + after );
      };
      const f = s.frames[this.shown];
      if ( this.looking !== null )
         Show( "Open image: ", this.looking, (this.lookedHow.length > 0) ? ", shown " + this.lookedHow : "" );
      else if ( f === undefined || this.pictures.length === 0 )
         Show( "", "", "" );
      else
         Show( "Frame " + (this.shown + 1) + " of " + s.frames.length + ", " + s.secondsOf( f ).toFixed( 2 ) + " s: ", f.caption, "" );
   }

   /*
    * One frame on or back; the list follows.
    */
   step( by )
   {
      this.setPlaying( false );
      const n = this.pictures.length;
      if ( n === 0 )
         return;
      this.selected = [ (this.shown + by + n) % n ];
      this.showFrame( this.selected[0] );
      this.m_ShowFrames();
      this.m_EnableControls();
   }

   setPlaying( on )
   {
      this.playing = on && this.pictures.length > 1;
      if ( this.playing && this.looking !== null )
         this.showFrame( this.shown );
      this.playButton.text = this.playing ? "Stop" : "Play";
      this.playButton.icon = this.scaledResource( this.playing ? ":/icons/stop.png" : ":/icons/play.png" );
      this.playTimer.stop();
      if ( this.playing )
         this.m_Arm();
   }

   m_Arm()
   {
      this.playTimer.interval = this.session.secondsOf( this.session.frames[this.shown] );
      this.playTimer.start();
   }

   nextFrame()
   {
      if ( !this.playing || this.closed )
         return;
      this.showFrame( (this.shown + 1) % this.pictures.length );
      this.m_Arm();
   }

   // -------------------------------------------------------------------------
   // The file
   // -------------------------------------------------------------------------

   setFolder( folder )
   {
      this.folder = folder;
      this.folderEdit.text = (CoreApplication.platform === "Windows" && folder.length > 0) ? File.unixPathToWindows( folder ) : folder;
   }

   chooseFolder()
   {
      const d = new GetDirectoryDialog;
      d.caption = TITLE + ": the folder for the animation";
      d.initialPath = this.folder;
      if ( d.execute() )
         this.setFolder( d.directoryPath );
   }

   /*
    * Writes the animation. Returns the session's result, or null.
    */
   create()
   {
      if ( this.busy || !this.started || this.session.frames.length < 2 )
         return null;
      this.refresh();
      if ( this.closed )
         return null;
      this.setPlaying( false );
      if ( !File.directoryExists( this.folder ) )
      {
         this.m_Status( "The folder is not there any more. Choose another one." );
         return null;
      }
      this.m_SaveState();
      let r = null;
      try
      {
         r = this.m_Run( "Writing the animation", () => this.session.write(
            { folder: this.folder, name: this.nameEdit.text, format: MLR_ANIM_FORMATS[this.formatCombo.currentItem].key, quality: this.qualityEdit.value,
              rounds: this.roundsEdit.value } ) );
      }
      catch ( x )
      {
         this.runLog.fault( x, "create" );
         this.m_Status( "The file could not be written: " + ((x.message !== undefined) ? x.message : String( x )) );
         return null;
      }
      if ( r === null || this.closed )
         return null;
      this.lastFile = r;
      this.m_Status( "Written: " + File.extractNameAndExtension( r.path ) + ", " + r.frames + " frames, " + r.seconds.toFixed( 2 ) + " s a round, " + ((r.rounds > 0) ? r.rounds + ((r.rounds > 1) ? " rounds, " : " round, ") : "") +
                     r.width + " x " + r.height + " pixels, " + MLRAnimBytesText( r.bytes ) + "." );
      if ( this.openCheck.checked )
         this.openFolder( this.folder );
      return r;
   }

   openFolder( folder )
   {
      try
      {
         MLROpenFolder( folder );
      }
      catch ( x )
      {
         this.m_Status( this.statusLabel.text + " The folder could not be opened." );
      }
   }

   /*
    * The status line: a text, or what to do next.
    */
   m_Status( text )
   {
      const s = this.session;
      const n = s.frames.length;
      if ( text.length === 0 )
      {
         if ( n === 0 )
            text = "Select the images to compare, in the order you want to see them, and press Add. Add correction shows what was taken away.";
         else if ( n === 1 )
            text = "One frame. An animation needs two or more: add another image, or press Add correction.";
         else
         {
            text = n + " frames, " + s.total().toFixed( 2 ) + " s a round.";
            const sizes = s.m_Used().map( q => q.width + " x " + q.height ).filter( ( t, k, a ) => a.indexOf( t ) === k );
            if ( sizes.length > 1 )
               text += " The images differ in size (" + sizes.join( ", " ) + "): the smaller ones are in the middle, on black.";
            text += (s.region === null) ? " Drag over a frame to keep only a part of it." : " A part of the images is shown; Whole image takes it back.";
         }
      }
      this.statusLabel.text = text;
      this.runLog.said( text );
   }

   /*
    * Help and the documentation icon, as in the other windows (D388, D408).
    */
   showHelp()
   {
      this.setPlaying( false );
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
         this.help = new MLRQuickStartWindow( MLR_ANIM_HELP_PAGE, "Help" );
      if ( !this.help.visible )
         this.help.open();
   }

   guideInstalled()
   {
      return MLRScriptPageInstalled( MLR_ANIM_PAGE_ID );
   }

   browseGuide()
   {
      return MLRBrowseScriptPage( MLR_ANIM_PAGE_ID );
   }

   m_Closing()
   {
      if ( this.help !== null )
         this.help.cancel();
      this.cancelRequested = true;
      if ( !this.closed )
         this.m_SaveState();
      this.closed = true;
      this.playing = false;
      for ( const t of [ this.startTimer, this.settleTimer, this.playTimer ] )
         t.stop();
   }

   // -------------------------------------------------------------------------
   // What is kept between runs
   // -------------------------------------------------------------------------

   m_SaveState()
   {
      try
      {
         const s = this.session;
         MLRSettingsWriteText( MLRPersistenceKey( "Compare/State" ), JSON.stringify( {
            look: s.look, starTool: s.starTool, seconds: s.seconds, longest: s.longest, format: MLR_ANIM_FORMATS[this.formatCombo.currentItem].key, quality: this.qualityEdit.value,
            rounds: this.roundsEdit.value, folder: this.folder, open: this.openCheck.checked, size: [ this.width, this.height ] } ) );
      }
      catch ( x )
      {
      }
   }

   m_RestoreState()
   {
      this.folder = "";
      let s = null;
      try
      {
         s = JSON.parse( MLRSettingsReadText( MLRPersistenceKey( "Compare/State" ) ) );
      }
      catch ( x )
      {
      }
      if ( s === null || typeof s !== "object" )
         return;
      const look = (s.look !== null && typeof s.look === "object") ? s.look : {};
      const mine = this.session.look;
      if ( typeof look.stretch === "number" || look.stretch === MLR_ANIM_PI )
         mine.stretch = MLRAnimAmount( look.stretch );
      for ( const key of [ "alike", "linked", "names" ] )
         if ( typeof look[key] === "boolean" )
            mine[key] = look[key];
      if ( MLR_ANIM_PLACES.some( p => p.key === look.place ) )
         mine.place = look.place;
      if ( this.starTools.indexOf( s.starTool ) >= 0 )
         this.session.starTool = s.starTool;
      if ( s.seconds > 0 )
         this.session.seconds = MLRAnimSeconds( s.seconds );
      if ( s.longest >= MLR_ANIM_SIDE_MIN && s.longest <= MLR_ANIM_SIDE_MAX )
         this.session.longest = Math.round( s.longest );
      this.formatCombo.currentItem = Math.max( 0, MLR_ANIM_FORMATS.findIndex( f => f.key === s.format ) );
      if ( s.quality >= 1 && s.quality <= 100 )
         this.qualityEdit.setValue( Math.round( s.quality ) );
      if ( s.rounds >= 1 && s.rounds <= MLR_ANIM_ROUNDS_MAX )
         this.roundsEdit.setValue( Math.round( s.rounds ) );
      this.openCheck.checked = s.open !== false;
      if ( typeof s.folder === "string" && s.folder.length > 0 && File.directoryExists( s.folder ) )
         this.setFolder( s.folder );
      if ( Array.isArray( s.size ) && s.size[0] > 0 && s.size[1] > 0 )
      {
         const room = this.availableScreenRect;
         this.resize( Math.min( s.size[0], room.width ), Math.min( s.size[1], room.height - this.logicalPixelsToPhysical( 40 ) ) );
      }
   }
};

Object.assign( MLRCompareDialog.prototype, MLR_REPORT_METHODS );
MLRRunLogWrap( MLRCompareDialog.prototype, {
   start: { name: "start", always: true },
   addImages: { name: "addImages" },
   addCorrection: { name: "addCorrection" },
   lookAt: { name: "lookAt", info: ( d, a ) => ( { image: a[0] } ) },
   create: { name: "create", always: true, info: ( d, a, r ) => (r !== null && r !== undefined) ?
             { width: r.width, height: r.height, frames: r.frames, seconds: r.seconds, bytes: r.bytes } : { written: false } }
} );

#endif   // __MLRCompareDialog_js

// ----------------------------------------------------------------------------
// EOF MLRCompareDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
