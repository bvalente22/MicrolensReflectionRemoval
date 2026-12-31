// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRScrollPanel.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.38
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D454 (design 7.102): a window's side panel in a scroll area, for the smaller
 * windows (MLR FixStarGlow; the main window has its own, D284): with little
 * room, on a small screen or with the details open, it scrolls and nothing in
 * it is squeezed.
 *
 *    this.panelScroll = new MLRScrollPanel( this, 400 );
 *    const s = this.panelScroll.addSection( "1  Stars" );   // fill s.sizer
 *    this.panelScroll.finish();
 *    sizer.add( this.panelScroll );
 *    this.panelScroll.fitWindow( this );
 *    ... and in onShow: this.panelScroll.shown();
 *
 * The panel is as tall as MLR_SCROLL_TALL, so that its sizer lays everything
 * out at its natural height (the stretch at the end takes the rest); the range
 * is the place of end less the area's height. The area is as wide as the panel
 * and the scroll bar: nothing moves when the bar comes or goes.
 */

#ifndef __MLRScrollPanel_js
#define __MLRScrollPanel_js

#include <pjsr/FocusStyle.jsh>
#include <pjsr/FrameStyle.jsh>
#define MLR_SCROLL_TALL             30000 // physical px
#define MLR_SCROLL_BAR_GUESS        20    // the bar's width when it cannot be measured (logical px)
#define MLR_SCROLL_MIN_HEIGHT       120   // the area's least height (logical px)
#define MLR_SCROLL_WHEEL_ROWS       3     // rows per step of the mouse wheel
#define MLR_SCROLL_FRAME            40    // the window's title bar and borders (logical px)

var MLRScrollPanel = class extends ScrollBox
{
   constructor( parent, width )
   {
      super( parent );
      this.frameStyle = FrameStyle_Flat;
      this.focusStyle = FocusStyle_NoFocus;
      this.viewport.focusStyle = FocusStyle_NoFocus;
      this.horizontalScrollBarVisible = false;
      this.panel = new Control( this.viewport );
      this.panel.setScaledFixedWidth( width );
      this.panel.sizer = new VerticalSizer;
      this.panel.sizer.spacing = 6;
      this.end = null;
      this.m_Laying = false;
      this.m_BarWidth = 0;
   }

   /*
    * A titled section that opens and closes; what is in it goes to its sizer.
    */
   addSection( title )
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
         this.layOut( true );
         if ( section.visible )
            this.reveal( bar, section );
      };
      this.panel.sizer.add( bar );
      this.panel.sizer.add( section );
      return section;
   }

   /*
    * Everything is in the panel.
    */
   finish()
   {
      this.end = new Control( this.panel );
      this.end.setFixedHeight( 0 );
      this.panel.sizer.add( this.end );
      this.panel.sizer.addStretch();
      this.panel.resize( this.panel.width, MLR_SCROLL_TALL );
      this.panel.move( 0, 0 );
      this.m_BarWidth = this.m_MeasureBar();
      this.setFixedWidth( this.panel.width + this.m_BarWidth );
      this.setScaledMinHeight( MLR_SCROLL_MIN_HEIGHT );
      this.onVerticalScrollPosUpdated = pos =>
      {
         this.panel.move( 0, -pos );
      };
      this.viewport.onResize = () => this.layOut();
      this.end.onMove = () => this.layOut();
      this.m_WheelHandlers();
      this.layOut( true );
   }

   /*
    * The window as tall as shows the whole panel, where its screen has the room.
    */
   fitWindow( window )
   {
      const room = window.availableScreenRect;
      const tallest = room.height - this.logicalPixelsToPhysical( MLR_SCROLL_FRAME );
      this.layOut( true );
      this.setMinHeight( Math.min( this.naturalHeight() + this.height - this.viewport.height, tallest ) );
      window.adjustToContents();
      this.setScaledMinHeight( MLR_SCROLL_MIN_HEIGHT );
      if ( window.width > room.width || window.height > tallest )
         window.resize( Math.min( window.width, room.width ), Math.min( window.height, tallest ) );
   }

   /*
    * The window is on the screen: the bar's width as it is there.
    */
   shown()
   {
      const w = this.m_MeasureBar();
      if ( w !== this.m_BarWidth )
      {
         this.m_BarWidth = w;
         this.setFixedWidth( this.panel.width + w );
      }
      this.layOut( true );
   }

   naturalHeight()
   {
      return this.end.position.y;
   }

   m_MeasureBar()
   {
      this.verticalScrollBarVisible = true;
      this.ensureLayoutUpdated();
      const w = this.width - this.viewport.width;
      this.verticalAutoScroll = true;
      return (w > 0) ? w : ((this.m_BarWidth > 0) ? this.m_BarWidth : this.logicalPixelsToPhysical( MLR_SCROLL_BAR_GUESS ));
   }

   /*
    * The scroll range by what is in the panel and the area's height. update:
    * the panel is laid out first (something was shown or hidden).
    */
   layOut( update )
   {
      if ( this.m_Laying || this.end === null )
         return;
      this.m_Laying = true;
      try
      {
         if ( update === true )
            this.panel.ensureLayoutUpdated();
         const h = this.viewport.height;
         const max = Math.max( 0, this.naturalHeight() - h );
         if ( this.maxVerticalScrollPosition !== max || this.minVerticalScrollPosition !== 0 )
            this.setVerticalScrollRange( 0, max );
         this.pageHeight = Math.max( 1, h );
         this.lineHeight = this.m_Row();
         this.scrollTo( this.verticalScrollPosition );
      }
      finally
      {
         this.m_Laying = false;
      }
   }

   scrollTo( pos )
   {
      const p = Math.max( 0, Math.min( this.maxVerticalScrollPosition, Math.round( pos ) ) );
      if ( this.verticalScrollPosition !== p )
         this.verticalScrollPosition = p;
      if ( this.panel.position.y !== -p )
         this.panel.move( 0, -p );
      return p;
   }

   /*
    * A section that was opened comes into view, as much of it as fits.
    */
   reveal( bar, section )
   {
      const h = this.viewport.height;
      const top = bar.position.y;
      const bottom = section.position.y + section.height;
      const pos = this.verticalScrollPosition;
      this.scrollTo( (bottom - top >= h || pos > top) ? top : ((pos + h < bottom) ? bottom - h : pos) );
   }

   m_Row()
   {
      return this.font.lineSpacing + this.logicalPixelsToPhysical( 6 );
   }

   /*
    * The mouse wheel scrolls the panel, also over a slider or a field that is
    * not in use; the lists and the drop-down lists keep their own.
    */
   m_WheelHandlers()
   {
      const Roll = delta =>
      {
         this.scrollTo( this.verticalScrollPosition - delta/120*MLR_SCROLL_WHEEL_ROWS*this.m_Row() );
         return true;
      };
      const Any = ( x, y, delta ) => Roll( delta );
      const Field = function( x, y, delta )
      {
         return this.hasFocus ? false : Roll( delta );
      };
      const Walk = c =>
      {
         if ( c instanceof ComboBox || c instanceof TreeBox || c instanceof TextBox || typeof c.onMouseWheel === "function" )
            return;
         if ( c instanceof Slider || c instanceof Edit || c instanceof SpinBox )
         {
            c.onMouseWheel = Field;
            return;
         }
         c.onMouseWheel = Any;
         for ( const k of Array.from( c.children ) )
            Walk( k );
      };
      this.onMouseWheel = Any;
      this.viewport.onMouseWheel = Any;
      Walk( this.panel );
   }
};

#endif   // __MLRScrollPanel_js

// ----------------------------------------------------------------------------
// EOF MLRScrollPanel.js - Released 2026-12-31
// ----------------------------------------------------------------------------
