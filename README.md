# MicrolensReflectionRemoval

A PixInsight script that removes the reflection pattern that a camera window or a filter adds around bright stars on linear images: a lattice of faint discs, often ring-shaped, lined up with the sensor, and a larger ghost disc about the star. The sensor's microlens grid diffracts the starlight, and the window or the filter in front of the sensor reflects it back.

The tool finds the pattern, fits a physical model of it, and shows the correction in a preview, where you can check and adjust it. It changes the image only when you press **Apply**, and it subtracts only the model, so the stars, nebula and noise underneath stay as they were.

**Status:** the versions so far (from 1.0.0; [`CHANGELOG.md`](CHANGELOG.md) lists them) are unsigned test versions, installed by hand. The update repository is not published yet. The tool's window shows its version in the title and beside the buttons at the bottom.

## Requirements

- PixInsight 1.9.6.
- A linear image, mono or debayered colour, best a master straight from integration or a single calibrated exposure. The [user guide](docs/user-guide.md) says which image to give it.
- Made and tested on Windows. Nothing in the tool is particular to Windows, but it has not been tried on macOS or Linux.

## Installing

**From the update repository** (once it is published): in PixInsight, open **Resources > Updates > Manage Repositories**, press **Add** and enter the address:

```
<the update repository's address, given with the first public release>
```

Then use **Resources > Updates > Check for Updates**, and restart PixInsight when it asks. The tool is under **Script > MLR > MicrolensReflectionRemoval**, and its documentation opens from the dialog's Help button and from PixInsight's documentation browser. A second script in the same menu, **MLR FixStarGlow**, evens out the colour of a corrected star's glow in the combined colour image; it has a documentation page and a Help button of its own. A third one, **MLR BeforeAfter**, makes an animated picture (WebP or GIF) of images before and after a correction, to show what it did.

**A test version by hand:** unzip it into a folder of your own, then in **Script > Feature Scripts...** press **Add** and choose the folder `src/scripts/MicrolensReflectionRemoval` inside it.

## The guide

For the short version, one page of steps in order, see [`docs/quick-start.md`](docs/quick-start.md). The user guide is [`docs/user-guide.md`](docs/user-guide.md). PixInsight shows both as one page of its documentation, the quick start first, once the tool is installed from the update repository. The second script's page is [`docs/fixstarglow.md`](docs/fixstarglow.md): when to run it, the steps in order, and every control. The third script's is [`docs/beforeafter.md`](docs/beforeafter.md). The user guide covers which image to give the tool, a first run, every control, the outputs, the messages, what is kept on your computer (the tool uses the network for one thing only: to download sky survey pictures of the field, which you can switch off), and the limits.

## For developers

The algorithm core (`src/core/`) is plain JavaScript and is tested in Node.js (version 24), without PixInsight:

```
node tests/node/run.js --quick    # the quick set
node tests/node/run.js            # every Node test
node tests/node/run.js Numerics   # only test files whose name contains "Numerics"
```

`tools/pjsr-node.js` handles the PJSR `#include`/`#define`/`#ifndef` directives and runs the core in a sandbox that holds only ECMAScript built-ins. The PixInsight suites run through `tools/run-pi.ps1` in a new, unattended PixInsight instance. Comments and the changelog cite design notes by number (`D306`, `design 7.45`); those notes are not published. A release is built by the steps in [`docs/release-checklist.md`](docs/release-checklist.md).

## Licence

MIT. See [`LICENSE`](LICENSE). The script uses the PixInsight JavaScript Runtime API, but it contains no PixInsight source code.
