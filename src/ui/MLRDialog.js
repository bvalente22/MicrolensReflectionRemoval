// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The dialog (milestone M10; design sections 5, 7.14, 7.15, 7.19; the UI
 * briefing's layout B, with layout A as its first view).
 *
 *    let dialog = new MLRDialog( view, options );
 *    dialog.execute();
 *
 * Detection runs when the dialog opens (progress text and Cancel), through
 * MLRSession.detect(). The preview then shows Before, After, Removed or
 * Leftover; the controls of design 7.14 re-render it from the cached fit
 * products (MLRPreviewModel) and never refit; the Stretch row is display
 * only. Apply writes exactly what the preview shows, through
 * MLRSession.writeOutputs(): in place as one history step, or to a new
 * window, with the optional mask and distortion grid.
 *
 * options: plan (MLRPlanRun() options), session (an MLRSession already
 * detected: the tests), autoDetect (true: detect when the dialog is shown),
 * adjust (initial MLRAdjust fields, e.g. from an icon), log.
 *
 * Every handler has a method the tests call without execute():
 * setControl( key, value ), setStretchSlider( v ), setPreset( name ),
 * setLinked( on ), setViewName( name ), renderNow( draft ), apply( mode );
 * M11e (design 7.27, D124): setFloorArea( rect ), setFloorOn( on ),
 * setFloorFollow( on ), setFloorOffset( v ), resetFloor(), startDrawArea().
 *
 * M11q (design 7.34, D213 to D225): the session's run log (this.runLog,
 * pi/MLRRunLog.js). renderNow() hands it every state of the adjust and
 * logTimer writes the pending change 2 s after the last one; the buttons
 * write action records through m_Logged() (the table MLRRunLogWrap() is
 * given after the class); a detection, Analyse and Apply write their own;
 * endRunLog() writes the end, once: from Apply, from main() after
 * execute(), and in the tests. Run log... opens MLRRunLogDialog. The log
 * only reads: no output changes with it on or off.
 *
 * M12 (design 7.38, D259 to D268): Apply sets the parameters before it
 * writes; the dialog's look is read when it opens and saved at every close
 * (dialogState()); applyPressed() is the Apply button (Keep open after
 * Apply, the replace rule), undoApply() the Undo Apply button,
 * loadSettings() the Load settings button (MLRLoadDialog.js); Apply and a
 * close with adjustments write Last/Session (m_SaveLast()).
 *
 * D284 (the owner, 2026-12-06): the side panel lies in a scroll area
 * (panelScroll) and its folds open inside it; the window never exceeds its
 * screen: fitScreen() and screenRoom(), with screenArea a stand-in for the
 * screen's available area in the tests.
 */

#ifndef __MLRDialog_js
#define __MLRDialog_js

/*
 * The V8 engine provides the sizers, NumericControl and SectionBar (their
 * <pjsr/...> headers would declare them a second time).
 */
#include <pjsr/FocusStyle.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/TextAlign.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/UndoFlag.jsh>

#include "MLRControls.js"
#include "MLRPreview.js"
#include "MLRRunLogDialog.js"
#include "MLRReflectionsPanel.js"
#include "MLRMarking.js"
#include "MLRGeometryPanel.js"
#include "MLRProfilesDialog.js"
#include "MLRLoadDialog.js"
#include "MLRFiltersDialog.js"
#include "MLRLastSetUp.js"
#include "MLRQuickStart.js"
#include "MLRQuickStartPage.js"
#include "MLRPlots.js"
#include "MLRReportDialog.js"
#include "MLRStatusLine.js"
#include "../pi/MLRSession.js"
#include "../pi/MLRStarRemoval.js"

#define MLR_GUIDE_PAGE_ID         "MicrolensReflectionRemoval"   // the script's feature id, by which PixInsight names its page
#define MLR_DIALOG_DRAFT_DELAY    0.03   // a slider change shows after 30 ms
#define MLR_DIALOG_SETTLE_DELAY   0.15   // and exactly 150 ms after the last change
#define MLR_DIALOG_OVERLAY_DELAY  0.6    // the overlay returns 600 ms after a reflection's last change

/*
 * M10e (design 7.21, "Status line"): what the marked fit measured, in plain
 * words (D50: always removed; weak below 5 sigma or a ratio of 3; D55: the
 * marks kept; the check line; the channels).
 */
function MLRDialogMarkedText( L, isColor, full )
{
   const R = L.markedReport || {};
   const z = (L.sumZ >= 0) ? L.sumZ : 0;
   const ratio = (R.ratio > 0) ? R.ratio : 0;
   let t;
   if ( R.kept === "marks" )
      t = "pattern marked by hand. It is too faint for the fit to place it (" + z.toFixed( 1 ) + " sigma), so your marks are " +
          "used as placed. Use Position, Disc size and Lattice amount to adjust it.";
   else if ( R.weak === true )
      t = "pattern marked by hand. Brightness only " + z.toFixed( 1 ) + " sigma (" +
          // M11h: under a sky per reflection a turned pattern can fit as well
          ((ratio >= 1) ? "a turned pattern fits " + ratio.toFixed( 1 ) + " times worse" : "a turned pattern fits as well") +
          "): the fit is at its noise limit. It will be removed as fitted. Check the outline against the " +
          "reflections, and use Lattice amount if too much or too little is removed.";
   else
      t = "pattern marked by hand and fitted. Brightness " + z.toFixed( 0 ) + " sigma; a turned pattern fits " + ratio.toFixed( 0 ) +
          " times worse. It will be removed.";
   // M11h (design 7.29, D147): the second attempt with a sky under each
   // reflection, when it was made
   if ( R.second !== null && R.second !== undefined && R.discSky === true )
      t += " Fitted with a sky under each reflection, because the plain fit followed the nebula.";
   if ( R.check === true && R.moved !== undefined )
      t += " The fitted discs lie " + Math.round( R.moved.maxPx ) + " px from your marks, more than half a disc: check that " +
           "the outline sits on the reflections.";
   if ( isColor && Array.isArray( L.channelsForced ) && L.channelsForced.length < 3 )
   {
      const names = [ "R", "G", "B" ];
      t += " Removed from " + L.channelsForced.map( c => names[c] || String( c ) ).join( " and " ) + " only: the other channels " +
           "do not show it.";
   }
   // M11j (design 7.30, D158): the vane shadows, found or why not (full:
   // the pattern's lattice as the pipeline returns it)
   if ( full !== undefined && full !== null )
   {
      const v = MLRVaneRuleText( full );
      if ( v.length > 0 )
         t += " " + v;
   }
   // M11h (D148): what to do next
   t += " Check the outline against the reflections, then press Apply. Edit manual lattice changes them.";
   return t;
}

/*
 * D284: a screen's available area as a text, to see the window move to
 * another screen.
 */
function MLRDialogRectKey( r )
{
   return r.x0 + "," + r.y0 + "," + r.x1 + "," + r.y1;
}

/*
 * The owner (2026-12-03): the arrow keys' fixed steps, as the readouts say
 * them (MLRDisplayKeyStep()).
 */
var MLR_DIALOG_KEY_STEPS = "1 px, Shift 10 px, Ctrl 0.1 px";

/*
 * M10e (design 7.21, "Tooltips"): plain words, as on every control.
 */
var MLR_DIALOG_MARK_TIP =
   "Show the tool where the reflections are yourself: click the star, draw a circle on up to four reflections, and " +
   "fit. Use it when the search finds nothing or finds the pattern in the wrong place. A pattern drawn this way is " +
   "always removed.";
var MLR_DIALOG_MARK_OFF_TIP = "Available when a search has finished.";
// D357 (design 7.69)
var MLR_DIALOG_SOURCES_TIP =
   "Every source that was found: the stars whose reflections are removed, the patterns that are not clear enough, and the " +
   "other bright stars, without reflections as far as the tool can see. 'Used' has a green check when a source's " +
   "reflections are removed and a red X when they are not: change it with the button below. Click a row to mark that star " +
   "in the preview with an X of the same colour, and to see only its reflections in Adjust Individual " +
   "Reflections. 'Found by' says how its position was found (± is the uncertainty in pixels); 'z' says how " +
   "clearly the pattern stood out (higher is clearer); 'Ghost' is the size of the reflection around the star that is removed.";
var MLR_DIALOG_SOURCE_USE_TIP =
   "Whether the selected source is used. Disable: its reflections stay in the image, and its row stays in the list. " +
   "Enable: its reflections are removed, also when the tool did not find them clearly enough by itself; for a star " +
   "without reflections, the tool looks for them around that star first (under a minute on a mono image, a few minutes " +
   "on a colour one).";
var MLR_DIALOG_ADD_STAR_TIP =
   "Ask the tool to look for the reflections of a star it did not try. Click the star in the preview. The pattern is " +
   "removed only if the tool finds it clearly; if it does not, you can still enable its row in the list, or use Manual lattice.";
var MLR_DIALOG_ADD_STAR_PREVIEW_TIP =
   "Click the star whose reflections were not found: on its cross, or on the star itself. Dragging the image and the " +
   "mouse wheel work as usual; Escape leaves.";
var MLR_DIALOG_GEOMETRY_PREVIEW_TIP =
   "Drag the diamond in the middle of a reflection: one of the first ring changes the size of the whole pattern, one " +
   "farther out changes how far apart the rings are. Drag the small square on a reflection's edge to change the size of " +
   "the reflections. The arrow keys move the selected marker 1 px, Shift 10 px, Ctrl 0.1 px; Escape takes the move back.";
// D359 (design 7.71): the column Used, and the X on the selected star
var MLR_DIALOG_USED_ICON = ":/browser/enabled.png";
var MLR_DIALOG_NOT_USED_ICON = ":/browser/disabled.png";
var MLR_DIALOG_USED_COLOUR = 0xff30e050;
var MLR_DIALOG_NOT_USED_COLOUR = 0xffff4040;
/*
 * D357: whether a row of the list of sources (MLRPipelineListedSources()) is
 * used, and why not: { text (two or three words, beside the button while the
 * row is selected: D359), reason (a sentence, the row's tooltip) }.
 */
function MLRDialogSourceUse( row )
{
   const L = row.lattice;
   if ( row.used )
      return { text: "used", reason: "its reflections are removed." };
   if ( row.kind === "off" )
      return { text: "disabled by you", reason: "you disabled it, and its reflections are left in the image." };
   if ( L === null )
      return { text: "no reflections found", reason: "a bright star, but no reflections were found around it." };
   if ( L.refused === "noSource" )
      return { text: "star too faint", reason: "a pattern was found around it, but the star is too faint to cause it." };
   if ( L.accepted === true )
      return { text: "too weak", reason: "a pattern was found around it, but no channel passed its check." };
   return { text: "too weak", reason: "a possible pattern was found around it, not sure enough to be removed by itself: " + MLRPipelineCandidateNeed( L ) + "." };
}

/*
 * M11g (design 7.28, D136): the left-out areas' tooltips, plain words.
 */
var MLR_DIALOG_EXCLUDE_TIP =
   "Draw a rectangle over bright nebula so that the search ignores it. Bright nebula can hide the faint reflections " +
   "from the search. The reflections are still removed inside the rectangle. You can also hold Alt and Shift and drag. " +
   "Press Detect again afterwards.";
var MLR_DIALOG_EXCLUDE_CLEAR_TIP =
   "Forget every left-out area. Press Detect again afterwards.";
var MLR_DIALOG_NEBULA_AUTO_TIP =
   "When nothing is found, mark the bright nebula that may hide the reflections, in the preview. Press Use suggested " +
   "area to leave it out of the search, then Detect again.";
var MLR_DIALOG_EXCLUDE_SUGGESTED_TIP =
   "Leave the bright nebula the tool marked out of the search: the dashed rectangles in the preview become areas left " +
   "out, which you can remove one by one (Alt + Shift + click). Press Detect again afterwards.";

/*
 * M11e (design 7.27, D124): the background floor's tooltips, plain words.
 * Follow the background (the owner, 2026-12-02) is on by default.
 */
var MLR_DIALOG_FLOOR_TIP =
   "Stops the correction from leaving rings or patches darker than the sky. Hold Alt and drag a rectangle over clean, " +
   "empty sky in the preview (or press Draw area): no reflection, no bright star, no nebulosity. Wherever the corrected " +
   "image would end up darker than that sky, a little of the correction is given back, just enough to reach it. The " +
   "grain of the image is kept, and nothing is ever made brighter than it was before the correction. With Follow the " +
   "background the floor rises and falls with the sky around each place. Without it the floor is one value: it works " +
   "where the sky is as bright as in your rectangle, does nothing where the sky is brighter (near the bright star, in " +
   "nebulosity), and gives the reflection back where the sky is darker; the lines below say how much. Untick to compare.";
var MLR_DIALOG_FLOOR_FOLLOW_TIP =
   "Lets the floor follow the sky: it is set from your rectangle and then rises and falls with the background around " +
   "each place, measured over about 320 pixels, so a gradient or a brighter part of the sky is no problem. A dark patch " +
   "or shadow wider than about 160 pixels is taken for background and stays as it is. Untick for one flat floor, the " +
   "level of your rectangle everywhere.";
var MLR_DIALOG_FLOOR_DRAW_TIP =
   "Click, then drag a rectangle over clean sky in the preview. The same as holding Alt while you drag (use this button " +
   "where the desktop takes Alt-drag to move the window). A new rectangle replaces the old one. Escape cancels.";
var MLR_DIALOG_FLOOR_RESET_TIP =
   "Forgets the rectangle, returns the level to -0.10, switches the floor off and clears every reflection's own floor " +
   "level (Floor, under Adjust Individual Reflections).";
var MLR_DIALOG_FLOOR_READOUT_TIP =
   "The floor is the middle brightness of your rectangle, moved by the level. The second line says how much of the " +
   "corrected area the floor is lifting, and how much of the removed reflection stays in the image because of it. A " +
   "third line counts the reflections given their own floor level (Floor, under Adjust Individual Reflections).";
var MLR_DIALOG_FLOOR_LEVEL_TIP =
   "Moves the floor down (left) or up (right), in units of the noise in your rectangle. At -0.10 the floor sits just " +
   "under the rectangle's brightness, so ordinary sky is left alone. Move right if dark rings remain. Move left if the " +
   "reflections start to come back or the corrected area looks brighter than its surroundings. One reflection can be " +
   "moved further on its own: Floor, under Adjust Individual Reflections. Double-click to return to -0.10.";
var MLR_DIALOG_MARKING_PREVIEW_TIP =
   "Click the star first. Then press Add Reflection and click the middle of a round reflection: a circle appears. " +
   "Drag the selected circle, or use the arrow keys (1 px, Shift 10 px, Ctrl 0.1 px); + and − change its size, Shift " +
   "with + and − (or ] and [) the size of its hole, Ctrl by 1 px. Done (Enter) finishes a circle; click it again to " +
   "change it. The keys 0 to 4 (or the Ring box) say which ring it is in. Delete removes the selected circle, Backspace " +
   "the last one, Enter fits when nothing is selected, Escape lets go of a circle or leaves and keeps what you drew. " +
   "Dragging the image and the mouse wheel work as usual; + and − zoom when no circle is selected.";
// M12 (design 7.38, D267): Keep open after Apply and Undo Apply
var MLR_DIALOG_KEEP_OPEN_TIP =
   "Leave this window open after Apply, so that you can take the correction back and change it.";
var MLR_DIALOG_UNDO_APPLY_TIP =
   "Take back the last Apply: the image is as it was before, and the windows that Apply made are closed.";
var MLR_DIALOG_APPLY_TIP =
   "Correct the image as shown in the preview (After), as chosen under Output, then close.";
var MLR_DIALOG_APPLY_KEEP_TIP =
   "Correct the image as shown in the preview (After), as chosen under Output. This window stays open: Undo Apply " +
   "takes the correction back, and a second Apply replaces the first.";
var MLR_DIALOG_CLOSE_TIP = "Close without changing the image.";
var MLR_DIALOG_CLOSE_APPLIED_TIP = "Close. The image stays as the last Apply left it.";
var MLR_DIALOG_UNDO_FAILED = "The image could not be put back as it was; use its own Undo.";
var MLR_DIALOG_DETECT_TAKEN_BACK = "The last Apply was taken back before detecting again.";
// M12 (design 7.38, D262): Load settings
var MLR_DIALOG_LOAD_TIP = "Bring back the adjustments of your last session, or of a process icon you saved.";
var MLR_DIALOG_LOAD_DETECT = "Detect again to use the loaded telescope values and areas.";
// D366: Reset to defaults
var MLR_DIALOG_DEFAULTS_TIP = "Put every option back to what it was the first time you ran the tool: the telescope on Auto, no WBPP " +
   "log, no other filters, no areas left out, no adjustments, the display and the output as shipped. The last session is forgotten too. " +
   "Your saved telescopes and the pictures downloaded stay. It asks first.";
var MLR_DIALOG_DEFAULTS_ASK = "Put every option back to its default?\n\nThe telescope goes back to Auto. The WBPP log, the other filters, the areas " +
   "left out and all your adjustments are let go, and so is what the tool remembers of your last session.\n\nYour saved telescopes, the " +
   "survey pictures downloaded and the image itself stay as they are.";
// D361: where the right log is
var MLR_DIALOG_LOG_WHERE = "WBPP writes a log each time it runs, in the folder \"logs\" beside the folder \"master\". Its name is the date and " +
   "time of the run. Choose the one of the run that made this image, or go on without a log.";
var MLR_DIALOG_LOG_THIN = "You chose the right log. WBPP's log tells how an exposure was turned only in the run that registered it, and too many were " +
   "registered in an earlier one. Go on without a log: the reflections are found without it too.";
var MLR_DIALOG_PROCESS_LOG = "It is WBPP's process log: it says how many exposures were used, but not which of them were turned, so the detection " +
   "runs as without a log. The full log of the same run says it: a file named by date and time in the same folder.";
// M13 (design 11 (a) 3, D275): the documentation icon; D385, D388 (the owner,
// 2026-12-28): Help; both show the same
var MLR_DIALOG_HELP_TIP = "Open the documentation of this tool: the quick start, then the guide to every control. Close that window to go on here.";
var MLR_DIALOG_QUICK_START_TIP = "Open the quick start: the steps in order, in a window of its own. Close that window to go on here.";
var MLR_DIALOG_CANCEL_TIP = "Stop the search for reflections, or whatever else is running. The image is not changed.";
// D453 (the owner, 2026-12-31): the same button while nothing runs
var MLR_DIALOG_DETECT_TIP =
   "Search the image for reflections, from the start. Press it after a change in step 1. Your adjustments are kept.";
// a second click within this many seconds of the button's change was meant for
// what it was before
#define MLR_DIALOG_TURN_S   0.8
// D452 (the owner, 2026-12-31)
var MLR_DIALOG_START_TIP =
   "Ticked: the search starts as soon as the script opens. Unticked: the script only shows the image, and searches when you " +
   "press Detect again. The choice is remembered.";
var MLR_DIALOG_NOT_SEARCHED = "Not searched yet. Look over step 1 and press Detect again.";
// D331: the version beside the buttons, also in the window's title
var MLR_DIALOG_VERSION_TIP = "The version of the tool. Every new copy has the next number.";
// M12 (D268): the mask line under Output
var MLR_DIALOG_MASK_TIP =
   "The tool corrects every pixel, whatever the mask. To leave part of the image as it was, choose New window and " +
   "blend the two images yourself.";

#define MLR_DIALOG_PANEL_WIDTH    400
#define MLR_DIALOG_HEARTBEAT_INTERVAL 0.1   // the busy display repaints about ten times a second

/*
 * The owner (2026-12-06, D284): the window never exceeds the screen, and
 * the side panel scrolls when its contents are taller than the room the
 * window gives it (m_PanelLayout(), fitScreen()).
 */
#define MLR_DIALOG_MIN_WIDTH      1100   // the window's least size where the screen allows it (logical px)
#define MLR_DIALOG_MIN_HEIGHT     720
#define MLR_DIALOG_PANEL_TALL     30000  // the panel's height in its scroll area (physical px): its stretch takes the rest
#define MLR_DIALOG_PANEL_MIN_HEIGHT 120  // the scroll area's least height (logical px)
#define MLR_DIALOG_PREVIEW_MIN_WIDTH 320 // the preview's least size in the dialog (logical px): it gives way first
#define MLR_DIALOG_PREVIEW_MIN_HEIGHT 200
#define MLR_DIALOG_SCROLLBAR_GUESS 20    // the scroll bar's width when it cannot be measured (logical px)
#define MLR_DIALOG_FRAME_GUESS    40     // the title bar and borders before the window is first shown (logical px)
#define MLR_DIALOG_WHEEL_LINES    3      // rows the panel scrolls per step of the mouse wheel

var MLR_DIALOG_STEP_TIPS = {
   setup:   "What you know of the telescope and the image. Everything here is optional, and the more the tool knows the better it " +
            "measures. Press Detect again in step 2 after a change.",
   detect:  "The search for the reflections, the stars it found them around, and what to try when it did not find them.",
   missing: "What to try, from top to bottom. It opens by itself when no reflections were found.",
   vanes:   "The shadows that the telescope's vanes cast across every reflection: where they are, and how to set them on the " +
            "image. A refractor has none.",
   floor:   "Keeps the corrected image from getting darker than the empty sky. Only needed when faint dark rings are left.",
   adjust:  "Amounts, sizes, edges, distortion, the reflection around the star and the positions, for all reflections together. The " +
            "detection has measured all of them already.",
   output:  "What Apply writes."
};
/*
 * D386: when a step is needed, on its first line, as the quick start says it.
 */
var MLR_DIALOG_STEP_HINTS = {
   vanes:       "Only if After still shows a dark cross in the reflections.",
   reflections: "Look at After first, with Starless and Contrast ticked.",
   floor:       "Only if faint dark rings are left everywhere."
};
var MLR_DIALOG_PANEL_TIP =
   "The steps, in order, as in the quick start guide. When the open sections are taller than the window, this side scrolls: turn the mouse wheel over " +
   "it, or drag the bar on its right.";

#define MLR_DIALOG_LINEAR_BELOW    0.1      // D303: an image whose sky is darker is taken for a linear one by StarNet2
#define MLR_DIALOG_OUTLINE_OPACITY 50       // the pattern overlay's opacity in % (owner, 2026-11-30)

var MLR_DIALOG_SOURCE_COLOURS = [ 0xffffd700, 0xffff8c00, 0xff7cfc00, 0xffff69b4 ];

/*
 * Tooltips of the views and the stretch presets (M10: functional and
 * plain, owner 2026-11-30).
 */
var MLR_DIALOG_VIEW_TIPS = {
   Before: "The image as it is now, without any correction. For a quick look, press and hold on the image.",
   After: "The image as it will look after Apply.",
   Removed: "Only what Apply will take out: the grid of reflection discs and the ghost. For a quick look, hold Ctrl and " +
            "press on the image.",
   Leftover: "The corrected image with the smooth sky and the star's glow flattened, so anything the correction " +
             "missed stands out."
};

/*
 * D303, D304 (design 7.44): the view aids' texts.
 */
var MLR_DIALOG_STARLESS_TIP = "Hide the stars, so the reflections under them are easy to see. A star removal tool installed " +
   "in PixInsight takes them out of a copy of the image, once: a few seconds with a graphics card, some minutes without. " +
   "Display only: your image keeps its stars. A bright star stays in view where its centre reflection is removed.";
var MLR_DIALOG_STARLESS_NONE_TIP = "Hides the stars in the preview. It needs StarXTerminator, StarNet2 or MLStarExtraction, " +
   "and none of them is installed in this PixInsight. When you have one, " + MLR_STAR_TOOLS_INSTALL_TIP;
var MLR_DIALOG_STARTOOL_TIP = "The star removal tool that Starless uses.\n\n" + MLR_STAR_TOOLS_MISSING_TIP;
var MLR_DIALOG_NEBULA_TIP = "Hide the nebula that this image shares with the other filters, so the reflections in front of it " +
   "are easy to see. It needs Other filters, chosen before the detection. Display only: your image keeps its nebula.";
var MLR_DIALOG_OTHERS_TIP = "Shows which pictures tell nebula from reflections, and lets you change them: your open masters of this " +
   "target taken through other filters, and public survey pictures of the field. The tool ticks those that help.\n\nThe nebula they share " +
   "with this image is set aside while the reflections are looked for and measured, which finds and fits faint reflections in front " +
   "of a bright nebula. The nebula stays in the corrected image. The first detection takes longer: a star removal tool, when one is " +
   "installed, runs once on a copy of each picture.";

// D469 (design 7.112): what the first detection of a session uses: the open
// images that the tool chooses itself (the PixInsight tests: none)
var MLR_OTHERS_AUTO_DEFAULT = true;
// D438: receiver: MLRSurveyReceiver() of the source that is set
var MLRDialogSurveysTip = receiver =>
   "Get pictures of this field from public sky surveys when they can help, with no question. They show " +
   "the nebula without your telescope's reflections, so faint reflections in front of it are found and measured better. An image " +
   "that is not plate solved is solved first, on a copy, by PixInsight's own solver: that takes some seconds, and your image stays " +
   "as it is.\n\n" +
   "This uses the internet at a detection. The request goes to " + receiver + ". It holds the position and the size of your field " +
   "and the surveys' names, nothing else; like every web server, that one sees your computer's internet address. The " +
   "pictures are kept on this computer, so only the first image of a field waits for them. The solver asks VizieR (CDS, Strasbourg) " +
   "for the stars of your field when PixInsight has no Gaia database here. With this off, nothing is asked for.\n\n" +
   "The narrowband survey (NSNS, S. Ziegenbalg) is for non-commercial use.";
var MLR_DIALOG_CONTRAST_TIP = "Make faint reflections and small changes easy to see. The sky, the nebula's glow and the star's " +
   "glow are flattened to mid-grey and the grain is smoothed: light that is left shows lighter, light taken out in excess " +
   "shows darker. It takes the place of the display stretch and works best together with Starless. Display only.";
var MLR_DIALOG_STRENGTH_TIP = "How strong the contrast is, from gentle (left) to extreme (right). Double-click to return to " +
   MLR_CONTRAST_STRENGTH + ".";

var MLR_DIALOG_PRESET_TIPS = {
   Linear: "The data as recorded, without brightening (a master looks almost black).",
   Auto: "The same brightening as PixInsight's automatic screen stretch.",
   Boosted: "A stronger brightening, like PixInsight's boosted screen stretch.",
   Strong: "Strong brightening with the sky flattened: faint reflections become easy to see.",
   Extreme: "The strongest brightening, for the faintest reflections: noisy, but nothing hides."
};

/*
 * D414 (design 7.90): a NumericEdit whose 0 stands for "not known" and is shown
 * as an empty field. Without this an empty field opens an error box when it is
 * left, and one only passed through counts as typed (6.804 is shown as 6.80).
 */
function MLREmptyWhenZero( edit )
{
   const Shown = edit.valueAsString;
   const Read = edit.evaluate;
   edit.valueAsString = function( value )
   {
      return (value > 0) ? Shown.call( this, value ) : "";
   };
   edit.evaluate = function()
   {
      const text = this.edit.text.trim();
      if ( text === this.valueAsString( this.value ) )
         return;
      if ( text.length > 0 )
      {
         Read.call( this );
         return;
      }
      this.setValue( 0 );
      if ( this.onValueUpdated )
         this.onValueUpdated( 0 );
   };
}

/*
 * D414: what the window below says; profile: the telescope profile's name, or "".
 */
function MLRFocalPromptText( profile )
{
   return ((profile.length > 0) ? "Neither the telescope profile " + profile + " nor this image says" : "This image does not say") +
          " the telescope's focal ratio. The size of the reflections depends on it, and the search is much more reliable with it." +
          ((profile.length > 0) ? " To keep it in the profile, give the telescope's aperture and focal length there (Profiles...)." : "");
}

/*
 * M11g (design 7.28, D140): the small window that asks for a missing focal
 * ratio before the first search. ask() returns the value typed (1 to 50),
 * or 0 for Search without it. D414 (design 7.90): profile, the name of the
 * telescope profile in use, or ""; chosen true: asked as it is chosen, with
 * no search to follow.
 */
var MLRFocalRatioPrompt = class extends Dialog
{
   constructor( profile, chosen )
   {
      super();
      const self = this;
      this.value = 0;
      this.windowTitle = "Focal ratio";
      const text = new Label( this );
      text.wordWrapping = true;
      text.text = MLRFocalPromptText( profile );
      text.setScaledMinWidth( 380 );
      this.edit = new NumericEdit( this );
      this.edit.label.text = "Focal ratio: f/";
      this.edit.setReal( true );
      this.edit.setPrecision( 2 );
      this.edit.setRange( 0, 50 );
      MLREmptyWhenZero( this.edit );
      this.edit.setValue( 0 );
      this.edit.edit.setScaledFixedWidth( 60 );
      this.edit.toolTip = MLRTip( "The telescope's focal length divided by its aperture, for example 7.95. It is remembered for " +
                          "this telescope." );
      this.note = new Label( this );
      this.note.text = "";
      const search = new PushButton( this );
      search.text = (chosen === true) ? "OK" : "Search";
      search.defaultButton = true;
      search.toolTip = MLRTip( (chosen === true) ? "Use this focal ratio in the next search." : "Search with this focal ratio." );
      search.onClick = function()
      {
         const v = self.edit.value;
         if ( v >= 1 && v <= 50 )
         {
            self.value = v;
            self.ok();
         }
         else
            self.note.text = "Type a value from 1 to 50, or press " + without.text + ".";
      };
      const without = new PushButton( this );
      without.text = (chosen === true) ? "Not now" : "Search without it";
      without.toolTip = MLRTip( "Without it the size of the reflections is guessed from the pattern." +
                        ((chosen === true) ? " You can type it later in the f/ field." : "") );
      without.onClick = function()
      {
         self.value = 0;
         self.cancel();
      };
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.addStretch();
      buttons.add( search );
      buttons.add( without );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( text );
      this.sizer.add( this.edit );
      this.sizer.add( this.note );
      this.sizer.add( buttons );
      this.adjustToContents();
   }

   ask()
   {
      this.value = 0;
      this.execute();
      return this.value;
   }
};

var MLRDialog = class extends Dialog
{
   constructor( view, options )
   {
      super();
      const o = Object.assign( { plan: {}, session: null, autoDetect: true, adjust: null, log: null }, options || {} );
      this.options = o;
      this.targetView = view;
      this.adjust = MLRNewAdjust( o.adjust || {} );
      // M11q (design 7.34, D221): the run log of this session, always an
      // object (a silent one when the log is off), opened before anything
      // can write to it
      this.m_LogDepth = 0;
      this.m_RunLogEnded = false;
      this.m_Detections = 0;
      this.m_DetectHow = null;
      this.m_Detecting = false;
      this.m_ClosedDuring = null;
      // D348 (design 7.62): the edges fitted right after every detection; not
      // after one inside the search for stacked reflections; and what the
      // detection just ended started from (loaded settings, or null)
      this.fitsEdges = MLR_EDGES_AUTO_DEFAULT;
      this.m_FitNoEdges = false;
      this.m_EdgesGiven = null;
      this.m_Closed = false;
      this.m_PresetCounts = {};
      this.m_ViewCounts = {};
      this.m_OtherNames = [];   // of the other filters' images: not for the log (withoutNames())
      this.runLog = MLRRunLogOpen( { kind: "dialog", view, adjust: o.adjust, dialog: this } );
      this.m_StepSaid = "";
      this.model = null;
      this.detected = false;
      this.busy = false;
      this.cancelRequested = false;
      this.dirty = false;
      this.latency = [];
      this.lastRender = { kind: "", seconds: 0, draft: false };
      this.detectSeconds = 0;
      this.sourcePart = "all";
      this.selectedHandle = null;
      this.lastApply = null;
      // D303: the image without its stars { key, tool, planes }, or null, and
      // the status line's note when they could not be taken out
      this.stars = null;
      this.starsNote = "";
      // M12 (design 7.38, D267): the Apply that stands while the dialog is
      // kept open (what Undo Apply takes back), and the status line's note
      this.m_Applied = null;
      this.m_LastWrite = null;
      this.applyNote = "";
      // M12 (D262, D263): what Load settings did (the status line's note);
      // where a loaded session's reflections were, while no fit is in hand
      // to check them against (used by the next detection); the plan
      // options' texts the last detection ran with; whether Last/Session was
      // written by this session
      this.loadNote = "";
      this.m_PendingSources = null;
      this.m_DetectedPlan = null;
      // D361 (design 7.73): what WBPP's process log said, or why the last log
      // was refused; D365: the last session's set-up, and what came back of it
      // (logOfImage, D477: a log that was refused is of this image all the same)
      this.processLog = null;
      this.logRefused = "";
      this.logOfImage = false;
      this.lastSetUp = new MLRLastSetUp( this );
      this.backNote = "";
      this.m_LastSaved = false;
      // the owner (2026-12-01): a focal ratio typed for this telescope
      // before is used when the image itself gives none
      this.focalRemembered = 0;
      if ( o.session === null && o.plan !== null && !(o.plan.focalRatio > 0) && o.rememberFocal !== false )
      {
         // (D414: a profile that knows its own counts more, the user's too)
         const f = this.m_FocalOf( { plan: o.plan } );
         if ( f.from === "remembered" )
         {
            o.plan = Object.assign( {}, o.plan, { focalRatio: f.N } );
            this.focalRemembered = f.N;
         }
      }
      this.session = (o.session !== null) ? o.session :
                     new MLRSession( view, { plan: o.plan || {}, corrected: "none", grid: true, show: false,
                                             log: o.log, adjust: null } );
      const image = this.session.view.image;
      this.isColor = image.numberOfChannels >= 3;
      // D469: what the last detection's pictures were asked with
      this.m_OthersAsked = null;
      this.m_Build( view, image );

      // timers (design 7.15): a draft render while a control moves (D302: at
      // the resolution shown), the exact one when it settles
      this.draftTimer = new Timer;
      this.draftTimer.interval = MLR_DIALOG_DRAFT_DELAY;
      this.draftTimer.periodic = false;
      this.draftTimer.onTimeout = () =>
      {
         if ( this.dirty )
            this.renderNow( true );
      };
      this.settleTimer = new Timer;
      this.settleTimer.interval = MLR_DIALOG_SETTLE_DELAY;
      this.settleTimer.periodic = false;
      this.settleTimer.onTimeout = () =>
      {
         this.renderNow( false );
      };
      // the owner (2026-12-01): the overlay is hidden while a reflection's
      // value changes and returns when the changes stop
      this.holdingAutomatic = false;
      this.overlayTimer = new Timer;
      this.overlayTimer.interval = MLR_DIALOG_OVERLAY_DELAY;
      this.overlayTimer.periodic = false;
      this.overlayTimer.onTimeout = () =>
      {
         this.preview.overlayHidden = false;
         this.preview.referenceArrow = null;
         this.preview.update();
      };
      // M11q (D217): the run log's pending change is written this long
      // after the last change seen
      this.logTimer = new Timer;
      this.logTimer.interval = MLR_RUNLOG_QUIET_S;
      this.logTimer.periodic = false;
      this.logTimer.onTimeout = () =>
      {
         this.runLog.flush();
      };
      this.startTimer = new Timer;
      this.startTimer.interval = 0.05;
      this.startTimer.periodic = false;
      this.startTimer.onTimeout = () =>
      {
         // D452: or only the image
         if ( this.startCheck.checked )
            this.detect();
         else
            this.showImage( MLR_DIALOG_NOT_SEARCHED + (this.lastSetUp.wait() ? " What you leave as it is comes back from your last session." : "") );
      };
      // M12 (design 7.38, D263): how the dialog looked when it was last
      // closed, read once the controls exist and before the first render
      this.m_State = MLRPersistenceLoadState();
      this.m_RestoreState( this.m_State );
      this.statusLabel.onSaid = text => this.runLog.said( this.withoutNames( text ) );
      // D369: Ghost correction as it was last set, but for an icon's own
      if ( o.adjust === null || o.adjust === undefined )
         this.adjust = MLRAdjustSetGhosts( this.adjust, this.ghostsOn );
      // D284: the window placed within its screen once shown, and once more
      // after the window system has placed it
      this.placeTimer = new Timer;
      this.placeTimer.interval = 0.05;
      this.placeTimer.periodic = false;
      this.placeTimer.onTimeout = () =>
      {
         if ( this.visible )
            this.fitScreen( true );
      };
      this.onShow = () =>
      {
         MLRKeepButtonWidths( this );
         this.m_Shown();
         this.placeTimer.start();
         if ( !this.detected && !this.busy && this.options.autoDetect )
            this.startTimer.start();
      };
      // D284: on another screen, the limits of that screen
      this.onMove = () =>
      {
         if ( this.visible && MLRDialogRectKey( this.availableScreenRect ) !== this.m_ScreenKey )
            this.fitScreen( false );
      };
      // D291: PixInsight keeps the window open unless this returns true; the
      // Escape key closes a dialog without coming through here
      this.onClose = () =>
      {
         this.m_Closing();
         return true;
      };
      this.onKeyPress = ( key ) =>
      {
         if ( key === Key_Escape )
            this.m_Closing();
         return false;
      };
      // D449: an error in any of them is told in the window and in the log
      MLRReportGuard( this );

      if ( o.session !== null && o.session.result !== null )
         this.m_Detected();
   }

   // -------------------------------------------------------------------------
   // Layout
   // -------------------------------------------------------------------------

   m_Numeric( parent, text, key, lo, hi, precision, steps, tip, labelWidth )
   {
      const c = new NumericControl( parent );
      c.label.text = text;
      c.label.setFixedWidth( labelWidth );
      c.setRange( lo, hi );
      c.setPrecision( precision );
      c.setReal( true );
      c.slider.setRange( 0, steps );
      c.slider.setScaledMinWidth( 160 );
      c.edit.setFixedWidth( this.font.width( "-0.000M" ) );
      c.setValue( this.adjust[key] );
      c.toolTip = MLRTip( tip );
      c.onValueUpdated = ( value ) =>
      {
         this.setControl( key, value );
      };
      // a double-click on the slider puts the control back to its default
      const def = MLR_ADJUST_RANGES[key][2];
      c.slider.onMouseDoubleClick = () =>
      {
         this.setControl( key, def );
      };
      this.controls[key] = c;
      return c;
   }

   /*
    * A plain slider whose double-click calls reset() (M10: every slider
    * resets on a double-click).
    */
   m_ResetOnDoubleClick( slider, reset )
   {
      slider.onMouseDoubleClick = function()
      {
         reset();
      };
   }

   m_Build( view, image )
   {
      const self = this;
      this.controls = {};
      const labelWidth = this.font.width( "Ghost soften edges:M" );
      const id = view.isPreview ? view.window.mainView.id + " (preview " + view.id + ")" : view.id;
      this.baseTitle = TITLE + " " + VERSION + " | " + id + " | " + image.width + "x" + image.height + " | " +
                       (this.isColor ? "RGB" : "mono");
      this.windowTitle = this.baseTitle;

      // ---- view row --------------------------------------------------------
      this.viewButtons = {};
      const viewSizer = new HorizontalSizer;
      viewSizer.spacing = 6;
      const viewLabel = new Label( this );
      viewLabel.text = "View:";
      viewLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      viewSizer.add( viewLabel );
      // radio buttons are exclusive among the children of one parent, so the
      // views and the outputs each have their own container
      this.viewBox = new Control( this );
      this.viewBox.sizer = new HorizontalSizer;
      this.viewBox.sizer.spacing = 6;
      for ( const name of MLR_PREVIEW_VIEWS )
      {
         const b = new RadioButton( this.viewBox );
         b.text = name;
         b.toolTip = MLRTip( MLR_DIALOG_VIEW_TIPS[name] );
         b.checked = name === "After";
         b.onClick = function( checked )
         {
            if ( checked )
               self.setViewName( name );
         };
         this.viewButtons[name] = b;
         this.viewBox.sizer.add( b );
      }
      viewSizer.add( this.viewBox );
      viewSizer.addSpacing( 12 );
      this.channelCombo = new ComboBox( this );
      for ( const t of [ "RGB", "R", "G", "B" ] )
         this.channelCombo.addItem( t );
      this.channelCombo.currentItem = 0;
      this.channelCombo.toolTip = MLRTip( "Choose which colour channel to look at. This changes only the display." );
      this.channelCombo.onItemSelected = function( index )
      {
         self.preview.display.channel = index - 1;
         self.requestRender( "display" );
      };
      this.channelCombo.visible = this.isColor;
      viewSizer.add( this.channelCombo );
      this.overlayCheck = new CheckBox( this );
      this.overlayCheck.text = "Markers";
      this.overlayCheck.checked = true;
      this.overlayCheck.toolTip = MLRTip( "Show the markers you can drag: the star (cross), the centre of the pattern (+) " +
                                  "and the ghost (x), and the rings of the ghosts that were measured." );
      this.overlayCheck.onCheck = function( checked )
      {
         self.preview.overlay = checked;
         self.preview.update();
      };
      viewSizer.add( this.overlayCheck );
      // M10: the pattern outlines and their opacity
      this.outlineCheck = new CheckBox( this );
      this.outlineCheck.text = "Pattern overlay";
      this.outlineCheck.checked = true;
      this.outlineCheck.toolTip = MLRTip( "Outline every reflection that was found: the discs of the pattern and their holes (cyan), " +
                                  "the shadows of the support vanes across them (yellow-green), any second copy of the " +
                                  "pattern (magenta) and the ghost (orange), joined by a grid that bends with the distortion. " +
                                  "The outlines follow the size, position, distortion and vane settings." );
      this.outlineCheck.onCheck = function( checked )
      {
         self.setOutlines( checked );
      };
      viewSizer.add( this.outlineCheck );
      this.opacitySlider = new HorizontalSlider( this );
      this.opacitySlider.setRange( 0, 100 );
      this.opacitySlider.value = MLR_DIALOG_OUTLINE_OPACITY;
      this.opacitySlider.setScaledFixedWidth( 90 );
      this.opacitySlider.toolTip = MLRTip( "How strongly the outlines are drawn. Double-click to return to " +
                                   MLR_DIALOG_OUTLINE_OPACITY + " %." );
      this.opacitySlider.onValueUpdated = function( value )
      {
         self.setOutlineOpacity( value );
      };
      this.m_ResetOnDoubleClick( this.opacitySlider, () => self.setOutlineOpacity( MLR_DIALOG_OUTLINE_OPACITY ) );
      viewSizer.add( this.opacitySlider );
      this.opacityLabel = new Label( this );
      this.opacityLabel.setFixedWidth( this.font.width( "100 %M" ) );
      this.opacityLabel.text = MLR_DIALOG_OUTLINE_OPACITY + " %";
      this.opacityLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      viewSizer.add( this.opacityLabel );
      viewSizer.addStretch();
      for ( const z of [ [ "-", -1, "Zoom out." ], [ "+", 1, "Zoom in." ],
                         [ "1:1", 0, "Show the image at full size: one image pixel per screen pixel." ],
                         [ "Fit", -99, "Show the whole image." ] ] )
      {
         const b = new PushButton( this );
         b.text = z[0];
         b.toolTip = MLRTip( z[2] );
         MLRSetButtonWidth( b, this.logicalPixelsToPhysical( 44 ), true );
         b.onClick = function()
         {
            // (D452: the image alone can be looked at too)
            if ( self.preview.model === null )
               return;
            if ( z[1] === -99 )
               self.preview.fitView();
            else if ( z[1] === 0 )
               self.preview.zoomTo( 1 );
            else
               self.preview.zoomSteps( z[1] );
         };
         viewSizer.add( b );
      }
      this.zoomLabel = new Label( this );
      this.zoomLabel.setFixedWidth( this.font.width( "1:12.0 (fit)M" ) );
      this.zoomLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      viewSizer.add( this.zoomLabel );

      // ---- stretch row (design 7.19; display only) ------------------------
      const stretchSizer = new HorizontalSizer;
      stretchSizer.spacing = 6;
      const stretchLabel = new Label( this );
      stretchLabel.text = "Display stretch:";
      stretchLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      stretchSizer.add( stretchLabel );
      this.presetButtons = {};
      for ( const p of MLR_DISPLAY_PRESETS )
      {
         const b = new PushButton( this );
         b.text = p.name;
         b.toolTip = MLRTip( MLR_DIALOG_PRESET_TIPS[p.name] || "" );
         b.onClick = function()
         {
            self.setPreset( p.name );
         };
         MLRSetButtonWidth( b, this.logicalPixelsToPhysical( 78 ), true );
         this.presetButtons[p.name] = b;
         stretchSizer.add( b );
      }
      this.stretchSlider = new HorizontalSlider( this );
      this.stretchSlider.setRange( 0, 100 );
      this.stretchSlider.value = 25;
      this.stretchSlider.setScaledMinWidth( 160 );
      this.stretchSlider.toolTip = MLRTip( "Brighten the preview, from none (left) to extreme (right), so faint reflections show. " +
                                   "This changes only the display, never the image. Double-click to return to Auto." );
      this.stretchSlider.onValueUpdated = function( value )
      {
         self.setStretchSlider( value, true );
      };
      this.m_ResetOnDoubleClick( this.stretchSlider, () => self.setPreset( "Auto" ) );
      stretchSizer.add( this.stretchSlider, 100 );
      this.stretchValue = new Label( this );
      this.stretchValue.setFixedWidth( this.font.width( "Custom MM" ) );
      this.stretchValue.text = "Auto";
      stretchSizer.add( this.stretchValue );
      this.linkedCheck = new CheckBox( this );
      this.linkedCheck.text = "Linked channels";
      this.linkedCheck.checked = false;
      this.linkedCheck.visible = this.isColor;
      this.linkedCheck.toolTip = MLRTip( "Brighten the colour channels together, keeping the image's colour balance. Off: each " +
                                 "channel on its own, which makes a reflection of one colour stand out." );
      this.linkedCheck.onCheck = function( checked )
      {
         self.setLinked( checked );
      };
      stretchSizer.add( this.linkedCheck );
      this.fineCheck = new CheckBox( this );
      this.fineCheck.text = "Fine";
      this.fineCheck.toolTip = MLRTip( "Show the detailed brightening settings." );
      this.fineCheck.onCheck = function( checked )
      {
         self.fineControl.visible = checked;
         self.m_SyncFine();
      };
      stretchSizer.add( this.fineCheck );
      const displayOnly = new Label( this );
      displayOnly.text = "Display only";
      displayOnly.toolTip = MLRTip( "The brightening changes what you see here, never the image." );
      displayOnly.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      stretchSizer.add( displayOnly );

      // ---- view aids (design 7.44, D303, D304; display only) --------------
      const aidsSizer = new HorizontalSizer;
      aidsSizer.spacing = 6;
      const aidsLabel = new Label( this );
      aidsLabel.text = "Easier to see:";
      aidsLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      aidsSizer.add( aidsLabel );
      this.starTools = MLRStarTools();
      if ( MLR_OTHERS_AUTO_DEFAULT && (this.session.options.plan.others === undefined || this.session.options.plan.others === null) )
         this.session.options.plan.others = { auto: true, tool: this.starTools[0] || "" };
      this.starlessCheck = new CheckBox( this );
      this.starlessCheck.text = "Starless";
      this.starlessCheck.checked = false;
      this.starlessCheck.toolTip = MLRTip( (this.starTools.length > 0) ? MLR_DIALOG_STARLESS_TIP : MLR_DIALOG_STARLESS_NONE_TIP );
      this.starlessCheck.onCheck = function( checked )
      {
         self.setStarless( checked );
      };
      aidsSizer.add( this.starlessCheck );
      this.starToolCombo = new ComboBox( this );
      for ( const name of this.starTools )
         this.starToolCombo.addItem( name );
      this.starToolCombo.toolTip = MLRTip( MLR_DIALOG_STARTOOL_TIP );
      // D474: one alone is shown too, so that it can be seen which one runs
      this.starToolCombo.visible = this.starTools.length > 0;
      this.starToolCombo.onItemSelected = function( index )
      {
         // another tool: the stars it takes out, when they are hidden now
         if ( self.preview.display.starless )
            self.setStarless( true );
      };
      aidsSizer.add( this.starToolCombo );
      aidsSizer.addSpacing( 16 );
      // D315
      this.nebulaCheck = new CheckBox( this );
      this.nebulaCheck.text = "No nebula";
      this.nebulaCheck.checked = false;
      this.nebulaCheck.toolTip = MLRTip( MLR_DIALOG_NEBULA_TIP );
      this.nebulaCheck.onCheck = function( checked )
      {
         self.setNebulaHidden( checked );
      };
      aidsSizer.add( this.nebulaCheck );
      aidsSizer.addSpacing( 16 );
      this.contrastCheck = new CheckBox( this );
      this.contrastCheck.text = "Contrast";
      this.contrastCheck.checked = false;
      this.contrastCheck.toolTip = MLRTip( MLR_DIALOG_CONTRAST_TIP );
      this.contrastCheck.onCheck = function( checked )
      {
         self.setContrast( checked );
      };
      aidsSizer.add( this.contrastCheck );
      this.contrastSlider = new HorizontalSlider( this );
      this.contrastSlider.setRange( 0, 100 );
      this.contrastSlider.value = MLR_CONTRAST_STRENGTH;
      this.contrastSlider.setScaledMinWidth( 160 );
      this.contrastSlider.toolTip = MLRTip( MLR_DIALOG_STRENGTH_TIP );
      this.contrastSlider.enabled = false;
      this.contrastSlider.onValueUpdated = function( value )
      {
         self.setContrastStrength( value );
      };
      this.m_ResetOnDoubleClick( this.contrastSlider, () => self.setContrastStrength( MLR_CONTRAST_STRENGTH ) );
      aidsSizer.add( this.contrastSlider );
      this.contrastValue = new Label( this );
      this.contrastValue.setFixedWidth( this.font.width( "100M" ) );
      this.contrastValue.text = String( MLR_CONTRAST_STRENGTH );
      this.contrastValue.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      aidsSizer.add( this.contrastValue );
      aidsSizer.addStretch();

      // the Fine fold: black point, target background, flatten
      this.fineControl = new Control( this );
      const fineSizer = new HorizontalSizer;
      fineSizer.spacing = 12;
      this.fine = {};
      for ( const f of [ [ "c", "Black point (sigma):", -10, -0.05, 2, 995,
                           "How dark the darkest part of the display is: further left shows more of the faint sky." ],
                         [ "B", "Target background:", 0.05, 0.95, 2, 90, "How bright the sky background appears." ],
                         [ "w", "Flatten background:", 0, 1, 2, 100,
                           "Take the smooth sky glow out of the display, so reflections stand out." ] ] )
      {
         const c = new NumericControl( this.fineControl );
         c.label.text = f[1];
         c.setRange( f[2], f[3] );
         c.setPrecision( f[4] );
         c.setReal( true );
         c.slider.setRange( 0, f[5] );
         c.slider.setScaledMinWidth( 100 );
         c.toolTip = MLRTip( f[6] + " Display only. Double-click the slider to return to the Auto value." );
         c.onValueUpdated = function( value )
         {
            self.m_FineChanged();
         };
         const key = f[0];
         this.m_ResetOnDoubleClick( c.slider, () =>
         {
            const auto = MLRDisplaySetting( MLR_DISPLAY_PRESETS.find( q => q.name === "Auto" ).slider );
            c.setValue( auto[key] );
            self.m_FineChanged();
         } );
         this.fine[f[0]] = c;
         fineSizer.add( c );
      }
      this.fineControl.sizer = fineSizer;
      this.fineControl.visible = false;

      // ---- preview --------------------------------------------------------
      this.preview = new MLRPreviewControl( this, this );
      // D284: the window's least size keeps the preview at its usual size;
      // on a small screen, or when rows appear under it, the preview gives
      // way rather than the rows overlapping it
      this.preview.setScaledMinSize( MLR_DIALOG_PREVIEW_MIN_WIDTH, MLR_DIALOG_PREVIEW_MIN_HEIGHT );
      this.preview.message = "Detecting the microlens pattern ...";
      this.preview.display.linked = false;
      this.preview.display.slider = 25;

      // ---- right panel ----------------------------------------------------
      // the owner (2026-12-06, D284): the panel lies in a scroll area, so
      // that an open fold scrolls rather than making the window taller; the
      // area never takes the focus (the arrow keys stay with the preview)
      this.panelScroll = new ScrollBox( this );
      this.panelScroll.frameStyle = FrameStyle_Flat;
      this.panelScroll.focusStyle = FocusStyle_NoFocus;
      this.panelScroll.viewport.focusStyle = FocusStyle_NoFocus;
      this.panelScroll.horizontalScrollBarVisible = false;
      this.panelScroll.toolTip = MLRTip( MLR_DIALOG_PANEL_TIP );
      this.panel = new Control( this.panelScroll.viewport );
      this.panel.setScaledFixedWidth( MLR_DIALOG_PANEL_WIDTH );
      const panelSizer = new VerticalSizer;
      panelSizer.spacing = 6;

      // D358 (design 7.70; the owner, 2026-12-27): the panel follows the quick
      // start: its steps have the same numbers and names there. The first two
      // are open from the start; of the rest one at a time
      this.folds = {};
      const Fold = ( key, title, toolTip, parent = this.panel ) =>
      {
         const section = new Control( parent );
         section.sizer = new VerticalSizer;
         section.sizer.spacing = 6;
         const bar = new SectionBar( parent, title );
         bar.setSection( section );
         bar.toolTip = MLRTip( toolTip );
         this.folds[key] = { bar, section, open: true };
         return section;
      };
      const setUp = Fold( "setup", "1  Set Up", MLR_DIALOG_STEP_TIPS.setup );
      const detect = Fold( "detect", "2  Detect", MLR_DIALOG_STEP_TIPS.detect );
      const vanes = Fold( "vanes", "3  Vanes", MLR_DIALOG_STEP_TIPS.vanes );
      const floor = Fold( "floor", "5  Background Floor", MLR_DIALOG_STEP_TIPS.floor );
      const all = Fold( "adjust", "All Reflections at Once", MLR_DIALOG_STEP_TIPS.adjust );

      // ---- 1  Set Up
      // the telescope (R17, owner 2026-11-30): what the fit assumes about the
      // central obstruction; a change takes effect at Detect again
      const scope = new HorizontalSizer;
      scope.spacing = 6;
      const scopeLabel = new Label( setUp );
      scopeLabel.text = "Telescope:";
      scopeLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      scope.add( scopeLabel );
      this.scopeCombo = new ComboBox( setUp );
      for ( const t of MLR_DIALOG_SCOPES )
         this.scopeCombo.addItem( t.text );
      this.scopeCombo.currentItem = 0;
      this.scopeCombo.toolTip = MLRTip( "The kind of telescope, which sets the shape of the reflections. Auto: taken from the " +
                                "image's information, or found from the image when it is not known (ring-shaped " +
                                "reflections for a reflector with a central obstruction, filled ones for a refractor). " +
                                "Refractor: filled reflections. Reflector: ring-shaped reflections, with the size of the " +
                                "central obstruction as a share of the aperture. Profile: a telescope the tool knows, chosen " +
                                "in the line below, with its obstruction (which you can change here), vanes and saved " +
                                "patterns. Press Detect again after a change." );
      this.scopeCombo.onItemSelected = function( index )
      {
         self.m_ScopeChanged();
      };
      scope.add( this.scopeCombo, 100 );
      this.obstructionEdit = new NumericEdit( setUp );
      this.obstructionEdit.label.text = "";
      this.obstructionEdit.setReal( true );
      this.obstructionEdit.setPrecision( 0 );
      this.obstructionEdit.setRange( 5, 90 );
      this.obstructionEdit.setValue( 45 );
      this.obstructionEdit.edit.setScaledFixedWidth( 36 );
      this.obstructionEdit.sizer.addSpacing( 2 );
      const pct = new Label( setUp );
      pct.text = "%";
      this.obstructionEdit.sizer.add( pct );
      this.obstructionEdit.toolTip = MLRTip( "The central obstruction's diameter as a share of the aperture (a reflector): " +
                                     "the size of the hole in each reflection. With a profile it shows the profile's; a value " +
                                     "you type counts for this image, and Save... keeps it in the profile. Empty for a " +
                                     "telescope without an obstruction, or while it is not known. Press Detect again after a " +
                                     "change." );
      this.obstructionEdit.enabled = false;
      this.obstructionEdit.onValueUpdated = function( value )
      {
         self.obstructionTyped( value/100 );
      };
      scope.add( this.obstructionEdit );
      // M10d (design question 17): the focal ratio, from the image's
      // information or typed; without it the disc size is fitted from the
      // pattern alone (R19: 6.7 % too large on a master without it)
      const focalLabel = new Label( setUp );
      focalLabel.text = "f/";
      focalLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      scope.add( focalLabel );
      this.focalEdit = new NumericEdit( setUp );
      this.focalEdit.label.text = "";
      this.focalEdit.setReal( true );
      this.focalEdit.setPrecision( 2 );
      this.focalEdit.setRange( 0, 50 );
      MLREmptyWhenZero( this.focalEdit );
      this.focalEdit.setValue( 0 );
      this.focalEdit.edit.setScaledFixedWidth( 44 );
      this.focalEdit.toolTip = MLRTip( "The telescope's focal ratio (focal length divided by aperture), which sets the size of " +
                               "the reflections. It is filled in from the image's information, or from the telescope " +
                               "profile (\"profile\"). When it is empty and says \"needed\", type it and press Detect " +
                               "again: without it the size of the reflections is guessed from the pattern alone, and the " +
                               "correction is less exact. A value you type counts for this image, and is remembered for " +
                               "this telescope (by the telescope name and focal length in the image's information) for " +
                               "images where nothing else gives it. Empty the field to go back to the image's or the " +
                               "profile's." );
      this.focalEdit.onValueUpdated = function( value )
      {
         self.m_FocalChanged( value );
      };
      scope.add( this.focalEdit );
      this.focalNote = new Label( setUp );
      this.focalNote.text = "";
      this.focalNote.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      scope.add( this.focalNote );
      setUp.sizer.add( scope );

      // D288 (owner, 2026-12-24): the telescope profile under the Telescope
      // line: which one is in use, Edit and Save (from the Geometry fold)
      const profileRow = new HorizontalSizer;
      profileRow.spacing = 6;
      const profileLabel = new Label( setUp );
      profileLabel.text = "Profile:";
      profileLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      profileRow.add( profileLabel );
      this.trainIds = [];
      this.trainCombo = new ComboBox( setUp );
      this.trainCombo.toolTip = MLRTip( "The telescope whose obstruction, vanes and saved patterns the search starts from. On Auto " +
                                "the tool picks it by the camera and the focal length in the image's information. Choose " +
                                "another here, or None, and press Detect again; the choice is remembered for this telescope." );
      this.trainCombo.onItemSelected = function( k )
      {
         if ( !self.m_ScopeUpdating )
            self.trainChosen( (k < self.trainIds.length) ? self.trainIds[k] : "none" );
      };
      profileRow.add( this.trainCombo, 100 );
      this.trainNote = new Label( setUp );
      this.trainNote.text = "";
      this.trainNote.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      profileRow.add( this.trainNote );
      setUp.sizer.add( profileRow );
      // D464 (the owner, 2026-12-31): the telescope that took the image, when
      // it has no profile
      const newScopeRow = new HorizontalSizer;
      newScopeRow.spacing = 6;
      this.newScopeSpace = new Label( setUp );
      this.newScopeSpace.text = "";
      newScopeRow.add( this.newScopeSpace );
      this.newScopeLabel = new Label( setUp );
      this.newScopeLabel.text = "";
      this.newScopeLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.newScopeLabel.toolTip = MLRTip( "The telescope that took this image, by the image's information. It has no profile yet: press " +
                                   "Profiles... to make one. What the image says is filled in there, and you complete the rest. A " +
                                   "profile keeps the telescope's obstruction, its vanes and the patterns you save, so that the " +
                                   "search of the next image starts from them." );
      newScopeRow.add( this.newScopeLabel, 100 );
      setUp.sizer.add( newScopeRow );
      // D349: a telescope can be chosen before any detection has ended
      this.trainBefore = null;
      this.m_ShowScopeKind();
      this.fillTrains();
      this.m_ShowFocal();
      // (a line of their own: the list keeps the room for the telescope's name)
      const profileButtons = new HorizontalSizer;
      profileButtons.spacing = 6;
      const buttonsLabel = new Label( setUp );
      buttonsLabel.text = "";
      profileButtons.add( buttonsLabel );
      this.profilesButton = new PushButton( setUp );
      this.profilesButton.text = "Profiles...";
      this.profilesButton.toolTip = MLRTip( "The telescopes the tool knows. Look at one and change it: its obstruction, its vanes and their " +
                                    "angles, its aperture and focal length. When the telescope that took this image has no profile yet, " +
                                    "it is in the list, filled in from the image, for you to complete and save. Also: rename, delete, " +
                                    "export and import the saved telescopes." );
      this.profilesButton.onClick = function()
      {
         self.openProfiles();
      };
      MLRFitButtonWidth( this.profilesButton );
      profileButtons.add( this.profilesButton );
      // D364 (the owner, 2026-12-27)
      this.newProfileButton = new PushButton( setUp );
      this.newProfileButton.text = "New...";
      this.newProfileButton.toolTip = MLRTip( "Make a profile for a telescope the tool does not know yet. It starts from what this image says " +
                                      "of its camera and focal length; you give it a name, check the values and press Save." );
      this.newProfileButton.onClick = function()
      {
         self.newProfile();
      };
      MLRFitButtonWidth( this.newProfileButton );
      profileButtons.add( this.newProfileButton );
      this.saveProfileButton = new PushButton( setUp );
      this.saveProfileButton.text = "Save...";
      this.saveProfileButton.toolTip = MLRTip( "Keep this pattern and the telescope's vanes for the next image taken with the same " +
                                       "telescope and filter, so that the search starts from them. You see what will be " +
                                       "written first; nothing is saved unless you press Save there." );
      this.saveProfileButton.enabled = false;
      this.saveProfileButton.onClick = function()
      {
         self.saveToProfile();
      };
      MLRFitButtonWidth( this.saveProfileButton );
      profileButtons.add( this.saveProfileButton );
      profileButtons.addStretch();
      setUp.sizer.add( profileButtons );

      // M11c (design 7.25, D101): the stacking log, WBPP's account of how the
      // master was made; read when asked, used from the next detection on
      const logRow = new HorizontalSizer;
      logRow.spacing = 6;
      const logLabel = new Label( setUp );
      logLabel.text = "Stacking log:";
      logLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      const rowLabelWidth = Math.max( this.font.width( "Stacking log:" ), this.font.width( "Other filters:" ) ) + 4;
      logLabel.setFixedWidth( rowLabelWidth );
      scopeLabel.setFixedWidth( rowLabelWidth );
      profileLabel.setFixedWidth( rowLabelWidth );
      buttonsLabel.setFixedWidth( rowLabelWidth );
      this.newScopeSpace.setFixedWidth( rowLabelWidth );
      logRow.add( logLabel );
      this.logButton = new PushButton( setUp );
      this.logButton.text = "Read WBPP log...";
      this.logButton.toolTip = MLRTip( "Read the log that WBPP wrote when it made this image. It tells the tool which exposures " +
                               "were turned upside down by the registration (after a meridian flip or a camera " +
                               "rotation), how much each one counts, and whether the registration bent the frames. " +
                               "You are told when the log is of another image. WBPP's process log (ProcessLogger.txt) is " +
                               "read too, but says less. The log is read again the next time you start the tool. Press " +
                               "Detect again afterwards." );
      this.logButton.onClick = function()
      {
         self.m_ChooseWBPPLog();
      };
      MLRFitButtonWidth( this.logButton );
      logRow.add( this.logButton );
      this.logLine = new Label( setUp );
      this.logLine.text = "";
      this.logLine.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.logLine.toolTip = MLRTip( "What the log says about this image. Shares are by integration weight." );
      this.logLine.setMinWidth( 1 ); // (a long line never pushes the buttons together)
      logRow.add( this.logLine, 100 );
      this.logForgetButton = new PushButton( setUp );
      this.logForgetButton.text = "Forget";
      this.logForgetButton.toolTip = MLRTip( "Stop using the stacking log. Press Detect again afterwards." );
      this.logForgetButton.enabled = false;
      this.logForgetButton.onClick = function()
      {
         self.forgetWBPPLog();
      };
      logRow.add( this.logForgetButton );
      setUp.sizer.add( logRow );

      // D313, D314 (design 7.47): the masters of the same target through
      // other filters, used from the next detection on
      const othersRow = new HorizontalSizer;
      othersRow.spacing = 6;
      const othersLabel = new Label( setUp );
      othersLabel.text = "Other filters:";
      othersLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      othersLabel.setFixedWidth( rowLabelWidth );
      othersRow.add( othersLabel );
      this.othersButton = new PushButton( setUp );
      this.othersButton.text = "Choose images...";
      this.othersButton.toolTip = MLRTip( MLR_DIALOG_OTHERS_TIP );
      this.othersButton.onClick = function()
      {
         self.chooseOthers();
      };
      MLRFitButtonWidth( this.othersButton );
      othersRow.add( this.othersButton );
      othersRow.addStretch();
      this.othersResetButton = new PushButton( setUp );
      this.othersResetButton.text = "Reset";
      this.othersResetButton.toolTip = MLRTip( "Let the tool choose the pictures again, as at first. Press Detect again afterwards." );
      this.othersResetButton.enabled = false;
      this.othersResetButton.onClick = function()
      {
         self.resetOthers();
      };
      othersRow.add( this.othersResetButton );
      setUp.sizer.add( othersRow );
      // (D469: who chose and what, in a row of its own)
      const othersLineRow = new HorizontalSizer;
      othersLineRow.addUnscaledSpacing( rowLabelWidth + this.logicalPixelsToPhysical( 6 ) );
      this.othersLine = new Label( setUp );
      this.othersLine.text = "";
      this.othersLine.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.othersLine.toolTip = MLRTip( "The pictures the nebula is worked out from." );
      this.othersLine.setMinWidth( 1 );
      othersLineRow.add( this.othersLine, 100 );
      setUp.sizer.add( othersLineRow );
      // D340: the survey pictures without being asked for
      const surveysRow = new HorizontalSizer;
      surveysRow.addUnscaledSpacing( rowLabelWidth + this.logicalPixelsToPhysical( 6 ) );
      this.surveysCheck = new CheckBox( setUp );
      this.surveysCheck.text = "Use survey pictures automatically";
      this.surveysCheck.toolTip = MLRTip( MLRDialogSurveysTip( MLRSurveyReceiver( MLRSurveySource() ) ) );
      this.surveysCheck.checked = MLRSurveysAuto();
      this.surveysCheck.onCheck = function( checked )
      {
         self.setSurveys( checked );
      };
      surveysRow.add( this.surveysCheck );
      surveysRow.addSpacing( 6 );
      // D363 (the owner, 2026-12-27)
      this.surveysClearButton = new PushButton( setUp );
      this.surveysClearButton.text = "Clear";
      this.surveysClearButton.enabled = false;
      this.surveysClearButton.onClick = function()
      {
         self.clearSurveys();
      };
      MLRFitButtonWidth( this.surveysClearButton );
      surveysRow.add( this.surveysClearButton );
      surveysRow.addStretch();
      setUp.sizer.add( surveysRow );

      // ---- 2  Detect
      const again = new HorizontalSizer;
      again.spacing = 6;
      // D453 (the owner, 2026-12-31): one button, which is Cancel detection while
      // something runs that can be stopped (m_ShowDetectButton())
      this.detectButton = new PushButton( detect );
      this.detectButton.text = "Detect again";
      this.detectButton.toolTip = MLRTip( MLR_DIALOG_DETECT_TIP );
      this.m_DetectTurned = null;
      this.detectButton.onClick = function()
      {
         self.detectPressed();
      };
      again.add( this.detectButton );
      // D452 (the owner, 2026-12-31): whether the search starts by itself
      this.startCheck = new CheckBox( detect );
      this.startCheck.text = "Detect when the script opens";
      this.startCheck.toolTip = MLRTip( MLR_DIALOG_START_TIP );
      this.startCheck.checked = true;
      again.add( this.startCheck );
      again.addStretch();
      detect.sizer.add( again );
      this.sourceTree = new TreeBox( detect );
      this.sourceTree.numberOfColumns = 7;
      this.sourceTree.headerVisible = true;
      this.sourceTree.rootDecoration = false;
      this.sourceTree.alternateRowColor = true;
      for ( const [ k, t ] of [ "Source", "Used", "x", "y", "Found by", "z", "Ghost" ].entries() )
      {
         this.sourceTree.setHeaderText( k, t );
         this.sourceTree.adjustColumnWidthToContents( k );
      }
      this.sourceTree.setScaledFixedHeight( 104 );
      this.sourceTree.toolTip = MLRTip( MLR_DIALOG_SOURCES_TIP );
      // D357 (design 7.69): the rows (MLRPipelineListedSources()), the id of
      // the one whose reflections are listed, and whether the user chose it
      this.sourceRows = [];
      this.sourceShown = null;
      this.sourcePicked = false;
      this.m_SourcesUpdating = false;
      this.sourceTree.onCurrentNodeUpdated = function( node )
      {
         if ( !self.m_SourcesUpdating && node !== null && node.sourceId !== undefined )
            self.pickSource( node.sourceId );
      };
      // (a click on the row that is current already)
      this.sourceTree.onNodeClicked = function( node )
      {
         if ( !self.m_SourcesUpdating && node !== null && node.sourceId === self.sourceShown )
            self.pickSource( node.sourceId );
      };
      detect.sizer.add( this.sourceTree );
      // what can be done with the selected source
      const one = new HorizontalSizer;
      one.spacing = 6;
      this.sourceButton = new PushButton( detect );
      this.sourceButton.text = "Disable S1";
      this.sourceButton.toolTip = MLRTip( MLR_DIALOG_SOURCE_USE_TIP );
      this.sourceButton.onClick = function()
      {
         self.toggleSource();
      };
      this.sourceButton.enabled = false;
      one.add( this.sourceButton );
      // D359: why the selected source is not used, in a few words
      this.sourceWhyLabel = new Label( detect );
      this.sourceWhyLabel.text = "";
      this.sourceWhyLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.sourceWhyLabel.visible = false;
      one.add( this.sourceWhyLabel );
      this.editMarksButton = new PushButton( detect );
      this.editMarksButton.text = "Edit manual lattice";
      this.editMarksButton.toolTip = MLRTip( "Change the circles of the selected star's pattern and fit it again." );
      this.editMarksButton.onClick = function()
      {
         self.editMarks();
      };
      this.editMarksButton.enabled = false;
      this.editMarksButton.visible = false;
      one.add( this.editMarksButton );
      this.removeMarksButton = new PushButton( detect );
      this.removeMarksButton.text = "Remove manual lattice";
      this.removeMarksButton.toolTip = MLRTip( "Forget the pattern drawn by hand for the selected star. What the tool found for " +
                                       "that star by itself comes back." );
      this.removeMarksButton.onClick = function()
      {
         self.removeMarks();
      };
      this.removeMarksButton.enabled = false;
      this.removeMarksButton.visible = false;
      one.add( this.removeMarksButton );
      this.removeStarButton = new PushButton( detect );
      this.removeStarButton.text = "Remove star";
      this.removeStarButton.toolTip = MLRTip( "Forget the star you added (the selected one): the result goes back to what the tool " +
                                      "found by itself." );
      this.removeStarButton.onClick = function()
      {
         self.removeStar();
      };
      this.removeStarButton.enabled = false;
      this.removeStarButton.visible = false;
      one.add( this.removeStarButton );
      one.addStretch();
      detect.sizer.add( one );

      // what to try when a reflection is in none of the rows, in the order of
      // the quick start; it opens by itself when nothing was found
      const missing = Fold( "missing", "If the reflections were not found", MLR_DIALOG_STEP_TIPS.missing, detect );
      detect.sizer.add( this.folds.missing.bar );
      detect.sizer.add( missing );
      // D386: the numbers of the quick start (step 2, point 3), a row each
      const numberWidth = this.font.width( "0M" );
      const Try = ( number, control, text ) =>
      {
         const row = new HorizontalSizer;
         row.spacing = 6;
         const n = new Label( missing );
         n.text = number;
         n.textAlignment = TextAlign_Left|TextAlign_VertCenter;
         n.setFixedWidth( numberWidth );
         row.add( n );
         if ( control !== null )
            row.add( control );
         if ( text.length > 0 )
         {
            const l = new Label( missing );
            l.text = text;
            l.textAlignment = TextAlign_Left|TextAlign_VertCenter;
            row.add( l );
         }
         row.addStretch();
         missing.sizer.add( row );
      };
      const Under = control =>
      {
         const row = new HorizontalSizer;
         row.addUnscaledSpacing( numberWidth + this.logicalPixelsToPhysical( 6 ) );
         row.add( control, 100 );
         missing.sizer.add( row );
      };
      Try( "1", null, "Press Details, under the picture: what does it say?" );
      Try( "2", null, "Open the other filters' masters, then Detect again." );
      // M11g (design 7.28, D136): areas left out of the search (Alt + Shift
      // + drag, or Leave out area), and the automatic area's tick box
      const leave = new HorizontalSizer;
      leave.spacing = 6;
      this.excludeButton = new PushButton( missing );
      this.excludeButton.text = "Leave out area";
      this.excludeButton.toolTip = MLRTip( MLR_DIALOG_EXCLUDE_TIP );
      this.excludeButton.onClick = function()
      {
         self.startLeaveOut();
      };
      this.excludeButton.enabled = false;
      this.excludeClearButton = new PushButton( missing );
      this.excludeClearButton.text = "Clear";
      this.excludeClearButton.toolTip = MLRTip( MLR_DIALOG_EXCLUDE_CLEAR_TIP );
      this.excludeClearButton.onClick = function()
      {
         self.clearExcludeAreas();
      };
      this.excludeClearButton.enabled = false;
      // the null check's fallback (design 7.28): the automatic area is a
      // suggestion
      this.excludeSuggestedButton = new PushButton( missing );
      this.excludeSuggestedButton.text = "Use suggested area";
      this.excludeSuggestedButton.toolTip = MLRTip( MLR_DIALOG_EXCLUDE_SUGGESTED_TIP );
      this.excludeSuggestedButton.onClick = function()
      {
         self.useSuggestedArea();
      };
      this.excludeSuggestedButton.enabled = false;
      for ( const b of [ this.excludeSuggestedButton, this.excludeButton, this.excludeClearButton ] )
      {
         MLRFitButtonWidth( b );
         leave.add( b );
      }
      Try( "3", leave, "" );
      // the owner's request (2026-12-02): the label has its own row under
      // the buttons, so that it never takes their room
      this.excludeLabel = new Label( missing );
      this.excludeLabel.text = "Left out of the search: nothing";
      this.excludeLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.excludeLabel.wordWrapping = true;
      this.excludeLabel.toolTip = MLRTip( MLR_DIALOG_EXCLUDE_TIP );
      Under( this.excludeLabel );
      // (there is no Expert fold yet: the tick box has its own row)
      this.nebulaAutoCheck = new CheckBox( missing );
      this.nebulaAutoCheck.text = "Suggest bright nebula to leave out";
      this.nebulaAutoCheck.toolTip = MLRTip( MLR_DIALOG_NEBULA_AUTO_TIP );
      this.nebulaAutoCheck.checked = this.session.options.plan.nebulaRetry !== false;
      this.nebulaAutoCheck.onCheck = function( checked )
      {
         self.m_NebulaAutoChanged( checked );
      };
      Under( this.nebulaAutoCheck );

      // what is not in the list: a finer search, a star, a pattern drawn by hand
      this.searchHarderButton = new PushButton( missing );
      this.searchHarderButton.text = "Search harder";
      this.searchHarderButton.toolTip = MLRTip( "Search again with a finer, slower pass for patterns too faint for the normal " +
                                        "search; when that finds nothing, also the longer search that fits a sky under each " +
                                        "reflection, however long it takes; what that finds is added to the list for you to " +
                                        "enable, never removed by itself. It can take several minutes on a large image. " +
                                        "Your adjustments are kept." );
      this.searchHarderButton.onClick = function()
      {
         self.searchHarder();
      };
      this.searchHarderButton.enabled = false;
      Try( "4", this.searchHarderButton, "a slower search" );
      Try( "5", null, "A source with a red X says \"too weak\"? Try Enable." );
      // M11a (D73): a star the search did not try
      this.addStarButton = new PushButton( missing );
      this.addStarButton.text = "Add star";
      this.addStarButton.toolTip = MLRTip( MLR_DIALOG_ADD_STAR_TIP );
      this.addStarButton.onClick = function()
      {
         self.startAddStar();
      };
      this.addStarButton.enabled = false;
      Try( "6", this.addStarButton, "a star that is not in the list" );
      // M10e (design 7.21, D44): marking the pattern by hand
      this.markButton = new PushButton( missing );
      this.markButton.text = "Manual lattice";
      this.markButton.toolTip = MLRTip( MLR_DIALOG_MARK_TIP );
      this.markButton.onClick = function()
      {
         self.startMarking();
      };
      this.markButton.enabled = false;
      Try( "7", this.markButton, "draw them yourself" );
      // ---- 3  Vanes
      vanes.sizer.add( MLRDialogStepHint( vanes, "vanes" ) );
      this.vaneLabel = new Label( vanes );
      this.vaneLabel.text = "The shadows of the telescope's vanes show here after a detection.";
      this.vaneLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      // M11j (D158): the sentences of MLRVaneRuleText() are long
      this.vaneLabel.wordWrapping = true;
      vanes.sizer.add( this.vaneLabel );
      // M10d (design 7.14, D46): the support-vane shadows across the discs
      this.vaneControls = [
         this.m_Numeric( vanes, "Vane shadows:", "vaneStrength", 0, 2, 2, 200,
                         "The telescope's support vanes cast thin shadows across every reflection. This sets how dark " +
                         "the tool takes those shadows to be. 1 is what was measured. Raise it if thin dark lines are " +
                         "left across the reflections after correction; lower it if thin bright lines are left. 0 " +
                         "ignores the shadows. Double-click the slider to return to 1.", labelWidth ),
         this.m_Numeric( vanes, "Vane width:", "vaneWidth", 0.5, 2, 2, 150,
                         "Make the vane shadows narrower or wider than measured. Widen them if a dark line is left " +
                         "along each side of a shadow, narrow them if a bright line is. Double-click the slider to " +
                         "return to the measured width.", labelWidth ),
         this.m_Numeric( vanes, "Vane angle:", "vaneAngle", -90, 90, 2, 1800,
                         "Turn the vane shadows about the middle of each reflection, in degrees (positive is " +
                         "clockwise). Use a small turn when the correction leaves a dark line and a bright line side by " +
                         "side that cross in the middle of a reflection, and a large one when the camera was turned on the " +
                         "telescope since the profile was saved: show the outline and line the vanes up with the dark " +
                         "lines, or with the bright star's spikes, which run the same way. Save... under Telescope keeps " +
                         "the turned angles. Double-click the slider to return to 0.", labelWidth ),
         // D292 (design 7.39): the shadows beside the middle
         this.m_Numeric( vanes, "Vanes left/right:", "vaneMoveX", -200, 200, 0, 400,
                         "Move the vane shadows left or right inside every reflection, in image pixels. Away from the " +
                         "middle of the picture a telescope's vanes can cast their shadows beside the middle of each " +
                         "reflection, by the same distance in all of them. Use it when the correction leaves a dark line " +
                         "and a bright line side by side along a shadow. Double-click the slider to return to the " +
                         "measured place.", labelWidth ),
         this.m_Numeric( vanes, "Vanes up/down:", "vaneMoveY", -200, 200, 0, 400,
                         "Move the vane shadows up (left) or down (right) inside every reflection, in image pixels. Use " +
                         "it together with Vanes left/right. Double-click the slider to return to the measured place.",
                         labelWidth ) ];
      this.vaneTips = this.vaneControls.map( c => c.toolTip );
      // D286 (owner, 2026-12-24): the vanes drawn by hand
      const handRow = new HorizontalSizer;
      handRow.spacing = 6;
      this.handVanesCheck = new CheckBox( vanes );
      this.handVanesCheck.text = "Draw vanes by hand, at";
      this.handVanesCheck.toolTip = MLRTip( "Draw the shadows of the telescope's vanes yourself when the tool did not find them, or " +
                                    "found them at the wrong angles. A cross with round grips appears on a reflection: drag a " +
                                    "grip to turn it until it covers the dark lines (they run along the bright star's " +
                                    "spikes). With Shift only that line turns. Click another reflection to see the cross " +
                                    "there. If the lines pass beside the middle, use Vanes left/right and up/down. Then " +
                                    "lower or raise Vane shadows until no dark or bright line is left, and press Refit " +
                                    "amplitudes." );
      this.handVanesCheck.enabled = false;
      this.handVanesCheck.onCheck = function( checked )
      {
         self.handVanesChanged( checked );
      };
      handRow.add( this.handVanesCheck );
      this.handVanesEdit = new Edit( vanes );
      this.handVanesEdit.setFixedWidth( this.font.width( "000.0, 000.0MM" ) );
      this.handVanesEdit.toolTip = MLRTip( "The angles of the vanes in degrees, one for each straight line through the middle of a " +
                                   "reflection: 40, 129.5 draws a cross of four vanes. 0 is along the image's width, and " +
                                   "angles grow clockwise. Press Enter to use them; Vane angle turns both together." );
      this.handVanesEdit.enabled = false;
      this.handVanesEdit.onEditCompleted = function()
      {
         self.handVanesTyped();
      };
      handRow.add( this.handVanesEdit );
      const handUnit = new Label( vanes );
      handUnit.text = "\u00B0";
      handUnit.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      handRow.add( handUnit );
      handRow.addStretch();
      vanes.sizer.add( handRow );
      // D336 (owner, 2026-12-26): the angles set on the image, or found in it,
      // into the telescope profile, without a pattern saved with them
      const keepRow = new HorizontalSizer;
      keepRow.spacing = 6;
      this.vaneRefitButton = new PushButton( vanes );
      this.vaneRefitButton.text = "Refit amplitudes";
      this.vaneRefitButton.toolTip = MLRTip( "Measure again how bright each reflection is, with the shadows as they are drawn now. Takes a few " +
                                     "seconds. Press it after you drew the vanes by hand." );
      this.vaneRefitButton.onClick = function()
      {
         self.refitAmplitudes();
      };
      keepRow.add( this.vaneRefitButton );
      this.keepVanesButton = new PushButton( vanes );
      this.keepVanesButton.text = "Keep angles in profile";
      this.keepVanesButton.toolTip = MLRTip( "Put the angles of the vanes as they are drawn now into the telescope profile, so that the " +
                                     "next images from this telescope start with them. Needs a telescope profile: Save... " +
                                     "under Telescope makes one." );
      this.keepVanesButton.enabled = false;
      this.keepVanesButton.onClick = function()
      {
         self.keepVanes();
      };
      MLRFitButtonWidth( this.keepVanesButton );
      keepRow.add( this.keepVanesButton );
      keepRow.addStretch();
      vanes.sizer.add( keepRow );
      for ( const c of this.vaneControls )
         vanes.sizer.add( c );
      // ---- 5  Background Floor
      // M11e (design 7.27, D124): it acts on both layers, as the amounts do
      floor.sizer.add( MLRDialogStepHint( floor, "floor" ) );
      const floorRow = new HorizontalSizer;
      floorRow.spacing = 12;
      this.floorCheck = new CheckBox( floor );
      this.floorCheck.text = "Use background floor";
      this.floorCheck.checked = false;
      this.floorCheck.enabled = false;
      this.floorCheck.toolTip = MLRTip( MLR_DIALOG_FLOOR_TIP );
      this.floorCheck.onCheck = function( checked )
      {
         self.setFloorOn( checked );
      };
      floorRow.add( this.floorCheck );
      this.floorFollowCheck = new CheckBox( floor );
      this.floorFollowCheck.text = "Follow the background";
      this.floorFollowCheck.checked = true;
      this.floorFollowCheck.enabled = false;
      this.floorFollowCheck.toolTip = MLRTip( MLR_DIALOG_FLOOR_FOLLOW_TIP );
      this.floorFollowCheck.onCheck = function( checked )
      {
         self.setFloorFollow( checked );
      };
      floorRow.add( this.floorFollowCheck );
      floorRow.addStretch();
      floor.sizer.add( floorRow );
      const floorButtons = new HorizontalSizer;
      floorButtons.spacing = 6;
      this.floorDrawButton = new PushButton( floor );
      this.floorDrawButton.text = "Draw area";
      this.floorDrawButton.toolTip = MLRTip( MLR_DIALOG_FLOOR_DRAW_TIP );
      this.floorDrawButton.enabled = false;
      this.floorDrawButton.onClick = function()
      {
         self.startDrawArea();
      };
      floorButtons.add( this.floorDrawButton );
      this.floorResetButton = new PushButton( floor );
      this.floorResetButton.text = "Reset";
      this.floorResetButton.toolTip = MLRTip( MLR_DIALOG_FLOOR_RESET_TIP );
      this.floorResetButton.enabled = false;
      this.floorResetButton.onClick = function()
      {
         self.resetFloor();
      };
      floorButtons.add( this.floorResetButton );
      floorButtons.addStretch();
      floor.sizer.add( floorButtons );
      this.floorReadout = new Label( floor );
      this.floorReadout.wordWrapping = true;
      this.floorReadout.useRichText = false;
      this.floorReadout.text = "Alt-drag a rectangle of clean sky in the preview.";
      this.floorReadout.toolTip = MLRTip( MLR_DIALOG_FLOOR_READOUT_TIP );
      floor.sizer.add( this.floorReadout );
      this.floorLevel = new NumericControl( floor );
      this.floorLevel.label.text = "Floor level:";
      this.floorLevel.label.setFixedWidth( labelWidth );
      this.floorLevel.setRange( MLR_ADJUST_FLOOR_FIELDS.offset[0], MLR_ADJUST_FLOOR_FIELDS.offset[1] );
      this.floorLevel.setPrecision( 2 );
      this.floorLevel.setReal( true );
      this.floorLevel.slider.setRange( 0, 200 );
      this.floorLevel.slider.setScaledMinWidth( 160 );
      this.floorLevel.edit.setFixedWidth( this.font.width( "-0.000M" ) );
      this.floorLevel.setValue( MLR_ADJUST_FLOOR_FIELDS.offset[2] );
      this.floorLevel.toolTip = MLRTip( MLR_DIALOG_FLOOR_LEVEL_TIP );
      this.floorLevel.enabled = false;
      this.floorLevel.onValueUpdated = function( value )
      {
         self.setFloorOffset( value );
      };
      this.m_ResetOnDoubleClick( this.floorLevel.slider, () => self.setFloorOffset( MLR_ADJUST_FLOOR_FIELDS.offset[2] ) );
      floor.sizer.add( this.floorLevel );
      // ---- All Reflections at Once
      const amounts = new GroupBox( all );
      amounts.title = "Amounts";
      amounts.sizer = new VerticalSizer;
      amounts.sizer.margin = 6;
      amounts.sizer.spacing = 4;
      const amountRange = MLR_ADJUST_RANGES.latticeAmount;
      amounts.sizer.add( this.m_Numeric( amounts, "Lattice amount:", "latticeAmount", amountRange[0], amountRange[1], 2,
                                         Math.round( 100*(amountRange[1] - amountRange[0]) ),
                                         "How much of the grid of reflection discs to remove. 1 removes what was measured, " +
                                         "0 removes nothing, 2 removes twice as much, and below 0 adds the pattern back. " +
                                         "Type a value for fine steps. Double-click the slider to return to 1.",
                                         labelWidth ) );
      amounts.sizer.add( this.m_Numeric( amounts, "Ghost amount:", "ghostAmount", amountRange[0], amountRange[1], 2,
                                         Math.round( 100*(amountRange[1] - amountRange[0]) ),
                                         "How much of the central ghost (the large disc around the star) to remove. " +
                                         "1 removes what was measured, 0 removes nothing, and below 0 adds it back. " +
                                         "Double-click the slider to return to 1.", labelWidth ) );
      const amountNote = new Label( amounts );
      amountNote.text = "1 = as measured, 0 = none, 2 = twice as much";
      amounts.sizer.add( amountNote );
      all.sizer.add( amounts );

      const lattice = new GroupBox( all );
      lattice.title = "Lattice";
      lattice.sizer = new VerticalSizer;
      lattice.sizer.margin = 6;
      lattice.sizer.spacing = 4;
      lattice.sizer.add( this.m_Numeric( lattice, "Disc size:", "discScale", 0.80, 1.25, 3, 450,
                                         "Make the reflection discs smaller or larger than measured, if a bright or dark " +
                                         "rim shows at their edges after correction. Double-click the slider to return " +
                                         "to the measured size.", labelWidth ) );
      this.holeControl = this.m_Numeric( lattice, "Hole size:", "holeScale", 0.80, 1.25, 3, 450,
                                         "Make the dark hole in the middle of each disc smaller or larger (telescopes " +
                                         "with a central obstruction make ring-shaped discs). Double-click the slider to " +
                                         "return to the measured size.", labelWidth );
      lattice.sizer.add( this.holeControl );
      lattice.sizer.add( this.m_Numeric( lattice, "Soften edges:", "softenEdges", 0, 0.25, 3, 250,
                                         "Blur the edges of what is removed, so a slight misfit leaves no sharp ring. " +
                                         "Double-click the slider to return to none.", labelWidth ) );
      // the owner's request (2026-12-01): where the edges are, beside how soft
      lattice.sizer.add( this.m_Numeric( lattice, "Shift edges:", "edgeShift", -0.10, 0.10, 3, 200,
                                         "Move the edges of every disc inward (left) or outward (right). Use it when a " +
                                         "thin bright or dark ring is left around the discs after correction: Soften " +
                                         "edges sets how gradual an edge is, this sets where it is. On ring-shaped discs " +
                                         "the edge of the hole moves the same way. Double-click the slider to return to " +
                                         "the middle (as measured).", labelWidth ) );
      lattice.sizer.add( this.m_Numeric( lattice, "Distortion:", "distortion", -1, 1, 2, 200,
                                         "Pull the outer discs inward (left, barrel) or push them outward (right, " +
                                         "pincushion) when they do not line up with the image. 0 is what was measured. " +
                                         "Double-click the slider to return to 0.", labelWidth ) );
      this.distortionLabel = new Label( lattice );
      this.distortionLabel.text = "barrel (-1) <-> pincushion (+1)";
      this.distortionLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      lattice.sizer.add( this.distortionLabel );
      // M10b (design 8.3, D33): the interior of the discs, the fitted pattern
      // or the ramp (a re-render, not a refit)
      const interiorSizer = new HorizontalSizer;
      interiorSizer.spacing = 6;
      const interiorLabel = new Label( lattice );
      interiorLabel.text = "Interior:";
      interiorLabel.setFixedWidth( labelWidth );
      interiorLabel.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      interiorSizer.add( interiorLabel );
      this.interiorCombo = new ComboBox( lattice );
      this.interiorCombo.addItem( "fitted pattern" );
      this.interiorCombo.addItem( "ramp" );
      this.interiorCombo.currentItem = 0;
      this.interiorCombo.toolTip = MLRTip( "How the brightness inside each reflection disc is drawn. Fitted pattern: learned " +
                                   "from the image, from the other discs of the same kind, so it follows the uneven " +
                                   "light inside the discs; for the centre ghost, its brightness from the middle to " +
                                   "the rim (used only where it proved better); the faint light just beyond each disc's " +
                                   "edges is drawn with it. Ramp: one brightness with a simple slope across each disc " +
                                   "and the ghost, as before." );
      this.interiorCombo.onItemSelected = function( index )
      {
         self.setControl( "interior", (index === 0) ? 1 : 0 );
         self.m_UpdateRingsCheck();
      };
      interiorSizer.add( this.interiorCombo, 100 );
      lattice.sizer.add( interiorSizer );
      // M11d (design 7.26, D113): each reflection's own rings, off by
      // default (a re-render, not a refit)
      const ringsSizer = new HorizontalSizer;
      ringsSizer.spacing = 6;
      ringsSizer.addUnscaledSpacing( labelWidth + this.logicalPixelsToPhysical( 4 ) );
      this.ringsCheck = new CheckBox( lattice );
      this.ringsCheck.text = "Rings: each reflection's own";
      this.ringsCheck.checked = this.adjust.ownRings === 1;
      this.ringsCheck.enabled = false;
      this.ringsCheck.toolTip = MLRTip( "Also removes the fine rings measured inside each reflection, where a check on half of " +
                                "that reflection confirmed them. Off by default. Risk: a thin arc of real sky that happens " +
                                "to curve round a reflection's centre, such as part of a shell, looks the same as one of " +
                                "its rings, and a third to more than half of it would be removed with them. A straight " +
                                "filament can lose up to about a tenth, other sky a few per cent. Leave it off when your " +
                                "target has thin curved structure under the reflections; if unsure, compare Before and " +
                                "After with it on and off." );
      this.ringsCheck.onCheck = function( checked )
      {
         self.setControl( "ownRings", checked ? 1 : 0 );
      };
      ringsSizer.add( this.ringsCheck );
      ringsSizer.addStretch();
      lattice.sizer.add( ringsSizer );
      all.sizer.add( lattice );
      const ghost = new GroupBox( all );
      ghost.title = "Centre ghost";
      ghost.sizer = new VerticalSizer;
      ghost.sizer.margin = 6;
      ghost.sizer.spacing = 4;
      ghost.sizer.add( this.m_Numeric( ghost, "Ghost size:", "ghostScale", 0.80, 1.25, 3, 450,
                                       "Make the removed central ghost smaller or larger than measured. Double-click the " +
                                       "slider to return to the measured size.", labelWidth ) );
      ghost.sizer.add( this.m_Numeric( ghost, "Ghost soften edges:", "ghostSoftenEdges", 0, 0.25, 3, 250,
                                       "Blur the edge of the removed ghost. Double-click the slider to return to none.",
                                       labelWidth ) );
      ghost.sizer.add( this.m_Numeric( ghost, "Centre <-> edge:", "ghostGradient", -0.5, 0.5, 2, 100,
                                       "Remove more at the ghost's centre (left) or at its rim (right), if one part is " +
                                       "left too bright or too dark. Double-click the slider to return to 0.",
                                       labelWidth ) );
      all.sizer.add( ghost );
      const position = new GroupBox( all );
      position.title = "Position";
      position.sizer = new VerticalSizer;
      position.sizer.margin = 6;
      position.sizer.spacing = 4;
      const moveSizer = new HorizontalSizer;
      moveSizer.spacing = 6;
      const moveLabel = new Label( position );
      moveLabel.text = "Source handle moves:";
      moveSizer.add( moveLabel );
      this.moveCombo = new ComboBox( position );
      this.moveCombo.addItem( "everything (source, lattice, ghost)" );
      this.moveCombo.addItem( "the source marker only" );
      this.moveCombo.toolTip = MLRTip( "What dragging the star's marker moves: everything together, or only the marker (to say " +
                               "where the star really is without moving the reflections)." );
      this.moveCombo.onItemSelected = function( index )
      {
         self.sourcePart = (index === 1) ? "source" : "all";
         self.preview.update();
      };
      moveSizer.add( this.moveCombo, 100 );
      position.sizer.add( moveSizer );
      this.positionLabel = new Label( position );
      this.positionLabel.wordWrapping = true;
      this.positionLabel.text = "Click a handle in the preview: source (cross), pattern centre (+), ghost centre (x).";
      position.sizer.add( this.positionLabel );
      const posButtons = new HorizontalSizer;
      posButtons.spacing = 6;
      this.resetPositionButton = new PushButton( position );
      this.resetPositionButton.text = "Reset position";
      this.resetPositionButton.toolTip = MLRTip( "Undo every marker move: the pattern and the ghost go back to where they were found." );
      this.resetPositionButton.onClick = function()
      {
         self.resetPosition();
      };
      posButtons.add( this.resetPositionButton );
      this.refitButton = new PushButton( position );
      this.refitButton.text = "Refit amplitudes";
      this.refitButton.toolTip = MLRTip( "After moving or resizing, measure again how bright each reflection is at its new " +
                                 "place and size. Takes a few seconds; the positions and sizes stay as you set them." );
      this.refitButton.onClick = function()
      {
         self.refitAmplitudes();
      };
      posButtons.add( this.refitButton );
      posButtons.addStretch();
      position.sizer.add( posButtons );
      all.sizer.add( position );
      this.geometryLabel = new Label( all );
      this.geometryLabel.wordWrapping = true;
      this.geometryLabel.useRichText = false;
      all.sizer.add( this.geometryLabel );
      const resetSizer = new HorizontalSizer;
      this.resetButton = new PushButton( all );
      this.resetButton.text = "Reset all controls";
      this.resetButton.toolTip = MLRTip( "Put every setting back to what was measured. The display brightening is not changed." );
      this.resetButton.onClick = function()
      {
         self.resetControls();
      };
      resetSizer.add( this.resetButton );
      resetSizer.addStretch();
      all.sizer.add( resetSizer );
      // ---- the panel, from top to bottom
      // M10c: per-reflection adjustments; M11a (D74): the Geometry fold
      this.reflections = new MLRReflectionsPanel( this, this.panel, labelWidth );
      this.geometry = new MLRGeometryPanel( this, this.panel, labelWidth );
      const seldom = new Label( this.panel );
      seldom.text = "Seldom needed:";
      seldom.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      for ( const f of [ this.folds.setup, this.folds.detect, this.folds.vanes, this.reflections, this.folds.floor, null,
                         this.folds.adjust, this.geometry ] )
         if ( f === null )
            panelSizer.add( seldom );
         else
         {
            panelSizer.add( f.bar );
            panelSizer.add( f.section );
         }
      // the folds' state as flags: a control's visible is false in a dialog
      // that is not shown (the tests), whatever its own state
      this.oneOpen = { vanes: this.folds.vanes, reflections: this.reflections, floor: this.folds.floor, adjust: this.folds.adjust,
                       geometry: this.geometry };
      for ( const key of [ "missing", "vanes", "floor", "adjust" ] )
      {
         this.folds[key].open = false;
         this.folds[key].section.hide();
      }
      const CloseOthers = keep =>
      {
         for ( const key in self.oneOpen )
            if ( key !== keep && self.oneOpen[key].open )
               self.oneOpen[key].bar.toggleSection();
      };
      for ( const key in this.folds )
         this.folds[key].bar.onToggleSection = function( bar, begin )
         {
            if ( !begin )
               return;
            const opening = !self.folds[key].open;
            if ( opening && (key in self.oneOpen) )
               CloseOthers( key );
            self.folds[key].open = opening;
         };
      this.reflections.bar.onToggleSection = function( bar, begin )
      {
         if ( begin )
         {
            const opening = !self.reflections.open;
            if ( opening )
               CloseOthers( "reflections" );
            else
               // D342: closing it ends Add reflection
               self.reflections.setAdding( false );
            self.reflections.open = opening;
            return;
         }
         self.preview.select( self.reflections.open ? self.reflections.handle() : null );
         self.preview.update();
      };
      this.geometry.bar.onToggleSection = function( bar, begin )
      {
         if ( begin )
         {
            const opening = !self.geometry.open;
            if ( opening )
               CloseOthers( "geometry" );
            self.geometry.open = opening;
            return;
         }
         self.geometry.drag = null;
         self.geometry.refresh();
         self.preview.select( null );
         self.preview.toolTip = MLRTip( self.geometry.open ? MLR_DIALOG_GEOMETRY_PREVIEW_TIP :
                                ((self.previewTip !== undefined) ? self.previewTip : self.preview.toolTip) );
         self.preview.update();
      };
      // the owner's request (2026-12-02): no button in the panel is shrunk
      // below its text, whichever of its texts it shows (the folds' own
      // buttons are sized where they are made)
      for ( const [ b, texts ] of [ [ this.logButton ], [ this.logForgetButton ],
                                    [ this.sourceButton, [ "Disable S10" ] ], [ this.searchHarderButton ],
                                    [ this.addStarButton ], [ this.markButton ], [ this.editMarksButton ], [ this.removeMarksButton ],
                                    [ this.removeStarButton ], [ this.excludeButton ], [ this.excludeClearButton ],
                                    [ this.excludeSuggestedButton ], [ this.floorDrawButton ], [ this.floorResetButton ],
                                    [ this.resetPositionButton ], [ this.refitButton ], [ this.vaneRefitButton ],
                                    [ this.resetButton ], [ this.detectButton, [ "Cancel detection" ] ] ] )
         MLRFitButtonWidth( b, texts );
      // D284: the end of the contents; where the layout puts it is the
      // panel's natural height (the stretch below takes the rest)
      this.panelEnd = new Control( this.panel );
      this.panelEnd.setFixedHeight( 0 );
      panelSizer.add( this.panelEnd );
      panelSizer.addStretch();
      this.panel.sizer = panelSizer;
      this.m_PanelSetUp();

      const middle = new HorizontalSizer;
      middle.spacing = 8;
      middle.add( this.preview, 100 );
      middle.add( this.panelScroll );

      // ---- status and readouts -------------------------------------------
      // D350: a short text always in view, the rest in a fold closed at first
      this.statusLabel = new MLRStatusLine( this );
      this.statusLabel.text = "Detection runs when the dialog opens.";
      this.readoutLabel = new Label( this );
      this.readoutLabel.text = "";
      // M10e: the marking bar takes the readout's place while marking
      this.markingOn = false;
      this.marking = new MLRMarking( this, this );

      // ---- outputs ---------------------------------------------------------
      const outSizer = new HorizontalSizer;
      outSizer.spacing = 6;
      const outLabel = new Label( this );
      outLabel.text = "6  Output:";
      outLabel.toolTip = MLRTip( MLR_DIALOG_STEP_TIPS.output );
      outSizer.add( outLabel );
      this.outBox = new Control( this );
      this.outBox.sizer = new HorizontalSizer;
      this.outBox.sizer.spacing = 6;
      this.newWindowRadio = new RadioButton( this.outBox );
      this.newWindowRadio.text = "Create a new image";
      this.newWindowRadio.toolTip = MLRTip( "Apply writes the corrected image to a new window (" + this.session.view.id +
                                    "_mlr); " + view.id + " is left as it is." );
      this.newWindowRadio.checked = true;
      this.outBox.sizer.add( this.newWindowRadio );
      this.inPlaceRadio = new RadioButton( this.outBox );
      // (a name as long as WBPP's would push the rest of the row out)
      this.inPlaceRadio.text = (view.isPreview ? "Overwrite the preview " : "Overwrite ") + MLRShortName( view.id );
      this.inPlaceRadio.toolTip = MLRTip( "Apply corrects " + view.id + " itself, as one step in its history: " +
                                  "Undo in PixInsight restores it." +
                                  (view.isPreview ? " Only the preview's rectangle is written." : "") );
      this.outBox.sizer.add( this.inPlaceRadio );
      outSizer.add( this.outBox );
      // D367 (the owner, 2026-12-27)
      this.solutionCheck = new CheckBox( this );
      this.solutionCheck.text = "Copy astrometric solution";
      this.solutionCheck.checked = true;
      outSizer.add( this.solutionCheck );
      this.newWindowRadio.onCheck = this.inPlaceRadio.onCheck = function()
      {
         self.m_ShowSolution();
      };
      this.m_ShowSolution();
      outSizer.addSpacing( 16 );
      this.maskCheck = new CheckBox( this );
      this.maskCheck.text = "Mask";
      this.maskCheck.toolTip = MLRTip( "Also make a greyscale image of where the reflections are, for use as a mask in later " +
                               "processing." );
      outSizer.add( this.maskCheck );
      this.maskCombo = new ComboBox( this );
      this.maskCombo.toolTip = MLRTip( "How the mask is scaled. normalised: the reflections from 0 to 1, brightest = 1. " +
                               "absolute: exactly what Apply takes out, in the image's own units. geometry: every " +
                               "reflection at full strength, showing only where they are." );
      for ( const m of MLR_MASK_MODES )
         this.maskCombo.addItem( m );
      outSizer.add( this.maskCombo );
      outSizer.addSpacing( 16 );
      this.gridCheck = new CheckBox( this );
      this.gridCheck.text = "Pattern-offset grid";
      this.gridCheck.toolTip = MLRTip( "Also make an image showing how far the reflection pattern is shifted across the frame " +
                               "(a picture of its distortion)." );
      outSizer.add( this.gridCheck );
      outSizer.addSpacing( 16 );
      this.keepOpenCheck = new CheckBox( this );
      this.keepOpenCheck.text = "Keep open after Apply";
      this.keepOpenCheck.toolTip = MLRTip( MLR_DIALOG_KEEP_OPEN_TIP );
      this.keepOpenCheck.onCheck = function( checked )
      {
         self.m_UpdateApplyState();
      };
      outSizer.add( this.keepOpenCheck );
      outSizer.addStretch();

      // ---- progress and buttons -------------------------------------------
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      this.newInstanceButton = new ToolButton( this );
      this.newInstanceButton.icon = this.scaledResource( ":/process-interface/new-instance.png" );
      this.newInstanceButton.setScaledFixedSize( 24, 24 );
      this.newInstanceButton.toolTip = MLRTip( "Drag this onto the workspace to keep these settings as a process icon. Dropping " +
                                       "the icon on an image corrects it with the same settings, without the dialog." );
      this.newInstanceButton.onMousePress = function()
      {
         this.hasFocus = true;
         MLRSetSessionParameters( self.parameterTexts() );
         this.pushed = false;
         self.newInstance();
      };
      buttons.add( this.newInstanceButton );
      // M13 (design 11 (a) 3, D275): the guide, as the shipped scripts open
      // theirs
      this.helpButton = new ToolButton( this );
      this.helpButton.icon = this.scaledResource( ":/process-interface/browse-documentation.png" );
      this.helpButton.setScaledFixedSize( 24, 24 );
      this.helpButton.toolTip = MLRTip( MLR_DIALOG_HELP_TIP );
      this.helpButton.onClick = function()
      {
         self.showHelp();
      };
      buttons.add( this.helpButton );
      // M12 (design 7.38, D262): the last session's or an icon's adjustments
      this.loadSettingsButton = new PushButton( this );
      this.loadSettingsButton.text = "Load settings...";
      this.loadSettingsButton.toolTip = MLRTip( MLR_DIALOG_LOAD_TIP );
      this.loadSettingsButton.onClick = function()
      {
         self.loadSettings();
      };
      buttons.add( this.loadSettingsButton );
      // D366 (the owner, 2026-12-27)
      this.defaultsButton = new PushButton( this );
      this.defaultsButton.text = "Reset to defaults";
      this.defaultsButton.toolTip = MLRTip( MLR_DIALOG_DEFAULTS_TIP );
      this.defaultsButton.onClick = function()
      {
         self.resetToDefaults();
      };
      buttons.add( this.defaultsButton );
      // M11q (design 7.34, D221): where this session's run log is (the
      // control is runLogButton: logButton is the stacking log's)
      this.runLogButton = new PushButton( this );
      this.runLogButton.text = MLRRunLogButtonText( this.runLog );
      this.runLogButton.toolTip = MLRTip( MLR_RUNLOG_BUTTON_TIP );
      this.runLogButton.onClick = function()
      {
         self.showRunLog();
      };
      buttons.add( this.runLogButton );
      // D447 (design 7.101; the owner, 2026-12-30)
      this.reportButton = MLRReportButton( this );
      buttons.add( this.reportButton );
      // D331 (the owner, 2026-12-26): which version this is
      this.versionLabel = new Label( this );
      this.versionLabel.text = "Version " + VERSION;
      this.versionLabel.textAlignment = TextAlign_Left|TextAlign_VertCenter;
      this.versionLabel.toolTip = MLRTip( MLR_DIALOG_VERSION_TIP + ((MLR_BUILD.length > 0) ? " Build " + MLR_BUILD + "." : "") );
      buttons.add( this.versionLabel );
      // (D354, the owner, 2026-12-27: no progress line here; the box over the
      // preview and the title bar say what is running)
      buttons.addSpacing( 12 );
      buttons.addStretch();
      // D385 (the owner, 2026-12-28)
      this.quickStart = null;
      this.quickStartButton = new PushButton( this );
      this.quickStartButton.text = "Help";
      this.quickStartButton.toolTip = MLRTip( MLR_DIALOG_QUICK_START_TIP );
      this.quickStartButton.onClick = function()
      {
         self.showHelp();
      };
      buttons.add( this.quickStartButton );
      // M12 (design 7.38, D267): greyed unless an Apply stands
      this.undoApplyButton = new PushButton( this );
      this.undoApplyButton.text = "Undo Apply";
      this.undoApplyButton.toolTip = MLRTip( MLR_DIALOG_UNDO_APPLY_TIP );
      this.undoApplyButton.enabled = false;
      this.undoApplyButton.onClick = function()
      {
         self.undoApply();
      };
      buttons.add( this.undoApplyButton );
      this.applyButton = new PushButton( this );
      this.applyButton.text = "Apply";
      this.applyButton.toolTip = MLRTip( MLR_DIALOG_APPLY_TIP );
      this.applyButton.icon = this.scaledResource( ":/icons/ok.png" );
      this.applyButton.enabled = false;
      this.applyButton.onClick = function()
      {
         self.applyPressed();
      };
      buttons.add( this.applyButton );
      this.closeButton = new PushButton( this );
      this.closeButton.text = "Close";
      this.closeButton.toolTip = MLRTip( MLR_DIALOG_CLOSE_TIP );
      this.closeButton.icon = this.scaledResource( ":/icons/close.png" );
      this.closeButton.onClick = function()
      {
         self.m_Closing();
         self.cancel();
      };
      buttons.add( this.closeButton );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 6;
      this.sizer.add( viewSizer );
      this.sizer.add( stretchSizer );
      this.sizer.add( this.fineControl );
      this.sizer.add( aidsSizer );
      this.sizer.add( middle, 100 );
      this.sizer.add( this.statusLabel );
      this.sizer.add( this.marking.bar );
      this.sizer.add( this.readoutLabel );
      this.sizer.add( outSizer );
      // M12 (design 7.38 point 10, D268): a mask on the target is not used
      this.maskLine = new Label( this );
      this.maskLine.wordWrapping = true;
      this.maskLine.text = MLRMaskNote( view );
      this.maskLine.toolTip = MLRTip( MLR_DIALOG_MASK_TIP );
      this.maskLine.visible = this.maskLine.text.length > 0;
      this.sizer.add( this.maskLine );
      this.sizer.add( buttons );
      this.userResizable = true;
      // Return in an edit field confirms the value; it does not press Apply
      this.autoDefaultButton = false;
      this.m_EnableControls( false );
      this.adjustToContents();
      // D284: the least size 1100 x 720 where the screen allows it, never
      // larger than the screen
      this.screenArea = null;
      this.m_WantedSize = null;
      this.m_ScreenKey = "";
      this.fitScreen( false );
   }

   // -------------------------------------------------------------------------
   // D284 (the owner, 2026-12-06): the side panel scrolls; the window stays
   // within its screen
   // -------------------------------------------------------------------------

   /*
    * The panel in its scroll area: as tall as MLR_DIALOG_PANEL_TALL, so that
    * its sizer always lays the contents out at their natural heights (the
    * stretch at the end takes the rest); the scroll range is the place of
    * panelEnd less the height of the area. The area is as wide as the panel
    * and the scroll bar, so nothing is cut or wrapped again when the bar
    * appears; there is never a horizontal bar. The folds open and close in
    * the panel (m_FoldInPanel()); the mouse wheel scrolls it
    * (m_PanelWheelHandlers()).
    */
   m_PanelSetUp()
   {
      const S = this.panelScroll;
      const P = this.panel;
      this.m_PanelLaying = false;
      P.resize( P.width, MLR_DIALOG_PANEL_TALL );
      P.move( 0, 0 );
      this.m_PanelBar = this.m_MeasureScrollBar( 0 );
      S.setFixedWidth( P.width + this.m_PanelBar );
      S.setScaledMinHeight( MLR_DIALOG_PANEL_MIN_HEIGHT );
      S.onVerticalScrollPosUpdated = function( pos )
      {
         P.move( 0, -pos );
      };
      S.viewport.onResize = () =>
      {
         this.m_PanelLayout();
      };
      // any change of the contents' height moves the end
      this.panelEnd.onMove = () =>
      {
         this.m_PanelLayout();
      };
      for ( const bar of Object.values( this.folds ).map( f => f.bar ).concat( [ this.reflections.bar, this.reflections.shapeBar,
                                                                                  this.reflections.edgesBar, this.geometry.bar ] ) )
         this.m_FoldInPanel( bar );
      this.m_PanelWheelHandlers();
      this.m_PanelLayout( true );
   }

   /*
    * The width of the scroll area's vertical bar, measured with the bar
    * shown for the purpose; fallback when it cannot be measured (a window
    * not yet laid out), else MLR_DIALOG_SCROLLBAR_GUESS logical px.
    */
   m_MeasureScrollBar( fallback )
   {
      const S = this.panelScroll;
      S.verticalScrollBarVisible = true;
      S.ensureLayoutUpdated();
      const w = S.width - S.viewport.width;
      S.verticalAutoScroll = true;
      if ( w > 0 )
         return w;
      return (fallback > 0) ? fallback : this.logicalPixelsToPhysical( MLR_DIALOG_SCROLLBAR_GUESS );
   }

   /*
    * D358: a section of the panel by its key (setup, detect, vanes, reflections,
    * floor, adjust, geometry) opened or closed; as it is when it is so already.
    */
   m_Fold( key )
   {
      return (key in this.folds) ? this.folds[key] : this.oneOpen[key];
   }

   openFold( key )
   {
      if ( !this.m_Fold( key ).open )
         this.m_Fold( key ).bar.toggleSection();
   }

   closeFold( key )
   {
      if ( this.m_Fold( key ).open )
         this.m_Fold( key ).bar.toggleSection();
   }

   /*
    * A fold of the panel opens and closes inside the scroll area. SectionBar's
    * own toggle fits the whole window to its contents, which made the window
    * grow with the fold; this one leaves the window as it is, lays the panel
    * out, and scrolls an opened fold into view. The bar's onToggleSection is
    * called as SectionBar calls it (true before, false after).
    */
   m_FoldInPanel( bar )
   {
      const self = this;
      bar.toggleSection = function()
      {
         const section = this.section;
         if ( !(section instanceof Control) )
            return;
         if ( typeof this.onToggleSection === "function" )
            this.onToggleSection( this, true );
         const opening = !section.visible;
         if ( opening )
         {
            section.adjustToContents();
            section.show();
         }
         else
            section.hide();
         self.m_PanelLayout( true );
         if ( opening )
            self.m_PanelShow( this, section );
         if ( typeof this.onToggleSection === "function" )
            this.onToggleSection( this, false );
      };
   }

   /*
    * The scroll range from the panel's natural height and the area's height;
    * the scroll position kept within it. update: lay the panel out first
    * (after a fold was shown or hidden).
    */
   m_PanelLayout( update )
   {
      if ( this.m_PanelLaying || this.panelEnd === undefined )
         return;
      this.m_PanelLaying = true;
      try
      {
         if ( update === true )
            this.panel.ensureLayoutUpdated();
         const S = this.panelScroll;
         const h = S.viewport.height;
         const max = Math.max( 0, this.panelEnd.position.y - h );
         if ( S.maxVerticalScrollPosition !== max || S.minVerticalScrollPosition !== 0 )
            S.setVerticalScrollRange( 0, max );
         S.pageHeight = Math.max( 1, h );
         S.lineHeight = this.m_PanelStep();
         this.m_PanelScrollTo( S.verticalScrollPosition );
      }
      finally
      {
         this.m_PanelLaying = false;
      }
   }

   /*
    * Scrolls the panel to pos (physical px from its top), within the range.
    * Returns the position taken.
    */
   m_PanelScrollTo( pos )
   {
      const S = this.panelScroll;
      const p = Math.max( 0, Math.min( S.maxVerticalScrollPosition, Math.round( pos ) ) );
      if ( S.verticalScrollPosition !== p )
         S.verticalScrollPosition = p;
      if ( this.panel.position.y !== -p )
         this.panel.move( 0, -p );
      return p;
   }

   /*
    * One row of the panel, the scroll step (physical px).
    */
   m_PanelStep()
   {
      return this.font.lineSpacing + this.logicalPixelsToPhysical( 6 );
   }

   /*
    * Scrolls the panel so that an opened fold's bar is in view, and as much
    * of the fold under it as fits; no farther than that. Returns the
    * position taken.
    */
   m_PanelShow( bar, section )
   {
      const S = this.panelScroll;
      const h = S.viewport.height;
      const top = bar.localToControl( this.panel, 0, 0 ).y;
      const bottom = section.localToControl( this.panel, 0, 0 ).y + section.height;
      let pos = S.verticalScrollPosition;
      if ( bottom - top >= h || pos > top )
         pos = top;
      else if ( pos + h < bottom )
         pos = bottom - h;
      return this.m_PanelScrollTo( pos );
   }

   /*
    * A step of the mouse wheel (delta in eighths of a degree, 120 a step)
    * scrolls the panel by MLR_DIALOG_WHEEL_LINES rows. Returns true (the
    * event is used).
    */
   m_PanelWheel( delta )
   {
      this.m_PanelScrollTo( this.panelScroll.verticalScrollPosition -
                            delta/120*MLR_DIALOG_WHEEL_LINES*this.m_PanelStep() );
      return true;
   }

   /*
    * The mouse wheel over the panel scrolls it: over the area, the panel,
    * its labels, buttons, boxes and bars. A slider or an edit field takes
    * the wheel as before while it has the focus, and scrolls the panel when
    * it does not; the lists, the text boxes and the drop-down lists keep
    * their own wheel. A control with a wheel handler of its own keeps it.
    */
   m_PanelWheelHandlers()
   {
      const self = this;
      const Scroll = function( x, y, delta, buttons, modifiers )
      {
         return self.m_PanelWheel( delta );
      };
      const Focused = function( x, y, delta, buttons, modifiers )
      {
         if ( this.hasFocus )
            return false;
         return self.m_PanelWheel( delta );
      };
      const Own = c => c instanceof ComboBox || c instanceof TreeBox || c instanceof TextBox;
      const Field = c => c instanceof Slider || c instanceof Edit || c instanceof SpinBox;
      const Walk = c =>
      {
         if ( Own( c ) || typeof c.onMouseWheel === "function" )
            return;
         if ( Field( c ) )
         {
            c.onMouseWheel = Focused;
            return;
         }
         c.onMouseWheel = Scroll;
         for ( const k of c.children )
            Walk( k );
      };
      this.panelScroll.onMouseWheel = Scroll;
      this.panelScroll.viewport.onMouseWheel = Scroll;
      Walk( this.panel );
   }

   /*
    * The room the screen leaves the window's client area: the available
    * area of its screen (availableScreenRect, without the task bar;
    * screenArea instead when the tests set it), less the window's frame
    * (title bar and borders) as measured once the window is shown, before
    * that MLR_DIALOG_FRAME_GUESS logical px of title bar. Returns
    * { rect, width, height } (physical px).
    */
   screenRoom()
   {
      const r = (this.screenArea instanceof Rect) ? this.screenArea : this.availableScreenRect;
      let fw = 0;
      let fh = this.logicalPixelsToPhysical( MLR_DIALOG_FRAME_GUESS );
      if ( this.visible )
      {
         const f = this.frameRect;
         fw = Math.max( 0, f.width - this.width );
         fh = Math.max( 0, f.height - this.height );
      }
      return { rect: r, width: Math.max( 1, r.width - fw ), height: Math.max( 1, r.height - fh ) };
   }

   /*
    * The window within its screen: its least size is MLR_DIALOG_MIN_WIDTH x
    * MLR_DIALOG_MIN_HEIGHT where the screen allows it, its largest the room
    * (screenRoom()); a larger window is made smaller. place: a shown window
    * is also moved into the screen's available area, and a remembered size
    * that the frame's guess had cut (m_RestoreState()) is given back up to
    * the room. Returns the room.
    */
   fitScreen( place )
   {
      const room = this.screenRoom();
      this.setMinSize( Math.min( this.logicalPixelsToPhysical( MLR_DIALOG_MIN_WIDTH ), room.width ),
                       Math.min( this.logicalPixelsToPhysical( MLR_DIALOG_MIN_HEIGHT ), room.height ) );
      this.setMaxSize( room.width, room.height );
      if ( place === true && this.visible && this.m_WantedSize !== null )
      {
         this.resize( Math.min( this.m_WantedSize[0], room.width ), Math.min( this.m_WantedSize[1], room.height ) );
         this.m_WantedSize = null;
      }
      if ( this.width > room.width || this.height > room.height )
         this.resize( Math.min( this.width, room.width ), Math.min( this.height, room.height ) );
      if ( place === true && this.visible )
      {
         const r = room.rect;
         const f = this.frameRect;
         let x = f.x0;
         let y = f.y0;
         if ( f.x1 > r.x1 )
            x -= f.x1 - r.x1;
         if ( f.y1 > r.y1 )
            y -= f.y1 - r.y1;
         x = Math.max( x, r.x0 );
         y = Math.max( y, r.y0 );
         if ( x !== f.x0 || y !== f.y0 )
            this.move( x, y );
      }
      this.m_ScreenKey = MLRDialogRectKey( this.availableScreenRect );
      this.m_PanelLayout( true );
      return room;
   }

   /*
    * D291: the window about to close, by its Close button, its title bar's
    * close box or the Escape key: a search in progress stops at its next
    * heartbeat, and no timer draws any more.
    */
   m_Closing()
   {
      this.cancelRequested = true;
      this.m_Closed = true;
      if ( this.quickStart !== null )
         this.quickStart.cancel();
      // M11q: the end record says what was running
      if ( this.busy )
         this.m_ClosedDuring = this.m_Detecting ? "detect" : "busy";
      for ( const t of [ this.startTimer, this.draftTimer, this.settleTimer, this.overlayTimer, this.logTimer, this.placeTimer,
                         this.preview.tileTimer, this.preview.outlineTimer ] )
         t.stop();
   }

   /*
    * The window shown: the scroll bar measured on the screen, the window
    * fitted to its screen and placed in it. D396 (the owner, 2026-12-28):
    * the panel starts at its top, step 1, whichever fold is open from the
    * last session.
    */
   m_Shown()
   {
      this.m_Closed = false;
      const bar = this.m_MeasureScrollBar( this.m_PanelBar );
      if ( bar !== this.m_PanelBar )
      {
         this.m_PanelBar = bar;
         this.panelScroll.setFixedWidth( this.panel.width + bar );
      }
      this.fitScreen( true );
      this.m_PanelScrollTo( 0 );
   }

   m_EnableControls( on )
   {
      for ( const key in this.controls )
         this.controls[key].enabled = on;
      // M11e: the background floor's group follows (its own states below)
      this.controlsOn = on === true;
      this.m_UpdateGhostControls();
      this.m_UpdateFloorControls();
      this.applyButton.enabled = on;
      this.undoApplyButton.enabled = on && this.m_Applied !== null;
      this.resetButton.enabled = on;
      this.resetPositionButton.enabled = on;
      this.refitButton.enabled = on;
      this.vaneRefitButton.enabled = on;
      if ( on && this.detected )
         this.m_UpdateVaneLine();
      if ( this.saveProfileButton !== undefined && this.geometry !== undefined )
         this.saveProfileButton.enabled = on && this.geometry.current() !== null;
      if ( !on )
      {
         this.handVanesCheck.enabled = false;
         this.handVanesEdit.enabled = false;
         this.keepVanesButton.enabled = false;
         this.interiorCombo.enabled = false;
         this.ringsCheck.enabled = false;
         if ( this.reflections !== undefined )
            this.reflections.enableControls( false );
      }
      this.m_ShowDetectButton();
      // M11c: the stacking log is read and forgotten between detections only
      if ( this.logButton !== undefined )
      {
         this.logButton.enabled = !this.busy;
         this.m_ShowStacking();
      }
      if ( this.othersButton !== undefined )
      {
         this.othersButton.enabled = !this.busy;
         this.m_ShowOthers();
         this.m_ShowSurveys();
      }
      if ( this.newProfileButton !== undefined )
         this.newProfileButton.enabled = !this.busy;
      this.m_EnableCandidateButtons( on );
      this.m_UpdateLoadButton();
      this.m_UpdateAids();
   }

   /*
    * What the window says, for the run log: it holds how many images of other
    * filters are used, never their names (D313). Those of the whole session,
    * since a text may still tell of images that were let go.
    */
   withoutNames( text )
   {
      const plan = this.session.options.plan;
      const sky = this.session.sky;
      const now = ((plan.others !== undefined && plan.others !== null && Array.isArray( plan.others.views )) ? plan.others.views : [])
                  .concat( (sky !== null && sky !== undefined) ? sky.used.filter( q => q.survey !== true ).map( q => q.id ) : [] )
                  .concat( (this.session.judged || []).filter( q => !q.survey ).map( q => q.id ) );
      for ( const id of now )
         if ( this.m_OtherNames.indexOf( id ) < 0 )
            this.m_OtherNames.push( id );
      return MLRRunRecordNoNames( text, this.m_OtherNames );
   }

   /*
    * D314: the status lines about the other filters: what of them was left
    * out, and, where nothing was found (nothing), that they may help.
    */
   m_OthersLines( nothing )
   {
      const sky = this.session.sky;
      // D340: why there were no survey pictures, where they might have helped
      // (D461: always where the image could not be plate solved)
      const s = this.session.surveys;
      const surveys = (nothing || (s !== null && s !== undefined && s.state === "unsolved")) ? MLRAutoSurveysLine( s ) : "";
      if ( surveys !== "" )
         return [ surveys ].concat( this.m_OthersUsed( sky, nothing ) );
      return this.m_OthersUsed( sky, nothing );
   }

   m_OthersUsed( sky, nothing )
   {
      if ( sky !== null && sky !== undefined && (sky.used.length > 0 || sky.notes.length > 0) )
         return sky.notes.map( t => "Other filters: " + t + "." ).concat( this.m_OthersLeftOut(), (sky.less !== null) ?
                [ "The nebula was worked out from " + MLROtherFilterNames( sky ) + " and set aside while the pattern was measured." ]
                   // D321
                   .concat( (MLROtherFilterCleanText( sky ) !== "") ? [ MLROtherFilterCleanText( sky ).replace( /^./, c => c.toUpperCase() ) + "." ] : [] ) : [] );
      if ( nothing && this.othersOpen() > 0 )
         return [ "A bright nebula can hide the reflections. If the other open images show this target through other filters, choose " +
                  "them under Other filters and press Detect again." ];
      return [];
   }

   /*
    * D469: what the tool left out by itself, and why: [ line ].
    */
   m_OthersLeftOut()
   {
      const out = (this.session.judged || []).filter( q => !q.used );
      const Name = q => q.survey ? MLRSurveyTitle( q.of ) : q.id;
      const none = out.filter( q => q.why === "" ).map( Name );
      return out.filter( q => q.why !== "" ).map( q => "Left out: " + Name( q ) + ", as " + q.why + "." )
             .concat( (none.length > 0) ? [ "Left out, as " + ((none.length > 1) ? "they do" : "it does") + " not show this nebula: " + none.join( ", " ) + "." ] : [] );
   }

   /*
    * The buttons under the list of sources, for its selected row (D357), and
    * those for what is not in it: [Search harder] after a detection that left
    * a candidate or found nothing; M10e, M11r: Manual lattice, and M11a (D73):
    * Add star (at most four), whenever a detection has finished.
    */
   m_EnableCandidateButtons( on )
   {
      if ( this.markButton === undefined )
         return;
      const ready = on === true && !this.busy && this.detected && this.session.result !== null;
      this.m_UpdateExcludeRow( ready );
      const candidate = ready ? this.bestCandidate() : null;
      const free = ready && !this.markingOn;
      this.searchHarderButton.enabled = ready && (candidate !== null || this.session.result.sources.length === 0);
      this.markButton.enabled = free;
      // M11h (D148): the greyed button says why
      this.markButton.toolTip = MLRTip( (!ready && !this.markingOn) ? MLR_DIALOG_MARK_OFF_TIP : MLR_DIALOG_MARK_TIP );
      this.addStarButton.enabled = free && ((this.adjust.added || []).length < MLR_ADDED_MAX || this.m_IdleStar() >= 0);
      const row = ready ? this.sourceRow() : null;
      this.sourceButton.enabled = free && row !== null;
      this.sourceButton.text = ((row !== null && !row.used) ? "Enable " : "Disable ") + ((row !== null) ? row.id : "source");
      this.sourceButton.toolTip = MLRTip( ((row !== null) ? row.id + ": " + MLRDialogSourceUse( row ).reason + "\n\n" : "") + MLR_DIALOG_SOURCE_USE_TIP );
      const marked = ready ? this.m_SelectedMarked() : null;
      const added = ready ? this.m_SelectedAdded() : null;
      for ( const b of [ this.editMarksButton, this.removeMarksButton ] )
      {
         b.visible = marked !== null;
         b.enabled = free && marked !== null;
      }
      // D359: why it is not used, where no other button needs the room
      this.sourceWhyLabel.text = (row !== null && !row.used) ? MLRDialogSourceUse( row ).text : "";
      this.sourceWhyLabel.toolTip = MLRTip( (row !== null) ? row.id + ": " + MLRDialogSourceUse( row ).reason : "" );
      this.sourceWhyLabel.visible = row !== null && !row.used && marked === null && added === null;
      this.removeStarButton.visible = marked === null && added !== null;
      this.removeStarButton.enabled = free && added !== null;
   }

   /*
    * The strongest fitted lattice that the removal does not take (not
    * accepted, or accepted with no channel), a pattern refused for want of
    * a source after every other (M11k, D172); null when there is none. The
    * rule is the core's MLRPipelineOfferCandidate().
    */
   bestCandidate()
   {
      return MLRPipelineOfferCandidate( this.session.result );
   }

   /*
    * D357 (design 7.69): [Enable S2] / [Disable S1] for the selected row. A
    * source that was found leaves the correction (adjust.deleted, or off for a
    * star added or a pattern drawn by hand) and comes back; a pattern that was
    * not accepted is removed all the same (R17, D43: adjust.forced); about a
    * star without one, the tool looks for one (Add star). Then the result is
    * built again from the kept detection, and the edges of what is new are
    * fitted as after a detection. Returns true when it changed something.
    */
   toggleSource()
   {
      const row = this.sourceRow();
      if ( row === null || this.busy || this.markingOn )
         return false;
      if ( row.kind === "star" )
         return this.addStar( row.x, row.y );
      const before = this.adjust;
      const L = row.lattice;
      const s = row.source;
      const Forced = keep =>
      {
         const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
         f.forced = (f.forced || []).filter( p => !(Math.hypot( p[0] - L.star.x, p[1] - L.star.y ) <= MLR_FORCED_MATCH_PX) );
         if ( keep )
            f.forced.push( [ L.star.x, L.star.y ] );
         return MLRNewAdjust( f );
      };
      if ( !row.used )
         this.adjust = (row.kind === "off") ? ((s.offEntry >= 0) ? MLRAdjustEnableOwn( this.adjust, s.offEntry ) :
                                                                   MLRAdjustRestoreSource( this.adjust, s.deletedEntry )) : Forced( true );
      else if ( s.forcedByUser === true || (L !== null && L.forcedByUser === true && !MLRPipelineGhostTaken( s )) )
         this.adjust = Forced( false );
      else
      {
         const own = s.added === true || s.marked === true;
         const most = own ? MLR_OFF_MAX : MLR_DELETED_MAX;
         if ( ((own ? this.adjust.off : this.adjust.deleted) || []).length >= most )
         {
            this.statusLabel.text = "At most " + most + " sources can be disabled.";
            return false;
         }
         this.adjust = own ? MLRAdjustDisableOwn( this.adjust, s.x, s.y ) : MLRAdjustDeleteSource( this.adjust, s.x, s.y );
      }
      const busy = { title: row.used ? "Disabling " + row.id : "Enabling " + row.id, word: "updating",
                     step: "Building the correction " + (row.used ? "without " : "with ") + row.id,
                     note: "A few seconds to a minute: the reflections' interior patterns are fitted again." };
      if ( !this.m_ApplyMarks( true, busy ) )
      {
         this.adjust = before;
         this.statusLabel.text = "Cancelled: nothing changed.";
         return false;
      }
      this.m_Detected( true );
      if ( !row.used )
         this.reflections.fitMissing();
      return true;
   }

   /*
    * D357: the row of the list whose reflections are shown, or null.
    */
   sourceRow()
   {
      return this.sourceRows.find( q => q.id === this.sourceShown ) || null;
   }

   /*
    * D357: a row of the list chosen by hand: that source's reflections alone
    * are listed, and its marker takes the arrow keys.
    */
   pickSource( id )
   {
      this.sourcePicked = true;
      this.showSource( id );
      this.m_UpdateCandidateOutline();
      const h = this.previewHandles().find( q => q.sourceId === id && q.kind === "source" );
      if ( h !== undefined )
         this.preview.select( h );
      else if ( this.selectedHandle !== null )
         this.preview.select( null );
      this.preview.update();
   }

   /*
    * D359 (design 7.71): the star of the row selected in the list of sources,
    * which the preview marks with an X: { x, y, colour, label }, where its own
    * marker is (moved with it), or null.
    */
   previewStarMark()
   {
      const row = this.sourceRow();
      if ( row === null || this.model === null || this.session.result === null )
         return null;
      const h = this.previewHandles().find( q => q.sourceId === row.id && q.kind === "source" );
      return { x: (h !== undefined) ? h.x : row.x, y: (h !== undefined) ? h.y : row.y,
               colour: row.used ? MLR_DIALOG_USED_COLOUR : MLR_DIALOG_NOT_USED_COLOUR, label: row.id };
   }

   /*
    * D357: source id made the one whose reflections are listed (a click on its
    * marker or on one of its reflections; a row).
    */
   showSource( id )
   {
      if ( id === this.sourceShown || !this.sourceRows.some( q => q.id === id ) )
         return;
      this.sourceShown = id;
      this.m_CurrentSourceNode();
      if ( this.reflections !== undefined )
         this.reflections.sourceChanged();
      this.m_EnableCandidateButtons( this.detected && !this.busy );
      this.m_UpdateCandidateOutline();
      this.preview.update();
   }

   m_CurrentSourceNode()
   {
      const was = this.m_SourcesUpdating;
      this.m_SourcesUpdating = true;
      for ( let k = 0; k < this.sourceTree.numberOfChildren; ++k )
         if ( this.sourceTree.child( k ).sourceId === this.sourceShown )
            this.sourceTree.currentNode = this.sourceTree.child( k );
      this.m_SourcesUpdating = was;
   }

   /*
    * D357: the dashed outline of a pattern that is not removed: that of the row
    * chosen by hand (a star without one has its X: D359), else (M11i, "Between
    * 3 and 8") that of a longer search's candidate while its line is up.
    */
   m_UpdateCandidateOutline()
   {
      const r = this.session.result;
      if ( r === null )
         return;
      const image = this.session.view.image;
      const row = this.sourcePicked ? this.sourceRow() : null;
      const cand = this.bestCandidate();
      let outline = null;
      if ( row !== null && !row.used )
         outline = (row.lattice !== null) ? MLRLatticeOutline( row.lattice, image.width, image.height ) : null;
      else if ( cand !== null && cand.discSkyBand === true && MLRNoSourceAbout( r, cand ) === null )
         outline = MLRLatticeOutline( cand, image.width, image.height );
      if ( outline !== null || this.preview.candidateOutline !== null )
      {
         this.preview.candidateOutline = outline;
         this.preview.update();
      }
   }

   /*
    * D357: the name that the list has for a pattern that is not removed, "it"
    * when it has none.
    */
   m_CandidateName( cand )
   {
      const row = this.sourceRows.find( q => !q.used && q.lattice !== null && (q.lattice === cand ||
                                             Math.hypot( q.lattice.star.x - cand.star.x, q.lattice.star.y - cand.star.y ) <= MLR_FORCED_MATCH_PX) );
      return (row !== undefined) ? row.id : "it";
   }

   /*
    * M11m (design 7.31, D185): the box "Centre reflection" of a source:
    * adjust.centre, then its ghost fit once when the component is not in
    * hand (MLRPipelineApplyCentre(), with its progress line; an added
    * source's in the marked path), never a new detection; then the preview
    * model again. A cancelled fit leaves the box as it was.
    */
   setCentre( sourceId, on )
   {
      const s = this.session;
      const before = this.adjust;
      this.adjust = MLRAdjustSetCentre( this.adjust, sourceId, on ? 1 : 0 );
      const src = s.result.sources.find( q => q.id === sourceId ) || null;
      if ( src !== null && src.added === true && on && MLRCentreGhost( src ) === null )
      {
         this.m_Detected();
         return;
      }
      const image = s.view.image;
      const centre = () => MLRPipelineApplyCentre( s.measured(), image.width, image.height, s.result, this.adjust, s.plan.pipeline );
      if ( MLRPipelineCentreNeedsFit( s.result, this.adjust, s.plan.pipeline ) )
      {
         try
         {
            this.m_RunBusy( "Fitting the centre reflection", "fitting", "Fitting the centre reflection", centre, true );
         }
         catch ( x )
         {
            if ( !MLRIsCancel( x ) )
               throw x;
            this.adjust = before;
            this.reflections.refreshCentre();
            return;
         }
      }
      else
         centre();
      this.m_Detected( true );
   }

   /*
    * D369 (design 7.76): the box "Ghost correction": every reflection around a
    * star removed, or left in the image; kept for the next start. Ticked for a
    * pattern without a measured one, that is fitted (setCentre()).
    */
   setGhosts( on )
   {
      const src = this.reflections.centreSource();
      this.ghostsOn = on === true;
      this.adjust = MLRAdjustSetGhosts( this.adjust, this.ghostsOn );
      if ( this.session.result === null || this.session.result === undefined || this.model === null )
         return;
      if ( on && src !== null && !MLRCentreBoxShown( src, this.adjust ) )
      {
         this.setCentre( src.id, true );
         return;
      }
      this.reflections.fill();
      this.m_UpdateGhostControls();
      this.m_UpdateStatus();
      this.requestRender( "adjust" );
   }

   /*
    * D369: the sliders of the ghosts are greyed while none is removed.
    */
   m_UpdateGhostControls()
   {
      const left = MLRAdjustGhostsLeft( this.adjust ) && !(this.reflections !== undefined && this.reflections.rows.some( r =>
                      r.kind === "ghost" && !this.reflections.isOff( r ) ));
      for ( const key of [ "ghostAmount", "ghostScale", "ghostSoftenEdges", "ghostGradient" ] )
         this.controls[key].enabled = this.controlsOn === true && !left;
   }

   /*
    * M10e (D56): the detection's result with the forced candidates and the
    * marked patterns (MLRSession.applyMarked()). Without marks this is
    * MLRPipelineApplyForced() alone, as before (with other filters, D392,
    * the forced ones are measured again too); with marks their fits run
    * under the busy display with Cancel. Returns false when cancelled (the
    * result and the adjust as they were).
    */
   m_ApplyMarks( cancellable, busy )
   {
      const marked = (this.adjust.marked || []).length > 0 || (this.adjust.added || []).length > 0 ||
                     (this.adjust.deleted || []).length > 0 || (this.session.result.deletedSources || []).length > 0 ||
                     this.session.result.sources.some( s => s.marked === true || s.added === true );
      if ( !marked && !this.session.marksOwed( this.adjust ) )
      {
         this.addedInfo = [];
         const image = this.session.view.image;
         MLRPipelineApplyForced( this.session.result, this.adjust, image.width, image.height );
         // M11m (design 7.31, D183, D185): the ghost fit of a forced
         // candidate and of a source whose Centre reflection box is ticked,
         // once (then from the cache: a few seconds the first time)
         {
            const s = this.session;
            const centre = () => MLRPipelineApplyCentre( s.measured(), image.width, image.height, s.result, this.adjust,
                                                         s.plan.pipeline );
            if ( MLRPipelineCentreNeedsFit( s.result, this.adjust, s.plan.pipeline ) )
            {
               try
               {
                  this.m_RunBusy( "Fitting the centre reflection", "fitting", "Fitting the centre reflection", centre, true );
               }
               catch ( x )
               {
                  if ( !MLRIsCancel( x ) )
                     throw x;
               }
            }
            else
               centre();
         }
         // M11a (D71): Refit amplitudes is made again after Detect again
         if ( this.adjust.amplitudes === "refit" && this.session.result.refitKey === undefined )
         {
            const s = this.session;
            try
            {
               this.m_RunBusy( "Refitting the amplitudes", "refitting", "Refitting the amplitudes, as you asked before",
                               () => MLRRefitApply( s.measured(), image.width, image.height, s.result, this.adjust, s.plan.pipeline ),
                               true );
            }
            catch ( x )
            {
               if ( !MLRIsCancel( x ) )
                  throw x;
            }
         }
         return true;
      }
      const adjust = this.adjust;
      try
      {
         const b = Object.assign( marked ? { title: "Fitting the marked pattern", word: "fitting",
                                             step: "Measuring the pattern from your marks",
                                             note: "About half a minute on a mono image, a few minutes on a colour one." } :
                                           { title: "Building the correction", word: "updating",
                                             step: "Measuring the patterns you enabled", note: "" }, busy || {} );
         const r = this.m_RunBusy( b.title, b.word, b.step, () => this.session.applyMarked( adjust ), true, b.note );
         this.adjust = r.adjust;
         this.markedDropped = r.dropped;
         this.addedInfo = r.added || [];
         return true;
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            throw x;
         return false;
      }
   }

   /*
    * [Search harder] (R17, D43): detection again with the finer second pass
    * run on any candidate below the threshold (secondPass "force"); M11i
    * (design 7.29, D149): with it the retry's third step runs whatever its
    * estimated time, when nothing else is found.
    */
   searchHarder()
   {
      const plan = this.session.options.plan;
      const saved = plan.pipeline;
      plan.pipeline = Object.assign( {}, saved || {}, { secondPass: "force" } );
      // M11q: the run log's detect record says how it was started
      this.m_DetectHow = "harder";
      try
      {
         this.runDetection();
      }
      finally
      {
         this.m_DetectHow = null;
         if ( saved === undefined )
            delete plan.pipeline;
         else
            plan.pipeline = saved;
      }
   }

   // -------------------------------------------------------------------------
   // Detection
   // -------------------------------------------------------------------------

   /*
    * D453: the button of step 2: Cancel detection while something runs that it
    * stops, greyed once it was pressed, until that has stopped; else Detect
    * again.
    */
   m_ShowDetectButton()
   {
      const text = this.busy ? "Cancel detection" : "Detect again";
      if ( this.detectButton.text !== text )
      {
         this.detectButton.text = text;
         this.detectButton.toolTip = MLRTip( this.busy ? MLR_DIALOG_CANCEL_TIP : MLR_DIALOG_DETECT_TIP );
         this.m_DetectTurned = new ElapsedTime;
      }
      this.detectButton.enabled = this.busy ? !this.cancelRequested : this.markingOn !== true;
   }

   detectPressed()
   {
      // (the second half of a double click)
      if ( this.m_DetectTurned !== null && this.m_DetectTurned.value < MLR_DIALOG_TURN_S )
         return;
      if ( this.busy )
         this.cancelRun();
      else
         this.detect();
   }

   /*
    * The detection as the user asks for it, or the start of the script: before
    * the first one, what the last session was set to comes back (D365).
    * Returns true when a result is ready.
    */
   detect()
   {
      if ( this.busy )
         return false;
      if ( this.m_Detections === 0 )
      {
         const back = this.bringBack();
         if ( back !== null && back.stopped )
         {
            if ( !this.m_Closed )
               this.showImage( "Stopped. Look over step 1 and press Detect again." );
            return false;
         }
      }
      return this.runDetection();
   }

   /*
    * D452 (the owner, 2026-12-31): the image alone, while nothing was searched,
    * with the zoom and the stretch. Nothing is measured on it, and the
    * detection reads the image again. text: the status line's.
    */
   showImage( text )
   {
      const image = this.session.view.image;
      if ( this.preview.model === null )
      {
         this.preview.message = "Reading the image ...";
         this.preview.update();
         CoreApplication.processEvents( true );
         this.preview.setModel( new MLRPreviewModel( MLRPreviewModelImage( MLRReadChannels( image ), image.width, image.height ) ) );
      }
      this.m_UpdateReadout();
      this.statusLabel.text = text;
   }

   /*
    * Runs detection and fitting through the session (progress text and
    * Cancel). Returns true when a result is ready. M11q (design 7.34): the
    * run log's detect record, however it ends.
    */
   runDetection()
   {
      if ( this.busy )
         return false;
      const how = (this.m_DetectHow !== null) ? this.m_DetectHow : ((this.m_Detections > 0) ? "again" : "first");
      ++this.m_Detections;
      this.m_DetectInfo = {};
      this.runLog.begin( this.adjust );
      const T = new ElapsedTime;
      let ok = false;
      this.m_Detecting = true;
      try
      {
         ok = this.m_RunDetection();
      }
      finally
      {
         this.m_Detecting = false;
         this.m_LogDetect( how, T.value, ok );
      }
      // D348: then the edges of its reflections, unless the window was closed
      if ( ok && this.fitsEdges && !this.m_FitNoEdges && !this.m_Closed )
         this.reflections.fitAfterDetection( this.m_EdgesGiven );
      return ok;
   }

   /*
    * M11q (design 7.34, D216): the detect record of the detection just
    * ended (how: "first", "again", "harder"), with what it changed in the
    * adjust (the per-reflection values kept or dropped).
    */
   m_LogDetect( how, seconds, ok )
   {
      const s = this.session;
      const info = this.m_DetectInfo || {};
      this.runLog.finish( () => MLRRunRecordDetect( {
         how, ok, seconds: Math.round( 100*seconds )/100, cancelled: info.cancelled === true, error: info.error,
         problems: info.problems, plan: s.plan, planOptions: s.options.plan, timings: s.timings, surveys: s.surveys, judged: s.judged, solved: s.solved,
         found: ok ? this.runLog.found( s.result, s.plan, true ) : null, kept: info.kept } ), this.adjust );
   }

   m_RunDetection()
   {
      // M12 (design 7.38, D267): a detection reads the view again, and must
      // not read a corrected image: a standing in-place Apply is taken back
      // first (one that wrote new windows stands)
      if ( this.m_Applied !== null && this.m_Applied.replaced )
      {
         if ( !this.m_TakeBack() )
         {
            this.statusLabel.text = this.applyNote;
            return false;
         }
         this.applyNote = MLR_DIALOG_DETECT_TAKEN_BACK;
      }
      else if ( this.m_Applied === null )
         this.applyNote = "";
      // M12 (D262): a load's note holds until the next detection, which
      // uses what was loaded; the plan options it runs with
      this.loadNote = "";
      if ( this.m_Detections > 1 )
         this.backNote = "";
      this.m_PlanSurveys();
      this.m_OthersAsked = this.m_OthersText();
      this.m_DetectedPlan = this.m_PlanTexts();
      // M11g (D140): the focal ratio asked once, before the first search
      this.m_AskFocalRatio();
      this.busy = true;
      this.cancelRequested = false;
      this.detected = false;
      this.model = null;
      this.preview.setModel( null );
      this.preview.message = "Detecting the microlens pattern ...";
      this.m_EnableControls( false );
      this.statusLabel.clearDetails();
      this.statusLabel.text = "Detecting: maps, sources, lattice and ghost fits. A full-size master takes about " +
                              "3 to 6 minutes. Cancel detection (or Close) stops it; nothing is changed.";
      const T = new ElapsedTime;
      const self = this;
      // M10: the core's heartbeat keeps the dialog responsive (about ten
      // repaints a second), shows the step and stops the run on Cancel
      this.stage = { stage: "", done: 0, total: 0 };
      const hook = MLRHeartbeatHook( {
         interval: MLR_DIALOG_HEARTBEAT_INTERVAL,
         onTick: ( label, seconds ) => self.m_ShowDetectProgress( label, seconds ),
         cancelled: () => self.cancelRequested || console.abortRequested,
         cancelText: "MLR: detection cancelled" } );
      this.heartbeat = hook;
      this.session.options.heartbeat = hook;
      this.session.options.stacksOf = this.adjust;
      this.session.options.progress = function( stage, done, total )
      {
         self.stage = { stage, done, total, second: self.session.second || "" };
         hook.label = "";
         hook.force = true;
         hook();
      };
      let failed = null;
      let error = null;
      // M10c: where the sources with per-reflection values were, to carry the
      // values to the new fit only where the pattern is found again
      // M12 (D262): or where a session loaded before any fit had them
      const saved = (this.m_PendingSources !== null) ? this.m_PendingSources.saved :
                    ((this.session.result !== null && this.session.result !== undefined) ?
                     MLRSourceFingerprints( this.session.result, this.adjust ) : null);
      console.abortEnabled = true;
      this.m_ShowDetectProgress( "", 0 );
      CoreApplication.processEvents();
      try
      {
         failed = this.session.detect();
      }
      catch ( x )
      {
         error = x;
      }
      finally
      {
         console.abortEnabled = false;
         this.session.options.progress = null;
         this.session.options.heartbeat = null;
         this.busy = false;
         this.m_StepSaid = "";
         this.preview.setBusy( null );
         this.windowTitle = this.baseTitle;
         // (D461: the detection may have worked it out)
         this.m_ShowSolution();
      }
      this.detectSeconds = T.value;
      if ( error !== null )
      {
         const cancelled = MLRIsCancel( error );
         this.m_DetectInfo = { cancelled, error: cancelled ? null : error };
         this.preview.message = cancelled ? "Detection cancelled." : "Detection failed.";
         this.statusLabel.text = cancelled ? "Detection cancelled. [Detect again] starts over; nothing was changed." :
                                 "Detection failed: " + String( error ) + ". Press Report a problem... so that it can be looked into.";
         this.preview.update();
         this.m_EnableControls( false );
         this.m_ShowTrain();
         return false;
      }
      if ( failed !== null )
      {
         this.preview.message = "Nothing to remove.";
         const p = failed.problems || [];
         this.m_DetectInfo = { problems: p.slice() };
         this.statusLabel.text = (p.length > 0) ? p.join( "\n" ) : "No microlens lattice found. Nothing will be changed.";
         this.preview.update();
         this.m_EnableControls( false );
         this.m_ShowTrain();
         return false;
      }
      // D348: the settings loaded before this detection are drawn as they are
      const auto = this.fitsEdges && !this.m_FitNoEdges;
      this.m_EdgesGiven = (this.m_PendingSources !== null) ? { adjust: this.adjust, edges: this.m_PendingSources.edges } : null;
      if ( auto && this.reflections !== undefined )
         this.reflections.startAutomatic( saved, this.session.plan.pipeline.factor );
      // M10c: the per-reflection values kept or dropped (design 7.20)
      const kept = MLRAdjustKeepReflections( this.adjust, saved, this.session.result, this.session.plan.pipeline.factor, auto );
      this.adjust = kept.adjust;
      this.reflectionNotes = kept.notes;
      // D297: a search for stacked reflections was of the earlier fit
      if ( this.reflections !== undefined )
      {
         this.reflections.forgetFound();
         // D342: the places were the earlier pattern's
         this.reflections.places = null;
      }
      this.m_PendingSources = null;
      this.m_DetectInfo = { kept: kept.notes.slice() };
      this.m_Detected();
      return true;
   }

   /*
    * The busy display during detection (M10): the step in words, what the
    * fit is doing, a bar that moves on every heartbeat (a bar that stops
    * moving means the run has stopped) and the elapsed time.
    */
   m_ShowDetectProgress( label, seconds )
   {
      this.m_ShowBusy( { title: "Detecting the microlens pattern", word: "detecting",
                         step: MLRDialogStepText( this.stage ), detail: MLRDialogDetailText( label ), seconds,
                         note: "A full-size master takes about 3 to 6 minutes." } );
   }

   /*
    * Shows b { title, word, step, detail, seconds, note } in the preview and
    * in the title bar.
    */
   m_ShowBusy( b )
   {
      const elapsed = MLRFormatElapsed( b.seconds );
      this.busyPhase = (this.busyPhase || 0) + 1;
      // D449: each step in the log as it begins (not each of its rounds)
      const key = b.title + "|" + String( b.step || "" ).replace( /[0-9]+/g, "#" );
      if ( key !== this.m_StepSaid )
      {
         this.m_StepSaid = key;
         this.runLog.step( b.title, b.step );
      }
      // D385: Cancel in the box too, for what can be stopped: the button of
      // step 2 can be out of sight
      this.preview.setBusy( { lines: [ b.title, b.step, b.detail ], phase: this.busyPhase,
                              stop: (this.busy === true) ? (this.cancelRequested ? "stopping" : "can") : "",
                              footer: elapsed + " elapsed" + ((b.note.length > 0) ? ".   " + b.note : "") } );
      this.windowTitle = this.baseTitle + " | " + b.word + " " + elapsed;
   }

   /*
    * D385: Cancel detection, and Cancel in the busy display: what is running
    * stops at its next heartbeat.
    */
   cancelRun()
   {
      if ( !this.busy )
         return;
      this.cancelRequested = true;
      this.m_ShowDetectButton();
   }

   /*
    * Runs fn() with a repaint-only heartbeat and the busy display (Apply,
    * Refit amplitudes): no clicks are taken and nothing can cancel it.
    */
   m_RunBusy( title, word, step, fn, cancellable, note )
   {
      const self = this;
      const spec = {
         interval: MLR_DIALOG_HEARTBEAT_INTERVAL, userInput: cancellable === true,
         onTick: ( label, seconds ) => self.m_ShowBusy( { title, word, step, detail: MLRDialogDetailText( label ),
                                                          seconds, note: note || "" } ) };
      // M10e: Cancel stops a long run (the marked fit) at its next heartbeat
      if ( cancellable === true )
      {
         spec.cancelled = () => self.cancelRequested || console.abortRequested;
         spec.cancelText = "MLR: cancelled";
         this.cancelRequested = false;
         this.busy = true;
         this.m_ShowDetectButton();
         console.abortEnabled = true;
      }
      const hook = MLRHeartbeatHook( spec );
      this.m_ShowBusy( { title, word, step, detail: "", seconds: 0, note: note || "" } );
      CoreApplication.processEvents( true );
      try
      {
         return MLRWithHeartbeat( hook, fn );
      }
      finally
      {
         if ( cancellable === true )
         {
            this.busy = false;
            this.m_ShowDetectButton();
            console.abortEnabled = false;
         }
         this.m_StepSaid = "";
         this.preview.setBusy( null );
         this.windowTitle = this.baseTitle;
      }
   }

   /*
    * M11c (D101): Read WBPP log... opens a file dialog that starts in the
    * folder "logs" beside the image's folder when there is one (question
    * 34: WBPP writes master/ and logs/ side by side).
    */
   m_ChooseWBPPLog()
   {
      const d = new OpenFileDialog;
      d.caption = "Read the WBPP log of this image";
      d.filters = [ [ "WBPP logs", "*.log", "*.txt" ], [ "All files", "*" ] ];
      try
      {
         const p = String( this.session.view.window.filePath );
         if ( p.length > 0 )
         {
            const dir = File.extractDrive( p ) + File.extractDirectory( p );
            const logs = dir.replace( /[\/\\]+$/, "" ).replace( /[\/\\][^\/\\]*$/, "" ) + "/logs";
            if ( File.directoryExists( logs ) )
               d.initialPath = logs;
         }
      }
      catch ( x )
      {
      }
      if ( d.execute() )
         this.readWBPPLog( d.filePath );
   }

   /*
    * Reads WBPP's log for this image (also the tests' entry): an accepted
    * stacking goes into the plan options of the next detection. D361 (the
    * owner, 2026-12-27): a log that is not this image's is said in a window.
    * Returns MLRReadWBPPLog()'s result.
    */
   readWBPPLog( path )
   {
      const r = MLRReadWBPPLog( path, MLRViewInput( this.session.view, { subHeaders: false } ) );
      this.m_TakeLog( r, path );
      if ( !r.ok )
      {
         const has = this.session.options.plan.stacking !== undefined || this.processLog !== null;
         const reason = r.reason.charAt( 0 ).toUpperCase() + r.reason.slice( 1 );
         this.statusLabel.text = "The stacking log is not used: " + r.reason + "." + (has ? " The one read before stays in use." : "");
         this.m_Warn( "WBPP log", "This log is not used for this image.\n\n" + reason + ".\n\n" + (this.logOfImage ? MLR_DIALOG_LOG_THIN : MLR_DIALOG_LOG_WHERE) );
         return r;
      }
      this.statusLabel.text = (r.stacking !== null) ? "Stacking log read: press Detect again to use it." :
                              "The log is of this image. " + MLR_DIALOG_PROCESS_LOG;
      return r;
   }

   /*
    * MLRReadWBPPLog()'s result r of the file path taken over: the last log
    * that was accepted is the one in use, and is read again in the next
    * session (D365).
    */
   m_TakeLog( r, path )
   {
      if ( r.ok )
      {
         if ( r.stacking !== null )
            this.session.options.plan.stacking = r.stacking;
         else
            delete this.session.options.plan.stacking;
         // D431: the files of its exposures, for this session alone
         this.session.options.exposures = MLRExposuresKnown( r, path, this.session.view );
         this.processLog = (r.stacking === null) ? r.processLog : null;
         this.lastSetUp.log = path;
      }
      this.logRefused = r.ok ? "" : r.reason;
      this.logOfImage = r.ofImage === true;
      this.m_ShowStacking();
      this.m_UpdateVaneLine();
   }

   /*
    * D431: the exposures of the log in use are on this computer.
    */
   exposuresThere()
   {
      const x = this.session.options.exposures;
      return x !== undefined && x !== null && x.there;
   }

   /*
    * Something the user has to know now, in a window of its own (none in
    * automation mode: the tests read warned), and a question.
    */
   m_Warn( title, text )
   {
      this.warned = text;
      if ( !CoreApplication.automationMode )
         (new MessageBox( text, title, StdIcon_Warning, StdButton_Ok )).execute();
   }

   m_Ask( title, text )
   {
      return !CoreApplication.automationMode &&
             (new MessageBox( text, title, StdIcon_Question, StdButton_Yes, StdButton_No )).execute() === StdButton_Yes;
   }

   /*
    * Forget: the next detection runs without the log.
    */
   forgetWBPPLog()
   {
      delete this.session.options.plan.stacking;
      this.session.options.exposures = null;
      this.processLog = null;
      this.logRefused = "";
      this.lastSetUp.log = null;
      this.m_ShowStacking();
      this.m_UpdateVaneLine();
      this.statusLabel.text = "Stacking log forgotten: press Detect again.";
   }

   /*
    * The row's line: the sub count, the two groups with their shares, the
    * registration in two words; a mixed master's line in the warning colour.
    * D361: what the process log says; a log that was refused.
    */
   m_ShowStacking()
   {
      const s = this.session.options.plan.stacking;
      const has = s !== undefined && s !== null;
      const refused = !has && this.processLog === null && this.logRefused !== "";
      this.logLine.text = has ? MLRDialogStackingLine( s ) : ((this.processLog !== null) ? MLRDialogProcessLogLine( this.processLog ) :
                                                              (refused ? (this.logOfImage ? "not complete" : "not this image") : ""));
      this.logLine.toolTip = MLRTip( has ? "What the log says about this image. Shares are by integration weight." +
                                   (this.exposuresThere() ? " Its exposures are on this computer: Find stacked reflections reads them to see where the reflections were in each." : "") :
                             ((this.processLog !== null) ? MLRProcessLogText( this.processLog ) + " " + MLR_DIALOG_PROCESS_LOG :
                              (refused ? "The log is not used: " + this.logRefused + "." : "No stacking log is in use.")) );
      this.logLine.styleSheet = (refused || (has && s.mixed)) ? "QLabel { color: #c06000; }" : "";
      this.logForgetButton.enabled = (has || this.processLog !== null || refused) && !this.busy;
   }

   /*
    * D469 (design 7.112): the plan option others while nobody has chosen: the
    * tool's own choice, with the star removal tool that Starless uses ("":
    * none installed).
    */
   m_OthersAuto()
   {
      return { auto: true, tool: this.starTools[this.starToolCombo.currentItem] || "" };
   }

   /*
    * Whether the pictures were chosen by hand.
    */
   othersByHand()
   {
      const o = this.session.options.plan.others;
      return o !== undefined && o !== null && o.auto !== true;
   }

   /*
    * D313, D469: Choose images... of the Other filters row. choice: given
    * instead of asked (the tests): { auto: true }, or { views, pictures (left
    * out: the box for the survey pictures rules) }, or the ids of views alone. It
    * goes into the plan options of the next detection. Returns the plan option,
    * or null.
    */
   chooseOthers( choice )
   {
      const plan = this.session.options.plan;
      const own = this.othersByHand() ? plan.others : null;
      let c = choice;
      if ( c === undefined )
         c = MLRAskFilters( this.session.view, (own !== null) ? { views: own.views, pictures: own.pictures } : null,
                            { judged: this.session.judged || null, auto: this.surveysCheck.checked, clear: () => this.clearSurveys() } );
      else if ( Array.isArray( c ) )
         c = (c.length > 0) ? { views: c } : null;
      if ( c === null )
         return null;
      plan.others = (c.auto === true) ? this.m_OthersAuto() :
                    Object.assign( { views: c.views.slice(), tool: this.m_OthersAuto().tool }, Array.isArray( c.pictures ) ? { pictures: c.pictures.slice() } : {} );
      this.lastSetUp.forgotten = false;
      this.m_ShowOthers();
      this.statusLabel.text = (c.auto === true && this.m_OthersText() === this.m_OthersAsked) ? "The tool goes on choosing the pictures itself." :
                              "Other pictures chosen: press Detect again to use them.";
      return plan.others;
   }

   /*
    * D469 (the owner, 2026-12-31; Forget before): the tool chooses again.
    */
   resetOthers()
   {
      this.session.options.plan.others = this.m_OthersAuto();
      this.lastSetUp.out = [];
      this.m_ShowOthers();
      this.statusLabel.text = "The tool chooses the other pictures again: press Detect again.";
   }

   /*
    * D363 (the owner, 2026-12-27): Clear, for the survey pictures: those in
    * use are let go, the ones open are closed, and the files kept on this
    * computer are deleted. The box beside it stays as it is: ticked, the next
    * detection gets new ones. Returns { files, bytes, images }, or null.
    */
   clearSurveys()
   {
      if ( this.busy )
         return null;
      const q = MLRClearPictures( this.session.view.window );
      MLRAutoSurveysForget();
      const plan = this.session.options.plan;
      if ( this.othersByHand() )
         plan.others.views = plan.others.views.filter( id => q.ids.indexOf( id ) < 0 );
      this.lastSetUp.before = this.lastSetUp.before.filter( e => !MLRIsKeptPictureFile( e.file ) );
      this.m_ShowOthers();
      this.m_ShowSurveys();
      this.statusLabel.text = "Survey pictures cleared: " + q.files + " file" + ((q.files === 1) ? "" : "s") + ", " + MLRDialogMegabytes( q.bytes ) + "." +
                              (this.surveysCheck.checked ? " The next detection downloads them again when they can help; untick the box to go without." :
                                                           " Press Detect again to search without them.");
      return { files: q.files, bytes: q.bytes, images: q.ids.length };
   }

   /*
    * Clear is there when there is something to clear; the box names the
    * source that is set now.
    */
   m_ShowSurveys()
   {
      this.surveysCheck.toolTip = MLRTip( MLRDialogSurveysTip( MLRSurveyReceiver( MLRSurveySource() ) ) );
      const kept = MLRKeptPictures();
      const bytes = kept.reduce( ( sum, q ) => sum + q.size, 0 );
      this.surveysClearButton.enabled = kept.length > 0 && !this.busy;
      this.surveysClearButton.toolTip = MLRTip( (kept.length > 0) ?
         "Delete the survey pictures kept on this computer (" + kept.length + ", " + MLRDialogMegabytes( bytes ) + "), close those that are open and stop " +
         "using them. New ones are downloaded when a detection needs them and the box is ticked." :
         "Deletes the survey pictures kept on this computer. There are none now." );
   }

   /*
    * D340: "Use survey pictures automatically": kept for the next time, and
    * in the plan options of the next detection, with the tool Starless uses.
    */
   setSurveys( on )
   {
      MLRSurveysAutoKeep( on === true );
      if ( this.surveysCheck.checked !== (on === true) )
         this.surveysCheck.checked = on === true;
      this.m_PlanSurveys();
      if ( this.detected )
         this.statusLabel.text = (on === true) ? "Survey pictures will be used: press Detect again." :
                                                 "Survey pictures will not be used: press Detect again.";
   }

   m_PlanSurveys()
   {
      const plan = this.session.options.plan;
      const tool = this.starTools[this.starToolCombo.currentItem] || "";
      if ( this.surveysCheck.checked )
         plan.surveys = { tool };
      else
         delete plan.surveys;
      // (D469: with the tool that is set now)
      if ( plan.others !== undefined && plan.others !== null )
         plan.others.tool = tool;
   }

   /*
    * Which pictures the next detection asks for, as a text to compare.
    */
   m_OthersText()
   {
      const plan = this.session.options.plan;
      return JSON.stringify( [ MLROthersParameterText( plan ), this.othersByHand() ? plan.others.views : this.m_OthersLikely() ] );
   }

   /*
    * The row's line: who chose, and which pictures are used; after a detection
    * with the tool's own choice, what that detection used.
    */
   m_ShowOthers()
   {
      const o = this.session.options.plan.others;
      const byHand = this.othersByHand();
      const sky = this.session.sky;
      this.othersResetButton.enabled = byHand && !this.busy;
      // (the pictures chosen by hand count, not the box)
      const ruled = byHand && Array.isArray( o.pictures );
      this.surveysCheck.enabled = !this.busy && !ruled;
      // D365: those of the last session that do not serve here
      const out = this.lastSetUp.out.map( t => "\nLeft out, " + t + "." ).join( "" );
      const Surveys = ids => ids.map( id => MLRSurveyTitle( id ) );
      let views = [];
      let pictures = [];
      let text = "";
      let tip = "";
      if ( byHand )
      {
         views = o.views;
         pictures = ruled ? Surveys( o.pictures ) : [];
         text = MLRDialogOthersLine( views, pictures.length );
         tip = (views.length + pictures.length > 0) ? "You chose: " + views.concat( pictures ).join( ", " ) + "." :
               "You chose none: the pattern is measured on the image as it is.";
      }
      else if ( this.detected && this.session.judged !== undefined && this.session.judged !== null && this.m_OthersText() === this.m_OthersAsked )
      {
         const used = (sky !== null && sky !== undefined && sky.less !== null) ? this.session.judged.filter( q => q.used ) : [];
         views = used.filter( q => !q.survey ).map( q => q.id );
         pictures = Surveys( used.filter( q => q.survey ).map( q => q.of ) );
         text = (used.length > 0) ? "Automatic: " + MLRDialogOthersLine( views, pictures.length ) : "Automatic: none used";
         tip = (used.length > 0) ? "The tool chose: " + views.concat( pictures ).join( ", " ) + "." :
               "The pictures at hand show too little of what this image shows: the pattern was measured on the image as it is.";
      }
      else if ( this.detected && o !== undefined && o !== null && this.m_OthersText() === this.m_OthersAsked )
      {
         // there was none to hold against the image
         const s = this.session.surveys;
         text = "Automatic: none used";
         tip = ((s !== null && s !== undefined && s.state === "unsolved") ? "The sky survey pictures need a plate-solved image. " : "No picture of this field that helps was at hand. ") +
               "The pattern was measured on the image as it is.";
      }
      else
      {
         views = (o !== undefined && o !== null) ? this.m_OthersLikely() : [];
         const surveys = this.surveysCheck.checked;
         const n = this.othersOpen();
         if ( o !== undefined && o !== null )
         {
            text = (views.length > 0) ? "Automatic: " + MLRDialogOthersLine( views, 0 ) + (surveys ? ", survey pictures" : "") :
                   (surveys ? "Automatic: survey pictures" : "Automatic: none open");
            tip = "The next detection uses " + ((views.length > 0) ? views.join( ", " ) + (surveys ? " and the survey pictures of this field that help" : "") :
                  (surveys ? "the survey pictures of this field that help" : "the image alone")) + ".";
         }
         else
         {
            text = (n > 0) ? n + " can be used" : "";
            tip = ((n > 0) ? n + " open image" + ((n > 1) ? "s" : "") + " can be used here. " : "") + "Nothing is chosen: the pattern is measured on the image as it is.";
         }
      }
      this.othersLine.text = text;
      this.othersLine.toolTip = MLRTip( tip + out );
   }

   /*
    * The open images that the tool chooses by itself.
    */
   m_OthersLikely()
   {
      try
      {
         return MLROtherFiltersAuto( this.session.view );
      }
      catch ( x )
      {
         return [];
      }
   }

   /*
    * How many open images can be used: of this one's size, or (D328) placed by
    * their sky coordinates.
    */
   othersOpen()
   {
      try
      {
         return MLROtherFilterViews( this.session.view ).filter( q => q.usable ).length;
      }
      catch ( x )
      {
         return 0;
      }
   }

   /*
    * The telescope row changed (R17): the plan option obstruction for the
    * next detection (absent: the image's information, else fitted). D288:
    * Profile takes the profile shown in the line below; D289: Auto also
    * lets go of a chosen profile, and of the one remembered for the
    * telescope.
    */
   m_ScopeChanged()
   {
      if ( this.m_ScopeUpdating )
         return;
      const kind = MLR_DIALOG_SCOPES[this.scopeCombo.currentItem].kind;
      const plan = this.session.options.plan;
      if ( kind === "profile" )
      {
         // D349: the only one there is needs no second choice
         const k = (this.trainIds.length === 1) ? 0 : this.trainCombo.currentItem;
         if ( k >= 0 && k < this.trainIds.length )
            this.trainChosen( this.trainIds[k] );
         else
         {
            this.m_ShowObstruction();
            this.statusLabel.text = "Choose the telescope in the Profile list, in the line below.";
         }
         return;
      }
      if ( kind === "auto" )
      {
         delete plan.obstruction;
         if ( plan.trainId !== undefined || this.trainBefore !== null )
         {
            delete plan.trainId;
            MLRPersistenceForgetTrain( MLRTelescopeSettingsName( this.targetView ) );
            this.trainEdited = true;
         }
         this.fillTrains();
         this.focalAsked = false;
         this.m_ShowFocal();
      }
      else
      {
         plan.obstruction = (kind === "refractor") ? 0 : this.obstructionEdit.value/100;
         this.m_ShowObstruction();
      }
      this.statusLabel.text = "Telescope changed: press Detect again to search with it.";
   }

   /*
    * D384 (the owner, 2026-12-28): the obstruction was typed (a share of the
    * aperture). Over the profile in the line below it counts for this image and
    * comes back with the telescope; the profile keeps its own until Save... On
    * Auto that profile becomes the chosen one.
    */
   obstructionTyped( value )
   {
      if ( this.m_ScopeUpdating )
         return;
      if ( MLR_DIALOG_SCOPES[this.scopeCombo.currentItem].kind === "reflector" )
      {
         this.m_ScopeChanged();
         return;
      }
      const t = this.shownTrain();
      if ( t === null || !(t.obstruction > 0) )
         return;
      this.trainChosen( t.id, true/*keepFocal*/ );
      const own = Math.round( 100*t.obstruction );
      if ( Math.round( 100*value ) === own )
         return;
      this.session.options.plan.obstruction = value;
      this.trainEdited = true;
      this.m_ShowScopeKind();
      this.fillTrains();
      this.statusLabel.text = "Obstruction changed for this image (the profile " + t.name + " has " + own + " %): press Detect again to " +
                              "search with it.";
   }

   /*
    * D384: the telescope whose profile the Profile line shows (chosen,
    * remembered or picked by the tool), or null.
    */
   shownTrain()
   {
      const k = (this.trainCombo !== undefined) ? this.trainCombo.currentItem : -1;
      if ( !(k >= 0 && k < this.trainIds.length) )
         return null;
      return MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.find( t => t.id === this.trainIds[k] ) || null;
   }

   /*
    * D384: the obstruction in the Telescope line: the typed one, else that of
    * the profile shown, else, on Auto, the one the detection settled on. It
    * can be typed in for a Reflector and over a profile that has one, and is
    * empty where there is none or none is known. D471: Profile, in that line,
    * names the type that the profile shown has.
    */
   m_ShowObstruction()
   {
      const kind = MLR_DIALOG_SCOPES[this.scopeCombo.currentItem].kind;
      const typed = this.session.options.plan.obstruction;
      const t = (kind === "refractor") ? null : this.shownTrain();
      const ring = t !== null && t.obstruction > 0;
      let value = 0;
      if ( kind === "reflector" )
         value = (typed > 0) ? typed : this.obstructionEdit.value/100;
      else if ( ring )
         value = (kind === "profile" && typed > 0) ? typed : t.obstruction;
      else if ( kind === "auto" )
         value = this.m_FoundObstruction();
      const updating = this.m_ScopeUpdating;
      this.m_ScopeUpdating = true;
      try
      {
         const shown = this.shownTrain();
         const at = MLR_DIALOG_SCOPES.findIndex( q => q.kind === "profile" );
         this.scopeCombo.setItemText( at, MLR_DIALOG_SCOPES[at].text + ((shown !== null) ? " (" + MLRTrainType( shown ) + ")" : "") );
         this.obstructionEdit.enabled = kind === "reflector" || ring;
         if ( value > 0 )
            this.obstructionEdit.setValue( Math.round( 100*value ) );
         else
            this.obstructionEdit.edit.text = "";
      }
      finally
      {
         this.m_ScopeUpdating = updating;
      }
   }

   /*
    * The obstruction of the last detection's plan or fit, 0 when there is none
    * or it was typed.
    */
   m_FoundObstruction()
   {
      const s = this.session;
      if ( s.plan === null || s.plan === undefined || s.plan.instrument === undefined || s.plan.summary.sources.obstruction === "user" )
         return 0;
      let epsilon = s.plan.instrument.obstruction;
      if ( s.result !== null && s.result !== undefined )
         for ( const L of s.result.lattices )
            if ( L.pupilChoice !== undefined && L.pupilChoice !== null )
               epsilon = L.pupilChoice.epsilon;
      return (epsilon > 0) ? epsilon : 0;
   }

   /*
    * D288, D384: the Telescope line's choice for the plan options. A typed
    * obstruction over a chosen profile that has one is still the profile,
    * unless the line says Reflector.
    */
   scopeKind()
   {
      const t = this.chosenTrain();
      return MLRDialogScopeKind( this.session.options.plan, t !== null && t.obstruction > 0 &&
                                                             MLR_DIALOG_SCOPES[this.scopeCombo.currentItem].kind !== "reflector" );
   }

   /*
    * D288: the Telescope line's list and obstruction from the plan options
    * (scopeKind(), m_ShowObstruction()).
    */
   m_ShowScopeKind()
   {
      const updating = this.m_ScopeUpdating;
      this.m_ScopeUpdating = true;
      try
      {
         const kind = this.scopeKind();
         this.scopeCombo.currentItem = MLR_DIALOG_SCOPES.findIndex( q => q.kind === kind );
         this.m_ShowObstruction();
      }
      finally
      {
         this.m_ScopeUpdating = updating;
      }
   }

   /*
    * D288: the telescope profile chosen in the Telescope line, or null (not
    * chosen, None, or no longer known).
    */
   chosenTrain()
   {
      const id = this.session.options.plan.trainId;
      if ( typeof id !== "string" || id === "none" )
         return null;
      return MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.find( t => t.id === id ) || null;
   }

   /*
    * The profile line (M11b; under the Telescope line since D288): every
    * known telescope and "None", the user's choice (else the plan's)
    * selected, and how it came. D349: before any detection made a plan, the
    * one remembered for this telescope, which the first detection takes.
    */
   fillTrains()
   {
      const s = this.session;
      if ( s === undefined || s === null || this.trainCombo === undefined )
         return;
      const merged = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX );
      const chosen = s.options.plan.trainId;
      const made = (s.plan !== null && s.plan !== undefined) ? s.plan : null;
      const planTrain = (made !== null && made.train !== null) ? made.train.id : null;
      const known = (made === null && typeof chosen !== "string" && s.options.rememberTrain !== false) ?
                    MLRPersistenceTrain( MLRTelescopeSettingsName( this.targetView ) ) : null;
      this.trainBefore = merged.trains.some( t => t.id === known ) ? known : null;
      const updating = this.m_ScopeUpdating;
      this.m_ScopeUpdating = true;
      try
      {
         this.trainCombo.clear();
         this.trainIds = merged.trains.map( t => t.id );
         for ( const t of merged.trains )
            this.trainCombo.addItem( t.name );
         this.trainCombo.addItem( "None" );
         const id = (typeof chosen === "string") ? chosen : ((this.trainBefore !== null) ? this.trainBefore : planTrain);
         const k = (id === null || id === "none") ? this.trainIds.length : this.trainIds.indexOf( id );
         this.trainCombo.currentItem = (k >= 0) ? k : this.trainIds.length;
      }
      finally
      {
         this.m_ScopeUpdating = updating;
      }
      const how = (made !== null) ? made.trainMethod : "none";
      const pending = this.trainEdited === true ||
                      (typeof chosen === "string" && chosen !== planTrain && !(chosen === "none" && planTrain === null));
      this.trainNote.text = pending ? "Detect again" :
                            ((made === null) ? ((this.trainBefore !== null) ? "remembered" : "") : ((how === "focalLength") ? "matched" : ((how === "only") ? "the only one" :
                             ((how === "user") ? "chosen" : "no match"))));
      this.trainNote.toolTip = MLRTip( pending ? "Press Detect again to search with this telescope." :
                               (made === null) ? ((this.trainBefore !== null) ? "You chose it before for this telescope: the search starts from it." :
                                                  "No search has been made yet: choose a telescope in the list, or let the search pick one.") :
                               ((how === "focalLength") ? "Picked by the camera and the focal length in the image's information." :
                                ((how === "user") ? "You chose it, now or before: a choice is remembered for this telescope. Auto " +
                                                    "in the line above lets the tool pick again." :
                                 ((how === "only") ? "The only telescope known for this camera." :
                                                     "No known telescope has this image's camera and focal length."))) );
      // D384: the obstruction is the shown profile's
      this.m_ShowObstruction();
      this.m_ShowNewScope();
   }

   /*
    * D464 (the owner, 2026-12-31; design 7.107): the telescope that took the
    * image, when it has no profile (MLRTelescopeOfPlan()), or null: also with a
    * profile chosen by the user, now or before.
    */
   imageTelescope()
   {
      const made = (this.session.plan !== undefined) ? this.session.plan : null;
      if ( this.chosenTrain() !== null || this.trainBefore !== null || (made !== null && made.train !== null) )
         return null;
      try
      {
         return MLRTelescopeOfPlan( this.m_ImagePlan(), MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains );
      }
      catch ( x )
      {
         // (an image whose information cannot be read)
         return null;
      }
   }

   /*
    * The last detection's plan, or one made from the image's information.
    */
   m_ImagePlan()
   {
      const s = this.session;
      if ( s.plan !== null && s.plan !== undefined )
         return s.plan;
      if ( this.m_FocalInput === undefined )
         this.m_FocalInput = MLRViewInput( this.targetView, { subHeaders: false } );
      const known = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX );
      return MLRPlanRun( this.m_FocalInput, { trainId: "none", cameras: known.cameras, trains: known.trains } );
   }

   /*
    * D464: the line under the Profile list: that telescope, unless the user
    * chose None.
    */
   m_ShowNewScope()
   {
      const t = (this.session.options.plan.trainId === "none") ? null : this.imageTelescope();
      // (the panel has room for some 55 characters; the window of profiles has all)
      const text = (t !== null) ? MLRTelescopeText( t ) : "";
      this.newScopeLabel.text = (t !== null) ? ((text.length > 38) ? text.slice( 0, 37 ).trim() + "\u2026" : text) + ": no profile yet" : "";
      this.newScopeLabel.visible = this.newScopeSpace.visible = t !== null;
   }

   /*
    * D349: the Telescope and Profile lines after a detection that was
    * cancelled or found nothing: the profile it had taken, and the list. A
    * Telescope line set to Profile with none chosen yet stays so.
    */
   m_ShowTrain()
   {
      if ( this.scopeKind() !== "auto" )
         this.m_ShowScopeKind();
      this.fillTrains();
      this.m_ShowFocal();
   }

   /*
    * D414 (design 7.90): MLRFocalRatioForView() of this image with a session's
    * options, or with nothing known when the image cannot be read.
    */
   m_FocalOf( options )
   {
      try
      {
         // (the image's information stays while the window is open)
         if ( this.m_FocalInput === undefined )
            this.m_FocalInput = MLRViewInput( this.targetView, { subHeaders: false } );
         return MLRFocalRatioForView( this.targetView, this.m_FocalInput,
                                      (this.options.rememberFocal === false) ? Object.assign( {}, options, { rememberFocal: false } ) : options );
      }
      catch ( x )
      {
         return { N: 0, from: "none" };
      }
   }

   /*
    * D414: the f/ field: the focal ratio that the next search will take, typed,
    * the image's or the profile's, and in a word where it comes from; empty and
    * "needed" while nothing gives it.
    */
   m_ShowFocal()
   {
      const f = this.m_FocalOf( this.session.options );
      const updating = this.m_ScopeUpdating;
      this.m_ScopeUpdating = true;
      this.focalEdit.setValue( f.N );
      this.m_ScopeUpdating = updating;
      const back = f.from === "remembered" || (f.from === "typed" && this.focalRemembered > 0 && f.N === this.focalRemembered);
      this.focalNote.text = back ? "remembered" : ((f.from === "none") ? "needed" :
                                                   ((f.from === "profile" || f.from === "pattern") ? "profile" :
                                                   ((f.from === "name") ? "by name" : "")));
      this.m_FocalTrain = this.m_TrainOptics();
      return f;
   }

   /*
    * D414: the chosen profile's aperture and focal length, as a text.
    */
   m_TrainOptics()
   {
      const t = this.chosenTrain();
      return (t !== null) ? JSON.stringify( [ t.id, t.apertureMm, t.focalLengthMm ] ) : "";
   }

   /*
    * D414: a chosen profile that knows its focal ratio brings it, as it brings
    * its obstruction: a value typed before is let go (one measured on a saved
    * pattern counts less than a typed one).
    */
   m_TakeProfileFocal()
   {
      const o = this.session.options;
      if ( !(o.plan.focalRatio > 0) || this.chosenTrain() === null )
         return;
      const plan = Object.assign( {}, o.plan );
      delete plan.focalRatio;
      if ( this.m_FocalOf( Object.assign( {}, o, { plan } ) ).from !== "profile" )
         return;
      delete o.plan.focalRatio;
      this.focalRemembered = 0;
   }

   /*
    * The focal ratio was typed (M10d, question 17): the plan option for the
    * next detection (0: the image's information, else none).
    */
   m_FocalChanged( value )
   {
      if ( this.m_ScopeUpdating )
         return;
      const plan = this.session.options.plan;
      if ( value > 0 )
         plan.focalRatio = value;
      else
         delete plan.focalRatio;
      if ( this.options.rememberFocal !== false )
         MLRRememberFocalRatio( this.targetView, value );
      this.focalRemembered = 0;
      this.m_ShowFocal();
      this.statusLabel.text = "Focal ratio changed: press Detect again to search with it.";
   }

   /*
    * The telescope row from what the detection used: the user's choice
    * stays; on Auto, the obstruction the plan or the fit settled on; the
    * focal ratio (m_ShowFocal()).
    */
   m_ShowScope()
   {
      // D288: the kind of telescope the detection was made with (a profile
      // remembered for this telescope shows as Profile)
      this.trainEdited = false;
      this.m_ShowScopeKind();
      this.fillTrains();
      this.m_ShowFocal();
   }

   m_Detected( applied )
   {
      const T = new ElapsedTime;
      // D357: after a detection the first source that is used is shown
      if ( applied !== true )
         this.sourceShown = null;
      // R17 (D43): what the user asked to remove anyway; M10e (D56): the
      // patterns marked by hand, fitted again on a new detection
      if ( applied !== true )
         this.m_ApplyMarks( false );
      const old = this.model;
      this.model = new MLRPreviewModel( MLRPreviewModelSource( this.session ) );
      this.model.keepDisplay( old );
      this.m_ShowStars();
      this.m_ShowNebula();
      // D348: the patterns built again (a star added, a source deleted)
      if ( !this.model.fittedEdges && this.reflections !== undefined && Object.keys( this.reflections.automatic ).length > 0 )
         this.model.setFitted( this.reflections.withAutomatic( MLRNewAdjust( {} ) ) );
      this.model.setAdjust( this.adjust );
      this.detected = true;
      this.preview.setModel( this.model );
      this.modelSeconds = T.value;
      this.m_EnableControls( true );
      this.holeControl.enabled = this.session.result.lattices.some( L => L.epsilon > 0 );
      this.m_UpdateVaneLine();
      // the Interior choice matters only where the fit made a template or a
      // ghost profile
      this.interiorCombo.enabled = this.session.result.lattices.some( L => L.interior !== undefined && L.interior !== null ) ||
                                   this.session.result.sources.some( src => (src.ghosts || []).some( g =>
                                      g.perChannel.some( pc => pc.profile !== undefined && pc.profile !== null ) ) );
      this.m_UpdateRingsCheck();
      this.m_ShowScope();
      this.m_FillSources();
      this.reflections.fill();
      this.geometry.fill();
      this.m_UpdateStatus();
      this.m_UpdateReadout();
      this.m_EnableCandidateButtons( true );
      // D358: what to try, when no reflections were found
      if ( applied !== true && !this.sourceRows.some( q => q.used || q.kind === "off" ) )
      {
         this.openFold( "detect" );
         this.openFold( "missing" );
      }
      // M11e: an icon's or an earlier area, read on this image
      this.m_UpdateFloorControls();
      this.m_UpdateFloorReadout();
   }

   /*
    * D357 (design 7.69): the list of sources: every one that was found, those
    * that are not used in grey. The row shown stays by its id; without one it
    * is the first source used, else the strongest pattern, else the first row.
    */
   m_FillSources()
   {
      const r = this.session.result;
      this.sourceRows = MLRPipelineListedSources( r );
      this.m_SourcesUpdating = true;
      this.sourceTree.clear();
      for ( const q of this.sourceRows )
      {
         const node = new TreeBoxNode( this.sourceTree );
         node.sourceId = q.id;
         const s = q.source;
         const L = q.lattice;
         const use = MLRDialogSourceUse( q );
         const report = r.report.find( e => e.id === q.id );
         const ghosts = (q.used && report !== undefined) ? this.m_GhostsOf( report ).filter( g => g.donut ? MLRAdjustGhostSelected( g, this.adjust ) :
                                                                                                    (g.selected && (g.accepted || g.forced)) ) : [];
         const by = (s === null) ? ((L !== null) ? "its pattern" : "its light") :
                    s.method + ((s.added === true) ? " (added)" : "") + ((s.sigma >= 0.5) ? " +-" + s.sigma.toFixed( 0 ) : "");
         node.used = q.used;
         [ q.id + ((s !== null && s.estimated) ? " (estimated)" : ""), "", q.x.toFixed( 1 ), q.y.toFixed( 1 ), by,
           (L === null) ? "-" : ((L.marked === true) ? "by hand" : L.z.toFixed( 1 ) + (L.accepted ? "" : " ?")),
           (ghosts.length > 0) ? ghosts.map( g => g.R0.toFixed( 0 ) ).join( ", " ) + " px" : (q.used ? "none" : "-") ].forEach( ( t, k ) =>
         {
            node.setText( k, t );
            node.setToolTip( k, MLRTip( q.id + ": " + use.reason + ((k === 6 && ghosts.length > 1) ? "\nReflections around the star: " + t : "") ) );
            if ( !q.used )
               node.setTextColor( k, 0xff808080 );
         } );
         node.setIcon( 1, this.scaledResource( q.used ? MLR_DIALOG_USED_ICON : MLR_DIALOG_NOT_USED_ICON ) );
      }
      MLRFitColumns( this.sourceTree, this.panel.width );
      const was = this.sourceShown;
      if ( this.sourceRow() === null )
      {
         const offer = this.bestCandidate();
         const q = this.sourceRows.find( e => e.used ) || this.sourceRows.find( e => offer !== null && e.lattice === offer ) || this.sourceRows[0];
         this.sourceShown = (q !== undefined) ? q.id : null;
         this.sourcePicked = false;
      }
      this.m_CurrentSourceNode();
      this.m_SourcesUpdating = false;
      if ( this.sourceShown !== was && this.reflections !== undefined )
         this.reflections.sourceChanged();
   }

   /*
    * The reflections around the star of a source (its report s): the report's,
    * or those Fit edges found in their place (D319).
    */
   m_GhostsOf( s )
   {
      const live = this.session.result.sources.find( q => q.id === s.id );
      const list = (live !== undefined) ? MLRAdjustGhosts( live, this.adjust ) : [];
      return list.some( g => g.donut === true ) ? list : (s.ghost || []);
   }

   /*
    * D350: what was found, in one sentence: the reflections in the list, the
    * stars they are about, and whether they are removed.
    */
   m_FoundText( removable )
   {
      const And = list => (list.length < 2) ? list.join() : list.slice( 0, -1 ).join( ", " ) + " and " + list[list.length - 1];
      const report = this.session.result.report;
      const rows = (this.reflections !== undefined) ? this.reflections.rows : [];
      const off = rows.filter( q => this.reflections.isOff( q ) );
      // D369: those that Ghost correction leaves
      const ghosts = MLRAdjustGhostsLeft( this.adjust ) ? off.filter( q => q.kind === "ghost" ).length : 0;
      if ( !removable && ghosts === 0 )
         return "A possible pattern was found around " + And( report.map( s => s.id ) ) + ", but it is not clear enough. Nothing will be removed.";
      const ids = report.map( s => s.id ).filter( id => rows.some( q => q.sourceId === id ) );
      const fitted = Object.values( this.adjust.stacks || {} ).some( e => e.edges !== undefined );
      const Left = ( k, one, more ) => (k === 0) ? "" : ((k === 1) ? one : more);
      const all = off.length > 0 && off.length === rows.length;
      return "Found " + ((rows.length > 0) ? rows.length + " reflection" + ((rows.length === 1) ? "" : "s") + " around " + And( ids ) :
                                             "reflections around " + And( report.map( s => s.id ) )) +
             (fitted ? ", with their edges fitted" : "") + ". " +
             // D368, D369
             Left( ghosts, "The ghost around the star stays in the image (Ghost correction is off). ",
                   "The " + ghosts + " ghosts around the star stay in the image (Ghost correction is off). " ) +
             ((all && ghosts === 0) ? "All of them are disabled: " :
              Left( off.length - ghosts, (off.length - ghosts) + " is disabled and stays in the image. ",
                    (off.length - ghosts) + " are disabled and stay in the image. " )) +
             (all ? ((ghosts === 0) ? "nothing" : "Nothing") + " will be removed." : "Ready to apply.");
   }

   /*
    * The status line (briefing section 2): what was found, the warnings of
    * design 7.1 (stage 0), adjusted by hand, stale amplitudes. D350: all of it
    * is the Details; in view are what was found (m_FoundText()), the lines
    * that ask for something to be done next, and that there are notes.
    */
   m_UpdateStatus()
   {
      const r = this.session.result;
      const lines = [];
      const next = [];
      const Next = line =>
      {
         lines.push( line );
         next.push( line );
      };
      const n = r.report.length;
      const parts = [];
      for ( const s of r.report )
      {
         const L = s.lattices.find( q => q.accepted ) || ((s.lattices.length > 0) ? s.lattices[0] : null);
         let t = s.id + ((s.added === true) ? " (added)" : "") + " " + s.method + " at (" + s.x.toFixed( 1 ) + ", " +
                 s.y.toFixed( 1 ) + ")";
         if ( s.added === true && L === null )
            t += ": no lattice";
         if ( L !== null && L.marked === true )
         {
            const src = r.sources.find( q => q.id === s.id );
            const full = (src !== undefined) ? (src.lattices.find( q => q.id === L.id ) || null) : null;
            t += ": " + MLRDialogMarkedText( L, this.isColor, full );
            const R = L.markedReport || {};
            next.push( s.id + " is marked by hand" + ((R.kept === "marks") ? ", and too faint for the fit to place it" :
                                                      ((R.weak === true) ? ", and weak" : "")) +
                       ": check its outline against the reflections." );
            // M11m (design 7.31, D186): its centre reflection
            const centre = (src !== undefined) ? MLRCentreStatusText( src, this.adjust ) : "";
            if ( centre.length > 0 )
               t += " " + centre.charAt( 0 ).toUpperCase() + centre.slice( 1 ) + ".";
            parts.push( t );
            continue;
         }
         if ( L !== null )
         {
            t += L.accepted ? ": lattice z " + L.z.toFixed( 1 ) + (L.acceptedBy === "secondPass" ? " (confirmed at finer sampling)" :
                               (L.acceptedBy === "edges" ? " (found by the reflections' edges)" : "")) :
                              (L.forced ? ": pattern z " + L.z.toFixed( 1 ) + ", not accepted, removed at your request" :
                                          ": possible lattice (z " + L.z.toFixed( 1 ) + "). Not removed.");
            // R17: found, but no channel passed its own check, so nothing of it is removed
            if ( L.accepted && !L.forced && L.channelsAccepted !== undefined && L.channelsAccepted.length === 0 )
               t += ", found but not removed: no channel passed its check";
            else if ( L.accepted && L.forced && L.channelsAccepted !== undefined && L.channelsAccepted.length === 0 )
               t += ", removed at your request";
            if ( L.pupilChoice !== undefined && L.pupilChoice !== null )
               t += (L.pupilChoice.chosen === "annulus") ?
                    " (ring-shaped reflections, obstruction " + (100*L.pupilChoice.epsilon).toFixed( 0 ) + " % fitted)" :
                    " (filled reflections: no central obstruction, fitted)";
         }
         // M11m (design 7.31, D186): the centre reflection of a forced
         // pattern or a ticked box in its own words
         const live = r.sources.find( q => q.id === s.id );
         const own = (live !== undefined) ? MLRCentreGhost( live ) : null;
         // D319: those of Fit edges are in the words below
         const ghosts = this.m_GhostsOf( s ).filter( g => !MLRAdjustGhostsLeft( this.adjust ) && g.donut !== true && g.selected && (g.accepted || g.forced) && (own === null || g.id !== own.id) );
         if ( ghosts.length > 0 )
            t += "; centre ghost " + ghosts.map( g => g.R0.toFixed( 0 ) ).join( " and " ) + " px";
         const centre = (live !== undefined) ? MLRCentreStatusText( live, this.adjust ) : "";
         if ( centre.length > 0 )
            t += "; " + centre;
         if ( s.estimated )
            t += " (source estimated" + ((s.sigma > 0) ? ", +-" + s.sigma.toFixed( 0 ) + " px" : "") + ": drag its marker to confirm or place it)";
         parts.push( t );
      }
      // R17: "Ready to apply" only when the removal changes something
      let removable = false;
      for ( const s of r.report )
      {
         if ( s.lattices.some( L => L.forced || (L.accepted && (L.channelsAccepted === undefined || L.channelsAccepted.length > 0)) ) )
            removable = true;
         if ( (s.ghost || []).some( g => g.selected && (g.accepted || g.forced) && !MLRAdjustReflectionOff( this.adjust, s.id, MLRAdjustGhostKey( g ) ) ) )
            removable = true;
      }
      const deleted = r.deletedSources || [];
      if ( n > 0 )
         lines.push( "Found " + n + " source" + ((n === 1) ? "" : "s") + ": " + parts.join( "; " ) + "." +
                     (removable ? " Ready to apply." : " Nothing will be removed.") );
      else if ( deleted.length > 0 )
         lines.push( "Every source that was found is disabled. Nothing will be removed." );
      else
         lines.push( "No reflection pattern was accepted. Nothing will be removed. If you can see the reflections, press " +
                     "Manual lattice (under the source list) and draw them." );
      // D341: groups of reflections that only their edges show
      for ( const L of r.lattices )
         if ( MLRGridText( L ).length > 0 && (L.accepted || L.forced) )
            lines.push( L.sourceId + ": " + MLRGridText( L ) );
      // D339: what the edges alone say is near, not exact
      if ( (this.reflections === undefined || this.reflections.automaticState !== "running") &&
           Object.keys( this.adjust.stacks || {} ).length === 0 && r.lattices.some( L => L.accepted && L.acceptedBy === "edges" ) )
         Next( "Press Fit edges next (under Adjust Individual Reflections): it places the edges of this pattern exactly." );
      // D348: the fit of the edges that followed the detection
      if ( this.reflections !== undefined )
         for ( const line of this.reflections.automaticLines() )
            if ( /press Fit edges|^The edges of the reflections could not/.test( line ) )
               Next( line );
            else
               lines.push( line );
      // D351: without the focal ratio the size of the reflections is a guess, and
      // the edges are fitted from it
      const plan = this.session.plan;
      if ( n > 0 && plan !== null && plan.instrument !== undefined && !(plan.instrument.focalRatio > 0) )
         Next( "The telescope's focal ratio is not known: type it in the f/ field and press Detect again for a better correction." );
      // D314: what was used, or could be
      for ( const line of this.m_OthersLines( n === 0 && deleted.length === 0 ) )
         if ( /not plate solved/i.test( line ) || (n === 0 && /press Detect again/i.test( line )) )
            Next( line );
         else
            lines.push( line );
      // M11a (D89)
      for ( const s of deleted )
         lines.push( s.id + " is disabled: its reflections are left in the image." );
      // M11k (design 7.7, D173): a pattern about a star too faint to cause it
      const cand = this.bestCandidate();
      for ( const line of MLRNoSourceStatusLines( r, cand ) )
         if ( removable )
            lines.push( line );
         else
            Next( line );
      // M11g (design 7.28): the retry with the bright nebula left out, the
      // classes the areas hid, an assumed disc size
      const retryLine = MLRRetryStatusLine( r.located );
      if ( retryLine.length > 0 )
         lines.push( retryLine );
      // M11i (design 7.29, D149): the retry's third step, a sky fitted under
      // each reflection: found by it, not run for its cost, or nothing; D245:
      // [Search harder]'s whole time, this search's included
      const skyLine = MLRDiscSkyStatusLine( r.located, this.detectSeconds );
      if ( skyLine.length > 0 )
         lines.push( skyLine );
      for ( const s of r.report )
         for ( const L of s.lattices )
            if ( L.accepted || L.forced )
               for ( const line of MLRExclusionInfoLines( L ) )
                  lines.push( s.id + ": " + line );
      // R17 (D43): the best candidate the removal does not take (M11k: the
      // test it failed named; a refused pattern's line is above). M11i
      // ("Between 3 and 8"): a fit of the retry's third step has its own
      // line, and its outline is drawn while the line is up
      if ( cand !== null && MLRNoSourceAbout( r, cand ) === null )
      {
         const name = this.m_CandidateName( cand );
         if ( cand.discSkyBand === true )
            lines.push( MLRDiscSkyCandidateLine( cand ) );
         else
            lines.push( "The strongest pattern not removed: " + ((name !== "it") ? name + ", " : "") + "z " + cand.z.toFixed( 1 ) + " about (" +
                        cand.star.x.toFixed( 0 ) + ", " + cand.star.y.toFixed( 0 ) + ")" + (cand.accepted ? "" : "; " + MLRPipelineCandidateNeed( cand )) +
                        ". Enable " + name + " in the list of sources to remove it; Search harder looks again more finely." );
         if ( !removable )
            next.push( "Enable " + name + " in the list of sources to remove it all the same; Search harder looks more finely." );
      }
      this.m_UpdateCandidateOutline();
      // M11a (D73): an added star whose pattern was not accepted, or not used
      // (M11k, question 81: accepted about a star too faint to cause it)
      for ( const e of (this.addedInfo || []) )
         if ( e.status === "candidate" )
            Next( e.message );
         else if ( e.status === "refused" )
            Next( "! The star you added is not used: " + e.message );
         else if ( e.warning !== undefined && e.warning !== null && e.warning.length > 0 )
            Next( "! " + e.warning );
      for ( const note of (this.reflectionNotes || []) )
         lines.push( "! " + note );
      // M10c: the reflections adjusted, and the smooth-shape warning
      {
         let shaped = 0;
         for ( const id in (this.adjust.reflections || {}) )
            for ( const key in this.adjust.reflections[id] )
            {
               const e = this.adjust.reflections[id][key];
               // D368
               if ( e.off === 1 )
                  continue;
               if ( e.bowl !== undefined || e.saddle !== undefined )
                  ++shaped;
            }
         const count = MLRAdjustReflectionCounts( this.adjust ).own;
         if ( count > 0 )
            lines.push( count + " reflection" + ((count === 1) ? "" : "s") + " adjusted on its own" +
                        ((shaped > 0) ? "; smooth shape on " + shaped + " (it can remove real sky under them)" : "") + "." );
      }
      const warnings = (this.session.plan !== null ? this.session.plan.warnings : []).concat( r.warnings || [] );
      for ( const w of warnings )
         lines.push( "! " + w );
      // what the search for copies of the pattern (several positions in one
      // master, e.g. both pier sides) did, when it ran (design note 16, P1)
      for ( const s of r.report )
         for ( const L of s.lattices )
         {
            const cf = L.copiesFit;
            if ( cf === null || cf === undefined || cf.tried !== true )
               continue;
            if ( cf.accepted )
               lines.push( s.id + ": the pattern sits at " + ((L.copies !== null && L.copies !== undefined) ? L.copies.length : 2) +
                           " positions in this master; all are removed" + ((cf.message !== "") ? ". " + cf.message : "") + "." );
            else
               lines.push( s.id + ": copies of the pattern were looked for: " +
                           ((cf.message !== "") ? cf.message : "none accepted (" + cf.reason + ")") + "." );
         }
      // M10b: where the fitted interior pattern is drawn (M11d: a radial
      // profile counted apart, the edge feet and the own rings)
      for ( const s of r.report )
         for ( const L of s.lattices )
            if ( L.interior !== null && L.interior !== undefined )
            {
               const tried = L.interior.filter( c => c.members.length >= 2 );
               const pattern = tried.filter( c => c.used && c.candidate !== "radial" );
               const radial = tried.filter( c => c.used && c.candidate === "radial" );
               if ( tried.length > 0 )
                  lines.push( s.id + ": interior: the fitted pattern in " + pattern.length + " of " + tried.length + " disc classes" +
                              ((radial.length > 0) ? ", a profile from the middle to the rim in " + radial.length : "") +
                              ", the ramp in the rest" +
                              ((this.adjust.interior === 0 && pattern.length + radial.length > 0) ? " (Interior is set to ramp)" : "") + "." );
               const ft = L.feet;
               if ( ft !== null && ft !== undefined && (ft.outer.tried || ft.hole.tried) )
               {
                  const parts = [];
                  for ( const e of [ "outer", "hole" ] )
                     if ( ft[e].tried )
                        parts.push( e + " edge " + (ft[e].kept ? "kept" : "not kept") +
                                    ((ft[e].ratio === ft[e].ratio) ? " (" + ft[e].ratio.toFixed( 3 ) + " of the ramp's residual)" :
                                                                     " (" + ft[e].reason + ")") );
                  lines.push( s.id + ": the light just beyond the edges of the discs on the ramp (edge feet): " + parts.join( "; " ) +
                              (((ft.outer.kept || ft.hole.kept) && this.adjust.interior === 0) ? " (Interior is set to ramp)" : "") + "." );
               }
               const or = L.ownRings;
               if ( or !== null && or !== undefined && or.measured > 0 )
                  lines.push( s.id + ": own rings: kept in " + or.kept + " of " + or.measured + " reflections" +
                              ((or.kept === 0) ? "" : ((this.adjust.ownRings === 1) ? ((this.adjust.interior === 0) ?
                               " (not with Interior set to ramp)" : " (switch on)") : " (switch off)")) + "." );
               if ( L.aligned )
                  lines.push( s.id + ": each disc's edges are aligned to the pattern, for the registration's warp" +
                              ((this.adjust.interior === 0) ? " (not with Interior set to ramp)" : "") + "." );
            }
      // M10b stage D: the centre ghosts drawn with their radial profile
      for ( const s of r.report )
         for ( const g of (s.ghost || []) )
            if ( g.perChannel.some( pc => pc.profile !== null && pc.profile !== undefined ) )
               lines.push( s.id + ": the centre ghost of " + g.R0.toFixed( 0 ) + " px is drawn with its measured brightness " +
                           "from the middle to the rim" + ((this.adjust.interior === 0) ? " (Interior is set to ramp)" : "") + "." );
      // adjusted by hand
      const changed = [];
      for ( const key of MLR_ADJUST_KEYS )
         if ( this.adjust[key] !== MLR_ADJUST_RANGES[key][2] )
            changed.push( (key === "interior") ? "interior: ramp" : ((key === "ownRings") ? "rings: each reflection's own" :
                          key + " " + this.adjust[key].toFixed( 3 ).replace( /0+$/, "" ).replace( /\.$/, "" )) );
      if ( MLRDialogHasNudges( this.adjust ) )
         changed.push( "position" );
      // D286
      if ( MLRAdjustHandVanes( this.adjust ) !== null )
         changed.push( "vanes drawn by hand" );
      // D297
      {
         let stacked = 0;
         let fitted = 0;
         for ( const key in (this.adjust.stacks || {}) )
         {
            const e = this.adjust.stacks[key];
            if ( e.copies.length > 1 )
               stacked += e.orders.length;
            // D306; D348: the detection's own are not a change by hand
            const own = (this.reflections !== undefined) ? this.reflections.automatic[key] : undefined;
            if ( e.edges !== undefined && !(own !== undefined && JSON.stringify( own.entry.edges ) === JSON.stringify( e.edges )) )
               fitted += e.orders.length;
         }
         if ( stacked > 0 )
            changed.push( stacked + " reflection" + ((stacked === 1) ? "" : "s") + " drawn stacked" );
         if ( fitted > 0 )
            changed.push( fitted + " reflection" + ((fitted === 1) ? "" : "s") + " drawn with fitted edges" );
         const ticks = (this.reflections !== undefined) ? this.reflections.ticksChanged() : 0;
         if ( ticks > 0 )
            changed.push( "Fitted edges changed on " + ticks + " reflection" + ((ticks === 1) ? "" : "s") );
      }
      // D342
      {
         const added = (this.reflections !== undefined) ? this.reflections.placesChanged() : 0;
         if ( added > 0 )
            changed.push( added + " reflection" + ((added === 1) ? "" : "s") + " added or taken off" );
      }
      // M11e: the background floor
      if ( MLRAdjustFloorOn( this.adjust ) )
         changed.push( "background floor " + this.adjust.floor.offset.toFixed( 2 ) + (this.adjust.floor.follow === 1 ? " (following)" : " (flat)") );
      // M11c (design 7.25): what the stacking log said, when it was used
      for ( const line of (r.stackingReport || []) )
         lines.push( line );
      // D361: and what WBPP's process log says of the image
      if ( this.processLog !== null )
         lines.push( MLRProcessLogText( this.processLog ) + " It does not say which exposures were turned." );
      // D297: a log that says the reflections may be stacked ones
      if ( this.reflections !== undefined )
      {
         const hint = MLRStackHint( this.session.options.plan.stacking, r, this.adjust, Object.keys( this.reflections.stackFound ), this.exposuresThere() );
         if ( hint.length > 0 )
            Next( hint );
      }
      if ( changed.length > 0 )
         lines.push( "Adjusted by hand: " + changed.join( ", " ) + ". Reset returns to the fit." );
      // M11a (D71): the refitted brightness was measured for an earlier state
      if ( this.adjust.amplitudes === "refit" && r.refitKey !== undefined && r.refitKey !== MLRRefitKey( this.adjust ) )
         Next( "The brightness values were measured before your last changes. Press Refit amplitudes before Apply if " +
                     "a process icon must reproduce this result exactly." );
      const refitAt = (this.refitNudges !== undefined) ? this.refitNudges : null;
      if ( refitAt === null || refitAt !== MLRDialogRefitKey( this.adjust ) )
         for ( const L of r.lattices )
            if ( MLRAdjustAmplitudesStale( this.adjust, L.sourceId, L.discRadius, [ L ] ) )
            {
               // M10d: a vane trim or width beyond its threshold, or a nudge
               const vanes = Math.abs( this.adjust.vaneAngle ) > MLR_ADJUST_VANE_STALE_DEG ||
                             this.adjust.vaneWidth > MLR_ADJUST_VANE_STALE_WIDTH ||
                             this.adjust.vaneWidth < 1/MLR_ADJUST_VANE_STALE_WIDTH || MLRAdjustVanesMoved( this.adjust );
               const hand = MLRAdjustHandVanes( this.adjust ) !== null;
               Next( L.sourceId + ": brightness was fitted " + (hand ? "without the vanes you drew" :
                                                                      (vanes ? "with the measured vane shadows" :
                                                                       "at the previous position")) +
                           ". Press Refit amplitudes (step 3, or All Reflections at Once)." );
               break;
            }
      if ( this.refitNote !== undefined && this.refitNote !== "" )
         Next( this.refitNote );
      // M12 (design 7.38): what Apply, Undo Apply or a detection after an
      // Apply did, first
      // D303: why the stars are still there
      const first = [ this.applyNote, this.starsNote, this.loadNote, this.backNote ].filter( t => typeof t === "string" && t.length > 0 );
      const notes = lines.filter( t => t.charAt( 0 ) === "!" && next.indexOf( t ) < 0 ).length;
      const short = first.map( t => t.split( "\n" )[0] ).concat( (n > 0) ? this.m_FoundText( removable ) : lines[0], next );
      if ( notes > 0 )
         short.push( ((notes === 1) ? "A note is" : notes + " notes are") + " under Details." );
      this.statusLabel.setResult( short.join( " " ), first.concat( lines ).join( "\n" ) );
      // the fit readouts of the selected (or first) source's lattice
      const sid = (this.selectedHandle !== null) ? this.selectedHandle.sourceId : ((r.report.length > 0) ? r.report[0].id : null);
      const rep = r.report.find( s => s.id === sid );
      if ( rep !== undefined && rep.lattices.length > 0 )
      {
         const L = rep.lattices[0];
         this.geometryLabel.text = sid + " lattice: K " + L.K.toFixed( 0 ) + " px, s " + L.s.toFixed( 4 ) + ", disc " +
                                   L.discRadius.toFixed( 1 ) + " px, eps " + L.epsilon.toFixed( 2 ) + ", kappa " +
                                   (L.kappa || 0).toFixed( 3 ) + ", edge " + ((L.edgeWidth > 0) ? L.edgeWidth.toFixed( 1 ) : "0") +
                                   " px, z " + L.z.toFixed( 1 ) + (L.accepted ? "" : " (not accepted)");
         const fitted = r.lattices.find( q => q.sourceId === sid );
         if ( fitted !== undefined && this.adjust.distortion !== 0 )
            this.distortionLabel.text = "the outermost order moves " +
                                        MLRAdjustDistortionShift( fitted, this.adjust ).toFixed( 1 ) + " px";
         else
            this.distortionLabel.text = "barrel (-1) <-> pincushion (+1); 0 = as fitted";
      }
   }

   m_UpdateReadout()
   {
      if ( this.model === null )
      {
         // (D452)
         this.zoomLabel.text = (this.preview.model !== null) ? this.preview.zoomText() : "";
         return;
      }
      const p = this.preview.pointer;
      let xy = "";
      if ( p !== null && this.preview.view !== null )
      {
         const q = MLRDisplayViewportToImage( this.preview.view, p.x, p.y );
         xy = "x " + q.x.toFixed( 1 ) + "  y " + q.y.toFixed( 1 ) + "  |  ";
      }
      const sel = (this.selectedHandle !== null && this.selectedHandle.kind === "vane") ?
                  "arrow keys turn the vanes: 1 degree, Shift 10, Ctrl 0.1" : (this.selectedHandle !== null && this.selectedHandle.fixed === true) ?
                  "this reflection is disabled" : (this.selectedHandle !== null) ?
                  "arrow keys move " + this.selectedHandle.sourceId + " " + this.m_HandlePartName( this.selectedHandle ) + ": " +
                  MLR_DIALOG_KEY_STEPS :
                  "click a handle, then arrow keys move it (" + MLR_DIALOG_KEY_STEPS + ")";
      this.zoomLabel.text = this.preview.zoomText();
      this.readoutLabel.text = xy + "zoom " + this.preview.zoomText() + "  |  redraw " + this.lastRender.seconds.toFixed( 2 ) + " s" +
                               "  |  detected in " + this.detectSeconds.toFixed( 0 ) + " s  |  " + sel;
   }

   m_HandlePartName( h )
   {
      return (h.part === "all") ? "(everything)" : ((h.part === "source") ? "(marker only)" : h.part);
   }

   // -------------------------------------------------------------------------
   // Rendering
   // -------------------------------------------------------------------------

   /*
    * Marks the preview stale and starts the timers of design 7.15.
    */
   requestRender( kind )
   {
      this.dirty = true;
      if ( !this.draftTimer.isRunning )
         this.draftTimer.start();
      this.settleTimer.stop();
      this.settleTimer.start();
   }

   /*
    * Renders now: the model takes the current adjust (re-rendering layers
    * only when geometry moved), then the picture in place (draft, D302:
    * MLRPreviewModel.m_Ensure()).
    * Returns { kind, seconds, draft }; logged in this.latency.
    */
   renderNow( draft )
   {
      // M11q (design 7.34, D217): the run log sees every state of the
      // adjust here, also when nothing is rendered; a new one restarts its
      // timer
      if ( this.runLog.seen( this.adjust ) && this.logTimer !== undefined )
      {
         this.logTimer.stop();
         this.logTimer.start();
      }
      // while Hold: automatic is pressed the preview shows the held picture
      if ( this.model === null || this.holdingAutomatic )
      {
         // D452: the image alone follows the stretch
         if ( this.model === null )
            this.preview.regenerate( draft === true );
         return null;
      }
      const T = new ElapsedTime;
      const kind = this.model.setAdjust( this.adjust ) || "display";
      this.preview.regenerate( draft === true );
      const seconds = T.value;
      this.dirty = (draft === true);
      this.lastRender = { kind, seconds, draft: draft === true, tile: 0 };
      this.latency.push( this.lastRender );
      this.m_UpdateStatus();
      this.m_UpdateReadout();
      // M11e: the background floor's read-out, from the map just used
      if ( draft !== true )
         this.m_UpdateFloorReadout();
      // M11f (D131): and the selected reflection's floor, in its info box
      if ( draft !== true && this.reflections !== undefined && this.reflections.isOpen() && this.reflections.selected !== null )
         this.reflections.refreshInfo();
      return this.lastRender;
   }

   // -------------------------------------------------------------------------
   // Controls (design 7.14)
   // -------------------------------------------------------------------------

   setControl( key, value )
   {
      const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
      f[key] = value;
      this.adjust = MLRNewAdjust( f );
      if ( this.controls[key] !== undefined && Math.abs( this.controls[key].value - value ) > 1e-12 )
         this.controls[key].setValue( value );
      if ( key === "vaneAngle" || key === "vaneStrength" || key === "vaneMoveX" || key === "vaneMoveY" || key === "handVanes" )
         this.m_UpdateVaneLine();
      // M11j (D162): a reflection's Vane shadows is greyed at strength 0
      if ( (key === "vaneStrength" || key === "handVanes") && this.reflections !== undefined )
         this.reflections.enableControls( this.reflections.selected !== null && this.model !== null );
      this.requestRender( "adjust" );
   }

   // -------------------------------------------------------------------------
   // M11e: the background floor (design 7.27, D121, D123, D124)
   // -------------------------------------------------------------------------

   /*
    * A rectangle drawn in the preview ([ x0, y0, x1, y1 ), image px): the
    * floor's area. Under 2,304 px inside the image it is refused and the
    * earlier area stays. The first area ticks Use background floor; a new
    * one keeps the tick, the level and Follow as they are. Returns true
    * when the area was taken.
    */
   setFloorArea( rect )
   {
      if ( this.model === null )
         return false;
      const a = MLRFloorClipArea( rect, this.model.W, this.model.H );
      const n = (a !== null) ? (a[2] - a[0])*(a[3] - a[1]) : 0;
      if ( n < MLR_FLOOR_MIN_PIXELS )
      {
         this.statusLabel.text = "The area is too small: drag a larger rectangle.";
         return false;
      }
      const first = this.adjust.floor === undefined;
      this.adjust = MLRAdjustSetFloor( this.adjust, first ? { area: a, on: 1 } : { area: a } );
      this.m_UpdateFloorControls();
      this.requestRender( "floor" );
      return true;
   }

   setFloorOn( on )
   {
      if ( this.adjust.floor === undefined )
         return;
      this.adjust = MLRAdjustSetFloor( this.adjust, { on: (on === true) ? 1 : 0 } );
      this.m_UpdateFloorControls();
      this.requestRender( "floor" );
   }

   setFloorFollow( on )
   {
      if ( this.adjust.floor === undefined )
         return;
      this.adjust = MLRAdjustSetFloor( this.adjust, { follow: (on === true) ? 1 : 0 } );
      this.m_UpdateFloorControls();
      this.requestRender( "floor" );
   }

   setFloorOffset( value )
   {
      const r = MLR_ADJUST_FLOOR_FIELDS.offset;
      const v = Math.max( r[0], Math.min( r[1], Math.round( 100*value )/100 ) );
      if ( this.adjust.floor === undefined )
      {
         this.floorLevel.setValue( r[2] );
         return;
      }
      this.adjust = MLRAdjustSetFloor( this.adjust, { offset: v } );
      if ( Math.abs( this.floorLevel.value - v ) > 1e-12 )
         this.floorLevel.setValue( v );
      this.requestRender( "floor" );
   }

   /*
    * Reset (the group's): forgets the area; the floor key is removed, and
    * (M11f, question 51) every reflection's own floor level with it.
    */
   resetFloor()
   {
      this.adjust = MLRAdjustSetFloor( MLRAdjustWithoutFloor( this.adjust ), null );
      this.preview.armArea( false );
      if ( this.reflections !== undefined && this.model !== null )
         // (D342: also those added, or no longer there)
         this.reflections.fill();
      this.m_UpdateFloorControls();
      this.requestRender( "floor" );
   }

   /*
    * Draw area (question 49): the next plain left-drag in the preview draws
    * the area.
    */
   startDrawArea()
   {
      if ( this.model === null || this.busy )
         return;
      if ( this.markingOn )
      {
         this.statusLabel.text = "Finish marking first.";
         return;
      }
      this.preview.armArea( true );
      this.statusLabel.text = "Drag a rectangle over clean sky in the preview (Escape cancels).";
   }

   /*
    * The group's states: enabled after a detection, the tick boxes and the
    * level greyed until an area exists; the values from the adjust.
    */
   m_UpdateFloorControls()
   {
      if ( this.floorCheck === undefined )
         return;
      const f = this.adjust.floor;
      const has = f !== undefined && f !== null;
      const ready = this.controlsOn === true && this.detected === true && !this.busy && this.model !== null;
      this.floorCheck.checked = has && f.on === 1;
      this.floorCheck.enabled = ready && has;
      this.floorFollowCheck.checked = has ? f.follow === 1 : MLR_ADJUST_FLOOR_FIELDS.follow[2] === 1;
      this.floorFollowCheck.enabled = ready && has;
      const v = has ? f.offset : MLR_ADJUST_FLOOR_FIELDS.offset[2];
      if ( Math.abs( this.floorLevel.value - v ) > 1e-12 )
         this.floorLevel.setValue( v );
      this.floorLevel.enabled = ready && has;
      this.floorDrawButton.enabled = ready;
      this.floorResetButton.enabled = ready && has;
      if ( !has )
         this.floorReadout.text = "Alt-drag a rectangle of clean sky in the preview.";
      // M11f (D131): the reflections' Floor slider is greyed with the floor
      if ( this.reflections !== undefined )
         this.reflections.enableControls( this.reflections.selected !== null && this.model !== null );
   }

   /*
    * The read-out (D121): the floor, the share lifted and the light left in
    * (from the model's map, so after the model took the adjust), and the
    * warnings.
    */
   m_UpdateFloorReadout()
   {
      if ( this.floorReadout === undefined || this.model === null )
         return;
      const f = this.adjust.floor;
      if ( f === undefined || f === null )
      {
         this.floorReadout.text = "Alt-drag a rectangle of clean sky in the preview.";
         return;
      }
      const r = this.model.floorReport();
      const a = f.area;
      const lines = [];
      if ( f.on !== 1 )
         lines.push( "Floor off; area " + (a[2] - a[0]) + " × " + (a[3] - a[1]) + " at " + a[0] + ", " + a[1] + "." );
      if ( r !== null )
      {
         for ( const l of r.lines )
            lines.push( l );
         if ( f.on === 1 )
            for ( const w of r.warnings )
               lines.push( "! " + w.text );
      }
      this.floorReadout.text = lines.join( "\n" );
   }

   /*
    * The preview's owner interface (MLRPreview.js, M11e).
    */
   previewFloorArea()
   {
      const f = this.adjust.floor;
      if ( f === undefined || f === null )
         return null;
      return { x0: f.area[0], y0: f.area[1], x1: f.area[2], y1: f.area[3], on: f.on === 1 };
   }

   previewSetFloorArea( rect )
   {
      return this.setFloorArea( rect );
   }

   previewFloorRefused( text )
   {
      this.statusLabel.text = text;
   }

   // -------------------------------------------------------------------------
   // M11g (design 7.28, D136): areas left out of the search
   // -------------------------------------------------------------------------

   /*
    * The drawn areas (the plan option exclusion): [ [ x0, y0, x1, y1 ] ].
    */
   excludeAreas()
   {
      const e = this.session.options.plan.exclusion;
      return (e !== undefined && e !== null && Array.isArray( e.areas )) ? e.areas.map( a => a.slice() ) : [];
   }

   /*
    * The areas set for the next detection. A change runs nothing: the
    * status line asks for Detect again.
    */
   m_SetExcludeAreas( areas )
   {
      const plan = this.session.options.plan;
      if ( areas.length > 0 )
         plan.exclusion = { areas: areas.map( a => a.slice() ), cells: null };
      else
         delete plan.exclusion;
      this.m_UpdateExcludeRow( this.detected && !this.busy && this.session.result !== null );
      this.statusLabel.text = "Left-out areas changed. Press Detect again.";
      this.preview.update();
   }

   /*
    * The cells of the automatic area of the last detection, as runs, or []
    * (cached per detection): those it used (nebulaRetryAuto), else those it
    * suggests.
    */
   m_ExcludeCellRuns()
   {
      const cells = this.m_ExcludeCells();
      if ( cells === null )
         return [];
      if ( this.excludeRunsFor !== cells )
      {
         this.excludeRunsFor = cells;
         this.excludeRuns = MLRExclusionCellRuns( cells, this.session.view.image.width, this.session.view.image.height );
      }
      return this.excludeRuns;
   }

   /*
    * The automatic area's cells of the last detection ({ size, width,
    * height, data }), or null; suggested: true when only suggested.
    */
   m_ExcludeCells()
   {
      const r = this.session.result;
      const located = (r !== null && r !== undefined) ? r.located : null;
      if ( located === null || located === undefined )
         return null;
      if ( located.exclusion !== undefined && located.exclusion !== null && located.exclusion.cells !== null )
         return located.exclusion.cells;
      const retry = located.retry;
      if ( retry !== undefined && retry !== null && retry.suggested === true && retry.area !== null && retry.area !== undefined )
         return retry.area;
      return null;
   }

   /*
    * [Use suggested area] (the null check's fallback, design 7.28): the
    * suggested cells as rectangles added to the drawn areas (eight in all at
    * most); nothing runs until Detect again.
    */
   useSuggestedArea()
   {
      const r = this.session.result;
      const located = (r !== null && r !== undefined) ? r.located : null;
      const areas = this.excludeAreas();
      const free = MLR_EXCLUSION_MAX_AREAS - areas.length;
      if ( free <= 0 )
      {
         this.statusLabel.text = "Eight areas at most. Clear them first, or remove one with Alt + Shift + click.";
         return false;
      }
      const add = MLRRetrySuggestedAreas( located, this.session.view.image.width, this.session.view.image.height, free );
      if ( add.length === 0 )
         return false;
      this.suggestionTaken = located.retry;
      this.m_SetExcludeAreas( areas.concat( add ) );
      this.statusLabel.text = "The suggested area was added (" + add.length + ((add.length === 1) ? " rectangle" : " rectangles") +
                              "). Press Detect again.";
      return true;
   }

   /*
    * The label and the buttons of the row.
    */
   m_UpdateExcludeRow( ready )
   {
      if ( this.excludeButton === undefined )
         return;
      const areas = this.excludeAreas();
      const W = this.session.view.image.width;
      const H = this.session.view.image.height;
      const parts = [];
      if ( areas.length > 0 )
         parts.push( areas.length + ((areas.length === 1) ? " area, " : " areas, ") +
                     Math.round( 100*MLRExclusionShare( { areas, cells: null }, W, H ) ) + " % of the image" );
      const r = this.session.result;
      const located = (r !== null && r !== undefined) ? r.located : null;
      const cells = this.m_ExcludeCells();
      const used = cells !== null && located.exclusion !== undefined && located.exclusion !== null &&
                   located.exclusion.cells !== null;
      // R35: the suggestion counts only while it is offered
      const suggested = cells !== null && !used && this.m_SuggestedRects().length > 0;
      if ( used || suggested )
         parts.push( "bright nebula " + (suggested ? "suggested, " : "found automatically, ") +
                     Math.round( 100*MLRExclusionShare( { areas: [], cells }, W, H ) ) + " % of the image" );
      this.excludeLabel.text = "Left out of the search: " + ((parts.length > 0) ? parts.join( "; " ) : "nothing");
      this.excludeButton.enabled = ready === true && !this.markingOn;
      this.excludeClearButton.enabled = ready === true && !this.markingOn && areas.length > 0;
      this.excludeSuggestedButton.enabled = ready === true && !this.markingOn && suggested &&
                                            areas.length < MLR_EXCLUSION_MAX_AREAS;
   }

   /*
    * [Leave out area] (question 49): the next plain left-drag in the preview
    * draws an area.
    */
   startLeaveOut()
   {
      if ( this.model === null || this.busy )
         return;
      if ( this.markingOn )
      {
         this.statusLabel.text = "Finish marking first.";
         return;
      }
      this.preview.armExclude( true );
      this.statusLabel.text = "Drag a rectangle over the bright nebula in the preview (Escape cancels).";
   }

   /*
    * [Clear]: every area forgotten.
    */
   clearExcludeAreas()
   {
      // R35: the suggestion is offered again
      this.suggestionTaken = null;
      this.preview.armExclude( false );
      this.m_SetExcludeAreas( [] );
   }

   /*
    * The tick box: the plan option nebulaRetry (absent when on).
    */
   m_NebulaAutoChanged( on )
   {
      const plan = this.session.options.plan;
      if ( on )
         delete plan.nebulaRetry;
      else
         plan.nebulaRetry = false;
      this.statusLabel.text = "Left-out areas changed. Press Detect again.";
   }

   /*
    * The suggested area (the null check's fallback) as the rectangles Use
    * suggested area would add now, or [] when nothing is only suggested
    * (cached per detection and per number of free places).
    */
   m_SuggestedRects()
   {
      const r = this.session.result;
      const located = (r !== null && r !== undefined) ? r.located : null;
      if ( located === null || located === undefined || this.m_ExcludeCells() === null ||
           (located.exclusion !== undefined && located.exclusion !== null && located.exclusion.cells !== null) )
         return [];
      // R35 (2026-12-02): not offered again once taken, nor after a search
      // that ran with areas drawn
      if ( this.suggestionTaken === located.retry ||
           (located.exclusion !== undefined && located.exclusion !== null && Array.isArray( located.exclusion.areas ) &&
            located.exclusion.areas.length > 0) )
         return [];
      const free = MLR_EXCLUSION_MAX_AREAS - this.excludeAreas().length;
      const max = (free > 0) ? free : MLR_EXCLUSION_MAX_AREAS;
      if ( this.suggestedFor !== located.retry || this.suggestedMax !== max )
      {
         this.suggestedFor = located.retry;
         this.suggestedMax = max;
         this.suggestedRects = MLRRetrySuggestedAreas( located, this.session.view.image.width, this.session.view.image.height, max );
      }
      return this.suggestedRects;
   }

   /*
    * The preview's owner interface for the areas (MLRPreview.js, M11g): the
    * drawn areas; the automatic cells as runs where the search used them;
    * the suggested area as the rectangles Use suggested area would add (the
    * owner, 2026-12-02: drawn as rows of cells it read as stray blue rows).
    */
   previewExcludeAreas()
   {
      const areas = this.excludeAreas();
      const suggested = this.m_SuggestedRects();
      const r = this.session.result;
      const located = (r !== null && r !== undefined) ? r.located : null;
      const used = located !== null && located !== undefined && located.exclusion !== undefined && located.exclusion !== null &&
                   located.exclusion.cells !== null;
      const cells = used ? this.m_ExcludeCellRuns() : [];
      if ( areas.length === 0 && cells.length === 0 && suggested.length === 0 )
         return null;
      return { areas, cells, suggested };
   }

   previewAddExcludeArea( rect )
   {
      const areas = this.excludeAreas();
      if ( areas.length >= MLR_EXCLUSION_MAX_AREAS )
      {
         this.statusLabel.text = "Eight areas at most. Clear them first, or remove one with Alt + Shift + click.";
         return false;
      }
      this.m_SetExcludeAreas( areas.concat( [ rect.slice() ] ) );
      return true;
   }

   previewRemoveExcludeArea( x, y )
   {
      const areas = this.excludeAreas();
      // the last drawn first, where they overlap
      for ( let k = areas.length - 1; k >= 0; --k )
      {
         const a = areas[k];
         if ( x >= a[0] && x < a[2] && y >= a[1] && y < a[3] )
         {
            areas.splice( k, 1 );
            this.m_SetExcludeAreas( areas );
            return true;
         }
      }
      return false;
   }

   /*
    * M11g (D140): before the first search of an image whose plan has no
    * focal ratio (no keyword, no profile, nothing remembered), a small
    * window asks for it once. A value from 1 to 50 fills the field, is
    * remembered and goes to the plan; Search without it searches as before.
    * D414: chosen true: asked when a telescope profile is chosen that does not
    * know it either. Another telescope: it may be asked again.
    * options.focalPrompt: a function( view, profile's name, chosen ) standing in
    * for the window (the tests); in automation mode without it nothing is asked.
    */
   m_AskFocalRatio( chosen )
   {
      if ( this.focalAsked === true )
         return;
      this.focalAsked = true;
      const plan = this.session.options.plan;
      if ( plan.focalRatio > 0 || this.options.askFocal === false )
         return;
      const hook = this.options.focalPrompt;
      if ( typeof hook !== "function" && CoreApplication.automationMode )
         return;
      if ( this.m_FocalOf( this.session.options ).N > 0 )
         return;
      const t = this.chosenTrain();
      const name = (t !== null) ? t.name : "";
      const v = (typeof hook === "function") ? hook( this.targetView, name, chosen === true ) :
                                               (new MLRFocalRatioPrompt( name, chosen === true )).ask();
      if ( v >= 1 && v <= 50 )
      {
         plan.focalRatio = v;
         if ( this.options.rememberFocal !== false )
            MLRRememberFocalRatio( this.targetView, v );
         this.focalRemembered = 0;
         this.m_ShowFocal();
      }
   }

   /*
    * M11d (design 7.26, D113): the Rings tick box is enabled when Interior
    * is "fitted pattern" and a lattice has a kept rings table, and shows
    * the control's value.
    */
   m_UpdateRingsCheck()
   {
      if ( this.ringsCheck === undefined )
         return;
      this.ringsCheck.checked = this.adjust.ownRings === 1;
      const has = this.session !== undefined && this.session !== null && this.session.result !== null &&
                  this.session.result !== undefined &&
                  this.session.result.lattices.some( L => L.interior !== undefined && L.interior !== null &&
                                                          L.ownRings !== undefined && L.ownRings !== null &&
                                                          Object.keys( L.ownRings.tables || {} ).length > 0 );
      this.ringsCheck.enabled = has && this.adjust.interior !== 0 && this.detected === true && !this.busy;
   }

   /*
    * M10d (design 7.14): the vane rows are enabled when a removed lattice
    * has vane shadows; the line under them says where the angles came from
    * (with the angle trim) or that none were found. M11j (design 7.30,
    * D158): why none were found, and shadows from the rule for few
    * reflections, in MLRVaneRuleText()'s words; the disabled rows' tooltip
    * gives the same sentence. D286: with vanes drawn by hand the rows act
    * on them, and the line says so.
    */
   m_UpdateVaneLine()
   {
      if ( this.session === undefined || this.session.result === null || this.session.result === undefined )
         return;
      const lattices = this.session.result.lattices;
      const hand = MLRAdjustHandVanes( this.adjust );
      const offer = this.detected === true && lattices.length > 0;
      this.handVanesCheck.checked = hand !== null;
      this.handVanesCheck.enabled = offer;
      this.handVanesEdit.enabled = offer && hand !== null;
      this.keepVanesButton.enabled = offer && this.m_VanesToKeep() !== null;
      if ( hand !== null )
         this.handVanesEdit.text = MLRVaneAnglesText( hand );
      else if ( lattices.length > 0 )
         this.handVanesEdit.text = MLRVaneAnglesText( this.m_HandVanesStart().anglesDeg );
      if ( hand !== null && lattices.length > 0 )
      {
         this.vaneControls.forEach( ( c, k ) =>
         {
            c.enabled = offer;
            c.toolTip = MLRTip( this.vaneTips[k] );
         } );
         const turn = this.adjust.vaneAngle || 0;
         // D299: each stacked donut's own
         const donuts = lattices.map( x => MLRStackVaneLine( x, this.adjust ) ).find( t => t.length > 0 );
         this.m_VaneText( (this.adjust.vaneStrength === 0) ? "Vane shadows ignored (strength 0)." :
                          (donuts !== undefined) ? donuts + " Then press Refit amplitudes." :
                          "Vane shadows drawn by hand at " +
                          hand.map( a => ((((a + turn) % 180) + 180) % 180).toFixed( 1 ) + "°" ).join( " and " ) +
                          this.m_VanesBeside( lattices[0] ) + ". Drag a round grip in the image to turn them onto the dark lines. Then set " +
                          "Vane shadows until no line is left, and press Refit amplitudes." );
         this.vaneLabel.toolTip = "";
         return;
      }
      // D316: found by Fit edges where the detection saw none, or one line of two
      const L = lattices.find( x => x.vanes !== null && x.vanes !== undefined && x.vanes.mode !== "mask" ) ||
                lattices.find( x => MLRStackVaneLine( x, this.adjust ).length > 0 );
      const has = L !== undefined;
      for ( const c of this.vaneControls )
         c.enabled = has;
      if ( !has )
      {
         // the pattern marked by hand first, else the first removed
         const W = lattices.find( x => x.marked === true ) || lattices[0];
         const why = (W !== undefined) ? MLRVaneRuleText( W ) : "";
         // D292: and what the stacking log says of it
         const train = (this.session.plan !== null && this.session.plan !== undefined) ? this.session.plan.train : null;
         const text = ((why.length > 0) ? why : "No support-vane shadows were found on this image.") +
                      // D293, D336: a profile with vanes and no angles has nothing to draw
                      ((W !== undefined && W.epsilon > 0 && train !== null && train.vanes !== false && train.spiderAnglesDeg.length === 0) ?
                          " The telescope profile has no vane angles yet: tick Draw vanes by hand, turn the cross on the image onto the " +
                          "dark lines, then press Keep angles in profile." : "") +
                      MLRStackingVaneText( this.session.options.plan.stacking, W );
         this.m_VaneText( text );
         this.vaneLabel.toolTip = MLRTip( text );
         for ( const c of this.vaneControls )
            c.toolTip = MLRTip( text );
         return;
      }
      this.vaneLabel.toolTip = "";
      this.vaneControls.forEach( ( c, k ) =>
      {
         c.toolTip = MLRTip( this.vaneTips[k] );
      } );
      const trim = this.adjust.vaneAngle || 0;
      const angles = MLRStackVaneAngles( L, this.adjust ).map( a => a.toFixed( 1 ) + "°" );
      const few = L.vaneRule !== undefined && L.vaneRule !== null && L.vaneRule.few !== undefined && L.vaneRule.few.passed === true;
      const donuts = MLRStackVaneLine( L, this.adjust );
      this.m_VaneText( (this.adjust.vaneStrength === 0) ? "Vane shadows ignored (strength 0)." :
                       // D299: each stacked donut's own
                       (donuts.length > 0) ? donuts :
                       // D293: the profile's, with what the stacking log says of why they do not show
                       (L.vanes.assumed === true) ? MLRVaneRuleText( L, trim ) +
                                                    MLRStackingVaneText( this.session.options.plan.stacking, L ) :
                       (few ? MLRVaneRuleText( L, trim ) :
                              "Vane shadows at " + angles.join( " and " ) +
                              ((L.vanes.source === "found") ? " (found in the reflections)" : " (telescope profile)") +
                              this.m_VanesBeside( L ) + MLRVaneLinesText( L )) );
   }

   /*
    * D292: how far from the middle the shadows of lattice L cross, as the
    * controls draw them (MLRVaneShiftText()).
    */
   m_VanesBeside( L )
   {
      const drawn = MLRAdjustLattice( L, this.adjust, L.sourceId );
      return MLRVaneShiftText( drawn.vanes, drawn.discRadius );
   }

   /*
    * The vane line's text with room for all of its lines (a wrapped label
    * inside the panel keeps the height it had, and cuts a longer text).
    */
   m_VaneText( text )
   {
      this.vaneLabel.text = text;
      const width = this.panel.width - this.logicalPixelsToPhysical( 28 );
      this.vaneLabel.setMinHeight( MLRWrappedLines( this.font, text, width )*this.font.lineSpacing + this.logicalPixelsToPhysical( 2 ) );
      if ( this.oneOpen !== undefined && this.folds.vanes.open )
         this.m_PanelLayout( true );
   }

   /*
    * D286: where drawing the vanes by hand starts: the angles used before
    * the box was unticked, else MLRHandVanesStart() with the profile in the
    * Telescope line, else the one the detection used.
    */
   m_HandVanesStart()
   {
      if ( Array.isArray( this.handVanesKept ) )
         return { anglesDeg: this.handVanesKept, from: "kept" };
      const s = this.session;
      // D316: those Fit edges found
      const found = s.result.lattices.map( L => MLRStackAngles( L.vanes, MLRAdjustStack( this.adjust, L, L.sourceId ) ) ).find( a => a !== null );
      if ( found !== undefined )
         return { anglesDeg: found.slice(), from: "fit" };
      const used = (s.plan !== null && s.plan !== undefined && s.plan.train !== null) ? s.plan.train : null;
      return MLRHandVanesStart( s.result.lattices, this.chosenTrain() || used );
   }

   /*
    * D286: Draw vanes by hand ticked (the angles in the box) or unticked
    * (the fit's vanes again, or none).
    */
   handVanesChanged( on )
   {
      if ( this.model === null || this.session.result === null || this.session.result.lattices.length === 0 )
         return;
      this.vanesOn = null;
      if ( on !== true )
      {
         this.handVanesKept = MLRAdjustHandVanes( this.adjust );
         if ( this.preview.selected !== null && this.preview.selected.kind === "vane" )
            this.preview.select( null );
         this.setControl( "handVanes", null );
         return;
      }
      // (its grips are markers)
      this.overlayCheck.checked = true;
      this.preview.overlay = true;
      const typed = MLRVaneAnglesFromText( this.handVanesEdit.text );
      this.setControl( "handVanes", (typed.anglesDeg !== null && typed.anglesDeg.length > 0) ? typed.anglesDeg :
                                                                                               this.m_HandVanesStart().anglesDeg );
   }

   /*
    * D336: Set on image... in the Profiles window: the vanes drawn by hand on
    * the image, for the telescope id, which is chosen for this image too.
    */
   drawVanesOnImage( id )
   {
      if ( !this.vanesCanBeDrawn() )
         return;
      const used = (this.session.plan !== null && this.session.plan !== undefined) ? this.session.plan.train : null;
      const now = this.chosenTrain() || used;
      if ( now === null || now.id !== id )
         this.trainChosen( id );
      this.openFold( "vanes" );
      if ( MLRAdjustHandVanes( this.adjust ) === null )
         this.handVanesChanged( true );
      this.m_PanelScrollTo( this.panelScroll.verticalScrollPosition + this.handVanesCheck.localToGlobal( new Point( 0, 0 ) ).y -
                            this.panelScroll.localToGlobal( new Point( 0, 0 ) ).y - Math.trunc( this.panelScroll.height/3 ) );
      this.statusLabel.text = "Drag a round grip of the cross to turn it until it covers the dark lines in the reflection (with Shift, one " +
                              "line only). Then press Keep angles in profile.";
   }

   /*
    * D336: angles as drawn: with the turn of Vane angle.
    */
   m_DrawnVanes( angles )
   {
      const turn = this.adjust.vaneAngle || 0;
      return MLRProfileVaneAngles( angles.map( a => a + turn ) );
   }

   /*
    * D336: what Keep angles in profile would put into which telescope: { train,
    * anglesDeg } of the vanes drawn by hand or found in this image, or null:
    * no profile, no such vanes, or it has them already.
    */
   m_VanesToKeep()
   {
      const s = this.session;
      const p = (s.result !== null && s.result !== undefined) ? s.result.lattices[0] : undefined;
      if ( p === undefined || this.detected !== true )
         return null;
      const used = (s.plan !== null && s.plan !== undefined && s.plan.train !== null) ? s.plan.train.id : null;
      const chosen = this.chosenTrain();
      const id = (chosen !== null) ? chosen.id : ((s.options.plan.trainId === "none") ? null : used);
      const train = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.find( t => t.id === id );
      if ( train === undefined )
         return null;
      const hand = MLRAdjustHandVanes( this.adjust );
      const v = (hand !== null) ? { anglesDeg: this.m_DrawnVanes( hand ), from: "hand" } : MLRProfileVanesOf( s.result, p.sourceId, this.adjust, train );
      if ( (v.from !== "hand" && v.from !== "found") || v.anglesDeg.length === 0 ||
           (train.vanes !== false && MLRVaneAnglesText( v.anglesDeg ) === MLRVaneAnglesText( train.spiderAnglesDeg )) )
         return null;
      return { train, anglesDeg: v.anglesDeg };
   }

   keepVanes()
   {
      const k = this.m_VanesToKeep();
      if ( k === null || this.busy )
         return;
      try
      {
         const store = MLRProfileStoreLoad( MLR_PROFILE_SETTINGS_PREFIX ).store;
         MLRProfileStoreSave( MLRProfileStorePut( store, MLRTrainWithVanes( k.train, true, k.anglesDeg ), null ), MLR_PROFILE_SETTINGS_PREFIX );
      }
      catch ( x )
      {
         this.statusLabel.text = "The angles were not kept: " + String( x.message || x );
         return;
      }
      this.fillTrains();
      this.m_UpdateVaneLine();
      this.statusLabel.text = "Kept in the profile " + k.train.name + ": vanes at " + k.anglesDeg.map( a => a.toFixed( 1 ) + "\u00B0" ).join( " and " ) +
                              ". The next image from this telescope starts with them.";
   }

   /*
    * D286: the angles typed; what cannot be read is said in the status line,
    * and the box shows the angles in use again.
    */
   handVanesTyped()
   {
      const hand = MLRAdjustHandVanes( this.adjust );
      if ( hand === null )
         return;
      const typed = MLRVaneAnglesFromText( this.handVanesEdit.text );
      if ( typed.anglesDeg === null || typed.anglesDeg.length === 0 )
      {
         this.handVanesEdit.text = MLRVaneAnglesText( hand );
         this.statusLabel.text = (typed.problem.length > 0) ? typed.problem : "Type one or two vane angles in degrees, such as 40, 129.5.";
         return;
      }
      if ( MLRVaneAnglesText( typed.anglesDeg ) !== MLRVaneAnglesText( hand ) )
         this.setControl( "handVanes", typed.anglesDeg );
   }

   /*
    * Every control back to the fit (amounts, sizes, softening, distortion,
    * ghost, positions). The display stretch is left alone (design 7.19).
    */
   resetControls()
   {
      const hadForced = (this.adjust.forced || []).length > 0;
      this.handVanesKept = null;
      // M10e (D57): Reset keeps the marked patterns: they are the fit the
      // controls return to; Remove manual lattice is how they go
      const marked = this.adjust.marked || [];
      // M11a (D73): and the added stars (Remove star is how they go)
      const added = this.adjust.added || [];
      // M11e (question 50): the background floor off at its default level,
      // its area kept (the group's own Reset forgets it)
      const floor = (this.adjust.floor !== undefined) ? { floor: { area: this.adjust.floor.area, on: 0 } } : {};
      // (D369: Ghost correction is no control of the fit: it stays)
      this.adjust = MLRNewAdjust( Object.assign( (marked.length > 0) ? { marked } : {}, (added.length > 0) ? { added } : {}, floor,
                                                 MLRAdjustGhostsLeft( this.adjust ) ? { ghosts: 0 } : {} ) );
      // M11a (D71): Reset returns to the fitted amplitudes: the result from
      // the detection again (the marked fits from the cache)
      if ( this.session.result !== null && this.session.result.refitKey !== undefined )
      {
         this.session.applyMarked( this.adjust );
         this.m_Detected( true );
      }
      if ( this.geometry !== undefined )
         this.geometry.refresh();
      if ( hadForced )
         this.m_ApplyForced();
      if ( this.reflections !== undefined && this.model !== null )
      {
         // D348: the edges the detection fitted are part of the fit
         this.adjust = this.reflections.withAutomatic( this.adjust );
         this.reflections.restoreFound();
         // (D342: also those added, or no longer there)
         this.reflections.fill();
      }
      for ( const key in this.controls )
         this.controls[key].setValue( this.adjust[key] );
      this.m_UpdateVaneLine();
      this.interiorCombo.currentItem = 0;
      this.ringsCheck.checked = false;
      this.m_UpdateRingsCheck();
      this.m_UpdateFloorControls();
      this.preview.confirmNudge();
      this.preview.select( null );
      this.requestRender( "adjust" );
   }

   resetPosition()
   {
      const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
      f.nudges = {};
      this.adjust = MLRNewAdjust( f );
      this.preview.confirmNudge();
      this.preview.update();
      this.requestRender( "adjust" );
   }

   // -------------------------------------------------------------------------
   // Display stretch (design 7.19): display only
   // -------------------------------------------------------------------------

   setStretchSlider( value, fromSlider )
   {
      const v = Math.round( Math.max( 0, Math.min( 100, value ) ) );
      this.preview.display.slider = v;
      this.preview.display.custom = null;
      if ( fromSlider !== true )
         this.stretchSlider.value = v;
      const s = MLRDisplaySetting( v );
      this.stretchValue.text = (s.preset !== "") ? s.preset : String( v );
      this.m_SyncFine();
      this.requestRender( "display" );
   }

   setPreset( name )
   {
      const p = MLR_DISPLAY_PRESETS.find( q => q.name === name );
      if ( p !== undefined )
      {
         // M11q (question 110): how often each preset was chosen, for the
         // run log's end record
         this.m_PresetCounts[name] = (this.m_PresetCounts[name] || 0) + 1;
         this.setStretchSlider( p.slider );
      }
   }

   /*
    * The pattern overlay (M10, owner 2026-11-30): the outlines on or off, and
    * their opacity in % (display only; a repaint, no render).
    */
   setOutlines( on )
   {
      this.outlineCheck.checked = on === true;
      this.preview.setOutlines( on === true );
   }

   setOutlineOpacity( percent )
   {
      const p = Math.round( Math.max( 0, Math.min( 100, percent ) ) );
      if ( this.opacitySlider.value !== p )
         this.opacitySlider.value = p;
      this.opacityLabel.text = p + " %";
      this.preview.setOutlineOpacity( p/100 );
   }

   setLinked( on )
   {
      this.preview.display.linked = on === true;
      if ( this.linkedCheck.checked !== (on === true) )
         this.linkedCheck.checked = on === true;
      this.requestRender( "display" );
   }

   setViewName( name )
   {
      // M11q (question 110): how often each view was chosen
      if ( name !== this.preview.viewName )
         this.m_ViewCounts[name] = (this.m_ViewCounts[name] || 0) + 1;
      this.preview.viewName = name;
      if ( this.viewButtons[name] !== undefined && !this.viewButtons[name].checked )
         this.viewButtons[name].checked = true;
      this.requestRender( "view" );
   }

   /*
    * The Fine fold shows the slider's current values; changing one makes
    * the stretch Custom.
    */
   m_SyncFine()
   {
      if ( this.fineControl === undefined || !this.fineControl.visible || this.preview.display.custom !== null )
         return;
      const s = MLRDisplaySetting( this.preview.display.slider );
      this.m_SyncingFine = true;
      this.fine.c.setValue( (s.low >= 0) ? MLR_DISPLAY_PRESETS[1].c : s.c );
      this.fine.B.setValue( (s.low >= 0) ? MLR_DISPLAY_PRESETS[1].B : s.B );
      this.fine.w.setValue( s.w );
      this.m_SyncingFine = false;
   }

   m_FineChanged()
   {
      if ( this.m_SyncingFine === true )
         return;
      this.setCustomStretch( this.fine.c.value, this.fine.B.value, this.fine.w.value );
   }

   setCustomStretch( c, B, w )
   {
      this.preview.display.custom = { c, B, w };
      this.stretchValue.text = "Custom";
      this.requestRender( "display" );
   }

   // -------------------------------------------------------------------------
   // View aids (design 7.44, D303 to D305): display only
   // -------------------------------------------------------------------------

   /*
    * The view aids' controls: Starless once there is a picture and a tool;
    * the contrast takes the stretch's place, so the stretch's controls are
    * greyed while it is on.
    */
   m_UpdateAids()
   {
      if ( this.contrastCheck === undefined || this.preview === undefined )
         return;
      const ready = this.detected === true && !this.busy && this.model !== null;
      this.starlessCheck.enabled = ready && this.starTools.length > 0;
      this.starToolCombo.enabled = this.starlessCheck.enabled;
      this.nebulaCheck.enabled = ready && this.model.nebula !== null;
      const on = this.preview.display.contrast !== null;
      this.contrastSlider.enabled = on;
      for ( const name in this.presetButtons )
         this.presetButtons[name].enabled = !on;
      this.stretchSlider.enabled = !on;
      this.fineControl.enabled = !on;
   }

   /*
    * D304: the contrast on or off, at the slider's strength.
    */
   setContrast( on )
   {
      if ( this.contrastCheck.checked !== (on === true) )
         this.contrastCheck.checked = on === true;
      this.preview.display.contrast = (on === true) ? this.contrastSlider.value : null;
      this.m_UpdateAids();
      this.requestRender( "display" );
   }

   setContrastStrength( value )
   {
      const v = Math.round( Math.max( 0, Math.min( 100, value ) ) );
      if ( this.contrastSlider.value !== v )
         this.contrastSlider.value = v;
      this.contrastValue.text = String( v );
      if ( this.preview.display.contrast !== null )
      {
         this.preview.display.contrast = v;
         this.requestRender( "display" );
      }
   }

   /*
    * D303: the stars hidden or shown. The tool runs the first time only (and
    * for another tool); what it took out is kept for the image. Returns
    * whether the stars are as asked.
    */
   setStarless( on )
   {
      let hide = on === true && this.model !== null && !this.busy;
      this.m_TakeStars();
      if ( hide )
      {
         const tool = this.starTools[this.starToolCombo.currentItem];
         if ( tool === undefined )
            hide = false;
         else if ( this.stars === null || this.stars.tool !== tool )
            hide = this.m_RemoveStars( tool );
      }
      if ( hide )
         this.m_ShowStars();
      this.preview.display.starless = hide;
      if ( hide || on !== true )
         this.starsNote = "";
      if ( this.starlessCheck.checked !== hide )
         this.starlessCheck.checked = hide;
      this.requestRender( "display" );
      return hide === (on === true);
   }

   /*
    * D307 (design 7.45): the image's channels without its stars, for the fit
    * of the reflections' edges: what Starless took out before, else the
    * chosen star removal tool runs once on a copy. null without a tool or
    * when it did not run (the edges are then fitted with the stars).
    */
   starlessPlanes()
   {
      this.m_TakeStars();
      if ( this.stars !== null && this.stars.key === MLRStarsKey( this.session.channels ) )
         return this.stars.planes;
      const tool = this.starTools[this.starToolCombo.currentItem];
      if ( tool === undefined || !this.m_RemoveStars( tool, true ) )
         return null;
      return this.stars.planes;
   }

   /*
    * D313: the image without its stars as the detection with other filters
    * made it, when there is none here, so that the tool does not run twice.
    */
   m_TakeStars()
   {
      const sky = this.session.sky;
      const own = (sky !== null && sky !== undefined) ? sky.stars : null;
      if ( own !== null && own !== undefined && own.planes !== null &&
           (this.stars === null || this.stars.key !== own.key) &&
           own.stars === this.starTools[this.starToolCombo.currentItem] )
         this.stars = { key: own.key, tool: own.stars, planes: own.planes, seconds: own.seconds };
   }

   /*
    * D315: the nebula worked out from the other filters hidden or shown.
    * Returns whether it is as asked.
    */
   setNebulaHidden( on )
   {
      const hide = on === true && this.model !== null && this.model.nebula !== null;
      this.preview.display.nebula = hide;
      if ( this.nebulaCheck.checked !== hide )
         this.nebulaCheck.checked = hide;
      this.m_NebulaAsFitted();
      this.requestRender( "display" );
      return hide === (on === true);
   }

   /*
    * The model gets the nebula of the last detection; without one the box
    * is let go.
    */
   m_ShowNebula()
   {
      const sky = this.session.sky;
      this.model.setNebula( (sky !== undefined) ? sky : null );
      if ( this.model.nebula === null )
      {
         this.preview.display.nebula = false;
         this.nebulaCheck.checked = false;
      }
   }

   /*
    * D444: while No nebula is shown, the nebula is the one behind the
    * reflections as they are fitted now (MLRSession.nebulaShown()): worked out
    * again, in seconds, when a fit has changed them.
    */
   m_NebulaAsFitted()
   {
      const s = this.session;
      if ( this.model === null || this.model.nebula === null || this.preview.display.nebula !== true || this.busy )
         return;
      const Take = () => s.nebulaShown( this.adjust );
      this.model.setNebula( s.nebulaReady( this.adjust ) ? Take() :
                            this.m_RunBusy( "Working out the nebula", "working", "Working out the nebula behind the reflections", Take, false, "Display only: your image is not changed." ) );
   }

   /*
    * Runs a star removal tool on a hidden copy of the image, with the busy
    * display. True when this.stars holds its result. quiet (D307): for a fit,
    * not for the view: no model file is asked for and no note is left.
    */
   m_RemoveStars( tool, quiet )
   {
      const s = this.session;
      const image = s.view.image;
      const linear = this.model.stats.channels[0].med0 < MLR_DIALOG_LINEAR_BELOW;
      const Run = model => this.m_RunBusy( "Taking the stars out of " + ((quiet === true) ? "a copy" : "the preview"), "removing the stars", tool + " is running on a copy of the image",
                                           () => MLRRemoveStars( s.channels, image.width, image.height, tool, { linear, model } ), false,
                                           "Your image is not changed." );
      this.busy = true;
      this.panel.enabled = false;
      this.m_UpdateAids();
      let r = null;
      try
      {
         r = MLRWithStarModel( tool, quiet !== true, Run );
      }
      finally
      {
         this.busy = false;
         this.panel.enabled = true;
         this.m_UpdateAids();
      }
      if ( !r.ok )
      {
         if ( quiet !== true )
            this.starsNote = "The stars could not be hidden: " + r.reason + ". The Process Console says more.";
         return false;
      }
      this.stars = { key: MLRStarsKey( s.channels ), tool, planes: r.planes, seconds: r.seconds };
      MLROtherFilterKeep( this.stars, image.width, image.height );
      return true;
   }

   /*
    * The model shows the image without the stars taken out of it before, if
    * it is still the same image; of another image they are let go.
    */
   m_ShowStars()
   {
      if ( this.stars !== null && this.stars.key !== MLRStarsKey( this.session.channels ) )
      {
         this.stars = null;
         if ( this.preview.display.starless )
            this.starsNote = "The image has changed: tick Starless again to hide its stars.";
         this.preview.display.starless = false;
         this.starlessCheck.checked = false;
      }
      const planes = (this.stars !== null) ? this.stars.planes : null;
      if ( this.model.starless !== planes )
         this.model.setStarless( planes );
   }

   // -------------------------------------------------------------------------
   // Handles (the preview's owner interface)
   // -------------------------------------------------------------------------

   m_Nudge( sourceId, part )
   {
      return MLRAdjustNudge( this.adjust, sourceId, part );
   }

   previewHandles()
   {
      if ( this.model === null )
         return [];
      const r = this.session.result;
      const out = [];
      r.sources.forEach( ( s, k ) =>
      {
         const colour = MLR_DIALOG_SOURCE_COLOURS[k % MLR_DIALOG_SOURCE_COLOURS.length];
         const all = this.m_Nudge( s.id, "all" );
         const src = this.m_Nudge( s.id, "source" );
         const lat = this.m_Nudge( s.id, "lattice" );
         const gh = this.m_Nudge( s.id, "ghost" );
         out.push( { key: s.id + ":source", kind: "source", sourceId: s.id, part: this.sourcePart,
                     x: s.x + all[0] + src[0], y: s.y + all[1] + src[1], colour, label: s.id,
                     sigma: (s.estimated === true && s.sigma > 0) ? s.sigma : 0 } );
         const L = r.lattices.find( q => q.sourceId === s.id ) || r.allLattices.find( q => q.sourceId === s.id );
         if ( L !== undefined )
         {
            const copies = MLRLatticeCopyCentres( L.patternCentre.x, L.patternCentre.y, L.copies );
            const rings = [];
            out.push( { key: s.id + ":pattern", kind: "pattern", sourceId: s.id, part: "lattice",
                        x: L.patternCentre.x + all[0] + lat[0], y: L.patternCentre.y + all[1] + lat[1],
                        colour: (L.accepted || L.forced) ? 0xff00e5ff : 0xff808080, label: "", rings } );
            if ( copies !== null )
               copies.forEach( ( c, j ) =>
               {
                  if ( j > 0 || Math.hypot( c.cx - L.patternCentre.x, c.cy - L.patternCentre.y ) > 0.5 )
                     out.push( { key: s.id + ":copy" + j, kind: "copy", sourceId: s.id, part: "lattice",
                                 x: c.cx + all[0] + lat[0], y: c.cy + all[1] + lat[1], colour: 0xff00a0b0, label: "",
                                 fixed: true } );
               } );
         }
         const ghosts = MLRAdjustGhosts( s, this.adjust );
         if ( ghosts.length > 0 )
         {
            const rings = [];
            let centre = null;
            for ( const g of ghosts )
            {
               // solid: it is removed; dashed: it stays in the image (D368, D369)
               const on = MLRAdjustGhostSelected( g, this.adjust ) &&
                          !MLRAdjustReflectionOff( this.adjust, s.id, MLRAdjustGhostKey( g ) );
               rings.push( { R: g.R0*(on ? this.adjust.ghostScale : 1), dashed: !on } );
               if ( on && centre === null )
                  centre = g.centre;
            }
            if ( centre === null )
               centre = ghosts[0].centre;
            out.push( { key: s.id + ":ghost", kind: "ghost", sourceId: s.id, part: "ghost",
                        x: centre.x + all[0] + gh[0], y: centre.y + all[1] + gh[1], colour: 0xffff60ff, label: "", rings } );
         }
      } );
      // M10c: the selected reflection, with the Reflections fold open
      const rh = (this.reflections !== undefined) ? this.reflections.handle() : null;
      if ( rh !== null )
         out.push( rh );
      // D336: the grips of the vanes drawn by hand (the last: over the others)
      const grips = this.vaneGrips();
      // M11a (D69): the ladder handles, with the Geometry fold open
      if ( this.geometry !== undefined && this.geometry.isOpen() )
         for ( const h of this.geometry.handles() )
            out.push( h );
      return out.concat( grips );
   }

   /*
    * D336 (design 7.58): while vanes are drawn by hand, the cross on one
    * reflection: a grip at each end of each line, beyond the reflection's
    * edge or, where that is out of view, inside the view's.
    */
   vaneGrips()
   {
      const hand = MLRAdjustHandVanes( this.adjust );
      const row = (hand !== null && this.preview.view !== null) ? this.vaneRow() : null;
      if ( row === null )
         return [];
      const g = this.reflections.geometry( row );
      const v = this.preview.view;
      const edge = 2*MLR_PREVIEW_GRIP_RADIUS/v.scale;
      const x1 = v.ox + this.preview.width/v.scale - edge;
      const y1 = v.oy + this.preview.height/v.scale - edge;
      const out = [];
      this.reflections.vaneStrips( g ).forEach( ( strip, line ) =>
      {
         const mid = (strip.offsets !== null) ? 0.5*(strip.offsets[0] + strip.offsets[1]) : 0;
         const cx = g.x - Math.sin( strip.angle )*mid;
         const cy = g.y + Math.cos( strip.angle )*mid;
         for ( const arm of [ 1, -1 ] )
         {
            const ux = arm*Math.cos( strip.angle );
            const uy = arm*Math.sin( strip.angle );
            let reach = 1.12*strip.to;
            for ( const [ c, u, lo, hi ] of [ [ cx, ux, v.ox + edge, x1 ], [ cy, uy, v.oy + edge, y1 ] ] )
               if ( Math.abs( u ) > 1e-6 )
                  reach = Math.min( reach, ((u > 0) ? hi - c : lo - c)/u );
            reach = Math.max( 2*edge, reach );
            out.push( { key: "vane:" + line + ":" + arm, kind: "vane", sourceId: row.sourceId, part: "vane", line, arm, strip, start: hand,
                        cx: g.x, cy: g.y, x: cx + ux*reach, y: cy + uy*reach, colour: MLR_PREVIEW_OUTLINE_COLOURS[4],
                        label: (arm > 0) ? (((strip.angle*180/Math.PI % 180) + 180) % 180).toFixed( 1 ) + "\u00B0" : "" } );
         }
      } );
      return out;
   }

   /*
    * D336: the reflection that carries the cross: the one clicked, else the
    * one selected, else, of those with their middle in view, the nearest to
    * the star (the brightest); null when no reflection has a hole.
    */
   vaneRow()
   {
      const rows = this.reflections.rows.filter( r => r.kind === "disc" && r.lattice.epsilon > 0 );
      if ( rows.length === 0 )
         return null;
      const clicked = rows.find( r => r.sourceId + "/" + r.key === this.vanesOn );
      if ( clicked !== undefined )
         return clicked;
      if ( this.reflections.isOpen() && rows.indexOf( this.reflections.selected ) >= 0 )
         return this.reflections.selected;
      const v = this.preview.view;
      const Seen = r =>
      {
         const g = this.reflections.geometry( r );
         const x = (g.x - v.ox)*v.scale;
         const y = (g.y - v.oy)*v.scale;
         return x >= 0 && y >= 0 && x < this.preview.width && y < this.preview.height && g.x >= 0 && g.y >= 0 && g.x < this.model.W && g.y < this.model.H;
      };
      const Far = r => r.m*r.m + r.n*r.n;
      const seen = rows.filter( Seen );
      return ((seen.length > 0) ? seen : rows).reduce( ( a, b ) => (Far( b ) < Far( a )) ? b : a );
   }

   /*
    * D336: whether there is a reflection to draw vanes in (one with a hole).
    */
   vanesCanBeDrawn()
   {
      return this.model !== null && this.detected === true && !this.busy && this.session.result !== null &&
             this.session.result.lattices.some( L => L.epsilon > 0 );
   }

   /*
    * D336: the vanes drawn by hand turned with one of their grips: d, how far
    * the grip was dragged (px), or with keys the turn in degrees; alone: only
    * the grip's own line.
    */
   m_TurnVanes( h, d, keys, alone )
   {
      const by = keys ? d[0] + d[1] : MLRAdjustTurnTo( h.strip.angle*180/Math.PI, h.x + d[0] - h.cx, h.y + d[1] - h.cy );
      const angles = MLRAdjustTurnVanes( h.start, h.line, by, alone );
      if ( angles !== null && MLRVaneAnglesText( angles ) !== MLRVaneAnglesText( MLRAdjustHandVanes( this.adjust ) ) )
         this.setControl( "handVanes", angles );
      this.preview.update();
      this.m_UpdatePosition();
   }

   /*
    * The rectangle of the PixInsight preview that Apply writes, in edge
    * coordinates of the main image, or null.
    */
   previewTargetRect()
   {
      const pv = this.session.previewView;
      if ( pv === null || pv === undefined )
         return null;
      const r = pv.window.previewRect( pv );
      return { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 };
   }

   /*
    * keys (M11n, D191): true when the arrow keys ask; with "Arrow keys
    * move: hole" they move the selected reflection's hole.
    */
   previewNudge( h, keys )
   {
      if ( h.kind === "ladder" )
         return this.geometry.nudge( h );
      if ( h.kind === "vane" )
      {
         // (with the keys: how far its line is turned, degrees)
         const hand = MLRAdjustHandVanes( this.adjust );
         // (each run of keys turns the cross from where it stands: a line turned
         // alone before keeps its own angle)
         if ( keys === true && hand !== null && this.preview.keyNudge === null )
            h.start = hand;
         return (keys === true && hand !== null) ? [ Math.round( 10*((((hand[h.line] - h.start[h.line]) % 180) + 270) % 180 - 90) )/10, 0 ] : [ 0, 0 ];
      }
      if ( h.kind === "reflection" )
         return (keys === true && this.reflections.arrowsMoveHole()) ? this.reflections.hole().slice() :
                this.reflections.nudge().slice();
      return this.m_Nudge( h.sourceId, h.part ).slice();
   }

   previewSetNudge( h, d, final, keys, shift )
   {
      if ( h.fixed === true )
         return;
      // M11q (D217): the run log's next change came by the keys or a drag
      this.runLog.via( (keys === true) ? "keys" : "drag" );
      // M11a (D69, D70): a ladder handle edits the pattern's ladder entry
      if ( h.kind === "ladder" )
      {
         this.geometry.setNudge( h, d, final );
         return;
      }
      if ( h.kind === "vane" )
      {
         this.m_TurnVanes( h, d, keys === true, shift === true );
         return;
      }
      if ( h.kind === "reflection" )
      {
         // M11n (D191): its hole, by the arrow keys
         if ( keys === true && this.reflections.arrowsMoveHole() )
         {
            this.reflections.setHole( d );
            this.m_UpdatePosition();
            return;
         }
         // M10c: one reflection moved by its handle or the arrow keys
         const r = h.reflection;
         this.adjust = MLRAdjustSetReflection( this.adjust, r.sourceId, r.key,
                                               { nudge: [ Math.max( -MLR_REFLECTION_NUDGE_MAX, Math.min( MLR_REFLECTION_NUDGE_MAX, d[0] ) ),
                                                          Math.max( -MLR_REFLECTION_NUDGE_MAX, Math.min( MLR_REFLECTION_NUDGE_MAX, d[1] ) ) ] },
                                               "hand" );
         this.preview.update();
         if ( final )
            this.requestRender( "nudge" );
         this.reflections.refreshControls();
         this.reflections.refreshList();
         this.m_UpdatePosition();
         return;
      }
      const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
      if ( f.nudges[h.sourceId] === undefined )
         f.nudges[h.sourceId] = {};
      f.nudges[h.sourceId][h.part] = [ d[0], d[1] ];
      this.adjust = MLRNewAdjust( f );
      this.preview.update();
      if ( final )
         this.requestRender( "nudge" );
      this.m_UpdatePosition();
   }

   /*
    * M10c: a click on the image (no drag, not on a handle) at image point
    * (x, y): with the Reflections fold open it selects the disc there.
    */
   previewClick( x, y )
   {
      // D342: while the free places of the grid are shown, a click on one adds it
      if ( this.previewPlaces() !== null )
      {
         const place = this.reflections.placeAt( x, y );
         if ( place !== null )
         {
            this.reflections.addPlace( place );
            return;
         }
         // D356: or, between them, one of a second colour
         if ( this.reflections.addColour( x, y ) )
            return;
      }
      // D336: the cross of the vanes drawn by hand goes to the reflection clicked
      if ( this.model !== null && MLRAdjustHandVanes( this.adjust ) !== null )
      {
         const row = this.reflections.hit( x, y );
         if ( row !== null && row.kind === "disc" )
         {
            this.vanesOn = row.sourceId + "/" + row.key;
            this.preview.update();
         }
      }
      if ( this.reflections === undefined || !this.reflections.isOpen() || this.model === null )
         return;
      const row = this.reflections.hit( x, y );
      if ( row !== null )
         this.reflections.select( row );
   }

   /*
    * D342 (design 7.60): the free places the preview draws while a reflection
    * is added, or null; Escape in the preview ends it (true when it did).
    */
   previewPlaces()
   {
      return (this.reflections !== undefined && this.reflections.isOpen() && this.model !== null) ? this.reflections.places : null;
   }

   previewEndPlaces()
   {
      if ( this.previewPlaces() === null )
         return false;
      this.reflections.setAdding( false );
      return true;
   }

   /*
    * M10c: the Reflections fold selected a reflection (or none): its handle
    * takes the keys.
    */
   reflectionSelected( row )
   {
      this.preview.select( (row !== null) ? this.reflections.handle() : null );
      this.preview.update();
   }

   /*
    * M10c: a reflection's values changed: the preview again (a nudge waits
    * for the settled render, as source nudges do), the status line.
    */
   reflectionsChanged( kind )
   {
      // D299: the line under the vane controls says what stacked donuts get
      const stacks = JSON.stringify( this.adjust.stacks || null );
      if ( stacks !== this.vaneLineStacks )
      {
         this.vaneLineStacks = stacks;
         this.m_UpdateVaneLine();
      }
      this.m_NebulaAsFitted();
      this.requestRender( kind );
      this.reflections.enableControls( this.reflections.selected !== null );
      this.preview.update();
      this.m_UpdateStatus();
   }

   /*
    * The owner (2026-12-01): while a reflection's value is being changed
    * (a slider dragged, a value typed) the pattern overlay and the selected
    * reflection's marks are hidden, so that the reflection itself can be
    * seen; they return MLR_DIALOG_OVERLAY_DELAY s after the last change.
    */
   reflectionAdjusting()
   {
      if ( !this.preview.overlayHidden )
      {
         this.preview.overlayHidden = true;
         this.preview.update();
      }
      this.overlayTimer.stop();
      this.overlayTimer.start();
   }

   /*
    * The owner (2026-12-01): the Direction slider's reference arrow, shown
    * while the overlay steps aside (it goes with the overlay's return).
    */
   showDirectionArrow( arrow )
   {
      this.preview.referenceArrow = arrow;
      this.preview.update();
   }

   /*
    * The owner (2026-12-01): while Hold: automatic is pressed the preview
    * shows the correction as detected, without any per-reflection value
    * (by hand or by Analyse); the release returns to them. The adjust
    * itself is not changed.
    */
   holdAutomatic( on )
   {
      if ( this.model === null || on === this.holdingAutomatic )
         return;
      this.draftTimer.stop();
      this.settleTimer.stop();
      if ( on )
      {
         const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
         delete f.reflections;
         // D342: and those added
         delete f.places;
         delete f.colours;
         // D297: the stacked reflections are a change made here too; D348: the
         // edges as the detection fitted them are not
         this.model.setAdjust( this.reflections.withAutomatic( MLRNewAdjust( f ) ) );
         this.preview.banner = "Automatic: without the changes made per reflection (release to return)";
         this.holdingAutomatic = true;
      }
      else
      {
         this.holdingAutomatic = false;
         this.model.setAdjust( this.adjust );
         this.preview.banner = null;
      }
      this.preview.regenerate( false );
      this.preview.update();
   }

   // -------------------------------------------------------------------------
   // M10e: marking the pattern by hand (design 7.21)
   // -------------------------------------------------------------------------

   /*
    * The id of the source selected in the Sources table, or null.
    */
   selectedSourceId()
   {
      return this.sourceShown;
   }

   /*
    * The selected source when its pattern was marked by hand, else null.
    */
   m_SelectedMarked()
   {
      const id = this.selectedSourceId();
      if ( id === null || this.session.result === null )
         return null;
      const s = this.session.result.sources.find( q => q.id === id );
      return (s !== undefined && s.marked === true) ? s : null;
   }

   startMarking( sourceId, marks, drawn )
   {
      if ( this.busy || !this.detected || this.markingOn )
         return;
      // M11a (D72): Fit from here starts with the marks of a pattern as drawn
      // (M11r: circles at its disc, drawn { R, epsilon })
      if ( sourceId !== undefined && sourceId !== null )
      {
         if ( this.geometry.open )
            this.geometry.bar.toggleSection();
         this.marking.begin( sourceId, marks, drawn );
         return;
      }
      this.marking.begin( null );
   }

   /*
    * [Edit manual lattice]: the selected source's circles again.
    */
   editMarks()
   {
      const s = this.m_SelectedMarked();
      if ( s !== null && !this.busy && this.detected && !this.markingOn )
         this.marking.begin( s.id );
   }

   /*
    * M11r (design 7.35, D230): the star a click of the manual lattice names
    * (MLRSession.measureStar()); a test may set measureStarHook.
    */
   measureStar( x, y )
   {
      if ( typeof this.measureStarHook === "function" )
         return this.measureStarHook( x, y );
      return this.session.measureStar( x, y );
   }

   /*
    * M11r (design 7.35): after a manual lattice is fitted, the Telescope line
    * shows its optic (and the drawn hole as the obstruction); it is used at
    * the next Detect again. D288: a chosen profile of the same optic stays.
    */
   manualWriteBack( optic, hole )
   {
      const k = MLR_DIALOG_SCOPES.findIndex( t => t.kind === optic );
      if ( k < 0 )
         return;
      const chosen = (this.scopeKind() === "profile") ? this.chosenTrain() : null;
      if ( chosen !== null && (chosen.obstruction > 0) === (optic === "reflector") )
         return;
      const plan = this.session.options.plan;
      this.m_ScopeUpdating = true;
      try
      {
         this.scopeCombo.currentItem = k;
         if ( optic === "reflector" && hole > 0 )
            this.obstructionEdit.setValue( Math.round( 100*Math.min( Math.max( hole, 0.05 ), 0.90 ) ) );
         plan.obstruction = (optic === "refractor") ? 0 : this.obstructionEdit.value/100;
         this.m_ShowObstruction();
      }
      finally
      {
         this.m_ScopeUpdating = false;
      }
   }

   // -------------------------------------------------------------------------
   // M11b (design 7.23): telescope profiles and plots
   // -------------------------------------------------------------------------

   /*
    * The telescope profile chosen: the plan's trainId (or "none"); it takes
    * effect at Detect again, as the Telescope row does. D288: the choice is
    * kept as made, also when the tool had picked the same profile, the
    * profile's own obstruction replaces a typed one, and the line says so
    * when the detection on screen was already made with it. D414: so does its
    * focal ratio, unless keepFocal; one that nothing gives is asked for.
    */
   trainChosen( id, keepFocal )
   {
      const plan = this.session.options.plan;
      plan.trainId = id;
      if ( id !== "none" )
         delete plan.obstruction;
      // M12 (D266): remembered for this telescope, "none" too
      MLRPersistenceTrain( MLRTelescopeSettingsName( this.targetView ), id );
      if ( keepFocal !== true )
         this.m_TakeProfileFocal();
      this.m_ShowScopeKind();
      this.fillTrains();
      this.m_ShowFocal();
      const t = this.chosenTrain();
      if ( keepFocal !== true )
      {
         this.focalAsked = false;
         if ( t !== null )
            this.m_AskFocalRatio( true/*chosen*/ );
      }
      const made = (this.session.plan !== undefined) ? this.session.plan : null;
      const inUse = this.trainEdited !== true && made !== null && t !== null && made.train !== null && made.train.id === id &&
                    made.summary.sources.obstruction === "train:" + id &&
                    Math.abs( ((made.instrument.focalRatio > 0) ? made.instrument.focalRatio : 0) - this.focalEdit.value ) < 0.005;
      this.statusLabel.text = inUse ? "This image was already searched with the profile " + t.name + "." :
                                      "Telescope profile changed: press Detect again to search with it.";
   }

   /*
    * [Save to profile...] (D76): the record of the selected pattern's source
    * shown in a window, written on [Save] only. choice (the tests): the
    * window's answer, { trainId (null: new), name, vanes, anglesDeg }, given
    * instead of asked. D287: the telescope's vanes are saved with it (vanes
    * absent in an answer: as the window offers them).
    */
   saveToProfile( choice )
   {
      const p = this.geometry.current();
      const s = this.session;
      if ( p === null || s.result === null || s.plan === null || this.busy )
         return;
      const made = MLRProfileResultFromFit( s.result, p.sourceId, this.adjust, s.plan );
      if ( made.record === null )
      {
         this.statusLabel.text = "Nothing was saved: " + made.refused + ".";
         return;
      }
      const loaded = MLRProfileStoreLoad( MLR_PROFILE_SETTINGS_PREFIX );
      const merged = MLRProfilesMerge( null, loaded.store );
      const counts = {};
      for ( const t of merged.trains )
      {
         const r = t.results[made.key];
         counts[t.id] = (r !== undefined && r.saved !== undefined && r.saved !== null) ? r.saved.count : 0;
      }
      const plan = s.plan;
      const binning = plan.instrument.binning;
      const filterText = "Filter " + ((plan.metadata.filterName !== null) ? plan.metadata.filterName : "none") + ", binning " +
                         binning + "   (from the image's information)";
      const how = (plan.trainMethod === "focalLength") ? "matched by focal length" :
                  ((plan.trainMethod === "only") ? "the only one" : "chosen");
      // D287: what is known of the vanes, per telescope ("": a new one)
      // D384: an obstruction typed over the chosen profile is kept with it
      const over = (this.scopeKind() === "profile" && s.options.plan.obstruction > 0) ?
                   { trainId: s.options.plan.trainId, obstruction: s.options.plan.obstruction } : null;
      const vanes = { "": MLRProfileVanesOf( s.result, p.sourceId, this.adjust, null ) };
      for ( const t of merged.trains )
         vanes[t.id] = MLRProfileVanesOf( s.result, p.sourceId, this.adjust, t );
      // D464: the image's telescope by its name
      const own = MLRTelescopeOfPlan( plan, merged.trains );
      const w = new MLRSaveProfileDialog( {
         vanes, over,
         trains: merged.trains, matchedId: (plan.train !== null) ? plan.train.id : null, matchedHow: how, key: made.key,
         filterText, lines: MLRProfileRecordLines( made.record ), notes: made.notes, counts,
         suggestedName: (own !== null) ? own.name :
                        ((plan.metadata.focalLengthMm > 0) ? "Telescope " + plan.metadata.focalLengthMm.toFixed( 0 ) + " mm" : "") } );
      let answer = (choice !== undefined && choice !== null) ? choice : null;
      if ( answer === null )
      {
         if ( !w.execute() || w.choice === null )
            return;
         answer = w.choice;
      }
      let train = null;
      let camera = null;
      if ( answer.trainId !== null )
         train = merged.trains.find( t => t.id === answer.trainId );
      else
      {
         const taken = merged.trains.map( t => t.id ).concat( merged.cameras.map( c => c.id ) );
         const L = p.lattice;
         const typed = s.options.plan.obstruction;
         const nt = MLRNewTrainFromPlan( plan, { name: answer.name, taken,
                                                 obstruction: (typeof typed === "number") ? typed : null,
                                                 epsilon: (L.epsilon > 0) ? L.epsilon : 0 } );
         train = nt.train;
         camera = nt.camera;
      }
      try
      {
         const v = (answer.vanes === true || answer.vanes === false) ? { vanes: answer.vanes, anglesDeg: answer.anglesDeg || [] } :
                                                                       vanes[(answer.trainId !== null) ? answer.trainId : ""];
         let saved = MLRTrainWithVanes( MLRTrainSaveResult( train, made.key, made.record, made.measurement ), v.vanes, v.anglesDeg );
         if ( over !== null && answer.trainId === over.trainId )
         {
            saved = MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( saved ) ), { obstruction: over.obstruction } ) );
            // (the profile's own now)
            delete s.options.plan.obstruction;
         }
         train = saved;
         MLRProfileStoreSave( MLRProfileStorePut( loaded.store, saved, camera ), MLR_PROFILE_SETTINGS_PREFIX );
      }
      catch ( x )
      {
         this.statusLabel.text = "Nothing was saved: " + String( x.message || x );
         return;
      }
      this.fillTrains();
      this.m_ShowFocal();
      this.statusLabel.text = "Saved to " + train.name + ", filter " +
                              ((plan.metadata.filterName !== null) ? plan.metadata.filterName : "none") + ", binning " + binning +
                              ((train.vanes !== true) ? "" : ((train.spiderAnglesDeg.length > 0) ?
                                 ", with its vanes at " + train.spiderAnglesDeg.map( a => a.toFixed( 1 ) + "°" ).join( " and " ) :
                                 ", as a telescope with vanes (angles not known yet)")) +
                              ". The next image from this telescope and filter starts its search from these values.";
   }

   /*
    * [Profiles...] (M11b; Edit... until D464): the list of telescopes, on the
    * one shown in the profile line, else on the image's own that has no profile.
    */
   openProfiles()
   {
      if ( this.busy )
         return;
      const w = new MLRProfilesDialog( this );
      const k = this.trainCombo.currentItem;
      if ( k >= 0 && k < this.trainIds.length )
         w.selectTrain( this.trainIds[k] );
      else
         w.selectOffer();
      w.execute();
      this.m_ProfilesClosed( w );
   }

   /*
    * D364 (the owner, 2026-12-27): New...: the Profiles window with a new
    * telescope in it, named by the user and not kept before Save there.
    */
   newProfile()
   {
      if ( this.busy )
         return;
      const w = new MLRProfilesDialog( this );
      if ( !w.create() )
         return;
      w.execute();
      this.m_ProfilesClosed( w );
   }

   /*
    * After the Profiles window: what it changed; a telescope made and saved
    * there and still selected is this image's.
    */
   m_ProfilesClosed( w )
   {
      if ( w.changed )
         this.profilesChanged();
      const made = w.madeSelected();
      if ( made !== null )
         this.trainChosen( made );
      if ( w.onImage !== null )
         this.drawVanesOnImage( w.onImage );
   }

   /*
    * D364: what is known of this image's telescope, for a new profile: { plan
    * (the last detection's, or one made from the image's information),
    * obstruction (typed, or null), fitted (reflections were found: epsilon is
    * measured), epsilon (the fitted hole, or 0), vanes (what is drawn on the
    * image, or null) }.
    */
   profileSeed()
   {
      const s = this.session;
      const plan = this.m_ImagePlan();
      const typed = s.options.plan.obstruction;
      const p = (this.model !== null && this.geometry !== undefined) ? this.geometry.current() : null;
      const vanes = (p !== null) ? MLRProfileVanesOf( s.result, p.sourceId, this.adjust, null ) : null;
      return { plan, obstruction: (typeof typed === "number") ? typed : null, fitted: p !== null, epsilon: (p !== null && p.lattice.epsilon > 0) ? p.lattice.epsilon : 0,
               vanes: (vanes !== null && vanes.vanes === true) ? vanes : null };
   }

   /*
    * D288: the telescopes were changed in the Profiles window: the lines
    * again; a chosen one that was deleted is let go; a change of the one in
    * use counts from Detect again on.
    */
   profilesChanged()
   {
      const plan = this.session.options.plan;
      if ( typeof plan.trainId === "string" && plan.trainId !== "none" && this.chosenTrain() === null )
      {
         delete plan.trainId;
         MLRPersistenceForgetTrain( MLRTelescopeSettingsName( this.targetView ) );
      }
      const used = (this.session.plan !== null && this.session.plan !== undefined) ? this.session.plan.train : null;
      if ( used !== null )
      {
         const now = MLRProfilesForPlan( MLR_PROFILE_SETTINGS_PREFIX ).trains.find( t => t.id === used.id );
         if ( now === undefined || JSON.stringify( now ) !== JSON.stringify( used ) )
         {
            this.trainEdited = true;
            this.statusLabel.text = "Telescope profile changed: press Detect again to search with it.";
         }
      }
      // D414: a new aperture or focal length counts more than a value typed
      if ( this.m_TrainOptics() !== this.m_FocalTrain )
      {
         this.m_TakeProfileFocal();
         this.focalAsked = false;
      }
      this.m_ShowScopeKind();
      this.fillTrains();
      this.m_ShowFocal();
   }

   /*
    * [Plots...] (D79): the two diagrams of the selected pattern.
    */
   openPlots()
   {
      const p = this.geometry.current();
      const r = this.session.result;
      if ( p === null || r === null || r.located === null || r.located === undefined || this.busy )
         return;
      const w = new MLRPlotsDialog( this, this.plotData( p ) );
      w.execute();
   }

   /*
    * The plots window's data for a pattern of the Geometry fold (the
    * controls as they stand now; design question 24).
    */
   plotData( p )
   {
      const r = this.session.result;
      const src = r.sources.find( s => s.id === p.sourceId );
      return MLRPlotWindowData( r.located.maps, r, this.adjust, p.lattice, src, MLRPipelineReferenceChannel( r.sources ) );
   }

   /*
    * M11a: the pattern's geometry changed in the Geometry fold (a typed
    * value, a handle released, Reset geometry): the layers again, the
    * status line, the reflections' rows.
    */
   geometryChanged( final )
   {
      if ( final )
         this.requestRender( "geometry" );
      this.reflections.refreshList();
      this.m_UpdateStatus();
      this.preview.update();
   }

   /*
    * Marking on or off: the folds, Apply and Detect again are disabled while
    * marking, and the marking bar takes the readout's place.
    */
   markingChanged( on )
   {
      this.markingOn = on;
      if ( on )
      {
         for ( const key of [ "reflections", "vanes", "floor", "adjust" ] )
            this.closeFold( key );
         this.preview.select( null );
         this.preview.hasFocus = true;
         // M11e: Draw area gives way to marking (M11g: Leave out area too)
         this.preview.armArea( false );
         this.preview.armExclude( false );
      }
      this.m_EnableControls( !on && this.detected );
      for ( const key in this.oneOpen )
         this.oneOpen[key].bar.enabled = !on;
      this.m_ShowDetectButton();
      if ( on )
         this.readoutLabel.hide();
      else
         this.readoutLabel.show();
      if ( this.previewTip === undefined )
         this.previewTip = this.preview.toolTip;
      this.preview.toolTip = MLRTip( on ? ((this.marking.mode === "star") ? MLR_DIALOG_ADD_STAR_PREVIEW_TIP : MLR_DIALOG_MARKING_PREVIEW_TIP) :
                             this.previewTip );
      this.preview.update();
   }

   /*
    * [Fit] (design 7.21): the entry into MLRAdjust.marked (a new one, or the
    * edited source's) and the result built again from the detection with
    * every mark. Returns true when it ran; a cancelled fit changes nothing.
    */
   fitMarked( entry, sourceId )
   {
      const r = this.session.result;
      let index = -1;
      if ( sourceId !== null )
      {
         const s = r.sources.find( q => q.id === sourceId );
         if ( s !== undefined && s.markedEntry >= 0 )
            index = s.markedEntry;
      }
      const before = this.adjust;
      this.adjust = MLRAdjustSetMarked( this.adjust, index, entry );
      // D369: a ghost drawn by hand is meant to be removed
      if ( Array.isArray( entry.ghost ) && MLRAdjustGhostsLeft( this.adjust ) )
         this.adjust = MLRAdjustSetGhosts( this.adjust, true );
      // M11a (D72): a pattern fitted from here leaves its ladder edit and its
      // lattice nudge behind (they belonged to the earlier fit)
      if ( sourceId !== null )
      {
         const f = JSON.parse( MLRAdjustToJSON( this.adjust ) );
         if ( f.ladder !== undefined )
         {
            delete f.ladder[sourceId];
            delete f.ladder[sourceId + "#2"];
         }
         // D297: and the stack found in the earlier fit
         if ( f.stacks !== undefined )
         {
            delete f.stacks[sourceId];
            delete f.stacks[sourceId + "#2"];
         }
         // D342: and what was added to it
         if ( f.places !== undefined )
         {
            delete f.places[sourceId];
            delete f.places[sourceId + "#2"];
         }
         if ( f.colours !== undefined )
            delete f.colours[sourceId];
         if ( f.nudges[sourceId] !== undefined )
            delete f.nudges[sourceId].lattice;
         this.adjust = MLRNewAdjust( f );
      }
      if ( !this.m_ApplyMarks( true ) )
      {
         this.adjust = before;
         this.statusLabel.text = "The fit was cancelled: nothing changed. Your marks are still on screen.";
         return false;
      }
      this.m_Detected( true );
      // D357: the pattern drawn is the one shown, and its edges are fitted as
      // after a detection
      const s = this.session.result.sources.find( q => q.marked === true && q.markedEntry === ((index >= 0) ? index : this.adjust.marked.length - 1) );
      if ( s !== undefined )
         this.showSource( s.id );
      this.reflections.fitMissing();
      return true;
   }

   /*
    * M11a (D73): the selected source when the user added it, else null.
    */
   m_SelectedAdded()
   {
      const id = this.selectedSourceId();
      if ( id === null || this.session.result === null )
         return null;
      const s = this.session.result.sources.find( q => q.id === id );
      return (s !== undefined && s.added === true) ? s : null;
   }

   /*
    * [Add star] (design 7.23, D73): the preview in its one-click state.
    */
   startAddStar()
   {
      if ( this.busy || !this.detected || this.markingOn )
         return;
      if ( (this.adjust.added || []).length >= MLR_ADDED_MAX && this.m_IdleStar() < 0 )
      {
         this.statusLabel.text = "At most " + MLR_ADDED_MAX + " stars can be added. Remove one first.";
         return;
      }
      if ( this.geometry.open )
         this.geometry.bar.toggleSection();
      this.marking.beginAddStar();
   }

   /*
    * The star clicked (image coordinates) into MLRAdjust.added, and the
    * result built again from the detection. A refusal leaves the adjust as
    * it was, its reason in the status line. Returns true when a star was
    * added (its pattern accepted or not).
    */
   addStar( x, y )
   {
      const full = (this.adjust.added || []).length >= MLR_ADDED_MAX;
      if ( this.busy || (full && this.m_IdleStar() < 0) )
         return false;
      const before = this.adjust;
      // D357: the place of one about which nothing is used
      if ( full )
         this.adjust = MLRAdjustRemoveStar( this.adjust, this.m_IdleStar() );
      const n = (this.adjust.added || []).length;
      this.adjust = MLRAdjustAddStar( this.adjust, x, y );
      const busy = { title: "Fitting the added star", word: "fitting", step: "Looking for the reflections of the star you added",
                     note: "As long as one star of the detection takes: under a minute on a mono image, a few minutes on a " +
                           "colour one." };
      if ( !this.m_ApplyMarks( true, busy ) )
      {
         this.adjust = before;
         this.statusLabel.text = "Cancelled: no star was added.";
         return false;
      }
      const info = (this.addedInfo || []).find( e => e.index === n );
      if ( info !== undefined && info.status === "refused" )
      {
         // the result as it was (the earlier fits come from the cache)
         this.adjust = before;
         this.m_ApplyMarks( false );
         this.m_Detected( true );
         this.statusLabel.text = info.message;
         return false;
      }
      this.m_Detected( true );
      if ( info !== undefined && info.sourceId !== null )
      {
         const h = this.previewHandles().find( q => q.sourceId === info.sourceId && q.kind === "source" );
         if ( h !== undefined )
            this.preview.select( h );
         this.reflections.fitMissing();
      }
      return true;
   }

   /*
    * D357: the entry of adjust.added about whose star nothing is used, nor
    * disabled by hand; -1 without one.
    */
   m_IdleStar()
   {
      const r = this.session.result;
      if ( r === null )
         return -1;
      const own = this.sourceRows.filter( q => q.used || q.kind === "off" );
      return (this.adjust.added || []).findIndex( p => !own.some( q => Math.hypot( q.x - p[0], q.y - p[1] ) <= MLRPipelineStarReach( r ) ) );
   }

   /*
    * [Remove star] (D73): the selected added star out of MLRAdjust.added.
    */
   removeStar()
   {
      const s = this.m_SelectedAdded();
      if ( s === null || this.busy )
         return;
      const before = this.adjust;
      this.adjust = MLRAdjustRemoveStar( this.adjust, s.addedEntry );
      if ( !this.m_ApplyMarks( true ) )
      {
         this.adjust = before;
         return;
      }
      this.m_Detected( true );
   }

   removeMarks()
   {
      const s = this.m_SelectedMarked();
      if ( s === null || this.busy )
         return;
      const before = this.adjust;
      this.adjust = MLRAdjustRemoveMarked( this.adjust, s.markedEntry );
      if ( !this.m_ApplyMarks( true ) )
      {
         this.adjust = before;
         return;
      }
      this.m_Detected( true );
   }

   previewSelectionChanged( h )
   {
      // D357: a click on a source's marker shows its reflections
      if ( h !== null && h.sourceId !== undefined )
         this.showSource( h.sourceId );
      this.selectedHandle = h;
      this.m_UpdatePosition();
      this.m_UpdateReadout();
   }

   previewViewChanged()
   {
      this.m_UpdateReadout();
   }

   m_UpdatePosition()
   {
      const h = this.selectedHandle;
      if ( h === null )
      {
         this.positionLabel.text = "Click a handle in the preview: source (cross), pattern centre (+), ghost centre (x).";
         return;
      }
      // the owner (2026-12-03): fixed steps at any zoom
      const keys = " Arrow keys: " + MLR_DIALOG_KEY_STEPS + ", at any zoom. Escape undoes unconfirmed key moves.";
      if ( h.kind === "reflection" )
      {
         // D368
         if ( h.fixed === true )
         {
            this.positionLabel.text = "Reflection " + h.label + " is disabled: it stays in the image as it is.";
            return;
         }
         const hole = this.reflections.arrowsMoveHole();
         const d = this.previewNudge( h, true );
         this.positionLabel.text = "Reflection " + h.label + ((hole) ? ", its hole moved (" : ", moved (") +
                                   d[0].toFixed( 1 ) + ", " + d[1].toFixed( 1 ) + ") px." + keys;
         return;
      }
      if ( h.kind === "vane" )
      {
         const hand = MLRAdjustHandVanes( this.adjust );
         this.positionLabel.text = (hand === null) ? "" : "Vanes drawn by hand at " + MLRVaneAnglesText( this.m_DrawnVanes( hand ) ) +
                                   " degrees. Drag a round grip to turn them, with Shift one line only. Arrow keys: 1 degree, Shift 10, Ctrl 0.1.";
         return;
      }
      const d = this.m_Nudge( h.sourceId, h.part );
      this.positionLabel.text = h.sourceId + " " + h.kind + " handle, moves " + this.m_HandlePartName( h ) +
                                ": offset (" + d[0].toFixed( 2 ) + ", " + d[1].toFixed( 2 ) + ") px." + keys +
                                ((h.part === "source") ? " Source only: places the marker; nothing that is removed changes." : "");
   }

   // -------------------------------------------------------------------------
   // Refit amplitudes (design 7.14, 7.16)
   // -------------------------------------------------------------------------

   /*
    * The linear solves again at the adjusted geometry (MLRRefitHeld(), shift
    * "none", amplitudes "classes"); the new amplitudes go onto the fitted
    * geometry, which is rendered with the same adjust. Nothing else is
    * refitted. Returns the refit result, or null.
    */
   refitAmplitudes()
   {
      if ( this.model === null || this.busy )
         return null;
      const T = new ElapsedTime;
      const s = this.session;
      const res = s.result;
      this.statusLabel.text = "Refitting the amplitudes ...";
      // M11a (D71): a control, repeated by a rebuild and by an icon
      const a = MLRNewAdjust( Object.assign( JSON.parse( MLRAdjustToJSON( this.adjust ) ), { amplitudes: "refit" } ) );
      let rr = null;
      try
      {
         rr = this.m_RunBusy( "Refitting the amplitudes", "refitting", "Refitting the amplitudes at the adjusted geometry",
                              () => MLRRefitApply( s.measured(), s.view.image.width, s.view.image.height, res, a, s.plan.pipeline ) );
      }
      catch ( x )
      {
         if ( !MLRIsCancel( x ) )
            this.runLog.fault( x, "refitAmplitudes" );
         this.refitNote = "Refit amplitudes failed: " + String( x );
         this.m_UpdateStatus();
         return null;
      }
      if ( rr.status === "refused" )
         this.refitNote = "Refit amplitudes refused: " + rr.flags.join( ", " );
      else
      {
         this.adjust = a;
         this.refitNudges = MLRDialogRefitKey( this.adjust );
         this.geometry.fill();
         this.reflections.fill();
         this.m_ReplaceModel();
         this.refitNote = "Amplitudes refitted at the adjusted geometry (" + rr.status + ", " + T.value.toFixed( 1 ) + " s).";
      }
      this.m_UpdateStatus();
      return rr;
   }

   /*
    * A new model from the session's (refitted) result, keeping the view,
    * the display and the selection.
    */
   m_ReplaceModel()
   {
      const view = this.preview.view;
      const old = this.model;
      const stats = (old !== null) ? old.stats : null;
      this.model = new MLRPreviewModel( MLRPreviewModelSource( this.session ) );
      this.model.keepDisplay( old );
      // D302: the image is the same, so the stretch stays as it was
      if ( stats !== null )
         this.model.stats = stats;
      this.model.setAdjust( this.adjust );
      this.preview.model = this.model;
      if ( view !== null )
         this.preview.view = view;
      this.preview.regenerate( false );
      this.m_FillSources();
   }

   // -------------------------------------------------------------------------
   // Apply
   // -------------------------------------------------------------------------

   /*
    * Writes what the preview shows (design 7.15: the cached fit and this
    * adjust, no refit). mode: "newWindow" or "replace" (one history step;
    * on a preview, the preview only). The display stretch is not read.
    * Returns the session's result, or null.
    */
   apply( mode )
   {
      if ( this.model === null )
         return null;
      const maskMode = MLR_MASK_MODES[Math.max( 0, this.maskCombo.currentItem )];
      // M11q (design 7.34): the hand changes made until now, then the
      // apply record with what was written
      this.runLog.begin( this.adjust );
      // M12 (design 7.38, D261): the icon of this run carries the controls
      // (design 6.4), the Telescope row's values (D57), the stacking log's
      // numbers and the left-out areas. They are set before the write: the
      // history step holds the parameters as they are during it, so that
      // the step dragged out of the History Explorer is a full icon of the
      // run. If the write throws they stay set, which harms nothing.
      MLRSetSessionParameters( this.parameterTexts() );
      // M12 (D267): the target just before the write, for Undo Apply
      const target = (this.session.previewView !== null) ? this.session.previewView : this.session.view;
      const fingerprint = MLRViewFingerprint( target );
      const index = target.historyIndex;
      this.m_LastWrite = null;
      const T = new ElapsedTime;
      let r = null;
      let error = null;
      try
      {
         r = this.m_RunBusy( "Applying the correction", "applying",
                             (mode === "replace") ? "Overwriting " + this.targetView.id : "Writing the new image",
                             () => this.session.writeOutputs( {
            corrected: mode, mask: this.maskCheck.checked ? { mode: maskMode, channels: "reference" } : null,
            extraMasks: [], grid: this.gridCheck.checked, show: true, solution: this.solutionCheck.checked, adjust: JSON.parse( MLRAdjustToJSON( this.adjust ) ),
            analysis: this.reflections.analysis
         } ) );
      }
      catch ( x )
      {
         error = x;
         throw x;
      }
      finally
      {
         this.runLog.finish( () => MLRRunRecordApply( {
            result: r, mode, mask: this.maskCheck.checked ? maskMode : null, grid: this.gridCheck.checked,
            seconds: Math.round( 100*T.value )/100, error } ), this.adjust );
         if ( error !== null )
            this.runLog.told( error );
      }
      this.lastApply = r;
      if ( r !== null && r.ok )
      {
         // D330: each reflection as fitted and as applied, on one line
         this.runLog.fit( () => MLRRunLogFit( this.session, this.adjust, this.reflections.edgesFound ) );
         // the windows this Apply made (not the target, which an in-place
         // write with nothing to remove names too)
         const made = [];
         for ( const id of [ r.windows.corrected, r.windows.mask, r.windows.grid ].concat( Object.values( r.windows.masks || {} ) ) )
            if ( typeof id === "string" && id !== target.id && id !== this.session.view.id && made.indexOf( id ) < 0 )
               made.push( id );
         this.m_LastWrite = { mode, target, fingerprint, index, replaced: r.removal.replaced === true, windows: made,
                              corrected: (r.windows.corrected !== target.id) ? r.windows.corrected : null };
         // M12 (design 7.38, D263): Last/Session at each Apply
         this.m_SaveLast( true );
      }
      return r;
   }

   /*
    * D367: the box of the astrometric solution is there for a new image, of an
    * image that has one; its tooltip says why it is grey.
    */
   m_ShowSolution()
   {
      const own = this.session.view.window.hasAstrometricSolution;
      const solved = MLRSolutionWindow( this.session.view ).hasAstrometricSolution;
      this.solutionCheck.enabled = solved && !this.inPlaceRadio.checked;
      this.solutionCheck.toolTip = MLRTip( !solved ? "This image has no astrometric solution, so there is none to copy." :
                                   !own ? (this.inPlaceRadio.checked ? "An image that is overwritten does not get the solution that was worked out here." :
                                           "This image is not plate solved. A copy was, for the survey pictures: the new image gets that solution, so that " +
                                           "it need not be solved again. " + this.session.view.id + " itself is not changed.") :
                                   (this.inPlaceRadio.checked ? "An image that is overwritten keeps its own astrometric solution." :
                                    "The new image gets the astrometric solution (the plate solution) of " + this.session.view.id +
                                    ", so that it need not be solved again. The correction does not move the stars.") );
   }

   /*
    * M12 (design 7.38, D267): the Apply button. Without Keep open after
    * Apply it closes the dialog after a good Apply, as before. With it the
    * dialog stays and the Apply stands until Undo Apply, a second Apply
    * (which takes the first back silently, so that the image gains one
    * history step per session) or a detection (in place). Returns apply()'s
    * result, or null when nothing was written.
    */
   applyPressed()
   {
      if ( this.model === null || this.busy )
         return null;
      if ( this.m_Applied !== null && !this.m_TakeBack() )
      {
         this.m_UpdateStatus();
         return null;
      }
      const r = this.apply( this.inPlaceRadio.checked ? "replace" : "newWindow" );
      if ( r === null || !r.ok )
      {
         this.m_UpdateApplyState();
         return r;
      }
      if ( !this.keepOpenCheck.checked )
      {
         // M11q: the run log's end record, before the window closes
         this.endRunLog();
         this.m_CloseAfterApply();
         return r;
      }
      const w = this.m_LastWrite;
      this.m_Applied = w;
      this.applyNote = "Applied to " + w.target.id + "." +
                       ((w.corrected !== null && w.corrected !== undefined) ? " The corrected image is " + w.corrected + "." : "");
      this.m_UpdateApplyState();
      this.m_UpdateStatus();
      return r;
   }

   /*
    * The dialog closed after a good Apply (a method of its own, so that the
    * tests can see it called).
    */
   m_CloseAfterApply()
   {
      this.ok();
   }

   /*
    * M12 (design 7.38, D267): [Undo Apply]. Returns true when the image is
    * as it was, false when it could not be put back, null when no Apply
    * stands.
    */
   undoApply()
   {
      if ( this.m_Applied === null || this.busy )
         return null;
      const id = this.m_Applied.target.id;
      const ok = this.m_TakeBack();
      if ( ok )
         this.applyNote = "Apply taken back: " + id + " is as it was before.";
      if ( this.session.result !== null && this.session.result !== undefined )
         this.m_UpdateStatus();
      else
         this.statusLabel.text = this.applyNote;
      return ok;
   }

   /*
    * Takes the standing Apply back: the windows it made closed (by the ids
    * it recorded), an in-place write undone (a main view by its window's
    * undo(), a preview by its own history index), then every 64th row of
    * the target compared with the rows taken before the write. When they
    * differ, or the history moved since the write, nothing more is done to
    * the image and the note says so. Returns true when the image is back.
    */
   m_TakeBack()
   {
      const a = this.m_Applied;
      this.m_Applied = null;
      this.lastApply = null;
      if ( a === null )
         return true;
      let ok = true;
      try
      {
         for ( const id of a.windows )
         {
            const w = ImageWindow.windowById( id );
            if ( !w.isNull )
               w.forceClose();
         }
         if ( a.replaced )
         {
            if ( a.target.historyIndex !== a.index + 1 )
               ok = false;
            else if ( a.target.isPreview )
               a.target.historyIndex = a.target.historyIndex - 1;
            else
               a.target.window.undo();
         }
         ok = ok && MLRFingerprintsEqual( MLRViewFingerprint( a.target ), a.fingerprint );
      }
      catch ( x )
      {
         ok = false;
      }
      if ( !ok )
         this.applyNote = MLR_DIALOG_UNDO_FAILED;
      this.m_UpdateApplyState();
      return ok;
   }

   /*
    * Undo Apply, and the tooltips of Apply and Close, as the Apply standing
    * and Keep open after Apply say.
    */
   m_UpdateApplyState()
   {
      const standing = this.m_Applied !== null;
      this.undoApplyButton.enabled = standing && !this.busy && !this.markingOn && this.model !== null;
      this.applyButton.toolTip = MLRTip( this.keepOpenCheck.checked ? MLR_DIALOG_APPLY_KEEP_TIP : MLR_DIALOG_APPLY_TIP );
      this.closeButton.toolTip = MLRTip( standing ? MLR_DIALOG_CLOSE_APPLIED_TIP : MLR_DIALOG_CLOSE_TIP );
      this.m_UpdateLoadButton();
   }

   /*
    * M12 (design 7.38): this session's parameter texts
    * (MLRSessionParameterTexts()): the adjust, where the sources with
    * per-reflection values are, the Telescope row, the stacking log's
    * numbers and the left-out areas.
    */
   parameterTexts()
   {
      const image = this.session.view.image;
      return MLRSessionParameterTexts( this.adjust, this.session.result, this.session.options.plan, image.width, image.height,
                                       (this.reflections !== undefined) ? this.reflections.undoneKeys() : null );
   }

   // -------------------------------------------------------------------------
   // M11q: the run log (design 7.34)
   // -------------------------------------------------------------------------

   /*
    * Runs call() (a button's work) as one action record of the run log
    * (MLRRunLogWrap()'s spec, self the object whose method it is, args its
    * arguments): the hand changes made until now first, as their own
    * change; then the work; then the action with what it changed in the
    * adjust and, when the result was rebuilt, what is found now. A button
    * inside another's work is part of that one. Nothing of the log throws.
    */
   m_Logged( spec, self, args, call )
   {
      const log = this.runLog;
      if ( log === undefined || log === null || !log.active || this.m_LogDepth > 0 )
         return call();
      let name = null;
      try
      {
         name = (typeof spec.name === "function") ? spec.name( self, args ) : spec.name;
      }
      catch ( x )
      {
         name = null;
      }
      if ( typeof name !== "string" )
         return call();
      log.begin( (spec.after === true) ? null : this.adjust );
      ++this.m_LogDepth;
      const T = new ElapsedTime;
      let result;
      let error = null;
      try
      {
         result = call();
         return result;
      }
      catch ( x )
      {
         error = x;
         throw x;
      }
      finally
      {
         --this.m_LogDepth;
         const seconds = T.value;
         log.finish( changed =>
         {
            let info = (typeof spec.info === "function") ? spec.info( self, args, result ) :
                       ((spec.info !== undefined) ? spec.info : null);
            if ( info === false )
               return null;
            let cancelled = error !== null && MLRIsCancel( error );
            if ( info !== null && typeof info === "object" && info.cancelled === true )
            {
               info = Object.assign( {}, info );
               delete info.cancelled;
               cancelled = true;
            }
            const s = this.session;
            const found = (s.result !== null && s.result !== undefined) ? log.found( s.result, s.plan, false ) : null;
            if ( !changed && found === null && error === null && spec.always !== true )
               return null;
            return MLRRunRecordAction( { name, info, seconds: (seconds >= 0.1) ? Math.round( 100*seconds )/100 : 0, cancelled,
                                         error: cancelled ? null : error, found } );
         }, this.adjust );
         if ( error !== null )
            log.told( error );
      }
   }

   /*
    * The run log's end record (once): what the session ended with, the
    * display, the render times. From the Apply handler after a good Apply,
    * from main() after execute() returns (every way of closing passes
    * there), and from the tests.
    */
   endRunLog()
   {
      if ( this.m_RunLogEnded )
         return;
      this.m_RunLogEnded = true;
      // M12 (design 7.38, D263): the dialog's look, at every close; and
      // Last/Session at a close with no Apply standing when the adjustments
      // differ from the defaults, or when this session wrote it at an Apply
      // since taken back (it then says "not applied", as the end record).
      // D390: each kept apart from the others, and one that fails says so
      const notKept = [];
      const Keep = ( what, fn ) =>
      {
         try
         {
            fn();
         }
         catch ( x )
         {
            // (a path, spaces and all, stays out of the log)
            notKept.push( what + ": " + String( x ).replace( /\S*[\\/][^]*/, "..." ) );
            console.warningln( "<end><cbr>MLR: " + what + " could not be kept for the next session: " + x );
         }
      };
      Keep( "the look of the window", () => MLRPersistenceSaveState( this.dialogState() ) );
      let changed = false;
      Keep( "the adjustments", () =>
      {
         const standing = this.lastApply !== null && this.lastApply !== undefined && this.lastApply.ok === true;
         // (D348: nor from what the detection fitted)
         const own = this.reflections !== undefined && this.adjust.stacks !== undefined && this.model !== null && !this.reflections.m_StacksChanged();
         const inPlace = standing && this.m_LastWrite !== null && this.m_LastWrite.replaced;
         const keys = MLR_ADJUST_KEYS.concat( [ "nudges", "ghostEdges", "forced", "reflections", "marked", "ladder", "amplitudes", "handVanes",
                                                "added", "deleted", "centre", "floor" ],
                                              (own && this.reflections.placesChanged() === 0) ? [] : [ "places" ] );
         const other = !MLRAdjustIsDefault( this.adjust, own ? keys : undefined );
         // (D365: not settings that no detection has taken up: they are there)
         if ( !standing && this.m_PendingSources === null && (this.m_LastSaved || other) )
            this.m_SaveLast( false );
         // D365: a corrected image does not get its adjustments again
         changed = other && this.m_LastSaved && !inPlace;
      } );
      Keep( "the set-up", () => this.lastSetUp.save( changed ) );
      try
      {
         if ( this.logTimer !== undefined )
            this.logTimer.stop();
         const applied = this.lastApply !== null && this.lastApply !== undefined && this.lastApply.ok === true;
         const d = this.preview.display;
         const setting = MLRDisplaySetting( d.slider );
         this.runLog.end( {
            outcome: applied ? "applied" : "closed", during: applied ? null : this.m_ClosedDuring, notKept,
            analysisCurrent: (this.reflections !== undefined && this.reflections.analysis !== null) ?
                             MLRAnalysisCurrent( this.reflections.analysis, this.adjust ) : null,
            display: { view: this.preview.viewName, preset: (d.custom !== null) ? "custom" : setting.preset, stretch: d.slider,
                       linked: d.linked === true, contrast: d.contrast, starless: (d.starless && this.stars !== null) ? this.stars.tool : null,
                       outlines: this.outlineCheck.checked, opacity: this.opacitySlider.value,
                       presets: this.m_PresetCounts, views: this.m_ViewCounts },
            latency: this.latency }, this.adjust );
      }
      catch ( x )
      {
      }
      this.lastSetUp.release();
   }

   /*
    * Run log...: the window with the folder and this session's file.
    */
   showRunLog()
   {
      const w = new MLRRunLogDialog( this );
      w.execute();
      this.runLogButton.text = MLRRunLogButtonText( this.runLog );
   }

   /*
    * D447 (design 7.101): Report a problem..., with the window as it is now.
    * The numbers of the fit go into the log first, as at an Apply.
    */
   showReport()
   {
      this.makeReport().execute();
      this.runLogButton.text = MLRRunLogButtonText( this.runLog );
   }

   makeReport()
   {
      return new MLRReportDialog( { script: TITLE, log: this.runLog, adjust: () => this.adjust, picture: MLRReportWindowPicture( this ),
         state: () => this.reportState(), image: () => this.busy ? null : { view: this.session.view, channels: this.session.channels || null } } );
   }

   /*
    * How everything is set and shown, for the report.
    */
   reportState()
   {
      // (marked, for it is no Apply: tools/read-run-logs.js counts those)
      if ( this.model !== null && !this.busy )
         this.runLog.fit( () => Object.assign( MLRRunLogFit( this.session, this.adjust, this.reflections.edgesFound ), { of: "report" } ) );
      const d = this.preview.display;
      const v = this.preview.view;
      const h = this.preview.selected;
      return {
         detected: this.detected, atStart: this.startCheck.checked, running: this.busy, applied: this.m_Applied !== null, planOptions: this.session.options.plan,
         display: { view: this.preview.viewName, stretch: d.slider, linked: d.linked === true, contrast: d.contrast,
                    starless: (d.starless && this.stars !== null) ? this.stars.tool : null, outlines: this.outlineCheck.checked, zoomedTo: v },
         selected: (h !== null && h !== undefined) ? { source: h.sourceId, kind: h.kind, part: h.part, key: h.key, label: h.label } : null, notes: [ this.starsNote, this.applyNote, this.loadNote, this.backNote, this.refitNote || "" ].filter( t => t.length > 0 ),
         adjust: JSON.parse( MLRAdjustToJSON( this.adjust ) ) };
   }

   m_ShowFault( error )
   {
      this.statusLabel.text = MLR_REPORT_FAULT + "(" + error + ")";
   }

   /*
    * D388 (the owner, 2026-12-28): Help and the documentation icon: the tool's
    * page in PixInsight's documentation, which starts with the quick start.
    * The quick start's own window (D385) where the page is not installed (a
    * copy run from its own folder), and while something runs: PixInsight's
    * documentation window halts the script until it is closed (measured).
    */
   showHelp()
   {
      if ( this.busy || !this.openGuide() )
         this.openQuickStart();
   }

   /*
    * M13 (design 11 (a) 3, D275): the page is installed with the tool from
    * its update repository, into the installation's documentation folder,
    * where PixInsight's documentation browser finds it by the script's id
    * (MLRScriptPageInstalled()). No address is ever opened. Returns whether
    * the page was shown.
    */
   openGuide()
   {
      try
      {
         return this.guideInstalled() && this.browseGuide();
      }
      catch ( x )
      {
         return false;
      }
   }

   guideInstalled()
   {
      return MLRScriptPageInstalled( MLR_GUIDE_PAGE_ID );
   }

   browseGuide()
   {
      return MLRBrowseScriptPage( MLR_GUIDE_PAGE_ID );
   }

   /*
    * D385: the quick start in its own window, made once and opened again at
    * the place where it was left. PixInsight lets no second window work
    * beside a script's window; opened this way it returns at once, so that a
    * search in progress goes on while it is read.
    */
   openQuickStart()
   {
      if ( this.quickStart === null )
         this.quickStart = new MLRQuickStartWindow( MLR_QUICK_START_PAGE, "Quick start" );
      if ( !this.quickStart.visible )
         this.quickStart.open();
      return this.quickStart;
   }

   // -------------------------------------------------------------------------
   // M12: what the tool keeps (design 7.38)
   // -------------------------------------------------------------------------

   /*
    * D263: the dialog's look as Dialog/State keeps it (a full state): the
    * stretch as a preset's name (a slider moved by hand off every preset
    * opens at Auto next time: it is image-specific), the overlay, the
    * Output group, the folds open, Keep open after Apply, the size. A mono
    * image has no linked box: the choice made on a colour image is kept.
    */
   dialogState()
   {
      const d = this.preview.display;
      const preset = (d.custom === null || d.custom === undefined) ? MLRDisplaySetting( d.slider ).preset : "";
      const folds = {};
      for ( const key in this.oneOpen )
         if ( this.oneOpen[key].open )
            folds[key] = true;
      for ( const key of [ "setup", "detect" ] )
         if ( !this.folds[key].open )
            folds[key + "Closed"] = true;
      if ( this.fineCheck.checked )
         folds.fine = true;
      if ( this.statusLabel.open )
         folds.details = true;
      return MLRDialogStateClean( {
         v: MLR_DIALOG_STATE_VERSION,
         stretch: { preset: (preset !== "") ? preset : "Auto", linked: this.isColor ? this.linkedCheck.checked : this.m_State.stretch.linked },
         aids: { contrast: this.contrastCheck.checked, strength: this.contrastSlider.value,
                 starTool: (this.starTools.length > 0) ? this.starTools[this.starToolCombo.currentItem] : this.m_State.aids.starTool },
         overlay: { outlines: this.outlineCheck.checked, opacity: this.opacitySlider.value/100, markers: this.overlayCheck.checked },
         output: { inPlace: this.inPlaceRadio.checked, solution: this.solutionCheck.checked, mask: this.maskCheck.checked,
                   maskMode: MLR_MASK_MODES[this.maskCombo.currentItem], grid: this.gridCheck.checked },
         ghosts: this.ghostsOn,
         detectAtStart: this.startCheck.checked,
         folds,
         keepOpen: (this.keepOpenCheck !== undefined) ? this.keepOpenCheck.checked : this.m_State.keepOpen,
         size: [ this.width, this.height ] } );
   }

   /*
    * D263: a state (MLRDialogStateRead()) shown in the controls, before the
    * first render. The preset is set without counting it as a choice (the
    * run log's presets), and the size cut to the screen (D284).
    */
   m_RestoreState( state )
   {
      this.ghostsOn = state.ghosts;
      this.startCheck.checked = state.detectAtStart;
      const p = MLR_DISPLAY_PRESETS.find( q => q.name === state.stretch.preset );
      if ( p !== undefined )
         this.setStretchSlider( p.slider );
      if ( this.isColor )
         this.setLinked( state.stretch.linked );
      if ( this.starTools.indexOf( state.aids.starTool ) >= 0 )
         this.starToolCombo.currentItem = this.starTools.indexOf( state.aids.starTool );
      this.setContrastStrength( state.aids.strength );
      this.setContrast( state.aids.contrast );
      this.overlayCheck.checked = state.overlay.markers;
      this.preview.overlay = state.overlay.markers;
      this.setOutlines( state.overlay.outlines );
      this.setOutlineOpacity( Math.round( 100*state.overlay.opacity ) );
      this.inPlaceRadio.checked = state.output.inPlace;
      this.newWindowRadio.checked = !state.output.inPlace;
      this.solutionCheck.checked = state.output.solution;
      this.m_ShowSolution();
      this.maskCheck.checked = state.output.mask;
      this.maskCombo.currentItem = Math.max( 0, MLR_MASK_MODES.indexOf( state.output.maskMode ) );
      this.gridCheck.checked = state.output.grid;
      if ( this.keepOpenCheck !== undefined )
         this.keepOpenCheck.checked = state.keepOpen;
      if ( state.folds.fine === true )
      {
         this.fineCheck.checked = true;
         this.fineControl.visible = true;
         this.m_SyncFine();
      }
      this.statusLabel.setOpen( state.folds.details === true );
      for ( const key of [ "setup", "detect" ] )
         if ( state.folds[key + "Closed"] === true )
            this.closeFold( key );
      const open = Object.keys( this.oneOpen ).find( key => state.folds[key] === true );
      if ( open !== undefined )
         this.openFold( open );
      // D284: a size larger than the screen's room is cut to it (the room
      // is measured again when the window is shown: fitScreen())
      if ( state.size !== null )
      {
         const room = this.fitScreen( false );
         this.resize( Math.min( state.size[0], room.width ), Math.min( state.size[1], room.height ) );
         this.m_WantedSize = (state.size[0] > room.width || state.size[1] > room.height) ? state.size.slice() : null;
      }
      this.m_UpdateApplyState();
   }

   /*
    * D263: Last/Session, this session's settings (MLRSessionParameterTexts())
    * with the main view's id, size and channels, never a file path: at each
    * Apply, and at a close as endRunLog() says.
    */
   m_SaveLast( applied )
   {
      try
      {
         const view = this.session.view;
         const image = view.image;
         const t = this.parameterTexts();
         MLRPersistenceSaveLast( {
            v: MLR_LAST_SESSION_VERSION, version: t.version, time: MLRPersistenceTime(), applied: applied === true,
            image: { id: view.id, width: image.width, height: image.height, channels: image.numberOfChannels },
            adjust: t.adjust, sources: t.sources, telescope: t.telescope, stacking: t.stacking, exclude: t.exclude,
            others: t.others, edges: t.edges } );
         this.m_LastSaved = true;
      }
      catch ( x )
      {
      }
   }

   /*
    * The texts of the plan options a detection runs with (the Telescope row,
    * the stacking log's numbers, the left-out areas, the other filters), to
    * tell whether a load changed them.
    */
   m_PlanTexts()
   {
      const plan = this.session.options.plan;
      const image = this.session.view.image;
      return [ MLRTelescopeParameterText( plan ), MLRStackingParameterText( plan ),
               MLRExcludeParameterText( plan, image.width, image.height ), MLROthersParameterText( plan ) ];
   }

   /*
    * D262: what [Load settings...] can offer: { last (the last session, or
    * null), icons (the tool's process icons on the workspace, read only) }.
    */
   m_LoadSources()
   {
      return { last: MLRPersistenceLoadLast(), icons: MLRPersistenceIcons() };
   }

   /*
    * [Load settings...] greyed during a detection or a marking, and when
    * there is nothing to load (its tooltip then says so).
    */
   m_UpdateLoadButton()
   {
      if ( this.loadSettingsButton === undefined )
         return;
      const src = this.m_LoadSources();
      const any = src.last !== null || src.icons.length > 0;
      this.loadSettingsButton.enabled = any && !this.busy && this.markingOn !== true;
      this.loadSettingsButton.toolTip = MLRTip( any ? MLR_DIALOG_LOAD_TIP : MLR_LOAD_NOTHING_TEXT );
      this.defaultsButton.enabled = !this.busy && this.markingOn !== true;
   }

   /*
    * D365 (the owner, 2026-12-27): the last session's set-up, before the first
    * detection of a session (MLRLastSetUp's bringBack()).
    */
   bringBack()
   {
      return this.lastSetUp.bringBack();
   }

   /*
    * D366 (the owner, 2026-12-27): [Reset to defaults], after a question (sure:
    * the tests). Returns { detectAgain }, or null when nothing was done.
    */
   resetToDefaults( sure )
   {
      if ( this.busy || this.markingOn === true || (sure !== true && !this.m_Ask( "Reset to defaults", MLR_DIALOG_DEFAULTS_ASK )) )
         return null;
      const r = this.lastSetUp.reset();
      this.loadNote = "Every option is at its default." + ((r.detectAgain || this.model === null) ? " Press Detect again to search with them." : "");
      if ( this.model !== null )
         this.m_UpdateStatus();
      else
         this.statusLabel.text = this.loadNote;
      return r;
   }

   /*
    * D262: [Load settings...]: the last session or one of the tool's process
    * icons, chosen in a small window (choice, for the tests: { kind: "last" }
    * or { kind: "icon", id }, given instead of asked), then loaded
    * (m_LoadTexts()). Returns m_LoadTexts()'s result, or null when nothing
    * was loaded.
    */
   loadSettings( choice )
   {
      if ( this.busy || this.markingOn === true )
         return null;
      const src = this.m_LoadSources();
      let c = (choice !== undefined) ? choice : null;
      if ( c === null )
      {
         if ( src.last === null && src.icons.length === 0 )
         {
            this.statusLabel.text = MLR_LOAD_NOTHING_TEXT;
            return null;
         }
         c = (new MLRLoadDialog( this, src.last, src.icons )).ask();
         if ( c === null )
            return null;
      }
      if ( c.kind === "last" && src.last !== null )
         return this.m_LoadTexts( src.last, "last", "the last session (" + src.last.image.id + ", " + src.last.time + ")" );
      if ( c.kind === "icon" )
      {
         const icon = src.icons.find( q => q.id === c.id );
         if ( icon !== undefined )
            return this.m_LoadTexts( icon.parameters, "icon", "the icon " + icon.id );
      }
      return null;
   }

   /*
    * Loads the parameter texts t ({ adjust, sources, telescope, stacking,
    * exclude }) of a last session or an icon (kind; what: its words in the
    * status line) as a replay does (design 6.4): the plan options under
    * their rules (m_LoadPlanOptions()); the adjust through
    * MLRAdjustKeepReflections() with the stored sources and the current fit,
    * its notes to the status line; the panels filled and the preview
    * rendered. Nothing is refitted, except where the loaded adjust has other
    * forced, marked, added or deleted patterns, another Refit amplitudes or
    * other Centre reflection boxes: those are applied as a click on them
    * would. With no fit in hand the adjust waits for the next detection,
    * which checks the reflections against its fit. Returns { kind, options
    * (the plan options changed), notes } or null.
    */
   m_LoadTexts( t, kind, what )
   {
      let adjust = null;
      let sources = null;
      try
      {
         adjust = MLRAdjustFromJSON( MLRParamDecode( t.adjust ) );
         sources = (typeof t.sources === "string") ? JSON.parse( MLRParamDecode( t.sources ) ) : null;
      }
      catch ( x )
      {
         this.statusLabel.text = "The settings of " + what + " could not be read: nothing was loaded.";
         return null;
      }
      const planNotes = [];
      const options = this.m_LoadPlanOptions( t, planNotes );
      const now = JSON.stringify( this.m_PlanTexts() );
      const detectAgain = (this.m_DetectedPlan !== null) ? now !== JSON.stringify( this.m_DetectedPlan ) : options.length > 0;
      this.loadNote = "Loaded the settings of " + what + "." + (detectAgain ? " " + MLR_DIALOG_LOAD_DETECT : "") +
                      planNotes.map( n => " " + n.charAt( 0 ).toUpperCase() + n.slice( 1 ) + "." ).join( "" );
      const r = this.session.result;
      if ( this.model === null || r === null || r === undefined )
      {
         this.adjust = adjust;
         this.m_PendingSources = { saved: sources, edges: MLREdgesFromText( t.edges ) };
         this.m_ShowLoaded();
         this.statusLabel.text = this.loadNote + " Press Detect again to use them.";
         return { kind, options, notes: planNotes };
      }
      const old = this.adjust;
      const same = MLRDialogLoadShape( old ) === MLRDialogLoadShape( adjust );
      if ( !same )
      {
         // the patterns the user changed by hand (from the caches)
         this.adjust = adjust;
         this.m_Detected();
      }
      const applied = JSON.stringify( (same ? old : this.adjust).centre || {} );
      // (after the patterns were applied, the adjust as they left it)
      const kept = MLRAdjustKeepReflections( same ? adjust : this.adjust, sources, this.session.result,
                                             this.session.plan.pipeline.factor, this.fitsEdges );
      // D348: this detection's own fitted edges, where they have none
      this.adjust = this.reflections.fillAutomatic( kept.adjust, { adjust, edges: MLREdgesFromText( t.edges ) } );
      this.reflectionNotes = kept.notes;
      this.m_PendingSources = null;
      // the Centre reflection boxes as they are kept
      if ( JSON.stringify( this.adjust.centre || {} ) !== applied )
         this.m_Detected();
      this.m_ShowLoaded();
      this.m_UpdateStatus();
      return { kind, options, notes: planNotes.concat( kept.notes ) };
   }

   /*
    * The loaded plan options (D262, as a replay takes them): the telescope
    * values and profile that the text holds (the others stay as they are);
    * the stacking log's numbers when valid and not of another image than
    * the log read here; the left-out areas on an image of their size. Notes
    * go to notes. Returns the names of the options changed.
    */
   m_LoadPlanOptions( t, notes )
   {
      const plan = this.session.options.plan;
      const image = this.session.view.image;
      const before = this.m_PlanTexts();
      try
      {
         Object.assign( plan, MLRTelescopeFromText( t.telescope ) );
      }
      catch ( x )
      {
         notes.push( "its telescope values could not be read" );
      }
      if ( typeof t.stacking === "string" )
      {
         let s = null;
         try
         {
            s = MLRStackingFromJSON( MLRParamDecode( t.stacking ) );
         }
         catch ( x )
         {
            s = null;
         }
         const current = plan.stacking;
         if ( s === null )
            notes.push( "its stacking log's numbers are not valid: not used" );
         else if ( current !== undefined && current !== null && JSON.stringify( current.key ) !== JSON.stringify( s.key ) )
            notes.push( "its stacking log's numbers are of another image: the log read here is kept" );
         else
            plan.stacking = s;
      }
      if ( typeof t.exclude === "string" )
         try
         {
            const e = MLRExcludeFromText( t.exclude, image.width, image.height );
            if ( e.options.exclusion !== undefined )
               plan.exclusion = e.options.exclusion;
            if ( e.options.nebulaRetry === false )
               plan.nebulaRetry = false;
            if ( e.note.length > 0 )
               notes.push( e.note );
         }
         catch ( x )
         {
            notes.push( "its left-out areas could not be read" );
         }
      // D313: the other filters that are open and of this size
      if ( typeof t.others === "string" )
      {
         const x = MLROthersFromText( t.others );
         const auto = x !== null && x.auto === true;
         const open = MLROtherFilterViews( this.session.view ).filter( q => q.usable ).map( q => q.id );
         const views = (x !== null && !auto) ? x.views.filter( id => open.indexOf( id ) >= 0 ) : [];
         const tool = (x !== null && this.starTools.indexOf( x.tool ) >= 0) ? x.tool : (this.starTools[0] || "");
         if ( auto )
            plan.others = { auto: true, tool };
         else if ( views.length > 0 || x !== null && Array.isArray( x.pictures ) )
            plan.others = Object.assign( { views, tool }, Array.isArray( x.pictures ) ? { pictures: x.pictures } : {} );
         // (D340: a text may hold the survey pictures' switch alone; the box here rules)
         if ( (x === null) ? MLRSurveysFromText( t.others ) === null : !auto && views.length < x.views.length )
            notes.push( "some of its other filters are not open here: left out" );
      }
      const after = this.m_PlanTexts();
      this.m_ShowPlanOptions();
      return [ "telescope", "stacking", "exclude", "others" ].filter( ( k, i ) => before[i] !== after[i] );
   }

   /*
    * The Telescope row, the stacking log's line, the left-out areas and the
    * telescope profile as the plan options now are.
    */
   m_ShowPlanOptions()
   {
      const plan = this.session.options.plan;
      this.m_ScopeUpdating = true;
      try
      {
         this.m_ShowFocal();
         this.m_ShowScopeKind();
         this.nebulaAutoCheck.checked = plan.nebulaRetry !== false;
      }
      finally
      {
         this.m_ScopeUpdating = false;
      }
      this.m_ShowStacking();
      this.m_ShowOthers();
      this.m_UpdateExcludeRow( this.detected && !this.busy && this.session.result !== null );
      this.fillTrains();
   }

   /*
    * The controls and panels from this.adjust after a load (as Reset shows
    * its values), then the preview rendered again.
    */
   m_ShowLoaded()
   {
      for ( const key in this.controls )
         this.controls[key].setValue( this.adjust[key] );
      this.interiorCombo.currentItem = (this.adjust.interior === 1) ? 0 : 1;
      this.m_UpdateRingsCheck();
      this.m_UpdateFloorControls();
      if ( this.model !== null )
      {
         this.m_UpdateVaneLine();
         this.reflections.fill();
         this.geometry.refresh();
      }
      this.preview.confirmNudge();
      this.requestRender( "adjust" );
   }
};

/*
 * M11q (design 7.34, D216, D217): the dialog's buttons whose work the run
 * log writes as action records (the names of design 7.34). A spec without
 * always writes only when the adjust or the result changed; info false
 * means the button did nothing (a guard returned, a refusal).
 */
MLRRunLogWrap( MLRDialog.prototype, {
   // M12 (design 7.38, D267)
   undoApply:                { name: "undoApply", always: true, info: ( d, a, r ) => (r === null) ? false : ( { ok: r === true } ) },
   // (D262: the kind of source, never an icon's name; the adjust's change
   // is the record's own)
   loadSettings:             { name: "loadSettings", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false :
                                                    { source: r.kind, options: r.options, notes: r.notes.length } },
   // D357: which kind of row it was
   toggleSource:             { name: d => (d.sourceRow() === null) ? null : (d.sourceRow().used ? "disableSource" : "enableSource"), always: true,
                               info: ( d, a, r ) => (r === false) ? false :
                                                    { source: d.sourceShown, kind: (d.sourceRow() !== null) ? d.sourceRow().kind : "" } },
   fitMarked:                { name: "marks", always: true,
                               info: ( d, a, r ) => ( { source: a[1], cancelled: r === false,
                                                        marks: (a[0] !== null && a[0] !== undefined && Array.isArray( a[0].marks )) ?
                                                               a[0].marks.length : null } ) },
   removeMarks:              { name: "removeMarks" },
   addStar:                  { name: "addStar", always: true, info: ( d, a, r ) => ( { x: a[0], y: a[1], added: r === true } ) },
   removeStar:               { name: "removeStar" },
   setGhosts:                { name: "ghosts", always: true, info: ( d, a ) => ( { on: a[0] === true } ) },
   setCentre:                { name: "centre", always: true, info: ( d, a ) => ( { source: a[0], on: a[1] === true } ) },
   refitAmplitudes:          { name: "refitAmplitudes", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false : { status: r.status } },
   geometryChanged:          { name: ( d, a ) => (a[0] === true) ? "geometry" : null, after: true },
   resetControls:            { name: "resetControls" },
   resetPosition:            { name: "resetPosition" },
   resetFloor:               { name: "resetFloor" },
   setFloorArea:             { name: "floorArea", info: ( d, a, r ) => (r === true) ? null : false },
   previewAddExcludeArea:    { name: "excludeArea", always: true,
                               info: ( d, a, r ) => (r === true) ? { add: a[0], areas: d.excludeAreas().length } : false },
   previewRemoveExcludeArea: { name: "excludeArea", always: true,
                               info: ( d, a, r ) => (r === true) ? { remove: [ a[0], a[1] ], areas: d.excludeAreas().length } : false },
   clearExcludeAreas:        { name: "excludeClear", always: true },
   useSuggestedArea:         { name: "excludeSuggested", always: true,
                               info: ( d, a, r ) => (r === true) ? { areas: d.excludeAreas() } : false },
   m_NebulaAutoChanged:      { name: "nebulaAuto", always: true, info: ( d, a ) => ( { on: a[0] === true } ) },
   m_ScopeChanged:           { name: d => d.m_ScopeUpdating ? null : "telescope", always: true,
                               info: d => ( { obstruction: (typeof d.session.options.plan.obstruction === "number") ?
                                                           d.session.options.plan.obstruction : "auto" } ) },
   obstructionTyped:         { name: d => d.m_ScopeUpdating ? null : "telescope", always: true,
                               info: ( d, a ) => ( { obstruction: a[0], profile: d.session.options.plan.trainId || "" } ) },
   m_FocalChanged:           { name: d => d.m_ScopeUpdating ? null : "telescope", always: true,
                               info: ( d, a ) => ( { focalRatio: a[0] } ) },
   trainChosen:              { name: "telescope", always: true, info: ( d, a ) => ( { profile: a[0] } ) },
   profilesChanged:          { name: "telescope", always: true, info: { profilesEdited: true } },
   // (D102: the stacking log's numbers only, never its path)
   readWBPPLog:              { name: "stackingLog", always: true,
                               info: ( d, a, r ) => (r !== null && r !== undefined && r.ok) ?
                                                    { op: "read", line: (r.stacking !== null) ? MLRDialogStackingLine( r.stacking ) :
                                                                                                "process log: " + MLRDialogProcessLogLine( r.processLog ) } :
                                                    { op: "read", refused: (r !== null && r !== undefined) ? r.reason : "",
                                                      facts: (r !== null && r !== undefined) ? r.facts : undefined } },
   forgetWBPPLog:            { name: "stackingLog", always: true, info: { op: "forgotten" } },
   // (D313: how many images, never their names)
   chooseOthers:             { name: "otherFilters", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false :
                                                    ((r.auto === true) ? { op: "automatic" } : { op: "chosen", images: r.views.length, pictures: r.pictures }) },
   resetOthers:              { name: "otherFilters", always: true, info: { op: "automatic" } },
   setSurveys:               { name: "surveys", always: true, info: ( d, a ) => ( { on: a[0] === true } ) },
   clearSurveys:             { name: "surveys", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false : { op: "cleared", files: r.files, images: r.images } },
   // (D365, D366: counts only, never a name or a path)
   bringBack:                { name: "lastSetUp", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false : Object.assign( {}, r ) },
   resetToDefaults:          { name: "resetToDefaults", always: true,
                               info: ( d, a, r ) => (r === null || r === undefined) ? false : { detectAgain: r.detectAgain } },
   saveToProfile:            { name: "saveToProfile", always: true,
                               info: d => ( { saved: d.statusLabel.text.indexOf( "Saved to" ) === 0 } ) },
   openPlots:                { name: "plots", always: true,
                               info: d =>
                               {
                                  const p = d.geometry.current();
                                  return (p === null) ? false : { source: p.sourceId };
                               } }
} );

/*
 * What a Refit amplitudes was made for (the nudges and, M10d, the vane trim
 * and width): the stale note is not shown again until one of them moves.
 */
function MLRDialogRefitKey( adjust )
{
   return JSON.stringify( [ adjust.nudges, adjust.vaneAngle, adjust.vaneWidth, adjust.ladder || {}, adjust.handVanes || [],
                            adjust.vaneMoveX, adjust.vaneMoveY ] );
}

/*
 * M12 (D262): what of an adjust a load can apply only by applying the
 * patterns again, as a click on them would (the forced candidates, the
 * marked patterns, the added and deleted stars, Refit amplitudes): equal
 * texts, nothing refitted.
 */
function MLRDialogLoadShape( adjust )
{
   const a = MLRNewAdjust( adjust || {} );
   return JSON.stringify( [ MLRMarkedKey( a ), a.forced, a.amplitudes === "refit" ] );
}

/*
 * D313: the Other filters row's line: the images' names, or how many when
 * they are long, and (D469) how many survey pictures.
 */
function MLRDialogOthersLine( ids, pictures )
{
   const n = (pictures > 0) ? pictures : 0;
   const names = ids.join( ", " );
   const text = (names.length <= ((n > 0) ? 16 : 34)) ? names : ids.length + " image" + ((ids.length > 1) ? "s" : "");
   if ( n === 0 )
      return (ids.length > 0) ? text : "none";
   return ((ids.length > 0) ? text + ", " : "") + n + " survey picture" + ((n > 1) ? "s" : "");
}

/*
 * M11c (D101): the Stacking log row's line, e.g. "179 subs: 59 as the image,
 * 120 turned 180 deg (0.32 : 0.68); plain registration". D477: and how many
 * the log does not say it of.
 */
function MLRDialogStackingLine( s )
{
   const a = s.groups.find( g => g.turn === 0 );
   const b = s.groups.find( g => g.turn === 180 );
   const n0 = (a !== undefined) ? a.count : 0;
   const n1 = (b !== undefined) ? b.count : 0;
   let t = s.subs + " subs" + ((s.unknown > 0) ? " (" + s.unknown + " not known)" : "") + ": " + n0 + " as the image, " + n1 + " turned 180°";
   if ( s.mixed && a !== undefined && b !== undefined && typeof a.share === "number" && typeof b.share === "number" )
      t += " (" + a.share.toFixed( 2 ) + " : " + b.share.toFixed( 2 ) + ")";
   t += "; " + ((s.registration === "distortion") ? "distortion corrected" :
                ((s.registration === "rigid") ? "rigid registration" : "plain registration"));
   if ( s.turned )
      t += "; camera turned " + s.rotationMax.toFixed( 1 ) + "°";
   return t;
}

/*
 * D361: the row's line for WBPP's process log, e.g. "84 exposures, 3 nights;
 * not which were turned".
 */
function MLRDialogProcessLogLine( p )
{
   return p.subs + " exposures" + ((p.nights > 1) ? ", " + p.nights + " nights" : "") + "; not which were turned";
}

function MLRDialogMegabytes( bytes )
{
   return (bytes/1048576).toFixed( (bytes < 10485760) ? 1 : 0 ) + " MB";
}

/*
 * True when any nudge of adjust is not (0, 0).
 */
function MLRDialogHasNudges( adjust )
{
   for ( const id in adjust.nudges )
      for ( const part of MLR_ADJUST_NUDGE_PARTS )
      {
         const d = adjust.nudges[id][part];
         if ( d !== undefined && (d[0] !== 0 || d[1] !== 0) )
            return true;
      }
   return false;
}

/*
 * D386: the line at the top of a step that says when it is needed.
 */
function MLRDialogStepHint( parent, key )
{
   const l = new Label( parent );
   l.text = MLR_DIALOG_STEP_HINTS[key];
   l.textAlignment = TextAlign_Left|TextAlign_VertCenter;
   l.wordWrapping = true;
   return l;
}

/*
 * The telescope row (R17): auto (the image's information, else fitted),
 * refractor (no obstruction), reflector (the obstruction typed); D288:
 * profile (a telescope profile the user chose).
 */
var MLR_DIALOG_SCOPES = [
   { kind: "auto",      text: "Auto" },
   { kind: "refractor", text: "Refractor" },
   { kind: "reflector", text: "Reflector" },
   { kind: "profile",   text: "Profile" }
];

/*
 * D288: the Telescope line's choice that the plan options stand for: a typed
 * obstruction, else a chosen profile, else auto ("none" too: no profile, the
 * rest from the image). over (D384): an obstruction above 0 was typed over
 * the chosen profile's own.
 */
function MLRDialogScopeKind( plan, over )
{
   if ( typeof plan.obstruction === "number" && !(over === true && plan.obstruction > 0) )
      return (plan.obstruction === 0) ? "refractor" : "reflector";
   return (typeof plan.trainId === "string" && plan.trainId !== "none") ? "profile" : "auto";
}

/*
 * The detection steps in words (M10). Each step lists the stage names that
 * belong to it: the session's ("maps", "read") and the pipeline's
 * (MLRRunPipeline(), MLRLocateSources()).
 */
var MLR_DIALOG_STEPS = [
   { stages: [ "", "maps" ],                     text: "Building the overview maps" },
   { stages: [ "read", "solve", "surveys", "sky", "clean" ], text: "Reading the image" },
   { stages: [ "check" ],                        text: "Checking the image" },
   { stages: [ "detect", "spikes" ],             text: "Finding the bright stars" },
   { stages: [ "star", "sizes", "bright", "edge", "blind", "edgeSearch", "retry", "retrySky", "joint" ], text: "Fitting the lattice" },
   { stages: [ "ghost" ],                        text: "Fitting the centre ghost" },
   { stages: [ "estimate" ],                     text: "Placing the sources" },
   { stages: [ "vaneLook", "gridLook" ],         text: "Looking for the shadows of the telescope's vanes" },
   { stages: [ "interior", "ghostProfile", "again" ], text: "Fitting the brightness inside the reflections" }
];

/*
 * "Step k of n: what", from the latest stage { stage, done, total, second
 * (D340: "with" or "without" the survey pictures, in a second look) } (done
 * counts from 0: the item being worked on is done + 1).
 */
function MLRDialogStepText( s )
{
   let index = -1;
   for ( let k = 0; k < MLR_DIALOG_STEPS.length; ++k )
      if ( MLR_DIALOG_STEPS[k].stages.indexOf( s.stage ) >= 0 )
      {
         index = k;
         break;
      }
   if ( index < 0 )
      return "Working: " + s.stage;
   const n = Math.max( 1, s.total );
   const i = Math.min( s.done + 1, n );
   let what = MLR_DIALOG_STEPS[index].text;
   switch ( s.stage )
   {
   case "gridLook":
      // D341 (design 7.60)
      what = "Looking for reflections the fit left out";
      break;
   case "solve":
      // D461 (design 7.104)
      what = "Finding this image's place on the sky (it is not plate solved)";
      break;
   case "surveys":
      // D340 (design 7.57)
      what = "Getting public survey pictures of this field, " + i + " of " + n;
      break;
   case "sky":
      // D313 (design 7.47)
      what = "Working out the nebula from the other filters, image " + i + " of " + n;
      break;
   case "clean":
      // D321 (design 7.51)
      what = "Taking the other filters' own reflections out of the nebula, " + i + " of " + n;
      break;
   case "again":
      // D392 (design 7.84)
      what = "Working out the nebula once more without the reflections, and their light on it";
      break;
   case "spikes":
      what = "Looking for diffraction spikes";
      break;
   case "star":
      what = "Fitting the lattice around bright star " + i + " of " + n;
      break;
   case "sizes":
      // D371 (design 7.77)
      what = "Trying other sizes of the reflections (the focal ratio is not known) around bright star " + i + " of " + n;
      break;
   case "bright":
      // D374 (design 7.80)
      what = "Nothing found yet: looking for bright reflections around bright star " + i + " of " + n;
      break;
   case "edge":
      what = "Measuring the ghost edges, " + i + " of " + n;
      break;
   case "blind":
      what = "Searching for a lattice with no star to anchor it, round " + i + " of up to " + n;
      break;
   case "joint":
      what = "Fitting the sources together, " + i + " of " + n;
      break;
   case "retry":
      // M11g (design 7.28)
      what = "Nothing found yet: looking again with the bright nebula left out or another reflection size";
      break;
   case "edgeSearch":
      // D339 (design 7.59)
      what = "Nothing found yet: searching for the edges of the reflections around bright star " + i + " of " + n;
      break;
   case "retrySky":
      // M11i (design 7.29, D149)
      what = "Nothing found yet: a longer search, with a sky fitted under each reflection, star " + i + " of " + n;
      break;
   }
   // (D340)
   return "Step " + (index + 1) + " of " + MLR_DIALOG_STEPS.length + ": " + what + (s.second ? " (second look, " + s.second + " other pictures)" : "");
}

/*
 * What a heartbeat label means, in words ("" for none; an unknown label as
 * it is).
 */
var MLR_DIALOG_DETAILS = {
   // platform (src/pi)
   maps: "building the maps",
   read: "reading the pixels",
   write: "writing the image",
   mask: "scaling the mask",
   floor: "measuring the background floor",
   sky: "working out the nebula from the other filters",
   // core (the labels of MLRHeartbeat())
   scan: "scanning the lattice spacing",
   centre: "searching for the pattern centre",
   refine: "refining the fit",
   edges: "fitting the disc edges",
   tilt: "fitting the reflector tilt",
   kappa: "testing for barrel or pincushion distortion",
   copies: "testing for lattice copies (pier sides)",
   secondLattice: "testing for a second lattice",
   finish: "finishing the fit",
   second: "second, finer pass",
   halves: "checking the fit on each half of the image",
   ghostEdges: "measuring the ghost edges",
   ghost: "fitting the ghost disc",
   estimate: "estimating the source position",
   interior: "fitting the pattern inside the lattice discs",
   ghostProfile: "fitting the brightness across the centre ghost",
   // M11m (design 7.31, D185)
   centreReflection: "fitting the centre reflection",
   // D297 (design 7.41)
   stack: "fitting several places to every reflection",
   // D431 (design 7.92)
   exposures: "finding where the reflections are in each exposure",
   // D306 (design 7.45)
   edges: "fitting the edges and the light of every reflection",
   // D319 (design 7.50), D321 (7.51)
   ghosts: "fitting the reflections around the star",
   clean: "looking for the other filters' own reflections"
};

function MLRDialogDetailText( label )
{
   if ( typeof label !== "string" || label.length === 0 )
      return "";
   const t = MLR_DIALOG_DETAILS[label];
   return (t !== undefined) ? t : label;
}

#endif   // __MLRDialog_js

// ----------------------------------------------------------------------------
// EOF MLRDialog.js - Released 2027-01-01
