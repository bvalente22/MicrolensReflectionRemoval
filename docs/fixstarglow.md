# MLR FixStarGlow: an even glow around a corrected star

Evens out the colour of the glow around a bright star in a linear colour image, after MicroLensReflection Removal has corrected the red, green and blue images it was made from, and gives the glow the star's own colour by photometry.

It is the second script of [MicroLensReflection Removal](user-guide.md) and comes with it, in the same menu: **Script > MLR > MLR FixStarGlow**. **Help**, at the bottom of its window, shows this page.

## What the script is for

A bright star can leave reflections in an image: a pattern of faint discs, and larger discs or rings around the star itself, also called ghosts. MicroLensReflection Removal takes them out of the image of each filter, one filter at a time. No correction is perfect, so a little is left in each image, and what is left differs from filter to filter.

In the image of one filter you hardly see it. Once red, green and blue are combined, it shows as colour: the glow around the star has green, purple or orange patches, often in the shape of a ring or of a part of one. MLR FixStarGlow evens this out.

It works in two parts:

1. **It makes the glow even.** The script measures the colour the glow has close to the star, where no ghost ever was, and brings the rest of the glow to it.
2. **It gives the glow the star's own colour, by photometry.** Filters, optics and the sensor scatter each colour differently, so even a perfect glow often does not have the colour of its star. The star itself is saturated and shows none. The script therefore takes the star's colour from Gaia, the catalogue of stars that PixInsight's colour calibration uses too. Where that is not possible, it says so in the window, and the glow keeps the colour it has close to the star.

![The glow of a made-up star with Stronger colours ticked: Before, After, and Change, which is what the script adds and takes away.](figures/fsg-views.jpg)

- **It changes** the colour of the glow, inside a circle around the star. It does not make the glow brighter or darker, unless you ask for that in step 4.
- **It leaves alone** the star itself, its diffraction spikes, the other stars, and what lies outside the circle. The nebula under the glow keeps its own colour as far as the script can tell the two apart (see [Limits](#limits)).

## When to run it

Run it **after MicroLensReflection Removal, when the glow around the star is uneven in the combined colour image or does not have the star's colour**. The order is:

1. Correct the red, the green and the blue image with MicroLensReflection Removal, each on its own, straight out of WBPP. Its [quick start](quick-start.md) shows how.
2. Combine the three corrected images into one colour image, with ChannelCombination or PixelMath.
3. Plate solve the colour image, if it has no astrometric solution yet. Without one the script still evens out the glow, but it cannot look up the star's colour.
4. Look at the glow around the bright star. If it has patches of another colour, or is not of the star's colour, run MLR FixStarGlow on the colour image.
5. Go on with your usual processing.

The image must still be **linear**: run the script before any stretch, and before you remove the stars. It makes no difference whether you run it before or after the colour calibration.

| What you see in the colour image | What to do |
|---|---|
| Patches of green, purple, red or orange in the glow, often a ring or a part of one | Run this script |
| A glow that is even but not of the star's colour, for example whitish around a blue star | Run this script on the plate-solved image. Step 3 gives the glow the star's own colour |
| A teal glow around a blue star, in PixInsight's unlinked automatic stretch | Often nothing. The stretch makes it look teal (see the picture below). Start the script and look |
| A disc or a ring in the glow that is grey: lighter or darker, but of no other colour | Correct the three images again with MicroLensReflection Removal. This script changes the colour, not the brightness |
| Discs farther out, in a regular pattern around the star | The same: they are work for MicroLensReflection Removal |
| An uneven glow in an image made from narrowband filters | Not supported yet: the script works on red, green and blue |

If you are not sure, start it and look. In its preview the star's own colour is shown as white, so a glow of that colour is white or grey, and any other colour stands out. Your image is not changed until you press **Apply**.

![The same even glow of a blue star, shown two ways: with Colours on Star white, and on Channels apart, as the unlinked automatic stretch shows it.](figures/fsg-colours.jpg)

## Step by step

The steps have the same numbers and names as the sections of the script's window.

### Before you start

- **Keep the three corrected images open, if you can.** They hold notes: where the star is, how large its ghosts are, and how surely each was measured. The script finds them by itself. When you keep run logs in MicroLensReflection Removal, it finds the same there, and the images need not be open. Without either it still works, but it has to guess how far the glow reaches.
- **For the star's colour by photometry you need two things:** an astrometric solution in the colour image (or in one of the images it was made from, if that is open), and a Gaia database with spectra (Gaia DR4/SP or DR3/SP) set up in PixInsight's Gaia process. If you use SpectrophotometricColorCalibration, you have it already. You need not name your filters: the script works out what they do from the other stars of the image.
- **Do not crop, turn or mirror the images between the correction and this script.** The notes would no longer fit. Do it afterwards.
- **Select the colour image and start the script:** Script > MLR > MLR FixStarGlow. It finds the star, measures its glow and looks up its colour by itself, which takes a few seconds. The preview then shows the star with the result.

### 1. Stars

1. **Check that the right star is marked.** It has an X in the preview, and a dashed circle shows how far the correction reaches. In the list, a green check under Used means that the star's glow is evened out, a red X that it is left alone.
2. **If it is the wrong star,** or none, press **Add star** and click the right one in the image. Then select the wrong one in the list and press **Disable**.
3. **If several bright stars have an uneven glow,** select each in the list and press **Enable**. Each star has its own values in steps 2 to 4.

### 2. Even Out the Colour

1. **Compare Before and After.** Choose **After**, then press and hold on the image to see **Before**. Tick **Stronger colours** to make a faint cast easier to see. The glow should be white or grey, with no coloured patches.
2. **If it is even, leave the sliders as they are** and go to step 3.
3. **Otherwise change what you see:**

   | What you see in After | What to change |
   |---|---|
   | Green is left in the glow | **Keep nebula:** to the left, a little at a time |
   | Colour is left near the circle, or just outside it | **Reach:** larger |
   | You can see where the correction ends | **Soft edge:** to the right |
   | The nebula inside the circle looks different from the nebula around it | **Keep nebula:** back to 100. If that is not enough, **Amount:** lower, or **Reach:** smaller |
   | You know which of the three images was corrected best | **Go by:** choose its colour. It keeps its brightness, and the other two are moved to it |

4. **Look at Change.** It shows only what is added and taken away. You should see smooth patches or rings around the star, and no shapes of the nebula. Close to the star the new star colour of step 3 is the strongest change.

Double-clicking a slider resets it.

### 3. Photometric Star Colour

1. **Read the line in this section.** In green it says "Photometric star colour, by Gaia DR4", with the star's brightness, its colour index and its colour: the glow is brought to the star's own colour. In orange it says why photometry was not used. The glow then keeps the colour it has close to the star.
2. **Leave Star colour on Automatic.** It uses photometry wherever the star's colour is known well enough.
3. **If the new colour is too strong for your taste,** move **Photometry** to the left. At 50 the glow is half way between the colour it had and the star's.
4. **If you do not want it at all,** choose **From the glow**. The script then only evens the glow out, as in step 2.

To see the colours as they are in your image, set **Colours** above the preview to **As they are**. On **Star white** the star's colour is shown as white, so the finished glow is grey there.

![A made-up blue star, with Colours on As they are and Stronger colours ticked: its glow evened out only, and brought to the star's own colour by photometry.](figures/fsg-photometry.jpg)

### 4. Fade the Glow

Only if the glow is stronger than you like. **Fade** makes it weaker, in all three colours alike, also a little outside the circle. It is a matter of taste, so it starts at 0.

### 5. Output

1. **Untick Stronger colours** and look once more at the whole star.
2. **Choose Create a new image and press Apply.** You get a new image whose name ends in `_glow`. Leave **Copy astrometric solution** ticked: the new image then need not be plate solved again.
3. Go on with your usual processing on the new image.

### If the glow is still uneven

- **Find the image that is to blame.** Choose **R**, **G** and **B** one after the other in the list above the preview. The one in which a ring or a disc shows is the one to correct again. Then combine the three and run this script again.
- **Look at the ghosts in MicroLensReflection Removal.** The reflections around the star itself are usually what makes its glow uneven, and that script leaves them in the image until you tick **Ghost correction**. Try it on the image that is to blame, and keep it only if that image is better with it.

## The window, control by control

![The window after the glow of a made-up star was measured.](figures/fsg-window.jpg)

### The preview

- **View:** **Before** is the image as it is. **After** is the image as Apply will write it. **Change** is only what the script does: brighter than grey is added, darker is taken away.
- **The list RGB, R, G, B** chooses which colour you look at. It changes only the display.
- **Markers** shows the selected star's X and two dashed circles: the outer one is how far the correction reaches, and at the inner one it begins to fade out.
- **−, +, 1:1, Star and Fit** zoom out, zoom in, show the image at full size, show the selected star with its glow, and show the whole image.
- **Display stretch:** **Linear**, **Auto** and **Boosted**, or anything between with the slider. A double-click on the slider returns to Auto.
- **Colours** says how the preview balances the three colours. **Star white** shows the selected star's own colour as white, which is the best view to judge the glow in. **Channels apart** brightens each colour on its own, as PixInsight's unlinked automatic stretch does. **As they are** brightens all three alike.
- **Stronger colours** shows the colours stronger than they are.

None of these changes the image.

### The list of stars

**Colour by** says where the colour comes from that the star's glow is brought to: **Gaia** is the star's own colour by photometry, **glow** the colour the glow has close to the star.

**Found by** says how the script knows a star:

| Found by | What it means |
|---|---|
| its images | The notes in the corrected images that this colour image was made from, and that are open |
| run logs | MicroLensReflection Removal's run logs of those images |
| this image | The notes in this image: it was corrected as a colour image |
| bright star | No notes. It is a bright star, and nothing is known of its ghosts |
| your click | You added it |

**Disable** leaves the selected star's glow alone, and **Enable** evens it out. **Add star** adds the star you click next. The list holds up to eight stars that the script found; other stars can be added by a click.

### Evening out the colour

- **Amount:** how much of the uneven colour is taken out, in percent. 100 is all that was measured.
- **Green:** takes out green that is still in the glow, in percent. Only green beyond the star's own colour is taken, and only inside the circle. It is at 100 at first, because a star's glow is never greener than the star.
- **Keep nebula:** how strictly the nebula under the glow keeps its own colour. At 100 no colour is moved past the colour of the nebula around the circle. Further to the left more colour is taken out, the nebula's too.
- **Reach:** how far from the star the correction goes, in image pixels. With **Auto** ticked, it ends a little outside the largest ghost. When you change it, the glow is measured again.
- **Soft edge:** the correction fades out towards the circle, so that it blends into the image around it. 0 is a sharp edge; at 100 it fades all the way from the star.
- **Go by:** the colour that keeps its brightness while the others are moved to it. On **Automatic**, the colour whose ghosts were measured least surely is moved most.
- **Also the band along the rows:** a very bright star can leave a faint coloured band along the rows of the sensor, on both sides of the star. Untick the box to leave it in the image.

### The star's colour by photometry

- **Star colour** chooses the colour the glow is brought to. **Automatic (photometry)** takes the star's own colour from Gaia, and the colour of the glow where that is not known, or not sure enough: for a very red star, which often changes its colour, or when it could only be worked out to worse than 15 %. **Photometry (Gaia)** takes it in those cases too. **From the glow** never does.
- **Photometry** is how far the glow is brought to that colour, in percent. 100 is all the way; at 0 the glow keeps the colour it has close to the star.
- **The line under them** says which colour is used and where it comes from. G is the star's brightness in Gaia, and BP-RP its colour index: below 0 is a blue star, about 0.8 one like the sun, above 1.5 a red one. The colours are given against green, as they are in your image.

This is how the colour is found:

1. The script measures up to a few hundred stars of your image that are not saturated, and compares them with their spectra in Gaia. That tells it how your filters, your camera and any colour calibration turn a star's light into red, green and blue.
2. It looks up the bright star. From magnitude 4 on it takes the star's spectrum. The spectra of brighter stars are not reliable, so for those it takes the colour index, as it does where spectrum and index do not agree.
3. It puts the two together. **Details** says how many stars were used and how sure the colour is, usually 3 to 10 %.

The green light of the glow stays as it is, and red and blue are changed to fit, unless **Go by** names another colour. The colour begins softly at the edge of the star's saturated middle and fades out at the circle, as **Soft edge** says.

### Fading and output

- **Fade** makes the glow weaker, in percent, in all colours alike. The star and the nebula stay.
- **Create a new image** writes the result to a new image and leaves yours as it is. **Overwrite** changes your image itself, as one step in its history, so PixInsight's Undo takes it back.
- **Copy astrometric solution** gives the new image the plate solution of yours. It is grey when your image has none, or when you overwrite it.

### The line under the picture

It says how uneven the glow was and how uneven it is now, for example "S1: the glow's colour was off by 14 % of its light; now 1.3 %." The numbers compare the colour of the glow with the star's own colour, in the area where the ghosts lie. After that it says whether the star's colour is the photometric one, and if not, why. **Details** says which images the colour image was made from, how far the glow was from the star's colour, how far the correction reaches, and which colour was measured least surely.

### The bottom row

- **The triangle:** drag it onto the workspace to make a process icon (see [Process icons and the history](#process-icons-and-the-history)).
- **The documentation icon** and **Help** open this page in PixInsight's documentation window. Where the page is not installed, and while the script is measuring, they show the steps in a window of their own. Close that window to go on in the script.
- **Reset to defaults** puts all values of all stars back.
- **Version** is the number of the copy you are running. All the scripts that come together have the same number.
- **Cancel** stops a measurement. **Apply** writes the image and closes the window. **Close** closes it without changing the image.

### The mouse

The wheel zooms, dragging moves the image, and a double-click shows the whole image. Press and hold to see Before, or hold Ctrl and press to see Change. A click on a star that is in the list selects it.

## Process icons and the history

A process icon keeps the stars, their values, the sizes of their ghosts and the colours that photometry found. Drop it on the same image to apply them without the window; the image itself is then changed, as one step in its history. The icon gives the same result even when the corrected images are closed, the run logs are gone or no Gaia database is set up. If the colours of the image have been changed since, the star's colour is looked up again.

A new image also records what was done, in a property named `MLR:Glow`: the stars, their colours and where they come from, and the values used.

The window's size and how the preview was set are remembered for the next time. The values of the stars are not: each image starts from what is measured on it.

## What the script uses on your computer

- **PixInsight's Gaia process,** to look up the stars of your image in the databases you have set up there. The script only reads them. It does not change the settings of the process, and nothing is sent or downloaded.
- **PixInsight's settings,** for the window's size and the preview, and **MicroLensReflection Removal's run logs,** which it only reads.

- **The folder `MicrolensReflectionRemoval/logs`** in your home folder: a run log of each session, unless you turn that off with **Log Settings...** in the window **Report a problem**: the stars, their values, what you set and any error, with the names of the images. It stays on your computer.
- **Your desktop,** only when you press **Report a problem...** and then **Make the report**: one file with that log without the folders, and a picture of the window if you leave its box ticked. Nothing is sent by the script: you attach the file to a message yourself. While the file is made, the picture lies for a moment in your system's folder for temporary files.

It starts two other programs, only from the window **Report a problem**: your system's file browser, to show that file, and your web browser, when you press **Open GitHub Issues**.

## Messages

| Message | What it means and what to do |
|---|---|
| "This is not a colour image." | Combine the three corrected images first, and run the script on the result. |
| "The image looks stretched." | The script needs the linear image. Go back to the state before the stretch. |
| "The image is too small." | The image must be at least 256 pixels wide and high. |
| "No bright star was found." | Press **Add star** and click the star whose glow is uneven. |
| "No record of a ghost correction was found, so the brightest star was taken." | The script found no notes. Check that the right star is marked, and that **Reach** covers its glow. If you can, open the three corrected images and start the script again. |
| "S1: no bright star with a glow around it was found there." | The click was not on a star that is bright enough. Zoom in and click the middle of the star. |
| "S1: too little of the image lies around this star." | The star is too close to the border to measure its glow. |
| "S1: there is too little sky around its glow. Make the reach smaller." | Move **Reach** to the left. |
| "S1: the colour of its glow could not be measured." | Too little of the glow is free of other stars and spikes. Leave this star as it is. |
| "The size of its ghosts is not known, so the correction looks for a round glow about the star." | In Details, for a star without notes. The result is less exact. |

## Messages about the star's colour

They follow "Photometric star colour not used:" in step 3 and "Star colour from the glow, not by photometry:" under the picture.

| Message | What it means and what to do |
|---|---|
| "this image has no astrometric solution" | Plate solve the colour image (Script > Astrometry > ImageSolver), or open one of the images it was made from that has a solution. Then start the script again. |
| "PixInsight has no Gaia database with spectra (DR4/SP or DR3/SP)" | Download one of them from PixInsight's site and set it up in the Gaia process, under its Preferences. |
| "PixInsight's Gaia database could not be read" | Check the files in the Gaia process's Preferences. |
| "too few stars of this image could be measured" | At least 20 stars that are neither faint nor saturated are needed. |
| "its stars do not have the colours of red, green and blue filters" | An image made from narrowband filters, for example. |
| "Gaia has no entry for this star" | A few very bright stars are only in Gaia DR4. |
| "Gaia has no usable colour for this star" | Gaia DR3 has no good colours for stars brighter than magnitude 4. DR4 has them. |
| "it is a very red star, and such stars often change their colour" | Gaia's colour is an average. Choose **Photometry (Gaia)** if you want it all the same. |
| "it could only be worked out to" a number of percent | The stars of the image differ too much from the bright star in colour, or scatter too much. **Photometry (Gaia)** takes it all the same. |
| "it is too far from the colour of the glow to be this star's" | Check that the right star is marked. |

## Limits

- **It changes colour, not brightness.** A ghost that is left in all three colours alike stays: it is grey. Correct it with MicroLensReflection Removal.
- **Nebula under the glow.** Where the nebula itself changes colour under the glow, the script cannot always tell it from what the ghosts left, and evens out a part of it as well. In a test on a made-up nebula this took up to about 60 % of the nebula's own small colour differences there. So compare Before and After, and lower **Amount** if the nebula loses colour.
- **Red, green and blue only.** Images made from narrowband filters are not supported yet.
- **The colour of the glow close to the star must be measurable.** If the ghosts have no hole, or if nothing is known about them, that place may hold some of their light, and the glow is then evened out to a slightly wrong colour.
- **The photometric colour is not exact.** In tests on real images it was sure to about 3 to 10 %. It is least sure for a very blue star in a field of red ones.
- **A nebula lit by the star itself** (a reflection nebula) is brightest around the star, as the glow is. The script cannot tell its round part from the glow and gives it the star's colour too. Move **Photometry** to the left if it changes too much.
- **A close pair of stars** counts as one, with the light of both.
