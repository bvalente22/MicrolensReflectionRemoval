# Quick start: a clean reflection removal, step by step

This is the short version. The steps have the same numbers and names as the sections on the right side of the tool's window. **Help**, at the bottom of that window, shows this page. Every control is explained in the [user guide](user-guide.md).

## For the best results: three things

1. **The masters straight out of WBPP** (Weighted Batch Preprocessing), one for each filter. Run the tool on them before anything else: they must be linear, with their stars, and without cropping, gradient removal, noise reduction, star removal, stretching or another registration. In WBPP, leave the distortion correction of the registration off, because it bends the reflections.

2. **WBPP's log of the run that made them.** It is in the folder "logs" beside the folder "master"; its name is the date and time of the run. It tells the tool how each exposure was turned, how much it counts, and where it is on your disk. Keep the calibrated or registered exposures there until you are done: the tool can then see in them where the reflections were.

3. **The masters of all your filters, open in PixInsight,** from the same WBPP run, so that they are registered to each other. The nebula is the same in all of them, and the reflections are not: that is how the tool tells the two apart. Load all you have. It leaves out by itself those that cannot help.

You give the tool the log in step 1; the other masters it uses by itself when they are open. It works without them too, but then it can miss reflections, most of all over nebula, and measures them less exactly.

## Before you start

- **Also useful, if you have them:**
  - your image plate solved (the ImageSolver script). The tool gets sky survey pictures of the field, which show the nebula without your reflections. An image that is not solved is solved by the tool itself, on a copy, when its header says where the telescope pointed;
  - a star removal tool (StarXTerminator, StarNet2 or MLStarExtraction).
- **With several filters, start with the one whose reflections show best.** What the tool measures of the telescope there helps the next filters.
- **Select the image and start the script:** Script > MLR > MicroLensReflection Removal. It starts searching at once. The first time it does not have the log yet: press **Cancel detection** in step 2 (nothing is lost), do step 1, then press **Detect again**. The next time the log and the other masters come back by themselves, as far as they fit the image. To always set up first, untick **Detect when the script opens** in step 2: the script then only shows your image and waits until you press **Detect again**.
- **Start from the original, not from an image this tool has corrected before.** If you select a corrected one, a small window says so and offers the original where it finds it: press **Use the original**.

## 1. Set Up

Tell the tool what you know. The log and the other filters matter most; it works without any of these, but less well. What you set in your last session is already there, as far as it fits this image: the line under the preview says what came back. **Reset to defaults**, at the bottom of the window, starts afresh.

- **Telescope and Profile:** choose **Profile** in the Telescope line and your telescope in the list under it, or leave **Auto**. When the telescope that took the image has no profile yet, the tool says so under the list: press **Profiles...**, choose its type (refractor or reflector), fill in what else is missing there and press **Save**. **New...** makes one for any other telescope. A profile without vane angles is fine: the tool looks for the vanes itself.
- **Check the two numbers beside Telescope,** because they set the size of the reflections and of their holes:
  - **%** is the diameter of the central obstruction as a share of the aperture. Correct it if it is wrong. It is empty for a refractor.
  - **f/** is the focal ratio, from the image or from the profile. When it is empty and says "needed", type it.
- **Read WBPP log...:** always, when you have it. It matters most when the master covers several nights or both sides of a meridian flip. A window tells you when the log is not of this image. The file ProcessLogger.txt is accepted too, but does not say which exposures were turned: take the log named by date and time if you have it.
- **Other filters:** nothing to do but to have the masters of your other filters open in PixInsight. The tool chooses those that help, and the sky survey pictures of the field that help, and says so under the button ("Automatic: ..."). They matter most when there is nebula in the field. **Choose images...** shows all of them, with ticks at the chosen ones and, after a detection, how well each shows your nebula. Change the ticks if you disagree; **Reset** gives the choice back to the tool. The next time the tool opens your masters by itself.
- **Use survey pictures automatically:** leave it ticked. It needs an internet connection. When your image is not plate solved, the tool first lets PixInsight solve a copy of it, which takes some seconds; if that fails, the line under the preview says so. The tool asks the CDS, the astronomical data centre in Strasbourg, for pictures of your field; the request holds the position and size of the field, nothing about you or your image. The pictures are kept on your computer, so each field is downloaded only once. **Clear** deletes them.

## 2. Detect

1. **Press Detect again** after any change in step 1, and wait for the line under the preview. While it searches the same button says **Cancel detection** and stops it. "Found 21 reflections around S1, with their edges fitted. Ready to apply." means that the pattern was found. The edges of the reflections are fitted by themselves; that takes up to a minute and a half more (a large colour image: about three minutes). **Details** shows everything else the tool has to say.

2. **Look at the list of sources.** It shows every star that was looked at. A green check under Used means that its reflections are removed, a red X that they are not. Usually only S1 has the check; the others are there in case you need them. **Enable** and **Disable** change that for the selected source. Selecting a source marks its star in the preview with an X, and shows only its reflections in step 4.

3. **Only if the reflections were not found:** the section **If the reflections were not found** opens by itself. Its lines have the same numbers as these. Try them in order, and stop as soon as the reflections are found:
   1. Press **Details**. If it says that the image is not plate solved and that solving a copy failed, solve it (Script > Astrometry > ImageSolver) and start the script again.
   2. Open the masters of the field through your other filters, then press **Detect again**. **Choose images...** in step 1 shows which of them are used.
   3. **Use suggested area** (bright nebula to leave out), then **Detect again**. If it is greyed, press **Leave out area** and draw a rectangle over the bright nebula yourself.
   4. **Search harder.**
   5. Select the sources with a red X one by one. Where it says **too weak** beside the button, the preview shows the outlines of a possible pattern. If they lie on reflections you can see, press **Enable**.
   6. **Add star,** if the reflections lie around a star that is not in the list: click it in the preview.
   7. **Manual lattice,** to draw the reflections yourself.

**Now make the reflections easy to see.** Above the picture, tick **Starless** and **Contrast**, and choose the **After** view. With other filters in use, tick **No nebula** too.

- Lighter than the grey background: light is still there. Darker: too much was removed.
- Press and hold on the image to see **Before**. Hold **Ctrl** and press to see what is **Removed**.
- These boxes change only the display.

**Is every reflection gone in After?** Then steps 3 to 5 are not needed: go to step 6. Otherwise go through them. The first line of each says when it is needed.

## 3. Vanes

Only if After still shows a dark cross in the reflections. That needs a telescope with a secondary mirror on vanes; a refractor has none. The section says where it found the shadows of the vanes. If the cross you see is not there:

1. Tick **Draw vanes by hand**. A cross with round grips appears on a reflection.
2. Drag a grip until the cross covers the dark lines. With **Shift**, only that line turns.
3. Press **Refit amplitudes**, then **Keep angles in profile**, so that the next image starts with them.

## 4. Adjust Individual Reflections

The buttons above the list work on all reflections; what is under the list belongs to the selected one.

1. **Find stacked reflections: only if you need it.** Press it when the master covers several nights or both pier sides, or when you see double edges. It works best with the WBPP log read in step 1 and the exposures still on your computer: it then reads them and sees where the reflections were in each one, which matters most over a bright nebula. Without them it measures the image alone. When it finds them, it fits the edges again by itself. If the pattern was found at two positions, the tool measures the image again first; that takes a few minutes. Skip it for all other masters. (**Fit edges** is only needed when you cancelled the fit or undid it.)

2. **Press Analyse.** It suggests values for single reflections that still need them. Do this after Find stacked reflections, because fitting the edges replaces what Analyse had set.

3. **Decide about the reflections around the star.** They are the last ones in the list, for example "S1 (0,0) 575 px" (the number is the radius), and have a red X at first: **Ghost correction** is off, because removing them can do more harm than good. Tick it, press and hold on the image to compare Before with After, and leave it ticked only if the image is better with it. To remove just one of them, leave the box off, select its row and press **Enable**.

4. **Go through the list,** the bright ones near the star first, then the faint outer ones. A green check under **Used** means that the reflection is removed, a red X that it stays in the image as it is. When a reflection looks better without any correction, select it and press **Disable**. For the others, click the row, or the reflection in the image, and correct what you see (**Outer edge**, **Rim**, **Hole size** and **Soft edge** are under **Edges**, below the other sliders):

   | What you see in After | What to change |
   |---|---|
   | The whole reflection is still lighter, or darker | **Amount:** higher, or lower |
   | One side is lighter | **Slope** and **Direction:** the arrow points to the side that gets more removed |
   | The whole reflection is off its place | Move it with the arrow keys |
   | A thin arc just outside the edge | **Outer edge:** right if it is bright, left if it is dark |
   | A thin line on the edge itself | **Rim:** right if it is bright, left if it is dark |
   | A ring all round the hole | **Hole size:** right if it is dark, left if it is bright |
   | A bright and a dark line side by side | **Soft edge** (or **Blur**): right |
   | Thin lines from the spider vanes | **Vane shadows:** right if they are dark, left if they are bright |
   | Smooth light without any edge | Nothing. It is probably sky or nebula |

   Double-clicking a slider resets it. **Reset** puts one reflection back as it was measured.

5. **A reflection is in the image but not in the list?** Press **Add reflection**, click the dashed ring that it lies in, and press **Done**. If it lies between the dashed rings, click its middle: it belongs to a second colour that the filter reflects. The tool measures its brightness. If you add several, press **Undo fit** and then **Fit edges** once more, so that they are measured with the others.

## 5. Background Floor

Only if faint dark rings are left everywhere. Hold **Alt** and drag a rectangle:

- Choose empty, even sky, at least 50 × 50 pixels.
- Keep it off reflections, stars, nebula and the glow of the bright star.
- Leave **Follow the background** on.
- If the reflections start to come back, move **Floor level** to the left.
- If there is no empty sky in the image, skip this step.

## 6. Output

1. **Look once more at the real image.** Untick Starless, No nebula and Contrast. In **Removed** you should see only reflections, with no shapes of the nebula in them.
2. **Save the pattern for next time (optional).** **Save...** under Profile (step 1) keeps it with the telescope's vanes, so that the next image from this telescope, camera and filter starts from it.
3. **Choose Create a new image and press Apply,** both at the bottom of the window. Leave **Copy astrometric solution** ticked: the new image then need not be plate solved again. Then start again with the next filter, and go on with your usual processing.

## 7. After combining the colours: MLR FixStarGlow

If the bright star's glow is uneven in colour once red, green and blue are combined, run **Script > MLR > MLR FixStarGlow** on the colour image while it is still linear. Keep the three corrected images open: the script reads from them where the star is. **Help** in its window shows all its steps.

1. **Check that the right star is marked.** The script finds it by itself. If not, press **Add star** and click it.
2. **Compare Before and After.** The glow should be white or grey, with no coloured parts.
3. **Look at the edge.** If you can see where the correction ends, move **Soft edge** to the right. Make **Reach** larger if colour is left near or outside the circle. If green is left in the glow, move **Keep nebula** to the left.
4. **Press Apply.** You get a new image.

## Good to know

- **Show others what the correction did.** With the original and the corrected image open, run **Script > MLR > MLR Compare**: it makes an animated picture of them for a web page or a forum. **Help** in its window shows the steps.
- **The two sections under Seldom needed** (All Reflections at Once, Geometry) are for the cases that the steps do not solve. The detection has already measured what they show.
- **Not every ring or shadow is a reflection.** If the same shape lies at the same place in your other filters, or in a sky survey picture of the field, it is part of the sky and should stay.
- **Be careful with the Shape sliders.** They can take away nebula that lies under a reflection.
- **When something is wrong, report it.** Press **Report a problem...** at the bottom of the window before you close it, write what went wrong, and press **Make the report**. It puts one file on your desktop and shows you where to attach it. Nothing is sent by itself.
- **Your own values stay.** Analyse and the edge fit do not overwrite what you set by hand. When you start the tool again on the same image, they are there again.
