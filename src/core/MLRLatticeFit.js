// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRLatticeFit.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Stage 5 of design section 7.6: the lattice fit about a given source, with
 * the OSC handling of section 7.8 (milestone M6).
 *
 *    result = MLRFitLattice( maps, options )
 *
 * maps is an MLRMaps object (MLRMaps.js) at the fit factor bF. The fit
 *
 *  1. builds, per channel, the star-suppressed map and the block-mean map
 *     minus a robust quadratic sky (MLRFitSkyModel()), with weights that
 *     drop suppressed blocks, the core (r < 1.5 rCore), the ghost-edge
 *     bands, an optional exclusion mask and partial border blocks;
 *  2. for RGB, forms the colour-decorrelated geometry image
 *     D = C_ref - Sum alpha_k C_k (section 7.8), alpha >= 0 from a robust
 *     regression of the demeaned reference channel on the others;
 *  3. scans the order ladder (K over 3 to 45 mm, and s for broadband) on
 *     the 4 bF grid: each trial lattice is scored with its rotated null and
 *     ranked by the excess; z is that of the excess curve, high-passed;
 *  4. searches the pattern centre at the strongest scan peaks (offset bound
 *     plus tilt bound, design 7.7) and rescans about it when it gains;
 *  5. refines K and s (as two ladder radii for broadband), the disc radius,
 *     the band, the pattern centre and epsilon by variable projection with
 *     Nelder-Mead, coarse to fine (4 bF, then 2 bF), then one gradient g per
 *     order class by golden section (two rounds), then the vane profile
 *     (width, depth, flank) or mask mode;
 *  6. solves the class amplitudes on the bF grid with five reweighting
 *     passes, scores the rotated nulls, and accepts the lattice when z >= 6,
 *     score >= 3 x null and the summed amplitude is >= 5 sigma;
 *  7. with the geometry fixed, solves the amplitudes of every channel on its
 *     own map and accepts each channel at >= 5 sigma against its own nulls;
 *     M11t (design 7.37): in the decorrelated mode a lattice that is not
 *     forced also needs score >= 3 x the seven turned lattices each solved
 *     on robust weights of its own, and a channel that passes its test;
 *  8. after an accepted lattice, scans again for a second one with the
 *     first subtracted (maxLattices 2).
 *
 * Linear model (section 7.6). On each grid the data are fitted, under
 * weights w, by a free radial function about the source plus demeaned
 * x, y, x^2, xy, y^2 plus Sum_class A_class basis_class, A >= 0. The radial
 * function is projected out exactly (Frisch-Waugh): per ring a constant
 * and a linear term in the radius, so a steep halo does not leak through
 * the width of a ring (choice made in M6; the design's ring mean is the
 * constant alone). The basis images are sparse (only the disc pixels), and
 * the projection's effect on their inner products is applied through
 * per-ring sums, so a solve costs about the number of disc pixels, not the
 * frame. The polynomial is eliminated by a Schur complement and the class
 * amplitudes solved by Lawson-Hanson NNLS with the ridge 1e-4 trace/m.
 *
 * Score: (S0 - RSS)/S0 - p/nEff, with S0 the weighted sum of squares after
 * the radial function and the polynomial, p the number of non-zero classes
 * and nEff = (Sum w)^2/Sum w^2: the explained fraction less what p free
 * amplitudes explain in pure noise ("noise-corrected", design 7.6).
 *
 * Choices made where the design leaves room (reported with M6):
 *
 * - Maps: the scan runs on the star-suppressed map (robust detection); the
 *   refinement and every amplitude solve run on the block-mean map, with
 *   suppressed blocks and blocks whose mean exceeds their 25th percentile
 *   by more than 5 robust sigma (field stars) at zero weight. The 25th
 *   percentile is not linear at a disc edge, which shrinks discs by about a
 *   quarter block; the mean map is unbiased there.
 * - The scan uses one wavelength sample (the band centre) and the disc
 *   radius K/(2N); the refinement and final solves use the full passband.
 *   The z of a broadband scan is computed on the profile max over s of the
 *   score, as a function of K.
 * - maxOrder is automatic for every scan point (MLRAutoMaxOrder()), then
 *   held during the refinement and recomputed for the final solve.
 * - The second-lattice scan subtracts the first lattice (its amplitudes
 *   held) and skips K within 5 % of it.
 * - Ghost-edge bands are masked as rings about the source, from
 *   R0 - d - 2 w to R0 + d + 2 w (d the ghost centre's distance from the
 *   source, w the edge width, at least one block): the ring-consistent form
 *   of "+/- 2 edge widths", since an offset disc leaves a crescent in every
 *   ring it crosses.
 * - The decorrelation coefficients alpha are kept >= 0, so no channel is
 *   added with a negative weight (which would amplify noise).
 * - The edge softening of the lattice discs is an option (edgeWidth), not a
 *   fitted parameter.
 * - Scan statistics: the scan ranks score - rotated null (the null is
 *   "scored alongside", design 7.6), because dense lattices of small K tile
 *   part of a real lattice and fit nebula and halo structure. The excess
 *   curve is high-passed by the median of its flanks at K x (1 +/- 6 % ...
 *   20 %), and z is that of the high-passed curve. The scan caps the order
 *   at 4 (14 classes), so trial lattices are compared at similar freedom;
 *   refinement and final solves use the automatic order up to 6.
 * - Weights: rings are weighted by their own scatter (rings too small to
 *   judge get 0), and the scan weights get three biweight passes on the
 *   null model (radial function and polynomial), which keeps bright nebula
 *   and the steep inner halo out of the scan. Streak sectors are masked out
 *   to the outer radius of the streak test (MLRStreakMask()).
 * - The pattern centre is a free parameter of each lattice, searched at the
 *   three strongest scan peaks. Revision 6 models the offset as a constant
 *   tilt per filter plus radial terms (section 7.11, M7); for one source the
 *   fitted centre is that offset, so nothing here conflicts with it.
 * - Classes whose discs show less than a quarter of one disc inside the
 *   frame are dropped (amplitude 0): such a sliver takes any value that
 *   suits the frame edge.
 * - sigma of the class amplitudes is that of the NNLS active set; the null
 *   of the acceptance is the largest score over 7 turns from 22.5 to 67.5
 *   degrees (a stricter reading of the 22.5-degree null).
 * - Gradient: one g per order class, +/- 1.5 (revision 6, R7), only for
 *   classes at >= 3 sigma, and kept only when it gains 25 sigma^2.
 * - Epsilon within 0.30 to 0.60, and +/- 0.06 of the profile value when the
 *   train gives one (obstructionFromProfile, default true).
 * - Vanes (revision 6): width, depth and flank fitted from the seeds 0.025,
 *   0.5, 0.3; kept when they beat no shadows by 25 sigma^2, else mask mode
 *   (the vane strips left out of the fit and the removal).
 * - Channels: a channel is accepted when its free fit is >= 5 sigma and the
 *   lattice of the geometry image, as one template column, fits it at >= 5
 *   sigma and >= 3 x the same template turned through the nulls. For RGB
 *   the reference channel removes A_D + Sum alpha_k A_k (the lattice of D
 *   taken back by linearity); its free fit is kept as freeAmplitudes.
 * - The sky models returned for the removal floor are refitted with the
 *   accepted lattice light subtracted.
 *
 * Changes made in M7 (reported):
 *
 * - A fixed K (options.fix.K) is judged against its neighbours: the scan
 *   curve runs over K x (1 +/- 0.35) about it and z is the fixed K's
 *   prominence z on that curve. In M6 the single trial got z = Infinity, so
 *   a lattice forced onto the window scene's 338 px ghost geometry was
 *   accepted although it does not capture the lattice.
 * - Seeds (options.seeds) are ranked with the scan peak by the scan's own
 *   statistic and each carries its own z on the scan curve (M6: a seed that
 *   won took the peak's z); a broadband seed without s takes the best s of
 *   the scan grid; every lattice pass ranks them again with the earlier
 *   lattices held, so a losing seed geometry is kept only on its own
 *   evidence. The ranking is returned (seedRankings).
 * - Per-channel acceptance also needs the template amplitude to be at least
 *   5 times the RMS of the signed amplitudes of the turned templates: a
 *   nebula can fit the template at 15 to 20 white-noise sigma by chance
 *   (starless scene, G and B).
 * - options.fitSource frees the source position that sets the tilt (the
 *   ring projection stays about options.star): the plate map distorts the
 *   order ladder asymmetrically by an amount set by the tilt, so a lattice
 *   without a visible star still places its source (starless scene: 2 to
 *   6 px).
 * - options.initial refines a given lattice without a scan (its z carried);
 *   options.aliasTest runs the alias test of design 7.7 step 2.
 * - Speed, same results: the ring corrections of a solve run over the rings
 *   two classes share, and the work arrays of the sparse basis are reused.
 *
 * Changes made in M9b (design revision 8.1, sections 4.4, 4.7, 7.6; each
 * with an off value that keeps revision 8 bit for bit: fitEdgeProfile,
 * discObliquity, fitReflectorTilt false, vaneMode "m9", acceptRefinedPupil
 * false):
 *
 * - After the first refinement, MLRLatticePupilSteps(): the edge width (a
 *   golden-section search, kept at F >= 9 against half the Fresnel scale),
 *   the tail of R12 with its shape fixed by physics (tau 0.5, L 0.45 x the
 *   Fresnel scale; kept at F >= 9 against no tail, each alternative at its
 *   own refitted step positions), the hole-edge width, the vane rule
 *   (shadows only at 3 sigma and with edges at most twice the vane), K, the
 *   disc, epsilon and the centre once more, the gradients, and the
 *   reflector-tilt term f (MLRLatticeTiltShare(): a measured split, else a
 *   gated fit at F >= 9, else 0 with the uncertainty widened). The cos^4
 *   factor is in every refinement solve. kappa (step 7) follows.
 * - Acceptance with the refined pupil: a first lattice within 1.5 of the
 *   threshold is refined too, and a lattice below the threshold is judged
 *   on the whole scan curve repeated with its refined pupil
 *   (MLRLatticeRescore(); the design's fixed-K window is not the scan's
 *   statistic, see there).
 * - The f gate counts a pair member with a quarter of a disc in the frame
 *   (the fit's class-area rule), not half a disc (MLRLatticeTiltShare()).
 *
 * Coordinates: full-resolution pixels, centres at integers. A grid of
 * factor F has the tile layout of MLRRenderer.js (block centres at
 * i F + (F - 1)/2).
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRLatticeFit_js
#define __MLRLatticeFit_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRVanes.js"
#include "MLRMaps.js"
#include "MLRLocal.js"
#include "MLRExclusion.js"

#define MLR_FIT_RIDGE               1e-4
#define MLR_FIT_IRLS_PASSES         5
#define MLR_FIT_ACCEPT_Z            6
#define MLR_FIT_NULL_RATIO          3
#define MLR_FIT_ACCEPT_SIGMA        5
#define MLR_FIT_NULL_ROTATION_DEG   22.5
#define MLR_FIT_NULL_TURNS          7        // acceptance nulls: 22.5 ... 67.5 degrees
#define MLR_FIT_NULL_STEP_DEG       7.5
#define MLR_FIT_TURN_MAX            2.5      // D372: degrees the whole pattern may be turned (a master registered to another night's frames)
#define MLR_FIT_TURN_STEP           0.5      // ... looked for in these steps first
#define MLR_FIT_TURN_F              25       // ... kept when the chi-square falls by this many times its unit
#define MLR_FIT_TURN_LEAST          0.05     // degrees: a smaller turn is none
#define MLR_FIT_TURN_ROUNDS         6        // ... refined again, at most this often, until it moves by less than that
#define MLR_FIT_ACCEPT_EVIDENCE     5        // D360 (R72): the evidence of the reflections one by one
#define MLR_FIT_EVIDENCE_PATCH      1.45     // the sky about a reflection: a circle of this many disc radii (plus one cell)
#define MLR_FIT_EVIDENCE_IN_FRAME   0.3      // a reflection counts with this part of its light inside the frame
#define MLR_FIT_EVIDENCE_CLIP       4        // one reflection counts for at most this many units
#define MLR_FIT_EVIDENCE_LEFT_OUT   1        // the strongest reflections left out
#define MLR_FIT_EVIDENCE_CELLS      8        // cells asked on a reflection and on the sky beside it
#define MLR_FIT_EVIDENCE_TURNED     8        // turned reflections asked for the unit
#define MLR_FIT_H_MIN_MM            3
#define MLR_FIT_H_MAX_MM            45       // R7: 35.4 to 35.8 mm (design revision 5: 32)
#define MLR_FIT_K_STEP              0.01     // relative, the scan's 1 % steps
#define MLR_FIT_S_MIN               0.10     // broadband grating sine range
#define MLR_FIT_S_MAX               0.27
#define MLR_FIT_S_STEP              0.02     // broadband scan in s (the design leaves the step open)
#define MLR_FIT_QUICK_K_STEP        0.03     // quick scans of the reference choice
#define MLR_FIT_QUICK_S_STEP        0.03
#define MLR_FIT_DISC_BOUND          0.15     // disc radius within +/- 15 % of K/(2N)
#define MLR_FIT_EPSILON_BOUND       0.06     // within +/- 0.06 of a profile value ...
#define MLR_FIT_EPSILON_MIN         0.30     // ... and within 0.30 to 0.60 (design revision 6; R7: 0.54)
#define MLR_FIT_EPSILON_MAX         0.60
#define MLR_FIT_EPSILON_UNKNOWN     0.45     // R17: the seed of an unknown obstruction (free in 0.30 to 0.60) ...
#define MLR_FIT_PUPIL_MARGIN        0.05     // ... kept as an annulus when it scores 5 % above the filled disc
#define MLR_FIT_TILT_BOUND          0.03     // rad: tiltBound of a free source (design 7.7, revision 8.1; 0.015 before)
#define MLR_FIT_CENTRE_TILT_BOUND   0.015    // rad: the scan's centre search adds 0.015 K (M7; kept at the M9b merge)
#define MLR_FIT_GRADIENT_MIN        -1.5     // per class (R7; the design's -1.5 ... +0.5 was one g per lattice)
#define MLR_FIT_GRADIENT_MAX        1.5
#define MLR_FIT_GRADIENT_TOLERANCE  0.02
#define MLR_FIT_GRADIENT_MIN_Z      3        // classes below 3 sigma keep their g
#define MLR_FIT_BAND_MAX            0.15
#define MLR_FIT_MAX_EVALUATIONS     400
#define MLR_FIT_CORE_EXCLUSION      1.5      // r < 1.5 rCore is not fitted
#define MLR_FIT_VANE_WIDTH          0.025    // design revision 6 seeds: width, depth, flank
#define MLR_FIT_VANE_DEPTH          0.5
#define MLR_FIT_VANE_FLANK          0.3
#define MLR_FIT_VANE_MAX_WIDTH      0.08
#define MLR_FIT_VANE_MAX_FLANK      0.6
#define MLR_FIT_VANE_CHI2           25       // a fitted vane width must gain 25 sigma^2
#define MLR_FIT_STAR_MASK_K         5        // mean - 25th percentile, robust sigmas
#define MLR_FIT_MAX_LATTICES        2
#define MLR_FIT_SECOND_EXCLUSION    0.05     // second scan skips K within 5 % of the first
#define MLR_FIT_DISC_PER_K          0.075    // disc radius/K when N is unknown (R6: 0.070 to 0.086)
#define MLR_FIT_POLY_TERMS          5
#define MLR_FIT_SCAN_WINDOW         0.2      // scan background: flanks out to K x (1 +/- 0.2)
#define MLR_FIT_SCAN_GUARD          0.06     // ... beyond K x (1 +/- 0.06)
#define MLR_FIT_SCAN_MAX_ORDER      4        // order cap of the scan (14 classes)
#define MLR_FIT_RING_SIGMA_K        1.5      // rings noisier than 1.5 x the median ring are down-weighted
#define MLR_FIT_RING_MIN_PIXELS     8
#define MLR_FIT_MIN_CLASS_AREA      0.25     // a class needs a quarter disc inside the frame
#define MLR_FIT_SCAN_ROBUST_PASSES  3        // biweight passes of the scan weights (null model)
#define MLR_FIT_BRIGHT_K            2.34     // D374: light above this many times the scatter is cut off there (brightScan)
#define MLR_FIT_OFFSET_BOUND        0.10     // pattern centre - source <= 0.10 |source - frame centre| + 10 px
#define MLR_FIT_CENTRE_GAIN         0.2      // the scan is repeated about a centre that gains 20 %
#define MLR_FIT_CENTRE_CANDIDATES   3        // scan peaks given a centre search
#define MLR_FIT_FIXED_K_WINDOW      0.35     // M7: a fixed K is judged on K x (1 +/- 0.35)
#define MLR_FIT_ALIAS_EVALUATIONS   40       // M7: short refinement of each alias neighbour
#define MLR_FIT_ALIAS_MARGIN        0.10     // design 7.12 aliasMargin
#define MLR_FIT_KAPPA_PRIOR         0.1      // M9: the Gaussian prior on the fitted kappa (owner ruling, question 5)
#define MLR_FIT_KAPPA_MAX           0.5      // ... searched within +/- 0.5
#define MLR_FIT_KAPPA_F             9        // ... used when it gains F >= 9 (design 4.2)
#define MLR_FIT_PROFILE_F           9        // M9b: each pupil term is kept at F >= 9 (design 4.4, 4.7)
#define MLR_FIT_EDGE_MAX            0.30     // edgeWidth 0 ... 0.30 discRadius (design 4.4)
#define MLR_FIT_EDGE_SEED_FRESNEL   0.5      // seed: half the Fresnel scale (R12, R14)
#define MLR_FIT_TAIL_TAU            0.5      // R12: the tail is fixed by physics, tau 0.5 ...
#define MLR_FIT_TAIL_FRESNEL        0.45     // ... and L 0.45 x the Fresnel scale
#define MLR_FIT_VANE_DEPTH_MAX      0.8      // vane depth 0 ... 0.8 for a lattice (design 7.12)
#define MLR_FIT_VANE_DEPTH_Z        3        // shadows rendered at 3 sigma ...
#define MLR_FIT_VANE_EDGE_RATIO     2        // ... and edgeWidth <= 2 vane widths (design 4.4)
#define MLR_FIT_VANE_REWEIGHT_ROUNDS  3      // revision 8.5 (D48): the weights follow the model ...
#define MLR_FIT_VANE_REWEIGHT_SETTLE  0.02   // ... until the depth moves less than this
#define MLR_FIT_VANE_REWEIGHT_DEPTH   0.5    // the first weighting: depth max( gate, 0.5 ) ...
#define MLR_FIT_VANE_REWEIGHT_FLANK   0.15   // ... and this flank (R19 section 3.3)
#define MLR_FIT_VANE_ANGLE_RANGE      2.5    // each line's angle within +/- 2.5 degrees of its seed ...
#define MLR_FIT_VANE_ANGLE_TOLERANCE  0.05   // ... to 0.05 degrees
#define MLR_FIT_VANE_BESIDE_RANGE     0.02   // D292: a line's distance from the middle within +/- 0.02 radii of its seed
#define MLR_FIT_VANE_BESIDE_MIN       0.03   // ... and at least this far beside it to replace shadows through the middle
#define MLR_FIT_VANE_SEARCH_CELLS     60     // the search on bF when a disc is under 60 cells of 2 bF
// M11j (design 7.30, D156): the gate of a cross found by the few rule
#define MLR_FIT_VANE_FEW_Z            5      // the two lines together (each alone: MLR_FIT_VANE_DEPTH_Z)
#define MLR_FIT_VANE_FEW_DEPTH_MAX    0.95   // a depth at its bound is a fit that ran away
#define MLR_FIT_REPEAT_EVALUATIONS  100      // step 4: K, discRadius, epsilon, centre once more
#define MLR_FIT_TILT_EVALUATIONS    100      // step 6: f free against f = 0, the same budget
#define MLR_FIT_TILT_PROFILE_STEP   0.15     // ... the profile uncertainty of f
#define MLR_FIT_TILT_TERM_MIN_PX    3        // tiltTermMinPx (design 4.7)
#define MLR_FIT_TILT_PAIR_AREA      0.25     // a pair member counts with a quarter disc in the frame (as a class)
#define MLR_FIT_RESCORE_BAND        1.5      // refined-pupil acceptance: refine from acceptZ - 1.5
#define MLR_FIT_KAPPA_PRIOR_RULE    0.15     // revision 8 (design 4.2 rule 2): kappaPrior
#define MLR_FIT_KAPPA_RADII         2        // rule 3, narrowband (s held): two distinct radii
#define MLR_FIT_KAPPA_HALF_DISC     0.5      // ... the outer with two orders whose disc is half in the frame
#define MLR_FIT_KAPPA_PROFILE_STEP  0.02     // rule 6: the profile at kappa +/- 0.02
#define MLR_FIT_KAPPA_PROFILE_EVALUATIONS 80 // ... each a Nelder-Mead of the other parameters
#define MLR_FIT_KAPPA_PROFILE_ITERATIONS 1   // Newton steps on the profile from the free refinement
#define MLR_FIT_KAPPA_REWEIGHT_PASSES 2      // s fitted: refinement stages with the weights made again ...
#define MLR_FIT_KAPPA_REWEIGHT_SETTLED 1e-3  // ... until s moves by under 0.1 %
#define MLR_FIT_KAPPA_EQUAL_ANGLE   (-1/6)   // R13: the kappa of a ladder in equal steps of angle (report)
#define MLR_FIT_PUPIL_SAMPLES       24       // samples per pupil radius for an order's in-frame share
#define MLR_FIT_SECOND_PEAK         0.30     // second-lattice test 3: gain over K (1 +/- 0.04) by 30 %
#define MLR_FIT_SECOND_PEAK_STEP    0.04
#define MLR_FIT_SECOND_CLASSES      2        // test 4: two classes at 3 sigma outside the first footprint
#define MLR_FIT_SECOND_CLASS_Z      3
#define MLR_FIT_SECOND_EPSILON      0.04     // test 2: freeing the pupil moves epsilon by < 0.04 ...
#define MLR_FIT_SECOND_RADIUS       0.05     // ... and the disc radius by < 5 %
#define MLR_FIT_SECOND_SAME_K       0.05     // test 5: K2 outside +/- 5 % of K1
#define MLR_FIT_SECOND_PUPIL_EVALUATIONS 100 // test 2: the refinement with the pupil freed
#define MLR_DISC_SKY_PATCH          1.6      // M11h (D146) discSkyPatch: the patch within 1.6 reaches of a disc
#define MLR_DISC_SKY_MIN_BLOCKS     8        // discSkyMinBlocks: a patch with fewer weighted blocks has no term
#define MLR_DISC_SKY_MIN_REACH      1.5      // a disc's reach is at least 1.5 blocks
#define MLR_DISC_SKY_MAX_PATCHES    400      // discSkyMaxPatches: a trial with more keeps today's sky (step 2)
#define MLR_DISC_SKY_STABILISER     1e-7     // the sky block's diagonal, relative to its mean (R32's)
// M11s (design 7.36, D246): seconds per counted unit of a fit's work, in
// PixInsight 1.9.6 on the owner's computer (R43; provisional: one machine)
#define MLR_WORK_S_BASIS            0.081e-6 // a basis entry (a grid cell a drawn disc covers)
#define MLR_WORK_S_SOLVE            0.0021e-6 // an entry of a solve's basis, times its basis images
#define MLR_WORK_S_SYSTEM           0.16e-6  // a grid cell of a system built

/*
 * M11s (design 7.36, D246): the work of one MLRFitLattice() call, counted
 * as it runs and reading no clock, so the same fit gives the same counts in
 * Node and in PixInsight. basis: at every basis built (MLRLatticeBasis()),
 * the entries of its sparse images; solve: at every solve
 * (MLRLatticeSolveSystem()), those entries times the number of basis
 * images; system: at every system built (MLRLatticeSystem()), the cells of
 * its grid. scan: the same three counted while MLRLatticeScan() runs, not
 * inside the rescore's scan (MLRLatticeRescore()). The fit's problem and its
 * levels hold the object; a level of no fit (the refits) holds none, and
 * nothing is counted there.
 */
function MLRNewFitWork()
{
   return { basis: 0, solve: 0, system: 0, scan: { basis: 0, solve: 0, system: 0 }, inScan: false };
}

function MLRFitWorkAdd( work, key, units )
{
   if ( work === undefined || work === null )
      return;
   work[key] += units;
   if ( work.inScan )
      work.scan[key] += units;
}

/*
 * The counts of a fit's work as the fit returns them: { basis, solve,
 * system, scan: { basis, solve, system } }, or null when none were counted.
 */
function MLRFitWorkCopy( work )
{
   if ( work === undefined || work === null )
      return null;
   return { basis: work.basis, solve: work.solve, system: work.system,
            scan: { basis: work.scan.basis, solve: work.scan.solve, system: work.scan.system } };
}

/*
 * M11s (design 7.36, D246): the seconds of counted work (a fit's work, or
 * its scan part) in PixInsight on the reference machine:
 *
 *    0.081e-6 basis + 0.0021e-6 solve + 0.16e-6 system
 *
 * R43: within 25 % of a fit's time in 100 of 163 fits of a second or more
 * (without a sky under each reflection), within a factor 2 in 157. NaN
 * without work.
 */
function MLRFitWorkSeconds( work )
{
   if ( work === undefined || work === null )
      return NaN;
   return MLR_WORK_S_BASIS*work.basis + MLR_WORK_S_SOLVE*work.solve + MLR_WORK_S_SYSTEM*work.system;
}

/*
 * M11h (design 7.29, D146): counters of the sky under each reflection, for
 * the tests. fits: MLRFitLattice() calls with discSky; patchSets: bases
 * given patches; patches: the patches of those sets; capped: bases left
 * with today's sky because they had more than discSkyMaxPatches patches;
 * solves: solves with at least one patch term; nullSets: the turned nulls of
 * a finish that had their own patches.
 */
var s_MLRDiscSkyCounters = { fits: 0, patchSets: 0, patches: 0, capped: 0, solves: 0, nullSets: 0 };

function MLRDiscSkyCounters()
{
   return s_MLRDiscSkyCounters;
}

/*
 * M11j (design 7.30, D154): what the few rule did, for the tests. fits:
 * MLRFitLattice() calls with vaneFew; crosses: crosses seeded and gated;
 * passed: crosses that passed the gate.
 */
var s_MLRVaneFewCounters = { fits: 0, crosses: 0, passed: 0 };

function MLRVaneFewCounters()
{
   return s_MLRVaneFewCounters;
}

// ----------------------------------------------------------------------------
// Grids
// ----------------------------------------------------------------------------

/*
 * A reduced grid of factor F over a fullWidth x fullHeight image, with the
 * tile of MLRRenderer.js. Pixels whose block is not whole are flagged in
 * partial (1 = partial; zero weight in every fit).
 */
function MLRLatticeNewGrid( fullWidth, fullHeight, factor )
{
   const width = Math.ceil( fullWidth/factor );
   const height = Math.ceil( fullHeight/factor );
   const partial = new Uint8Array( width*height );
   for ( let j = 0; j < height; ++j )
      for ( let i = 0; i < width; ++i )
         if ( (i + 1)*factor > fullWidth || (j + 1)*factor > fullHeight )
            partial[j*width + i] = 1;
   return {
      width, height, n: width*height, factor, fullWidth, fullHeight,
      tile: MLRNewTile( 0, 0, width, height, factor ),
      partial
   };
}

/*
 * Weighted block reduction of a bF-grid image (values, weights) by k to the
 * coarser grid: value = Sum w v/Sum w, weight = Sum w/k^2; partial coarse
 * blocks get weight 0. Returns { values, weights } (Float64Array).
 */
function MLRLatticeReduce( values, weights, fine, coarse )
{
   const k = coarse.factor/fine.factor;
   const outV = new Float64Array( coarse.n );
   const outW = new Float64Array( coarse.n );
   for ( let J = 0; J < coarse.height; ++J )
      for ( let I = 0; I < coarse.width; ++I )
      {
         const o = J*coarse.width + I;
         if ( coarse.partial[o] )
            continue;
         let sw = 0;
         let swv = 0;
         for ( let j = J*k; j < (J + 1)*k && j < fine.height; ++j )
            for ( let i = I*k; i < (I + 1)*k && i < fine.width; ++i )
            {
               const q = j*fine.width + i;
               const w = weights[q];
               if ( w > 0 )
               {
                  sw += w;
                  swv += w*values[q];
               }
            }
         if ( sw > 0 )
         {
            outV[o] = swv/sw;
            outW[o] = sw/(k*k);
         }
      }
   return { values: outV, weights: outW };
}

/*
 * The radial structure of a grid about (cx, cy) (full-resolution): ring
 * index (MLRRingSectorIndices() in grid pixels: bins of max( 1, 0.02 r ))
 * and the normalised radius within the ring, t in [-1, 1].
 */
function MLRLatticeRadial( grid, cx, cy )
{
   const F = grid.factor;
   const ci = MLRToReduced( cx, F );
   const cj = MLRToReduced( cy, F );
   const rs = MLRRingSectorIndices( grid.width, grid.height, ci, cj, { sectorCount: 1 } );
   const t = new Float64Array( grid.n );
   const edges = rs.edges;
   for ( let j = 0, q = 0; j < grid.height; ++j )
      for ( let i = 0; i < grid.width; ++i, ++q )
      {
         const k = rs.ring[q];
         if ( k < 0 )
            continue;
         const r = Math.hypot( i - ci, j - cj );
         const mid = 0.5*(edges[k] + edges[k + 1]);
         const half = 0.5*(edges[k + 1] - edges[k]);
         t[q] = (half > 0) ? (r - mid)/half : 0;
      }
   return { ring: rs.ring, t, count: rs.binCount };
}

/*
 * Demeaning polynomial columns x, y, x^2, xy, y^2 of a grid, in units of
 * half the larger image dimension about the image centre.
 */
function MLRLatticePoly( grid )
{
   const F = grid.factor;
   const xc = (grid.fullWidth - 1)/2;
   const yc = (grid.fullHeight - 1)/2;
   const scale = Math.max( grid.fullWidth, grid.fullHeight )/2;
   const cols = [];
   for ( let k = 0; k < MLR_FIT_POLY_TERMS; ++k )
      cols.push( new Float64Array( grid.n ) );
   for ( let j = 0, q = 0; j < grid.height; ++j )
   {
      const v = (MLRTileCentre( 0, j, F ) - yc)/scale;
      for ( let i = 0; i < grid.width; ++i, ++q )
      {
         const u = (MLRTileCentre( 0, i, F ) - xc)/scale;
         cols[0][q] = u;
         cols[1][q] = v;
         cols[2][q] = u*u;
         cols[3][q] = u*v;
         cols[4][q] = v*v;
      }
   }
   return cols;
}

// ----------------------------------------------------------------------------
// The linear system with the radial function and polynomial projected out
// ----------------------------------------------------------------------------

/*
 * Precomputes, for fixed weights w, everything of the linear fit that does
 * not depend on the lattice basis: the per-ring 2x2 Gram inverses, the
 * projected data and polynomial, their normal equations and S0.
 */
function MLRLatticeSystem( level, y, w )
{
   MLRHeartbeat();
   const n = level.grid.n;
   // M11s (D246): a system built counts its grid's cells
   MLRFitWorkAdd( level.work, "system", n );
   const ring = level.radial.ring;
   const t = level.radial.t;
   const R = level.radial.count;
   const g0 = new Float64Array( R );
   const g1 = new Float64Array( R );
   const g2 = new Float64Array( R );
   let sumW = 0;
   let sumW2 = 0;
   for ( let q = 0; q < n; ++q )
   {
      const wq = w[q];
      if ( !(wq > 0) || ring[q] < 0 )
         continue;
      const r = ring[q];
      g0[r] += wq;
      g1[r] += wq*t[q];
      g2[r] += wq*t[q]*t[q];
      sumW += wq;
      sumW2 += wq*wq;
   }
   const i00 = new Float64Array( R );
   const i01 = new Float64Array( R );
   const i11 = new Float64Array( R );
   for ( let r = 0; r < R; ++r )
   {
      if ( !(g0[r] > 0) )
         continue;
      const det = g0[r]*g2[r] - g1[r]*g1[r];
      if ( det > 1e-9*g0[r]*Math.max( g2[r], 1e-300 ) && g2[r] > 0 )
      {
         i00[r] = g2[r]/det;
         i01[r] = -g1[r]/det;
         i11[r] = g0[r]/det;
      }
      else
         i00[r] = 1/g0[r];
   }
   const sys = { level, w, n, R, i00, i01, i11, sumW, sumW2, nEff: (sumW2 > 0) ? sumW*sumW/sumW2 : 0 };
   sys.yt = MLRLatticeProject( sys, y );
   sys.y = y;
   sys.qt = [];
   for ( let k = 0; k < MLR_FIT_POLY_TERMS; ++k )
      sys.qt.push( MLRLatticeProject( sys, level.poly[k] ) );
   const P = MLR_FIT_POLY_TERMS;
   const Nqq = new Float64Array( P*P );
   const bq = new Float64Array( P );
   let S0 = 0;
   for ( let q = 0; q < n; ++q )
   {
      const wq = w[q];
      if ( !(wq > 0) )
         continue;
      const yq = sys.yt[q];
      S0 += wq*yq*yq;
      for ( let a = 0; a < P; ++a )
      {
         const wa = wq*sys.qt[a][q];
         bq[a] += wa*yq;
         for ( let b = 0; b <= a; ++b )
            Nqq[a*P + b] += wa*sys.qt[b][q];
      }
   }
   for ( let a = 0; a < P; ++a )
      for ( let b = 0; b < a; ++b )
         Nqq[b*P + a] = Nqq[a*P + b];
   MLRAddRidge( Nqq, P, 1e-10 );
   let L = MLRCholesky( Nqq, P );
   if ( L === null )
   {
      MLRAddRidge( Nqq, P, 1e-6 );
      L = MLRCholesky( Nqq, P );
   }
   sys.Lqq = L;
   sys.bq = bq;
   sys.S0 = S0;
   const u = (L !== null) ? MLRCholeskySolve( L, P, bq ) : new Float64Array( P );
   let explained = 0;
   for ( let a = 0; a < P; ++a )
      explained += bq[a]*u[a];
   sys.uq = u;                       // Nqq^-1 bq
   sys.S0p = S0 - explained;         // after the polynomial
   return sys;
}

/*
 * Per-ring noise weighting (choice made in M6): w times min( 1,
 * (k sigma_ref/sigma_ring)^2 ), sigma_ring the robust scatter (1.4826 MAD)
 * of the radially projected data in each ring, sigma_ref the median of the
 * ring scatters, k = MLR_FIT_RING_SIGMA_K. Near a bright star one block of
 * a coarse grid spans a steep part of the halo, and its streaks and wings
 * are not radial, so the inner rings hold far more non-lattice variance
 * than the rest; weighting them by their own scatter keeps them from
 * dominating the fit. Rings with fewer than MLR_FIT_RING_MIN_PIXELS pixels,
 * whose scatter cannot be judged (the innermost rings), get weight 0.
 */
function MLRLatticeRingWeights( level, y, w )
{
   const sys = MLRLatticeSystem( level, y, w );
   const r = sys.yt;
   const ring = level.radial.ring;
   const R = level.radial.count;
   const lists = [];
   for ( let k = 0; k < R; ++k )
      lists.push( [] );
   for ( let q = 0; q < sys.n; ++q )
      if ( w[q] > 0 && ring[q] >= 0 )
         lists[ring[q]].push( r[q] );
   const sigma = new Float64Array( R ).fill( NaN );
   const all = [];
   for ( let k = 0; k < R; ++k )
      if ( lists[k].length >= MLR_FIT_RING_MIN_PIXELS )
      {
         sigma[k] = MLRMADSigma( lists[k] );
         for ( let t = 0; t < lists[k].length; ++t )
            all.push( sigma[k] );
      }
   const out = Float64Array.from( w );
   if ( all.length === 0 )
      return out;
   const ref = MLR_FIT_RING_SIGMA_K*MLRMedian( all );
   for ( let q = 0; q < sys.n; ++q )
   {
      const k = ring[q];
      if ( k >= 0 && !(sigma[k] === sigma[k]) )
         out[q] = 0;
      else if ( k >= 0 && sigma[k] > ref )
         out[q] *= (ref/sigma[k])*(ref/sigma[k]);
   }
   return out;
}

/*
 * Weights of the scan (choice made in M6): the ring weights, then
 * MLR_FIT_SCAN_ROBUST_PASSES Tukey-biweight passes on the residual of the
 * null model (radial function and polynomial, no lattice). Bright nebula,
 * stars and streak remnants are down-weighted before any lattice is tried,
 * as the reweighting passes of section 7.6 do for the final solve; a lattice
 * near the scatter of the residual keeps most of its weight.
 *
 * D374 (design 7.80): a pattern of a few reflections far above that scatter
 * does not: its light is taken for something to be ignored, the more so the
 * brighter it is. bright: the weight of such cells falls as if their light
 * were cut off at MLR_FIT_BRIGHT_K times the scatter (Huber's), and never to
 * nothing.
 */
function MLRLatticeScanWeights( level, y, base, bright )
{
   const w0 = MLRLatticeRingWeights( level, y, base );
   let w = w0;
   const n = level.grid.n;
   for ( let pass = 0; pass < MLR_FIT_SCAN_ROBUST_PASSES; ++pass )
   {
      const sys = MLRLatticeSystem( level, y, w );
      const r = new Float64Array( n );
      const used = [];
      for ( let q = 0; q < n; ++q )
      {
         let v = sys.yt[q];
         for ( let k = 0; k < MLR_FIT_POLY_TERMS; ++k )
            v -= sys.uq[k]*sys.qt[k][q];
         r[q] = v;
         if ( w0[q] > 0 && level.radial.ring[q] >= 0 )
            used.push( v );
      }
      if ( used.length < 10 )
         break;
      const scale = MLRMADSigma( used );
      if ( !(scale > 0) )
         break;
      const cs = MLR_BIWEIGHT_C*scale;
      const nw = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         if ( !(w0[q] > 0) )
            continue;
         const u = r[q]/cs;
         const b = 1 - u*u;
         nw[q] = (bright === true) ? w0[q]*Math.min( 1, MLR_FIT_BRIGHT_K*scale/Math.max( Math.abs( r[q] ), 1e-300 ) ) :
                 ((b > 0) ? w0[q]*b*b : 0);
      }
      w = nw;
   }
   return w;
}

/*
 * v minus its weighted per-ring constant-and-slope fit (the projection of
 * the radial function), as a new Float64Array. Pixels outside every ring
 * get 0.
 */
function MLRLatticeProject( sys, v )
{
   MLRHeartbeat();
   const n = sys.n;
   const ring = sys.level.radial.ring;
   const t = sys.level.radial.t;
   const w = sys.w;
   const a0 = new Float64Array( sys.R );
   const a1 = new Float64Array( sys.R );
   for ( let q = 0; q < n; ++q )
   {
      const wq = w[q];
      if ( !(wq > 0) || ring[q] < 0 )
         continue;
      a0[ring[q]] += wq*v[q];
      a1[ring[q]] += wq*v[q]*t[q];
   }
   const c0 = new Float64Array( sys.R );
   const c1 = new Float64Array( sys.R );
   for ( let r = 0; r < sys.R; ++r )
   {
      c0[r] = sys.i00[r]*a0[r] + sys.i01[r]*a1[r];
      c1[r] = sys.i01[r]*a0[r] + sys.i11[r]*a1[r];
   }
   const out = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      const r = ring[q];
      if ( r >= 0 )
         out[q] = v[q] - c0[r] - c1[r]*t[q];
   }
   return out;
}

/*
 * Solves the class amplitudes of sparse basis images (from
 * MLRRenderLatticeBasisSparse()) on a precomputed system.
 *
 * options: ridge (1e-4), covariance (true).
 * Returns { x (Float64Array, per class), c (polynomial), rss, s0 (S0 after
 * the polynomial), score, sigma, sumSigma, sigma2, active, support }.
 */
function MLRLatticeSolveSystem( sys, basis, options )
{
   // M11s (D246): a solve counts its basis's entries times its images
   const work = sys.level.work;
   if ( work !== undefined && work !== null )
   {
      let entries = 0;
      for ( let j = 0; j < basis.length; ++j )
         entries += basis[j].index.length;
      MLRFitWorkAdd( work, "solve", entries*basis.length );
   }
   // M11h (design 7.29, D146): the sky under each reflection, when the basis
   // has patches and one of them has a term
   if ( basis.discSky !== undefined )
   {
      const solution = MLRLatticeSolveSky( sys, basis, options, basis.discSky );
      if ( solution !== null )
         return solution;
   }
   const ridge = MLROption( options, "ridge", MLR_FIT_RIDGE );
   const wantCov = MLROption( options, "covariance", true );
   const m = basis.length;
   const P = MLR_FIT_POLY_TERMS;
   const R = sys.R;
   const w = sys.w;
   const ring = sys.level.radial.ring;
   const t = sys.level.radial.t;
   const yt = sys.yt;
   const qt = sys.qt;
   const A0 = [];
   const A1 = [];
   const bc = new Float64Array( m );
   const Ncq = new Float64Array( m*P );
   const support = new Int32Array( m );
   // the rings each class touches (M7, for speed: the ring corrections below
   // run over the rings two classes share; the others add exact zeros)
   const ringLo = new Int32Array( m );
   const ringHi = new Int32Array( m );
   for ( let j = 0; j < m; ++j )
   {
      const idx = basis[j].index;
      const val = basis[j].value;
      const a0 = new Float64Array( R );
      const a1 = new Float64Array( R );
      let b = 0;
      let used = 0;
      let lo = R;
      let hi = -1;
      for ( let p = 0; p < idx.length; ++p )
      {
         const q = idx[p];
         const wq = w[q];
         if ( !(wq > 0) || ring[q] < 0 )
            continue;
         const wb = wq*val[p];
         const rq = ring[q];
         a0[rq] += wb;
         a1[rq] += wb*t[q];
         if ( rq < lo )
            lo = rq;
         if ( rq > hi )
            hi = rq;
         b += wb*yt[q];
         for ( let k = 0; k < P; ++k )
            Ncq[j*P + k] += wb*qt[k][q];
         ++used;
      }
      A0.push( a0 );
      A1.push( a1 );
      ringLo[j] = lo;
      ringHi[j] = hi;
      bc[j] = b;
      support[j] = used;
   }
   // class-class products: raw sparse overlaps less the ring corrections
   const N = new Float64Array( m*m );
   const scratch = sys.level.scratch;
   for ( let j = 0; j < m; ++j )
   {
      MLRHeartbeat();
      const idx = basis[j].index;
      const val = basis[j].value;
      for ( let p = 0; p < idx.length; ++p )
      {
         const q = idx[p];
         if ( w[q] > 0 && ring[q] >= 0 )
            scratch[q] = w[q]*val[p];
      }
      for ( let k = 0; k <= j; ++k )
      {
         let s = 0;
         const ik = basis[k].index;
         const vk = basis[k].value;
         for ( let p = 0; p < ik.length; ++p )
            s += scratch[ik[p]]*vk[p];
         const a0j = A0[j];
         const a1j = A1[j];
         const a0k = A0[k];
         const a1k = A1[k];
         let corr = 0;
         const r0 = Math.max( ringLo[j], ringLo[k] );
         const r1 = Math.min( ringHi[j], ringHi[k] );
         for ( let r = r0; r <= r1; ++r )
            if ( a0j[r] !== 0 || a1j[r] !== 0 )
               corr += a0j[r]*(sys.i00[r]*a0k[r] + sys.i01[r]*a1k[r]) + a1j[r]*(sys.i01[r]*a0k[r] + sys.i11[r]*a1k[r]);
         N[j*m + k] = N[k*m + j] = s - corr;
      }
      for ( let p = 0; p < idx.length; ++p )
         scratch[idx[p]] = 0;
   }
   // eliminate the polynomial: N' = N - Ncq Nqq^-1 Nqc, b' = bc - Ncq Nqq^-1 bq
   const Np = new Float64Array( m*m );
   const bp = new Float64Array( m );
   const V = [];                                 // Nqq^-1 Nqc_j
   for ( let j = 0; j < m; ++j )
      V.push( (sys.Lqq !== null) ? MLRCholeskySolve( sys.Lqq, P, Ncq.subarray( j*P, (j + 1)*P ) ) : new Float64Array( P ) );
   for ( let j = 0; j < m; ++j )
   {
      let s = bc[j];
      for ( let a = 0; a < P; ++a )
         s -= Ncq[j*P + a]*sys.uq[a];
      bp[j] = s;
      for ( let k = 0; k <= j; ++k )
      {
         let c = N[j*m + k];
         for ( let a = 0; a < P; ++a )
            c -= Ncq[j*P + a]*V[k][a];
         Np[j*m + k] = Np[k*m + j] = c;
      }
   }
   const Nr = Float64Array.from( Np );
   let trace = 0;
   for ( let j = 0; j < m; ++j )
      trace += Np[j*m + j];
   if ( m > 0 && trace > 0 )
      MLRAddRidge( Nr, m, ridge );
   let nn = null;
   if ( MLROption( options, "unconstrained", false ) && m > 0 && trace > 0 )
   {
      // signed least squares (M7: the template amplitudes of the null turns)
      const Lr = MLRCholesky( Float64Array.from( Nr ), m );
      nn = { x: (Lr !== null) ? MLRCholeskySolve( Lr, m, bp ) : new Float64Array( m ) };
   }
   else
      nn = (m > 0 && trace > 0) ? MLRSolveNNLSNormal( Nr, bp, m ) : { x: new Float64Array( m ) };
   const x = nn.x;
   let xb = 0;
   let xNx = 0;
   let active = 0;
   for ( let j = 0; j < m; ++j )
   {
      if ( x[j] > 0 )
         ++active;
      xb += x[j]*bp[j];
      let s = 0;
      for ( let k = 0; k < m; ++k )
         s += Np[j*m + k]*x[k];
      xNx += x[j]*s;
   }
   const rss = Math.max( 0, sys.S0p - 2*xb + xNx );
   // polynomial coefficients: Nqq^-1 (bq - Nqc x)
   const rhs = Float64Array.from( sys.bq );
   for ( let j = 0; j < m; ++j )
      for ( let a = 0; a < P; ++a )
         rhs[a] -= Ncq[j*P + a]*x[j];
   const c = (sys.Lqq !== null) ? MLRCholeskySolve( sys.Lqq, P, rhs ) : new Float64Array( P );
   const s0 = sys.S0p;
   const score = (s0 > 0) ? (s0 - rss)/s0 - ((sys.nEff > 0) ? active/sys.nEff : 0) : 0;
   const dof = Math.max( 1, sys.sumW - active - P );
   const sigma2 = rss/dof;
   const sigma = new Float64Array( m ).fill( Infinity );
   let sumSigma = Infinity;
   if ( wantCov && m > 0 && trace > 0 )
   {
      // An NNLS solution is the least-squares solution on its active set
      // (x > 0), so the active classes take the covariance of that subset
      // (choice made in M6; the full inverse would charge them with the
      // uncertainty of classes held at zero). The others get the diagonal
      // of the full inverse, and sumSigma is that of the active sum.
      const L = MLRCholesky( Nr, m );
      if ( L !== null )
      {
         const inv = MLRCholeskyInverse( L, m );
         for ( let j = 0; j < m; ++j )
            sigma[j] = Math.sqrt( Math.max( 0, sigma2*inv[j*m + j] ) );
      }
      const index = [];
      for ( let j = 0; j < m; ++j )
         if ( x[j] > 0 )
            index.push( j );
      const k = index.length;
      if ( k > 0 )
      {
         const sub = new Float64Array( k*k );
         for ( let p = 0; p < k; ++p )
            for ( let q = 0; q < k; ++q )
               sub[p*k + q] = Nr[index[p]*m + index[q]];
         const Ls = MLRCholesky( sub, k );
         if ( Ls !== null )
         {
            const inv = MLRCholeskyInverse( Ls, k );
            let total = 0;
            for ( let p = 0; p < k; ++p )
            {
               sigma[index[p]] = Math.sqrt( Math.max( 0, sigma2*inv[p*k + p] ) );
               for ( let q = 0; q < k; ++q )
                  total += inv[p*k + q];
            }
            sumSigma = Math.sqrt( Math.max( 0, sigma2*total ) );
         }
      }
      else
         sumSigma = 0;
   }
   return { x, c, rss, s0, score, sigma, sumSigma, sigma2, active, support };
}

/*
 * Residual of a solution on every grid pixel: y - Sum x_j b_j - poly, with
 * the radial function of the residual projected out (under sys.w).
 */
function MLRLatticeResidual( sys, basis, solution )
{
   const n = sys.n;
   const z = Float64Array.from( sys.y );
   for ( let j = 0; j < basis.length; ++j )
   {
      const a = solution.x[j];
      if ( a === 0 )
         continue;
      const idx = basis[j].index;
      const val = basis[j].value;
      for ( let p = 0; p < idx.length; ++p )
         z[idx[p]] -= a*val[p];
   }
   // M11h (D146): the planes under the reflections, on every block of their
   // patches
   if ( solution.sky !== undefined )
   {
      const W = sys.level.grid.width;
      const patches = solution.sky.patches;
      const delta = solution.sky.delta;
      for ( let k = 0; k < patches.length; ++k )
      {
         const p = patches[k];
         const d0 = delta[3*k];
         const du = delta[3*k + 1]/p.rp;
         const dv = delta[3*k + 2]/p.rp;
         for ( let j = p.j0; j <= p.j1; ++j )
         {
            const span = MLRLatticeSkySpan( p, j, W );
            const base = d0 + dv*(j - p.cy);
            for ( let i = span.i0; i <= span.i1; ++i )
               z[j*W + i] -= base + du*(i - p.cx);
         }
      }
   }
   const poly = sys.level.poly;
   for ( let k = 0; k < MLR_FIT_POLY_TERMS; ++k )
   {
      const c = solution.c[k];
      const col = poly[k];
      for ( let q = 0; q < n; ++q )
         z[q] -= c*col[q];
   }
   return MLRLatticeProject( sys, z );
}

/*
 * M11h (design 7.29, D146): MLRLatticeSolveSystem() with a level and two
 * slopes (1, u, v: the block's offsets from the disc's centre over the
 * patch radius) under each disc, free in sign, beside the rings and the
 * polynomial. A patch with fewer than sky.minBlocks blocks of weight above
 * zero (in a ring) has no term. The terms are accumulated patch by patch:
 * each patch's own sums in one pass over its blocks, the products of two
 * overlapping patches and of a class with a patch from the blocks they
 * share (a membership list per block); the ring corrections and the
 * polynomial are those of the classes. The sky terms are then eliminated
 * (a dense Cholesky of their block, its diagonal raised by
 * MLR_DISC_SKY_STABILISER of its mean, as R32's) before the non-negative
 * solve of the classes with the same ridge. The score's denominator is the
 * sum of squares left after every sky term; the degrees of freedom count
 * the sky terms. Returns the solution of MLRLatticeSolveSystem() plus sky
 * { patches (those with a term), delta (3 per patch, in that order) }, or
 * null when no patch has a term.
 */
function MLRLatticeSolveSky( sys, basis, options, sky )
{
   const P = MLR_FIT_POLY_TERMS;
   const R = sys.R;
   const n = sys.n;
   const w = sys.w;
   const ring = sys.level.radial.ring;
   const t = sys.level.radial.t;
   const yt = sys.yt;
   const qt = sys.qt;
   const level = sys.level;
   const W = level.grid.width;
   // the patches with a term, their ring ranges and block counts
   const active = [];
   let entries = 0;
   for ( const p of sky.patches )
   {
      let count = 0;
      let lo = R;
      let hi = -1;
      for ( let j = p.j0; j <= p.j1; ++j )
      {
         const span = MLRLatticeSkySpan( p, j, W );
         for ( let i = span.i0, q = j*W + span.i0; i <= span.i1; ++i, ++q )
         {
            const r = ring[q];
            if ( !(w[q] > 0) || r < 0 )
               continue;
            ++count;
            if ( r < lo )
               lo = r;
            if ( r > hi )
               hi = r;
         }
      }
      if ( count >= sky.minBlocks )
      {
         active.push( { patch: p, lo, hi } );
         entries += count;
      }
   }
   if ( active.length === 0 )
      return null;
   MLRHeartbeat();
   ++s_MLRDiscSkyCounters.solves;
   const ridge = MLROption( options, "ridge", MLR_FIT_RIDGE );
   const wantCov = MLROption( options, "covariance", true );
   const nA = active.length;
   const nL = 3*nA;
   const m = basis.length;
   const M = nL + m;
   // every column's ring sums (A0, A1 over lo ... hi), its products with
   // the data and the polynomial; sky terms first, then the classes
   const A0 = new Array( M );
   const A1 = new Array( M );
   const off = new Int32Array( M );               // the ring of A0[a][0]
   const lo = new Int32Array( M );                // the rings a column touches
   const hi = new Int32Array( M );
   const bAll = new Float64Array( M );
   const Ncq = new Float64Array( M*P );
   const raw = new Float64Array( M*M );           // the raw weighted products
   // the membership of the blocks in the patches (a list per block)
   if ( level.skyHead === undefined )
      level.skyHead = new Int32Array( n ).fill( -1 );
   if ( level.skyChain === undefined || level.skyChain.patch.length < entries )
   {
      const size = Math.max( entries, n );
      level.skyChain = { patch: new Int32Array( size ), next: new Int32Array( size ), block: new Int32Array( size ) };
   }
   const head = level.skyHead;
   const chainPatch = level.skyChain.patch;
   const chainNext = level.skyChain.next;
   const chainBlock = level.skyChain.block;
   let used = 0;
   for ( let k = 0; k < nA; ++k )
   {
      const p = active[k].patch;
      const l0 = active[k].lo;
      const len = active[k].hi - l0 + 1;
      const a00 = new Float64Array( len );
      const a0u = new Float64Array( len );
      const a0v = new Float64Array( len );
      const a10 = new Float64Array( len );
      const a1u = new Float64Array( len );
      const a1v = new Float64Array( len );
      const c0 = 3*k;
      let b0 = 0;
      let bu = 0;
      let bv = 0;
      let s00 = 0;
      let s0u = 0;
      let s0v = 0;
      let suu = 0;
      let suv = 0;
      let svv = 0;
      for ( let j = p.j0; j <= p.j1; ++j )
      {
         const span = MLRLatticeSkySpan( p, j, W );
         const v = (j - p.cy)/p.rp;
         for ( let i = span.i0, q = j*W + span.i0; i <= span.i1; ++i, ++q )
         {
            const wq = w[q];
            if ( !(wq > 0) || ring[q] < 0 )
               continue;
            const u = (i - p.cx)/p.rp;
            const wu = wq*u;
            const wv = wq*v;
            const r = ring[q] - l0;
            const tq = t[q];
            a00[r] += wq;
            a0u[r] += wu;
            a0v[r] += wv;
            a10[r] += wq*tq;
            a1u[r] += wu*tq;
            a1v[r] += wv*tq;
            const y = yt[q];
            b0 += wq*y;
            bu += wu*y;
            bv += wv*y;
            for ( let a = 0; a < P; ++a )
            {
               const g = qt[a][q];
               Ncq[c0*P + a] += wq*g;
               Ncq[(c0 + 1)*P + a] += wu*g;
               Ncq[(c0 + 2)*P + a] += wv*g;
            }
            s00 += wq;
            s0u += wu;
            s0v += wv;
            suu += wu*u;
            suv += wu*v;
            svv += wv*v;
            // the patches before this one that hold the block
            for ( let e = head[q]; e >= 0; e = chainNext[e] )
            {
               const k2 = chainPatch[e];
               const p2 = active[k2].patch;
               const u2 = (i - p2.cx)/p2.rp;
               const v2 = (j - p2.cy)/p2.rp;
               const d0 = 3*k2;
               raw[c0*M + d0] += wq;
               raw[c0*M + d0 + 1] += wq*u2;
               raw[c0*M + d0 + 2] += wq*v2;
               raw[(c0 + 1)*M + d0] += wu;
               raw[(c0 + 1)*M + d0 + 1] += wu*u2;
               raw[(c0 + 1)*M + d0 + 2] += wu*v2;
               raw[(c0 + 2)*M + d0] += wv;
               raw[(c0 + 2)*M + d0 + 1] += wv*u2;
               raw[(c0 + 2)*M + d0 + 2] += wv*v2;
            }
            chainPatch[used] = k;
            chainBlock[used] = q;
            chainNext[used] = head[q];
            head[q] = used;
            ++used;
         }
      }
      A0[c0] = a00;
      A0[c0 + 1] = a0u;
      A0[c0 + 2] = a0v;
      A1[c0] = a10;
      A1[c0 + 1] = a1u;
      A1[c0 + 2] = a1v;
      for ( let e = 0; e < 3; ++e )
      {
         off[c0 + e] = l0;
         lo[c0 + e] = l0;
         hi[c0 + e] = active[k].hi;
      }
      bAll[c0] = b0;
      bAll[c0 + 1] = bu;
      bAll[c0 + 2] = bv;
      raw[c0*M + c0] = s00;
      raw[(c0 + 1)*M + c0] = s0u;
      raw[(c0 + 2)*M + c0] = s0v;
      raw[(c0 + 1)*M + c0 + 1] = suu;
      raw[(c0 + 2)*M + c0 + 1] = suv;
      raw[(c0 + 2)*M + c0 + 2] = svv;
   }
   // the classes: their sums as MLRLatticeSolveSystem() makes them (full
   // ring arrays), and their products with the sky terms
   const support = new Int32Array( m );
   for ( let j = 0; j < m; ++j )
   {
      const col = nL + j;
      const idx = basis[j].index;
      const val = basis[j].value;
      const a0 = new Float64Array( R );
      const a1 = new Float64Array( R );
      let b = 0;
      let count = 0;
      let rlo = R;
      let rhi = -1;
      for ( let p = 0; p < idx.length; ++p )
      {
         const q = idx[p];
         const wq = w[q];
         if ( !(wq > 0) || ring[q] < 0 )
            continue;
         const wb = wq*val[p];
         const rq = ring[q];
         a0[rq] += wb;
         a1[rq] += wb*t[q];
         if ( rq < rlo )
            rlo = rq;
         if ( rq > rhi )
            rhi = rq;
         b += wb*yt[q];
         for ( let a = 0; a < P; ++a )
            Ncq[col*P + a] += wb*qt[a][q];
         ++count;
         if ( head[q] >= 0 )
         {
            const i = q % W;
            const jr = (q - i)/W;
            for ( let e = head[q]; e >= 0; e = chainNext[e] )
            {
               const k = chainPatch[e];
               const pk = active[k].patch;
               const d0 = 3*k;
               raw[col*M + d0] += wb;
               raw[col*M + d0 + 1] += wb*(i - pk.cx)/pk.rp;
               raw[col*M + d0 + 2] += wb*(jr - pk.cy)/pk.rp;
            }
         }
      }
      A0[col] = a0;
      A1[col] = a1;
      off[col] = 0;
      lo[col] = rlo;
      hi[col] = rhi;
      bAll[col] = b;
      support[j] = count;
   }
   for ( let e = 0; e < used; ++e )
      head[chainBlock[e]] = -1;
   // the class-class raw products (sparse overlaps)
   const scratch = level.scratch;
   for ( let j = 0; j < m; ++j )
   {
      MLRHeartbeat();
      const idx = basis[j].index;
      const val = basis[j].value;
      for ( let p = 0; p < idx.length; ++p )
      {
         const q = idx[p];
         if ( w[q] > 0 && ring[q] >= 0 )
            scratch[q] = w[q]*val[p];
      }
      for ( let k = 0; k <= j; ++k )
      {
         let s = 0;
         const ik = basis[k].index;
         const vk = basis[k].value;
         for ( let p = 0; p < ik.length; ++p )
            s += scratch[ik[p]]*vk[p];
         raw[(nL + j)*M + nL + k] = s;
      }
      for ( let p = 0; p < idx.length; ++p )
         scratch[idx[p]] = 0;
   }
   // the rings projected out: N = raw - Sum_r a_j' Ginv_r a_k over the rings
   // both columns touch (the lower triangle, then mirrored)
   const N = new Float64Array( M*M );
   for ( let a = 0; a < M; ++a )
   {
      const a0a = A0[a];
      const a1a = A1[a];
      const la = off[a];
      for ( let b = 0; b <= a; ++b )
      {
         const a0b = A0[b];
         const a1b = A1[b];
         const lb = off[b];
         const r0 = Math.max( lo[a], lo[b] );
         const r1 = Math.min( hi[a], hi[b] );
         let corr = 0;
         for ( let r = r0; r <= r1; ++r )
         {
            const xa = a0a[r - la];
            const ya = a1a[r - la];
            if ( xa !== 0 || ya !== 0 )
            {
               const xb = a0b[r - lb];
               const yb = a1b[r - lb];
               corr += xa*(sys.i00[r]*xb + sys.i01[r]*yb) + ya*(sys.i01[r]*xb + sys.i11[r]*yb);
            }
         }
         N[a*M + b] = N[b*M + a] = raw[a*M + b] - corr;
      }
   }
   // the polynomial eliminated: Np = N - Ncq Nqq^-1 Nqc, bp = b - Ncq Nqq^-1 bq
   const Np = new Float64Array( M*M );
   const bp = new Float64Array( M );
   const V = [];
   for ( let a = 0; a < M; ++a )
      V.push( (sys.Lqq !== null) ? MLRCholeskySolve( sys.Lqq, P, Ncq.subarray( a*P, (a + 1)*P ) ) : new Float64Array( P ) );
   for ( let a = 0; a < M; ++a )
   {
      let s = bAll[a];
      for ( let e = 0; e < P; ++e )
         s -= Ncq[a*P + e]*sys.uq[e];
      bp[a] = s;
      for ( let b = 0; b <= a; ++b )
      {
         let c = N[a*M + b];
         for ( let e = 0; e < P; ++e )
            c -= Ncq[a*P + e]*V[b][e];
         Np[a*M + b] = Np[b*M + a] = c;
      }
   }
   // the sky terms eliminated: G = Lc Lc'
   const G = new Float64Array( nL*nL );
   let traceL = 0;
   for ( let a = 0; a < nL; ++a )
   {
      for ( let b = 0; b < nL; ++b )
         G[a*nL + b] = Np[a*M + b];
      traceL += G[a*nL + a];
   }
   const lambda = Math.max( MLR_DISC_SKY_STABILISER*traceL/nL, 1e-300 );
   for ( let a = 0; a < nL; ++a )
      G[a*nL + a] += lambda;
   let Lc = MLRCholesky( G, nL );
   if ( Lc === null )
   {
      for ( let a = 0; a < nL; ++a )
         G[a*nL + a] += MLR_FIT_RIDGE*traceL/nL;
      Lc = MLRCholesky( G, nL );
   }
   if ( Lc === null )
      return null;
   const Forward = ( rhs ) =>
   {
      const z = new Float64Array( nL );
      for ( let a = 0; a < nL; ++a )
      {
         let s = rhs[a];
         const row = a*nL;
         for ( let b = 0; b < a; ++b )
            s -= Lc[row + b]*z[b];
         z[a] = s/Lc[row + a];
      }
      return z;
   };
   const zb = Forward( bp.subarray( 0, nL ) );
   const Z = [];
   const column = new Float64Array( nL );
   for ( let j = 0; j < m; ++j )
   {
      for ( let a = 0; a < nL; ++a )
         column[a] = Np[a*M + nL + j];
      Z.push( Forward( column ) );
   }
   let S0L = sys.S0p;
   for ( let a = 0; a < nL; ++a )
      S0L -= zb[a]*zb[a];
   S0L = Math.max( S0L, 0 );
   const Nt = new Float64Array( m*m );
   const bt = new Float64Array( m );
   for ( let j = 0; j < m; ++j )
   {
      let b = bp[nL + j];
      for ( let a = 0; a < nL; ++a )
         b -= Z[j][a]*zb[a];
      bt[j] = b;
      for ( let k = 0; k <= j; ++k )
      {
         let c = Np[(nL + j)*M + nL + k];
         for ( let a = 0; a < nL; ++a )
            c -= Z[j][a]*Z[k][a];
         Nt[j*m + k] = Nt[k*m + j] = c;
      }
   }
   // the classes, as MLRLatticeSolveSystem() solves them
   const Nr = Float64Array.from( Nt );
   let trace = 0;
   for ( let j = 0; j < m; ++j )
      trace += Nt[j*m + j];
   if ( m > 0 && trace > 0 )
      MLRAddRidge( Nr, m, ridge );
   let nn = null;
   if ( MLROption( options, "unconstrained", false ) && m > 0 && trace > 0 )
   {
      const Lr = MLRCholesky( Float64Array.from( Nr ), m );
      nn = { x: (Lr !== null) ? MLRCholeskySolve( Lr, m, bt ) : new Float64Array( m ) };
   }
   else
      nn = (m > 0 && trace > 0) ? MLRSolveNNLSNormal( Nr, bt, m ) : { x: new Float64Array( m ) };
   const x = nn.x;
   let xb = 0;
   let xNx = 0;
   let activeCount = 0;
   for ( let j = 0; j < m; ++j )
   {
      if ( x[j] > 0 )
         ++activeCount;
      xb += x[j]*bt[j];
      let s = 0;
      for ( let k = 0; k < m; ++k )
         s += Nt[j*m + k]*x[k];
      xNx += x[j]*s;
   }
   const rss = Math.max( 0, S0L - 2*xb + xNx );
   // the sky terms: Lc'^-1 (zb - Z x)
   const delta = new Float64Array( nL );
   const z = Float64Array.from( zb );
   for ( let k = 0; k < m; ++k )
      if ( x[k] !== 0 )
         for ( let a = 0; a < nL; ++a )
            z[a] -= Z[k][a]*x[k];
   for ( let a = nL - 1; a >= 0; --a )
   {
      let s = z[a];
      for ( let b = a + 1; b < nL; ++b )
         s -= Lc[b*nL + a]*delta[b];
      delta[a] = s/Lc[a*nL + a];
   }
   // the polynomial: Nqq^-1 (bq - Nqc x - Nqs delta)
   const rhs = Float64Array.from( sys.bq );
   for ( let e = 0; e < P; ++e )
   {
      for ( let j = 0; j < m; ++j )
         rhs[e] -= Ncq[(nL + j)*P + e]*x[j];
      for ( let a = 0; a < nL; ++a )
         rhs[e] -= Ncq[a*P + e]*delta[a];
   }
   const c = (sys.Lqq !== null) ? MLRCholeskySolve( sys.Lqq, P, rhs ) : new Float64Array( P );
   const s0 = S0L;
   const score = (s0 > 0) ? (s0 - rss)/s0 - ((sys.nEff > 0) ? activeCount/sys.nEff : 0) : 0;
   const dof = Math.max( 1, sys.sumW - activeCount - P - nL );
   const sigma2 = rss/dof;
   const cov = (wantCov && m > 0 && trace > 0) ? MLRLatticeActiveSigma( Nr, x, m, sigma2 ) :
                                                 { sigma: new Float64Array( m ).fill( Infinity ), sumSigma: Infinity };
   return { x, c, rss, s0, score, sigma: cov.sigma, sumSigma: cov.sumSigma, sigma2, active: activeCount, support,
            sky: { patches: active.map( e => e.patch ), delta } };
}

/*
 * The class sigmas of MLRLatticeSolveSystem() (M6's choice: the active
 * classes from the covariance of their subset, the others from the full
 * inverse; sumSigma of the active sum), for the sky solve.
 */
function MLRLatticeActiveSigma( Nr, x, m, sigma2 )
{
   const sigma = new Float64Array( m ).fill( Infinity );
   let sumSigma = Infinity;
   const L = MLRCholesky( Nr, m );
   if ( L !== null )
   {
      const inv = MLRCholeskyInverse( L, m );
      for ( let j = 0; j < m; ++j )
         sigma[j] = Math.sqrt( Math.max( 0, sigma2*inv[j*m + j] ) );
   }
   const index = [];
   for ( let j = 0; j < m; ++j )
      if ( x[j] > 0 )
         index.push( j );
   const k = index.length;
   if ( k > 0 )
   {
      const sub = new Float64Array( k*k );
      for ( let p = 0; p < k; ++p )
         for ( let q = 0; q < k; ++q )
            sub[p*k + q] = Nr[index[p]*m + index[q]];
      const Ls = MLRCholesky( sub, k );
      if ( Ls !== null )
      {
         const inv = MLRCholeskyInverse( Ls, k );
         let total = 0;
         for ( let p = 0; p < k; ++p )
         {
            sigma[index[p]] = Math.sqrt( Math.max( 0, sigma2*inv[p*k + p] ) );
            for ( let q = 0; q < k; ++q )
               total += inv[p*k + q];
         }
         sumSigma = Math.sqrt( Math.max( 0, sigma2*total ) );
      }
   }
   else
      sumSigma = 0;
   return { sigma, sumSigma };
}

/*
 * Robust (Tukey biweight, c = 4.685, scale 1.4826 MAD) solve of a basis on
 * data y with base weights (times the ring weights of
 * MLRLatticeRingWeights()), passes reweighting passes (5).
 * Returns { sys, solution, weights, scale }.
 */
function MLRLatticeRobustSolve( level, y, base, basis, passes )
{
   const n = level.grid.n;
   const w0 = MLRLatticeRingWeights( level, y, base );
   let w = w0;
   let sys = MLRLatticeSystem( level, y, w );
   let solution = MLRLatticeSolveSystem( sys, basis );
   let scale = NaN;
   const count = (passes !== undefined) ? passes : MLR_FIT_IRLS_PASSES;
   for ( let pass = 0; pass < count; ++pass )
   {
      const r = MLRLatticeResidual( sys, basis, solution );
      const used = [];
      for ( let q = 0; q < n; ++q )
         if ( w0[q] > 0 && level.radial.ring[q] >= 0 )
            used.push( r[q] );
      if ( used.length < 10 )
         break;
      scale = MLRMADSigma( used );
      if ( !(scale > 0) )
         break;
      const cs = MLR_BIWEIGHT_C*scale;
      const nw = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         if ( !(w0[q] > 0) )
            continue;
         const u = r[q]/cs;
         const b = 1 - u*u;
         nw[q] = (b > 0) ? w0[q]*b*b : 0;
      }
      w = nw;
      sys = MLRLatticeSystem( level, y, w );
      solution = MLRLatticeSolveSystem( sys, basis );
   }
   return { sys, solution, weights: w, scale };
}

// ----------------------------------------------------------------------------
// Lattice parameters, geometry and basis
// ----------------------------------------------------------------------------

/*
 * The renderer geometry and star (tilt from the pattern centre) of a lattice
 * state { K, s, discRadius, epsilon, vanes, gradient, band, bandShape,
 * passbandSamples, phi, maxOrder, cx, cy } for the source (sx, sy).
 */
function MLRLatticeStateGeometry( state, sx, sy )
{
   const geometry = MLRLatticeGeometry( state );
   // a state may carry its own source position (M7: fitSource), which then
   // defines the tilt instead of the problem's star
   const x = (state.sx === state.sx && state.sx !== undefined) ? state.sx : sx;
   const y = (state.sy === state.sy && state.sy !== undefined) ? state.sy : sy;
   const star = MLRStarForPatternCentre( x, y, state.cx, state.cy, state.K );
   return { geometry, star };
}

/*
 * The edge width (px) a state is rendered with: its own (M9b, the fitted
 * edge profile) when set, else the problem's option.
 */
function MLRLatticeStateEdgeWidth( state, problem )
{
   return (state.edgeWidth >= 0) ? state.edgeWidth : problem.edgeWidth;
}

// D412 (design 8): the bytes of drawn basis images a fit keeps
#define MLR_FIT_RENDERS_BYTES    134217728

/*
 * D412: the basis images a fit drew last. A fit asks for the same ones again
 * (a search that starts where another ended, a golden section run a second
 * time, a trial that is taken back); they are then not drawn again. map: key ->
 * { classes, images, bytes }, the one used last at its end; hits: how often one
 * was there; limit: the bytes kept.
 */
function MLRNewLatticeRenders( limit )
{
   return { map: new Map(), bytes: 0, hits: 0, limit: (limit > 0) ? limit : MLR_FIT_RENDERS_BYTES };
}

/*
 * v (numbers, texts, arrays and plain objects) as text into parts, exactly: two
 * values that differ in any bit that counts (also -0 and 0) give two texts.
 * Returns false when v holds a function, which text cannot tell apart.
 */
function MLRLatticeRenderKey( v, parts )
{
   if ( typeof v === "number" )
      parts.push( (v === 0 && 1/v < 0) ? "-0" : String( v ) );
   else if ( typeof v === "string" )
      parts.push( JSON.stringify( v ) );
   else if ( typeof v === "function" )
      return false;
   else if ( v === null || typeof v !== "object" )
      parts.push( String( v ) );
   else if ( Array.isArray( v ) || ArrayBuffer.isView( v ) )
   {
      parts.push( "[" );
      for ( let k = 0; k < v.length; ++k )
         if ( !MLRLatticeRenderKey( v[k], parts ) )
            return false;
      parts.push( "]" );
   }
   else
   {
      parts.push( "{" );
      for ( const k of Object.keys( v ) )
      {
         parts.push( k );
         if ( !MLRLatticeRenderKey( v[k], parts ) )
            return false;
      }
      parts.push( "}" );
   }
   return true;
}

/*
 * MLRRenderLatticeBasisSparse() on a level with the level's work arrays, or the
 * same images from the fit's last ones (level.renders, null: always drawn).
 * options: edgeWidth, reflections, classes. The caller may put other images
 * into the array returned; what an image holds (index, value) is never written.
 */
function MLRLatticeRender( level, star, geometry, options )
{
   const tile = level.grid.tile;
   const renders = level.renders;
   const parts = [];
   const key = (renders !== null && renders !== undefined &&
                MLRLatticeRenderKey( [ tile, star, geometry, options ], parts )) ? parts.join( " " ) : null;
   if ( key !== null )
   {
      const kept = renders.map.get( key );
      if ( kept !== undefined )
      {
         ++renders.hits;
         renders.map.delete( key );
         renders.map.set( key, kept );
         return { classes: kept.classes, images: kept.images.slice() };
      }
   }
   const b = MLRRenderLatticeBasisSparse( tile, star, geometry,
                                          Object.assign( { scratch: level.renderScratch, mark: level.mark, list: level.list }, options ) );
   if ( key !== null )
   {
      let bytes = 2*key.length;
      for ( const image of b.images )
         bytes += image.index.byteLength + image.value.byteLength;
      if ( bytes <= renders.limit )
      {
         renders.map.set( key, { classes: b.classes, images: b.images.slice(), bytes } );
         renders.bytes += bytes;
         for ( const [ oldest, kept ] of renders.map )
         {
            if ( renders.bytes <= renders.limit )
               break;
            renders.map.delete( oldest );
            renders.bytes -= kept.bytes;
         }
      }
   }
   return b;
}

/*
 * Sparse basis of a lattice state on a level (grid). The state's maxOrder is
 * used when set, else the automatic one.
 */
function MLRLatticeBasis( level, state, problem )
{
   const gs = MLRLatticeStateGeometry( state, problem.star.x, problem.star.y );
   if ( !(state.maxOrder > 0) )
      gs.geometry.maxOrder = MLRAutoMaxOrder( gs.geometry, gs.star, problem.fullWidth, problem.fullHeight,
                                              (state.maxOrderCap > 0) ? state.maxOrderCap : MLR_MAX_ORDER_CAP );
   // M9b: a state may carry its own edge width (the copies trial, design
   // 7.17) and copies; without them the basis is the one of revision 8
   const edgeWidth = (state.edgeWidth >= 0) ? state.edgeWidth : problem.edgeWidth;
   const b = (state.copies !== undefined && state.copies !== null && state.copies.length > 0) ?
             MLRLatticeCopiesBasis( level, state, problem, gs, null, edgeWidth ) :
             MLRLatticeRender( level, gs.star, gs.geometry,
                               { edgeWidth: MLRLatticeStateEdgeWidth( state, problem ),
                                 reflections: (state.reflections !== undefined) ? state.reflections : null } );
   // A class whose discs show less than MLR_FIT_MIN_CLASS_AREA of one disc
   // inside the frame (a sliver at the edge) cannot be measured; its image
   // is emptied, so its amplitude is 0 (choice made in M6: such a sliver
   // otherwise takes any value that suits the frame edge).
   const F = level.grid.factor;
   const r = state.discRadius/F;
   const minArea = MLR_FIT_MIN_CLASS_AREA*Math.PI*r*r*(1 - (state.epsilon || 0)*(state.epsilon || 0));
   const dropped = [];
   // M11g (design 7.28, D134): with left-out areas, on the fit grid only, the
   // same area is counted over the blocks outside them; a class under it is
   // hidden (not measured: amplitude 0)
   const hide = (problem.exclusionMask !== undefined && problem.exclusionMask !== null &&
                 F === problem.exclusionFactor && problem.exclusionClassRule !== false) ? problem.exclusionMask : null;
   const hidden = [];
   if ( hide !== null )
      ++s_MLRExclusionCounters.classRule;
   for ( let c = 0; c < b.images.length; ++c )
   {
      let area = 0;
      const v = b.images[c].value;
      for ( let p = 0; p < v.length; ++p )
         area += v[p];
      if ( area < minArea )
      {
         if ( v.length > 0 )
            dropped.push( b.classes[c].id );
         b.images[c] = { index: new Int32Array( 0 ), value: new Float32Array( 0 ) };
      }
      else if ( hide !== null )
      {
         let outside = 0;
         const index = b.images[c].index;
         for ( let p = 0; p < v.length; ++p )
            if ( !hide[index[p]] )
               outside += v[p];
         if ( outside < minArea )
         {
            hidden.push( b.classes[c].id );
            b.images[c] = { index: new Int32Array( 0 ), value: new Float32Array( 0 ) };
         }
      }
   }
   const out = { images: b.images, classes: b.classes, geometry: gs.geometry, star: gs.star, dropped };
   if ( hide !== null )
      out.hidden = hidden;
   // M11h (design 7.29, D146): the sky under each reflection, only when the
   // fit asks for it (without it, nothing of it is built)
   if ( problem.discSky === true )
      MLRLatticeAttachSky( level, out, problem );
   // M11s (D246): a basis built counts its entries (the classes dropped or
   // hidden above count none)
   if ( level.work !== undefined && level.work !== null )
   {
      let entries = 0;
      for ( let c = 0; c < out.images.length; ++c )
         entries += out.images[c].index.length;
      MLRFitWorkAdd( level.work, "basis", entries );
   }
   return out;
}

// ----------------------------------------------------------------------------
// The sky under each reflection (M11h, design 7.29, D146)
// ----------------------------------------------------------------------------

/*
 * The patches of a basis { images, classes, geometry, star } on a level, in
 * block coordinates: for every disc of every class with pixels on the grid,
 * its reach (the largest distance from the disc's centre to a pixel of its
 * class's template that is nearer to it than to the class's other discs,
 * at least MLR_DISC_SKY_MIN_REACH blocks) times patchFactor is the patch
 * radius rp; the patch is every block within rp of the centre, inside the
 * frame. A disc with no template pixel has no patch. The centres are those
 * of the source's pattern centre (a state with copies: the first copy's).
 * Returns [ { cx, cy, rp, j0, j1, reach, cls, m, n } ].
 */
function MLRLatticeSkyPatches( level, basis, patchFactor )
{
   const grid = level.grid;
   const F = grid.factor;
   const W = grid.width;
   const H = grid.height;
   const star = basis.star;
   const geometry = basis.geometry;
   const patches = [];
   for ( let c = 0; c < basis.images.length; ++c )
   {
      const index = basis.images[c].index;
      if ( index.length === 0 )
         continue;
      const discs = [];
      for ( const o of basis.classes[c].orders )
      {
         const p = MLROrderPosition( o[0], o[1], geometry, star.a0 || 0, star.b0 || 0 );
         if ( p !== null )
            discs.push( { m: o[0], n: o[1], x: MLRToReduced( star.x + p.x, F ), y: MLRToReduced( star.y + p.y, F ),
                          r2: 0, count: 0 } );
      }
      if ( discs.length === 0 )
         continue;
      for ( let p = 0; p < index.length; ++p )
      {
         const q = index[p];
         const i = q % W;
         const j = (q - i)/W;
         let best = 0;
         let bd = Infinity;
         for ( let k = 0; k < discs.length; ++k )
         {
            const dx = i - discs[k].x;
            const dy = j - discs[k].y;
            const d = dx*dx + dy*dy;
            if ( d < bd )
            {
               bd = d;
               best = k;
            }
         }
         ++discs[best].count;
         if ( bd > discs[best].r2 )
            discs[best].r2 = bd;
      }
      for ( const d of discs )
      {
         if ( d.count === 0 )
            continue;
         const reach = Math.max( MLR_DISC_SKY_MIN_REACH, Math.sqrt( d.r2 ) );
         const rp = patchFactor*reach;
         const j0 = Math.max( 0, Math.ceil( d.y - rp ) );
         const j1 = Math.min( H - 1, Math.floor( d.y + rp ) );
         if ( j0 <= j1 )
            patches.push( { cx: d.x, cy: d.y, rp, j0, j1, reach, cls: c, m: d.m, n: d.n } );
      }
   }
   return patches;
}

/*
 * The columns i0 ... i1 of row j inside patch p on a grid of width W
 * (i0 > i1: none). The same rule everywhere: (i - cx)^2 + (j - cy)^2 <= rp^2.
 */
function MLRLatticeSkySpan( p, j, W )
{
   const dy = j - p.cy;
   const h = p.rp*p.rp - dy*dy;
   if ( h < 0 )
      return { i0: 1, i1: 0 };
   const di = Math.sqrt( h );
   return { i0: Math.max( 0, Math.ceil( p.cx - di ) ), i1: Math.min( W - 1, Math.floor( p.cx + di ) ) };
}

/*
 * Attaches the patches of a basis to its images (images.discSky = { patches,
 * minBlocks }), where MLRLatticeSolveSystem() and MLRLatticeResidual() find
 * them; more than discSkyMaxPatches patches: none (today's sky, counted).
 */
function MLRLatticeAttachSky( level, basis, problem )
{
   const patches = MLRLatticeSkyPatches( level, basis, (problem.discSkyPatch > 0) ? problem.discSkyPatch : MLR_DISC_SKY_PATCH );
   const cap = (problem.discSkyMaxPatches > 0) ? problem.discSkyMaxPatches : MLR_DISC_SKY_MAX_PATCHES;
   if ( patches.length > cap )
   {
      ++s_MLRDiscSkyCounters.capped;
      return;
   }
   ++s_MLRDiscSkyCounters.patchSets;
   s_MLRDiscSkyCounters.patches += patches.length;
   basis.images.discSky = { patches,
                            minBlocks: (problem.discSkyMinBlocks > 0) ? problem.discSkyMinBlocks : MLR_DISC_SKY_MIN_BLOCKS };
}

/*
 * images with the patches of from (an images array of MLRLatticeBasis()),
 * if it has any: for a solve on columns made from a basis (a template, a
 * copy of the array). Returns images.
 */
function MLRLatticeWithSky( images, from )
{
   if ( from !== null && from !== undefined && from.discSky !== undefined )
      images.discSky = from.discSky;
   return images;
}

// ----------------------------------------------------------------------------
// Data
// ----------------------------------------------------------------------------

/*
 * A grid level: grid, radial structure, polynomial and work arrays.
 */
function MLRLatticeLevel( problem, factor )
{
   const grid = MLRLatticeNewGrid( problem.fullWidth, problem.fullHeight, factor );
   return {
      grid,
      radial: MLRLatticeRadial( grid, problem.star.x, problem.star.y ),
      poly: MLRLatticePoly( grid ),
      scratch: new Float64Array( grid.n ),
      renderScratch: new Float32Array( grid.n ),
      mark: new Int32Array( grid.n ),
      list: new Int32Array( grid.n ),
      // M11s (D246): the fit's work, counted on this level (none outside a fit)
      work: (problem.work !== undefined) ? problem.work : null,
      // D412: the images drawn last, one store for the fit's levels
      renders: (problem.renders !== undefined) ? problem.renders : null
   };
}

/*
 * The base weight of every bF pixel: 0 for partial blocks, the core, the
 * ghost bands and the exclusion mask; 1 elsewhere.
 */
function MLRLatticeRegionWeights( problem, grid, options )
{
   const w = new Float64Array( grid.n );
   const F = grid.factor;
   const sx = problem.star.x;
   const sy = problem.star.y;
   const rCore = MLR_FIT_CORE_EXCLUSION*(problem.star.rCore || 0);
   const exclude = MLROption( options, "exclude", null );
   // M11g (design 7.28, D133): the left-out areas, rasterised on this grid
   // and joined with exclude
   const exclusion = MLROption( options, "exclusion", null );
   const left = MLRExclusionIsEmpty( exclusion ) ? null : MLRExclusionRaster( exclusion, grid );
   const bands = [];
   for ( const e of MLROption( options, "ghostEdges", [] ) )
   {
      const d = Math.hypot( e.cx - sx, e.cy - sy );
      const width = Math.max( (e.edgeWidth > 0) ? e.edgeWidth : 0, F );
      bands.push( [ e.R0 - d - 2*width, e.R0 + d + 2*width ] );
   }
   for ( let j = 0, q = 0; j < grid.height; ++j )
   {
      const Y = MLRTileCentre( 0, j, F ) - sy;
      for ( let i = 0; i < grid.width; ++i, ++q )
      {
         if ( grid.partial[q] || (exclude !== null && exclude[q]) || (left !== null && left[q]) )
            continue;
         const X = MLRTileCentre( 0, i, F ) - sx;
         const r = Math.sqrt( X*X + Y*Y );
         if ( r < rCore )
            continue;
         let inBand = false;
         for ( const b of bands )
            if ( r >= b[0] && r <= b[1] )
               inBand = true;
         if ( !inBand )
            w[q] = 1;
      }
   }
   return w;
}

/*
 * Field-star mask of a block-mean map: 1 where mean - suppressed exceeds its
 * robust level by more than MLR_FIT_STAR_MASK_K robust sigma, grown by one
 * pixel.
 */
function MLRLatticeStarMask( mean, suppressed, weights, width, height )
{
   const n = width*height;
   const d = [];
   for ( let q = 0; q < n; ++q )
      if ( weights[q] > 0 )
         d.push( mean[q] - suppressed[q] );
   const mask = new Uint8Array( n );
   if ( d.length < 10 )
      return mask;
   const med = MLRMedian( d );
   const sigma = MLRMADSigma( d );
   const limit = med + MLR_FIT_STAR_MASK_K*((sigma > 0) ? sigma : 0);
   const hit = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
      if ( mean[q] - suppressed[q] > limit )
         hit[q] = 1;
   for ( let j = 0; j < height; ++j )
      for ( let i = 0; i < width; ++i )
      {
         if ( !hit[j*width + i] )
            continue;
         for ( let jj = Math.max( 0, j - 1 ); jj <= Math.min( height - 1, j + 1 ); ++jj )
            for ( let ii = Math.max( 0, i - 1 ); ii <= Math.min( width - 1, i + 1 ); ++ii )
               mask[jj*width + ii] = 1;
      }
   return mask;
}

/*
 * Per-channel data on the bF grid: { supp, mean, wSupp, wMean, sky } with
 * the sky model subtracted, and the problem's level descriptors.
 */
function MLRLatticeChannelData( maps, problem, region, options )
{
   const f = maps.factor;
   const nc = maps.channels;
   const skyModels = MLROption( options, "skyModels", null );
   const out = [];
   for ( let c = 0; c < nc; ++c )
   {
      const model = (skyModels !== null && skyModels[c] !== undefined && skyModels[c] !== null) ? skyModels[c] :
                    MLRFitSkyModel( maps.suppressed[c], maps.width, maps.height, {
                       factor: f, fullWidth: maps.fullWidth, fullHeight: maps.fullHeight,
                       mask: maps.suppressedMask[c], sigmaMap: maps.sigma[c], meanMap: maps.mean[c] } );
      const sky = MLRRenderSkyModel( model, f );
      const n = maps.width*maps.height;
      const supp = new Float64Array( n );
      const mean = new Float64Array( n );
      const wSupp = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
      {
         supp[q] = maps.suppressed[c][q] - sky[q] - model.suppressedOffset;
         mean[q] = maps.mean[c][q] - sky[q];
         wSupp[q] = maps.suppressedMask[c][q] ? 0 : region[q];
      }
      const stars = MLRLatticeStarMask( maps.mean[c], maps.suppressed[c], wSupp, maps.width, maps.height );
      const wMean = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
         wMean[q] = stars[q] ? 0 : wSupp[q];
      out.push( { supp, mean, wSupp, wMean, skyModel: model } );
   }
   return out;
}

/*
 * Streak sectors (section 7.4, MLRStreakMask()) about the source, from the
 * sum over channels of the sky-subtracted star-suppressed maps, and their
 * removal from every channel's weights (in place). Choice made in M6: the
 * two-fold halo streaks are the strongest angular structure near a bright
 * star, white, so the colour decorrelation does not cancel them, and a
 * dense lattice fits them partly; masking their 5-degree sectors (with the
 * 180-degree partners) out to the outer radius of the streak test keeps
 * them out of the fit.
 * Returns the MLRStreakMask() result, or null when it cannot be evaluated.
 */
function MLRLatticeMaskStreaks( maps, problem, channels )
{
   const f = maps.factor;
   const n = maps.width*maps.height;
   const sum = new Float32Array( n );
   for ( const ch of channels )
      for ( let q = 0; q < n; ++q )
         sum[q] += ch.supp[q];
   const ci = MLRToReduced( problem.star.x, f );
   const cj = MLRToReduced( problem.star.y, f );
   const annulus = MLRStreakAnnulus( problem.star.rCore || 0, null, f );
   const profiles = MLRSectorProfiles( sum, maps.width, maps.height, ci, cj, { rMax: annulus.rOuter*1.05 + 2 } );
   let mask;
   try
   {
      mask = MLRStreakMask( profiles, { rInner: annulus.rInner, rOuter: annulus.rOuter } );
   }
   catch ( x )
   {
      MLRRethrowCancel( x );
      return null;
   }
   if ( !mask.evaluated )
      return mask;
   // only within the annulus the test measured: farther out a streak is
   // faint (the reweighting handles it), and a wedge at all radii would hide
   // whole outer-order discs (evenOrders: the (2,-2) disc)
   const S = mask.masked.length;
   const rOuter2 = annulus.rOuter*annulus.rOuter;
   for ( let j = 0, q = 0; j < maps.height; ++j )
      for ( let i = 0; i < maps.width; ++i, ++q )
         if ( (i - ci)*(i - ci) + (j - cj)*(j - cj) <= rOuter2 && mask.masked[MLRSectorIndex( i - ci, j - cj, S )] )
            for ( const ch of channels )
            {
               ch.wSupp[q] = 0;
               ch.wMean[q] = 0;
            }
   return mask;
}

/*
 * Colour decorrelation of section 7.8 on the coarse level: alpha >= 0 of
 * the robust regression of the demeaned reference channel on the demeaned
 * others (with the polynomial). Returns Float64Array alpha (alpha[ref] = 0).
 */
function MLRLatticeDecorrelation( problem, level, channels, reference )
{
   const nc = channels.length;
   const alpha = new Float64Array( nc );
   const others = [];
   for ( let c = 0; c < nc; ++c )
      if ( c !== reference )
         others.push( c );
   if ( others.length === 0 )
      return alpha;
   const fine = problem.levels.fit.grid;
   const reduced = [];
   let w0 = null;
   for ( let c = 0; c < nc; ++c )
   {
      const r = MLRLatticeReduce( channels[c].supp, channels[c].wSupp, fine, level.grid );
      reduced.push( r );
      if ( w0 === null )
         w0 = Float64Array.from( r.weights );
      else
         for ( let q = 0; q < w0.length; ++q )
            w0[q] = Math.min( w0[q], r.weights[q] );
   }
   w0 = MLRLatticeRingWeights( level, reduced[reference].values, w0 );
   let active = others.slice();
   let w = w0;
   for ( let round = 0; round < 2*others.length + 1; ++round )
   {
      let coefficients = null;
      for ( let pass = 0; pass <= MLR_FIT_IRLS_PASSES; ++pass )
      {
         const sys = MLRLatticeSystem( level, reduced[reference].values, w );
         const cols = active.map( c => MLRLatticeProject( sys, reduced[c].values ) ).concat( sys.qt );
         const fit = MLRSolveWeightedLeastSquares( cols, sys.yt, w, { ridge: 1e-10 } );
         coefficients = fit.x;
         if ( pass === MLR_FIT_IRLS_PASSES )
            break;
         const r = new Float64Array( sys.n );
         const used = [];
         for ( let q = 0; q < sys.n; ++q )
         {
            let v = sys.yt[q];
            for ( let k = 0; k < cols.length; ++k )
               v -= coefficients[k]*cols[k][q];
            r[q] = v;
            if ( w0[q] > 0 )
               used.push( v );
         }
         const scale = (used.length > 10) ? MLRMADSigma( used ) : 0;
         if ( !(scale > 0) )
            break;
         const nw = new Float64Array( sys.n );
         for ( let q = 0; q < sys.n; ++q )
         {
            const u = r[q]/(MLR_BIWEIGHT_C*scale);
            const b = 1 - u*u;
            nw[q] = (w0[q] > 0 && b > 0) ? w0[q]*b*b : 0;
         }
         w = nw;
      }
      let negative = -1;
      for ( let k = 0; k < active.length; ++k )
         if ( coefficients[k] < 0 && (negative < 0 || coefficients[k] < coefficients[negative]) )
            negative = k;
      if ( negative < 0 )
      {
         for ( let k = 0; k < active.length; ++k )
            alpha[active[k]] = coefficients[k];
         break;
      }
      active.splice( negative, 1 );
      w = w0;
      if ( active.length === 0 )
         break;
   }
   return alpha;
}

/*
 * The geometry image of section 7.8 on the bF grid: the reference channel
 * minus alpha_k times the others (both maps), with the smallest of the
 * weights involved. With alpha all zero it is the reference channel.
 */
function MLRLatticeGeometryImage( channels, reference, alpha, n )
{
   const out = { supp: new Float64Array( n ), mean: new Float64Array( n ),
                 wSupp: new Float64Array( n ), wMean: new Float64Array( n ) };
   const ref = channels[reference];
   for ( let q = 0; q < n; ++q )
   {
      let s = ref.supp[q];
      let m = ref.mean[q];
      let ws = ref.wSupp[q];
      let wm = ref.wMean[q];
      for ( let c = 0; c < channels.length; ++c )
         if ( c !== reference && alpha[c] > 0 )
         {
            s -= alpha[c]*channels[c].supp[q];
            m -= alpha[c]*channels[c].mean[q];
            ws = Math.min( ws, channels[c].wSupp[q] );
            wm = Math.min( wm, channels[c].wMean[q] );
         }
      out.supp[q] = s;
      out.mean[q] = m;
      out.wSupp[q] = ws;
      out.wMean[q] = wm;
   }
   return out;
}

// ----------------------------------------------------------------------------
// Scan
// ----------------------------------------------------------------------------

/*
 * Score minus rotated-null score of a state on a scan system.
 */
function MLRLatticeExcess( problem, sys, state )
{
   const basis = MLRLatticeBasis( sys.level, state, problem );
   const sol = MLRLatticeSolveSystem( sys, basis.images, { covariance: false } );
   const rotated = Object.assign( {}, state, { phi: state.phi + MLR_FIT_NULL_ROTATION_DEG*Math.PI/180,
                                               maxOrder: basis.geometry.maxOrder } );
   const nullSol = MLRLatticeSolveSystem( sys, MLRLatticeBasis( sys.level, rotated, problem ).images, { covariance: false } );
   return sol.score - nullSol.score;
}

/*
 * M10e (design 7.21, D53): the start of a marked fit among several (the
 * broadband starts of MLRMarksGeometry()): each scored by MLRLatticeExcess()
 * on the scan system at its own geometry (the seed pupil, nothing refined);
 * the best above zero, else the one marked fallback (the marks' s), else
 * the first. Returns { start, ranking }.
 */
function MLRLatticePickStart( problem, scanImage, starts )
{
   if ( starts.length === 1 )
      return { start: starts[0], ranking: [ { source: "marks", K: starts[0].K, s: starts[0].s, excess: NaN } ] };
   const level = problem.levels.scan;
   const sys = MLRLatticeSystem( level, scanImage.values, MLRLatticeScanWeights( level, scanImage.values, scanImage.weights ) );
   let best = null;
   let bestE = -Infinity;
   const ranking = [];
   for ( const st of starts )
   {
      const trial = Object.assign( MLRLatticeScanState( problem, st.K, st.s ), MLRLatticeInitialState( st ) );
      const e = MLRLatticeExcess( problem, sys, trial );
      ranking.push( { source: "marks", K: st.K, s: st.s, excess: e } );
      if ( e > bestE )
      {
         bestE = e;
         best = st;
      }
   }
   if ( !(bestE > 0) )
      best = starts.find( st => st.fallback === true ) || starts[0];
   return { start: best, ranking };
}

/*
 * The scan state at (K, s): disc radius K/(2N) (or the fixed one), the seed
 * pupil, the band centre only, the seed centre, automatic maxOrder.
 */
function MLRLatticeScanState( problem, K, s )
{
   // the refined-pupil acceptance (M9b, design 7.6) rescans about a refined
   // lattice with its pupil: problem.scanTemplate
   const T = (problem.scanTemplate !== undefined) ? problem.scanTemplate : null;
   if ( T !== null )
      return Object.assign( {
         K, s,
         discRadius: (problem.fix.discRadius > 0) ? problem.fix.discRadius : T.discRatio*problem.SeedDisc( K ),
         gradient: 0,
         passbandSamples: 1,
         phi: problem.phi0,
         maxOrder: 0,
         maxOrderCap: problem.scanMaxOrder
      }, T.fields );
   return {
      K, s,
      discRadius: (problem.fix.discRadius > 0) ? problem.fix.discRadius : problem.SeedDisc( K ),
      epsilon: problem.epsilon0,
      // (D292: vanesDrawn false: not before the vane rule has placed them)
      vanes: problem.vanesDrawn ? problem.vanes0 : null,
      gradient: 0,
      band: problem.band0,
      bandShape: problem.bandShape,
      passbandSamples: 1,
      phi: problem.phi0,
      maxOrder: 0,
      maxOrderCap: problem.scanMaxOrder,
      cx: problem.centre0.x,
      cy: problem.centre0.y,
      sx: problem.source0.x,
      sy: problem.source0.y
   };
}

/*
 * Scans K (and s for broadband) on the scan level of image (geometry image
 * data at the scan grid: { values, weights }). exclude: K values to skip
 * ([ [ Kmin, Kmax ] ]).
 *
 * Every trial lattice is scored alongside its rotated null (the same
 * lattice turned 22.5 degrees, design section 7.6), and the scan ranks the
 * excess score - null. Choice made in M6: a dense lattice of small K has
 * many classes of small discs and explains nebula and halo structure as
 * well turned as not; the excess cancels that, and only a lattice aligned
 * with the data stands out. z is computed on the excess curve.
 *
 * Returns { kValues, sValues, scores, nullScores (K-major), curve (max
 * over s of the excess), bestS, peak: { K, s, score, nullScore, excess },
 * median, scatter, z }.
 */
function MLRLatticeScan( problem, image, exclude )
{
   MLRHeartbeat( "scan" );
   // M11s (D246): the work done here is the scan's too, but in the rescore's
   // scan (MLRLatticeRescore())
   const work = (problem.work !== undefined) ? problem.work : null;
   const inScan = (work !== null) ? work.inScan : false;
   if ( work !== null )
      work.inScan = problem.rescoring !== true;
   const level = problem.levels.scan;
   const sys = MLRLatticeSystem( level, image.values, MLRLatticeScanWeights( level, image.values, image.weights, problem.brightScan ) );
   const kValues = [];
   let fixedIndex = -1;
   if ( problem.fix.K > 0 )
   {
      // A fixed K is still judged against its neighbours (changed in M7):
      // the curve runs over K x (1 +/- MLR_FIT_FIXED_K_WINDOW) about it, and
      // the fixed K is the peak whatever its prominence, so its z says
      // whether a lattice is there at all. In M6 the single trial got
      // z = Infinity, and a lattice forced onto a wrong geometry (the 338 px
      // ghost on the window scene) was accepted as a detection.
      const n = Math.round( Math.log1p( MLR_FIT_FIXED_K_WINDOW )/Math.log1p( problem.kStep ) );
      for ( let a = -n; a <= n; ++a )
         kValues.push( (a === 0) ? problem.fix.K : problem.fix.K*Math.pow( 1 + problem.kStep, a ) );
      fixedIndex = n;
   }
   else
      for ( let K = problem.kRange[0]; K <= problem.kRange[1]*(1 + 1e-12); K *= 1 + problem.kStep )
         kValues.push( K );
   const sValues = [];
   if ( problem.sFixed > 0 )
      sValues.push( problem.sFixed );
   else
      for ( let s = problem.sRange[0]; s <= problem.sRange[1] + 1e-12; s += problem.sStep )
         sValues.push( s );
   const scores = new Float64Array( kValues.length*sValues.length ).fill( NaN );
   const nullScores = new Float64Array( kValues.length*sValues.length ).fill( NaN );
   const curve = new Float64Array( kValues.length ).fill( NaN );
   const bestS = new Float64Array( kValues.length ).fill( NaN );
   const bestScore = new Float64Array( kValues.length ).fill( NaN );
   const bestNull = new Float64Array( kValues.length ).fill( NaN );
   const rotation = MLR_FIT_NULL_ROTATION_DEG*Math.PI/180;
   for ( let a = 0; a < kValues.length; ++a )
   {
      const K = kValues[a];
      let skip = false;
      for ( const e of (exclude || []) )
         if ( K >= e[0] && K <= e[1] )
            skip = true;
      if ( skip )
         continue;
      for ( let b = 0; b < sValues.length; ++b )
      {
         MLRHeartbeat( "scan" );
         const state = MLRLatticeScanState( problem, K, sValues[b] );
         const basis = MLRLatticeBasis( level, state, problem );
         const sol = MLRLatticeSolveSystem( sys, basis.images, { covariance: false } );
         state.phi += rotation;
         state.maxOrder = basis.geometry.maxOrder;
         const nullSol = MLRLatticeSolveSystem( sys, MLRLatticeBasis( level, state, problem ).images, { covariance: false } );
         const excess = sol.score - nullSol.score;
         scores[a*sValues.length + b] = sol.score;
         nullScores[a*sValues.length + b] = nullSol.score;
         if ( !(curve[a] >= excess) )
         {
            curve[a] = excess;
            bestS[a] = sValues[b];
         }
         if ( bestS[a] === sValues[b] )
         {
            bestScore[a] = sol.score;
            bestNull[a] = nullSol.score;
         }
      }
      if ( problem.progress !== null )
         problem.progress( "scan", a + 1, kValues.length );
   }

   // Peak above the local background (choice made in M6): the curve is
   // high-passed by a running median over K (1 -/+ MLR_FIT_SCAN_WINDOW), so
   // the smooth rise towards small K, where dense aligned lattices tile part
   // of a real one, does not outrank or hide its sharp peak. The background
   // is the median of the two flanks K x (1 +/- 6 % ... 20 %), symmetric
   // (truncated symmetrically at the ends of the range), so a linear trend
   // cancels, and the guard keeps a peak out of its own background (a
   // window that held the centre would return the centre value exactly on
   // every monotone stretch and collapse the scatter). Points too near the
   // ends to have both flanks are not candidates.
   const half = Math.max( 3, Math.round( Math.log1p( MLR_FIT_SCAN_WINDOW )/Math.log1p( problem.kStep ) ) );
   const guard = Math.max( 1, Math.min( half - 2, Math.round( Math.log1p( MLR_FIT_SCAN_GUARD )/Math.log1p( problem.kStep ) ) ) );
   const last = curve.length - 1;
   const prominence = new Float64Array( curve.length ).fill( NaN );
   for ( let a = 0; a < curve.length; ++a )
   {
      if ( curve[a] !== curve[a] )
         continue;
      if ( curve.length === 1 )
      {
         prominence[a] = curve[a];
         continue;
      }
      const h = Math.min( half, a, last - a );
      if ( h < guard + 2 )
         continue;
      const flanks = [];
      for ( let b = a - h; b <= a + h; ++b )
         if ( Math.abs( b - a ) > guard && curve[b] === curve[b] )
            flanks.push( curve[b] );
      if ( flanks.length >= 3 )
         prominence[a] = curve[a] - MLRMedian( flanks );
   }
   let best = -1;
   if ( fixedIndex >= 0 )
      best = fixedIndex;
   else
      for ( let a = 0; a < curve.length; ++a )
         if ( prominence[a] === prominence[a] && (best < 0 || prominence[a] > prominence[best]) )
            best = a;
   let peak = null;
   if ( best >= 0 )
      peak = { K: kValues[best], s: bestS[best], score: bestScore[best], nullScore: bestNull[best],
               excess: curve[best], prominence: prominence[best] };
   const finite = Array.from( prominence ).filter( v => v === v );
   let median = NaN;
   let scatter = NaN;
   let z = NaN;
   if ( peak !== null && !(peak.prominence === peak.prominence) )
      z = 0;          // a fixed K too near the end of its curve to be judged
   else if ( finite.length >= 2*half + 1 )
   {
      median = MLRMedian( finite );
      scatter = MLRMADSigma( finite );
      z = (scatter > 0) ? (peak.prominence - median)/scatter : ((peak.prominence > median) ? Infinity : 0);
   }
   else if ( peak !== null )
      z = Infinity;   // too few trials (a narrow K range): no curve to judge them against
   // the strongest local maxima, at least 10 % apart in K, for the centre
   // search (MLR_FIT_CENTRE_CANDIDATES)
   const order = [];
   for ( let a = 0; a < curve.length; ++a )
      if ( prominence[a] === prominence[a] &&
           (a === 0 || !(prominence[a - 1] > prominence[a])) && (a === last || !(prominence[a + 1] > prominence[a])) )
         order.push( a );
   order.sort( ( p, q ) => prominence[q] - prominence[p] );
   const candidates = [];
   if ( fixedIndex >= 0 && peak !== null )
      candidates.push( Object.assign( {}, peak ) );
   for ( const a of order )
   {
      if ( candidates.length >= MLR_FIT_CENTRE_CANDIDATES || fixedIndex >= 0 )
         break;
      if ( candidates.every( c => Math.abs( Math.log( c.K/kValues[a] ) ) > Math.log1p( 0.1 ) ) )
         candidates.push( { K: kValues[a], s: bestS[a], score: bestScore[a], nullScore: bestNull[a], excess: curve[a],
                            prominence: prominence[a] } );
   }
   /*
    * z of a trial lattice of plate constant K and excess e that is not on
    * the curve (a seed, M7): its prominence over the curve's flanks about K,
    * on the curve's own statistics. NaN without statistics.
    */
   function ZAt( K, e )
   {
      if ( !(scatter > 0) || kValues.length < 2 )
         return (peak !== null && e >= peak.excess) ? z : NaN;
      let a0 = 0;
      for ( let a = 1; a < kValues.length; ++a )
         if ( Math.abs( Math.log( kValues[a]/K ) ) < Math.abs( Math.log( kValues[a0]/K ) ) )
            a0 = a;
      const h = Math.min( half, a0, last - a0 );
      const flanks = [];
      for ( let b = a0 - h; b <= a0 + h; ++b )
         if ( Math.abs( b - a0 ) > guard && curve[b] === curve[b] )
            flanks.push( curve[b] );
      if ( flanks.length < 3 )
         return NaN;
      return (e - MLRMedian( flanks ) - median)/scatter;
   }
   if ( work !== null )
      work.inScan = inScan;
   return { kValues: Float64Array.from( kValues ), sValues: Float64Array.from( sValues ), scores, nullScores, curve,
            prominence, bestS, peak, candidates, median, scatter, z, sys, ZAt };
}

/*
 * Acceptance with the refined pupil (M9b, design 7.6): the scan of
 * MLRLatticeScan() repeated over its whole K range (and s grid) with the
 * refined state's pupil as the template (its disc-to-K ratio, epsilon,
 * vanes, edge profile, cos^4 and tilt terms, centre and source), each trial
 * scored against its rotated null as in the scan, and the refined lattice's
 * z read on that curve at its K: (prominence - median)/scatter of the
 * curve.
 *
 * Choice made in M9b, where the design says "over K (1 +/- 0.35), as for a
 * fixed K": that window's statistic is not the scan's. On obstructedVanes
 * the fixed-K window gives z 2.6 with the scan's own sharp template where
 * the full scan gives 17.9 (the lattice's own response fills the window and
 * sets its scatter), so a rescore on the window would reject every lattice.
 * The full curve keeps the statistic and changes only the template.
 * Returns { z, K, scan }.
 */
function MLRLatticeRescore( problem, image, state, exclude )
{
   const fields = {};
   for ( const key of [ "epsilon", "vanes", "band", "bandShape", "cx", "cy", "sx", "sy", "edgeWidth", "holeEdgeWidth",
                        "edgeTail", "edgeTailLength", "obliquity", "tiltShare", "tiltVector" ] )
      if ( state[key] !== undefined )
         fields[key] = state[key];
   const template = { discRatio: state.discRadius/problem.SeedDisc( state.K ), fields };
   // (M11s, D246: its work is not the scan's)
   const p = Object.assign( {}, problem, { scanTemplate: template, progress: null, rescoring: true } );
   const scan = MLRLatticeScan( p, image, exclude );
   let a0 = -1;
   for ( let a = 0; a < scan.kValues.length; ++a )
      if ( scan.prominence[a] === scan.prominence[a] &&
           (a0 < 0 || Math.abs( Math.log( scan.kValues[a]/state.K ) ) < Math.abs( Math.log( scan.kValues[a0]/state.K ) )) )
         a0 = a;
   const z = (a0 >= 0 && scan.scatter > 0) ? (scan.prominence[a0] - scan.median)/scan.scatter : NaN;
   return { z, K: (a0 >= 0) ? scan.kValues[a0] : NaN, scan };
}

/*
 * Pattern-centre search at a scan peak (choice made in M6): the excess of
 * the peak lattice on a square grid of pattern centres about the seed,
 * within radius MLR_FIT_OFFSET_BOUND x |source - frame centre| + 10 px (the
 * offset bound of design section 7.7; options.centreSearchRadius
 * overrides), step half a scan-grid pixel, at most 9 x 9 points. A pattern
 * centre a few hundred pixels from the source (IC2220: 125 px) misaligns
 * annular discs enough to hide the lattice from a scan about the source.
 * Returns { cx, cy, excess, moved }.
 */
function MLRLatticeCentreSearch( problem, scan, candidate )
{
   MLRHeartbeat( "centre" );
   const peak = (candidate !== undefined && candidate !== null) ? candidate : scan.peak;
   const F = problem.levels.scan.grid.factor;
   // the offset bound of section 7.7 (revision 6): offsetBound |source -
   // frame centre| + tiltBound K + 10 px (R7: a tilted filter puts the
   // centre 235 px from a star near the axis)
   // (M9b merge: the scan's centre search keeps M7's tilt bound, 0.015 rad,
   // centreSearchTiltBound; revision 8.1's tiltBound of 0.03 rad widens the
   // star association, design 7.7 step 3, and the bound of a free source.
   // Searched over 0.03 K, the IC2220 master's scan settled on a wrong
   // centre and K, z 5.79 -> 4.44, and a faint obstructedVanes variant on an
   // alias at 0.32 K; a pattern further out is found by the blind search
   // and associated with its star at 0.03)
   const radius = problem.centreSearchFixed ? problem.centreSearchRadius :
                  problem.centreSearchRadius + problem.centreTiltBound*peak.K;
   const base = MLRLatticeScanState( problem, peak.K, peak.s );
   let best = { cx: base.cx, cy: base.cy, excess: MLRLatticeExcess( problem, scan.sys, base ), moved: false };
   if ( !(radius > 0) )
      return best;
   const step = Math.max( F/2, radius/4 );
   const count = Math.floor( radius/step );
   for ( let j = -count; j <= count; ++j )
      for ( let i = -count; i <= count; ++i )
      {
         if ( i === 0 && j === 0 )
            continue;
         const st = Object.assign( {}, base, { cx: base.cx + i*step, cy: base.cy + j*step } );
         const e = MLRLatticeExcess( problem, scan.sys, st );
         if ( e > best.excess )
            best = { cx: st.cx, cy: st.cy, excess: e, moved: true };
      }
   return best;
}

// ----------------------------------------------------------------------------
// Refinement
// ----------------------------------------------------------------------------

/*
 * The refinement parameters of design section 7.6 for a problem: names,
 * steps and bounds. K and s are searched as two ladder radii (X1, XM) for
 * broadband.
 */
function MLRLatticeRefineSpec( problem, state )
{
   const names = [];
   const M = Math.min( 3, state.maxOrder );
   const broadband = !(problem.sFixed > 0);
   if ( broadband && !(problem.fix.K > 0) && M >= 2 )
      names.push( "X1", "XM" );
   else
   {
      if ( !(problem.fix.K > 0) )
         names.push( "K" );
      if ( broadband )
         names.push( "s" );
   }
   // a second lattice of a narrowband image keeps the first's NA: its disc
   // radius is tied to K (design 7.6 second-lattice test 2)
   if ( !(problem.fix.discRadius > 0) && !problem.tieDiscRatio )
      names.push( "discRatio" );
   if ( broadband && problem.fitBand )
      names.push( "band" );
   if ( problem.fitCentre )
      names.push( "cx", "cy" );
   if ( problem.fitSource )
      names.push( "sx", "sy" );
   if ( problem.epsilon0 > 0 && problem.fitEpsilon )
      names.push( "epsilon" );
   if ( problem.fitRotation )
      names.push( "phi" );
   return { names, M };
}

/*
 * The vector of a state for the named parameters.
 */
function MLRLatticeStateVector( problem, spec, state )
{
   const v = new Float64Array( spec.names.length );
   for ( let k = 0; k < spec.names.length; ++k )
      switch ( spec.names[k] )
      {
      case "X1":
         v[k] = MLRLadderRadius( state.K, state.s, 1 );
         break;
      case "XM":
         v[k] = MLRLadderRadius( state.K, state.s, spec.M );
         break;
      case "discRatio":
         v[k] = state.discRadius/problem.SeedDisc( state.K );
         break;
      default:
         v[k] = state[spec.names[k]];
         break;
      }
   return v;
}

/*
 * The state of a vector (a copy of base with the named parameters set), or
 * null when it leaves the bounds.
 */
function MLRLatticeVectorState( problem, spec, base, v, start )
{
   const s = Object.assign( {}, base );
   let X1 = NaN;
   let XM = NaN;
   let ratio = base.discRadius/problem.SeedDisc( base.K );
   for ( let k = 0; k < spec.names.length; ++k )
   {
      const x = v[k];
      switch ( spec.names[k] )
      {
      case "X1":
         X1 = x;
         break;
      case "XM":
         XM = x;
         break;
      case "discRatio":
         ratio = x;
         break;
      default:
         s[spec.names[k]] = x;
         break;
      }
   }
   if ( X1 === X1 )
   {
      const ks = MLRLadderFromRadii( X1, XM, spec.M );
      if ( ks === null )
         return null;
      s.K = ks.K;
      s.s = ks.s;
   }
   if ( !(s.K > 0) || !(s.s > 0 && s.s < 1) )
      return null;
   if ( Math.abs( s.K/start.K - 1 ) > 0.15 )
      return null;
   if ( !(problem.fix.discRadius > 0) )
   {
      if ( Math.abs( ratio - 1 ) > MLR_FIT_DISC_BOUND*problem.discBoundScale )
         return null;
      s.discRadius = ratio*problem.SeedDisc( s.K );
   }
   if ( !(s.band >= 0 && s.band <= MLR_FIT_BAND_MAX) )
      return null;
   if ( problem.epsilon0 > 0 && !(s.epsilon >= problem.epsilonRange[0] && s.epsilon <= problem.epsilonRange[1]) )
      return null;
   if ( Math.hypot( s.cx - start.cx, s.cy - start.cy ) > 0.5*start.discRadius )
      return null;
   // a free source (M7) stays within the offset bound of the pattern centre
   if ( problem.fitSource && Math.hypot( s.sx - s.cx, s.sy - s.cy ) > problem.SourceBound( s.K ) )
      return null;
   if ( Math.abs( s.phi - problem.phi0 ) > 0.1 )
      return null;
   if ( s.tiltShare !== undefined && !(s.tiltShare >= 0 && s.tiltShare <= 1) )
      return null;
   if ( s.kappa !== undefined && !(Math.abs( s.kappa ) <= MLR_FIT_KAPPA_MAX) )
      return null;
   return s;
}

/*
 * Objective of the refinement: RSS/RSS0 of the linear solve of a state on
 * a fixed system (variable projection), or Infinity outside the bounds.
 */
function MLRLatticeObjective( problem, sys, state, rss0 )
{
   if ( state === null )
      return Infinity;
   const basis = MLRLatticeBasis( sys.level, state, problem );
   const sol = MLRLatticeSolveSystem( sys, basis.images, { covariance: false } );
   ++problem.evaluations;
   // the prior of the fitted kappa (M9) while it is a refinement parameter
   let value = sol.rss/rss0;
   if ( problem.kappaActive )
   {
      // the prior's width: M9 0.10, revision 8 0.15 (problem.kappaPriorWidth)
      const k = (state.kappa || 0)/((problem.kappaPriorWidth > 0) ? problem.kappaPriorWidth : MLR_FIT_KAPPA_PRIOR);
      value = sol.rss/rss0 + k*k/Math.max( 1, sys.sumW );
   }
   // the prior of a free source (M9b), in the same noise units
   const sp = problem.sourcePrior;
   if ( sp !== null && sp !== undefined && problem.fitSource && sp.sigma > 0 )
   {
      const ex = (state.sx - sp.x)/sp.sigma;
      const ey = (state.sy - sp.y)/sp.sigma;
      value += (ex*ex + ey*ey)/Math.max( 1, sys.sumW );
   }
   return value;
}

/*
 * Refinement of a scan state (design section 7.6), coarse to fine (choice
 * made in M6, for speed): Nelder-Mead and the gradient first on the 4 bF
 * grid with half the evaluation budget, then on the 2 bF grid with the rest,
 * then the vane-width test. images: { coarse, fine } block-mean data
 * ({ values, weights }) at the 4 bF and 2 bF grids. Returns { state,
 * evaluations, rss0, rss, vaneTest, spec } (rss0 and rss on the 2 bF grid).
 */
function MLRLatticeRefine( problem, images, start )
{
   MLRHeartbeat( "refine" );
   let state = Object.assign( {}, start, { passbandSamples: 0, maxOrderCap: 0 } );
   // the cos^4 factor of design 4.7 (discObliquity) in every refinement solve
   if ( problem.discObliquity )
      state.obliquity = true;
   const gs0 = MLRLatticeStateGeometry( state, problem.star.x, problem.star.y );
   if ( !(state.maxOrder > 0) )
      state.maxOrder = MLRAutoMaxOrder( gs0.geometry, gs0.star, problem.fullWidth, problem.fullHeight );
   const spec = MLRLatticeRefineSpec( problem, state );
   const half = Math.round( problem.maxEvaluations/2 );
   const coarse = MLRLatticeRefineStage( problem, problem.levels.scan, images.coarse, state, spec, half, false );
   const fine = MLRLatticeRefineStage( problem, problem.levels.refine, images.fine, coarse.state, spec,
                                       problem.maxEvaluations - coarse.evaluations, problem.vaneMode === "m9" );
   // D372 (design 7.78): the pattern turned as a whole. Not with a sky of its
   // own under each reflection (the search by edges, the longer search): the
   // nebula turns such a fit, and D360's evidence is not asked of it
   let turn = null;
   if ( problem.fitTurn && !problem.fitRotation && problem.discSky !== true )
   {
      turn = MLRLatticeTurn( problem, problem.levels.refine, images.fine, fine.state, spec );
      turn.before = fine.state;
      fine.state = turn.state;
      // one that is kept moved every reflection: both stages again, with it
      if ( turn.kept )
      {
         const settled = MLRLatticeTurnSettle( problem, images, turn.state, spec );
         turn.evaluations += settled.evaluations;
         turn.degrees = (settled.state.phi - problem.phi0)*180/Math.PI;
         // ... and it has to explain more of the image than before, each with
         // the weights of its own
         const Score = state => MLRLatticeRobustSolve( problem.levels.refine, images.fine.values, images.fine.weights,
                                   MLRLatticeBasis( problem.levels.refine, state, problem ).images ).solution.score;
         if ( Math.abs( turn.degrees ) >= MLR_FIT_TURN_LEAST && Score( settled.state ) > Score( turn.before ) )
         {
            fine.state = settled.state;
            fine.rss = settled.rss;
         }
         else
         {
            turn.kept = false;
            fine.state = turn.before;
         }
      }
   }
   // M9b (design 7.6, "Edge profile and pupil", steps 1 to 6): the edge
   // profile, the vane rule, K/disc/epsilon/centre once more, the gradients
   // and the reflector-tilt term f; with every switch off, revision 8
   let pupilState = fine.state;
   let pupil = null;
   if ( problem.fitEdgeProfile || problem.vaneMode !== "m9" || problem.fitReflectorTilt || problem.discObliquity )
   {
      // (D372: a turn that was kept is refined with the rest)
      pupil = MLRLatticePupilSteps( problem, images, fine.state, (turn !== null && turn.kept) ?
                                    { names: spec.names.concat( [ "phi" ] ), M: spec.M } : spec );
      pupilState = pupil.state;
   }
   let final = pupilState;
   let kappaFit = null;
   // ---- the pattern distortion kappa (design 4.2; M9b package E2) ----
   if ( problem.fitDistortion && problem.kappaRule === "m9" )
   {
      // M9's gate (kept bit for bit under kappaRule "m9"): kappa with every
      // other refinement parameter (it trades with K, the disc radius and
      // the centre, so it cannot be fitted alone afterwards): a second fine
      // stage from the refined state with kappa added and its prior as a
      // penalty; kept when the gate of MLRLatticeKappa() passes
      const specK = { names: spec.names.concat( [ "kappa" ] ), M: spec.M };
      problem.kappaActive = true;
      const withK = MLRLatticeRefineStage( problem, problem.levels.refine, images.fine,
                                           Object.assign( {}, pupilState, { kappa: pupilState.kappa || 0 } ), specK,
                                           Math.max( 60, Math.round( problem.maxEvaluations/2 ) ), false );
      problem.kappaActive = false;
      kappaFit = MLRLatticeKappa( problem, problem.levels.refine, images.fine, withK.state, pupilState );
      final = kappaFit.used ? Object.assign( {}, withK.state, { kappaFit } ) :
                              Object.assign( {}, pupilState, { kappaFit } );
   }
   else if ( problem.fitDistortion )
   {
      // revision 8.1 with R13's gate: MLRLatticeKappaRule()
      const kr = MLRLatticeKappaRule( problem, images.fine, pupilState, spec );
      kappaFit = kr.kappaFit;
      final = kr.state;
   }
   // ---- end of the kappa block ----
   // step 8 (design 7.17): lattice copies are tried after this, on the
   // refined state with the pupil, f and kappa held, for an accepted lattice
   return { state: final,
            evaluations: coarse.evaluations + fine.evaluations + ((pupil !== null) ? pupil.evaluations : 0) +
                         ((turn !== null) ? turn.evaluations : 0),
            rss0: fine.rss0, rss: fine.rss, turn: (turn !== null) ? { degrees: turn.degrees, F: turn.F, kept: turn.kept } : null,
            unturned: (turn !== null && turn.kept) ? turn.before : null,
            vaneTest: (pupil !== null && pupil.vaneRule !== null) ? pupil.vaneRule : fine.vaneTest,
            spec: spec.names, kappaFit, pupil };
}

/*
 * D372 (design 7.78): the turn of the whole pattern about its middle. The
 * rows and columns of the sensor are those of the image only when the master
 * was registered to frames of the same camera angle; to another night's they
 * are a degree or so off, and 0.6 degrees move a reflection 1800 px from the
 * star by 19 px. The turn is looked for from the refined state, on one system
 * (its robust weights), in steps of MLR_FIT_TURN_STEP and then with the other
 * numbers of the fit. Kept when the chi-square falls by MLR_FIT_TURN_F units
 * (the residual variance per unit weight, as for the edge profile). Returns {
 * state, degrees, F, kept, evaluations }.
 */
function MLRLatticeTurn( problem, level, image, start, spec )
{
   MLRHeartbeat( "turn" );
   const evaluations0 = problem.evaluations;
   const basis = MLRLatticeBasis( level, start, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis.images );
   const sys = robust.sys;
   const rss0 = Math.max( robust.solution.rss, 1e-300 );
   const unit = 1/Math.max( 1, sys.sumW );
   const Obj = st => MLRLatticeObjective( problem, sys, st, rss0 );
   const f0 = Obj( start );
   const degree = Math.PI/180;
   let best = start;
   let f = f0;
   for ( let k = -Math.round( MLR_FIT_TURN_MAX/MLR_FIT_TURN_STEP ); k <= Math.round( MLR_FIT_TURN_MAX/MLR_FIT_TURN_STEP ); ++k )
   {
      const st = Object.assign( {}, start, { phi: problem.phi0 + k*MLR_FIT_TURN_STEP*degree } );
      const v = (st.phi === start.phi) ? f0 : Obj( st );
      if ( v < f )
      {
         f = v;
         best = st;
      }
   }
   const withTurn = { names: spec.names.concat( [ "phi" ] ), M: spec.M };
   const refined = MLRLatticeRefineStage( problem, level, image, best, withTurn, 24*withTurn.names.length, false ).state;
   const g = Obj( refined );
   if ( g < f )
   {
      f = g;
      best = refined;
   }
   const degrees = (best.phi - problem.phi0)/degree;
   const F = (f0 - f)/unit;
   const kept = F >= MLR_FIT_TURN_F && Math.abs( degrees ) >= MLR_FIT_TURN_LEAST && Math.abs( degrees ) <= MLR_FIT_TURN_MAX;
   return { state: kept ? best : start, degrees, F, kept, evaluations: problem.evaluations - evaluations0 };
}

/*
 * D372: both stages of the refinement again with a turn that is kept. Each
 * stage weighs the cells by the pattern it starts from, and those that a turn
 * uncovers count for little: from 1 degree on it stops half way. So the
 * numbers are first fitted with weights that know of no pattern
 * (MLRLatticeScanWeights(), those for bright reflections); from there the
 * stages are repeated until the turn stays where it is. Returns { state, rss,
 * evaluations }.
 */
function MLRLatticeTurnSettle( problem, images, start, spec )
{
   const evaluations0 = problem.evaluations;
   const degree = Math.PI/180;
   const withTurn = { names: spec.names.concat( [ "phi" ] ), M: spec.M };
   const half = Math.round( problem.maxEvaluations/2 );
   const level = problem.levels.refine;
   const plain = MLRLatticeSystem( level, images.fine.values,
                                   MLRLatticeScanWeights( level, images.fine.values, images.fine.weights, true ) );
   let r = MLRLatticeRefineStage( problem, level, images.fine, start, withTurn, problem.maxEvaluations, false, 0, plain );
   if ( !(Math.abs( r.state.phi - problem.phi0 ) <= MLR_FIT_TURN_MAX*degree) )
      r = { state: start };
   for ( let round = 0; round < MLR_FIT_TURN_ROUNDS; ++round )
   {
      const last = r.state.phi;
      const c = MLRLatticeRefineStage( problem, problem.levels.scan, images.coarse, r.state, withTurn, half, false );
      r = MLRLatticeRefineStage( problem, level, images.fine, c.state, withTurn, problem.maxEvaluations - c.evaluations, false );
      if ( Math.abs( r.state.phi - last ) < MLR_FIT_TURN_LEAST*degree )
         break;
   }
   return { state: r.state, rss: r.rss, evaluations: problem.evaluations - evaluations0 };
}

// ----------------------------------------------------------------------------
// Edge profile, vane rule and reflector tilt (M9b, design 4.4, 4.7, 7.6)
// ----------------------------------------------------------------------------

/*
 * Steps 1 to 6 of design section 7.6 ("Edge profile and pupil", revisions 8
 * and 8.1) on the 2 bF grid, from the refined state:
 *
 *  1 edgeWidth by golden section on [0, 0.30 discRadius] (fitEdgeProfile),
 *    kept at F >= 9 against the seed, half the Fresnel scale (R12, R14);
 *    one fit block when the Fresnel scale is unknown;
 *  2 the tail of R12, fixed by physics (tau 0.5, L 0.45 x the Fresnel
 *    scale), kept at F >= 9 against no tail; then holeEdgeWidth on its own,
 *    kept at F >= 9 against the tied width;
 *  3 the vane rule (vaneMode "auto"): MLRLatticeVaneRule();
 *  4 K (or the ladder radii), the disc radius, epsilon and the centre (and
 *    a free source) once more with the profile held, at most 100
 *    evaluations,
 *  5 with the class gradients (the two rounds of MLRLatticeRefineStage());
 *  6 the reflector-tilt term f: MLRLatticeTiltShare() (fitReflectorTilt).
 *
 * The cos^4 factor (discObliquity) is switched on for every solve here.
 * F: the difference of the RSS on one system (the robust weights of the
 * starting state) in units of its residual variance per unit weight, as for
 * kappa. Returns { state, evaluations, edge, vaneRule, tilt }.
 */
function MLRLatticePupilSteps( problem, images, start, spec )
{
   MLRHeartbeat( "edges" );
   const level = problem.levels.refine;
   const image = images.fine;
   let state = Object.assign( {}, start );
   if ( problem.discObliquity )
      state.obliquity = true;
   const evaluations0 = problem.evaluations;
   const edge = { fitted: false };
   const fromInitial = problem.initialPupil === true;
   if ( problem.fitEdgeProfile && !fromInitial )
   {
      const basis0 = MLRLatticeBasis( level, state, problem );
      const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
      const sys = robust.sys;
      const rss0 = Math.max( robust.solution.rss, 1e-300 );
      const sigma2 = 1/Math.max( 1, sys.sumW );
      const Obj = st => MLRLatticeObjective( problem, sys, st, rss0 );
      const fresnel = MLRFresnelScale( state.K, state.s, problem.pitchUm, problem.sImgUm );
      const block = problem.levels.fit.grid.factor;
      const wMax = MLR_FIT_EDGE_MAX*state.discRadius;
      const seed = Math.min( (fresnel > 0) ? MLR_FIT_EDGE_SEED_FRESNEL*fresnel : block, wMax );
      const tolerance = Math.max( 0.5, 0.01*wMax );
      // 1 the blur width
      const seedState = Object.assign( {}, state, { edgeWidth: seed } );
      const seedObj = Obj( seedState );
      const gw = MLRGoldenSectionMinimize( w => Obj( Object.assign( {}, state, { edgeWidth: w } ) ), 0, wMax, { tolerance } );
      const fWidth = (seedObj - gw.fx)/sigma2;
      state = (fWidth >= MLR_FIT_PROFILE_F) ? Object.assign( {}, state, { edgeWidth: gw.x } ) : seedState;
      edge.fitted = true;
      edge.fresnel = fresnel;
      edge.seed = seed;
      edge.searched = gw.x;
      edge.widthF = fWidth;
      edge.width = state.edgeWidth;
      // 2 the tail (its shape fixed by R12) and the hole width
      edge.tail = { tau: MLR_FIT_TAIL_TAU, L: (fresnel > 0) ? MLR_FIT_TAIL_FRESNEL*fresnel : NaN, F: NaN, kept: false };
      if ( fresnel > 0 )
      {
         // nested models are compared at their own best step positions: a
         // template without a tail puts its steps where the tail light pulls
         // them (design 4.4: tau L outward), so the disc radius and epsilon
         // are refitted on the same system for each alternative
         const steps = { names: spec.names.filter( n => n === "discRatio" || n === "epsilon" ), M: spec.M };
         const noTail = MLRLatticeStepRefit( problem, Obj, state, steps );
         const withTail = MLRLatticeStepRefit( problem, Obj, Object.assign( {}, state, {
            edgeTail: MLR_FIT_TAIL_TAU, edgeTailLength: MLR_FIT_TAIL_FRESNEL*fresnel } ), steps );
         edge.tail.F = (noTail.f - withTail.f)/sigma2;
         if ( edge.tail.F >= MLR_FIT_PROFILE_F )
         {
            state = withTail.state;
            edge.tail.kept = true;
         }
      }
      edge.hole = { width: NaN, F: NaN, kept: false };
      if ( state.epsilon > 0 )
      {
         const tied = Obj( state );
         const gh = MLRGoldenSectionMinimize( w => Obj( Object.assign( {}, state, { holeEdgeWidth: w } ) ), 0, wMax,
                                              { tolerance } );
         edge.hole.width = gh.x;
         edge.hole.F = (tied - gh.fx)/sigma2;
         if ( edge.hole.F >= MLR_FIT_PROFILE_F )
         {
            state = Object.assign( {}, state, { holeEdgeWidth: gh.x } );
            edge.hole.kept = true;
         }
      }
   }
   // 3 the vane rule
   let vaneRule = null;
   const search = problem.findVanes && problem.vaneRuleMode !== "m10c" && state.epsilon > 0;
   if ( problem.vaneMode === "auto" && (problem.vanes0 !== null || search) && problem.fitVaneWidth && !fromInitial )
   {
      vaneRule = MLRLatticeVaneRule( problem, level, image, state );
      state = vaneRule.state;
      delete vaneRule.state;
      // M10d: vanes found in the discs are the seeds of the rest of this fit
      // (the copies trial, a second lattice), as a profile's would be
      // (D292: and so is the place of a profile's vanes found beside the middle)
      if ( vaneRule.fitted !== null && ((vaneRule.source === "found" && problem.vanes0 === null) ||
                                        MLRVaneShift( vaneRule.fitted ) !== null) )
         problem.vanes0 = MLRCopyVanes( vaneRule.fitted );
   }
   else if ( problem.vaneMode === "mask" && problem.vanes0 !== null )
      state = Object.assign( {}, state, { vanes: Object.assign( MLRCopyVanes( problem.vanes0 ), { mode: "mask" } ) } );
   // 4 and 5: K, the disc, epsilon and the centre once more, the gradients
   const repeatNames = spec.names.filter( n => [ "X1", "XM", "K", "s", "discRatio", "cx", "cy", "sx", "sy", "epsilon", "phi" ].includes( n ) );
   const specRepeat = { names: repeatNames, M: spec.M };
   if ( (problem.fitEdgeProfile || problem.vaneMode !== "m9") && repeatNames.length > 0 && !fromInitial )
      state = MLRLatticeRefineStage( problem, level, image, state, specRepeat, MLR_FIT_REPEAT_EVALUATIONS, false ).state;
   // 6 the reflector-tilt term
   let tilt = null;
   if ( problem.fitReflectorTilt )
   {
      tilt = MLRLatticeTiltShare( problem, level, image, state, specRepeat );
      state = tilt.state;
      delete tilt.state;
   }

   return { state, evaluations: problem.evaluations - evaluations0, edge: fromInitial ? null : edge, vaneRule, tilt };
}

/*
 * A short Nelder-Mead of the named parameters (the step positions: disc
 * radius and epsilon) on a fixed objective Obj (RSS/RSS0 of one system).
 * Returns { state, f }.
 */
function MLRLatticeStepRefit( problem, Obj, start, spec )
{
   if ( spec.names.length === 0 )
      return { state: start, f: Obj( start ) };
   const x0 = MLRLatticeStateVector( problem, spec, start );
   const steps = spec.names.map( n => 0.01 );
   const nm = MLRNelderMeadMinimize( u =>
   {
      const v = new Float64Array( u.length );
      for ( let k = 0; k < u.length; ++k )
         v[k] = x0[k] + u[k]*steps[k];
      const st = MLRLatticeVectorState( problem, spec, start, v, start );
      return (st === null) ? Infinity : Obj( st );
   }, new Float64Array( spec.names.length ), { step: 1, maxEvaluations: 40, fTolerance: 1e-10, xTolerance: 1e-3 } );
   const v = new Float64Array( nm.x.length );
   for ( let k = 0; k < v.length; ++k )
      v[k] = x0[k] + nm.x[k]*steps[k];
   const st = MLRLatticeVectorState( problem, spec, start, v, start );
   if ( st === null )
      return { state: start, f: Obj( start ) };
   const f = Obj( st );
   const f0 = Obj( start );
   return (f <= f0) ? { state: st, f } : { state: start, f: f0 };
}

/*
 * The vane rule of design section 4.4 (revision 8, vaneMode "auto"; revision
 * 8.5, D45 and D48, section 7.6 step 3):
 *
 *  3a the seeds: a profile's vane angles; with none (or when they fail the
 *     gate), and an obstructed pupil, the angles searched in the discs
 *     themselves (MLRFindVanes(), problem.findVanes)
 *  3b the gate: the shadow depth at the seeds by golden section on [0, 1]
 *     (revision 8: 0.8) at the seed width, no flank, on the system weighted
 *     by the solve without shadows, its sigma from the curvature of the RSS;
 *     shadows only at 3 sigma and with edges at most twice the vane
 *  3c the weights from a solve with shadows in the model (the strip cores
 *     and flanks are outliers of a shadow-free solve, so its weights take
 *     the depth to 0.40 where the discs show 0.59; R19)
 *  3d each line's angle on the renderer, seed +/- 2.5 degrees, the weights
 *     again at the new angles; twice
 *  3e width, flank and depth in turn, the weights from the result, until the
 *     depth settles (at most MLR_FIT_VANE_REWEIGHT_ROUNDS)
 *
 * problem.vaneRuleMode "m10c" keeps the rule of revision 8 bit for bit (no
 * search, no re-weighting, no angles, depth to 0.8). Otherwise the lattice
 * is drawn without vane shadows and the removal subtracts through the
 * strips (vanes null; "mask" is only the user's choice).
 *
 * M11j (design 7.30, D154 to D156): with problem.vaneFew, where the
 * search's angles are the seeds and it found fewer than two lines, its
 * cross (few.cross) is settled and gated: both lines together at
 * MLR_FIT_VANE_FEW_Z, each alone at MLR_FIT_VANE_DEPTH_Z, the depth under
 * MLR_FIT_VANE_FEW_DEPTH_MAX and the edges as today. A cross that passes
 * goes on as found angles do (3c to 3e); otherwise today's result stands.
 *
 * D292 (design 7.39), with problem.vanesBeside: where all of it ends with no
 * shadows, the lines beside the middle (MLRFindVanesBeside()): at the
 * profile's angles, then at any. A cross that passes is settled on the
 * renderer, both lines' angles and distances, must show a depth of 3 sigma,
 * and goes on as found angles do (3c to 3e, the distances with the angles);
 * the test of the edges is not applied, for this search has seen the
 * shadows through them. Where it ends with shadows through the middle, a
 * cross of which a line passes MLR_FIT_VANE_BESIDE_MIN radii or more beside
 * it takes their place when it lowers the gate's RSS by MLR_FIT_VANE_CHI2
 * sigma^2 more (a spider of which one line happens to cross the middle).
 * problem.vanes0 with a shift (a later fit of the same pattern) starts there.
 *
 * D293 (design 7.40), with problem.vanesFromProfile: a profile's vanes are
 * there whether the image shows them or not. Where all of the above ends
 * with no shadows, the state gets the profile's angles as a soft shadow
 * (assumed: true) in place of none; rendered, fitted and the reason keep
 * saying what was seen. Shadows that are seen come first, at other angles
 * too (the camera turned on the telescope since the profile was saved).
 *
 * Returns { state, depth, sigma, z, widthPx, edgeWidth, rendered, reason,
 *           fitted, gain, source ("profile" | "found" | null), scan }; D292
 * also beside (MLRFindVanesBeside()'s results as run, each with passed and
 * the gate's z), when it was run; M11j
 * also few (the few rule's report, when it was reached), and, for the
 * sentences of MLRVaneRuleText() only (not in the report), tried (the
 * angles gated last) and refused ({ anglesDeg, z }: a profile's angles that
 * failed the gate).
 */
function MLRLatticeVaneRule( problem, level, image, start )
{
   const m10d = problem.vaneRuleMode !== "m10c";
   const depthMax = m10d ? 1 : MLR_FIT_VANE_DEPTH_MAX;
   const plain = Object.assign( {}, start, { vanes: null } );
   const basis0 = MLRLatticeBasis( level, plain, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
   const sys = robust.sys;
   const rss0 = Math.max( robust.solution.rss, 1e-300 );
   const sigma2 = 1/Math.max( 1, sys.sumW );
   const canSearch = m10d && problem.findVanes && start.epsilon > 0 &&
                     !(start.copies !== undefined && start.copies !== null && start.copies.length > 0);
   let scan = null;
   const Search = () =>
   {
      scan = MLRLatticeVaneSearch( problem, level, image, start, basis0, robust );
      return scan.anglesDeg;
   };
   const ObjOn = ( s, r0 ) => vv => MLRLatticeObjective( problem, s, Object.assign( {}, start, { vanes: vv } ), r0 );
   const Obj = ObjOn( sys, rss0 );
   const widthPx = MLR_FIT_VANE_WIDTH*2*start.discRadius;
   const edgeWidth = MLRLatticeStateEdgeWidth( start, problem );
   // 3b the gate at a set of angles (D292: with a shift, the lines beside
   // the middle, without the test of the edges)
   const Gate = ( angles, shift ) =>
   {
      const seed = { anglesDeg: angles.slice(), width: MLR_FIT_VANE_WIDTH, depth: 0, flank: 0, mode: "model" };
      if ( shift !== undefined )
         seed.shift = shift;
      const gd = MLRGoldenSectionMinimize( d => Obj( Object.assign( {}, seed, { depth: d } ) ), 0, depthMax, { tolerance: 0.01 } );
      const depth = gd.x;
      // the curvature of a parabola through three depths about the optimum
      const h = 0.05;
      const xs = (depth - h < 0) ? [ depth, depth + h, depth + 2*h ] :
                 ((depth + h > depthMax) ? [ depth - 2*h, depth - h, depth ] : [ depth - h, depth, depth + h ]);
      const ys = xs.map( d => (d === depth) ? gd.fx : Obj( Object.assign( {}, seed, { depth: d } ) ) );
      const curvature = 2*((ys[2] - ys[1])/(xs[2] - xs[1]) - (ys[1] - ys[0])/(xs[1] - xs[0]))/(xs[2] - xs[0]);
      const sigma = (curvature > 0) ? Math.sqrt( 2*sigma2/curvature ) : Infinity;
      const z = (sigma > 0 && sigma < Infinity) ? depth/sigma : 0;
      // the vane width in px is the shadow core's full width, vaneWidth x the
      // pupil diameter (design 4.4: "edgeWidth exceeds twice the vane width in
      // pixels"; changed at the M9b merge from twice that, the core with both
      // flanks, which kept the shadows of a flip pair's single wide-edged fit)
      let reason = "";
      if ( !(z >= MLR_FIT_VANE_DEPTH_Z) )
         reason = "depth below 3 sigma";
      else if ( shift === undefined && edgeWidth > MLR_FIT_VANE_EDGE_RATIO*widthPx )
         reason = "edges wider than twice the vane";
      return { seed, depth, fx: gd.fx, sigma, z, reason, rendered: reason === "" };
   };
   // 3a the seeds
   let source = null;
   let angles = (problem.vanes0 !== null) ? problem.vanes0.anglesDeg.slice() : null;
   if ( angles !== null )
      source = (problem.vanes0.source === "found") ? "found" : "profile";
   else if ( canSearch )
   {
      angles = Search();
      source = "found";
   }
   // M11j: the few rule's report, the angles gated last, a profile's refused
   let few = null;
   let tried = null;
   let refused = null;
   let beside = null;
   // D293: with no shadows seen, a profile's vanes all the same (soft:
   // MLRAssumedVanes())
   const known = (problem.vanes0 !== null && problem.vanes0.source !== "found") ? problem.vanes0.anglesDeg : null;
   const Assumed = () => (m10d && problem.vanesFromProfile && known !== null && known.length > 0 && start.epsilon > 0) ?
                         MLRAssumedVanes( known ) : null;
   const Out = ( gate, fitted, state, reason ) =>
   {
      const o = {
         state, depth: (gate !== null) ? gate.depth : 0, sigma: (gate !== null) ? gate.sigma : Infinity,
         z: (gate !== null) ? gate.z : 0, widthPx, edgeWidth, rendered: fitted !== null, reason, fitted,
         gain: (gate !== null) ? (Obj( null ) - gate.fx)/sigma2 : 0, source: (fitted !== null) ? source : null,
         scan: (scan !== null) ? { anglesDeg: scan.anglesDeg, lines: scan.lines, zMax: scan.zMax, discs: scan.discs,
                                   triple: (scan.triple !== null), reason: scan.reason } : null };
      if ( few !== null )
         o.few = few;
      if ( tried !== null )
         o.tried = tried;
      if ( refused !== null )
         o.refused = refused;
      if ( beside !== null )
         o.beside = beside;
      const assumed = (fitted === null) ? Assumed() : null;
      if ( assumed !== null )
      {
         o.assumed = true;
         o.state = Object.assign( {}, state, { vanes: assumed } );
      }
      return o;
   };
   // found angles are good to a degree or two on small discs, and a strip
   // 2 degrees off at rho 0.75 misses a shadow of half width 0.025: each
   // line's angle is first set on the gate's own system (shadow-free
   // weights, depth 0.5, no flank), then the gate tests the depth there
   const Settle = list =>
   {
      let a = list.slice();
      for ( let round = 0; round < 2; ++round )
         for ( let line = 0; line < a.length; ++line )
         {
            const At = x =>
            {
               const l = a.slice();
               l[line] = x;
               return { anglesDeg: l, width: MLR_FIT_VANE_WIDTH, depth: MLR_FIT_VANE_REWEIGHT_DEPTH, flank: 0, mode: "model" };
            };
            const g = MLRGoldenSectionMinimize( x => Obj( At( x ) ), a[line] - MLR_FIT_VANE_ANGLE_RANGE,
                                                a[line] + MLR_FIT_VANE_ANGLE_RANGE, { tolerance: MLR_FIT_VANE_ANGLE_TOLERANCE } );
            if ( g.fx < Obj( At( a[line] ) ) )
               a = At( g.x ).anglesDeg;
         }
      return a;
   };
   // M11j (design 7.30, D154 to D156): the search's cross, where it found
   // fewer than two lines from few discs: settled, then the three gates.
   // Returns { angles, gate } when it passes, else null (few records why)
   const FewCross = () =>
   {
      if ( !problem.vaneFew || scan === null || scan.few === undefined || scan.lines.length >= 2 )
         return null;
      const f = scan.few;
      few = { discs: f.discs, arms: f.arms, lines: f.lines.length, seeds: (f.cross !== null) ? f.cross.slice() : null,
              cross: null, z: 0, alone: [], depth: 0, completes: f.completes, code: f.code, how: f.how, reason: "",
              passed: false };
      if ( f.lines.length > 0 )
         few.line = { deg: f.lines[0].deg, z: f.lines[0].z, seen: f.lines[0].seen };
      if ( f.cross === null )
      {
         few.reason = f.how;
         return null;
      }
      ++s_MLRVaneFewCounters.crosses;
      few.seen = f.crossLines.map( l => l.seen );
      const settled = Settle( f.cross );
      const both = Gate( settled );
      const alone = settled.map( a => Gate( [ a ] ).z );
      few.cross = settled.slice();
      few.z = both.z;
      few.alone = alone;
      few.depth = both.depth;
      tried = settled.slice();
      if ( !(both.z >= MLR_FIT_VANE_FEW_Z) )
         few.reason = "the two lines together at z " + both.z.toFixed( 2 ) + ", below " + MLR_FIT_VANE_FEW_Z;
      else if ( !alone.every( z => z >= MLR_FIT_VANE_DEPTH_Z ) )
      {
         const k = (alone[0] >= MLR_FIT_VANE_DEPTH_Z) ? 1 : 0;
         few.reason = "the line at " + settled[k].toFixed( 1 ) + " degrees alone at z " + alone[k].toFixed( 2 ) + ", below " +
                      MLR_FIT_VANE_DEPTH_Z;
      }
      else if ( !(both.depth < MLR_FIT_VANE_FEW_DEPTH_MAX) )
         few.reason = "the depth " + both.depth.toFixed( 2 ) + " at its bound (" + MLR_FIT_VANE_FEW_DEPTH_MAX + ")";
      else if ( !both.rendered )
         few.reason = both.reason;
      if ( few.reason !== "" )
         return null;
      few.passed = true;
      ++s_MLRVaneFewCounters.passed;
      return { angles: settled, gate: both };
   };
   // D292: a cross beside the middle, set on the gate's own system (each
   // line's angle and distance in turn, twice), then gated by its depth.
   // Returns { angles, shift, gate }
   const SettleBeside = ( list, p ) =>
   {
      let a = list.slice();
      let d = Array.from( p );
      const range = Math.max( MLR_FIT_VANE_BESIDE_RANGE, level.grid.factor/start.discRadius );
      const At = ( angles, distances ) => ( { anglesDeg: angles, width: MLR_FIT_VANE_WIDTH, depth: MLR_FIT_VANE_REWEIGHT_DEPTH, flank: 0,
                                              mode: "model", shift: MLRVaneShiftFrom( angles, distances ) } );
      let f = Obj( At( a, d ) );
      for ( let round = 0; round < 2; ++round )
      {
         MLRHeartbeat( "vanes" );
         for ( let line = 0; line < a.length; ++line )
         {
            const Put = ( l, x ) =>
            {
               const c = l.slice();
               c[line] = x;
               return c;
            };
            const gd = MLRGoldenSectionMinimize( x => Obj( At( a, Put( d, x ) ) ), d[line] - range, d[line] + range, { tolerance: 0.001 } );
            if ( gd.fx < f )
            {
               d = Put( d, gd.x );
               f = gd.fx;
            }
            const ga = MLRGoldenSectionMinimize( x => Obj( At( Put( a, x ), d ) ), a[line] - MLR_FIT_VANE_ANGLE_RANGE,
                                                 a[line] + MLR_FIT_VANE_ANGLE_RANGE, { tolerance: MLR_FIT_VANE_ANGLE_TOLERANCE } );
            if ( ga.fx < f )
            {
               a = Put( a, ga.x );
               f = ga.fx;
            }
         }
      }
      const shift = MLRVaneShiftFrom( a, d );
      return { angles: a, shift, gate: Gate( a, shift ) };
   };
   // D292: the search beside the middle, at the profile's angles and then
   // at any; { angles, shift, gate, source } or null
   // (better: the gate of the shadows through the middle, to be beaten)
   const Beside = better =>
   {
      if ( !problem.vanesBeside || !canSearch )
         return null;
      const cells = (scan !== null) ? scan.cells : MLRLatticeVaneCells( problem, level, image, start, basis0, robust );
      const list = [];
      const given = (problem.vanes0 !== null && problem.vanes0.source !== "found") ? problem.vanes0.anglesDeg : null;
      for ( const known of ((given !== null) ? [ given, null ] : [ null ]) )
      {
         const r = MLRFindVanesBeside( cells.discs, cells.cellRadii, known );
         r.passed = false;
         list.push( r );
         if ( !r.found )
            continue;
         if ( better !== null && !r.lines.some( l => Math.abs( l.p ) >= MLR_FIT_VANE_BESIDE_MIN ) )
            return null;
         const s = SettleBeside( r.lines.map( l => l.deg ), r.lines.map( l => l.p ) );
         r.gateZ = s.gate.z;
         if ( !s.gate.rendered )
         {
            r.reason = "the shadows drawn there: " + s.gate.reason;
            continue;
         }
         if ( better !== null && !(better.fx - s.gate.fx >= MLR_FIT_VANE_CHI2*sigma2) )
            return null;
         r.passed = true;
         beside = list;
         return Object.assign( s, { source: (known !== null) ? "profile" : "found" } );
      }
      // (the report says what was tried where no shadows are drawn)
      if ( better === null )
         beside = list;
      return null;
   };
   let gate = null;
   let shifted = null;
   if ( problem.vanesBeside && problem.vanes0 !== null && MLRVaneShift( problem.vanes0 ) !== null )
   {
      // (found beside the middle by an earlier fit of this pattern)
      const s = SettleBeside( angles, MLRVaneOffsets( problem.vanes0 ) );
      if ( s.gate.rendered )
         shifted = Object.assign( s, { source } );
   }
   const fewFirst = (shifted === null && source === "found") ? FewCross() : null;
   if ( shifted !== null )
      gate = shifted.gate;
   else if ( fewFirst !== null )
   {
      angles = fewFirst.angles;
      gate = fewFirst.gate;
   }
   else if ( (angles === null || angles.length === 0) && (shifted = Beside( null )) !== null )
      gate = shifted.gate;
   else
   {
      if ( angles === null || angles.length === 0 )
         return Out( null, null, Object.assign( {}, start, { vanes: null } ),
                     (scan !== null) ? "no support-vane shadows found: " + scan.reason : "no vane angles" );
      if ( source === "found" )
         angles = Settle( angles );
      gate = Gate( angles );
      tried = angles.slice();
   }
   // a profile's seeds that fail the gate are replaced once by the search
   // (design question 16); M11j: the search's cross first
   if ( !gate.rendered && source === "profile" && canSearch )
   {
      refused = { anglesDeg: angles.slice(), z: gate.z, reason: gate.reason };
      tried = null;
      const found = Search();
      const fewAfter = FewCross();
      if ( fewAfter !== null )
      {
         angles = fewAfter.angles;
         source = "found";
         gate = fewAfter.gate;
      }
      else if ( found.length > 0 )
      {
         angles = Settle( found );
         source = "found";
         gate = Gate( angles );
         tried = angles.slice();
      }
   }
   if ( shifted === null )
      shifted = Beside( gate.rendered ? gate : null );
   if ( shifted !== null )
   {
      angles = shifted.angles;
      gate = shifted.gate;
      source = shifted.source;
      tried = angles.slice();
   }
   if ( !gate.rendered )
      return Out( gate, null, Object.assign( {}, start, { vanes: null } ), gate.reason );
   const ranges = { width: [ 0.005, MLR_FIT_VANE_MAX_WIDTH ], flank: [ 0, MLR_FIT_VANE_MAX_FLANK ], depth: [ 0, depthMax ] };
   let v = Object.assign( {}, gate.seed, { depth: gate.depth } );
   if ( !m10d )
   {
      // revision 8: width, flank and depth on the gate's system
      let best = gate.fx;
      for ( let round = 0; round < 2; ++round )
         for ( const name of [ "width", "flank", "depth" ] )
         {
            const g = MLRGoldenSectionMinimize( x => Obj( Object.assign( {}, v, { [name]: x } ) ),
                                                ranges[name][0], ranges[name][1],
                                                { tolerance: (name === "width") ? 0.0005 : 0.01 } );
            if ( g.fx < best )
            {
               v = Object.assign( {}, v, { [name]: g.x } );
               best = g.fx;
            }
         }
      const fitted = MLRCopyVanes( v );
      return Out( gate, fitted, Object.assign( {}, start, { vanes: fitted } ), "" );
   }
   // 3c the weights from a solve with shadows (vaneReweight false: the
   // gate's system throughout)
   const Weighted = vv =>
   {
      if ( problem.vaneReweight === false )
         return Obj;
      const b = MLRLatticeBasis( level, Object.assign( {}, start, { vanes: vv } ), problem );
      const rb = MLRLatticeRobustSolve( level, image.values, image.weights, b.images );
      return ObjOn( rb.sys, Math.max( rb.solution.rss, 1e-300 ) );
   };
   v = { anglesDeg: angles.slice(), width: MLR_FIT_VANE_WIDTH, depth: Math.max( gate.depth, MLR_FIT_VANE_REWEIGHT_DEPTH ),
         flank: MLR_FIT_VANE_REWEIGHT_FLANK, mode: "model" };
   if ( shifted !== null )
      v.shift = shifted.shift;
   let O = Weighted( v );
   // 3d the angles on the renderer, the others held (fitVaneAngles false:
   // the seeds as given)
   for ( let round = 0; round < ((problem.fitVaneAngles === false) ? 0 : 2); ++round )
   {
      MLRHeartbeat( "vanes" );
      for ( let line = 0; line < v.anglesDeg.length; ++line )
      {
         const a0 = v.anglesDeg[line];
         const At = a =>
         {
            const list = v.anglesDeg.slice();
            list[line] = a;
            // (D292: a line turns about its own nearest point to the middle)
            return Object.assign( {}, v, { anglesDeg: list },
                                  (shifted !== null) ? { shift: MLRVaneShiftFrom( list, MLRVaneOffsets( v ) ) } : {} );
         };
         const g = MLRGoldenSectionMinimize( a => O( At( a ) ), a0 - MLR_FIT_VANE_ANGLE_RANGE, a0 + MLR_FIT_VANE_ANGLE_RANGE,
                                             { tolerance: MLR_FIT_VANE_ANGLE_TOLERANCE } );
         if ( g.fx < O( v ) )
            v = At( g.x );
         if ( shifted === null )
            continue;
         // D292: the line's distance from the middle
         const p0 = Array.from( MLRVaneOffsets( v ) );
         const Beyond = p =>
         {
            const list = p0.slice();
            list[line] = p;
            return Object.assign( {}, v, { shift: MLRVaneShiftFrom( v.anglesDeg, list ) } );
         };
         const range = Math.max( MLR_FIT_VANE_BESIDE_RANGE, level.grid.factor/start.discRadius );
         const gp = MLRGoldenSectionMinimize( p => O( Beyond( p ) ), p0[line] - range, p0[line] + range, { tolerance: 0.001 } );
         if ( gp.fx < O( v ) )
            v = Beyond( gp.x );
      }
      O = Weighted( v );
   }
   // 3e width, flank and depth, the weights following the model
   let f = O( v );
   for ( let rw = 0; rw < MLR_FIT_VANE_REWEIGHT_ROUNDS; ++rw )
   {
      MLRHeartbeat( "vanes" );
      const before = v.depth;
      for ( let pass = 0; pass < ((rw === 0) ? 2 : 1); ++pass )
         for ( const name of [ "width", "flank", "depth" ] )
         {
            const g = MLRGoldenSectionMinimize( x => O( Object.assign( {}, v, { [name]: x } ) ), ranges[name][0], ranges[name][1],
                                                { tolerance: (name === "width") ? 0.0005 : 0.01 } );
            if ( g.fx < f )
            {
               v = Object.assign( {}, v, { [name]: g.x } );
               f = g.fx;
            }
         }
      if ( rw > 0 && Math.abs( v.depth - before ) < MLR_FIT_VANE_REWEIGHT_SETTLE )
         break;
      if ( rw < MLR_FIT_VANE_REWEIGHT_ROUNDS - 1 )
      {
         O = Weighted( v );
         f = O( v );
      }
   }
   // (the shift is a vector of the image: it does not change where an angle
   // is folded into 0 to 180)
   v.anglesDeg = v.anglesDeg.map( a => ((a % 180) + 180) % 180 );
   const fitted = Object.assign( MLRCopyVanes( v ), { source } );
   return Out( gate, fitted, Object.assign( {}, start, { vanes: fitted } ), "" );
}

/*
 * What the vane searches read (design 7.6 step 3a): the cells of every order
 * with a class amplitude, the residual of the vane-free robust solve, on the
 * fit grid (bF) when a disc radius is under MLR_FIT_VANE_SEARCH_CELLS cells
 * of the refine grid. Returns { discs (MLRVaneDiscs()), cellRadii }.
 */
function MLRLatticeVaneCells( problem, level, image, start, basis0, robust )
{
   MLRHeartbeat( "vanes" );
   let lv = level;
   let img = image;
   let b0 = basis0;
   let rb = robust;
   if ( start.discRadius/level.grid.factor < MLR_FIT_VANE_SEARCH_CELLS && problem.fitImage !== undefined &&
        problem.fitImage !== null )
   {
      lv = problem.levels.fit;
      img = problem.fitImage;
      b0 = MLRLatticeBasis( lv, Object.assign( {}, start, { vanes: null } ), problem );
      rb = MLRLatticeRobustSolve( lv, img.values, img.weights, b0.images );
   }
   const r = MLRLatticeResidual( rb.sys, b0.images, rb.solution );
   const ring = lv.radial.ring;
   const usable = q => img.weights[q] > 0 && ring[q] >= 0;
   const discs = MLRVaneDiscs( lv.grid.tile, b0.star, b0.geometry, b0.classes, rb.solution.x, r, usable,
                               MLRNewCaptureBuffers( lv.grid.n ) );
   return { discs, cellRadii: lv.grid.factor/start.discRadius };
}

/*
 * The vane angles searched in the discs (design 7.6 step 3a): the result of
 * MLRFindVanes(), with cells (D292), what it searched.
 */
function MLRLatticeVaneSearch( problem, level, image, start, basis0, robust )
{
   const cells = MLRLatticeVaneCells( problem, level, image, start, basis0, robust );
   const found = MLRFindVanes( cells.discs, cells.cellRadii, problem.vaneFew ? { few: true } : {} );
   found.cells = cells;
   return found;
}

/*
 * M11j (design 7.30, D158): one sentence on the vane shadows of a lattice
 * (as the pipeline returns it: vanes, vaneRule, epsilon, copies, marked),
 * for the dialog's vane line, the disabled row's tooltip, the marked
 * source's status line and the text report. trimDeg (0): Adjust's vane
 * angle, added to the angles shown. D292: shadows beside the middle of the
 * reflections add how far. The sentence never names a file, a site or an
 * instrument. Returns "" for no lattice.
 */
function MLRVaneRuleText( lattice, trimDeg )
{
   if ( lattice === undefined || lattice === null )
      return "";
   const trim = (trimDeg !== undefined && trimDeg !== null) ? trimDeg : 0;
   const Deg = ( a, digits ) => ((((a + trim) % 180) + 180) % 180).toFixed( digits ) + "\u00B0";
   const Both = ( list, digits ) => list.map( a => Deg( a, digits ) ).join( " and " );
   const rule = (lattice.vaneRule !== undefined) ? lattice.vaneRule : null;
   const few = (rule !== null && rule.few !== undefined) ? rule.few : null;
   const vanes = lattice.vanes;
   if ( vanes !== undefined && vanes !== null && vanes.mode !== "mask" )
   {
      // D293: a profile's vanes that this image does not show
      if ( vanes.assumed === true )
         return "Vane shadows drawn from the telescope profile at " + Both( vanes.anglesDeg, 1 ) + ", not measured in this image" +
                ((rule !== null && ((rule.refused || rule).reason === "edges wider than twice the vane")) ?
                    ": its reflections have soft edges, as when frames taken with the camera turned (a rotator, a meridian flip) " +
                    "are stacked together, and the shadows are blurred with them." :
                    ": no clear dark lines show in its reflections.") +
                " They are drawn soft, at the usual strength. Vane angle turns them to match the image, Vane shadows sets " +
                "how dark they are, and 0 turns them off.";
      if ( few !== null && few.passed === true )
      {
         const seen = (few.seen !== undefined) ? few.seen : [ MLR_VANE_FEW_MIN_DISCS, MLR_VANE_FEW_MIN_DISCS ];
         return "Vane shadows at " + Both( vanes.anglesDeg, 1 ) + MLRVaneShiftText( vanes, lattice.discRadius ) + ", " +
                ((seen[0] === seen[1]) ? "each seen in " + seen[0] : "seen in " + seen[0] + " and " + seen[1]) + " of the " +
                few.discs + " reflections in view. With so few in view, check them in the preview: Vane shadows at 0 " +
                "turns them off.";
      }
      return "Vane shadows at " + Both( vanes.anglesDeg, 1 ) +
             ((vanes.source === "found") ? " (found in the reflections)" : " (telescope profile)") +
             MLRVaneShiftText( vanes, lattice.discRadius ) + ".";
   }
   // D286: the way out when the user sees what the search does not
   const HAND = " If you can see them, tick Draw vanes by hand (step 3, Vanes).";
   if ( lattice.copies !== undefined && lattice.copies !== null && lattice.copies.length > 0 )
      return "Vane shadows are not looked for in a pattern drawn as two copies." + HAND;
   if ( !(lattice.epsilon > 0) )
      return "This pattern's reflections have no central hole (a refractor), so there are no vane shadows to look for.";
   if ( rule === null )
      return "No vane shadows were found on this image." + HAND;
   const scan = (rule.scan !== undefined) ? rule.scan : null;
   let pointer = true;
   let t = "";
   // D290: a profile's vanes refused for the pattern's soft edges are said to
   // be blurred, not absent. D292: what blurs them is a master of frames
   // taken with the camera at two angles (a rotator, a meridian flip) or of
   // a pattern that drifted: the reflections, and the shadows in them, do
   // not line up
   if ( rule.refused !== undefined && rule.refused !== null )
      t = (rule.refused.reason === "edges wider than twice the vane") ?
          "The telescope profile's vanes (" + Both( rule.refused.anglesDeg, 0 ) + ") are too blurred in this image to measure: " +
          "its reflections have soft edges, as when frames taken with the camera turned (a rotator, a meridian flip) are " +
          "stacked together. " :
          "The telescope profile's vane angles (" + Both( rule.refused.anglesDeg, 0 ) + ") do not show in this image. ";
   const need = (few !== null) ? MLR_VANE_FEW_MIN_DISCS : MLR_VANE_MIN_DISCS;
   const tried = (rule.tried !== undefined && rule.tried !== null) ? rule.tried : null;
   const Seen = list => (list.length === 1) ? "A dark line at " + Both( list, 0 ) + " was seen" :
                                              "Dark lines at " + Both( list, 0 ) + " were seen";
   if ( few !== null && few.cross !== null && few.passed !== true )
   {
      // the few rule's cross, refused by its gate
      const lines = Seen( few.cross );
      if ( !(few.z >= MLR_FIT_VANE_FEW_Z) )
         t += lines + ", but they are too faint to be sure of (" + few.z.toFixed( 1 ) + "\u03C3, and " + MLR_FIT_VANE_FEW_Z +
              "\u03C3 are needed with so few reflections).";
      else if ( !few.alone.every( z => z >= MLR_FIT_VANE_DEPTH_Z ) )
      {
         const k = (few.alone[0] >= MLR_FIT_VANE_DEPTH_Z) ? 1 : 0;
         t += lines + ", but the one at " + Deg( few.cross[k], 0 ) + " is too faint on its own to be sure of (" +
              few.alone[k].toFixed( 1 ) + "\u03C3; " + MLR_FIT_VANE_DEPTH_Z + "\u03C3 are needed).";
      }
      else if ( !(few.depth < MLR_FIT_VANE_FEW_DEPTH_MAX) )
         t += lines + ", but their depth could not be measured (it ran to its limit), so they were not taken for vane shadows.";
      else
      {
         t += lines + ", but this pattern's edges are too soft to draw shadows that thin.";
         pointer = false;
      }
   }
   else if ( rule.reason === "edges wider than twice the vane" && tried !== null )
   {
      t += Seen( tried ) + ", but this pattern's edges are too soft to draw shadows that thin.";
      pointer = false;
   }
   else if ( rule.reason === "depth below 3 sigma" && tried !== null )
      t += Seen( tried ) + ", but " + ((tried.length === 1) ? "it is" : "they are") + " too faint to be sure of (" +
           rule.z.toFixed( 1 ) + "\u03C3; " + MLR_FIT_VANE_DEPTH_Z + "\u03C3 are needed).";
   else if ( scan !== null && scan.triple === true && scan.lines.length === 0 )
   {
      t += "Three vane shadows 120\u00B0 apart were found. Three-vane spiders are not drawn yet.";
      pointer = false;
   }
   else if ( scan !== null && scan.discs < need )
      t += "Too few reflections are in view to look for vane shadows (" + scan.discs + "; at least " + need + " are needed).";
   else if ( few !== null && few.code === "line" )
      t += MLRVaneRuleTextLine( few );
   else if ( few !== null && few.code === "notRight" )
      t += "Dark lines show in " + MLR_VANE_FEW_MIN_DISCS + " or more reflections, but no two of them cross at right " +
           "angles, so they were not taken for vane shadows.";
   else if ( scan !== null || t === "" )
      t += "No vane shadows were found: no dark line shows across " + ((need === 2) ? "two" : "three") +
           " or more of the reflections.";
   else
      t = t.trim();
   if ( pointer )
   {
      if ( lattice.marked !== true && few === null && scan !== null && scan.discs <= MLR_VANE_FEW_DISCS )
         t += " Press Fit from here (Geometry) to look again with the rule for few reflections.";
   }
   // (two lines through the middle cannot draw three vanes)
   return (scan !== null && scan.triple === true && scan.lines.length === 0) ? t : t + HAND;
}

/*
 * M11j: the sentence of a few rule that found one line and nothing across
 * it (few: the vane rule's few record).
 */
function MLRVaneRuleTextLine( few )
{
   const l = few.line;
   if ( l === undefined || l === null )
      return "A dark line shows in " + MLR_VANE_FEW_MIN_DISCS + " or more reflections, but no second line across it, so it " +
             "was not taken for a vane shadow.";
   return "A dark line at " + ((((l.deg % 180) + 180) % 180).toFixed( 0 )) + "\u00B0 shows in " + l.seen + " reflections, but no " +
          "second line across it, so it was not taken for a vane shadow.";
}

/*
 * The in-frame share of the disc of order (m, n): pupil samples (golden
 * angle, equal areas over the annulus) mapped by the plate map; 0 when the
 * order does not propagate.
 */
function MLRLatticeOrderFrameShare( geometry, star, m, n, width, height )
{
   const d = MLROrderDirection( m, n, geometry.s, star.a0 || 0, star.b0 || 0, geometry.phi );
   if ( !d.propagates )
      return 0;
   const NA = geometry.latticeNA;
   const e2 = geometry.epsilon*geometry.epsilon;
   const count = 256;
   let inside = 0;
   for ( let k = 0; k < count; ++k )
   {
      const rho = Math.sqrt( e2 + (1 - e2)*(k + 0.5)/count );
      const th = k*2.399963229728653;
      const a = d.a + NA*rho*Math.cos( th );
      const b = d.b + NA*rho*Math.sin( th );
      const g2 = 1 - a*a - b*b;
      if ( !(g2 > 0) )
         continue;
      const f = geometry.K/Math.sqrt( g2 );
      const x = star.x + f*a;
      const y = star.y + f*b;
      if ( x >= -0.5 && y >= -0.5 && x <= width - 0.5 && y <= height - 0.5 )
         ++inside;
   }
   return inside/count;
}

/*
 * Step 6 of design section 7.6: the reflector-tilt term f of section 4.7.
 *
 * - A measured split comes first: problem.tiltMeasured { x, y, from }
 *   (alpha_r in rad: the field map's t_f/K, or a flip pair's half
 *   separation over K): the state takes tiltVector, and f is reported as
 *   the projection of alpha_r on alpha = (cp - xa)/K.
 * - Else f is fitted on [0, 1] when the gate passes: (i) the ladder axis is
 *   tied to a measured star (axisMeasured; not a free source); (ii) a class
 *   beyond the first orders detected at 3 sigma has both members of a +/-
 *   pair, (m,n) and (-m,-n), with at least MLR_FIT_TILT_PAIR_AREA of a disc
 *   in the frame, at a radius where K |alpha| t^2 >= tiltTermMinPx (3 px).
 *   The share is 0.25 of a disc: the rule by which the fit counts a class
 *   as measurable at all (MLR_FIT_MIN_CLASS_AREA); the design's "half a
 *   disc" would exclude the contributed H-alpha diagonals, with 0.50 and
 *   0.36 of a disc in the frame, where R12 measures f 0.94 +/- 0.18;
 *   (iii) the image does not mix sky orientations and no copies were
 *   accepted without a flip pair. Two refinements of the repeat parameters
 *   from the same state with the same budget, f free and f = 0, give F; f
 *   is used at F >= 9, with the profile sigma (the others refined again at
 *   f +/- 0.15 on half the budget).
 * - Otherwise f = 0 exactly; the would-be value is reported, and widenPx =
 *   K |alpha| t^2/2 at the outermost detected class is the most the
 *   unmodelled term can move an order (the stated uncertainty widens by it).
 *
 * Returns { state, value, sigma, F, used, from, vector, gate, widenPx,
 *           tiltPart, fieldPart }.
 */
function MLRLatticeTiltShare( problem, level, image, start, spec )
{
   MLRHeartbeat( "tilt" );
   const gs = MLRLatticeStateGeometry( start, problem.star.x, problem.star.y );
   const star = gs.star;
   const K = start.K;
   const ox = start.cx - star.x;
   const oy = start.cy - star.y;
   const ax = ox/K;
   const ay = oy/K;
   const alpha = Math.hypot( ax, ay );
   const out = { state: Object.assign( {}, start, { tiltShare: 0 } ), value: NaN, sigma: NaN, F: NaN, used: false,
                 from: "none", vector: null, gate: null, widenPx: 0, tiltPart: null, fieldPart: null };
   const measured = problem.tiltMeasured;
   if ( measured !== null && measured !== undefined && (measured.x !== 0 || measured.y !== 0) )
   {
      out.state = Object.assign( {}, start, { tiltShare: 0, tiltVector: { x: measured.x, y: measured.y } } );
      out.used = true;
      out.from = measured.from || "measured";
      out.vector = { x: measured.x, y: measured.y };
      out.value = (alpha > 0) ? (measured.x*ax + measured.y*ay)/(alpha*alpha) : NaN;
      out.tiltPart = { x: K*measured.x, y: K*measured.y };
      out.fieldPart = { x: ox - K*measured.x, y: oy - K*measured.y };
      return out;
   }
   // the gate
   const basis = MLRLatticeBasis( level, start, problem );
   const sol = MLRLatticeRobustSolve( level, image.values, image.weights, basis.images ).solution;
   const pairs = [];
   let tOuter = 0;
   for ( let j = 0; j < basis.classes.length && j < sol.x.length; ++j )
   {
      const cl = basis.classes[j];
      if ( !(sol.x[j] > 0 && sol.x[j] >= 3*sol.sigma[j]) )
         continue;
      const s2 = (cl.i*cl.i + cl.j*cl.j)*start.s*start.s;
      const t = (s2 < 1) ? Math.sqrt( s2/(1 - s2) ) : 0;
      tOuter = Math.max( tOuter, t );
      if ( cl.i === 1 && cl.j === 0 )
         continue;
      const lever = K*alpha*t*t;
      for ( const o of cl.orders )
      {
         const m = o[0];
         const n = o[1];
         if ( m < 0 || (m === 0 && n < 0) )
            continue;
         const a = MLRLatticeOrderFrameShare( gs.geometry, star, m, n, problem.fullWidth, problem.fullHeight );
         const b = MLRLatticeOrderFrameShare( gs.geometry, star, -m, -n, problem.fullWidth, problem.fullHeight );
         pairs.push( { m, n, shares: [ a, b ], leverPx: lever,
                       ok: a >= MLR_FIT_TILT_PAIR_AREA && b >= MLR_FIT_TILT_PAIR_AREA && lever >= problem.tiltTermMinPx } );
      }
   }
   out.widenPx = K*alpha*tOuter*tOuter/2;
   const flags = problem.imageFlags;
   const mixed = flags !== null && flags !== undefined && (flags.mixedOrientations === true || flags.mixedPierSides === true);
   const copies = start.copies !== undefined && start.copies !== null && start.copies.length > 0;
   const gate = { axis: problem.axisMeasured && !problem.fitSource, pair: pairs.some( q => q.ok ), mixed, copies,
                  pairs, pairArea: MLR_FIT_TILT_PAIR_AREA, passed: false, reason: "" };
   if ( !gate.axis )
      gate.reason = "the ladder axis is not tied to a measured star";
   else if ( !gate.pair )
      gate.reason = "no +/- pair beyond the first orders in the frame with a lever of " + problem.tiltTermMinPx + " px";
   else if ( mixed )
      gate.reason = "the image mixes sky orientations";
   else if ( copies )
      gate.reason = "lattice copies without a flip pair";
   gate.passed = gate.reason === "";
   out.gate = gate;
   if ( !gate.passed )
      return out;
   // f free against f = 0, from the same start with the same budget
   const specF = { names: spec.names.concat( [ "tiltShare" ] ), M: spec.M };
   const s0 = Object.assign( {}, start, { tiltShare: 0 } );
   const free = MLRLatticeRefineStage( problem, level, image, s0, specF, MLR_FIT_TILT_EVALUATIONS, false );
   const held = MLRLatticeRefineStage( problem, level, image, s0, spec, MLR_FIT_TILT_EVALUATIONS, false );
   const sigma2 = held.rss0/Math.max( 1, held.sumW );
   const F = (held.rss - free.rss)/sigma2;
   const f = (free.state.tiltShare > 0) ? free.state.tiltShare : 0;
   out.value = f;
   out.F = F;
   // the profile sigma: the others refined again at f +/- h (one-sided at a
   // bound), a parabola through the three points
   const h = MLR_FIT_TILT_PROFILE_STEP;
   const fs = (f - h < 0) ? [ f, f + h, f + 2*h ] : ((f + h > 1) ? [ f - 2*h, f - h, f ] : [ f - h, f, f + h ]);
   const rs = fs.map( v => (v === f) ? free.rss :
      MLRLatticeRefineStage( problem, level, image, Object.assign( {}, free.state, { tiltShare: v } ), spec,
                             Math.round( MLR_FIT_TILT_EVALUATIONS/2 ), false ).rss );
   let curvature = 2*((rs[2] - rs[1])/(fs[2] - fs[1]) - (rs[1] - rs[0])/(fs[1] - fs[0]))/(fs[2] - fs[0]);
   out.sigmaFrom = "profile";
   if ( !(curvature > 0) )
   {
      // a profile that the short refinements leave flat or concave: the
      // curvature with the other parameters held (as for kappa), a lower
      // bound on the uncertainty
      const basisF = MLRLatticeBasis( level, free.state, problem );
      const sysF = MLRLatticeRobustSolve( level, image.values, image.weights, basisF.images ).sys;
      const Raw = v => MLRLatticeSolveSystem( sysF, MLRLatticeBasis( level, Object.assign( {}, free.state, { tiltShare: v } ),
                                                                     problem ).images, { covariance: false } ).rss;
      const r0 = Raw( fs[0] );
      const r1 = Raw( fs[1] );
      const r2 = Raw( fs[2] );
      curvature = 2*((r2 - r1)/(fs[2] - fs[1]) - (r1 - r0)/(fs[1] - fs[0]))/(fs[2] - fs[0]);
      out.sigmaFrom = "held";
   }
   out.sigma = (curvature > 0) ? Math.sqrt( 2*sigma2/curvature ) : Infinity;
   if ( F >= MLR_FIT_PROFILE_F && f > 0 )
   {
      out.used = true;
      out.from = "fit";
      out.state = free.state;
      out.vector = { x: f*ax, y: f*ay };
      out.tiltPart = { x: f*ox, y: f*oy };
      out.fieldPart = { x: (1 - f)*ox, y: (1 - f)*oy };
      out.widenPx = 0;
   }
   else
      out.state = Object.assign( {}, held.state, { tiltShare: 0 } );
   return out;
}

/*
 * The test of the pattern distortion kappa of design section 4.2, fitted
 * (owner's ruling on design question 5, M9) by MLRLatticeRefine(): a second
 * fine Nelder-Mead stage with kappa among the parameters, minimising RSS
 * plus a Gaussian prior kappa^2/0.1^2 in noise units, so kappa stays near 0
 * where the data do not constrain it (only first orders visible). Here, on
 * the 2 bF grid with the robust weights of the kappa state: its uncertainty
 * from the curvature of the penalised objective (the other parameters
 * held), and the gain over the state refined with kappa 0 (heldState).
 * The fitted value is used (the lattice's kappa) only
 * when design 4.2's gate passes: order classes at three or more distinct
 * radii detected at 3 sigma, and the fit lowers the unpenalised residual at
 * F >= 9; otherwise kappa stays 0 and the fit is reported as a diagnostic.
 * Returns { kappa, sigma, gain (F), radii (distinct radii detected), used,
 *           prior }.
 */
function MLRLatticeKappa( problem, level, image, state, heldState )
{
   const basis0 = MLRLatticeBasis( level, state, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
   const sys = robust.sys;
   const rss0 = Math.max( robust.solution.rss, 1e-300 );
   const sigma2 = 1/Math.max( 1, sys.sumW );          // RSS/rss0 units, as for the class gradients
   const prior = MLR_FIT_KAPPA_PRIOR;
   const Raw = k => MLRLatticeObjective( problem, sys, Object.assign( {}, state, { kappa: k } ), rss0 );
   const Penalised = k => Raw( k ) + sigma2*(k/prior)*(k/prior);
   const k = state.kappa || 0;
   // the uncertainty from the curvature of the penalised objective, the
   // other parameters held
   const h = 0.02;
   const curvature = (Penalised( k + h ) - 2*Penalised( k ) + Penalised( k - h ))/(h*h);
   const sigma = (curvature > 0) ? Math.sqrt( 2*sigma2/curvature ) : Infinity;
   // the gain of kappa itself: the same state with kappa 0, on the same
   // system (the second stage also re-optimises the other parameters, which
   // must not count; heldState is kept for the report)
   const gain = (Raw( 0 ) - Raw( k ))/sigma2;
   void heldState;
   // distinct ladder radii among the classes detected at 3 sigma
   const sol = robust.solution;
   const radii = new Set();
   for ( let j = 0; j < basis0.classes.length && j < sol.x.length; ++j )
      if ( sol.x[j] > 0 && sol.x[j] >= 3*sol.sigma[j] )
      {
         const cl = basis0.classes[j];
         radii.add( (cl.i*cl.i + cl.j*cl.j).toString() );
      }
   const used = radii.size >= 3 && gain >= MLR_FIT_KAPPA_F;
   return { kappa: k, sigma, gain, radii: radii.size, used, prior };
}

// ----------------------------------------------------------------------------
// The kappa rule of design revision 8.1 with R13's gate (M9b)
// ----------------------------------------------------------------------------

/*
 * The share of the disc of order (m,n) of a state geometry that lands in the
 * frame: the fraction of pupil samples (an even grid in direction cosines,
 * MLR_FIT_PUPIL_SAMPLES per pupil radius, the hole left out) whose plate-map
 * image lies in [-0.5, W - 0.5] x [-0.5, H - 0.5]. kappa is ignored: it moves
 * a disc by a few pixels, which does not change "half a disc" (design 4.2
 * rule 3, 4.7 gate (ii)).
 */
function MLRLatticeOrderInFrame( problem, gs, m, n )
{
   const g = gs.geometry;
   const st = gs.star;
   const d = MLROrderDirection( m, n, g.s, st.a0, st.b0, g.phi );
   if ( !d.propagates )
      return 0;
   const NA = (g.latticeNA > 0) ? g.latticeNA : g.NA;
   const eps2 = (g.epsilon > 0) ? g.epsilon*g.epsilon : 0;
   const ns = MLR_FIT_PUPIL_SAMPLES;
   const x1 = problem.fullWidth - 0.5;
   const y1 = problem.fullHeight - 0.5;
   let inside = 0;
   let count = 0;
   for ( let j = -ns; j <= ns; ++j )
      for ( let i = -ns; i <= ns; ++i )
      {
         const u = i/ns;
         const v = j/ns;
         const r2 = u*u + v*v;
         if ( r2 > 1 || r2 < eps2 )
            continue;
         ++count;
         const a = d.a + NA*u;
         const b = d.b + NA*v;
         const q = 1 - a*a - b*b;
         if ( !(q > 0) )
            continue;
         const f = g.K/Math.sqrt( q );
         const x = st.x + f*a;
         const y = st.y + f*b;
         if ( x >= -0.5 && y >= -0.5 && x <= x1 && y <= y1 )
            ++inside;
      }
   return (count > 0) ? inside/count : 0;
}

/*
 * The redundancy gate of design 4.2 rule 3 (revision 8, narrowband) and the
 * one-sided test of 4.7, from a solve at a state: the distinct ladder radii
 * (i^2 + j^2 of the order classes) detected at 3 sigma; the gate passes when
 * there are at least MLR_FIT_KAPPA_RADII of them and one beyond the smallest
 * has at least two orders with half a disc in the frame. oneSided: no order
 * of the outermost detected radius has itself and its opposite (-m, -n) half
 * in the frame. Returns { radii: [ i^2 + j^2 ], passed, qualifying,
 * outer: { i, j, key, pairs, halfOrders }, oneSided }.
 */
function MLRLatticeKappaGate( problem, gs, classes, solution )
{
   const detected = [];
   for ( let j = 0; j < classes.length && j < solution.x.length; ++j )
      if ( solution.x[j] > 0 && solution.x[j] >= 3*solution.sigma[j] )
         detected.push( classes[j] );
   const keys = Array.from( new Set( detected.map( c => c.i*c.i + c.j*c.j ) ) ).sort( ( a, b ) => a - b );
   const share = new Map();
   function Share( m, n )
   {
      const key = m + "," + n;
      if ( !share.has( key ) )
         share.set( key, MLRLatticeOrderInFrame( problem, gs, m, n ) );
      return share.get( key );
   }
   const halfOrders = new Map();
   for ( const c of detected )
   {
      const key = c.i*c.i + c.j*c.j;
      let count = halfOrders.get( key ) || 0;
      for ( const o of c.orders )
         if ( Share( o[0], o[1] ) >= MLR_FIT_KAPPA_HALF_DISC )
            ++count;
      halfOrders.set( key, count );
   }
   let qualifying = -1;
   for ( let k = 1; k < keys.length; ++k )
      if ( (halfOrders.get( keys[k] ) || 0) >= 2 )
         qualifying = keys[k];
   const passed = keys.length >= MLR_FIT_KAPPA_RADII && qualifying > 0;
   let outer = null;
   let oneSided = false;
   if ( keys.length > 0 )
   {
      const key = keys[keys.length - 1];
      let pairs = 0;
      let cls = null;
      for ( const c of detected )
         if ( c.i*c.i + c.j*c.j === key )
         {
            cls = c;
            for ( const o of c.orders )
               if ( Share( o[0], o[1] ) >= MLR_FIT_KAPPA_HALF_DISC && Share( -o[0], -o[1] ) >= MLR_FIT_KAPPA_HALF_DISC )
                  ++pairs;
         }
      outer = { i: cls.i, j: cls.j, key, pairs: pairs/2, halfOrders: halfOrders.get( key ) || 0 };
      oneSided = key > 1 && pairs === 0;
   }
   return { radii: keys, passed, qualifying, outer, oneSided };
}

/*
 * The Nelder-Mead step of each refinement parameter (the table of
 * MLRLatticeRefineStage()), for the profile of the kappa rule.
 */
function MLRLatticeKappaSteps( spec, state, F )
{
   return spec.names.map( name =>
   {
      switch ( name )
      {
      case "X1":
         return 0.004*MLRLadderRadius( state.K, state.s, 1 );
      case "XM":
         return 0.003*MLRLadderRadius( state.K, state.s, spec.M );
      case "K":
         return 0.005*state.K;
      case "s":
         return 0.003*state.s;
      case "discRatio":
      case "epsilon":
         return 0.02;
      case "band":
         return 0.01;
      case "cx":
      case "cy":
         return 0.5*F;
      case "sx":
      case "sy":
         return 2*F;
      case "phi":
         return 0.002;
      default:
         return 0.02;
      }
   } );
}

/*
 * The penalised objective (RSS/rss0 plus the kappa prior) at kappa, the
 * other refinement parameters of spec re-optimised from state by a short
 * Nelder-Mead on the system sys: one point of the profile of design 4.2
 * rule 6. Returns { f, state }.
 */
function MLRLatticeKappaProfileAt( problem, sys, rss0, spec, state, kappa, budget )
{
   const from = Object.assign( {}, state, { kappa } );
   problem.kappaActive = true;
   let best = { f: MLRLatticeObjective( problem, sys, from, rss0 ), state: from };
   if ( spec.names.length > 0 && budget > spec.names.length + 1 )
   {
      const x0 = MLRLatticeStateVector( problem, spec, from );
      const steps = MLRLatticeKappaSteps( spec, from, sys.level.grid.factor );
      const nm = MLRNelderMeadMinimize( u =>
      {
         const v = new Float64Array( u.length );
         for ( let k = 0; k < u.length; ++k )
            v[k] = x0[k] + u[k]*steps[k];
         return MLRLatticeObjective( problem, sys, MLRLatticeVectorState( problem, spec, from, v, from ), rss0 );
      }, new Float64Array( spec.names.length ), { step: 1, maxEvaluations: budget, fTolerance: 1e-9, xTolerance: 2e-3 } );
      if ( nm.fx < best.f )
      {
         const v = new Float64Array( nm.x.length );
         for ( let k = 0; k < v.length; ++k )
            v[k] = x0[k] + nm.x[k]*steps[k];
         const st = MLRLatticeVectorState( problem, spec, from, v, from );
         if ( st !== null )
            best = { f: nm.fx, state: st };
      }
   }
   problem.kappaActive = false;
   return best;
}

/*
 * A Nelder-Mead of the parameters of spec from start on the fixed system
 * sys (weights held), in two rounds (the second restarts the simplex), with
 * the kappa prior when withKappa (kappa then among the parameters).
 * Returns { state, f (the minimised objective), rss (RSS/rss0, no prior) }.
 */
function MLRLatticeKappaMinimize( problem, sys, rss0, spec, start, budget, withKappa )
{
   const names = withKappa ? { names: spec.names.concat( [ "kappa" ] ), M: spec.M } : spec;
   let state = start;
   let used = 0;
   problem.kappaActive = withKappa;
   for ( let round = 0; round < 2; ++round )
   {
      const allowed = (round === 0) ? Math.round( 0.6*budget ) : budget - used;
      if ( !(names.names.length > 0 && allowed > names.names.length + 1) )
         break;
      const from = state;
      const x0 = MLRLatticeStateVector( problem, names, from );
      const steps = MLRLatticeKappaSteps( names, from, sys.level.grid.factor );
      const nm = MLRNelderMeadMinimize( u =>
      {
         const v = new Float64Array( u.length );
         for ( let k = 0; k < u.length; ++k )
            v[k] = x0[k] + u[k]*steps[k];
         return MLRLatticeObjective( problem, sys, MLRLatticeVectorState( problem, names, from, v, from ), rss0 );
      }, new Float64Array( names.names.length ), { step: 1, maxEvaluations: allowed, fTolerance: 1e-9, xTolerance: 2e-3 } );
      used += nm.evaluations;
      const v = new Float64Array( nm.x.length );
      for ( let k = 0; k < v.length; ++k )
         v[k] = x0[k] + nm.x[k]*steps[k];
      const st = MLRLatticeVectorState( problem, names, from, v, from );
      if ( st !== null )
         state = st;
   }
   const f = MLRLatticeObjective( problem, sys, state, rss0 );
   problem.kappaActive = false;
   const rss = MLRLatticeObjective( problem, sys, state, rss0 );
   return { state, f, rss };
}

/*
 * The pattern distortion kappa by the rule of design revision 8.1 (section
 * 4.2, rules 1 to 7, and 4.7) with R13's gate (docs/research/13 section 5,
 * item 1): with the grating sine s fitted (broadband, or no known lambda),
 * dX/ds = (K/s)(t + t^3) is a combination of dX/dK and dX/dkappa, so kappa
 * cannot be identified at any number of radii: it is exactly 0, and K and s
 * are effective. With s held at lambda/p (narrowband):
 *
 *  1. the redundancy gate (MLRLatticeKappaGate()): two distinct radii at
 *     3 sigma, the outer with two orders half in the frame;
 *  2. two refinements from the same start (the refined state with kappa 0)
 *     with the same budget and the same robust weights: one with kappa held
 *     at 0, one with kappa free under the prior ( kappa/kappaPrior )^2 in
 *     chi^2 units (kappaPrior 0.15);
 *  3. the profile F = ( RSS_held - RSS_free )/sigma^2, used at F >= 9;
 *  4. the uncertainty from the profile: the penalised objective at
 *     kappa +/- 0.02 with the other parameters re-optimised; widened, when
 *     the outermost detected radius has no +/- pair in the frame (oneSided),
 *     by the kappa a reflector tilt can pose as, |alpha| t/(2 (t^2 - t1^2));
 *  5. otherwise kappa = 0 exactly; the free value is reported.
 *
 * The report adds the glass prediction -c q (c = (n^2 - 1)/(2 n^2), q the
 * glass share of the air-equivalent height; narrowband, problem.glass), the
 * flag on a positive kappa on data neither registered nor warped, the
 * reference value of equal steps of angle (-1/6, R13), and for broadband the
 * kappa implied by s_fit and a known wavelength, ( ( s_fit p/lambda )^2 - 1 )/2.
 *
 * image: { values, weights } at the 2 bF grid; start: the refined state;
 * spec: its refinement parameters (without kappa).
 * Returns { state (the final state, kappaFit set), kappaFit }.
 */
function MLRLatticeKappaRule( problem, image, start, spec )
{
   MLRHeartbeat( "kappa" );
   const level = problem.levels.refine;
   const prior = problem.kappaPriorWidth;
   const base = Object.assign( {}, start, { kappa: 0 } );
   const sFitted = !(problem.sFixed > 0);
   const fit = {
      value: 0, kappa: 0, sigma: NaN, F: NaN, gain: NaN, radii: 0, used: false, prior, rule: "rev8.1",
      sFitted, gate: null, oneSided: false, widening: 0, glass: null, implied: NaN,
      referenceEqualAngle: MLR_FIT_KAPPA_EQUAL_ANGLE, positive: false, evaluations: 0, note: ""
   };
   const Done = ( state ) =>
   {
      fit.kappa = fit.value;
      fit.gain = fit.F;
      return { state: Object.assign( {}, state, { kappaFit: fit } ), kappaFit: fit };
   };
   if ( sFitted )
   {
      // R13: K and s already carry any distortion (s_fit = s sqrt( 1 + 2 kappa )),
      // provided the refinement reaches them. Its robust weights were made at
      // its start, where outer discs that a plane map misplaces are
      // down-weighted, so it stops part of the way (window scene with kappa
      // -0.09: s_fit/s 0.949 where 0.9055 places every disc). One more stage
      // per pass with the weights made again at the result (an IRLS
      // iteration, choice made in M9b), until s settles.
      let state = base;
      for ( let pass = 0; pass < MLR_FIT_KAPPA_REWEIGHT_PASSES; ++pass )
      {
         const again = MLRLatticeRefineStage( problem, level, image, state, spec,
                                              Math.max( 60, Math.round( problem.maxEvaluations/2 ) ), false ).state;
         const moved = Math.abs( again.s/state.s - 1 );
         state = Object.assign( {}, again, { kappa: 0 } );
         if ( moved < MLR_FIT_KAPPA_REWEIGHT_SETTLED )
            break;
      }
      if ( problem.lambdaUm > 0 && problem.pitchUm > 0 )
      {
         const r = state.s*problem.pitchUm/problem.lambdaUm;
         fit.implied = (r*r - 1)/2;
      }
      fit.note = "s fitted: kappa is not identifiable with s (R13); kappa 0, K and s effective";
      return Done( state );
   }

   // detection and the gate at the refined state
   const gs = MLRLatticeStateGeometry( base, problem.star.x, problem.star.y );
   const basis0 = MLRLatticeBasis( level, base, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
   const gate = MLRLatticeKappaGate( problem, gs, basis0.classes, robust.solution );
   fit.gate = gate;
   fit.radii = gate.radii.length;
   fit.oneSided = gate.oneSided;

   // the glass prediction (narrowband; design 4.7)
   if ( problem.glass !== null && problem.sImgUm > 0 )
   {
      const list = Array.isArray( problem.glass ) ? problem.glass : [ problem.glass ];
      const h = MLRHeightFromPlateConstant( base.K, problem.sImgUm );
      let kg = 0;
      let q = 0;
      for ( const gl of list )
         if ( gl !== null && gl.thicknessMm > 0 && gl.index > 1 )
         {
            const qi = gl.thicknessMm/gl.index/h;
            kg -= (gl.index*gl.index - 1)/(2*gl.index*gl.index)*qi;
            q += qi;
         }
      if ( q > 0 )
         fit.glass = { kappa: kg, q };
   }

   // The free refinement (the would-be value is reported in any case): one
   // stage of the refinement with kappa added, from the refined state.
   const budget = Math.max( 60, Math.round( problem.maxEvaluations/2 ) );
   const specK = { names: spec.names.concat( [ "kappa" ] ), M: spec.M };
   const e0 = problem.evaluations;
   // the class gradients stay as refined (they are refitted in the stages
   // of MLRLatticeRefine() before this; held here on both sides, for cost)
   const fitGradient = problem.fitGradient;
   problem.fitGradient = false;
   problem.kappaActive = true;
   const first = MLRLatticeRefineStage( problem, level, image, base, specK, budget, false );
   problem.kappaActive = false;
   problem.fitGradient = fitGradient;
   fit.value = first.state.kappa || 0;
   if ( !gate.passed )
   {
      fit.evaluations = problem.evaluations - e0;
      fit.note = "kappa not used: the gate needs " + MLR_FIT_KAPPA_RADII + " distinct radii at 3 sigma, the outer " +
                 "with two orders half in the frame (" + gate.radii.length + " radii)";
      return Done( base );
   }
   // The robust weights again, at the free stage's result (choice made in
   // M9b): weights computed at kappa 0 down-weight the very pixels where the
   // outer discs disagree with the plane map, which is the evidence for
   // kappa (on a matched scene M9's fit stopped at 0.75 to 0.85 of the
   // planted kappa; with the weights of the kappa model, at 0.96). Every
   // comparison below is made on this one system.
   const reweighted = MLRLatticeRobustSolve( level, image.values, image.weights,
                                             MLRLatticeBasis( level, first.state, problem ).images );
   const sysK = reweighted.sys;
   const rssK = Math.max( reweighted.solution.rss, 1e-300 );
   const sigmaK = 1/Math.max( 1, sysK.sumW );
   // The same start (the refined state, kappa 0) and the same effort on
   // both sides: a refinement stage, then a simplex on the reweighted
   // system; kappa held at 0 on one side, free under its prior on the other.
   const budget2 = Math.max( 60, Math.round( problem.maxEvaluations/4 ) );
   problem.fitGradient = false;
   const held1 = MLRLatticeRefineStage( problem, level, image, base, spec, budget, false );
   problem.fitGradient = fitGradient;
   const held = MLRLatticeKappaMinimize( problem, sysK, rssK, spec, Object.assign( {}, held1.state, { kappa: 0 } ), budget2, false );
   const free = MLRLatticeKappaMinimize( problem, sysK, rssK, spec, first.state, budget2, true );
   fit.F = (held.rss - free.rss)/sigmaK;
   // The estimate is the minimum of the profile (rule 6: the other
   // parameters re-optimised at each kappa), reached from the better of the
   // two free results by Newton steps on the profile; the uncertainty is
   // the profile's curvature there.
   const h = MLR_FIT_KAPPA_PROFILE_STEP;
   problem.kappaActive = true;
   const fFirst = MLRLatticeObjective( problem, sysK, first.state, rssK );
   problem.kappaActive = false;
   let cur = (fFirst < free.f) ? { k: first.state.kappa || 0, f: fFirst, state: first.state } :
                                 { k: free.state.kappa || 0, f: free.f, state: free.state };
   const P = k => MLRLatticeKappaProfileAt( problem, sysK, rssK, spec, cur.state, k, MLR_FIT_KAPPA_PROFILE_EVALUATIONS );
   let curvature = NaN;
   fit.profile = [];
   for ( let it = 0; it < MLR_FIT_KAPPA_PROFILE_ITERATIONS; ++it )
   {
      const plus = P( cur.k + h );
      const minus = P( cur.k - h );
      curvature = (plus.f - 2*cur.f + minus.f)/(h*h);
      fit.profile.push( [ cur.k, cur.f, plus.f, minus.f ] );
      let next = cur;
      if ( plus.f < next.f )
         next = { k: cur.k + h, f: plus.f, state: plus.state };
      if ( minus.f < next.f )
         next = { k: cur.k - h, f: minus.f, state: minus.state };
      if ( curvature > 0 )
      {
         let kv = cur.k - h*(plus.f - minus.f)/(2*curvature*h*h);
         kv = Math.min( Math.max( kv, cur.k - 3*h ), cur.k + 3*h );
         kv = Math.min( Math.max( kv, -MLR_FIT_KAPPA_MAX ), MLR_FIT_KAPPA_MAX );
         if ( Math.abs( kv - cur.k ) > 1e-4 )
         {
            const pv = P( kv );
            if ( pv.f < next.f )
               next = { k: kv, f: pv.f, state: pv.state };
         }
      }
      if ( next === cur )
         break;
      cur = next;
   }
   fit.value = cur.k;
   fit.sigmaProfile = (curvature > 0) ? Math.sqrt( 2*sigmaK/curvature ) : Infinity;
   fit.sigma = fit.sigmaProfile;
   if ( gate.oneSided && gate.outer !== null )
   {
      // design 4.7: the kappa a reflector tilt can pose as on a one-sided class
      const s = base.s;
      const r2 = gate.outer.key*s*s;
      const t = Math.sqrt( r2/Math.max( 1e-12, 1 - r2 ) );
      const t1 = s/Math.sqrt( 1 - s*s );
      const alpha = Math.hypot( base.cx - gs.star.x, base.cy - gs.star.y )/base.K;
      if ( t*t > t1*t1*1.0001 )
      {
         fit.widening = alpha*t/(2*(t*t - t1*t1));
         fit.sigma = Math.sqrt( fit.sigma*fit.sigma + fit.widening*fit.widening );
      }
   }
   fit.evaluations = problem.evaluations - e0;
   fit.used = fit.F >= MLR_FIT_KAPPA_F;
   if ( !fit.used )
   {
      fit.note = "kappa not used: profile F " + fit.F.toFixed( 1 ) + " < " + MLR_FIT_KAPPA_F;
      return Done( base );
   }
   const flags = problem.imageFlags;
   if ( fit.value > 0 && !(flags !== null && (flags.registered === true || flags.warped === true)) )
   {
      fit.positive = true;
      fit.note = "pincushion distortion on unregistered data: check the pattern centre and the tilt term";
   }
   else
      fit.note = fit.oneSided ? "kappa used; oneSided: the outer radius has no +/- pair in the frame" : "kappa used";
   return Done( Object.assign( {}, cur.state, { kappa: cur.k } ) );
}

/*
 * The brightness gradient of every class (design section 4.4, per class
 * since R7: the contributed RCOS pair has g about +1 on one class and -1 on
 * another), each by golden section on [-1.5, 1.5] with the others held,
 * for the classes whose amplitude is at least MLR_FIT_GRADIENT_MIN_Z sigma;
 * the rest keep their g, and so does a class whose fitted g gains less than
 * MLR_FIT_VANE_CHI2 sigma^2. Only the class being tried is re-rendered.
 * Returns the state with gradients[] (MLRClassIndex() order).
 */
function MLRLatticeClassGradients( problem, sys, state, rss0 )
{
   const level = sys.level;
   const basis = MLRLatticeBasis( level, state, problem );
   const sol = MLRLatticeSolveSystem( sys, basis.images );
   const classes = basis.classes;
   const gradients = new Float64Array( classes.length );
   if ( state.gradients !== undefined && state.gradients !== null )
      for ( let j = 0; j < classes.length && j < state.gradients.length; ++j )
         gradients[j] = state.gradients[j];
   const images = MLRLatticeWithSky( basis.images.slice(), basis.images );
   const geometry = basis.geometry;
   function Render( j, g )
   {
      const list = Array.from( gradients );
      list[j] = g;
      const gm = Object.assign( {}, geometry, { gradients: list, gradient: 0 } );
      const edgeWidth = (state.edgeWidth >= 0) ? state.edgeWidth : problem.edgeWidth;
      if ( state.copies !== undefined && state.copies !== null && state.copies.length > 0 )
         return MLRLatticeCopiesBasis( level, state, problem, { geometry: gm, star: basis.star }, [ classes[j] ],
                                       edgeWidth ).images[0];
      return MLRLatticeRender( level, basis.star, gm,
                               { classes: [ classes[j] ], edgeWidth: MLRLatticeStateEdgeWidth( state, problem ) } ).images[0];
   }
   for ( let j = 0; j < classes.length; ++j )
   {
      if ( images[j].index.length === 0 || !(sol.x[j] > 0) || !(sol.x[j] >= MLR_FIT_GRADIENT_MIN_Z*sol.sigma[j]) )
         continue;
      const Objective = g =>
      {
         images[j] = Render( j, g );
         ++problem.evaluations;
         return MLRLatticeSolveSystem( sys, images, { covariance: false } ).rss/rss0;
      };
      const held = Objective( gradients[j] );
      const gs = MLRGoldenSectionMinimize( Objective, MLR_FIT_GRADIENT_MIN, MLR_FIT_GRADIENT_MAX,
                                           { tolerance: MLR_FIT_GRADIENT_TOLERANCE } );
      // a class's g moves only when that is significant (choice made in M6:
      // a free ramp per class also trades against the centre and K)
      const sigma2 = 1/Math.max( 1, sys.sumW );   // RSS/rss0 units
      if ( (held - gs.fx)/sigma2 >= MLR_FIT_VANE_CHI2 )
         gradients[j] = gs.x;
      images[j] = Render( j, gradients[j] );
   }
   return Object.assign( {}, state, { gradients: Array.from( gradients ), gradient: 0 } );
}

/*
 * One stage of MLRLatticeRefine() on one level: robust weights at the start
 * state, then fixed (variable projection); Nelder-Mead and the gradient
 * golden section in two rounds; the vane-width test when vaneTest.
 */
function MLRLatticeRefineStage( problem, level, image, initial, spec, budget, vaneTest, gradientRounds, weighted )
{
   let state = initial;
   const basis0 = MLRLatticeBasis( level, state, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
   const sys = (weighted !== undefined && weighted !== null) ? weighted : robust.sys;
   const rss0 = Math.max( robust.solution.rss, 1e-300 );
   const steps = new Float64Array( spec.names.length );
   const F = level.grid.factor;
   for ( let k = 0; k < spec.names.length; ++k )
      switch ( spec.names[k] )
      {
      case "X1":
         steps[k] = 0.004*MLRLadderRadius( state.K, state.s, 1 );
         break;
      case "XM":
         steps[k] = 0.003*MLRLadderRadius( state.K, state.s, spec.M );
         break;
      case "K":
         steps[k] = 0.005*state.K;
         break;
      case "s":
         steps[k] = 0.003*state.s;
         break;
      case "discRatio":
         steps[k] = 0.02;
         break;
      case "band":
         steps[k] = 0.01;
         break;
      case "cx":
      case "cy":
         steps[k] = 0.5*F;
         break;
      case "sx":
      case "sy":
         steps[k] = 2*F;     // the source moves the discs by a fraction of its shift
         break;
      case "epsilon":
         steps[k] = 0.02;
         break;
      case "phi":
         steps[k] = 0.002;
         break;
      case "kappa":
         steps[k] = 0.02;
         break;
      case "tiltShare":
         steps[k] = 0.25;
         break;
      }
   const rounds = problem.fitGradient ? ((gradientRounds > 0) ? gradientRounds : 2) : 1;
   let used = 0;
   for ( let round = 0; round < rounds; ++round )
   {
      const start = state;
      const x0 = MLRLatticeStateVector( problem, spec, state );
      const allowed = (round === 0 && rounds > 1) ? Math.round( 0.6*budget ) : budget - used;
      if ( spec.names.length > 0 && allowed > spec.names.length + 1 )
      {
         const nm = MLRNelderMeadMinimize( u =>
         {
            const v = new Float64Array( u.length );
            for ( let k = 0; k < u.length; ++k )
               v[k] = x0[k] + u[k]*steps[k];
            return MLRLatticeObjective( problem, sys, MLRLatticeVectorState( problem, spec, start, v, start ), rss0 );
         }, new Float64Array( spec.names.length ), {
            step: 1, maxEvaluations: allowed, fTolerance: 1e-9, xTolerance: 2e-3
         } );
         used += nm.evaluations;
         const v = new Float64Array( nm.x.length );
         for ( let k = 0; k < v.length; ++k )
            v[k] = x0[k] + nm.x[k]*steps[k];
         const s = MLRLatticeVectorState( problem, spec, start, v, start );
         if ( s !== null )
            state = s;
      }
      if ( problem.fitGradient )
         state = MLRLatticeClassGradients( problem, sys, state, rss0 );
   }
   // Vane profile (design section 4.4, revision 6): width, depth and flank
   // by golden section in turn (two rounds) from the seed; the model is kept
   // when it beats no shadows by MLR_FIT_VANE_CHI2 sigma^2, else the vanes
   // go to mask mode (strips left out of the fit and the removal).
   let vaneResult = null;
   if ( vaneTest && problem.vanes0 !== null && problem.fitVaneWidth )
   {
      const base = state;
      let v = MLRCopyVanes( problem.vanes0 );
      const RSS = vv => MLRLatticeObjective( problem, sys, Object.assign( {}, base, { vanes: vv } ), rss0 )*rss0;
      const seedRss = RSS( v );
      const noneRss = RSS( null );
      const ranges = { width: [ 0.005, MLR_FIT_VANE_MAX_WIDTH ], depth: [ 0, 1 ], flank: [ 0, MLR_FIT_VANE_MAX_FLANK ] };
      let fitted = seedRss;
      for ( let round = 0; round < 2; ++round )
         for ( const name of [ "width", "depth", "flank" ] )
         {
            const gs = MLRGoldenSectionMinimize( x => RSS( Object.assign( {}, v, { [name]: x } ) ),
                                                 ranges[name][0], ranges[name][1],
                                                 { tolerance: (name === "width") ? 0.0005 : 0.01 } );
            if ( gs.fx < fitted )
            {
               v = Object.assign( {}, v, { [name]: gs.x } );
               fitted = gs.fx;
            }
         }
      const sigma2 = rss0/Math.max( 1, sys.sumW );
      const gain = (noneRss - fitted)/sigma2;
      const adopted = gain >= MLR_FIT_VANE_CHI2;
      vaneResult = { seed: MLRCopyVanes( problem.vanes0 ), fitted: MLRCopyVanes( v ), seedRss, fittedRss: fitted, noneRss,
                     chi2Gain: gain, chi2Seed: (noneRss - seedRss)/sigma2, adopted,
                     mode: adopted ? "model" : "mask" };
      state = Object.assign( {}, base, {
         vanes: adopted ? v : Object.assign( MLRCopyVanes( problem.vanes0 ), { mode: "mask" } )
      } );
   }
   const finalBasis = MLRLatticeBasis( level, state, problem );
   const sol = MLRLatticeSolveSystem( sys, finalBasis.images, { covariance: false } );
   return { state, evaluations: used, rss0, rss: sol.rss, vaneTest: vaneResult, sumW: sys.sumW };
}

// ----------------------------------------------------------------------------
// Alias test (design section 7.7 step 2, M7)
// ----------------------------------------------------------------------------

/*
 * The alias test of a refined state: a lattice also correlates with itself
 * shifted by one lattice step, so the fit is repeated from the eight
 * neighbouring lattice positions (the pattern centre moved onto the centre
 * of order (m,n), |m|, |n| <= 1; with a free source the source moves with
 * it) and the best score wins.
 *
 * Choices made in M7, for speed: each neighbour gets a short Nelder-Mead
 * refinement (aliasEvaluations, 40) of the refinement parameters on the
 * 4 bF grid, and the nine states are compared by the score of one linear
 * solve on the 2 bF grid under fixed weights (the robust weights of the
 * refined state), so they are judged on the same data and weights. Ties
 * within aliasMargin (10 %) of the best are ambiguous; then the state whose
 * source is nearest one of aliasPrefer (bright stars) wins, if given.
 *
 * Returns { states: [ state per alternative, 0 = the refined state ],
 *           shifts: [ { m, n } ], scores, best, runnerUp, margin,
 *           ambiguous }.
 */
function MLRLatticeAliasTest( problem, images, state )
{
   const spec = MLRLatticeRefineSpec( problem, state );
   const fineLevel = problem.levels.refine;
   const coarseLevel = problem.levels.scan;
   const basis0 = MLRLatticeBasis( fineLevel, state, problem );
   const robust = MLRLatticeRobustSolve( fineLevel, images.fine.values, images.fine.weights, basis0.images );
   const fineSys = robust.sys;
   const coarse0 = MLRLatticeBasis( coarseLevel, state, problem );
   const coarseRobust = MLRLatticeRobustSolve( coarseLevel, images.coarse.values, images.coarse.weights, coarse0.images, 1 );
   const coarseSys = coarseRobust.sys;
   const rss0 = Math.max( coarseRobust.solution.rss, 1e-300 );
   const gs = MLRLatticeStateGeometry( state, problem.star.x, problem.star.y );
   const g = gs.geometry;
   const F = coarseLevel.grid.factor;
   const states = [ state ];
   const shifts = [ { m: 0, n: 0 } ];
   for ( let n = -1; n <= 1; ++n )
      for ( let m = -1; m <= 1; ++m )
      {
         if ( m === 0 && n === 0 )
            continue;
         const p = MLROrderPosition( m, n, g, gs.star.a0, gs.star.b0 );
         const c = MLROrderPosition( 0, 0, g, gs.star.a0, gs.star.b0 );
         if ( p === null || c === null )
            continue;
         const dx = p.x - c.x;
         const dy = p.y - c.y;
         const shifted = Object.assign( {}, state, { cx: state.cx + dx, cy: state.cy + dy } );
         if ( problem.fitSource )
         {
            shifted.sx = gs.star.x + dx;
            shifted.sy = gs.star.y + dy;
         }
         // a short refinement from the shifted state (bounds about it)
         const x0 = MLRLatticeStateVector( problem, spec, shifted );
         const steps = x0.map( ( v, k ) =>
         {
            switch ( spec.names[k] )
            {
            case "cx":
            case "cy":
            case "sx":
            case "sy":
               return 0.5*F;
            case "discRatio":
            case "epsilon":
               return 0.02;
            case "band":
               return 0.01;
            case "phi":
               return 0.002;
            default:
               return 0.004*Math.abs( v );
            }
         } );
         let best = shifted;
         if ( spec.names.length > 0 && problem.aliasEvaluations > spec.names.length + 1 )
         {
            const nm = MLRNelderMeadMinimize( u =>
            {
               const v = new Float64Array( u.length );
               for ( let k = 0; k < u.length; ++k )
                  v[k] = x0[k] + u[k]*steps[k];
               return MLRLatticeObjective( problem, coarseSys, MLRLatticeVectorState( problem, spec, shifted, v, shifted ), rss0 );
            }, new Float64Array( spec.names.length ), {
               step: 1, maxEvaluations: problem.aliasEvaluations, fTolerance: 1e-9, xTolerance: 2e-3
            } );
            const v = new Float64Array( nm.x.length );
            for ( let k = 0; k < v.length; ++k )
               v[k] = x0[k] + nm.x[k]*steps[k];
            const s = MLRLatticeVectorState( problem, spec, shifted, v, shifted );
            if ( s !== null )
               best = s;
         }
         states.push( best );
         shifts.push( { m, n } );
      }
   const scores = states.map( s =>
      MLRLatticeSolveSystem( fineSys, MLRLatticeBasis( fineLevel, s, problem ).images, { covariance: false } ).score );
   let best = 0;
   for ( let k = 1; k < scores.length; ++k )
      if ( scores[k] > scores[best] )
         best = k;
   let runnerUp = -1;
   for ( let k = 0; k < scores.length; ++k )
      if ( k !== best && (runnerUp < 0 || scores[k] > scores[runnerUp]) )
         runnerUp = k;
   const margin = (runnerUp >= 0 && scores[best] > 0) ? (scores[best] - scores[runnerUp])/scores[best] : Infinity;
   const ambiguous = margin < problem.aliasMargin;
   let chosen = best;
   if ( ambiguous && problem.aliasPrefer.length > 0 )
   {
      // among the states within the margin, the one whose source is nearest
      // a bright star
      let bestDistance = Infinity;
      for ( let k = 0; k < states.length; ++k )
      {
         if ( !(scores[k] >= scores[best]*(1 - problem.aliasMargin)) )
            continue;
         const st = MLRLatticeStateGeometry( states[k], problem.star.x, problem.star.y ).star;
         for ( const p of problem.aliasPrefer )
         {
            const d = Math.hypot( st.x - p.x, st.y - p.y );
            if ( d < bestDistance )
            {
               bestDistance = d;
               chosen = k;
            }
         }
      }
   }
   return { states, shifts, scores: Float64Array.from( scores ), best: chosen, scoreBest: best, runnerUp, margin,
            ambiguous };
}

// ----------------------------------------------------------------------------
// Final solve, acceptance and channels
// ----------------------------------------------------------------------------

/*
 * Summary of a solution: amplitudes, sigma, summed amplitude and its z.
 */
function MLRLatticeAmplitudeSummary( solution )
{
   let sum = 0;
   for ( let j = 0; j < solution.x.length; ++j )
      sum += solution.x[j];
   return {
      amplitudes: Float64Array.from( solution.x ),
      sigma: Float64Array.from( solution.sigma ),
      sum,
      sumSigma: solution.sumSigma,
      sumZ: (solution.sumSigma > 0 && solution.sumSigma < Infinity) ? sum/solution.sumSigma : 0,
      score: solution.score
   };
}

/*
 * D360 (design 7.72, R72): the reflections of a lattice basis, each with
 * its own cells: a cell of a class image goes to the class's nearest order.
 * Returns { radius (the disc's, cells), discs: [ { x, y (cells), part (of a
 * whole disc's light inside the frame), index, value } ] }.
 */
function MLRLatticeReflections( level, basis, state )
{
   const F = level.grid.factor;
   const W = level.grid.width;
   const star = basis.star;
   const radius = state.discRadius/F;
   const epsilon = state.epsilon || 0;
   const whole = Math.PI*radius*radius*(1 - epsilon*epsilon);
   const out = [];
   for ( let c = 0; c < basis.classes.length; ++c )
   {
      const index = basis.images[c].index;
      const value = basis.images[c].value;
      if ( index.length === 0 )
         continue;
      const discs = [];
      for ( const o of basis.classes[c].orders )
      {
         const p = MLROrderPosition( o[0], o[1], basis.geometry, star.a0 || 0, star.b0 || 0 );
         if ( p !== null )
            discs.push( { x: MLRToReduced( star.x + p.x, F ), y: MLRToReduced( star.y + p.y, F ), part: 0, index: [], value: [] } );
      }
      if ( discs.length === 0 )
         continue;
      for ( let p = 0; p < index.length; ++p )
      {
         const i = index[p] % W;
         const j = (index[p] - i)/W;
         let best = 0;
         let distance = Infinity;
         for ( let k = 0; k < discs.length; ++k )
         {
            const dx = i - discs[k].x;
            const dy = j - discs[k].y;
            const d = dx*dx + dy*dy;
            if ( d < distance )
            {
               distance = d;
               best = k;
            }
         }
         discs[best].index.push( index[p] );
         discs[best].value.push( value[p] );
         discs[best].part += value[p];
      }
      for ( const d of discs )
         if ( d.index.length > 0 )
         {
            d.part /= whole;
            out.push( d );
         }
   }
   return { radius, discs: out };
}

/*
 * D360: each reflection's light over its own sky, over that light's formal
 * error: the weighted least squares of y on 1, u, v, u^2 + v^2 (the sky: a
 * plane and a round term) and the reflection's template, on the cells of a
 * circle about it. Cells that another reflection of the lattice covers are
 * left out. Reflections mostly outside the frame, and those with too few
 * cells, are left out of the list returned.
 */
function MLRLatticeReflectionSignals( sys, y, reflections )
{
   const M = 5;
   const W = sys.level.grid.width;
   const H = sys.level.grid.height;
   const n = sys.level.grid.n;
   const ring = sys.level.radial.ring;
   const w = sys.w;
   const cover = new Float32Array( n );
   for ( const d of reflections.discs )
      for ( let p = 0; p < d.index.length; ++p )
         cover[d.index[p]] += d.value[p];
   const own = new Float32Array( n );
   const reach = MLR_FIT_EVIDENCE_PATCH*reflections.radius + 1;
   const col = new Float64Array( M );
   const out = [];
   for ( const d of reflections.discs )
   {
      if ( !(d.part >= MLR_FIT_EVIDENCE_IN_FRAME) )
         continue;
      MLRHeartbeat();
      for ( let p = 0; p < d.index.length; ++p )
         own[d.index[p]] = d.value[p];
      const N = new Float64Array( M*M );
      const b = new Float64Array( M );
      let on = 0;
      let beside = 0;
      let yy = 0;
      let count = 0;
      const j0 = Math.max( 0, Math.ceil( d.y - reach ) );
      const j1 = Math.min( H - 1, Math.floor( d.y + reach ) );
      for ( let j = j0; j <= j1; ++j )
      {
         const dy = j - d.y;
         const h = reach*reach - dy*dy;
         if ( h < 0 )
            continue;
         const half = Math.sqrt( h );
         const i0 = Math.max( 0, Math.ceil( d.x - half ) );
         const i1 = Math.min( W - 1, Math.floor( d.x + half ) );
         for ( let i = i0; i <= i1; ++i )
         {
            const q = j*W + i;
            const wq = w[q];
            if ( !(wq > 0) || ring[q] < 0 )
               continue;
            const t = own[q];
            if ( cover[q] - t > 0.02 )
               continue;
            const u = (i - d.x)/reach;
            const v = dy/reach;
            col[0] = 1;
            col[1] = u;
            col[2] = v;
            col[3] = u*u + v*v;
            col[4] = t;
            for ( let k = 0; k < M; ++k )
            {
               const wc = wq*col[k];
               b[k] += wc*y[q];
               for ( let l = 0; l <= k; ++l )
                  N[k*M + l] += wc*col[l];
            }
            yy += wq*y[q]*y[q];
            ++count;
            if ( t > 0.5 )
               ++on;
            else if ( t < 0.02 )
               ++beside;
         }
      }
      for ( let p = 0; p < d.index.length; ++p )
         own[d.index[p]] = 0;
      if ( on < MLR_FIT_EVIDENCE_CELLS || beside < MLR_FIT_EVIDENCE_CELLS )
         continue;
      let trace = 0;
      for ( let k = 0; k < M; ++k )
      {
         trace += N[k*M + k];
         for ( let l = 0; l < k; ++l )
            N[l*M + k] = N[k*M + l];
      }
      for ( let k = 0; k < M; ++k )
         N[k*M + k] += 1e-9*trace/M;
      const L = MLRCholesky( N, M );
      if ( L === null )
         continue;
      const x = MLRCholeskySolve( L, M, b );
      let rss = yy;
      for ( let k = 0; k < M; ++k )
         rss -= x[k]*b[k];
      const sigma = Math.sqrt( Math.max( 0, rss )/Math.max( 1, count - M )*MLRCholeskyInverse( L, M )[M*M - 1] );
      if ( sigma > 0 )
         out.push( x[M - 1]/sigma );
   }
   return out;
}

/*
 * D360 (design 7.72, R72): the evidence of a lattice's reflections one by
 * one. A patch of nebula or two that fall on places of some lattice pass
 * the three tests (72 of 400 pictures without a pattern), although the
 * other places show nothing. So every reflection is measured over its own
 * sky, the dark ones too; the unit is the scatter of the same measure on the
 * turned lattices (on what the lattice leaves behind, where a strong
 * pattern does not feed it); none counts for more than
 * MLR_FIT_EVIDENCE_CLIP units and the strongest does not count.
 * Returns { value, count (reflections measured), unit }, or null when too
 * few turned reflections give a unit.
 */
function MLRLatticeEvidence( level, state, basis, robust, turnedBases )
{
   MLRHeartbeat( "evidence" );
   const sys = robust.sys;
   // the data without the rings and the polynomial of the solve without
   // classes
   const y = new Float64Array( sys.n );
   for ( let q = 0; q < sys.n; ++q )
   {
      let v = sys.yt[q];
      for ( let k = 0; k < sys.qt.length; ++k )
         v -= sys.uq[k]*sys.qt[k][q];
      y[q] = v;
   }
   const rest = MLRLatticeResidual( sys, basis.images, robust.solution );
   const turned = [];
   for ( const b of turnedBases )
      for ( const v of MLRLatticeReflectionSignals( sys, rest, MLRLatticeReflections( level, b, state ) ) )
         turned.push( v );
   if ( turned.length < MLR_FIT_EVIDENCE_TURNED )
      return null;
   const unit = Math.max( 1.4826*MLRMAD( turned ), 1e-9 );
   const u = MLRLatticeReflectionSignals( sys, y, MLRLatticeReflections( level, basis, state ) ).map( v => v/unit );
   u.sort( ( a, b ) => b - a );
   let sum = 0;
   for ( let k = MLR_FIT_EVIDENCE_LEFT_OUT; k < u.length; ++k )
      sum += Math.min( u[k], MLR_FIT_EVIDENCE_CLIP );
   return { value: (u.length > MLR_FIT_EVIDENCE_LEFT_OUT) ? sum/Math.sqrt( u.length - MLR_FIT_EVIDENCE_LEFT_OUT ) : 0,
            count: u.length, unit };
}

/*
 * The final solve of a refined state on the fit level, the rotated null,
 * the filled-pupil comparison and the per-channel amplitudes; returns the
 * MLRLattice object (see MLRFitLattice()). M11t (design 7.37, D254,
 * D255): in the decorrelated mode, on a lattice that passes the three tests
 * and is not forced, the turned nulls are also solved on weights of their
 * own (nullOwnWeights) and a channel must pass its test (needChannel).
 * D360 (design 7.72): in the mono mode such a lattice needs the evidence of
 * its reflections one by one (reflectionEvidence).
 */
/*
 * MLRLatticeFinish() with an unknown pupil (R17, obstructionUnknown): the
 * fit ran as an annulus; its pupilTest compares it with the filled disc on
 * the same geometry and weights. The annulus is kept when it scores
 * MLR_FIT_PUPIL_MARGIN above the filled disc (R17: reflectors 27 to 58 %
 * above, a refractor 0.6 % below); otherwise the finish runs again with
 * epsilon 0. lattice.pupilChoice = { chosen, annulusScore, filledScore,
 * epsilon } (null when the pupil was given).
 */
function MLRLatticeFinishPupil( problem, state, scan, refinement, images, id )
{
   const L = MLRLatticeFinish( problem, state, scan, refinement, images, id );
   if ( !problem.epsilonUnknown )
   {
      L.pupilChoice = null;
      return L;
   }
   const t = L.pupilTest;
   if ( t === null || t === undefined )
   {
      // already a filled disc
      problem.epsilonUnknown = false;
      L.pupilChoice = { chosen: "filled", annulusScore: NaN, filledScore: NaN, epsilon: 0, fittedEpsilon: 0 };
      return L;
   }
   const annulusWins = t.annulusScore > 0 &&
                       t.annulusScore >= (1 + MLR_FIT_PUPIL_MARGIN)*Math.max( t.filledScore, 0 );
   const choice = { chosen: annulusWins ? "annulus" : "filled",
                    annulusScore: t.annulusScore, filledScore: t.filledScore,
                    epsilon: annulusWins ? L.epsilon : 0, fittedEpsilon: L.epsilon };
   // decided for the rest of this fit (copies, a second lattice: the same
   // telescope): a filled choice makes the problem unobstructed
   problem.epsilonUnknown = false;
   if ( annulusWins )
   {
      L.pupilChoice = choice;
      return L;
   }
   problem.epsilon0 = 0;
   const F = MLRLatticeFinish( problem, Object.assign( {}, state, { epsilon: 0 } ), scan, refinement, images, id );
   F.pupilChoice = choice;
   return F;
}

function MLRLatticeFinish( problem, state, scan, refinement, images, id )
{
   MLRHeartbeat( "finish" );
   const level = problem.levels.fit;
   const gs = MLRLatticeStateGeometry( state, problem.star.x, problem.star.y );
   const autoOrder = MLRAutoMaxOrder( gs.geometry, gs.star, problem.fullWidth, problem.fullHeight );
   const finalState = Object.assign( {}, state, { maxOrder: Math.max( state.maxOrder, autoOrder ), passbandSamples: 0 } );
   const basis = MLRLatticeBasis( level, finalState, problem );
   const geo = images.geometry;
   // vanes in mask mode: their strips are left out of the fit (the basis
   // already leaves them out of the model and the removal)
   let strip = null;
   if ( finalState.vanes !== null && finalState.vanes !== undefined && finalState.vanes.mode === "mask" )
   {
      const plain = MLRLatticeBasis( level, Object.assign( {}, finalState, { vanes: null } ), problem );
      const a = new Float64Array( level.grid.n );
      const b = new Float64Array( level.grid.n );
      for ( const im of plain.images )
         for ( let p = 0; p < im.index.length; ++p )
            a[im.index[p]] += im.value[p];
      for ( const im of basis.images )
         for ( let p = 0; p < im.index.length; ++p )
            b[im.index[p]] += im.value[p];
      strip = new Uint8Array( level.grid.n );
      for ( let q = 0; q < strip.length; ++q )
         if ( a[q] > 0 && b[q] < 0.999*a[q] )
            strip[q] = 1;
   }
   const Unstripped = w => (strip === null) ? w : w.map( ( v, q ) => strip[q] ? 0 : v );
   const robust = MLRLatticeRobustSolve( level, geo.mean, Unstripped( geo.wMean ), basis.images );
   const main = MLRLatticeAmplitudeSummary( robust.solution );

   // Rotated nulls and the filled pupil, on the same weights. Choice made
   // in M6: the null of the acceptance (and of each channel) is the largest
   // score over the lattice turned 22.5 to 67.5 degrees in 7.5-degree steps,
   // not the 22.5-degree turn alone: a nebula or a structured residual can
   // suit one turn badly by chance, and a lattice fitted to such structure
   // (sub-threshold scene: K 7 % off, centre 400 px off) then passes 3 x one
   // null. 0 and 90 degrees are avoided, where a turned lattice of large discs
   // still overlaps the real one.
   const rotatedSets = [];
   const rotatedBases = [];
   for ( let k = 0; k < MLR_FIT_NULL_TURNS; ++k )
   {
      const rotated = Object.assign( {}, finalState,
         { phi: finalState.phi + (MLR_FIT_NULL_ROTATION_DEG + k*MLR_FIT_NULL_STEP_DEG)*Math.PI/180 } );
      rotatedBases.push( MLRLatticeBasis( level, rotated, problem ) );
      rotatedSets.push( rotatedBases[k].images );
   }
   // M11h (D146): each turned null with its own patches (counted)
   if ( problem.discSky === true )
      s_MLRDiscSkyCounters.nullSets += rotatedSets.filter( images => images.discSky !== undefined ).length;
   const NullScore = sys => rotatedSets.reduce( ( m, images ) =>
      Math.max( m, MLRLatticeSolveSystem( sys, images, { covariance: false } ).score ), -Infinity );
   const nullSol = { score: NullScore( robust.sys ) };
   let pupilTest = null;
   if ( finalState.epsilon > 0 )
   {
      const filled = Object.assign( {}, finalState, { epsilon: 0 } );
      const filledSol = MLRLatticeSolveSystem( robust.sys, MLRLatticeBasis( level, filled, problem ).images, { covariance: false } );
      pupilTest = { annulusScore: robust.solution.score, filledScore: filledSol.score };
   }

   const nullScore = nullSol.score;
   const zOk = scan.z >= problem.acceptZ;
   const nullOk = main.score > 0 && main.score >= problem.nullRatio*Math.max( nullScore, 0 );
   const sumOk = main.sumZ >= problem.acceptSigma;
   // M11t (design 7.37, D254, D255): the two rules of a colour lattice, on
   // one that passes the three tests in the decorrelated mode and is not
   // forced. R44: a blind search reaches a score that one solve of a turned
   // lattice on the weights made for the fitted one does not (the null
   // scene of seed 35 without its star, 3.47 times its null).
   const colourRules = zOk && nullOk && sumOk && problem.mode === "decorrelated" && problem.forced !== true;
   // (1) the turned null on its own weights (D255): each of the seven
   // turned lattices solved as the lattice is (ring weights and biweight
   // passes on its own residual); the larger null of the two decides. In
   // mono the turned lattice's weights drop the real pattern it cannot
   // explain, which feeds its score (D256), so the rule is for colour only
   let nullScoreOwn = NaN;
   let nullOwnOk = true;
   if ( colourRules && problem.nullOwnWeights === true )
   {
      const base = Unstripped( geo.wMean );
      nullScoreOwn = -Infinity;
      for ( const images of rotatedSets )
         nullScoreOwn = Math.max( nullScoreOwn, MLRLatticeRobustSolve( level, geo.mean, base, images ).solution.score );
      nullOwnOk = main.score >= problem.nullRatio*Math.max( nullScore, nullScoreOwn, 0 );
   }
   // D360 (design 7.72, R72): the reflections of a mono lattice one by one.
   // Not where each reflection has a sky of its own in the fit (the retry's
   // third step and the search by edges have their own, stricter proofs)
   let evidence = null;
   let evidenceOk = true;
   const evidenceRule = zOk && nullOk && sumOk && problem.mode === "mono" && problem.forced !== true &&
                        problem.reflectionEvidence === true && basis.images.discSky === undefined;
   if ( evidenceRule )
   {
      evidence = MLRLatticeEvidence( level, finalState, basis, robust, rotatedBases );
      evidenceOk = evidence === null || evidence.value >= MLR_FIT_ACCEPT_EVIDENCE;
      // D372: the turn follows a pattern, it may not make one out of patches
      // of nebula (2 of 166 pictures without a pattern): the evidence has to
      // hold for the pattern as it was before it was turned, too
      if ( evidence !== null && evidenceOk && refinement.unturned )
      {
         const before = Object.assign( {}, finalState );
         for ( const key of [ "phi", "K", "s", "discRadius", "cx", "cy", "sx", "sy" ] )
            before[key] = refinement.unturned[key];
         const At = angle => MLRLatticeBasis( level, Object.assign( {}, before, { phi: before.phi + angle*Math.PI/180 } ), problem );
         const basis0 = At( 0 );
         const turned0 = [];
         for ( let k = 0; k < MLR_FIT_NULL_TURNS; ++k )
            turned0.push( At( MLR_FIT_NULL_ROTATION_DEG + k*MLR_FIT_NULL_STEP_DEG ) );
         const own = MLRLatticeEvidence( level, before, basis0,
                                         MLRLatticeRobustSolve( level, geo.mean, Unstripped( geo.wMean ), basis0.images ), turned0 );
         if ( own !== null && own.value < evidence.value )
            evidence = Object.assign( own, { turned: evidence.value } );
         evidenceOk = evidence.value >= MLR_FIT_ACCEPT_EVIDENCE;
      }
   }
   // D478 (design 7.118): a hand mark's fit has no test to pass; its evidence
   // is measured all the same where the caller asks for it
   else if ( problem.measureEvidence === true && problem.mode === "mono" && basis.images.discSky === undefined )
      evidence = MLRLatticeEvidence( level, finalState, basis, robust, rotatedBases );
   let accepted = zOk && nullOk && sumOk && nullOwnOk && evidenceOk;

   // per-channel amplitudes, geometry fixed
   const perChannel = [];
   // M11t (D254): the channels that pass their own test, whether the
   // lattice is accepted or not
   let channelPasses = 0;
   for ( let c = 0; c < images.channels.length; ++c )
   {
      const ch = images.channels[c];
      const r = MLRLatticeRobustSolve( level, ch.mean, Unstripped( ch.wMean ), basis.images );
      const summary = MLRLatticeAmplitudeSummary( r.solution );
      // Per-channel test (choice made in M6): the lattice of the geometry
      // image as one template column (its class amplitudes fixed), against
      // the same template turned through the null rotations. A channel
      // without the lattice still gets positive NNLS amplitudes from its own
      // structure (nebula), whose sigma the white-noise estimate understates,
      // and with every class free a turned lattice fits that structure as
      // well (window R: 0.34); one column cannot.
      const template = MLRLatticeTemplate( basis.images, main.amplitudes );
      const fitT = MLRLatticeSolveSystem( r.sys, MLRLatticeWithSky( [ template ], basis.images ) );
      // Changed in M7: the template amplitude is also judged against the
      // amplitudes the turned templates take (signed least squares), whose
      // RMS is the empirical scatter of a template amplitude where there is
      // no lattice. Structure that is not white noise (a nebula) can fit the
      // template at 15 to 20 white-noise sigma by chance: the starless scene's
      // G and B, without a halo to raise the residual, took 3 % of the R
      // lattice that way and passed the M6 tests.
      let channelNull = -Infinity;
      let nullSquares = 0;
      for ( const images of rotatedSets )
      {
         const tn = MLRLatticeWithSky( [ MLRLatticeTemplate( images, main.amplitudes ) ], images );
         channelNull = Math.max( channelNull, MLRLatticeSolveSystem( r.sys, tn, { covariance: false } ).score );
         const xn = MLRLatticeSolveSystem( r.sys, tn, { covariance: false, unconstrained: true } ).x[0];
         nullSquares += xn*xn;
      }
      const templateNullRms = Math.sqrt( nullSquares/Math.max( 1, rotatedSets.length ) );
      const templateZ = (fitT.sigma[0] > 0 && fitT.sigma[0] < Infinity) ? fitT.x[0]/fitT.sigma[0] : 0;
      // the channel's own test (M6, M7): the sum, the template at 5 sigma, 3
      // times its turned templates and 5 times their rms
      const ownTest = summary.sumZ >= problem.acceptSigma && templateZ >= problem.acceptSigma &&
                      fitT.score > 0 && fitT.score >= problem.nullRatio*Math.max( channelNull, 0 ) &&
                      fitT.x[0] >= problem.acceptSigma*templateNullRms;
      if ( ownTest && problem.mode !== "mono" )
         ++channelPasses;
      perChannel.push( {
         channel: (problem.mode === "mono") ? problem.reference : c,
         amplitudes: summary.amplitudes,
         sigma: summary.sigma,
         sum: summary.sum,
         sumSigma: summary.sumSigma,
         z: summary.sumZ,
         score: summary.score,
         templateScale: fitT.x[0],
         templateZ,
         templateScore: fitT.score,
         templateNullRms,
         nullScore: channelNull,
         // R17: in mono mode the channel's fit is the geometry fit, and the
         // turned-template ratio is geometry (large discs overlap their
         // turned copies), not significance: the channel follows the lattice
         accepted: (problem.mode === "mono" && (problem.monoFollowsLattice || problem.forced)) ? (accepted || problem.forced) :
                   ((accepted || problem.forced) && ownTest)
      } );
   }
   // (2) a channel (D254): a colour lattice that no channel carries is not
   // accepted (R17's "found but not removed" no longer arises in colour for
   // a lattice that was not forced; it is a candidate and the search goes
   // on). A lattice refused by (1) has no accepted channel already; one
   // refused here has none either, since none passes its own test
   let channelOk = true;
   if ( colourRules && problem.needChannel === true )
   {
      channelOk = channelPasses > 0;
      if ( !channelOk )
         accepted = false;
   }

   // decorrelation check (section 7.8 step 5): A_D against A_ref - Sum alpha A_k
   let consistency = null;
   if ( problem.mode === "decorrelated" )
   {
      let worst = 0;
      for ( let j = 0; j < main.amplitudes.length; ++j )
      {
         let predicted = perChannel[problem.reference].amplitudes[j];
         let variance = Math.pow( perChannel[problem.reference].sigma[j], 2 );
         for ( let c = 0; c < perChannel.length; ++c )
            if ( c !== problem.reference )
            {
               predicted -= problem.alpha[c]*perChannel[c].amplitudes[j];
               variance += Math.pow( problem.alpha[c]*perChannel[c].sigma[j], 2 );
            }
         variance += Math.pow( main.sigma[j], 2 );
         if ( variance > 0 && variance < Infinity )
            worst = Math.max( worst, Math.abs( main.amplitudes[j] - predicted )/Math.sqrt( variance ) );
      }
      consistency = { maxZ: worst, mismatch: worst > MLR_FIT_ACCEPT_SIGMA };

      // The reference channel removes A_D + Sum alpha_k A_k over the accepted
      // other channels, the lattice of D taken back to the reference by the
      // linearity of D = C_ref - Sum alpha_k C_k (choice made in M6). Its own
      // free fit (kept as freeAmplitudes) has the broadband nebula of a
      // single channel to contend with, and a class with one disc in a
      // nebula patch can take ten times its value there (window, (4,0)).
      const ref = perChannel[problem.reference];
      ref.freeAmplitudes = ref.amplitudes;
      const derived = Float64Array.from( main.amplitudes );
      for ( let c = 0; c < perChannel.length; ++c )
         if ( c !== problem.reference && perChannel[c].accepted )
            for ( let j = 0; j < derived.length; ++j )
               derived[j] += problem.alpha[c]*perChannel[c].amplitudes[j];
      ref.amplitudes = derived;
   }

   const ladder = MLRLadderRadii( finalState.K, finalState.s, 4 );
   const out = {
      id,
      K: finalState.K,
      s: finalState.s,
      sFixed: problem.sFixed > 0,
      discRadius: finalState.discRadius,
      epsilon: finalState.epsilon,
      vanes: (finalState.vanes !== null && finalState.vanes !== undefined) ?
             MLRCopyVanes( finalState.vanes ) : null,
      gradient: MLRLatticeMeanGradient( finalState, main.amplitudes ),
      gradients: MLRLatticeGradientArray( finalState, basis.classes.length ),
      band: finalState.band,
      bandShape: finalState.bandShape,
      phi: finalState.phi,
      kappa: (finalState.kappa > 0 || finalState.kappa < 0) ? finalState.kappa : 0,
      kappaFit: (finalState.kappaFit !== undefined) ? finalState.kappaFit : null,
      maxOrder: basis.geometry.maxOrder,
      edgeWidth: MLRLatticeStateEdgeWidth( finalState, problem ),
      // the pupil terms of M9b (design 4.4, 4.7): -1, 0, false when off
      holeEdgeWidth: (finalState.holeEdgeWidth >= 0) ? finalState.holeEdgeWidth : -1,
      edgeTail: (finalState.edgeTail > 0) ? finalState.edgeTail : 0,
      edgeTailLength: (finalState.edgeTail > 0) ? finalState.edgeTailLength : 0,
      obliquity: finalState.obliquity === true,
      tiltShare: (finalState.tiltShare > 0) ? finalState.tiltShare : 0,
      tiltVector: (finalState.tiltVector !== undefined && finalState.tiltVector !== null) ?
                  { x: finalState.tiltVector.x, y: finalState.tiltVector.y } : null,
      tiltFit: (finalState.tiltFit !== undefined && finalState.tiltFit !== null) ? finalState.tiltFit :
               ((refinement.pupil !== undefined && refinement.pupil !== null && refinement.pupil.tilt !== null) ?
                refinement.pupil.tilt : null),
      edgeProfile: (refinement.pupil !== undefined && refinement.pupil !== null) ? refinement.pupil.edge : null,
      vaneRule: (refinement.pupil !== undefined && refinement.pupil !== null) ? refinement.pupil.vaneRule : null,
      turn: (refinement.turn !== undefined && refinement.turn !== null) ?
            Object.assign( {}, refinement.turn, refinement.turn.kept ? { degrees: (finalState.phi - problem.phi0)*180/Math.PI } : {} ) : null,
      copies: (finalState.copies !== undefined && finalState.copies !== null && finalState.copies.length > 0) ?
              MLRCopyLatticeCopies( finalState.copies ) : null,
      copiesFit: (finalState.copiesFit !== undefined) ? finalState.copiesFit : null,
      patternCentre: { x: finalState.cx, y: finalState.cy },
      star: { x: gs.star.x, y: gs.star.y, rCore: problem.star.rCore || 0 },
      sourceFitted: problem.fitSource,
      seed: state.seed || "scan",
      accepted,
      forced: false,
      enabled: true,
      strength: 1,
      z: scan.z,
      zScan: (scan.zScan !== undefined) ? scan.zScan : scan.z,
      rescored: scan.rescored === true, zRescored: (scan.zRescored !== undefined) ? scan.zRescored : null,
      score: main.score,
      nullScore,
      sumZ: main.sumZ,
      acceptance: { z: zOk, nullRatio: nullOk, sum: sumOk },
      classes: basis.classes.map( c => c.id ),
      amplitudes: main.amplitudes,
      sigma: main.sigma,
      perChannel,
      ladder,
      hMm: (problem.sImgUm > 0) ? MLRHeightFromPlateConstant( finalState.K, problem.sImgUm ) : NaN,
      lambdaUm: (problem.pitchUm > 0) ? finalState.s*problem.pitchUm : NaN,
      effective: !(problem.sFixed > 0),
      pupilTest,
      vaneTest: refinement.vaneTest,
      consistency,
      scan: { peak: scan.peak, z: scan.z, median: scan.median, scatter: scan.scatter,
              kValues: scan.kValues, curve: scan.curve, bestS: scan.bestS },
      refinement: { evaluations: refinement.evaluations, rss0: refinement.rss0, rss: refinement.rss,
                    parameters: refinement.spec }
   };
   // M10e (design 7.21, D54): a lattice fitted from marks has no z and is
   // never accepted; forced, it is removed, "confirmed" when the two tests
   // that need no scan pass, and its channels are the reference's and those
   // that pass their own test
   if ( problem.forced === true )
   {
      out.forced = true;
      out.acceptedBy = "forced";
      out.confirmed = nullOk && sumOk;
      const ref = problem.reference;
      out.channelsForced = [ ref ];
      for ( const pc of perChannel )
         if ( pc.accepted && out.channelsForced.indexOf( pc.channel ) < 0 )
            out.channelsForced.push( pc.channel );
      out.channelsForced.sort( ( a, b ) => a - b );
   }
   // M11g (design 7.28, D134): with left-out areas, the classes they hide
   // and the kind of area
   if ( problem.exclusionMask !== undefined && problem.exclusionMask !== null )
   {
      out.notMeasured = (basis.hidden !== undefined) ? basis.hidden.slice() : [];
      out.exclusion = problem.exclusionLabel;
   }
   // M11t (design 7.37, D255, D254): where the colour rules ran
   if ( colourRules && problem.nullOwnWeights === true )
   {
      out.nullScoreOwn = nullScoreOwn;
      out.acceptance.nullOwn = nullOwnOk;
   }
   if ( colourRules && problem.needChannel === true )
      out.acceptance.channel = channelOk;
   // D360 (design 7.72): where the evidence was measured
   if ( evidence !== null )
   {
      out.evidence = evidence;
      if ( evidenceRule )
         out.acceptance.evidence = evidenceOk;
   }
   return out;
}

/*
 * Model of a finished lattice on a level for given amplitudes (dense
 * Float64Array of the grid).
 */
function MLRLatticeModelOnLevel( problem, level, lattice, amplitudes )
{
   const state = MLRLatticeToState( lattice );
   const basis = MLRLatticeBasis( level, state, problem );
   const out = new Float64Array( level.grid.n );
   for ( let j = 0; j < basis.images.length && j < amplitudes.length; ++j )
   {
      const a = amplitudes[j];
      if ( !(a > 0) )
         continue;
      const im = basis.images[j];
      for ( let p = 0; p < im.index.length; ++p )
         out[im.index[p]] += a*im.value[p];
   }
   return out;
}

/*
 * The gradients of a state as an array of count classes (zeros beyond the
 * state's own).
 */
function MLRLatticeGradientArray( state, count )
{
   const out = new Float64Array( count );
   if ( state.gradients !== undefined && state.gradients !== null )
      for ( let j = 0; j < count && j < state.gradients.length; ++j )
         out[j] = state.gradients[j];
   else if ( typeof state.gradient === "number" )
      out.fill( state.gradient );
   return out;
}

/*
 * The amplitude-weighted mean gradient of a state (a summary for reports).
 */
function MLRLatticeMeanGradient( state, amplitudes )
{
   const g = MLRLatticeGradientArray( state, amplitudes.length );
   let sw = 0;
   let swg = 0;
   for ( let j = 0; j < amplitudes.length; ++j )
      if ( amplitudes[j] > 0 )
      {
         sw += amplitudes[j];
         swg += amplitudes[j]*g[j];
      }
   return (sw > 0) ? swg/sw : 0;
}

/*
 * One sparse image: the sum of class images weighted by amplitudes.
 */
function MLRLatticeTemplate( images, amplitudes )
{
   const acc = new Map();
   for ( let j = 0; j < images.length && j < amplitudes.length; ++j )
   {
      MLRHeartbeat();
      const a = amplitudes[j];
      if ( !(a > 0) )
         continue;
      const im = images[j];
      for ( let p = 0; p < im.index.length; ++p )
         acc.set( im.index[p], (acc.get( im.index[p] ) || 0) + a*im.value[p] );
   }
   const index = new Int32Array( acc.size );
   const value = new Float32Array( acc.size );
   let k = 0;
   for ( const [ q, v ] of acc )
   {
      index[k] = q;
      value[k] = v;
      ++k;
   }
   return { index, value };
}

/*
 * A fitted lattice as a fit state.
 */
function MLRLatticeToState( lattice )
{
   const out = {
      K: lattice.K, s: lattice.s, discRadius: lattice.discRadius, epsilon: lattice.epsilon,
      vanes: lattice.vanes, gradient: 0, gradients: lattice.gradients, band: lattice.band, bandShape: lattice.bandShape,
      passbandSamples: 0, phi: lattice.phi, maxOrder: lattice.maxOrder, kappa: lattice.kappa || 0,
      cx: lattice.patternCentre.x, cy: lattice.patternCentre.y,
      sx: lattice.star.x, sy: lattice.star.y,
      // the pupil terms of M9b (absent: revision 8)
      edgeWidth: (lattice.edgeWidth >= 0) ? lattice.edgeWidth : undefined,
      holeEdgeWidth: (lattice.holeEdgeWidth >= 0) ? lattice.holeEdgeWidth : undefined,
      edgeTail: (lattice.edgeTail > 0) ? lattice.edgeTail : undefined,
      edgeTailLength: (lattice.edgeTail > 0) ? lattice.edgeTailLength : undefined,
      obliquity: (lattice.obliquity === true) ? true : undefined,
      tiltShare: (lattice.tiltShare > 0 || lattice.tiltShare < 0) ? lattice.tiltShare : undefined,
      tiltVector: (lattice.tiltVector !== undefined && lattice.tiltVector !== null) ? lattice.tiltVector : undefined,
      // M10c: per-reflection terms held in the basis (the held refit)
      reflections: (lattice.reflections !== undefined && lattice.reflections !== null) ? lattice.reflections : undefined,
      // M10f (design 7.24): the vane lines held (stored against the centre
      // before the alignment, which the held state does not draw)
      vaneLines: (lattice.vaneLines !== undefined && lattice.vaneLines !== null) ? lattice.vaneLines : undefined
   };
   // M9b: a lattice with copies (design 7.17) carries them and the edge
   // width that was fitted with them; any other lattice is drawn as before
   if ( lattice.copies !== undefined && lattice.copies !== null && lattice.copies.length > 0 )
   {
      out.copies = MLRCopyLatticeCopies( lattice.copies );
      out.edgeWidth = (lattice.edgeWidth > 0) ? lattice.edgeWidth : 0;
   }
   return out;
}

/*
 * The fit-state fields of an initial lattice (options.initial, M7): an
 * MLRLattice, or a plain { K, s, discRadius, epsilon, cx, cy, sx, sy, ... }.
 * Fields that are absent keep the scan state's values.
 */
function MLRLatticeInitialState( initial )
{
   const out = {};
   const centre = (initial.patternCentre !== undefined) ? initial.patternCentre :
                  ((initial.cx !== undefined) ? { x: initial.cx, y: initial.cy } : null);
   if ( centre !== null )
   {
      out.cx = centre.x;
      out.cy = centre.y;
   }
   const source = (initial.star !== undefined && initial.star !== null) ? initial.star :
                  ((initial.sx !== undefined) ? { x: initial.sx, y: initial.sy } : null);
   if ( source !== null )
   {
      out.sx = source.x;
      out.sy = source.y;
   }
   for ( const key of [ "discRadius", "epsilon", "band", "gradients", "phi", "kappa",
                        "edgeWidth", "holeEdgeWidth", "edgeTail", "edgeTailLength", "obliquity", "tiltShare", "tiltVector" ] )
      if ( initial[key] !== undefined && initial[key] !== null )
         out[key] = (key === "gradients") ? Array.from( initial[key] ) : initial[key];
   if ( initial.vanes !== undefined && initial.vanes !== null )
      out.vanes = MLRCopyVanes( Object.assign( {}, initial.vanes, { mode: "model" } ) );
   // M9b: a lattice whose vane rule drew no shadows keeps none
   else if ( initial.vaneRule !== undefined && initial.vaneRule !== null && !initial.vaneRule.rendered )
      out.vanes = null;
   // M9b: a lattice with copies is refitted with them held (design 7.17)
   if ( initial.copies !== undefined && initial.copies !== null && initial.copies.length > 0 )
   {
      out.copies = MLRCopyLatticeCopies( initial.copies );
      out.edgeWidth = (initial.edgeWidth > 0) ? initial.edgeWidth : 0;
   }
   if ( initial.copiesFit !== undefined && initial.copiesFit !== null )
      out.copiesFit = initial.copiesFit;
   return out;
}

/*
 * Holds an accepted lattice for the next pass: its model is subtracted from
 * the geometry image and from every channel's maps (both in place), and K
 * within MLR_FIT_SECOND_EXCLUSION of it is added to exclude.
 */
function MLRLatticeHold( problem, lattice, geometryImage, perChannelImages, exclude )
{
   const n = problem.levels.fit.grid.n;
   exclude.push( [ lattice.K*(1 - MLR_FIT_SECOND_EXCLUSION), lattice.K*(1 + MLR_FIT_SECOND_EXCLUSION) ] );
   const modelGeo = MLRLatticeModelOnLevel( problem, problem.levels.fit, lattice, lattice.amplitudes );
   for ( let q = 0; q < n; ++q )
   {
      geometryImage.supp[q] -= modelGeo[q];
      geometryImage.mean[q] -= modelGeo[q];
   }
   for ( let c = 0; c < perChannelImages.length; ++c )
   {
      const model = MLRLatticeModelOnLevel( problem, problem.levels.fit, lattice, lattice.perChannel[c].amplitudes );
      for ( let q = 0; q < n; ++q )
      {
         perChannelImages[c].supp[q] -= model[q];
         perChannelImages[c].mean[q] -= model[q];
      }
   }
}

// ----------------------------------------------------------------------------
// The second-lattice rule (design revision 8, section 7.6; M9b package E2)
// ----------------------------------------------------------------------------

/*
 * Seeds of a second lattice from the measured zero orders of the source
 * (design 7.6): a surface whose zero order has radius R0 has K2 = R0/NA,
 * with NA = discRadius1/K1 of the first lattice (one telescope, one pupil),
 * its pattern centre at the zero order's centre and its disc radius R0.
 * zeroOrders: [ { cx, cy, R0 } ].
 */
function MLRLatticeZeroOrderSeeds( first, zeroOrders )
{
   const seeds = [];
   const NA = first.discRadius/first.K;
   if ( !(NA > 0) )
      return seeds;
   for ( const e of zeroOrders )
      if ( e !== null && e.R0 > 0 && e.cx === e.cx && e.cy === e.cy )
         seeds.push( { K: e.R0/NA, centre: { x: e.cx, y: e.cy }, discRadius: e.R0,
                       source: "zeroOrder " + e.R0.toFixed( 1 ) } );
   return seeds;
}

/*
 * The footprint of a lattice on a level: 1 where its discs (every class at
 * unit amplitude, its fitted pupil) reach, grown by its edge width (at least
 * one block). Uint8Array of the grid.
 */
function MLRLatticeFootprint( problem, level, lattice )
{
   const grid = level.grid;
   const ones = new Float64Array( lattice.amplitudes.length ).fill( 1 );
   const model = MLRLatticeModelOnLevel( problem, level, lattice, ones );
   const F = grid.factor;
   const w = Math.max( lattice.edgeWidth || 0, lattice.holeEdgeWidth || 0 );
   const grow = Math.max( 1, Math.ceil( w/F ) );
   const W = grid.width;
   const H = grid.height;
   const a = new Uint8Array( grid.n );
   for ( let q = 0; q < grid.n; ++q )
      if ( model[q] > 1e-6 )
         a[q] = 1;
   // a square dilation, rows then columns
   const b = new Uint8Array( grid.n );
   for ( let j = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i )
         if ( a[j*W + i] )
            for ( let k = Math.max( 0, i - grow ); k <= Math.min( W - 1, i + grow ); ++k )
               b[j*W + k] = 1;
   const c = new Uint8Array( grid.n );
   for ( let i = 0; i < W; ++i )
      for ( let j = 0; j < H; ++j )
         if ( b[j*W + i] )
            for ( let k = Math.max( 0, j - grow ); k <= Math.min( H - 1, j + grow ); ++k )
               c[k*W + i] = 1;
   return c;
}

/*
 * The nearest ratio p/q of small whole numbers (1 to 4) to r, and its
 * relative distance.
 */
function MLRLatticeSmallRatio( r )
{
   let best = { p: 1, q: 1, distance: Math.abs( r - 1 ) };
   for ( let p = 1; p <= 4; ++p )
      for ( let q = 1; q <= 4; ++q )
      {
         const d = Math.abs( r/(p/q) - 1 );
         if ( d < best.distance )
            best = { p, q, distance: d };
      }
   return best;
}

/*
 * Tests 2 to 5 of the second-lattice rule of design 7.6 for a second
 * lattice L2 (fitted with its pupil tied to the first's, L1) on the data
 * with L1 held (test 1, the usual thresholds, is L2.accepted):
 *
 *  2. the same pupil: refined again with epsilon and the disc radius free
 *     (MLR_FIT_SECOND_PUPIL_EVALUATIONS), they move by under 0.04 and 5 %;
 *  3. a peak in K: its score at K2 exceeds the score at K2 (1 +/- 0.04) (the
 *     disc radius scaled with K, the rest held, amplitudes solved) by 30 %;
 *  4. evidence of its own: at least two classes at 3 sigma with positive
 *     amplitudes on the pixels outside L1's footprint (grown by its edge
 *     width);
 *  5. K2 outside +/- 5 % of K1.
 *
 * images: { geometry (the fit-level image with L1 held), fine (2 bF data) }.
 * Returns { thresholds, samePupil, peak, ownEvidence, differentK, passed,
 *           values: { ... } }.
 */
function MLRLatticeSecondTests( problem, images, L1, L2 )
{
   MLRHeartbeat( "secondLattice" );
   const v = {};
   const state2 = MLRLatticeToState( L2 );
   const ratio = L2.K/L1.K;
   v.ratio = ratio;
   const small = MLRLatticeSmallRatio( ratio );
   v.smallRatio = small.p + "/" + small.q;
   v.coincident = (ratio >= 0.75 && ratio <= 1.35) || small.distance <= 0.04;

   // 2. the same pupil (the caller has restored the free pupil: epsilon as
   // the problem fits it, the disc ratio free)
   const refine = problem.levels.refine;
   const spec = MLRLatticeRefineSpec( problem, state2 );
   // (M9b merge) a start that the refinement's bounds reject (a free source
   // beyond its bound, for instance) leaves every trial out of bounds and
   // the pupil unmoved: the test then cannot be made and does not pass (on
   // the contributed OIII master the 0.89 K alias passed it so, both moves
   // exactly 0)
   const startOk = MLRLatticeVectorState( problem, spec, state2, MLRLatticeStateVector( problem, spec, state2 ), state2 ) !== null;
   const freed = startOk ? MLRLatticeRefineStage( problem, refine, images.fine, state2, spec,
                                                  MLR_FIT_SECOND_PUPIL_EVALUATIONS, false ).state : state2;
   v.epsilonFree = freed.epsilon;
   v.discFree = freed.discRadius;
   v.pupilRefined = startOk;
   v.epsilonMove = Math.abs( (freed.epsilon || 0) - (L2.epsilon || 0) );
   v.discMove = Math.abs( freed.discRadius/L2.discRadius - 1 );
   const samePupil = startOk && v.epsilonMove < problem.secondLatticePupil.epsilon &&
                     v.discMove < problem.secondLatticePupil.radius;

   // 3. a peak in K (on the 2 bF grid, the robust weights of L2's state)
   const basis2 = MLRLatticeBasis( refine, state2, problem );
   const robust = MLRLatticeRobustSolve( refine, images.fine.values, images.fine.weights, basis2.images );
   const ScoreAt = f =>
   {
      const st = Object.assign( {}, state2, { K: state2.K*f, discRadius: state2.discRadius*f } );
      return MLRLatticeSolveSystem( robust.sys, MLRLatticeBasis( refine, st, problem ).images, { covariance: false } ).score;
   };
   v.gain = robust.solution.score;
   v.gainLow = ScoreAt( 1 - MLR_FIT_SECOND_PEAK_STEP );
   v.gainHigh = ScoreAt( 1 + MLR_FIT_SECOND_PEAK_STEP );
   const side = Math.max( v.gainLow, v.gainHigh, 0 );
   v.peakRatio = (side > 0) ? v.gain/side : Infinity;
   const peak = v.gain > 0 && v.gain >= (1 + problem.secondLatticePeak)*side;

   // 4. evidence of its own, outside the first lattice's footprint
   const fit = problem.levels.fit;
   const foot = MLRLatticeFootprint( problem, fit, L1 );
   const w = Float64Array.from( images.geometry.wMean );
   let outside = 0;
   for ( let q = 0; q < w.length; ++q )
      if ( foot[q] )
         w[q] = 0;
      else if ( w[q] > 0 )
         ++outside;
   const basisFit = MLRLatticeBasis( fit, state2, problem );
   const own = MLRLatticeRobustSolve( fit, images.geometry.mean, w, basisFit.images );
   const classes = [];
   for ( let j = 0; j < basisFit.classes.length && j < own.solution.x.length; ++j )
      if ( own.solution.x[j] > 0 && own.solution.x[j] >= MLR_FIT_SECOND_CLASS_Z*own.solution.sigma[j] )
         classes.push( basisFit.classes[j].id );
   v.ownClasses = classes;
   v.outsidePixels = outside;
   const ownEvidence = classes.length >= problem.secondLatticeClasses;

   // 5. not the same lattice
   const differentK = Math.abs( ratio - 1 ) > MLR_FIT_SECOND_SAME_K;
   const thresholds = L2.accepted === true;
   return { thresholds, samePupil, peak, ownEvidence, differentK,
            passed: thresholds && samePupil && peak && ownEvidence && differentK, values: v };
}

/*
 * A compact record of a second-lattice candidate that the rule did not
 * accept ("candidate, not removed"; design 7.6), for the report.
 */
function MLRLatticeSecondCandidate( L, tests, z, note )
{
   return {
      K: (L !== null) ? L.K : NaN, s: (L !== null) ? L.s : NaN, z,
      discRadius: (L !== null) ? L.discRadius : NaN, epsilon: (L !== null) ? L.epsilon : NaN,
      hMm: (L !== null) ? L.hMm : NaN,
      patternCentre: (L !== null) ? { x: L.patternCentre.x, y: L.patternCentre.y } : null,
      score: (L !== null) ? L.score : NaN, nullScore: (L !== null) ? L.nullScore : NaN,
      sumZ: (L !== null) ? L.sumZ : NaN, tests, accepted: false, corroboratedBy: null,
      note: note || "candidate, not removed"
   };
}

// ----------------------------------------------------------------------------
// Lattice copies in a master (design 7.17, M9b; R14)
// ----------------------------------------------------------------------------

#define MLR_COPIES_MAX                     3        // maxCopies
#define MLR_COPIES_MIN_WEIGHT              0.15     // copiesMinWeight
#define MLR_COPIES_F                       9        // copiesF: Delta RSS/sigma^2 per added parameter
#define MLR_COPIES_SHARPER                 0.75     // copiesSharper (R14: 0.36 to 0.72 measured)
#define MLR_COPIES_MIN_EDGE_BLOCKS         3        // copiesMinEdge = max( 3 blocks, ...
#define MLR_COPIES_MIN_EDGE_FRESNEL        2        // ... 2 Fresnel scales (R14) )
#define MLR_COPIES_MIN_SEP_BLOCKS          2        // copiesMinSeparation = max( 2 blocks, ...
#define MLR_COPIES_MIN_SEP_EDGE            0.5      // ... half the copies' ramp (R14) )
#define MLR_COPIES_MAX_SEP_X1              0.4      // copiesMaxSeparation = min( 2 tiltBound K, 0.4 X1 )
#define MLR_COPIES_TILT_BOUND              0.03     // rad, the tiltBound of revision 8.1
#define MLR_COPIES_MIRROR_BLOCKS           2        // copiesMirrorTol = max( 3 sigma, 2 blocks )
#define MLR_COPIES_EVALUATIONS             100      // per trial, the same for the single lattice
#define MLR_COPIES_REFIT_EVALUATIONS       150      // the refinement with the copies held
#define MLR_COPIES_SHARE_TOLERANCE         0.15     // flip-pair weights against the orientation shares
#define MLR_COPIES_TRANSLATION             0.25     // test 3: 25 % of the separation (plus 3 sigma)
#define MLR_COPIES_TRANSLATION_EVALUATIONS 40
#define MLR_COPIES_EDGE_MAX                0.30     // edge-width bound, of the disc radius

/*
 * A copy of a copies list [ { dx, dy, weight, sigma } ].
 */
function MLRCopyLatticeCopies( copies )
{
   return copies.map( c => ( { dx: c.dx, dy: c.dy, weight: c.weight, sigma: (c.sigma >= 0) ? c.sigma : 0 } ) );
}

/*
 * The sparse basis of a state with copies (design 7.17): each class image is
 * the weighted sum of the class images of every copy, each copy drawn
 * through the same map from the same source with its own pattern centre
 * (MLRLatticeCopyCentres()). gs: { geometry, star } of the first copy;
 * classes: a subset (or null for all). Returns { classes, images }.
 */
function MLRLatticeCopiesBasis( level, state, problem, gs, classes, edgeWidth )
{
   const x = (state.sx === state.sx && state.sx !== undefined) ? state.sx : problem.star.x;
   const y = (state.sy === state.sy && state.sy !== undefined) ? state.sy : problem.star.y;
   const list = MLRLatticeCopyCentres( state.cx, state.cy, state.copies );
   const n = level.grid.n;
   if ( level.copyAccum === undefined )
   {
      level.copyAccum = new Float64Array( n );
      level.copyMark = new Uint8Array( n );
      level.copyList = new Int32Array( n );
   }
   const acc = level.copyAccum;
   const mark = level.copyMark;
   const L = level.copyList;
   const per = [];
   let cls = null;
   for ( const c of list )
   {
      const star = MLRStarForPatternCentre( x, y, c.cx, c.cy, state.K );
      const b = MLRLatticeRender( level, star, gs.geometry, { classes, edgeWidth } );
      per.push( b.images );
      cls = b.classes;
   }
   const images = [];
   for ( let j = 0; j < cls.length; ++j )
   {
      let count = 0;
      for ( let k = 0; k < list.length; ++k )
      {
         const wk = list[k].weight;
         const im = per[k][j];
         for ( let p = 0; p < im.index.length; ++p )
         {
            const q = im.index[p];
            if ( mark[q] === 0 )
            {
               mark[q] = 1;
               L[count++] = q;
            }
            acc[q] += wk*im.value[p];
         }
      }
      const index = L.slice( 0, count );
      const value = new Float32Array( count );
      for ( let t = 0; t < count; ++t )
      {
         const q = index[t];
         value[t] = acc[q];
         acc[q] = 0;
         mark[q] = 0;
      }
      images.push( { index, value } );
   }
   return { classes: cls, images };
}

/*
 * The limits of the copies rule for a lattice (design 7.12 and 7.17, with
 * R14): the edge width above which copies are tried, the separation
 * bounds (the lower one as a function of the copies' own ramp), the mirror
 * tolerance (as a function of the centres' sigma).
 */
function MLRCopiesLimits( problem, lattice )
{
   const o = problem.copies;
   const block = problem.levels.fit.grid.factor;
   const ratio = (problem.pitchUm > 0 && problem.sImgUm > 0) ? problem.pitchUm/problem.sImgUm : 1;
   const fresnel = Math.sqrt( Math.max( 0, lattice.s*lattice.K*ratio ) );
   const minEdge = (o.minEdge !== null) ? o.minEdge :
                   Math.max( MLR_COPIES_MIN_EDGE_BLOCKS*block, MLR_COPIES_MIN_EDGE_FRESNEL*fresnel );
   const X1 = MLRLadderRadius( lattice.K, lattice.s, 1 );
   const maxSeparation = (o.maxSeparation !== null) ? o.maxSeparation :
                         Math.min( 2*o.tiltBound*lattice.K, MLR_COPIES_MAX_SEP_X1*X1 );
   return {
      block, fresnel, minEdge, maxSeparation,
      // the rendered ramp of an edge width ew at the fit factor
      Ramp: ew => Math.sqrt( block*block + ew*ew ),
      MinSeparation: ew => (o.minSeparation !== null) ? o.minSeparation :
                           Math.max( MLR_COPIES_MIN_SEP_BLOCKS*block, MLR_COPIES_MIN_SEP_EDGE*Math.sqrt( block*block + ew*ew ) ),
      MirrorTol: sigma => (o.mirrorTol !== null) ? o.mirrorTol :
                          Math.max( 3*((sigma > 0 && sigma < Infinity) ? sigma : 0), MLR_COPIES_MIRROR_BLOCKS*block )
   };
}

/*
 * Nelder-Mead over a parameter vector v of a copies trial: build( v ) gives
 * the state (or null outside the bounds); the objective is that of
 * MLRLatticeObjective() on a fixed system. Returns { state, f, v }.
 */
function MLRCopiesMinimize( objective, build, x0, steps, budget )
{
   const f0 = objective( build( x0 ) );
   if ( !(budget > x0.length + 1) )
      return { state: build( x0 ), f: f0, v: Float64Array.from( x0 ) };
   const nm = MLRNelderMeadMinimize( u =>
   {
      const v = new Float64Array( u.length );
      for ( let k = 0; k < u.length; ++k )
         v[k] = x0[k] + u[k]*steps[k];
      return objective( build( v ) );
   }, new Float64Array( x0.length ), { step: 1, maxEvaluations: budget, fTolerance: 1e-10, xTolerance: 1e-3 } );
   const v = new Float64Array( x0.length );
   for ( let k = 0; k < v.length; ++k )
      v[k] = x0[k] + nm.x[k]*steps[k];
   const s = build( v );
   if ( s === null || !(nm.fx <= f0) )
      return { state: build( x0 ), f: f0, v: Float64Array.from( x0 ) };
   return { state: s, f: nm.fx, v };
}

/*
 * The best of a list of start vectors by the objective (one solve each).
 */
function MLRCopiesBestStart( objective, build, starts )
{
   let best = null;
   let bestF = Infinity;
   for ( const v of starts )
   {
      const f = objective( build( v ) );
      if ( f < bestF )
      {
         bestF = f;
         best = v;
      }
   }
   return best;
}

/*
 * The shared geometry a copies trial refines with the copies (and the single
 * lattice with its wide edge, from the same start): K, the disc radius (as
 * its ratio to K/(2N)) and epsilon for an obstructed train. A doubled
 * pattern biases the single lattice's K and disc radius (flippedPierSides:
 * -0.5 % and -1.5 %), which copies held at that geometry make up for with a
 * shorter split and a softer edge. Returns { x0, steps, Apply( state, v, at )
 * (null outside the bounds of the refinement) }.
 */
function MLRCopiesGeometryTail( problem, base )
{
   const obstructed = problem.epsilon0 > 0 && problem.fitEpsilon;
   const ratio0 = base.discRadius/problem.SeedDisc( base.K );
   const x0 = obstructed ? [ base.K, ratio0, base.epsilon ] : [ base.K, ratio0 ];
   const steps = obstructed ? [ 0.003*base.K, 0.01, 0.01 ] : [ 0.003*base.K, 0.01 ];
   function Apply( state, v, at )
   {
      if ( state === null )
         return null;
      const K = v[at];
      const ratio = v[at + 1];
      if ( !(Math.abs( K/base.K - 1 ) <= 0.05) || !(Math.abs( ratio - 1 ) <= MLR_FIT_DISC_BOUND*problem.discBoundScale) )
         return null;
      const out = Object.assign( state, { K, discRadius: ratio*problem.SeedDisc( K ) } );
      if ( obstructed )
      {
         const e = v[at + 2];
         if ( !(e >= problem.epsilonRange[0] && e <= problem.epsilonRange[1]) )
            return null;
         out.epsilon = e;
      }
      return out;
   }
   return { x0, steps, Apply };
}

/*
 * Mirror line of a flip pair (design 4.8): the second centre predicted for a
 * first centre c1 is c2 = 2 x* - c1 + 2 k q, k within +/- offsetBound.
 * Returns the distance of c2 from that segment and the k of the nearest
 * point.
 */
function MLRCopiesMirrorMiss( c1, c2, star, q )
{
   const px = 2*star.x - c1.x;
   const py = 2*star.y - c1.y;
   const qq = q.x*q.x + q.y*q.y;
   let k = 0;
   if ( qq > 0 )
   {
      k = ((c2.x - px)*q.x + (c2.y - py)*q.y)/(2*qq);
      k = Math.max( -MLR_FIT_OFFSET_BOUND, Math.min( MLR_FIT_OFFSET_BOUND, k ) );
   }
   return { miss: Math.hypot( c2.x - (px + 2*k*q.x), c2.y - (py + 2*k*q.y) ), k };
}

/*
 * Test 3 of design 7.17, a translation: the displacement of each added copy
 * fitted on the first-order classes alone and on the outer classes alone
 * (each subset's own data, the other classes' discs left out of the fit).
 * They agree when they differ by at most 25 % of the displacement plus
 * three times their combined sigma (choice made in M9b: R14 shows a real
 * translation differing by 9 and 18 px at first and second order through
 * the registration's rotation, and on a deep master the sigma alone would
 * reject it). Untestable (passed, with a note) when no outer class is
 * significant. Returns { passed, testable, copies: [ { first, outer,
 * sigmaFirst, sigmaOuter, difference, tolerance } ] }.
 */
function MLRCopiesTranslation( problem, level, image, state, lattice )
{
   const all = MLRLatticeBasis( level, state, problem );
   const classes = all.classes;
   const first = [];
   const outer = [];
   for ( let j = 0; j < classes.length; ++j )
   {
      if ( all.images[j].index.length === 0 )
         continue;
      if ( classes[j].i === 1 )
         first.push( j );
      else if ( j < lattice.amplitudes.length && lattice.amplitudes[j] > 0 &&
                lattice.amplitudes[j] >= 3*lattice.sigma[j] )
         outer.push( j );
   }
   if ( first.length === 0 || outer.length === 0 )
      return { passed: true, testable: false, copies: [] };
   const F = level.grid.factor;
   function Subset( keep )
   {
      const keepSet = new Set( keep );
      const excluded = new Uint8Array( level.grid.n );
      for ( let j = 0; j < classes.length; ++j )
         if ( !keepSet.has( j ) )
            for ( const q of all.images[j].index )
               excluded[q] = 1;
      const w = new Float64Array( level.grid.n );
      for ( let q = 0; q < w.length; ++q )
         w[q] = excluded[q] ? 0 : image.weights[q];
      const Images = st =>
      {
         if ( st === null )
            return null;
         const b = MLRLatticeBasis( level, st, problem ).images;
         for ( let j = 0; j < b.length; ++j )
            if ( !keepSet.has( j ) )
               b[j] = { index: new Int32Array( 0 ), value: new Float32Array( 0 ) };
         return b;
      };
      const robust = MLRLatticeRobustSolve( level, image.values, w, Images( state ) );
      const sys = robust.sys;
      const rss0 = Math.max( robust.solution.rss, 1e-300 );
      const sumW = Math.max( 1, sys.sumW );
      const Objective = st =>
      {
         const b = Images( st );
         if ( b === null )
            return Infinity;
         ++problem.evaluations;
         return MLRLatticeSolveSystem( sys, b, { covariance: false } ).rss/rss0;
      };
      return { Objective, sumW };
   }
   const sets = [ Subset( first ), Subset( outer ) ];
   const out = [];
   let passed = true;
   for ( let k = 0; k < state.copies.length; ++k )
   {
      const fitted = [];
      for ( const set of sets )
      {
         const Build = v =>
         {
            const copies = MLRCopyLatticeCopies( state.copies );
            copies[k].dx = v[0];
            copies[k].dy = v[1];
            return Object.assign( {}, state, { copies } );
         };
         const x0 = Float64Array.from( [ state.copies[k].dx, state.copies[k].dy ] );
         const r = MLRCopiesMinimize( set.Objective, Build, x0, [ 0.5*F, 0.5*F ],
                                      MLR_COPIES_TRANSLATION_EVALUATIONS );
         // sigma per axis from the curvature of the chi^2 (Objective sumW)
         const h = 0.5*F;
         const sig = [];
         for ( let a = 0; a < 2; ++a )
         {
            const vp = Float64Array.from( r.v );
            const vm = Float64Array.from( r.v );
            vp[a] += h;
            vm[a] -= h;
            const c = (set.Objective( Build( vp ) ) - 2*r.f + set.Objective( Build( vm ) ))*set.sumW/(h*h);
            sig.push( (c > 0) ? Math.sqrt( 2/c ) : Infinity );
         }
         fitted.push( { d: { x: r.v[0], y: r.v[1] }, sigma: Math.hypot( sig[0], sig[1] ) } );
      }
      const d = Math.hypot( state.copies[k].dx, state.copies[k].dy );
      const difference = Math.hypot( fitted[0].d.x - fitted[1].d.x, fitted[0].d.y - fitted[1].d.y );
      const sigma = Math.hypot( fitted[0].sigma, fitted[1].sigma );
      const tolerance = MLR_COPIES_TRANSLATION*d + 3*sigma;
      const ok = difference <= tolerance;
      passed = passed && ok;
      out.push( { first: fitted[0].d, outer: fitted[1].d, sigmaFirst: fitted[0].sigma, sigmaOuter: fitted[1].sigma,
                  difference, tolerance, passed: ok } );
   }
   return { passed, testable: true, copies: out };
}

/*
 * The centres of a copies state as [ { x, y, weight } ], heaviest first.
 */
function MLRCopiesCentreList( state )
{
   const list = MLRLatticeCopyCentres( state.cx, state.cy, state.copies ).map( c => ( { x: c.cx, y: c.cy, weight: c.weight } ) );
   return list.sort( ( a, b ) => b.weight - a.weight );
}

/*
 * A copies state re-anchored on its heaviest copy (the lattice's pattern
 * centre is the first copy's, design 6.3).
 */
function MLRCopiesReanchor( state )
{
   const list = MLRCopiesCentreList( state );
   const a = list[0];
   return Object.assign( {}, state, {
      cx: a.x, cy: a.y,
      copies: list.slice( 1 ).map( c => ( { dx: c.x - a.x, dy: c.y - a.y, weight: c.weight, sigma: 0 } ) )
   } );
}

/*
 * The tests 2, 4 and 5 of design 7.17 (as changed by R14) of a copies
 * state against the single lattice: sharper, separation, weights. shares:
 * the expected weights of a flip pair (orientation counts), or null.
 */
function MLRCopiesShapeTests( problem, limits, state, singleEdge, shares )
{
   const list = MLRCopiesCentreList( state );
   let minPair = Infinity;
   let maxSep = 0;
   for ( let a = 0; a < list.length; ++a )
      for ( let b = a + 1; b < list.length; ++b )
      {
         const d = Math.hypot( list[a].x - list[b].x, list[a].y - list[b].y );
         minPair = Math.min( minPair, d );
         maxSep = Math.max( maxSep, d );
      }
   const rampCopies = limits.Ramp( state.edgeWidth );
   const rampSingle = limits.Ramp( singleEdge );
   const minSeparation = limits.MinSeparation( state.edgeWidth );
   // test 2 on the fitted edge widths; an edge width under one block is as
   // sharp as the grid resolves (choice made in M9b: on ramps that include
   // the block, a pair whose single lattice is already under a block could
   // never be "sharper", flippedPierSidesShares: 0.80 at F 700 per parameter)
   const sharper = state.edgeWidth <= problem.copies.sharper*singleEdge || state.edgeWidth <= limits.block;
   const separation = minPair >= minSeparation && maxSep <= limits.maxSeparation;
   let weights = list.every( c => c.weight >= problem.copies.minWeight );
   if ( weights && shares !== null && list.length === 2 )
   {
      const lo = Math.min( shares[0], shares[1] );
      weights = Math.abs( list[1].weight - lo ) <= MLR_COPIES_SHARE_TOLERANCE;
   }
   return { sharper, separation, weights, rampCopies, rampSingle, minPair, maxSeparation: maxSep, minSeparation,
            weightsList: list.map( c => c.weight ) };
}

/*
 * The copies trial of design 7.17 (M9b, with R14) on an accepted lattice,
 * after the kappa step: returns the lattice unchanged (with copiesFit, the
 * report of the trial) or a new lattice with copies, refined again with them
 * held and finished. See design 7.17 for the rule; the choices made in M9b
 * are listed in the file's M9b notes (MLRLatticeCopiesNotes) and in the
 * report of the trial.
 */
function MLRLatticeTryCopies( problem, refineImages, images, lattice, scan, id )
{
   MLRHeartbeat( "copies" );
   const mode = problem.fitCopies;
   if ( mode === false || mode === "off" )
      return lattice;
   if ( !(lattice.accepted || (problem.forced === true && lattice.confirmed === true)) || !(problem.maxEvaluations > 0) )
      return lattice;
   if ( lattice.copiesFit !== null && lattice.copiesFit !== undefined )
      return lattice;                   // carried from the lattice it was refitted from
   const flags = (problem.imageFlags !== null) ? problem.imageFlags : {};
   const report = { tried: false, kind: "none", via: "", accepted: false, corroborated: false, label: "none",
                    message: "", reason: "", F: NaN, separation: NaN, mirrorMiss: NaN, k1: NaN, edgeWidth: NaN,
                    singleEdgeWidth: NaN, minEdge: NaN, trials: [] };
   lattice.copiesFit = report;
   if ( flags.warped === true || flags.singleSub === true )
   {
      report.reason = (flags.warped === true) ? "never on a warped image (a warp is not a translation)" :
                                                "never on a single sub";
      return lattice;
   }
   const limits = MLRCopiesLimits( problem, lattice );
   report.minEdge = limits.minEdge;
   // the trials run on the 2 bF grid of the refinement; the winner is
   // polished on the fit grid (bF), where copies one or two refinement
   // blocks apart are resolved (flippedPierSides: 66 px on 2 bF, 70 px on
   // bF, against 72 px)
   const level = problem.levels.refine;
   const image = refineImages.fine;
   const base = Object.assign( MLRLatticeToState( lattice ), { passbandSamples: 0, maxOrderCap: 0 } );
   // the vanes as modelled shadows at the train's seed in every trial (the
   // single lattice included): a lattice whose wide edge sent its vanes to
   // mask mode would otherwise leave each copy's shadows unexplained, and
   // copies would make up for it with a softer edge (flippedPierSides)
   if ( problem.vanes0 !== null )
      base.vanes = MLRCopyVanes( problem.vanes0 );
   const basis0 = MLRLatticeBasis( level, base, problem );
   const robust = MLRLatticeRobustSolve( level, image.values, image.weights, basis0.images );
   const sys = robust.sys;
   const rss0 = Math.max( robust.solution.rss, 1e-300 );
   const sumW = Math.max( 1, sys.sumW );
   const Objective = st => (st === null) ? Infinity : MLRLatticeObjective( problem, sys, st, rss0 );
   const F = level.grid.factor;
   const maxEdge = MLR_COPIES_EDGE_MAX*lattice.discRadius;
   const budget = problem.copies.evaluations;
   const star = { x: lattice.star.x, y: lattice.star.y };
   const c0 = { x: lattice.patternCentre.x, y: lattice.patternCentre.y };
   const Moved = ( x, y ) => Math.hypot( x - c0.x, y - c0.y ) > 0.5*lattice.discRadius;

   // the single lattice's edge width (the trigger): a 1-D search unless the
   // lattice already carries a fitted width
   let singleEdge = (lattice.edgeWidth > 0) ? lattice.edgeWidth : -1;
   if ( !(singleEdge >= 0) )
   {
      const gs = MLRGoldenSectionMinimize( w => Objective( Object.assign( {}, base, { edgeWidth: w } ) ), 0, maxEdge,
                                           { tolerance: Math.max( 0.5, 0.25*F ) } );
      singleEdge = gs.x;
   }
   report.singleEdgeWidth = singleEdge;
   const mixed = flags.mixedOrientations === true || flags.mixedPierSides === true;
   if ( !(mode === true || mixed || singleEdge > limits.minEdge) )
   {
      report.reason = "not tried: the edges (" + singleEdge.toFixed( 1 ) + " px) are not wider than copiesMinEdge (" +
                      limits.minEdge.toFixed( 1 ) + " px) and the image is not known to mix orientations";
      return lattice;
   }
   report.tried = true;

   // Every trial (the single lattice with its wide edge included) runs the
   // same way from its best start: Nelder-Mead over its parameters and the
   // shared geometry (K, the disc radius, epsilon). With copiesGradients the
   // class gradients are refitted after it and a second Nelder-Mead of half
   // the budget follows (off by default: with the vanes modelled it moves
   // the flippedPierSides pair by under 1 px and costs a third more).
   function Trial( buildWith, starts, steps, gradients0 )
   {
      let gradients = gradients0;
      const Build = v => buildWith( v, gradients );
      const x0 = MLRCopiesBestStart( Objective, Build, starts );
      if ( x0 === null )
         return null;
      let r = MLRCopiesMinimize( Objective, Build, x0, steps, budget );
      if ( problem.copies.gradients && problem.fitGradient && r.state !== null )
      {
         gradients = MLRLatticeClassGradients( problem, sys, r.state, rss0 ).gradients;
         r = MLRCopiesMinimize( Objective, Build, r.v, steps, Math.round( budget/2 ) );
      }
      return (r.state === null) ? null : Object.assign( r, { build: Build, steps } );
   }

   // the single lattice, refined over its centre and edge width (the
   // reference of test 1, from the same start and with the same budget)
   const geo = MLRCopiesGeometryTail( problem, base );
   const single = Trial( ( v, g ) => (Moved( v[0], v[1] ) || !(v[2] >= 0 && v[2] <= maxEdge)) ? null :
                            geo.Apply( Object.assign( {}, base, { gradients: g, cx: v[0], cy: v[1], edgeWidth: v[2] } ), v, 3 ),
                         // the start is held inside this trial's bound: a width fitted at the main fit's
                         // own bound can come out a hair above it (IC2220: 123.6 against 123.3 px), and
                         // a refused start left the copies untried
                         [ Float64Array.from( [ c0.x, c0.y, Math.min( singleEdge, maxEdge ) ].concat( geo.x0 ) ) ],
                         [ 0.5*F, 0.5*F, Math.max( F, 0.1*singleEdge ) ].concat( geo.steps ), base.gradients );
   if ( single === null )
   {
      report.reason = "the single lattice could not be refined";
      return lattice;
   }
   singleEdge = single.state.edgeWidth;
   report.singleEdgeWidth = singleEdge;
   const edgeStarts = [ 0.4*singleEdge ];
   // start separations: geometric from the smallest resolvable one to the
   // largest allowed (factors 1.5)
   const separations = [];
   for ( let d = limits.MinSeparation( 0 ); d <= limits.maxSeparation*1.0001; d *= 1.5 )
      separations.push( d );

   // orientation shares (R14: the shares that matter are the orientations');
   // M11c (D99): by integration weight when the log or the history gave them
   let shares = null;
   const counts = flags.orientationCounts;
   const byWeight = flags.orientationShares;
   if ( Array.isArray( byWeight ) && byWeight.length === 2 && byWeight.every( v => v > 0 ) )
   {
      shares = byWeight.slice();
      report.expectedShares = shares.slice();
      report.sharesFrom = "weight";
   }
   else if ( counts !== undefined && counts !== null )
   {
      const vals = Object.keys( counts ).map( k => counts[k] ).filter( v => v > 0 );
      const total = vals.reduce( ( a, b ) => a + b, 0 );
      if ( vals.length === 2 && total > 0 )
         shares = vals.map( v => v/total );
   }
   const q = { x: star.x - problem.framingCentre.x, y: star.y - problem.framingCentre.y };
   const qLength = Math.hypot( q.x, q.y );
   const kFree = problem.fieldK1 === null && qLength*MLR_FIT_OFFSET_BOUND >= limits.block;

   function Evaluate( kind, r, added, reference, referenceEdge )
   {
      const F1 = (reference.f - r.f)*sumW/Math.max( 1, added );
      const shape = MLRCopiesShapeTests( problem, limits, r.state, referenceEdge, (kind === "flipPair") ? shares : null );
      return { kind, state: r.state, f: r.f, v: r.v, build: r.build, steps: r.steps, F: F1, added, shape,
               beats: F1 >= problem.copies.F };
   }
   function Accepts( t )
   {
      return t.beats && t.shape.sharper && t.shape.separation && t.shape.weights;
   }
   // the translation test (3), run for a trial that passes the others
   function Translation( t )
   {
      t.translation = MLRCopiesTranslation( problem, level, image, t.state, lattice );
      return t.translation.passed;
   }

   const trials = [];
   let flip = null;
   // the flip pair (needs a measured star): c2 = 2 x* - c1 + 2 k1 q, its
   // midpoint on the line x* + k q
   if ( problem.sourceMeasured )
   {
      const k0 = (problem.fieldK1 !== null) ? problem.fieldK1 :
                 ((qLength > 0) ? Math.max( -MLR_FIT_OFFSET_BOUND, Math.min( MLR_FIT_OFFSET_BOUND,
                    ((c0.x - star.x)*q.x + (c0.y - star.y)*q.y)/(qLength*qLength) ) ) : 0);
      const at = kFree ? 5 : 4;
      const Build = ( v, g ) =>
      {
         const k = kFree ? v[2] : k0;
         const w = v[kFree ? 3 : 2];
         const ew = v[kFree ? 4 : 3];
         if ( !(w > 0.01 && w < 0.99) || !(ew >= 0 && ew <= maxEdge) || Math.abs( k ) > MLR_FIT_OFFSET_BOUND )
            return null;
         const c2x = 2*star.x - v[0] + 2*k*q.x;
         const c2y = 2*star.y - v[1] + 2*k*q.y;
         if ( Math.hypot( c2x - v[0], c2y - v[1] ) > 2*limits.maxSeparation || Moved( 0.5*(v[0] + c2x), 0.5*(v[1] + c2y) ) )
            return null;
         return geo.Apply( Object.assign( {}, base, { gradients: g, cx: v[0], cy: v[1], edgeWidth: ew,
                                           copies: [ { dx: c2x - v[0], dy: c2y - v[1], weight: w, sigma: 0 } ] } ), v, at );
      };
      const mx = star.x + k0*q.x;
      const my = star.y + k0*q.y;
      const starts = [];
      for ( const d of separations )
         for ( let a = 0; a < 6; ++a )
            for ( const ew of edgeStarts )
            {
               const t = a*Math.PI/6;
               const tx = 0.5*d*Math.cos( t );
               const ty = 0.5*d*Math.sin( t );
               starts.push( Float64Array.from( (kFree ? [ mx + tx, my + ty, k0, 0.5, ew ] :
                                                         [ mx + tx, my + ty, 0.5, ew ]).concat( geo.x0 ) ) );
            }
      const steps = (kFree ? [ 0.5*F, 0.5*F, 0.005, 0.05, Math.max( F, 0.1*singleEdge ) ] :
                             [ 0.5*F, 0.5*F, 0.05, Math.max( F, 0.1*singleEdge ) ]).concat( geo.steps );
      const r = Trial( Build, starts, steps, base.gradients );
      if ( r !== null )
      {
         flip = Evaluate( "flipPair", r, kFree ? 2 : 1, single, singleEdge );
         flip.k1 = kFree ? r.v[2] : k0;
         flip.via = "predicted";
         trials.push( flip );
      }
   }
   // the free pair: always tried, so that a flip pair is kept only where the
   // data do not reject its constraint (the flip pair is the free pair with
   // its midpoint on the line x* + k q: one parameter fewer)
   let free = null;
   {
      const Build = ( v, g ) =>
      {
         if ( !(v[4] > 0.01 && v[4] < 0.99) || !(v[5] >= 0 && v[5] <= maxEdge) ||
              Math.hypot( v[2], v[3] ) > 2*limits.maxSeparation ||
              Moved( v[0] + v[4]*v[2], v[1] + v[4]*v[3] ) )
            return null;
         return geo.Apply( Object.assign( {}, base, { gradients: g, cx: v[0], cy: v[1], edgeWidth: v[5],
                                           copies: [ { dx: v[2], dy: v[3], weight: v[4], sigma: 0 } ] } ), v, 6 );
      };
      const starts = [];
      for ( const d of separations )
         for ( let a = 0; a < 6; ++a )
            for ( const ew of edgeStarts )
               for ( const w of [ 0.5 ] )
               {
                  const t = a*Math.PI/6;
                  const dx = d*Math.cos( t );
                  const dy = d*Math.sin( t );
                  starts.push( Float64Array.from( [ c0.x - w*dx, c0.y - w*dy, dx, dy, w, ew ].concat( geo.x0 ) ) );
               }
      // the flip pair's result is a start too
      if ( flip !== null )
      {
         const c2 = flip.state.copies[0];
         starts.push( Float64Array.from( [ flip.state.cx, flip.state.cy, c2.dx, c2.dy, c2.weight,
                                           flip.state.edgeWidth ].concat( geo.x0 ) ) );
      }
      const r = Trial( Build, starts, [ 0.5*F, 0.5*F, F, F, 0.05, Math.max( F, 0.1*singleEdge ) ].concat( geo.steps ),
                       base.gradients );
      if ( r !== null )
      {
         free = Evaluate( "free", r, 3, single, singleEdge );
         free.via = "free";
         trials.push( free );
      }
   }
   // The flip pair is kept where the free pair agrees with its constraint:
   // the free pair's second centre within copiesMirrorTol of the mirror line
   // (design 7.17: such a free pair is a flip pair). Choice made in M9b: a
   // geometric test rather than an F test on the one further parameter, which
   // model mismatch alone passes (flippedPierSides: 13 against a gain of
   // 2000 for the pair).
   let winner = null;
   const freeOk = free !== null && Accepts( free ) && Translation( free );
   function MirrorOf( t )
   {
      const fl = MLRCopiesCentreList( t.state );
      const m = MLRCopiesMirrorMiss( fl[0], fl[1], star, q );
      const sigma = (t.translation !== undefined && t.translation.testable) ?
                    Math.max( ...t.translation.copies.map( c => Math.hypot( c.sigmaFirst, c.sigmaOuter ) ) ) : 0;
      return { miss: m.miss, k: m.k, tol: limits.MirrorTol( sigma ) };
   }
   if ( flip !== null && Accepts( flip ) )
   {
      let consistent = true;
      if ( free !== null )
      {
         if ( free.translation === undefined )
            Translation( free );
         const m = MirrorOf( free );
         free.mirror = m;
         consistent = m.miss <= m.tol;
      }
      flip.consistent = consistent;
      if ( consistent && Translation( flip ) )
         winner = flip;
   }
   if ( winner === null && freeOk )
      winner = free;

   // a third copy, only after an accepted pair, judged against the pair
   if ( winner !== null && problem.copies.max >= 3 )
   {
      const pair = winner;
      const pc = MLRLatticeCopyCentres( pair.state.cx, pair.state.cy, pair.state.copies );
      const mean = { x: pc[0].weight*pc[0].cx + pc[1].weight*pc[1].cx, y: pc[0].weight*pc[0].cy + pc[1].weight*pc[1].cy };
      const w2 = pair.state.copies[0].weight;
      const geo3 = MLRCopiesGeometryTail( problem, pair.state );
      const Build = ( v, g ) =>
      {
         if ( !(v[2] > 0.01 && v[2] < 0.6) || !(v[3] >= 0 && v[3] <= maxEdge) ||
              Math.hypot( v[0] - mean.x, v[1] - mean.y ) > 2*limits.maxSeparation )
            return null;
         return geo3.Apply( Object.assign( {}, pair.state, { gradients: g, edgeWidth: v[3], copies: [
            { dx: pair.state.copies[0].dx, dy: pair.state.copies[0].dy, weight: w2*(1 - v[2]), sigma: 0 },
            { dx: v[0] - pair.state.cx, dy: v[1] - pair.state.cy, weight: v[2], sigma: 0 } ] } ), v, 4 );
      };
      const starts = [];
      for ( const d of separations )
         for ( let a = 0; a < 8; ++a )
         {
            const t = a*Math.PI/4;
            starts.push( Float64Array.from( [ mean.x + d*Math.cos( t ), mean.y + d*Math.sin( t ), 0.3,
                                              pair.state.edgeWidth ].concat( geo3.x0 ) ) );
         }
      const r = Trial( Build, starts, [ 0.5*F, 0.5*F, 0.05, Math.max( F, 0.1*singleEdge ) ].concat( geo3.steps ),
                       pair.state.gradients );
      if ( r !== null )
      {
         // the same tests against the pair (sharper: against the pair's ramp)
         const t = Evaluate( "free", r, 3, pair, pair.state.edgeWidth );
         t.via = "third";
         trials.push( t );
         if ( Accepts( t ) && Translation( t ) )
            winner = Object.assign( t, { pairF: pair.F, thirdF: t.F, F: pair.F } );
      }
   }

   report.trials = trials.map( t => ( {
      kind: t.kind, via: t.via, F: t.F, added: t.added, edgeWidth: t.state.edgeWidth,
      separation: t.shape.maxSeparation, minPair: t.shape.minPair, weights: t.shape.weightsList,
      tests: { beats: t.beats, sharper: t.shape.sharper, separation: t.shape.separation, weights: t.shape.weights,
               translation: (t.translation !== undefined) ? t.translation.passed : null },
      rampCopies: t.shape.rampCopies, rampSingle: t.shape.rampSingle, k1: (t.k1 !== undefined) ? t.k1 : NaN,
      translation: (t.translation !== undefined) ? t.translation : null
   } ) );
   const best = trials.reduce( ( b, t ) => (b === null || t.F > b.F) ? t : b, null );
   if ( winner === null )
   {
      report.reason = (trials.length === 0) ? "no trial could be set up" : "tried, not accepted";
      if ( best !== null )
      {
         report.F = best.F;
         report.separation = best.shape.maxSeparation;
         report.edgeWidth = best.state.edgeWidth;
      }
      report.message = MLRCopiesMessage( report, null, mixed );
      return lattice;
   }

   // accepted: polished on the fit grid, re-anchored on the heaviest copy,
   // the refinement of design 7.6 steps 3 to 7 repeated once with the copies
   // held (the centres held; the vanes decided again from their seed), and
   // finished
   {
      const fitLevel = problem.levels.fit;
      const fitImage = { values: images.geometry.mean, weights: images.geometry.wMean };
      const rf = MLRLatticeRobustSolve( fitLevel, fitImage.values, fitImage.weights,
                                        MLRLatticeBasis( fitLevel, winner.state, problem ).images );
      const rssF = Math.max( rf.solution.rss, 1e-300 );
      const ObjectiveFit = st => (st === null) ? Infinity : MLRLatticeObjective( problem, rf.sys, st, rssF );
      const polished = MLRCopiesMinimize( ObjectiveFit, winner.build, winner.v,
                                          winner.steps.map( v => 0.5*v ), Math.round( budget/2 ) );
      if ( polished.state !== null )
         winner.state = polished.state;
   }
   const accepted = MLRCopiesReanchor( winner.state );
   const list = MLRCopiesCentreList( accepted );
   const mean = list.reduce( ( m, c ) => ( { x: m.x + c.weight*c.x, y: m.y + c.weight*c.y } ), { x: 0, y: 0 } );
   report.accepted = true;
   report.kind = winner.kind;
   report.via = winner.via;
   report.F = winner.F;
   report.separation = 0;
   for ( let a = 0; a < list.length; ++a )
      for ( let b = a + 1; b < list.length; ++b )
         report.separation = Math.max( report.separation, Math.hypot( list[a].x - list[b].x, list[a].y - list[b].y ) );
   report.edgeWidth = accepted.edgeWidth;
   report.weights = list.map( c => c.weight );
   report.centres = list.map( c => ( { x: c.x, y: c.y, weight: c.weight } ) );
   report.meanCentre = mean;
   report.count = list.length;
   // corroboration (R14): positions are reported as positions only when a
   // flip pair lands on its predicted centre (or a free pair on the mirror
   // line), or per-sub metadata says the master mixes orientations
   let halfTurnPairs = 0;
   if ( problem.sourceMeasured )
   {
      let bestMiss = Infinity;
      let bestK = NaN;
      const sigma = (winner.translation !== undefined && winner.translation.testable) ?
                    Math.max( ...winner.translation.copies.map( c => Math.hypot( c.sigmaFirst, c.sigmaOuter ) ) ) : 0;
      const tol = limits.MirrorTol( sigma );
      for ( let a = 0; a < list.length; ++a )
         for ( let b = a + 1; b < list.length; ++b )
         {
            const m = MLRCopiesMirrorMiss( list[a], list[b], star, q );
            if ( m.miss <= tol )
               ++halfTurnPairs;
            if ( m.miss < bestMiss )
            {
               bestMiss = m.miss;
               bestK = m.k;
            }
         }
      report.mirrorMiss = bestMiss;
      report.mirrorTol = tol;
      report.k1 = (winner.k1 !== undefined) ? winner.k1 : bestK;
   }
   report.halfTurnPairs = halfTurnPairs;
   if ( list.length === 2 && (winner.via === "predicted" || halfTurnPairs > 0) )
   {
      report.kind = "flipPair";
      report.corroborated = true;
      report.label = "pierSides";
   }
   else if ( list.length > 2 && halfTurnPairs > 0 )
   {
      report.corroborated = true;
      report.label = "halfTurnPair";
   }
   else if ( mixed && shares !== null && list.length === 2 &&
             Math.abs( list[1].weight - Math.min( shares[0], shares[1] ) ) <= MLR_COPIES_SHARE_TOLERANCE )
   {
      report.corroborated = true;
      report.label = "metadata";
   }
   else
      report.label = "moved";
   if ( list.length === 2 )
   {
      const h = list[0];
      const l = list[1];
      report.tiltPart = { x: 0.5*(h.x - l.x), y: 0.5*(h.y - l.y) };
      report.fieldPart = { x: 0.5*(h.x + l.x) - star.x, y: 0.5*(h.y + l.y) - star.y };
   }
   report.message = MLRCopiesMessage( report, list, mixed );

   const saved = { fitCentre: problem.fitCentre, fitSource: problem.fitSource, maxEvaluations: problem.maxEvaluations };
   problem.fitCentre = false;
   problem.fitSource = false;
   problem.maxEvaluations = MLR_COPIES_REFIT_EVALUATIONS;
   let refined;
   try
   {
      const start = Object.assign( {}, accepted, { vanes: (problem.vanes0 !== null) ? MLRCopyVanes( problem.vanes0 ) : accepted.vanes } );
      refined = MLRLatticeRefine( problem, refineImages, start );
   }
   finally
   {
      problem.fitCentre = saved.fitCentre;
      problem.fitSource = saved.fitSource;
      problem.maxEvaluations = saved.maxEvaluations;
   }
   const state = Object.assign( {}, refined.state, { seed: lattice.seed, copiesFit: report } );
   const L = MLRLatticeFinishPupil( problem, state, scan, refined, images, id );
   L.alias = lattice.alias;
   if ( !L.accepted )
   {
      report.accepted = false;
      report.reason = "the lattice with copies failed the acceptance thresholds";
      report.message = MLRCopiesMessage( Object.assign( {}, report, { accepted: false } ), null, mixed );
      return lattice;
   }
   L.copiesFit = report;
   if ( report.label === "pierSides" && report.tiltPart !== undefined )
   {
      // an accepted flip pair measures the tilt part (design 4.7: alpha_r =
      // ( c1 - c2 )/( 2 K )); f is its projection on the offset
      const ax = (mean.x - L.star.x)/L.K;
      const ay = (mean.y - L.star.y)/L.K;
      const rx = report.tiltPart.x/L.K;
      const ry = report.tiltPart.y/L.K;
      const aa = ax*ax + ay*ay;
      L.tiltFit = { value: (aa > 0) ? (rx*ax + ry*ay)/aa : NaN, sigma: NaN, F: NaN, used: true, from: "flipPair",
                    vector: { x: rx, y: ry } };
   }
   return L;
}

/*
 * The user's text for a copies trial (design 7.17 "What the user is told",
 * with R14's third wording and its "positions only when corroborated").
 */
function MLRCopiesMessage( report, list, mixed )
{
   const px = v => v.toFixed( 0 );
   if ( !report.accepted )
   {
      let s = "edges wider than a single exposure gives";
      if ( report.F === report.F )
         s += " (best copies " + px( report.separation ) + " px apart, F " + report.F.toFixed( 1 ) +
              " per parameter: not accepted)";
      if ( mixed )
         s += "; the copies are not resolved in this stack";
      return s;
   }
   const D = px( report.separation );
   const shares = list.map( c => c.weight.toFixed( 2 ) ).join( " : " );
   switch ( report.label )
   {
   case "pierSides":
      return "this master appears to mix pier sides: the pattern is in it twice, " + D + " px apart (shares " + shares +
             "), tilt part (" + px( report.tiltPart.x ) + ", " + px( report.tiltPart.y ) + ") px, field part (" +
             px( report.fieldPart.x ) + ", " + px( report.fieldPart.y ) + ") px. Both copies are removed. " +
             "For a cleaner result, integrate each orientation (pier side) separately and run the tool on each";
   case "halfTurnPair":
      return "the pattern is at " + list.length + " positions, up to " + D + " px apart (shares " + shares + "); " +
             report.halfTurnPairs + " of them are a half-turn pair. All copies are removed. For a cleaner result, " +
             "integrate each orientation (pier side) separately";
   case "metadata":
      return "this master mixes orientations: the pattern is in it twice, " + D + " px apart (shares " + shares +
             ((report.sharesFrom === "weight") ? "; " + report.expectedShares.map( v => v.toFixed( 2 ) ).join( " : " ) +
                                                 " expected by integration weight" : "") +
             "). Both copies are removed. For a cleaner result, integrate each orientation (pier side) separately";
   default:
      return "the pattern moved between subs: it is in this stack at " + list.length + " positions, up to " + D +
             " px apart (shares " + shares + "). All copies are removed; the positions describe the stack as a " +
             "removal model, not the positions of exposures";
   }
}

// ----------------------------------------------------------------------------
// The M9b regression switch of the lattice fit (design 12, M9b)
// ----------------------------------------------------------------------------

/*
 * The MLRFitLattice() options that turn every M9b change of the lattice fit
 * off: the edge profile, the cos^4 factor, the reflector tilt f, the vane
 * rule, the refined-pupil acceptance (package E1), the kappa rule of R13 and
 * the second-lattice rule (E2), the copies (D) and the wider tilt bound
 * (B). With them the fit is M9's (main 7690b83), bit for bit.
 */
function MLRLatticeM9Options()
{
   return { fitEdgeProfile: false, discObliquity: false, fitReflectorTilt: false, vaneMode: "m9", acceptRefinedPupil: false,
            kappaRule: "m9", secondLatticeRule: false, fitCopies: false, tiltBound: 0.015, monoFollowsLattice: false,
            findVanes: false, vaneRuleMode: "m10c", vanesBeside: false };
}

// ----------------------------------------------------------------------------
// Entry point
// ----------------------------------------------------------------------------

/*
 * The lattice fit of design sections 7.6 and 7.8 about a given source.
 *
 * maps: MLRMaps at the fit factor bF (MLRBuildMaps() or MLRMapBuilder).
 * options:
 *    star            { x, y, rCore } source position (required)
 *    centre          { x, y } seed pattern centre (default: the star)
 *    focalRatio      N, seeds the disc radius K/(2N)
 *    obstruction     epsilon seed (0); refined within +/- 0.06 when > 0
 *    obstructionUnknown  (false) R17: neither a train nor the user gave
 *                    the obstruction. With obstruction 0 the fit runs as
 *                    an annulus seeded at 0.45, free in 0.30 to 0.60, and
 *                    the finish keeps it only when it scores
 *                    MLR_FIT_PUPIL_MARGIN above the filled disc on the same
 *                    geometry (pupilTest); otherwise it finishes again with
 *                    the filled disc. lattice.pupilChoice says which
 *    monoFollowsLattice  (false) R17, D42: in mono mode the channel is
 *                    accepted with the lattice. Set by MLRLocateSources()
 *                    only for a fit about a measured star: there the
 *                    turned-template test of M7 mostly measures how much
 *                    large discs overlap their turned copies (the Ha sub);
 *                    about no star it still rejects false lattices (the
 *                    OIII master's blind 0.87 K lattice, whose channel it
 *                    alone refuses)
 *    vanes           { anglesDeg[], width (0.02) } or null
 *    sImgUm          image sampling (um per image px), for hRangeMm and
 *                    the effective h; or kRange [ Kmin, Kmax ] in px
 *    pitchUm         grating pitch, for the effective lambda
 *    hRangeMm        [ 3, 32 ]
 *    s               grating sine when the filter fixes it (narrowband);
 *                    absent: broadband, scanned over sRange [ 0.10, 0.27 ]
 *    sStep (0.01), kStep (0.01)
 *    band            band seed (0.01 narrowband, 0.05 broadband)
 *    bandShape       "gaussian"
 *    channelMode     "auto" (mono for one channel, decorrelated for more),
 *                    "mono" (channel 0 only), "decorrelated"
 *    referenceChannel  index, or -1 for the strongest quick-scan response
 *    ghostEdges      [ { cx, cy, R0, edgeWidth } ] masked as rings
 *    exclude         Uint8Array of the bF grid, 1 = not fitted
 *    exclusion       M11g (design 7.28, D133, D134): left-out areas
 *                    (MLRExclusion.js), rasterised on each grid and joined
 *                    with exclude; on the fit grid a class with less than
 *                    minClassArea outside them is not measured
 *                    (lattice.notMeasured; exclusionClassRule false turns
 *                    that rule off), and each lattice gets exclusion
 *                    ("drawn", "auto" or "both")
 *    discSizeAssumed M11g (D141): the disc size per K that focalRatio
 *                    stands for when the true one is unknown; marks the
 *                    lattices
 *    discSky         M11h (design 7.29, D146; false): a level and two
 *                    slopes under each disc of every trial lattice, on the
 *                    patch within discSkyPatch (1.6) of the disc's reach,
 *                    beside the rings and the polynomial, at every level
 *                    and in the turned nulls (MLRLatticeSolveSky()); a
 *                    patch with fewer than discSkyMinBlocks (8) weighted
 *                    blocks has no term; a trial with more than
 *                    discSkyMaxPatches patches keeps today's sky. Marks
 *                    the lattices (lattice.discSky)
 *    skyModels      per-channel MLRFitSkyModel() results (fitted here)
 *    seeds           [ { K, s, source } ] evaluated next to the scan
 *    fix             { K, s, discRadius } held fixed (tests, user geometry);
 *                    a fixed K is still judged on its own scan curve (M7)
 *    source          { x, y } the source that sets the tilt (default star)
 *    fitSource       (false) free the source in the refinement (M7)
 *    sourceBound     px, the source's bound about the pattern centre
 *                    (default centreSearchRadius + 0.015 K)
 *    initial         a lattice (or state) refined without a scan, its z
 *                    carried (M7)
 *    aliasTest (false), aliasEvaluations (40), aliasMargin (0.1),
 *    aliasPrefer ([ { x, y } ] bright stars)    design 7.7 step 2 (M7)
 *    fitCentre (true), fitEpsilon (true), fitGradient (true), fitBand
 *    (true), fitRotation (false), fitTurn (D372: true), fitVaneWidth (true), fitDistortion (true:
 *    kappa fitted after the refinement, MLRLatticeKappa(); false holds it,
 *    the M8 path bit for bit)
 *    maxEvaluations (400), maxLattices (2), edgeWidth (px, 0)
 *    acceptZ (6), nullRatio (3), acceptSigma (5)
 *    kappaRule       "rev8.1" (MLRLatticeKappaRule(): kappa only with s held,
 *                    R13; reweighted held/free comparison, profile estimate)
 *                    or "m9" (M9's gate, bit for bit); kappaPrior (0.15)
 *    glass           { thicknessMm, index } or a list: the glass between the
 *                    sensor and the reflecting face (the report's -c q)
 *    lambdaUm        a known wavelength of a broadband fit (implied kappa)
 *    imageFlags      stage 0's flags (registered, warped: the positive-kappa
 *                    flag), or null
 *    secondLatticeRule (true: design 7.6 tests 1 to 5, candidates listed in
 *                    secondLatticeCandidates; false: M9's second pass),
 *                    secondLatticePeak (0.30), secondLatticeClasses (2),
 *                    secondLatticePupil ({ epsilon 0.04, radius 0.05 }),
 *                    zeroOrders ([ { cx, cy, R0 } ]: second-lattice seeds
 *                    K = R0/NA, with the ghostEdges)
 *    fitCopies       lattice copies of design 7.17 (M9b): "auto" (tried on an
 *                    accepted lattice whose edge is wider than copiesMinEdge,
 *                    or when imageFlags.mixedOrientations), true (always on
 *                    an accepted lattice), false (never: revision 8 bit for
 *                    bit); never on imageFlags.warped or singleSub
 *    maxCopies (3), copiesMinWeight (0.15), copiesF (9 per added
 *    parameter), copiesSharper (0.75), copiesMinEdge (null: max( 3 blocks,
 *    2 Fresnel scales )), copiesMinSeparation (null: max( 2 blocks, half
 *    the copies' ramp )), copiesMaxSeparation (null: min( 2 tiltBound K,
 *    0.4 X1 )), copiesMirrorTol (null: max( 3 sigma, 2 blocks )),
 *    copiesEvaluations (100), copiesGradients (false), tiltBound (0.03),
 *    sourceMeasured (!fitSource), framingCentre (the frame centre),
 *    fieldK1 (null)  the copies rule (MLRLatticeTryCopies())
 *    progress        callback( stage, done, total ) or null
 *    countWork       M11s (design 7.36, D246; true): the fit counts its
 *                    work (false only for the test that counting changes
 *                    no result)
 *    nullOwnWeights  M11t (design 7.37, D255; true): in the decorrelated
 *                    mode a lattice that passes the three tests and is not
 *                    forced is accepted only if its score is nullRatio
 *                    times the larger of nullScore and nullScoreOwn (the
 *                    seven turned lattices each solved on robust weights
 *                    of its own); acceptance.nullOwn
 *    needChannel     M11t (D254; true): in the decorrelated mode such a
 *                    lattice also needs a channel that passes its own test;
 *                    acceptance.channel
 *    reflectionEvidence  D360 (design 7.72; true): in the mono mode a
 *                    lattice that passes the three tests and is not forced
 *                    is accepted only when its reflections, measured one by
 *                    one over their own sky, add up to
 *                    MLR_FIT_ACCEPT_EVIDENCE (MLRLatticeEvidence());
 *                    acceptance.evidence
 *    measureEvidence  D478 (design 7.118; false): the same number for a mono
 *                    lattice that is not judged by it (a forced one):
 *                    evidence, without acceptance.evidence
 *    vanesBeside     D292 (design 7.39; true): where the vane rule ends with
 *                    no shadows, it looks for a cross that passes beside
 *                    the middle of every disc (vanes.shift); and a first
 *                    lattice refused with a profile's vanes drawn through
 *                    the middle from the start is fitted once more with
 *                    vanesDrawn false, and taken when it finds the shadows
 *                    beside the middle at those angles and is accepted or
 *                    stands better
 *    vanesDrawn      (true) false: the vanes option gives the vane rule its
 *                    angles, but nothing is drawn before the rule
 *    vanesFromProfile  D293 (design 7.40; true): where the vane rule sees no
 *                    shadows at a profile's angles, a soft shadow is drawn
 *                    there all the same (vanes.assumed)
 * Returns { lattices: [ MLRLattice ], mode, referenceChannel, alpha,
 *           quickScan, evaluations, skyModels, seedRankings (per pass:
 *           [ { source, K, s, excess, z, centre } ], M7), streakSectors,
 *           work (M11s: { basis, solve, system, scan: { basis, solve,
 *           system } }, the counts of MLRNewFitWork(); null with countWork
 *           false) }, where each MLRLattice is
 *    { id, K, s, sFixed, discRadius, epsilon, vanes, gradient, band,
 *      bandShape, phi, maxOrder, edgeWidth, patternCentre, star, seed,
 *      accepted, forced, enabled, strength, z, score, nullScore, sumZ,
 *      acceptance, classes, amplitudes, sigma, perChannel: [ { channel,
 *      amplitudes, sigma, sum, sumSigma, z, score, accepted } ], ladder,
 *      hMm, lambdaUm, effective, pupilTest, vaneTest, consistency, scan,
 *      refinement, sourceFitted, alias (M7: null, or { shifts, scores,
 *      best, scoreBest, runnerUp, margin, ambiguous }), copies (M9b: null or
 *      [ { dx, dy, weight, sigma } ], offsets of the further copies from the
 *      first, whose centre is patternCentre and whose weight is 1 minus
 *      theirs), copiesFit (null when not run, else the trial's report:
 *      { tried, kind, via, accepted, corroborated, label ("pierSides",
 *      "halfTurnPair", "metadata", "moved", "none"), message, reason, F,
 *      separation, mirrorMiss, mirrorTol, k1, edgeWidth, singleEdgeWidth,
 *      minEdge, weights, centres, meanCentre, tiltPart, fieldPart,
 *      trials }), tiltFit (from an accepted flip pair) }.
 * acceptance is { z, nullRatio, sum } (the three tests); M11t (design 7.37):
 * where the colour rules ran (decorrelated mode, the three tests passed,
 * not forced) also nullOwn (with nullOwnWeights; the lattice then carries
 * nullScoreOwn) and channel (with needChannel). D360 (design 7.72): where
 * the reflections were measured one by one (mono mode, the three tests
 * passed, not forced, no sky per reflection) also evidence; the lattice then
 * carries evidence: { value, count, unit }.
 * Lattices are listed whether accepted or not (the first always; a second
 * only when accepted).
 */
function MLRFitLattice( maps, options )
{
   const star = MLROption( options, "star", null );
   if ( star === null || !(star.x === star.x) || !(star.y === star.y) )
      throw new Error( "MLRFitLattice(): options.star { x, y, rCore } is required" );
   if ( maps.suppressed === null )
      throw new Error( "MLRFitLattice(): the maps need the suppressed maps (meanOnly false)" );
   const f = maps.factor;
   const N = MLROption( options, "focalRatio", 0 );
   const sFixed = MLROption( options, "s", 0 );
   const sImgUm = MLROption( options, "sImgUm", 0 );
   const hRange = MLROption( options, "hRangeMm", [ MLR_FIT_H_MIN_MM, MLR_FIT_H_MAX_MM ] );
   let kRange = MLROption( options, "kRange", null );
   if ( kRange === null )
   {
      if ( !(sImgUm > 0) )
         throw new Error( "MLRFitLattice(): needs sImgUm (with hRangeMm) or kRange" );
      kRange = [ MLRPlateConstant( hRange[0], sImgUm ), MLRPlateConstant( hRange[1], sImgUm ) ];
   }
   const vanesOption = MLROption( options, "vanes", null );
   const vanes0 = (vanesOption !== null && vanesOption.anglesDeg !== undefined && vanesOption.anglesDeg.length > 0) ?
                  MLRCopyVanes( {
                     anglesDeg: vanesOption.anglesDeg,
                     width: (vanesOption.width > 0) ? vanesOption.width : MLR_FIT_VANE_WIDTH,
                     depth: (vanesOption.depth >= 0) ? vanesOption.depth : MLR_FIT_VANE_DEPTH,
                     flank: (vanesOption.flank >= 0) ? vanesOption.flank : MLR_FIT_VANE_FLANK,
                     source: vanesOption.source, shift: vanesOption.shift } ) : null;
   const epsilonUnknown = MLROption( options, "obstructionUnknown", false ) === true &&
                          !(MLROption( options, "obstruction", 0 ) > 0);
   const epsilon0 = epsilonUnknown ? MLR_FIT_EPSILON_UNKNOWN : MLROption( options, "obstruction", 0 );
   const fix = Object.assign( { K: 0, s: 0, discRadius: 0 }, MLROption( options, "fix", {} ) );
   const centre = MLROption( options, "centre", null );
   const source = MLROption( options, "source", null );

   const problem = {
      fullWidth: maps.fullWidth,
      fullHeight: maps.fullHeight,
      star: { x: star.x, y: star.y, rCore: star.rCore || 0 },
      centre0: (centre !== null) ? { x: centre.x, y: centre.y } : { x: star.x, y: star.y },
      source0: (source !== null) ? { x: source.x, y: source.y } : { x: star.x, y: star.y },
      fitSource: MLROption( options, "fitSource", false ),
      aliasTest: MLROption( options, "aliasTest", false ),
      aliasEvaluations: MLROption( options, "aliasEvaluations", MLR_FIT_ALIAS_EVALUATIONS ),
      aliasMargin: MLROption( options, "aliasMargin", MLR_FIT_ALIAS_MARGIN ),
      aliasPrefer: MLROption( options, "aliasPrefer", [] ),
      N,
      sImgUm,
      pitchUm: MLROption( options, "pitchUm", 0 ),
      sFixed: (fix.s > 0) ? fix.s : sFixed,
      sRange: MLROption( options, "sRange", [ MLR_FIT_S_MIN, MLR_FIT_S_MAX ] ),
      sStep: MLROption( options, "sStep", MLR_FIT_S_STEP ),
      kRange,
      kStep: MLROption( options, "kStep", MLR_FIT_K_STEP ),
      epsilon0,
      epsilonUnknown,
      monoFollowsLattice: MLROption( options, "monoFollowsLattice", false ) === true,
      vanes0,
      band0: MLROption( options, "band", (sFixed > 0) ? 0.01 : 0.05 ),
      bandShape: MLROption( options, "bandShape", "gaussian" ),
      phi0: 0,
      fix,
      fitCentre: MLROption( options, "fitCentre", true ),
      fitEpsilon: MLROption( options, "fitEpsilon", true ),
      fitGradient: MLROption( options, "fitGradient", true ),
      fitBand: MLROption( options, "fitBand", true ),
      fitRotation: MLROption( options, "fitRotation", false ),
      fitTurn: MLROption( options, "fitTurn", true ) !== false,
      brightScan: MLROption( options, "brightScan", false ) === true,
      fitVaneWidth: MLROption( options, "fitVaneWidth", true ),
      fitDistortion: MLROption( options, "fitDistortion", true ),
      // M9b (design revision 8.1): the pupil terms, each with an off value
      // that keeps revision 8 bit for bit
      fitEdgeProfile: MLROption( options, "fitEdgeProfile", true ),
      discObliquity: MLROption( options, "discObliquity", true ),
      fitReflectorTilt: MLROption( options, "fitReflectorTilt", true ),
      vaneMode: MLROption( options, "vaneMode", "auto" ),
      // M10d (design revision 8.5): the vane angles searched in the discs when
      // no profile gives them, and the re-weighted rule; "m10c" keeps M10c's
      findVanes: MLROption( options, "findVanes", true ),
      vaneRuleMode: MLROption( options, "vaneRuleMode", "m10d" ),
      vaneReweight: MLROption( options, "vaneReweight", true ),
      // M11j (design 7.30, D154): the rule for few reflections (set by the
      // marked fits of rules 2 only)
      vaneFew: MLROption( options, "vaneFew", false ) === true,
      // D292 (design 7.39): the shadows beside the middle of the discs
      vanesBeside: MLROption( options, "vanesBeside", true ) !== false,
      vanesDrawn: MLROption( options, "vanesDrawn", true ) !== false,
      vanesFromProfile: MLROption( options, "vanesFromProfile", true ) !== false,
      fitVaneAngles: MLROption( options, "fitVaneAngles", true ),
      fitImage: null,
      acceptRefinedPupil: MLROption( options, "acceptRefinedPupil", true ),
      axisMeasured: MLROption( options, "axisMeasured", true ),
      tiltMeasured: MLROption( options, "tiltMeasured", null ),
      tiltTermMinPx: MLROption( options, "tiltTermMinPx",
                                MLR_FIT_TILT_TERM_MIN_PX/MLROption( options, "lengthScale", 1 ) ),
      imageFlags: MLROption( options, "imageFlags", null ),
      kappaActive: false,
      // M9b (package E2): the kappa rule ("rev8.1", or "m9" for M9's gate),
      // its prior width, the glass of the profile, a known wavelength for a
      // broadband fit (the implied kappa), the image flags of stage 0, and
      // the second-lattice rule (false: the M9 second-lattice pass)
      kappaRule: MLROption( options, "kappaRule", "rev8.1" ),
      kappaPriorWidth: (MLROption( options, "kappaRule", "rev8.1" ) === "m9") ? MLR_FIT_KAPPA_PRIOR :
                       MLROption( options, "kappaPrior", MLR_FIT_KAPPA_PRIOR_RULE ),
      glass: MLROption( options, "glass", null ),
      lambdaUm: MLROption( options, "lambdaUm", 0 ),
      imageFlags: MLROption( options, "imageFlags", null ),
      secondLatticeRule: MLROption( options, "secondLatticeRule", true ),
      // M10e (design 7.21, D54): a lattice fitted from marks is removed
      forced: MLROption( options, "forced", false ) === true,
      // M11h (design 7.29, D146): the sky under each reflection (false:
      // nothing of it is built)
      discSky: MLROption( options, "discSky", false ) === true,
      discSkyPatch: MLROption( options, "discSkyPatch", MLR_DISC_SKY_PATCH ),
      discSkyMinBlocks: MLROption( options, "discSkyMinBlocks", MLR_DISC_SKY_MIN_BLOCKS ),
      discSkyMaxPatches: MLROption( options, "discSkyMaxPatches", MLR_DISC_SKY_MAX_PATCHES ),
      secondLatticePeak: MLROption( options, "secondLatticePeak", MLR_FIT_SECOND_PEAK ),
      secondLatticeClasses: MLROption( options, "secondLatticeClasses", MLR_FIT_SECOND_CLASSES ),
      secondLatticePupil: Object.assign( { epsilon: MLR_FIT_SECOND_EPSILON, radius: MLR_FIT_SECOND_RADIUS },
                                         MLROption( options, "secondLatticePupil", {} ) ),
      tieDiscRatio: false,
      maxEvaluations: MLROption( options, "maxEvaluations", MLR_FIT_MAX_EVALUATIONS ),
      edgeWidth: MLROption( options, "edgeWidth", 0 ),
      acceptZ: MLROption( options, "acceptZ", MLR_FIT_ACCEPT_Z ),
      nullRatio: MLROption( options, "nullRatio", MLR_FIT_NULL_RATIO ),
      acceptSigma: MLROption( options, "acceptSigma", MLR_FIT_ACCEPT_SIGMA ),
      // M11t (design 7.37, D254, D255): the two rules of a colour lattice
      // (false: M11s's acceptance bit for bit)
      nullOwnWeights: MLROption( options, "nullOwnWeights", true ) !== false,
      needChannel: MLROption( options, "needChannel", true ) !== false,
      // D360 (design 7.72): the reflections one by one (false: the three
      // tests alone)
      reflectionEvidence: MLROption( options, "reflectionEvidence", true ) !== false,
      // D478 (design 7.118): and of a forced lattice, as a number only
      measureEvidence: MLROption( options, "measureEvidence", false ) === true,
      discBoundScale: 1,
      scanMaxOrder: MLROption( options, "scanMaxOrder", MLR_FIT_SCAN_MAX_ORDER ),
      progress: MLROption( options, "progress", null ),
      // lattice copies (design 7.17, M9b): fitCopies "auto", true or false
      // (false: revision 8 bit for bit)
      fitCopies: MLROption( options, "fitCopies", "auto" ),
      imageFlags: MLROption( options, "imageFlags", null ),
      copies: {
         max: MLROption( options, "maxCopies", MLR_COPIES_MAX ),
         minWeight: MLROption( options, "copiesMinWeight", MLR_COPIES_MIN_WEIGHT ),
         F: MLROption( options, "copiesF", MLR_COPIES_F ),
         sharper: MLROption( options, "copiesSharper", MLR_COPIES_SHARPER ),
         minEdge: MLROption( options, "copiesMinEdge", null ),
         minSeparation: MLROption( options, "copiesMinSeparation", null ),
         maxSeparation: MLROption( options, "copiesMaxSeparation", null ),
         mirrorTol: MLROption( options, "copiesMirrorTol", null ),
         evaluations: MLROption( options, "copiesEvaluations", MLR_COPIES_EVALUATIONS ),
         tiltBound: MLROption( options, "tiltBound", MLR_COPIES_TILT_BOUND ),
         gradients: MLROption( options, "copiesGradients", false )
      },
      sourceMeasured: MLROption( options, "sourceMeasured", !MLROption( options, "fitSource", false ) ),
      framingCentre: MLROption( options, "framingCentre", { x: (maps.fullWidth - 1)/2, y: (maps.fullHeight - 1)/2 } ),
      fieldK1: MLROption( options, "fieldK1", null ),
      evaluations: 0,
      mode: "mono",
      reference: 0,
      alpha: null,
      // M11s (design 7.36, D246): the fit's own work, counted as it runs
      // (countWork false, for the test that counting changes nothing: none)
      work: (MLROption( options, "countWork", true ) !== false) ? MLRNewFitWork() : null
   };
   problem.SeedDisc = ( K ) => (N > 0) ? K/(2*N) : MLR_FIT_DISC_PER_K*K;
   // tiltBound (design 7.7 step 3; revision 8.1: 0.03 rad, 0.015 before)
   problem.tiltBound = MLROption( options, "tiltBound", MLR_FIT_TILT_BOUND );
   problem.centreTiltBound = MLROption( options, "centreSearchTiltBound", MLR_FIT_CENTRE_TILT_BOUND );
   // a Gaussian prior on a free source (M9b, design 7.7 step 5, the one loop
   // back): { x, y, sigma }, added to the objective in noise units
   problem.sourcePrior = MLROption( options, "sourcePrior", null );
   problem.centreSearchRadius = MLROption( options, "centreSearchRadius",
      MLR_FIT_OFFSET_BOUND*Math.hypot( star.x - (maps.fullWidth - 1)/2, star.y - (maps.fullHeight - 1)/2 ) + 10 );
   problem.centreSearchFixed = MLROption( options, "centreSearchRadius", null ) !== null;
   // a free source (M7) stays within the offset bound of design 7.7 step 3
   // about the pattern centre: centreSearchRadius + tiltBound K (sourceBound
   // overrides)
   const sourceBound = MLROption( options, "sourceBound", null );
   problem.SourceBound = ( K ) => (sourceBound !== null) ? sourceBound :
                                  problem.centreSearchRadius + problem.tiltBound*K;
   // epsilon (design 4.4, revision 6): 0.30 to 0.60, and within +/- 0.06 of
   // the profile value when the train gives one (obstructionFromProfile)
   problem.epsilonRange = MLROption( options, "epsilonRange",
      (MLROption( options, "obstructionFromProfile", true ) && !epsilonUnknown) ?
         [ Math.max( MLR_FIT_EPSILON_MIN, epsilon0 - MLR_FIT_EPSILON_BOUND ), Math.min( MLR_FIT_EPSILON_MAX, epsilon0 + MLR_FIT_EPSILON_BOUND ) ] :
         [ MLR_FIT_EPSILON_MIN, MLR_FIT_EPSILON_MAX ] );
   if ( problem.epsilon0 > 0 )
      problem.epsilon0 = Math.min( Math.max( problem.epsilon0, problem.epsilonRange[0] ), problem.epsilonRange[1] );

   // levels: fit (bF), refine (2 bF), scan (4 bF), and the quick scans of
   // the reference choice (8 bF)
   problem.renders = MLROption( options, "keepRenders", true ) ? MLRNewLatticeRenders() : null;
   problem.levels = {
      fit: MLRLatticeLevel( problem, f ),
      refine: MLRLatticeLevel( problem, 2*f ),
      scan: MLRLatticeLevel( problem, 4*f ),
      quick: MLRLatticeLevel( problem, 8*f )
   };
   const fitGrid = problem.levels.fit.grid;
   if ( fitGrid.width !== maps.width || fitGrid.height !== maps.height )
      throw new Error( "MLRFitLattice(): the maps do not match the image size and factor" );
   if ( problem.discSky )
      ++s_MLRDiscSkyCounters.fits;
   if ( problem.vaneFew )
      ++s_MLRVaneFewCounters.fits;
   // M11g (design 7.28, D133, D134): the left-out areas on the fit grid, for
   // the region weights and the class rule; none: nothing of it runs
   const exclusion = MLROption( options, "exclusion", null );
   if ( !MLRExclusionIsEmpty( exclusion ) )
   {
      problem.exclusionMask = MLRExclusionRaster( exclusion, fitGrid );
      problem.exclusionFactor = fitGrid.factor;
      problem.exclusionClassRule = MLROption( options, "exclusionClassRule", true ) !== false;
      problem.exclusionLabel = MLRExclusionLabel( exclusion );
   }
   const region = MLRLatticeRegionWeights( problem, fitGrid, options );
   const channels = MLRLatticeChannelData( maps, problem, region, options );
   const streaks = MLROption( options, "maskStreaks", true ) ? MLRLatticeMaskStreaks( maps, problem, channels ) : null;

   // channel mode and the geometry image
   let mode = MLROption( options, "channelMode", "auto" );
   if ( mode === "auto" )
      mode = (channels.length > 1) ? "decorrelated" : "mono";
   problem.mode = mode;
   let reference = MLROption( options, "referenceChannel", -1 );
   let quickScan = null;
   const n = fitGrid.n;
   let alpha = new Float64Array( channels.length );
   let geometryImage = null;
   if ( mode === "decorrelated" )
   {
      if ( !(reference >= 0) )
      {
         // The strongest quick-scan response (section 7.8 step 1). Choices
         // made in M6: each channel is tried as the reference of its own
         // decorrelated image, since a single channel is dominated by the
         // broadband nebula and halo and its scan says little; and the
         // response is the peak's prominence (the variance it explains above
         // its background), not its z, because a real lattice's own aliases
         // widen the scatter of its curve.
         quickScan = [];
         const coarse = Object.assign( {}, problem, {
            kStep: MLR_FIT_QUICK_K_STEP, sStep: MLR_FIT_QUICK_S_STEP, progress: null,
            levels: Object.assign( {}, problem.levels, { scan: problem.levels.quick } ) } );
         let bestResponse = -Infinity;
         for ( let c = 0; c < channels.length; ++c )
         {
            const a = MLRLatticeDecorrelation( problem, problem.levels.scan, channels, c );
            const d = MLRLatticeGeometryImage( channels, c, a, n );
            const q = MLRLatticeScan( coarse, MLRLatticeReduce( d.supp, d.wSupp, fitGrid, problem.levels.quick.grid ), null );
            const response = (q.peak !== null) ? q.peak.prominence : -Infinity;
            quickScan.push( { response, z: q.z, K: (q.peak !== null) ? q.peak.K : NaN } );
            if ( response > bestResponse )
            {
               bestResponse = response;
               reference = c;
               alpha = a;
               geometryImage = d;
            }
         }
      }
      else
      {
         alpha = MLRLatticeDecorrelation( problem, problem.levels.scan, channels, reference );
         geometryImage = MLRLatticeGeometryImage( channels, reference, alpha, n );
      }
   }
   else
   {
      if ( !(reference >= 0) )
         reference = 0;
      geometryImage = MLRLatticeGeometryImage( channels, reference, alpha, n );
   }
   problem.reference = reference;
   problem.alpha = alpha;
   // M10d: the geometry image on the fit grid, for the vane search when the
   // discs are small on the refine grid
   problem.fitImage = { values: geometryImage.mean, weights: geometryImage.wMean };
   const perChannelImages = (mode === "mono") ? [ channels[reference] ] : channels;
   const images = { geometry: geometryImage, channels: perChannelImages };

   // lattices
   const maxLattices = MLROption( options, "maxLattices", MLR_FIT_MAX_LATTICES );
   const seeds = MLROption( options, "seeds", [] );
   let initial = MLROption( options, "initial", null );
   const seedRankings = [];
   const lattices = [];
   const exclude = [];
   const centreSeed = Object.assign( {}, problem.centre0 );
   // the second-lattice rule (design 7.6, M9b): candidates that fail it
   const secondLatticeCandidates = [];
   const zeroOrders = MLROption( options, "ghostEdges", [] ).concat( MLROption( options, "zeroOrders", [] ) );
   for ( let index = 0; index < maxLattices; ++index )
   {
      // a second lattice (rule on) is seeded first by the measured zero
      // orders of the source, K = R0/NA with the first lattice's NA
      const rule = index > 0 && problem.secondLatticeRule && lattices.length > 0;
      // D372: a second pattern is made by the same sensor
      if ( index > 0 && lattices.length > 0 && lattices[0].accepted && lattices[0].turn && lattices[0].turn.kept )
         problem.phi0 = lattices[0].phi;
      const passSeeds = rule ? MLRLatticeZeroOrderSeeds( lattices[0], zeroOrders ).concat( seeds ) : seeds;
      const scanImage = MLRLatticeReduce( geometryImage.supp, geometryImage.wSupp, fitGrid, problem.levels.scan.grid );
      const refineImages = {
         coarse: MLRLatticeReduce( geometryImage.mean, geometryImage.wMean, fitGrid, problem.levels.scan.grid ),
         fine: MLRLatticeReduce( geometryImage.mean, geometryImage.wMean, fitGrid, problem.levels.refine.grid )
      };
      problem.centre0 = Object.assign( {}, centreSeed );
      // M7: a lattice given as the start (the pipeline's joint pass and the
      // alias test) is refined from there without a scan; its z is carried
      if ( index === 0 && initial !== null )
      {
         // M10e (D53): a list of starts (the broadband marks), each scored by
         // the scan's statistic at its geometry, nothing refined; the best is
         // refined. With none above zero, the one marked fallback
         if ( Array.isArray( initial ) )
         {
            const pick = MLRLatticePickStart( problem, scanImage, initial );
            seedRankings.push( pick.ranking );
            initial = pick.start;
         }
         const scan0 = { peak: { K: initial.K, s: initial.s, score: NaN, nullScore: NaN, excess: NaN, prominence: NaN },
                         z: (initial.z === initial.z) ? initial.z : 0, median: NaN, scatter: NaN,
                         kValues: new Float64Array( 0 ), curve: new Float64Array( 0 ), bestS: new Float64Array( 0 ),
                         candidates: [] };
         // M9b (the held-geometry refit, MLRRefitHeld()): holdInitial takes the
         // given lattice's own state exactly (MLRLatticeToState()), so that a
         // solve with maxEvaluations 0 is the final solve that lattice had
         const start0 = MLROption( options, "holdInitial", false ) ?
                        Object.assign( MLRLatticeToState( initial ), { passbandSamples: 1 } ) :
                        Object.assign( MLRLatticeScanState( problem, initial.K, initial.s ), MLRLatticeInitialState( initial ) );
         start0.seed = initial.seed || "initial";
         // M9b: a refit from a lattice of this image keeps the pupil its fit
         // decided (edge profile, vanes); only f is gated again, since the
         // ladder axis may now be tied to a star
         problem.initialPupil = (initial.edgeProfile !== undefined && initial.edgeProfile !== null &&
                                 initial.edgeProfile.fitted === true) ||
                                (initial.vaneRule !== undefined && initial.vaneRule !== null);
         let refinement0 = (problem.maxEvaluations > 0) ? MLRLatticeRefine( problem, refineImages, start0 ) :
                             { state: Object.assign( {}, start0, { passbandSamples: 0 } ), evaluations: 0, rss0: NaN,
                               rss: NaN, vaneTest: null, spec: [] };
         let alias0 = null;
         if ( problem.aliasTest )
         {
            alias0 = MLRLatticeAliasTest( problem, refineImages, refinement0.state );
            if ( alias0.best !== 0 )
            {
               const again = MLRLatticeRefine( problem, refineImages, alias0.states[alias0.best] );
               again.evaluations += refinement0.evaluations;
               again.state.seed = start0.seed;
               refinement0 = again;
            }
         }
         refinement0.state.seed = start0.seed;
         problem.initialPupil = false;
         let lattice0 = MLRLatticeFinishPupil( problem, refinement0.state, scan0, refinement0, images, "L1" );
         if ( lattice0.edgeProfile === null && initial.edgeProfile !== undefined )
         {
            lattice0.edgeProfile = initial.edgeProfile;
            lattice0.vaneRule = (initial.vaneRule !== undefined) ? initial.vaneRule : null;
         }
         lattice0.alias = (alias0 === null) ? null : {
            shifts: alias0.shifts, scores: alias0.scores, best: alias0.best, scoreBest: alias0.scoreBest,
            runnerUp: alias0.runnerUp, margin: alias0.margin, ambiguous: alias0.ambiguous
         };
         // lattice copies (design 7.17, M9b), after the kappa step
         lattice0 = MLRLatticeTryCopies( problem, refineImages, images, lattice0, scan0, "L1" );
         lattices.push( lattice0 );
         if ( !lattice0.accepted || maxLattices < 2 )
            break;
         MLRLatticeHold( problem, lattice0, geometryImage, perChannelImages, exclude );
         continue;
      }
      let scan = MLRLatticeScan( problem, scanImage, exclude );
      if ( scan.peak !== null && problem.fitCentre )
      {
         // the pattern centre at the strongest peaks (a lattice whose centre
         // is far from the seed may not be the first), and a rescan about
         // the best when it gains more than MLR_FIT_CENTRE_GAIN (choice made
         // in M6)
         const before = scan.peak.excess;
         let c = null;
         for ( const candidate of scan.candidates )
         {
            const t = MLRLatticeCentreSearch( problem, scan, candidate );
            if ( c === null || t.excess > c.excess )
               c = t;
         }
         if ( c !== null && c.moved && c.excess > before &&
              !(c.excess > (1 + MLR_FIT_CENTRE_GAIN)*Math.max( before, 0 )) )
            problem.centre0 = { x: c.cx, y: c.cy };   // a small gain: keep the scan, start from that centre
         if ( c !== null && c.moved && c.excess > (1 + MLR_FIT_CENTRE_GAIN)*Math.max( before, 0 ) )
         {
            problem.centre0 = { x: c.cx, y: c.cy };
            scan = MLRLatticeScan( problem, scanImage, exclude );
            // the rescan's peak may sit at another K (the first centre was
            // searched at the K the seed centre favoured): search again about
            // the new centre at the new peak, without a further rescan
            if ( scan.peak !== null )
            {
               const c2 = MLRLatticeCentreSearch( problem, scan, scan.peak );
               if ( c2.moved && c2.excess > scan.peak.excess )
                  problem.centre0 = { x: c2.cx, y: c2.cy };
            }
         }
      }
      if ( scan.peak === null )
         break;
      let start = MLRLatticeScanState( problem, scan.peak.K, scan.peak.s );
      start.seed = "scan";
      let startZ = scan.z;
      // Seeds compete with the scan peak on the same scan system, by the
      // scan's own statistic (the excess over the rotated null), and each is
      // judged by its own z on the scan curve (changed in M7: in M6 a seed
      // that beat the peak inherited the peak's z). Every lattice pass
      // re-tests them, the earlier lattices held, so a seed geometry that
      // loses to the first lattice cannot come back as an accepted second
      // one unless it stands on its own evidence.
      const ranking = [ { source: "scan", K: scan.peak.K, s: scan.peak.s, excess: scan.peak.excess, z: scan.z,
                          centre: { x: start.cx, y: start.cy } } ];
      if ( passSeeds.length > 0 )
      {
         const sys = scan.sys;
         let best = MLRLatticeExcess( problem, sys, start );
         ranking[0].excess = best;
         for ( const seed of passSeeds )
         {
            // a broadband seed without s (a ghost edge gives K only) takes
            // the best s of the scan grid (M7)
            const sList = (problem.sFixed > 0) ? [ problem.sFixed ] : ((seed.s > 0) ? [ seed.s ] : Array.from( scan.sValues ));
            let skip = false;
            for ( const e of exclude )
               if ( seed.K >= e[0] && seed.K <= e[1] )
                  skip = true;
            let st = null;
            let score = -Infinity;
            for ( const sv of sList )
            {
               const trial = MLRLatticeScanState( problem, seed.K, sv );
               if ( seed.centre !== undefined && seed.centre !== null )
               {
                  trial.cx = seed.centre.x;
                  trial.cy = seed.centre.y;
               }
               if ( seed.discRadius > 0 && !(problem.fix.discRadius > 0) )
                  trial.discRadius = seed.discRadius;
               const e = skip ? -Infinity : MLRLatticeExcess( problem, sys, trial );
               if ( st === null || e > score )
               {
                  st = trial;
                  score = e;
               }
            }
            const zs = skip ? NaN : scan.ZAt( st.K, score );
            ranking.push( { source: seed.source || "seed", K: st.K, s: st.s, excess: score, z: zs,
                            centre: { x: st.cx, y: st.cy } } );
            if ( score > best )
            {
               best = score;
               start = st;
               start.seed = seed.source || "seed";
               startZ = zs;
            }
         }
      }
      seedRankings.push( ranking );
      // a second lattice needs the scan's significance before it is refined
      if ( index > 0 && !(startZ >= problem.acceptZ) )
      {
         if ( rule )
            secondLatticeCandidates.push( Object.assign( MLRLatticeSecondCandidate( null, { thresholds: false }, startZ,
               "candidate, not removed: the scan z " + startZ.toFixed( 2 ) + " < " + problem.acceptZ ),
               { K: start.K, s: start.s, seed: start.seed, patternCentre: { x: start.cx, y: start.cy } } ) );
         break;
      }
      // the second-lattice rule (design 7.6 test 2): the same pupil, epsilon
      // tied to the first's and, narrowband, the disc radius to K2 NA1
      const tied = rule ? { fitEpsilon: problem.fitEpsilon, tieDiscRatio: problem.tieDiscRatio } : null;
      if ( rule )
      {
         const L1 = lattices[0];
         if ( L1.epsilon > 0 )
         {
            start.epsilon = L1.epsilon;
            problem.fitEpsilon = false;
         }
         if ( problem.sFixed > 0 && !(problem.fix.discRadius > 0) )
         {
            start.discRadius = start.K*L1.discRadius/L1.K;
            problem.tieDiscRatio = true;
         }
      }
      // below the scan's significance nothing is refined: the lattice is
      // reported at the scan geometry, not accepted (choice made in M6)
      scan = Object.assign( {}, scan, { z: startZ } );
      let refinement;
      let alias = null;
      // M9b (design 7.6, acceptance with the refined pupil): a first lattice
      // within MLR_FIT_RESCORE_BAND of the threshold is refined too, so that
      // its pupil can be judged; it is accepted only on the rescored z
      const rescore = problem.acceptRefinedPupil && index === 0;
      const refineZ = rescore ? problem.acceptZ - MLR_FIT_RESCORE_BAND : problem.acceptZ;
      if ( scan.z >= refineZ )
      {
         if ( problem.progress !== null )
            problem.progress( "refine", index, maxLattices );
         refinement = MLRLatticeRefine( problem, refineImages, start );
         // the alias test (M7, design 7.7 step 2): a neighbouring lattice
         // position that scores better is refined in full and replaces it
         if ( problem.aliasTest && index === 0 )
         {
            alias = MLRLatticeAliasTest( problem, refineImages, refinement.state );
            if ( alias.best !== 0 )
            {
               const again = MLRLatticeRefine( problem, refineImages, alias.states[alias.best] );
               again.evaluations += refinement.evaluations;
               refinement = again;
            }
         }
      }
      else
         refinement = { state: Object.assign( {}, start, { passbandSamples: 0 } ), evaluations: 0, rss0: NaN, rss: NaN,
                        vaneTest: null, spec: [] };
      refinement.state.seed = start.seed;
      // only a lattice below the threshold is rescored (choice made in
      // M9b): above it the scan's own z stands, as in revision 8
      if ( rescore && scan.z < problem.acceptZ && refinement.pupil !== undefined && refinement.pupil !== null )
      {
         // a second look (design 7.6): the rescored z is used only when it
         // is higher; otherwise the scan's own z stands (M9b merge: on the
         // IC2220 master the full curve with the refined pupil gave 4.42
         // against the scan's 5.78, which took the lattice out of the
         // second pass's band)
         const again = MLRLatticeRescore( problem, scanImage, refinement.state, exclude );
         scan = Object.assign( {}, scan, { z: (again.z === again.z && again.z > scan.z) ? again.z : scan.z, zScan: scan.z,
                                           zRescored: again.z, rescored: true,
                                           rescoreK: again.K, rescoreMedian: again.scan.median,
                                           rescoreScatter: again.scan.scatter } );
      }
      if ( problem.progress !== null )
         problem.progress( "finish", index, maxLattices );
      let lattice = MLRLatticeFinishPupil( problem, refinement.state, scan, refinement, images, "L" + (index + 1) );
      lattice.alias = (alias === null) ? null : {
         shifts: alias.shifts, scores: alias.scores, best: alias.best, scoreBest: alias.scoreBest,
         runnerUp: alias.runnerUp, margin: alias.margin, ambiguous: alias.ambiguous
      };
      if ( index === 0 )
         lattice.surface = 1;
      if ( rule )
      {
         // tests 2 to 5 with the pupil freed again; test 1 is the acceptance
         problem.fitEpsilon = tied.fitEpsilon;
         problem.tieDiscRatio = tied.tieDiscRatio;
         const tests = MLRLatticeSecondTests( problem, { geometry: geometryImage, fine: refineImages.fine }, lattices[0],
                                              lattice );
         lattice.secondLattice = tests;
         lattice.surface = 2;
         lattice.corroboratedBy = null;
         if ( !tests.passed )
         {
            lattice.accepted = false;
            for ( const pc of lattice.perChannel )
               pc.accepted = false;
            const failed = [ "thresholds", "samePupil", "peak", "ownEvidence", "differentK" ].filter( k => !tests[k] );
            secondLatticeCandidates.push( MLRLatticeSecondCandidate( lattice, tests, lattice.z,
               "candidate, not removed (fails " + failed.join( ", " ) + ")" ) );
            break;
         }
      }
      // lattice copies (design 7.17, M9b), after the kappa step; the second-
      // lattice scan that follows holds the winner (MLRLatticeHold())
      lattice = MLRLatticeTryCopies( problem, refineImages, images, lattice, scan, "L" + (index + 1) );
      if ( index > 0 && !lattice.accepted )
         break;
      lattices.push( lattice );
      if ( !lattice.accepted )
         break;
      MLRLatticeHold( problem, lattice, geometryImage, perChannelImages, exclude );
   }
   // Sky models for the removal floor (choice made in M6): refitted with the
   // accepted lattice light subtracted, since a lattice that covers much of
   // the frame raises a sky fitted under it (window, R: +5 sigma), and the
   // floor would then stop the removal.
   const skyModels = channels.map( ch => ch.skyModel );
   for ( let c = 0; c < maps.channels; ++c )
   {
      const model = new Float64Array( n );
      let any = false;
      for ( const lattice of lattices )
         for ( const pc of lattice.perChannel )
            if ( lattice.accepted && pc.accepted && pc.channel === c )
            {
               const m = MLRLatticeModelOnLevel( problem, problem.levels.fit, lattice, pc.amplitudes );
               for ( let q = 0; q < n; ++q )
                  model[q] += m[q];
               any = true;
            }
      if ( !any || MLROption( options, "skyModels", null ) !== null )
         continue;
      const supp = new Float32Array( n );
      const mean = new Float32Array( n );
      for ( let q = 0; q < n; ++q )
      {
         supp[q] = maps.suppressed[c][q] - model[q];
         mean[q] = maps.mean[c][q] - model[q];
      }
      skyModels[c] = MLRFitSkyModel( supp, maps.width, maps.height, {
         factor: f, fullWidth: maps.fullWidth, fullHeight: maps.fullHeight,
         mask: maps.suppressedMask[c], sigmaMap: maps.sigma[c], meanMap: mean } );
   }
   // the inputs that shaped each lattice's final solve (M9b: the
   // held-geometry refit repeats that solve on the same region and masks)
   const fitInputs = { star: { x: problem.star.x, y: problem.star.y, rCore: problem.star.rCore },
                       ghostEdges: MLROption( options, "ghostEdges", [] ), referenceChannel: reference, channelMode: mode,
                       maskStreaks: MLROption( options, "maskStreaks", true ) };
   if ( problem.exclusionMask !== undefined )
      fitInputs.exclusion = exclusion;
   // M11g (design 7.28, D141): a fit at an assumed disc size marks its
   // lattices
   const discSizeAssumed = MLROption( options, "discSizeAssumed", 0 );
   for ( const L of lattices )
   {
      L.fitInputs = fitInputs;
      if ( problem.brightScan )
         L.brightScan = true;
      if ( discSizeAssumed > 0 )
         L.discSizeAssumed = discSizeAssumed;
      // M11h (D147): a lattice fitted with the sky under each reflection
      // keeps it in its later fits (present only when set)
      if ( problem.discSky )
         L.discSky = true;
   }
   // D292 (design 7.39): refused with a profile's vanes drawn through the
   // middle of the discs from the start. Where the real shadows pass beside
   // it, the disc size runs away with them (one of the owner's stacks was
   // refused with the profile's angles and accepted without): once more with
   // the angles kept for the vane rule only. A second try is a second chance
   // for a false pattern too (the turned lattice of the tests passed), so it
   // counts only with evidence of its own: the shadows then found beside the
   // middle, at the profile's angles. Where it is refused too, the one that
   // stands better in both tests goes on (the finer pass looks about its
   // geometry)
   if ( problem.vanesBeside && problem.vanesDrawn && vanes0 !== null && vanes0.source !== "found" && problem.findVanes &&
        problem.vaneMode === "auto" && MLROption( options, "initial", null ) === null &&
        !(lattices.length > 0 && lattices[0].accepted) )
   {
      const again = MLRFitLattice( maps, Object.assign( {}, options, { vanesDrawn: false } ) );
      const L = (again.lattices.length > 0) ? again.lattices[0] : null;
      const L0 = (lattices.length > 0) ? lattices[0] : null;
      const Ratio = l => l.score/Math.max( l.nullScore, 1e-300 );
      if ( L !== null && L.vanes !== null && L.vanes.source === "profile" && MLRVaneShift( L.vanes ) !== null && (L.accepted || L0 === null || (L.z >= L0.z && Ratio( L ) > Ratio( L0 ))) )
         return again;
   }
   return { lattices, mode, referenceChannel: reference, alpha, quickScan, evaluations: problem.evaluations,
            skyModels, seedRankings, secondLatticeCandidates,
            streakSectors: (streaks !== null && streaks.evaluated) ? Array.from( streaks.masked ) : null,
            // M11s (D246): the work this fit counted (null with countWork false)
            work: MLRFitWorkCopy( problem.work ) };
}

#endif   // __MLRLatticeFit_js

// ----------------------------------------------------------------------------
// EOF MLRLatticeFit.js - Released 2027-01-01
