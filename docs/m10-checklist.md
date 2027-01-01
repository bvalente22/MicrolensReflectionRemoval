# M10 checklist: opening the dialog and the checks only a person can make

The first working version of the dialog (milestone M10). The scripted checks run unattended (`tests/pi/MLRDialogTests.js`, see below). This page covers what they cannot cover: how it looks and feels.

## Open it (nothing is installed)

1. In PixInsight, open the linear master as it comes out of integration (or a synthetic test image), and click its window so that it is the active one. A preview of that window may be active instead: then Apply in place writes the preview only.
2. **Script › Execute Script File…** and choose `src/MicrolensReflectionRemoval.js` in this repository.
3. The dialog opens and detection starts by itself. A panel over the preview shows the step ("Step 5 of 7: Fitting the lattice around bright star 1 of 4"), what the fit is doing, a moving bar and the elapsed time; the title bar counts the time too. **Cancel detection**, Close or the window's X stops it within a fraction of a second. A full-size master takes about 3 to 6 minutes.
4. **Close** leaves the image untouched. **Apply** writes the corrected image as the **Output** row says: **Create a new image** (a new window `<id>_mlr`, the default) or **Overwrite <id>** (in place, one history step that Undo restores). It shows its progress the same way, then closes the dialog. The optional mask and pattern-offset grid open as their own windows.

Nothing is added to the Script menu, no preferences change, and no file is written except the outputs you ask for. Running the script again opens a fresh dialog.

Headless runs: a process icon (drag the triangle at the bottom left onto the workspace) carries the controls in its `adjust` parameter. Dropping it on an image runs without the dialog and corrects that image in place. Double-clicking it (a global run) corrects the active image into a new window.

## Unattended checks

```
powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRDialogTests.js
powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRDialogTests.js -ScriptArgs large
```

The second form also times the controls on a full-size 9544 × 6361 × 3 synthetic frame. Results go to `tests/pi/output/MLRDialogTests-result.txt`, and screenshots to `tests/pi/output/dialog-*.png` (git-ignored).

## By hand (tick each)

**Progress (added after the first run on a real master)**

- [ ] During detection the bar keeps moving and the elapsed time keeps counting; Windows never marks the dialog "Not Responding".
- [ ] The step line advances through the steps, and the detail line changes (scanning, refining, disc edges, distortion, ...).
- [ ] While it searches, the button in step 2 says **Cancel detection**: it stops the search within about a second, the line says "Detection cancelled", and the button says **Detect again** and starts over (D453). A double click on it starts a search and does not cancel it. **Cancel** in the panel over the preview stops it too (D385).
- [ ] Untick **Detect when the script opens**, close and start again: the image is shown, the stretch and the zoom work, nothing is searched. **Detect again** brings back what the last session was set to and searches (D452). Tick it again.
- [ ] **Help** at the bottom opens the quick start; closed and opened again it is at the same place. Opened during a search, the search goes on (D385, D388).
- [ ] With a **Profile** of a reflector, the % beside Telescope can be changed; with a refractor's it is empty and greyed (D384).
- [ ] Closing the dialog during detection (Close, the X, or Escape) closes it promptly, and PixInsight is not left busy.
- [ ] Apply on a full-size master shows "Applying the correction" with a moving bar until the new image appears.
- [ ] No "processEvents() is deprecated" warning in the Process Console.
- [ ] A headless run (a process icon dropped on an image) keeps PixInsight responsive, and the console's Abort button stops it before anything is written.

**Keyboard and focus**

- [ ] Click a handle in the preview: a blue frame appears round the preview (the focus cue), and the readout line says "arrow keys move S1 …: 1 px, Shift 10 px, Ctrl 0.1 px".
- [ ] The arrow keys move the handle by 1 image px at every zoom (fit, 1:1, 4:1), Shift + arrow by 10 px and Ctrl + arrow by 0.1 px (the owner, 2026-12-03); with both held, 0.1 px.
- [ ] With the focus on a slider, the arrow keys change the slider and not the handle. Clicking the preview again gives the arrow keys back to the handle.
- [ ] Escape right after some key presses puts the handle back where it was, and the dialog stays open. A second Escape (nothing pending) closes the dialog.
- [ ] Escape during a handle drag cancels the drag, and the dialog stays open.
- [ ] Return in a number field confirms the value and does not press Apply.
- [ ] Key repeat (holding an arrow key) moves smoothly, and the preview catches up once the key is released.

**Mouse**

- [ ] The wheel zooms in the same direction as your PixInsight image windows, one level per notch, and keeps the point under the pointer in place. It stops at fit and at 4:1.
- [ ] A touchpad scroll zooms at a sensible rate (not one level per tiny movement).
- [ ] A double-click anywhere returns to the opening whole-image view. A double-click on a handle does not move it.
- [ ] A left-drag away from a handle pans, and a middle-drag pans anywhere. The cursor shows a closed hand while panning.
- [ ] Dragging a handle feels direct. It does not move until the pointer has travelled about 3 px, and the corrected preview updates when you let go.
- [ ] The wheel over a slider or a combo box: note whether it changes the control (a known PixInsight behaviour, design 7.19).
- [ ] Move the pointer over the image: the lower left corner shows "x …, y …", the same pixel PixInsight's own readout gives on the image window; it follows the pointer without lag at fit and at 1:1, and disappears off the image and when the pointer leaves the preview.

**Display stretch (display only)**

- [ ] **Linear**: the raw linear data, which looks almost black on a master.
- [ ] **Auto**: the same picture as PixInsight's own auto-stretch (STF) on the image window, with **Linked channels** off.
- [ ] **Boosted**: compare with PixInsight's boosted auto-stretch. The values −1.25 and 0.75 are from memory and still need confirming (design 7.19).
- [ ] **Strong**: the sky and halo flattened, and the lattice discs clearly visible.
- [ ] **Extreme** ("nuke"): the faintest lattice is visible, and the noise is harsh but the picture is usable.
- [ ] The Stretch slider moves smoothly between the presets, and each preset button jumps to its stop.
- [ ] **Linked channels** (colour images only) keeps the image's colour balance. Unlinked makes the sky neutral, and a red-only lattice shows as a red tint.
- [ ] The **Fine** fold shows the black point, target background and flatten values. Changing one makes the readout "Custom".
- [ ] After any stretch, Apply writes the same image as at Auto (the scripted checks confirm this bit for bit).

**Views and controls**

- [ ] Before, After, Removed and Leftover each look right. Removed is the model alone, and it does not change with the Stretch row. Leftover is After with the smooth sky and halo removed.
- [ ] Each slider under All Reflections at Once changes the preview within about a second. The latencies measured are in the CHANGELOG ("M10").
- [ ] Lattice amount 0 and Ghost amount 0 make After look the same as Before.
- [ ] Distortion shows how far the outermost order moves, in px.
- [ ] "Reset all controls" returns every control to the fit and leaves the stretch alone.
- [ ] The amounts reach −10 and 10. Values like 3 or −2 have a visible effect, and a typed value (e.g. 1.15) is kept.
- [ ] A double-click on any slider puts it back: an adjustment to what was measured, the Stretch to Auto, the overlay opacity to 50 %, a Fine slider to Auto's value.
- [ ] Every control shows a tooltip that says what it does, in plain words.

**Pattern overlay (added after the first run)**

- [ ] With **Pattern overlay** on, every reflection found is outlined: the lattice discs in cyan with their holes and vane shadows, a second copy of the pattern in magenta, the ghost in orange. A grid joins neighbouring discs.
- [ ] The outlines sit on the discs in the image. Changing Disc size, Distortion or a marker moves them once the slider stops, and they are hidden while you drag.
- [ ] The opacity slider fades the outlines (default 50 %); **Markers** switches the draggable markers separately.
- [ ] Zoomed in, the outlines are drawn at the detail tile's resolution and still line up.

**Press and hold, and the interior (M10b)**

- [ ] Pressing and holding on the image (not on a marker) shows Before with a small "Before" label; releasing returns to the view you had. The overlay and markers stay as they were.
- [ ] With **Ctrl** held, pressing and holding shows Removed with a "Removed" label, on a marker too; releasing returns, and nothing is selected or moved (D318).
- [ ] After **Fit edges** on the OIII master with Contrast on: the reflection around the star shows in Before, melts into the grey in After and is drawn in Removed (D318).
- [ ] The summary on that master names three reflections around the star (about 405, 370 and 577 px); the list has a row for each, and the list of sources their sizes. Amount 0 on one brings that one back; the box **Centre reflection** all of them (D319).
- [ ] With the field's five other masters chosen under Other filters, the status line says that their reflections were taken out of the nebula, and names them; the corrected image shows no dark copies beside the reflections (D321).
- [ ] On the IC2220 Hα master, **Find stacked reflections** and the fit after it name two reflections around the star (about 420 and 320 px), each drawn as 3 donuts and said to be weak; the bright disc around the star is gone in After, with Starless and Contrast on. What stays close to the star is its own glow (D325).
- [ ] After Fit edges on the SII master, Fit edges on the field's Hα master in the same PixInsight says that the telescope as measured on its SII image was used; then on the OIII master, both lines of the vanes are found (D323). The box above the sliders gives the ± of the selected reflection's light (D324).
- [ ] With Contrast on, with and without Starless, there is no dark square and no dark ring around the star (D320).
- [ ] On the contributed OIII master, the largest reflection around the star (about 792 px) is gone after the detection, and Fit edges names three (about 799, 726 and 1160 px) (D326).
- [ ] With masters of the field open and nothing chosen, the line under **Choose images...** reads "Automatic: ..." and names them, before and after the detection (D469). **Choose images...** lists the open images and the survey pictures of the field, ticked as the tool uses them, each with how much of the nebula it shows. A tick changed and **Use**: **Detect again** uses exactly the ticked ones, the line no longer says Automatic and **Reset** can be pressed; **Reset** brings the tool's ticks back. With the network off **Details** says why a picture did not come (D328, D334).
- [ ] **Use survey pictures automatically** is ticked at first. On the plate solved M42 Blue master, started with nothing else open and nothing set, the first detection finds the pattern and both lines of the vanes; the status line says "found by the reflections' edges" and that the nebula was worked out from 4 public survey pictures; no survey picture stays open (D339, D340).
- [ ] On the M42 Blue master with the other masters chosen as Other filters, S1 (3,0) is found at the detection ("Found by the edges of its reflections ... group (3,0)"). After **Fit edges** the overlay shows both lines of the vanes in every reflection, and the After view shows no dark lines across S1 (2,0), and at a hard stretch hardly any bright lines beside them (D341, D343, D344, D347).
- [ ] On the M42 Green master, **Add reflection** shows dashed rings, one of them S1 (2,-2). A click adds it: the list has it as "added", the box says how bright it is, and it is gone in After. **Undo add** brings it back. Esc ends the rings (D342).
- [ ] The same without a connection, on a field that was never downloaded: the console says why there were no pictures, and the detection goes on. Unticked, the box is still unticked the next time (D340).
- [ ] Pressing and then dragging pans as before (the Before picture goes away as soon as you move).
- [ ] On an image where the status line says the fitted pattern is used: **Interior: ramp** brings back the old half-light, half-dark discs, and **fitted pattern** removes them. Look at the discs with the Strong or Extreme stretch, in After and Leftover.
- [ ] On a bright star with a large halo (Sirius-like) the Interior choice is greyed: the ramp is used, as before.
- [ ] **Rings: each reflection's own** (M11d) is off after Detect and greyed with Interior at ramp or where the details line says no rings were kept. On the OIII master, ticking it removes the fine contour rings inside the diagonals and the (±2,0) discs within a second (Leftover, Extreme stretch); the Reflections list says "rings kept" on those rows; unticking it brings back exactly the picture before; Apply with it on writes what the preview shows.
- [ ] The status line shows the stage-0 warnings (stretched image, registration, sky orientation) when there are any.

**Reflections fold (the owner's changes, 2026-12-01)**

- [ ] Every button in the Reflections fold shows its whole label. Above the list: Find stacked reflections, Fit edges, Reset all, Hold: automatic; Analyse, Clear suggested. Under it: Suggested, Reset, Copy to class (D338).
- [ ] Analyse sets its values at once: the Set column reads "sugg." on those rows, and selecting one shows its values in the sliders. A row you change turns grey; **Suggested** brings it back to Analyse's values and the row is no longer grey.
- [ ] Select a reflection whose analysis text is long (for example an "edges" or "halo" row): the text stays in its box under the list and scrolls; it never covers the list.
- [ ] The Analysis column says "off frame", not "clipped", and the list's tooltip explains every word.
- [ ] Slope goes below 0, and the arrow on the disc then points the other way. Direction starts in the middle at 0 and runs from −180 to 180.
- [ ] While you drag Amount, Slope or Direction, the outlines and the white marks of the selected disc disappear; they come back about half a second after you stop.
- [ ] Pressing and holding **Hold: automatic** shows the correction without your per-reflection changes, with a label at the top left; releasing shows them again.
- [ ] **Reset all** empties the Left, Level, Analysis and Set columns.

**The manual lattice (M11r; it replaces Mark by hand's flow: the M10e and M11h blocks below describe the old one)**

- [ ] **The owner's check, step by step (the uncropped M42-field SII master, the published copy):**
  1. Open the master, run the tool, type f/7.95 when it asks for the focal ratio, and let the detection finish (nothing is accepted).
  2. Press **Manual lattice** (under the list of sources). The banner reads "Manual lattice: choose Refractor or Reflector below, then click the star that causes the reflections."; the bar under the preview shows Optic, Profile, Vanes and Ring, then Add Reflection, Add Ghost, Done, Set the middle, Undo last, Clear, Fit Manual Lattice and Cancel manual lattice. Apply and Detect again are greyed.
  3. Optic: **Reflector**; **Vanes** ticked.
  4. Zoom to fit and choose a hard stretch. Click the star at about (1530, 2566): a solid x lands on it, and the banner reads "Star set. Press Add Reflection, then click the middle of one round reflection."
  5. **Add Reflection**, then click the middle of the reflection at about (3170, 2594). A circle appears (note how far its first size is from the reflection). Press `=` and `-` until its rim sits on the reflection's outer edge (about 580 px), then Shift with `=` and `-` (or `]` and `[`) until its hole sits on the dark hole (about 44 %). Drag it, or use the arrow keys, if it is off. Its label reads "ring 1" and the status line "Reflection 1 of 4: ring 1, radius … px, hole … %.". Press **Done**.
  6. **Add Reflection** again, click the middle of the reflection at about (1452, 876), size it the same way, **Done**. The outline of the whole pattern sits on the reflections.
  7. **Fit Manual Lattice** (or Enter): about half a minute. The status line reads "… marked by hand …", names the vane shadows at about 43.4° and 133.2° and the centre reflection ("Centre reflection removed …"); the list of sources says "by hand"; the Telescope line now reads Reflector. Node expects K 9470.6 and a disc of 580.7 px (`score-m11r.js`, row v2), the same as the old marks (K 9471.0): compare the outline and the correction at a hard stretch with the M11j check below.
  8. **The ghost:** select the source, **Edit manual lattice** (the two circles come back as drawn), **Add Ghost**, click the middle of the donut about the star (about (1452, 2595)), size it to the donut (about 575 px), **Done**, **Fit Manual Lattice**. The status line says "centre reflection: drawn by hand, measured (edge … sigma)" and the donut is gone.
  9. Apply; the output matches the preview. A process icon made then, dropped on the master, gives the same image.
- [ ] The button is found without help, under the list of sources, as soon as a search has finished.
- [ ] The star's x lands on the star: on a saturated star, on a flat-topped one (the M42-field masters), and on a star-removed image (there the x is dashed, where you clicked, and the arrow keys move it).
- [ ] The circle is sized with the keys on your own keyboard: `=` and `-` on the main row, the keypad's + and −; Shift with them moves the hole, as `]` and `[` do; Ctrl makes 1 px steps. **The key codes are taken from PJSR's headers and the tests send them directly: real key presses were not tried. Say which keys do what on your keyboard.**
- [ ] The size keys do not zoom the preview while a circle is selected; with nothing selected, + and − zoom as before.
- [ ] Dragging a circle feels right at fit and at 1:1 (it follows the mouse, the outline follows it); Escape during a drag puts it back.
- [ ] A reflection of the second ring (one farther out on the same line) is labelled "ring 2" and the outline sits on the image.
- [ ] Four reflections, then the fifth is refused ("4 reflections. Press Fit Manual Lattice (Enter)."; Add Reflection greyed).
- [ ] The ghost is drawn, sized and removed with the pattern; with one drawn, **Redraw Ghost** puts a new one in its place (Escape keeps the old one), **Remove Ghost** takes it away, and a click on its dotted line selects it under a reflection (D301).
- [ ] A pattern with no ghost drawn behaves as before (the centre reflection as in M11m).
- [ ] **Cancel manual lattice** keeps what you drew ("3 circles kept: Manual lattice continues with them."); **Manual lattice** again brings the circles back; **Clear** removes them (the star stays).
- [ ] Escape's four meanings: during a drag the circle goes back; after Add Reflection it disarms; with a circle selected it finishes it (as Done); otherwise it leaves Manual lattice, and the dialog stays open.
- [ ] An icon saved with the old marks (before M11r) still fits, and **Edit manual lattice** opens its marks as circles at the fitted size.
- [ ] A refractor shows no hole and no Vanes (the box cleared and greyed); its circles are filled discs.
- [ ] **Profile**: choosing a saved telescope sets the optic, the hole and Vanes. In the Profile line's **Profiles...**, the box **Vanes (spider)** beside the obstruction is saved with the telescope; a telescope with no vanes makes the search look for none.
- [ ] The run log holds the session: `manualStart`, `manualStar`, one `manualReflection` per circle (with its key presses and its first size), `manualGhost`, `manualFit` (`node tools/read-run-logs.js --brief <file>`).
- [ ] The bar's three rows fit at the dialog's smallest size with no label cut; every control has a tooltip.

**Marking the pattern by hand (M10e)**

- [ ] **Mark by hand** starts marking: the bar under the preview shows the prompt and Ring / Mark the middle / Undo last / Clear / Fit pattern / Cancel marking (M11h); Apply, Detect again and the folds are disabled. Each bright star shows a small cross.
- [ ] After the first click the dashed outline follows the mouse; after two opposite clicks (mono) or a third in another ring (colour) the outline rests on the marks and **Fit pattern** lights up. The outline sits on the reflections.
- [ ] A mark can be dragged, nudged with the arrow keys (1 px, Shift 10 px, Ctrl 0.1 px), removed with Backspace (the last) or Delete (the selected); keys 1 to 6 set its ring, and the outline changes accordingly. Escape leaves marking (keeping the marks, M11h) and the dialog stays open.
- [ ] Clicking a star's cross makes it the chosen star (drawn white); clicking it again lets the tool choose.
- [ ] **Fit pattern** shows the busy display with Cancel; Cancel leaves everything as it was. After the fit the status line says "pattern marked by hand …", the list of sources shows "by hand", and the correction removes it.
- [ ] With the marked source selected, the button reads **Edit marks** and **Remove marks** is enabled; Remove marks brings back what the tool found by itself.
- [ ] On the contributed H-alpha sub (no telescope information) and on the OIII master: two clicks on first orders give the pattern; on Sirius (colour) three clicks do.
- [ ] A process icon made after marking, dropped on the same image, gives the same corrected image.

**Marking by hand revised (M11h)**

- [ ] **The owner's check:** from a fresh dialog, with no help but the screen, mark the OIII master, the H-alpha master and one broadband master (Blue, Green or Red) of the M42-field set, and say where it stopped you. Expected: OIII from two reflections on one side of the star; H-alpha from its one reflection (better with Mark the middle); the broadband master from one reflection with Ring set.
- [ ] With nothing found, the status line ends "If you can see the reflections, press Mark by hand (under the source list) and click on them." Before a search has finished, Mark by hand is greyed and its tooltip says "Available when a search has finished."
- [ ] While marking, a banner in the preview's top left corner reads "Marking by hand: click the middle of a round reflection", then "1 marked: click another, or press Fit pattern", then "Ready: press Fit pattern (Enter)". It stays readable over bright nebula and over the outline.
- [ ] **Fit pattern** is drawn as the default button; Enter fits whether the preview or the bar has the focus. While it is greyed, its tooltip says what is missing.
- [ ] A click with a small hand movement (up to about 5 screen pixels) places a mark; a longer drag pans.
- [ ] The **Ring** box shows the selected mark's ring (the mark placed last is selected); choosing 2 moves the outline at once. The keys 1 to 6 change the box too.
- [ ] The pattern's middle is drawn as a small ring with a dot, dashed while the tool chooses it. **Mark the middle** and a click place it (solid); dragging it moves it; Delete with it selected makes it dashed again. The prompt says where the middle comes from (the round ghost, the saved pattern, or the star).
- [ ] **Cancel marking** (and Escape) leaves marking; the status line says "2 marks kept: Mark by hand continues with them."; Mark by hand brings them back; **Clear** removes them for good. Nothing of it is in the icon.
- [ ] After a fit, the source's status line ends "Check the outline against the reflections, then press Apply. Edit marks changes them."; on a nebula master whose first fit wandered off it also says "Fitted with a sky under each reflection, because the plain fit followed the nebula." The console report gives the line "marked by hand: centre from …".
- [ ] The bar's controls fit in one row at the dialog's smallest size, with no label cut.
- [ ] No button's text is cut anywhere in the side panel (Leave out area, Clear, Use suggested area on one row, "Left out of the search: …" under them), in any of its sections, or in the marking bar, including the texts that change (Enable and Disable S1, Edit manual lattice, Analyse again, Click the middle, Cancel) (the owner's request, 2026-12-02).

**Vane shadows with few reflections, a vane amount per reflection (M11j)**

- [ ] **The owner's check:** open the uncropped M42-field SII master, type f/7.94 or f/7.95, and mark the reflections at about (3170, 2594) and (1452, 876) with the star at (1530.5, 2565.5); Fit pattern. The line under the Lattice controls and the source's status line read "Vane shadows at 43.4° and 133.2°, each seen in 2 of the 6 reflections in view. With so few in view, check them in the preview: …". The overlay draws the cross in every reflection; after correction, at an extreme stretch, look along the strips of (1,0) and (0,−1): no dark or bright line left that was not there before. Vane shadows at 0 turns them off.
- [ ] The cropped SII master marked at (3067, 2506) and (1349, 788): the same shadows (about 43.5° and 133.3°).
- [ ] With no shadows drawn (OIII, H-alpha, a refractor image), the line under the Lattice controls says why in a sentence, and the greyed vane rows' tooltips repeat it.
- [ ] Reflections: select (1,0) on SII. **Vane shadows** (under Floor) is enabled; set it to 0: only that reflection's strips change (the correction now goes straight through them), its vane lines leave the overlay, the box reads "Vane shadows here: 1.00 × 0.00 = 0.00 of the measured strength.", and the Set column reads "hand V". Set it to 2: its strips are drawn twice as dark; the other reflections do not change. A double-click returns 1.
- [ ] Vane shadows at 0 under Vanes: the reflection's slider greys, its value stays, the box says "Its vane value (2.00) is not used: …". **Suggested** keeps it; **Copy to class** does not copy it; the reflection's **Reset**, **Reset all** and **Reset all controls** clear it. Apply with a value: the output matches the preview at 1:1 and the console report lists "vane shadows 2.00 (by hand)" for that reflection.

**The centre reflection (M11m)**

- [ ] **The owner's check:** the uncropped M42-field SII master at f/7.95, marked as above (M11j), **Fit pattern**. The status line ends "Centre reflection removed (edge … sigma)." and the donut about the star is gone at a hard stretch; the Reflections list has a row "S… (0,0) 575 px" (Amount, Slope, Moved work on it). Untick **Centre reflection**: the donut comes back at once ("Centre reflection left in the image"), tick it: gone again, with no busy display. On a pattern the tool found by itself (the contributed H-alpha master), tick it: "Fitting the centre reflection" shows for a few seconds once; untick and tick again: at once. **Search harder**, then **Enable** on SII: the status line names the centre reflection too. Apply: the output matches the preview at 1:1, the console report has a "centre reflection:" line, and a process icon made then carries the box.

**The edges of one reflection (M11n)**

- [ ] **The owner's check:** the uncropped M42-field SII master at f/7.95, marked as above (M11j), **Fit pattern**, Reflections, select (1,0). Under **Edges**: Rim 0.35, Outer edge 1.1 %, Soft edge 0.020; beside Moved: Amount 1.16, Moved (9.0, 3.0), Hole moved (−1.0, −6.5) (R39's values, rounded to the steps; the others are in CHANGELOG, M11n). At a hard stretch the bright line along its outer edge and the raised look of its hole fade; the Set column reads "hand E"; the selected disc's rings show the outer edge 1.1 % larger and the hole's ring moved up. Then tune each by eye.
- [ ] **Arrow keys move: hole**: the arrow keys move the hole (the Hole moved fields follow), Escape puts it back; back on "reflection" they move the reflection. A disc without a hole greys Hole moved and the choice.
- [ ] **The arrow keys on a reflection (the owner, 2026-12-03):** untick **Markers**. Click a row in the Reflections list: Right moves Moved x by +1.00, Shift+Down Moved y by +10.00, Ctrl+Left Moved x by −0.10, at fit and at 1:1 alike; the list's row does not change. With the Markers on, click the star's cross, then the same row again: the keys go back to the reflection. Markers off again, click another disc in the preview (Markers still off): it is selected and the keys move it. Escape undoes the key moves.
- [ ] Double-click each slider and each Hole moved field: back to 0, the E goes. **Copy to class** gives the class's other discs the four values, Hole moved turned with each disc; **Suggested** and **Clear suggested** keep them; **Reset** clears them. The centre reflection's row takes Rim, Outer edge and Soft edge (Hole moved too when it has a hole). Apply: the output matches the preview at 1:1, the console report lists "rim +0.35, outer edge +1.1 %, soft 0.020, hole moved (-1.0, -6.5) px (by hand)", and a process icon carries them.

**The run log (M11q)**

- [ ] **The owner's check:** open the tool on the M42-field SII master (the published copy). The Process Console prints "MicroLensReflection Removal: this session's run log is C:\Users\…\MicrolensReflectionRemoval\logs\mlr-<date>-<time>-<image>.jsonl". Detect, mark or Analyse and adjust as usual, then **Apply**: the console prints the path again ("the run log of this session is …").
- [ ] After an Apply with the log on, the log holds a `fitRecord` line (`node tools/read-run-logs.js` lists it under "Fits by telescope") (D330).
- [ ] **Run log...** (lower left): the window shows the sentence that the log stays on this computer, **Folder** and **This session** in read-only fields, the line "n logs, … KB. The oldest are removed beyond 200 logs or 20 MB.", the box **Keep a run log of each session** ticked (it is on until switched off), **Add a note** and **Close**; the button in the main window reads **Run log (on)...**, the one in **Report a problem** **Log Settings...**. The session's path is selected when the window opens: **Ctrl+C**, then paste it into Notepad: it is the file's full path. Hover each control: a plain tooltip.
- [ ] Type a note ("the ring of (1,0) still shows on the left") and press **Add**: "Note added."; the file's last line is `{"t":…,"e":"note","text":"the ring of (1,0) still shows on the left","by":"user"}`.
- [ ] In a terminal: `node tools/read-run-logs.js --brief <the file>` prints the session in a few KB (the image, what was found, each Analyse a line per reflection, the values changed first → last, Apply, the end); `node tools/read-run-logs.js` summarises the whole folder. Paste the brief into a prompt.
- [ ] Untick **Keep a run log of each session**: "The log is off: this session is not logged from now on.", This session reads "not logged", the note line greys; close and open the tool again: no new log, the console prints no path. The button in the main window then reads **Run log (off)...**. Tick the box again: this session's log is written, from its start; the next session logs again.
- [ ] **Report a problem...** (at the bottom of all three windows; D448): type a few words, press **Make the report**: the desktop's folder opens with `MLR-report-<date>-<time>.zip` selected. Open the zip: `summary.txt` starts with your words and holds no folder and no account name; `window.jpg` is the window as it was. **Open GitHub Issues** opens the page in the web browser. `node tools/read-report.js <the zip>` prints the summary.
- [ ] The same with **Add a small copy of the image** ticked, on a real master: the file stays under 25 MB, and `node tests/local/node-real.js report file=<image-copy.xisf that read-report.js wrote>` finds the same pattern as the dialog did (D451).
- [ ] Close the dialog with its X while a detection runs: the log ends with `"outcome":"closed","during":"detect"`. Close it without Apply after adjusting: `"outcome":"closed"`, and the end's `adjust` holds the values you left.
- [ ] Drag a slider for a few seconds and stop: one `change` record about 2 s later (its `n` the steps seen, `dur` the drag's length), not one per step; a run of arrow keys on a reflection is one record with `"via":"keys"`.

**The finer measurement (M11p)**

- [ ] **The owner's check:** the uncropped M42-field SII master at f/7.95, marked as above (M11j), **Fit pattern**, Reflections, **Analyse**: as quick as before; the summary ends "The finer measurement would take about … s: Analyse finely." (question 100, D226: only from the button). Press **Analyse finely (about …)**: about 40 s at PixInsight's measured rate, 10 s in Node. While it runs the status line counts "Measuring edges on the full image: reflection 3 of 7". Expected from the scorer (`score-m11p.js`, 2026-12-04, Node): the summary reads "Edges: measured on the full image on 7 of 13 reflections in … s, 1 suggested."; (−1,0) gets **Soft edge** 0.052 (M11o: 0.063) and its box reads "Measured on the full image. Analyse measured its edges and set: soft 0.052. Its edges give an amount of +7 % ± 72 % and a move of (-16, 7) ± (6, 5) px: within the uncertainty."; its outer line 22.6 → 19.2 % (M11o's 19.0). No reflection gets an amount or a place. Select (0,−1): "… Its edges give an amount of +121 % ± 39 % and a move of (-3, -5) ± (5, 5) px: within the uncertainty. Its two edges ask for different amounts; try Slope." Try **Slope** there by hand and judge the result at a hard stretch.
- [ ] **Analyse finely:** on the contributed Hα master (9576 × 6388), **Analyse** stays quick, because at PixInsight's measured rate (3.6 s per megapixel of boxes) the finer measurement would take about 3 minutes: the summary ends "The finer measurement would take about … s: Analyse finely." and the button **Analyse finely (about m:ss)** appears beside Analyse. Press it: the busy display counts the reflections, **Cancel** stops it and the summary reads "Analyse was cancelled: nothing was changed."; pressed again and left to finish (several minutes in PixInsight: 85 s in Node), (−1,0) gets Hole moved (7.7, 6.6) and (1,0) Hole moved (9.5, 8.4) with its place revised, and the button goes. Note the time it took, against the estimate on the button.
- [ ] On a reflection over nebula where the finer measurement does set an amount or a place (none of the masters in hand; a drawn scene's image, as the dialog test makes it): the box reads "On nebula: amount 0.74 (was 1.00) and moved by (+1.5, -1.0) px, from its edges.", the Set column "sugg."; change the amount by hand, **Suggested** puts 0.74 back, **Clear suggested** returns it to 1 and the position to 0.
- [ ] Hover **Analyse finely**: "Measures each reflection's edges on the full image instead of the reduced copy. Slower. On reflections over nebula it can also suggest the amount and the position."

**Analyse and the edge values (M11o)**

- [ ] **The owner's check:** the uncropped M42-field SII master at f/7.95, marked as above (M11j), **Fit pattern**, Reflections, **Analyse**. Expected from the scorer (`score-m11o.js`, 2026-12-04): the summary has the line "Edges: measured on 7 of 13 reflections, 1 suggested."; (−1,0) gets **Soft edge** 0.063 at once (the slider shows it, the Set column "sugg. E", the Analysis column "soft 0.063"), and its box reads "Analyse measured its edges and set: soft 0.063."; at a hard stretch its outer edge's bright and dark pair fades (its outer line 22.6 → 19.0 % of its brightness). Select (1,0) and (0,−1): no edge value, and their boxes give the measure ("Its edges show no clear difference from the pattern's (rim +0.36 ± …)" or "Its edges seem to ask for soft …, but drawn that way its edge lines would not get cleaner: nothing is suggested."). Tune from there by hand; a second **Analyse** sets nothing new.
- [ ] On (−1,0), move **Soft edge** to 0.03: the Set column reads "hand E", the box "Analyse measured its edges and would set: soft 0.063; your edge values are kept. Suggested takes Analyse's."; **Suggested** puts 0.063 back; **Clear suggested** returns it to 0. Set **Rim** 0.2 by hand on another reflection and **Analyse** again: its four are kept and the summary counts it as kept.
- [ ] Hover the four edge controls, **Analyse** and **Suggested**: each tooltip says that Analyse may set the edges ("Analyse sets it where this reflection's edges clearly ask for it.").
- [ ] Apply after Analyse: the output matches the preview at 1:1 and the console report lists "soft 0.063 (suggested)" for (−1,0).

**Analyse and the vane amount (M11l)**

- [ ] **The owner's check:** the uncropped M42-field SII master marked as above (M11j), Fit pattern, open Reflections, **Analyse**. No reflection gets a vane value. Expected from the scorer (`score-m11l.js`, 2026-12-03): since M11i, Detect finds a pattern by itself on this master, and your marks fit a second one. Neither has vane shadows, so nothing is measured and the summary has no vane line. Without M11i's step (as R38 measured it), the marked pattern alone has its shadows: one reflection, (−1,0), is measured well and reads the common depth (1.02 ± 0.28), and the others lie on nebula. Note whether the two patterns at the defaults look right to you. Wherever a pattern has vane shadows drawn, the summary line ends "Vane shadows: measured on … of … reflections, none suggested.", and each disc's box gives its measure ("Its vane shadows measure … times the pattern's: no clear difference." or "could not be measured well here …"). There, set **Vane shadows** on one reflection by hand (for example 1.3): its Set column reads "hand V", and a second **Analyse** keeps your value.
- [ ] On an image where Analyse does set a vane value (none of the masters in hand; a drawn scene's image, as the dialog test makes it): the slider shows the value, the Set column reads "sugg. V", the Analysis column "vanes 1.60", and the box "Analyse measured its vane shadows at 1.60 ± … times the pattern's and set 1.60."; change it by hand, **Suggested** puts it back, **Clear suggested** returns it to 1.

**A pattern needs a source (M11k)**

- [ ] **The owner's check:** the cropped M42-field Blue master by the three steps (f/7.94, **Use suggested area**, **Detect again**): nothing is removed, and the status line reads "No reflection pattern was accepted. …" then "Found a pattern about the star at (3803, 203), but that star is too faint to cause it (the pattern would hold 11 times the star's light): not removed." with no "6 or more is needed" for it. The list of sources has no row that is used; it lists the candidate about the star near (1431, 2476), its line ending "its score is 2.0 times the turned pattern's; 3 is needed"; **Add star** on (3803, 203) removes the pattern with the warning line "! The star you added at (3803, 203) is too faint to cause …"; the console report has the "Pattern not removed (no source): …" line.

**The longer search, a sky under each reflection (M11i)**

- [ ] **The owner's check:** the cropped M42-field OIII master at f/7.94: **Leave out area** over every row above y 1900, the whole width (about 61 % of the image), then **Detect again**: nothing is found, and the status line ends "[Search harder] also runs a longer search, with a sky fitted under each reflection (about … s); what it finds is shown, not removed." Press **Search harder**. Expected from R34's prototype (not yet run through the built tool, `tests/local/score-m11i.js` holds it): the busy display reaches "Nothing found yet: a longer search, with a sky fitted under each reflection, star 1 of …"; nothing is removed; the status line reads "A longer search found a possible pattern (score 5.7 times a turned pattern's). What it finds is never removed unasked: the outline shows it. Enable it if it sits on the reflections." and a dashed amber outline sits on the reflections, its middle near (1372, 2494). **Enable** removes it, the line and the amber outline go; **Disable** brings both back. The console report has "longer search (a sky under each reflection, only from [Search harder], its finds a candidate): … a candidate K 9352.1 px …".
- [ ] The cropped SII master at f/7.94, no area drawn: **Detect** finds nothing by itself, with the [Search harder] line above (since D245 the whole time of [Search harder]; since M11s "about 34 s in all, longer if a finer pass finds something to refine": this master's forced pass refines, so [Search harder] took 105 to 107 s in PixInsight, 2026-12-05). Marking it (M11j's marks, the star at (1427.5, 2477.5)) gives one source, disc about 577 px (Node, 2026-12-03). **Search harder** offers the pattern (score 21.0 times, disc 560 px); known, not fixed: **Enable** and then marks give two sources on the same pattern (560 and 577 px), so use one or the other.
- [ ] Nothing is ever removed by the longer search alone: after **Search harder** on any image where nothing was found, no row in the list of sources is used until **Enable**.
- [ ] The busy display's Cancel during the longer search leaves everything as it was.

**Geometry, Refit amplitudes, Add star (M11a)**

- [ ] Opening **Geometry** closes the other sections, but not Set Up and Detect. With a found pattern its fields show the measured values beside them; with none it reads "No pattern to adjust. Use Mark by hand or Add star." and the fields are disabled.
- [ ] With Geometry open, the preview shows the markers: diamonds on the reflections, a small square on a first-ring edge, the + at the centre, a circle per copy (IC2220 master with both pier sides).
- [ ] Dragging a first-ring diamond scales the whole pattern; an outer diamond changes Ring spread (colour) or Distortion (narrowband); the square changes Disc radius. During the drag only an outline follows the mouse, without lag on the full-size frame; the correction is drawn again on release. Escape during a drag takes it back.
- [ ] Typing a value in a field moves the outline and the correction the same way; **Reset geometry** puts the measured values back.
- [ ] **Refit amplitudes** after a move shows the busy display; afterwards Leftover in the moved discs is lower. A later change makes the status line say the brightness was measured before it. **Reset all controls** returns to the fitted brightness.
- [ ] **Fit from here** opens marking with marks on two (mono) or three (colour) reflections where the pattern is drawn; **Fit** gives the pattern "marked by hand".
- [ ] **Add star** puts the preview in its one-click state ("Click the star whose reflections were not found", Cancel); Escape leaves it. Clicking an existing source's star is refused ("That star is S1 already."), clicking empty sky is refused ("No star was found there…"), and the dialog stays as it was.
- [ ] On the contributed H-alpha sub, a field star added gives "No pattern was accepted about the star you added …" and nothing is removed; **Enable** then removes its best candidate.
- [ ] An added star whose pattern is found shows "star (added)" in the list of sources and "(added)" in the status line; with it selected, **Remove star** brings back the detection's result.
- [ ] The rows under the list of sources show every label whole: Enable or Disable with the source's name, Search harder, Add star, Manual lattice, and the buttons of the selected source (Edit and Remove manual lattice, Remove star).
- [ ] **Disable** (D89, D357) on a source the tool found: its green check under Used becomes a red X, "disabled by you" stands beside the button, the X on its star turns red, the status line says its reflections are left in the image, After shows them untouched, and the button now reads **Enable**, which brings it back as it was.
- [ ] On the contributed OIII sub (the single 600 s exposure): every false source can be disabled, and the real one stays removed. Detect again disables them again.

**Telescope profiles and plots (M11b)**

- [ ] The IC2220 master opens with **Telescope** on Auto or Profile and **Profile** on PlaneWave CDK20 ("matched" or "chosen"). Setting Telescope to Auto lets a chosen profile go.
- [ ] On that master, tick **Draw vanes by hand** (step 3, Vanes): it starts at 40, 129.5; the overlay's lines lie along the star's spikes; **Vane shadows** near 0.3 leaves no dark or bright line; **Refit amplitudes** clears the note.
- [ ] There too, **Vanes left/right** and **Vanes up/down** move the drawn lines in every reflection at once, and the line under them says how far from the middle they cross.
- [ ] Without **Draw vanes by hand**, the IC2220 master's reflections have soft shadows at 40° and 129.5°, and the line under the vane controls says "drawn from the telescope profile … not measured in this image". **Vane shadows** at 0 turns them off; **Vane angle** turns them, and the overlay's lines with them, by up to 90°.
- [ ] With the WBPP log read, the line under the vane controls of the IC2220 master says that its frames are turned both ways. On a stack of one camera angle and one period the shadows are found, "crossing … px from the middle of each reflection".
- [ ] With a telescope profile that has no vane angles, the M42-field SII and Hα masters (Other filters in use) show the vanes right after the detection, near 43° and 133° (D335).
- [ ] **Draw vanes by hand** puts a cross with four round grips on a reflection. A grip turns both lines, with Shift one; the arrow keys turn it too; a click on another reflection moves the cross there; while it turns, the correction follows. **Keep angles in profile** says what it kept, and greys (D336).
- [ ] In the Profiles window (**Profiles...**), a typed angle marks the telescope "changes not saved" and **Save** becomes available; **Close** asks: Yes keeps, No drops, Cancel stays. **Set on image...** closes the window with the cross on the image (D337).
- [ ] The window's close box and Escape close the window; during a search they stop it.
- [ ] On the IC2220 master: **Save...** (Profile line) shows the pattern's numbers, the offset, the ghost and the vanes with their angles, with the matched telescope selected; **Save** writes it and the status line says so; **Cancel** writes nothing.
- [ ] Open the next image from the same telescope and filter (or the same image again): the **Profile** line names it, and the console's plan lists a seed "saved …". Remove the focal ratio from the Telescope row and Detect again: the row reads "profile".
- [ ] **Profiles...**: the saved telescope is listed with its filter and binning, its obstruction, vanes, aperture and focal length can be changed; **Rename** and **Forget results** work; **Export...** writes a file that holds no file name, date or object name (open it in a text editor); **Import...** of that file shows what it would replace and asks first.
- [ ] Choose **None** in the Profile line and press Detect again: the search runs without the saved seeds.
- [ ] **Plots...** opens the window: the search curve shows the fitted scale above the line at 6; the reflection profile of the first ring shows "left" near zero across the disc. **Write values to the console** prints the numbers.

**Shift edges (owner, 2026-12-01)**

- [ ] All Reflections at Once: **Shift edges** sits under Soften edges with its slider in the middle. Drag it left: the outline's discs shrink and a bright rim left at the disc edges fades; drag it right: they grow. On ring-shaped discs the hole grows with the disc. A double-click returns it to the middle; Apply writes what the preview shows.

**The stacking log (M11c)**

- [ ] On the IC2220 Hα master: **Read WBPP log...** opens in the run's `logs` folder; choose the run's log. The row reads "179 subs: 59 as the image, 120 turned 180° (0.32 : 0.68); plain registration" in the warning colour, and the status line says to press Detect again.
- [ ] Detect again: the status line's orientation warning names the shares by weight and the stacking log, and lists the Stacking, Registration, Orientation and Local normalization lines. The correction looks as before (the log changes what is said and saved, not what is removed, on this master).
- [ ] The same log on the master **opened from its file** is accepted, not refused with "names no integrated files" (D298).
- [ ] Read the log on another master (the OIII master, or any image not made by that run): it is refused with its reason, and nothing changes. **Forget** clears the row.
- [ ] Drag the New Instance triangle to the workspace and look at the icon's parameters: `stacking` holds numbers and words only, no folder or file name.

**The last session's set-up, the logs, New... and Clear (D361 to D367)**

- [ ] Read a WBPP log that is not this image's: a window says why it is not used and where the right one is; the Stacking log row reads "not this image" in orange, **Forget** clears it.
- [ ] Read the `ProcessLogger.txt` of this image's run: the row reads "... exposures, ... nights; not which were turned" and the status line names the full log.
- [ ] With other filters' masters open, Apply, close them and start the tool on the next filter's master: "Bringing back your last settings" is shown, the status line says what came back, the images are not seen as windows, those too near in colour are named as left out, and after closing the tool no window is left that was not there.
- [ ] Start the tool again on the same image without an Apply over it: the left-out areas and the adjustments of the last session are there.
- [ ] **Reset to defaults** asks; after Yes every control is as on the first start, **Detect again** is asked for when step 1 changed, and the saved telescopes are still in the Profile list.
- [ ] On an image from a telescope without a profile (D464), the line under the Profile list names it ("Takahashi TOA-130, 992 mm, f/7.6: no profile yet"). **Profiles...** has it selected, filled in; **Close** without a change does not ask. **Save** keeps it and it is the profile in use. When the obstruction is not known its field is empty, and **Save** asks for it.
- [ ] **New...** (Profile line, and in the window of **Profiles...**) asks for a name; the list has it with "new, not saved"; after **Save** and **Close** it is the profile in use.
- [ ] **Clear** beside **Use survey pictures automatically** is grey without kept pictures; its tooltip says how many there are; pressing it empties `MicrolensReflectionRemoval/surveys` in the home folder.
- [ ] A plate solved image, **Create a new image**, **Copy astrometric solution** ticked: the new image shows the same coordinates under the pointer. Unticked: it has none. With **Overwrite** the box is grey.

**Disable and Enable per reflection, Ghost correction (D368, D369)**

- [ ] Start on a master with ghosts: the list has them with a red X, the line under the preview says that they stay in the image, their circles in the preview are dashed, the Ghost sliders are grey, and After shows them as in Before.
- [ ] Tick **Ghost correction**: they are removed at once, without a new detection. Close and start again: the box is as it was left. Untick it and **Enable** one ghost: only that one is removed.
- [ ] Select a reflection of the grid, set its Amount to 1.5, press **Disable**: it is in After exactly as in Before, its outline is red, its row has a red X, and its sliders are grey. **Enable**: it is removed at 1.5 again.
- [ ] **Analyse** gives a disabled reflection nothing. **Apply** writes what After shows.
- [ ] An icon made with 1.0.8 or earlier still removes the ghosts.

**Stacked reflections (D296, D297)**

- [ ] On the IC2220 Hα master, with the log read and after Detect again, the status line says that a reflection can be several donuts lying on each other. Reflections: **Find stacked reflections** takes about 20 s and reports 3 donuts, up to 92 px apart (about a third of the light each), 8 of 17 reflections drawn so with the telescope profile that has the vanes (10 without a profile), and that the log agrees.
- [ ] S1 (1,0) and S1 (2,0) carry an **S** in the Set column, and the outline shows three donuts there. Untick and tick **Stacked** on S1 (1,0) at a hard stretch: the double dark arc at the hole is weaker with it.
- [ ] In the Removed view the donuts of S1 (1,0) show the vanes' dark lines, crossing in each donut's hole; the line under the vane controls says what they are (D299).
- [ ] **Blur** (under Stacked) is greyed on a reflection that is not stacked. On S1 (1,0) it makes the donuts softer to the right and sharper to the left (D300).
- [ ] While Amount, Slope or Blur of one reflection is dragged, at fit and zoomed in, the stars and the sky stay exactly as they are; only that reflection changes. The same with Disc size (D302).
- [ ] **Hold: automatic** shows the correction without the stacked donuts; **Reset** takes them off the selected reflection, **Reset all** off all.

**The fit after a detection, the Profile list and Details (D348 to D350)**

- [ ] On the M42 Blue master the detection goes on by itself to take the stars out of a copy and to fit the edges. The line under the preview then reads "Found ... reflections around S1, with their edges fitted. Ready to apply."; nothing says "Adjusted by hand" (D348).
- [ ] **Cancel detection** during that fit keeps the reflections as detected, and the line says to press **Fit edges** (D348).
- [ ] Change a reflection's Amount and press **Reset all**: the fitted edges stay. Press **Undo fit**, then **Reset all**: they stay away. **Detect again** fits them again (D348).
- [ ] Start the tool and press **Cancel detection** at once. Set **Telescope** to **Profile**: the Profile list holds every telescope, and one can be chosen (D349).
- [ ] After a detection only one or two sentences stand under the preview. **Details** opens and closes the rest; the preview gives and takes the room, and the window keeps its size. The next start opens it as it was left (D350).

**Fitted edges (D306 to D309)**

- [ ] On the IC2220 Hα master, **Find stacked reflections** goes on to take the stars out of a copy and to fit the edges by itself (about 40 s in all). The summary then also says "Edges fitted in all 3 donuts", the outer edge at about 107 % and the hole's at about 51 %. With Contrast on, the dark ring round S1 (2,0) and the arcs of S1 (1,0) are much weaker than after **Undo fit**.
- [ ] The Set column shows **S fit**; the selected reflection's marks lie on its edges. **Undo fit** brings back the picture from before.
- [ ] On an OIII master of a reflector whose reflections are single donuts: **Find stacked reflections** says there are none; **Fit edges** makes the large donut to the right of the star almost disappear. The box now reads **Fitted edges**.
- [ ] On the IC2220 Hα master, on the computer that has its calibrated exposures, with the log read: the status line ends "... measures them in the exposures themselves, which are on this computer". **Find stacked reflections** reads them (the count is in the progress line), names 3 places up to 100 px apart (69, 51 and 56 exposures) and fits the edges. With a hard stretch the arcs at S1 (1,0), the ring at S1 (0,-1) and the edges at (2,0) and (-1,0) are gone or hardly to be seen; **Undo fit** brings them back. A second time the exposures are not read again (D431).
- [ ] On the same master, with its continuum-subtracted version ticked under Other filters: **Detect again** leaves it out and says that it was made from this image (D432).
- [ ] Edges: **Hole size** makes only the selected reflection's hole larger or smaller; double-click returns it to 0.

**Seeing small changes (D303 to D305)**

- [ ] On a real master, After: tick **Starless**. The busy display names the tool; after some seconds the stars are gone and the reflections are as they were. Untick and tick: at once. No window is left open.
- [ ] Tick **Contrast** too: the reflections stand out on mid-grey; the stretch's controls are greyed. Before shows them all, After what is left. The slider makes it gentler and stronger; a double-click returns it to 50.
- [ ] Select a reflection and drag its Amount, Slope and Blur, at Fit and at 1:1: only that reflection changes; nothing flickers or changes in brightness.
- [ ] With two star removal tools installed, choose the other one: it runs once. MLStarExtraction asks for its model file the first time.
- [ ] Apply with both ticked: the image written has its stars and equals an Apply without them.

**The background floor (M11e)**

- [ ] **5 Background Floor** is a section of its own. Before any rectangle, Use background floor, Follow the background (ticked), the level and Reset are greyed; Draw area is enabled; the line reads "Alt-drag a rectangle of clean sky in the preview."
- [ ] On the OIII master, hold Alt and drag a rectangle over clean sky beside the pattern: a dashed yellow band follows the mouse, and on release a yellow rectangle stays with the markers, Use background floor is ticked, and the two lines give the floor and "Lifts … of the corrected area; … of the removed light stays in". The dark rings beside the reflections are lighter in After (Extreme stretch); the grain looks the same; Leftover does not change.
- [ ] Without Alt the same drag pans; Alt-drag during Mark by hand or Add star is refused with "Finish marking first."
- [ ] **Draw area**, then a plain drag draws the rectangle (try it on Linux, where Alt-drag may move the window); Escape cancels it. A rectangle smaller than about 50 × 50 px is refused and the earlier one stays.
- [ ] **Floor level**: right lifts more (the second line's share rises), left less; a double-click returns −0.10. Each change redraws within a second, with no busy display.
- [ ] Untick **Follow the background**: the floor becomes one value; a rectangle on bright sky (in the star's glow) now puts reflections back elsewhere, and the line warns above 10 %. Tick it again: the share falls back.
- [ ] Untick **Use background floor**: the rectangle dims and the picture returns exactly to the one without it. **Reset all controls** leaves the rectangle (dimmed, floor off, level −0.10); the group's **Reset** removes it.
- [ ] Apply with the floor on: the console report has the "Background floor: …" line with its warnings; the output matches the preview at 1:1. A process icon made then, dropped on another image, measures the rectangle there (its own line in the console).
- [ ] Choose a rectangle on a reflection, over a bright star, on a gradient, or a small one: the matching warning appears under the two lines.

**The floor per reflection (M11f)**

- [ ] Reflections: select an OIII disc. **Floor** (under Direction) is greyed until the background floor is on; then the box reads "Floor here: −0.10 + 0.00 = −0.10 of the noise; … % of this reflection stays in." Move it to +0.20: within a second its dark rings lighten while its neighbours' do not change; the box and the Background floor group's third line ("1 reflection has its own floor value (+0.20).") follow, and the row's Set column reads "hand F". A double-click returns 0.
- [ ] Untick **Use background floor**: Floor greys, the value stays, the box says it is not used. **Suggested** and **Copy to class** keep it off the other discs; the floor group's **Reset**, the reflection's **Reset**, **Reset all** and **Reset all controls** clear it. Apply with a value: the output matches the preview at 1:1 and the console report lists "floor +0.20 (by hand)" for that reflection.

**Bright nebula, the flat-topped star, the focal ratio (M11g)**

- [ ] Open the M42-field SII master (no focal ratio in its header): the **Focal ratio** window asks once. Type 7.95 and press **Search**: the Telescope row shows f/7.95 and the search runs; nothing is found, the status line reads "Bright nebula covers 34 % of the image and may hide the reflections. Press Use suggested area …" and dashed light blue rectangles with the label "Suggested area to leave out: press Use suggested area" outline the nebula with the Markers on, with no fill (no blue rows). Press **Use suggested area** (eight rectangles), then **Detect again**: the pattern is found. Open the image again: the field says **remembered** and the window does not ask.
- [ ] The same image with **Search without it** (forget the remembered value first), Use suggested area and Detect again: nothing is found (the second disc size is off). Type 7.95 in the Telescope row and Detect again: found.
- [ ] **Leave out area**, then drag a rectangle over the nebula (x from 1700, y up to 1500): a dashed blue band follows the mouse, a light blue rectangle stays, the label reads "Left out of the search: 1 area, … % of the image", the status line "Left-out areas changed. Press Detect again." Detect again: found at the first attempt. Alt + Shift + click inside removes it; **Clear** removes all; Alt alone still draws the floor's yellow area.
- [ ] Untick **Suggest bright nebula to leave out**, Clear, and Detect again on SII with f/7.95: nothing is found and nothing is suggested. Tick it again.
- [ ] Blue, Green, Red masters: nothing is found and nothing is removed; **Add star** on the bright star near (1430, 2477) is not refused (a star whose core is flat just under the saturation level).
- [ ] A process icon made with an area, dropped on SII, uses it; dropped on an image of another size, the console says the areas were drawn on an image of another size and are not used.

**Icons, the history, Settings and Undo Apply (M12)**

- [ ] Run the icon test first (it leaves two synthetic masters in `tests/pi/output/icon/batch/`): `powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRIconTests.js -ScriptArgs make -Out tests/pi/output/icon/make.txt`. In your own PixInsight, put `MLRIconBatch_window.xisf` and `MLRIconBatch_windowGhost.xisf` in an **ImageContainer**, give it an output folder, open the tool on any image, drag its triangle out as an icon and drop the icon on the container: two corrected files are written to the folder and nothing is asked.
- [ ] Make an icon from the dialog, close PixInsight and open it again, drop the icon on an image: the image is corrected as before the restart (with the same version of the tool).
- [ ] On one real master: tick **Keep open after Apply**, press **Apply** (in place): the status line says "Applied to <id>.", **Undo Apply** is enabled and the Close tooltip reads "Close. The image stays as the last Apply left it." Press **Undo Apply**: the image is as it was (compare with a clone made before), the status line says "Apply taken back: <id> is as it was before." Apply again and close: in the History Explorer, drag the tool's step onto the workspace; the icon holds the session's settings (drop it on a clone of the original: the same correction).
- [ ] **Load settings...**: the window lists the last session ("Last session: <id>, W x H, <time>, applied") and the tool's icons on the workspace; **Load** brings back the adjustments and the preview shows them at once; the button is greyed while a detection runs, and its tooltip says "Nothing to load: ..." when there is nothing.
- [ ] Give an image a mask: the line "This image has a mask (<id>). The correction is written to every pixel; the mask is not used." shows under Output; an icon dropped on the image prints it on the console.
- [x] Questions 133 to 136 (design, top): the defaults (owner, 2026-12-06).

**The window on the screen (D284)**

- [ ] On a real master with many reflections, open **Reflections**, then **Shape** and **Edges** in it, then the other sections in turn: the window keeps its size and stays on the screen; the settings on the right scroll (the mouse wheel over them, or their bar), the opened section comes into view, and the wheel over the preview still zooms. With a reflection selected, the arrow keys still move it after scrolling. Make the window as tall as the screen, close it and open the tool on a smaller screen or a lower resolution: it opens inside the screen.
