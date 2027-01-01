// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRReflectionsPanel.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.41
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The dialog's Reflections fold, "Adjust Individual Reflections" (milestone M10c, design 7.20, D36 to D40):
 * per-reflection adjustments by hand. A list of every reflection that is
 * removed (each lattice disc, each removed centre ghost); the selected
 * one's Amount, Slope and Direction, a Shape fold with its warning, and its
 * position (Moved, the arrow keys, a drag of its centre handle). Selected by
 * a click on its row or on its disc in the preview. Every value lives in
 * MLRAdjust.reflections, so the preview, Apply and an icon all draw it.
 *
 * Analyse measures what each reflection leaves and proposes values
 * (MLRAnalyseReflections(), R18, the owner's ruling: positions, and
 * brightness only where a disc departs from its class) and sets them at
 * once, marked suggested, never over a hand value (the owner, 2026-12-01:
 * a shortcut to values to review and change); Suggested puts a row back to
 * them; Clear suggested removes them; Reset all also clears the analysis.
 * Rows turn stale (grey) when the controls change after Analyse. Hold:
 * automatic shows the correction without any of these values while held.
 *
 * M11f (design 7.27, D131): Floor, a reflection's own floor level, added to
 * the background floor's Floor level under it alone; greyed while the floor
 * is off; by hand only (Analyse never sets it, Suggested keeps it, Copy to
 * class leaves it out). The info box gives the level under the selected
 * reflection and the share of it that the floor leaves in.
 *
 * M11j (design 7.30, D162): Vane shadows, a reflection's own factor on its
 * vane shadows, on top of Vane shadows under Vanes; greyed when no vane
 * shadows are drawn for its pattern; Copy to class leaves it out; V in the
 * Set column. M11l (design 7.30, "Analyse and the vane amount"; D179):
 * Analyse measures each reflection's vane shadows and may suggest its value
 * like the others (marked suggested, a hand value kept); the info box says
 * what was measured, and the summary how many were measured and suggested.
 *
 * M11n (design 7.31, D187 to D192): a fold "Edges" under Shape with Rim,
 * Outer edge and Soft edge, and Hole moved beside Moved with a choice of
 * what the arrow keys move (the reflection or its hole); by hand only (Analyse
 * never sets them, Suggested and Clear suggested keep them); E in the Set
 * column; Copy to class copies them, Hole moved turned with each disc. The
 * selected disc's marks and the pattern overlay follow Outer edge and Hole
 * moved.
 *
 * M11o (design 7.32, "Analyse and the edge values"; D194 to D204): Analyse
 * measures each reflection's edges and may suggest the four edge values as
 * one group, like the others (marked suggested, a hand value in any of them
 * keeps the four); Suggested takes them, Clear suggested removes them; the
 * info box says what was measured, set, kept or refused, the list names the
 * values and the summary how many were measured and suggested.
 *
 * M11p (design 7.33, "The finer measurement"; D205 to D212): Analyse hands
 * the session's full-resolution image to the analysis. Since question 100's
 * answer (D226) Analyse stays quick and Analyse finely appears with the
 * estimate; it measures the edges on the full image (and may also suggest
 * the amount and the place of a reflection over nebula). Both can be
 * cancelled; the info box opens with "Measured on the full image."
 *
 * D297 (design 7.41): a stack of exposures that hold the pattern at different
 * places shows several donuts lying on each other. "Stacked" draws the
 * selected reflection so; the places, their shares and one exposure's donut
 * are measured once per pattern, by Find stacked reflections or by the first
 * tick, on all its reflections together (MLRFitStack()). S in the Set column.
 * D300 (design 7.42): Blur, under it, makes the selected reflection's donuts
 * softer or sharper than measured (B).
 *
 * D306 to D309 (design 7.45): the edges and the light of a pattern's
 * reflections are fitted (MLRFitEdges(), on a copy without its stars when a
 * star removal tool is installed), after every found stack and by Fit edges
 * for a pattern of single donuts ("fit" in the Set column); the same button
 * takes them away again. Hole size, under Edges, moves the hole's edge of
 * the selected reflection in or out by hand, as Outer edge does the outside.
 *
 * D342 (design 7.60): Add reflection draws a dashed ring on every place of the
 * pattern's grid without a reflection; a click on one adds a reflection there,
 * at the brightness measured on that place (MLRGridAdd()), and selects it.
 * "added" in the Set column; Undo add takes the selected one off again.
 */

#ifndef __MLRReflectionsPanel_js
#define __MLRReflectionsPanel_js

#include "MLRRunLogDialog.js"

#define MLR_REFLECTIONS_LIST_ROWS    8
#define MLR_REFLECTIONS_INFO_HEIGHT  78      // scaled px: about four lines

/*
 * The list's tooltip: what its columns and the Analysis words mean (the
 * owner, 2026-12-01: "clipped" was shown without an explanation).
 */
// D368 (design 7.75; the owner, 2026-12-27)
var MLR_REFLECTIONS_OFF_TIP =
   "Disable: leave this reflection in the image as it is, for example when nothing of it can be seen there and the correction would " +
   "leave a dark patch. Nothing of it is removed; its outline in the preview turns red. Its values are kept: Enable takes " +
   "them up again.";

var MLR_REFLECTIONS_LIST_TIP =
   "Every reflection that was found: each disc of the pattern and each centre ghost. Click a row, or a disc in the " +
   "preview, to adjust that reflection alone.\n" +
   "Used: a green check when it is removed, a red X when it is disabled and stays in the image (Disable and Enable under the list).\n" +
   "Left: what Analyse found left over, as a share of the reflection's brightness. Level: its average, + too little " +
   "removed, - too much.\n" +
   "Analysis: the values Analyse set, or why it set none:\n" +
   "   -  nothing above the noise is left;\n" +
   "   off frame  too little of it is inside the image to judge;\n" +
   "   halo  the star's halo changes too much across it to judge;\n" +
   "   soft edges  its edges are too blurred to measure (for example a master of both pier sides): judge it by eye;\n" +
   "   no gain  a change was found, but set on this reflection it did not lower what is left, so nothing was set;\n" +
   "   moved?  its edges say it is off its place, by an amount that could not be settled: move it by hand;\n" +
   "   edges  its edges do not line up with the others of its kind;\n" +
   "   sky?  smooth light without an edge under it, left alone;\n" +
   "   irregular  an uneven pattern inside it that these controls cannot follow;\n" +
   "   vanes  what is left follows the vane shadows (step 3, Vanes).\n" +
   "Set: hand = changed by you, sugg. = set by Analyse; ! = a smooth shape is set; F = its own floor level; " +
   "V = its own vane amount; E = its own edge values (Rim, Outer edge, Hole size, Soft edge, Hole moved); S = drawn as " +
   "several stacked donuts; fit = drawn with fitted edges; B = its own blur; added = added by you.";

/*
 * M11n (design 7.31, D187 to D192): the tooltips of the edge controls;
 * M11o (design 7.32, D202): Analyse may set them.
 */
var MLR_REFLECTIONS_RIM_TIP =
   "Removes more (to the right) or less (to the left) in a thin band along this reflection's outer edge. Raise it " +
   "when a bright line is left on the edge; lower it when the edge is left as a dark ring. Analyse sets it where this " +
   "reflection's edges clearly ask for it. Double-click to reset.";
var MLR_REFLECTIONS_EDGE_TIP =
   "Moves this reflection's outer edge outwards (to the right) or inwards, without moving its hole, in % of its " +
   "radius. Use it when a thin bright or dark arc follows the outside of the reflection. Analyse sets it where this " +
   "reflection's edges clearly ask for it. Double-click to reset.";
var MLR_REFLECTIONS_HOLE_SIZE_TIP =
   "Makes the dark hole inside this reflection larger (to the right) or smaller, without moving the outer edge, in % " +
   "of the reflection's radius. Use it when a bright or dark ring is left all round the hole. If the ring is bright on " +
   "one side and dark on the other, use Hole moved instead. Double-click to reset. Greyed for a reflection without a " +
   "hole.";
var MLR_REFLECTIONS_SOFT_TIP =
   "Makes this reflection's edges more gradual, on top of Soften edges under All Reflections at Once. Use it when a bright line and a " +
   "dark line run side by side along the edge. Analyse sets it where this reflection's edges clearly ask for it. " +
   "Double-click to reset.";
var MLR_REFLECTIONS_HOLE_TIP =
   "Moves the dark hole inside this reflection, in image pixels, without moving the reflection. Use it when one side " +
   "of the hole's edge is left bright and the other dark, so that the donut looks raised. Analyse sets it where this " +
   "reflection's edges clearly ask for it. With 'Arrow keys move: hole' chosen, the arrow keys move it (1 px, Shift " +
   "10 px, Ctrl 0.1 px). Double-click a field to reset. Greyed for a reflection without a hole.";
var MLR_REFLECTIONS_ARROWS_TIP =
   "What the arrow keys move while a reflection is selected: the whole reflection (as Moved), or only its hole (as " +
   "Hole moved): 1 px, Shift 10 px, Ctrl 0.1 px, at any zoom, with the markers shown or not.";

/*
 * M11f (design 7.27, D131): the Floor slider's tooltip.
 */
var MLR_REFLECTIONS_FLOOR_TIP =
   "Raises (right) or lowers (left) the background floor under this reflection alone. It is added to Floor level, in " +
   "the same units: the noise in your rectangle. Move right if dark rings remain in this reflection while the others " +
   "look right. Move left if this reflection starts to come back. The box above says how much of it stays in the " +
   "image. Where reflections overlap, their values are mixed by how much of each is removed there. Greyed until the " +
   "background floor is in use: draw its area in step 5 and tick Use background floor. Double-click to return to 0.";

/*
 * M11j (design 7.30, D162): the Vane shadows slider's tooltip.
 */
var MLR_REFLECTIONS_VANE_TIP =
   "Makes the support-vane shadows of this reflection alone weaker (left) or stronger (right). It multiplies Vane " +
   "shadows in step 3 (Vanes): 1 leaves this reflection like the others, 0 draws it without shadows, 2 doubles them. Raise " +
   "it if thin dark lines are left across this reflection after correction while the others look right; lower it if " +
   "thin bright lines are left. Analyse sets it where this reflection's shadows clearly differ from the pattern's. " +
   "Greyed when no vane shadows are drawn for this pattern. Double-click to return to 1.";

/*
 * D297 (design 7.41): the tooltips of the stacked reflections.
 */
var MLR_REFLECTIONS_STACKED_TIP =
   "Draws this reflection as two or three donuts lying on each other, not quite aligned, instead of one. Use it when " +
   "you see double or triple edges in it: the image was stacked from exposures in which the reflections did not fall " +
   "on the same place (the telescope changed sides, the camera was turned, or something in the light path shifted in " +
   "between). The first tick " +
   "measures where the donuts lie and how strong each one is, from all reflections of the pattern together; that can " +
   "take a minute, and Cancel stops it. Untick to draw it as one donut again. Greyed for a centre ghost.";
var MLR_REFLECTIONS_FIND_STACKED_TIP =
   "Looks for several donuts lying on each other in the reflections of this pattern, and ticks Stacked on every " +
   "reflection that is removed better that way. Nothing changes when one donut fits as well. If a stacking log was " +
   "read (step 1), the amounts found are compared with it; and when the exposures it names are still on this computer, " +
   "they are read (never changed), which shows where the reflections were in each one, without the nebula: by far the " +
   "best way for a master of many nights. With several patterns, select a reflection of " +
   "the pattern first. Can take a minute, a few for many exposures; Cancel stops it. A pattern that was found at two places close together is " +
   "measured again as one first, which takes as long as Detect again.";

/*
 * D306, D307 (design 7.45): the tooltip of Fit edges.
 */
var MLR_REFLECTIONS_FIT_EDGES_TIP =
   "Finds where the edges of this pattern's reflections really are, and how the light changes round them, from all the " +
   "reflections together, and draws every reflection that comes off better with them. Use it when bright or dark arcs " +
   "are left along the edges. It works on single and on stacked donuts, and runs by itself after every detection and " +
   "after Find stacked reflections. If a star removal tool is installed, it is run once on a copy first, because stars " +
   "disturb the fit. Press again to go back to the edges as they were. Your own changes to each reflection stay on top.";

/*
 * D342 (design 7.60): the tooltips of the reflections added by hand.
 */
var MLR_REFLECTIONS_ADD_TIP =
   "For a reflection you can see that is not in the list. Shows a dashed ring on every place where this pattern could " +
   "still have a reflection. Click a ring that has a reflection in it: it is added, as bright as it is measured there, and " +
   "you can adjust it like the others. A reflection between the rings belongs to a second colour of the filter: click its " +
   "middle, and it is added with the others of that colour. Press Done, or the Esc key, when you are finished.";
var MLR_REFLECTIONS_UNDO_ADD_TIP =
   "Takes the selected reflection off the list again: what lies there stays in the image. Only for a reflection you " +
   "added yourself with Add reflection, or one of a second colour (S1 b).";

/*
 * D300 (design 7.42): the tooltip of a stacked reflection's Blur.
 */
var MLR_REFLECTIONS_BLUR_TIP =
   "Makes the donuts of this stacked reflection softer (to the right) or sharper (to the left) than they were measured: " +
   "their outer edges, the edges of their holes and their vane shadows. Move right if the correction leaves thin, crisp " +
   "lines or arcs in this reflection; move left if it leaves bright and dark lines side by side along every edge. 0 is " +
   "as measured, one sharpness for all the reflections of the pattern; -1 is hard edges; 1 adds a quarter of the " +
   "reflection's radius. Greyed unless Stacked (or Fitted edges) is ticked. Double-click to return to 0.";

/*
 * M11p (design 7.33, D211): Analyse finely's tooltip.
 */
var MLR_REFLECTIONS_FINE_TIP =
   "Measures each reflection's edges on the full image instead of the reduced copy. Slower. On reflections over " +
   "nebula it can also suggest the amount and the position.";

/*
 * M11m (design 7.31, D185): the box "Centre reflection"'s tooltip.
 */
var MLR_REFLECTIONS_CENTRE_TIP =
   "Also removes the ghost: the reflection, or the several, that lie around the star itself. Off at first, because close to a " +
   "bright star the correction can do more harm than good: tick it, compare Before and After around the star, and untick it if " +
   "the image is better without. While it is off the ghosts stay in the image as they are, are outlined in red and have a red X in the list; " +
   "Enable under the list removes one of them alone. The box stays as you leave it for the next image. Where no " +
   "ghost was measured, the tick measures one, which can take a few seconds.";

var MLRReflectionsPanel = class
{
   /*
    * dialog: the MLRDialog; parent: the control the fold is made in.
    */
   constructor( dialog, parent, labelWidth )
   {
      this.dialog = dialog;
      this.open = false;
      this.analysis = null;
      this.analysisAdjust = null;
      // the owner (2026-12-01): what Analyse set on each reflection, so a
      // row can go back to it after it was changed by hand
      this.recommended = {};
      // D297: what the last search for stacked reflections of each pattern
      // returned (MLRFitStack()), by the pattern's key
      this.stackFound = {};
      // D431: the patterns whose edges were fitted with the exposures: true
      this.withExposures = {};
      // D306: the last fit of the edges of each pattern, and what the pattern
      // was drawn as before it ({ fitted: the edges as text, entry,
      // reflections })
      this.edgesFound = {};
      this.edgesBefore = {};
      // D348 (design 7.62): the edges that the detection fitted by itself, by
      // the pattern's key ({ entry: as in adjust.stacks, found }); how that fit
      // went ("": there was none, "running", "done", "cancelled", or the
      // error); why it left a pattern's edges as they were, by the key; and
      // the patterns whose fit was taken away by hand
      this.automatic = {};
      // D356: the second colours it found: { source id: MLRAdjustColour() }
      this.automaticColour = {};
      this.automaticState = "";
      this.automaticText = "";
      this.told = "";            // the summary's text, all of it
      this.automaticLeft = {};
      this.m_Carried = {};
      this.undone = {};
      // D342: while Add reflection is on, the free places of the grids
      // (MLRGridPlaces()); else null
      this.places = null;
      this.rows = [];
      this.selected = null;
      this.updating = false;
      const self = this;

      this.section = new Control( parent );
      const sizer = new VerticalSizer;
      sizer.spacing = 4;

      // D338 (design 7.58; the owner, 2026-12-26): above the list everything
      // that works on all reflections of a pattern, first what is done first;
      // under it the selected reflection's own
      const Button = ( row, text, tip, fn ) =>
      {
         const b = new PushButton( this.section );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            fn();
         };
         MLRFitButtonWidth( b );
         row.add( b );
         return b;
      };
      sizer.add( MLRDialogStepHint( this.section, "reflections" ) );
      this.allLabel = new Label( this.section );
      this.allLabel.text = "All reflections:";
      const whole = new HorizontalSizer;
      whole.spacing = 6;
      whole.add( this.allLabel );
      this.findStackedButton = new PushButton( this.section );
      this.findStackedButton.text = "Find stacked reflections";
      this.findStackedButton.toolTip = MLRTip( MLR_REFLECTIONS_FIND_STACKED_TIP );
      this.findStackedButton.onClick = function()
      {
         self.findStacked();
      };
      MLRFitButtonWidth( this.findStackedButton );
      whole.add( this.findStackedButton );
      // D306 (design 7.45): the edges fitted, or taken away again
      this.fitEdgesButton = new PushButton( this.section );
      this.fitEdgesButton.text = "Fit edges";
      this.fitEdgesButton.toolTip = MLRTip( MLR_REFLECTIONS_FIT_EDGES_TIP );
      this.fitEdgesButton.onClick = function()
      {
         self.fitEdges();
      };
      MLRFitButtonWidth( this.fitEdgesButton, [ "Undo fit", "Undo colour" ] );
      whole.add( this.fitEdgesButton );
      whole.addStretch();
      sizer.add( whole );

      // the analysis: its values go straight onto the reflections (the
      // owner, 2026-12-01), as a starting point to review and change
      const top = new HorizontalSizer;
      top.spacing = 6;
      this.analyseButton = new PushButton( this.section );
      this.analyseButton.text = "Analyse";
      this.analyseButton.toolTip = MLRTip( "Measure what each reflection leaves after the correction as shown, its edges and vane " +
                                   "shadows included, and set suggested values on the ones that clearly need it. Select a " +
                                   "row to see and change them; values you set by hand are kept. Takes a few seconds." );
      this.analyseButton.onClick = function()
      {
         self.analyse();
      };
      MLRFitButtonWidth( this.analyseButton, [ "Analyse again" ] );
      top.add( this.analyseButton );
      // M11p (design 7.33, D210): shown when Analyse found that the finer
      // measurement would take over a minute; it states the estimate
      this.fineButton = new PushButton( this.section );
      this.fineButton.text = "Analyse finely";
      this.fineButton.toolTip = MLRTip( MLR_REFLECTIONS_FINE_TIP );
      this.fineButton.onClick = function()
      {
         self.analyse( true );
      };
      this.fineButton.visible = false;
      this.fineOffered = false;
      this.clearSuggestionsButton = new PushButton( this.section );
      this.clearSuggestionsButton.text = "Clear suggested";
      this.clearSuggestionsButton.toolTip = MLRTip( "Remove every value that Analyse set. Values you set by hand stay." );
      this.clearSuggestionsButton.onClick = function()
      {
         self.clearSuggestions();
      };
      MLRFitButtonWidth( this.clearSuggestionsButton );
      top.add( this.clearSuggestionsButton );
      // M11m (design 7.31, D185), D369 (design 7.76): the box "Ghost
      // correction", for all of them; it shows whether the source in view has
      // one that is removed
      this.centreCheck = new CheckBox( this.section );
      this.centreCheck.text = "Ghost correction";
      this.centreCheck.toolTip = MLRTip( MLR_REFLECTIONS_CENTRE_TIP );
      this.centreCheck.onCheck = function( checked )
      {
         if ( !self.updating )
            self.dialog.setGhosts( checked );
      };
      top.addSpacing( 6 );
      top.add( this.centreCheck );
      top.addStretch();
      sizer.add( top );
      // D454: on a line of its own: with its time it ran over its neighbours
      const fine = new HorizontalSizer;
      fine.add( this.fineButton );
      fine.addStretch();
      sizer.add( fine );
      const all = new HorizontalSizer;
      all.spacing = 6;
      // D342 (design 7.60): a reflection the detection does not have
      this.addButton = Button( all, "Add reflection", MLR_REFLECTIONS_ADD_TIP, () => self.setAdding( self.places === null ) );
      MLRFitButtonWidth( this.addButton, [ "Done" ] );
      this.resetAllButton = Button( all, "Reset all", "Put every reflection back to how it was measured, take off those you " +
                                    "added, and clear what Analyse found. The other settings are kept.", () => self.resetAll() );
      this.holdButton = new PushButton( this.section );
      this.holdButton.text = "Hold: automatic";
      this.holdButton.toolTip = MLRTip( "Press and hold to see the correction as it was detected, without the changes made here " +
                                "(by hand or by Analyse); release to see them again." );
      this.holdButton.onMousePress = function()
      {
         self.dialog.holdAutomatic( true );
      };
      this.holdButton.onMouseRelease = function()
      {
         self.dialog.holdAutomatic( false );
      };
      MLRFitButtonWidth( this.holdButton );
      all.add( this.holdButton );
      all.addStretch();
      sizer.add( all );
      this.summary = new Label( this.section );
      this.summary.wordWrapping = false;
      this.summary.text = "";
      this.summaryText = "";
      sizer.add( this.summary );

      this.list = new TreeBox( this.section );
      this.list.numberOfColumns = 6;
      this.list.headerVisible = true;
      this.list.rootDecoration = false;
      this.list.alternateRowColor = true;
      for ( const [ k, t ] of [ "Reflection", "Used", "Left", "Level", "Analysis", "Set" ].entries() )
         this.list.setHeaderText( k, t );
      this.list.setScaledFixedHeight( 22*(MLR_REFLECTIONS_LIST_ROWS + 1) );
      this.list.toolTip = MLRTip( MLR_REFLECTIONS_LIST_TIP );
      this.list.onCurrentNodeUpdated = function( node )
      {
         if ( !self.updating && node !== null && node.row !== undefined )
            self.select( node.row );
      };
      // the owner (2026-12-03): a click on the selected row makes it the
      // arrow keys' target again (the preview takes the keys), and while a
      // reflection is selected the list hands the arrow keys to the preview,
      // so that they move the reflection rather than the row
      this.list.onNodeClicked = function( node )
      {
         if ( !self.updating && node !== null && node.row !== undefined && node.row === self.selected )
            self.dialog.reflectionSelected( node.row );
      };
      this.list.onKeyPress = function( key, modifiers )
      {
         return self.keyPress( key, modifiers );
      };
      sizer.add( this.list );

      const chosen = new HorizontalSizer;
      chosen.spacing = 6;
      this.oneLabel = new Label( this.section );
      this.oneLabel.text = "The selected reflection:";
      this.oneLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      chosen.add( this.oneLabel );
      // D368: whether it is removed at all
      this.offButton = Button( chosen, "Disable", MLR_REFLECTIONS_OFF_TIP, () => self.setUsed( self.isOff( self.selected ) ) );
      MLRFitButtonWidth( this.offButton, [ "Enable" ] );
      chosen.addStretch();
      sizer.add( chosen );
      // the selected reflection's details: a box of fixed height that
      // scrolls, so a long text never covers the list (the owner,
      // 2026-12-01)
      this.info = new TextBox( this.section );
      this.info.readOnly = true;
      this.info.setScaledFixedHeight( MLR_REFLECTIONS_INFO_HEIGHT );
      this.info.toolTip = MLRTip( "What Analyse found for the selected reflection, and how to change it." );
      this.info.text = "Select a reflection in the list or click a disc in the preview.";
      sizer.add( this.info );

      const Num = ( text, lo, hi, precision, steps, tip, def, apply ) =>
      {
         const c = new NumericControl( this.section );
         c.label.text = text;
         c.label.setFixedWidth( labelWidth );
         c.setRange( lo, hi );
         c.setPrecision( precision );
         c.setReal( precision > 0 );
         c.slider.setRange( 0, steps );
         c.slider.setScaledMinWidth( 160 );
         c.edit.setFixedWidth( dialog.font.width( "-0.000M" ) );
         c.setValue( def );
         c.toolTip = MLRTip( tip );
         c.onValueUpdated = ( value ) =>
         {
            if ( !self.updating )
            {
               // the overlay is out of the way while the value changes
               self.dialog.reflectionAdjusting();
               apply( value );
            }
         };
         c.slider.onMouseDoubleClick = () =>
         {
            apply( def );
            self.refreshControls();
         };
         return c;
      };
      this.amount = Num( "Amount:", 0, 3, 2, 300,
                         "How much of this reflection to remove, on top of the overall amounts: 1 is as measured, 0 leaves " +
                         "it in the image, 2 removes twice as much. Double-click the slider to return to 1.",
                         1, v => this.set( { amount: v } ) );
      sizer.add( this.amount );
      this.slope = Num( "Slope:", -1, 1, 2, 200,
                        "Removes more on one side of this reflection than on the other, for a reflection that is brighter " +
                        "on one side. Above 0 the side that Direction points to gets more (the arrow in the preview), " +
                        "below 0 the opposite side. Double-click to return to 0.",
                        0, v => this.set( { slope: v } ) );
      sizer.add( this.slope );
      this.direction = Num( "Direction:", -180, 180, 0, 360,
                            "Which side Slope works towards, as an angle from 0 (to the right): turn it to the left " +
                            "(below 0, up the image) or to the right (above 0, down the image), up to half a turn either " +
                            "way. Double-click to return to 0.", 0,
                            v =>
                            {
                               this.set( { slopeAngle: MLRReflectionsStoredAngle( v, 360 ) } );
                               // the owner (2026-12-01): a long reference arrow while the
                               // direction is set, shown while the overlay steps aside
                               this.dialog.showDirectionArrow( this.directionArrow() );
                            } );
      sizer.add( this.direction );
      // M11f (design 7.27, D131): its own floor level, added to Floor level
      // (Background Floor); by hand only
      this.floor = Num( "Floor:", MLR_REFLECTION_FIELDS.floor[0], MLR_REFLECTION_FIELDS.floor[1], 2, 200,
                        MLR_REFLECTIONS_FLOOR_TIP, MLR_REFLECTION_FIELDS.floor[2], v => this.set( { floor: v } ) );
      sizer.add( this.floor );
      // M11j (design 7.30, D162): its own vane amount, a factor on Vane
      // shadows (Adjust); M11l (D179): Analyse may suggest it
      this.vane = Num( "Vane shadows:", MLR_REFLECTION_FIELDS.vane[0], MLR_REFLECTION_FIELDS.vane[1], 2, 200,
                       MLR_REFLECTIONS_VANE_TIP, MLR_REFLECTION_FIELDS.vane[2], v => this.set( { vane: v } ) );
      sizer.add( this.vane );

      // D297 (design 7.41): several donuts lying on each other
      const stackRow = new HorizontalSizer;
      stackRow.spacing = 12;
      this.stackedCheck = new CheckBox( this.section );
      this.stackedCheck.text = "Stacked";
      this.stackedCheck.toolTip = MLRTip( MLR_REFLECTIONS_STACKED_TIP );
      this.stackedCheck.onCheck = function( checked )
      {
         if ( !self.updating )
            self.setStacked( checked );
      };
      stackRow.add( this.stackedCheck );
      stackRow.addStretch();
      sizer.add( stackRow );
      // D300 (design 7.42): the donuts softer or sharper; by hand only
      this.blur = Num( "Blur:", MLR_REFLECTION_FIELDS.blur[0], MLR_REFLECTION_FIELDS.blur[1], 2, 200, MLR_REFLECTIONS_BLUR_TIP,
                       MLR_REFLECTION_FIELDS.blur[2], v => this.set( { blur: v } ) );
      sizer.add( this.blur );

      // the smooth shape, folded, with its warning
      this.shapeSection = new Control( this.section );
      const shape = new VerticalSizer;
      shape.spacing = 4;
      this.shapeWarning = new Label( this.shapeSection );
      this.shapeWarning.wordWrapping = true;
      this.shapeWarning.text = "A shape fitted to one reflection can remove real sky under it. Use it only where the " +
                               "pattern is clearly the reflection's.";
      shape.add( this.shapeWarning );
      this.bowl = Num( "Centre <> edge:", -0.5, 0.5, 2, 100,
                       "Removes more towards the outer edge of this reflection (above 0) or towards its centre (below 0). " +
                       "Double-click to return to 0.", 0, v => this.set( { bowl: v } ) );
      shape.add( this.bowl );
      this.saddle = Num( "Saddle:", 0, 0.5, 2, 50,
                         "Removes more along one line across this reflection and less across it. Double-click to return to 0.",
                         0, v => this.set( { saddle: v } ) );
      shape.add( this.saddle );
      this.saddleDirection = Num( "Saddle direction:", -90, 90, 0, 180,
                                  "The line along which Saddle removes more, as an angle from across the image: turn it " +
                                  "to the left (below 0) or to the right (above 0), up to a quarter turn either way. " +
                                  "Double-click to return to 0.", 0,
                                  v => this.set( { saddleAngle: MLRReflectionsStoredAngle( v, 180 ) } ) );
      shape.add( this.saddleDirection );
      this.shapeSection.sizer = shape;
      this.shapeBar = new SectionBar( this.section, "Shape" );
      this.shapeBar.setSection( this.shapeSection );
      this.shapeBar.toolTip = MLRTip( "Smooth shape inside this reflection: use with care, it can take real sky with it." );
      this.shapeSection.hide();
      sizer.add( this.shapeBar );
      sizer.add( this.shapeSection );

      // M11n (design 7.31, D187 to D190): the edge values, folded under
      // Shape; by hand only
      this.edgesSection = new Control( this.section );
      const edges = new VerticalSizer;
      edges.spacing = 4;
      this.rim = Num( "Rim:", MLR_REFLECTION_FIELDS.rim[0], MLR_REFLECTION_FIELDS.rim[1], 2, 40, MLR_REFLECTIONS_RIM_TIP,
                      MLR_REFLECTION_FIELDS.rim[2], v => this.set( { rim: v } ) );
      edges.add( this.rim );
      // shown in % of the radius, stored as a share of it
      this.outerEdge = Num( "Outer edge (%):", 100*MLR_REFLECTION_FIELDS.edge[0], 100*MLR_REFLECTION_FIELDS.edge[1], 1, 300,
                            MLR_REFLECTIONS_EDGE_TIP, 0, v => this.set( { edge: v/100 } ) );
      edges.add( this.outerEdge );
      this.softEdge = Num( "Soft edge:", MLR_REFLECTION_FIELDS.soft[0], MLR_REFLECTION_FIELDS.soft[1], 3, 20, MLR_REFLECTIONS_SOFT_TIP,
                           MLR_REFLECTION_FIELDS.soft[2], v => this.set( { soft: v } ) );
      edges.add( this.softEdge );
      // D309 (design 7.45): the hole's edge in or out, by hand only
      this.holeSize = Num( "Hole size (%):", 100*MLR_REFLECTION_FIELDS.holeSize[0], 100*MLR_REFLECTION_FIELDS.holeSize[1], 1, 300,
                           MLR_REFLECTIONS_HOLE_SIZE_TIP, 0, v => this.set( { holeSize: v/100 } ) );
      edges.add( this.holeSize );
      this.edgesSection.sizer = edges;
      this.edgesBar = new SectionBar( this.section, "Edges" );
      this.edgesBar.setSection( this.edgesSection );
      this.edgesBar.toolTip = MLRTip( "This reflection's edges: more or less removed along its outer edge (Rim), its outer edge " +
                              "or its hole made larger or smaller (Outer edge, Hole size), its edges made more gradual " +
                              "(Soft edge). Hole moved is beside Moved." );
      this.edgesSection.hide();
      sizer.add( this.edgesBar );
      sizer.add( this.edgesSection );

      // the position
      const moved = new HorizontalSizer;
      moved.spacing = 6;
      const movedLabel = new Label( this.section );
      movedLabel.text = "Moved:";
      movedLabel.setFixedWidth( labelWidth );
      movedLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      moved.add( movedLabel );
      const Edit = ( text, index ) =>
      {
         const e = new NumericEdit( this.section );
         e.label.text = text;
         e.setReal( true );
         e.setPrecision( 2 );
         e.setRange( -MLR_REFLECTION_NUDGE_MAX, MLR_REFLECTION_NUDGE_MAX );
         e.setValue( 0 );
         e.toolTip = MLRTip( "Moves this reflection alone, in image pixels (" + text + "). The arrow keys move the selected " +
                     "reflection too: 1 px, Shift 10 px, Ctrl 0.1 px." );
         e.onValueUpdated = function( value )
         {
            if ( self.updating || self.selected === null )
               return;
            const d = self.nudge().slice();
            d[index] = value;
            self.set( { nudge: d } );
         };
         moved.add( e );
         return e;
      };
      this.movedX = Edit( "x", 0 );
      this.movedY = Edit( "y", 1 );
      moved.addStretch();
      sizer.add( moved );

      // M11n (design 7.31, D191): the hole moved inside the disc, and under
      // it what the arrow keys move (on one line the labels were cut)
      const holeRow = new HorizontalSizer;
      holeRow.spacing = 6;
      const holeLabel = new Label( this.section );
      holeLabel.text = "Hole moved:";
      holeLabel.setFixedWidth( labelWidth );
      holeLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      holeLabel.toolTip = MLRTip( MLR_REFLECTIONS_HOLE_TIP );
      holeRow.add( holeLabel );
      const HoleEdit = ( text, index ) =>
      {
         const e = new NumericEdit( this.section );
         e.label.text = text;
         e.setReal( true );
         e.setPrecision( 1 );
         e.setRange( -MLR_REFLECTION_HOLE_MAX, MLR_REFLECTION_HOLE_MAX );
         e.setValue( 0 );
         e.toolTip = MLRTip( MLR_REFLECTIONS_HOLE_TIP );
         e.onValueUpdated = function( value )
         {
            if ( self.updating || self.selected === null )
               return;
            const d = self.hole().slice();
            d[index] = value;
            self.set( { hole: d } );
         };
         // double-click resets this field
         e.edit.onMouseDoubleClick = function()
         {
            if ( self.selected === null || !e.enabled )
               return;
            const d = self.hole().slice();
            d[index] = 0;
            self.set( { hole: d } );
            self.refreshControls();
         };
         holeRow.add( e );
         return e;
      };
      this.holeX = HoleEdit( "x", 0 );
      this.holeY = HoleEdit( "y", 1 );
      holeRow.addStretch();
      sizer.add( holeRow );
      const arrowsRow = new HorizontalSizer;
      arrowsRow.spacing = 6;
      const arrowsLabel = new Label( this.section );
      arrowsLabel.text = "Arrow keys move:";
      arrowsLabel.setFixedWidth( labelWidth );
      arrowsLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      arrowsLabel.toolTip = MLRTip( MLR_REFLECTIONS_ARROWS_TIP );
      arrowsRow.add( arrowsLabel );
      this.arrows = new ComboBox( this.section );
      this.arrows.addItem( "reflection" );
      this.arrows.addItem( "hole" );
      this.arrows.currentItem = 0;
      this.arrows.toolTip = MLRTip( MLR_REFLECTIONS_ARROWS_TIP );
      this.arrows.onItemSelected = function()
      {
         // Escape no longer restores what the keys moved before
         if ( self.dialog.preview !== undefined && typeof self.dialog.preview.confirmNudge === "function" )
            self.dialog.preview.confirmNudge();
         self.refreshInfo();
      };
      arrowsRow.add( this.arrows );
      arrowsRow.addStretch();
      sizer.add( arrowsRow );

      // the selected reflection's buttons
      const one = new HorizontalSizer;
      one.spacing = 6;
      this.useButton = Button( one, "Suggested", "Put this reflection back to the values Analyse set on it, its edges " +
                               "and vane shadows included, after you changed them; also takes them over values you set " +
                               "by hand.",
                               () => self.useSuggestion() );
      this.resetOneButton = Button( one, "Reset", "Put this reflection back to how it was measured: no change of its own.",
                                    () => self.resetOne() );
      this.copyButton = Button( one, "Copy to class", "Give this reflection's amount, slope, shape and edges (Rim, Outer " +
                                "edge, Soft edge, Hole moved) to the other discs of the same kind (the discs the pattern " +
                                "repeats by quarter turns), each turned with its disc. The Blur of a stacked reflection goes " +
                                "to those that are stacked too. Positions, floor levels and vane amounts are not copied.",
                                () => self.copyToClass() );
      this.undoAddButton = Button( one, "Undo add", MLR_REFLECTIONS_UNDO_ADD_TIP, () => self.undoAdd() );
      one.addStretch();
      sizer.add( one );

      this.section.sizer = sizer;
      this.bar = new SectionBar( parent, "4  Adjust Individual Reflections" );
      this.bar.setSection( this.section );
      this.bar.toolTip = MLRTip( "Adjust each reflection on its own: how much is removed, a slope across it, a smooth shape, its " +
                         "edges, and its position. Open it to select a reflection by clicking its disc in the preview." );
      this.section.hide();
      this.enableControls( false );
   }

   isOpen()
   {
      return this.open;
   }

   // -------------------------------------------------------------------------
   // The rows
   // -------------------------------------------------------------------------

   /*
    * Every reflection that is removed: per source, the orders of its removed
    * lattices whose class has an amplitude, then its removed ghosts.
    */
   fill()
   {
      const d = this.dialog;
      const rows = [];
      if ( d.model !== null && d.session.result !== null )
      {
         // D342: what is removed under the controls as they are now
         if ( d.holdingAutomatic !== true )
            d.model.setAdjust( d.adjust );
         const plan = d.model.plan;
         for ( const item of plan.items )
         {
            const L = item.lattice;
            const sourceId = L.sourceId;
            const L0 = d.session.result.lattices.find( q => q === L || (q.id === L.id && q.sourceId === sourceId) ) || L;
            for ( let j = 0; j < item.classes.length; ++j )
            {
               let used = false;
               for ( let c = 0; c < plan.channelCount && !used; ++c )
                  used = item.amplitudes[c][j] > 0;
               if ( !used )
                  continue;
               for ( const [ m, n ] of item.classes[j].orders )
               {
                  // M11d (design 7.26, D113): whether the fit kept this disc's
                  // own rings (drawn with the Rings switch)
                  const or = (L0.ownRings !== undefined && L0.ownRings !== null) ?
                             L0.ownRings.report.find( x => x.order === m + "," + n ) : undefined;
                  rows.push( { kind: "disc", sourceId, lattice: L0, m, n, key: MLRAdjustReflectionKey( L0, m, n ),
                               label: sourceId + " " + ((L0.surface === 2) ? "b" : "") + "(" + m + "," + n + ")" +
                                      ((item.copies !== null && item.copies !== undefined) ? " x" + item.copies.length : ""),
                               rings: (or === undefined) ? "" : (or.kept ? "rings kept" : "rings not kept") } );
               }
            }
         }
         for ( const s of d.session.result.sources )
            for ( const g of MLRAdjustGhosts( s, d.adjust ) )
               if ( MLRAdjustGhostSelected( g, d.adjust ) )
                  rows.push( { kind: "ghost", sourceId: s.id, ghost: g, key: MLRAdjustGhostKey( g ),
                               label: MLRAdjustGhostName( s.id, MLRAdjustGhostKey( g ) ) } );
      }
      // a row that was there stays the same object
      this.rows = rows.map( r =>
      {
         const old = this.rows.find( q => q.kind === r.kind && q.sourceId === r.sourceId && q.key === r.key );
         return (old !== undefined) ? Object.assign( old, r ) : r;
      } );
      if ( this.selected !== null )
         this.selected = this.rows.find( r => r.sourceId === this.selected.sourceId && r.key === this.selected.key ) || null;
      this.refreshList();
      this.refreshControls();
      this.refreshCentre();
   }

   // -------------------------------------------------------------------------
   // M11m (design 7.31, D185), D369: the box "Ghost correction"
   // -------------------------------------------------------------------------

   /*
    * The source the box speaks for: the selected reflection's, else the one
    * selected in the list of sources; null when it has no removed lattice.
    */
   centreSource()
   {
      const d = this.dialog;
      if ( d.model === null || d.session.result === null )
         return null;
      const sources = d.session.result.sources.filter( s => s.lattices.some( L => L.accepted || L.forced ) );
      if ( this.selected !== null )
         return sources.find( s => s.id === this.selected.sourceId ) || null;
      return sources.find( s => s.id === d.sourceShown ) || null;
   }

   refreshCentre()
   {
      const src = this.centreSource();
      const was = this.updating;
      this.updating = true;
      this.centreCheck.enabled = this.dialog.model !== null && this.dialog.session.result !== null;
      this.centreCheck.checked = (src !== null) ? MLRCentreBoxShown( src, this.dialog.adjust ) : !MLRAdjustGhostsLeft( this.dialog.adjust );
      this.updating = was;
   }

   /*
    * D357 (design 7.69): the rows of the source that is selected in the list of
    * sources.
    */
   rowsShown()
   {
      const id = this.dialog.sourceShown;
      return this.rows.filter( r => r.sourceId === id );
   }

   /*
    * D357: another source is selected there.
    */
   sourceChanged()
   {
      if ( this.selected !== null && this.selected.sourceId !== this.dialog.sourceShown )
         this.selected = null;
      this.refreshList();
      this.refreshControls();
      this.refreshCentre();
   }

   /*
    * The analysis row of a reflection, or null.
    */
   analysisRow( r )
   {
      if ( this.analysis === null || r === null )
         return null;
      return this.analysis.rows.find( a => a.sourceId === r.sourceId && a.key === r.key ) || null;
   }

   refreshList()
   {
      // rows of an analysis turn stale when they changed after Analyse (its
      // own values are the baseline), and back when they return to it
      if ( this.analysis !== null )
      {
         for ( const a of this.analysis.rows )
            a.stale = false;
         MLRAnalysisMarkStale( this.analysis, this.analysisAdjust, this.dialog.adjust );
      }
      this.updating = true;
      this.list.clear();
      for ( const r of this.rowsShown() )
      {
         const node = new TreeBoxNode( this.list );
         node.row = r;
         node.setText( 0, r.label + ((r.rings !== undefined && r.rings !== "") ? ", " + r.rings : "") );
         // D368: as in the list of sources
         const off = this.isOff( r );
         node.off = off;
         node.setIcon( 1, this.dialog.scaledResource( off ? MLR_DIALOG_NOT_USED_ICON : MLR_DIALOG_USED_ICON ) );
         node.setToolTip( 1, MLRTip( off ? r.label + " is disabled: it stays in the image as it is." : r.label + " is removed." ) );
         if ( off )
            node.setTextColor( 0, 0xff808080 );
         const a = off ? null : this.analysisRow( r );
         if ( a !== null )
         {
            const halo = a.verdict === "halo" || a.verdict === "clipped";
            const rec = this.recommended[r.sourceId + "/" + r.key];
            node.setText( 2, (halo || !(a.scores.left >= 0)) ? "-" : Math.round( a.scores.left ) + " %" );
            node.setText( 3, (halo || !(a.scores.level === a.scores.level)) ? "-" :
                             ((a.scores.level > 0) ? "+" : "") + Math.round( a.scores.level ) + " %" );
            node.setText( 4, (rec !== undefined) ? MLRReflectionsSuggestionText( rec ) :
                             ((a.suggestion !== null) ? MLRReflectionsSuggestionText( a.suggestion ) :
                                                       MLRReflectionsVerdictText( a.verdict )) );
            if ( a.stale && typeof node.setTextColor === "function" )
               for ( const k of [ 0, 2, 3, 4 ] )
                  node.setTextColor( k, 0xff808080 );
         }
         const e = MLRAdjustReflection( this.dialog.adjust, r.sourceId, r.key );
         let set = "";
         // D342
         const added = this.isColour( r ) ? "2nd colour" : (this.isAdded( r ) ? "added" : "");
         // (disabled alone is no value)
         if ( e !== null && MLRReflectionsHasValues( e ) )
         {
            const by = Object.values( e.by );
            const hand = by.length === 0 || by.indexOf( "hand" ) >= 0;
            const sugg = by.indexOf( "suggested" ) >= 0;
            set = (hand && sugg) ? "hand, sugg." : (sugg ? "sugg." : "hand");
            if ( e.bowl !== 0 || e.saddle !== 0 )
               set += " !";
            // M11f (D131): its own floor level
            if ( e.floor !== 0 )
               set += " F";
            // M11j (D162): its own vane amount
            if ( e.vane !== 1 )
               set += " V";
            // M11n (D192): its own edge values
            if ( MLRReflectionsHasEdges( e ) )
               set += " E";
         }
         // D297: drawn as several stacked donuts
         const drawn = this.stackOf( r, true );
         if ( drawn !== null )
            // D306: and with fitted edges
            set = [ set, (drawn.copies.length > 1) ? "S" : "", (drawn.edges !== undefined) ? "fit" : "",
                    (e !== null && e.blur !== 0) ? "B" : "" ].filter( t => t.length > 0 ).join( " " );
         node.setText( 5, [ added, set ].filter( t => t.length > 0 ).join( " " ) );
         if ( this.selected !== null && r === this.selected )
            this.list.currentNode = node;
      }
      for ( let k = 0; k < 6; ++k )
         this.list.adjustColumnWidthToContents( k );
      this.updating = false;
   }

   // -------------------------------------------------------------------------
   // Selection and the controls
   // -------------------------------------------------------------------------

   select( row )
   {
      // D357: a reflection of another source: that one's are listed
      if ( row !== null )
         this.dialog.showSource( row.sourceId );
      this.selected = row;
      if ( row !== null )
         for ( let k = 0; k < this.list.numberOfChildren; ++k )
            if ( this.list.child( k ).row === row )
            {
               this.updating = true;
               this.list.currentNode = this.list.child( k );
               this.updating = false;
            }
      this.refreshControls();
      this.refreshCentre();
      this.dialog.reflectionSelected( row );
   }

   /*
    * The owner (2026-12-03): the list's keys. With a reflection selected,
    * the arrow keys (and an Escape that undoes their moves) go to the
    * preview, its handle selected first; true when a key was taken.
    */
   keyPress( key, modifiers )
   {
      const p = this.dialog.preview;
      if ( this.selected === null || p === undefined || p === null )
         return false;
      if ( key === Key_Left || key === Key_Right || key === Key_Up || key === Key_Down )
      {
         if ( p.selected === null || p.selected.kind !== "reflection" )
            this.dialog.reflectionSelected( this.selected );
         return p.selected !== null && p.keyPress( key, modifiers );
      }
      if ( key === Key_Escape && p.keyNudge !== null )
         return p.keyPress( key, modifiers );
      return false;
   }

   /*
    * D368 (design 7.75): whether a row is disabled.
    */
   isOff( row )
   {
      return row !== null && row !== undefined && MLRAdjustReflectionOff( this.dialog.adjust, row.sourceId, row.key );
   }

   /*
    * D368: the selected reflection enabled or disabled: every value of its own
    * stays, and nothing of it is removed while it is disabled.
    */
   setUsed( on )
   {
      if ( this.selected === null || this.isOff( this.selected ) !== (on === true) )
         return false;
      this.set( null, on === true );
      this.refreshControls();
      this.dialog.m_UpdateGhostControls();
      this.dialog.reflectionSelected( this.selected );
      return true;
   }

   enableControls( on )
   {
      // D368: of a disabled reflection only Enable is there
      const off = this.isOff( this.selected );
      this.offButton.enabled = on && this.selected !== null;
      this.offButton.text = off ? "Enable" : "Disable";
      if ( off )
         on = false;
      const ghost = this.selected !== null && this.selected.kind === "ghost";
      for ( const c of [ this.amount, this.slope, this.direction, this.movedX, this.movedY, this.resetOneButton ] )
         c.enabled = on;
      const ready = this.dialog.model !== null && this.dialog.session.result !== null;
      this.useButton.enabled = on && this.selected !== null &&
                               this.recommended[this.selected.sourceId + "/" + this.selected.key] !== undefined;
      this.analyseButton.enabled = ready;
      this.analyseButton.text = (this.analysis !== null && this.analysis.rows.some( r => r.stale && !this.isOff( r ) )) ? "Analyse again" : "Analyse";
      // M11p (D210): Analyse finely while the last analysis offered it
      const offer = this.analysis !== null && this.analysis.fine !== undefined && this.analysis.fine.ran === false &&
                    this.analysis.fine.reflections > 0;
      if ( offer )
      {
         this.fineButton.text = "Analyse finely (about " + MLRFormatElapsed( this.analysis.fine.estimate ) + ")";
         MLRSetButtonWidth( this.fineButton, MLRButtonTextWidth( this.fineButton ) );
      }
      if ( this.fineOffered !== offer )
      {
         this.fineOffered = offer;
         this.fineButton.visible = offer;
         this.m_LayOut();
      }
      this.fineButton.enabled = ready && offer;
      let suggested = false;
      for ( const id in (this.dialog.adjust.reflections || {}) )
         for ( const key in this.dialog.adjust.reflections[id] )
            if ( Object.values( this.dialog.adjust.reflections[id][key].by || {} ).indexOf( "suggested" ) >= 0 )
               suggested = true;
      this.clearSuggestionsButton.enabled = ready && suggested;
      for ( const c of [ this.bowl, this.saddle, this.saddleDirection ] )
         c.enabled = on && !ghost;
      // M11f (D131): greyed while there is no area or the floor is off
      this.floor.enabled = on && MLRAdjustFloorOn( this.dialog.adjust );
      // M11j (D162): greyed when no vane shadows are drawn for its pattern
      this.vane.enabled = on && this.selected !== null &&
                          MLRAdjustVanesDrawn( this.dialog.session.result, this.dialog.adjust, this.selected.sourceId, this.selected.key );
      // M11n (D187): the edges for a disc and a ghost alike; Hole moved and
      // the arrow keys' choice only where there is a hole
      for ( const c of [ this.rim, this.outerEdge, this.softEdge ] )
         c.enabled = on;
      const holed = on && this.selected !== null && this.geometry( this.selected ).eps > 0;
      for ( const c of [ this.holeX, this.holeY, this.arrows, this.holeSize ] )
         c.enabled = holed;
      this.copyButton.enabled = on && !ghost;
      // D342: while places are shown, the button ends it
      this.addButton.enabled = ready && (this.places !== null || this.dialog.session.result.lattices.some( L => L.enabled !== false && (L.accepted || L.forced) ));
      this.addButton.text = (this.places !== null) ? "Done" : "Add reflection";
      this.undoAddButton.enabled = on && this.selected !== null && this.isAdded( this.selected );
      // D297
      this.stackedCheck.enabled = on && this.selected !== null && this.stackKey( this.selected ) !== null;
      this.blur.enabled = on && this.selected !== null && this.stackOf( this.selected, true ) !== null;
      this.findStackedButton.enabled = ready && !this.isColour( this.selected ) && (this.stackPattern() !== null || this.twoPlaces() !== null);
      // D306: the tick and the button say what the pattern has
      this.fitEdgesButton.enabled = this.findStackedButton.enabled || (ready && this.isColour( this.selected ));
      this.fitEdgesButton.text = (ready && this.edgesOf( this.stackPattern() ) !== null) ?
                                 (this.isColour( this.selected ) ? "Undo colour" : "Undo fit") : "Fit edges";
      const single = this.selected !== null && this.stackOf( this.selected, false ) !== null && this.stackOf( this.selected, false ).copies.length === 1;
      this.stackedCheck.text = single ? "Fitted edges" : "Stacked";
      this.shapeWarning.text = ghost ?
         "A centre ghost takes no shape here: use Centre <> edge under Centre ghost for its balance from middle to rim." :
         "A shape fitted to one reflection can remove real sky under it. Use it only where the pattern is clearly the " +
         "reflection's.";
      const changed = Object.keys( this.dialog.adjust.reflections || {} ).length > 0 || this.placesChanged() > 0 ||
                      (ready && this.m_StacksChanged());
      this.resetAllButton.enabled = changed || this.analysis !== null;
      this.holdButton.enabled = ready && changed;
   }

   entry()
   {
      if ( this.selected === null )
         return null;
      const e = MLRAdjustReflection( this.dialog.adjust, this.selected.sourceId, this.selected.key );
      return (e !== null) ? e :
             { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0, saddleAngle: 0, nudge: [ 0, 0 ], floor: 0, vane: 1,
               rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ], holeSize: 0, blur: 0, off: 0, by: {} };
   }

   nudge()
   {
      const e = this.entry();
      return (e !== null) ? e.nudge : [ 0, 0 ];
   }

   /*
    * M11n (D191): the selected reflection's Hole moved, [ dx, dy ] px.
    */
   hole()
   {
      const e = this.entry();
      return (e !== null) ? e.hole : [ 0, 0 ];
   }

   /*
    * M11n (D191): true when the arrow keys move the selected reflection's
    * hole (the choice "Arrow keys move: hole", on a reflection with a hole).
    */
   arrowsMoveHole()
   {
      return this.arrows.currentItem === 1 && this.selected !== null && this.geometry( this.selected ).eps > 0;
   }

   /*
    * M11n (D191): the selected reflection's hole moved to d by the arrow
    * keys, each part held to +/- MLR_REFLECTION_HOLE_MAX.
    */
   setHole( d )
   {
      const Held = v => Math.max( -MLR_REFLECTION_HOLE_MAX, Math.min( MLR_REFLECTION_HOLE_MAX, v ) );
      this.set( { hole: [ Held( d[0] ), Held( d[1] ) ] } );
      this.refreshControls();
   }

   refreshControls()
   {
      const e = this.entry();
      this.updating = true;
      const v = (e !== null) ? e : { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0, saddleAngle: 0, nudge: [ 0, 0 ],
                                     floor: 0, vane: 1, rim: 0, edge: 0, soft: 0, hole: [ 0, 0 ], holeSize: 0, blur: 0 };
      this.amount.setValue( v.amount );
      this.slope.setValue( v.slope );
      this.direction.setValue( MLRReflectionsShownAngle( Math.round( v.slopeAngle ), 360 ) );
      this.bowl.setValue( v.bowl );
      this.saddle.setValue( v.saddle );
      this.saddleDirection.setValue( MLRReflectionsShownAngle( Math.round( v.saddleAngle ), 180 ) );
      this.movedX.setValue( v.nudge[0] );
      this.movedY.setValue( v.nudge[1] );
      this.floor.setValue( v.floor );
      this.vane.setValue( v.vane );
      // M11n (D187 to D191)
      this.rim.setValue( v.rim );
      this.outerEdge.setValue( 100*v.edge );
      this.softEdge.setValue( v.soft );
      this.holeSize.setValue( 100*v.holeSize );
      this.holeX.setValue( v.hole[0] );
      this.holeY.setValue( v.hole[1] );
      this.blur.setValue( v.blur );
      this.stackedCheck.checked = this.selected !== null && this.stackOf( this.selected, true ) !== null;
      this.updating = false;
      this.enableControls( e !== null && this.dialog.model !== null );
      this.refreshInfo();
   }

   /*
    * The info box: the selected reflection's analysis, centre and notes,
    * and (M11f, D131) its floor. Also after each settled render, since the
    * floor's share comes from the map the model made.
    */
   refreshInfo()
   {
      const e = this.entry();
      const v = (e !== null) ? e : { nudge: [ 0, 0 ], floor: 0, vane: 1 };
      let text;
      const source = (this.selected === null) ? this.dialog.sourceRow() : null;
      if ( source !== null && !source.used )
         text = source.id + " is not used: " + MLRDialogSourceUse( source ).reason + " Press Enable " + source.id + " under the list of sources to " +
                ((source.kind === "star") ? "look for reflections around it." : "remove its reflections.");
      else if ( this.selected === null )
         text = "Select a reflection in the list or click a disc in the preview (with this section open)." +
                ((this.told.length > 0) ? "\n\n" + this.told : "");
      else if ( this.isOff( this.selected ) )
         text = this.selected.label + " is disabled: it stays in the image as it is. Press Enable to remove it again" +
                (MLRReflectionsHasValues( v ) ? ", with the values it had." : ".");
      else
      {
         const g = this.geometry( this.selected );
         const far = g !== null && Math.hypot( v.nudge[0], v.nudge[1] ) > 0.05*g.R;
         const a = this.analysisRow( this.selected );
         const scores = (a !== null && a.verdict !== "halo" && a.verdict !== "clipped") ?
                        " Left: body " + MLRReflectionsPercent( a.scores.body ) + ", edge " + MLRReflectionsPercent( a.scores.edge ) +
                        ", vanes " + MLRReflectionsPercent( a.scores.vane ) + "." : "";
         text = ((a !== null) ? a.sentence + scores + (a.stale ? " (changed since: analyse again to check)" : "") + "\n" : "") +
                this.selected.label + ((g !== null) ? ": centre (" + g.x.toFixed( 0 ) + ", " + g.y.toFixed( 0 ) + ")" : "") +
                // M11n (D191): or its hole
                (this.arrowsMoveHole() ? ". Arrow keys move its hole" : ". Arrow keys move it") + " (1 px, Shift 10 px, Ctrl 0.1 px)." +
                ((this.selected.rings === "rings kept") ?
                 " Its own rings were confirmed: the Rings switch (Lattice) draws them." :
                 ((this.selected.rings === "rings not kept") ? " Its own rings were not confirmed: never drawn." : "")) +
                (far ? " It is moved more than a registration warp moves a disc: consider the Position controls " +
                       "or Refit amplitudes." : "") + this.stackedText() + this.blurText( v.blur ) +
                this.floorText( v.floor ) + this.vaneText( v.vane ) + this.vaneMeasuredText( a, e ) + this.edgesMeasuredText( a, e );
      }
      // only a new text, so that a render does not scroll the box back
      if ( text === this.info.text )
         return;
      this.info.text = text;
      // the box shows its text from the top (it opened scrolled to the end)
      if ( typeof this.info.home === "function" )
         this.info.home();
   }

   /*
    * M11f (D131): the info box's floor sentence for the selected reflection
    * (value: its own floor level), "" when there is nothing to say.
    */
   floorText( value )
   {
      const d = this.dialog;
      const Signed = x => ((x >= 0) ? "+" : "-") + Math.abs( x ).toFixed( 2 );
      if ( !MLRAdjustFloorOn( d.adjust ) )
         return (value !== 0) ? "\nIts floor value (" + Signed( value ) + ") is not used: the background floor is off." : "";
      if ( d.model === null )
         return "";
      const r = d.model.floorReflection( this.selected.sourceId, this.selected.key );
      if ( r === null )
         return "";
      return "\nFloor here: " + Signed( r.offset ) + " " + ((r.value >= 0) ? "+" : "-") + " " + Math.abs( r.value ).toFixed( 2 ) +
             " = " + Signed( r.offset + r.value ) + " of the noise; " + MLRReflectionsPercent( 100*r.share ) +
             " of this reflection stays in.";
   }

   /*
    * M11j (D162): the info box's vane sentence for the selected reflection
    * (value: its own vane amount), "" at 1.
    */
   vaneText( value )
   {
      if ( value === 1 || this.selected === null )
         return "";
      const d = this.dialog;
      if ( !MLRAdjustVanesDrawn( d.session.result, d.adjust, this.selected.sourceId, this.selected.key ) )
         return "\nIts vane value (" + value.toFixed( 2 ) + ") is not used: no vane shadows are drawn for this pattern.";
      return "\nVane shadows here: " + d.adjust.vaneStrength.toFixed( 2 ) + " \u00D7 " + value.toFixed( 2 ) + " = " +
             (d.adjust.vaneStrength*value).toFixed( 2 ) + " of the measured strength.";
   }

   /*
    * M11l (design 7.30, D179): the info box's sentence of what Analyse
    * measured of the selected reflection's vane shadows (a: its analysis
    * row; e: its entry), and the summary's sentence for its pattern when the
    * reflections together ask for another depth; "" when not measured.
    */
   vaneMeasuredText( a, e )
   {
      if ( a === null || a.vaneMeasured === undefined )
         return "";
      let t = MLRReflVaneSentence( a.vaneMeasured, e );
      if ( a.vaneMeasured.why === "together" )
      {
         const common = this.analysis.summary.find( line => line.indexOf( "Together the reflections" ) === 0 );
         if ( common !== undefined )
            t += " " + common;
      }
      return (t.length > 0) ? "\n" + t : "";
   }

   /*
    * M11o (design 7.32, D202): the info box's sentence of what Analyse
    * measured of the selected reflection's edges (a: its analysis row; e:
    * its entry); "" when not measured.
    */
   edgesMeasuredText( a, e )
   {
      if ( a === null || a.edgesMeasured === undefined )
         return "";
      const t = MLRReflEdgeSentence( a.edgesMeasured, e );
      return (t.length > 0) ? "\n" + t : "";
   }

   /*
    * Sets fields of the selected reflection, by hand, and renders; used (D368,
    * fields null): enabled or disabled.
    */
   set( fields, used )
   {
      if ( this.selected === null )
         return;
      const d = this.dialog;
      d.adjust = (fields === null) ? MLRAdjustSetReflectionUsed( d.adjust, this.selected.sourceId, this.selected.key, used ) :
                 MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key, fields, "hand" );
      this.refreshList();
      this.enableControls( true );
      d.reflectionsChanged( (fields !== null && "nudge" in fields) ? "nudge" : "adjust" );
   }

   // -------------------------------------------------------------------------
   // The analysis and the suggestions
   // -------------------------------------------------------------------------

   /*
    * Analyse (fine: Analyse finely, the finer measurement whatever its
    * estimate; M11p, D210). Cancel stops it and leaves the values as they
    * were.
    */
   analyse( fine )
   {
      const d = this.dialog;
      if ( d.model === null || d.busy )
         return;
      // M11q (design 7.34, D218): the run log's analysis record, however it
      // ends, with what setting the suggestions changed
      d.runLog.begin( d.adjust );
      const T = new ElapsedTime;
      this.lastApplied = null;
      let an = null;
      let cancelled = false;
      try
      {
         an = this.m_Analyse( fine );
         cancelled = an === undefined;
      }
      finally
      {
         d.runLog.finish( () => MLRRunRecordAnalysis( {
            analysis: (an !== undefined) ? an : null, finely: fine === true, seconds: Math.round( 100*T.value )/100, cancelled,
            applied: this.lastApplied } ), d.adjust );
      }
   }

   /*
    * Analyse's work: returns the analysis (null when there is none),
    * undefined when cancelled.
    */
   m_Analyse( fine )
   {
      const d = this.dialog;
      const adjust = d.adjust;
      const options = (fine === true) ? { fineEdges: true } : undefined;
      let an = null;
      try
      {
         an = d.m_RunBusy( (fine === true) ? "Analysing the reflections finely" : "Analysing the reflections", "analysing",
                           "Measuring what each reflection leaves", () => d.session.analyseReflections( adjust, options ), true,
                           (fine === true && this.analysis !== null && this.analysis.fine !== undefined) ?
                           "About " + MLRFormatElapsed( this.analysis.fine.estimate ) + "." : undefined );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         this.m_ShowSummary( "Analyse was cancelled: nothing was changed." );
         return undefined;
      }
      if ( an === null )
         return null;
      this.analysis = an;
      this.applySuggestions();
      return an;
   }

   // -------------------------------------------------------------------------
   // Stacked reflections (D297, design 7.41)
   // -------------------------------------------------------------------------

   /*
    * The key (of adjust.stacks) of the pattern of a row; null for a ghost and
    * for a pattern already drawn at several places.
    */
   stackKey( row )
   {
      if ( row.kind !== "disc" || (row.lattice.copies !== undefined && row.lattice.copies !== null && row.lattice.copies.length > 0) )
         return null;
      return MLRAdjustLadderKey( row.lattice, row.sourceId );
   }

   /*
    * The pattern Find stacked reflections looks in: the selected
    * reflection's, else the only one; null when there is none to name.
    */
   stackPattern()
   {
      if ( this.selected !== null && this.stackKey( this.selected ) !== null )
         return this.stackKey( this.selected );
      // (D357: of the source shown)
      const keys = [];
      for ( const r of this.rowsShown() )
      {
         const key = this.stackKey( r );
         if ( key !== null && !this.isColour( r ) && keys.indexOf( key ) < 0 )
            keys.push( key );
      }
      return (keys.length === 1) ? keys[0] : null;
   }

   /*
    * D356 (design 7.68): true for the row of a reflection of the filter's second
    * colour.
    */
   isColour( row )
   {
      return row !== null && row.kind === "disc" && row.lattice.colour !== undefined;
   }

   /*
    * D333 (design 7.56): the row of the pattern that Find stacked reflections
    * would measure again, as one: the detection drew it at two or more places
    * that lie on each other. The selected reflection's pattern, else the only
    * one; null when there is none, or stackPattern() has one.
    */
   twoPlaces()
   {
      if ( this.stackPattern() !== null )
         return null;
      const close = r => r.kind === "disc" && this.stackKey( r ) === null && MLRStackCopiesClose( r.lattice );
      if ( this.selected !== null && close( this.selected ) )
         return this.selected;
      const rows = this.rowsShown().filter( close );
      const key = r => MLRAdjustLadderKey( r.lattice, r.sourceId );
      return (rows.length > 0 && rows.every( r => key( r ) === key( rows[0] ) )) ? rows[0] : null;
   }

   /*
    * D333: the image measured again with that pattern at one place. Returns
    * its key, or null when the search was cancelled or found it no more.
    */
   m_MeasureAsOne( row )
   {
      const d = this.dialog;
      const key = MLRAdjustLadderKey( row.lattice, row.sourceId );
      d.session.options.asOne = true;
      d.m_DetectHow = "asOne";
      try
      {
         if ( !this.m_DetectAlone() )
            return null;
      }
      finally
      {
         d.m_DetectHow = null;
         d.session.options.asOne = false;
      }
      const again = this.rows.find( r => this.stackKey( r ) === key ) || this.rows.find( r => this.stackKey( r ) !== null && r.sourceId === row.sourceId );
      if ( again === undefined )
         return null;
      this.select( again );
      return this.stackKey( again );
   }

   /*
    * D348: a detection inside the search for stacked reflections: no fit of
    * the edges by itself after it, the search does that.
    */
   m_DetectAlone()
   {
      const d = this.dialog;
      d.m_FitNoEdges = true;
      try
      {
         return d.runDetection();
      }
      finally
      {
         d.m_FitNoEdges = false;
      }
   }

   /*
    * The stack found in the pattern of a row (adjust.stacks), or null;
    * ticked: only when the row's reflection is drawn so.
    */
   stackOf( row, ticked )
   {
      const key = this.stackKey( row );
      const e = (key !== null) ? (this.dialog.adjust.stacks || {})[key] : undefined;
      return (e !== undefined && (ticked !== true || e.orders.indexOf( row.m + "," + row.n ) >= 0)) ? e : null;
   }

   /*
    * The info box's sentence on the selected reflection: drawn as stacked
    * donuts, and what the search measured on it.
    */
   stackedText()
   {
      const e = this.stackOf( this.selected, false );
      if ( e === null )
         return "";
      const on = this.stackOf( this.selected, true ) !== null;
      const fitted = e.edges !== undefined;
      const found = (fitted ? this.edgesFound : this.stackFound)[this.stackKey( this.selected )];
      const row = (found !== undefined && found.found) ? found.rows.find( q => q.order === this.selected.m + "," + this.selected.n ) : undefined;
      const measured = (found === undefined || !found.found) ? "" :
                       ((row === undefined) ? " It could not be measured on its own." :
                                              (row.ticked ? " Its edges fit better this way." :
                                                            " Its edges do not clearly fit better this way: judge it by eye.") +
                                              // D324
                                              ((fitted && row.sigma >= 0.005) ? " Its light is known to about \u00B1" + (100*Math.min( row.sigma, 1 )).toFixed( 0 ) + " %" +
                                                 ((row.sigma > MLR_STACK_DOUBT_MUCH) ? ": check its Amount by eye." : ".") : ""));
      // D306: one donut with fitted edges
      if ( e.copies.length === 1 )
         return "\n" + (on ? "Fitted edges: drawn with " + MLRStackEdgesSizes( e ) + "." : "Drawn without the edges that were fitted in this pattern.") +
                measured;
      return "\n" + (on ? "Stacked: drawn as " + e.copies.length + " donuts (" + e.copies.map( c => (100*c[2]).toFixed( 0 ) + " %" ).join( ", " ) +
                          " of the light)" + (fitted ? ", with fitted edges: " + MLRStackEdgesSizes( e ) : "") + "." :
                          "Not stacked: drawn as one donut, though stacked donuts were found in this pattern.") + measured;
   }

   /*
    * D300: the info box's sentence on the selected reflection's own Blur
    * (value): the donuts' outer edge as measured and as drawn; "" at 0.
    */
   blurText( value )
   {
      if ( value === undefined || value === 0 )
         return "";
      const Signed = ((value > 0) ? "+" : "-") + Math.abs( value ).toFixed( 2 );
      if ( this.stackOf( this.selected, true ) === null )
         return "\nIts blur (" + Signed + ") is not used: it is not drawn as stacked donuts or with fitted edges.";
      const L = MLRAdjustLattice( this.selected.lattice, this.dialog.adjust, this.selected.sourceId, this.stackOf( this.selected, true ) );
      const Px = l => Math.round( (l.edgeWidth > 0) ? l.edgeWidth : 0 );
      return "\nBlur " + Signed + ": the " + ((this.stackOf( this.selected, true ).copies.length > 1) ? "donuts' outer edges are" : "outer edge is") +
             " drawn " + Px( MLRStackBlurred( L, value ) ) + " px wide; measured, " +
             ((this.stackOf( this.selected, true ).copies.length > 1) ? "they are " : "it is ") + Px( L ) + " px.";
   }

   /*
    * The tick Stacked of the selected reflection. The first tick on a pattern
    * searches it (findStacked()); the ticked reflection is then drawn so also
    * when the search did not choose it. Returns the search's result, null
    * when there was none.
    */
   setStacked( on )
   {
      let search = null;
      const r = this.selected;
      const key = (r !== null) ? this.stackKey( r ) : null;
      const d = this.dialog;
      if ( key !== null && d.model !== null && !d.busy )
      {
         if ( on && this.stackOf( r, false ) === null )
            search = this.findStacked();
         if ( this.stackOf( r, false ) !== null && (this.stackOf( r, true ) !== null) !== on )
         {
            d.adjust = MLRAdjustTickStack( d.adjust, key, r.m + "," + r.n, on );
            this.refreshList();
            d.reflectionsChanged( "adjust" );
         }
      }
      this.refreshControls();
      return search;
   }

   /*
    * D306: what was found belongs to an earlier fit of the pattern.
    */
   forgetFound()
   {
      this.stackFound = {};
      this.withExposures = {};
      this.edgesFound = {};
      this.edgesBefore = {};
   }

   /*
    * D306: the entry of a pattern (adjust.stacks) when its edges were fitted,
    * else null.
    */
   edgesOf( key )
   {
      const e = (key !== null) ? (this.dialog.adjust.stacks || {})[key] : undefined;
      return (e !== undefined && e.edges !== undefined) ? e : null;
   }

   /*
    * Says text in the summary, in lines: all of it, or shown alone (then all in
    * the tooltip and the info box).
    */
   m_Tell( text, shown )
   {
      this.told = text;
      this.dialog.runLog.said( this.dialog.withoutNames( text ), "reflections" );
      this.m_ShowSummary( (shown !== undefined) ? shown : text );
      this.summary.toolTip = MLRTip( text );
   }

   /*
    * D454: the summary's text in lines that fit the panel, with room for all of
    * them: the list below moves down. (The label does not wrap by itself: it
    * would claim the height of its longest text, D297.) summaryText: the text
    * without the breaks.
    */
   m_ShowSummary( text )
   {
      this.summaryText = text;
      const font = this.summary.font;
      const lines = MLRWrapText( font, text, this.dialog.panel.width - this.dialog.logicalPixelsToPhysical( 4 ) );
      this.summary.text = lines.join( "\n" );
      this.summary.setMinHeight( lines.length*font.lineSpacing );
      this.m_LayOut();
   }

   /*
    * The panel laid out again after a change of this section's height.
    */
   m_LayOut()
   {
      if ( this.section.visible )
         this.dialog.m_PanelLayout( true );
   }

   /*
    * D306, D307 (design 7.45): the edges of pattern key fitted, drawn from
    * adjust, on a copy without its stars when there is a tool for it; what is
    * found is set on the dialog's adjust. Returns MLRFitEdges()'s result with
    * starless (true: without the stars); undefined when cancelled, null when
    * there was nothing to do. exposures (D431): MLRFindExposures()'s result, or
    * true: MLRSession.fitEdges() reads them; null then when they do not tell.
    * start (D466): the stacked donuts MLRFitStack() was not sure of: fitted so
    * and as single ones; when they are not better, nothing is changed.
    */
   m_FitEdges( key, adjust, note, exposures, start )
   {
      const d = this.dialog;
      let found = null;
      try
      {
         const planes = d.starlessPlanes();
         found = d.m_RunBusy( "Fitting the edges of the reflections", "fitting", "Finding where the edges are and how the light changes round them",
                              () => d.session.fitEdges( adjust, Object.assign( { key, planes }, (exposures !== undefined) ? { exposures } : {},
                                                                                (start !== undefined) ? { start } : {} ) ),
                              true, note || "Usually well under a minute." );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         return undefined;
      }
      if ( found === null )
         return null;
      if ( start !== undefined && !found.found )
         return found;
      this.edgesFound[key] = found;
      if ( found.found )
      {
         const before = (adjust.stacks || {})[key];
         d.adjust = MLRApplyStack( adjust, found, d.session.result );
         this.edgesBefore[key] = { fitted: JSON.stringify( d.adjust.stacks[key].edges ), entry: (before !== undefined) ? before : null,
                                   // the reflections whose suggestions the fit replaces: as they were, as they are
                                   reflections: this.rows.filter( r => this.stackKey( r ) === key ).map( r =>
                                      [ r.sourceId, r.key ].concat( [ adjust, d.adjust ].map( a =>
                                         JSON.stringify( ((a.reflections || {})[r.sourceId] || {})[r.key] || null ) ) ) )
                                      .filter( q => q[2] !== q[3] ) };
         this.m_ForgetRecommended( key, found.stack.orders );
         // D356: the second colour of the filter, with the pattern's own out
         // of the way
         found.colour = this.m_FitColour( key );
      }
      return found;
   }

   /*
    * D356 (design 7.68): the second colour of pattern key looked for, or made
    * again, and set on the dialog's adjust; t: the one a click gave. Returns
    * MLRColourFind()'s result; null when cancelled (nothing is changed).
    */
   m_FitColour( key, t )
   {
      const d = this.dialog;
      const adjust = d.adjust;
      let found = null;
      try
      {
         const planes = d.starlessPlanes();
         found = d.m_RunBusy( "Looking for a second colour", "fitting", "Looking for fainter reflections of a second colour of the filter",
                              () => d.session.fitColour( adjust, Object.assign( { key, planes }, (t !== undefined) ? { t } : {} ) ), true,
                              "Seconds when there is none, about half a minute when there is." );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         return null;
      }
      if ( found !== null )
         d.adjust = found.adjust;
      return found;
   }

   // -------------------------------------------------------------------------
   // The fit right after a detection (D348, design 7.62)
   // -------------------------------------------------------------------------

   /*
    * A detection has ended, and the edges of its patterns are fitted next
    * (fitAfterDetection()). saved, factor: as MLRAdjustKeepReflections() has
    * them. What the last detection had fitted is kept aside where the pattern
    * is found again: it says which reflections were ticked by hand since.
    */
   startAutomatic( saved, factor )
   {
      const d = this.dialog;
      const stacks = {};
      for ( const key in this.automatic )
         stacks[key] = this.automatic[key].entry;
      this.automaticColour = {};
      this.m_Carried = (Object.keys( stacks ).length > 0) ?
                       MLRAdjustKeepStacks( MLRNewAdjust( { stacks } ), saved, d.session.result, factor, true ).adjust.stacks || {} : {};
      this.automatic = {};
      this.undone = {};
      this.automaticLeft = {};
      this.automaticState = "running";
   }

   /*
    * The edges of every pattern of MLRAutoEdgesKeys() fitted, one after
    * another, and the preview, the list and the status line with them. given:
    * the loaded settings the detection started from, or null. Cancel keeps
    * the detection, and what was fitted before it.
    */
   fitAfterDetection( given )
   {
      const d = this.dialog;
      const result = d.session.result;
      const told = [];
      let state = "done";
      try
      {
         for ( const key of MLRAutoEdgesKeys( result, d.adjust, given ) )
         {
            const found = this.fitPattern( key );
            if ( found === undefined )
            {
               state = "cancelled";
               break;
            }
            if ( found !== null )
               told.push( [ key, this.m_EdgesText( found ) ] );
            if ( found !== null && !found.found )
               this.automaticLeft[key] = MLRStackEdgesText( found );
         }
      }
      catch ( x )
      {
         // the detection stands without them
         state = String( x );
         d.runLog.fault( x, "fitAfterDetection" );
         console.warningln( "<end><cbr>MLR: the fit of the edges failed: " + state );
      }
      // what the pattern came with: from the loaded settings, or from the
      // last detection when this fit was cancelled
      for ( const p of MLRStackPatterns( result, d.adjust ) )
      {
         const e = (d.adjust.stacks || {})[p.key];
         // D356: the second colours that were found
         if ( p.lattice.colour !== undefined )
         {
            const own = MLRAdjustColour( d.adjust, p.sourceId );
            if ( own !== null && own.colour.by === "found" && this.automatic[p.key] === undefined )
            {
               this.automaticColour[p.sourceId] = own;
               if ( e !== undefined )
                  this.automatic[p.key] = { entry: e, found: undefined };
            }
            continue;
         }
         if ( this.automatic[p.key] === undefined && e !== undefined && e.edges !== undefined && e.copies.length < 2 )
            this.automatic[p.key] = { entry: e, found: undefined };
         // stacked donuts, fitted again: Reset all goes back to the single ones
         else if ( this.automatic[p.key] === undefined && e !== undefined && this.m_Carried[p.key] !== undefined )
            this.automatic[p.key] = { entry: this.m_Carried[p.key], found: undefined };
      }
      this.m_Carried = {};
      this.automaticState = state;
      if ( state === "cancelled" )
         told.push( [ "", "The fit of the edges was cancelled: Fit edges does it." ] );
      else if ( state !== "done" )
         told.push( [ "", "The edges could not be fitted: the reflections are drawn as detected. Press Report a problem... so that it can be looked into." ] );
      if ( told.length > 0 )
         this.m_Tell( told.map( q => ((told.length > 1 && q[0].length > 0) ? q[0] + ": " : "") + q[1] ).join( " " ) );
      this.automaticText = this.told;
      if ( Object.keys( this.automatic ).length > 0 )
         d.model.setFitted( this.withAutomatic( MLRNewAdjust( {} ) ) );
      this.fill();
      d.m_FillSources();
      d.reflectionsChanged( "adjust" );
   }

   /*
    * D357: the edges of the patterns that have none yet (a source enabled, a
    * star added, a pattern drawn by hand), as after a detection; not where they
    * were taken off by hand or could not be fitted before.
    */
   fitMissing()
   {
      const d = this.dialog;
      if ( !d.fitsEdges || d.session.result === null )
         return;
      const given = { adjust: d.adjust, edges: { not: (this.undoneKeys() || []).concat( Object.keys( this.automaticLeft ) ) } };
      if ( MLRAutoEdgesKeys( d.session.result, d.adjust, given ).length === 0 )
         return;
      this.automaticState = "running";
      this.fitAfterDetection( given );
   }

   /*
    * One pattern's fit after a detection, from its reflections as they are
    * drawn without an earlier one. A reflection ticked or unticked by hand
    * since then stays so. Returns m_FitEdges()'s result.
    */
   fitPattern( key )
   {
      const d = this.dialog;
      const was = (d.adjust.stacks || {})[key];
      // D431: what the exposures gave is fitted with them again, or stays: the
      // image alone does not give it
      const placed = was !== undefined && MLRStackLightDiffers( was );
      if ( placed && !d.exposuresThere() )
         return null;
      const kept = d.adjust;
      const base = placed ? MLRAdjustSetStack( d.adjust, key, null ) : MLRAdjustWithoutFittedEdges( d.adjust, key );
      const found = this.m_FitEdges( key, base, "About a minute on a full-size master" + (placed ? ", a few with the exposures" : "") +
                                     ". Cancel keeps the reflections as they were detected.", placed ? true : undefined );
      if ( found === undefined || found === null )
         return found;
      if ( placed )
      {
         if ( found.found )
            this.withExposures[key] = true;
         else
            d.adjust = kept;
         return found;
      }
      if ( !found.found )
      {
         // (D356: a second colour lies where the fitted edges say)
         const colour = MLRAdjustColour( base, key );
         d.adjust = (colour !== null && colour.colour.by === "found") ? MLRAdjustSetColour( base, key, null ) : base;
         return found;
      }
      const entry = d.adjust.stacks[key];
      if ( entry.copies.length < 2 )
         this.automatic[key] = { entry, found };
      const last = this.m_Carried[key];
      if ( was !== undefined && last !== undefined && JSON.stringify( was.edges ) === JSON.stringify( last.edges ) )
         for ( const order of was.orders.concat( last.orders ) )
         {
            const on = was.orders.indexOf( order ) >= 0;
            if ( on !== (last.orders.indexOf( order ) >= 0) && (!on || entry.edges.orders[order] !== undefined) )
               d.adjust = MLRAdjustTickStack( d.adjust, key, order, on );
         }
      return found;
   }

   /*
    * adjust with the fitted edges of the detection, for its patterns that are
    * still there, in place of any stacks it has: what Reset goes back to.
    */
   withAutomatic( adjust )
   {
      const f = JSON.parse( MLRAdjustToJSON( adjust ) );
      delete f.stacks;
      let a = MLRNewAdjust( f );
      // D356: with their second colours, and none that a hand set
      for ( const id of new Set( Object.keys( a.colours || {} ).concat( Object.keys( this.automaticColour ) ) ) )
         a = MLRAdjustTakeColour( a, id, this.automaticColour[id] || null );
      if ( Object.keys( this.automatic ).length > 0 )
         for ( const p of MLRStackPatterns( this.dialog.session.result, a ) )
            if ( !p.copies && this.automatic[p.key] !== undefined )
               a = MLRAdjustSetStack( a, p.key, this.automatic[p.key].entry );
      return a;
   }

   /*
    * Loaded settings (given: MLRAutoEdgesKeys()'s) on the detection in hand:
    * its own fitted edges for the patterns of which they have none.
    */
   fillAutomatic( adjust, given )
   {
      let a = adjust;
      for ( const key of MLRAutoEdgesKeys( this.dialog.session.result, adjust, given ) )
         if ( this.automatic[key] !== undefined )
         {
            a = MLRAdjustSetStack( a, key, this.automatic[key].entry );
            if ( this.automaticColour[key] !== undefined && MLRAdjustColour( a, key ) === null )
               a = MLRAdjustTakeColour( a, key, this.automaticColour[key] );
         }
      return a;
   }

   /*
    * True when the stacks of the dialog's adjust are not what the detection
    * gave.
    */
   m_StacksChanged()
   {
      const now = this.dialog.adjust.stacks || {};
      const own = this.withAutomatic( this.dialog.adjust ).stacks || {};
      const keys = Object.keys( now );
      return keys.length !== Object.keys( own ).length || keys.some( k => JSON.stringify( now[k] ) !== JSON.stringify( own[k] ) );
   }

   /*
    * The reflections added by hand, and (D356) those of a second colour that
    * are not as the detection found them.
    */
   placesChanged()
   {
      const adjust = this.dialog.adjust;
      let n = 0;
      for ( const key of new Set( Object.keys( adjust.places || {} ).concat( Object.keys( this.automaticColour ).map( id => id + "#2" ) ) ) )
      {
         const now = (adjust.places || {})[key] || {};
         const own = (key.slice( -2 ) === "#2") ? this.automaticColour[key.slice( 0, -2 )] : undefined;
         const was = (own !== undefined) ? own.places : {};
         n += Object.keys( now ).filter( o => was[o] === undefined ).length + Object.keys( was ).filter( o => now[o] === undefined ).length;
      }
      return n;
   }

   /*
    * What Undo fit, the info box and the run log know of the fits, back to
    * the detection's.
    */
   restoreFound()
   {
      for ( const key in this.automatic )
      {
         delete this.edgesBefore[key];
         if ( this.automatic[key].found !== undefined )
            this.edgesFound[key] = this.automatic[key].found;
         else
            delete this.edgesFound[key];
      }
   }

   /*
    * The status line's sentences on that fit: [] while it runs, and without
    * one.
    */
   automaticLines()
   {
      const out = [];
      const stacks = this.dialog.adjust.stacks || {};
      for ( const p of MLRStackPatterns( this.dialog.session.result, this.dialog.adjust ) )
      {
         const a = this.automatic[p.key];
         const left = this.automaticLeft[p.key];
         if ( left !== undefined && stacks[p.key] === undefined )
            out.push( p.key + ": " + left.charAt( 0 ).toLowerCase() + left.slice( 1 ) );
         if ( a === undefined || stacks[p.key] === undefined || stacks[p.key].edges === undefined || stacks[p.key].copies.length > 1 )
            continue;
         if ( p.lattice.colour !== undefined )
         {
            const count = Object.keys( (this.dialog.adjust.places || {})[p.key] || {} ).length;
            out.push( p.sourceId + ": " + count + " of these reflections (" + p.sourceId + " b) belong to a second colour that the filter reflects: a grid " +
                      (100*p.lattice.colour).toFixed( 0 ) + " % as wide." );
            continue;
         }
         const rows = (a.found !== undefined) ? a.found.rows : null;
         out.push( p.key + ": the edges of its reflections are fitted" +
                   ((rows !== null) ? ": " + rows.filter( q => q.ticked ).length + " of " + rows.length + " measured reflections come off better this way" : "") + "." );
      }
      if ( this.automaticState === "cancelled" )
         out.push( "The fit of the edges was cancelled: press Fit edges (under Adjust Individual Reflections) to do it." );
      else if ( [ "", "running", "done" ].indexOf( this.automaticState ) < 0 )
         out.push( "The edges of the reflections could not be fitted (the Process Console says why): they are drawn as detected." );
      return out;
   }

   /*
    * The reflections whose tick Fitted edges differs from the detection's.
    */
   ticksChanged()
   {
      let n = 0;
      for ( const key in this.automatic )
      {
         const e = (this.dialog.adjust.stacks || {})[key];
         const own = this.automatic[key].entry;
         if ( e !== undefined && JSON.stringify( e.edges ) === JSON.stringify( own.edges ) )
            n += e.orders.filter( o => own.orders.indexOf( o ) < 0 ).length + own.orders.filter( o => e.orders.indexOf( o ) < 0 ).length;
      }
      return n;
   }

   /*
    * The patterns whose fitted edges were taken away by hand, for the
    * parameter "edges" (MLREdgesParameterText()); null when the fit does not
    * run by itself.
    */
   undoneKeys()
   {
      return this.dialog.fitsEdges ? Object.keys( this.undone ).filter( key => this.edgesOf( key ) === null ) : null;
   }

   /*
    * What Analyse set on the edges of one donut is not that of a stack or of
    * fitted edges.
    */
   m_ForgetRecommended( key, orders )
   {
      for ( const r of this.rows )
         if ( this.stackKey( r ) === key && orders.indexOf( r.m + "," + r.n ) >= 0 )
            delete this.recommended[r.sourceId + "/" + r.key];
   }

   /*
    * Fit edges, or Undo fit when the pattern (the selected reflection's, or
    * the only one) has fitted edges: it is then drawn as before them. Returns
    * m_FitEdges()'s result, { key, undone: true } after Undo.
    */
   fitEdges()
   {
      const d = this.dialog;
      const key = this.stackPattern();
      if ( d.model === null || d.busy )
         return null;
      if ( key === null )
      {
         // D333: a pattern at two places: its stack, whose edges are then fitted
         const r = (this.twoPlaces() !== null) ? this.findStacked() : null;
         return (r !== null && r !== undefined && r.fit !== undefined) ? r.fit : null;
      }
      const now = this.edgesOf( key );
      let found = null;
      if ( key.slice( -2 ) === "#2" && this.isColour( this.selected ) )
      {
         // D356: the second colour comes off as a whole
         const id = this.selected.sourceId;
         d.adjust = MLRAdjustSetColour( d.adjust, id, null );
         delete this.automatic[key];
         delete this.automaticColour[id];
         this.select( null );
         this.m_Tell( "The reflections of the second colour were taken off: what lies there stays in the image. Undo fit, then Fit edges, looks for them again." );
         found = { key, undone: true };
      }
      else if ( now !== null )
      {
         const b = this.edgesBefore[key];
         let entry = null;
         if ( b !== undefined && b.fitted === JSON.stringify( now.edges ) )
            entry = b.entry;
         else if ( now.copies.length > 1 )
         {
            // from a process icon: the stack alone
            entry = Object.assign( {}, now );
            delete entry.edges;
         }
         d.adjust = MLRAdjustSetStack( d.adjust, key, null );
         if ( entry !== null )
            d.adjust = MLRAdjustSetStack( d.adjust, key, entry );
         // D356: the second colour came with the fit
         d.adjust = MLRAdjustSetColour( d.adjust, key, null );
         delete this.automatic[key + "#2"];
         delete this.automaticColour[key];
         // what Analyse had set comes back, where nothing was changed since
         if ( b !== undefined && b.fitted === JSON.stringify( now.edges ) )
         {
            const f = JSON.parse( MLRAdjustToJSON( d.adjust ) );
            f.reflections = f.reflections || {};
            for ( const [ id, name, was, is ] of b.reflections )
               if ( JSON.stringify( (f.reflections[id] || {})[name] || null ) === is )
               {
                  f.reflections[id] = f.reflections[id] || {};
                  f.reflections[id][name] = JSON.parse( was ) || {};
               }
            d.adjust = MLRNewAdjust( f );
         }
         delete this.edgesBefore[key];
         delete this.edgesFound[key];
         // D348: Reset does not bring them back
         if ( now.copies.length < 2 )
            delete this.automatic[key];
         this.undone[key] = true;
         this.m_Tell( "The fitted edges were taken away: the reflections are drawn as before." );
         found = { key, undone: true };
      }
      else
      {
         // D431: as they were fitted before Undo fit: with the exposures
         found = (this.withExposures[key] === true) ? this.m_FitEdges( key, d.adjust, "A minute or two: all places are fitted together.", true ) : null;
         if ( found === null )
            found = this.m_FitEdges( key, d.adjust );
         if ( found === undefined )
         {
            this.m_Tell( "The fit of the edges was cancelled: nothing was changed." );
            return undefined;
         }
         if ( found === null )
            return null;
         delete this.undone[key];
         // D348: as the detection does it
         if ( d.fitsEdges && found.found && d.adjust.stacks[key].copies.length < 2 )
         {
            this.automatic[key] = { entry: d.adjust.stacks[key], found };
            const own = MLRAdjustColour( d.adjust, key );
            if ( own !== null && own.colour.by === "found" )
            {
               this.automaticColour[key] = own;
               this.automatic[key + "#2"] = { entry: own.stack, found: undefined };
            }
         }
         this.m_Tell( this.m_EdgesText( found ) );
      }
      // D319: the reflections around the star come and go with the fit
      this.fill();
      d.m_FillSources();
      d.reflectionsChanged( "adjust" );
      return found;
   }

   /*
    * The sentence on a fit of the edges; with the stars in the image, what
    * would help.
    */
   m_EdgesText( found )
   {
      const colour = MLRColourText( found.colour );
      return MLRStackText( found ) + ((colour.length > 0) ? " " + colour : "") + ((found.starless !== true && this.dialog.starTools.length === 0) ?
             " The stars were in the way: with a star removal tool installed (StarXTerminator, StarNet2) the edges fit better." : "");
   }

   /*
    * Find stacked reflections: the search on the pattern of the selected
    * reflection (or the only one), its result set and told; D306: the edges
    * of the donuts found are fitted right after it (found.fit, m_FitEdges()'s
    * result). Returns MLRFitStack()'s result; undefined when cancelled, null
    * when there was nothing to do. D431: found.exposures: the places come from
    * the exposures themselves, and the edges are fitted with their differences;
    * when that is cancelled or gives nothing, nothing is changed.
    */
   findStacked()
   {
      const d = this.dialog;
      let key = this.stackPattern();
      if ( d.model === null || d.busy )
         return null;
      // D333: a pattern drawn at two places is measured again as one first
      const two = (key === null) ? this.twoPlaces() : null;
      if ( two !== null )
         key = this.m_MeasureAsOne( two );
      if ( key === null )
         return null;
      const adjust = d.adjust;
      let found = null;
      try
      {
         found = d.m_RunBusy( "Looking for stacked reflections", "searching", "Comparing one donut with several in every reflection",
                              () => d.session.fitStack( adjust, { key } ), true,
                              d.exposuresThere() ? "The exposures are read: a minute or more, the first time." : "Up to a minute or two on a full-size master." );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         this.m_Tell( "", "The search for stacked reflections was cancelled: " +
                      ((two === null) ? "nothing was changed." : "the pattern is now drawn at one place. Detect again goes back to two.") );
         return undefined;
      }
      if ( found === null )
         return null;
      if ( two !== null && !found.found )
      {
         // no stack: the two places are the better picture of this master
         this.m_DetectAlone();
         this.m_Tell( MLRStackText( found ) + " The pattern is drawn at the places the detection found." );
         return found;
      }
      // D466: too faint for the search; where the edges lie may still tell
      const start = (!found.found && found.start !== undefined && two === null) ? found.start : null;
      if ( start !== null )
      {
         const fit = this.m_FitEdges( key, adjust, "A few minutes: these are faint, so their edges are fitted at one place and at " + start.copies.length + ".",
                                      undefined, start );
         if ( fit === undefined )
         {
            this.m_Tell( "The search for stacked reflections was cancelled: nothing was changed." );
            return undefined;
         }
         if ( fit !== null )
         {
            Object.assign( found, { found: fit.found, reason: fit.reason, stack: fit.stack, rows: fit.rows, log: fit.log, fit } );
            found.tests.faint = fit.tests;
         }
      }
      this.stackFound[key] = found;
      const x = (found.exposures !== undefined && found.found) ? found.exposures : null;
      if ( x === null && (start === null || !found.found) )
         d.adjust = MLRApplyStack( adjust, found, d.session.result );
      let text = (x === null) ? MLRStackText( found ) : "";
      if ( start !== null && found.found )
         text += " " + this.m_EdgesText( found.fit );
      else if ( x !== null )
      {
         // D431
         found.fit = this.m_FitEdges( key, MLRAdjustSetStack( adjust, key, null ), "A minute or two: all places are fitted together.", x );
         text = MLRExposuresText( x );
         if ( found.fit !== undefined && found.fit !== null && found.fit.found )
         {
            found.stack = found.fit.stack;
            this.withExposures[key] = true;
            delete this.undone[key];
            text += " " + this.m_EdgesText( found.fit );
         }
         else
         {
            // to be asked for again
            delete this.stackFound[key];
            text += (found.fit === undefined) ? " The fit of their edges was cancelled: nothing was changed." :
                                                " Nothing was changed: " + ((found.fit === null) ? "there was nothing to fit." : this.m_EdgesText( found.fit ));
         }
      }
      else if ( found.found )
      {
         this.m_ForgetRecommended( key, found.stack.orders );
         // D306: then their edges
         found.fit = this.m_FitEdges( key, d.adjust );
         text = MLRStackText( found );
         if ( found.fit === undefined )
            text += " The fit of their edges was cancelled: Fit edges does it.";
         else if ( found.fit !== null )
            text += " " + this.m_EdgesText( found.fit );
      }
      else if ( this.edgesOf( key ) === null )
         text += " Fit edges can still fit the edges of the single donuts.";
      this.m_Tell( text );
      this.fill();
      d.m_FillSources();
      d.reflectionsChanged( "adjust" );
      return found;
   }

   // -------------------------------------------------------------------------
   // Reflections added by hand (D342, design 7.60)
   // -------------------------------------------------------------------------

   /*
    * True for the row of a reflection added by hand.
    */
   isAdded( row )
   {
      if ( row === null || row.kind !== "disc" )
         return false;
      const map = (this.dialog.adjust.places || {})[MLRAdjustLadderKey( row.lattice, row.sourceId )];
      return map !== undefined && map[row.m + "," + row.n] !== undefined;
   }

   /*
    * The free places of the grids under the controls, each with its label.
    */
   m_Places()
   {
      const d = this.dialog;
      const image = d.session.view.image;
      return MLRGridPlaces( d.session.result, d.adjust, image.width, image.height ).map( p =>
         Object.assign( p, { label: p.sourceId + " " + ((p.key.slice( -2 ) === "#2") ? "b" : "") + "(" + p.order + ")" } ) );
   }

   /*
    * Add reflection (on), which shows the free places, or Done.
    */
   setAdding( on )
   {
      const d = this.dialog;
      if ( on && (d.model === null || d.busy || d.markingOn === true) )
         return;
      if ( !on && this.places === null )
         return;
      this.places = on ? this.m_Places() : null;
      if ( on && this.places.length === 0 )
      {
         this.places = null;
         this.m_Tell( "Every place of the pattern inside the image has its reflection already." );
      }
      else if ( on )
      {
         this.m_Tell( "Click a dashed ring in the image that has a reflection in it. Done ends it." );
         // the keys: Escape ends it too
         d.preview.hasFocus = true;
      }
      this.enableControls( this.selected !== null );
      d.preview.update();
   }

   /*
    * A click on the image while the places are shown: the place there, or the
    * reflection when its middle is nearer (null: to be selected as ever).
    */
   placeAt( x, y )
   {
      let best = null;
      let bestD = Infinity;
      for ( const p of (this.places || []) )
      {
         const dist = Math.hypot( x - p.x, y - p.y );
         if ( dist <= p.R && dist < bestD )
         {
            best = p;
            bestD = dist;
         }
      }
      const row = (best !== null) ? this.hit( x, y ) : null;
      if ( row !== null && row.kind === "disc" )
         for ( const c of this.geometry( row ).centres )
            if ( Math.hypot( x - c.x, y - c.y ) < bestD )
               return null;
      return best;
   }

   /*
    * Adds the reflection of a place, selects it and says what was measured;
    * the other places stay shown. Returns MLRGridAdd()'s result; undefined
    * when cancelled, null when there was nothing to do.
    */
   addPlace( place )
   {
      const d = this.dialog;
      if ( d.model === null || d.busy )
         return null;
      const adjust = d.adjust;
      let found = null;
      try
      {
         found = d.m_RunBusy( "Adding a reflection", "adding", "Measuring how bright it is",
                              () => d.session.addReflection( adjust, { key: place.key, order: place.order } ), true, "A few seconds." );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         this.m_Tell( "Nothing was added." );
         return undefined;
      }
      if ( found === null )
         return null;
      if ( found.how !== "" )
      {
         this.m_KeepEdgesBefore( place.key, place.order, true, adjust, found.adjust );
         d.adjust = found.adjust;
      }
      this.fill();
      this.places = this.m_Places();
      if ( this.places.length === 0 )
         this.places = null;
      if ( found.how !== "" )
         this.select( this.rows.find( r => r.kind === "disc" && r.sourceId === place.sourceId && r.m === place.m && r.n === place.n &&
                                           MLRAdjustLadderKey( r.lattice, r.sourceId ) === place.key ) || null );
      this.m_Tell( MLRGridAddText( place.label, found ) + (this.edgesOf( place.key ) !== null ?
                   " It took over the fitted edges of the others; Undo fit, then Fit edges, fits its own." : "") );
      d.reflectionsChanged( "adjust" );
      return found;
   }

   /*
    * D356 (design 7.68): a click at (x, y) while the places are shown, on none
    * of them: the middle of a reflection between the rings is one of a second
    * colour, which is then added with it. Returns true when it was taken for
    * one (d.adjust has it where it could be drawn).
    */
   addColour( x, y )
   {
      const d = this.dialog;
      if ( d.model === null || d.busy || this.places === null )
         return false;
      const apart = R => 0.2*R;
      for ( const p of this.places )
         if ( Math.hypot( x - p.x, y - p.y ) <= apart( p.R ) )
            return false;
      for ( const r of this.rows )
         if ( r.kind === "disc" && this.geometry( r ).centres.some( c => Math.hypot( x - c.x, y - c.y ) <= apart( r.lattice.discRadius ) ) )
            return false;
      const adjust = d.adjust;
      let best = null;
      for ( const item of d.model.plan.items )
      {
         const id = item.lattice.sourceId;
         if ( item.lattice.surface === 2 || (item.copies !== null && item.copies !== undefined) || MLRAdjustColour( adjust, id ) !== null )
            continue;
         const at = MLRColourAt( item, (adjust.stacks || {})[id], x, y );
         if ( at !== null )
            best = best || Object.assign( { key: id }, at );
      }
      if ( best === null )
         return false;
      const found = this.m_FitColour( best.key, best.t );
      if ( found === null )
         this.m_Tell( "Nothing was added." );
      else if ( !found.found )
         this.m_Tell( "Nothing was added. " + found.reason );
      else
      {
         this.fill();
         this.places = this.m_Places();
         this.select( this.rows.find( r => this.isColour( r ) && r.sourceId === best.key && r.m + "," + r.n === best.order ) || null );
         this.m_Tell( MLRColourText( found ) + " Undo add takes off the selected one, Undo colour all of them." );
         d.m_FillSources();
         d.reflectionsChanged( "adjust" );
      }
      return true;
   }

   /*
    * Undo add: the selected reflection, added by hand, off the list again.
    */
   undoAdd()
   {
      const d = this.dialog;
      const r = this.selected;
      if ( r === null || !this.isAdded( r ) || d.busy )
         return;
      const key = MLRAdjustLadderKey( r.lattice, r.sourceId );
      const order = r.m + "," + r.n;
      const now = MLRAdjustSetPlace( d.adjust, key, order, null );
      this.m_KeepEdgesBefore( key, order, false, d.adjust, now );
      d.adjust = now;
      delete this.recommended[r.sourceId + "/" + r.key];
      this.fill();
      if ( this.places !== null )
         this.places = this.m_Places();
      this.m_Tell( r.label + " was taken off again: what lies there stays in the image." );
      // (the row is gone, and with it its marks)
      this.select( null );
      d.reflectionsChanged( "adjust" );
   }

   /*
    * Undo fit still goes back to what a pattern was before its edges were
    * fitted, with a reflection added to it (on) or taken off since.
    */
   m_KeepEdgesBefore( key, order, on, was, now )
   {
      const b = this.edgesBefore[key];
      const a = (was.stacks || {})[key];
      const c = (now.stacks || {})[key];
      if ( b === undefined || a === undefined || c === undefined || b.fitted !== JSON.stringify( a.edges ) )
         return;
      b.fitted = JSON.stringify( c.edges );
      if ( b.entry !== null && b.entry.orders.length > 0 )
         b.entry = Object.assign( {}, b.entry, { orders: b.entry.orders.filter( o => o !== order ).concat( on ? [ order ] : [] ) } );
   }

   /*
    * The analysis's suggestions set as values (Analyse does this at once):
    * marked suggested, never over a hand value; what each row was given is
    * kept for Suggested; these values are the baseline of the rows' stale
    * marks.
    */
   applySuggestions()
   {
      const d = this.dialog;
      if ( this.analysis === null )
         return;
      const r = MLRApplySuggestions( d.adjust, this.analysis );
      d.adjust = r.adjust;
      this.analysisAdjust = r.adjust;
      // M11q: the counts, for the run log's analysis record
      this.lastApplied = { set: r.set, kept: r.kept, reflections: r.reflections };
      this.recommended = {};
      for ( const a of this.analysis.rows )
         if ( a.suggestion !== null && !a.stale )
            this.recommended[a.sourceId + "/" + a.key] = a.suggestion;
      const counts = this.analysis.summary[0].replace( /\bclipped\b/g, "off frame" ).replace( /\bsoft\b/g, "soft edges" );
      // M11l (D179): the vane shadows' line of the summary; M11o (D202):
      // and the edges'
      const vanes = this.analysis.summary.find( line => line.indexOf( "Vane shadows: measured" ) === 0 );
      const edges = this.analysis.summary.find( line => line.indexOf( "Edges: measured" ) === 0 );
      // M11p (D210): the finer measurement's offer
      const offer = this.analysis.summary.find( line => line.indexOf( "The finer measurement would take" ) === 0 );
      const text = counts + " " + ((r.set > 0) ? r.set + " value" + ((r.set === 1) ? "" : "s") + " set on " + r.reflections +
                   " reflection" + ((r.reflections === 1) ? "" : "s") + " (marked sugg.)" +
                   ((r.kept > 0) ? ", " + r.kept + " kept as you set them (Suggested takes the suggestion)" : "") +
                   ": select a row to review or change them." : "Nothing was set.") +
                   ((edges !== undefined) ? "\n" + edges : "") + ((offer !== undefined) ? " " + offer : "") +
                   ((vanes !== undefined) ? "\n" + vanes : "");
      this.m_Tell( [ text ].concat( this.analysis.summary.slice( 1 ) ).join( "\n" ), text );
      this.refreshList();
      this.refreshControls();
      d.reflectionsChanged( "nudge" );
   }

   clearSuggestions()
   {
      const d = this.dialog;
      const r = MLRClearSuggestions( d.adjust );
      d.adjust = r.adjust;
      this.m_ShowSummary( r.cleared + " suggested value" + ((r.cleared === 1) ? "" : "s") + " removed." );
      this.refreshList();
      this.refreshControls();
      d.reflectionsChanged( "adjust" );
   }

   /*
    * The selected reflection back to what Analyse set on it: its entry is
    * the suggestion alone, also over values set by hand.
    */
   useSuggestion()
   {
      if ( this.selected === null )
         return;
      const s = this.recommended[this.selected.sourceId + "/" + this.selected.key];
      if ( s === undefined )
         return;
      const d = this.dialog;
      // M11f (D131): its own floor level is kept (set by hand only); its
      // vane amount too, with its mark, unless the suggestion holds one
      // (M11l, D179)
      const old = this.entry();
      const f = JSON.parse( MLRAdjustToJSON( d.adjust ) );
      if ( f.reflections !== undefined && f.reflections[this.selected.sourceId] !== undefined )
         delete f.reflections[this.selected.sourceId][this.selected.key];
      d.adjust = MLRAdjustSetReflection( MLRNewAdjust( f ), this.selected.sourceId, this.selected.key, s, "suggested" );
      if ( old !== null && old.floor !== 0 )
         d.adjust = MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key, { floor: old.floor }, "hand" );
      if ( old !== null && old.vane !== 1 && s.vane === undefined )
         d.adjust = MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key, { vane: old.vane },
                                            (old.by.vane === "suggested") ? "suggested" : "hand" );
      // M11n (D192): its edge values are kept; M11o (D202): with their mark,
      // unless the suggestion holds them
      if ( old !== null && MLRReflectionsHasEdges( old ) && s.hole === undefined )
         d.adjust = MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key,
                                            { rim: old.rim, edge: old.edge, soft: old.soft, hole: old.hole },
                                            (old.by.edges === "suggested") ? "suggested" : "hand" );
      // D300: its blur too (by hand only)
      if ( old !== null && old.blur !== 0 )
         d.adjust = MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key, { blur: old.blur }, "hand" );
      // D309: and its hole's size
      if ( old !== null && old.holeSize !== 0 )
         d.adjust = MLRAdjustSetReflection( d.adjust, this.selected.sourceId, this.selected.key, { holeSize: old.holeSize }, "hand" );
      this.refreshList();
      this.refreshControls();
      d.reflectionsChanged( "nudge" );
   }

   resetOne()
   {
      if ( this.selected === null )
         return;
      const d = this.dialog;
      const f = JSON.parse( MLRAdjustToJSON( d.adjust ) );
      if ( f.reflections !== undefined && f.reflections[this.selected.sourceId] !== undefined )
         delete f.reflections[this.selected.sourceId][this.selected.key];
      d.adjust = MLRNewAdjust( f );
      // D297: and drawn as one donut; D348: with the edges the detection fitted
      const e = this.stackOf( this.selected, false );
      if ( e !== null )
      {
         const key = this.stackKey( this.selected );
         const order = this.selected.m + "," + this.selected.n;
         const own = this.automatic[key];
         d.adjust = MLRAdjustTickStack( d.adjust, key, order, own !== undefined && own.entry.orders.indexOf( order ) >= 0 &&
                                                              JSON.stringify( own.entry.edges ) === JSON.stringify( e.edges ) );
      }
      this.refreshList();
      this.refreshControls();
      d.reflectionsChanged( "adjust" );
   }

   /*
    * Every reflection back to how it was measured, and the analysis cleared
    * from the list (the owner, 2026-12-01).
    */
   resetAll()
   {
      const d = this.dialog;
      const f = JSON.parse( MLRAdjustToJSON( d.adjust ) );
      delete f.reflections;
      // D342: and those added
      delete f.places;
      // D297: the stacked ones too; D348: the edges as the detection fitted them
      d.adjust = this.withAutomatic( MLRNewAdjust( f ) );
      this.analysis = null;
      this.analysisAdjust = null;
      this.recommended = {};
      this.forgetFound();
      this.restoreFound();
      this.m_Tell( (d.adjust.stacks !== undefined) ? this.automaticText : "" );
      if ( this.places !== null )
         this.places = this.m_Places();
      this.fill();
      d.reflectionsChanged( "adjust" );
   }

   /*
    * The selected disc's amount, slope and shape to the other discs of its
    * turn class (orders that quarter turns map onto each other), each turned
    * with its disc; the nudge is not copied (design question 14). M11n
    * (question 91): the edge values too, Hole moved turned with each disc
    * (MLRAdjustClassFields()); D300: a stacked reflection's Blur to those
    * drawn so.
    */
   copyToClass()
   {
      const r = this.selected;
      if ( r === null || r.kind !== "disc" )
         return;
      const e = this.entry();
      const key = MLRInteriorTurnKey( r.m, r.n );
      const a0 = Math.atan2( r.n, r.m );
      let adjust = this.dialog.adjust;
      for ( const o of this.rows )
      {
         if ( o === r || o.kind !== "disc" || o.sourceId !== r.sourceId || o.lattice !== r.lattice ||
              MLRInteriorTurnKey( o.m, o.n ) !== key )
            continue;
         const turn = (Math.atan2( o.n, o.m ) - a0)*180/Math.PI;
         const fields = MLRAdjustClassFields( e, turn );
         // D300: the blur from stacked donuts to stacked donuts
         if ( this.stackOf( r, true ) !== null && this.stackOf( o, true ) !== null )
            fields.blur = e.blur;
         adjust = MLRAdjustSetReflection( adjust, o.sourceId, o.key, fields, "hand" );
      }
      this.dialog.adjust = adjust;
      this.refreshList();
      this.dialog.reflectionsChanged( "adjust" );
   }

   // -------------------------------------------------------------------------
   // Geometry: the centre, the size, the hit test, the handle
   // -------------------------------------------------------------------------

   /*
    * The selected reflection's centre and radius in the image, as the
    * current controls draw it: { x, y, R, eps, centres (every copy), vanes
    * (M10d: the shadows as the vane controls set them, or null) }; D306: of
    * a disc with fitted edges, its donut (align: where its hole is).
    */
   geometry( row )
   {
      const d = this.dialog;
      const e = MLRAdjustReflection( d.adjust, row.sourceId, row.key );
      const dx = (e !== null) ? e.nudge[0] : 0;
      const dy = (e !== null) ? e.nudge[1] : 0;
      if ( row.kind === "ghost" )
      {
         const g = MLRAdjustGhostChannel( row.ghost, 0, d.adjust, row.sourceId );
         return { x: g.cx, y: g.cy, R: g.R, eps: g.epsilon || 0, centres: [ { x: g.cx, y: g.cy } ],
                  vanes: (g.vanes !== null && g.vanes !== undefined) ? g.vanes : null };
      }
      const stack = this.stackOf( row, true );
      const E = (stack !== null) ? MLRStackOrder( stack, row.m + "," + row.n ) : null;
      const fitted = E !== null && E.own !== undefined;
      const L = fitted ? MLRAdjustLattice( row.lattice, d.adjust, row.sourceId, E ) : MLRAdjustLattice( row.lattice, d.adjust, row.sourceId );
      const at = fitted ? E.own.at : [ 0, 0 ];
      const geometry = MLRLatticeGeometry( L );
      const centres = [];
      const copies = MLRLatticeCopyCentres( L.patternCentre.x, L.patternCentre.y, L.copies ) ||
                     [ { cx: L.patternCentre.x, cy: L.patternCentre.y } ];
      for ( const c of copies )
      {
         const star = MLRStarForPatternCentre( L.star.x, L.star.y, c.cx, c.cy, L.K );
         const o = MLROrderDirection( row.m, row.n, geometry.s, star.a0, star.b0, geometry.phi );
         const z = Math.sqrt( Math.max( 1e-9, 1 - o.a*o.a - o.b*o.b ) );
         centres.push( { x: star.x + L.K*o.a/z + dx + at[0], y: star.y + L.K*o.b/z + dy + at[1] } );
      }
      return { x: centres[0].x, y: centres[0].y, R: L.discRadius, eps: L.epsilon || 0, centres,
               align: fitted ? MLRAlignOf( geometry, row.m, row.n ) : null,
               vanes: (L.vanes !== null && L.vanes !== undefined) ? L.vanes : null,
               // M10f (D86): the arms where the fit placed them
               lines: MLRVaneLinesDrawn( L, row.m, row.n ) };
   }

   /*
    * The reflection whose disc holds the image point (x, y): of several, the
    * one with the nearest centre; null for none.
    */
   hit( x, y )
   {
      let best = null;
      let bestD = Infinity;
      for ( const r of this.rows )
      {
         const g = this.geometry( r );
         for ( const c of g.centres )
         {
            const dist = Math.hypot( x - c.x, y - c.y );
            if ( dist <= g.R && dist < bestD )
            {
               bestD = dist;
               best = r;
            }
         }
      }
      return best;
   }

   /*
    * The reference arrow of the Direction slider (the owner, 2026-12-01):
    * through the selected reflection's centre along the side that gets
    * more, as long behind it as the reflection is far from the image's
    * centre, so that its far end reaches the centre when it points straight
    * out. { x, y, angle, back, ahead } (image px), or null.
    */
   directionArrow()
   {
      if ( this.selected === null )
         return null;
      const g = this.geometry( this.selected );
      const e = this.entry();
      if ( g === null || e === null )
         return null;
      const view = this.dialog.session.view.image;
      const cx = (view.width - 1)/2;
      const cy = (view.height - 1)/2;
      const reach = Math.max( 2*g.R, Math.hypot( g.x - cx, g.y - cy ) );
      const angle = (e.slopeAngle + ((e.slope < 0) ? 180 : 0))*Math.PI/180;
      return { x: g.x, y: g.y, angle, back: reach, ahead: Math.max( 1.5*g.R, 0.25*reach ) };
   }

   /*
    * M10d (D47): the vane shadows of a reflection (g: its geometry()), each
    * the two sides of the strip on both arms, from the hole to the rim:
    * [ { angle, half, from, to, offsets } ], [] without any.
    */
   vaneStrips( g )
   {
      if ( g.vanes === null )
         return [];
      const lines = (g.lines !== undefined) ? g.lines : null;
      // D292: the lines' distance from the middle
      const beside = MLRVaneOffsets( g.vanes );
      return g.vanes.anglesDeg.map( ( a, q ) => ( {
         angle: a*Math.PI/180, half: ((lines !== null) ? lines.half : g.vanes.width)*g.R, from: g.eps*g.R, to: g.R,
         // M10f: each arm's offset, px (arm +1 along the line's direction, arm -1 the other)
         offsets: (lines !== null) ? [ lines.t0[2*q]*g.R, lines.t0[2*q + 1]*g.R ] :
                  ((beside[q] !== 0) ? [ beside[q]*g.R, beside[q]*g.R ] : null) } ) );
   }

   /*
    * The preview handle of the selected reflection: its rings, a square at
    * its centre and the slope arrow; its part is the reflection's nudge.
    */
   handle()
   {
      if ( this.selected === null || !this.isOpen() )
         return null;
      const g = this.geometry( this.selected );
      const e = this.entry();
      // M11n (D192): the outer edge and the hole where Outer edge, Hole size
      // (D309) and Hole moved put them, held as the renderer holds them
      const a = MLRAlignWithOwn( (g.align !== undefined) ? g.align : null, e.edge, e.hole[0], e.hole[1], g.R, g.eps, e.holeSize );
      const rings = [ { R: g.R*(1 + a.outer[0]) } ];
      if ( g.eps > 0 )
         rings.push( { R: (g.eps + a.hole[0])*g.R, dx: a.hole[1]*g.R, dy: a.hole[2]*g.R } );
      const vanes = this.vaneStrips( g );
      return { key: "reflection:" + this.selected.sourceId + ":" + this.selected.key, kind: "reflection",
               // D368: one that is disabled does not move
               fixed: this.isOff( this.selected ),
               sourceId: this.selected.sourceId, part: "reflection", reflection: this.selected, x: g.x, y: g.y,
               colour: 0xffffffff, label: this.selected.label, rings, vanes,
               arrow: (e.slope !== 0) ? { angle: (e.slopeAngle + ((e.slope < 0) ? 180 : 0))*Math.PI/180,
                                          length: Math.abs( e.slope )*g.R } : null };
   }
};

/*
 * D368: whether a filled entry has a value of its own besides being disabled.
 */
function MLRReflectionsHasValues( e )
{
   return Object.keys( MLR_REFLECTION_FIELDS ).some( k => k !== "off" && k !== "on" && e[k] !== undefined && e[k] !== MLR_REFLECTION_FIELDS[k][2] ) ||
          e.nudge[0] !== 0 || e.nudge[1] !== 0 || (e.hole !== undefined && (e.hole[0] !== 0 || e.hole[1] !== 0));
}

/*
 * A suggestion in a few words, for the list ("!" after a shape).
 */
function MLRReflectionsSuggestionText( s )
{
   const parts = [];
   if ( s.amount !== undefined )
      parts.push( "amount " + s.amount.toFixed( 2 ) );
   if ( s.slope !== undefined )
      parts.push( "slope " + s.slope.toFixed( 2 ) );
   if ( s.bowl !== undefined || s.saddle !== undefined )
      parts.push( "shape !" );
   if ( s.nudge !== undefined )
      parts.push( "move " + s.nudge[0].toFixed( 1 ) + ", " + s.nudge[1].toFixed( 1 ) );
   // M11l (design 7.30, D179)
   if ( s.vane !== undefined )
      parts.push( "vanes " + s.vane.toFixed( 2 ) );
   // M11o (design 7.32, D202): the edge values, as the report names them
   if ( s.hole !== undefined && MLRAdjustEdgesText( s ).length > 0 )
      parts.push( MLRAdjustEdgesText( s ) );
   return parts.join( ", " );
}

/*
 * An analysis verdict in plain words for the list (the list's tooltip says
 * what each means).
 */
function MLRReflectionsVerdictText( verdict )
{
   switch ( verdict )
   {
   case "ok":
      return "-";
   case "clipped":
      return "off frame";
   case "soft":
      return "soft edges";
   default:
      return verdict;
   }
}

/*
 * Angles shown about 0 (the owner, 2026-12-01): a stored angle in
 * [0, period) is shown in (-period/2, period/2], and back.
 */
function MLRReflectionsShownAngle( a, period )
{
   return (a > period/2) ? a - period : a;
}

function MLRReflectionsStoredAngle( v, period )
{
   return ((Math.round( v ) % period) + period) % period;
}

function MLRReflectionsPercent( v )
{
   return (v === v && v !== undefined) ? Math.round( v ) + " %" : "-";
}

/*
 * M11n (D192), D309: true when a filled entry (MLRAdjustReflection()) holds an
 * edge value.
 */
function MLRReflectionsHasEdges( e )
{
   return e !== null && e !== undefined &&
          ((e.rim !== undefined && e.rim !== 0) || (e.edge !== undefined && e.edge !== 0) || (e.soft !== undefined && e.soft !== 0) ||
           (e.hole !== undefined && (e.hole[0] !== 0 || e.hole[1] !== 0)) || (e.holeSize !== undefined && e.holeSize !== 0));
}

/*
 * M11q (design 7.34): the selected reflection as the run log names it.
 */
function MLRReflectionsLogInfo( panel )
{
   const r = panel.selected;
   return (r !== null && r !== undefined) ? { source: r.sourceId, key: r.key, label: r.label } : null;
}

/*
 * D297: a search for stacked reflections in the run log: its result without
 * the text, for tuning the thresholds later.
 */
function MLRReflectionsStackLogInfo( found )
{
   if ( found === undefined )
      return { cancelled: true };
   if ( found === null )
      return false;
   // D306: Undo fit
   if ( found.undone === true )
      return { key: found.key, undone: true };
   return { key: found.key, found: found.found, reason: found.reason, tests: found.tests, stack: found.stack, vanes: found.vanes, log: found.log,
            rows: found.rows.map( q => ( { order: q.order, gain: Math.round( q.gain ), ticked: q.ticked } ) ),
            // D306: the fit of the edges
            around: found.centre, colour: MLRReflectionsColourLogInfo( found.colour ),
            starless: found.starless, took: MLROption( found, "took", null ), fit: (found.edges !== true && found.found) ? MLRReflectionsStackLogInfo( found.fit ) : undefined,
            // D431: numbers only
            exposures: (found.exposures !== undefined) ? { groups: found.exposures.groups, used: found.exposures.used, refused: found.exposures.refused,
                                                           error: found.exposures.error, together: found.exposures.together } : undefined };
}

/*
 * D356: the search for a second colour in the run log.
 */
function MLRReflectionsColourLogInfo( found )
{
   if ( found === undefined || found === null )
      return found;
   const s = found.search;
   return { found: found.found, reason: found.reason, t: found.found ? Number( found.t.toFixed( 4 ) ) : undefined,
            search: (s !== null) ? { t: s.t, z: s.z, ratio: s.ratio, rest: s.rest } : null, orders: found.orders, usual: found.usual, part: found.part,
            edges: (found.edges !== undefined) ? { taken: found.edges.taken, reason: found.edges.reason } : undefined };
}

/*
 * D342: a reflection added by hand in the run log: what was measured there.
 */
function MLRReflectionsAddLogInfo( place, found )
{
   if ( found === undefined )
      return { cancelled: true };
   if ( found === null )
      return false;
   const r = found.row;
   return { key: place.key, order: place.order, how: found.how, light: found.light, usual: found.usual,
            row: (r !== null && r !== undefined) ? { share: r.share, light: r.light, slope: r.slope, ratio: r.ratio } : null };
}

/*
 * M11q (design 7.34, D216): the panel's buttons written as action records,
 * through the dialog's m_Logged() (Analyse writes its own record).
 */
MLRRunLogWrap( MLRReflectionsPanel.prototype, {
   useSuggestion:    { name: "suggested", info: p => MLRReflectionsLogInfo( p ) },
   clearSuggestions: { name: "clearSuggested", always: true },
   resetOne:         { name: "resetOne", info: p => MLRReflectionsLogInfo( p ) },
   setUsed:          { name: "reflectionUsed", info: ( p, a, r ) => (r === true) ? Object.assign( { on: a[0] === true }, MLRReflectionsLogInfo( p ) ) : false },
   resetAll:         { name: "resetAll", always: true },
   copyToClass:      { name: "copyToClass", info: p => MLRReflectionsLogInfo( p ) },
   setStacked:       { name: "stacked", info: ( p, a, r ) => Object.assign( { on: a[0] === true }, MLRReflectionsLogInfo( p ) || {},
                                                                           (r !== null) ? { search: MLRReflectionsStackLogInfo( r ) } : {} ) },
   findStacked:      { name: "findStacked", always: true, info: ( p, a, r ) => MLRReflectionsStackLogInfo( r ) },
   fitEdges:         { name: "fitEdges", always: true, info: ( p, a, r ) => MLRReflectionsStackLogInfo( r ) },
   // D348: the one after a detection
   fitPattern:       { name: "fitEdges", always: true, info: ( p, a, r ) => { const i = MLRReflectionsStackLogInfo( r );
                                                                              return (i === false) ? false : Object.assign( { auto: true }, i ); } },
   addPlace:         { name: "addReflection", always: true, info: ( p, a, r ) => MLRReflectionsAddLogInfo( a[0], r ) },
   addColour:        { name: "addColour", info: ( p, a, r ) => (r === true) ? { at: [ Math.round( a[0] ), Math.round( a[1] ) ],
                                                                              colours: p.dialog.adjust.colours || {} } : false },
   undoAdd:          { name: "undoAdd", info: ( p, a, r ) => MLRReflectionsLogInfo( p ) }
}, p => p.dialog );

#endif   // __MLRReflectionsPanel_js

// ----------------------------------------------------------------------------
// EOF MLRReflectionsPanel.js - Released 2026-12-31
