// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlowHelpPage.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * What Help shows in MLR FixStarGlow's window where its page is not installed
 * (D408): the page's first chapters as one HTML text, for MLRQuickStartWindow.
 * Not written by hand: change docs/fixstarglow.md, then run
 * node tools/build-quick-start.js (tests/node/quick-start.test.js compares the
 * two).
 */

#ifndef __MLRGlowHelpPage_js
#define __MLRGlowHelpPage_js

var MLR_GLOW_HELP_PAGE = [
   // the page: made by tools/build-quick-start.js from docs/fixstarglow.md
   "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" ",
   "content=\"default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri ",
   "'none'\"><title>MLR FixStarGlow</title><style>body { font: 15px/1.5 'Segoe UI', 'Open Sans', 'Helvetica Neue', Arial, ",
   "sans-serif; color: #202428; background: #fbfbfa; margin: 0 auto; padding: 8px 28px 40px; max-width: 46em; } h1 { ",
   "font-size: 24px; line-height: 1.25; margin: 16px 0 8px; } h2 { font-size: 18px; margin: 28px 0 8px; padding: 5px 10px; ",
   "background: #e4e3da; color: #0a50a8; } p, ul, ol, table { margin: 8px 0; } ul, ol { padding-left: 26px; } li { margin: ",
   "5px 0; } table { border-collapse: collapse; } th, td { border: 1px solid #c9c8c0; padding: 4px 9px; text-align: left; ",
   "vertical-align: top; } th { background: #eeede6; } tr td:first-child { width: 45%; } h3 { font-size: 16px; margin: 20px ",
   "0 6px; color: #0a50a8; }</style></head><body><h1>MLR FixStarGlow: an even glow around a corrected star</h1><p>Evens out ",
   "the colour of the glow around a bright star in a linear colour image, after MicroLensReflection Removal has corrected ",
   "the red, green and blue images it was made from, and gives the glow the star's own colour by photometry.</p><p>It is ",
   "the second script of MicroLensReflection Removal and comes with it, in the same menu: <b>Script &gt; MLR &gt; MLR ",
   "FixStarGlow</b>. <b>Help</b>, at the bottom of its window, shows this page.</p><h2>What the script is for</h2><p>A ",
   "bright star can leave reflections in an image: a pattern of faint discs, and larger discs or rings around the star ",
   "itself, also called ghosts. MicroLensReflection Removal takes them out of the image of each filter, one filter at a ",
   "time. No correction is perfect, so a little is left in each image, and what is left differs from filter to ",
   "filter.</p><p>In the image of one filter you hardly see it. Once red, green and blue are combined, it shows as colour: ",
   "the glow around the star has green, purple or orange patches, often in the shape of a ring or of a part of one. MLR ",
   "FixStarGlow evens this out.</p><p>It works in two parts:</p><ol><li><b>It makes the glow even.</b> The script measures ",
   "the colour the glow has close to the star, where no ghost ever was, and brings the rest of the glow to ",
   "it.</li><li><b>It gives the glow the star's own colour, by photometry.</b> Filters, optics and the sensor scatter each ",
   "colour differently, so even a perfect glow often does not have the colour of its star. The star itself is saturated and ",
   "shows none. The script therefore takes the star's colour from Gaia, the catalogue of stars that PixInsight's colour ",
   "calibration uses too. Where that is not possible, it says so in the window, and the glow keeps the colour it has close ",
   "to the star.</li></ol><ul><li><b>It changes</b> the colour of the glow, inside a circle around the star. It does not ",
   "make the glow brighter or darker, unless you ask for that in step 4.</li><li><b>It leaves alone</b> the star itself, ",
   "its diffraction spikes, the other stars, and what lies outside the circle. The nebula under the glow keeps its own ",
   "colour as far as the script can tell the two apart (see Limits).</li></ul><h2>When to run it</h2><p>Run it <b>after ",
   "MicroLensReflection Removal, when the glow around the star is uneven in the combined colour image or does not have the ",
   "star's colour</b>. The order is:</p><ol><li>Correct the red, the green and the blue image with MicroLensReflection ",
   "Removal, each on its own, straight from integration. Its quick start shows how.</li><li>Combine the three corrected ",
   "images into one colour image, with ChannelCombination or PixelMath.</li><li>Plate solve the colour image, if it has no ",
   "astrometric solution yet. Without one the script still evens out the glow, but it cannot look up the star's ",
   "colour.</li><li>Look at the glow around the bright star. If it has patches of another colour, or is not of the star's ",
   "colour, run MLR FixStarGlow on the colour image.</li><li>Go on with your usual processing.</li></ol><p>The image must ",
   "still be <b>linear</b>: run the script before any stretch, and before you remove the stars. It makes no difference ",
   "whether you run it before or after the colour calibration.</p><table><tr><th>What you see in the colour ",
   "image</th><th>What to do</th></tr><tr><td>Patches of green, purple, red or orange in the glow, often a ring or a part ",
   "of one</td><td>Run this script</td></tr><tr><td>A glow that is even but not of the star's colour, for example whitish ",
   "around a blue star</td><td>Run this script on the plate-solved image. Step 3 gives the glow the star's own ",
   "colour</td></tr><tr><td>A teal glow around a blue star, in PixInsight's unlinked automatic stretch</td><td>Often ",
   "nothing. The stretch makes it look teal (see the picture below). Start the script and look</td></tr><tr><td>A disc or a ",
   "ring in the glow that is grey: lighter or darker, but of no other colour</td><td>Correct the three images again with ",
   "MicroLensReflection Removal. This script changes the colour, not the brightness</td></tr><tr><td>Discs farther out, in ",
   "a regular pattern around the star</td><td>The same: they are work for MicroLensReflection Removal</td></tr><tr><td>An ",
   "uneven glow in an image made from narrowband filters</td><td>Not supported yet: the script works on red, green and ",
   "blue</td></tr></table><p>If you are not sure, start it and look. In its preview the star's own colour is shown as ",
   "white, so a glow of that colour is white or grey, and any other colour stands out. Your image is not changed until you ",
   "press <b>Apply</b>.</p><h2>Step by step</h2><p>The steps have the same numbers and names as the sections of the ",
   "script's window.</p><h3>Before you start</h3><ul><li><b>Keep the three corrected images open, if you can.</b> They hold ",
   "notes: where the star is, how large its ghosts are, and how surely each was measured. The script finds them by itself. ",
   "When you keep run logs in MicroLensReflection Removal, it finds the same there, and the images need not be open. ",
   "Without either it still works, but it has to guess how far the glow reaches.</li><li><b>For the star's colour by ",
   "photometry you need two things:</b> an astrometric solution in the colour image (or in one of the images it was made ",
   "from, if that is open), and a Gaia database with spectra (Gaia DR4/SP or DR3/SP) set up in PixInsight's Gaia process. ",
   "If you use SpectrophotometricColorCalibration, you have it already. You need not name your filters: the script works ",
   "out what they do from the other stars of the image.</li><li><b>Do not crop, turn or mirror the images between the ",
   "correction and this script.</b> The notes would no longer fit. Do it afterwards.</li><li><b>Select the colour image and ",
   "start the script:</b> Script &gt; MLR &gt; MLR FixStarGlow. It finds the star, measures its glow and looks up its ",
   "colour by itself, which takes a few seconds. The preview then shows the star with the result.</li></ul><h3>1. ",
   "Stars</h3><ol><li><b>Check that the right star is marked.</b> It has an X in the preview, and a dashed circle shows how ",
   "far the correction reaches. In the list, a green check under Used means that the star's glow is evened out, a red X ",
   "that it is left alone.</li><li><b>If it is the wrong star,</b> or none, press <b>Add star</b> and click the right one ",
   "in the image. Then select the wrong one in the list and press <b>Disable</b>.</li><li><b>If several bright stars have ",
   "an uneven glow,</b> select each in the list and press <b>Enable</b>. Each star has its own values in steps 2 to ",
   "4.</li></ol><h3>2. Even Out the Colour</h3><ol><li><b>Compare Before and After.</b> Choose <b>After</b>, then press and ",
   "hold on the image to see <b>Before</b>. Tick <b>Stronger colours</b> to make a faint cast easier to see. The glow ",
   "should be white or grey, with no coloured patches.</li><li><b>If it is even, leave the sliders as they are</b> and go ",
   "to step 3.</li><li><b>Otherwise change what you see:</b><table><tr><th>What you see in After</th><th>What to ",
   "change</th></tr><tr><td>Green is left in the glow</td><td><b>Keep nebula:</b> to the left, a little at a ",
   "time</td></tr><tr><td>Colour is left near the circle, or just outside it</td><td><b>Reach:</b> ",
   "larger</td></tr><tr><td>You can see where the correction ends</td><td><b>Soft edge:</b> to the ",
   "right</td></tr><tr><td>The nebula inside the circle looks different from the nebula around it</td><td><b>Keep ",
   "nebula:</b> back to 100. If that is not enough, <b>Amount:</b> lower, or <b>Reach:</b> smaller</td></tr><tr><td>You ",
   "know which of the three images was corrected best</td><td><b>Go by:</b> choose its colour. It keeps its brightness, and ",
   "the other two are moved to it</td></tr></table></li><li><b>Look at Change.</b> It shows only what is added and taken ",
   "away. You should see smooth patches or rings around the star, and no shapes of the nebula. Close to the star the new ",
   "star colour of step 3 is the strongest change.</li></ol><p>Double-clicking a slider resets it.</p><h3>3. Photometric ",
   "Star Colour</h3><ol><li><b>Read the line in this section.</b> In green it says \"Photometric star colour, by Gaia DR4\", ",
   "with the star's brightness, its colour index and its colour: the glow is brought to the star's own colour. In orange it ",
   "says why photometry was not used. The glow then keeps the colour it has close to the star.</li><li><b>Leave Star colour ",
   "on Automatic.</b> It uses photometry wherever the star's colour is known well enough.</li><li><b>If the new colour is ",
   "too strong for your taste,</b> move <b>Photometry</b> to the left. At 50 the glow is half way between the colour it had ",
   "and the star's.</li><li><b>If you do not want it at all,</b> choose <b>From the glow</b>. The script then only evens ",
   "the glow out, as in step 2.</li></ol><p>To see the colours as they are in your image, set <b>Colours</b> above the ",
   "preview to <b>As they are</b>. On <b>Star white</b> the star's colour is shown as white, so the finished glow is grey ",
   "there.</p><h3>4. Fade the Glow</h3><p>Only if the glow is stronger than you like. <b>Fade</b> makes it weaker, in all ",
   "three colours alike, also a little outside the circle. It is a matter of taste, so it starts at 0.</p><h3>5. ",
   "Output</h3><ol><li><b>Untick Stronger colours</b> and look once more at the whole star.</li><li><b>Choose Create a new ",
   "image and press Apply.</b> You get a new image whose name ends in <code>_glow</code>. Leave <b>Copy astrometric ",
   "solution</b> ticked: the new image then need not be plate solved again.</li><li>Go on with your usual processing on the ",
   "new image.</li></ol><h3>If the glow is still uneven</h3><ul><li><b>Find the image that is to blame.</b> Choose ",
   "<b>R</b>, <b>G</b> and <b>B</b> one after the other in the list above the preview. The one in which a ring or a disc ",
   "shows is the one to correct again. Then combine the three and run this script again.</li><li><b>Look at the ghosts in ",
   "MicroLensReflection Removal.</b> The reflections around the star itself are usually what makes its glow uneven, and ",
   "that script leaves them in the image until you tick <b>Ghost correction</b>. Try it on the image that is to blame, and ",
   "keep it only if that image is better with it.</li></ul></body></html>"
   // the end of the page
].join( "" );

#endif   // __MLRGlowHelpPage_js

// ----------------------------------------------------------------------------
// EOF MLRGlowHelpPage.js - Released 2026-12-30
// ----------------------------------------------------------------------------
