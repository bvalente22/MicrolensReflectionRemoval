// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPlotData.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.41
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The series of the two plots (milestone M11b; design 7.23 "Plots", D79).
 * Pure core code: ui/MLRPlots.js only draws what these return, so the
 * numbers are tested in Node.
 *
 *    s   = MLRPlotScan( lattice, seedRanking, drawnK )         the search curve
 *    p   = MLRPlotClassProfile( maps, result, adjust, lattice, classKey,
 *                               channel[, options] )           a reflection profile
 *    cs  = MLRPlotClassChoices( lattice, channel )             the classes to choose
 *    d   = MLRPlotWindowData( maps, result, adjust, lattice, source, channel )
 *                                                              what the window takes
 *    t   = MLRPlotTicks( lo, hi, count )                       axis ticks
 *    ls  = MLRPlotValueLines( s or p )                         the values as text
 *
 * The search curve is the scan's score of design 7.6 at every K it tried:
 * the high-passed curve (the excess over the rotated null less the median of
 * its flanks, as MLRLatticeScan() computes it; the fit keeps the curve, not
 * its high pass) less the median, in units of the scatter. At the scan's
 * peak that is the scan's z.
 *
 * The reflection profile is the mean against pupil radius (bins of 0.02, to
 * 1.6 radii) over the discs of one order class, in one channel, on the fit
 * maps, of
 *
 *    before = I - S - ( latticeAmount L_others + ghostAmount G )
 *    model  = L_this                      (this lattice at amount 1, as drawn)
 *    left   = before - latticeAmount model = I - S - C
 *
 * where L_others is the other lattices' layer, G the ghost layer, C the
 * whole correction, and S the smooth model: the sky model, the nearest
 * source's halo and, by default, a level and a slope in narrow rings about
 * the source fitted to the cells between the drawn discs near the class's
 * discs. Those rings are the background of the analysis (design 7.20, R18;
 * MLRInteriorRingBackground()'s ring layout) on the class's neighbourhood
 * only: over the whole frame that fit takes 1.4 s on a 61 MP frame's maps,
 * and the sky and halo model alone was 10 to 30 times the reflection's
 * brightness off near the star on obstructedVanes. options.background
 * "smooth" draws the sky and halo model alone (with the halo's background
 * terms, as the Leftover view).
 *
 * A cell belongs to the disc of the class it lies deepest in; its pupil
 * radius comes from the renderer's capture (MLRReflPupilCoords(), as the
 * analysis takes it), so 1 is the disc's edge as drawn. Left out: cells at
 * 0 or NaN (outside the frame or a registration's fill), the frame border
 * and the fill's edge of a registered image, the strips along the source's
 * spikes, and the star's core (which the removal never changes).
 */

#ifndef __MLRPlotData_js
#define __MLRPlotData_js

#include "MLRReflections.js"
#include "MLRSourceLocate.js"

#define MLR_PLOT_PROFILE_BIN     0.02    // plotProfileBin: pupil radii per bin
#define MLR_PLOT_PROFILE_MAX     1.6     // plotProfileMax: the profile runs to 1.6 radii
#define MLR_PLOT_PROFILE_REACH   0.1     // the capture disc reaches 0.1 radii further (as MLRReflCells())
#define MLR_PLOT_LEVEL_ACCEPTED  MLR_FIT_ACCEPT_Z                            // a pattern is accepted at z 6
#define MLR_PLOT_LEVEL_NEAR      (MLR_FIT_ACCEPT_Z - MLR_SECOND_PASS_BAND)   // the near miss of design 7.6: 4.5
#define MLR_PLOT_SCALE_PAD       0.03    // the K axis reaches 3 % beyond what it shows
#define MLR_PLOT_Y_PAD           0.06    // and the value axes 6 % of their span
#define MLR_PLOT_RING_LINEAR     50      // the rings about the source: 1 cell wide to 50 cells ...
#define MLR_PLOT_RING_GROWTH     1.02    // ... then 2 % of r (as MLRInteriorRingBackground())

// ----------------------------------------------------------------------------
// Words
// ----------------------------------------------------------------------------

var MLR_PLOT_ORDINALS = [ "", "first", "second", "third", "fourth", "fifth", "sixth" ];

/*
 * An order class (MLROrderClasses() id "i,j") in plain words, with its id:
 * "First ring (1,0)", "Diagonals (1,1)", "Second ring (2,0)", "Second ring,
 * off the axes (2,1)", "Second diagonals (2,2)", ...
 */
function MLRPlotClassLabel( key )
{
   const parts = String( key ).split( "," ).map( Number );
   const i = parts[0];
   const j = parts[1];
   if ( !(i >= 1) || !(j >= 0) || j > i )
      return String( key );
   const ord = (i < MLR_PLOT_ORDINALS.length) ? MLR_PLOT_ORDINALS[i] : i + "th";
   const Cap = t => t.charAt( 0 ).toUpperCase() + t.slice( 1 );
   let words;
   if ( j === 0 )
      words = Cap( ord ) + " ring";
   else if ( j === i )
      words = (i === 1) ? "Diagonals" : Cap( ord ) + " diagonals";
   else
      words = Cap( ord ) + " ring, off the axes";
   return words + " (" + i + "," + j + ")";
}

/*
 * The name of a seed of a source's seedRanking in plain words.
 */
function MLRPlotSeedName( source )
{
   const s = String( source || "seed" );
   const m = /^(\w+)\s*([0-9.]+)?$/.exec( s );
   const word = (m !== null) ? m[1] : s;
   const px = (m !== null && m[2] !== undefined) ? " " + Math.round( Number( m[2] ) ) + " px" : "";
   switch ( word )
   {
   case "ghostEdge":
      return "ghost edge" + px;
   case "zeroOrder":
      return "ghost disc" + px;
   case "firstPass":
      return "first pass";
   case "marks":
      return "your marks";
   case "profile":
      return "telescope profile";
   case "saved":
      return "saved result";
   case "scan":
      return "search";
   default:
      return s;
   }
}

// ----------------------------------------------------------------------------
// Axes
// ----------------------------------------------------------------------------

/*
 * About count ticks at round values (1, 2, 2.5 or 5 times a power of ten)
 * from lo to hi: { values: [], step, decimals } (decimals: the digits after
 * the point that show the step).
 */
function MLRPlotTicks( lo, hi, count )
{
   const span = hi - lo;
   if ( !(span > 0) || !isFinite( span ) )
      return { values: [ lo ], step: 0, decimals: 0 };
   const raw = span/Math.max( 1, count );
   const p = Math.pow( 10, Math.floor( Math.log10( raw ) ) );
   const r = raw/p;
   const m = (r <= 1) ? 1 : ((r <= 2) ? 2 : ((r <= 2.5) ? 2.5 : ((r <= 5) ? 5 : 10)));
   const step = m*p;
   const values = [];
   for ( let k = Math.ceil( lo/step - 1e-9 ); k*step <= hi + 1e-9*step; ++k )
      values.push( (Math.abs( k ) < 1e-12) ? 0 : k*step );
   const decimals = Math.max( 0, -Math.floor( Math.log10( step ) + 1e-9 ) + ((m === 2.5) ? 1 : 0) );
   return { values, step, decimals };
}

/*
 * A tick value as text with the ticks' decimals.
 */
function MLRPlotTickText( v, decimals )
{
   if ( v === 0 )
      return "0";
   const d = Math.min( 20, Math.max( 0, decimals ) );
   return v.toFixed( d );
}

/*
 * [ lo, hi ] of the finite values of the arrays (and the extra values),
 * padded by pad of the span; [ -1, 1 ] when there is none.
 */
function MLRPlotRange( arrays, extra, pad )
{
   let lo = Infinity;
   let hi = -Infinity;
   for ( const a of arrays )
      for ( let k = 0; k < a.length; ++k )
         if ( isFinite( a[k] ) )
         {
            lo = Math.min( lo, a[k] );
            hi = Math.max( hi, a[k] );
         }
   for ( const v of (extra || []) )
      if ( isFinite( v ) )
      {
         lo = Math.min( lo, v );
         hi = Math.max( hi, v );
      }
   if ( !(hi >= lo) )
      return [ -1, 1 ];
   if ( hi === lo )
   {
      const d = (hi !== 0) ? 0.5*Math.abs( hi ) : 1;
      return [ lo - d, hi + d ];
   }
   const d = pad*(hi - lo);
   return [ lo - d, hi + d ];
}

// ----------------------------------------------------------------------------
// The search curve
// ----------------------------------------------------------------------------

/*
 * The K the controls draw for a lattice (the Geometry fold's scale edit).
 */
function MLRPlotDrawnK( lattice, adjust )
{
   if ( lattice === null || lattice === undefined )
      return NaN;
   if ( adjust === null || adjust === undefined )
      return lattice.K;
   return MLRAdjustLattice( lattice, adjust, (lattice.sourceId !== undefined) ? lattice.sourceId : null ).K;
}

/*
 * The high pass of a scan curve, as MLRLatticeScan() computes it: each
 * point less the median of its flanks K (1 -/+ 6 % ... 20 %), NaN where a
 * point is too near an end to have both. The scan's step is read from its K
 * values (their ratio is 1 + kStep throughout).
 */
function MLRPlotScanProminence( kValues, curve )
{
   const N = kValues.length;
   const out = new Float64Array( N ).fill( NaN );
   if ( N === 1 )
   {
      out[0] = curve[0];
      return out;
   }
   const step = kValues[1]/kValues[0] - 1;
   if ( !(step > 0) )
      return out;
   const half = Math.max( 3, Math.round( Math.log1p( MLR_FIT_SCAN_WINDOW )/Math.log1p( step ) ) );
   const guard = Math.max( 1, Math.min( half - 2, Math.round( Math.log1p( MLR_FIT_SCAN_GUARD )/Math.log1p( step ) ) ) );
   const last = N - 1;
   for ( let a = 0; a < N; ++a )
   {
      if ( curve[a] !== curve[a] )
         continue;
      const h = Math.min( half, a, last - a );
      if ( h < guard + 2 )
         continue;
      const flanks = [];
      for ( let b = a - h; b <= a + h; ++b )
         if ( Math.abs( b - a ) > guard && curve[b] === curve[b] )
            flanks.push( curve[b] );
      if ( flanks.length >= 3 )
         out[a] = curve[a] - MLRMedian( flanks );
   }
   return out;
}

/*
 * The search curve of a lattice (design 7.23, D79).
 *
 * lattice: an MLRLattice of the result (its kept scan: kValues, curve,
 * median, scatter, peak, z); seedRanking: the source's (entries { source,
 * K, s, excess, z }; the "scan" entry is the search itself; may be empty or
 * undefined); drawnK: the K as the controls draw it (MLRPlotDrawnK()), or
 * undefined.
 *
 * Returns { kind: "scan", none: sentence } when there is no curve, else
 *    { kind: "scan", sourceId, latticeId, K, z, ring (Float64Array per scan
 *      point: K, the score, the first ring's distance in px), ringPerK (the
 *      ring's px per px of K at the lattice's s; NaN without), median,
 *      scatter, zPeak, kPeak, zLattice (the pattern's own z), levels: [ { z,
 *      label } ], marks: [ { K, z, label, kind ("fitted", "drawn", "seed",
 *      "half", "double"), dashed } ], xRange, yRange, xLabel, yLabel,
 *      topLabel, notes: [ sentence ] }.
 */
function MLRPlotScan( lattice, seedRanking, drawnK )
{
   if ( lattice === null || lattice === undefined )
      return { kind: "scan", none: "There is no pattern to plot." };
   if ( lattice.marked === true )
      return { kind: "scan", none: "This pattern was fitted from your marks: there is no search curve." };
   const scan = lattice.scan;
   if ( scan === null || scan === undefined || scan.kValues === undefined || scan.kValues === null ||
        scan.curve === undefined || scan.curve === null || scan.kValues.length < 2 )
      return { kind: "scan", none: "This pattern was refined from a starting point, not found by a search over sizes: " +
                                   "there is no search curve." };
   const N = scan.kValues.length;
   const K = Float64Array.from( scan.kValues );
   const prominence = MLRPlotScanProminence( K, scan.curve );
   let median = scan.median;
   let scatter = scan.scatter;
   if ( !(scatter > 0) )
   {
      const finite = Array.from( prominence ).filter( v => v === v );
      if ( finite.length >= 3 )
      {
         median = MLRMedian( finite );
         scatter = MLRMADSigma( finite );
      }
   }
   if ( !(scatter > 0) )
      return { kind: "scan", none: "The search tried too few sizes to draw a curve." };
   const z = new Float64Array( N );
   let peak = -1;
   for ( let a = 0; a < N; ++a )
   {
      z[a] = (prominence[a] === prominence[a]) ? (prominence[a] - median)/scatter : NaN;
      if ( z[a] === z[a] && (peak < 0 || z[a] > z[peak]) )
         peak = a;
   }
   const s = lattice.s;
   const ringPerK = (s > 0 && s < 1) ? MLRLadderRadius( 1, s, 1 ) : NaN;
   const ring = new Float64Array( N );
   for ( let a = 0; a < N; ++a )
      ring[a] = (ringPerK === ringPerK) ? MLRLadderRadius( K[a], s, 1 ) : NaN;
   const ZAt = k =>
   {
      let best = 0;
      for ( let a = 1; a < N; ++a )
         if ( Math.abs( Math.log( K[a]/k ) ) < Math.abs( Math.log( K[best]/k ) ) )
            best = a;
      return (Math.abs( Math.log( K[best]/k ) ) <= Math.log1p( 1.5*(K[1]/K[0] - 1) )) ? z[best] : NaN;
   };
   const marks = [];
   const Kf = lattice.K;
   marks.push( { K: Kf, z: ZAt( Kf ), label: "fitted " + Kf.toFixed( 0 ), kind: "fitted", dashed: false } );
   if ( drawnK > 0 && Math.abs( drawnK/Kf - 1 ) > 1e-9 )
      marks.push( { K: drawnK, z: ZAt( drawnK ), label: "as drawn " + drawnK.toFixed( 0 ), kind: "drawn", dashed: true } );
   for ( const e of (seedRanking || []) )
      if ( e !== null && e !== undefined && e.source !== "scan" && e.K > 0 )
         marks.push( { K: e.K, z: (e.z === e.z && e.z !== undefined) ? e.z : NaN,
                       label: MLRPlotSeedName( e.source ) + ((e.z === e.z && e.z !== undefined) ? " (z " + e.z.toFixed( 1 ) + ")" : ""),
                       kind: "seed", dashed: true } );
   marks.push( { K: Kf/2, z: ZAt( Kf/2 ), label: "half", kind: "half", dashed: true } );
   marks.push( { K: 2*Kf, z: ZAt( 2*Kf ), label: "double", kind: "double", dashed: true } );
   const levels = [ { z: MLR_PLOT_LEVEL_ACCEPTED, label: "accepted" }, { z: MLR_PLOT_LEVEL_NEAR, label: "near miss" } ];
   let kLo = Math.min( K[0], ...marks.map( q => q.K ) );
   let kHi = Math.max( K[N - 1], ...marks.map( q => q.K ) );
   const kPad = MLR_PLOT_SCALE_PAD*(kHi - kLo);
   kLo = Math.max( 0, kLo - kPad );
   kHi += kPad;
   const yRange = MLRPlotRange( [ z ], [ 0, MLR_PLOT_LEVEL_ACCEPTED ], MLR_PLOT_Y_PAD );
   const notes = [];
   const zLattice = lattice.z;
   if ( peak >= 0 && zLattice === zLattice && Math.abs( zLattice - z[peak] ) > 0.05 )
      notes.push( "The pattern's own score is " + zLattice.toFixed( 1 ) +
                  ((lattice.rescored === true && lattice.zRescored > (lattice.zScan || -Infinity)) ?
                     ", from a second look with its measured shape, which this curve does not show." :
                     ((lattice.seed !== undefined && lattice.seed !== "scan") ?
                        ": the fit started from the " + MLRPlotSeedName( lattice.seed ) + ", scored on this curve." :
                        ".")) );
   if ( peak >= 0 && Math.abs( Math.log( K[peak]/Kf ) ) > Math.log1p( 1.5*(K[1]/K[0] - 1) ) )
      notes.push( "The curve's highest point (" + K[peak].toFixed( 0 ) + " px) is not where the pattern was fitted." );
   return {
      kind: "scan", sourceId: (lattice.sourceId !== undefined) ? lattice.sourceId : null,
      latticeId: (lattice.id !== undefined) ? lattice.id : null,
      K, z, ring, ringPerK, median, scatter,
      zPeak: (peak >= 0) ? z[peak] : NaN, kPeak: (peak >= 0) ? K[peak] : NaN, zLattice,
      levels, marks, xRange: [ kLo, kHi ], yRange,
      xLabel: "Pattern scale K (px)",
      yLabel: "Score: how far the search stands out, in units of its scatter",
      topLabel: "Distance of the first ring from the pattern centre (px)",
      notes
   };
}

// ----------------------------------------------------------------------------
// The reflection profile
// ----------------------------------------------------------------------------

/*
 * The order classes of a lattice to choose from: [ { key, label, removed } ]
 * (removed: the class has an amplitude that is removed in that channel).
 */
function MLRPlotClassChoices( lattice, channel )
{
   if ( lattice === null || lattice === undefined )
      return [];
   const classes = MLROrderClasses( (lattice.maxOrder >= 1) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT );
   const c = (channel >= 0) ? channel : 0;
   const pc = (lattice.perChannel || []).find( p => p.channel === c );
   const used = pc !== undefined && MLRLatticeChannelUsed( lattice, pc ) && (lattice.accepted || lattice.forced);
   return classes.map( ( k, j ) =>
   {
      const removed = used && j < pc.amplitudes.length && pc.amplitudes[j] > 0;
      return { key: k.id, label: MLRPlotClassLabel( k.id ) + (removed ? "" : ", not removed"), removed };
   } );
}

/*
 * The ring about the source of a cell r grid cells from it, as
 * MLRInteriorRingBackground() lays them out (1 cell wide out to 50 cells,
 * then 2 % of r): { k (its index), t (-1 to 1 across it) }.
 */
function MLRPlotRingOf( r )
{
   let k;
   let lo;
   let hi;
   if ( r < MLR_PLOT_RING_LINEAR )
   {
      k = Math.floor( r );
      lo = k;
      hi = k + 1;
   }
   else
   {
      const e = Math.floor( Math.log( r/MLR_PLOT_RING_LINEAR )/Math.log( MLR_PLOT_RING_GROWTH ) );
      k = MLR_PLOT_RING_LINEAR + e;
      lo = MLR_PLOT_RING_LINEAR*Math.pow( MLR_PLOT_RING_GROWTH, e );
      hi = lo*MLR_PLOT_RING_GROWTH;
   }
   return { k, t: 2*(r - lo)/(hi - lo) - 1 };
}

/*
 * The reflection profile of one order class (design 7.23, D79; see the file
 * header).
 *
 * maps: the fit maps (result.located.maps; factor bF); result: the pipeline
 * result (sources, lattices, located.skyModels, imageFlags); adjust: the
 * controls (MLRAdjust; null: the defaults); lattice: one of
 * result.lattices; classKey: an MLROrderClasses() id ("1,0"); channel: the
 * channel; options: bin (0.02), max (1.6), background ("rings": the smooth
 * model and the local rings; "smooth": the smooth model alone), suppressed
 * (true: the star-suppressed maps where the maps have them).
 *
 * One pass over the class's footprints: per disc, the layers are rendered on
 * the disc's own box (grown by the footprint margin), the rings take the
 * cells between the drawn discs, then every cell is binned.
 *
 * Returns { kind: "profile", none: sentence } when there is nothing to draw,
 * else { kind: "profile", classKey, label, channel, sourceId, latticeId,
 *        bin, rho (bin centres), count (cells per bin), before, model, left
 *        (bin means in image units; NaN where empty), amount (the lattice
 *        amount), amplitude (the class's fitted brightness in the channel),
 *        unit (amplitude, or 1 when it is 0), epsilon (the hole as drawn),
 *        discRadius (px, as drawn), marks: [ { rho, label } ], discs, cells,
 *        leftOut: { spike, border, core }, background, rings: { measured,
 *        cells }, xRange, yRange (in units of unit), xLabel, yLabel, notes:
 *        [ sentence ] }.
 */
function MLRPlotClassProfile( maps, result, adjust, lattice, classKey, channel, options )
{
   const bin = MLROption( options, "bin", MLR_PLOT_PROFILE_BIN );
   const rhoMax = MLROption( options, "max", MLR_PLOT_PROFILE_MAX );
   const background = MLROption( options, "background", "rings" );
   const label = MLRPlotClassLabel( classKey );
   if ( maps === null || maps === undefined || result === null || result === undefined ||
        lattice === null || lattice === undefined )
      return { kind: "profile", classKey, label, none: "There is no pattern to plot." };
   const nc = maps.mean.length;
   const c = (channel >= 0 && channel < nc) ? Math.floor( channel ) : 0;
   const a = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   MLRHeartbeat( "plot" );
   const plan = MLRRemovalPlan( result.lattices, maps.fullWidth, maps.fullHeight, nc, { sources: result.sources, adjust: a, measuring: true } );
   const item = plan.items.find( it => it.lattice === lattice ||
                                       (it.lattice.id === lattice.id && it.lattice.sourceId === lattice.sourceId) );
   if ( item === undefined )
      return { kind: "profile", classKey, label, none: "This pattern is not removed, so there is no reflection profile to draw." };
   const j = item.classes.findIndex( k => k.id === classKey );
   if ( j < 0 )
      return { kind: "profile", classKey, label, none: "This pattern has no reflections of that kind (" + classKey + ")." };
   const f = maps.factor;
   const W = maps.width;
   const H = maps.height;
   const n = W*H;
   const tile = MLRNewTile( 0, 0, W, H, f );
   // validity from the block means; values from the star-suppressed map when
   // there is one (as the interior fit), so a field star does not bend a bin
   const valid = maps.mean[c];
   const data = (MLROption( options, "suppressed", true ) && maps.suppressed !== null && maps.suppressed !== undefined &&
                 maps.suppressed[c] !== undefined) ? maps.suppressed[c] : maps.mean[c];

   // the class's cells with their pupil radius (the renderer's capture, as
   // the analysis takes it), each in the disc it lies deepest in
   const buf = MLRNewCaptureBuffers( n );
   const orders = item.classes[j].orders;
   const copies = (item.copies !== null && item.copies !== undefined) ?
                  item.copies.map( cp => ( { star: cp.star, weight: cp.weight } ) ) : [ { star: item.star, weight: 1 } ];
   const deepest = new Map();
   for ( let o = 0; o < orders.length; ++o )
   {
      MLRHeartbeat( "plot" );
      const m = orders[o][0];
      const k = orders[o][1];
      const t = (item.reflections !== null && item.reflections !== undefined) ? item.reflections[m + "," + k] : undefined;
      const u = MLROrderDirection( m, k, 1, 0, 0, item.geometry.phi );
      const len = Math.hypot( u.a, u.b );
      const rr = { lattice: item.lattice, geometry: item.geometry, m, n: k, copies, dx: (t !== undefined) ? t.dx : 0,
                   dy: (t !== undefined) ? t.dy : 0, dirX: u.a/len, dirY: u.b/len, buf };
      for ( const [ q, v ] of MLRReflPupilCoords( tile, rr, rhoMax + MLR_PLOT_PROFILE_REACH ) )
      {
         if ( !(v[0] < rhoMax) )
            continue;
         const had = deepest.get( q );
         if ( had === undefined || v[0] < had[0] )
            deepest.set( q, [ v[0], o ] );
      }
   }

   // the cells left out: outside the frame or a registration's fill (0 or
   // NaN), the border and the fill's edge of a registered image, the spike
   // strips, the star's core
   const flags = (result.imageFlags !== undefined) ? result.imageFlags : null;
   let near = null;
   let border = 0;
   if ( flags !== null && (flags.registered === true || flags.warped === true) )
   {
      border = Math.ceil( MLR_INTERIOR_BORDER_PX/f );
      const zero = new Uint8Array( n );
      for ( let q = 0; q < n; ++q )
         zero[q] = (valid[q] === 0 || valid[q] !== valid[q]) ? 1 : 0;
      near = MLRInteriorGrow( zero, W, H, border );
   }
   const spikes = [];
   const vanes = item.geometry.vanes;
   if ( vanes !== null && vanes !== undefined && vanes.anglesDeg !== undefined )
      for ( const d of vanes.anglesDeg )
         spikes.push( { x: Math.cos( d*Math.PI/180 ), y: Math.sin( d*Math.PI/180 ) } );
   const spikeHalf = MLR_INTERIOR_SPIKE_HALF_PX + f/2;
   const sx = item.source.x;
   const sy = item.source.y;
   const leftOut = { spike: 0, border: 0, core: 0 };
   const groups = orders.map( () => ( { q: [], rho: [], i0: W, i1: -1, j0: H, j1: -1 } ) );
   for ( const [ q, v ] of deepest )
   {
      const d = valid[q];
      if ( d === 0 || d !== d || data[q] !== data[q] )
         continue;
      const i = q % W;
      const jj = (q - i)/W;
      if ( near !== null && (near[q] || i < border || jj < border || i >= W - border || jj >= H - border) )
      {
         ++leftOut.border;
         continue;
      }
      const x = MLRTileCentre( 0, i, f );
      const y = MLRTileCentre( 0, jj, f );
      let onSpike = false;
      for ( const e of spikes )
         if ( Math.abs( (x - sx)*e.y - (y - sy)*e.x ) < spikeHalf )
         {
            onSpike = true;
            break;
         }
      if ( onSpike )
      {
         ++leftOut.spike;
         continue;
      }
      if ( MLRRemovalInCore( plan, x, y ) )
      {
         ++leftOut.core;
         continue;
      }
      const g = groups[v[1]];
      g.q.push( q );
      g.rho.push( v[0] );
      g.i0 = Math.min( g.i0, i );
      g.i1 = Math.max( g.i1, i );
      g.j0 = Math.min( g.j0, jj );
      g.j1 = Math.max( g.j1, jj );
   }

   // the smooth model S: the sky model and the nearest source's halo (its
   // spline; the rings below take what its background terms would)
   const skyModels = (result.located !== null && result.located !== undefined) ? result.located.skyModels : null;
   const sky = (skyModels !== null && skyModels !== undefined && skyModels[c] !== undefined && skyModels[c] !== null) ?
               skyModels[c] : null;
   const halos = [];
   for ( const s of (result.sources || []) )
      if ( s.halo !== null && s.halo !== undefined )
      {
         const at = (s.fitPosition !== undefined && s.fitPosition !== null) ? s.fitPosition : { x: s.x, y: s.y };
         halos.push( { x: at.x, y: at.y, halo: s.halo } );
      }
   const rings = background !== "smooth";
   const Smooth = ( x, y ) =>
   {
      let v = (sky !== null) ? MLRSkyModelValue( sky, x, y ) : 0;
      if ( halos.length > 0 )
      {
         let best = halos[0];
         let bestD = Infinity;
         for ( const h of halos )
         {
            const dd = (x - h.x)*(x - h.x) + (y - h.y)*(y - h.y);
            if ( dd < bestD )
            {
               bestD = dd;
               best = h;
            }
         }
         v += MLRGhostHaloValue( best.halo, c, x, y, !rings );
      }
      return v;
   };

   // per disc, one pass over its cells: the layers on the disc's own box,
   // grown by the footprint margin (this lattice, the others, the ghosts; at
   // amount 1), and per cell what the correction leaves before the rings
   const one = Object.assign( {}, plan, { items: [ item ], ghosts: [] } );
   const others = Object.assign( {}, plan, { items: plan.items.filter( it => it !== item ), ghosts: [] } );
   const aL = plan.latticeAmount;
   const aG = plan.ghostAmount;
   const ghosts = plan.ghosts !== undefined && plan.ghosts.length > 0;
   const R0 = plan.items.reduce( ( mx, it ) => Math.max( mx, it.geometry.R0 || it.lattice.discRadius || 0 ), 0 );
   const grow = Math.ceil( MLR_INTERIOR_FOOTPRINT_RADII*Math.max( R0, f )/f );
   const rf = 1/f;
   let kMax = 0;
   let discs = 0;
   for ( const g of groups )
   {
      if ( g.q.length === 0 )
         continue;
      MLRHeartbeat( "plot" );
      ++discs;
      const bi0 = Math.max( 0, g.i0 - grow );
      const bj0 = Math.max( 0, g.j0 - grow );
      const bw = Math.min( W - 1, g.i1 + grow ) - bi0 + 1;
      const bh = Math.min( H - 1, g.j1 + grow ) - bj0 + 1;
      const sub = MLRNewTile( bi0, bj0, bw, bh, f );
      const own = MLRRenderLatticeLayer( one, sub );
      const oth = (others.items.length > 0) ? MLRRenderLatticeLayer( others, sub ) : null;
      const gh = ghosts ? MLRRenderGhostLayer( plan, sub ) : null;
      // the drawn discs (any channel), grown: not sky
      let foot = null;
      if ( rings )
      {
         const drawn = new Uint8Array( bw*bh );
         for ( let p = 0; p < drawn.length; ++p )
            for ( let cc = 0; cc < nc && !drawn[p]; ++cc )
               drawn[p] = (own[cc][p] !== 0 || (oth !== null && oth[cc][p] !== 0) || (gh !== null && gh[cc][p] !== 0)) ? 1 : 0;
         foot = MLRInteriorGrow( drawn, bw, bh, grow );
      }
      const N = g.q.length;
      g.rest = new Float64Array( N );
      g.model = new Float64Array( N );
      g.ring = new Int32Array( N );
      g.t = new Float64Array( N );
      g.sky = new Uint8Array( N );
      for ( let t = 0; t < N; ++t )
      {
         const q = g.q[t];
         const i = q % W;
         const jj = (q - i)/W;
         const k = (jj - bj0)*bw + (i - bi0);
         const x = MLRTileCentre( 0, i, f );
         const y = MLRTileCentre( 0, jj, f );
         const corr = ((oth !== null) ? aL*oth[c][k] : 0) + ((gh !== null) ? aG*gh[c][k] : 0);
         g.rest[t] = data[q] - Smooth( x, y ) - corr;
         g.model[t] = own[c][k];
         if ( rings )
         {
            const ring = MLRPlotRingOf( Math.hypot( x - sx, y - sy )*rf );
            g.ring[t] = ring.k;
            g.t[t] = ring.t;
            g.sky[t] = foot[k] ? 0 : 1;
            kMax = Math.max( kMax, ring.k );
         }
      }
   }
   if ( discs === 0 )
      return { kind: "profile", classKey, label, none: "None of these reflections lies in the image where it can be measured." };

   // the rings about the source, a level and a slope each, from the cells
   // between the drawn discs near the class's discs (the analysis's
   // background, R18, on the class's neighbourhood); a ring without enough
   // of them takes its level from its neighbours (MLRInteriorFillRings())
   const count = kMax + 1;
   const a0 = new Float64Array( count );
   const a1 = new Float64Array( count );
   let measured = 0;
   let skyCells = 0;
   if ( rings )
   {
      const s0 = new Float64Array( count );
      const s1 = new Float64Array( count );
      const s2 = new Float64Array( count );
      const b0 = new Float64Array( count );
      const b1 = new Float64Array( count );
      for ( const g of groups )
         for ( let t = 0; t < g.q.length; ++t )
            if ( g.sky[t] )
            {
               const k = g.ring[t];
               const u = g.t[t];
               const y = g.rest[t];
               s0[k] += 1;
               s1[k] += u;
               s2[k] += u*u;
               b0[k] += y;
               b1[k] += u*y;
               ++skyCells;
            }
      const known = new Uint8Array( count );
      for ( let k = 0; k < count; ++k )
      {
         const det = s0[k]*s2[k] - s1[k]*s1[k];
         if ( s0[k] >= MLR_INTERIOR_RING_MIN_CELLS && det > 1e-9*s0[k]*s0[k] )
         {
            a0[k] = (s2[k]*b0[k] - s1[k]*b1[k])/det;
            a1[k] = (s0[k]*b1[k] - s1[k]*b0[k])/det;
            known[k] = 1;
            ++measured;
         }
      }
      MLRInteriorFillRings( a0, a1, known, count );
   }

   // the bins
   const nb = Math.round( rhoMax/bin );
   const cnt = new Int32Array( nb );
   const sB = new Float64Array( nb );
   const sM = new Float64Array( nb );
   const sL = new Float64Array( nb );
   let cells = 0;
   for ( const g of groups )
      for ( let t = 0; t < g.q.length; ++t )
      {
         const before = g.rest[t] - (rings ? a0[g.ring[t]] + a1[g.ring[t]]*g.t[t] : 0);
         const b = Math.min( nb - 1, Math.floor( g.rho[t]/bin ) );
         ++cnt[b];
         sB[b] += before;
         sM[b] += g.model[t];
         sL[b] += before - aL*g.model[t];
         ++cells;
      }
   const rho = new Float64Array( nb );
   const before = new Float64Array( nb );
   const model = new Float64Array( nb );
   const left = new Float64Array( nb );
   for ( let b = 0; b < nb; ++b )
   {
      rho[b] = (b + 0.5)*bin;
      before[b] = (cnt[b] > 0) ? sB[b]/cnt[b] : NaN;
      model[b] = (cnt[b] > 0) ? sM[b]/cnt[b] : NaN;
      left[b] = (cnt[b] > 0) ? sL[b]/cnt[b] : NaN;
   }
   const amplitude = item.amplitudes[c][j];
   const unit = (amplitude > 0) ? amplitude : 1;
   const eps = (item.geometry.epsilon > 0) ? item.geometry.epsilon : 0;
   const marks = [];
   if ( eps > 0 )
      marks.push( { rho: eps, label: "hole edge" } );
   marks.push( { rho: 1, label: "disc edge" } );
   const notes = [];
   if ( !(amplitude > 0) )
      notes.push( "This kind of reflection is not removed in this channel: its model is zero." );
   if ( rings && measured === 0 )
      notes.push( "No sky between the reflections could be measured here, so the background is the sky and halo model alone." );
   const out = leftOut.spike + leftOut.border + leftOut.core;
   if ( out > 0 )
      notes.push( "Left out: " + [ (leftOut.spike > 0) ? leftOut.spike + " cells on the star's spikes" : "",
                                   (leftOut.border > 0) ? leftOut.border + " at the image border" : "",
                                   (leftOut.core > 0) ? leftOut.core + " in the star's core" : "" ]
                                 .filter( w => w.length > 0 ).join( ", " ) + "." );
   const Scaled = arr => arr.map( v => v/unit );
   return {
      kind: "profile", classKey, label, channel: c, sourceId: (lattice.sourceId !== undefined) ? lattice.sourceId : null,
      latticeId: (lattice.id !== undefined) ? lattice.id : null,
      bin, rho, count: cnt, before, model, left, amount: aL, amplitude, unit, epsilon: eps,
      discRadius: item.lattice.discRadius, marks, discs, cells, leftOut,
      background: rings ? "rings" : "smooth", rings: { measured, cells: skyCells },
      xRange: [ 0, rhoMax ],
      yRange: MLRPlotRange( [ Scaled( before ), Scaled( model ), Scaled( left ) ], [ 0 ], MLR_PLOT_Y_PAD ),
      xLabel: "Distance from the reflection's centre (1 = its edge)",
      yLabel: (amplitude > 0) ? "Brightness (1 = this kind's measured brightness)" : "Brightness (image units)",
      notes
   };
}

// ----------------------------------------------------------------------------
// The window's data and the values as text
// ----------------------------------------------------------------------------

/*
 * What MLRPlotsDialog takes, built from a detected result: the controls as
 * they stand (a copy), the search curve, the class choices and a function
 * that computes a class's profile when it is chosen. source: the lattice's
 * source (its seedRanking), or null.
 */
function MLRPlotWindowData( maps, result, adjust, lattice, source, channel )
{
   const a = MLRNewAdjust( (adjust !== null && adjust !== undefined) ? JSON.parse( MLRAdjustToJSON( adjust ) ) : {} );
   const c = (channel >= 0) ? channel : 0;
   const sourceId = (source !== null && source !== undefined) ? source.id :
                    ((lattice !== null && lattice !== undefined && lattice.sourceId !== undefined) ? lattice.sourceId : "");
   return {
      title: "Plots of " + sourceId + ((lattice !== null && lattice !== undefined && lattice.surface === 2) ? " (second surface)" : ""),
      sourceId, channel: c,
      scan: MLRPlotScan( lattice, (source !== null && source !== undefined) ? source.seedRanking : [], MLRPlotDrawnK( lattice, a ) ),
      classes: MLRPlotClassChoices( lattice, c ),
      profile: key => MLRPlotClassProfile( maps, result, a, lattice, key, c )
   };
}

/*
 * A plot's values as lines of text, a header and then columns (the window's
 * [Write values to the console]).
 */
function MLRPlotValueLines( d )
{
   if ( d === null || d === undefined )
      return [ "Nothing to plot." ];
   if ( d.none !== undefined )
      return [ d.none ];
   const Num = ( v, digits ) => (v === v && isFinite( v )) ? v.toPrecision( digits ) : "-";
   const Pad = ( s, w ) => (s.length >= w) ? s : " ".repeat( w - s.length ) + s;
   const lines = [];
   if ( d.kind === "scan" )
   {
      lines.push( "Search curve of " + d.sourceId + (d.latticeId !== null ? " " + d.latticeId : "") +
                  ": the score (in units of the curve's scatter " + Num( d.scatter, 4 ) + ", less its median " +
                  Num( d.median, 4 ) + ") at each pattern scale K tried." );
      lines.push( "Levels: " + d.levels.map( l => l.label + " " + l.z ).join( ", " ) + ". Marks: " +
                  d.marks.map( m => m.label + " at K " + m.K.toFixed( 1 ) + ((m.z === m.z) ? " (curve " + m.z.toFixed( 2 ) + ")" : "") )
                   .join( "; " ) + "." );
      for ( const note of d.notes )
         lines.push( note );
      lines.push( Pad( "K px", 10 ) + Pad( "ring px", 10 ) + Pad( "score", 10 ) );
      for ( let a = 0; a < d.K.length; ++a )
         lines.push( Pad( d.K[a].toFixed( 1 ), 10 ) + Pad( (d.ring[a] === d.ring[a]) ? d.ring[a].toFixed( 1 ) : "-", 10 ) +
                     Pad( (d.z[a] === d.z[a]) ? d.z[a].toFixed( 3 ) : "-", 10 ) );
      return lines;
   }
   lines.push( "Reflection profile of " + d.sourceId + (d.latticeId !== null ? " " + d.latticeId : "") + ", " + d.label +
               ", channel " + d.channel + ": means per " + d.bin + " of the disc radius over " + d.discs + " disc" +
               ((d.discs === 1) ? "" : "s") + " (" + d.cells + " cells), in image units." );
   lines.push( "before = image less the smooth model and the other reflections; model = this pattern at amount 1; " +
               "left = before less " + d.amount + " x model. Measured brightness of this kind: " + Num( d.amplitude, 4 ) +
               ((d.epsilon > 0) ? "; hole edge at " + d.epsilon.toFixed( 3 ) : "") + "." );
   for ( const note of d.notes )
      lines.push( note );
   lines.push( Pad( "radius", 8 ) + Pad( "cells", 8 ) + Pad( "before", 13 ) + Pad( "model", 13 ) + Pad( "left", 13 ) );
   for ( let b = 0; b < d.rho.length; ++b )
      if ( d.count[b] > 0 )
         lines.push( Pad( d.rho[b].toFixed( 2 ), 8 ) + Pad( String( d.count[b] ), 8 ) + Pad( d.before[b].toExponential( 4 ), 13 ) +
                     Pad( d.model[b].toExponential( 4 ), 13 ) + Pad( d.left[b].toExponential( 4 ), 13 ) );
   return lines;
}

#endif   // __MLRPlotData_js

// ----------------------------------------------------------------------------
// EOF MLRPlotData.js - Released 2026-12-31
// ----------------------------------------------------------------------------
