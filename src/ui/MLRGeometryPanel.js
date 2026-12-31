// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGeometryPanel.js - Released 2026-12-31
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
 * The dialog's Geometry fold (milestone M11a; design 7.23, D69, D70, D74):
 * the numbers of a removed pattern as drawn, typed or set by dragging its
 * handles in the preview (MLRAdjust.ladder: factors on the fitted values),
 * a read-only text of what the fit measured, and Refit amplitudes, Fit from
 * here and Reset geometry. Open is the mode: the ladder handles exist only
 * while it is open.
 */

#ifndef __MLRGeometryPanel_js
#define __MLRGeometryPanel_js

#define MLR_GEOMETRY_TEXT_HEIGHT   110     // scaled px: about six lines

var MLRGeometryPanel = class
{
   constructor( dialog, parent, labelWidth )
   {
      this.dialog = dialog;
      this.open = false;
      this.updating = false;
      this.patterns = [];          // [ { sourceId, lattice (fitted), label } ]
      this.index = -1;
      this.drag = null;            // { key, d: [ dx, dy ] } of the handle being moved
      this.outline = null;         // MLRLatticeOutline() during a drag
      const self = this;

      this.section = new Control( parent );
      const sizer = new VerticalSizer;
      sizer.spacing = 4;

      const top = new HorizontalSizer;
      top.spacing = 6;
      const pl = new Label( this.section );
      pl.text = "Pattern:";
      pl.setFixedWidth( labelWidth );
      pl.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      top.add( pl );
      this.patternCombo = new ComboBox( this.section );
      this.patternCombo.toolTip = MLRTip( "Which star's pattern the numbers and the markers belong to." );
      this.patternCombo.onItemSelected = function( k )
      {
         if ( !self.updating )
         {
            self.index = k;
            self.refresh();
            self.dialog.preview.update();
         }
      };
      top.add( this.patternCombo, 100 );
      this.stateLabel = new Label( this.section );
      this.stateLabel.text = "";
      top.add( this.stateLabel );
      sizer.add( top );

      const Field = ( text, tip, precision, apply ) =>
      {
         const row = new HorizontalSizer;
         row.spacing = 6;
         const e = new NumericEdit( this.section );
         e.label.text = text;
         e.label.setFixedWidth( labelWidth );
         e.setReal( true );
         e.setPrecision( precision );
         e.setRange( -1e7, 1e7 );
         e.edit.setFixedWidth( dialog.font.width( "-000000.000M" ) );
         e.toolTip = MLRTip( tip );
         e.onValueUpdated = function( v )
         {
            if ( !self.updating )
               apply( v );
         };
         row.add( e );
         const note = new Label( this.section );
         note.text = "";
         row.add( note, 100 );
         sizer.add( row );
         return { edit: e, note };
      };
      this.scale = Field( "Scale:", "How large the whole pattern is. Raise it if the reflections in the image lie farther from " +
                          "the middle than the outline, lower it if they lie nearer. You can also drag the diamond on a " +
                          "reflection of the first ring. The value the tool measured is shown beside it.", 1,
                          v => this.setTyped( "k", v ) );
      this.spread = Field( "Ring spread:", "How much farther apart the outer rings are than the inner ones. Change it when the " +
                           "first ring fits and the outer rings do not, or drag the diamond on an outer reflection: the " +
                           "farther out, the better. On a narrowband image the filter sets this value; dragging an outer " +
                           "reflection changes Distortion instead.", 5, v => this.setTyped( "s", v ) );
      this.radius = Field( "Disc radius:", "The radius of each reflection, in pixels. Change it if a bright or dark rim is left " +
                           "around the reflections, or drag the small square on the edge of a first-ring reflection. Disc " +
                           "size under All Reflections at Once scales every star's reflections; this is for this pattern alone.", 1,
                           v => this.setTyped( "r", v ) );
      this.kappa = Field( "Distortion:", "Bends the pattern: below zero pulls the outer rings in, above zero pushes them out, " +
                          "and the first ring stays where it is. The Distortion slider under All Reflections at Once is added to this value.", 3,
                          v => this.setTyped( "kappa", v ) );
      this.cx = Field( "Centre x:", "The middle of the pattern, in image pixels. Typing here moves the whole pattern, as " +
                       "dragging its + marker does.", 1, v => this.setCentre( 0, v ) );
      this.cy = Field( "Centre y:", "The middle of the pattern, in image pixels. Typing here moves the whole pattern, as " +
                       "dragging its + marker does.", 1, v => this.setCentre( 1, v ) );
      this.copyFields = [];
      for ( let j = 1; j <= 2; ++j )
      {
         const tip = "This image holds the pattern more than once, for example a stack from both sides of the meridian. " +
                     "These are the pixels from the first copy to this one. Drag the copy's marker in the preview, or type.";
         const dx = Field( "Copy " + (j + 1) + " dx:", tip, 1, v => this.setCopy( j, 0, v ) );
         const dy = Field( "Copy " + (j + 1) + " dy:", tip, 1, v => this.setCopy( j, 1, v ) );
         this.copyFields.push( { dx, dy } );
      }

      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      const Button = ( text, tip, fn ) =>
      {
         const b = new PushButton( this.section );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            fn();
         };
         MLRFitButtonWidth( b );
         buttons.add( b );
         return b;
      };
      this.refitButton = Button( "Refit amplitudes", "Measure the brightness of every ring again with the pattern where you " +
                                 "have put it. Nothing else is measured again. Do this after moving the pattern, then look at " +
                                 "Leftover.", () => self.dialog.refitAmplitudes() );
      this.fitHereButton = Button( "Fit from here", "Let the tool measure the pattern again, starting from where you have " +
                                   "put it. It places marks on two or three reflections; check them and press Fit. The " +
                                   "pattern then counts as marked by hand: it is always removed. About half a minute on a " +
                                   "mono image, a few minutes on a colour one.", () => self.fitFromHere() );
      this.resetButton = Button( "Reset geometry", "Put this pattern back as the tool measured it: scale, ring spread, disc " +
                                 "radius, distortion and copies. Its position is reset under All Reflections at Once.", () => self.resetGeometry() );
      buttons.addStretch();
      sizer.add( buttons );

      this.text = new TextBox( this.section );
      this.text.readOnly = true;
      this.text.setScaledFixedHeight( MLR_GEOMETRY_TEXT_HEIGHT );
      this.text.toolTip = MLRTip( "What the tool measured for this pattern. Rings: how far the reflections lie from the middle. " +
                          "Brightness: how strong each ring is, with its uncertainty; a ring whose brightness is only a few " +
                          "times its uncertainty is barely there." );
      sizer.add( this.text );

      // M11b (design 7.23): Plots (the telescope profile's row and its
      // buttons are under the Telescope line since D288)
      const more = new HorizontalSizer;
      more.spacing = 6;
      const More = ( text, tip, fn ) =>
      {
         const b = new PushButton( this.section );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            fn();
         };
         MLRFitButtonWidth( b );
         more.add( b );
         return b;
      };
      more.addStretch();
      this.plotsButton = More( "Plots...", "Two diagrams of this pattern: how clearly the search found it, and how a ring of " +
                               "reflections looks across its disc before and after the correction.", () => self.dialog.openPlots() );
      sizer.add( more );

      this.section.sizer = sizer;
      this.bar = new SectionBar( parent, "Geometry" );
      this.bar.setSection( this.section );
      this.bar.toolTip = MLRTip( "The numbers of the pattern that was found. Correct the pattern here by typing, or by dragging a " +
                         "reflection in the preview. Also: two diagrams of the pattern." );
      this.section.hide();
   }

   isOpen()
   {
      return this.open;
   }

   // -------------------------------------------------------------------------
   // The patterns
   // -------------------------------------------------------------------------

   /*
    * Every removed lattice of the result, after a detection or a rebuild.
    */
   fill()
   {
      const r = this.dialog.session.result;
      const keep = (this.index >= 0 && this.index < this.patterns.length) ?
                   MLRAdjustLadderKey( this.patterns[this.index].lattice, this.patterns[this.index].sourceId ) : null;
      this.patterns = [];
      if ( r !== null && r !== undefined )
         for ( const s of r.sources )
            for ( const L of s.lattices )
               if ( L.accepted || L.forced )
                  this.patterns.push( { sourceId: s.id, lattice: L,
                                        label: s.id + ((L.surface === 2) ? " second surface" : "") + ((s.added === true) ? " (added)" : "") } );
      this.updating = true;
      this.patternCombo.clear();
      for ( const p of this.patterns )
         this.patternCombo.addItem( p.label );
      this.index = 0;
      if ( keep !== null )
      {
         const k = this.patterns.findIndex( p => MLRAdjustLadderKey( p.lattice, p.sourceId ) === keep );
         if ( k >= 0 )
            this.index = k;
      }
      if ( this.patterns.length > 0 )
         this.patternCombo.currentItem = this.index;
      else
         this.index = -1;
      this.updating = false;
      this.refresh();
   }

   current()
   {
      return (this.index >= 0 && this.index < this.patterns.length) ? this.patterns[this.index] : null;
   }

   /*
    * The selected pattern as the controls draw it, and without its own
    * ladder entry (the base of a drag).
    */
   drawn()
   {
      const p = this.current();
      return (p === null) ? null : MLRAdjustLattice( p.lattice, this.dialog.adjust, p.sourceId );
   }

   base()
   {
      const p = this.current();
      if ( p === null )
         return null;
      const a = MLRAdjustSetLadder( this.dialog.adjust, MLRAdjustLadderKey( p.lattice, p.sourceId ), null );
      return MLRAdjustLattice( p.lattice, a, p.sourceId );
   }

   entry()
   {
      const p = this.current();
      return (p === null) ? null : MLRAdjustLadder( this.dialog.adjust, p.lattice, p.sourceId );
   }

   // -------------------------------------------------------------------------
   // Showing the numbers
   // -------------------------------------------------------------------------

   refresh()
   {
      const p = this.current();
      const on = p !== null && this.dialog.model !== null;
      for ( const c of [ this.patternCombo, this.scale.edit, this.radius.edit, this.kappa.edit, this.cx.edit, this.cy.edit,
                         this.refitButton, this.fitHereButton, this.resetButton, this.plotsButton,
                         this.dialog.saveProfileButton ] )
         c.enabled = on;
      this.dialog.fillTrains();
      this.spread.edit.enabled = on && p.lattice.sFixed !== true;
      if ( !on )
      {
         this.stateLabel.text = "";
         this.text.text = "No pattern to adjust. Use Manual lattice or Add star.";
         for ( const c of this.copyFields )
         {
            c.dx.edit.hide();
            c.dy.edit.hide();
         }
         return;
      }
      const L = p.lattice;
      const D = this.drawn();
      const e = this.entry();
      this.updating = true;
      this.scale.edit.setValue( D.K );
      this.scale.note.text = "measured " + L.K.toFixed( 1 ) + " (" + ((D.K/L.K - 1 >= 0) ? "+" : "") + (100*(D.K/L.K - 1)).toFixed( 2 ) + " %)";
      this.spread.edit.setValue( D.s );
      this.spread.note.text = (L.sFixed === true) ? "set by the filter" : "measured " + L.s.toFixed( 5 );
      this.radius.edit.setValue( D.discRadius );
      this.radius.note.text = "measured " + L.discRadius.toFixed( 1 );
      const k0 = (L.kappa > 0 || L.kappa < 0) ? L.kappa : 0;
      const kd = (D.kappa > 0 || D.kappa < 0) ? D.kappa : 0;
      this.kappa.edit.setValue( kd );
      this.kappa.note.text = "measured " + k0.toFixed( 3 );
      this.cx.edit.setValue( D.patternCentre.x );
      this.cy.edit.setValue( D.patternCentre.y );
      this.cx.note.text = "moved (" + (D.patternCentre.x - L.patternCentre.x).toFixed( 1 ) + ", " +
                          (D.patternCentre.y - L.patternCentre.y).toFixed( 1 ) + ")";
      const copies = (Array.isArray( D.copies ) ? D.copies : []);
      this.copyFields.forEach( ( c, j ) =>
      {
         const has = j < copies.length;
         for ( const f of [ c.dx, c.dy ] )
            if ( has )
               f.edit.show();
            else
               f.edit.hide();
         if ( has )
         {
            c.dx.edit.setValue( copies[j].dx );
            c.dy.edit.setValue( copies[j].dy );
            c.dx.note.text = "share " + copies[j].weight.toFixed( 2 );
            c.dy.note.text = "";
         }
      } );
      this.updating = false;
      this.stateLabel.text = ((L.marked === true) ? "marked by hand" : ((L.accepted) ? "accepted, z " + L.z.toFixed( 1 ) :
                              "removed at your request")) + ((e !== null) ? "; edited by hand" : "");
      this.text.text = MLRGeometryText( D, L );
      if ( typeof this.text.home === "function" )
         this.text.home();
   }

   // -------------------------------------------------------------------------
   // Edits
   // -------------------------------------------------------------------------

   setEntry( fields )
   {
      const p = this.current();
      if ( p === null )
         return;
      const d = this.dialog;
      d.adjust = MLRAdjustSetLadder( d.adjust, MLRAdjustLadderKey( p.lattice, p.sourceId ), fields );
      d.geometryChanged( true );
      this.refresh();
   }

   /*
    * A typed value: the factor (or addition) that gives it as drawn.
    */
   setTyped( field, v )
   {
      const p = this.current();
      if ( p === null || !(v === v) )
         return;
      const L = p.lattice;
      const a = this.dialog.adjust;
      const Clamp = ( x, lo, hi ) => Math.min( hi, Math.max( lo, x ) );
      if ( field === "k" && v > 0 )
         this.setEntry( { k: Clamp( v/L.K, 0.5, 2 ) } );
      else if ( field === "s" && v > 0 && L.sFixed !== true )
      {
         // with K held as drawn
         const D = this.drawn();
         this.setEntry( { s: Clamp( v/L.s, 0.5, 2 ), k: Clamp( D.K/L.K, 0.5, 2 ) } );
      }
      else if ( field === "r" && v > 0 )
         this.setEntry( { r: Clamp( v/(L.discRadius*(a.discScale + ((a.edgeShift > 0 || a.edgeShift < 0) ? a.edgeShift : 0))),
                                    0.5, 2 ) } );
      else if ( field === "kappa" )
      {
         const k0 = (L.kappa > 0 || L.kappa < 0) ? L.kappa : 0;
         this.setEntry( { kappa: Clamp( v - k0 - MLR_ADJUST_KAPPA_RANGE*a.distortion, -0.5, 0.5 ) } );
      }
   }

   setCentre( axis, v )
   {
      const p = this.current();
      if ( p === null || !(v === v) )
         return;
      const d = this.dialog;
      const all = MLRAdjustNudge( d.adjust, p.sourceId, "all" );
      const own = MLRAdjustNudge( d.adjust, p.sourceId, "lattice" ).slice();
      own[axis] = v - (axis === 0 ? p.lattice.patternCentre.x : p.lattice.patternCentre.y) - all[axis];
      const f = JSON.parse( MLRAdjustToJSON( d.adjust ) );
      if ( f.nudges[p.sourceId] === undefined )
         f.nudges[p.sourceId] = {};
      f.nudges[p.sourceId].lattice = own;
      d.adjust = MLRNewAdjust( f );
      d.geometryChanged( true );
      this.refresh();
   }

   setCopy( j, axis, v )
   {
      const p = this.current();
      if ( p === null || !(v === v) || !Array.isArray( p.lattice.copies ) || j - 1 >= p.lattice.copies.length )
         return;
      const e = this.entry() || {};
      const list = (e.copies !== undefined && e.copies.length === p.lattice.copies.length) ?
                   e.copies.map( c => c.slice() ) : p.lattice.copies.map( () => [ 0, 0 ] );
      list[j - 1][axis] = v - (axis === 0 ? p.lattice.copies[j - 1].dx : p.lattice.copies[j - 1].dy);
      this.setEntry( { copies: list } );
   }

   resetGeometry()
   {
      this.setEntry( null );
   }

   /*
    * Fit from here (D72): marks at the pattern's discs as drawn, the
    * marking mode opened with them, the status ready.
    */
   fitFromHere()
   {
      const p = this.current();
      if ( p === null )
         return;
      const img = this.dialog.session.view.image;
      const L = this.drawn();
      const marks = MLRMarksFromLattice( L, img.width, img.height );
      if ( marks.length === 0 )
         return;
      // M11r: circles at the pattern's disc as drawn
      this.dialog.startMarking( p.sourceId, marks, { R: L.discRadius, epsilon: (L.epsilon > 0) ? L.epsilon : 0 } );
   }

   // -------------------------------------------------------------------------
   // The handles (D69)
   // -------------------------------------------------------------------------

   /*
    * The ladder handles of the selected pattern while the fold is open, as
    * preview handles (kind "ladder").
    */
   handles()
   {
      const p = this.current();
      if ( !this.open || p === null || this.dialog.model === null )
         return [];
      const img = this.dialog.session.view.image;
      const D = this.drawn();
      return MLRLadderHandles( D, img.width, img.height ).map( h => (
      {
         key: "ladder:" + p.sourceId + ":" + h.role + ":" + h.m + "," + h.n + ":" + h.copy, kind: "ladder", role: h.role,
         sourceId: p.sourceId, part: "ladder", x: h.x, y: h.y, m: h.m, n: h.n, copy: h.copy, detected: h.detected,
         colour: (h.role === "copy") ? 0xff00a0b0 : 0xff00e5ff, label: ""
      } ) );
   }

   /*
    * The handle's displacement so far (its "nudge"): zero at the start of a
    * drag or of key moves on a newly selected handle.
    */
   nudge( h )
   {
      if ( this.drag === null || this.drag.key !== h.key )
         this.drag = { key: h.key, x: h.x, y: h.y, d: [ 0, 0 ] };
      return this.drag.d.slice();
   }

   /*
    * A drag or key move of a ladder handle by d from where it started: the
    * entry from MLRLadderDrag(); during a drag only the outline is drawn
    * (D70), the layers on release.
    */
   setNudge( h, d, final )
   {
      if ( this.drag === null || this.drag.key !== h.key )
         this.drag = { key: h.key, x: h.x, y: h.y, d: [ 0, 0 ] };
      this.drag.d = [ d[0], d[1] ];
      const p = this.current();
      if ( p === null )
         return;
      const dlg = this.dialog;
      const key = MLRAdjustLadderKey( p.lattice, p.sourceId );
      const e = MLRLadderDrag( this.base(), this.entry(), h, { x: this.drag.x + d[0], y: this.drag.y + d[1] } );
      dlg.adjust = MLRAdjustSetLadder( MLRAdjustSetLadder( dlg.adjust, key, null ), key, e );
      const img = dlg.session.view.image;
      if ( final )
      {
         this.outline = null;
         dlg.preview.overlayHidden = false;
         dlg.geometryChanged( true );
         this.drag = null;
      }
      else
      {
         this.outline = MLRLatticeOutline( this.drawn(), img.width, img.height );
         dlg.preview.overlayHidden = true;
      }
      this.refresh();
      dlg.preview.update();
   }

   /*
    * The outline of a drag in progress, painted by the preview.
    */
   paint( g, view )
   {
      if ( this.outline === null )
         return;
      g.antialiasing = true;
      for ( const rim of this.outline.rims )
      {
         g.pen = new Pen( (rim.copy === 0) ? 0xff00e5ff : 0xffff4fd8, 1, rim.detected ? PenStyle_Solid : PenStyle_Dash );
         for ( const pts of [ rim.points, rim.hole ] )
         {
            if ( pts === null )
               continue;
            for ( let k = 0; k + 3 < pts.length; k += 2 )
               g.drawLine( (pts[k] - view.ox)*view.scale, (pts[k + 1] - view.oy)*view.scale,
                           (pts[k + 2] - view.ox)*view.scale, (pts[k + 3] - view.oy)*view.scale );
         }
      }
      g.antialiasing = false;
   }
};

/*
 * The fold's text: what the fit measured, in plain words.
 */
function MLRGeometryText( D, L )
{
   const lines = [];
   const radii = MLRLadderRadii( D.K, D.s, 3 ).filter( v => v === v ).map( v => v.toFixed( 0 ) );
   lines.push( "Rings at " + radii.join( ", " ) + " px from the middle." );
   const parts = [];
   if ( L.hMm > 0 )
      parts.push( "height " + L.hMm.toFixed( 1 ) + " mm" + (L.effective ? " (effective)" : "") );
   if ( L.epsilon > 0 )
      parts.push( "hole " + L.epsilon.toFixed( 2 ) + " of the disc" );
   if ( L.edgeWidth > 0 )
      parts.push( "edge " + L.edgeWidth.toFixed( 0 ) + " px wide" );
   if ( parts.length > 0 )
      lines.push( parts.join( "; " ) + "." );
   if ( L.vanes !== null && L.vanes !== undefined && L.vanes.anglesDeg !== undefined && L.vanes.mode !== "mask" )
      lines.push( "Vanes at " + L.vanes.anglesDeg.map( a => a.toFixed( 1 ) ).join( " and " ) + " degrees" +
                  ((L.vanes.assumed === true) ? " (profile, not measured)" :
                   ((L.vanes.source !== undefined) ? " (" + L.vanes.source + ")" : "")) + ", depth " + (L.vanes.depth || 0).toFixed( 2 ) +
                  MLRVaneShiftText( L.vanes, L.discRadius ) + MLRVaneLinesText( L ) + "." );
   if ( Array.isArray( L.copies ) && L.copies.length > 0 )
      lines.push( "Copies: " + (L.copies.length + 1) + " in all." );
   const classes = MLROrderClasses( L.maxOrder > 0 ? L.maxOrder : 2 );
   const b = [];
   classes.forEach( ( c, k ) =>
   {
      const a = (L.amplitudes !== undefined) ? L.amplitudes[k] : 0;
      const s = (L.sigma !== undefined) ? L.sigma[k] : 0;
      if ( a > 0 )
         b.push( "(" + c.i + "," + c.j + ") " + a.toPrecision( 3 ) + ((s > 0) ? " (" + (a/s).toFixed( 0 ) + " sigma)" : "") );
   } );
   if ( b.length > 0 )
      lines.push( "Brightness " + b.join( ", " ) + "." );
   lines.push( (L.marked === true) ? "Marked by hand." :
               ("z " + L.z.toFixed( 1 ) + ", summed brightness " + (L.sumZ || 0).toFixed( 0 ) + " sigma" +
                ((L.score > 0 && L.nullScore > 0) ? ", a turned pattern " + (L.score/L.nullScore).toFixed( 1 ) + " times worse" : "") + ".") );
   return lines.join( "\n" );
}

#endif   // __MLRGeometryPanel_js

// ----------------------------------------------------------------------------
// EOF MLRGeometryPanel.js - Released 2026-12-31
