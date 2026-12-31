// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPreview.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.37
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The dialog's preview control (design sections 7.15 and 7.19, milestone
 * M10): a Control that paints the overview bitmap of an MLRPreviewModel at
 * the current zoom, a detail tile past 1:bO, and the overlay with its
 * handles. Written for this tool (it does not use or copy the platform's
 * ImageView).
 *
 *    Wheel        one ladder step about the pointer (direction and step angle
 *                 from the ImageWindow preferences, as image windows do)
 *    Double-click back to the opening fit view; moves nothing
 *    Left-drag    on a handle (7 px, after 3 px of travel): moves it;
 *                 elsewhere: pans. Middle-drag pans anywhere.
 *    Left hold    off the handles: Before until the release; with Ctrl,
 *                 anywhere on the image: Removed (the owner, 2026-12-25)
 *    Arrow keys   move the selected handle (a reflection, with the markers
 *                 shown or not) by 1 image px at any zoom, Shift 10 px, Ctrl
 *                 0.1 px (the owner, 2026-12-03); with no handle selected
 *                 they pan by 40 screen px (Shift 400)
 *    Escape       cancels a drag or unconfirmed key nudges (the dialog stays)
 *    + = -        zoom about the pointer or the centre; Ctrl+0 fit, Ctrl+1 1:1
 *    Alt+drag     M11e (design 7.27, D123): draws the background floor's area
 *                 (tested before everything else; refused while marking);
 *                 armArea() does the same for one plain left-drag (Draw area)
 *    Alt+Shift+drag  M11g (design 7.28, D136): an area left out of the
 *                 search (tested first of all); a short Alt+Shift click
 *                 inside an area removes it; armExclude() does the same for
 *                 one plain left-drag (Leave out area)
 *
 * The owner (2026-12-02): while the pointer is over the image, its position
 * in image pixels (0-based, the pixel it is on, as PixInsight's readout
 * gives it) shows in the lower left corner; each move repaints only that
 * box.
 *
 * The owner (the dialog) supplies:
 *    owner.previewHandles()                  [ { key, kind, sourceId, part,
 *                                              x, y, colour, label, rings } ]
 *    owner.previewNudge( handle )            the handle's nudge [ dx, dy ]
 *    owner.previewSetNudge( handle, d, final, keys, shift )   keys: by the
 *                                            arrow keys; shift: a drag with
 *                                            Shift held (D336)
 *    owner.previewViewChanged()              zoom or scroll changed
 *    owner.previewFloorArea()                M11e: { x0, y0, x1, y1, on } in
 *                                            image px, or null
 *    owner.previewSetFloorArea( [ x0, y0, x1, y1 ] )   a drawn area
 *    owner.previewFloorRefused( text )       a drag refused (marking)
 *    owner.previewExcludeAreas()             M11g: { areas: [ [ x0, y0, x1,
 *                                            y1 ] ], cells: [ runs ], suggested:
 *                                            [ rectangles ] } in image px, or
 *                                            null
 *    owner.previewAddExcludeArea( [ x0, y0, x1, y1 ] )   a drawn area
 *    owner.previewRemoveExcludeArea( x, y )  a short click at image ( x, y )
 */

#ifndef __MLRPreview_js
#define __MLRPreview_js

#include <pjsr/ButtonCodes.jsh>
#include <pjsr/FocusStyle.jsh>
#include <pjsr/KeyCodes.jsh>
#include <pjsr/DataType.jsh>
#include <pjsr/StdCursor.jsh>
#include <pjsr/PenStyle.jsh>
#include <pjsr/TextAlign.jsh>

#include "MLRPreviewModel.js"

#define MLR_PREVIEW_HANDLE_RADIUS   7     // a press within 7 screen px takes a handle
#define MLR_PREVIEW_GRIP_RADIUS     6     // D336: the round grips of the vanes drawn by hand
#define MLR_PREVIEW_DRAG_THRESHOLD  3     // a handle moves after 3 screen px of travel
#define MLR_PREVIEW_MARKING_CLICK_PX 6    // M11h (D148): while marking, a press that moves less is a click (MLR_MARKING_CLICK_PX)
#define MLR_PREVIEW_PAN_KEY         40    // arrow keys pan by 40 screen px (Shift 400)
#define MLR_PREVIEW_TILE_DELAY      0.15  // the detail tile follows 150 ms after the view settles
#define MLR_PREVIEW_BUSY_CYCLE      30    // the busy bar's block slides there and back in 30 ticks (3 s)
#define MLR_PREVIEW_OUTLINE_DELAY   0.05  // the outlines follow 50 ms after the settled picture
#define MLR_PREVIEW_OUTLINE_COARSEST 1.25 // the overlay may use the draft grid up to 1.25 screen px per sample at fit
#define MLR_PREVIEW_AREA_MIN        4     // M11e: an area drag shorter than 4 screen px each way draws nothing
#define MLR_PREVIEW_READOUT_MARGIN  6     // the pointer's coordinates: the box's distance from the corner, screen px
#define MLR_PREVIEW_SUGGESTED_GAP   4     // the suggested area's label: its distance from the area, screen px
#define MLR_PREVIEW_STAR_FROM       7     // D359: the X on the selected star, screen px from its middle ...
#define MLR_PREVIEW_STAR_TO         17    // ... along x and y
#define MLR_PREVIEW_CANDIDATE_COLOUR 0xffffd400 // M11i: the retry's candidate outline, dashed amber

var MLRPreviewControl = class extends Control
{
   constructor( parent, owner )
   {
      super( parent );
      this.owner = owner;
      this.model = null;
      this.bitmap = null;
      this.tileBitmap = null;
      this.tileInfo = null;
      this.view = null;
      this.ladder = null;
      this.openingView = null;
      this.viewName = "After";
      this.display = { slider: 25, custom: null, linked: false, channel: -1, starless: false, nebula: false, contrast: null };
      this.overlay = true;
      this.selected = null;
      this.drag = null;
      this.keyNudge = null;
      this.wheelSteps = 0;
      this.pointer = null;
      this.message = "";
      // M10: the busy display (setBusy()), drawn over the preview
      this.busy = null;
      // D385: Cancel in the busy display, for what can be stopped
      this.stopButton = new PushButton( this );
      this.stopButton.text = "Cancel";
      this.stopButton.toolTip = MLRTip( "Stop what is running. The image is not changed." );
      this.stopButton.focusStyle = FocusStyle_NoFocus;
      this.stopButton.adjustToContents();
      this.stopButton.hide();
      this.stopButton.onClick = () =>
      {
         if ( this.owner !== null && typeof this.owner.cancelRun === "function" )
            this.owner.cancelRun();
      };
      // M10: the pattern overlay (outlines of what is removed), its opacity,
      // and its pictures for the overview and the detail tile
      this.outlines = true;
      this.outlineOpacity = 0.5;
      this.outlineBitmap = null;
      this.outlineGrid = null;
      this.outlineCentres = [];
      this.tileOutlineBitmap = null;
      // M10 (owner): press and hold on the image shows Before, with Ctrl
      // Removed (D318); the view and its pictures shown meanwhile (null when
      // not held)
      this.holdName = null;
      this.holdBitmap = null;
      this.holdTileBitmap = null;
      // the owner (2026-12-01): the pattern overlay and the selected
      // reflection's marks are hidden while a reflection's value is being
      // changed; a banner says what a held button shows (null: none)
      this.overlayHidden = false;
      this.banner = null;
      // the owner (2026-12-01): the Direction slider's reference arrow, drawn
      // even while the overlay steps aside ({ x, y, angle, back, ahead } or
      // null)
      this.referenceArrow = null;
      // M11e (D123): Draw area armed for the next plain left-drag
      this.areaArmed = false;
      // M11g (D136): Leave out area armed for the next plain left-drag
      this.excludeArmed = false;
      // M11i (design 7.29, "Between 3 and 8"): the outline of the retry's
      // candidate that the removal does not take (MLRLatticeOutline()), or
      // null; drawn dashed while its status line is up
      this.candidateOutline = null;
      // the owner (2026-12-02): the image pixel under the pointer, { x, y },
      // or null when the pointer is off the image
      this.readout = null;
      this.timings = { bitmap: 0, tile: 0, outline: 0 };
      this.tileEnabled = true;
      this.focusStyle = FocusStyle_Click | FocusStyle_Wheel | FocusStyle_Tab;
      this.mouseTracking = true;
      this.setScaledMinSize( 640, 430 );
      this.toolTip = MLRTip( "The mouse wheel zooms, a double-click shows the whole image and dragging moves the view. Click a " +
                     "marker, then drag it or use the arrow keys to move it (1 px, Shift 10 px, Ctrl 0.1 px). Press and hold on " +
                     "the image to see it before correction, or hold Ctrl and press to see only what is removed; release to " +
                     "return. Hold Alt and drag a rectangle over clean sky " +
                     "to set the background floor (step 5). The pointer's position in image pixels shows in the lower left " +
                     "corner." );

      this.tileTimer = new Timer;
      this.tileTimer.interval = MLR_PREVIEW_TILE_DELAY;
      this.tileTimer.periodic = false;
      this.tileTimer.onTimeout = () =>
      {
         this.renderTile();
         this.update();
      };
      // the outlines follow the settled picture (they never delay it)
      this.outlineTimer = new Timer;
      this.outlineTimer.interval = MLR_PREVIEW_OUTLINE_DELAY;
      this.outlineTimer.periodic = false;
      this.outlineTimer.onTimeout = () =>
      {
         this.renderOutline();
      };

      this.onPaint = function( x0, y0, x1, y1 )
      {
         this.paint();
      };
      this.onResize = function( wNew, hNew, wOld, hOld )
      {
         if ( this.model !== null )
         {
            const fitWas = this.view !== null && this.ladder !== null && this.view.scale === this.ladder[0];
            this.m_MakeLadder();
            if ( fitWas || this.view === null )
               this.view = MLRDisplayFitView( this.model.W, this.model.H, this.width, this.height, this.ladder );
            else
               this.view = MLRDisplayClampView( this.view, this.model.W, this.model.H, this.width, this.height );
            this.m_ViewChanged();
         }
      };
      this.onMousePress = function( x, y, button, buttons, modifiers )
      {
         this.mousePress( x, y, button, buttons, modifiers );
      };
      this.onMouseMove = function( x, y, buttons, modifiers )
      {
         this.mouseMove( x, y, buttons, modifiers );
      };
      this.onMouseRelease = function( x, y, button, buttons, modifiers )
      {
         this.mouseRelease( x, y, button, buttons, modifiers );
      };
      this.onMouseDoubleClick = function( x, y, buttons, modifiers )
      {
         this.mouseDoubleClick( x, y, buttons, modifiers );
      };
      this.onMouseWheel = function( x, y, delta, buttons, modifiers )
      {
         this.mouseWheel( x, y, delta, buttons, modifiers );
         return true;
      };
      this.onKeyPress = function( key, modifiers )
      {
         return this.keyPress( key, modifiers );
      };
      this.onGetFocus = function()
      {
         this.update();
      };
      this.onLoseFocus = function()
      {
         this.update();
      };
      this.onLeave = function()
      {
         this.setReadout( null );
      };
   }

   // -------------------------------------------------------------------------
   // Model and view
   // -------------------------------------------------------------------------

   m_MakeLadder()
   {
      this.ladder = MLRDisplayZoomLadder( this.model.W, this.model.H, Math.max( 1, this.width ), Math.max( 1, this.height ),
                                          this.model.bO );
   }

   /*
    * Shows a model; the view opens at fit (the opening view).
    */
   setModel( model )
   {
      this.model = model;
      this.tileBitmap = null;
      this.tileInfo = null;
      this.outlineBitmap = null;
      this.outlineCentres = [];
      this.tileOutlineBitmap = null;
      this.candidateOutline = null;
      if ( model === null )
      {
         this.bitmap = null;
         this.update();
         return;
      }
      this.m_MakeLadder();
      this.view = MLRDisplayFitView( model.W, model.H, Math.max( 1, this.width ), Math.max( 1, this.height ), this.ladder );
      this.openingView = this.view;
      this.regenerate();
   }

   /*
    * The viewport size the ladder and the views use (tests set the control's
    * size; this returns it).
    */
   viewportSize()
   {
      return { width: Math.max( 1, this.width ), height: Math.max( 1, this.height ) };
   }

   /*
    * Renders the picture of the current view name and display. D302 (design
    * 7.43): the picture on screen is drawn again in place at the resolution
    * it has, never replaced by a coarser one, so that nothing but the
    * correction moves: the detail tile where there is one, and the overview
    * (draft, while a control is dragged: only where the tile does not cover
    * the view). Returns seconds.
    */
   regenerate( draft )
   {
      if ( this.model === null )
         return 0;
      const T = new ElapsedTime;
      const d = draft === true;
      if ( !this.m_NeedsTile() )
      {
         this.tileBitmap = null;
         this.tileInfo = null;
         this.tileOutlineBitmap = null;
      }
      else if ( this.tileInfo !== null )
      {
         // a new model (Refit amplitudes): a tile of its own
         if ( this.tileInfo.model !== this.model )
            this.tileInfo = Object.assign( {}, this.tileInfo, { model: this.model,
               grid: this.model.tile( this.tileInfo.x0, this.tileInfo.y0, this.tileInfo.width, this.tileInfo.height, this.tileInfo.scale ) } );
         this.model.renderARGB( this.tileInfo.grid, this.viewName, new Uint32Array( this.tileBitmap.pixelData() ), this.display, d );
         this.timings.tile = T.value;
      }
      const covered = this.m_TileCovers();
      const grid = this.model.overview;
      if ( !d || !covered || this.bitmap === null || this.bitmapGrid !== grid )
      {
         const w = grid.tile.width;
         const h = grid.tile.height;
         if ( this.bitmap === null || this.bitmap.width !== w || this.bitmap.height !== h )
            this.bitmap = new Bitmap( w, h );
         this.model.renderARGB( grid, this.viewName, new Uint32Array( this.bitmap.pixelData() ), this.display, d );
         this.bitmapGrid = grid;
      }
      // a part of the view without detail gets its tile after a pause
      if ( !covered )
         this.m_ScheduleTile();
      // the outlines: hidden while a control is dragged, then drawn again
      if ( d )
      {
         this.outlineTimer.stop();
         this.outlineBitmap = null;
         this.tileOutlineBitmap = null;
      }
      else if ( this.outlines )
      {
         this.outlineTimer.stop();
         this.outlineTimer.start();
      }
      this.timings.bitmap = T.value;
      this.m_RefreshHold();
      this.update();
      return this.timings.bitmap;
   }

   m_NeedsTile()
   {
      return this.tileEnabled && this.model !== null && this.view !== null && this.view.scale > 1.0001/this.model.bO;
   }

   /*
    * The part of the image in view as samples of a tile at ts image px per
    * sample: [ x0, y0, x1, y1 ), with the margin the display needs around it
    * (D305: the contrast, so that a tile's border does not show).
    */
   m_TileRect( ts )
   {
      const m = this.model;
      const v = this.view;
      const vp = this.viewportSize();
      const b = m.margin( this.display, ts );
      return [ Math.max( 0, Math.floor( v.ox/ts ) - b ),
               Math.max( 0, Math.floor( v.oy/ts ) - b ),
               Math.min( Math.ceil( m.W/ts ), Math.ceil( (v.ox + vp.width/v.scale)/ts ) + b ),
               Math.min( Math.ceil( m.H/ts ), Math.ceil( (v.oy + vp.height/v.scale)/ts ) + b ) ];
   }

   /*
    * D302: true when the detail tile fills the view.
    */
   m_TileCovers()
   {
      const t = this.tileInfo;
      if ( t === null || this.tileBitmap === null || !this.m_NeedsTile() || MLRDisplayTileScale( this.view.scale ) !== t.scale )
         return false;
      const r = this.m_TileRect( t.scale );
      return t.x0 <= r[0] && t.y0 <= r[1] && t.x0 + t.width >= r[2] && t.y0 + t.height >= r[3];
   }

   m_ScheduleTile()
   {
      if ( this.m_NeedsTile() )
      {
         this.tileTimer.stop();
         this.tileTimer.start();
      }
   }

   /*
    * The detail tile of the part in view (design 7.19: tile scale ceil( image
    * px per screen px )), rendered by the same calls as Apply. Returns
    * seconds (0 when no tile is needed).
    */
   renderTile()
   {
      if ( !this.m_NeedsTile() )
         return 0;
      const T = new ElapsedTime;
      const m = this.model;
      const ts = MLRDisplayTileScale( this.view.scale );
      const [ x0, y0, x1, y1 ] = this.m_TileRect( ts );
      if ( x1 <= x0 || y1 <= y0 )
         return 0;
      const grid = m.tile( x0, y0, x1 - x0, y1 - y0, ts );
      const bmp = new Bitmap( x1 - x0, y1 - y0 );
      m.renderARGB( grid, this.viewName, new Uint32Array( bmp.pixelData() ), this.display );
      this.tileBitmap = bmp;
      this.tileInfo = { x0, y0, width: x1 - x0, height: y1 - y0, scale: ts, grid, model: m };
      this.tileOutlineBitmap = null;
      if ( this.outlines )
      {
         const ob = new Bitmap( x1 - x0, y1 - y0 );
         m.renderOutlineARGB( grid, new Uint32Array( ob.pixelData() ) );
         this.tileOutlineBitmap = ob;
      }
      this.timings.tile = T.value;
      this.m_RefreshHold();
      return this.timings.tile;
   }

   /*
    * M10, the pattern overlay: the outline picture of the overview (and of
    * the detail tile, when there is one) for the current geometry, and the
    * order centres for the grid lines. Returns seconds.
    */
   renderOutline()
   {
      this.outlineTimer.stop();
      if ( !this.outlines || this.model === null )
         return 0;
      const T = new ElapsedTime;
      // the overview grid; on a large frame, where the half-resolution draft
      // grid is still about as fine as the screen at fit (a sample at most
      // MLR_PREVIEW_OUTLINE_COARSEST screen px), the draft: four times cheaper
      const fit = (this.openingView !== null) ? this.openingView.scale : 1;
      const grid = (fit*this.model.bO*2 <= MLR_PREVIEW_OUTLINE_COARSEST) ? this.model.draft : this.model.overview;
      this.outlineGrid = grid;
      const w = grid.tile.width;
      const h = grid.tile.height;
      if ( this.outlineBitmap === null || this.outlineBitmap.width !== w || this.outlineBitmap.height !== h )
         this.outlineBitmap = new Bitmap( w, h );
      this.model.renderOutlineARGB( grid, new Uint32Array( this.outlineBitmap.pixelData() ) );
      this.outlineCentres = this.model.outline( grid ).centres;
      if ( this.tileInfo !== null )
      {
         const ob = new Bitmap( this.tileInfo.width, this.tileInfo.height );
         this.model.renderOutlineARGB( this.tileInfo.grid, new Uint32Array( ob.pixelData() ) );
         this.tileOutlineBitmap = ob;
      }
      this.timings.outline = T.value;
      this.update();
      return this.timings.outline;
   }

   setOutlines( on )
   {
      this.outlines = on === true;
      if ( !this.outlines )
      {
         this.outlineTimer.stop();
         this.outlineBitmap = null;
         this.tileOutlineBitmap = null;
         this.update();
      }
      else
         this.renderOutline();
   }

   /*
    * The overlay's opacity, 0 ... 1: a repaint only.
    */
   setOutlineOpacity( opacity )
   {
      this.outlineOpacity = Math.max( 0, Math.min( 1, opacity ) );
      this.update();
   }

   m_ViewChanged()
   {
      if ( this.tileInfo !== null && this.view !== null && MLRDisplayTileScale( this.view.scale ) !== this.tileInfo.scale )
      {
         this.tileBitmap = null;
         this.tileInfo = null;
         this.tileOutlineBitmap = null;
      }
      this.m_ScheduleTile();
      if ( this.owner !== null && typeof this.owner.previewViewChanged === "function" )
         this.owner.previewViewChanged();
      // the pointer's coordinates follow a pan by the keys (only while the
      // pointer is over the image: after it left, the box stays hidden)
      if ( this.readout !== null && this.pointer !== null )
         this.readout = this.pixelAt( this.pointer.x, this.pointer.y );
      this.update();
   }

   /*
    * Sets the view (clamped) and repaints.
    */
   setView( view )
   {
      const vp = this.viewportSize();
      this.view = MLRDisplayClampView( view, this.model.W, this.model.H, vp.width, vp.height );
      this.m_ViewChanged();
   }

   /*
    * Back to the opening view: fit, centred (design 7.19 double-click).
    */
   fitView()
   {
      if ( this.model === null )
         return;
      const vp = this.viewportSize();
      this.view = MLRDisplayFitView( this.model.W, this.model.H, vp.width, vp.height, this.ladder );
      this.m_ViewChanged();
   }

   /*
    * One or more ladder steps about the viewport point (px, py).
    */
   zoomSteps( steps, px, py )
   {
      if ( this.model === null )
         return;
      const vp = this.viewportSize();
      const s = MLRDisplayZoomStep( this.ladder, this.view.scale, steps );
      if ( s === this.view.scale )
         return;
      this.view = MLRDisplayZoomAbout( this.view, this.model.W, this.model.H, vp.width, vp.height,
                                       (px !== undefined) ? px : vp.width/2, (py !== undefined) ? py : vp.height/2, s );
      this.m_ViewChanged();
   }

   /*
    * 1:1 about the viewport point, or the centre.
    */
   zoomTo( scale, px, py )
   {
      const vp = this.viewportSize();
      this.view = MLRDisplayZoomAbout( this.view, this.model.W, this.model.H, vp.width, vp.height,
                                       (px !== undefined) ? px : vp.width/2, (py !== undefined) ? py : vp.height/2, scale );
      this.m_ViewChanged();
   }

   /*
    * Centres the view on an image point at the current scale.
    */
   centreOn( x, y )
   {
      const vp = this.viewportSize();
      this.setView( { scale: this.view.scale, ox: x + 0.5 - vp.width/2/this.view.scale,
                      oy: y + 0.5 - vp.height/2/this.view.scale } );
   }

   /*
    * One screen pixel in image px (at least 0.25): a drag's tolerance; the
    * arrow keys' steps are fixed (MLRDisplayKeyStep()).
    */
   nudgeStep()
   {
      return (this.view !== null) ? MLRDisplayNudgeStep( this.view.scale ) : 1;
   }

   zoomText()
   {
      if ( this.view === null )
         return "";
      const s = this.view.scale;
      if ( s >= 1 )
         return Math.round( s*100 )/100 + ":1" + ((this.ladder !== null && s === this.ladder[0]) ? " (fit)" : "");
      return "1:" + (Math.round( 10/s )/10) + ((this.ladder !== null && s === this.ladder[0]) ? " (fit)" : "");
   }

   // -------------------------------------------------------------------------
   // Painting
   // -------------------------------------------------------------------------

   paint()
   {
      const g = new Graphics( this );
      try
      {
         g.fillRect( 0, 0, this.width, this.height, new Brush( 0xff202020 ) );
         if ( this.model === null || this.bitmap === null || this.view === null )
         {
            if ( this.busy !== null )
               this.m_PaintBusy( g );
            else
            {
               g.pen = new Pen( 0xffd0d0d0 );
               g.drawTextRect( 0, 0, this.width, this.height, this.message, TextAlign_Center );
            }
            return;
         }
         const v = this.view;
         const m = this.model;
         const grid = this.bitmapGrid;
         const f = grid.tile.scale;
         const bw = grid.tile.width;
         const bh = grid.tile.height;
         // the visible part of the bitmap, in bitmap pixels
         const sx0 = Math.max( 0, Math.floor( v.ox/f ) );
         const sy0 = Math.max( 0, Math.floor( v.oy/f ) );
         const sx1 = Math.min( bw, Math.ceil( (v.ox + this.width/v.scale)/f ) );
         const sy1 = Math.min( bh, Math.ceil( (v.oy + this.height/v.scale)/f ) );
         if ( sx1 > sx0 && sy1 > sy0 )
         {
            g.smoothInterpolation = v.scale*f < 1;
            g.drawScaledBitmapRect( (sx0*f - v.ox)*v.scale, (sy0*f - v.oy)*v.scale, (sx1*f - v.ox)*v.scale, (sy1*f - v.oy)*v.scale,
                                    (this.holdBitmap !== null) ? this.holdBitmap : this.bitmap, sx0, sy0, sx1, sy1 );
         }
         if ( this.tileBitmap !== null && this.tileInfo !== null )
         {
            const t = this.tileInfo;
            g.smoothInterpolation = false;
            g.drawScaledBitmapRect( (t.x0*t.scale - v.ox)*v.scale, (t.y0*t.scale - v.oy)*v.scale,
                                    ((t.x0 + t.width)*t.scale - v.ox)*v.scale, ((t.y0 + t.height)*t.scale - v.oy)*v.scale,
                                    (this.holdTileBitmap !== null) ? this.holdTileBitmap : this.tileBitmap,
                                    0, 0, t.width, t.height );
         }
         // press and hold: say which view is shown (or what a held button
         // shows)
         const banner = (this.holdBitmap !== null) ? this.holdName + " (release to return)" : this.banner;
         if ( banner !== null )
            this.m_PaintBanner( g, banner );
         // M10: the pattern overlay, under the markers
         if ( this.outlines && !this.overlayHidden )
            this.m_PaintOutlines( g );
         if ( this.overlay )
         {
            this.m_PaintOverlay( g );
            this.m_PaintStarMark( g );
         }
         // M11i: the retry's candidate, with the pattern overlay
         if ( this.outlines && !this.overlayHidden && this.candidateOutline !== null )
            this.m_PaintCandidateOutline( g );
         // D342: the free places of the grid, while a reflection is added
         const places = (this.owner !== null && typeof this.owner.previewPlaces === "function") ? this.owner.previewPlaces() : null;
         if ( places !== null )
         {
            this.m_PaintPlaces( g, places );
            if ( banner === null )
               this.m_PaintBanner( g, "Click a dashed ring that has a reflection in it: it is added.\nDone or Esc ends it." );
         }
         // M11g (D136): the areas left out of the search, under the floor's
         this.m_PaintExcludeAreas( g );
         // M11e (D123): the background floor's area, with the Markers, and
         // the rubber band of a drag in progress
         this.m_PaintFloorArea( g );
         if ( this.referenceArrow !== null && this.view !== null )
            this.m_PaintReferenceArrow( g );
         // M11a (D70): the outline of a ladder drag in progress
         if ( this.owner !== null && this.owner.geometry !== undefined && this.owner.geometry.outline !== null &&
              this.view !== null )
            this.owner.geometry.paint( g, this.view );
         // M10e: the marks, the stars' crosses and the outline the marks imply
         const mk = this.marking();
         if ( mk !== null )
         {
            mk.paint( g, this.view );
            // M11h (D148): what to do next, over the outline
            const text = mk.bannerText();
            if ( text !== null && banner === null )
               this.m_PaintBanner( g, text );
         }
         // the owner (2026-12-02): the pointer's image coordinates
         this.m_PaintReadout( g );
         // the focus cue (design 7.15): the arrow keys belong to the preview
         if ( this.hasFocus )
         {
            g.pen = new Pen( 0xff3399ff, 2 );
            g.strokeRect( 1, 1, this.width - 1, this.height - 1 );
         }
         if ( this.busy !== null )
            this.m_PaintBusy( g );
      }
      finally
      {
         g.end();
      }
   }

   /*
    * A banner in the top left corner: white text on a dark box.
    */
   m_PaintBanner( g, text )
   {
      // M11r: one line per "\n"
      const lines = String( text ).split( "\n" );
      let tw = 0;
      for ( const l of lines )
         tw = Math.max( tw, this.font.width( l ) );
      tw += 12;
      const lh = this.font.ascent + this.font.descent + 2;
      const th = lines.length*lh + 6;
      g.fillRect( 6, 6, 6 + tw, 6 + th, new Brush( 0xc0000000 ) );
      g.pen = new Pen( 0xffffffff );
      lines.forEach( ( l, k ) => g.drawTextRect( 12, 9 + k*lh, 6 + tw, 9 + (k + 1)*lh, l, TextAlign_Left | TextAlign_VertCenter ) );
   }

   /*
    * M10: shows (info { lines: [ title, step, detail ], phase, footer, stop })
    * or hides (null) the busy display, and repaints. phase moves the bar: the
    * owner advances it on every heartbeat tick. stop (D385): "can" shows the
    * Cancel button, "stopping" shows it greyed.
    */
   setBusy( info )
   {
      this.busy = info;
      const stop = (info !== null) ? info.stop || "" : "";
      this.stopButton.enabled = stop === "can";
      if ( stop.length > 0 )
      {
         const box = this.m_BusyBox();
         this.stopButton.move( Math.round( (this.width - this.stopButton.width)/2 ), box.y0 + box.height - box.lineH - this.stopButton.height + Math.round( box.lineH/2 ) );
         this.stopButton.show();
      }
      else
         this.stopButton.hide();
      this.update();
   }

   /*
    * The busy display's place: { lines (the texts shown), footer (its lines),
    * x0, y0, width, height, lineH }.
    */
   m_BusyBox()
   {
      const b = this.busy;
      const fh = this.font.ascent + this.font.descent;
      const lineH = Math.round( fh*1.6 );
      const width = Math.min( this.width - 20, Math.max( 520, Math.round( this.width*0.7 ) ) );
      // D454: each text on as many lines as it needs, so that none is drawn
      // over the button
      const Lines = l => (typeof l === "string" && l.length > 0) ? MLRWrapText( this.font, l, width - lineH ) : [];
      const lines = [].concat( ...b.lines.map( Lines ) );
      const footer = Lines( b.footer );
      const stop = (typeof b.stop === "string" && b.stop.length > 0) ? this.stopButton.height + Math.round( lineH/2 ) : 0;
      const height = (lines.length + 1 + Math.max( 1, footer.length ))*lineH + Math.max( 8, Math.round( fh*0.7 ) ) + stop;
      return { lines, footer, x0: Math.round( (this.width - width)/2 ), y0: Math.max( 4, Math.round( (this.height - height)/2 ) ), width, height, lineH };
   }

   /*
    * The busy display: a dark panel in the middle of the preview with the
    * title (bold), the step, the detail, a bar whose block slides to and fro
    * once every MLR_PREVIEW_BUSY_CYCLE ticks, and the footer.
    */
   m_PaintBusy( g )
   {
      const b = this.busy;
      const fh = this.font.ascent + this.font.descent;
      const { lines, footer, x0: px0, y0: py0, width: pw, height: ph, lineH } = this.m_BusyBox();
      const barW = Math.round( pw*0.7 );
      const barH = Math.max( 8, Math.round( fh*0.7 ) );
      g.antialiasing = false;
      g.fillRect( px0, py0, px0 + pw, py0 + ph, new Brush( 0xe0181818 ) );
      g.pen = new Pen( 0xff606060 );
      g.drawRect( px0, py0, px0 + pw, py0 + ph );
      let y = py0 + Math.round( lineH/2 );
      for ( let i = 0; i < lines.length; ++i )
      {
         if ( i === 0 )
         {
            const bold = new Font( this.font.family, this.font.pointSize );
            bold.bold = true;
            g.font = bold;
         }
         g.pen = new Pen( (i === 0) ? 0xfff0f0f0 : 0xffd0d0d0 );
         g.drawTextRect( px0, y, px0 + pw, y + lineH, lines[i], TextAlign_Center );
         if ( i === 0 )
            g.font = this.font;
         y += lineH;
      }
      y += Math.round( lineH/4 );
      const bx0 = px0 + Math.round( (pw - barW)/2 );
      g.fillRect( bx0, y, bx0 + barW, y + barH, new Brush( 0xff303030 ) );
      g.pen = new Pen( 0xff707070 );
      g.drawRect( bx0, y, bx0 + barW, y + barH );
      const blockW = Math.round( barW/5 );
      const p = (b.phase % MLR_PREVIEW_BUSY_CYCLE)/(MLR_PREVIEW_BUSY_CYCLE/2);
      const u = (p <= 1) ? p : 2 - p;
      const x = bx0 + 1 + Math.round( u*(barW - blockW - 2) );
      g.fillRect( x, y + 1, x + blockW, y + barH - 1, new Brush( 0xff3c8fd8 ) );
      y += barH + Math.round( lineH/4 );
      g.pen = new Pen( 0xffa8a8a8 );
      for ( const text of footer )
      {
         g.drawTextRect( px0, y, px0 + pw, y + lineH, text, TextAlign_Center );
         y += lineH;
      }
   }

   /*
    * The pattern overlay at outlineOpacity: the outline picture (the detail
    * tile's where there is one, else that of outlineGrid; none while a
    * control is dragged), and a grid through the centres of neighbouring orders of
    * each copy, which bends with the distortion.
    */
   m_PaintOutlines( g )
   {
      const v = this.view;
      g.opacity = this.outlineOpacity;
      g.smoothInterpolation = false;
      if ( this.tileOutlineBitmap !== null && this.tileInfo !== null )
      {
         const t = this.tileInfo;
         g.drawScaledBitmapRect( (t.x0*t.scale - v.ox)*v.scale, (t.y0*t.scale - v.oy)*v.scale,
                                 ((t.x0 + t.width)*t.scale - v.ox)*v.scale, ((t.y0 + t.height)*t.scale - v.oy)*v.scale,
                                 this.tileOutlineBitmap, 0, 0, t.width, t.height );
      }
      else if ( this.outlineBitmap !== null && this.outlineGrid !== null )
      {
         // the visible part of the outline picture, in its own grid's samples
         const fo = this.outlineGrid.tile.scale;
         const ox0 = Math.max( 0, Math.floor( v.ox/fo ) );
         const oy0 = Math.max( 0, Math.floor( v.oy/fo ) );
         const ox1 = Math.min( this.outlineGrid.tile.width, Math.ceil( (v.ox + this.width/v.scale)/fo ) );
         const oy1 = Math.min( this.outlineGrid.tile.height, Math.ceil( (v.oy + this.height/v.scale)/fo ) );
         if ( ox1 > ox0 && oy1 > oy0 )
            g.drawScaledBitmapRect( (ox0*fo - v.ox)*v.scale, (oy0*fo - v.oy)*v.scale, (ox1*fo - v.ox)*v.scale,
                                    (oy1*fo - v.oy)*v.scale, this.outlineBitmap, ox0, oy0, ox1, oy1 );
      }
      if ( this.outlineBitmap !== null )
      {
         const index = {};
         for ( const e of this.outlineCentres )
            index[e.item + "/" + e.copy + "/" + e.m + "/" + e.n] = e;
         g.antialiasing = true;
         for ( const e of this.outlineCentres )
            for ( const [ dm, dn ] of [ [ 1, 0 ], [ 0, 1 ] ] )
            {
               const o = index[e.item + "/" + e.copy + "/" + (e.m + dm) + "/" + (e.n + dn)];
               if ( o === undefined )
                  continue;
               g.pen = new Pen( MLR_PREVIEW_OUTLINE_COLOURS[(e.copy === 0) ? 1 : 2], 1 );
               g.drawLine( (e.x - v.ox)*v.scale, (e.y - v.oy)*v.scale, (o.x - v.ox)*v.scale, (o.y - v.oy)*v.scale );
            }
         g.antialiasing = false;
      }
      g.opacity = 1;
   }

   /*
    * M11i (design 7.29, "Between 3 and 8"): the outline of the retry's
    * candidate, every rim dashed in amber (a pattern found and not removed),
    * at the overlay's opacity.
    */
   m_PaintCandidateOutline( g )
   {
      const v = this.view;
      g.opacity = Math.max( 0.35, this.outlineOpacity );
      g.antialiasing = true;
      g.pen = new Pen( MLR_PREVIEW_CANDIDATE_COLOUR, 1, PenStyle_Dash );
      for ( const rim of this.candidateOutline.rims )
         for ( const pts of [ rim.points, rim.hole ] )
         {
            if ( pts === null )
               continue;
            for ( let k = 0; k + 3 < pts.length; k += 2 )
               g.drawLine( (pts[k] - v.ox)*v.scale, (pts[k + 1] - v.oy)*v.scale,
                           (pts[k + 2] - v.ox)*v.scale, (pts[k + 3] - v.oy)*v.scale );
         }
      g.antialiasing = false;
      g.opacity = 1;
   }

   /*
    * D359 (design 7.71): the star selected in the list of sources: an X in the
    * colour of its row (green: used, red: not used), dark-edged, open in the
    * middle so that the star stays in view, and its name.
    */
   m_PaintStarMark( g )
   {
      const s = this.starMark();
      if ( s === null )
         return;
      const p = MLRDisplayImageToViewport( this.view, s.x, s.y );
      g.antialiasing = true;
      for ( const [ colour, width ] of [ [ 0xc0000000, 6 ], [ s.colour, 3 ] ] )
      {
         g.pen = new Pen( colour, width );
         for ( const [ ux, uy ] of [ [ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ] ] )
            g.drawLine( p.x + MLR_PREVIEW_STAR_FROM*ux, p.y + MLR_PREVIEW_STAR_FROM*uy,
                        p.x + MLR_PREVIEW_STAR_TO*ux, p.y + MLR_PREVIEW_STAR_TO*uy );
      }
      const x = p.x + MLR_PREVIEW_STAR_TO + 4;
      const y = p.y - MLR_PREVIEW_STAR_TO + this.font.ascent/2;
      g.pen = new Pen( 0xff000000, 1 );
      for ( const [ dx, dy ] of [ [ -1, 0 ], [ 1, 0 ], [ 0, -1 ], [ 0, 1 ] ] )
         g.drawText( x + dx, y + dy, s.label );
      g.pen = new Pen( s.colour, 1 );
      g.drawText( x, y, s.label );
      g.antialiasing = false;
   }

   /*
    * D359: the star to mark (the dialog's previewStarMark()), or null; none
    * while a pattern is marked by hand.
    */
   starMark()
   {
      return (this.owner !== null && typeof this.owner.previewStarMark === "function" && this.marking() === null) ?
             this.owner.previewStarMark() : null;
   }

   /*
    * D342 (design 7.60): the places of the grid without a reflection
    * (MLRGridPlaces(), with labels), each a dashed ring, its hole and its
    * label in the middle, dark-edged to read on any picture.
    */
   m_PaintPlaces( g, places )
   {
      const v = this.view;
      g.antialiasing = true;
      for ( const p of places )
      {
         const c = MLRDisplayImageToViewport( v, p.x, p.y );
         for ( const [ colour, width, style ] of [ [ 0xa0000000, 3, PenStyle_Solid ], [ MLR_PREVIEW_CANDIDATE_COLOUR, 1, PenStyle_Dash ] ] )
         {
            g.pen = new Pen( colour, width, style );
            g.strokeCircle( c.x, c.y, p.R*v.scale );
            if ( p.hole > 0 && style === PenStyle_Dash )
               g.strokeCircle( c.x, c.y, p.hole*v.scale );
         }
         const w = this.font.width( p.label )/2;
         const h = this.font.ascent/2;
         g.pen = new Pen( 0xff000000, 1 );
         for ( const [ dx, dy ] of [ [ -1, 0 ], [ 1, 0 ], [ 0, -1 ], [ 0, 1 ] ] )
            g.drawText( c.x - w + dx, c.y + h + dy, p.label );
         g.pen = new Pen( MLR_PREVIEW_CANDIDATE_COLOUR, 1 );
         g.drawText( c.x - w, c.y + h, p.label );
      }
      g.antialiasing = false;
   }

   /*
    * The Direction slider's reference arrow: a long line through the
    * reflection, dark-edged so it reads on any stretch, the head where the
    * slope sends more.
    */
   m_PaintReferenceArrow( g )
   {
      const a = this.referenceArrow;
      const v = this.view;
      const ux = Math.cos( a.angle );
      const uy = Math.sin( a.angle );
      const P = ( d ) => ( { x: (a.x + d*ux - v.ox)*v.scale, y: (a.y + d*uy - v.oy)*v.scale } );
      const t = P( -a.back );
      const h = P( a.ahead );
      g.antialiasing = true;
      for ( const [ colour, width ] of [ [ 0xc0000000, 4 ], [ 0xffffff40, 2 ] ] )
      {
         g.pen = new Pen( colour, width );
         g.drawLine( t.x, t.y, h.x, h.y );
         const back = a.angle + Math.PI;
         g.drawLine( h.x, h.y, h.x + 14*Math.cos( back + 0.45 ), h.y + 14*Math.sin( back + 0.45 ) );
         g.drawLine( h.x, h.y, h.x + 14*Math.cos( back - 0.45 ), h.y + 14*Math.sin( back - 0.45 ) );
      }
      g.antialiasing = false;
   }

   /*
    * M11e (D123): the background floor's area as a yellow rectangle with a
    * dark edge (with the Markers; at half opacity while the floor is off),
    * and during an area drag the rubber band.
    */
   m_PaintFloorArea( g )
   {
      const v = this.view;
      const a = (this.overlay && this.owner !== null && typeof this.owner.previewFloorArea === "function") ? this.owner.previewFloorArea() : null;
      if ( a !== null && !(this.drag !== null && this.drag.kind === "area") )
      {
         const x0 = (a.x0 - v.ox)*v.scale;
         const y0 = (a.y0 - v.oy)*v.scale;
         const x1 = (a.x1 - v.ox)*v.scale;
         const y1 = (a.y1 - v.oy)*v.scale;
         g.opacity = (a.on === true) ? 1 : 0.5;
         g.pen = new Pen( 0xc0000000, 3 );
         g.strokeRect( x0, y0, x1, y1 );
         g.pen = new Pen( 0xffffe040, 1 );
         g.strokeRect( x0, y0, x1, y1 );
         g.opacity = 1;
      }
      if ( this.drag !== null && this.drag.kind === "area" )
      {
         const d = this.drag;
         const x0 = Math.min( d.x0, d.x1 );
         const y0 = Math.min( d.y0, d.y1 );
         const x1 = Math.max( d.x0, d.x1 );
         const y1 = Math.max( d.y0, d.y1 );
         g.pen = new Pen( 0xc0000000, 3 );
         g.strokeRect( x0, y0, x1, y1 );
         g.pen = new Pen( 0xffffe040, 1, PenStyle_Dash );
         g.strokeRect( x0, y0, x1, y1 );
      }
   }

   /*
    * M11g (D136): the areas left out of the search as light-blue rectangles
    * with a dark edge and a fill at 15 % (with the Markers), the automatic
    * cells the search used as the fill alone (a row's cells merged into
    * runs), the suggested area as dashed outlines with no fill and one label
    * (the owner, 2026-12-02), and during a drag the rubber band.
    */
   m_PaintExcludeAreas( g )
   {
      const v = this.view;
      const e = (this.overlay && this.owner !== null && typeof this.owner.previewExcludeAreas === "function") ?
                this.owner.previewExcludeAreas() : null;
      const fill = new Brush( 0x2660b0ff );   // 15 % of a light blue
      if ( e !== null )
      {
         for ( const r of (e.cells || []) )
            g.fillRect( (r[0] - v.ox)*v.scale, (r[1] - v.oy)*v.scale, (r[2] - v.ox)*v.scale, (r[3] - v.oy)*v.scale, fill );
         const suggested = e.suggested || [];
         for ( const r of suggested )
         {
            const x0 = (r[0] - v.ox)*v.scale;
            const y0 = (r[1] - v.oy)*v.scale;
            const x1 = (r[2] - v.ox)*v.scale;
            const y1 = (r[3] - v.oy)*v.scale;
            g.pen = new Pen( 0xc0000000, 3 );
            g.strokeRect( x0, y0, x1, y1 );
            g.pen = new Pen( 0xff60b0ff, 1, PenStyle_Dash );
            g.strokeRect( x0, y0, x1, y1 );
         }
         const label = this.m_SuggestedLabelBox( suggested );
         if ( label !== null )
         {
            g.fillRect( label[0], label[1], label[2], label[3], new Brush( 0xc0000000 ) );
            g.pen = new Pen( 0xff60b0ff );
            g.drawTextRect( label[0], label[1], label[2], label[3], MLR_PREVIEW_SUGGESTED_TEXT, TextAlign_Center );
         }
         for ( const r of (e.areas || []) )
         {
            const x0 = (r[0] - v.ox)*v.scale;
            const y0 = (r[1] - v.oy)*v.scale;
            const x1 = (r[2] - v.ox)*v.scale;
            const y1 = (r[3] - v.oy)*v.scale;
            g.fillRect( x0, y0, x1, y1, fill );
            g.pen = new Pen( 0xc0000000, 3 );
            g.strokeRect( x0, y0, x1, y1 );
            g.pen = new Pen( 0xff60b0ff, 1 );
            g.strokeRect( x0, y0, x1, y1 );
         }
      }
      if ( this.drag !== null && this.drag.kind === "exclude" )
      {
         const d = this.drag;
         const x0 = Math.min( d.x0, d.x1 );
         const y0 = Math.min( d.y0, d.y1 );
         const x1 = Math.max( d.x0, d.x1 );
         const y1 = Math.max( d.y0, d.y1 );
         g.pen = new Pen( 0xc0000000, 3 );
         g.strokeRect( x0, y0, x1, y1 );
         g.pen = new Pen( 0xff60b0ff, 1, PenStyle_Dash );
         g.strokeRect( x0, y0, x1, y1 );
      }
   }

   /*
    * The suggested area's label box in screen px, [ x0, y0, x1, y1 ), or
    * null with nothing suggested: under the area's lower left corner, above
    * its top where the viewport has no room below, inside it where neither
    * has room; kept inside the viewport.
    */
   m_SuggestedLabelBox( suggested )
   {
      if ( suggested === undefined || suggested === null || suggested.length === 0 || this.view === null )
         return null;
      const v = this.view;
      let left = Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for ( const r of suggested )
      {
         left = Math.min( left, (r[0] - v.ox)*v.scale );
         top = Math.min( top, (r[1] - v.oy)*v.scale );
         bottom = Math.max( bottom, (r[3] - v.oy)*v.scale );
      }
      const gap = MLR_PREVIEW_SUGGESTED_GAP;
      const tw = this.font.width( MLR_PREVIEW_SUGGESTED_TEXT ) + 12;
      const th = this.font.ascent + this.font.descent + 6;
      let y0 = bottom + gap;
      if ( y0 + th > this.height - gap )
         y0 = top - gap - th;
      if ( y0 < gap )
         y0 = Math.max( gap, top + gap );
      const x0 = Math.max( gap, Math.min( left, this.width - gap - tw ) );
      return [ Math.round( x0 ), Math.round( y0 ), Math.round( x0 ) + tw, Math.round( y0 ) + th ];
   }

   m_PaintOverlay( g )
   {
      const v = this.view;
      g.antialiasing = true;
      // the PixInsight preview that Apply writes (design 7.15), outlined
      const pr = (this.owner !== null && typeof this.owner.previewTargetRect === "function") ? this.owner.previewTargetRect() : null;
      if ( pr !== null )
      {
         g.pen = new Pen( 0xffffa040, 1, PenStyle_Dash );
         g.strokeRect( (pr.x0 - v.ox)*v.scale, (pr.y0 - v.oy)*v.scale, (pr.x1 - v.ox)*v.scale, (pr.y1 - v.oy)*v.scale );
      }
      const handles = (this.owner !== null) ? this.owner.previewHandles() : [];
      // D359: the selected source's name stands at its X
      const mark = this.starMark();
      for ( const h of handles )
      {
         if ( this.overlayHidden && h.kind === "reflection" )
            continue;
         const p = MLRDisplayImageToViewport( v, h.x, h.y );
         const selected = this.selected !== null && this.selected.key === h.key;
         const colour = selected ? 0xffffffff : h.colour;
         for ( const r of (h.rings || []) )
         {
            // M11n (D191): a ring off the handle's centre (a moved hole)
            g.pen = new Pen( h.colour, 1, (r.dashed === true) ? PenStyle_Dash : PenStyle_Solid );
            g.strokeCircle( p.x + ((r.dx !== undefined) ? r.dx : 0)*v.scale, p.y + ((r.dy !== undefined) ? r.dy : 0)*v.scale,
                            r.R*v.scale );
         }
         g.pen = new Pen( colour, selected ? 2 : 1 );
         if ( h.kind === "source" )
         {
            g.drawLine( p.x - 10, p.y, p.x - 3, p.y );
            g.drawLine( p.x + 3, p.y, p.x + 10, p.y );
            g.drawLine( p.x, p.y - 10, p.x, p.y - 3 );
            g.drawLine( p.x, p.y + 3, p.x, p.y + 10 );
            g.strokeCircle( p.x, p.y, MLR_PREVIEW_HANDLE_RADIUS );
            if ( h.sigma > 0 )
            {
               g.pen = new Pen( colour, 1, PenStyle_Dot );
               g.strokeCircle( p.x, p.y, Math.max( MLR_PREVIEW_HANDLE_RADIUS + 2, h.sigma*v.scale ) );
            }
         }
         else if ( h.kind === "pattern" )
         {
            g.drawLine( p.x - 8, p.y, p.x + 8, p.y );
            g.drawLine( p.x, p.y - 8, p.x, p.y + 8 );
            g.strokeRect( p.x - 5, p.y - 5, p.x + 5, p.y + 5 );
         }
         else if ( h.kind === "ladder" )
         {
            // M11a (D69): a diamond on a disc's centre (hollow and dashed when
            // its class has no amplitude), a small square on a rim, a copy's
            // circle and cross
            if ( h.role === "rim" )
               g.strokeRect( p.x - 4, p.y - 4, p.x + 4, p.y + 4 );
            else if ( h.role === "copy" )
            {
               g.strokeCircle( p.x, p.y, 7 );
               g.drawLine( p.x - 9, p.y, p.x + 9, p.y );
               g.drawLine( p.x, p.y - 9, p.x, p.y + 9 );
            }
            else
            {
               if ( !h.detected )
                  g.pen = new Pen( colour, 1, PenStyle_Dash );
               g.drawLine( p.x - 7, p.y, p.x, p.y - 7 );
               g.drawLine( p.x, p.y - 7, p.x + 7, p.y );
               g.drawLine( p.x + 7, p.y, p.x, p.y + 7 );
               g.drawLine( p.x, p.y + 7, p.x - 7, p.y );
            }
         }
         else if ( h.kind === "vane" )
         {
            // D336: one arm of the vanes drawn by hand, and its round grip
            // beyond the reflection's edge
            const c = MLRDisplayImageToViewport( v, h.cx, h.cy );
            this.m_PaintVaneArm( g, c, h.strip, h.arm );
            const ux = h.arm*Math.cos( h.strip.angle );
            const uy = h.arm*Math.sin( h.strip.angle );
            const reach = Math.hypot( p.x - c.x, p.y - c.y ) - MLR_PREVIEW_GRIP_RADIUS;
            g.pen = new Pen( h.colour, 1 );
            if ( reach > h.strip.to*v.scale )
               g.drawLine( p.x - ux*(reach + MLR_PREVIEW_GRIP_RADIUS - h.strip.to*v.scale), p.y - uy*(reach + MLR_PREVIEW_GRIP_RADIUS - h.strip.to*v.scale),
                           p.x - ux*MLR_PREVIEW_GRIP_RADIUS, p.y - uy*MLR_PREVIEW_GRIP_RADIUS );
            g.fillCircle( p.x, p.y, MLR_PREVIEW_GRIP_RADIUS, new Brush( h.colour ) );
            g.pen = new Pen( selected ? 0xffffffff : 0xff000000, 1 );
            g.strokeCircle( p.x, p.y, MLR_PREVIEW_GRIP_RADIUS );
         }
         else if ( h.kind === "reflection" )
         {
            // M10c: the selected reflection: a square at its centre and the
            // slope arrow towards the side that gets more
            // M10d (D47): its vane shadows, in the vane colour
            for ( const vn of (h.vanes || []) )
               for ( const arm of [ -1, 1 ] )
                  this.m_PaintVaneArm( g, p, vn, arm );
            g.pen = new Pen( 0xffffffff, 2 );
            g.strokeRect( p.x - 4, p.y - 4, p.x + 4, p.y + 4 );
            if ( h.arrow !== null && h.arrow !== undefined )
            {
               const ex = p.x + Math.cos( h.arrow.angle )*h.arrow.length*v.scale;
               const ey = p.y + Math.sin( h.arrow.angle )*h.arrow.length*v.scale;
               g.drawLine( p.x, p.y, ex, ey );
               const back = h.arrow.angle + Math.PI;
               g.drawLine( ex, ey, ex + 8*Math.cos( back + 0.5 ), ey + 8*Math.sin( back + 0.5 ) );
               g.drawLine( ex, ey, ex + 8*Math.cos( back - 0.5 ), ey + 8*Math.sin( back - 0.5 ) );
            }
         }
         else
         {
            g.strokeCircle( p.x, p.y, 5 );
            g.drawLine( p.x - 3, p.y - 3, p.x + 3, p.y + 3 );
            g.drawLine( p.x - 3, p.y + 3, p.x + 3, p.y - 3 );
         }
         if ( h.label !== undefined && h.label.length > 0 && !(mark !== null && h.kind === "source" && h.label === mark.label) )
         {
            // (the vanes' angles in their colour with a dark edge, to read on
            // the sky and in the glow)
            if ( h.kind === "vane" )
            {
               g.pen = new Pen( 0xff000000, 1 );
               for ( const [ dx, dy ] of [ [ -1, 0 ], [ 1, 0 ], [ 0, -1 ], [ 0, 1 ] ] )
                  g.drawText( p.x + 10 + dx, p.y - 10 + dy, h.label );
               g.pen = new Pen( h.colour, 1 );
            }
            g.drawText( p.x + 10, p.y - 10, h.label );
         }
      }
      g.antialiasing = false;
   }

   /*
    * M10d (D47): the two sides of a vane shadow's strip on one arm (+1 along
    * the line's direction, -1 the other), in the vane colour. p: the
    * reflection's middle on the screen; vn: { angle, half, from, to,
    * offsets (M10f: each arm's own, or null) } in image px.
    */
   m_PaintVaneArm( g, p, vn, arm )
   {
      const s = this.view.scale;
      const ux = Math.cos( vn.angle );
      const uy = Math.sin( vn.angle );
      const shift = (vn.offsets !== undefined && vn.offsets !== null) ? vn.offsets[(arm > 0) ? 0 : 1] : 0;
      const from = Math.max( vn.from, Math.abs( vn.half ) );
      g.pen = new Pen( MLR_PREVIEW_OUTLINE_COLOURS[4], 1 );
      for ( const side of [ -1, 1 ] )
      {
         const ox = -uy*(side*vn.half + shift);
         const oy = ux*(side*vn.half + shift);
         g.drawLine( p.x + (arm*ux*from + ox)*s, p.y + (arm*uy*from + oy)*s,
                     p.x + (arm*ux*vn.to + ox)*s, p.y + (arm*uy*vn.to + oy)*s );
      }
   }

   // -------------------------------------------------------------------------
   // Mouse and keys
   // -------------------------------------------------------------------------

   /*
    * The handle within 7 screen px of (x, y) (a vane's grip: 10), or null.
    */
   handleAt( x, y )
   {
      if ( this.owner === null || this.view === null || !this.overlay )
         return null;
      let best = null;
      let bestD = Infinity;
      for ( const h of this.owner.previewHandles() )
      {
         if ( h.fixed === true )
            continue;
         const p = MLRDisplayImageToViewport( this.view, h.x, h.y );
         const d = Math.hypot( p.x - x, p.y - y );
         if ( d <= ((h.kind === "vane") ? MLR_PREVIEW_GRIP_RADIUS + 4 : MLR_PREVIEW_HANDLE_RADIUS) && d <= bestD )
         {
            bestD = d;
            best = h;
         }
      }
      return best;
   }

   select( handle )
   {
      this.selected = handle;
      this.keyNudge = null;
      if ( handle !== null )
         this.hasFocus = true;
      if ( this.owner !== null && typeof this.owner.previewSelectionChanged === "function" )
         this.owner.previewSelectionChanged( handle );
      this.update();
   }

   /*
    * M10e (design 7.21): the owner's marking controller while marking is on,
    * else null.
    */
   marking()
   {
      return (this.owner !== null && this.owner.marking !== undefined && this.owner.marking !== null &&
              this.owner.marking.active) ? this.owner.marking : null;
   }

   imageAt( x, y )
   {
      return { x: this.view.ox + x/this.view.scale, y: this.view.oy + y/this.view.scale };
   }

   // -------------------------------------------------------------------------
   // The pointer's coordinates (the owner, 2026-12-02)
   // -------------------------------------------------------------------------

   /*
    * The image pixel under screen ( x, y ): { x, y } 0-based, the pixel drawn
    * there (the index PixInsight's readout gives, and the tool's own
    * coordinates rounded: they put a pixel's centre at its whole number), or
    * null off the image or with no image shown.
    */
   pixelAt( x, y )
   {
      if ( this.model === null || this.view === null )
         return null;
      const p = this.imageAt( x, y );
      const i = Math.floor( p.x );
      const j = Math.floor( p.y );
      return (i >= 0 && j >= 0 && i < this.model.W && j < this.model.H) ? { x: i, y: j } : null;
   }

   /*
    * The coordinates' box in screen px, [ x0, y0, x1, y1 ), wide enough for
    * the widest text the image can give, so that it never changes size.
    */
   m_ReadoutBox()
   {
      const W = (this.model !== null) ? this.model.W : 0;
      const H = (this.model !== null) ? this.model.H : 0;
      const widest = MLRPreviewReadoutText( { x: Math.max( 0, W - 1 ), y: Math.max( 0, H - 1 ) } ).replace( /[0-9]/g, "8" );
      const tw = this.font.width( widest ) + 12;
      const th = this.font.ascent + this.font.descent + 6;
      const x0 = MLR_PREVIEW_READOUT_MARGIN;
      const y1 = this.height - MLR_PREVIEW_READOUT_MARGIN;
      return [ x0, y1 - th, x0 + tw, y1 ];
   }

   /*
    * Shows the coordinates of a pixel ({ x, y }) or hides them (null);
    * repaints the box only, and only when they changed.
    */
   setReadout( pixel )
   {
      const was = this.readout;
      if ( (was === null && pixel === null) || (was !== null && pixel !== null && was.x === pixel.x && was.y === pixel.y) )
         return;
      this.readout = pixel;
      const b = this.m_ReadoutBox();
      this.update( b[0], b[1], b[2], b[3] );
   }

   m_PaintReadout( g )
   {
      if ( this.readout === null )
         return;
      const b = this.m_ReadoutBox();
      g.fillRect( b[0], b[1], b[2], b[3], new Brush( 0xc0000000 ) );
      g.pen = new Pen( 0xffffffff );
      g.drawTextRect( b[0], b[1], b[2], b[3], MLRPreviewReadoutText( this.readout ), TextAlign_Center );
   }

   /*
    * M11e (D123): Draw area: the next plain left-drag draws the background
    * floor's area (on: true), or not (false).
    */
   armArea( on )
   {
      this.areaArmed = on === true;
      if ( this.areaArmed )
         this.excludeArmed = false;
      this.cursor = new Cursor( this.areaArmed ? StdCursor_Cross : StdCursor_Arrow );
   }

   /*
    * M11g (D136): Leave out area: the next plain left-drag draws an area
    * left out of the search (on: true), or not (false).
    */
   armExclude( on )
   {
      this.excludeArmed = on === true;
      if ( this.excludeArmed )
         this.areaArmed = false;
      this.cursor = new Cursor( this.excludeArmed ? StdCursor_Cross : StdCursor_Arrow );
   }

   mousePress( x, y, button, buttons, modifiers )
   {
      if ( this.model === null )
         return;
      this.pointer = { x, y };
      // M11g (D136): Alt + Shift + left button, or Leave out area armed,
      // draws an area left out of the search: tested before the floor's
      // Alt; refused while marking or adding a star
      const altShift = (modifiers & KeyModifier_Alt) !== 0 && (modifiers & KeyModifier_Shift) !== 0;
      if ( button === MouseButton_Left && (altShift || this.excludeArmed) &&
           this.owner !== null && typeof this.owner.previewAddExcludeArea === "function" )
      {
         if ( this.marking() !== null )
         {
            this.armExclude( false );
            if ( typeof this.owner.previewFloorRefused === "function" )
               this.owner.previewFloorRefused( "Finish marking first." );
            return;
         }
         this.hasFocus = true;
         this.drag = { kind: "exclude", x0: x, y0: y, x1: x, y1: y };
         this.cursor = new Cursor( StdCursor_Cross );
         this.update();
         return;
      }
      // M11e (D123): Alt + left button, or Draw area armed, draws the
      // background floor's area: tested first, before marking, the handles,
      // the pan and the Before hold; refused while marking or adding a star
      if ( button === MouseButton_Left && ((modifiers & KeyModifier_Alt) !== 0 || this.areaArmed) &&
           this.owner !== null && typeof this.owner.previewSetFloorArea === "function" )
      {
         if ( this.marking() !== null )
         {
            this.armArea( false );
            if ( typeof this.owner.previewFloorRefused === "function" )
               this.owner.previewFloorRefused( "Finish marking first." );
            return;
         }
         this.hasFocus = true;
         this.drag = { kind: "area", x0: x, y0: y, x1: x, y1: y };
         this.cursor = new Cursor( StdCursor_Cross );
         this.update();
         return;
      }
      // M10e: marking takes the left button's clicks; a drag still pans,
      // and there is no Before hold while marking
      const mk = this.marking();
      if ( mk !== null && button === MouseButton_Left )
      {
         this.hasFocus = true;
         if ( mk.mousePress( x, y, this.imageAt( x, y ) ) )
            return;
         this.drag = { kind: "pan", x0: x, y0: y, ox: this.view.ox, oy: this.view.oy, moved: false, button, marking: true };
         return;
      }
      // D318: with Ctrl a press shows Removed, on a handle too
      const ctrl = (modifiers & KeyModifier_Control) !== 0;
      if ( button === MouseButton_Left && !ctrl )
      {
         const h = this.handleAt( x, y );
         if ( h !== null )
         {
            this.select( h );
            this.drag = { kind: "handle", handle: h, x0: x, y0: y, moved: false, start: this.owner.previewNudge( h ).slice() };
            return;
         }
      }
      if ( button === MouseButton_Left || button === MouseButton_Middle )
      {
         this.drag = { kind: "pan", x0: x, y0: y, ox: this.view.ox, oy: this.view.oy, moved: false, button, ctrl };
         this.cursor = new Cursor( StdCursor_ClosedHand );
         // press and hold (left button, off the markers): Before, or with
         // Ctrl Removed, until the release, or until the pointer moves into
         // a pan
         if ( button === MouseButton_Left )
            this.holdView( ctrl ? "Removed" : "Before" );
      }
   }

   /*
    * Press and hold (M10, the owner): while the left button is held on the
    * image, the preview shows the view called name (at the current stretch,
    * the detail tile included): Before, or with Ctrl Removed (D318). The
    * release, or a move of more than MLR_PREVIEW_DRAG_THRESHOLD px (a pan),
    * returns to the view shown (name: null). The view name, the overlays and
    * the zoom do not change.
    */
   holdView( name )
   {
      if ( name === null )
      {
         if ( this.holdBitmap !== null )
         {
            this.holdName = null;
            this.holdBitmap = null;
            this.holdTileBitmap = null;
            this.update();
         }
         return;
      }
      if ( this.holdBitmap !== null || this.viewName === name || this.model === null || this.bitmap === null ||
           this.bitmapGrid === null || this.bitmapGrid === undefined )
         return;
      const grid = this.bitmapGrid;
      const bmp = new Bitmap( grid.tile.width, grid.tile.height );
      this.model.renderARGB( grid, name, new Uint32Array( bmp.pixelData() ), this.display );
      this.holdName = name;
      this.holdBitmap = bmp;
      if ( this.tileBitmap !== null && this.tileInfo !== null )
      {
         const tb = new Bitmap( this.tileInfo.width, this.tileInfo.height );
         this.model.renderARGB( this.tileInfo.grid, name, new Uint32Array( tb.pixelData() ), this.display );
         this.holdTileBitmap = tb;
      }
      this.update();
   }

   /*
    * A new picture while a view is held (the detail tile follows a pause):
    * the held pictures are made again for it.
    */
   m_RefreshHold()
   {
      if ( this.holdBitmap === null )
         return;
      const name = this.holdName;
      this.holdBitmap = null;
      this.holdTileBitmap = null;
      this.holdView( name );
   }

   mouseMove( x, y, buttons, modifiers )
   {
      this.pointer = { x, y };
      this.setReadout( this.pixelAt( x, y ) );
      // M11e: an area drag redraws the overlay only (the rubber band)
      if ( this.drag !== null && (this.drag.kind === "area" || this.drag.kind === "exclude") )
      {
         this.drag.x1 = x;
         this.drag.y1 = y;
         this.update();
         return;
      }
      const mk = this.marking();
      if ( mk !== null && this.model !== null && this.view !== null )
      {
         if ( mk.mouseMove( x, y, this.imageAt( x, y ) ) )
            return;
         if ( this.drag !== null && this.drag.kind === "pan" && Math.hypot( x - this.drag.x0, y - this.drag.y0 ) >= MLR_PREVIEW_MARKING_CLICK_PX )
         {
            // a press off the marks that moves is a pan
            if ( mk.press !== null )
               mk.press.moved = true;
         }
      }
      if ( this.drag === null || this.model === null )
         return;
      const d = this.drag;
      if ( d.kind === "pan" )
      {
         if ( Math.hypot( x - d.x0, y - d.y0 ) >= ((d.marking === true) ? MLR_PREVIEW_MARKING_CLICK_PX : MLR_PREVIEW_DRAG_THRESHOLD) )
            d.moved = true;
         if ( this.holdBitmap !== null && Math.hypot( x - d.x0, y - d.y0 ) >= MLR_PREVIEW_DRAG_THRESHOLD )
            this.holdView( null );
         this.setView( { scale: this.view.scale, ox: d.ox - (x - d.x0)/this.view.scale, oy: d.oy - (y - d.y0)/this.view.scale } );
         return;
      }
      if ( !d.moved && Math.hypot( x - d.x0, y - d.y0 ) < MLR_PREVIEW_DRAG_THRESHOLD )
         return;
      d.moved = true;
      const nudge = [ d.start[0] + (x - d.x0)/this.view.scale, d.start[1] + (y - d.y0)/this.view.scale ];
      this.owner.previewSetNudge( d.handle, nudge, false, false, (modifiers & KeyModifier_Shift) !== 0 );
      this.update();
   }

   /*
    * M11e (D123): the area of a drag from screen ( x0, y0 ) to ( x1, y1 ) in
    * image pixels, rounded outward and clipped to the image: [ x0, y0, x1,
    * y1 ), or null when it is shorter than 4 screen px either way.
    */
   areaFromDrag( x0, y0, x1, y1 )
   {
      if ( Math.abs( x1 - x0 ) < MLR_PREVIEW_AREA_MIN || Math.abs( y1 - y0 ) < MLR_PREVIEW_AREA_MIN || this.view === null )
         return null;
      const a = this.imageAt( Math.min( x0, x1 ), Math.min( y0, y1 ) );
      const b = this.imageAt( Math.max( x0, x1 ), Math.max( y0, y1 ) );
      const r = [ Math.max( 0, Math.floor( a.x ) ), Math.max( 0, Math.floor( a.y ) ),
                  Math.min( this.model.W, Math.ceil( b.x ) ), Math.min( this.model.H, Math.ceil( b.y ) ) ];
      return (r[2] > r[0] && r[3] > r[1]) ? r : null;
   }

   mouseRelease( x, y, button, buttons, modifiers )
   {
      // M11g: the end of a left-out area's drag hands the rectangle to the
      // owner; a short one asks it to remove the area under the point
      if ( this.drag !== null && this.drag.kind === "exclude" )
      {
         const d = this.drag;
         this.drag = null;
         this.armExclude( false );
         const r = this.areaFromDrag( d.x0, d.y0, x, y );
         if ( r !== null )
            this.owner.previewAddExcludeArea( r );
         else if ( this.view !== null && typeof this.owner.previewRemoveExcludeArea === "function" )
         {
            const p = this.imageAt( x, y );
            this.owner.previewRemoveExcludeArea( p.x, p.y );
         }
         this.update();
         return;
      }
      // M11e: the end of an area drag hands the rectangle to the owner
      if ( this.drag !== null && this.drag.kind === "area" )
      {
         const d = this.drag;
         this.drag = null;
         this.armArea( false );
         const r = this.areaFromDrag( d.x0, d.y0, x, y );
         if ( r !== null )
            this.owner.previewSetFloorArea( r );
         this.update();
         return;
      }
      const mk = this.marking();
      if ( mk !== null && button === MouseButton_Left && this.view !== null )
      {
         const d = this.drag;
         this.drag = null;
         this.cursor = new Cursor( StdCursor_Arrow );
         if ( d !== null && d.moved && mk.press !== null )
            mk.press.moved = true;
         mk.mouseRelease( x, y, this.imageAt( x, y ) );
         this.update();
         return;
      }
      const d = this.drag;
      this.drag = null;
      this.cursor = new Cursor( StdCursor_Arrow );
      this.holdView( null );
      if ( d !== null && d.kind === "handle" && d.moved )
      {
         const nudge = [ d.start[0] + (x - d.x0)/this.view.scale, d.start[1] + (y - d.y0)/this.view.scale ];
         this.owner.previewSetNudge( d.handle, nudge, true, false, (modifiers & KeyModifier_Shift) !== 0 );
      }
      // M10c: a left click that did not pan, off the handles and without
      // Ctrl: the owner may select what lies there (a reflection's disc)
      if ( d !== null && d.kind === "pan" && !d.moved && d.button === MouseButton_Left && d.ctrl !== true && this.owner !== null &&
           typeof this.owner.previewClick === "function" && this.view !== null )
         this.owner.previewClick( this.view.ox + x/this.view.scale, this.view.oy + y/this.view.scale );
   }

   mouseDoubleClick( x, y, buttons, modifiers )
   {
      // a press of a drag in progress is ignored (design 7.19); the click
      // that preceded this one did not move anything (3 px threshold)
      if ( this.drag !== null && this.drag.kind === "handle" && this.drag.moved )
         return;
      this.drag = null;
      this.holdView( null );
      // M10e: the mark its first click placed is taken back
      const mk = this.marking();
      if ( mk !== null )
         mk.doubleClick();
      this.fitView();
   }

   /*
    * The wheel preferences of image windows: the direction (negative
    * inverts) and the step angle in degrees.
    */
   static wheelPreferences()
   {
      function Read( key, fallback )
      {
         try
         {
            const v = Settings.readGlobal( key, DataType_Int32 );
            return (v === null || v === undefined) ? fallback : v;
         }
         catch ( x )
         {
            return fallback;
         }
      }
      return { direction: Read( "ImageWindow/WheelDirection", 0 ), stepAngle: Math.max( 1, Read( "ImageWindow/WheelStepAngle", 15 ) ) };
   }

   mouseWheel( x, y, delta, buttons, modifiers )
   {
      if ( this.model === null || this.drag !== null )
         return;
      const pref = MLRPreviewControl.wheelPreferences();
      const d = (pref.direction < 0) ? -delta : delta;
      this.wheelSteps += d;
      const notch = 8*pref.stepAngle;
      if ( Math.abs( this.wheelSteps ) >= notch )
      {
         // with PixInsight's default direction, rotating away from the user
         // (positive) zooms out, as image windows do
         const steps = (this.wheelSteps > 0) ? -1 : 1;
         this.wheelSteps = 0;
         this.zoomSteps( steps, x, y );
      }
   }

   keyPress( key, modifiers )
   {
      if ( this.model === null )
         return false;
      // M10e: marking takes its keys first (arrows only with something
      // selected); M11r (design 7.35, D232): the size keys too, before the
      // zoom below, while a circle is selected (with none they zoom)
      const mk = this.marking();
      if ( mk !== null )
      {
         const arrow = key === Key_Left || key === Key_Right || key === Key_Up || key === Key_Down;
         if ( !(arrow && !mk.hasSelection()) && mk.keyPress( key, modifiers ) )
         {
            this.update();
            return true;
         }
      }
      const shift = (modifiers & KeyModifier_Shift) !== 0;
      const ctrl = (modifiers & KeyModifier_Control) !== 0;
      let dx = 0;
      let dy = 0;
      if ( key === Key_Left )
         dx = -1;
      else if ( key === Key_Right )
         dx = 1;
      else if ( key === Key_Up )
         dy = -1;
      else if ( key === Key_Down )
         dy = 1;
      if ( dx !== 0 || dy !== 0 )
      {
         if ( this.selected !== null )
         {
            // the owner (2026-12-03): fixed steps in image px at any zoom,
            // 1, Shift 10, Ctrl 0.1 (Ctrl wins), the value kept on the 0.1
            // px grid; with the markers shown or not. M11n (D191): the owner
            // may route the keys to a reflection's hole.
            const step = MLRDisplayKeyStep( shift, ctrl );
            const now = this.owner.previewNudge( this.selected, true );
            if ( this.keyNudge === null )
               this.keyNudge = { handle: this.selected, start: now.slice() };
            this.owner.previewSetNudge( this.selected, [ MLRDisplayKeyGrid( now[0] + dx*step ),
                                                         MLRDisplayKeyGrid( now[1] + dy*step ) ], true, true );
         }
         else
         {
            const k = shift ? 10 : 1;
            this.setView( { scale: this.view.scale, ox: this.view.ox + dx*k*MLR_PREVIEW_PAN_KEY/this.view.scale,
                            oy: this.view.oy + dy*k*MLR_PREVIEW_PAN_KEY/this.view.scale } );
         }
         return true;
      }
      if ( key === Key_Escape )
      {
         // M11e: Escape cancels an area drag, or Draw area (M11g: and a
         // left-out area's drag, or Leave out area)
         if ( (this.drag !== null && (this.drag.kind === "area" || this.drag.kind === "exclude")) || this.areaArmed ||
              this.excludeArmed )
         {
            if ( this.drag !== null && (this.drag.kind === "area" || this.drag.kind === "exclude") )
               this.drag = null;
            this.armArea( false );
            this.armExclude( false );
            this.update();
            return true;
         }
         if ( this.drag !== null )
         {
            const d = this.drag;
            this.drag = null;
            if ( d.kind === "handle" && d.moved )
               this.owner.previewSetNudge( d.handle, d.start, true );
            else if ( d.kind === "pan" )
               this.setView( { scale: this.view.scale, ox: d.ox, oy: d.oy } );
            return true;
         }
         if ( this.keyNudge !== null )
         {
            const kn = this.keyNudge;
            this.keyNudge = null;
            this.owner.previewSetNudge( kn.handle, kn.start, true, true );
            return true;
         }
         // D342: Add reflection ends
         if ( this.owner !== null && typeof this.owner.previewEndPlaces === "function" && this.owner.previewEndPlaces() )
            return true;
         return false;
      }
      const p = (this.pointer !== null) ? this.pointer : { x: undefined, y: undefined };
      if ( ctrl && key === 0x30 )
      {
         this.fitView();
         return true;
      }
      if ( ctrl && key === 0x31 )
      {
         this.zoomTo( 1 );
         return true;
      }
      if ( key === Key_Plus || key === Key_Equal )
      {
         this.zoomSteps( 1, p.x, p.y );
         return true;
      }
      if ( key === Key_Minus )
      {
         this.zoomSteps( -1, p.x, p.y );
         return true;
      }
      return false;
   }

   /*
    * Confirms key nudges (Escape no longer restores them).
    */
   confirmNudge()
   {
      this.keyNudge = null;
   }
};

// the suggested area's label (the owner, 2026-12-02)
var MLR_PREVIEW_SUGGESTED_TEXT = "Suggested area to leave out: press Use suggested area";

/*
 * The owner (2026-12-02): the pointer's coordinates as shown, "x 1427, y
 * 2477".
 */
function MLRPreviewReadoutText( pixel )
{
   return "x " + pixel.x + ", y " + pixel.y;
}

#endif   // __MLRPreview_js

// ----------------------------------------------------------------------------
// EOF MLRPreview.js - Released 2026-12-31
