// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRQuickStartPage.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.42
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The quick start as one HTML page (D385), shown by MLRQuickStartWindow. Not
 * written by hand: change docs/quick-start.md, then run
 * node tools/build-quick-start.js (tests/node/quick-start.test.js compares the
 * two).
 */

#ifndef __MLRQuickStartPage_js
#define __MLRQuickStartPage_js

var MLR_QUICK_START_PAGE = [
   // the page: made by tools/build-quick-start.js from docs/quick-start.md
   "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" ",
   "content=\"default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri ",
   "'none'\"><title>Quick start</title><style>body { font: 15px/1.5 'Segoe UI', 'Open Sans', 'Helvetica Neue', Arial, ",
   "sans-serif; color: #202428; background: #fbfbfa; margin: 0 auto; padding: 8px 28px 40px; max-width: 46em; } h1 { ",
   "font-size: 24px; line-height: 1.25; margin: 16px 0 8px; } h2 { font-size: 18px; margin: 28px 0 8px; padding: 5px 10px; ",
   "background: #e4e3da; color: #0a50a8; } p, ul, ol, table { margin: 8px 0; } ul, ol { padding-left: 26px; } li { margin: ",
   "5px 0; } table { border-collapse: collapse; } th, td { border: 1px solid #c9c8c0; padding: 4px 9px; text-align: left; ",
   "vertical-align: top; } th { background: #eeede6; } tr td:first-child { width: 45%; }</style></head><body><h1>Quick ",
   "start: a clean reflection removal, step by step</h1><p>This is the short version. The steps have the same numbers and ",
   "names as the sections on the right side of the tool's window. <b>Help</b>, at the bottom of that window, shows this ",
   "page. Every control is explained in the user guide.</p><h2>For the best results: three things</h2><ol><li><b>The ",
   "masters straight out of WBPP</b> (Weighted Batch Preprocessing), one for each filter. Run the tool on them before ",
   "anything else: they must be linear, with their stars, and without cropping, gradient removal, noise reduction, star ",
   "removal, stretching or another registration. In WBPP, leave the distortion correction of the registration off, because ",
   "it bends the reflections.</li><li><b>WBPP's log of the run that made them.</b> It is in the folder \"logs\" beside the ",
   "folder \"master\"; its name is the date and time of the run. It tells the tool how each exposure was turned, how much it ",
   "counts, and where it is on your disk. Keep the calibrated or registered exposures there until you are done: the tool ",
   "can then see in them where the reflections were.</li><li><b>The masters of all your filters, open in PixInsight,</b> ",
   "from the same WBPP run, so that they are registered to each other. The nebula is the same in all of them, and the ",
   "reflections are not: that is how the tool tells the two apart. Load all you have. It leaves out by itself those that ",
   "cannot help.</li></ol><p>You give the tool the log in step 1; the other masters it uses by itself when they are open. ",
   "It works without them too, but then it can miss reflections, most of all over nebula, and measures them less ",
   "exactly.</p><h2>Before you start</h2><ul><li><b>Also useful, if you have them:</b><ul><li>your image plate solved (the ",
   "ImageSolver script). The tool gets sky survey pictures of the field, which show the nebula without your reflections. An ",
   "image that is not solved is solved by the tool itself, on a copy, when its header says where the telescope ",
   "pointed;</li><li>a star removal tool (StarXTerminator, StarNet2 or MLStarExtraction).</li></ul></li><li><b>With several ",
   "filters, start with the one whose reflections show best.</b> What the tool measures of the telescope there helps the ",
   "next filters.</li><li><b>Select the image and start the script:</b> Script &gt; MLR &gt; MicroLensReflection Removal. ",
   "It starts searching at once. The first time it does not have the log yet: press <b>Cancel detection</b> in step 2 ",
   "(nothing is lost), do step 1, then press <b>Detect again</b>. The next time the log and the other masters come back by ",
   "themselves, as far as they fit the image. To always set up first, untick <b>Detect when the script opens</b> in step 2: ",
   "the script then only shows your image and waits until you press <b>Detect again</b>.</li><li><b>Start from the ",
   "original, not from an image this tool has corrected before.</b> If you select a corrected one, a small window says so ",
   "and offers the original where it finds it: press <b>Use the original</b>.</li></ul><h2>1. Set Up</h2><p>Tell the tool ",
   "what you know. The log and the other filters matter most; it works without any of these, but less well. What you set in ",
   "your last session is already there, as far as it fits this image: the line under the preview says what came back. ",
   "<b>Reset to defaults</b>, at the bottom of the window, starts afresh.</p><ul><li><b>Telescope and Profile:</b> choose ",
   "<b>Profile</b> in the Telescope line and your telescope in the list under it, or leave <b>Auto</b>. When the telescope ",
   "that took the image has no profile yet, the tool says so under the list: press <b>Profiles...</b>, fill in what is ",
   "missing there and press <b>Save</b>. <b>New...</b> makes one for any other telescope. A profile without vane angles is ",
   "fine: the tool looks for the vanes itself.</li><li><b>Check the two numbers beside Telescope,</b> because they set the ",
   "size of the reflections and of their holes:<ul><li><b>%</b> is the diameter of the central obstruction as a share of ",
   "the aperture. Correct it if it is wrong. It is empty for a refractor.</li><li><b>f/</b> is the focal ratio, from the ",
   "image or from the profile. When it is empty and says \"needed\", type it.</li></ul></li><li><b>Read WBPP log...:</b> ",
   "always, when you have it. It matters most when the master covers several nights or both sides of a meridian flip. A ",
   "window tells you when the log is not of this image. The file ProcessLogger.txt is accepted too, but does not say which ",
   "exposures were turned: take the log named by date and time if you have it.</li><li><b>Other filters:</b> nothing to do ",
   "but to have the masters of your other filters open in PixInsight. The tool chooses those that help, and the sky survey ",
   "pictures of the field that help, and says so under the button (\"Automatic: ...\"). They matter most when there is nebula ",
   "in the field. <b>Choose images...</b> shows all of them, with ticks at the chosen ones and, after a detection, how well ",
   "each shows your nebula. Change the ticks if you disagree; <b>Reset</b> gives the choice back to the tool. The next time ",
   "the tool opens your masters by itself.</li><li><b>Use survey pictures automatically:</b> leave it ticked. It needs an ",
   "internet connection. When your image is not plate solved, the tool first lets PixInsight solve a copy of it, which ",
   "takes some seconds; if that fails, the line under the preview says so. The tool asks the CDS, the astronomical data ",
   "centre in Strasbourg, for pictures of your field; the request holds the position and size of the field, nothing about ",
   "you or your image. The pictures are kept on your computer, so each field is downloaded only once. <b>Clear</b> deletes ",
   "them.</li></ul><h2>2. Detect</h2><ol><li><b>Press Detect again</b> after any change in step 1, and wait for the line ",
   "under the preview. While it searches the same button says <b>Cancel detection</b> and stops it. \"Found 21 reflections ",
   "around S1, with their edges fitted. Ready to apply.\" means that the pattern was found. The edges of the reflections are ",
   "fitted by themselves; that takes up to a minute and a half more (a large colour image: about three minutes). ",
   "<b>Details</b> shows everything else the tool has to say.</li><li><b>Look at the list of sources.</b> It shows every ",
   "star that was looked at. A green check under Used means that its reflections are removed, a red X that they are not. ",
   "Usually only S1 has the check; the others are there in case you need them. <b>Enable</b> and <b>Disable</b> change that ",
   "for the selected source. Selecting a source marks its star in the preview with an X, and shows only its reflections in ",
   "step 4.</li><li><b>Only if the reflections were not found:</b> the section <b>If the reflections were not found</b> ",
   "opens by itself. Its lines have the same numbers as these. Try them in order, and stop as soon as the reflections are ",
   "found:<ol><li>Press <b>Details</b>. If it says that the image is not plate solved and that solving a copy failed, solve ",
   "it (Script &gt; Astrometry &gt; ImageSolver) and start the script again.</li><li>Open the masters of the field through ",
   "your other filters, then press <b>Detect again</b>. <b>Choose images...</b> in step 1 shows which of them are ",
   "used.</li><li><b>Use suggested area</b> (bright nebula to leave out), then <b>Detect again</b>. If it is greyed, press ",
   "<b>Leave out area</b> and draw a rectangle over the bright nebula yourself.</li><li><b>Search ",
   "harder.</b></li><li>Select the sources with a red X one by one. Where it says <b>too weak</b> beside the button, the ",
   "preview shows the outlines of a possible pattern. If they lie on reflections you can see, press ",
   "<b>Enable</b>.</li><li><b>Add star,</b> if the reflections lie around a star that is not in the list: click it in the ",
   "preview.</li><li><b>Manual lattice,</b> to draw the reflections yourself.</li></ol></li></ol><p><b>Now make the ",
   "reflections easy to see.</b> Above the picture, tick <b>Starless</b> and <b>Contrast</b>, and choose the <b>After</b> ",
   "view. With other filters in use, tick <b>No nebula</b> too.</p><ul><li>Lighter than the grey background: light is still ",
   "there. Darker: too much was removed.</li><li>Press and hold on the image to see <b>Before</b>. Hold <b>Ctrl</b> and ",
   "press to see what is <b>Removed</b>.</li><li>These boxes change only the display.</li></ul><p><b>Is every reflection ",
   "gone in After?</b> Then steps 3 to 5 are not needed: go to step 6. Otherwise go through them. The first line of each ",
   "says when it is needed.</p><h2>3. Vanes</h2><p>Only if After still shows a dark cross in the reflections. That needs a ",
   "telescope with a secondary mirror on vanes; a refractor has none. The section says where it found the shadows of the ",
   "vanes. If the cross you see is not there:</p><ol><li>Tick <b>Draw vanes by hand</b>. A cross with round grips appears ",
   "on a reflection.</li><li>Drag a grip until the cross covers the dark lines. With <b>Shift</b>, only that line ",
   "turns.</li><li>Press <b>Refit amplitudes</b>, then <b>Keep angles in profile</b>, so that the next image starts with ",
   "them.</li></ol><h2>4. Adjust Individual Reflections</h2><p>The buttons above the list work on all reflections; what is ",
   "under the list belongs to the selected one.</p><ol><li><b>Find stacked reflections: only if you need it.</b> Press it ",
   "when the master covers several nights or both pier sides, or when you see double edges. It works best with the WBPP log ",
   "read in step 1 and the exposures still on your computer: it then reads them and sees where the reflections were in each ",
   "one, which matters most over a bright nebula. Without them it measures the image alone. When it finds them, it fits the ",
   "edges again by itself. If the pattern was found at two positions, the tool measures the image again first; that takes a ",
   "few minutes. Skip it for all other masters. (<b>Fit edges</b> is only needed when you cancelled the fit or undid ",
   "it.)</li><li><b>Press Analyse.</b> It suggests values for single reflections that still need them. Do this after Find ",
   "stacked reflections, because fitting the edges replaces what Analyse had set.</li><li><b>Decide about the reflections ",
   "around the star.</b> They are the last ones in the list, for example \"S1 (0,0) 575 px\" (the number is the radius), and ",
   "have a red X at first: <b>Ghost correction</b> is off, because removing them can do more harm than good. Tick it, press ",
   "and hold on the image to compare Before with After, and leave it ticked only if the image is better with it. To remove ",
   "just one of them, leave the box off, select its row and press <b>Enable</b>.</li><li><p><b>Go through the list,</b> the ",
   "bright ones near the star first, then the faint outer ones. A green check under <b>Used</b> means that the reflection ",
   "is removed, a red X that it stays in the image as it is. When a reflection looks better without any correction, select ",
   "it and press <b>Disable</b>. For the others, click the row, or the reflection in the image, and correct what you see ",
   "(<b>Outer edge</b>, <b>Rim</b>, <b>Hole size</b> and <b>Soft edge</b> are under <b>Edges</b>, below the other ",
   "sliders):</p><table><tr><th>What you see in After</th><th>What to change</th></tr><tr><td>The whole reflection is still ",
   "lighter, or darker</td><td><b>Amount:</b> higher, or lower</td></tr><tr><td>One side is lighter</td><td><b>Slope</b> ",
   "and <b>Direction:</b> the arrow points to the side that gets more removed</td></tr><tr><td>The whole reflection is off ",
   "its place</td><td>Move it with the arrow keys</td></tr><tr><td>A thin arc just outside the edge</td><td><b>Outer ",
   "edge:</b> right if it is bright, left if it is dark</td></tr><tr><td>A thin line on the edge itself</td><td><b>Rim:</b> ",
   "right if it is bright, left if it is dark</td></tr><tr><td>A ring all round the hole</td><td><b>Hole size:</b> right if ",
   "it is dark, left if it is bright</td></tr><tr><td>A bright and a dark line side by side</td><td><b>Soft edge</b> (or ",
   "<b>Blur</b>): right</td></tr><tr><td>Thin lines from the spider vanes</td><td><b>Vane shadows:</b> right if they are ",
   "dark, left if they are bright</td></tr><tr><td>Smooth light without any edge</td><td>Nothing. It is probably sky or ",
   "nebula</td></tr></table><p>Double-clicking a slider resets it. <b>Reset</b> puts one reflection back as it was ",
   "measured.</p></li><li><b>A reflection is in the image but not in the list?</b> Press <b>Add reflection</b>, click the ",
   "dashed ring that it lies in, and press <b>Done</b>. If it lies between the dashed rings, click its middle: it belongs ",
   "to a second colour that the filter reflects. The tool measures its brightness. If you add several, press <b>Undo ",
   "fit</b> and then <b>Fit edges</b> once more, so that they are measured with the others.</li></ol><h2>5. Background ",
   "Floor</h2><p>Only if faint dark rings are left everywhere. Hold <b>Alt</b> and drag a rectangle:</p><ul><li>Choose ",
   "empty, even sky, at least 50 \u00d7 50 pixels.</li><li>Keep it off reflections, stars, nebula and the glow of the bright ",
   "star.</li><li>Leave <b>Follow the background</b> on.</li><li>If the reflections start to come back, move <b>Floor ",
   "level</b> to the left.</li><li>If there is no empty sky in the image, skip this step.</li></ul><h2>6. ",
   "Output</h2><ol><li><b>Look once more at the real image.</b> Untick Starless, No nebula and Contrast. In <b>Removed</b> ",
   "you should see only reflections, with no shapes of the nebula in them.</li><li><b>Save the pattern for next time ",
   "(optional).</b> <b>Save...</b> under Profile (step 1) keeps it with the telescope's vanes, so that the next image from ",
   "this telescope, camera and filter starts from it.</li><li><b>Choose Create a new image and press Apply,</b> both at the ",
   "bottom of the window. Leave <b>Copy astrometric solution</b> ticked: the new image then need not be plate solved again. ",
   "Then start again with the next filter, and go on with your usual processing.</li></ol><h2>7. After combining the ",
   "colours: MLR FixStarGlow</h2><p>If the bright star's glow is uneven in colour once red, green and blue are combined, ",
   "run <b>Script &gt; MLR &gt; MLR FixStarGlow</b> on the colour image while it is still linear. Keep the three corrected ",
   "images open: the script reads from them where the star is. <b>Help</b> in its window shows all its ",
   "steps.</p><ol><li><b>Check that the right star is marked.</b> The script finds it by itself. If not, press <b>Add ",
   "star</b> and click it.</li><li><b>Compare Before and After.</b> The glow should be white or grey, with no coloured ",
   "parts.</li><li><b>Look at the edge.</b> If you can see where the correction ends, move <b>Soft edge</b> to the right. ",
   "Make <b>Reach</b> larger if colour is left near or outside the circle. If green is left in the glow, move <b>Keep ",
   "nebula</b> to the left.</li><li><b>Press Apply.</b> You get a new image.</li></ol><h2>Good to know</h2><ul><li><b>Show ",
   "others what the correction did.</b> With the original and the corrected image open, run <b>Script &gt; MLR &gt; MLR ",
   "Compare</b>: it makes an animated picture of them for a web page or a forum. <b>Help</b> in its window shows the ",
   "steps.</li><li><b>The two sections under Seldom needed</b> (All Reflections at Once, Geometry) are for the cases that ",
   "the steps do not solve. The detection has already measured what they show.</li><li><b>Not every ring or shadow is a ",
   "reflection.</b> If the same shape lies at the same place in your other filters, or in a sky survey picture of the ",
   "field, it is part of the sky and should stay.</li><li><b>Be careful with the Shape sliders.</b> They can take away ",
   "nebula that lies under a reflection.</li><li><b>When something is wrong, report it.</b> Press <b>Report a ",
   "problem...</b> at the bottom of the window before you close it, write what went wrong, and press <b>Make the ",
   "report</b>. It puts one file on your desktop and shows you where to attach it. Nothing is sent by ",
   "itself.</li><li><b>Your own values stay.</b> Analyse and the edge fit do not overwrite what you set by hand. When you ",
   "start the tool again on the same image, they are there again.</li></ul></body></html>"
   // the end of the page
].join( "" );

#endif   // __MLRQuickStartPage_js

// ----------------------------------------------------------------------------
// EOF MLRQuickStartPage.js - Released 2026-12-31
// ----------------------------------------------------------------------------
