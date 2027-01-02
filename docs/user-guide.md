# MicroLensReflection Removal: user guide

MicroLensReflection Removal removes the reflection pattern that a camera window or a filter adds around bright stars on linear images: a lattice of faint discs and a larger ghost disc about the star.

It finds the pattern, shows the correction in a preview where you can check and adjust it, and changes the image only when you press **Apply**. This guide is for PixInsight 1.9.6. The tool was made and tested on Windows.

**For the best results, give it three things:**

- **the masters straight out of WBPP,** not processed, cropped or registered any further;
- **WBPP's log** of the run that made them, with the exposures still on your computer;
- **the masters of all your filters,** open in PixInsight.

The tool works without the last two, but it can then miss reflections, most of all over nebula, and measures them less exactly. The quick start says where to find each of them and where to give it to the tool.

## What the tool is for

Around a bright star, some cameras show a faint grid of round discs, often hundreds of pixels across, lined up with the sensor's rows and columns. On a telescope with a central obstruction each disc is a ring with a dark hole, crossed by the thin shadows of the spider vanes. There is often one more, larger disc on or beside the star itself: the centre ghost.

The grid comes from the sensor itself. The microlenses over its pixels form a regular grating, which sends part of the star's light back up at a few fixed angles. A flat surface in front of the sensor, such as the camera's window or a filter, reflects that light back down, and each angle lands as one disc. The ghost is the same light reflected without the grating. Because the pattern comes from the camera and the star, not from the sky, it lies over your target as an artefact.

The tool measures the pattern in the image, fits a model of it, and subtracts only the model: the stars, nebula and noise underneath stay as they were. It removes only a pattern that stands out clearly from what chance would give, unless you tell it otherwise (see "When the pattern is faint or not found").

**Which cameras.** The tool handles reflections from a surface a few millimetres to a few centimetres in front of the sensor: the camera's window or a filter, which give patterns of about 1000 to 3000 pixels. It was developed on monochrome and one-shot-colour CMOS cameras of that kind, on refractors and on reflectors. It does not handle the small, tight pattern of a sensor's own cover glass, a fraction of a millimetre above the pixels (some DSLRs and some older small-pixel sensors).

### Which image to give it

**Use the master as WBPP writes it.** It is deep enough to show faint reflections, WBPP's log fits it, and the masters of your other filters from the same run are registered to it already.

The pattern is fixed to the star and to the sensor at the moment of the exposure. Every step after WBPP either leaves it alone or blurs, moves or bends it. So run the tool before all other processing. In order of preference:

| Image | What the tool gets | What to watch for |
|---|---|---|
| **A master straight out of WBPP,** with its log and the masters of the other filters | Depth, the pattern as it was recorded, how each exposure was turned, and what is nebula and what is not | A master of both pier sides holds the pattern twice: read the log, and keep the exposures (see "Pier sides and meridian flips") |
| The same master alone, or one you integrated yourself | Depth and the pattern | Over nebula, or with several nights in it, reflections can be missed or measured less exactly |
| A single calibrated exposure | The sharpest pattern, at one place | It needs a bright star; a faint pattern may not stand out in one exposure |
| A raw exposure (no dark, no flat) | The same | The pattern stands out about half as clearly |
| A master registered once more, to another image, by a shift, rotation or scale | The pattern, moved | Positions on the sensor are no longer known, and the exposures that the log names do not fit it |
| A master registered with distortion correction or DynamicAlignment | A bent pattern | The tool warns: the disc edges no longer line up with the model, and less is removed |
| An image whose stars were removed | The pattern, and usually the centre ghost | The star is not there: its position is estimated from the pattern (see "Limits") |
| A stretched (non-linear) image | Nothing reliable | Refused: the tool needs linear data |

Rules that follow:

1. **Fit and remove on the same image.** A pattern measured on one image is right for that image's pixels.
2. **A pattern does not carry over to an image registered with distortion correction,** in either direction. A saved pattern or a process icon only tells the next search where to look first; the tool measures every image again.
3. **A pattern measured on one image is a good start for the next image** of the same telescope, camera and filter: save it to a telescope profile (see "Telescope profiles").
4. **Run the tool before star removal, and do not register the master once more.** The registration that WBPP does while it stacks is fine; leave its distortion correction off.
5. **When a master mixes both pier sides,** read WBPP's log and keep the exposures on your computer, so that the tool can see in them where the reflections were. When the exposures are gone, integrate each pier side separately.

The image must be mono or colour (RGB, debayered) and linear. Raw colour data that is not debayered (CFA) is refused.

**Start from the original, not from a corrected image.** On an image that this tool has corrected before, only what the first correction left can be measured. A small window says so when you start the tool on one, and names the original when it finds it: among the open images, among the images of your last session, or in the folder of the corrected image's file. It is recognised by its header (camera, filter, date and so on), so its name does not matter.

- **Use the original** starts the tool on it, and opens it if needed. The corrected image stays as it is.
- **Continue with this image** corrects it once more, for example for a second star that was left out the first time.
- **Cancel** closes the script and changes nothing.

An image that you corrected in place, and have not saved since, still has the original in its file; the window offers to open that.

## Installing and updating

**From the update repository.** In PixInsight:

1. Open **Resources > Updates > Manage Repositories**, press **Add**, paste the address `https://bvalente22.github.io/MicrolensReflectionRemoval/` and press **OK**. Keep the slash at its end: PixInsight does not find the repository without it.
2. Open **Resources > Updates > Check for Updates**. MicroLensReflection Removal is listed; leave it ticked and press **Apply**.
3. Close PixInsight when it asks to. The update is installed as it closes; PixInsight may ask for administrator rights for that.
4. Open PixInsight again. The tool is under **Script > MLR > MicroLensReflection Removal**, with its icon; its two other scripts, **MLR FixStarGlow** and **MLR Compare**, are beside it in the same menu. The tool's documentation (the quick start, then this guide) opens from the dialog's **Help** button and from PixInsight's documentation browser.

Later versions arrive the same way: **Check for Updates** offers them. An update replaces the tool's folders as a whole, so nothing of the old version stays behind.

**By hand.** A version can also come as a zip file, not from the repository. Unzip it into a folder of your own, then in PixInsight open **Script > Feature Scripts...**, press **Add**, choose the folder `src/scripts/MicrolensReflectionRemoval` inside the unzipped files, and press **Done**. The three scripts then appear under **Script > MLR**. Installed this way they have no icon in the menu, and the Help button shows the quick start in a window of its own instead of the whole documentation. (Do you want the documentation too? Copy the folder `doc/scripts/MicrolensReflectionRemoval` from the unzipped files into the folder `doc/scripts` where PixInsight is installed. Help finds it there.)

**Signed.** The versions in the update repository are signed with the author's PixInsight developer identity, `BValente`, so PixInsight can tell that nobody changed them. A test version installed by hand may not be signed. PixInsight runs unsigned scripts today; a later PixInsight may warn about them first.

**Systems.** The tool was made and tested on Windows, with PixInsight 1.9.6. Nothing in it is particular to Windows, but it has not been tried on macOS or Linux; if something behaves differently there, please say so. The update repository offers it to PixInsight 1.9.6 only; a later PixInsight version is added once the tool's tests have run on it.

**Removing it.** For a version installed by hand, select its folder in **Script > Feature Scripts...**, press **Remove**, and delete the folder. To stop updates of a version installed from the repository, remove its address in **Manage Repositories**. What the tool keeps on your computer is listed under "What is kept on your computer".

## A first run

![The dialog after a search of a synthetic test image: the preview on the left, the controls on the right, the status line and the buttons below.](figures/dialog.jpg)

1. **Open the masters** in PixInsight, as WBPP wrote them: the one you want to correct, and those of all your other filters. Select the one to correct. A screen stretch (STF) is fine; the tool reads the data, not the screen.
2. **Start the tool:** **Script > MLR > MicroLensReflection Removal**. It works on the active image, or on the active preview of it. The dialog opens and searches at once. (From the second time on it first brings back what you had set in the last session, as far as it fits this image: see "What the tool remembers".) A full-size master takes a minute or a few; the busy display in the preview says what it is doing, and **Cancel detection** stops it without changing anything. If you would rather look over the set-up first, untick **Detect when the script opens** in step 2: from then on the tool only shows the image and searches when you press **Detect again**.
3. **If a small window asks for the focal ratio,** type your telescope's focal ratio (focal length divided by aperture) and press **Search**. It is remembered for that telescope.
4. **Give it the log** (step 1, Set Up): **Read WBPP log...**. Then press **Detect again**. You do this once: for the next filter the tool brings it back by itself. The other masters need nothing: those that are open and help are used (the line under **Choose images...** says which).
5. **Read the status line** under the preview. "Found 21 reflections around S1, with their edges fitted. Ready to apply." means a pattern was found and will be removed. "No reflection pattern was accepted" means nothing will be removed: see "When the pattern is faint or not found". Everything else the search has to say is under **Details**.
6. **Look at the correction.** Tick **Pattern overlay** to see the outline of every reflection found. Press **Strong** or **Extreme** under Display stretch so that the faint discs show. Switch between **Before** and **After**; **Removed** shows only what will be taken out, and **Leftover** shows what the correction missed. The stretch changes only the display. For fine work tick **Starless** and **Contrast** (see "Seeing small changes").
7. **Adjust if you need to.** Go down the steps on the right: **Vanes**, **Adjust Individual Reflections** for one disc at a time, **Background Floor**. **All Reflections at Once** and **Geometry** under them are seldom needed. Everything you change is redrawn at once, without a new search.
8. **Choose the output:** **Create a new image** (the default: the corrected image opens in a new window named after yours with `_mlr` added, with your image's plate solution) or **Overwrite** your image. Tick **Mask** or **Pattern-offset grid** if you want those too.
9. **Press Apply.** The image is written as the preview's After view shows it.

The Process Console holds a report of what was found and removed. The session is also logged on this computer, unless you turned that off (see "The run log"). If something is wrong, or you do not understand the result, press **Report a problem...** (see "Report a problem").

## The dialog, control by control

Every control has a tooltip: rest the mouse pointer on it. Double-clicking a slider returns it to its starting value. The window always fits on your screen: when the open sections on the right are taller than the window, that side scrolls (turn the mouse wheel over it, or drag the bar beside it), and the wheel over the preview still zooms.

### The preview

![The four views around the star of a synthetic image, at the Strong stretch: Before, After, Removed and Leftover.](figures/views.jpg)

- **View:** **Before** is the image as it is now; **After** is the image as Apply will write it; **Removed** is only what Apply takes out, the discs and the ghost; **Leftover** is the corrected image with the smooth sky and the star's glow flattened, so that anything the correction missed stands out.
- **A quick look:** press and hold the left mouse button on the image, away from the markers, to see **Before**; hold **Ctrl** and press to see **Removed**. The view you had returns when you release, or when you start to drag.
- **The channel list** (RGB, R, G, B on a colour image) chooses which colour channel to look at. It changes only the display.
- **Markers** shows the handles you can drag: the star (a cross), the pattern's middle (+) and the ghost (x), with the rings of the ghosts that were measured.
- **Pattern overlay** outlines every reflection found: the discs and their holes in cyan, the vane shadows in yellow-green, a second copy of the pattern in magenta and the ghost in orange, joined by a grid that bends with the distortion. The outlines follow every size, position, distortion and vane setting. The slider beside it sets how strongly they are drawn (50 % at first). While you drag a control the outlines step aside; the picture itself stays as it is, and only the correction in it changes.
- **−, +, 1:1 and Fit** zoom out, zoom in, show the image at full size and show the whole image; the label beside them gives the zoom. The mouse wheel zooms about the pointer, dragging moves the image, and a double-click returns to the whole image.
- **Display stretch:** **Linear** shows the data as recorded (a master looks almost black); **Auto** is PixInsight's automatic screen stretch; **Boosted** is stronger; **Strong** also flattens the sky, so faint reflections show; **Extreme** is the strongest, for the faintest reflections. The slider goes from none to extreme in between. **Linked channels** brightens the colour channels together; unticked, each channel is stretched on its own, which makes a reflection of one colour stand out. **Fine** shows the stretch's own settings. None of this changes the image.
- **Easier to see:** **Starless** and **Contrast** make faint reflections and small changes plain; see "Seeing small changes" below.
- **The readout:** while the mouse pointer is over the image, the lower left corner of the preview shows the pixel under it, as **x, y** in image pixels, counted from 0 at the top left corner as PixInsight's own readout counts them. Use it to read where a reflection's middle or a star is, for example to compare it with the positions in the status line or the console report. It disappears when the pointer leaves the image. The line under the status line also gives the zoom, how long the last redraw and the search took, and what the arrow keys do at the moment.

![Before, at the Extreme stretch, with the pattern overlay: the outlines of the discs, their grid and the ghost.](figures/overlay.jpg)

### Seeing small changes

A small change of a slider is hard to see at a normal stretch: it moves the picture by less than one step of brightness, and a stronger stretch brightens the stars and the grain just as much. Two boxes in the row **Easier to see** are made for this. Use either, or both; both together show the most.

- **Starless** hides the stars. It needs a star removal tool installed in PixInsight: StarXTerminator, StarNet2 or MLStarExtraction. The list beside the box shows the ones that are installed, and you choose there. When one that you have is missing, install its module again in PixInsight (**Process > Modules > Install Modules**) and restart PixInsight: an update of PixInsight can leave modules out. The first tick runs the tool on a copy of the image, which takes a few seconds with a graphics card and can take minutes without one; after that the stars go and come back at once. MLStarExtraction runs with the model file that it is set to in PixInsight, so when you choose a newer model there, this tool uses it too. Only when PixInsight has none does the tool ask for the file, and remember it.
- **Contrast** shows the background (the sky, the nebula's glow and the star's glow) in mid-grey and smooths the grain. **Lighter** than the background means light that is still there; **darker** means that too much was taken out. So in the After view a reflection is well corrected when it disappears into the grey. The slider beside it goes from gentle to extreme; a double-click returns it to 50. A reflection around the star itself shows in **Before** as soon as the tool has found it (**Ghost** in the list of sources, or **Fit edges**); until then Contrast takes most of it for the star's glow. While Contrast is on it takes the place of the display stretch, whose controls are greyed. On a colour image a red reflection shows red.

A way to work: tick both, select a reflection in the **Adjust Individual Reflections** section, and move its sliders in the **After** view until its disc or ring melts into the background. Press and hold on the image now and then to see what was there (**Before**), and with **Ctrl** what is taken out (**Removed**). The picture stays steady while you drag: only the reflection you change is redrawn differently.

With **Other filters** in use (see "Other filters"), a third box, **No nebula**, takes the nebula out of the picture as well. What is left is this filter's reflections, the star's glow and what the other filters could not explain. With Starless, No nebula and Contrast together, the reflections stand alone on grey, and what a correction leaves is plain even on bright nebula. It is a view only: the nebula stays in your image. The nebula is worked out again without the reflections that were fitted, so this takes some seconds when you tick the box and after a new fit. Use it to look for rings, edges and shapes that are left. It does not show well whether the strength is right over a wide area, because a little too much or too little there looks like nebula.

Good to know:

- All of them change only the display. Your image keeps its stars, and Apply writes the same correction with or without them.
- A bright star stays in view where the star removal tool took part of the reflection around it along with the star. Otherwise it is hidden too. What a tool leaves of a bright star's glow is uneven; to judge the correction close to the star, look with **Starless** off as well.
- In a crowded star field Contrast alone helps little: the stars fill the picture. Tick Starless too.
- Contrast flattens the nebula, so it is not a view to judge the finished image by. Untick it for that.
- Starless and No nebula are off each time the window opens. Contrast is remembered.

### The steps on the right

The right side of the window follows the quick start (the short guide with the steps in order): its sections have the same numbers and names. Click a title to open or close a section. **Set Up** and **Detect** are open at first; of the others one is open at a time. The tool remembers which ones you left open. The window always opens at the top of this side, at step 1.

**1  Set Up:** what you know of the telescope and the image. The tool works without any of it, but the stacking log and the other filters make the result better. Press **Detect again** after a change.

- **Telescope:** the kind of telescope (Auto, Refractor, Reflector with its obstruction in %, or Profile) and the focal ratio. See "Telescope" and "The focal ratio" under "When the pattern is faint or not found".
- **Profile:** the telescope profile the search starts from, and how it was chosen (**matched** by the image's header, or **chosen** by you). When the telescope that took the image has no profile yet, a line under the list names it. **Profiles...** makes a profile for it, and changes any telescope's numbers and vanes; **New...** makes a profile for a telescope that is not in the list, **Save...** keeps this pattern and the vanes for the next image. See "Telescope profiles".
- **Stacking log:** **Read WBPP log...** and **Forget**. See "The stacking log".
- **Other filters:** the line under **Choose images...** says which pictures tell nebula from reflections, and who chose them: "Automatic" is the tool. **Choose images...** shows them all and lets you change the choice; **Reset** gives it back to the tool. **Use survey pictures automatically** lets the tool get public pictures of the field by itself; **Clear** beside it deletes the pictures it has kept. See "Other filters".

What you set here comes back the next time you start the tool, as far as it fits the image. See "What the tool remembers".

**2  Detect:** the search, and what it found.

- **Detect again** searches the image again from the start. Your adjustments are kept. While a search or a fit runs, the same button says **Cancel detection** and stops it; afterwards it says Detect again.
- **Detect when the script opens** is ticked at first. Untick it and the script only shows your image when it opens: nothing is searched, read or downloaded until you press **Detect again**. What you had set in the last session comes back at that moment; what you have set yourself since the window opened stays as you set it. The box is remembered for the next session.
- **The list of sources** shows every star that was looked at: S1, S2 and so on. **Used** has a green check when its reflections are removed and a red X when they are not (usually only S1 has the check), then come its position, **Found by** (how the position was found, with its uncertainty in pixels), **z** (how clearly the pattern stood out) and **Ghost** (the size of the reflection around the star that will be removed). **Enable** and **Disable** under it change whether the selected source is used. Click a row to select that star's marker in the preview and to see only its reflections in Adjust Individual Reflections. See "Which sources are used".
- **Edit manual lattice**, **Remove manual lattice** and **Remove star** appear beside Enable / Disable when such a source is selected.
- **If the reflections were not found** is a section of its own that opens by itself when a search finds nothing. In it: **Leave out area**, **Clear**, **Use suggested area**, the line that says what is left out, and **Suggest bright nebula to leave out**: see "Bright nebula". **Search harder**, **Add star** and **Manual lattice**: see "When the pattern is faint or not found".

**3  Vanes:** the shadows of the spider vanes (a reflector only). See "Spider-vane shadows".

- **The first line** says where the shadows are, or why none are drawn.
- **Draw vanes by hand** puts a cross on the image that you turn onto the dark lines, when the tool did not find them. **Refit amplitudes** then measures the brightness of the reflections again, and **Keep angles in profile** keeps the angles for the next images. See "Drawing the vanes by hand".
- **Vane shadows**, **Vane width** and **Vane angle** set how dark, how wide and at what angle the shadows are taken to be; **Vanes left/right** and **Vanes up/down** move them inside every reflection.

![Vane shadows at 0 (left) and at 1 (right), in the Removed view: at 1 the shadows are left out of what is removed, so that the correction does not leave dark lines across each disc.](figures/vane-shadows.jpg)

**4  Adjust Individual Reflections:** one reflection at a time, with **Find stacked reflections**, **Fit edges** and **Analyse** above the list. See "Adjusting one reflection".

**5  Background Floor:** keeps the corrected image from getting darker than the empty sky. See "Background floor".

**6  Output** is the row at the bottom of the window: see "Output" below.

### All Reflections at Once

The two sections under **Seldom needed** are for what the steps do not solve. **All Reflections at Once** acts on every reflection together. The detection has measured all of it already.

- **Lattice amount** is how much of the grid of discs is removed: 1 removes what was measured, 0 nothing, 2 twice as much, and below 0 adds the pattern back. It goes from −10 to 10; type a value for fine steps.
- **Ghost amount** is the same for the centre ghost. This and the other ghost sliders are grey while no ghost is removed (see "The reflections around the star").
- **Disc size** makes the discs smaller or larger than measured, for a bright or dark rim left at their edges after correction.
- **Hole size** makes the dark hole in each disc smaller or larger (a reflector only).
- **Soften edges** blurs the edges of what is removed, so that a slight misfit leaves no sharp ring.
- **Shift edges** moves the edges of every disc inward (left) or outward (right): Soften edges sets how gradual an edge is, this sets where it is. On ring-shaped discs the hole's edge moves the same way.
- **Distortion** pulls the outer discs inward (left, barrel) or pushes them outward (right, pincushion) when they do not line up with the image. 0 is what was measured; the line under it says how far the outermost disc moves.
- **Interior:** how the light inside each disc is drawn. **Fitted pattern** learns it from the image, from the other discs of the same kind, and draws the faint light just beyond each disc's edge too; **ramp** is one brightness with a simple slope across each disc. See "Edges and rings".
- **Rings: each reflection's own** also removes the fine rings measured inside each reflection. Off by default; read "Edges and rings" before you tick it.
- **Ghost size**, **Ghost soften edges** and **Centre <-> edge** do for the centre ghost what Disc size and Soften edges do for the discs, and remove more at its centre (left) or at its rim (right).
- **Position:** **Source handle moves** says what dragging the star's marker moves: everything together, or only the marker (to say where the star really is without moving the reflections). The line under it names the handle you clicked. **Reset position** undoes every marker move. **Refit amplitudes** measures the brightness of every reflection again after you moved or resized the pattern, which takes a few seconds.
- **The line under Position** gives the pattern's measured numbers.
- **Reset all controls** puts every setting back to what was measured. The display stretch is not changed.

![Lattice amount at 0 (left) and at 1 (right), in the After view at the Strong stretch.](figures/lattice-amount.jpg)

![Ghost amount at 0 (left) and at 1 (right).](figures/ghost-amount.jpg)

![Disc size at 0.95 (left) and at 1, the measured size (right), in the Leftover view: a disc drawn too small leaves a bright rim.](figures/disc-size.jpg)

![Soften edges at 0 (left) and at 0.10 (right), with the disc size a little off: the softened edge leaves a fainter rim.](figures/soften-edges.jpg)

![Shift edges at −0.10 (left) and at 0, as measured (right), on a reflector's ring-shaped discs, in the Removed view: both edges of each ring move inward by the same distance.](figures/shift-edges.jpg)

![Distortion at −1 (left) and at 0, as measured (right), in the Leftover view: the outer discs are drawn in the wrong place.](figures/distortion.jpg)

![Hole size at 0.90 (left) and at 1 (right), on a reflector's ring-shaped discs, in the Removed view: what is taken out of the image.](figures/hole-size.jpg)

### Geometry

**Geometry** shows the pattern's numbers and corrects where it lies: see "Correcting the pattern's geometry". **Plots...** opens two diagrams of the selected pattern: the search curve (how strongly the search found the pattern at each size it tried, 6 or more being accepted) and a reflection profile (the light of one kind of disc from its middle out past its edge, before and after the correction; flat at zero after the correction is right). **Write values to the console** in that window writes the plot's numbers to the Process Console, to copy into a spreadsheet.

### The status line

The box under the preview says in a sentence or two what was found and what to do next.

**Details**, beside it, opens a box with everything the last search has to say: each pattern with its place and strength, what was tried, notes and warnings. It is closed at first. Press it again to close it; the tool remembers how you left it. "2 notes are under Details" means that there is something worth reading. The lines are explained under "Messages". They are also written to the Process Console's report when you press Apply.

### Output

- **Create a new image** writes the corrected image to a new window, named after yours with `_mlr` added, and leaves yours as it is. **Overwrite** corrects your image itself, as one step in its history, so that PixInsight's Undo takes it back. On a preview, only the preview's rectangle is written.
- **Copy astrometric solution** gives the new image the plate solution of yours, so that you need not solve it again. The correction does not move the stars. It is ticked at first, and grey when your image has no solution or when you overwrite it (an image that is overwritten keeps its own).
- **Mask** also makes a greyscale image of where the reflections are, for use as a mask later. Its list chooses how it is scaled: **normalised** (the reflections from 0 to 1, the brightest at 1), **absolute** (exactly what Apply takes out, in the image's own units) or **geometry** (every reflection at full strength, showing only where they are).
- **Pattern-offset grid** also makes a picture of how far the pattern is shifted across the frame: its distortion.
- **Keep open after Apply:** see "Taking a correction back".
- When the image has a mask, a line here says that the tool corrects every pixel whatever the mask.

### The buttons at the bottom

- **The triangle** at the far left: drag it onto the workspace to make a process icon of these settings (see "Process icons, batches and the history").
- **The documentation icon**, the page beside the triangle, does the same as **Help**.
- **Load settings...** brings back the adjustments of your last session, or of a process icon of this tool on the workspace (see "What the tool remembers").
- **Reset to defaults** puts every option back to what it was the first time you ran the tool: the telescope on Auto, no WBPP log, no other filters, no areas left out, no adjustments, the display and the output as shipped. It also forgets the last session, and the telescope and the focal ratio remembered for this telescope. It asks first. The reflections that were found stay in view until you press **Detect again**. Your saved telescope profiles, the survey pictures and the run log's switch stay.
- **Run log (on)...** or **Run log (off)...** shows where the run logs are kept, and turns them on or off (see "The run log"). The button says which of the two it is.
- **Report a problem...** makes one file with everything that is needed to look into a problem. You attach it to a message yourself (see "Report a problem").
- **Version** is the number of the copy you are running, also in the window's title. Every new copy has the next number. A report holds it.
- **Help** opens the tool's documentation in PixInsight's documentation window: the quick start first, then this guide. When the documentation is not installed (a version installed by hand), and while a search is running, it opens the quick start alone, in a window of its own; a running search goes on meanwhile. Either way, close that window to go on in the tool: PixInsight does not let two windows of a script work at the same time.
- **Undo Apply** takes the last Apply back, when Keep open after Apply is ticked.
- **Apply** writes the correction as the preview shows it, then closes the dialog (unless Keep open after Apply is ticked).
- **Close** closes without changing the image (or, after an Apply, leaves it as Apply wrote it).

### Keys and the mouse

- **In the preview:** the wheel zooms, dragging moves the image, a double-click shows the whole image. Drag a marker (with Markers on) to move it.
- **Arrow keys** move the selected marker, reflection or circle by 1 image pixel, by 10 with Shift held and by 0.1 with Ctrl held, at any zoom. **Escape** takes back a move you have not confirmed, or cancels a drag.
- **Alt and drag** draws the background floor's rectangle; **Alt + Shift and drag** draws an area to leave out of the search, and **Alt + Shift + click** removes one.
- Manual lattice has keys of its own: see "Drawing the pattern yourself".

## The outputs

**The corrected image.** With **Create a new image**, a new 32-bit window named after yours with `_mlr` added; with **Overwrite**, your image itself, as one step in its history. Either way the image is written exactly as the After view shows it.

**What it records.** The corrected image carries a few properties of its own, which PixInsight keeps in an XISF file: `MLR:Version` (the tool's version), `MLR:Sources` (each source with its position and how it was found), `MLR:Geometry` (each pattern's measured numbers), `MLR:Flags` (what the tool concluded about the image, such as mixed pier sides), `MLR:Ghost`, `MLR:Adjust` (every setting you used) and, when Analyse describes the image as written, `MLR:Reflections`. The history step of an Overwrite holds every setting too.

**The mask** (when ticked): a new window named after yours with `_mlr_mask`, in the scaling chosen beside the box. It also records how it was scaled (`MLR:MaskMode`, `MLR:MaskScale`).

**The pattern-offset grid** (when ticked): a picture named after yours with `_mlr_grid`, 2048 pixels on its long side: a grey reference grid, the grid as the pattern lies on the sensor in colour, the measured offsets as arrows, the sources as crosses and a caption. It is a picture for you to look at, not data.

**The report.** The Process Console gets a report of each run: the sources, each pattern with its numbers, the centre ghosts, the warnings, and what was written.

## Pier sides and meridian flips

### What a meridian flip does to the reflections

The reflection pattern is the grid of faint, often donut-shaped discs around a bright star, plus the larger centre ghost. It is tied to your camera and to the star, not to the sky. It usually sits a little off-centre from the star. How far off, and in which direction, depends on where the star falls on the sensor and on the slight tilt of the filter or the camera window.

On a German equatorial mount, a meridian flip turns the camera upside down relative to the sky. After the flip, the pattern's offset from the star points the other way.

When you register and stack your frames, the stars line up, but the patterns from the two pier sides do not. A master that mixes both sides therefore holds the pattern twice, shifted a few tens of pixels apart. Each copy is fainter than one side alone would be, because it carries only that side's share of the frames. Where the two copies overlap, the edges of the discs look soft or doubled.

A filter wheel that re-seats slightly between frames does the same on a smaller scale, leaving a few copies close together.

### How the tool handles it

1. **It checks the stacking log, then the image's history.** If you gave it WBPP's log (see "The stacking log" below), the log says which frames were turned upside down and how much each one counts. Otherwise, if the master's processing history lists the frames that went into it and they are still on disk, the tool reads their pier side and rotator angle from their headers. If it cannot tell, the status line says so.
2. **It fits one pattern first.** If the frames came from both pier sides, or if the edges of the discs are wider than a single exposure would give, it tries again with copies.
3. **It tries copies of the same pattern:** two, then up to three. They have the same size and the same relative brightness, but each sits at its own position and has its own share of the light. For a meridian flip, it predicts where the second copy should be from the first: on the other side of the star.
4. **It keeps the copies only when they clearly do better.** They must fit much better than a single pattern and leave sharp edges. The shift between them must be a plain shift, and each copy must carry a sensible share of the light.
   - If they do, every copy is removed, and the pattern overlay outlines all of them.
   - If they do not, the tool removes a single pattern with softened edges. That takes out most of the pattern but can leave faint rings at the disc edges.

The tool does not look for copies in a single exposure, which has only one pattern position. It also does not look for them in a master registered with a non-rigid method such as DynamicAlignment, where the shift between copies is not a clean one.

### What the messages mean

| Message | What it means |
|---|---|
| "this master mixes sky orientations (n : m subs) …" | The history shows frames from both pier sides, n from one and m from the other. Expect the pattern twice. |
| "… (n : m subs, shares a : b by weight, from the stacking log)" | The same, read from WBPP's log. The shares are how much each side counts in the master, by the integration weights. |
| "whether this master mixes sky orientations (pier sides) is not known" | The history does not list the frames, so the tool cannot tell. It still tries copies if the disc edges look too wide. When the message ends "read the WBPP log to tell", the master was stacked by WBPP but its frames can no longer be read: give it the log. |
| "the camera was turned by up to X degrees between subs …" | The log shows a rotation between nights other than a meridian flip. The pattern is in the master at several angles and is removed as one. |
| "the pattern sits at 2 positions in this master; all are removed" | Copies were found and every copy is removed. The message also gives how far apart they are and each one's share. |
| "copies of the pattern were looked for: … not accepted" | Copies did not clearly beat a single pattern. One pattern with softened edges is removed instead. |

### Getting the cleanest result

- **Keep the exposures and read WBPP's log.** While the calibrated or registered exposures are still on your computer, **Find stacked reflections** sees in the exposures themselves where the reflections were, and removes all of them from the one master (see "Stacked reflections").
- **Without the exposures, integrate each pier side separately** (with a rotator that was turned between nights: each camera angle on the sky). Run the tool on each of the two masters, then combine the corrected masters. Each one then holds a single, sharp pattern.
- **Keep the processing history.** It is how the tool learns which pier side each frame came from.
- **Avoid non-rigid registration** (WBPP's distortion correction, or DynamicAlignment) before running the tool. It bends the pattern so that it no longer matches the model.

Removing the pattern from each frame before stacking would handle meridian flips completely. That workflow is planned for a later version.

## The stacking log

Read WBPP's log whenever you have it. WBPP writes one for every run, in the `logs` folder beside the `master` folder. That log records how each frame was registered and how much it counted in the master. The tool can read it:

1. In the dialog, press **Read WBPP log…** on the Stacking log row and choose the log of the run that made this master. The file dialog starts in the `logs` folder when it finds one.
2. The tool checks that the log belongs to this image: the same frames, in the same order, with the same weights as in the image's history. (The history of a master from an earlier WBPP may hold the weights alone; they are then compared.) **A log of another run, target or filter is refused: a window says so and why,** and the row reads "not this image". The search then goes on without a log.
3. When it is accepted, the row shows the number of frames, how many were turned by a half turn, their shares by weight, and the kind of registration. Press **Detect again** to use it. **Forget** stops using it.

**Frames from an earlier run.** WBPP does not register a frame again that it registered in an earlier run, and then this run's log does not say how the frame was turned. When only a few frames are missing (those in the log hold nine tenths of the weight or more), the log is used, and the row says how many are "not known". When more are missing the row reads "not complete", and the search goes on without a log.

**The next time you start the tool, it reads the same log again,** so you choose it once for all the filters of a run. When it is not the log of the image you are working on, the status line says so and it is not used.

**WBPP's process log.** Older versions of WBPP left a second text in the `logs` folder, named `ProcessLogger.txt` (sometimes with a date before the name). It is a summary: how many frames of each filter were used, over how many nights, and how outliers were rejected. The tool reads it and checks that it is of this image. But it does not say which frames were turned by a meridian flip nor how much each one counted, so the search runs as without a log. The row then reads, for example, "84 exposures, 3 nights; not which were turned". The full log of the same run has all of it: a file in the same folder, named by date and time with the ending `.log`. Take that one if you still have it. **Find stacked reflections** works without any log.

What the full log changes:

- **Pier sides** come from the log first. It is more reliable than the frames' headers, which can be wrong when a camera rotator turned between nights.
- **The shares** of the two pier sides are by integration weight, not by the count of frames. A side whose frames were weighted down counts for less.
- **Registration with distortion correction** is noticed, and the master is then treated as warped.
- **Stacked reflections:** when the log shows two camera orientations, the status line points to **Find stacked reflections**, and what that finds is compared with the log.
- **The exposures:** the log also says where the exposures are and how each was laid on the master. While they are still on your computer, **Find stacked reflections** reads them (see "With the exposures" there). The tool finds them where WBPP left them, or in the same folders beside the log or the image when the whole session was moved.
- **The report** gains a few lines: the frames and their weights, the registration, the two orientations, how far the frames were turned about the star (which smears the reflections along their rings), the local normalization and the rejection.

When the reflections lie at one place in all exposures, the log changes only what is reported. You cannot see that beforehand, and the pattern can move without a meridian flip too, so it is worth reading every time.

What is kept: of the log's content only numbers (counts, shares, angles) and fixed words, and the process icon carries only those. It uses them again only on the image they were read for. Where the log is on your disk is remembered in PixInsight's settings, so that it can be read again; it goes nowhere else.

## Other filters

Give the tool the masters of all your filters whenever you have them. On a bright nebula the reflections are hard to measure, because the nebula is much brighter and has edges of its own. The other masters show what is nebula: the nebula is in all of them, while the reflections lie at other places and have other sizes in each. From the other masters it works out the nebula of this one, sets it aside, and measures the pattern on what is left.

1. Open all the other masters in PixInsight before you start the tool. They must be registered to this one and have the same size, as WBPP writes them, and be linear.
2. Start the tool, or press **Detect again**. It uses them by itself. The first time, the stars are taken out of a copy of each image (by the tool chosen beside **Starless**), which takes some seconds for each. These copies are kept for 30 days, so the next time, and for the next filter, this is quick (see "What is kept on your computer"). The status line then names the images the nebula was worked out from. The edges of the reflections are fitted on the image without the nebula too.

**How the tool chooses.** Of the images that are open it takes every one that shows this field (by the plate solution, else by the coordinates or the target's name in the header, else by its folder) through a filter that it knows and that is not too near in colour to this image's own. Of several images through one filter it takes a linear one. Of the public surveys it takes the narrowband pictures of the Northern Sky Narrowband Survey (Hα, OIII, SII and the starlight between the lines), and for an Hα, NII or SII image the red photographic plate as well. In the detection it then compares each picture with your image: one whose structure is less than 10 % like your image's shows something else and is left out. When all of them together tell too little of your nebula, the image is searched as it is first.

**To choose yourself,** press **Choose images...**. The window lists your open images and the public survey pictures of the field, with ticks at those the tool uses. After a detection each one says how much of your nebula it shows; its tooltip gives the number. Change the ticks and press **Use**, then **Detect again**: from then on your choice counts, all of it, until you press **Reset**, which gives the choice back to the tool.

**More is not better.** A picture that shows your nebula helps, one that does not only adds errors: on a test master with faint reflections, the near infrared and the dust picture together hid the pattern that was found without them. This is why the window leaves them without a tick.

**The next time, the tool opens them by itself.** The images you used are remembered, and at the next start they are opened from their files, not shown, and closed again at the end. (Those that you have open already are used as they are and stay open.) Before they are used, each one is looked at again for the image you are working on now. It is left out when:

- it is this image itself, or was made from it, such as a continuum-subtracted Hα made from this Hα master: the reflections are in it too, and the tool would take them for nebula. It recognizes such an image by its noise, which is this image's own;
- its colour is too near this image's own (within 10 %), because its reflections would then lie on the ones to be removed. SII and Hα are that near to each other;
- it shows another field, or is not registered to this image;
- its file is not there any more.

The status line names those that were left out, and why. An image left out for its colour is still remembered and serves for the next filter. When you had chosen the pictures yourself, your choice comes back on the same image; on another image the tool chooses again. **Reset to defaults**, at the bottom of the window, lets all of them go.

Good to know:

- **The reflections' light is measured twice.** The other images can imitate a part of the reflections as well, and would take it for nebula. So once the pattern is found, the nebula is worked out again without it, and the light of the reflections is measured again.
- **Your image keeps its nebula.** The nebula is set aside only while the pattern is measured. The correction is taken off the image as it is, and the other images are only read.
- **Which filters help most:** two broadband filters, one of which passes this filter's light (Green or Blue for OIII, Red for Hα and SII), and a narrowband of another colour (Hα for OIII, OIII for Hα and SII).
- **Hα and SII are too near each other in colour.** Their reflections lie almost on top of each other, so each would take the other's away. The tool does not use such an image, and the window says why.
- **A star removal tool helps.** Without one the brightest parts of the stars are left out instead; that works less well, and a weak pattern may not be found.
- **Reflections in the other images** are taken out first, by themselves, so that they do not come into your image as dark copies. The status line names the images where they were found. Where none were found, the image is used as it is; a master you have already corrected with this tool then helps more.
- **When the other images tell little of the nebula,** the status line says why: either one of them does not have its stars at the same places (it shows another field, or is not registered), or they match and there is little nebula to tell.
- A process icon keeps the images' names. When it runs, those images must be open under the same names; one that is missing is left out, and the console says so.

### Pictures from another telescope or a sky survey

A picture of the same field taken with another telescope helps as much as another filter, and often more: it shows the same nebula and has none of these reflections. It is the best help when you have only one or two filters. The most useful picture is a narrowband one of the same line (Hα for your Hα master).

**The tool gets survey pictures by itself.** With **Use survey pictures automatically** ticked (it is at first), a detection takes pictures of your image's field from the public sky surveys, uses them and closes them again. It asks the CDS, the astronomical data centre in Strasbourg, for them (see Privacy below). You see no window; when they were used, the status line says that the nebula was worked out from them. The first image of a field waits up to about a minute for the download, the next ones do not wait.

- **North of declination −15°** the tool has a narrowband survey (Hα, OIII, SII, and the starlight between the lines). It is used from the start when a star removal tool is installed, and for an Hα, NII or SII image the red plate with it.
- **Elsewhere, or without a star removal tool,** your image is searched as it is first. The surveys are used only when nothing was found, because there they are a weaker help than your own other filters.
- **When the surveys show little of what your image shows,** they are not used.

**When your image is not plate solved,** the tool finds its place on the sky first: PixInsight's own solver, the one of the ImageSolver script, works on a hidden copy, with its default settings. This takes some seconds, once in a session. Your image itself is not changed; a corrected image that is written as a new window gets the solution, when **Copy astrometric solution** is ticked. The solver starts from what the image's header says: the coordinates, the focal length and the pixel size, or an index file for solving without them, when you have set one up in PixInsight's Gaia process. It compares the stars with the Gaia databases of that process or, when there are none on your computer, with the VizieR service on the internet. When it does not succeed, the status line says why, and the detection goes on without survey pictures. Solve the image yourself then (Script > Astrometry > ImageSolver) and start the script again.

When there is no connection, the detection goes on without them. Untick the box to turn this off; it stays off until you tick it again.

To choose the surveys yourself, tick them in the window of **Choose images...**; the detection then gets those and no others.

**Pictures of your own, by another telescope.** The picture must be plate solved (the **ImageSolver** script does this; survey pictures already are). Your own image is solved by the tool when it is not (see above). They need not have the same size, scale or orientation, but the picture must cover your whole image.

1. Press **Choose images...** on the **Other filters** row.
2. Press **Open files...** and choose it: it is opened and ticked. (One that is open already is in the list.)
3. Press **Use**, then **Detect again**.

Good to know:

- **Keep your own filters ticked too.** Masters of the field through your other filters tell the nebula from the reflections better than any survey: on a test image 21 % of the nebula's structure was left with them, 36 % with the survey alone.
- **The survey pictures look coarse, and that is all right.** The tool asks for the narrowband survey at its full resolution. The photographic plates exist finer than it asks for, but a test with finer ones made no difference to the correction.
- **The narrowband survey covers the northern sky,** down to a declination of about −15°. Farther south there are only photographic plates and an infrared picture, which help less.
- **The pictures are only used to measure the nebula.** Nothing of them is copied into your image.
- **Credits:** the narrowband pictures are from the Northern Sky Narrowband Survey (NSNS, simg.de), licensed for non-commercial use (CC BY-NC-SA 4.0). The plates are from the Digitized Sky Survey (DSS2), the infrared picture from NASA's WISE. The cut-outs come from the CDS in Strasbourg.
- **When a picture does not come,** the detection goes on with those that came, and **Details** says why. The next detection asks for it again. **Cancel detection** ends a download too.
- **You download a picture only once.** The pictures are kept on your computer, and the next image of the same field takes them from there (see "What is kept on your computer").
- **Clear,** beside the box, and **Clear survey pictures** in the window of the other filters delete these files, close the pictures that are open and stop using them. The box stays as it is: while it is ticked, the next detection downloads new ones when they can help. Untick it to go without.
- **If the service moves:** the pictures come from the CDS in Strasbourg. When its address or a survey's name changes, **Source...** in the same window lets you type the new one. **As shipped** puts the original back.
- **Privacy:** the request goes to the CDS in Strasbourg (alasky.cds.unistra.fr), or to the address you set under **Source...**; the box's tooltip names the one that is set. It holds the position and the size of your field and the name of the survey, nothing else. Like every web server, the service sees your computer's internet address. Nothing is asked for when **Use survey pictures automatically** is not ticked and you have ticked none of them yourself.

## When the pattern is faint or not found

### Telescope

The shape of the reflections depends on your telescope. A refractor gives filled discs. A reflector with a central obstruction (a Newtonian, a Ritchey-Chrétien or a corrected Dall-Kirkham) gives rings, with a hole the size of the obstruction.

The tool reads the telescope from the image's header when it can. When it cannot, it works the shape out from the image itself and says so in the status line. If you know your telescope, set it in the **Telescope** row: Refractor, or Reflector with the obstruction (its diameter as a percentage of the aperture's). Then press **Detect again**. That saves a little time and removes any doubt.

With a telescope profile the field beside it shows the profile's obstruction, and you can change it there. What you type counts for this image; the profile keeps its own value until you press **Save...** and save to it. Choosing the telescope in the list again brings its own value back. The field is empty when the telescope has no central obstruction (a refractor), and on **Auto** while it is not known.

The same row has the **focal ratio** (f/): the one the next search will use. The word beside it says where it comes from:

| Beside the field | Where the focal ratio comes from |
|---|---|
| (nothing) | The image's header, or you typed it. |
| **profile** | The telescope profile: the image's focal length (without one, the profile's) divided by the profile's aperture, or a pattern saved in the profile. |
| **by name** | The telescope's name and focal length in the header, for well-known telescopes (Celestron EdgeHD and RASA, PlaneWave CDK, Takahashi and others). |
| **remembered** | You typed it before for this telescope. |
| **needed** | Nothing gives it, and the field is empty. Type it and press **Detect again**. |

When the image's header has a focal ratio of its own, that one is used, with a profile too. What you type counts for this image. Choosing the telescope in the Profile list again brings the profile's value back, and so does emptying the field. A process icon made in the dialog carries the values you typed or chose in the Telescope row.

### The focal ratio

When neither the image nor the telescope profile gives the focal ratio, and none is remembered for the telescope, a small window asks for it: as soon as you choose such a profile, or else when the search starts. Type the focal length divided by the aperture, for example 7.95. The value goes into the Telescope row and is remembered for that telescope (by the telescope name and focal length in the header). **Not now**, or **Search without it**, goes on without the focal ratio; the window then asks again only when you change the telescope. To keep the value in the profile itself, press **Profiles...** and give the telescope's aperture and focal length.

Without the focal ratio the search tries several sizes for the reflections, one after another. That takes longer, and the size it settles on is measured on the reflections themselves. Type the focal ratio in the Telescope row and press **Detect again** when you know it: the search is quicker and surer. A process icon run on its own never asks; it uses the remembered value and, without one, writes a warning to the console.

### Which sources are used

The list of sources shows everything the tool looked at, whether its reflections are removed or not. The column **Used** says which: a **green check** means that a pattern of reflections was found around this star and is removed, a **red X** that nothing is removed around it. Select a row with a red X, and a few words beside the button under the list say why:

| Beside the button | What it means |
|---|---|
| **too weak** | A possible pattern was found, but it does not stand out clearly enough from what chance would give, or only one or two of its reflections show. It stays in the image. |
| **star too faint** | A pattern was found that this star is too faint to cause (see below). It stays in the image. |
| **no reflections found** | A bright star without reflections, as far as the tool can see. Up to six of them are listed. |
| **disabled by you** | You disabled it. Its reflections stay in the image. |

**The selected star is marked in the preview** with an X: green when its reflections are removed, red when they are not. The X moves when you select another row. It is one of the markers: untick **Markers** above the picture to hide it.

Select a row, and the button under the list names what it does: **Disable S1**, or **Enable S2**.

- **Disable** leaves a source's reflections in the image, for example when the tool accepted a pattern that is not there. The row stays in the list, and **Enable** brings it back. The other sources are not fitted again; only the smooth light inside the reflections is measured again, which takes a few seconds.
- **Enable** removes a pattern that was too weak to be removed by itself. A single short exposure, or a faint star, can leave a real pattern just below the threshold. The preview shows the outlines of a possible pattern in dashed amber while its row is selected: enable it when they sit on reflections you can see (use a strong stretch, and turn on the pattern overlay). The edges of its reflections are then fitted by themselves.
- **Enable on a star without reflections** (no reflections found) lets the tool look for them around that star first, as **Add star** does. That takes under a minute on a mono image and a few minutes on a colour one.
- Selecting a source shows only its own reflections in **Adjust Individual Reflections**.
- What you enabled and disabled is saved with your settings and in a process icon, which repeats it on the same image. **Detect again** keeps it, by the source's position.

**What "found" means in a colour image.** On a debayered colour image a pattern is found only when at least one colour channel shows it by itself (on a camera with an IR-cut window that is red), and when it still stands out against the same pattern turned aside with each of the two measured on its own terms. A pattern that misses either is not removed and not counted as found: the status line gives the reason ("no colour channel shows it by itself", or "its score is 2.5 times the turned pattern's when each is weighed by itself; 3 is needed"), the search goes on, and the pattern is listed as **too weak** if nothing else is found. On empty test images such patterns were chance alignments of noise.

**What "found" means in a mono image.** One or two bright patches of nebula can lie on the grid by chance. So the tool also looks at the reflections one by one, each against the sky around it, and the strongest one does not count. When too few of them show, nothing is removed, the reason reads "too few of its reflections show by themselves", and the pattern is listed as **too weak**. A real pattern can end there too, when only one or two of its reflections are inside the image: look at the outlines in the preview, and press **Enable** if they lie on reflections you can see.

### Search harder

**Search harder** runs the search again with a finer, slower pass. It can confirm a pattern that the normal search left just below the threshold. When nothing is found, it also runs the longer search (below), however long that takes; what that finds is listed as a source that is not used, and shown; it is not removed. On a large image it can take several minutes. Your adjustments are kept.

### Bright nebula

Bright nebula over a large part of the image can outweigh the faint reflections, and then nothing is found. When that happens the tool marks the brightest nebula as a suggestion: dashed light blue rectangles in the preview (with the Markers on), labelled "Suggested area to leave out", and a status line that says how much of the image it covers. Nothing is left out yet. Press **Use suggested area** to leave it out of the search (the dashed rectangles become solid ones, which you can remove one by one), then **Detect again**. If that search still finds nothing, the status line says so and suggests marking the pattern by hand; **Clear** removes the areas and shows the suggestion again. The reflections are still removed over the nebula; the area only keeps the nebula out of the measurement. The suggestion can be switched off with **Suggest bright nebula to leave out**, in the section **If the reflections were not found**.

The tool does not leave the suggested area out by itself: on test images with nebula and no reflections, doing so found patterns that were not there.

You can also leave an area out yourself. Press **Leave out area** and drag a rectangle over the nebula in the preview, or hold **Alt + Shift** and drag at any time (Alt alone draws the background floor's area). Each rectangle is drawn in light blue, and the label beside the buttons gives how many there are and how much of the image they cover. Then press **Detect again**. Up to eight rectangles can be drawn; **Alt + Shift + click** inside one removes it, and **Clear** removes them all. Escape cancels a drag.

- Draw over the bright nebula only, not over the star or the reflections near it: a ring of reflections that lies entirely inside the areas cannot be measured. The status line says when that happened ("1 class lies in the left-out area and was not measured"); that ring is then not removed.
- The areas are kept by **Reset all controls**, and saved in a process icon, which uses them only on an image of the same size.

### The longer search

When nothing at all is found, **Search harder** also runs a slower search that fits a sky of its own (a level and a slope) under each reflection. Faint reflections on an uneven background, such as a broad nebula glow or a gradient, can stand out only that way. The status line says so after a search that found nothing: "[Search harder] searches again with a finer pass and, when that finds nothing, a longer search with a sky fitted under each reflection (about 2 min in all, longer if a finer pass finds something to refine); what the longer search finds is shown, not removed." The time is for the whole of Search harder: the search again, its finer passes and the longer search, estimated from how much work the search just made did (the tool reads no clock) on one reference computer, so yours may be faster or slower; a finer pass that finds something to refine can take several times its share.

The longer search never removes anything by itself: a sky under each reflection also makes chance patterns look stronger, and on test images with no pattern at all it found one now and then. What it finds is shown instead: the status line says "A longer search found a possible pattern", with its score, and the pattern overlay draws it in dashed amber. If those outlines sit on reflections you can see, select its row in the list of sources and press **Enable**; **Disable** undoes it. When the longer search finds nothing either, the status line says so, and marking the pattern by hand (below) is the way left.

### Single exposures

One exposure is often enough. In a 600 s exposure of a bright star, the pattern was found well clear of the threshold. Faint stars and short exposures give weaker patterns. Stacking more exposures, or **Search harder**, helps most there.

### Drawing the pattern yourself (Manual lattice)

When you can see the reflections but the tool did not find them, or put them in the wrong place, draw them. You click the star, put a circle on up to four reflections and, if you see one, a circle on the round ghost about the star; the tool works out the whole pattern from them. When nothing was found, the status line says so and points to this button.

The reflections lie in rings around the star: the ones nearest the star are ring 1, the next ones out along the same line are ring 2, and so on; the tool works out which ring each of your circles is in from its place and its size, and shows it.

#### Step by step

1. **Press Manual lattice** (step 2, in the section **If the reflections were not found**). It is greyed until a search has finished. A banner in the preview's top left corner now says what to do next, and a bar under the preview holds the controls. Zoom and stretch the preview so that you see the reflections well; the wheel and dragging pan and zoom as always.
2. **Choose the optic:** **Refractor** (the reflections are filled discs) or **Reflector** (they are rings with a dark hole). It starts at the Telescope line's value. **Profile** picks a saved telescope, which sets the optic, the size of the hole and the vanes for you. **Vanes** is ticked for a reflector: the tool then also looks for the spider vanes' straight shadows. Untick it for a reflector without vanes.
3. **Click the star** that causes the reflections. The tool finds its exact centre and puts an **x** on it. If it cannot measure a star there (a star-removed image, say), the x stays where you clicked, drawn dashed; the arrow keys move it. Click again to choose another star.
4. **Press Add Reflection, then click the middle of one round reflection.** A circle appears there at about the size the reflection should have. Fit it to the reflection:
   - **Move it:** drag it, or use the arrow keys (1 pixel; Shift 10 pixels; Ctrl 0.1 pixel).
   - **Size it:** **+** and **−** (the `=` and `-` keys on the main row, or the keypad's + and −) make it 2 % larger or smaller; with Ctrl, 1 pixel.
   - **The hole** (a reflector): Shift with + and −, or the `]` and `[` keys.
   - The circle's label shows its ring ("ring 1", "ring 2"; "ring 2?" when the tool is not sure). **Ring** in the bar sets it by hand (or the keys 1 to 4; 0 gives it back to the tool).
5. **Press Done** (or Enter) when the circle sits on the reflection. An outline of the whole pattern follows your circles.
6. **Add more reflections the same way**, up to four. One is enough to fit; two or more, on both sides of the star or farther out, place the pattern better. A reflection in the second ring is fine: the tool sees from its size and distance that it is ring 2.
7. **If a round ghost sits on or beside the star,** press **Add Ghost** and draw it the same way. It is removed with the pattern, and it helps place the pattern's middle when your reflections are all on one side of the star. Leave it out if you see none. To change it later, click its dotted line, then drag it or size it with **+** and **−**. **Redraw Ghost** draws it from the start: the old one stays in grey until you click the new middle, and Escape keeps it. **Remove Ghost** takes it away.
8. **Press Fit Manual Lattice** (or Enter). It takes about half a minute on a mono image and a few minutes on a colour one.
9. **Check the outline against the reflections, then press Apply.**

#### More about drawing

- **Selecting and changing a circle:** click a circle to select it again; then move it, size it or press Delete to remove it. Backspace (or **Undo last**) removes the circle placed last; **Clear** removes every circle and starts again (the star stays).
- **Escape:** during a drag, it puts the circle back; after Add Reflection or Add Ghost, it stops waiting for the click; with a circle selected, it finishes the circle (as Done); otherwise it leaves Manual lattice.
- **The size keys and zoom:** while a circle is selected, + and − size it; with nothing selected they zoom the preview as always.
- **Where the middle of the pattern is:** the pattern's middle is drawn as a small ring with a dot. Reflections on one side of the star cannot show where the middle is, so the tool takes it from the ghost you drew, or the round ghost it measures about the star, or a pattern already fitted and saved for this camera and telescope (on any filter), or else from the star; the banner says which. If the outline sits off the reflections, press **Set the middle** and click where the middle is (select it and press Delete to give the choice back to the tool).
- **What the banner warns about:** a circle that does not line up with the star along the sensor's rows, columns or diagonals is drawn red, and Fit waits until it is moved; circles much larger or smaller than the focal ratio gives ("check the size, or the focal ratio"); a ring the tool is not sure of ("add a reflection farther out, or set Ring"). A circle drawn on the star itself is the ghost: remove it and use Add Ghost.
- **No focal ratio:** when neither the image nor the Telescope line gives the focal ratio, the tool takes it from the size of your circles. Size them with care then.
- **Leaving without fitting:** **Cancel manual lattice** (or Escape) keeps what you drew while the dialog is open: press Manual lattice again to go on with it.
- **When the fit wanders off:** in bright nebula the fit can follow the nebula instead of the reflections. When it ends away from your circles and is weak, or the reflections do not show there when each is measured by itself, it is made once more with a separate patch of sky under each reflection, which stops it following the nebula; the status line then says "Fitted with a sky under each reflection". If that fit also ends far away, your circles are used as placed.
- **The Telescope line** shows the optic you chose after the fit, so that Detect again starts from it.

A pattern drawn this way is **always removed**. The status line says how strongly the fit measured it; when that is weak, it says so and suggests **Lattice amount** if too much or too little is removed. If the fit is too faint to place the pattern, your circles are used as placed. On a colour image the pattern is removed only from the channels that show it (on a camera with an IR-cut window, red). A ghost you drew is removed with it, as its centre reflection ("drawn by hand" in the status line); drawing one turns **Ghost correction** on, and unticking that box leaves it in the image again.

Select the source in the list of sources to **Edit manual lattice** (your circles come back as you drew them) or **Remove manual lattice** (which brings back what the tool found by itself). The drawing is saved in a process icon. Run on the same image, the icon repeats the correction exactly; on another image a drawn pattern is used only if that image confirms it, and the console says when it was not used.

### Add star

The search tries the brightest stars of the image. When the reflections you can see belong to a star it did not try, press **Add star** (step 2, in the section **If the reflections were not found**) and click that star in the preview. A click near one of the small crosses takes that star; a click elsewhere takes the star measured where you clicked. Escape, or **Cancel**, leaves without adding one.

The tool then searches about that star exactly as it searches about the stars it tries itself, and with the same rule: the pattern is removed only if it stands out clearly. That takes as long as one star of the detection: under a minute on a mono image, a few minutes on a colour one.

- **Found:** the star joins the list of sources as "star (added)", its pattern is removed like any other, and the edges of its reflections are fitted. When the star is too faint to cause that pattern, the status line warns you (see "A pattern about a star that is too faint to cause it").
- **Not found:** the status line gives the strength of the best pattern about it. Its row has a red X, with **too weak** beside the button: **Enable** removes that pattern all the same, and **Manual lattice** lets you draw where it is.
- **Refused**, with the reason in the status line: a star that is already a source, a click where there is no star, or a patch left by star removal (use Manual lattice there). At most four stars can be added.

Select an added star in the list of sources and press **Remove star** to take it out again; the result is then what the tool found by itself. Added stars are kept by **Reset** and saved in a process icon, which searches about them again when it runs.

### A pattern about a star that is too faint to cause it

A reflection cannot hold more light than the star that causes it. When the tool finds a pattern about a star, it compares the light in the pattern with the light of the star. When the pattern would hold more than twice the star's light, that star cannot be its cause. If nothing else near the pattern's middle could be the cause either (a brighter star, the glow of a star just outside the frame, or a patch left by star removal), the pattern is **not removed**, and the status line names the star:

"Found a pattern about the star at (3803, 203), but that star is too faint to cause it (the pattern would hold 11 times the star's light): not removed."

Such a pattern is usually not there at all: nebula or a gradient that happens to line up with the grid the tool looks for. On one test image, removing it would have changed 85 % of the image.

- **If you can see the reflections** (turn on the pattern overlay and use a strong stretch): its row in the list of sources has a red X, with **star too faint** beside the button. Select it and press **Enable** to remove it all the same. **Manual lattice** on the reflections always works.
- **When the real cause is a star you cannot see** (outside the frame, or removed without leaving a patch): the part of the search that needs no star can still find a strong pattern. Then it is removed, its source is shown as "source estimated" (drag its marker to the right place), and the line about the faint star goes.
- **Add star** on that star still fits and removes its pattern, because you chose the star. The status line then warns: "! The star you added at (x, y) is too faint to cause the pattern found about it (it would hold n times the star's light). Check the preview before Apply."

The console report lists such a pattern with its numbers ("Pattern not removed (no source): …"), and a process icon run without the dialog prints the same line as a warning.

## Correcting the pattern's geometry

The **Geometry** section shows what the tool measured for a pattern and lets you correct it where the outline does not sit on the reflections. It opens in place of the other sections. **Pattern** chooses the star.

- **Dragging in the preview:** with the section open, each pattern shows markers. Drag the **diamond** on a reflection of the first ring to make the whole pattern larger or smaller, and the diamond on a reflection farther out to spread the outer rings (on a narrowband image, to bend them: Distortion). Drag the **small square** on the edge of a first-ring reflection to change the size of every reflection. Drag the **+** to move the pattern; a pattern stacked from both pier sides has a **circle** for each copy. While you drag, only an outline follows the mouse; the correction is drawn again when you let go.
- **Typing:** Scale, Ring spread, Disc radius, Distortion, Centre and the copies' offsets can be typed. Beside each is what the tool measured.
- **Refit amplitudes** measures the brightness of every ring again with the pattern where you have put it. Nothing else is measured again. After a later change the status line says that the brightness was measured before it; press Refit amplitudes again before Apply if a process icon must repeat the result exactly.
- **Fit from here** lets the tool measure the pattern again, starting from where you put it: it opens Manual lattice with circles on two or three reflections; check them and press **Fit Manual Lattice**. The pattern then counts as drawn by hand and is always removed.
- **Reset geometry** puts the pattern back as it was measured (its position is reset under All Reflections at Once).

The text box under the fields lists the rings: how far they lie from the middle and how bright each one is, with its uncertainty. A ring whose brightness is only a few times its uncertainty is barely there.

## Telescope profiles

A telescope profile remembers a pattern that was found on one image, so that the next image from the same telescope, camera and filter starts its search from it. The search still runs in full: a saved pattern only tells it where to look first, and it is never removed just because it was saved.

The **Profile** line, under the Telescope line, and the two buttons under it hold all of it.

- **Which profile is used:** with **Telescope** on **Auto**, the tool picks the telescope by the camera and the focal length in the image's header, and the line reads "matched". Choose another in the list, or **None**, and press **Detect again**; the Telescope line then reads **Profile**, with that telescope's own obstruction, which you can change there for this image. The choice is remembered for this telescope until you set the Telescope line back to **Auto**. A process icon remembers it too.
- **Save...** opens a window that shows what will be kept: the pattern as you see it drawn (your corrections in the Geometry section included), where it lay from the star, and the centre ghost. Choose the telescope (the one the tool matched is selected) or **New telescope...** and give it a name. The window also asks whether the telescope has vanes and at which angles, filled in from what this image shows, from the vanes you drew by hand, or from the profile; they are kept for all of the telescope's filters. Nothing is saved until you press **Save**. Patterns are kept per filter and binning; saving again for the same filter replaces the earlier one.
- **What it changes next time:** the search starts from the saved scale; when the image says nothing about the focal ratio, the saved pattern supplies it (the Telescope row then reads "profile"); the telescope's vane angles (else those saved with a pattern, from another filter's when this filter has none) and the ghost's place are where the search looks first. A pattern saved for another pixel size is not used, and an offset saved on one side of the meridian is not used on the other.
- **Telescope profile** (in the Geometry section) shows which telescope the search started from and how it was chosen. Choose another, or **None**, and press **Detect again**. A process icon remembers the choice.
- **A telescope without a profile:** the tool reads the telescope's name, focal length and focal ratio from the image. When no profile fits, a line under the list says so, for example "Takahashi TOA-130, 992 mm, f/7.6: no profile yet". Press **Profiles...**: the telescope is in the list, filled in from the image and selected. Under the list the window says what is not known yet. Fill it in, correct the name with **Rename...** if it is wrong (some programs write the mount's name there), and press **Save**. The aperture of many telescopes, and that a telescope is a refractor, the tool knows by the name. When it does not know the telescope, choose its **Type**, and for a reflector type the obstruction, before you save the profile. If you leave the telescope alone and press **Close**, nothing is kept.
- **New...** makes a profile for a telescope that is not in the list, without needing a pattern. You give it a name; its values are filled in from this image where they are known (focal length, aperture, camera, the hole and the vanes that were found). Check them and press **Save**. The new telescope is then the one in use for this image: press **Detect again**. The list marks it "new, not saved" until you save it. The same button is in the window of **Profiles...**.
- **Profiles...** opens the list of telescopes, those that come with the tool and yours, on the one in use. Under the list you change the selected one: its **Type** (Refractor or Reflector, also shown in the list, and in the Telescope line of the main window, for example "Profile (refractor)"), the **Obstruction** of a reflector, whether it has **Vanes** and at which angles, its **Aperture** and **Focal length**; **Rename...** changes its name. **Nothing is kept until you press Save.** Until then the list marks the telescope "changes not saved", and **Close** asks whether to save, to drop the changes, or to stay. After saving, press **Detect again** to search with them. **Set on image...** closes the window and puts the telescope's cross of vanes on the image, for you to turn (see "Drawing the vanes by hand"). **Delete...** (yours only; a changed shipped telescope comes back as shipped), **Forget results...** (keeps the telescope, forgets its patterns) and **Import...** ask first and then act at once; **Export...** writes what is saved. An exported file holds only the telescopes' numbers and the names you typed: no file names, dates, object names or sky positions. Import shows what is new and what it would replace before anything is kept.
- **Vane angles belong to the camera's position on the telescope.** If you turn the camera, line the vanes up again with **Vane angle** (step 3, Vanes) and save the profile, or type the new angles.
- The filter table is not edited in the window: export, edit the file, and import it.

## Spider-vane shadows

A reflector's secondary mirror is held by thin vanes (a "spider"). They cast thin dark shadows across every reflection, the same lines that make the diffraction spikes of bright stars. The tool models those shadows, so that it does not remove light along them that was never there. Otherwise the shadows would come out darker than the background after correction.

- **Where the angles come from:** a saved telescope profile when there is one; otherwise the tool finds the shadows in the reflections themselves. This also works on a star-removed image. A refractor has no vanes and is not searched.
- **When the profile says that there are vanes and the image does not show them,** the tool draws their shadows all the same, at the profile's angles. They are drawn soft, as faint wide bands, because the image does not say exactly where they cross. The first line under Vanes then begins "Vane shadows drawn from the telescope profile at 40.0° and 129.5°, not measured in this image". This is usual on a master of frames taken with the camera at two angles. Compare Before and After and set **Vane shadows** by eye; 0 turns them off. If the shadows are plain to see, tick **Draw vanes by hand**, which draws them sharp.
- **What the angles mean:** each is the direction of a straight line across the reflections, in the image's own pixels. 0° runs along the image's width, and angles grow clockwise: 40° runs from the upper left to the lower right, 129.5° from the lower left to the upper right. The angles change when the camera is turned on the telescope. A turn of 180°, as after a meridian flip, leaves them the same.
- **A second look.** When the search saw no shadows, or one line of two, and no profile gives the angles, the detection looks again at the end: for a cross of two dark lines through all reflections together, once their own light is taken off. That finds shadows over nebula that no single reflection shows clearly. It takes a few seconds, and changes nothing without a clear cross. **Fit edges** looks once more, on finer detail. **Keep angles in profile** (or **Save...** on the Profile line) then keeps the angles for the next images.
- **The first line under Vanes** says where the shadows are ("Vane shadows at 40.8° and 130.6° (found in the reflections)") or, when none are drawn, why not: for example that the reflections have no central hole (a refractor), that too few reflections are in view, or that dark lines were seen but are too faint to be sure of. The greyed controls' tooltips say the same. A pattern marked by hand gets the same sentence in its status line.
- **Fringes and the shadow's place in each reflection** are measured automatically. A real vane shadow has a thin bright fringe along each side (light bent round the vane), and in each reflection it can lie a few pixels to one side of the line through the reflection's centre, differently in every reflection. Where the reflections are large enough to measure this (on a full-size master, reflections of several hundred pixels), the tool fits the fringes and places each half of each shadow where the image has it. It keeps the result only if what is left along the shadows goes down. The first line under Vanes then adds, for example, "fringes every 46 px (50 px expected), placed on 25 of 26 arms, −16 to +25 px". Without this, the correction leaves a pair of thin bright lines along each shadow. There is no control for it; the controls below act on the measured shadows as well.
- **Vane shadows** sets how dark the shadows are taken to be. 1 is what was measured. Raise it if thin dark lines are left across the reflections after correction; lower it if thin bright lines are left. 0 ignores the shadows.
- **Vane width** makes them narrower or wider than measured. Widen them if a dark line is left along each side of a shadow; narrow them if a bright line is.
- **Vane angle** turns them, by up to 90° either way. A degree or two helps when a dark line and a bright line lie side by side and cross in the middle of a reflection. A large turn is for a camera that was turned on the telescope since the profile was saved: with **Pattern overlay** on, turn the yellow-green lines until they lie on the dark lines, or along the bright star's spikes. **Save...** then keeps the new angles.
- **Vanes left/right** and **Vanes up/down** move the shadows inside every reflection, in image pixels, for a dark line and a bright line side by side along a whole shadow. When the bright star is far from the middle of the picture, the shadows cross beside the middle of each reflection, by the same distance in all of them. The tool looks for this itself, and the first line under Vanes then adds, for example, "crossing 34 px from the middle of each reflection".
- The **pattern overlay** draws the shadows in yellow-green, as these controls set them. The selected reflection in the Adjust Individual Reflections section shows them as well.
- After a large change of the angle or width, the status line offers **Refit amplitudes**, because the brightness was fitted with the measured shadows.

### Drawing the vanes by hand

When you can see the shadows and the tool does not draw them, or draws them at the wrong angles, tick **Draw vanes by hand** (step 3, Vanes).

1. A cross with four round grips appears on a reflection. It starts from the vanes the tool drew, else the profile's angles, else 45 and 135.
2. Zoom in on a bright reflection and drag a grip until the cross covers the dark lines. Both lines turn together; with **Shift** held, only that line turns. The arrow keys turn it by 1°, with Shift by 10°, with Ctrl by 0.1°. The vanes run along the bright star's spikes, which is a good first guess.
3. Click another reflection: the cross moves there. It should fit on all of them. If it runs beside the dark lines everywhere, move it with **Vanes left/right** and **Vanes up/down**.
4. Move **Vane shadows** until neither a dark nor a bright line is left across the reflections. A master stacked from many frames often needs much less than 1, because the shadows are blurred.
5. Press **Refit amplitudes**, since the brightness was measured without them.
6. Press **Keep angles in profile**. The next images from this telescope start with these angles. The button is greyed while no telescope profile is in use; **Save...** (Profile line) then makes one.

You can also type the angles in the box beside the tick: **40, 129.5** is a cross of four vanes. 0 lies along the image's width, and angles grow clockwise.

Three-vane spiders cannot be drawn yet.

### Why vane shadows are missed

- **A master of frames taken with the camera at two angles on the sky.** When the camera is turned by 180° (by a rotator, or by a meridian flip), the reflections often fall a little beside where they were, and their shadows with them. A stack of both holds every shadow two or three times, each one fainter, and they blur each other. The first line under Vanes then says that the profile's vanes were "not measured in this image", and they are drawn soft. Stack the frames of each camera angle on their own and correct the masters separately: this helps the most. On the master you have, try **Find stacked reflections** (see "Stacked reflections"): it draws the shadows in each donut. **Read WBPP log...** shows how many frames are turned, and the first line under Vanes then names it as the reason.
- **A master of several months.** The pattern can move between two periods: when the camera, a filter or the rotator was taken off or reset, and sometimes on a telescope whose camera nobody touched. Stack each period on its own.
- **The side of the meridian in the headers can mislead.** If you turned the rotator between nights, frames from the same side of the meridian can have opposite camera angles. Sort them by the rotator angle or by the registration in WBPP's log, not by the pier side.
- **The telescope's angles are not known.** Choose the right profile, or set the vanes by eye (above) and press **Keep angles in profile**.
- **Few reflections in view:** see the next section.

### Vane shadows when few reflections are in view

Normally a shadow counts only when the same dark line runs through three or more reflections. When only a few reflections are in the frame (a bright star near the edge, a cropped master, reflections cut by the frame or lying on nebula), that can never happen, even when you can plainly see the shadows. So for a pattern you mark by hand, the tool also accepts shadows seen in just two reflections, but only as a cross: two dark lines at right angles, as a four-vane spider makes them. A single straight line could be the edge of a nebula or a satellite trail, so one line alone is never taken. The cross must also be clearly stronger than the noise, more so than with many reflections.

- **What you see:** the first line under Vanes says, for example, "Vane shadows at 43.4° and 133.2°, each seen in 2 of the 6 reflections in view. With so few in view, check them in the preview: Vane shadows at 0 turns them off." Look at the reflections after correction: if thin bright or dark lines appear where there were none, set **Vane shadows** to 0.
- **When they are not taken,** the line says why ("too faint to be sure of", with the numbers, or "no second line across it"). If you can see them, draw them by hand (above).
- **A pattern the tool found by itself** keeps the usual rule. When it shows few reflections and no shadows, the line says so and suggests **Fit from here** (Geometry), which fits it again with the rule for few reflections.

## Adjusting one reflection

The controls under All Reflections at Once act on every reflection together. Some reflections are brighter or fainter than the model predicts, or brighter on one side, or sit a few pixels off. The **Adjust Individual Reflections** section adjusts them one at a time. It is step 4 on the right.

- **Above the list** is what works on all reflections of the pattern: **Find stacked reflections**, **Fit edges**, **Analyse**, **Clear suggested**, **Add reflection** (see "Adding a reflection that was missed"), **Reset all** and **Hold: automatic**. With several patterns in the image, select the source in the list of sources first: the list then shows its reflections alone, and the buttons work on its pattern. **Under the list** is what belongs to the selected reflection alone.
- **Select** a reflection by clicking its row in the list, or by clicking its disc in the preview while the section is open, with the Markers shown or not. The selected disc is drawn in white (when the Markers are shown).
- **Used** in the list has a green check when a reflection is removed, and a red X when it stays in the image. All reflections of the pattern start with the check; those around the star follow **Ghost correction** (see "The reflections around the star").
- **Disable** leaves the selected reflection in the image exactly as it is: nothing is removed there, not even the basic correction. Use it for a reflection that looks better without any correction. Its values are kept, and **Enable** takes them up again. It stays in the list, its outline in the preview turns red, and Analyse passes over it.
- **Amount** is how much of this reflection is removed, on top of the overall amount: 1 as measured, 0 leaves it in the image, 2 removes twice as much.
- **Slope** and **Direction** remove more on one side than the other, for a reflection that is brighter on one side. Direction starts at 0 (to the right) and turns up to half a turn either way: below 0 up the image, above 0 down. A slope above 0 works towards Direction and below 0 the opposite way. The arrow on the disc points to the side that gets more.
- While you drag one of these sliders, the pattern overlay and the selected disc's marks are hidden so that you can see the reflection itself. They return when you stop.
- **Shape** (Centre <> edge, Saddle) is a smooth surface inside the reflection. Use it with care: a shape fitted to one reflection can also remove real sky that lies under it. The status line counts the reflections that have one.
- **Moved** shifts this reflection alone, in image pixels. The arrow keys move the selected reflection by 1 pixel, by 10 with Shift held and by 0.1 with Ctrl held, whatever the zoom and whether the Markers are shown or not; dragging its centre square moves it too. Once a reflection is selected, in the list or in the preview, the arrow keys move it (the list's rows are then chosen by clicking). Escape undoes moves you have not confirmed.
- **Floor** gives this reflection a background floor of its own (see Background floor below). It moves the floor up (right) or down (left) under this reflection alone, in the same units as Floor level (the noise in your rectangle), and is added to it. Move it right when dark rings remain in this reflection while the others look right; move it left when this reflection starts to come back. The box above the sliders gives the level under the reflection and how much of it stays in the image. Where two reflections overlap, their values are mixed by how much of each is removed there. It is greyed until the background floor is in use, Analyse never sets it, and the list's **Set** column marks it **F**.
- **Vane shadows** makes the spider-vane shadows of this reflection alone weaker (left) or stronger (right). It multiplies **Vane shadows** under Vanes: 1 leaves the reflection like the others, 0 draws it without shadows, 2 doubles them. Raise it when thin dark lines are left across this reflection after correction while the others look right; lower it when thin bright lines are left. Nothing outside this reflection changes. It is greyed when no vane shadows are drawn for the pattern (none found, or Vane shadows at 0 under Vanes); the box above the sliders gives the strength used here. Analyse can set it (see "Analyse and the vane shadows" below), and the **Set** column marks it **V**.
- **Edges** (under Shape) and **Hole moved** (beside Moved) adjust this reflection's edges: see "The edges of one reflection" below.
- **Stacked** draws this reflection at two or three places lying on each other instead of one: see "Stacked reflections" below. The **Set** column marks it **S**.
- **Fit edges** finds where the edges of this pattern's reflections really are: see "Fitted edges" below. The **Set** column marks such a reflection **fit**.
- **Blur** makes the edges of a stacked reflection, or the fitted edges, softer (right) or sharper (left) than measured; 0 is as measured. The **Set** column marks it **B**.
- **Copy to class** gives this reflection's amount, slope, shape and edges to the other discs of the same kind (the ones the pattern repeats by quarter turns), turned with each disc. Positions, floor levels, vane amounts and Stacked are not copied; Blur goes to those of them that are stacked.
- **Reset** puts this reflection back to how it was measured. **Reset all** does that for every reflection, takes off the ones you added, and clears what Analyse found from the list.
- **Hold: automatic**: press and hold it to see the correction as the detection made it, with its fitted edges and without any of the changes made here; release it to see them again.

**Analyse** measures what the correction leaves in each reflection and sets suggested values on the ones that clearly need them, at once. It takes a few seconds. The values are a starting point: select a row and its values are in the sliders, to check and change. The list shows how much is **Left** in each reflection, its **Level** (positive when too little was removed), and under **Analysis** the values that were set or a word that says why there are none (the list's tooltip repeats these):

- **moved?**: the edges show the reflection is off its place, but not by how much. Move it by hand while you watch its edges.
- **edges**: the edges don't line up. Disc size, Soften edges, Shift edges, Refit amplitudes and Position act on every disc at once. Soften edges sets how gradual the edges are and Shift edges sets where they are: left moves every edge inward, right moves it outward. On ring-shaped discs the hole's edge moves the same way. A thin bright or dark ring left just inside or outside the discs usually needs a small shift.
- **sky?**: smooth light without an edge lies under the reflection. It is sky or halo, so it is left alone.
- **irregular** or **vanes**: what is left has a pattern that these controls can't follow.
- **halo**: the star's halo varies too much across the reflection to judge it.
- **off frame**: too little of the reflection is inside the image to judge it.
- **soft edges**: the edges are too blurred to measure the reflection's place or brightness from them, as on a master that mixes pier sides. Nothing is suggested; judge it by eye.

The analysis is careful on purpose. It suggests a new position only where the reflection's own edges show it clearly, and a different amount, slope or shape only where the reflection differs from the others of its kind. Where a reflection is drawn with its fitted pattern, its amount and slope come from its fine structure (its edges, the vane shadows, the pattern's steps) compared with the others of its kind, which a smooth patch of sky under it cannot imitate. The summary says for each kind whether the fine structure and the body agree; when they do not (a disc size that is a little off does this, so check the focal ratio), nothing is suggested for that kind. Every suggestion is tried before it is set: the reflection is drawn with it, and it is kept only if what is left in it goes down; otherwise the row reads **no gain**. On a registered master the frame's border and the registration's empty edges are left out. Values you set by hand are kept; the summary line counts them. The **Set** column marks values set by Analyse "sugg." and yours "hand". If you change a row and don't like the result, **Suggested** puts it back to what Analyse set (over your own values too; its floor level is kept, and so are its vane amount and edge values unless Analyse set them). **Clear suggested** removes every value Analyse set. A row you change after Analyse turns grey, because its scores no longer describe what you see: press **Analyse again** to check. The output image records the analysis (the `MLR:Reflections` property, and in the console report) only when it describes the image as written, for example after an Analyse that set nothing new.

### The edges of one reflection

After correction a reflection can still show its edge: a thin bright or dark ring along the outside, or a donut that looks raised, as if embossed, because one side of its hole is left bright and the other dark. Try **Fit edges** first: it corrects all reflections of the pattern together (see "Fitted edges" below). For what is left, five controls act on the selected reflection alone. Look at it at a hard stretch, or with Contrast, while you move them.

- **Rim** (under **Edges**) removes more (right) or less (left) in a thin band along the outer edge. Raise it when a thin bright line is left on the edge; lower it when the edge is left as a dark ring.
- **Outer edge** moves the outer edge outwards (right) or inwards (left), in % of the reflection's radius, without moving its hole. Use it when a thin arc follows the outside of the reflection: move right for a bright arc just outside it, left for a dark one.
- **Hole size** makes the hole larger (right) or smaller (left), in % of the reflection's radius, without moving the outer edge. Use it when a ring is left all round the hole: move right when the ring is dark, left when it is bright. Analyse never sets it.
- **Soft edge** makes the edges more gradual, on top of Soften edges under All Reflections at Once. Use it when a bright line and a dark line run side by side along the edge.
- **Hole moved** (beside Moved) moves the dark hole inside the reflection, in image pixels, without moving the reflection. Use it when the donut looks raised: move the hole towards the side where its edge is left dark. Choose **Arrow keys move: hole** to move it with the arrow keys (1 pixel; Shift 10; Ctrl 0.1; Escape undoes moves you have not confirmed). It is greyed on a reflection without a hole.
- To move the outer edge to one side without the hole, use **Moved**, then move the hole back by the same amount with **Hole moved**.
- The selected disc's marks and the pattern overlay show the new outer edge and the hole where these put them.
- **Analyse** can set them (see "Analyse and the edges" below). **Suggested** puts back what Analyse set, **Clear suggested** removes it and keeps yours, and the **Set** column marks them **E**. **Copy to class** copies them, Hole moved turned with each disc; **Reset** clears them. The removed centre reflection takes them too.

### The reflections around the star

Around the star itself there is often one more reflection, or several of different sizes: donuts like the others, in the middle of the pattern. They are also called ghosts. The star's own glow lies over them, so they are harder to measure than the others, and removing them can do more harm than good. So the tool finds and lists them, but **leaves them in the image until you ask for it**:

- **Ghost correction**, the box at the top of the Adjust Individual Reflections section, removes them. It is off at first. Tick it, then press and hold on the image to compare Before with After. It is switched for all sources at once, and the tool starts with it as you left it the last time; **Reset to defaults** turns it off.
- **For one of them alone,** leave the box off, select its row and press **Enable**. Or tick the box and **Disable** the one that is better left alone.
- **While they are left in the image** they have a red X in the list, the preview draws them with dashed circles, and the line under the preview says so. The other reflections are measured as if the ghosts were removed, so the box does not change them.
- **A ghost drawn by hand** in Manual lattice turns the box on.

With the box ticked:

- **On a pattern you marked by hand, or enabled in the list of sources,** the centre reflection is removed with the pattern. When the tool cannot find its edge, it draws the pattern's own disc there instead, with its brightness measured at the outer edge and at the hole's edge. If even that is too faint to measure, it is left in the image, and the status line says so; the box then shows unticked, and ticking it removes the reflection anyway.
- **On a pattern the tool found by itself,** the ghosts are removed that pass the tool's own checks.
- **Where no ghost was found,** ticking the box measures one for the selected reflection's pattern (with one pattern, for that one), which takes a few seconds ("Fitting the centre reflection"). One too faint to measure is then drawn as bright as the pattern's brightest reflections: tune it with its Amount.
- **In the list of Adjust Individual Reflections** it is a row like the others, named for example "S1 (0,0) 575 px" (the source, order 0,0 for "around the star", then the radius in pixels, because there can be several). Select it to set its own Amount, Slope, Moved, Floor, Vane shadows and edges.
- The status line and the report say how it came, for example "centre reflection removed (edge 8.8 sigma)", or "measured on the pattern's own disc" when the tool drew the pattern's disc.
- The box is saved in a process icon.

### Stacked reflections

In a master made from many nights, a reflection can lie in the image at two or three places, partly over itself, with double or triple edges: several donuts lying on each other with a reflector, several filled discs with a refractor. The exposures were aligned on the stars, but the reflections did not fall on the same place in all of them: the telescope changed sides, the camera was turned, or something in the light path shifted a little over the weeks. That can happen without anyone touching the camera or the filters. One reflection drawn with soft edges then takes the reflection's light away and leaves its edges behind, as double arcs.

1. Open **Adjust Individual Reflections** and press **Find stacked reflections**. The tool measures where the places are and how strong the reflections are at each, from all reflections of the pattern together. It takes from a few seconds to a minute, and a few minutes when the reflections are faint (see below); **Cancel** stops it and changes nothing.
2. When it finds them, it ticks **Stacked** on every reflection that is removed better that way. The summary says how many places there are, how far apart they lie and how much of the light each one holds. When one place fits as well, nothing changes and the summary says why.
3. Look at the result at a hard stretch. **Stacked** switches the selected reflection between one place and the several, whatever the search chose for it.

- **The stacking log:** when you have read it (see "The stacking log") but the exposures are no longer on your computer, the tool compares the strengths it measured with the shares of the two camera orientations and says whether they agree. The log shows that orientations were mixed, but not where the reflections fell, so the places are measured from the image.
- **Vane shadows:** when the telescope has vanes at known angles (from its profile, found in the image, or drawn by hand), every donut gets their shadows, crossing in its own hole. The tool measures where they cross and how dark they are; where the image cannot tell, it draws the usual shadow there. **Vane shadows**, **Vane width** and **Vane angle** under Vanes change them.
- **Blur** (the slider under Stacked) is for a reflection whose correction looks too sharp or too soft. 0 is the sharpness measured from all reflections together. To the right the edges get softer, at the end by a quarter of the reflection's radius; to the left sharper, down to hard edges. Judge it at a hard stretch in the **After** view: thin bright and dark lines along the edges mean that the correction is too sharp or too soft there. Reflections far from the star can need a little more blur than the near ones.
- **The edges** are fitted right after the places are found: see "Fitted edges" below.
- **Faint reflections:** sometimes the search finds separate places but the reflections are too faint to be sure of them. The tool then fits the edges at one place, looks there for two places that could be hidden in it, and fits the edges again from each of these. It takes two places only when they clearly show the parts of the reflections better that the fit had not used. With a stacking log that shows two camera orientations it asks less: the pattern is then known to be in the image twice, so the two places need only match the log's shares, fit no worse than one, and fit clearly better than the same two turned to the side. Read the log: on faint reflections it often decides. All this takes a few minutes.
- **Around the star** too, reflections are stacked in such a master. One place does not fit them, so they are only looked for after **Find stacked reflections** has found the pattern's places, by the fit of the edges that follows. Each is then drawn at as many places, with one line in the list and one Amount.
- **It needs** at least eight reflections that can be measured. It is not offered for a centre ghost.
- **A pattern found at two positions** (see "Pier sides and meridian flips") that lie on each other, less than half a reflection's radius apart, is first measured again as one pattern, which takes as long as **Detect again**. If no stacked reflections are found then, the tool goes back to the two positions. When the positions are farther apart, the button is grey: the tool already draws them side by side.
- The reflection's own Amount, Slope, Moved, Floor and edges still work, on all its places together. Edge values that Analyse had set before are removed when a reflection becomes stacked; the ones you set stay.
- After **Detect again** the stacked reflections are kept when the pattern is found in the same place; otherwise the status line says that they were dropped.
- Without the exposures, the cleanest result comes from integrating each camera orientation and period separately.

#### With the exposures

For a master of many nights, above all over a bright nebula, this is by far the best way. In the master the nebula and the reflections of all places lie on each other, and no search of the image alone can tell them apart completely. In the exposures they are apart: the sky is the same in all of them, and the reflections lie at one place in each. So the difference between two groups of exposures shows the reflections alone, without any nebula.

1. Read the log of the run that made this master (**Read WBPP log...**, step 1). When its exposures are found on your computer, the status line and the hint of the log's row say so.
2. Press **Detect again** if you have not detected since, then **Find stacked reflections**. The tool reads each calibrated exposure (or the registered one where the calibrated one is gone), finds where the reflections are in it, and sorts the exposures by that. The edges are then fitted to the image and to the differences together, and the light of the reflections is measured for each place on its own, because a turned camera sees them lit from another side. Last, each reflection's own small details are measured in the differences: its rings, its two edges and the shadow of each vane.
3. The summary says how many exposures were read, how many places there are, and how many exposures lie at each.

- **The reflections around the star** are measured in the exposures as well: their size and place, how their light falls off from the middle to the rim, and how strong they are at each place. In the image alone, the star's glow and the nebula hide most of that. **Ghost correction** removes them (see "The reflections around the star").
- **It follows the drift, too.** Within a night the reflections can move by some pixels, and from night to night the camera can be turned a little. Each place is drawn in up to three parts that follow this.
- **How long it takes:** reading 180 exposures of 100 megapixels takes one to three minutes, the first time. After that only the result is kept (see "What is kept on your computer"), and the next time it takes some seconds. With the fit that follows, such a master took five and a half minutes in all.
- **What it needs:** at least eight exposures, and at least four fifths of those that the log names. They are only read, never changed or copied.
- **When the reflections lie at one place in all exposures,** the summary says so, and nothing is changed: the master has no stacked reflections.
- **Detect again** and **Fit edges** (after **Undo fit**) use the exposures again. When they are no longer on your computer, Detect again keeps the stacked reflections as they are, as long as the pattern is found in the same place.
- **When the exposures do not fit the image** (they are of another image, or were changed since), the Process Console says so, and the image alone is searched.

### Fitted edges

A reflection is not evenly lit: it is a crescent, much brighter on the side of the star, and its edges do not lie exactly where the pattern's size puts them. Where that is not followed, bright arcs are left on one side of a reflection and dark ones on the other. **Fit edges** measures it, from all reflections of the pattern together: how far out the edge and the hole's edge are, how sharp they are, where the hole sits, and how the light changes round them.

1. It runs by itself after every detection, for every pattern that is removed, and after **Find stacked reflections** has found something. It also runs after **Manual lattice**, **Add star** and **Enable**. Press **Fit edges** yourself only when you cancelled the fit or undid it (with several patterns, select the source first).
2. If a star removal tool is installed (StarXTerminator, StarNet2 or MLStarExtraction), it is run once on a copy of the image first, because stars disturb the measurement. Your image is not changed. Near a very bright star such a tool can take part of the reflections away with the star. When the copy has clearly lost some of their light, the edges are measured on your image itself, and **Details** says so. The fit takes from 15 seconds to two and a half minutes in all, the longest when the reflections are very large, and about three minutes on a large colour image; **Cancel detection** stops it and keeps the reflections as they were detected.
3. Every reflection that comes off better with the new edges is drawn with them. The box **Fitted edges** (for stacked reflections it still reads **Stacked**) switches the selected reflection; the summary says how many there are.
4. **Undo fit** (the same button) brings back everything as it was before. **Fit edges** does it again.

What the detection fitted belongs to the measurement: **Reset**, **Reset all**, **Reset all controls** and **Hold: automatic** go back to it, not to the reflections without fitted edges. After **Undo fit** they leave it off, until you press **Fit edges** or **Detect again**. When you detect again, the edges are fitted anew, and the reflections you switched on or off by hand stay so.

- **What Analyse had set** on those reflections is replaced, except the vane amounts, because it was measured on the edges as they were. What you set by hand stays on top; the summary says on how many. If such a reflection looks wrong, press **Reset** on it and start from there.
- **What to expect:** most of the arcs go. What stays is where the nebula itself has filaments as fine as an edge, most of all under faint reflections far from the star. Use Rim, Outer edge, Hole size and Blur there.
- **It needs** two reflections that lie far enough inside the image, and works better with more. The tool tries the result on parts of the reflections that it did not use for the fit. When the reflections do not clearly come off better there, nothing changes and the summary says so; when only some do, those are drawn with the new edges and the others stay as detected.
- **The hole and the vanes** are found by it when nobody gave them. With Telescope on Auto, ring-shaped reflections can be taken for filled discs; Fit edges then finds the hole and says that the telescope is a reflector. The vanes' angles are worked out from the reflections themselves (see "Spider-vane shadows"). Vanes you draw by hand are always followed as you drew them. With a telescope profile, Fit edges starts from the profile's angles and turns them by at most 4° to where the reflections show the shadows. The summary says so, for example "turned by up to 1.8° to where the reflections show them". Your profile is not changed; **Keep angles in profile** (step 3, Vanes) or **Save...** does that when you want it. How dark the shadows are across their width, with the thin bright line that light leaves along each side, is measured on the full image, on all reflections together. If one reflection still shows a trace of its vanes, use its own **Vane shadows** amount.
- **The reflections around the star** are looked for at the same time. There can be several lying on each other, of different sizes, because each glass surface in front of the sensor makes one. Each is a donut with a line of its own in the list, named by its radius in pixels, with its own Amount and place. The summary gives the radii, and says when one is weak: look at that one in **Before** and **After**. They are removed only with **Ghost correction** ticked, or one at a time with **Enable** (see "The reflections around the star" above). The star's own glow stays.
- **Images through other filters help each other.** The hole and the vanes belong to the telescope and are the same in every image. What Fit edges measures of them is remembered, and used on the next image from the same telescope and camera where that one shows them less clearly. Start with the image whose reflections stand out best. The summary says when another image's measurement was used. What a telescope profile says, or you set by hand, always comes first.
- **Faint patterns:** the light of a bright pattern is measured on its finest structure, where the nebula disturbs least. In a faint pattern too little can be seen there, and the bright sides of the reflections can be left in the image. The tool tests this by itself. When the image shows that the light is wrong, it is measured again on wider structures, and how even the sky is beside each reflection decides how far that measurement is trusted.
- **How well the light is known:** the summary and the box above the sliders say it, for example "Its light is known to about ±12 %". Nebula under a reflection makes it uncertain. The number is a rough guide to how far its Amount may be off; nothing is changed by it. Masters of the field through other filters (Other filters) make it smaller.
- **Interior: simple ramp** under All Reflections at Once draws the fitted edges with the simple ramp of brightness instead of the measured light.

### Adding a reflection that was missed

The reflections lie on a regular grid, so the tool knows every place where one can be. Over bright nebula the brightness of a faint group of reflections is sometimes measured as nothing, and those reflections are then left in the image. The tool checks such groups by their edges by itself, right after the detection; the status line then says, for example, "Found by the edges of its reflections, where the fit of the brightness saw next to nothing: group (3,1)". A group is the reflections that the pattern repeats around the star: group (3,1) is (3,1), (1,3), (-3,1) and so on.

When you still see a reflection that is not in the list, add it:

1. Open **Adjust Individual Reflections** and press **Add reflection**. The preview shows a dashed ring, with its name, on every place of the pattern that has no reflection yet.
2. Click a ring that has a reflection in it. The tool measures how bright it is there and adds it; its line in the list says **added**. Click more rings if you need to.
3. Press **Done**, or the Esc key.

- **Its brightness:** the box above the list says how it was found. "Its edges are in the image" means that the value can be trusted. When the edges stand out little, or the place is too dark to measure, the box says so: then set its **Amount** by eye, with **Starless** and **Contrast** on.
- **After Fit edges** an added reflection gets the edges, the light and the vane shadows that its neighbours show. To have it measured with the others, press **Undo fit** and then **Fit edges** again.
- **Undo add** (under the list) takes the selected added reflection off again. **Reset all** takes off all of them.
- **No dashed rings?** Then every place of the pattern that lies in the image has a reflection already, and one that you still see is drawn too faint: select it and raise its **Amount**. A reflection that lies between the rings can belong to a second set (next section): click its middle.
- After **Detect again** the added ones are kept when the pattern is found in the same place. They are saved with your settings and in a process icon.

### A second set of reflections between the first

A filter does not only pass light, it also reflects some, most of it at the two ends of its band. Each end can make reflections of its own. They belong to the same star and have the same size, the same hole and the same vanes, but at the end with the shorter wavelength they lie closer to the star: on a blue filter about a sixth closer. So a second, weaker set of rings can lie between the ones the tool found. It is not a second star.

- **It is looked for by itself,** right after the edges are fitted, on images through a filter with a wide band (blue, green, red, luminance, colour cameras). A narrow filter such as H-alpha passes a single colour and has no second set.
- **When it is found,** its reflections are in the list with a **b** behind the source's name, for example **S1 b (1,0)**, and the summary says how many there are. Each can be adjusted like any other. By itself the tool takes only the places next to the star; farther out these reflections are blurred.
- **When it is not found** and you see such a reflection, press **Add reflection** and click its middle, between the dashed rings. The tool works out which place it is and adds the set.
- **To take one off,** select it and press **Undo add**. **Undo fit** takes the whole set off with the fitted edges.
- **Its light** is measured from all of its reflections together, because each alone is faint. If one of them still shows, raise its **Amount** or its **Rim**.

### Analyse and the edges

Analyse also measures the edges of each reflection, once its place, amount, slope and shape are settled and before its vane shadows: whether a bright or dark line is left along the outer edge, whether the edge sits a little outside or inside where it is drawn, whether it is sharper than in the image, and whether the hole sits off-centre. From these it may set the four edge values (**Rim**, **Outer edge**, **Soft edge**, **Hole moved**).

- **When it sets them:** only where the measurement clearly asks for a value: by three times its uncertainty, and by at least a rim of 0.10, an outer edge of 0.3 %, a soft edge of 0.010 or a hole moved by 1 pixel. The reflection is then drawn with the values, and they are kept only if its edge lines get cleaner and it looks no worse. The four are set together and marked "sugg."; the ones it found no reason for stay at 0. A value you set by hand in any of the four keeps all four, and **Suggested** takes Analyse's.
- **A hole that sits off-centre:** Analyse finds a reflection's place from both of its edges, so an off-centre hole pulls the place it suggests part of the way after it. When it then sets Hole moved, it corrects that place ("its place was corrected by (-6.0, -4.8) px"). It never changes a place you set.
- **What the box above the sliders says:** for every reflection it measured, what it found, set or not. For example "Analyse measured its edges and set: soft 0.063.", or "Its edges show no clear difference from the pattern's (rim +0.06 ± 0.15, outer edge +0.2 ± 0.4 %, soft 0.021, hole moved (+1.2, -0.8) ± 2.1 px)." The ± is how far the measurement can be trusted; use the numbers when you tune the four by hand. "Its edges seem to ask for …, but drawn that way its edge lines would not get cleaner" means nothing was set. Near the frame's edge it may say the edges "could not be measured".
- **The summary** counts them: "Edges: measured on 7 of 8 reflections, 1 suggested."
- On faint reflections, fainter than the noise of one pixel as on many narrowband masters, it usually sets one value or none, and leaves the rest to you.

### The finer measurement

**Analyse** measures the edges on a reduced copy of the image and stays quick. The button **Analyse finely** under it, with its estimated time, measures them on the full image instead, which reads the edges more finely and also works on reflections that lie over bright nebula. It takes longer: on a 4800 × 3200 master with reflections about 600 px across, around 40 s in PixInsight; with reflections three times larger, minutes.

- **On reflections over nebula** (where the background is brighter or more uneven than the reflection, so that Analyse otherwise leaves the amount and the place alone), the edges alone can also give the reflection's **Amount** and its place (**Moved**). Analyse sets them only when the edges ask for them clearly: an amount by four times its uncertainty and by at least 0.10, a place by five times its uncertainty and by at least half a pixel. The reflection is then drawn with them, and they are kept only if its edge lines get cleaner. They are marked "sugg." like any suggestion: **Suggested** puts them back, **Clear suggested** removes them, and a value you set by hand is kept.
- **Elsewhere** the amount and the place stay as before: the finer measurement only reads the four edge values more finely.
- **Analyse finely:** after each Analyse the summary says how long the finer measurement would take, and the button **Analyse finely** appears with that estimate. Press it to run the finer measurement; it replaces Analyse's edge values with its own. **Cancel** stops either one and changes nothing.
- **While it runs** the status line counts the reflections: "Measuring edges on the full image: reflection 3 of 7".
- **What the box above the sliders says** begins with "Measured on the full image." Where it set an amount or a place on nebula: "On nebula: amount 0.74 (was 1.00) and moved by (+3.2, -1.4) px, from its edges." Where it measured them and set nothing: "Its edges give an amount of +21 % ± 39 % and a move of (11, 3) ± (5, 5) px: within the uncertainty." When the outer edge and the hole's edge ask for different amounts, it adds "Its two edges ask for different amounts; try Slope.": the reflection is brighter on one side, which one amount cannot describe.
- **The summary** gives the time: "Edges: measured on the full image on 7 of 13 reflections in 9.8 s, 1 suggested."

### Analyse and the vane shadows

Where the pattern has vane shadows drawn, Analyse also measures each reflection's own shadows: how dark they are in the image compared with how the pattern draws them, where 1 means "as drawn". It measures them last, with the reflection's other suggested values in place, because a reflection that is brighter than the others also has darker shadows until its amount is set.

- **When it sets a value:** only where the reflection's shadows clearly differ from the pattern's: by at least 0.10, and by three times the uncertainty of the measurement. The new value must also leave the strips along the shadows cleaner, and the reflection must not look worse with it. The value is set at once and marked "sugg.", like Analyse's other values; a value you set by hand is kept, and **Suggested** takes the suggestion.
- **What the box above the sliders says:** for every reflection it measured, what it found, suggested or not. For example "Its vane shadows measure 1.04 ± 0.23 times the pattern's: no clear difference." The ± is how far the measurement can be trusted. Use the number when you tune **Vane shadows** by hand.
- **When it sets nothing:**
  - the reflection lies on bright nebula or among filaments, so the measurement is too uncertain ("could not be measured well here");
  - too little of the shadows is in view, for example near the frame's edge or under the star's spikes ("could not be measured");
  - a different value would not leave the strips cleaner. This usually means its amount or the shadows' width is off, not their depth: check its **Amount**, and **Vane width** under Vanes;
  - all the reflections together ask for another depth. Then the summary says so, for example "Together the reflections ask for 0.80 times the vane shadows as drawn. Set Vane shadows under Vanes to 0.80 (now 1.00) and Analyse again". That slider is the pattern's, and Analyse never moves it itself.
- **The summary** counts the measured reflections: "Vane shadows: measured on 6 of 8 reflections, 1 suggested."
- The centre ghost's vane amount stays yours to set.

The values are saved with your settings and in a process icon. When you press **Detect again**, or replay an icon, they are kept only where the pattern is found in the same place. Otherwise the status line says they were dropped, so values made on one image never shift the correction of another.

## Edges and rings

Each reflection disc has a soft edge, and on many images a thin ring of light or shadow used to remain around it, and inside its hole, after the correction. Most of what removes it is automatic.

- **The light just beyond the edges.** Where the inside of the discs is drawn with a fitted pattern, the model now also draws the faint light that reaches a little past each disc's edge and into its hole. On a typical master this removes the thin bright ring that was left around every reflection.
- **A profile from the middle to the rim.** A kind of disc whose fitted pattern does not pass its test can still be drawn with a brightness that changes only from the middle to the rim, when that predicts the rims of the other discs of its kind better than the simple ramp.
- **Edges on a registered master.** Registration moves each disc by a few pixels. The tool lines each disc's edges up again, and now tells a part of a disc that is brighter from an edge that has moved. Each kind of disc keeps its alignment only when it lowers the ring at the edge, checked on half of the disc's pixels that the alignment was not measured on. Where that fails for a kind, an older and simpler measurement is tried under the same check; otherwise the discs of that kind stay where the fit put them.
- **The edge feet.** Where the discs stay on the simple ramp, the tool tries to learn the light just beyond their edges from the other discs, and keeps it only when it predicts each disc better than the ramp. It is tried even where the background is too uncertain for a fitted pattern, because it is limited to two narrow rings at the edges and can never take light away beyond them. On the images tested so far it was not kept.
- **Interior: ramp** turns all of this off and draws the earlier simple model.

**Rings: each reflection's own** (All Reflections at Once, under Interior) is a switch, off by default. Inside a reflection there are often fine concentric rings of its own, slightly different from those of the others of its kind, which show as contouring after the correction. The tool measures them on half of each reflection's pixels and keeps them only for a reflection where the other half confirms them; with the switch on, they are removed too. The Reflections list says for each disc "rings kept" or "rings not kept", and the details line says how many were kept.

- **The risk.** A thin arc of real sky that curves round a reflection's centre, such as part of a shell or a bubble, looks like one of its rings: with the switch on, a third to more than half of its light can be removed with them. Sky of other shapes loses less: on a real master, up to about 10 % of a straight filament, and a few per cent of a soft blob whether the switch is on or off. Leave the switch off when your target has thin curved structure under the reflections, and if unsure, compare Before and After with it on and off.
- The switch is greyed when Interior is set to ramp, and when no reflection kept its rings. It is saved in a process icon.

**Two discs of one kind.** On many masters one kind of disc has only two members, such as the pair two orders out on either side of the star. Analyse used to suggest nothing for them, because two discs cannot be checked against the rest of their kind. It now measures the pair together: when the two discs differ clearly in amount and slope (at the 3σ level), and the smooth light under them confirms it, each gets its amount and slope, marked "fine structure (pair)" in the list. As every suggestion, it is tried first and kept only if it lowers what is left, and **Clear suggested** takes it back.

## Background floor

After the correction, a faint ring or patch can be left slightly darker than the sky around it, where the model took a little too much. Each pixel of it is lost in the noise, but the eye sees the ring. The background floor gives back just enough of the correction to bring such places up to the level of the sky.

**Setting it.** Open step 5, **Background Floor**. Hold **Alt** and drag a rectangle over clean, empty sky in the preview: no reflection, no bright star, no nebulosity, at least about 50 × 50 pixels. **Draw area** does the same without Alt: press it, then drag. Some Linux desktops use Alt-drag to move windows, so use Draw area there. A new rectangle replaces the old one, and Escape cancels a drag. The first rectangle switches **Use background floor** on; the rectangle shows in the preview with the markers.

**What it does.** The floor is the middle brightness of your rectangle. Wherever the corrected image, smoothed over about 30 pixels, would fall below it, the correction there is eased by the difference. The grain of the image is kept, nothing is made brighter than it was before the correction, and only the places the correction darkened are touched. The two lines under the buttons give the floor and its cost: how much of the corrected area it lifts, and how much of the removed reflection stays in the image because of it.

**Follow the background** (on by default) lets the floor rise and fall with the sky: it starts from your rectangle and follows the background measured over about 320 pixels around each place, so a gradient, or a part of the sky brighter than your rectangle, is no problem. A dark patch or shadow wider than about 160 pixels is taken for background and stays as it is. Unticked, the floor is one flat value, the level of your rectangle everywhere: it then works only where the sky is as bright as in your rectangle.

**Floor level** moves the floor down (left) or up (right), in units of the noise in your rectangle, from −1 to +1; the default −0.10 sits just under the rectangle's level, so ordinary sky is left alone. Move it right if dark rings remain; move it left if the reflections start to come back or the corrected area looks brighter than its surroundings. A double-click returns it to −0.10.

**One reflection's own floor.** Where one reflection still shows dark rings while the others look right, or comes back while the others don't, give it its own level: **Floor** in the Adjust Individual Reflections section moves the floor under that reflection alone. A third line under the buttons counts the reflections that have one.

**Reset** (in the group) forgets the rectangle, switches the floor off and clears every reflection's own floor level. **Reset all controls** switches the floor off and returns the level to −0.10, but keeps the rectangle, so ticking the box brings it back; it also clears the reflections' own values, with every other per-reflection change. Unticking the floor or drawing a new rectangle keeps the reflections' own levels. The floor is saved in a process icon; on another image the rectangle is measured again on that image.

**Limits.**

- Without Follow, a dark ring inside nebulosity or in the bright star's glow lies above a sky-level floor and is not lifted. Follow measures the background over about 320 pixels, so it can reach rings in a smooth glow; where the glow or the nebulosity changes faster than that, close to the star, rings are still not lifted.
- A floor set too high puts the reflection back. Watch the second line: the group warns when more than 10 % of the removed light stays in. Without Follow, a rectangle brighter than the sky under the reflections does this.
- The group also warns when the rectangle lies on a reflection, holds stars, is uneven or is small; choose another one.
- On masters whose sky is crowded with stars or nebulosity (IC2220, for example) the background itself varies by more than the rings are deep, and the group warns that every clean rectangle is uneven. With Follow the floor still lifts the dark ring at the edge of the holes there, but it leaves about a seventh of the reflection in, and more light just outside the discs: compare After with the floor on and off.

## MLR FixStarGlow: an even glow in the colour image

The ghosts of a bright star are corrected in each filter on its own, and a little is left in each. Once red, green and blue are combined, those remains can give the star's glow patches of another colour, often green. **MLR FixStarGlow** is a second script that evens this out and gives the glow the star's own colour by photometry, from PixInsight's Gaia databases. It comes with this tool and is in the same menu, **Script > MLR**.

**When to run it.** Correct the red, green and blue masters with this tool, combine them (ChannelCombination or PixelMath), and look at the glow around the bright star. If its colour is uneven or is not the star's, run the script on the colour image while it is still linear and plate solved, and keep the three corrected images open: it reads from them where the star is and how large its ghosts are.

The steps in order, every control and the messages are on a page of its own: [MLR FixStarGlow](fixstarglow.md). **Help** in that script's window opens it.

## MLR Compare: show what the correction did

**MLR Compare**, the third script in **Script > MLR**, makes an animated picture (WebP or GIF) or a WebM video of open images: the original, the corrected image, and a frame with the correction alone. In an animation the eye sees at once what went away and what stayed. The images can be linear or stretched, grey or in colour, and of different sizes; linear ones are brightened for the picture only, before and after in exactly the same way. With a star removal tool installed, any frame can be shown without its stars, and **Contrast**, as in this tool's preview, makes the reflections stand out in it.

The steps and every control are on a page of its own: [MLR Compare](compare.md). **Help** in that script's window opens it.

## The run log

The three scripts keep a log of each session: a text file of what was found on the image, every step and every adjustment, and any error. When something goes wrong the log shows what happened, and **Report a problem...** puts it into the file that you send. The logs also show where the defaults and the suggestions are wrong, from what is done after them, so that later versions can be tuned. **It is on until you turn it off** (see "Turning it on and off" below). **Nothing is sent anywhere**: the file stays on this computer.

**What is logged.**

- The script's version and PixInsight's; the system, the number of processor cores, the memory and the screen's size; which star removal tools are installed, and the name of the model file that each one runs with.
- The image's name, its file's path, its size and channels, the names of the steps in its history, the names of its header keywords, and a few numbers that sum up its pixels: the lowest, highest and median value, the noise, and how many pixels are at the top.
- The header values the tool reads: the pixel size and binning, focal length, aperture, focal ratio, filter, camera and telescope names, the Bayer pattern, WBPP's crop, the pier side, and the object's name.
- Every step of the work with its time, every message of the window, and every error with its place in the script.
- What each detection found: the stars, the patterns and their fit, the centre reflections, the warnings; the settings it ran with (the Telescope row, the profile, the areas left out, the stacking log's numbers).
- Each Analyse: every reflection's scores, what was measured and what was suggested.
- Every change you make, as the value before and after, with the buttons you press and Apply's result.
- For each Apply, one line (`fitRecord`) that sums up the correction: the optics as numbers, the size and place of the pattern, and for each reflection what the tool fitted, how well its light is known, and what you or Analyse set on it. The line holds numbers only. It has no image, object, telescope or camera name, no path and no place on the sky.
- At the end, all the settings as a process icon would hold them, the view and stretch you ended with, and how long the previews took to draw.

**What is not logged:** the image itself, any other header values (no site, no observer, no dates), and never the path of the stacking log.

**Where.** One file per session, named for the time and the image (`mlr-20261204-213905-master_SII.jsonl`), in the folder `MicrolensReflectionRemoval/logs` in your home folder:

- Windows: `C:\Users\<you>\MicrolensReflectionRemoval\logs`
- macOS: `/Users/<you>/MicrolensReflectionRemoval/logs`
- Linux: `/home/<you>/MicrolensReflectionRemoval/logs`

While the log is on, the path of this session's log is also printed on the Process Console when the tool opens and when it closes, and a process icon dropped on an image writes a short log too: what was found and what was written.

**The Run log window.** **Run log (on)...**, or **Log Settings...** in the window **Report a problem**, opens a small window with the folder and this session's file. The file's path is selected when the window opens, so **Ctrl+C** copies it (PixInsight scripts cannot use the clipboard themselves), for example to paste into a message. **Add a note** writes a few words of your own into the log with the time, such as "the ring of (1,0) still shows on the left": the log shows what you did, a note says whether you were happy with it.

**How long.** The newest 200 logs, or 20 MB of them, are kept; older ones are deleted when a session starts. One log stops growing at 1 MB (Apply and the end are still written). You can delete the folder, or any log in it, at any time.

**Turning it on and off.** Untick **Keep a run log of each session** in the Run log window to stop it: the log stops at once, and no later session of any of the three scripts writes one. Tick it to have logs again: this session's log is then written too, from its start. The choice is kept for later sessions, on this computer. With the log off, the script still remembers the session while its window is open, so that **Report a problem...** can use it. That is forgotten when the window closes.

The log only reads what the tool does: the corrected image is the same, to the last bit, with it on or off. If the file cannot be written (a full disk, a folder you may not write to), the tool says so once on the console and carries on without a log.

## Report a problem

Something went wrong, a reflection was not found, or the result is not what you expected? The file that **Report a problem...** makes is the best start for an answer: it shows what the script saw and did. The button is at the bottom of each of the three scripts' windows.

1. **Press Report a problem... while the problem is there,** before you close the script. The file then holds the window as you see it.
2. **Write what went wrong,** what you expected, and where in the image. "The large ring at the upper left of the star is still there" helps much more than "it does not work". The position under the preview (x, y) is a good way to say where.
3. **Choose what goes in.** **Add a picture of the window** is ticked. **Add a small copy of the image** is not: tick it when reflections were not found, or were found in the wrong place, and you do not mind showing the image. The search can then be repeated on the copy. The file grows to as much as 24 MB with it.
4. **Press Make the report.** One file, `MLR-report-<date>-<time>.zip`, is written on your desktop (in your home folder when there is no folder named Desktop), and its folder opens.
5. **Press Open GitHub Issues,** choose **Problem**, and drag the file into the form. You need a GitHub account, which is free. The page is [Issues of MicrolensReflectionRemoval](https://github.com/bvalente22/MicrolensReflectionRemoval/issues).

**Nothing is sent by the script.** It writes the file and opens the page in your web browser. What you attach is up to you.

**Everybody can see what you attach there.** The file is a zip: open it to see what is inside.

| File in the zip | What it holds |
|---|---|
| `summary.txt` | Your words, the script and the computer, the image, and what happened, in order |
| `log-this-session.jsonl` | This session's run log, also when the log is off |
| `mlr-<date>-<time>-<image>.jsonl` | The logs of up to three earlier sessions, when there are any: a problem often began there |
| `window.jpg` | The window as it was, when the box is ticked |
| `image-copy.mlr` | The small copy of the image, when the box is ticked: the image's brightness in cells of 8 by 8 pixels, and small pieces of it around the brightest stars |

The names of your images (this session's and those of the earlier logs), the object, the telescope, the camera, the filter and your telescope profiles are in the file. Folders, your account's name, your computer's name and your place on Earth are left out. What you typed yourself and what can be read in the picture of the window stay as they are.

**When the script's window does not open,** or PixInsight has closed itself, start the script again on any image and press **Report a problem...** there: the report takes the earlier session's log with it. When the window never opens, attach the newest file of the folder `MicrolensReflectionRemoval/logs` in your home folder (see "The run log") and copy the red lines of the Process Console into your message. That log is not cleaned: it holds the folder your image is in.

## Process icons, batches and the history

**Making an icon.** Drag the triangle at the bottom left of the window onto the workspace: the icon holds every setting of the session, the controls, each reflection's own values, the Telescope row and profile, the stacking log's numbers and the areas left out. Dropped on an image, it corrects that image without the dialog. The image is searched again; a reflection's own values are used only where its pattern is found where it was, and the console says which were dropped. The edges are fitted again too, on the image the icon is dropped on, unless you had taken the fit out with **Undo fit** when you made the icon.

**The history.** An Apply that replaces the image adds one step to its history, and that step holds every setting of that Apply. Drag the step out of the History Explorer onto the workspace and you have an icon of exactly that correction. The step of an icon's run holds what was applied there (without the values that were dropped).

**Batches.** Put the images in an ImageContainer, give it an output folder, and drop the tool's icon on the container: each image is corrected as if the icon had been dropped on it, and nothing is asked. An image where nothing is found is left as it is, with a line on the console.

**An icon belongs to the version that made it.** PixInsight runs a script's icon only with the script it was made with. After an update an icon made with an unsigned version no longer runs. One made with a signed version should go on working. If an icon does not run, its settings are not lost: open the tool, press **Load settings...**, choose the icon and make a new icon.

**Masks are not used.** The correction is written to every pixel, whatever the image's mask. When the image has a mask the Output group says so, and an icon's run says it on the console. To leave part of the image as it was, choose **Create a new image** and blend the two images yourself.

## Taking a correction back

An Apply that replaces the image adds one step to its history, so the image's own **Undo** takes the correction back in one step.

**Keep open after Apply** (in the Output group; remembered) leaves the window open after Apply. Then:

- **Undo Apply** takes the last Apply back: an image corrected in place is put back as it was, and a new window, a mask or a grid that Apply made is closed. The tool then compares the image with what it noted just before writing; if they differ, the status line says so and you should use the image's own Undo.
- **A second Apply replaces the first**: the first is taken back before the second is written, so the image gains one step per session, with the last settings.
- **Detect again** after an Apply in place takes the Apply back first (the search must see the image as it was), and the status line says so. An Apply to a new window stays.
- **Close** leaves the last Apply as it is.

Use it to try the correction on a preview first, or to make the mask or the grid after the correction. The window keeps the rest of PixInsight waiting, so to look at the corrected image closely: close the tool, look, undo with the image's own Undo if needed, open the tool again and press **Load settings...**, **Last session**.

After Undo Apply the image's own **Redo** can still bring the correction back, until the image is changed in another way.

## What the tool remembers

- **Ghost correction,** on or off as you left it, for the next image too.
- **How the window looked:** the stretch preset and the linked box, Contrast and its strength, the star removal tool chosen, the overlay, the Output group (Keep open after Apply too), which folds were open, and the window's size (made smaller when it no longer fits the screen). A stretch set by hand between the presets is not kept: the window opens at Auto.
- **What you set in the last session,** when the window is closed. The next session starts from it, as far as it fits the image, and the status line says what came back. With **Detect when the script opens** unticked it comes back when you press Detect again. **Cancel detection** stops it while the files are opened; **Reset to defaults** lets all of it go. What comes back:
  - the telescope, its profile and its obstruction, when the image is from the same telescope (by its name and focal length in the header);
  - the WBPP log, which is read again and used when it is the log of this image;
  - the images of the other filters, opened for the tool to choose from, and on the same image your own choice of pictures (see "Other filters");
  - the areas left out and all your adjustments, **only on the same image**, and not after an Apply that overwrote it: it is corrected already. A new image starts at the fitted values.
- **The last session's adjustments,** at each Apply, and at a close without Apply when something was adjusted. **Load settings...** brings them back on any image, or those of one of the tool's icons on the workspace (the icon is only read, never run). Loading replaces the adjustments of this session. A reflection's own values are kept only where its pattern is found in this image where it was; the others are dropped, and the status line names them. The Telescope row's values, the stacking log's numbers (only on the image they were read for) and the areas left out (only on an image of the same size) are used at the next detection: the status line asks for **Detect again** when they changed.
- **The telescope profile chosen for each telescope** (by the telescope's name and focal length in the header), "None" too: the next image from that telescope uses it, and the console says it was remembered. A profile deleted since is ignored.
- **The focal ratio typed for each telescope,** and the telescope profiles (see above).
- **What Fit edges measured of a telescope:** the size and place of its hole, its vanes, and the sizes of the reflections around the star, for up to eight images. They help its other images (see "Fitted edges").

Not kept: the correction, the fit, Analyse's measurements and marks not yet fitted.

**Reset to defaults** forgets how the window looked, the last session, and the profile and the focal ratio of the telescope of the image you are working on. Those of other telescopes, the profiles you saved and what Fit edges measured stay.

All this is kept in PixInsight's settings, by the PixInsight that was running: a second PixInsight opened beside it starts without them. **Export** and **Import** in the Profiles window carry the telescope profiles from one to the other, or to another computer.

## What is kept on your computer

The tool keeps five kinds of things, all on this computer only:

- **In PixInsight's own settings,** under the tool's name: how the window looked, the last session's settings, where the last image, the WBPP log and the images of the other filters are on your disk, the telescope profiles you saved, the focal ratio and the telescope profile remembered for each telescope, what Fit edges measured of its hole and vanes, where MLStarExtraction's model file is (if you chose one), the address the survey pictures come from (if you changed it), whether they are used automatically, and whether the run log is kept (see "What the tool remembers"). Apart from those places on your disk they hold numbers and the names you typed: no image and no position in the sky. The places stay in PixInsight's settings: they are not in a process icon, an image's history, a run log or an exported profile. **Reset to defaults** removes them.
- **In the folder `MicrolensReflectionRemoval/logs`** in your home folder: the run logs of the three scripts, one file per session, until you turn them off (see "The run log", which says what a log holds, how long logs are kept and how to turn them on and off).
- **On your desktop:** the file that **Make the report** writes, only when you press it (see "Report a problem"). It stays until you delete it. While it is made, the picture of the window lies for a moment in your system's folder for temporary files.
- **In the folder `MicrolensReflectionRemoval/surveys`** in your home folder: the sky survey pictures that were downloaded. When they pass 500 MB together, the oldest are deleted. **Clear** in step 1 deletes them, and you can delete the folder at any time; the pictures are then downloaded again when they are needed.
- **In the folder `MicrolensReflectionRemoval/cells`** in your home folder: small copies, without stars, of the images used with **Other filters**, and which reflections were found in them, so that the next session need not work them out again; and what **Find stacked reflections** measured in the exposures: the places, and the small differences of their stacks. The files hold no name of an image, an object or a folder. They are deleted after 30 days, and the oldest earlier when they pass 300 MB together. You can delete the folder at any time. When you change an image or the settings of the star removal tool, new copies are made by themselves. With another model file for MLStarExtraction new ones are made by themselves too. After an update of another tool, or of its AI model, the copies it made before are used until they are 30 days old; delete the folder to have new ones at once.

It writes a file anywhere else only when you ask: an image you save, or the file of **Export...** in the Profiles window, in the folder you choose.

**What it reads.** The image, its header, its properties and its processing history; when the history lists the exposures that went into a master and they are still on disk, the headers of those files (never their pixels); the WBPP log you choose with **Read WBPP log...**, and the same log and the images of the other filters again at the next start; and the exposures that this log names, their pixels too, only when you press **Find stacked reflections**.

**When it uses the network.** Only for the sky survey pictures: at a detection while **Use survey pictures automatically** is ticked, or when you ticked some of them yourself in the window of **Choose images...**. The tool then asks a public service (hips2fits of the CDS in Strasbourg, or the address you set under **Source...**) for pictures of your field. The request holds the position and the size of the field and the survey's name, nothing about you, your image or your equipment. Pictures it has already are not asked for again. For an image that is not plate solved, PixInsight's solver looks up the stars of the field first: in the Gaia databases on your computer, or, when there are none, at the VizieR service of the CDS in Strasbourg, which is then told the position and the size of the field. Untick the box, and it never connects by itself. (When you chose the pictures yourself, your ticks count instead of the box.) Nothing else in the tool uses the network. The run logs and the reports stay on your computer: you choose what you send, and send it yourself.

**Which other programs it starts.** Two, both your system's own, and only from the window **Report a problem**: the file browser (File Explorer on Windows, Finder on macOS, the desktop's own on Linux) to show the report's folder, after **Make the report** and on **Show the file**; and your web browser, on **Open GitHub Issues**, with the address of that page and nothing else. (**Starless** runs the star removal tool that you installed in PixInsight, on your computer; what that tool does is up to its maker.)

## Messages

The status line under the preview says what was found and what to do next; warnings about the image appear there too, in the report on the Process Console, and on the console when a process icon runs without the dialog. Numbers in the messages below are examples. Messages about pier sides and the stacking log are explained under "Pier sides and meridian flips"; those of Manual lattice, Add star, the longer search and a pattern about a faint star in their own sections.

### What was found

| Message | What it means |
|---|---|
| "Found 21 reflections around S1, with their edges fitted. Ready to apply." | The short form, always in view: the number of reflections in the list, the star they belong to, and that Apply removes them. The rest of this table is under **Details**. |
| "Found 1 source: S1 star at (x, y): lattice z 12.1; centre ghost 43 px. Ready to apply." | A pattern was found about the star S1 and will be removed, with a centre ghost of that radius. z is how clearly it stood out: 6 or more is needed. |
| "... (ring-shaped reflections, obstruction 39 % fitted)" or "(filled reflections: no central obstruction, fitted)" | The telescope's kind was not known, and the shape of the discs was decided from the image. Set it in the Telescope row to skip this. |
| "... removed at your request" | You enabled this pattern in the list of sources, or drew it by hand. |
| "... (source estimated, +-20 px: drag its marker to confirm or place it)" | The star is not in the image (or cannot be measured), so its position was worked out from the pattern. Drag its marker if you know where it is. |
| "... Nothing will be removed." | Patterns were found, but none passed the checks for removal (on a colour image, no channel shows it by itself). |
| "Not searched yet. Look over step 1 and press Detect again." | **Detect when the script opens** is unticked in step 2: the tool shows the image and waits for you. |
| "No reflection pattern was accepted. Nothing will be removed." | Nothing stood out clearly enough. See "When the pattern is faint or not found". |
| "The strongest pattern not removed: z 4.8 about (x, y); 6 or more is needed to accept it." | The best pattern found missed the threshold. Enable its row in the list of sources to remove it; Search harder looks again more finely. |
| "The ghost around the star stays in the image (Ghost correction is off)." | The reflection around the star was found but is not removed. Tick **Ghost correction** in step 4 to remove it. |
| "S1 (2,0) is disabled and stays in the image." | You disabled that reflection. Select its row and press **Enable** to have it removed again. |
| "S1 is disabled: its reflections are left in the image." | You disabled that source. Select it in the list of sources and press Enable to bring it back. |
| "Found with the bright nebula left out of the search (12 % of the image, shown in the preview)." | The pattern was found only once the bright nebula was kept out of the measurement. It is still removed over the nebula. |
| "Bright nebula covers 12 % of the image and may hide the reflections." | See "Bright nebula": Use suggested area, then Detect again. |
| "From your last session: the WBPP log and 3 images of other filters. Reset to defaults starts afresh." | What came back when the tool was started. See "What the tool remembers". |
| "Other filters, left out: ...: its colour is too near this image's own." | An image of the last session that does not serve for this one. There is nothing to do. |
| "Left out: ..., as it was made from this image (it has the same noise)", or the same of an image you chose | It is, for example, the continuum-subtracted version of this image. Choose the masters of the other filters themselves. |
| "Other filters: they match this image (the same stars at the same places), but there is little nebula in it that stands out of the noise, so they change little." | The other images are right. There is nothing to do. |
| "Other filters: ... does not have the stars of this image at the same places: check that it shows the same target and is registered to it." | The image named is of another field, or was not registered to this one. Register it (WBPP does that), or choose the images again without it. |
| "The stacking log holds two camera orientations (32 %, 68 % of the light): each reflection can lie at two places, partly over itself." | See "Stacked reflections": press Find stacked reflections. When the message ends "... measures them in the exposures themselves, which are on this computer", it does so in the best way it can. |
| "The 176 exposures were read: the pattern lies at 3 places in them, up to 100 px apart (69, 51 and 56 exposures)." | See "With the exposures" under "Stacked reflections". Exposures in which the reflections lie somewhere else, or that do not fit the image, are left out and counted there. |
| "10 reflections drawn stacked" | A reminder that Stacked is ticked on that many reflections. |
| "S1: the edges of its reflections are fitted: 17 of 21 measured reflections come off better this way." | The fit that follows a detection. Undo fit takes it away. |
| "The telescope's focal ratio is not known: type it in the f/ field ..." | The size of the reflections is only estimated without it, and the correction is less exact. |
| "S1: the edges were left as they are: only 1 reflection lies far enough inside the image; the edges need 2." | The fit that follows a detection could not measure this pattern's edges. Its reflections are removed as they were detected. |
| "S1: the edges were left as they are: other edges were fitted, but the reflections do not clearly come off better with them." | The edges as detected are the better ones, so they were kept. There is nothing to do. |
| "The fit of the edges was cancelled: press Fit edges ..." | You pressed Cancel detection while the edges were fitted. The reflections are removed as detected. |
| "Fitted edges changed on 2 reflections" | You ticked or unticked Fitted edges on that many. |
| "12 reflections drawn with fitted edges" | A reminder of what Fit edges set, on a pattern that a detection had not fitted. Undo fit takes them away. |
| "1 reflection adjusted on its own; smooth shape on 1 (it can remove real sky under them)." | A reminder of the changes made in the Adjust Individual Reflections section. |

### After a change

| Message | What it means |
|---|---|
| "Telescope changed: press Detect again to search with it." (also the focal ratio, the telescope profile, the stacking log and the left-out areas) | The change takes effect at the next search. |
| "Refit amplitudes" offered after a large change | The brightness was measured with the pattern where it was; press Refit amplitudes before Apply if an icon must repeat the result exactly. |
| "The last Apply was taken back before detecting again." | Keep open after Apply was ticked and you pressed Detect again after an Apply in place. |
| "The image could not be put back as it was; use its own Undo." | Undo Apply found the image changed since the Apply. PixInsight's Undo on the image still works. |
| "The stars could not be hidden: ..." | The star removal tool did not run, for example without a licence or a model file. The line gives its reason, and the Process Console says more. The stars stay in view. |
| "The image has changed: tick Starless again to hide its stars." | The stars were taken out of the image as it was before. Tick the box to run the tool on the image as it is now. |
| "Detect again to use the loaded telescope values and areas." | Load settings brought back values that only a new search can use. |

### Warnings about the image

| Message | What it means |
|---|---|
| "This image was already corrected by this tool (version 1.0.3) ..." | You went on with a corrected image, or a process icon ran on one. Start from the image as it was before (see "Which image to give it"). |
| "the image looks stretched (median 0.25): the tool needs linear data" | The image has been stretched. The tool refuses it: run it on the linear image. |
| "registered non-rigidly (...): disc edges are displaced by about 10 px ..." | The history shows a registration that bends the frames (distortion correction, DynamicAlignment). The pattern is bent too: less is removed, and the star's position from the pattern is less exact. Use a master that WBPP stacked without distortion correction if you can. |
| "the star is not in this image (...): its position is an estimate" | The stars were removed (the history or the image shows it). The pattern is still found; the star's position is estimated from it. |
| "registered to another image: sensor coordinates are not reported" | The image was aligned to another one, so the positions on the sensor are no longer known. The removal is not affected. |
| "the camera was turned by up to 2.5 degrees between subs ..." | The stacking log shows a rotation between nights. The pattern is in the master at several angles and is removed as one. |
| "the focus position jumped by ... (a hint only)" | Something in the optical train may have moved during the night; a hint, nothing is changed. |
| "the focal ratio is unknown: the disc radius is seeded from the lattice scale alone" | Neither the image nor a profile gives the focal ratio. Type it in the Telescope row and press Detect again. |
| "the telescope's central obstruction is not known: the fit decides ..." | Set Refractor or Reflector in the Telescope row to skip this. |
| "unknown filter 'L-eXtreme': treated as broadband" | The filter's name is not one the tool knows, so the spacing of the rings is measured instead of taken from the filter's wavelength. Usually harmless. |
| "FOCRATIO 7.0 disagrees with FOCALLEN/APTDIA 6.8" | The header's focal ratio and its focal length and aperture do not agree; the header's focal ratio is used. Check the capture program's settings. |
| "unequal binning", "non-square pixels", "unrecognised CFA pattern", "WBPPCROP ... does not match the image size" | The header holds something unusual; the message says what the tool did about it. |
| "the saved results of ... are for another pixel size: they are not used" (also "for the other side of the meridian") | A telescope profile's saved pattern does not fit this image, so the search starts without it. |
| "the stacking log's numbers are of another image: not used" | Read the log of this image's own WBPP run. |
| "This log is not used for this image." (a window) | The log is of another run, target or filter; the window says what does not agree. Choose the log named by the date and time of the run that made this image, or go on without one. |
| "the log is of this image, but it holds no registration for 40 of the 93 subs ..." | WBPP took those frames from an earlier run, so this log does not say how they were turned. Go on without a log: the reflections are found without it too. See "The stacking log". |
| "The log is of this image. It is WBPP's process log ..." | The log is a summary without the frames' orientations. See "The stacking log". |
| "source S1: the pattern centre is ambiguous by one lattice step" | The pattern could sit one step to either side. Check the overlay; Geometry can move it. |

### When the tool cannot run

| Message | What it means |
|---|---|
| "Something went wrong in the script. Press Report a problem..." | An error in the script itself. The window stays open and your image is unchanged. Press **Report a problem...** right away: the report holds the place of the error. Then close the script and start it again. |
| "open an image ... and run the script again" | No image was open. |
| "the pixel pitch is unknown" | The image does not say its pixel size (the `XPIXSZ` keyword, or the XISF property), and no camera profile the tool knows matches its camera. Most capture programs write it. |
| "the image is CFA (not debayered) data" | Debayer the image first. |
| "the image has 2 channels; v1 needs one (mono) or three (RGB)" | Only mono and RGB images are handled. |
| "aborted; the image is unchanged." | A process icon's run was stopped or failed; nothing was written. |
| "The focal ratio is not known: the size of the reflections is assumed." (an icon's run) | Give the focal ratio in the Telescope row before you make the icon, or in a telescope profile. |

## Limits

- **Linear images only.** A stretched image is refused.
- **Mono and RGB images.** Raw colour data that is not debayered is refused; on a colour image each channel is handled on its own terms (on a camera with an IR-cut window the pattern is often in red only).
- **Windows and filters, not the cover glass.** Reflections from a surface a few millimetres to a few centimetres above the sensor are handled; the small, tight pattern of a sensor's cover glass is not.
- **Only what stands out is removed.** A pattern below the threshold is left in the image unless you enable it in the list of sources or draw it with Manual lattice.
- **The ghosts around the star** stay in the image unless you tick **Ghost correction** or enable one of them; and only those are offered whose edge the tool detects and that pass its checks, except on a pattern you drew or enabled by hand (see "The reflections around the star"). The star's own glow, its halo and its spikes are not touched: the tool models them only to leave them alone.
- **Images whose stars were removed:** the pattern and usually the ghost are still found, but the star is not there. Its position is estimated from the pattern, with an uncertainty shown in the list of sources; drag its marker where you know it to be. The patches that star removal leaves where stars were are not taken for stars. The mottled texture that star removal leaves in the glow near a bright star is not a reflection and is left alone.
- **Registration bends the pattern.** On an image registered with distortion correction the disc edges no longer match the model and less is removed; the tool warns. On a master of both pier sides the pattern is there twice: the tool removes both copies when it can tell them apart, and recommends integrating each pier side separately.
- **Empirical parts.** The slope of brightness across each disc, the faint light just beyond its edge, and the fitted pattern inside the discs are learned from the image, not worked out from the physics. Each is used only where it improves the fit on pixels it was not measured on; the switches under All Reflections at Once turn them off.
- **Other rings.** Some setups show large rings around very bright stars at fixed distances that do not belong to this pattern. They are left alone.
- **Exposures before stacking.** The cleanest result would come from removing the pattern from each exposure before registration, with the pattern measured on a stack of them. This version does not offer that workflow; it corrects one image at a time, a master or a single exposure. It is planned for a later version.
- **Masks are not used:** every pixel is corrected (see "Process icons, batches and the history").
- **Time.** A full-size master takes a minute or a few to search; Search harder and Analyse finely can take several minutes. A colour image takes longer than a mono one.
- **Systems.** Made and tested on Windows with PixInsight 1.9.6. On macOS and Linux it should behave the same but has not been tried; some Linux desktops take Alt-drag for moving windows (use **Draw area** there).
