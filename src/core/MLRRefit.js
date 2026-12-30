// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRefit.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.29
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The held-geometry refit of design section 7.16 (milestone M9b):
 *
 *    result = MLRRefitHeld( target, reference, options )
 *
 * A geometry fitted by the pipeline is taken as given, and only what can
 * still differ is fitted: one translation per source, and the amplitudes.
 * The dialog's "Refit amplitudes" button uses it on the image the geometry
 * was fitted on (shift "none", amplitudes "classes"), and it is the seed of
 * the future batch over subs (another exposure of the same pattern).
 *
 * target     { channels (full resolution; the star is measured on them and
 *              the ghost is refitted on them), width, height, maps (the
 *              target's MLRMaps at the reference's fit factor), skyModels
 *              (optional: the sky without the lattices; refitted here),
 *              levels (optional saturation levels), flags (MLRImageFlags of
 *              design 7.1), meta ({ width, height, binning, filter,
 *              pierSide, orientation }) }
 * reference  { sources (of a pipeline result), haloStars (the located
 *              result's: the bright stars whose halos the fits removed),
 *              options (the pipeline options: the train and the ghost
 *              constants), flags, meta } — or a pipeline result itself,
 *              whose sources and located.haloStars are read
 * options    { shift: "auto" | "star" | "lattice" | "given" | "none",
 *              shiftGiven: [ dx, dy ], shiftBound (max( 64 px, 4 blocks )),
 *              amplitudes: "auto" | "classes" | "scale" | "hold",
 *              force (false), lengthScale (1), refitClassSigma (10),
 *              refitScaleMax (3), adjust (the caller's MLRAdjust: the
 *              solves are made at the adjusted geometry, and the new
 *              amplitudes go onto the unadjusted one, which the caller
 *              renders with the same adjust) }
 *
 * Returns the reference's sources moved and with new amplitudes, in the
 * shape MLRRunPipeline() returns, so that removal, layers, masks and the
 * report take it unchanged:
 *
 *    { sources, lattices (accepted), report, warnings, refit: [ MLRRefit
 *      per source ], status ("refitted" | "unchanged" | "refused"), flags }
 *
 *    MLRRefit { sourceId, shift: { dx, dy, sigma, from }, offsetMoved,
 *               mode, scale: [ per channel ], scaleSigma, status, flags }
 *
 * What is held (design 7.16): K, s, the radii, epsilon, the edge profile,
 * kappa, f, the gradients, the vane decision, the copies' displacements and
 * weights, the ghost radii and widths; detection and acceptance are not run
 * again (each lattice carries the reference's z and acceptance, marked
 * refit.zFrom "reference").
 *
 * Choices made where the design leaves room (reported with M9b):
 *
 * - classes: each accepted lattice is solved by MLRFitLattice() with the
 *   lattice as its exact initial state (holdInitial) and no refinement, on
 *   the region and masks of its own fit (lattice.fitInputs: the star, the
 *   ghost-edge bands, the channel mode and reference channel), on the
 *   target's maps less the other sources' lattices and the other bright
 *   stars' halos (MLRLocateWithoutHalos(), as the pipeline's star fits);
 *   the ghost by MLRFitGhost() holding the reference's components exactly
 *   (heldGhostFit: stages B and C of design 7.13 only), on the sky of the
 *   image without its lattices. On the image the reference was fitted on,
 *   that is the pipeline's own final solves, so identity holds bit for bit
 *   for a first lattice; a second lattice of a source is solved with the
 *   first subtracted at its new amplitudes (not bit for bit: the pipeline
 *   held it inside one fit).
 * - scale: one template per source and channel, the reference's lattice
 *   (every accepted lattice of the source, its class amplitudes in that
 *   channel) and its removed ghosts (their rim levels), rendered at the
 *   moved geometry on the fit grid, solved by signed least squares with the
 *   ring demeaning and the polynomial of design 7.6 (MLRLatticeSolveSystem()
 *   unconstrained, five biweight passes) on the lattice fit's region.
 * - star: MLRMeasureStar() about the reference source, within shiftBound;
 *   sigma 0.3 px (design 7.3), 1.5 px for a clipped core.
 * - lattice: Nelder-Mead on the two components of the shift, the class
 *   amplitudes solved at each trial (variable projection) on the 2 bF grid
 *   in the reference channel, weights from one robust solve at the start,
 *   at most 40 evaluations; sigma from the curvature of the RSS in units of
 *   its noise. Significant when the held solve at the start gives a summed
 *   amplitude of 5 sigma.
 * - auto amplitudes: classes when the held class solve of the reference
 *   channel gives a summed amplitude of at least refitClassSigma (10)
 *   sigma, else scale.
 *
 * Coordinates: full-resolution image pixels, centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRRefit_js
#define __MLRRefit_js

#include "MLRNumerics.js"
#include "MLRPipeline.js"

#define MLR_REFIT_SHIFT_BOUND_PX       64       // refitShiftBound: max( 64 px, 4 blocks )
#define MLR_REFIT_SHIFT_BOUND_BLOCKS   4
#define MLR_REFIT_LATTICE_EVALUATIONS  40       // the lattice shift: at most 40 evaluations
#define MLR_REFIT_SIGNIFICANT_SIGMA    5        // the lattice is significant in the target: 5 sigma
#define MLR_REFIT_CLASS_SIGMA          10       // refitClassSigma: classes at >= 10 sigma, else scale
#define MLR_REFIT_SCALE_MAX            3        // refitScaleMax
#define MLR_REFIT_DISAGREE_SIGMA       3        // star and lattice shifts more than 3 sigma apart
#define MLR_REFIT_STAR_SIGMA           0.3      // design 7.3: the point-symmetry centre
#define MLR_REFIT_CLIPPED_SIGMA        1.5      // a clipped core (design 7.3, R10)
#define MLR_REFIT_SCALE_PASSES         5        // biweight passes of the scale solve
#define MLR_REFIT_STAR_PRESENT_Z       10       // an unsaturated star: its core 10 robust sigmas above its ring

// ----------------------------------------------------------------------------
// Moving a reference
// ----------------------------------------------------------------------------

function MLRRefitCopyArray( a )
{
   if ( a === null || a === undefined )
      return a;
   return (typeof a.length === "number" && typeof a !== "string") ? Array.prototype.slice.call( a ) : a;
}

/*
 * A copy of a lattice moved by (dx, dy): its pattern centre and ladder axis
 * (the star it is drawn from), and the star of its fit inputs. Copies are
 * offsets from the first copy and move with it. The amplitudes are copied.
 */
function MLRRefitMoveLattice( L, dx, dy )
{
   const out = Object.assign( {}, L );
   out.patternCentre = Object.assign( {}, L.patternCentre, { x: L.patternCentre.x + dx, y: L.patternCentre.y + dy } );
   if ( L.star !== undefined && L.star !== null )
      out.star = Object.assign( {}, L.star, { x: L.star.x + dx, y: L.star.y + dy } );
   if ( L.axis !== undefined && L.axis !== null && L.axis.x === L.axis.x )
      out.axis = Object.assign( {}, L.axis, { x: L.axis.x + dx, y: L.axis.y + dy } );
   out.amplitudes = Float64Array.from( L.amplitudes );
   out.sigma = (L.sigma !== undefined) ? Float64Array.from( L.sigma ) : L.sigma;
   out.perChannel = L.perChannel.map( p => Object.assign( {}, p, { amplitudes: Float64Array.from( p.amplitudes ),
                                                                   sigma: (p.sigma !== undefined) ? Float64Array.from( p.sigma ) : p.sigma } ) );
   if ( L.copies !== undefined && L.copies !== null )
      out.copies = L.copies.map( c => Object.assign( {}, c ) );
   if ( L.fitInputs !== undefined && L.fitInputs !== null )
      out.fitInputs = Object.assign( {}, L.fitInputs, {
         star: Object.assign( {}, L.fitInputs.star, { x: L.fitInputs.star.x + dx, y: L.fitInputs.star.y + dy } ),
         ghostEdges: (L.fitInputs.ghostEdges || []).map( e => Object.assign( {}, e, { cx: e.cx + dx, cy: e.cy + dy } ) ) } );
   return out;
}

/*
 * A copy of a ghost moved by (dx, dy), with its held form (ghost.fit).
 */
function MLRRefitMoveGhost( g, dx, dy )
{
   const out = Object.assign( {}, g );
   out.centre = Object.assign( {}, g.centre, { x: g.centre.x + dx, y: g.centre.y + dy } );
   out.perChannel = g.perChannel.map( p => Object.assign( {}, p ) );
   if ( g.fit !== undefined && g.fit !== null )
      out.fit = Object.assign( {}, g.fit, { cx: g.fit.cx + dx, cy: g.fit.cy + dy,
                                            cand: Object.assign( {}, g.fit.cand, { cx: g.fit.cand.cx + dx, cy: g.fit.cand.cy + dy } ) } );
   return out;
}

/*
 * A copy of a source moved by (dx, dy): source, pattern centre, lattices,
 * ghosts, halo centre and the measured edges of design 7.5 together.
 */
function MLRRefitMoveSource( src, dx, dy )
{
   const out = Object.assign( {}, src );
   out.x = src.x + dx;
   out.y = src.y + dy;
   if ( src.patternCentre !== undefined && src.patternCentre !== null )
      out.patternCentre = Object.assign( {}, src.patternCentre, { x: src.patternCentre.x + dx, y: src.patternCentre.y + dy } );
   if ( src.sensor !== undefined && src.sensor !== null )
      out.sensor = { x: src.sensor.x + dx, y: src.sensor.y + dy };
   out.lattices = (src.lattices || []).map( L => MLRRefitMoveLattice( L, dx, dy ) );
   out.ghosts = (src.ghosts || []).map( g => MLRRefitMoveGhost( g, dx, dy ) );
   if ( src.halo !== undefined && src.halo !== null )
   {
      out.halo = Object.assign( {}, src.halo, { x: src.halo.x + dx, y: src.halo.y + dy } );
      if ( src.halo.centre !== undefined && src.halo.centre !== null )
         out.halo.centre = Object.assign( {}, src.halo.centre, { x: src.halo.centre.x + dx, y: src.halo.centre.y + dy } );
   }
   if ( src.ghost !== undefined && src.ghost !== null && src.ghost.edges !== undefined )
      out.ghost = Object.assign( {}, src.ghost, {
         edges: src.ghost.edges.map( e => Object.assign( {}, e, { cx: e.cx + dx, cy: e.cy + dy } ) ) } );
   if ( src.ghostFit !== undefined && src.ghostFit !== null )
      out.ghostFit = Object.assign( {}, src.ghostFit, {
         masked: (src.ghostFit.masked || []).map( m => Object.assign( {}, m, { cx: m.cx + dx, cy: m.cy + dy } ) ) } );
   return out;
}

/*
 * The geometry a held solve is made at when the caller has adjusted it
 * (design 7.14, the dialog's "Refit amplitudes"): MLRAdjustLattice() (the
 * nudges, disc and hole size, softening, distortion), the fit inputs moved
 * with the "all" nudge. The amplitudes solved there go back onto the
 * unadjusted lattice, which the caller renders with the same adjust.
 */
function MLRRefitAdjustedLattice( L, adjust, sourceId )
{
   if ( adjust === null || adjust === undefined )
      return L;
   // M10c: the reflections of the source, held in the basis (design 7.20:
   // the class amplitudes are solved for the reflections as the user set them)
   let reflections = null;
   if ( adjust.reflections !== undefined && adjust.reflections[sourceId] !== undefined )
      for ( const c of MLROrderClasses( (L.maxOrder > 0) ? L.maxOrder : 2 ) )
         for ( const [ m, k ] of c.orders )
         {
            const t = MLRAdjustReflectionTerms( MLRAdjustReflection( adjust, sourceId, MLRAdjustReflectionKey( L, m, k ) ) );
            if ( t !== null )
               (reflections = reflections || {})[m + "," + k] = t;
         }
   const A0 = MLRAdjustLattice( L, adjust, sourceId );
   const A = (reflections !== null) ? Object.assign( {}, A0, { reflections } ) : A0;
   if ( A === L )
      return L;
   const all = MLRAdjustNudge( adjust, sourceId, "all" );
   if ( (all[0] !== 0 || all[1] !== 0) && L.fitInputs !== undefined && L.fitInputs !== null )
      return Object.assign( {}, A, { fitInputs: MLRRefitMoveLattice( L, all[0], all[1] ).fitInputs } );
   return A;
}

/*
 * A source as its held solves see it under adjust: lattices adjusted, ghost
 * components moved by the "all" and "ghost" nudges.
 */
function MLRRefitAdjustedSource( src, adjust )
{
   if ( adjust === null || adjust === undefined )
      return src;
   const all = MLRAdjustNudge( adjust, src.id, "all" );
   const own = MLRAdjustNudge( adjust, src.id, "ghost" );
   const gx = all[0] + own[0];
   const gy = all[1] + own[1];
   const out = Object.assign( {}, src, { lattices: src.lattices.map( L => MLRRefitAdjustedLattice( L, adjust, src.id ) ) } );
   if ( gx !== 0 || gy !== 0 )
      out.ghosts = (src.ghosts || []).map( g => MLRRefitMoveGhost( g, gx, gy ) );
   return out;
}

// ----------------------------------------------------------------------------
// Validity (design 7.16)
// ----------------------------------------------------------------------------

/*
 * The reasons the reference geometry does not hold in the target's sensor
 * frame: another frame size, binning, filter or pier side (orientation), or
 * a target registered to another image (or warped). Empty when it holds.
 */
function MLRRefitMismatches( target, reference )
{
   const out = [];
   const tm = target.meta || {};
   const rm = reference.meta || {};
   const width = (tm.width > 0) ? tm.width : target.width;
   const height = (tm.height > 0) ? tm.height : target.height;
   if ( rm.width > 0 && rm.height > 0 && (rm.width !== width || rm.height !== height) )
      out.push( "frame size " + width + "x" + height + " against " + rm.width + "x" + rm.height );
   if ( tm.binning > 0 && rm.binning > 0 && tm.binning !== rm.binning )
      out.push( "binning " + tm.binning + " against " + rm.binning );
   if ( typeof tm.filter === "string" && typeof rm.filter === "string" && tm.filter.length > 0 && rm.filter.length > 0 &&
        tm.filter.trim().toLowerCase() !== rm.filter.trim().toLowerCase() )
      out.push( "filter " + tm.filter + " against " + rm.filter );
   for ( const key of [ "pierSide", "orientation" ] )
      if ( tm[key] !== undefined && tm[key] !== null && rm[key] !== undefined && rm[key] !== null && tm[key] !== rm[key] )
         out.push( key + " " + tm[key] + " against " + rm[key] );
   const tf = target.flags || {};
   if ( tf.registered === true )
      out.push( "the target is registered to another image" );
   if ( tf.warped === true )
      out.push( "the target is registered non-rigidly" );
   return out;
}

// ----------------------------------------------------------------------------
// The data of a source's solves
// ----------------------------------------------------------------------------

/*
 * The fit options of a held lattice solve (MLRFitLattice()): the train from
 * the reference's options, the lattice's own fit inputs, the exact initial
 * state and no refinement.
 */
function MLRRefitLatticeOptions( L, trainOptions, extra )
{
   const fi = L.fitInputs || {};
   const star = (fi.star !== undefined) ? fi.star : { x: L.star.x, y: L.star.y, rCore: (L.star.rCore || 0) };
   const o = {
      focalRatio: MLROption( trainOptions, "focalRatio", 0 ),
      obstruction: MLROption( trainOptions, "obstruction", 0 ),
      pitchUm: MLROption( trainOptions, "pitchUm", 0 ),
      star: { x: star.x, y: star.y, rCore: star.rCore || 0 },
      ghostEdges: fi.ghostEdges || [],
      referenceChannel: (fi.referenceChannel >= 0) ? fi.referenceChannel : -1,
      channelMode: fi.channelMode || "auto",
      maskStreaks: fi.maskStreaks !== false,
      initial: L, holdInitial: true, maxEvaluations: 0, maxLattices: 1, seeds: [], aliasTest: false,
      fitDistortion: false,
      // M11t (design 7.37): the acceptance is the reference's, never run
      // again (7.16), so the colour rules are off (their seven robust
      // solves would only cost time, and a refused solve would change the
      // reference channel's derived amplitudes); nor D360's evidence
      nullOwnWeights: false, needChannel: false, reflectionEvidence: false
   };
   if ( L.sFixed )
      o.s = L.s;
   const sImg = MLROption( trainOptions, "sImgUm", 0 );
   if ( sImg > 0 )
      o.sImgUm = sImg;
   else
      o.kRange = [ 0.5*L.K, 2*L.K ];
   const vanes = MLROption( trainOptions, "vanes", null );
   if ( vanes !== null )
      o.vanes = vanes;
   const extraFit = MLROption( trainOptions, "fitOptions", null );
   if ( extraFit !== null )
      for ( const key of [ "obstructionFromProfile", "band", "bandShape", "exclude", "exclusion", "edgeWidth" ] )
         if ( extraFit[key] !== undefined )
            o[key] = extraFit[key];
   // M11g (design 7.28): the areas the lattice was found with, and the disc
   // size it was found at when the focal ratio is unknown
   if ( fi.exclusion !== undefined )
      o.exclusion = fi.exclusion;
   if ( L.discSizeAssumed > 0 && !(o.focalRatio > 0) )
   {
      o.focalRatio = 1/(2*L.discSizeAssumed);
      o.discSizeAssumed = L.discSizeAssumed;
   }
   // M11h (D147): a lattice fitted with the sky under each reflection keeps it
   if ( L.discSky === true )
      o.discSky = true;
   return Object.assign( o, extra || {} );
}

/*
 * The working maps of a source: the target's maps less the accepted
 * lattices of the other sources (at the amplitudes given) and, as the
 * pipeline's star fits did, the halos of the other bright stars.
 */
function MLRRefitWorkMaps( target, sources, index, haloStars, haloModels )
{
   const work = MLRLocateCopyMaps( target.maps );
   for ( let k = 0; k < sources.length; ++k )
      if ( k !== index )
         MLRLocateAddLattices( work, sources[k].lattices, -1 );
   if ( haloModels.length > 0 )
   {
      const src = sources[index];
      let own = -1;
      for ( let k = 0; k < haloStars.length; ++k )
         if ( Math.hypot( haloStars[k].x - src.x, haloStars[k].y - src.y ) <= 2*target.maps.factor + 6 )
            own = k;
      const w = MLRLocateWithoutHalos( work, haloModels, own );
      if ( w !== null )
         return w;
   }
   return work;
}

/*
 * The held class solve of one lattice (MLRFitLattice() with holdInitial and
 * no refinement) on maps. Returns the solved lattice, or null.
 */
function MLRRefitSolveLattice( maps, L, trainOptions )
{
   const r = MLRFitLattice( maps, MLRRefitLatticeOptions( L, trainOptions ) );
   return (r.lattices.length > 0) ? r.lattices[0] : null;
}

/*
 * A lattice with the class amplitudes of a held solve and everything else,
 * acceptance included, of the reference (design 7.16: never re-run). D341: a
 * group the solve does not see, whose brightness its edges gave (byEdges),
 * keeps that.
 */
function MLRRefitTakeAmplitudes( ref, solved )
{
   const out = Object.assign( {}, ref );
   const Kept = ( now, was ) =>
   {
      const list = Float64Array.from( now );
      for ( const q of (ref.byEdges || []) )
      {
         const at = q.cls.split( "," ).map( Number );
         const j = MLRClassIndex( at[0], at[1] );
         if ( was !== undefined && was !== null && j < list.length )
            list[j] = was[j];
      }
      return list;
   };
   out.amplitudes = Kept( solved.amplitudes, ref.amplitudes );
   out.sigma = Kept( solved.sigma, ref.sigma );
   out.sumZ = solved.sumZ;
   out.score = solved.score;
   out.perChannel = ref.perChannel.map( ( p, k ) =>
   {
      const s = solved.perChannel.find( q => q.channel === p.channel ) || solved.perChannel[k];
      return Object.assign( {}, p, { amplitudes: Kept( s.amplitudes, p.amplitudes ), sigma: Kept( s.sigma, p.sigma ),
                                     sum: s.sum, sumSigma: s.sumSigma, z: s.z, refitZ: s.z } );
   } );
   out.refit = { zFrom: "reference", mode: "classes" };
   return out;
}

// ----------------------------------------------------------------------------
// The translation (design 7.16)
// ----------------------------------------------------------------------------

/*
 * True when a star is where MLRMeasureStar() put it: a saturated core, or
 * the channel sum within max( 2, rCore ) of it at least
 * MLR_REFIT_STAR_PRESENT_Z robust sigmas above the median of the ring from
 * 3 to 6 core radii (MLRMeasureStar() always returns the brightest pixel of
 * its search box, star or not).
 */
function MLRRefitStarPresent( channels, width, height, m )
{
   if ( m.isSaturated )
      return true;
   const r0 = Math.max( 2, m.rCore || 0 );
   const r1 = 3*r0;
   const r2 = 6*r0;
   let peak = -Infinity;
   const ring = [];
   const x0 = Math.max( 0, Math.floor( m.x - r2 ) );
   const x1 = Math.min( width - 1, Math.ceil( m.x + r2 ) );
   const y0 = Math.max( 0, Math.floor( m.y - r2 ) );
   const y1 = Math.min( height - 1, Math.ceil( m.y + r2 ) );
   for ( let y = y0; y <= y1; ++y )
      for ( let x = x0; x <= x1; ++x )
      {
         const r = Math.hypot( x - m.x, y - m.y );
         let v = 0;
         for ( let c = 0; c < channels.length; ++c )
            v += channels[c][y*width + x];
         if ( r <= r0 )
            peak = Math.max( peak, v );
         else if ( r >= r1 && r <= r2 )
            ring.push( v );
      }
   if ( ring.length < 16 || !(peak > -Infinity) )
      return false;
   const med = MLRMedian( ring );
   const sig = MLRMADSigma( ring );
   return sig > 0 && peak - med >= MLR_REFIT_STAR_PRESENT_Z*sig;
}

/*
 * The star's displacement: MLRMeasureStar() about the reference source.
 * Returns { dx, dy, sigma, from: "star" } or null.
 */
function MLRRefitStarShift( target, src, bound, levels )
{
   if ( src.method !== "star" || !(src.x === src.x) || !(src.y === src.y) )
      return null;
   const x0 = Math.round( src.x );
   const y0 = Math.round( src.y );
   if ( x0 < 0 || y0 < 0 || x0 >= target.width || y0 >= target.height )
      return null;
   const m = MLRMeasureStar( target.channels, target.width, target.height, x0, y0,
                             { levels, searchRadius: Math.max( 4, bound ) } );
   if ( !(m.x === m.x) || !(m.y === m.y) || !MLRRefitStarPresent( target.channels, target.width, target.height, m ) )
      return null;
   const dx = m.x - src.x;
   const dy = m.y - src.y;
   if ( Math.hypot( dx, dy ) > bound )
      return null;
   const clipped = m.plateau === true || src.clipped === true;
   return { dx, dy, sigma: clipped ? MLR_REFIT_CLIPPED_SIGMA : MLR_REFIT_STAR_SIGMA, from: "star", star: m };
}

/*
 * The lattice's displacement: Nelder-Mead on (dx, dy) about start, the
 * class amplitudes solved at each trial (variable projection) on the 2 bF
 * grid of the reference channel, at most maxEvaluations (40) in all. The
 * ring demeaning is about the source, so the system (rings, robust weights)
 * is built about the start and, after a first round with half the budget,
 * again about where that round ended (choice made in M9b: a source that
 * moved by a few blocks leaves its halo off the rings of the old position,
 * and its slope pulled the shift by a sixth of the move on window). sigma
 * from the curvature of the RSS in units of its noise, at least a tenth of
 * a 2 bF block (the curvature alone ignores correlated residuals).
 * Returns { dx, dy, sigma, from: "lattice", significant, sumZ, evaluations }.
 */
function MLRRefitLatticeShift( work, L, trainOptions, start, bound, maxEvaluations )
{
   const opts = MLRRefitLatticeOptions( L, trainOptions );
   const f = work.factor;
   const fitGrid = MLRLatticeNewGrid( work.fullWidth, work.fullHeight, f );
   const base = MLRLatticeToState( L );
   const State = ( dx, dy ) => Object.assign( {}, base, { cx: base.cx + dx, cy: base.cy + dy, sx: base.sx + dx, sy: base.sy + dy } );
   const budget = (maxEvaluations > 0) ? maxEvaluations : MLR_REFIT_LATTICE_EVALUATIONS;
   let evaluations = 0;
   // the system of a round, about the source moved by (ax, ay)
   function System( ax, ay )
   {
      const problem = { fullWidth: work.fullWidth, fullHeight: work.fullHeight,
                        star: { x: opts.star.x + ax, y: opts.star.y + ay, rCore: opts.star.rCore }, edgeWidth: L.edgeWidth || 0 };
      if ( L.discSky === true )
         problem.discSky = true;
      const region = MLRLatticeRegionWeights( problem, fitGrid, { ghostEdges: (opts.ghostEdges || []).map( e =>
         Object.assign( {}, e, { cx: e.cx + ax, cy: e.cy + ay } ) ), exclude: opts.exclude || null,
                                                                       exclusion: opts.exclusion || null } );
      const channels = MLRLatticeChannelData( work, problem, region, {} );
      const ref = (opts.referenceChannel >= 0 && opts.referenceChannel < channels.length) ? opts.referenceChannel : 0;
      const level = MLRLatticeLevel( problem, 2*f );
      const image = MLRLatticeReduce( channels[ref].mean, channels[ref].wMean, fitGrid, level.grid );
      const robust = MLRLatticeRobustSolve( level, image.values, image.weights, MLRLatticeBasis( level, State( ax, ay ), problem ).images );
      const sumZ = (robust.solution.sumSigma > 0 && robust.solution.sumSigma < Infinity) ?
                   Array.prototype.reduce.call( robust.solution.x, ( a, v ) => a + v, 0 )/robust.solution.sumSigma : 0;
      const Rss = ( dx, dy ) =>
      {
         ++evaluations;
         if ( Math.hypot( dx, dy ) > bound )
            return Infinity;
         return MLRLatticeSolveSystem( robust.sys, MLRLatticeBasis( level, State( dx, dy ), problem ).images,
                                       { covariance: false } ).rss;
      };
      return { problem, level, sys: robust.sys, sumZ, Rss };
   }
   const step = 0.5*f;
   function Round( sys, x0, y0, allowed )
   {
      if ( allowed < 4 )
         return { dx: x0, dy: y0 };
      const nm = MLRNelderMeadMinimize( u => sys.Rss( x0 + u[0]*step, y0 + u[1]*step ), new Float64Array( 2 ),
                                        { step: 1, maxEvaluations: allowed, fTolerance: 1e-10, xTolerance: 1e-3 } );
      return { dx: x0 + nm.x[0]*step, dy: y0 + nm.x[1]*step };
   }
   const sys1 = System( start.dx, start.dy );
   const significant = sys1.sumZ >= MLR_REFIT_SIGNIFICANT_SIGMA;
   if ( !significant )
      return { dx: start.dx, dy: start.dy, sigma: Infinity, from: "lattice", significant, sumZ: sys1.sumZ, evaluations: 0 };
   const r1 = Round( sys1, start.dx, start.dy, Math.round( budget/2 ) );
   const sys2 = System( r1.dx, r1.dy );
   const r2 = Round( sys2, r1.dx, r1.dy, budget - evaluations );
   const dx = r2.dx;
   const dy = r2.dy;
   // the uncertainty from the curvature of the RSS, in units of the noise
   // (s2 = RSS/dof of the solve at the optimum); not counted in the budget
   const counted = evaluations;
   const r0 = sys2.Rss( dx, dy );
   const s2 = r0/Math.max( 1, sys2.sys.sumW - 2 );
   const h = 0.5*f;
   const cxx = (sys2.Rss( dx + h, dy ) - 2*r0 + sys2.Rss( dx - h, dy ))/(h*h);
   const cyy = (sys2.Rss( dx, dy + h ) - 2*r0 + sys2.Rss( dx, dy - h ))/(h*h);
   const sx = (cxx > 0) ? Math.sqrt( 2*s2/cxx ) : Infinity;
   const sy = (cyy > 0) ? Math.sqrt( 2*s2/cyy ) : Infinity;
   const sigma = Math.max( Math.sqrt( 0.5*(sx*sx + sy*sy) ), 0.1*2*f );
   return { dx, dy, sigma, from: "lattice", significant, sumZ: sys2.sumZ, evaluations: counted };
}

// ----------------------------------------------------------------------------
// The scale mode (design 7.16)
// ----------------------------------------------------------------------------

/*
 * One signed scale per channel for a source: its reference model (every
 * accepted lattice at its class amplitudes of that channel, and every
 * removed ghost at its rim level) as one template column, with the ring
 * demeaning and the polynomial of design 7.6, on the region of its first
 * lattice's fit. A channel without an accepted lattice channel (a ghost
 * seen in every channel, a lattice in one: the Sirius ghost in G and B)
 * takes the scale of the lattice's reference channel: the ring demeaning
 * about the source projects a nearly concentric ghost almost out, and the
 * brightness of one exposure against another is a property of the source
 * (choice made in M9b; flagged scaleFromReference). Returns { scale:
 * [ c ], sigma: [ c ], borrowed: [ c ] }.
 */
function MLRRefitScale( work, src, trainOptions )
{
   const nc = work.channels;
   const L0 = src.lattices.find( L => L.accepted || L.forced );
   const opts = MLRRefitLatticeOptions( L0, trainOptions );
   const f = work.factor;
   const problem = { fullWidth: work.fullWidth, fullHeight: work.fullHeight, star: opts.star, edgeWidth: L0.edgeWidth || 0 };
   const fitGrid = MLRLatticeNewGrid( work.fullWidth, work.fullHeight, f );
   const region = MLRLatticeRegionWeights( problem, fitGrid, { ghostEdges: [], exclude: opts.exclude || null,
                                                              exclusion: opts.exclusion || null } );
   const channels = MLRLatticeChannelData( work, problem, region, {} );
   const level = MLRLatticeLevel( problem, f );
   const scale = new Float64Array( nc ).fill( 1 );
   const sigma = new Float64Array( nc ).fill( Infinity );
   const hasLattice = new Uint8Array( nc );
   for ( let c = 0; c < nc; ++c )
   {
      const acc = new Map();
      // M11h (D147): the patches of the lattices fitted with the sky under
      // each reflection, for the template's solve
      const patches = [];
      for ( const L of src.lattices )
      {
         if ( !(L.accepted || L.forced) )
            continue;
         const pc = L.perChannel.find( p => p.channel === c );
         if ( pc === undefined || !MLRLatticeChannelUsed( L, pc ) )
            continue;
         const own = { edgeWidth: L.edgeWidth || 0 };
         if ( L.discSky === true )
            own.discSky = true;
         const basis = MLRLatticeBasis( level, MLRLatticeToState( L ), Object.assign( {}, problem, own ) );
         if ( basis.images.discSky !== undefined )
            for ( const p of basis.images.discSky.patches )
               patches.push( p );
         const t = MLRLatticeTemplate( basis.images, pc.amplitudes );
         if ( t.index.length > 0 )
            hasLattice[c] = 1;
         for ( let p = 0; p < t.index.length; ++p )
            acc.set( t.index[p], (acc.get( t.index[p] ) || 0) + t.value[p] );
      }
      for ( const g of (src.ghosts || []) )
      {
         if ( !(g.accepted || g.forced) || g.enabled === false )
            continue;
         const pg = g.perChannel[c];
         if ( pg === undefined || !(pg.amplitude > 0) )
            continue;
         const img = MLRRenderGhostDisc( level.grid.tile, { cx: g.centre.x, cy: g.centre.y, R: pg.radius, edgeWidth: pg.edgeWidth,
                                                            epsilon: g.epsilon || 0, vanes: g.vanes || null,
                                                            gradient: g.gradient || 0 }, {} );
         for ( let q = 0; q < img.length; ++q )
            if ( img[q] !== 0 )
               acc.set( q, (acc.get( q ) || 0) + pg.amplitude*img[q] );
      }
      if ( acc.size === 0 || !hasLattice[c] )
         continue;
      const keys = Array.from( acc.keys() ).sort( ( a, b ) => a - b );
      const template = { index: Int32Array.from( keys ), value: Float32Array.from( keys.map( q => acc.get( q ) ) ) };
      const columns = [ template ];
      if ( patches.length > 0 )
         columns.discSky = { patches, minBlocks: MLR_DISC_SKY_MIN_BLOCKS };
      const rob = MLRLatticeRobustSolve( level, channels[c].mean, channels[c].wMean, columns, MLR_REFIT_SCALE_PASSES );
      const sol = MLRLatticeSolveSystem( rob.sys, columns, { unconstrained: true } );
      scale[c] = sol.x[0];
      sigma[c] = sol.sigma[0];
   }
   const ref = Math.min( nc - 1, Math.max( 0, (opts.referenceChannel >= 0) ? opts.referenceChannel : 0 ) );
   const borrowed = new Uint8Array( nc );
   for ( let c = 0; c < nc; ++c )
      if ( !hasLattice[c] && hasLattice[ref] )
      {
         scale[c] = scale[ref];
         sigma[c] = sigma[ref];
         borrowed[c] = 1;
      }
   return { scale, sigma, borrowed };
}

/*
 * A source with every accepted lattice's class amplitudes and every removed
 * ghost's rim level multiplied by the channel's scale.
 */
function MLRRefitApplyScale( src, scale )
{
   const out = Object.assign( {}, src );
   out.lattices = src.lattices.map( L =>
   {
      const M = Object.assign( {}, L );
      const ref = (L.fitInputs !== undefined && L.fitInputs.referenceChannel >= 0) ? L.fitInputs.referenceChannel : 0;
      M.amplitudes = Float64Array.from( L.amplitudes, a => a*scale[Math.min( ref, scale.length - 1 )] );
      M.perChannel = L.perChannel.map( p => Object.assign( {}, p, {
         amplitudes: Float64Array.from( p.amplitudes, a => a*scale[Math.min( p.channel, scale.length - 1 )] ) } ) );
      M.refit = { zFrom: "reference", mode: "scale" };
      return M;
   } );
   out.ghosts = (src.ghosts || []).map( g => Object.assign( {}, g, {
      perChannel: g.perChannel.map( ( p, c ) => Object.assign( {}, p, { amplitude: p.amplitude*scale[Math.min( c, scale.length - 1 )] } ) )
   } ) );
   return out;
}

// ----------------------------------------------------------------------------
// The ghost with the geometry held
// ----------------------------------------------------------------------------

/*
 * The rim levels and interiors of a source's ghosts with every component
 * held (design 7.13 stages B and C; MLRFitGhost() with heldGhostFit), and
 * the smooth model of the floor. A ghost keeps its selection and acceptance
 * (design 7.16); a removed channel takes the new rim level. Returns the
 * source with new ghosts and halo.
 */
function MLRRefitGhosts( target, src, skyModels, levels, ghostOptions, keep )
{
   const ghosts = src.ghosts || [];
   const keptGhosts = (keep !== undefined && keep !== null) ? (keep.ghosts || []) : ghosts;
   const held = ghosts.filter( g => g.fit !== undefined && g.fit !== null && g.fit.keptIndex >= 0 )
                      .sort( ( a, b ) => a.fit.keptIndex - b.fit.keptIndex );
   if ( held.length === 0 )
      return src;
   const masked = (src.ghostFit !== undefined && src.ghostFit !== null) ? (src.ghostFit.masked || []) : [];
   const gf = MLRFitGhost( target.channels, target.width, target.height, src, Object.assign( {}, ghostOptions || {}, {
      skyModels, levels, heldGhostFit: { components: held.map( g => g.fit ), masked } } ) );
   const out = Object.assign( {}, (keep !== undefined && keep !== null) ? keep : src );
   out.ghosts = keptGhosts.map( ( g, j ) =>
   {
      const k = held.indexOf( ghosts[j] );
      if ( k < 0 || k >= gf.ghosts.length )
         return g;
      const n = gf.ghosts[k];
      const ng = Object.assign( {}, g );
      ng.gradient = n.gradient;
      ng.perChannel = g.perChannel.map( ( p, c ) =>
      {
         const q = n.perChannel[c];
         const level = (p.amplitude > 0 && q.edgeStep > 0) ? q.edgeStep/(1 + n.gradient/2) : 0;
         return Object.assign( {}, p, { amplitude: level, sigma: q.sigma, edgeStep: q.edgeStep, edgeSigma: q.edgeSigma,
                                        edgeZ: q.edgeZ, holeStep: q.holeStep, holeZ: q.holeZ } );
      } );
      ng.refit = { zFrom: "reference", mode: "classes", tests: n.tests };
      return ng;
   } );
   if ( gf.halo !== null && gf.halo !== undefined )
      out.halo = gf.halo;
   return out;
}

// ----------------------------------------------------------------------------
// Entry point
// ----------------------------------------------------------------------------

/*
 * The held-geometry refit of design 7.16 (see the file header).
 */
/*
 * M11a (design 7.23, D71): what a Refit amplitudes was made for: the adjust
 * without the two amounts, the source nudges and the amplitudes value; and
 * without the background floor (M11f, D130: the refit reads the model).
 */
function MLRRefitKey( adjust )
{
   let f = JSON.parse( MLRAdjustToJSON( MLRAdjustWithoutFloor( adjust ) ) );
   // D296, D300: the solve draws every reflection as one donut, without the
   // stacked ones' blur
   delete f.stacks;
   // D342: nor does it draw those added by hand
   delete f.places;
   delete f.colours;
   let blurred = false;
   for ( const id of Object.keys( f.reflections || {} ) )
      for ( const key of Object.keys( f.reflections[id] ) )
         if ( f.reflections[id][key].blur !== undefined )
         {
            delete f.reflections[id][key].blur;
            blurred = true;
         }
   if ( blurred )
      f = JSON.parse( MLRAdjustToJSON( MLRNewAdjust( f ) ) );
   delete f.latticeAmount;
   delete f.ghostAmount;
   delete f.amplitudes;
   for ( const id of Object.keys( f.nudges || {} ) )
      delete f.nudges[id].source;
   return JSON.stringify( f );
}

/*
 * M11a (D71): Refit amplitudes as a control: the held solve of design 7.16
 * on the result (MLRRefitHeld( shift "none", amplitudes "classes" )) at the
 * geometry the adjust draws; the result takes the refitted sources and
 * lattices, and result.refitKey what it was made for. The dialog's button
 * and the session (a rebuild, a replay) call it. Returns MLRRefitHeld()'s
 * result.
 */
function MLRRefitApply( channels, width, height, result, adjust, options )
{
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   const target = { channels, width, height, maps: result.located.maps, flags };
   const reference = { sources: result.sources, haloStars: result.located.haloStars || [], options: options || {}, flags };
   const a = MLRNewAdjust( adjust || {} );
   const rr = MLRRefitHeld( target, reference, { shift: "none", amplitudes: "classes", adjust: JSON.parse( MLRAdjustToJSON( a ) ) } );
   if ( rr.status !== "refused" )
   {
      result.sources = rr.sources;
      result.lattices = rr.lattices;
      result.report = rr.report;
      result.refitKey = MLRRefitKey( a );
   }
   return rr;
}

/*
 * D392 (design 7.84): the patterns of a result measured again on other
 * channels of the same image (less a nebula that was worked out anew) and
 * their maps: every place and shape stays, the light of the reflections and
 * of the ghosts, the interiors and the sky models are made anew. The result
 * changes in place. Returns { ok, light: [ per removed lattice: its light over
 * what it was ] }; not ok, and nothing changed, where the light would be less
 * than half of what it was or more than twice as much: then the two do not
 * belong together.
 */
function MLRMeasureAgain( channels, width, height, result, maps, options )
{
   const located = result.located;
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   // (the same image: whatever its flags say of its registration)
   const r = MLRRefitHeld( { channels, width, height, maps, flags: null },
                           { sources: result.sources, haloStars: located.haloStars || [], options: options || {}, flags: null },
                           { shift: "none", amplitudes: "classes", adjust: JSON.parse( MLRAdjustToJSON( MLRNewAdjust( {} ) ) ) } );
   const Light = L => L.amplitudes.reduce( ( s, v ) => s + v, 0 );
   const pairs = [];
   result.sources.forEach( ( s, k ) => s.lattices.forEach( ( L, j ) =>
   {
      if ( L.accepted || L.forced )
         pairs.push( [ L, r.sources[k].lattices[j] ] );
   } ) );
   const light = pairs.map( ( [ L, M ] ) => Light( M )/Light( L ) );
   if ( r.status !== "refitted" || light.length === 0 || !light.every( v => v > 0.5 && v < 2 ) )
      return { ok: false, light };
   for ( const [ L, M ] of pairs )
      for ( const key of [ "amplitudes", "sigma", "sumZ", "score", "perChannel" ] )
         L[key] = M[key];
   result.sources.forEach( ( s, k ) =>
   {
      const n = r.sources[k];
      (n.ghosts || []).forEach( ( g, j ) =>
      {
         s.ghosts[j].gradient = g.gradient;
         s.ghosts[j].perChannel = g.perChannel;
      } );
      if ( n.halo !== undefined )
         s.halo = n.halo;
   } );
   const lattices = pairs.map( p => p[0] );
   located.maps = maps;
   located.work = MLRLocateCopyMaps( maps );
   MLRLocateAddLattices( located.work, lattices, -1 );
   located.skyModels = MLRLocateSkyModels( located.work );
   MLRPipelineClearInteriors( result.sources, lattices );
   if ( MLROption( options, "sourceMode", "m9b" ) !== "m9" )
      MLRPipelineFitInteriors( located, result.sources, lattices, flags, options );
   result.report = result.sources.map( MLRSourceReport );
   return { ok: true, light };
}

function MLRRefitHeld( target, reference, options )
{
   const sourcesIn = (reference.sources !== undefined) ? reference.sources : [];
   const located = (reference.located !== undefined && reference.located !== null) ? reference.located : null;
   const haloStars = (reference.haloStars !== undefined) ? reference.haloStars :
                     ((located !== null && located.haloStars !== undefined) ? located.haloStars : []);
   const trainOptions = (reference.options !== undefined && reference.options !== null) ? reference.options : {};
   const shiftMode = MLROption( options, "shift", "auto" );
   const ampMode = MLROption( options, "amplitudes", "auto" );
   const adjustOption = MLROption( options, "adjust", null );
   const adjust = (adjustOption !== null) ? MLRNewAdjust( adjustOption ) : null;
   const force = MLROption( options, "force", false );
   const ls = MLROption( options, "lengthScale", MLROption( trainOptions, "lengthScale", 1 ) );
   const classSigma = MLROption( options, "refitClassSigma", MLR_REFIT_CLASS_SIGMA );
   const scaleMax = MLROption( options, "refitScaleMax", MLR_REFIT_SCALE_MAX );
   const f = target.maps.factor;
   const bound = MLROption( options, "shiftBound", Math.max( MLR_REFIT_SHIFT_BOUND_PX/ls, MLR_REFIT_SHIFT_BOUND_BLOCKS*f ) );
   const nc = target.maps.channels;
   const levels = (target.levels !== undefined && target.levels !== null) ? target.levels :
                  MLRSaturationLevels( target.channels, {} ).levels;
   const warnings = [];
   const flags = [];

   // validity (design 7.16)
   const mismatches = MLRRefitMismatches( target, reference );
   if ( mismatches.length > 0 && !force )
   {
      const refit = sourcesIn.map( s => ( { sourceId: s.id, shift: { dx: 0, dy: 0, sigma: 0, from: "none" }, offsetMoved: null,
                                            mode: "hold", scale: new Float64Array( nc ).fill( 1 ), scaleSigma: new Float64Array( nc ),
                                            status: "unchanged", flags: [ "refused" ].concat( mismatches ) } ) );
      return { sources: sourcesIn, lattices: [].concat( ...sourcesIn.map( s => s.lattices.filter( L => L.accepted ) ) ),
               report: sourcesIn.map( MLRSourceReport ), warnings: [ "refit refused: " + mismatches.join( "; " ) ],
               refit, status: "refused", flags: [ "refused" ].concat( mismatches ) };
   }
   if ( mismatches.length > 0 )
      flags.push( "forced" );

   // the translations, one per source
   const shifts = [];
   for ( let k = 0; k < sourcesIn.length; ++k )
   {
      const src = sourcesIn[k];
      const flagsK = [];
      let shift = { dx: 0, dy: 0, sigma: 0, from: "none" };
      let offsetMoved = null;
      const L0 = src.lattices.find( L => L.accepted || L.forced );
      if ( shiftMode === "given" )
      {
         const g = MLROption( options, "shiftGiven", [ 0, 0 ] );
         shift = { dx: g[0], dy: g[1], sigma: 0, from: "given" };
      }
      else if ( shiftMode === "star" || shiftMode === "auto" || shiftMode === "lattice" )
      {
         const star = (shiftMode !== "lattice") ? MLRRefitStarShift( target, src, bound, levels ) : null;
         let lat = null;
         if ( (shiftMode === "lattice" || shiftMode === "auto") && L0 !== undefined )
         {
            const work = MLRRefitWorkMaps( target, sourcesIn, k, haloStars, [] );
            lat = MLRRefitLatticeShift( work, MLRRefitAdjustedLattice( L0, adjust, src.id ), trainOptions,
                                        (star !== null) ? star : { dx: 0, dy: 0 }, bound,
                                        MLROption( options, "refitLatticeEvaluations", MLR_REFIT_LATTICE_EVALUATIONS ) );
            if ( !lat.significant )
               lat = null;
         }
         if ( star !== null && lat !== null )
         {
            const d = Math.hypot( lat.dx - star.dx, lat.dy - star.dy );
            const s = Math.hypot( lat.sigma, star.sigma );
            if ( d > MLR_REFIT_DISAGREE_SIGMA*s )
            {
               shift = { dx: lat.dx, dy: lat.dy, sigma: lat.sigma, from: "lattice" };
               offsetMoved = [ lat.dx - star.dx, lat.dy - star.dy ];
            }
            else
               shift = { dx: star.dx, dy: star.dy, sigma: star.sigma, from: "star" };
         }
         else if ( star !== null )
            shift = { dx: star.dx, dy: star.dy, sigma: star.sigma, from: "star" };
         else if ( lat !== null )
            shift = { dx: lat.dx, dy: lat.dy, sigma: lat.sigma, from: "lattice" };
         else
         {
            shift = { dx: 0, dy: 0, sigma: Infinity, from: "none" };
            flagsK.push( "shiftNotMeasured" );
         }
         if ( shiftMode === "star" && star === null && !flagsK.includes( "shiftNotMeasured" ) )
            flagsK.push( "shiftNotMeasured" );
      }
      shifts.push( { shift, offsetMoved, flags: flagsK } );
   }

   // the sources moved; a source whose shift could not be measured stays
   // as it was and is not refitted
   const moved = sourcesIn.map( ( s, k ) => shifts[k].flags.includes( "shiftNotMeasured" ) ? s :
                                            MLRRefitMoveSource( s, shifts[k].shift.dx, shifts[k].shift.dy ) );
   const haloStarsMoved = haloStars.map( h =>
   {
      // the other bright stars move with the dither: the shift of the source
      // they belong to, else that of the first source
      let d = (shifts.length > 0) ? shifts[0].shift : { dx: 0, dy: 0 };
      for ( let k = 0; k < sourcesIn.length; ++k )
         if ( Math.hypot( h.x - sourcesIn[k].x, h.y - sourcesIn[k].y ) <= 2*f + 6 )
            d = shifts[k].shift;
      const dx = (d.dx === d.dx) ? d.dx : 0;
      const dy = (d.dy === d.dy) ? d.dy : 0;
      return { x: h.x + dx, y: h.y + dy, rCore: h.rCore };
   } );
   const haloModels = (haloStarsMoved.length >= 2) ?
                      MLRLocateHaloModels( target.maps, haloStarsMoved, MLRLocateSkyModels( target.maps ) ) : [];

   // the amplitudes
   const out = moved.slice();
   const refit = [];
   for ( let k = 0; k < out.length; ++k )
   {
      const sh = shifts[k];
      const rec = { sourceId: out[k].id, shift: sh.shift, offsetMoved: sh.offsetMoved, mode: "hold",
                    scale: new Float64Array( nc ).fill( 1 ), scaleSigma: new Float64Array( nc ), status: "refitted",
                    flags: sh.flags.slice() };
      refit.push( rec );
      if ( sh.flags.includes( "shiftNotMeasured" ) )
      {
         rec.status = "unchanged";
         continue;
      }
      const accepted = out[k].lattices.filter( L => L.accepted || L.forced );
      if ( accepted.length === 0 || ampMode === "hold" )
      {
         rec.mode = "hold";
         continue;
      }
      const work = MLRRefitWorkMaps( target, out, k, haloStarsMoved, haloModels );
      let mode = ampMode;
      let solvedFirst = null;
      if ( mode === "classes" || mode === "auto" )
      {
         solvedFirst = MLRRefitSolveLattice( work, MLRRefitAdjustedLattice( accepted[0], adjust, out[k].id ), trainOptions );
         if ( mode === "auto" )
         {
            const ref = (solvedFirst !== null) ? solvedFirst.perChannel.find( p => p.channel === ((accepted[0].fitInputs || {}).referenceChannel >= 0 ?
                                                                                                   accepted[0].fitInputs.referenceChannel : p.channel) ) : null;
            const z = (ref !== null && ref !== undefined) ? ref.z : 0;
            rec.classZ = z;
            mode = (z >= classSigma) ? "classes" : "scale";
         }
      }
      rec.mode = mode;
      if ( mode === "classes" )
      {
         const lattices = out[k].lattices.slice();
         let firstDone = false;
         for ( let j = 0; j < lattices.length; ++j )
         {
            const L = lattices[j];
            if ( !(L.accepted || L.forced) )
               continue;
            let solved;
            if ( !firstDone )
            {
               solved = solvedFirst;
               firstDone = true;
            }
            else
            {
               // a second lattice: the earlier ones subtracted at their new
               // amplitudes
               const w2 = MLRLocateCopyMaps( work );
               MLRLocateAddLattices( w2, lattices.slice( 0, j ), -1 );
               solved = MLRRefitSolveLattice( w2, MLRRefitAdjustedLattice( L, adjust, out[k].id ), trainOptions );
            }
            if ( solved !== null )
               lattices[j] = MLRRefitTakeAmplitudes( L, solved );
         }
         out[k] = Object.assign( {}, out[k], { lattices } );
      }
      else if ( mode === "scale" )
      {
         const sc = MLRRefitScale( work, MLRRefitAdjustedSource( out[k], adjust ), trainOptions );
         rec.scale = sc.scale;
         rec.scaleSigma = sc.sigma;
         if ( sc.borrowed.some( v => v ) )
            rec.flags.push( "scaleFromReference" );
         let bad = false;
         for ( let c = 0; c < nc; ++c )
            if ( sc.sigma[c] < Infinity && !(sc.scale[c] >= 0 && sc.scale[c] <= scaleMax) )
               bad = true;
         if ( bad )
         {
            rec.status = "unchanged";
            rec.flags.push( "scaleOutOfRange" );
            out[k] = sourcesIn[k];
            continue;
         }
         out[k] = MLRRefitApplyScale( out[k], sc.scale );
      }
   }

   // the ghosts of the classes mode, on the sky of the image without its
   // lattices (as the pipeline's ghost fit)
   if ( out.some( ( s, k ) => refit[k].mode === "classes" && (s.ghosts || []).length > 0 ) )
   {
      const all = MLRLocateCopyMaps( target.maps );
      for ( const s of out )
         MLRLocateAddLattices( all, s.lattices, -1 );
      const skyModels = MLRLocateSkyModels( all );
      for ( let k = 0; k < out.length; ++k )
         if ( refit[k].mode === "classes" )
            out[k] = MLRRefitGhosts( target, MLRRefitAdjustedSource( out[k], adjust ), skyModels, levels, trainOptions, out[k] );
   }

   for ( let k = 0; k < out.length; ++k )
   {
      // a source that could not be refitted is not applied: its lattices and
      // ghosts are disabled in the result (design 7.16: the image untouched)
      if ( refit[k].status === "unchanged" )
         out[k] = Object.assign( {}, out[k], {
            lattices: out[k].lattices.map( L => Object.assign( {}, L, { enabled: false } ) ),
            ghosts: (out[k].ghosts || []).map( g => Object.assign( {}, g, { enabled: false } ) ) } );
      const s = out[k];
      if ( s.patternCentre !== undefined && s.patternCentre !== null )
         s.offset = { x: s.patternCentre.x - s.x, y: s.patternCentre.y - s.y };
      s.refit = refit[k];
   }
   const lattices = [];
   for ( const s of out )
      for ( const L of s.lattices )
         if ( L.accepted && L.enabled !== false )
            lattices.push( L );
   const status = refit.every( r => r.status === "unchanged" ) ? "unchanged" : "refitted";
   for ( const r of refit )
      if ( r.offsetMoved !== null )
         warnings.push( "source " + r.sourceId + ": the pattern moved against the star by (" + r.offsetMoved[0].toFixed( 1 ) +
                        ", " + r.offsetMoved[1].toFixed( 1 ) + ") px" );
   return { sources: out, lattices, report: out.map( MLRSourceReport ), warnings, refit, status, flags };
}

#endif   // __MLRRefit_js

// ----------------------------------------------------------------------------
// EOF MLRRefit.js - Released 2026-12-29
