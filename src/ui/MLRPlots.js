// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPlots.js - Released 2027-01-01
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
 * The plots window (milestone M11b; design 7.23 "Plots", D79; question 24):
 * a child window of the main dialog, which waits while it is open. It shows
 * the pattern as the controls stood when it was opened: the search curve or
 * one kind of reflection's profile, with [Write values to the console] and
 * [Close]. The series come from core/MLRPlotData.js; this file only draws.
 *
 *    new MLRPlotsDialog( parent, data ).execute();
 *    bitmap = MLRPlotsBitmap( series, width, height[, font] );
 *    MLRPlotsPaint( graphics, x0, y0, x1, y1, series, font );
 *
 * data (MLRPlotWindowData() builds it from a detected result):
 *
 *    { title, sourceId, channel,
 *      scan:     MLRPlotScan() result (or its { none } sentence),
 *      classes:  [ { key, label, removed } ] (MLRPlotClassChoices()),
 *      profile:  key => MLRPlotClassProfile() result, called when a class is
 *                first shown (or profiles: { key: result }, precomputed),
 *      plot:     "scan" | "profile" (optional: the plot shown first),
 *      classKey: the class shown first (optional: the first removed one) }
 *
 * parent: the main dialog, kept as owner; the window is a modal dialog of
 * its own, as the other child windows are. series: a result of
 * MLRPlotScan() or MLRPlotClassProfile().
 */

#ifndef __MLRPlots_js
#define __MLRPlots_js

#include <pjsr/FontFamily.jsh>
#include <pjsr/PenStyle.jsh>
#include <pjsr/TextAlign.jsh>

#include "../core/MLRPlotData.js"

#define MLR_PLOTS_WIDTH          760     // the window, scaled px (design 7.23)
#define MLR_PLOTS_HEIGHT         520
#define MLR_PLOTS_MIN_WIDTH      520     // the smallest it can be made
#define MLR_PLOTS_MIN_HEIGHT     380
#define MLR_PLOTS_MIN_CELLS      3       // a profile bin with fewer cells is not drawn
#define MLR_PLOTS_X_TICKS        8       // about this many ticks along x ...
#define MLR_PLOTS_Y_TICKS        6       // ... and along y
#define MLR_PLOTS_LABEL_ROWS     4       // the marks' labels are stacked in up to four rows

var MLR_PLOTS_COLOURS = {
   background: 0xff1c1c1c, area: 0xff262626, frame: 0xff8c8c8c, grid: 0xff3a3a3a, zero: 0xff6c6c6c,
   text: 0xffdcdcdc, dim: 0xffa8a8a8, labelBack: 0xc0141414,
   curve: 0xff00e5ff, level: 0xffb0b0b0, fitted: 0xffffd84a, drawn: 0xffffd84a, seed: 0xffff6be0, scale: 0xff9c9cff,
   before: 0xff8fb8ff, model: 0xffffa040, left: 0xff6fe36f, edge: 0xffc8c8c8
};

var MLR_PLOTS_TIPS = {
   plot: "Which plot to show.\nSearch curve: how strongly the search found the pattern at each size it tried.\n" +
         "Reflection profile: the light of one kind of reflection from its middle out past its edge, before and after " +
         "the correction.",
   classes: "Which kind of reflection the profile shows: the discs that repeat by quarter turns about the pattern's " +
            "middle (the first ring, the diagonals, and so on). Kinds marked \"not removed\" are shown as the image holds " +
            "them.",
   scan: "The search tried every pattern size and scored how much better a pattern of that size fits the image than the " +
         "same pattern turned aside. At 6 or more a pattern is accepted; from 4.5 to 6 it is a near miss that a finer " +
         "search may confirm.\nYellow: the size the tool fitted (dashed: as you have drawn it). Pink: where a ghost edge, " +
         "a telescope profile or your marks started the search. Blue dashes: half and twice the fitted size, where a " +
         "wrong match would also stand out.\nThe scale along the top is the distance of the first ring from the " +
         "pattern's middle.",
   profile: "The average light of this kind of reflection, from its middle (0) out past its edge (1).\nBlue: the image " +
            "less the sky, the star's halo and the other reflections. Orange: the reflection as the tool draws it. Green: " +
            "what the correction leaves.\nGreen flat at zero is right. A step at 1: the disc is too large or too small. A " +
            "bump at the hole's edge: the hole size. Green shaped like orange: the amount. A slope across the disc: " +
            "use the Adjust Individual Reflections section.",
   note: "The plot in numbers, and anything to know about it.",
   write: "Write the values of this plot to the Process Console as columns, to copy into a spreadsheet.",
   close: "Close this window and go back to the main window."
};

// ----------------------------------------------------------------------------
// Drawing
// ----------------------------------------------------------------------------

/*
 * Strokes the runs of consecutive kept points (keep( k ) true) as
 * polylines; a single point as a dot.
 */
function MLRPlotsPolyline( g, n, keep, px, py )
{
   let points = [];
   const Flush = () =>
   {
      if ( points.length >= 2 )
         g.drawPolyline( points );
      else if ( points.length === 1 )
         g.drawPoint( points[0].x, points[0].y );
      points = [];
   };
   for ( let k = 0; k < n; ++k )
      if ( keep( k ) )
         points.push( new Point( px( k ), py( k ) ) );
      else
         Flush();
   Flush();
}

/*
 * The legend: a row of short lines and words, centred between x0 and x1 on
 * the baseline y. items: [ { colour, width, dashed, dotted, text } ].
 */
function MLRPlotsLegend( g, x0, x1, y, items )
{
   const fm = g.font;
   const swatch = 18;
   const gap = 6;
   const room = 16;
   let total = 0;
   for ( const it of items )
      total += swatch + gap + fm.width( it.text ) + room;
   total -= room;
   let x = Math.max( x0, Math.round( (x0 + x1 - total)/2 ) );
   const ym = y - Math.round( (fm.ascent - fm.descent)/2 );
   for ( const it of items )
   {
      g.pen = new Pen( it.colour, it.width || 1, it.dotted ? PenStyle_Dot : (it.dashed ? PenStyle_Dash : PenStyle_Solid) );
      g.drawLine( x, ym, x + swatch, ym );
      g.pen = new Pen( MLR_PLOTS_COLOURS.text );
      g.drawText( x + swatch + gap, y, it.text );
      x += swatch + gap + fm.width( it.text ) + room;
   }
}

/*
 * Paints a series (MLRPlotScan() or MLRPlotClassProfile()) into the
 * rectangle x0, y0, x1, y1 of a graphics context (a control's or a
 * bitmap's): axes with ticks and titles, the lines and marks, a legend. A
 * series with nothing to draw shows its sentence.
 */
function MLRPlotsPaint( g, x0, y0, x1, y1, d, font )
{
   const C = MLR_PLOTS_COLOURS;
   g.antialiasing = false;
   g.textAntialiasing = true;
   g.fillRect( x0, y0, x1, y1, new Brush( C.background ) );
   if ( font !== undefined && font !== null )
      g.font = font;
   const fm = g.font;
   const fh = fm.ascent + fm.descent;
   const gap = 6;
   if ( d === null || d === undefined || d.none !== undefined || d.kind === undefined )
   {
      g.pen = new Pen( C.text );
      g.drawTextRect( x0 + 12, y0, x1 - 12, y1, (d !== null && d !== undefined && d.none !== undefined) ? d.none :
                                                "Nothing to plot.", TextAlign_Center );
      return;
   }
   const scan = d.kind === "scan";
   const top = scan && d.ringPerK > 0;
   const xt = MLRPlotTicks( d.xRange[0], d.xRange[1], MLR_PLOTS_X_TICKS );
   const yt = MLRPlotTicks( d.yRange[0], d.yRange[1], MLR_PLOTS_Y_TICKS );
   const yText = yt.values.map( v => MLRPlotTickText( v, yt.decimals ) );
   const yw = Math.max( 0, ...yText.map( t => fm.width( t ) ) );
   // the rows: the y title (and, for the search, the top scale's title and
   // its numbers) above; the x numbers, the x title and the legend below
   const L = x0 + yw + 2*gap;
   const R = x1 - 2*gap - 4;
   const T = y0 + gap + fh + gap + (top ? 2*fh + gap : 0);
   const B = y1 - gap - 3*fh - 2*gap;
   if ( R - L < 60 || B - T < 40 )
   {
      g.pen = new Pen( C.text );
      g.drawTextRect( x0, y0, x1, y1, "Make the window larger to see the plot.", TextAlign_Center );
      return;
   }
   const X = v => L + (v - d.xRange[0])/(d.xRange[1] - d.xRange[0])*(R - L);
   const Y = v => B - (v - d.yRange[0])/(d.yRange[1] - d.yRange[0])*(B - T);
   const base = fm.ascent;

   // the area, its grid, the numbers and titles
   g.fillRect( L, T, R, B, new Brush( C.area ) );
   g.pen = new Pen( C.grid );
   for ( const v of xt.values )
      g.drawLine( Math.round( X( v ) ), T, Math.round( X( v ) ), B );
   for ( const v of yt.values )
      g.drawLine( L, Math.round( Y( v ) ), R, Math.round( Y( v ) ) );
   g.pen = new Pen( C.text );
   for ( const v of xt.values )
   {
      const t = MLRPlotTickText( v, xt.decimals );
      g.drawText( Math.round( X( v ) - fm.width( t )/2 ), B + gap + base, t );
   }
   yt.values.forEach( ( v, k ) =>
   {
      g.drawText( L - gap - fm.width( yText[k] ), Math.round( Y( v ) + (fm.ascent - fm.descent)/2 ), yText[k] );
   } );
   g.drawText( L, y0 + gap + base, d.yLabel );
   g.drawText( Math.round( (L + R - fm.width( d.xLabel ))/2 ), B + gap + fh + gap + base, d.xLabel );
   if ( top )
   {
      // the first ring's distance along the top
      const rt = MLRPlotTicks( d.xRange[0]*d.ringPerK, d.xRange[1]*d.ringPerK, MLR_PLOTS_X_TICKS );
      g.pen = new Pen( C.dim );
      g.drawText( Math.round( (L + R - fm.width( d.topLabel ))/2 ), y0 + gap + fh + gap + base, d.topLabel );
      for ( const v of rt.values )
      {
         const x = Math.round( X( v/d.ringPerK ) );
         if ( x < L || x > R )
            continue;
         const t = MLRPlotTickText( v, rt.decimals );
         g.drawLine( x, T - 4, x, T );
         g.drawText( Math.round( x - fm.width( t )/2 ), T - 5 - fm.descent, t );
      }
   }

   // the lines, clipped to the area
   g.clipRect = new Rect( L, T, R + 1, B + 1 );
   g.antialiasing = true;
   if ( d.yRange[0] < 0 && d.yRange[1] > 0 )
   {
      g.pen = new Pen( C.zero );
      g.drawLine( L, Math.round( Y( 0 ) ), R, Math.round( Y( 0 ) ) );
   }
   // upright marks with their labels, stacked where they would overlap
   const rows = [];
   const Mark = ( x, colour, width, dashed, text ) =>
   {
      g.pen = new Pen( colour, width, dashed ? PenStyle_Dash : PenStyle_Solid );
      g.drawLine( x, T, x, B );
      if ( text.length === 0 )
         return;
      const w = fm.width( text ) + 6;
      const left = (x + w + 2 <= R) ? x + 2 : x - w - 2;
      let row = 0;
      while ( row < MLR_PLOTS_LABEL_ROWS - 1 && (rows[row] || []).some( s => left < s[1] && left + w > s[0] ) )
         ++row;
      (rows[row] = rows[row] || []).push( [ left, left + w ] );
      const yb = T + 3 + row*(fh + 2);
      g.fillRect( left, yb, left + w, yb + fh + 1, new Brush( C.labelBack ) );
      g.pen = new Pen( colour );
      g.drawText( left + 3, yb + base, text );
   };
   const legend = [];
   if ( scan )
   {
      for ( const l of d.levels )
      {
         const y = Math.round( Y( l.z ) );
         g.pen = new Pen( C.level, 1, PenStyle_Dot );
         g.drawLine( L, y, R, y );
         const t = l.label + " " + l.z;
         g.pen = new Pen( C.level );
         g.drawText( R - 4 - fm.width( t ), y - 3, t );
      }
      g.pen = new Pen( C.curve, 2 );
      MLRPlotsPolyline( g, d.K.length, k => d.z[k] === d.z[k], k => X( d.K[k] ), k => Y( d.z[k] ) );
      legend.push( { colour: C.curve, width: 2, text: "score" } );
      const colour = { fitted: C.fitted, drawn: C.drawn, seed: C.seed, half: C.scale, double: C.scale };
      for ( const m of d.marks )
         Mark( Math.round( X( m.K ) ), colour[m.kind], (m.kind === "fitted") ? 2 : 1, m.dashed, m.label );
      legend.push( { colour: C.fitted, width: 2, text: "fitted" } );
      if ( d.marks.some( m => m.kind === "drawn" ) )
         legend.push( { colour: C.drawn, dashed: true, text: "as drawn" } );
      if ( d.marks.some( m => m.kind === "seed" ) )
         legend.push( { colour: C.seed, dashed: true, text: "start" } );
      legend.push( { colour: C.scale, dashed: true, text: "half, double" } );
      legend.push( { colour: C.level, dotted: true, text: "levels" } );
   }
   else
   {
      for ( const m of d.marks )
         Mark( Math.round( X( m.rho ) ), C.edge, 1, true, m.label );
      const u = d.unit;
      const keep = k => d.count[k] >= MLR_PLOTS_MIN_CELLS;
      for ( const s of [ { key: "before", colour: C.before, width: 1, text: "before" },
                         { key: "model", colour: C.model, width: 1, text: "model" },
                         { key: "left", colour: C.left, width: 2, text: "left" } ] )
      {
         g.pen = new Pen( s.colour, s.width );
         MLRPlotsPolyline( g, d.rho.length, keep, k => X( d.rho[k] ), k => Y( d[s.key][k]/u ) );
         legend.push( { colour: s.colour, width: s.width, text: s.text } );
      }
   }
   g.antialiasing = false;
   g.clipping = false;
   g.pen = new Pen( C.frame );
   g.strokeRect( L, T, R, B );
   MLRPlotsLegend( g, L, R, B + gap + 2*fh + 2*gap + base, legend );
}

/*
 * A series painted into a new Bitmap of width x height pixels (the
 * PixInsight test that the plots draw; a picture to save).
 */
function MLRPlotsBitmap( series, width, height, font )
{
   const bmp = new Bitmap( width, height );
   bmp.fill( MLR_PLOTS_COLOURS.background );
   const g = new Graphics( bmp );
   try
   {
      MLRPlotsPaint( g, 0, 0, width, height, series, (font !== undefined && font !== null) ? font : new Font( FontFamily_SansSerif, 9 ) );
   }
   finally
   {
      g.end();
   }
   return bmp;
}

/*
 * The line under the plot: the plot in numbers, and its notes.
 */
function MLRPlotsNote( d )
{
   if ( d === null || d === undefined || d.none !== undefined )
      return "";
   let text;
   if ( d.kind === "scan" )
   {
      const fitted = d.marks.find( m => m.kind === "fitted" );
      text = "Score at the fitted size (" + fitted.K.toFixed( 0 ) + " px): " +
             ((fitted.z === fitted.z) ? fitted.z.toFixed( 1 ) : "-") +
             ((d.zPeak === d.zPeak) ? "; the curve's highest: " + d.zPeak.toFixed( 1 ) + " at " + d.kPeak.toFixed( 0 ) + " px." : ".");
   }
   else
      text = "The average over " + d.discs + " reflection" + ((d.discs === 1) ? "" : "s") + " of this kind in the image (" +
             d.cells + " cells of the reduced image); the correction removes " + d.amount + " times the model.";
   return [ text ].concat( d.notes ).join( " " );
}

// ----------------------------------------------------------------------------
// The window
// ----------------------------------------------------------------------------

/*
 * The drawing: a control that paints its series.
 */
var MLRPlotsCanvas = class extends Control
{
   constructor( parent )
   {
      super( parent );
      this.series = null;
      this.setScaledMinSize( 420, 240 );
      this.onPaint = function( x0, y0, x1, y1 )
      {
         const g = new Graphics( this );
         try
         {
            MLRPlotsPaint( g, 0, 0, this.width, this.height, this.series, this.font );
         }
         finally
         {
            g.end();
         }
      };
   }
};

var MLRPlotsDialog = class extends Dialog
{
   constructor( parent, data )
   {
      super();
      this.owner = (parent !== undefined) ? parent : null;
      this.data = data || {};
      this.kind = "scan";
      this.profiles = Object.assign( {}, this.data.profiles || {} );
      this.series = null;
      this.updating = false;
      const self = this;
      this.windowTitle = (this.data.title !== undefined && this.data.title.length > 0) ? this.data.title : "Plots";
      const classes = this.data.classes || [];

      const top = new HorizontalSizer;
      top.spacing = 6;
      const plotLabel = new Label( this );
      plotLabel.text = "Plot:";
      plotLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      plotLabel.toolTip = MLRTip( MLR_PLOTS_TIPS.plot );
      top.add( plotLabel );
      this.plotCombo = new ComboBox( this );
      this.plotCombo.addItem( "Search curve" );
      this.plotCombo.addItem( "Reflection profile" );
      this.plotCombo.toolTip = MLRTip( MLR_PLOTS_TIPS.plot );
      this.plotCombo.onItemSelected = function( k )
      {
         if ( !self.updating )
            self.showPlot( (k === 0) ? "scan" : "profile" );
      };
      top.add( this.plotCombo );
      top.addSpacing( 12 );
      this.classLabel = new Label( this );
      this.classLabel.text = "Reflections:";
      this.classLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      this.classLabel.toolTip = MLRTip( MLR_PLOTS_TIPS.classes );
      top.add( this.classLabel );
      this.classCombo = new ComboBox( this );
      for ( const c of classes )
         this.classCombo.addItem( c.label );
      if ( classes.length === 0 )
         this.classCombo.addItem( "none" );
      this.classCombo.toolTip = MLRTip( MLR_PLOTS_TIPS.classes );
      this.classCombo.onItemSelected = function( k )
      {
         if ( !self.updating )
            self.showPlot( "profile" );
      };
      top.add( this.classCombo );
      top.addStretch();

      this.canvas = new MLRPlotsCanvas( this );
      this.canvas.toolTip = MLRTip( MLR_PLOTS_TIPS.scan );

      this.note = new Label( this );
      this.note.wordWrapping = true;
      this.note.text = "";
      this.note.toolTip = MLRTip( MLR_PLOTS_TIPS.note );

      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      this.writeButton = new PushButton( this );
      this.writeButton.text = "Write values to the console";
      this.writeButton.toolTip = MLRTip( MLR_PLOTS_TIPS.write );
      this.writeButton.onClick = function()
      {
         self.writeValues();
      };
      buttons.add( this.writeButton );
      buttons.addStretch();
      this.closeButton = new PushButton( this );
      this.closeButton.text = "Close";
      this.closeButton.toolTip = MLRTip( MLR_PLOTS_TIPS.close );
      this.closeButton.defaultButton = true;
      this.closeButton.onClick = function()
      {
         self.ok();
      };
      buttons.add( this.closeButton );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( top );
      this.sizer.add( this.canvas, 100 );
      this.sizer.add( this.note );
      this.sizer.add( buttons );
      this.userResizable = true;
      this.adjustToContents();
      this.setScaledMinSize( MLR_PLOTS_MIN_WIDTH, MLR_PLOTS_MIN_HEIGHT );
      this.resize( this.logicalPixelsToPhysical( MLR_PLOTS_WIDTH ), this.logicalPixelsToPhysical( MLR_PLOTS_HEIGHT ) );

      // the first plot: as asked, the search curve otherwise; the first class
      // asked, else the first one removed
      let k = classes.findIndex( c => c.key === this.data.classKey );
      if ( k < 0 )
         k = Math.max( 0, classes.findIndex( c => c.removed ) );
      this.updating = true;
      this.classCombo.currentItem = k;
      this.updating = false;
      this.showPlot( (this.data.plot === "profile") ? "profile" : "scan" );
      MLRGuardWindow( this );
   }

   /*
    * The class shown by the profile, or null.
    */
   classKey()
   {
      const classes = this.data.classes || [];
      const k = this.classCombo.currentItem;
      return (k >= 0 && k < classes.length) ? classes[k].key : null;
   }

   /*
    * A class's profile, computed the first time it is shown.
    */
   profileOf( key )
   {
      if ( key === null )
         return { kind: "profile", none: "This pattern has no reflections to show." };
      if ( this.profiles[key] === undefined )
      {
         if ( typeof this.data.profile !== "function" )
            return { kind: "profile", none: "No profile was given for this kind of reflection." };
         try
         {
            this.profiles[key] = this.data.profile( key );
         }
         catch ( x )
         {
            this.profiles[key] = { kind: "profile", none: "The profile could not be computed: " + String( x.message || x ) };
         }
      }
      return this.profiles[key];
   }

   /*
    * Shows a plot ("scan" or "profile").
    */
   showPlot( kind )
   {
      this.kind = kind;
      this.updating = true;
      this.plotCombo.currentItem = (kind === "scan") ? 0 : 1;
      this.updating = false;
      const profile = kind === "profile";
      this.classCombo.enabled = profile && (this.data.classes || []).length > 0;
      this.classLabel.enabled = this.classCombo.enabled;
      this.series = profile ? this.profileOf( this.classKey() ) :
                    ((this.data.scan !== undefined && this.data.scan !== null) ? this.data.scan :
                                                                                 { kind: "scan", none: "There is no search curve." });
      this.canvas.series = this.series;
      this.canvas.toolTip = MLRTip( profile ? MLR_PLOTS_TIPS.profile : MLR_PLOTS_TIPS.scan );
      this.note.text = MLRPlotsNote( this.series );
      this.writeButton.enabled = this.series.none === undefined;
      this.canvas.update();
   }

   /*
    * The shown plot's values, as columns, to the Process Console.
    */
   writeValues()
   {
      const lines = MLRPlotValueLines( this.series );
      console.show();
      console.writeln( "" );
      console.writeln( this.windowTitle + ": " + ((this.kind === "scan") ? "search curve" : "reflection profile") );
      for ( const line of lines )
         console.writeln( line );
      console.flush();
      this.note.text = MLRPlotsNote( this.series ) + " The values were written to the console.";
   }
};

#endif   // __MLRPlots_js

// ----------------------------------------------------------------------------
// EOF MLRPlots.js - Released 2027-01-01
// ----------------------------------------------------------------------------
