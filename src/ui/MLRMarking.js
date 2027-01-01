// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMarking.js - Released 2027-01-01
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
 * The manual lattice in the dialog (milestone M11r; design 7.35, D227 to
 * D244): the bar under the preview (Optic, Profile, Vanes, Ring, the line
 * of what is selected, Add Reflection, Add Ghost (Redraw Ghost once there is
 * one; D301), Remove Ghost, Done, Set the middle, Undo last, Clear, Fit
 * Manual Lattice, Cancel manual lattice), the star
 * the user clicks, up to four drawn reflections and one drawn ghost, each a
 * circle with a size and a hole, and the outline they imply. The preview
 * hands its clicks, drags and keys here while the mode is on; every change
 * works the rings out again (MLRManualRings(), through
 * MLRPipelineManualRings()) and redraws. Fit Manual Lattice writes an
 * entry of rules 3 (MLRManualEntry()) and runs the marked fit.
 *
 * It replaces the marking gesture of M10e and M11h (design 7.21, 7.29):
 * saved entries of rules 1 and 2 open as circles (MLRManualFromEntry()).
 * The one-click state of [Add star] (M11a, D73) stays here.
 */

#ifndef __MLRMarking_js
#define __MLRMarking_js

#define MLR_MARKING_CLICK_PX     6       // M11h (D148): press and release within 6 screen px: a click
#define MLR_MARKING_MIDDLE_PX    9       // M11h: the middle's ring, screen px; a press within it takes the middle
#define MLR_MARKING_CROSS_PX     6       // a star's cross, screen px
#define MLR_MARKING_STAR_PX      12      // M11a (D73), M11r (D230): a click takes a cross within 12 screen px
#define MLR_MARKING_X_PX         9       // M11r: the star's x, half its arms in screen px; a press within it takes the x
#define MLR_MARKING_MIN_HIT_PX   8       // M11r: a circle drawn smaller on screen is still hit within 8 px of its centre

/*
 * M11r (design 7.35, "Tooltips"): plain words.
 */
var MLR_MARKING_ADD_TIP = "Then click the middle of one round reflection. A circle appears; move it with the mouse or the " +
                          "arrow keys and size it with + and −.";
var MLR_MARKING_GHOST_TIP = "If a round reflection sits on or beside the star itself, click its middle and size the circle " +
                            "to it. It is removed with the pattern, and it helps place the pattern's middle. Leave it out " +
                            "if you see none.";
// D301
var MLR_MARKING_GHOST_AGAIN_TIP = "Draw the ghost again: click its middle, and the new circle takes the old one's place. Until " +
                                  "you click, the old one stays (Escape, or this button again, keeps it). For a small change, " +
                                  "click the ghost's dotted circle instead: then drag it, or use the arrow keys, + and −.";
var MLR_MARKING_GHOST_REMOVE_TIP = "Take away the ghost you drew. If the tool measured a ghost about this star itself, it uses " +
                                   "that one again; if not, the pattern is fitted without one.";
var MLR_MARKING_DONE_TIP = "Finish this circle. Click it again later to change it. The Enter key does the same.";
var MLR_MARKING_FIT_TIP = "Work out the whole pattern from the star and the circles you drew, and remove it. It takes " +
                          "about half a minute on a mono image and a few minutes on a colour image; Cancel stops it. The " +
                          "Enter key does the same.";
var MLR_MARKING_STOP_TIP = "Leave without fitting. What you drew is kept until the window closes: Manual lattice brings it " +
                           "back. The Escape key does the same.";
var MLR_MARKING_OPTIC_TIP = "Refractor: the reflections are filled discs. Reflector: they are rings with a dark hole.";
var MLR_MARKING_PROFILE_TIP = "A saved telescope: choosing one sets the optic, the size of the hole, the vanes and, when " +
                              "the image does not say it, the focal ratio used for the outline.";
var MLR_MARKING_VANES_TIP = "Tick if the telescope has spider vanes; the tool then looks for their straight shadows across " +
                            "the reflections.";
var MLR_MARKING_RING_TIP = "Which ring the selected reflection is in, counted from the star: the ones nearest the star are " +
                           "ring 1, the next ones out along the same line ring 2. Auto lets the tool work it out from the " +
                           "circle's place and size (a question mark when it is not sure). The keys 0 to 4 do the same.";
var MLR_MARKING_MIDDLE_TIP = "Click where the middle of the pattern is, when the outline sits off the reflections. The " +
                             "middle is drawn as a small ring with a dot: dashed while the tool chooses it, solid once " +
                             "you place it. Drag it to move it; Delete with it selected gives the choice back to the tool.";
var MLR_MARKING_UNDO_TIP = "Remove the circle you placed last. The Backspace key does the same.";
var MLR_MARKING_CLEAR_TIP = "Remove every circle and the middle, and start again; the star stays. What was kept from an " +
                            "earlier try is removed too.";
var MLR_MARKING_ADD_STAR_PROMPT = "Click the star whose reflections were not found. A click near a cross takes that " +
                                  "star; a click elsewhere takes the star measured there. Escape leaves.";

var MLRMarking = class
{
   /*
    * dialog: the MLRDialog; parent: the control the bar is made in.
    */
   constructor( dialog, parent )
   {
      this.dialog = dialog;
      this.active = false;
      this.mode = "manual";          // "manual", or "star": the one click of [Add star] (M11a, D73)
      this.sourceId = null;          // the marked source being edited, or null for a new one
      this.pool = [];
      this.context = null;
      this.lastFit = null;           // the manualFit record of the last Fit Manual Lattice
      this.m_Reset();
      this.drafts = {};              // M11h (D148): what was drawn, kept per source id ("new" for a new pattern)
      this.draftNote = "";
      this.updating = false;
      const self = this;

      this.bar = new Control( parent );
      const rows = new VerticalSizer;
      rows.spacing = 4;
      const Button = ( sizer, text, tip, fn, texts ) =>
      {
         const b = new PushButton( this.bar );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            fn();
         };
         // the owner's request (2026-12-02): never shrunk below its text
         MLRFitButtonWidth( b, texts );
         sizer.add( b );
         return b;
      };
      const LabelOf = ( sizer, text, tip ) =>
      {
         const l = new Label( this.bar );
         l.text = text;
         l.textAlignment = TextAlign_Right | TextAlign_VertCenter;
         l.toolTip = MLRTip( tip );
         sizer.add( l );
         return l;
      };
      // the first row: the optic, the profile, the vanes, the ring
      const top = new HorizontalSizer;
      top.spacing = 6;
      this.opticLabel = LabelOf( top, "Optic", MLR_MARKING_OPTIC_TIP );
      this.opticCombo = new ComboBox( this.bar );
      this.opticCombo.addItem( "Refractor" );
      this.opticCombo.addItem( "Reflector" );
      this.opticCombo.currentItem = 1;
      this.opticCombo.toolTip = MLRTip( MLR_MARKING_OPTIC_TIP );
      this.opticCombo.onItemSelected = function( index )
      {
         if ( !self.updating )
            self.setOptic( (index === 0) ? "refractor" : "reflector" );
      };
      top.add( this.opticCombo );
      this.profileLabel = LabelOf( top, "Profile", MLR_MARKING_PROFILE_TIP );
      this.profileCombo = new ComboBox( this.bar );
      this.profileCombo.addItem( "(none)" );
      this.profileCombo.toolTip = MLRTip( MLR_MARKING_PROFILE_TIP );
      this.profileCombo.onItemSelected = function( index )
      {
         if ( !self.updating )
            self.setProfile( index );
      };
      top.add( this.profileCombo );
      this.vanesCheck = new CheckBox( this.bar );
      this.vanesCheck.text = "Vanes";
      this.vanesCheck.toolTip = MLRTip( MLR_MARKING_VANES_TIP );
      this.vanesCheck.onCheck = function( checked )
      {
         if ( !self.updating )
            self.setVanes( checked === true, true );
      };
      top.addSpacing( 6 );
      top.add( this.vanesCheck );
      top.addSpacing( 12 );
      this.ringLabel = LabelOf( top, "Ring", MLR_MARKING_RING_TIP );
      this.ringCombo = new ComboBox( this.bar );
      for ( const item of [ "Auto", "1", "2", "3", "4" ] )
         this.ringCombo.addItem( item );
      this.ringCombo.currentItem = 0;
      this.ringCombo.toolTip = MLRTip( MLR_MARKING_RING_TIP );
      this.ringCombo.onItemSelected = function( index )
      {
         if ( !self.updating )
            self.setRing( index );
      };
      top.add( this.ringCombo );
      top.addStretch();
      rows.add( top );
      // the second row: what is selected, and the circles' buttons
      const middle = new HorizontalSizer;
      middle.spacing = 6;
      this.prompt = new Label( this.bar );
      this.prompt.wordWrapping = true;
      this.prompt.useRichText = false;
      this.prompt.text = "";
      middle.add( this.prompt, 100 );
      this.addButton = Button( middle, "Add Reflection", MLR_MARKING_ADD_TIP, () => self.arm( "reflection" ) );
      this.ghostButton = Button( middle, "Add Ghost", MLR_MARKING_GHOST_TIP, () => self.arm( "ghost" ), [ "Redraw Ghost" ] );
      this.removeGhostButton = Button( middle, "Remove Ghost", MLR_MARKING_GHOST_REMOVE_TIP, () => self.removeGhost() );
      this.doneButton = Button( middle, "Done", MLR_MARKING_DONE_TIP, () => self.done() );
      this.middleButton = Button( middle, "Set the middle", MLR_MARKING_MIDDLE_TIP, () => self.armMiddle(), [ "Click the middle" ] );
      this.undoButton = Button( middle, "Undo last", MLR_MARKING_UNDO_TIP, () => self.undoLast() );
      this.clearButton = Button( middle, "Clear", MLR_MARKING_CLEAR_TIP, () => self.clear() );
      rows.add( middle );
      // the third row: fit and leave
      const bottom = new HorizontalSizer;
      bottom.spacing = 6;
      bottom.addStretch();
      this.fitButton = Button( bottom, "Fit Manual Lattice", MLR_MARKING_FIT_TIP, () => self.fit() );
      this.stopButton = Button( bottom, "Cancel manual lattice", MLR_MARKING_STOP_TIP, () => self.cancel(), [ "Cancel" ] );
      rows.add( bottom );
      this.bar.sizer = rows;
      this.bar.hide();
   }

   /*
    * Everything drawn back to nothing (the star, the circles, the middle).
    */
   m_Reset()
   {
      this.optic = "reflector";
      this.opticAsked = false;       // Auto with nothing known: the banner asks to choose
      this.vanes = true;
      this.vanesByHand = false;
      this.profileIds = [];
      this.profiles = [];
      this.profileId = null;
      this.hole0 = 0;                // the profile's or the Telescope line's obstruction (0: none known)
      this.focalProfile = 0;         // the profile's focal ratio when the image gives none
      this.star = null;              // { x, y, by ("measured", "cross", "source", "placed"), click: { x, y } }
      this.reflections = [];         // [ { x, y, R, hole, ring, ringBy, startR, presses, how } ]
      this.ghost = null;             // { x, y, R, hole, startR, presses, how }
      this.lastPlaced = "reflection"; // the kind of circle placed last (Undo last)
      this.middle = null;            // M11h (D143): the middle the user placed { x, y }, or null
      this.middleArmed = false;
      this.armed = null;             // "reflection" or "ghost": the next click places it
      this.sel = null;               // { kind: "reflection", index }, { kind: "ghost" }, { kind: "star" }, { kind: "middle" }
      this.rings = null;             // MLRPipelineManualRings()'s result
      this.marksNow = [];            // the marks with their rings, as last worked out
      this.ctx = null;               // the geometry's context, as last worked out
      this.geometry = null;
      this.pointer = null;
      this.press = null;
      this.keyMoves = null;
      this.pick = { index: -1, star: null, starBy: "auto" };
   }

   // -------------------------------------------------------------------------
   // Starting and stopping
   // -------------------------------------------------------------------------

   /*
    * The manual lattice on, for a new pattern (sourceId null) or to edit the
    * pattern of a marked source. marks (M11a, D72, Fit from here): [ [ x, y,
    * ring ] ] of a pattern as drawn, with drawn { R, epsilon } its disc.
    */
   begin( sourceId, marks, drawn )
   {
      const d = this.dialog;
      const r = d.session.result;
      if ( r === null || r.located === null || r.located === undefined )
         return false;
      this.mode = "manual";
      this.sourceId = (sourceId !== undefined) ? sourceId : null;
      this.pool = MLRMarkingPool( r );
      this.context = MLRMarkingContext( d.session );
      this.m_Reset();
      this.draftNote = "";
      this.m_OpticFromDialog();
      this.m_FillProfiles();
      const src = (this.sourceId !== null) ? r.sources.find( q => q.id === this.sourceId ) : undefined;
      const L = (src !== undefined && src.lattices.length > 0) ? src.lattices[0] : null;
      const fallback = { optic: this.optic, vanes: this.vanes, R: (L !== null) ? L.discRadius : 0,
                         hole: (L !== null && L.epsilon > 0) ? L.epsilon : this.hole0 };
      const entry = (this.sourceId !== null) ? MLRMarkingEntryOf( d.adjust, r, this.sourceId ) : null;
      let state = null;
      if ( Array.isArray( marks ) && marks.length > 0 )
      {
         // M11a (D72): Fit from here: circles at the pattern's discs as drawn
         const fitted = (drawn !== undefined && drawn !== null) ? { R: drawn.R, epsilon: drawn.epsilon } : null;
         state = MLRManualFromEntry( { marks: marks.slice( 0, MLR_MANUAL_MAX ),
                                       star: (src !== undefined) ? [ src.x, src.y ] : null, starBy: "click", rules: 2 },
                                     fitted, fallback );
      }
      else if ( entry !== null )
         state = MLRManualFromEntry( entry, (L !== null) ? { R: L.discRadius, epsilon: L.epsilon } : null, fallback );
      else
      {
         // M11h (D148): what was drawn when the mode was cancelled
         const draft = this.drafts[this.draftKey()];
         if ( draft !== undefined && draft.result === r )
            state = JSON.parse( JSON.stringify( draft.state ) );
      }
      if ( state !== null )
         this.m_FromState( state );
      if ( this.star === null && src !== undefined )
         this.star = { x: src.x, y: src.y, by: "source", click: { x: src.x, y: src.y } };
      this.active = true;
      this.bar.show();
      this.update();
      d.markingChanged( true );
      this.logStart( { optic: this.optic, profile: this.profileId, vanes: this.vanes, editing: this.sourceId,
                       from: (state !== null) ? ((entry !== null) ? "entry" : "draft") : "new" } );
      return true;
   }

   /*
    * M11a (D73): the one-click state of [Add star]: the pool's crosses; a
    * click within MLR_MARKING_STAR_PX screen px of a cross takes that star,
    * a click elsewhere the star measured there (the dialog's addStar()).
    * Escape and Cancel leave it.
    */
   beginAddStar()
   {
      const d = this.dialog;
      const r = d.session.result;
      if ( r === null || r.located === null || r.located === undefined )
         return false;
      this.mode = "star";
      this.sourceId = null;
      this.pool = MLRMarkingPool( r );
      this.context = MLRMarkingContext( d.session );
      this.m_Reset();
      this.active = true;
      this.bar.show();
      this.update();
      d.markingChanged( true );
      return true;
   }

   /*
    * The mode off: what is on screen is let go (cancel() keeps it as a
    * draft first).
    */
   stop()
   {
      if ( !this.active )
         return;
      this.active = false;
      const mode = this.mode;
      this.m_Reset();
      this.mode = mode;
      this.fitButton.defaultButton = false;
      this.bar.hide();
      this.dialog.markingChanged( false );
   }

   /*
    * M11h (D148): the draft's key: the marked source being edited, or "new".
    */
   draftKey()
   {
      return (this.sourceId !== null) ? this.sourceId : "new";
   }

   /*
    * What was drawn, as MLRManualFromEntry() gives it, plus the profile.
    */
   m_State()
   {
      const Copy = q => ( { x: q.x, y: q.y, R: q.R, hole: q.hole } );
      return {
         star: (this.star !== null) ? { x: this.star.x, y: this.star.y } : null,
         starBy: (this.star !== null && this.star.by === "placed") ? "placed" : "click",
         starHow: (this.star !== null) ? this.star.by : null,
         reflections: this.reflections.map( ( q, i ) => Object.assign( Copy( q ), {
            ring: (q.ringBy === "user") ? q.ring : ((this.marksNow[i] !== undefined) ? this.marksNow[i].ring : 0),
            ringBy: q.ringBy } ) ),
         ghost: (this.ghost !== null) ? Copy( this.ghost ) : null,
         optic: this.optic,
         vanes: this.vanes,
         middle: (this.middle !== null) ? { x: this.middle.x, y: this.middle.y } : null,
         profileId: this.profileId
      };
   }

   /*
    * The drawing from a state (MLRManualFromEntry() or m_State()).
    */
   m_FromState( st )
   {
      if ( st.optic === "refractor" || st.optic === "reflector" )
      {
         this.optic = st.optic;
         this.opticAsked = false;
      }
      if ( st.vanes === true || st.vanes === false )
         this.vanes = st.vanes;
      if ( typeof st.profileId === "string" )
      {
         const k = this.profileIds.indexOf( st.profileId );
         if ( k >= 0 )
            this.m_ProfileValues( k );
      }
      if ( st.star !== null && st.star !== undefined )
      {
         const by = (typeof st.starHow === "string") ? st.starHow : ((st.starBy === "placed") ? "placed" : "source");
         this.star = { x: st.star.x, y: st.star.y, by, click: { x: st.star.x, y: st.star.y } };
      }
      const Circle = ( q, ring, ringBy ) => ( { x: q.x, y: q.y, R: q.R, hole: (this.optic === "refractor") ? 0 : q.hole,
                                               ring, ringBy, startR: q.R, presses: { size: 0, hole: 0, move: 0 }, how: "edit",
                                               changed: false } );
      this.reflections = (st.reflections || []).slice( 0, MLR_MANUAL_MAX ).map( q =>
         Circle( q, (q.ringBy === "user") ? q.ring : 0, (q.ringBy === "user") ? "user" : "auto" ) );
      this.ghost = (st.ghost !== null && st.ghost !== undefined) ? Circle( st.ghost, 0, "auto" ) : null;
      this.middle = (st.middle !== null && st.middle !== undefined) ? { x: st.middle.x, y: st.middle.y } : null;
   }

   /*
    * The optic from the dialog's Telescope line (design 7.35): Refractor or
    * Reflector as typed; Auto reads as Reflector when the run's obstruction
    * is known and above 0, else as Refractor with the banner asking to
    * choose. The vanes as the plan's rule says (a profile's), else ticked
    * for a reflector.
    */
   m_OpticFromDialog()
   {
      const d = this.dialog;
      const c = this.context;
      let kind = "auto";
      if ( d.scopeCombo !== undefined && typeof MLR_DIALOG_SCOPES !== "undefined" )
         kind = MLR_DIALOG_SCOPES[d.scopeCombo.currentItem].kind;
      // D288: a telescope profile chosen in the Telescope line
      const chosen = (typeof d.chosenTrain === "function") ? d.chosenTrain() : null;
      if ( kind === "profile" && chosen !== null )
      {
         // (D384: one typed over the profile's wins)
         const typed = d.session.options.plan.obstruction;
         this.optic = (chosen.obstruction > 0) ? "reflector" : "refractor";
         this.hole0 = (chosen.obstruction > 0) ? ((typed > 0) ? typed : chosen.obstruction) : 0;
      }
      else if ( kind === "refractor" )
      {
         this.optic = "refractor";
         this.hole0 = 0;
      }
      else if ( kind === "reflector" )
      {
         this.optic = "reflector";
         this.hole0 = d.obstructionEdit.value/100;
      }
      else if ( c.obstruction > 0 && !c.obstructionUnknown )
      {
         this.optic = "reflector";
         this.hole0 = c.obstruction;
      }
      else
      {
         this.optic = "refractor";
         this.hole0 = 0;
         this.opticAsked = true;
      }
      const plan = d.session.plan;
      const rule = (plan !== null && plan !== undefined) ? plan.vanesRule : undefined;
      this.vanes = (kind === "profile" && chosen !== null && (chosen.vanes === true || chosen.vanes === false)) ? chosen.vanes :
                   ((rule !== undefined && rule !== null && rule.from === "profile") ? rule.answer === true : this.optic === "reflector");
   }

   /*
    * The Profile box: "(none)" and the optical trains of the store, the
    * run's train chosen.
    */
   m_FillProfiles()
   {
      let trains = [];
      try
      {
         trains = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains;
      }
      catch ( x )
      {
         trains = [];
      }
      this.profiles = trains;
      this.profileIds = trains.map( t => t.id );
      this.updating = true;
      try
      {
         this.profileCombo.clear();
         this.profileCombo.addItem( "(none)" );
         for ( const t of trains )
            this.profileCombo.addItem( t.name );
         this.profileCombo.currentItem = 0;
      }
      finally
      {
         this.updating = false;
      }
      const plan = this.dialog.session.plan;
      const chosen = (typeof this.dialog.chosenTrain === "function") ? this.dialog.chosenTrain() : null;
      const id = (chosen !== null) ? chosen.id :
                 ((plan !== null && plan !== undefined && plan.train !== null && plan.train !== undefined) ? plan.train.id : null);
      this.profileId = (id !== null && this.profileIds.indexOf( id ) >= 0) ? id : null;
      if ( this.profileId !== null )
      {
         const t = this.profiles[this.profileIds.indexOf( id )];
         if ( t.apertureMm > 0 && t.focalLengthMm > 0 && !(this.context.focalRatio > 0) )
            this.focalProfile = t.focalLengthMm/t.apertureMm;
      }
   }

   // -------------------------------------------------------------------------
   // The bar's choices
   // -------------------------------------------------------------------------

   setOptic( optic )
   {
      if ( optic !== "refractor" && optic !== "reflector" )
         return;
      this.optic = optic;
      this.opticAsked = false;
      const ratio = (this.hole0 > 0) ? this.hole0 : MLR_MANUAL_HOLE_DEFAULT;
      for ( const q of this.reflections.concat( (this.ghost !== null) ? [ this.ghost ] : [] ) )
         q.hole = (optic === "refractor") ? 0 : ((q.hole > 0) ? q.hole : ratio*q.R);
      if ( !this.vanesByHand )
         this.vanes = optic === "reflector";
      this.update();
   }

   /*
    * A profile chosen (index 0: none): the optic, the hole's start, the
    * vanes, and the focal ratio when the image has none.
    */
   setProfile( index )
   {
      if ( index <= 0 || index > this.profiles.length )
      {
         this.profileId = null;
         this.focalProfile = 0;
         this.update();
         return;
      }
      this.m_ProfileValues( index - 1 );
      const t = this.profiles[index - 1];
      this.setOptic( (t.obstruction > 0) ? "reflector" : "refractor" );
      if ( t.vanes === true || t.vanes === false )
      {
         this.vanes = t.vanes;
         this.update();
      }
   }

   m_ProfileValues( k )
   {
      const t = this.profiles[k];
      this.profileId = t.id;
      this.hole0 = (t.obstruction > 0) ? t.obstruction : 0;
      this.focalProfile = (t.apertureMm > 0 && t.focalLengthMm > 0 && !(this.context.focalRatio > 0)) ?
                          t.focalLengthMm/t.apertureMm : 0;
   }

   setVanes( on, byHand )
   {
      this.vanes = on === true;
      if ( byHand === true )
         this.vanesByHand = true;
      this.update();
   }

   setRing( ring )
   {
      const q = this.m_SelectedReflection();
      if ( q === null )
         return;
      q.ring = Math.max( 0, Math.min( MLR_MANUAL_RING_MAX, ring ) );
      q.ringBy = (q.ring > 0) ? "user" : "auto";
      q.changed = true;
      this.update();
   }

   // -------------------------------------------------------------------------
   // The state, the rings and the outline
   // -------------------------------------------------------------------------

   /*
    * The state of design 7.35's table: "addStar" (Add star's one click),
    * "star", "armed", "editing", "full" or "ready".
    */
   state()
   {
      if ( this.mode === "star" )
         return "addStar";
      if ( this.star === null )
         return "star";
      if ( this.armed !== null || this.middleArmed )
         return "armed";
      if ( this.sel !== null && (this.sel.kind === "reflection" || this.sel.kind === "ghost") )
         return "editing";
      if ( this.reflections.length >= MLR_MANUAL_MAX )
         return "full";
      return "ready";
   }

   /*
    * True when something is selected (the arrow keys belong to it).
    */
   hasSelection()
   {
      return this.sel !== null;
   }

   m_SelectedReflection()
   {
      return (this.sel !== null && this.sel.kind === "reflection" && this.sel.index < this.reflections.length) ?
             this.reflections[this.sel.index] : null;
   }

   m_SelectedCircle()
   {
      if ( this.sel === null )
         return null;
      if ( this.sel.kind === "ghost" )
         return this.ghost;
      return this.m_SelectedReflection();
   }

   /*
    * The rings, the geometry and the context from what is drawn (the same
    * functions the fit runs: MLRPipelineManualRings(), MLRMarksGeometry()).
    */
   m_Compute()
   {
      this.rings = null;
      this.marksNow = [];
      this.ctx = null;
      this.geometry = null;
      if ( this.star === null || this.reflections.length === 0 )
         return;
      const entry = MLRManualEntry( Object.assign( this.m_State(), { reflections: this.reflections.map( q => ( {
         x: q.x, y: q.y, R: q.R, hole: q.hole, ring: (q.ringBy === "user") ? q.ring : 0, ringBy: q.ringBy } ) ) } ) );
      const marks = this.reflections.map( q => ( { x: q.x, y: q.y, ring: (q.ringBy === "user") ? q.ring : 0 } ) );
      const ctx = this.geometryContext();
      const focal = (this.context.focalRatio > 0) ? this.context.focalRatio : this.focalProfile;
      if ( focal > 0 )
         ctx.focalRatio = focal;
      try
      {
         this.rings = MLRPipelineManualRings( entry, marks, ctx, { focalRatio: focal } );
         this.geometry = MLRMarksGeometry( marks, ctx );
      }
      catch ( x )
      {
         this.rings = null;
         this.geometry = null;
      }
      this.marksNow = marks;
      this.ctx = ctx;
   }

   /*
    * The context of MLRMarksGeometry(): rules 2, the star, the middle the
    * user placed, and the ghost: the drawn one (D243), else the star's as
    * the detection measured it.
    */
   geometryContext()
   {
      const ctx = Object.assign( {}, this.context, { star: (this.star !== null) ? { x: this.star.x, y: this.star.y } : null,
                                                     middle: this.middle, rules: 2 } );
      if ( this.ghost !== null )
         ctx.ghost = { cx: this.ghost.x, cy: this.ghost.y, R0: this.ghost.R };
      else
      {
         const k = (this.star !== null) ? this.pool.findIndex( p => Math.hypot( p.x - this.star.x, p.y - this.star.y ) < 1 ) : -1;
         ctx.ghost = (k >= 0) ? MLRMarkingGhost( this.dialog.session.result, this.pool, k ) : null;
      }
      return ctx;
   }

   /*
    * The mean drawn size and hole ratio of the reflections (never the
    * ghost's).
    */
   m_MeanSize()
   {
      let R = 0;
      let h = 0;
      for ( const q of this.reflections )
      {
         R += q.R;
         h += (q.R > 0) ? q.hole/q.R : 0;
      }
      const n = this.reflections.length;
      return (n > 0) ? { R: R/n, hole: h/n } : { R: 0, hole: 0 };
   }

   /*
    * The outline of the pattern the drawing implies (MLRMarksOutline() at
    * the drawn size and hole), dashed while a ring is not sure:
    * { outline, provisional, geometry } or null.
    */
   outline()
   {
      if ( !this.active || this.mode === "star" || this.geometry === null || !(this.geometry.K > 0) )
         return null;
      const m = this.m_MeanSize();
      const unsure = this.rings !== null && this.rings.rings !== null && this.rings.rings.unsure === true;
      const ctx = Object.assign( {}, this.ctx, { star: (this.star !== null) ? { x: this.star.x, y: this.star.y } : null,
                                                 outlineDisc: m.R, outlineHole: (this.optic === "reflector") ? m.hole : 0,
                                                 outlineDashed: unsure } );
      let o = null;
      try
      {
         o = MLRMarksOutline( this.geometry, ctx );
      }
      catch ( x )
      {
         o = null;
      }
      return (o !== null) ? { outline: o, provisional: unsure, geometry: this.geometry } : null;
   }

   /*
    * The ring of reflection i as the bar shows it: "ring 2", "ring 2?"
    * (automatic and not sure), or "" (no ring: a problem).
    */
   ringText( i )
   {
      const q = this.reflections[i];
      const m = this.marksNow[i];
      const ring = (q.ringBy === "user") ? q.ring : ((m !== undefined) ? m.ring : 0);
      if ( !(ring > 0) )
         return "";
      const unsure = q.ringBy !== "user" && this.rings !== null && this.rings.rings !== null && this.rings.rings.unsure === true;
      return "ring " + ring + (unsure ? "?" : "");
   }

   /*
    * The problems of the drawing: { offAxis: [ i ], onStar: [ i ] } (the
    * rings' "offAxis", a circle on the star itself) and whether Fit can run.
    */
   problems()
   {
      const out = { offAxis: [], onStar: [], canFit: false };
      if ( this.star === null || this.reflections.length === 0 )
         return out;
      this.reflections.forEach( ( q, i ) =>
      {
         if ( Math.hypot( q.x - this.star.x, q.y - this.star.y ) < 0.5*q.R )
            out.onStar.push( i );
      } );
      if ( this.rings !== null && this.rings.rings !== null )
         this.rings.rings.problems.forEach( ( p, i ) =>
         {
            if ( p !== null && out.onStar.indexOf( i ) < 0 )
               out.offAxis.push( i );
         } );
      if ( this.geometry !== null )
         this.geometry.labels.forEach( ( l, i ) =>
         {
            if ( l !== undefined && l.problem !== null && out.offAxis.indexOf( i ) < 0 && out.onStar.indexOf( i ) < 0 )
               out.offAxis.push( i );
         } );
      out.canFit = this.geometry !== null && this.geometry.canFit === true && out.offAxis.length === 0 && out.onStar.length === 0;
      return out;
   }

   /*
    * The rings, the geometry, the prompt and the buttons, after any change.
    */
   update()
   {
      if ( !this.active )
         return;
      const star = this.mode === "star";
      for ( const c of [ this.opticLabel, this.opticCombo, this.profileLabel, this.profileCombo, this.vanesCheck, this.ringLabel,
                         this.ringCombo, this.addButton, this.ghostButton, this.removeGhostButton, this.doneButton, this.middleButton,
                         this.undoButton,
                         this.clearButton, this.fitButton ] )
         c.visible = !star;
      this.stopButton.text = star ? "Cancel" : "Cancel manual lattice";
      this.stopButton.toolTip = MLRTip( star ? "Leave without adding a star. The Escape key does the same." : MLR_MARKING_STOP_TIP );
      this.fitButton.defaultButton = !star;
      if ( star )
      {
         this.prompt.text = MLR_MARKING_ADD_STAR_PROMPT;
         this.dialog.preview.update();
         return;
      }
      this.m_Compute();
      const st = this.state();
      const pr = this.problems();
      const busy = this.dialog.busy === true;
      const n = this.reflections.length;
      const editing = st === "editing";
      const armed = st === "armed";
      this.addButton.enabled = !busy && this.star !== null && !armed && !editing && n < MLR_MANUAL_MAX;
      // D301: with a ghost drawn, also while a circle is selected, and once
      // more to keep the old one
      const drawn = this.ghost !== null;
      this.ghostButton.text = drawn ? "Redraw Ghost" : "Add Ghost";
      this.ghostButton.toolTip = MLRTip( drawn ? MLR_MARKING_GHOST_AGAIN_TIP : MLR_MARKING_GHOST_TIP );
      this.ghostButton.enabled = !busy && this.star !== null && (drawn ? (!armed || this.armed === "ghost") : (!armed && !editing));
      this.removeGhostButton.enabled = !busy && drawn && !armed;
      this.doneButton.enabled = editing;
      this.middleButton.enabled = !busy && this.star !== null && !editing && (this.armed === null) && n > 0;
      this.middleButton.text = this.middleArmed ? "Click the middle" : "Set the middle";
      this.undoButton.enabled = !armed && (n > 0 || this.ghost !== null);
      this.clearButton.enabled = !armed && (n > 0 || this.ghost !== null || this.middle !== null);
      this.fitButton.enabled = !busy && !armed && !editing && pr.canFit;
      this.fitButton.toolTip = MLRTip( pr.canFit ? MLR_MARKING_FIT_TIP :
                               "Not yet: " + ((this.star === null) ? "click the star first." :
                                              ((n === 0) ? "draw at least one reflection." :
                                               (editing ? "press Done first." : "a circle does not line up with the star."))) );
      this.updating = true;
      try
      {
         this.opticCombo.currentItem = (this.optic === "refractor") ? 0 : 1;
         this.opticCombo.enabled = !armed;
         this.profileCombo.enabled = !armed;
         const k = (this.profileId !== null) ? this.profileIds.indexOf( this.profileId ) : -1;
         this.profileCombo.currentItem = (k >= 0) ? k + 1 : 0;
         this.vanesCheck.checked = this.vanes;
         this.vanesCheck.enabled = !armed && (this.optic === "reflector" || this.vanesByHand);
         const q = this.m_SelectedReflection();
         this.ringCombo.enabled = q !== null;
         this.ringLabel.enabled = q !== null;
         this.ringCombo.currentItem = (q !== null && q.ringBy === "user") ? q.ring : 0;
      }
      finally
      {
         this.updating = false;
      }
      this.prompt.text = this.statusText();
      this.dialog.preview.update();
   }

   /*
    * The bar's line: the selected circle's ring and sizes, else the star and
    * the circles drawn.
    */
   statusText()
   {
      const n = this.reflections.length;
      const HoleText = q => (this.optic === "reflector" && q.R > 0) ? ", hole " + Math.round( 100*q.hole/q.R ) + " %" : "";
      if ( this.sel !== null && this.sel.kind === "reflection" && this.sel.index < n )
      {
         const i = this.sel.index;
         const q = this.reflections[i];
         const ring = this.ringText( i );
         return "Reflection " + (i + 1) + " of " + MLR_MANUAL_MAX + ": " + ((ring.length > 0) ? ring + ", " : "") +
                "radius " + Math.round( q.R ) + " px" + HoleText( q ) + ".";
      }
      if ( this.sel !== null && this.sel.kind === "ghost" && this.ghost !== null )
         return "Ghost: radius " + Math.round( this.ghost.R ) + " px" + HoleText( this.ghost ) + ".";
      if ( this.star === null )
         return "No star yet.";
      const how = { measured: "measured", cross: "as found", source: "as found", placed: "placed by hand" }[this.star.by] || "";
      let t = "Star at (" + this.star.x.toFixed( 1 ) + ", " + this.star.y.toFixed( 1 ) + "), " + how + ". ";
      t += n + " reflection" + ((n === 1) ? "" : "s");
      if ( n > 0 )
         t += ": " + this.reflections.map( ( q, i ) => this.ringText( i ) || "no ring" ).join( ", " );
      t += (this.ghost !== null) ? "; a ghost." : ".";
      return t;
   }

   /*
    * The banner the preview draws in its top left corner (design 7.35's
    * table), with the lines that apply.
    */
   bannerText()
   {
      if ( !this.active )
         return null;
      const st = this.state();
      if ( st === "addStar" )
         return "Add star: click the star whose reflections were not found";
      const reflector = this.optic === "reflector";
      const n = this.reflections.length;
      let t;
      switch ( st )
      {
      case "star":
         t = "Manual lattice: choose Refractor or Reflector below, then click the star that causes the reflections.";
         break;
      case "armed":
         t = this.middleArmed ? "Set the middle: click where the middle of the pattern is." :
             ((this.armed === "ghost") ? "Click the middle of the round ghost around the star." +
                                         ((this.ghost !== null) ? " The new circle takes the old one's place; Escape keeps the old one." : "") :
                                         "Click the middle of a reflection.");
         break;
      case "editing":
         t = "Drag or arrow keys to move. + and − change its size" + (reflector ? ", Shift with + and − the hole" : "") +
             ". Press Done when the circle sits on the reflection.";
         break;
      case "full":
         t = n + " reflections. Press Fit Manual Lattice (Enter).";
         break;
      default:
         t = (n === 0) ? "Star set. Press Add Reflection, then click the middle of one round reflection." :
             n + " reflection" + ((n === 1) ? "" : "s") + ((this.ghost === null) ?
             ". Add another, add the ghost around the star if you see one, or press Fit Manual Lattice (Enter)." :
             " and a ghost. Add another, click a circle to change it, or press Fit Manual Lattice (Enter).");
      }
      const lines = [ t ];
      if ( this.star !== null && this.star.by === "placed" && (st === "ready" || st === "star") )
         lines.push( "No star could be measured there: the x stays where you clicked; arrow keys move it." );
      if ( st !== "star" && st !== "armed" )
      {
         const pr = this.problems();
         if ( pr.onStar.length > 0 )
            lines.push( "A circle on the star itself is the ghost: remove it and use Add Ghost." );
         else if ( pr.offAxis.length > 0 )
            lines.push( "These reflections do not line up with the star along the sensor's rows, columns or diagonals: move " +
                        "one, or click the star again." );
         const r = (this.rings !== null) ? this.rings.rings : null;
         if ( r !== null && r.unsure === true && this.reflections.some( q => q.ringBy !== "user" ) )
            lines.push( "Not sure of the ring: add a reflection farther out, or set Ring." );
         const N = (this.context.focalRatio > 0) ? this.context.focalRatio : this.focalProfile;
         if ( r !== null && N > 0 && r.sizeRatio === r.sizeRatio && Math.abs( r.sizeRatio - 1 ) > MLR_MANUAL_SIZE_NOTE )
            lines.push( "The reflections you drew are " + Math.round( 100*Math.abs( r.sizeRatio - 1 ) ) + " % " +
                        ((r.sizeRatio > 1) ? "larger" : "smaller") + " than f/" + N.toFixed( 2 ) + " gives: check the size, or " +
                        "the focal ratio." );
         const g = this.geometry;
         if ( g !== null && g.centre !== null && g.centre !== undefined && g.K > 0 )
         {
            if ( g.centre.from === "ghost" )
               lines.push( (this.ghost !== null) ? "The middle of the pattern is taken from the ghost you drew." :
                           "The middle of the pattern is taken from the round ghost about the star." );
            else if ( g.centre.from === "saved" )
               lines.push( "The middle of the pattern is taken from the pattern saved for this camera and telescope." );
            else if ( g.centre.from === "star" && n > 0 )
               lines.push( "The middle of the pattern is taken to be the star. If the outline sits off the reflections, press " +
                           "Set the middle, or Add Ghost if a round ghost sits about the star." );
         }
      }
      return lines.join( "\n" );
   }

   // -------------------------------------------------------------------------
   // Editing
   // -------------------------------------------------------------------------

   /*
    * Add Reflection / Add Ghost: the next click places the circle (pressed
    * again, the button disarms). D301: with a ghost drawn the click replaces
    * it; until then it stays.
    */
   arm( kind )
   {
      if ( !this.active || this.mode === "star" || this.star === null )
         return;
      if ( kind === "reflection" && this.reflections.length >= MLR_MANUAL_MAX )
         return;
      this.done( true );
      this.armed = (this.armed === kind) ? null : kind;
      this.middleArmed = false;
      this.update();
   }

   /*
    * The starting circle of a reflection or the ghost at a click (D233,
    * D241).
    */
   startCircle( kind, x, y )
   {
      const c = this.context;
      const focal = (c.focalRatio > 0) ? c.focalRatio : this.focalProfile;
      return MLRManualStartSize( kind, { click: { x, y }, star: (this.star !== null) ? { x: this.star.x, y: this.star.y } : null,
                                         reflections: this.reflections.map( q => ( { R: q.R, hole: q.hole } ) ),
                                         optic: this.optic, hole: this.hole0, s: c.s, sRange: c.sRange, pitchUm: c.pitchUm,
                                         focalRatio: focal, width: c.width, height: c.height } );
   }

   /*
    * A circle placed where the user clicked (armed), selected.
    */
   place( x, y )
   {
      const kind = this.armed;
      if ( kind === null )
         return;
      const s = this.startCircle( kind, x, y );
      const q = { x, y, R: s.R, hole: s.hole, ring: 0, ringBy: "auto", startR: s.R, presses: { size: 0, hole: 0, move: 0 },
                  how: "add", changed: true };
      this.armed = null;
      this.lastPlaced = kind;
      if ( kind === "ghost" )
      {
         // D301: drawn again
         if ( this.ghost !== null )
            this.m_LogCircle( "ghost", -1, this.ghost, "remove" );
         this.ghost = q;
         this.sel = { kind: "ghost" };
      }
      else
      {
         this.reflections.push( q );
         this.sel = { kind: "reflection", index: this.reflections.length - 1 };
      }
      this.keyMoves = null;
      this.update();
   }

   /*
    * Done (and a selection let go): the circle's record in the run log when
    * it changed. quiet: no update.
    */
   done( quiet )
   {
      const sel = this.sel;
      if ( sel === null )
         return;
      this.sel = null;
      this.keyMoves = null;
      if ( sel.kind === "reflection" && sel.index < this.reflections.length )
         this.m_LogCircle( "reflection", sel.index, this.reflections[sel.index], null );
      else if ( sel.kind === "ghost" && this.ghost !== null )
         this.m_LogCircle( "ghost", -1, this.ghost, null );
      if ( quiet !== true )
         this.update();
   }

   /*
    * The run log's record of a circle that changed (D239): how "add",
    * "edit" or "remove".
    */
   m_LogCircle( kind, index, q, how )
   {
      if ( how === null && q.changed !== true )
         return;
      const info = { index, how: (how !== null) ? how : q.how, at: [ Math.round( 10*q.x )/10, Math.round( 10*q.y )/10 ],
                     R: Math.round( 10*q.R )/10, hole: Math.round( 10*q.hole )/10, presses: Object.assign( {}, q.presses ),
                     startR: Math.round( 10*q.startR )/10 };
      if ( kind === "reflection" )
      {
         const r = (this.rings !== null) ? this.rings.rings : null;
         Object.assign( info, { ring: (q.ringBy === "user") ? q.ring : ((this.marksNow[index] !== undefined) ? this.marksNow[index].ring : 0),
                                ringBy: q.ringBy, unsure: r !== null && r.unsure === true } );
         this.logReflection( info );
      }
      else
      {
         delete info.index;
         this.logGhost( info );
      }
      q.changed = false;
      q.how = "edit";
      q.presses = { size: 0, hole: 0, move: 0 };
   }

   /*
    * M11h (D143, D148): Set the middle arms one click (pressed again, it
    * disarms); setMiddle() places it (null: the tool chooses again).
    */
   armMiddle()
   {
      if ( !this.active || this.mode === "star" )
         return;
      this.done( true );
      this.middleArmed = !this.middleArmed;
      this.armed = null;
      this.update();
   }

   setMiddle( xy )
   {
      this.middle = (xy !== null && xy !== undefined) ? { x: xy.x, y: xy.y } : null;
      this.middleArmed = false;
      this.sel = (this.middle !== null) ? { kind: "middle" } : null;
      this.update();
   }

   /*
    * The star from a click (D230): a cross of the pool within
    * MLR_MARKING_STAR_PX screen px as it is, else the dialog's measurement
    * (MLRSession.measureStar()); with none, the click itself ("placed").
    */
   setStar( x, y, crossIndex )
   {
      let s;
      if ( crossIndex >= 0 && crossIndex < this.pool.length )
      {
         const p = this.pool[crossIndex];
         s = { x: p.x, y: p.y, by: (p.id !== null && p.id !== undefined) ? "source" : "cross" };
      }
      else
      {
         let m = null;
         try
         {
            m = this.dialog.measureStar( x, y );
         }
         catch ( e )
         {
            m = null;
         }
         s = (m !== null && m !== undefined) ? { x: m.x, y: m.y, by: m.by } : { x, y, by: "placed" };
      }
      this.star = { x: s.x, y: s.y, by: s.by, click: { x, y } };
      this.sel = { kind: "star" };
      this.keyMoves = null;
      this.logStar( { click: [ Math.round( 10*x )/10, Math.round( 10*y )/10 ],
                      refined: [ Math.round( 100*s.x )/100, Math.round( 100*s.y )/100 ], by: s.by,
                      moved: Math.round( 100*Math.hypot( s.x - x, s.y - y ) )/100 } );
      this.update();
   }

   undoLast()
   {
      // the circle placed last: the ghost when it came after the reflections
      const n = this.reflections.length;
      if ( n === 0 && this.ghost === null )
         return;
      this.sel = null;
      this.keyMoves = null;
      if ( this.ghost !== null && (n === 0 || this.lastPlaced === "ghost") )
      {
         this.m_LogCircle( "ghost", -1, this.ghost, "remove" );
         this.ghost = null;
         this.lastPlaced = "reflection";
      }
      else
      {
         this.m_LogCircle( "reflection", n - 1, this.reflections[n - 1], "remove" );
         this.reflections.pop();
      }
      this.update();
   }

   /*
    * D301: Remove Ghost: the drawn ghost taken away, whatever is selected (a
    * selected reflection is finished first).
    */
   removeGhost()
   {
      if ( !this.active || this.mode === "star" || this.ghost === null )
         return;
      this.armed = null;
      this.done( true );
      this.sel = { kind: "ghost" };
      this.removeSelected();
   }

   removeSelected()
   {
      const sel = this.sel;
      if ( sel === null )
         return;
      this.sel = null;
      this.keyMoves = null;
      if ( sel.kind === "reflection" && sel.index < this.reflections.length )
      {
         this.m_LogCircle( "reflection", sel.index, this.reflections[sel.index], "remove" );
         this.reflections.splice( sel.index, 1 );
      }
      else if ( sel.kind === "ghost" && this.ghost !== null )
      {
         this.m_LogCircle( "ghost", -1, this.ghost, "remove" );
         this.ghost = null;
         this.lastPlaced = "reflection";
      }
      else if ( sel.kind === "middle" )
         this.middle = null;
      this.update();
   }

   clear()
   {
      this.reflections = [];
      this.ghost = null;
      this.sel = null;
      this.armed = null;
      this.keyMoves = null;
      // M11h (D148): Clear discards, the draft too
      this.middle = null;
      this.middleArmed = false;
      delete this.drafts[this.draftKey()];
      this.update();
   }

   /*
    * [Cancel manual lattice] and Escape (design 7.35, D148): what was drawn
    * is kept as a draft for this source while the dialog is open (never in
    * adjust or the icon); the status line says so. Add star's one-click
    * state just ends.
    */
   cancel()
   {
      if ( !this.active )
         return;
      if ( this.mode === "star" )
      {
         this.stop();
         return;
      }
      this.done( true );
      const key = this.draftKey();
      const n = this.reflections.length + ((this.ghost !== null) ? 1 : 0);
      const any = n > 0 || this.middle !== null || (this.star !== null && this.sourceId === null);
      if ( any )
         this.drafts[key] = { result: this.dialog.session.result, state: this.m_State() };
      else
         delete this.drafts[key];
      this.draftNote = (n > 0) ? n + " circle" + ((n === 1) ? "" : "s") + " kept: Manual lattice continues with them." :
                       (any ? "The star you clicked is kept: Manual lattice continues with it." : "");
      this.logCancel( { placed: n, star: this.star !== null, draft: any } );
      const note = this.draftNote;
      this.stop();
      if ( note.length > 0 )
         this.dialog.statusLabel.text = note;
   }

   /*
    * Fit Manual Lattice: the entry (rules 3) into MLRAdjust.marked and the
    * marked fit (the dialog runs it under the busy display with Cancel).
    * The mode ends when it succeeds; the Telescope line takes the optic.
    */
   fit()
   {
      this.lastFit = null;
      if ( !this.active || this.mode === "star" || this.dialog.busy )
         return false;
      this.done( true );
      this.m_Compute();
      if ( !this.problems().canFit )
      {
         this.update();
         return false;
      }
      const st = this.m_State();
      const entry = MLRManualEntry( st );
      const key = this.draftKey();
      const T = new ElapsedTime;
      const ok = this.dialog.fitMarked( entry, this.sourceId );
      this.lastFit = this.m_FitInfo( entry, ok, T.value );
      if ( ok )
      {
         delete this.drafts[key];
         const optic = this.optic;
         const hole = this.m_MeanSize().hole;
         this.stop();
         if ( typeof this.dialog.manualWriteBack === "function" )
            this.dialog.manualWriteBack( optic, hole );
      }
      return ok;
   }

   /*
    * The run log's manualFit record (D239): what was fitted from and the
    * marked report's line.
    */
   m_FitInfo( entry, ok, seconds )
   {
      const info = { reflections: entry.marks.length, ghost: Array.isArray( entry.ghost ), rings: entry.marks.map( m => m[2] ),
                     ringBy: entry.ringBy.slice(), optic: entry.optic, vanes: entry.vanes, seconds: Math.round( 100*seconds )/100,
                     cancelled: ok !== true };
      if ( ok !== true )
         return info;
      try
      {
         const r = this.dialog.session.result;
         let src = null;
         for ( const s of r.sources )
            if ( s.marked === true && s.lattices.length > 0 && s.lattices[0].markedReport !== undefined &&
                 s.lattices[0].markedReport.manual !== undefined )
               src = s;
         if ( src !== null )
         {
            const L = src.lattices[0];
            const rep = L.markedReport;
            const m = rep.manual;
            Object.assign( info, { source: src.id, focalFrom: m.focalFrom, ghostMatched: (m.ghost !== null && m.ghost !== undefined) ?
                                   m.ghost.matched === true : null, centreFrom: (rep.centreFrom !== undefined) ? rep.centreFrom : null,
                                   K: Math.round( 10*L.K )/10, disc: Math.round( 10*L.discRadius )/10,
                                   hole: (L.epsilon > 0) ? Math.round( 1000*L.epsilon )/1000 : 0,
                                   centre: [ Math.round( 10*L.patternCentre.x )/10, Math.round( 10*L.patternCentre.y )/10 ],
                                   sumZ: Math.round( 10*(L.sumZ || 0) )/10, kept: rep.kept, weak: rep.weak === true,
                                   ratio: (rep.ratio === rep.ratio) ? Math.round( 10*rep.ratio )/10 : null,
                                   moved: (rep.moved !== undefined && rep.moved.maxPx === rep.moved.maxPx) ?
                                          Math.round( 10*rep.moved.maxPx )/10 : null,
                                   vanes: (L.vanes !== null && L.vanes !== undefined && Array.isArray( L.vanes.anglesDeg )) ?
                                          L.vanes.anglesDeg.map( a => Math.round( 10*a )/10 ) : [],
                                   centreLine: MLRCentreStatusText( src, this.dialog.adjust ) } );
         }
      }
      catch ( x )
      {
      }
      return info;
   }

   // -------------------------------------------------------------------------
   // The run log (D239): records written through the dialog's m_Logged()
   // (MLRRunLogWrap() below); the methods themselves do nothing
   // -------------------------------------------------------------------------

   logStart( info )
   {
   }

   logStar( info )
   {
   }

   logReflection( info )
   {
   }

   logGhost( info )
   {
   }

   logCancel( info )
   {
   }

   // -------------------------------------------------------------------------
   // The preview's input (screen coordinates of the preview)
   // -------------------------------------------------------------------------

   /*
    * The circle under (sx, sy): inside its outer rim (at least
    * MLR_MARKING_MIN_HIT_PX from its centre); the nearest centre wins, a
    * reflection before the ghost. { kind, index } or null.
    */
   hitCircle( sx, sy )
   {
      const v = this.dialog.preview.view;
      let best = null;
      let bestD = Infinity;
      const Try = ( q, sel ) =>
      {
         const p = MLRDisplayImageToViewport( v, q.x, q.y );
         const d = Math.hypot( p.x - sx, p.y - sy );
         if ( d <= Math.max( q.R*v.scale, MLR_MARKING_MIN_HIT_PX ) && d < bestD )
         {
            best = sel;
            bestD = d;
         }
      };
      this.reflections.forEach( ( q, k ) => Try( q, { kind: "reflection", index: k } ) );
      if ( best === null && this.ghost !== null )
         Try( this.ghost, { kind: "ghost" } );
      return best;
   }

   /*
    * D301: true when (sx, sy) is inside the drawn ghost; onLine: on its
    * dotted line (within MLR_MARKING_CLICK_PX), which picks it also where a
    * reflection lies over it.
    */
   hitGhost( sx, sy, onLine )
   {
      if ( this.ghost === null )
         return false;
      const v = this.dialog.preview.view;
      const p = MLRDisplayImageToViewport( v, this.ghost.x, this.ghost.y );
      const d = Math.hypot( p.x - sx, p.y - sy );
      const r = Math.max( this.ghost.R*v.scale, MLR_MARKING_MIN_HIT_PX );
      return onLine ? Math.abs( d - r ) <= MLR_MARKING_CLICK_PX : d <= r;
   }

   hitStarX( sx, sy )
   {
      if ( this.star === null )
         return false;
      const p = MLRDisplayImageToViewport( this.dialog.preview.view, this.star.x, this.star.y );
      return Math.hypot( p.x - sx, p.y - sy ) <= MLR_MARKING_X_PX;
   }

   hitCross( sx, sy, reach )
   {
      const v = this.dialog.preview.view;
      let best = -1;
      let bestD = (reach > 0) ? reach : MLR_MARKING_STAR_PX;
      this.pool.forEach( ( s, k ) =>
      {
         const p = MLRDisplayImageToViewport( v, s.x, s.y );
         const d = Math.hypot( p.x - sx, p.y - sy );
         if ( d <= bestD )
         {
            best = k;
            bestD = d;
         }
      } );
      return best;
   }

   /*
    * M11h (D148): true when (sx, sy) is within MLR_MARKING_MIDDLE_PX screen
    * px of the middle drawn.
    */
   hitMiddle( sx, sy )
   {
      const c = this.middleShown();
      if ( c === null )
         return false;
      const p = MLRDisplayImageToViewport( this.dialog.preview.view, c.x, c.y );
      return Math.hypot( p.x - sx, p.y - sy ) <= MLR_MARKING_MIDDLE_PX;
   }

   /*
    * The middle drawn: the user's, else the geometry's centre ({ x, y,
    * user }), or null.
    */
   middleShown()
   {
      if ( this.middle !== null )
         return { x: this.middle.x, y: this.middle.y, user: true };
      if ( this.geometry !== null && this.geometry.centre !== null && this.geometry.centre !== undefined && this.geometry.K > 0 )
         return { x: this.geometry.centre.x, y: this.geometry.centre.y, user: false };
      return null;
   }

   /*
    * A left press: on the selected circle, the x when selected, or the
    * middle, it is taken (a drag moves it); anywhere else it is a click at
    * the release when it does not move (a press that moves pans). Returns
    * true when it took the press.
    */
   mousePress( sx, sy, image )
   {
      this.press = { x: sx, y: sy, moved: false, image, target: null, start: null };
      if ( this.mode === "star" )
      {
         this.press.cross = this.hitCross( sx, sy, MLR_MARKING_STAR_PX );
         return false;
      }
      if ( this.armed !== null || this.middleArmed || this.star === null )
         return false;
      const sel = this.sel;
      const c = this.m_SelectedCircle();
      if ( c !== null )
      {
         const hit = this.hitCircle( sx, sy );
         // D301: a selected ghost is dragged from anywhere in it, also under
         // a reflection
         if ( (sel.kind === "ghost") ? this.hitGhost( sx, sy, false ) : (hit !== null && hit.kind === sel.kind && hit.index === sel.index) )
         {
            this.press.target = sel;
            this.press.start = { x: c.x, y: c.y };
            return true;
         }
      }
      if ( sel !== null && sel.kind === "star" && this.hitStarX( sx, sy ) )
      {
         this.press.target = sel;
         this.press.start = { x: this.star.x, y: this.star.y };
         return true;
      }
      if ( this.hitMiddle( sx, sy ) && this.hitCircle( sx, sy ) === null )
      {
         const m = this.middleShown();
         this.press.target = { kind: "middle" };
         this.press.start = { x: m.x, y: m.y };
         return true;
      }
      return false;
   }

   mouseMove( sx, sy, image )
   {
      this.pointer = image;
      const p = this.press;
      if ( p === null )
      {
         if ( this.active && this.armed !== null )
            this.dialog.preview.update();
         return false;
      }
      if ( Math.hypot( sx - p.x, sy - p.y ) >= MLR_MARKING_CLICK_PX )
         p.moved = true;
      if ( p.target === null || !p.moved )
         return p.target !== null;
      const v = this.dialog.preview.view;
      const x = p.start.x + (sx - p.x)/v.scale;
      const y = p.start.y + (sy - p.y)/v.scale;
      if ( p.target.kind === "star" )
      {
         this.star.x = x;
         this.star.y = y;
      }
      else if ( p.target.kind === "middle" )
         this.middle = { x, y };
      else
      {
         const c = this.m_SelectedCircle();
         if ( c !== null )
         {
            c.x = x;
            c.y = y;
            c.changed = true;
         }
      }
      this.update();
      return true;
   }

   /*
    * The release: the end of a drag, or a click (no move): the star in
    * state star, a circle placed when armed, the middle when Set the middle
    * is armed, a circle or the x selected, a click near the x setting the
    * star again. Returns true when it took the release.
    */
   mouseRelease( sx, sy, image )
   {
      const p = this.press;
      this.press = null;
      if ( p === null )
         return false;
      if ( p.target !== null )
      {
         if ( p.moved )
         {
            const c = this.m_SelectedCircle();
            if ( c !== null && p.target.kind !== "star" && p.target.kind !== "middle" )
               ++c.presses.move;
            if ( p.target.kind === "middle" )
               this.sel = { kind: "middle" };
         }
         else if ( p.target.kind === "middle" )
            this.sel = { kind: "middle" };
         else if ( p.target.kind === "ghost" )
         {
            // D301: a click, not a drag, on a reflection over the ghost
            const over = this.hitCircle( sx, sy );
            if ( over !== null && over.kind === "reflection" )
            {
               this.done( true );
               this.sel = over;
            }
         }
         this.update();
         return true;
      }
      if ( p.moved )
         return false;
      // M11a (D73): the star clicked, then the added star's fit
      if ( this.mode === "star" )
      {
         const at = (p.cross >= 0) ? { x: this.pool[p.cross].x, y: this.pool[p.cross].y } : { x: image.x, y: image.y };
         this.stop();
         this.dialog.addStar( at.x, at.y );
         return true;
      }
      if ( this.star === null )
      {
         this.setStar( image.x, image.y, this.hitCross( sx, sy, MLR_MARKING_STAR_PX ) );
         return true;
      }
      if ( this.middleArmed )
      {
         this.setMiddle( { x: image.x, y: image.y } );
         return true;
      }
      if ( this.armed !== null )
      {
         this.place( image.x, image.y );
         return true;
      }
      const hit = this.hitGhost( sx, sy, true ) ? { kind: "ghost" } : this.hitCircle( sx, sy );
      if ( hit !== null )
      {
         if ( !(this.sel !== null && this.sel.kind === hit.kind && this.sel.index === hit.index) )
            this.done( true );
         this.sel = hit;
         this.update();
         return true;
      }
      if ( this.hitStarX( sx, sy ) )
      {
         this.done( true );
         this.sel = { kind: "star" };
         this.update();
         return true;
      }
      if ( this.hitMiddle( sx, sy ) )
      {
         this.done( true );
         this.sel = { kind: "middle" };
         this.update();
         return true;
      }
      // D230: a click near the x (within twice its arms, or on a cross)
      // sets the star again there
      const v = this.dialog.preview.view;
      const px = MLRDisplayImageToViewport( v, this.star.x, this.star.y );
      const cross = this.hitCross( sx, sy, MLR_MARKING_STAR_PX );
      if ( Math.hypot( px.x - sx, px.y - sy ) <= 3*MLR_MARKING_X_PX || (cross >= 0 && this.sel === null) )
      {
         this.done( true );
         this.setStar( image.x, image.y, cross );
         return true;
      }
      return false;
   }

   /*
    * A double-click: the view goes back to the whole image, as always.
    */
   doubleClick()
   {
   }

   /*
    * Keys (design 7.35, D232): arrows move the selected circle, the x or the
    * middle (1 image px, Shift 10, Ctrl 0.1); = and +, − and _ (main row
    * and keypad) the selected circle's size, with Shift its hole, ] and [
    * its hole, Ctrl by 1 px; 0 to 4 its ring; Enter Done, else Fit Manual
    * Lattice; Delete the selected circle; Backspace the one placed last;
    * Escape: a drag back, Set the middle or an Add disarmed, a selection
    * let go (Done), else Cancel manual lattice. Returns true when the key
    * was taken (the size keys with nothing selected are the preview's zoom).
    */
   keyPress( key, modifiers )
   {
      if ( this.mode === "star" )
      {
         if ( key !== Key_Escape )
            return false;
         this.cancel();
         return true;
      }
      const shift = (modifiers & KeyModifier_Shift) !== 0;
      const ctrl = (modifiers & KeyModifier_Control) !== 0;
      const c = this.m_SelectedCircle();
      const size = MLRMarkingSizeKey( key, modifiers );
      if ( size !== null )
      {
         if ( c === null )
            return false;
         const s = MLRManualStep( c, size.which, size.dir, ctrl, { width: this.context.width, height: this.context.height } );
         if ( s.R !== c.R || s.hole !== c.hole )
         {
            c.R = s.R;
            c.hole = s.hole;
            c.changed = true;
         }
         ++c.presses[size.which];
         this.update();
         return true;
      }
      const arrow = key === Key_Left || key === Key_Right || key === Key_Up || key === Key_Down;
      if ( arrow )
      {
         const target = (this.sel === null) ? null :
                        ((this.sel.kind === "star") ? this.star : ((this.sel.kind === "middle") ? this.middle : c));
         if ( target === null || target === undefined )
            return false;
         const step = MLRDisplayKeyStep( shift, ctrl );
         if ( this.keyMoves === null )
            this.keyMoves = { sel: this.sel, x: target.x, y: target.y };
         target.x = MLRDisplayKeyGrid( target.x + ((key === Key_Left) ? -step : ((key === Key_Right) ? step : 0)) );
         target.y = MLRDisplayKeyGrid( target.y + ((key === Key_Up) ? -step : ((key === Key_Down) ? step : 0)) );
         if ( c !== null && target === c )
         {
            c.changed = true;
            ++c.presses.move;
         }
         this.update();
         return true;
      }
      if ( key === Key_Return )
      {
         if ( c !== null )
            this.done();
         else
            this.fit();
         return true;
      }
      if ( key === Key_Delete )
      {
         if ( this.sel === null || this.sel.kind === "star" )
            return false;
         this.removeSelected();
         return true;
      }
      if ( key === Key_Backspace )
      {
         this.undoLast();
         return true;
      }
      if ( key === Key_Escape )
      {
         if ( this.press !== null && this.press.target !== null && this.press.moved )
         {
            const t = this.press.target;
            const target = (t.kind === "star") ? this.star : ((t.kind === "middle") ? this.middle : c);
            if ( target !== null && target !== undefined )
            {
               target.x = this.press.start.x;
               target.y = this.press.start.y;
            }
            this.press = null;
            this.update();
            return true;
         }
         if ( this.armed !== null || this.middleArmed )
         {
            this.armed = null;
            this.middleArmed = false;
            this.update();
            return true;
         }
         if ( this.sel !== null )
         {
            this.done();
            return true;
         }
         this.cancel();
         return true;
      }
      if ( key >= Key_Zero && key <= Key_Zero + MLR_MANUAL_RING_MAX && this.m_SelectedReflection() !== null )
      {
         this.setRing( key - Key_Zero );
         return true;
      }
      return false;
   }

   // -------------------------------------------------------------------------
   // Painting (called by the preview, over the image)
   // -------------------------------------------------------------------------

   paint( g, view )
   {
      if ( !this.active )
         return;
      g.antialiasing = true;
      // the outline of the whole pattern
      const o = this.outline();
      if ( o !== null )
      {
         const colour = MLR_PREVIEW_OUTLINE_COLOURS[1];
         for ( const rim of o.outline.rims )
         {
            if ( rim.marked )
               continue;
            g.pen = new Pen( colour, 1, (o.provisional || rim.dashed) ? PenStyle_Dash : PenStyle_Solid );
            for ( const pts of [ rim.points, rim.hole ] )
            {
               if ( pts === null || pts === undefined )
                  continue;
               for ( let k = 0; k + 3 < pts.length; k += 2 )
                  g.drawLine( (pts[k] - view.ox)*view.scale, (pts[k + 1] - view.oy)*view.scale,
                              (pts[k + 2] - view.ox)*view.scale, (pts[k + 3] - view.oy)*view.scale );
            }
         }
      }
      // the stars' crosses, grey, until the star is set (and in Add star)
      if ( this.star === null || this.mode === "star" )
         for ( const s of this.pool )
         {
            const p = MLRDisplayImageToViewport( view, s.x, s.y );
            g.pen = new Pen( 0xffa0a0a0, 1 );
            g.drawLine( p.x - MLR_MARKING_CROSS_PX, p.y, p.x + MLR_MARKING_CROSS_PX, p.y );
            g.drawLine( p.x, p.y - MLR_MARKING_CROSS_PX, p.x, p.y + MLR_MARKING_CROSS_PX );
         }
      // the star's x: solid when measured or found, dashed when placed
      if ( this.star !== null )
      {
         const p = MLRDisplayImageToViewport( view, this.star.x, this.star.y );
         const selected = this.sel !== null && this.sel.kind === "star";
         g.pen = new Pen( selected ? 0xffffff00 : 0xffffffff, 2, (this.star.by === "placed") ? PenStyle_Dash : PenStyle_Solid );
         g.drawLine( p.x - MLR_MARKING_X_PX, p.y - MLR_MARKING_X_PX, p.x + MLR_MARKING_X_PX, p.y + MLR_MARKING_X_PX );
         g.drawLine( p.x - MLR_MARKING_X_PX, p.y + MLR_MARKING_X_PX, p.x + MLR_MARKING_X_PX, p.y - MLR_MARKING_X_PX );
      }
      // M11h (D148): the middle, a small ring with a dot: dashed while the
      // tool chooses it, solid once the user placed it
      const mc = this.middleShown();
      if ( mc !== null )
      {
         const p = MLRDisplayImageToViewport( view, mc.x, mc.y );
         const selected = this.sel !== null && this.sel.kind === "middle";
         const colour = selected ? 0xffffff00 : 0xff7fd4ff;
         g.pen = new Pen( colour, selected ? 2 : 1, mc.user ? PenStyle_Solid : PenStyle_Dash );
         g.strokeCircle( p.x, p.y, MLR_MARKING_MIDDLE_PX );
         g.pen = new Pen( colour, 1 );
         g.fillCircle( p.x, p.y, 2, new Brush( colour ) );
      }
      // the circles: white, the selected one yellow, red when it does not
      // line up; the ghost dotted
      const pr = this.problems();
      const Circle = ( q, colour, width, style, label ) =>
      {
         const p = MLRDisplayImageToViewport( view, q.x, q.y );
         const r = Math.max( 2, q.R*view.scale );
         g.pen = new Pen( colour, width, style );
         g.strokeCircle( p.x, p.y, r );
         if ( q.hole > 0 )
            g.strokeCircle( p.x, p.y, Math.max( 1, q.hole*view.scale ) );
         g.pen = new Pen( colour, 1 );
         g.drawLine( p.x - 4, p.y, p.x + 4, p.y );
         g.drawLine( p.x, p.y - 4, p.x, p.y + 4 );
         g.drawText( p.x + 0.7071*r + 4, p.y - 0.7071*r - 4, label );
      };
      this.reflections.forEach( ( q, k ) =>
      {
         const selected = this.sel !== null && this.sel.kind === "reflection" && this.sel.index === k;
         const bad = pr.offAxis.indexOf( k ) >= 0 || pr.onStar.indexOf( k ) >= 0;
         const ring = this.ringText( k );
         Circle( q, bad ? 0xffff4040 : (selected ? 0xffffff00 : 0xffffffff), selected ? 2 : 1, PenStyle_Solid,
                 (k + 1) + ((ring.length > 0) ? " " + ring : "") );
      } );
      if ( this.ghost !== null )
      {
         const selected = this.sel !== null && this.sel.kind === "ghost";
         // D301: grey while the next click replaces it
         Circle( this.ghost, (this.armed === "ghost") ? 0xff909090 : (selected ? 0xffffff00 : 0xffffffff), selected ? 2 : 1, PenStyle_Dot,
                 (this.armed === "ghost") ? "old ghost" : "ghost" );
      }
      // armed: the circle a click would place, at the pointer, dashed
      if ( this.armed !== null && this.pointer !== null && this.pointer !== undefined && this.pointer.x === this.pointer.x )
      {
         const s = this.startCircle( this.armed, this.pointer.x, this.pointer.y );
         const p = MLRDisplayImageToViewport( view, this.pointer.x, this.pointer.y );
         g.pen = new Pen( 0xffc0c0c0, 1, PenStyle_Dash );
         g.strokeCircle( p.x, p.y, Math.max( 2, s.R*view.scale ) );
         if ( s.hole > 0 )
            g.strokeCircle( p.x, p.y, Math.max( 1, s.hole*view.scale ) );
      }
      g.antialiasing = false;
   }
};

/*
 * M11r (design 7.35, D232): the size keys: { which ("size" | "hole"), dir
 * (+1 | -1) } or null. = and + (main row, Shift with = types +, and the
 * keypad's + without Shift) and − and _ (and the keypad's −): the size;
 * with Shift, or ] and [, the hole. The keypad carries no modifier PJSR
 * reports, so its + and − are the size.
 */
function MLRMarkingSizeKey( key, modifiers )
{
   const shift = (modifiers & KeyModifier_Shift) !== 0;
   if ( key === Key_RightBracket )
      return { which: "hole", dir: 1 };
   if ( key === Key_LeftBracket )
      return { which: "hole", dir: -1 };
   if ( key === Key_Equal || key === Key_Plus )
      return { which: shift ? "hole" : "size", dir: 1 };
   if ( key === Key_Minus || key === Key_Underscore )
      return { which: shift ? "hole" : "size", dir: -1 };
   return null;
}

/*
 * M11q (design 7.34), M11r (D239): the manual lattice's records of the run
 * log, through the dialog's m_Logged(); fit() writes manualFit (the marked
 * fit inside it is part of that record).
 */
MLRRunLogWrap( MLRMarking.prototype, {
   logStart:      { name: "manualStart", always: true, info: ( m, a ) => a[0] },
   logStar:       { name: "manualStar", always: true, info: ( m, a ) => a[0] },
   logReflection: { name: "manualReflection", always: true, info: ( m, a ) => a[0] },
   logGhost:      { name: "manualGhost", always: true, info: ( m, a ) => a[0] },
   logCancel:     { name: "manualCancel", always: true, info: ( m, a ) => a[0] },
   fit:           { name: m => (m.active && m.mode === "manual") ? "manualFit" : null, always: true,
                    info: ( m, a, r ) => (m.lastFit !== null) ? m.lastFit : false }
}, m => m.dialog );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/*
 * The stars a pattern may belong to (design 7.21, "The star"): the result's
 * sources, then the bright stars the detection measured ("star", "spikes"
 * and "residue" candidates), without repeats within 8 px.
 */
function MLRMarkingPool( result )
{
   const pool = [];
   for ( const s of result.sources )
      pool.push( { x: s.x, y: s.y, id: s.id, kind: "source", estimated: s.estimated === true,
                   brightness: (s.lattices.length > 0) ? (s.lattices[0].sumZ || 0) : 0 } );
   const cands = (result.located !== null && result.located !== undefined) ? (result.located.candidates || []) : [];
   for ( const c of cands )
   {
      if ( [ "star", "spikes", "residue" ].indexOf( c.kind ) < 0 && c.kind !== undefined )
         continue;
      if ( !(c.x === c.x) || pool.some( p => Math.hypot( p.x - c.x, p.y - c.y ) <= MLR_FORCED_MATCH_PX ) )
         continue;
      pool.push( { x: c.x, y: c.y, id: null, kind: c.kind || "star", estimated: false, brightness: c.flux || 0 } );
   }
   return pool;
}

/*
 * The context of MLRMarksGeometry() from a detected session: the run's
 * filter, train and frame. M11h (design 7.29, D143): rules 2, with the
 * saved offsets of the plan (this filter's, else another filter's of the
 * camera and telescope); the middle and the ghost are added per update.
 */
function MLRMarkingContext( session )
{
   const located = session.result.located;
   const c = located.context;
   const fo = c.fitOptions || {};
   return {
      star: null,
      s: (c.s > 0) ? c.s : 0,
      pitchUm: c.pitchUm,
      sRange: fo.sRange || null,
      focalRatio: c.focalRatio,
      obstruction: c.obstruction,
      obstructionUnknown: c.obstructionUnknown,
      width: c.width,
      height: c.height,
      sensorCentre: c.sensorCentre,
      tiltBound: c.tiltBound,
      rules: 2,
      middle: null,
      ghost: null,
      patternOffset: (c.patternOffset !== undefined) ? c.patternOffset : null,
      patternOffsetAny: (c.patternOffsetAny !== undefined) ? c.patternOffsetAny : null,
      ghostBand: MLR_MARK_GHOST_BAND
   };
}

/*
 * M11h (design 7.29, D143): the centre ghost of the pool's star index as
 * the detection measured it: the source's edges, else the star candidate's
 * within 8 px (MLRLocateZeroOrder()); { cx, cy, R0 } or null. The dialog
 * measures nothing: a star the detection did not fit gets its ghost
 * measured by the marked fit.
 */
function MLRMarkingGhost( result, pool, index )
{
   if ( result === null || index < 0 || index >= pool.length )
      return null;
   const p = pool[index];
   let edges = null;
   if ( p.id !== null && p.id !== undefined )
   {
      const s = result.sources.find( q => q.id === p.id );
      if ( s !== undefined && s.ghost !== null && s.ghost !== undefined && Array.isArray( s.ghost.edges ) )
         edges = s.ghost.edges;
   }
   if ( edges === null )
   {
      const c = ((result.located || {}).candidates || []).find( q => Array.isArray( q.ghostEdges ) &&
                                                                     Math.hypot( q.x - p.x, q.y - p.y ) <= MLR_FORCED_MATCH_PX );
      if ( c !== undefined )
         edges = c.ghostEdges;
   }
   if ( edges === null )
      return null;
   const e = MLRLocateZeroOrder( edges, result.located.context.lengthScale );
   return (e !== null) ? { cx: e.cx, cy: e.cy, R0: e.R0 } : null;
}

/*
 * The marked entry of a source in an adjust, or null.
 */
function MLRMarkingEntryOf( adjust, result, sourceId )
{
   const s = result.sources.find( q => q.id === sourceId );
   if ( s === undefined || s.markedEntry === undefined )
      return null;
   const list = adjust.marked || [];
   return (s.markedEntry >= 0 && s.markedEntry < list.length) ? list[s.markedEntry] : null;
}

#endif   // __MLRMarking_js

// ----------------------------------------------------------------------------
// EOF MLRMarking.js - Released 2027-01-01
