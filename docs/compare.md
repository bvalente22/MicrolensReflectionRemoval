# MLR Compare: show what a correction did

Makes an animated picture of images that are open in PixInsight, one after the other in the same place: before, after, and the correction alone. The result is one file for a web page, a forum or a message: an animated WebP or GIF, or a WebM video.

It is the third script of [MicroLensReflection Removal](user-guide.md) and comes with it, in the same menu: **Script > MLR > MLR Compare**. **Help**, at the bottom of its window, shows this page.

## What the script is for

The difference that a correction makes is hard to see in two pictures side by side. When the two change places in the same frame, the eye sees at once what went away and what stayed. This script puts open images into such an animation. It was made for MicroLensReflection Removal, but it takes any images: before and after a noise reduction, a sharpening, or a different fit.

![Three frames of an animation of a made-up star: before the correction, after it, and the correction alone.](figures/compare-frames.jpg)

- **It takes** linear and stretched images, grey and in colour, of any size, in one animation.
- **It brightens linear images** for the animation only. Your images are not changed.
- **It can make the correction frame itself:** what the first image has more than the second one.
- **It can leave the stars out** of any frame, with a star removal tool installed in PixInsight.
- **It can make faint reflections stand out** with the same Contrast as in MicroLensReflection Removal, frame by frame.

## Step by step

The steps have the same numbers and names as the sections of the script's window.

### Before you start

Open the images you want to compare: for a correction, the original and the corrected image. They need not be saved. The script lists what is open when it starts, so open everything first. Then start it: Script > MLR > MLR Compare.

### 1. Open Images

1. **Click the first image, then the others with Ctrl held down.** The preview shows the image you clicked last, a linear one with an automatic stretch. If you see too little there, or too much, change **Preview stretch**; the frames are not affected. The numbers in front show the order in which the images will appear: the order of your clicks.
2. **Press Add.** The images are now frames, and the preview shows the first of them.
3. **Press Add correction** for a frame that shows only what the correction took away. Select the image before and the image after for it, in this order; if you have just added them, they are still selected.

### 2. Frames

1. **Press Play** under the preview to see the animation with its times.
2. **Change the order** with **Up** and **Down**. **Duplicate** shows an image once more, for example the image before again at the end. **Remove** takes a frame out.
3. **Set the time.** **Seconds per frame** is for all frames. To hold one frame longer, select it, tick **This one** and give its own time.
4. **Tick Starless** for a frame that you want to see without its stars. Faint reflections are much easier to see then. Tick it for the image before and the image after alike, or show each of them twice, with its stars and without. The frame's name then ends in "starless". The first time, the star removal tool takes a few seconds for each image with a graphics card, and some minutes without one.
5. **Tick Contrast** to make the reflections stand out. Do it for the image before and the image after alike: select both with Ctrl, then tick the box. The background turns mid-grey, light that is still there is lighter, and too much taken out is darker. Together with **Starless** this shows most plainly what the correction did. The slider beside it makes it gentler or stronger.
6. **Give the frames short names** if you like: select a frame and type under **Its name**, for example Before and After instead of the images' names in PixInsight.

### 3. Look

1. **Choose how linear images are brightened:** **Basic STF** is an automatic stretch like PixInsight's. **Boosted STF** is much brighter and shows faint reflections. **None** leaves them as they are. The slider beside the list takes every amount between them, and stronger ones. **PI Stretch** takes the stretch that each image has on PixInsight's screen instead.
2. **Choose where the names stand:** in one of the four corners, or in the middle at the top or the bottom. Untick **Show the name in the frames** if you do not want names in the picture.
3. **To show only a part of the images,** drag a rectangle over the preview. Every frame is cut to it. **Whole image** takes it back. A part around the star usually shows a correction much better than the whole field.

### 4. Output

1. **Choose the format:** **Animated WebP** for web pages, **Animated GIF (AstroBin)** where WebP is not taken, **WebM video (AstroBin)** where a site takes videos. For AstroBin choose one of the two that have its name: the animated GIF, which repeats without end, or the WebM video, which has better colours and a smaller file but ends after its rounds. AstroBin does not list WebP among the files it takes.
2. **Set the longest side** of the picture in pixels. 1200 suits most web pages.
3. **Choose the folder** and the file's name, and press **Create**. With **Open the folder when done** ticked, the folder opens with the new file in it. The window stays open, so you can change something and write another file.

## The window, control by control

![The window with three frames made from made-up images.](figures/compare-window.jpg)

### The preview

- **It shows what you clicked last,** in either list: a frame, or an open image. The line under it says which. Changing a frame, or pressing **Play**, brings the frame back.
- **A frame** is shown exactly as it will be written: its size, its brightness and its name. A small picture is shown enlarged, and a large one reduced, to fill the space.
- **An open image** is shown whole and without a name, with the stretch that **Preview stretch** says (see "The open images"). The line under the preview names it, for example "shown with Basic STF". What you set in step 3 is for the frames and has no effect here.
- **Drag a rectangle** over a frame to keep only that part of the images, in every frame. You can do it again inside the part. **Whole image** goes back to all of it.
- **Play** runs through the frames with their times, and **Stop** ends that. **<** and **>** go one frame back or on.

### The open images

The list shows the images that are open in PixInsight, with their size and kind. Click one to see it in the preview.

- **Grey** or **Colour**. An animation can hold both.
- **Linear** or **stretched**. An image counts as stretched when its history has a stretch in it that was not undone, or when its background is bright. A very dark image always counts as linear. If the script is wrong about an image, choose the stretch of its frame yourself (**Its stretch**).

**Add** puts the selected images into the animation after the selected frame, and so does a double-click on one image. An image can be added as often as you like.

**Preview stretch** says how the image you click is brightened in the preview. It changes nothing in the frames. The choices are the same as in step 3 (see "The look"). Linear images start with **Basic STF** and stretched ones with **None**, each time you open the window. Each of the two kinds keeps what you choose for it, so a stronger stretch for the linear images leaves the stretched ones alone. A double-click on the slider returns to the start.

**Add correction** makes a frame from two images of the same size: the first minus the second one. It takes the first two images you selected, or, with fewer than two selected, the first two images among the frames. It is black where nothing was changed, and its brightest light is white. Light that the correction added is not shown, unless the correction added more than it took away: then you see what it added.

### The frames

- **Up, Down, Duplicate, Remove** work on the selected frames, one or several. **Clear** removes all of them.
- **Seconds per frame:** from 0.05 to 60.
- **This one:** a time of its own for the selected frames. Untick it to give them the time of all frames again.
- **Its stretch:** how the selected frames are brightened, whatever step 3 says. Choose from the list, or move the slider for an amount of its own. **PI Stretch** works here for a stretched image too. For a correction, **None** shows its light evenly from black to white, and the more you give, the more its faint parts are lifted. **As set in 3 Look**, or a double-click on the slider, takes the frame's own stretch away again.
- **Starless:** shows the selected frames without their stars. The script uses the same tools as MicroLensReflection Removal: StarXTerminator, StarNet2 or MLStarExtraction. The list beside the box shows the ones that are installed in PixInsight and offers the choice, for all frames. When one that you have is missing there, install its module again in PixInsight (**Process > Modules > Install Modules**) and restart PixInsight: an update of PixInsight can leave modules out. The tool works on a copy of the image, once for each image, and your images keep their stars. The brightness stays as it was, so only the stars go. What a tool leaves of a very bright star stays in the picture. A correction needs no star removal, because the stars are the same before and after and cancel: the box does nothing for it.
- **Contrast:** makes faint reflections stand out in the selected frames, as **Contrast** does in MicroLensReflection Removal. The slider beside it goes from gentle to extreme; a double-click returns it to 50.
  - The sky, the nebula's glow and the star's glow become mid-grey, and the grain is smoothed. **Lighter** than that is light that is still there, **darker** means that too much was taken out. A reflection that was corrected well is gone in the frame after the correction.
  - Images that show the same picture are measured together, on the corrected one, as long as **Same stretch for images alike** is ticked in step 3. So before and after differ only by what was corrected. For that, put both into the animation, also when only one of them has the contrast. An image alone works too, but its own reflections then count as background in part, and stand out less.
  - **For a correction,** mid-grey is where nothing was changed, lighter where light was taken away and darker where it was added, as strong as the same change is in the frames before and after.
  - It takes the place of the stretch, so **Its stretch** is greyed while it is on.
  - In a field full of stars, tick **Starless** too: otherwise the stars fill the picture.
  - A faint ring close around the bright star that looks the same before and after is left of the star's own glow. It is no reflection.

![Above: before and after a correction with Boosted STF. Below: the same two frames with Contrast.](figures/compare-contrast.jpg)

- **Its name:** the text shown in the frame. At first it is the name the image has in PixInsight, as in the list of open images. **Starless** puts "starless" after it, and unticking it takes that away again. You can change the name afterwards.
- **The column Stretch** says how each frame is brightened. "Contrast 50" is a frame with Contrast and its strength. "Basic STF, as 1" means: exactly as frame 1. "STF 37" is an amount set with the slider. "Basic STF (none in PI)" means that you chose **PI Stretch**, but PixInsight shows that image without a stretch.

### The look

- **Stretch linear images:** how strong the stretch is, for all frames that have none of their own. Stretched images stay as they are. The script works its stretch out from each image by the same rule as PixInsight's automatic screen stretch with its standard settings: the sky becomes a dark grey, a quarter of the way from black to white. What you have set in PixInsight plays no part. The list has the presets **None**, **Basic STF** and **Boosted STF**, and the slider beside it takes every amount from 0 to 100:
  - at 0 is None, at 25 Basic STF and at 50 Boosted STF. The list shows the preset's name when the slider stands on one, and otherwise the amount, for example "STF 37";
  - between None and Basic STF the sky brightens evenly. Beyond Boosted STF the sky gets no brighter, but the contrast grows: the faintest reflections stand out, and so does the noise;
  - the picture follows while you move the slider. A double-click on it returns to Basic STF.
- **PI Stretch,** the last item of the same list, takes PixInsight's screen stretch instead: each image looks as it does on PixInsight's screen, with whatever you set there, by its automatic stretch or by hand. A linear image without a stretch there gets **Basic STF**, and so does a correction, which is on no screen. The script reads the stretch when its window opens.
- **Same stretch for images alike:** images that show the same picture, as before and after a correction, are brightened in exactly the same way, so only what was corrected changes between them. **Contrast** follows it too. With **PI Stretch**, they all take the stretch of the first of them that has one in PixInsight. Images through different filters are not alike. Untick it to brighten every image on its own.
- **Link the colour channels:** brightens red, green and blue alike. Leave it off for images whose colour is not calibrated yet: their background then turns grey instead of red or green.
- **Show the name in the frames** writes each frame's name in the picture. The list beside it says where: **Top left**, **Top centre**, **Top right**, **Bottom left**, **Bottom centre** or **Bottom right**, the same in every frame.

### The output

- **Animated WebP** files are small and in full colour, and every current web browser shows them. With **Quality** at 100 every pixel is kept exactly.
- **Animated GIF (AstroBin)** files work everywhere, also in old programs and forums. They hold at most 255 colours, so smooth colours are made of fine dots, and the files are larger. Grey images look the same as in WebP.
- **WebM video (AstroBin)** files are small and in full colour too, for sites that take videos; current web browsers play them. A video ends, unless the player starts it again: **Rounds** says how often all frames are shown before that, from 1 to 100. The time of each frame is kept to a twentieth of a second.
- **Quality:** for WebP and WebM, from 1 to 100. Lower values make smaller files, and 90 is hard to tell from 100.
- **Longest side:** from 100 to 4000 pixels. Images are made smaller for it, but never larger.
- **Images of different sizes:** the picture is as wide as the widest image and as high as the highest one. Smaller images lie in its middle, not enlarged, and the space around them is black.
- **The file:** an animated WebP or GIF repeats without end. A file that is there already is never replaced: the new one gets a number.
- **Open the folder when done** shows the folder in your system's file browser: File Explorer on Windows, Finder on macOS, the desktop's own on Linux.

What you set is kept for the next time, also the folder. The frames and **Preview stretch** are not.

## What is kept, and what else it starts

- **In PixInsight's own settings:** what you set in the window, with the folder you chose. Nothing about your images.
- **In the folder you choose:** the file you create.
- **In your system's folder for temporary files:** while it writes a WebP or WebM file, one small file per frame, `mlr_compare_...webp`. Each is deleted as soon as it has been read.
- **In the folder `MicrolensReflectionRemoval/logs`** in your home folder: a run log of each session, unless you turn that off with **Log Settings...** in the window **Report a problem**: what you set, what was written and any error, with the names and sizes of the images and the folder you chose. It stays on your computer.
- **On your desktop:** the file that **Report a problem...** makes, only when you press **Make the report** there. It holds that log without the folders, and a picture of the window if you leave its box ticked. Nothing is sent by the script: you attach the file to a message yourself.
- **Other programs:** your system's file browser, after **Create** while **Open the folder when done** is ticked, and after **Make the report**; and your web browser, when you press **Open GitHub Issues** in the window **Report a problem**. (**Starless** runs the star removal tool that you installed in PixInsight; what that tool does is up to its maker.)
- **The network:** the script itself uses none.

## Messages

| Message | What to do |
|---|---|
| "Select two images first, the one before and the one after the correction:" | Click the image before the correction in the list of open images, then the image after it with Ctrl held down, and press **Add correction** again |
| "A correction needs two images of the same size:" | The two images were cropped or scaled differently. Use two of the same size |
| "A correction needs two images of the same kind:" | One image is grey and the other has colours. Use two grey ones or two in colour |
| "One frame. An animation needs two or more:" | Add another image |
| "The images differ in size" | Nothing, if you want it so. The smaller images lie in the middle, on black |
| "The stars of" one or more images "could not be removed" | The rest of the message and PixInsight's Process Console say why, for example a missing licence. The frames keep their stars. Tick **Starless** again to try once more, or choose another tool |
| "The folder is not there any more. Choose another one." | Choose a folder that exists |
| "The file could not be written:" | The rest of the message says why. Often the folder is write-protected or the disk is full: choose another folder |

## Limits

- **The images are not aligned.** Before and after must show the same part of the sky in the same place. Register them first if they do not.
- **Only whole images are listed,** no previews. Drag a rectangle over the picture for a part.
- **The open images are read when the window opens.** To add one that you open later, close the window and start the script again.
- **An animated picture has no pause button.** For long sequences choose **WebM video (AstroBin)**.
