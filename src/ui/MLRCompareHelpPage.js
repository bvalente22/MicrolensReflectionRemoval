// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCompareHelpPage.js - Released 2027-01-01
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
 * The steps of MLR Compare as one HTML page, for the window that Help opens
 * where PixInsight's documentation does not have the script's page (design
 * section 15). docs/compare.md is the source of its text:
 * tools/build-quick-start.js writes the lines between the two marks.
 */

#ifndef __MLRCompareHelpPage_js
#define __MLRCompareHelpPage_js

var MLR_ANIM_HELP_PAGE = [
   // the page: made by tools/build-quick-start.js from docs/compare.md
   "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" ",
   "content=\"default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri ",
   "'none'\"><title>MLR Compare</title><style>body { font: 15px/1.5 'Segoe UI', 'Open Sans', 'Helvetica Neue', Arial, ",
   "sans-serif; color: #202428; background: #fbfbfa; margin: 0 auto; padding: 8px 28px 40px; max-width: 46em; } h1 { ",
   "font-size: 24px; line-height: 1.25; margin: 16px 0 8px; } h2 { font-size: 18px; margin: 28px 0 8px; padding: 5px 10px; ",
   "background: #e4e3da; color: #0a50a8; } p, ul, ol, table { margin: 8px 0; } ul, ol { padding-left: 26px; } li { margin: ",
   "5px 0; } table { border-collapse: collapse; } th, td { border: 1px solid #c9c8c0; padding: 4px 9px; text-align: left; ",
   "vertical-align: top; } th { background: #eeede6; } tr td:first-child { width: 45%; } h3 { font-size: 16px; margin: 20px ",
   "0 6px; color: #0a50a8; }</style></head><body><h1>MLR Compare: show what a correction did</h1><p>Makes an animated ",
   "picture of images that are open in PixInsight, one after the other in the same place: before, after, and the correction ",
   "alone. The result is one file for a web page, a forum or a message: an animated WebP or GIF, or a WebM video.</p><p>It ",
   "is the third script of MicroLensReflection Removal and comes with it, in the same menu: <b>Script &gt; MLR &gt; MLR ",
   "Compare</b>. <b>Help</b>, at the bottom of its window, shows this page.</p><h2>What the script is for</h2><p>The ",
   "difference that a correction makes is hard to see in two pictures side by side. When the two change places in the same ",
   "frame, the eye sees at once what went away and what stayed. This script puts open images into such an animation. It was ",
   "made for MicroLensReflection Removal, but it takes any images: before and after a noise reduction, a sharpening, or a ",
   "different fit.</p><ul><li><b>It takes</b> linear and stretched images, grey and in colour, of any size, in one ",
   "animation.</li><li><b>It brightens linear images</b> for the animation only. Your images are not changed.</li><li><b>It ",
   "can make the correction frame itself:</b> what the first image has more than the second one.</li><li><b>It can leave ",
   "the stars out</b> of any frame, with a star removal tool installed in PixInsight.</li><li><b>It can make faint ",
   "reflections stand out</b> with the same Contrast as in MicroLensReflection Removal, frame by frame.</li></ul><h2>Step ",
   "by step</h2><p>The steps have the same numbers and names as the sections of the script's window.</p><h3>Before you ",
   "start</h3><p>Open the images you want to compare: for a correction, the original and the corrected image. They need not ",
   "be saved. The script lists what is open when it starts, so open everything first. Then start it: Script &gt; MLR &gt; ",
   "MLR Compare.</p><h3>1. Open Images</h3><ol><li><b>Click the first image, then the others with Ctrl held down.</b> The ",
   "preview shows the image you clicked last, a linear one with an automatic stretch. If you see too little there, or too ",
   "much, change <b>Preview stretch</b>; the frames are not affected. The numbers in front show the order in which the ",
   "images will appear: the order of your clicks.</li><li><b>Press Add.</b> The images are now frames, and the preview ",
   "shows the first of them.</li><li><b>Press Add correction</b> for a frame that shows only what the correction took away. ",
   "Select the image before and the image after for it, in this order; if you have just added them, they are still ",
   "selected.</li></ol><h3>2. Frames</h3><ol><li><b>Press Play</b> under the preview to see the animation with its ",
   "times.</li><li><b>Change the order</b> with <b>Up</b> and <b>Down</b>. <b>Duplicate</b> shows an image once more, for ",
   "example the image before again at the end. <b>Remove</b> takes a frame out.</li><li><b>Set the time.</b> <b>Seconds per ",
   "frame</b> is for all frames. To hold one frame longer, select it, tick <b>This one</b> and give its own ",
   "time.</li><li><b>Tick Starless</b> for a frame that you want to see without its stars. Faint reflections are much ",
   "easier to see then. Tick it for the image before and the image after alike, or show each of them twice, with its stars ",
   "and without. The frame's name then ends in \"starless\". The first time, the star removal tool takes a few seconds for ",
   "each image with a graphics card, and some minutes without one.</li><li><b>Tick Contrast</b> to make the reflections ",
   "stand out. Do it for the image before and the image after alike: select both with Ctrl, then tick the box. The ",
   "background turns mid-grey, light that is still there is lighter, and too much taken out is darker. Together with ",
   "<b>Starless</b> this shows most plainly what the correction did. The slider beside it makes it gentler or ",
   "stronger.</li><li><b>Give the frames short names</b> if you like: select a frame and type under <b>Its name</b>, for ",
   "example Before and After instead of the images' names in PixInsight.</li></ol><h3>3. Look</h3><ol><li><b>Choose how ",
   "linear images are brightened:</b> <b>Basic STF</b> is an automatic stretch like PixInsight's. <b>Boosted STF</b> is ",
   "much brighter and shows faint reflections. <b>None</b> leaves them as they are. The slider beside the list takes every ",
   "amount between them, and stronger ones. <b>PI Stretch</b> takes the stretch that each image has on PixInsight's screen ",
   "instead.</li><li><b>Choose where the names stand:</b> in one of the four corners, or in the middle at the top or the ",
   "bottom. Untick <b>Show the name in the frames</b> if you do not want names in the picture.</li><li><b>To show only a ",
   "part of the images,</b> drag a rectangle over the preview. Every frame is cut to it. <b>Whole image</b> takes it back. ",
   "A part around the star usually shows a correction much better than the whole field.</li></ol><h3>4. ",
   "Output</h3><ol><li><b>Choose the format:</b> <b>Animated WebP</b> for web pages, <b>Animated GIF (AstroBin)</b> where ",
   "WebP is not taken, <b>WebM video (AstroBin)</b> where a site takes videos. For AstroBin choose one of the two that have ",
   "its name: the animated GIF, which repeats without end, or the WebM video, which has better colours and a smaller file ",
   "but ends after its rounds. AstroBin does not list WebP among the files it takes.</li><li><b>Set the longest side</b> of ",
   "the picture in pixels. 1200 suits most web pages.</li><li><b>Choose the folder</b> and the file's name, and press ",
   "<b>Create</b>. With <b>Open the folder when done</b> ticked, the folder opens with the new file in it. The window stays ",
   "open, so you can change something and write another file.</li></ol></body></html>"
   // the end of the page
].join( "" );

#endif   // __MLRCompareHelpPage_js

// ----------------------------------------------------------------------------
// EOF MLRCompareHelpPage.js - Released 2027-01-01
// ----------------------------------------------------------------------------
