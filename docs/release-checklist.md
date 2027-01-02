# Release checklist

`CLAUDE.md` and the design notes (numbers like D273, "design §11") are the owner's working notes, kept out of the repository.

How a version of MicrolensReflectionRemoval is built and released (design §11, revision 8.27, D273 to D283, D408, D409). There are two parts:

- **Part (a)** is built and checked on this computer, and nothing of it leaves the computer. An agent may do it.
- **Part (b)** is the owner's. Each step changes something outside this repository, or needs what only the owner has. An agent may prepare a step of (b), and then waits for the owner's word on that step.

The commands run from the repository root. Paths under `dist/` are git-ignored and never committed.

## Part (a): build and check here

Versions are plain numbers (owner, 2026-12-26; D331): 1.0.0 first, and every copy handed out, a test build, the everyday copy or a release, gets the next one (1.0.1, 1.0.2, ...). A number is never used for two different copies. The public release takes whatever number is next when it is made.

1. **A clean tree.** Run `git status`: nothing may be uncommitted. Check that `tools/private-patterns.local.txt` exists and is ignored: `git check-ignore -v tools/private-patterns.local.txt`.
2. **The checks of the owner's testing pace** (`CLAUDE.md`): `node tests/node/run.js --quick` (under 60 s). For a release (not a test build), the whole battery as well, which the owner calls for.
3. **The version.** Run `node tools/set-version.js next` (or a number of your own instead of `next`; `--date YYYY-MM-DD` for another day than today). It writes `#define VERSION`, every banner's version line and both release dates. It refuses a dirty tree, a lower version and a version that already has a tag. Give the version its section in `CHANGELOG.md` and commit both: "Version <version>".
4. **The guide's figures** change only when the dialog does. When it has: `powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tools/guide-figures.js -Out dist/figures/result.txt`. Look at the figures, commit them, and go back to step 1.
   MLR FixStarGlow's figures are made by `tools/glow-figures.js` in the same way (`-Out dist/figures/glow.txt`), MLR Compare's by `tools/compare-figures.js` (`-Out dist/figures/compare.txt`). The pictures of the windows show the version number, so make them again for a public release.
   The Help windows show copies of `docs/quick-start.md`, `docs/fixstarglow.md` and `docs/compare.md`: after a change of any of them run `node tools/build-quick-start.js` and commit `src/ui/MLRQuickStartPage.js`, `src/ui/MLRGlowHelpPage.js` and `src/ui/MLRCompareHelpPage.js` (a quick test fails otherwise).
5. **The three pages of the documentation.** Run `node tools/build-doc.js`. This does four things:
   - compiles `docs/quick-start.md` (the first page's first chapter) with `docs/user-guide.md`, `docs/fixstarglow.md`, and `docs/compare.md`, with PixInsight's own documentation compiler, in a new automation instance, into `dist/doc/tree/`;
   - adds the content-security policy;
   - inspects the pages;
   - opens the pages in PixInsight's web view.
   It must end with "build-doc: passed" and "inspected ... and opened in PixInsight's web view (14 checks, 0 failed)". `dist/doc/build.json` holds the record.
6. **The package.** Run `node tools/package.js`. It stages the install folders into `dist/package/<version>/tree/` (the scripts in the flat form that CodeSign can sign), runs the public scan on them, writes `MicrolensReflectionRemoval-<version>.zip` and `updates.xri`, and checks them both. `dist/package/<version>/package.txt` gives the archive's size and SHA-1. Run it a second time: the SHA-1 must be the same.
7. **The package, tried.** Run `node tests/pi/package-prepare.js`, then:

   `powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/output/package/package.scp -Out tests/pi/output/package/package.txt -TimeoutMinutes 10`

   It must give 6 passed, 0 failed (`packageSyntax`, `packageSrcRun`, `packageRuns`, `packageFiles`, `iconRenders`, `packageLogs`). Look at `tests/pi/output/package/icon-16.png` and `icon-48.png`.
8. **The Help button:** `powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRDialogTests.js -ScriptArgs helpButtonOnly`.
9. **The public scan** of what is tracked: `node tools/check-public.js`. It must find nothing. The 24 finds of M13 (a) were cleared on 2026-12-06: `CLAUDE.md`'s private folder path moved to that machine's own notes, the sample file names left `docs/sampledatarequirements.md`, and `tests/local/samples.json` is git-ignored (it stays on the machines that have it).
10. **The everyday copy:** `node tools/publish.js`. It refuses a number that is already used for another state of `src/`, and one without a section in `CHANGELOG.md`.

Hand the owner the archive's name, size and SHA-1, and say what was run and what was not.

## Part (b): the owner's steps, in order

Each step names what it needs. An agent prepares the files and the commands and waits.

**The order.** The repository is public since 2026-12-29, before the signing, at the owner's word (D409). For the update address the order of 2026-12-08 stands: steps 2 and 3 come before step 5. An agent prepares step 5 here and stops before anything is uploaded.

### 1. The gates

- [ ] G2: the review of M9b.
- [x] Questions 133 to 140 answered: the defaults (owner, 2026-12-06). Question 139's names (owner, 2026-12-08): the account `bvalente22`, the repository `MicrolensReflectionRemoval`.
- [x] Question 105: the run log was off by default (owner, 2026-12-08; D285); it is on by default since 1.0.35 (owner, 2026-12-30; D447), so that a problem can be looked into.
- [x] The whole test battery, called by the owner (`CLAUDE.md`, "Testing pace"): run at `9b3230c` (rc.2), 2026-12-06 to 2026-12-07. Only failures known before it are left; three tests and two scorers were fixed (`8d94e0c`, `c665644`, `842ab29`). The logs are in `tests/local/output/battery-9b3230c/` (local). Run again at `858e5c9` (D306 to D309), 2026-12-25, in parallel parts (2.5 hours): only the failures known before are left; one dialog test and three scorers were corrected (`09df55b`, `7d773c8`). Logs and the parallel runner: `tests/local/output/battery-858e5c9/` (local).
- [ ] `docs/m10-checklist.md` checked by hand.
- [ ] The documentation read: `docs/quick-start.md`, `docs/user-guide.md`, `docs/fixstarglow.md` and `docs/compare.md`, or the built pages `dist/doc/tree/scripts/MicrolensReflectionRemoval/MicrolensReflectionRemoval.html`, `dist/doc/tree/scripts/MLRFixStarGlow/MLRFixStarGlow.html` and `dist/doc/tree/scripts/MLRCompare/MLRCompare.html` opened from PixInsight's documentation browser after the sandbox install (step 5).

### 2. The signing identity (D7, D279)

- [x] In your own PixInsight, make the keys file with **Script > Development > SigningKeys** (`.xssk`, with a password). Keep it outside the repository: `*.xssk` is git-ignored, and the public scan finds one anyway. Keep a copy of the keys file and its password somewhere safe: a lost key cannot sign the next version.
- [x] Send the developer's identifier, the public key and a contact address to PixInsight with **Script > Development > SubmitCPD**, under the Certified Developer rules.
- [x] (2026-12-31: `BValente` is in `etc/security/certified-developers.xcdev` of the installed PixInsight, status 0, entitled to sign scripts and modules. Users have it once they install PixInsight's update of that date.) Wait for the approval, and for a PixInsight update that carries the identity to users. Until then a package is **not signed**: PixInsight refuses a signature it cannot check, but it runs an unsigned script.

- [ ] Say in the application that the tool uses the network for one thing: the sky survey pictures, at a detection, by itself unless the user unticks the box, or as the user ticked them (D334, D340, D469); for an image that is not plate solved, PixInsight's solver library runs on a hidden copy first and may ask VizieR for the field's stars (D461). The guide states what is asked for, where and what is kept ("What is kept on your computer"), as the rules want. Say too that the scripts keep a run log of each session in the home folder (a box switches it off), that **Report a problem...** writes one file on the desktop when the user asks for it, and that they start the system's file browser and web browser from that window and from MLR Compare; each script's page lists these places and programs. The narrowband survey's licence is non-commercial (CC BY-NC-SA 4.0); the owner accepted that on 2026-12-26, and the window and the guide give the credit.

### 3. Signing a release (D279)

The order is fixed, because each step seals the one before:

- [ ] The version is set and committed (part (a), step 3): `node tools/set-version.js next`, then part (a) steps 4 to 9 on it.
- [ ] The package is staged (part (a), step 6), and nothing under `src/` is changed or committed after that.
- [x] Sign **all three** entry scripts with **Script > Development > CodeSign**, using the keys file and the password. They are in the staged package, not in `src/`: the folder is `dist/package/<version>/tree/src/scripts/MicrolensReflectionRemoval/`, the files `MicrolensReflectionRemoval.js`, `MLRFixStarGlow.js` and `MLRCompare.js`. CodeSign writes a `.xsgn` beside each; leave them there. A signature covers every file its script includes, and an included file must not be signed itself.

  CodeSign cannot sign the scripts of `src/` ("Exceeded maximum allowed nesting level in include directive"): it follows every `#include`, 16 deep at most, and knows no include guards. `tools/flat-scripts.js` writes the package's scripts so that each one includes every file itself, once; the code is the same, line by line (D459).
- [x] `node tools/package.js pack`: makes the archive again with the three signatures in it, and a new `updates.xri`. It refuses to go on when a signature is missing or belongs to another script, and when a script in the staged package is not what the commit gives. Do not run `node tools/package.js` alone after signing: it would stage anew, and refuses as long as there are signatures.
- [x] Sign `dist/package/<version>/updates.xri` in place, with CodeSign too (it signs `.xri` files). Its signature is an element of the file, so any later edit breaks it. The command line `PixInsight.exe --sign-xml-file=<file> --xssk-file=<file> --xssk-password=<password>` does the same, but leaves the password in the shell's history. `node tools/package.js pack` once more says "signed by ... updates.xri signed" when all is there, and leaves the signed file as it is.
- [ ] An agent may then check without the keys, in a new automation instance: `Security.getScriptSignature( path ).valid` of the three unpacked entry scripts and `Security.getXMLSignature( path ).valid` of `updates.xri` must be true, and false for a copy in which a line of code was changed (a change in a comment does not count). `run --require-signature -c+` proves nothing: it only compiles, and accepts an altered script (found at 1.0.46).

### 4. The public repository (D280; question 138)

- [x] Where, under which name, with what history: GitHub, `bvalente22/MicrolensReflectionRemoval` (owner, 2026-12-08), one fresh commit of the release tree (question 138, owner, 2026-12-06).
- [x] Move `CLAUDE.md`'s private folder line to this computer's own notes (2026-12-06, `23d1501`).
- [x] (2026-12-28, at 1.0.15) Rewrite the history before the first push: the commits before 2026-11-30 hold research files. From the repository root, after step 3:

  ```
  # 1. the present history, kept outside the repository and never pushed
  git bundle create "../microLensReflectionRemoval-history-YYYY-MM-DD.bundle" --all
  git bundle verify "../microLensReflectionRemoval-history-YYYY-MM-DD.bundle"
  # 2. one fresh commit of the release tree; this moves no branch and prints <fresh>
  git commit-tree "HEAD^{tree}" -m "MicrolensReflectionRemoval 1.0.0"
  node tools/check-public.js --history <fresh>
  # 3. main becomes the fresh commit; the old history stays on a local branch
  git branch -m main history-before-1.0
  git switch -c main <fresh>
  ```

  The fresh commit holds the same tree, so the switch changes no file. Work goes on from the new `main`. The old history stays in the bundle and on the local branches `history-before-1.0` and `m9b-…`, none of which is ever pushed. The scan must find nothing.
- [x] (2026-12-28: made **private** at the owner's word, with `main` alone.) Make the repository and push `main` only. Never use `--all`: that would push the old history and the `m9b-…` side branches.
- [x] (2026-12-29, at 1.0.19, at the owner's word; D409) Make it public. The commits after the first one became public with it: `node tools/check-public.js --history main` found nothing before. To take it back: GitHub, Settings > General > Change visibility. The commands that made it were, with `--private` in place of `--public`:

  ```
  gh repo create bvalente22/MicrolensReflectionRemoval --public --description "PixInsight script: removes the CMOS microlens reflection pattern around bright stars"
  git remote add origin https://github.com/bvalente22/MicrolensReflectionRemoval.git
  git push -u origin main
  ```

A dry run on 2026-12-08, on rc.3's tree, made the fresh commit without a branch and scanned it: 0 finds. The scan's history mode had read a JPEG figure as text, and would have missed a keys file; this was fixed in `c49dd33`. The bundle of the whole history was 4.3 MB and verified.

### 5. The update address (D281; questions 139 and 140)

**Every address ends in a slash** (owner, 2027-01-01): PixInsight fails on one without it. Write it so wherever a user reads it.

The boxes below were ticked for 1.0.45, the first release (2027-01-01).

- [x] A sandbox address first, HTTPS, with no redirect. The update files go on a branch of their own, `updates`, which GitHub Pages serves (question 139). They are made in a separate folder, so the working tree is not touched:

  ```
  git worktree add --orphan -b updates ../mlr-updates
  # into ../mlr-updates/sandbox/: dist/package/<version>/MicrolensReflectionRemoval-<version>.zip and the signed updates.xri;
  # in ../mlr-updates: an empty .nojekyll (Pages serves the files as they are)
  # and a .gitattributes holding the line "* -text" (git never rewrites a line end of a signed file)
  git -C ../mlr-updates add -A
  git -C ../mlr-updates commit -m "Sandbox: <version>"
  node tools/check-public.js --history updates          # what is pushed: 0 finds
  git -C ../mlr-updates push -u origin updates          # yours
  ```

  Not `--tree ../mlr-updates`: a worktree's own `.git` file names its absolute path, which that scan finds (tried 2026-12-08 on a throwaway repository, where the commands above worked and the stored archive and `updates.xri` were byte for byte the files).

  On GitHub, under **Settings > Pages**, deploy from the branch `updates`, folder `/ (root)`. The sandbox address is then `https://bvalente22.github.io/MicrolensReflectionRemoval/sandbox/` (PixInsight reads `<address>updates.xri`). Check it with `curl -sI <address>updates.xri`: it must answer 200, with no `Location:` line.
- [x] Add the address to your own PixInsight (**Resources > Updates > Manage Repositories**).
- [x] Install the update (PixInsight installs it as it closes, and may ask for administrator rights).
- [ ] Check what you see:
  - [ ] the three scripts under **Script > MLR**, each with its icon;
  - [ ] the documentation of the three scripts opened by their Help buttons and in the documentation browser, the first script's with the quick start first, with the policy in force and nothing missing on the page;
  - [ ] an image corrected;
  - [ ] a process icon made and run;
  - [ ] once the tool is signed, an icon made by the version before still runs;
  - [ ] a second, higher version removes the first one's folders.
- [x] Put the same files on the real address, the root of the `updates` branch (`https://bvalente22.github.io/MicrolensReflectionRemoval/`), and delete the sandbox's `updates.xri` (`git mv` of both files in `../mlr-updates`).
- [x] Take "not online yet" out of `README.md` ("Status" and "Installing"). The guide has the address since 1.0.38, with its slash in the version after 1.0.45.

### 6. After the release

- [x] Tag `v<version>` on the commit the package was made from (1.0.45: `9468041`, 1.0.46: `ca0f7e6`).
- [ ] `node tools/publish.js` for the everyday copy.
- [ ] For each new PixInsight version:
  - [ ] run the suites on it;
  - [ ] write `updates.xri` with the wider range (D283);
  - [ ] sign it again.
