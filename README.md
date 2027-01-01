# MicroLensReflection Removal

<a href="https://www.buymeacoffee.com/bvalente"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="40"></a>

Three PixInsight scripts for the reflections that a camera window or a filter adds around bright stars. The first one removes the pattern from your linear images, the second one evens out the star's glow in the combined colour image, and the third one shows what a correction did.

![An animation of three frames: a bright star with a grid of ring-shaped reflections around it, the same image after the correction, and the reflections that were removed.](docs/figures/readme-animation.gif)

*Before, after, and what was removed. MicroLensReflection Removal corrected this made-up H-alpha image, with the angles of the telescope's vanes known from a profile, and MLR Compare made the animation.*

## The three scripts

All three are under **Script > MLR** in PixInsight, and each has a **Help** button that opens its documentation.

| Script | What it does | Run it on |
|---|---|---|
| [MicroLensReflection Removal](#microlensreflection-removal-1) | Removes the grid of faint reflections around a bright star | The linear master of each filter, or of a one-shot-colour camera, straight out of WBPP |
| [MLR FixStarGlow](#mlr-fixstarglow) | Evens out the colour of the glow around a corrected star, and gives it the star's own colour by photometry | The linear colour image made from the corrected ones |
| [MLR Compare](#mlr-compare) | Makes an animated picture of images before and after a correction | Any images that are open, linear or stretched |

### MicroLensReflection Removal

The sensor's microlens grid diffracts the light of a bright star, and the camera window or the filter in front of the sensor reflects it back. The result is a lattice of faint discs, often ring-shaped, lined up with the sensor, and sometimes a larger ghost disc around the star.

- **It finds the pattern by itself** and fits a physical model of it, with the hole and the vane shadows of a reflector.
- **You check it first.** The preview shows the image before and after, what is removed and what is left over, and you can adjust the whole pattern or a single reflection.
- **It subtracts only the model,** so the stars, nebula and noise underneath stay. The image changes only when you press **Apply**.

![The window of MicroLensReflection Removal: on the left the image with the outlines of 24 reflections found around a bright star, on the right the steps from Set Up to Background Floor.](docs/figures/readme-window.jpg)

**For the best results, give it three things:**

1. **The masters straight out of WBPP** (Weighted Batch Preprocessing), not processed, cropped or registered any further.
2. **WBPP's log** of the run that made them, with the exposures still on your computer.
3. **The masters of all your filters,** open in PixInsight.

It works without the last two, but it can then miss reflections, most of all over nebula, and measures them less exactly.

Documentation: [quick start](docs/quick-start.md) (one page, the steps in order) and [user guide](docs/user-guide.md) (every control).

### MLR FixStarGlow

A little is left of the reflections in each filter's image, and it differs from filter to filter. In the combined colour image it shows as green, purple or orange patches in the star's glow. This script makes the glow even, and then gives it the star's own colour by photometry, from PixInsight's Gaia databases. The star itself, its spikes and the other stars stay as they are, and so does the colour of the nebula, as far as the script can tell it from the glow.

![Three pictures of a star's glow: before, with green and orange parts; after, with one even colour; and the colour that the script changed.](docs/figures/fsg-views.jpg)

![The window of MLR FixStarGlow: the image with a circle around the star's glow, and the controls, among them the photometric star colour from Gaia.](docs/figures/fsg-window.jpg)

Documentation: [MLR FixStarGlow](docs/fixstarglow.md).

### MLR Compare

A correction is hard to judge in two pictures side by side. This script shows them in the same place, one after the other, and writes an animated WebP or GIF, or a WebM video, for a web page or a forum.

- **It takes any open images,** linear or stretched, grey or in colour, of different sizes. Linear images are brightened for the picture only.
- **It can make a frame of the correction alone,** and can leave the stars out with a star removal tool you have installed in PixInsight.
- **It can make faint reflections stand out** in any frame, with the same contrast as MicroLensReflection Removal has.
- **Each frame** has its own time, name and stretch.

![The window of MLR Compare: the first frame of an animation on the left, and on the right the open images, the frames and their look.](docs/figures/compare-window.jpg)

Documentation: [MLR Compare](docs/compare.md).

## Status

Released since 1.0.45 (2027-01-01): signed with the author's PixInsight developer identity, `BValente`, and installed from the update repository below. [`CHANGELOG.md`](CHANGELOG.md) lists what is new in each version. Every window shows its version at the bottom. The images on this page are made up, and no real photograph is among them.

## Requirements

- PixInsight 1.9.6.
- For MicroLensReflection Removal, a linear image, mono or debayered colour, best a master straight out of WBPP. The [user guide](docs/user-guide.md#which-image-to-give-it) compares the images you can give it.
- Made and tested on Windows. Nothing in the tool is particular to Windows, but it has not been tried on macOS or Linux.

## Installing

**From the update repository.** One package holds all three scripts and their documentation. The address:

```
https://bvalente22.github.io/MicrolensReflectionRemoval/
```

In PixInsight, open **Resources > Updates > Manage Repositories**, press **Add** and enter the address, with the slash at its end: PixInsight does not find the repository without it. Then use **Resources > Updates > Check for Updates**, press **Apply** and close PixInsight; the update is installed as it closes. The three scripts are then under **Script > MLR**, and their pages are in PixInsight's documentation browser.

**A test version by hand:** unzip it into a folder of your own, then in **Script > Feature Scripts...** press **Add** and choose the folder `src/scripts/MicrolensReflectionRemoval` inside it.

## Questions and problems

Press **Report a problem...** at the bottom of any of the three windows, best while the problem is still there. It makes one file on your desktop with the session's log, a summary and a picture of the window. Attach that file to a [GitHub issue](https://github.com/bvalente22/MicrolensReflectionRemoval/issues) and say what you expected. Nothing is sent by itself, and the file holds no folders and no account name. The user guide says [what is in it](docs/user-guide.md#report-a-problem).

## Support the project

The scripts are free. If they helped you with an image, you can [buy me a coffee](https://buymeacoffee.com/bvalente).

## Network and files

Only MicroLensReflection Removal uses the network, and for one thing: it downloads sky survey pictures of the field, which you can switch off. (For an image that is not plate solved, PixInsight's solver first looks up the stars of the field, on the internet when there is no Gaia database on your computer.) All three keep a log of each session on your computer, which you can switch off too. The user guide says [what is kept on your computer](docs/user-guide.md#what-is-kept-on-your-computer).

## For developers

The algorithm core (`src/core/`) is plain JavaScript and is tested in Node.js (version 24), without PixInsight:

```
node tests/node/run.js --quick    # the quick set
node tests/node/run.js            # every Node test
node tests/node/run.js Numerics   # only test files whose name contains "Numerics"
```

`node tools/read-report.js <file.zip>` prints the summary of a user's report and unpacks it; `node tools/read-run-logs.js --brief <file>` does the same for a single log.

`tools/pjsr-node.js` handles the PJSR `#include`/`#define`/`#ifndef` directives and runs the core in a sandbox that holds only ECMAScript built-ins. The PixInsight suites run through `tools/run-pi.ps1` in a new, unattended PixInsight instance. Comments and the changelog cite design notes by number (`D306`, `design 7.45`); those notes are not published. A release is built by the steps in [`docs/release-checklist.md`](docs/release-checklist.md).

## Licence

MIT. See [`LICENSE`](LICENSE). The scripts use the PixInsight JavaScript Runtime API, but they contain no PixInsight source code.
