// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js tooling (not shipped)
// ----------------------------------------------------------------------------
// check-regression.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.19
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The M9b regression switch (design section 12): runs the synthetic scenes
 * of tests/pi/scenes.json through an older core, taken from git
 * (git archive <rev> src tests/pi), and through the current core with
 * MLRRegressionOptions( level ), and compares the corrected images, the
 * absolute masks and the lattice geometry bit for bit.
 *
 *    node tools/check-regression.js [m8|m9|m10c ...]
 *
 *    m8   against commit c690d37 (M8), the current core with
 *         MLRRegressionOptions( "m8" ) (scenes window and obstructedVanes,
 *         which M8 ran); window bit for bit since the level's ghostCrop
 *         false (2026-12-03: M9's ghost-edge search on crop maps had moved
 *         its seeds, K 694.84 against 695.01, since the level was made)
 *    m9   against commit 1f07fd6 (main before M9b), the current core with
 *         MLRRegressionOptions( "m9" ) (window, obstructedVanes,
 *         windowGhost)
 *    m10c against commit 5508303 (M10c, before the vane work of M10d), the
 *         current core with MLRRegressionOptions( "m10c" ) (the same
 *         scenes; obstructedVanes runs the vane rule)
 *    m10d  against commit f81fb33 (M10d), the current core with no marks
 *         (MLRRegressionOptions( "m10d" ) switches nothing off)
 *    m10e  against commit ecdad5a (M10e), the current core with
 *         MLRRegressionOptions( "m10e" ): M10d's vane shadows, no vane lines
 *         (M10f, design 7.24, D88); tiltedCoreless added, whose shadows are
 *         drawn
 *    m10e1 against commit 6a5232c (before design revision 8.7), the current
 *         core with MLRRegressionOptions( "m10e1" ): the pipeline unchanged
 *         and the analysis of the reflections (MLRAnalyseReflections(), at
 *         the defaults) row for row: verdicts, sentences, scores and
 *         suggestions
 *    m11b  against commit 2e59ff8 (M11b), the current core with
 *         MLRRegressionOptions( "m11b" ): no stacking log, so nothing of
 *         M11c runs (design 7.25, D104); the scenes of m10e
 *    m11c  against commit 609378a (M11c), the current core with
 *         MLRRegressionOptions( "m11c" ): every path of design revision
 *         8.12 off (design 7.26, D115); the scenes of m11b, starlessMaster
 *         with its warp (flagged warped; at the tool's scale its classes
 *         keep the ramp), the analysis rows as m10e1 compares them, and the
 *         interior stage alone (MLRFitInterior()) on the warped stepped
 *         scene of MLRSyntheticStageScene(), whose classes take their
 *         pattern and whose alignment runs: the templates, the alignment,
 *         the lattice layer each core draws from them, and the analysis rows
 *    m11d  against commit 49d23b9 (M11d), the current core with
 *         MLRRegressionOptions( "m11d" ), which switches nothing: with no
 *         background floor in the adjust nothing of M11e runs (design 7.27,
 *         D126); the scenes and the stage of m11c, the stage compared whole
 *         (room, alignment report, rings and candidates as each core made
 *         them)
 *    m11e  against commit d2463f0 (M11e), the current core with
 *         MLRRegressionOptions( "m11e" ), which switches nothing: with no
 *         reflection's own floor value nothing of M11f runs (design 7.27,
 *         D130); the scenes and the stage of m11d, and darkRing corrected
 *         with its background floor, flat and following, on the plain and
 *         the ramp scene
 *    m11f  against commit 6df7c24 (M11f), the current core with
 *         MLRRegressionOptions( "m11f" ): the nebula retry, the flat-topped
 *         star and the second disc size off (design 7.28, D142); the scenes,
 *         the stage and the floor runs of m11e, darkRing's pair with values
 *         per reflection, and the three scenes of design 9.1's revision
 *         8.15 table (nebula, flatTopUnder, slowRatio on obstructed), whose
 *         pixels the current generator makes for both cores
 *    m11g  against commit e020c26 (M11g), the current core with
 *         MLRRegressionOptions( "m11g" ): the marked fit's second attempt
 *         off (design 7.29, D152); the scenes, the stage and the floor runs
 *         of m11f, the two scenes of design 9.1's revision 8.16 table that
 *         need no switch (nebulaUnder, ghostSecond), and marked cases with
 *         entries of rules 1 (MLRPipelineApplyMarked() on the detection of
 *         each core): two opposite marks and one mark with the star on
 *         obstructedVanes, three marks on window, two marks on one side on
 *         nebulaUnder (whose fit is weak and far, so the marks are kept)
 *    m11h  against commit 0066e74 (M11h), the current core with
 *         MLRRegressionOptions( "m11h" ): the vane rule for few reflections
 *         off (design 7.30, D154); the scenes, the stage, the floor runs and
 *         the marked cases of m11g, and two marked cases with entries of
 *         rules 2: tiltedCoreless with six reflections in view (fewDiscs 6,
 *         no profile angles, so the vane search runs) marked at the true
 *         (1,0) and (0,-1), and nebulaUnder's two marks on one side
 *    m11j  against commit 666d53b (M11j), the current core with
 *         MLRRegressionOptions( "m11j" ): a pattern without a source kept
 *         as a source without a star (needSource false; design 7.7, D174);
 *         everything of m11h, and noSourceRefused's scene (faintSource, the
 *         star at 0.03, the reflections at 15, no blind search), where the
 *         rule refuses
 *    m11k  against commit 5eeb1ac (M11k and its fixes), the current core
 *         with MLRRegressionOptions( "m11k" ): the retry's third step off
 *         (discSkyRetry false; design 7.29, D149); everything of m11j
 *    m11i  against commit 67e5638 (M11i), the current core with
 *         MLRRegressionOptions( "m11i" ): the retry's third step by itself
 *         (discSkyRetry true; D150's fallback came after it); Analyse
 *         without the vane amount
 *         (analysis.vaneAmount false; design 7.30, D181); everything of
 *         m11k, and the analysis of a drawn scene with vane shadows and two
 *         reflections planted at 1.6 and 0.4 (tools/refl-vane-scenes.js,
 *         the scene of reflVaneSuggest), row for row with marks
 *    m11l  against commit f2754ec (M11l and D150's fallback, the commit
 *         before M11m), the current core with MLRRegressionOptions( "m11l" ):
 *         the centre reflection of a marked or forced pattern off
 *         (centreForced, forcedGhostFit, centreFallback false; design 7.31,
 *         D193); everything of m11i (its marked cases among it), and a
 *         forced case: faintSource with a zero order drawn on the lattice's
 *         surface, its offered candidate taken with [Remove anyway]
 *         (adjust.forced, through MLRPipelineApplyMarked() as the session
 *         rebuilds), the report compared too
 *    m11n  against commit 3399728 (M11n, the commit before M11o), the
 *         current core with MLRRegressionOptions( "m11n" ): Analyse without
 *         the edge values (analysis.edgeSuggestions false; design 7.32,
 *         D204); everything of m11l, and the analysis of reflEdgeSuggest's
 *         drawn scene (R40's four edge values, an edge width of 8 px), row
 *         for row with marks
 *    m11o  against commit 44ad84d (M11o, the commit before M11p), the
 *         current core with MLRRegressionOptions( "m11o" ): Analyse without
 *         the finer measurement (analysis.fineEdges false; design 7.33,
 *         D212); everything of m11n, and the analysis of reflFine's drawn
 *         scene (R41's strong smooth structure, three edge values) with the
 *         image handed over, row for row with marks and edge records
 *    m11p  against commit c01f138 (M11p, M11q and D226, the commit before
 *         M11r), the current core with MLRRegressionOptions( "m11p" ): a
 *         manual lattice's sizes and ghost and a profile's vanes off
 *         (manualSizes, manualGhost, profileVanes false; design 7.35, D240);
 *         everything of m11o, the analysis of reflFine's drawn scene with
 *         the finer measurement at its default
 *    m11r  against commit 428ef7b (M11r and D245, the commit before M11s),
 *         the current core with MLRRegressionOptions( "m11r" ): the two
 *         time estimates in the frame size (costModel "frame"; design 7.36,
 *         D253); everything of m11p. Counting a fit's work changes no
 *         result
 *    m11s  against commit 23741e0 (M11s and questions 125 to 130, the
 *         commit before M11t), the current core with
 *         MLRRegressionOptions( "m11s" ): the colour rules off (fitOptions
 *         nullOwnWeights and needChannel false; design 7.37, D257);
 *         everything of m11r
 *    m11t  against commit ba79b86 (M11t to D290, the commit before D292),
 *         the current core with MLRRegressionOptions( "m11t" ): no search
 *         for vane shadows beside the middle of the reflections (fitOptions
 *         vanesBeside false; design 7.39, D292); everything of m11s
 *    d292  against commit b3b4e5c (D292, the commit before D293), the
 *         current core with MLRRegressionOptions( "d292" ): no vanes from
 *         the telescope profile alone (fitOptions vanesFromProfile false;
 *         design 7.40, D293); everything of m11t
 *
 * M11s: with --bare the current core runs at its defaults (no level), so
 * that the scenes whose path the newer code changes are named (design 9.1,
 * regressionM11r, regressionM11s): node tools/check-regression.js m11s --bare
 *
 * Both cores run on the same composite arrays (made by the current scene
 * generator, which keeps these scenes as they were) with the plan each core
 * makes from the scene's header. The exit code is 0 when every comparison is
 * bit-identical.
 */

"use strict";

const fs = require( "node:fs" );
const os = require( "node:os" );
const path = require( "node:path" );
const childProcess = require( "node:child_process" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const LEVELS = {
   m8: { rev: "c690d37", scenes: [ "window", "obstructedVanes" ] },
   m9: { rev: "1f07fd6", scenes: [ "window", "obstructedVanes", "windowGhost" ] },
   m10c: { rev: "5508303", scenes: [ "window", "obstructedVanes", "windowGhost" ] },
   m10e1: { rev: "6a5232c", scenes: [ "window", "obstructedVanes", "windowGhost" ], analysis: true },
   m10d: { rev: "f81fb33", scenes: [ "window", "obstructedVanes", "windowGhost" ] },
   m10e: { rev: "ecdad5a", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless" ] },
   m11b: { rev: "2e59ff8", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless" ] },
   m11c: { rev: "609378a", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp" ],
           stage: [ "steppedWarped" ], analysis: true },
   m11d: { rev: "49d23b9", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true },
   m11e: { rev: "d2463f0", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true },
   m11f: { rev: "6df7c24", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true },
   m11g: { rev: "e020c26", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true },
   m11h: { rev: "0066e74", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true },
   m11j: { rev: "666d53b", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true },
   m11k: { rev: "5eeb1ac", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true },
   m11i: { rev: "67e5638", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true },
   m11l: { rev: "f2754ec", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true },
   m11n: { rev: "3399728", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true },
   m11o: { rev: "44ad84d", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true },
   m11p: { rev: "c01f138", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true },
   m11r: { rev: "428ef7b", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true },
   m11s: { rev: "23741e0", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true },
   m11t: { rev: "ba79b86", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true },
   d292: { rev: "b3b4e5c", scenes: [ "window", "obstructedVanes", "windowGhost", "tiltedCoreless", "starlessMasterWarp",
                                     "nebula", "flatTopUnder", "slowRatio", "nebulaUnder", "ghostSecond", "faintSource" ],
           stage: [ "steppedWarped" ], analysis: true, stageWhole: true, floor: true, floorPair: true, marked: true,
           markedRules2: true, drawnVane: true, forced: true, drawnEdge: true, drawnFine: true }
};

// M11l: the drawn scene of reflVaneSuggest; M11o: and of reflEdgeSuggest;
// M11p: and of reflFine (the image handed over)
const DRAWN_VANE = { seed: 1, size: 2400, snr: 4, nebula: false, cut: false, planted: { "1,0": { vane: 1.6 }, "0,1": { vane: 0.4 } } };
const DRAWN_EDGE = { seed: 1, size: 2400, snr: 4, nebula: false, cut: false, edgeWidth: 8,
                     planted: { "1,0": { rim: 0.35 }, "-1,0": { edge: 0.012 }, "0,1": { soft: 0.04 }, "0,-1": { hole: [ 8, -6 ] } } };
const DRAWN_FINE = { seed: 1, size: 2400, snr: 4, cut: false, edgeWidth: 8, structure: "strong", image: true,
                     planted: { "1,0": { soft: 0.04 }, "0,-1": { hole: [ 8, -6 ] }, "-1,0": { edge: 0.012 } } };

// M11f: the darkRing corrections with a background floor (tests/node/MLRFloor.test.js)
const FLOOR_RUNS = [
   { label: "darkRing flat", scene: {}, floor: { area: [ 16, 200, 144, 584 ], offset: -0.1, follow: 0 } },
   { label: "darkRing following", scene: {}, floor: { area: [ 16, 200, 144, 584 ], offset: -0.1, follow: 1 } },
   { label: "darkRing ramp flat", scene: { ramp: true }, floor: { area: [ 16, 200, 144, 584 ], offset: 0, follow: 0 } },
   { label: "darkRing ramp following", scene: { ramp: true }, floor: { area: [ 880, 200, 1008, 584 ], offset: -0.1, follow: 1 } },
   // M11g: the pair with a value per reflection (M11f, tests/node/MLRFloor.test.js)
   { label: "darkRing pair with values", scene: { pair: true }, floor: { area: [ 16, 200, 176, 584 ], offset: -0.1, follow: 0 },
     reflections: { S1: { "2,0": { floor: 0.3 }, "3,0": { floor: -0.5 } } }, pair: true },
   { label: "darkRing pair with values, following", scene: { pair: true },
     floor: { area: [ 16, 200, 176, 584 ], offset: 0, follow: 1 }, reflections: { S1: { "3,0": { floor: 0.3 } } }, pair: true }
];

/*
 * M11f: one core's darkRing corrected with a background floor (the scene
 * made by the current generator, so both cores get the same arrays): the
 * corrected channels and the lifted count.
 */
function RunFloor( root, S, run )
{
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const scene = S.MLRStandardScene( "darkRing", run.scene );
   const W = scene.width;
   const H = scene.height;
   const sky = P.MLRLocateSkyModels( P.MLRBuildMaps( scene.composite, W, H, 2 ) );
   const adjust = (run.reflections !== undefined) ? { floor: run.floor, reflections: run.reflections } : { floor: run.floor };
   const plan = P.MLRRemovalPlan( [ scene.truth.lattice ], W, H, scene.channelCount, { adjust: P.MLRNewAdjust( adjust ) } );
   const r = P.MLRApplyRemoval( scene.composite, W, H, plan, { skyModels: sky } );
   return { channels: r.channels, lifted: r.lifted };
}

// scenes that tests/pi/scenes.json does not hold: the plan the pipeline
// tests give them (tests/node/MLRPipeline.test.js, TrainOptions())
const EXTRA_SCENES = [
   { name: "tiltedCoreless", options: {},
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                    fitOptions: { obstructionFromProfile: false } } } },
   // M11d: the starless master with its warp, flagged warped by its history
   // (tests/node/MLRSourceEstimate.test.js, TrainOptions())
   { name: "starlessMasterWarp", scene: "starlessMaster", options: { warp: true },
     history: [ "ImageIntegration", "DynamicAlignment" ],
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] }, fitDistortion: false,
                                    fitOptions: { obstructionFromProfile: false } } } },
   // M11g (design 9.1, revision 8.15): the obstructed scene with its three
   // options (tests/node/MLRNebula.test.js); slowRatio with no focal ratio
   { name: "nebula", scene: "obstructed", options: { nebula: true },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "flatTopUnder", scene: "obstructed", options: { flatTopUnder: true },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "slowRatio", scene: "obstructed", options: { slowRatio: true }, focalRatio: null,
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   // M11h (design 9.1, revision 8.16): the obstructed scene with its two
   // options of the marked fit (tests/node/MLRUserSources.test.js)
   { name: "nebulaUnder", scene: "obstructed", options: { nebulaUnder: true },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   { name: "ghostSecond", scene: "obstructed", options: { ghostSecond: true },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   // M11j (design 9.1, revision 8.17): tiltedCoreless with six reflections
   // in view and no profile angles (tests/node/MLRVaneFew.test.js)
   { name: "tiltedFew6", scene: "tiltedCoreless", options: { fewDiscs: 6 },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 16, fitOptions: { obstructionFromProfile: false } } } },
   // M11k (design 9.1, revision 8.18): noSourceRefused's scene, a pattern
   // about a star too faint to cause it, with no blind search
   // (tests/node/MLRNoSource.test.js); its pixels made by the current
   // generator for both cores
   { name: "faintSource", scene: "obstructedVanes", options: { faintSource: { star: 0.03, gain: 15 } },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8, fitDistortion: false, vanes: { anglesDeg: [ 40.0, 129.5 ] }, blindFits: 0 } } },
   // M11m (design 9.1, revision 8.20): the same with a zero order drawn on
   // the lattice's surface (tests/node/MLRCentre.test.js, centreRemoveAnyway)
   { name: "faintSourceZero", scene: "obstructedVanes", options: { faintSource: { star: 0.03, gain: 15, zero: 3e-5 } },
     keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
     plan: { factor: 2, pipeline: { lengthScale: 8, fitDistortion: false, vanes: { anglesDeg: [ 40.0, 129.5 ] }, blindFits: 0 } } }
];

// M11m: the forced cases of the m11l level
const FORCED_CASES = [
   { label: "faintSourceZero, [Remove anyway]", scene: "faintSourceZero" }
];

/*
 * M11h: the marked cases of the m11g level, entries of rules 1 (marks as
 * tests/node/MLRMarkCases.test.js places them, off the discs' centres).
 * marks( L, src, At ) gives the marks from the detection's lattice L and
 * source src; star false leaves the entry without a star.
 */
const MARKED_CASES = [
   { label: "obstructedVanes, two opposite marks", scene: "obstructedVanes",
     marks: ( L, At ) => [ At( L, 1, 0, 0.2*L.discRadius, -0.1*L.discRadius ), At( L, -1, 0, -0.14*L.discRadius, 0.2*L.discRadius ) ] },
   { label: "obstructedVanes, one mark and the star", scene: "obstructedVanes",
     marks: ( L, At ) => [ At( L, 1, 0, 0.1*L.discRadius, 0.05*L.discRadius ) ] },
   { label: "window, three marks in two rings", scene: "window",
     marks: ( L, At ) => [ At( L, 1, 0, 0.15*L.discRadius, 0 ), At( L, -1, 0, -0.15*L.discRadius, 0.075*L.discRadius ),
                           At( L, 2, 0, 0.075*L.discRadius, -0.15*L.discRadius ) ] },
   { label: "nebulaUnder, two marks on one side", scene: "nebulaUnder", truth: true,
     marks: ( L, At ) => [ At( L, 1, 0, 3, -2 ), At( L, 2, 0, -2, 3 ) ] },
   // M11j: entries of rules 2 (the m11h level)
   { label: "tiltedCoreless, six in view, rules 2", scene: "tiltedFew6", truth: true, rules: 2,
     marks: ( L, At ) => [ At( L, 1, 0, 0, 0 ), At( L, 0, -1, 0, 0 ) ] },
   { label: "nebulaUnder, two marks on one side, rules 2", scene: "nebulaUnder", truth: true, rules: 2,
     marks: ( L, At ) => [ At( L, 1, 0, 3, -2 ), At( L, 2, 0, -2, 3 ) ] }
];

/*
 * M11d: the stepped scene of the interior stage alone (design 9.1,
 * regressionM11c): R15's stepped interior in both classes, the (1,0) disc
 * drawn larger, shifted and elliptic, the (0,1) disc brighter and dimmer by
 * quadrant, noise; flagged warped, so the alignment runs.
 */
function StageSpec( name )
{
   if ( name !== "steppedWarped" )
      throw new Error( "unknown stage scene " + name );
   const H = 8;
   const count = 25;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 0.9;
      for ( let h = 1; h <= H; h += 2 )
         coef[k*stride + 2*h - 1] = -1.2*(2/Math.PI)*((((h - 1)/2) % 2 === 0) ? 1 : -1)/h;
   }
   const step = { rho0: 0, step: 0.05, count, harmonics: H, coef, mirror: false };
   return { seed: 7, noise: 0.03, edgeWidth: 16, template: () => step,
            align: ( m, n ) => (m === 1 && n === 0) ? { tx: 3, ty: -2, outer: Float64Array.from( [ 0.02, 0, 0, 0.01, 0 ] ),
                                                      hole: Float64Array.from( [ 0.015, 0, 0, 0, 0 ] ) } : null,
            sector: ( m, n, phi ) => (m === 0 && n === 1) ? 1 + 0.3*Math.sign( Math.cos( 2*phi ) ) : 1 };
}

/*
 * The interior stage of one core on a stage scene (made by the current
 * core's MLRSyntheticStageScene(), so both cores get the same arrays):
 * { lattice, layer (the lattice layer drawn by that core), analysis }.
 */
function RunStage( root, S, name, level )
{
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const sc = S.MLRSyntheticStageScene( StageSpec( name ) );
   const options = (level !== null) ? P.MLRRegressionOptions( level, { ref: 0 } ) : { ref: 0 };
   P.MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, options );
   const L = sc.lattices[0];
   const plan = P.MLRRemovalPlan( [ L ], sc.maps.fullWidth, sc.maps.fullHeight, 1, { sources: sc.sources } );
   const layer = P.MLRRenderLatticeLayer( plan, P.MLRNewTile( 0, 0, sc.maps.width, sc.maps.height, sc.maps.factor ) )[0];
   const Rf = PJSRNode.Load( path.join( root, "src", "core", "MLRReflections.js" ) ).context;
   const an = Rf.MLRAnalyseReflections( sc.maps, { sources: sc.sources, lattices: sc.lattices, imageFlags: sc.flags }, Rf.MLRNewAdjust( {} ),
                                        Object.assign( { ref: 0 }, (level !== null) ? options.analysis || {} : {} ) );
   const analysis = JSON.stringify( { summary: an.summary, rows: an.rows.map( r => ( { key: r.key, verdict: r.verdict, sentence: r.sentence,
                                                                                    scores: r.scores, suggestion: r.suggestion } ) ) } );
   return { lattice: L, layer, analysis };
}

/*
 * M11l: the analysis of a drawn scene with vane shadows (the scene of
 * reflVaneSuggest, made by the current core for both) by one core, with
 * the level's analysis options: summary and rows (key, verdict, sentence,
 * scores, suggestion, marks). M11o: spec, the scene's options (DRAWN_VANE
 * or DRAWN_EDGE). M11p: with spec.image the scene's image is handed over
 * (an older core ignores it) and the rows' edge records are compared too.
 */
function RunDrawn( root, level, spec )
{
   const V = require( "./refl-vane-scenes.js" );
   const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
   const sc = V.DrawnScene( Q, spec );
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const Rf = PJSRNode.Load( path.join( root, "src", "core", "MLRReflections.js" ) ).context;
   const options = (level !== null) ? P.MLRRegressionOptions( level, { ref: 0 } ).analysis || {} : {};
   const an = Rf.MLRAnalyseReflections( sc.maps, sc.result, Rf.MLRNewAdjust( {} ),
                                        Object.assign( { ref: 0 }, (spec.image === true) ? { image: sc.image } : {}, options ) );
   return JSON.stringify( { summary: an.summary, rows: an.rows.map( r => Object.assign( { key: r.key, verdict: r.verdict, sentence: r.sentence,
                                                                                         scores: r.scores, suggestion: r.suggestion, marks: r.marks },
                                                                                       (spec.image === true) ? { edgesMeasured: r.edgesMeasured } : {} ) ) } );
}

function Snapshot( rev )
{
   const dir = fs.mkdtempSync( path.join( os.tmpdir(), "mlr-regression-" + rev + "-" ) );
   const tar = path.join( dir, "snapshot.tar" );
   childProcess.execFileSync( "git", [ "-C", ROOT, "archive", "--format=tar", "-o", tar, rev, "src", "tests/pi" ] );
   // relative names in the snapshot's own folder: GNU tar takes "C:" for a host
   childProcess.execFileSync( "tar", [ "-xf", "snapshot.tar" ], { cwd: dir } );
   return dir;
}

function Run( root, entry, composite, scene, extra )
{
   const T = PJSRNode.Load( path.join( root, "tests", "pi", "MLRPiShared.js" ) ).context;
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const planOptions = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
   // M11g: a scene run with no focal ratio (slowRatio)
   if ( entry.focalRatio === null )
      delete planOptions.focalRatio;
   const plan = T.MLRPlanRun( input, planOptions );
   if ( !plan.ready )
      throw new Error( entry.name + ": plan not ready: " + plan.problems.join( "; " ) );
   const W = scene.width;
   const H = scene.height;
   const nc = scene.channelCount;
   let options = plan.pipeline;
   if ( extra !== null )
      options = P.MLRRegressionOptions( extra, Object.assign( {}, plan.pipeline, {
         fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {} ) } ) );
   const maps = P.MLRBuildMaps( composite, W, H, plan.pipeline.factor );
   const result = P.MLRRunPipeline( composite, W, H, Object.assign( {}, options, { maps } ) );
   const removalPlan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, nc, options );
   const removed = P.MLRApplyRemoval( composite, W, H, removalPlan, { skyModels: result.located.skyModels } );
   // the absolute mask (M8's mask API differs: compared where both cores make one)
   let mask = null;
   try
   {
      mask = P.MLRRenderMask( result.lattices, W, H, nc, { mode: "absolute", channels: "perChannel", sources: result.sources,
                                                           adjust: (options.adjust !== undefined) ? options.adjust : null } ).images;
   }
   catch ( x )
   {
      mask = null;
   }
   // the analysis of the reflections (m10e1), with the level's options
   let analysis = null;
   if ( fs.existsSync( path.join( root, "src", "core", "MLRReflections.js" ) ) )
   {
      const Rf = PJSRNode.Load( path.join( root, "src", "core", "MLRReflections.js" ) ).context;
      const an = Rf.MLRAnalyseReflections( maps, result, Rf.MLRNewAdjust( {} ),
                                           Object.assign( { ref: P.MLRPipelineReferenceChannel( result.sources ) }, options.analysis || {} ) );
      analysis = JSON.stringify( { summary: an.summary, rows: an.rows.map( r => ( { key: r.key, verdict: r.verdict, sentence: r.sentence,
                                                                                    scores: r.scores, suggestion: r.suggestion } ) ) } );
   }
   return { result, corrected: removed.channels, mask, analysis };
}

/*
 * M11h: one core's marked case: the detection as the session makes it, the
 * entry applied by MLRPipelineApplyMarked(), the removal of what it leaves.
 * marks: the image positions (the current core's, handed to both).
 */
function RunMarked( root, entry, scene, level, marks, star, rules )
{
   const T = PJSRNode.Load( path.join( root, "tests", "pi", "MLRPiShared.js" ) ).context;
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } ) );
   const W = scene.width;
   const H = scene.height;
   let options = plan.pipeline;
   if ( level !== null )
      options = P.MLRRegressionOptions( level, Object.assign( {}, plan.pipeline, {
         fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {} ) } ) );
   const maps = P.MLRBuildMaps( scene.composite, W, H, plan.pipeline.factor );
   const result = P.MLRRunPipeline( scene.composite, W, H, Object.assign( {}, options, { maps } ) );
   P.MLRPipelineKeepBase( result );
   const e = Object.assign( { marks, star, starBy: "auto", fit: null }, (rules === 2) ? { rules: 2 } : {} );
   const r = P.MLRPipelineApplyMarked( scene.composite, W, H, result, P.MLRNewAdjust( { marked: [ e ] } ),
                                       Object.assign( {}, options, { maps } ) );
   const removalPlan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, scene.channelCount,
                                                 Object.assign( {}, options, { adjust: r.adjust } ) );
   const removed = P.MLRApplyRemoval( scene.composite, W, H, removalPlan, { skyModels: result.located.skyModels } );
   return { result, corrected: removed.channels, entries: JSON.stringify( r.entries ), fit: JSON.stringify( r.adjust.marked[0].fit ),
            report: JSON.stringify( result.report ) };
}

/*
 * M11m: one core's forced case: the detection as the session makes it, then
 * [Remove anyway] on the candidate it offers (adjust.forced, through
 * MLRPipelineApplyMarked() as the session's rebuild runs it), the removal.
 */
function RunForced( root, entry, scene, level )
{
   const T = PJSRNode.Load( path.join( root, "tests", "pi", "MLRPiShared.js" ) ).context;
   const P = PJSRNode.Load( path.join( root, "src", "core", "MLRPipeline.js" ) ).context;
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: (entry.history || []).slice() };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } ) );
   const W = scene.width;
   const H = scene.height;
   let options = plan.pipeline;
   if ( level !== null )
      options = P.MLRRegressionOptions( level, Object.assign( {}, plan.pipeline, {
         fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {} ) } ) );
   const maps = P.MLRBuildMaps( scene.composite, W, H, plan.pipeline.factor );
   const result = P.MLRRunPipeline( scene.composite, W, H, Object.assign( {}, options, { maps } ) );
   P.MLRPipelineKeepBase( result );
   const offer = P.MLRPipelineOfferCandidate( result );
   if ( offer === null )
      return { result, corrected: [], report: "", offer: "none" };
   const adjust = P.MLRNewAdjust( { forced: [ [ offer.star.x, offer.star.y ] ] } );
   P.MLRPipelineApplyMarked( scene.composite, W, H, result, adjust, Object.assign( {}, options, { maps } ) );
   const removalPlan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, scene.channelCount,
                                                 Object.assign( {}, options, { adjust } ) );
   const removed = P.MLRApplyRemoval( scene.composite, W, H, removalPlan, { skyModels: result.located.skyModels } );
   return { result, corrected: removed.channels, report: JSON.stringify( result.report ),
            offer: "K " + offer.K.toFixed( 1 ) + ", z " + offer.z.toFixed( 1 ) };
}

/*
 * The marks of a marked case, from the current core: the lattice the case
 * places them on (the detection's, or the scene's truth) and the star.
 */
function MarkedInput( S, entry, scene, c )
{
   const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const At = ( L, m, n, dx, dy ) =>
   {
      const g = P.MLRLatticeGeometry( L );
      const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ L.star.x + p.x + dx, L.star.y + p.y + dy, 0 ];
   };
   let L;
   if ( c.truth === true )
   {
      const t = scene.truth.components.find( q => q.part === "lattice" );
      L = { K: t.K, s: t.s, discRadius: t.discRadius, epsilon: t.epsilon, band: t.band, phi: 0, patternCentre: t.patternCentre,
            star: { x: scene.truth.star.x, y: scene.truth.star.y } };
   }
   else
   {
      const b = Run( ROOT, entry, scene.composite, scene, null );
      L = b.result.lattices[0];
   }
   return { marks: c.marks( L, At ), star: [ L.star.x, L.star.y ] };
}

function Compare( a, b, label, out )
{
   let differ = 0;
   let first = -1;
   const n = Math.min( a.length, b.length );
   for ( let i = 0; i < n; ++i )
      if ( !Object.is( a[i], b[i] ) )
      {
         if ( first < 0 )
            first = i;
         ++differ;
      }
   out.push( { label, length: [ a.length, b.length ], differ, first } );
   return differ === 0 && a.length === b.length;
}

function Main()
{
   // M11s: --bare runs the current core without the level (its defaults)
   const bare = process.argv.indexOf( "--bare" ) >= 0;
   const named = process.argv.slice( 2 ).filter( a => a !== "--bare" );
   const levels = (named.length > 0) ? named : [ "m8", "m9" ];
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const spec = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   let failed = 0;
   for ( const levelName of levels )
   {
      const L = LEVELS[levelName];
      const level = bare ? null : levelName;
      const shown = bare ? levelName + " --bare" : levelName;
      const old = Snapshot( L.rev );
      for ( const name of L.scenes )
      {
         const entry = spec.scenes.find( e => e.name === name ) || EXTRA_SCENES.find( e => e.name === name );
         const scene = S.MLRStandardScene( entry.scene || entry.name, entry.options );
         const t0 = process.hrtime.bigint();
         const a = Run( old, entry, scene.composite, scene, null );
         const b = Run( ROOT, entry, scene.composite, scene, level );
         const rows = [];
         let ok = true;
         for ( let c = 0; c < scene.channelCount; ++c )
         {
            ok = Compare( a.corrected[c], b.corrected[c], "corrected channel " + c, rows ) && ok;
            if ( a.mask !== null && b.mask !== null )
               ok = Compare( a.mask[c], b.mask[c], "absolute mask channel " + c, rows ) && ok;
         }
         const la = a.result.lattices;
         const lb = b.result.lattices;
         ok = ok && la.length === lb.length;
         for ( let k = 0; k < Math.min( la.length, lb.length ); ++k )
            for ( const key of [ "K", "s", "discRadius", "epsilon", "z", "score", "sumZ" ] )
               if ( !Object.is( la[k][key], lb[k][key] ) )
               {
                  ok = false;
                  rows.push( { label: "lattice " + k + " " + key, values: [ la[k][key], lb[k][key] ] } );
               }
         if ( L.analysis === true && a.analysis !== b.analysis )
         {
            ok = false;
            rows.push( { label: "analysis", differ: 1, first: [ a.analysis.slice( 0, 300 ), b.analysis.slice( 0, 300 ) ] } );
         }
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") " + name + ": " + la.length + " lattice(s), " +
                      (ok ? "bit-identical" : JSON.stringify( rows.filter( r => r.differ !== 0 ) )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11d: the interior stage alone on its scenes
      for ( const name of (L.stage || []) )
      {
         const t0 = process.hrtime.bigint();
         const a = RunStage( old, S, name, null );
         const b = RunStage( ROOT, S, name, level );
         const rows = [];
         const Plain = x => JSON.stringify( x, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
         let ok = Compare( a.layer, b.layer, "lattice layer", rows );
         const ia = a.lattice.interior;
         const ib = b.lattice.interior;
         ok = ok && (ia === null) === (ib === null);
         if ( ia !== null && ib !== null )
         {
            const ka = Object.keys( ia.orders ).sort();
            const kb = Object.keys( ib.orders ).sort();
            ok = ok && ka.join( "|" ) === kb.join( "|" );
            for ( const key of ka )
               if ( ib.orders[key] !== undefined )
                  ok = Compare( ia.orders[key].coef, ib.orders[key].coef, "template " + key, rows ) && ok;
            ok = ok && Plain( ia.align || null ) === Plain( ib.align || null ) &&
                 (L.stageWhole === true ? Plain( ia.reach ) === Plain( ib.reach ) : ib.reach === undefined);
         }
         const aa = a.lattice.interiorAlignment;
         const ab = b.lattice.interiorAlignment;
         const Kept = x => (x !== null && x !== undefined) ? x.kept : null;
         if ( L.stageWhole === true )
         {
            // m11d: both cores run every path of revision 8.12
            const parts = [ [ "alignment", aa, ab ], [ "rings", a.lattice.ownRings, b.lattice.ownRings ],
                            [ "classes", a.lattice.interiorClasses, b.lattice.interiorClasses ],
                            [ "feet", a.lattice.interiorFeet, b.lattice.interiorFeet ] ];
            for ( const [ label, x, y ] of parts )
               if ( Plain( x ) !== Plain( y ) )
               {
                  ok = false;
                  rows.push( { label, differ: 1 } );
               }
         }
         else
         {
            // the alignment report in its old form
            ok = ok && Kept( aa ) === Kept( ab ) && (ab === null || ab === undefined || ab.classes === undefined);
            ok = ok && b.lattice.ownRings === undefined;
            ok = ok && (b.lattice.interiorClasses || []).every( c => c.candidate === "ramp" || c.candidate === "pattern" );
         }
         if ( L.analysis === true && a.analysis !== b.analysis )
         {
            ok = false;
            rows.push( { label: "analysis", differ: 1, first: [ a.analysis.slice( 0, 300 ), b.analysis.slice( 0, 300 ) ] } );
         }
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") stage " + name + ": alignment kept " + Kept( aa ) + ", " +
                      (ok ? "bit-identical" : JSON.stringify( rows.filter( r => r.differ !== 0 ) )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11h: the marked cases, entries of rules 1 (M11j: and of rules 2)
      for ( const c of (L.marked === true) ? MARKED_CASES.filter( q => q.rules !== 2 || L.markedRules2 === true ) : [] )
      {
         const entry = spec.scenes.find( e => e.name === c.scene ) || EXTRA_SCENES.find( e => e.name === c.scene );
         const scene = S.MLRStandardScene( entry.scene || entry.name, entry.options );
         const t0 = process.hrtime.bigint();
         const input = MarkedInput( S, entry, scene, c );
         const a = RunMarked( old, entry, scene, null, input.marks, input.star, c.rules );
         const b = RunMarked( ROOT, entry, scene, level, input.marks, input.star, c.rules );
         const rows = [];
         let ok = true;
         for ( let k = 0; k < scene.channelCount; ++k )
            ok = Compare( a.corrected[k], b.corrected[k], "corrected channel " + k, rows ) && ok;
         const la = a.result.lattices;
         const lb = b.result.lattices;
         ok = ok && la.length === lb.length;
         for ( let k = 0; k < Math.min( la.length, lb.length ); ++k )
            for ( const key of [ "K", "s", "discRadius", "epsilon", "z", "score", "sumZ", "marked", "forced" ] )
               if ( !Object.is( la[k][key], lb[k][key] ) )
               {
                  ok = false;
                  rows.push( { label: "lattice " + k + " " + key, values: [ la[k][key], lb[k][key] ] } );
               }
         for ( const key of [ "entries", "fit", "report" ] )
            if ( a[key] !== b[key] )
            {
               ok = false;
               rows.push( { label: key, differ: 1, first: [ a[key].slice( 0, 300 ), b[key].slice( 0, 300 ) ] } );
            }
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         const status = JSON.parse( b.entries )[0];
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") marked " + c.label + ": " + (status ? status.status : "?") +
                      (lb.some( x => x.marked === true ) ? ", K " + lb.find( x => x.marked === true ).K.toFixed( 1 ) : "") + ", " +
                      (ok ? "bit-identical" : JSON.stringify( rows.filter( r => r.differ !== 0 ) )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11m: the forced cases ([Remove anyway])
      for ( const c of (L.forced === true) ? FORCED_CASES : [] )
      {
         const entry = EXTRA_SCENES.find( e => e.name === c.scene );
         const scene = S.MLRStandardScene( entry.scene || entry.name, entry.options );
         const t0 = process.hrtime.bigint();
         const a = RunForced( old, entry, scene, null );
         // D357 renamed the button that the report's note names, nothing else
         a.report = a.report.replace( "user's request (Remove anyway)", "user's request (Enable)" );
         const b = RunForced( ROOT, entry, scene, level );
         const rows = [];
         let ok = a.offer === b.offer && a.corrected.length === b.corrected.length && b.offer !== "none";
         for ( let k = 0; k < Math.min( a.corrected.length, b.corrected.length ); ++k )
            ok = Compare( a.corrected[k], b.corrected[k], "corrected channel " + k, rows ) && ok;
         if ( a.report !== b.report )
         {
            ok = false;
            rows.push( { label: "report", differ: 1, first: [ a.report.slice( 0, 300 ), b.report.slice( 0, 300 ) ] } );
         }
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") forced " + c.label + ": offer " + b.offer + ", " +
                      b.result.sources.length + " source(s), " +
                      (ok ? "bit-identical" : JSON.stringify( rows.filter( r => r.differ !== 0 ) )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11l: the analysis of a drawn scene with vane shadows
      if ( L.drawnVane === true )
      {
         const t0 = process.hrtime.bigint();
         const a = RunDrawn( old, null, DRAWN_VANE );
         const b = RunDrawn( ROOT, level, DRAWN_VANE );
         const ok = a === b;
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") drawn vane scene: " + JSON.parse( b ).summary[0] + ", " +
                      (ok ? "bit-identical" : JSON.stringify( [ a.slice( 0, 300 ), b.slice( 0, 300 ) ] )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11o: the analysis of reflEdgeSuggest's drawn scene
      if ( L.drawnEdge === true )
      {
         const t0 = process.hrtime.bigint();
         const a = RunDrawn( old, null, DRAWN_EDGE );
         const b = RunDrawn( ROOT, level, DRAWN_EDGE );
         const ok = a === b;
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") drawn edge scene: " + JSON.parse( b ).summary[0] + ", " +
                      (ok ? "bit-identical" : JSON.stringify( [ a.slice( 0, 300 ), b.slice( 0, 300 ) ] )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11p: the analysis of reflFine's drawn scene, the image handed over
      if ( L.drawnFine === true )
      {
         const t0 = process.hrtime.bigint();
         const a = RunDrawn( old, null, DRAWN_FINE );
         const b = RunDrawn( ROOT, level, DRAWN_FINE );
         const ok = a === b;
         const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
         console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") drawn fine scene: " + JSON.parse( b ).summary[0] + ", " +
                      (ok ? "bit-identical" : JSON.stringify( [ a.slice( 0, 300 ), b.slice( 0, 300 ) ] )) + " [" + seconds.toFixed( 1 ) + " s]" );
         if ( !ok )
            ++failed;
      }
      // M11f: darkRing with its background floor (M11g: and the pair with
      // values per reflection)
      if ( L.floor === true )
         for ( const run of FLOOR_RUNS.filter( r => r.pair !== true || L.floorPair === true ) )
         {
            const t0 = process.hrtime.bigint();
            const a = RunFloor( old, S, run );
            const b = RunFloor( ROOT, S, run );
            const rows = [];
            let ok = a.lifted === b.lifted;
            for ( let c = 0; c < a.channels.length; ++c )
               ok = Compare( a.channels[c], b.channels[c], "corrected channel " + c, rows ) && ok;
            const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
            console.log( (ok ? "pass " : "FAIL ") + shown + " (" + L.rev + ") " + run.label + ": " + b.lifted + " samples lifted, " +
                         (ok ? "bit-identical" : JSON.stringify( rows.filter( r => r.differ !== 0 ) )) + " [" + seconds.toFixed( 1 ) + " s]" );
            if ( !ok )
               ++failed;
         }
      fs.rmSync( old, { recursive: true, force: true } );
   }
   process.exitCode = (failed > 0) ? 1 : 0;
}

/*
 * Run as a program, the check; required (M11k:
 * tests/node/MLRNoSourceNever.test.js), the scene lists and their plans.
 */
if ( require.main === module )
   Main();

module.exports = { LEVELS, EXTRA_SCENES };

// ----------------------------------------------------------------------------
// EOF check-regression.js - Released 2026-12-29
