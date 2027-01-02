// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPipeline.js - Released 2027-01-01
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
 * The headless pipeline (milestone M7): stage 0 checks (design 7.1), maps,
 * source localisation over every source, channel and lattice (7.2 to 7.8,
 * MLRLocateSources()), the lattice-only removal (7.9), and the outputs of
 * section 7.10: the corrected image, the optional mask, and the optional
 * distortion-grid data (the pattern-offset map of 7.11).
 *
 *    result = MLRRunPipeline( channels, width, height, options )
 *
 * Measure-only mode (options.measureOnly, design 7.11): sources and lattices
 * are found and the field-map measurements and grid data are returned, but
 * no corrected image or mask is made. A stepped-star set is run this way to
 * accumulate field-map positions in the optical-train profile.
 *
 * Choices made where the design leaves room (reported with M7):
 *
 * - Stage 0: the linearity test uses the median of the block-mean map of
 *   the first channel; above nonLinearMedian (0.10) the run stops with a
 *   warning unless allowNonLinear. The registration test looks for
 *   DynamicAlignment (or any id in options.nonRigidProcesses) in
 *   options.history (the view's process ids) and only warns.
 * - Field-map measurements come from sources with method "star" and an
 *   accepted lattice (design 7.11: a visible star); spikes are not a star
 *   centre in this sense (R7: +/- 3 px, and a replaced core). They are
 *   joined with options.fieldMeasurements (accumulated in the profile).
 * - The removal floor uses the sky models of MLRLocateSources(): the sky
 *   refitted with every accepted lattice subtracted.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRPipeline_js
#define __MLRPipeline_js

#include "MLRNumerics.js"
#include "MLRMaps.js"
#include "MLRSourceLocate.js"
#include "MLRFieldMap.js"
#include "MLRGhostFit.js"
#include "MLRAdjust.js"
#include "MLRRemoval.js"
#include "MLRMask.js"
#include "MLRSourceEstimate.js"
#include "MLRInterior.js"
#include "MLRMarks.js"
#include "MLRWBPPLog.js"

#define MLR_PIPELINE_NONLINEAR_MEDIAN   0.10
#define MLR_PIPELINE_HALO_CONTRAST      5        // M9b: a halo of the star falls by 5 sky pixel sigmas

var MLR_PIPELINE_NON_RIGID = [ "DynamicAlignment" ];

/*
 * The report of one source (design 7.7 step 7) as a plain JSON-able object.
 */
function MLRSourceReport( src )
{
   const out = {
      id: src.id,
      x: src.x, y: src.y, sigma: src.sigma,
      sensor: src.sensor,
      method: src.method,
      inFrame: src.inFrame,
      saturated: src.saturated,
      coreReplaced: src.coreReplaced === true,
      coreRemoved: src.coreRemoved === true || src.coreReplaced === true,
      starPresent: (src.starPresent !== undefined) ? src.starPresent : src.method === "star",
      estimated: src.estimated === true,
      confirm: src.confirm === true,
      inconsistent: src.inconsistent || [],
      estimates: (src.estimates || []).map( e => ( { method: e.method, x: e.x, y: e.y, sigma: e.sigma, bound: e.bound,
                                                     used: e.used, inconsistent: e.inconsistent, note: e.note } ) ),
      associationRadius: (src.associationRadius > 0) ? src.associationRadius : null,
      removedPatch: src.removedPatch || null,
      spikeRefine: (src.spikeRefine !== undefined && src.spikeRefine !== null) ?
                   { status: src.spikeRefine.status, note: src.spikeRefine.note, distance: src.spikeRefine.distance } : null,
      axisRefit: src.axisRefit || null,
      sensorNote: src.sensorNote || "",
      note: src.note || "",
      patternCentre: { x: src.patternCentre.x, y: src.patternCentre.y, sigma: src.patternCentre.sigma },
      offset: { x: src.offset.x, y: src.offset.y },
      ambiguousCentre: src.ambiguousCentre,
      centreSeed: src.centreSeed || "",
      lattices: src.lattices.map( L => Object.assign( {
         id: L.id, K: L.K, s: L.s, sFixed: L.sFixed, ladder: Array.from( L.ladder ), discRadius: L.discRadius,
         epsilon: L.epsilon, hMm: L.hMm, lambdaUm: L.lambdaUm, effective: L.effective, z: L.z, score: L.score,
         accepted: L.accepted, seed: L.seed, acceptedBy: L.acceptedBy || "firstPass", zFirstPass: L.zFirstPass,
         kappa: L.kappa || 0, kappaFit: L.kappaFit || null,
         // R17: the pupil the fit chose when the obstruction was unknown
         pupilChoice: (L.pupilChoice !== undefined && L.pupilChoice !== null) ? Object.assign( {}, L.pupilChoice ) : null,
         // a channel accepted (removed) or not: the plan is empty without one
         channelsAccepted: (L.perChannel || []).filter( pc => pc.accepted ).map( pc => pc.channel ),
         // R17 (D43): removed at the user's request although not accepted
         forced: L.forced === true,
         // M10e (design 7.21): a pattern marked by hand, what its fit found
         marked: L.marked === true, markedReport: (L.markedReport !== undefined) ? L.markedReport : null,
         channelsForced: Array.isArray( L.channelsForced ) ? L.channelsForced.slice() : null,
         sumZ: L.sumZ,
         // D32: the discs' edges aligned on a warped image (kept by its gate)
         aligned: L.interiorAlignment !== undefined && L.interiorAlignment !== null && L.interiorAlignment.kept === true,
         // M11d (design 7.26, D107): the alignment's verdict per turn class
         alignment: (L.interiorAlignment !== undefined && L.interiorAlignment !== null && L.interiorAlignment.classes !== undefined) ?
                    L.interiorAlignment.classes.map( c => ( { key: c.key, kept: c.kept, ringBefore: c.ringBefore, ringAfter: c.ringAfter,
                                                              reason: c.reason } ) ) : null,
         // M11d (D108): the room beyond the ramp under the tables
         reach: (L.interior !== undefined && L.interior !== null && L.interior.reach !== undefined) ?
                { outer: L.interior.reach.outer, hole: L.interior.reach.hole } : null,
         // M11d phase B (D110): the edge feet's verdict per edge, where they
         // were tried
         feet: (L.interiorFeet !== undefined && L.interiorFeet !== null) ?
               { outer: Object.assign( {}, L.interiorFeet.outer ), hole: Object.assign( {}, L.interiorFeet.hole ),
                 classes: (L.interiorFeet.classes || []).slice() } : null,
         // M11d phase B (D113): each reflection's own rings, kept per disc
         // (drawn only with the switch)
         ownRings: (L.ownRings !== undefined && L.ownRings !== null) ?
                   { kept: L.ownRings.report.filter( d => d.kept ).length, measured: L.ownRings.report.filter( d => d.before > 0 ).length,
                     discs: L.ownRings.report.map( d => ( { order: d.order, kept: d.kept, before: d.before, after: d.after } ) ) } :
                   null,
         // the lattice pupil of M9b (design 4.4, 4.7, 7.6)
         edgeWidth: L.edgeWidth, holeEdgeWidth: (L.holeEdgeWidth >= 0) ? L.holeEdgeWidth : -1,
         edgeTail: L.edgeTail || 0, edgeTailLength: L.edgeTailLength || 0, obliquity: L.obliquity === true,
         tiltShare: L.tiltShare || 0,
         tiltFit: (L.tiltFit !== undefined && L.tiltFit !== null) ?
                  { value: L.tiltFit.value, sigma: L.tiltFit.sigma, F: L.tiltFit.F, used: L.tiltFit.used, from: L.tiltFit.from,
                    vector: L.tiltFit.vector, widenPx: L.tiltFit.widenPx, tiltPart: L.tiltFit.tiltPart,
                    fieldPart: L.tiltFit.fieldPart,
                    // (a copies fit has no gate record: R22 found the report threw on every flip pair)
                    gate: (L.tiltFit.gate !== null && L.tiltFit.gate !== undefined) ? L.tiltFit.gate.reason : "" } : null,
         vaneRule: (L.vaneRule !== undefined && L.vaneRule !== null) ? Object.assign(
                   { depth: L.vaneRule.depth, sigma: L.vaneRule.sigma, z: L.vaneRule.z, rendered: L.vaneRule.rendered,
                     reason: L.vaneRule.reason,
                     // M10d: where the angles came from, and the search
                     source: (L.vaneRule.source !== undefined) ? L.vaneRule.source : null,
                     anglesDeg: (L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask") ? L.vanes.anglesDeg : null,
                     scan: (L.vaneRule.scan !== undefined) ? L.vaneRule.scan : null },
                   // M11j (design 7.30, D156): the few rule, where it was reached
                   (L.vaneRule.few !== undefined) ? { few: L.vaneRule.few } : {},
                   // D292 (design 7.39): the search beside the middle, where it ran
                   (L.vaneRule.beside !== undefined) ? { beside: L.vaneRule.beside, shift: MLRVaneShift( L.vanes ) } : {},
                   // D293 (design 7.40): a profile's vanes that the image does not show
                   (L.vaneRule.assumed === true) ? { assumed: true } : {},
                   // D335 (design 7.58): the closer look, where it ran
                   (L.vaneRule.look !== undefined) ? { look: L.vaneRule.look } : {} ) : null,
         edgeProfile: (L.edgeProfile !== undefined && L.edgeProfile !== null && L.edgeProfile.fitted) ?
                      { fresnel: L.edgeProfile.fresnel, seed: L.edgeProfile.seed, widthF: L.edgeProfile.widthF,
                        tailF: L.edgeProfile.tail.F, tailKept: L.edgeProfile.tail.kept, holeF: L.edgeProfile.hole.F,
                        holeKept: L.edgeProfile.hole.kept } : null,
         zScan: (L.zScan !== undefined) ? L.zScan : L.z, rescored: L.rescored === true,
         surface: L.surface || 1, corroboratedBy: L.corroboratedBy || null,
         secondLattice: (L.secondLattice !== undefined && L.secondLattice !== null) ? MLRSecondLatticeTestsReport( L.secondLattice ) : null,
         // lattice copies (design 7.17, M9b package D)
         copies: (L.copies !== undefined && L.copies !== null) ?
                 L.copies.map( c => ( { dx: c.dx, dy: c.dy, weight: c.weight, sigma: c.sigma } ) ) : null,
         copiesFit: (L.copiesFit !== undefined && L.copiesFit !== null) ?
                    { tried: L.copiesFit.tried, kind: L.copiesFit.kind, via: L.copiesFit.via, accepted: L.copiesFit.accepted,
                      corroborated: L.copiesFit.corroborated, label: L.copiesFit.label, message: L.copiesFit.message,
                      reason: L.copiesFit.reason, F: L.copiesFit.F, separation: L.copiesFit.separation,
                      mirrorMiss: L.copiesFit.mirrorMiss, k1: L.copiesFit.k1, edgeWidth: L.copiesFit.edgeWidth,
                      singleEdgeWidth: L.copiesFit.singleEdgeWidth, minEdge: L.copiesFit.minEdge,
                      weights: L.copiesFit.weights, centres: L.copiesFit.centres, meanCentre: L.copiesFit.meanCentre,
                      tiltPart: L.copiesFit.tiltPart, fieldPart: L.copiesFit.fieldPart } : null,
         secondPassTrigger: L.secondPassTrigger || null, secondPassCost: (L.secondPassCost !== undefined) ? L.secondPassCost : null,
         // M10b: the interior templates per turn class (used, or why not)
         interior: (L.interiorClasses !== undefined && L.interiorClasses !== null) ?
                   L.interiorClasses.map( c => ( { key: c.key, members: c.members, used: c.used, reason: c.reason,
                                                   harmonics: c.harmonics, rssRamp: c.rssRamp, rssCross: c.rssCross,
                                                   contrast: c.contrast,
                                                   // M11d (D109): "ramp", "pattern" or "radial", judged at the rims
                                                   candidate: (c.candidate !== undefined) ? c.candidate : (c.used ? "pattern" : "ramp"),
                                                   rimRatio: (c.rimRatio !== undefined) ? c.rimRatio : NaN } ) ) : null,
         channels: L.perChannel.map( p => ( { channel: p.channel, accepted: p.accepted, z: p.z } ) )
      },
      // M11h (D146, D147): fitted with a sky under each reflection (only
      // when it was, so older reports stay the same)
      (L.discSky === true) ? { discSky: true } : {},
      // D341: the groups whose brightness their edges gave
      (L.byEdges !== undefined) ? { byEdges: L.byEdges.map( q => Object.assign( {}, q ) ) } : {} ) ),
      fluxCheck: (src.fluxCheck !== undefined && src.fluxCheck !== null) ?
                 { reflected: src.fluxCheck.reflected, star: src.fluxCheck.star, ratio: src.fluxCheck.ratio,
                   complete: src.fluxCheck.complete, passed: src.fluxCheck.passed } : null,
      rejectedCandidates: src.rejectedCandidates || [],
      secondLatticeCandidates: (src.fit !== undefined && src.fit !== null && src.fit.secondLatticeCandidates !== undefined) ?
                               src.fit.secondLatticeCandidates.map( c => ( {
                                  K: c.K, s: c.s, z: c.z, hMm: c.hMm, discRadius: c.discRadius, epsilon: c.epsilon,
                                  note: c.note, corroboratedBy: c.corroboratedBy,
                                  tests: MLRSecondLatticeTestsReport( c.tests ) } ) ) : [],
      edges: (src.ghost !== null && src.ghost !== undefined) ?
             src.ghost.edges.map( e => ( { R0: e.R0, cx: e.cx, cy: e.cy, dx: e.dx, dy: e.dy, z: e.z, isGhost: e.isGhost,
                                           perChannel: e.perChannel.map( p => ( { R0: p.R0, edgeWidth: p.edgeWidth, z: p.z,
                                                                                  step: p.step, counted: p.counted } ) ),
                                           hole: (e.hole !== null && e.hole !== undefined) ?
                                                 { R: e.hole.R, z: e.hole.z, found: e.hole.found } : null } ) ) : [],
      ghost: (src.ghosts !== undefined && src.ghosts !== null) ? src.ghosts.map( MLRGhostReport ) :
             ((src.ghost !== null && src.ghost !== undefined) ?
              src.ghost.edges.filter( e => e.isGhost ).map( e => ( { R0: e.R0, cx: e.cx, cy: e.cy, z: e.z,
                                                                      note: "measured, not removed" } ) ) : [])
   };
   // M11a (D73): a star the user added
   if ( src.added === true )
   {
      out.added = true;
      out.addedEntry = src.addedEntry;
   }
   // M11g (design 7.28): the classes the left-out areas hid, the areas a
   // lattice was found with, the disc size assumed (present only when set)
   for ( let k = 0; k < src.lattices.length; ++k )
   {
      const L = src.lattices[k];
      if ( Array.isArray( L.notMeasured ) )
         out.lattices[k].notMeasured = L.notMeasured.slice();
      if ( typeof L.exclusion === "string" )
         out.lattices[k].exclusion = L.exclusion;
      if ( L.discSizeAssumed > 0 )
         out.lattices[k].discSizeAssumed = L.discSizeAssumed;
   }
   if ( src.flatTopStar === true )
      out.flatTopStar = true;
   return out;
}

/*
 * M11g (design 7.28): the info lines of one source's lattice, about the
 * left-out areas and an assumed disc size ([] when there is nothing to say).
 */
function MLRExclusionInfoLines( L )
{
   const lines = [];
   if ( L === null || L === undefined )
      return lines;
   const n = Array.isArray( L.notMeasured ) ? L.notMeasured.length : 0;
   if ( n > 0 )
      lines.push( (n === 1) ? "1 class lies in the left-out area and was not measured." :
                  n + " classes lie in the left-out area and were not measured." );
   if ( L.discSizeAssumed > 0 )
      lines.push( "The focal ratio is not known: the disc size was measured on the reflections (about f/" +
                  (L.K/(2*L.discRadius)).toFixed( 1 ) + "). Type it in the Telescope row and press Detect again." );
   return lines;
}

/*
 * M11g (design 7.28): the status line of the retry (located.retry), or "" when
 * it did not run. share: the part of the image the automatic area took.
 */
function MLRRetryStatusLine( located )
{
   if ( located === null || located === undefined || located.retry === undefined || located.retry === null )
      return "";
   const r = located.retry;
   if ( r.cells === null )
      return "";
   const percent = Math.round( 100*r.cells ) + " % of the image";
   // (found at the second disc size alone: the lattice's own line says so)
   const exclusion = (located.exclusion !== undefined && located.exclusion !== null) ? located.exclusion : null;
   if ( r.accepted && exclusion !== null && exclusion.cells !== null )
      return "Found with the bright nebula left out of the search (" + percent + ", shown in the preview).";
   // R35 (2026-12-02): a search with areas drawn (or taken from the
   // suggestion) that still found nothing does not offer the suggestion again
   const drawn = (exclusion !== null && Array.isArray( exclusion.areas )) ? exclusion.areas.length : 0;
   if ( !r.accepted && drawn > 0 )
      return "Nothing found with " + ((drawn === 1) ? "the area" : "the " + drawn + " areas") + " left out of the search. " +
             "Manual lattice, or change the areas and press Detect again.";
   // the null check's fallback: the area is only suggested
   if ( r.suggested === true )
      return r.accepted ? "" :
             "Bright nebula covers " + percent + " and may hide the reflections. Press Use suggested area to leave it out of " +
             "the search (the dashed rectangles in the preview), then Detect again.";
   return "Nothing found, also with the bright nebula left out (" + percent + "). Manual lattice, or leave out an area yourself.";
}

/*
 * M11g (the null check's fallback, design 7.28): the suggested area of the
 * retry (located.retry, suggested) as at most max rectangles for the plan's
 * drawn areas (MLRExclusionSuggestedAreas(), the retry's stars kept out),
 * or [] when there is none.
 */
function MLRRetrySuggestedAreas( located, width, height, max )
{
   if ( located === null || located === undefined || located.retry === undefined || located.retry === null )
      return [];
   const r = located.retry;
   if ( r.suggested !== true || r.area === null || r.area === undefined )
      return [];
   return MLRExclusionSuggestedAreas( r.area, width, height, r.stars || [], max );
}

/*
 * M11i: a duration in words for a status line ("40 s", "4 min").
 */
function MLRDurationText( seconds )
{
   if ( !(seconds < 90) )
      return Math.max( 2, Math.round( seconds/60 ) ) + " min";
   return Math.max( 1, Math.round( seconds ) ) + " s";
}

/*
 * D245 (2026-12-05): the estimated time of [Search harder] after a search
 * that found nothing, which it runs again in full: the search itself
 * (searchSeconds, the caller's measure of the one just made; the core
 * reads no clock; 0 when not given), the finer pass of every star fit
 * (secondPass "force" runs it on each first pass below acceptZ: each
 * record's T2 of MLRSecondPassCost()) and the retry's third step
 * (retry.skipped.seconds). Measured in PixInsight on three M42-field
 * masters, it quotes the whole wait where the line quoted the third step
 * only (SII 105 s against "57 s", Red 268 s against "2 min").
 *
 * M11s (design 7.36, D250): each pass once. Under the "work" model
 * (located.costModel, "work" unless "frame") a pass that the search ran
 * (secondPass.tried) is in the search's time already and is not added, nor
 * one that [Search harder] does not run (secondPass.forceable false: a
 * first z at acceptZ or over, or a fit factor of 2, which cannot be
 * halved); "frame" (the level "m11r" and older) adds
 * every record's T2, as D245. R43, the 12 M42-field masters in PixInsight:
 * within 40 % of [Search harder]'s time on 9 (D245's sum: 4).
 * Returns { seconds, search, finer, step, model }.
 */
function MLRSearchHarderEstimate( located, searchSeconds )
{
   const model = (located !== null && located !== undefined && located.costModel === "frame") ? "frame" : "work";
   let finer = 0;
   if ( located !== null && located !== undefined )
      for ( const c of (located.candidates || []) )
         if ( c.secondPass !== undefined && c.secondPass !== null && c.secondPass.T2 > 0 &&
              (model === "frame" || (c.secondPass.tried !== true && c.secondPass.forceable !== false)) )
            finer += c.secondPass.T2;
   const r = (located !== null && located !== undefined) ? located.retry : null;
   const step = (r !== undefined && r !== null && r.skipped !== undefined && r.skipped !== null && r.skipped.seconds > 0) ?
                r.skipped.seconds : 0;
   const search = (searchSeconds > 0) ? searchSeconds : 0;
   return { seconds: search + finer + step, search, finer, step, model };
}

/*
 * M11i (design 7.29, D149): the status line of the retry's third step (a
 * sky fitted under each reflection; located.retry), or "" when it was not
 * considered, when it left a candidate between the rules of 3 and 8 (whose
 * own line is MLRDiscSkyCandidateLine()), or when it found a pattern that
 * the rule of design 7.7 refused (M11k: the refusal's line says so): found
 * by it, not run for its cost, or run and nothing found. D150's fallback
 * (discSkyRetry "harder", the default): not run without [Search harder],
 * whose whole time the line quotes (D245; searchSeconds, optional: the
 * time of the search just made, MLRSearchHarderEstimate()). M11s (D250,
 * question 126's default): under the "work" model the figure is followed
 * by "longer if a finer pass finds something to refine" (a finer fit that
 * refines takes several times the quoted figure, and nothing known before
 * says which will); "frame" keeps D245's words.
 */
function MLRDiscSkyStatusLine( located, searchSeconds )
{
   if ( located === null || located === undefined || located.retry === undefined || located.retry === null )
      return "";
   const r = located.retry;
   if ( r.skipped !== undefined && r.skipped !== null )
   {
      if ( r.skipped.ask === true )
      {
         const e = MLRSearchHarderEstimate( located, searchSeconds );
         return "[Search harder] searches again with a finer pass and, when that finds nothing, a longer search with a sky " +
                "fitted under each reflection (about " + MLRDurationText( e.seconds ) + " in all" +
                ((e.model === "frame") ? "" : ", longer if a finer pass finds something to refine") +
                "); what the longer search finds is shown, not removed.";
      }
      return "A longer search with a sky fitted under each reflection was not run (about " + MLRDurationText( r.skipped.seconds ) +
             "). [Search harder] runs it.";
   }
   const d = r.discSky;
   if ( d === undefined || d === null || d.ran !== true )
      return "";
   if ( d.accepted === true )
   {
      const e = (located.exclusion !== undefined && located.exclusion !== null) ? located.exclusion : null;
      const drawn = (e !== null && Array.isArray( e.areas )) ? e.areas.length : 0;
      let left = "";
      if ( e !== null && e.cells !== null && e.cells !== undefined && r.cells !== null )
         left = " (and the bright nebula left out, " + Math.round( 100*r.cells ) + " % of the image)";
      else if ( drawn > 0 )
         left = " (and " + ((drawn === 1) ? "the area" : "the " + drawn + " areas") + " you drew left out)";
      return "Found by a longer search, with a sky fitted under each reflection" + left + ". Check the outline against the " +
             "reflections.";
   }
   if ( d.band !== null && d.band !== undefined )
      return "";
   if ( r.steps.some( e => e.step === 3 && e.refused === "noSource" ) )
      return "";
   return "A longer search, with a sky fitted under each reflection, found nothing either.";
}

/*
 * M11i (design 7.29, "Between 3 and 8"): the status line of a candidate of
 * the retry's third step (L.discSkyBand).
 */
function MLRDiscSkyCandidateLine( L )
{
   // D339: a candidate of the search by edges
   if ( L.retryStep === 4 )
      return "The edges of the reflections suggest a possible pattern, not surely enough to remove it unasked. The outline shows it. " +
             "Enable it in the list of sources if it sits on the reflections.";
   const ratio = L.score/Math.max( L.nullScore, 1e-30 );
   // D150's fallback: what the step finds is never removed unasked
   if ( L.discSkyAsk === true )
      return "A longer search found a possible pattern (score " + ratio.toFixed( 1 ) + " times a turned pattern's). What it finds is " +
             "never removed unasked: the outline shows it. Enable it in the list of sources if it sits on the reflections.";
   const rule = (L.nullRatioRule > 0) ? L.nullRatioRule : MLR_DISC_SKY_NULL_RATIO;
   return "A longer search found a possible pattern (score " + ratio.toFixed( 1 ) + " times a turned pattern's; " + rule +
          " is needed to remove it unasked). The outline shows it. Enable it in the list of sources if it sits on the reflections.";
}

/*
 * M11i (design 7.29): the text report's line of the retry's third step, or
 * "" when it was not considered.
 */
function MLRDiscSkyReportLine( located )
{
   if ( located === null || located === undefined || located.retry === undefined || located.retry === null )
      return "";
   const r = located.retry;
   const d = r.discSky;
   if ( d === undefined || d === null )
      return "";
   let t = "longer search (a sky under each reflection, " +
           ((d.ask === true) ? "only from [Search harder], its finds a candidate" : "score/null >= " + d.nullRatio) + "): ";
   if ( !d.ran )
      return t + "not run, estimated " + MLRDurationText( d.estimate ) + " per star" +
             ((d.ask === true) ? "" : " (" + d.max + " s at most)");
   const steps = r.steps.filter( e => e.step === 3 );
   t += steps.length + " fit" + ((steps.length === 1) ? "" : "s") + " (" +
        steps.map( e => "z " + e.z.toFixed( 2 ) + ", ratio " + e.ratio.toFixed( 2 ) ).join( "; " ) + "), ";
   if ( d.accepted )
      return t + "accepted";
   if ( steps.some( e => e.refused === "noSource" ) )
      return t + "the pattern refused: its star is too faint to cause it";
   if ( d.band !== null && d.band !== undefined )
      return t + "a candidate K " + d.band.K.toFixed( 1 ) + " px, centre (" + d.band.centre.x.toFixed( 1 ) + ", " +
             d.band.centre.y.toFixed( 1 ) + "), not removed unasked";
   return t + "nothing accepted";
}

/*
 * The JSON-able form of the second-lattice tests of design 7.6 (M9b).
 */
function MLRSecondLatticeTestsReport( t )
{
   if ( t === undefined || t === null )
      return null;
   const v = t.values || {};
   return {
      thresholds: t.thresholds, samePupil: t.samePupil, peak: t.peak, ownEvidence: t.ownEvidence,
      differentK: t.differentK, passed: t.passed === true,
      values: { ratio: v.ratio, smallRatio: v.smallRatio, coincident: v.coincident, epsilonMove: v.epsilonMove,
                discMove: v.discMove, gain: v.gain, gainLow: v.gainLow, gainHigh: v.gainHigh, peakRatio: v.peakRatio,
                ownClasses: v.ownClasses || [], outsidePixels: v.outsidePixels }
   };
}

/*
 * Corroboration of a second lattice (design 7.6, M9b): a measured zero
 * order of the same source whose radius predicts its K within 3 % (the
 * ghost fit's predictedK = R/NA) corroborates it. Marks corroboratedBy on
 * the source's lattices of surface 2 and on its second-lattice candidates;
 * replaces no test.
 */
function MLRPipelineCorroborateLattices( sources, tolerance )
{
   const tol = (tolerance > 0) ? tolerance : 0.03;
   for ( const src of sources )
   {
      const ghosts = (src.ghosts !== undefined && src.ghosts !== null) ? src.ghosts : [];
      const Match = K =>
      {
         let best = null;
         for ( const g of ghosts )
            if ( g.predictedK > 0 && Math.abs( g.predictedK/K - 1 ) <= tol &&
                 (best === null || Math.abs( g.predictedK/K - 1 ) < Math.abs( best.predictedK/K - 1 )) )
               best = g;
         return (best !== null) ? best.id : null;
      };
      for ( const L of src.lattices )
         if ( L.surface === 2 )
            L.corroboratedBy = Match( L.K );
      if ( src.fit !== undefined && src.fit !== null && src.fit.secondLatticeCandidates !== undefined )
         for ( const c of src.fit.secondLatticeCandidates )
            if ( c.K > 0 )
               c.corroboratedBy = Match( c.K );
   }
}

/*
 * The JSON-able report of one MLRGhost (design 7.10 MLR:Ghost): radii per
 * channel, amplitudes, accepted, selected, the tests.
 */
function MLRGhostReport( g )
{
   const t = g.tests || {};
   const num = v => (typeof v === "number" && v === v) ? v : null;
   const out = {
      id: g.id, R0: g.R0, cx: g.centre.x, cy: g.centre.y, epsilon: g.epsilon, epsilonFrom: g.epsilonFrom,
      gradient: g.gradient, edgeZ: g.edgeZ, selected: g.selected, accepted: g.accepted, forced: g.forced,
      latticeId: g.latticeId, note: g.note,
      // revision 8 (M9b): the surface, its height, the second-lattice seed
      // and the tilt against the lattice surface
      surface: g.surface || null, heightMm: num( g.heightMm ), predictedK: num( g.predictedK ),
      vaneDepth: num( g.vaneDepth ), tilt: (g.tilt !== undefined && g.tilt !== null) ? { x: g.tilt.x, y: g.tilt.y } : null,
      perChannel: g.perChannel.map( p => ( { radius: p.radius, edgeWidth: p.edgeWidth, amplitude: p.amplitude,
                                             sigma: p.sigma, accepted: p.accepted,
                                             edgeStep: num( p.edgeStep ), edgeZ: num( p.edgeZ ), holeStep: num( p.holeStep ),
                                             holeZ: num( p.holeZ ), interiorRatio: num( p.interiorRatio ),
                                             // M10b stage D: the radial profile kept, if any
                                             profile: (p.profile !== undefined && p.profile !== null) ?
                                                      { u: Array.from( p.profile.u ), q: Array.from( p.profile.q ),
                                                        F: num( p.profile.F ), rings: p.profile.rings, form: p.profile.form } :
                                                      null } ) ),
      profileReport: (g.profileReport !== undefined) ? g.profileReport : null,
      tests: { edge: t.edge, arcDeg: t.arcDeg, disc: t.disc, fNone: t.fNone, fRing: t.fRing, fFilled: t.fFilled,
               shape: t.shape, amplitude: t.amplitude, flat: t.flat,
               flatness: (t.flatness || []).map( v => (v === null) ? null :
                                                      { before: v.before, after: v.after, ratio: v.ratio, passed: v.passed } ),
               halo: t.halo, haloTolerance: (t.haloDetail !== null && t.haloDetail !== undefined) ? t.haloDetail.tolerance : [],
               holes: (t.haloDetail !== null && t.haloDetail !== undefined) ? t.haloDetail.holes : [],
               flux: t.flux, ghostFlux: t.ghostFlux, gradientGain: t.gradientGain }
   };
   // M11m (design 7.31, D186): how a forced centre reflection came, only
   // when it was asked for (every earlier report keeps its text)
   if ( g.centreReflection !== undefined )
      out.centreReflection = g.centreReflection;
   // M11r (design 7.35, D244): a ghost drawn by hand, only when there is one
   if ( g.drawnGhost === true )
      out.drawnGhost = true;
   return out;
}

/*
 * The removal plan of a pipeline result (design 7.9): every accepted
 * lattice of every source and, since M9, the sources' removed ghost edges
 * with their halos (the floor). Shared by MLRRunPipeline() and the
 * strip-by-strip removal of the PJSR session (M8).
 *
 * options: strength (null: each lattice's), protectGhostArea (false,
 *          retired), adjust (MLRAdjust or its fields; default every control
 *          at its default).
 */
function MLRPipelineRemovalPlan( sources, lattices, width, height, channelCount, options )
{
   const ghostAreas = [];
   for ( const s of sources )
      if ( s.ghost !== null && s.ghost !== undefined )
         for ( const e of s.ghost.edges )
            if ( e.isGhost )
               ghostAreas.push( { cx: e.cx, cy: e.cy, R0: e.R0 } );
   const adjustOption = MLROption( options, "adjust", null );
   const planOptions = { ghostAreas, protectGhostArea: MLROption( options, "protectGhostArea", false ),
                         adjust: (adjustOption !== null) ? MLRNewAdjust( adjustOption ) : null,
                         sources };
   const strength = MLROption( options, "strength", null );
   if ( strength !== null )
      planOptions.strength = strength;
   return MLRRemovalPlan( lattices, width, height, channelCount, planOptions );
}

/*
 * The centre-ghost fits of every source of a pipeline result (design 7.13,
 * M9): src.ghosts, src.halo and src.ghostFit (the fit's summary) are set.
 * options: those of MLRRunPipeline() (focalRatio, obstruction, vanes,
 *          lengthScale, the ghost constants of design 7.12).
 */
function MLRPipelineFitGhosts( channels, width, height, located, options )
{
   const levels = (located.detection !== null && located.detection !== undefined) ? located.detection.levels : null;
   // revision 8 (M9b): the 2-D search runs about the pattern centre of every
   // source with an accepted lattice, measured edges or not (design 7.13);
   // ghostMode "m9" needs the edges of design 7.5, as M9 did
   const m9 = MLROption( options, "ghostMode", MLR_GF_DEFAULT_MODE ) === "m9";
   for ( const src of located.sources )
   {
      for ( const L of src.lattices )
         L.sourceId = src.id;
      src.ghosts = [];
      src.halo = null;
      if ( (src.ghost === null || src.ghost === undefined) &&
           (m9 || !src.lattices.some( L => L.accepted || L.forced )) )
         continue;
      ++s_MLRCentreCounters.ghostFits;
      // M11r (D244): a ghost drawn by hand for this source
      const drawn = MLROption( options, "drawnGhosts", {} )[src.id];
      const gf = MLRFitGhost( channels, width, height, src, Object.assign( {}, options || {}, {
         skyModels: located.skyModels, levels,
         forced: MLROption( options, "ghostForced", {} )[src.id] || [] }, (drawn !== undefined) ? { drawnGhost: drawn } : {} ) );
      src.ghosts = gf.ghosts;
      src.halo = gf.halo;
      src.ghostFit = { factor: gf.factor, crop: gf.crop, region: gf.region, candidates: gf.candidates, notes: gf.notes,
                       knots: gf.knots, mode: gf.mode || "m9", search: gf.search || null, masked: gf.masked || [] };
   }
   // ghost-only sources (a bright star with ghost edges and no accepted
   // lattice): a source of the result when a ghost edge is accepted
   for ( const g of (located.ghostSources || []) )
   {
      const gf = MLRFitGhost( channels, width, height, g, Object.assign( {}, options || {}, {
         skyModels: located.skyModels, levels, forced: MLROption( options, "ghostForced", {} )[g.id] || [] } ) );
      g.ghosts = gf.ghosts;
      g.halo = gf.halo;
      g.ghostFit = { factor: gf.factor, crop: gf.crop, region: gf.region, candidates: gf.candidates, notes: gf.notes,
                     knots: gf.knots, mode: gf.mode || "m9", search: gf.search || null, masked: gf.masked || [] };
      if ( g.ghosts.some( e => e.accepted ) )
      {
         g.id = "S" + (located.sources.length + 1);
         for ( const e of g.ghosts )
            e.sourceId = g.id;
         located.sources.push( g );
      }
   }
}

// ----------------------------------------------------------------------------
// Stage 0 and source estimation (M9b, design 7.1 and 7.7)
// ----------------------------------------------------------------------------

/*
 * Stage 0 of design 7.1 (M9b): the bright-star detection (handed on to
 * MLRLocateSources()), the count of detected candidates whose core is
 * intact, the residue patches of the whole image (MLRResiduePatches()) and
 * the flags (MLRImageFlags()). options.imageFlagsGiven (an object) sets
 * flags directly, after the checks (tests, the dialog's answers).
 * Returns { flags, detection, patches }.
 */
function MLRPipelineStageZero( channels, width, height, maps, options, nonLinear )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const detection = MLRDetectBrightStars( maps, {
      channels, lengthScale: ls, detectK: MLROption( options, "detectK", MLR_DETECT_K ),
      maxCandidates: MLROption( options, "maxCandidates", MLR_DETECT_MAX_CANDIDATES ) } );
   let intact = 0;
   for ( const c of detection.candidates )
   {
      if ( c.atBorder )
         continue;
      const m = MLRMeasureStar( channels, width, height, Math.round( c.x ), Math.round( c.y ),
                                { levels: detection.levels, searchRadius: 2*maps.factor + 4, plateau: true } );
      if ( m.isSaturated || m.plateau !== null || !MLRCoreLooksReplaced( channels, width, height, m ) )
         ++intact;
   }
   const patches = MLROption( options, "residueScan", true ) ?
                   MLRResiduePatches( channels, width, height, { lengthScale: ls, levels: detection.levels } ) : null;
   // design 7.1: "at more than half of the detected star candidates the
   // core is a patch". Changed at the M9b merge from comparing the count of
   // patches anywhere with the intact candidates: isolated noise blocks of a
   // raw sub's sky (22 single blocks on the contributed Hα sub, at the sky
   // level) flagged a sub with its star intact as starless
   let candidates = 0;
   let patchCores = 0;
   for ( const c of detection.candidates )
   {
      if ( c.atBorder )
         continue;
      ++candidates;
      if ( patches !== null &&
           MLRResiduePatchNear( patches.patches, c.x, c.y, 2*MLR_SE_PATCH_BLOCK + 2*maps.factor ) !== null )
         ++patchCores;
   }
   const flags = MLRImageFlags( {
      stretched: nonLinear,
      history: MLROption( options, "history", [] ),
      historyKnown: MLROption( options, "historyKnown", false ),
      historyDetail: MLROption( options, "historyDetail", [] ),
      keywords: MLROption( options, "keywords", [] ),
      fileName: MLROption( options, "fileName", null ),
      subHeaders: MLROption( options, "subHeaders", [] ),
      orientationAnswer: MLROption( options, "orientationAnswer", null ),
      // M11c (design 7.25): the stacking log's numbers
      stacking: MLROption( options, "stacking", null ),
      patches, intactStars: intact, candidates, patchCores,
      nonRigidProcesses: MLROption( options, "nonRigidProcesses", MLR_SE_NON_RIGID_PROCESSES ),
      starRemovalProcesses: MLROption( options, "starRemovalProcesses", MLR_SE_STAR_REMOVAL_PROCESSES ),
      pierSideKeyword: MLROption( options, "pierSideKeyword", "PIERSIDE" ) } );
   const given = MLROption( options, "imageFlagsGiven", null );
   if ( given !== null )
   {
      Object.assign( flags, given );
      if ( given.mixedOrientations !== undefined )
         flags.mixedPierSides = given.mixedOrientations;
   }
   flags.residuePatches = (patches !== null) ? patches.patches.length : null;
   flags.intactStars = intact;
   return { flags, detection, patches };
}

/*
 * Before the ghost fit (M9b, design 7.7 and R12): every source records the
 * position its fit used (fitPosition: the removal reads that, never the
 * reported position); a source without a star in the image gets the residue
 * patch of its removed core, when one lies within the association radius of
 * its pattern centre (the largest patch of 16 x 16 px or more found there;
 * else the bright candidate whose core was a patch), as the start of its
 * halo centre: R12 measured that a halo fit started at the pattern centre
 * costs up to 17 px.
 */
function MLRPipelineSeedSources( channels, width, height, located, flags, stage0, options )
{
   const ls = MLROption( options, "lengthScale", 1 );
   const context = located.context;
   for ( const src of located.sources )
   {
      const L0 = (src.lattices.length > 0) ? src.lattices[0] : null;
      src.fitPosition = (L0 !== null) ? { x: L0.star.x, y: L0.star.y } : { x: src.x, y: src.y };
      src.coreRemoved = src.coreRemoved === true || src.coreReplaced === true;
      src.starPresent = src.method === "star" && !(flags !== null && flags.starless === true);
      if ( L0 === null )
         continue;
      src.associationRadius = MLRAssociationRadius( src.patternCentre, L0.K, context.sensorCentre, ls, 0,
                                                    context.tiltBound );
      if ( src.starPresent )
         continue;
      const cp = src.patternCentre;
      let patch = null;
      if ( MLROption( options, "residueScan", true ) )
      {
         const scan = MLRResiduePatches( channels, width, height, {
            lengthScale: ls, levels: located.detection.levels, region: { x: cp.x, y: cp.y, r: src.associationRadius },
            referenceVariance: (stage0 !== null && stage0.patches !== null) ? stage0.patches.medianVariance : NaN } );
         // the largest patch: the removed core of the bright star (R10: 81
         // to 105 px; a field star's patch is about 10 px)
         for ( const p of scan.patches )
            if ( p.blocks >= 4 && Math.hypot( p.x - cp.x, p.y - cp.y ) <= src.associationRadius &&
                 (patch === null || p.blocks > patch.blocks) )
               patch = p;
      }
      // else the bright candidate whose core was a patch (the lattice's
      // anchor), else the residue candidate nearest the pattern centre
      if ( patch === null && src.residueAnchor !== undefined && src.residueAnchor !== null &&
           Math.hypot( src.residueAnchor.x - cp.x, src.residueAnchor.y - cp.y ) <= src.associationRadius )
         patch = src.residueAnchor;
      if ( patch === null )
         patch = MLRResiduePatchNear( located.residues || [], cp.x, cp.y, src.associationRadius );
      if ( patch !== null )
      {
         src.removedPatch = { x: patch.x, y: patch.y, r: patch.r };
         src.x = patch.x;
         src.y = patch.y;
         src.sigma = MLR_SE_HALO_FLOOR/ls;
      }
   }
}

/*
 * True when the ghost fit's smooth halo is the star's (design 7.7 step 5:
 * the halo method needs "the star's outer halo in the image"): in some
 * channel it falls from its inner radius to its outer one by at least
 * MLR_PIPELINE_HALO_CONTRAST times the sky's pixel sigma. A halo fitted
 * where the star left no halo (the starless scene of M7) is noise, and its
 * centre runs to the edge of its search.
 */
function MLRPipelineHaloSignificant( halo, skyModels )
{
   if ( halo === null || halo === undefined || !(halo.rMax > halo.rMin) )
      return false;
   for ( let c = 0; c < halo.coefficients.length; ++c )
   {
      const sky = (skyModels !== null && skyModels !== undefined) ? skyModels[c] : null;
      const sigma = (sky !== null && sky !== undefined) ? ((sky.pixelSigma > 0) ? sky.pixelSigma : sky.sigma) : NaN;
      if ( !(sigma > 0) )
         continue;
      const inner = MLRGhostHaloValue( halo, c, halo.x + 1.5*halo.rMin, halo.y, false );
      const outer = MLRGhostHaloValue( halo, c, halo.x + 0.9*halo.rMax, halo.y, false );
      if ( inner - outer >= MLR_PIPELINE_HALO_CONTRAST*sigma )
         return true;
   }
   return false;
}

/*
 * After the ghost fit (M9b, design 7.7 step 5): every estimate of every
 * source with its uncertainty, the spike refinement about the best one
 * (step 6), the selection, the one loop back (a lattice whose ladder axis
 * was free is refined once more under the chosen estimate when that is at
 * least twice as tight as the prior it had; tied for a star), the user's
 * "source" nudge (method user; nothing is rendered again), and the sensor
 * coordinates (left out for a registered or warped image, D24).
 */
function MLRPipelineEstimateSources( channels, width, height, located, flags, options )
{
   MLRHeartbeat( "estimate" );
   const ls = MLROption( options, "lengthScale", 1 );
   const context = located.context;
   const warped = flags !== null && flags.warped === true;
   const adjustOption = MLROption( options, "adjust", null );
   const adjust = (adjustOption !== null) ? MLRNewAdjust( adjustOption ) : null;
   const vaneAngles = (context.vanes !== null && context.vanes.anglesDeg !== undefined) ? context.vanes.anglesDeg : [];
   const lattices = [];
   for ( const s of located.sources )
      for ( const L of s.lattices )
         lattices.push( L );
   const plan = MLRPipelineRemovalPlan( located.sources, lattices, width, height, channels.length, { adjust: null } );
   for ( const src of located.sources )
   {
      const L0 = (src.lattices.length > 0) ? src.lattices[0] : null;
      if ( L0 === null )
      {
         // a ghost-only source: a measured star
         src.estimates = [ MLRSourceEstimateNew( src.method, src.x, src.y, src.sigma, "" ) ];
         src.estimated = src.method !== "star";
         continue;
      }
      const cp = src.patternCentre;
      const radius = (src.associationRadius > 0) ? src.associationRadius :
                     MLRAssociationRadius( cp, L0.K, context.sensorCentre, ls, 0, context.tiltBound );
      src.associationRadius = radius;
      const estimates = [];
      if ( src.starPresent )
         estimates.push( MLRSourceEstimateNew( "star", src.x, src.y, (src.sigma > 0) ? src.sigma : MLR_SE_STAR_SIGMA,
                                               src.saturated ? "" : "unsaturated core" ) );
      // halo (design 7.7 step 5): a star off the frame by MLRHaloCentre()
      // (M7), whose power law reaches across the frame edge; else the ghost
      // fit's fitted halo centre, when star removal left a patch (the halo
      // "survives outside the removed zone"; without a patch the M7
      // starless scene's ghost light, 190 to 220 sky sigmas, posed as a
      // halo 160 px off); else the removed patch's centroid
      const hc = (src.halo !== null && src.halo !== undefined && src.halo.centre !== undefined) ? src.halo.centre : null;
      const haloFloor = MLROption( options, "haloCentreFloor", MLR_SE_HALO_FLOOR );
      if ( src.haloCentreFit !== undefined && src.haloCentreFit !== null && src.haloCentreFit.found )
         estimates.push( MLRSourceEstimateHalo( { x: src.haloCentreFit.x, y: src.haloCentreFit.y,
                                                  sigma: Math.max( context.factor, src.haloCentreFit.rms*context.factor ) },
                                                { lengthScale: ls, haloCentreFloor: haloFloor,
                                                  note: "the halo of a star outside the image" } ) );
      else if ( hc !== null && hc.fitted && hc.x === hc.x && src.removedPatch !== undefined && src.removedPatch !== null &&
                MLRPipelineHaloSignificant( src.halo, located.skyModels ) )
         estimates.push( MLRSourceEstimateHalo( hc, { lengthScale: ls, haloCentreFloor: haloFloor,
                                                     note: "the halo centre of the ghost fit" } ) );
      else if ( src.removedPatch !== undefined && src.removedPatch !== null )
         estimates.push( MLRSourceEstimateHalo( { x: src.removedPatch.x, y: src.removedPatch.y, sigma: 0 },
                                                { lengthScale: ls, haloCentreFloor: haloFloor,
                                                  note: "the centroid of the removed core" } ) );
      // offset: the field map, else the filter's saved pattern offset
      let predicted = null;
      if ( context.fieldMap !== null && context.fieldMap !== undefined )
      {
         const p = MLRFieldMapSource( context.fieldMap, cp.x, cp.y, context.filter, L0.K );
         if ( p !== null )
            predicted = { x: p.x, y: p.y, sigma: (p.sigma > 0) ? p.sigma : 0 };
      }
      if ( predicted !== null || (context.patternOffset !== null && context.patternOffset !== undefined) )
         estimates.push( MLRSourceEstimateOffset( cp, context.patternOffset, {
            lengthScale: ls, warped, K: L0.K, cpSigma: cp.sigma || 0, predicted } ) );
      const le = MLRSourceEstimateLattice( L0, { lengthScale: ls, warped } );
      if ( le !== null )
         estimates.push( le );
      estimates.push( MLRSourceEstimateCentre( cp, radius ) );
      // spikes refine the best estimate that is not a star (design 7.7 step 6)
      let prior = null;
      for ( const e of estimates )
         if ( !e.bound && (prior === null || e.sigma < prior.sigma) )
            prior = e;
      src.spikeRefine = null;
      if ( prior !== null && prior.method !== "star" && MLROption( options, "spikeRefine", true ) )
      {
         const sr = MLRSpikeRefineFromPrior( channels, width, height, prior, plan, {
            anglesDeg: vaneAngles, lengthScale: ls, factor: context.factor, warped,
            discs: MLRSpikeShadowDiscs( src.lattices, src.ghosts || [] ),
            vaneWidth: (L0.vanes !== null && L0.vanes !== undefined && L0.vanes.width > 0) ? L0.vanes.width : 0.025 } );
         src.spikeRefine = sr;
         if ( sr.used )
            estimates.push( sr.estimate );
      }
      let chosen = MLRSelectSourceEstimate( estimates, { lengthScale: ls } );
      // the one loop back (design 7.7 step 5)
      if ( MLROption( options, "sourceLoopBack", true ) && L0.sourceFitted && chosen.method !== "lattice" &&
           chosen.method !== "centre" )
      {
         const priorUsed = (src.axisPriorSigma > 0) ? src.axisPriorSigma : radius;
         if ( 2*chosen.sigma <= priorUsed )
         {
            // tied for star and user, under a Gaussian prior otherwise (the
            // design). Tried in M9b and not kept: tying it for every method;
            // on starlessMaster that moved the pattern centre 0.8 px (13 px
            // of a real frame) from the truth, where the prior leaves it at
            // 0.2 px, and the lattice layers with and without the star then
            // differ by 6.4 % instead of 3.4 % (sourceLoopBackTie: true)
            const tied = chosen.method === "star" || chosen.method === "user" ||
                         MLROption( options, "sourceLoopBackTie", false );
            MLRLocateAddLattices( located.work, src.lattices, +1 );
            // the start carries the chosen position as its ladder axis (an
            // initial lattice's own star would otherwise stay the axis)
            const start = Object.assign( {}, L0, { star: { x: chosen.x, y: chosen.y, rCore: L0.star.rCore || 0 } } );
            const refit = MLRFitLattice( located.work, MLRLocateFitOptions( context, Object.assign( {
               star: { x: chosen.x, y: chosen.y, rCore: tied ? (src.rCore || 0) : 0 }, initial: start,
               source: { x: chosen.x, y: chosen.y }, fitSource: !tied,
               sourcePrior: tied ? null : { x: chosen.x, y: chosen.y, sigma: chosen.sigma }, sourceBound: radius,
               maxEvaluations: MLR_LOCATE_JOINT_EVALUATIONS, referenceChannel: src.referenceChannel, maxLattices: 1,
               maskStreaks: false, forced: L0.marked === true }, (L0.discSky === true) ? { discSky: true } : {} ) ) );
            const R = refit.lattices[0];
            // M10e (D54): a marked lattice's refit is kept forced, as it was
            if ( R !== undefined && (R.accepted || (L0.marked === true && R.forced === true)) )
            {
               R.id = L0.id;
               R.alias = L0.alias;
               R.sourceId = src.id;
               src.lattices[0] = R;
               located.lattices.push( R );
               src.patternCentre = { x: R.patternCentre.x, y: R.patternCentre.y, sigma: src.patternCentre.sigma };
               src.fitPosition = { x: R.star.x, y: R.star.y };
               src.axisRefit = { from: chosen.method, sigma: chosen.sigma, priorSigma: priorUsed, tied,
                                 moved: Math.hypot( R.star.x - L0.star.x, R.star.y - L0.star.y ) };
            }
            MLRLocateAddLattices( located.work, src.lattices, -1 );
         }
      }
      // the user's placement (design 7.14 "source"): method user; nothing
      // that is removed reads it
      const nudge = (adjust !== null) ? MLRAdjustNudge( adjust, src.id, "source" ) : [ 0, 0 ];
      if ( nudge[0] !== 0 || nudge[1] !== 0 )
      {
         estimates.push( MLRSourceEstimateNew( "user", chosen.x + nudge[0], chosen.y + nudge[1], 0.25,
                                               "placed by the user" ) );
         chosen = MLRSelectSourceEstimate( estimates, { lengthScale: ls } );
      }
      src.x = chosen.x;
      src.y = chosen.y;
      src.sigma = chosen.sigma;
      src.method = chosen.method;
      src.estimated = chosen.estimated;
      src.confirm = chosen.confirm;
      src.inconsistent = chosen.inconsistent;
      src.estimates = chosen.estimates;
      if ( chosen.note.length > 0 )
         src.note = (src.note !== undefined && src.note.length > 0) ? src.note + "; " + chosen.note : chosen.note;
      src.offset = { x: src.patternCentre.x - src.x, y: src.patternCentre.y - src.y };
      src.inFrame = src.x >= -0.5 && src.y >= -0.5 && src.x <= width - 0.5 && src.y <= height - 0.5;
      // sensor coordinates (D24): a single sub or an unregistered master
      const origin = context.sensorOrigin;
      if ( flags !== null && (flags.registered === true || flags.warped === true) )
      {
         src.sensor = null;
         src.sensorNote = "registered to another image: sensor coordinates are not reported";
      }
      else
         src.sensor = (origin !== null && origin !== undefined) ? { x: src.x + origin.x, y: src.y + origin.y } : null;
   }
}

/*
 * The reference channel of a pipeline result: that of the first source's
 * fit, else 0. Grey masks show this channel (design 7.10).
 */
function MLRPipelineReferenceChannel( sources )
{
   for ( const s of sources )
      if ( s.referenceChannel >= 0 )
         return s.referenceChannel;
   return 0;
}

/*
 * R17 (D43, [Enable]): the candidate lattices the user asked to remove
 * although they were not accepted. adjust.forced lists star positions
 * [ x, y ]; each picks, among result.allLattices whose fit star lies within
 * MLR_FORCED_MATCH_PX, the one with the highest z. It is marked forced, so
 * the removal plan takes every channel of it. One that no source holds
 * becomes a source of its own (method "candidate"), with the candidate's
 * star as its position. Lattices and sources forced earlier and no longer
 * listed are taken back, so the call is idempotent and adjust.forced alone
 * says what is forced (the dialog, Apply and an icon replay call it).
 * Returns the lattices forced now.
 */
#define MLR_FORCED_MATCH_PX       8

function MLRPipelineBestCandidate( result, x, y )
{
   let best = null;
   for ( const L of (result.allLattices || []) )
   {
      if ( L.star === undefined || L.star === null || !(Math.hypot( L.star.x - x, L.star.y - y ) <= MLR_FORCED_MATCH_PX) )
         continue;
      if ( best === null || L.z > best.z )
         best = L;
   }
   return best;
}

function MLRPipelineApplyForced( result, adjust, width, height )
{
   MLRPipelineNameCandidates( result );
   const wanted = [];
   for ( const p of ((adjust !== null && adjust !== undefined) ? (adjust.forced || []) : []) )
   {
      const L = MLRPipelineBestCandidate( result, p[0], p[1] );
      if ( L !== null && !wanted.includes( L ) )
         wanted.push( L );
   }
   // take back what is no longer listed
   for ( const L of (result.allLattices || []) )
      if ( L.forcedByUser === true && !wanted.includes( L ) )
      {
         L.forced = false;
         L.forcedByUser = false;
      }
   const keep = result.sources.filter( s => !(s.forcedByUser === true && !wanted.includes( s.lattices[0] )) );
   if ( keep.length !== result.sources.length )
   {
      result.sources = keep;
      result.lattices = result.lattices.filter( L => keep.some( s => s.lattices.includes( L ) ) );
   }
   for ( const L of wanted )
   {
      if ( L.forced !== true )
      {
         L.forced = true;
         L.forcedByUser = true;
      }
      if ( result.sources.some( s => s.lattices.includes( L ) ) )
         continue;
      // D357: by the name the list of sources has for it, else the next one
      const named = result.candidateNames.find( q => q.lattice === L );
      let id = (named !== undefined) ? named.id : "";
      let n = result.sources.length + 1;
      while ( id === "" || result.sources.some( s => s.id === id ) )
         id = "S" + n++;
      L.sourceId = id;
      result.sources.push( {
         id, x: L.star.x, y: L.star.y, sigma: 0, method: "candidate",
         inFrame: L.star.x >= -0.5 && L.star.y >= -0.5 && L.star.x <= width - 0.5 && L.star.y <= height - 0.5,
         sensor: null, saturated: false, rCore: L.star.rCore || 0,
         patternCentre: { x: L.patternCentre.x, y: L.patternCentre.y, sigma: 0 },
         offset: { x: L.patternCentre.x - L.star.x, y: L.patternCentre.y - L.star.y },
         ambiguousCentre: false, lattices: [ L ], ghost: null, ghosts: [], halo: null,
         note: "a candidate removed at the user's request (Enable): it was not accepted",
         forcedByUser: true } );
      result.lattices.push( L );
   }
   result.report = result.sources.map( MLRSourceReport );
   return wanted;
}

// ----------------------------------------------------------------------------
// M11m: the centre reflection of a marked or forced pattern (design 7.31)
// ----------------------------------------------------------------------------

/*
 * M11m (design 7.31, D182, D185): the ghostForced list of a source: the
 * radii of options.ghostForced, with "own" (the lattice's own zero order,
 * MLRFitGhostM9b()) when automatic and centreForced (true), or when its box
 * "Centre reflection" is ticked.
 */
function MLRPipelineCentreForced( options, adjust, sourceId, automatic )
{
   const list = (MLROption( options, "ghostForced", {} )[sourceId] || []).slice();
   if ( (automatic && MLROption( options, "centreForced", true ) === true) || MLRAdjustCentre( adjust, sourceId ) === 1 )
      list.push( "own" );
   return list;
}

/*
 * M11m (D183, D185): the ghost fits that MLRPipelineApplyCentre() owes the
 * sources of result under adjust: [ { source, lattice, kind ("forced": a
 * candidate taken with [Enable]; "box": a source the tool found,
 * its box ticked), own, key } ], or { source, restore: true } for a found
 * source whose box no longer asks for it. A marked or added source is
 * fitted by MLRPipelineApplyMarked() itself; a fit already made on the
 * source object (src.centreKey) is not owed again.
 */
function MLRPipelineCentreTasks( result, adjust, options )
{
   const tasks = [];
   const forcedFit = MLROption( options, "forcedGhostFit", true ) === true;
   const automatic = MLROption( options, "centreForced", true ) === true;
   const fallback = MLROption( options, "centreFallback", true ) === true;
   for ( const src of result.sources )
   {
      if ( src.marked === true || src.added === true )
         continue;
      const L = src.lattices.find( q => q.accepted || q.forced ) || null;
      const box = MLRAdjustCentre( adjust, src.id );
      let kind = null;
      let own = false;
      if ( src.forcedByUser === true && L !== null )
      {
         if ( !forcedFit )
            continue;
         kind = "forced";
         own = automatic || box === 1;
      }
      else if ( box === 1 && L !== null )
      {
         kind = "box";
         own = true;
      }
      else
      {
         if ( src.centreSaved !== undefined )
            tasks.push( { source: src, restore: true } );
         continue;
      }
      const key = JSON.stringify( { centre: kind, id: src.id, star: [ L.star.x, L.star.y ], K: L.K,
                                    c: [ L.patternCentre.x, L.patternCentre.y ], R: L.discRadius, own, fallback,
                                    added: adjust.added, deleted: adjust.deleted } );
      if ( src.centreKey === key )
         continue;
      tasks.push( { source: src, lattice: L, kind, own, key } );
   }
   return tasks;
}

/*
 * M11m (D185): true when MLRPipelineApplyCentre() would make a ghost fit
 * that result does not hold yet (the dialog shows its progress line then).
 */
function MLRPipelineCentreNeedsFit( result, adjust, options )
{
   if ( result === null || result === undefined || result.located === null || result.located === undefined ||
        MLROption( options, "fitGhost", true ) !== true )
      return false;
   const cache = (result.markedCache !== undefined) ? result.markedCache : {};
   return MLRPipelineCentreTasks( result, MLRNewAdjust( adjust || {} ), options )
             .some( t => t.restore !== true && cache[t.key] === undefined );
}

/*
 * M11m (design 9.1, centreCached): the ghost fits of sources made
 * (MLRPipelineFitGhosts()) and those MLRPipelineApplyCentre() made.
 */
var s_MLRCentreCounters = { fits: 0, ghostFits: 0 };

function MLRCentreCounters()
{
   return s_MLRCentreCounters;
}

/*
 * M11m (design 7.31, D183, D185): the centre reflection of the sources that
 * MLRPipelineApplyMarked() does not fit, after MLRPipelineApplyForced().
 * (1) The source of each forced candidate ([Enable]; option
 * forcedGhostFit, true) gets the per-source ghost fit and source estimate
 * of a marked entry, on a copy of the maps with its lattice out, its own
 * zero order forced (centreForced, true, or its box ticked). The estimate
 * runs without its loop back: the lattice stays the one [Enable]
 * picked, so that MLRPipelineApplyForced() still knows it. (2) A source
 * the tool found whose box is ticked gets its ghost fit again with its own
 * zero order forced, at the position its fit used; its first ghosts come
 * back when the box leaves 1. Each fit is made once per detection and kept
 * in result.markedCache: a later call re-uses it (sliders never refit).
 * Idempotent, as MLRPipelineApplyForced() is. Returns { fitted, cached }.
 */
function MLRPipelineApplyCentre( channels, width, height, result, adjust, options )
{
   const out = { fitted: 0, cached: 0 };
   if ( result === null || result === undefined || result.located === null || result.located === undefined ||
        MLROption( options, "fitGhost", true ) !== true )
      return out;
   const a = MLRNewAdjust( adjust || {} );
   const tasks = MLRPipelineCentreTasks( result, a, options );
   if ( tasks.length === 0 )
      return out;
   const located = result.located;
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   if ( result.markedCache === undefined )
      result.markedCache = {};
   const base = (result.markedBase !== undefined && result.markedBase !== null) ? result.markedBase : null;
   for ( const t of tasks )
   {
      const src = t.source;
      if ( t.restore === true )
      {
         Object.assign( src, src.centreSaved );
         delete src.centreSaved;
         delete src.centreKey;
         continue;
      }
      let saved = result.markedCache[t.key];
      if ( saved === undefined )
      {
         MLRHeartbeat( "centreReflection" );
         ++s_MLRCentreCounters.fits;
         const L = t.lattice;
         const ghostForced = Object.assign( {}, MLROption( options, "ghostForced", {} ) );
         ghostForced[src.id] = (ghostForced[src.id] || []).concat( t.own ? [ "own" ] : [] );
         const ghostOptions = Object.assign( {}, options || {}, { imageFlags: flags, ghostForced } );
         if ( t.kind === "forced" )
         {
            // the maps of a marked entry: the added lattices out, the
            // deleted ones back, this one out
            const work = MLRLocateCopyMaps( located.work );
            const addedLattices = [];
            for ( const q of result.sources )
               if ( q.added === true )
                  for ( const Lq of q.lattices )
                     addedLattices.push( Lq );
            const restored = [];
            for ( const q of (result.deletedSources || []) )
               for ( const Lq of q.lattices )
                  restored.push( Lq );
            MLRLocateAddLattices( work, addedLattices, -1 );
            MLRLocateAddLattices( work, restored, +1 );
            MLRLocateAddLattices( work, [ L ], -1 );
            src.fitPosition = { x: L.star.x, y: L.star.y };
            src.starPresent = !(flags !== null && flags.starless === true) && src.rCore > 0;
            const mini = Object.assign( {}, located, { sources: [ src ], ghostSources: [], work, skyModels: MLRLocateSkyModels( work ) } );
            MLRPipelineFitGhosts( channels, width, height, mini, ghostOptions );
            MLRPipelineCorroborateLattices( [ src ] );
            MLRPipelineEstimateSources( channels, width, height, mini, flags, Object.assign( {}, options || {}, { sourceLoopBack: false } ) );
            saved = {};
            for ( const k of Object.keys( src ) )
               if ( k !== "lattices" && k !== "centreKey" && k !== "centreSaved" )
                  saved[k] = src[k];
         }
         else
         {
            // the found source's own fit again, at the position it used,
            // on the detection's sky models
            const at = (src.fitPosition !== undefined && src.fitPosition !== null) ? src.fitPosition : { x: src.x, y: src.y };
            const proxy = Object.assign( {}, src, { x: at.x, y: at.y } );
            const mini = Object.assign( {}, located, { sources: [ proxy ], ghostSources: [],
                                                       skyModels: (base !== null && base.skyModels !== undefined) ? base.skyModels :
                                                                  located.skyModels } );
            MLRPipelineFitGhosts( channels, width, height, mini, ghostOptions );
            saved = { ghosts: proxy.ghosts, halo: proxy.halo, ghostFit: proxy.ghostFit };
         }
         saved = MLRPipelineDeepCopy( saved, new Map() );
         result.markedCache[t.key] = saved;
         ++out.fitted;
      }
      else
         ++out.cached;
      if ( t.kind === "box" && src.centreSaved === undefined )
         src.centreSaved = { ghosts: src.ghosts, halo: src.halo, ghostFit: src.ghostFit };
      Object.assign( src, MLRPipelineDeepCopy( saved, new Map() ) );
      src.centreKey = t.key;
   }
   result.report = result.sources.map( MLRSourceReport );
   return out;
}

/*
 * M11m (design 7.31, D186): the ghost of a source that is its pattern's own
 * zero order and was asked for (marked, forced, or its box), or null.
 */
function MLRCentreGhost( src )
{
   // M11r (D244): the ghost drawn by hand first
   const drawn = (src.ghosts || []).find( g => g.drawnGhost === true && g.centreReflection !== undefined );
   if ( drawn !== undefined )
      return drawn;
   return (src.ghosts || []).find( g => g.ownZero === true && g.centreReflection !== undefined ) || null;
}

/*
 * M11m (D185), D369: whether the box "Ghost correction" shows as ticked for a
 * source: not while it is off; else the source's own value when the user set
 * one, or whether it has a ghost to remove (the automatic rule).
 */
function MLRCentreBoxShown( src, adjust )
{
   if ( MLRAdjustGhostsLeft( adjust ) )
      return false;
   const box = MLRAdjustCentre( adjust, src.id );
   if ( box !== undefined )
      return box === 1;
   return MLRAdjustGhosts( src, adjust ).some( g => MLRAdjustGhostSelected( g, adjust ) );
}

/*
 * D369 (design 7.76): what is said of a source's reflections around the star
 * while Ghost correction is off: "ghost of 575 px left in the image (Ghost
 * correction is off)", with those enabled one by one named first; "" while it
 * is on, or when the source has none.
 */
function MLRGhostsLeftText( src, adjust )
{
   if ( !MLRAdjustGhostsLeft( adjust ) )
      return "";
   const list = MLRAdjustGhosts( src, adjust ).filter( g => MLRAdjustGhostSelected( g, adjust ) );
   const Text = ( a, what ) => (a.length === 0) ? "" : ((a.length === 1) ? "ghost of " : "ghosts of ") + MLRStarGhostSizesText( a.map( g => g.R0 ) ) + " " + what;
   const Left = g => MLRAdjustReflectionOff( adjust, src.id, MLRAdjustGhostKey( g ) );
   return [ Text( list.filter( g => !Left( g ) ), "removed" ), Text( list.filter( Left ), "left in the image (Ghost correction is off)" ) ].filter( t => t.length > 0 ).join( ", " );
}

/*
 * D319 (design 7.50): "reflections around the star removed: 575, 406 and 372
 * px in radius, fitted with the edges" when Fit edges found any for the source,
 * else "".
 */
function MLRStarGhostsStatusText( src, adjust )
{
   const list = MLRAdjustGhosts( src, adjust ).filter( g => g.donut === true );
   if ( list.length === 0 )
      return "";
   const one = list.length === 1;
   if ( !MLRAdjustGhostSelected( list[0], adjust ) )
      return "reflection" + (one ? "" : "s") + " around the star left in the image (Ghost correction is off for it)";
   return "reflection" + (one ? "" : "s") + " around the star removed: " + MLRStarGhostSizesText( list.map( g => g.R0 ) ) + " in radius, fitted with the edges";
}

/*
 * M11m (D186): the status words of a source's centre reflection under
 * adjust, "" when it has none to speak of.
 */
function MLRCentreStatusText( src, adjust )
{
   // D369
   if ( MLRAdjustGhostsLeft( adjust ) )
      return MLRGhostsLeftText( src, adjust );
   const fitted = MLRStarGhostsStatusText( src, adjust );
   if ( fitted.length > 0 )
      return fitted;
   const box = MLRAdjustCentre( adjust, src.id );
   const g = MLRCentreGhost( src );
   if ( g === null )
   {
      if ( box === 0 && (src.ghosts || []).some( q => q.ownZero === true ) )
         return "centre reflection left in the image (Ghost correction is off for it)";
      return "";
   }
   if ( box === 0 && !(adjust.ghostEdges !== undefined && adjust.ghostEdges[src.id] !== undefined) )
      return "centre reflection left in the image (Ghost correction is off for it)";
   const z = (g.edgeZ === g.edgeZ) ? g.edgeZ.toFixed( 1 ) : "?";
   // M11r (D244): "centre reflection: drawn by hand, measured (edge 8.8
   // sigma)" or "... not measured"
   if ( g.drawnGhost === true )
      return MLRAdjustGhostSelected( g, adjust ) ?
             "centre reflection: drawn by hand, " + ((g.centreReflection === "faint") ? "not measured; tune it with its Amount" :
                                                    "measured (edge " + z + " sigma)") : "";
   if ( g.centreReflection === "faint" )
      return MLRAdjustGhostSelected( g, adjust ) ?
             "centre reflection not measured: drawn like the pattern's reflections; tune it with its Amount" :
             "centre reflection too faint to measure: tick Ghost correction to remove it anyway";
   if ( !MLRAdjustGhostSelected( g, adjust ) )
      return "";
   return "centre reflection removed (edge " + z + " sigma" +
          ((g.centreReflection === "fallback") ? ", measured on the pattern's own disc" : "") + ")";
}

/*
 * M11m (D186): the report's lines on the centre reflections of result
 * under adjust: "S1: centre reflection: measured (edge 8.8 sigma), removed
 * with the marked pattern", "... not measured: drawn like the pattern's
 * reflections", and so on.
 */
function MLRCentreReportLines( result, adjust )
{
   const lines = [];
   if ( result === null || result === undefined )
      return lines;
   const a = MLRNewAdjust( adjust || {} );
   for ( const src of result.sources )
   {
      // D369
      if ( MLRAdjustGhostsLeft( a ) )
      {
         const left = MLRGhostsLeftText( src, a );
         if ( left.length > 0 )
            lines.push( src.id + ": " + left );
         continue;
      }
      const fitted = MLRStarGhostsStatusText( src, a );
      if ( fitted.length > 0 )
      {
         lines.push( src.id + ": " + fitted );
         continue;
      }
      const g = MLRCentreGhost( src );
      const box = MLRAdjustCentre( a, src.id );
      if ( g === null )
      {
         if ( box !== undefined && (src.ghosts || []).some( q => q.ownZero === true ) )
            lines.push( src.id + ": centre reflection: " + ((box === 0) ? "left in the image (box unticked)" : "not fitted") );
         continue;
      }
      const how = (src.marked === true) ? "with the marked pattern" :
                  ((src.forcedByUser === true) ? "with the pattern removed at your request" : "the box ticked");
      const z = (g.edgeZ === g.edgeZ) ? g.edgeZ.toFixed( 1 ) : "?";
      const selected = MLRAdjustGhostSelected( g, a );
      let t;
      if ( g.drawnGhost === true )
         t = "drawn by hand, " + ((g.centreReflection === "faint") ? "not measured (edge " + z + " sigma)" : "measured (edge " + z +
             " sigma)") + ", " + (selected ? "removed " + how : "left in the image" + ((box === 0) ? " (box unticked)" : ""));
      else if ( g.centreReflection === "faint" )
         t = "not measured (edge " + z + " sigma, under " + MLR_CENTRE_MIN_Z + ")" +
             (selected ? ": drawn like the pattern's reflections, the box ticked" : ": not removed");
      else
         t = ((g.centreReflection === "fallback") ? "measured on the pattern's own disc" : "measured") + " (edge " + z + " sigma), " +
             (selected ? "removed " + how : "left in the image" + ((box === 0) ? " (box unticked)" : ""));
      lines.push( src.id + ": centre reflection: " + t );
   }
   return lines;
}

// ----------------------------------------------------------------------------
// M11k: a pattern needs a source (design 7.7, D170 to D174)
// ----------------------------------------------------------------------------

/*
 * The candidate that [Enable] offers (R17, D43; M11k, D172): the
 * strongest fitted lattice that the removal does not take (not accepted, or
 * accepted with no channel), every lattice refused for want of a source
 * after every other, whatever its z (with it every fit about its star: a
 * second lattice, a first pass, the retry's fit); null when there is none.
 * A fit about the star of a lattice that is removed is not offered: it is
 * the same pattern (a first pass that the finer pass accepted, or a second
 * lattice that was not accepted); nor is a refused pattern that a later
 * stage found again (L.noSource.confirmedBy), nor a fit about its star, nor
 * one that a brighter star's pattern rules out (D346).
 * M11i (design 7.29, D149, "Between 3 and 8"): a fit of the retry's third
 * step that passes the rule of 3 and not its own of 8 (L.discSkyBand) is
 * offered before every other that is not refused, whatever their z.
 */
function MLRPipelineOfferCandidate( result )
{
   if ( result === null || result === undefined )
      return null;
   const Removed = L => (result.lattices || []).includes( L ) &&
                        (L.forced === true || (L.accepted === true && (L.perChannel || []).some( pc => pc.accepted )));
   // (D357: nor another fit of a pattern the user disabled)
   const off = (result.deletedSources || []).reduce( ( p, s ) => p.concat( s.lattices ), [] );
   const list = MLRPipelineCandidates( result, (result.lattices || []).filter( Removed ).concat( off ), L => L.forced === true );
   return (list.length > 0) ? list[0] : null;
}

/*
 * Every fit of that rule, the one offered first at the head: the third step's,
 * the others by their z, the refused ones by theirs. removed: the lattices that
 * are; Taken( L ): one that is left out besides those and the deleted ones.
 */
function MLRPipelineCandidates( result, removed, Taken )
{
   // the refused patterns, and every other fit about their stars (a second
   // lattice of the same fit, a retry's fit): the same star, too faint
   const refusedAt = (result.allLattices || []).filter( L => L.refused === "noSource" && L.star !== undefined && L.star !== null );
   const Confirmed = R => R.noSource !== undefined && R.noSource !== null && R.noSource.confirmedBy !== undefined &&
                          R.noSource.confirmedBy !== null;
   const best = [];
   const refused = [];
   const band = [];
   for ( const L of (result.allLattices || []) )
   {
      if ( L.star === undefined || L.star === null || L.deletedByUser === true || removed.includes( L ) || Taken( L ) )
         continue;
      // (D346: a brighter star's pattern rules it out)
      if ( L.refused === "otherGlass" )
         continue;
      if ( removed.some( R => R.star !== undefined && R.star !== null &&
                              Math.hypot( R.star.x - L.star.x, R.star.y - L.star.y ) <= MLR_FORCED_MATCH_PX ) )
         continue;
      // the same pattern under another star position (a refit moved the
      // removed lattice's ladder axis to the estimated source, OIII: 57 px):
      // K within 2 % and the pattern centre within half a disc radius;
      // removing it anyway would take the pattern out twice
      if ( removed.some( R => R.patternCentre !== undefined && L.patternCentre !== undefined &&
                              Math.abs( L.K/R.K - 1 ) <= 0.02 &&
                              Math.hypot( R.patternCentre.x - L.patternCentre.x, R.patternCentre.y - L.patternCentre.y ) <=
                                 0.5*R.discRadius ) )
         continue;
      const near = refusedAt.filter( R => Math.hypot( R.star.x - L.star.x, R.star.y - L.star.y ) <= MLR_FORCED_MATCH_PX );
      if ( near.length > 0 )
      {
         if ( near.some( Confirmed ) )
            continue;
         refused.push( L );
      }
      else
         ((L.discSkyBand === true) ? band : best).push( L );
   }
   for ( const list of [ band, best, refused ] )
      list.sort( ( p, q ) => q.z - p.z );
   return band.concat( best, refused );
}

/*
 * D357 (design 7.69): the patterns that were found and are not removed, one
 * per star, the strongest first: the lattices that MLRPipelineApplyForced()
 * takes there. What the user forced counts as not removed.
 */
function MLRPipelineFoundPatterns( result )
{
   const own = result.sources.filter( s => s.forcedByUser !== true );
   const Taken = L => L.accepted === true && (L.perChannel || []).some( pc => pc.accepted );
   const removed = [];
   for ( const s of own )
      for ( const L of s.lattices )
         if ( Taken( L ) || (L.forced === true && L.forcedByUser !== true) )
            removed.push( L );
   const found = [];
   for ( const q of MLRPipelineCandidates( result, removed, () => false ) )
   {
      const L = MLRPipelineBestCandidate( result, q.star.x, q.star.y );
      // one the list has already: its star's, or the same pattern under another
      // star (a source removed for its ghost alone has no row for the pattern)
      const Near = p => Math.hypot( p.x - L.star.x, p.y - L.star.y ) <= MLR_FORCED_MATCH_PX;
      if ( !found.some( e => MLRPipelineSamePattern( e, L ) || Near( e.star ) ) &&
           !own.some( s => !MLRPipelineGhostTaken( s ) && (s.lattices.includes( L ) || Near( s )) ) )
         found.push( L );
   }
   return found;
}

#define MLR_LISTED_STARS          6      // D357: bright stars without a pattern that the list of sources has at most

/*
 * D357: the names of what the detection found besides its sources, whatever the
 * user added, enabled or disabled since: [ { id, x, y, star } ], first the
 * patterns that are not removed, then (star true) the brightest stars without
 * one. Made once per detection, so that a row of the list keeps its name.
 */
function MLRPipelineBaseNames( result )
{
   if ( result.baseNames !== undefined )
      return result.baseNames;
   const own = result.sources.filter( s => s.forcedByUser !== true && s.added !== true && s.marked !== true );
   const names = [];
   let n = own.length + 1;
   const Add = ( x, y, star ) =>
   {
      while ( own.some( s => s.id === "S" + n ) )
         ++n;
      names.push( { id: "S" + n++, x, y, star } );
   };
   for ( const L of MLRPipelineFoundPatterns( result ) )
      Add( L.star.x, L.star.y, false );
   const located = result.located;
   const stars = (located !== null && located !== undefined && located.detection !== null && located.detection !== undefined) ?
                 located.detection.candidates || [] : [];
   const reach = MLRPipelineStarReach( result );
   let count = 0;
   for ( const c of stars )
   {
      // (within a source's own reflection around it, a star is its glare)
      const Near = ( p, r ) => Math.hypot( p.x - c.x, p.y - c.y ) <= Math.max( reach, r );
      if ( c.atBorder === true || names.some( e => Near( e, 0 ) ) ||
           own.some( s => Near( s, Math.max( 0, ...s.lattices.map( L => L.discRadius || 0 ) ) ) ) )
         continue;
      Add( c.x, c.y, true );
      if ( ++count === MLR_LISTED_STARS )
         break;
   }
   result.baseNames = names;
   return names;
}

// how far a star of the detection (a cell of its map) can be from its place (px)
function MLRPipelineStarReach( result )
{
   const maps = (result.located !== null && result.located !== undefined) ? result.located.maps : null;
   return (maps !== null && maps !== undefined && maps.factor > 0) ? 2*maps.factor + 6 : MLR_FORCED_MATCH_PX;
}

// the entry of those names at (x, y) whose id Free( id ), or undefined
function MLRPipelineNameAt( result, x, y, Free )
{
   const reach = MLRPipelineStarReach( result );
   return MLRPipelineBaseNames( result ).find( e => Free( e.id ) && Math.hypot( e.x - x, e.y - y ) <= (e.star ? reach : MLR_FORCED_MATCH_PX) );
}

/*
 * D357: what the list of sources has besides the result's sources now:
 * result.candidateNames = [ { id, x, y, lattice (the pattern, or null for a
 * star without one) } ].
 */
function MLRPipelineNameCandidates( result )
{
   const base = MLRPipelineBaseNames( result );
   const own = result.sources.filter( s => s.forcedByUser !== true );
   const names = [];
   const Free = id => !own.some( s => s.id === id ) && !names.some( e => e.id === id );
   let n = own.length + 1;
   for ( const L of MLRPipelineFoundPatterns( result ) )
   {
      const e = MLRPipelineNameAt( result, L.star.x, L.star.y, Free );
      let id = (e !== undefined) ? e.id : "";
      while ( id === "" || !Free( id ) || (e === undefined && base.some( q => q.id === id )) )
         id = "S" + n++;
      names.push( { id, x: L.star.x, y: L.star.y, lattice: L } );
   }
   const reach = MLRPipelineStarReach( result );
   for ( const e of base )
      if ( e.star && Free( e.id ) && !own.concat( names ).some( p => Math.hypot( p.x - e.x, p.y - e.y ) <= reach ) )
         names.push( { id: e.id, x: e.x, y: e.y, lattice: null } );
   result.candidateNames = names;
}

/*
 * D357: the id of a star that the user added at (x, y): that of its row, else
 * the first one that neither a source has nor a row the user enabled.
 */
function MLRPipelineAddedId( result, adjust, x, y )
{
   const Free = id => !result.sources.some( s => s.id === id );
   const row = MLRPipelineNameAt( result, x, y, Free );
   if ( row !== undefined )
      return row.id;
   const kept = adjust.forced.concat( adjust.added ).map( p => MLRPipelineNameAt( result, p[0], p[1], () => true ) ).filter( e => e !== undefined ).map( e => e.id );
   let n = result.sources.length + 1;
   while ( !Free( "S" + n ) || kept.indexOf( "S" + n ) >= 0 )
      ++n;
   return "S" + n;
}

function MLRPipelineSamePattern( L, R )
{
   return L.patternCentre !== undefined && R.patternCentre !== undefined && Math.abs( L.K/R.K - 1 ) <= 0.02 &&
          Math.hypot( R.patternCentre.x - L.patternCentre.x, R.patternCentre.y - L.patternCentre.y ) <= 0.5*R.discRadius;
}

function MLRPipelineGhostTaken( source )
{
   return (source.ghosts || []).some( g => MLRAdjustGhostSelected( g, null ) );
}

/*
 * D357 (design 7.69): every source that was found, whether it is removed or
 * not: [ { id, x, y, used (something of it is removed), kind, source (the
 * result's, or null), lattice (its pattern, or null) } ] in the order of the
 * ids. kind: "source" (one of the result), "off" (one the user disabled),
 * "candidate" (a pattern found but not accepted), "star" (a bright star about
 * which no pattern was found).
 */
function MLRPipelineListedSources( result )
{
   if ( result === null || result === undefined )
      return [];
   const rows = [];
   const Main = s => s.lattices.find( L => L.accepted || L.forced ) || s.lattices[0] || null;
   for ( const s of result.sources )
      rows.push( { id: s.id, x: s.x, y: s.y, kind: "source", source: s, lattice: Main( s ),
                   used: MLRPipelineGhostTaken( s ) || s.lattices.some( L => L.forced === true ||
                                                                            (L.accepted === true && (L.perChannel || []).some( pc => pc.accepted )) ) } );
   for ( const s of (result.deletedSources || []) )
      rows.push( { id: s.id, x: s.x, y: s.y, kind: "off", source: s, lattice: Main( s ), used: false } );
   const names = result.candidateNames || [];
   const reach = MLRPipelineStarReach( result );
   for ( const e of names )
   {
      const L = e.lattice;
      const Near = r => Math.hypot( r.x - e.x, r.y - e.y ) <= ((L !== null) ? MLR_FORCED_MATCH_PX : reach);
      // (not one that is removed, nor one whose star was drawn or added by hand
      // since)
      if ( (L !== null) ? L.forced === true || rows.some( r => r.source !== null && (r.source.marked === true || r.source.added === true) && Near( r ) ) :
                          rows.some( Near ) )
         continue;
      let id = e.id;
      for ( let n = rows.length + 1; rows.some( r => r.id === id ); ++n )
         if ( !names.some( q => q !== e && q.id === "S" + n ) )
            id = "S" + n;
      rows.push( { id, x: e.x, y: e.y, kind: (L !== null) ? "candidate" : "star", source: null, lattice: L, used: false } );
   }
   const At = r => Number( r.id.slice( 1 ) );
   return rows.sort( ( p, q ) => At( p ) - At( q ) );
}

/*
 * M11k (design 7.7, D173): what the candidate line says it lacks: the first
 * of the three lattice tests it failed (z, score / null, the sum), else
 * (M11t, design 7.37, D258) the first colour rule it failed (the score over
 * the turned null on its own weights, a channel), else (D360, design 7.72) that
 * too few of its reflections show, else that its star cannot cause it, else
 * the tests after those.
 */
function MLRPipelineCandidateNeed( L )
{
   const a = (L.acceptance !== undefined && L.acceptance !== null) ? L.acceptance : null;
   // (M11i, D150's fallback: what the longer search finds is never accepted)
   if ( L.discSkyAsk === true )
      return "what the longer search finds is removed only at your request";
   if ( L.retryStep === 4 && L.discSkyBand === true )
      return "its edges are not sure enough to remove it unasked";
   if ( !(L.z >= MLR_FIT_ACCEPT_Z) || (a !== null && a.z === false) )
      return "6 or more is needed to accept it";
   // (M11i: a fit of the retry's third step is judged at its own ratio)
   if ( a !== null && a.nullRatio === false )
      return "its score is " + (L.score/Math.max( L.nullScore, 1e-30 )).toFixed( 1 ) + " times the turned pattern's; " +
             ((L.nullRatioRule > 0) ? L.nullRatioRule : MLR_FIT_NULL_RATIO) + " is needed";
   if ( a !== null && a.sum === false )
      return "its reflections add up to " + L.sumZ.toFixed( 1 ) + " sigma; " + MLR_FIT_ACCEPT_SIGMA + " is needed";
   // M11t (design 7.37, D258): the two rules of a colour lattice
   const own = (typeof L.nullScoreOwn === "number" && L.nullScoreOwn === L.nullScoreOwn) ? L.nullScoreOwn : -Infinity;
   if ( a !== null && a.nullOwn === false )
      return "its score is " + (L.score/Math.max( L.nullScore, own, 1e-30 )).toFixed( 1 ) +
             " times the turned pattern's when each is weighed by itself; " +
             ((L.nullRatioRule > 0) ? L.nullRatioRule : MLR_FIT_NULL_RATIO) + " is needed";
   if ( a !== null && a.channel === false )
      return "no colour channel shows it by itself";
   // D360 (design 7.72): the reflections one by one
   if ( a !== null && a.evidence === false )
      return "too few of its reflections show by themselves (" + L.evidence.value.toFixed( 1 ) + "; " +
             MLR_FIT_ACCEPT_EVIDENCE + " is needed)";
   if ( L.refused === "noSource" )
      return "its star is too faint to cause it";
   return "it failed the tests after these";
}

/*
 * M11k: a ratio of light to two figures (11, 4.1, 0.059).
 */
function MLRNoSourceRatioText( ratio )
{
   if ( !(ratio === ratio) )
      return "-";
   if ( ratio === Infinity )
      return "infinitely many";
   return (ratio >= 10) ? ratio.toFixed( 0 ) : ratio.toPrecision( 2 );
}

/*
 * M11k: the state of a refused pattern (an entry of located.noSource) in a
 * result: "found" (a later stage found it again without a star: removed),
 * "user" (a source of the user's at its star: Enable, Add star, a
 * marked star), or "refused" (not removed).
 */
function MLRNoSourceState( result, e )
{
   if ( e.confirmedBy !== null && e.confirmedBy !== undefined )
      return "found";
   if ( (result.sources || []).some( s => s.lattices.length > 0 &&
                                          Math.hypot( s.x - e.star.x, s.y - e.star.y ) <= MLR_FORCED_MATCH_PX ) )
      return "user";
   return "refused";
}

/*
 * M11k: the entry of result.located.noSource whose star is the star a
 * lattice L was fitted about (within MLR_FORCED_MATCH_PX), or null.
 */
function MLRNoSourceAbout( result, L )
{
   if ( result === null || result === undefined || result.located === null || result.located === undefined ||
        L === null || L === undefined || L.star === undefined || L.star === null )
      return null;
   for ( const e of (result.located.noSource || []) )
      if ( Math.hypot( L.star.x - e.star.x, L.star.y - e.star.y ) <= MLR_FORCED_MATCH_PX )
         return e;
   return null;
}

/*
 * M11k (design 7.7, D173): the status lines of the patterns refused for want
 * of a source (result.located.noSource), one per pattern that is still not
 * removed, shown after the "Found n sources" line. offer: the lattice
 * [Enable] offers (MLRPipelineOfferCandidate()), or null; when it is
 * the refused pattern the line says how to have it removed.
 */
function MLRNoSourceStatusLines( result, offer )
{
   const lines = [];
   if ( result === null || result === undefined || result.located === null || result.located === undefined )
      return lines;
   for ( const e of (result.located.noSource || []) )
   {
      if ( MLRNoSourceState( result, e ) !== "refused" )
         continue;
      let t = "Found a pattern about the star at (" + e.star.x.toFixed( 0 ) + ", " + e.star.y.toFixed( 0 ) + "), but that star is " +
              "too faint to cause it (the pattern would hold " + MLRNoSourceRatioText( e.ratio ) + " times the star's light): " +
              "not removed.";
      if ( MLRNoSourceAbout( result, offer ) === e )
         t += " If you can see it in the image, enable it in the list of sources, or use Manual lattice.";
      lines.push( t );
   }
   return lines;
}

/*
 * M11k (design 7.7, D173): the console's and the report's line of a refused
 * pattern (an entry of located.noSource), with its numbers; state as
 * MLRNoSourceState() gives it ("refused" when absent).
 */
function MLRNoSourceReportLine( e, state )
{
   const F = ( v, d ) => (typeof v === "number" && isFinite( v )) ? v.toFixed( d ) : "-";
   const s = state || "refused";
   let t = ((s === "refused") ? "Pattern not removed (no source)" : "Pattern refused (no source)") + ": fitted about the star at (" +
           F( e.star.x, 1 ) + ", " + F( e.star.y, 1 ) + "); K " + F( e.K, 1 ) + " px, disc " + F( e.discRadius, 1 ) + " px, z " +
           F( e.z, 2 ) + ", " + F( e.nullRatio, 1 ) + " times its null. It would hold " + F( e.reflected, 1 ) + " against the star's " +
           F( e.starFlux, 1 ) + " (ratio " + F( e.ratio, 1 ) + ", limit " + ((e.limit !== undefined) ? e.limit : 2) + "). " +
           "No other star within " + F( e.radius, 0 ) + " px qualifies";
   const others = e.others || [];
   if ( others.length > 0 )
      t += " (" + others.length + " more failed: " + others.map( o => "(" + F( o.x, 1 ) + ", " + F( o.y, 1 ) + "), ratio " +
                                                                    F( o.ratio, 1 ) ).join( "; " ) + ")";
   t += ".";
   if ( s === "found" )
      t += " Found again without a star: " + e.confirmedBy.source + ", K " + F( e.confirmedBy.K, 1 ) + " px, z " +
           F( e.confirmedBy.z, 2 ) + ", removed.";
   else if ( s === "user" )
      t += " Removed at your request.";
   return t;
}

/*
 * M11k (design 7.23, question 81): Add star's warning, when the flux check
 * of the star the user added would fail (fluxCheck.wouldFail); "" else.
 */
function MLRAddedStarWarning( star, fluxCheck )
{
   if ( fluxCheck === null || fluxCheck === undefined || fluxCheck.wouldFail !== true )
      return "";
   return "The star you added at (" + star.x.toFixed( 0 ) + ", " + star.y.toFixed( 0 ) + ") is too faint to cause the pattern " +
          "found about it (it would hold " + MLRNoSourceRatioText( fluxCheck.ratio ) + " times the star's light). Check the " +
          "preview before Apply.";
}

// ----------------------------------------------------------------------------
// M10e: marking the pattern by hand (design 7.21, D54 to D57)
// ----------------------------------------------------------------------------

#define MLR_MARK_STAR_MATCH_BLOCKS   2       // markStarMatch: two fit blocks (the nudge rule of design 6.4)

/*
 * A deep copy of plain data (objects, arrays, typed arrays) that keeps the
 * sharing between its parts: an object reached twice is copied once.
 */
function MLRPipelineDeepCopy( value, seen )
{
   if ( value === null || typeof value !== "object" )
      return value;
   if ( seen.has( value ) )
      return seen.get( value );
   if ( ArrayBuffer.isView( value ) )
   {
      const c = value.slice();
      seen.set( value, c );
      return c;
   }
   if ( Array.isArray( value ) )
   {
      const c = [];
      seen.set( value, c );
      for ( const v of value )
         c.push( MLRPipelineDeepCopy( v, seen ) );
      return c;
   }
   const c = {};
   seen.set( value, c );
   for ( const k of Object.keys( value ) )
      c[k] = MLRPipelineDeepCopy( value[k], seen );
   return c;
}

/*
 * Keeps, once per detection, a copy of the detection's sources and lattices
 * (D56), from which MLRPipelineApplyMarked() starts every time, so that the
 * result is a function of the detection and of the adjust alone.
 */
function MLRPipelineKeepBase( result )
{
   if ( result === null || result === undefined || result.located === null || result.located === undefined )
      return null;
   if ( result.markedBase === undefined || result.markedBase === null )
   {
      const seen = new Map();
      result.markedBase = {
         sources: MLRPipelineDeepCopy( result.sources, seen ),
         lattices: MLRPipelineDeepCopy( result.lattices, seen ),
         allLattices: MLRPipelineDeepCopy( result.allLattices, seen ),
         skyModels: result.located.skyModels,
         id: (MLRPipelineKeepBase.count = (MLRPipelineKeepBase.count || 0) + 1)
      };
      result.markedCache = {};
   }
   return result.markedBase;
}

#define MLR_ADD_STAR_SNR          10      // M11a: a clicked star's peak, in sigma of the sky about it

/*
 * M11a (D73): whether the star MLRMeasureStar() returned stands out of the
 * sky about it (on empty sky it returns the brightest noise pixel): the peak
 * of the channel sum within its core radius against the median and MAD of
 * a ring at 3 to 4 core radii.
 */
function MLRPipelineStarStandsOut( channels, width, height, m )
{
   const r = Math.max( 2, m.rCore );
   const r1 = 3*r;
   const r2 = 4*r + 4;
   const x0 = Math.round( m.x );
   const y0 = Math.round( m.y );
   const reach = Math.ceil( r2 );
   let peak = -Infinity;
   const ring = [];
   for ( let y = Math.max( 0, y0 - reach ); y <= Math.min( height - 1, y0 + reach ); ++y )
      for ( let x = Math.max( 0, x0 - reach ); x <= Math.min( width - 1, x0 + reach ); ++x )
      {
         const d = Math.hypot( x - m.x, y - m.y );
         if ( d > r && (d < r1 || d > r2) )
            continue;
         let v = 0;
         for ( let c = 0; c < channels.length; ++c )
            v += channels[c][y*width + x];
         if ( d <= r )
            peak = Math.max( peak, v );
         else
            ring.push( v );
      }
   if ( ring.length < 8 || !(peak > -Infinity) )
      return false;
   const median = MLRMedian( ring );
   const mad = MLRMedian( ring.map( v => Math.abs( v - median ) ) );
   return peak - median > MLR_ADD_STAR_SNR*1.4826*mad;
}

/*
 * M11a (design 7.23, D73): the detection's star fit about one star the user
 * added, near (x, y): the star measured, its ghost edges, the seeds, the
 * lattice fit with its scan and the usual acceptance (the flux check is
 * reported and does not veto; no finer second pass). work: the fit maps
 * (the automatic lattices and the earlier added ones out). Returns
 * { status: "accepted" | "candidate" | "ghost" | "refused", message, z,
 *   source, lattices, warning (M11k: accepted, the flux check would fail:
 *   MLRAddedStarWarning(); else absent or "") }.
 */
/*
 * M11r (design 7.35, D230): the star a click of the manual lattice names:
 * a source of the result within MLR_FORCED_MATCH_PX ("source"), else the
 * star MLRPipelineAddStar() would measure there ("measured"), else the
 * click itself ("placed": nothing measured, a patch left by star removal,
 * or nothing that stands out). Returns { x, y, rCore, by, id (a source's,
 * else null) }.
 */
function MLRPipelineMeasureStar( channels, width, height, result, xy, options )
{
   const placed = { x: xy[0], y: xy[1], rCore: 0, by: "placed", id: null };
   if ( result === null || result === undefined || result.located === null || result.located === undefined )
      return placed;
   const near = result.sources.find( s => Math.hypot( s.x - xy[0], s.y - xy[1] ) <= MLR_FORCED_MATCH_PX && s.estimated !== true );
   if ( near !== undefined )
      return { x: near.x, y: near.y, rCore: near.rCore || 0, by: "source", id: near.id };
   const located = result.located;
   const f = located.maps.factor;
   let m = null;
   try
   {
      m = MLRMeasureStar( channels, width, height, Math.round( xy[0] ), Math.round( xy[1] ),
                          { levels: located.detection.levels, searchRadius: 2*f + 4, plateau: true,
                            flatTop: MLROption( options, "flatTopStar", true ) !== false } );
   }
   catch ( x )
   {
      if ( MLRIsCancel( x ) )
         throw x;
      m = null;
   }
   if ( m === null || m === undefined || !(m.x === m.x) || Math.hypot( m.x - xy[0], m.y - xy[1] ) > 2*f + 4 )
      return placed;
   const plateau = (m.plateau !== undefined && m.plateau !== null && m.plateau !== false) ||
                   (m.flatTop !== undefined && m.flatTop !== null);
   if ( !m.isSaturated && !plateau && (MLRCoreLooksReplaced( channels, width, height, m ) ||
                                       !MLRPipelineStarStandsOut( channels, width, height, m )) )
      return placed;
   return { x: m.x, y: m.y, rCore: m.rCore || 0, by: "measured", id: null };
}

function MLRPipelineAddStar( channels, width, height, result, xy, work, options )
{
   const located = result.located;
   const context = located.context;
   const maps = located.maps;
   const f = maps.factor;
   const out = { status: "refused", message: "", z: NaN, source: null, lattices: [] };
   const near = result.sources.find( s => Math.hypot( s.x - xy[0], s.y - xy[1] ) <= MLR_FORCED_MATCH_PX );
   if ( near !== undefined )
   {
      out.message = "That star is " + near.id + " already.";
      return out;
   }
   let m = null;
   try
   {
      // M11g (D139): a star clipped under the saturation level is measured
      // from its flat top
      m = MLRMeasureStar( channels, width, height, Math.round( xy[0] ), Math.round( xy[1] ),
                          { levels: located.detection.levels, searchRadius: 2*f + 4, plateau: true,
                            flatTop: MLROption( options, "flatTopStar", true ) !== false } );
   }
   catch ( x )
   {
      if ( MLRIsCancel( x ) )
         throw x;
      m = null;
   }
   if ( m === null || m === undefined || !(m.x === m.x) || Math.hypot( m.x - xy[0], m.y - xy[1] ) > 2*f + 4 )
   {
      out.message = "No star was found there. Click nearer the star, or use Manual lattice for a pattern without a star.";
      return out;
   }
   const plateau = (m.plateau !== undefined && m.plateau !== null && m.plateau !== false) ||
                   (m.flatTop !== undefined && m.flatTop !== null);
   if ( !m.isSaturated && !plateau && MLRCoreLooksReplaced( channels, width, height, m ) )
   {
      out.message = "That is a patch left by star removal, not a star. Use Manual lattice.";
      return out;
   }
   if ( !m.isSaturated && !plateau && !MLRPipelineStarStandsOut( channels, width, height, m ) )
   {
      out.message = "No star was found there. Click nearer the star, or use Manual lattice for a pattern without a star.";
      return out;
   }
   const again = result.sources.find( s => Math.hypot( s.x - m.x, s.y - m.y ) <= MLR_FORCED_MATCH_PX );
   if ( again !== undefined )
   {
      out.message = "That star is " + again.id + " already.";
      return out;
   }
   // the ghost edges about it, the seeds, the zero-order centre (the star
   // fits' rules, design 7.7 step 1 a)
   const ls = context.lengthScale;
   const ghost = MLRMeasureSourceGhost( channels, width, height, { x: m.x, y: m.y, rCore: m.rCore },
                                        MLRLocateGhostOptions( context, located.detection, options ) );
   const seeds = MLROption( options, "latticeSeeds", [] ).slice();
   const ghostEdges = [];
   let zeroOrder = null;
   for ( const e of ghost.edges )
   {
      if ( !e.isGhost )
         continue;
      let w = 0;
      for ( const v of e.edgeWidth )
         if ( v > w )
            w = v;
      ghostEdges.push( { cx: e.cx, cy: e.cy, R0: e.R0, edgeWidth: w } );
      if ( context.focalRatio > 0 )
         seeds.push( { K: 2*context.focalRatio*e.R0, centre: { x: e.cx, y: e.cy }, source: "ghostEdge " + e.R0.toFixed( 1 ) } );
      const off = Math.hypot( e.dx, e.dy );
      if ( off >= Math.max( MLR_LOCATE_ZERO_ORDER_OFFSET*e.R0, MLR_LOCATE_ZERO_MIN_OFFSET/ls ) &&
           (zeroOrder === null || e.z > zeroOrder.z) )
         zeroOrder = e;
   }
   const centre = (zeroOrder !== null) ? { x: zeroOrder.cx, y: zeroOrder.cy } : { x: m.x, y: m.y };
   // the other bright stars' halos out when the detection took them out
   // (as MLRRefitWorkMaps() does)
   let fitMaps = work;
   const haloStars = located.haloStars || [];
   if ( haloStars.length >= 2 )
   {
      const haloModels = MLRLocateHaloModels( maps, haloStars, MLRLocateSkyModels( maps ) );
      let own = -1;
      for ( let k = 0; k < haloStars.length; ++k )
         if ( Math.hypot( haloStars[k].x - m.x, haloStars[k].y - m.y ) <= 2*f + 6 )
            own = k;
      fitMaps = MLRLocateWithoutHalos( work, haloModels, own ) || work;
   }
   const fit = MLRFitLattice( fitMaps, MLRLocateFitOptions( context, {
      star: { x: m.x, y: m.y, rCore: m.rCore }, centre, seeds, ghostEdges, monoFollowsLattice: true } ) );
   out.lattices = fit.lattices;
   const best = fit.lattices.reduce( ( p, q ) => (p === null || q.z > p.z) ? q : p, null );
   out.z = (best !== null) ? best.z : NaN;
   const accepted = fit.lattices.filter( L => L.accepted );
   let n = result.sources.length + 1;
   while ( result.sources.some( s => s.id === "S" + n ) )
      ++n;
   const id = "S" + n;
   const sigma = plateau ? MLR_SE_PLATEAU_SIGMA : MLR_SE_STAR_SIGMA;
   const saturated = m.isSaturated === true || plateau;
   if ( accepted.length > 0 )
   {
      for ( const L of accepted )
         L.sourceId = id;
      // the flux check of D14, reported (the user chose the star)
      const L0 = accepted[0];
      let reflected = 0;
      for ( const pc of L0.perChannel )
         if ( pc.channel === fit.referenceChannel || L0.perChannel.length === 1 )
         {
            const model = MLRLatticeModelMap( L0, pc.amplitudes, maps );
            for ( let q = 0; q < model.length; ++q )
               reflected += model[q];
         }
      reflected *= f*f;
      const c = (located.detection.candidates || []).find( q => Math.hypot( q.x - m.x, q.y - m.y ) <= 2*f + 6 );
      let fluxCheck = null;
      if ( c !== undefined )
      {
         const starFlux = (c.fluxPerChannel !== null && c.fluxPerChannel !== undefined) ?
                          c.fluxPerChannel[Math.min( fit.referenceChannel, c.fluxPerChannel.length - 1 )] : c.flux;
         const complete = !plateau && MLRFlatTopCount( channels, width, height, m.x, m.y, Math.max( 3, m.rCore ), 0 ) < MLR_LOCATE_FLAT_TOP;
         const ratio = (starFlux > 0) ? reflected/starFlux : Infinity;
         fluxCheck = { reflected, star: starFlux, ratio, complete, passed: true,
                       wouldFail: complete && reflected > MLR_LOCATE_FLUX_LIMIT*2*starFlux };
      }
      out.source = MLRLocateNewSource( id, "star", m.x, m.y, sigma, accepted, context, {
         added: true, starPresent: true, coreReplaced: false, rCore: m.rCore, saturated, ghost,
         centreSeed: (zeroOrder !== null) ? "zeroOrder" : "star",
         seedRanking: (fit.seedRankings.length > 0) ? fit.seedRankings[0] : [],
         referenceChannel: fit.referenceChannel, alpha: fit.alpha, fluxCheck,
         note: "a star you added" } );
      out.status = "accepted";
      // M11k (question 81): the check is reported and does not refuse; a
      // warning when it would fail
      out.warning = MLRAddedStarWarning( m, fluxCheck );
      return out;
   }
   // not accepted: its lattices stay candidates for [Enable] (their
   // star within 8 px); ghost edges alone make a ghost-only source
   if ( ghost.edges.some( e => e.isGhost ) )
   {
      out.source = {
         id, method: "star", x: m.x, y: m.y, sigma, inFrame: true,
         sensor: (context.sensorOrigin !== null) ? { x: m.x + context.sensorOrigin.x, y: m.y + context.sensorOrigin.y } : null,
         saturated, rCore: m.rCore, coreReplaced: false, patternCentre: { x: m.x, y: m.y, sigma },
         offset: { x: 0, y: 0 }, ambiguousCentre: false, lattices: [], ghost, added: true,
         note: "a star you added: centre ghost only (no lattice accepted)", centreSeed: "star", referenceChannel: -1 };
      out.status = "ghost";
   }
   else
      out.status = "candidate";
   out.message = "No pattern was accepted about the star you added at (" + m.x.toFixed( 0 ) + ", " + m.y.toFixed( 0 ) + "): z " +
                 ((best !== null) ? best.z.toFixed( 1 ) + ". To remove it all the same, enable it in the list of sources; " : "-. ") +
                 "Manual lattice lets you show where the pattern is.";
   return out;
}

/*
 * M11h (design 7.29): the marked fits' second attempts with the sky under
 * each reflection (markSecondNever) and the ghost measurements made for a
 * marked entry's star.
 */
var s_MLRMarkedCounters = { second: 0, ghostMeasured: 0 };

function MLRMarkedCounters()
{
   return s_MLRMarkedCounters;
}

/*
 * M11h (design 7.29, D143): the zero-order edge of the star of a marked
 * entry, { cx, cy, R0 }, or null: from the source's ghost measurement, else
 * a candidate's of the detection within MLR_FORCED_MATCH_PX, else
 * MLRMeasureSourceGhost() about the star, once per star (result.markedCache).
 */
function MLRPipelineMarkedGhost( channels, width, height, result, src, star, measured, options )
{
   const edges = MLRPipelineMarkedGhostEdges( channels, width, height, result, src, star, measured, options );
   const e = MLRLocateZeroOrder( edges, result.located.context.lengthScale );
   return (e !== null) ? { cx: e.cx, cy: e.cy, R0: e.R0 } : null;
}

/*
 * M11r (design 7.35, D234, D235): the rings of an entry of rules 3 from its
 * drawn sizes, worked out again on this run's context (a replay on another
 * image follows its own filter) about the reference point of D143 (at
 * factor 1, then at the rings' K), except where ringBy is "user": written
 * into marks[i].ring. With no focal ratio in the run, ctx.focalRatio is set
 * to K/(2 mean drawn R), K the geometry's, and ctx.referenceFocalRatio to
 * the run's (0), so that the ghost's scaling does not use it (D243).
 * Returns { rings (MLRManualRings()), focalFrom ("image" | "drawn size" |
 * "guess"), focalRatio, sSize (the rings' s on broadband, else NaN),
 * meanR }.
 */
function MLRPipelineManualRings( entry, marks, ctx, context )
{
   const sRange = MLRMarksSRange( ctx.sRange );
   const sSeed = MLRMarksSeedS( ctx.pitchUm, sRange );
   const refl = marks.map( ( m, i ) => ( { x: m.x, y: m.y, R: entry.sizes[i][0], ring: (entry.ringBy[i] === "user") ? m.ring : 0 } ) );
   const Rings = centre => MLRManualRings( refl, { centre, s: ctx.s, sRange, sSeed, pitchUm: ctx.pitchUm,
                                                  focalRatio: (context.focalRatio > 0) ? context.focalRatio : 0 } );
   let ref = (ctx.rules === 2) ? MLRMarksReference( ctx, NaN ) : ctx.star;
   let rings = (ref !== null && ref !== undefined) ? Rings( ref ) : null;
   if ( rings !== null && rings.K > 0 && ref.from !== undefined && (ref.from === "ghost" || ref.from === "saved") )
   {
      const ref2 = MLRMarksReference( ctx, rings.K );
      if ( ref2.x !== ref.x || ref2.y !== ref.y )
      {
         ref = ref2;
         rings = Rings( ref );
      }
   }
   if ( rings !== null )
      marks.forEach( ( m, i ) =>
      {
         if ( entry.ringBy[i] !== "user" )
            m.ring = rings.rings[i];
      } );
   let sum = 0;
   for ( const q of entry.sizes )
      sum += q[0];
   const meanR = sum/entry.sizes.length;
   const out = { rings, focalFrom: (context.focalRatio > 0) ? "image" : "guess", focalRatio: context.focalRatio,
                 sSize: (rings !== null && !(ctx.s > 0) && rings.s > 0) ? rings.s : NaN, meanR };
   if ( !(context.focalRatio > 0) )
   {
      const g0 = MLRMarksGeometry( marks, ctx );
      if ( g0.K > 0 && meanR > 0 )
      {
         ctx.referenceFocalRatio = (ctx.focalRatio > 0) ? ctx.focalRatio : 0;
         ctx.focalRatio = g0.K/(2*meanR);
         out.focalFrom = "drawn size";
         out.focalRatio = ctx.focalRatio;
      }
   }
   return out;
}

/*
 * M11h, M11r (design 7.35, D242): the star's ghost edges as
 * MLRPipelineMarkedGhost() gets them (the source's, a candidate's, else
 * measured once per star).
 */
function MLRPipelineMarkedGhostEdges( channels, width, height, result, src, star, measured, options )
{
   const located = result.located;
   let edges = null;
   if ( src !== null && src.ghost !== null && src.ghost !== undefined && Array.isArray( src.ghost.edges ) )
      edges = src.ghost.edges;
   if ( edges === null )
   {
      const c = (located.candidates || []).find( q => Array.isArray( q.ghostEdges ) &&
                                                      Math.hypot( q.x - star.x, q.y - star.y ) <= MLR_FORCED_MATCH_PX );
      if ( c !== undefined )
         edges = c.ghostEdges;
   }
   if ( edges === null )
   {
      const key = JSON.stringify( { ghost: [ star.x, star.y ] } );
      edges = (result.markedCache !== undefined) ? result.markedCache[key] : undefined;
      if ( edges === undefined )
      {
         ++s_MLRMarkedCounters.ghostMeasured;
         const rCore = (measured !== null) ? (measured.rCore || 0) : ((src !== null) ? (src.rCore || 0) : 0);
         const ghost = MLRMeasureSourceGhost( channels, width, height, { x: star.x, y: star.y, rCore },
                                              MLRLocateGhostOptions( located.context, located.detection, options ) );
         edges = MLRLocateGhostEdgeList( ghost );
         if ( result.markedCache !== undefined )
            result.markedCache[key] = edges;
      }
   }
   return edges;
}

/*
 * The detection's result with the forced candidates (D43) and every marked
 * pattern of adjust.marked (design 7.21, D56): from the kept copy of the
 * detection, then per entry the fit from its marks (or the cache), the
 * guard (D55), the source (replaced or new), its ghost fit and source
 * estimate; then the sky models of the removal floor, the interior stage
 * and the ghosts' radial profiles for every source.
 *
 * options: the pipeline's options (plan.pipeline); replay (false): an
 * icon's run, where an entry is used only when this image confirms it
 * (D57); M11h (design 7.29): markedDiscSky (true): an entry of rules 2
 * whose fit the guard discards is fitted again with the sky under each
 * reflection (D147); markGhostBand (MLR_MARK_GHOST_BAND): the band about 1
 * in which the centre ghost's factor is 1 (D143); M11j (design 7.30, D154):
 * markedVaneFew (true): the fits of an entry of rules 2 take the vane rule
 * for few reflections (fit option vaneFew); D478 (design 7.118): markedEvidence
 * (true): a fit of an entry of rules 2 that is far from its marks (as the guard
 * has it: over 0.15 disc radii, or K by over 5 %) stands only when its
 * reflections, measured one by one, add up to MLR_FIT_ACCEPT_EVIDENCE. Returns
 * { adjust (the
 * fingerprints written), dropped: [ text ], entries: [ { index, sourceId,
 * status, kept, weak, check } ] }.
 */
function MLRPipelineApplyMarked( channels, width, height, result, adjust, options )
{
   const base = MLRPipelineKeepBase( result );
   const a = MLRNewAdjust( adjust || {} );
   const out = { adjust: a, dropped: [], entries: [] };
   if ( base === null )
      return out;
   const located = result.located;
   // from the detection, every time
   const seen = new Map();
   result.sources = MLRPipelineDeepCopy( base.sources, seen );
   result.lattices = MLRPipelineDeepCopy( base.lattices, seen );
   result.allLattices = MLRPipelineDeepCopy( base.allLattices, seen );
   located.sources = result.sources;
   located.lattices = result.allLattices;
   located.skyModels = base.skyModels;
   // M11a (D71): a rebuilt result holds no refitted amplitudes
   result.refitKey = undefined;
   // M11a (D73): the stars the user added first, each with the detection's
   // star fit (or the cache), on the maps with the automatic lattices and the
   // earlier added ones out
   out.added = [];
   MLRPipelineBaseNames( result );
   const addedLattices = [];
   const flags0 = (result.imageFlags !== undefined) ? result.imageFlags : null;
   a.added.forEach( ( xy, index ) =>
   {
      MLRHeartbeat( "added" );
      const key = JSON.stringify( { added: a.added.slice( 0, index + 1 ), focal: located.context.focalRatio,
                                    obstruction: located.context.obstruction } );
      let r = (result.markedCache !== undefined) ? result.markedCache[key] : undefined;
      if ( r === undefined )
      {
         const work = MLRLocateCopyMaps( located.work );
         MLRLocateAddLattices( work, addedLattices, -1 );
         r = MLRPipelineAddStar( channels, width, height, result, xy, work, options );
         if ( result.markedCache !== undefined )
            result.markedCache[key] = MLRPipelineDeepCopy( r, new Map() );
      }
      else
         r = MLRPipelineDeepCopy( r, new Map() );
      const info = { index, status: r.status, message: r.message, z: r.z, sourceId: null,
                     warning: (r.warning !== undefined) ? r.warning : "" };
      out.added.push( info );
      if ( r.status === "refused" )
      {
         out.dropped.push( "the added star at (" + xy[0].toFixed( 0 ) + ", " + xy[1].toFixed( 0 ) + ") was not used: " + r.message );
         return;
      }
      for ( const L of r.lattices )
         if ( !L.accepted )
            result.allLattices.push( L );
      if ( r.source === null )
         return;
      const src = r.source;
      src.addedEntry = index;
      // D357: the name its row has in the list of sources
      src.id = MLRPipelineAddedId( result, a, src.x, src.y );
      for ( const L of src.lattices )
         L.sourceId = src.id;
      for ( const L of src.lattices )
         result.allLattices.push( L );
      // its ghost fit and source estimate, alone, on maps with it taken out
      const workAdded = MLRLocateCopyMaps( located.work );
      MLRLocateAddLattices( workAdded, addedLattices.concat( src.lattices ), -1 );
      const ghostOnly = r.status === "ghost";
      const mini = Object.assign( {}, located, { sources: ghostOnly ? [] : [ src ], ghostSources: ghostOnly ? [ src ] : [],
                                                 work: workAdded, skyModels: MLRLocateSkyModels( workAdded ) } );
      if ( MLROption( options, "fitGhost", true ) )
      {
         const id = src.id;
         // M11m (D185): the box of an added source forces its zero order
         const ghostForced = Object.assign( {}, MLROption( options, "ghostForced", {} ) );
         if ( MLRAdjustCentre( a, id ) === 1 )
            ghostForced[id] = MLRPipelineCentreForced( options, a, id, false );
         MLRPipelineFitGhosts( channels, width, height, mini, Object.assign( {}, options || {}, { imageFlags: flags0, ghostForced } ) );
         // a ghost-only source is named by the mini fit: its own id back
         src.id = id;
         for ( const g of (src.ghosts || []) )
            g.sourceId = id;
         if ( !ghostOnly )
            MLRPipelineCorroborateLattices( [ src ] );
      }
      // a ghost-only source stays only when its ghost was accepted
      if ( ghostOnly && !mini.sources.includes( src ) )
         return;
      mini.sources = [ src ];
      MLRPipelineEstimateSources( channels, width, height, mini, flags0, options );
      // (after the estimate: its loop back may have refitted the lattice)
      result.sources.push( src );
      for ( const L of src.lattices )
      {
         result.lattices.push( L );
         addedLattices.push( L );
      }
      info.sourceId = src.id;
   } );
   MLRPipelineApplyForced( result, a, width, height );
   // M11a (D89): the automatically found sources the user deleted: out of the
   // result, kept in result.deletedSources (the dialog lists them to restore
   // them), their lattices back in the maps and offered to nothing
   out.deleted = [];
   result.deletedSources = [];
   const restored = [];
   const deleteReach = (MLROption( options, "replay", false ) === true) ? MLR_MARK_STAR_MATCH_BLOCKS*located.maps.factor :
                       MLR_FORCED_MATCH_PX;
   a.deleted.forEach( ( xy, index ) =>
   {
      let s = null;
      let best = Infinity;
      for ( const q of result.sources )
      {
         const d = Math.hypot( q.x - xy[0], q.y - xy[1] );
         if ( q.added !== true && q.marked !== true && q.forcedByUser !== true && d <= deleteReach && d < best )
         {
            s = q;
            best = d;
         }
      }
      if ( s === null )
      {
         out.deleted.push( { index, sourceId: null } );
         out.dropped.push( "the deleted source at (" + xy[0].toFixed( 0 ) + ", " + xy[1].toFixed( 0 ) + ") is not in this " +
                           "result: nothing was deleted there" );
         return;
      }
      result.sources = result.sources.filter( q => q !== s );
      result.lattices = result.lattices.filter( L => !s.lattices.includes( L ) );
      for ( const L of s.lattices )
      {
         L.deletedByUser = true;
         restored.push( L );
      }
      s.deletedEntry = index;
      result.deletedSources.push( s );
      out.deleted.push( { index, sourceId: s.id } );
   } );
   located.sources = result.sources;
   // M11m (design 7.31, D183, D185): the ghost fit of each forced candidate
   // and of each found source whose box is ticked (or the cache)
   out.centre = MLRPipelineApplyCentre( channels, width, height, result, a, options );
   if ( a.marked.length === 0 && addedLattices.length === 0 && !out.added.some( e => e.sourceId !== null ) &&
        restored.length === 0 )
   {
      result.report = result.sources.map( MLRSourceReport );
      return out;
   }
   const context = located.context;
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   const replay = MLROption( options, "replay", false ) === true;
   const f = located.maps.factor;
   let adjustOut = a;
   const replaced = [];
   const marked = [];
   a.marked.forEach( ( entry, index ) =>
   {
      MLRHeartbeat( "marked" );
      const info = { index, sourceId: null, status: "", kept: "", weak: false, check: false };
      out.entries.push( info );
      // the star: a source of the result, else a measured star near the
      // saved position (a replay: within two fit blocks)
      let starXY = (entry.star !== null) ? { x: entry.star[0], y: entry.star[1] } : null;
      let shift = [ 0, 0 ];
      let src = null;
      let measured = null;
      if ( starXY !== null )
      {
         const reach = replay ? MLR_MARK_STAR_MATCH_BLOCKS*f : MLR_FORCED_MATCH_PX;
         src = result.sources.find( s => Math.hypot( s.x - starXY.x, s.y - starXY.y ) <= reach && s.estimated !== true ) || null;
         // M11r (D230): a star placed where none could be measured is used
         // as placed (rCore 0)
         if ( src === null && !(entry.starBy === "placed" && entry.rules === 3) )
         {
            let m = null;
            try
            {
               m = MLRMeasureStar( channels, width, height, Math.round( starXY.x ), Math.round( starXY.y ),
                                   { levels: located.detection.levels, searchRadius: 2*f + 4, plateau: true } );
            }
            catch ( x )
            {
               if ( MLRIsCancel( x ) )
                  throw x;
               m = null;
            }
            if ( m !== null && m !== undefined && m.x === m.x && Math.hypot( m.x - starXY.x, m.y - starXY.y ) <= Math.max( reach, 2*f ) )
               measured = m;
            else if ( replay )
            {
               out.dropped.push( "the hand-marked pattern near (" + entry.marks[0][0].toFixed( 0 ) + ", " +
                                 entry.marks[0][1].toFixed( 0 ) + ") was not used: its star is not in this image" );
               info.status = "dropped";
               return;
            }
         }
         const at = (src !== null) ? { x: src.x, y: src.y } : ((measured !== null) ? { x: measured.x, y: measured.y } : starXY);
         shift = [ at.x - starXY.x, at.y - starXY.y ];
         starXY = at;
      }
      // M11r (design 7.35, D229, D240): an entry of rules 3 is fitted as one
      // of rules 2 with its drawn sizes (manualSizes) and its drawn ghost
      // (manualGhost); with manualSizes false its marks alone, the rings set
      // by hand kept
      const rules0 = MLRMarkedRules( entry );
      const manual = (rules0 === 3) ? { sizes: MLROption( options, "manualSizes", true ) === true,
                                        ghost: MLROption( options, "manualGhost", true ) === true && Array.isArray( entry.ghost ) } :
                                      null;
      // the geometry of the marks (moved with the star on a replay)
      const marks = entry.marks.map( ( m, i ) => ( { x: m[0] + shift[0], y: m[1] + shift[1],
                                                     ring: (manual !== null && entry.ringBy[i] !== "user") ? 0 : m[2] } ) );
      const ctx = { star: starXY, s: (context.s > 0) ? context.s : 0, pitchUm: context.pitchUm,
                    sRange: (context.fitOptions !== null && context.fitOptions !== undefined) ? context.fitOptions.sRange || null : null,
                    focalRatio: context.focalRatio, obstruction: context.obstruction,
                    obstructionUnknown: context.obstructionUnknown, width, height, sensorCentre: context.sensorCentre,
                    tiltBound: context.tiltBound };
      // M11h (design 7.29, D143): rules 2, the reference point's inputs
      const rules = (rules0 === 3) ? 2 : rules0;
      let drawnGhost = null;
      if ( rules === 2 )
      {
         ctx.rules = 2;
         ctx.middle = (entry.middle !== undefined) ? { x: entry.middle[0] + shift[0], y: entry.middle[1] + shift[1] } : null;
         if ( manual !== null && manual.ghost )
         {
            // M11r (D242, D243): the drawn ghost, or the measured edge that
            // matches it, is the reference point's ghost
            const g = entry.ghost;
            const drawn = { x: g[0] + shift[0], y: g[1] + shift[1], R: g[2], hole: g[3] };
            const edges = (starXY !== null) ? MLRPipelineMarkedGhostEdges( channels, width, height, result, src, starXY, measured,
                                                                           options ) : [];
            const match = MLRManualGhostMatch( edges, drawn );
            drawnGhost = { cx: (match !== null) ? match.cx : drawn.x, cy: (match !== null) ? match.cy : drawn.y,
                           R0: (match !== null) ? match.R0 : drawn.R, hole: drawn.hole*((match !== null) ? match.R0/drawn.R : 1),
                           matched: match !== null, drawn };
            ctx.ghost = { cx: drawnGhost.cx, cy: drawnGhost.cy, R0: drawnGhost.R0 };
         }
         else
            ctx.ghost = (starXY !== null) ? MLRPipelineMarkedGhost( channels, width, height, result, src, starXY, measured, options ) :
                        null;
         ctx.patternOffset = (context.patternOffset !== undefined) ? context.patternOffset : null;
         ctx.patternOffsetAny = (context.patternOffsetAny !== undefined) ? context.patternOffsetAny : null;
         ctx.ghostBand = MLROption( options, "markGhostBand", MLR_MARK_GHOST_BAND );
      }
      // M11r (design 7.35, D234 to D236): the rings from the drawn sizes, the
      // focal ratio from them when the run has none, the optic and the hole
      const drawnFit = (manual !== null && manual.sizes) ? MLRPipelineManualRings( entry, marks, ctx, context ) : null;
      const geometry = MLRMarksGeometry( marks, ctx );
      if ( drawnFit !== null && drawnFit.sSize > 0 && geometry.broadband && context.focalRatio > 0 )
         geometry.starts = MLRManualStarts( geometry.starts, drawnFit.sSize );
      if ( !geometry.canFit )
      {
         out.dropped.push( "the hand-marked pattern near (" + marks[0].x.toFixed( 0 ) + ", " + marks[0].y.toFixed( 0 ) +
                           ") was not used: its marks do not give a pattern (" + geometry.status + ")" );
         info.status = "dropped";
         return;
      }
      // the maps: the automatic lattices out, the replaced source's back in
      const work = MLRLocateCopyMaps( located.work );
      MLRLocateAddLattices( work, addedLattices, -1 );
      MLRLocateAddLattices( work, restored, +1 );
      if ( src !== null )
         MLRLocateAddLattices( work, src.lattices, +1 );
      const key = JSON.stringify( Object.assign( { marks: entry.marks, star: entry.star, starBy: entry.starBy,
                                                   focal: context.focalRatio, obstruction: context.obstruction },
                                                 (a.added.length > 0) ? { added: a.added } : {},
                                                 (rules === 2) ? { rules: 2, middle: (entry.middle !== undefined) ? entry.middle : null,
                                                                   sky: MLROption( options, "markedDiscSky", true ) === true,
                                                                   band: ctx.ghostBand,
                                                                   few: MLROption( options, "markedVaneFew", true ) === true,
                                                                   evidence: MLROption( options, "markedEvidence", true ) === true } : {},
                                                 // M11r (design 7.35): the drawn sizes, rings, optic, vanes, ghost
                                                 (manual !== null) ? { manual: { sizes: entry.sizes, ringBy: entry.ringBy, optic: entry.optic,
                                                                                 vanes: entry.vanes,
                                                                                 ghost: Array.isArray( entry.ghost ) ? entry.ghost : null,
                                                                                 sizesOn: manual.sizes, ghostOn: manual.ghost } } : {} ) );
      let fitted = (result.markedCache !== undefined) ? result.markedCache[key] : undefined;
      if ( fitted === undefined )
      {
         const starObj = (starXY !== null) ? { x: starXY.x, y: starXY.y,
                                               rCore: (src !== null) ? (src.rCore || 0) : ((measured !== null) ? measured.rCore || 0 : 0) } :
                                             { x: geometry.centre.x, y: geometry.centre.y, rCore: 0 };
         // rules 2 (D143): a centre scaled with K is each start's own
         const scaled = rules === 2 && (geometry.centre.from === "ghost" || geometry.centre.from === "saved");
         const CentreOf = st => scaled ? MLRMarksReference( ctx, st.K ) : geometry.centre;
         const starts = geometry.starts.map( st => ( { K: st.K, s: st.s, patternCentre: { x: CentreOf( st ).x, y: CentreOf( st ).y },
                                                        discRadius: (ctx.focalRatio > 0) ? st.K/(2*ctx.focalRatio) : undefined,
                                                        seed: "user", z: 0,
                                                        fallback: geometry.broadband && Math.abs( st.s - geometry.s ) < 1e-9 } ) );
         const extra = { star: starObj, centre: { x: geometry.centre.x, y: geometry.centre.y },
                         initial: (starts.length === 1) ? starts[0] : starts, forced: true, ghostEdges: [],
                         monoFollowsLattice: true, maxLattices: 1, aliasTest: false };
         // M11j (design 7.30, D154): the rule for few reflections, in every
         // fit of an entry of rules 2 (the second attempt and the held solve
         // take extra too)
         if ( rules === 2 && MLROption( options, "markedVaneFew", true ) === true )
            extra.vaneFew = true;
         // D478 (design 7.118): the number that tells a fit that jumped
         const proof = rules === 2 && MLROption( options, "markedEvidence", true ) === true;
         if ( proof )
            extra.measureEvidence = true;
         // M11h (D147): a lattice of the replaced source fitted with the sky
         // under each reflection keeps it (Fit from here)
         const carried = src !== null && src.lattices.some( q => q.discSky === true );
         if ( carried )
            extra.discSky = true;
         if ( src !== null && src.referenceChannel !== undefined )
            extra.referenceChannel = src.referenceChannel;
         if ( starXY === null )
            Object.assign( extra, { source: { x: geometry.centre.x, y: geometry.centre.y }, fitSource: true,
                                    sourceBound: geometry.starReach } );
         // M11r (design 7.35, D235 to D237): a manual lattice's focal ratio
         // (the drawn size's when the run has none), its optic and hole
         // (refractor: no hole; reflector: the drawn hole, free over 0.30 to
         // 0.60), and its vanes (no search and no seeds when false)
         let manualHole = null;
         if ( drawnFit !== null )
         {
            if ( ctx.focalRatio > 0 && !(context.focalRatio > 0) )
               extra.focalRatio = ctx.focalRatio;
            if ( entry.optic === "refractor" )
               Object.assign( extra, { obstruction: 0, obstructionUnknown: false } );
            else
            {
               manualHole = MLRManualHole( entry.sizes, (context.obstructionUnknown === true) ? 0 : context.obstruction );
               Object.assign( extra, { obstruction: manualHole.obstruction, obstructionUnknown: false } );
               if ( manualHole.range !== null )
                  extra.epsilonRange = manualHole.range.slice();
            }
            if ( entry.vanes === false )
               Object.assign( extra, { findVanes: false, vanes: null } );
            else if ( entry.optic === "reflector" )
               extra.findVanes = true;
         }
         let fit = MLRFitLattice( work, MLRLocateFitOptions( context, extra ) );
         let L = fit.lattices[0];
         if ( L === undefined )
         {
            out.dropped.push( "the hand-marked pattern near (" + marks[0].x.toFixed( 0 ) + ", " + marks[0].y.toFixed( 0 ) +
                              ") could not be fitted" );
            info.status = "dropped";
            return;
         }
         // the guard (D55): a weak fit far from its marks keeps their geometry
         let ratio = L.score/Math.max( L.nullScore, 1e-30 );
         let moved = MLRMarksMoved( geometry, marks, L );
         let guard = MLRMarksGuard( moved, L.sumZ, ratio );
         let kept = guard.kept;
         // D478 (design 7.118): on a faint pattern over bright nebula a fit can
         // land on the nebula, far from its marks, and not be weak (over 1000 px
         // in 4 of 14 runs of one Ha master). Its reflections then do not show
         // one by one: it is discarded as a weak one is
         const unproven = proof && kept === "fit" && guard.far && L.evidence !== undefined && L.evidence !== null &&
                          L.evidence.value < MLR_FIT_ACCEPT_EVIDENCE;
         if ( unproven )
            kept = "marks";
         // M11h (design 7.29, D147): under rules 2 a fit the guard discards
         // is made again with the sky under each reflection; it stands by
         // the same guard, else the marks are kept, solved with that sky
         let second = null;
         let sky = carried;
         if ( kept === "marks" && rules === 2 && !carried && MLROption( options, "markedDiscSky", true ) === true )
         {
            ++s_MLRMarkedCounters.second;
            const first = { maxPx: moved.maxPx, maxRadii: moved.maxRadii, dK: moved.dK, weak: guard.weak, ratio };
            if ( unproven )
               first.evidence = L.evidence.value;
            const fit2 = MLRFitLattice( work, MLRLocateFitOptions( context, Object.assign( {}, extra, { discSky: true } ) ) );
            const L2 = fit2.lattices[0];
            second = { first, stood: false };
            sky = true;
            if ( L2 !== undefined )
            {
               const ratio2 = L2.score/Math.max( L2.nullScore, 1e-30 );
               const moved2 = MLRMarksMoved( geometry, marks, L2 );
               const guard2 = MLRMarksGuard( moved2, L2.sumZ, ratio2 );
               fit = fit2;
               L = L2;
               ratio = ratio2;
               moved = moved2;
               guard = guard2;
               kept = guard2.kept;
               second.stood = kept === "fit";
            }
         }
         if ( kept === "marks" )
         {
            const fit0 = MLRFitLattice( work, MLRLocateFitOptions( context, Object.assign( {}, extra, {
               initial: Array.isArray( extra.initial ) ? extra.initial[0] : extra.initial, maxEvaluations: 0 },
               sky ? { discSky: true } : {} ) ) );
            if ( fit0.lattices[0] !== undefined )
               L = fit0.lattices[0];
         }
         L.marked = true;
         L.markedReport = { marks: geometry.labels.map( l => [ l.m, l.n ] ), centreFrom: geometry.centre.from,
                            start: { K: geometry.K, s: geometry.s, sFrom: geometry.sFrom, starts: geometry.starts.length },
                            moved: { maxPx: moved.maxPx, maxRadii: moved.maxRadii, dK: moved.dK }, weak: guard.weak, kept,
                            check: guard.check, ratio, referenceChannel: fit.referenceChannel };
         // M11h: rules 2's own fields (an entry of rules 1 reports as before)
         if ( rules === 2 )
         {
            const ref = geometry.reference;
            L.markedReport.rules = 2;
            L.markedReport.start.centre = [ geometry.centre.x, geometry.centre.y ];
            L.markedReport.centreFactor = (ref !== null && ref !== undefined && geometry.centre.from === ref.from) ? ref.factor : 1;
            L.markedReport.oneRing = geometry.oneRing === true;
            L.markedReport.second = second;
            L.markedReport.discSky = L.discSky === true;
         }
         // M11r (design 7.35, D239): what a manual lattice was fitted from
         if ( manual !== null )
         {
            const rg = (drawnFit !== null) ? drawnFit.rings : null;
            L.markedReport.manual = {
               sizes: manual.sizes, rings: marks.map( m => m.ring ), ringBy: entry.ringBy.slice(),
               unsure: (rg !== null) ? rg.unsure : null, sizeRatio: (rg !== null && rg.sizeRatio === rg.sizeRatio) ? rg.sizeRatio : null,
               focalFrom: (drawnFit !== null) ? drawnFit.focalFrom : ((context.focalRatio > 0) ? "image" : "guess"),
               focalRatio: (drawnFit !== null && drawnFit.focalRatio > 0) ? drawnFit.focalRatio : null,
               optic: entry.optic, vanes: entry.vanes,
               hole: (manualHole !== null) ? { obstruction: manualHole.obstruction, free: manualHole.range !== null } : null,
               ghost: (drawnGhost !== null) ? { matched: drawnGhost.matched, R0: drawnGhost.R0, cx: drawnGhost.cx, cy: drawnGhost.cy } :
                      null
            };
            if ( drawnGhost !== null && geometry.centre.from === "ghost" )
               L.markedReport.centreFrom = "drawn ghost";
         }
         fitted = { lattice: L, referenceChannel: fit.referenceChannel, alpha: fit.alpha };
         if ( result.markedCache !== undefined )
            result.markedCache[key] = { lattice: MLRPipelineDeepCopy( L, new Map() ), referenceChannel: fit.referenceChannel,
                                        alpha: fit.alpha };
      }
      else
         fitted = { lattice: MLRPipelineDeepCopy( fitted.lattice, new Map() ), referenceChannel: fitted.referenceChannel,
                    alpha: fitted.alpha };
      const L = fitted.lattice;
      const R = L.markedReport;
      // a replay on another image: used only when this image confirms it
      if ( replay && entry.fit !== null )
      {
         const same = Math.abs( L.K/entry.fit.K - 1 ) <= MLR_MARK_SAME_K &&
                      Math.hypot( L.patternCentre.x - entry.fit.c[0] - shift[0], L.patternCentre.y - entry.fit.c[1] - shift[1] ) <=
                      MLR_MARK_SAME_CENTRE;
         const confirmed = !R.weak && Math.abs( L.K/entry.fit.K - 1 ) <= MLR_MARK_KEEP_K &&
                           Math.hypot( L.patternCentre.x - entry.fit.c[0] - shift[0], L.patternCentre.y - entry.fit.c[1] - shift[1] ) <=
                           MLR_MARK_KEEP_CENTRE*entry.fit.R;
         if ( !same && (!confirmed || entry.fit.kept === "marks") )
         {
            out.dropped.push( "the hand-marked pattern near (" + marks[0].x.toFixed( 0 ) + ", " + marks[0].y.toFixed( 0 ) +
                              ") was not used: this image does not confirm it" );
            info.status = "dropped";
            return;
         }
      }
      // into the result (D56): the source's lattices replaced, or a new source
      L.markedEntry = index;
      if ( src !== null )
      {
         for ( const old of src.lattices )
            replaced.push( old );
         result.lattices = result.lattices.filter( q => !src.lattices.includes( q ) );
         L.id = (src.lattices.length > 0) ? src.lattices[0].id : "L1";
         L.sourceId = src.id;
         src.lattices = [ L ];
         src.patternCentre = { x: L.patternCentre.x, y: L.patternCentre.y, sigma: f/4 };
         src.offset = { x: L.patternCentre.x - src.x, y: L.patternCentre.y - src.y };
         if ( fitted.referenceChannel !== undefined )
            src.referenceChannel = fitted.referenceChannel;
      }
      else
      {
         let n = result.sources.length + 1;
         while ( result.sources.some( s => s.id === "S" + n ) || result.deletedSources.some( s => s.id === "S" + n ) )
            ++n;
         const id = "S" + n;
         const x = (starXY !== null) ? starXY.x : L.star.x;
         const y = (starXY !== null) ? starXY.y : L.star.y;
         L.id = "L1";
         L.sourceId = id;
         src = MLRLocateNewSource( id, (starXY !== null) ? "star" : "lattice", x, y, (starXY !== null) ? 0.3 : 0, [ L ], context, {
            referenceChannel: fitted.referenceChannel, alpha: fitted.alpha,
            starPresent: starXY !== null, rCore: (measured !== null) ? measured.rCore || 0 : 0,
            note: (starXY !== null) ? "a pattern marked by hand" : "a pattern marked by hand, no star at this position" } );
         result.sources.push( src );
      }
      src.marked = true;
      src.markedEntry = index;
      result.lattices.push( L );
      result.allLattices.push( L );
      marked.push( L );
      info.sourceId = src.id;
      info.status = "fitted";
      info.kept = R.kept;
      info.weak = R.weak;
      info.check = R.check;
      // the ghost fit and the source estimate of this source alone
      const workMarked = MLRLocateCopyMaps( work );
      MLRLocateAddLattices( workMarked, [ L ], -1 );
      const mini = Object.assign( {}, located, { sources: [ src ], ghostSources: [], work: workMarked,
                                                 skyModels: MLRLocateSkyModels( workMarked ) } );
      if ( MLROption( options, "fitGhost", true ) )
      {
         // M11m (design 7.31, D182): the pattern's own zero order forced
         // with it (centreForced, true; or its box ticked)
         const ghostForced = Object.assign( {}, MLROption( options, "ghostForced", {} ) );
         ghostForced[src.id] = MLRPipelineCentreForced( options, a, src.id, true );
         // M11r (design 7.35, D244): the drawn ghost's radius among the
         // forced ones; the ghost fit takes the drawn ghost (or its match)
         // as a component, or draws it as drawn when none is kept
         // (a ghost drawn within the match's 20 % of the disc radius that no
         // measured edge matched, with the own zero order forced, is that
         // zero order: no radius of its own, which would seed a second disc
         // beside it; SII, row v8)
         const drawnGhosts = Object.assign( {}, MLROption( options, "drawnGhosts", {} ) );
         if ( drawnGhost !== null )
         {
            const ownIsDrawn = !drawnGhost.matched && ghostForced[src.id].indexOf( "own" ) >= 0 && L.discRadius > 0 &&
                               Math.abs( drawnGhost.R0/L.discRadius - 1 ) <= MLR_GF_DRAWN_RADIUS;
            if ( !ownIsDrawn )
               ghostForced[src.id] = ghostForced[src.id].concat( [ drawnGhost.R0 ] );
            drawnGhosts[src.id] = { cx: drawnGhost.cx, cy: drawnGhost.cy, R: drawnGhost.R0, hole: drawnGhost.hole,
                                    matched: drawnGhost.matched };
         }
         MLRPipelineFitGhosts( channels, width, height, mini, Object.assign( {}, options || {}, { imageFlags: flags, ghostForced },
                                                                             (drawnGhost !== null) ? { drawnGhosts } : {} ) );
         MLRPipelineCorroborateLattices( [ src ] );
      }
      MLRPipelineEstimateSources( channels, width, height, mini, flags, options );
      // the loop back may have refitted the lattice (forced kept)
      const L2 = src.lattices[0];
      if ( L2 !== L )
      {
         L2.marked = true;
         L2.markedEntry = index;
         L2.markedReport = R;
         result.lattices = result.lattices.map( q => (q === L) ? L2 : q );
         marked[marked.length - 1] = L2;
      }
      // the fingerprint (D57): what the fit gave on this image
      if ( !replay )
      {
         const Lf = src.lattices[0];
         const written = {
            marks: entry.marks, star: (starXY !== null) ? [ starXY.x, starXY.y ] : null, starBy: entry.starBy,
            fit: { K: Lf.K, s: Lf.s, c: [ Lf.patternCentre.x, Lf.patternCentre.y ], R: Lf.discRadius, sumZ: Lf.sumZ,
                   ratio: R.ratio, kept: R.kept } };
         // M11h (D143): rules and middle stay with the entry
         if ( rules === 2 )
         {
            written.rules = 2;
            // M11r (D229): a manual lattice keeps what was drawn
            if ( manual !== null )
            {
               written.rules = 3;
               written.sizes = entry.sizes;
               written.ringBy = entry.ringBy;
               written.optic = entry.optic;
               written.vanes = entry.vanes;
               if ( Array.isArray( entry.ghost ) )
                  written.ghost = entry.ghost;
            }
            if ( entry.middle !== undefined )
               written.middle = entry.middle;
         }
         adjustOut = MLRAdjustSetMarked( adjustOut, index, written );
      }
   } );
   // D357 (design 7.69): the stars added and the patterns drawn by hand that
   // the user disabled: with the deleted ones, their lattices in no map
   const off = [];
   a.off.forEach( ( xy, index ) =>
   {
      const near = result.sources.filter( q => (q.added === true || q.marked === true) && Math.hypot( q.x - xy[0], q.y - xy[1] ) <= deleteReach );
      if ( near.length === 0 )
         return;
      const s = near.reduce( ( p, q ) => (Math.hypot( q.x - xy[0], q.y - xy[1] ) < Math.hypot( p.x - xy[0], p.y - xy[1] )) ? q : p );
      result.sources = result.sources.filter( q => q !== s );
      result.lattices = result.lattices.filter( L => !s.lattices.includes( L ) );
      for ( const L of s.lattices )
      {
         L.deletedByUser = true;
         off.push( L );
      }
      s.offEntry = index;
      result.deletedSources.push( s );
      located.sources = result.sources;
   } );
   const Taken = L => !off.includes( L );
   // the sky models of the removal floor with every removed lattice out
   // (an added lattice was never in located.work's subtraction)
   if ( marked.length > 0 || out.added.some( e => e.sourceId !== null ) || restored.length > 0 )
   {
      const workAll = MLRLocateCopyMaps( located.work );
      MLRLocateAddLattices( workAll, restored, +1 );
      MLRLocateAddLattices( workAll, replaced.filter( L => !addedLattices.includes( L ) ), +1 );
      MLRLocateAddLattices( workAll, marked.filter( Taken ), -1 );
      MLRLocateAddLattices( workAll, addedLattices.filter( L => !replaced.includes( L ) && Taken( L ) ), -1 );
      located.skyModels = MLRLocateSkyModels( workAll );
      // the interior stage and the ghosts' radial profiles, once, for every
      // source (they are joint over the lattices): from a clean start
      const all = [];
      for ( const s of result.sources )
         for ( const Lx of s.lattices )
            if ( Lx.accepted || Lx.forced )
               all.push( Lx );
      MLRPipelineClearInteriors( result.sources, all );
      const m9b = MLROption( options, "sourceMode", "m9b" ) !== "m9";
      // D335: as MLRRunPipeline()
      const vaneLook = MLROption( options, "vaneLook", null );
      if ( m9b && vaneLook !== null && all.length > 0 )
         vaneLook( { maps: located.maps, sources: result.sources, lattices: all, located, flags, options } );
      // D341: and for reflections the lattice fit left out
      const gridLook = MLROption( options, "gridLook", null );
      if ( m9b && gridLook !== null && all.length > 0 )
         gridLook( { maps: located.maps, sources: result.sources, lattices: all, located, flags, options } );
      if ( m9b )
         MLRPipelineFitInteriors( located, result.sources, all, flags, options );
   }
   result.report = result.sources.map( MLRSourceReport );
   out.adjust = adjustOut;
   return out;
}

/*
 * M10c (design 7.20, "Kept or dropped when the fit changes"): where each
 * source with per-reflection values was found, so that a later fit (Detect
 * again, an icon's replay) can tell whether the values still belong to it:
 * { sourceId: { x, y, K, cx, cy, R } } (K, the pattern centre (cx, cy) and
 * the disc radius R of its first removed lattice; 0 for a ghost-only one).
 */
function MLRSourceFingerprints( result, adjust )
{
   const out = {};
   if ( result === null || result === undefined || adjust === null || adjust === undefined )
      return out;
   for ( const s of result.sources.concat( result.deletedSources || [] ) )
   {
      // M11m (D185): a source's box is kept with its values; D296: and its
      // stacked reflections
      if ( (adjust.reflections === undefined || adjust.reflections[s.id] === undefined) &&
           (adjust.centre === undefined || adjust.centre[s.id] === undefined) &&
           (adjust.stacks === undefined || (adjust.stacks[s.id] === undefined && adjust.stacks[s.id + "#2"] === undefined)) &&
           // D342: and the reflections added to it
           (adjust.places === undefined || (adjust.places[s.id] === undefined && adjust.places[s.id + "#2"] === undefined)) &&
           (adjust.colours === undefined || adjust.colours[s.id] === undefined) )
         continue;
      const L = s.lattices.find( q => q.accepted || q.forced ) || null;
      out[s.id] = { x: s.x, y: s.y, K: (L !== null) ? L.K : 0, cx: (L !== null) ? L.patternCentre.x : s.x,
                    cy: (L !== null) ? L.patternCentre.y : s.y, R: (L !== null) ? L.discRadius : 0 };
   }
   return out;
}

/*
 * M10c: true when a ghost key "G<R>" names ghost g (within max( 2 px, 2 % )
 * of its radius, as ghostEdges matches).
 */
function MLRGhostKeyMatches( key, g )
{
   const R = Number( key.slice( 1 ) );
   return Math.abs( R - g.R0 ) <= Math.max( 2, 0.02*R );
}

/*
 * M10c: the per-reflection values of adjust carried to a new fit. A source's
 * values are kept when a source of the new fit lies within two fit blocks
 * of where it was, its lattice's K is within 1 % and its pattern centre
 * within a quarter of a disc radius of the saved ones (re-keyed when the new
 * fit numbers it differently); otherwise they are dropped. Keys that match
 * no reflection of the new fit are named (they are ignored when rendering).
 * saved: MLRSourceFingerprints() of the earlier fit (null: nothing to check
 * against, every value is kept and that is said). refit (D348): fitted edges
 * are fitted again right after it. Returns { adjust, notes }.
 */
function MLRAdjustKeepReflections( adjust, saved, result, factor, refit )
{
   const kept = MLRAdjustKeepStacks( adjust, saved, result, factor, refit );
   const added = MLRAdjustKeepPlaces( kept.adjust, saved, result, factor );
   const r = MLRAdjustKeepOwn( added.adjust, saved, result, factor );
   return { adjust: r.adjust, notes: r.notes.concat( kept.notes, added.notes ) };
}

/*
 * D342 (design 7.60): the reflections added by hand, by the match of the
 * per-reflection values. One the new detection draws itself is left to it
 * (MLRAdjustPlaces()). Returns { adjust, notes }.
 */
function MLRAdjustKeepPlaces( adjust, saved, result, factor )
{
   const notes = [];
   if ( adjust === null || adjust === undefined || (adjust.places === undefined && adjust.colours === undefined) )
      return { adjust, notes };
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const out = {};
   // D356: the second colours go with their pattern, and their reflections
   // with them
   const colours = {};
   for ( const id of Object.keys( f.colours || {} ) )
   {
      const match = MLRAdjustKeepMatch( id, saved, result, factor, null );
      if ( match !== null && match.lattices.some( q => q.accepted || q.forced ) )
         colours[match.id] = f.colours[id];
      else if ( f.colours[id].by === "hand" )
         notes.push( "the second colour of " + id + " was dropped: its pattern moved or was not found again" );
   }
   const were = f.colours || {};
   f.colours = colours;
   f.places = f.places || {};
   for ( const key of Object.keys( f.places ) )
   {
      const second = key.slice( -2 ) === "#2";
      const id = second ? key.slice( 0, -2 ) : key;
      const match = MLRAdjustKeepMatch( id, saved, result, factor, null );
      if ( second && were[id] !== undefined && (match === null || colours[match.id] === undefined) )
         continue;
      if ( match === null || !match.lattices.some( q => q.accepted || q.forced ) )
         notes.push( "the reflections added to " + id + " were dropped: its pattern moved or was not found again" );
      else
         out[match.id + (second ? "#2" : "")] = f.places[key];
   }
   f.places = out;
   return { adjust: MLRNewAdjust( f ), notes };
}

/*
 * D296 (design 7.41): the stacked reflections of each source, by the same
 * match, but only where the pattern is found on the same place and at the
 * same size within 2 % of a reflection's radius: a stack's places are those
 * of one image, given from the fitted centre. D348: fitted edges of single
 * donuts go too when the pattern is now drawn at two places; with refit true
 * nothing is said of them. Returns { adjust, notes }.
 */
function MLRAdjustKeepStacks( adjust, saved, result, factor, refit )
{
   const notes = [];
   if ( adjust === null || adjust === undefined || adjust.stacks === undefined )
      return { adjust, notes };
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const out = {};
   for ( const key of Object.keys( f.stacks ) )
   {
      const second = key.slice( -2 ) === "#2";
      const id = second ? key.slice( 0, -2 ) : key;
      const was = (saved !== null && saved !== undefined) ? saved[id] : undefined;
      const match = MLRAdjustKeepMatch( id, saved, result, factor, null );
      const L = (match !== null) ? (match.lattices.find( q => q.accepted || q.forced ) || null) : null;
      const single = (f.stacks[key].copies || []).length < 2;
      const apart = L !== null && L.copies !== undefined && L.copies !== null && L.copies.length > 0;
      if ( L === null || (single && apart) || (was !== undefined &&
                          !(Math.hypot( L.patternCentre.x - was.cx, L.patternCentre.y - was.cy ) <= 0.02*was.R &&
                            Math.abs( L.discRadius - was.R ) <= 0.02*was.R)) )
      {
         if ( !single )
            notes.push( "the stacked reflections of " + id + " were dropped: the pattern moved. Find stacked reflections looks for them again" );
         else if ( refit !== true )
            notes.push( "the fitted edges of " + id + " were dropped: the pattern moved. Fit edges finds them again" );
         continue;
      }
      out[match.id + (second ? "#2" : "")] = f.stacks[key];
   }
   f.stacks = out;
   return { adjust: MLRNewAdjust( f ), notes };
}

/*
 * MLRAdjustKeepReflections() for the per-reflection values and the boxes
 * "Centre reflection".
 */
function MLRAdjustKeepOwn( adjust, saved, result, factor )
{
   const notes = [];
   if ( adjust === null || adjust === undefined ||
        (Object.keys( adjust.reflections || {} ).length === 0 && Object.keys( adjust.centre || {} ).length === 0) )
      return { adjust, notes };
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const out = {};
   // M11m (design 7.31, D185): the box "Centre reflection" of a source is
   // kept or dropped by the same match
   const centreOut = {};
   const centre = f.centre || {};
   f.reflections = f.reflections || {};
   for ( const id of Object.keys( centre ) )
      if ( f.reflections[id] === undefined )
      {
         const match = MLRAdjustKeepMatch( id, saved, result, factor, null );
         if ( match !== null )
            centreOut[match.id] = centre[id];
      }
   for ( const id of Object.keys( f.reflections ) )
   {
      const was = (saved !== null && saved !== undefined) ? saved[id] : undefined;
      let match = null;
      if ( was === undefined )
      {
         match = result.sources.find( s => s.id === id ) || null;
         notes.push( "the per-reflection settings of " + id + " could not be checked against the fit they were made on" );
      }
      else
      {
         let best = Infinity;
         for ( const s of result.sources )
         {
            const d = Math.hypot( s.x - was.x, s.y - was.y );
            if ( d <= 2*factor && d < best )
            {
               const L = s.lattices.find( q => q.accepted || q.forced ) || null;
               const same = (was.K > 0) ?
                            (L !== null && Math.abs( L.K/was.K - 1 ) <= 0.01 &&
                             Math.hypot( L.patternCentre.x - was.cx, L.patternCentre.y - was.cy ) <= 0.25*was.R) :
                            true;
               if ( same )
               {
                  best = d;
                  match = s;
               }
            }
         }
         if ( match === null )
            notes.push( "the per-reflection settings of " + id + " were dropped: the pattern moved" );
      }
      if ( match === null )
         continue;
      if ( centre[id] !== undefined )
         centreOut[match.id] = centre[id];
      out[match.id] = Object.assign( out[match.id] || {}, f.reflections[id] );
      // keys that match nothing in this fit
      const L = match.lattices.find( q => q.accepted || q.forced ) || null;
      const known = new Set();
      if ( L !== null )
         for ( const c of MLROrderClasses( (L.maxOrder > 0) ? L.maxOrder : 2 ) )
            for ( const [ m, k ] of c.orders )
            {
               known.add( MLRAdjustReflectionKey( L, m, k ) );
               // D356
               if ( f.colours !== undefined && f.colours[match.id] !== undefined )
                  known.add( "2:" + m + "," + k );
            }
      const unknown = Object.keys( f.reflections[id] ).filter( key =>
         (key.charAt( 0 ) === "G") ? !MLRAdjustGhosts( match, adjust ).some( g => MLRGhostKeyMatches( key, g ) ) : !known.has( key ) );
      if ( unknown.length > 0 )
         notes.push( "per-reflection settings of " + match.id + " that match nothing in this fit are ignored: " + unknown.join( ", " ) );
   }
   f.reflections = out;
   if ( Object.keys( f.reflections ).length === 0 )
      delete f.reflections;
   if ( Object.keys( centreOut ).length > 0 )
      f.centre = centreOut;
   else
      delete f.centre;
   return { adjust: MLRNewAdjust( f ), notes };
}

/*
 * M11m (D185): the source of result that holds the values saved for id
 * (MLRAdjustKeepReflections()'s match), or null; notes, when given, takes
 * the note of a source that moved.
 */
function MLRAdjustKeepMatch( id, saved, result, factor, notes )
{
   const was = (saved !== null && saved !== undefined) ? saved[id] : undefined;
   if ( was === undefined )
      return result.sources.find( s => s.id === id ) || null;
   let match = null;
   let best = Infinity;
   for ( const s of result.sources )
   {
      const d = Math.hypot( s.x - was.x, s.y - was.y );
      if ( d <= 2*factor && d < best )
      {
         const L = s.lattices.find( q => q.accepted || q.forced ) || null;
         const same = (was.K > 0) ?
                      (L !== null && Math.abs( L.K/was.K - 1 ) <= 0.01 &&
                       Math.hypot( L.patternCentre.x - was.cx, L.patternCentre.y - was.cy ) <= 0.25*was.R) :
                      true;
         if ( same )
         {
            best = d;
            match = s;
         }
      }
   }
   if ( match === null && notes !== null && notes !== undefined )
      notes.push( "the settings of " + id + " were dropped: the pattern moved" );
   return match;
}

/*
 * The interior stage and the ghosts' radial profiles undone (lattices: those
 * of the sources that are removed), for another run of
 * MLRPipelineFitInteriors().
 */
function MLRPipelineClearInteriors( sources, lattices )
{
   for ( const L of lattices )
   {
      L.interior = null;
      delete L.interiorClasses;
      // M11d phase B: the feet's report and the rings
      delete L.interiorFeet;
      delete L.ownRings;
   }
   for ( const s of sources )
      for ( const g of (s.ghosts || []) )
         for ( const pc of (g.perChannel || []) )
            pc.profile = null;
}

/*
 * Both, joint over all lattices, on the located result's maps.
 */
function MLRPipelineFitInteriors( located, sources, lattices, flags, options )
{
   if ( MLROption( options, "interior", "auto" ) !== "off" && lattices.length > 0 )
      MLRFitInterior( located.maps, sources, lattices, located.skyModels, flags, MLRPipelineInteriorOptions( options, located.context, sources ) );
   if ( MLROption( options, "ghostProfile", true ) !== false &&
        sources.some( s => (s.ghosts || []).some( g => MLRAdjustGhostSelected( g, null ) ) ) )
      MLRFitGhostProfiles( located.maps, sources, lattices, located.skyModels, flags, { lengthScale: MLROption( options, "lengthScale", 1 ) } );
}

/*
 * The options of the interior stage (MLRFitInterior()): interiorOptions, the
 * reference channel, M10f's vane-line options of design 7.24 (pipeline
 * options: vaneProfile, vaneOffsets, vaneProfileGate, vaneOffsetRange,
 * vaneOffsetMax, vaneOffsetAgree, vaneOffsetMinArms, vaneLinesMinCells),
 * M11d's of design 7.26 (interiorReach "auto" or 0, interiorRadial,
 * interiorFeet, interiorRings, alignEstimator "amplitude" or "shift",
 * alignKeep "ring" or "edgeRss") and the train's pitch and sampling (the
 * seed of the fringe scale).
 */
function MLRPipelineInteriorOptions( options, context, sources )
{
   const o = Object.assign( {}, MLROption( options, "interiorOptions", {} ), { ref: MLRPipelineReferenceChannel( sources ) } );
   for ( const k of [ "vaneProfile", "vaneOffsets", "vaneProfileGate", "vaneOffsetRange", "vaneOffsetMax", "vaneOffsetAgree",
                      "vaneOffsetMinArms", "vaneLinesMinCells",
                      // M11d (design 7.26, D115)
                      "interiorReach", "interiorRadial", "interiorFeet", "interiorRings", "alignEstimator", "alignKeep" ] )
      if ( MLROption( options, k, undefined ) !== undefined && o[k] === undefined )
         o[k] = options[k];
   if ( context !== null && context !== undefined )
   {
      if ( o.pitchUm === undefined && context.pitchUm > 0 )
         o.pitchUm = context.pitchUm;
      if ( o.sImgUm === undefined && context.sImgUm > 0 )
         o.sImgUm = context.sImgUm;
   }
   return o;
}

/*
 * The regression switch of design 12 (M9b): the MLRRunPipeline() options that
 * turn every M9b change off.
 *
 *    level "m9"   M9's pipeline (main before M9b) bit for bit: the lattice
 *                 fit of MLRLatticeM9Options(), M9's source path (sourceMode
 *                 "m9", the blind spike search), tiltBound 0.015, M9's ghost
 *                 fit (ghostMode "m9") and M9's second pass (the near-miss
 *                 trigger only, guard 2 on the unrefined first pass)
 *    level "m8"   "m9" plus the distortion held (fitDistortion false), the
 *                 ghost amount 0 and M8's ghost-edge search about each star
 *                 on the fit maps (ghostCrop false): M8's results. M9's
 *                 search on crop maps moves the edges that seed the fit
 *                 (window: K 694.84 against M8's 695.01)
 *    level "m9b"  M9b's pipeline (main before M10b): the interior templates
 *                 and the ghost's radial profile off (design 12), and R17's
 *                 unknown obstruction and mono rule (D41, D42)
 *    level "m11c" commit 609378a (M11c): every path of design revision
 *                 8.12 off (MLRRegressionOptionsM11c())
 *    level "m11d" commit 49d23b9 (M11d; design 7.27, D126): with no
 *                 background floor in the adjust nothing of M11e runs, so
 *                 the level switches nothing off; it names the commit
 *    level "m11e" commit d2463f0 (M11e; design 7.27, D130): with no
 *                 reflection's own floor value nothing of M11f runs, so the
 *                 level switches nothing off; it names the commit
 *    level "m11f" commit 6df7c24 (M11f; design 7.28, D133 to D142): the
 *                 nebula retry, the flat-topped star and the second disc
 *                 size off (nebulaRetry, flatTopStar, discSizeRetry false);
 *                 with no left-out area nothing else of M11g runs
 *    level "m11g" commit e020c26 (M11g; design 7.29, D152): the marked
 *                 fit's second attempt with a sky under each reflection off
 *                 (markedDiscSky false); with no marked entry of rules 2
 *                 nothing else of M11h runs
 *    level "m11h" commit 0066e74 (M11h; design 7.30, D154): the vane rule
 *                 for few reflections off (markedVaneFew false); with no
 *                 reflection's own vane value nothing else of M11j runs
 *    level "m11j" commit 666d53b (M11j; design 7.7, D174): a pattern
 *                 without a source kept as a source without a star
 *                 (needSource false)
 *    level "m11k" commit 5eeb1ac (M11k and its fixes; design 7.29, D149):
 *                 the retry's third step off (discSkyRetry false)
 *    level "m11i" commit 67e5638 (M11i, the commit before M11l; design
 *                 7.30, D181): Analyse without the vane amount (the
 *                 analysis's vaneAmount false); the retry's third step by
 *                 itself, accepted at 8 (discSkyRetry true; design 7.29,
 *                 D150's fallback came after it)
 *    level "m11l" commit f2754ec (M11l and D150's fallback, the commit
 *                 before M11m; design 7.31, D193): the centre reflection
 *                 of a marked or forced pattern off (centreForced,
 *                 forcedGhostFit and centreFallback false); with no box
 *                 "Centre reflection" ticked nothing else of M11m runs
 *    level "m11n" commit 3399728 (M11n, the commit before M11o; design
 *                 7.32, D204): Analyse without the edge values (the
 *                 analysis's edgeSuggestions false); everything else on
 *    level "m11o" commit 44ad84d (M11o, the commit before M11p; design
 *                 7.33, D212): Analyse without the finer measurement (the
 *                 analysis's fineEdges false); everything else on
 *    level "m11p" commit c01f138 (M11p, M11q and D226, the commit before
 *                 M11r; design 7.35, D240): a manual lattice's sizes and
 *                 drawn ghost and a profile's vanes off (manualSizes,
 *                 manualGhost and profileVanes false); with no entry of
 *                 rules 3 and no profile that says no vanes nothing else of
 *                 M11r runs
 *    level "m11r" commit 428ef7b (M11r and D245, the commit before M11s;
 *                 design 7.36, D253): the two time estimates in the frame
 *                 size (costModel "frame": M9b's T2, M11i's step figure and
 *                 D245's sum and words); counting a fit's work changes no
 *                 result
 *    level "m11s" commit 23741e0 (M11s and questions 125 to 130, the
 *                 commit before M11t; design 7.37, D257): the colour rules
 *                 off (fitOptions nullOwnWeights and needChannel false);
 *                 everything else on
 *    level "m11t" commit ba79b86 (M11t to D290, the commit before D292;
 *                 design 7.39): no search for vane shadows beside the middle
 *                 of the reflections (fitOptions vanesBeside false);
 *                 everything else on
 *    level "d292" commit b3b4e5c (D292, the commit before D293; design
 *                 7.40): no vanes drawn from the profile alone (fitOptions
 *                 vanesFromProfile false); everything else on
 *
 * The caller's own options are applied over these (fitOptions merged).
 * Every level but "m11d" to "m11i" is older than M11d, so each also sets the
 * values of "m11c", below the caller's own. Every level but "m11g" to "m11i"
 * is older than M11g, so each sets the three switches of "m11f" off, below
 * the caller's own; every level but "m11h" to "m11i" is older than M11h, so
 * each sets markedDiscSky false, below the caller's own; every level but
 * "m11j" to "m11i" is older than M11j, so each sets markedVaneFew false,
 * below the caller's own; every level but "m11k" and "m11i" is older than
 * M11k, so each sets needSource false, below the caller's own; every level
 * but "m11i" is older than M11i, so each sets discSkyRetry false, below the
 * caller's own ("m11i" sets it true: the step ran by itself until D150's
 * fallback); every level but "m11l" is older than M11l, so each sets the
 * analysis's vaneAmount false, below the caller's own analysis options;
 * every level but "m11n" is older than M11m, so each sets centreForced,
 * forcedGhostFit and centreFallback false, below the caller's own; and
 * every level but "m11o" is older than M11o, so each sets the analysis's
 * edgeSuggestions false, below the caller's own analysis options; every
 * level but "m11p" is older than M11p, so each sets the analysis's
 * fineEdges false, below the caller's own analysis options; every level but
 * "m11r" is older than M11r, so each sets manualSizes, manualGhost and
 * profileVanes false, below the caller's own; every level but "m11s" is
 * older than M11s, so each sets costModel "frame", below the caller's own;
 * every level but "m11t" is older than M11t, so each sets fitOptions'
 * nullOwnWeights and needChannel false, below the caller's own fitOptions;
 * every level but "d292" is older than D292, so each sets fitOptions'
 * vanesBeside false, below the caller's own; and every level is older than
 * D293, so each sets fitOptions' vanesFromProfile false, below the
 * caller's own, and older than D326, so each sets ghostLevel false (last),
 * than D339: edgeSearch false, than D345 and D346: jointFollows and
 * sameSurfaces false, than D353: ghostPair false, than D360: fitOptions'
 * reflectionEvidence false, and than D371, D372 and D374: sizeTries,
 * fitOptions' fitTurn and brightScan false, and than D478: markedEvidence
 * false.
 */
function MLRRegressionOptions( level, options )
{
   let o;
   const newer = [ "m11d", "m11e", "m11f", "m11g", "m11h", "m11j", "m11k", "m11i", "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t", "d292" ];
   if ( newer.indexOf( level ) >= 0 )
      o = Object.assign( {}, options || {} );
   else if ( level === "m11c" )
      o = MLRRegressionOptionsM11c( Object.assign( {}, options || {} ), options );
   else
      o = MLRRegressionOptionsM11c( MLRRegressionOptionsBefore( level, options ), options );
   const since = list => level === "d292" || list.indexOf( level ) >= 0;
   if ( !since( [ "m11g", "m11h", "m11j", "m11k", "m11i", "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) )
      o = MLRRegressionOptionsM11f( o, options );
   if ( !since( [ "m11h", "m11j", "m11k", "m11i", "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) && (options || {}).markedDiscSky === undefined )
      o.markedDiscSky = false;
   if ( !since( [ "m11j", "m11k", "m11i", "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) && (options || {}).markedVaneFew === undefined )
      o.markedVaneFew = false;
   if ( !since( [ "m11k", "m11i", "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) && (options || {}).needSource === undefined )
      o.needSource = false;
   // M11i (design 7.29, D152): the retry's third step, by itself at
   // 67e5638 (D150's fallback, "harder", came after it, at f2754ec)
   if ( (options || {}).discSkyRetry === undefined && !since( [ "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) )
      o.discSkyRetry = (level === "m11i");
   // M11l (design 7.30, D181): Analyse without the vane amount
   if ( !since( [ "m11l", "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) )
      o.analysis = Object.assign( { vaneAmount: false }, o.analysis || {} );
   // M11m (design 7.31, D193): the centre reflection of a marked or forced
   // pattern
   if ( !since( [ "m11n", "m11o", "m11p", "m11r", "m11s", "m11t" ] ) )
      for ( const k of [ "centreForced", "forcedGhostFit", "centreFallback" ] )
         if ( (options || {})[k] === undefined )
            o[k] = false;
   // M11o (design 7.32, D204): Analyse without the edge values
   if ( !since( [ "m11o", "m11p", "m11r", "m11s", "m11t" ] ) )
      o.analysis = Object.assign( { edgeSuggestions: false }, o.analysis || {} );
   // M11p (design 7.33, D212): Analyse without the finer measurement
   if ( !since( [ "m11p", "m11r", "m11s", "m11t" ] ) )
      o.analysis = Object.assign( { fineEdges: false }, o.analysis || {} );
   // M11r (design 7.35, D240): a manual lattice's sizes and ghost, and a
   // profile's vanes
   if ( !since( [ "m11r", "m11s", "m11t" ] ) )
      for ( const k of [ "manualSizes", "manualGhost", "profileVanes" ] )
         if ( (options || {})[k] === undefined )
            o[k] = false;
   // M11s (design 7.36, D253): the time estimates in the frame size
   if ( !since( [ "m11s", "m11t" ] ) && (options || {}).costModel === undefined )
      o.costModel = "frame";
   // M11t (design 7.37, D257): the colour rules off at every level before
   // it, below the caller's own fitOptions
   if ( !since( [ "m11t" ] ) )
      o.fitOptions = Object.assign( { nullOwnWeights: false, needChannel: false }, o.fitOptions || {} );
   // D292 (design 7.39): no shadows beside the middle at any level before it
   if ( level !== "d292" )
      o.fitOptions = Object.assign( { vanesBeside: false }, o.fitOptions || {} );
   // D293 (design 7.40): no vanes from the profile alone at any level
   o.fitOptions = Object.assign( { vanesFromProfile: false }, o.fitOptions || {} );
   // D360 (design 7.72): nor the evidence of the reflections one by one
   o.fitOptions = Object.assign( { reflectionEvidence: false }, o.fitOptions || {} );
   // D372 (design 7.78): nor the pattern turned; D371: nor other sizes tried
   o.fitOptions = Object.assign( { fitTurn: false }, o.fitOptions || {} );
   // D374 (design 7.80): nor a scan for bright reflections
   for ( const k of [ "sizeTries", "brightScan" ] )
      if ( (options || {})[k] === undefined )
         o[k] = false;
   // D339 (design 7.59): nor the search by edges
   if ( (options || {}).edgeSearch === undefined )
      o.edgeSearch = false;
   // D345, D346 (design 7.60): nor the rules for several patterns
   for ( const k of [ "jointFollows", "sameSurfaces" ] )
      if ( (options || {})[k] === undefined )
         o[k] = false;
   // D326 (design 7.54): nor a ghost brought to its flat level
   if ( (options || {}).ghostLevel === undefined )
      o.ghostLevel = false;
   if ( (options || {}).ghostPair === undefined )
      o.ghostPair = false;
   // D478 (design 7.118): nor a hand mark's fit judged by its reflections
   if ( (options || {}).markedEvidence === undefined )
      o.markedEvidence = false;
   return o;
}

/*
 * M11g (design 7.28, D142): the options of o with the three paths of design
 * revision 8.15 that run with no left-out area switched off where the
 * caller's options do not set them.
 */
function MLRRegressionOptionsM11f( o, options )
{
   const extra = options || {};
   for ( const k of [ "nebulaRetry", "flatTopStar", "discSizeRetry" ] )
      if ( extra[k] === undefined )
         o[k] = false;
   return o;
}

/*
 * M11d (design 7.26, D115): the options of o (a level's) with every path of
 * revision 8.12 switched off where the caller's options do not set it: no
 * room beyond the ramp, no radial table, no feet, no rings measured, D32's
 * alignment estimator and keep rule, and the analysis without the pair rule.
 */
function MLRRegressionOptionsM11c( o, options )
{
   const extra = options || {};
   const off = { interiorReach: 0, interiorRadial: false, interiorFeet: false, interiorRings: false, alignEstimator: "shift",
                 alignKeep: "edgeRss" };
   for ( const k in off )
      if ( extra[k] === undefined )
         o[k] = off[k];
   o.analysis = Object.assign( { pairRule: false }, o.analysis || {} );
   return o;
}

/*
 * The levels before M11d (see MLRRegressionOptions()).
 */
function MLRRegressionOptionsBefore( level, options )
{
   // m10e1 (design 7.22, D67): the analysis of commit 6a5232c (no fine
   // structure, no self-check, the border counted, scores of the reflection
   // as drawn); no pipeline switch
   // m10d (design 7.21): with no marks nothing of M10e runs, so the level
   // switches nothing off; it names M10d (commit f81fb33)
   if ( level === "m10d" )
      return Object.assign( {}, options || {} );
   // m11b (design 7.25, D104): with no stacking log nothing of M11c runs; the
   // level names commit 2e59ff8
   if ( level === "m11b" )
      return Object.assign( {}, options || {}, { stacking: null } );
   // m10e (design 7.24, D88): commit ecdad5a with no M11 input: the vane
   // shadows of M10d (the family, no offsets per disc and arm)
   if ( level === "m10e" )
      return Object.assign( {}, options || {}, { vaneProfile: "family", vaneOffsets: false } );
   if ( level === "m10e1" )
      return Object.assign( {}, options || {}, { analysis: Object.assign( { fineStructure: false, selfCheck: false,
                                                                            registrationBorder: false, scoreBase: "drawn" },
                                                                          (options || {}).analysis || {} ) } );
   if ( level === "m9b" || level === "m10c" )
   {
      // m10c (design revision 8.5): the vane rule of revision 8 and no vane
      // search; m9b also the pipeline of M9b (no interior, no ghost profile,
      // no unknown obstruction, M7's per-channel test)
      const o = (level === "m9b") ? { interior: "off", ghostProfile: false, obstructionUnknown: false } : {};
      const extra = options || {};
      for ( const k in extra )
         if ( k !== "fitOptions" )
            o[k] = extra[k];
      o.fitOptions = Object.assign( (level === "m9b") ? { monoFollowsLattice: false } : {},
                                    { findVanes: false, vaneRuleMode: "m10c" }, extra.fitOptions || {} );
      return o;
   }
   const fit = MLRLatticeM9Options();
   const o = { sourceMode: "m9", tiltBound: 0.015, ghostMode: "m9", spikeSearch: true,
               secondPassCheap: false, secondPassStarless: false, secondPassRefineFirst: false, interior: "off",
               ghostProfile: false, obstructionUnknown: false };
   if ( level === "m8" )
   {
      o.fitDistortion = false;
      fit.fitDistortion = false;
      o.adjust = { ghostAmount: 0 };
      // (the edge search of M8 about each star: on the fit maps, one tier)
      o.ghostCrop = false;
   }
   else if ( level !== "m9" )
      throw new Error( "MLRRegressionOptions(): unknown level " + level );
   const extra = options || {};
   o.fitOptions = Object.assign( fit, extra.fitOptions || {} );
   for ( const k in extra )
      if ( k !== "fitOptions" )
         o[k] = extra[k];
   return o;
}

/*
 * The pipeline (see the file header).
 *
 * channels: full-resolution channels (array-likes); width, height.
 * options: those of MLRLocateSources(), plus
 *    outputs          { corrected (true), mask (null | { mode, channels,
 *                     includeRejected }), grid (false) }
 *    measureOnly      (false)
 *    strength, floorK, protectGhostArea      the removal (design 7.12)
 *    fieldMeasurements  earlier field-map measurements (profile)
 *    sensorSize       { width, height } image pixels, for the field map
 *    nonLinearMedian (0.10), allowNonLinear (false), history ([ ids ]),
 *    nonRigidProcesses ([ "DynamicAlignment" ])
 *    M9b (design 7.1, 7.7): sourceMode ("m9b"; "m9" is M9's source path and
 *    stage 0 bit for bit), historyKnown, historyDetail ([ { id, parameters }
 *    ] of the XML history), keywords, fileName, subHeaders (the headers of
 *    the integrated subs), orientationAnswer, starRemovalProcesses,
 *    pierSideKeyword, imageFlagsGiven, residueScan (true), haloCentreFloor
 *    (12 px), spikeRefine (true), sourceLoopBack (true), tiltBound (0.03)
 *    vaneLook         (null) D335 (design 7.58): MLRNewVaneLook() of
 *                     MLRVaneLook.js, called before the interior stage here
 *                     and in MLRPipelineApplyMarked(); the session gives it
 *    gridLook         (null) D341 (design 7.60): MLRNewGridLook() of
 *                     MLRGrid.js, called after vaneLook in both places; the
 *                     session gives it
 * Returns { sources, lattices (accepted), allLattices, corrected: [ channel ]
 *           | null, removal: { changed, clamped } | null, mask | null,
 *           measurements, fieldMap, grid | null, report: [ source report ],
 *           warnings: [ text ], located (MLRLocateSources() result),
 *           imageFlags (M9b: MLRImageFlags(), or null in sourceMode "m9"),
 *           stackingReport (M11c: MLRStackingReport() lines of the stacking
 *           log, about the first removed lattice; [] without a log),
 *           noSource (M11k: located.noSource, the patterns refused for want
 *           of a source; [] when none; [] in the empty result of a
 *           stretched image) }. M11k: needSource (true) is an option of
 *           MLRLocateSources() (design 7.7, "A pattern needs a source").
 */
function MLRRunPipeline( channels, width, height, options )
{
   const warnings = [];
   const nc = channels.length;
   // M11r (design 7.35, D237): a telescope with no vanes (the plan's
   // findVanes false): no vane search and no vane seeds in any fit of the
   // run; profileVanes false ignores it (the level "m11p")
   if ( MLROption( options, "findVanes", true ) === false && MLROption( options, "profileVanes", true ) !== false )
      options = Object.assign( {}, options, { vanes: null, fitOptions: Object.assign( {}, MLROption( options, "fitOptions", null ) || {},
                                                                                       { findVanes: false } ) } );
   const outputs = Object.assign( { corrected: true, mask: null, grid: false }, MLROption( options, "outputs", {} ) );
   const measureOnly = MLROption( options, "measureOnly", false );
   const progress = MLROption( options, "progress", null );
   function Progress( stage, done, total )
   {
      if ( progress !== null )
         progress( stage, done, total );
   }
   let maps = MLROption( options, "maps", null );
   if ( maps === null )
      maps = MLRBuildMaps( channels, width, height, MLROption( options, "factor", 2 ) );

   // stage 0 (design 7.1)
   const median = MLRMedian( maps.mean[0] );
   const nonLinear = median > MLROption( options, "nonLinearMedian", MLR_PIPELINE_NONLINEAR_MEDIAN );
   const empty = { sources: [], lattices: [], allLattices: [], corrected: null, removal: null, mask: null,
                   measurements: [], fieldMap: null, grid: null, report: [], warnings, located: null, imageFlags: null,
                   stackingReport: [], noSource: [] };
   if ( nonLinear )
   {
      warnings.push( "the image looks stretched (median " + median.toFixed( 3 ) + "): the tool needs linear data" );
      if ( !MLROption( options, "allowNonLinear", false ) )
         return empty;
   }
   const m9b = MLROption( options, "sourceMode", "m9b" ) !== "m9";
   let flags = null;
   let stage0 = null;
   const locateOptions = Object.assign( {}, options || {}, { maps } );
   if ( m9b )
   {
      // stage 0 of revision 8.1 (M9b): the flags, with R14's sky orientations
      Progress( "check", 0, 1 );
      stage0 = MLRPipelineStageZero( channels, width, height, maps, options, nonLinear );
      flags = stage0.flags;
      for ( const w of flags.warnings )
         warnings.push( w );
      locateOptions.imageFlags = flags;
      locateOptions.detection = stage0.detection;
   }
   else
   {
      const nonRigid = MLROption( options, "nonRigidProcesses", MLR_PIPELINE_NON_RIGID );
      for ( const id of MLROption( options, "history", [] ) )
         if ( nonRigid.indexOf( id ) >= 0 )
            warnings.push( "the processing history holds " + id + ": a non-rigid registration warps the lattice by " +
                           "about 10 px; an unregistered master is preferred" );
   }

   const located = MLRLocateSources( channels, width, height, locateOptions );
   const sources = located.sources;
   if ( m9b )
      MLRPipelineSeedSources( channels, width, height, located, flags, stage0, options );
   // the centre ghost (design 7.13, M9)
   if ( MLROption( options, "fitGhost", true ) )
   {
      Progress( "ghost", 0, sources.length );
      MLRPipelineFitGhosts( channels, width, height, located,
                            m9b ? Object.assign( {}, options || {}, { imageFlags: flags } ) : options );
      MLRPipelineCorroborateLattices( sources );
   }
   else
      for ( const src of sources )
      {
         for ( const L of src.lattices )
            L.sourceId = src.id;
         src.ghosts = [];
         src.halo = null;
      }
   // the source estimates (design 7.7 step 5, M9b)
   if ( m9b )
   {
      Progress( "estimate", 0, sources.length );
      MLRPipelineEstimateSources( channels, width, height, located, flags, options );
   }
   const lattices = [];
   for ( const s of sources )
      for ( const L of s.lattices )
         lattices.push( L );
   // D335 (design 7.58): the vanes looked for once more, on all reflections
   // together, before their light is measured
   const vaneLook = MLROption( options, "vaneLook", null );
   if ( m9b && vaneLook !== null && lattices.length > 0 )
   {
      Progress( "vaneLook", 0, lattices.length );
      vaneLook( { maps, sources, lattices, located, flags, options } );
   }
   // D341 (design 7.60): the groups of reflections the lattice fit gave no
   // brightness, looked for by their edges
   const gridLook = MLROption( options, "gridLook", null );
   if ( m9b && gridLook !== null && lattices.length > 0 )
   {
      Progress( "gridLook", 0, lattices.length );
      gridLook( { maps, sources, lattices, located, flags, options } );
   }
   // M10b (R15, design revision 8.3): the interior templates, a last linear
   // stage after acceptance; interior "off" keeps the M9b ramp
   if ( m9b && MLROption( options, "interior", "auto" ) !== "off" && lattices.length > 0 )
   {
      Progress( "interior", 0, lattices.length );
      MLRFitInterior( maps, sources, lattices, located.skyModels, flags,
                      MLRPipelineInteriorOptions( options, located.context, sources ) );
   }
   // M10b stage D (design 7.13): the removed centre ghosts' radial profile,
   // on the final lattice model; ghostProfile false keeps stage C
   if ( m9b && MLROption( options, "ghostProfile", true ) !== false &&
        sources.some( s => (s.ghosts || []).some( g => MLRAdjustGhostSelected( g, null ) ) ) )
   {
      Progress( "ghostProfile", 0, sources.length );
      MLRFitGhostProfiles( maps, sources, lattices, located.skyModels, flags,
                           { lengthScale: MLROption( options, "lengthScale", 1 ) } );
   }
   for ( const s of sources )
      if ( s.ambiguousCentre )
         warnings.push( "source " + s.id + ": the pattern centre is ambiguous by one lattice step" );

   // removal (design 7.9)
   let corrected = null;
   let removal = null;
   if ( !measureOnly && outputs.corrected )
   {
      const plan = MLRPipelineRemovalPlan( sources, lattices, width, height, nc, options );
      // M11e (design 7.27): the background floor of the adjust, read on
      // these channels (MLRApplyRemoval() makes its map)
      const r = MLRApplyRemoval( channels, width, height, plan, {
         skyModels: located.skyModels, floorK: MLROption( options, "floorK", MLR_REMOVAL_FLOOR_K ) } );
      corrected = r.channels;
      removal = { changed: r.changed, clamped: r.clamped, plan, lifted: r.lifted, floor: r.floor };
   }

   // mask (design 7.10)
   let mask = null;
   if ( !measureOnly && outputs.mask !== null && outputs.mask !== undefined && outputs.mask !== false )
   {
      const m = (typeof outputs.mask === "object") ? outputs.mask : {};
      const list = m.includeRejected ? located.lattices.filter( L => !lattices.includes( L ) ).concat( lattices ) :
                   lattices;
      const adjustOption = MLROption( options, "adjust", null );
      mask = MLRRenderMask( list, width, height, nc, { mode: m.mode || "normalised", channels: m.channels || "reference",
                                                      channel: MLRPipelineReferenceChannel( sources ),
                                                      components: m.components || "both", sources,
                                                      adjust: (adjustOption !== null) ? MLRNewAdjust( adjustOption ) : null } );
   }

   // pattern-offset map (design 7.11)
   const sensorCentre = MLROption( options, "sensorCentre", { x: (width - 1)/2, y: (height - 1)/2 } );
   const filter = MLROption( options, "filter", "" );
   const measurements = MLROption( options, "fieldMeasurements", [] ).slice();
   // (M9b, design 7.11: a master that mixes sky orientations is not a
   // measurement; package D's flip pair gives its parts separately)
   const mixed = flags !== null && flags.mixedOrientations === true;
   for ( const s of sources )
      if ( s.method === "star" && s.lattices.length > 0 && s.lattices[0].accepted && !mixed )
         measurements.push( MLRFieldMapMeasurement( s, { sensorCentre, filter, K: s.lattices[0].K } ) );
   const size = MLROption( options, "sensorSize", { width, height } );
   const fieldMap = MLRFitFieldMap( measurements, { sensorCentre, sensorSize: size } );
   let grid = null;
   if ( outputs.grid || measureOnly )
      grid = MLRFieldMapGrid( fieldMap, measurements, { width, height, filter,
                                                        sources: sources.map( s => ( { x: s.x, y: s.y } ) ) } );

   // M11c (design 7.25): the stacking log's lines, the smear about the first
   // removed lattice
   const stacking = MLROption( options, "stacking", null );
   const stackingReport = (stacking !== null) ? MLRStackingReport( stacking, (lattices.length > 0) ? lattices[0] : null ) : [];
   const out = {
      sources, lattices, allLattices: located.lattices, corrected, removal, mask, measurements, fieldMap, grid,
      report: sources.map( MLRSourceReport ), warnings, located, imageFlags: flags, stackingReport
   };
   // M11g (design 7.28): the retry's report, present only when it ran
   if ( located.retry !== undefined )
      out.retry = located.retry;
   // M11k (design 7.7, D172): the patterns refused for want of a source
   // (MLRNoSourceStatusLines(), MLRNoSourceReportLine())
   out.noSource = located.noSource || [];
   return out;
}

#define MLR_RINGS_BELOW 0.25   // D470: the hole (radii) under which the search lays filled discs

/*
 * D470 (design 7.113): whether options have a telescope without a hole, or with
 * a small one: the lattices are then looked for with filled discs, which a
 * bright nebula looks like too.
 */
function MLRPipelineFilled( options )
{
   return MLROption( options, "obstructionUnknown", false ) !== true && MLROption( options, "obstruction", 0 ) < MLR_RINGS_BELOW;
}

/*
 * D470: a second look for a detection with such options that found nothing:
 * with rings, as for a telescope that nobody named, whose edges stand out of the
 * nebula (R93: a refractor's H-alpha pattern at z 8.3, with filled discs not
 * found). The size of the hole is fitted then, and the pattern counts only when
 * it is the telescope's. MLRRunPipeline()'s result, or null.
 */
function MLRPipelineWithRings( channels, width, height, options )
{
   const r = MLRRunPipeline( channels, width, height, Object.assign( {}, options, { obstruction: 0, obstructionUnknown: true } ) );
   return (r.located !== null && r.located !== undefined && r.lattices.length > 0 && r.lattices.every( l => !(l.epsilon >= MLR_RINGS_BELOW) )) ? r : null;
}

#endif   // __MLRPipeline_js

// ----------------------------------------------------------------------------
// EOF MLRPipeline.js - Released 2027-01-01
